-- resgate_celular (10/11/2026, pedido da logística, decisões do responsável): (1) o celular passa a ser obrigatório na
-- confirmação do resgate e vira o celular do perfil (como o endereço, decisão de 05/11); (2) o pedido guarda a cifra do
-- celular para a logística (`redemptions.telefone_enc`, fora do GRANT do participante); (3) a lista da logística traz
-- quantos brindes abertos a mesma pessoa tem (para juntar num envio só) e a confirmação (para a barra do prazo); (4) o
-- detalhe traz o celular cifrado e os outros brindes da mesma pessoa. O ponto de referência não muda o banco: vai
-- dentro da cifra do endereço (o serviço monta e decifra).
-- O celular chega cifrado pelo serviço com a AAD do perfil (`profiles.telefone_enc:<user_id>`), a mesma cifra no
-- perfil e no pedido, e a UF sai do DDD (como no cadastro). A assinatura antiga de `confirm_redemption` (sem celular)
-- sai com DROP: o site novo entra no ar antes do `aplicar` de qualquer jeito (deploy no merge), então mantê-la não
-- encurta a janela, e deixaria o servidor confirmar sem celular.

-- =====================================================================================================================
-- 1. O celular do pedido
-- =====================================================================================================================
alter table public.redemptions
  add column telefone_enc text
  check (telefone_enc is null
         or (telefone_enc ~ '^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'
             and char_length(telefone_enc) <= 512));
comment on column public.redemptions.telefone_enc is
  'Celular informado na confirmação (cifra com a AAD do perfil); só a logística lê, pela função. Fora do GRANT.';

-- =====================================================================================================================
-- 2. A confirmação com o celular obrigatório
-- =====================================================================================================================
drop function public.confirm_redemption(uuid, uuid, bigint, text, text, boolean);

create function public.confirm_redemption(p_user_id uuid, p_session_id uuid, p_id bigint, p_endereco_enc text,
                                          p_endereco_hash text, p_salvar_no_perfil boolean, p_telefone_enc text,
                                          p_uf text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_perfil public.profiles;
  v_red    public.redemptions;
  v_w      public.reward_products;
  v_enc    text;
  v_hash   text;
  v_agora  timestamptz := now();
  v_dias   integer := (private.setting('prazo_postagem_dias') #>> '{}')::integer;
  v_prazo  timestamptz;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_id is null or p_salvar_no_perfil is null or (p_endereco_enc is null) <> (p_endereco_hash is null)
     or (p_salvar_no_perfil and p_endereco_enc is null) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if p_endereco_enc is not null
     and (p_endereco_enc !~ '^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'
          or char_length(p_endereco_enc) > 2048 or p_endereco_hash !~ '^[0-9a-f]{64}$') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  -- O celular é obrigatório (decisão de 10/11): cifra no formato do `cripto/` e a UF do DDD.
  if p_telefone_enc is null or p_uf is null
     or p_telefone_enc !~ '^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'
     or char_length(p_telefone_enc) > 512 or p_uf !~ '^[A-Z]{2}$' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  -- Travas (BD-04): perfil → resgate.
  select * into v_perfil from public.profiles p where p.id = p_user_id and p.anonimizado_em is null for update;
  if not found then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  if v_perfil.status = 'bloqueado' or private.conta_impedida(p_user_id) then
    raise exception 'account_blocked' using errcode = '42501';
  end if;
  if v_perfil.status = 'sinalizado' then
    raise exception 'account_flagged' using errcode = '42501';
  end if;
  if (private.setting('modo_instabilidade') #>> '{}')::boolean then
    raise exception 'service_paused';
  end if;
  select * into v_red from public.redemptions d where d.id = p_id and d.user_id = p_user_id for update;
  if not found or v_red.origem <> 'faixa' then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  if v_red.status = 'cancelado' then
    raise exception 'redemption_not_available';
  end if;
  if v_red.status <> 'disponivel' then
    raise exception 'redemption_already_confirmed';
  end if;

  v_enc := coalesce(p_endereco_enc, v_perfil.endereco_enc);
  v_hash := coalesce(p_endereco_hash, v_perfil.endereco_hash);
  if v_enc is null or v_hash is null then
    raise exception 'address_required' using errcode = '22023';
  end if;
  if p_salvar_no_perfil then
    update public.profiles p set endereco_enc = p_endereco_enc, endereco_hash = p_endereco_hash, endereco_em = v_agora
     where p.id = p_user_id;
  end if;
  -- O celular informado vira o do perfil (decisão de 10/11), com a UF do DDD, como no cadastro.
  update public.profiles p set telefone_enc = p_telefone_enc, uf = p_uf where p.id = p_user_id;

  v_prazo := v_agora + make_interval(days => v_dias);
  update public.redemptions d
     set status = 'solicitado', endereco_enc = v_enc, endereco_hash = v_hash, telefone_enc = p_telefone_enc,
         confirmado_em = v_agora, prazo_postagem_ate = v_prazo, updated_at = v_agora
   where d.id = p_id;
  insert into public.redemption_events (redemption_id, user_id, status, por) values (p_id, p_user_id, 'solicitado', p_user_id);

  select * into v_w from public.reward_products w where w.id = v_red.reward_product_id;
  perform private.notify(p_user_id, 'resgate_status', 'Resgate confirmado',
                         v_w.nome || ' · protocolo ' || v_red.protocolo || ' · postagem em até ' || v_dias || ' dias.');
  perform private.audit(p_user_id, 'resgate_confirmado', 'redemptions', p_id::text,
                        jsonb_build_object('faixa_pontos', v_red.pontos,
                                           'endereco', case when p_endereco_enc is null then 'perfil' else 'informado' end,
                                           'salvo_no_perfil', p_salvar_no_perfil));
  perform private.enfileirar_resgate_confirmado(p_user_id, jsonb_build_object(
    'protocolo', v_red.protocolo, 'nome', v_w.nome, 'modelo', v_w.modelo, 'faixa_pontos', v_red.pontos,
    'prazo_postagem_ate', v_prazo));

  return jsonb_build_object('ok', true, 'id', p_id, 'protocolo', v_red.protocolo, 'status', 'solicitado',
                            'confirmado_em', v_agora, 'prazo_postagem_ate', v_prazo,
                            'endereco_salvo', p_salvar_no_perfil);
end
$$;

revoke execute on function public.confirm_redemption(uuid, uuid, bigint, text, text, boolean, text, text)
  from public, anon, authenticated;
grant execute on function public.confirm_redemption(uuid, uuid, bigint, text, text, boolean, text, text) to service_role;

-- =====================================================================================================================
-- 3. Lista da logística: brindes abertos da mesma pessoa e a confirmação
-- =====================================================================================================================
-- Brindes "abertos" de uma pessoa: os que ainda dependem da logística (como em `private.postagem_atrasada`).
create function private.brindes_abertos(p_user uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::integer from public.redemptions o
   where o.user_id = p_user and o.status in ('solicitado', 'aprovado', 'separado')
     and private.na_logistica(o.origem, o.confirmado_em);
$$;

create or replace function public.redemptions_for_logistics(p_user_id uuid, p_session_id uuid, p_status text,
                                                            p_protocolo text, p_cursor bigint, p_limite integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 20), 1), 200);
  v_asc    boolean := coalesce(p_status in ('solicitado', 'aprovado', 'separado', 'enviado'), false);
  v_id     bigint;
  v_itens  jsonb;
  v_total  integer;
begin
  if not private.papel(p_user_id, p_session_id, 'logistica', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if (p_status is not null and p_status not in ('solicitado', 'aprovado', 'separado', 'enviado', 'entregue', 'cancelado'))
     or (p_protocolo is not null and p_protocolo !~ '^BALY-2026-[0-9]{6,12}$') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  v_id := case when p_protocolo is null then null else substr(p_protocolo, 11)::bigint end;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'protocolo', x.protocolo, 'participante', x.nome, 'premio', jsonb_build_object('modelo', x.modelo),
           'em', x.created_at, 'status', x.status, 'rastreio', x.rastreio, 'origem', x.origem,
           'confirmado_em', x.confirmado_em, 'prazo_postagem_ate', x.prazo_postagem_ate,
           'atrasado', private.postagem_atrasada(x.status, x.prazo_postagem_ate),
           'abertos_da_pessoa', private.brindes_abertos(x.user_id))
           order by case when v_asc then x.id end, x.id desc), '[]'::jsonb),
         count(*)
    into v_itens, v_total
    from (select d.id, d.user_id, d.protocolo, d.created_at, d.status, d.rastreio, d.origem, d.confirmado_em,
                 d.prazo_postagem_ate, p.nome, w.modelo
            from public.redemptions d
            join public.profiles p on p.id = d.user_id
            join public.reward_products w on w.id = d.reward_product_id
           where private.na_logistica(d.origem, d.confirmado_em)
             and (p_status is null or d.status = p_status)
             and (v_id is null or d.id = v_id)
             and (p_cursor is null or (v_asc and d.id > p_cursor) or (not v_asc and d.id < p_cursor))
           order by case when v_asc then d.id end, d.id desc
           limit v_limite) x;
  return jsonb_build_object(
    'itens', v_itens,
    'proximo', case when v_total = v_limite then (v_itens -> (v_total - 1) ->> 'id')::bigint end);
end
$$;

-- =====================================================================================================================
-- 4. Detalhe da logística: o celular cifrado e os outros brindes da mesma pessoa
-- =====================================================================================================================
-- O celular é o do pedido; no pedido de antes desta migração (sem celular), o do perfil (a mesma AAD).
create or replace function public.redemption_detail_logistics(p_user_id uuid, p_session_id uuid, p_id bigint,
                                                              p_antes_de bigint, p_limite integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 20), 1), 200);
  v_red    public.redemptions;
  v_cupons jsonb;
  v_total  integer;
  v_ultimo bigint;
begin
  if not private.papel(p_user_id, p_session_id, 'logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_red from public.redemptions d where d.id = p_id and private.na_logistica(d.origem, d.confirmado_em);
  if not found then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  if not private.contar('endereco:' || p_user_id::text, (private.setting('logistica_enderecos_hora') #>> '{}')::integer,
                        interval '1 hour') then
    return jsonb_build_object('ok', false, 'motivo', 'address_cap', 'aguarde_s', private.aguarde_janela(interval '1 hour'));
  end if;
  perform private.audit(p_user_id, 'endereco_visto', 'redemptions', p_id::text, '{}'::jsonb);

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'protocolo', 'C-' || x.id,
           'emissao', substr(x.emitido_aamm, 3, 2) || '/20' || substr(x.emitido_aamm, 1, 2),
           'loja', jsonb_build_object('cnpj', x.cnpj, 'uf', x.uf, 'nome', private.nome_loja(x.cnpj) -> 'loja'),
           'pontos', x.pontos_aprovados, 'aprovado_em', x.reviewed_at)
           order by x.id desc), '[]'::jsonb),
         count(*), min(x.id)
    into v_cupons, v_total, v_ultimo
    from (select r.id, r.emitido_aamm, r.cnpj, r.uf, r.pontos_aprovados, r.reviewed_at
            from public.receipts r
           where r.user_id = v_red.user_id and r.status = 'aprovado'
             and (p_antes_de is null or r.id < p_antes_de)
           order by r.id desc
           limit v_limite) x;

  return (
    select jsonb_build_object(
      'ok', true,
      'id', v_red.id, 'protocolo', v_red.protocolo, 'status', v_red.status, 'pontos', v_red.pontos,
      'entrega', v_red.entrega, 'rastreio', v_red.rastreio, 'origem', v_red.origem,
      'confirmado_em', v_red.confirmado_em, 'prazo_postagem_ate', v_red.prazo_postagem_ate,
      'atrasado', private.postagem_atrasada(v_red.status, v_red.prazo_postagem_ate),
      'premio', (select jsonb_build_object('nome', w.nome, 'modelo', w.modelo)
                   from public.reward_products w where w.id = v_red.reward_product_id),
      'participante', jsonb_build_object('id', p.id, 'nome', p.nome),
      'endereco_enc', v_red.endereco_enc,
      'telefone_enc', coalesce(v_red.telefone_enc, p.telefone_enc),
      'enderecos_outras_contas', (select count(distinct o.user_id) from public.redemptions o
                                   where o.endereco_hash = v_red.endereco_hash and o.user_id <> v_red.user_id),
      'outros_brindes', (select coalesce(jsonb_agg(jsonb_build_object(
                                  'id', o.id, 'protocolo', o.protocolo, 'modelo', w.modelo, 'status', o.status,
                                  'prazo_postagem_ate', o.prazo_postagem_ate)
                                  order by o.prazo_postagem_ate nulls last, o.id), '[]'::jsonb)
                           from public.redemptions o
                           join public.reward_products w on w.id = o.reward_product_id
                          where o.user_id = v_red.user_id and o.id <> v_red.id
                            and o.status in ('solicitado', 'aprovado', 'separado', 'enviado')
                            and private.na_logistica(o.origem, o.confirmado_em)),
      'eventos', (select coalesce(jsonb_agg(jsonb_build_object('status', e.status, 'em', e.at, 'por', r.nome) order by e.id),
                                  '[]'::jsonb)
                    from public.redemption_events e left join public.admin_roles r on r.user_id = e.por
                   where e.redemption_id = v_red.id),
      'cupons_aprovados', jsonb_build_object('itens', v_cupons,
                                             'proximo_antes_de', case when v_total = v_limite then v_ultimo end))
      from public.profiles p where p.id = v_red.user_id);
end
$$;
