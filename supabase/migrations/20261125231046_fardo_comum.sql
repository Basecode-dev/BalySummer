-- fardo_comum (25/11/2026, spec S-15; P-338, pedido urgente da Baly): o fardo de Baly Limão vai nas faixas de 45
-- (FD Baly Limão + Energito), 75 (FD Baly + Cooler) e 200 (Kit Caixa Baly Verão), e a logística recebeu um palete de
-- fardos. Decisões do responsável (25/11):
--
--   1. O fardo das três faixas é o mesmo: um estoque só, comum a elas.
--   2. O estoque de cada faixa passa a contar a outra peça (Energito, Cooler, caixa do kit); a Baly corrige pela tela.
--   3. O fardo começa com 360 no total; a equipe ajusta depois.
--
-- Peça: `private.reward_parts` (interna). `reservado` = concessões não canceladas das faixas que levam a peça (inclusive
-- as entregues), como o `reservado` da faixa; `disponivel = estoque_total − reservado` pode ficar negativo (o direito
-- não depende de estoque, 2.5). Cada concessão leva 1 unidade. Os contadores da peça andam junto com os da faixa, nas
-- mesmas funções e depois da trava do produto (perfil → resgate → produto → peça).
--
-- As funções que já existem e só ganham um trecho são alteradas pela troca do texto da definição vigente, conferindo
-- que o trecho aparece uma vez só (como a estoque_por_modelo); a `conceder_faixas`, pequena, é reescrita inteira.
set lock_timeout = '5s';

-- Segura as aprovações de cupom (que concedem faixas) até o fim da migração: a soma inicial do fardo e as funções novas
-- entram juntas, sem concessão no meio.
select pg_advisory_xact_lock(hashtextextended('baly:faixas', 0));

-- =====================================================================================================================
-- 1. A peça comum e a ligação com as faixas
-- =====================================================================================================================
create table private.reward_parts (
  id            bigint generated always as identity primary key,
  nome          text not null check (char_length(nome) between 2 and 60 and nome = btrim(nome)),
  estoque_total integer not null default 0 check (estoque_total between 0 and 1000000),
  reservado     integer not null default 0 check (reservado >= 0),
  entregue      integer not null default 0 check (entregue >= 0),
  disponivel    integer generated always as (estoque_total - reservado) stored,
  -- O mesmo nível das faixas (reward_products.estado).
  estado        text generated always as (
    case
      when estoque_total - reservado <= 0 then 'esgotado'
      when (estoque_total - reservado) * 100 < estoque_total * 8 then 'ultimas_unidades'
      else 'disponivel'
    end
  ) stored,
  created_at    timestamptz not null default now(),
  constraint reward_parts_entregue_ate_reservado check (entregue <= reservado)
);
comment on table private.reward_parts is
  'Peça comum a várias faixas (o fardo de Baly Limão, S-15): total recebido, reservado (concessões não canceladas das '
  'faixas que a levam, inclusive as entregues) e entregue. Sem acesso pela API.';
alter table private.reward_parts enable row level security;
create unique index reward_parts_nome_uniq on private.reward_parts (lower(nome));

alter table public.reward_products add column peca_id bigint references private.reward_parts (id);
comment on column public.reward_products.peca_id is
  'Peça comum que a faixa leva, 1 por concessão (S-15, o fardo). O estoque próprio da faixa conta a outra peça.';
create index reward_products_peca_idx on public.reward_products (peca_id) where peca_id is not null;

-- O fardo e as faixas que o levam: na produção, 45, 75 e 200 pontos. O reservado e o entregue começam pela soma dos das
-- faixas (as concessões que já existem levam o fardo).
do $$
declare
  v_id bigint;
  v_n  integer;
begin
  insert into private.reward_parts (nome, estoque_total) values ('Fardo Baly Limão', 360) returning id into v_id;
  update public.reward_products w set peca_id = v_id where w.faixa_pontos in (45, 75, 200) and not w.por_modelo;
  get diagnostics v_n = row_count;
  update private.reward_parts p
     set reservado = x.reservado, entregue = x.entregue
    from (select coalesce(sum(w.reservado), 0)::integer as reservado, coalesce(sum(w.entregue), 0)::integer as entregue
            from public.reward_products w
           where w.peca_id = v_id) x
   where p.id = v_id;
  raise notice 'fardo_comum: % faixa(s) ligadas ao Fardo Baly Limão', v_n;
end
$$;

-- A reposição da peça também é idempotente (P-130).
alter table private.idempotencia drop constraint idempotencia_operacao_check;
alter table private.idempotencia add constraint idempotencia_operacao_check
  check (operacao in ('restock', 'create_reward', 'restock_model', 'restock_part'));

-- =====================================================================================================================
-- 2. Os contadores da peça andam junto com os da faixa
-- =====================================================================================================================
-- Troca um trecho da definição vigente de uma função, conferindo que ele aparece exatamente uma vez. Só desta migração.
create function private.s15_trocar(p_funcao regprocedure, p_de text, p_para text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_def text := pg_get_functiondef(p_funcao);
  v_n   integer := (char_length(v_def) - char_length(replace(v_def, p_de, ''))) / char_length(p_de);
begin
  if v_n <> 1 then
    raise exception 'fardo_comum: % tem % ocorrência(s) do trecho (esperada 1): %', p_funcao, v_n, left(p_de, 80);
  end if;
  execute replace(v_def, p_de, p_para);
end
$$;

-- Concessão (aprovação de cupom): a faixa que leva a peça reserva 1 dela.
create or replace function private.conceder_faixas(p_user uuid, p_acumulado integer, p_actor uuid)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  w       record;
  v_disp  integer;
  v_total integer;
  v_est   jsonb;
  v_n     integer := 0;
begin
  for w in
    select r.id, r.nome, r.faixa_pontos, r.por_modelo, r.peca_id
      from public.reward_products r
     where r.ativo and r.faixa_pontos <= p_acumulado
       and not exists (select 1 from public.redemptions d
                        where d.user_id = p_user and d.reward_product_id = r.id
                          and (d.origem = 'faixa' or d.status <> 'cancelado'))
     order by r.id
  loop
    perform private.conceder_brinde(p_user, w.id, w.nome, w.faixa_pontos, p_actor);
    update public.reward_products r set reservado = r.reservado + 1 where r.id = w.id
    returning r.disponivel, r.estoque_total into v_disp, v_total;
    -- S-15: a peça comum (o fardo) reserva junto, depois da trava do produto.
    update private.reward_parts p set reservado = p.reservado + 1 where p.id = w.peca_id;
    if w.por_modelo then
      v_est := private.estoque_dos_modelos();
      v_disp := (v_est ->> 'restante')::integer;
      v_total := (v_est ->> 'em_maos')::integer;
    end if;
    perform private.alertar_estoque_concessao(p_actor, w.id, v_disp + 1, v_disp, v_total);
    v_n := v_n + 1;
  end loop;
  return v_n;
end
$$;

-- Faixa retroativa (ativar a faixa): as concessões do lote reservam da peça.
select private.s15_trocar('public.set_reward_active(uuid, uuid, bigint, boolean)'::regprocedure,
  $t$  update public.reward_products w set ativo = p_ativo, reservado = w.reservado + v_n where w.id = p_id
  returning w.disponivel into v_disp;$t$,
  $t$  update public.reward_products w set ativo = p_ativo, reservado = w.reservado + v_n where w.id = p_id
  returning w.disponivel into v_disp;
  -- S-15: a peça comum (o fardo) reserva junto com a faixa.
  update private.reward_parts p set reservado = p.reservado + v_n where p.id = v_w.peca_id and v_n > 0;$t$);

-- Cancelamento e exclusão dos dados (LGPD): a peça volta junto com a faixa.
select private.s15_trocar('public.cancel_redemption(uuid, uuid, bigint, text)'::regprocedure,
  $t$  update public.reward_products w set reservado = w.reservado - 1 where w.id = v_red.reward_product_id;$t$,
  $t$  update public.reward_products w set reservado = w.reservado - 1 where w.id = v_red.reward_product_id;
  -- S-15: a peça comum (o fardo) volta junto.
  update private.reward_parts p set reservado = p.reservado - 1
   where p.id = (select w.peca_id from public.reward_products w where w.id = v_red.reward_product_id);$t$);
select private.s15_trocar('public.lgpd_anonymize(uuid, uuid, text)'::regprocedure,
  $t$    update public.reward_products w set reservado = w.reservado - 1 where w.id = v_red.reward_product_id;$t$,
  $t$    update public.reward_products w set reservado = w.reservado - 1 where w.id = v_red.reward_product_id;
    update private.reward_parts p set reservado = p.reservado - 1
     where p.id = (select w.peca_id from public.reward_products w where w.id = v_red.reward_product_id);$t$);

-- Entrega: soma ao entregue da peça.
select private.s15_trocar('public.advance_redemption(uuid, uuid, bigint, text, bigint)'::regprocedure,
  $t$    update public.reward_products w set entregue = w.entregue + 1 where w.id = v_red.reward_product_id;$t$,
  $t$    update public.reward_products w set entregue = w.entregue + 1 where w.id = v_red.reward_product_id;
    update private.reward_parts p set entregue = p.entregue + 1
     where p.id = (select w.peca_id from public.reward_products w where w.id = v_red.reward_product_id);$t$);

-- A auditoria mostra o nome da peça.
select private.s15_trocar('private.audit_alvo(text, text)'::regprocedure,
  $t$    when p_entidade = 'reward_models' and p_entidade_id ~ '^[0-9]{1,18}$'$t$,
  $t$    when p_entidade = 'reward_parts' and p_entidade_id ~ '^[0-9]{1,18}$'
      then (select p.nome from private.reward_parts p where p.id = p_entidade_id::bigint)
    when p_entidade = 'reward_models' and p_entidade_id ~ '^[0-9]{1,18}$'$t$);

drop function private.s15_trocar(regprocedure, text, text);

-- =====================================================================================================================
-- 3. Ler, repor e ajustar a peça (ler: logística, auditor e gestão; repor: logística e gestão; ajustar: auditor e
--    gestão, como o estoque das faixas)
-- =====================================================================================================================
create function public.stock_parts(p_user_id uuid, p_session_id uuid)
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
                   'id', p.id, 'nome', p.nome, 'estoque_total', p.estoque_total, 'reservado', p.reservado,
                   'entregue', p.entregue, 'disponivel', p.disponivel,
                   'pct_restante', case when p.estoque_total = 0 then 0
                                        else round(p.disponivel * 100.0 / p.estoque_total, 1) end,
                   'estado', p.estado,
                   'faixas', (select coalesce(jsonb_agg(jsonb_build_object('premio_id', w.id, 'nome', w.nome,
                                                                          'faixa_pontos', w.faixa_pontos,
                                                                          'ativo', w.ativo)
                                                       order by w.faixa_pontos, w.id), '[]'::jsonb)
                                from public.reward_products w
                               where w.peca_id = p.id))
                   order by p.id), '[]'::jsonb)
            from private.reward_parts p);
end
$$;

-- Repor: soma unidades, idempotente como o `restock`.
create function public.restock_part(p_user_id uuid, p_session_id uuid, p_id bigint, p_quantidade integer, p_idem uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_p   private.reward_parts;
  v_par jsonb := jsonb_build_object('peca_id', p_id, 'quantidade', p_quantidade);
  v_ant jsonb;
begin
  if not private.papel(p_user_id, p_session_id, 'logistica', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_quantidade is null or p_quantidade not between 1 and (private.setting('reposicao_max') #>> '{}')::integer then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;
  -- Ordem de travas (BD-04): par (ator, idem) → peça.
  v_ant := private.idem_anterior(p_user_id, p_idem, 'restock_part', v_par);
  if v_ant is not null then
    return v_ant;
  end if;
  update private.reward_parts p set estoque_total = p.estoque_total + p_quantidade where p.id = p_id
  returning * into v_p;
  if not found then
    raise exception 'part_not_found' using errcode = 'P0002';
  end if;
  if p_quantidade > (private.setting('reposicao_alerta_acima') #>> '{}')::integer then
    perform private.alertar_gestao(p_user_id, 'estoque_reposto', 'reward_parts', p_id::text,
                                   jsonb_build_object('quantidade', p_quantidade, 'total', v_p.estoque_total));
  else
    perform private.audit(p_user_id, 'estoque_reposto', 'reward_parts', p_id::text,
                          jsonb_build_object('quantidade', p_quantidade, 'total', v_p.estoque_total));
  end if;
  return private.idem_gravar(p_user_id, p_idem, 'restock_part', v_par,
                             jsonb_build_object('ok', true, 'id', p_id, 'estoque_total', v_p.estoque_total,
                                                'disponivel', v_p.disponivel, 'estado', v_p.estado));
end
$$;

-- Ajustar o total (descontar avaria, contagem etc.): nunca abaixo do reservado; alerta à gestão.
create function public.adjust_part_stock(p_user_id uuid, p_session_id uuid, p_id bigint, p_total integer, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_antes  private.reward_parts;
  v_depois private.reward_parts;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_total is null or p_total not between 0 and 1000000 then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;
  if p_motivo is not null and p_motivo not in ('avaria', 'contagem', 'devolucao_fornecedor', 'correcao') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select * into v_antes from private.reward_parts p where p.id = p_id for update;
  if not found then
    raise exception 'part_not_found' using errcode = 'P0002';
  end if;
  if p_total < v_antes.reservado then
    raise exception 'stock_below_reserved';
  end if;
  update private.reward_parts p set estoque_total = p_total where p.id = p_id returning * into v_depois;
  perform private.alertar_gestao(p_user_id, 'estoque_ajustado', 'reward_parts', p_id::text,
                                 jsonb_build_object('antes', v_antes.estoque_total, 'depois', p_total, 'motivo', p_motivo));
  return jsonb_build_object('ok', true, 'id', p_id, 'estoque_total', v_depois.estoque_total,
                            'disponivel', v_depois.disponivel, 'estado', v_depois.estado);
end
$$;

-- =====================================================================================================================
-- 4. Quem executa: só o servidor
-- =====================================================================================================================
revoke execute on function
  public.stock_parts(uuid, uuid),
  public.restock_part(uuid, uuid, bigint, integer, uuid),
  public.adjust_part_stock(uuid, uuid, bigint, integer, text)
  from public, anon, authenticated;
grant execute on function
  public.stock_parts(uuid, uuid),
  public.restock_part(uuid, uuid, bigint, integer, uuid),
  public.adjust_part_stock(uuid, uuid, bigint, integer, text)
  to service_role;
