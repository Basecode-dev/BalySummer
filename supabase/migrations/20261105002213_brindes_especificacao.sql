-- Especificação dos brindes e canal de atendimento (pedido do responsável de 04/11/2026, depois da faixas_so_adm):
--   1. cada faixa (`reward_products`) ganha `descricao` (texto simples, até 600 caracteres, sem HTML: sem `<` nem `>`,
--      sem caractere de controle além da quebra de linha) e a foto em `imagem_path` (a coluna já existia, sempre nula;
--      passa a ter o formato `{id do prêmio}/{uuid}.jpg`, decidido pelo banco). A leitura pública (GRANT de coluna de
--      anon) e as leituras do participante passam a trazê-las. Descrição e foto continuam editáveis com brinde
--      concedido (nome e modelo seguem travados: é o que a logística despacha), com alerta à gestão (`premio_editado`,
--      antes e depois), como as outras edições de prêmio;
--   2. foto do brinde como a do cupom (S1, o servidor não decodifica imagem): `issue_reward_upload` emite o caminho no
--      bucket privado `premios-upload` (validade de `upload_validade_min`, 30 por hora por administrador), o servidor
--      trata o JPEG em TypeScript puro e grava a versão final no bucket **público** `premios` (leitura pelo endpoint de
--      objeto público do Storage; nenhuma política em storage.objects: listar e gravar, só o servidor);
--      `claim_reward_upload` reserva, `set_reward_image` registra, `reject_reward_upload` recusa e
--      `remove_reward_image` tira a foto;
--   3. canal de atendimento (`settings.suporte_url`, nulo até a Baly confirmar): `set_support_url`, só `https://` ou
--      `mailto:`, até 300 caracteres (também em CHECK da tabela), com alerta à gestão (`configuracao_alterada`);
--   4. `admin eu`: o administrador ganha a tela `atendimento`.
--
-- Tudo só pelo administrador (private.eh_adm: auditor com admin_roles.adm, aal2, TOTP recente, sessão ≤ 8 h). Funções
-- `security definer`, `search_path = ''`, executáveis só por `service_role`, com (p_user_id, p_session_id) conferidos
-- no banco, sem auth.uid(). Ordem de travas (BD-04): faixas (consultiva, só nome, modelo ou pontuação) → upload do
-- prêmio (por id) → produto de resgate; o canal trava só a linha de settings.

-- =====================================================================================================================
-- 1. Descrição e foto da faixa
-- =====================================================================================================================
-- Texto simples já normalizado pelo servidor (sem espaço nem quebra de linha nas pontas): sem `<` nem `>` (nada que
-- pareça HTML) e sem caractere de controle (C0, DEL e C1) além da quebra de linha. O CHECK e a função usam a mesma regra.
create function private.descricao_do_premio_valida(p text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p is not null
     and char_length(p) between 1 and 600
     and p = btrim(p, E' \n')
     and p !~ '[<>]'
     and p !~ '[\x01-\x09\x0B-\x1F\x7F-\x9F]';
$$;

alter table public.reward_products
  add column descricao text,
  add constraint reward_products_descricao_valida
    check (descricao is null or private.descricao_do_premio_valida(descricao)),
  -- Caminho no bucket `premios`, sempre o do próprio prêmio e um uuid novo por foto (URL imutável).
  add constraint reward_products_imagem_caminho
    check (imagem_path is null
           or (imagem_path ~ '^[1-9][0-9]{0,18}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
               and split_part(imagem_path, '/', 1) = id::text));
comment on column public.reward_products.descricao is
  'O que vem no brinde (texto simples, até 600 caracteres, sem HTML). Editável pelo administrador mesmo com brinde '
  'concedido; público.';
comment on column public.reward_products.imagem_path is
  'Foto do brinde no bucket público `premios` ({id}/{uuid}.jpg), gravada só pelo servidor (set_reward_image).';

-- A faixa é pública (S2): a descrição também. O caminho da foto já estava no GRANT.
grant select (descricao) on public.reward_products to anon, authenticated;

-- =====================================================================================================================
-- 2. Buckets da foto do brinde: entrada privada e versão final pública, 1 MB e só JPEG
-- =====================================================================================================================
-- Nenhuma política em storage.objects: anon e authenticated não listam nem gravam; a leitura pública do `premios` é a
-- do endpoint de objeto público (`/storage/v1/object/public/premios/...`), que só vale para bucket `public`.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('premios-upload', 'premios-upload', false, 1048576, array['image/jpeg']),
  ('premios',        'premios',        true,  1048576, array['image/jpeg'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- =====================================================================================================================
-- 3. Uploads emitidos para a foto do brinde: o caminho e a validade nascem aqui
-- =====================================================================================================================
create table private.premio_uploads (
  id             uuid primary key,
  reward_id      bigint not null references public.reward_products (id) on delete cascade,
  -- {reward_id}/{id}.jpg, o mesmo nos buckets premios-upload (original) e premios (final).
  path           text not null unique,
  emitido_por    uuid not null,
  status         text not null default 'emitido' check (status in ('emitido', 'processando', 'processado', 'recusado')),
  motivo         text check (motivo in ('photo_not_jpeg', 'photo_too_big', 'photo_too_many_pixels', 'photo_unprocessable',
                                        'storage_unavailable', 'erro_interno')),
  emitido_em     timestamptz not null default now(),
  expira_em      timestamptz not null,
  processando_em timestamptz,
  processado_em  timestamptz,
  bytes          integer check (bytes between 1 and 1048576),
  largura        integer check (largura between 1 and 1600),
  altura         integer check (altura between 1 and 1600),
  sha256         text check (sha256 ~ '^[0-9a-f]{64}$'),
  constraint premio_uploads_caminho check (path = reward_id::text || '/' || id::text || '.jpg'),
  constraint premio_uploads_motivo check ((status = 'recusado') = (motivo is not null)),
  constraint premio_uploads_registro check ((status = 'processado') = (sha256 is not null))
);
comment on table private.premio_uploads is
  'URLs de upload da foto do brinde, emitidas pelo servidor só para o administrador. Caminho e validade nascem aqui.';
create index premio_uploads_reward_idx on private.premio_uploads (reward_id);
create index premio_uploads_emissor_idx on private.premio_uploads (emitido_por, emitido_em desc);
alter table private.premio_uploads enable row level security;

-- =====================================================================================================================
-- 4. Foto do brinde: emitir → reservar → registrar ou recusar; tirar
-- =====================================================================================================================
create function public.issue_reward_upload(p_user_id uuid, p_session_id uuid, p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_up     uuid := gen_random_uuid();
  v_path   text;
  v_expira timestamptz;
begin
  if not private.eh_adm(p_user_id, p_session_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_id is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if not exists (select 1 from public.reward_products w where w.id = p_id) then
    raise exception 'reward_not_found' using errcode = 'P0002';
  end if;
  -- 30 por hora por administrador; a contagem fica gravada mesmo na recusa (devolvida).
  if not private.contar('premio_upload:' || p_user_id::text, 30, interval '1 hour') then
    return jsonb_build_object('ok', false, 'motivo', 'rate_limited', 'aguarde_s', private.aguarde_janela(interval '1 hour'));
  end if;

  v_path := p_id::text || '/' || v_up::text || '.jpg';
  v_expira := now() + make_interval(mins => (private.setting('upload_validade_min') #>> '{}')::integer);
  insert into private.premio_uploads (id, reward_id, path, emitido_por, expira_em)
  values (v_up, p_id, v_path, p_user_id, v_expira);
  -- O serviço assina a URL do bucket premios-upload com este caminho.
  return jsonb_build_object('ok', true, 'id', v_up, 'path', v_path, 'expira_em', v_expira);
end
$$;

-- Reserva para processar: só quem emitiu, uma vez só (na corrida, um vence) e dentro da validade.
create function public.claim_reward_upload(p_user_id uuid, p_session_id uuid, p_upload_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_path   text;
  v_reward bigint;
  v_status text;
begin
  if not private.eh_adm(p_user_id, p_session_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_upload_id is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  update private.premio_uploads u
     set status = 'processando', processando_em = now()
   where u.id = p_upload_id and u.emitido_por = p_user_id and u.status = 'emitido' and u.expira_em > now()
  returning u.path, u.reward_id into v_path, v_reward;
  if v_path is not null then
    return jsonb_build_object('ok', true, 'path', v_path, 'premio_id', v_reward);
  end if;

  -- Upload de outro administrador responde igual a um id inexistente.
  select u.status into v_status from private.premio_uploads u where u.id = p_upload_id and u.emitido_por = p_user_id;
  if v_status is null then
    raise exception 'upload_not_found' using errcode = 'P0002';
  end if;
  if v_status = 'emitido' then
    raise exception 'upload_expired';
  end if;
  raise exception 'upload_already_processed';
end
$$;

-- Registro da foto já tratada (TypeScript puro, sem decodificar; S1). Caminho e prêmio vêm do upload emitido, nunca de
-- parâmetro. Devolve o caminho anterior para o servidor apagar o arquivo velho do bucket público.
create function public.set_reward_image(p_user_id uuid, p_session_id uuid, p_upload_id uuid, p_bytes integer,
                                        p_largura integer, p_altura integer, p_sha256 text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_up    private.premio_uploads;
  v_antes text;
begin
  if not private.eh_adm(p_user_id, p_session_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_upload_id is null
     or p_bytes is null or p_bytes not between 1 and 1048576
     or p_largura is null or p_largura not between 1 and 1600
     or p_altura is null or p_altura not between 1 and 1600
     or coalesce(p_sha256, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  -- Ordem de travas (BD-04): o upload (por id) antes do produto de resgate.
  select * into v_up from private.premio_uploads u where u.id = p_upload_id and u.emitido_por = p_user_id for update;
  if not found then
    raise exception 'upload_not_found' using errcode = 'P0002';
  end if;
  if v_up.status = 'emitido' then
    raise exception 'upload_not_claimed';
  end if;
  if v_up.status <> 'processando' then
    raise exception 'upload_already_processed';
  end if;
  select w.imagem_path into v_antes from public.reward_products w where w.id = v_up.reward_id for update;
  if not found then
    raise exception 'reward_not_found' using errcode = 'P0002';
  end if;

  update public.reward_products w set imagem_path = v_up.path where w.id = v_up.reward_id;
  update private.premio_uploads u
     set status = 'processado', processado_em = now(), bytes = p_bytes, largura = p_largura, altura = p_altura,
         sha256 = p_sha256
   where u.id = v_up.id;
  perform private.alertar_gestao(p_user_id, 'premio_editado', 'reward_products', v_up.reward_id::text,
                                 jsonb_build_object('antes', jsonb_build_object('imagem', v_antes),
                                                    'depois', jsonb_build_object('imagem', v_up.path)));
  return jsonb_build_object('ok', true, 'id', v_up.reward_id, 'anterior', v_antes);
end
$$;

-- Recusa do tratamento (tipo, tamanho, arquivo corrompido ou falha do Storage), com o motivo da lista fechada.
create function public.reject_reward_upload(p_user_id uuid, p_session_id uuid, p_upload_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_status text;
begin
  if not private.eh_adm(p_user_id, p_session_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_upload_id is null or p_motivo is null
     or p_motivo not in ('photo_not_jpeg', 'photo_too_big', 'photo_too_many_pixels', 'photo_unprocessable',
                         'storage_unavailable', 'erro_interno') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  update private.premio_uploads u
     set status = 'recusado', motivo = p_motivo, processado_em = now()
   where u.id = p_upload_id and u.emitido_por = p_user_id and u.status = 'processando'
  returning u.status into v_status;
  if v_status is not null then
    return jsonb_build_object('ok', true);
  end if;

  select u.status into v_status from private.premio_uploads u where u.id = p_upload_id and u.emitido_por = p_user_id;
  if v_status is null then
    raise exception 'upload_not_found' using errcode = 'P0002';
  end if;
  if v_status = 'emitido' then
    raise exception 'upload_not_claimed';
  end if;
  raise exception 'upload_already_processed';
end
$$;

-- Tira a foto (a faixa fica sem imagem). Devolve o caminho anterior para o servidor apagar o arquivo do bucket.
create function public.remove_reward_image(p_user_id uuid, p_session_id uuid, p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_antes text;
begin
  if not private.eh_adm(p_user_id, p_session_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_id is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select w.imagem_path into v_antes from public.reward_products w where w.id = p_id for update;
  if not found then
    raise exception 'reward_not_found' using errcode = 'P0002';
  end if;
  if v_antes is not null then
    update public.reward_products w set imagem_path = null where w.id = p_id;
    perform private.alertar_gestao(p_user_id, 'premio_editado', 'reward_products', p_id::text,
                                   jsonb_build_object('antes', jsonb_build_object('imagem', v_antes),
                                                      'depois', jsonb_build_object('imagem', null)));
  end if;
  return jsonb_build_object('ok', true, 'id', p_id, 'anterior', v_antes);
end
$$;

-- =====================================================================================================================
-- 5. Editar a faixa com a descrição
-- =====================================================================================================================
-- Assinatura nova (parâmetro a mais): a antiga sai com DROP (um revoke a deixaria viva).
drop function public.update_reward(uuid, uuid, bigint, text, integer, text, numeric, integer);

-- Como na faixas_so_adm, mais a descrição: nulo = não muda; vazio (depois de tirar espaços e quebras de linha das
-- pontas) = tira a descrição. A descrição muda mesmo com brinde concedido (não muda o que a logística despacha) e não
-- toma a trava consultiva das faixas (não afeta concessão). Descrição fora da regra: `reward_description_invalid`.
create function public.update_reward(p_user_id uuid, p_session_id uuid, p_id bigint, p_nome text,
                                     p_faixa_pontos integer, p_modelo text, p_valor_mercado numeric,
                                     p_ordem integer, p_descricao text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_w      public.reward_products;
  v_desc   text;
  v_antes  jsonb;
  v_depois jsonb;
begin
  if not private.eh_adm(p_user_id, p_session_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if (p_nome is null and p_faixa_pontos is null and p_modelo is null and p_valor_mercado is null and p_ordem is null
      and p_descricao is null)
     or not private.premio_valido(p_nome, p_faixa_pontos, p_modelo, p_valor_mercado, p_ordem) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if p_descricao is not null then
    v_desc := nullif(btrim(replace(p_descricao, E'\r\n', E'\n'), E' \n'), '');
    if v_desc is not null and not private.descricao_do_premio_valida(v_desc) then
      raise exception 'reward_description_invalid' using errcode = '22023';
    end if;
  end if;
  -- Nome, modelo ou pontuação: a consultiva exclusiva das faixas antes do produto (BD-04), como na faixas_so_adm.
  if p_nome is not null or p_modelo is not null or p_faixa_pontos is not null then
    perform pg_advisory_xact_lock(hashtextextended('baly:faixas', 0));
  end if;
  select * into v_w from public.reward_products w where w.id = p_id for update;
  if not found then
    raise exception 'reward_not_found' using errcode = 'P0002';
  end if;
  if p_faixa_pontos is not null and p_faixa_pontos <> v_w.faixa_pontos then
    if v_w.ativo then
      raise exception 'reward_active';
    end if;
    if exists (select 1 from public.redemptions d where d.reward_product_id = p_id) then
      raise exception 'reward_in_use';
    end if;
  end if;
  if ((p_nome is not null and btrim(p_nome) <> v_w.nome) or (p_modelo is not null and btrim(p_modelo) <> v_w.modelo))
     and exists (select 1 from public.redemptions d where d.reward_product_id = p_id and d.status <> 'cancelado') then
    return jsonb_build_object('ok', false, 'motivo', 'faixa_com_brindes');
  end if;

  update public.reward_products w
     set nome = coalesce(btrim(p_nome), w.nome), faixa_pontos = coalesce(p_faixa_pontos, w.faixa_pontos),
         modelo = coalesce(btrim(p_modelo), w.modelo), valor_mercado = coalesce(p_valor_mercado, w.valor_mercado),
         ordem = coalesce(p_ordem, w.ordem),
         descricao = case when p_descricao is null then w.descricao else v_desc end
   where w.id = p_id;
  select coalesce(jsonb_object_agg(k.campo, k.antes), '{}'::jsonb), coalesce(jsonb_object_agg(k.campo, k.depois), '{}'::jsonb)
    into v_antes, v_depois
    from (values ('nome', to_jsonb(v_w.nome), to_jsonb(coalesce(btrim(p_nome), v_w.nome))),
                 ('faixa_pontos', to_jsonb(v_w.faixa_pontos), to_jsonb(coalesce(p_faixa_pontos, v_w.faixa_pontos))),
                 ('modelo', to_jsonb(v_w.modelo), to_jsonb(coalesce(btrim(p_modelo), v_w.modelo))),
                 ('valor_mercado', to_jsonb(v_w.valor_mercado), to_jsonb(coalesce(p_valor_mercado, v_w.valor_mercado))),
                 ('ordem', to_jsonb(v_w.ordem), to_jsonb(coalesce(p_ordem, v_w.ordem))),
                 ('descricao', coalesce(to_jsonb(v_w.descricao), 'null'::jsonb),
                  coalesce(to_jsonb(case when p_descricao is null then v_w.descricao else v_desc end), 'null'::jsonb)))
           as k (campo, antes, depois)
   where k.antes is distinct from k.depois;
  if v_antes <> '{}'::jsonb then
    perform private.alertar_gestao(p_user_id, 'premio_editado', 'reward_products', p_id::text,
                                   jsonb_build_object('antes', v_antes, 'depois', v_depois));
  end if;
  return jsonb_build_object('ok', true, 'id', p_id);
end
$$;

-- =====================================================================================================================
-- 6. Canal de atendimento (settings.suporte_url)
-- =====================================================================================================================
-- `https://host[:porta][/caminho]` (sem usuário nem senha antes do host) ou `mailto:endereco[?assunto]`, até 300
-- caracteres, sem espaço, controle, aspas nem `<>`. Nada de `javascript:`, `data:`, `http:` ou caminho relativo.
create function private.canal_de_atendimento_valido(p text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p is not null
     and char_length(p) between 1 and 300
     and p ~ ('^(https://[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(:[0-9]{1,5})?([/?#][^\x01-\x20\x7F<>"''`]*)?'
              '|mailto:[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(\?[^\x01-\x20\x7F<>"''`]*)?)$');
$$;

-- A última barreira: nem por migração o valor sai da regra. O formato descrito em `formato` passa a aceitar o mailto.
alter table public.settings
  add constraint settings_suporte_url_valido
    check (chave <> 'suporte_url' or jsonb_typeof(valor) = 'null' or private.canal_de_atendimento_valido(valor #>> '{}'));
update public.settings
   set formato = '^(https://[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(:[0-9]{1,5})?([/?#][^\x01-\x20\x7F<>"''`]*)?'
                 '|mailto:[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(\?[^\x01-\x20\x7F<>"''`]*)?)$',
       descricao = 'Canal de atendimento (https://, ex.: WhatsApp, ou mailto:) mostrado no site e no app. Nulo até a '
                   'Baly confirmar. Alterado só pelo administrador (set_support_url), com alerta à gestão.'
 where chave = 'suporte_url';

-- Vazio ou nulo = tira o canal. Sem mudança, não grava nem alerta.
create function public.set_support_url(p_user_id uuid, p_session_id uuid, p_url text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_url    text := nullif(btrim(p_url), '');
  v_antes  jsonb;
  v_depois jsonb;
begin
  if not private.eh_adm(p_user_id, p_session_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_url is not null and not private.canal_de_atendimento_valido(v_url) then
    raise exception 'support_url_invalid' using errcode = '22023';
  end if;
  v_depois := coalesce(to_jsonb(v_url), 'null'::jsonb);
  select s.valor into v_antes from public.settings s where s.chave = 'suporte_url' for update;
  if not found then
    raise exception 'setting_not_found' using errcode = 'P0002';
  end if;
  if v_antes is distinct from v_depois then
    update public.settings s set valor = v_depois, updated_by = p_user_id, updated_at = now()
     where s.chave = 'suporte_url';
    perform private.alertar_gestao(p_user_id, 'configuracao_alterada', 'settings', 'suporte_url',
                                   jsonb_build_object('antes', v_antes, 'depois', v_depois));
  end if;
  return jsonb_build_object('ok', true, 'suporte_url', v_url, 'alterado', v_antes is distinct from v_depois);
end
$$;

-- =====================================================================================================================
-- 7. Leituras com a descrição e a foto (mesmas assinaturas)
-- =====================================================================================================================
-- `estoque listar` (lista da equipe): o caminho da foto vai só ao servidor, que monta a URL pública.
create or replace function public.stock_list(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.papel(p_user_id, p_session_id, 'logistica', 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
                   'premio_id', w.id, 'nome', w.nome, 'modelo', w.modelo, 'faixa_pontos', w.faixa_pontos,
                   'descricao', w.descricao, 'imagem_path', w.imagem_path,
                   'estoque_total', w.estoque_total, 'reservado', w.reservado, 'entregue', w.entregue,
                   'disponivel', w.disponivel,
                   'pct_restante', case when w.estoque_total = 0 then 0 else round(w.disponivel * 100.0 / w.estoque_total, 1) end,
                   'estado', w.estado, 'ativo', w.ativo, 'valor_mercado', w.valor_mercado,
                   'teve_resgate', exists (select 1 from public.redemptions d where d.reward_product_id = w.id))
                   order by w.faixa_pontos, w.ordem, w.id), '[]'::jsonb)
            from (select * from public.reward_products r order by r.faixa_pontos, r.ordem, r.id limit 500) w);
end
$$;

-- Faixas do participante (cartela e `premios listar` logado), como na brindes_por_faixa, com a descrição e a foto.
create or replace function private.faixas_do_participante(p_user uuid, p_acumulado integer)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', w.id, 'nome', w.nome, 'modelo', w.modelo, 'faixa_pontos', w.faixa_pontos,
           'descricao', w.descricao, 'imagem_path', w.imagem_path,
           'atingida', w.faixa_pontos <= p_acumulado,
           'brinde', (select jsonb_build_object('protocolo', d.protocolo, 'status', d.status,
                                                'prazo_postagem_ate', d.prazo_postagem_ate)
                        from public.redemptions d
                       where d.user_id = p_user and d.reward_product_id = w.id and d.origem = 'faixa'
                       order by d.id desc
                       limit 1))
           order by w.faixa_pontos, w.ordem, w.id), '[]'::jsonb)
    from (select r.id, r.nome, r.modelo, r.faixa_pontos, r.ordem, r.descricao, r.imagem_path
            from public.reward_products r
           where r.ativo
              or exists (select 1 from public.redemptions d
                          where d.user_id = p_user and d.reward_product_id = r.id and d.origem = 'faixa')
           order by r.faixa_pontos, r.ordem, r.id
           limit 50) w;
$$;

-- `historico resgates`, como na brindes_por_faixa, com a foto do brinde.
create or replace function public.historico_resgates(p_user_id uuid, p_session_id uuid, p_antes_em timestamptz,
                                                     p_antes_id bigint, p_limite integer)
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
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if (p_antes_em is null) <> (p_antes_id is null) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id,
           'protocolo', x.protocolo,
           'origem', x.origem,
           'premio', jsonb_build_object('nome', w.nome, 'modelo', w.modelo, 'imagem_path', w.imagem_path),
           'faixa_pontos', x.pontos,
           'em', x.created_at,
           'status', x.status,
           'eventos', (select coalesce(jsonb_agg(jsonb_build_object('status', ev.status, 'em', ev.at) order by ev.id),
                                       '[]'::jsonb)
                         from public.redemption_events ev where ev.redemption_id = x.id),
           'rastreio', x.rastreio,
           'cancelado', x.status = 'cancelado',
           'prazo_postagem_ate', x.prazo_postagem_ate)
           order by x.created_at desc, x.id desc), '[]'::jsonb),
         count(*)
    into v_itens, v_total
    from (select d.id, d.protocolo, d.origem, d.reward_product_id, d.pontos, d.created_at, d.status, d.rastreio,
                 d.prazo_postagem_ate
            from public.redemptions d
           where d.user_id = p_user_id
             and (p_antes_em is null or (d.created_at, d.id) < (p_antes_em, p_antes_id))
           order by d.created_at desc, d.id desc
           limit v_limite) x
    join public.reward_products w on w.id = x.reward_product_id;

  return jsonb_build_object(
    'itens', v_itens,
    'proximo', case when v_total = v_limite
                    then jsonb_build_object('em', v_itens -> (v_total - 1) -> 'em',
                                            'id', v_itens -> (v_total - 1) -> 'id') end);
end
$$;

-- =====================================================================================================================
-- 8. `admin eu`: o administrador ganha a tela `atendimento` (canal de atendimento)
-- =====================================================================================================================
create or replace function public.staff_me(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_r       public.admin_roles;
  v_s       record;
  v_valido  boolean;
  v_adm     boolean;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into v_r from public.admin_roles r where r.user_id = p_user_id;
  if not found or v_r.revogado_em is not null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select s.aal::text as aal, s.created_at into v_s from auth.sessions s where s.id = p_session_id;
  v_valido := private.papel(p_user_id, p_session_id, v_r.papel);
  v_adm := v_r.adm and v_r.papel = 'auditor';
  return jsonb_build_object(
    'nome', v_r.nome,
    'papel', v_r.papel,
    'adm', v_adm,
    'ativado_em', v_r.ativado_em,
    'papel_valido', v_valido,
    'mfa', jsonb_build_object(
      'aal', v_s.aal,
      'fatores', (select count(*) from auth.mfa_factors f
                   where f.user_id = p_user_id and f.factor_type = 'totp' and f.status = 'verified'),
      'totp_em', (select max(c.created_at) from auth.mfa_amr_claims c
                   where c.session_id = p_session_id and c.authentication_method = 'totp')),
    'sessao', jsonb_build_object('criada_em', v_s.created_at, 'expira_em', v_s.created_at + interval '8 hours'),
    'telas', to_jsonb(case when not v_valido then array[]::text[]
                           when v_adm then private.telas_do_papel(v_r.papel) || array['impedidos', 'atendimento']
                           else private.telas_do_papel(v_r.papel) end));
end
$$;

-- =====================================================================================================================
-- 9. Quem executa
-- =====================================================================================================================
revoke execute on function
  private.descricao_do_premio_valida(text),
  private.canal_de_atendimento_valido(text)
  from public, anon, authenticated, service_role;

revoke execute on function
  public.issue_reward_upload(uuid, uuid, bigint),
  public.claim_reward_upload(uuid, uuid, uuid),
  public.set_reward_image(uuid, uuid, uuid, integer, integer, integer, text),
  public.reject_reward_upload(uuid, uuid, uuid, text),
  public.remove_reward_image(uuid, uuid, bigint),
  public.update_reward(uuid, uuid, bigint, text, integer, text, numeric, integer, text),
  public.set_support_url(uuid, uuid, text)
  from public, anon, authenticated;

grant execute on function
  public.issue_reward_upload(uuid, uuid, bigint),
  public.claim_reward_upload(uuid, uuid, uuid),
  public.set_reward_image(uuid, uuid, uuid, integer, integer, integer, text),
  public.reject_reward_upload(uuid, uuid, uuid, text),
  public.remove_reward_image(uuid, uuid, bigint),
  public.update_reward(uuid, uuid, bigint, text, integer, text, numeric, integer, text),
  public.set_support_url(uuid, uuid, text)
  to service_role;
