-- Contas: perfil do participante, consentimentos, aparelhos, registros de acesso, pedidos LGPD e avisos.
-- BRIEFING §6 e §8.7; plano §5.8 e §6; skill lgpd-dados-pessoais.
--
-- Regra de exposição: o participante tem o token da própria sessão e pode chamar a API direto, fora do site. Por isso
-- o que ele lê de cada tabela é decidido por GRANT de coluna + RLS, e colunas internas (situação antifraude, hashes)
-- ficam fora do GRANT. A equipe lê dados de participantes por função, que devolve só o que cada papel pode ver.

-- =====================================================================================================================
-- 1. Perfil do participante
-- =====================================================================================================================
create table public.profiles (
  id                uuid primary key references auth.users (id) on delete cascade,
  nome              text check (char_length(nome) between 3 and 120),
  -- HMAC-SHA256 do CPF com pepper (hex): unicidade e busca sem guardar o CPF em claro.
  cpf_hash          text not null unique check (cpf_hash ~ '^[0-9a-f]{64}$'),
  -- AES-256-GCM feito no servidor, com versão da chave: v1:<iv>:<cifra>:<tag>.
  cpf_enc           text check (cpf_enc ~ '^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'),
  nascimento        date,
  telefone_enc      text check (telefone_enc ~ '^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'),
  -- Derivada do DDD do celular; alimenta o sinal "UF do cupom diferente da do participante".
  uf                text check (uf ~ '^[A-Z]{2}$'),
  status            text not null default 'ativo' check (status in ('ativo', 'sinalizado', 'bloqueado')),
  -- Resultado da consulta opcional ao Serpro (O14).
  cpf_verificado_em timestamptz,
  cpf_verificacao   text,
  -- Contas criadas pela CLI no desenvolvimento ficam marcadas para a limpeza da Fase 11 (D28).
  origem            text not null default 'app' check (origem in ('app', 'teste')),
  -- Exclusão a pedido do titular: os dados pessoais são apagados e a linha fica, para o livro-razão fechar.
  anonimizado_em    timestamptz,
  created_at        timestamptz not null default now(),
  constraint profiles_dados_completos check (
    anonimizado_em is not null
    or (nome is not null and cpf_enc is not null and nascimento is not null and telefone_enc is not null)
  )
);
comment on table public.profiles is
  'Participante. CPF e celular só cifrados; o e-mail fica em auth.users. Escrita só por função.';

create index profiles_status_idx on public.profiles (status) where status <> 'ativo';

alter table public.profiles enable row level security;

create policy profiles_select on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);

-- Fora do GRANT: cpf_hash, status (não revelar "sinalizado"), verificação do CPF, origem e anonimização.
grant select (id, nome, cpf_enc, nascimento, telefone_enc, uf, created_at) on public.profiles to authenticated;

-- =====================================================================================================================
-- 2. Consentimentos (só inserção; cada mudança é uma linha nova)
-- =====================================================================================================================
-- Igual a `forbid_change`, com uma exceção: a exclusão em cascata, quando a conta inteira é removida (cadastro não
-- confirmado em 7 dias). Um DELETE direto continua recusado.
create function private.forbid_change_except_cascade()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'append_only: a tabela % só aceita inserção', tg_table_name using errcode = '42501';
end
$$;

create table public.consents (
  id        bigint generated always as identity primary key,
  user_id   uuid not null references public.profiles (id) on delete cascade,
  tipo      text not null check (tipo in ('regulamento', 'privacidade', 'marketing')),
  versao    text not null check (char_length(versao) between 1 and 40),
  concedido boolean not null,
  at        timestamptz not null default now(),
  ip_hash   text check (ip_hash ~ '^[0-9a-f]{64}$')
);
comment on table public.consents is
  'Histórico de consentimentos (LGPD). Só inserção: revogar o marketing é uma linha nova com concedido = false.';

create index consents_user_idx on public.consents (user_id, tipo, at desc);

create trigger consents_no_update_delete
  before update or delete on public.consents
  for each row execute function private.forbid_change_except_cascade();
create trigger consents_no_truncate
  before truncate on public.consents
  for each statement execute function private.forbid_change();

alter table public.consents enable row level security;

create policy consents_select on public.consents
  for select to authenticated
  using ((select auth.uid()) = user_id);

grant select (id, user_id, tipo, versao, concedido, at) on public.consents to authenticated;

-- =====================================================================================================================
-- 3. Aparelhos (sinal antifraude; o identificador vem de cookie criado pelo servidor, V35)
-- =====================================================================================================================
create table private.devices (
  device_hash text not null check (device_hash ~ '^[0-9a-f]{64}$'),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  first_seen  timestamptz not null default now(),
  last_seen   timestamptz not null default now(),
  primary key (device_hash, user_id)
);
create index devices_user_idx on private.devices (user_id);
alter table private.devices enable row level security;

-- =====================================================================================================================
-- 4. Registros de acesso (Marco Civil, art. 15: 6 meses, em sigilo; V27)
-- =====================================================================================================================
create table private.access_logs (
  id              bigint generated always as identity primary key,
  -- Sem chave estrangeira: o registro precisa sobreviver à exclusão da conta até completar 6 meses.
  user_id         uuid not null,
  -- IP cifrado no servidor (AES-256-GCM). Nunca em claro.
  ip_enc          text not null check (ip_enc ~ '^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'),
  ocorrido_em     timestamptz not null default now(),
  fuso            text not null default 'UTC' check (char_length(fuso) between 1 and 64),
  -- Só o caminho, sem parâmetros: evita dado pessoal em registro.
  rota            text check (char_length(rota) <= 200 and rota !~ '[?#]'),
  user_agent_hash text check (user_agent_hash ~ '^[0-9a-f]{64}$')
);
comment on table private.access_logs is
  'Registros de acesso do Marco Civil. Leitura só pela gestão, mediante ordem judicial e com auditoria. Retenção de 6 meses por job.';

create index access_logs_ocorrido_idx on private.access_logs (ocorrido_em);
create index access_logs_user_idx on private.access_logs (user_id, ocorrido_em desc);
alter table private.access_logs enable row level security;

create function public.log_access(
  p_ip_enc text,
  p_rota text default null,
  p_user_agent_hash text default null,
  p_fuso text default 'UTC'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  insert into private.access_logs (user_id, ip_enc, fuso, rota, user_agent_hash)
  values (v_uid, p_ip_enc, coalesce(p_fuso, 'UTC'), p_rota, p_user_agent_hash);
end
$$;
grant execute on function public.log_access(text, text, text, text) to authenticated;

-- =====================================================================================================================
-- 5. Pedidos do titular (LGPD)
-- =====================================================================================================================
create table public.lgpd_requests (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  tipo          text not null check (tipo in ('exclusao')),
  status        text not null default 'pendente' check (status in ('pendente', 'executado')),
  executado_por uuid references auth.users (id) on delete set null,
  executado_em  timestamptz,
  at            timestamptz not null default now(),
  constraint lgpd_requests_execucao check ((status = 'executado') = (executado_em is not null))
);
comment on table public.lgpd_requests is
  'Pedido de exclusão de conta. A equipe executa em até 15 dias, porque pode haver resgate em andamento.';

create unique index lgpd_requests_um_pendente on public.lgpd_requests (user_id, tipo) where status = 'pendente';
create index lgpd_requests_fila_idx on public.lgpd_requests (status, at);
create index lgpd_requests_executado_por_idx on public.lgpd_requests (executado_por);

alter table public.lgpd_requests enable row level security;

create policy lgpd_requests_select on public.lgpd_requests
  for select to authenticated
  using ((select auth.uid()) = user_id or (select private.has_role('gestao')));

grant select (id, user_id, tipo, status, at, executado_em) on public.lgpd_requests to authenticated;

-- =====================================================================================================================
-- 6. Avisos dentro do app (sino)
-- =====================================================================================================================
create table public.notifications (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  tipo       text not null check (tipo ~ '^[a-z][a-z0-9_]*$'),
  titulo     text not null check (char_length(titulo) between 1 and 120),
  texto      text not null check (char_length(texto) between 1 and 500),
  lida       boolean not null default false,
  created_at timestamptz not null default now()
);

create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_nao_lidas_idx on public.notifications (user_id) where not lida;

alter table public.notifications enable row level security;

create policy notifications_select on public.notifications
  for select to authenticated
  using ((select auth.uid()) = user_id);

grant select on public.notifications to authenticated;

-- Único caminho de criação de aviso: de dentro das funções de negócio.
create function private.notify(p_user_id uuid, p_tipo text, p_titulo text, p_texto text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, tipo, titulo, texto) values (p_user_id, p_tipo, p_titulo, p_texto);
$$;

-- Marca como lidos os avisos de quem chama e devolve quantos eram.
create function public.mark_notifications_read()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_total integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  update public.notifications set lida = true where user_id = v_uid and not lida;
  get diagnostics v_total = row_count;
  return v_total;
end
$$;
grant execute on function public.mark_notifications_read() to authenticated;
