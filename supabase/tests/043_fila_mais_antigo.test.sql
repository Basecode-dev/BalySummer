-- fila_mais_antigo (19/11, P-324): `claim_next_receipt` com `p_mais_antigo` reserva o cupom mais antigo elegível, no
-- lugar do sorteio por risco. O resto (papéis, filtro por sinal, reserva ativa, conta ligada) é o da moderacao_v2.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('fila-antigo:' || p, 'sha256'), 'hex');
$$;
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('74300000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
-- A1 e A2 auditores, G gestão, L logística; P1 e P2 participantes; F segura a fila que já existia no banco.
insert into auth.users (id, email)
select pg_temp.u(n), 'fila-antigo-' || n || '@teste.local' from unnest(array[1, 2, 3, 4, 20, 21, 90]) as n;
insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, ativado_em) values
  (pg_temp.u(1), 'auditor',   'Ana Um',     pg_temp.h('cpf-a1'), 'teste', now()),
  (pg_temp.u(2), 'auditor',   'Beto Dois',  pg_temp.h('cpf-a2'), 'teste', now()),
  (pg_temp.u(3), 'gestao',    'Gil Gestão', pg_temp.h('cpf-g'),  'teste', now()),
  (pg_temp.u(4), 'logistica', 'Lia Log',    pg_temp.h('cpf-l'),  'teste', now());
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem) values
  (pg_temp.u(20), 'Paula Um',   pg_temp.h('cpf-p1'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste'),
  (pg_temp.u(21), 'Paulo Dois', pg_temp.h('cpf-p2'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste');

create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('a1', pg_temp.u(1), tests.sessao(pg_temp.u(1), 'aal2', interval '0', true)),
  ('a2', pg_temp.u(2), tests.sessao(pg_temp.u(2), 'aal2', interval '0', true)),
  ('g',  pg_temp.u(3), tests.sessao(pg_temp.u(3), 'aal2', interval '0', true)),
  ('l',  pg_temp.u(4), tests.sessao(pg_temp.u(4), 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;

create temp sequence chaves;
create function pg_temp.cupom(p_dono integer, p_risco integer, p_idade interval, p_sinais text[] default '{}')
returns bigint language plpgsql as $$
declare
  v_n  bigint := nextval('chaves');
  v_id bigint;
begin
  insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados, risk_score,
                               sinais, signals, created_at)
  values (pg_temp.u(p_dono), lpad(v_n::text, 44, '6'), '12345678000190', 'SP', '2610', '001', lpad(v_n::text, 9, '0'),
          4, p_risco, p_sinais,
          (select coalesce(jsonb_agg(jsonb_build_object('codigo', x, 'peso', 0, 'params', '{}'::jsonb)), '[]'::jsonb)
             from unnest(p_sinais) as x),
          now() - p_idade)
  returning id into v_id;
  return v_id;
end $$;
create function pg_temp.antigo(p text, p_sinal text default null) returns bigint language sql as $$
  select (public.claim_next_receipt(pg_temp.uid(p), pg_temp.sid(p), p_sinal, true) ->> 'id')::bigint;
$$;
-- Devolve o cupom reservado à fila (como o "Liberar" faria), para a conferência seguinte.
create function pg_temp.soltar(p_id bigint) returns void language sql as $$
  update public.receipts set claimed_by = null, claimed_at = null, claimed_until = null where id = p_id;
$$;

-- A fila é global: os cupons que já estavam em análise ficam reservados ao usuário sem papel enquanto o teste durar.
update public.receipts set claimed_by = pg_temp.u(90), claimed_at = now(), claimed_until = now() + interval '1 day'
 where status = 'em_analise';

-- Do mais antigo ao mais novo; o risco é o contrário, para o sorteio de hoje nunca coincidir por acaso.
create temp table c (nome text primary key, id bigint not null) on commit drop;
insert into c values
  ('velho',   pg_temp.cupom(20, 0,  interval '9 days')),
  ('meio',    pg_temp.cupom(21, 10, interval '5 days', array['conta_nova'])),
  ('novo',    pg_temp.cupom(20, 99, interval '1 hour', array['conta_nova']));
create function pg_temp.c(p text) returns bigint language sql as $$ select c.id from c where c.nome = p $$;

-- ---------------------------------------------------------------------------------------------------------------------
select has_function('public', 'claim_next_receipt', array['uuid', 'uuid', 'text', 'boolean'],
  'claim_next_receipt(uuid, uuid, text, boolean) existe');
select hasnt_function('public', 'claim_next_receipt', array['uuid', 'uuid', 'text'],
  'a assinatura de três argumentos saiu (DROP)');
select ok(has_function_privilege('service_role', 'public.claim_next_receipt(uuid, uuid, text, boolean)', 'EXECUTE')
          and not has_function_privilege('authenticated', 'public.claim_next_receipt(uuid, uuid, text, boolean)', 'EXECUTE')
          and not has_function_privilege('anon', 'public.claim_next_receipt(uuid, uuid, text, boolean)', 'EXECUTE'),
  'só service_role executa');

select is(pg_temp.antigo('a1'), pg_temp.c('velho'), 'mais antigo: reserva o cupom de 9 dias, mesmo com risco 0');
select is((select claimed_by from public.receipts where id = pg_temp.c('velho')), pg_temp.uid('a1'),
  'o cupom fica reservado para quem pegou');
select is(pg_temp.antigo('a2'), pg_temp.c('meio'), 'o reservado por outro é pulado: o seguinte é o de 5 dias');
select throws_ok($$ select pg_temp.antigo('a1') $$, 'P0001', 'claim_active',
  'com reserva ativa, não pega outro (como no sorteio)');

select pg_temp.soltar(pg_temp.c('velho'));
select pg_temp.soltar(pg_temp.c('meio'));
select is(pg_temp.antigo('a1', 'conta_nova'), pg_temp.c('meio'), 'com filtro por sinal: o mais antigo daquele sinal');
select pg_temp.soltar(pg_temp.c('meio'));

select is(pg_temp.antigo('g'), pg_temp.c('velho'), 'a gestão também pega o mais antigo (gestao_audita)');
select pg_temp.soltar(pg_temp.c('velho'));

select throws_ok($$ select pg_temp.antigo('l') $$, '42501', 'forbidden', 'a logística não pega cupom');

-- Sem o parâmetro, o de sempre: sorteio entre os 10 primeiros por risco (aqui os três estão entre eles).
select ok((public.claim_next_receipt(pg_temp.uid('a2'), pg_temp.sid('a2'), null) ->> 'id')::bigint
          in (select id from c), 'sem p_mais_antigo, a chamada de três argumentos segue funcionando');

select is((select count(*)::integer from pg_indexes
            where schemaname = 'public' and tablename = 'receipts' and indexname = 'receipts_fila_antigo_idx'), 1,
  'índice parcial da fila por idade');

select * from finish();
rollback;
