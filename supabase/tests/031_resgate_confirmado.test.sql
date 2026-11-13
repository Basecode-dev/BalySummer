-- resgate_confirmado (regulamento oficial novo, 05/11/2026: 2.2, 4.4, 8.1, 8.2.1, 8.6 a 8.6.4, 9.2 e 9.6): o brinde
-- da faixa nasce `disponivel` e só vai para a logística quando o participante confirma o resgate (com o endereço
-- informado ou o do perfil); o prazo de postagem conta da confirmação; o endereço do perfil não libera nada; a
-- confirmação enfileira o e-mail na mesma transação (outbox `private.email_saida`, sem dado pessoal); o job reserva um
-- lote (o e-mail do destinatário vem do Auth só nessa leitura), marca enviado ou falha, com limite de tentativas, e a
-- retenção apaga o que já saiu.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou; as faixas
-- ativas e a fila de antes saem do caminho dentro da transação (desfeita no fim).
begin;
create extension if not exists pgtap with schema extensions;
select plan(64);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('e5000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('resgate-confirmado:' || p, 'sha256'), 'hex');
$$;
-- Cifras fictícias no formato do `cripto/` (v1:iv:cifra:tag), sem endereço dentro.
create function pg_temp.cifra(p text) returns text language sql immutable as $$
  select 'v1:aXY=:' || encode(convert_to(p, 'UTF8'), 'base64') || ':dGFn';
$$;

update public.reward_products set ativo = false where ativo;
update private.email_saida set disponivel_em = now() + interval '1 day' where enviado_em is null and desistido_em is null;

-- P1 a P6 participantes (P3 com o e-mail não confirmado, P5 bloqueado); L da logística.
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(x.n), 'fila-' || x.n || '@teste.local', case when x.n = 3 then null else now() end
  from unnest(array[1, 2, 3, 4, 5, 6, 20]) as x (n);
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem)
select pg_temp.u(x.n), 'Fila Sintética ' || x.n, pg_temp.h('cpf-' || x.n), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15',
       case when x.n = 5 then 'bloqueado' else 'ativo' end, 'teste'
  from generate_series(1, 6) as x (n);
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em) values (pg_temp.u(20), 'logistica', 'Lia Fila', 'teste', now());
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s select 'p' || n, pg_temp.u(n), tests.sessao(pg_temp.u(n)) from generate_series(1, 6) as n;
insert into s values ('l', pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;

insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo) values
  ('Faixa Fila WA', 98310, 'Ioiô Fila A', 10, 10, true), ('Faixa Fila WB', 98311, 'Kit Fila B', 10, 10, true);
create function pg_temp.w(p text) returns bigint language sql as $$
  select w.id from public.reward_products w where w.nome = 'Faixa Fila ' || p and w.created_at = now();
$$;
create function pg_temp.brinde(p text, p_w text) returns public.redemptions language sql as $$
  select d.* from public.redemptions d where d.user_id = pg_temp.uid(p) and d.reward_product_id = pg_temp.w(p_w)
   order by d.id desc limit 1;
$$;
create function pg_temp.confirmar(p text, p_w text, p_end text default null, p_salvar boolean default false,
                                  p_sessao text default null) returns jsonb language sql as $$
  select public.confirm_redemption(pg_temp.uid(p), pg_temp.sid(coalesce(p_sessao, p)), (pg_temp.brinde(p, p_w)).id,
                                   case when p_end is null then null else pg_temp.cifra(p_end) end,
                                   case when p_end is null then null else pg_temp.h(p_end) end, p_salvar, 'v1:Y2Vs:Y2VsdWxhcg==:dGFn', 'SP');
$$;
create function pg_temp.fila(p text) returns bigint language sql as $$
  select count(*) from private.email_saida e where e.user_id = pg_temp.uid(p);
$$;
create function pg_temp.item(p text) returns private.email_saida language sql as $$
  select e from private.email_saida e where e.user_id = pg_temp.uid(p) order by e.id limit 1;
$$;
create function pg_temp.id(p text) returns bigint language sql as $$ select (pg_temp.item(p)).id $$;
-- Só os itens deste arquivo, da última reserva guardada em t.r.
create function pg_temp.reservados() returns setof jsonb language sql as $$
  select i.item from jsonb_array_elements(current_setting('t.r')::jsonb -> 'itens') as i (item)
   where (i.item ->> 'id')::bigint in (select e.id from private.email_saida e where e.user_id in (select s.uid from s));
$$;
create function pg_temp.reservar() returns void language sql as $$
  select set_config('t.r', public.email_saida_reservar(100)::text, true);
$$;
create function pg_temp.marcar(p_itens jsonb) returns jsonb language sql as $$
  select public.email_saida_marcar((current_setting('t.r')::jsonb ->> 'reserva')::uuid, p_itens);
$$;
create function pg_temp.lista(p_protocolo text) returns jsonb language sql as $$
  select public.redemptions_for_logistics(pg_temp.uid('l'), pg_temp.sid('l'), null, p_protocolo, null, 200) -> 'itens';
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Estrutura e quem chama
-- ---------------------------------------------------------------------------------------------------------------------
select has_table('private', 'email_saida', 'a fila de saída de e-mails existe no schema private');
select is_empty(
  $$ select c.column_name::text from information_schema.columns c
      where c.table_schema = 'private' and c.table_name = 'email_saida'
        and c.column_name ~* '(^|_)(email|cpf|endereco|nome|telefone|celular|ip|nascimento|para|destinatario)(_|$)' $$,
  'a fila não tem coluna de e-mail, CPF, endereço, nome nem telefone');
select results_eq(
  $$ select p.proname::text collate "default", has_function_privilege('anon', p.oid, 'EXECUTE'),
            has_function_privilege('authenticated', p.oid, 'EXECUTE'), has_function_privilege('service_role', p.oid, 'EXECUTE')
       from pg_proc p
      where p.pronamespace = 'public'::regnamespace and (p.proname like 'email\_saida\_%' or p.proname = 'confirm_redemption')
      order by 1 $$,
  $$ values ('confirm_redemption', false, false, true), ('email_saida_marcar', false, false, true),
            ('email_saida_reservar', false, false, true), ('email_saida_resumo', false, false, true) $$,
  'confirmar o resgate e a fila: só service_role executa');
select is_empty(
  $$ select p.proname::text from pg_proc p
      cross join (values ('anon'), ('authenticated'), ('service_role')) as r (papel)
      where p.pronamespace = 'private'::regnamespace
        and p.proname in ('conceder_brinde', 'enfileirar_resgate_confirmado', 'na_logistica', 'email_saida_reter',
                          'email_saida_dados_validos', 'email_saida_tentativas_max')
        and has_function_privilege(r.papel, p.oid, 'EXECUTE') $$,
  'auxiliares em private: ninguém da API executa');

-- ---------------------------------------------------------------------------------------------------------------------
-- A concessão nasce disponível (8.6), mesmo com endereço no perfil
-- ---------------------------------------------------------------------------------------------------------------------
select is(public.set_profile_address(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.cifra('end-p1'), pg_temp.h('end-p1')) - 'atualizado_em',
  '{"ok": true, "brindes_liberados": 0, "brindes_atualizados": 0, "brindes_com_a_logistica": 0}'::jsonb,
  'P1 cadastra o endereço no perfil antes da faixa');
select is(private.conceder_faixas(pg_temp.u(1), 98311, pg_temp.u(20)), 2, 'a aprovação que cruza as duas faixas concede as duas');
select results_eq(
  $$ select d.status, d.endereco_enc is null, d.prazo_postagem_ate is null, d.confirmado_em is null,
            (select array_agg(e.status order by e.id) from public.redemption_events e where e.redemption_id = d.id)
       from public.redemptions d where d.user_id = pg_temp.u(1) order by d.pontos $$,
  $$ values ('disponivel', true, true, true, array['disponivel']), ('disponivel', true, true, true, array['disponivel']) $$,
  'as concessões nascem disponíveis, sem endereço nem prazo, mesmo com endereço no perfil (sem envio automático, 8.6.2)');
select is(pg_temp.fila('p1'), 0::bigint, 'nada vai para a fila de e-mails na concessão');
select is(public.set_profile_address(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.cifra('end-p1'), pg_temp.h('end-p1')) ->> 'brindes_liberados',
  '0', 'o endereço do perfil não libera brinde');
select results_eq(
  $$ select count(*) filter (where d.status = 'disponivel'), (select count(*) from private.email_saida e where e.user_id = pg_temp.u(1))
       from public.redemptions d where d.user_id = pg_temp.u(1) $$,
  $$ values (2::bigint, 0::bigint) $$, 'depois do endereço do perfil, as concessões continuam disponíveis e nenhum e-mail sai');

select private.conceder_brinde(pg_temp.u(n), pg_temp.w('WA'), 'Faixa Fila WA', 98310, pg_temp.u(20)) from generate_series(2, 6) as n;
select private.conceder_brinde(pg_temp.u(n), pg_temp.w('WB'), 'Faixa Fila WB', 98311, pg_temp.u(20)) from unnest(array[2, 6]) as n;
update public.redemptions set status = 'cancelado', cancelado_motivo = 'cancelado pelo teste'
 where id = (pg_temp.brinde('p2', 'WB')).id;

-- ---------------------------------------------------------------------------------------------------------------------
-- Confirmar: só o próprio, só disponível, com endereço
-- ---------------------------------------------------------------------------------------------------------------------
select throws_ok($$ select pg_temp.confirmar('p1', 'WA', null, false, 'p6') $$, '28000', 'not_authenticated',
  'confirmar com a sessão de outra pessoa');
select throws_ok(format($$ select public.confirm_redemption(pg_temp.uid('p6'), pg_temp.sid('p6'), %s, null, null, false, 'v1:Y2Vs:Y2VsdWxhcg==:dGFn', 'SP') $$,
                        (pg_temp.brinde('p1', 'WA')).id),
  'P0002', 'redemption_not_found', 'a concessão de outra pessoa responde como inexistente');
select throws_ok($$ select pg_temp.confirmar('p2', 'WA') $$, '22023', 'address_required',
  'sem endereço informado nem no perfil: recusa');
select throws_ok($$ select public.confirm_redemption(pg_temp.uid('p2'), pg_temp.sid('p2'), (pg_temp.brinde('p2', 'WA')).id, null, null, true, 'v1:Y2Vs:Y2VsdWxhcg==:dGFn', 'SP') $$,
  '22023', 'invalid_input', 'salvar no perfil sem endereço informado');
select throws_ok($$ select public.confirm_redemption(pg_temp.uid('p2'), pg_temp.sid('p2'), (pg_temp.brinde('p2', 'WA')).id, 'Rua X, 10', pg_temp.h('x'), false, 'v1:Y2Vs:Y2VsdWxhcg==:dGFn', 'SP') $$,
  '22023', 'invalid_input', 'endereço em claro (sem a cifra do servidor)');
select throws_ok($$ select pg_temp.confirmar('p5', 'WA', 'end-p5') $$, '42501', 'account_blocked', 'conta bloqueada não confirma');
select throws_ok($$ select pg_temp.confirmar('p2', 'WB', 'end-p2') $$, 'P0001', 'redemption_not_available', 'concessão cancelada não confirma');

select set_config('t.c1', pg_temp.confirmar('p1', 'WA')::text, true);
select results_eq(
  $$ select c ->> 'status', c ->> 'protocolo' = (pg_temp.brinde('p1', 'WA')).protocolo, (c ->> 'id')::bigint = (pg_temp.brinde('p1', 'WA')).id,
            (c ->> 'prazo_postagem_ate')::timestamptz = now() + interval '30 days', (c ->> 'confirmado_em')::timestamptz = now(),
            (c ->> 'endereco_salvo')::boolean
       from (select current_setting('t.c1')::jsonb as c) x $$,
  $$ values ('solicitado', true, true, true, true, false) $$,
  'P1 confirma o resgate com o endereço do perfil: protocolo, solicitado e postagem em 30 dias da confirmação (9.2)');
select results_eq(
  $$ select (pg_temp.brinde('p1', 'WA')).status, (pg_temp.brinde('p1', 'WA')).endereco_enc, (pg_temp.brinde('p1', 'WA')).endereco_hash,
            (pg_temp.brinde('p1', 'WA')).confirmado_em = now(), (pg_temp.brinde('p1', 'WA')).prazo_postagem_ate = now() + interval '30 days' $$,
  $$ values ('solicitado', pg_temp.cifra('end-p1'), pg_temp.h('end-p1'), true, true) $$,
  'a concessão confirmada leva a cifra e o hash do perfil, a data da confirmação e o prazo');
select results_eq(
  $$ select e.status, e.por from public.redemption_events e where e.redemption_id = (pg_temp.brinde('p1', 'WA')).id order by e.id $$,
  $$ values ('disponivel', pg_temp.u(20)), ('solicitado', pg_temp.u(1)) $$, 'a linha do tempo ganha o "solicitado" do participante');
select throws_ok($$ select pg_temp.confirmar('p1', 'WA', 'end-outro') $$, 'P0001', 'redemption_already_confirmed',
  'a mesma concessão não é confirmada duas vezes');
select results_eq(
  $$ select (pg_temp.item('p1')).modelo, (pg_temp.item('p1')).tentativas, (pg_temp.item('p1')).reserva is null,
            jsonb_array_length((pg_temp.item('p1')).dados -> 'brindes'), pg_temp.fila('p1') $$,
  $$ values ('resgate_confirmado', 0, true, 1, 1::bigint) $$, 'a confirmação enfileira o e-mail, pendente e sem reserva');
select results_eq(
  $$ select a.dados from public.audit_log a where a.acao = 'resgate_confirmado' and a.actor = pg_temp.u(1) $$,
  $$ values ('{"faixa_pontos": 98310, "endereco": "perfil", "salvo_no_perfil": false}'::jsonb) $$, 'auditoria sem o endereço');

-- Outro endereço, salvo no perfil; o e-mail ainda não saiu: os dois brindes vão no mesmo e-mail.
select is(pg_temp.confirmar('p1', 'WB', 'end-p1-novo', true) ->> 'endereco_salvo', 'true', 'P1 confirma a faixa B com outro endereço e o salva');
select results_eq(
  $$ select (pg_temp.brinde('p1', 'WB')).endereco_enc, p.endereco_enc, p.endereco_hash, (pg_temp.brinde('p1', 'WA')).endereco_enc
       from public.profiles p where p.id = pg_temp.u(1) $$,
  $$ values (pg_temp.cifra('end-p1-novo'), pg_temp.cifra('end-p1-novo'), pg_temp.h('end-p1-novo'), pg_temp.cifra('end-p1')) $$,
  'o endereço informado vai para a concessão e para o perfil; a confirmada antes fica com o dela');
select is(pg_temp.fila('p1'), 1::bigint, 'confirmação antes do envio vai no mesmo e-mail (não um por brinde)');
select results_eq(
  $$ select b ->> 'protocolo', b ->> 'nome', b ->> 'modelo', (b ->> 'faixa_pontos')::integer, (b ->> 'prazo_postagem_ate')::timestamptz
       from jsonb_array_elements((pg_temp.item('p1')).dados -> 'brindes') as b order by b ->> 'protocolo' $$,
  $$ select d.protocolo, w.nome, w.modelo, w.faixa_pontos, d.prazo_postagem_ate
       from public.redemptions d join public.reward_products w on w.id = d.reward_product_id
      where d.user_id = pg_temp.u(1) order by d.protocolo $$,
  'o e-mail traz, de cada brinde confirmado, o protocolo, o nome, o modelo, a faixa e o prazo de postagem');
select is_empty(
  $$ select k from jsonb_object_keys((pg_temp.item('p1')).dados) as k where k <> 'brindes'
     union all
     select k from jsonb_array_elements((pg_temp.item('p1')).dados -> 'brindes') as b cross join lateral jsonb_object_keys(b) as k
      where k not in ('protocolo', 'nome', 'modelo', 'faixa_pontos', 'prazo_postagem_ate') $$,
  'os dados da fila não têm outra chave além das previstas');
select is(
  (select e.dados::text ~ '@' or strpos(e.dados::text, pg_temp.cifra('end-p1')) > 0 or strpos(e.dados::text, pg_temp.h('end-p1')) > 0
          or strpos(e.dados::text, pg_temp.cifra('end-p1-novo')) > 0 or strpos(e.dados::text, pg_temp.h('cpf-1')) > 0
          or strpos(e.dados::text, 'Fila Sintética') > 0
     from private.email_saida e where e.user_id = pg_temp.u(1)),
  false, 'a fila não guarda o e-mail, o endereço (nem a cifra ou o hash), o CPF nem o nome');

select is(pg_temp.confirmar('p2', 'WA', 'end-p2') ->> 'status', 'solicitado', 'P2 confirma com um endereço, sem salvar');
select results_eq(
  $$ select (pg_temp.brinde('p2', 'WA')).endereco_enc, p.endereco_enc from public.profiles p where p.id = pg_temp.u(2) $$,
  $$ values (pg_temp.cifra('end-p2'), null::text) $$, 'sem salvar: o perfil continua sem endereço');

select throws_ok(
  $$ insert into private.email_saida (user_id, modelo, dados) values (pg_temp.u(2), 'resgate_confirmado',
       '{"brindes": [{"protocolo": "BALY-2026-000001", "nome": "x", "modelo": "y", "faixa_pontos": 1,
                      "prazo_postagem_ate": "2026-12-01", "email": "fila-2@teste.local"}]}') $$,
  '23514', null, 'a fila recusa dado fora do previsto (um e-mail dentro do brinde)');
select throws_ok(
  $$ insert into private.email_saida (user_id, modelo, dados) values (pg_temp.u(2), 'resgate_confirmado',
       '{"brindes": [], "cpf": "12345678909"}') $$,
  '23514', null, 'a fila recusa chave a mais e lista vazia');
select throws_ok(
  $$ insert into private.email_saida (user_id, modelo, dados) values (pg_temp.u(2), 'livre', '{"brindes": []}') $$,
  '23514', null, 'a fila recusa modelo fora da lista');

-- ---------------------------------------------------------------------------------------------------------------------
-- Logística: só o que foi confirmado
-- ---------------------------------------------------------------------------------------------------------------------
select is(pg_temp.lista((pg_temp.brinde('p6', 'WA')).protocolo), '[]'::jsonb, 'a logística não vê a concessão disponível');
select throws_ok($$ select public.redemption_detail_logistics(pg_temp.uid('l'), pg_temp.sid('l'), (pg_temp.brinde('p6', 'WA')).id, null, 20) $$,
  'P0002', 'redemption_not_found', 'nem pelo detalhe');
select results_eq(
  $$ select d.status, d.prazo_postagem_ate = now() + interval '30 days'
       from public.redemptions d where d.id = (pg_temp.brinde('p1', 'WA')).id $$,
  $$ values ('solicitado', true) $$, 'o resgate confirmado fica solicitado, com o prazo da confirmação');
select is(pg_temp.lista((pg_temp.brinde('p1', 'WA')).protocolo), '[]'::jsonb,
  'auditoria_resgates: o confirmado vai para a conferência do auditor; a logística ainda não o vê');

-- ---------------------------------------------------------------------------------------------------------------------
-- Reservar: lote com o e-mail lido do Auth só aqui
-- ---------------------------------------------------------------------------------------------------------------------
select pg_temp.confirmar(p, 'WA', 'end-' || p) from unnest(array['p3', 'p4', 'p6']) as p;
select pg_temp.reservar();
select results_eq(
  $$ select r ->> 'email', r ->> 'modelo', jsonb_array_length(r -> 'dados' -> 'brindes')
       from pg_temp.reservados() as r order by r ->> 'email' $$,
  $$ values ('fila-1@teste.local', 'resgate_confirmado', 2), ('fila-2@teste.local', 'resgate_confirmado', 1),
            ('fila-4@teste.local', 'resgate_confirmado', 1), ('fila-6@teste.local', 'resgate_confirmado', 1) $$,
  'a reserva devolve o e-mail do Auth com o modelo e os dados; sem e-mail confirmado, não sai');
select is(current_setting('t.r')::jsonb ->> 'reserva' is not null, true, 'a reserva tem um identificador');
select results_eq(
  $$ select (pg_temp.item('p3')).desistido_em is not null, (pg_temp.item('p3')).erro_codigo $$,
  $$ values (true, 'sem_destinatario') $$, 'sem e-mail confirmado: o item desiste (sem_destinatario) e não volta');
select results_eq(
  $$ select (pg_temp.item('p1')).tentativas, (pg_temp.item('p1')).reserva = (current_setting('t.r')::jsonb ->> 'reserva')::uuid,
            (pg_temp.item('p1')).disponivel_em > now() $$,
  $$ values (1, true, true) $$, 'reservado: conta a tentativa e sai da fila até a reserva vencer');
select is(pg_temp.confirmar('p6', 'WB', 'end-p6') ->> 'status', 'solicitado', 'P6 confirma outra faixa com o e-mail anterior já reservado');
select is(pg_temp.fila('p6'), 2::bigint, 'o e-mail reservado não muda: a confirmação nova vai num e-mail novo');
select set_config('t.r1', current_setting('t.r'), true);
select pg_temp.reservar();
select results_eq($$ select r ->> 'email' from pg_temp.reservados() as r $$, $$ values ('fila-6@teste.local') $$,
  'outra execução não pega o que já está reservado (só o e-mail novo)');
select set_config('t.r', current_setting('t.r1'), true);

-- ---------------------------------------------------------------------------------------------------------------------
-- Marcar: enviado, falha (com espera e limite), permanente e devolvido
-- ---------------------------------------------------------------------------------------------------------------------
select is(public.email_saida_marcar(gen_random_uuid(), jsonb_build_array(jsonb_build_object('id', pg_temp.id('p1'), 'resultado', 'enviado'))) ->> 'ignorados',
  '1', 'marcar com outra reserva não muda nada');
select is(pg_temp.marcar(jsonb_build_array(jsonb_build_object('id', pg_temp.id('p1'), 'resultado', 'falha', 'erro', 'Smtp: <x@y>'))) ->> 'ignorados',
  '1', 'código de erro fora do formato é ignorado (nada de texto livre na fila)');
select is(pg_temp.marcar(jsonb_build_array(jsonb_build_object('id', pg_temp.id('p1'), 'resultado', 'falha', 'erro', 'smtp_indisponivel'))) - 'ok',
  '{"enviados": 0, "falhas": 1, "desistidos": 0, "devolvidos": 0, "ignorados": 0}'::jsonb, 'falha passageira contada');
select results_eq(
  $$ select (pg_temp.item('p1')).erro_codigo, (pg_temp.item('p1')).reserva is null, (pg_temp.item('p1')).desistido_em is null,
            (pg_temp.item('p1')).disponivel_em > now() + interval '4 minutes', (pg_temp.item('p1')).enviado_em is null $$,
  $$ values ('smtp_indisponivel', true, true, true, true) $$,
  'falha passageira: guarda só o código, solta a reserva e espera antes de tentar de novo');

-- Ainda na primeira reserva: P6 enviado, P4 recusa permanente, P2 devolvido (não tentado).
select is(pg_temp.marcar(jsonb_build_array(jsonb_build_object('id', pg_temp.id('p6'), 'resultado', 'enviado'),
                                           jsonb_build_object('id', pg_temp.id('p4'), 'resultado', 'permanente', 'erro', 'smtp_recusado'),
                                           jsonb_build_object('id', pg_temp.id('p2'), 'resultado', 'devolvido'))) - 'ok',
  '{"enviados": 1, "falhas": 0, "desistidos": 1, "devolvidos": 1, "ignorados": 0}'::jsonb,
  'um lote marca enviado, recusa permanente e devolvido');
select results_eq(
  $$ select (pg_temp.item('p6')).enviado_em is not null, (pg_temp.item('p6')).erro_codigo, (pg_temp.item('p6')).reserva is null,
            (pg_temp.item('p4')).desistido_em is not null, (pg_temp.item('p4')).erro_codigo $$,
  $$ values (true, null::text, true, true, 'smtp_recusado') $$,
  'enviado: data de envio, sem erro nem reserva; recusa permanente: desiste na hora');
select results_eq(
  $$ select (pg_temp.item('p2')).tentativas, (pg_temp.item('p2')).disponivel_em <= now(), (pg_temp.item('p2')).reserva is null $$,
  $$ values (0, true, true) $$, 'devolvido (não tentado): a tentativa não conta e volta para a fila na hora');
select is(pg_temp.marcar(jsonb_build_array(jsonb_build_object('id', pg_temp.id('p6'), 'resultado', 'falha', 'erro', 'smtp_falha'))) ->> 'ignorados',
  '1', 'item já enviado não volta a ser marcado');

-- Segunda reserva: P1 (vencida a espera) e P2 (devolvido).
update private.email_saida set disponivel_em = now() where id = pg_temp.id('p1');
select pg_temp.reservar();
select results_eq($$ select (pg_temp.item('p1')).tentativas, (pg_temp.item('p2')).tentativas $$, $$ values (2, 1) $$,
  'vencida a espera, P1 volta a ser reservado (segunda tentativa); o devolvido conta só esta');
select is(pg_temp.marcar(jsonb_build_array(jsonb_build_object('id', pg_temp.id('p1'), 'resultado', 'enviado'),
                                           jsonb_build_object('id', pg_temp.id('p2'), 'resultado', 'devolvido'))) ->> 'enviados',
  '1', 'P1 sai na segunda tentativa');
select results_eq(
  $$ select (pg_temp.item('p1')).enviado_em is not null, (pg_temp.item('p1')).erro_codigo $$,
  $$ values (true, null::text) $$, 'enviado depois da falha: o código de erro sai');

-- Limite de tentativas: a quinta falha desiste.
update private.email_saida set tentativas = 4 where id = pg_temp.id('p2');
select pg_temp.reservar();
select is(pg_temp.marcar(jsonb_build_array(jsonb_build_object('id', pg_temp.id('p2'), 'resultado', 'falha', 'erro', 'smtp_limite'))) ->> 'desistidos',
  '1', 'a quinta tentativa que falha desiste');
select results_eq(
  $$ select (pg_temp.item('p2')).tentativas, (pg_temp.item('p2')).desistido_em is not null, (pg_temp.item('p2')).erro_codigo $$,
  $$ values (5, true, 'smtp_limite') $$, 'esgotadas as tentativas, o item fica com o último código e não volta');

-- ---------------------------------------------------------------------------------------------------------------------
-- Resumo (só números) e retenção
-- ---------------------------------------------------------------------------------------------------------------------
select is(
  (select array_agg(k order by k) from jsonb_object_keys(public.email_saida_resumo()) as k),
  array['desistidos', 'em_envio', 'enviados', 'pendente_mais_antigo_min', 'pendentes', 'por_erro'],
  'o resumo tem só contagens (e os códigos de erro), sem destinatário');

insert into private.email_saida (user_id, modelo, dados, criado_em, tentativas, enviado_em, desistido_em, erro_codigo)
select pg_temp.u(5), 'resgate_confirmado', (pg_temp.item('p1')).dados, now() - x.idade, 1,
       case when x.fim = 'enviado' then now() - x.idade end, case when x.fim = 'desistido' then now() - x.idade end,
       case when x.fim = 'desistido' then 'smtp_recusado' end
  from (values ('enviado', interval '8 days'), ('enviado', interval '6 days'),
               ('desistido', interval '31 days'), ('desistido', interval '29 days')) as x (fim, idade);
select cmp_ok(private.email_saida_reter(100000), '>=', 2, 'a retenção conta o que apagou');
select results_eq(
  $$ select e.enviado_em is not null, e.criado_em > now() - interval '7 days' from private.email_saida e
      where e.user_id = pg_temp.u(5) order by e.criado_em $$,
  $$ values (false, false), (true, true) $$,
  'enviado há mais de 7 dias e desistido há mais de 30 saem; os mais novos ficam');
select results_eq(
  $$ select j.schedule::text, j.command::text from cron.job j where j.jobname = 'baly_reter_emails' $$,
  $$ values ('45 6 * * *', 'select private.email_saida_reter(10000)') $$, 'a retenção roda todo dia (pg_cron, UTC)');

-- Pela API, o participante não confirma nem mexe na fila.
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(6), 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok($$ select public.email_saida_reservar(10) $$, '42501', null, 'participante não reserva a fila pela API');
select throws_ok($$ select public.confirm_redemption('e5000000-0000-4000-8000-000000000006', gen_random_uuid(), 1, null, null, false, 'v1:Y2Vs:Y2VsdWxhcg==:dGFn', 'SP') $$,
  '42501', null, 'participante não chama a confirmação direto pela API (só pelo serviço, com a senha e o Turnstile)');
reset role;

select * from finish();
rollback;
