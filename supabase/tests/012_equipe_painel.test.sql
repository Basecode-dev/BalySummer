-- equipe_painel (S-02 e S-08; DECISOES-DIA-0 §4.2 S9, §4.3 a §4.5): alertas à gestão e "visto" por outra pessoa,
-- auditoria em lista simples, set_setting na D34, instantâneo do painel e as funções da equipe (convite, ativação,
-- papel, "eu", lista e falhas de TOTP).
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(104);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem: G1 e G2 gestão, A auditor, L logística, R leitura, X revogado, P participante, N e N2 convidados pelo Auth
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('equipe-painel:' || p, 'sha256'), 'hex');
$$;
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('72000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
insert into auth.users (id, email) values
  (pg_temp.u(1), 'eq-gestao1@teste.local'), (pg_temp.u(2), 'eq-gestao2@teste.local'),
  (pg_temp.u(3), 'eq-auditor@teste.local'), (pg_temp.u(4), 'eq-logistica@teste.local'),
  (pg_temp.u(5), 'eq-leitura@teste.local'), (pg_temp.u(6), 'eq-revogado@teste.local'),
  (pg_temp.u(7), 'eq-participante@teste.local'), (pg_temp.u(8), 'eq-leitura2@teste.local');
insert into auth.users (id, email, invited_at, created_at) values
  (pg_temp.u(10), 'eq-convidado@teste.local', now(), now()),
  (pg_temp.u(11), 'eq-convidado2@teste.local', now(), now()),
  (pg_temp.u(12), 'eq-convidado3@teste.local', now(), now());
insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, ativado_em, revogado_em) values
  (pg_temp.u(1), 'gestao',    'Gestão Um',      pg_temp.h('cpf-g1'), 'teste', now(), null),
  (pg_temp.u(2), 'gestao',    'Gestão Dois',    pg_temp.h('cpf-g2'), 'teste', now(), null),
  (pg_temp.u(3), 'auditor',   'Ana Auditora',   pg_temp.h('cpf-a'),  'teste', now(), null),
  (pg_temp.u(4), 'logistica', 'Luís Logística', pg_temp.h('cpf-l'),  'teste', now(), null),
  (pg_temp.u(5), 'leitura',   'Rita Leitura',   pg_temp.h('cpf-r'),  'teste', now(), null),
  (pg_temp.u(6), 'auditor',   'Xavier Saiu',    pg_temp.h('cpf-x'),  'teste', now(), now()),
  (pg_temp.u(8), 'leitura',   'Rui Leitura',    pg_temp.h('cpf-r2'), 'teste', now(), null);
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, origem) values
  (pg_temp.u(7), 'Paula Participante', pg_temp.h('cpf-p'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'teste');

create temp table s (nome text primary key, sid uuid not null) on commit drop;
insert into s values
  ('g1', tests.sessao(pg_temp.u(1), 'aal2', interval '0', true)),
  ('g1_aal1', tests.sessao(pg_temp.u(1), 'aal1', interval '0', false)),
  ('g2', tests.sessao(pg_temp.u(2), 'aal2', interval '0', true)),
  ('a', tests.sessao(pg_temp.u(3), 'aal2', interval '0', true)),
  ('a_aal1', tests.sessao(pg_temp.u(3), 'aal1', interval '0', false)),
  ('l', tests.sessao(pg_temp.u(4), 'aal2', interval '0', true)),
  ('r', tests.sessao(pg_temp.u(5), 'aal2', interval '0', true)),
  ('r2', tests.sessao(pg_temp.u(8), 'aal2', interval '0', true)),
  ('x', tests.sessao(pg_temp.u(6), 'aal2', interval '0', true)),
  ('p', tests.sessao(pg_temp.u(7), 'aal1', interval '0', false)),
  ('n_aal1', tests.sessao(pg_temp.u(10), 'aal1', interval '0', false)),
  ('n', tests.sessao(pg_temp.u(10), 'aal2', interval '0', true)),
  ('n2', tests.sessao(pg_temp.u(11), 'aal2', interval '0', true)),
  ('g1_fim', tests.sessao(pg_temp.u(1), 'aal2', interval '0', true));
delete from auth.sessions where id = (select sid from s where nome = 'g1_fim');
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;
grant select on s to authenticated;

-- =====================================================================================================================
-- Parâmetros e leituras diretas (S-08 Esquema, S08-A1)
-- =====================================================================================================================
select results_eq(
  $$ select chave::text from public.settings where not so_migracao order by 1 $$,
  $$ values ('captcha_ativo'), ('modo_instabilidade') $$,
  'só captcha_ativo e modo_instabilidade mudam pelo painel; o resto, só por migração');
select is((select valor from public.settings where chave = 'estoque_baixo_pct'), '5'::jsonb,
  'limite de estoque baixo: 5% do total (protótipo)');
select is_empty(
  $$ select t from unnest(array['public.settings', 'public.audit_log', 'public.product_points_history']) as t
      where has_table_privilege('authenticated', t, 'SELECT') $$,
  'authenticated não lê settings, audit_log nem product_points_history direto (só por função)');

-- =====================================================================================================================
-- Alertas à gestão (S08-P6)
-- =====================================================================================================================
select throws_ok($$ select private.alertar_gestao(null, 'convite_criado', 'admin_roles', '1') $$, '22004', 'audit_sem_ator',
  'alerta sem ator é recusado');
select throws_ok($$ select private.alertar_gestao(pg_temp.u(1), 'premio_editado_sem_lista', 'x', '1') $$, '22023',
  'alert_action_unknown', 'ação fora da lista de alertas é recusada');
select set_config('t.al1', private.alertar_gestao(pg_temp.u(1), 'configuracao_alterada', 'settings', 'captcha_ativo',
                                                  '{"antes": true, "depois": false, "cpf": "12345678909"}')::text, true);
select results_eq(
  format($$ select actor, acao, alerta from public.audit_log where id = %s $$, current_setting('t.al1')),
  $$ values ('72000000-0000-4000-8000-000000000001'::uuid, 'configuracao_alterada', true) $$,
  'a ação e o alerta são um registro só, com alerta = true');
-- S-09 (brindes_por_faixa) acrescentou estoque_insuficiente, impedido_adicionado e impedido_removido.
-- lgpd_gestao (S-10) acrescentou as quatro do atendimento LGPD (P-105: pedido novo, liberar, excluir e responder).
-- regulamento_vs3 (S-12) acrescentou os dois desfechos do brinde enviado (não entregue e reenvio).
-- estoque_por_modelo (S-13) acrescentou a remoção de um modelo de ioiô.
-- embalagem_produto (S-17) acrescentou a mudança da embalagem do produto; planilha_logistica (S-19), a exportação;
-- corrigir_cupom_aprovado (S-26), a correção dos pontos de um cupom aprovado pela gestão.
select is(cardinality(private.acoes_de_alerta()), 33, 'lista mínima do §4.5: 33 ações de alerta (19 + 3 da S-09 + produto_renomeado + 4 do atendimento LGPD + 2 desfechos da S-12 + modelo removido da S-13 + embalagem da S-17 + planilha da S-19 + pontos corrigidos da S-26)');

select throws_ok(format($$ select public.audit_alert_seen(pg_temp.u(1), pg_temp.sid('g1'), %s) $$, current_setting('t.al1')),
  '42501', 'alert_own', 'quem gerou o alerta não o marca como visto');
select throws_ok(format($$ select public.audit_alert_seen(pg_temp.u(5), pg_temp.sid('r'), %s) $$, current_setting('t.al1')),
  '42501', 'forbidden', 'leitura não marca alerta');
select throws_ok(format($$ select public.audit_alert_seen(pg_temp.u(3), pg_temp.sid('a'), %s) $$, current_setting('t.al1')),
  '42501', 'forbidden', 'auditor não marca alerta');
select set_config('t.visto', public.audit_alert_seen(pg_temp.u(2), pg_temp.sid('g2'), current_setting('t.al1')::bigint)::text, true);
select is(current_setting('t.visto')::jsonb ->> 'id', current_setting('t.al1'), 'outra pessoa da gestão marca o alerta');
select is(public.audit_alert_seen(pg_temp.u(2), pg_temp.sid('g2'), current_setting('t.al1')::bigint),
  current_setting('t.visto')::jsonb, 'marcar de novo é idempotente (mesmo visto_em)');
select is((select visto_por from private.alert_acks where audit_id = current_setting('t.al1')::bigint), pg_temp.u(2),
  'alert_acks guarda quem viu');
insert into public.audit_log (actor, acao, entidade, entidade_id) values (pg_temp.u(3), 'cupom_aprovado', 'receipts', '123');
select throws_ok(
  format($$ select public.audit_alert_seen(pg_temp.u(2), pg_temp.sid('g2'), %s) $$,
         (select max(id) from public.audit_log where acao = 'cupom_aprovado' and at = now())),
  'P0002', 'alert_not_found', 'linha da auditoria sem alerta não é marcada');
select throws_ok($$ select public.audit_alert_seen(pg_temp.u(2), pg_temp.sid('g2'), -1) $$, 'P0002', 'alert_not_found',
  'alerta inexistente');
select throws_ok(format($$ select public.audit_alert_seen(pg_temp.u(2), pg_temp.sid('g1'), %s) $$, current_setting('t.al1')),
  '42501', 'forbidden', 'sessão de outra pessoa não marca alerta');
select throws_ok(format($$ update private.alert_acks set visto_por = pg_temp.u(1) where audit_id = %s $$, current_setting('t.al1')),
  '42501', null, 'alert_acks recusa UPDATE (só inserção)');
select throws_ok(format($$ delete from private.alert_acks where audit_id = %s $$, current_setting('t.al1')),
  '42501', null, 'alert_acks recusa DELETE');

-- =====================================================================================================================
-- Auditoria em lista simples (S08-P5)
-- =====================================================================================================================
insert into public.audit_log (actor, acao, entidade, entidade_id, dados, at) values
  (pg_temp.u(7), 'cupom_recebido', 'receipts', '999', '{"pontos": 5, "cpf": "123", "email": "x@y"}', now()),
  (null, 'conta_criada', 'profiles', pg_temp.u(7)::text, '{}', now()),
  (pg_temp.u(3), 'cupom_reprovado', 'receipts', '998', '{"motivo": 1, "nome": "Fulano"}', now() - interval '3 days');
create function pg_temp.lista(p_ator integer, p_sessao text, p_de date default null, p_ate date default null,
                              p_alertas boolean default false, p_pendentes boolean default false,
                              p_antes bigint default null, p_limite integer default 20) returns jsonb language sql as $$
  select public.audit_list(pg_temp.u(p_ator), pg_temp.sid(p_sessao), p_de, p_ate, p_alertas, p_pendentes, p_antes, p_limite);
$$;
select set_config('t.hoje', (now() at time zone 'America/Sao_Paulo')::date::text, true);

select throws_ok($$ select pg_temp.lista(3, 'a') $$, '42501', 'forbidden', 'auditor não lista a auditoria');
select throws_ok($$ select pg_temp.lista(4, 'l') $$, '42501', 'forbidden', 'logística não lista a auditoria');
select lives_ok($$ select pg_temp.lista(5, 'r') $$, 'leitura lista a auditoria');
-- Página 1 com limite 2 e página 2 a partir do cursor (keyset por id). O banco é compartilhado: as conferências
-- olham as linhas deste arquivo nas duas páginas, sem supor que ninguém mais gravou hoje.
select set_config('t.pg1', pg_temp.lista(1, 'g1', current_setting('t.hoje')::date, current_setting('t.hoje')::date,
                                          false, false, null, 2)::text, true);
select set_config('t.pg2', pg_temp.lista(1, 'g1', current_setting('t.hoje')::date, current_setting('t.hoje')::date, false,
                                          false, (current_setting('t.pg1')::jsonb ->> 'proximo_antes_de')::bigint, 200)::text, true);
create temp view paginas as
  select x.item from jsonb_array_elements(current_setting('t.pg1')::jsonb -> 'itens') as x (item)
  union all
  select x.item from jsonb_array_elements(current_setting('t.pg2')::jsonb -> 'itens') as x (item);
select is(array[jsonb_array_length(current_setting('t.pg1')::jsonb -> 'itens'),
                (current_setting('t.pg1')::jsonb ->> 'proximo_antes_de')::integer
                  - (select min((x ->> 'id')::integer) from jsonb_array_elements(current_setting('t.pg1')::jsonb -> 'itens') as x)],
  array[2, 0], 'limite 2: duas linhas e o cursor é o menor id da página');
select is((select count(*) - count(distinct item ->> 'id') from paginas), 0::bigint, 'a página seguinte não repete linha');
select results_eq(
  $$ select item ->> 'acao', item -> 'autor', item ->> 'alvo', item -> 'dados' from paginas
      where item ->> 'acao' in ('conta_criada', 'cupom_recebido')
        and (item ->> 'alvo' = 'C-999' or (item ->> 'acao' = 'conta_criada' and item ->> 'alvo' is null))
      order by (item ->> 'id')::bigint desc limit 2 $$,
  $$ values ('conta_criada', '"sistema"'::jsonb, null::text, '{}'::jsonb),
            ('cupom_recebido', '"sistema"'::jsonb, 'C-999', '{"pontos": 5}'::jsonb) $$,
  'participante e job aparecem como "sistema"; alvo legível; dados só com as chaves permitidas (sem cpf nem e-mail)');
select ok(
  exists (select 1 from paginas
           where item ->> 'id' = current_setting('t.al1') and item -> 'autor' = '{"nome": "Gestão Um", "papel": "gestao"}'
             and item -> 'dados' = '{"antes": true, "depois": false}' and (item ->> 'alerta')::boolean
             and item -> 'visto' ->> 'por' = 'Gestão Dois'),
  'autor da equipe com nome e papel; alerta com quem viu; o cpf plantado em dados não sai');
select ok(
  not exists (select 1 from jsonb_array_elements(pg_temp.lista(1, 'g1', current_setting('t.hoje')::date, null, false, false, null, 200) -> 'itens') as x
               where x ->> 'acao' = 'cupom_reprovado' and x ->> 'alvo' = 'C-998')
  and exists (select 1 from jsonb_array_elements(pg_temp.lista(1, 'g1', current_setting('t.hoje')::date - 3,
                                                               current_setting('t.hoje')::date - 3, false, false, null, 200) -> 'itens') as x
               where x ->> 'acao' = 'cupom_reprovado' and x ->> 'alvo' = 'C-998' and x -> 'dados' = '{"motivo": 1}'),
  'período em dias de São Paulo: a linha de 3 dias atrás só aparece no dia dela (e sem o nome plantado)');
select is(jsonb_array_length(pg_temp.lista(1, 'g1', null, null, false, false, null, 500) -> 'itens') <= 200, true,
  'limite 500 vira no máximo 200');
select ok(
  exists (select 1 from jsonb_array_elements(pg_temp.lista(1, 'g1', current_setting('t.hoje')::date, null, true, false, null, 200) -> 'itens') as x
           where (x ->> 'id') = current_setting('t.al1'))
  and not exists (select 1 from jsonb_array_elements(pg_temp.lista(1, 'g1', current_setting('t.hoje')::date, null, true, true, null, 200) -> 'itens') as x
                   where (x ->> 'id') = current_setting('t.al1'))
  and not exists (select 1 from jsonb_array_elements(pg_temp.lista(1, 'g1', current_setting('t.hoje')::date, null, true, false, null, 200) -> 'itens') as x
                   where not (x ->> 'alerta')::boolean),
  'alertas: só linhas com alerta; pendentes: só as não vistas');
select throws_ok($$ select pg_temp.lista(1, 'g1', current_date, current_date - 1) $$, '22023', 'invalid_input',
  'período invertido é recusado');

-- =====================================================================================================================
-- set_setting na D34 (S08-P7; P-032)
-- =====================================================================================================================
select hasnt_function('public', 'set_setting', array['text', 'jsonb'], 'a assinatura antiga set_setting(text, jsonb) não existe');
create function pg_temp.definir(p_ator integer, p_sessao text, p_chave text, p_valor jsonb) returns jsonb language sql as $$
  select public.set_setting(pg_temp.u(p_ator), pg_temp.sid(p_sessao), p_chave, p_valor);
$$;
select throws_ok($$ select pg_temp.definir(3, 'a', 'captcha_ativo', 'false') $$, '42501', 'forbidden', 'auditor não altera configuração');
select throws_ok($$ select pg_temp.definir(5, 'r', 'captcha_ativo', 'false') $$, '42501', 'forbidden', 'leitura não altera configuração');
select throws_ok($$ select pg_temp.definir(7, 'p', 'captcha_ativo', 'false') $$, '42501', 'forbidden', 'participante não altera configuração');
select throws_ok($$ select pg_temp.definir(1, 'g1_aal1', 'captcha_ativo', 'false') $$, '42501', 'forbidden', 'gestão sem MFA não altera');
select throws_ok($$ select pg_temp.definir(1, 'g1_fim', 'captcha_ativo', 'false') $$, '42501', 'forbidden', 'gestão com sessão encerrada não altera');
select throws_ok($$ select pg_temp.definir(1, 'g1', 'max_cupons_dia', '6') $$, '42501', 'setting_migration_only',
  'parâmetro só de migração é recusado');
select throws_ok($$ select pg_temp.definir(1, 'g1', 'chave_inexistente', 'true') $$, 'P0002', 'setting_not_found', 'chave desconhecida');
select throws_ok($$ select pg_temp.definir(1, 'g1', 'captcha_ativo', '"sim"') $$, '22023', 'setting_invalid_type', 'tipo errado');
select throws_ok($$ select pg_temp.definir(1, 'g1', 'captcha_ativo', null) $$, '22023', 'setting_invalid_type', 'valor nulo');
update public.settings set so_migracao = false where chave in ('max_cupons_dia', 'compras_inicio', 'sinais_pesos');
select throws_ok($$ select pg_temp.definir(1, 'g1', 'max_cupons_dia', '0') $$, '22023', 'setting_out_of_range',
  'fora da faixa: setting_out_of_range, sem a mensagem do Postgres');
select throws_ok($$ select pg_temp.definir(1, 'g1', 'max_cupons_dia', '2.5') $$, '22023', 'setting_invalid_type',
  'número decimal num parâmetro inteiro');
select throws_ok($$ select pg_temp.definir(1, 'g1', 'compras_inicio', '"2026-13-01"') $$, '22023', 'setting_invalid_type',
  'texto fora do formato');
select throws_ok($$ select pg_temp.definir(1, 'g1', 'sinais_pesos', '{"muitos_itens": -1}') $$, '22023', 'setting_invalid_type',
  'regra própria do parâmetro (CHECK dos pesos) vira setting_invalid_type, nunca Failing row');
update public.settings set valor = 'true' where chave = 'captcha_ativo';
select is(pg_temp.definir(1, 'g1', 'captcha_ativo', 'false'), '{"chave": "captcha_ativo", "antes": true, "depois": false}'::jsonb,
  'gestão desliga o captcha: devolve chave, antes e depois');
select results_eq(
  $$ select s.valor, s.updated_by, a.alerta, a.dados
       from public.settings s join public.audit_log a on a.entidade_id = s.chave and a.acao = 'configuracao_alterada' and a.at = now()
      where s.chave = 'captcha_ativo' and a.actor = pg_temp.u(1) and a.dados = '{"antes": true, "depois": false}' $$,
  $$ values ('false'::jsonb, '72000000-0000-4000-8000-000000000001'::uuid, true, '{"antes": true, "depois": false}'::jsonb) $$,
  'valor e autor gravados; a mudança vai para a auditoria como alerta, com antes e depois');
select is((select count(*)::integer from jsonb_array_elements(public.settings_list_staff(pg_temp.u(1), pg_temp.sid('g1'))) as x
            where x ->> 'chave' = 'captcha_ativo' and x ? 'so_migracao' and x ? 'minimo'), 1,
  'admin config listar: valor, tipo, faixa e so_migracao');
select throws_ok($$ select public.settings_list_staff(pg_temp.u(3), pg_temp.sid('a')) $$, '42501', 'forbidden',
  'auditor não lista configurações');

-- =====================================================================================================================
-- Painel (S08-P4)
-- =====================================================================================================================
select throws_ok($$ select public.admin_dashboard(pg_temp.u(3), pg_temp.sid('a')) $$, '42501', 'forbidden', 'auditor não vê o painel');
select throws_ok($$ select public.admin_dashboard(pg_temp.u(4), pg_temp.sid('l')) $$, '42501', 'forbidden', 'logística não vê o painel');
select throws_ok($$ select public.admin_dashboard(pg_temp.u(7), pg_temp.sid('p')) $$, '42501', 'forbidden', 'participante não vê o painel');

update public.reward_products set ativo = false where ativo;
select set_config('t.antes', private.painel_recalcular()::text, true);
-- Dados novos: 2 participantes (um de hoje em SP, um de ontem), cupons na fila, aprovado e reprovado hoje, 6 resgates
-- (um por estado), prêmio com estoque baixo, um crédito e um alerta não visto.
insert into auth.users (id, email) values (pg_temp.u(20), 'eq-p-hoje@teste.local'), (pg_temp.u(21), 'eq-p-ontem@teste.local');
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, origem, created_at) values
  (pg_temp.u(20), 'Pessoa Hoje', pg_temp.h('cpf-hoje'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'teste',
   (date_trunc('day', now() at time zone 'America/Sao_Paulo') + interval '1 minute') at time zone 'America/Sao_Paulo'),
  (pg_temp.u(21), 'Pessoa Ontem', pg_temp.h('cpf-ontem'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'teste',
   (date_trunc('day', now() at time zone 'America/Sao_Paulo') - interval '1 minute') at time zone 'America/Sao_Paulo');
insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados, status,
                             pontos_aprovados, reviewed_at, rejection_reason_id)
select pg_temp.u(20), lpad(n::text, 44, '3'), '12345678000190', 'SP', '2610', '001', lpad(n::text, 9, '0'), 4,
       case n when 1 then 'em_analise' when 2 then 'em_analise' when 3 then 'aprovado' else 'reprovado' end,
       case n when 3 then 4 end, case when n >= 3 then now() end, case n when 4 then 3 end
  from generate_series(1, 4) as n;
insert into public.points_ledger (user_id, tipo, valor, receipt_id)
select pg_temp.u(20), 'credito_cupom', 4, r.id from public.receipts r where r.user_id = pg_temp.u(20) and r.status = 'aprovado';
insert into public.reward_products (nome, faixa_pontos, modelo, estoque_total, reservado, ativo)
values ('Prêmio Painel', 10, 'Modelo Painel', 100, 98, true);
insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, idempotency_key, cancelado_motivo)
select pg_temp.u(20), (select id from public.reward_products where nome = 'Prêmio Painel'), 10, st, 'retirada', gen_random_uuid(),
       case when st = 'cancelado' then 'motivo de teste' end
  from unnest(array['solicitado', 'aprovado', 'separado', 'enviado', 'entregue', 'cancelado']) as st;
select private.alertar_gestao(pg_temp.u(1), 'convite_criado', 'admin_roles', pg_temp.u(3)::text, '{"papel": "auditor"}');
select set_config('t.depois', private.painel_recalcular()::text, true);
create function pg_temp.dif(p_caminho text[]) returns numeric language sql as $$
  select (current_setting('t.depois')::jsonb #>> p_caminho)::numeric - (current_setting('t.antes')::jsonb #>> p_caminho)::numeric;
$$;
select is(array[pg_temp.dif('{participantes,total}'), pg_temp.dif('{participantes,hoje}')], array[2, 1]::numeric[],
  'participantes: +2 no total, +1 hoje (o de ontem, em São Paulo, não conta)');
select is(array[pg_temp.dif('{cupons,na_fila}'), pg_temp.dif('{cupons,aprovados_hoje}'), pg_temp.dif('{cupons,reprovados_hoje}')],
  array[2, 1, 1]::numeric[], 'cupons: +2 na fila, +1 aprovado e +1 reprovado hoje');
select is(pg_temp.dif('{pontos,emitidos}'), 4::numeric, 'pontos emitidos: +4 (crédito do cupom aprovado)');
select is(array[pg_temp.dif('{resgates,solicitado}'), pg_temp.dif('{resgates,aprovado}'), pg_temp.dif('{resgates,separado}'),
                pg_temp.dif('{resgates,enviado}'), pg_temp.dif('{resgates,entregue}'), pg_temp.dif('{resgates,cancelado}')],
  array[1, 1, 1, 1, 1, 1]::numeric[], 'resgates: +1 em cada estado');
select is(current_setting('t.depois')::jsonb -> 'estoque_baixo',
  jsonb_build_array(jsonb_build_object('premio_id', (select id from public.reward_products where nome = 'Prêmio Painel'),
                                       'modelo', 'Modelo Painel', 'pct_restante', 2.0)),
  'estoque baixo: prêmio ativo com 2% restante (abaixo de 5%)');
select is(pg_temp.dif('{alertas_nao_vistos}'), 1::numeric, 'alertas não vistos: +1');

-- Instantâneo com menos de 60 s não recalcula; com mais, quem chega recalcula.
select private.alertar_gestao(pg_temp.u(1), 'convite_criado', 'admin_roles', pg_temp.u(4)::text, '{"papel": "auditor"}');
select is((public.admin_dashboard(pg_temp.u(5), pg_temp.sid('r')) ->> 'alertas_nao_vistos')::numeric,
  (current_setting('t.depois')::jsonb ->> 'alertas_nao_vistos')::numeric, 'instantâneo recente: o painel não recalcula');
update private.painel_snapshot set calculado_em = now() - interval '61 seconds';
select set_config('t.painel', public.admin_dashboard(pg_temp.u(1), pg_temp.sid('g1'))::text, true);
select is((current_setting('t.painel')::jsonb ->> 'alertas_nao_vistos')::numeric,
  (current_setting('t.depois')::jsonb ->> 'alertas_nao_vistos')::numeric + 1, 'instantâneo velho: o painel recalcula');
select is((select array_agg(k order by k) from jsonb_object_keys(current_setting('t.painel')::jsonb) as k),
  array['alertas_nao_vistos', 'atualizado_em', 'cupons', 'estoque_baixo', 'ok', 'participantes', 'pontos', 'resgates'],
  'o painel traz só os números do S9 (nenhum id de participante nem dado pessoal)');
select is(
  (select count(*)::integer from generate_series(1, 31) as n
    where (public.admin_dashboard(pg_temp.u(8), pg_temp.sid('r2')) ->> 'ok')::boolean),
  30, '30 consultas ao painel por minuto por pessoa: a 31ª é recusada');

-- =====================================================================================================================
-- Convite (S02-P10)
-- =====================================================================================================================
create function pg_temp.checar(p_email text, p_cpf text) returns jsonb language sql as $$
  select public.staff_invite_check(pg_temp.u(1), pg_temp.sid('g1'), p_email, p_cpf);
$$;
select is(pg_temp.checar('EQ-Auditor@teste.local', pg_temp.h('cpf-novo')) ->> 'motivo', 'ja_na_equipe',
  'e-mail de conta da equipe (maiúsculas não escondem): ja_na_equipe');
select is(pg_temp.checar('eq-novo@teste.local', pg_temp.h('cpf-a')) ->> 'motivo', 'cpf_ja_na_equipe',
  'CPF de alguém ativo na equipe, com outro e-mail: cpf_ja_na_equipe');
select is(pg_temp.checar('eq-novo@teste.local', pg_temp.h('cpf-x')), '{"ok": true}'::jsonb,
  'CPF de quem foi revogado passa (só a equipe ativa conta)');
select is(pg_temp.checar('eq-novo@teste.local', pg_temp.h('cpf-p')) ->> 'motivo', 'cpf_participante',
  'CPF com conta de participante: cpf_participante');
select is(pg_temp.checar('eq-participante@teste.local', pg_temp.h('cpf-novo')) ->> 'motivo', 'email_indisponivel',
  'e-mail de participante com outro CPF: email_indisponivel');
select throws_ok($$ select pg_temp.checar('eq-novo@teste.local', '123') $$, '22023', 'invalid_input', 'CPF em claro é recusado');
select throws_ok($$ select public.staff_invite_check(pg_temp.u(3), pg_temp.sid('a'), 'eq-novo@teste.local', pg_temp.h('z')) $$,
  '42501', 'forbidden', 'auditor não convida');
select is(
  (select count(*)::integer from generate_series(1, 7) as n where pg_temp.checar('eq-novo' || n || '@teste.local', pg_temp.h('n' || n)) ->> 'motivo' = 'rate_limited'),
  2, '10 conferências de convite por hora por gestor: a 11ª e a 12ª são recusadas');

create function pg_temp.convidar(p_user integer, p_nome text, p_papel text, p_cpf text, p_ator integer default 2,
                                 p_sessao text default 'g2') returns jsonb language sql as $$
  select public.staff_invite(pg_temp.u(p_ator), pg_temp.sid(p_sessao), pg_temp.u(p_user), p_nome, p_papel, p_cpf);
$$;
select is(pg_temp.convidar(10, 'Nina Nova', 'auditor', pg_temp.h('cpf-n')) ->> 'ok', 'true', 'a gestão grava o convite do usuário novo');
select results_eq(
  $$ select papel, nome, cpf_hash, origem, convite_expira_em, criado_por, ativado_em from public.admin_roles where user_id = pg_temp.u(10) $$,
  $$ values ('auditor', 'Nina Nova', pg_temp.h('cpf-n'), 'teste', now() + interval '24 hours', pg_temp.u(2), null::timestamptz) $$,
  'convite: papel, nome, CPF (HMAC), origem de teste, validade de 24 h e sem ativação');
select is((select count(*)::integer from public.audit_log where acao = 'convite_criado' and entidade_id = pg_temp.u(10)::text
            and alerta and at = now()), 1, 'convite criado gera alerta à gestão');
select is(pg_temp.convidar(10, 'Nina Nova', 'auditor', pg_temp.h('cpf-n')) ->> 'reconvite', 'convite',
  'convidar de novo o mesmo usuário com convite pendente é o reenvio (equipe_ajustes: "reenviar = convidar de novo")');
select throws_ok($$ select pg_temp.convidar(7, 'Paula Participante', 'auditor', pg_temp.h('cpf-p2')) $$, '22023', 'invalid_input',
  'participante (usuário não convidado pelo Auth) não vira equipe');
select is(pg_temp.convidar(11, 'Nico Dois', 'leitura', pg_temp.h('cpf-n')) ->> 'motivo', 'cpf_ja_na_equipe',
  'o CPF do convite anterior já está na equipe');
select throws_ok($$ select pg_temp.convidar(12, 'Nilo Três', 'auditor_senior', pg_temp.h('cpf-n3')) $$, '22023', 'invalid_input',
  'papel fora da lista (sem auditor sênior) é recusado');

-- =====================================================================================================================
-- Ativação (S-02)
-- =====================================================================================================================
select throws_ok($$ select public.staff_activate(pg_temp.u(10), pg_temp.sid('n_aal1')) $$, '42501', 'mfa_required',
  'sem TOTP confirmado (aal1), o convite não ativa');
select is(public.staff_activate(pg_temp.u(10), pg_temp.sid('n')) - 'ativado_em', '{"ok": true, "novo": true}'::jsonb,
  'com aal2, TOTP e fator verificado, o papel passa a valer');
select is((select count(*)::integer from public.audit_log where acao = 'fator_cadastrado' and actor = pg_temp.u(10) and alerta), 1,
  'fator novo gera alerta à gestão');
select is(public.staff_activate(pg_temp.u(10), pg_temp.sid('n')) ->> 'novo', 'false', 'ativar de novo não muda nada');
insert into public.admin_roles (user_id, papel, nome, origem, convite_expira_em)
values (pg_temp.u(11), 'auditor', 'Nico Vencido', 'teste', now() - interval '1 minute');
select throws_ok($$ select public.staff_activate(pg_temp.u(11), pg_temp.sid('n2')) $$, 'P0001', 'convite_invalido',
  'convite vencido não ativa');
select throws_ok($$ select public.staff_activate(pg_temp.u(6), pg_temp.sid('x')) $$, '42501', 'forbidden', 'conta revogada não ativa');

-- =====================================================================================================================
-- Papel (S02-P6)
-- =====================================================================================================================
create function pg_temp.papel_de(p_alvo integer, p_papel text, p_ator integer default 1, p_sessao text default 'g1')
returns jsonb language sql as $$
  select public.set_staff_role(pg_temp.u(p_ator), pg_temp.sid(p_sessao), pg_temp.u(p_alvo), p_papel);
$$;
select throws_ok($$ select pg_temp.papel_de(1, 'auditor') $$, '42501', 'proprio_papel', 'a gestão não muda o próprio papel');
select throws_ok($$ select pg_temp.papel_de(4, 'auditor', 3, 'a') $$, '42501', 'forbidden', 'auditor não muda papel');
select is(pg_temp.papel_de(3, 'logistica'), '{"nome": "Ana Auditora", "antes": "auditor", "depois": "logistica"}'::jsonb,
  'a gestão muda o papel: nome, antes e depois');
select is((select count(*)::integer from public.audit_log where acao = 'papel_alterado' and entidade_id = pg_temp.u(3)::text
            and alerta and actor = pg_temp.u(1)), 1, 'papel novo gera alerta à gestão');
select is(pg_temp.papel_de(3, 'nenhum') ->> 'depois', 'nenhum', 'tirar o papel (nenhum) revoga');
select is(private.papel(pg_temp.u(3), pg_temp.sid('a'), 'auditor', 'logistica', 'gestao', 'leitura'), false,
  'a revogação vale na hora, na mesma sessão');
select throws_ok($$ select pg_temp.papel_de(3, 'auditor') $$, 'P0002', 'staff_not_found',
  'conta revogada não volta pelo admin papel (só convite novo)');
select is(pg_temp.papel_de(2, 'nenhum') ->> 'antes', 'gestao', 'uma gestão tira a outra');
select throws_ok($$ select pg_temp.papel_de(1, 'nenhum', 2, 'g2') $$, '42501', 'forbidden',
  'a gestão que acabou de sair não tira a última que sobrou (sobra uma)');

-- =====================================================================================================================
-- "Eu", lista da equipe e falhas de TOTP
-- =====================================================================================================================
select results_eq(
  $$ select x ->> 'papel', (x ->> 'papel_valido')::boolean, x -> 'telas', x -> 'mfa' ->> 'aal',
            (x -> 'sessao' ->> 'expira_em')::timestamptz - (x -> 'sessao' ->> 'criada_em')::timestamptz
       from (select public.staff_me(pg_temp.u(5), pg_temp.sid('r')) as x) y $$,
  $$ values ('leitura', true, '["dashboard", "resumo", "auditoria"]'::jsonb, 'aal2', interval '8 hours') $$,
  'admin eu (leitura): papel válido, telas do papel e sessão de no máximo 8 h');
select is(public.staff_me(pg_temp.u(1), pg_temp.sid('g1_aal1')) -> 'telas', '[]'::jsonb, 'com aal1: MFA pendente, nenhuma tela');
select throws_ok($$ select public.staff_me(pg_temp.u(3), pg_temp.sid('a')) $$, '42501', 'forbidden', 'revogado: sem permissão');
select throws_ok($$ select public.staff_me(pg_temp.u(7), pg_temp.sid('p')) $$, '42501', 'forbidden', 'participante não é equipe');
select throws_ok($$ select public.staff_me(pg_temp.u(5), pg_temp.sid('g1')) $$, '28000', 'not_authenticated', 'sessão de outra pessoa');

select ok(
  (select bool_or(x ->> 'email' = 'eq-leitura@teste.local' and x ->> 'situacao' = 'ativo' and (x ->> 'mfa_ativo')::boolean)
          and bool_or(x ->> 'usuario_id' = pg_temp.u(3)::text and x ->> 'situacao' = 'revogado')
     from jsonb_array_elements(public.staff_list(pg_temp.u(1), pg_temp.sid('g1'), null, null, 200) -> 'itens') as x),
  'admin usuarios: e-mail, situação e MFA de cada pessoa da equipe');
select isnt(public.staff_list(pg_temp.u(1), pg_temp.sid('g1'), null, null, 1) -> 'proximo', 'null'::jsonb,
  'página cheia devolve o cursor do último item');
select throws_ok($$ select public.staff_list(pg_temp.u(5), pg_temp.sid('r'), null, null, 20) $$, '42501', 'forbidden',
  'leitura não lista a equipe');

select is((select count(*)::integer from generate_series(1, 9) as n
            where (public.staff_totp_check(pg_temp.u(4), pg_temp.sid('l'), true) ->> 'bloqueado')::boolean), 0,
  '9 falhas de TOTP na hora: ainda não bloqueia');
select is(public.staff_totp_check(pg_temp.u(4), pg_temp.sid('l'), true) - 'aguarde_s', '{"falhas": 10, "bloqueado": true}'::jsonb,
  'a 10ª falha bloqueia até a hora virar');
select is(public.staff_totp_check(pg_temp.u(4), pg_temp.sid('l'), false) ->> 'bloqueado', 'true', 'a consulta vê o bloqueio');
select is((select count(*)::integer from public.audit_log where acao = 'totp_falhas' and actor = pg_temp.u(4) and alerta), 1,
  'um alerta só de 10 falhas de TOTP');

-- Pela API, ninguém chama as funções da equipe.
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(1), 'role', 'authenticated', 'aal', 'aal2',
                                                          'session_id', pg_temp.sid('g1'))::text, true);
set local role authenticated;
select throws_ok($$ select public.audit_list('72000000-0000-4000-8000-000000000001', (select sid from s where nome = 'g1'), null, null, false, false, null, 20) $$,
  '42501', null, 'gestão não chama audit_list direto pela API');
select throws_ok($$ select * from public.settings $$, '42501', null, 'gestão não lê settings direto pela API');
reset role;

select * from finish();
rollback;
