-- equipe_ajustes e consulta_uf_dados: reconvite (convite pendente ou vencido, convite órfão e conta revogada com o
-- mesmo e-mail), recusa de e-mail que não é convite, origem `teste` e as 20 UFs da página oficial da NFC-e (P-074).
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('77000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('equipe-ajustes:' || p, 'sha256'), 'hex');
$$;
-- G gestão de teste, GA gestão de origem app; N convidado pendente; V convidado vencido; X revogado (já confirmado);
-- O convite órfão; C cadastro pendente de participante (não confirmado, sem convite); M e-mail comum de G.
insert into auth.users (id, email, email_confirmed_at, invited_at, created_at) values
  (pg_temp.u(1), 'aj-gestao@teste.local', now(), null, now()),
  (pg_temp.u(2), 'aj-gestao-app@baly.example', now(), null, now()),
  (pg_temp.u(10), 'aj-pendente@teste.local', null, now(), now()),
  (pg_temp.u(11), 'aj-vencido@teste.local', null, now() - interval '2 days', now() - interval '2 days'),
  (pg_temp.u(12), 'aj-revogado@teste.local', now() - interval '10 days', now() - interval '10 days', now() - interval '10 days'),
  (pg_temp.u(13), 'aj-orfao@teste.local', null, now(), now()),
  (pg_temp.u(14), 'aj-cadastro@teste.local', null, null, now()),
  (pg_temp.u(15), 'aj-convidado-app@baly.example', null, now(), now());
insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, ativado_em, revogado_em, convite_expira_em) values
  (pg_temp.u(1), 'gestao', 'Gestão Teste', pg_temp.h('cpf-g'), 'teste', now(), null, null),
  (pg_temp.u(2), 'gestao', 'Gestão App', pg_temp.h('cpf-ga'), 'app', now(), null, null),
  (pg_temp.u(10), 'auditor', 'Nina Pendente', pg_temp.h('cpf-n'), 'teste', null, null, now() + interval '20 hours'),
  (pg_temp.u(11), 'auditor', 'Vera Vencida', pg_temp.h('cpf-v'), 'teste', null, null, now() - interval '1 day'),
  (pg_temp.u(12), 'logistica', 'Xavier Revogado', pg_temp.h('cpf-x'), 'teste', now() - interval '9 days', now() - interval '1 day', null);
create temp table s (nome text primary key, sid uuid not null) on commit drop;
insert into s values ('g', tests.sessao(pg_temp.u(1), 'aal2', interval '0', true)), ('ga', tests.sessao(pg_temp.u(2), 'aal2', interval '0', true));
create function pg_temp.checar(p_email text, p_cpf text, p_sessao text default 'g') returns jsonb language sql as $$
  select public.staff_invite_check(case p_sessao when 'g' then pg_temp.u(1) else pg_temp.u(2) end,
                                   (select sid from s where nome = p_sessao), p_email, p_cpf);
$$;
create function pg_temp.convidar(p_user integer, p_cpf text, p_sessao text default 'g', p_papel text default 'auditor') returns jsonb language sql as $$
  select public.staff_invite(case p_sessao when 'g' then pg_temp.u(1) else pg_temp.u(2) end,
                             (select sid from s where nome = p_sessao), pg_temp.u(p_user), 'Pessoa Convidada', p_papel, p_cpf);
$$;

-- =====================================================================================================================
-- Reconvite: "reenviar = convidar de novo" (S-02)
-- =====================================================================================================================
select is(pg_temp.checar('aj-pendente@teste.local', pg_temp.h('cpf-n')), '{"ok": true, "reconvite": "convite", "usuario_id": null}'::jsonb,
  'convite pendente: pode convidar de novo (reenvio)');
select is(pg_temp.convidar(10, pg_temp.h('cpf-n')) ->> 'reconvite', 'convite', 'o reenvio grava o convite de novo');
select results_eq(
  $$ select convite_expira_em, ativado_em, revogado_em, nome from public.admin_roles where user_id = pg_temp.u(10) $$,
  $$ values (now() + interval '24 hours', null::timestamptz, null::timestamptz, 'Pessoa Convidada') $$, 'o prazo recomeça (24 h)');
select is(pg_temp.checar('aj-vencido@teste.local', pg_temp.h('cpf-v')) ->> 'reconvite', 'convite', 'convite vencido: pode convidar de novo');
select throws_ok($$ select pg_temp.convidar(11, pg_temp.h('cpf-v')) $$, '22023', 'invalid_input',
  'sem o Auth reenviar o convite (invited_at antigo), o banco não grava');
update auth.users set invited_at = now() where id = pg_temp.u(11);
select is(pg_temp.convidar(11, pg_temp.h('cpf-v')) ->> 'ok', 'true', 'depois do reenvio pelo Auth, o convite vencido volta a valer');
select is(pg_temp.checar('aj-revogado@teste.local', pg_temp.h('cpf-x')),
  jsonb_build_object('ok', true, 'reconvite', 'revogado', 'usuario_id', pg_temp.u(12)),
  'conta revogada da mesma pessoa: reativação (o serviço pula o convite do Auth)');
select is(pg_temp.checar('aj-revogado@teste.local', pg_temp.h('cpf-outro')) ->> 'motivo', 'email_indisponivel',
  'conta revogada com outro CPF: o e-mail não serve (uma conta por pessoa)');
select is(pg_temp.convidar(12, pg_temp.h('cpf-outro')) ->> 'motivo', 'email_indisponivel', 'nem na gravação');
select is(pg_temp.convidar(12, pg_temp.h('cpf-x'), 'g', 'auditor') ->> 'reconvite', 'revogado', 'a gestão reativa a conta revogada');
select results_eq(
  $$ select papel, revogado_em, ativado_em, convite_expira_em from public.admin_roles where user_id = pg_temp.u(12) $$,
  $$ values ('auditor', null::timestamptz, null::timestamptz, now() + interval '24 hours') $$,
  'reativada: sem revogação, o papel só vale depois do TOTP, dentro do novo prazo');
select is(private.papel(pg_temp.u(12), tests.sessao(pg_temp.u(12), 'aal2', interval '0', true), 'auditor'), false,
  'antes de confirmar o TOTP, a conta reativada não tem papel');
select is(public.staff_activate(pg_temp.u(12), tests.sessao(pg_temp.u(12), 'aal2', interval '0', true)) ->> 'novo', 'true',
  'com o TOTP confirmado, a conta reativada volta a valer');
select is(pg_temp.checar('aj-orfao@teste.local', pg_temp.h('cpf-o')) ->> 'reconvite', 'convite',
  'convite órfão (o Auth convidou, o banco não gravou): pode convidar de novo');
select is(pg_temp.convidar(13, pg_temp.h('cpf-o')) ->> 'ok', 'true', 'e o banco grava o convite novo');
select is(pg_temp.checar('aj-cadastro@teste.local', pg_temp.h('cpf-c')) ->> 'motivo', 'email_indisponivel',
  'usuário não confirmado que não é convite (cadastro de participante): email_indisponivel');
select is(pg_temp.checar('aj-gestao@teste.local', pg_temp.h('cpf-z')) ->> 'motivo', 'ja_na_equipe', 'conta ativa da equipe: ja_na_equipe');
select is(pg_temp.convidar(1, pg_temp.h('cpf-g')) ->> 'motivo', 'ja_na_equipe', 'nem na gravação');

-- Origem: e-mail @teste.local ou gestão de teste → teste; gestão da Baly convidando e-mail da Baly → app.
select is((select origem from public.admin_roles where user_id = pg_temp.u(13)), 'teste', 'convite @teste.local fica com origem teste');
select is(pg_temp.convidar(15, pg_temp.h('cpf-app'), 'ga') ->> 'ok', 'true', 'a gestão de origem app convida um e-mail da Baly');
select is((select origem from public.admin_roles where user_id = pg_temp.u(15)), 'app', 'convite da Baly por gestão da Baly: origem app');

-- =====================================================================================================================
-- Página oficial por UF (P-074, P-073)
-- =====================================================================================================================
select is((select count(*)::integer from private.consulta_uf), 20, 'as 20 UFs confirmadas no site oficial têm linha');
select is_empty($$ select uf from private.consulta_uf where uf in ('AC', 'CE', 'MA', 'PA', 'RJ', 'RN', 'SE') $$,
  'AC, CE e MA (só http) e PA, RJ, RN e SE (não vistas) ficam sem linha');
select results_eq(
  $$ select uf::text, url from private.consulta_uf where uf in ('RR', 'RS', 'SP') order by uf $$,
  $$ values ('RR', 'https://dfe-portal.svrs.rs.gov.br/NFCE/Consulta'), ('RS', 'https://www.sefaz.rs.gov.br/nfce/consulta'),
            ('SP', 'https://www.nfce.fazenda.sp.gov.br/consulta') $$,
  'RR e RS entram (login gov.br do auditor, P-073); SP com a página da SEFAZ-SP');

select * from finish();
rollback;
