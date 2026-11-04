-- Cupons: chave NFC-e (numérica e alfanumérica), unicidade, limite diário, pontos congelados, fotos registradas só
-- pelo servidor e isolamento entre participantes. Desde a `cupom_v2` (D34), as funções do cupom são só do servidor
-- (`service_role`), com a sessão conferida no banco; o participante continua lendo os próprios cupons pela RLS.
--
-- As chaves são montadas aqui por uma implementação independente da do banco (módulo 11 com ASCII − 48, CNPJ com os
-- 2 DVs da Receita). Os vetores completos da regra estão em 010_nfce_vetores (gerados do JSON do TypeScript).
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
-- `at = now()` isola as linhas desta transação, porque `now()` é o instante em que ela começou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(100);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem: chaves de teste e período da campanha relativo a hoje (a regra do "mês futuro" usa a data de São Paulo)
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
-- cUF(2) AAMM(4) CNPJ(14) modelo(2) série(3) número(9) tpEmis(1) código(8) DV(1). AAMM padrão: mês corrente de SP.
create function pg_temp.chave(p_cnpj text, p_numero integer, p_aamm text default null, p_uf text default '35',
                              p_modelo text default '65', p_tpemis text default '1') returns text language sql as $$
  select x.b || pg_temp.mod11(x.b)::text
    from (select p_uf || coalesce(p_aamm, to_char(now() at time zone 'America/Sao_Paulo', 'YYMM')) || p_cnpj
                 || p_modelo || '001' || lpad(p_numero::text, 9, '0') || p_tpemis || '12345678' as b) x;
$$;

-- Período: do 1º dia do mês corrente (SP) até 2099. O mês anterior fica fora do período; o seguinte, no futuro.
update public.settings
   set valor = to_jsonb(to_char(date_trunc('month', now() at time zone 'America/Sao_Paulo'), 'YYYY-MM-DD'))
 where chave = 'compras_inicio';
update public.settings set valor = '"2099-12-31"' where chave = 'compras_fim';
update public.settings set valor = '0' where chave = 'amostra_pagina_chance';
-- Os SKUs provisórios ficaram inativos na regulamento_oficial (catálogo do Anexo I); este arquivo continua testando o
-- envio com eles e com os pontos de 06/10 (trad 1, trad2 3, limao 2, fardo 6, kids 1).
update public.products set ativo = true where sku in ('trad', 'trad2', 'limao', 'fardo', 'kids');
-- O limite diário vale 100 desde 04/11 (só contra abuso); a trava é a mesma em qualquer valor, e este arquivo a prova
-- com 5 (o 6º cupom do dia é recusado).
update public.settings set valor = '5' where chave = 'max_cupons_dia';

select set_config('t.cnpj_num', pg_temp.cnpj('112223330001'), true);    -- 11.222.333/0001-81
select set_config('t.cnpj_alfa', pg_temp.cnpj('12ABC34501DE'), true);   -- 12.ABC.345/01DE-35 (exemplo da Receita)
select set_config('t.k1', pg_temp.chave(current_setting('t.cnpj_num'), 50211), true);
select set_config('t.k2', pg_temp.chave(current_setting('t.cnpj_alfa'), 50212), true);
select set_config('t.k3', pg_temp.chave(pg_temp.cnpj('23456789000A'), 61000, null, '33'), true);
select set_config('t.kd' || n, pg_temp.chave(pg_temp.cnpj('45678901000B'), 70000 + n, null, '41'), true)
  from generate_series(1, 7) as n;
select set_config('t.kr', pg_temp.chave(pg_temp.cnpj('99887766000C'), 70100), true);
select set_config('t.ip', encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex'), true);

-- A e B participantes, X bloqueado, D para o limite diário, R para o limite de conferências.
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-0000000000c1', 'ana@teste.local'),
  ('bbbbbbbb-0000-4000-8000-0000000000c2', 'bia@teste.local'),
  ('cccccccc-0000-4000-8000-0000000000c3', 'bloqueado@teste.local'),
  ('dddddddd-0000-4000-8000-0000000000c4', 'diario@teste.local'),
  ('eeeeeeee-0000-4000-8000-0000000000c5', 'varredura@teste.local');
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, telefone_enc, status, origem, created_at) values
  ('aaaaaaaa-0000-4000-8000-0000000000c1', 'Ana Teste', repeat('1', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'v1:aXY=:Y2lmcmE=:dGFn', 'ativo', 'teste', now() - interval '30 days'),
  ('bbbbbbbb-0000-4000-8000-0000000000c2', 'Bia Teste', repeat('2', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'v1:aXY=:Y2lmcmE=:dGFn', 'ativo', 'teste', now() - interval '30 days'),
  ('cccccccc-0000-4000-8000-0000000000c3', 'Caio Teste', repeat('3', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'v1:aXY=:Y2lmcmE=:dGFn', 'bloqueado', 'teste', now() - interval '30 days'),
  ('dddddddd-0000-4000-8000-0000000000c4', 'Dani Teste', repeat('4', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'v1:aXY=:Y2lmcmE=:dGFn', 'ativo', 'teste', now() - interval '30 days'),
  ('eeeeeeee-0000-4000-8000-0000000000c5', 'Edu Teste', repeat('5', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'v1:aXY=:Y2lmcmE=:dGFn', 'ativo', 'teste', now() - interval '30 days');

-- Sessões de teste (tests.sessao), guardadas em variáveis da transação.
select set_config('t.s_a', tests.sessao('aaaaaaaa-0000-4000-8000-0000000000c1')::text, true);
select set_config('t.s_b', tests.sessao('bbbbbbbb-0000-4000-8000-0000000000c2')::text, true);
select set_config('t.s_x', tests.sessao('cccccccc-0000-4000-8000-0000000000c3')::text, true);
select set_config('t.s_d', tests.sessao('dddddddd-0000-4000-8000-0000000000c4')::text, true);
select set_config('t.s_e', tests.sessao('eeeeeeee-0000-4000-8000-0000000000c5')::text, true);

-- Foto pelo caminho do servidor: URL emitida → processamento reservado → registro. Devolve o `foto_id` (uuid).
create function pg_temp.foto(p_uid uuid, p_sid uuid) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  v_id := (public.issue_upload(p_uid, p_sid, current_setting('t.ip'),
                               encode(extensions.digest(p_uid::text, 'sha256'), 'hex')) ->> 'id')::uuid;
  perform public.claim_upload(p_uid, p_sid, v_id);
  perform public.register_receipt_photo(p_uid, p_sid, v_id, 412000, 1500, 2000,
                                        encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex'),
                                        encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex'));
  return v_id;
end $$;
create function pg_temp.enviar(p_uid uuid, p_sid uuid, p_chave text, p_itens jsonb, p_fotos uuid[]) returns jsonb
language sql as $$
  select public.submit_receipt(p_uid, p_sid, p_chave, p_itens, p_fotos, gen_random_uuid());
$$;

select set_config('t.a' || n, pg_temp.foto('aaaaaaaa-0000-4000-8000-0000000000c1', current_setting('t.s_a')::uuid)::text, true)
  from generate_series(1, 6) as n;
select set_config('t.b' || n, pg_temp.foto('bbbbbbbb-0000-4000-8000-0000000000c2', current_setting('t.s_b')::uuid)::text, true)
  from generate_series(1, 2) as n;
select set_config('t.x1', pg_temp.foto('cccccccc-0000-4000-8000-0000000000c3', current_setting('t.s_x')::uuid)::text, true);
select set_config('t.d' || n, pg_temp.foto('dddddddd-0000-4000-8000-0000000000c4', current_setting('t.s_d')::uuid)::text, true)
  from generate_series(1, 7) as n;

-- =====================================================================================================================
-- Validação da chave (regras 1 a 8 da S-03; hoje fixo em 15/11/2026)
-- =====================================================================================================================
select is(private.nfce_problem(pg_temp.chave(current_setting('t.cnpj_num'), 50211, '2611'), '2026-10-01', '2027-02-28', '2026-11-15'),
  null, 'chave numérica com CNPJ válido é aceita');
select is(private.nfce_problem('35261112ABC34501DE35650010000502121476288322', '2026-10-01', '2027-02-28', '2026-11-15'), null,
  'chave com CNPJ alfanumérico e DVs corretos é aceita (M1)');
select is(private.nfce_problem('35261112ABC34501DE35650010000502121476288321', '2026-10-01', '2027-02-28', '2026-11-15'), 'key_invalid_dv',
  'DV errado é recusado');
select is(private.nfce_problem('35261112ABD34501DE35650010000502121476288322', '2026-10-01', '2027-02-28', '2026-11-15'), 'key_invalid_dv',
  'trocar uma letra do CNPJ muda o DV: as letras entram no cálculo');
select is(private.nfce_problem('35261112abc34501de35650010000502121476288322', '2026-10-01', '2027-02-28', '2026-11-15'), 'key_invalid_format',
  'letras minúsculas são recusadas');
select is(private.nfce_problem('3526111234567800019065001000050211147620913A', '2026-10-01', '2027-02-28', '2026-11-15'), 'key_invalid_format',
  'letra fora das posições 7 a 18 é recusada');
select is(private.nfce_problem('3526111234567800019065001000050211147620913', '2026-10-01', '2027-02-28', '2026-11-15'), 'key_invalid_format',
  'chave com 43 caracteres é recusada');
select is(private.nfce_problem(null, '2026-10-01', '2027-02-28', '2026-11-15'), 'key_invalid_format', 'chave nula é recusada');
-- Desde a regulamento_oficial (S-09), a NF-e (55) também vale (027 e 010); o CF-e SAT (59) continua recusado.
select is(private.nfce_problem(pg_temp.chave(current_setting('t.cnpj_num'), 50213, '2611', '35', '59'), '2026-10-01', '2027-02-28', '2026-11-15'),
  'key_invalid_model', 'CF-e SAT modelo 59 é recusado: só NFC-e (65) e NF-e (55)');
select is(private.nfce_problem(pg_temp.chave(current_setting('t.cnpj_num'), 50214, '2605'), '2026-10-01', '2027-02-28', '2026-11-15'),
  'key_out_of_period', 'cupom emitido antes do período é recusado');
select is(private.nfce_problem('35261112ABC34501DE35650010000502121476288322', '2026-12-01', '2027-02-28', '2026-12-15'), 'key_out_of_period',
  'o mesmo cupom fica fora se o período começar depois');
select is(private.nfce_problem('99261112345678000190650010000502151476525898', '2026-10-01', '2027-02-28', '2026-11-15'), 'key_invalid_uf',
  'código de UF inexistente é recusado');
select is(private.nfce_problem(pg_temp.chave(current_setting('t.cnpj_num'), 50216, '2613'), '2026-10-01', '2027-02-28', '2026-11-15'),
  'key_invalid_format', 'mês 13 é recusado');
-- AC-29: as chaves de teste antigas tinham CNPJ com DV inválido.
select is(
  array[private.nfce_problem('35261112345678000190650010000502111476209132', '2026-10-01', '2027-02-28', '2026-11-15'),
        private.nfce_problem('33261223456789000101650020000610001430590051', '2026-10-01', '2027-02-28', '2026-12-15'),
        private.nfce_problem('41261145678901000123650010000700011243379258', '2026-10-01', '2027-02-28', '2026-11-15')],
  array['key_invalid_cnpj', 'key_invalid_cnpj', 'key_invalid_cnpj'],
  'as chaves de teste antigas (CNPJ com DV inválido) passam a key_invalid_cnpj (AC-29)');
select is(private.nfce_problem('35261112ABC34501DE35650010000502121476288322', '2026-10-01', '2027-02-28', '2026-10-31'),
  'key_future_month', 'mês de emissão depois do mês de hoje (SP) é recusado');
select hasnt_function('private', 'nfce_problem', array['text', 'date', 'date'], 'a assinatura antiga, sem p_hoje, não existe');

-- =====================================================================================================================
-- Fotos: só o servidor registra, e o caminho vem do upload emitido
-- =====================================================================================================================
select throws_ok(
  format($$ select public.register_receipt_photo('aaaaaaaa-0000-4000-8000-0000000000c1', %L, %L, 1000, 100, 100,
                                                  repeat('a', 64), repeat('b', 64)) $$,
         current_setting('t.s_a'), current_setting('t.b1')),
  'P0002', 'upload_not_found', 'A não registra foto no upload de B (o caminho nunca vem de parâmetro)');

set local role service_role;
select lives_ok(
  format($$ select public.claim_upload('bbbbbbbb-0000-4000-8000-0000000000c2', %L,
              (public.issue_upload('bbbbbbbb-0000-4000-8000-0000000000c2', %L, %L, null) ->> 'id')::uuid) $$,
         current_setting('t.s_b'), current_setting('t.s_b'), current_setting('t.ip')),
  'o servidor (service_role) emite a URL e reserva o processamento');
reset role;

-- =====================================================================================================================
-- Como anônimo
-- =====================================================================================================================
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok(format($$ select public.check_receipt_key('aaaaaaaa-0000-4000-8000-0000000000c1', %L, %L) $$,
                        current_setting('t.s_a'), current_setting('t.k1')), '42501', null, 'anon não confere chave');
select throws_ok(format($$ select public.submit_receipt('aaaaaaaa-0000-4000-8000-0000000000c1', %L, %L, '[]', '{}', gen_random_uuid()) $$,
                        current_setting('t.s_a'), current_setting('t.k1')), '42501', null, 'anon não envia cupom');
select throws_ok($$ select id from public.receipts $$, '42501', null, 'anon não lê cupons');
reset role;

-- =====================================================================================================================
-- Como a participante A pela API (JWT): lê o que é dela, não chama as funções do servidor
-- =====================================================================================================================
select set_config('request.jwt.claims', format('{"sub":"aaaaaaaa-0000-4000-8000-0000000000c1","role":"authenticated","aal":"aal1","session_id":"%s"}',
                                               current_setting('t.s_a')), true);
set local role authenticated;
select throws_ok(
  format($$ select public.register_receipt_photo('aaaaaaaa-0000-4000-8000-0000000000c1', %L, %L, 1000, 100, 100, repeat('a', 64), repeat('b', 64)) $$,
         current_setting('t.s_a'), current_setting('t.a6')),
  '42501', null, 'participante não registra foto, nem com a própria sessão (não forja hash nem aparelho)');
select throws_ok(format($$ select public.check_receipt_key('aaaaaaaa-0000-4000-8000-0000000000c1', %L, %L) $$,
                        current_setting('t.s_a'), current_setting('t.k1')),
  '42501', null, 'participante não confere chave direto: só pelo servidor (D34)');
select throws_ok(format($$ select public.submit_receipt('aaaaaaaa-0000-4000-8000-0000000000c1', %L, %L, '[{"sku":"trad","qtd":1}]', array[%L]::uuid[], gen_random_uuid()) $$,
                        current_setting('t.s_a'), current_setting('t.k1'), current_setting('t.a1')),
  '42501', null, 'participante não envia cupom direto: só pelo servidor (D34)');
reset role;

-- =====================================================================================================================
-- A pelo servidor
-- =====================================================================================================================
-- Passo 1: conferir a chave.
set local role service_role;
select is(
  public.check_receipt_key('aaaaaaaa-0000-4000-8000-0000000000c1', current_setting('t.s_a')::uuid, current_setting('t.k1')),
  '{"ok": true, "loja": null, "cidade": null}'::jsonb,
  'chave inédita: aceita, com loja e cidade nulas sem nome conhecido (UF, CNPJ e mês saem da própria chave)');
reset role;
select is(
  public.check_receipt_key('aaaaaaaa-0000-4000-8000-0000000000c1', current_setting('t.s_a')::uuid,
                           left(current_setting('t.k1'), 43) || ((right(current_setting('t.k1'), 1)::integer + 1) % 10)::text)
    ->> 'motivo',
  'key_invalid_dv', 'chave com DV errado: recusa com o motivo');

-- Passo 4: enviar.
set local role service_role;
select is(
  public.submit_receipt('aaaaaaaa-0000-4000-8000-0000000000c1', current_setting('t.s_a')::uuid, current_setting('t.k1'),
                        '[{"sku":"trad","qtd":2},{"sku":"limao","qtd":1}]', array[current_setting('t.a1')::uuid], gen_random_uuid())
    - 'id' - 'prazo_ate',
  '{"ok": true, "pontos": 4}'::jsonb,
  'cupom enviado: 2 Tradicional (1 pt) + 1 Limão (2 pts) = 4 pontos em análise');
reset role;

select set_config('request.jwt.claims', format('{"sub":"aaaaaaaa-0000-4000-8000-0000000000c1","role":"authenticated","aal":"aal1","session_id":"%s"}',
                                               current_setting('t.s_a')), true);
set local role authenticated;
select results_eq(
  $$ select status, pontos_declarados, pontos_aprovados, uf, cnpj, emitido_aamm::text from public.receipts $$,
  format($$ values ('em_analise', 4, null::integer, 'SP', %L, %L) $$, current_setting('t.cnpj_num'),
         to_char(now() at time zone 'America/Sao_Paulo', 'YYMM')),
  'A vê o próprio cupom, em análise e sem pontos aprovados');
select results_eq(
  $$ select sku, qtd, pontos_unit, pontos from public.receipt_items order by sku $$,
  $$ values ('limao', 1, 2, 2), ('trad', 2, 1, 2) $$,
  'os itens guardam os pontos do produto no momento do envio');
select is((select count(*) from public.notifications where tipo = 'cupom_recebido'), 1::bigint, 'A recebe o aviso "Cupom recebido"');
reset role;

-- O cliente não escolhe pontos nem dono.
select is(
  (pg_temp.enviar('aaaaaaaa-0000-4000-8000-0000000000c1', current_setting('t.s_a')::uuid, current_setting('t.k2'),
                  '[{"sku":"trad","qtd":1,"pontos_unit":999,"pontos":999,"user_id":"bbbbbbbb-0000-4000-8000-0000000000c2"}]',
                  array[current_setting('t.a2')::uuid]) ->> 'pontos')::integer,
  1, 'pontos e dono enviados pelo cliente são ignorados (chave alfanumérica aceita no envio)');

-- Colunas internas e escrita direta.
select set_config('request.jwt.claims', format('{"sub":"aaaaaaaa-0000-4000-8000-0000000000c1","role":"authenticated","aal":"aal1","session_id":"%s"}',
                                               current_setting('t.s_a')), true);
set local role authenticated;
select throws_ok($$ select risk_score from public.receipts $$, '42501', null, 'A não lê o risco do próprio cupom');
select throws_ok($$ select signals, sinais from public.receipts $$, '42501', null, 'A não lê os sinais');
select throws_ok($$ select device_hash, ip_hash from public.receipts $$, '42501', null, 'A não lê aparelho e IP');
select throws_ok($$ select pagina_obrigatoria, pagina_motivos from public.receipts $$, '42501', null,
  'A não lê a página obrigatória nem os motivos (inclusive a amostra)');
select throws_ok($$ select reenvio_de, idem from public.receipts $$, '42501', null, 'A não lê as colunas internas do reenvio');
-- A situação na SEFAZ saiu na moderacao_v2 (P-060); no lugar dela, a moderação guarda a reserva e a página oficial.
select throws_ok($$ select claimed_by, claimed_at, disponivel_em, pagina_resultado, pagina_por from public.receipts $$, '42501', null,
  'A não lê a reserva, o adiamento nem o resultado da página oficial');
select throws_ok($$ select * from private.receipt_photos $$, '42501', null, 'A não lê a tabela de fotos');
select throws_ok($$ select * from private.uploads_emitidos $$, '42501', null, 'A não lê os uploads emitidos');
select throws_ok(
  $$ update public.receipts set status = 'aprovado', pontos_aprovados = 4, reviewed_at = now() $$,
  '42501', null, 'A não aprova o próprio cupom por UPDATE');
select throws_ok(
  format($$ insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados)
            values ('aaaaaaaa-0000-4000-8000-0000000000c1', %L, '23456789000A00', 'RJ', '2612', '002', '000061000', 999) $$,
         current_setting('t.k3')),
  '42501', null, 'A não cria cupom por INSERT direto');
select throws_ok($$ update public.receipt_items set qtd = 99 $$, '42501', null, 'A não altera itens por UPDATE');
reset role;

-- Chave repetida.
select is(
  pg_temp.enviar('aaaaaaaa-0000-4000-8000-0000000000c1', current_setting('t.s_a')::uuid, current_setting('t.k1'),
                 '[{"sku":"trad","qtd":1}]', array[current_setting('t.a3')::uuid]),
  '{"ok": false, "motivo": "key_already_used"}'::jsonb, 'a mesma chave não entra duas vezes');
select is(public.check_receipt_key('aaaaaaaa-0000-4000-8000-0000000000c1', current_setting('t.s_a')::uuid, current_setting('t.k1')),
  '{"ok": false, "motivo": "key_already_used"}'::jsonb,
  'conferir a chave já enviada: usada, sem dizer por quem (o reenvio é pelo protocolo)');

-- Fotos inválidas.
select throws_ok(
  format($$ select pg_temp.enviar('aaaaaaaa-0000-4000-8000-0000000000c1', %L, %L, '[{"sku":"trad","qtd":1}]', '{}') $$,
         current_setting('t.s_a'), current_setting('t.k3')),
  'P0001', 'photo_invalid', 'sem foto, não envia (foto obrigatória)');
select throws_ok(
  format($$ select pg_temp.enviar('aaaaaaaa-0000-4000-8000-0000000000c1', %L, %L, '[{"sku":"trad","qtd":1}]', array[%L]::uuid[]) $$,
         current_setting('t.s_a'), current_setting('t.k3'), current_setting('t.b1')),
  'P0001', 'photo_invalid', 'A não usa a foto de B');
select throws_ok(
  format($$ select pg_temp.enviar('aaaaaaaa-0000-4000-8000-0000000000c1', %L, %L, '[{"sku":"trad","qtd":1}]', array[%L]::uuid[]) $$,
         current_setting('t.s_a'), current_setting('t.k3'), current_setting('t.a1')),
  'P0001', 'photo_invalid', 'foto já usada em outro cupom é recusada');
select throws_ok(
  format($$ select pg_temp.enviar('aaaaaaaa-0000-4000-8000-0000000000c1', %L, %L, '[{"sku":"trad","qtd":1}]', array[%L, %L]::uuid[]) $$,
         current_setting('t.s_a'), current_setting('t.k3'), current_setting('t.a3'), current_setting('t.a4')),
  'P0001', 'photo_invalid', 'mais fotos do que o configurado é recusado');
select throws_ok(
  format($$ select pg_temp.enviar('aaaaaaaa-0000-4000-8000-0000000000c1', %L, %L, '[{"sku":"trad","qtd":1}]', array[gen_random_uuid()]) $$,
         current_setting('t.s_a'), current_setting('t.k3')),
  'P0001', 'photo_invalid', 'foto inexistente é recusada');

-- Itens inválidos.
create function pg_temp.itens_ruins(p_itens jsonb) returns jsonb language sql as $$
  select pg_temp.enviar('aaaaaaaa-0000-4000-8000-0000000000c1', current_setting('t.s_a')::uuid, current_setting('t.k3'),
                        p_itens, array[current_setting('t.a3')::uuid]);
$$;
select throws_ok($$ select pg_temp.itens_ruins('[]') $$, 'P0001', 'items_invalid', 'cupom sem itens é recusado');
select throws_ok($$ select pg_temp.itens_ruins('[{"sku":"trad","qtd":0}]') $$, 'P0001', 'items_invalid', 'quantidade zero é recusada');
select throws_ok($$ select pg_temp.itens_ruins('[{"sku":"trad","qtd":100}]') $$, 'P0001', 'items_invalid', 'quantidade acima de 99 é recusada');
select throws_ok($$ select pg_temp.itens_ruins('[{"sku":"trad","qtd":-5}]') $$, 'P0001', 'items_invalid', 'quantidade negativa é recusada');
select throws_ok($$ select pg_temp.itens_ruins('[{"sku":"trad","qtd":1.5}]') $$, 'P0001', 'items_invalid', 'quantidade decimal é recusada');
select throws_ok($$ select pg_temp.itens_ruins('[{"sku":"nao_existe","qtd":1}]') $$, 'P0001', 'items_invalid', 'produto desconhecido é recusado');
select throws_ok($$ select pg_temp.itens_ruins('[{"sku":"trad","qtd":1},{"sku":"trad","qtd":2}]') $$, 'P0001', 'items_invalid', 'produto repetido é recusado');
select throws_ok($$ select pg_temp.itens_ruins('[{"sku":"trad","qtd":"muitas"}]') $$, 'P0001', 'items_invalid', 'quantidade que não é número é recusada');
select throws_ok($$ select pg_temp.itens_ruins('{"sku":"trad","qtd":1}') $$, 'P0001', 'items_invalid', 'itens fora de uma lista são recusados');
select throws_ok($$ select pg_temp.itens_ruins('["trad"]') $$, 'P0001', 'items_invalid', 'item que não é objeto é recusado');
update public.products set ativo = false where sku = 'kids';
select throws_ok($$ select pg_temp.itens_ruins('[{"sku":"kids","qtd":1}]') $$, 'P0001', 'product_inactive',
  'produto que saiu da campanha é recusado com o motivo próprio');
update public.products set ativo = true where sku = 'kids';

-- Chave inválida no envio.
select throws_ok(
  format($$ select pg_temp.enviar('aaaaaaaa-0000-4000-8000-0000000000c1', %L, %L, '[{"sku":"trad","qtd":1}]', array[%L]::uuid[]) $$,
         current_setting('t.s_a'), left(current_setting('t.k3'), 43) || ((right(current_setting('t.k3'), 1)::integer + 1) % 10)::text,
         current_setting('t.a3')),
  'P0001', 'key_invalid_dv', 'envio com DV errado é recusado');
select throws_ok(
  format($$ select pg_temp.enviar('aaaaaaaa-0000-4000-8000-0000000000c1', %L, %L, '[{"sku":"trad","qtd":1}]', array[%L]::uuid[]) $$,
         current_setting('t.s_a'),
         pg_temp.chave(current_setting('t.cnpj_num'), 50299, to_char((now() at time zone 'America/Sao_Paulo') - interval '1 month', 'YYMM')),
         current_setting('t.a3')),
  'P0001', 'key_out_of_period', 'envio fora do período é recusado');
select throws_ok(
  format($$ select pg_temp.enviar('aaaaaaaa-0000-4000-8000-0000000000c1', %L, %L, '[{"sku":"trad","qtd":1}]', array[%L]::uuid[]) $$,
         current_setting('t.s_a'),
         pg_temp.chave(current_setting('t.cnpj_num'), 50298, to_char((now() at time zone 'America/Sao_Paulo') + interval '1 month', 'YYMM')),
         current_setting('t.a3')),
  'P0001', 'key_future_month', 'envio com mês de emissão no futuro é recusado');

-- O servidor não lê o QR da foto (S2): o cupom entra só com a foto.
select is(
  pg_temp.enviar('aaaaaaaa-0000-4000-8000-0000000000c1', current_setting('t.s_a')::uuid, current_setting('t.k3'),
                 '[{"sku":"fardo","qtd":1}]', array[current_setting('t.a3')::uuid]) ->> 'pontos',
  '6', 'cupom entra com a foto, sem leitura do QR no servidor (1 fardo = 6 pontos)');

-- O que ficou gravado, visto pelo banco.
select results_eq(
  $$ select r.access_key::text, f.qr_lido::text, f.qr_confere, f.ordem::integer
       from private.receipt_photos f join public.receipts r on r.id = f.receipt_id
      where r.user_id = 'aaaaaaaa-0000-4000-8000-0000000000c1' order by r.id $$,
  format($$ values (%L, null::text, null::text, 1), (%L, null, null, 1), (%L, null, null, 1) $$,
         current_setting('t.k1'), current_setting('t.k2'), current_setting('t.k3')),
  'fotos ligadas aos cupons, na ordem, sem QR lido nem "confere" (S2)');
select results_eq(
  format($$ select serie, numero, device_hash, qr_url, qr_versao::integer from public.receipts where access_key = %L $$, current_setting('t.k1')),
  $$ values ('001', '000050211', encode(extensions.digest('aaaaaaaa-0000-4000-8000-0000000000c1', 'sha256'), 'hex'), null::text, null::integer) $$,
  'série e número saem da chave; aparelho vem do upload emitido; a URL do QR nunca é guardada');
select is((select count(*) from private.devices where user_id = 'aaaaaaaa-0000-4000-8000-0000000000c1'), 1::bigint,
  'o aparelho fica associado à conta');
select is(
  (select count(*) from private.stores
    where cnpj in (current_setting('t.cnpj_num'), current_setting('t.cnpj_alfa'), substr(current_setting('t.k3'), 7, 14))),
  3::bigint, 'as 3 lojas entram na fila do job de nomes');
select results_eq(
  $$ select resultado, count(*)::integer from private.key_attempts
      where user_id = 'aaaaaaaa-0000-4000-8000-0000000000c1' group by 1 order by 1 $$,
  $$ values ('duplicada', 2), ('invalida', 1) $$,
  'as tentativas com chave repetida ou inválida ficam registradas');
select is((select count(*) from public.audit_log
            where acao = 'cupom_recebido' and at = now() and actor = 'aaaaaaaa-0000-4000-8000-0000000000c1'), 3::bigint,
  'cada cupom recebido vai para a auditoria, com a participante como autora');

-- Pontos congelados: mudar o valor do produto não altera cupom já enviado.
update public.products set pontos = 5 where sku = 'limao';
select is(
  (select pontos_unit from public.receipt_items i join public.receipts r on r.id = i.receipt_id
    where r.access_key = current_setting('t.k1') and i.sku = 'limao'),
  2, 'o Limão do cupom antigo continua valendo 2 pontos (D14)');

-- =====================================================================================================================
-- Como a participante B
-- =====================================================================================================================
select set_config('request.jwt.claims', format('{"sub":"bbbbbbbb-0000-4000-8000-0000000000c2","role":"authenticated","aal":"aal1","session_id":"%s"}',
                                               current_setting('t.s_b')), true);
set local role authenticated;
select is_empty($$ select 1 from public.receipts $$, 'B não vê os cupons de A');
select is_empty($$ select 1 from public.receipt_items $$, 'B não vê os itens de A');
reset role;
select is(public.check_receipt_key('bbbbbbbb-0000-4000-8000-0000000000c2', current_setting('t.s_b')::uuid, current_setting('t.k1')),
  '{"ok": false, "motivo": "key_already_used"}'::jsonb, 'B confere a chave de A: já usada (a mesma resposta de sempre)');
select is(
  pg_temp.enviar('bbbbbbbb-0000-4000-8000-0000000000c2', current_setting('t.s_b')::uuid, current_setting('t.k1'),
                 '[{"sku":"trad","qtd":1}]', array[current_setting('t.b1')::uuid]),
  '{"ok": false, "motivo": "key_already_used"}'::jsonb, 'B não envia a chave de A');
select is((select count(*) from private.key_attempts where user_id = 'bbbbbbbb-0000-4000-8000-0000000000c2' and resultado = 'duplicada'),
  2::bigint, 'as tentativas de B com a chave de A ficam registradas (sinal "chave já tentada por outra conta")');
select is((select f.receipt_id from private.receipt_photos f join private.uploads_emitidos u on u.photo_id = f.id
            where u.id = current_setting('t.b1')::uuid), null, 'a foto de B continua sem cupom');
select throws_ok(
  format($$ select public.check_receipt_key('aaaaaaaa-0000-4000-8000-0000000000c1', %L, %L) $$, current_setting('t.s_b'), current_setting('t.k1')),
  '28000', 'not_authenticated', 'a sessão de B não serve para A');

-- =====================================================================================================================
-- Chave de cupom reprovado: só o reenvio pelo protocolo a reaproveita (S5)
-- =====================================================================================================================
update public.receipts
   set status = 'reprovado', rejection_reason_id = 1, reviewed_at = now(), bloqueia_chave = false
 where access_key = current_setting('t.k2');
select is(
  pg_temp.enviar('bbbbbbbb-0000-4000-8000-0000000000c2', current_setting('t.s_b')::uuid, current_setting('t.k2'),
                 '[{"sku":"trad","qtd":1}]', array[current_setting('t.b1')::uuid]) ->> 'motivo',
  'key_already_used', 'outra conta não reaproveita a chave de um cupom reprovado');
select is(
  pg_temp.enviar('aaaaaaaa-0000-4000-8000-0000000000c1', current_setting('t.s_a')::uuid, current_setting('t.k2'),
                 '[{"sku":"trad","qtd":1}]', array[current_setting('t.a4')::uuid]) ->> 'motivo',
  'key_already_used', 'nem a própria dona envia de novo pela chave: o reenvio é pelo protocolo');
select is(
  (public.resubmit_receipt('aaaaaaaa-0000-4000-8000-0000000000c1', current_setting('t.s_a')::uuid,
                           (select id from public.receipts where access_key = current_setting('t.k2') and status = 'reprovado'),
                           array[current_setting('t.a4')::uuid], gen_random_uuid()) ->> 'ok'),
  'true', 'a dona reenvia pelo protocolo, com foto nova, depois de "foto ilegível"');

-- =====================================================================================================================
-- Conta bloqueada, pausa e teto
-- =====================================================================================================================
select throws_ok(
  format($$ select pg_temp.enviar('cccccccc-0000-4000-8000-0000000000c3', %L, %L, '[{"sku":"trad","qtd":1}]', array[%L]::uuid[]) $$,
         current_setting('t.s_x'), current_setting('t.kd1'), current_setting('t.x1')),
  '42501', 'account_blocked', 'conta bloqueada não envia cupom');

update public.settings set valor = 'true' where chave = 'modo_instabilidade';
update public.settings set valor = '3' where chave = 'max_pontos_cupom';
select throws_ok(
  format($$ select pg_temp.enviar('dddddddd-0000-4000-8000-0000000000c4', %L, %L, '[{"sku":"trad","qtd":1}]', array[%L]::uuid[]) $$,
         current_setting('t.s_d'), current_setting('t.kd1'), current_setting('t.d1')),
  'P0001', 'service_paused', 'com o modo instabilidade ligado, o envio fica pausado');
update public.settings set valor = 'false' where chave = 'modo_instabilidade';

-- =====================================================================================================================
-- Limite de cupons por dia (D), com max_cupons_dia = 5 neste arquivo
-- =====================================================================================================================
create function pg_temp.envio_d(n integer) returns jsonb language sql as $$
  select pg_temp.enviar('dddddddd-0000-4000-8000-0000000000c4', current_setting('t.s_d')::uuid, current_setting('t.kd' || n),
                        case when n = 1 then '[{"sku":"fardo","qtd":1}]'::jsonb else '[{"sku":"trad","qtd":1}]'::jsonb end,
                        array[current_setting('t.d' || n)::uuid]);
$$;
select is((pg_temp.envio_d(1) ->> 'pontos')::integer, 3, 'com teto de 3 pontos por cupom, um fardo (6) entra como 3');
select is(pg_temp.envio_d(2) ->> 'ok', 'true', '2º cupom do dia');
select is(pg_temp.envio_d(3) ->> 'ok', 'true', '3º cupom do dia');
select is(pg_temp.envio_d(4) ->> 'ok', 'true', '4º cupom do dia');
select is(pg_temp.envio_d(5) ->> 'ok', 'true', '5º cupom do dia');
select throws_ok($$ select pg_temp.envio_d(6) $$, 'P0001', 'daily_limit', 'o 6º cupom do dia é recusado');

-- Os cupons de ontem (fuso de São Paulo) não contam para hoje.
update public.receipts
   set created_at = (date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo') - interval '1 second'
 where user_id = 'dddddddd-0000-4000-8000-0000000000c4';
select is(pg_temp.envio_d(6) ->> 'ok', 'true', 'virou o dia em São Paulo: o limite recomeça');

-- =====================================================================================================================
-- Limite de conferências de chave (R): 30 por hora, recusa devolvida e contada
-- =====================================================================================================================
select is(
  (select count(*) from generate_series(1, 30) as n
    where public.check_receipt_key('eeeeeeee-0000-4000-8000-0000000000c5', current_setting('t.s_e')::uuid, current_setting('t.kr'))
            ->> 'motivo' is distinct from 'rate_limited'),
  30::bigint, 'as 30 primeiras conferências da hora são atendidas');
select is(public.check_receipt_key('eeeeeeee-0000-4000-8000-0000000000c5', current_setting('t.s_e')::uuid, current_setting('t.kr')) ->> 'motivo',
  'rate_limited', 'a 31ª conferência é recusada (contra varredura de chaves)');
select ok(
  (public.check_receipt_key('eeeeeeee-0000-4000-8000-0000000000c5', current_setting('t.s_e')::uuid, current_setting('t.kr')) ->> 'aguarde_s')::integer
    between 0 and 3600,
  'a recusa por limite diz quantos segundos faltam para a janela virar');

-- =====================================================================================================================
-- Regras gravadas no banco, mesmo para o dono
-- =====================================================================================================================
select throws_ok(
  format($$ insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados)
            values ('bbbbbbbb-0000-4000-8000-0000000000c2', %L, %L, 'SP', '2611', '001', '000050211', 1) $$,
         current_setting('t.k1'), current_setting('t.cnpj_num')),
  '23505', null, 'o índice único impede a mesma chave em dois cupons que a bloqueiam');
select throws_ok(
  format($$ update public.receipts set status = 'aprovado', pontos_aprovados = 5, reviewed_at = now() where access_key = %L $$,
         current_setting('t.k1')),
  '23514', null, 'o banco recusa aprovar mais pontos do que o declarado (correção só para menos)');
select throws_ok(
  format($$ update public.receipts set status = 'reprovado' where access_key = %L $$, current_setting('t.k1')),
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
