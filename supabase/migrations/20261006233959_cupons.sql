-- Cupons: validação da chave NFC-e no banco, limite de tentativas, tabelas do cupom e as funções de envio.
-- BRIEFING §6, §8.2, M1 (chave alfanumérica), D7 (foto obrigatória), D8 (5 por dia), D14 (pontos congelados);
-- plano §5.2 e §6.

-- =====================================================================================================================
-- 1. Configurações: faixa e formato conferidos pelo banco
-- =====================================================================================================================
-- Uma configuração errada derruba o envio de cupons. O tipo já era conferido; agora também a faixa dos números e o
-- formato dos textos (datas).
alter table public.settings
  add column minimo numeric,
  add column maximo numeric,
  add column formato text,
  add constraint settings_numero_na_faixa check (
    jsonb_typeof(valor) <> 'number'
    or ((minimo is null or (valor #>> '{}')::numeric >= minimo) and (maximo is null or (valor #>> '{}')::numeric <= maximo))
  ),
  add constraint settings_texto_no_formato check (
    jsonb_typeof(valor) <> 'string' or formato is null or (valor #>> '{}') ~ formato
  );

insert into public.settings (chave, valor, tipo, aceita_nulo, minimo, maximo, formato, descricao) values
  ('max_cupons_dia', '5', 'number', false, 1, 50, null,
   'Máximo de cupons por participante por dia, no fuso de São Paulo (D8).'),
  ('max_pontos_cupom', 'null', 'number', true, 1, 100000, null,
   'Teto de pontos por cupom. Nulo = sem teto (D8, A1).'),
  ('max_fotos_cupom', '1', 'number', false, 1, 3, null,
   'Quantidade máxima de fotos por cupom (A4).'),
  ('compras_inicio', '"2026-10-01"', 'string', false, null, null, '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$',
   'Primeiro dia de compra válido. PROVISÓRIO até a Baly definir as datas (R5).'),
  ('compras_fim', '"2027-02-28"', 'string', false, null, null, '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$',
   'Último dia de compra válido. PROVISÓRIO até a Baly definir as datas (R5).');

-- Leitura das configurações de dentro das funções de negócio.
create function private.setting(p_chave text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select valor from public.settings where chave = p_chave;
$$;

-- =====================================================================================================================
-- 2. Limite de tentativas no Postgres (D4: sem Redis)
-- =====================================================================================================================
create unlogged table private.rate_limits (
  chave    text        not null,
  janela   timestamptz not null,
  contador integer     not null default 0,
  primary key (chave, janela)
);
alter table private.rate_limits enable row level security;

-- Conta a tentativa e diz se ainda está dentro do limite. Quem chama deve DEVOLVER a recusa em vez de lançar exceção:
-- uma exceção desfaria a própria contagem.
create function private.rate_hit(p_chave text, p_limite integer, p_janela interval)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_janela   timestamptz := date_bin(p_janela, now(), timestamptz '2000-01-01');
  v_contador integer;
begin
  insert into private.rate_limits as r (chave, janela, contador)
  values (p_chave, v_janela, 1)
  on conflict (chave, janela) do update set contador = r.contador + 1
  returning r.contador into v_contador;
  return v_contador <= p_limite;
end
$$;

-- =====================================================================================================================
-- 3. Chave de acesso da NFC-e (44 caracteres; CNPJ alfanumérico desde 01/07/2026, NT 2026.004)
-- =====================================================================================================================
-- Estrutura: cUF(2) AAMM(4) CNPJ(14) modelo(2) série(3) número(9) tpEmis(1) código(8) DV(1).

-- Dígito verificador: módulo 11, pesos de 2 a 9 da direita para a esquerda, valor de cada caractere = ASCII − 48
-- (para chaves só com números, é o cálculo de sempre).
create function private.nfce_dv(p_base text)
returns integer
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_soma  integer := 0;
  v_peso  integer := 2;
  v_resto integer;
begin
  for i in reverse 43..1 loop
    v_soma := v_soma + (ascii(substr(p_base, i, 1)) - 48) * v_peso;
    v_peso := case when v_peso = 9 then 2 else v_peso + 1 end;
  end loop;
  v_resto := v_soma % 11;
  return case when v_resto < 2 then 0 else 11 - v_resto end;
end
$$;

-- Código do IBGE (2 primeiros dígitos da chave) para a sigla do estado. Nulo = código inexistente.
create function private.uf_do_codigo(p_codigo text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_codigo
    when '11' then 'RO' when '12' then 'AC' when '13' then 'AM' when '14' then 'RR' when '15' then 'PA'
    when '16' then 'AP' when '17' then 'TO' when '21' then 'MA' when '22' then 'PI' when '23' then 'CE'
    when '24' then 'RN' when '25' then 'PB' when '26' then 'PE' when '27' then 'AL' when '28' then 'SE'
    when '29' then 'BA' when '31' then 'MG' when '32' then 'ES' when '33' then 'RJ' when '35' then 'SP'
    when '41' then 'PR' when '42' then 'SC' when '43' then 'RS' when '50' then 'MS' when '51' then 'MT'
    when '52' then 'GO' when '53' then 'DF'
  end;
$$;

-- Devolve o código do problema da chave, ou nulo se ela é válida para a campanha.
create function private.nfce_problem(p_chave text, p_inicio date, p_fim date)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_mes     integer;
  v_emissao date;
begin
  if p_chave is null or p_chave !~ '^[0-9]{6}[A-Z0-9]{12}[0-9]{26}$' then
    return 'key_invalid_format';
  end if;
  if private.nfce_dv(left(p_chave, 43)) <> substr(p_chave, 44, 1)::integer then
    return 'key_invalid_dv';
  end if;
  if private.uf_do_codigo(left(p_chave, 2)) is null then
    return 'key_invalid_uf';
  end if;
  -- Só NFC-e (modelo 65). SAT e MFE foram extintos; NF-e modelo 55 depende da pergunta R13.
  if substr(p_chave, 21, 2) <> '65' then
    return 'key_invalid_model';
  end if;
  v_mes := substr(p_chave, 5, 2)::integer;
  if v_mes not between 1 and 12 then
    return 'key_invalid_format';
  end if;
  -- A chave só traz ano e mês da emissão: vale o mês inteiro do início e do fim do período.
  v_emissao := make_date(2000 + substr(p_chave, 3, 2)::integer, v_mes, 1);
  if v_emissao < date_trunc('month', p_inicio)::date or v_emissao > date_trunc('month', p_fim)::date then
    return 'key_out_of_period';
  end if;
  return null;
end
$$;

-- =====================================================================================================================
-- 4. Cupons
-- =====================================================================================================================
create table public.receipts (
  id                  bigint generated always as identity primary key,
  user_id             uuid not null references public.profiles (id),
  access_key          char(44) not null check (access_key ~ '^[0-9]{6}[A-Z0-9]{12}[0-9]{26}$'),
  -- URL do QR, guardada para o auditor. Nunca é buscada pelo servidor (SSRF).
  qr_url              text check (char_length(qr_url) <= 600 and qr_url ~ '^https?://'),
  qr_versao           smallint check (qr_versao between 1 and 3),
  -- Derivados da chave, separados para os detectores de loja e de sequência.
  cnpj                text not null check (cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$'),
  uf                  text not null check (uf ~ '^[A-Z]{2}$'),
  emitido_aamm        char(4) not null check (emitido_aamm ~ '^[0-9]{4}$'),
  serie               text not null check (serie ~ '^[0-9]{3}$'),
  numero              text not null check (numero ~ '^[0-9]{9}$'),

  status              text not null default 'em_analise'
                        check (status in ('em_analise', 'aprovado', 'reprovado', 'estornado')),
  pontos_declarados   integer not null check (pontos_declarados >= 0),
  pontos_aprovados    integer,
  corrigido           boolean not null default false,
  -- Verdadeiro em todo cupom, exceto no reprovado por motivo que permite reenvio pelo mesmo participante.
  bloqueia_chave      boolean not null default true,

  risk_score          smallint not null default 0 check (risk_score between 0 and 100),
  signals             jsonb not null default '[]'::jsonb,
  sinais              text[] not null default '{}',
  etiquetas           text[] not null default '{}',

  claimed_by          uuid references auth.users (id) on delete set null,
  claimed_until       timestamptz,
  reviewed_by         uuid references auth.users (id) on delete set null,
  reviewed_at         timestamptz,
  second_reviewed_by  uuid references auth.users (id) on delete set null,
  second_reviewed_at  timestamptz,
  rejection_reason_id smallint references public.rejection_reasons (id),

  device_hash         text check (device_hash ~ '^[0-9a-f]{64}$'),
  ip_hash             text check (ip_hash ~ '^[0-9a-f]{64}$'),

  -- SEFAZ: apoio ao auditor, nunca decisão (D29).
  sefaz_situacao      text not null default 'pendente'
                        check (sefaz_situacao in ('pendente', 'autorizada', 'cancelada', 'denegada', 'nao_encontrada',
                                                  'incoerente', 'indisponivel', 'sem_consulta_uf')),
  sefaz_cstat         text check (sefaz_cstat ~ '^[0-9]{3}$'),
  sefaz_protocolo     text,
  sefaz_autorizada_em timestamptz,
  sefaz_consultado_em timestamptz,
  sefaz_tentativas    smallint not null default 0 check (sefaz_tentativas >= 0),
  sefaz_proxima_em    timestamptz default now(),

  created_at          timestamptz not null default now(),

  -- A correção do auditor é só para menos: o banco não aceita crédito maior que o declarado.
  constraint receipts_aprovado_ate_o_declarado
    check (pontos_aprovados is null or pontos_aprovados between 0 and pontos_declarados),
  constraint receipts_aprovado_completo
    check (status not in ('aprovado', 'estornado') or (pontos_aprovados is not null and reviewed_at is not null)),
  constraint receipts_reprovado_com_motivo
    check (status <> 'reprovado' or (rejection_reason_id is not null and reviewed_at is not null)),
  constraint receipts_trava_completa
    check ((claimed_by is null) = (claimed_until is null))
);
comment on table public.receipts is
  'Cupom enviado. Entra em análise; os pontos só valem depois da aprovação do auditor (D15). Escrita só por função.';

-- Unicidade da chave com reenvio: uma chave só pode estar "ocupada" por um cupom.
create unique index receipts_access_key_uniq on public.receipts (access_key) where bloqueia_chave;
create index receipts_access_key_idx on public.receipts (access_key);
create index receipts_user_created_idx on public.receipts (user_id, created_at desc);
create index receipts_fila_idx on public.receipts (risk_score desc, created_at) where status = 'em_analise';
create index receipts_sefaz_fila_idx on public.receipts (sefaz_proxima_em)
  where sefaz_situacao in ('pendente', 'indisponivel', 'nao_encontrada');
create index receipts_claimed_by_idx on public.receipts (claimed_by) where claimed_by is not null;
create index receipts_reviewed_by_idx on public.receipts (reviewed_by) where reviewed_by is not null;
create index receipts_second_reviewed_by_idx on public.receipts (second_reviewed_by) where second_reviewed_by is not null;
create index receipts_rejection_reason_idx on public.receipts (rejection_reason_id) where rejection_reason_id is not null;

alter table public.receipts enable row level security;

create policy receipts_select on public.receipts
  for select to authenticated
  using ((select auth.uid()) = user_id);

-- Fora do GRANT: risco, sinais, etiquetas, trava e autoria da análise, aparelho, IP e SEFAZ. A equipe lê por função.
grant select (id, user_id, access_key, cnpj, uf, emitido_aamm, status, pontos_declarados, pontos_aprovados, corrigido,
              rejection_reason_id, reviewed_at, created_at)
  on public.receipts to authenticated;

create table public.receipt_items (
  id           bigint generated always as identity primary key,
  receipt_id   bigint not null references public.receipts (id) on delete cascade,
  -- Repetido aqui para a política de RLS não precisar consultar `receipts` a cada linha.
  user_id      uuid not null references public.profiles (id),
  sku          text not null references public.products (sku),
  qtd          integer not null check (qtd between 1 and 99),
  -- Preenchida na aprovação com correção: só para menos.
  qtd_aprovada integer check (qtd_aprovada between 0 and qtd),
  -- Pontos do produto no momento do envio: congelados (D14).
  pontos_unit  integer not null check (pontos_unit between 1 and 1000),
  pontos       integer generated always as (qtd * pontos_unit) stored,
  unique (receipt_id, sku)
);
create index receipt_items_user_idx on public.receipt_items (user_id);
create index receipt_items_sku_idx on public.receipt_items (sku);

alter table public.receipt_items enable row level security;

create policy receipt_items_select on public.receipt_items
  for select to authenticated
  using ((select auth.uid()) = user_id);

grant select on public.receipt_items to authenticated;

-- Fotos: registradas pelo servidor depois de regravadas (sharp) e conferidas; o participante nunca as lê.
create table private.receipt_photos (
  id          bigint generated always as identity primary key,
  -- Nulo até o envio do cupom. Foto sem cupom em 24 h é órfã e será apagada por job.
  receipt_id  bigint references public.receipts (id) on delete cascade,
  user_id     uuid not null references public.profiles (id),
  path        text not null unique,
  ordem       smallint check (ordem between 1 and 3),
  bytes       integer not null check (bytes between 1 and 10485760),
  largura     integer not null check (largura between 1 and 20000),
  altura      integer not null check (altura between 1 and 20000),
  sha256      text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  dhash       bigint,
  -- Chave lida do QR da própria foto pelo servidor (V9). Nulo = QR ilegível.
  qr_lido     char(44) check (qr_lido ~ '^[0-9]{6}[A-Z0-9]{12}[0-9]{26}$'),
  qr_confere  text check (qr_confere in ('sim', 'nao', 'ilegivel')),
  -- Contexto do envio, informado pelo servidor junto com a foto: é a única origem confiável desses sinais.
  device_hash text check (device_hash ~ '^[0-9a-f]{64}$'),
  ip_hash     text check (ip_hash ~ '^[0-9a-f]{64}$'),
  copiada_em  timestamptz,
  created_at  timestamptz not null default now()
);
create index receipt_photos_receipt_idx on private.receipt_photos (receipt_id);
create index receipt_photos_user_idx on private.receipt_photos (user_id);
create index receipt_photos_sha256_idx on private.receipt_photos (sha256);
create index receipt_photos_orfas_idx on private.receipt_photos (created_at) where receipt_id is null;
alter table private.receipt_photos enable row level security;

-- Tentativas com chave já usada ou inválida: viram o sinal "Chave já tentada por outra conta".
create table private.key_attempts (
  id         bigint generated always as identity primary key,
  access_key char(44) not null check (access_key ~ '^[0-9]{6}[A-Z0-9]{12}[0-9]{26}$'),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  resultado  text not null check (resultado in ('duplicada', 'invalida', 'fora_do_periodo')),
  at         timestamptz not null default now()
);
create index key_attempts_key_idx on private.key_attempts (access_key);
create index key_attempts_user_idx on private.key_attempts (user_id, at desc);
alter table private.key_attempts enable row level security;

-- =====================================================================================================================
-- 5. Funções de envio
-- =====================================================================================================================

-- Registro da foto, feito pelo SERVIDOR (chave secreta) depois de regravar a imagem e ler o QR dela. O participante
-- não tem como chamar: é isso que impede forjar "QR confere", o hash da foto ou o aparelho.
create function public.register_receipt_photo(
  p_user_id uuid,
  p_path text,
  p_bytes integer,
  p_largura integer,
  p_altura integer,
  p_sha256 text,
  p_dhash bigint default null,
  p_qr_lido text default null,
  p_device_hash text default null,
  p_ip_hash text default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if coalesce((select auth.jwt()) ->> 'role', '') <> 'service_role' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- A foto fica sempre na pasta do próprio participante: {user_id}/{uuid}.jpg
  if p_path is null or p_path !~ ('^' || p_user_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$') then
    raise exception 'photo_invalid_path' using errcode = '22023';
  end if;

  insert into private.receipt_photos (user_id, path, bytes, largura, altura, sha256, dhash, qr_lido, device_hash, ip_hash)
  values (p_user_id, p_path, p_bytes, p_largura, p_altura, p_sha256, p_dhash, p_qr_lido, p_device_hash, p_ip_hash)
  returning id into v_id;
  return v_id;
end
$$;
grant execute on function public.register_receipt_photo(uuid, text, integer, integer, integer, text, bigint, text, text, text)
  to service_role;

-- Passo 1 do envio: confere a chave e se ela é inédita. Devolve a recusa como resultado (não como exceção) para que a
-- contagem do limite e o registro da tentativa fiquem gravados.
create function public.check_receipt_key(p_access_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := (select auth.uid());
  v_problema text;
  v_proprio  boolean;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  -- Contra varredura de chaves: 30 conferências por hora por participante.
  if not private.rate_hit('chave:' || v_uid::text, 30, interval '1 hour') then
    return jsonb_build_object('ok', false, 'motivo', 'rate_limited');
  end if;

  v_problema := private.nfce_problem(
    p_access_key,
    (private.setting('compras_inicio') #>> '{}')::date,
    (private.setting('compras_fim') #>> '{}')::date
  );
  if v_problema is not null then
    if v_problema in ('key_invalid_dv', 'key_invalid_uf', 'key_invalid_model', 'key_out_of_period')
       and exists (select 1 from public.profiles where id = v_uid) then
      insert into private.key_attempts (access_key, user_id, resultado)
      values (p_access_key, v_uid, case when v_problema = 'key_out_of_period' then 'fora_do_periodo' else 'invalida' end);
    end if;
    return jsonb_build_object('ok', false, 'motivo', v_problema);
  end if;

  -- Ocupada: por qualquer cupom que bloqueia a chave, ou por cupom de outra conta (mesmo liberado para reenvio).
  select bool_and(r.user_id = v_uid) into v_proprio
    from public.receipts r
   where r.access_key = p_access_key and (r.bloqueia_chave or r.user_id <> v_uid);
  if v_proprio is not null then
    if exists (select 1 from public.profiles where id = v_uid) then
      insert into private.key_attempts (access_key, user_id, resultado) values (p_access_key, v_uid, 'duplicada');
    end if;
    return jsonb_build_object('ok', false, 'motivo', 'key_already_used', 'proprio', v_proprio);
  end if;

  return jsonb_build_object(
    'ok', true,
    'uf', private.uf_do_codigo(left(p_access_key, 2)),
    'cnpj', substr(p_access_key, 7, 14),
    'emitido_aamm', substr(p_access_key, 3, 4),
    'modelo', '65',
    'loja', (select s.razao_social from private.stores s where s.cnpj = substr(p_access_key, 7, 14))
  );
end
$$;
grant execute on function public.check_receipt_key(text) to authenticated;

-- Passo 4 do envio: grava o cupom em análise, com os pontos de cada produto congelados.
-- Do cliente vêm só a chave, os produtos com quantidade e os identificadores das fotos já registradas pelo servidor.
-- Pontos, status, risco e dono saem daqui.
create function public.submit_receipt(
  p_access_key text,
  p_items jsonb,
  p_photo_ids bigint[],
  p_qr_url text default null,
  p_qr_versao integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := (select auth.uid());
  v_status    text;
  v_problema  text;
  v_fotos     integer;
  v_itens     integer;
  v_skus      integer;
  v_pontos    integer;
  v_teto      integer;
  v_id        bigint;
  v_contexto  record;
  v_inicio_do_dia timestamptz := date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select status into v_status from public.profiles where id = v_uid;
  if not found then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  if v_status = 'bloqueado' then
    raise exception 'account_blocked' using errcode = '42501';
  end if;
  if (private.setting('modo_instabilidade') #>> '{}')::boolean then
    raise exception 'service_paused';
  end if;

  -- 1. Limite diário. A trava por participante impede que dois envios simultâneos passem juntos pelo limite.
  perform pg_advisory_xact_lock(hashtextextended('cupom:' || v_uid::text, 0));
  if (select count(*) from public.receipts r where r.user_id = v_uid and r.created_at >= v_inicio_do_dia)
     >= (private.setting('max_cupons_dia') #>> '{}')::integer then
    raise exception 'daily_limit';
  end if;

  -- 2. Chave: formato, DV, UF, modelo, período.
  v_problema := private.nfce_problem(
    p_access_key,
    (private.setting('compras_inicio') #>> '{}')::date,
    (private.setting('compras_fim') #>> '{}')::date
  );
  if v_problema is not null then
    raise exception using message = v_problema;
  end if;

  -- Chave ocupada. A tentativa precisa ficar registrada, então a recusa é devolvida (uma exceção a desfaria).
  if exists (select 1 from public.receipts r
              where r.access_key = p_access_key and (r.bloqueia_chave or r.user_id <> v_uid)) then
    insert into private.key_attempts (access_key, user_id, resultado) values (p_access_key, v_uid, 'duplicada');
    return jsonb_build_object('ok', false, 'motivo', 'key_already_used');
  end if;

  -- 3. Fotos: registradas pelo servidor para este participante, ainda sem cupom e recentes.
  v_fotos := coalesce(cardinality(p_photo_ids), 0);
  if v_fotos < 1
     or v_fotos > (private.setting('max_fotos_cupom') #>> '{}')::integer
     or v_fotos <> (select count(distinct x) from unnest(p_photo_ids) as x) then
    raise exception 'photo_invalid';
  end if;
  perform 1 from private.receipt_photos f
    where f.id = any (p_photo_ids) and f.user_id = v_uid and f.receipt_id is null
      and f.created_at > now() - interval '24 hours'
    for update;
  if (select count(*) from private.receipt_photos f
       where f.id = any (p_photo_ids) and f.user_id = v_uid and f.receipt_id is null
         and f.created_at > now() - interval '24 hours') <> v_fotos then
    raise exception 'photo_invalid';
  end if;

  -- 4. Itens: produtos ativos, quantidade de 1 a 99, sem repetição.
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'items_invalid';
  end if;
  begin
    select count(*), count(distinct i.sku), sum(i.qtd * p.pontos)
      into v_itens, v_skus, v_pontos
      from jsonb_to_recordset(p_items) as i (sku text, qtd integer)
      join public.products p on p.sku = i.sku and p.ativo
     where i.qtd between 1 and 99;
  exception when data_exception then
    -- Elemento que não é objeto, quantidade que não é número inteiro etc.
    raise exception 'items_invalid';
  end;
  if v_itens <> jsonb_array_length(p_items) or v_skus <> v_itens then
    raise exception 'items_invalid';
  end if;
  v_teto := (private.setting('max_pontos_cupom') #>> '{}')::integer;
  if v_teto is not null then
    v_pontos := least(v_pontos, v_teto);
  end if;

  -- Aparelho e IP vêm do registro da foto (feito pelo servidor), nunca do cliente.
  select f.device_hash, f.ip_hash into v_contexto
    from private.receipt_photos f
   where f.id = any (p_photo_ids)
   order by array_position(p_photo_ids, f.id)
   limit 1;

  -- 5. Grava. O índice único parcial é a garantia final contra dois envios simultâneos da mesma chave.
  begin
    insert into public.receipts (user_id, access_key, qr_url, qr_versao, cnpj, uf, emitido_aamm, serie, numero,
                                 pontos_declarados, device_hash, ip_hash)
    values (v_uid, p_access_key, p_qr_url, p_qr_versao,
            substr(p_access_key, 7, 14), private.uf_do_codigo(left(p_access_key, 2)), substr(p_access_key, 3, 4),
            substr(p_access_key, 23, 3), substr(p_access_key, 26, 9),
            v_pontos, v_contexto.device_hash, v_contexto.ip_hash)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'key_already_used';
  end;

  insert into public.receipt_items (receipt_id, user_id, sku, qtd, pontos_unit)
  select v_id, v_uid, i.sku, i.qtd, p.pontos
    from jsonb_to_recordset(p_items) as i (sku text, qtd integer)
    join public.products p on p.sku = i.sku;

  update private.receipt_photos f
     set receipt_id = v_id,
         ordem = array_position(p_photo_ids, f.id),
         qr_confere = case when f.qr_lido is null then 'ilegivel' when f.qr_lido = p_access_key then 'sim' else 'nao' end
   where f.id = any (p_photo_ids);

  if v_contexto.device_hash is not null then
    insert into private.devices as d (device_hash, user_id) values (v_contexto.device_hash, v_uid)
    on conflict (device_hash, user_id) do update set last_seen = now();
  end if;

  -- Fila do job que busca o nome da loja (V24).
  insert into private.stores (cnpj, uf)
  values (substr(p_access_key, 7, 14), private.uf_do_codigo(left(p_access_key, 2)))
  on conflict (cnpj) do nothing;

  perform private.audit('cupom_recebido', 'receipts', v_id::text, jsonb_build_object('pontos', v_pontos));
  perform private.notify(v_uid, 'cupom_recebido', 'Cupom recebido',
                         'Seus ' || v_pontos || ' pontos estão em análise.');

  return jsonb_build_object('ok', true, 'id', v_id, 'protocolo', 'C-' || v_id, 'pontos', v_pontos, 'status', 'em_analise');
end
$$;
grant execute on function public.submit_receipt(text, jsonb, bigint[], text, integer) to authenticated;
