-- moderacao_v2 (S-06 e S-02; DECISOES-DIA-0 §4.2 S3, S4, S7, §4.4 e §4.5): fila única com sorteio entre os 10
-- primeiros, filtro por sinal, reserva, abrir por protocolo com motivo, conflito de interesse (mesmo CPF, aparelho e
-- endereço a um salto), conta impedida e sinalizada, foto vista, página oficial, correção só para menos, teto de
-- decisões, leituras do auditor (cupom, foto, ficha, motivos) e a sinalização que sobe os cupons na fila.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(141);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('moderacao-v2:' || p, 'sha256'), 'hex');
$$;
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('73000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
-- Equipe: A1 e A2 auditores, G gestão, L logística, R leitura. Participantes: P1 comum, PM com o CPF de A1 (mesmo
-- CPF), PA com o aparelho de A1, PE com o endereço de PA (um salto), PB bloqueado, PS sinalizado, PI impedido, PX
-- para a sinalização, PD com o endereço de P1 (não liga a A1). F: usuário sem papel que segura a fila do banco.
insert into auth.users (id, email)
select pg_temp.u(n), 'modv2-' || n || '@teste.local' from unnest(array[1, 2, 3, 4, 5, 20, 21, 22, 23, 24, 25, 26, 27, 28, 90]) as n;
insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, ativado_em) values
  (pg_temp.u(1), 'auditor',   'Ana Um',     pg_temp.h('cpf-a1'), 'teste', now()),
  (pg_temp.u(2), 'auditor',   'Beto Dois',  pg_temp.h('cpf-a2'), 'teste', now()),
  (pg_temp.u(3), 'gestao',    'Gil Gestão', pg_temp.h('cpf-g'),  'teste', now()),
  (pg_temp.u(4), 'logistica', 'Lia Log',    pg_temp.h('cpf-l'),  'teste', now()),
  (pg_temp.u(5), 'leitura',   'Rui Leitor', pg_temp.h('cpf-r'),  'teste', now());
insert into private.staff_impedidos (cpf_hash, origem) values (pg_temp.h('cpf-impedido'), 'teste');
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem) values
  (pg_temp.u(20), 'Paula Comum',     pg_temp.h('cpf-p1'),       'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste'),
  (pg_temp.u(21), 'Mesma Pessoa',    pg_temp.h('cpf-a1'),       'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste'),
  (pg_temp.u(22), 'Pedro Aparelho',  pg_temp.h('cpf-pa'),       'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste'),
  (pg_temp.u(23), 'Erica Endereço',  pg_temp.h('cpf-pe'),       'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste'),
  (pg_temp.u(24), 'Bia Bloqueada',   pg_temp.h('cpf-pb'),       'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'bloqueado', 'teste'),
  (pg_temp.u(25), 'Sara Sinalizada', pg_temp.h('cpf-ps'),       'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'sinalizado', 'teste'),
  (pg_temp.u(26), 'Ivo Impedido',    pg_temp.h('cpf-impedido'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste'),
  (pg_temp.u(27), 'Xica Sinaliza',   pg_temp.h('cpf-px'),       'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste'),
  (pg_temp.u(28), 'Davi Distante',   pg_temp.h('cpf-pd'),       'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste');
insert into private.staff_devices (device_hash, user_id) values (pg_temp.h('aparelho-a1'), pg_temp.u(1));
insert into private.devices (device_hash, user_id) values (pg_temp.h('aparelho-a1'), pg_temp.u(22));
insert into public.reward_products (nome, faixa_pontos, modelo, estoque_total, ativo) values ('Prêmio Mod', 10, 'Modelo Mod', 10, false);
insert into public.redemptions (user_id, reward_product_id, pontos, entrega, endereco_hash, idempotency_key)
select pg_temp.u(x.dono), (select id from public.reward_products where nome = 'Prêmio Mod'), 10, 'retirada', pg_temp.h(x.endereco),
       gen_random_uuid()
  from (values (22, 'end-1'), (23, 'end-1'), (20, 'end-2'), (28, 'end-2')) as x (dono, endereco);

create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('a1', pg_temp.u(1), tests.sessao(pg_temp.u(1), 'aal2', interval '0', true)),
  ('a2', pg_temp.u(2), tests.sessao(pg_temp.u(2), 'aal2', interval '0', true)),
  ('a1_aal1', pg_temp.u(1), tests.sessao(pg_temp.u(1), 'aal1', interval '0', false)),
  ('a1_velha', pg_temp.u(1), tests.sessao(pg_temp.u(1), 'aal2', interval '8 hours 1 minute', true)),
  ('a1_fim', pg_temp.u(1), tests.sessao(pg_temp.u(1), 'aal2', interval '0', true)),
  ('g', pg_temp.u(3), tests.sessao(pg_temp.u(3), 'aal2', interval '0', true)),
  ('l', pg_temp.u(4), tests.sessao(pg_temp.u(4), 'aal2', interval '0', true)),
  ('r', pg_temp.u(5), tests.sessao(pg_temp.u(5), 'aal2', interval '0', true));
delete from auth.sessions where id = (select sid from s where nome = 'a1_fim');
create function pg_temp.uid(p text) returns uuid language sql as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;

-- Cupom em análise criado direto (com item, foto e upload processado); devolve o id.
create temp sequence chaves;
create function pg_temp.cupom(p_dono integer, p_risco integer default 0, p_idade interval default interval '1 hour',
                              p_pontos integer default 4, p_sinais text[] default '{}', p_motivos text[] default '{}',
                              p_itens jsonb default null)
returns bigint language plpgsql as $$
declare
  v_n    bigint := nextval('chaves');
  v_id   bigint;
  v_foto bigint;
  v_up   uuid := gen_random_uuid();
  v_path text := pg_temp.u(p_dono)::text || '/' || v_up::text || '.jpg';
begin
  insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados, risk_score,
                               sinais, signals, pagina_obrigatoria, pagina_motivos, created_at)
  values (pg_temp.u(p_dono), lpad(v_n::text, 44, '7'), '12345678000190', 'SP', '2610', '001', lpad(v_n::text, 9, '0'),
          p_pontos, p_risco, p_sinais,
          (select coalesce(jsonb_agg(jsonb_build_object('codigo', x, 'peso', 0, 'params', '{}'::jsonb)), '[]'::jsonb)
             from unnest(p_sinais) as x),
          cardinality(p_motivos) > 0, p_motivos, now() - p_idade)
  returning id into v_id;
  insert into public.receipt_items (receipt_id, user_id, sku, qtd, pontos_unit)
  select v_id, pg_temp.u(p_dono), i.sku, i.qtd, i.pontos_unit
    from jsonb_to_recordset(coalesce(p_itens, jsonb_build_array(jsonb_build_object('sku', 'trad', 'qtd', p_pontos,
                                                                                   'pontos_unit', 1))))
         as i (sku text, qtd integer, pontos_unit integer);
  insert into private.receipt_photos (receipt_id, user_id, path, ordem, bytes, largura, altura, sha256)
  values (v_id, pg_temp.u(p_dono), v_path, 1, 1000, 100, 100, repeat('a', 64))
  returning id into v_foto;
  insert into private.uploads_emitidos (id, user_id, path, status, photo_id, ip_hash, expira_em, processado_em)
  values (v_up, pg_temp.u(p_dono), v_path, 'processado', v_foto, repeat('e', 64), now(), now());
  return v_id;
end $$;
create function pg_temp.foto_id(p_id bigint) returns uuid language sql as $$
  select u.id from private.uploads_emitidos u join private.receipt_photos f on f.id = u.photo_id where f.receipt_id = p_id;
$$;
create function pg_temp.proximo(p text, p_sinal text default null) returns jsonb language sql as $$
  select public.claim_next_receipt(pg_temp.uid(p), pg_temp.sid(p), p_sinal);
$$;
create function pg_temp.abrir(p text, p_id bigint, p_motivo text default 'conferência do teste') returns jsonb language sql as $$
  select public.claim_receipt(pg_temp.uid(p), pg_temp.sid(p), p_id, p_motivo);
$$;
create function pg_temp.ver(p text, p_id bigint) returns jsonb language sql as $$
  select public.receipt_photo_view(pg_temp.uid(p), pg_temp.sid(p), p_id, pg_temp.foto_id(p_id));
$$;
create function pg_temp.preparar(p text, p_id bigint) returns jsonb language sql as $$
  select pg_temp.abrir(p, p_id) || pg_temp.ver(p, p_id);
$$;
create function pg_temp.decidir(p text, p_id bigint, p_decisao text, p_motivo integer default null, p_itens jsonb default null,
                                p_pagina text default null) returns jsonb language sql as $$
  select public.review_receipt(pg_temp.uid(p), pg_temp.sid(p), p_id, p_decisao, p_motivo, p_itens, p_pagina);
$$;
create function pg_temp.liberar(p text, p_id bigint, p_pagina text default null) returns jsonb language sql as $$
  select public.release_receipt(pg_temp.uid(p), pg_temp.sid(p), p_id, p_pagina);
$$;
-- Tira os cupons dados da fila (reservados pelo usuário sem papel) para a fase seguinte.
create function pg_temp.segurar(p_ids bigint[]) returns void language sql as $$
  update public.receipts set claimed_by = pg_temp.u(90), claimed_at = now(), claimed_until = now() + interval '1 day'
   where id = any (p_ids) and status = 'em_analise';
$$;
create function pg_temp.motivo(p_inicio text) returns integer language sql as $$
  select m.id::integer from public.rejection_reasons m where m.texto like p_inicio || '%';
$$;

-- A fila é global: os cupons que já estavam em análise ficam reservados ao usuário sem papel enquanto o teste durar.
update public.receipts set claimed_by = pg_temp.u(90), claimed_at = now(), claimed_until = now() + interval '1 day'
 where status = 'em_analise';

-- =====================================================================================================================
-- Esquema, parâmetros e assinaturas (S06-P1)
-- =====================================================================================================================
select hasnt_function('public', 'claim_next_receipt', array[]::text[], 'claim_next_receipt() antiga não existe');
select hasnt_function('public', 'claim_receipt', array['bigint'], 'claim_receipt(bigint) antiga não existe');
select hasnt_function('public', 'release_receipt', array['bigint'], 'release_receipt(bigint) antiga não existe');
select hasnt_function('public', 'review_receipt', array['bigint', 'text', 'integer'], 'review_receipt(bigint, text, integer) antiga não existe');
select hasnt_function('private', 'receipt_for_review', array['bigint'], 'private.receipt_for_review(bigint) antiga não existe');
select hasnt_column('public', 'receipts', 'sefaz_situacao', 'sai a última coluna da SEFAZ (P-060)');
select results_eq(
  $$ select chave::text, valor, so_migracao from public.settings where chave like 'mod\_%' order by 1 $$,
  $$ values ('mod_adiamento_min', '60'::jsonb, true), ('mod_decisoes_hora', 'null'::jsonb, true),
            ('mod_reserva_min', '30'::jsonb, true), ('mod_sorteio_k', '10'::jsonb, true) $$,
  'parâmetros da moderação: sorteio de 10, reserva de 30 min (reserva_30_min), sem teto de decisões por hora (busca_celular_sem_teto, S-27), adiamento de 60 min (só migração)');
select results_eq(
  $$ select x ->> 'texto', (x ->> 'permite_reenvio')::boolean, (x ->> 'sinaliza_conta')::boolean
       from jsonb_array_elements(public.rejection_reasons_staff(pg_temp.uid('a1'), pg_temp.sid('a1'))) as x
      where x ->> 'texto' like 'Foto ilegível%' or x ->> 'texto' like 'Itens declarados%' or x ->> 'texto' like 'Suspeita%'
      order by 1 $$,
  $$ values ('Foto ilegível: envie uma nova foto com o cupom inteiro.', true, false),
            ('Itens declarados não conferem com o cupom.', false, false),
            ('Suspeita de fraude: imagem repetida ou adulterada.', false, true) $$,
  'motivos para a equipe (com sinaliza_conta); "Itens não conferem" deixa de permitir reenvio');

-- =====================================================================================================================
-- Quem pode (S06-P2 a P4)
-- =====================================================================================================================
select throws_ok($$ select pg_temp.proximo('r') $$, '42501', 'forbidden', 'a leitura não audita (próximo)');
select throws_ok($$ select public.moderation_queue_stats(pg_temp.uid('r'), pg_temp.sid('r')) $$, '42501', 'forbidden', 'a leitura não vê a fila');
select throws_ok($$ select pg_temp.abrir('r', 1) $$, '42501', 'forbidden', 'a leitura não abre por protocolo');
select throws_ok($$ select public.receipt_for_review(pg_temp.uid('r'), pg_temp.sid('r'), 1) $$, '42501', 'forbidden', 'a leitura não vê o cupom');
select throws_ok($$ select public.receipt_photo_view(pg_temp.uid('r'), pg_temp.sid('r'), 1, gen_random_uuid()) $$, '42501', 'forbidden', 'a leitura não vê a foto');
select throws_ok($$ select public.participant_sheet_for_review(pg_temp.uid('r'), pg_temp.sid('r'), 1, null, 20) $$, '42501', 'forbidden', 'a leitura não abre a ficha');
select throws_ok($$ select pg_temp.decidir('r', 1, 'aprovar') $$, '42501', 'forbidden', 'a leitura não decide');
select throws_ok($$ select pg_temp.liberar('r', 1) $$, '42501', 'forbidden', 'a leitura não libera');
select throws_ok($$ select public.rejection_reasons_staff(pg_temp.uid('r'), pg_temp.sid('r')) $$, '42501', 'forbidden', 'a leitura não lista motivos da moderação');
select throws_ok($$ select pg_temp.proximo('l') $$, '42501', 'forbidden', 'logística não audita');
select throws_ok($$ select pg_temp.proximo('r') $$, '42501', 'forbidden', 'leitura não audita');
select throws_ok($$ select pg_temp.proximo('a1_aal1') $$, '42501', 'forbidden', 'auditor sem MFA (aal1) não audita');
select throws_ok($$ select pg_temp.proximo('a1_velha') $$, '42501', 'forbidden', 'sessão da equipe com mais de 8 h é recusada');
select throws_ok($$ select pg_temp.proximo('a1_fim') $$, '42501', 'forbidden', 'sessão encerrada é recusada');
select throws_ok($$ select public.claim_next_receipt(pg_temp.uid('a1'), pg_temp.sid('a2'), null) $$, '42501', 'forbidden',
  'sessão de outro auditor é recusada');

-- =====================================================================================================================
-- Fila única (S06-P8, P14, P15)
-- =====================================================================================================================
select set_config('t.stats0', public.moderation_queue_stats(pg_temp.uid('a1'), pg_temp.sid('a1'))::text, true);
-- R1..R10 entram no sorteio; R10 (45, mais antigo) fica e R11 (45, mais novo) e R12 (30) ficam de fora; R0 (99) está
-- adiado. R5 e R12 têm o sinal foto_repetida.
create temp table fila (n integer primary key, id bigint not null) on commit drop;
insert into fila
select n, pg_temp.cupom(20, case n when 0 then 99 when 10 then 45 when 11 then 45 when 12 then 30 else 95 - 5 * n end,
                        case n when 10 then interval '2 hours' else interval '1 hour' end, 4,
                        case when n in (5, 12) then array['foto_repetida'] else array[]::text[] end)
  from generate_series(0, 12) as n;
update public.receipts set disponivel_em = now() + interval '30 minutes' where id = (select id from fila where n = 0);
select set_config('t.stats1', public.moderation_queue_stats(pg_temp.uid('a1'), pg_temp.sid('a1'))::text, true);
select is(array[(current_setting('t.stats1')::jsonb ->> 'total')::integer - (current_setting('t.stats0')::jsonb ->> 'total')::integer,
                coalesce((select (x ->> 'quantidade')::integer from jsonb_array_elements(current_setting('t.stats1')::jsonb -> 'por_sinal') as x
                           where x ->> 'sinal' = 'foto_repetida'), 0)
                - coalesce((select (x ->> 'quantidade')::integer from jsonb_array_elements(current_setting('t.stats0')::jsonb -> 'por_sinal') as x
                             where x ->> 'sinal' = 'foto_repetida'), 0)],
  array[13, 2], 'fila cega: total +13 e contagem por sinal (+2 foto_repetida), sem ids nem nomes');
select is((select array_agg(k order by k) from jsonb_object_keys(current_setting('t.stats1')::jsonb) as k),
  array['mais_antigo_em', 'por_sinal', 'total'], 'a contagem da fila só traz agregados');

select set_config('t.r', pg_temp.proximo('a1')::text, true);
select is((select array_agg(k order by k) from jsonb_object_keys(current_setting('t.r')::jsonb) as k),
  array['id', 'ok', 'pagina_obrigatoria', 'protocolo', 'reservado_ate'], 'próximo: id, protocolo, reserva e página obrigatória');
select results_eq(
  format($$ select claimed_by, claimed_at, claimed_until, 'C-' || id from public.receipts where id = %s $$, current_setting('t.r')::jsonb ->> 'id'),
  format($$ values (pg_temp.u(1), now(), now() + interval '30 minutes', %L) $$, current_setting('t.r')::jsonb ->> 'protocolo'),
  'reserva de 30 minutos com início gravado (reserva_30_min)');
select throws_ok($$ select pg_temp.proximo('a1') $$, 'P0001', 'claim_active', 'com uma reserva vigente, o auditor não pega outro cupom');
select isnt((pg_temp.proximo('a2') ->> 'id'), current_setting('t.r')::jsonb ->> 'id', 'dois auditores recebem cupons diferentes');
select pg_temp.liberar('a1', (current_setting('t.r')::jsonb ->> 'id')::bigint);
select pg_temp.liberar('a2', (select id from public.receipts where claimed_by = pg_temp.u(2) and status = 'em_analise'));

create function pg_temp.sorteios(p text, p_vezes integer, p_sinal text default null) returns bigint[] language plpgsql as $$
declare
  v_ids bigint[] := '{}';
  v_id  bigint;
begin
  for i in 1..p_vezes loop
    v_id := (pg_temp.proximo(p, p_sinal) ->> 'id')::bigint;
    v_ids := v_ids || v_id;
    perform pg_temp.liberar(p, v_id);
  end loop;
  return v_ids;
end $$;
select set_config('t.sorteios', pg_temp.sorteios('a1', 30)::text, true);
select ok(current_setting('t.sorteios')::bigint[] <@ (select array_agg(id) from fila where n between 1 and 10),
  'em 30 sorteios, só saem os 10 primeiros por risco e idade (nem o adiado, nem os 2 últimos, nem o empate mais novo)');
select ok((select count(distinct x) from unnest(current_setting('t.sorteios')::bigint[]) as x) > 1,
  'o sorteio não repete sempre o mesmo cupom');
select ok(pg_temp.sorteios('a1', 10, 'foto_repetida') <@ (select array_agg(id) from fila where n in (5, 12)),
  'com filtro por sinal, só saem cupons com o sinal (o sorteio continua dentro do filtro)');
select throws_ok($$ select pg_temp.proximo('a1', 'sinal_inventado') $$, '22023', 'invalid_input', 'sinal fora da lista é recusado');
select pg_temp.segurar((select array_agg(id) from fila));
select throws_ok($$ select pg_temp.proximo('a1') $$, 'P0001', 'queue_empty', 'fila sem elegível: queue_empty (Fila zerada!)');

-- =====================================================================================================================
-- Conflito de interesse, conta ligada e impedida (S06-P5, P6; S02-P7)
-- =====================================================================================================================
select is(private.conta_ligada(pg_temp.u(1), pg_temp.u(21)), 'mesmo_cpf', 'mesmo CPF (a própria pessoa noutra conta)');
select is(private.conta_ligada(pg_temp.u(1), pg_temp.u(22)), 'aparelho', 'mesmo aparelho do auditor');
select is(private.conta_ligada(pg_temp.u(1), pg_temp.u(23)), 'endereco', 'endereço de entrega de uma conta ligada (um salto)');
select is(private.conta_ligada(pg_temp.u(1), pg_temp.u(20)), null, 'conta sem ligação');
select is(private.conta_ligada(pg_temp.u(1), pg_temp.u(28)), null, 'endereço igual ao de quem não é ligado não liga (R4)');
select is(private.conta_ligada(pg_temp.u(2), pg_temp.u(22)), null, 'a ligação é com aquele auditor, não com a equipe');
select is(array[private.conta_impedida(pg_temp.u(26)), private.conta_impedida(pg_temp.u(21)), private.conta_impedida(pg_temp.u(20))],
  array[true, true, false], 'impedida: CPF na lista da Baly ou de alguém da equipe');

create temp table conf (nome text primary key, id bigint not null) on commit drop;
insert into conf values ('pm', pg_temp.cupom(21, 90)), ('pa', pg_temp.cupom(22, 90)), ('pe', pg_temp.cupom(23, 90)),
                        ('p1', pg_temp.cupom(20, 1));
select is(pg_temp.sorteios('a1', 5), array_fill((select id from conf where nome = 'p1'), array[5]),
  'próximo pula em silêncio os cupons de contas ligadas (mesmo com risco maior)');
select is(
  array[pg_temp.abrir('a1', (select id from conf where nome = 'pm')), pg_temp.abrir('a1', (select id from conf where nome = 'pa')),
        pg_temp.abrir('a1', (select id from conf where nome = 'pe'))],
  array_fill('{"ok": false, "motivo": "conflict_of_interest"}'::jsonb, array[3]),
  'abrir por protocolo cupom de conta ligada (CPF, aparelho, endereço): recusa devolvida, sem dizer a ligação');
select results_eq(
  $$ select a.dados ->> 'ligacao', a.dados ->> 'etapa', a.alerta from public.audit_log a
      where a.acao = 'conflito_interesse_barrado' and a.actor = pg_temp.u(1) and a.at = now() order by a.id $$,
  $$ values ('mesmo_cpf', 'abrir', true), ('aparelho', 'abrir', true), ('endereco', 'abrir', true) $$,
  'cada conflito barrado vai para a auditoria como alerta à gestão (§4.5), com a ligação e a etapa');
select is_empty(
  $$ select 1 from private.receipt_opens o join conf c on c.id = o.receipt_id where c.nome in ('pm', 'pa', 'pe')
     union all select 1 from public.receipts r join conf c on c.id = r.id where c.nome in ('pm', 'pa', 'pe') and r.claimed_by is not null $$,
  'conflito: nenhuma abertura registrada e nenhuma reserva');
update public.receipts set claimed_by = pg_temp.u(1), claimed_at = now(), claimed_until = now() + interval '5 minutes'
 where id = (select id from conf where nome = 'pm');
insert into private.photo_views (receipt_id, photo_id, staff_id)
select c.id, f.id, pg_temp.u(1) from conf c join private.receipt_photos f on f.receipt_id = c.id where c.nome = 'pm';
select is(pg_temp.decidir('a1', (select id from conf where nome = 'pm'), 'reprovar', pg_temp.motivo('Foto')),
  '{"ok": false, "motivo": "conflict_of_interest"}'::jsonb, 'decidir cupom da própria pessoa (mesmo CPF): recusado, mesmo reservado');
select is((select claimed_by from public.receipts where id = (select id from conf where nome = 'pm')), null,
  'o conflito solta a reserva para outro auditor');
update public.receipts set claimed_by = pg_temp.u(1), claimed_at = now(), claimed_until = now() + interval '5 minutes'
 where id = (select id from conf where nome = 'pe');
select is(public.receipt_for_review(pg_temp.uid('a1'), pg_temp.sid('a1'), (select id from conf where nome = 'pe')) ->> 'motivo',
  'conflict_of_interest', 'ver o cupom de conta ligada: recusado');
select is((select status from public.receipts where id = (select id from conf where nome = 'pm')), 'em_analise',
  'o cupom da conta ligada continua em análise');
select is(pg_temp.abrir('a2', (select id from conf where nome = 'pa')) ->> 'ok', 'true', 'outro auditor, sem ligação, abre o cupom');
select pg_temp.liberar('a2', (select id from conf where nome = 'pa'));
select pg_temp.segurar((select array_agg(id) from conf));

-- =====================================================================================================================
-- Abrir por protocolo (S06-P7)
-- =====================================================================================================================
select set_config('t.c_abrir', pg_temp.cupom(20, 5)::text, true);
select throws_ok($$ select pg_temp.abrir('a1', current_setting('t.c_abrir')::bigint, '123456789') $$, '22023', 'reason_required',
  'motivo com 9 caracteres é recusado');
select throws_ok(format($$ select pg_temp.abrir('a1', %s, %L) $$, current_setting('t.c_abrir'), repeat('m', 201)), '22023', 'reason_required',
  'motivo com 201 caracteres é recusado');
select throws_ok($$ select pg_temp.abrir('a1', current_setting('t.c_abrir')::bigint, '          ') $$, '22023', 'reason_required',
  'motivo só com espaços é recusado');
select is(pg_temp.abrir('a1', current_setting('t.c_abrir')::bigint, '  1234567890  ') ->> 'ok', 'true', 'motivo com 10 caracteres abre');
select results_eq(
  format($$ select staff_id, motivo from private.receipt_opens where receipt_id = %s $$, current_setting('t.c_abrir')),
  $$ values (pg_temp.u(1), '1234567890') $$, 'o motivo fica em receipt_opens');
select is((select dados from public.audit_log where acao = 'cupom_aberto_por_protocolo' and entidade_id = current_setting('t.c_abrir')),
  '{}'::jsonb, 'a abertura vai para a auditoria sem o motivo');
select throws_ok($$ select pg_temp.abrir('a2', current_setting('t.c_abrir')::bigint) $$, 'P0001', 'receipt_claimed',
  'cupom reservado por outro auditor');
select throws_ok(format($$ select pg_temp.abrir('a1', %s) $$, (select id from conf where nome = 'p1')), 'P0001', 'claim_active',
  'com uma reserva vigente, não abre outro');
select throws_ok($$ select pg_temp.abrir('a2', -1) $$, 'P0002', 'receipt_not_found', 'protocolo inexistente');
select throws_ok($$ insert into private.receipt_opens (receipt_id, staff_id, motivo) values (current_setting('t.c_abrir')::bigint, pg_temp.u(1), 'curto') $$,
  '23514', null, 'o banco também confere o tamanho do motivo');
select throws_ok(format($$ update private.receipt_opens set motivo = 'outro motivo qualquer' where receipt_id = %s $$, current_setting('t.c_abrir')),
  '42501', null, 'receipt_opens recusa UPDATE (só inserção)');
select throws_ok(format($$ delete from private.receipt_opens where receipt_id = %s $$, current_setting('t.c_abrir')),
  '42501', null, 'receipt_opens recusa DELETE');

-- =====================================================================================================================
-- Foto vista e leituras do auditor (S06-P10, P16, P17)
-- =====================================================================================================================
select throws_ok($$ select pg_temp.decidir('a1', current_setting('t.c_abrir')::bigint, 'aprovar') $$, 'P0001', 'photo_not_viewed',
  'aprovar sem abrir a foto: photo_not_viewed');
select throws_ok($$ select public.receipt_photo_view(pg_temp.uid('a1'), pg_temp.sid('a1'), current_setting('t.c_abrir')::bigint, gen_random_uuid()) $$,
  'P0002', 'photo_not_found', 'foto que não existe');
select throws_ok(format($$ select public.receipt_photo_view(pg_temp.uid('a1'), pg_temp.sid('a1'), %s, %L) $$,
                        current_setting('t.c_abrir'), pg_temp.foto_id((select id from conf where nome = 'p1'))),
  'P0002', 'photo_not_found', 'foto de outro cupom não serve');
-- P-171: o caminho sai da receipt_photo_path (sem gravar a vista); a vista, da receipt_photo_view, depois da assinatura.
select is(public.receipt_photo_path(pg_temp.uid('a1'), pg_temp.sid('a1'), current_setting('t.c_abrir')::bigint,
                                    pg_temp.foto_id(current_setting('t.c_abrir')::bigint)) - 'path',
  '{"ok": true, "bucket": "cupons"}'::jsonb, 'a URL da foto sai do caminho, só para o servidor assinar (60 s)');
select is(pg_temp.ver('a1', current_setting('t.c_abrir')::bigint), '{"ok": true}'::jsonb,
  'a vista é registrada depois da URL assinada e não devolve o caminho');
select is((select count(*)::integer from private.photo_views where receipt_id = current_setting('t.c_abrir')::bigint
            and staff_id = pg_temp.u(1)), 1, 'cada URL emitida tem linha em photo_views');
select throws_ok(format($$ update private.photo_views set staff_id = pg_temp.u(2) where receipt_id = %s $$, current_setting('t.c_abrir')),
  '42501', null, 'photo_views recusa UPDATE');
select throws_ok(format($$ delete from private.photo_views where receipt_id = %s $$, current_setting('t.c_abrir')),
  '42501', null, 'photo_views recusa DELETE');

select set_config('t.ver', public.receipt_for_review(pg_temp.uid('a1'), pg_temp.sid('a1'), current_setting('t.c_abrir')::bigint)::text, true);
select ok(current_setting('t.ver')::jsonb ?& array['ok', 'id', 'protocolo', 'enviado_em', 'emissao', 'chave', 'participante', 'loja',
                                                  'risco', 'sinais', 'itens', 'fotos', 'pagina', 'reservado_ate', 'pontos_declarados'],
  'ver: cupom, participante, loja, risco, sinais, itens, fotos, página e reserva');
select results_eq(
  $$ select v -> 'participante' ->> 'nome', v -> 'participante' ? 'cpf_enc', v -> 'participante' ->> 'situacao',
            (v -> 'participante' ->> 'id')::uuid, jsonb_array_length(v -> 'fotos'), v -> 'fotos' -> 0 ->> 'foto_id',
            v -> 'itens' -> 0 ->> 'nome', v ->> 'emissao', v -> 'pagina' -> 'url', v -> 'reenvio_de',
            (select array_agg(k order by k) from jsonb_object_keys(v -> 'loja') as k)
       from (select current_setting('t.ver')::jsonb as v) x $$,
  format($$ values ('Paula Comum', true, 'ativo', pg_temp.u(20), 1, %L, (select nome from public.products where sku = 'trad'), '10/2026',
                    coalesce((select to_jsonb(c.url) from private.consulta_uf c where c.uf = 'SP'), 'null'::jsonb), 'null'::jsonb,
                    array['cidade', 'cnpj', 'nome', 'uf']) $$,
         pg_temp.foto_id(current_setting('t.c_abrir')::bigint)),
  'nome, CPF cifrado e o id (AAD) só para o serviço; foto pelo id do upload; emissão em mês; sem página da UF: url nula; loja');
select ok(current_setting('t.ver')::text !~ '"(path|qr_url|sefaz|ip_hash|device_hash|telefone_enc|email|endereco_enc|endereco_hash)"',
  'ver nunca traz caminho da foto, URL do QR, SEFAZ, IP, aparelho, celular, e-mail nem endereço');
select throws_ok(format($$ select public.receipt_for_review(pg_temp.uid('a2'), pg_temp.sid('a2'), %s) $$, current_setting('t.c_abrir')),
  'P0001', 'receipt_not_claimed', 'ver sem a reserva: receipt_not_claimed');
select throws_ok(format($$ select public.participant_sheet_for_review(pg_temp.uid('a2'), pg_temp.sid('a2'), %s, null, 20) $$, current_setting('t.c_abrir')),
  'P0001', 'receipt_not_claimed', 'ficha sem a reserva do cupom: receipt_not_claimed');
select set_config('t.ficha', public.participant_sheet_for_review(pg_temp.uid('a1'), pg_temp.sid('a1'), current_setting('t.c_abrir')::bigint, null, 2)::text, true);
select results_eq(
  $$ select f -> 'participante' ->> 'situacao', (f -> 'participante' ->> 'id')::uuid, jsonb_array_length(f -> 'cupons'),
            (f ->> 'proximo_antes_de')::bigint = (select min((x ->> 'id')::bigint) from jsonb_array_elements(f -> 'cupons') as x),
            (select array_agg(x ->> 'ligacao' order by x ->> 'ligacao') from jsonb_array_elements(f -> 'contas_ligadas') as x)
       from (select current_setting('t.ficha')::jsonb as f) y $$,
  $$ values ('ativo', pg_temp.u(20), 2, true, array['endereco']) $$,
  'ficha: situação, cupons por keyset de id (limite 2, cursor = menor id) e contas ligadas a um salto (endereço com PD)');
-- ficha_contato (10/11): o e-mail e o celular (cifrado; o serviço decifra) do dono do cupom, para a equipe falar com ele.
select is(current_setting('t.ficha')::jsonb -> 'participante' ->> 'email', 'modv2-20@teste.local',
  'ficha: o e-mail do dono do cupom');
select ok((current_setting('t.ficha')::jsonb -> 'participante') ? 'telefone_enc'
          and current_setting('t.ficha')::jsonb -> 'participante' ->> 'telefone_enc' is null,
  'ficha: sem celular cadastrado, telefone_enc nulo (a tela mostra "Não cadastrado")');
update public.profiles set telefone_enc = 'v1:dGVs:Y2VsdWxhcg==:dGFn' where id = pg_temp.u(20);
select set_config('t.ficha2', public.participant_sheet_for_review(pg_temp.uid('a1'), pg_temp.sid('a1'), current_setting('t.c_abrir')::bigint,
                                                                  (current_setting('t.ficha')::jsonb ->> 'proximo_antes_de')::bigint, 200)::text, true);
select is((select count(*)::integer from jsonb_array_elements(current_setting('t.ficha')::jsonb -> 'cupons') as a,
                                       jsonb_array_elements(current_setting('t.ficha2')::jsonb -> 'cupons') as b
            where a ->> 'id' = b ->> 'id'), 0, 'a página seguinte da ficha não repete cupons');
select is(current_setting('t.ficha2')::jsonb -> 'participante' ->> 'telefone_enc', 'v1:dGVs:Y2VsdWxhcg==:dGFn',
  'ficha: com celular cadastrado, o celular cifrado, como está no perfil');
select is((select count(*)::integer from public.audit_log where acao = 'ficha_aberta' and entidade_id = current_setting('t.c_abrir')
            and actor = pg_temp.u(1)), 2, 'cada abertura da ficha gera uma linha de auditoria');
select ok(current_setting('t.ficha')::text !~ '"(path|qr_url|ip_hash|device_hash|endereco_enc|endereco_hash)"'
          and (current_setting('t.ficha')::jsonb -> 'contas_ligadas')::text !~ '"(cpf_enc|email|telefone_enc)"'
          and jsonb_array_length(current_setting('t.ficha')::jsonb -> 'contas_ligadas') > 0,
  'a ficha não traz caminho, IP, aparelho nem endereço; das contas ligadas, nem CPF, nem e-mail, nem celular');
-- Foto vista antes da reserva atual não vale.
select pg_temp.liberar('a1', current_setting('t.c_abrir')::bigint);
select pg_temp.abrir('a1', current_setting('t.c_abrir')::bigint);
update public.receipts set claimed_at = now() + interval '1 second' where id = current_setting('t.c_abrir')::bigint;
select throws_ok($$ select pg_temp.decidir('a1', current_setting('t.c_abrir')::bigint, 'aprovar') $$, 'P0001', 'photo_not_viewed',
  'a foto vista numa reserva anterior não vale para a nova');
update public.receipts set claimed_at = now() where id = current_setting('t.c_abrir')::bigint;
select is(pg_temp.decidir('a1', current_setting('t.c_abrir')::bigint, 'aprovar'),
  jsonb_build_object('ok', true, 'id', current_setting('t.c_abrir')::bigint, 'status', 'aprovado', 'pontos_creditados', 4, 'corrigido', false),
  'com a foto vista na reserva, aprova: pontos creditados');
select results_eq(
  format($$ select r.status, r.pontos_aprovados, r.reviewed_by, r.claimed_by, r.claimed_at, l.valor, l.created_by
              from public.receipts r join public.points_ledger l on l.receipt_id = r.id where r.id = %s $$, current_setting('t.c_abrir')),
  $$ values ('aprovado', 4, pg_temp.u(1), null::uuid, null::timestamptz, 4, pg_temp.u(1)) $$,
  'aprovado com quem decidiu, sem reserva, e um crédito no livro-razão');
select results_eq(
  format($$ select n.titulo, n.texto, a.dados from public.notifications n, public.audit_log a
             where n.user_id = pg_temp.u(20) and n.tipo = 'cupom_aprovado' and a.acao = 'cupom_aprovado' and a.entidade_id = '%s' $$,
         current_setting('t.c_abrir')),
  format($$ values ('+4 pontos confirmados', 'Cupom C-%s validado. Seus selos já estão na cartela!',
                    '{"pontos": 4, "creditados": 4, "brindes": 0, "risco": 5, "pagina": null, "corrigido": false}'::jsonb) $$,
         current_setting('t.c_abrir')),
  'aviso ao participante e auditoria sem dado pessoal');

-- =====================================================================================================================
-- Página oficial (S06-P11)
-- =====================================================================================================================
create temp table pag (nome text primary key, id bigint not null) on commit drop;
insert into pag values
  ('alto', pg_temp.cupom(20, 40, interval '1 hour', 4, array['foto_repetida'], array['risco_alto'])),
  ('pts', pg_temp.cupom(20, 20, interval '1 hour', 40, array['pontos_altos'], array['pontos_altos'])),
  ('amostra', pg_temp.cupom(20, 0, interval '1 hour', 4, array[]::text[], array['amostra'])),
  ('sem', pg_temp.cupom(20, 0)),
  ('nc', pg_temp.cupom(20, 0));
create function pg_temp.pendente(p_nome text, p_pagina text default null) returns text language plpgsql as $$
begin
  perform pg_temp.decidir('a1', (select id from pag where nome = p_nome), 'aprovar', null, null, p_pagina);
  return 'aprovou';
exception when others then
  return sqlerrm;
end $$;
select pg_temp.preparar('a1', (select id from pag where nome = 'alto'));
select is(array[pg_temp.pendente('alto'), pg_temp.pendente('alto', 'diverge')], array['page_pending', 'page_pending'],
  'risco alto (score 40): aprovar sem página ou com diverge → page_pending');
select is(pg_temp.decidir('a1', (select id from pag where nome = 'alto'), 'aprovar', null, null, 'confere') ->> 'status', 'aprovado',
  'com confere, aprova');
select results_eq(
  $$ select pagina_resultado, pagina_por, pagina_em from public.receipts where id = (select id from pag where nome = 'alto') $$,
  $$ values ('confere', pg_temp.u(1), now()) $$, 'o resultado da página fica gravado com quem e quando');
select pg_temp.preparar('a1', (select id from pag where nome = 'pts'));
select is(pg_temp.pendente('pts'), 'page_pending', '40 pontos: aprovar sem página → page_pending');
select pg_temp.liberar('a1', (select id from pag where nome = 'pts'));
select pg_temp.preparar('a1', (select id from pag where nome = 'amostra'));
select is(pg_temp.pendente('amostra'), 'page_pending', 'amostra de 5%: aprovar sem página → page_pending');
select pg_temp.liberar('a1', (select id from pag where nome = 'amostra'));
select pg_temp.preparar('a1', (select id from pag where nome = 'sem'));
select is(pg_temp.pendente('sem', 'diverge'), 'page_pending', 'sem página obrigatória, diverge também impede aprovar');
select throws_ok(format($$ select pg_temp.decidir('a1', %s, 'aprovar', null, null, 'nao_consegui') $$, (select id from pag where nome = 'sem')),
  '22023', 'invalid_decision', 'nao_consegui só com liberar');
select is(pg_temp.decidir('a1', (select id from pag where nome = 'sem'), 'reprovar', pg_temp.motivo('Itens'), null, 'diverge') ->> 'status',
  'reprovado', 'reprovar com diverge');
select is((select pagina_resultado from public.receipts where id = (select id from pag where nome = 'sem')), 'diverge',
  'reprovar grava o resultado diverge');
select pg_temp.preparar('a1', (select id from pag where nome = 'nc'));
select throws_ok(format($$ select pg_temp.liberar('a1', %s, 'confere') $$, (select id from pag where nome = 'nc')),
  '22023', 'invalid_decision', 'liberar só aceita nao_consegui');
select is(pg_temp.liberar('a1', (select id from pag where nome = 'nc'), 'nao_consegui') - 'id',
  jsonb_build_object('ok', true, 'status', 'em_analise', 'disponivel_em', now() + interval '60 minutes'),
  'liberar com nao_consegui adia o cupom por 60 min');
select pg_temp.segurar((select array_agg(id) from pag where nome <> 'nc'));
select throws_ok($$ select pg_temp.proximo('a1') $$, 'P0001', 'queue_empty', 'o cupom adiado não volta antes de disponivel_em');
update public.receipts set disponivel_em = now() - interval '1 second' where id = (select id from pag where nome = 'nc');
select is((pg_temp.proximo('a1') ->> 'id')::bigint, (select id from pag where nome = 'nc'), 'depois do prazo, volta à fila');
select is(pg_temp.liberar('a1', (select id from pag where nome = 'nc')) -> 'disponivel_em', 'null'::jsonb,
  'liberar simples volta à fila na hora');
select is((select pagina_resultado from public.receipts where id = (select id from pag where nome = 'nc')), 'nao_consegui',
  'o resultado nao_consegui fica registrado');
select pg_temp.segurar((select array_agg(id) from pag));

-- =====================================================================================================================
-- Correção só para menos (S06-P12) e pontos congelados (S06-P19)
-- =====================================================================================================================
select set_config('t.c_cor', pg_temp.cupom(20, 0, interval '1 hour', 11, array[]::text[], array[]::text[],
                                           '[{"sku": "trad", "qtd": 5, "pontos_unit": 1}, {"sku": "limao", "qtd": 3, "pontos_unit": 2}]')::text, true);
select pg_temp.preparar('a1', current_setting('t.c_cor')::bigint);
create function pg_temp.corrigir(p_itens jsonb) returns text language plpgsql as $$
begin
  return pg_temp.decidir('a1', current_setting('t.c_cor')::bigint, 'corrigir', null, p_itens) ->> 'pontos_creditados';
exception when others then
  return sqlerrm;
end $$;
select is(
  array[pg_temp.corrigir('[{"sku": "trad", "qtd_aprovada": 6}]'), pg_temp.corrigir('[{"sku": "trad", "qtd_aprovada": 5}]'),
        pg_temp.corrigir('[{"sku": "zero", "qtd_aprovada": 1}]'), pg_temp.corrigir('[{"sku": "trad", "qtd_aprovada": 1.5}]'),
        pg_temp.corrigir('[{"sku": "trad", "qtd_aprovada": 1}, {"sku": "trad", "qtd_aprovada": 2}]'), pg_temp.corrigir('{}')],
  array_fill('correction_invalid'::text, array[6]),
  'correção para mais, igual, com SKU fora do cupom, decimal, repetida ou fora do formato: correction_invalid');
select is(pg_temp.corrigir('[{"sku": "trad", "qtd_aprovada": 0}, {"sku": "limao", "qtd_aprovada": 0}]'), 'correction_zero',
  'correção que zera os pontos: correction_zero');
select is((select count(*)::integer from public.receipt_items where receipt_id = current_setting('t.c_cor')::bigint and qtd_aprovada is not null), 0,
  'as tentativas recusadas não gravam nada');
update public.products set pontos = 9 where sku = 'trad';
select is(pg_temp.corrigir('[{"sku": "trad", "qtd_aprovada": 2}]'), '8', 'correção válida: 2 × 1 + 3 × 2 = 8 pontos (o que não veio fica)');
select results_eq(
  format($$ select r.pontos_aprovados, r.corrigido, (select array_agg(i.qtd_aprovada order by i.sku) from public.receipt_items i where i.receipt_id = r.id),
                   (select sum(l.valor) from public.points_ledger l where l.receipt_id = r.id)::integer
              from public.receipts r where r.id = %s $$, current_setting('t.c_cor')),
  $$ values (8, true, array[3, 2], 8) $$,
  'crédito = corrigido, com os pontos congelados no envio (o produto mudou para 9 e não muda nada)');
select is((select texto from public.notifications where user_id = pg_temp.u(20) and tipo = 'cupom_aprovado' order by id desc limit 1),
  'Cupom C-' || current_setting('t.c_cor') || ' validado com correção: 8 de 11 pontos.', 'aviso da aprovação com correção');

-- =====================================================================================================================
-- Conta bloqueada, sinalizada e impedida (S06-P13, P6)
-- =====================================================================================================================
create temp table dono (nome text primary key, id bigint not null) on commit drop;
insert into dono values ('pb', pg_temp.cupom(24, 0)), ('ps', pg_temp.cupom(25, 0)), ('pi', pg_temp.cupom(26, 0));
create function pg_temp.tentar(p_nome text, p_decisao text, p_motivo integer default null, p_itens jsonb default null) returns text
language plpgsql as $$
begin
  return pg_temp.decidir('a1', (select id from dono where nome = p_nome), p_decisao, p_motivo, p_itens) ->> 'status';
exception when others then
  return sqlerrm;
end $$;
select pg_temp.preparar('a1', (select id from dono where nome = 'pb'));
select is(array[pg_temp.tentar('pb', 'aprovar'), pg_temp.tentar('pb', 'corrigir', null, '[{"sku": "trad", "qtd_aprovada": 1}]')],
  array['owner_restricted', 'owner_restricted'], 'conta bloqueada: aprovar e corrigir recusados');
select is(pg_temp.liberar('a1', (select id from dono where nome = 'pb')) ->> 'ok', 'true', 'conta bloqueada: liberar aceito');
select pg_temp.preparar('a1', (select id from dono where nome = 'pb'));
select is(pg_temp.tentar('pb', 'reprovar', pg_temp.motivo('Cupom fora')), 'reprovado', 'conta bloqueada: reprovar aceito');
select pg_temp.preparar('a1', (select id from dono where nome = 'ps'));
select is(pg_temp.tentar('ps', 'aprovar'), 'owner_restricted', 'conta sinalizada: só reprovar ou adiar');
select pg_temp.liberar('a1', (select id from dono where nome = 'ps'));
select pg_temp.preparar('a1', (select id from dono where nome = 'pi'));
select is(pg_temp.tentar('pi', 'aprovar'), 'owner_impeded', 'conta impedida (lista da Baly): ninguém aprova');
select is(pg_temp.tentar('pi', 'reprovar', pg_temp.motivo('Cupom fora')), 'reprovado', 'conta impedida: reprovar aceito');

-- Reprovar com motivo que sinaliza: a conta fica sinalizada e o outro cupom dela na fila sobe (§4.5).
create temp table sx (nome text primary key, id bigint not null) on commit drop;
insert into sx values ('a', pg_temp.cupom(27, 10)), ('b', pg_temp.cupom(27, 5)), ('outro', pg_temp.cupom(20, 30));
select pg_temp.preparar('a1', (select id from sx where nome = 'a'));
select is(pg_temp.decidir('a1', (select id from sx where nome = 'a'), 'reprovar', pg_temp.motivo('Suspeita')) - 'id',
  '{"ok": true, "status": "reprovado", "permite_reenvio": false}'::jsonb, 'reprovado por suspeita de fraude');
select results_eq(
  $$ select p.status, r.sinais, r.risk_score::integer, r.pagina_obrigatoria, r.pagina_motivos, r.signals -> -1 ->> 'codigo'
       from public.profiles p join public.receipts r on r.user_id = p.id where r.id = (select id from sx where nome = 'b') $$,
  $$ values ('sinalizado', array['conta_sinalizada'], 45, true, array['risco_alto'], 'conta_sinalizada') $$,
  'a conta fica sinalizada; o outro cupom na fila ganha o sinal conta_sinalizada, risco +40 e página obrigatória');
select pg_temp.segurar(array(select id from public.receipts where status = 'em_analise' and claimed_by is null
                                                            and id not in (select id from sx where nome in ('b', 'outro'))));
select is((pg_temp.proximo('a1', 'conta_sinalizada') ->> 'id')::bigint, (select id from sx where nome = 'b'),
  'o cupom sinalizado sai pelo filtro conta_sinalizada');
select pg_temp.liberar('a1', (select id from sx where nome = 'b'));
-- Com o sorteio de 1 (parâmetro), a ordem fica visível: o cupom sinalizado (45) passou à frente do outro (30).
update public.settings set valor = '1' where chave = 'mod_sorteio_k';
select is((pg_temp.proximo('a1') ->> 'id')::bigint, (select id from sx where nome = 'b'),
  'o cupom da conta sinalizada sobe na fila (risco 5 → 45, à frente do de risco 30)');
update public.settings set valor = '10' where chave = 'mod_sorteio_k';
select is((select texto from public.notifications where user_id = pg_temp.u(27) and tipo = 'cupom_reprovado'),
  'Cupom C-' || (select id from sx where nome = 'a') || ': Suspeita de fraude: imagem repetida ou adulterada.',
  'o aviso ao participante nunca cita a sinalização (só o protocolo e o motivo, S-23)');
select is((select dados -> 'sinaliza_conta' from public.audit_log where acao = 'cupom_reprovado'
            and entidade_id = (select id::text from sx where nome = 'a')), 'true'::jsonb, 'a auditoria registra que o motivo sinaliza');
select pg_temp.liberar('a1', (select id from sx where nome = 'b'));

-- =====================================================================================================================
-- Reprovar e a chave (S06-P18); 12 aprovações; reserva vencida (S06-P15)
-- =====================================================================================================================
create temp table ch (nome text primary key, id bigint not null) on commit drop;
insert into ch values ('ileg', pg_temp.cupom(20, 0)), ('itens', pg_temp.cupom(20, 0)), ('reenvio', pg_temp.cupom(20, 0));
update public.receipts set reenvio_de = (select id from ch where nome = 'itens') where id = (select id from ch where nome = 'reenvio');
select pg_temp.preparar('a1', (select id from ch where nome = 'ileg'));
select is(pg_temp.decidir('a1', (select id from ch where nome = 'ileg'), 'reprovar', pg_temp.motivo('Foto')) ->> 'permite_reenvio',
  'true', '"Foto ilegível" permite reenvio');
select pg_temp.preparar('a1', (select id from ch where nome = 'itens'));
select is(pg_temp.decidir('a1', (select id from ch where nome = 'itens'), 'reprovar', pg_temp.motivo('Itens')) ->> 'permite_reenvio',
  'false', '"Itens não conferem" não permite reenvio');
select pg_temp.preparar('a1', (select id from ch where nome = 'reenvio'));
select is(pg_temp.decidir('a1', (select id from ch where nome = 'reenvio'), 'reprovar', pg_temp.motivo('Foto')) ->> 'permite_reenvio',
  'false', 'reenvio reprovado, mesmo por "Foto ilegível", não tem outro reenvio');
select results_eq(
  $$ select c.nome, r.bloqueia_chave from ch c join public.receipts r on r.id = c.id order by c.nome $$,
  $$ values ('ileg', false), ('itens', true), ('reenvio', true) $$,
  'só "Foto ilegível" (fora de reenvio) libera a chave');
select throws_ok($$ select pg_temp.decidir('a1', 1, 'talvez') $$, '22023', 'invalid_decision', 'decisão desconhecida');
select set_config('t.c_dup', pg_temp.cupom(20, 0)::text, true);
select pg_temp.preparar('a1', current_setting('t.c_dup')::bigint);
select throws_ok($$ select pg_temp.decidir('a1', current_setting('t.c_dup')::bigint, 'reprovar') $$, '22023', 'reason_required',
  'reprovar sem motivo');
select throws_ok($$ select pg_temp.decidir('a1', current_setting('t.c_dup')::bigint, 'reprovar', 999) $$, '22023', 'reason_required',
  'motivo inexistente');
create function pg_temp.doze(p_id bigint) returns text[] language plpgsql as $$
declare
  v text[] := '{}';
begin
  for i in 1..12 loop
    begin
      v := v || (pg_temp.decidir('a1', p_id, 'aprovar') ->> 'status');
    exception when others then
      v := v || sqlerrm;
    end;
  end loop;
  return v;
end $$;
select is(pg_temp.doze(current_setting('t.c_dup')::bigint), array['aprovado'] || array_fill('receipt_not_pending'::text, array[11]),
  '12 aprovações do mesmo cupom: uma passa, 11 voltam receipt_not_pending');
select is((select count(*)::integer from public.points_ledger where receipt_id = current_setting('t.c_dup')::bigint), 1, 'um crédito só');
select set_config('t.c_venc', pg_temp.cupom(20, 0)::text, true);
select pg_temp.preparar('a1', current_setting('t.c_venc')::bigint);
select throws_ok($$ select pg_temp.decidir('a2', current_setting('t.c_venc')::bigint, 'aprovar') $$, 'P0001', 'receipt_not_claimed',
  'outro auditor não decide o cupom reservado');
select throws_ok($$ select pg_temp.liberar('a2', current_setting('t.c_venc')::bigint) $$, 'P0001', 'receipt_not_claimed',
  'outro auditor não libera o cupom reservado');
update public.receipts set claimed_until = now() - interval '1 second' where id = current_setting('t.c_venc')::bigint;
select throws_ok($$ select pg_temp.decidir('a1', current_setting('t.c_venc')::bigint, 'aprovar') $$, 'P0001', 'receipt_not_claimed',
  'com a reserva vencida, a decisão é recusada');
select throws_ok($$ select pg_temp.decidir('a1', -1, 'aprovar') $$, 'P0002', 'receipt_not_found', 'cupom inexistente');
select throws_ok(format($$ select pg_temp.abrir('a1', %s) $$, current_setting('t.c_dup')), 'P0001', 'receipt_not_pending',
  'cupom já decidido não é aberto de novo');

-- =====================================================================================================================
-- Teto de decisões por hora (S06-P9), por pessoa. O valor real é 300 (conferido acima); aqui o teste fixa 90 na
-- transação para exercitar o mecanismo com poucos cupons.
-- =====================================================================================================================
update public.settings set valor = '90' where chave = 'mod_decisoes_hora';
insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados, status,
                             rejection_reason_id, reviewed_by, reviewed_at)
select pg_temp.u(20), lpad((1000000 + n)::text, 44, '7'), '12345678000190', 'SP', '2610', '001', lpad(n::text, 9, '0'), 1,
       'reprovado', pg_temp.motivo('Cupom fora'), pg_temp.u(2), now() - interval '30 minutes'
  from generate_series(1, 89) as n;
insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados, status,
                             rejection_reason_id, reviewed_by, reviewed_at)
select pg_temp.u(20), lpad((2000000 + n)::text, 44, '7'), '12345678000190', 'SP', '2610', '001', lpad(n::text, 9, '0'), 1,
       'reprovado', pg_temp.motivo('Cupom fora'), pg_temp.u(2), now() - interval '61 minutes'
  from generate_series(1, 30) as n;
select set_config('t.cap1', pg_temp.cupom(20, 0)::text, true);
select set_config('t.cap2', pg_temp.cupom(20, 0)::text, true);
select pg_temp.preparar('a2', current_setting('t.cap1')::bigint);
select is(pg_temp.decidir('a2', current_setting('t.cap1')::bigint, 'aprovar') ->> 'status', 'aprovado',
  'com 89 decisões na última hora (as de mais de 1 h não contam), a 90ª passa');
select throws_ok($$ select pg_temp.proximo('a2') $$, 'P0001', 'decision_cap', 'no teto, o próximo cupom é recusado');
select pg_temp.preparar('a2', current_setting('t.cap2')::bigint);
select is(array[pg_temp.decidir('a2', current_setting('t.cap2')::bigint, 'aprovar'),
                pg_temp.decidir('a2', current_setting('t.cap2')::bigint, 'reprovar', pg_temp.motivo('Foto'))],
  array_fill('{"ok": false, "motivo": "decision_cap"}'::jsonb, array[2]), 'a 91ª e a 92ª decisões voltam decision_cap (devolvidas)');
select results_eq(
  $$ select alerta, dados from public.audit_log where acao = 'teto_decisoes_atingido' and actor = pg_temp.u(2) order by id $$,
  $$ values (true, '{"decisoes": 90, "teto": 90}'::jsonb), (false, '{"decisoes": 90, "teto": 90}'::jsonb) $$,
  'cada recusa no teto vai para a auditoria; o alerta à gestão sai uma vez por hora');
select is((select status from public.receipts where id = current_setting('t.cap2')::bigint), 'em_analise', 'o cupom continua em análise');

-- Pela API, ninguém chama as funções da moderação (nem o auditor com a própria sessão).
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(1), 'role', 'authenticated', 'aal', 'aal2',
                                                          'session_id', pg_temp.sid('a1'))::text, true);
set local role authenticated;
select throws_ok($$ select public.claim_next_receipt('73000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000000', null) $$,
  '42501', null, 'auditor não chama claim_next_receipt direto pela API');
select throws_ok($$ select public.review_receipt('73000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000000', 1, 'aprovar', null, null, null) $$,
  '42501', null, 'auditor não chama review_receipt direto pela API');
select throws_ok($$ select pagina_resultado from public.receipts $$, '42501', null, 'participante e equipe não leem o resultado da página');
reset role;

select * from finish();
rollback;
