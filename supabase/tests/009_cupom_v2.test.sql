-- cupom_v2 (S-03 e S-04; DECISOES-DIA-0 §4, §4.4 e §4.5): foto em passos (uploads emitidos, buckets), sinais e score,
-- página obrigatória, amostra, reenvio pelo protocolo, idempotência, consulta_uf e as sobras da SEFAZ (P-046).
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(102);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.mod11(p_texto text) returns integer language plpgsql immutable as $$
declare
  v_soma integer := 0;
  v_peso integer := 2;
begin
  for i in reverse char_length(p_texto)..1 loop
    v_soma := v_soma + (ascii(substr(p_texto, i, 1)) - 48) * v_peso;
    v_peso := case when v_peso = 9 then 2 else v_peso + 1 end;
  end loop;
  return case when v_soma % 11 < 2 then 0 else 11 - v_soma % 11 end;
end $$;
create function pg_temp.cnpj(p_base text) returns text language sql immutable as $$
  select p_base || pg_temp.mod11(p_base)::text || pg_temp.mod11(p_base || pg_temp.mod11(p_base)::text)::text;
$$;
-- Chave do mês corrente de SP, com o CNPJ da base dada (12 caracteres) e o número dado.
create function pg_temp.chave(p_base text, p_numero integer) returns text language sql as $$
  select x.b || pg_temp.mod11(x.b)::text
    from (select '35' || to_char(now() at time zone 'America/Sao_Paulo', 'YYMM') || pg_temp.cnpj(p_base) || '65001'
                 || lpad(p_numero::text, 9, '0') || '112345678' as b) x;
$$;

update public.settings
   set valor = to_jsonb(to_char(date_trunc('month', now() at time zone 'America/Sao_Paulo'), 'YYYY-MM-DD'))
 where chave = 'compras_inicio';
update public.settings set valor = '"2099-12-31"' where chave = 'compras_fim';
update public.settings set valor = 'null' where chave = 'max_pontos_cupom';
update public.settings set valor = '0' where chave = 'amostra_pagina_chance';
-- O limite diário vale 100 desde 04/11 (só contra abuso); este arquivo prova a trava com 5, contando o reenvio.
update public.settings set valor = '5' where chave = 'max_cupons_dia';
update public.products set pontos = 1, ativo = true where sku = 'trad';
update public.products set pontos = 3, ativo = true where sku = 'trad2';
update public.products set pontos = 2, ativo = true where sku = 'limao';
update public.products set pontos = 6, ativo = true where sku = 'fardo';
select set_config('t.ip', encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex'), true);

create temp table sessoes (uid uuid primary key, sid uuid not null) on commit drop;
create function pg_temp.participante(p_uid uuid, p_status text default 'ativo', p_idade interval default interval '30 days')
returns void language plpgsql as $$
begin
  insert into auth.users (id, email) values (p_uid, p_uid::text || '@teste.local') on conflict (id) do nothing;
  insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem, created_at)
  values (p_uid, 'Pessoa Teste', encode(extensions.digest(p_uid::text, 'sha256'), 'hex'), 'v1:aXY=:Y2lmcmE=:dGFn',
          '1990-01-15', p_status, 'teste', now() - p_idade);
  insert into pg_temp.sessoes values (p_uid, tests.sessao(p_uid));
end $$;
create function pg_temp.sid(p_uid uuid) returns uuid language sql as $$ select s.sid from pg_temp.sessoes s where s.uid = p_uid $$;
create function pg_temp.aparelho(p_uid uuid) returns text language sql immutable as $$
  select encode(extensions.digest(p_uid::text || ':aparelho', 'sha256'), 'hex');
$$;
-- Foto pelo caminho do servidor (emitir → reservar → registrar); devolve o foto_id (uuid do upload).
create function pg_temp.foto(p_uid uuid, p_sha text default null, p_aparelho text default null) returns uuid
language plpgsql as $$
declare
  v_r  jsonb;
  v_id uuid;
begin
  v_r := public.issue_upload(p_uid, pg_temp.sid(p_uid), current_setting('t.ip'), coalesce(p_aparelho, pg_temp.aparelho(p_uid)));
  v_id := (v_r ->> 'id')::uuid;
  if v_id is null then
    raise exception 'upload recusado na montagem: %', v_r;
  end if;
  perform public.claim_upload(p_uid, pg_temp.sid(p_uid), v_id);
  perform public.register_receipt_photo(p_uid, pg_temp.sid(p_uid), v_id, 400000, 1500, 2000,
                                        encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex'),
                                        coalesce(p_sha, encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex')));
  return v_id;
end $$;
create function pg_temp.enviar(p_uid uuid, p_chave text, p_itens jsonb default '[{"sku":"trad","qtd":1}]',
                               p_fotos uuid[] default null, p_idem uuid default null) returns jsonb language sql as $$
  select public.submit_receipt(p_uid, pg_temp.sid(p_uid), p_chave, p_itens, coalesce(p_fotos, array[pg_temp.foto(p_uid)]),
                               coalesce(p_idem, gen_random_uuid()));
$$;
create function pg_temp.cupom(p_id text) returns public.receipts language sql as $$
  select r.* from public.receipts r where r.id = p_id::bigint;
$$;

-- P1 e P2 participantes; P3 conta nova; P4 sinalizada; P5 para o limite por conta; Q1 a Q4 para o limite por IP;
-- G1 a G10 para os sinais (um cada); M combinado; R1 e R2 para o reenvio; S equipe (sem perfil).
select pg_temp.participante('f1000000-0000-4000-8000-000000000001');
select pg_temp.participante('f1000000-0000-4000-8000-000000000002');
select pg_temp.participante('f1000000-0000-4000-8000-000000000003', 'ativo', interval '0');
select pg_temp.participante('f1000000-0000-4000-8000-000000000004', 'sinalizado');
select pg_temp.participante('f1000000-0000-4000-8000-000000000005');
select pg_temp.participante(('f1000000-0000-4000-8000-0000000000' || (10 + n)::text)::uuid) from generate_series(1, 4) as n;
select pg_temp.participante(('f1000000-0000-4000-8000-0000000000' || (20 + n)::text)::uuid) from generate_series(1, 10) as n;
select pg_temp.participante('f1000000-0000-4000-8000-000000000041', 'ativo', interval '0');
select pg_temp.participante('f1000000-0000-4000-8000-000000000031');
select pg_temp.participante('f1000000-0000-4000-8000-000000000032');
insert into auth.users (id, email) values ('f1000000-0000-4000-8000-000000000051', 'cupom-v2-equipe@teste.local');
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em) values
  ('f1000000-0000-4000-8000-000000000051', 'auditor', 'Auditor Teste', 'teste', now());
insert into pg_temp.sessoes values ('f1000000-0000-4000-8000-000000000051',
                                    tests.sessao('f1000000-0000-4000-8000-000000000051', 'aal2', interval '0', true));

-- =====================================================================================================================
-- issue_upload (S03-P4)
-- =====================================================================================================================
select set_config('t.r1', public.issue_upload('f1000000-0000-4000-8000-000000000001', pg_temp.sid('f1000000-0000-4000-8000-000000000001'),
                                              current_setting('t.ip'), repeat('a', 64))::text, true);
select is((select array_agg(k order by k) from jsonb_object_keys(current_setting('t.r1')::jsonb) as k),
  array['expira_em', 'id', 'ok', 'path'], 'URL de upload: id, caminho e validade (o serviço assina a URL do bucket cupons-upload)');
select is(current_setting('t.r1')::jsonb ->> 'path',
  'f1000000-0000-4000-8000-000000000001/' || (current_setting('t.r1')::jsonb ->> 'id') || '.jpg',
  'o caminho {uid}/{uuid}.jpg nasce no banco');
select is((current_setting('t.r1')::jsonb ->> 'expira_em')::timestamptz, now() + interval '5 minutes',
  'validade de 5 minutos por expira_em (o token do Storage vale 2 h)');
select results_eq(
  format($$ select status, ip_hash, device_hash, motivo, photo_id from private.uploads_emitidos where id = %L $$,
         current_setting('t.r1')::jsonb ->> 'id'),
  format($$ values ('emitido', %L, repeat('a', 64), null::text, null::bigint) $$, current_setting('t.ip')),
  'o upload fica emitido, com o HMAC do IP e o aparelho dados pelo servidor');

select is(
  (select count(*) from generate_series(1, 20) as n
    where (public.issue_upload('f1000000-0000-4000-8000-000000000005', pg_temp.sid('f1000000-0000-4000-8000-000000000005'),
                               current_setting('t.ip'), null) ->> 'ok')::boolean),
  20::bigint, 'as 20 primeiras URLs da hora são emitidas para o participante');
select is(
  public.issue_upload('f1000000-0000-4000-8000-000000000005', pg_temp.sid('f1000000-0000-4000-8000-000000000005'),
                      current_setting('t.ip'), null) - 'aguarde_s',
  '{"ok": false, "motivo": "rate_limited"}'::jsonb, 'a 21ª URL na hora é recusada (devolvida, com aguarde_s)');

select set_config('t.ip_z', encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex'), true);
select is_empty(
  $$ select 1 from generate_series(1, 5) as n
      where (public.issue_upload('f1000000-0000-4000-8000-000000000005', pg_temp.sid('f1000000-0000-4000-8000-000000000005'),
                                 current_setting('t.ip_z'), null) ->> 'ok')::boolean
     union all
     select 1 from private.rate_limits r where r.chave = 'upload_ip:' || current_setting('t.ip_z') $$,
  'a conta que passou do limite não gasta a cota do IP (quem divide o IP continua recebendo URL)');

select set_config('t.ip_q', encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex'), true);
select is(
  -- `+ 0 * n`: a condição depende das duas séries, senão o planejador a avalia uma vez por conta (3, não 60).
  (select count(*) from generate_series(1, 3) as c cross join generate_series(1, 20) as n
    where (public.issue_upload(('f1000000-0000-4000-8000-0000000000' || (10 + c + 0 * n)::text)::uuid,
                               pg_temp.sid(('f1000000-0000-4000-8000-0000000000' || (10 + c + 0 * n)::text)::uuid),
                               current_setting('t.ip_q'), null) ->> 'ok')::boolean),
  60::bigint, '60 URLs do mesmo IP na hora, em 3 contas, são emitidas');
select is(
  public.issue_upload('f1000000-0000-4000-8000-000000000014', pg_temp.sid('f1000000-0000-4000-8000-000000000014'),
                      current_setting('t.ip_q'), null) ->> 'motivo',
  'rate_limited', 'a 61ª URL do mesmo IP é recusada, mesmo numa conta nova');
select is(
  public.issue_upload('f1000000-0000-4000-8000-000000000014', pg_temp.sid('f1000000-0000-4000-8000-000000000014'),
                      current_setting('t.ip'), null) ->> 'ok',
  'true', 'a mesma conta, de outro IP, recebe a URL (o limite é por IP)');

select throws_ok(
  $$ select public.issue_upload('f1000000-0000-4000-8000-000000000001', pg_temp.sid('f1000000-0000-4000-8000-000000000002'),
                                current_setting('t.ip'), null) $$,
  '28000', 'not_authenticated', 'sessão de outra pessoa é recusada');
select set_config('t.s_fim', tests.sessao('f1000000-0000-4000-8000-000000000001')::text, true);
delete from auth.sessions where id = current_setting('t.s_fim')::uuid;
select throws_ok(
  $$ select public.issue_upload('f1000000-0000-4000-8000-000000000001', current_setting('t.s_fim')::uuid, current_setting('t.ip'), null) $$,
  '28000', 'not_authenticated', 'sessão encerrada é recusada');
select throws_ok(
  $$ select public.issue_upload('f1000000-0000-4000-8000-000000000051', pg_temp.sid('f1000000-0000-4000-8000-000000000051'),
                                current_setting('t.ip'), null) $$,
  '42501', 'profile_not_found', 'conta da equipe (sem perfil) não recebe URL de foto de cupom');
select throws_ok(
  $$ select public.issue_upload('f1000000-0000-4000-8000-000000000001', pg_temp.sid('f1000000-0000-4000-8000-000000000001'),
                                '1.2.3.4', null) $$,
  '22023', 'invalid_input', 'IP em claro (não HMAC) é recusado');
update public.settings set valor = 'true' where chave = 'modo_instabilidade';
select throws_ok(
  $$ select public.issue_upload('f1000000-0000-4000-8000-000000000001', pg_temp.sid('f1000000-0000-4000-8000-000000000001'),
                                current_setting('t.ip'), null) $$,
  'P0001', 'service_paused', 'com o modo instabilidade ligado, nenhuma URL é emitida');
update public.settings set valor = 'false' where chave = 'modo_instabilidade';

-- =====================================================================================================================
-- claim_upload, register_receipt_photo e reject_upload (S03-P4, S03-P5)
-- =====================================================================================================================
create function pg_temp.emitir(p_uid uuid) returns text language sql as $$
  select public.issue_upload(p_uid, pg_temp.sid(p_uid), current_setting('t.ip'), pg_temp.aparelho(p_uid)) ->> 'id';
$$;
select set_config('t.u2', pg_temp.emitir('f1000000-0000-4000-8000-000000000001'), true);
select set_config('t.u3', pg_temp.emitir('f1000000-0000-4000-8000-000000000001'), true);
select set_config('t.u4', pg_temp.emitir('f1000000-0000-4000-8000-000000000001'), true);
select set_config('t.u5', pg_temp.emitir('f1000000-0000-4000-8000-000000000001'), true);
create function pg_temp.reservar(p_uid uuid, p_upload text) returns jsonb language sql as $$
  select public.claim_upload(p_uid, pg_temp.sid(p_uid), p_upload::uuid);
$$;
create function pg_temp.registrar(p_uid uuid, p_upload text, p_largura integer default 1500, p_bytes integer default 400000)
returns jsonb language sql as $$
  select public.register_receipt_photo(p_uid, pg_temp.sid(p_uid), p_upload::uuid, p_bytes, p_largura, 2000, repeat('c', 64), repeat('b', 64));
$$;

select is(pg_temp.reservar('f1000000-0000-4000-8000-000000000001', current_setting('t.r1')::jsonb ->> 'id'),
  jsonb_build_object('ok', true, 'path', current_setting('t.r1')::jsonb ->> 'path'),
  'reservar o processamento devolve o caminho só ao servidor');
select throws_ok(
  $$ select pg_temp.reservar('f1000000-0000-4000-8000-000000000001', current_setting('t.r1')::jsonb ->> 'id') $$,
  'P0001', 'upload_already_processed', 'reservar duas vezes: a segunda é recusada');
update private.uploads_emitidos set expira_em = now() - interval '1 second' where id = current_setting('t.u2')::uuid;
select throws_ok($$ select pg_temp.reservar('f1000000-0000-4000-8000-000000000001', current_setting('t.u2')) $$,
  'P0001', 'upload_expired', 'depois de expira_em, a reserva é recusada');
select throws_ok($$ select pg_temp.reservar('f1000000-0000-4000-8000-000000000002', current_setting('t.u3')) $$,
  'P0002', 'upload_not_found', 'upload de outra pessoa responde como inexistente');
select throws_ok($$ select pg_temp.reservar('f1000000-0000-4000-8000-000000000001', gen_random_uuid()::text) $$,
  'P0002', 'upload_not_found', 'upload inexistente é recusado');

select throws_ok($$ select pg_temp.registrar('f1000000-0000-4000-8000-000000000001', current_setting('t.u4')) $$,
  'P0001', 'upload_not_claimed', 'registrar foto sem reservar o processamento é recusado');
select is(pg_temp.registrar('f1000000-0000-4000-8000-000000000001', current_setting('t.r1')::jsonb ->> 'id'),
  '{"ok": true}'::jsonb, 'o servidor registra a foto tratada');
select results_eq(
  format($$ select f.path, f.device_hash, f.ip_hash, f.sha256, f.sha256_original, u.status, f.receipt_id
              from private.uploads_emitidos u join private.receipt_photos f on f.id = u.photo_id where u.id = %L $$,
         current_setting('t.r1')::jsonb ->> 'id'),
  format($$ values (%L, repeat('a', 64), %L, repeat('c', 64), repeat('b', 64), 'processado', null::bigint) $$,
         current_setting('t.r1')::jsonb ->> 'path', current_setting('t.ip')),
  'caminho, aparelho e IP vêm do upload emitido; os dois SHA-256 ficam gravados; o upload fica processado');
select throws_ok($$ select pg_temp.registrar('f1000000-0000-4000-8000-000000000001', current_setting('t.r1')::jsonb ->> 'id') $$,
  'P0001', 'upload_already_processed', 'registrar duas vezes é recusado');
select pg_temp.reservar('f1000000-0000-4000-8000-000000000001', current_setting('t.u5'));
select throws_ok($$ select pg_temp.registrar('f1000000-0000-4000-8000-000000000001', current_setting('t.u5'), 2049) $$,
  '22023', 'invalid_input', 'lado maior que 2.048 px é recusado pelo banco');
select throws_ok($$ select pg_temp.registrar('f1000000-0000-4000-8000-000000000001', current_setting('t.u5'), 1500, 3145729) $$,
  '22023', 'invalid_input', 'foto acima de 3 MB é recusada pelo banco');
select throws_ok($$ select pg_temp.registrar('f1000000-0000-4000-8000-000000000002', current_setting('t.u5')) $$,
  'P0002', 'upload_not_found', 'outra pessoa não registra foto no upload alheio');

select throws_ok(
  $$ select public.reject_upload('f1000000-0000-4000-8000-000000000001', pg_temp.sid('f1000000-0000-4000-8000-000000000001'),
                                 current_setting('t.u5')::uuid, 'qualquer') $$,
  '22023', 'invalid_input', 'motivo da recusa fora da lista fechada é recusado');
select is(
  public.reject_upload('f1000000-0000-4000-8000-000000000001', pg_temp.sid('f1000000-0000-4000-8000-000000000001'),
                       current_setting('t.u5')::uuid, 'photo_not_jpeg'),
  '{"ok": true}'::jsonb, 'o tratamento recusa a foto com o motivo');
select results_eq(
  format($$ select status, motivo from private.uploads_emitidos where id = %L $$, current_setting('t.u5')),
  $$ values ('recusado', 'photo_not_jpeg') $$, 'o upload fica recusado, com o motivo');
select throws_ok($$ select pg_temp.reservar('f1000000-0000-4000-8000-000000000001', current_setting('t.u5')) $$,
  'P0001', 'upload_already_processed', 'upload recusado não volta a ser processado');
select throws_ok(
  $$ select public.reject_upload('f1000000-0000-4000-8000-000000000001', pg_temp.sid('f1000000-0000-4000-8000-000000000001'),
                                 current_setting('t.u4')::uuid, 'photo_too_big') $$,
  'P0001', 'upload_not_claimed', 'recusar sem reservar o processamento é recusado');

-- Participante pela API: nenhuma destas funções.
select set_config('request.jwt.claims', format('{"sub":"f1000000-0000-4000-8000-000000000001","role":"authenticated","session_id":"%s"}',
                                               pg_temp.sid('f1000000-0000-4000-8000-000000000001')), true);
select set_config('t.s_p1', pg_temp.sid('f1000000-0000-4000-8000-000000000001')::text, true);
set local role authenticated;
select throws_ok($$ select public.issue_upload('f1000000-0000-4000-8000-000000000001', current_setting('t.s_p1')::uuid, repeat('e', 64), null) $$,
  '42501', null, 'participante não emite URL de upload direto pela API');
select throws_ok($$ select public.resubmit_receipt('f1000000-0000-4000-8000-000000000001', current_setting('t.s_p1')::uuid, 1, '{}', gen_random_uuid()) $$,
  '42501', null, 'participante não chama o reenvio direto pela API');
reset role;

-- =====================================================================================================================
-- Tabelas e buckets (S03-P6)
-- =====================================================================================================================
select has_table('private', 'uploads_emitidos', 'uploads emitidos ficam no schema private (fora da API)');
select has_table('private', 'consulta_uf', 'consulta_uf fica no schema private (fora da API)');
select throws_ok($$ insert into private.consulta_uf (uf, url, fonte) values ('SP', 'http://exemplo.test/nfce', 'fonte') $$,
  '23514', null, 'consulta_uf só aceita endereço https');
select throws_ok($$ insert into private.consulta_uf (uf, url, fonte) values ('XX', 'https://exemplo.test/nfce', 'fonte') $$,
  '23514', null, 'consulta_uf só aceita as 27 UFs');
select is_empty(
  $$ select p.proname from pg_proc p
      where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
        and p.prosrc ~* '(insert\s+into|update|delete\s+from)\s+private\.consulta_uf' $$,
  'nenhuma função escreve em consulta_uf (só migração)');
select results_eq(
  $$ select id::text, public, file_size_limit, allowed_mime_types from storage.buckets where id in ('cupons', 'cupons-upload') order by id $$,
  $$ values ('cupons', false, 3145728::bigint, array['image/jpeg']), ('cupons-upload', false, 3145728::bigint, array['image/jpeg']) $$,
  'buckets das fotos: privados, 3 MB e só JPEG');
select is_empty(
  $$ select p.policyname from pg_policies p
      where p.schemaname = 'storage' and p.tablename = 'objects'
        and p.roles && array['anon', 'authenticated', 'public']::name[] $$,
  'nenhuma política em storage.objects para anon/authenticated: só o servidor mexe nas fotos');

-- =====================================================================================================================
-- Sinais e score (S04-P1): cada sinal sozinho grava o código e o peso de settings
-- =====================================================================================================================
create function pg_temp.g(n integer) returns uuid language sql immutable as $$
  select ('f1000000-0000-4000-8000-0000000000' || (20 + n)::text)::uuid;
$$;
-- G1: nenhum sinal.
select set_config('t.c_g1', pg_temp.enviar(pg_temp.g(1), pg_temp.chave('01SINAL00000', 900000001)) ->> 'id', true);
select results_eq(
  $$ select signals, sinais, risk_score::integer, pagina_obrigatoria, pagina_motivos from pg_temp.cupom(current_setting('t.c_g1')) $$,
  $$ values ('[]'::jsonb, '{}'::text[], 0, false, '{}'::text[]) $$,
  'cupom comum: sem sinais, score 0 e sem página obrigatória (amostra desligada)');
-- G2: muitos_itens (20 unidades, 20 pontos).
select set_config('t.c_g2', pg_temp.enviar(pg_temp.g(2), pg_temp.chave('02SINAL00000', 900000002), '[{"sku":"trad","qtd":20}]') ->> 'id', true);
select results_eq(
  $$ select signals, sinais, risk_score::integer, pagina_motivos from pg_temp.cupom(current_setting('t.c_g2')) $$,
  $$ values ('[{"codigo": "muitos_itens", "peso": 20, "params": {"unidades": 20}}]'::jsonb, '{muitos_itens}'::text[], 20, '{}'::text[]) $$,
  'muitos_itens: 20 unidades, peso 20');
-- G3: pontos_altos (7 fardos = 42 pontos).
select set_config('t.c_g3', pg_temp.enviar(pg_temp.g(3), pg_temp.chave('03SINAL00000', 900000003), '[{"sku":"fardo","qtd":7}]') ->> 'id', true);
select results_eq(
  $$ select signals, risk_score::integer, pagina_obrigatoria, pagina_motivos, pontos_declarados from pg_temp.cupom(current_setting('t.c_g3')) $$,
  $$ values ('[{"codigo": "pontos_altos", "peso": 20, "params": {"pontos": 42}}]'::jsonb, 20, true, '{pontos_altos}'::text[], 42) $$,
  'pontos_altos: 42 pontos, peso 20 e página obrigatória pelos pontos');
-- G4: foto_repetida (a mesma foto já registrada por outra conta).
select set_config('t.sha_x', encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex'), true);
select pg_temp.foto('f1000000-0000-4000-8000-000000000002', current_setting('t.sha_x'));
select set_config('t.c_g4', pg_temp.enviar(pg_temp.g(4), pg_temp.chave('04SINAL00000', 900000004), '[{"sku":"trad","qtd":1}]',
                                           array[pg_temp.foto(pg_temp.g(4), current_setting('t.sha_x'))]) ->> 'id', true);
select results_eq(
  $$ select signals, risk_score::integer, pagina_motivos from pg_temp.cupom(current_setting('t.c_g4')) $$,
  $$ values ('[{"codigo": "foto_repetida", "peso": 40, "params": {"fotos": 1}}]'::jsonb, 40, '{risco_alto}'::text[]) $$,
  'foto_repetida: SHA-256 do original já visto em outra conta, peso 40 e risco alto');
-- G5: chave_ja_tentada (outra conta tentou a chave antes).
insert into private.key_attempts (access_key, user_id, resultado)
values (pg_temp.chave('05SINAL00000', 900000005), 'f1000000-0000-4000-8000-000000000002', 'fora_do_periodo');
select set_config('t.c_g5', pg_temp.enviar(pg_temp.g(5), pg_temp.chave('05SINAL00000', 900000005)) ->> 'id', true);
select results_eq(
  $$ select signals, risk_score::integer from pg_temp.cupom(current_setting('t.c_g5')) $$,
  $$ values ('[{"codigo": "chave_ja_tentada", "peso": 30, "params": {"contas": 1}}]'::jsonb, 30) $$,
  'chave_ja_tentada: tentativa anterior de outra conta, peso 30');
-- P3: conta_nova.
select set_config('t.c_p3', pg_temp.enviar('f1000000-0000-4000-8000-000000000003', pg_temp.chave('06SINAL00000', 900000006)) ->> 'id', true);
select results_eq(
  $$ select signals, risk_score::integer from pg_temp.cupom(current_setting('t.c_p3')) $$,
  $$ values ('[{"codigo": "conta_nova", "peso": 10, "params": {}}]'::jsonb, 10) $$,
  'conta_nova: conta com menos de 3 dias, peso 10');
-- G6: mesma_loja_repetida (3 cupons do mesmo CNPJ no dia).
select set_config('t.c_g6_' || n, pg_temp.enviar(pg_temp.g(6), pg_temp.chave('07SINAL00000', 900000010 + n)) ->> 'id', true)
  from generate_series(1, 3) as n;
select results_eq(
  $$ select signals, risk_score::integer from public.receipts
      where id in (current_setting('t.c_g6_2')::bigint, current_setting('t.c_g6_3')::bigint) order by id $$,
  $$ values ('[]'::jsonb, 0), ('[{"codigo": "mesma_loja_repetida", "peso": 15, "params": {"cupons": 3}}]'::jsonb, 15) $$,
  'mesma_loja_repetida: só no 3º cupom do mesmo CNPJ no dia, peso 15');
-- G7: aparelho_compartilhado (o aparelho já apareceu em outra conta).
select set_config('t.d7', encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex'), true);
insert into private.devices (device_hash, user_id) values (current_setting('t.d7'), 'f1000000-0000-4000-8000-000000000002');
select set_config('t.c_g7', pg_temp.enviar(pg_temp.g(7), pg_temp.chave('08SINAL00000', 900000008), '[{"sku":"trad","qtd":1}]',
                                           array[pg_temp.foto(pg_temp.g(7), null, current_setting('t.d7'))]) ->> 'id', true);
select results_eq(
  $$ select signals, risk_score::integer, device_hash from pg_temp.cupom(current_setting('t.c_g7')) $$,
  $$ values ('[{"codigo": "aparelho_compartilhado", "peso": 20, "params": {"contas": 1}}]'::jsonb, 20, current_setting('t.d7')) $$,
  'aparelho_compartilhado: o aparelho do envio aparece em outra conta, peso 20');
-- P4: conta sinalizada (S04-P5).
select set_config('t.resp_p4', pg_temp.enviar('f1000000-0000-4000-8000-000000000004', pg_temp.chave('09SINAL00000', 900000009))::text, true);
select results_eq(
  $$ select signals, risk_score::integer, pagina_obrigatoria, pagina_motivos
       from pg_temp.cupom(current_setting('t.resp_p4')::jsonb ->> 'id') $$,
  $$ values ('[{"codigo": "conta_sinalizada", "peso": 40, "params": {}}]'::jsonb, 40, true, '{risco_alto}'::text[]) $$,
  'conta sinalizada: envio aceito, sinal interno com peso igual ao corte, risco alto e página obrigatória');
select is((select array_agg(k order by k) from jsonb_object_keys(current_setting('t.resp_p4')::jsonb) as k),
  array['id', 'ok', 'pontos', 'prazo_ate'],
  'a resposta do envio não traz score, sinais, sinalização nem página obrigatória');
select is((select status from pg_temp.cupom(current_setting('t.resp_p4')::jsonb ->> 'id')), 'em_analise',
  'o cupom da conta sinalizada fica em análise, como os outros');
-- M: vários sinais juntos; score = min(100, soma).
insert into private.key_attempts (access_key, user_id, resultado)
values (pg_temp.chave('10SINAL00000', 900000020), 'f1000000-0000-4000-8000-000000000002', 'invalida');
select set_config('t.c_m', pg_temp.enviar('f1000000-0000-4000-8000-000000000041', pg_temp.chave('10SINAL00000', 900000020), '[{"sku":"trad","qtd":20}]',
                                          array[pg_temp.foto('f1000000-0000-4000-8000-000000000041', current_setting('t.sha_x'), current_setting('t.d7'))]) ->> 'id', true);
select results_eq(
  $$ select (select array_agg(x order by x) from unnest(sinais) as x), risk_score::integer from pg_temp.cupom(current_setting('t.c_m')) $$,
  $$ values (array['aparelho_compartilhado', 'chave_ja_tentada', 'conta_nova', 'foto_repetida', 'muitos_itens'], 100) $$,
  'cinco sinais somam 120: o score para em 100');
-- G8 (conta nova): o peso vem de settings.
update public.profiles set created_at = now() where id = pg_temp.g(8);
update public.settings set valor = jsonb_set(valor, '{conta_nova}', '7') where chave = 'sinais_pesos';
select set_config('t.c_g8', pg_temp.enviar(pg_temp.g(8), pg_temp.chave('11SINAL00000', 900000021)) ->> 'id', true);
select is((select signals from pg_temp.cupom(current_setting('t.c_g8'))),
  '[{"codigo": "conta_nova", "peso": 7, "params": {}}]'::jsonb, 'o peso gravado é o de settings no momento do envio');
update public.settings set valor = jsonb_set(valor, '{conta_nova}', '10') where chave = 'sinais_pesos';

-- =====================================================================================================================
-- Pesos e cortes conferidos pelo banco (S04-P2)
-- =====================================================================================================================
select throws_ok($$ update public.settings set valor = jsonb_set(valor, '{muitos_itens}', '-1') where chave = 'sinais_pesos' $$,
  '23514', null, 'peso negativo é recusado');
select throws_ok($$ update public.settings set valor = jsonb_set(valor, '{muitos_itens}', '20.5') where chave = 'sinais_pesos' $$,
  '23514', null, 'peso decimal é recusado');
select throws_ok($$ update public.settings set valor = jsonb_set(valor, '{muitos_itens}', '101') where chave = 'sinais_pesos' $$,
  '23514', null, 'peso acima de 100 é recusado');
select throws_ok($$ update public.settings set valor = jsonb_set(valor, '{muitos_itens}', '"20"') where chave = 'sinais_pesos' $$,
  '23514', null, 'peso que não é número é recusado');
select throws_ok($$ update public.settings set valor = jsonb_set(valor, '{muitos_itens}', '{"peso": 20}') where chave = 'sinais_pesos' $$,
  '23514', null, 'peso que é objeto é recusado pelo CHECK (sem erro de conversão)');
select throws_ok($$ update public.settings set valor = valor - 'conta_nova' where chave = 'sinais_pesos' $$,
  '23514', null, 'faltar o peso de um sinal é recusado');
select throws_ok($$ update public.settings set valor = valor || '{"sinal_novo": 5}' where chave = 'sinais_pesos' $$,
  '23514', null, 'peso de sinal desconhecido é recusado');
select throws_ok($$ update public.settings set valor = '0' where chave = 'risco_alto_corte' $$,
  '23514', null, 'corte de risco alto fora da faixa é recusado');
select throws_ok($$ update public.settings set valor = '40.5' where chave = 'risco_alto_corte' $$,
  '23514', null, 'corte de risco alto decimal é recusado');
select throws_ok($$ update public.settings set valor = '1.5' where chave = 'amostra_pagina_chance' $$,
  '23514', null, 'chance da amostra acima de 1 é recusada');

-- =====================================================================================================================
-- Página obrigatória e amostra (S04-P3, S04-P4)
-- =====================================================================================================================
-- G9: exatamente 40 pontos (13 × 3 + 1), 14 unidades.
select set_config('t.c_g9', pg_temp.enviar(pg_temp.g(9), pg_temp.chave('12SINAL00000', 900000022),
                                           '[{"sku":"trad2","qtd":13},{"sku":"trad","qtd":1}]') ->> 'id', true);
select results_eq(
  $$ select pontos_declarados, risk_score::integer, pagina_obrigatoria, pagina_motivos from pg_temp.cupom(current_setting('t.c_g9')) $$,
  $$ values (40, 20, true, '{pontos_altos}'::text[]) $$,
  '40 pontos: página obrigatória pelos pontos, mesmo com score abaixo do corte');
-- G10: amostra ligada em 100%.
update public.settings set valor = '1' where chave = 'amostra_pagina_chance';
select set_config('t.resp_g10', pg_temp.enviar(pg_temp.g(10), pg_temp.chave('13SINAL00000', 900000023))::text, true);
update public.settings set valor = '0' where chave = 'amostra_pagina_chance';
select results_eq(
  $$ select pontos_declarados, status, risk_score::integer, pagina_obrigatoria, pagina_motivos
       from pg_temp.cupom(current_setting('t.resp_g10')::jsonb ->> 'id') $$,
  $$ values (1, 'em_analise', 0, true, '{amostra}'::text[]) $$,
  'amostra: página obrigatória sem mudar pontos, status nem score');
select is((current_setting('t.resp_g10')::jsonb ->> 'prazo_ate')::timestamptz, now() + interval '48 hours',
  'amostra não muda o prazo prometido (48 h)');
select ok(
  (select count(*) filter (where private.sortear(0.05)) from generate_series(1, 10000)) between 350 and 650,
  'sortear(0,05) em 10.000 sorteios fica entre 3,5% e 6,5%');
select is(
  (select array[count(*) filter (where private.sortear(0)), count(*) filter (where private.sortear(1))] from generate_series(1, 1000)),
  array[0::bigint, 1000::bigint], 'chance 0 nunca sorteia; chance 1 sempre');
select results_eq(
  $$ select p.provolatile::text, p.prosrc ~ 'gen_random_uuid' and p.prosrc !~* 'random\s*\(' from pg_proc p
      where p.oid = 'private.sortear(numeric)'::regprocedure $$,
  $$ values ('v', true) $$,
  'o sorteio é volátil e usa gen_random_uuid (nunca random(), nem id ou pontos)');

-- =====================================================================================================================
-- Reenvio pelo protocolo (S04-P8, S04-P6)
-- =====================================================================================================================
select set_config('t.ip', encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex'), true);
select set_config('t.h0', encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex'), true);
select set_config('t.kr', pg_temp.chave('20REENVIO000', 900000030), true);
select set_config('t.c_r0', pg_temp.enviar('f1000000-0000-4000-8000-000000000031', current_setting('t.kr'), '[{"sku":"limao","qtd":3}]',
                                           array[pg_temp.foto('f1000000-0000-4000-8000-000000000031', current_setting('t.h0'))]) ->> 'id', true);
update public.receipts
   set status = 'reprovado', reviewed_at = now(), bloqueia_chave = false,
       rejection_reason_id = (select m.id from public.rejection_reasons m where m.permite_reenvio and m.texto like 'Foto ilegível%')
 where id = current_setting('t.c_r0')::bigint;
update public.products set pontos = 5 where sku = 'limao';
create function pg_temp.reenviar(p_uid uuid, p_id text, p_fotos uuid[], p_idem uuid default null) returns jsonb language sql as $$
  select public.resubmit_receipt(p_uid, pg_temp.sid(p_uid), p_id::bigint, p_fotos, coalesce(p_idem, gen_random_uuid()));
$$;

select throws_ok(
  $$ select pg_temp.reenviar('f1000000-0000-4000-8000-000000000032', current_setting('t.c_r0'), array[pg_temp.foto('f1000000-0000-4000-8000-000000000032')]) $$,
  'P0002', 'receipt_not_found', 'reenvio do cupom de outra pessoa responde como inexistente');
select throws_ok(
  $$ select pg_temp.reenviar('f1000000-0000-4000-8000-000000000031', (current_setting('t.c_r0')::bigint + 1000000000)::text,
                             array[pg_temp.foto('f1000000-0000-4000-8000-000000000031')]) $$,
  'P0002', 'receipt_not_found', 'reenvio de protocolo inexistente é recusado');
select throws_ok(
  $$ select pg_temp.reenviar('f1000000-0000-4000-8000-000000000031', current_setting('t.c_r0'),
                             array[pg_temp.foto('f1000000-0000-4000-8000-000000000031', current_setting('t.h0'))]) $$,
  'P0001', 'resend_same_photo', 'reenvio com a mesma foto (SHA-256 do original) é recusado');
select set_config('t.idem_r1', gen_random_uuid()::text, true);
select set_config('t.resp_r1', pg_temp.reenviar('f1000000-0000-4000-8000-000000000031', current_setting('t.c_r0'),
                                                array[pg_temp.foto('f1000000-0000-4000-8000-000000000031')],
                                                current_setting('t.idem_r1')::uuid)::text, true);
select is(current_setting('t.resp_r1')::jsonb - 'id' - 'prazo_ate', '{"ok": true, "pontos": 6}'::jsonb,
  'reenvio aceito com os pontos do primeiro envio (6), não os de hoje (15)');
select results_eq(
  $$ select r.access_key::text, r.reenvio_de::text, r.bloqueia_chave, i.sku, i.qtd, i.pontos_unit
       from public.receipts r join public.receipt_items i on i.receipt_id = r.id
      where r.id = (current_setting('t.resp_r1')::jsonb ->> 'id')::bigint $$,
  $$ values (current_setting('t.kr'), current_setting('t.c_r0'), true, 'limao', 3, 2) $$,
  'chave e itens copiados do original, com os pontos congelados, e reenvio_de preenchido');
select is((select bloqueia_chave from pg_temp.cupom(current_setting('t.c_r0'))), false, 'a chave passa do reprovado para o reenvio');
select throws_ok(
  $$ select pg_temp.reenviar('f1000000-0000-4000-8000-000000000031', current_setting('t.c_r0'), array[pg_temp.foto('f1000000-0000-4000-8000-000000000031')]) $$,
  'P0001', 'resend_not_allowed', 'segundo reenvio do mesmo cupom é recusado');
select is(
  pg_temp.reenviar('f1000000-0000-4000-8000-000000000031', current_setting('t.c_r0'), array[pg_temp.foto('f1000000-0000-4000-8000-000000000031')],
                   current_setting('t.idem_r1')::uuid) ->> 'id',
  current_setting('t.resp_r1')::jsonb ->> 'id', 'o mesmo idem devolve o mesmo reenvio');
update public.receipts
   set status = 'reprovado', reviewed_at = now(), bloqueia_chave = false,
       rejection_reason_id = (select m.id from public.rejection_reasons m where m.permite_reenvio and m.texto like 'Foto ilegível%')
 where id = (current_setting('t.resp_r1')::jsonb ->> 'id')::bigint;
select throws_ok(
  $$ select pg_temp.reenviar('f1000000-0000-4000-8000-000000000031', current_setting('t.resp_r1')::jsonb ->> 'id',
                             array[pg_temp.foto('f1000000-0000-4000-8000-000000000031')]) $$,
  'P0001', 'resend_not_allowed', 'um reenvio reprovado não tem novo reenvio');
select set_config('t.c_r3', pg_temp.enviar('f1000000-0000-4000-8000-000000000031', pg_temp.chave('20REENVIO000', 900000031)) ->> 'id', true);
update public.receipts
   set status = 'reprovado', reviewed_at = now(),
       rejection_reason_id = (select m.id from public.rejection_reasons m where not m.permite_reenvio order by m.id limit 1)
 where id = current_setting('t.c_r3')::bigint;
select throws_ok(
  $$ select pg_temp.reenviar('f1000000-0000-4000-8000-000000000031', current_setting('t.c_r3'), array[pg_temp.foto('f1000000-0000-4000-8000-000000000031')]) $$,
  'P0001', 'resend_not_allowed', 'reprovado por motivo que não permite reenvio é recusado');
select set_config('t.c_r4', pg_temp.enviar('f1000000-0000-4000-8000-000000000031', pg_temp.chave('20REENVIO000', 900000032)) ->> 'id', true);
select throws_ok(
  $$ select pg_temp.reenviar('f1000000-0000-4000-8000-000000000031', current_setting('t.c_r4'), array[pg_temp.foto('f1000000-0000-4000-8000-000000000031')]) $$,
  'P0001', 'resend_not_allowed', 'cupom em análise não tem reenvio');
-- R1 já tem 4 cupons hoje (original, reenvio e mais 2): o 5º passa e o 6º não.
select is(pg_temp.enviar('f1000000-0000-4000-8000-000000000031', pg_temp.chave('20REENVIO000', 900000033)) ->> 'ok', 'true',
  'o reenvio conta no limite diário: este é o 5º cupom do dia');
select throws_ok(
  $$ select pg_temp.enviar('f1000000-0000-4000-8000-000000000031', pg_temp.chave('20REENVIO000', 900000034)) $$,
  'P0001', 'daily_limit', 'o 6º cupom do dia é recusado, contando o reenvio');
select throws_ok(
  $$ insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados, reenvio_de)
     values ('f1000000-0000-4000-8000-000000000031', pg_temp.chave('20REENVIO000', 900000035), substr(pg_temp.chave('20REENVIO000', 900000035), 7, 14),
             'SP', '2610', '001', '900000035', 1, current_setting('t.c_r0')::bigint) $$,
  '23505', null, 'o banco garante um reenvio só por cupom (unique reenvio_de)');
select is((select reenvio_de::text from public.receipts where id = (current_setting('t.resp_r1')::jsonb ->> 'id')::bigint
            and exists (select 1 from public.audit_log a where a.acao = 'cupom_recebido' and a.entidade_id = receipts.id::text
                         and a.dados ->> 'reenvio_de' = current_setting('t.c_r0'))),
  current_setting('t.c_r0'), 'a auditoria do reenvio registra reenvio_de');

-- =====================================================================================================================
-- Chave ocupada devolvida, sessão, idempotência e auditoria (S04-P9 a S04-P11)
-- =====================================================================================================================
select is(pg_temp.enviar('f1000000-0000-4000-8000-000000000002', current_setting('t.kr')),
  '{"ok": false, "motivo": "key_already_used"}'::jsonb, 'chave ocupada: recusa devolvida, não lançada');
select results_eq(
  $$ select (select count(*) from private.key_attempts k where k.user_id = 'f1000000-0000-4000-8000-000000000002'
                and k.access_key = current_setting('t.kr')::char(44) and k.resultado = 'duplicada'),
            (select count(*) from public.receipts r where r.user_id = 'f1000000-0000-4000-8000-000000000002'
                and r.access_key = current_setting('t.kr')::char(44)) $$,
  $$ values (1::bigint, 0::bigint) $$,
  'a tentativa fica registrada e nenhum cupom é criado');
select throws_ok(
  $$ select public.submit_receipt('f1000000-0000-4000-8000-000000000002', pg_temp.sid('f1000000-0000-4000-8000-000000000001'),
                                  pg_temp.chave('30SESSAO0000', 900000040), '[{"sku":"trad","qtd":1}]', '{}', gen_random_uuid()) $$,
  '28000', 'not_authenticated', 'envio com a sessão de outra pessoa é recusado');
select throws_ok(
  $$ select public.submit_receipt('f1000000-0000-4000-8000-000000000002', pg_temp.sid('f1000000-0000-4000-8000-000000000002'),
                                  pg_temp.chave('30SESSAO0000', 900000041), '[{"sku":"trad","qtd":1}]', '{}', null) $$,
  '22023', 'idempotency_required', 'envio sem idem é recusado');
select set_config('t.idem_p2', gen_random_uuid()::text, true);
select set_config('t.resp_p2', pg_temp.enviar('f1000000-0000-4000-8000-000000000002', pg_temp.chave('30SESSAO0000', 900000042),
                                              '[{"sku":"trad","qtd":1}]', null, current_setting('t.idem_p2')::uuid)::text, true);
select results_eq(
  $$ select pg_temp.enviar('f1000000-0000-4000-8000-000000000002', pg_temp.chave('30SESSAO0000', 900000043), '[{"sku":"trad","qtd":2}]',
                           null, current_setting('t.idem_p2')::uuid) ->> 'id',
            (select count(*) from public.receipts r where r.user_id = 'f1000000-0000-4000-8000-000000000002'
                and r.idem = current_setting('t.idem_p2')::uuid) $$,
  $$ values (current_setting('t.resp_p2')::jsonb ->> 'id', 1::bigint) $$,
  'o mesmo idem devolve o mesmo cupom, sem criar outro');
select results_eq(
  $$ select a.actor, (select array_agg(k order by k) from jsonb_object_keys(a.dados) as k)
       from public.audit_log a where a.acao = 'cupom_recebido' and a.entidade_id = current_setting('t.c_g2') $$,
  $$ values (pg_temp.g(2), array['pagina_obrigatoria', 'pontos', 'reenvio_de', 'score']) $$,
  'auditoria cupom_recebido: o participante é o autor e só as chaves permitidas (sem chave, IP ou aparelho)');
select is((select count(*) from public.notifications n where n.user_id = pg_temp.g(2) and n.tipo = 'cupom_recebido'), 1::bigint,
  'o participante recebe o aviso "Cupom recebido"');

-- AC-28 (S04-P7): em todo cupom criado aqui, os pontos são exatamente os dos itens gravados.
select is_empty(
  $$ select r.id from public.receipts r
      where r.created_at = now() and r.user_id::text like 'f1000000-%'
        and r.pontos_declarados <> (select sum(i.pontos) from public.receipt_items i where i.receipt_id = r.id) $$,
  'pontos do cupom = soma dos itens congelados em todo envio (sem teto configurado)');

-- =====================================================================================================================
-- URL do QR nunca guardada (S04-P12) e sobras da SEFAZ (P-046)
-- =====================================================================================================================
select is((select convalidated from pg_constraint where conname = 'receipts_qr_nulo' and conrelid = 'public.receipts'::regclass),
  true, 'CHECK da URL do QR nula validado em todas as linhas');
select throws_ok(
  $$ update public.receipts set qr_url = 'https://nfce.exemplo.test/qrcode?p=1' where id = current_setting('t.c_g1')::bigint $$,
  '23514', null, 'a URL do QR do cliente não fica em coluna nenhuma');
select hasnt_index('public', 'receipts', 'receipts_sefaz_fila_idx', 'o índice da fila da SEFAZ saiu');
select is_empty(
  $$ select a.attname::text collate "default" from pg_attribute a
      where a.attrelid = 'public.receipts'::regclass and a.attnum > 0 and not a.attisdropped and a.attname like 'sefaz%' $$,
  'nenhuma coluna da SEFAZ resta: a última (sefaz_situacao) saiu na moderacao_v2 (P-060)');

-- =====================================================================================================================
-- Nome da loja (S-05: razão social sem a sequência de CPF do MEI)
-- =====================================================================================================================
insert into private.stores (cnpj, razao_social, cidade) values
  (pg_temp.cnpj('40LOJA000001'), 'FULANO DE TAL 12345678909', 'Campinas'),
  (pg_temp.cnpj('40LOJA000002'), 'MARIA 123.456.789-09 ME', null),
  (pg_temp.cnpj('40LOJA000003'), 'MERCADO 12345678000195', ' ');
select is(private.nome_loja(pg_temp.cnpj('40LOJA000001')), '{"loja": "FULANO DE TAL", "cidade": "Campinas"}'::jsonb,
  'MEI: a sequência de CPF sai da razão social');
select is(private.nome_loja(pg_temp.cnpj('40LOJA000002')) ->> 'loja', 'MARIA ME', 'CPF com pontuação também sai');
select is(private.nome_loja(pg_temp.cnpj('40LOJA000003')), '{"loja": "MERCADO 12345678000195", "cidade": null}'::jsonb,
  'número que não é CPF (14 dígitos) fica; cidade em branco vira nula');
select is(private.nome_loja(pg_temp.cnpj('40LOJA000009')), '{"loja": null, "cidade": null}'::jsonb,
  'sem nome conhecido: loja e cidade nulas (a tela mostra o CNPJ)');
select is(
  public.check_receipt_key('f1000000-0000-4000-8000-000000000001', pg_temp.sid('f1000000-0000-4000-8000-000000000001'),
                           pg_temp.chave('40LOJA000001', 900000050)) ->> 'loja',
  'FULANO DE TAL', 'conferir a chave mostra o nome da loja sem o CPF');

select * from finish();
rollback;
