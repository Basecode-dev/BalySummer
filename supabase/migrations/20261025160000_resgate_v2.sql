-- Resgate na D34 (migração 4 do sprint, parte 1 de 2): resgate pelo servidor com o endereço cifrado, conferência pela
-- logística (solicitado → aprovado), avanço, cancelamento com motivo, leituras da logística e a sinalização da conta
-- pela gestão. Spec S-07; DECISOES-DIA-0 §4.2 (S8), §4.4 e §4.5; P-032 (resgate).
--
-- Toda função é `security definer`, `search_path = ''` e executável só por `service_role`; recebe (p_user_id ou
-- p_actor, p_session_id) e confere a sessão (`private.sessao_valida`) e, na equipe, o papel (`private.papel`). Ordem
-- fixa de travas (BD-04): perfil → resgate → produto de resgate → saldo. Conta sinalizada não resgata
-- (`account_flagged`; o serviço devolve ao participante o neutro `conta_restrita`) e trava a logística.

-- =====================================================================================================================
-- 1. Parâmetros (S-07; na semana, só por migração)
-- =====================================================================================================================
insert into public.settings (chave, valor, tipo, aceita_nulo, minimo, maximo, inteiro, descricao) values
  ('resgates_hora', '10', 'number', false, 1, 100, true,
   'Pedidos de resgate por participante por hora (a contagem fica gravada mesmo na recusa).'),
  ('logistica_enderecos_hora', '120', 'number', false, 1, 10000, true,
   'Endereços decifrados por pessoa da logística por hora (logistica ver).');

-- Lista da logística: por estado e id (keyset).
create index redemptions_status_id_idx on public.redemptions (status, id);

-- =====================================================================================================================
-- 2. Sinalização da conta pela gestão (U4): o motivo fica numa tabela própria, fora da auditoria (§4.5)
-- =====================================================================================================================
create table private.account_flags (
  id               bigint generated always as identity primary key,
  user_id          uuid not null references public.profiles (id) on delete cascade,
  -- Texto livre da gestão (a tela avisa: sem dado pessoal).
  motivo           text not null check (char_length(motivo) between 10 and 200),
  origem           text not null check (origem in ('cupom', 'resgate')),
  origem_id        bigint not null,
  por              uuid not null,
  em               timestamptz not null default now()
);
comment on table private.account_flags is 'Sinalização de conta pela gestão (S-07, U4), com o motivo. Só inserção.';
create index account_flags_user_idx on private.account_flags (user_id);
create trigger account_flags_no_update_delete
  before update or delete on private.account_flags
  for each row execute function private.forbid_change_except_cascade();
create trigger account_flags_no_truncate
  before truncate on private.account_flags
  for each statement execute function private.forbid_change();
alter table private.account_flags enable row level security;

-- `participante sinalizar` (só a gestão): pelo protocolo de um cupom (C-123) ou de um resgate (BALY-2026-000123).
-- Na mesma transação, os cupons do dono na fila ganham o sinal conta_sinalizada (private.sinalizar_conta). Já
-- sinalizada: idempotente. Nenhum aviso ao participante.
create function public.flag_participant(p_actor uuid, p_session_id uuid, p_protocolo text, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_motivo   text := btrim(p_motivo);
  v_origem   text;
  v_id       bigint;
  v_dono     uuid;
  v_situacao text;
  v_cupons   integer;
begin
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_motivo is null or char_length(v_motivo) not between 10 and 200 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  if p_protocolo ~ '^C-[0-9]{1,12}$' then
    v_origem := 'cupom';
    v_id := substr(p_protocolo, 3)::bigint;
    select r.user_id into v_dono from public.receipts r where r.id = v_id;
    if v_dono is null then
      raise exception 'receipt_not_found' using errcode = 'P0002';
    end if;
  elsif p_protocolo ~ '^BALY-2026-[0-9]{6,12}$' then
    v_origem := 'resgate';
    v_id := substr(p_protocolo, 11)::bigint;
    select d.user_id into v_dono from public.redemptions d where d.id = v_id;
    if v_dono is null then
      raise exception 'redemption_not_found' using errcode = 'P0002';
    end if;
  else
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  -- Ordem de travas: perfil.
  select p.status into v_situacao from public.profiles p where p.id = v_dono for update;
  if v_situacao <> 'ativo' then
    return jsonb_build_object('ok', true, 'situacao', v_situacao, 'novo', false);
  end if;
  insert into private.account_flags (user_id, motivo, origem, origem_id, por) values (v_dono, v_motivo, v_origem, v_id, p_actor);
  v_cupons := private.sinalizar_conta(v_dono);
  perform private.audit(p_actor, 'conta_sinalizada', case v_origem when 'cupom' then 'receipts' else 'redemptions' end,
                        v_id::text, jsonb_build_object('origem', v_origem, 'cupons_marcados', v_cupons));
  return jsonb_build_object('ok', true, 'situacao', 'sinalizado', 'novo', true);
end
$$;

-- =====================================================================================================================
-- 3. Estoque baixo (§4.4): alerta quando o disponível cruza o limite (uma vez por cruzamento)
-- =====================================================================================================================
create function private.alertar_estoque_baixo(p_actor uuid, p_reward bigint, p_disp_antes integer, p_total_antes integer,
                                              p_disp_depois integer, p_total_depois integer)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_pct numeric := (private.setting('estoque_baixo_pct') #>> '{}')::numeric;
begin
  if p_total_depois > 0
     and p_disp_depois * 100.0 < p_total_depois * v_pct
     and not (p_total_antes > 0 and p_disp_antes * 100.0 < p_total_antes * v_pct) then
    perform private.alertar_gestao(p_actor, 'estoque_baixo', 'reward_products', p_reward::text,
                                   jsonb_build_object('disponivel', p_disp_depois, 'total', p_total_depois));
  end if;
end
$$;

-- =====================================================================================================================
-- 4. Resgate (P4): endereço cifrado e HMAC feitos pelo servidor; só "Receber em casa"
-- =====================================================================================================================
drop function public.redeem(bigint, uuid, text, text, text);

-- Resposta comum (novo ou repetido): eventos da linha do tempo e saldo depois.
create function private.resgate_resposta(p_id bigint, p_repetido boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'ok', true, 'id', d.id, 'protocolo', d.protocolo, 'status', d.status, 'pontos', d.pontos, 'repetido', p_repetido,
    'eventos', (select coalesce(jsonb_agg(jsonb_build_object('status', e.status, 'em', e.at) order by e.id), '[]'::jsonb)
                  from public.redemption_events e where e.redemption_id = d.id),
    'saldo_apos', coalesce((select b.saldo from public.balances b where b.user_id = d.user_id), 0))
    from public.redemptions d where d.id = p_id;
$$;

create function public.redeem(p_user_id uuid, p_session_id uuid, p_reward_id bigint, p_idem uuid, p_endereco_enc text,
                              p_endereco_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_status   text;
  v_impedida boolean;
  v_dono     uuid;
  v_red      bigint;
  v_reward   public.reward_products;
  v_saldo    integer;
begin
  -- 1. Sessão, conta e pausa.
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_idem is null then
    raise exception 'idempotency_required' using errcode = '22023';
  end if;
  if p_endereco_enc is null or p_endereco_hash is null then
    raise exception 'address_required' using errcode = '22023';
  end if;
  if p_endereco_enc !~ '^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$' or char_length(p_endereco_enc) > 2048
     or p_endereco_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select p.status, private.conta_impedida(p.id) into v_status, v_impedida
    from public.profiles p where p.id = p_user_id and p.anonimizado_em is null;
  if v_status is null then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  -- Bloqueada ou impedida pelo regulamento: o mesmo código neutro.
  if v_status = 'bloqueado' or v_impedida then
    raise exception 'account_blocked' using errcode = '42501';
  end if;
  if v_status = 'sinalizado' then
    raise exception 'account_flagged' using errcode = '42501';
  end if;
  if (private.setting('modo_instabilidade') #>> '{}')::boolean then
    raise exception 'service_paused';
  end if;

  -- 2. Idempotência: o mesmo pedido devolve o resgate; a chave de outra pessoa não revela nada.
  select d.id, d.user_id into v_red, v_dono from public.redemptions d where d.idempotency_key = p_idem;
  if v_red is not null then
    if v_dono <> p_user_id then
      raise exception 'idempotency_conflict' using errcode = '42501';
    end if;
    return private.resgate_resposta(v_red, true);
  end if;

  -- 3. Limite por participante (devolvido, para a contagem ficar gravada).
  if not private.contar('resgate:' || p_user_id::text, (private.setting('resgates_hora') #>> '{}')::integer,
                        interval '1 hour') then
    return jsonb_build_object('ok', false, 'motivo', 'rate_limited', 'aguarde_s', private.aguarde_janela(interval '1 hour'));
  end if;

  -- 4. Pré-checagem SEM trava (AC-12): a rajada de quem não tem saldo ou de prêmio esgotado não entra na fila.
  select * into v_reward from public.reward_products w where w.id = p_reward_id and w.ativo;
  if not found then
    raise exception 'reward_not_found' using errcode = 'P0002';
  end if;
  if v_reward.disponivel < 1 then
    raise exception 'out_of_stock';
  end if;
  if coalesce((select b.saldo from public.balances b where b.user_id = p_user_id), 0) < v_reward.faixa_pontos then
    raise exception 'insufficient_points';
  end if;

  -- 5. Travas na ordem fixa: perfil (for share) → prêmio (for update) → saldo (for update); reconfere tudo.
  select p.status into v_status from public.profiles p where p.id = p_user_id for share;
  if v_status = 'sinalizado' then
    raise exception 'account_flagged' using errcode = '42501';
  end if;
  if v_status <> 'ativo' then
    raise exception 'account_blocked' using errcode = '42501';
  end if;
  select * into v_reward from public.reward_products w where w.id = p_reward_id and w.ativo for update;
  if not found then
    raise exception 'reward_not_found' using errcode = 'P0002';
  end if;
  if v_reward.disponivel < 1 then
    raise exception 'out_of_stock';
  end if;
  select b.saldo into v_saldo from public.balances b where b.user_id = p_user_id for update;
  if coalesce(v_saldo, 0) < v_reward.faixa_pontos then
    raise exception 'insufficient_points';
  end if;

  -- 6. Grava: resgate, débito, reserva do estoque, evento, auditoria, aviso e o alerta de estoque baixo.
  begin
    insert into public.redemptions (user_id, reward_product_id, pontos, entrega, endereco_enc, endereco_hash, idempotency_key)
    values (p_user_id, p_reward_id, v_reward.faixa_pontos, 'casa', p_endereco_enc, p_endereco_hash, p_idem)
    returning id into v_red;
  exception when unique_violation then
    -- Dois pedidos iguais chegaram juntos: o outro já gravou.
    select d.id, d.user_id into v_red, v_dono from public.redemptions d where d.idempotency_key = p_idem;
    if v_dono is distinct from p_user_id then
      raise exception 'idempotency_conflict' using errcode = '42501';
    end if;
    return private.resgate_resposta(v_red, true);
  end;

  insert into public.points_ledger (user_id, tipo, valor, redemption_id, created_by)
  values (p_user_id, 'debito_resgate', -v_reward.faixa_pontos, v_red, p_user_id);
  update public.reward_products w set reservado = w.reservado + 1 where w.id = p_reward_id;
  insert into public.redemption_events (redemption_id, user_id, status, por) values (v_red, p_user_id, 'solicitado', p_user_id);
  perform private.audit(p_user_id, 'resgate_criado', 'redemptions', v_red::text,
                        jsonb_build_object('produto', p_reward_id, 'pontos', v_reward.faixa_pontos));
  perform private.notify(p_user_id, 'resgate_solicitado', 'Resgate confirmado',
                         'Protocolo ' || 'BALY-2026-' || lpad(v_red::text, 6, '0') || '. Acompanhe a entrega pelo histórico.');
  perform private.alertar_estoque_baixo(p_user_id, p_reward_id, v_reward.disponivel, v_reward.estoque_total,
                                        v_reward.disponivel - 1, v_reward.estoque_total);
  return private.resgate_resposta(v_red, false);
end
$$;

-- =====================================================================================================================
-- 5. Logística (L1 a L5)
-- =====================================================================================================================
drop function public.advance_redemption(bigint, text);
drop function public.cancel_redemption(bigint, text);

-- Conta do dono para a logística: sinalizada ou bloqueada trava a conferência e o avanço (só resta cancelar).
create function private.dono_liberado(p_user uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
begin
  -- Ordem de travas: perfil (for share), antes do resgate.
  select p.status into v_status from public.profiles p where p.id = p_user for share;
  if v_status = 'sinalizado' then
    raise exception 'account_flagged' using errcode = '42501';
  end if;
  if v_status = 'bloqueado' then
    raise exception 'account_blocked' using errcode = '42501';
  end if;
end
$$;

-- `logistica conferir` (L3): a conferência é a passagem solicitado → aprovado, depois de ver os cupons aprovados.
create function public.release_redemption(p_user_id uuid, p_session_id uuid, p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_red public.redemptions;
  v_dono uuid;
begin
  if not private.papel(p_user_id, p_session_id, 'logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select d.user_id into v_dono from public.redemptions d where d.id = p_id;
  if v_dono is null then
    raise exception 'redemption_not_found' using errcode = 'P0002';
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

-- `logistica avancar` (L4): aprovado → separado → enviado (rastreio, entrega em casa) → entregue. Em solicitado,
-- passa antes pela conferência.
create function public.advance_redemption(p_user_id uuid, p_session_id uuid, p_id bigint, p_rastreio text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_red     public.redemptions;
  v_dono    uuid;
  v_novo    text;
  v_rastreio text := nullif(btrim(p_rastreio), '');
begin
  if not private.papel(p_user_id, p_session_id, 'logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_rastreio is not null and char_length(v_rastreio) not between 3 and 60 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select d.user_id into v_dono from public.redemptions d where d.id = p_id;
  if v_dono is null then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  -- Travas: perfil → resgate → produto de resgate (na entrega).
  perform private.dono_liberado(v_dono);
  select * into v_red from public.redemptions d where d.id = p_id for update;
  v_novo := case v_red.status when 'aprovado' then 'separado' when 'separado' then 'enviado' when 'enviado' then 'entregue' end;
  if v_red.status = 'solicitado' then
    raise exception 'not_released';
  end if;
  if v_novo is null then
    raise exception 'redemption_final';
  end if;
  if v_novo = 'enviado' and v_red.entrega = 'casa' and coalesce(v_rastreio, v_red.rastreio) is null then
    raise exception 'tracking_required' using errcode = '22023';
  end if;

  update public.redemptions d
     set status = v_novo, rastreio = coalesce(v_rastreio, d.rastreio), updated_at = now()
   where d.id = p_id;
  if v_novo = 'entregue' then
    update public.reward_products w set entregue = w.entregue + 1 where w.id = v_red.reward_product_id;
  end if;
  insert into public.redemption_events (redemption_id, user_id, status, por) values (p_id, v_dono, v_novo, p_user_id);
  perform private.audit(p_user_id, 'resgate_avancado', 'redemptions', p_id::text,
                        jsonb_build_object('de', v_red.status, 'para', v_novo));
  perform private.notify(v_dono, 'resgate_' || v_novo, 'Seu resgate foi ' || v_novo,
                         v_red.protocolo || coalesce(' · ' || coalesce(v_rastreio, v_red.rastreio), ''));
  return jsonb_build_object('ok', true, 'id', p_id, 'status', v_novo, 'rastreio', coalesce(v_rastreio, v_red.rastreio));
end
$$;

-- `logistica cancelar` (L5): de solicitado, aprovado ou separado, com motivo de 10 a 200 caracteres (guardado no
-- resgate, fora da auditoria). Devolve os pontos e o estoque; alerta à gestão. Funciona com a conta sinalizada.
create function public.cancel_redemption(p_user_id uuid, p_session_id uuid, p_id bigint, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_motivo text := btrim(p_motivo);
  v_red    public.redemptions;
begin
  if not private.papel(p_user_id, p_session_id, 'logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_motivo is null or char_length(v_motivo) not between 10 and 200 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  -- Travas: resgate → produto de resgate → saldo (gatilho do livro-razão).
  select * into v_red from public.redemptions d where d.id = p_id for update;
  if not found then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  if v_red.status not in ('solicitado', 'aprovado', 'separado') then
    raise exception 'redemption_not_cancellable';
  end if;
  perform 1 from public.reward_products w where w.id = v_red.reward_product_id for update;

  update public.redemptions d set status = 'cancelado', cancelado_motivo = v_motivo, updated_at = now() where d.id = p_id;
  update public.reward_products w set reservado = w.reservado - 1 where w.id = v_red.reward_product_id;
  insert into public.points_ledger (user_id, tipo, valor, redemption_id, created_by)
  values (v_red.user_id, 'devolucao_resgate', v_red.pontos, p_id, p_user_id);
  insert into public.redemption_events (redemption_id, user_id, status, por) values (p_id, v_red.user_id, 'cancelado', p_user_id);
  perform private.alertar_gestao(p_user_id, 'resgate_cancelado', 'redemptions', p_id::text,
                                 jsonb_build_object('de', v_red.status, 'pontos', v_red.pontos));
  perform private.notify(v_red.user_id, 'resgate_cancelado', 'Seu resgate foi cancelado',
                         v_red.protocolo || ' · seus ' || v_red.pontos || ' pontos foram devolvidos.');
  return jsonb_build_object('ok', true, 'id', p_id, 'status', 'cancelado', 'pontos_devolvidos', v_red.pontos);
end
$$;

-- `logistica listar` (L1; logística e gestão): sem endereço; nome completo só para o serviço abreviar. Filtro por
-- estado e por protocolo; keyset por id (crescente nos abertos, o mais antigo primeiro; decrescente nos demais).
create function public.redemptions_for_logistics(p_user_id uuid, p_session_id uuid, p_status text, p_protocolo text,
                                                 p_cursor bigint, p_limite integer)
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
           'em', x.created_at, 'status', x.status, 'rastreio', x.rastreio)
           order by case when v_asc then x.id end, x.id desc), '[]'::jsonb),
         count(*)
    into v_itens, v_total
    from (select d.id, d.protocolo, d.created_at, d.status, d.rastreio, p.nome, w.modelo
            from public.redemptions d
            join public.profiles p on p.id = d.user_id
            join public.reward_products w on w.id = d.reward_product_id
           where (p_status is null or d.status = p_status)
             and (v_id is null or d.id = v_id)
             and (p_cursor is null or (v_asc and d.id > p_cursor) or (not v_asc and d.id < p_cursor))
           order by case when v_asc then d.id end, d.id desc
           limit v_limite) x;
  return jsonb_build_object(
    'itens', v_itens,
    'proximo', case when v_total = v_limite then (v_itens -> (v_total - 1) ->> 'id')::bigint end);
end
$$;

-- `logistica ver` (L2; só logística): endereço cifrado e o id do dono (AAD da cifra) só para o serviço decifrar;
-- cupons aprovados do dono por keyset; quantas outras contas usaram o mesmo endereço. Teto de endereços por hora
-- (devolvido, para a contagem ficar gravada); cada leitura vai para a auditoria.
create function public.redemption_detail_logistics(p_user_id uuid, p_session_id uuid, p_id bigint, p_antes_de bigint,
                                                   p_limite integer)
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
  select * into v_red from public.redemptions d where d.id = p_id;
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
      'entrega', v_red.entrega, 'rastreio', v_red.rastreio,
      'premio', (select jsonb_build_object('nome', w.nome, 'modelo', w.modelo)
                   from public.reward_products w where w.id = v_red.reward_product_id),
      'participante', jsonb_build_object('id', p.id, 'nome', p.nome),
      'endereco_enc', v_red.endereco_enc,
      'enderecos_outras_contas', (select count(distinct o.user_id) from public.redemptions o
                                   where o.endereco_hash = v_red.endereco_hash and o.user_id <> v_red.user_id),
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
-- 6. Quem executa: só o servidor (as assinaturas antigas saíram com DROP acima)
-- =====================================================================================================================
revoke execute on function
  public.flag_participant(uuid, uuid, text, text),
  public.redeem(uuid, uuid, bigint, uuid, text, text),
  public.release_redemption(uuid, uuid, bigint),
  public.advance_redemption(uuid, uuid, bigint, text),
  public.cancel_redemption(uuid, uuid, bigint, text),
  public.redemptions_for_logistics(uuid, uuid, text, text, bigint, integer),
  public.redemption_detail_logistics(uuid, uuid, bigint, bigint, integer)
  from public, anon, authenticated;

grant execute on function
  public.flag_participant(uuid, uuid, text, text),
  public.redeem(uuid, uuid, bigint, uuid, text, text),
  public.release_redemption(uuid, uuid, bigint),
  public.advance_redemption(uuid, uuid, bigint, text),
  public.cancel_redemption(uuid, uuid, bigint, text),
  public.redemptions_for_logistics(uuid, uuid, text, text, bigint, integer),
  public.redemption_detail_logistics(uuid, uuid, bigint, bigint, integer)
  to service_role;
