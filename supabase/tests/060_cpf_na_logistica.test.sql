-- cpf_na_logistica (04/12/2026, P-393): o detalhe de Entregas traz a cifra do CPF do participante (a NF-e do envio
-- exige o CPF); só a logística; o HMAC do CPF nunca sai. A planilha é conferida em 051_planilha_logistica.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('60000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
insert into auth.users (id, email)
select pg_temp.u(n), 'cpf-logistica-' || n || '@teste.local' from generate_series(1, 10) as n;
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em) values
  (pg_temp.u(1), 'logistica', 'Lia Logística', 'teste', now()), (pg_temp.u(2), 'auditor', 'Ana Auditora', 'teste', now()),
  (pg_temp.u(3), 'gestao', 'Gil Gestão', 'teste', now());
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, origem, uf, created_at) values
  (pg_temp.u(10), 'Participante CPF 60', encode(extensions.digest('cpf60:10', 'sha256'), 'hex'),
   'v1:aXY=:Y3BmLTYw:dGFn', '1990-01-15', 'teste', 'SP', now() - interval '20 days');
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('l', pg_temp.u(1), tests.sessao(pg_temp.u(1), 'aal2', interval '0', true)),
  ('a', pg_temp.u(2), tests.sessao(pg_temp.u(2), 'aal2', interval '0', true)),
  ('g', pg_temp.u(3), tests.sessao(pg_temp.u(3), 'aal2', interval '0', true));
insert into public.reward_products (nome, faixa_pontos, modelo, estoque_total, reservado, entregue, ativo) values
  ('Faixa CPF 60', 98260, 'Ioiô do 60', 10, 1, 0, false);
insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, idempotency_key, origem,
                                confirmado_em, prazo_postagem_ate, endereco_enc, created_at)
select pg_temp.u(10), w.id, 1, 'aprovado', 'casa', gen_random_uuid(), 'faixa', now() - interval '2 days',
       now() + interval '20 days', 'v1:aXY=:ZW5kZXJlY282MA==:dGFn', now() - interval '2 days'
  from public.reward_products w where w.nome = 'Faixa CPF 60' and w.created_at = now();
create function pg_temp.detalhe(p text) returns jsonb language sql as $$
  select public.redemption_detail_logistics((select s.uid from s where s.nome = p), (select s.sid from s where s.nome = p),
           (select d.id from public.redemptions d where d.user_id = pg_temp.u(10)), null, 20);
$$;

select ok(has_function_privilege('service_role', 'public.redemption_detail_logistics(uuid, uuid, bigint, bigint, integer)', 'execute')
          and not has_function_privilege('authenticated', 'public.redemption_detail_logistics(uuid, uuid, bigint, bigint, integer)', 'execute')
          and not has_function_privilege('anon', 'public.redemption_detail_logistics(uuid, uuid, bigint, bigint, integer)', 'execute'),
  'redemption_detail_logistics: só o servidor executa');
select throws_ok($$ select pg_temp.detalhe('a') $$, '42501', 'forbidden', 'o auditor não abre o detalhe de Entregas');
select throws_ok($$ select pg_temp.detalhe('g') $$, '42501', 'forbidden', 'a gestão não abre o detalhe de Entregas');
select is(pg_temp.detalhe('l') -> 'participante',
  jsonb_build_object('id', pg_temp.u(10), 'nome', 'Participante CPF 60', 'cpf_enc', 'v1:aXY=:Y3BmLTYw:dGFn'),
  'a logística recebe o id (AAD), o nome e a cifra do CPF, para a NF-e do envio');
select ok(position('cpf_hash' in pg_temp.detalhe('l')::text) = 0, 'o HMAC do CPF nunca sai');

select * from finish();
rollback;
