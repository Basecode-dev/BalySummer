-- auditoria_resgates (10/11/2026, pedido do responsável): o pedido de resgate confirmado pelo participante passa por um
-- auditor antes da logística. Decisões do responsável: (1) o auditor confere numa tela nova (`conferencia`) e
-- **confirma** (vai para a fila da logística: `solicitado` → `aprovado`), **devolve** com um texto para o participante
-- corrigir (o brinde volta a `disponivel`, sem endereço, celular nem prazo; ao confirmar de novo, os 30 dias recomeçam)
-- ou **cancela** com motivo (definitivo); (2) a logística só vê o que o auditor aprovou (o "Conferir" sai dela); (3) a
-- regra de conflito de interesse da moderação vale aqui (conta própria ou ligada: recusa e alerta à gestão).
-- O texto da devolução vai só para o participante (aviso no site e o cartão do brinde); nunca para a auditoria.

-- =====================================================================================================================
-- 1. O texto da devolução
-- =====================================================================================================================
alter table public.redemptions
  add column correcao_pedida text check (correcao_pedida is null or char_length(correcao_pedida) between 10 and 500),
  add column correcao_pedida_em timestamptz;
comment on column public.redemptions.correcao_pedida is
  'Devolução pelo auditor (auditoria_resgates): o que o participante precisa corrigir. Mostrado só enquanto `disponivel`.';

-- =====================================================================================================================
-- 2. A tela nova do auditor e a chave da auditoria
-- =====================================================================================================================
create or replace function private.telas_do_papel(p_papel text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_papel
    when 'auditor'   then array['moderacao', 'conferencia', 'estoque', 'catalogo']
    when 'logistica' then array['resgates', 'estoque']
    when 'gestao'    then array['dashboard', 'resgates', 'estoque', 'catalogo', 'auditoria', 'usuarios', 'lgpd']
    when 'leitura'   then array['dashboard', 'auditoria']
    else array[]::text[]
  end;
$$;

create or replace function private.audit_chaves(p_acao text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_acao
    when 'cupom_recebido'             then array['pontos', 'score', 'pagina_obrigatoria', 'reenvio_de']
    when 'cupom_aprovado'             then array['pontos', 'creditados', 'brindes', 'risco', 'pagina', 'corrigido']
    when 'cupom_reprovado'            then array['motivo', 'risco', 'pagina', 'sinaliza_conta']
    when 'cupom_liberado'             then array['pagina', 'adiado']
    when 'conflito_interesse_barrado' then array['etapa', 'ligacao']
    when 'teto_decisoes_atingido'     then array['decisoes', 'teto']
    when 'configuracao_alterada'      then array['antes', 'depois']
    when 'convite_criado'             then array['papel', 'reconvite']
    when 'papel_alterado'             then array['antes', 'depois']
    when 'totp_falhas'                then array['falhas']
    when 'pontos_do_produto_alterados' then array['antes', 'depois']
    when 'pontos_produto_alterados'   then array['antes', 'depois']
    when 'produto_ativado'            then array['ativo']
    when 'produto_desativado'         then array['ativo']
    when 'produto_renomeado'          then array['antes', 'depois']
    when 'estoque_reposto'            then array['quantidade', 'total']
    when 'estoque_ajustado'           then array['antes', 'depois', 'motivo']
    when 'estoque_baixo'              then array['disponivel', 'total']
    when 'estoque_insuficiente'       then array['disponivel', 'total']
    when 'premio_criado'              then array['faixa_pontos', 'estoque_total']
    when 'premio_editado'             then array['antes', 'depois']
    when 'premio_ativado'             then array['ativo']
    when 'premio_desativado'          then array['ativo']
    when 'premio_apagado'             then array['nome', 'modelo']
    when 'faixa_retroativa'           then array['concedidos', 'restantes']
    when 'brinde_concedido'           then array['faixa_pontos', 'status']
    when 'resgate_confirmado'         then array['faixa_pontos', 'endereco', 'salvo_no_perfil']
    when 'endereco_definido'          then array['brindes_liberados', 'brindes_atualizados']
    when 'resgate_criado'             then array['produto', 'pontos']
    when 'resgate_conferido'          then array['de', 'para']
    when 'resgate_devolvido'          then array['de', 'para']
    when 'resgate_avancado'           then array['de', 'para']
    when 'resgate_cancelado'          then array['de', 'pontos']
    when 'conta_sinalizada'           then array['origem', 'cupons_marcados']
    when 'impedido_adicionado'        then array['ja_cadastrado']
    when 'lgpd_pedido_criado'         then array['tipo']
    when 'termos_aceitos'             then array['regulamento', 'privacidade']
    else array[]::text[]
  end;
$$;

-- Conflito de interesse no resgate (como `private.barrar_conflito` da moderação): conta própria ou ligada a um salto.
create function private.barrar_conflito_resgate(p_staff uuid, p_id bigint, p_user uuid, p_etapa text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_ligacao text := private.conta_ligada(p_staff, p_user);
begin
  if v_ligacao is null then
    return null;
  end if;
  perform private.alertar_gestao(p_staff, 'conflito_interesse_barrado', 'redemptions', p_id::text,
                                 jsonb_build_object('etapa', p_etapa, 'ligacao', v_ligacao));
  return jsonb_build_object('ok', false, 'motivo', 'conflict_of_interest');
end
$$;

-- =====================================================================================================================
-- 3. A fila do auditor: os pedidos confirmados que esperam a conferência
-- =====================================================================================================================
-- Do mais antigo para o mais novo (o prazo de 30 dias corre desde a confirmação). Nome completo só para o serviço,
-- que abrevia; sem endereço nem celular.
create function public.redemptions_for_review(p_user_id uuid, p_session_id uuid, p_cursor bigint, p_limite integer)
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
  if not private.papel(p_user_id, p_session_id, 'auditor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'protocolo', x.protocolo, 'participante', x.nome, 'situacao', x.situacao,
           'premio', jsonb_build_object('nome', x.premio, 'modelo', x.modelo), 'pontos', x.pontos,
           'confirmado_em', x.confirmado_em, 'prazo_postagem_ate', x.prazo_postagem_ate,
           'atrasado', private.postagem_atrasada('solicitado', x.prazo_postagem_ate),
           'abertos_da_pessoa', private.brindes_abertos(x.user_id))
           order by x.id), '[]'::jsonb),
         count(*)
    into v_itens, v_total
    from (select d.id, d.user_id, d.protocolo, d.pontos, d.confirmado_em, d.prazo_postagem_ate, p.nome,
                 p.status as situacao, w.nome as premio, w.modelo
            from public.redemptions d
            join public.profiles p on p.id = d.user_id
            join public.reward_products w on w.id = d.reward_product_id
           where d.status = 'solicitado' and private.na_logistica(d.origem, d.confirmado_em)
             and (p_cursor is null or d.id > p_cursor)
           order by d.id
           limit v_limite) x;
  return jsonb_build_object(
    'itens', v_itens,
    'proximo', case when v_total = v_limite then (v_itens -> (v_total - 1) ->> 'id')::bigint end);
end
$$;

-- O pedido para a conferência: o que o participante informou (endereço e celular cifrados, para o serviço decifrar; o
-- e-mail, para falar com ele), a faixa e os pontos, a situação da conta e os outros brindes. Só `solicitado`; conta
-- própria ou ligada recusa; cada leitura vai para a auditoria e conta no mesmo teto de endereços da logística.
create function public.redemption_review_detail(p_user_id uuid, p_session_id uuid, p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_red  public.redemptions;
  v_conf jsonb;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_red from public.redemptions d where d.id = p_id and private.na_logistica(d.origem, d.confirmado_em);
  if not found then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  if v_red.status <> 'solicitado' then
    raise exception 'not_in_review';
  end if;
  v_conf := private.barrar_conflito_resgate(p_user_id, p_id, v_red.user_id, 'conferencia');
  if v_conf is not null then
    return v_conf;
  end if;
  if not private.contar('endereco:' || p_user_id::text, (private.setting('logistica_enderecos_hora') #>> '{}')::integer,
                        interval '1 hour') then
    return jsonb_build_object('ok', false, 'motivo', 'address_cap', 'aguarde_s', private.aguarde_janela(interval '1 hour'));
  end if;
  perform private.audit(p_user_id, 'endereco_visto', 'redemptions', p_id::text, '{}'::jsonb);

  return (
    select jsonb_build_object(
      'ok', true,
      'id', v_red.id, 'protocolo', v_red.protocolo, 'status', v_red.status, 'pontos', v_red.pontos,
      'confirmado_em', v_red.confirmado_em, 'prazo_postagem_ate', v_red.prazo_postagem_ate,
      'atrasado', private.postagem_atrasada(v_red.status, v_red.prazo_postagem_ate),
      'premio', (select jsonb_build_object('nome', w.nome, 'modelo', w.modelo)
                   from public.reward_products w where w.id = v_red.reward_product_id),
      'participante', jsonb_build_object(
        'id', p.id, 'nome', p.nome, 'cpf_enc', p.cpf_enc, 'situacao', p.status,
        'email', (select u.email from auth.users u where u.id = p.id),
        'conta_dias', (now()::date - p.created_at::date),
        'acumulado', private.acumulado_do_participante(p.id),
        'cupons_aprovados', (select count(*) from public.receipts q where q.user_id = p.id and q.status = 'aprovado')),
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
                            and private.na_logistica(o.origem, o.confirmado_em)))
      from public.profiles p where p.id = v_red.user_id);
end
$$;

-- =====================================================================================================================
-- 4. As três decisões do auditor
-- =====================================================================================================================
-- Confirmar: `solicitado` → `aprovado`, entra na fila da logística (a mesma função, que era da logística).
create or replace function public.release_redemption(p_user_id uuid, p_session_id uuid, p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_red  public.redemptions;
  v_dono uuid;
  v_conf jsonb;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select d.user_id into v_dono from public.redemptions d where d.id = p_id;
  if v_dono is null then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  v_conf := private.barrar_conflito_resgate(p_user_id, p_id, v_dono, 'confirmar');
  if v_conf is not null then
    return v_conf;
  end if;
  perform private.dono_liberado(v_dono);
  select * into v_red from public.redemptions d where d.id = p_id for update;
  if v_red.status <> 'solicitado' then
    raise exception 'not_in_review';
  end if;

  update public.redemptions d set status = 'aprovado', updated_at = now() where d.id = p_id;
  insert into public.redemption_events (redemption_id, user_id, status, por) values (p_id, v_dono, 'aprovado', p_user_id);
  perform private.audit(p_user_id, 'resgate_conferido', 'redemptions', p_id::text,
                        jsonb_build_object('de', 'solicitado', 'para', 'aprovado'));
  perform private.notify(v_dono, 'resgate_aprovado', 'Seu resgate foi aprovado', v_red.protocolo);
  return jsonb_build_object('ok', true, 'id', p_id, 'status', 'aprovado');
end
$$;

-- Devolver: `solicitado` → `disponivel`, com o texto para o participante corrigir. Sai o que ele informou (endereço,
-- celular, confirmação e prazo: a regra do `disponivel`); ao confirmar de novo, os 30 dias recomeçam. O texto vai só
-- para o participante (aviso no site e o cartão do brinde), nunca para a auditoria.
create function public.return_redemption(p_user_id uuid, p_session_id uuid, p_id bigint, p_texto text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_texto text := regexp_replace(btrim(coalesce(p_texto, '')), '\s+', ' ', 'g');
  v_red   public.redemptions;
  v_dono  uuid;
  v_conf  jsonb;
  v_w     public.reward_products;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if char_length(v_texto) not between 10 and 400 or v_texto ~ '[[:cntrl:]]' then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  select d.user_id into v_dono from public.redemptions d where d.id = p_id;
  if v_dono is null then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  v_conf := private.barrar_conflito_resgate(p_user_id, p_id, v_dono, 'devolver');
  if v_conf is not null then
    return v_conf;
  end if;
  select * into v_red from public.redemptions d where d.id = p_id for update;
  if v_red.status <> 'solicitado' or v_red.origem <> 'faixa' then
    raise exception 'not_in_review';
  end if;

  update public.redemptions d
     set status = 'disponivel', endereco_enc = null, endereco_hash = null, telefone_enc = null, confirmado_em = null,
         prazo_postagem_ate = null, correcao_pedida = v_texto, correcao_pedida_em = now(), updated_at = now()
   where d.id = p_id;
  insert into public.redemption_events (redemption_id, user_id, status, por) values (p_id, v_dono, 'disponivel', p_user_id);
  perform private.audit(p_user_id, 'resgate_devolvido', 'redemptions', p_id::text,
                        jsonb_build_object('de', 'solicitado', 'para', 'disponivel'));
  select * into v_w from public.reward_products w where w.id = v_red.reward_product_id;
  perform private.notify(v_dono, 'resgate_status', 'Corrija o resgate do seu brinde',
                         left(v_w.nome || ' · ' || v_texto || ' Depois, confirme a entrega de novo.', 500));
  return jsonb_build_object('ok', true, 'id', p_id, 'status', 'disponivel');
end
$$;

-- Cancelar: o auditor cancela o pedido em conferência (`solicitado`); a logística, o que está com ela (o brinde ainda
-- não confirmado, o aprovado e o separado). Definitivo, com motivo e alerta à gestão, como antes.
create or replace function public.cancel_redemption(p_user_id uuid, p_session_id uuid, p_id bigint, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_motivo     text := btrim(p_motivo);
  v_red        public.redemptions;
  v_dono       uuid;
  v_conf       jsonb;
  v_auditor    boolean := private.papel(p_user_id, p_session_id, 'auditor');
  v_devolvidos integer := 0;
begin
  if not v_auditor and not private.papel(p_user_id, p_session_id, 'logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_motivo is null or char_length(v_motivo) not between 10 and 200 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  select d.user_id into v_dono from public.redemptions d where d.id = p_id;
  if v_dono is null then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  if v_auditor then
    v_conf := private.barrar_conflito_resgate(p_user_id, p_id, v_dono, 'cancelar');
    if v_conf is not null then
      return v_conf;
    end if;
  end if;
  -- Travas: resgate → produto de resgate → saldo (gatilho do livro-razão, só no resgate antigo).
  select * into v_red from public.redemptions d where d.id = p_id for update;
  if (v_auditor and v_red.status <> 'solicitado')
     or (not v_auditor and v_red.status not in ('disponivel', 'aprovado', 'separado')) then
    raise exception 'redemption_not_cancellable';
  end if;
  perform 1 from public.reward_products w where w.id = v_red.reward_product_id for update;

  update public.redemptions d set status = 'cancelado', cancelado_motivo = v_motivo, updated_at = now() where d.id = p_id;
  update public.reward_products w set reservado = w.reservado - 1 where w.id = v_red.reward_product_id;
  if v_red.origem = 'pedido' then
    insert into public.points_ledger (user_id, tipo, valor, redemption_id, created_by)
    values (v_red.user_id, 'devolucao_resgate', v_red.pontos, p_id, p_user_id);
    v_devolvidos := v_red.pontos;
  end if;
  insert into public.redemption_events (redemption_id, user_id, status, por) values (p_id, v_red.user_id, 'cancelado', p_user_id);
  perform private.alertar_gestao(p_user_id, 'resgate_cancelado', 'redemptions', p_id::text,
                                 jsonb_build_object('de', v_red.status, 'pontos', v_devolvidos));
  if v_red.origem = 'pedido' then
    perform private.notify(v_red.user_id, 'resgate_cancelado', 'Seu resgate foi cancelado',
                           v_red.protocolo || ' · seus ' || v_red.pontos || ' pontos foram devolvidos.');
  else
    perform private.notify(v_red.user_id, 'resgate_cancelado', 'Seu brinde foi cancelado',
                           v_red.protocolo || ' · fale com o atendimento da campanha para saber o motivo.');
  end if;
  return jsonb_build_object('ok', true, 'id', p_id, 'status', 'cancelado', 'pontos_devolvidos', v_devolvidos);
end
$$;

-- =====================================================================================================================
-- 5. A logística só vê o que o auditor aprovou
-- =====================================================================================================================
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
  v_asc    boolean := coalesce(p_status in ('aprovado', 'separado', 'enviado'), false);
  v_id     bigint;
  v_itens  jsonb;
  v_total  integer;
begin
  if not private.papel(p_user_id, p_session_id, 'logistica', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if (p_status is not null and p_status not in ('aprovado', 'separado', 'enviado', 'entregue', 'cancelado'))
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
           where private.na_logistica(d.origem, d.confirmado_em) and d.status <> 'solicitado'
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
  select * into v_red from public.redemptions d
   where d.id = p_id and private.na_logistica(d.origem, d.confirmado_em) and d.status <> 'solicitado';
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

-- =====================================================================================================================
-- 6. O participante vê o que corrigir, no cartão do brinde devolvido
-- =====================================================================================================================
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
           'brinde', (select jsonb_build_object('id', d.id, 'protocolo', d.protocolo, 'status', d.status,
                                                'confirmado_em', d.confirmado_em,
                                                'prazo_postagem_ate', d.prazo_postagem_ate,
                                                'correcao', case when d.status = 'disponivel' then d.correcao_pedida end)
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

-- =====================================================================================================================
-- 7. Quem executa
-- =====================================================================================================================
revoke execute on function
  public.redemptions_for_review(uuid, uuid, bigint, integer),
  public.redemption_review_detail(uuid, uuid, bigint),
  public.return_redemption(uuid, uuid, bigint, text)
  from public, anon, authenticated;
grant execute on function
  public.redemptions_for_review(uuid, uuid, bigint, integer),
  public.redemption_review_detail(uuid, uuid, bigint),
  public.return_redemption(uuid, uuid, bigint, text)
  to service_role;
