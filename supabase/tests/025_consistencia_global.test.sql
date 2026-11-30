-- Consistência que vale para quaisquer dados (Dia 5, revisão do banco) e a gestão que nunca fica vazia.
--
-- Exceção declarada à regra "conferir só o que o teste cria": aqui não há total nenhum, só igualdades linha a linha
-- entre o derivado e a sua origem, que precisam valer para todas as linhas do banco (o dev, o CI e o que vier):
--   - balances (saldo, acumulado, resgatado) = somas do livro-razão do usuário (o gatilho points_ledger_apply);
--   - reward_products.reservado = resgates não cancelados; entregue = resgates entregues.
-- Se uma linha divergir, o teste lista quem: é defeito no gatilho ou numa função, não dado de teste.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

select is_empty(
  $$ select coalesce(b.user_id, l.user_id)::text
       from public.balances b
       full join (select x.user_id, sum(x.valor) as saldo,
                         -- S-26: o complemento da correção pela gestão também é do cupom.
                         sum(x.valor) filter (where x.tipo in ('credito_cupom', 'complemento_cupom', 'estorno_cupom'))
                           as acumulado,
                         -sum(x.valor) filter (where x.tipo in ('debito_resgate', 'devolucao_resgate')) as resgatado
                    from public.points_ledger x group by x.user_id) l on l.user_id = b.user_id
      where b.user_id is null and l.saldo is distinct from 0
         or b.saldo     <> coalesce(l.saldo, 0)
         or b.acumulado <> coalesce(l.acumulado, 0)
         or b.resgatado <> coalesce(l.resgatado, 0) $$,
  'todo saldo é a soma do livro-razão (saldo, acumulado e resgatado), para qualquer usuário');

select is_empty(
  $$ select w.id::text || ': reservado ' || w.reservado || ', entregue ' || w.entregue
       from public.reward_products w
       left join (select d.reward_product_id,
                         count(*) filter (where d.status <> 'cancelado') as reservado,
                         count(*) filter (where d.status = 'entregue') as entregue
                    from public.redemptions d group by d.reward_product_id) r on r.reward_product_id = w.id
      where w.reservado <> coalesce(r.reservado, 0) or w.entregue <> coalesce(r.entregue, 0) $$,
  'todo prêmio: reservado = resgates não cancelados e entregue = resgates entregues');

-- ---------------------------------------------------------------------------------------------------------------------
-- A gestão nunca fica vazia (set_staff_role). O `ultimo_gestor` da função não é alcançável por um caminho legítimo:
-- quem pede é gestão ativa e não pode mudar o próprio papel, então sempre sobra ao menos uma. O que se prova é o que
-- ele protege: duas gestões não se tiram uma à outra.
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('7f000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
insert into auth.users (id, email) values (pg_temp.u(1), 'cg-g1@teste.local'), (pg_temp.u(2), 'cg-g2@teste.local');
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em) values
  (pg_temp.u(1), 'gestao', 'Gestão Um', 'teste', now()), (pg_temp.u(2), 'gestao', 'Gestão Dois', 'teste', now());
create temp table s (nome text primary key, sid uuid not null) on commit drop;
insert into s values
  ('g1', tests.sessao(pg_temp.u(1), 'aal2', interval '0', true)),
  ('g2', tests.sessao(pg_temp.u(2), 'aal2', interval '0', true));

select is(
  public.set_staff_role(pg_temp.u(1), (select sid from s where nome = 'g1'), pg_temp.u(2), 'leitura'),
  '{"nome": "Gestão Dois", "antes": "gestao", "depois": "leitura"}'::jsonb,
  'G1 tira a gestão de G2');
select throws_ok(
  $$ select public.set_staff_role(pg_temp.u(2), (select sid from s where nome = 'g2'), pg_temp.u(1), 'leitura') $$,
  '42501', 'forbidden', 'G2, que já não é gestão, não tira a gestão de G1 (a gestão não esvazia)');
select throws_ok(
  $$ select public.set_staff_role(pg_temp.u(1), (select sid from s where nome = 'g1'), pg_temp.u(1), 'leitura') $$,
  '42501', 'proprio_papel', 'e ninguém tira o próprio papel');

select * from finish();
rollback;
