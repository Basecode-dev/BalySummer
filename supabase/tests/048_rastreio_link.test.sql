-- rastreio_link (25/11/2026, spec S-16; P-340): o código e o link de rastreio, obrigatórios para marcar o brinde como
-- enviado (entrega em casa), chegam ao participante no sino (com o link) e por e-mail (fila `brinde_enviado`). A
-- logística corrige os dois enquanto o brinde está enviado (aviso e e-mail de novo; nada se nada mudou); o reenvio
-- apaga os dois. Leituras com o link; papéis; formato conferido no banco.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(42);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('fd000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('rastreio-link:' || p, 'sha256'), 'hex');
$$;
create function pg_temp.cifra(p text) returns text language sql immutable as $$
  select 'v1:aXY=:' || encode(convert_to(p, 'UTF8'), 'base64') || ':dGFn';
$$;

update public.reward_products set ativo = false where ativo;

-- Participantes 1 e 2 com endereço e celular (o brinde nasce em conferência). Equipe: 20 auditora, 21 logística.
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 's16-' || n || '@teste.local', now() from unnest(array[1, 2, 20, 21]) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem, endereco_enc, endereco_hash,
                             endereco_em, telefone_enc, uf)
select pg_temp.u(n), 'Sintética S16 ' || n, pg_temp.h('cpf-' || n), 'v1:aXY=:Y2lmcmE=:dGFn', date '1990-01-15', 'ativo',
       'teste', pg_temp.cifra('end-' || n), pg_temp.h('end-' || n), now(), pg_temp.cifra('cel-' || n), 'SP'
  from unnest(array[1, 2]) as n;
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em, adm) values
  (pg_temp.u(20), 'auditor', 'Ana S16', 'teste', now(), false),
  (pg_temp.u(21), 'logistica', 'Lia S16', 'teste', now(), false);
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s select 'p' || n, pg_temp.u(n), tests.sessao(pg_temp.u(n)) from unnest(array[1, 2]) as n;
insert into s values
  ('a', pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '0', true)),
  ('l', pg_temp.u(21), tests.sessao(pg_temp.u(21), 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql stable as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql stable as $$ select s.sid from s where s.nome = p $$;

insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo) values
  ('S16 Kit', 98960, 'Kit S16', 10, 5, true);
create function pg_temp.brinde(p text) returns public.redemptions language sql stable as $$
  select d.* from public.redemptions d
    join public.reward_products w on w.id = d.reward_product_id and w.nome = 'S16 Kit' and w.created_at = now()
   where d.user_id = pg_temp.uid(p)
   order by d.id desc limit 1;
$$;
create function pg_temp.id(p text) returns bigint language sql stable as $$ select (pg_temp.brinde(p)).id $$;
create function pg_temp.avancar(p text, p_rastreio text default null, p_link text default null) returns jsonb
language sql as $$
  select public.advance_redemption(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.id(p), p_rastreio, null, p_link);
$$;
create function pg_temp.corrigir(p_quem text, p text, p_rastreio text, p_link text) returns jsonb language sql as $$
  select public.update_redemption_tracking(pg_temp.uid(p_quem), pg_temp.sid(p_quem), pg_temp.id(p), p_rastreio, p_link);
$$;
create function pg_temp.emails(p text) returns setof private.email_saida language sql stable as $$
  select e.* from private.email_saida e where e.user_id = pg_temp.uid(p) and e.modelo = 'brinde_enviado' order by e.id;
$$;
create function pg_temp.aviso(p text, p_tipo text) returns public.notifications language sql stable as $$
  select n.* from public.notifications n where n.user_id = pg_temp.uid(p) and n.tipo = p_tipo order by n.id desc limit 1;
$$;

-- Os dois brindes nascem em conferência; a auditora confere; a logística separa.
select private.conceder_faixas(pg_temp.uid(x.p), 98960, pg_temp.u(20)) from (values ('p1'), ('p2')) as x (p);
create function pg_temp.preparar(p text) returns void language plpgsql as $$
begin
  perform public.redemption_review_detail(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.id(p));
  perform public.release_redemption(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.id(p));
  perform pg_temp.avancar(p);
end $$;
select pg_temp.preparar('p1'), pg_temp.preparar('p2');

-- =====================================================================================================================
-- Estrutura
-- =====================================================================================================================
select has_column('public', 'redemptions', 'rastreio_url', 'redemptions.rastreio_url');
select has_column('public', 'notifications', 'link', 'notifications.link');
select ok(not has_column_privilege('authenticated', 'public.redemptions', 'rastreio_url', 'SELECT')
          and not has_column_privilege('anon', 'public.redemptions', 'rastreio_url', 'SELECT'),
  'o link do brinde não vai para a API (o site lê pelo serviço)');
select hasnt_function('public', 'advance_redemption', array['uuid', 'uuid', 'bigint', 'text', 'bigint'],
  'a assinatura de cinco argumentos do advance_redemption saiu (DROP)');
select results_eq(
  $$ select p.proname::text collate "default", has_function_privilege('anon', p.oid, 'EXECUTE'),
            has_function_privilege('authenticated', p.oid, 'EXECUTE'), has_function_privilege('service_role', p.oid, 'EXECUTE'),
            p.prosecdef
       from pg_proc p
      where p.oid in ('public.advance_redemption(uuid, uuid, bigint, text, bigint, text)'::regprocedure,
                      'public.update_redemption_tracking(uuid, uuid, bigint, text, text)'::regprocedure)
      order by 1 $$,
  $$ values ('advance_redemption', false, false, true, true), ('update_redemption_tracking', false, false, true, true) $$,
  'funções: só service_role, security definer');
select ok(not exists (select 1 from pg_proc p where p.proname = 's16_trocar'), 'a função auxiliar da migração saiu');
select throws_ok(
  $$ insert into private.email_saida (user_id, modelo, dados) values (pg_temp.uid('p1'), 'brinde_enviado',
       jsonb_build_object('protocolo', 'BALY-2026-000001', 'nome', 'Kit', 'rastreio', 'BR1', 'link', 'http://x.com',
                          'corrigido', false)) $$,
  '23514', null, 'a fila recusa e-mail de envio com link fora do formato');

-- =====================================================================================================================
-- Marcar como enviado: código e link obrigatórios
-- =====================================================================================================================
select is((pg_temp.brinde('p1')).status, 'separado', 'p1 está separado');
select throws_ok($$ select pg_temp.avancar('p1', 'BR123456789BR') $$, '22023', 'tracking_link_required',
  'sem o link, não marca como enviado');
select throws_ok($$ select pg_temp.avancar('p1', null, 'https://rastreamento.correios.com.br/') $$, '22023',
  'tracking_required', 'sem o código, também não');
select throws_ok($$ select pg_temp.avancar('p1', 'BR123456789BR', 'http://rastreamento.correios.com.br/') $$, '22023',
  'tracking_link_invalid', 'link sem https é recusado');
select throws_ok($$ select pg_temp.avancar('p1', 'BR123456789BR', 'https://exemplo.com:99999/x') $$, '22023',
  'tracking_link_invalid', 'link com porta é recusado (uma porta inválida quebraria a leitura do domínio)');
select throws_ok($$ select pg_temp.avancar('p1', 'BR123456789BR', 'https://exemplo.com/a b') $$, '22023',
  'tracking_link_invalid', 'link com espaço é recusado');
select throws_ok($$ select pg_temp.avancar('p1', 'BR123456789BR', 'https://exemplo.com/"><script>') $$, '22023',
  'tracking_link_invalid', 'link com aspas ou < > é recusado');
select throws_ok($$ select pg_temp.avancar('p1', 'BR123456789BR', 'https://' || repeat('a', 300) || '.com') $$, '22023',
  'tracking_link_invalid', 'link com mais de 300 caracteres é recusado');
select is(pg_temp.avancar('p1', 'BR123456789BR', 'https://rastreamento.correios.com.br/app/index.php?objeto=BR123456789BR')
            ->> 'rastreio_url',
  'https://rastreamento.correios.com.br/app/index.php?objeto=BR123456789BR', 'com o código e o link, marca como enviado');
select results_eq(
  $$ select status, rastreio, rastreio_url from public.redemptions where id = pg_temp.id('p1') $$,
  $$ values ('enviado'::text, 'BR123456789BR'::text,
             'https://rastreamento.correios.com.br/app/index.php?objeto=BR123456789BR'::text) $$,
  'o brinde guarda o código e o link');
select results_eq(
  $$ select n.titulo, n.link, n.texto like '%BR123456789BR%' from pg_temp.aviso('p1', 'resgate_enviado') n $$,
  $$ values ('Seu brinde foi enviado'::text, 'https://rastreamento.correios.com.br/app/index.php?objeto=BR123456789BR'::text,
             true) $$,
  'o aviso no sino leva o código e o link');
select results_eq(
  $$ select e.dados from pg_temp.emails('p1') e $$,
  $$ values (jsonb_build_object('protocolo', (pg_temp.brinde('p1')).protocolo, 'nome', 'S16 Kit',
                                'rastreio', 'BR123456789BR',
                                'link', 'https://rastreamento.correios.com.br/app/index.php?objeto=BR123456789BR',
                                'corrigido', false)) $$,
  'um e-mail de envio na fila, com o protocolo, o brinde, o código e o link');
select is((select a.dados from public.audit_log a
            where a.acao = 'resgate_avancado' and a.entidade_id = pg_temp.id('p1')::text and a.at = now()
              and a.dados ->> 'para' = 'enviado'),
  '{"de": "separado", "para": "enviado"}'::jsonb, 'a auditoria do avanço guarda de onde e para onde (separado → enviado)');

-- =====================================================================================================================
-- Leituras com o link
-- =====================================================================================================================
select ok(public.historico_resgates(pg_temp.uid('p1'), pg_temp.sid('p1'), null, null, 20) -> 'itens'
            @> jsonb_build_array(jsonb_build_object(
                 'rastreio', 'BR123456789BR',
                 'rastreio_url', 'https://rastreamento.correios.com.br/app/index.php?objeto=BR123456789BR')),
  'o histórico do participante traz o link');
select ok(public.notifications_list(pg_temp.uid('p1'), pg_temp.sid('p1'), null, 20) -> 'itens'
            @> jsonb_build_array(jsonb_build_object(
                 'tipo', 'resgate_enviado',
                 'link', 'https://rastreamento.correios.com.br/app/index.php?objeto=BR123456789BR')),
  'o sino traz o link');
select is(public.redemption_detail_logistics(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.id('p1'), null, null)
            ->> 'rastreio_url',
  'https://rastreamento.correios.com.br/app/index.php?objeto=BR123456789BR', 'o detalhe da logística traz o link');
select ok(private.lgpd_dados_titular(pg_temp.uid('p1')) -> 'resgates' @> jsonb_build_array(jsonb_build_object(
            'rastreio_url', 'https://rastreamento.correios.com.br/app/index.php?objeto=BR123456789BR'))
          and private.lgpd_dados_titular(pg_temp.uid('p1')) -> 'avisos' @> jsonb_build_array(jsonb_build_object(
            'tipo', 'resgate_enviado',
            'link', 'https://rastreamento.correios.com.br/app/index.php?objeto=BR123456789BR')),
  'a cópia dos dados (LGPD) traz o link do brinde e do aviso');

-- =====================================================================================================================
-- Corrigir enquanto enviado
-- =====================================================================================================================
select is(pg_temp.corrigir('l', 'p1', 'AA987654321BR', 'https://www.jadlog.com.br/tracking?cte=987') ->> 'alterado', 'true',
  'a logística corrige o código e o link');
select results_eq(
  $$ select rastreio, rastreio_url from public.redemptions where id = pg_temp.id('p1') $$,
  $$ values ('AA987654321BR'::text, 'https://www.jadlog.com.br/tracking?cte=987'::text) $$, 'o brinde guarda os novos');
select results_eq(
  $$ select n.titulo, n.link from pg_temp.aviso('p1', 'resgate_rastreio') n $$,
  $$ values ('Rastreio do seu brinde atualizado'::text, 'https://www.jadlog.com.br/tracking?cte=987'::text) $$,
  'o participante recebe outro aviso, com o link novo');
select is((select array_agg((e.dados ->> 'corrigido') || ':' || (e.dados ->> 'rastreio') order by e.id)
             from pg_temp.emails('p1') e),
  array['false:BR123456789BR', 'true:AA987654321BR'], 'e outro e-mail, marcado como correção');
select is(pg_temp.corrigir('l', 'p1', 'AA987654321BR', 'https://www.jadlog.com.br/tracking?cte=987') ->> 'alterado', 'false',
  'corrigir com os mesmos valores não muda nada');
select is((select count(*)::integer from pg_temp.emails('p1')), 2, 'e não manda outro e-mail');
select is((select count(*)::integer from public.audit_log a
            where a.acao = 'rastreio_corrigido' and a.entidade = 'redemptions' and a.entidade_id = pg_temp.id('p1')::text
              and a.actor = pg_temp.uid('l') and a.at = now()), 1, 'a correção fica na auditoria (uma vez)');
select throws_ok($$ select pg_temp.corrigir('l', 'p1', 'AA987654321BR', 'javascript:alert(1)') $$, '22023',
  'tracking_link_invalid', 'a correção confere o formato do link');
select throws_ok($$ select pg_temp.corrigir('l', 'p1', null, 'https://www.jadlog.com.br/x') $$, '22023',
  'tracking_required', 'a correção pede o código');
select throws_ok($$ select pg_temp.corrigir('l', 'p1', 'AA987654321BR', null) $$, '22023',
  'tracking_link_required', 'e o link');
select throws_ok($$ select pg_temp.corrigir('a', 'p1', 'AA987654321BR', 'https://www.jadlog.com.br/x') $$, '42501',
  'forbidden', 'a auditora não corrige o rastreio');
select throws_ok($$ select pg_temp.corrigir('p1', 'p1', 'AA987654321BR', 'https://www.jadlog.com.br/x') $$, '42501',
  'forbidden', 'o participante também não');
select throws_ok($$ select pg_temp.corrigir('l', 'p2', 'AA987654321BR', 'https://www.jadlog.com.br/x') $$, 'P0001',
  'tracking_not_editable', 'brinde ainda separado não tem rastreio para corrigir');

-- =====================================================================================================================
-- Reenvio e entrega
-- =====================================================================================================================
select is(public.resend_redemption(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.id('p1')) ->> 'status', 'separado',
  'o reenvio volta o brinde para separado');
select results_eq($$ select rastreio, rastreio_url from public.redemptions where id = pg_temp.id('p1') $$,
  $$ values (null::text, null::text) $$, 'e apaga o código e o link');
select is(pg_temp.avancar('p1', 'BR000000001BR', 'https://rastreamento.correios.com.br/?o=BR000000001BR') ->> 'status',
  'enviado', 'o novo envio pede código e link de novo');
select is((select count(*)::integer from pg_temp.emails('p1')), 3, 'e manda outro e-mail');
select pg_temp.avancar('p1');
select throws_ok($$ select pg_temp.corrigir('l', 'p1', 'BR000000002BR', 'https://rastreamento.correios.com.br/') $$,
  'P0001', 'tracking_not_editable', 'brinde entregue não tem o rastreio corrigido');

select * from finish();
rollback;
