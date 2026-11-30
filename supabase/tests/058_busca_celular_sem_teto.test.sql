-- busca_celular_sem_teto (S-27, P-367 e P-368, 30/11/2026): a busca da planilha pelo hash do celular (auditor,
-- logística e gestão; auditada sem o número; sem anonimizados), o hash gravado pelo serviço na sessão do participante,
-- apagado na troca do celular e na exclusão LGPD, a preparação dos já cadastrados (só a gestão; sem sobrescrever e sem
-- gravar sobre uma cifra trocada) e o fim do limite de decisões por hora (`mod_decisoes_hora` nulo).
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou (os ids
-- `00000058-…` vêm antes dos outros na ordem do id, e o prefixo `zzzs27` dos nomes só existe aqui).
begin;
create extension if not exists pgtap with schema extensions;
select plan(42);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('00000058-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('busca-celular:' || p, 'sha256'), 'hex');
$$;
-- Uma cifra no formato do `cripto/` (o banco não decifra; só confere a forma).
create function pg_temp.cifra(p text) returns text language sql immutable as $$
  select 'v1:' || encode(convert_to(p, 'UTF8'), 'base64') || ':Y2lmcmE=:dGFn';
$$;
-- O código da exceção de uma chamada, ou `ok` (para conferir que uma recusa NÃO aconteceu).
create function pg_temp.erro_de(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlerrm;
end $$;

update public.settings set valor = 'false' where chave = 'modo_instabilidade';

-- P1 com celular (o hash gravado pelo serviço); P2 com celular sem hash (a preparar); P3 sem celular; P4 com celular e
-- o mesmo hash de P1 (duas contas, um celular); P5 anonimizado, com o hash ainda (para provar o filtro). Equipe: A
-- auditor, G gestão, L logística e R leitura.
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 's27-' || n || '@teste.local', now() - interval '10 days'
  from unnest(array[1, 2, 3, 4, 5, 6, 20, 22, 24, 25]) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, telefone_enc, uf, status, origem, anonimizado_em,
                             created_at)
select pg_temp.u(x.n), x.nome, pg_temp.h('cpf-' || x.n), 'v1:aXY=:Y2lmcmE=:dGFn', date '1990-01-15',
       case when x.cel then pg_temp.cifra('cel-' || x.n) end, case when x.cel then 'SC' end, 'ativo', 'teste',
       case when x.n in (5, 6) then now() end, now() - interval '10 days'
  from (values (1, 'Zzzs27 Ana', true), (2, 'Zzzs27 Bia', true), (3, 'Zzzs27 Caio', false),
               (4, 'Zzzs27 Duda', true), (5, 'Zzzs27 Eva', true), (6, 'Zzzs27 Fabi', true)) as x (n, nome, cel);
update public.profiles set telefone_hash = pg_temp.h('48996710238') where id in (pg_temp.u(4), pg_temp.u(5));
insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, ativado_em, adm) values
  (pg_temp.u(20), 'auditor',   'Ana S27', pg_temp.h('cpf-a'), 'teste', now(), false),
  (pg_temp.u(22), 'gestao',    'Gil S27', pg_temp.h('cpf-g'), 'teste', now(), false),
  (pg_temp.u(24), 'logistica', 'Lia S27', pg_temp.h('cpf-l'), 'teste', now(), false),
  (pg_temp.u(25), 'leitura',   'Rui S27', pg_temp.h('cpf-r'), 'teste', now(), false);
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('p1', pg_temp.u(1), tests.sessao(pg_temp.u(1))),
  ('p3', pg_temp.u(3), tests.sessao(pg_temp.u(3))),
  ('a',  pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '0', true)),
  ('g',  pg_temp.u(22), tests.sessao(pg_temp.u(22), 'aal2', interval '0', true)),
  ('l',  pg_temp.u(24), tests.sessao(pg_temp.u(24), 'aal2', interval '0', true)),
  ('r',  pg_temp.u(25), tests.sessao(pg_temp.u(25), 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;
create function pg_temp.hash_de(n integer) returns text language sql as $$
  select p.telefone_hash from public.profiles p where p.id = pg_temp.u(n);
$$;
create function pg_temp.buscar(p_quem text, p_hash text) returns jsonb language sql as $$
  select public.participants_by_phone(pg_temp.uid(p_quem), pg_temp.sid(p_quem), p_hash);
$$;
create function pg_temp.nossos(p jsonb) returns uuid[] language sql as $$
  select coalesce(array_agg((x.i ->> 'id')::uuid order by x.i ->> 'id'), '{}')
    from jsonb_array_elements(p -> 'itens') as x (i)
   where (x.i ->> 'id')::uuid in (select pg_temp.u(n) from generate_series(1, 6) as n);
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Sem o limite de decisões por hora
-- ---------------------------------------------------------------------------------------------------------------------
select is(private.setting('mod_decisoes_hora'), 'null'::jsonb, 'o teto de decisões por hora fica nulo (sem teto)');
-- Três decisões de A na última hora: com o teto de antes (2, aqui), o próximo cupom é recusado; sem teto, não.
insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados, status,
                             pontos_aprovados, reviewed_by, reviewed_at)
select pg_temp.u(1), lpad((5800 + n)::text, 44, '9'), '12345678000190', 'SP', '2611', '001', lpad(n::text, 9, '0'), 1,
       'aprovado', 1, pg_temp.u(20), now() - interval '10 minutes'
  from generate_series(1, 3) as n;
update public.settings set valor = '2' where chave = 'mod_decisoes_hora';
select is(pg_temp.erro_de(format('select public.claim_next_receipt(%L, %L)', pg_temp.uid('a'), pg_temp.sid('a'))),
  'decision_cap', 'com um teto, a quarta decisão da hora seria barrada (o teste conta certo)');
update public.settings set valor = 'null' where chave = 'mod_decisoes_hora';
select isnt(pg_temp.erro_de(format('select public.claim_next_receipt(%L, %L)', pg_temp.uid('a'), pg_temp.sid('a'))),
  'decision_cap', 'sem teto, a pessoa da equipe segue decidindo');

-- ---------------------------------------------------------------------------------------------------------------------
-- O hash gravado pelo serviço, na sessão do participante
-- ---------------------------------------------------------------------------------------------------------------------
select is(public.profile_phone_hash_set(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.cifra('cel-outro'),
                                         pg_temp.h('x')) ->> 'gravado',
  'false', 'com outra cifra (uma troca no meio), o hash não é gravado');
select is(public.profile_phone_hash_set(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.cifra('cel-1'),
                                         pg_temp.h('48996710238')) ->> 'gravado',
  'true', 'o participante com celular grava o próprio hash, com a cifra que está gravada');
select is(pg_temp.hash_de(1), pg_temp.h('48996710238'), 'o hash fica no perfil dele');
select is(public.profile_phone_hash_set(pg_temp.uid('p3'), pg_temp.sid('p3'), pg_temp.cifra('cel-3'), pg_temp.h('x'))
            ->> 'gravado', 'false', 'sem celular, nada é gravado');
select is(pg_temp.hash_de(3), null, 'e o perfil sem celular continua sem hash');
select throws_ok(
  format('select public.profile_phone_hash_set(%L, %L, %L, %L)', pg_temp.u(2), pg_temp.sid('p1'), pg_temp.cifra('cel-2'),
         pg_temp.h('y')),
  '28000', 'not_authenticated', 'só na sessão do próprio participante');
select throws_ok(
  format('select public.profile_phone_hash_set(%L, %L, %L, %L)', pg_temp.uid('p1'), pg_temp.sid('p1'),
         pg_temp.cifra('cel-1'), 'ABC'),
  '22023', 'invalid_input', 'o hash tem 64 hex');

-- ---------------------------------------------------------------------------------------------------------------------
-- A busca
-- ---------------------------------------------------------------------------------------------------------------------
select is(pg_temp.nossos(pg_temp.buscar('a', pg_temp.h('48996710238'))), array[pg_temp.u(1), pg_temp.u(4)],
  'o auditor acha as duas contas com o celular (o anonimizado não)');
select is(pg_temp.nossos(pg_temp.buscar('l', pg_temp.h('48996710238'))), array[pg_temp.u(1), pg_temp.u(4)],
  'a logística (o SAC) também');
select is(pg_temp.nossos(pg_temp.buscar('g', pg_temp.h('48996710238'))), array[pg_temp.u(1), pg_temp.u(4)],
  'e a gestão');
select is(pg_temp.nossos(pg_temp.buscar('a', pg_temp.h('outro'))), '{}'::uuid[], 'outro celular: ninguém');
select is(
  (select array(select k from jsonb_object_keys(x.i) as k order by k collate "C")
     from jsonb_array_elements(pg_temp.buscar('a', pg_temp.h('48996710238')) -> 'itens') as x (i)
    where x.i ->> 'id' = pg_temp.u(1)::text),
  array['cadastro_em', 'cpf_enc', 'cupons', 'id', 'nome', 'situacao', 'uf'],
  'no formato da planilha (o cpf_enc só para o serviço mascarar), sem o celular nem o hash');
select throws_ok(format('select pg_temp.buscar(%L, %L)', 'r', pg_temp.h('48996710238')),
  '42501', 'forbidden', 'a leitura não busca');
select throws_ok(format('select pg_temp.buscar(%L, %L)', 'p1', pg_temp.h('48996710238')),
  '42501', 'forbidden', 'o participante não busca');
select throws_ok(format('select pg_temp.buscar(%L, %L)', 'a', '48996710238'),
  '22023', 'invalid_input', 'só o hash: o número nunca chega ao banco');
select is(
  (select count(*)::integer from public.audit_log a
    where a.acao = 'participantes_buscados_por_celular' and a.actor = pg_temp.u(20) and a.at = now()),
  3, 'cada busca do auditor vai para a auditoria (as três acima)');
select ok(not exists (select 1 from public.audit_log a
                       where a.acao = 'participantes_buscados_por_celular' and a.at = now()
                         and (a.dados::text like '%' || pg_temp.h('48996710238') || '%'
                              or a.dados ?| array['hash', 'celular', 'telefone'])),
  'a auditoria não guarda o celular nem o hash, só quantos achou');
select is(
  (select (a.dados ->> 'encontrados')::integer from public.audit_log a
    where a.acao = 'participantes_buscados_por_celular' and a.actor = pg_temp.u(24) and a.at = now()),
  2, 'com quantos achou (P1 e P4)');

-- ---------------------------------------------------------------------------------------------------------------------
-- A preparação dos já cadastrados (só a gestão)
-- ---------------------------------------------------------------------------------------------------------------------
create temp table pend on commit drop as
  select public.phone_hash_pending(pg_temp.uid('g'), pg_temp.sid('g'), 10, null) as r;
select is(
  (select array_agg((x.i ->> 'id')::uuid order by x.i ->> 'id')
     from pend, jsonb_array_elements(pend.r -> 'itens') as x (i)
    where (x.i ->> 'id')::uuid in (select pg_temp.u(n) from generate_series(1, 6) as n)),
  array[pg_temp.u(2)], 'o pendente: só quem tem celular, não tem hash e não foi anonimizado (P6 fica fora)');
create function pg_temp.pendentes_depois(p_depois uuid) returns integer language sql as $$
  select count(*)::integer
    from jsonb_array_elements(public.phone_hash_pending(pg_temp.uid('g'), pg_temp.sid('g'), 10, p_depois) -> 'itens')
         as x (i)
   where (x.i ->> 'id')::uuid in (select pg_temp.u(n) from generate_series(1, 6) as n);
$$;
select is(pg_temp.pendentes_depois(pg_temp.u(1)), 1, 'o lote depois do cursor traz quem vem depois dele (P2)');
select is(pg_temp.pendentes_depois(pg_temp.u(2)), 0,
  'e não repete quem já veio (a cifra que não abre não volta a cada lote)');
select is(public.phone_hash_pending(pg_temp.uid('g'), pg_temp.sid('g'), 0, null) -> 'itens', '[]'::jsonb,
  'com limite 0, só a contagem: nenhuma cifra sai');
select is(
  (select x.i ->> 'telefone_enc' from pend, jsonb_array_elements(pend.r -> 'itens') as x (i)
    where x.i ->> 'id' = pg_temp.u(2)::text),
  pg_temp.cifra('cel-2'), 'com a cifra, só para o serviço decifrar');
select ok((select (r ->> 'faltam')::integer >= 1 from pend), 'e quantos faltam');
select throws_ok(format('select public.phone_hash_pending(%L, %L, 10, null)', pg_temp.uid('a'), pg_temp.sid('a')),
  '42501', 'forbidden', 'o auditor não prepara');
select throws_ok(format('select public.phone_hash_pending(%L, %L, 10, null)', pg_temp.uid('l'), pg_temp.sid('l')),
  '42501', 'forbidden', 'a logística não prepara');
create function pg_temp.preencher(p_quem text, p_itens jsonb) returns jsonb language sql as $$
  select public.phone_hash_fill(pg_temp.uid(p_quem), pg_temp.sid(p_quem), p_itens);
$$;
select is(pg_temp.preencher('g', jsonb_build_array(
            jsonb_build_object('id', pg_temp.u(2), 'telefone_enc', pg_temp.cifra('cel-velho'), 'hash', pg_temp.h('b')))) ->> 'gravados',
  '0', 'a cifra trocada no meio não recebe o hash do número velho');
select is(pg_temp.preencher('g', jsonb_build_array(
            jsonb_build_object('id', pg_temp.u(2), 'telefone_enc', pg_temp.cifra('cel-2'), 'hash', pg_temp.h('b')),
            jsonb_build_object('id', pg_temp.u(1), 'telefone_enc', pg_temp.cifra('cel-1'), 'hash', pg_temp.h('z')))) ->> 'gravados',
  '1', 'grava o pendente e não sobrescreve um hash já gravado');
select is(array[pg_temp.hash_de(1), pg_temp.hash_de(2)], array[pg_temp.h('48996710238'), pg_temp.h('b')],
  'P1 mantém o hash; P2 recebe o dele');
select ok(exists (select 1 from public.audit_log a
                   where a.acao = 'busca_celular_preparada' and a.actor = pg_temp.u(22) and a.at = now()
                     and (a.dados ->> 'gravados')::integer = 1),
  'a preparação vai para a auditoria, com quantos gravou');
select throws_ok(format('select pg_temp.preencher(%L, %L)', 'g', '[{"id": "x", "hash": "y"}]'),
  '22023', 'invalid_input', 'itens fora da forma');
select throws_ok(format('select pg_temp.preencher(%L, %L)', 'g',
                        jsonb_build_array(jsonb_build_object('id', pg_temp.u(2), 'telefone_enc', 'x'))),
  '22023', 'invalid_input', 'item sem o hash (nulo não passa)');
select is(pg_temp.preencher('g', jsonb_build_array(
            jsonb_build_object('id', pg_temp.u(6), 'telefone_enc', pg_temp.cifra('cel-6'), 'hash', pg_temp.h('f')))) ->> 'gravados',
  '0', 'o anonimizado não recebe hash');
select throws_ok(format('select pg_temp.preencher(%L, %L)', 'a', '[]'),
  '42501', 'forbidden', 'o auditor não grava hash');

-- ---------------------------------------------------------------------------------------------------------------------
-- A troca do celular e a exclusão LGPD apagam o hash
-- ---------------------------------------------------------------------------------------------------------------------
select is((public.set_profile_data(pg_temp.uid('p1'), pg_temp.sid('p1'), 'Zzzs27 Ana', date '1990-01-15', null, null)
           ->> 'ok'), 'true', 'salvar os dados sem celular novo');
select is(pg_temp.hash_de(1), pg_temp.h('48996710238'), 'sem celular novo, o hash fica');
select is((public.set_profile_data(pg_temp.uid('p1'), pg_temp.sid('p1'), 'Zzzs27 Ana', date '1990-01-15',
                                   pg_temp.cifra('cel-novo'), 'SC') ->> 'ok'), 'true', 'trocar o celular');
select is(pg_temp.hash_de(1), null, 'o celular novo apaga o hash (o serviço grava o novo logo depois)');
select ok(pg_get_functiondef('public.lgpd_anonymize(uuid, uuid, text)'::regprocedure)
            like '%telefone_enc = null, telefone_hash = null,%',
  'a exclusão pelo titular apaga o hash junto com o celular');

select * from finish();
rollback;
