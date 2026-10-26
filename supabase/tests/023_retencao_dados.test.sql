-- retencao_dados (Dia 5, revisão do banco): o HMAC do IP sai em 7 dias também da foto e do cupom (P-064), os
-- registros de acesso saem depois de 6 meses (Marco Civil) e a limpeza dos contadores acompanha um dia de mídia.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('7d000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('retencao-dados:' || p, 'sha256'), 'hex');
$$;

insert into auth.users (id, email) values (pg_temp.u(1), 'ret-p1@teste.local');
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, origem) values
  (pg_temp.u(1), 'Paula Sintética', pg_temp.h('cpf'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'teste');

-- =====================================================================================================================
-- HMAC do IP: upload, foto e cupom (8 dias = sai; 6 dias = fica)
-- =====================================================================================================================
insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, status, pontos_declarados,
                             device_hash, ip_hash, created_at)
select pg_temp.u(1), repeat('9', 40) || lpad(x.n::text, 4, '0'), '12345678000190', 'SP', '2610', '001',
       lpad(x.n::text, 9, '0'), 'em_analise', 4, pg_temp.h('aparelho'), pg_temp.h('ip-' || x.n), now() - x.idade
  from (values (1, interval '8 days'), (2, interval '6 days')) as x (n, idade);
insert into private.receipt_photos (user_id, path, bytes, largura, altura, sha256, device_hash, ip_hash, created_at)
select pg_temp.u(1), 'retencao-dados/' || x.n || '.jpg', 1000, 100, 100, pg_temp.h('foto-' || x.n), pg_temp.h('aparelho'),
       pg_temp.h('ip-' || x.n), now() - x.idade
  from (values (1, interval '8 days'), (2, interval '6 days')) as x (n, idade);

select cmp_ok(private.reter_uploads(10000), '>=', 2, 'o job conta as linhas que limpou');

select results_eq(
  $$ select r.ip_hash is null, r.device_hash is null from public.receipts r
      where r.user_id = pg_temp.u(1) order by r.created_at $$,
  $$ values (true, false), (false, false) $$,
  'cupom: o HMAC do IP sai depois de 7 dias (o de 6 dias fica); o aparelho fica');
select results_eq(
  $$ select f.ip_hash is null, f.device_hash is null from private.receipt_photos f
      where f.user_id = pg_temp.u(1) order by f.created_at $$,
  $$ values (true, false), (false, false) $$,
  'foto: o HMAC do IP sai depois de 7 dias (o de 6 dias fica); o aparelho fica');
select is_empty(
  $$ select 'cupom ' || r.id from public.receipts r
      where r.user_id = pg_temp.u(1) and r.ip_hash is not null and r.created_at < now() - interval '7 days'
     union all
     select 'foto ' || f.id from private.receipt_photos f
      where f.user_id = pg_temp.u(1) and f.ip_hash is not null and f.created_at < now() - interval '7 days'
     union all
     select 'upload ' || u.id from private.uploads_emitidos u
      where u.user_id = pg_temp.u(1) and u.ip_hash is not null and coalesce(u.processado_em, u.emitido_em) < now() - interval '7 days' $$,
  'depois do job, nenhum HMAC de IP com mais de 7 dias nas três tabelas');
select is(private.reter_uploads(10000) >= 0, true, 'rodar de novo não falha (idempotente)');

-- =====================================================================================================================
-- Registros de acesso: 6 meses
-- =====================================================================================================================
insert into private.access_logs (user_id, ip_enc, ip_hash, hora, ocorrido_em, rota)
select pg_temp.u(1), 'v1:aXY=:aXA=:dGFn', pg_temp.h('acesso-' || x.n),
       date_bin(interval '1 hour', now() - x.idade, timestamptz '2000-01-01 00:00:00+00'), now() - x.idade, 'conta.entrar'
  from (values (1, interval '6 months 1 day'), (2, interval '6 months') , (3, interval '5 months 29 days')) as x (n, idade);

select cmp_ok(private.reter_acessos(100000), '>=', 1, 'o job de acessos conta as linhas que apagou');
select results_eq(
  $$ select a.ip_hash from private.access_logs a where a.user_id = pg_temp.u(1) order by a.ocorrido_em $$,
  $$ values (pg_temp.h('acesso-2')), (pg_temp.h('acesso-3')) $$,
  'acesso com mais de 6 meses sai; com 6 meses ou menos fica (Marco Civil: guarda mínima de 6 meses)');

-- =====================================================================================================================
-- Agendamentos e alcance
-- =====================================================================================================================
select results_eq(
  $$ select j.jobname::text, j.schedule::text, j.command::text from cron.job j
      where j.jobname in ('baly_limpar_contadores', 'baly_reter_acessos', 'baly_reter_uploads') order by j.jobname $$,
  $$ values ('baly_limpar_contadores', '*/5 * * * *', 'select public.limpar_contadores_srv(25000)'),
            ('baly_reter_acessos',     '25 * * * *',  'select private.reter_acessos(50000)'),
            ('baly_reter_uploads',     '40 6 * * *',  'select private.reter_uploads(10000)') $$,
  'contadores a cada 5 min (lotes de 25 mil), acessos de hora em hora (50 mil), HMAC dos uploads diário');
select is_empty(
  $$ select p.proname || ' ' || r.papel from pg_proc p
      cross join (values ('anon'), ('authenticated'), ('service_role')) as r (papel)
      where p.oid in ('private.reter_uploads(integer)'::regprocedure, 'private.reter_acessos(integer)'::regprocedure)
        and has_function_privilege(r.papel, p.oid, 'EXECUTE') $$,
  'os jobs de retenção não são executáveis pela API');
select ok(
  exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'receipts_ip_reter_idx')
  and exists (select 1 from pg_indexes where schemaname = 'private' and indexname = 'receipt_photos_ip_reter_idx'),
  'índices parciais da retenção (o job não varre a tabela inteira de cupons)');

select * from finish();
rollback;
