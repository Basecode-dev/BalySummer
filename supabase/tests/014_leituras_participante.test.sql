-- leituras_participante (S-05, S-01 A1/F5, LGPD): regras públicas, cartela, históricos de cupons e resgates, resumo
-- com os campos do A1, aceite dos termos novos (P-066) e a retenção do IP dos uploads (P-064).
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem: P participante com cupons, resgates e saldo; Q outro participante; E da equipe (sem perfil)
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('74000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
insert into auth.users (id, email) values
  (pg_temp.u(1), 'leit-p@teste.local'), (pg_temp.u(2), 'leit-q@teste.local'), (pg_temp.u(3), 'leit-e@teste.local');
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, origem) values
  (pg_temp.u(1), 'Paula Leitora', encode(extensions.digest('leit-p', 'sha256'), 'hex'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'teste'),
  (pg_temp.u(2), 'Quico Outro', encode(extensions.digest('leit-q', 'sha256'), 'hex'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'teste');
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em) values (pg_temp.u(3), 'auditor', 'Equipe Leit', 'teste', now());
create temp table s (nome text primary key, sid uuid not null) on commit drop;
insert into s values ('p', tests.sessao(pg_temp.u(1))), ('q', tests.sessao(pg_temp.u(2))),
                     ('e', tests.sessao(pg_temp.u(3), 'aal2', interval '0', true));
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;
grant select on s to authenticated;

-- Prêmios: só os deste teste ficam ativos (10 com estoque, 15 esgotado, 25 com estoque, 40 inativo).
update public.reward_products set ativo = false where ativo;
insert into public.reward_products (nome, faixa_pontos, modelo, estoque_total, reservado, ativo, ordem) values
  ('Leit 10', 10, 'Modelo 10', 5, 1, true, 1), ('Leit 15', 15, 'Modelo 15', 2, 2, true, 2),
  ('Leit 25', 25, 'Modelo 25', 3, 0, true, 3), ('Leit 40', 40, 'Modelo 40', 3, 0, false, 4);

-- Cupons de P: um aprovado (30), um reprovado por foto ilegível, um reprovado por outro motivo, dois em análise (5 e 3).
-- Cinco com o mesmo created_at (empate no keyset).
create temp sequence chaves;
create function pg_temp.cupom(p_dono integer, p_status text, p_pontos integer, p_motivo text default null,
                              p_em timestamptz default now()) returns bigint language plpgsql as $$
declare
  v_n  bigint := nextval('chaves');
  v_id bigint;
begin
  insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados, status,
                               pontos_aprovados, reviewed_at, rejection_reason_id, created_at)
  values (pg_temp.u(p_dono), lpad(v_n::text, 44, '6'), '12345678000190', 'SP', '2610', '001', lpad(v_n::text, 9, '0'), p_pontos,
          p_status, case when p_status = 'aprovado' then p_pontos end, case when p_status <> 'em_analise' then now() end,
          (select m.id from public.rejection_reasons m where m.texto like p_motivo || '%'), p_em)
  returning id into v_id;
  insert into public.receipt_items (receipt_id, user_id, sku, qtd, pontos_unit) values (v_id, pg_temp.u(p_dono), 'trad', p_pontos, 1);
  return v_id;
end $$;
create temp table c (nome text primary key, id bigint not null) on commit drop;
insert into c values
  ('aprovado', pg_temp.cupom(1, 'aprovado', 30, null, now() - interval '5 days')),
  ('ileg', pg_temp.cupom(1, 'reprovado', 2, 'Foto ilegível', now() - interval '4 days')),
  ('itens', pg_temp.cupom(1, 'reprovado', 2, 'Itens declarados', now() - interval '3 days')),
  ('analise5', pg_temp.cupom(1, 'em_analise', 5, null, now() - interval '1 day')),
  ('analise3', pg_temp.cupom(1, 'em_analise', 3, null, now() - interval '1 day 1 minute'));
insert into c select 'empate' || n, pg_temp.cupom(1, 'em_analise', 1, null, now() - interval '2 days') from generate_series(1, 3) as n;
insert into c values ('de_q', pg_temp.cupom(2, 'em_analise', 7));
insert into public.points_ledger (user_id, tipo, valor, receipt_id)
values (pg_temp.u(1), 'credito_cupom', 30, (select id from c where nome = 'aprovado'));
-- Resgates de P: um solicitado (10) e um cancelado (10, devolvido).
insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, idempotency_key, endereco_hash,
                                cancelado_motivo, rastreio, created_at)
values (pg_temp.u(1), (select id from public.reward_products where nome = 'Leit 10'), 10, 'solicitado', 'retirada', gen_random_uuid(),
        repeat('e', 64), null, null, now() - interval '2 hours'),
       (pg_temp.u(1), (select id from public.reward_products where nome = 'Leit 10'), 10, 'cancelado', 'retirada', gen_random_uuid(),
        null, 'motivo interno de teste', 'BR123', now() - interval '1 hour');
insert into public.points_ledger (user_id, tipo, valor, redemption_id)
select pg_temp.u(1), 'debito_resgate', -10, d.id from public.redemptions d where d.user_id = pg_temp.u(1);
insert into public.points_ledger (user_id, tipo, valor, redemption_id)
select pg_temp.u(1), 'devolucao_resgate', 10, d.id from public.redemptions d where d.user_id = pg_temp.u(1) and d.status = 'cancelado';
insert into public.redemption_events (redemption_id, user_id, status, at)
select d.id, pg_temp.u(1), e.st, d.created_at + e.dt
  from public.redemptions d
 cross join (values ('solicitado', interval '0'), ('cancelado', interval '5 minutes')) as e (st, dt)
 where d.user_id = pg_temp.u(1) and (e.st = 'solicitado' or d.status = 'cancelado');

-- =====================================================================================================================
-- Regras públicas (S05-P5)
-- =====================================================================================================================
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select set_config('t.regras', public.regras_publicas()::text, true);
reset role;
select is((select array_agg(k order by k) from jsonb_object_keys(current_setting('t.regras')::jsonb) as k),
  array['cadastro_fim', 'compras_fim', 'compras_inicio', 'foto_max_bytes', 'idade_minima', 'max_cupons_dia',
        'max_fotos_cupom', 'max_pontos_cpf', 'max_pontos_cupom', 'modelos_aceitos', 'prazo_analise_h', 'suporte_url',
        'termos'],
  'regras públicas (anon): só a lista fechada (sem risco, amostra, captcha nem modo de instabilidade)');
select results_eq(
  $$ select r -> 'max_cupons_dia', r -> 'prazo_analise_h', r -> 'termos' ->> 'regulamento', r -> 'suporte_url'
       from (select current_setting('t.regras')::jsonb as r) x $$,
  $$ select (select valor from public.settings where chave = 'max_cupons_dia'), (select valor from public.settings where chave = 'prazo_analise_h'),
            (select valor #>> '{}' from public.settings where chave = 'versao_regulamento'), 'null'::jsonb $$,
  'os valores vêm de settings; suporte_url nulo até a Baly definir');
select is(current_setting('t.regras')::text !~ '(sinais_pesos|risco_alto|amostra|captcha|instabilidade|chave_limite)', true,
  'nenhum parâmetro interno vaza');

-- =====================================================================================================================
-- Cartela (S05-P1, P2)
-- =====================================================================================================================
-- Desde a brindes_por_faixa (S-09): sem disponível nem usados (não há débito); acumulado até o teto, as faixas com o
-- brinde de cada uma e a próxima faixa; o estoque não aparece.
select set_config('t.cartela', public.cartela(pg_temp.u(1), pg_temp.sid('p'))::text, true);
select results_eq(
  $$ select (x ->> 'acumulado')::integer, (x ->> 'teto')::integer, (x ->> 'pontos_perdidos')::integer, (x ->> 'em_analise')::integer,
            x ? 'disponivel' or x ? 'usados'
       from (select current_setting('t.cartela')::jsonb as x) y $$,
  $$ values (30, 200, 0, 11, false) $$,
  'cartela: acumulado, teto, pontos perdidos e em análise = soma dos declarados (sem disponível nem usados)');
select is(current_setting('t.cartela')::jsonb -> 'proxima_faixa', 'null'::jsonb,
  'próxima faixa: nenhuma ativa acima dos 30 acumulados (a de 40 está inativa)');
select results_eq(
  $$ select x ->> 'nome', (x ->> 'atingida')::boolean, x -> 'brinde', x ? 'estado' or x ? 'disponivel'
       from jsonb_array_elements(current_setting('t.cartela')::jsonb -> 'faixas') with ordinality as a (x, i) order by i $$,
  $$ values ('Leit 10', true, 'null'::jsonb, false), ('Leit 15', true, 'null'::jsonb, false), ('Leit 25', true, 'null'::jsonb, false) $$,
  'faixas: só as ativas, atingidas até o acumulado (a esgotada também: o estoque não conta), sem brinde de faixa');
select results_eq(
  $$ select x ->> 'tipo', x ->> 'status', (x ->> 'pontos')::integer
       from jsonb_array_elements(current_setting('t.cartela')::jsonb -> 'atividade') with ordinality as a (x, i) order by i $$,
  $$ values ('brinde', 'cancelado', 0), ('brinde', 'solicitado', -10), ('cupom', 'em_analise', 5), ('cupom', 'em_analise', 3),
            ('cupom', 'em_analise', 1) $$,
  'atividade: os 5 últimos movimentos (o resgate antigo ainda com o débito; cancelado 0; em análise pelo declarado)');
update public.reward_products set reservado = 0 where nome = 'Leit 15';
select is(public.cartela(pg_temp.u(1), pg_temp.sid('p')) -> 'faixas', current_setting('t.cartela')::jsonb -> 'faixas',
  'repor o estoque não muda a cartela');
insert into public.points_ledger (user_id, tipo, valor, receipt_id)
values (pg_temp.u(1), 'estorno_cupom', -40, (select id from c where nome = 'aprovado'));
select results_eq(
  $$ select (x ->> 'acumulado')::integer, x -> 'proxima_faixa' ->> 'nome', (x -> 'proxima_faixa' ->> 'faltam')::integer
       from (select public.cartela(pg_temp.u(1), pg_temp.sid('p')) as x) y $$,
  $$ values (0, 'Leit 10', 10) $$,
  'acumulado negativo depois do estorno: a cartela mostra 0 e a próxima faixa é a primeira');
select throws_ok($$ select public.cartela(pg_temp.u(1), pg_temp.sid('q')) $$, '28000', 'not_authenticated', 'sessão de outra pessoa');
select throws_ok($$ select public.cartela(pg_temp.u(3), pg_temp.sid('e')) $$, '42501', 'profile_not_found', 'equipe não tem cartela');

-- =====================================================================================================================
-- Histórico de cupons (S05-P3)
-- =====================================================================================================================
create function pg_temp.cupons(p_antes jsonb, p_limite integer, p_id bigint default null, p_sessao text default 'p',
                               p_dono integer default 1) returns jsonb language sql as $$
  select public.historico_cupons(pg_temp.u(p_dono), pg_temp.sid(p_sessao), (p_antes ->> 'em')::timestamptz,
                                 (p_antes ->> 'id')::bigint, p_limite, p_id);
$$;
create function pg_temp.paginas(p_limite integer) returns bigint[] language plpgsql as $$
declare
  v_ids    bigint[] := '{}';
  v_pagina jsonb;
  v_antes  jsonb := null;
begin
  loop
    v_pagina := pg_temp.cupons(v_antes, p_limite);
    v_ids := v_ids || array(select (x ->> 'id')::bigint from jsonb_array_elements(v_pagina -> 'itens') as x);
    v_antes := v_pagina -> 'proximo';
    exit when v_antes is null or v_antes = 'null'::jsonb;
  end loop;
  return v_ids;
end $$;
select is(pg_temp.paginas(2),
  array(select r.id from public.receipts r where r.user_id = pg_temp.u(1) order by r.created_at desc, r.id desc),
  'keyset de 2 em 2, com created_at empatado: nem repete nem falta, em ordem decrescente');
select results_eq(
  $$ select x ->> 'status', (x ->> 'pontos')::integer, (x ->> 'pode_reenviar')::boolean, x ->> 'motivo' is not null, x ? 'prazo_ate',
            x -> 'itens' -> 0 ->> 'sku', x ->> 'emitido_aamm' || ' ' || (x ->> 'emissao'), x ->> 'protocolo' = 'C-' || (x ->> 'id')
       from jsonb_array_elements(pg_temp.cupons(null, 200) -> 'itens') as x
      where (x ->> 'id')::bigint in (select id from c where nome in ('aprovado', 'ileg', 'itens', 'analise5'))
      order by (x ->> 'id')::bigint $$,
  $$ values ('aprovado', 30, false, false, true, 'trad', '2610 10/2026', true),
            ('reprovado', 0, true, true, true, 'trad', '2610 10/2026', true),
            ('reprovado', 0, false, true, true, 'trad', '2610 10/2026', true),
            ('em_analise', 5, false, false, true, 'trad', '2610 10/2026', true) $$,
  'pontos por status, motivo do reprovado, emissão em mês e reenvio só para "Foto ilegível"');
select is((pg_temp.cupons(null, 200) -> 'itens' -> 0 ->> 'prazo_ate')::timestamptz, now() - interval '1 day' + interval '48 hours',
  'cupom em análise traz o prazo (envio + prazo de análise)');
update public.receipts set reenvio_de = (select id from c where nome = 'ileg') where id = (select id from c where nome = 'analise3');
select is((select (x ->> 'pode_reenviar')::boolean from jsonb_array_elements(pg_temp.cupons(null, 200) -> 'itens') as x
            where (x ->> 'id')::bigint = (select id from c where nome = 'ileg')), false, 'já reenviado: não reenvia de novo');
select is(jsonb_array_length(pg_temp.cupons(null, 20, (select id from c where nome = 'de_q')) -> 'itens'), 0,
  'p_id de cupom de outra pessoa: vazio');
select is(jsonb_array_length(pg_temp.cupons(null, 20, (select id from c where nome = 'ileg')) -> 'itens'), 1, 'p_id do próprio cupom: um só');
select is(jsonb_array_length(pg_temp.cupons(null, 5000) -> 'itens'), 8, 'limite acima de 200 é cortado (aqui, os 8 cupons de P)');
select throws_ok($$ select public.historico_cupons(pg_temp.u(1), pg_temp.sid('p'), now(), null, 20, null) $$, '22023', 'invalid_input',
  'cursor pela metade é recusado');
select ok(pg_temp.cupons(null, 200)::text !~ '"(risk_score|risco|sinais|signals|pagina_obrigatoria|pagina_motivos|device_hash|ip_hash)"',
  'o participante nunca vê score, sinais, página obrigatória, aparelho nem IP');

-- =====================================================================================================================
-- Histórico de resgates (S05-P4)
-- =====================================================================================================================
select set_config('t.resg', public.historico_resgates(pg_temp.u(1), pg_temp.sid('p'), null, null, 20)::text, true);
select results_eq(
  $$ select x ->> 'status', (x ->> 'cancelado')::boolean, x -> 'premio' ->> 'modelo',
            (select array_agg(e ->> 'status' order by i) from jsonb_array_elements(x -> 'eventos') with ordinality as ev (e, i))
       from jsonb_array_elements(current_setting('t.resg')::jsonb -> 'itens') with ordinality as a (x, n) order by n $$,
  $$ values ('cancelado', true, 'Modelo 10', array['solicitado', 'cancelado']), ('solicitado', false, 'Modelo 10', array['solicitado']) $$,
  'resgates em ordem decrescente, com a linha do tempo em ordem e o cancelado marcado');
select ok(current_setting('t.resg')::text !~ '"(endereco_enc|endereco_hash|idempotency_key|cancelado_motivo)"'
          and current_setting('t.resg')::text !~ 'motivo interno',
  'sem endereço, hash, chave de idempotência nem motivo interno do cancelamento');
select is(public.historico_resgates(pg_temp.u(2), pg_temp.sid('q'), null, null, 20) -> 'itens', '[]'::jsonb, 'Q não vê os resgates de P');
select is(jsonb_array_length(public.historico_resgates(pg_temp.u(1), pg_temp.sid('p'), null, null, 1) -> 'itens'), 1,
  'limite 1: um resgate e o cursor');

-- =====================================================================================================================
-- Prêmios para quem está logado (S-05 item 5)
-- =====================================================================================================================
select results_eq(
  $$ select x ->> 'nome', (x ->> 'atingida')::boolean, x ? 'estado' or x ? 'disponivel'
       from jsonb_array_elements(public.premios_logado(pg_temp.u(1), pg_temp.sid('p'))) with ordinality as a (x, i) order by i $$,
  $$ values ('Leit 10', false, false), ('Leit 15', false, false), ('Leit 25', false, false) $$,
  'prêmios logado (S-09): as faixas ativas, por pontos, com atingida e sem estoque (o inativo não aparece)');
select throws_ok($$ select public.premios_logado(pg_temp.u(1), pg_temp.sid('q')) $$, '28000', 'not_authenticated',
  'prêmios logado com a sessão de outra pessoa');

-- =====================================================================================================================
-- Resumo (A1) e termos novos (P-066)
-- =====================================================================================================================
insert into public.consents (user_id, tipo, versao, concedido) values
  (pg_temp.u(1), 'regulamento', '0.9', true), (pg_temp.u(1), 'privacidade', private.setting('versao_privacidade') #>> '{}', true),
  (pg_temp.u(2), 'regulamento', private.setting('versao_regulamento') #>> '{}', true),
  (pg_temp.u(2), 'privacidade', private.setting('versao_privacidade') #>> '{}', true);
select results_eq(
  $$ select (x ->> 'em_analise')::integer, (x ->> 'total_cupons')::integer, (x ->> 'total_resgates')::integer,
            (x ->> 'termos_pendentes')::boolean, x ? 'nome' and x ? 'saldo' and x ? 'nao_lidas'
       from (select public.account_summary(pg_temp.u(1), pg_temp.sid('p')) as x) y $$,
  $$ values (11, 8, 2, true, true) $$,
  'resumo: em análise, total de cupons e de resgates e termos pendentes (regulamento numa versão antiga)');
select is(public.account_summary(pg_temp.u(2), pg_temp.sid('q')) ->> 'termos_pendentes', 'false', 'Q aceitou as versões vigentes');
select is(public.accept_terms(pg_temp.u(1), pg_temp.sid('p'), repeat('a', 64)), '{"ok": true, "gravados": 1, "termos_pendentes": false}'::jsonb,
  'aceitar os termos grava só o que faltava (o regulamento novo)');
select is(public.account_summary(pg_temp.u(1), pg_temp.sid('p')) ->> 'termos_pendentes', 'false', 'depois do aceite, nada pendente');
select is(public.accept_terms(pg_temp.u(1), pg_temp.sid('p'), null) ->> 'gravados', '0', 'aceitar de novo não grava nada');
select throws_ok($$ select public.accept_terms(pg_temp.u(1), pg_temp.sid('p'), '1.2.3.4') $$, '22023', 'invalid_input', 'IP em claro é recusado');

-- =====================================================================================================================
-- Retenção do IP dos uploads (P-064) e o índice de "em análise"
-- =====================================================================================================================
insert into private.uploads_emitidos (id, user_id, path, status, motivo, ip_hash, device_hash, emitido_em, expira_em, processado_em)
select x.id, pg_temp.u(1), pg_temp.u(1)::text || '/' || x.id::text || '.jpg', x.st, case when x.st = 'recusado' then 'photo_not_jpeg' end,
       repeat('e', 64), repeat('d', 64), now() - x.idade, now() - x.idade + interval '5 minutes',
       case when x.st <> 'emitido' then now() - x.idade end
  from (values ('74000000-0000-4000-8000-0000000000a1'::uuid, 'recusado', interval '8 days'),
               ('74000000-0000-4000-8000-0000000000a2'::uuid, 'recusado', interval '6 days'),
               ('74000000-0000-4000-8000-0000000000a3'::uuid, 'emitido', interval '9 days')) as x (id, st, idade);
select ok(private.reter_uploads(10000) >= 1, 'o job de retenção roda');
select results_eq(
  $$ select u.id::text, u.ip_hash is null, u.device_hash is null from private.uploads_emitidos u where u.user_id = pg_temp.u(1) order by u.id $$,
  $$ values ('74000000-0000-4000-8000-0000000000a1', true, true), ('74000000-0000-4000-8000-0000000000a2', false, false),
            ('74000000-0000-4000-8000-0000000000a3', false, false) $$,
  'upload encerrado há mais de 7 dias perde o IP e o aparelho; o recente e o ainda emitido ficam');
select throws_ok($$ update private.uploads_emitidos set ip_hash = null where id = '74000000-0000-4000-8000-0000000000a3' $$,
  '23514', null, 'upload em andamento não fica sem IP (o limite por IP precisa dele)');
select has_index('public', 'receipts', 'receipts_em_analise_user_idx', 'índice de cupons em análise por participante');

-- Pela API, o participante não chama as leituras logadas (só o servidor, com a sessão conferida).
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(1), 'role', 'authenticated',
                                                          'session_id', pg_temp.sid('p'))::text, true);
set local role authenticated;
select throws_ok($$ select public.cartela('74000000-0000-4000-8000-000000000001', (select sid from s where nome = 'p')) $$,
  '42501', null, 'participante não chama cartela direto pela API');
reset role;

select * from finish();
rollback;
