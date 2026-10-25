-- Cupom na D34 (migração 2 do sprint): chave com as regras novas, foto em passos pelo servidor, sinais e score no envio,
-- página obrigatória e reenvio pelo protocolo. Specs S-03 e S-04; DECISOES-DIA-0 §4 (S1, S2, S3, S5, S7), §4.4 e
-- §4.5; plano v3 §5.1. Pendências P-024, P-027, P-032 (cupom) e P-046.
--
-- Toda função de escrita é `security definer`, `search_path = ''` e executável só por `service_role`; recebe
-- (p_user_id, p_session_id) e confere `private.sessao_valida` antes de tudo. As assinaturas antigas saem com DROP.
-- Recusa que precisa deixar rastro (limite, chave ocupada) é devolvida (`{ok: false, motivo, aguarde_s?}`); as outras
-- são lançadas com o código estável como mensagem.

-- =====================================================================================================================
-- 1. Parâmetros (settings): limites do upload e da chave, prazo, pesos e cortes do score, chance da amostra
-- =====================================================================================================================
-- Número inteiro conferido pelo banco: uma configuração decimal num limite derrubaria o envio de cupons.
alter table public.settings
  add column inteiro boolean not null default false,
  add constraint settings_numero_inteiro check (
    case when inteiro and jsonb_typeof(valor) = 'number'
         then (valor #>> '{}')::numeric = trunc((valor #>> '{}')::numeric)
         else true end
  );
update public.settings set inteiro = true where chave in ('max_cupons_dia', 'max_pontos_cupom', 'max_fotos_cupom', 'idade_minima');

-- Pesos dos sinais (S7, §4.4): exatamente os 7 códigos, inteiros de 0 a 100. Sem pesos negativos.
create function private.pesos_validos(p_pesos jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p_pesos) = 'object'
     and p_pesos ?& array['muitos_itens', 'pontos_altos', 'foto_repetida', 'chave_ja_tentada', 'conta_nova',
                          'mesma_loja_repetida', 'aparelho_compartilhado']
     and (select count(*) from jsonb_object_keys(p_pesos)) = 7
     -- CASE: a conversão para número só acontece depois de saber que é número (OR não garante a ordem).
     and not exists (select 1 from jsonb_each(p_pesos) e
                      where case when jsonb_typeof(e.value) <> 'number' then true
                                 else (e.value #>> '{}')::numeric not between 0 and 100
                                      or (e.value #>> '{}')::numeric <> trunc((e.value #>> '{}')::numeric)
                            end);
$$;

alter table public.settings
  add constraint settings_pesos_dos_sinais check (chave <> 'sinais_pesos' or private.pesos_validos(valor));

insert into public.settings (chave, valor, tipo, aceita_nulo, minimo, maximo, inteiro, descricao) values
  ('chave_limite_hora', '30', 'number', false, 1, 1000, true,
   'Conferências de chave por participante por hora (contra varredura de chaves; S-03).'),
  ('upload_limite_hora', '20', 'number', false, 1, 1000, true,
   'URLs de upload de foto por participante por hora (S-03).'),
  ('upload_limite_ip_hora', '60', 'number', false, 1, 100000, true,
   'URLs de upload de foto por IP (HMAC) por hora, somando as contas (DECISOES-DIA-0 S-03).'),
  ('upload_validade_min', '5', 'number', false, 1, 60, true,
   'Minutos de validade da URL de upload. O token do Storage vale 2 h; quem impõe este prazo é uploads_emitidos.expira_em.'),
  ('foto_max_bytes', '3145728', 'number', false, 1, 10485760, true,
   'Tamanho máximo da foto já comprimida pelo navegador (3 MB; S1). Os buckets têm o mesmo limite.'),
  ('prazo_analise_h', '48', 'number', false, 1, 720, true,
   'Horas prometidas para a análise do cupom (prazo_ate da resposta do envio).'),
  ('sinais_pesos',
   '{"muitos_itens": 20, "pontos_altos": 20, "foto_repetida": 40, "chave_ja_tentada": 30, "conta_nova": 10, "mesma_loja_repetida": 15, "aparelho_compartilhado": 20}',
   'object', false, null, null, false,
   'Peso de cada sinal no score (inteiros de 0 a 100, conferidos por CHECK; DECISOES-DIA-0 §4.4).'),
  ('risco_alto_corte', '40', 'number', false, 1, 100, true,
   'Score a partir do qual o cupom tem risco alto (página obrigatória). É também o peso do sinal conta_sinalizada.'),
  ('sinal_muitos_itens_unidades', '20', 'number', false, 1, 5000, true,
   'Unidades no cupom (soma das quantidades) a partir das quais entra o sinal muitos_itens.'),
  ('pontos_altos_minimo', '40', 'number', false, 1, 100000, true,
   'Pontos do cupom a partir dos quais entram o sinal pontos_altos e a página obrigatória (motivo pontos_altos).'),
  ('sinal_conta_nova_dias', '3', 'number', false, 1, 365, true,
   'Conta com menos destes dias entra com o sinal conta_nova.'),
  ('sinal_mesma_loja_cupons', '3', 'number', false, 2, 50, true,
   'Cupons do mesmo CNPJ enviados pela conta no dia (São Paulo), contando o atual, para o sinal mesma_loja_repetida.'),
  ('amostra_pagina_chance', '0.05', 'number', false, 0, 1, false,
   'Chance da amostra fixa de página obrigatória sorteada no envio (controle de qualidade; não muda prêmio).');

-- =====================================================================================================================
-- 2. Chave de acesso: regras 1 a 8 da S-03 (AC-29), na ordem do TypeScript (vetores-chave.json)
-- =====================================================================================================================
-- Módulo 11 com pesos de 2 a 9 da direita para a esquerda e valor do caractere = ASCII − 48 (DV do CNPJ alfanumérico).
create function private.dv_mod11(p_texto text)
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
  for i in reverse char_length(p_texto)..1 loop
    v_soma := v_soma + (ascii(substr(p_texto, i, 1)) - 48) * v_peso;
    v_peso := case when v_peso = 9 then 2 else v_peso + 1 end;
  end loop;
  v_resto := v_soma % 11;
  return case when v_resto < 2 then 0 else 11 - v_resto end;
end
$$;

-- CNPJ de 14 caracteres: base alfanumérica de 12 + 2 DVs numéricos (NT 2026.004). 14 caracteres iguais: recusado.
create function private.cnpj_dv_ok(p_cnpj text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
           when p_cnpj is null or p_cnpj !~ '^[0-9A-Z]{12}[0-9]{2}$' or p_cnpj = repeat(left(p_cnpj, 1), 14) then false
           else substr(p_cnpj, 13, 1)::integer = private.dv_mod11(left(p_cnpj, 12))
            and substr(p_cnpj, 14, 1)::integer = private.dv_mod11(left(p_cnpj, 13))
         end;
$$;

-- Problema da chave, ou nulo se ela vale. `p_hoje` é a data de São Paulo, dada por quem chama (a função é imutável).
-- Ordem (a mesma de `validarChave`): formato, DV, UF, DV do CNPJ, modelo, tpEmis, número, mês 01 a 12, período, futuro.
create function private.nfce_problem(p_chave text, p_inicio date, p_fim date, p_hoje date)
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
  if not private.cnpj_dv_ok(substr(p_chave, 7, 14)) then
    return 'key_invalid_cnpj';
  end if;
  if substr(p_chave, 21, 2) <> '65' then
    return 'key_invalid_model';
  end if;
  -- tpEmis: 1 (normal) ou 9 (contingência offline da NFC-e).
  if substr(p_chave, 35, 1) not in ('1', '9') then
    return 'key_invalid_tpemis';
  end if;
  if substr(p_chave, 26, 9)::bigint = 0 then
    return 'key_invalid_number';
  end if;
  v_mes := substr(p_chave, 5, 2)::integer;
  if v_mes not between 1 and 12 then
    return 'key_invalid_format';
  end if;
  -- A chave só traz ano e mês: vale o mês inteiro do início, do fim e de hoje.
  v_emissao := make_date(2000 + substr(p_chave, 3, 2)::integer, v_mes, 1);
  if v_emissao < make_date(extract(year from p_inicio)::integer, extract(month from p_inicio)::integer, 1)
     or v_emissao > make_date(extract(year from p_fim)::integer, extract(month from p_fim)::integer, 1) then
    return 'key_out_of_period';
  end if;
  if v_emissao > make_date(extract(year from p_hoje)::integer, extract(month from p_hoje)::integer, 1) then
    return 'key_future_month';
  end if;
  return null;
end
$$;
drop function private.nfce_problem(text, date, date);

-- A chave contra o período da campanha e o mês corrente de São Paulo.
create function private.chave_problema(p_chave text)
returns text
language sql
stable
set search_path = ''
as $$
  select private.nfce_problem(p_chave, (private.setting('compras_inicio') #>> '{}')::date,
                              (private.setting('compras_fim') #>> '{}')::date,
                              (now() at time zone 'America/Sao_Paulo')::date);
$$;

-- Nome e cidade da loja (S-05): razão social sem a sequência de CPF (MEI). Sem nome conhecido, os dois ficam nulos e a
-- tela mostra o CNPJ.
create function private.nome_loja(p_cnpj text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'loja', (select nullif(btrim(regexp_replace(
                       regexp_replace(s.razao_social, '(^|[^0-9])[0-9]{3}\.?[0-9]{3}\.?[0-9]{3}-?[0-9]{2}(?![0-9])', '\1', 'g'),
                       '\s+', ' ', 'g')), '')
               from private.stores s where s.cnpj = p_cnpj),
    'cidade', (select nullif(btrim(s.cidade), '') from private.stores s where s.cnpj = p_cnpj));
$$;

-- Segundos até a janela do contador virar (para o `aguarde_s` das recusas por limite).
create function private.aguarde_janela(p_janela interval)
returns integer
language sql
stable
set search_path = ''
as $$
  select greatest(0, ceil(extract(epoch from (private.inicio_janela(p_janela, now()) + p_janela - now()))))::integer;
$$;

-- O contador de limites agora é private.contar (origem no fuso de São Paulo, conta_v2).
drop function private.rate_hit(text, integer, interval);

-- =====================================================================================================================
-- 3. Cupons: página obrigatória, reenvio, idempotência, URL do QR nunca guardada e sobras da SEFAZ (P-046)
-- =====================================================================================================================
-- O QR é lido no aparelho e só a chave chega ao servidor (S-03, §4.5): nada do QR fica no banco.
update public.receipts set qr_url = null, qr_versao = null where qr_url is not null or qr_versao is not null;

alter table public.receipts
  -- Página oficial obrigatória (S3, §4.4): risco alto, pontos altos ou amostra. O participante nunca vê.
  add column pagina_obrigatoria boolean not null default false,
  add column pagina_motivos     text[] not null default '{}',
  -- Reenvio pelo protocolo (S5): no máximo um por cupom.
  add column reenvio_de         bigint references public.receipts (id),
  -- Idempotência do envio: o mesmo `idem` do mesmo participante devolve o mesmo cupom (L07).
  add column idem               uuid,
  add constraint receipts_pagina_motivos check (
    pagina_motivos <@ array['risco_alto', 'pontos_altos', 'amostra']::text[]
    and pagina_obrigatoria = (cardinality(pagina_motivos) > 0)
  ),
  add constraint receipts_reenvio_unico unique (reenvio_de),
  add constraint receipts_reenvio_de_outro check (reenvio_de is null or reenvio_de <> id),
  add constraint receipts_idem_unico unique (user_id, idem),
  add constraint receipts_qr_nulo check (qr_url is null and qr_versao is null) not valid;
alter table public.receipts validate constraint receipts_qr_nulo;

-- Sobras da SEFAZ (D30): ninguém lê nem grava estas colunas. `sefaz_situacao` fica até a `moderacao_v2`, que tira a
-- leitura dela de `private.receipt_for_review` (expandir → contrair).
drop index public.receipts_sefaz_fila_idx;
alter table public.receipts
  drop column sefaz_cstat,
  drop column sefaz_protocolo,
  drop column sefaz_autorizada_em,
  drop column sefaz_consultado_em,
  drop column sefaz_tentativas,
  drop column sefaz_proxima_em;

comment on column public.receipts.pagina_motivos is
  'risco_alto, pontos_altos e/ou amostra (5% sorteados no envio: controle de qualidade, não muda prêmio). Fora do GRANT.';

-- Foto: SHA-256 dos bytes recebidos (foto_repetida, reenvio_mesma_foto). QR lido, "confere" e dHash ficam nulos (S1, S2).
alter table private.receipt_photos
  add column sha256_original text check (sha256_original ~ '^[0-9a-f]{64}$');
create index receipt_photos_sha256_original_idx on private.receipt_photos (sha256_original);

-- =====================================================================================================================
-- 4. Uploads emitidos (S-03): o caminho nasce no banco; a validade de 5 min é imposta aqui
-- =====================================================================================================================
create table private.uploads_emitidos (
  id             uuid primary key,
  user_id        uuid not null references public.profiles (id) on delete cascade,
  -- {user_id}/{id}.jpg, o mesmo nos buckets cupons-upload (original) e cupons (final).
  path           text not null unique,
  status         text not null default 'emitido' check (status in ('emitido', 'processando', 'processado', 'recusado')),
  motivo         text check (motivo in ('photo_not_jpeg', 'photo_too_big', 'photo_too_many_pixels', 'photo_unprocessable',
                                        'storage_unavailable', 'erro_interno', 'upload_expired',
                                        'processamento_interrompido')),
  photo_id       bigint unique references private.receipt_photos (id) on delete set null,
  ip_hash        text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  device_hash    text check (device_hash ~ '^[0-9a-f]{64}$'),
  emitido_em     timestamptz not null default now(),
  expira_em      timestamptz not null,
  processando_em timestamptz,
  processado_em  timestamptz,
  constraint uploads_emitidos_caminho check (path = user_id::text || '/' || id::text || '.jpg'),
  constraint uploads_emitidos_motivo check ((status = 'recusado') = (motivo is not null)),
  constraint uploads_emitidos_foto check ((status = 'processado') = (photo_id is not null) or status = 'recusado')
);
comment on table private.uploads_emitidos is
  'URLs de upload emitidas pelo servidor (S-03). Caminho e validade nascem aqui; aparelho e IP seguem para a foto.';
create index uploads_emitidos_user_idx on private.uploads_emitidos (user_id, emitido_em desc);
create index uploads_emitidos_status_idx on private.uploads_emitidos (status, emitido_em);
alter table private.uploads_emitidos enable row level security;

-- =====================================================================================================================
-- 5. Página pública de consulta da NFC-e por UF (S3): só por migração, com a fonte citada (P-027: dados depois)
-- =====================================================================================================================
create table private.consulta_uf (
  uf            char(2) primary key check (uf in ('AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS',
                                                  'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC',
                                                  'SE', 'SP', 'TO')),
  url           text not null check (char_length(url) <= 300 and url ~ '^https://[a-z0-9.-]+\.[a-z]{2,}(/[^[:space:]]*)?$'),
  fonte         text not null check (char_length(fonte) between 3 and 300),
  conferido_em  date,
  atualizado_em timestamptz not null default now()
);
comment on table private.consulta_uf is
  'UF → endereço da página pública de consulta da NFC-e, com a fonte. Alterada só por migração. Sem linha: o auditor '
  'usa o endereço impresso no cupom. Nenhum endereço é montado a partir do QR.';
alter table private.consulta_uf enable row level security;

-- =====================================================================================================================
-- 6. Buckets das fotos (S1): privados, 3 MB, só JPEG, nenhuma política para anon/authenticated
-- =====================================================================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('cupons-upload', 'cupons-upload', false, 3145728, array['image/jpeg']),
  ('cupons',        'cupons',        false, 3145728, array['image/jpeg'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- =====================================================================================================================
-- 7. Sorteio da amostra (S3): gen_random_uuid (nunca random(), que aceita semente, nem o id do cupom)
-- =====================================================================================================================
create function private.sortear(p_chance numeric)
returns boolean
language sql
volatile
set search_path = ''
as $$
  -- 48 bits aleatórios da UUID v4 (os 12 primeiros dígitos hexadecimais) → número em [0, 1).
  select coalesce(p_chance, 0) > 0
     and ('x' || left(replace(gen_random_uuid()::text, '-', ''), 12))::bit(48)::bigint::numeric / 281474976710656
         < p_chance;
$$;

-- =====================================================================================================================
-- 8. Foto em passos: emitir → reservar → registrar ou recusar
-- =====================================================================================================================
create function public.issue_upload(p_user_id uuid, p_session_id uuid, p_ip_hash text, p_device_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id        uuid := gen_random_uuid();
  v_path      text;
  v_expira    timestamptz;
  v_ok_conta  boolean;
  v_ok_ip     boolean;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if coalesce(p_ip_hash, '') !~ '^[0-9a-f]{64}$' or (p_device_hash is not null and p_device_hash !~ '^[0-9a-f]{64}$') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  -- Só participante (a foto fica na pasta do perfil). A conta bloqueada é barrada no envio (S-04).
  if not exists (select 1 from public.profiles p where p.id = p_user_id and p.anonimizado_em is null) then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  if (private.setting('modo_instabilidade') #>> '{}')::boolean then
    raise exception 'service_paused';
  end if;

  -- 20 por participante e 60 por IP por hora; a contagem fica gravada mesmo na recusa (devolvida). O IP só conta
  -- depois que a conta passou: quem insiste além das 20 dele não gasta a cota de quem divide o IP (CGNAT do celular).
  v_ok_conta := private.contar('upload:' || p_user_id::text,
                               (private.setting('upload_limite_hora') #>> '{}')::integer, interval '1 hour');
  v_ok_ip := false;
  if v_ok_conta then
    v_ok_ip := private.contar('upload_ip:' || p_ip_hash,
                              (private.setting('upload_limite_ip_hora') #>> '{}')::integer, interval '1 hour');
  end if;
  if not v_ok_ip then
    return jsonb_build_object('ok', false, 'motivo', 'rate_limited', 'aguarde_s', private.aguarde_janela(interval '1 hour'));
  end if;

  v_path := p_user_id::text || '/' || v_id::text || '.jpg';
  v_expira := now() + make_interval(mins => (private.setting('upload_validade_min') #>> '{}')::integer);
  insert into private.uploads_emitidos (id, user_id, path, ip_hash, device_hash, expira_em)
  values (v_id, p_user_id, v_path, p_ip_hash, p_device_hash, v_expira);

  -- O serviço assina a URL do bucket cupons-upload com este caminho; o tamanho máximo é o de foto_max_bytes.
  return jsonb_build_object('ok', true, 'id', v_id, 'path', v_path, 'expira_em', v_expira);
end
$$;

-- Reserva o upload para processar: uma vez só (na corrida, um vence) e dentro da validade.
create function public.claim_upload(p_user_id uuid, p_session_id uuid, p_upload_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path   text;
  v_status text;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  update private.uploads_emitidos u
     set status = 'processando', processando_em = now()
   where u.id = p_upload_id and u.user_id = p_user_id and u.status = 'emitido' and u.expira_em > now()
  returning u.path into v_path;
  if v_path is not null then
    return jsonb_build_object('ok', true, 'path', v_path);
  end if;

  -- Upload de outra conta responde igual a um id inexistente.
  select u.status into v_status from private.uploads_emitidos u where u.id = p_upload_id and u.user_id = p_user_id;
  if v_status is null then
    raise exception 'upload_not_found' using errcode = 'P0002';
  end if;
  if v_status = 'emitido' then
    raise exception 'upload_expired';
  end if;
  raise exception 'upload_already_processed';
end
$$;

-- Registro da foto já tratada (TypeScript puro, sem decodificar; S1). Caminho, aparelho e IP vêm do upload emitido,
-- nunca de parâmetro; o participante não chama (só o GRANT de service_role decide).
create function public.register_receipt_photo(p_user_id uuid, p_session_id uuid, p_upload_id uuid, p_bytes integer,
                                              p_largura integer, p_altura integer, p_sha256 text,
                                              p_sha256_original text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_up   private.uploads_emitidos;
  v_foto bigint;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_bytes is null or p_bytes < 1 or p_bytes > (private.setting('foto_max_bytes') #>> '{}')::integer
     or p_largura is null or p_largura not between 1 and 2048
     or p_altura is null or p_altura not between 1 and 2048
     or coalesce(p_sha256, '') !~ '^[0-9a-f]{64}$'
     or coalesce(p_sha256_original, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  select * into v_up from private.uploads_emitidos u where u.id = p_upload_id and u.user_id = p_user_id for update;
  if not found then
    raise exception 'upload_not_found' using errcode = 'P0002';
  end if;
  if v_up.status = 'emitido' then
    raise exception 'upload_not_claimed';
  end if;
  if v_up.status <> 'processando' then
    raise exception 'upload_already_processed';
  end if;

  insert into private.receipt_photos (user_id, path, bytes, largura, altura, sha256, sha256_original, device_hash, ip_hash)
  values (p_user_id, v_up.path, p_bytes, p_largura, p_altura, p_sha256, p_sha256_original, v_up.device_hash, v_up.ip_hash)
  returning id into v_foto;
  update private.uploads_emitidos
     set status = 'processado', photo_id = v_foto, processado_em = now()
   where id = v_up.id;
  return jsonb_build_object('ok', true);
end
$$;

-- Recusa do tratamento (tipo, tamanho, arquivo corrompido ou falha): o upload reservado fica recusado com o motivo.
create function public.reject_upload(p_user_id uuid, p_session_id uuid, p_upload_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_motivo is null or p_motivo not in ('photo_not_jpeg', 'photo_too_big', 'photo_too_many_pixels',
                                          'photo_unprocessable', 'storage_unavailable', 'erro_interno') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select u.status into v_status from private.uploads_emitidos u
   where u.id = p_upload_id and u.user_id = p_user_id for update;
  if v_status is null then
    raise exception 'upload_not_found' using errcode = 'P0002';
  end if;
  if v_status = 'emitido' then
    raise exception 'upload_not_claimed';
  end if;
  if v_status <> 'processando' then
    raise exception 'upload_already_processed';
  end if;
  update private.uploads_emitidos
     set status = 'recusado', motivo = p_motivo, processado_em = now()
   where id = p_upload_id;
  return jsonb_build_object('ok', true);
end
$$;

-- =====================================================================================================================
-- 9. Conferir a chave (passo 1)
-- =====================================================================================================================
create function public.check_receipt_key(p_user_id uuid, p_session_id uuid, p_access_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_problema text;
  v_chave    char(44);
  v_perfil   boolean;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  -- Contra varredura de chaves: 30 por hora por participante (recusa devolvida, para a contagem ficar gravada).
  if not private.contar('chave:' || p_user_id::text, (private.setting('chave_limite_hora') #>> '{}')::integer,
                        interval '1 hour') then
    return jsonb_build_object('ok', false, 'motivo', 'rate_limited', 'aguarde_s', private.aguarde_janela(interval '1 hour'));
  end if;

  v_perfil := exists (select 1 from public.profiles p where p.id = p_user_id);
  v_problema := private.chave_problema(p_access_key);
  if v_problema is not null then
    -- Fora do formato a chave não cabe na tabela; as demais tentativas viram sinal para a equipe.
    if v_problema <> 'key_invalid_format' and v_perfil then
      insert into private.key_attempts (access_key, user_id, resultado)
      values (p_access_key, p_user_id,
              case when v_problema in ('key_out_of_period', 'key_future_month') then 'fora_do_periodo' else 'invalida' end);
    end if;
    return jsonb_build_object('ok', false, 'motivo', v_problema);
  end if;

  -- Ocupada por qualquer cupom, inclusive um reprovado do próprio participante: o reenvio é pelo protocolo (S5).
  v_chave := p_access_key;
  if exists (select 1 from public.receipts r where r.access_key = v_chave) then
    if v_perfil then
      insert into private.key_attempts (access_key, user_id, resultado) values (v_chave, p_user_id, 'duplicada');
    end if;
    return jsonb_build_object('ok', false, 'motivo', 'key_already_used');
  end if;

  -- UF, CNPJ, mês e modelo o serviço tira da própria chave; daqui só sai o que o banco sabe (S-05).
  return jsonb_build_object('ok', true) || private.nome_loja(substr(v_chave, 7, 14));
end
$$;

-- =====================================================================================================================
-- 10. Envio e reenvio (S-04): auxiliares comuns
-- =====================================================================================================================
-- Resposta do envio: nunca traz score, sinais, sinalização nem página obrigatória (§4.4). O serviço monta o protocolo
-- (C-<id>) e o status (em análise) a partir daqui.
create function private.cupom_resposta(p_id bigint)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'id', r.id, 'pontos', r.pontos_declarados,
                            'prazo_ate', r.created_at
                                         + make_interval(hours => (private.setting('prazo_analise_h') #>> '{}')::integer))
    from public.receipts r
   where r.id = p_id;
$$;

-- Passos 1 a 3: sessão, conta, pausa, trava do dia, idempotência e limite diário. Ordem de travas (BD-04): perfil →
-- trava consultiva do dia → cupom original (reenvio) → fotos. Devolve {existente} (mesmo idem) ou {status} da conta.
create function private.cupom_preparar(p_user_id uuid, p_session_id uuid, p_idem uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_status    text;
  v_existente bigint;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_idem is null then
    raise exception 'idempotency_required' using errcode = '22023';
  end if;
  select p.status into v_status from public.profiles p where p.id = p_user_id and p.anonimizado_em is null for share;
  if not found then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  -- Conta sinalizada NÃO é recusada: o cupom entra com o sinal interno conta_sinalizada (§4.4).
  if v_status = 'bloqueado' then
    raise exception 'account_blocked' using errcode = '42501';
  end if;
  if (private.setting('modo_instabilidade') #>> '{}')::boolean then
    raise exception 'service_paused';
  end if;

  -- Dois envios simultâneos da mesma conta passam um de cada vez pelo limite e pela idempotência.
  perform pg_advisory_xact_lock(hashtextextended('cupom:' || p_user_id::text, 0));
  select r.id into v_existente from public.receipts r where r.user_id = p_user_id and r.idem = p_idem;
  if v_existente is not null then
    return jsonb_build_object('existente', private.cupom_resposta(v_existente));
  end if;
  -- 5 por dia no fuso de São Paulo, de qualquer status, contando o reenvio.
  if (select count(*) from public.receipts r
       where r.user_id = p_user_id
         and r.created_at >= (date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'))
     >= (private.setting('max_cupons_dia') #>> '{}')::integer then
    raise exception 'daily_limit';
  end if;
  return jsonb_build_object('status', v_status);
end
$$;

-- Passo 5: fotos do participante, processadas, sem cupom e com menos de 24 h, travadas na ordem enviada.
-- Devolve os ids de receipt_photos na mesma ordem dos `foto_id` (uuids dos uploads).
create function private.cupom_fotos(p_user_id uuid, p_foto_ids uuid[])
returns bigint[]
language plpgsql
set search_path = ''
as $$
declare
  v_qtd integer := coalesce(cardinality(p_foto_ids), 0);
  v_ids bigint[];
begin
  if v_qtd < 1
     or v_qtd > (private.setting('max_fotos_cupom') #>> '{}')::integer
     or array_position(p_foto_ids, null) is not null
     or v_qtd <> (select count(distinct x) from unnest(p_foto_ids) as x) then
    raise exception 'photo_invalid';
  end if;
  select array_agg(x.id order by x.ordem) into v_ids
    from (select f.id, array_position(p_foto_ids, u.id) as ordem
            from private.uploads_emitidos u
            join private.receipt_photos f on f.id = u.photo_id
           where u.id = any (p_foto_ids)
             and u.user_id = p_user_id
             and u.status = 'processado'
             and f.user_id = p_user_id
             and f.receipt_id is null
             and f.created_at > now() - interval '24 hours'
             for update of f) x;
  if coalesce(cardinality(v_ids), 0) <> v_qtd then
    raise exception 'photo_invalid';
  end if;
  return v_ids;
end
$$;

-- Passo 6 (AC-28): itens validados e pontos lidos dos produtos UMA vez, num array local. Devolve
-- [{sku, qtd, pontos_unit}] na ordem enviada; daí saem a soma, o teto e os receipt_items.
create function private.cupom_itens(p_items jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_itens jsonb;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'items_invalid';
  end if;
  -- Cada item: objeto com sku no formato do catálogo e qtd inteira de 1 a 99 (sem conversão que possa falhar).
  if exists (select 1 from jsonb_array_elements(p_items) as e (item)
              where jsonb_typeof(e.item) <> 'object'
                 or jsonb_typeof(e.item -> 'sku') is distinct from 'string'
                 or jsonb_typeof(e.item -> 'qtd') is distinct from 'number'
                 or (e.item ->> 'sku') !~ '^[a-z][a-z0-9_]{1,30}$'
                 or (e.item ->> 'qtd') !~ '^[1-9][0-9]?$')
     or (select count(distinct e.item ->> 'sku') from jsonb_array_elements(p_items) as e (item))
        <> jsonb_array_length(p_items) then
    raise exception 'items_invalid';
  end if;

  select jsonb_agg(jsonb_build_object('sku', p.sku, 'qtd', (x.item ->> 'qtd')::integer, 'pontos_unit', p.pontos,
                                      'ativo', p.ativo)
                   order by x.ordem)
    into v_itens
    from jsonb_array_elements(p_items) with ordinality as x (item, ordem)
    join public.products p on p.sku = (x.item ->> 'sku');
  if coalesce(jsonb_array_length(v_itens), 0) <> jsonb_array_length(p_items) then
    raise exception 'items_invalid';
  end if;
  if exists (select 1 from jsonb_array_elements(v_itens) as i (item) where not (i.item ->> 'ativo')::boolean) then
    raise exception 'product_inactive';
  end if;
  return v_itens;
end
$$;

-- Sinais do envio (S7, §4.4): [{codigo, peso, params}], com os pesos de settings. O participante nunca vê.
create function private.cupom_sinais(p_user_id uuid, p_status_conta text, p_chave text, p_unidades integer,
                                     p_pontos integer, p_fotos bigint[], p_device_hash text)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_pesos  jsonb := private.setting('sinais_pesos');
  v_sinais jsonb := '[]'::jsonb;
  v_chave  char(44) := p_chave;
  v_n      integer;
begin
  if p_unidades >= (private.setting('sinal_muitos_itens_unidades') #>> '{}')::integer then
    v_sinais := v_sinais || jsonb_build_array(jsonb_build_object(
      'codigo', 'muitos_itens', 'peso', (v_pesos ->> 'muitos_itens')::integer, 'params', jsonb_build_object('unidades', p_unidades)));
  end if;

  if p_pontos >= (private.setting('pontos_altos_minimo') #>> '{}')::integer then
    v_sinais := v_sinais || jsonb_build_array(jsonb_build_object(
      'codigo', 'pontos_altos', 'peso', (v_pesos ->> 'pontos_altos')::integer, 'params', jsonb_build_object('pontos', p_pontos)));
  end if;

  -- Mesma foto (SHA-256 do original, ou do final) já vista em outra conta ou em outro cupom. A mesma foto enviada duas
  -- vezes pela mesma pessoa e ainda sem cupom (nova tentativa de rede) não conta.
  select count(distinct g.id) into v_n
    from private.receipt_photos f
    join private.receipt_photos g
      on g.id <> f.id
     and (g.sha256_original = f.sha256_original or g.sha256 = f.sha256)
     and (g.user_id <> p_user_id or g.receipt_id is not null)
   where f.id = any (p_fotos);
  if v_n > 0 then
    v_sinais := v_sinais || jsonb_build_array(jsonb_build_object(
      'codigo', 'foto_repetida', 'peso', (v_pesos ->> 'foto_repetida')::integer, 'params', jsonb_build_object('fotos', v_n)));
  end if;

  select count(distinct k.user_id) into v_n
    from private.key_attempts k
   where k.access_key = v_chave and k.user_id <> p_user_id;
  if v_n > 0 then
    v_sinais := v_sinais || jsonb_build_array(jsonb_build_object(
      'codigo', 'chave_ja_tentada', 'peso', (v_pesos ->> 'chave_ja_tentada')::integer, 'params', jsonb_build_object('contas', v_n)));
  end if;

  if exists (select 1 from public.profiles p
              where p.id = p_user_id
                and p.created_at > now() - make_interval(days => (private.setting('sinal_conta_nova_dias') #>> '{}')::integer)) then
    v_sinais := v_sinais || jsonb_build_array(jsonb_build_object(
      'codigo', 'conta_nova', 'peso', (v_pesos ->> 'conta_nova')::integer, 'params', '{}'::jsonb));
  end if;

  -- No máximo 5 cupons por dia por conta: o índice (user_id, created_at) basta, sem índice por CNPJ.
  select count(*) + 1 into v_n
    from public.receipts r
   where r.user_id = p_user_id
     and r.created_at >= (date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')
     and r.cnpj = substr(p_chave, 7, 14);
  if v_n >= (private.setting('sinal_mesma_loja_cupons') #>> '{}')::integer then
    v_sinais := v_sinais || jsonb_build_array(jsonb_build_object(
      'codigo', 'mesma_loja_repetida', 'peso', (v_pesos ->> 'mesma_loja_repetida')::integer, 'params', jsonb_build_object('cupons', v_n)));
  end if;

  if p_device_hash is not null then
    select count(distinct d.user_id) into v_n
      from private.devices d
     where d.device_hash = p_device_hash and d.user_id <> p_user_id;
    if v_n > 0 then
      v_sinais := v_sinais || jsonb_build_array(jsonb_build_object(
        'codigo', 'aparelho_compartilhado', 'peso', (v_pesos ->> 'aparelho_compartilhado')::integer,
        'params', jsonb_build_object('contas', v_n)));
    end if;
  end if;

  -- Sinal interno: conta sinalizada pela equipe entra sempre com risco alto (peso = corte).
  if p_status_conta = 'sinalizado' then
    v_sinais := v_sinais || jsonb_build_array(jsonb_build_object(
      'codigo', 'conta_sinalizada', 'peso', (private.setting('risco_alto_corte') #>> '{}')::integer, 'params', '{}'::jsonb));
  end if;
  return v_sinais;
end
$$;

-- Passo 7: score, página obrigatória e gravação (cupom, itens, fotos, aparelho, loja, auditoria e aviso).
create function private.cupom_gravar(p_user_id uuid, p_status_conta text, p_chave text, p_itens jsonb, p_pontos integer,
                                     p_fotos bigint[], p_idem uuid, p_reenvio_de bigint)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_device    text;
  v_ip        text;
  v_unidades  integer;
  v_sinais    jsonb;
  v_score     integer;
  v_motivos   text[] := '{}'::text[];
  v_id        bigint;
  v_restricao text;
begin
  -- Aparelho e IP: os do upload emitido (gravados pelo servidor na foto), nunca do cliente.
  select f.device_hash, f.ip_hash into v_device, v_ip from private.receipt_photos f where f.id = p_fotos[1];
  select sum((i.item ->> 'qtd')::integer)::integer into v_unidades from jsonb_array_elements(p_itens) as i (item);

  v_sinais := private.cupom_sinais(p_user_id, p_status_conta, p_chave, v_unidades, p_pontos, p_fotos, v_device);
  select least(100, coalesce(sum((s.item ->> 'peso')::integer), 0))::integer into v_score
    from jsonb_array_elements(v_sinais) as s (item);

  -- Página obrigatória: risco alto, pontos altos ou amostra (sorteada sempre; não muda pontos, status nem prazo).
  if v_score >= (private.setting('risco_alto_corte') #>> '{}')::integer then
    v_motivos := array_append(v_motivos, 'risco_alto');
  end if;
  if p_pontos >= (private.setting('pontos_altos_minimo') #>> '{}')::integer then
    v_motivos := array_append(v_motivos, 'pontos_altos');
  end if;
  if private.sortear((private.setting('amostra_pagina_chance') #>> '{}')::numeric) then
    v_motivos := array_append(v_motivos, 'amostra');
  end if;

  begin
    insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados,
                                 risk_score, signals, sinais, pagina_obrigatoria, pagina_motivos, reenvio_de, idem,
                                 device_hash, ip_hash)
    values (p_user_id, p_chave, substr(p_chave, 7, 14), private.uf_do_codigo(left(p_chave, 2)), substr(p_chave, 3, 4),
            substr(p_chave, 23, 3), substr(p_chave, 26, 9), p_pontos, v_score::smallint, v_sinais,
            coalesce((select array_agg(s.item ->> 'codigo') from jsonb_array_elements(v_sinais) as s (item)), '{}'),
            cardinality(v_motivos) > 0, v_motivos, p_reenvio_de, p_idem, v_device, v_ip)
    returning id into v_id;
  exception when unique_violation then
    -- O índice único parcial da chave é a garantia final contra dois envios simultâneos da mesma nota.
    get stacked diagnostics v_restricao = constraint_name;
    if v_restricao = 'receipts_access_key_uniq' then
      raise exception 'key_already_used';
    elsif v_restricao = 'receipts_reenvio_unico' then
      raise exception 'resend_not_allowed';
    end if;
    raise;
  end;

  insert into public.receipt_items (receipt_id, user_id, sku, qtd, pontos_unit)
  select v_id, p_user_id, i.sku, i.qtd, i.pontos_unit
    from jsonb_to_recordset(p_itens) as i (sku text, qtd integer, pontos_unit integer);

  update private.receipt_photos f
     set receipt_id = v_id, ordem = array_position(p_fotos, f.id)
   where f.id = any (p_fotos);

  if v_device is not null then
    insert into private.devices as d (device_hash, user_id) values (v_device, p_user_id)
    on conflict (device_hash, user_id) do update set last_seen = now();
  end if;

  -- Fila do job que busca o nome da loja (V24).
  insert into private.stores (cnpj, uf)
  values (substr(p_chave, 7, 14), private.uf_do_codigo(left(p_chave, 2)))
  on conflict (cnpj) do nothing;

  -- Sem CPF, chave, caminho, IP ou aparelho na auditoria (BD-17).
  perform private.audit(p_user_id, 'cupom_recebido', 'receipts', v_id::text,
                        jsonb_build_object('pontos', p_pontos, 'score', v_score, 'pagina_obrigatoria', cardinality(v_motivos) > 0,
                                           'reenvio_de', p_reenvio_de));
  perform private.notify(p_user_id, 'cupom_recebido', 'Cupom recebido', 'Seus ' || p_pontos || ' pontos estão em análise.');
  return v_id;
end
$$;

-- =====================================================================================================================
-- 11. Envio (passo 4 da tela) e reenvio pelo protocolo
-- =====================================================================================================================
-- Do cliente vêm só a chave, os itens (sku, qtd), os `foto_id` emitidos pelo servidor e o `idem`.
create function public.submit_receipt(p_user_id uuid, p_session_id uuid, p_access_key text, p_items jsonb,
                                      p_foto_ids uuid[], p_idem uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_preparo  jsonb;
  v_problema text;
  v_chave    char(44);
  v_fotos    bigint[];
  v_itens    jsonb;
  v_soma     integer;
  v_teto     integer;
  v_pontos   integer;
  v_id       bigint;
begin
  v_preparo := private.cupom_preparar(p_user_id, p_session_id, p_idem);
  if v_preparo ? 'existente' then
    return v_preparo -> 'existente';
  end if;

  -- 4. Chave: regras 1 a 8 e ocupação. Ocupada → recusa devolvida, para a tentativa ficar registrada.
  v_problema := private.chave_problema(p_access_key);
  if v_problema is not null then
    raise exception using message = v_problema;
  end if;
  v_chave := p_access_key;
  if exists (select 1 from public.receipts r where r.access_key = v_chave) then
    insert into private.key_attempts (access_key, user_id, resultado) values (v_chave, p_user_id, 'duplicada');
    return jsonb_build_object('ok', false, 'motivo', 'key_already_used');
  end if;

  -- 5 e 6.
  v_fotos := private.cupom_fotos(p_user_id, p_foto_ids);
  v_itens := private.cupom_itens(p_items);
  select sum((i.item ->> 'qtd')::integer * (i.item ->> 'pontos_unit')::integer)::integer into v_soma
    from jsonb_array_elements(v_itens) as i (item);
  v_teto := (private.setting('max_pontos_cupom') #>> '{}')::integer;
  v_pontos := case when v_teto is null then v_soma else least(v_soma, v_teto) end;

  -- 7.
  v_id := private.cupom_gravar(p_user_id, v_preparo ->> 'status', v_chave, v_itens, v_pontos, v_fotos, p_idem, null);

  -- AC-28: os pontos do cupom são exatamente os dos itens gravados (com o teto).
  if v_pontos is distinct from (select case when v_teto is null then sum(i.pontos) else least(sum(i.pontos), v_teto) end
                                  from public.receipt_items i where i.receipt_id = v_id) then
    raise exception 'points_mismatch';
  end if;
  return private.cupom_resposta(v_id);
end
$$;

-- Reenvio (S5): só foto nova. Chave, itens e pontos copiados do primeiro envio (não relidos dos produtos); conta nos
-- 5 por dia; recusado com a mesma foto.
create function public.resubmit_receipt(p_user_id uuid, p_session_id uuid, p_receipt_id bigint, p_foto_ids uuid[],
                                        p_idem uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_preparo  jsonb;
  v_orig     public.receipts;
  v_permite  boolean;
  v_problema text;
  v_fotos    bigint[];
  v_itens    jsonb;
  v_id       bigint;
begin
  v_preparo := private.cupom_preparar(p_user_id, p_session_id, p_idem);
  if v_preparo ? 'existente' then
    return v_preparo -> 'existente';
  end if;

  -- Cupom de outra conta responde igual a um inexistente.
  select * into v_orig from public.receipts r where r.id = p_receipt_id and r.user_id = p_user_id for update;
  if not found then
    raise exception 'receipt_not_found' using errcode = 'P0002';
  end if;
  select m.permite_reenvio into v_permite from public.rejection_reasons m where m.id = v_orig.rejection_reason_id;
  if v_orig.status <> 'reprovado' or not coalesce(v_permite, false) or v_orig.reenvio_de is not null
     or exists (select 1 from public.receipts r where r.reenvio_de = v_orig.id) then
    raise exception 'resend_not_allowed';
  end if;

  -- 4. A mesma chave continua sujeita ao período da campanha.
  v_problema := private.chave_problema(v_orig.access_key);
  if v_problema is not null then
    raise exception using message = v_problema;
  end if;

  -- 5. Foto nova: nenhuma igual (SHA-256 do original ou do final) a uma foto do cupom reprovado.
  v_fotos := private.cupom_fotos(p_user_id, p_foto_ids);
  if exists (select 1
               from private.receipt_photos n
               join private.receipt_photos o on o.receipt_id = v_orig.id
              where n.id = any (v_fotos)
                and (n.sha256_original = o.sha256_original or n.sha256 = o.sha256)) then
    raise exception 'resend_same_photo';
  end if;

  -- 6. Itens e pontos do primeiro envio, congelados.
  select jsonb_agg(jsonb_build_object('sku', i.sku, 'qtd', i.qtd, 'pontos_unit', i.pontos_unit) order by i.id)
    into v_itens
    from public.receipt_items i
   where i.receipt_id = v_orig.id;

  -- A chave passa do reprovado para o reenvio.
  update public.receipts set bloqueia_chave = false where id = v_orig.id and bloqueia_chave;

  v_id := private.cupom_gravar(p_user_id, v_preparo ->> 'status', v_orig.access_key, v_itens, v_orig.pontos_declarados,
                               v_fotos, p_idem, v_orig.id);
  if (select sum(i.pontos) from public.receipt_items i where i.receipt_id = v_id)
     is distinct from (select sum(i.pontos) from public.receipt_items i where i.receipt_id = v_orig.id) then
    raise exception 'points_mismatch';
  end if;
  return private.cupom_resposta(v_id);
end
$$;

-- =====================================================================================================================
-- 12. As assinaturas antigas saem (DROP; revoke deixaria o overload chamável) e só o servidor executa as novas
-- =====================================================================================================================
drop function public.check_receipt_key(text);
drop function public.submit_receipt(text, jsonb, bigint[], text, integer);
drop function public.register_receipt_photo(uuid, text, integer, integer, integer, text, bigint, text, text, text);

revoke execute on function
  public.issue_upload(uuid, uuid, text, text),
  public.claim_upload(uuid, uuid, uuid),
  public.register_receipt_photo(uuid, uuid, uuid, integer, integer, integer, text, text),
  public.reject_upload(uuid, uuid, uuid, text),
  public.check_receipt_key(uuid, uuid, text),
  public.submit_receipt(uuid, uuid, text, jsonb, uuid[], uuid),
  public.resubmit_receipt(uuid, uuid, bigint, uuid[], uuid)
  from public, anon, authenticated;

grant execute on function
  public.issue_upload(uuid, uuid, text, text),
  public.claim_upload(uuid, uuid, uuid),
  public.register_receipt_photo(uuid, uuid, uuid, integer, integer, integer, text, text),
  public.reject_upload(uuid, uuid, uuid, text),
  public.check_receipt_key(uuid, uuid, text),
  public.submit_receipt(uuid, uuid, text, jsonb, uuid[], uuid),
  public.resubmit_receipt(uuid, uuid, bigint, uuid[], uuid)
  to service_role;
