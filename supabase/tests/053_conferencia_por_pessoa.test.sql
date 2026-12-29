-- conferencia_por_pessoa (S-21, P-346, 26/11/2026): "Auditar resgates" por pessoa. A fila tem uma linha por pessoa;
-- o pedido abre o grupo (os brindes da pessoa em conferência com o mesmo tipo de entrega e o mesmo endereço), com um
-- `endereco_visto` por brinde (D30) e uma leitura no teto; confirmar e devolver valem para o grupo inteiro, tudo ou
-- nada, com um aviso só ao participante. Auditor, gestão e logística (S-20); a leitura e o participante, fora.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(56);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('53000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('conferencia-por-pessoa:' || p, 'sha256'), 'hex');
$$;
create function pg_temp.cifra(p text) returns text language sql immutable as $$
  select 'v1:aXY=:' || encode(convert_to(p, 'UTF8'), 'base64') || ':dGFn';
$$;

update public.settings set valor = 'false' where chave = 'modo_instabilidade';

-- P1 (cinco brindes: a, b e c ficam em conferência; d é confirmado antes; k em conferência com outro endereço), P2
-- (e), P3 (f, no mesmo aparelho de M: conflito), P4 (g e h, para devolver), P5 (i e j, nomes longos, para devolver)
-- e P6 (m e n: abre, muda o celular, e a confirmação é recusada; depois a conta é sinalizada). L logística; A auditor;
-- G gestão; M auditor no aparelho de P3; R leitura.
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 'conferencia-pessoa-' || n || '@teste.local', now()
  from unnest(array[1, 2, 3, 4, 5, 6, 20, 21, 22, 23, 24]) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem)
select pg_temp.u(n), 'Pessoa ' || n || ' Confere', pg_temp.h('cpf-p' || n), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste'
  from unnest(array[1, 2, 3, 4, 5, 6]) as n;
insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, ativado_em) values
  (pg_temp.u(20), 'logistica', 'Lia Logística', pg_temp.h('cpf-l'), 'teste', now()),
  (pg_temp.u(21), 'auditor',   'Ana Auditora',  pg_temp.h('cpf-a'), 'teste', now()),
  (pg_temp.u(22), 'gestao',    'Gil Gestão',    pg_temp.h('cpf-g'), 'teste', now()),
  (pg_temp.u(23), 'auditor',   'Mel Auditora',  pg_temp.h('cpf-m'), 'teste', now()),
  (pg_temp.u(24), 'leitura',   'Rui Leitura',   pg_temp.h('cpf-r'), 'teste', now());
insert into private.staff_devices (device_hash, user_id) values (pg_temp.h('aparelho-m'), pg_temp.u(23));
insert into private.devices (device_hash, user_id) values (pg_temp.h('aparelho-m'), pg_temp.u(3));
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s
select 'p' || n, pg_temp.u(n), tests.sessao(pg_temp.u(n)) from unnest(array[1, 2, 3, 4, 5, 6]) as n;
insert into s values
  ('l', pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '0', true)),
  ('a', pg_temp.u(21), tests.sessao(pg_temp.u(21), 'aal2', interval '0', true)),
  ('g', pg_temp.u(22), tests.sessao(pg_temp.u(22), 'aal2', interval '0', true)),
  ('m', pg_temp.u(23), tests.sessao(pg_temp.u(23), 'aal2', interval '0', true)),
  ('r', pg_temp.u(24), tests.sessao(pg_temp.u(24), 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;

-- Os brindes: uma faixa por brinde (os pontos dão a ordem dentro do grupo).
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo)
select 'Faixa Pessoa ' || x.nome, 98800 + x.n, 'Modelo ' || x.nome, 10, 10, false
  from unnest(array['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'k', 'm', 'n']) with ordinality as x (nome, n);
-- Nomes longos (80 caracteres) para i e j.
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo)
select rpad('Faixa Pessoa ' || x.nome || ' ', 80, 'x'), 98880 + x.n, 'Modelo ' || x.nome, 10, 10, false
  from unnest(array['i', 'j']) with ordinality as x (nome, n);
create temp table b (nome text primary key, id bigint not null) on commit drop;
insert into b
select x.nome, private.conceder_brinde(pg_temp.u(x.dono), w.id, w.nome, w.faixa_pontos, pg_temp.u(x.dono))
  from (values ('a', 1), ('b', 1), ('c', 1), ('d', 1), ('k', 1), ('e', 2), ('f', 3), ('g', 4), ('h', 4), ('i', 5), ('j', 5),
               ('m', 6), ('n', 6)) as x (nome, dono)
  join public.reward_products w on w.nome like 'Faixa Pessoa ' || x.nome || '%' and w.created_at = now()
 order by x.nome;
update public.reward_products set reservado = 1 where nome like 'Faixa Pessoa %' and created_at = now();
select public.set_profile_address(pg_temp.uid('p' || n), pg_temp.sid('p' || n), pg_temp.cifra('end-' || n), pg_temp.h('end-' || n))
  from unnest(array[1, 2, 3, 4, 5, 6]) as n;
select public.set_profile_data(pg_temp.uid('p' || n), pg_temp.sid('p' || n), 'Pessoa ' || n || ' Confere', '1990-01-15',
                               pg_temp.cifra('cel-' || n), 'SP')
  from unnest(array[1, 2, 3, 4, 5, 6]) as n;
-- k: em conferência, mas com outro endereço (o grupo de b não o leva; vai para outros brindes).
update public.redemptions set endereco_hash = pg_temp.h('outro-endereco-k') where id = (select id from b where nome = 'k');
create function pg_temp.b(p text) returns bigint language sql as $$ select b.id from b where b.nome = p $$;
create function pg_temp.ids(variadic p text[]) returns bigint[] language sql as $$
  select array_agg(pg_temp.b(x) order by pg_temp.b(x)) from unnest(p) as x
$$;
create function pg_temp.status(p text) returns text language sql as $$
  select d.status from public.redemptions d where d.id = pg_temp.b(p)
$$;
-- d sai da conferência antes (o auditor abre e confirma): fica em "outros brindes" do grupo de P1.
select public.redemption_review_detail(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.b('d'));
select public.release_redemption(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.b('d'));

-- ---------------------------------------------------------------------------------------------------------------------
-- Quem executa
-- ---------------------------------------------------------------------------------------------------------------------
select ok(has_function_privilege('service_role', 'public.redemptions_for_review_by_person(uuid, uuid, bigint, integer)', 'execute')
          and has_function_privilege('service_role', 'public.redemption_review_person(uuid, uuid, bigint)', 'execute')
          and has_function_privilege('service_role', 'public.release_redemptions(uuid, uuid, bigint[])', 'execute')
          and has_function_privilege('service_role', 'public.return_redemptions(uuid, uuid, bigint[], text)', 'execute')
          and not has_function_privilege('authenticated', 'public.release_redemptions(uuid, uuid, bigint[])', 'execute')
          and not has_function_privilege('authenticated', 'public.redemption_review_person(uuid, uuid, bigint)', 'execute'),
  'as quatro funções novas: só service_role');

-- ---------------------------------------------------------------------------------------------------------------------
-- A fila por pessoa
-- ---------------------------------------------------------------------------------------------------------------------
create temp table fila on commit drop as
select i from jsonb_array_elements(
  public.redemptions_for_review_by_person(pg_temp.uid('l'), pg_temp.sid('l'), (select min(id) from b) - 1, 200) -> 'itens') as i
 where (i ->> 'id')::bigint in (select id from b);
select is((select count(*)::integer from fila), 6, 'uma linha por pessoa: P1 a P6');
select results_eq(
  $$ select (i ->> 'id')::bigint, jsonb_array_length(i -> 'brindes'), (i ->> 'abertos_da_pessoa')::integer, i ->> 'situacao'
       from fila where i ->> 'participante' = 'Pessoa 1 Confere' $$,
  $$ values (pg_temp.b('a'), 4, 5, 'ativo') $$,
  'P1: o id do brinde mais antigo, os quatro em conferência (d já saiu) e os cinco abertos da pessoa');
select results_eq(
  $$ select (b ->> 'id')::bigint from fila, jsonb_array_elements(i -> 'brindes') as b
      where i ->> 'participante' = 'Pessoa 1 Confere' $$,
  $$ values (pg_temp.b('a')), (pg_temp.b('b')), (pg_temp.b('c')), (pg_temp.b('k')) $$,
  'os brindes da linha, pela faixa (na fila, a pessoa inteira; o grupo separa por endereço)');
select is((select (i ->> 'prazo_postagem_ate')::timestamptz from fila where i ->> 'participante' = 'Pessoa 1 Confere'),
  (select min(prazo_postagem_ate) from public.redemptions where id = any (pg_temp.ids('a', 'b', 'c'))),
  'o prazo que vence primeiro');
select ok(not exists (
  select 1 from jsonb_array_elements(
    public.redemptions_for_review_by_person(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('a'), 200) -> 'itens') as i
   where (i ->> 'id')::bigint = pg_temp.b('a')),
  'o cursor é o id da linha: a próxima página começa depois de P1');

-- ---------------------------------------------------------------------------------------------------------------------
-- O grupo (aberto pelo brinde b, que não é o mais antigo)
-- ---------------------------------------------------------------------------------------------------------------------
create temp table limites_antes on commit drop as
select coalesce(sum(r.contador), 0)::integer as n from private.rate_limits r where r.chave = 'endereco:' || pg_temp.u(20)::text;
select set_config('t.g', public.redemption_review_person(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('b'))::text, true);
select results_eq(
  $$ select (b ->> 'id')::bigint from jsonb_array_elements(current_setting('t.g')::jsonb -> 'brindes') as b $$,
  $$ values (pg_temp.b('a')), (pg_temp.b('b')), (pg_temp.b('c')) $$,
  'o grupo: os três em conferência, pela faixa');
select results_eq(
  $$ select (o ->> 'id')::bigint, o ->> 'status' from jsonb_array_elements(current_setting('t.g')::jsonb -> 'outros_brindes') as o
      order by 1 $$,
  $$ values (pg_temp.b('d'), 'aprovado'::text), (pg_temp.b('k'), 'solicitado') $$,
  'o brinde já confirmado e o de outro endereço ficam em outros brindes');
select results_eq(
  $$ select x ->> 'endereco_enc', x ->> 'telefone_enc', x -> 'participante' ->> 'email', (x -> 'participante' ->> 'id')::uuid
       from (select current_setting('t.g')::jsonb as x) y $$,
  $$ values (pg_temp.cifra('end-1'), pg_temp.cifra('cel-1'), 'conferencia-pessoa-1@teste.local', pg_temp.u(1)) $$,
  'o endereço e o celular cifrados (o serviço decifra) e o e-mail');
select is((select count(*)::integer from public.audit_log a
            where a.acao = 'endereco_visto' and a.actor = pg_temp.u(20) and a.at = now()
              and a.entidade_id in (select x::text from unnest(pg_temp.ids('a', 'b', 'c')) as x)
              and a.dados ? 'versao'),
  3, 'um endereco_visto por brinde do grupo, cada um com a versão (D30)');
select is((select coalesce(sum(r.contador), 0)::integer from private.rate_limits r where r.chave = 'endereco:' || pg_temp.u(20)::text)
          - (select n from limites_antes),
  1, 'uma leitura no teto de endereços por abertura do grupo');
select is(public.redemption_review_person(pg_temp.uid('m'), pg_temp.sid('m'), pg_temp.b('f')),
  '{"ok": false, "motivo": "conflict_of_interest"}'::jsonb, 'conflito de interesse: o grupo não abre');
select throws_ok($$ select public.redemption_review_person(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('d')) $$,
  'not_in_review', 'brinde fora da conferência: o grupo não abre');

-- ---------------------------------------------------------------------------------------------------------------------
-- Confirmar o grupo: tudo ou nada
-- ---------------------------------------------------------------------------------------------------------------------
select throws_ok($$ select public.release_redemptions(pg_temp.uid('l'), pg_temp.sid('l'), array[]::bigint[]) $$,
  '22023', 'invalid_input', 'sem pedido: entrada inválida');
select throws_ok($$ select public.release_redemptions(pg_temp.uid('l'), pg_temp.sid('l'), array[pg_temp.b('a'), pg_temp.b('a')]) $$,
  '22023', 'invalid_input', 'pedido repetido: entrada inválida');
select throws_ok($$ select public.release_redemptions(pg_temp.uid('l'), pg_temp.sid('l'), (select array_agg(x::bigint) from generate_series(1, 21) as x)) $$,
  '22023', 'invalid_input', 'mais de 20: entrada inválida');
select throws_ok($$ select public.release_redemptions(pg_temp.uid('l'), pg_temp.sid('l'), array[pg_temp.b('a'), -1]) $$,
  'P0002', 'redemption_not_found', 'pedido que não existe');
select throws_ok($$ select public.release_redemptions(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.ids('a', 'e')) $$,
  '22023', 'redemptions_not_grouped', 'donos diferentes: recusado');
select throws_ok($$ select public.release_redemptions(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.ids('a', 'd')) $$,
  'not_in_review', 'um fora da conferência: recusado');
update public.redemptions set endereco_hash = pg_temp.h('outro-endereco') where id = pg_temp.b('c');
select throws_ok($$ select public.release_redemptions(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.ids('a', 'b', 'c')) $$,
  '22023', 'redemptions_not_grouped', 'endereços diferentes: recusado');
update public.redemptions set endereco_hash = pg_temp.h('end-1') where id = pg_temp.b('c');
select throws_ok($$ select public.release_redemptions(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.ids('a', 'b', 'c')) $$,
  'redemption_changed', 'quem não abriu o grupo não confirma (D30, por brinde)');
select is(pg_temp.status('a') || pg_temp.status('b') || pg_temp.status('c'), 'solicitadosolicitadosolicitado',
  'nada mudou com as recusas');
select is(public.release_redemptions(pg_temp.uid('m'), pg_temp.sid('m'), array[pg_temp.b('f')]),
  '{"ok": false, "motivo": "conflict_of_interest"}'::jsonb, 'conflito de interesse: não confirma');
select is(public.release_redemptions(pg_temp.uid('m'), pg_temp.sid('m'), array[pg_temp.b('e'), pg_temp.b('f')]),
  '{"ok": false, "motivo": "conflict_of_interest"}'::jsonb, 'donos misturados com um ligado: o conflito vem antes da recusa');
select is((select count(*)::integer from public.audit_log a
            where a.acao = 'conflito_interesse_barrado' and a.actor = pg_temp.u(23) and a.at = now()
              and a.entidade_id = pg_temp.b('f')::text and a.dados ->> 'etapa' = 'confirmar'),
  2, 'e vira alerta à gestão, como as outras tentativas');
select is(public.release_redemptions(pg_temp.uid('l'), pg_temp.sid('l'), array[pg_temp.b('c'), pg_temp.b('a'), pg_temp.b('b')]) ->> 'status',
  'aprovado', 'quem abriu o grupo confirma os três de uma vez (em qualquer ordem)');
select results_eq(
  $$ select d.id, d.status, (select e.por from public.redemption_events e where e.redemption_id = d.id and e.status = 'aprovado')
       from public.redemptions d where d.id = any (pg_temp.ids('a', 'b', 'c')) order by d.id $$,
  $$ select x, 'aprovado'::text, pg_temp.u(20) from unnest(pg_temp.ids('a', 'b', 'c')) as x order by x $$,
  'os três aprovados, cada um com o evento e o nome de quem conferiu');
select is((select count(*)::integer from public.audit_log a
            where a.acao = 'resgate_conferido' and a.actor = pg_temp.u(20) and a.at = now()
              and a.entidade_id in (select x::text from unnest(pg_temp.ids('a', 'b', 'c')) as x)),
  3, 'um registro de auditoria por brinde');
select results_eq(
  $$ select titulo, texto from public.notifications where user_id = pg_temp.u(1) and tipo = 'resgate_aprovado' and created_at = now()
      order by id $$,
  $$ values ('Seu brinde foi conferido'::text, (select protocolo from public.redemptions where id = pg_temp.b('d'))),
            ('Seus 3 brindes foram conferidos',
             (select string_agg(protocolo, ', ' order by id) from public.redemptions where id = any (pg_temp.ids('a', 'b', 'c')))) $$,
  'um aviso só para o grupo, com os protocolos (o de d veio antes, sozinho)');

-- D30 depois da abertura: P6 muda o celular; a confirmação é recusada sem mudar nada. Depois, a conta sinalizada.
select public.redemption_review_person(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('m'));
select public.set_profile_data(pg_temp.uid('p6'), pg_temp.sid('p6'), 'Pessoa 6 Confere', '1990-01-15', pg_temp.cifra('cel-6-novo'), 'SP');
select throws_ok($$ select public.release_redemptions(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.ids('m', 'n')) $$,
  'redemption_changed', 'o celular mudou depois da abertura: a confirmação do grupo é recusada (D30)');
select is(pg_temp.status('m') || pg_temp.status('n'), 'solicitadosolicitado', 'e nada mudou');
select is(public.redemption_review_person(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('m')) ->> 'telefone_enc',
  pg_temp.cifra('cel-6-novo'), 'aberto de novo, o grupo mostra o celular novo');
update public.profiles set status = 'sinalizado' where id = pg_temp.u(6);
select throws_ok($$ select public.release_redemptions(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.ids('m', 'n')) $$,
  '42501', 'account_flagged', 'conta sinalizada: o grupo não vai para a logística');
select is(pg_temp.status('m') || pg_temp.status('n'), 'solicitadosolicitado', 'e nada mudou');

-- S-31 (P-396): confirmar só parte do grupo. P7 tem q, r e t no mesmo endereço: q vai, r e t ficam em conferência.
insert into auth.users (id, email, email_confirmed_at) values (pg_temp.u(7), 'conferencia-pessoa-7@teste.local', now());
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem)
values (pg_temp.u(7), 'Pessoa 7 Confere', pg_temp.h('cpf-p7'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste');
insert into s values ('p7', pg_temp.u(7), tests.sessao(pg_temp.u(7)));
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, reservado, ativo)
select 'Faixa Pessoa ' || x.nome, 98860 + x.n, 'Modelo ' || x.nome, 10, 10, 1, false
  from unnest(array['q', 'r', 't']) with ordinality as x (nome, n);
insert into b
select x.nome, private.conceder_brinde(pg_temp.u(7), w.id, w.nome, w.faixa_pontos, pg_temp.u(7))
  from unnest(array['q', 'r', 't']) as x (nome)
  join public.reward_products w on w.nome = 'Faixa Pessoa ' || x.nome and w.created_at = now()
 order by x.nome;
select public.set_profile_address(pg_temp.uid('p7'), pg_temp.sid('p7'), pg_temp.cifra('end-7'), pg_temp.h('end-7'));
select public.set_profile_data(pg_temp.uid('p7'), pg_temp.sid('p7'), 'Pessoa 7 Confere', '1990-01-15', pg_temp.cifra('cel-7'), 'SP');
select public.redemption_review_person(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('q'));
create temp table prazo_antes on commit drop as
  select id, prazo_postagem_ate from public.redemptions where id = any (pg_temp.ids('r', 't'));
select is(public.release_redemptions(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.ids('q')) ->> 'status',
  'aprovado', 'S-31: confirma um dos três do grupo');
select is(pg_temp.status('q') || ',' || pg_temp.status('r') || ',' || pg_temp.status('t'), 'aprovado,solicitado,solicitado',
  'S-31: os outros dois continuam em conferência');
select results_eq(
  $$ select d.id, d.prazo_postagem_ate, d.prazo_postagem_ate is not null
       from public.redemptions d where d.id = any (pg_temp.ids('r', 't')) order by d.id $$,
  $$ select p.id, p.prazo_postagem_ate, true from prazo_antes p order by p.id $$,
  'S-31: com o próprio prazo');
select results_eq(
  $$ select titulo, texto from public.notifications where user_id = pg_temp.u(7) and tipo = 'resgate_aprovado' and created_at = now() $$,
  $$ values ('Seu brinde foi conferido'::text, (select protocolo from public.redemptions where id = pg_temp.b('q'))) $$,
  'S-31: o aviso fala só do confirmado');
select results_eq(
  $$ select (x ->> 'id')::bigint
       from jsonb_array_elements(public.redemption_review_person(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('r')) -> 'brindes') as x $$,
  $$ values (pg_temp.b('r')), (pg_temp.b('t')) $$,
  'S-31: o grupo que sobrou abre com os dois');

-- ---------------------------------------------------------------------------------------------------------------------
-- Devolver o grupo
-- ---------------------------------------------------------------------------------------------------------------------
select throws_ok($$ select public.return_redemptions(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.ids('e', 'g'), 'O CEP não bate com a cidade.') $$,
  '22023', 'redemptions_not_grouped', 'devolver: donos diferentes');
select throws_ok($$ select public.return_redemptions(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.ids('a', 'k'), 'O CEP não bate com a cidade.') $$,
  'not_in_review', 'devolver: um fora da conferência');
select throws_ok($$ select public.return_redemptions(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.ids('k', 'b'), 'O CEP não bate com a cidade.') $$,
  'not_in_review', 'devolver: o confirmado não volta');
select is(public.return_redemptions(pg_temp.uid('m'), pg_temp.sid('m'), pg_temp.ids('f'), 'O CEP não bate com a cidade.'),
  '{"ok": false, "motivo": "conflict_of_interest"}'::jsonb, 'devolver: conflito de interesse');
select throws_ok($$ select public.return_redemptions(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.ids('g', 'h'), 'curto') $$,
  '22023', 'reason_required', 'devolver exige o texto (10 a 400 caracteres)');
select is(public.return_redemptions(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.ids('g', 'h'), '  O CEP não   bate com a cidade.  ') ->> 'status',
  'disponivel', 'a logística devolve os dois de uma vez');
select results_eq(
  $$ select status, endereco_enc is null and endereco_hash is null and telefone_enc is null and prazo_postagem_ate is null,
            correcao_pedida
       from public.redemptions where id = any (pg_temp.ids('g', 'h')) order by id $$,
  $$ values ('disponivel'::text, true, 'O CEP não bate com a cidade.'::text), ('disponivel', true, 'O CEP não bate com a cidade.') $$,
  'os dois voltam a disponível, sem endereço, com o texto');
select results_eq(
  $$ select titulo, texto from public.notifications where user_id = pg_temp.u(4) and tipo = 'resgate_status' and created_at = now() $$,
  $$ values ('Corrija os dados de entrega dos seus brindes'::text,
             'Faixa Pessoa g, Faixa Pessoa h · O CEP não bate com a cidade. Corrija no Perfil: os brindes voltam para a conferência quando o perfil for salvo.'::text) $$,
  'um aviso só, com os brindes e o texto');
select is((select count(*)::integer from public.audit_log a
            where a.acao = 'resgate_devolvido' and a.actor = pg_temp.u(20) and a.at = now()
              and a.entidade_id in (select x::text from unnest(pg_temp.ids('g', 'h')) as x)),
  2, 'um registro de auditoria por brinde, sem o texto');
select public.return_redemptions(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.ids('i', 'j'), 'O número da casa está faltando no endereço.');
select is((select texto from public.notifications where user_id = pg_temp.u(5) and tipo = 'resgate_status' and created_at = now()),
  '2 brindes · O número da casa está faltando no endereço. Corrija no Perfil: os brindes voltam para a conferência quando o perfil for salvo.',
  'nomes longos: "2 brindes", e o texto de quem confere vai inteiro');

-- O teto de endereços: estourado, o grupo não abre e não grava leitura.
update public.settings set valor = '1' where chave = 'logistica_enderecos_hora';
select is(public.redemption_review_person(pg_temp.uid('m'), pg_temp.sid('m'), pg_temp.b('e')) ->> 'ok', 'true',
  'a primeira abertura da hora passa');
select is(public.redemption_review_person(pg_temp.uid('m'), pg_temp.sid('m'), pg_temp.b('e')) ->> 'motivo', 'address_cap',
  'a segunda bate no teto');
select is((select count(*)::integer from public.audit_log a
            where a.acao = 'endereco_visto' and a.actor = pg_temp.u(23) and a.at = now() and a.entidade_id = pg_temp.b('e')::text),
  1, 'e não grava leitura');

-- ---------------------------------------------------------------------------------------------------------------------
-- Quem continua fora
-- ---------------------------------------------------------------------------------------------------------------------
select throws_ok($$ select public.redemptions_for_review_by_person(pg_temp.uid('r'), pg_temp.sid('r'), null, 20) $$,
  '42501', 'forbidden', 'a leitura não lista');
select throws_ok($$ select public.redemption_review_person(pg_temp.uid('r'), pg_temp.sid('r'), pg_temp.b('e')) $$,
  '42501', 'forbidden', 'a leitura não abre');
select throws_ok($$ select public.return_redemptions(pg_temp.uid('p2'), pg_temp.sid('p2'), pg_temp.ids('e'), 'O CEP não bate com a cidade.') $$,
  '42501', 'forbidden', 'o participante não devolve');
select is(public.redemption_review_person(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.b('e')) ->> 'ok', 'true',
  'a gestão abre o grupo');

select * from finish();
rollback;
