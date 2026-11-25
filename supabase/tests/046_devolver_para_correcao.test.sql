-- devolver_para_correcao (25/11/2026, spec S-14; P-334): o auditor (ou a gestão) devolve o cupom em análise ao
-- participante, com um motivo da lista; a gestão devolve também um cupom já recusado, com justificativa. O participante
-- corrige os itens e, se quiser, a foto (a nova substitui a anterior na tela do auditor), até o fim do cadastro; o
-- cupom volta à fila com a data original, os sinais dos itens e da foto refeitos. Uma devolução por cupom.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(53);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('ee000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('devolver-para-correcao:' || p, 'sha256'), 'hex');
$$;

update public.settings set valor = 'false' where chave = 'modo_instabilidade';
-- O fim do cadastro no formato do parâmetro (com o fuso de Brasília).
create function pg_temp.fim_do_cadastro(p_quando timestamptz) returns void language sql as $$
  update public.settings
     set valor = to_jsonb(to_char(p_quando at time zone 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI:SS') || '-03:00')
   where chave = 'cadastro_fim';
$$;
select pg_temp.fim_do_cadastro(now() + interval '30 days');
insert into public.products (sku, nome, embalagem, pontos, qtd_alerta, ordem) values
  ('s14_um', 'Produto S14 Um', '1 un', 1, 12, 901),
  ('s14_cinco', 'Produto S14 Cinco', '1 un', 5, 12, 902);

-- P1 e P2 participantes; A e B auditores; G gestão; L logística.
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 's14-' || n || '@teste.local', now() from unnest(array[1, 2, 20, 21, 22, 23]) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem)
select pg_temp.u(n), 'Sintética S14 ' || n, pg_temp.h('cpf-' || n), 'v1:aXY=:Y2lmcmE=:dGFn', date '1990-01-15', 'ativo',
       'teste'
  from unnest(array[1, 2]) as n;
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em) values
  (pg_temp.u(20), 'auditor',   'Ana S14', 'teste', now()),
  (pg_temp.u(21), 'auditor',   'Bia S14', 'teste', now()),
  (pg_temp.u(22), 'gestao',    'Gil S14', 'teste', now()),
  (pg_temp.u(23), 'logistica', 'Lia S14', 'teste', now());
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('p1', pg_temp.u(1), tests.sessao(pg_temp.u(1))),
  ('p2', pg_temp.u(2), tests.sessao(pg_temp.u(2))),
  ('a', pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '0', true)),
  ('b', pg_temp.u(21), tests.sessao(pg_temp.u(21), 'aal2', interval '0', true)),
  ('g', pg_temp.u(22), tests.sessao(pg_temp.u(22), 'aal2', interval '0', true)),
  ('l', pg_temp.u(23), tests.sessao(pg_temp.u(23), 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;

-- Cupom em análise de 2 pontos (s14_um × 2), enviado há 3 dias, com foto e upload processado; devolve o id.
create temp sequence chaves;
create function pg_temp.cupom(p_dono integer) returns bigint language plpgsql as $$
declare
  v_n    bigint := nextval('chaves');
  v_id   bigint;
  v_foto bigint;
  v_up   uuid := gen_random_uuid();
  v_path text := pg_temp.u(p_dono)::text || '/' || v_up::text || '.jpg';
begin
  insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados, created_at)
  values (pg_temp.u(p_dono), lpad(v_n::text, 44, '8'), '12345678000190', 'SP', '2611', '001', lpad(v_n::text, 9, '0'), 2,
          now() - interval '3 days')
  returning id into v_id;
  insert into public.receipt_items (receipt_id, user_id, sku, qtd, pontos_unit) values (v_id, pg_temp.u(p_dono), 's14_um', 2, 1);
  insert into private.receipt_photos (receipt_id, user_id, path, ordem, bytes, largura, altura, sha256)
  values (v_id, pg_temp.u(p_dono), v_path, 1, 1000, 100, 100, pg_temp.h('foto-' || v_n))
  returning id into v_foto;
  insert into private.uploads_emitidos (id, user_id, path, status, photo_id, ip_hash, expira_em, processado_em)
  values (v_up, pg_temp.u(p_dono), v_path, 'processado', v_foto, repeat('e', 64), now(), now());
  return v_id;
end $$;
-- Foto nova processada e ainda sem cupom (como depois do `cupom processar`); devolve o id do upload.
create function pg_temp.foto_nova(p_dono integer, p_sha text) returns uuid language plpgsql as $$
declare
  v_up   uuid := gen_random_uuid();
  v_path text := pg_temp.u(p_dono)::text || '/' || v_up::text || '.jpg';
  v_foto bigint;
begin
  insert into private.receipt_photos (user_id, path, bytes, largura, altura, sha256)
  values (pg_temp.u(p_dono), v_path, 1000, 100, 100, p_sha)
  returning id into v_foto;
  insert into private.uploads_emitidos (id, user_id, path, status, photo_id, ip_hash, expira_em, processado_em)
  values (v_up, pg_temp.u(p_dono), v_path, 'processado', v_foto, repeat('e', 64), now(), now());
  return v_up;
end $$;
create temp table c (nome text primary key, id bigint not null) on commit drop;
insert into c values ('c1', pg_temp.cupom(1)), ('c2', pg_temp.cupom(1)), ('c3', pg_temp.cupom(1)), ('c4', pg_temp.cupom(1)),
                     ('c5', pg_temp.cupom(1)), ('c6', pg_temp.cupom(2)), ('c7', pg_temp.cupom(2)), ('c8', pg_temp.cupom(2));
create function pg_temp.c(p text) returns bigint language sql as $$ select c.id from c where c.nome = p $$;
create function pg_temp.foto_id(p_id bigint) returns uuid language sql as $$
  select u.id from private.uploads_emitidos u join private.receipt_photos f on f.id = u.photo_id
   where f.receipt_id = p_id and f.ordem is not null;
$$;
-- Reserva pelo protocolo e registra a vista da foto (o que a tela faz antes de decidir).
create function pg_temp.abrir(p text, p_cupom text) returns void language plpgsql as $$
begin
  perform public.claim_receipt(pg_temp.uid(p), pg_temp.sid(p), pg_temp.c(p_cupom), 'teste da devolução S14');
  perform public.receipt_photo_view(pg_temp.uid(p), pg_temp.sid(p), pg_temp.c(p_cupom), pg_temp.foto_id(pg_temp.c(p_cupom)));
end $$;
create function pg_temp.recusa() returns integer language sql as $$
  select m.id from public.rejection_reasons m where m.texto = 'O cupom não foi aprovado na análise.';
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 1. Só o servidor executa
-- ---------------------------------------------------------------------------------------------------------------------
select ok(not has_function_privilege('authenticated', 'public.return_receipt(uuid, uuid, bigint, text)', 'execute')
          and not has_function_privilege('authenticated',
                                         'public.return_rejected_receipt(uuid, uuid, bigint, text, text)', 'execute')
          and not has_function_privilege('authenticated',
                                         'public.correct_receipt(uuid, uuid, bigint, jsonb, uuid[], uuid)', 'execute')
          and has_function_privilege('service_role', 'public.correct_receipt(uuid, uuid, bigint, jsonb, uuid[], uuid)',
                                     'execute'),
  'as três funções novas são só do servidor');

-- ---------------------------------------------------------------------------------------------------------------------
-- 2. Devolver o cupom em análise (auditor e gestão, com a reserva e a foto vista)
-- ---------------------------------------------------------------------------------------------------------------------
select throws_ok($$ select public.return_receipt(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c1'), 'itens') $$,
  'receipt_not_claimed', 'sem a reserva, não devolve');
select public.claim_receipt(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c1'), 'teste da devolução S14');
select throws_ok($$ select public.return_receipt(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c1'), 'itens') $$,
  'photo_not_viewed', 'sem ver a foto, não devolve');
select public.receipt_photo_view(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c1'), pg_temp.foto_id(pg_temp.c('c1')));
select throws_ok($$ select public.return_receipt(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c1'), 'outro') $$,
  '22023', 'return_reason_invalid', 'motivo fora da lista, não devolve');
select throws_ok($$ select public.return_receipt(pg_temp.uid('b'), pg_temp.sid('b'), pg_temp.c('c1'), 'itens') $$,
  'receipt_not_claimed', 'o cupom reservado por outra pessoa, não');
select throws_ok($$ select public.return_receipt(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.c('c1'), 'itens') $$,
  '42501', 'forbidden', 'a logística não devolve');
select throws_ok($$ select public.return_receipt(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.c('c1'), 'itens') $$,
  '42501', 'forbidden', 'o participante não devolve');

select is(public.return_receipt(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c1'), 'itens') ->> 'status', 'devolvido',
  'a auditora devolve o cupom reservado, com a foto vista');
select results_eq(
  $$ select r.status, r.claimed_by is null, d.motivo, d.status_anterior, d.devolvido_por, d.pontos_antes, d.itens_antes
       from public.receipts r join private.receipt_returns d on d.receipt_id = r.id where r.id = pg_temp.c('c1') $$,
  $$ values ('devolvido'::text, true, 'itens'::text, 'em_analise'::text, pg_temp.u(20), 2,
             '[{"sku": "s14_um", "qtd": 2, "pontos_unit": 1}]'::jsonb) $$,
  'fica devolvido, sem reserva, com o motivo, quem devolveu e os itens e pontos de antes');
select results_eq(
  $$ select n.tipo, n.titulo, n.texto like '%C-' || pg_temp.c('c1') || '%' and n.texto like '%itens%'
       from public.notifications n where n.user_id = pg_temp.u(1) and n.tipo = 'cupom_devolvido' $$,
  $$ values ('cupom_devolvido'::text, 'Cupom devolvido para correção'::text, true) $$,
  'o participante recebe o aviso no sino, com o protocolo e o motivo');
select is((select count(*)::integer from public.audit_log l
            where l.acao = 'cupom_devolvido' and l.entidade_id = pg_temp.c('c1')::text and l.actor = pg_temp.u(20)
              and l.at = now()),
  1, 'a devolução vai para a auditoria');
select is(private.pontos_do_cupom('devolvido', null, 2), 0, 'cupom devolvido não soma pontos');
select throws_ok($$ select public.claim_receipt(pg_temp.uid('b'), pg_temp.sid('b'), pg_temp.c('c1'), 'teste da devolução S14') $$,
  'receipt_not_pending', 'devolvido fica fora da fila');
select results_eq(
  $$ select x ->> 'status', x -> 'devolucao' ->> 'motivo', (x -> 'devolucao' ->> 'texto') is not null,
            (x ->> 'pode_corrigir')::boolean
       from jsonb_array_elements(public.historico_cupons(pg_temp.uid('p1'), pg_temp.sid('p1'), null, null, 1,
                                                         pg_temp.c('c1')) -> 'itens') as x $$,
  $$ values ('devolvido'::text, 'itens'::text, true, true) $$,
  'no histórico: devolvido, com o motivo e "Corrigir cupom"');

-- ---------------------------------------------------------------------------------------------------------------------
-- 3. Corrigir (só o dono, só devolvido, até o fim do cadastro)
-- ---------------------------------------------------------------------------------------------------------------------
select throws_ok($$ select public.correct_receipt(pg_temp.uid('p2'), pg_temp.sid('p2'), pg_temp.c('c1'),
                                                  '[{"sku": "s14_cinco", "qtd": 1}]', null, gen_random_uuid()) $$,
  'P0002', 'receipt_not_found', 'cupom de outra pessoa é como inexistente');
select throws_ok($$ select public.correct_receipt(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.c('c2'),
                                                  '[{"sku": "s14_cinco", "qtd": 1}]', null, gen_random_uuid()) $$,
  'correction_not_allowed', 'cupom em análise (não devolvido) não se corrige');
select throws_ok($$ select public.correct_receipt(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.c('c1'),
                                                  '[{"sku": "s14_cinco", "qtd": 0}]', null, gen_random_uuid()) $$,
  'items_invalid', 'itens inválidos, como no envio');
select throws_ok($$ select public.correct_receipt(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.c('c1'),
                                                  '[{"sku": "s14_cinco", "qtd": 1}]', null, null) $$,
  '22023', 'idempotency_required', 'sem idem, não');

select set_config('t.idem', gen_random_uuid()::text, true);
select is(public.correct_receipt(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.c('c1'), '[{"sku": "s14_cinco", "qtd": 9}]',
                                 null, current_setting('t.idem')::uuid) ->> 'pontos',
  '45', 'o participante corrige os itens (sem foto nova): 45 pontos pelos itens novos');
select results_eq(
  $$ select r.status, r.pontos_declarados, r.created_at = now() - interval '3 days', r.claimed_by is null,
            r.rejection_reason_id is null
       from public.receipts r where r.id = pg_temp.c('c1') $$,
  $$ values ('em_analise'::text, 45, true, true, true) $$,
  'volta à fila com a data do envio original e os pontos novos');
select results_eq(
  $$ select i.sku, i.qtd, i.pontos_unit, i.qtd_aprovada from public.receipt_items i where i.receipt_id = pg_temp.c('c1') $$,
  $$ values ('s14_cinco'::text, 9, 5, null::integer) $$,
  'os itens são os da correção');
select results_eq(
  $$ select r.sinais, r.pagina_obrigatoria, 'pontos_altos' = any (r.pagina_motivos)
       from public.receipts r where r.id = pg_temp.c('c1') $$,
  $$ values (array['pontos_altos']::text[], true, true) $$,
  'os sinais dos itens são refeitos (pontos altos) e a página oficial passa a ser obrigatória');
select results_eq(
  $$ select d.corrigido_em is not null, d.foto_nova from private.receipt_returns d where d.receipt_id = pg_temp.c('c1') $$,
  $$ values (true, false) $$,
  'a correção fica registrada, sem foto nova');
select is(public.correct_receipt(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.c('c1'), '[{"sku": "s14_um", "qtd": 1}]',
                                 null, current_setting('t.idem')::uuid) ->> 'pontos',
  '45', 'o mesmo idem devolve a mesma correção (sem mudar nada)');
select throws_ok($$ select public.correct_receipt(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.c('c1'),
                                                  '[{"sku": "s14_um", "qtd": 1}]', null, gen_random_uuid()) $$,
  'correction_not_allowed', 'uma correção só: depois dela, o cupom está em análise');
select is((select count(*)::integer from public.notifications n where n.user_id = pg_temp.u(1) and n.tipo = 'cupom_corrigido'),
  1, 'o aviso da correção recebida sai uma vez');
select is((select count(*)::integer from public.audit_log l
            where l.acao = 'cupom_corrigido' and l.entidade_id = pg_temp.c('c1')::text and l.actor = pg_temp.u(1)
              and l.at = now()),
  1, 'a correção vai para a auditoria');

select pg_temp.abrir('b', 'c1');
select results_eq(
  $$ select x -> 'correcao' ->> 'motivo', (x -> 'correcao' ->> 'pontos_antes')::integer,
            x -> 'correcao' -> 'itens_antes' -> 0 ->> 'sku', (x -> 'correcao' ->> 'foto_nova')::boolean,
            jsonb_array_length(x -> 'fotos')
       from (select public.receipt_for_review(pg_temp.uid('b'), pg_temp.sid('b'), pg_temp.c('c1')) as x) t $$,
  $$ values ('itens'::text, 2, 's14_um'::text, false, 1) $$,
  'o auditor vê "corrigido pelo participante", com o motivo e os itens e pontos de antes');
select throws_ok($$ select public.return_receipt(pg_temp.uid('b'), pg_temp.sid('b'), pg_temp.c('c1'), 'foto') $$,
  'return_not_allowed', 'uma devolução por cupom');
select public.release_receipt(pg_temp.uid('b'), pg_temp.sid('b'), pg_temp.c('c1'), null);
select pg_temp.abrir('a', 'c2');
select ok(public.receipt_for_review(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c2')) ->> 'correcao' is null,
  'cupom sem devolução: sem "correcao"');
select public.release_receipt(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c2'), null);

-- Foto nova: substitui a anterior na tela do auditor; a anterior fica guardada no cupom.
select pg_temp.abrir('a', 'c3');
select is(public.return_receipt(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c3'), 'foto') ->> 'status', 'devolvido',
  'devolvido por foto ilegível');
select set_config('t.foto', pg_temp.foto_nova(1, (select f.sha256 from private.receipt_photos f
                                                    where f.receipt_id = pg_temp.c('c6')))::text, true);
select is(public.correct_receipt(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.c('c3'), '[{"sku": "s14_um", "qtd": 3}]',
                                 array[current_setting('t.foto')::uuid], gen_random_uuid()) ->> 'pontos',
  '3', 'corrige com foto nova');
select results_eq(
  $$ select count(*)::integer, count(*) filter (where f.ordem is null)::integer
       from private.receipt_photos f where f.receipt_id = pg_temp.c('c3') $$,
  $$ values (2, 1) $$,
  'a foto anterior fica no cupom, fora de uso');
select is(pg_temp.foto_id(pg_temp.c('c3')), current_setting('t.foto')::uuid, 'a foto em uso é a nova');
select ok((select 'foto_repetida' = any (r.sinais) from public.receipts r where r.id = pg_temp.c('c3')),
  'foto nova igual à de outra conta ganha o sinal "foto repetida"');
select pg_temp.abrir('b', 'c3');
select results_eq(
  $$ select (x -> 'correcao' ->> 'foto_nova')::boolean, jsonb_array_length(x -> 'fotos'), x -> 'fotos' -> 0 ->> 'foto_id'
       from (select public.receipt_for_review(pg_temp.uid('b'), pg_temp.sid('b'), pg_temp.c('c3')) as x) t $$,
  $$ values (true, 1, current_setting('t.foto')) $$,
  'o auditor vê só a foto nova, com a marca de foto nova');
select set_config('t.foto_antiga', (select u.id from private.uploads_emitidos u
                                      join private.receipt_photos f on f.id = u.photo_id
                                     where f.receipt_id = pg_temp.c('c3') and f.ordem is null)::text, true);
select throws_ok($$ select public.receipt_photo_view(pg_temp.uid('b'), pg_temp.sid('b'), pg_temp.c('c3'),
                                                     current_setting('t.foto_antiga')::uuid) $$,
  'P0002', 'photo_not_found', 'a foto substituída não abre nem conta como vista');
select public.release_receipt(pg_temp.uid('b'), pg_temp.sid('b'), pg_temp.c('c3'), null);

-- ---------------------------------------------------------------------------------------------------------------------
-- 4. Cupom já recusado: só a gestão devolve, com justificativa; aprovado não volta
-- ---------------------------------------------------------------------------------------------------------------------
select pg_temp.abrir('a', 'c4');
select is(public.review_receipt(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c4'), 'reprovar', pg_temp.recusa(), null,
                                'diverge') ->> 'status', 'reprovado', 'c4 recusado com a página "diverge" (recusa única)');
select pg_temp.abrir('a', 'c5');
select is(public.review_receipt(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c5'), 'aprovar', null, null, null) ->> 'status',
  'aprovado', 'c5 aprovado');
select throws_ok($$ select public.return_rejected_receipt(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c4'), 'itens',
                                                          'participante pediu pelo SAC') $$,
  '42501', 'forbidden', 'o auditor não devolve cupom recusado');
select throws_ok($$ select public.return_rejected_receipt(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c4'), 'itens', 'curta') $$,
  '22023', 'reason_required', 'sem justificativa de 10 a 200 caracteres, não');
select throws_ok($$ select public.return_rejected_receipt(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c5'), 'itens',
                                                          'participante pediu pelo SAC') $$,
  'return_not_allowed', 'cupom aprovado não volta (seria estorno)');
select throws_ok($$ select public.return_rejected_receipt(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c2'), 'itens',
                                                          'participante pediu pelo SAC') $$,
  'return_not_allowed', 'cupom em análise volta pela moderação, não por aqui');
select is(public.return_rejected_receipt(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c4'), 'outra_nota',
                                         'participante pediu pelo SAC') ->> 'status',
  'devolvido', 'a gestão devolve o cupom recusado');
select results_eq(
  $$ select r.status, r.rejection_reason_id is null, r.bloqueia_chave, d.status_anterior, d.justificativa, d.devolvido_por,
            r.reviewed_by is null and r.reviewed_at is null,
            r.pagina_resultado is null and r.pagina_por is null and r.pagina_em is null
       from public.receipts r join private.receipt_returns d on d.receipt_id = r.id where r.id = pg_temp.c('c4') $$,
  $$ values ('devolvido'::text, true, true, 'reprovado'::text, 'participante pediu pelo SAC'::text, pg_temp.u(22), true,
             true) $$,
  'sai a recusa inteira (motivo, quem, quando e a página); a chave continua presa; justificativa fora da auditoria');
select throws_ok($$ select public.return_rejected_receipt(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c4'), 'itens',
                                                          'participante pediu pelo SAC') $$,
  'return_not_allowed', 'devolvido não se devolve de novo');

-- Conta bloqueada: não devolve (o participante não teria como corrigir).
select pg_temp.abrir('a', 'c7');
select is(public.review_receipt(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c7'), 'reprovar', pg_temp.recusa(), null, null)
            ->> 'status', 'reprovado', 'c7 recusado');
select pg_temp.abrir('a', 'c8');
update public.profiles set status = 'bloqueado' where id = pg_temp.u(2);
select throws_ok($$ select public.return_rejected_receipt(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c7'), 'itens',
                                                          'participante pediu pelo SAC') $$,
  '42501', 'owner_restricted', 'cupom recusado de conta bloqueada não volta');
select throws_ok($$ select public.return_receipt(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c8'), 'itens') $$,
  '42501', 'owner_restricted', 'cupom em análise de conta bloqueada não volta');
select public.release_receipt(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c8'), null);

-- ---------------------------------------------------------------------------------------------------------------------
-- 5. Fim do cadastro: não devolve nem corrige
-- ---------------------------------------------------------------------------------------------------------------------
select pg_temp.fim_do_cadastro(now() - interval '1 minute');
select is(public.correct_receipt(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.c('c4'), '[{"sku": "s14_um", "qtd": 1}]',
                                 null, gen_random_uuid()) ->> 'motivo',
  'cadastro_encerrado', 'depois do fim do cadastro, não corrige (recusa devolvida)');
select is((select r.status from public.receipts r where r.id = pg_temp.c('c4')), 'devolvido', 'e o cupom fica como estava');
select is((public.historico_cupons(pg_temp.uid('p1'), pg_temp.sid('p1'), null, null, 1, pg_temp.c('c4')) -> 'itens' -> 0
            ->> 'pode_corrigir')::boolean, false, 'sem "Corrigir cupom" depois do prazo');
select pg_temp.abrir('a', 'c2');
select is(public.return_receipt(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c2'), 'itens') ->> 'motivo',
  'cadastro_encerrado', 'nem devolve depois do fim do cadastro');

select * from finish();
rollback;
