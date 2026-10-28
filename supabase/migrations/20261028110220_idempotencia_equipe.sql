-- P-130: idempotência de `estoque repor` (restock) e `premios criar` (create_reward). Uma repetição depois de timeout
-- (a CLI ou a tela reenvia o mesmo pedido) somava o estoque duas vezes ou duplicava o prêmio.
-- Contrato com a frente A (Dia 6): `p_idem uuid` obrigatório; o mesmo idem da mesma pessoa devolve o resultado da
-- primeira chamada, sem aplicar de novo, com `repetido: true` (a primeira responde `repetido: false`); o mesmo idem
-- com outros parâmetros, ou na outra operação, é recusado com `idem_reutilizado`. As assinaturas antigas saem com DROP
-- (regra 12); o resto da resposta fica como estava.
--
-- Garantia: chave primária (ator, idem) em private.idempotencia, gravada na mesma transação do efeito (a chamada que
-- falha não grava nada e não gasta o idem). Dois pedidos simultâneos com o mesmo par passam um de cada vez pela trava
-- consultiva do par, como o envio de cupom; o segundo encontra a linha do primeiro e devolve a resposta guardada. Se
-- algo furasse a trava, a chave primária recusaria o segundo (23505) e a transação inteira seria desfeita.
-- Ordem de travas (BD-04): a equipe não trava perfil; o par (ator, idem) vem antes do produto de resgate.
-- O idem é de cada pessoa (como `receipts (user_id, idem)`): o de outra pessoa não colide nem revela a resposta dela.

-- =====================================================================================================================
-- 1. Registro das chaves: só inserção, fora da API
-- =====================================================================================================================
create table private.idempotencia (
  -- Sem chave estrangeira, como nas outras trilhas da equipe: o registro sobrevive à saída da pessoa.
  ator       uuid not null,
  idem       uuid not null,
  operacao   text not null check (operacao in ('restock', 'create_reward')),
  -- Parâmetros normalizados da primeira chamada (sem dado pessoal: prêmio, quantidade, nome e modelo do prêmio).
  parametros jsonb not null,
  -- Resposta da primeira chamada, sem a chave `repetido`.
  resultado  jsonb not null,
  at         timestamptz not null default now(),
  primary key (ator, idem)
);
comment on table private.idempotencia is
  'Idempotência das escritas da equipe que somam ou criam (P-130): (pessoa, idem) → operação, parâmetros e resposta '
  'da primeira chamada. Só inserção. Volume pequeno (uma linha por reposição ou prêmio criado), sem retenção.';
create trigger idempotencia_no_update_delete
  before update or delete on private.idempotencia
  for each row execute function private.forbid_change();
create trigger idempotencia_no_truncate
  before truncate on private.idempotencia
  for each statement execute function private.forbid_change();
alter table private.idempotencia enable row level security;

-- Trava o par (ator, idem) até o fim da transação e devolve a resposta guardada (com `repetido: true`), ou nulo se o
-- par ainda não teve efeito. Par já usado em outra operação ou com outros parâmetros: `idem_reutilizado`. Herda o
-- lock_timeout de quem chama (a espera longa vira 55P03, `tente_novamente`).
create function private.idem_anterior(p_ator uuid, p_idem uuid, p_operacao text, p_parametros jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_ant private.idempotencia;
begin
  if p_idem is null then
    raise exception 'idempotency_required' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('idem:' || p_ator::text || ':' || p_idem::text, 0));
  select * into v_ant from private.idempotencia i where i.ator = p_ator and i.idem = p_idem;
  if not found then
    return null;
  end if;
  if v_ant.operacao <> p_operacao or v_ant.parametros <> p_parametros then
    raise exception 'idem_reutilizado' using errcode = '22023';
  end if;
  return v_ant.resultado || jsonb_build_object('repetido', true);
end
$$;

-- Grava o par com a resposta (na transação do efeito) e devolve a resposta com `repetido: false`.
create function private.idem_gravar(p_ator uuid, p_idem uuid, p_operacao text, p_parametros jsonb, p_resultado jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  insert into private.idempotencia (ator, idem, operacao, parametros, resultado)
  values (p_ator, p_idem, p_operacao, p_parametros, p_resultado);
  return p_resultado || jsonb_build_object('repetido', false);
end
$$;

revoke execute on function
  private.idem_anterior(uuid, uuid, text, jsonb),
  private.idem_gravar(uuid, uuid, text, jsonb, jsonb)
  from public, anon, authenticated, service_role;

-- =====================================================================================================================
-- 2. Repor estoque (T2): o mesmo pedido soma uma vez só
-- =====================================================================================================================
drop function public.restock(uuid, uuid, bigint, integer);

-- `estoque repor` (logística e gestão): até o teto; acima do parâmetro de reposição grande, alerta à gestão.
create function public.restock(p_user_id uuid, p_session_id uuid, p_reward_id bigint, p_quantidade integer, p_idem uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_w   public.reward_products;
  v_par jsonb := jsonb_build_object('premio_id', p_reward_id, 'quantidade', p_quantidade);
  v_ant jsonb;
begin
  if not private.papel(p_user_id, p_session_id, 'logistica', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_quantidade is null or p_quantidade not between 1 and (private.setting('reposicao_max') #>> '{}')::integer then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;
  -- Ordem de travas (BD-04): par (ator, idem) → produto de resgate.
  v_ant := private.idem_anterior(p_user_id, p_idem, 'restock', v_par);
  if v_ant is not null then
    return v_ant;
  end if;
  perform 1 from public.reward_products w where w.id = p_reward_id for update;
  if not found then
    raise exception 'reward_not_found' using errcode = 'P0002';
  end if;
  update public.reward_products w set estoque_total = w.estoque_total + p_quantidade where w.id = p_reward_id
  returning * into v_w;
  if p_quantidade > (private.setting('reposicao_alerta_acima') #>> '{}')::integer then
    perform private.alertar_gestao(p_user_id, 'estoque_reposto', 'reward_products', p_reward_id::text,
                                   jsonb_build_object('quantidade', p_quantidade, 'total', v_w.estoque_total));
  else
    perform private.audit(p_user_id, 'estoque_reposto', 'reward_products', p_reward_id::text,
                          jsonb_build_object('quantidade', p_quantidade, 'total', v_w.estoque_total));
  end if;
  return private.idem_gravar(p_user_id, p_idem, 'restock', v_par,
                             jsonb_build_object('ok', true, 'id', p_reward_id, 'estoque_total', v_w.estoque_total,
                                                'disponivel', v_w.disponivel, 'estado', v_w.estado));
end
$$;

-- =====================================================================================================================
-- 3. Criar prêmio (G5): o mesmo pedido cria um prêmio só
-- =====================================================================================================================
drop function public.create_reward(uuid, uuid, text, integer, text, numeric, integer, integer);

-- Nasce inativo (ativar é outro passo), com alerta à gestão. `p_ordem` continua opcional (o último argumento).
create function public.create_reward(p_user_id uuid, p_session_id uuid, p_nome text, p_faixa_pontos integer, p_modelo text,
                                     p_valor_mercado numeric, p_estoque_inicial integer, p_idem uuid,
                                     p_ordem integer default 0)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_id  bigint;
  v_par jsonb;
  v_ant jsonb;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_nome is null or p_faixa_pontos is null or p_modelo is null or p_valor_mercado is null or p_estoque_inicial is null
     or not private.premio_valido(p_nome, p_faixa_pontos, p_modelo, p_valor_mercado, coalesce(p_ordem, 0))
     or p_estoque_inicial not between 0 and 1000000 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  -- Os parâmetros como seriam gravados: espaços nas pontas não fazem outro pedido.
  v_par := jsonb_build_object('nome', btrim(p_nome), 'faixa_pontos', p_faixa_pontos, 'modelo', btrim(p_modelo),
                              'valor_mercado', p_valor_mercado, 'estoque_inicial', p_estoque_inicial,
                              'ordem', coalesce(p_ordem, 0));
  -- Ordem de travas (BD-04): só o par (ator, idem); o prêmio novo não trava linha existente.
  v_ant := private.idem_anterior(p_user_id, p_idem, 'create_reward', v_par);
  if v_ant is not null then
    return v_ant;
  end if;
  insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo, ordem)
  values (btrim(p_nome), p_faixa_pontos, btrim(p_modelo), p_valor_mercado, p_estoque_inicial, false, coalesce(p_ordem, 0))
  returning id into v_id;
  perform private.alertar_gestao(p_user_id, 'premio_criado', 'reward_products', v_id::text,
                                 jsonb_build_object('faixa_pontos', p_faixa_pontos, 'estoque_total', p_estoque_inicial));
  return private.idem_gravar(p_user_id, p_idem, 'create_reward', v_par, jsonb_build_object('ok', true, 'id', v_id, 'ativo', false));
end
$$;

-- =====================================================================================================================
-- 4. Quem executa: só o servidor
-- =====================================================================================================================
revoke execute on function
  public.restock(uuid, uuid, bigint, integer, uuid),
  public.create_reward(uuid, uuid, text, integer, text, numeric, integer, uuid, integer)
  from public, anon, authenticated;

grant execute on function
  public.restock(uuid, uuid, bigint, integer, uuid),
  public.create_reward(uuid, uuid, text, integer, text, numeric, integer, uuid, integer)
  to service_role;
