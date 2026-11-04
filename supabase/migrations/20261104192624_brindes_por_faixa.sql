-- Brindes por faixa (S-09, frente R2; regulamento oficial, cláusulas 2.4, 6.6, 6.9, 8, 9 e 10 e Anexo II): teto de
-- 200 pontos por CPF no crédito, concessão automática dos brindes por faixa (uma vez por faixa, sem débito, cumulativa,
-- retroativa ao ativar a faixa), endereço de entrega guardado no perfil, estoque só como controle interno, leituras do
-- participante pelas faixas, prazo de postagem na logística e a lista de CPFs impedidos mantida pelo administrador.
-- Análise: regulamento-x-backend.md (R-15, R-21 a R-27; D1, D2, D6, D9).
--
-- Toda função nova ou trocada é `security definer`, `search_path = ''` e executável só por `service_role`, com
-- (p_user_id ou p_actor, p_session_id) conferidos por private.sessao_valida, private.papel ou private.eh_adm.
-- Ordem fixa de travas (BD-04), com uma trava consultiva antes de tudo nas concessões:
--   faixas (consultiva) → perfil → cupom ou resgate → produto de resgate → saldo → estatísticas.
-- A aprovação toma a consultiva compartilhada (aprovações não se esperam entre si) e trava o perfil `for update` (o
-- acumulado lido para o teto não muda até o fim). Ativar ou desativar uma faixa toma a consultiva exclusiva, e a
-- concessão retroativa trava os perfis (skip locked) antes do produto. Assim, ativar uma faixa e aprovar um cupom ao
-- mesmo tempo nunca deixam o participante sem a concessão: um espera o outro terminar.

-- =====================================================================================================================
-- 1. Parâmetros (só por migração)
-- =====================================================================================================================
-- A frente R1 também insere o teto (recusa no envio): quem chegar primeiro grava, o outro não muda nada.
insert into public.settings (chave, valor, tipo, aceita_nulo, minimo, maximo, inteiro, descricao) values
  ('max_pontos_cpf', '200', 'number', false, 1, 100000, true,
   'Teto de pontos por CPF na campanha inteira (regulamento 2.4, 6.6 e 6.9): o excedente de um cupom se perde.')
on conflict (chave) do nothing;

insert into public.settings (chave, valor, tipo, aceita_nulo, minimo, maximo, inteiro, descricao) values
  ('prazo_postagem_dias', '30', 'number', false, 1, 365, true,
   'Dias corridos para postar o brinde, contados da concessão da faixa (regulamento 4.4 e 9.2).'),
  ('faixas_lote', '500', 'number', false, 1, 5000, true,
   'Concessões retroativas por chamada ao ativar uma faixa; o resto sai nas chamadas seguintes (premios ativar).');

-- =====================================================================================================================
-- 2. Tabelas
-- =====================================================================================================================
-- Cupom: o que foi creditado de fato (o teto corta o excedente, que se perde; regulamento 6.9).
alter table public.receipts
  add column pontos_creditados integer check (pontos_creditados >= 0),
  add constraint receipts_creditados_ate_aprovados check (pontos_creditados is null or pontos_creditados <= pontos_aprovados);
comment on column public.receipts.pontos_creditados is
  'Pontos lançados no livro-razão na aprovação: least(pontos_aprovados, teto − acumulado). Nulo nos aprovados antes da S-09.';

-- Concessão por faixa (origem `faixa`): nasce na aprovação que cruza a faixa, sem débito. `pedido` = o resgate antigo.
alter table public.redemptions
  add column origem text not null default 'pedido' check (origem in ('pedido', 'faixa')),
  add column prazo_postagem_ate timestamptz,
  drop constraint redemptions_status_check,
  add constraint redemptions_status_check
    check (status in ('aguardando_endereco', 'solicitado', 'aprovado', 'separado', 'enviado', 'entregue', 'cancelado')),
  drop constraint redemptions_endereco_para_entrega,
  add constraint redemptions_endereco_para_entrega
    check (entrega <> 'casa' or endereco_enc is not null or status in ('aguardando_endereco', 'cancelado')),
  add constraint redemptions_faixa_com_prazo check (origem <> 'faixa' or prazo_postagem_ate is not null);
comment on column public.redemptions.origem is
  '`faixa`: brinde concedido automaticamente pela faixa (S-09, sem débito). `pedido`: resgate com débito, desligado.';
comment on column public.redemptions.prazo_postagem_ate is
  'Postagem até esta data: concessão + prazo_postagem_dias (regulamento 9.2). Nulo no resgate antigo.';

-- Uma concessão por (participante, faixa) enquanto não cancelada (regulamento 8.2.3). A concessão automática também
-- não refaz a cancelada (ver private.conceder_faixas).
create unique index redemptions_faixa_unica on public.redemptions (user_id, reward_product_id)
  where origem = 'faixa' and status <> 'cancelado';

-- Estoque só como controle interno (D9): falta de estoque nunca recusa o brinde devido (8.2.1). O disponível pode
-- ficar negativo (a logística vê a falta) e sai do alcance do participante e do visitante.
alter table public.reward_products drop constraint reward_products_estoque_nao_negativo;
revoke select (estado) on public.reward_products from anon, authenticated;
revoke select (disponivel) on public.reward_products from authenticated;
comment on table public.reward_products is
  'Faixas de brinde (S-09): concedidas por faixa, sem débito. Estoque só interno: reservado = concessões não canceladas.';

-- Endereço de entrega no perfil (regulamento 9.6), cifrado pelo servidor com a mesma AAD do dono usada nas
-- concessões (`redemptions.endereco_enc:<user_id>`): a cifra é copiada para a concessão sem ser decifrada.
alter table public.profiles
  add column endereco_enc  text check (endereco_enc ~ '^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'
                                       and char_length(endereco_enc) <= 2048),
  add column endereco_hash text check (endereco_hash ~ '^[0-9a-f]{64}$'),
  add column endereco_em   timestamptz,
  add constraint profiles_endereco_completo
    check ((endereco_enc is null) = (endereco_hash is null) and (endereco_enc is null) = (endereco_em is null));
comment on column public.profiles.endereco_enc is
  'Endereço de entrega (AES-256-GCM, AAD redemptions.endereco_enc:<id>). Fora do GRANT; apagado na anonimização.';

-- Administrador (decisão 4 da S-09): auditor com acesso à lista de CPFs impedidos. Só muda no banco.
alter table public.admin_roles add column adm boolean not null default false;
comment on column public.admin_roles.adm is
  'Administrador (S-09): auditor que mantém a lista de CPFs impedidos. Ligado só no banco, sem tela para conceder.';

-- CPFs impedidos pelo painel (D6): o administrador inclui pelo CPF (guardado só como HMAC e mascarado).
alter table private.staff_impedidos
  add column id            bigint generated always as identity,
  add column cpf_mascarado text check (cpf_mascarado ~ '^\*\*\*\.[0-9]{3}\.[0-9]{3}-\*\*$'),
  add column motivo        text check (char_length(motivo) between 10 and 200),
  drop constraint staff_impedidos_origem_check,
  add constraint staff_impedidos_origem_check check (origem in ('baly', 'teste', 'painel')),
  add constraint staff_impedidos_painel_completo
    check (origem <> 'painel' or (cpf_mascarado is not null and motivo is not null and incluido_por is not null));
create unique index staff_impedidos_id_uniq on private.staff_impedidos (id);
comment on table private.staff_impedidos is
  'CPFs (HMAC) impedidos de participar (D6): cadastro recusado (cpf_impedido), aprovação e logística barradas.';

-- =====================================================================================================================
-- 3. Auditoria e alertas: ações novas
-- =====================================================================================================================
create or replace function private.acoes_de_alerta()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['premio_criado', 'premio_editado', 'premio_ativado', 'premio_desativado', 'premio_apagado',
               'produto_ativado', 'produto_desativado', 'pontos_produto_alterados', 'estoque_ajustado',
               'estoque_reposto', 'estoque_baixo', 'resgate_cancelado', 'convite_criado', 'papel_alterado',
               'fator_cadastrado', 'totp_falhas', 'configuracao_alterada', 'conflito_interesse_barrado',
               'teto_decisoes_atingido', 'estoque_insuficiente', 'impedido_adicionado', 'impedido_removido']::text[];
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
    when 'endereco_definido'          then array['brindes_liberados', 'brindes_atualizados']
    when 'resgate_criado'             then array['produto', 'pontos']
    when 'resgate_conferido'          then array['de', 'para']
    when 'resgate_avancado'           then array['de', 'para']
    when 'resgate_cancelado'          then array['de', 'pontos']
    when 'conta_sinalizada'           then array['origem', 'cupons_marcados']
    when 'impedido_adicionado'        then array['ja_cadastrado']
    when 'lgpd_pedido_criado'         then array['tipo']
    when 'termos_aceitos'             then array['regulamento', 'privacidade']
    else array[]::text[]
  end;
$$;

-- Alvo legível do CPF impedido: só o número do registro (IMP-000123), nunca o CPF.
create or replace function private.audit_alvo(p_entidade text, p_entidade_id text)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_entidade_id is null then null
    when p_entidade = 'receipts' and p_entidade_id ~ '^[0-9]{1,18}$' then 'C-' || p_entidade_id
    when p_entidade = 'redemptions' and p_entidade_id ~ '^[0-9]{1,18}$' then 'BALY-2026-' || lpad(p_entidade_id, 6, '0')
    when p_entidade = 'lgpd_requests' and p_entidade_id ~ '^[0-9]{1,18}$' then 'LGPD-' || lpad(p_entidade_id, 6, '0')
    when p_entidade = 'staff_impedidos' and p_entidade_id ~ '^[0-9]{1,18}$' then 'IMP-' || lpad(p_entidade_id, 6, '0')
    when p_entidade = 'reward_products' and p_entidade_id ~ '^[0-9]{1,18}$'
      then (select w.nome from public.reward_products w where w.id = p_entidade_id::bigint)
    when p_entidade in ('products', 'settings') then p_entidade_id
    when p_entidade = 'admin_roles'
         and p_entidade_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then (select r.nome from public.admin_roles r where r.user_id = p_entidade_id::uuid)
  end;
$$;

-- Estoque depois de uma concessão: estoque baixo (uma vez por cruzamento) e falta de estoque (o disponível passou de
-- 0 para negativo: há brinde devido sem unidade).
create function private.alertar_estoque_concessao(p_actor uuid, p_reward bigint, p_disp_antes integer,
                                                  p_disp_depois integer, p_total integer)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform private.alertar_estoque_baixo(p_actor, p_reward, p_disp_antes, p_total, p_disp_depois, p_total);
  if p_disp_antes >= 0 and p_disp_depois < 0 then
    perform private.alertar_gestao(p_actor, 'estoque_insuficiente', 'reward_products', p_reward::text,
                                   jsonb_build_object('disponivel', p_disp_depois, 'total', p_total));
  end if;
end
$$;

-- =====================================================================================================================
-- 4. Concessão do brinde (regulamento 8.1 a 8.9)
-- =====================================================================================================================
-- Uma concessão: `aguardando_endereco` sem endereço no perfil, senão `solicitado` com a cifra e o hash copiados.
-- Quem chama já travou o perfil e atualiza o contador do produto depois (ordem de travas).
create function private.conceder_brinde(p_user uuid, p_reward bigint, p_nome text, p_faixa integer, p_endereco_enc text,
                                        p_endereco_hash text, p_actor uuid)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_status    text := case when p_endereco_enc is null then 'aguardando_endereco' else 'solicitado' end;
  v_dias      integer := (private.setting('prazo_postagem_dias') #>> '{}')::integer;
  v_id        bigint;
  v_protocolo text;
begin
  insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, endereco_enc, endereco_hash,
                                  idempotency_key, origem, prazo_postagem_ate)
  values (p_user, p_reward, p_faixa, v_status, 'casa', p_endereco_enc, p_endereco_hash, gen_random_uuid(), 'faixa',
          now() + make_interval(days => v_dias))
  returning id, protocolo into v_id, v_protocolo;
  insert into public.redemption_events (redemption_id, user_id, status, por) values (v_id, p_user, v_status, p_actor);
  perform private.notify(p_user, 'brinde_concedido', 'Faixa de ' || p_faixa || ' pontos atingida!',
                         case when v_status = 'aguardando_endereco'
                              then 'Você ganhou: ' || p_nome || '. Cadastre o endereço de entrega no seu perfil para recebê-lo.'
                              else 'Você ganhou: ' || p_nome || '. Protocolo ' || v_protocolo || ', postagem em até '
                                   || v_dias || ' dias.' end);
  perform private.audit(p_actor, 'brinde_concedido', 'redemptions', v_id::text,
                        jsonb_build_object('faixa_pontos', p_faixa, 'status', v_status));
  return v_id;
end
$$;

-- Toda faixa ativa até o acumulado que o participante ainda não recebeu (cumulativa: as intermediárias também, 8.2.2).
-- Concessão cancelada não volta sozinha: reconceder é decisão da equipe. Quem chama travou o perfil (`for update`).
create function private.conceder_faixas(p_user uuid, p_acumulado integer, p_actor uuid)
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
                        where d.user_id = p_user and d.reward_product_id = r.id and d.origem = 'faixa')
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
-- 5. Crédito com teto (regulamento 6.6 e 6.9) e a decisão do auditor
-- =====================================================================================================================
-- O retorno muda (de void para jsonb): a assinatura antiga sai com DROP e a review_receipt é trocada abaixo.
drop function private.aprovar_cupom(uuid, bigint, integer, boolean, text);

-- Único ponto de crédito de cupom. Crédito = least(pontos, teto − acumulado); o excedente fica registrado no cupom
-- (pontos_creditados < pontos_aprovados) e se perde. Depois do crédito, as faixas cruzadas viram concessões. Quem
-- chama já travou o perfil (`for update`) e o cupom: o acumulado lido aqui não muda até o fim da transação.
create function private.aprovar_cupom(p_actor uuid, p_id bigint, p_pontos integer, p_corrigido boolean, p_pagina text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_r         public.receipts;
  v_teto      integer := (private.setting('max_pontos_cpf') #>> '{}')::integer;
  v_acumulado integer;
  v_credito   integer;
  v_brindes   integer;
  v_limite    text;
begin
  select coalesce(b.acumulado, 0) into v_acumulado
    from public.receipts r left join public.balances b on b.user_id = r.user_id
   where r.id = p_id;
  v_credito := least(p_pontos, greatest(v_teto - v_acumulado, 0));

  update public.receipts r
     set status = 'aprovado', pontos_aprovados = p_pontos, pontos_creditados = v_credito, corrigido = p_corrigido,
         reviewed_by = p_actor, reviewed_at = now(),
         claimed_by = null, claimed_at = null, claimed_until = null,
         pagina_resultado = coalesce(p_pagina, r.pagina_resultado),
         pagina_por = case when p_pagina is null then r.pagina_por else p_actor end,
         pagina_em = case when p_pagina is null then r.pagina_em else now() end
   where r.id = p_id
  returning * into v_r;

  -- Ordem de travas: as concessões (resgate → produto de resgate) antes do crédito (saldo, pelo gatilho).
  v_brindes := private.conceder_faixas(v_r.user_id, v_acumulado + v_credito, p_actor);
  if v_credito > 0 then
    insert into public.points_ledger (user_id, tipo, valor, receipt_id, created_by)
    values (v_r.user_id, 'credito_cupom', v_credito, p_id, p_actor);
  end if;

  v_limite := case when v_credito = 0 then ' Você já atingiu o limite de ' || v_teto || ' pontos da campanha.'
                   when v_credito < p_pontos then ' Creditados ' || v_credito || ' de ' || p_pontos || ' pontos (limite de '
                                                  || v_teto || ' pontos por CPF).'
                   else '' end;
  perform private.notify(v_r.user_id, 'cupom_aprovado',
                         case when v_credito > 0 then '+' || v_credito || ' pontos confirmados' else 'Cupom validado' end,
                         case when p_corrigido
                              then 'Cupom C-' || p_id || ' validado com correção: ' || p_pontos || ' de '
                                   || v_r.pontos_declarados || ' pontos.'
                              when v_credito = p_pontos then 'Cupom C-' || p_id || ' validado. Seus selos já estão na cartela!'
                              else 'Cupom C-' || p_id || ' validado.' end || v_limite);
  perform private.audit(p_actor, 'cupom_aprovado', 'receipts', p_id::text,
                        jsonb_build_object('pontos', p_pontos, 'creditados', v_credito, 'brindes', v_brindes,
                                           'risco', v_r.risk_score, 'pagina', p_pagina, 'corrigido', p_corrigido));
  return jsonb_build_object('pontos_aprovados', p_pontos, 'pontos_creditados', v_credito, 'brindes_concedidos', v_brindes);
end
$$;

-- A decisão da moderacao_v2 com duas mudanças: aprovar e corrigir tomam a trava consultiva das faixas (compartilhada)
-- e travam o perfil `for update` (o teto é lido sob a trava do perfil); `pontos_creditados` é o crédito de fato.
create or replace function public.review_receipt(p_user_id uuid, p_session_id uuid, p_id bigint, p_decisao text,
                                                 p_reason_id integer default null, p_itens jsonb default null,
                                                 p_pagina text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_motivo   public.rejection_reasons;
  v_dono     uuid;
  v_situacao text;
  v_r        public.receipts;
  v_conf     jsonb;
  v_decisoes integer;
  v_teto     integer := (private.setting('mod_decisoes_hora') #>> '{}')::integer;
  v_pontos   integer;
  v_credito  jsonb;
  v_reenvio  boolean;
begin
  -- 1. Papel (a gestão não audita) e entrada.
  if not private.papel(p_user_id, p_session_id, 'auditor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_decisao is null or p_decisao not in ('aprovar', 'corrigir', 'reprovar')
     or (p_pagina is not null and p_pagina not in ('confere', 'diverge')) then
    raise exception 'invalid_decision' using errcode = '22023';
  end if;
  if p_decisao = 'reprovar' then
    select * into v_motivo from public.rejection_reasons m where m.id = p_reason_id and m.ativo;
    if not found then
      raise exception 'reason_required' using errcode = '22023';
    end if;
  end if;

  -- 2. Travas (BD-04): faixas (consultiva, só no crédito) → perfil do dono → cupom. O perfil é `for update` no crédito
  -- (teto) e quando a decisão sinaliza a conta.
  select r.user_id into v_dono from public.receipts r where r.id = p_id;
  if v_dono is null then
    raise exception 'receipt_not_found' using errcode = 'P0002';
  end if;
  if p_decisao in ('aprovar', 'corrigir') then
    perform pg_advisory_xact_lock_shared(hashtextextended('baly:faixas', 0));
  end if;
  if p_decisao in ('aprovar', 'corrigir') or coalesce(v_motivo.sinaliza_conta, false) then
    select p.status into v_situacao from public.profiles p where p.id = v_dono for update;
  else
    select p.status into v_situacao from public.profiles p where p.id = v_dono for share;
  end if;
  select * into v_r from public.receipts r where r.id = p_id for update;

  -- 3. Estado e reserva.
  if v_r.status <> 'em_analise' then
    raise exception 'receipt_not_pending';
  end if;
  if v_r.claimed_by is distinct from p_user_id or v_r.claimed_until is null or v_r.claimed_until <= now() then
    raise exception 'receipt_not_claimed';
  end if;

  -- 4. Conflito de interesse (devolvido e registrado).
  v_conf := private.barrar_conflito(p_user_id, p_id, v_dono, 'decidir');
  if v_conf is not null then
    return v_conf;
  end if;

  -- 5. Teto de decisões na última hora (devolvido e registrado; o alerta sai uma vez por hora).
  v_decisoes := private.decisoes_na_hora(p_user_id);
  if v_decisoes >= v_teto then
    if private.contar('alerta_teto:' || p_user_id::text, 1, interval '1 hour') then
      perform private.alertar_gestao(p_user_id, 'teto_decisoes_atingido', 'receipts', p_id::text,
                                     jsonb_build_object('decisoes', v_decisoes, 'teto', v_teto));
    else
      perform private.audit(p_user_id, 'teto_decisoes_atingido', 'receipts', p_id::text,
                            jsonb_build_object('decisoes', v_decisoes, 'teto', v_teto));
    end if;
    return jsonb_build_object('ok', false, 'motivo', 'decision_cap');
  end if;

  -- 6. Foto vista pelo auditor desde o início da reserva.
  if not exists (select 1 from private.photo_views v
                  where v.receipt_id = p_id and v.staff_id = p_user_id and v.at >= v_r.claimed_at) then
    raise exception 'photo_not_viewed';
  end if;

  -- 7 e 8. Aprovar e corrigir (crédito com teto e concessão das faixas cruzadas).
  if p_decisao in ('aprovar', 'corrigir') then
    if v_situacao is distinct from 'ativo' then
      raise exception 'owner_restricted' using errcode = '42501';
    end if;
    if private.conta_impedida(v_dono) then
      raise exception 'owner_impeded' using errcode = '42501';
    end if;
    if p_pagina = 'diverge' or (v_r.pagina_obrigatoria and p_pagina is distinct from 'confere') then
      raise exception 'page_pending';
    end if;
    v_pontos := case when p_decisao = 'aprovar' then v_r.pontos_declarados
                     else private.corrigir_itens(p_id, p_itens, v_r.pontos_declarados) end;
    v_credito := private.aprovar_cupom(p_user_id, p_id, v_pontos, p_decisao = 'corrigir', p_pagina);
    return jsonb_build_object('ok', true, 'id', p_id, 'status', 'aprovado',
                              'pontos_creditados', (v_credito ->> 'pontos_creditados')::integer,
                              'corrigido', p_decisao = 'corrigir');
  end if;

  -- 9. Reprovar. Só "Foto ilegível" libera a chave, e nunca num reenvio (S-04).
  v_reenvio := v_motivo.permite_reenvio and v_r.reenvio_de is null;
  update public.receipts r
     set status = 'reprovado', rejection_reason_id = v_motivo.id, reviewed_by = p_user_id, reviewed_at = now(),
         bloqueia_chave = not v_reenvio,
         claimed_by = null, claimed_at = null, claimed_until = null,
         pagina_resultado = coalesce(p_pagina, r.pagina_resultado),
         pagina_por = case when p_pagina is null then r.pagina_por else p_user_id end,
         pagina_em = case when p_pagina is null then r.pagina_em else now() end
   where r.id = p_id;
  if v_motivo.sinaliza_conta then
    perform private.sinalizar_conta(v_dono);
  end if;
  -- O aviso nunca cita a sinalização (§4.4).
  perform private.notify(v_dono, 'cupom_reprovado', 'Cupom reprovado', v_motivo.texto);
  perform private.audit(p_user_id, 'cupom_reprovado', 'receipts', p_id::text,
                        jsonb_build_object('motivo', v_motivo.id, 'risco', v_r.risk_score, 'pagina', p_pagina,
                                           'sinaliza_conta', v_motivo.sinaliza_conta));
  return jsonb_build_object('ok', true, 'id', p_id, 'status', 'reprovado', 'permite_reenvio', v_reenvio);
end
$$;

-- =====================================================================================================================
-- 6. Faixas: ativar concede retroativamente (em lote); a faixa só muda de pontos desativada e nunca usada
-- =====================================================================================================================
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
  if not private.papel(p_user_id, p_session_id, 'auditor', 'gestao') then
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

  -- Concessão retroativa: quem já tem o acumulado, conta ativa e não impedida, sem concessão desta faixa. O perfil é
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
                          where d.user_id = p.id and d.reward_product_id = p_id and d.origem = 'faixa')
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
                        where d.user_id = p.id and d.reward_product_id = p_id and d.origem = 'faixa');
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

-- Editar (nulo = não muda; pelo menos um campo). A faixa só muda desativada (ativa, mudar os pontos deixaria quem já
-- tem o acumulado novo sem a concessão retroativa: desative, edite e ative de novo) e se nunca teve resgate.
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
  if not private.papel(p_user_id, p_session_id, 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if (p_nome is null and p_faixa_pontos is null and p_modelo is null and p_valor_mercado is null and p_ordem is null)
     or not private.premio_valido(p_nome, p_faixa_pontos, p_modelo, p_valor_mercado, p_ordem) then
    raise exception 'invalid_input' using errcode = '22023';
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

-- =====================================================================================================================
-- 7. Resgate pedido desligado (regulamento 8.1), cancelamento e leituras da logística
-- =====================================================================================================================
-- Mesma assinatura (o serviço e a matriz continuam achando a função): confere a sessão e recusa sempre.
create or replace function public.redeem(p_user_id uuid, p_session_id uuid, p_reward_id bigint, p_idem uuid,
                                         p_endereco_enc text, p_endereco_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  -- Os pontos só identificam as faixas: não há pedido de resgate nem débito (S-09; regulamento 8.1 e 8.8).
  raise exception 'resgate_desativado';
end
$$;

-- `logistica cancelar` (L5): de aguardando_endereco, solicitado, aprovado ou separado, com motivo de 10 a 200
-- caracteres (fora da auditoria). O brinde da faixa não tem débito: nada volta ao livro-razão; o resgate antigo
-- (`pedido`) ainda devolve os pontos. O estoque reservado volta; alerta à gestão. Funciona com a conta sinalizada.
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
  v_devolvidos integer := 0;
begin
  if not private.papel(p_user_id, p_session_id, 'logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_motivo is null or char_length(v_motivo) not between 10 and 200 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  -- Travas: resgate → produto de resgate → saldo (gatilho do livro-razão, só no resgate antigo).
  select * into v_red from public.redemptions d where d.id = p_id for update;
  if not found then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  if v_red.status not in ('aguardando_endereco', 'solicitado', 'aprovado', 'separado') then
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

-- Atrasado: postagem vencida em estado que depende da logística (o que espera o endereço depende do participante).
create function private.postagem_atrasada(p_status text, p_prazo timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(p_status in ('solicitado', 'aprovado', 'separado') and p_prazo < now(), false);
$$;

-- `logistica listar` (L1; logística e gestão): com a origem, o prazo de postagem e `atrasado`; filtro também por
-- `aguardando_endereco`. Sem endereço; nome completo só para o serviço abreviar. Keyset por id (crescente nos abertos).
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
  v_asc    boolean := coalesce(p_status in ('aguardando_endereco', 'solicitado', 'aprovado', 'separado', 'enviado'), false);
  v_id     bigint;
  v_itens  jsonb;
  v_total  integer;
begin
  if not private.papel(p_user_id, p_session_id, 'logistica', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if (p_status is not null
      and p_status not in ('aguardando_endereco', 'solicitado', 'aprovado', 'separado', 'enviado', 'entregue', 'cancelado'))
     or (p_protocolo is not null and p_protocolo !~ '^BALY-2026-[0-9]{6,12}$') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  v_id := case when p_protocolo is null then null else substr(p_protocolo, 11)::bigint end;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'protocolo', x.protocolo, 'participante', x.nome, 'premio', jsonb_build_object('modelo', x.modelo),
           'em', x.created_at, 'status', x.status, 'rastreio', x.rastreio, 'origem', x.origem,
           'prazo_postagem_ate', x.prazo_postagem_ate, 'atrasado', private.postagem_atrasada(x.status, x.prazo_postagem_ate))
           order by case when v_asc then x.id end, x.id desc), '[]'::jsonb),
         count(*)
    into v_itens, v_total
    from (select d.id, d.protocolo, d.created_at, d.status, d.rastreio, d.origem, d.prazo_postagem_ate, p.nome, w.modelo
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

-- `logistica ver` (L2; só logística): como na resgate_v2, mais a origem, o prazo de postagem e `atrasado`. O
-- brinde que espera o endereço vem sem cifra (o serviço devolve `endereco: null`).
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
      'entrega', v_red.entrega, 'rastreio', v_red.rastreio, 'origem', v_red.origem,
      'prazo_postagem_ate', v_red.prazo_postagem_ate,
      'atrasado', private.postagem_atrasada(v_red.status, v_red.prazo_postagem_ate),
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
-- 8. Endereço de entrega no perfil (regulamento 9.6)
-- =====================================================================================================================
-- `conta endereco` (ler): a cifra e o id (AAD) só para o serviço decifrar e mascarar.
create function public.profile_address(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_enc text;
  v_em  timestamptz;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select p.endereco_enc, p.endereco_em into v_enc, v_em
    from public.profiles p where p.id = p_user_id and p.anonimizado_em is null;
  if not found then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  return jsonb_build_object('endereco_enc', v_enc, 'atualizado_em', v_em);
end
$$;

-- `conta endereco definir`: o servidor já conferiu a senha e cifrou o endereço (AAD do dono) e o HMAC. Grava no
-- perfil; os brindes que esperavam o endereço passam a `solicitado` com ele; os `solicitado` (ainda não conferidos
-- pela logística) recebem o endereço novo; de `aprovado` em diante, nada muda.
create function public.set_profile_address(p_user_id uuid, p_session_id uuid, p_endereco_enc text, p_endereco_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_status      text;
  v_em          timestamptz := now();
  v_atualizados integer;
  v_liberados   integer;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_endereco_enc is null or p_endereco_hash is null then
    raise exception 'address_required' using errcode = '22023';
  end if;
  if p_endereco_enc !~ '^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$' or char_length(p_endereco_enc) > 2048
     or p_endereco_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  -- Travas (BD-04): perfil → resgates.
  select p.status into v_status from public.profiles p where p.id = p_user_id and p.anonimizado_em is null for update;
  if v_status is null then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  if v_status = 'bloqueado' then
    raise exception 'account_blocked' using errcode = '42501';
  end if;

  update public.profiles p
     set endereco_enc = p_endereco_enc, endereco_hash = p_endereco_hash, endereco_em = v_em
   where p.id = p_user_id;
  update public.redemptions d
     set endereco_enc = p_endereco_enc, endereco_hash = p_endereco_hash, updated_at = v_em
   where d.user_id = p_user_id and d.origem = 'faixa' and d.status = 'solicitado';
  get diagnostics v_atualizados = row_count;
  with liberadas as (
    update public.redemptions d
       set status = 'solicitado', endereco_enc = p_endereco_enc, endereco_hash = p_endereco_hash, updated_at = v_em
     where d.user_id = p_user_id and d.origem = 'faixa' and d.status = 'aguardando_endereco'
    returning d.id
  ), eventos as (
    insert into public.redemption_events (redemption_id, user_id, status, por)
    select l.id, p_user_id, 'solicitado', p_user_id from liberadas l
    returning 1
  )
  select count(*)::integer into v_liberados from eventos;

  perform private.audit(p_user_id, 'endereco_definido', 'profiles', p_user_id::text,
                        jsonb_build_object('brindes_liberados', v_liberados, 'brindes_atualizados', v_atualizados));
  return jsonb_build_object('ok', true, 'atualizado_em', v_em, 'brindes_liberados', v_liberados,
                            'brindes_atualizados', v_atualizados);
end
$$;

-- =====================================================================================================================
-- 9. Leituras do participante pelas faixas (sem saldo depois, sem estoque)
-- =====================================================================================================================
-- Faixas ativas (e as desativadas em que o participante já tem brinde), cada uma com o último brinde dele.
create function private.faixas_do_participante(p_user uuid, p_acumulado integer)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', w.id, 'nome', w.nome, 'modelo', w.modelo, 'faixa_pontos', w.faixa_pontos, 'imagem_url', null,
           'atingida', w.faixa_pontos <= p_acumulado,
           'brinde', (select jsonb_build_object('protocolo', d.protocolo, 'status', d.status,
                                                'prazo_postagem_ate', d.prazo_postagem_ate)
                        from public.redemptions d
                       where d.user_id = p_user and d.reward_product_id = w.id and d.origem = 'faixa'
                       order by d.id desc
                       limit 1))
           order by w.faixa_pontos, w.ordem, w.id), '[]'::jsonb)
    from (select r.id, r.nome, r.modelo, r.faixa_pontos, r.ordem
            from public.reward_products r
           where r.ativo
              or exists (select 1 from public.redemptions d
                          where d.user_id = p_user and d.reward_product_id = r.id and d.origem = 'faixa')
           order by r.faixa_pontos, r.ordem, r.id
           limit 50) w;
$$;

-- Acumulado mostrado (nunca acima do teto) e o teto vigente.
create function private.acumulado_do_participante(p_user uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select least(greatest(coalesce((select b.acumulado from public.balances b where b.user_id = p_user), 0), 0),
               (private.setting('max_pontos_cpf') #>> '{}')::integer);
$$;

-- `cartela` (S-09): acumulado até o teto, pontos perdidos pelo teto, em análise, as faixas com o brinde de cada uma,
-- a próxima faixa e os 5 últimos movimentos (cupons com o crédito de fato; brindes sem pontos).
create or replace function public.cartela(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_acumulado integer;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_user_id and p.anonimizado_em is null) then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  v_acumulado := private.acumulado_do_participante(p_user_id);

  return jsonb_build_object(
    'acumulado', v_acumulado,
    'teto', (private.setting('max_pontos_cpf') #>> '{}')::integer,
    'pontos_perdidos', (select coalesce(sum(r.pontos_aprovados - r.pontos_creditados), 0) from public.receipts r
                         where r.user_id = p_user_id and r.status = 'aprovado' and r.pontos_creditados is not null),
    'em_analise', (select coalesce(sum(r.pontos_declarados), 0) from public.receipts r
                    where r.user_id = p_user_id and r.status = 'em_analise'),
    'faixas', private.faixas_do_participante(p_user_id, v_acumulado),
    'proxima_faixa', (select jsonb_build_object('id', w.id, 'nome', w.nome, 'faixa_pontos', w.faixa_pontos,
                                                'faltam', w.faixa_pontos - v_acumulado)
                        from public.reward_products w
                       where w.ativo and w.faixa_pontos > v_acumulado
                       order by w.faixa_pontos, w.ordem, w.id
                       limit 1),
    'atividade', (select coalesce(jsonb_agg(a.item order by a.em desc, a.ordem), '[]'::jsonb)
                    from (select x.item, x.em, x.ordem
                            from (select jsonb_build_object('tipo', 'cupom', 'status', r.status, 'em', r.created_at,
                                                            'cnpj', r.cnpj, 'loja', private.nome_loja(r.cnpj) -> 'loja',
                                                            'pontos', case r.status
                                                                        when 'aprovado' then coalesce(r.pontos_creditados,
                                                                                                      r.pontos_aprovados, 0)
                                                                        when 'em_analise' then r.pontos_declarados
                                                                        else 0 end) as item,
                                         r.created_at as em, 1 as ordem
                                    from (select q.* from public.receipts q where q.user_id = p_user_id
                                           order by q.created_at desc limit 5) r
                                  union all
                                  select jsonb_build_object('tipo', 'brinde', 'status', d.status, 'em', d.created_at,
                                                            'nome', w.nome,
                                                            'pontos', case when d.origem = 'pedido' and d.status <> 'cancelado'
                                                                           then -d.pontos else 0 end),
                                         d.created_at, 2
                                    from (select e.* from public.redemptions e where e.user_id = p_user_id
                                           order by e.created_at desc limit 5) d
                                    join public.reward_products w on w.id = d.reward_product_id) x
                           order by x.em desc, x.ordem
                           limit 5) a));
end
$$;

-- `premios listar` logado (S-09): as faixas, com atingida e o brinde do participante; nunca o estoque.
create or replace function public.premios_logado(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  return private.faixas_do_participante(p_user_id, private.acumulado_do_participante(p_user_id));
end
$$;

-- `historico resgates` (S-09): os brindes (e os resgates antigos) com a origem, a faixa, o prazo de postagem e a linha
-- do tempo; sem endereço, hash, chave de idempotência nem motivo interno.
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
           'premio', jsonb_build_object('nome', w.nome, 'modelo', w.modelo, 'imagem_url', null),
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

-- `conta resumo` (A1): os pontos do cabeçalho passam a ser o acumulado até o teto (não há débito; S-09).
create or replace function public.account_summary(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_nome text;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select p.nome into v_nome from public.profiles p where p.id = p_user_id and p.anonimizado_em is null;
  if not found then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'nome', v_nome,
    'saldo', private.acumulado_do_participante(p_user_id),
    'nao_lidas', (select count(*) from public.notifications n where n.user_id = p_user_id and not n.lida),
    'em_analise', (select coalesce(sum(r.pontos_declarados), 0) from public.receipts r
                    where r.user_id = p_user_id and r.status = 'em_analise'),
    'total_cupons', (select count(*) from public.receipts r where r.user_id = p_user_id),
    'total_resgates', (select count(*) from public.redemptions d where d.user_id = p_user_id),
    'termos_pendentes', private.termos_pendentes(p_user_id));
end
$$;

-- =====================================================================================================================
-- 10. Administrador e CPFs impedidos (decisão 4 da S-09; D6)
-- =====================================================================================================================
-- Administrador: papel auditor válido (ativado, não revogado, sessão ≤ 8 h, aal2, TOTP recente) e `adm`.
create function private.eh_adm(p_uid uuid, p_sid uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(private.sessao_valida(p_uid, p_sid)
                  and private.papel(p_uid, p_sid, 'auditor')
                  and exists (select 1 from public.admin_roles r
                               where r.user_id = p_uid and r.adm and r.papel = 'auditor'
                                 and r.ativado_em is not null and r.revogado_em is null), false);
$$;
comment on function private.eh_adm(uuid, uuid) is
  'S-09: auditor com o papel válido (private.papel) e admin_roles.adm. Conferidor das funções dos CPFs impedidos.';

-- `admin eu` com `adm` e, para o administrador com o papel válido, a tela `impedidos`.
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
                           when v_adm then private.telas_do_papel(v_r.papel) || array['impedidos']
                           else private.telas_do_papel(v_r.papel) end));
end
$$;

-- `admin impedidos listar`: só o mascarado (nunca o HMAC), o motivo, quando e por quem. Keyset por id decrescente.
create function public.impedidos_list(p_actor uuid, p_session_id uuid, p_cursor bigint, p_limite integer)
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
  if not private.eh_adm(p_actor, p_session_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'cpf', x.cpf_mascarado, 'motivo', x.motivo, 'origem', x.origem,
                                               'criado_em', x.incluido_em, 'criado_por', x.nome)
                            order by x.id desc), '[]'::jsonb),
         count(*)
    into v_itens, v_total
    from (select i.id, i.cpf_mascarado, i.motivo, i.origem, i.incluido_em, r.nome
            from private.staff_impedidos i
            left join public.admin_roles r on r.user_id = i.incluido_por
           where p_cursor is null or i.id < p_cursor
           order by i.id desc
           limit v_limite) x;
  return jsonb_build_object(
    'itens', v_itens,
    'proximo', case when v_total = v_limite then (v_itens -> (v_total - 1) ->> 'id')::bigint end);
end
$$;

-- `admin impedidos adicionar`: o servidor validou o CPF e manda só o HMAC e o mascarado. Já na lista:
-- `cpf_already_impeded`. `ja_cadastrado` avisa que já existe conta de participante com esse CPF (a conta passa a ser
-- impedida: a aprovação e a logística a barram). Alerta à gestão, sem o CPF.
create function public.impedido_add(p_actor uuid, p_session_id uuid, p_cpf_hash text, p_cpf_mascarado text, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_motivo text := btrim(p_motivo);
  v_id     bigint;
  v_ja     boolean;
begin
  if not private.eh_adm(p_actor, p_session_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_cpf_hash is null or p_cpf_hash !~ '^[0-9a-f]{64}$'
     or p_cpf_mascarado is null or p_cpf_mascarado !~ '^\*\*\*\.[0-9]{3}\.[0-9]{3}-\*\*$' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if v_motivo is null or char_length(v_motivo) not between 10 and 200 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  begin
    insert into private.staff_impedidos (cpf_hash, origem, incluido_por, cpf_mascarado, motivo)
    values (p_cpf_hash, 'painel', p_actor, p_cpf_mascarado, v_motivo)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'cpf_already_impeded';
  end;
  v_ja := exists (select 1 from public.profiles p where p.cpf_hash = p_cpf_hash);
  perform private.alertar_gestao(p_actor, 'impedido_adicionado', 'staff_impedidos', v_id::text,
                                 jsonb_build_object('ja_cadastrado', v_ja));
  return jsonb_build_object('ok', true, 'id', v_id, 'ja_cadastrado', v_ja);
end
$$;

-- `admin impedidos remover`: apaga o registro (o HMAC sai junto); fica o alerta à gestão, sem o CPF.
create function public.impedido_remove(p_actor uuid, p_session_id uuid, p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if not private.eh_adm(p_actor, p_session_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from private.staff_impedidos i where i.id = p_id returning i.id into v_id;
  if v_id is null then
    raise exception 'impeded_not_found' using errcode = 'P0002';
  end if;
  perform private.alertar_gestao(p_actor, 'impedido_removido', 'staff_impedidos', v_id::text, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'id', v_id);
end
$$;

-- =====================================================================================================================
-- 11. LGPD: o endereço do perfil entra na exportação e sai na anonimização
-- =====================================================================================================================
create or replace function private.lgpd_dados_titular(p_user uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'perfil', (select jsonb_build_object('nome', p.nome, 'cpf_enc', p.cpf_enc, 'nascimento', p.nascimento,
                                         'telefone_enc', p.telefone_enc, 'uf', p.uf, 'email', u.email,
                                         'email_confirmado_em', u.email_confirmed_at, 'criado_em', p.created_at,
                                         'endereco_enc', p.endereco_enc, 'endereco_em', p.endereco_em,
                                         'anonimizado_em', p.anonimizado_em)
                 from public.profiles p left join auth.users u on u.id = p.id
                where p.id = p_user),
    'consentimentos', (select coalesce(jsonb_agg(jsonb_build_object('tipo', c.tipo, 'versao', c.versao,
                                                                    'concedido', c.concedido, 'em', c.at)
                                                 order by c.id), '[]'::jsonb)
                         from public.consents c where c.user_id = p_user),
    'cupons', (select coalesce(jsonb_agg(jsonb_build_object(
                         'protocolo', 'C-' || r.id, 'chave', r.access_key, 'cnpj', r.cnpj, 'uf', r.uf,
                         'emissao', substr(r.emitido_aamm, 3, 2) || '/20' || substr(r.emitido_aamm, 1, 2),
                         'status', r.status, 'pontos_declarados', r.pontos_declarados,
                         'pontos_aprovados', r.pontos_aprovados, 'pontos_creditados', r.pontos_creditados,
                         'corrigido', r.corrigido,
                         'motivo_reprovacao', m.texto, 'reenvio_de', 'C-' || r.reenvio_de,
                         'enviado_em', r.created_at, 'decidido_em', r.reviewed_at,
                         'itens', (select coalesce(jsonb_agg(jsonb_build_object(
                                            'sku', i.sku, 'produto', pr.nome, 'qtd', i.qtd, 'qtd_aprovada', i.qtd_aprovada,
                                            'pontos_unit', i.pontos_unit, 'pontos', i.pontos) order by i.id), '[]'::jsonb)
                                     from public.receipt_items i join public.products pr on pr.sku = i.sku
                                    where i.receipt_id = r.id))
                       order by r.id), '[]'::jsonb)
                 from public.receipts r left join public.rejection_reasons m on m.id = r.rejection_reason_id
                where r.user_id = p_user),
    'pontos', (select coalesce(jsonb_agg(jsonb_build_object('tipo', l.tipo, 'valor', l.valor, 'cupom', 'C-' || l.receipt_id,
                                                            'resgate', d.protocolo, 'em', l.created_at)
                                         order by l.id), '[]'::jsonb)
                 from public.points_ledger l left join public.redemptions d on d.id = l.redemption_id
                where l.user_id = p_user),
    'saldo', (select jsonb_build_object('saldo', coalesce(b.saldo, 0), 'acumulado', coalesce(b.acumulado, 0),
                                        'resgatado', coalesce(b.resgatado, 0))
                from (select 1) um left join public.balances b on b.user_id = p_user),
    'resgates', (select coalesce(jsonb_agg(jsonb_build_object(
                           'protocolo', d.protocolo, 'origem', d.origem,
                           'premio', jsonb_build_object('nome', w.nome, 'modelo', w.modelo),
                           'pontos', d.pontos, 'status', d.status, 'entrega', d.entrega, 'endereco_enc', d.endereco_enc,
                           'rastreio', d.rastreio, 'prazo_postagem_ate', d.prazo_postagem_ate,
                           'criado_em', d.created_at, 'atualizado_em', d.updated_at,
                           'eventos', (select coalesce(jsonb_agg(jsonb_build_object('status', e.status, 'em', e.at)
                                                                 order by e.id), '[]'::jsonb)
                                         from public.redemption_events e where e.redemption_id = d.id))
                         order by d.id), '[]'::jsonb)
                   from public.redemptions d join public.reward_products w on w.id = d.reward_product_id
                  where d.user_id = p_user),
    'avisos', (select coalesce(jsonb_agg(jsonb_build_object('tipo', n.tipo, 'titulo', n.titulo, 'texto', n.texto,
                                                            'lida', n.lida, 'em', n.created_at)
                                         order by n.id), '[]'::jsonb)
                 from public.notifications n where n.user_id = p_user),
    'acessos', (select coalesce(jsonb_agg(jsonb_build_object('em', a.ocorrido_em, 'fuso', a.fuso, 'rota', a.rota,
                                                             'ip_enc', a.ip_enc)
                                          order by a.id), '[]'::jsonb)
                  from private.access_logs a where a.user_id = p_user),
    'pedidos_lgpd', (select coalesce(jsonb_agg(jsonb_build_object('protocolo', q.protocolo, 'tipo', q.tipo,
                                                                  'status', q.status, 'em', q.at,
                                                                  'executado_em', q.executado_em)
                                               order by q.id), '[]'::jsonb)
                       from public.lgpd_requests q where q.user_id = p_user));
$$;

-- Anonimização: o brinde que espera o endereço também conta como em andamento (a equipe resolve antes, com motivo), e
-- o endereço do perfil é apagado com os outros dados pessoais.
create or replace function public.lgpd_anonymize(p_actor uuid, p_session_id uuid, p_protocolo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_id       bigint;
  v_titular  uuid;
  v_situacao text;
  v_pedido   public.lgpd_requests;
begin
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_id := private.lgpd_pedido_id(p_protocolo);
  select r.user_id into v_titular from public.lgpd_requests r where r.id = v_id and r.protocolo = p_protocolo;
  if v_titular is null then
    raise exception 'lgpd_request_not_found' using errcode = 'P0002';
  end if;

  -- Travas: perfil (for update: o resgate e o envio de cupom travam o perfil antes de gravar) → pedido.
  select p.status into v_situacao from public.profiles p where p.id = v_titular for update;
  select * into v_pedido from public.lgpd_requests r where r.id = v_id for update;
  if v_pedido.tipo <> 'exclusao' then
    raise exception 'lgpd_wrong_type';
  end if;
  if v_pedido.status <> 'pendente' then
    -- Já atendido: nada muda. O id volta para o serviço refazer o passo do Auth, se ele tiver falhado.
    perform private.audit(p_actor, 'lgpd_anonimizado_repetido', 'lgpd_requests', v_id::text, '{}'::jsonb);
    return jsonb_build_object('ok', true, 'protocolo', v_pedido.protocolo, 'user_id', v_titular, 'repetido', true);
  end if;

  -- Recusas (o pedido continua pendente; nada muda). Sinalizada = caso de fraude aberto (LGPD-11).
  if v_situacao = 'sinalizado' then
    raise exception 'account_flagged' using errcode = '42501';
  end if;
  if v_situacao <> 'ativo' then
    raise exception 'account_blocked' using errcode = '42501';
  end if;
  if exists (select 1 from public.redemptions d
              where d.user_id = v_titular
                and d.status in ('aguardando_endereco', 'solicitado', 'aprovado', 'separado', 'enviado')) then
    raise exception 'redemption_pending';
  end if;
  -- Prêmio entregue: nome e CPF podem ser exigidos para o registro fiscal (LGPD-12), que ainda não existe à parte.
  if exists (select 1 from public.redemptions d where d.user_id = v_titular and d.status = 'entregue') then
    raise exception 'redemption_delivered';
  end if;
  if exists (select 1 from public.receipts r where r.user_id = v_titular and r.status = 'em_analise') then
    raise exception 'receipt_pending';
  end if;

  -- Dados pessoais do perfil apagados (inclusive o endereço de entrega). O HMAC do CPF fica: mantém a regra de um
  -- cadastro por CPF e liga os cupons guardados à mesma pessoa. Bloqueada: o resgate e a moderação recusam a conta.
  update public.profiles p
     set nome = null, cpf_enc = null, nascimento = null, telefone_enc = null, uf = null,
         cpf_verificado_em = null, cpf_verificacao = null,
         endereco_enc = null, endereco_hash = null, endereco_em = null,
         status = 'bloqueado', anonimizado_em = now()
   where p.id = v_titular;
  -- Sessões encerradas no banco: nenhuma função D34 aceita mais o token de antes (private.sessao_valida).
  delete from auth.sessions s where s.user_id = v_titular;
  update public.lgpd_requests r set status = 'executado', executado_por = p_actor, executado_em = now() where r.id = v_id;
  perform private.audit(p_actor, 'lgpd_anonimizado', 'lgpd_requests', v_id::text, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'protocolo', v_pedido.protocolo, 'user_id', v_titular, 'repetido', false);
end
$$;

-- =====================================================================================================================
-- 12. Quem executa
-- =====================================================================================================================
-- staff_me e lgpd_anonymize leem ou apagam linhas de auth.*: continuam com dono postgres (create or replace mantém).
revoke execute on function
  private.alertar_estoque_concessao(uuid, bigint, integer, integer, integer),
  private.conceder_brinde(uuid, bigint, text, integer, text, text, uuid),
  private.conceder_faixas(uuid, integer, uuid),
  private.aprovar_cupom(uuid, bigint, integer, boolean, text),
  private.postagem_atrasada(text, timestamptz),
  private.faixas_do_participante(uuid, integer),
  private.acumulado_do_participante(uuid),
  private.eh_adm(uuid, uuid)
  from public, anon, authenticated, service_role;

revoke execute on function
  public.profile_address(uuid, uuid),
  public.set_profile_address(uuid, uuid, text, text),
  public.impedidos_list(uuid, uuid, bigint, integer),
  public.impedido_add(uuid, uuid, text, text, text),
  public.impedido_remove(uuid, uuid, bigint)
  from public, anon, authenticated;

grant execute on function
  public.profile_address(uuid, uuid),
  public.set_profile_address(uuid, uuid, text, text),
  public.impedidos_list(uuid, uuid, bigint, integer),
  public.impedido_add(uuid, uuid, text, text, text),
  public.impedido_remove(uuid, uuid, bigint)
  to service_role;
