-- regulamento_oficial (S-09, frente R1; regulamento "Baly Energia Boa Sempre Volta"): catálogo do Anexo I com os pontos
-- da cláusula 6.2, período de compras e fim do cadastro (4.1, 12.6), NF-e modelo 55 (3.1), recusa do envio no teto de
-- 200 pontos por CPF (6.6), regras públicas e a página oficial da NF-e na moderação.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(41);

-- =====================================================================================================================
-- Configurações do regulamento (antes de qualquer ajuste deste arquivo)
-- =====================================================================================================================
select results_eq(
  $$ select chave::text, valor, so_migracao from public.settings
      where chave in ('compras_inicio', 'compras_fim', 'cadastro_fim', 'max_pontos_cpf', 'versao_regulamento',
                      'consulta_nfe_url', 'max_cupons_dia')
      order by chave $$,
  $$ values ('cadastro_fim', '"2027-02-28T23:59:59-03:00"'::jsonb, true),
            ('compras_fim', '"2027-02-28"'::jsonb, true),
            ('compras_inicio', '"2026-11-05"'::jsonb, true),
            ('consulta_nfe_url',
             '"https://www.nfe.fazenda.gov.br/portal/consultaRecaptcha.aspx?tipoConsulta=resumo&tipoConteudo=7PhJ+gAVw2g="'::jsonb, true),
            ('max_cupons_dia', '100'::jsonb, true),
            ('max_pontos_cpf', '200'::jsonb, true),
            ('versao_regulamento', '"2026-11-05"'::jsonb, true) $$,
  'período (4.1), fim do cadastro em São Paulo (12.6), teto por CPF (6.6), limite diário só contra abuso (100), '
  'versão do regulamento e página da NF-e, todos só por migração');
select is((select valor #>> '{}' from public.settings where chave = 'cadastro_fim')::timestamptz,
  timestamptz '2027-03-01 02:59:59+00', 'cadastro_fim é 28/02/2027 23:59:59 no horário de Brasília');
select throws_ok($$ update public.settings set valor = '"28/02/2027"' where chave = 'cadastro_fim' $$, '23514', null,
  'cadastro_fim fora do formato (data e hora com fuso) é recusado');
select throws_ok($$ update public.settings set valor = '"http://www.nfe.fazenda.gov.br/portal"' where chave = 'consulta_nfe_url' $$,
  '23514', null, 'página da NF-e sem https é recusada');
select throws_ok($$ update public.settings set valor = '200.5' where chave = 'max_pontos_cpf' $$, '23514', null,
  'teto por CPF decimal é recusado');

-- =====================================================================================================================
-- Catálogo do Anexo I (6.1, 6.2, 6.7, 6.8; Anexo I §1 a §6)
-- =====================================================================================================================
-- O Anexo I como está no PDF (produto → apresentações), mais a resposta da Promotora em 04/11/2026: Limão com açúcar
-- só em 2 L (3 pontos) e o Kids em duas entradas (demais sabores 2, Limão 3), na embalagem do Kids provisório.
-- S-17 (embalagem_produto, 26/11): o Kids passou a 220 ml, como vem no cupom (decisão do responsável).
create temp table anexo_i (produto text, apresentacoes text[]) on commit drop;
insert into anexo_i values
  ('Baly Tradicional', '{250 ml,473 ml,2 L}'), ('Baly Tropical', '{250 ml,473 ml,2 L}'),
  ('Baly Maçã Verde', '{250 ml,473 ml,2 L}'), ('Baly Melancia', '{250 ml,473 ml,2 L}'),
  ('Baly Morango e Pêssego', '{250 ml,473 ml,2 L}'), ('Baly Coco e Açaí', '{250 ml,473 ml,2 L}'),
  ('Baly Tadaly', '{473 ml,2 L}'), ('Baly Uva Verde', '{250 ml,473 ml,2 L}'),
  ('Baly Abacaxi com Hortelã', '{250 ml,473 ml,2 L}'), ('Baly Amora com Hortelã', '{473 ml}'),
  ('Baly Freegells', '{473 ml}'), ('Baly Summer Loko', '{473 ml}'), ('Baly Celebre Floripa', '{250 ml}'),
  ('Baly Celebre Champanhe', '{250 ml}'), ('Baly Celebre Caipirinha', '{250 ml}'), ('Baly Redragon', '{473 ml}'),
  ('Baly Tradicional Sem Açúcar', '{250 ml,473 ml,1 L,2 L}'), ('Baly Tropical Sem Açúcar', '{250 ml,473 ml,1 L}'),
  ('Baly Maçã Verde Sem Açúcar', '{250 ml,473 ml,1 L}'), ('Baly Melancia Sem Açúcar', '{250 ml,473 ml,1 L}'),
  ('Baly Morango e Pêssego Sem Açúcar', '{250 ml,473 ml,1 L}'), ('Baly Coco e Açaí Sem Açúcar', '{250 ml,473 ml,1 L}'),
  ('Baly Uva Verde Sem Açúcar', '{250 ml,473 ml,1 L}'), ('Baly Abacaxi com Hortelã Sem Açúcar', '{250 ml,473 ml,1 L}'),
  ('Baly Amora com Hortelã Sem Açúcar', '{250 ml,473 ml}'), ('Baly Summer Loko Sem Açúcar', '{250 ml,473 ml,1 L}'),
  ('Baly Limão Sem Açúcar', '{250 ml,473 ml,1 L}'), ('Baly Jabuticaba Sem Açúcar', '{250 ml,473 ml,1 L}'),
  ('Baly Bergamota Sem Açúcar', '{250 ml,473 ml,1 L}'), ('Baly Cereja Sem Açúcar', '{250 ml,473 ml,1 L,2 L}'),
  ('Baly Pro Tropical', '{250 ml}'), ('Baly Pro Morango e Pêssego', '{250 ml}'), ('Baly Pro Banana', '{250 ml}'),
  ('Baly Free Tradicional', '{473 ml}'), ('Baly Free Maçã Verde', '{473 ml}'),
  ('Baly Limão', '{2 L}'), ('Baly Kids (demais sabores)', '{220 ml}'), ('Baly Kids Limão', '{220 ml}');

select is((select count(*) from anexo_i a cross join unnest(a.apresentacoes)), 84::bigint,
  'as 81 apresentações do Anexo I e as 3 da resposta da Promotora');
-- Menos as 9 apresentações que não existem no mercado, desativadas pela `catalogo_fora_de_linha` (P-257, 07/11).
select set_eq(
  $$ select nome, embalagem from public.products where ativo $$,
  $$ select a.produto, e from anexo_i a cross join unnest(a.apresentacoes) as e
     except values ('Baly Abacaxi com Hortelã Sem Açúcar', '250 ml'), ('Baly Abacaxi com Hortelã Sem Açúcar', '1 L'),
                   ('Baly Limão Sem Açúcar', '250 ml'), ('Baly Limão Sem Açúcar', '1 L'),
                   ('Baly Jabuticaba Sem Açúcar', '250 ml'), ('Baly Jabuticaba Sem Açúcar', '1 L'),
                   ('Baly Bergamota Sem Açúcar', '250 ml'), ('Baly Bergamota Sem Açúcar', '1 L'),
                   ('Baly Summer Loko Sem Açúcar', '250 ml') $$,
  'produtos ativos = as apresentações do Anexo I e da resposta da Promotora, menos as 9 fora de linha (nada fora '
  'pontua, 6.8)');
-- Regra 6.2 com as exceções do Anexo I §6.2 a §6.4 e a resposta da Promotora: Pro, Free e Kids 2; Tradicional (com ou
-- sem açúcar), Limão (com ou sem açúcar) e Kids Limão 3; outros sabores 1 em 1 L e 2 L e 2 em lata.
select is_empty(
  $$ select sku, nome, embalagem, pontos from public.products
      where ativo
        and pontos <> case when nome like 'Baly Tradicional%' or nome like 'Baly Limão%' or nome = 'Baly Kids Limão' then 3
                           when nome like 'Baly Pro %' or nome like 'Baly Free %' or nome like 'Baly Kids %' then 2
                           when embalagem in ('1 L', '2 L') then 1
                           else 2 end $$,
  'pontos por unidade pela regra 6.2 e pelo Anexo I §6.2 a §6.4 (Free Tradicional 473 ml = 2)');
select results_eq(
  $$ select sku::text, pontos from public.products
      where sku in ('trad_473', 'trad_sa_2l', 'limao_sa_473', 'limao_2l', 'melancia_473', 'trop_2l', 'cereja_sa_2l',
                    'free_trad_473', 'pro_banana_250', 'celebre_floripa_250', 'kids_sabores_200', 'kids_limao_200')
      order by sku $$,
  $$ values ('celebre_floripa_250', 2), ('cereja_sa_2l', 1), ('free_trad_473', 2), ('kids_limao_200', 3),
            ('kids_sabores_200', 2), ('limao_2l', 3), ('limao_sa_473', 3), ('melancia_473', 2), ('pro_banana_250', 2),
            ('trad_473', 3), ('trad_sa_2l', 3), ('trop_2l', 1) $$,
  'SKUs estáveis e legíveis (sabor, _sa, tamanho), com os pontos do regulamento');
select results_eq(
  $$ select count(*) filter (where ativo), count(*) from public.products
      where sku in ('trad', 'trad2', 'trop', 'limao', 'mel', 'cer', 'zero', 'kids', 'fardo') $$,
  $$ values (0::bigint, 9::bigint) $$,
  'os 9 SKUs provisórios ficam inativos (não apagados: há cupons de teste com eles)');
select is_empty($$ select sku from public.products where acelerador $$, 'nenhum produto acelerador (o regulamento não tem)');
select is_empty(
  $$ select sku from public.products where ativo and (nome ~* 'fardo' or embalagem ~ '×') $$,
  'sem fardo (pontos por unidade, 6.3)');
-- Ordem: Tradicionais → Sem Açúcar → Pro → Free → Kids, sem empate.
select is_empty(
  $$ select sku from (select sku, linha, lag(linha) over (order by ordem) as antes
                        from (select sku, ordem,
                                     case when nome like 'Baly Pro %' then 3 when nome like 'Baly Free %' then 4
                                          when nome like 'Baly Kids %' then 5
                                          when nome like '% Sem Açúcar' then 2 else 1 end as linha
                                from public.products where ativo) p) x
      where linha < antes $$,
  'a ordem agrupa por linha: Tradicionais, Sem Açúcar, Pro, Free e Kids');
select is((select count(distinct ordem) = count(*) from public.products where ativo), true, 'ordem sem empate entre os ativos');

-- =====================================================================================================================
-- Montagem dos fluxos: período do mês corrente até 2099 (os testes não dependem do dia em que rodam)
-- =====================================================================================================================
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
-- cUF(2) AAMM(4) CNPJ(14) modelo(2) série(3) número(9) tpEmis(1) código(8) DV(1); AAMM do mês corrente de SP.
create function pg_temp.chave(p_base text, p_numero integer, p_modelo text default '65', p_tpemis text default '1')
returns text language sql as $$
  select x.b || pg_temp.mod11(x.b)::text
    from (select '35' || to_char(now() at time zone 'America/Sao_Paulo', 'YYMM') || pg_temp.cnpj(p_base) || p_modelo
                 || '001' || lpad(p_numero::text, 9, '0') || p_tpemis || '12345678' as b) x;
$$;

update public.settings
   set valor = to_jsonb(to_char(date_trunc('month', now() at time zone 'America/Sao_Paulo'), 'YYYY-MM-DD'))
 where chave = 'compras_inicio';
update public.settings set valor = '"2099-12-31"' where chave = 'compras_fim';
update public.settings set valor = '0' where chave = 'amostra_pagina_chance';
select set_config('t.ip', encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex'), true);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('27000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create temp table sessoes (uid uuid primary key, sid uuid not null) on commit drop;
create function pg_temp.participante(n integer) returns void language plpgsql as $$
begin
  insert into auth.users (id, email) values (pg_temp.u(n), pg_temp.u(n)::text || '@teste.local') on conflict (id) do nothing;
  insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem, created_at)
  values (pg_temp.u(n), 'Pessoa Regulamento', encode(extensions.digest(pg_temp.u(n)::text, 'sha256'), 'hex'),
          'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste', now() - interval '30 days');
  insert into pg_temp.sessoes values (pg_temp.u(n), tests.sessao(pg_temp.u(n)));
end $$;
create function pg_temp.sid(n integer) returns uuid language sql as $$ select s.sid from pg_temp.sessoes s where s.uid = pg_temp.u(n) $$;
-- Foto pelo caminho do servidor (emitir → reservar → registrar); devolve o foto_id (uuid do upload).
create function pg_temp.foto(n integer) returns uuid language plpgsql as $$
declare
  v_r  jsonb;
  v_id uuid;
begin
  v_r := public.issue_upload(pg_temp.u(n), pg_temp.sid(n), current_setting('t.ip'), null);
  v_id := (v_r ->> 'id')::uuid;
  if v_id is null then
    raise exception 'upload recusado na montagem: %', v_r;
  end if;
  perform public.claim_upload(pg_temp.u(n), pg_temp.sid(n), v_id);
  perform public.register_receipt_photo(pg_temp.u(n), pg_temp.sid(n), v_id, 400000, 1500, 2000,
                                        encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex'),
                                        encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex'));
  return v_id;
end $$;
create function pg_temp.enviar(n integer, p_chave text, p_idem uuid default null,
                               p_itens jsonb default '[{"sku":"trad_473","qtd":1},{"sku":"melancia_473","qtd":2}]')
returns jsonb language sql as $$
  select public.submit_receipt(pg_temp.u(n), pg_temp.sid(n), p_chave, p_itens, array[pg_temp.foto(n)],
                               coalesce(p_idem, gen_random_uuid()));
$$;
-- Pontos aprovados (livro-razão) sem passar pela moderação: um cupom aprovado com o crédito.
create function pg_temp.creditar(n integer, p_pontos integer, p_numero integer) returns void language plpgsql as $$
declare
  v_id bigint;
begin
  insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados, status,
                               pontos_aprovados, reviewed_at)
  values (pg_temp.u(n), pg_temp.chave('27CREDITO000', p_numero), pg_temp.cnpj('27CREDITO000'), 'SP',
          to_char(now() at time zone 'America/Sao_Paulo', 'YYMM'), '001', lpad(p_numero::text, 9, '0'), p_pontos,
          'aprovado', p_pontos, now())
  returning id into v_id;
  insert into public.points_ledger (user_id, tipo, valor, receipt_id) values (pg_temp.u(n), 'credito_cupom', p_pontos, v_id);
end $$;

select pg_temp.participante(1);  -- envia NF-e e NFC-e
select pg_temp.participante(2);  -- 200 pontos aprovados (no teto)
select pg_temp.participante(3);  -- 199 pontos aprovados (abaixo do teto)
select pg_temp.participante(4);  -- tem um cupom reprovado por foto ilegível (reenvio depois do prazo)
select pg_temp.participante(5);  -- nenhum cupom (depois do prazo)
select pg_temp.creditar(2, 120, 270000001);
select pg_temp.creditar(2, 80, 270000002);
select pg_temp.creditar(3, 199, 270000003);

-- =====================================================================================================================
-- NF-e modelo 55 (3.1): conferida e enviada como a NFC-e; QR continua só da NFC-e (no aparelho)
-- =====================================================================================================================
select is(public.check_receipt_key(pg_temp.u(1), pg_temp.sid(1), pg_temp.chave('27NFE0000001', 270000010, '55', '1')) ->> 'ok',
  'true', 'chave de NF-e (modelo 55, emissão normal) é aceita');
select is(public.check_receipt_key(pg_temp.u(1), pg_temp.sid(1), pg_temp.chave('27NFE0000001', 270000011, '55', '6')) ->> 'ok',
  'true', 'NF-e em contingência SVC-AN (tpEmis 6) é aceita');
select is(public.check_receipt_key(pg_temp.u(1), pg_temp.sid(1), pg_temp.chave('27NFE0000001', 270000012, '55', '9')),
  '{"ok": false, "motivo": "key_invalid_tpemis"}'::jsonb, 'NF-e com tpEmis 9 (só da NFC-e off-line) é recusada');
select is(public.check_receipt_key(pg_temp.u(1), pg_temp.sid(1), pg_temp.chave('27NFCE000001', 270000013, '65', '4')) ->> 'ok',
  'true', 'NFC-e em contingência EPEC (tpEmis 4, a critério da UF) é aceita');
select is(public.check_receipt_key(pg_temp.u(1), pg_temp.sid(1), pg_temp.chave('27NFE0000001', 270000014, '57', '1')),
  '{"ok": false, "motivo": "key_invalid_model"}'::jsonb, 'CT-e (modelo 57) continua recusado');

select set_config('t.k_nfe', pg_temp.chave('27NFE0000001', 270000020, '55', '1'), true);
select set_config('t.r_nfe', pg_temp.enviar(1, current_setting('t.k_nfe'))::text, true);
select is(current_setting('t.r_nfe')::jsonb - 'id' - 'prazo_ate', '{"ok": true, "pontos": 7}'::jsonb,
  'NF-e enviada: 1 Tradicional 473 ml (3) + 2 Melancia 473 ml (2 cada) = 7 pontos');
select results_eq(
  $$ select substr(r.access_key, 21, 2), r.status, r.pontos_declarados from public.receipts r
      where r.id = (current_setting('t.r_nfe')::jsonb ->> 'id')::bigint $$,
  $$ values ('55', 'em_analise', 7) $$,
  'o cupom da NF-e entra na fila como qualquer outro');
select set_config('t.r_nfce', pg_temp.enviar(1, pg_temp.chave('27NFCE000001', 270000021))::text, true);

-- =====================================================================================================================
-- Teto de 200 pontos por CPF, lado do envio (6.6, 7.1): recusa devolvida quando o aprovado já chegou a 200
-- =====================================================================================================================
select is(public.check_receipt_key(pg_temp.u(2), pg_temp.sid(2), pg_temp.chave('27TETO000001', 270000030)),
  '{"ok": false, "motivo": "limite_campanha"}'::jsonb, 'com 200 pontos aprovados, a conferência da chave é recusada');
select is(pg_temp.enviar(2, pg_temp.chave('27TETO000001', 270000031)),
  '{"ok": false, "motivo": "limite_campanha"}'::jsonb, 'com 200 pontos aprovados, o envio é recusado (devolvido)');
select is_empty($$ select 1 from public.receipts where user_id = pg_temp.u(2) and status = 'em_analise' $$,
  'o envio recusado no teto não grava cupom');
select is(public.check_receipt_key(pg_temp.u(3), pg_temp.sid(3), pg_temp.chave('27TETO000001', 270000032)) ->> 'ok', 'true',
  'com 199 pontos, a chave ainda é aceita');
select is(pg_temp.enviar(3, pg_temp.chave('27TETO000001', 270000033)) ->> 'ok', 'true',
  'com 199 pontos, o envio ainda é aceito (o crédito acima de 200 é limitado na aprovação)');
-- Pontos em análise não contam: só o aprovado (o participante 1 tem 2 cupons em análise e nenhum aprovado).
select is(public.check_receipt_key(pg_temp.u(1), pg_temp.sid(1), pg_temp.chave('27TETO000001', 270000034)) ->> 'ok', 'true',
  'pontos em análise não contam para o teto');

-- =====================================================================================================================
-- Regras públicas (S-05 item 1 + S-09 item 5)
-- =====================================================================================================================
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select set_config('t.regras', public.regras_publicas()::text, true);
reset role;
select results_eq(
  $$ select r -> 'cadastro_fim', r -> 'max_pontos_cpf', r -> 'modelos_aceitos'
       from (select current_setting('t.regras')::jsonb as r) x $$,
  $$ values ('"2027-02-28T23:59:59-03:00"'::jsonb, '200'::jsonb, '["nfce", "nfe"]'::jsonb) $$,
  'regras públicas trazem o fim do cadastro, o teto por CPF e os modelos aceitos');

-- =====================================================================================================================
-- Moderação: o modelo e a página oficial certa (NF-e → Portal Nacional; NFC-e → consulta da UF)
-- =====================================================================================================================
insert into auth.users (id, email) values (pg_temp.u(9), 'reg-auditor@teste.local');
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em) values (pg_temp.u(9), 'auditor', 'Auditor Reg', 'teste', now());
insert into pg_temp.sessoes values (pg_temp.u(9), tests.sessao(pg_temp.u(9), 'aal2', interval '0', true));
update public.receipts set claimed_by = pg_temp.u(9), claimed_at = now(), claimed_until = now() + interval '10 minutes'
 where id in ((current_setting('t.r_nfe')::jsonb ->> 'id')::bigint, (current_setting('t.r_nfce')::jsonb ->> 'id')::bigint);
select results_eq(
  format($$ select x ->> 'modelo', x #>> '{pagina,url}' from (select public.receipt_for_review(%L, %L, %s) as x) y $$,
         pg_temp.u(9), pg_temp.sid(9), current_setting('t.r_nfe')::jsonb ->> 'id'),
  $$ values ('nfe', 'https://www.nfe.fazenda.gov.br/portal/consultaRecaptcha.aspx?tipoConsulta=resumo&tipoConteudo=7PhJ+gAVw2g=') $$,
  'NF-e na moderação: modelo nfe e a consulta do Portal Nacional da NF-e');
select results_eq(
  format($$ select x ->> 'modelo', x #>> '{pagina,url}' from (select public.receipt_for_review(%L, %L, %s) as x) y $$,
         pg_temp.u(9), pg_temp.sid(9), current_setting('t.r_nfce')::jsonb ->> 'id'),
  $$ select 'nfce', (select url from private.consulta_uf where uf = 'SP') $$,
  'NFC-e na moderação: modelo nfce e a página da UF, como antes');

-- =====================================================================================================================
-- Fim do cadastro (4.2, 12.6): recusa devolvida em chave, URL de foto e envio; reenvio por foto ilegível continua
-- =====================================================================================================================
-- Antes do prazo: o participante 4 envia um cupom, que é reprovado por foto ilegível (permite reenvio).
select set_config('t.idem_4', gen_random_uuid()::text, true);
select set_config('t.r_4', pg_temp.enviar(4, pg_temp.chave('27PRAZO00001', 270000040), current_setting('t.idem_4')::uuid) ->> 'id', true);
update public.receipts
   set status = 'reprovado', reviewed_at = now(), bloqueia_chave = false,
       rejection_reason_id = (select m.id from public.rejection_reasons m where m.permite_reenvio and m.texto like 'Foto ilegível%')
 where id = current_setting('t.r_4')::bigint;

update public.settings
   set valor = to_jsonb(to_char((now() - interval '1 second') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
 where chave = 'cadastro_fim';
select is(private.cadastro_encerrado(), true, 'cadastro_fim no passado: cadastro encerrado');

select is(public.check_receipt_key(pg_temp.u(5), pg_temp.sid(5), pg_temp.chave('27PRAZO00001', 270000041)),
  '{"ok": false, "motivo": "cadastro_encerrado"}'::jsonb, 'depois do prazo, a conferência da chave é recusada');
select is_empty($$ select 1 from private.key_attempts where user_id = pg_temp.u(5) $$,
  'a recusa por prazo não registra tentativa de chave');
select is(public.issue_upload(pg_temp.u(5), pg_temp.sid(5), current_setting('t.ip'), null),
  '{"ok": false, "motivo": "cadastro_encerrado"}'::jsonb, 'depois do prazo, sem cupom para reenviar, não há URL de foto');
select is_empty($$ select 1 from private.uploads_emitidos where user_id = pg_temp.u(5) $$,
  'a recusa por prazo não emite upload');
select is(public.submit_receipt(pg_temp.u(5), pg_temp.sid(5), pg_temp.chave('27PRAZO00001', 270000042),
                                '[{"sku":"trad_473","qtd":1}]', array[gen_random_uuid()], gen_random_uuid()),
  '{"ok": false, "motivo": "cadastro_encerrado"}'::jsonb, 'depois do prazo, o envio é recusado (devolvido)');
select is_empty($$ select 1 from public.receipts where user_id = pg_temp.u(5) $$, 'a recusa por prazo não grava cupom');
select is(public.submit_receipt(pg_temp.u(4), pg_temp.sid(4), pg_temp.chave('27PRAZO00001', 270000040),
                                '[{"sku":"trad_473","qtd":1},{"sku":"melancia_473","qtd":2}]', array[gen_random_uuid()],
                                current_setting('t.idem_4')::uuid) ->> 'id',
  current_setting('t.r_4'), 'o mesmo idem de um envio feito no prazo devolve o mesmo cupom (idempotência)');
select is(public.issue_upload(pg_temp.u(4), pg_temp.sid(4), current_setting('t.ip'), null) ->> 'ok', 'true',
  'depois do prazo, quem tem cupom para reenviar ainda recebe URL de foto');
select is(public.resubmit_receipt(pg_temp.u(4), pg_temp.sid(4), current_setting('t.r_4')::bigint, array[pg_temp.foto(4)],
                                  gen_random_uuid()) - 'id' - 'prazo_ate',
  '{"ok": true, "pontos": 7}'::jsonb, 'reenvio por foto ilegível de cupom cadastrado no prazo continua permitido (4.3, 12.6)');
select is(public.issue_upload(pg_temp.u(4), pg_temp.sid(4), current_setting('t.ip'), null),
  '{"ok": false, "motivo": "cadastro_encerrado"}'::jsonb, 'depois do reenvio, não sobra cupom para reenviar: sem URL de foto');

select * from finish();
rollback;
