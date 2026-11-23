-- estoque_por_modelo (23/11/2026, spec S-13; P-323, entrega do contrato até 29/11): o estoque dos ioiôs passa a ser
-- por modelo, comum a todas as faixas que dão ioiô. Decisões do responsável (23/11):
--
--   1. Os modelos começam com estoque zero; a equipe repõe e desconta pela tela e pode criar e remover modelos.
--   2. O ioiô continua reservado na concessão, de um estoque comum a todos os modelos; o modelo é escolhido pela
--      logística na separação, entre os que têm saldo. O sistema não sorteia (regra de ouro 15).
--   3. Modelos iniciais: Tradicional; Melancia; Morango e Pêssego; Cereja; Limão.
--
-- Modelo: `private.reward_models` (interna). `estoque_total` = unidades recebidas; `separado` = unidades já atribuídas a
-- pedidos não cancelados (separados, enviados, entregues e não entregues); `disponivel` = em mãos, sem dono. As faixas
-- de ioiô ganham `reward_products.por_modelo`: o estoque próprio delas deixa de valer (fica guardado, sem uso), e o
-- `reservado` continua contando as concessões não canceladas. O pedido guarda o modelo em `redemptions.reward_model_id`.
-- Estoque comum (`private.estoque_dos_modelos()`): em mãos = Σ disponível; pendentes = pedidos de faixa por modelo ainda
-- sem modelo (disponivel, solicitado, aprovado); restante = em mãos − pendentes.
--
-- As funções que já existem e só ganham um trecho são alteradas pela troca do texto da definição vigente, conferindo
-- que o trecho aparece uma vez só (como a gestao_audita); as pequenas são reescritas inteiras.
set lock_timeout = '5s';

-- =====================================================================================================================
-- 1. Modelos, faixas por modelo e o modelo do pedido
-- =====================================================================================================================
create table private.reward_models (
  id            bigint generated always as identity primary key,
  nome          text not null check (char_length(nome) between 2 and 60 and nome = btrim(nome)),
  estoque_total integer not null default 0 check (estoque_total between 0 and 1000000),
  separado      integer not null default 0 check (separado >= 0),
  disponivel    integer generated always as (estoque_total - separado) stored,
  ativo         boolean not null default true,
  ordem         integer not null default 0,
  created_at    timestamptz not null default now(),
  constraint reward_models_separado_ate_o_total check (separado <= estoque_total)
);
comment on table private.reward_models is
  'Modelos do brinde com estoque comum (os ioiôs, S-13): total recebido, separado (atribuído a pedidos não cancelados) '
  'e disponível (em mãos). Removido depois de usado: desativado. Sem acesso pela API.';
alter table private.reward_models enable row level security;
create unique index reward_models_nome_ativo_uniq on private.reward_models (lower(nome)) where ativo;

insert into private.reward_models (nome, ordem) values
  ('Tradicional', 1), ('Melancia', 2), ('Morango e Pêssego', 3), ('Cereja', 4), ('Limão', 5);

alter table public.reward_products add column por_modelo boolean not null default false;
comment on column public.reward_products.por_modelo is
  'Faixa com estoque por modelo (S-13, os ioiôs): o estoque comum vem de private.reward_models e o próprio não vale.';

alter table public.redemptions add column reward_model_id bigint references private.reward_models (id);
comment on column public.redemptions.reward_model_id is
  'Modelo escolhido pela logística na separação (faixas por modelo, S-13). Fica no histórico, mesmo cancelado.';
create index redemptions_reward_model_idx on public.redemptions (reward_model_id) where reward_model_id is not null;

-- As faixas de ioiô: na produção, "01 ioiô BALY" (30, 60, 90, 120 e 150 pontos).
do $$
declare
  v_n integer;
begin
  update public.reward_products w set por_modelo = true where w.nome ~* 'ioi[oô]' or w.modelo ~* 'ioi[oô]';
  get diagnostics v_n = row_count;
  raise notice 'estoque_por_modelo: % faixa(s) de ioiô marcadas como estoque por modelo', v_n;
end
$$;

-- A reposição dos modelos também é idempotente (P-130).
alter table private.idempotencia drop constraint idempotencia_operacao_check;
alter table private.idempotencia add constraint idempotencia_operacao_check
  check (operacao in ('restock', 'create_reward', 'restock_model'));

-- =====================================================================================================================
-- 2. Estoque comum
-- =====================================================================================================================
create function private.estoque_dos_modelos()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'total', m.total, 'separado', m.separado, 'em_maos', m.em_maos, 'pendentes', p.n, 'restante', m.em_maos - p.n)
    from (select coalesce(sum(x.estoque_total), 0)::integer as total, coalesce(sum(x.separado), 0)::integer as separado,
                 coalesce(sum(x.disponivel), 0)::integer as em_maos
            from private.reward_models x) m,
         (select count(*)::integer as n
            from public.redemptions d
           where d.reward_product_id in (select w.id from public.reward_products w where w.por_modelo)
             and d.status in ('disponivel', 'solicitado', 'aprovado')) p;
$$;
comment on function private.estoque_dos_modelos() is
  'Estoque comum dos modelos (S-13): total, separado, em mãos, pendentes (concedidos ainda sem modelo) e restante.';

-- Troca um trecho da definição vigente de uma função, conferindo que ele aparece exatamente uma vez. Só desta migração.
create function private.s13_trocar(p_funcao regprocedure, p_de text, p_para text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_def text := pg_get_functiondef(p_funcao);
  v_n   integer := (char_length(v_def) - char_length(replace(v_def, p_de, ''))) / char_length(p_de);
begin
  if v_n <> 1 then
    raise exception 'estoque_por_modelo: % tem % ocorrência(s) do trecho (esperada 1): %', p_funcao, v_n, left(p_de, 80);
  end if;
  execute replace(v_def, p_de, p_para);
end
$$;

-- =====================================================================================================================
-- 3. Leitura e cadastro dos modelos (logística, auditor e gestão; ajustar o total: auditor e gestão)
-- =====================================================================================================================
-- Os modelos ativos e os que ainda têm unidade em mãos (um desativado com devolução), e o estoque comum.
create function public.stock_models(p_user_id uuid, p_session_id uuid)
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
  return jsonb_build_object(
    'modelos', (select coalesce(jsonb_agg(jsonb_build_object(
                         'id', m.id, 'nome', m.nome, 'estoque_total', m.estoque_total, 'separado', m.separado,
                         'disponivel', m.disponivel, 'ativo', m.ativo)
                         order by m.ativo desc, m.ordem, m.id), '[]'::jsonb)
                  from private.reward_models m
                 where m.ativo or m.disponivel > 0),
    'estoque', private.estoque_dos_modelos(),
    'faixas', (select coalesce(jsonb_agg(jsonb_build_object('premio_id', w.id, 'nome', w.nome,
                                                            'faixa_pontos', w.faixa_pontos, 'ativo', w.ativo)
                                         order by w.faixa_pontos, w.id), '[]'::jsonb)
                 from public.reward_products w
                where w.por_modelo));
end
$$;

create function public.create_reward_model(p_user_id uuid, p_session_id uuid, p_nome text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_nome text := btrim(regexp_replace(coalesce(p_nome, ''), '\s+', ' ', 'g'));
  v_id   bigint;
begin
  if not private.papel(p_user_id, p_session_id, 'logistica', 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if char_length(v_nome) not between 2 and 60 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  -- Um nome por vez: duas pessoas criando o mesmo modelo ao mesmo tempo não passam juntas.
  perform pg_advisory_xact_lock(hashtextextended('baly:modelos', 0));
  if exists (select 1 from private.reward_models m where m.ativo and lower(m.nome) = lower(v_nome)) then
    raise exception 'model_exists';
  end if;
  insert into private.reward_models (nome, ordem)
  values (v_nome, (select coalesce(max(m.ordem), 0) + 1 from private.reward_models m))
  returning id into v_id;
  perform private.audit(p_user_id, 'modelo_criado', 'reward_models', v_id::text, jsonb_build_object('nome', v_nome));
  return jsonb_build_object('ok', true, 'id', v_id, 'nome', v_nome);
end
$$;

-- Remover: só sem unidade em mãos. Modelo já usado em pedido é desativado (o histórico fica); nunca usado, apagado.
create function public.remove_reward_model(p_user_id uuid, p_session_id uuid, p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_m     private.reward_models;
  v_usado boolean;
begin
  if not private.papel(p_user_id, p_session_id, 'logistica', 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_m from private.reward_models m where m.id = p_id for update;
  if not found or not v_m.ativo then
    raise exception 'model_not_found' using errcode = 'P0002';
  end if;
  if v_m.disponivel > 0 then
    raise exception 'model_has_stock';
  end if;
  v_usado := v_m.separado > 0 or exists (select 1 from public.redemptions d where d.reward_model_id = p_id);
  if v_usado then
    update private.reward_models m set ativo = false where m.id = p_id;
  else
    delete from private.reward_models m where m.id = p_id;
  end if;
  perform private.alertar_gestao(p_user_id, 'modelo_removido', 'reward_models', p_id::text,
                                 jsonb_build_object('nome', v_m.nome, 'desativado', v_usado));
  return jsonb_build_object('ok', true, 'id', p_id, 'removido', case when v_usado then 'desativado' else 'apagado' end);
end
$$;

-- Repor (logística e gestão): soma unidades, idempotente como o `restock`.
create function public.restock_model(p_user_id uuid, p_session_id uuid, p_id bigint, p_quantidade integer, p_idem uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_m   private.reward_models;
  v_par jsonb := jsonb_build_object('modelo_id', p_id, 'quantidade', p_quantidade);
  v_ant jsonb;
begin
  if not private.papel(p_user_id, p_session_id, 'logistica', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_quantidade is null or p_quantidade not between 1 and (private.setting('reposicao_max') #>> '{}')::integer then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;
  v_ant := private.idem_anterior(p_user_id, p_idem, 'restock_model', v_par);
  if v_ant is not null then
    return v_ant;
  end if;
  perform 1 from private.reward_models m where m.id = p_id and m.ativo for update;
  if not found then
    raise exception 'model_not_found' using errcode = 'P0002';
  end if;
  update private.reward_models m set estoque_total = m.estoque_total + p_quantidade where m.id = p_id returning * into v_m;
  if p_quantidade > (private.setting('reposicao_alerta_acima') #>> '{}')::integer then
    perform private.alertar_gestao(p_user_id, 'estoque_reposto', 'reward_models', p_id::text,
                                   jsonb_build_object('quantidade', p_quantidade, 'total', v_m.estoque_total));
  else
    perform private.audit(p_user_id, 'estoque_reposto', 'reward_models', p_id::text,
                          jsonb_build_object('quantidade', p_quantidade, 'total', v_m.estoque_total));
  end if;
  return private.idem_gravar(p_user_id, p_idem, 'restock_model', v_par,
                             jsonb_build_object('ok', true, 'id', p_id, 'estoque_total', v_m.estoque_total,
                                                'disponivel', v_m.disponivel));
end
$$;

-- Ajustar o total (auditor e gestão): para descontar avaria, contagem etc.; nunca abaixo do que já foi separado.
create function public.adjust_model_stock(p_user_id uuid, p_session_id uuid, p_id bigint, p_total integer, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_antes  private.reward_models;
  v_depois private.reward_models;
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
  select * into v_antes from private.reward_models m where m.id = p_id for update;
  if not found then
    raise exception 'model_not_found' using errcode = 'P0002';
  end if;
  if p_total < v_antes.separado then
    raise exception 'stock_below_reserved';
  end if;
  update private.reward_models m set estoque_total = p_total where m.id = p_id returning * into v_depois;
  perform private.alertar_gestao(p_user_id, 'estoque_ajustado', 'reward_models', p_id::text,
                                 jsonb_build_object('antes', v_antes.estoque_total, 'depois', p_total, 'motivo', p_motivo));
  return jsonb_build_object('ok', true, 'id', p_id, 'estoque_total', v_depois.estoque_total,
                            'disponivel', v_depois.disponivel);
end
$$;

-- Remover um modelo gera alerta à gestão (a lista das ações de alerta é fechada).
select private.s13_trocar('private.acoes_de_alerta()'::regprocedure,
  $t$'brinde_nao_entregue', 'brinde_reenvio']::text[];$t$,
  $t$'brinde_nao_entregue', 'brinde_reenvio', 'modelo_removido']::text[];$t$);

-- A auditoria mostra o nome do modelo.
select private.s13_trocar('private.audit_alvo(text, text)'::regprocedure,
  $t$    when p_entidade in ('products', 'settings') then p_entidade_id$t$,
  $t$    when p_entidade = 'reward_models' and p_entidade_id ~ '^[0-9]{1,18}$'
      then (select 'Modelo ' || m.nome from private.reward_models m where m.id = p_entidade_id::bigint)
    when p_entidade in ('products', 'settings') then p_entidade_id$t$);

-- =====================================================================================================================
-- 4. Separação com o modelo (logística)
-- =====================================================================================================================
drop function public.advance_redemption(uuid, uuid, bigint, text);

create function public.advance_redemption(p_user_id uuid, p_session_id uuid, p_id bigint, p_rastreio text default null,
                                          p_modelo_id bigint default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_red        public.redemptions;
  v_dono       uuid;
  v_novo       text;
  v_rastreio   text := nullif(btrim(p_rastreio), '');
  v_por_modelo boolean;
  v_modelo     private.reward_models;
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

  -- S-13: na separação de uma faixa por modelo, o modelo é obrigatório, ativo e com saldo. Travas: perfil → resgate →
  -- modelo. Fora da separação dessas faixas, mandar modelo é entrada inválida.
  select w.por_modelo into v_por_modelo from public.reward_products w where w.id = v_red.reward_product_id;
  if v_novo = 'separado' and v_por_modelo then
    if p_modelo_id is null then
      raise exception 'model_required' using errcode = '22023';
    end if;
    select * into v_modelo from private.reward_models m where m.id = p_modelo_id for update;
    if not found or not v_modelo.ativo then
      raise exception 'model_not_found' using errcode = 'P0002';
    end if;
    if v_modelo.disponivel <= 0 then
      raise exception 'model_out_of_stock';
    end if;
    update private.reward_models m set separado = m.separado + 1 where m.id = p_modelo_id;
  elsif p_modelo_id is not null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  update public.redemptions d
     set status = v_novo, rastreio = coalesce(v_rastreio, d.rastreio),
         reward_model_id = coalesce(v_modelo.id, d.reward_model_id), updated_at = now()
   where d.id = p_id;
  if v_novo = 'entregue' then
    update public.reward_products w set entregue = w.entregue + 1 where w.id = v_red.reward_product_id;
  end if;
  insert into public.redemption_events (redemption_id, user_id, status, por) values (p_id, v_dono, v_novo, p_user_id);
  perform private.audit(p_user_id, 'resgate_avancado', 'redemptions', p_id::text,
                        jsonb_build_object('de', v_red.status, 'para', v_novo)
                        || case when v_modelo.id is null then '{}'::jsonb
                                else jsonb_build_object('modelo', v_modelo.nome) end);
  perform private.notify(v_dono, 'resgate_' || v_novo, case v_novo when 'separado' then 'Seu brinde está sendo separado' when 'enviado' then 'Seu brinde foi enviado' else 'Seu brinde foi entregue' end,
                         v_red.protocolo || coalesce(' · ' || coalesce(v_rastreio, v_red.rastreio), ''));
  -- O modelo só vem na separação de uma faixa por modelo (a resposta dos outros avanços não muda).
  return jsonb_build_object('ok', true, 'id', p_id, 'status', v_novo, 'rastreio', coalesce(v_rastreio, v_red.rastreio))
         || case when v_modelo.id is null then '{}'::jsonb
                 else jsonb_build_object('modelo', jsonb_build_object('id', v_modelo.id, 'nome', v_modelo.nome)) end;
end
$$;

-- =====================================================================================================================
-- 5. Devolução ao modelo: cancelamento e exclusão dos dados (LGPD)
-- =====================================================================================================================
select private.s13_trocar('public.cancel_redemption(uuid, uuid, bigint, text)'::regprocedure,
  $t$  update public.reward_products w set reservado = w.reservado - 1 where w.id = v_red.reward_product_id;$t$,
  $t$  update public.reward_products w set reservado = w.reservado - 1 where w.id = v_red.reward_product_id;
  -- S-13: o pedido já separado devolve a unidade ao modelo.
  update private.reward_models m set separado = m.separado - 1 where m.id = v_red.reward_model_id;$t$);

select private.s13_trocar('public.lgpd_anonymize(uuid, uuid, text)'::regprocedure,
  $t$    select d.id, d.reward_product_id, d.origem, d.pontos
      from public.redemptions d$t$,
  $t$    select d.id, d.reward_product_id, d.origem, d.pontos, d.reward_model_id
      from public.redemptions d$t$);
select private.s13_trocar('public.lgpd_anonymize(uuid, uuid, text)'::regprocedure,
  $t$    update public.reward_products w set reservado = w.reservado - 1 where w.id = v_red.reward_product_id;$t$,
  $t$    update public.reward_products w set reservado = w.reservado - 1 where w.id = v_red.reward_product_id;
    update private.reward_models m set separado = m.separado - 1 where m.id = v_red.reward_model_id;$t$);

-- =====================================================================================================================
-- 6. As faixas por modelo no resto do estoque
-- =====================================================================================================================
-- O estoque próprio da faixa por modelo não vale: repor e ajustar recusam.
select private.s13_trocar('public.adjust_stock(uuid, uuid, bigint, integer, text)'::regprocedure,
  $t$  if p_total < v_antes.reservado then$t$,
  $t$  if v_antes.por_modelo then
    raise exception 'stock_by_model';
  end if;
  if p_total < v_antes.reservado then$t$);
select private.s13_trocar('public.restock(uuid, uuid, bigint, integer, uuid)'::regprocedure,
  $t$  update public.reward_products w set estoque_total = w.estoque_total + p_quantidade where w.id = p_reward_id$t$,
  $t$  if exists (select 1 from public.reward_products w where w.id = p_reward_id and w.por_modelo) then
    raise exception 'stock_by_model';
  end if;
  update public.reward_products w set estoque_total = w.estoque_total + p_quantidade where w.id = p_reward_id$t$);

-- A concessão alerta pelo estoque comum nas faixas por modelo.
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
    select r.id, r.nome, r.faixa_pontos, r.por_modelo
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

select private.s13_trocar('public.set_reward_active(uuid, uuid, bigint, boolean)'::regprocedure,
  $t$    perform private.alertar_estoque_concessao(p_user_id, p_id, v_disp + v_n, v_disp, v_w.estoque_total);$t$,
  $t$    if v_w.por_modelo then
      perform private.alertar_estoque_concessao(p_user_id, p_id, (private.estoque_dos_modelos() ->> 'restante')::integer + v_n,
                                                (private.estoque_dos_modelos() ->> 'restante')::integer,
                                                (private.estoque_dos_modelos() ->> 'em_maos')::integer);
    else
      perform private.alertar_estoque_concessao(p_user_id, p_id, v_disp + v_n, v_disp, v_w.estoque_total);
    end if;$t$);

-- A tela de Estoque sabe quais faixas são por modelo.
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
                   'teve_resgate', exists (select 1 from public.redemptions d where d.reward_product_id = w.id),
                   'por_modelo', w.por_modelo)
                   order by w.faixa_pontos, w.ordem, w.id), '[]'::jsonb)
            from (select * from public.reward_products r order by r.faixa_pontos, r.ordem, r.id limit 500) w);
end
$$;

-- O detalhe da logística: a faixa é por modelo? qual modelo foi separado? e, antes da separação, os modelos com saldo.
select private.s13_trocar('public.redemption_detail_logistics(uuid, uuid, bigint, bigint, integer)'::regprocedure,
  $t$      'premio', (select jsonb_build_object('nome', w.nome, 'modelo', w.modelo)
                   from public.reward_products w where w.id = v_red.reward_product_id),$t$,
  $t$      'premio', (select jsonb_build_object('nome', w.nome, 'modelo', w.modelo)
                   from public.reward_products w where w.id = v_red.reward_product_id),
      'por_modelo', (select w.por_modelo from public.reward_products w where w.id = v_red.reward_product_id),
      'modelo_escolhido', (select jsonb_build_object('id', m.id, 'nome', m.nome)
                             from private.reward_models m where m.id = v_red.reward_model_id),
      'modelos_disponiveis', case when v_red.status = 'aprovado'
                                       and (select w.por_modelo from public.reward_products w
                                             where w.id = v_red.reward_product_id)
                                  then (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'nome', m.nome,
                                                                                     'disponivel', m.disponivel)
                                                                  order by m.ordem, m.id), '[]'::jsonb)
                                          from private.reward_models m where m.ativo and m.disponivel > 0)
                                  else '[]'::jsonb end,$t$);

-- O Resumo mostra o estoque comum nas faixas por modelo; o Painel não as lista no "estoque baixo".
select private.s13_trocar('private.resumo_recalcular_minuto()'::regprocedure,
  $t$                                   'estoque_total', w.estoque_total,
                                   'estoque_restante', w.estoque_total - w.reservado)$t$,
  $t$                                   'por_modelo', w.por_modelo,
                                   'estoque_total', case when w.por_modelo
                                                         then (private.estoque_dos_modelos() ->> 'total')::integer
                                                         else w.estoque_total end,
                                   'estoque_restante', case when w.por_modelo
                                                            then (private.estoque_dos_modelos() ->> 'restante')::integer
                                                            else w.estoque_total - w.reservado end)$t$);
select private.s13_trocar('private.resumo_recalcular_minuto()'::regprocedure,
  $t$w1.estoque_total,
                                         w1.reservado$t$,
  $t$w1.estoque_total,
                                         w1.reservado, w1.por_modelo$t$);
select private.s13_trocar('private.painel_recalcular()'::regprocedure,
  $t$                               where w.ativo and w.disponivel * 100.0 < w.estoque_total * v_pct$t$,
  $t$                               where w.ativo and not w.por_modelo and w.disponivel * 100.0 < w.estoque_total * v_pct$t$);

drop function private.s13_trocar(regprocedure, text, text);

-- =====================================================================================================================
-- 7. Quem executa: só o servidor
-- =====================================================================================================================
revoke execute on function
  public.stock_models(uuid, uuid),
  public.create_reward_model(uuid, uuid, text),
  public.remove_reward_model(uuid, uuid, bigint),
  public.restock_model(uuid, uuid, bigint, integer, uuid),
  public.adjust_model_stock(uuid, uuid, bigint, integer, text),
  public.advance_redemption(uuid, uuid, bigint, text, bigint),
  private.estoque_dos_modelos()
  from public, anon, authenticated;
grant execute on function
  public.stock_models(uuid, uuid),
  public.create_reward_model(uuid, uuid, text),
  public.remove_reward_model(uuid, uuid, bigint),
  public.restock_model(uuid, uuid, bigint, integer, uuid),
  public.adjust_model_stock(uuid, uuid, bigint, integer, text),
  public.advance_redemption(uuid, uuid, bigint, text, bigint)
  to service_role;
