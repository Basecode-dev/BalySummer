-- resgate_conta_impedida (Dia 5, revisão do banco; S-02, regra 2): o brinde concedido antes de a conta ficar impedida
-- (CPF que entrou na lista de impedidos ou que é de alguém da equipe) não é conferido nem avançado pela logística;
-- cancelar continua permitido. Desde a brindes_por_faixa (S-09), o brinde nasce da faixa, não de um pedido.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('7e000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('resgate-impedida:' || p, 'sha256'), 'hex');
$$;

-- P e Q participantes com 100 pontos; L logística; X, da equipe e revogado, tem o mesmo CPF que Q vai ter.
insert into auth.users (id, email)
select pg_temp.u(n), 'rimp-' || n || '@teste.local' from unnest(array[1, 2, 10, 11, 12]) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, origem) values
  (pg_temp.u(1), 'Paula Sintética', pg_temp.h('cpf-p'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'teste'),
  (pg_temp.u(2), 'Quinto Sintético', pg_temp.h('cpf-q'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'teste');
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em) values
  (pg_temp.u(10), 'logistica', 'Lia Sintética', 'teste', now()), (pg_temp.u(12), 'auditor', 'Ada Sintética', 'teste', now());
-- faixas_so_adm: só o administrador (auditor com a marca) ativa faixa.
update public.admin_roles set adm = true where user_id = pg_temp.u(12);
insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, status, pontos_declarados,
                             pontos_aprovados, reviewed_at)
select pg_temp.u(n), repeat('8', 40) || lpad(n::text, 4, '0'), '12345678000190', 'SP', '2610', '001', lpad(n::text, 9, '0'),
       'aprovado', 100, 100, now()
  from unnest(array[1, 2]) as n;
insert into public.points_ledger (user_id, tipo, valor, receipt_id)
select r.user_id, 'credito_cupom', 100, r.id from public.receipts r where r.user_id in (pg_temp.u(1), pg_temp.u(2));
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, reservado, ativo) values
  ('Rimp W1', 10, 'Modelo Rimp', 5.00, 20, 0, true), ('Rimp W2', 20, 'Modelo Rimp', 5.00, 20, 0, true),
  ('Rimp W3', 50, 'Modelo Rimp', 5.00, 20, 0, false);

create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('p', pg_temp.u(1), tests.sessao(pg_temp.u(1))),
  ('q', pg_temp.u(2), tests.sessao(pg_temp.u(2))),
  ('l', pg_temp.u(10), tests.sessao(pg_temp.u(10), 'aal2', interval '0', true)),
  ('adm', pg_temp.u(12), tests.sessao(pg_temp.u(12), 'aal2', interval '0', true));
-- Brinde da faixa como a aprovação o concede (nasce disponível), reservando a unidade, já com o resgate confirmado.
create function pg_temp.conceder(p text, p_w text) returns bigint language plpgsql as $$
declare
  v_w  public.reward_products;
  v_id bigint;
begin
  select * into v_w from public.reward_products w where w.nome = p_w;
  v_id := private.conceder_brinde((select s.uid from s where s.nome = p), v_w.id, v_w.nome, v_w.faixa_pontos,
                                  (select s.uid from s where s.nome = 'l'));
  update public.reward_products w set reservado = w.reservado + 1 where w.id = v_w.id;
  -- Liberado para a entrega como a liberação grava (regulamento_vs3; testado no 042).
  update public.redemptions d
     set status = 'solicitado', endereco_enc = 'v1:aXY=:ZW5kZXJlY28=:dGFn', endereco_hash = pg_temp.h('end-' || p),
         confirmado_em = now(), prazo_postagem_ate = now() + interval '30 days'
   where d.id = v_id;
  insert into public.redemption_events (redemption_id, user_id, status, por)
  values (v_id, (select s.uid from s where s.nome = p), 'solicitado', (select s.uid from s where s.nome = p));
  return v_id;
end
$$;
create function pg_temp.logistica(p_acao text, p_id bigint) returns text language plpgsql as $$
declare
  v_l s;
  v_a s;
begin
  select * into v_l from s where s.nome = 'l';
  select * into v_a from s where s.nome = 'adm';
  return case p_acao
    -- auditoria_resgates: a conferência e o cancelamento do pedido em conferência são do auditor.
    when 'conferir' then public.release_redemption(v_a.uid, v_a.sid, p_id) ->> 'status'
    when 'cancelar_em_conferencia' then public.cancel_redemption(v_a.uid, v_a.sid, p_id, 'conta impedida pelo regulamento') ->> 'status'
    when 'avancar'  then public.advance_redemption(v_l.uid, v_l.sid, p_id, null) ->> 'status'
    when 'cancelar' then public.cancel_redemption(v_l.uid, v_l.sid, p_id, 'conta impedida pelo regulamento') ->> 'status'
  end;
end
$$;

-- Dois brindes de P e um de Q, concedidos com a conta liberada. Um de P já conferido (controle: a conta estava ok).
select set_config('t.p1', pg_temp.conceder('p', 'Rimp W1')::text, true);
select set_config('t.p2', pg_temp.conceder('p', 'Rimp W2')::text, true);
select set_config('t.q1', pg_temp.conceder('q', 'Rimp W1')::text, true);
-- D30 (regulamento_vs3): o auditor abre o pedido antes de conferir.
select public.redemption_review_detail(s.uid, s.sid, current_setting('t.p2')::bigint) from s where s.nome = 'adm';
select is(pg_temp.logistica('conferir', current_setting('t.p2')::bigint), 'aprovado',
  'controle: com a conta liberada, a logística confere');

-- Depois do pedido: o CPF de P entra na lista de funcionários da Baly; o de Q é de alguém da equipe (revogado).
insert into private.staff_impedidos (cpf_hash, origem) values (pg_temp.h('cpf-p'), 'teste');
insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, ativado_em, revogado_em) values
  (pg_temp.u(11), 'auditor', 'Xavier Sintético', pg_temp.h('cpf-q'), 'teste', now() - interval '2 days', now() - interval '1 day');

select throws_ok($$ select pg_temp.logistica('conferir', current_setting('t.p1')::bigint) $$, '42501', 'account_blocked',
  'CPF que entrou na lista de impedidos depois do pedido: a conferência é recusada (código neutro)');
select throws_ok($$ select pg_temp.logistica('avancar', current_setting('t.p2')::bigint) $$, '42501', 'account_blocked',
  'resgate já conferido de conta que ficou impedida: o avanço também é recusado');
select throws_ok($$ select pg_temp.logistica('conferir', current_setting('t.q1')::bigint) $$, '42501', 'account_blocked',
  'CPF de alguém da equipe (mesmo revogado): a conferência é recusada');
select is(pg_temp.logistica('cancelar_em_conferencia', current_setting('t.p1')::bigint), 'cancelado',
  'só resta cancelar: funciona com a conta impedida');
select is(pg_temp.logistica('cancelar', current_setting('t.p2')::bigint), 'cancelado',
  'o resgate já conferido também pode ser cancelado');
select results_eq(
  $$ select d.status from public.redemptions d where d.user_id in (pg_temp.u(1), pg_temp.u(2)) order by d.id $$,
  $$ values ('cancelado'), ('cancelado'), ('solicitado') $$,
  'nenhum resgate de conta impedida avançou');
select set_config('t.ativou', public.set_reward_active(pg_temp.u(12), (select sid from s where nome = 'adm'),
                                                       (select id from public.reward_products where nome = 'Rimp W3'), true)::text, true);
select is(
  (select count(*)::integer from public.redemptions d
    where d.user_id in (pg_temp.u(1), pg_temp.u(2)) and d.reward_product_id = (select id from public.reward_products where nome = 'Rimp W3')),
  0, 'e a conta impedida não recebe brinde novo (nem retroativo, ao ativar uma faixa de 50 com 100 acumulados)');

select * from finish();
rollback;
