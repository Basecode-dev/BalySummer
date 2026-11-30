-- corrigir_cupom_aprovado (S-26, P-363 e P-174, 30/11/2026): a gestão corrige os pontos de um cupom aprovado, para mais
-- (o complemento até o teto, com as faixas alcançadas na hora) ou para menos (o estorno do que o cupom creditou; zerado,
-- o cupom fica estornado), uma vez por cupom, com a foto vista, o conflito barrado, a conta ativa e não impedida e os
-- pontos de cada produto vigentes no envio. O brinde de uma faixa que deixa de ser alcançada é cancelado se ainda não
-- foi enviado (o enviado fica, com alerta), e o cancelado pela correção não impede uma nova concessão. As leituras da
-- equipe e do participante mostram a correção.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou (o prefixo
-- `zzzs26` dos nomes só existe aqui).
begin;
create extension if not exists pgtap with schema extensions;
select plan(98);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('57000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('corrigir-cupom-aprovado:' || p, 'sha256'), 'hex');
$$;

update public.settings set valor = 'false' where chave = 'modo_instabilidade';
update public.settings set valor = '200' where chave = 'max_pontos_cpf';
update public.settings set valor = 'null' where chave = 'max_pontos_cupom';
-- Só as faixas deste arquivo valem (como no 027): as do banco ficam inativas até o rollback.
update public.reward_products set ativo = false where ativo;
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo) values
  ('Faixa S26 45', 45, 'Fardo S26', 10, 50, true),
  ('Faixa S26 150', 150, 'Kit S26', 10, 50, true);
create function pg_temp.faixa(p integer) returns bigint language sql as $$
  select w.id from public.reward_products w where w.nome = 'Faixa S26 ' || p;
$$;
insert into private.reward_parts (nome, estoque_total) values ('Peça S26', 10);
update public.reward_products
   set peca_id = (select p.id from private.reward_parts p where p.nome = 'Peça S26')
 where id = pg_temp.faixa(45);
-- O 2 L vale 1 ponto e o de 250 ml, 2 (como o Coco e Açaí do caso da P-363); o histórico mudou de 2 para 5 e de 5 para 7
-- depois do envio dos cupons (vale o 2, o do envio); o inativo não entra na correção.
insert into public.products (sku, nome, embalagem, pontos, qtd_alerta, ordem, ativo) values
  ('s26_2l',      'Produto S26 2 L',    '2 L',    1, 99, 961, true),
  ('s26_250',     'Produto S26 250',    '250 ml', 2, 99, 962, true),
  ('s26_hist',    'Produto S26 Hist',   '473 ml', 7, 99, 963, true),
  ('s26_inativo', 'Produto S26 Inativo', '1 L',   3, 99, 964, false);
insert into public.product_points_history (sku, pontos_antes, pontos_depois, at) values
  ('s26_hist', 2, 5, now() - interval '1 day'),
  ('s26_hist', 5, 7, now() - interval '1 hour');

-- P1 a P10 participantes. P8 ligado a M (o mesmo aparelho); P9 sinalizado; P10 impedido (CPF na lista da Baly). Equipe:
-- A auditor, G e M gestão, L logística e R leitura.
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 's26-' || n || '@teste.local', now() - interval '10 days'
  from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 20, 22, 23, 24, 25]) as n;
insert into private.staff_impedidos (cpf_hash, origem) values (pg_temp.h('cpf-10'), 'teste');
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, uf, status, origem, created_at)
select pg_temp.u(n), 'Zzzs26 Pessoa ' || n, pg_temp.h('cpf-' || n), 'v1:aXY=:Y2lmcmE=:dGFn', date '1990-01-15', 'SP',
       case when n = 9 then 'sinalizado' else 'ativo' end, 'teste', now() - interval '10 days'
  from generate_series(1, 13) as n;
insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, ativado_em, adm) values
  (pg_temp.u(20), 'auditor',   'Ana S26', pg_temp.h('cpf-a'), 'teste', now(), false),
  (pg_temp.u(22), 'gestao',    'Gil S26', pg_temp.h('cpf-g'), 'teste', now(), false),
  (pg_temp.u(23), 'gestao',    'Mel S26', pg_temp.h('cpf-m'), 'teste', now(), false),
  (pg_temp.u(24), 'logistica', 'Lia S26', pg_temp.h('cpf-l'), 'teste', now(), false),
  (pg_temp.u(25), 'leitura',   'Rui S26', pg_temp.h('cpf-r'), 'teste', now(), false);
insert into private.staff_devices (device_hash, user_id) values (pg_temp.h('aparelho-m'), pg_temp.u(23));
insert into private.devices (device_hash, user_id) values (pg_temp.h('aparelho-m'), pg_temp.u(8));
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('p1', pg_temp.u(1), tests.sessao(pg_temp.u(1))),
  ('p2', pg_temp.u(2), tests.sessao(pg_temp.u(2))),
  ('a',  pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '0', true)),
  ('g',  pg_temp.u(22), tests.sessao(pg_temp.u(22), 'aal2', interval '0', true)),
  ('m',  pg_temp.u(23), tests.sessao(pg_temp.u(23), 'aal2', interval '0', true)),
  ('l',  pg_temp.u(24), tests.sessao(pg_temp.u(24), 'aal2', interval '0', true)),
  ('r',  pg_temp.u(25), tests.sessao(pg_temp.u(25), 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;

-- Cupom de `p_qtd` × `p_sku` (a `p_unit` pontos cada), enviado há 3 dias, com a foto em uso e o upload processado. Com
-- `p_status = 'aprovado'`, aprovado pela auditora A há 2 dias, com `p_creditados` (ou todos os pontos) no livro-razão.
create temp sequence chaves;
create function pg_temp.cupom(p_dono integer, p_sku text, p_qtd integer, p_unit integer,
                              p_status text default 'aprovado', p_creditados integer default null) returns bigint
language plpgsql as $$
declare
  v_n    bigint := nextval('chaves');
  v_id   bigint;
  v_foto bigint;
  v_up   uuid := gen_random_uuid();
  v_path text := pg_temp.u(p_dono)::text || '/' || v_up::text || '.jpg';
  v_pts  integer := p_qtd * p_unit;
  v_cred integer := coalesce(p_creditados, p_qtd * p_unit);
begin
  insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados,
                               created_at)
  values (pg_temp.u(p_dono), lpad(v_n::text, 44, '8'), '12345678000190', 'SP', '2611', '001', lpad(v_n::text, 9, '0'),
          v_pts, now() - make_interval(days => 3, secs => v_n))
  returning id into v_id;
  insert into public.receipt_items (receipt_id, user_id, sku, qtd, pontos_unit)
  values (v_id, pg_temp.u(p_dono), p_sku, p_qtd, p_unit);
  insert into private.receipt_photos (receipt_id, user_id, path, ordem, bytes, largura, altura, sha256)
  values (v_id, pg_temp.u(p_dono), v_path, 1, 1000, 100, 100, pg_temp.h('foto-' || v_n))
  returning id into v_foto;
  insert into private.uploads_emitidos (id, user_id, path, status, photo_id, ip_hash, expira_em, processado_em)
  values (v_up, pg_temp.u(p_dono), v_path, 'processado', v_foto, repeat('e', 64), now(), now());
  if p_status = 'aprovado' then
    update public.receipts r
       set status = 'aprovado', pontos_aprovados = v_pts, pontos_creditados = v_cred, reviewed_by = pg_temp.u(20),
           reviewed_at = now() - interval '2 days'
     where r.id = v_id;
    if v_cred > 0 then
      insert into public.points_ledger (user_id, tipo, valor, receipt_id) values (pg_temp.u(p_dono), 'credito_cupom', v_cred, v_id);
    end if;
  elsif p_status = 'reprovado' then
    update public.receipts r
       set status = 'reprovado', reviewed_by = pg_temp.u(20), reviewed_at = now() - interval '2 days',
           rejection_reason_id = (select m.id from public.rejection_reasons m
                                   where m.texto = 'O cupom não foi aprovado na análise.')
     where r.id = v_id;
  end if;
  return v_id;
end $$;
-- A foto vista por G agora (a correção pede a vista dos últimos 30 minutos).
create function pg_temp.viu(p_id bigint, p_quem text default 'g') returns void language sql as $$
  insert into private.photo_views (receipt_id, photo_id, staff_id)
  select p_id, f.id, pg_temp.uid(p_quem) from private.receipt_photos f where f.receipt_id = p_id and f.ordem is not null;
$$;
create function pg_temp.corrigir(p_quem text, p_id bigint, p_itens jsonb,
                                 p_just text default 'Correção pela foto no teste da S-26.') returns jsonb
language sql as $$
  select public.correct_approved_receipt(pg_temp.uid(p_quem), pg_temp.sid(p_quem), p_id, p_itens, p_just);
$$;

-- P1: c1 aprovado com 30 (o 2 L × 30) e corrigido para 60 (o 250 ml × 30): passa da faixa de 45. P2: 20 de outro
-- cupom e c2 aprovado com 30 (acumulado 50, o brinde de 45 disponível), zerado. P3: o mesmo, com o brinde já enviado,
-- e c3 corrigido para 10. P4: o brinde de 45 cancelado pela equipe (controle). P5: 180 de outro cupom e c5 com 20 (no
-- teto). P6: 190 de outro cupom e c6 aprovado com 30, creditados 10 (o teto cortou), corrigido para 20. P7: c7 corrigido
-- para o produto do histórico. P8 (ligado a M), P9 (sinalizado) e P10 (impedido): c8, c9 e c10. De P1, ainda c1a em
-- análise e c1r recusado.
create temp table c (nome text primary key, id bigint not null) on commit drop;
insert into c values ('o2', pg_temp.cupom(2, 's26_2l', 20, 1));
insert into c values ('o3', pg_temp.cupom(3, 's26_2l', 20, 1));
insert into c values ('o4', pg_temp.cupom(4, 's26_2l', 50, 1));
insert into c values ('o5', pg_temp.cupom(5, 's26_2l', 90, 2));
insert into c values ('o6', pg_temp.cupom(6, 's26_2l', 95, 2));
insert into c values ('c1', pg_temp.cupom(1, 's26_2l', 30, 1));
insert into c values ('c1a', pg_temp.cupom(1, 's26_2l', 5, 1, 'em_analise'));
insert into c values ('c1r', pg_temp.cupom(1, 's26_2l', 5, 1, 'reprovado'));
insert into c values ('c2', pg_temp.cupom(2, 's26_2l', 30, 1));
insert into c values ('c3', pg_temp.cupom(3, 's26_2l', 30, 1));
insert into c values ('c5', pg_temp.cupom(5, 's26_2l', 20, 1));
insert into c values ('c6', pg_temp.cupom(6, 's26_2l', 30, 1, 'aprovado', 10));
insert into c values ('c7', pg_temp.cupom(7, 's26_2l', 10, 1));
insert into c values ('c8', pg_temp.cupom(8, 's26_2l', 10, 1));
insert into c values ('c9', pg_temp.cupom(9, 's26_2l', 10, 1));
insert into c values ('c10', pg_temp.cupom(10, 's26_2l', 10, 1));
-- Revisão (30/11): P11 com 160 de outro cupom e c11 com 30 (acumulado 190: o complemento para mais é cortado no teto);
-- P12 com c12 aprovado antes da S-09 (`pontos_creditados` nulo); P13 com c13 de um produto desativado depois da compra.
insert into c values ('o11', pg_temp.cupom(11, 's26_2l', 80, 2));
insert into c values ('c11', pg_temp.cupom(11, 's26_2l', 30, 1));
insert into c values ('c12', pg_temp.cupom(12, 's26_2l', 10, 1));
update public.receipts set pontos_creditados = null where id = (select c.id from c where c.nome = 'c12');
insert into c values ('c13', pg_temp.cupom(13, 's26_inativo', 10, 3));
create function pg_temp.c(p text) returns bigint language sql as $$ select c.id from c where c.nome = p $$;
-- A vista é só inserção: a de c1 entra depois da recusa sem ela.
select pg_temp.viu(c.id) from c where c.nome <> 'c1';
select pg_temp.viu(pg_temp.c('c8'), 'm');

-- Os brindes de 45 de P2, P3 e P4 (concedidos como na aprovação); o de P3 já enviado; o de P4 cancelado pela equipe.
select private.conceder_faixas(pg_temp.u(n), 50, pg_temp.u(20)) from unnest(array[2, 3, 4]) as n;
update public.redemptions
   set status = 'enviado', endereco_enc = 'v1:aXY=:Y2lmcmE=:dGFn', confirmado_em = now() - interval '1 day',
       prazo_postagem_ate = now() + interval '29 days'
 where user_id = pg_temp.u(3) and origem = 'faixa';
update public.redemptions set status = 'cancelado', cancelado_motivo = 'Cancelado pela equipe no teste.'
 where user_id = pg_temp.u(4) and origem = 'faixa';

-- ---------------------------------------------------------------------------------------------------------------------
-- Só a gestão, com sessão
-- ---------------------------------------------------------------------------------------------------------------------
select throws_ok($$ select pg_temp.corrigir('a', pg_temp.c('c1'), '[{"sku": "s26_250", "qtd": 30}]') $$,
  '42501', 'forbidden', 'o auditor não corrige');
select throws_ok($$ select pg_temp.corrigir('l', pg_temp.c('c1'), '[{"sku": "s26_250", "qtd": 30}]') $$,
  '42501', 'forbidden', 'a logística não corrige');
select throws_ok($$ select pg_temp.corrigir('r', pg_temp.c('c1'), '[{"sku": "s26_250", "qtd": 30}]') $$,
  '42501', 'forbidden', 'a leitura não corrige');
select throws_ok($$ select pg_temp.corrigir('p1', pg_temp.c('c1'), '[{"sku": "s26_250", "qtd": 30}]') $$,
  '42501', 'forbidden', 'o participante não corrige');
select throws_ok(
  $$ select public.correct_approved_receipt(pg_temp.uid('g'), gen_random_uuid(), pg_temp.c('c1'),
                                            '[{"sku": "s26_250", "qtd": 30}]', 'Correção pela foto no teste.') $$,
  '42501', 'forbidden', 'a gestão com outra sessão não corrige');

-- ---------------------------------------------------------------------------------------------------------------------
-- A entrada
-- ---------------------------------------------------------------------------------------------------------------------
select throws_ok($$ select pg_temp.corrigir('g', pg_temp.c('c1'), '[{"sku": "s26_250", "qtd": 30}]', ' curta ') $$,
  '22023', 'reason_required', 'a justificativa tem de 10 a 200 caracteres');
select throws_ok($$ select pg_temp.corrigir('g', pg_temp.c('c1'), '{"sku": "s26_250", "qtd": 30}') $$,
  '22023', 'correction_invalid', 'os itens são uma lista');
select throws_ok($$ select pg_temp.corrigir('g', pg_temp.c('c1'), null) $$,
  '22023', 'correction_invalid', 'sem itens, não');
select throws_ok($$ select pg_temp.corrigir('g', pg_temp.c('c1'), '[{"sku": "s26_nao_existe", "qtd": 30}]') $$,
  '22023', 'correction_invalid', 'produto que não existe');
select throws_ok($$ select pg_temp.corrigir('g', pg_temp.c('c1'), '[{"sku": "s26_inativo", "qtd": 30}]') $$,
  '22023', 'correction_invalid', 'produto inativo');
select throws_ok($$ select pg_temp.corrigir('g', pg_temp.c('c1'), '[{"sku": "s26_250", "qtd": 0}]') $$,
  '22023', 'correction_invalid', 'quantidade zero');
select throws_ok($$ select pg_temp.corrigir('g', pg_temp.c('c1'), '[{"sku": "s26_250", "qtd": 100}]') $$,
  '22023', 'correction_invalid', 'quantidade acima de 99');
select throws_ok($$ select pg_temp.corrigir('g', pg_temp.c('c1'), '[{"sku": "s26_250", "qtd": "30"}]') $$,
  '22023', 'correction_invalid', 'quantidade em texto');
select throws_ok($$ select pg_temp.corrigir('g', pg_temp.c('c1'), '[{"sku": "s26_250", "qtd": 1.5}]') $$,
  '22023', 'correction_invalid', 'quantidade fracionada');
select throws_ok(
  $$ select pg_temp.corrigir('g', pg_temp.c('c1'), '[{"sku": "s26_250", "qtd": 10}, {"sku": "s26_250", "qtd": 5}]') $$,
  '22023', 'correction_invalid', 'produto repetido');
select throws_ok(
  $$ select pg_temp.corrigir('g', pg_temp.c('c1'),
                            (select jsonb_agg(jsonb_build_object('sku', 's26_250', 'qtd', 1)) from generate_series(1, 51))) $$,
  '22023', 'correction_invalid', 'mais de 50 itens');

-- ---------------------------------------------------------------------------------------------------------------------
-- O cupom e a conta
-- ---------------------------------------------------------------------------------------------------------------------
select throws_ok($$ select pg_temp.corrigir('g', 999999999999, '[{"sku": "s26_250", "qtd": 30}]') $$,
  'P0002', 'receipt_not_found', 'cupom que não existe');
select throws_ok($$ select pg_temp.corrigir('g', pg_temp.c('c1a'), '[{"sku": "s26_250", "qtd": 30}]') $$,
  'P0001', 'receipt_not_approved', 'cupom em análise: pela moderação');
select throws_ok($$ select pg_temp.corrigir('g', pg_temp.c('c1r'), '[{"sku": "s26_250", "qtd": 30}]') $$,
  'P0001', 'receipt_not_approved', 'cupom recusado: pela reavaliação');
select is(pg_temp.corrigir('m', pg_temp.c('c8'), '[{"sku": "s26_250", "qtd": 10}]') ->> 'motivo', 'conflict_of_interest',
  'a conta ligada a quem corrige é barrada (devolvido)');
select ok(exists (select 1 from public.audit_log a
                   where a.acao = 'conflito_interesse_barrado' and a.actor = pg_temp.u(23)
                     and a.entidade_id = pg_temp.c('c8')::text and a.alerta and a.dados ->> 'etapa' = 'corrigir'),
  'o conflito vai para a gestão como alerta');
select throws_ok($$ select pg_temp.corrigir('g', pg_temp.c('c9'), '[{"sku": "s26_250", "qtd": 10}]') $$,
  '42501', 'owner_restricted', 'conta sinalizada');
select throws_ok($$ select pg_temp.corrigir('g', pg_temp.c('c10'), '[{"sku": "s26_250", "qtd": 10}]') $$,
  '42501', 'owner_impeded', 'conta impedida');
select throws_ok($$ select pg_temp.corrigir('g', pg_temp.c('c1'), '[{"sku": "s26_250", "qtd": 30}]') $$,
  'P0001', 'photo_not_viewed', 'sem a foto vista por quem corrige');
select pg_temp.viu(pg_temp.c('c1'));
select throws_ok($$ select pg_temp.corrigir('g', pg_temp.c('c1'), '[{"sku": "s26_2l", "qtd": 30}]') $$,
  '22023', 'correction_unchanged', 'os mesmos pontos não são correção');
select throws_ok($$ select pg_temp.corrigir('g', pg_temp.c('c5'), '[{"sku": "s26_250", "qtd": 20}]') $$,
  'P0001', 'points_cap_reached', 'para mais, com o teto de 200 já atingido');
select is((public.receipt_for_staff(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c5')) ->> 'pode_corrigir')::boolean,
  true, 'o aprovado ainda não corrigido oferece o quadro');
select is((public.receipt_for_staff(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c1a')) ->> 'pode_corrigir')::boolean,
  false, 'o em análise não oferece');
select is((public.receipt_for_staff(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c9')) ->> 'pode_corrigir')::boolean,
  false, 'o da conta sinalizada não oferece');
-- A prévia para a tela avisar o que a correção faz: o acumulado, o que o cupom creditou, o teto e os brindes de faixa.
select is((public.receipt_for_staff(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c5')) -> 'correcao_previa')
            - 'produtos',
  '{"acumulado": 200, "creditados": 20, "teto": 200, "teto_cupom": null, "brindes": []}'::jsonb,
  'a prévia do aprovado no teto');
select is(public.receipt_for_staff(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.c('c5')) -> 'correcao_previa',
  'null'::jsonb, 'a prévia é só da gestão (o auditor não vê o acumulado nem os brindes da pessoa)');
-- Os produtos da prévia, com os pontos deles neste cupom: o do item (congelado), o do envio pelo histórico; o
-- desativado só quando está no cupom.
create temp table pv on commit drop as
  select x.nome, p ->> 'sku' as sku, (p ->> 'pontos')::integer as pontos
    from (values ('c7'), ('c13')) as x (nome),
         jsonb_array_elements(public.receipt_for_staff(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c(x.nome))
                              #> '{correcao_previa,produtos}') as p
   where p ->> 'sku' like 's26%';
select results_eq(
  $$ select nome, sku, pontos from pv order by nome, sku $$,
  $$ values ('c13'::text, 's26_250'::text, 2), ('c13', 's26_2l', 1), ('c13', 's26_hist', 2), ('c13', 's26_inativo', 3),
            ('c7', 's26_250', 2), ('c7', 's26_2l', 1), ('c7', 's26_hist', 2) $$,
  'a prévia traz os produtos com os pontos no cupom (o do envio, não o de agora; o desativado só se está no cupom)');
select is(public.receipt_for_staff(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c2')) #> '{correcao_previa,brindes}',
  '[{"nome": "Faixa S26 45", "faixa_pontos": 45, "status": "disponivel"}]'::jsonb,
  'a prévia traz o brinde de faixa da pessoa, com a situação');
select is(public.receipt_for_staff(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c1a')) -> 'correcao_previa',
  'null'::jsonb, 'sem prévia fora do aprovado');

-- ---------------------------------------------------------------------------------------------------------------------
-- Para mais: c1 de 30 para 60, com a faixa de 45
-- ---------------------------------------------------------------------------------------------------------------------
create temp table r1 on commit drop as
  select pg_temp.corrigir('g', pg_temp.c('c1'), '[{"sku": "s26_250", "qtd": 30}]') as r;
select is((select r ->> 'direcao' from r1), 'mais', 'a correção para mais');
select is((select (r ->> 'lancamento')::integer from r1), 30, 'lança a diferença');
select is((select (r ->> 'brindes_concedidos')::integer from r1), 1, 'concede a faixa alcançada');
select is((select r ->> 'status' from r1), 'aprovado', 'o cupom continua aprovado');
select results_eq(
  $$ select status, pontos_aprovados, pontos_creditados, correcao_gestao, pontos_declarados
       from public.receipts where id = pg_temp.c('c1') $$,
  $$ values ('aprovado'::text, 60, 60, true, 30) $$,
  'o cupom fica com os pontos corrigidos (acima dos declarados só com a correção)');
select results_eq(
  $$ select tipo, valor, created_by from public.points_ledger where receipt_id = pg_temp.c('c1') order by id $$,
  $$ values ('credito_cupom'::text, 30, null::uuid), ('complemento_cupom', 30, pg_temp.u(22)) $$,
  'o complemento entra no livro-razão');
select results_eq(
  $$ select saldo, acumulado from public.balances where user_id = pg_temp.u(1) $$,
  $$ values (60, 60) $$,
  'o saldo e o acumulado somam o complemento');
select is((select count(*)::integer from public.redemptions d
            where d.user_id = pg_temp.u(1) and d.reward_product_id = pg_temp.faixa(45) and d.status = 'disponivel'),
  1, 'o brinde de 45 concedido na hora');
select results_eq(
  $$ select pontos_antes, creditados_antes, pontos_depois, creditados_depois, lancamento, itens, itens_antes,
            corrigido_por, justificativa
       from private.receipt_correcoes where receipt_id = pg_temp.c('c1') $$,
  $$ values (30, 30, 60, 60, 30, '[{"sku": "s26_250", "qtd": 30, "pontos_unit": 2}]'::jsonb,
             '[{"sku": "s26_2l", "qtd": 30, "qtd_aprovada": null, "pontos_unit": 1}]'::jsonb, pg_temp.u(22),
             'Correção pela foto no teste da S-26.') $$,
  'a correção fica registrada, com os itens de antes');
select results_eq(
  $$ select titulo, texto from public.notifications
      where user_id = pg_temp.u(1) and tipo = 'cupom_pontos_corrigidos' and receipt_id = pg_temp.c('c1') $$,
  $$ values ('+30 pontos confirmados'::text, 'Cupom C-' || pg_temp.c('c1') || ' corrigido pela equipe: 60 pontos (eram 30).') $$,
  'o participante recebe o aviso, com o cupom');
select results_eq(
  $$ select acao, alerta, dados ->> 'direcao', (dados ->> 'pontos_depois')::integer, dados ? 'justificativa'
       from public.audit_log
      where entidade = 'receipts' and entidade_id = pg_temp.c('c1')::text and actor = pg_temp.u(22)
        and acao in ('cupom_corrigido_gestao', 'pontos_corrigidos')
      order by id $$,
  $$ values ('cupom_corrigido_gestao'::text, false, 'mais'::text, 60, false),
            ('pontos_corrigidos', true, 'mais', 60, false) $$,
  'a auditoria e o alerta à gestão, sem a justificativa');
select throws_ok($$ select pg_temp.corrigir('g', pg_temp.c('c1'), '[{"sku": "s26_250", "qtd": 31}]') $$,
  'P0001', 'receipt_already_corrected', 'uma correção por cupom');
select throws_ok(
  $$ insert into public.points_ledger (user_id, tipo, valor, receipt_id) values (pg_temp.u(1), 'complemento_cupom', 1, pg_temp.c('c1')) $$,
  '23505', null, 'um complemento por cupom (índice único)');
select throws_ok(
  $$ insert into public.points_ledger (user_id, tipo, valor, receipt_id) values (pg_temp.u(1), 'complemento_cupom', -1, pg_temp.c('c5')) $$,
  '23514', null, 'o complemento é sempre positivo');
select throws_ok(
  $$ update public.receipts set pontos_aprovados = 99 where id = pg_temp.c('c5') $$,
  '23514', null, 'sem a correção da gestão, o aprovado continua até o declarado');
select throws_ok($$ update private.receipt_correcoes set lancamento = 0 where receipt_id = pg_temp.c('c1') $$,
  '42501', null, 'o registro da correção é só inserção');

-- As leituras: a equipe vê a correção inteira; o participante, sem quem corrigiu nem a justificativa.
create temp table v1 on commit drop as
  select public.receipt_for_staff(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.c('c1')) as v;
select is((select (v #>> '{correcao_gestao,pontos_depois}')::integer from v1), 60, 'a equipe vê os pontos corrigidos');
select is((select v #>> '{correcao_gestao,itens,0,nome}' from v1), 'Produto S26 250', 'com o nome do produto');
select is((select v #>> '{correcao_gestao,justificativa}' from v1), 'Correção pela foto no teste da S-26.',
  'a equipe vê a justificativa');
select is((select v #>> '{correcao_gestao,por,nome}' from v1), 'Gil S26', 'e quem corrigiu');
select is((select (v ->> 'pode_corrigir')::boolean from v1), false, 'o corrigido não oferece o quadro de novo');
select is((select v -> 'correcao_previa' from v1), 'null'::jsonb, 'nem a prévia');
select ok((select exists (select 1 from jsonb_array_elements(v -> 'historico') h
                           where h ->> 'acao' = 'cupom_corrigido_gestao'
                             and (h #>> '{dados,pontos_depois}')::integer = 60) from v1),
  'o histórico do cupom mostra a correção');
select ok((select not exists (select 1 from jsonb_array_elements(v -> 'historico') h
                               where h ->> 'acao' = 'pontos_corrigidos') from v1),
  'o alerta fica só na Auditoria da gestão');
create temp table o1 on commit drop as
  select public.receipt_for_owner(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.c('c1')) as v;
select is((select (v #>> '{correcao_equipe,pontos_depois}')::integer from o1), 60, 'o participante vê a correção');
select is((select v #>> '{correcao_equipe,itens,0,embalagem}' from o1), '250 ml', 'com os itens corrigidos');
select ok((select not (v -> 'correcao_equipe' ? 'justificativa') and not (v -> 'correcao_equipe' ? 'por') from o1),
  'sem a justificativa nem quem corrigiu');
select is((select (v ->> 'pontos')::integer from o1), 60, 'os pontos do cupom na tela do participante');
select is((public.receipt_for_owner(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.c('c1a')) -> 'correcao_equipe'),
  'null'::jsonb, 'cupom sem correção: nulo');

-- ---------------------------------------------------------------------------------------------------------------------
-- Para menos: c2 zerado, com o brinde de 45 ainda disponível
-- ---------------------------------------------------------------------------------------------------------------------
create temp table antes on commit drop as
  select w.id, w.reservado, (select p.reservado from private.reward_parts p where p.id = w.peca_id) as peca
    from public.reward_products w where w.id = pg_temp.faixa(45);
create temp table r2 on commit drop as select pg_temp.corrigir('g', pg_temp.c('c2'), '[]') as r;
select is((select r ->> 'direcao' from r2), 'menos', 'a correção para menos');
select is((select (r ->> 'lancamento')::integer from r2), -30, 'estorna o que o cupom creditou');
select is((select (r ->> 'brindes_cancelados')::integer from r2), 1, 'cancela o brinde que deixou de ser devido');
select results_eq(
  $$ select status, pontos_aprovados, pontos_creditados from public.receipts where id = pg_temp.c('c2') $$,
  $$ values ('estornado'::text, 0, 0) $$,
  'zerado, o cupom fica estornado');
select results_eq(
  $$ select tipo, valor from public.points_ledger where receipt_id = pg_temp.c('c2') order by id $$,
  $$ values ('credito_cupom'::text, 30), ('estorno_cupom', -30) $$,
  'o estorno entra no livro-razão');
select results_eq(
  $$ select saldo, acumulado from public.balances where user_id = pg_temp.u(2) $$,
  $$ values (20, 20) $$,
  'o saldo e o acumulado descontam o estorno');
select results_eq(
  $$ select status, cancelado_na_correcao, cancelado_motivo from public.redemptions
      where user_id = pg_temp.u(2) and origem = 'faixa' $$,
  $$ values ('cancelado'::text, true, 'Correção dos pontos do cupom C-' || pg_temp.c('c2') || '.') $$,
  'o brinde de 45 cancelado na correção');
select is((select w.reservado from public.reward_products w where w.id = pg_temp.faixa(45)),
  (select a.reservado - 1 from antes a), 'o brinde volta ao estoque da faixa');
select is((select p.reservado from private.reward_parts p where p.nome = 'Peça S26'),
  (select a.peca - 1 from antes a), 'e a peça comum da faixa também');
select ok(exists (select 1 from public.audit_log a join public.redemptions d on d.id::text = a.entidade_id
                   where a.acao = 'resgate_cancelado' and a.alerta and d.user_id = pg_temp.u(2)
                     and a.dados ->> 'cupom' = 'C-' || pg_temp.c('c2')
                     and 'cupom' = any (private.audit_chaves('resgate_cancelado'))),
  'o alerta do brinde cancelado mostra o cupom da correção');
select ok(exists (select 1 from public.notifications n
                   where n.user_id = pg_temp.u(2) and n.tipo = 'resgate_cancelado'),
  'o participante recebe o aviso do brinde cancelado');
select ok(exists (select 1 from public.redemption_events e join public.redemptions d on d.id = e.redemption_id
                   where d.user_id = pg_temp.u(2) and e.status = 'cancelado' and e.por = pg_temp.u(22)),
  'o cancelamento fica no histórico do resgate');
select results_eq(
  $$ select titulo from public.notifications
      where user_id = pg_temp.u(2) and tipo = 'cupom_pontos_corrigidos' and receipt_id = pg_temp.c('c2') $$,
  $$ values ('-30 pontos'::text) $$,
  'o aviso da correção para menos');
select is((public.historico_cupons(pg_temp.uid('p2'), pg_temp.sid('p2'), null, null, 1, pg_temp.c('c2'))
           #>> '{itens,0,pontos}')::integer, 0, 'no histórico do participante, o estornado vale 0');
-- Voltando à faixa (outro cupom aprovado), o brinde volta; o cancelado pela equipe continua impedindo.
select is(private.conceder_faixas(pg_temp.u(2), 50, pg_temp.u(20)), 1,
  'o cancelado na correção não impede a nova concessão');
select is((select count(*)::integer from public.redemptions d
            where d.user_id = pg_temp.u(2) and d.origem = 'faixa' and d.status = 'disponivel'),
  1, 'o brinde de 45 de novo, disponível');
select is(private.conceder_faixas(pg_temp.u(4), 50, pg_temp.u(20)), 0,
  'o cancelado pela equipe continua impedindo (reconceder é decisão da equipe)');
select throws_ok($$ select pg_temp.corrigir('g', pg_temp.c('c2'), '[{"sku": "s26_2l", "qtd": 30}]') $$,
  'P0001', 'receipt_not_approved', 'o estornado não é corrigido de novo');

-- ---------------------------------------------------------------------------------------------------------------------
-- Para menos: c3 de 30 para 10, com o brinde de 45 já enviado
-- ---------------------------------------------------------------------------------------------------------------------
create temp table r3 on commit drop as select pg_temp.corrigir('g', pg_temp.c('c3'), '[{"sku": "s26_2l", "qtd": 10}]') as r;
select is((select (r ->> 'lancamento')::integer from r3), -20, 'estorna a diferença');
select is((select (r ->> 'brindes_mantidos')::integer from r3), 1, 'o brinde enviado fica');
select is((select (r ->> 'brindes_cancelados')::integer from r3), 0, 'e não é cancelado');
select is((select d.status from public.redemptions d where d.user_id = pg_temp.u(3) and d.origem = 'faixa'), 'enviado',
  'o brinde enviado continua enviado');
select ok(exists (select 1 from public.audit_log a
                   where a.acao = 'pontos_corrigidos' and a.entidade_id = pg_temp.c('c3')::text and a.alerta
                     and (a.dados ->> 'brindes_mantidos')::integer = 1),
  'a gestão é alertada do brinde mantido');
select results_eq(
  $$ select status, pontos_aprovados, pontos_creditados from public.receipts where id = pg_temp.c('c3') $$,
  $$ values ('aprovado'::text, 10, 10) $$,
  'o cupom continua aprovado, com os pontos corrigidos');

-- ---------------------------------------------------------------------------------------------------------------------
-- O teto e os pontos do envio
-- ---------------------------------------------------------------------------------------------------------------------
create temp table r6 on commit drop as select pg_temp.corrigir('g', pg_temp.c('c6'), '[{"sku": "s26_2l", "qtd": 20}]') as r;
select is((select (r ->> 'lancamento')::integer from r6), 0, 'para menos, o que o teto cortou não é estornado');
select results_eq(
  $$ select status, pontos_aprovados, pontos_creditados from public.receipts where id = pg_temp.c('c6') $$,
  $$ values ('aprovado'::text, 20, 10) $$,
  'o cupom com 20 aprovados e os 10 creditados');
select is((select count(*)::integer from public.points_ledger where receipt_id = pg_temp.c('c6') and tipo = 'estorno_cupom'),
  0, 'sem lançamento quando não há o que estornar');
create temp table r7 on commit drop as
  select pg_temp.corrigir('g', pg_temp.c('c7'), '[{"sku": "s26_hist", "qtd": 10}]') as r;
select is((select (r ->> 'pontos_depois')::integer from r7), 20, 'vale o ponto do produto no envio do cupom (D14)');
select is((select itens from private.receipt_correcoes where receipt_id = pg_temp.c('c7')),
  '[{"sku": "s26_hist", "qtd": 10, "pontos_unit": 2}]'::jsonb, 'e é o que fica registrado');

-- Para mais, cortado no teto: P11 tem 190; c11 de 30 para 60 lança só 10 (e o aviso diz por quê).
create temp table r11 on commit drop as
  select pg_temp.corrigir('g', pg_temp.c('c11'), '[{"sku": "s26_250", "qtd": 30}]') as r;
select is((select (r ->> 'lancamento')::integer from r11), 10, 'para mais, o lançamento é cortado no teto de 200');
select results_eq(
  $$ select pontos_aprovados, pontos_creditados from public.receipts where id = pg_temp.c('c11') $$,
  $$ values (60, 40) $$,
  'o cupom com 60 aprovados e 40 creditados');
select ok(exists (select 1 from public.notifications n
                   where n.user_id = pg_temp.u(11) and n.receipt_id = pg_temp.c('c11')
                     and n.texto like '%Creditados 10 (limite de 200 pontos por CPF).'),
  'o aviso explica o teto');
-- O aprovado antes da S-09 (creditados nulo): o estorno é o que o livro-razão creditou.
select is((pg_temp.corrigir('g', pg_temp.c('c12'), '[]') ->> 'lancamento')::integer, -10,
  'o aprovado antigo (creditados nulo) estorna o que creditou');
-- O produto desativado depois da compra continua corrigível no cupom que o tem; o teto por cupom vale na correção.
update public.settings set valor = '12' where chave = 'max_pontos_cupom';
create temp table r13 on commit drop as
  select pg_temp.corrigir('g', pg_temp.c('c13'), '[{"sku": "s26_inativo", "qtd": 5}]') as r;
update public.settings set valor = 'null' where chave = 'max_pontos_cupom';
select is((select (r ->> 'pontos_depois')::integer from r13), 12,
  'o produto do cupom, mesmo desativado, entra; o teto por cupom corta (5 × 3 = 15 → 12)');

-- O livro-razão de cada cupom corrigido soma o que o cupom diz que creditou.
select is_empty(
  $$ select r.id from public.receipts r
      where r.id in (select c.id from c)
        and coalesce(r.pontos_creditados, 0)
            <> (select coalesce(sum(l.valor), 0) from public.points_ledger l where l.receipt_id = r.id)
        and r.status in ('aprovado', 'estornado') $$,
  'o livro-razão de cada cupom soma os pontos creditados dele');

select * from finish();
rollback;
