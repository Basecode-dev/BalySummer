-- Faixas só pelo administrador (S-09; decisão do responsável de 04/11/2026, depois da revisão de segurança):
--   1. criar, editar, ativar, desativar e apagar faixas (prêmios) só o administrador = auditor com admin_roles.adm,
--      aal2, TOTP recente e sessão ≤ 8 h (private.eh_adm). Gestão e os demais auditores não editam mais (continuam
--      vendo a lista pelo `estoque listar`); o estoque (`restock`, `adjust_stock`) não muda;
--   2. faixa com brinde concedido (qualquer resgate não cancelado do prêmio) não muda de nome nem de modelo: recusa
--      devolvida `faixa_com_brindes` (o participante já sabe o que ganhou). A pontuação já só muda desativada;
--   3. `faixas_lote` de 500 para 100: a ativação segura a trava consultiva exclusiva das faixas, e as aprovações (que
--      tomam a compartilhada) têm lock_timeout de 2 s;
--   4. "já concedida" passa a ser qualquer resgate não cancelado do mesmo participante e prêmio, inclusive o pedido do
--      fluxo antigo (`origem = 'pedido'`), além de qualquer concessão da faixa (a cancelada não volta sozinha): nenhum
--      brinde em dobro.
--
-- Mesmas assinaturas (`create or replace`): GRANTs, dono e a matriz do 000_invariantes ficam como estão. Toda função
-- trocada continua `security definer`, `search_path = ''`, executável só por `service_role`, com (p_user_id,
-- p_session_id) conferidos no banco, sem auth.uid(). Ordem de travas (BD-04) como na brindes_por_faixa:
--   faixas (consultiva) → perfil → resgate → produto de resgate.

-- =====================================================================================================================
-- 1. Parâmetro
-- =====================================================================================================================
update public.settings
   set valor = '100',
       descricao = 'Concessões retroativas por chamada ao ativar uma faixa (a trava das faixas fica pouco tempo); o '
                   'resto sai nas chamadas seguintes (premios ativar).'
 where chave = 'faixas_lote';

comment on function private.eh_adm(uuid, uuid) is
  'S-09: auditor com o papel válido (private.papel) e admin_roles.adm. Conferidor dos CPFs impedidos e das faixas '
  '(criar, editar, ativar, desativar e apagar).';

-- =====================================================================================================================
-- 2. "Já concedida" (item 4)
-- =====================================================================================================================
-- O participante já tem o brinde desta faixa quando existe resgate dele do mesmo prêmio com
--   `d.origem = 'faixa' or d.status <> 'cancelado'`
-- = uma concessão da faixa (mesmo cancelada: reconceder é decisão da equipe) ou qualquer outro resgate não cancelado
-- (o pedido do fluxo antigo, com débito). A condição vai escrita em cada consulta, não numa função: função com
-- `set search_path` não é expandida pelo planejador, e a retroativa varre os saldos sob a trava exclusiva das faixas.

-- Como na brindes_por_faixa, com a conferência nova. Quem chama travou o perfil (`for update`).
create or replace function private.conceder_faixas(p_user uuid, p_acumulado integer, p_actor uuid)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_enc   text;
  v_hash  text;
  w       record;
  v_disp  integer;
  v_total integer;
  v_n     integer := 0;
begin
  select p.endereco_enc, p.endereco_hash into v_enc, v_hash from public.profiles p where p.id = p_user;
  for w in
    select r.id, r.nome, r.faixa_pontos
      from public.reward_products r
     where r.ativo and r.faixa_pontos <= p_acumulado
       and not exists (select 1 from public.redemptions d
                        where d.user_id = p_user and d.reward_product_id = r.id
                          and (d.origem = 'faixa' or d.status <> 'cancelado'))
     order by r.id
  loop
    perform private.conceder_brinde(p_user, w.id, w.nome, w.faixa_pontos, v_enc, v_hash, p_actor);
    -- Produto de resgate depois do resgate (BD-04), um de cada vez, por id.
    update public.reward_products r set reservado = r.reservado + 1 where r.id = w.id
    returning r.disponivel, r.estoque_total into v_disp, v_total;
    perform private.alertar_estoque_concessao(p_actor, w.id, v_disp + 1, v_disp, v_total);
    v_n := v_n + 1;
  end loop;
  return v_n;
end
$$;

-- =====================================================================================================================
-- 3. Faixas só pelo administrador
-- =====================================================================================================================
-- Criar (G5): como na idempotencia_equipe, só o administrador.
create or replace function public.create_reward(p_user_id uuid, p_session_id uuid, p_nome text, p_faixa_pontos integer,
                                                p_modelo text, p_valor_mercado numeric, p_estoque_inicial integer,
                                                p_idem uuid, p_ordem integer default 0)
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
  if not private.eh_adm(p_user_id, p_session_id) then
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

-- Editar (G6; nulo = não muda; pelo menos um campo). A pontuação só muda com a faixa desativada e nunca usada (como
-- na brindes_por_faixa). Nome e modelo não mudam depois do primeiro brinde não cancelado (`faixa_com_brindes`,
-- devolvido): o participante já recebeu o aviso com o nome. Valor de mercado e ordem continuam editáveis.
create or replace function public.update_reward(p_user_id uuid, p_session_id uuid, p_id bigint, p_nome text,
                                                p_faixa_pontos integer, p_modelo text, p_valor_mercado numeric,
                                                p_ordem integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_w     public.reward_products;
  v_antes jsonb;
  v_depois jsonb;
begin
  if not private.eh_adm(p_user_id, p_session_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if (p_nome is null and p_faixa_pontos is null and p_modelo is null and p_valor_mercado is null and p_ordem is null)
     or not private.premio_valido(p_nome, p_faixa_pontos, p_modelo, p_valor_mercado, p_ordem) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  -- Nome, modelo ou pontuação: a consultiva exclusiva das faixas antes do produto (BD-04). Uma concessão em curso
  -- (aprovação ou ativação) grava o brinde antes de travar o produto; sem esperar por ela, as conferências abaixo não a
  -- veriam, e a faixa mudaria no mesmo instante do primeiro brinde.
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
         ordem = coalesce(p_ordem, w.ordem)
   where w.id = p_id;
  select coalesce(jsonb_object_agg(k.campo, k.antes), '{}'::jsonb), coalesce(jsonb_object_agg(k.campo, k.depois), '{}'::jsonb)
    into v_antes, v_depois
    from (values ('nome', to_jsonb(v_w.nome), to_jsonb(coalesce(btrim(p_nome), v_w.nome))),
                 ('faixa_pontos', to_jsonb(v_w.faixa_pontos), to_jsonb(coalesce(p_faixa_pontos, v_w.faixa_pontos))),
                 ('modelo', to_jsonb(v_w.modelo), to_jsonb(coalesce(btrim(p_modelo), v_w.modelo))),
                 ('valor_mercado', to_jsonb(v_w.valor_mercado), to_jsonb(coalesce(p_valor_mercado, v_w.valor_mercado))),
                 ('ordem', to_jsonb(v_w.ordem), to_jsonb(coalesce(p_ordem, v_w.ordem)))) as k (campo, antes, depois)
   where k.antes is distinct from k.depois;
  if v_antes <> '{}'::jsonb then
    perform private.alertar_gestao(p_user_id, 'premio_editado', 'reward_products', p_id::text,
                                   jsonb_build_object('antes', v_antes, 'depois', v_depois));
  end if;
  return jsonb_build_object('ok', true, 'id', p_id);
end
$$;

-- Ativar e desativar (G7): como na brindes_por_faixa, só o administrador e com a conferência nova de "já concedida".
create or replace function public.set_reward_active(p_user_id uuid, p_session_id uuid, p_id bigint, p_ativo boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_w      public.reward_products;
  v_lote   integer := (private.setting('faixas_lote') #>> '{}')::integer;
  c        record;
  v_enc    text;
  v_hash   text;
  v_n      integer := 0;
  v_restam integer := 0;
  v_disp   integer;
begin
  if not private.eh_adm(p_user_id, p_session_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_ativo is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  -- Consultiva exclusiva: espera as aprovações em curso e segura as novas até o fim desta transação.
  perform pg_advisory_xact_lock(hashtextextended('baly:faixas', 0));
  select * into v_w from public.reward_products w where w.id = p_id;
  if not found then
    raise exception 'reward_not_found' using errcode = 'P0002';
  end if;

  -- Concessão retroativa: quem já tem o acumulado, conta ativa e não impedida, sem o brinde desta faixa. O perfil é
  -- travado antes do produto (BD-04); perfil ocupado fica para a próxima chamada (skip locked; `restantes` avisa).
  if p_ativo then
    for c in
      select p.id
        from public.balances b
        join public.profiles p on p.id = b.user_id
       where b.acumulado >= v_w.faixa_pontos and p.status = 'ativo' and p.anonimizado_em is null
         and not exists (select 1 from private.staff_impedidos i where i.cpf_hash = p.cpf_hash)
         and not exists (select 1 from public.admin_roles r where r.cpf_hash = p.cpf_hash)
         and not exists (select 1 from public.redemptions d
                          where d.user_id = p.id and d.reward_product_id = p_id
                            and (d.origem = 'faixa' or d.status <> 'cancelado'))
       order by p.id
       limit v_lote
    loop
      select p.endereco_enc, p.endereco_hash into v_enc, v_hash
        from public.profiles p
       where p.id = c.id and p.status = 'ativo' and p.anonimizado_em is null
         for update skip locked;
      continue when not found;
      perform private.conceder_brinde(c.id, p_id, v_w.nome, v_w.faixa_pontos, v_enc, v_hash, p_user_id);
      v_n := v_n + 1;
    end loop;
    select count(*)::integer into v_restam
      from public.balances b
      join public.profiles p on p.id = b.user_id
     where b.acumulado >= v_w.faixa_pontos and p.status = 'ativo' and p.anonimizado_em is null
       and not exists (select 1 from private.staff_impedidos i where i.cpf_hash = p.cpf_hash)
       and not exists (select 1 from public.admin_roles r where r.cpf_hash = p.cpf_hash)
       and not exists (select 1 from public.redemptions d
                        where d.user_id = p.id and d.reward_product_id = p_id
                          and (d.origem = 'faixa' or d.status <> 'cancelado'));
  end if;

  -- Produto de resgate por último.
  select * into v_w from public.reward_products w where w.id = p_id for update;
  update public.reward_products w set ativo = p_ativo, reservado = w.reservado + v_n where w.id = p_id
  returning w.disponivel into v_disp;
  if v_w.ativo <> p_ativo then
    perform private.alertar_gestao(p_user_id, case when p_ativo then 'premio_ativado' else 'premio_desativado' end,
                                   'reward_products', p_id::text, jsonb_build_object('ativo', p_ativo));
  end if;
  if v_n > 0 then
    perform private.audit(p_user_id, 'faixa_retroativa', 'reward_products', p_id::text,
                          jsonb_build_object('concedidos', v_n, 'restantes', v_restam));
    perform private.alertar_estoque_concessao(p_user_id, p_id, v_disp + v_n, v_disp, v_w.estoque_total);
  end if;
  return jsonb_build_object('ok', true, 'id', p_id, 'ativo', p_ativo,
                            'retroativos', jsonb_build_object('concedidos', v_n, 'restantes', v_restam));
end
$$;

-- Apagar: como na catalogo_v2 (só a faixa nunca usada), só o administrador.
create or replace function public.delete_reward(p_user_id uuid, p_session_id uuid, p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_w public.reward_products;
begin
  if not private.eh_adm(p_user_id, p_session_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_w from public.reward_products w where w.id = p_id for update;
  if not found then
    raise exception 'reward_not_found' using errcode = 'P0002';
  end if;
  if v_w.reservado > 0 or v_w.entregue > 0 or exists (select 1 from public.redemptions d where d.reward_product_id = p_id) then
    raise exception 'reward_in_use';
  end if;
  delete from public.reward_products w where w.id = p_id;
  perform private.alertar_gestao(p_user_id, 'premio_apagado', 'reward_products', p_id::text,
                                 jsonb_build_object('nome', v_w.nome, 'modelo', v_w.modelo));
  return jsonb_build_object('ok', true, 'id', p_id, 'apagado', true);
end
$$;

-- As quatro de public e a conceder_faixas mantêm dono e GRANTs (create or replace): só service_role executa as de
-- public; a de private, ninguém de fora.
