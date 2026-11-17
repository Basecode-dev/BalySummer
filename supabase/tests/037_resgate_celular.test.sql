-- resgate_celular (10/11/2026, pedido da logística), na regulamento_vs3 (S-12, 17/11): o celular continua obrigatório
-- para o brinde sair, agora pelo perfil (a confirmação saiu): sem ele, o brinde fica aguardando; com ele, o brinde é
-- liberado e o pedido guarda a cifra do celular do perfil. A lista da logística traz os brindes abertos da mesma pessoa
-- e a liberação; o detalhe traz o celular cifrado (o do perfil no pedido antigo) e os outros brindes da mesma pessoa.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem: P1 com dois brindes (faixas A e B), sem endereço nem celular; P2 com um brinde e o celular no perfil (o
-- pedido dele simula um antigo, sem celular); A auditora, L logística.
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('e7000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('resgate-celular:' || p, 'sha256'), 'hex');
$$;
-- Cifra fictícia no formato do `cripto/` (v1:iv:cifra:tag).
create function pg_temp.cifra(p text) returns text language sql immutable as $$
  select 'v1:aXY=:' || encode(convert_to(p, 'UTF8'), 'base64') || ':dGFn';
$$;

update public.settings set valor = 'false' where chave = 'modo_instabilidade';
update public.settings set valor = '18' where chave = 'idade_minima';

insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 'celular-' || n || '@teste.local', now() from unnest(array[1, 2, 8, 9]) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem)
select pg_temp.u(n), 'Celular Sintética ' || n, pg_temp.h('cpf-' || n), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo',
       'teste'
  from unnest(array[1, 2]) as n;
update public.profiles set telefone_enc = pg_temp.cifra('perfil-2'), uf = 'SP' where id = pg_temp.u(2);
insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, ativado_em) values
  (pg_temp.u(8), 'auditor', 'Ana Auditora', pg_temp.h('cpf-a'), 'teste', now()),
  (pg_temp.u(9), 'logistica', 'Lia Logística', pg_temp.h('cpf-l'), 'teste', now());
create temp table s (n integer primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  (1, pg_temp.u(1), tests.sessao(pg_temp.u(1))),
  (2, pg_temp.u(2), tests.sessao(pg_temp.u(2))),
  (8, pg_temp.u(8), tests.sessao(pg_temp.u(8), 'aal2', interval '0', true)),
  (9, pg_temp.u(9), tests.sessao(pg_temp.u(9), 'aal2', interval '0', true));

insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo) values
  ('Faixa Celular A', 98410, 'Modelo A', 10, 10, false),
  ('Faixa Celular B', 98420, 'Modelo B', 10, 10, false);
create temp table b (nome text primary key, id bigint not null) on commit drop;
insert into b
select x.nome, private.conceder_brinde(pg_temp.u(x.dono), w.id, w.nome, w.faixa_pontos, pg_temp.u(x.dono))
  from (values ('p1a', 1, 'Faixa Celular A'), ('p1b', 1, 'Faixa Celular B'), ('p2a', 2, 'Faixa Celular A')) as x (nome, dono, faixa)
  join public.reward_products w on w.nome = x.faixa and w.created_at = now();

create function pg_temp.endereco(p_dono integer) returns jsonb language sql as $$
  select public.set_profile_address(s.uid, s.sid, pg_temp.cifra('end-' || p_dono), pg_temp.h('end-' || p_dono)) from s where s.n = p_dono;
$$;
create function pg_temp.celular(p_dono integer, p_telefone text, p_uf text) returns jsonb language sql as $$
  select public.set_profile_data(s.uid, s.sid, 'Celular Sintética ' || p_dono, '1990-01-15', p_telefone, p_uf)
    from s where s.n = p_dono;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- O celular obrigatório, agora pelo perfil
-- ---------------------------------------------------------------------------------------------------------------------
select hasnt_function('public', 'confirm_redemption', 'a confirmação com o celular saiu (regulamento_vs3): o celular vem do perfil');
select is(pg_temp.endereco(1) ->> 'brindes_liberados', '0', 'só com o endereço, nenhum brinde é liberado');
select is((select status from public.redemptions where id = (select id from b where nome = 'p1a')), 'disponivel',
  'sem celular, o brinde continua aguardando');
select throws_ok($$ select pg_temp.celular(1, pg_temp.cifra('cel'), 'sp') $$, '22023', 'invalid_input',
  'UF fora do formato, recusada');
select throws_ok($$ select pg_temp.celular(1, 'nao-e-cifra', 'SP') $$, '22023', 'invalid_input',
  'celular que não é cifra do servidor, recusado');

-- ---------------------------------------------------------------------------------------------------------------------
-- Com o celular: perfil e pedido
-- ---------------------------------------------------------------------------------------------------------------------
select is(pg_temp.celular(1, pg_temp.cifra('cel-1'), 'RJ') ->> 'brindes_liberados', '2', 'com o celular, os dois brindes são liberados');
select results_eq(
  $$ select telefone_enc, uf from public.profiles where id = pg_temp.u(1) $$,
  $$ values (pg_temp.cifra('cel-1'), 'RJ') $$,
  'o perfil guarda o celular, com a UF do DDD');
select is((select telefone_enc from public.redemptions where id = (select id from b where nome = 'p1a')),
  pg_temp.cifra('cel-1'), 'o pedido guarda a cifra do celular do perfil');
select is(pg_temp.endereco(2) ->> 'brindes_liberados', '1', 'P2 (celular no perfil) cadastra o endereço: o brinde é liberado');
-- P2 simula um pedido de antes da resgate_celular: o pedido fica sem celular.
update public.redemptions set telefone_enc = null where id = (select id from b where nome = 'p2a');
-- auditoria_resgates: a logística só vê o que o auditor aprovou (D30: depois de abrir cada pedido).
select public.redemption_review_detail(pg_temp.u(8), (select sid from s where n = 8), b.id) from b;
select public.release_redemption(pg_temp.u(8), (select sid from s where n = 8), b.id) from b;

-- ---------------------------------------------------------------------------------------------------------------------
-- Lista e detalhe da logística
-- ---------------------------------------------------------------------------------------------------------------------
select results_eq(
  $$ select (i ->> 'abertos_da_pessoa')::integer, (i ->> 'confirmado_em') is not null
       from b, jsonb_array_elements(public.redemptions_for_logistics(pg_temp.u(9), (select sid from s where n = 9), null,
                                      (select protocolo from public.redemptions d where d.id = b.id), null, 20) -> 'itens') as i
      where b.nome in ('p1a', 'p2a') order by b.nome $$,
  $$ values (2, true), (1, true) $$,
  'lista: quantos brindes abertos a pessoa tem (P1 com 2, P2 com 1) e a liberação, para a barra do prazo');
select set_config('t.d', public.redemption_detail_logistics(pg_temp.u(9), (select sid from s where n = 9),
                                                           (select id from b where nome = 'p1a'), null, 20)::text, true);
select is(current_setting('t.d')::jsonb ->> 'telefone_enc', pg_temp.cifra('cel-1'), 'detalhe: o celular cifrado do pedido');
select is(current_setting('t.d')::jsonb ->> 'endereco_enc', pg_temp.cifra('end-1'), 'detalhe: o endereço do perfil copiado na liberação');
select results_eq(
  $$ select o ->> 'protocolo', o ->> 'modelo', o ->> 'status'
       from jsonb_array_elements(current_setting('t.d')::jsonb -> 'outros_brindes') as o $$,
  $$ select d.protocolo, 'Modelo B', 'aprovado' from public.redemptions d where d.id = (select id from b where nome = 'p1b') $$,
  'detalhe: os outros brindes da mesma pessoa (sem o próprio e sem os de outra pessoa)');
select is((public.redemption_detail_logistics(pg_temp.u(9), (select sid from s where n = 9),
                                              (select id from b where nome = 'p2a'), null, 20)) ->> 'telefone_enc',
  pg_temp.cifra('perfil-2'), 'pedido sem celular (antes da resgate_celular): o detalhe usa o do perfil');

select * from finish();
rollback;
