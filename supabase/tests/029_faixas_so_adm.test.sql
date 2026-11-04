-- faixas_so_adm (S-09; decisão do responsável de 04/11, depois da revisão de segurança): criar, editar, ativar,
-- desativar e apagar faixas só o administrador (auditor com admin_roles.adm, aal2, sessão ≤ 8 h: private.eh_adm);
-- faixa com brinde concedido não muda de nome nem de modelo (`faixa_com_brindes`, devolvido); lote de 100 concessões
-- retroativas por chamada; e nenhuma segunda concessão a quem já tem resgate não cancelado do mesmo prêmio, inclusive o
-- resgate pedido do fluxo antigo.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou. As faixas
-- ativas do banco são desativadas dentro da transação (desfeita no fim) para só as deste arquivo valerem.
begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('29fa0000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('faixas-adm:' || p, 'sha256'), 'hex');
$$;

update public.reward_products set ativo = false where ativo;

-- Participantes: P1 com resgate pedido (não cancelado) do prêmio WP, P2 sem nada, P3 com resgate pedido cancelado de
-- WP; os três com 97.000 pontos (ninguém do banco chega lá). Equipe: A1 auditor sem a marca, ADM auditor
-- administrador (com uma sessão aal1, uma de 9 h e uma válida), G gestão, GA gestão com a marca (não vale), L logística.
insert into auth.users (id, email)
select pg_temp.u(n), 'faixa-adm-' || n || '@teste.local' from unnest(array[1, 2, 3, 20, 21, 22, 23, 24]) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, origem)
select pg_temp.u(x.n), x.nome, pg_temp.h('cpf-' || x.n), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'teste'
  from (values (1, 'Paula Pedido'), (2, 'Pedro Novo'), (3, 'Tina Cancelada')) as x (n, nome);
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em, adm) values
  (pg_temp.u(20), 'auditor', 'Ana Sem Marca', 'teste', now(), false),
  (pg_temp.u(21), 'auditor', 'Ada Administradora', 'teste', now(), true),
  (pg_temp.u(22), 'gestao', 'Gil Gestão', 'teste', now(), false),
  (pg_temp.u(23), 'gestao', 'Gabi Gestão Marcada', 'teste', now(), true),
  (pg_temp.u(24), 'logistica', 'Lia Logística', 'teste', now(), false);
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('a1', pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '0', true)),
  ('adm', pg_temp.u(21), tests.sessao(pg_temp.u(21), 'aal2', interval '0', true)),
  ('adm_aal1', pg_temp.u(21), tests.sessao(pg_temp.u(21), 'aal1', interval '0', false)),
  ('adm_9h', pg_temp.u(21), tests.sessao(pg_temp.u(21), 'aal2', interval '9 hours', true)),
  ('g', pg_temp.u(22), tests.sessao(pg_temp.u(22), 'aal2', interval '0', true)),
  ('ga', pg_temp.u(23), tests.sessao(pg_temp.u(23), 'aal2', interval '0', true)),
  ('l', pg_temp.u(24), tests.sessao(pg_temp.u(24), 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;

-- Pontos já creditados (cupom aprovado direto no livro-razão).
create temp sequence chaves;
create function pg_temp.credito(p_dono integer, p_pontos integer) returns void language plpgsql as $$
declare
  v_n  bigint := nextval('chaves');
  v_id bigint;
begin
  insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, status, pontos_declarados,
                               pontos_aprovados, reviewed_at)
  values (pg_temp.u(p_dono), lpad(v_n::text, 44, '2'), '12345678000190', 'SP', '2611', '001', lpad(v_n::text, 9, '0'),
          'aprovado', p_pontos, p_pontos, now())
  returning id into v_id;
  insert into public.points_ledger (user_id, tipo, valor, receipt_id) values (pg_temp.u(p_dono), 'credito_cupom', p_pontos, v_id);
end $$;
select pg_temp.credito(n, 97000) from unnest(array[1, 2, 3]) as n;

-- Chamadas pelo nome dos parâmetros, como o serviço faz.
create function pg_temp.criar(p text, p_nome text default 'Faixa Adm Nova') returns jsonb language plpgsql as $$
begin
  return public.create_reward(p_user_id => pg_temp.uid(p), p_session_id => pg_temp.sid(p), p_nome => p_nome,
                              p_faixa_pontos => 99000, p_modelo => 'Modelo Adm', p_valor_mercado => 10,
                              p_estoque_inicial => 5, p_idem => gen_random_uuid(), p_ordem => 0);
end $$;
create function pg_temp.editar(p text, p_id bigint, p_nome text default null, p_modelo text default null,
                               p_valor numeric default null) returns jsonb language plpgsql as $$
begin
  return public.update_reward(p_user_id => pg_temp.uid(p), p_session_id => pg_temp.sid(p), p_id => p_id, p_nome => p_nome,
                              p_faixa_pontos => null, p_modelo => p_modelo, p_valor_mercado => p_valor, p_ordem => null);
end $$;
create function pg_temp.ativar(p text, p_id bigint, p_ativo boolean default true) returns jsonb language sql as $$
  select public.set_reward_active(pg_temp.uid(p), pg_temp.sid(p), p_id, p_ativo);
$$;
create function pg_temp.apagar(p text, p_id bigint) returns jsonb language sql as $$
  select public.delete_reward(pg_temp.uid(p), pg_temp.sid(p), p_id);
$$;

-- Faixas: WP (97.000, inativa: a retroativa), WB (com brinde concedido), WC (só com brinde cancelado), WD (com resgate
-- pedido não cancelado), WE (nunca usada, para apagar).
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo) values
  ('Faixa Adm WP', 97000, 'Kit WP', 10, 10, false), ('Faixa Adm WB', 98000, 'Kit WB', 10, 10, false),
  ('Faixa Adm WC', 98001, 'Kit WC', 10, 10, false), ('Faixa Adm WD', 98002, 'Kit WD', 10, 10, false),
  ('Faixa Adm WE', 98003, 'Kit WE', 10, 10, false);
-- Os ids guardados uma vez (o nome muda nos testes de edição).
create temp table faixas on commit drop as
  select substr(w.nome, 11) as cod, w.id from public.reward_products w where w.nome like 'Faixa Adm W_' and w.created_at = now();
create function pg_temp.w(p text) returns bigint language sql as $$ select f.id from faixas f where f.cod = p $$;
-- Resgate pedido (fluxo antigo, com débito), com retirada para não precisar de endereço.
create function pg_temp.pedido(p_dono integer, p_w text, p_status text) returns void language sql as $$
  insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, idempotency_key, cancelado_motivo, origem)
  values (pg_temp.u(p_dono), pg_temp.w(p_w), 10, p_status, 'retirada', gen_random_uuid(),
          case when p_status = 'cancelado' then 'cancelado pelo teste' end, 'pedido');
$$;
select pg_temp.pedido(1, 'WP', 'solicitado'), pg_temp.pedido(3, 'WP', 'cancelado'), pg_temp.pedido(2, 'WD', 'solicitado');
select private.conceder_brinde(pg_temp.u(2), pg_temp.w('WB'), 'Faixa Adm WB', 98000, null, null, pg_temp.u(21));
select private.conceder_brinde(pg_temp.u(3), pg_temp.w('WC'), 'Faixa Adm WC', 98001, null, null, pg_temp.u(21));
update public.redemptions set status = 'cancelado', cancelado_motivo = 'cancelado pelo teste'
 where user_id = pg_temp.u(3) and reward_product_id = pg_temp.w('WC');

-- =====================================================================================================================
-- Lote de 100 e as quatro funções conferindo o administrador
-- =====================================================================================================================
select is((select valor from public.settings where chave = 'faixas_lote'), '100'::jsonb,
  'faixas_lote: 100 concessões retroativas por chamada (a trava consultiva exclusiva fica pouco tempo)');
select is_empty(
  $$ select p.proname from pg_proc p
      where p.pronamespace = 'public'::regnamespace
        and p.proname in ('create_reward', 'update_reward', 'set_reward_active', 'delete_reward')
        and not (p.prosrc ~ 'private\.eh_adm\(p_user_id, p_session_id\)' and p.prosrc !~ 'private\.papel\('
                 and p.prosecdef and coalesce(p.proconfig, '{}') @> array['search_path=""', 'lock_timeout=2s']) $$,
  'criar, editar, ativar e apagar conferem private.eh_adm (e não mais o papel), security definer, com lock_timeout');

-- =====================================================================================================================
-- Criar
-- =====================================================================================================================
select throws_ok($$ select pg_temp.criar('a1') $$, '42501', 'forbidden', 'auditor sem a marca não cria faixa');
select throws_ok($$ select pg_temp.criar('g') $$, '42501', 'forbidden', 'gestão não cria faixa');
select throws_ok($$ select pg_temp.criar('ga') $$, '42501', 'forbidden', 'gestão com a marca não cria faixa (adm é só auditor)');
select throws_ok($$ select pg_temp.criar('l') $$, '42501', 'forbidden', 'logística não cria faixa');
select throws_ok($$ select pg_temp.criar('adm_aal1') $$, '42501', 'forbidden', 'administrador sem TOTP (aal1) não cria faixa');
select throws_ok($$ select pg_temp.criar('adm_9h') $$, '42501', 'forbidden', 'administrador com sessão de 9 h não cria faixa');
select set_config('t.nova', pg_temp.criar('adm') ->> 'id', true);
select results_eq(
  $$ select w.nome, w.ativo, (select count(*)::integer from public.audit_log a
                               where a.acao = 'premio_criado' and a.entidade_id = w.id::text and a.actor = pg_temp.u(21) and a.alerta)
       from public.reward_products w where w.id = current_setting('t.nova')::bigint $$,
  $$ values ('Faixa Adm Nova', false, 1) $$, 'o administrador cria a faixa (inativa, com alerta à gestão)');
select is((select count(*)::integer from public.reward_products where nome = 'Faixa Adm Nova'), 1,
  'as recusas não criaram nada');

-- =====================================================================================================================
-- Editar
-- =====================================================================================================================
select throws_ok(format($$ select pg_temp.editar('a1', %s, 'Outro Nome') $$, pg_temp.w('WE')), '42501', 'forbidden',
  'auditor sem a marca não edita faixa');
select throws_ok(format($$ select pg_temp.editar('g', %s, 'Outro Nome') $$, pg_temp.w('WE')), '42501', 'forbidden',
  'gestão não edita faixa');
select throws_ok(format($$ select pg_temp.editar('ga', %s, 'Outro Nome') $$, pg_temp.w('WE')), '42501', 'forbidden',
  'gestão com a marca não edita faixa');
select is(pg_temp.editar('adm', pg_temp.w('WE'), 'Faixa Adm WE2', 'Kit WE2'), jsonb_build_object('ok', true, 'id', pg_temp.w('WE')),
  'o administrador edita nome e modelo da faixa sem brinde');
select results_eq($$ select nome, modelo from public.reward_products where id = pg_temp.w('WE') $$,
  $$ values ('Faixa Adm WE2', 'Kit WE2') $$, 'nome e modelo novos gravados');

-- Faixa com brinde concedido (8.2.3: o participante já sabe o que ganhou): nome e modelo não mudam mais.
select is(pg_temp.editar('adm', pg_temp.w('WB'), 'Outro Nome'), '{"ok": false, "motivo": "faixa_com_brindes"}'::jsonb,
  'faixa com brinde concedido: o nome não muda (recusa devolvida)');
select is(pg_temp.editar('adm', pg_temp.w('WB'), null, 'Outro Modelo'), '{"ok": false, "motivo": "faixa_com_brindes"}'::jsonb,
  'faixa com brinde concedido: o modelo não muda');
select is(pg_temp.editar('adm', pg_temp.w('WB'), 'Outro Nome', null, 20), '{"ok": false, "motivo": "faixa_com_brindes"}'::jsonb,
  'nome junto com outro campo: recusa inteira');
select results_eq(
  $$ select w.nome, w.modelo, w.valor_mercado,
            (select count(*)::integer from public.audit_log a where a.acao = 'premio_editado' and a.entidade_id = w.id::text)
       from public.reward_products w where w.id = pg_temp.w('WB') $$,
  $$ values ('Faixa Adm WB', 'Kit WB', 10::numeric, 0) $$, 'a recusa não muda nada nem gera alerta');
select is(pg_temp.editar('adm', pg_temp.w('WB'), '  Faixa Adm WB ', 'Kit WB', 25), jsonb_build_object('ok', true, 'id', pg_temp.w('WB')),
  'o mesmo nome e o mesmo modelo (espaços nas pontas não contam) com outro valor: o valor muda');
select is((select valor_mercado from public.reward_products where id = pg_temp.w('WB')), 25::numeric,
  'valor de mercado e ordem continuam editáveis com brinde concedido');
select is(pg_temp.editar('adm', pg_temp.w('WD'), 'Outro Nome D'), '{"ok": false, "motivo": "faixa_com_brindes"}'::jsonb,
  'resgate pedido não cancelado (fluxo antigo) também conta como brinde concedido');
select is(pg_temp.editar('adm', pg_temp.w('WC'), 'Faixa Adm WC2') ->> 'ok', 'true',
  'faixa só com brinde cancelado ainda muda de nome');
select throws_ok(format($$ select pg_temp.editar('a1', %s, 'Outro Nome') $$, pg_temp.w('WB')), '42501', 'forbidden',
  'o papel é conferido antes de olhar a faixa');

-- =====================================================================================================================
-- Ativar e desativar (sem segunda concessão a quem já tem resgate não cancelado do prêmio)
-- =====================================================================================================================
select throws_ok(format($$ select pg_temp.ativar('a1', %s) $$, pg_temp.w('WP')), '42501', 'forbidden',
  'auditor sem a marca não ativa faixa');
select throws_ok(format($$ select pg_temp.ativar('g', %s) $$, pg_temp.w('WP')), '42501', 'forbidden', 'gestão não ativa faixa');
select throws_ok(format($$ select pg_temp.ativar('ga', %s) $$, pg_temp.w('WP')), '42501', 'forbidden',
  'gestão com a marca não ativa faixa');
select is((select ativo from public.reward_products where id = pg_temp.w('WP')), false, 'as recusas não ativaram a faixa');
select is(pg_temp.ativar('adm', pg_temp.w('WP')),
  jsonb_build_object('ok', true, 'id', pg_temp.w('WP'), 'ativo', true, 'retroativos', '{"concedidos": 2, "restantes": 0}'::jsonb),
  'o administrador ativa: a retroativa concede a P2 e a P3, não a P1 (que tem resgate pedido do mesmo prêmio)');
select results_eq(
  $$ select n, (select count(*)::integer from public.redemptions d
                 where d.user_id = pg_temp.u(n) and d.reward_product_id = pg_temp.w('WP') and d.status <> 'cancelado'),
            (select count(*)::integer from public.redemptions d
                 where d.user_id = pg_temp.u(n) and d.reward_product_id = pg_temp.w('WP') and d.origem = 'faixa')
       from unnest(array[1, 2, 3]) as n order by n $$,
  $$ values (1, 1, 0), (2, 1, 1), (3, 1, 1) $$,
  'P1 fica só com o pedido (nenhum brinde em dobro); o pedido cancelado de P3 não impede a concessão');
select is(private.conceder_faixas(pg_temp.u(1), 97000, pg_temp.u(21)), 0,
  'a aprovação seguinte de P1 (conceder_faixas) também não concede a faixa de que ele já tem resgate pedido');
select is(pg_temp.ativar('adm', pg_temp.w('WP')) -> 'retroativos', '{"concedidos": 0, "restantes": 0}'::jsonb,
  'chamar de novo não concede nada (P1 não fica nos restantes)');
select throws_ok(format($$ select pg_temp.ativar('a1', %s, false) $$, pg_temp.w('WP')), '42501', 'forbidden',
  'auditor sem a marca não desativa faixa');
select is(pg_temp.ativar('adm', pg_temp.w('WP'), false) ->> 'ativo', 'false', 'o administrador desativa');

-- =====================================================================================================================
-- Apagar
-- =====================================================================================================================
select throws_ok(format($$ select pg_temp.apagar('a1', %s) $$, current_setting('t.nova')), '42501', 'forbidden',
  'auditor sem a marca não apaga faixa');
select throws_ok(format($$ select pg_temp.apagar('g', %s) $$, current_setting('t.nova')), '42501', 'forbidden',
  'gestão não apaga faixa');
select is(pg_temp.apagar('adm', current_setting('t.nova')::bigint),
  jsonb_build_object('ok', true, 'id', current_setting('t.nova')::bigint, 'apagado', true),
  'o administrador apaga a faixa nunca usada');

select * from finish();
rollback;
