-- perfil_editavel (13/11/2026, P-304, spec S-11): o participante corrige o próprio cadastro (nome, data de nascimento e
-- celular, além do endereço). A data nova passa pela regra dos 18 anos (5.1) e, abaixo dela, nada é gravado; conta
-- bloqueada ou anonimizada não edita, a sinalizada edita; o celular e o endereço novos valem também para os brindes em
-- `solicitado` do próprio titular (os que já estão com a logística e os de outra conta não mudam), com um evento
-- `dados_atualizados` por brinde que não muda o status; o sino avisa e a auditoria guarda só os nomes dos campos. As
-- linhas do tempo de status (histórico, logística) e o resumo continuam certos com o evento novo.
-- Revisão (13/11): a confirmação do auditor exige ter aberto o pedido depois da última troca (a decisão humana vale
-- para o dado que ele viu); o pedido que já passou da conferência não muda nem pelo celular de reserva do perfil; a
-- contagem "com a logística" do endereço é só de entrega em casa.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(65);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem: P1 (caminho feliz: brindes A e C em conferência, B com a logística, D disponível e E, pedido antigo de
-- retirada, em conferência), P2 (outra conta, com brinde em conferência), P3 bloqueada, P4 anonimizada, P5 sinalizada,
-- P6 (data nova com menos de 18 anos), P7 (nada mudado, com um brinde na logística); A8 auditora, L9 logística; P10
-- (as contagens e o pedido antigo sem celular: A aprovado, B separado, C enviado, D entregue e E cancelado, todos em
-- casa, mais R, pedido antigo de retirada aprovado).
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('ea000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('perfil-editavel:' || p, 'sha256'), 'hex');
$$;
-- Cifra fictícia no formato do `cripto/` (v1:iv:cifra:tag).
create function pg_temp.cifra(p text) returns text language sql immutable as $$
  select 'v1:aXY=:' || encode(convert_to(p, 'UTF8'), 'base64') || ':dGFn';
$$;
-- Quem nasceu neste dia completa 18 anos hoje (fuso de São Paulo).
create function pg_temp.faz_18_hoje() returns date language sql stable as $$
  select ((now() at time zone 'America/Sao_Paulo')::date - make_interval(years => 18))::date;
$$;

update public.settings set valor = 'false' where chave = 'modo_instabilidade';
update public.settings set valor = '18' where chave = 'idade_minima';

insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 'perfil-editavel-' || n || '@teste.local', now() from generate_series(1, 10) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, telefone_enc, uf, status, origem)
select pg_temp.u(x.n), x.nome, pg_temp.h('cpf-' || x.n), 'v1:aXY=:Y2lmcmE=:dGFn', date '1990-01-15',
       pg_temp.cifra('cel-p' || x.n), 'SP', x.st, 'teste'
  from (values (1, 'Paula Perfil', 'ativo'), (2, 'Pedro Outro', 'ativo'), (3, 'Bia Bloqueada', 'bloqueado'),
               (5, 'Rex Sinalizado', 'sinalizado'), (6, 'Mia Menor', 'ativo'), (7, 'Nina Nada', 'ativo'),
               (10, 'Caio Contagem', 'ativo'))
       as x (n, nome, st);
-- Anonimizada pela LGPD: sem dados pessoais, bloqueada.
insert into public.profiles (id, cpf_hash, status, origem, anonimizado_em)
values (pg_temp.u(4), pg_temp.h('cpf-4'), 'bloqueado', 'teste', now());
insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, ativado_em) values
  (pg_temp.u(8), 'auditor', 'Ana Perfil', pg_temp.h('cpf-a'), 'teste', now()),
  (pg_temp.u(9), 'logistica', 'Lia Perfil', pg_temp.h('cpf-l'), 'teste', now());
create temp table s (n integer primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s select n, pg_temp.u(n), tests.sessao(pg_temp.u(n)) from unnest(array[1, 2, 3, 4, 5, 6, 7, 10]) as n;
insert into s values
  (8, pg_temp.u(8), tests.sessao(pg_temp.u(8), 'aal2', interval '0', true)),
  (9, pg_temp.u(9), tests.sessao(pg_temp.u(9), 'aal2', interval '0', true));
create function pg_temp.sid(n integer) returns uuid language sql as $$ select s.sid from s where s.n = $1 $$;

insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo) values
  ('Faixa Perfil A', 98610, 'Modelo A', 10, 10, false),
  ('Faixa Perfil B', 98620, 'Modelo B', 10, 10, false),
  ('Faixa Perfil C', 98630, 'Modelo C', 10, 10, false),
  ('Faixa Perfil D', 98640, 'Modelo D', 10, 10, false),
  ('Faixa Perfil E', 98650, 'Modelo E', 10, 10, false);
create temp table b (nome text primary key, id bigint not null) on commit drop;
insert into b
select x.nome, private.conceder_brinde(pg_temp.u(x.dono), w.id, w.nome, w.faixa_pontos, pg_temp.u(8))
  from (values ('p1a', 1, 'A'), ('p1b', 1, 'B'), ('p1c', 1, 'C'), ('p1d', 1, 'D'), ('p2a', 2, 'A'), ('p6a', 6, 'A'),
               ('p7a', 7, 'A'), ('p7b', 7, 'B'), ('p10a', 10, 'A'), ('p10b', 10, 'B'), ('p10c', 10, 'C'),
               ('p10d', 10, 'D'), ('p10e', 10, 'E')) as x (nome, dono, faixa)
  join public.reward_products w on w.nome = 'Faixa Perfil ' || x.faixa and w.created_at = now();
-- Pedido antigo (antes das faixas) de retirada, sem endereço, ainda em conferência: só o celular vale para ele.
with r as (
  insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, idempotency_key, origem, telefone_enc)
  select pg_temp.u(1), w.id, 10, 'solicitado', 'retirada', gen_random_uuid(), 'pedido', pg_temp.cifra('cel-p1')
    from public.reward_products w where w.nome = 'Faixa Perfil D' and w.created_at = now()
  returning id
)
insert into b select 'p1e', r.id from r;
insert into public.redemption_events (redemption_id, user_id, status, por)
select b.id, pg_temp.u(1), 'solicitado', pg_temp.u(1) from b where b.nome = 'p1e';
-- P10: pedido antigo de retirada já aprovado, de antes da resgate_celular (sem o celular no pedido: a logística lê o
-- do perfil).
with r as (
  insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, idempotency_key, origem)
  select pg_temp.u(10), w.id, 10, 'aprovado', 'retirada', gen_random_uuid(), 'pedido'
    from public.reward_products w where w.nome = 'Faixa Perfil E' and w.created_at = now()
  returning id
)
insert into b select 'p10r', r.id from r;
-- Quem concede reserva a unidade (como a aprovação e a ativação da faixa); aqui, à mão.
update public.reward_products w
   set reservado = (select count(*) from b join public.redemptions d on d.id = b.id where d.reward_product_id = w.id)
 where w.nome like 'Faixa Perfil %' and w.created_at = now();
create function pg_temp.id(p text) returns bigint language sql as $$ select b.id from b where b.nome = p $$;

-- Brindes em conferência como a liberação grava (regulamento_vs3: a confirmação saiu), cada um com o próprio endereço
-- para os testes distinguirem; o celular é o do perfil. E a conferência de B e de P7.
create function pg_temp.confirmar(p_brinde text, p_dono integer) returns void language plpgsql as $$
begin
  update public.redemptions d
     set status = 'solicitado', endereco_enc = pg_temp.cifra('end-' || p_brinde), endereco_hash = pg_temp.h('end-' || p_brinde),
         telefone_enc = pg_temp.cifra('cel-p' || p_dono), confirmado_em = now(),
         prazo_postagem_ate = now() + interval '30 days', updated_at = now()
   where d.id = pg_temp.id(p_brinde);
  insert into public.redemption_events (redemption_id, user_id, status, por)
  values (pg_temp.id(p_brinde), pg_temp.u(p_dono), 'solicitado', pg_temp.u(p_dono));
end $$;
select pg_temp.confirmar(x.brinde, x.dono)
  from (values ('p1a', 1), ('p1b', 1), ('p1c', 1), ('p2a', 2), ('p6a', 6), ('p7a', 7), ('p7b', 7), ('p10a', 10),
               ('p10b', 10), ('p10c', 10), ('p10d', 10), ('p10e', 10)) as x (brinde, dono);
-- A auditora abre cada pedido antes de conferir (D30, regulamento_vs3: a confirmação vale para o que ela viu).
select public.redemption_review_detail(pg_temp.u(8), pg_temp.sid(8), pg_temp.id(x.brinde))
  from (values ('p1b'), ('p7b'), ('p10a'), ('p10b'), ('p10c'), ('p10d'), ('p10e')) as x (brinde);
select public.release_redemption(pg_temp.u(8), pg_temp.sid(8), pg_temp.id(x.brinde))
  from (values ('p1b'), ('p7b'), ('p10a'), ('p10b'), ('p10c'), ('p10d'), ('p10e')) as x (brinde);
-- P10 com a logística: B separado, C enviado, D entregue, E cancelado.
select public.advance_redemption(pg_temp.u(9), pg_temp.sid(9), pg_temp.id(x.brinde), 'BR123456789BR', null,
                                 'https://rastreamento.correios.com.br/app/index.php')
  from (values ('p10b'), ('p10c'), ('p10d'), ('p10c'), ('p10d'), ('p10d')) as x (brinde);
select public.cancel_redemption(pg_temp.u(9), pg_temp.sid(9), pg_temp.id('p10e'), 'Cancelado no teste de contagem');
-- P10 A: pedido confirmado antes da resgate_celular, sem o celular no pedido (a logística lê o do perfil).
update public.redemptions set telefone_enc = null where id = pg_temp.id('p10a');
-- A auditora abre o pedido C de P1 antes das trocas (a confirmação dele, depois, tem de ser recusada).
select public.redemption_review_detail(pg_temp.u(8), pg_temp.sid(8), pg_temp.id('p1c'));

-- A chamada do serviço: o celular (quando vem) chega cifrado, com a UF do DDD.
create function pg_temp.dados(p_dono integer, p_nome text, p_nascimento date, p_cel text default null,
                              p_uf text default null, p_sessao integer default null) returns jsonb language sql as $$
  select public.set_profile_data(pg_temp.u(p_dono), pg_temp.sid(coalesce(p_sessao, p_dono)), p_nome, p_nascimento,
                                 case when p_cel is null then null else pg_temp.cifra(p_cel) end, p_uf);
$$;
-- Quantos registros do assunto cada pessoa tem: eventos novos nos brindes dela, avisos no sino e auditorias.
create function pg_temp.rastros(p_dono integer) returns table (eventos integer, avisos integer, auditorias integer)
language sql as $$
  select (select count(*)::integer from public.redemption_events e
           where e.user_id = pg_temp.u(p_dono) and e.status = 'dados_atualizados'),
         (select count(*)::integer from public.notifications n
           where n.user_id = pg_temp.u(p_dono) and n.tipo = 'dados_alterados'),
         (select count(*)::integer from public.audit_log a
           where a.actor = pg_temp.u(p_dono) and a.acao in ('perfil_alterado', 'endereco_definido') and a.at = now());
$$;
create function pg_temp.linha_do_tempo(p text) returns text[] language sql as $$
  select array_agg(e.status order by e.id) from public.redemption_events e where e.redemption_id = pg_temp.id(p);
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Quem executa e a ordem das travas
-- ---------------------------------------------------------------------------------------------------------------------
select results_eq(
  $$ select has_function_privilege('anon', p.oid, 'EXECUTE'), has_function_privilege('authenticated', p.oid, 'EXECUTE'),
            has_function_privilege('service_role', p.oid, 'EXECUTE'), p.prosecdef,
            p.proconfig @> array['search_path=""', 'lock_timeout=2s']
       from pg_proc p where p.oid = 'public.set_profile_data(uuid, uuid, text, date, text, text)'::regprocedure $$,
  $$ values (false, false, true, true, true) $$,
  'set_profile_data: só o servidor executa; security definer, search_path vazio e lock_timeout de 2 s');
select results_eq(
  $$ select p.proname::text collate "default",
            p.prosrc ~ 'from public\.profiles p[^;]*for no key update.*from public\.redemptions d[^;]*for update'
       from pg_proc p
      where p.oid in ('public.set_profile_data(uuid, uuid, text, date, text, text)'::regprocedure,
                      'public.set_profile_address(uuid, uuid, text, text)'::regprocedure)
      order by 1 $$,
  $$ values ('set_profile_address', true), ('set_profile_data', true) $$,
  'travas (BD-04): o perfil (for no key update, como a exclusão LGPD) antes dos resgates');

-- ---------------------------------------------------------------------------------------------------------------------
-- Sessão (antes da entrada) e entrada inválida
-- ---------------------------------------------------------------------------------------------------------------------
select throws_ok($$ select pg_temp.dados(1, 'Paula Perfil', '1990-01-15', null, null, 2) $$,
  '28000', 'not_authenticated', 'sessão de outra pessoa é recusada');
select throws_ok($$ select public.set_profile_data(pg_temp.u(1), pg_temp.sid(2), null, null, null, null) $$,
  '28000', 'not_authenticated', 'a sessão é conferida antes da entrada (com a entrada inválida, a recusa é de sessão)');
select throws_ok($$ select public.set_profile_data(pg_temp.u(1), null, 'Paula Perfil', '1990-01-15', null, null) $$,
  '28000', 'not_authenticated', 'sessão nula é recusada');
select throws_ok($$ select pg_temp.dados(1, '  Ab  ', '1990-01-15') $$,
  '22023', 'invalid_input', 'nome com menos de 3 caracteres sem os espaços das pontas');
select throws_ok($$ select pg_temp.dados(1, repeat('a', 121), '1990-01-15') $$,
  '22023', 'invalid_input', 'nome com mais de 120 caracteres');
select throws_ok($$ select pg_temp.dados(1, null, '1990-01-15') $$, '22023', 'invalid_input', 'nome nulo');
select throws_ok($$ select pg_temp.dados(1, 'Paula Perfil', null) $$, '22023', 'invalid_input', 'nascimento nulo');
select throws_ok($$ select pg_temp.dados(1, 'Paula Perfil', '1990-01-15', 'cel-x', null) $$,
  '22023', 'invalid_input', 'celular sem a UF');
select throws_ok($$ select public.set_profile_data(pg_temp.u(1), pg_temp.sid(1), 'Paula Perfil', '1990-01-15', null, 'SP') $$,
  '22023', 'invalid_input', 'UF sem o celular');
select throws_ok($$ select public.set_profile_data(pg_temp.u(1), pg_temp.sid(1), 'Paula Perfil', '1990-01-15', '11987654321', 'SP') $$,
  '22023', 'invalid_input', 'celular em claro (sem a cifra do servidor)');
select throws_ok($$ select public.set_profile_data(pg_temp.u(1), pg_temp.sid(1), 'Paula Perfil', '1990-01-15',
                                                   'v1:aXY=:' || repeat('A', 600) || ':dGFn', 'SP') $$,
  '22023', 'invalid_input', 'cifra do celular acima de 512 caracteres (o limite do pedido)');
select throws_ok($$ select pg_temp.dados(1, 'Paula Perfil', '1990-01-15', 'cel-x', 'sp') $$,
  '22023', 'invalid_input', 'UF fora do formato');
select results_eq(
  $$ select nome, nascimento, telefone_enc, uf from public.profiles where id = pg_temp.u(1) $$,
  $$ values ('Paula Perfil', date '1990-01-15', pg_temp.cifra('cel-p1'), 'SP') $$,
  'recusadas, o perfil não muda');
select results_eq($$ select * from pg_temp.rastros(1) $$, $$ values (0, 0, 0) $$,
  'recusadas, nada vai para os brindes, o sino ou a auditoria');

-- ---------------------------------------------------------------------------------------------------------------------
-- Situação da conta: bloqueada e anonimizada não editam; a sinalizada edita (como no endereço)
-- ---------------------------------------------------------------------------------------------------------------------
select throws_ok($$ select pg_temp.dados(3, 'Bia Corrigida', '1990-01-15') $$, '42501', 'account_blocked',
  'conta bloqueada não edita');
select throws_ok($$ select pg_temp.dados(4, 'Ana Anonima', '1990-01-15') $$, '42501', 'profile_not_found',
  'conta anonimizada não edita');
select is(pg_temp.dados(5, 'Rex Corrigido', '1990-01-15') -> 'alterados', '["nome"]'::jsonb, 'conta sinalizada edita');
select results_eq($$ select nome from public.profiles where id in (pg_temp.u(3), pg_temp.u(5)) order by id $$,
  $$ values ('Bia Bloqueada'), ('Rex Corrigido') $$, 'só a sinalizada mudou');

-- ---------------------------------------------------------------------------------------------------------------------
-- Menor de 18 anos com a data nova (regulamento 5.1): recusa devolvida, sem gravar nada
-- ---------------------------------------------------------------------------------------------------------------------
select is(pg_temp.dados(6, 'Mia Maior', pg_temp.faz_18_hoje() + 1, 'cel-novo-6', 'RJ'),
  '{"ok": false, "motivo": "inelegivel"}'::jsonb, 'data nova com menos de 18 anos: recusa devolvida (inelegivel)');
select results_eq(
  $$ select nome, nascimento, telefone_enc, uf from public.profiles where id = pg_temp.u(6) $$,
  $$ values ('Mia Menor', date '1990-01-15', pg_temp.cifra('cel-p6'), 'SP') $$,
  'menor de 18: o perfil fica como estava (nome, nascimento, celular e UF)');
select results_eq(
  $$ select d.telefone_enc, d.status, r.eventos, r.avisos, r.auditorias
       from public.redemptions d, pg_temp.rastros(6) r where d.id = pg_temp.id('p6a') $$,
  $$ values (pg_temp.cifra('cel-p6'), 'solicitado', 0, 0, 0) $$,
  'menor de 18: o brinde em conferência, a linha do tempo, o sino e a auditoria ficam intactos');
select is(pg_temp.dados(6, 'Mia Menor', pg_temp.faz_18_hoje()) -> 'alterados', '["nascimento"]'::jsonb,
  'quem completa 18 anos hoje (fuso de São Paulo) pode corrigir a data');

-- ---------------------------------------------------------------------------------------------------------------------
-- Nada mudado: sem efeito nenhum
-- ---------------------------------------------------------------------------------------------------------------------
select is(pg_temp.dados(7, '  Nina Nada  ', '1990-01-15'),
  '{"ok": true, "alterados": [], "brindes_atualizados": 0, "brindes_liberados": 0, "brindes_com_a_logistica": 1}'::jsonb,
  'nada mudado (o nome é comparado sem os espaços das pontas): alterados vazio, um brinde já com a logística');
select results_eq(
  $$ select p.nome, r.eventos, r.avisos, r.auditorias from public.profiles p, pg_temp.rastros(7) r where p.id = pg_temp.u(7) $$,
  $$ values ('Nina Nada', 0, 0, 0) $$,
  'nada mudado: nenhum evento, aviso ou auditoria');

-- ---------------------------------------------------------------------------------------------------------------------
-- Caminho feliz: nome, nascimento e celular; o celular novo vale para os brindes em conferência
-- ---------------------------------------------------------------------------------------------------------------------
select is(pg_temp.dados(1, '  Paula Corrigida  ', '1991-02-20', 'cel-novo', 'RJ'),
  '{"ok": true, "alterados": ["nome", "nascimento", "celular"], "brindes_atualizados": 3, "brindes_liberados": 0,
    "brindes_com_a_logistica": 1}'::jsonb,
  'P1 corrige os três campos: 3 brindes em conferência atualizados, 1 já com a logística (sem endereço no perfil, nada liberado)');
select results_eq(
  $$ select nome, nascimento, telefone_enc, uf from public.profiles where id = pg_temp.u(1) $$,
  $$ values ('Paula Corrigida', date '1991-02-20', pg_temp.cifra('cel-novo'), 'RJ') $$,
  'o perfil guarda o nome (sem os espaços das pontas), o nascimento, o celular cifrado e a UF do DDD');
select results_eq(
  $$ select b.nome, d.status, d.telefone_enc from b join public.redemptions d on d.id = b.id
      where b.nome like 'p1_' or b.nome = 'p2a' order by b.nome $$,
  $$ values ('p1a', 'solicitado', pg_temp.cifra('cel-novo')), ('p1b', 'aprovado', pg_temp.cifra('cel-p1')),
            ('p1c', 'solicitado', pg_temp.cifra('cel-novo')), ('p1d', 'disponivel', null::text),
            ('p1e', 'solicitado', pg_temp.cifra('cel-novo')), ('p2a', 'solicitado', pg_temp.cifra('cel-p2')) $$,
  'o celular novo vai só para os brindes em conferência do titular (o aprovado, o disponível e o de outra conta não mudam)');
select results_eq(
  $$ select b.nome, pg_temp.linha_do_tempo(b.nome) from b where b.nome like 'p1_' or b.nome = 'p2a' order by b.nome $$,
  $$ values ('p1a', array['disponivel', 'solicitado', 'dados_atualizados']),
            ('p1b', array['disponivel', 'solicitado', 'aprovado']),
            ('p1c', array['disponivel', 'solicitado', 'dados_atualizados']),
            ('p1d', array['disponivel']),
            ('p1e', array['solicitado', 'dados_atualizados']),
            ('p2a', array['disponivel', 'solicitado']) $$,
  'um evento dados_atualizados por brinde alterado, sem mudar o status');
select results_eq(
  $$ select count(*)::integer, bool_and(e.user_id = pg_temp.u(1) and e.por = pg_temp.u(1))
       from public.redemption_events e where e.status = 'dados_atualizados' and e.redemption_id in (select id from b) $$,
  $$ values (3, true) $$, 'o evento é do titular, feito por ele');
select results_eq(
  $$ select tipo, titulo, texto, lida from public.notifications where user_id = pg_temp.u(1) and tipo = 'dados_alterados' $$,
  $$ values ('dados_alterados', 'Seus dados foram alterados',
             'Alteramos: nome, data de nascimento e celular. Se não foi você, troque sua senha e fale com o atendimento.',
             false) $$,
  'o sino avisa quais campos mudaram (defesa contra conta invadida)');
select is_empty(
  $$ select 1 from public.notifications n
      where n.user_id = pg_temp.u(1) and n.tipo = 'dados_alterados'
        and (n.titulo || ' ' || n.texto) ~ '(Paula|Corrigida|1991|20/02|cel-novo|RJ|SP)' $$,
  'o sino não traz o valor de nenhum campo');
select results_eq(
  $$ select a.entidade, a.entidade_id, a.dados, a.alerta from public.audit_log a
      where a.acao = 'perfil_alterado' and a.actor = pg_temp.u(1) and a.at = now() $$,
  $$ values ('profiles', pg_temp.u(1)::text,
             '{"campos": ["nome", "nascimento", "celular"], "brindes_atualizados": 3, "brindes_liberados": 0}'::jsonb, false) $$,
  'auditoria perfil_alterado: só os nomes dos campos e quantos brindes, sem alerta à gestão');
select is_empty(
  $$ select 1 from public.audit_log a
      where a.actor = pg_temp.u(1) and a.acao = 'perfil_alterado' and a.at = now()
        and a.dados::text ~ '(Paula|Corrigida|1991|cel-novo|RJ|v1:)' $$,
  'a auditoria não traz o valor de nenhum campo');
select is(private.audit_chaves('perfil_alterado'), array['campos', 'brindes_atualizados', 'brindes_liberados'],
  'o painel da auditoria mostra os campos e os brindes (atualizados e liberados, regulamento_vs3)');

-- Só o nome: o celular nulo mantém o de hoje.
select is(pg_temp.dados(1, 'Paula Corrigida Silva', '1991-02-20'),
  '{"ok": true, "alterados": ["nome"], "brindes_atualizados": 0, "brindes_liberados": 0, "brindes_com_a_logistica": 1}'::jsonb,
  'só o nome: nenhum brinde muda');
select results_eq(
  $$ select p.nome, p.telefone_enc, p.uf,
            (select n.texto from public.notifications n where n.user_id = p.id and n.tipo = 'dados_alterados'
              order by n.id desc limit 1)
       from public.profiles p where p.id = pg_temp.u(1) $$,
  $$ values ('Paula Corrigida Silva', pg_temp.cifra('cel-novo'), 'RJ',
             'Alteramos: nome. Se não foi você, troque sua senha e fale com o atendimento.') $$,
  'sem celular na chamada, o celular e a UF continuam; o sino cita só o nome');

-- ---------------------------------------------------------------------------------------------------------------------
-- Os leitores da linha do tempo com o evento novo
-- ---------------------------------------------------------------------------------------------------------------------
-- Qualquer leitura da tabela (`from`, `join`, subconsulta), em função ou visão; só a gravação (`insert into`) fica de
-- fora.
select results_eq(
  $$ select x.nome collate "default"
       from (select p.pronamespace::regnamespace::text || '.' || p.proname::text as nome
               from pg_proc p
              where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
                and regexp_replace(p.prosrc, 'insert\s+into\s+public\.redemption_events', '', 'gi')
                    ~* 'redemption_events'
             union all
             select v.schemaname::text || '.' || v.viewname::text
               from pg_views v
              where v.schemaname in ('public', 'private') and v.definition ~* 'redemption_events'
             union all
             select v.schemaname::text || '.' || v.matviewname::text
               from pg_matviews v
              where v.schemaname in ('public', 'private') and v.definition ~* 'redemption_events') x
      order by x.nome collate "C" $$,
  $$ values ('private.lgpd_dados_titular'), ('private.resgate_resposta'), ('private.resumo_recalcular_minuto'),
            ('private.resumo_recalcular_noite'), ('public.historico_resgates'),
            -- S-32: a planilha lê só o último `enviado` (a data do envio); o `dados_atualizados` não entra.
            ('public.logistics_sheet'), ('public.redemption_detail_logistics'),
            ('public.redemption_review_detail'),
            -- S-21: o grupo lê a versão de cada brinde (`dados_atualizados` e `solicitado`, como o pedido de um brinde só)
            -- e a confirmação do grupo confere a D30 de cada um (como a `release_redemption`).
            ('public.redemption_review_person'), ('public.release_redemption'), ('public.release_redemptions') $$,
  'os leitores da linha do tempo são os conhecidos (um leitor novo decide o que faz com o dados_atualizados)');
select results_eq(
  $$ select h ->> 'status', (select array_agg(e ->> 'status' order by j) from jsonb_array_elements(h -> 'eventos') with ordinality as y (e, j))
       from jsonb_array_elements(public.historico_resgates(pg_temp.u(1), pg_temp.sid(1), null, null, 20) -> 'itens') as h
      where (h ->> 'id')::bigint = pg_temp.id('p1a') $$,
  $$ values ('solicitado', array['disponivel', 'solicitado']) $$,
  'histórico do participante: a linha do tempo de status não traz o dados_atualizados (o núcleo lê só status)');
select ok(
  (select p.prosrc ~ 'e\.redemption_id = d\.id and e\.status <> ''dados_atualizados'''
     from pg_proc p where p.oid = 'private.resgate_resposta(bigint, boolean)'::regprocedure),
  'resposta do pedido antigo (desligado): a linha do tempo também sem o dados_atualizados');
select results_eq(
  $$ select p.proname::text collate "default",
            (select count(*) from regexp_matches(p.prosrc, 'from public\.redemption_events', 'g'))::integer,
            (select count(*) from regexp_matches(p.prosrc, 'from public\.redemption_events (\w+)\s+where \1\.status', 'g'))::integer
       from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname like 'resumo\_recalcular\_%' order by 1 $$,
  $$ values ('resumo_recalcular_minuto', 1, 1), ('resumo_recalcular_noite', 2, 2) $$,
  'resumo: toda leitura da linha do tempo filtra pelo status (o evento novo não conta como confirmação, envio ou entrega)');
select is(
  (select array_agg(e.value ->> 'status' order by e.ordinality)
     from jsonb_array_elements(private.lgpd_dados_titular(pg_temp.u(1)) -> 'resgates') as r,
          jsonb_array_elements(r -> 'eventos') with ordinality as e
    where r ->> 'protocolo' = (select d.protocolo from public.redemptions d where d.id = pg_temp.id('p1a'))),
  array['disponivel', 'solicitado', 'dados_atualizados'],
  'arquivo LGPD do titular: a linha do tempo completa, com o dados_atualizados (o titular vê quando o pedido mudou)');

-- ---------------------------------------------------------------------------------------------------------------------
-- Endereço do perfil: vale também para os brindes em conferência com entrega em casa
-- ---------------------------------------------------------------------------------------------------------------------
select is(public.set_profile_address(pg_temp.u(1), pg_temp.sid(1), pg_temp.cifra('end-novo'), pg_temp.h('end-novo')) - 'atualizado_em',
  '{"ok": true, "brindes_liberados": 1, "brindes_atualizados": 2, "brindes_com_a_logistica": 1}'::jsonb,
  'P1 troca o endereço: 2 brindes em conferência com entrega em casa atualizados, 1 já com a logística e, com o celular '
  'no perfil, o aguardando (D) liberado (regulamento_vs3)');
select results_eq(
  $$ select p.endereco_enc, p.endereco_hash, p.endereco_em = now() from public.profiles p where p.id = pg_temp.u(1) $$,
  $$ values (pg_temp.cifra('end-novo'), pg_temp.h('end-novo'), true) $$, 'o perfil guarda o endereço novo');
select results_eq(
  $$ select b.nome, d.status, d.endereco_enc, d.endereco_hash from b join public.redemptions d on d.id = b.id
      where b.nome like 'p1_' or b.nome = 'p2a' order by b.nome $$,
  $$ values ('p1a', 'solicitado', pg_temp.cifra('end-novo'), pg_temp.h('end-novo')),
            ('p1b', 'aprovado', pg_temp.cifra('end-p1b'), pg_temp.h('end-p1b')),
            ('p1c', 'solicitado', pg_temp.cifra('end-novo'), pg_temp.h('end-novo')),
            ('p1d', 'solicitado', pg_temp.cifra('end-novo'), pg_temp.h('end-novo')),
            ('p1e', 'solicitado', null::text, null::text),
            ('p2a', 'solicitado', pg_temp.cifra('end-p2a'), pg_temp.h('end-p2a')) $$,
  'o endereço novo (cifra e hash) vai só para os brindes em conferência com entrega em casa do titular e para o liberado');
select results_eq(
  $$ select b.nome, (select count(*)::integer from public.redemption_events e
                      where e.redemption_id = b.id and e.status = 'dados_atualizados')
       from b where b.nome like 'p1_' or b.nome = 'p2a' order by b.nome $$,
  $$ values ('p1a', 2), ('p1b', 0), ('p1c', 2), ('p1d', 0), ('p1e', 1), ('p2a', 0) $$,
  'mais um evento dados_atualizados em cada brinde que recebeu o endereço');
select results_eq(
  $$ select n.titulo, n.texto from public.notifications n where n.user_id = pg_temp.u(1) and n.tipo = 'dados_alterados'
      order by n.id desc limit 1 $$,
  $$ values ('Seus dados foram alterados',
             'Alteramos: endereço de entrega. Se não foi você, troque sua senha e fale com o atendimento.') $$,
  'o sino avisa a troca do endereço, sem o endereço');
select results_eq(
  $$ select a.dados, a.alerta from public.audit_log a
      where a.acao = 'endereco_definido' and a.actor = pg_temp.u(1) and a.at = now() $$,
  $$ values ('{"brindes_atualizados": 2, "brindes_liberados": 1}'::jsonb, false) $$,
  'auditoria endereco_definido: só quantos brindes, sem o endereço');
select ok(private.audit_chaves('endereco_definido') @> array['brindes_atualizados'],
  'o painel da auditoria mostra os brindes atualizados pelo endereço');

-- ---------------------------------------------------------------------------------------------------------------------
-- A conferência e a troca (D30: a decisão humana vale para o dado que o auditor viu)
-- ---------------------------------------------------------------------------------------------------------------------
select ok(
  (select p.prosrc ~ 'from public\.redemptions d[^;]*for share' and p.proconfig @> array['lock_timeout=2s']
     from pg_proc p where p.oid = 'public.redemption_review_detail(uuid, uuid, bigint)'::regprocedure),
  'o pedido do auditor trava o resgate for share (a troca do titular espera a leitura), com lock_timeout de 2 s');
select throws_ok($$ select public.release_redemption(pg_temp.u(8), pg_temp.sid(8), pg_temp.id('p1c')) $$,
  'P0001', 'redemption_changed', 'a auditora abriu o pedido antes da troca: a confirmação é recusada');
select throws_ok($$ select public.release_redemption(pg_temp.u(8), pg_temp.sid(8), pg_temp.id('p1a')) $$,
  'P0001', 'redemption_changed', 'a auditora não abriu o pedido depois da troca: a confirmação é recusada');
select results_eq(
  $$ select d.status from public.redemptions d where d.id in (pg_temp.id('p1a'), pg_temp.id('p1c')) $$,
  $$ values ('solicitado'), ('solicitado') $$, 'recusadas, os dois pedidos continuam em conferência');
select results_eq(
  $$ select (x ->> 'dados_atualizados_em')::timestamptz, x ->> 'endereco_enc', x ->> 'telefone_enc'
       from public.redemption_review_detail(pg_temp.u(8), pg_temp.sid(8), pg_temp.id('p1a')) as x $$,
  $$ values (now(), pg_temp.cifra('end-novo'), pg_temp.cifra('cel-novo')) $$,
  'o pedido do auditor mostra quando o titular trocou os dados depois da confirmação, e os dados novos');
select is((public.redemption_review_detail(pg_temp.u(8), pg_temp.sid(8), pg_temp.id('p2a'))) -> 'dados_atualizados_em',
  'null'::jsonb, 'pedido sem troca depois da confirmação: dados_atualizados_em nulo');
select results_eq(
  $$ select a.dados from public.audit_log a
      where a.acao = 'endereco_visto' and a.actor = pg_temp.u(8) and a.entidade_id = pg_temp.id('p1a')::text
      order by a.id $$,
  $$ select jsonb_build_object('versao', max(e.id)) from public.redemption_events e
      where e.redemption_id = pg_temp.id('p1a') and e.status in ('dados_atualizados', 'solicitado') $$,
  'a abertura guarda só a versão vista (o último dados_atualizados ou solicitado, regulamento_vs3), sem dado pessoal');

-- A logística vê a linha do tempo de status do brinde que ela recebe, sem o evento novo.
select is(public.release_redemption(pg_temp.u(8), pg_temp.sid(8), pg_temp.id('p1a')) ->> 'status', 'aprovado',
  'aberto de novo depois da troca, a auditora confere o brinde com os dados atualizados');
select is(
  (select array_agg(e ->> 'status' order by j)
     from jsonb_array_elements(public.redemption_detail_logistics(pg_temp.u(9), pg_temp.sid(9), pg_temp.id('p1a'), null, 20)
                                 -> 'eventos') with ordinality as y (e, j)),
  array['disponivel', 'solicitado', 'aprovado'],
  'detalhe da logística: a linha do tempo de status não traz o dados_atualizados (o núcleo lê só status)');
select is((public.redemption_detail_logistics(pg_temp.u(9), pg_temp.sid(9), pg_temp.id('p1a'), null, 20)) ->> 'endereco_enc',
  pg_temp.cifra('end-novo'), 'a logística recebe o endereço atualizado na conferência');

-- ---------------------------------------------------------------------------------------------------------------------
-- Com a logística (aprovado, separado, enviado): as contagens e o pedido que não muda
-- ---------------------------------------------------------------------------------------------------------------------
select results_eq(
  $$ select b.nome, d.status, d.entrega from b join public.redemptions d on d.id = b.id where b.nome like 'p10%' order by b.nome $$,
  $$ values ('p10a', 'aprovado', 'casa'), ('p10b', 'separado', 'casa'), ('p10c', 'enviado', 'casa'),
            ('p10d', 'entregue', 'casa'), ('p10e', 'cancelado', 'casa'), ('p10r', 'aprovado', 'retirada') $$,
  'montagem de P10: um brinde em cada situação depois da conferência');
select is(public.set_profile_address(pg_temp.u(10), pg_temp.sid(10), pg_temp.cifra('end-p10-novo'), pg_temp.h('end-p10-novo')) - 'atualizado_em',
  '{"ok": true, "brindes_liberados": 0, "brindes_atualizados": 0, "brindes_com_a_logistica": 3}'::jsonb,
  'endereço: com a logística contam só os de entrega em casa aprovados, separados e enviados (não a retirada, o entregue e o cancelado)');
select is(pg_temp.dados(10, 'Caio Contagem', '1990-01-15', 'cel-p10-novo', 'MG'),
  '{"ok": true, "alterados": ["celular"], "brindes_atualizados": 0, "brindes_liberados": 0, "brindes_com_a_logistica": 4}'::jsonb,
  'celular: com a logística contam os aprovados, separados e enviados, também a retirada');
select results_eq(
  $$ select b.nome, d.telefone_enc from b join public.redemptions d on d.id = b.id where b.nome like 'p10%' order by b.nome $$,
  $$ values ('p10a', pg_temp.cifra('cel-p10')), ('p10b', pg_temp.cifra('cel-p10')), ('p10c', pg_temp.cifra('cel-p10')),
            ('p10d', pg_temp.cifra('cel-p10')), ('p10e', pg_temp.cifra('cel-p10')), ('p10r', pg_temp.cifra('cel-p10')) $$,
  'os pedidos que já passaram da conferência ficam com o celular de antes (o antigo, sem celular, recebe o de antes)');
select results_eq(
  $$ select (select p.telefone_enc from public.profiles p where p.id = pg_temp.u(10)),
            (public.redemption_detail_logistics(pg_temp.u(9), pg_temp.sid(9), pg_temp.id('p10a'), null, 20)) ->> 'telefone_enc',
            (select count(*)::integer from public.redemption_events e
              where e.user_id = pg_temp.u(10) and e.status = 'dados_atualizados') $$,
  $$ values (pg_temp.cifra('cel-p10-novo'), pg_temp.cifra('cel-p10'), 0) $$,
  'o perfil tem o celular novo, a logística continua vendo o de antes no pedido antigo, e nenhum evento');

select * from finish();
rollback;
