-- Cupons: chave NFC-e (numérica e alfanumérica), unicidade com reenvio, limite diário, pontos congelados, fotos
-- registradas só pelo servidor e isolamento entre participantes.
--
-- As chaves abaixo foram geradas por uma implementação independente da do banco (regra do protótipo, com valor do
-- caractere = ASCII − 48):
--   SP numérica   35261112345678000190650010000502111476209132
--   SP alfanum.   35261112ABC34501DE35650010000502121476288322
--   RJ numérica   33261223456789000101650020000610001430590051
-- Os testes rodam no banco do projeto, que já tem dados (D28): cada conferência olha só o que este arquivo criou.
-- `at = now()` isola as linhas desta transação, porque `now()` é o instante em que ela começou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(84);

-- A e B participantes, X bloqueado, D para o limite diário, R para o limite de conferências.
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-0000000000c1', 'ana@teste.local'),
  ('bbbbbbbb-0000-4000-8000-0000000000c2', 'bia@teste.local'),
  ('cccccccc-0000-4000-8000-0000000000c3', 'bloqueado@teste.local'),
  ('dddddddd-0000-4000-8000-0000000000c4', 'diario@teste.local'),
  ('eeeeeeee-0000-4000-8000-0000000000c5', 'varredura@teste.local');
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, telefone_enc, status, origem) values
  ('aaaaaaaa-0000-4000-8000-0000000000c1', 'Ana Teste', repeat('1', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'v1:aXY=:Y2lmcmE=:dGFn', 'ativo', 'teste'),
  ('bbbbbbbb-0000-4000-8000-0000000000c2', 'Bia Teste', repeat('2', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'v1:aXY=:Y2lmcmE=:dGFn', 'ativo', 'teste'),
  ('cccccccc-0000-4000-8000-0000000000c3', 'Caio Teste', repeat('3', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'v1:aXY=:Y2lmcmE=:dGFn', 'bloqueado', 'teste'),
  ('dddddddd-0000-4000-8000-0000000000c4', 'Dani Teste', repeat('4', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'v1:aXY=:Y2lmcmE=:dGFn', 'ativo', 'teste'),
  ('eeeeeeee-0000-4000-8000-0000000000c5', 'Edu Teste', repeat('5', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'v1:aXY=:Y2lmcmE=:dGFn', 'ativo', 'teste');

-- =====================================================================================================================
-- Validação da chave
-- =====================================================================================================================
select is(private.nfce_problem('35261112345678000190650010000502111476209132', '2026-10-01', '2027-02-28'), null,
  'chave numérica válida é aceita');
select is(private.nfce_problem('35261112ABC34501DE35650010000502121476288322', '2026-10-01', '2027-02-28'), null,
  'chave com CNPJ alfanumérico e DV correto é aceita (M1)');
select is(private.nfce_problem('35261112345678000190650010000502111476209135', '2026-10-01', '2027-02-28'), 'key_invalid_dv',
  'DV errado é recusado');
select is(private.nfce_problem('35261112ABD34501DE35650010000502121476288322', '2026-10-01', '2027-02-28'), 'key_invalid_dv',
  'trocar uma letra do CNPJ muda o DV: as letras entram no cálculo');
select is(private.nfce_problem('35261112abc34501de35650010000502121476288322', '2026-10-01', '2027-02-28'), 'key_invalid_format',
  'letras minúsculas são recusadas');
select is(private.nfce_problem('3526111234567800019065001000050211147620913A', '2026-10-01', '2027-02-28'), 'key_invalid_format',
  'letra fora das posições 7 a 18 é recusada');
select is(private.nfce_problem('3526111234567800019065001000050211147620913', '2026-10-01', '2027-02-28'), 'key_invalid_format',
  'chave com 43 caracteres é recusada');
select is(private.nfce_problem(null, '2026-10-01', '2027-02-28'), 'key_invalid_format', 'chave nula é recusada');
select is(private.nfce_problem('35261112345678000190550010000502131476367511', '2026-10-01', '2027-02-28'), 'key_invalid_model',
  'NF-e modelo 55 é recusada: só NFC-e (65)');
select is(private.nfce_problem('35260512345678000190650010000502141476446707', '2026-10-01', '2027-02-28'), 'key_out_of_period',
  'cupom emitido antes do período é recusado');
select is(private.nfce_problem('35261112345678000190650010000502111476209132', '2026-12-01', '2027-02-28'), 'key_out_of_period',
  'o mesmo cupom fica fora se o período começar depois');
select is(private.nfce_problem('99261112345678000190650010000502151476525898', '2026-10-01', '2027-02-28'), 'key_invalid_uf',
  'código de UF inexistente é recusado');
select is(private.nfce_problem('35261312345678000190650010000502161476605082', '2026-10-01', '2027-02-28'), 'key_invalid_format',
  'mês 13 é recusado');

-- =====================================================================================================================
-- Fotos: só o servidor registra
-- =====================================================================================================================
-- Montagem, com a identidade do servidor (chave secreta).
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
create function pg_temp.foto(p_user uuid, p_qr text default null) returns text language sql as $$
  select public.register_receipt_photo(p_user, p_user::text || '/' || gen_random_uuid()::text || '.jpg', 412000, 1500, 2000,
           encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex'), null, p_qr, repeat('d', 64), repeat('e', 64))::text;
$$;
select set_config('t.a1', pg_temp.foto('aaaaaaaa-0000-4000-8000-0000000000c1', '35261112345678000190650010000502111476209132'), true);
select set_config('t.a2', pg_temp.foto('aaaaaaaa-0000-4000-8000-0000000000c1', '33261223456789000101650020000610001430590051'), true);
select set_config('t.a3', pg_temp.foto('aaaaaaaa-0000-4000-8000-0000000000c1'), true);
select set_config('t.a4', pg_temp.foto('aaaaaaaa-0000-4000-8000-0000000000c1'), true);
select set_config('t.a5', pg_temp.foto('aaaaaaaa-0000-4000-8000-0000000000c1'), true);
select set_config('t.a6', pg_temp.foto('aaaaaaaa-0000-4000-8000-0000000000c1'), true);
select set_config('t.b1', pg_temp.foto('bbbbbbbb-0000-4000-8000-0000000000c2'), true);
select set_config('t.b2', pg_temp.foto('bbbbbbbb-0000-4000-8000-0000000000c2'), true);
select set_config('t.x1', pg_temp.foto('cccccccc-0000-4000-8000-0000000000c3'), true);
select set_config('t.d' || n, pg_temp.foto('dddddddd-0000-4000-8000-0000000000c4'), true) from generate_series(1, 7) as n;

select throws_ok(
  $$ select public.register_receipt_photo('aaaaaaaa-0000-4000-8000-0000000000c1',
       'bbbbbbbb-0000-4000-8000-0000000000c2/' || gen_random_uuid() || '.jpg', 1000, 100, 100, repeat('a', 64)) $$,
  '22023', 'photo_invalid_path', 'foto fora da pasta do próprio participante é recusada');

set local role service_role;
select lives_ok(
  $$ select public.register_receipt_photo('bbbbbbbb-0000-4000-8000-0000000000c2',
       'bbbbbbbb-0000-4000-8000-0000000000c2/' || gen_random_uuid() || '.jpg', 1000, 100, 100, repeat('a', 64)) $$,
  'o servidor (service_role) registra foto');
reset role;

-- =====================================================================================================================
-- Como anônimo
-- =====================================================================================================================
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok($$ select public.check_receipt_key('35261112345678000190650010000502111476209132') $$, '42501', null,
  'anon não confere chave');
select throws_ok($$ select public.submit_receipt('35261112345678000190650010000502111476209132', '[]', '{}') $$, '42501', null,
  'anon não envia cupom');
select throws_ok($$ select id from public.receipts $$, '42501', null, 'anon não lê cupons');
reset role;

-- =====================================================================================================================
-- Como a participante A
-- =====================================================================================================================
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-0000-4000-8000-0000000000c1","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;

select throws_ok(
  $$ select public.register_receipt_photo('aaaaaaaa-0000-4000-8000-0000000000c1',
       'aaaaaaaa-0000-4000-8000-0000000000c1/' || gen_random_uuid() || '.jpg', 1000, 100, 100, repeat('a', 64)) $$,
  '42501', null, 'participante não registra foto (não forja o "QR confere")');

-- Passo 1: conferir a chave.
select is(
  public.check_receipt_key('35261112345678000190650010000502111476209132') - 'loja',
  '{"ok": true, "uf": "SP", "cnpj": "12345678000190", "emitido_aamm": "2611", "modelo": "65"}'::jsonb,
  'chave inédita: devolve UF, CNPJ, emissão e modelo');
select is(public.check_receipt_key('35261112345678000190650010000502111476209135') ->> 'motivo', 'key_invalid_dv',
  'chave com DV errado: recusa com o motivo');

-- Passo 4: enviar.
select is(
  public.submit_receipt('35261112345678000190650010000502111476209132',
                        '[{"sku":"trad","qtd":2},{"sku":"limao","qtd":1}]',
                        array[current_setting('t.a1')::bigint],
                        'https://www.nfce.fazenda.sp.gov.br/qrcode?p=35261112345678000190650010000502111476209132|3|1', 3)
    - 'id' - 'protocolo',
  '{"ok": true, "pontos": 4, "status": "em_analise"}'::jsonb,
  'cupom enviado: 2 Tradicional (1 pt) + 1 Limão (2 pts) = 4 pontos em análise');
select results_eq(
  $$ select status, pontos_declarados, pontos_aprovados, uf, cnpj, emitido_aamm from public.receipts $$,
  $$ values ('em_analise', 4, null::integer, 'SP', '12345678000190', '2611'::bpchar) $$,
  'A vê o próprio cupom, em análise e sem pontos aprovados');
select results_eq(
  $$ select sku, qtd, pontos_unit, pontos from public.receipt_items order by sku $$,
  $$ values ('limao', 1, 2, 2), ('trad', 2, 1, 2) $$,
  'os itens guardam os pontos do produto no momento do envio');
select is((select count(*) from public.notifications where tipo = 'cupom_recebido'), 1::bigint, 'A recebe o aviso "Cupom recebido"');

-- O cliente não escolhe pontos nem dono.
select is(
  (public.submit_receipt('35261112ABC34501DE35650010000502121476288322',
                         '[{"sku":"trad","qtd":1,"pontos_unit":999,"pontos":999,"user_id":"bbbbbbbb-0000-4000-8000-0000000000c2"}]',
                         array[current_setting('t.a2')::bigint]) ->> 'pontos')::integer,
  1, 'pontos e dono enviados pelo cliente são ignorados (chave alfanumérica aceita no envio)');

-- Colunas internas e escrita direta.
select throws_ok($$ select risk_score from public.receipts $$, '42501', null, 'A não lê o risco do próprio cupom');
select throws_ok($$ select signals, sinais from public.receipts $$, '42501', null, 'A não lê os sinais');
select throws_ok($$ select device_hash, ip_hash from public.receipts $$, '42501', null, 'A não lê aparelho e IP');
select throws_ok($$ select sefaz_situacao from public.receipts $$, '42501', null, 'A não lê a situação na SEFAZ');
select throws_ok($$ select * from private.receipt_photos $$, '42501', null, 'A não lê a tabela de fotos');
select throws_ok(
  $$ update public.receipts set status = 'aprovado', pontos_aprovados = 4, reviewed_at = now() $$,
  '42501', null, 'A não aprova o próprio cupom por UPDATE');
select throws_ok(
  $$ insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados)
     values ('aaaaaaaa-0000-4000-8000-0000000000c1', '33261223456789000101650020000610001430590051',
             '23456789000101', 'RJ', '2612', '002', '000061000', 999) $$,
  '42501', null, 'A não cria cupom por INSERT direto');
select throws_ok($$ update public.receipt_items set qtd = 99 $$, '42501', null, 'A não altera itens por UPDATE');

-- Chave repetida.
select is(
  public.submit_receipt('35261112345678000190650010000502111476209132', '[{"sku":"trad","qtd":1}]',
                        array[current_setting('t.a3')::bigint]),
  '{"ok": false, "motivo": "key_already_used"}'::jsonb, 'a mesma chave não entra duas vezes');
select is(public.check_receipt_key('35261112345678000190650010000502111476209132'),
  '{"ok": false, "motivo": "key_already_used", "proprio": true}'::jsonb, 'conferir a chave já enviada: usada pela própria conta');

-- Fotos inválidas.
select throws_ok(
  $$ select public.submit_receipt('33261223456789000101650020000610001430590051', '[{"sku":"trad","qtd":1}]', '{}') $$,
  'P0001', 'photo_invalid', 'sem foto, não envia (foto obrigatória)');
select throws_ok(
  $$ select public.submit_receipt('33261223456789000101650020000610001430590051', '[{"sku":"trad","qtd":1}]',
       array[current_setting('t.b1')::bigint]) $$,
  'P0001', 'photo_invalid', 'A não usa a foto de B');
select throws_ok(
  $$ select public.submit_receipt('33261223456789000101650020000610001430590051', '[{"sku":"trad","qtd":1}]',
       array[current_setting('t.a1')::bigint]) $$,
  'P0001', 'photo_invalid', 'foto já usada em outro cupom é recusada');
select throws_ok(
  $$ select public.submit_receipt('33261223456789000101650020000610001430590051', '[{"sku":"trad","qtd":1}]',
       array[current_setting('t.a3')::bigint, current_setting('t.a4')::bigint]) $$,
  'P0001', 'photo_invalid', 'mais fotos do que o configurado é recusado');

-- Itens inválidos.
select throws_ok(
  $$ select public.submit_receipt('33261223456789000101650020000610001430590051', '[]', array[current_setting('t.a3')::bigint]) $$,
  'P0001', 'items_invalid', 'cupom sem itens é recusado');
select throws_ok(
  $$ select public.submit_receipt('33261223456789000101650020000610001430590051', '[{"sku":"trad","qtd":0}]', array[current_setting('t.a3')::bigint]) $$,
  'P0001', 'items_invalid', 'quantidade zero é recusada');
select throws_ok(
  $$ select public.submit_receipt('33261223456789000101650020000610001430590051', '[{"sku":"trad","qtd":100}]', array[current_setting('t.a3')::bigint]) $$,
  'P0001', 'items_invalid', 'quantidade acima de 99 é recusada');
select throws_ok(
  $$ select public.submit_receipt('33261223456789000101650020000610001430590051', '[{"sku":"trad","qtd":-5}]', array[current_setting('t.a3')::bigint]) $$,
  'P0001', 'items_invalid', 'quantidade negativa é recusada');
select throws_ok(
  $$ select public.submit_receipt('33261223456789000101650020000610001430590051', '[{"sku":"nao_existe","qtd":1}]', array[current_setting('t.a3')::bigint]) $$,
  'P0001', 'items_invalid', 'produto desconhecido é recusado');
select throws_ok(
  $$ select public.submit_receipt('33261223456789000101650020000610001430590051', '[{"sku":"trad","qtd":1},{"sku":"trad","qtd":2}]', array[current_setting('t.a3')::bigint]) $$,
  'P0001', 'items_invalid', 'produto repetido é recusado');
select throws_ok(
  $$ select public.submit_receipt('33261223456789000101650020000610001430590051', '[{"sku":"trad","qtd":"muitas"}]', array[current_setting('t.a3')::bigint]) $$,
  'P0001', 'items_invalid', 'quantidade que não é número é recusada');
select throws_ok(
  $$ select public.submit_receipt('33261223456789000101650020000610001430590051', '{"sku":"trad","qtd":1}', array[current_setting('t.a3')::bigint]) $$,
  'P0001', 'items_invalid', 'itens fora de uma lista são recusados');

-- Chave inválida no envio.
select throws_ok(
  $$ select public.submit_receipt('35261112345678000190650010000502111476209135', '[{"sku":"trad","qtd":1}]', array[current_setting('t.a3')::bigint]) $$,
  'P0001', 'key_invalid_dv', 'envio com DV errado é recusado');
select throws_ok(
  $$ select public.submit_receipt('35260512345678000190650010000502141476446707', '[{"sku":"trad","qtd":1}]', array[current_setting('t.a3')::bigint]) $$,
  'P0001', 'key_out_of_period', 'envio fora do período é recusado');

-- Foto sem QR legível: o cupom entra do mesmo jeito.
select is(
  public.submit_receipt('33261223456789000101650020000610001430590051', '[{"sku":"fardo","qtd":1}]',
                        array[current_setting('t.a3')::bigint]) ->> 'pontos',
  '6', 'cupom com foto de QR ilegível é aceito (1 fardo = 6 pontos)');

reset role;

-- O que ficou gravado, visto pelo banco.
select results_eq(
  $$ select r.access_key::text, f.qr_confere, f.ordem::integer
       from private.receipt_photos f join public.receipts r on r.id = f.receipt_id
      where r.user_id = 'aaaaaaaa-0000-4000-8000-0000000000c1' order by r.id $$,
  $$ values ('35261112345678000190650010000502111476209132', 'sim', 1),
            ('35261112ABC34501DE35650010000502121476288322', 'nao', 1),
            ('33261223456789000101650020000610001430590051', 'ilegivel', 1) $$,
  'QR da foto: confere, é de outra nota ou está ilegível (V9)');
select results_eq(
  $$ select serie, numero, device_hash, qr_versao::integer, sefaz_situacao from public.receipts
      where access_key = '35261112345678000190650010000502111476209132' $$,
  $$ values ('001', '000050211', repeat('d', 64), 3, 'pendente') $$,
  'série e número saem da chave; aparelho vem do registro da foto; SEFAZ começa pendente');
select is((select count(*) from private.devices where user_id = 'aaaaaaaa-0000-4000-8000-0000000000c1'), 1::bigint,
  'o aparelho fica associado à conta');
select is(
  (select count(*) from private.stores
    where pendente_consulta and cnpj in ('12345678000190', '12ABC34501DE35', '23456789000101')),
  3::bigint, 'as 3 lojas entram na fila do job de nomes');
select results_eq(
  $$ select resultado, count(*)::integer from private.key_attempts
      where user_id = 'aaaaaaaa-0000-4000-8000-0000000000c1' group by 1 order by 1 $$,
  $$ values ('duplicada', 2), ('invalida', 1) $$,
  'as tentativas com chave repetida ou inválida ficam registradas');
select is((select count(*) from public.audit_log where acao = 'cupom_recebido' and at = now()), 3::bigint,
  'cada cupom recebido vai para a auditoria');

-- Pontos congelados: mudar o valor do produto não altera cupom já enviado.
update public.products set pontos = 5 where sku = 'limao';
select is(
  (select pontos_unit from public.receipt_items i join public.receipts r on r.id = i.receipt_id
    where r.access_key = '35261112345678000190650010000502111476209132' and i.sku = 'limao'),
  2, 'o Limão do cupom antigo continua valendo 2 pontos (D14)');

-- =====================================================================================================================
-- Como a participante B
-- =====================================================================================================================
select set_config('request.jwt.claims',
  '{"sub":"bbbbbbbb-0000-4000-8000-0000000000c2","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;

select is_empty($$ select 1 from public.receipts $$, 'B não vê os cupons de A');
select is_empty($$ select 1 from public.receipt_items $$, 'B não vê os itens de A');
select is(public.check_receipt_key('35261112345678000190650010000502111476209132'),
  '{"ok": false, "motivo": "key_already_used", "proprio": false}'::jsonb, 'B confere a chave de A: já usada por outra conta');
select is(
  public.submit_receipt('35261112345678000190650010000502111476209132', '[{"sku":"trad","qtd":1}]',
                        array[current_setting('t.b1')::bigint]),
  '{"ok": false, "motivo": "key_already_used"}'::jsonb, 'B não envia a chave de A');

reset role;
select is((select count(*) from private.key_attempts where user_id = 'bbbbbbbb-0000-4000-8000-0000000000c2' and resultado = 'duplicada'),
  2::bigint, 'as tentativas de B com a chave de A ficam registradas (sinal "chave já tentada por outra conta")');
select is((select receipt_id from private.receipt_photos where id = current_setting('t.b1')::bigint), null,
  'a foto de B continua sem cupom');

-- =====================================================================================================================
-- Reenvio depois de reprovação
-- =====================================================================================================================
-- "Itens não conferem" permite reenvio (motivo 2): o cupom de A libera a chave.
update public.receipts
   set status = 'reprovado', rejection_reason_id = 2, reviewed_at = now(), bloqueia_chave = false
 where access_key = '35261112ABC34501DE35650010000502121476288322';

select set_config('request.jwt.claims',
  '{"sub":"bbbbbbbb-0000-4000-8000-0000000000c2","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(
  public.submit_receipt('35261112ABC34501DE35650010000502121476288322', '[{"sku":"trad","qtd":1}]',
                        array[current_setting('t.b1')::bigint]) ->> 'motivo',
  'key_already_used', 'outra conta não reaproveita a chave liberada para reenvio');
reset role;

select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-0000-4000-8000-0000000000c1","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(
  public.submit_receipt('35261112ABC34501DE35650010000502121476288322', '[{"sku":"trad","qtd":1}]',
                        array[current_setting('t.a4')::bigint]) ->> 'ok',
  'true', 'o mesmo participante reenvia a chave depois de "itens não conferem"');
reset role;

-- =====================================================================================================================
-- Conta bloqueada, pausa e teto
-- =====================================================================================================================
select set_config('request.jwt.claims',
  '{"sub":"cccccccc-0000-4000-8000-0000000000c3","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok(
  $$ select public.submit_receipt('41261145678901000123650010000700011243379258', '[{"sku":"trad","qtd":1}]',
       array[current_setting('t.x1')::bigint]) $$,
  '42501', 'account_blocked', 'conta bloqueada não envia cupom');
reset role;

update public.settings set valor = 'true' where chave = 'modo_instabilidade';
update public.settings set valor = '3' where chave = 'max_pontos_cupom';
select set_config('request.jwt.claims',
  '{"sub":"dddddddd-0000-4000-8000-0000000000c4","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok(
  $$ select public.submit_receipt('41261145678901000123650010000700011243379258', '[{"sku":"trad","qtd":1}]',
       array[current_setting('t.d1')::bigint]) $$,
  'P0001', 'service_paused', 'com o modo instabilidade ligado, o envio fica pausado');
reset role;
update public.settings set valor = 'false' where chave = 'modo_instabilidade';

-- =====================================================================================================================
-- Limite de 5 cupons por dia (D)
-- =====================================================================================================================
select set_config('request.jwt.claims',
  '{"sub":"dddddddd-0000-4000-8000-0000000000c4","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;

select is(
  (public.submit_receipt('41261145678901000123650010000700011243379258', '[{"sku":"fardo","qtd":1}]',
                         array[current_setting('t.d1')::bigint]) ->> 'pontos')::integer,
  3, 'com teto de 3 pontos por cupom, um fardo (6) entra como 3');
select is(public.submit_receipt('41261145678901000123650010000700021243458449', '[{"sku":"trad","qtd":1}]', array[current_setting('t.d2')::bigint]) ->> 'ok', 'true', '2º cupom do dia');
select is(public.submit_receipt('41261145678901000123650010000700031243537630', '[{"sku":"trad","qtd":1}]', array[current_setting('t.d3')::bigint]) ->> 'ok', 'true', '3º cupom do dia');
select is(public.submit_receipt('41261145678901000123650010000700041243616820', '[{"sku":"trad","qtd":1}]', array[current_setting('t.d4')::bigint]) ->> 'ok', 'true', '4º cupom do dia');
select is(public.submit_receipt('41261145678901000123650010000700051243696015', '[{"sku":"trad","qtd":1}]', array[current_setting('t.d5')::bigint]) ->> 'ok', 'true', '5º cupom do dia');
select throws_ok(
  $$ select public.submit_receipt('41261145678901000123650010000700061243775206', '[{"sku":"trad","qtd":1}]',
       array[current_setting('t.d6')::bigint]) $$,
  'P0001', 'daily_limit', 'o 6º cupom do dia é recusado');
reset role;

-- Os cupons de ontem (fuso de São Paulo) não contam para hoje.
update public.receipts
   set created_at = (date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo') - interval '1 second'
 where user_id = 'dddddddd-0000-4000-8000-0000000000c4';
select set_config('request.jwt.claims',
  '{"sub":"dddddddd-0000-4000-8000-0000000000c4","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(public.submit_receipt('41261145678901000123650010000700061243775206', '[{"sku":"trad","qtd":1}]', array[current_setting('t.d6')::bigint]) ->> 'ok',
  'true', 'virou o dia em São Paulo: o limite recomeça');
reset role;

-- =====================================================================================================================
-- Limite de conferências de chave (R): 30 por hora
-- =====================================================================================================================
select set_config('request.jwt.claims',
  '{"sub":"eeeeeeee-0000-4000-8000-0000000000c5","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(
  (select count(*) from generate_series(1, 30) as n
    where public.check_receipt_key('41261145678901000123650010000700071243854390') ->> 'motivo' is distinct from 'rate_limited'),
  30::bigint, 'as 30 primeiras conferências da hora são atendidas');
select is(public.check_receipt_key('41261145678901000123650010000700071243854390') ->> 'motivo', 'rate_limited',
  'a 31ª conferência é recusada (contra varredura de chaves)');
reset role;

-- =====================================================================================================================
-- Regras gravadas no banco, mesmo para o dono
-- =====================================================================================================================
select throws_ok(
  $$ insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados)
     values ('bbbbbbbb-0000-4000-8000-0000000000c2', '35261112345678000190650010000502111476209132',
             '12345678000190', 'SP', '2611', '001', '000050211', 1) $$,
  '23505', null, 'o índice único impede a mesma chave em dois cupons que a bloqueiam');
select throws_ok(
  $$ update public.receipts set status = 'aprovado', pontos_aprovados = 5, reviewed_at = now()
      where access_key = '35261112345678000190650010000502111476209132' $$,
  '23514', null, 'o banco recusa aprovar mais pontos do que o declarado (correção só para menos)');
select throws_ok(
  $$ update public.receipts set status = 'reprovado'
      where access_key = '35261112345678000190650010000502111476209132' $$,
  '23514', null, 'reprovar sem motivo é recusado');
select throws_ok(
  $$ update public.receipt_items set qtd_aprovada = qtd + 1 $$,
  '23514', null, 'quantidade aprovada maior que a declarada é recusada');
select throws_ok(
  $$ insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados)
     values ('bbbbbbbb-0000-4000-8000-0000000000c2', '3526111234567800019065001000050211147620913',
             '12345678000190', 'SP', '2611', '001', '000050211', 1) $$,
  '23514', null, 'chave fora do formato é recusada pela tabela');
select throws_ok($$ update public.settings set valor = '0' where chave = 'max_cupons_dia' $$, '23514', null,
  'configuração numérica fora da faixa é recusada');
select throws_ok($$ update public.settings set valor = '"amanhã"' where chave = 'compras_inicio' $$, '23514', null,
  'data de configuração fora do formato é recusada');

select * from finish();
rollback;
