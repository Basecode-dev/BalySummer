-- planilha_logistica (S-19, 26/11/2026) e planilha_com_filtro (S-32, 29/12/2026): a planilha da logística com a
-- situação escolhida (ou todas), os brindes a enviar primeiro, do prazo mais perto ao mais longe, até 5.000. CPF,
-- celular e endereço (cifras) só nos brindes a enviar; o rastreio e a data do envio nos outros. Só a logística; 5 por
-- hora; cada exportação com alerta à gestão.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('51000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('planilha51:' || p, 'sha256'), 'hex');
$$;
insert into auth.users (id, email)
select pg_temp.u(n), 'planilha-' || n || '@teste.local' from generate_series(1, 18) as n;
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em) values
  (pg_temp.u(1), 'logistica', 'Lia Logística', 'teste', now()), (pg_temp.u(2), 'auditor', 'Ana Auditora', 'teste', now()),
  (pg_temp.u(3), 'gestao', 'Gil Gestão', 'teste', now()), (pg_temp.u(4), 'logistica', 'Leo Logística', 'teste', now());
-- 10 a 18: participantes (o 11 tem celular no perfil e no pedido; o 12 só no perfil).
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, origem, uf, telefone_enc, created_at)
select pg_temp.u(n), 'Participante Planilha ' || n, pg_temp.h('cpf-' || n), 'v1:aXY=:Y3BmLWNpZnJh:dGFn', '1990-01-15',
       'teste', 'SP', 'v1:aXY=:cGVyZmlsLScgfHwgbg==:dGFn', now() - interval '20 days'
  from generate_series(10, 18) as n;
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('l', pg_temp.u(1), tests.sessao(pg_temp.u(1), 'aal2', interval '0', true)),
  ('a', pg_temp.u(2), tests.sessao(pg_temp.u(2), 'aal2', interval '0', true)),
  ('g', pg_temp.u(3), tests.sessao(pg_temp.u(3), 'aal2', interval '0', true)),
  ('l2', pg_temp.u(4), tests.sessao(pg_temp.u(4), 'aal2', interval '0', true));
create function pg_temp.planilha(p text, p_status text default null) returns jsonb language sql as $$
  select public.logistics_sheet((select s.uid from s where s.nome = p), (select s.sid from s where s.nome = p), p_status);
$$;

insert into public.reward_products (nome, faixa_pontos, modelo, estoque_total, reservado, entregue, ativo) values
  ('Planilha Faixa', 98201, 'Ioiô da planilha', 50, 10, 0, false);
create function pg_temp.premio() returns bigint language sql as $$
  select w.id from public.reward_products w where w.nome = 'Planilha Faixa' and w.created_at = now();
$$;
insert into private.reward_models (nome, estoque_total, separado) values ('Modelo Planilha 51', 10, 1);
-- 11: endereço conferido, prazo em 2 dias, celular do pedido; 12: separado (com o modelo), prazo em 10 dias, celular
-- do perfil; 13: separado, atrasado; 14: em conferência (sempre de fora); 15: enviado, com rastreio; 16: cancelado;
-- 17: separado de novo, depois de extraviado; 18: entregue, enviado antes do 15.
insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, idempotency_key, origem,
                                confirmado_em, prazo_postagem_ate, endereco_enc, telefone_enc, reward_model_id,
                                cancelado_motivo, created_at)
select pg_temp.u(x.dono), pg_temp.premio(), 1, x.status, 'casa', gen_random_uuid(), 'faixa', now() - interval '5 days',
       now() + x.prazo, 'v1:aXY=:ZW5kZXJlY28tJyB8fCB4LmRvbm8=:dGFn', x.tel,
       case when x.dono = 12 then (select m.id from private.reward_models m where m.nome = 'Modelo Planilha 51') end,
       case when x.status = 'cancelado' then 'cancelado no teste da planilha' end, now() - interval '5 days'
  from (values (11, 'aprovado', interval '2 days', 'v1:aXY=:cGVkaWRv:dGFn'), (12, 'separado', interval '10 days', null),
               (13, 'separado', interval '-1 day', null), (14, 'solicitado', interval '3 days', null),
               (15, 'enviado', interval '3 days', null), (16, 'cancelado', interval '3 days', null),
               (17, 'separado', interval '20 days', null), (18, 'entregue', interval '3 days', null))
       as x (dono, status, prazo, tel);
update public.redemptions d set rastreio = 'AA123456789BR', rastreio_url = 'https://rastreamento.correios.com.br/app/51'
 where d.user_id = pg_temp.u(15);
insert into public.redemption_events (redemption_id, user_id, status, por, at)
select d.id, d.user_id, x.status, pg_temp.u(1), now() - x.ha
  from (values (15, 'enviado', interval '4 days'), (15, 'separado', interval '3 days'), (15, 'enviado', interval '1 day'),
               (17, 'enviado', interval '2 days'), (17, 'separado', interval '1 day'),
               (18, 'enviado', interval '3 days'), (18, 'entregue', interval '1 hour')) as x (dono, status, ha)
  join public.redemptions d on d.user_id = pg_temp.u(x.dono);
-- As linhas desta montagem, na ordem em que a planilha as traz.
create function pg_temp.nossas(p jsonb) returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(e order by t.o), '[]'::jsonb)
    from jsonb_array_elements(p -> 'itens') with ordinality as t (e, o)
   where e #>> '{participante,email}' like 'planilha-%@teste.local';
$$;

-- Os números dos participantes desta montagem, na ordem da planilha.
create function pg_temp.donos(p jsonb) returns text language sql immutable as $$
  select string_agg(replace(e #>> '{participante,nome}', 'Participante Planilha ', ''), ',' order by t.o)
    from jsonb_array_elements(pg_temp.nossas(p)) with ordinality as t (e, o);
$$;

-- Quem executa
select ok(has_function_privilege('service_role', 'public.logistics_sheet(uuid, uuid, text)', 'execute')
          and not has_function_privilege('authenticated', 'public.logistics_sheet(uuid, uuid, text)', 'execute')
          and not has_function_privilege('anon', 'public.logistics_sheet(uuid, uuid, text)', 'execute'),
  'logistics_sheet: só o servidor executa');
select ok(to_regprocedure('public.logistics_sheet(uuid, uuid)') is null, 'S-32: a assinatura antiga saiu');
select throws_ok($$ select public.logistics_sheet(gen_random_uuid(), gen_random_uuid(), null) $$, '42501', 'forbidden',
  'sem sessão da equipe, recusa');
select throws_ok($$ select pg_temp.planilha('a') $$, '42501', 'forbidden', 'o auditor não baixa a planilha');
select throws_ok($$ select pg_temp.planilha('g') $$, '42501', 'forbidden', 'a gestão não baixa a planilha');
select throws_ok($$ select pg_temp.planilha('l', 'solicitado') $$, '22023', 'invalid_input',
  'S-32: em conferência não é situação da logística (recusa antes de contar o limite)');

-- A planilha: todas as situações e uma por uma (as 5 da hora)
select set_config('t.p1', pg_temp.planilha('l')::text, true);
select set_config('t.apr', pg_temp.planilha('l', 'aprovado')::text, true);
select set_config('t.sep', pg_temp.planilha('l', 'separado')::text, true);
select set_config('t.env', pg_temp.planilha('l', 'enviado')::text, true);
select set_config('t.can', pg_temp.planilha('l', 'cancelado')::text, true);
select is(
  array[current_setting('t.p1')::jsonb ->> 'ok', current_setting('t.p1')::jsonb ->> 'cortado',
        ((current_setting('t.p1')::jsonb ->> 'gerado_em')::timestamptz = now())::text],
  array['true', 'false', 'true'], 'ok, sem corte, gerada agora');
select is(pg_temp.donos(current_setting('t.p1')::jsonb), '13,11,12,17,15,18,16',
  'todas: os a enviar pelo prazo (o atrasado primeiro), os enviados do mais recente ao mais antigo e o cancelado; o em '
  'conferência nunca');
select is(
  array[pg_temp.donos(current_setting('t.apr')::jsonb), pg_temp.donos(current_setting('t.sep')::jsonb),
        pg_temp.donos(current_setting('t.env')::jsonb), pg_temp.donos(current_setting('t.can')::jsonb)],
  array['11', '13,12,17', '15', '16'], 'S-32: cada situação, só as linhas dela');
select ok((select bool_and(e ->> 'status' = 'enviado')
             from jsonb_array_elements(current_setting('t.env')::jsonb -> 'itens') as t (e)),
  'S-32: em "enviado", nenhuma linha de outra situação (o banco todo)');
select is(
  (select string_agg(k, ',' order by k collate "C")
     from jsonb_object_keys(pg_temp.nossas(current_setting('t.p1')::jsonb) -> 0) as k),
  'atrasado,confirmado_em,endereco_enc,entrega,enviada_em,faixa_pontos,id,modelo,modelo_escolhido,participante,'
  'prazo_postagem_ate,premio,protocolo,rastreio,rastreio_url,status,telefone_enc',
  'cada linha: as colunas da planilha e as cifras do celular e do endereço');
select is(
  (select string_agg(k, ',' order by k collate "C")
     from jsonb_object_keys(pg_temp.nossas(current_setting('t.p1')::jsonb) #> '{0,participante}') as k),
  'cpf_enc,email,id,nome', 'o participante: id (para decifrar), nome, e-mail e a cifra do CPF (P-393)');
select ok((select bool_and(e #>> '{participante,cpf_enc}' = 'v1:aXY=:Y3BmLWNpZnJh:dGFn'
                           and e ->> 'telefone_enc' is not null and e ->> 'endereco_enc' is not null)
             from jsonb_array_elements(pg_temp.nossas(current_setting('t.p1')::jsonb)) as t (e)
            where e ->> 'status' in ('aprovado', 'separado'))
          and position('cpf_hash' in current_setting('t.p1')) = 0,
  'P-393: a cifra do CPF, do celular e do endereço de cada brinde a enviar; o HMAC do CPF nunca sai');
select ok((select count(*) = 3 and bool_and(e #>> '{participante,cpf_enc}' is null and e ->> 'telefone_enc' is null
                                            and e ->> 'endereco_enc' is null)
             from jsonb_array_elements(pg_temp.nossas(current_setting('t.p1')::jsonb)) as t (e)
            where e ->> 'status' not in ('aprovado', 'separado')),
  'S-32: enviado, entregue e cancelado vêm sem CPF, celular nem endereço');
select is(pg_temp.nossas(current_setting('t.apr')::jsonb) -> 0,
  (select jsonb_build_object(
            'id', d.id, 'protocolo', d.protocolo, 'status', 'aprovado', 'premio', 'Planilha Faixa',
            'faixa_pontos', 98201, 'modelo', 'Ioiô da planilha', 'modelo_escolhido', null, 'entrega', 'casa',
            'confirmado_em', d.confirmado_em, 'prazo_postagem_ate', d.prazo_postagem_ate, 'atrasado', false,
            'participante', jsonb_build_object('id', pg_temp.u(11), 'nome', 'Participante Planilha 11',
                                               'email', 'planilha-11@teste.local',
                                               'cpf_enc', 'v1:aXY=:Y3BmLWNpZnJh:dGFn'),
            'telefone_enc', 'v1:aXY=:cGVkaWRv:dGFn', 'endereco_enc', d.endereco_enc,
            'rastreio', null, 'rastreio_url', null, 'enviada_em', null)
     from public.redemptions d where d.user_id = pg_temp.u(11)),
  'endereço conferido: todos os campos, com o celular do pedido');
select is(pg_temp.nossas(current_setting('t.env')::jsonb) -> 0,
  (select jsonb_build_object(
            'id', d.id, 'protocolo', d.protocolo, 'status', 'enviado', 'premio', 'Planilha Faixa',
            'faixa_pontos', 98201, 'modelo', 'Ioiô da planilha', 'modelo_escolhido', null, 'entrega', 'casa',
            'confirmado_em', d.confirmado_em, 'prazo_postagem_ate', d.prazo_postagem_ate, 'atrasado', false,
            'participante', jsonb_build_object('id', pg_temp.u(15), 'nome', 'Participante Planilha 15',
                                               'email', 'planilha-15@teste.local', 'cpf_enc', null),
            'telefone_enc', null, 'endereco_enc', null, 'rastreio', 'AA123456789BR',
            'rastreio_url', 'https://rastreamento.correios.com.br/app/51', 'enviada_em', now() - interval '1 day')
     from public.redemptions d where d.user_id = pg_temp.u(15)),
  'S-32: enviado: o código, o link e a data do último envio');
select is(
  array[pg_temp.nossas(current_setting('t.sep')::jsonb) #>> '{1,status}',
        pg_temp.nossas(current_setting('t.sep')::jsonb) #>> '{1,modelo_escolhido}',
        pg_temp.nossas(current_setting('t.sep')::jsonb) #>> '{1,telefone_enc}',
        pg_temp.nossas(current_setting('t.sep')::jsonb) #>> '{0,atrasado}'],
  array['separado', 'Modelo Planilha 51', 'v1:aXY=:cGVyZmlsLScgfHwgbg==:dGFn', 'true'],
  'separado: o modelo escolhido e, sem celular no pedido, o do perfil; o atrasado vem marcado');
select ok(pg_temp.nossas(current_setting('t.sep')::jsonb) #> '{2,enviada_em}' = 'null'::jsonb,
  'S-32: o extraviado que voltou para a separação vem sem a data do envio antigo');

-- A auditoria
select results_eq(
  $$ select a.actor, a.entidade, a.dados ->> 'cortado', (a.dados ->> 'linhas')::integer
       from public.audit_log a
      where a.acao = 'planilha_exportada' and a.alerta and a.at = now() and a.dados ->> 'situacao' = 'todas' $$,
  $$ select pg_temp.u(1), 'redemptions'::text, 'false'::text,
            jsonb_array_length(current_setting('t.p1')::jsonb -> 'itens') $$,
  'cada exportação: um alerta à gestão com quem baixou, quantas linhas e se cortou');
select is(
  (select array_agg(a.dados ->> 'situacao' order by a.id) from public.audit_log a
    where a.acao = 'planilha_exportada' and a.alerta and a.at = now()),
  array['todas', 'aprovado', 'separado', 'enviado', 'cancelado'], 'S-32: o alerta diz qual situação foi exportada');
select ok('planilha_exportada' = any (private.acoes_de_alerta()), 'planilha_exportada é uma ação de alerta');
select is(private.audit_chaves('planilha_exportada'), array['situacao', 'linhas', 'cortado'],
  'o painel mostra a situação, as linhas e o corte');
select ok(position('planilha-1' in (select string_agg(a.dados::text, '') from public.audit_log a
                                      where a.acao = 'planilha_exportada' and a.at = now())) = 0,
  'a auditoria não guarda dado pessoal (só a contagem)');

-- O limite: 5 por hora por pessoa, somando as situações (a recusa da situação de fora não contou)
select set_config('t.p6', pg_temp.planilha('l')::text, true);
select is(
  array[current_setting('t.can')::jsonb ->> 'ok', current_setting('t.p6')::jsonb ->> 'ok',
        current_setting('t.p6')::jsonb ->> 'motivo', ((current_setting('t.p6')::jsonb ->> 'aguarde_s')::numeric > 0)::text,
        (select count(*) from public.audit_log a where a.acao = 'planilha_exportada' and a.at = now())::text],
  array['true', 'false', 'rate_limited', 'true', '5'],
  'a 5ª passa; a 6ª na mesma hora é recusada (devolvida, com quanto esperar), sem alerta');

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
-- Os outros testes já provam a ordem; aqui, todas as situações: o corte não tira um a enviar para pôr um enviado.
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
  '{"linhas": 5000, "cortado": true, "situacao": "todas"}'::jsonb, 'o alerta diz que cortou');

select * from finish();
rollback;
