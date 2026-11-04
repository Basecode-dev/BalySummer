-- P-130: idempotência de `estoque repor` (restock) e `premios criar` (create_reward). Uma repetição depois de timeout
-- somava o estoque duas vezes ou duplicava o prêmio. Contrato com a frente A (Dia 6):
--   - `p_idem uuid` obrigatório nas duas; a assinatura antiga não existe mais (regra 12);
--   - o mesmo idem do mesmo ator devolve o resultado da primeira chamada, sem aplicar de novo, com `repetido: true`;
--   - o mesmo idem com outros parâmetros (ou na outra operação) é recusado com `idem_reutilizado`;
--   - a garantia é a chave primária (ator, idem) de private.idempotencia, sob a trava consultiva do par, tomada antes
--     da trava do prêmio (BD-04).
-- Duas conexões simultâneas não cabem numa transação de pgTAP: aqui, duas sessões do mesmo ator em sequência e a chave
-- primária como última linha; a corrida com duas conexões é do `ataque corridas`, depois do `db push`.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('26000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
-- Chaves de idempotência deste arquivo.
create function pg_temp.k(n integer) returns uuid language sql immutable as $$
  select ('26000000-1111-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
insert into auth.users (id, email) select pg_temp.u(n), 'idem-' || n || '@teste.local' from generate_series(1, 3) as n;
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em) values
  (pg_temp.u(1), 'logistica', 'Lia Logística', 'teste', now()),
  (pg_temp.u(2), 'gestao', 'Gil Gestão', 'teste', now()),
  (pg_temp.u(3), 'auditor', 'Ana Auditora', 'teste', now());
-- faixas_so_adm: criar prêmio (faixa) só o administrador (auditor com a marca).
update public.admin_roles set adm = true where user_id = pg_temp.u(3);
-- `l2` e `a2`: uma segunda sessão da mesma pessoa (a repetição pode chegar por outra sessão, depois de um refresh).
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('l',  pg_temp.u(1), tests.sessao(pg_temp.u(1), 'aal2', interval '0', true)),
  ('l2', pg_temp.u(1), tests.sessao(pg_temp.u(1), 'aal2', interval '0', true)),
  ('g',  pg_temp.u(2), tests.sessao(pg_temp.u(2), 'aal2', interval '0', true)),
  ('a',  pg_temp.u(3), tests.sessao(pg_temp.u(3), 'aal2', interval '0', true)),
  ('a2', pg_temp.u(3), tests.sessao(pg_temp.u(3), 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;

insert into public.reward_products (nome, faixa_pontos, modelo, estoque_total, ativo) values
  ('Prêmio Idem A', 10, 'Modelo IA', 100, true), ('Prêmio Idem B', 20, 'Modelo IB', 50, true);
select set_config('t.wa', (select id::text from public.reward_products where nome = 'Prêmio Idem A' and created_at = now()), true);
select set_config('t.wb', (select id::text from public.reward_products where nome = 'Prêmio Idem B' and created_at = now()), true);

-- Chamadas por nome, como o serviço (PostgREST) faz. Em plpgsql: o arquivo carrega mesmo antes da migração.
create function pg_temp.repor(p text, p_w text, p_qtd integer, p_idem uuid) returns jsonb language plpgsql as $$
begin
  return public.restock(p_user_id => pg_temp.uid(p), p_session_id => pg_temp.sid(p),
                        p_reward_id => current_setting(p_w)::bigint, p_quantidade => p_qtd, p_idem => p_idem);
end
$$;
create function pg_temp.criar(p text, p_nome text, p_idem uuid) returns jsonb language plpgsql as $$
begin
  return public.create_reward(p_user_id => pg_temp.uid(p), p_session_id => pg_temp.sid(p), p_nome => p_nome,
                              p_faixa_pontos => 30, p_modelo => 'Modelo Idem', p_valor_mercado => 49.90,
                              p_estoque_inicial => 20, p_idem => p_idem, p_ordem => 3);
end
$$;
create function pg_temp.estoque(p_w text) returns integer language sql as $$
  select w.estoque_total from public.reward_products w where w.id = current_setting(p_w)::bigint;
$$;

-- =====================================================================================================================
-- Assinaturas: p_idem obrigatório, a antiga apagada
-- =====================================================================================================================
select hasnt_function('public', 'restock', array['uuid', 'uuid', 'bigint', 'integer'], 'restock sem p_idem não existe');
select has_function('public', 'restock', array['uuid', 'uuid', 'bigint', 'integer', 'uuid'], 'restock recebe p_idem');
select hasnt_function('public', 'create_reward', array['uuid', 'uuid', 'text', 'integer', 'text', 'numeric', 'integer', 'integer'],
  'create_reward sem p_idem não existe');
select has_function('public', 'create_reward', array['uuid', 'uuid', 'text', 'integer', 'text', 'numeric', 'integer', 'uuid', 'integer'],
  'create_reward recebe p_idem');

-- =====================================================================================================================
-- Repor estoque
-- =====================================================================================================================
select throws_ok($$ select pg_temp.repor('l', 't.wa', 5, null) $$, '22023', 'idempotency_required', 'repor sem idem é recusado');

select set_config('t.r1', pg_temp.repor('l', 't.wa', 5, pg_temp.k(1))::text, true);
select is(current_setting('t.r1')::jsonb - 'id',
  '{"ok": true, "estoque_total": 105, "disponivel": 105, "estado": "disponivel", "repetido": false}'::jsonb,
  'a primeira reposição soma 5 e responde repetido: false');
select is(pg_temp.repor('l', 't.wa', 5, pg_temp.k(1)), current_setting('t.r1')::jsonb || '{"repetido": true}',
  'a repetição (mesmo idem, mesma pessoa) devolve o resultado da primeira chamada, com repetido: true');
select results_eq(
  $$ select pg_temp.estoque('t.wa'),
            (select count(*)::integer from public.audit_log a
              where a.acao = 'estoque_reposto' and a.entidade_id = current_setting('t.wa') and a.at = now()) $$,
  $$ values (105, 1) $$, 'a repetição não soma de novo nem vai de novo para a auditoria');
select throws_ok($$ select pg_temp.repor('l', 't.wa', 6, pg_temp.k(1)) $$, '22023', 'idem_reutilizado',
  'o mesmo idem com outra quantidade é recusado');
select throws_ok($$ select pg_temp.repor('l', 't.wb', 5, pg_temp.k(1)) $$, '22023', 'idem_reutilizado',
  'o mesmo idem em outro prêmio é recusado');
select is(pg_temp.repor('l2', 't.wa', 5, pg_temp.k(1)), current_setting('t.r1')::jsonb || '{"repetido": true}',
  'outra sessão da mesma pessoa com o mesmo idem recebe o resultado da primeira chamada');
select results_eq($$ select pg_temp.estoque('t.wa'), pg_temp.estoque('t.wb') $$, $$ values (105, 50) $$,
  'duas sessões com o mesmo idem: um efeito só (e as recusas não mexeram em nada)');
select is(pg_temp.repor('g', 't.wa', 5, pg_temp.k(1)) - 'id',
  '{"ok": true, "estoque_total": 110, "disponivel": 110, "estado": "disponivel", "repetido": false}'::jsonb,
  'o idem é de cada pessoa: o mesmo valor vindo de outra pessoa da equipe é outra reposição');

-- A chamada que falha não grava a chave: a repetição corrigida aplica.
select throws_ok($$ select public.restock(pg_temp.uid('l'), pg_temp.sid('l'), -1, 5, pg_temp.k(3)) $$, 'P0002', 'reward_not_found',
  'repor prêmio inexistente');
select is(pg_temp.repor('l', 't.wb', 5, pg_temp.k(3)) - 'id',
  '{"ok": true, "estoque_total": 55, "disponivel": 55, "estado": "disponivel", "repetido": false}'::jsonb,
  'a chamada que falhou não gastou o idem');

-- =====================================================================================================================
-- Criar prêmio
-- =====================================================================================================================
select throws_ok($$ select pg_temp.criar('a', 'Prêmio Idem C', null) $$, '22023', 'idempotency_required', 'criar sem idem é recusado');

select set_config('t.c1', pg_temp.criar('a', 'Prêmio Idem C', pg_temp.k(2))::text, true);
select is(current_setting('t.c1')::jsonb - 'id', '{"ok": true, "ativo": false, "repetido": false}'::jsonb,
  'o primeiro pedido cria o prêmio (inativo) e responde repetido: false');
select is(pg_temp.criar('a', 'Prêmio Idem C', pg_temp.k(2)), current_setting('t.c1')::jsonb || '{"repetido": true}',
  'a repetição devolve o mesmo prêmio, com repetido: true');
select results_eq(
  $$ select (select count(*)::integer from public.reward_products w where w.nome = 'Prêmio Idem C' and w.created_at = now()),
            (select count(*)::integer from public.audit_log a
              where a.acao = 'premio_criado' and a.entidade_id = current_setting('t.c1')::jsonb ->> 'id' and a.alerta and a.at = now()) $$,
  $$ values (1, 1) $$, 'a repetição não duplica o prêmio nem o alerta à gestão');
select throws_ok($$ select pg_temp.criar('a', 'Prêmio Idem D', pg_temp.k(2)) $$, '22023', 'idem_reutilizado',
  'o mesmo idem com outro nome é recusado');
select is(pg_temp.criar('a2', 'Prêmio Idem C', pg_temp.k(2)), current_setting('t.c1')::jsonb || '{"repetido": true}',
  'outra sessão da mesma pessoa com o mesmo idem recebe o mesmo prêmio');
select is(pg_temp.criar('a', '  Prêmio Idem C ', pg_temp.k(2)) ->> 'repetido', 'true',
  'espaços nas pontas não mudam o pedido (o nome gravado seria o mesmo)');
select is((select count(*)::integer from public.reward_products w where w.nome in ('Prêmio Idem C', 'Prêmio Idem D') and w.created_at = now()), 1,
  'duas sessões com o mesmo idem: um prêmio só');
-- Desde a faixas_so_adm ninguém repõe estoque e cria prêmio ao mesmo tempo (repor: logística e gestão; criar: o
-- administrador, que é auditor). O idem guardado sobrevive à troca de papel: aqui, uma reposição antiga do
-- administrador (de quando ele era da gestão), gravada direto no registro, fora do `at = now()` da contagem abaixo.
insert into private.idempotencia (ator, idem, operacao, parametros, resultado, at)
values (pg_temp.u(3), pg_temp.k(4), 'restock', '{"premio": 1, "quantidade": 5}', '{"ok": true}', now() - interval '1 day');
select throws_ok($$ select pg_temp.criar('a', 'Prêmio Idem C', pg_temp.k(4)) $$, '22023', 'idem_reutilizado',
  'o idem de uma reposição não serve para criar prêmio (outra operação)');

-- =====================================================================================================================
-- O registro e a garantia
-- =====================================================================================================================
select results_eq(
  $$ select i.operacao, count(*)::integer from private.idempotencia i
      where i.at = now() and i.ator in (pg_temp.u(1), pg_temp.u(2), pg_temp.u(3))
      group by i.operacao order by 1 $$,
  $$ values ('create_reward', 1), ('restock', 3) $$, 'uma linha por (pessoa, idem) que teve efeito; repetições e recusas não gravam');
select throws_ok(
  $$ insert into private.idempotencia (ator, idem, operacao, parametros, resultado)
     values (pg_temp.u(1), pg_temp.k(1), 'restock', '{}', '{}') $$,
  '23505', null, 'a chave primária (pessoa, idem) é a última linha: um segundo registro do mesmo par é recusado');
select throws_ok($$ update private.idempotencia set resultado = '{}' where ator = pg_temp.u(1) $$, '42501', null,
  'o registro recusa UPDATE (a resposta guardada não muda)');
select throws_ok($$ delete from private.idempotencia where ator = pg_temp.u(1) $$, '42501', null,
  'o registro recusa DELETE (a chave não volta a valer)');
-- BD-04: o par (pessoa, idem) é travado antes do prêmio, nas duas funções; a espera tem lock_timeout (tente_novamente).
select is_empty(
  $$ select p.proname from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.proname in ('restock', 'create_reward')
        and not (position('private.idem_anterior(' in p.prosrc) > 0
                 and (position('for update' in p.prosrc) = 0
                      or position('private.idem_anterior(' in p.prosrc) < position('for update' in p.prosrc))
                 and coalesce(p.proconfig, '{}') @> array['lock_timeout=2s']) $$,
  'as duas funções travam o par (pessoa, idem) antes do prêmio, com lock_timeout');
select ok((select p.prosrc ~ 'pg_advisory_xact_lock' from pg_proc p where p.oid = 'private.idem_anterior(uuid, uuid, text, jsonb)'::regprocedure),
  'a conferência do idem toma a trava consultiva do par até o fim da transação');

-- A repetição confere o papel de novo: quem perdeu o papel não recebe nem a resposta guardada.
update public.admin_roles set revogado_em = now() where user_id = pg_temp.u(1);
select throws_ok($$ select pg_temp.repor('l', 't.wa', 5, pg_temp.k(1)) $$, '42501', 'forbidden',
  'papel revogado: a repetição é recusada antes de olhar o idem');

select * from finish();
rollback;
