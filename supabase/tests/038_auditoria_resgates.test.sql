-- auditoria_resgates (10/11/2026, pedido do responsável): o pedido de resgate confirmado passa pelo auditor antes da
-- logística. O auditor lista e abre o pedido (endereço e celular cifrados, e-mail, pontos, outros brindes), confirma
-- (vai para a logística), devolve com um texto para o participante corrigir (volta a `disponivel`, sem endereço,
-- celular nem prazo; o texto aparece no cartão do brinde e no aviso, nunca na auditoria) ou cancela com motivo. Conta
-- própria ou ligada recusa. Em Entregas, a logística não vê o que está em conferência. Desde a S-20 (26/11), ela
-- também confere (pgTAP 052): os testes que a deixavam fora passaram a conferir que ela entra com as mesmas regras.
-- regulamento_vs3 (S-12, 17/11): sem confirmação; o brinde vai para a conferência quando o perfil tem endereço e
-- celular, e o devolvido volta quando o participante corrige o Perfil.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem: P1 com dois brindes em conferência (A e B), P2 com um (A), PM no mesmo aparelho do auditor (conflito);
-- A auditor, L logística. Os perfis têm o celular; o endereço, cadastrado depois da concessão, libera os brindes.
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('e8000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('auditoria-resgates:' || p, 'sha256'), 'hex');
$$;
create function pg_temp.cifra(p text) returns text language sql immutable as $$
  select 'v1:aXY=:' || encode(convert_to(p, 'UTF8'), 'base64') || ':dGFn';
$$;

update public.settings set valor = 'false' where chave = 'modo_instabilidade';

insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 'auditoria-res-' || n || '@teste.local', now() from unnest(array[1, 2, 3, 8, 9]) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem, telefone_enc, uf) values
  (pg_temp.u(1), 'Paula Pedido', pg_temp.h('cpf-1'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste', pg_temp.cifra('cel-1'), 'SP'),
  (pg_temp.u(2), 'Pedro Pedido', pg_temp.h('cpf-2'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste', pg_temp.cifra('cel-2'), 'SP'),
  (pg_temp.u(3), 'Mesmo Aparelho', pg_temp.h('cpf-3'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste', pg_temp.cifra('cel-3'), 'SP');
insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, ativado_em) values
  (pg_temp.u(8), 'auditor', 'Ana Auditora', pg_temp.h('cpf-a'), 'teste', now()),
  (pg_temp.u(9), 'logistica', 'Lia Logística', pg_temp.h('cpf-l'), 'teste', now());
insert into private.staff_devices (device_hash, user_id) values (pg_temp.h('aparelho-a'), pg_temp.u(8));
insert into private.devices (device_hash, user_id) values (pg_temp.h('aparelho-a'), pg_temp.u(3));
create temp table s (n integer primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  (1, pg_temp.u(1), tests.sessao(pg_temp.u(1))),
  (2, pg_temp.u(2), tests.sessao(pg_temp.u(2))),
  (3, pg_temp.u(3), tests.sessao(pg_temp.u(3))),
  (8, pg_temp.u(8), tests.sessao(pg_temp.u(8), 'aal2', interval '0', true)),
  (9, pg_temp.u(9), tests.sessao(pg_temp.u(9), 'aal2', interval '0', true));
create function pg_temp.sid(n integer) returns uuid language sql as $$ select s.sid from s where s.n = $1 $$;

insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo) values
  ('Faixa Auditoria A', 98510, 'Modelo A', 10, 10, false),
  ('Faixa Auditoria B', 98520, 'Modelo B', 10, 10, false);
create temp table b (nome text primary key, id bigint not null) on commit drop;
insert into b
select x.nome, private.conceder_brinde(pg_temp.u(x.dono), w.id, w.nome, w.faixa_pontos, pg_temp.u(x.dono))
  from (values ('p1a', 1, 'Faixa Auditoria A'), ('p1b', 1, 'Faixa Auditoria B'), ('p2a', 2, 'Faixa Auditoria A'),
               ('pma', 3, 'Faixa Auditoria A')) as x (nome, dono, faixa)
  join public.reward_products w on w.nome = x.faixa and w.created_at = now();
create function pg_temp.id(p text) returns bigint language sql as $$ select b.id from b where b.nome = p $$;
-- Quem concede reserva a unidade (como a aprovação e a ativação da faixa); aqui, à mão.
update public.reward_products w
   set reservado = (select count(*) from b join public.redemptions d on d.id = b.id where d.reward_product_id = w.id)
 where w.nome like 'Faixa Auditoria %' and w.created_at = now();
-- O endereço no Perfil (o celular já está lá): libera os brindes do titular (regulamento_vs3).
create function pg_temp.endereco(p_dono integer) returns jsonb language sql as $$
  select public.set_profile_address(s.uid, s.sid, pg_temp.cifra('end-' || p_dono), pg_temp.h('end-' || p_dono))
    from s where s.n = p_dono;
$$;
select pg_temp.endereco(n) from unnest(array[1, 2, 3]) as n;

-- ---------------------------------------------------------------------------------------------------------------------
-- Quem executa e a tela
-- ---------------------------------------------------------------------------------------------------------------------
select ok(not has_function_privilege('authenticated', 'public.return_redemption(uuid, uuid, bigint, text)', 'execute')
          and not has_function_privilege('authenticated', 'public.redemption_review_detail(uuid, uuid, bigint)', 'execute')
          and not has_function_privilege('authenticated', 'public.redemptions_for_review(uuid, uuid, bigint, integer)', 'execute'),
  'o participante não chama as funções da conferência');
select ok('conferencia' = any (private.telas_do_papel('auditor')) and 'conferencia' = any (private.telas_do_papel('logistica')),
  'a tela é do auditor e, desde a S-20, também da logística');
select ok(public.redemptions_for_review(pg_temp.u(9), pg_temp.sid(9), null, 20) ? 'itens',
  'S-20: a logística lista a conferência');

-- ---------------------------------------------------------------------------------------------------------------------
-- A fila e o pedido
-- ---------------------------------------------------------------------------------------------------------------------
select results_eq(
  $$ select (i ->> 'id')::bigint, (i ->> 'abertos_da_pessoa')::integer, i ->> 'situacao'
       from jsonb_array_elements(public.redemptions_for_review(pg_temp.u(8), pg_temp.sid(8), pg_temp.id('p1a') - 1, 200) -> 'itens') as i
      where (i ->> 'id')::bigint in (select id from b) order by 1 $$,
  $$ select id, case when nome like 'p1%' then 2 else 1 end, 'ativo' from b order by id $$,
  'a fila do auditor: os pedidos confirmados, do mais antigo, com os brindes abertos da pessoa');
select set_config('t.d', public.redemption_review_detail(pg_temp.u(8), pg_temp.sid(8), pg_temp.id('p1a'))::text, true);
select results_eq(
  $$ select d ->> 'endereco_enc', d ->> 'telefone_enc', d -> 'participante' ->> 'email',
            (d -> 'participante' ->> 'id')::uuid, jsonb_array_length(d -> 'outros_brindes')
       from (select current_setting('t.d')::jsonb as d) x $$,
  $$ values (pg_temp.cifra('end-1'), pg_temp.cifra('cel-1'), 'auditoria-res-1@teste.local', pg_temp.u(1), 1) $$,
  'o pedido: endereço e celular cifrados (o serviço decifra), o e-mail e os outros brindes da pessoa');
select is((select count(*)::integer from public.audit_log where acao = 'endereco_visto' and entidade_id = pg_temp.id('p1a')::text
            and actor = pg_temp.u(8) and at = now()), 1, 'cada abertura do pedido vai para a auditoria');
select is(public.redemption_review_detail(pg_temp.u(9), pg_temp.sid(9), pg_temp.id('p1a')) ->> 'endereco_enc', pg_temp.cifra('end-1'),
  'S-20: a logística abre o pedido em conferência');
select is(public.redemption_review_detail(pg_temp.u(8), pg_temp.sid(8), pg_temp.id('pma')),
  '{"ok": false, "motivo": "conflict_of_interest"}'::jsonb, 'conta no mesmo aparelho do auditor: conflito de interesse');
select is((select count(*)::integer from public.audit_log where acao = 'conflito_interesse_barrado'
            and entidade_id = pg_temp.id('pma')::text and alerta and at = now()), 1, 'o conflito vira alerta à gestão');
select is(public.release_redemption(pg_temp.u(8), pg_temp.sid(8), pg_temp.id('pma')),
  '{"ok": false, "motivo": "conflict_of_interest"}'::jsonb, 'nem confirma o próprio pedido');
select is(public.return_redemption(pg_temp.u(8), pg_temp.sid(8), pg_temp.id('pma'), 'Corrija o número da casa, por favor.'),
  '{"ok": false, "motivo": "conflict_of_interest"}'::jsonb, 'nem devolve');

-- ---------------------------------------------------------------------------------------------------------------------
-- Devolver
-- ---------------------------------------------------------------------------------------------------------------------
select throws_ok($$ select public.return_redemption(pg_temp.u(8), pg_temp.sid(8), pg_temp.id('p1b'), 'curto') $$, '22023',
  'reason_required', 'devolver exige um texto (10 a 400 caracteres)');
select throws_ok($$ select public.return_redemption(pg_temp.u(9), pg_temp.sid(9), pg_temp.id('p1b'), 'curto') $$, '22023',
  'reason_required', 'S-20: a logística devolve com as mesmas regras (o texto de 10 a 400 caracteres)');
select is(public.return_redemption(pg_temp.u(8), pg_temp.sid(8), pg_temp.id('p1b'), '  O CEP não   bate com a cidade.  ') ->> 'status',
  'disponivel', 'o auditor devolve: o brinde volta a disponível');
select results_eq(
  $$ select status, endereco_enc is null and endereco_hash is null and telefone_enc is null and confirmado_em is null
                    and prazo_postagem_ate is null, correcao_pedida
       from public.redemptions where id = pg_temp.id('p1b') $$,
  $$ values ('disponivel', true, 'O CEP não bate com a cidade.') $$,
  'sem endereço, celular, confirmação nem prazo; o texto guardado (espaços normalizados)');
select is((select texto from public.notifications where user_id = pg_temp.u(1) and titulo = 'Corrija os dados de entrega do seu brinde'),
  'Faixa Auditoria B · O CEP não bate com a cidade. Corrija no Perfil: o brinde volta para a conferência quando o perfil for salvo.',
  'o aviso ao participante traz o texto e pede a correção no Perfil (regulamento_vs3)');
select ok((select dados = '{"de": "solicitado", "para": "disponivel"}'::jsonb from public.audit_log
            where acao = 'resgate_devolvido' and entidade_id = pg_temp.id('p1b')::text and actor = pg_temp.u(8)),
  'a auditoria registra a devolução sem o texto');
select is((select f -> 'brinde' ->> 'correcao' from jsonb_array_elements(private.faixas_do_participante(pg_temp.u(1), 0)) as f
            where f ->> 'nome' = 'Faixa Auditoria B'),
  'O CEP não bate com a cidade.', 'o cartão do brinde devolvido mostra o que corrigir');
select is(pg_temp.endereco(1) ->> 'brindes_liberados', '1', 'o participante corrige o endereço no Perfil: o brinde é liberado de novo');
select results_eq(
  $$ select d.prazo_postagem_ate = now() + interval '30 days',
            (select f -> 'brinde' ->> 'correcao' from jsonb_array_elements(private.faixas_do_participante(pg_temp.u(1), 0)) as f
              where f ->> 'nome' = 'Faixa Auditoria B')
       from public.redemptions d where d.id = pg_temp.id('p1b') $$,
  $$ values (true, null::text) $$,
  'os 30 dias recomeçam na nova liberação, e o texto some do cartão');

-- ---------------------------------------------------------------------------------------------------------------------
-- Confirmar e cancelar
-- ---------------------------------------------------------------------------------------------------------------------
select throws_ok($$ select public.release_redemption(pg_temp.u(9), pg_temp.sid(9), pg_temp.id('p1a')) $$, 'P0001', 'redemption_changed',
  'S-20: a logística confere, e a D30 vale para ela (o endereço mudou depois da abertura dela)');
select is(public.redemptions_for_logistics(pg_temp.u(9), pg_temp.sid(9), null,
                                           (select protocolo from public.redemptions where id = pg_temp.id('p1a')), null, 20) -> 'itens',
  '[]'::jsonb, 'em conferência, a logística não vê o pedido');
-- A correção do Perfil também trocou o endereço de A, em conferência (S-11): o auditor abre o pedido de novo (D30).
select public.redemption_review_detail(pg_temp.u(8), pg_temp.sid(8), pg_temp.id('p1a'));
select is(public.release_redemption(pg_temp.u(8), pg_temp.sid(8), pg_temp.id('p1a')) ->> 'status', 'aprovado',
  'o auditor confirma: vai para a logística');
select is(jsonb_array_length(public.redemptions_for_logistics(pg_temp.u(9), pg_temp.sid(9), null,
                               (select protocolo from public.redemptions where id = pg_temp.id('p1a')), null, 20) -> 'itens'),
  1, 'aprovado pelo auditor, a logística vê');
select is(public.cancel_redemption(pg_temp.u(9), pg_temp.sid(9), pg_temp.id('p2a'), 'endereço inexistente no CEP') ->> 'status',
  'cancelado', 'S-20: a logística cancela o pedido em conferência');
select is(public.cancel_redemption(pg_temp.u(8), pg_temp.sid(8), pg_temp.id('p1b'), 'suspeita de fraude no cadastro') ->> 'status',
  'cancelado', 'o auditor cancela com motivo');
select throws_ok($$ select public.cancel_redemption(pg_temp.u(8), pg_temp.sid(8), pg_temp.id('p1a'), 'mudou de ideia sobre o pedido') $$,
  'P0001', 'redemption_not_cancellable', 'o auditor não cancela o que já está com a logística');

select * from finish();
rollback;
