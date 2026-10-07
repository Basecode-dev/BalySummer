-- Pontos e resgates: livro-razão imutável, saldo derivado, moderação (aprovar/reprovar) e resgate com trava.
-- BRIEFING §5 (livro-razão), §8.3, §8.5, D15 (pontos só na aprovação), D16; plano §5.3 a §5.5.
--
-- Ordem fixa de travas, para nunca haver deadlock entre as funções:
--   cupom ou resgate  →  produto de resgate  →  saldo do participante.

-- =====================================================================================================================
-- 1. Resgates
-- =====================================================================================================================
create table public.redemptions (
  id                bigint generated always as identity primary key,
  protocolo         text generated always as ('BALY-2026-' || lpad(id::text, 6, '0')) stored,
  user_id           uuid not null references public.profiles (id),
  reward_product_id bigint not null references public.reward_products (id),
  -- Custo em pontos no momento do resgate.
  pontos            integer not null check (pontos > 0),
  status            text not null default 'solicitado'
                      check (status in ('solicitado', 'aprovado', 'separado', 'enviado', 'entregue', 'cancelado')),
  entrega           text not null check (entrega in ('casa', 'retirada')),
  -- Endereço cifrado no servidor (AES-256-GCM); pedido só no resgate.
  endereco_enc      text check (endereco_enc ~ '^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'),
  -- HMAC do endereço normalizado: alimenta o sinal "mesmo endereço de entrega em N contas".
  endereco_hash     text check (endereco_hash ~ '^[0-9a-f]{64}$'),
  idempotency_key   uuid not null unique,
  rastreio          text check (char_length(rastreio) between 3 and 60),
  cancelado_motivo  text check (char_length(cancelado_motivo) between 3 and 300),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint redemptions_endereco_para_entrega check (entrega <> 'casa' or endereco_enc is not null),
  constraint redemptions_cancelado_com_motivo check (status <> 'cancelado' or cancelado_motivo is not null)
);
comment on table public.redemptions is
  'Resgate de produto. Criado só por `redeem`, que debita os pontos e reserva o estoque na mesma transação.';

create index redemptions_user_idx on public.redemptions (user_id, created_at desc);
create index redemptions_status_idx on public.redemptions (status, created_at);
create index redemptions_reward_idx on public.redemptions (reward_product_id);
create index redemptions_endereco_idx on public.redemptions (endereco_hash) where endereco_hash is not null;

alter table public.redemptions enable row level security;

create policy redemptions_select on public.redemptions
  for select to authenticated
  using ((select auth.uid()) = user_id);

-- Fora do GRANT: endereço (cifrado e hash), chave de idempotência e motivo interno do cancelamento.
grant select (id, protocolo, user_id, reward_product_id, pontos, status, entrega, rastreio, created_at, updated_at)
  on public.redemptions to authenticated;

-- Linha do tempo do resgate (Solicitado → Aprovado → Separado → Enviado → Entregue).
create table public.redemption_events (
  id            bigint generated always as identity primary key,
  redemption_id bigint not null references public.redemptions (id) on delete cascade,
  user_id       uuid not null references public.profiles (id),
  status        text not null,
  por           uuid,
  at            timestamptz not null default now()
);
create index redemption_events_redemption_idx on public.redemption_events (redemption_id, id);
create index redemption_events_user_idx on public.redemption_events (user_id);

create trigger redemption_events_no_update_delete
  before update or delete on public.redemption_events
  for each row execute function private.forbid_change_except_cascade();
create trigger redemption_events_no_truncate
  before truncate on public.redemption_events
  for each statement execute function private.forbid_change();

alter table public.redemption_events enable row level security;

create policy redemption_events_select on public.redemption_events
  for select to authenticated
  using ((select auth.uid()) = user_id);

grant select (id, redemption_id, user_id, status, at) on public.redemption_events to authenticated;

-- =====================================================================================================================
-- 2. Livro-razão de pontos (só inserção) e saldo derivado
-- =====================================================================================================================
create table public.points_ledger (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references public.profiles (id),
  tipo          text not null check (tipo in ('credito_cupom', 'estorno_cupom', 'debito_resgate', 'devolucao_resgate')),
  valor         integer not null check (valor <> 0),
  receipt_id    bigint references public.receipts (id),
  redemption_id bigint references public.redemptions (id),
  -- Sem chave estrangeira, como na auditoria: o lançamento não muda se a pessoa da equipe sair.
  created_by    uuid,
  created_at    timestamptz not null default now(),
  constraint points_ledger_sinal_do_tipo check (
    (tipo in ('credito_cupom', 'devolucao_resgate') and valor > 0)
    or (tipo in ('estorno_cupom', 'debito_resgate') and valor < 0)
  ),
  constraint points_ledger_origem_do_tipo check (
    (tipo in ('credito_cupom', 'estorno_cupom') and receipt_id is not null and redemption_id is null)
    or (tipo in ('debito_resgate', 'devolucao_resgate') and redemption_id is not null and receipt_id is null)
  )
);
comment on table public.points_ledger is
  'Livro-razão dos pontos: só inserção. O saldo é a soma dos lançamentos; crédito só na aprovação do cupom (D15).';

-- Um lançamento de cada tipo por origem: aprovar duas vezes credita uma vez só; um resgate debita uma vez só.
create unique index points_ledger_um_credito_por_cupom on public.points_ledger (receipt_id) where tipo = 'credito_cupom';
create unique index points_ledger_um_estorno_por_cupom on public.points_ledger (receipt_id) where tipo = 'estorno_cupom';
create unique index points_ledger_um_debito_por_resgate on public.points_ledger (redemption_id) where tipo = 'debito_resgate';
create unique index points_ledger_uma_devolucao_por_resgate on public.points_ledger (redemption_id) where tipo = 'devolucao_resgate';
create index points_ledger_user_idx on public.points_ledger (user_id, id desc);

create trigger points_ledger_no_update_delete
  before update or delete on public.points_ledger
  for each row execute function private.forbid_change();
create trigger points_ledger_no_truncate
  before truncate on public.points_ledger
  for each statement execute function private.forbid_change();

alter table public.points_ledger enable row level security;

create policy points_ledger_select on public.points_ledger
  for select to authenticated
  using ((select auth.uid()) = user_id);

grant select (id, user_id, tipo, valor, receipt_id, redemption_id, created_at) on public.points_ledger to authenticated;

-- Saldo: mantido só pelo gatilho do livro-razão. Pode ficar negativo depois de um estorno (o resgate fica bloqueado).
create table public.balances (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  saldo      integer not null default 0,
  -- Pontos de cupons aprovados (já descontados os estornos).
  acumulado  integer not null default 0,
  -- Pontos usados em resgates (já descontadas as devoluções).
  resgatado  integer not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.balances enable row level security;

create policy balances_select on public.balances
  for select to authenticated
  using ((select auth.uid()) = user_id);

grant select on public.balances to authenticated;

create function private.apply_ledger_entry()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  insert into public.balances as b (user_id, saldo, acumulado, resgatado)
  values (
    new.user_id,
    new.valor,
    case when new.tipo in ('credito_cupom', 'estorno_cupom') then new.valor else 0 end,
    case when new.tipo in ('debito_resgate', 'devolucao_resgate') then -new.valor else 0 end
  )
  on conflict (user_id) do update
    set saldo      = b.saldo + excluded.saldo,
        acumulado  = b.acumulado + excluded.acumulado,
        resgatado  = b.resgatado + excluded.resgatado,
        updated_at = now();
  return new;
end
$$;

create trigger points_ledger_apply
  after insert on public.points_ledger
  for each row execute function private.apply_ledger_entry();

-- =====================================================================================================================
-- 3. Moderação: o auditor humano decide (D18)
-- =====================================================================================================================

-- O que o auditor vê de um cupom: dados do envio, itens, fotos (para o servidor assinar a URL) e sinais.
create function private.receipt_for_review(p_id bigint)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', r.id,
    'protocolo', 'C-' || r.id,
    -- O CPF vai cifrado: só o servidor decifra, e a tela mostra mascarado.
    'participante', jsonb_build_object('id', r.user_id, 'nome', p.nome, 'uf', p.uf, 'cpf_enc', p.cpf_enc),
    'chave', r.access_key,
    'cnpj', r.cnpj,
    'uf', r.uf,
    'emitido_aamm', r.emitido_aamm,
    'qr_url', r.qr_url,
    'status', r.status,
    'pontos_declarados', r.pontos_declarados,
    'risco', r.risk_score,
    'sinais', r.signals,
    'sefaz', r.sefaz_situacao,
    'enviado_em', r.created_at,
    'reservado_ate', r.claimed_until,
    'itens', coalesce((select jsonb_agg(jsonb_build_object('sku', i.sku, 'qtd', i.qtd, 'pontos_unit', i.pontos_unit,
                                                           'pontos', i.pontos) order by i.sku)
                         from public.receipt_items i where i.receipt_id = r.id), '[]'::jsonb),
    'fotos', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'path', f.path, 'qr_confere', f.qr_confere)
                                        order by f.ordem)
                         from private.receipt_photos f where f.receipt_id = r.id), '[]'::jsonb)
  )
  from public.receipts r
  join public.profiles p on p.id = r.user_id
  where r.id = p_id;
$$;

-- Próximo cupom da fila (maior risco primeiro; no empate, o mais antigo), reservado por 5 minutos para quem abriu.
-- `skip locked` garante que dois auditores nunca recebem o mesmo cupom.
create function public.claim_next_receipt()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id  bigint;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not private.has_role('auditor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select r.id into v_id
    from public.receipts r
   where r.status = 'em_analise'
     and r.user_id <> v_uid
     and (r.claimed_until is null or r.claimed_until < now() or r.claimed_by = v_uid)
   order by r.risk_score desc, r.created_at
   limit 1
   for update skip locked;
  if not found then
    return null;
  end if;

  update public.receipts set claimed_by = v_uid, claimed_until = now() + interval '5 minutes' where id = v_id;
  return private.receipt_for_review(v_id);
end
$$;
grant execute on function public.claim_next_receipt() to authenticated;

-- Reserva um cupom específico (aberto pela lista).
create function public.claim_receipt(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_r   public.receipts;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not private.has_role('auditor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into v_r from public.receipts where id = p_id for update;
  if not found then
    raise exception 'receipt_not_found' using errcode = 'P0002';
  end if;
  if v_r.status <> 'em_analise' then
    raise exception 'receipt_not_pending';
  end if;
  if v_r.claimed_by is distinct from v_uid and v_r.claimed_until > now() then
    raise exception 'receipt_claimed';
  end if;

  update public.receipts set claimed_by = v_uid, claimed_until = now() + interval '5 minutes' where id = p_id;
  return private.receipt_for_review(p_id);
end
$$;
grant execute on function public.claim_receipt(bigint) to authenticated;

-- Devolve o cupom à fila sem decidir.
create function public.release_receipt(p_id bigint)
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
  if not private.has_role('auditor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.receipts
     set claimed_by = null, claimed_until = null
   where id = p_id and claimed_by = v_uid and status = 'em_analise';
end
$$;
grant execute on function public.release_receipt(bigint) to authenticated;

-- Decisão do auditor: aprovar (credita os pontos congelados no envio) ou reprovar (com motivo).
-- Correção de quantidades, segunda opinião e dupla aprovação entram na Fase 5.
create function public.review_receipt(p_id bigint, p_decisao text, p_reason_id integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_r      public.receipts;
  v_motivo public.rejection_reasons;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not private.has_role('auditor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_decisao is null or p_decisao not in ('aprovar', 'reprovar') then
    raise exception 'invalid_decision' using errcode = '22023';
  end if;

  select * into v_r from public.receipts where id = p_id for update;
  if not found then
    raise exception 'receipt_not_found' using errcode = 'P0002';
  end if;
  -- Ninguém decide o próprio cupom (controle sobre a equipe, plano §5.9).
  if v_r.user_id = v_uid then
    raise exception 'self_review' using errcode = '42501';
  end if;
  -- Estado de origem: só cupom em análise recebe decisão. É o que impede aprovar ou reprovar duas vezes.
  if v_r.status <> 'em_analise' then
    raise exception 'receipt_not_pending';
  end if;
  -- Só decide quem está com o cupom reservado, dentro do prazo da reserva.
  if v_r.claimed_by is distinct from v_uid or v_r.claimed_until is null or v_r.claimed_until < now() then
    raise exception 'receipt_not_claimed';
  end if;

  if p_decisao = 'aprovar' then
    update public.receipts
       set status = 'aprovado', pontos_aprovados = pontos_declarados, reviewed_by = v_uid, reviewed_at = now(),
           claimed_by = null, claimed_until = null
     where id = p_id;

    insert into public.points_ledger (user_id, tipo, valor, receipt_id, created_by)
    values (v_r.user_id, 'credito_cupom', v_r.pontos_declarados, p_id, v_uid);

    perform private.notify(v_r.user_id, 'cupom_aprovado', '+' || v_r.pontos_declarados || ' pontos confirmados',
                           'Cupom C-' || p_id || ' validado. Seus selos já estão na cartela!');
    perform private.audit('cupom_aprovado', 'receipts', p_id::text,
                          jsonb_build_object('pontos', v_r.pontos_declarados, 'risco', v_r.risk_score));
    return jsonb_build_object('id', p_id, 'status', 'aprovado', 'pontos', v_r.pontos_declarados);
  end if;

  select * into v_motivo from public.rejection_reasons where id = p_reason_id and ativo;
  if not found then
    raise exception 'reason_required' using errcode = '22023';
  end if;

  update public.receipts
     set status = 'reprovado', rejection_reason_id = v_motivo.id, reviewed_by = v_uid, reviewed_at = now(),
         -- Motivo que permite reenvio libera a chave, e só o mesmo participante pode reaproveitá-la.
         bloqueia_chave = not v_motivo.permite_reenvio,
         claimed_by = null, claimed_until = null
   where id = p_id;

  if v_motivo.sinaliza_conta then
    update public.profiles set status = 'sinalizado' where id = v_r.user_id and status = 'ativo';
  end if;

  perform private.notify(v_r.user_id, 'cupom_reprovado', 'Cupom reprovado', v_motivo.texto);
  perform private.audit('cupom_reprovado', 'receipts', p_id::text,
                        jsonb_build_object('motivo', v_motivo.id, 'risco', v_r.risk_score));
  return jsonb_build_object('id', p_id, 'status', 'reprovado', 'permite_reenvio', v_motivo.permite_reenvio);
end
$$;
grant execute on function public.review_receipt(bigint, text, integer) to authenticated;

-- =====================================================================================================================
-- 4. Resgate
-- =====================================================================================================================
create function public.redeem(
  p_reward_id bigint,
  p_idem uuid,
  p_entrega text,
  p_endereco_enc text default null,
  p_endereco_hash text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_status text;
  v_reward public.reward_products;
  v_saldo  integer;
  v_red    public.redemptions;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_idem is null then
    raise exception 'idempotency_required' using errcode = '22023';
  end if;
  if p_entrega is null or p_entrega not in ('casa', 'retirada') then
    raise exception 'invalid_delivery' using errcode = '22023';
  end if;
  if p_entrega = 'casa' and p_endereco_enc is null then
    raise exception 'address_required' using errcode = '22023';
  end if;

  -- Repetição do mesmo pedido (duplo clique, nova tentativa de rede): devolve o resgate que já existe.
  select * into v_red from public.redemptions where idempotency_key = p_idem and user_id = v_uid;
  if found then
    return jsonb_build_object('id', v_red.id, 'protocolo', v_red.protocolo, 'status', v_red.status,
                              'pontos', v_red.pontos, 'repetido', true);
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

  -- Travas na ordem fixa: produto, depois saldo.
  select * into v_reward from public.reward_products where id = p_reward_id and ativo for update;
  if not found then
    raise exception 'reward_not_found' using errcode = 'P0002';
  end if;
  if v_reward.estoque_total - v_reward.reservado < 1 then
    raise exception 'out_of_stock';
  end if;

  select saldo into v_saldo from public.balances where user_id = v_uid for update;
  if coalesce(v_saldo, 0) < v_reward.faixa_pontos then
    raise exception 'insufficient_points';
  end if;

  begin
    insert into public.redemptions (user_id, reward_product_id, pontos, entrega, endereco_enc, endereco_hash, idempotency_key)
    values (v_uid, p_reward_id, v_reward.faixa_pontos, p_entrega, p_endereco_enc, p_endereco_hash, p_idem)
    returning * into v_red;
  exception when unique_violation then
    -- Dois pedidos idênticos chegaram juntos: o outro já gravou.
    select * into v_red from public.redemptions where idempotency_key = p_idem and user_id = v_uid;
    if not found then
      raise exception 'idempotency_conflict' using errcode = '42501';
    end if;
    return jsonb_build_object('id', v_red.id, 'protocolo', v_red.protocolo, 'status', v_red.status,
                              'pontos', v_red.pontos, 'repetido', true);
  end;

  insert into public.points_ledger (user_id, tipo, valor, redemption_id, created_by)
  values (v_uid, 'debito_resgate', -v_reward.faixa_pontos, v_red.id, v_uid);

  update public.reward_products set reservado = reservado + 1 where id = p_reward_id;

  insert into public.redemption_events (redemption_id, user_id, status, por) values (v_red.id, v_uid, 'solicitado', v_uid);

  perform private.audit('resgate_criado', 'redemptions', v_red.id::text,
                        jsonb_build_object('produto', p_reward_id, 'pontos', v_reward.faixa_pontos));
  perform private.notify(v_uid, 'resgate_solicitado', 'Resgate confirmado',
                         'Protocolo ' || v_red.protocolo || '. Acompanhe a entrega pelo histórico.');

  return jsonb_build_object('id', v_red.id, 'protocolo', v_red.protocolo, 'status', v_red.status,
                            'pontos', v_red.pontos, 'repetido', false);
end
$$;
grant execute on function public.redeem(bigint, uuid, text, text, text) to authenticated;

-- A logística avança o resgate, um passo por vez: solicitado → aprovado → separado → enviado → entregue.
create function public.advance_redemption(p_id bigint, p_rastreio text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_red   public.redemptions;
  v_novo  text;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not private.has_role('logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into v_red from public.redemptions where id = p_id for update;
  if not found then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  v_novo := case v_red.status
    when 'solicitado' then 'aprovado' when 'aprovado' then 'separado'
    when 'separado' then 'enviado' when 'enviado' then 'entregue'
  end;
  if v_novo is null then
    raise exception 'redemption_final';
  end if;
  -- Entrega em casa só vira "Enviado" com o código de rastreio.
  if v_novo = 'enviado' and v_red.entrega = 'casa' and coalesce(p_rastreio, v_red.rastreio) is null then
    raise exception 'tracking_required' using errcode = '22023';
  end if;

  update public.redemptions
     set status = v_novo, rastreio = coalesce(p_rastreio, rastreio), updated_at = now()
   where id = p_id;
  if v_novo = 'entregue' then
    update public.reward_products set entregue = entregue + 1 where id = v_red.reward_product_id;
  end if;

  insert into public.redemption_events (redemption_id, user_id, status, por) values (p_id, v_red.user_id, v_novo, v_uid);
  perform private.audit('resgate_avancado', 'redemptions', p_id::text,
                        jsonb_build_object('de', v_red.status, 'para', v_novo));
  perform private.notify(v_red.user_id, 'resgate_' || v_novo, 'Seu resgate foi ' || v_novo,
                         v_red.protocolo || coalesce(' · ' || coalesce(p_rastreio, v_red.rastreio), ''));
  return jsonb_build_object('id', p_id, 'status', v_novo);
end
$$;
grant execute on function public.advance_redemption(bigint, text) to authenticated;

-- Cancelamento pela Baly, antes do envio: devolve os pontos e o estoque.
create function public.cancel_redemption(p_id bigint, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_red public.redemptions;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not private.has_role('logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_motivo is null or char_length(btrim(p_motivo)) < 3 then
    raise exception 'reason_required' using errcode = '22023';
  end if;

  select * into v_red from public.redemptions where id = p_id for update;
  if not found then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  if v_red.status not in ('solicitado', 'aprovado', 'separado') then
    raise exception 'redemption_not_cancellable';
  end if;

  update public.redemptions
     set status = 'cancelado', cancelado_motivo = btrim(p_motivo), updated_at = now()
   where id = p_id;
  update public.reward_products set reservado = reservado - 1 where id = v_red.reward_product_id;

  insert into public.points_ledger (user_id, tipo, valor, redemption_id, created_by)
  values (v_red.user_id, 'devolucao_resgate', v_red.pontos, p_id, v_uid);

  insert into public.redemption_events (redemption_id, user_id, status, por) values (p_id, v_red.user_id, 'cancelado', v_uid);
  perform private.audit('resgate_cancelado', 'redemptions', p_id::text, jsonb_build_object('de', v_red.status));
  perform private.notify(v_red.user_id, 'resgate_cancelado', 'Seu resgate foi cancelado',
                         v_red.protocolo || ' · seus ' || v_red.pontos || ' pontos foram devolvidos.');
  return jsonb_build_object('id', p_id, 'status', 'cancelado', 'pontos_devolvidos', v_red.pontos);
end
$$;
grant execute on function public.cancel_redemption(bigint, text) to authenticated;

-- Reposição de estoque.
create function public.restock(p_reward_id bigint, p_quantidade integer)
returns jsonb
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
  if not private.has_role('logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_quantidade is null or p_quantidade not between 1 and 1000000 then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;

  update public.reward_products set estoque_total = estoque_total + p_quantidade
   where id = p_reward_id
  returning estoque_total into v_total;
  if not found then
    raise exception 'reward_not_found' using errcode = 'P0002';
  end if;

  perform private.audit('estoque_reposto', 'reward_products', p_reward_id::text,
                        jsonb_build_object('quantidade', p_quantidade, 'total', v_total));
  return jsonb_build_object('id', p_reward_id, 'estoque_total', v_total);
end
$$;
grant execute on function public.restock(bigint, integer) to authenticated;
