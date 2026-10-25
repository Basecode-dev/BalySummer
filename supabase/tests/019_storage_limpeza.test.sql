-- storage_limpeza (P-061, parte da B; S-03; skill upload-foto-cupom): a lista do que o job do serviço apaga do Storage
-- (originais processados, recusados ou vencidos em `cupons-upload` e fotos órfãs em `cupons`) e a marcação do que ele
-- conseguiu apagar. Foto de cupom enviado nunca entra (a retenção dela é outra regra).
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só os caminhos que este arquivo criou.
-- As linhas que devem entrar na lista são datadas de 10 anos atrás, para virem antes de qualquer dado do projeto
-- (a lista sai da mais antiga para a mais nova).
begin;
create extension if not exists pgtap with schema extensions;
select plan(23);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('79000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.up(n integer) returns uuid language sql immutable as $$
  select ('79000000-0000-4000-9000-0000000001' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.p(n integer) returns text language sql immutable as $$
  select pg_temp.u(1)::text || '/' || pg_temp.up(n)::text || '.jpg';
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('storage-limpeza:' || p, 'sha256'), 'hex');
$$;
select set_config('t.base', (now() - interval '3650 days')::text, true);
create function pg_temp.base(p_min integer) returns timestamptz language sql as $$
  select current_setting('t.base')::timestamptz + make_interval(mins => p_min);
$$;

insert into auth.users (id, email) values (pg_temp.u(1), 'storage-1@teste.local');
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, origem)
values (pg_temp.u(1), 'Sara Storage', pg_temp.h('cpf-1'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'teste');
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values ('p1', pg_temp.u(1), tests.sessao(pg_temp.u(1)));
insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados)
values (pg_temp.u(1), lpad('1', 44, '9'), '12345678000190', 'SP', '2610', '001', '000000001', 4);

-- Fotos finais registradas: F1 anexada ao cupom (cupom enviado), F2 órfã antiga, F8 órfã de 24 h 30 min (ainda dentro
-- da margem de 25 h), F10 órfã recente.
create function pg_temp.foto(n integer, p_em timestamptz, p_cupom boolean) returns bigint language sql as $$
  insert into private.receipt_photos (receipt_id, user_id, path, bytes, largura, altura, sha256, sha256_original, created_at)
  values (case when p_cupom then (select r.id from public.receipts r where r.user_id = pg_temp.u(1)) end, pg_temp.u(1),
          pg_temp.p(n), 1000, 800, 600, pg_temp.h('f-' || n), pg_temp.h('o-' || n), p_em)
  returning id;
$$;
create function pg_temp.upload(n integer, p_status text, p_motivo text, p_emitido timestamptz, p_foto bigint default null)
returns void language sql as $$
  insert into private.uploads_emitidos (id, user_id, path, status, motivo, photo_id, ip_hash, emitido_em, expira_em,
                                        processando_em, processado_em)
  values (pg_temp.up(n), pg_temp.u(1), pg_temp.p(n), p_status, p_motivo, p_foto, pg_temp.h('ip'), p_emitido,
          p_emitido + interval '5 minutes', case when p_status <> 'emitido' then p_emitido + interval '1 minute' end,
          case when p_status in ('processado', 'recusado') then p_emitido + interval '2 minutes' end);
$$;
-- Entram: U1 processado (foto no cupom: só o original), U2 processado (original e foto órfã), U3 recusado pelo
-- tratamento (só o original), U4 recusado por vencimento, U5 emitido e vencido, U6 com o processamento interrompido
-- (original e a foto final que pode ter sido gravada sem registro), U8 processado com foto ainda na margem (só o original).
select pg_temp.upload(1, 'processado', null, pg_temp.base(1), pg_temp.foto(1, pg_temp.base(1), true));
select pg_temp.upload(2, 'processado', null, pg_temp.base(2), pg_temp.foto(2, pg_temp.base(3), false));
select pg_temp.upload(3, 'recusado', 'photo_not_jpeg', pg_temp.base(4));
select pg_temp.upload(4, 'recusado', 'upload_expired', pg_temp.base(5));
select pg_temp.upload(5, 'emitido', null, pg_temp.base(6));
select pg_temp.upload(6, 'recusado', 'processamento_interrompido', pg_temp.base(7));
select pg_temp.upload(8, 'processado', null, pg_temp.base(8), pg_temp.foto(8, now() - interval '24 hours 30 minutes', false));
-- Não entram: U7 emitido há 1 h 30 (vencido, mas o token do Storage, de 2 h, ainda aceita o PUT), U9 em
-- processamento, U10 processado há 1 h (com foto recente), U11 emitido há 2 h 30 e U12 recusado por vencimento há
-- 2 h 50 (o token já venceu, mas a margem é de 3 h depois da emissão) e uma foto órfã antiga da Fase 1 com caminho
-- fora do formato {uuid}/{uuid}.jpg.
select pg_temp.upload(7, 'emitido', null, now() - interval '90 minutes');
select pg_temp.upload(9, 'processando', null, pg_temp.base(9));
select pg_temp.upload(10, 'processado', null, now() - interval '1 hour', pg_temp.foto(10, now() - interval '1 hour', false));
select pg_temp.upload(11, 'emitido', null, now() - interval '150 minutes');
select pg_temp.upload(12, 'recusado', 'upload_expired', now() - interval '170 minutes');
insert into private.receipt_photos (user_id, path, bytes, largura, altura, sha256, created_at)
values (pg_temp.u(1), pg_temp.u(1)::text || '/antiga.jpg', 1000, 800, 600, pg_temp.h('f-antiga'), pg_temp.base(0));

create function pg_temp.lista(p_limite integer default 1000) returns table (bucket text, path text, motivo text) language sql as $$
  select x ->> 'bucket', x ->> 'path', x ->> 'motivo'
    from jsonb_array_elements(public.storage_cleanup_candidates(p_limite)) with ordinality as a (x, n)
   where x ->> 'path' like pg_temp.u(1)::text || '/%'
   order by n;
$$;
create temp table esperados (bucket text, path text, motivo text) on commit drop;
insert into esperados values
  ('cupons-upload', pg_temp.p(1), 'original_processado'),
  ('cupons-upload', pg_temp.p(2), 'original_processado'),
  ('cupons',        pg_temp.p(2), 'foto_orfa'),
  ('cupons-upload', pg_temp.p(3), 'original_processado'),
  ('cupons-upload', pg_temp.p(4), 'original_vencido'),
  ('cupons-upload', pg_temp.p(5), 'original_vencido'),
  ('cupons-upload', pg_temp.p(6), 'original_processado'),
  ('cupons',        pg_temp.p(6), 'foto_orfa'),
  ('cupons-upload', pg_temp.p(8), 'original_processado');

-- =====================================================================================================================
-- Esquema e privilégios
-- =====================================================================================================================
select has_function('public', 'storage_cleanup_candidates', array['integer'], 'storage_cleanup_candidates(p_limite) existe');
select has_function('public', 'storage_cleanup_done', array['jsonb'], 'storage_cleanup_done(p_itens) existe');
select is_empty(
  $$ select p.proname from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.proname in ('storage_cleanup_candidates', 'storage_cleanup_done')
        and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE')
             or not has_function_privilege('service_role', p.oid, 'EXECUTE')
             or not p.prosecdef or not coalesce(p.proconfig, '{}') @> array['search_path=""']) $$,
  'limpeza do Storage: security definer, search_path vazio, só service_role executa (job, sem sessão)');
select has_index('private', 'uploads_emitidos', 'uploads_emitidos_original_pendente_idx', array['emitido_em'],
  'índice dos originais ainda não apagados (a lista não varre a tabela)');
select has_index('private', 'uploads_emitidos', 'uploads_emitidos_final_pendente_idx', array['emitido_em'],
  'índice das fotos finais de upload recusado ainda não apagadas');
select has_index('private', 'receipt_photos', 'receipt_photos_orfas_pendentes_idx', array['created_at'],
  'índice das fotos órfãs ainda não apagadas');

-- =====================================================================================================================
-- A lista
-- =====================================================================================================================
select set_eq($$ select * from pg_temp.lista() $$, $$ select * from esperados $$,
  'entram os originais processados, recusados e vencidos e as fotos órfãs; foto de cupom enviado, upload em uso e '
  'token ainda válido não entram');
select results_eq($$ select * from pg_temp.lista() limit 3 $$,
  $$ values ('cupons-upload', pg_temp.p(1), 'original_processado'), ('cupons-upload', pg_temp.p(2), 'original_processado'),
            ('cupons', pg_temp.p(2), 'foto_orfa') $$,
  'do mais antigo para o mais novo, misturando originais e fotos');
select is(jsonb_array_length(public.storage_cleanup_candidates(1)), 1, 'o limite vale: com 1, sai um item só');
select results_eq($$ select * from pg_temp.lista(1) $$, $$ values ('cupons-upload', pg_temp.p(1), 'original_processado') $$,
  'e esse item é o mais antigo');
select is(jsonb_array_length(public.storage_cleanup_candidates(5000)) <= 1000, true, 'o limite máximo é 1.000 por chamada');
select ok(not exists (select 1 from pg_temp.lista() where bucket = 'cupons' and path = pg_temp.p(1)),
  'a foto do cupom enviado nunca entra');

-- =====================================================================================================================
-- Marcar o que o job apagou
-- =====================================================================================================================
select throws_ok($$ select public.storage_cleanup_done('{}'::jsonb) $$, '22023', 'invalid_input', 'a entrada é uma lista');
select throws_ok($$ select public.storage_cleanup_done('[{"bucket": "outro", "path": "x"}]'::jsonb) $$, '22023', 'invalid_input',
  'bucket fora dos dois da limpeza');
select throws_ok($$ select public.storage_cleanup_done((select jsonb_agg(jsonb_build_object('bucket', 'cupons', 'path', 'x' || n))
                                                          from generate_series(1, 1001) as n)) $$,
  '22023', 'invalid_input', 'no máximo 1.000 itens por chamada');
select is(public.storage_cleanup_done('[]'::jsonb), '{"ok": true, "marcados": 0}'::jsonb, 'lista vazia não marca nada');

-- O job devolve o que apagou, mais itens que não estavam na lista (que não podem ser marcados).
select is(public.storage_cleanup_done(
  (select jsonb_agg(jsonb_build_object('bucket', e.bucket, 'path', e.path)) from esperados e)
  || jsonb_build_array(jsonb_build_object('bucket', 'cupons-upload', 'path', pg_temp.p(7)),
                       jsonb_build_object('bucket', 'cupons-upload', 'path', pg_temp.p(9)),
                       jsonb_build_object('bucket', 'cupons', 'path', pg_temp.p(1)),
                       jsonb_build_object('bucket', 'cupons', 'path', pg_temp.p(8)),
                       jsonb_build_object('bucket', 'cupons-upload', 'path', pg_temp.p(11)),
                       jsonb_build_object('bucket', 'cupons-upload', 'path', pg_temp.p(12)),
                       jsonb_build_object('bucket', 'cupons', 'path', pg_temp.u(1)::text || '/antiga.jpg'),
                       jsonb_build_object('bucket', 'cupons', 'path', pg_temp.u(1)::text || '/nao-existe.jpg'))),
  '{"ok": true, "marcados": 9}'::jsonb, 'marca só os 9 itens da lista; os outros são ignorados');
select is_empty($$ select * from pg_temp.lista() $$, 'o que foi marcado não volta na próxima lista');
select results_eq(
  $$ select u.id, u.status, u.motivo, u.original_apagado_em is not null, u.final_apagado_em is not null
       from private.uploads_emitidos u where u.user_id = pg_temp.u(1) order by u.id $$,
  $$ values (pg_temp.up(1), 'processado', null::text, true, false), (pg_temp.up(2), 'processado', null, true, false),
            (pg_temp.up(3), 'recusado', 'photo_not_jpeg', true, false), (pg_temp.up(4), 'recusado', 'upload_expired', true, false),
            (pg_temp.up(5), 'recusado', 'upload_expired', true, false), (pg_temp.up(6), 'recusado', 'processamento_interrompido', true, true),
            (pg_temp.up(7), 'emitido', null, false, false), (pg_temp.up(8), 'processado', null, true, false),
            (pg_temp.up(9), 'processando', null, false, false), (pg_temp.up(10), 'processado', null, false, false),
            (pg_temp.up(11), 'emitido', null, false, false), (pg_temp.up(12), 'recusado', 'upload_expired', false, false) $$,
  'originais marcados; o upload vencido que ainda estava emitido fica recusado (não volta a ser processado)');
select results_eq(
  $$ select f.path, f.apagada_em is not null from private.receipt_photos f where f.user_id = pg_temp.u(1) order by f.path $$,
  $$ values (pg_temp.p(1), false), (pg_temp.p(2), true), (pg_temp.p(8), false), (pg_temp.p(10), false),
            (pg_temp.u(1)::text || '/antiga.jpg', false) $$,
  'só a foto órfã da lista fica marcada; a do cupom enviado, a que está na margem e a fora do formato, não');
select is(public.storage_cleanup_done((select jsonb_agg(jsonb_build_object('bucket', e.bucket, 'path', e.path)) from esperados e)),
  '{"ok": true, "marcados": 0}'::jsonb, 'marcar de novo é idempotente');
select throws_ok(format($$ update private.receipt_photos set receipt_id = (select id from public.receipts where user_id = %L)
                            where path = %L $$, pg_temp.u(1), pg_temp.p(2)),
  '23514', null, 'foto apagada do Storage nunca é anexada a um cupom (CHECK)');
select throws_ok(format($$ select public.claim_upload((select uid from s where nome = 'p1'), (select sid from s where nome = 'p1'), %L) $$, pg_temp.up(5)),
  'P0001', 'upload_already_processed', 'o upload vencido com o original apagado não é mais processado');

select * from finish();
rollback;
