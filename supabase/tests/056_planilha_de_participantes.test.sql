-- planilha_de_participantes (S-24, P-349 e P-350, 28/11/2026): a planilha de participantes do painel (auditor, auditor
-- administrador e gestão; desde a S-25, de 28/11, também a logística, que é o SAC; a leitura fora), com a busca pelo
-- nome (sem acento nem maiúsculas; `%`, `_` e `\` literais; termo de 3 a 60 caracteres depois de aparar), a ordem
-- alfabética, o cursor, sem anonimizados e a contagem de cupons; a pessoa e os cupons dela, com a auditoria da
-- abertura; o cupom em qualquer situação, sem reserva, com o conflito de interesse e a auditoria de cada abertura; a
-- foto sem reserva; a recusa com o motivo interno (`reject_receipt`: só a equipe vê) e a reavaliação pela gestão
-- (`reapprove_receipt`), com cada recusa, o crédito, o teto e a faixa como na moderação.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou (o prefixo
-- `zzzs24` dos nomes só existe aqui).
begin;
create extension if not exists pgtap with schema extensions;
select plan(145);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('56000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('planilha-participantes:' || p, 'sha256'), 'hex');
$$;

update public.settings set valor = 'false' where chave = 'modo_instabilidade';
-- O fim do cadastro daqui a 30 dias, no formato do parâmetro (com o fuso de Brasília): a gestão ainda devolve (S-14).
update public.settings
   set valor = to_jsonb(to_char((now() + interval '30 days') at time zone 'America/Sao_Paulo',
                                'YYYY-MM-DD"T"HH24:MI:SS') || '-03:00')
 where chave = 'cadastro_fim';
-- Só a faixa deste arquivo vale (como no 027): as do banco ficam inativas até o rollback.
update public.reward_products set ativo = false where ativo;
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo) values
  ('Faixa S24', 150, 'Ioiô S24', 10, 5, true);
insert into public.products (sku, nome, embalagem, pontos, qtd_alerta, ordem) values
  ('s24_um', 'Produto S24 Um', '1 un', 1, 50, 904);

-- P1 a P7 participantes. P3 sinalizado; P4 impedido (CPF na lista da Baly); P5 anonimizado, com o nome ainda gravado
-- (a lista prova que o filtro é a anonimização, e não o nome nulo). Equipe: A e B auditores, AD auditor administrador,
-- G e M gestão (M no mesmo aparelho de P6), L logística e R leitura.
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 's24-' || n || '@teste.local', now() - interval '10 days'
  from unnest(array[1, 2, 3, 4, 5, 6, 7, 20, 21, 22, 23, 24, 25, 26]) as n;
insert into private.staff_impedidos (cpf_hash, origem) values (pg_temp.h('cpf-4'), 'teste');
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, uf, status, origem, anonimizado_em, created_at)
select pg_temp.u(x.n), x.nome, pg_temp.h('cpf-' || x.n),
       case when x.anon then null else 'v1:aXY=:Y2lmcmE=:dGFn' end,
       case when x.anon then null else date '1990-01-15' end,
       x.uf, x.st, 'teste', case when x.anon then now() end, now() - make_interval(days => 10 + x.n)
  from (values (1, 'Zzzs24 Beta', 'SP', 'ativo', false), (2, 'Zzzs24 Ândrea', 'RJ', 'ativo', false),
               (3, 'zzzs24 ALFA', 'MG', 'sinalizado', false), (4, 'Zzzs24 Çelso', 'SP', 'ativo', false),
               (5, 'Zzzs24 Anônimo', null, 'bloqueado', true), (6, 'Zzzs24 Dora', 'BA', 'ativo', false),
               (7, 'Zzzs24 Cem%_Por\cento', 'PR', 'ativo', false)) as x (n, nome, uf, st, anon);
insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, ativado_em, adm) values
  (pg_temp.u(20), 'auditor',   'Ana S24',  pg_temp.h('cpf-a'),  'teste', now(), false),
  (pg_temp.u(21), 'auditor',   'Adão S24', pg_temp.h('cpf-ad'), 'teste', now(), true),
  (pg_temp.u(22), 'gestao',    'Gil S24',  pg_temp.h('cpf-g'),  'teste', now(), false),
  (pg_temp.u(23), 'gestao',    'Mel S24',  pg_temp.h('cpf-m'),  'teste', now(), false),
  (pg_temp.u(24), 'logistica', 'Lia S24',  pg_temp.h('cpf-l'),  'teste', now(), false),
  (pg_temp.u(25), 'leitura',   'Rui S24',  pg_temp.h('cpf-r'),  'teste', now(), false),
  (pg_temp.u(26), 'auditor',   'Bia S24',  pg_temp.h('cpf-b'),  'teste', now(), false);
insert into private.staff_devices (device_hash, user_id) values (pg_temp.h('aparelho-m'), pg_temp.u(23));
insert into private.devices (device_hash, user_id) values (pg_temp.h('aparelho-m'), pg_temp.u(6));
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('p1', pg_temp.u(1), tests.sessao(pg_temp.u(1))),
  ('a',  pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '0', true)),
  ('ad', pg_temp.u(21), tests.sessao(pg_temp.u(21), 'aal2', interval '0', true)),
  ('g',  pg_temp.u(22), tests.sessao(pg_temp.u(22), 'aal2', interval '0', true)),
  ('m',  pg_temp.u(23), tests.sessao(pg_temp.u(23), 'aal2', interval '0', true)),
  ('l',  pg_temp.u(24), tests.sessao(pg_temp.u(24), 'aal2', interval '0', true)),
  ('r',  pg_temp.u(25), tests.sessao(pg_temp.u(25), 'aal2', interval '0', true)),
  ('b',  pg_temp.u(26), tests.sessao(pg_temp.u(26), 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;

-- Cupom em análise de `p_qtd` pontos (s24_um × p_qtd), enviado há `p_dias` dias, com a foto em uso e o upload
-- processado; devolve o id.
create temp sequence chaves;
create function pg_temp.cupom(p_dono integer, p_dias integer, p_qtd integer default 20) returns bigint
language plpgsql as $$
declare
  v_n    bigint := nextval('chaves');
  v_id   bigint;
  v_foto bigint;
  v_up   uuid := gen_random_uuid();
  v_path text := pg_temp.u(p_dono)::text || '/' || v_up::text || '.jpg';
begin
  insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados,
                               created_at)
  values (pg_temp.u(p_dono), lpad(v_n::text, 44, '7'), '12345678000190', 'SP', '2611', '001', lpad(v_n::text, 9, '0'),
          p_qtd, now() - make_interval(days => p_dias, secs => v_n))
  returning id into v_id;
  insert into public.receipt_items (receipt_id, user_id, sku, qtd, pontos_unit)
  values (v_id, pg_temp.u(p_dono), 's24_um', p_qtd, 1);
  insert into private.receipt_photos (receipt_id, user_id, path, ordem, bytes, largura, altura, sha256)
  values (v_id, pg_temp.u(p_dono), v_path, 1, 1000, 100, 100, pg_temp.h('foto-' || v_n))
  returning id into v_foto;
  insert into private.uploads_emitidos (id, user_id, path, status, photo_id, ip_hash, expira_em, processado_em)
  values (v_up, pg_temp.u(p_dono), v_path, 'processado', v_foto, repeat('e', 64), now(), now());
  return v_id;
end $$;
-- Pontos já creditados (um cupom aprovado há 30 dias, direto no livro-razão, como no 027).
create function pg_temp.credito(p_dono integer, p_pontos integer) returns void language plpgsql as $$
declare
  v_n  bigint := nextval('chaves');
  v_id bigint;
begin
  insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, status, pontos_declarados,
                               pontos_aprovados, pontos_creditados, reviewed_at, created_at)
  values (pg_temp.u(p_dono), lpad(v_n::text, 44, '7'), '12345678000190', 'SP', '2611', '001', lpad(v_n::text, 9, '0'),
          'aprovado', p_pontos, p_pontos, p_pontos, now() - interval '29 days', now() - interval '30 days')
  returning id into v_id;
  insert into public.points_ledger (user_id, tipo, valor, receipt_id)
  values (pg_temp.u(p_dono), 'credito_cupom', p_pontos, v_id);
end $$;
-- O motivo genérico da recusa (o único que o participante vê).
create function pg_temp.generico() returns smallint language sql as $$
  select m.id from public.rejection_reasons m where m.texto = 'O cupom não foi aprovado na análise.'
$$;
-- Já recusado pela auditora A há um dia (direto na tabela), com o motivo interno.
create function pg_temp.recusado(p_dono integer, p_dias integer, p_motivo text, p_bloqueia boolean default true)
returns bigint language plpgsql as $$
declare
  v_id bigint := pg_temp.cupom(p_dono, p_dias);
begin
  update public.receipts r
     set status = 'reprovado', rejection_reason_id = pg_temp.generico(), reviewed_by = pg_temp.u(20),
         reviewed_at = now() - interval '1 day', bloqueia_chave = p_bloqueia, motivo_interno = p_motivo
   where r.id = v_id;
  return v_id;
end $$;

-- P1: crédito de 140 e c1 a c5 (c3 aprovado, c4 devolvido); P2: crédito de 195 e d1 e d2 recusados; r3, r4 e r6 recusados
-- de P3 (sinalizado), P4 (impedido) e P6 (ligado a M); de P7: c7a e c7x em análise e r7a (já reenviado), r7b (a chave
-- presa por outro cupom), r7c (página obrigatória) e r7d (página registrada como "diverge"), recusados.
select pg_temp.credito(1, 140), pg_temp.credito(2, 195);
create temp table c (nome text primary key, id bigint not null) on commit drop;
insert into c values ('c1', pg_temp.cupom(1, 5));
insert into c values ('c2', pg_temp.cupom(1, 4));
insert into c values ('c3', pg_temp.cupom(1, 3));
insert into c values ('c4', pg_temp.cupom(1, 2));
insert into c values ('c5', pg_temp.cupom(1, 1));
insert into c values ('d1', pg_temp.recusado(2, 5, 'itens'));
insert into c values ('d2', pg_temp.recusado(2, 3, 'foto'));
insert into c values ('r3', pg_temp.recusado(3, 5, 'foto'));
insert into c values ('r4', pg_temp.recusado(4, 5, 'periodo'));
insert into c values ('r6', pg_temp.recusado(6, 5, 'produto'));
insert into c values ('c7a', pg_temp.cupom(7, 9));
insert into c values ('c7x', pg_temp.cupom(7, 8));
insert into c values ('r7a', pg_temp.recusado(7, 7, 'foto', false));
insert into c values ('r7b', pg_temp.recusado(7, 6, 'outro', false));
insert into c values ('r7c', pg_temp.recusado(7, 5, 'itens'));
insert into c values ('r7d', pg_temp.recusado(7, 4, 'itens'));
create function pg_temp.c(p text) returns bigint language sql as $$ select c.id from c where c.nome = p $$;

update public.receipts
   set status = 'aprovado', pontos_aprovados = 20, pontos_creditados = 20, reviewed_by = pg_temp.u(20),
       reviewed_at = now() - interval '1 day'
 where id = pg_temp.c('c3');
insert into private.receipt_returns (receipt_id, user_id, motivo, status_anterior, devolvido_por, justificativa,
                                     itens_antes, pontos_antes)
values (pg_temp.c('c4'), pg_temp.u(1), 'itens', 'reprovado', pg_temp.u(22), 'Devolvido no teste da S-24.', '[]'::jsonb,
        20);
update public.receipts set status = 'devolvido' where id = pg_temp.c('c4');
-- O reenvio de r7a (fica com a chave) e um cupom de P6 com a chave de r7b.
insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados, reenvio_de)
select r.user_id, r.access_key, r.cnpj, r.uf, r.emitido_aamm, r.serie, r.numero, r.pontos_declarados, r.id
  from public.receipts r where r.id = pg_temp.c('r7a');
insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados)
select pg_temp.u(6), r.access_key, r.cnpj, r.uf, r.emitido_aamm, r.serie, '999999999', r.pontos_declarados
  from public.receipts r where r.id = pg_temp.c('r7b');
update public.receipts set pagina_obrigatoria = true, pagina_motivos = array['risco_alto'] where id = pg_temp.c('r7c');
update public.receipts set pagina_resultado = 'diverge', pagina_por = pg_temp.u(20), pagina_em = now() - interval '1 day'
 where id = pg_temp.c('r7d');
-- A foto de c3 substituída numa correção (S-14: fica no cupom com `ordem` nula).
with f as (
  insert into private.receipt_photos (receipt_id, user_id, path, ordem, bytes, largura, altura, sha256)
  values (pg_temp.c('c3'), pg_temp.u(1), pg_temp.u(1)::text || '/' || 'aaaaaaaa-0000-4000-8000-000000000056.jpg', null,
          1000, 100, 100, pg_temp.h('foto-antiga'))
  returning id, path)
insert into private.uploads_emitidos (id, user_id, path, status, photo_id, ip_hash, expira_em, processado_em)
select 'aaaaaaaa-0000-4000-8000-000000000056', pg_temp.u(1), f.path, 'processado', f.id, repeat('e', 64), now(), now()
  from f;
-- Revisão (28/11): r5 recusado de P5 (anonimizado, com a foto ainda guardada: P-102); r6b recusado antigo de P6 que
-- soltava a chave (sem reenvio e com a chave livre); r7e recusado de P7 já devolvido uma vez e corrigido (a devolução é
-- única); c7e estornado (o CHECK aceita; nenhuma função chega lá ainda, P-174).
insert into c values ('r5', pg_temp.recusado(5, 6, 'fraude'));
insert into c values ('r6b', pg_temp.recusado(6, 3, 'itens', false));
insert into c values ('r7e', pg_temp.recusado(7, 3, 'itens'));
insert into private.receipt_returns (receipt_id, user_id, motivo, status_anterior, devolvido_por, devolvido_em,
                                     itens_antes, pontos_antes, corrigido_em, foto_nova, idem_correcao)
values (pg_temp.c('r7e'), pg_temp.u(7), 'itens', 'em_analise', pg_temp.u(20), now() - interval '3 days', '[]'::jsonb,
        20, now() - interval '2 days', false, gen_random_uuid());
insert into c values ('c7e', pg_temp.cupom(7, 2));
update public.receipts
   set status = 'estornado', pontos_aprovados = 20, reviewed_by = pg_temp.u(20), reviewed_at = now() - interval '1 day'
 where id = pg_temp.c('c7e');

create function pg_temp.foto_id(p_id bigint) returns uuid language sql as $$
  select u.id from private.uploads_emitidos u join private.receipt_photos f on f.id = u.photo_id
   where f.receipt_id = p_id and f.ordem is not null;
$$;
create function pg_temp.foto_antiga(p_id bigint) returns uuid language sql as $$
  select u.id from private.uploads_emitidos u join private.receipt_photos f on f.id = u.photo_id
   where f.receipt_id = p_id and f.ordem is null;
$$;
create function pg_temp.caminho(p_id bigint) returns text language sql as $$
  select f.path from private.receipt_photos f where f.receipt_id = p_id and f.ordem is not null;
$$;
create function pg_temp.us(variadic p integer[]) returns uuid[] language sql as $$
  select array_agg(pg_temp.u(x.n) order by x.o) from unnest(p) with ordinality as x (n, o);
$$;
-- Os participantes deste arquivo numa página da lista, na ordem em que vieram.
create function pg_temp.ids(p jsonb) returns uuid[] language sql as $$
  select coalesce(array_agg((x.i ->> 'id')::uuid order by x.o), '{}')
    from jsonb_array_elements(p -> 'itens') with ordinality as x (i, o)
   where (x.i ->> 'id')::uuid in (select pg_temp.u(n) from generate_series(1, 7) as n);
$$;
create function pg_temp.lista(p text, p_busca text, p_chave text default null, p_id uuid default null,
                              p_limite integer default 50) returns jsonb language sql as $$
  select public.participants_list(pg_temp.uid(p), pg_temp.sid(p), p_busca, p_chave, p_id, p_limite);
$$;
create function pg_temp.pessoa(p text, p_dono integer, p_em timestamptz default null, p_id bigint default null,
                               p_limite integer default 50) returns jsonb language sql as $$
  select public.participant_for_staff(pg_temp.uid(p), pg_temp.sid(p), pg_temp.u(p_dono), p_em, p_id, p_limite);
$$;
create function pg_temp.ver(p text, p_cupom text) returns jsonb language sql as $$
  select public.receipt_for_staff(pg_temp.uid(p), pg_temp.sid(p), pg_temp.c(p_cupom));
$$;
create function pg_temp.vista(p text, p_cupom text) returns jsonb language sql as $$
  select public.receipt_photo_view_for_staff(pg_temp.uid(p), pg_temp.sid(p), pg_temp.c(p_cupom),
                                             pg_temp.foto_id(pg_temp.c(p_cupom)));
$$;
create function pg_temp.reavaliar(p text, p_cupom text, p_decisao text default 'aprovar', p_itens jsonb default null,
                                  p_pagina text default null, p_just text default 'Conferido de novo pela gestão.')
returns jsonb language sql as $$
  select public.reapprove_receipt(pg_temp.uid(p), pg_temp.sid(p), pg_temp.c(p_cupom), p_decisao, p_itens, p_pagina,
                                  p_just);
$$;
-- Reserva pelo protocolo e registra a vista da foto (o caminho da moderação antes de decidir).
create function pg_temp.abrir(p text, p_cupom text) returns void language plpgsql as $$
begin
  perform public.claim_receipt(pg_temp.uid(p), pg_temp.sid(p), pg_temp.c(p_cupom), 'teste da planilha S24');
  perform public.receipt_photo_view(pg_temp.uid(p), pg_temp.sid(p), pg_temp.c(p_cupom),
                                    pg_temp.foto_id(pg_temp.c(p_cupom)));
end $$;

-- =====================================================================================================================
-- 1. Estrutura, quem executa e as telas
-- =====================================================================================================================
select col_type_is('public', 'receipts', 'motivo_interno', 'text', 'receipts.motivo_interno é texto');
select ok(not has_column_privilege('authenticated', 'public.receipts', 'motivo_interno', 'SELECT')
          and not has_column_privilege('anon', 'public.receipts', 'motivo_interno', 'SELECT'),
  'o motivo interno fica fora do GRANT de coluna do participante (e do visitante)');
select results_eq(
  $$ select p.proname::text collate "default", has_function_privilege('anon', p.oid, 'EXECUTE'),
            has_function_privilege('authenticated', p.oid, 'EXECUTE'),
            has_function_privilege('service_role', p.oid, 'EXECUTE')
       from pg_proc p
      where p.pronamespace = 'public'::regnamespace
        and p.proname in ('participants_list', 'participant_for_staff', 'receipt_for_staff',
                          'receipt_photo_path_for_staff', 'receipt_photo_view_for_staff', 'reject_receipt',
                          'reapprove_receipt')
      order by p.proname $$,
  $$ values ('participant_for_staff', false, false, true), ('participants_list', false, false, true),
            ('reapprove_receipt', false, false, true), ('receipt_for_staff', false, false, true),
            ('receipt_photo_path_for_staff', false, false, true), ('receipt_photo_view_for_staff', false, false, true),
            ('reject_receipt', false, false, true) $$,
  'funções novas: só service_role executa (uma assinatura de cada)');
select is(private.nome_chave('ÁÀÂÃÄ áàâãä ÉÈÊË éèêë ÍÌÎÏ íìîï ÓÒÔÕÖ óòôõö ÚÙÛÜ úùûü Çç Ññ Zé'),
  'aaaaa aaaaa eeee eeee iiii iiii ooooo ooooo uuuu uuuu cc nn ze', 'nome_chave: minúsculas e sem acento');
select ok((select p.provolatile = 'i' from pg_proc p where p.oid = 'private.nome_chave(text)'::regprocedure)
          and (select e.extnamespace = 'extensions'::regnamespace from pg_extension e where e.extname = 'pg_trgm'),
  'nome_chave é imutável (vai no índice) e o pg_trgm fica no schema extensions');
select results_eq(
  $$ select i.indexname::text collate "default", i.indexdef like '%USING gin %gin_trgm_ops%',
            i.indexdef like '%WHERE (anonimizado_em IS NULL)'
       from pg_indexes i
      where i.schemaname = 'public' and i.tablename = 'profiles'
        and i.indexname in ('profiles_nome_chave_idx', 'profiles_nome_trgm_idx')
      order by 1 $$,
  $$ values ('profiles_nome_chave_idx', false, true), ('profiles_nome_trgm_idx', true, true) $$,
  'índices da planilha: a ordem e o cursor (btree) e a busca por trecho (GIN trigrama), só dos não anonimizados');
select results_eq(
  $$ select x.m, private.texto_do_motivo_interno(x.m)
       from unnest(array['itens', 'foto', 'periodo', 'fraude', 'produto', 'outro', 'x']) with ordinality as x (m, o)
      order by x.o $$,
  $$ values ('itens', 'Itens não conferem com o cupom'), ('foto', 'Foto ilegível ou cortada'),
            ('periodo', 'Cupom fora do período'), ('fraude', 'Suspeita de fraude'),
            ('produto', 'Produto não participante'), ('outro', 'Outro'), ('x', null) $$,
  'os textos dos motivos internos (código desconhecido: nulo)');
select ok('participantes' = any (private.telas_do_papel('auditor'))
          and 'participantes' = any (private.telas_do_papel('gestao'))
          and 'participantes' = any (private.telas_do_papel('logistica'))
          and not 'participantes' = any (private.telas_do_papel('leitura')),
  'a tela Participantes: auditor, gestão e logística (S-25: a logística é o SAC); a leitura, não');
select ok((public.staff_me(pg_temp.uid('ad'), pg_temp.sid('ad')) -> 'telas') ? 'participantes'
          and (public.staff_me(pg_temp.uid('l'), pg_temp.sid('l')) -> 'telas') ? 'participantes'
          and not (public.staff_me(pg_temp.uid('r'), pg_temp.sid('r')) -> 'telas') ? 'participantes',
  'admin eu: o auditor administrador e a logística têm Participantes; a leitura, não');
-- S-25: a logística entrou só nas cinco leituras; recusar e reavaliar continuam sem ela (e a devolução, só da gestão).
select is((select array_agg(p.proname::text order by p.proname)
             from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname = any (array['participants_list', 'participant_for_staff', 'receipt_for_staff',
                                         'receipt_photo_path_for_staff', 'receipt_photo_view_for_staff',
                                         'reject_receipt', 'reapprove_receipt'])
              and pg_get_functiondef(p.oid) like '%''logistica''%'),
  array['participant_for_staff', 'participants_list', 'receipt_for_staff', 'receipt_photo_path_for_staff',
        'receipt_photo_view_for_staff'],
  'a logística está só nas 5 leituras da planilha (nem em recusar nem em reavaliar)');
select throws_ok($$ select public.return_rejected_receipt(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.c('c1'), 'itens',
                                                          'participante pediu pelo SAC') $$,
  '42501', 'forbidden', 'a logística não devolve cupom recusado para correção (só a gestão)');

-- =====================================================================================================================
-- 2. A planilha: busca, ordem, cursor, sem anonimizados e a contagem
-- =====================================================================================================================
select is(pg_temp.ids(pg_temp.lista('a', 'ZZZS24')), pg_temp.us(3, 2, 1, 4, 7, 6),
  'busca: maiúsculas e acentos não importam; ordem alfabética sem acento (Alfa, Ândrea, Beta, Çelso, Cem…, Dora); '
  'sem o anonimizado');
select is(pg_temp.ids(pg_temp.lista('a', null, 'zzzs24', '00000000-0000-0000-0000-000000000000', 6)),
  pg_temp.us(3, 2, 1, 4, 7, 6), 'sem busca: a página segue a ordem a partir do cursor e pula o anonimizado');
select is((select array_agg(k order by k collate "C")
             from jsonb_object_keys(pg_temp.lista('a', 'zzzs24 beta') -> 'itens' -> 0) as k),
  array['cadastro_em', 'cpf_enc', 'cupons', 'id', 'nome', 'situacao', 'uf'],
  'cada linha: id, nome, cpf_enc (o núcleo mascara e descarta), UF, situação, cadastro e cupons');
select results_eq(
  $$ select i ->> 'nome', i ->> 'uf', i ->> 'situacao', (i ->> 'cupons')::integer, (i ->> 'cadastro_em')::timestamptz,
            i ->> 'cpf_enc'
       from jsonb_array_elements(pg_temp.lista('g', 'zzzs24') -> 'itens') as i
      where (i ->> 'id')::uuid in (pg_temp.u(1), pg_temp.u(3))
      order by i ->> 'id' $$,
  $$ values ('Zzzs24 Beta', 'SP', 'ativo', 6, now() - interval '11 days', 'v1:aXY=:Y2lmcmE=:dGFn'),
            ('zzzs24 ALFA', 'MG', 'sinalizado', 1, now() - interval '13 days', 'v1:aXY=:Y2lmcmE=:dGFn') $$,
  'a linha (pela gestão): nome, UF do perfil, situação, número de cupons e a data do cadastro');
select is(pg_temp.ids(pg_temp.lista('a', 's24 ÂND')), pg_temp.us(2), 'busca por trecho, com acento e maiúsculas: Ândrea');
select is(pg_temp.ids(pg_temp.lista('a', 'zzzs24 ÇEL')), pg_temp.us(4), 'busca: Ç vale c (Çelso, e não Cem…)');
select is(pg_temp.ids(pg_temp.lista('a', 's24 a%a')), '{}'::uuid[], 'busca: % é literal (não casa Alfa nem Ândrea)');
select is(pg_temp.ids(pg_temp.lista('a', 's24 b_ta')), '{}'::uuid[], 'busca: _ é literal (não casa Beta)');
select is(pg_temp.ids(pg_temp.lista('a', 'm%_p')) || pg_temp.ids(pg_temp.lista('a', 'r\ce')), pg_temp.us(7, 7),
  'busca: %, _ e \ casam como texto (Cem%_Por\cento)');
select is(cardinality(pg_temp.ids(pg_temp.lista('ad', '  zZs  '))), 6,
  'busca: o termo é aparado (3 caracteres valem); o auditor administrador também lista');
select throws_ok($$ select pg_temp.lista('a', '  ab  ') $$, '22023', 'invalid_input',
  'busca: menos de 3 caracteres depois de aparar é recusada');
select throws_ok($$ select pg_temp.lista('a', repeat('a', 61)) $$, '22023', 'invalid_input',
  'busca: mais de 60 caracteres é recusada');

create temp table pg (n integer primary key, r jsonb not null) on commit drop;
insert into pg values (1, pg_temp.lista('a', 'zzzs24', null, null, 2));
insert into pg select 2, pg_temp.lista('a', 'zzzs24', r #>> '{proximo,chave}', (r #>> '{proximo,id}')::uuid, 2)
                 from pg where n = 1;
insert into pg select 3, pg_temp.lista('a', 'zzzs24', r #>> '{proximo,chave}', (r #>> '{proximo,id}')::uuid, 2)
                 from pg where n = 2;
select is((select r -> 'proximo' from pg where n = 1), jsonb_build_object('chave', 'zzzs24 andrea', 'id', pg_temp.u(2)),
  'página cheia: o cursor é a chave do nome e o id da última linha');
select is((select pg_temp.ids(r) from pg where n = 1) || (select pg_temp.ids(r) from pg where n = 2)
          || (select pg_temp.ids(r) from pg where n = 3), pg_temp.us(3, 2, 1, 4, 7, 6),
  'o cursor continua de onde parou, 2 por página');
select ok((select jsonb_typeof(r -> 'proximo') = 'null' and jsonb_array_length(r -> 'itens') = 2 from pg where n = 3),
  'a última página (cheia, sem mais ninguém) vem sem cursor');
select throws_ok($$ select pg_temp.lista('a', null, 'zzzs24', null) $$, '22023', 'invalid_input',
  'cursor pela metade é recusado');
-- 55 pessoas com um prefixo só deste teste, para a página cheia (o `p_limite` de 500 vira 50).
insert into auth.users (id, email, email_confirmed_at)
select ('56000000-0000-4000-8001-' || lpad(n::text, 12, '0'))::uuid, 's24-lote-' || n || '@teste.local', now()
  from generate_series(1, 55) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, uf, status, origem)
select ('56000000-0000-4000-8001-' || lpad(n::text, 12, '0'))::uuid, 'Qqqs24 Lote ' || lpad(n::text, 2, '0'),
       pg_temp.h('lote-' || n), 'v1:aXY=:Y2lmcmE=:dGFn', date '1990-01-15', 'SP', 'ativo', 'teste'
  from generate_series(1, 55) as n;
create temp table lote (n integer primary key, r jsonb not null) on commit drop;
insert into lote values (1, pg_temp.lista('g', 'qqqs24 lote', null, null, 500));
insert into lote select 2, pg_temp.lista('g', 'qqqs24 lote', r #>> '{proximo,chave}', (r #>> '{proximo,id}')::uuid, 500)
                   from lote where n = 1;
select results_eq(
  $$ select n, jsonb_array_length(r -> 'itens'), jsonb_typeof(r -> 'proximo') from lote order by n $$,
  $$ values (1, 50, 'object'::text), (2, 5, 'null') $$,
  'no máximo 50 por vez (o limite de 500 vira 50): 55 pessoas em 50 e 5, com o cursor só na primeira');
select is(pg_temp.lista('l', 'zzzs24'), pg_temp.lista('a', 'zzzs24'), 'a logística vê a mesma planilha do auditor (S-25)');
select throws_ok($$ select pg_temp.lista('r', 'zzzs24') $$, '42501', 'forbidden', 'a leitura não vê a planilha');
select throws_ok($$ select pg_temp.lista('p1', 'zzzs24') $$, '42501', 'forbidden', 'o participante não vê a planilha');

-- =====================================================================================================================
-- 3. A pessoa e os cupons dela
-- =====================================================================================================================
create temp table pp (n integer primary key, r jsonb not null) on commit drop;
insert into pp values (1, pg_temp.pessoa('a', 1, null, null, 2));
insert into pp select 2, pg_temp.pessoa('a', 1, (r #>> '{proximo,em}')::timestamptz, (r #>> '{proximo,id}')::bigint, 2)
                 from pp where n = 1;
select is((select r -> 'participante' from pp where n = 1),
  jsonb_build_object('id', pg_temp.u(1), 'nome', 'Zzzs24 Beta', 'cpf_enc', 'v1:aXY=:Y2lmcmE=:dGFn', 'uf', 'SP',
                     'situacao', 'ativo', 'cadastro_em', now() - interval '11 days', 'cupons', 6),
  'a pessoa: o cabeçalho como na lista (com o total de cupons)');
select is((select array_agg((x.i ->> 'id')::bigint order by pp.n, x.o)
             from pp cross join lateral jsonb_array_elements(pp.r -> 'cupons') with ordinality as x (i, o)),
  array[pg_temp.c('c5'), pg_temp.c('c4'), pg_temp.c('c3'), pg_temp.c('c2')],
  'os cupons da pessoa, do mais novo, 2 por página com o cursor');
select is((select array_agg(k order by k collate "C") from jsonb_object_keys((select r -> 'cupons' -> 0 from pp where n = 1)) as k),
  array['decidido_em', 'enviado_em', 'id', 'motivo_interno', 'pontos_aprovados', 'pontos_declarados', 'protocolo',
        'reavaliado', 'status'],
  'cada cupom: protocolo, situação, enviado, decidido, pontos declarados e aprovados, motivo interno e reavaliado');
select results_eq(
  $$ select a.dados from public.audit_log a
      where a.at = now() and a.acao = 'participante_consultado' and a.actor = pg_temp.u(20)
        and a.entidade = 'profiles' and a.entidade_id = pg_temp.u(1)::text
      order by a.id $$,
  $$ values ('{"pagina": "primeira"}'::jsonb), ('{"pagina": "seguinte"}'::jsonb) $$,
  'cada abertura da pessoa vai para a auditoria: a primeira página e as seguintes (o cursor não tem assinatura)');
-- Um cursor forjado (no futuro, com o maior id) traz o cabeçalho e os primeiros cupons: também é auditado.
select is(jsonb_array_length(pg_temp.pessoa('a', 2, now() + interval '100 years', 9223372036854775807) -> 'cupons'), 3,
  'um cursor forjado (no futuro, id enorme) traz a primeira página da pessoa');
select is((select count(*)::integer from public.audit_log a
            where a.at = now() and a.acao = 'participante_consultado' and a.actor = pg_temp.u(20)
              and a.entidade = 'profiles' and a.entidade_id = pg_temp.u(2)::text
              and a.dados = '{"pagina": "seguinte"}'::jsonb), 1,
  '... e também vai para a auditoria');
select is(private.audit_chaves('participante_consultado'), array['pagina'],
  'a Auditoria mostra só qual página da pessoa foi aberta (nenhum dado pessoal)');
select is(pg_temp.pessoa('m', 6), '{"ok": false, "motivo": "conflict_of_interest"}'::jsonb,
  'conflito de interesse: a pessoa ligada a quem consulta não abre (como o cupom)');
select results_eq(
  $$ select a.acao, a.dados, a.alerta from public.audit_log a
      where a.at = now() and a.actor = pg_temp.u(23) and a.entidade = 'profiles'
        and a.entidade_id = pg_temp.u(6)::text
      order by a.id $$,
  $$ values ('conflito_interesse_barrado'::text, '{"etapa": "pessoa", "ligacao": "aparelho"}'::jsonb, true) $$,
  '... vira alerta à gestão, com a etapa e a ligação, e a consulta não é registrada');
select is(pg_temp.pessoa('g', 2) #>> '{participante,nome}', 'Zzzs24 Ândrea', 'a gestão abre a pessoa');
select throws_ok($$ select pg_temp.pessoa('a', 5) $$, 'P0002', 'participant_not_found', 'o anonimizado não abre');
select throws_ok($$ select pg_temp.pessoa('a', 99) $$, 'P0002', 'participant_not_found',
  'a pessoa inexistente responde igual');
select is(pg_temp.pessoa('l', 1) #>> '{participante,nome}', 'Zzzs24 Beta', 'a logística abre a pessoa (S-25)');
select results_eq(
  $$ select a.dados from public.audit_log a
      where a.at = now() and a.acao = 'participante_consultado' and a.actor = pg_temp.u(24)
        and a.entidade = 'profiles' and a.entidade_id = pg_temp.u(1)::text $$,
  $$ values ('{"pagina": "primeira"}'::jsonb) $$,
  '... e a abertura pela logística vai para a auditoria');
select throws_ok($$ select pg_temp.pessoa('r', 1) $$, '42501', 'forbidden', 'a leitura não abre a pessoa');
select throws_ok($$ select pg_temp.pessoa('g', 1, now(), null) $$, '22023', 'invalid_input',
  'cursor pela metade é recusado');

-- =====================================================================================================================
-- 4. Recusar com o motivo interno
-- =====================================================================================================================
select pg_temp.abrir('a', 'c1');
select throws_ok($$ select public.reject_receipt(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c1'), 'xyz', null) $$,
  '22023', 'reason_required', 'recusar: motivo interno fora da lista é recusado');
select throws_ok($$ select public.reject_receipt(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c1'), null, null) $$,
  '22023', 'reason_required', 'recusar: o motivo interno é obrigatório');
select throws_ok($$ select public.reject_receipt(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.c('c1'), 'fraude', null) $$,
  '42501', 'forbidden', 'recusar: a logística não decide');
select throws_ok($$ select public.reject_receipt(pg_temp.uid('r'), pg_temp.sid('r'), pg_temp.c('c1'), 'fraude', null) $$,
  '42501', 'forbidden', 'recusar: a leitura não decide');
select is(public.reject_receipt(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c1'), 'fraude', null),
  jsonb_build_object('ok', true, 'id', pg_temp.c('c1'), 'status', 'reprovado', 'permite_reenvio', false,
                     'motivo_interno', 'fraude'),
  'recusar com o motivo interno: a decisão da moderação, sem reenvio (o motivo genérico)');
select results_eq(
  $$ select status, motivo_interno, rejection_reason_id, bloqueia_chave, reviewed_by
       from public.receipts where id = pg_temp.c('c1') $$,
  $$ values ('reprovado'::text, 'fraude'::text, pg_temp.generico(), true, pg_temp.u(20)) $$,
  'o cupom guarda o motivo interno e o motivo genérico (o único que o participante vê)');
select is((select status from public.profiles where id = pg_temp.u(1)), 'ativo', '"Suspeita de fraude" não sinaliza a conta');
select results_eq(
  $$ select a.acao, a.dados from public.audit_log a
      where a.at = now() and a.entidade = 'receipts' and a.entidade_id = pg_temp.c('c1')::text
        and a.actor = pg_temp.u(20) and a.acao in ('cupom_reprovado', 'cupom_motivo_interno')
      order by a.id $$,
  $$ values ('cupom_reprovado'::text, jsonb_build_object('motivo', pg_temp.generico(), 'risco', 0, 'pagina', null,
                                                         'sinaliza_conta', false)),
            ('cupom_motivo_interno', '{"motivo": "fraude"}'::jsonb) $$,
  'auditoria: a recusa da moderação e o motivo interno, na mesma transação');
select ok(exists (select 1 from public.notifications n
                   where n.user_id = pg_temp.u(1) and n.created_at = now() and n.tipo = 'cupom_reprovado'
                     and n.receipt_id = pg_temp.c('c1')
                     and n.texto = 'O cupom C-' || pg_temp.c('c1') || ' não foi aprovado na análise.'),
  'o participante recebe o aviso genérico, sem o motivo interno');
select throws_ok($$ select public.reject_receipt(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c7a'), 'itens', null) $$,
  'P0001', 'receipt_not_claimed', 'recusar passa pelas conferências da moderação (sem a reserva, não decide)');
-- B reserva c7x e vê a foto; depois, um aparelho em comum liga B a P7.
select pg_temp.abrir('b', 'c7x');
insert into private.staff_devices (device_hash, user_id) values (pg_temp.h('aparelho-b'), pg_temp.u(26));
insert into private.devices (device_hash, user_id) values (pg_temp.h('aparelho-b'), pg_temp.u(7));
select is(public.reject_receipt(pg_temp.uid('b'), pg_temp.sid('b'), pg_temp.c('c7x'), 'itens', null),
  '{"ok": false, "motivo": "conflict_of_interest"}'::jsonb,
  'recusar: a recusa devolvida pela moderação (conflito de interesse) volta como veio');
select results_eq($$ select status, motivo_interno from public.receipts where id = pg_temp.c('c7x') $$,
  $$ values ('em_analise'::text, null::text) $$, '... e o motivo interno não é gravado');
select pg_temp.abrir('g', 'c5');
select is(public.reject_receipt(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c5'), 'outro', null) ->> 'motivo_interno',
  'outro', 'a gestão também recusa com o motivo interno');
select throws_ok($$ update public.receipts set motivo_interno = 'x' where id = pg_temp.c('d1') $$, '23514', null,
  'o banco só aceita os motivos internos da lista');
select throws_ok($$ update public.receipts set motivo_interno = 'itens' where id = pg_temp.c('c2') $$, '23514', null,
  'o motivo interno só existe no recusado');
-- A devolução do recusado (S-14) tira a decisão inteira, com o motivo interno (fica na auditoria).
select is(public.return_rejected_receipt(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('d2'), 'foto',
                                         'Devolvido para uma foto nova, teste.') ->> 'status',
  'devolvido', 'a gestão devolve um recusado com motivo interno');
select results_eq($$ select status, motivo_interno, rejection_reason_id from public.receipts where id = pg_temp.c('d2') $$,
  $$ values ('devolvido'::text, null::text, null::smallint) $$, '... e o motivo interno sai com o genérico');

-- =====================================================================================================================
-- 5. O cupom na planilha: qualquer situação, sem reserva
-- =====================================================================================================================
select public.claim_receipt(pg_temp.uid('ad'), pg_temp.sid('ad'), pg_temp.c('c2'), 'reserva do teste da S24');
select is(pg_temp.ver('a', 'c2') ->> 'status', 'em_analise', 'o cupom em análise abre sem reserva');
select results_eq($$ select claimed_by from public.receipts where id = pg_temp.c('c2') $$, $$ values (pg_temp.u(21)) $$,
  '... e a reserva de quem analisa continua a mesma (a planilha não reserva nem decide)');
select public.release_receipt(pg_temp.uid('ad'), pg_temp.sid('ad'), pg_temp.c('c2'), null);
select is(array[pg_temp.ver('a', 'c1') ->> 'status', pg_temp.ver('a', 'c3') ->> 'status',
                pg_temp.ver('a', 'c4') ->> 'status', pg_temp.ver('g', 'd1') ->> 'status',
                pg_temp.ver('a', 'c7e') ->> 'status'],
  array['reprovado', 'aprovado', 'devolvido', 'reprovado', 'estornado'],
  'o cupom em qualquer situação (o estornado, que o CHECK aceita, também)');
create temp table v (nome text primary key, r jsonb not null) on commit drop;
insert into v values ('c1', pg_temp.ver('a', 'c1')), ('c4', pg_temp.ver('a', 'c4'));
select is(array(select k from jsonb_object_keys((select r from v where nome = 'c1')) as k order by k collate "C"),
  array(select k from unnest(array['ok', 'id', 'protocolo', 'status', 'enviado_em', 'emissao', 'chave', 'modelo',
                                   'reenvio_de', 'reenviado_como', 'participante', 'loja', 'risco', 'sinais',
                                   'pontos_declarados', 'pontos_aprovados', 'pontos_creditados', 'corrigido', 'itens',
                                   'teto', 'fotos', 'pagina', 'reservado_ate', 'correcao', 'devolucao', 'decidido_por',
                                   'decidido_em', 'motivo_recusa', 'motivo_interno', 'reavaliacao', 'historico',
                                   'pode_reavaliar', 'pode_devolver',
                                   -- S-26: a correção dos pontos pela gestão e o quadro "Corrigir pontos".
                                   'correcao_gestao', 'pode_corrigir', 'correcao_previa']) as k
         order by k collate "C"),
  'o cupom: o conteúdo da moderação mais quem decidiu, o motivo interno, a reavaliação, o histórico e o que a tela '
  'oferece');
select is((select r -> 'motivo_interno' from v where nome = 'c1'),
  '{"codigo": "fraude", "texto": "Suspeita de fraude"}'::jsonb, 'o motivo interno, com o texto da equipe');
select is((select jsonb_build_array(r -> 'decidido_por', r -> 'motivo_recusa') from v where nome = 'c1'),
  jsonb_build_array(jsonb_build_object('nome', 'Ana S24', 'papel', 'auditor'), 'O cupom não foi aprovado na análise.'),
  'quem decidiu e o motivo que o participante vê');
select is((select array_agg(x.h ->> 'acao' order by x.o)
             from v cross join lateral jsonb_array_elements(v.r -> 'historico') with ordinality as x (h, o)
            where v.nome = 'c1'),
  array['cupom_aberto_por_protocolo', 'cupom_reprovado', 'cupom_motivo_interno'],
  'o histórico do cupom (a auditoria dele, sem as consultas pela planilha)');
select is((select h from v cross join lateral jsonb_array_elements(v.r -> 'historico') as h
            where v.nome = 'c1' and h ->> 'acao' = 'cupom_motivo_interno'),
  jsonb_build_object('em', now(), 'acao', 'cupom_motivo_interno',
                     'autor', jsonb_build_object('nome', 'Ana S24', 'papel', 'auditor'),
                     'dados', '{"motivo": "fraude"}'::jsonb),
  'cada evento: quando, a ação, quem e só as chaves permitidas dos dados');
select is((select r -> 'devolucao' from v where nome = 'c4'),
  jsonb_build_object('motivo', 'itens', 'texto', 'Os itens não conferem com o cupom.', 'status_anterior', 'reprovado',
                     'por', jsonb_build_object('nome', 'Gil S24', 'papel', 'gestao'), 'devolvido_em', now(),
                     'corrigido_em', null, 'justificativa', 'Devolvido no teste da S-24.'),
  'o devolvido: o motivo, quem devolveu, quando e a justificativa');
select ok(position(pg_temp.caminho(pg_temp.c('c1')) in (select r::text from v where nome = 'c1')) = 0
          and (select r #>> '{fotos,0,foto_id}' from v where nome = 'c1') = pg_temp.foto_id(pg_temp.c('c1'))::text,
  'a foto vai pelo id do upload, nunca pelo caminho');
select is((select count(*)::integer from public.audit_log a
            where a.at = now() and a.acao = 'cupom_consultado' and a.actor = pg_temp.u(20)
              and a.entidade = 'receipts' and a.entidade_id = pg_temp.c('c1')::text), 2,
  'cada abertura do cupom pela planilha vai para a auditoria');
select is(pg_temp.ver('m', 'r6'), '{"ok": false, "motivo": "conflict_of_interest"}'::jsonb,
  'conflito de interesse: o cupom de conta ligada não abre (como na moderação)');
select throws_ok($$ select public.receipt_for_staff(pg_temp.uid('a'), pg_temp.sid('a'), -1) $$, 'P0002',
  'receipt_not_found', 'cupom inexistente');
select is(pg_temp.ver('l', 'c1'), pg_temp.ver('a', 'c1'),
  'a logística abre o cupom igual ao auditor: a foto, o motivo interno, os sinais, o risco e o histórico (S-25)');
select is((select count(*)::integer from public.audit_log a
            where a.at = now() and a.acao = 'cupom_consultado' and a.actor = pg_temp.u(24)
              and a.entidade = 'receipts' and a.entidade_id = pg_temp.c('c1')::text), 1,
  '... e a abertura pela logística vai para a auditoria');
select throws_ok($$ select pg_temp.ver('r', 'c1') $$, '42501', 'forbidden', 'a leitura não abre o cupom pela planilha');
-- O que a tela oferece (os quadros "Reavaliar" e "Devolver para correção") vem do banco, com as condições das funções
-- que executam (`reapprove_receipt` e `return_rejected_receipt`); o papel de gestão a tela confere pelo `admin eu`.
create temp table fl (n text primary key, o integer not null, v jsonb not null) on commit drop;
insert into fl
select x.n, x.o, pg_temp.ver('g', x.n)
  from unnest(array['c1', 'r3', 'r4', 'r7a', 'r7b', 'r6b', 'r7e', 'r5', 'c2', 'c3', 'c4', 'c7e'])
       with ordinality as x (n, o);
select results_eq(
  $$ select n, (v ->> 'pode_reavaliar')::boolean, (v ->> 'pode_devolver')::boolean from fl order by o $$,
  $$ values ('c1', true, true), ('r3', false, true), ('r4', false, true), ('r7a', false, false), ('r7b', false, false),
            ('r6b', true, false), ('r7e', true, false), ('r5', false, false), ('c2', false, false),
            ('c3', false, false), ('c4', false, false), ('c7e', false, false) $$,
  'reavaliar: recusado, sem reenvio, chave livre, conta ativa e não impedida; devolver: recusado que prende a chave, '
  'sem reenvio nem devolução anterior, conta nem bloqueada nem anonimizada');
update public.settings
   set valor = to_jsonb(to_char((now() - interval '1 day') at time zone 'America/Sao_Paulo',
                                'YYYY-MM-DD"T"HH24:MI:SS') || '-03:00')
 where chave = 'cadastro_fim';
select results_eq(
  $$ select (v ->> 'pode_reavaliar')::boolean, (v ->> 'pode_devolver')::boolean
       from (select pg_temp.ver('g', 'c1') as v) x $$,
  $$ values (true, false) $$,
  'depois do fim do cadastro a devolução não é oferecida (o participante não teria como corrigir); a reavaliação, sim');
update public.settings
   set valor = to_jsonb(to_char((now() + interval '30 days') at time zone 'America/Sao_Paulo',
                                'YYYY-MM-DD"T"HH24:MI:SS') || '-03:00')
 where chave = 'cadastro_fim';
select results_eq(
  $$ select x.n, (pg_temp.ver('g', x.n) #>> '{pagina,exigida_na_reavaliacao}')::boolean
       from unnest(array['c1', 'r7c', 'r7d']) with ordinality as x (n, o)
      order by x.o $$,
  $$ values ('c1', false), ('r7c', true), ('r7d', true) $$,
  'a página oficial exigida na reavaliação vem do banco: obrigatória, ou "diverge" registrado na recusa');
select is((select jsonb_build_array(v #> '{participante,anonimizado}', v -> 'fotos') from fl where n = 'r5'),
  '[true, []]'::jsonb,
  'dono anonimizado (exclusão pelo titular): o cupom abre sem as fotos (a foto pode trazer o CPF impresso; P-102)');

-- =====================================================================================================================
-- 6. A foto sem reserva
-- =====================================================================================================================
select is(public.receipt_photo_path_for_staff(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c3'),
                                              pg_temp.foto_id(pg_temp.c('c3'))),
  jsonb_build_object('ok', true, 'bucket', 'cupons', 'path', pg_temp.caminho(pg_temp.c('c3'))),
  'a foto sem reserva: o caminho da foto em uso, só para o servidor assinar');
select is((select count(*)::integer from private.photo_views w
            where w.receipt_id = pg_temp.c('c3') and w.staff_id = pg_temp.u(22)), 0, 'o caminho não conta como foto vista');
select is(pg_temp.vista('g', 'c3'), '{"ok": true}'::jsonb, 'a vista, depois da URL assinada');
select is((select count(*)::integer from private.photo_views w
            where w.receipt_id = pg_temp.c('c3') and w.staff_id = pg_temp.u(22) and w.at = now()), 1,
  '... grava a foto vista');
select throws_ok($$ select public.receipt_photo_path_for_staff(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c3'),
                                                               pg_temp.foto_antiga(pg_temp.c('c3'))) $$,
  'P0002', 'photo_not_found', 'a foto substituída na correção não abre');
select throws_ok($$ select public.receipt_photo_view_for_staff(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c3'),
                                                               pg_temp.foto_id(pg_temp.c('c1'))) $$,
  'P0002', 'photo_not_found', 'a foto de outro cupom não abre');
select is(array[public.receipt_photo_path_for_staff(pg_temp.uid('m'), pg_temp.sid('m'), pg_temp.c('r6'),
                                                    pg_temp.foto_id(pg_temp.c('r6'))),
                pg_temp.vista('m', 'r6')],
  array_fill('{"ok": false, "motivo": "conflict_of_interest"}'::jsonb, array[2]),
  'a foto de conta ligada não abre (nem o caminho nem a vista)');
select throws_ok($$ select public.receipt_photo_path_for_staff(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('r5'),
                                                               pg_temp.foto_id(pg_temp.c('r5'))) $$,
  'P0002', 'photo_not_found', 'a foto do cupom de dono anonimizado não abre (nem o caminho)');
select throws_ok($$ select pg_temp.vista('g', 'r5') $$, 'P0002', 'photo_not_found', '... nem a vista');
select is(public.receipt_photo_path_for_staff(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.c('c3'),
                                              pg_temp.foto_id(pg_temp.c('c3'))),
  jsonb_build_object('ok', true, 'bucket', 'cupons', 'path', pg_temp.caminho(pg_temp.c('c3'))),
  'a logística abre a foto (S-25): o caminho da foto em uso, só para o servidor assinar');
select is(pg_temp.vista('l', 'c3'), '{"ok": true}'::jsonb, '... e a vista, depois da URL assinada');
select is((select count(*)::integer from private.photo_views w
            where w.receipt_id = pg_temp.c('c3') and w.staff_id = pg_temp.u(24) and w.at = now()), 1,
  '... que grava a foto vista pela logística');
select throws_ok($$ select pg_temp.vista('r', 'c3') $$, '42501', 'forbidden', 'a leitura não grava a vista da foto');
select throws_ok($$ select public.receipt_photo_path_for_staff(pg_temp.uid('r'), pg_temp.sid('r'), pg_temp.c('c3'),
                                                               pg_temp.foto_id(pg_temp.c('c3'))) $$,
  '42501', 'forbidden', 'a leitura não vê a foto');

-- =====================================================================================================================
-- 7. A reavaliação pela gestão
-- =====================================================================================================================
select throws_ok($$ select pg_temp.reavaliar('a', 'c1') $$, '42501', 'forbidden', 'reavaliar: só a gestão (o auditor, não)');
select throws_ok($$ select pg_temp.reavaliar('ad', 'c1') $$, '42501', 'forbidden', 'reavaliar: nem o auditor administrador');
select throws_ok($$ select pg_temp.reavaliar('l', 'c1') $$, '42501', 'forbidden', 'reavaliar: nem a logística');
select throws_ok($$ select pg_temp.reavaliar('r', 'c1') $$, '42501', 'forbidden', 'reavaliar: nem a leitura');
select throws_ok($$ select pg_temp.reavaliar('g', 'c1', 'reprovar') $$, '22023', 'invalid_decision',
  'reavaliar: só aprovar ou corrigir');
select throws_ok($$ select pg_temp.reavaliar('g', 'c1', 'aprovar', null, 'nao_consegui') $$, '22023', 'invalid_decision',
  'reavaliar: a página oficial é confere ou diverge');
select throws_ok($$ select pg_temp.reavaliar('g', 'c1', 'aprovar', null, null, '   curta    ') $$, '22023',
  'reason_required', 'reavaliar: justificativa de 10 a 200 caracteres, aparada');
select throws_ok($$ select pg_temp.reavaliar('g', 'c1', 'aprovar', null, null, repeat('j', 201)) $$, '22023',
  'reason_required', 'reavaliar: justificativa longa é recusada');
select throws_ok($$ select public.reapprove_receipt(pg_temp.uid('g'), pg_temp.sid('g'), -1, 'aprovar', null, null,
                                                    'Conferido de novo pela gestão.') $$,
  'P0002', 'receipt_not_found', 'reavaliar: cupom inexistente');
select throws_ok($$ select pg_temp.reavaliar('g', 'c2') $$, 'P0001', 'receipt_not_rejected',
  'reavaliar: o cupom em análise não (é a moderação que decide)');
select throws_ok($$ select pg_temp.reavaliar('g', 'c3') $$, 'P0001', 'receipt_not_rejected', 'reavaliar: o aprovado não');
select throws_ok($$ select pg_temp.reavaliar('g', 'r7a') $$, 'P0001', 'receipt_resubmitted',
  'reavaliar: o recusado que já foi reenviado não (a nota pontuaria duas vezes)');
select throws_ok($$ select pg_temp.reavaliar('g', 'r7b') $$, 'P0001', 'key_in_use',
  'reavaliar: a chave presa por outro cupom não');
select is(pg_temp.reavaliar('m', 'r6'), '{"ok": false, "motivo": "conflict_of_interest"}'::jsonb,
  'reavaliar: conflito de interesse (devolvido e registrado)');
select is((select array_agg(a.dados ->> 'etapa' order by a.id) from public.audit_log a
            where a.at = now() and a.acao = 'conflito_interesse_barrado' and a.actor = pg_temp.u(23)
              and a.entidade = 'receipts' and a.entidade_id = pg_temp.c('r6')::text and a.alerta),
  array['ver', 'foto', 'foto', 'decidir'], 'cada conflito barrado vira alerta à gestão, com a etapa');
select is((select coalesce(array_agg(h ->> 'acao'), '{}')
             from jsonb_array_elements(pg_temp.ver('g', 'r6') -> 'historico') h),
  '{}'::text[],
  'o histórico do cupom não traz os alertas à gestão (o conflito barrado, com a ligação, fica só na Auditoria)');
select throws_ok($$ select pg_temp.reavaliar('g', 'c1') $$, 'P0001', 'photo_not_viewed',
  'reavaliar: sem a foto vista por quem reavalia (a vista da auditora que recusou não vale)');
insert into private.photo_views (receipt_id, photo_id, staff_id, at)
select pg_temp.c('c1'), f.id, pg_temp.u(22), now() - interval '31 minutes'
  from private.receipt_photos f where f.receipt_id = pg_temp.c('c1') and f.ordem is not null;
select throws_ok($$ select pg_temp.reavaliar('g', 'c1') $$, 'P0001', 'photo_not_viewed',
  'reavaliar: a vista de mais de 30 minutos não vale');
select pg_temp.vista('g', 'c1');
select is(pg_temp.reavaliar('g', 'c1', 'aprovar', null, null, '  Itens e foto conferem: a recusa foi engano.  '),
  jsonb_build_object('ok', true, 'id', pg_temp.c('c1'), 'status', 'aprovado', 'pontos_aprovados', 20,
                     'pontos_creditados', 20, 'brindes_concedidos', 1, 'corrigido', false),
  'reavaliar: a gestão aprova o recusado (o crédito e a faixa da moderação)');
select results_eq(
  $$ select status, pontos_aprovados, pontos_creditados, rejection_reason_id, motivo_interno, bloqueia_chave,
            reviewed_by, reviewed_at = now()
       from public.receipts where id = pg_temp.c('c1') $$,
  $$ values ('aprovado'::text, 20, 20, null::smallint, null::text, true, pg_temp.u(22), true) $$,
  'o aprovado: sem o motivo da recusa (nem o interno), prende a chave e fica com quem reavaliou');
select results_eq(
  $$ select (select l.valor from public.points_ledger l where l.receipt_id = pg_temp.c('c1') and l.tipo = 'credito_cupom'),
            (select b.acumulado from public.balances b where b.user_id = pg_temp.u(1)),
            (select count(*)::integer from public.redemptions d join public.reward_products w on w.id = d.reward_product_id
              where d.user_id = pg_temp.u(1) and w.nome = 'Faixa S24' and d.origem = 'faixa') $$,
  $$ values (20, 160, 1) $$,
  'o crédito no livro-razão (140 + 20) e a faixa de 150 concedida na hora');
select results_eq(
  $$ select decisao, justificativa, reavaliado_por, reavaliado_em, recusado_por, recusado_em, motivo_interno_antes,
            motivo_antes, pontos_aprovados
       from private.receipt_reavaliacoes where receipt_id = pg_temp.c('c1') $$,
  $$ values ('aprovar'::text, 'Itens e foto conferem: a recusa foi engano.'::text, pg_temp.u(22), now(), pg_temp.u(20),
             now(), 'fraude'::text, pg_temp.generico(), 20) $$,
  'a reavaliação guarda a justificativa, quem e quando recusou e os motivos de antes');
select results_eq(
  $$ select a.acao, a.dados from public.audit_log a
      where a.at = now() and a.actor = pg_temp.u(22) and a.entidade = 'receipts'
        and a.entidade_id = pg_temp.c('c1')::text and a.acao in ('cupom_aprovado', 'cupom_reavaliado')
      order by a.id $$,
  $$ values ('cupom_aprovado'::text, jsonb_build_object('pontos', 20, 'creditados', 20, 'brindes', 1, 'risco', 0,
                                                        'pagina', null, 'corrigido', false)),
            ('cupom_reavaliado', jsonb_build_object('decisao', 'aprovar', 'pontos', 20, 'creditados', 20,
                                                    'motivo_interno_antes', 'fraude', 'pagina', null)) $$,
  'auditoria: a aprovação da moderação e a reavaliação (sem a justificativa, texto livre)');
select ok(exists (select 1 from public.notifications n
                   where n.user_id = pg_temp.u(1) and n.created_at = now() and n.tipo = 'cupom_aprovado'
                     and n.texto like 'Cupom C-' || pg_temp.c('c1') || ' validado%'),
  'o participante recebe o aviso de aprovação');
select throws_ok($$ select pg_temp.reavaliar('g', 'c1') $$, 'P0001', 'receipt_not_rejected',
  'reavaliar: uma vez por cupom (o aprovado não volta)');
select throws_ok($$ update private.receipt_reavaliacoes set justificativa = 'Outra justificativa qualquer.'
                     where receipt_id = pg_temp.c('c1') $$,
  '42501', null, 'a reavaliação é só de inserção');
select pg_temp.vista('g', 'd1');
select throws_ok($$ select pg_temp.reavaliar('g', 'd1', 'corrigir', '[{"sku": "s24_um", "qtd_aprovada": 20}]') $$,
  '22023', 'correction_invalid', 'corrigir: só para menos');
select is(pg_temp.reavaliar('g', 'd1', 'corrigir', '[{"sku": "s24_um", "qtd_aprovada": 10}]'),
  jsonb_build_object('ok', true, 'id', pg_temp.c('d1'), 'status', 'aprovado', 'pontos_aprovados', 10,
                     'pontos_creditados', 5, 'brindes_concedidos', 1, 'corrigido', true),
  'corrigir: 10 dos 20 pontos, e o teto de 200 por CPF corta em 5 (195 + 5)');
select is((select b.acumulado from public.balances b where b.user_id = pg_temp.u(2)), 200, 'o saldo fica no teto');
select pg_temp.vista('g', 'r3');
select throws_ok($$ select pg_temp.reavaliar('g', 'r3') $$, '42501', 'owner_restricted',
  'reavaliar: a conta sinalizada nunca é aprovada');
select pg_temp.vista('g', 'r4');
select throws_ok($$ select pg_temp.reavaliar('g', 'r4') $$, '42501', 'owner_impeded', 'reavaliar: a conta impedida não');
select pg_temp.vista('g', 'r7c');
select throws_ok($$ select pg_temp.reavaliar('g', 'r7c') $$, 'P0001', 'page_pending',
  'reavaliar: a página oficial obrigatória pede confere');
select throws_ok($$ select pg_temp.reavaliar('g', 'r7c', 'aprovar', null, 'diverge') $$, 'P0001', 'page_pending',
  'reavaliar: a página que diverge não aprova');
select is(pg_temp.reavaliar('g', 'r7c', 'aprovar', null, 'confere') ->> 'status', 'aprovado',
  'reavaliar: com a página confere, aprova');
select results_eq($$ select pagina_resultado, pagina_por from public.receipts where id = pg_temp.c('r7c') $$,
  $$ values ('confere'::text, pg_temp.u(22)) $$, '... e a página fica registrada por quem reavaliou');
select pg_temp.vista('g', 'r7d');
select throws_ok($$ select pg_temp.reavaliar('g', 'r7d') $$, 'P0001', 'page_pending',
  'reavaliar: a página registrada como "diverge" na recusa pede um confere novo');
update public.settings set valor = to_jsonb(private.decisoes_na_hora(pg_temp.u(22))) where chave = 'mod_decisoes_hora';
select is(pg_temp.reavaliar('g', 'r7d', 'aprovar', null, 'confere'), '{"ok": false, "motivo": "decision_cap"}'::jsonb,
  'reavaliar: o teto de decisões por hora da moderação vale (devolvido)');
select is(pg_temp.reavaliar('g', 'r7d', 'aprovar', null, 'confere'), '{"ok": false, "motivo": "decision_cap"}'::jsonb,
  '... de novo na mesma hora');
select results_eq(
  $$ select a.alerta from public.audit_log a
      where a.at = now() and a.acao = 'teto_decisoes_atingido' and a.entidade = 'receipts'
        and a.entidade_id = pg_temp.c('r7d')::text
      order by a.id $$,
  $$ values (true), (false) $$, 'o teto barrado: o primeiro com alerta à gestão, o seguinte só registrado');
select is((select count(*)::integer from jsonb_array_elements(pg_temp.ver('g', 'r7d') -> 'historico') h
            where h ->> 'acao' = 'teto_decisoes_atingido'), 0,
  'o histórico do cupom não traz o teto barrado (com ou sem alerta: fica só na Auditoria)');
update public.settings set valor = '300' where chave = 'mod_decisoes_hora';
-- O recusado antigo que soltava a chave (com reenvio, antes da recusa única), sem reenvio e com a chave livre.
select pg_temp.vista('g', 'r6b');
select is(pg_temp.reavaliar('g', 'r6b') ->> 'status', 'aprovado',
  'reavaliar: o recusado que soltava a chave aprova (sem reenvio e com a chave livre)');
select results_eq($$ select status, bloqueia_chave from public.receipts where id = pg_temp.c('r6b') $$,
  $$ values ('aprovado'::text, true) $$, '... e volta a prender a chave');
select is(pg_temp.ver('g', 'c1') -> 'reavaliacao',
  jsonb_build_object('decisao', 'aprovar', 'justificativa', 'Itens e foto conferem: a recusa foi engano.',
                     'por', jsonb_build_object('nome', 'Gil S24', 'papel', 'gestao'), 'em', now(),
                     'recusado_por', jsonb_build_object('nome', 'Ana S24', 'papel', 'auditor'), 'recusado_em', now(),
                     'motivo_interno_antes', jsonb_build_object('codigo', 'fraude', 'texto', 'Suspeita de fraude')),
  'o cupom reavaliado mostra a reavaliação: quem, quando, a justificativa e a recusa desfeita');
select ok((select (i ->> 'reavaliado')::boolean from jsonb_array_elements(pg_temp.pessoa('g', 1) -> 'cupons') as i
            where (i ->> 'id')::bigint = pg_temp.c('c1')),
  'na lista da pessoa, o cupom aparece como reavaliado');

-- =====================================================================================================================
-- 8. O participante nunca vê o motivo interno
-- =====================================================================================================================
select set_config('s24.c5', pg_temp.c('c5')::text, true), set_config('s24.generico', pg_temp.generico()::text, true);
select set_config('request.jwt.claims',
                  json_build_object('sub', pg_temp.u(1), 'role', 'authenticated', 'session_id', pg_temp.sid('p1'))::text,
                  true);
set local role authenticated;
select throws_ok($$ select motivo_interno from public.receipts $$, '42501', null,
  'o participante não lê o motivo interno pela API');
select results_eq($$ select rejection_reason_id::text from public.receipts where id = current_setting('s24.c5')::bigint $$,
  $$ values (current_setting('s24.generico')) $$, 'pela API, o participante vê só o motivo genérico');
reset role;
select ok(not (public.receipt_for_owner(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.c('c5')) ? 'motivo_interno')
          and public.receipt_for_owner(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.c('c5')) ->> 'motivo'
              = 'O cupom não foi aprovado na análise.'
          and position('outro' in lower(public.historico_cupons(pg_temp.uid('p1'), pg_temp.sid('p1'), null, null, 50,
                                                                null)::text)) = 0,
  'a tela do cupom e o histórico do participante não trazem o motivo interno');

select * from finish();
rollback;
