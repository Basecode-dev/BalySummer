-- D34, infraestrutura (Dia 1 do sprint): sessão e papel conferidos no banco, auditoria com ator explícito, papéis da
-- equipe sem auditor sênior, lista de impedidos, aparelhos da equipe, celular opcional, parâmetros do cadastro, o hook
-- de e-mail que descarta (ligado só no dev) e o auxiliar dos testes pgTAP.
-- Plano v3 §5.1 e §5.3; specs S-01, S-02 e S-08; DECISOES-DIA-0 R1, R3, R4, R5 e §4.
--
-- Expandir → migrar → contrair (regra 12). As funções da Fase 1 que os domínios ainda vão converter (cupom no Dia 2,
-- moderação e resgate no Dia 3) continuam chamando `private.has_role` e a assinatura antiga de `private.audit`. As
-- duas saem com DROP na migração que converter o último uso; até lá ficam na lista "pendentes de conversão" do
-- `000_invariantes`, que só pode encolher. Apagá-las agora quebraria essas funções em tempo de execução: o PL/pgSQL
-- só resolve as chamadas quando roda.

-- =====================================================================================================================
-- 1. Papéis da equipe (S-02; R1: um só nível de auditor; R4: sem endereço da equipe)
-- =====================================================================================================================
update public.admin_roles set papel = 'auditor' where papel = 'auditor_senior';

alter table public.admin_roles
  drop constraint admin_roles_papel_check,
  add constraint admin_roles_papel_check check (papel in ('auditor', 'logistica', 'gestao', 'leitura')),
  add column nome              text check (char_length(nome) between 3 and 120),
  -- HMAC do CPF (mesma chave do perfil): uma conta por pessoa e conflito de interesse por CPF.
  add column cpf_hash          text check (cpf_hash ~ '^[0-9a-f]{64}$'),
  add column origem            text not null default 'app' check (origem in ('app', 'teste')),
  add column convite_expira_em timestamptz,
  -- Preenchido quando a pessoa cadastra o TOTP (staff_activate). Sem ele, o papel não vale.
  add column ativado_em        timestamptz,
  -- Revogação vale na hora: private.papel lê esta coluna a cada chamada.
  add column revogado_em       timestamptz;

-- As contas da equipe que já existem no BalySummer são de teste e já tinham o papel valendo (o projeto de produção
-- nasce vazio, D37: lá esta linha não altera nada).
update public.admin_roles set ativado_em = created_at, origem = 'teste' where ativado_em is null;

create unique index admin_roles_cpf_hash_ativo_uniq on public.admin_roles (cpf_hash) where revogado_em is null;
-- Busca por CPF que inclui as contas revogadas (conta impedida, cadastro do participante).
create index admin_roles_cpf_hash_idx on public.admin_roles (cpf_hash) where cpf_hash is not null;

-- O hash do CPF fica fora do GRANT: ninguém o lê pela API.
revoke select on public.admin_roles from authenticated;
grant select (user_id, papel, nome, criado_por, created_at, convite_expira_em, ativado_em, revogado_em)
  on public.admin_roles to authenticated;

-- =====================================================================================================================
-- 2. Sessão e papel conferidos no banco (D34)
-- =====================================================================================================================
-- `auth.sessions` e `auth.mfa_amr_claims` só são legíveis pelo dono das migrações (`postgres`): as duas funções são
-- `security definer` com dono `postgres`. No Free, `not_after` vem nulo e o time-box do Auth não existe: o limite de
-- 8 h da equipe é conferido aqui, por `sessions.created_at`.
create function private.sessao_valida(p_uid uuid, p_sid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_uid is not null
     and p_sid is not null
     and exists (
           select 1
             from auth.sessions s
            where s.id = p_sid
              and s.user_id = p_uid
              and (s.not_after is null or s.not_after > now())
              -- Equipe (qualquer linha em admin_roles, inclusive revogada): sessão de no máximo 8 h.
              and (s.created_at > now() - interval '8 hours'
                   or not exists (select 1 from public.admin_roles r where r.user_id = p_uid))
         );
$$;
alter function private.sessao_valida(uuid, uuid) owner to postgres;
revoke execute on function private.sessao_valida(uuid, uuid) from public, anon, authenticated, service_role;
comment on function private.sessao_valida(uuid, uuid) is
  'D34: a sessão existe em auth.sessions, é do usuário e não venceu; na equipe, foi criada há menos de 8 h.';

-- Uma função só para a RLS e para as escritas (S-02). Sem hierarquia: compara com a lista exata de papéis da ação.
-- As conferências vão da mais barata à mais cara, cada uma só se a anterior passou.
create function private.papel(p_uid uuid, p_sid uuid, variadic p_papeis text[])
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_uid is null or p_sid is null then
    return false;
  end if;
  if not exists (select 1 from public.admin_roles r
                  where r.user_id = p_uid and r.papel = any (p_papeis)
                    and r.ativado_em is not null and r.revogado_em is null) then
    return false;
  end if;
  if not private.sessao_valida(p_uid, p_sid) then
    return false;
  end if;
  if not exists (select 1 from auth.sessions s where s.id = p_sid and s.aal = 'aal2') then
    return false;
  end if;
  if not exists (select 1 from auth.mfa_amr_claims c
                  where c.session_id = p_sid and c.authentication_method = 'totp'
                    and c.created_at > now() - interval '8 hours') then
    return false;
  end if;
  return exists (select 1 from auth.mfa_factors f
                  where f.user_id = p_uid and f.factor_type = 'totp' and f.status = 'verified');
end
$$;
alter function private.papel(uuid, uuid, text[]) owner to postgres;
revoke execute on function private.papel(uuid, uuid, text[]) from public, anon, service_role;
-- As políticas de RLS chamam a função em nome de quem consulta; as funções de escrita, como dono.
grant execute on function private.papel(uuid, uuid, text[]) to authenticated;
comment on function private.papel(uuid, uuid, text[]) is
  'D34 (S-02): papel ativado e não revogado, sessão válida (equipe: ≤ 8 h), aal2, TOTP há menos de 8 h e fator verificado.';

-- As políticas que liam o papel pelo JWT passam a conferir a sessão viva no banco: o token de quem saiu, ainda dentro
-- do `exp`, deixa de ler (S-02 A6). Na RLS, os argumentos vêm do JWT de quem consulta.
alter policy admin_roles_select on public.admin_roles
  using ((select auth.uid()) = user_id
         or (select private.papel((select auth.uid()), (select (auth.jwt() ->> 'session_id')::uuid), 'gestao')));
alter policy audit_log_select_gestao on public.audit_log
  using ((select private.papel((select auth.uid()), (select (auth.jwt() ->> 'session_id')::uuid), 'gestao')));
alter policy settings_select_gestao on public.settings
  using ((select private.papel((select auth.uid()), (select (auth.jwt() ->> 'session_id')::uuid), 'gestao')));
alter policy lgpd_requests_select on public.lgpd_requests
  using ((select auth.uid()) = user_id
         or (select private.papel((select auth.uid()), (select (auth.jwt() ->> 'session_id')::uuid), 'gestao')));
alter policy product_points_history_select on public.product_points_history
  using ((select private.papel((select auth.uid()), (select (auth.jwt() ->> 'session_id')::uuid), 'gestao')));

-- PENDENTE DE CONVERSÃO: só as funções da Fase 1 ainda usam has_role. Sai com DROP junto da última delas. Até lá,
-- deixa de reconhecer o auditor sênior (não existe mais) e passa a exigir papel ativado e não revogado (um convite
-- ainda não ativado não vale, nem nas funções antigas).
create or replace function private.has_role(p_papel text)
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
              and r.ativado_em is not null
              and r.revogado_em is null
              and (r.papel = p_papel or r.papel = 'gestao')
         );
$$;

-- =====================================================================================================================
-- 3. Auditoria com ator explícito (com a chave secreta, auth.uid() é nulo)
-- =====================================================================================================================
create function private.audit(p_actor uuid, p_acao text, p_entidade text, p_entidade_id text,
                              p_dados jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_actor is null then
    raise exception 'audit_sem_ator' using errcode = '22004';
  end if;
  -- Nunca dado pessoal em `dados` (CPF, e-mail, celular, endereço, nome, IP).
  insert into public.audit_log (actor, acao, entidade, entidade_id, dados)
  values (p_actor, p_acao, p_entidade, p_entidade_id, coalesce(p_dados, '{}'::jsonb));
end
$$;
revoke execute on function private.audit(uuid, text, text, text, jsonb) from public, anon, authenticated, service_role;

-- PENDENTE DE CONVERSÃO: a assinatura antiga só existe para as funções da Fase 1 (chamadas por `authenticated`) e
-- passa a recusar a gravação sem usuário logado, em vez de registrar ator nulo.
create or replace function private.audit(p_acao text, p_entidade text, p_entidade_id text,
                                         p_dados jsonb default '{}'::jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.audit((select auth.uid()), p_acao, p_entidade, p_entidade_id, p_dados);
$$;

-- =====================================================================================================================
-- 4. Impedidos (R3: só funcionários da Baly) e aparelhos da equipe (conflito de interesse por aparelho, S-02)
-- =====================================================================================================================
create table private.staff_impedidos (
  cpf_hash     text primary key check (cpf_hash ~ '^[0-9a-f]{64}$'),
  -- `baly`: lista entregue pela Baly; `teste`: só no BalySummer (seed e pgTAP).
  origem       text not null check (origem in ('baly', 'teste')),
  -- Sem chave estrangeira, como na auditoria: a lista não muda se a pessoa da equipe sair.
  incluido_por uuid,
  incluido_em  timestamptz not null default now()
);
comment on table private.staff_impedidos is
  'CPFs (HMAC) de funcionários da Baly, vedados pelo regulamento. O cadastro com CPF da lista é recusado (cpf_impedido).';
alter table private.staff_impedidos enable row level security;

create table private.staff_devices (
  device_hash text not null check (device_hash ~ '^[0-9a-f]{64}$'),
  user_id     uuid not null references auth.users (id) on delete cascade,
  first_seen  timestamptz not null default now(),
  last_seen   timestamptz not null default now(),
  primary key (device_hash, user_id)
);
comment on table private.staff_devices is
  'Aparelhos usados pela equipe (gravados por log_access_srv). Ligam o auditor a contas de participantes (conta ligada).';
create index staff_devices_user_idx on private.staff_devices (user_id);
alter table private.staff_devices enable row level security;

-- =====================================================================================================================
-- 5. Celular opcional (R5, expandir): o formato continua conferido quando há valor; sem celular, a UF fica nula
-- =====================================================================================================================
alter table public.profiles
  drop constraint profiles_dados_completos,
  add constraint profiles_dados_completos check (
    anonimizado_em is not null or (nome is not null and cpf_enc is not null and nascimento is not null)
  );

-- =====================================================================================================================
-- 6. Parâmetros do cadastro (S-01)
-- =====================================================================================================================
insert into public.settings (chave, valor, tipo, aceita_nulo, minimo, maximo, formato, descricao) values
  ('idade_minima', '18', 'number', false, 18, 21, null,
   'Idade mínima para participar, conferida no fuso de São Paulo no cadastro e na confirmação.'),
  ('versao_regulamento', '"1.0"', 'string', false, null, null, '^[0-9A-Za-z][0-9A-Za-z._-]{0,39}$',
   'Versão vigente do regulamento aceita no cadastro. PROVISÓRIA até o texto final da Baly.'),
  ('versao_privacidade', '"1.0"', 'string', false, null, null, '^[0-9A-Za-z][0-9A-Za-z._-]{0,39}$',
   'Versão vigente da política de privacidade aceita no cadastro. PROVISÓRIA até o texto final da Baly.'),
  ('versao_marketing', '"1.0"', 'string', false, null, null, '^[0-9A-Za-z][0-9A-Za-z._-]{0,39}$',
   'Versão vigente do texto do consentimento de marketing. PROVISÓRIA até o texto final da Baly.');

-- =====================================================================================================================
-- 7. Send Email Hook que descarta (só ligado no dev, pela seção [remotes] do config.toml)
-- =====================================================================================================================
-- O payload traz o código de verificação: a função não grava nem registra nada. Sem `security definer` (roda como
-- `supabase_auth_admin`, que só recebe o necessário). No dev, o código sai só pelo atalho de `apps/cli/src/dev/`.
create function private.descartar_email(event jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select '{}'::jsonb;
$$;
revoke execute on function private.descartar_email(jsonb) from public, anon, authenticated, service_role;
grant usage on schema private to supabase_auth_admin;
grant execute on function private.descartar_email(jsonb) to supabase_auth_admin;
comment on function private.descartar_email(jsonb) is
  'Send Email Hook do dev: descarta a mensagem (devolve {}). URI: pg-functions://postgres/private/descartar_email.';

-- =====================================================================================================================
-- 8. Auxiliar dos testes pgTAP: sessão de teste sem Auth de verdade (S-02)
-- =====================================================================================================================
-- Roda com os direitos de quem chama (não é `security definer`): só quem já pode gravar em auth.* (o `postgres` dos
-- testes) consegue usá-la. Nenhum papel da API alcança o schema.
create schema tests;
revoke all on schema tests from public, anon, authenticated, service_role;
comment on schema tests is 'Auxiliares dos testes pgTAP. Fora da API; as funções rodam com os direitos de quem chama.';

create function tests.sessao(p_uid uuid, p_aal text default 'aal1', p_criada_ha interval default interval '0',
                             p_totp boolean default false)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_sid uuid := gen_random_uuid();
  v_em  timestamptz := now() - coalesce(p_criada_ha, interval '0');
begin
  insert into auth.users (id, email, email_confirmed_at, created_at, updated_at)
  values (p_uid, p_uid::text || '@teste.local', v_em, v_em, v_em)
  on conflict (id) do nothing;

  insert into auth.sessions (id, user_id, created_at, updated_at, aal)
  values (v_sid, p_uid, v_em, v_em, p_aal::auth.aal_level);

  if p_totp then
    insert into auth.mfa_amr_claims (id, session_id, authentication_method, created_at, updated_at)
    values (gen_random_uuid(), v_sid, 'totp', v_em, v_em);
    if not exists (select 1 from auth.mfa_factors f
                    where f.user_id = p_uid and f.factor_type = 'totp' and f.status = 'verified') then
      insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
      values (gen_random_uuid(), p_uid, 'teste ' || v_sid::text, 'totp', 'verified', v_em, v_em);
    end if;
  end if;
  return v_sid;
end
$$;
revoke execute on function tests.sessao(uuid, text, interval, boolean) from public, anon, authenticated, service_role;
comment on function tests.sessao(uuid, text, interval, boolean) is
  'pgTAP: cria (dentro da transação do teste) o usuário, se faltar, e uma sessão com aal e idade escolhidos; com '
  'p_totp, também o amr de TOTP e um fator verificado. Devolve o session_id.';
