-- regulamento_vs3 (17/11/2026, spec S-12): o brinde da faixa é concedido automaticamente. Com endereço e celular no
-- perfil, nasce `solicitado` (vai sozinho para a conferência), com a cópia do endereço e do celular e o prazo de 30
-- dias; sem um deles, nasce `disponivel` (aguardando) e é liberado quando o perfil fica completo (endereço depois do
-- celular ou o contrário), com o prazo contando da liberação. A confirmação do resgate saiu; o "Devolver" pede a
-- correção no Perfil, e a correção libera. Dois desfechos do brinde enviado, só da logística: não entregue (terminal,
-- sino, e-mail só com o protocolo, alerta) e reenvio (volta para a separação, o rastreio antigo vai para a auditoria).
-- A conta restrita não tem o brinde liberado (caminho conservador, P-247). LGPD com o status novo.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou; as faixas
-- ativas de antes saem do caminho dentro da transação (desfeita no fim).
begin;
create extension if not exists pgtap with schema extensions;
select plan(111);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('eb000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('regulamento-vs3:' || p, 'sha256'), 'hex');
$$;
-- Cifras fictícias no formato do `cripto/` (v1:iv:cifra:tag), sem endereço nem celular dentro.
create function pg_temp.cifra(p text) returns text language sql immutable as $$
  select 'v1:aXY=:' || encode(convert_to(p, 'UTF8'), 'base64') || ':dGFn';
$$;

update public.reward_products set ativo = false where ativo;
update public.settings set valor = 'false' where chave = 'modo_instabilidade';
update public.settings set valor = '18' where chave = 'idade_minima';

-- Participantes (perfil: E endereço, C celular):
--   1 E+C (aprovação → solicitado)     2 E (aprovação → disponivel; depois o celular)
--   3 C (retroativa → disponivel; depois o endereço, dois brindes)       4 E+C (retroativa → solicitado)
--   5 E+C sinalizado                   6 E+C (devolução e correção)     7 E+C (não entregue e LGPD)
--   8 E+C (reenvio e LGPD a caminho)   9 E+C (liberação da migração)    10 C (migração: incompleto)
--   12 E+C (reenvio da conta sinalizada)                               13 E+C com o CPF impedido
--   14 E+C (migração: só um devolvido)  15 E+C no aparelho da logística  16 E+C (aviso longo do Devolver)
-- Equipe: 20 auditora, 21 logística, 22 gestão, 23 auditora administradora.
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 'vs3-' || n || '@teste.local', now()
  from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 20, 21, 22, 23]) as n;
insert into private.staff_impedidos (cpf_hash, origem) values (pg_temp.h('cpf-13'), 'teste');
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem, endereco_enc, endereco_hash,
                             endereco_em, telefone_enc, uf)
select pg_temp.u(x.n), 'Sintética Vs3 ' || x.n, pg_temp.h('cpf-' || x.n), 'v1:aXY=:Y2lmcmE=:dGFn', date '1990-01-15',
       case when x.n = 5 then 'sinalizado' else 'ativo' end, 'teste',
       case when x.e then pg_temp.cifra('end-' || x.n) end, case when x.e then pg_temp.h('end-' || x.n) end,
       case when x.e then now() end, case when x.c then pg_temp.cifra('cel-' || x.n) end, case when x.c then 'SP' end
  from (values (1, true, true), (2, true, false), (3, false, true), (4, true, true), (5, true, true), (6, true, true),
               (7, true, true), (8, true, true), (9, true, true), (10, false, true), (12, true, true), (13, true, true),
               (14, true, true), (15, true, true), (16, true, true))
       as x (n, e, c);
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em, adm) values
  (pg_temp.u(20), 'auditor', 'Ana Vs3', 'teste', now(), false),
  (pg_temp.u(21), 'logistica', 'Lia Vs3', 'teste', now(), false),
  (pg_temp.u(22), 'gestao', 'Gil Vs3', 'teste', now(), false),
  (pg_temp.u(23), 'auditor', 'Ada Vs3', 'teste', now(), true);
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s select 'p' || n, pg_temp.u(n), tests.sessao(pg_temp.u(n)) from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16]) as n;
insert into s values
  ('a', pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '0', true)),
  ('l', pg_temp.u(21), tests.sessao(pg_temp.u(21), 'aal2', interval '0', true)),
  ('g', pg_temp.u(22), tests.sessao(pg_temp.u(22), 'aal2', interval '0', true)),
  ('adm', pg_temp.u(23), tests.sessao(pg_temp.u(23), 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql stable as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql stable as $$ select s.sid from s where s.nome = p $$;

-- Faixas: F10 ativa (aprovação), F97000 inativa (retroativa; ninguém do banco chega lá), FX e FY inativas (concessão
-- direta).
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo) values
  ('Vs3 F10', 10, 'Ioiô Vs3', 10, 50, true), ('Vs3 F97000', 97000, 'Kit Vs3', 10, 50, false),
  ('Vs3 FX', 98710, 'Modelo X', 10, 50, false), ('Vs3 FY', 98720, 'Modelo Y', 10, 50, false),
  -- O nome mais longo que a faixa aceita (80 caracteres), para o aviso do Devolver.
  ('Vs3 ' || repeat('L', 76), 98730, 'Modelo L', 10, 50, false);
create function pg_temp.w(p text) returns bigint language sql stable as $$
  select w.id from public.reward_products w where w.nome = 'Vs3 ' || p and w.created_at = now();
$$;
create function pg_temp.brinde(p text, p_w text) returns public.redemptions language sql stable as $$
  select d.* from public.redemptions d where d.user_id = pg_temp.uid(p) and d.reward_product_id = pg_temp.w(p_w)
   order by d.id desc limit 1;
$$;
create function pg_temp.conceder(p text, p_w text) returns bigint language sql as $$
  select private.conceder_brinde(pg_temp.uid(p), w.id, w.nome, w.faixa_pontos, pg_temp.u(20))
    from public.reward_products w where w.id = pg_temp.w(p_w);
$$;
create function pg_temp.eventos(p_id bigint) returns text[] language sql stable as $$
  select array_agg(e.status || ':' || coalesce(e.por::text, 'sistema') order by e.id)
    from public.redemption_events e where e.redemption_id = p_id;
$$;
create function pg_temp.avisos(p text, p_tipo text) returns setof public.notifications language sql stable as $$
  select n.* from public.notifications n where n.user_id = pg_temp.uid(p) and n.tipo = p_tipo order by n.id;
$$;
create function pg_temp.fila(p text) returns bigint language sql stable as $$
  select count(*) from private.email_saida e where e.user_id = pg_temp.uid(p);
$$;

-- Pontos e cupons como no 027: crédito direto no livro-razão e o caminho do auditor (abrir, ver a foto e decidir).
create temp sequence chaves;
create function pg_temp.credito(p text, p_pontos integer) returns void language plpgsql as $$
declare
  v_n  bigint := nextval('chaves');
  v_id bigint;
begin
  insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, status, pontos_declarados,
                               pontos_aprovados, reviewed_at)
  values (pg_temp.uid(p), lpad(v_n::text, 44, '7'), '12345678000190', 'SP', '2611', '001', lpad(v_n::text, 9, '0'),
          'aprovado', p_pontos, p_pontos, now())
  returning id into v_id;
  insert into public.points_ledger (user_id, tipo, valor, receipt_id) values (pg_temp.uid(p), 'credito_cupom', p_pontos, v_id);
end $$;
create function pg_temp.cupom(p text, p_pontos integer) returns bigint language plpgsql as $$
declare
  v_n    bigint := nextval('chaves');
  v_id   bigint;
  v_foto bigint;
  v_up   uuid := gen_random_uuid();
  v_path text := pg_temp.uid(p)::text || '/' || v_up::text || '.jpg';
begin
  insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados)
  values (pg_temp.uid(p), lpad(v_n::text, 44, '7'), '12345678000190', 'SP', '2611', '001', lpad(v_n::text, 9, '0'), p_pontos)
  returning id into v_id;
  insert into public.receipt_items (receipt_id, user_id, sku, qtd, pontos_unit) values (v_id, pg_temp.uid(p), 'trad', 1, p_pontos);
  insert into private.receipt_photos (receipt_id, user_id, path, ordem, bytes, largura, altura, sha256)
  values (v_id, pg_temp.uid(p), v_path, 1, 1000, 100, 100, repeat('a', 64))
  returning id into v_foto;
  insert into private.uploads_emitidos (id, user_id, path, status, photo_id, ip_hash, expira_em, processado_em)
  values (v_up, pg_temp.uid(p), v_path, 'processado', v_foto, repeat('e', 64), now(), now());
  return v_id;
end $$;
create function pg_temp.aprovar(p_id bigint) returns jsonb language plpgsql as $$
begin
  perform public.claim_receipt(pg_temp.uid('a'), pg_temp.sid('a'), p_id, 'conferência do teste do regulamento vs3');
  perform public.receipt_photo_view(pg_temp.uid('a'), pg_temp.sid('a'), p_id,
                                    (select up.id from private.uploads_emitidos up join private.receipt_photos f on f.id = up.photo_id
                                      where f.receipt_id = p_id));
  return public.review_receipt(pg_temp.uid('a'), pg_temp.sid('a'), p_id, 'aprovar', null, null, null);
end $$;
-- Logística: avança o brinde (com rastreio quando vai para `enviado`).
create function pg_temp.avancar(p_id bigint, p_rastreio text default null) returns jsonb language sql as $$
  select public.advance_redemption(pg_temp.uid('l'), pg_temp.sid('l'), p_id, p_rastreio, null,
                                   case when p_rastreio is not null then 'https://rastreamento.correios.com.br/app/index.php' end);
$$;
-- A auditora abre o pedido (D30: a confirmação vale para o que ela viu) e confere.
create function pg_temp.abrir(p_id bigint) returns jsonb language sql as $$
  select public.redemption_review_detail(pg_temp.uid('a'), pg_temp.sid('a'), p_id);
$$;
create function pg_temp.confirmar(p_id bigint) returns jsonb language sql as $$
  select public.release_redemption(pg_temp.uid('a'), pg_temp.sid('a'), p_id);
$$;
-- Do `solicitado` até `enviado`: a auditora abre e confere, e a logística separa e envia.
create function pg_temp.ate_enviado(p_id bigint, p_rastreio text) returns void language plpgsql as $$
begin
  perform pg_temp.abrir(p_id);
  perform pg_temp.confirmar(p_id);
  perform pg_temp.avancar(p_id);
  perform pg_temp.avancar(p_id, p_rastreio);
end $$;
create function pg_temp.nao_entregue(p text, p_id bigint, p_sessao text default null) returns jsonb language sql as $$
  select public.close_redemption_undelivered(pg_temp.uid(p), pg_temp.sid(coalesce(p_sessao, p)), p_id);
$$;
create function pg_temp.reenviar(p text, p_id bigint, p_sessao text default null) returns jsonb language sql as $$
  select public.resend_redemption(pg_temp.uid(p), pg_temp.sid(coalesce(p_sessao, p)), p_id);
$$;

-- =====================================================================================================================
-- Estrutura: a confirmação saiu; as funções novas só para o servidor
-- =====================================================================================================================
select hasnt_function('public', 'confirm_redemption', 'a confirmação do resgate pelo participante saiu (DROP)');
select hasnt_function('private', 'enfileirar_resgate_confirmado', 'o e-mail de resgate confirmado não é mais enfileirado');
select results_eq(
  $$ select p.proname::text collate "default", has_function_privilege('anon', p.oid, 'EXECUTE'),
            has_function_privilege('authenticated', p.oid, 'EXECUTE'), has_function_privilege('service_role', p.oid, 'EXECUTE'),
            p.prosecdef, p.proconfig @> array['search_path=""', 'lock_timeout=2s']
       from pg_proc p
      where p.oid in ('public.close_redemption_undelivered(uuid, uuid, bigint)'::regprocedure,
                      'public.resend_redemption(uuid, uuid, bigint)'::regprocedure)
      order by 1 $$,
  $$ values ('close_redemption_undelivered', false, false, true, true, true),
            ('resend_redemption', false, false, true, true, true) $$,
  'os dois desfechos: só service_role executa; security definer, search_path vazio e lock_timeout de 2 s');
select is_empty(
  $$ select p.proname::text from pg_proc p
      cross join (values ('anon'), ('authenticated'), ('service_role')) as r (papel)
      where p.oid in ('private.perfil_pronto_para_entrega(uuid)'::regprocedure,
                      'private.liberar_brindes(uuid, uuid, boolean)'::regprocedure,
                      'private.liberar_aguardando_da_migracao()'::regprocedure)
        and has_function_privilege(r.papel, p.oid, 'EXECUTE') $$,
  'as auxiliares da liberação (private): ninguém da API executa');
select results_eq(
  $$ select c.conname::text collate "default", pg_get_constraintdef(c.oid) ~ 'nao_entregue'
       from pg_constraint c
      where c.conrelid = 'public.redemptions'::regclass
        and c.conname in ('redemptions_status_check', 'redemptions_endereco_para_entrega')
      order by 1 $$,
  $$ values ('redemptions_endereco_para_entrega', true), ('redemptions_status_check', true) $$,
  'o status novo nao_entregue entra no CHECK de status e no do endereço (apagado pela LGPD no encerrado)');
select ok((select col_description('public.redemptions'::regclass, a.attnum) ~ '^Liberado para a entrega'
             from pg_attribute a where a.attrelid = 'public.redemptions'::regclass and a.attname = 'confirmado_em'),
  'confirmado_em passa a ser "liberado para a entrega em"');
select ok('brinde_nao_entregue' = any (private.acoes_de_alerta()) and 'brinde_reenvio' = any (private.acoes_de_alerta()),
  'os dois desfechos são ações de alerta à gestão');
select results_eq(
  $$ select private.audit_chaves('brinde_nao_entregue'), private.audit_chaves('brinde_reenvio'),
            private.audit_chaves('perfil_alterado') $$,
  $$ values (array['de', 'para'], array['de', 'para', 'rastreio_anterior'],
             array['campos', 'brindes_atualizados', 'brindes_liberados']) $$,
  'o painel da auditoria mostra os desfechos e os brindes liberados pela edição do perfil');

-- =====================================================================================================================
-- Concessão na aprovação do cupom: com endereço e celular, `solicitado`; sem o celular, `disponivel`
-- =====================================================================================================================
select set_config('t.c1', pg_temp.cupom('p1', 15)::text, true);
select set_config('t.c2', pg_temp.cupom('p2', 15)::text, true);
select is(pg_temp.aprovar(current_setting('t.c1')::bigint) ->> 'status', 'aprovado', 'P1 (endereço e celular) aprovado: cruza a faixa de 10');
select is(pg_temp.aprovar(current_setting('t.c2')::bigint) ->> 'status', 'aprovado', 'P2 (só endereço) aprovado: cruza a faixa de 10');
select results_eq(
  $$ select d.status, d.endereco_enc, d.endereco_hash, d.telefone_enc, d.confirmado_em = now(),
            d.prazo_postagem_ate = now() + interval '30 days'
       from public.redemptions d where d.id = (pg_temp.brinde('p1', 'F10')).id $$,
  $$ values ('solicitado', pg_temp.cifra('end-1'), pg_temp.h('end-1'), pg_temp.cifra('cel-1'), true, true) $$,
  'com endereço e celular, o brinde nasce solicitado, com a cópia do perfil, liberado agora e postagem em 30 dias');
select is(pg_temp.eventos((pg_temp.brinde('p1', 'F10')).id), array['solicitado:sistema'],
  'a linha do tempo começa no solicitado, feito pelo sistema');
select results_eq(
  $$ select n.titulo, n.texto from pg_temp.avisos('p1', 'brinde_concedido') n $$,
  $$ values ('Faixa de 10 pontos atingida!', 'Você ganhou: Vs3 F10. Seu brinde foi para a conferência e será postado em até 30 dias.') $$,
  'o sino avisa que o brinde foi para a conferência');
select is((select a.dados from public.audit_log a where a.acao = 'brinde_concedido' and a.at = now()
            and a.entidade_id = (pg_temp.brinde('p1', 'F10')).id::text),
  '{"faixa_pontos": 10, "status": "solicitado"}'::jsonb, 'a auditoria da concessão registra o status (sem dado pessoal)');
select ok(exists (select 1 from jsonb_array_elements(public.redemptions_for_review(pg_temp.uid('a'), pg_temp.sid('a'),
                                                                                   (pg_temp.brinde('p1', 'F10')).id - 1, 200) -> 'itens') as i
                   where (i ->> 'id')::bigint = (pg_temp.brinde('p1', 'F10')).id),
  'o brinde concedido com o perfil completo já está na fila da conferência');
select results_eq(
  $$ select d.status, d.endereco_enc is null and d.endereco_hash is null and d.telefone_enc is null
                      and d.confirmado_em is null and d.prazo_postagem_ate is null
       from public.redemptions d where d.id = (pg_temp.brinde('p2', 'F10')).id $$,
  $$ values ('disponivel', true) $$,
  'sem o celular, o brinde nasce disponível (aguardando), sem dados de entrega nem prazo');
select is(pg_temp.eventos((pg_temp.brinde('p2', 'F10')).id), array['disponivel:' || pg_temp.u(20)::text],
  'a linha do tempo do aguardando começa no disponivel da aprovação');
select results_eq(
  $$ select n.titulo, n.texto from pg_temp.avisos('p2', 'brinde_concedido') n $$,
  $$ values ('Faixa de 10 pontos atingida!', 'Você ganhou: Vs3 F10. Cadastre endereço e celular no Perfil para receber o brinde.') $$,
  'o sino pede endereço e celular no Perfil');
select is((select pg_temp.fila('p1') + pg_temp.fila('p2')), 0::bigint, 'nenhum e-mail na concessão (só o sino)');

-- =====================================================================================================================
-- Concessão retroativa ao ativar a faixa: o mesmo critério
-- =====================================================================================================================
select pg_temp.credito('p3', 97000), pg_temp.credito('p4', 97000);
select pg_temp.conceder('p3', 'FX');
select is(public.set_reward_active(pg_temp.uid('adm'), pg_temp.sid('adm'), pg_temp.w('F97000'), true) -> 'retroativos',
  '{"concedidos": 2, "restantes": 0}'::jsonb, 'ativar a faixa concede aos dois que já passaram dela');
select results_eq(
  $$ select x.p, (pg_temp.brinde(x.p, 'F97000')).status, (pg_temp.brinde(x.p, 'F97000')).endereco_enc,
            (pg_temp.brinde(x.p, 'F97000')).telefone_enc, (pg_temp.brinde(x.p, 'F97000')).prazo_postagem_ate = now() + interval '30 days'
       from (values ('p3'), ('p4')) as x (p) order by 1 $$,
  $$ values ('p3', 'disponivel', null::text, null::text, null::boolean),
            ('p4', 'solicitado', pg_temp.cifra('end-4'), pg_temp.cifra('cel-4'), true) $$,
  'retroativa: P4 (completo) nasce solicitado com a cópia e o prazo; P3 (sem endereço) fica aguardando');
select is(pg_temp.eventos((pg_temp.brinde('p4', 'F97000')).id), array['solicitado:sistema'],
  'retroativa com o perfil completo: solicitado pelo sistema');

-- =====================================================================================================================
-- Liberação ao completar o perfil
-- =====================================================================================================================
-- Endereço já no perfil, depois o celular (P2). O brinde foi concedido há 10 dias: o prazo conta da liberação.
update public.redemptions set created_at = now() - interval '10 days' where id = (pg_temp.brinde('p2', 'F10')).id;
select is(public.set_profile_data(pg_temp.uid('p2'), pg_temp.sid('p2'), 'Sintética Vs3 2', '1990-01-15', pg_temp.cifra('cel-2'), 'RJ'),
  '{"ok": true, "alterados": ["celular"], "brindes_atualizados": 0, "brindes_liberados": 1, "brindes_com_a_logistica": 0}'::jsonb,
  'P2 cadastra o celular (o endereço já estava): um brinde liberado');
select results_eq(
  $$ select d.status, d.endereco_enc, d.endereco_hash, d.telefone_enc, d.confirmado_em = now(),
            d.prazo_postagem_ate = now() + interval '30 days', d.prazo_postagem_ate > d.created_at + interval '30 days'
       from public.redemptions d where d.id = (pg_temp.brinde('p2', 'F10')).id $$,
  $$ values ('solicitado', pg_temp.cifra('end-2'), pg_temp.h('end-2'), pg_temp.cifra('cel-2'), true, true, true) $$,
  'liberado: a cópia do endereço e do celular novo, e os 30 dias contam da liberação (não da concessão)');
select is(pg_temp.eventos((pg_temp.brinde('p2', 'F10')).id),
  array['disponivel:' || pg_temp.u(20)::text, 'solicitado:' || pg_temp.u(2)::text],
  'o evento solicitado é do titular, feito por ele (e nenhum dados_atualizados no brinde liberado)');
select results_eq(
  $$ select n.titulo, n.texto from pg_temp.avisos('p2', 'brinde_liberado') n $$,
  $$ values ('Brinde liberado para envio',
             'Seu endereço e seu celular estão no Perfil: o brinde foi para a conferência e será postado em até 30 dias.') $$,
  'um aviso no sino, sem dado pessoal');
select is((select a.dados from public.audit_log a where a.acao = 'perfil_alterado' and a.actor = pg_temp.u(2) and a.at = now()),
  '{"campos": ["celular"], "brindes_atualizados": 0, "brindes_liberados": 1}'::jsonb,
  'a auditoria da edição conta os brindes liberados, sem os valores');

-- Celular já no perfil, depois o endereço (P3, com dois brindes aguardando).
select is(public.set_profile_data(pg_temp.uid('p3'), pg_temp.sid('p3'), 'Sintética Vs3 3 Silva', '1990-01-15', null, null) ->> 'brindes_liberados',
  '0', 'P3 sem endereço: editar o nome não libera nada');
select is(public.set_profile_address(pg_temp.uid('p3'), pg_temp.sid('p3'), pg_temp.cifra('end-3'), pg_temp.h('end-3')) - 'atualizado_em',
  '{"ok": true, "brindes_liberados": 2, "brindes_atualizados": 0, "brindes_com_a_logistica": 0}'::jsonb,
  'P3 cadastra o endereço (o celular já estava): os dois brindes aguardando são liberados');
select results_eq(
  $$ select d.status, d.endereco_enc, d.telefone_enc, d.prazo_postagem_ate = now() + interval '30 days'
       from public.redemptions d where d.user_id = pg_temp.u(3) order by d.id $$,
  $$ values ('solicitado', pg_temp.cifra('end-3'), pg_temp.cifra('cel-3'), true),
            ('solicitado', pg_temp.cifra('end-3'), pg_temp.cifra('cel-3'), true) $$,
  'os dois com o endereço novo, o celular do perfil e o prazo da liberação');
select results_eq(
  $$ select n.titulo from pg_temp.avisos('p3', 'brinde_liberado') n $$,
  $$ values ('2 brindes liberados para envio') $$, 'um aviso só para os dois brindes');
select is((select a.dados from public.audit_log a where a.acao = 'endereco_definido' and a.actor = pg_temp.u(3) and a.at = now()),
  '{"brindes_atualizados": 0, "brindes_liberados": 2}'::jsonb, 'a auditoria do endereço conta os liberados');
select is(public.set_profile_address(pg_temp.uid('p3'), pg_temp.sid('p3'), pg_temp.cifra('end-3b'), pg_temp.h('end-3b')) - 'atualizado_em',
  '{"ok": true, "brindes_liberados": 0, "brindes_atualizados": 2, "brindes_com_a_logistica": 0}'::jsonb,
  'trocar o endereço depois: nada a liberar; os dois em conferência recebem o endereço novo (S-11)');
select is((select count(*)::integer from pg_temp.avisos('p3', 'brinde_liberado')), 1, 'sem liberação, nenhum aviso novo');
select is(pg_temp.fila('p2') + pg_temp.fila('p3'), 0::bigint, 'nenhum e-mail na liberação (só o sino)');

-- A conta restrita não tem o brinde liberado (caminho conservador, P-247): nem na concessão, nem ao salvar o perfil.
select pg_temp.conceder('p5', 'FX'), pg_temp.conceder('p13', 'FX');
select results_eq(
  $$ select x.p, (pg_temp.brinde(x.p, 'FX')).status from (values ('p5'), ('p13')) as x (p) order by 1 $$,
  $$ values ('p13', 'disponivel'), ('p5', 'disponivel') $$,
  'conta sinalizada e CPF impedido, mesmo com o perfil completo: o brinde nasce aguardando');
select is(public.set_profile_address(pg_temp.uid('p5'), pg_temp.sid('p5'), pg_temp.cifra('end-5b'), pg_temp.h('end-5b')) ->> 'brindes_liberados',
  '0', 'a conta sinalizada edita o endereço, mas o brinde não é liberado');
select is((pg_temp.brinde('p5', 'FX')).status, 'disponivel', 'o brinde da conta sinalizada continua aguardando');
select is(public.set_profile_data(pg_temp.uid('p13'), pg_temp.sid('p13'), 'Sintética Vs3 13', '1990-01-15', pg_temp.cifra('cel-13b'), 'SP') ->> 'brindes_liberados',
  '0', 'o CPF impedido edita o celular, mas o brinde não é liberado');

-- =====================================================================================================================
-- Os `disponivel` de antes da migração: a mesma liberação, feita pelo sistema
-- =====================================================================================================================
-- Como a migração encontrou os brindes: aguardando, com o perfil já completo (P9, P14) ou não (P10); os de FX tinham
-- sido devolvidos pelo auditor (P9 tem um de cada; P14, só o devolvido).
insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, idempotency_key, origem, created_at,
                                correcao_pedida, correcao_pedida_em)
select pg_temp.uid(x.p), pg_temp.w(x.w), 98720, 'disponivel', 'casa', gen_random_uuid(), 'faixa', now() - interval '5 days',
       case when x.w = 'FX' then 'Falta o complemento do endereço.' end, case when x.w = 'FX' then now() - interval '1 day' end
  from (values ('p9', 'FY'), ('p9', 'FX'), ('p10', 'FY'), ('p14', 'FX')) as x (p, w);
insert into public.redemption_events (redemption_id, user_id, status, por)
select d.id, d.user_id, 'disponivel', pg_temp.u(20) from public.redemptions d
 where d.reward_product_id in (pg_temp.w('FY'), pg_temp.w('FX')) and d.user_id in (pg_temp.u(9), pg_temp.u(10), pg_temp.u(14));
-- A mesma função que a migração chamou (seção 8); o total inclui o que mais houver no banco.
select cmp_ok(private.liberar_aguardando_da_migracao(), '>=', 1, 'a liberação da migração libera ao menos o brinde de P9');
select results_eq(
  $$ select x.p, x.w, (pg_temp.brinde(x.p, x.w)).status, (pg_temp.brinde(x.p, x.w)).correcao_pedida is not null,
            (pg_temp.brinde(x.p, x.w)).prazo_postagem_ate = now() + interval '30 days'
       from (values ('p9', 'FY'), ('p9', 'FX'), ('p10', 'FY'), ('p14', 'FX')) as x (p, w) order by 1, 2 $$,
  $$ values ('p10', 'FY', 'disponivel', false, null::boolean), ('p14', 'FX', 'disponivel', true, null::boolean),
            ('p9', 'FX', 'disponivel', true, null::boolean), ('p9', 'FY', 'solicitado', false, true) $$,
  'migração: o aguardando de perfil completo vai para a conferência (30 dias a partir dali); o devolvido espera o '
  'titular salvar o perfil, e o de perfil incompleto continua aguardando');
select is(pg_temp.eventos((pg_temp.brinde('p9', 'FY')).id), array['disponivel:' || pg_temp.u(20)::text, 'solicitado:sistema'],
  'o evento da migração é do sistema (sem autor)');
select results_eq(
  $$ select (select array_agg(n.titulo) from pg_temp.avisos('p9', 'brinde_liberado') n),
            (select count(*)::integer from pg_temp.avisos('p14', 'brinde_liberado')) $$,
  $$ values (array['Brinde liberado para envio'], 0) $$,
  'um aviso por titular liberado, contando só o liberado (o devolvido não); quem só tem devolvido não recebe aviso');
select is(public.set_profile_address(pg_temp.uid('p9'), pg_temp.sid('p9'), pg_temp.cifra('end-9b'), pg_temp.h('end-9b')) ->> 'brindes_liberados',
  '1', 'quando o titular salva o perfil (a correção), o devolvido também vai');
select results_eq(
  $$ select (pg_temp.brinde('p9', 'FX')).status, (pg_temp.brinde('p9', 'FX')).endereco_enc, (pg_temp.brinde('p9', 'FX')).correcao_pedida $$,
  $$ values ('solicitado', pg_temp.cifra('end-9b'), null::text) $$, 'o devolvido volta à conferência com o perfil salvo');

-- =====================================================================================================================
-- Devolver (auditor) e corrigir no Perfil
-- =====================================================================================================================
select pg_temp.conceder('p6', 'FX');
select is(pg_temp.abrir((pg_temp.brinde('p6', 'FX')).id) ->> 'ok', 'true', 'a auditora abre o pedido antes de devolver');
select is(public.return_redemption(pg_temp.uid('a'), pg_temp.sid('a'), (pg_temp.brinde('p6', 'FX')).id, 'Falta o número da casa no endereço.') ->> 'status',
  'disponivel', 'a auditora devolve o brinde em conferência');
select results_eq(
  $$ select d.status, d.endereco_enc is null and d.telefone_enc is null and d.confirmado_em is null and d.prazo_postagem_ate is null,
            d.correcao_pedida
       from public.redemptions d where d.id = (pg_temp.brinde('p6', 'FX')).id $$,
  $$ values ('disponivel', true, 'Falta o número da casa no endereço.') $$,
  'devolvido: sem dados de entrega nem prazo, com o texto do que corrigir');
select results_eq(
  $$ select n.tipo, n.titulo, n.texto from public.notifications n
      where n.user_id = pg_temp.u(6) and n.texto like 'Vs3 FX · Falta%' $$,
  $$ values ('resgate_status', 'Corrija os dados de entrega do seu brinde',
             'Vs3 FX · Falta o número da casa no endereço. Corrija no Perfil: o brinde volta para a conferência quando o perfil for salvo.') $$,
  'o aviso pede a correção no Perfil (sem confirmar a entrega), e o título não fala em resgate');
select is(public.set_profile_address(pg_temp.uid('p6'), pg_temp.sid('p6'), pg_temp.cifra('end-6b'), pg_temp.h('end-6b')) - 'atualizado_em',
  '{"ok": true, "brindes_liberados": 1, "brindes_atualizados": 0, "brindes_com_a_logistica": 0}'::jsonb,
  'o participante corrige o endereço no Perfil: o brinde é liberado de novo');
select results_eq(
  $$ select d.status, d.endereco_enc, d.correcao_pedida, d.correcao_pedida_em, d.prazo_postagem_ate = now() + interval '30 days'
       from public.redemptions d where d.id = (pg_temp.brinde('p6', 'FX')).id $$,
  $$ values ('solicitado', pg_temp.cifra('end-6b'), null::text, null::timestamptz, true) $$,
  'de volta à conferência com o endereço corrigido; o texto da devolução sai e os 30 dias recomeçam');
select is(pg_temp.eventos((pg_temp.brinde('p6', 'FX')).id),
  array['solicitado:sistema', 'disponivel:' || pg_temp.u(20)::text, 'solicitado:' || pg_temp.u(6)::text],
  'linha do tempo: concedido em conferência, devolvido pela auditora e liberado pelo titular');
select is((select f -> 'brinde' ->> 'correcao' from jsonb_array_elements(private.faixas_do_participante(pg_temp.u(6), 0)) as f
            where f ->> 'nome' = 'Vs3 FX'), null, 'o cartão do brinde não mostra mais o que corrigir');
-- D30: o pedido voltou com dados que a auditora ainda não viu (a última abertura foi antes da devolução).
select throws_ok($$ select pg_temp.confirmar((pg_temp.brinde('p6', 'FX')).id) $$, 'P0001', 'redemption_changed',
  'liberado de novo depois da última abertura: confirmar sem reabrir é recusado');
select is((pg_temp.brinde('p6', 'FX')).status, 'solicitado', 'recusado, o pedido continua em conferência');
select is((pg_temp.abrir((pg_temp.brinde('p6', 'FX')).id) ->> 'endereco_enc'), pg_temp.cifra('end-6b'),
  'a auditora reabre o pedido e vê o endereço corrigido');
select results_eq(
  $$ select (a.dados ->> 'versao')::bigint from public.audit_log a
      where a.acao = 'endereco_visto' and a.entidade_id = (pg_temp.brinde('p6', 'FX')).id::text and a.actor = pg_temp.u(20)
      order by a.id desc limit 1 $$,
  $$ select max(e.id) from public.redemption_events e
      where e.redemption_id = (pg_temp.brinde('p6', 'FX')).id and e.status in ('dados_atualizados', 'solicitado') $$,
  'a versão vista é o último evento solicitado ou dados_atualizados do pedido (sem dado pessoal)');
select is(pg_temp.confirmar((pg_temp.brinde('p6', 'FX')).id) ->> 'status', 'aprovado', 'reaberto, a confirmação passa');
-- Aviso do Devolver com o nome mais longo da faixa e o texto mais longo do auditor: só o texto é cortado.
select pg_temp.conceder('p16', repeat('L', 76));
select public.return_redemption(pg_temp.uid('a'), pg_temp.sid('a'), (pg_temp.brinde('p16', repeat('L', 76))).id, repeat('a', 400));
select results_eq(
  $$ select char_length(n.texto), n.texto from pg_temp.avisos('p16', 'resgate_status') n $$,
  $$ select 500, x.inicio || left(repeat('a', 400), 500 - char_length(x.inicio) - char_length(x.fim)) || x.fim
       from (values ('Vs3 ' || repeat('L', 76) || ' · ',
                     ' Corrija no Perfil: o brinde volta para a conferência quando o perfil for salvo.')) as x (inicio, fim) $$,
  'o aviso do Devolver cabe nos 500 caracteres cortando só o texto do auditor; a instrução vai inteira');
-- O fluxo normal: o brinde nasce em conferência (o evento solicitado vem antes de qualquer abertura).
select is(pg_temp.abrir((pg_temp.brinde('p1', 'F10')).id) ->> 'ok', 'true', 'a auditora abre o pedido que nasceu solicitado');
select is(pg_temp.confirmar((pg_temp.brinde('p1', 'F10')).id) ->> 'status', 'aprovado', 'e confirma: o fluxo normal passa');
select throws_ok($$ select pg_temp.confirmar((pg_temp.brinde('p4', 'F97000')).id) $$, 'P0001', 'redemption_changed',
  'sem abrir o pedido, a confirmação é recusada (a decisão vale para o que a auditora viu)');

-- =====================================================================================================================
-- Desfecho 1: não entregue depois de 3 tentativas (9.11)
-- =====================================================================================================================
select pg_temp.conceder('p7', 'FY'), pg_temp.conceder('p8', 'FY'), pg_temp.conceder('p12', 'FY');
select pg_temp.ate_enviado((pg_temp.brinde('p7', 'FY')).id, 'BR000000001BR');
select pg_temp.abrir((pg_temp.brinde('p8', 'FY')).id);
select pg_temp.confirmar((pg_temp.brinde('p8', 'FY')).id);
select pg_temp.avancar((pg_temp.brinde('p8', 'FY')).id);
select set_config('t.n7', (pg_temp.brinde('p7', 'FY')).id::text, true);
select set_config('t.n8', (pg_temp.brinde('p8', 'FY')).id::text, true);
select results_eq(
  $$ select (pg_temp.brinde('p7', 'FY')).status, (pg_temp.brinde('p8', 'FY')).status $$,
  $$ values ('enviado', 'separado') $$, 'montagem: P7 enviado, P8 separado');

select throws_ok($$ select pg_temp.nao_entregue('a', current_setting('t.n7')::bigint) $$, '42501', 'forbidden',
  'a auditora não encerra como não entregue');
select throws_ok($$ select pg_temp.nao_entregue('g', current_setting('t.n7')::bigint) $$, '42501', 'forbidden',
  'a gestão também não (só a logística, como o avanço)');
select throws_ok($$ select pg_temp.nao_entregue('l', current_setting('t.n7')::bigint, 'a') $$, '42501', 'forbidden',
  'com a sessão de outra pessoa, recusado');
select throws_ok($$ select pg_temp.nao_entregue('l', -1) $$, 'P0002', 'redemption_not_found', 'pedido inexistente');
select throws_ok($$ select pg_temp.nao_entregue('l', current_setting('t.n8')::bigint) $$, 'P0001', 'redemption_final',
  'só do enviado: o separado é recusado com o código da transição inválida do avanço');
select is((pg_temp.brinde('p8', 'FY')).status, 'separado', 'recusado, nada muda');
select is(pg_temp.nao_entregue('l', current_setting('t.n7')::bigint),
  jsonb_build_object('ok', true, 'id', current_setting('t.n7')::bigint, 'protocolo', (pg_temp.brinde('p7', 'FY')).protocolo,
                     'status', 'nao_entregue'),
  'a logística encerra o enviado como não entregue');
select results_eq(
  $$ select d.status, d.rastreio, d.endereco_enc is not null from public.redemptions d where d.id = current_setting('t.n7')::bigint $$,
  $$ values ('nao_entregue', 'BR000000001BR', true) $$, 'o pedido fica não entregue, com o rastreio e o endereço');
select is((pg_temp.eventos(current_setting('t.n7')::bigint))[5], 'nao_entregue:' || pg_temp.u(21)::text,
  'a linha do tempo ganha o nao_entregue, feito pela logística');
select throws_ok($$ select pg_temp.nao_entregue('l', current_setting('t.n7')::bigint) $$, 'P0001', 'redemption_final',
  'o não entregue é terminal: não encerra de novo');
select throws_ok($$ select pg_temp.avancar(current_setting('t.n7')::bigint) $$, 'P0001', 'redemption_final', 'nem avança');
select throws_ok($$ select pg_temp.reenviar('l', current_setting('t.n7')::bigint) $$, 'P0001', 'redemption_final', 'nem é reenviado (9.11)');
select throws_ok($$ select public.cancel_redemption(pg_temp.uid('l'), pg_temp.sid('l'), current_setting('t.n7')::bigint, 'cancelado pelo teste vs3') $$,
  'P0001', 'redemption_not_cancellable', 'nem é cancelado');
select results_eq(
  $$ select n.titulo, n.texto ~ ('^' || (pg_temp.brinde('p7', 'FY')).protocolo || ' · ') and n.texto ~ '3 tentativas'
            and n.texto ~ '9\.11' and n.texto ~ 'não é reenviado'
       from pg_temp.avisos('p7', 'brinde_nao_entregue') n $$,
  $$ values ('Seu brinde não foi entregue', true) $$,
  'o sino avisa: 3 tentativas dos Correios e, pelo regulamento (9.11), sem reenvio');
select results_eq(
  $$ select e.modelo, e.dados, e.enviado_em is null and e.desistido_em is null
       from private.email_saida e where e.user_id = pg_temp.u(7) and e.modelo = 'brinde_nao_entregue' $$,
  $$ values ('brinde_nao_entregue', jsonb_build_object('protocolo', (pg_temp.brinde('p7', 'FY')).protocolo), true) $$,
  'um e-mail na fila, só com o protocolo');
select results_eq(
  $$ select a.actor, a.entidade, a.dados, a.alerta from public.audit_log a
      where a.acao = 'brinde_nao_entregue' and a.entidade_id = current_setting('t.n7') and a.at = now() $$,
  $$ values (pg_temp.u(21), 'redemptions', '{"de": "enviado", "para": "nao_entregue"}'::jsonb, true) $$,
  'auditoria com alerta à gestão, sem dado pessoal');
select is_empty(
  $$ select 1 from public.notifications n where n.user_id = pg_temp.u(7) and n.tipo = 'brinde_nao_entregue'
        and (n.titulo || n.texto) ~ '(Sintética|vs3-7|v1:|@)'
     union all
     select 1 from public.audit_log a where a.acao = 'brinde_nao_entregue' and a.at = now() and a.dados::text ~ '(Sintética|vs3-|v1:|@)'
     union all
     select 1 from private.email_saida e where e.user_id = pg_temp.u(7) and e.dados::text ~ '(Sintética|vs3-|v1:|@)' $$,
  'nem o sino, nem a auditoria, nem a fila trazem nome, e-mail, endereço ou celular');
select results_eq(
  $$ select h ->> 'status', (select array_agg(e ->> 'status' order by j) from jsonb_array_elements(h -> 'eventos') with ordinality as y (e, j))
       from jsonb_array_elements(public.historico_resgates(pg_temp.uid('p7'), pg_temp.sid('p7'), null, null, 20) -> 'itens') as h
      where (h ->> 'id')::bigint = current_setting('t.n7')::bigint $$,
  $$ values ('nao_entregue', array['solicitado', 'aprovado', 'separado', 'enviado', 'nao_entregue']) $$,
  'o histórico do participante mostra o desfecho');
select is((select count(*)::integer from jsonb_array_elements(public.redemptions_for_logistics(pg_temp.uid('l'), pg_temp.sid('l'),
             'nao_entregue', (pg_temp.brinde('p7', 'FY')).protocolo, null, 20) -> 'itens')), 1,
  'a lista da logística filtra pelo não entregue');
select throws_ok($$ select public.redemptions_for_logistics(pg_temp.uid('l'), pg_temp.sid('l'), 'disponivel', null, null, 20) $$,
  '22023', 'invalid_input', 'o aguardando continua fora da logística');
select ok(public.redemption_detail_logistics(pg_temp.uid('l'), pg_temp.sid('l'), current_setting('t.n7')::bigint, null, 20) ->> 'status' = 'nao_entregue',
  'o detalhe da logística abre o não entregue');

-- A fila de e-mails: o modelo novo só com o protocolo; o antigo continua aceito para as linhas de antes.
select throws_ok(
  $$ insert into private.email_saida (user_id, modelo, dados)
     values (pg_temp.u(7), 'brinde_nao_entregue', '{"protocolo": "BALY-2026-000001", "email": "vs3-7@teste.local"}') $$,
  '23514', null, 'o e-mail do não entregue recusa qualquer chave além do protocolo');
select throws_ok(
  $$ insert into private.email_saida (user_id, modelo, dados) values (pg_temp.u(7), 'brinde_nao_entregue', '{"protocolo": "Rua X, 10"}') $$,
  '23514', null, 'e o protocolo fora do formato');
select lives_ok(
  $$ insert into private.email_saida (user_id, modelo, dados) values (pg_temp.u(7), 'resgate_confirmado',
       '{"brindes": [{"protocolo": "BALY-2026-000001", "nome": "x", "modelo": "y", "faixa_pontos": 1, "prazo_postagem_ate": "2026-12-01"}]}') $$,
  'o modelo antigo (resgate_confirmado) continua aceito para as linhas de antes');
delete from private.email_saida e where e.user_id = pg_temp.u(7) and e.modelo = 'resgate_confirmado';

-- =====================================================================================================================
-- Desfecho 2: extravio, avaria ou falha na entrega, enviado de novo (9.9)
-- =====================================================================================================================
select throws_ok($$ select pg_temp.reenviar('l', current_setting('t.n8')::bigint) $$, 'P0001', 'redemption_final',
  'o reenvio também é só do enviado');
select pg_temp.avancar(current_setting('t.n8')::bigint, 'BR000000002BR');
select throws_ok($$ select pg_temp.reenviar('a', current_setting('t.n8')::bigint) $$, '42501', 'forbidden', 'a auditora não reenvia');
select throws_ok($$ select pg_temp.reenviar('l', -1) $$, 'P0002', 'redemption_not_found', 'pedido inexistente');
select is(pg_temp.reenviar('l', current_setting('t.n8')::bigint),
  jsonb_build_object('ok', true, 'id', current_setting('t.n8')::bigint, 'protocolo', (pg_temp.brinde('p8', 'FY')).protocolo,
                     'status', 'separado'),
  'a logística marca o extravio: o brinde volta para a separação');
select results_eq(
  $$ select d.status, d.rastreio, d.prazo_postagem_ate = now() + interval '30 days' from public.redemptions d
      where d.id = current_setting('t.n8')::bigint $$,
  $$ values ('separado', null::text, true) $$, 'sem o rastreio antigo; o prazo de postagem não muda');
select is((pg_temp.eventos(current_setting('t.n8')::bigint))[5], 'separado:' || pg_temp.u(21)::text,
  'a linha do tempo volta ao separado, pela logística');
select results_eq(
  $$ select a.actor, a.dados, a.alerta from public.audit_log a
      where a.acao = 'brinde_reenvio' and a.entidade_id = current_setting('t.n8') and a.at = now() $$,
  $$ values (pg_temp.u(21), '{"de": "enviado", "para": "separado", "rastreio_anterior": "BR000000002BR"}'::jsonb, true) $$,
  'o rastreio antigo vai para a auditoria, com alerta à gestão');
select results_eq(
  $$ select n.titulo, n.texto from pg_temp.avisos('p8', 'brinde_reenvio') n $$,
  $$ values ('Seu brinde será enviado de novo',
             (pg_temp.brinde('p8', 'FY')).protocolo || ' · o envio anterior teve extravio, avaria ou falha na entrega da '
             || 'operação logística. Vamos enviar de novo, com um novo código de rastreio.') $$,
  'o sino avisa o reenvio repetindo o 9.9, sem dado pessoal');
select is(pg_temp.fila('p8'), 1::bigint, 'o reenvio não manda e-mail (o da fila é o do envio, desde a S-16)');
select throws_ok($$ select pg_temp.avancar(current_setting('t.n8')::bigint) $$, '22023', 'tracking_required',
  'o envio novo exige o rastreio novo');
select is(pg_temp.avancar(current_setting('t.n8')::bigint, 'BR000000003BR') ->> 'rastreio', 'BR000000003BR',
  'enviado de novo, com o rastreio novo');

-- Conta ligada a quem reenvia (o mesmo aparelho): conflito de interesse, devolvido e com alerta à gestão.
select pg_temp.conceder('p15', 'FY');
select pg_temp.ate_enviado((pg_temp.brinde('p15', 'FY')).id, 'BR000000005BR');
insert into private.staff_devices (device_hash, user_id) values (pg_temp.h('aparelho-lia'), pg_temp.u(21));
insert into private.devices (device_hash, user_id) values (pg_temp.h('aparelho-lia'), pg_temp.u(15));
select is(pg_temp.reenviar('l', (pg_temp.brinde('p15', 'FY')).id), '{"ok": false, "motivo": "conflict_of_interest"}'::jsonb,
  'conta no mesmo aparelho de quem reenvia: conflito de interesse (recusa devolvida)');
select results_eq(
  $$ select (pg_temp.brinde('p15', 'FY')).status, (pg_temp.brinde('p15', 'FY')).rastreio $$,
  $$ values ('enviado', 'BR000000005BR') $$, 'recusado, o pedido continua enviado com o rastreio');
select results_eq(
  $$ select a.actor, a.dados, a.alerta from public.audit_log a
      where a.acao = 'conflito_interesse_barrado' and a.entidade_id = (pg_temp.brinde('p15', 'FY')).id::text and a.at = now() $$,
  $$ values (pg_temp.u(21), '{"etapa": "reenviar", "ligacao": "aparelho"}'::jsonb, true) $$,
  'o conflito vira alerta à gestão, sem dado pessoal');

-- O andamento no sino fala do brinde, um título por passo (sem "resgate" nem o status cru); o corpo é o protocolo e,
-- depois do envio, o rastreio. Quem concede reserva a unidade (a aprovação e a ativação da faixa); aqui, à mão, para a
-- entrega caber no reservado.
update public.reward_products set reservado = reservado + 1 where id = pg_temp.w('FY');
select pg_temp.avancar((pg_temp.brinde('p15', 'FY')).id);
select results_eq(
  $$ select n.tipo, n.titulo, n.texto from public.notifications n
      where n.user_id = pg_temp.u(15) and n.tipo like 'resgate\_%' order by n.id $$,
  $$ select x.tipo, x.titulo, (pg_temp.brinde('p15', 'FY')).protocolo || x.sufixo
       from (values (1, 'resgate_aprovado', 'Seu brinde foi conferido', ''),
                    (2, 'resgate_separado', 'Seu brinde está sendo separado', ''),
                    (3, 'resgate_enviado', 'Seu brinde foi enviado', ' · BR000000005BR'),
                    (4, 'resgate_entregue', 'Seu brinde foi entregue', ' · BR000000005BR')) as x (n, tipo, titulo, sufixo)
      order by x.n $$,
  'avisos do andamento: conferido, sendo separado, enviado e entregue, com o tipo e o corpo de antes');

-- Conta sinalizada depois do envio: o reenvio é recusado (como o avanço); o não entregue, não (registro de um fato).
select pg_temp.ate_enviado((pg_temp.brinde('p12', 'FY')).id, 'BR000000004BR');
update public.profiles set status = 'sinalizado' where id = pg_temp.u(12);
select throws_ok(format($$ select pg_temp.reenviar('l', %s) $$, (pg_temp.brinde('p12', 'FY')).id), '42501', 'account_flagged',
  'conta sinalizada: o reenvio é recusado');
select is(pg_temp.nao_entregue('l', (pg_temp.brinde('p12', 'FY')).id) ->> 'status', 'nao_entregue',
  'conta sinalizada: o não entregue é registrado');
-- Pedido antigo (sem o celular no pedido; a logística lê o do perfil) que terminou não entregue: trocar o celular do
-- perfil não chega a ele, que fica com o de antes.
update public.redemptions set telefone_enc = null where id = (pg_temp.brinde('p12', 'FY')).id;
select public.set_profile_data(pg_temp.uid('p12'), pg_temp.sid('p12'), 'Sintética Vs3 12', '1990-01-15', pg_temp.cifra('cel-12b'), 'SP');
select results_eq(
  $$ select (pg_temp.brinde('p12', 'FY')).telefone_enc, p.telefone_enc from public.profiles p where p.id = pg_temp.u(12) $$,
  $$ values (pg_temp.cifra('cel-12'), pg_temp.cifra('cel-12b')) $$,
  'o não entregue sem celular guarda o celular de antes; o perfil fica com o novo');

-- =====================================================================================================================
-- LGPD com o status novo
-- =====================================================================================================================
select set_config('t.lgpd7', public.lgpd_request_create(pg_temp.uid('p7'), pg_temp.sid('p7'), 'exclusao') ->> 'protocolo', true);
select set_config('t.lgpd8', public.lgpd_request_create(pg_temp.uid('p8'), pg_temp.sid('p8'), 'exclusao') ->> 'protocolo', true);
select throws_ok($$ select public.lgpd_anonymize(pg_temp.uid('g'), pg_temp.sid('g'), current_setting('t.lgpd8')) $$,
  'P0001', 'redemption_in_transit', 'brinde enviado (de novo) continua travando a exclusão');
select is(public.lgpd_anonymize(pg_temp.uid('g'), pg_temp.sid('g'), current_setting('t.lgpd7')) ->> 'cancelados', '0',
  'o não entregue não trava a exclusão nem é cancelado (encerrado, como o entregue)');
select results_eq(
  $$ select d.status, d.endereco_enc, d.endereco_hash, d.telefone_enc, d.dados_apagados_em = now(), d.rastreio
       from public.redemptions d where d.id = current_setting('t.n7')::bigint $$,
  $$ values ('nao_entregue', null::text, null::text, null::text, true, 'BR000000001BR') $$,
  'do não entregue ficam o brinde, a situação, as datas e o rastreio; endereço e celular saem');

select is_empty(
  $$ select n.titulo from public.notifications n where n.user_id in (select s.uid from s) and n.titulo ~* 'resgate' $$,
  'nenhum aviso do sino desta campanha de teste fala em "resgate" no título');

-- =====================================================================================================================
-- Pela API, ninguém chama os desfechos
-- =====================================================================================================================
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(21), 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok($$ select public.close_redemption_undelivered('eb000000-0000-4000-8000-000000000021', gen_random_uuid(), 1) $$,
  '42501', null, 'a logística não encerra direto pela API (só pelo serviço)');
select throws_ok($$ select public.resend_redemption('eb000000-0000-4000-8000-000000000021', gen_random_uuid(), 1) $$,
  '42501', null, 'nem reenvia');
reset role;

select * from finish();
rollback;
