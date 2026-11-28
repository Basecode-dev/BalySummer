-- gestao_audita (12/11/2026, pedido do responsável): a gestão tem os poderes do auditor. Modera cupons (fila, abrir,
-- ver, foto, ficha, motivos, decidir e liberar) e confere os pedidos de resgate (fila, pedido, confirmar, devolver e
-- cancelar o que está em conferência), com as mesmas regras (conflito de interesse, foto vista, auditoria). A leitura
-- continua fora; a logística, fora da moderação (desde a S-20, ela também confere os resgates: pgTAP 052);
-- `private.papel` continua sem hierarquia; as faixas continuam só do administrador.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('e9000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('gestao-audita:' || p, 'sha256'), 'hex');
$$;
create function pg_temp.cifra(p text) returns text language sql immutable as $$
  select 'v1:aXY=:' || encode(convert_to(p, 'UTF8'), 'base64') || ':dGFn';
$$;

update public.settings set valor = 'false' where chave = 'modo_instabilidade';

-- P1 e P2 participantes; G gestão; R leitura; L logística; M gestão no mesmo aparelho de P2 (conflito).
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 'gestao-audita-' || n || '@teste.local', now() from unnest(array[1, 2, 20, 21, 22, 23]) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem) values
  (pg_temp.u(1), 'Paula Gestão', pg_temp.h('cpf-p1'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste'),
  (pg_temp.u(2), 'Pedro Gestão', pg_temp.h('cpf-p2'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste');
insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, ativado_em) values
  (pg_temp.u(20), 'gestao',    'Gil Gestão',    pg_temp.h('cpf-g'), 'teste', now()),
  (pg_temp.u(21), 'leitura',   'Rui Leitura',   pg_temp.h('cpf-r'), 'teste', now()),
  (pg_temp.u(22), 'logistica', 'Lia Logística', pg_temp.h('cpf-l'), 'teste', now()),
  (pg_temp.u(23), 'gestao',    'Mel Gestão',    pg_temp.h('cpf-m'), 'teste', now());
insert into private.staff_devices (device_hash, user_id) values (pg_temp.h('aparelho-m'), pg_temp.u(23));
insert into private.devices (device_hash, user_id) values (pg_temp.h('aparelho-m'), pg_temp.u(2));
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('p1', pg_temp.u(1), tests.sessao(pg_temp.u(1))),
  ('p2', pg_temp.u(2), tests.sessao(pg_temp.u(2))),
  ('g', pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '0', true)),
  ('r', pg_temp.u(21), tests.sessao(pg_temp.u(21), 'aal2', interval '0', true)),
  ('l', pg_temp.u(22), tests.sessao(pg_temp.u(22), 'aal2', interval '0', true)),
  ('m', pg_temp.u(23), tests.sessao(pg_temp.u(23), 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;

-- Cupom em análise com item, foto e upload processado (como na 030); devolve o id.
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
  values (pg_temp.u(p_dono), lpad(v_n::text, 44, '9'), '12345678000190', 'SP', '2611', '001', lpad(v_n::text, 9, '0'), 2)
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
insert into c values ('c1', pg_temp.cupom(1)), ('c2', pg_temp.cupom(2));
create function pg_temp.c(p text) returns bigint language sql as $$ select c.id from c where c.nome = p $$;
create function pg_temp.foto_id(p_id bigint) returns uuid language sql as $$
  select u.id from private.uploads_emitidos u join private.receipt_photos f on f.id = u.photo_id where f.receipt_id = p_id;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- As 15 funções e as telas
-- ---------------------------------------------------------------------------------------------------------------------
select is((select count(*)::integer from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname = any (array['moderation_queue_stats', 'claim_next_receipt', 'claim_receipt',
                                         'receipt_for_review', 'receipt_photo_path', 'receipt_photo_view',
                                         'participant_sheet_for_review', 'rejection_reasons_staff', 'review_receipt',
                                         'release_receipt'])
              and pg_get_functiondef(p.oid) like '%private.papel(p_user_id, p_session_id, ''auditor'', ''gestao'')%')
          -- S-20: as 5 da conferência aceitam também a logística (o texto exato dos três papéis está no pgTAP 052).
          + (select count(*)::integer from pg_proc p
              where p.pronamespace = 'public'::regnamespace
                and p.proname = any (array['redemptions_for_review', 'redemption_review_detail', 'release_redemption',
                                           'return_redemption', 'cancel_redemption'])
                and pg_get_functiondef(p.oid)
                    like '%private.papel(p_user_id, p_session_id, ''auditor'', ''gestao'', ''logistica'')%'),
  15, 'as 10 funções da moderação aceitam só auditor e gestão; as 5 da conferência, também a logística (S-20)');
select ok(private.telas_do_papel('gestao') @> array['moderacao', 'conferencia', 'participantes']
          and not private.telas_do_papel('leitura') && array['moderacao', 'conferencia', 'participantes']
          and not private.telas_do_papel('logistica') && array['moderacao']
          and private.telas_do_papel('logistica') @> array['conferencia', 'participantes'],
  'a gestão ganha Moderação, Auditar resgates e Participantes (S-24); a leitura, nenhuma delas; a logística, sem '
  'Moderação (S-20), mas com Participantes (S-25: ela é o SAC)');
select ok(not private.papel(pg_temp.uid('g'), pg_temp.sid('g'), 'auditor'),
  'private.papel continua sem hierarquia: a gestão não "é" auditor');
select ok(private.eh_adm(pg_temp.uid('g'), pg_temp.sid('g')), 'a gestão administra as faixas (gestao_administra_e_teto_300, 24/11)');

-- ---------------------------------------------------------------------------------------------------------------------
-- Moderação pela gestão
-- ---------------------------------------------------------------------------------------------------------------------
select ok(public.moderation_queue_stats(pg_temp.uid('g'), pg_temp.sid('g')) ? 'total', 'a gestão vê a fila');
select ok(jsonb_array_length(public.rejection_reasons_staff(pg_temp.uid('g'), pg_temp.sid('g'))) >= 0,
  'a gestão lista os motivos');
select is(public.claim_receipt(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c1'), 'conferência pela gestão') ->> 'id',
  pg_temp.c('c1')::text, 'a gestão abre o cupom pelo protocolo');
select is((public.receipt_for_review(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c1')) ->> 'id'), pg_temp.c('c1')::text,
  'a gestão vê o cupom reservado');
select ok(public.participant_sheet_for_review(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c1'), null, 20) ? 'participante',
  'a gestão abre a ficha');
select is(public.receipt_photo_path(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c1'), pg_temp.foto_id(pg_temp.c('c1'))) ->> 'ok',
  'true', 'a gestão pede o caminho da foto');
select is(public.receipt_photo_view(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c1'), pg_temp.foto_id(pg_temp.c('c1'))) ->> 'ok',
  'true', 'a gestão registra a vista da foto');
select is(public.review_receipt(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c1'), 'aprovar', null, null, null) ->> 'status',
  'aprovado', 'a gestão aprova o cupom');
select results_eq(
  $$ select reviewed_by, pontos_aprovados from public.receipts where id = pg_temp.c('c1') $$,
  $$ values (pg_temp.u(20), 2) $$,
  'a decisão fica com o nome de quem decidiu (a gestão) e os pontos do cupom');
select is(public.claim_receipt(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c2'), 'conferência pela gestão') ->> 'id',
  pg_temp.c('c2')::text, 'a gestão abre outro cupom');
select is(public.release_receipt(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c2'), null) ->> 'ok', 'true',
  'a gestão libera a reserva');
select is(public.claim_receipt(pg_temp.uid('m'), pg_temp.sid('m'), pg_temp.c('c2'), 'conferência pela gestão'),
  '{"ok": false, "motivo": "conflict_of_interest"}'::jsonb,
  'o conflito de interesse vale para a gestão (mesmo aparelho do participante)');
select throws_ok($$ select public.moderation_queue_stats(pg_temp.uid('r'), pg_temp.sid('r')) $$, '42501', 'forbidden',
  'a leitura continua sem moderar');

-- ---------------------------------------------------------------------------------------------------------------------
-- Conferência dos pedidos de resgate pela gestão
-- ---------------------------------------------------------------------------------------------------------------------
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo)
values ('Faixa Gestão A', 98610, 'Modelo GA', 10, 10, false), ('Faixa Gestão B', 98620, 'Modelo GB', 10, 10, false);
create temp table b (nome text primary key, id bigint not null) on commit drop;
insert into b
select x.nome, private.conceder_brinde(pg_temp.u(1), w.id, w.nome, w.faixa_pontos, pg_temp.u(1))
  from (values ('a', 'Faixa Gestão A'), ('b', 'Faixa Gestão B')) as x (nome, faixa)
  join public.reward_products w on w.nome = x.faixa and w.created_at = now();
update public.reward_products set reservado = 1 where nome like 'Faixa Gestão %' and created_at = now();
-- regulamento_vs3: com o endereço e o celular no Perfil, os dois brindes vão sozinhos para a conferência.
select public.set_profile_address(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.cifra('end-a'), pg_temp.h('end-a'));
select public.set_profile_data(pg_temp.uid('p1'), pg_temp.sid('p1'), 'Paula Gestão', '1990-01-15', pg_temp.cifra('cel'), 'SP');
create function pg_temp.b(p text) returns bigint language sql as $$ select b.id from b where b.nome = p $$;

select ok((select count(*) from jsonb_array_elements(
             public.redemptions_for_review(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.b('a') - 1, 200) -> 'itens') as i
            where (i ->> 'id')::bigint in (pg_temp.b('a'), pg_temp.b('b'))) = 2,
  'a gestão vê a fila da conferência');
select is(public.redemption_review_detail(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.b('a')) ->> 'endereco_enc',
  pg_temp.cifra('end-a'), 'a gestão abre o pedido');
select is(public.release_redemption(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.b('a')) ->> 'status', 'aprovado',
  'a gestão confirma o pedido (vai para a logística)');
select is(public.cancel_redemption(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.b('b'), 'suspeita de fraude no cadastro') ->> 'status',
  'cancelado', 'a gestão cancela o pedido em conferência');
select throws_ok($$ select public.moderation_queue_stats(pg_temp.uid('l'), pg_temp.sid('l')) $$, '42501', 'forbidden',
  'a logística continua sem moderar (a conferência dela é a S-20, pgTAP 052)');

select * from finish();
rollback;
