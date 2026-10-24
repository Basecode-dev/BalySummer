-- Conta do participante na D34 (S-01; DECISOES-DIA-0 §2 S-01, R3, R5, §4.4 e §4.5): cadastro pendente e criação do
-- perfil na confirmação, CPF impedido, contadores no fuso de São Paulo, bloqueio de login, registro de acesso (Marco
-- Civil), perfil, consentimento, pedidos LGPD (só registro), resumo e avisos. Separada da `d34_infra` pelo tamanho.
--
-- Toda função é `security definer`, `search_path = ''` e executável só por `service_role`. As que recebem a sessão
-- conferem `private.sessao_valida` antes de tudo. As escritas sem sessão (cadastro pendente, contadores, bloqueio,
-- avisos de segurança e limpeza) são exceções declaradas da D34, listadas no `000_invariantes`, cada uma com as
-- conferências próprias. Recusa que precisa deixar rastro é devolvida (`{ok: false, motivo}`), não lançada.
-- Formatos aceitos: HMAC em hex (64 caracteres) e cifra `v<n>:<iv>:<cifra>:<tag>` (AES-256-GCM, feita no servidor).

-- =====================================================================================================================
-- 1. Contadores no fuso de São Paulo e bloqueio de login (AC-23)
-- =====================================================================================================================
-- Origem à meia-noite de São Paulo (-03, sem horário de verão desde 2019): a janela diária vira às 03:00 UTC.
create function private.inicio_janela(p_janela interval, p_em timestamptz)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select date_bin(p_janela, p_em, timestamptz '2000-01-01 00:00:00-03');
$$;

-- Conta um acerto e diz se ainda está dentro do limite. Quem chama DEVOLVE a recusa: uma exceção desfaria a contagem.
create function private.contar(p_chave text, p_limite integer, p_janela interval)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_contador integer;
begin
  if p_chave is null or p_limite is null or p_limite < 1
     or p_janela is null or p_janela <= interval '0' or p_janela > interval '1 day' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  insert into private.rate_limits as r (chave, janela, contador)
  values (p_chave, private.inicio_janela(p_janela, now()), 1)
  on conflict (chave, janela) do update set contador = r.contador + 1
  returning r.contador into v_contador;
  return v_contador <= p_limite;
end
$$;

create index rate_limits_janela_idx on private.rate_limits (janela);

-- Exceção declarada da D34 (sem sessão): a chave já chega como HMAC, com prefixo por uso (S-01).
create function public.rate_hit_srv(p_chave text, p_limite integer, p_janela interval)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_chave is null or p_chave !~ '^[a-z_]+:[0-9a-f]{64}$' then
    raise exception 'invalid_key' using errcode = '22023';
  end if;
  return private.contar(p_chave, p_limite, p_janela);
end
$$;

-- Bloqueio de login por chave (HMAC do e-mail + faixa de IP): a 5ª falha em 15 min bloqueia por 15 min.
create unlogged table private.login_bloqueios (
  chave         text primary key check (chave ~ '^[a-z_]+:[0-9a-f]{64}$'),
  falhas        integer not null default 1 check (falhas >= 1),
  inicio        timestamptz not null default now(),
  bloqueado_ate timestamptz
);
create index login_bloqueios_inicio_idx on private.login_bloqueios (inicio);
alter table private.login_bloqueios enable row level security;

-- Exceção declarada da D34 (sem sessão). A consulta não conta.
create function public.login_check_srv(p_chave text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ate timestamptz;
begin
  if p_chave is null or p_chave !~ '^[a-z_]+:[0-9a-f]{64}$' then
    raise exception 'invalid_key' using errcode = '22023';
  end if;
  select b.bloqueado_ate into v_ate from private.login_bloqueios b where b.chave = p_chave and b.bloqueado_ate > now();
  if v_ate is null then
    return jsonb_build_object('bloqueado', false);
  end if;
  return jsonb_build_object('bloqueado', true, 'ate', v_ate);
end
$$;

-- Exceção declarada da D34 (sem sessão). A falha conta; janela de 15 min a partir da primeira; bloqueio vencido zera.
create function public.login_fail_srv(p_chave text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_falhas integer;
  v_ate    timestamptz;
begin
  if p_chave is null or p_chave !~ '^[a-z_]+:[0-9a-f]{64}$' then
    raise exception 'invalid_key' using errcode = '22023';
  end if;
  insert into private.login_bloqueios as b (chave) values (p_chave)
  on conflict (chave) do update
     set falhas        = case when b.inicio <= now() - interval '15 minutes' or b.bloqueado_ate <= now()
                              then 1 else b.falhas + 1 end,
         inicio        = case when b.inicio <= now() - interval '15 minutes' or b.bloqueado_ate <= now()
                              then now() else b.inicio end,
         bloqueado_ate = case when b.inicio <= now() - interval '15 minutes' or b.bloqueado_ate <= now()
                              then null else b.bloqueado_ate end
  returning b.falhas, b.bloqueado_ate into v_falhas, v_ate;
  if v_ate is null and v_falhas >= 5 then
    v_ate := now() + interval '15 minutes';
    update private.login_bloqueios set bloqueado_ate = v_ate where chave = p_chave;
  end if;
  return jsonb_build_object('bloqueado', v_ate is not null and v_ate > now(), 'ate', v_ate, 'falhas', v_falhas);
end
$$;

-- Exceção declarada da D34 (sem sessão): 50 falhas de login na hora para um e-mail, somando todas as faixas de IP
-- (contadas pelo serviço com rate_hit_srv), viram um aviso no sino do titular. Não bloqueia; um aviso por hora.
create function public.login_alerta_srv(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
begin
  if p_email is null or char_length(p_email) > 254 or position('@' in p_email) < 2 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select u.id into v_uid
    from auth.users u
    join public.profiles p on p.id = u.id
   where u.email = lower(btrim(p_email)) and not u.is_sso_user and p.anonimizado_em is null;
  if v_uid is null or not private.contar('alerta_login:' || v_uid::text, 1, interval '1 hour') then
    return jsonb_build_object('avisado', false);
  end if;
  perform private.notify(v_uid, 'login_tentativas', 'Tentativas de acesso',
                         'Houve muitas tentativas de entrar na sua conta com senha errada. Se não foi você, troque sua senha.');
  return jsonb_build_object('avisado', true);
end
$$;

-- Exceção declarada da D34 (sem sessão): limpeza dos contadores vencidos, em lotes (o job chama de hora em hora).
create function public.limpar_contadores_srv(p_limite integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limite     integer := least(greatest(coalesce(p_limite, 10000), 1), 100000);
  v_contadores integer;
  v_bloqueios  integer;
begin
  delete from private.rate_limits r
   where r.ctid in (select x.ctid from private.rate_limits x where x.janela < now() - interval '2 days' limit v_limite);
  get diagnostics v_contadores = row_count;
  delete from private.login_bloqueios b
   where b.chave in (select x.chave from private.login_bloqueios x
                      where x.inicio < now() - interval '1 day' and (x.bloqueado_ate is null or x.bloqueado_ate < now())
                      limit v_limite);
  get diagnostics v_bloqueios = row_count;
  return jsonb_build_object('contadores', v_contadores, 'bloqueios', v_bloqueios);
end
$$;

-- =====================================================================================================================
-- 2. Cadastro pendente (o CPF só é reservado na confirmação) e criação do perfil
-- =====================================================================================================================
create function private.idade_ok(p_nascimento date)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_nascimento is not null
     and p_nascimento >= date '1900-01-01'
     and p_nascimento <= ((now() at time zone 'America/Sao_Paulo')::date
                          - make_interval(years => (private.setting('idade_minima') #>> '{}')::integer))::date;
$$;

create table private.cadastros_pendentes (
  user_id            uuid primary key references auth.users (id) on delete cascade,
  email_hash         text not null check (email_hash ~ '^[0-9a-f]{64}$'),
  -- Sem unicidade: dois pendentes podem ter o mesmo CPF; fica com ele quem confirmar primeiro (S-01).
  cpf_hash           text not null check (cpf_hash ~ '^[0-9a-f]{64}$'),
  -- Nome, CPF, nascimento e celular cifrados pelo servidor (AAD cadastros_pendentes.dados:<user_id>).
  dados_enc          text not null check (char_length(dados_enc) <= 4096
                                          and dados_enc ~ '^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'),
  marketing          boolean not null,
  -- Versões dos termos vigentes quando a pessoa aceitou.
  versao_regulamento text not null check (char_length(versao_regulamento) between 1 and 40),
  versao_privacidade text not null check (char_length(versao_privacidade) between 1 and 40),
  versao_marketing   text not null check (char_length(versao_marketing) between 1 and 40),
  ip_hash            text check (ip_hash ~ '^[0-9a-f]{64}$'),
  device_hash        text check (device_hash ~ '^[0-9a-f]{64}$'),
  -- Nº do envio do código: compõe a chave das tentativas (5 erros invalidam o código).
  envios             smallint not null default 1 check (envios between 1 and 1000),
  created_at         timestamptz not null default now(),
  expira_em          timestamptz not null default now() + interval '24 hours'
);
comment on table private.cadastros_pendentes is
  'Cadastro ainda não confirmado (S-01). Dados pessoais só cifrados; o perfil nasce na confirmação (create_profile).';
create index cadastros_pendentes_email_idx on private.cadastros_pendentes (email_hash);
create index cadastros_pendentes_cpf_idx on private.cadastros_pendentes (cpf_hash);
create index cadastros_pendentes_expira_idx on private.cadastros_pendentes (expira_em);
alter table private.cadastros_pendentes enable row level security;

-- Exceção declarada da D34 (sem sessão): diz só se o CPF está na lista de impedidos (R3). Não grava nada.
create function public.cpf_impedido_srv(p_cpf_hash text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_cpf_hash is null or p_cpf_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  return exists (select 1 from private.staff_impedidos i where i.cpf_hash = p_cpf_hash);
end
$$;

-- Exceção declarada da D34 (a sessão ainda não existe): o usuário acabou de nascer no Auth (< 5 min) e não confirmou o
-- e-mail; nunca sobrescreve um pendente; idade conferida no fuso de SP sem gravar o nascimento em claro.
create function public.signup_pending_save(p_user_id uuid, p_email_hash text, p_cpf_hash text, p_dados_enc text,
                                           p_nascimento date, p_marketing boolean, p_ip_hash text, p_device_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_confirmado timestamptz;
  v_criado     timestamptz;
  v_expira     timestamptz;
begin
  if p_user_id is null or p_marketing is null
     or coalesce(p_email_hash, '') !~ '^[0-9a-f]{64}$'
     or coalesce(p_cpf_hash, '') !~ '^[0-9a-f]{64}$'
     or coalesce(p_dados_enc, '') !~ '^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'
     or char_length(p_dados_enc) > 4096
     or (p_ip_hash is not null and p_ip_hash !~ '^[0-9a-f]{64}$')
     or (p_device_hash is not null and p_device_hash !~ '^[0-9a-f]{64}$') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  select u.email_confirmed_at, u.created_at into v_confirmado, v_criado from auth.users u where u.id = p_user_id;
  if not found or v_confirmado is not null or v_criado is null or v_criado < now() - interval '5 minutes' then
    return jsonb_build_object('ok', false, 'motivo', 'usuario_invalido');
  end if;
  if exists (select 1 from private.staff_impedidos i where i.cpf_hash = p_cpf_hash) then
    return jsonb_build_object('ok', false, 'motivo', 'cpf_impedido');
  end if;
  if not private.idade_ok(p_nascimento) then
    return jsonb_build_object('ok', false, 'motivo', 'inelegivel');
  end if;

  insert into private.cadastros_pendentes (user_id, email_hash, cpf_hash, dados_enc, marketing, versao_regulamento,
                                           versao_privacidade, versao_marketing, ip_hash, device_hash)
  values (p_user_id, p_email_hash, p_cpf_hash, p_dados_enc, p_marketing,
          private.setting('versao_regulamento') #>> '{}', private.setting('versao_privacidade') #>> '{}',
          private.setting('versao_marketing') #>> '{}', p_ip_hash, p_device_hash)
  on conflict (user_id) do nothing
  returning expira_em into v_expira;
  if v_expira is null then
    return jsonb_build_object('ok', false, 'motivo', 'pendente_existente');
  end if;
  return jsonb_build_object('ok', true, 'expira_em', v_expira);
end
$$;

-- Exceção declarada da D34 (sem sessão): diz se há pendente válido para o e-mail (reenvio) e o nº do envio; com
-- p_novo_envio, conta mais um envio. Não devolve dado pessoal.
create function public.signup_pending_status(p_email_hash text, p_novo_envio boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user   uuid;
  v_envios smallint;
begin
  if p_email_hash is null or p_email_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select c.user_id, c.envios into v_user, v_envios
    from private.cadastros_pendentes c
   where c.email_hash = p_email_hash and c.expira_em > now()
   order by c.created_at desc
   limit 1
     for update;
  if v_user is not null and coalesce(p_novo_envio, false) then
    update private.cadastros_pendentes set envios = envios + 1 where user_id = v_user returning envios into v_envios;
  end if;
  return jsonb_build_object('pendente', v_user is not null, 'envios', v_envios);
end
$$;

-- Com sessão (logo depois do verifyOtp): e-mail confirmado e pendente não vencido → os dados cifrados, para o servidor.
create function public.signup_pending_get(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p private.cadastros_pendentes;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into v_p from private.cadastros_pendentes c where c.user_id = p_user_id;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'sem_pendente');
  end if;
  if not exists (select 1 from auth.users u where u.id = p_user_id and u.email_confirmed_at is not null) then
    return jsonb_build_object('ok', false, 'motivo', 'email_nao_confirmado');
  end if;
  if v_p.expira_em <= now() then
    return jsonb_build_object('ok', false, 'motivo', 'cadastro_expirado');
  end if;
  return jsonb_build_object('ok', true, 'dados_enc', v_p.dados_enc, 'cpf_hash', v_p.cpf_hash);
end
$$;

-- Cria o perfil na confirmação. O CPF é único: quem confirma primeiro fica com ele; o segundo recebe
-- `cpf_indisponivel` (sem exceção) e a dona do CPF recebe aviso no sino. Quem tem papel na equipe não vira participante.
create function public.create_profile(p_user_id uuid, p_session_id uuid, p_nome text, p_cpf_hash text, p_cpf_enc text,
                                      p_nascimento date, p_telefone_enc text, p_uf text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p         private.cadastros_pendentes;
  v_email     text;
  v_dona      uuid;
  v_restricao text;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  -- Celular opcional (R5): sem celular, sem UF; com celular, UF derivada do DDD pelo servidor.
  if p_nome is null or char_length(btrim(p_nome)) not between 3 and 120
     or coalesce(p_cpf_hash, '') !~ '^[0-9a-f]{64}$'
     or coalesce(p_cpf_enc, '') !~ '^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'
     or (p_telefone_enc is not null and p_telefone_enc !~ '^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$')
     or (p_uf is not null and p_uf !~ '^[A-Z]{2}$')
     or ((p_telefone_enc is null) <> (p_uf is null)) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  -- Ordem de travas: perfil (ainda não existe; o índice único do CPF serializa) → pendente do próprio usuário.
  select * into v_p from private.cadastros_pendentes c where c.user_id = p_user_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'sem_pendente');
  end if;
  if v_p.expira_em <= now() then
    return jsonb_build_object('ok', false, 'motivo', 'cadastro_expirado');
  end if;
  select u.email into v_email from auth.users u where u.id = p_user_id and u.email_confirmed_at is not null;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'email_nao_confirmado');
  end if;
  if p_cpf_hash <> v_p.cpf_hash then
    return jsonb_build_object('ok', false, 'motivo', 'cpf_divergente');
  end if;
  if not private.idade_ok(p_nascimento) then
    return jsonb_build_object('ok', false, 'motivo', 'inelegivel');
  end if;
  if exists (select 1 from public.admin_roles r where r.user_id = p_user_id or r.cpf_hash = p_cpf_hash) then
    return jsonb_build_object('ok', false, 'motivo', 'conta_equipe');
  end if;
  if exists (select 1 from private.staff_impedidos i where i.cpf_hash = p_cpf_hash) then
    return jsonb_build_object('ok', false, 'motivo', 'cpf_impedido');
  end if;

  begin
    insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, telefone_enc, uf, origem)
    values (p_user_id, btrim(p_nome), p_cpf_hash, p_cpf_enc, p_nascimento, p_telefone_enc, p_uf,
            -- Contas sintéticas do desenvolvimento usam sempre @teste.local (CLAUDE.md, regra 6).
            case when v_email like '%@teste.local' then 'teste' else 'app' end);
  exception when unique_violation then
    get stacked diagnostics v_restricao = constraint_name;
    if v_restricao is distinct from 'profiles_cpf_hash_key' then
      raise;
    end if;
    select p.id into v_dona from public.profiles p where p.cpf_hash = p_cpf_hash;
    if v_dona is not null then
      perform private.notify(v_dona, 'cpf_tentativa', 'Tentativa de cadastro com seu CPF',
                             'Alguém tentou criar uma conta com o seu CPF. Sua conta continua segura. '
                             'Se não foi você, fale com o suporte.');
    end if;
    perform private.audit(p_user_id, 'cadastro_cpf_indisponivel', 'profiles', null, '{}'::jsonb);
    return jsonb_build_object('ok', false, 'motivo', 'cpf_indisponivel');
  end;

  insert into public.consents (user_id, tipo, versao, concedido, ip_hash) values
    (p_user_id, 'regulamento', v_p.versao_regulamento, true, v_p.ip_hash),
    (p_user_id, 'privacidade', v_p.versao_privacidade, true, v_p.ip_hash),
    (p_user_id, 'marketing', v_p.versao_marketing, v_p.marketing, v_p.ip_hash);
  if v_p.device_hash is not null then
    insert into private.devices as d (device_hash, user_id) values (v_p.device_hash, p_user_id)
    on conflict (device_hash, user_id) do update set last_seen = now();
  end if;
  delete from private.cadastros_pendentes c where c.user_id = p_user_id;
  perform private.audit(p_user_id, 'conta_criada', 'profiles', p_user_id::text, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end
$$;

-- Exceção declarada da D34 (sem sessão; job): devolve até N usuários do Auth sem perfil, sem papel e sem convite há
-- mais de 24 h (inclusive os de pendente vencido) e apaga esses pendentes. O serviço apaga os usuários no Auth.
create function public.signup_pending_expired(p_limite integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuarios uuid[];
begin
  select coalesce(array_agg(x.id), '{}') into v_usuarios
    from (select u.id
            from auth.users u
           where u.created_at < now() - interval '24 hours'
             and not exists (select 1 from public.profiles p where p.id = u.id)
             and not exists (select 1 from public.admin_roles r where r.user_id = u.id)
             and not exists (select 1 from private.cadastros_pendentes c where c.user_id = u.id and c.expira_em > now())
           order by u.created_at
           limit least(greatest(coalesce(p_limite, 100), 1), 1000)) x;
  delete from private.cadastros_pendentes c where c.user_id = any (v_usuarios);
  return jsonb_build_object('usuarios', to_jsonb(v_usuarios));
end
$$;

-- =====================================================================================================================
-- 3. Registro de acesso (Marco Civil, art. 15): uma linha por usuário, IP e hora (AC-3)
-- =====================================================================================================================
alter table private.access_logs
  add column ip_hash text check (ip_hash ~ '^[0-9a-f]{64}$'),
  add column hora    timestamptz;
update private.access_logs
   set hora = date_bin(interval '1 hour', ocorrido_em, timestamptz '2000-01-01 00:00:00+00')
 where hora is null;
alter table private.access_logs
  alter column hora set not null,
  alter column hora set default date_bin(interval '1 hour', now(), timestamptz '2000-01-01 00:00:00+00');
create unique index access_logs_usuario_ip_hora_uniq on private.access_logs (user_id, ip_hash, hora);

create function public.log_access_srv(p_user_id uuid, p_session_id uuid, p_ip_enc text, p_ip_hash text, p_rota text,
                                      p_ua_hash text, p_device_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_novo boolean;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  -- IP só cifrado (ordem judicial) e em HMAC (deduplicação); rota = código do serviço, sem parâmetros.
  if coalesce(p_ip_enc, '') !~ '^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'
     or char_length(p_ip_enc) > 512
     or coalesce(p_ip_hash, '') !~ '^[0-9a-f]{64}$'
     or coalesce(p_rota, '') !~ '^[a-z][A-Za-z0-9_.]{0,99}$'
     or (p_ua_hash is not null and p_ua_hash !~ '^[0-9a-f]{64}$')
     or (p_device_hash is not null and p_device_hash !~ '^[0-9a-f]{64}$') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  insert into private.access_logs (user_id, ip_enc, ip_hash, hora, rota, user_agent_hash)
  values (p_user_id, p_ip_enc, p_ip_hash, date_bin(interval '1 hour', now(), timestamptz '2000-01-01 00:00:00+00'),
          p_rota, p_ua_hash)
  on conflict (user_id, ip_hash, hora) do nothing;
  v_novo := found;

  if p_device_hash is not null then
    if exists (select 1 from public.admin_roles r where r.user_id = p_user_id) then
      insert into private.staff_devices as d (device_hash, user_id) values (p_device_hash, p_user_id)
      on conflict (device_hash, user_id) do update set last_seen = now();
    elsif exists (select 1 from public.profiles p where p.id = p_user_id) then
      insert into private.devices as d (device_hash, user_id) values (p_device_hash, p_user_id)
      on conflict (device_hash, user_id) do update set last_seen = now();
    end if;
  end if;
  return jsonb_build_object('ok', true, 'novo', v_novo);
end
$$;

drop function public.log_access(text, text, text, text);

-- =====================================================================================================================
-- 4. Perfil, consentimento de marketing e aviso de senha alterada
-- =====================================================================================================================
-- O servidor decifra e mascara; o participante nunca recebe cifra, hash nem a situação da conta.
create function public.profile_read(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_perfil jsonb;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select jsonb_build_object(
           'nome', p.nome, 'cpf_enc', p.cpf_enc, 'nascimento', p.nascimento, 'telefone_enc', p.telefone_enc,
           'email', u.email, 'email_confirmado_em', u.email_confirmed_at,
           'marketing', (select jsonb_build_object('concedido', c.concedido, 'versao', c.versao, 'em', c.at)
                           from public.consents c
                          where c.user_id = p.id and c.tipo = 'marketing'
                          order by c.at desc, c.id desc
                          limit 1))
    into v_perfil
    from public.profiles p
    join auth.users u on u.id = p.id
   where p.id = p_user_id and p.anonimizado_em is null;
  if v_perfil is null then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  return v_perfil;
end
$$;

create function public.consent_set(p_user_id uuid, p_session_id uuid, p_concedido boolean, p_ip_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_versao text;
  v_ultimo public.consents;
  v_novo   public.consents;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_concedido is null or (p_ip_hash is not null and p_ip_hash !~ '^[0-9a-f]{64}$') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  -- Ordem de travas: perfil.
  perform 1 from public.profiles p where p.id = p_user_id and p.anonimizado_em is null for update;
  if not found then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;

  v_versao := private.setting('versao_marketing') #>> '{}';
  select * into v_ultimo
    from public.consents c
   where c.user_id = p_user_id and c.tipo = 'marketing'
   order by c.at desc, c.id desc
   limit 1;
  if found and v_ultimo.concedido = p_concedido and v_ultimo.versao = v_versao then
    return jsonb_build_object('ok', true, 'gravado', false, 'concedido', p_concedido, 'versao', v_versao,
                              'em', v_ultimo.at);
  end if;
  if not private.contar('consentimento:' || p_user_id::text, 20, interval '1 day') then
    return jsonb_build_object('ok', false, 'motivo', 'rate_limited');
  end if;

  insert into public.consents (user_id, tipo, versao, concedido, ip_hash)
  values (p_user_id, 'marketing', v_versao, p_concedido, p_ip_hash)
  returning * into v_novo;
  return jsonb_build_object('ok', true, 'gravado', true, 'concedido', v_novo.concedido, 'versao', v_novo.versao,
                            'em', v_novo.at);
end
$$;

-- Chamada pelo serviço da redefinição de senha antes de encerrar as sessões (a conta da equipe não tem sino).
create function public.aviso_senha_alterada(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if exists (select 1 from public.profiles p where p.id = p_user_id and p.anonimizado_em is null) then
    perform private.notify(p_user_id, 'senha_alterada', 'Senha alterada',
                           'A senha da sua conta foi alterada. Se não foi você, fale com o suporte.');
  end if;
  return jsonb_build_object('ok', true);
end
$$;

-- =====================================================================================================================
-- 5. Pedidos LGPD: só registro na semana (S6); o atendimento vem até 15 dias depois da abertura
-- =====================================================================================================================
alter table public.lgpd_requests
  drop constraint lgpd_requests_tipo_check,
  add constraint lgpd_requests_tipo_check check (tipo in ('acesso', 'exclusao')),
  add column protocolo text generated always as ('LGPD-' || lpad(id::text, 6, '0')) stored;
comment on table public.lgpd_requests is
  'Pedidos do titular (acesso e exclusão). Só registro na semana; o atendimento é comando da gestão, em até 15 dias.';
grant select (protocolo) on public.lgpd_requests to authenticated;

create function public.lgpd_request_create(p_user_id uuid, p_session_id uuid, p_tipo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido public.lgpd_requests;
  v_novo   boolean := false;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_tipo is null or p_tipo not in ('acesso', 'exclusao') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  -- Ordem de travas: perfil.
  perform 1 from public.profiles p where p.id = p_user_id and p.anonimizado_em is null for update;
  if not found then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;

  -- Pedido repetido do mesmo tipo com outro aberto: o mesmo protocolo, sem erro e sem aviso novo.
  select * into v_pedido from public.lgpd_requests r
   where r.user_id = p_user_id and r.tipo = p_tipo and r.status = 'pendente';
  if not found then
    if not private.contar('lgpd:' || p_user_id::text, 3, interval '1 day') then
      return jsonb_build_object('ok', false, 'motivo', 'rate_limited');
    end if;
    insert into public.lgpd_requests (user_id, tipo) values (p_user_id, p_tipo) returning * into v_pedido;
    v_novo := true;
    perform private.notify(p_user_id, 'lgpd_pedido', 'Pedido recebido',
                           'Recebemos o seu pedido ' || v_pedido.protocolo || '. A resposta chega em até 15 dias.');
    perform private.audit(p_user_id, 'lgpd_pedido_criado', 'lgpd_requests', v_pedido.id::text,
                          jsonb_build_object('tipo', p_tipo));
  end if;
  return jsonb_build_object('ok', true, 'protocolo', v_pedido.protocolo, 'tipo', v_pedido.tipo,
                            'prazo_ate', (v_pedido.at at time zone 'America/Sao_Paulo')::date + 15, 'novo', v_novo);
end
$$;

-- `admin lgpd listar` (gestão): sem dado pessoal (nem nome, CPF, e-mail ou user_id); keyset por id decrescente.
create function public.lgpd_requests_list(p_actor uuid, p_session_id uuid, p_antes_de bigint, p_limite integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 20), 1), 200);
  v_itens  jsonb;
  v_total  integer;
  v_ultimo bigint;
begin
  if not private.sessao_valida(p_actor, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('protocolo', x.protocolo, 'tipo', x.tipo, 'status', x.status, 'em', x.at,
                                               'prazo_ate', (x.at at time zone 'America/Sao_Paulo')::date + 15)
                            order by x.id desc), '[]'::jsonb),
         count(*), min(x.id)
    into v_itens, v_total, v_ultimo
    from (select r.id, r.protocolo, r.tipo, r.status, r.at
            from public.lgpd_requests r
           where p_antes_de is null or r.id < p_antes_de
           order by r.id desc
           limit v_limite) x;
  return jsonb_build_object('itens', v_itens, 'proximo_antes_de', case when v_total = v_limite then v_ultimo end);
end
$$;

-- =====================================================================================================================
-- 6. Resumo do cabeçalho e avisos (sino)
-- =====================================================================================================================
create index notifications_user_id_idx on public.notifications (user_id, id desc);

create function public.account_summary(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_nome text;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select p.nome into v_nome from public.profiles p where p.id = p_user_id and p.anonimizado_em is null;
  if not found then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'nome', v_nome,
    'saldo', coalesce((select b.saldo from public.balances b where b.user_id = p_user_id), 0),
    'nao_lidas', (select count(*) from public.notifications n where n.user_id = p_user_id and not n.lida));
end
$$;

create function public.notifications_list(p_user_id uuid, p_session_id uuid, p_antes_de bigint, p_limite integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 20), 1), 50);
  v_itens  jsonb;
  v_total  integer;
  v_ultimo bigint;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'tipo', x.tipo, 'titulo', x.titulo, 'texto', x.texto,
                                               'lida', x.lida, 'em', x.created_at)
                            order by x.id desc), '[]'::jsonb),
         count(*), min(x.id)
    into v_itens, v_total, v_ultimo
    from (select n.id, n.tipo, n.titulo, n.texto, n.lida, n.created_at
            from public.notifications n
           where n.user_id = p_user_id and (p_antes_de is null or n.id < p_antes_de)
           order by n.id desc
           limit v_limite) x;
  return jsonb_build_object(
    'itens', v_itens,
    'proximo_antes_de', case when v_total = v_limite then v_ultimo end,
    'nao_lidas', (select count(*) from public.notifications n where n.user_id = p_user_id and not n.lida));
end
$$;

drop function public.mark_notifications_read();

-- Marca como lidos só até o último aviso que a pessoa viu (o que chegou depois continua não lido).
create function public.mark_notifications_read(p_user_id uuid, p_session_id uuid, p_ate_id bigint default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total integer;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_ate_id is not null and p_ate_id < 1 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  update public.notifications n
     set lida = true
   where n.user_id = p_user_id and not n.lida and (p_ate_id is null or n.id <= p_ate_id);
  get diagnostics v_total = row_count;
  return jsonb_build_object('marcadas', v_total);
end
$$;

-- =====================================================================================================================
-- 7. Quem executa: só o servidor (service_role)
-- =====================================================================================================================
revoke execute on function
  public.rate_hit_srv(text, integer, interval),
  public.login_check_srv(text),
  public.login_fail_srv(text),
  public.login_alerta_srv(text),
  public.limpar_contadores_srv(integer),
  public.cpf_impedido_srv(text),
  public.signup_pending_save(uuid, text, text, text, date, boolean, text, text),
  public.signup_pending_status(text, boolean),
  public.signup_pending_get(uuid, uuid),
  public.create_profile(uuid, uuid, text, text, text, date, text, text),
  public.signup_pending_expired(integer),
  public.log_access_srv(uuid, uuid, text, text, text, text, text),
  public.profile_read(uuid, uuid),
  public.consent_set(uuid, uuid, boolean, text),
  public.aviso_senha_alterada(uuid, uuid),
  public.lgpd_request_create(uuid, uuid, text),
  public.lgpd_requests_list(uuid, uuid, bigint, integer),
  public.account_summary(uuid, uuid),
  public.notifications_list(uuid, uuid, bigint, integer),
  public.mark_notifications_read(uuid, uuid, bigint)
  from public, anon, authenticated;

grant execute on function
  public.rate_hit_srv(text, integer, interval),
  public.login_check_srv(text),
  public.login_fail_srv(text),
  public.login_alerta_srv(text),
  public.limpar_contadores_srv(integer),
  public.cpf_impedido_srv(text),
  public.signup_pending_save(uuid, text, text, text, date, boolean, text, text),
  public.signup_pending_status(text, boolean),
  public.signup_pending_get(uuid, uuid),
  public.create_profile(uuid, uuid, text, text, text, date, text, text),
  public.signup_pending_expired(integer),
  public.log_access_srv(uuid, uuid, text, text, text, text, text),
  public.profile_read(uuid, uuid),
  public.consent_set(uuid, uuid, boolean, text),
  public.aviso_senha_alterada(uuid, uuid),
  public.lgpd_request_create(uuid, uuid, text),
  public.lgpd_requests_list(uuid, uuid, bigint, integer),
  public.account_summary(uuid, uuid),
  public.notifications_list(uuid, uuid, bigint, integer),
  public.mark_notifications_read(uuid, uuid, bigint)
  to service_role;
