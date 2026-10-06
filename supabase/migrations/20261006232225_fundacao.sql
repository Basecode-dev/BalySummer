-- Fundação: privilégios negados por padrão, schema privado, papéis do painel, configurações e auditoria.
-- BRIEFING §5 (regras de arquitetura), §6 (modelo de dados), M2 (GRANT explícito) e D19 (controle sobre a equipe).

-- =====================================================================================================================
-- 1. Nada é exposto sem GRANT explícito (M2)
-- =====================================================================================================================
-- O projeto foi criado com exposição automática: tudo o que o papel `postgres` (dono das migrações) cria em `public`
-- nascia com todos os privilégios para `anon`, `authenticated` e `service_role`. Daqui em diante, cada migração
-- concede só o que o app usa.
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on functions from anon, authenticated, service_role;

-- O próprio Postgres dá EXECUTE a PUBLIC em toda função nova. Esse padrão só pode ser retirado de forma global
-- (um padrão por schema apenas soma ao global).
alter default privileges for role postgres
  revoke execute on functions from public;

-- =====================================================================================================================
-- 2. Schema privado: funções de apoio e tabelas internas, fora do alcance da API
-- =====================================================================================================================
create schema private;
revoke all on schema private from public, anon, authenticated, service_role;
-- As políticas de RLS chamam funções deste schema em nome de quem consulta.
grant usage on schema private to authenticated;

-- Tabelas só de inserção (auditoria, livro-razão, consentimentos): qualquer alteração é recusada, venha de onde vier.
create function private.forbid_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'append_only: a tabela % só aceita inserção', tg_table_name using errcode = '42501';
end
$$;

-- =====================================================================================================================
-- 3. Papéis do painel
-- =====================================================================================================================
create table public.admin_roles (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  papel      text not null check (papel in ('auditor', 'auditor_senior', 'logistica', 'gestao', 'leitura')),
  criado_por uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
comment on table public.admin_roles is
  'Papel de cada pessoa da equipe no painel. É a única fonte de papéis: nunca o metadata do usuário, que ele próprio edita.';

create index admin_roles_criado_por_idx on public.admin_roles (criado_por);

-- Papel + MFA: sem sessão `aal2`, ninguém da equipe tem papel nenhum (BRIEFING §9).
-- Hierarquia do plano §5.6: a gestão pode tudo; o auditor sênior pode tudo o que o auditor pode.
create function private.has_role(p_papel text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
     and exists (
           select 1
             from public.admin_roles r
            where r.user_id = (select auth.uid())
              and (r.papel = p_papel
                   or r.papel = 'gestao'
                   or (p_papel = 'auditor' and r.papel = 'auditor_senior'))
         );
$$;
grant execute on function private.has_role(text) to authenticated;

alter table public.admin_roles enable row level security;

create policy admin_roles_select_own on public.admin_roles
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy admin_roles_select_gestao on public.admin_roles
  for select to authenticated
  using ((select private.has_role('gestao')));

-- Escrita só por função (convite e troca de papel entram na Fase 2).
grant select on public.admin_roles to authenticated;

-- =====================================================================================================================
-- 4. Trilha de auditoria
-- =====================================================================================================================
create table public.audit_log (
  id          bigint generated always as identity primary key,
  -- Sem chave estrangeira de propósito: a trilha precisa sobreviver à exclusão de uma conta, e `on delete set null`
  -- exigiria um UPDATE que esta tabela recusa. Nulo = ação do sistema.
  actor       uuid,
  acao        text not null,
  entidade    text not null,
  entidade_id text,
  dados       jsonb not null default '{}'::jsonb,
  at          timestamptz not null default now()
);
comment on table public.audit_log is
  'Trilha imutável de toda ação administrativa e de segurança. Só inserção, sempre por função. Nunca guardar segredo nem dado pessoal em `dados`.';

create index audit_log_entidade_idx on public.audit_log (entidade, entidade_id);
create index audit_log_actor_idx on public.audit_log (actor, id desc);

create trigger audit_log_no_update_delete
  before update or delete on public.audit_log
  for each row execute function private.forbid_change();
create trigger audit_log_no_truncate
  before truncate on public.audit_log
  for each statement execute function private.forbid_change();

alter table public.audit_log enable row level security;

create policy audit_log_select_gestao on public.audit_log
  for select to authenticated
  using ((select private.has_role('gestao')));

grant select on public.audit_log to authenticated;

-- Único caminho de escrita na trilha: chamada de dentro das funções `security definer`.
create function private.audit(p_acao text, p_entidade text, p_entidade_id text, p_dados jsonb default '{}'::jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (actor, acao, entidade, entidade_id, dados)
  values ((select auth.uid()), p_acao, p_entidade, p_entidade_id, coalesce(p_dados, '{}'::jsonb));
$$;

-- =====================================================================================================================
-- 5. Configurações (regras ajustáveis e chaves de contingência)
-- =====================================================================================================================
create table public.settings (
  chave       text primary key check (chave ~ '^[a-z][a-z0-9_]*$'),
  valor       jsonb not null,
  -- Tipo JSON esperado: a regra de negócio lê o valor sem medo de encontrar outra coisa.
  tipo        text not null check (tipo in ('boolean', 'number', 'string', 'object', 'array')),
  aceita_nulo boolean not null default false,
  descricao   text not null,
  updated_by  uuid references auth.users (id) on delete set null,
  updated_at  timestamptz not null default now(),
  constraint settings_valor_do_tipo
    check (jsonb_typeof(valor) = tipo or (aceita_nulo and jsonb_typeof(valor) = 'null'))
);
comment on table public.settings is
  'Parâmetros das regras de negócio e chaves de contingência. Alterados só por `set_setting` (gestão), com auditoria.';

create index settings_updated_by_idx on public.settings (updated_by);

alter table public.settings enable row level security;

create policy settings_select_gestao on public.settings
  for select to authenticated
  using ((select private.has_role('gestao')));

grant select on public.settings to authenticated;
-- O servidor lê as chaves de contingência com a chave secreta (não há dado pessoal aqui).
grant select on public.settings to service_role;

create function public.set_setting(p_chave text, p_valor jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_atual public.settings;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not private.has_role('gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into v_atual from public.settings where chave = p_chave for update;
  if not found then
    raise exception 'setting_not_found' using errcode = 'P0002';
  end if;
  if p_valor is null
     or not (jsonb_typeof(p_valor) = v_atual.tipo or (v_atual.aceita_nulo and jsonb_typeof(p_valor) = 'null')) then
    raise exception 'setting_invalid_type' using errcode = '22023';
  end if;

  update public.settings
     set valor = p_valor, updated_by = (select auth.uid()), updated_at = now()
   where chave = p_chave;

  perform private.audit('configuracao_alterada', 'settings', p_chave,
                        jsonb_build_object('antes', v_atual.valor, 'depois', p_valor));
end
$$;
grant execute on function public.set_setting(text, jsonb) to authenticated;

insert into public.settings (chave, valor, tipo, descricao) values
  ('captcha_ativo', 'true', 'boolean',
   'Turnstile ligado. Desligar só em queda da Cloudflare: os limites por IP e por conta ficam mais rígidos (V28).'),
  ('modo_instabilidade', 'false', 'boolean',
   'Pausa envio de cupom e resgate e mostra aviso no app. Ligar em queda ou lentidão do Supabase (V29).');
