-- foto_vista_depois_da_url (P-171): pedir o caminho da foto (`receipt_photo_path`) não conta como foto vista; a vista
-- só é gravada pela `receipt_photo_view`, que o serviço chama depois de assinar a URL de 60 s. Decidir sem a vista
-- continua recusado (`photo_not_viewed`). As duas conferem papel, sessão, reserva, conflito e a foto do cupom.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('30fa0000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('foto-vista:' || p, 'sha256'), 'hex');
$$;

-- Participantes: P1 e P2 comuns, PM com o CPF de A3 (conflito). Equipe: A1, A2 e A3 auditores, G gestão.
insert into auth.users (id, email)
select pg_temp.u(n), 'foto-vista-' || n || '@teste.local' from unnest(array[1, 2, 3, 20, 21, 22, 23]) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem) values
  (pg_temp.u(1), 'Paula Foto',   pg_temp.h('cpf-p1'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste'),
  (pg_temp.u(2), 'Pedro Foto',   pg_temp.h('cpf-p2'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste'),
  (pg_temp.u(3), 'Mesma Pessoa', pg_temp.h('cpf-a3'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste');
insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, ativado_em) values
  (pg_temp.u(20), 'auditor', 'Ana Foto',   pg_temp.h('cpf-a1'), 'teste', now()),
  (pg_temp.u(21), 'auditor', 'Beto Foto',  pg_temp.h('cpf-a2'), 'teste', now()),
  (pg_temp.u(22), 'auditor', 'Caio Foto',  pg_temp.h('cpf-a3'), 'teste', now()),
  (pg_temp.u(23), 'leitura', 'Gil Foto',   pg_temp.h('cpf-g'),  'teste', now());
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('a1', pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '0', true)),
  ('a2', pg_temp.u(21), tests.sessao(pg_temp.u(21), 'aal2', interval '0', true)),
  ('a3', pg_temp.u(22), tests.sessao(pg_temp.u(22), 'aal2', interval '0', true)),
  ('g', pg_temp.u(23), tests.sessao(pg_temp.u(23), 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;

-- Cupom em análise com item, foto e upload processado (como na 013); devolve o id.
create temp sequence chaves;
create function pg_temp.cupom(p_dono integer) returns bigint language plpgsql as $$
declare
  v_n    bigint := nextval('chaves');
  v_id   bigint;
  v_foto bigint;
  v_up   uuid := gen_random_uuid();
  v_path text := pg_temp.u(p_dono)::text || '/' || v_up::text || '.jpg';
begin
  insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados)
  values (pg_temp.u(p_dono), lpad(v_n::text, 44, '3'), '12345678000190', 'SP', '2611', '001', lpad(v_n::text, 9, '0'), 2)
  returning id into v_id;
  insert into public.receipt_items (receipt_id, user_id, sku, qtd, pontos_unit) values (v_id, pg_temp.u(p_dono), 'trad', 2, 1);
  insert into private.receipt_photos (receipt_id, user_id, path, ordem, bytes, largura, altura, sha256)
  values (v_id, pg_temp.u(p_dono), v_path, 1, 1000, 100, 100, repeat('a', 64))
  returning id into v_foto;
  insert into private.uploads_emitidos (id, user_id, path, status, photo_id, ip_hash, expira_em, processado_em)
  values (v_up, pg_temp.u(p_dono), v_path, 'processado', v_foto, repeat('e', 64), now(), now());
  return v_id;
end $$;
create temp table c (nome text primary key, id bigint not null) on commit drop;
insert into c values ('p1', pg_temp.cupom(1)), ('p2', pg_temp.cupom(2)), ('pm', pg_temp.cupom(3));
create function pg_temp.c(p text) returns bigint language sql as $$ select c.id from c where c.nome = p $$;
create function pg_temp.foto_id(p_id bigint) returns uuid language sql as $$
  select u.id from private.uploads_emitidos u join private.receipt_photos f on f.id = u.photo_id where f.receipt_id = p_id;
$$;
create function pg_temp.caminho(p text, p_cupom text) returns jsonb language sql as $$
  select public.receipt_photo_path(pg_temp.uid(p), pg_temp.sid(p), pg_temp.c(p_cupom), pg_temp.foto_id(pg_temp.c(p_cupom)));
$$;
create function pg_temp.vista(p text, p_cupom text) returns jsonb language sql as $$
  select public.receipt_photo_view(pg_temp.uid(p), pg_temp.sid(p), pg_temp.c(p_cupom), pg_temp.foto_id(pg_temp.c(p_cupom)));
$$;
create function pg_temp.vistas(p_cupom text) returns integer language sql as $$
  select count(*)::integer from private.photo_views v where v.receipt_id = pg_temp.c(p_cupom);
$$;
create function pg_temp.motivo(p_inicio text) returns integer language sql as $$
  select m.id::integer from public.rejection_reasons m where m.texto like p_inicio || '%';
$$;
create function pg_temp.decidir(p text, p_cupom text, p_decisao text, p_motivo integer default null) returns jsonb
language sql as $$
  select public.review_receipt(pg_temp.uid(p), pg_temp.sid(p), pg_temp.c(p_cupom), p_decisao, p_motivo, null, null);
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- A função nova: só o servidor executa
-- ---------------------------------------------------------------------------------------------------------------------
select has_function('public', 'receipt_photo_path', array['uuid', 'uuid', 'bigint', 'uuid'],
  'receipt_photo_path(p_user_id, p_session_id, p_id, p_foto_id) existe');
select is(array[has_function_privilege('anon', 'public.receipt_photo_path(uuid, uuid, bigint, uuid)', 'EXECUTE'),
                has_function_privilege('authenticated', 'public.receipt_photo_path(uuid, uuid, bigint, uuid)', 'EXECUTE'),
                has_function_privilege('service_role', 'public.receipt_photo_path(uuid, uuid, bigint, uuid)', 'EXECUTE')],
  array[false, false, true], 'receipt_photo_path: executável só por service_role');

-- ---------------------------------------------------------------------------------------------------------------------
-- Pedir o caminho não é ver a foto
-- ---------------------------------------------------------------------------------------------------------------------
select is(public.claim_receipt(pg_temp.uid('a1'), pg_temp.sid('a1'), pg_temp.c('p1'), 'conferência do teste da foto') ->> 'ok',
  'true', 'A1 reserva o cupom de P1');
select is(pg_temp.caminho('a1', 'p1') - 'path', '{"ok": true, "bucket": "cupons"}'::jsonb,
  'o caminho sai só para o servidor assinar, no bucket cupons');
select is(pg_temp.caminho('a1', 'p1') ->> 'path',
  (select f.path from private.receipt_photos f where f.receipt_id = pg_temp.c('p1')), 'é o caminho da foto pedida');
select is(pg_temp.vistas('p1'), 0, 'pedir o caminho (mesmo duas vezes) não grava a vista em photo_views');
select throws_ok($$ select pg_temp.decidir('a1', 'p1', 'reprovar', pg_temp.motivo('Foto')) $$, 'P0001', 'photo_not_viewed',
  'só com o caminho (sem a URL assinada e entregue), reprovar é recusado: photo_not_viewed');
select throws_ok($$ select pg_temp.decidir('a1', 'p1', 'aprovar') $$, 'P0001', 'photo_not_viewed',
  'só com o caminho, aprovar é recusado: photo_not_viewed');

-- ---------------------------------------------------------------------------------------------------------------------
-- A vista, depois da URL assinada
-- ---------------------------------------------------------------------------------------------------------------------
select is(pg_temp.vista('a1', 'p1'), '{"ok": true}'::jsonb, 'registrar a vista devolve só ok (o caminho sai do passo 1)');
select results_eq(
  $$ select v.staff_id, v.photo_id from private.photo_views v where v.receipt_id = pg_temp.c('p1') $$,
  $$ select pg_temp.u(20), f.id from private.receipt_photos f where f.receipt_id = pg_temp.c('p1') $$,
  'uma linha em photo_views, com o auditor e a foto');
select is(pg_temp.decidir('a1', 'p1', 'reprovar', pg_temp.motivo('Foto')) ->> 'status', 'reprovado',
  'com a vista registrada, a decisão passa da conferência da foto');

-- ---------------------------------------------------------------------------------------------------------------------
-- As mesmas conferências nos dois passos (e nenhuma vista quando recusa)
-- ---------------------------------------------------------------------------------------------------------------------
select throws_ok($$ select pg_temp.caminho('g', 'p2') $$, '42501', 'forbidden', 'a leitura não pede o caminho (a gestão pode: gestao_audita)');
select throws_ok($$ select pg_temp.vista('g', 'p2') $$, '42501', 'forbidden', 'a leitura não registra vista');
select throws_ok(
  $$ select public.receipt_photo_path(pg_temp.uid('a1'), pg_temp.sid('a2'), pg_temp.c('p2'), pg_temp.foto_id(pg_temp.c('p2'))) $$,
  '42501', 'forbidden', 'caminho com a sessão de outra pessoa: recusado');
select throws_ok(
  $$ select public.receipt_photo_view(pg_temp.uid('a1'), pg_temp.sid('a2'), pg_temp.c('p2'), pg_temp.foto_id(pg_temp.c('p2'))) $$,
  '42501', 'forbidden', 'vista com a sessão de outra pessoa: recusada');
select throws_ok($$ select pg_temp.caminho('a2', 'p2') $$, 'P0001', 'receipt_not_claimed', 'caminho sem a reserva: recusado');
select throws_ok($$ select pg_temp.vista('a2', 'p2') $$, 'P0001', 'receipt_not_claimed', 'vista sem a reserva: recusada');
select is(public.claim_receipt(pg_temp.uid('a2'), pg_temp.sid('a2'), pg_temp.c('p2'), 'conferência do teste da foto') ->> 'ok',
  'true', 'A2 reserva o cupom de P2');
select throws_ok(
  $$ select public.receipt_photo_path(pg_temp.uid('a2'), pg_temp.sid('a2'), pg_temp.c('p2'), pg_temp.foto_id(pg_temp.c('p1'))) $$,
  'P0002', 'photo_not_found', 'caminho da foto de outro cupom: recusado');
select throws_ok(
  $$ select public.receipt_photo_view(pg_temp.uid('a2'), pg_temp.sid('a2'), pg_temp.c('p2'), gen_random_uuid()) $$,
  'P0002', 'photo_not_found', 'vista de foto que não existe: recusada');
select is(pg_temp.vistas('p2'), 0, 'nenhuma recusa gravou vista no cupom de P2');
select throws_ok($$ select pg_temp.caminho('a1', 'p1') $$, 'P0001', 'receipt_not_pending', 'caminho de cupom já decidido: recusado');
select throws_ok($$ select pg_temp.vista('a1', 'p1') $$, 'P0001', 'receipt_not_pending', 'vista de cupom já decidido: recusada');
select is(pg_temp.vistas('p1'), 1, 'as recusas depois da decisão não gravaram vista');

-- Conflito de interesse (A3 tem o CPF de PM): a reserva é posta direto, como se viesse de antes da ligação.
update public.receipts set claimed_by = pg_temp.u(22), claimed_at = now(), claimed_until = now() + interval '5 minutes'
 where id = pg_temp.c('pm');
select is(pg_temp.caminho('a3', 'pm'), '{"ok": false, "motivo": "conflict_of_interest"}'::jsonb,
  'caminho do cupom de conta ligada: recusa devolvida, sem o caminho');
select is((select r.claimed_by from public.receipts r where r.id = pg_temp.c('pm')), null, 'o conflito solta a reserva');
update public.receipts set claimed_by = pg_temp.u(22), claimed_at = now(), claimed_until = now() + interval '5 minutes'
 where id = pg_temp.c('pm');
select is(pg_temp.vista('a3', 'pm'), '{"ok": false, "motivo": "conflict_of_interest"}'::jsonb,
  'vista do cupom de conta ligada: recusa devolvida');
select is(pg_temp.vistas('pm'), 0, 'o conflito não grava vista');
select is((select count(*)::integer from public.audit_log a
            where a.acao = 'conflito_interesse_barrado' and a.actor = pg_temp.u(22) and a.at = now()
              and a.dados ->> 'etapa' = 'foto'), 2, 'cada conflito barrado nos dois passos vai para a auditoria');

select * from finish();
rollback;
