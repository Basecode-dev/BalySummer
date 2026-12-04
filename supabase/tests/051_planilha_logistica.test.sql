-- planilha_logistica (S-19, 26/11/2026): a planilha da logística com os brindes que faltam enviar (endereço
-- conferido e separados), do prazo mais perto ao mais longe, até 5.000 (com a cifra do CPF desde 04/12, P-393); só a
-- logística; 5 por hora; cada
-- exportação com alerta à gestão.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('51000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('planilha51:' || p, 'sha256'), 'hex');
$$;
insert into auth.users (id, email)
select pg_temp.u(n), 'planilha-' || n || '@teste.local' from generate_series(1, 16) as n;
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em) values
  (pg_temp.u(1), 'logistica', 'Lia Logística', 'teste', now()), (pg_temp.u(2), 'auditor', 'Ana Auditora', 'teste', now()),
  (pg_temp.u(3), 'gestao', 'Gil Gestão', 'teste', now()), (pg_temp.u(4), 'logistica', 'Leo Logística', 'teste', now());
-- 10 a 16: participantes (o 11 tem celular no perfil e no pedido; o 12 só no perfil).
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, origem, uf, telefone_enc, created_at)
select pg_temp.u(n), 'Participante Planilha ' || n, pg_temp.h('cpf-' || n), 'v1:aXY=:Y3BmLWNpZnJh:dGFn', '1990-01-15',
       'teste', 'SP', 'v1:aXY=:cGVyZmlsLScgfHwgbg==:dGFn', now() - interval '20 days'
  from generate_series(10, 16) as n;
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('l', pg_temp.u(1), tests.sessao(pg_temp.u(1), 'aal2', interval '0', true)),
  ('a', pg_temp.u(2), tests.sessao(pg_temp.u(2), 'aal2', interval '0', true)),
  ('g', pg_temp.u(3), tests.sessao(pg_temp.u(3), 'aal2', interval '0', true)),
  ('l2', pg_temp.u(4), tests.sessao(pg_temp.u(4), 'aal2', interval '0', true));
create function pg_temp.planilha(p text) returns jsonb language sql as $$
  select public.logistics_sheet((select s.uid from s where s.nome = p), (select s.sid from s where s.nome = p));
$$;

insert into public.reward_products (nome, faixa_pontos, modelo, estoque_total, reservado, entregue, ativo) values
  ('Planilha Faixa', 98201, 'Ioiô da planilha', 50, 10, 0, false);
create function pg_temp.premio() returns bigint language sql as $$
  select w.id from public.reward_products w where w.nome = 'Planilha Faixa' and w.created_at = now();
$$;
insert into private.reward_models (nome, estoque_total, separado) values ('Modelo Planilha 51', 10, 1);
-- 11: endereço conferido, prazo em 2 dias, celular do pedido; 12: separado (com o modelo), prazo em 10 dias, celular
-- do perfil; 13: separado, atrasado; 14 a 16: em conferência, enviado e cancelado (ficam de fora).
insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, idempotency_key, origem,
                                confirmado_em, prazo_postagem_ate, endereco_enc, telefone_enc, reward_model_id,
                                cancelado_motivo, created_at)
select pg_temp.u(x.dono), pg_temp.premio(), 1, x.status, 'casa', gen_random_uuid(), 'faixa', now() - interval '5 days',
       now() + x.prazo, 'v1:aXY=:ZW5kZXJlY28tJyB8fCB4LmRvbm8=:dGFn', x.tel,
       case when x.dono = 12 then (select m.id from private.reward_models m where m.nome = 'Modelo Planilha 51') end,
       case when x.status = 'cancelado' then 'cancelado no teste da planilha' end, now() - interval '5 days'
  from (values (11, 'aprovado', interval '2 days', 'v1:aXY=:cGVkaWRv:dGFn'), (12, 'separado', interval '10 days', null),
               (13, 'separado', interval '-1 day', null), (14, 'solicitado', interval '3 days', null),
               (15, 'enviado', interval '3 days', null), (16, 'cancelado', interval '3 days', null))
       as x (dono, status, prazo, tel);
-- As linhas desta montagem, na ordem em que a planilha as traz.
create function pg_temp.nossas(p jsonb) returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(e order by t.o), '[]'::jsonb)
    from jsonb_array_elements(p -> 'itens') with ordinality as t (e, o)
   where e #>> '{participante,email}' like 'planilha-%@teste.local';
$$;

-- Quem executa
select ok(has_function_privilege('service_role', 'public.logistics_sheet(uuid, uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.logistics_sheet(uuid, uuid)', 'execute')
          and not has_function_privilege('anon', 'public.logistics_sheet(uuid, uuid)', 'execute'),
  'logistics_sheet: só o servidor executa');
select throws_ok($$ select public.logistics_sheet(gen_random_uuid(), gen_random_uuid()) $$, '42501', 'forbidden',
  'sem sessão da equipe, recusa');
select throws_ok($$ select pg_temp.planilha('a') $$, '42501', 'forbidden', 'o auditor não baixa a planilha');
select throws_ok($$ select pg_temp.planilha('g') $$, '42501', 'forbidden', 'a gestão não baixa a planilha');

-- A planilha
select set_config('t.p1', pg_temp.planilha('l')::text, true);
select is(
  array[current_setting('t.p1')::jsonb ->> 'ok', current_setting('t.p1')::jsonb ->> 'cortado',
        ((current_setting('t.p1')::jsonb ->> 'gerado_em')::timestamptz = now())::text],
  array['true', 'false', 'true'], 'ok, sem corte, gerada agora');
select is(
  (select array_agg(e #>> '{participante,nome}' order by o)
     from jsonb_array_elements(pg_temp.nossas(current_setting('t.p1')::jsonb)) with ordinality as t (e, o)),
  array['Participante Planilha 13', 'Participante Planilha 11', 'Participante Planilha 12'],
  'só os que faltam enviar (endereço conferido e separados), do prazo mais perto (o atrasado primeiro) ao mais longe');
select is(
  (select string_agg(k, ',' order by k collate "C")
     from jsonb_object_keys(pg_temp.nossas(current_setting('t.p1')::jsonb) -> 0) as k),
  'atrasado,confirmado_em,endereco_enc,entrega,faixa_pontos,id,modelo,modelo_escolhido,participante,prazo_postagem_ate,'
  'premio,protocolo,status,telefone_enc',
  'cada linha: as colunas da planilha e as cifras do celular e do endereço');
select is(
  (select string_agg(k, ',' order by k collate "C")
     from jsonb_object_keys(pg_temp.nossas(current_setting('t.p1')::jsonb) #> '{0,participante}') as k),
  'cpf_enc,email,id,nome', 'o participante: id (para decifrar), nome, e-mail e a cifra do CPF (P-393)');
select ok((select bool_and(e #>> '{participante,cpf_enc}' = 'v1:aXY=:Y3BmLWNpZnJh:dGFn')
             from jsonb_array_elements(pg_temp.nossas(current_setting('t.p1')::jsonb)) as t (e))
          and position('cpf_hash' in current_setting('t.p1')) = 0,
  'P-393: a cifra do CPF de cada linha, para a NF-e do envio; o HMAC do CPF nunca sai');
select is(pg_temp.nossas(current_setting('t.p1')::jsonb) -> 1,
  (select jsonb_build_object(
            'id', d.id, 'protocolo', d.protocolo, 'status', 'aprovado', 'premio', 'Planilha Faixa',
            'faixa_pontos', 98201, 'modelo', 'Ioiô da planilha', 'modelo_escolhido', null, 'entrega', 'casa',
            'confirmado_em', d.confirmado_em, 'prazo_postagem_ate', d.prazo_postagem_ate, 'atrasado', false,
            'participante', jsonb_build_object('id', pg_temp.u(11), 'nome', 'Participante Planilha 11',
                                               'email', 'planilha-11@teste.local',
                                               'cpf_enc', 'v1:aXY=:Y3BmLWNpZnJh:dGFn'),
            'telefone_enc', 'v1:aXY=:cGVkaWRv:dGFn', 'endereco_enc', d.endereco_enc)
     from public.redemptions d where d.user_id = pg_temp.u(11)),
  'endereço conferido: todos os campos, com o celular do pedido');
select is(
  array[pg_temp.nossas(current_setting('t.p1')::jsonb) #>> '{2,status}',
        pg_temp.nossas(current_setting('t.p1')::jsonb) #>> '{2,modelo_escolhido}',
        pg_temp.nossas(current_setting('t.p1')::jsonb) #>> '{2,telefone_enc}',
        pg_temp.nossas(current_setting('t.p1')::jsonb) #>> '{0,atrasado}'],
  array['separado', 'Modelo Planilha 51', 'v1:aXY=:cGVyZmlsLScgfHwgbg==:dGFn', 'true'],
  'separado: o modelo escolhido e, sem celular no pedido, o do perfil; o atrasado vem marcado');

-- A auditoria
select results_eq(
  $$ select a.actor, a.entidade, a.dados ->> 'cortado', (a.dados ->> 'linhas')::integer
       from public.audit_log a where a.acao = 'planilha_exportada' and a.alerta and a.at = now() $$,
  $$ select pg_temp.u(1), 'redemptions'::text, 'false'::text,
            jsonb_array_length(current_setting('t.p1')::jsonb -> 'itens') $$,
  'cada exportação: um alerta à gestão com quem baixou, quantas linhas e se cortou');
select ok('planilha_exportada' = any (private.acoes_de_alerta()), 'planilha_exportada é uma ação de alerta');
select is(private.audit_chaves('planilha_exportada'), array['linhas', 'cortado'], 'o painel mostra as linhas e o corte');
select ok(position('planilha-1' in (select string_agg(a.dados::text, '') from public.audit_log a
                                      where a.acao = 'planilha_exportada' and a.at = now())) = 0,
  'a auditoria não guarda dado pessoal (só a contagem)');

-- O limite: 5 por hora por pessoa
select is((select count(*)::integer from generate_series(2, 5) as n where (pg_temp.planilha('l') ->> 'ok')::boolean), 4,
  'até 5 planilhas por hora');
select set_config('t.p6', pg_temp.planilha('l')::text, true);
select is(
  array[current_setting('t.p6')::jsonb ->> 'ok', current_setting('t.p6')::jsonb ->> 'motivo',
        ((current_setting('t.p6')::jsonb ->> 'aguarde_s')::numeric > 0)::text],
  array['false', 'rate_limited', 'true'], 'a 6ª na mesma hora é recusada (devolvida, com quanto esperar)');
select is((select count(*)::integer from public.audit_log a where a.acao = 'planilha_exportada' and a.at = now()), 5,
  'a recusa não gera alerta');

-- O corte: mais de 5.000 brindes a enviar, as 5.000 de prazo mais perto
insert into auth.users (id, email)
select pg_temp.u(1000 + n), 'planilha-massa-' || n || '@teste.local' from generate_series(1, 5001) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, origem, uf, created_at)
select pg_temp.u(1000 + n), 'Participante Massa ' || n, pg_temp.h('massa-' || n), 'v1:aXY=:Y3BmLWNpZnJh:dGFn',
       '1990-01-15', 'teste', 'SP', now() - interval '20 days'
  from generate_series(1, 5001) as n;
insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, idempotency_key, origem,
                                confirmado_em, prazo_postagem_ate, created_at)
select pg_temp.u(1000 + n), pg_temp.premio(), 1, 'aprovado', 'retirada', gen_random_uuid(), 'faixa', now(),
       now() - interval '400 days' + n * interval '1 minute', now()
  from generate_series(1, 5001) as n;
select set_config('t.pc', pg_temp.planilha('l2')::text, true);
select is(
  array[jsonb_array_length(current_setting('t.pc')::jsonb -> 'itens')::text, current_setting('t.pc')::jsonb ->> 'cortado',
        current_setting('t.pc')::jsonb #>> '{itens,0,participante,nome}',
        current_setting('t.pc')::jsonb #>> '{itens,4999,participante,nome}'],
  array['5000', 'true', 'Participante Massa 1', 'Participante Massa 5000'],
  'com mais de 5.000: as 5.000 de prazo mais perto, e a planilha diz que cortou');
select is(
  (select a.dados from public.audit_log a
    where a.acao = 'planilha_exportada' and a.actor = pg_temp.u(4) and a.at = now()),
  '{"linhas": 5000, "cortado": true}'::jsonb, 'o alerta diz que cortou');

select * from finish();
rollback;
