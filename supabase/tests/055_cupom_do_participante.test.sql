-- cupom_do_participante (S-23, P-347 e P-348, 27/11/2026): o aviso de recusa leva o protocolo e o cupom
-- (`notifications.receipt_id`); o sino devolve o cupom de cada aviso; os avisos de recusa antigos são ligados ao cupom
-- pela auditoria da mesma transação (exatamente um casamento, sem mexer em `lida`), e a recusa que ainda corria com a
-- definição antiga no `aplicar` é ligada na hora pelo gatilho; o participante lê o próprio cupom (`receipt_for_owner`),
-- com o caminho só da foto em uso e nada da equipe; o histórico diz qual cupom tem o "Ver mais".
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(43);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('55000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('cupom-do-participante:' || p, 'sha256'), 'hex');
$$;

update public.settings set valor = 'false' where chave = 'modo_instabilidade';
-- O fim do cadastro daqui a 30 dias, no formato do parâmetro (com o fuso de Brasília): o devolvido ainda corrige.
update public.settings
   set valor = to_jsonb(to_char((now() + interval '30 days') at time zone 'America/Sao_Paulo',
                                'YYYY-MM-DD"T"HH24:MI:SS') || '-03:00')
 where chave = 'cadastro_fim';
insert into public.products (sku, nome, embalagem, pontos, qtd_alerta, ordem) values
  ('s23_um', 'Produto S23 Um', '1 un', 1, 12, 903);

-- P1, P2 e P3 participantes; A auditora.
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 's23-' || n || '@teste.local', now() from unnest(array[1, 2, 3, 20]) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem)
select pg_temp.u(n), 'Sintética S23 ' || n, pg_temp.h('cpf-' || n), 'v1:aXY=:Y2lmcmE=:dGFn', date '1990-01-15', 'ativo',
       'teste'
  from unnest(array[1, 2, 3]) as n;
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em) values
  (pg_temp.u(20), 'auditor', 'Ana S23', 'teste', now());
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('p1', pg_temp.u(1), tests.sessao(pg_temp.u(1))),
  ('p2', pg_temp.u(2), tests.sessao(pg_temp.u(2))),
  ('a', pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;

-- Cupom de 2 pontos (s23_um × 2), enviado há 3 dias, com a foto em uso e o upload processado. Com `p_status` diferente
-- de em análise, já decidido (direto na tabela, como um cupom antigo): `p_motivo` é o texto do motivo da recusa.
create temp sequence chaves;
create function pg_temp.cupom(p_dono integer, p_status text default 'em_analise', p_motivo text default null)
returns bigint language plpgsql as $$
declare
  v_n    bigint := nextval('chaves');
  v_id   bigint;
  v_foto bigint;
  v_up   uuid := gen_random_uuid();
  v_path text := pg_temp.u(p_dono)::text || '/' || v_up::text || '.jpg';
  v_m    public.rejection_reasons;
begin
  select * into v_m from public.rejection_reasons m where m.texto = p_motivo;
  insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados, status,
                               pontos_aprovados, pontos_creditados, rejection_reason_id, bloqueia_chave, reviewed_at,
                               created_at)
  values (pg_temp.u(p_dono), lpad(v_n::text, 44, '5'), '12345678000190', 'SP', '2611', '001', lpad(v_n::text, 9, '0'),
          2, p_status,
          case when p_status = 'aprovado' then 2 end,
          -- O teto cortou um ponto (regulamento 6.9).
          case when p_status = 'aprovado' then 1 end,
          v_m.id, coalesce(not v_m.permite_reenvio, true),
          case when p_status <> 'em_analise' then now() - interval '1 day' end,
          now() - interval '3 days')
  returning id into v_id;
  insert into public.receipt_items (receipt_id, user_id, sku, qtd, pontos_unit)
  values (v_id, pg_temp.u(p_dono), 's23_um', 2, 1);
  insert into private.receipt_photos (receipt_id, user_id, path, ordem, bytes, largura, altura, sha256)
  values (v_id, pg_temp.u(p_dono), v_path, 1, 1000, 100, 100, pg_temp.h('foto-' || v_n))
  returning id into v_foto;
  insert into private.uploads_emitidos (id, user_id, path, status, photo_id, ip_hash, expira_em, processado_em)
  values (v_up, pg_temp.u(p_dono), v_path, 'processado', v_foto, repeat('e', 64), now(), now());
  return v_id;
end $$;
create function pg_temp.recusa() returns text language sql as $$ select 'O cupom não foi aprovado na análise.'::text $$;
create function pg_temp.ilegivel() returns text language sql as $$
  select 'Foto ilegível: envie uma nova foto com o cupom inteiro.'::text
$$;
-- C1 a C5 e C10 de P1; C6 a C9 de P2 (os dos avisos antigos); C11 e C12 de P3 (a recusa em curso no `aplicar`).
create temp table c (nome text primary key, id bigint not null) on commit drop;
insert into c values ('c1', pg_temp.cupom(1)), ('c2', pg_temp.cupom(1)),
                     ('c3', pg_temp.cupom(1, 'reprovado', pg_temp.ilegivel())),
                     ('c4', pg_temp.cupom(1, 'aprovado', pg_temp.recusa())), ('c5', pg_temp.cupom(1)),
                     ('c6', pg_temp.cupom(2, 'reprovado', pg_temp.recusa())),
                     ('c7', pg_temp.cupom(2, 'reprovado', pg_temp.ilegivel())),
                     ('c8', pg_temp.cupom(2, 'reprovado', pg_temp.recusa())),
                     ('c9', pg_temp.cupom(2, 'reprovado', pg_temp.recusa())),
                     ('c10', pg_temp.cupom(1, 'reprovado', pg_temp.recusa())),
                     ('c11', pg_temp.cupom(3)), ('c12', pg_temp.cupom(3));
create function pg_temp.c(p text) returns bigint language sql as $$ select c.id from c where c.nome = p $$;
create function pg_temp.foto_id(p_id bigint) returns uuid language sql as $$
  select u.id from private.uploads_emitidos u join private.receipt_photos f on f.id = u.photo_id
   where f.receipt_id = p_id and f.ordem is not null;
$$;
create function pg_temp.caminho(p_id bigint) returns text language sql as $$
  select f.path from private.receipt_photos f where f.receipt_id = p_id and f.ordem is not null;
$$;
-- Reserva pelo protocolo e registra a vista da foto (o que a tela faz antes de decidir).
create function pg_temp.abrir(p_cupom text) returns void language plpgsql as $$
begin
  perform public.claim_receipt(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c(p_cupom), 'teste do cupom S23');
  perform public.receipt_photo_view(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c(p_cupom),
                                    pg_temp.foto_id(pg_temp.c(p_cupom)));
end $$;
create function pg_temp.ver(p text, p_cupom text) returns jsonb language sql as $$
  select public.receipt_for_owner(pg_temp.uid(p), pg_temp.sid(p), pg_temp.c(p_cupom))
$$;
create function pg_temp.avisos(p text) returns jsonb language sql as $$
  select public.notifications_list(pg_temp.uid(p), pg_temp.sid(p), null, 50) -> 'itens'
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 1. Estrutura e quem executa
-- ---------------------------------------------------------------------------------------------------------------------
select col_type_is('public', 'notifications', 'receipt_id', 'bigint', 'notifications.receipt_id é bigint');
select col_is_null('public', 'notifications', 'receipt_id', 'notifications.receipt_id aceita nulo (os outros avisos)');
select ok(exists (select 1 from pg_constraint k
                   where k.conrelid = 'public.notifications'::regclass and k.contype = 'f'
                     and k.confrelid = 'public.receipts'::regclass and k.confdeltype = 'c'
                     and k.conkey = array[(select a.attnum from pg_attribute a
                                            where a.attrelid = 'public.notifications'::regclass
                                              and a.attname = 'receipt_id')]),
  'receipt_id referencia receipts (id), com on delete cascade');
select ok(exists (select 1 from pg_index i
                   where i.indrelid = 'public.notifications'::regclass
                     and i.indkey[0] = (select a.attnum from pg_attribute a
                                         where a.attrelid = 'public.notifications'::regclass
                                           and a.attname = 'receipt_id')),
  'receipt_id tem índice (a cascata e a busca pelo cupom)');
select ok(has_column_privilege('authenticated', 'public.notifications', 'receipt_id', 'select'),
  'o participante lê o cupom dos próprios avisos (GRANT da tabela inteira, RLS do dono)');
select ok(has_function_privilege('service_role', 'public.receipt_for_owner(uuid, uuid, bigint)', 'execute')
          and not has_function_privilege('authenticated', 'public.receipt_for_owner(uuid, uuid, bigint)', 'execute')
          and not has_function_privilege('anon', 'public.receipt_for_owner(uuid, uuid, bigint)', 'execute'),
  'receipt_for_owner: só service_role');
select ok((select p.provolatile = 's' and p.prosecdef from pg_proc p
            where p.oid = 'public.receipt_for_owner(uuid, uuid, bigint)'::regprocedure),
  'receipt_for_owner é stable e security definer');
select is_empty(
  $$ select p.oid::regprocedure::text || ' ' || r.papel
       from pg_proc p cross join (values ('anon'), ('authenticated'), ('service_role')) as r (papel)
      where p.oid in ('private.notify_cupom(uuid, text, text, text, bigint)'::regprocedure,
                      'private.texto_da_recusa(bigint, text)'::regprocedure,
                      'private.ligar_avisos_de_recusa()'::regprocedure)
        and has_function_privilege(r.papel, p.oid, 'execute') $$,
  'notify_cupom, texto_da_recusa e ligar_avisos_de_recusa ficam no private, sem ninguém de fora');
select ok((select p.provolatile = 'i' from pg_proc p
            where p.oid = 'private.texto_da_recusa(bigint, text)'::regprocedure),
  'texto_da_recusa é immutable');
select ok((select bool_and(not has_function_privilege(r.papel, p.oid, 'execute'))
             from pg_proc p cross join (values ('anon'), ('authenticated'), ('service_role')) as r (papel)
            where p.oid = to_regprocedure('private.ligar_recusa_em_curso()')),
  'ligar_recusa_em_curso (o gatilho) fica no private, sem ninguém de fora');
select ok(exists (select 1 from pg_trigger t
                   where t.tgrelid = 'public.notifications'::regclass and not t.tgisinternal
                     and t.tgfoid = to_regprocedure('private.ligar_recusa_em_curso()')
                     -- Bits de tgtype: 1 linha, 2 antes, 4 INSERT.
                     and t.tgtype = 7 and t.tgenabled in ('O', 'A')),
  'o gatilho da recusa em curso roda antes de cada INSERT em notifications, ligado');

-- ---------------------------------------------------------------------------------------------------------------------
-- 2. O texto do aviso de recusa
-- ---------------------------------------------------------------------------------------------------------------------
select is(private.texto_da_recusa(123, pg_temp.recusa()), 'O cupom C-123 não foi aprovado na análise.',
  'com o motivo genérico, o protocolo entra na frase');
select is(private.texto_da_recusa(123, pg_temp.ilegivel()),
  'Cupom C-123: Foto ilegível: envie uma nova foto com o cupom inteiro.',
  'com um motivo antigo, o protocolo vem antes do motivo (a instrução continua)');

-- ---------------------------------------------------------------------------------------------------------------------
-- 3. A recusa grava o aviso com o cupom; o sino devolve o cupom
-- ---------------------------------------------------------------------------------------------------------------------
select pg_temp.abrir('c1');
select is(public.review_receipt(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c1'), 'reprovar',
                                (select m.id from public.rejection_reasons m where m.texto = pg_temp.recusa()), null,
                                null) ->> 'status',
  'reprovado', 'a auditora recusa C1 (motivo genérico)');
select results_eq(
  $$ select n.receipt_id, n.titulo, n.texto, n.lida from public.notifications n
      where n.user_id = pg_temp.u(1) and n.tipo = 'cupom_reprovado' and n.created_at = now() $$,
  $$ select pg_temp.c('c1'), 'Cupom reprovado'::text,
            'O cupom C-' || pg_temp.c('c1') || ' não foi aprovado na análise.', false $$,
  'a recusa grava um aviso só, com o cupom e o protocolo no texto');
select pg_temp.abrir('c2');
select is(public.return_receipt(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c2'), 'itens') ->> 'status', 'devolvido',
  'a auditora devolve C2 para correção');
select ok(pg_temp.avisos('p1') @> jsonb_build_array(jsonb_build_object(
            'tipo', 'cupom_reprovado', 'cupom', 'C-' || pg_temp.c('c1'),
            'texto', 'O cupom C-' || pg_temp.c('c1') || ' não foi aprovado na análise.')),
  'o sino devolve o cupom do aviso de recusa');
select ok(exists (select 1 from jsonb_array_elements(pg_temp.avisos('p1')) as i (item)
                   where i.item ->> 'tipo' = 'cupom_devolvido' and i.item ? 'cupom'
                     and i.item -> 'cupom' = 'null'::jsonb),
  'aviso sem cupom (a devolução): o campo vem nulo');

-- ---------------------------------------------------------------------------------------------------------------------
-- 4. Os avisos de recusa antigos (sem o cupom): ligados pela auditoria da mesma transação
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.t(n integer) returns timestamptz language sql as $$
  select now() - interval '20 days' + n * interval '1 minute'
$$;
create temp table av (nome text primary key, id bigint not null) on commit drop;
create function pg_temp.aviso_antigo(p_nome text, p_dono integer, p_texto text, p_lida boolean, p_em timestamptz)
returns void language sql as $$
  with n as (insert into public.notifications (user_id, tipo, titulo, texto, lida, created_at)
             values (pg_temp.u(p_dono), 'cupom_reprovado', 'Cupom reprovado', p_texto, p_lida, p_em)
             returning id)
  insert into av select p_nome, n.id from n
$$;
create function pg_temp.auditoria(p_cupom text, p_em timestamptz) returns void language sql as $$
  insert into public.audit_log (actor, acao, entidade, entidade_id, dados, at)
  values (pg_temp.u(20), 'cupom_reprovado', 'receipts', pg_temp.c(p_cupom)::text, '{"motivo": 1}', p_em)
$$;
-- um: o genérico (já lido); antigo: o motivo de antes de 10/11; sem: a auditoria é de outro instante; dois: casa com
-- dois cupons; outro: o cupom da auditoria é de outra pessoa; par1 e par2: dois avisos no mesmo instante, uma
-- auditoria.
select pg_temp.aviso_antigo('um', 2, pg_temp.recusa(), true, pg_temp.t(1));
select pg_temp.auditoria('c6', pg_temp.t(1));
select pg_temp.aviso_antigo('antigo', 2, pg_temp.ilegivel(), false, pg_temp.t(2));
select pg_temp.auditoria('c7', pg_temp.t(2));
select pg_temp.aviso_antigo('sem', 2, pg_temp.recusa(), false, pg_temp.t(3));
select pg_temp.auditoria('c8', pg_temp.t(3) + interval '1 second');
select pg_temp.aviso_antigo('dois', 2, pg_temp.recusa(), false, pg_temp.t(4));
select pg_temp.auditoria('c8', pg_temp.t(4));
select pg_temp.auditoria('c9', pg_temp.t(4));
select pg_temp.aviso_antigo('outro', 2, pg_temp.recusa(), true, pg_temp.t(5));
select pg_temp.auditoria('c10', pg_temp.t(5));
select pg_temp.aviso_antigo('par1', 2, pg_temp.recusa(), false, pg_temp.t(6));
select pg_temp.aviso_antigo('par2', 2, pg_temp.recusa(), false, pg_temp.t(6));
select pg_temp.auditoria('c9', pg_temp.t(6));
create temp table antes on commit drop as
  select n.id, n.texto, n.lida from public.notifications n where n.user_id = pg_temp.u(1) and n.created_at = now();

select ok(private.ligar_avisos_de_recusa() >= 2, 'a ligação devolve quantos avisos ligou');
select results_eq(
  $$ select av.nome, n.receipt_id, n.texto, n.lida
       from av join public.notifications n on n.id = av.id order by av.nome $$,
  $$ values ('antigo', pg_temp.c('c7'), 'Cupom C-' || pg_temp.c('c7') || ': ' || pg_temp.ilegivel(), false),
            ('dois',   null::bigint,   pg_temp.recusa(), false),
            ('outro',  null::bigint,   pg_temp.recusa(), true),
            ('par1',   null::bigint,   pg_temp.recusa(), false),
            ('par2',   null::bigint,   pg_temp.recusa(), false),
            ('sem',    null::bigint,   pg_temp.recusa(), false),
            ('um',     pg_temp.c('c6'), 'O cupom C-' || pg_temp.c('c6') || ' não foi aprovado na análise.', true) $$,
  'liga só o aviso com exatamente um casamento (com o protocolo no texto); o resto fica como está; lida não muda');
select is(private.ligar_avisos_de_recusa(), 0, 'de novo, não liga nada (idempotente)');
select results_eq(
  $$ select av.nome, n.receipt_id, n.texto, n.lida
       from av join public.notifications n on n.id = av.id where av.nome in ('antigo', 'um') order by av.nome $$,
  $$ values ('antigo', pg_temp.c('c7'), 'Cupom C-' || pg_temp.c('c7') || ': ' || pg_temp.ilegivel(), false),
            ('um',     pg_temp.c('c6'), 'O cupom C-' || pg_temp.c('c6') || ' não foi aprovado na análise.', true) $$,
  'a segunda ligação não troca o texto de novo');
select set_eq(
  $$ select n.id, n.texto, n.lida from public.notifications n
      where n.user_id = pg_temp.u(1) and n.created_at = now() $$,
  $$ select id, texto, lida from antes $$,
  'os avisos que já nascem com o cupom (a recusa nova) e os outros avisos não mudam');
select ok(pg_temp.avisos('p2') @> jsonb_build_array(jsonb_build_object('id', (select id from av where nome = 'um'),
                                                                      'cupom', 'C-' || pg_temp.c('c6'))),
  'o sino devolve o cupom do aviso antigo ligado');

-- ---------------------------------------------------------------------------------------------------------------------
-- 4b. A recusa em curso no `aplicar`: a chamada da `review_receipt` que começou antes do commit desta migração continua
-- com a definição antiga (o plpgsql compila a função no início da chamada) e pode esperar a trava da migração e gravar
-- o aviso depois da ligação acima. O que o corpo antigo faz: grava a recusa no cupom e chama `private.notify`, sem o
-- cupom e com o texto do motivo.
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.recusa_antiga(p_cupom text) returns void language sql as $$
  update public.receipts r
     set status = 'reprovado', reviewed_at = now(), bloqueia_chave = true,
         rejection_reason_id = (select m.id from public.rejection_reasons m where m.texto = pg_temp.recusa())
   where r.id = pg_temp.c(p_cupom);
  select private.notify(r.user_id, 'cupom_reprovado', 'Cupom reprovado', pg_temp.recusa())
    from public.receipts r where r.id = pg_temp.c(p_cupom);
$$;
select pg_temp.recusa_antiga('c11');
select results_eq(
  $$ select n.receipt_id, n.texto, n.lida from public.notifications n
      where n.user_id = pg_temp.u(3) and n.tipo = 'cupom_reprovado' $$,
  $$ select pg_temp.c('c11'), 'O cupom C-' || pg_temp.c('c11') || ' não foi aprovado na análise.', false $$,
  'a recusa com a definição antiga grava o aviso já ligado ao cupom, com o protocolo no texto');
-- C11 e C12 recusados na mesma transação: dois casamentos, o segundo aviso fica como está.
select pg_temp.recusa_antiga('c12');
select results_eq(
  $$ select n.receipt_id, n.texto from public.notifications n
      where n.user_id = pg_temp.u(3) and n.tipo = 'cupom_reprovado' order by n.id $$,
  $$ values (pg_temp.c('c11'), 'O cupom C-' || pg_temp.c('c11') || ' não foi aprovado na análise.'),
            (null::bigint, pg_temp.recusa()) $$,
  'com dois cupons recusados no mesmo instante, o aviso sem cupom fica como está');

-- ---------------------------------------------------------------------------------------------------------------------
-- 5. O cupom do participante (receipt_for_owner)
-- ---------------------------------------------------------------------------------------------------------------------
select is(pg_temp.ver('p1', 'c1') - 'enviado_em' - 'decidido_em',
  jsonb_build_object(
    'id', pg_temp.c('c1'), 'protocolo', 'C-' || pg_temp.c('c1'), 'status', 'reprovado',
    'loja', null, 'cnpj', '12345678000190', 'uf', 'SP', 'emissao', '11/2026', 'serie', '001',
    'numero', (select r.numero from public.receipts r where r.id = pg_temp.c('c1')),
    'pontos', 0, 'pontos_declarados', 2, 'pontos_aprovados', null, 'pontos_creditados', null, 'corrigido', false,
    'itens', jsonb_build_array(jsonb_build_object('sku', 's23_um', 'nome', 'Produto S23 Um', 'embalagem', '1 un',
                                                  'qtd', 2, 'qtd_aprovada', null, 'pontos', 2)),
    'motivo', pg_temp.recusa(), 'devolucao', null, 'pode_reenviar', false, 'pode_corrigir', false,
    'foto_caminho', pg_temp.caminho(pg_temp.c('c1')),
    -- S-26: a correção dos pontos pela equipe (nenhuma aqui).
    'correcao_equipe', null),
  'o dono lê o cupom recusado: a nota, os pontos, os itens, o motivo do aviso e a foto em uso');
select results_eq(
  $$ select (pg_temp.ver('p1', 'c1') ->> 'enviado_em')::timestamptz,
            (pg_temp.ver('p1', 'c1') ->> 'decidido_em')::timestamptz $$,
  $$ select r.created_at, r.reviewed_at from public.receipts r where r.id = pg_temp.c('c1') $$,
  'enviado em e decidido em são os do cupom');
select ok(not (pg_temp.ver('p1', 'c1') ?| array['risco', 'risk_score', 'sinais', 'signals', 'pagina',
                                                 'pagina_resultado', 'pagina_obrigatoria', 'reviewed_by', 'decidido_por',
                                                 'claimed_by', 'reservado_ate', 'participante', 'fotos',
                                                 'justificativa']),
  'nada da equipe: sem risco, sinais, página oficial, quem decidiu, reserva nem participante');
select throws_ok($$ select pg_temp.ver('p2', 'c1') $$, 'P0002', 'receipt_not_found',
  'o cupom de outra pessoa responde como inexistente');
select throws_ok($$ select public.receipt_for_owner(pg_temp.uid('p1'), pg_temp.sid('p1'),
                                                    (select max(r.id) + 1000 from public.receipts r)) $$,
  'P0002', 'receipt_not_found', 'o cupom inexistente: a mesma resposta');
select throws_ok($$ select pg_temp.ver('a', 'c1') $$, 'P0002', 'receipt_not_found',
  'a equipe não lê o cupom por aqui (só o dono)');
select throws_ok($$ select public.receipt_for_owner(pg_temp.uid('p1'), pg_temp.sid('p2'), pg_temp.c('c1')) $$,
  '28000', 'not_authenticated', 'com a sessão de outra pessoa, recusa');
select throws_ok($$ select public.receipt_for_owner(pg_temp.uid('p1'), gen_random_uuid(), pg_temp.c('c1')) $$,
  '28000', 'not_authenticated', 'com uma sessão inexistente, recusa');

-- Devolvido: o motivo e os prazos da devolução, e ainda dá para corrigir.
select is((pg_temp.ver('p1', 'c2') -> 'devolucao') - 'devolvido_em' - 'ate',
  jsonb_build_object('motivo', 'itens', 'texto', 'Os itens não conferem com o cupom.', 'corrigido_em', null),
  'devolvido: o motivo da devolução e o texto, ainda sem correção');
select results_eq(
  $$ select (pg_temp.ver('p1', 'c2') #>> '{devolucao,devolvido_em}')::timestamptz,
            (pg_temp.ver('p1', 'c2') #>> '{devolucao,ate}')::timestamptz, pg_temp.ver('p1', 'c2') ->> 'status',
            (pg_temp.ver('p1', 'c2') ->> 'pode_corrigir')::boolean, pg_temp.ver('p1', 'c2') -> 'motivo',
            pg_temp.ver('p1', 'c2') -> 'decidido_em' $$,
  $$ select d.devolvido_em,
            (select (s.valor #>> '{}')::timestamptz from public.settings s where s.chave = 'cadastro_fim'),
            'devolvido'::text, true, 'null'::jsonb, 'null'::jsonb
       from private.receipt_returns d where d.receipt_id = pg_temp.c('c2') $$,
  'devolvido: devolvido em, o prazo (o fim do cadastro), pode corrigir, sem motivo de recusa nem decisão');

-- As regras de reenvio são as do histórico: recusado por "Foto ilegível" (permite), sem reenvio, pode reenviar.
select results_eq(
  $$ select (pg_temp.ver('p1', 'c3') ->> 'pode_reenviar')::boolean, pg_temp.ver('p1', 'c3') ->> 'motivo' $$,
  $$ values (true, pg_temp.ilegivel()) $$,
  'recusado com reenvio: pode reenviar, com o motivo do aviso');
select is((pg_temp.ver('p1', 'c3') ->> 'pode_reenviar')::boolean,
  ((public.historico_cupons(pg_temp.uid('p1'), pg_temp.sid('p1'), null, null, 1, pg_temp.c('c3')) -> 'itens' -> 0)
     ->> 'pode_reenviar')::boolean,
  'pode_reenviar igual ao do histórico');

-- Aprovado: os pontos (declarados, aprovados e creditados) e nenhum motivo, mesmo com um motivo antigo no cupom.
select is(jsonb_build_object('pontos', pg_temp.ver('p1', 'c4') -> 'pontos',
                             'pontos_declarados', pg_temp.ver('p1', 'c4') -> 'pontos_declarados',
                             'pontos_aprovados', pg_temp.ver('p1', 'c4') -> 'pontos_aprovados',
                             'pontos_creditados', pg_temp.ver('p1', 'c4') -> 'pontos_creditados',
                             'motivo', pg_temp.ver('p1', 'c4') -> 'motivo'),
  '{"pontos": 2, "pontos_declarados": 2, "pontos_aprovados": 2, "pontos_creditados": 1, "motivo": null}'::jsonb,
  'aprovado: os pontos declarados, aprovados e creditados; o motivo só vale no recusado');

-- A foto substituída (ordem nula) não sai: só a foto em uso.
create temp table antiga on commit drop as select pg_temp.caminho(pg_temp.c('c5')) as path;
update private.receipt_photos f set ordem = null where f.receipt_id = pg_temp.c('c5');
insert into private.receipt_photos (receipt_id, user_id, path, ordem, bytes, largura, altura, sha256)
values (pg_temp.c('c5'), pg_temp.u(1), pg_temp.u(1)::text || '/' || gen_random_uuid()::text || '.jpg', 1, 1000, 100,
        100, pg_temp.h('foto-nova-c5'));
select is(pg_temp.ver('p1', 'c5') ->> 'foto_caminho', pg_temp.caminho(pg_temp.c('c5')),
  'o caminho é o da foto em uso');
select ok(position((select path from antiga) in pg_temp.ver('p1', 'c5')::text) = 0,
  'a foto substituída não aparece em lugar nenhum da resposta');
update private.receipt_photos f set ordem = null where f.receipt_id = pg_temp.c('c10');
select is(pg_temp.ver('p1', 'c10') -> 'foto_caminho', 'null'::jsonb, 'sem foto em uso, sem caminho');

-- ---------------------------------------------------------------------------------------------------------------------
-- 6. O histórico diz qual cupom tem o "Ver mais" (sem esta migração, o campo não vem e a linha fica sem o link)
-- ---------------------------------------------------------------------------------------------------------------------
select results_eq(
  $$ select (i.item ->> 'id')::bigint, i.item ->> 'status', (i.item ->> 'ver_mais')::boolean
       from jsonb_array_elements(public.historico_cupons(pg_temp.uid('p1'), pg_temp.sid('p1'), null, null, 200)
                                 -> 'itens') as i (item)
      where (i.item ->> 'id')::bigint in (pg_temp.c('c1'), pg_temp.c('c2'), pg_temp.c('c3'), pg_temp.c('c4'),
                                          pg_temp.c('c5'))
      order by 1 $$,
  $$ values (pg_temp.c('c1'), 'reprovado', true), (pg_temp.c('c2'), 'devolvido', false),
            (pg_temp.c('c3'), 'reprovado', true), (pg_temp.c('c4'), 'aprovado', false),
            (pg_temp.c('c5'), 'em_analise', false) $$,
  'o "Ver mais" só no cupom recusado');

select * from finish();
rollback;
