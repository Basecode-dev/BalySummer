-- brindes_especificacao (pedido do responsável de 04/11): descrição e foto de cada faixa, editáveis só pelo
-- administrador (auditor com admin_roles.adm, aal2, sessão ≤ 8 h: private.eh_adm), mesmo com brinde concedido, com
-- alerta à gestão; foto em passos (emitir → reservar → registrar ou recusar; tirar) com o caminho decidido pelo banco e
-- buckets próprios (entrada privada, final pública, 1 MB, só JPEG, sem política em storage.objects); canal de
-- atendimento (`suporte_url`) só https:// ou mailto:, até 300 caracteres, só pelo administrador; leitura pública e do
-- participante com a descrição e a foto; e a tela `atendimento` no `admin eu` do administrador.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(74);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('30be0000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('brindes-especificacao:' || p, 'sha256'), 'hex');
$$;

-- P participante (com um brinde concedido na faixa WB). Equipe: A1 auditor sem a marca, ADM e ADM2 administradores (ADM
-- com uma sessão aal1, uma de 9 h e uma válida), G gestão, GA gestão com a marca (não vale), L logística.
insert into auth.users (id, email)
select pg_temp.u(n), 'brindes-espec-' || n || '@teste.local' from unnest(array[1, 20, 21, 22, 23, 24, 25]) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, origem)
values (pg_temp.u(1), 'Paula Brinde', pg_temp.h('cpf-1'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'teste');
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em, adm) values
  (pg_temp.u(20), 'auditor', 'Ana Sem Marca', 'teste', now(), false),
  (pg_temp.u(21), 'auditor', 'Ada Administradora', 'teste', now(), true),
  (pg_temp.u(22), 'gestao', 'Gil Gestão', 'teste', now(), false),
  (pg_temp.u(23), 'gestao', 'Gabi Gestão Marcada', 'teste', now(), true),
  (pg_temp.u(24), 'logistica', 'Lia Logística', 'teste', now(), false),
  (pg_temp.u(25), 'auditor', 'Ari Administrador', 'teste', now(), true);
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('p', pg_temp.u(1), tests.sessao(pg_temp.u(1), 'aal1', interval '0', false)),
  ('a1', pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '0', true)),
  ('adm', pg_temp.u(21), tests.sessao(pg_temp.u(21), 'aal2', interval '0', true)),
  ('adm_aal1', pg_temp.u(21), tests.sessao(pg_temp.u(21), 'aal1', interval '0', false)),
  ('adm_9h', pg_temp.u(21), tests.sessao(pg_temp.u(21), 'aal2', interval '9 hours', true)),
  ('g', pg_temp.u(22), tests.sessao(pg_temp.u(22), 'aal2', interval '0', true)),
  ('ga', pg_temp.u(23), tests.sessao(pg_temp.u(23), 'aal2', interval '0', true)),
  ('l', pg_temp.u(24), tests.sessao(pg_temp.u(24), 'aal2', interval '0', true)),
  ('adm2', pg_temp.u(25), tests.sessao(pg_temp.u(25), 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;

-- Faixas: WB (com brinde concedido) e WN (nova).
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo) values
  ('Faixa Espec WB', 98100, 'Kit WB', 10, 10, false), ('Faixa Espec WN', 98101, 'Kit WN', 10, 10, false);
create temp table faixas on commit drop as
  select substr(w.nome, 13) as cod, w.id from public.reward_products w where w.nome like 'Faixa Espec W_' and w.created_at = now();
create function pg_temp.w(p text) returns bigint language sql as $$ select f.id from faixas f where f.cod = p $$;
select private.conceder_brinde(pg_temp.u(1), pg_temp.w('WB'), 'Faixa Espec WB', 98100, null, null, pg_temp.u(21));

-- Chamadas pelo nome dos parâmetros, como o serviço faz.
create function pg_temp.descrever(p text, p_id bigint, p_descricao text, p_nome text default null) returns jsonb
language plpgsql as $$
begin
  return public.update_reward(p_user_id => pg_temp.uid(p), p_session_id => pg_temp.sid(p), p_id => p_id, p_nome => p_nome,
                              p_faixa_pontos => null, p_modelo => null, p_valor_mercado => null, p_ordem => null,
                              p_descricao => p_descricao);
end $$;
create function pg_temp.emitir(p text, p_id bigint) returns jsonb language sql as $$
  select public.issue_reward_upload(pg_temp.uid(p), pg_temp.sid(p), p_id);
$$;
create function pg_temp.reservar(p text, p_up uuid) returns jsonb language sql as $$
  select public.claim_reward_upload(pg_temp.uid(p), pg_temp.sid(p), p_up);
$$;
create function pg_temp.registrar(p text, p_up uuid, p_largura integer default 800) returns jsonb language sql as $$
  select public.set_reward_image(pg_temp.uid(p), pg_temp.sid(p), p_up, 1000, p_largura, 600, repeat('ab', 32));
$$;
create function pg_temp.recusar(p text, p_up uuid) returns jsonb language sql as $$
  select public.reject_reward_upload(pg_temp.uid(p), pg_temp.sid(p), p_up, 'photo_not_jpeg');
$$;
create function pg_temp.tirar(p text, p_id bigint) returns jsonb language sql as $$
  select public.remove_reward_image(pg_temp.uid(p), pg_temp.sid(p), p_id);
$$;
create function pg_temp.canal(p text, p_url text) returns jsonb language sql as $$
  select public.set_support_url(pg_temp.uid(p), pg_temp.sid(p), p_url);
$$;

-- =====================================================================================================================
-- Estrutura: as funções novas conferem o administrador e são só do servidor
-- =====================================================================================================================
select is_empty(
  $$ select p.proname from pg_proc p
      where p.pronamespace = 'public'::regnamespace
        and p.proname in ('issue_reward_upload', 'claim_reward_upload', 'set_reward_image', 'reject_reward_upload',
                          'remove_reward_image', 'update_reward', 'set_support_url')
        and not (p.prosrc ~ 'private\.eh_adm\(p_user_id, p_session_id\)' and p.prosecdef
                 and coalesce(p.proconfig, '{}') @> array['search_path=""']
                 and has_function_privilege('service_role', p.oid, 'EXECUTE')
                 and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                 and not has_function_privilege('anon', p.oid, 'EXECUTE')) $$,
  'as sete funções conferem private.eh_adm, são security definer com search_path vazio e só service_role executa');
select results_eq(
  $$ select oidvectortypes(p.proargtypes) from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.proname = 'update_reward' $$,
  $$ values ('uuid, uuid, bigint, text, integer, text, numeric, integer, text') $$,
  'update_reward: só a assinatura nova, com a descrição (a antiga saiu com DROP)');

-- =====================================================================================================================
-- Só o administrador
-- =====================================================================================================================
select throws_ok($$ select pg_temp.descrever('a1', pg_temp.w('WN'), 'Texto') $$, '42501', 'forbidden',
  'auditor sem a marca não edita a descrição');
select throws_ok($$ select pg_temp.descrever('g', pg_temp.w('WN'), 'Texto') $$, '42501', 'forbidden',
  'gestão não edita a descrição');
select throws_ok($$ select pg_temp.descrever('ga', pg_temp.w('WN'), 'Texto') $$, '42501', 'forbidden',
  'gestão com a marca não edita a descrição (adm é só auditor)');
select throws_ok($$ select pg_temp.descrever('adm_aal1', pg_temp.w('WN'), 'Texto') $$, '42501', 'forbidden',
  'administrador sem TOTP (aal1) não edita a descrição');
select throws_ok($$ select pg_temp.descrever('adm_9h', pg_temp.w('WN'), 'Texto') $$, '42501', 'forbidden',
  'administrador com sessão de 9 h não edita a descrição');
select throws_ok($$ select pg_temp.emitir('a1', pg_temp.w('WN')) $$, '42501', 'forbidden',
  'auditor sem a marca não pede URL de upload da foto');
select throws_ok($$ select pg_temp.emitir('l', pg_temp.w('WN')) $$, '42501', 'forbidden',
  'logística não pede URL de upload da foto');
select throws_ok($$ select pg_temp.emitir('p', pg_temp.w('WN')) $$, '42501', 'forbidden',
  'participante não pede URL de upload da foto');
select throws_ok($$ select pg_temp.tirar('g', pg_temp.w('WN')) $$, '42501', 'forbidden', 'gestão não tira a foto');
select throws_ok($$ select pg_temp.reservar('a1', gen_random_uuid()) $$, '42501', 'forbidden',
  'auditor sem a marca não reserva upload');
select throws_ok($$ select pg_temp.registrar('a1', gen_random_uuid()) $$, '42501', 'forbidden',
  'auditor sem a marca não registra foto');
select throws_ok($$ select pg_temp.recusar('a1', gen_random_uuid()) $$, '42501', 'forbidden',
  'auditor sem a marca não recusa upload');
select throws_ok($$ select pg_temp.canal('a1', 'https://wa.me/5548999999999') $$, '42501', 'forbidden',
  'auditor sem a marca não muda o canal de atendimento');
select throws_ok($$ select pg_temp.canal('g', 'https://wa.me/5548999999999') $$, '42501', 'forbidden',
  'gestão não muda o canal de atendimento');
select throws_ok($$ select pg_temp.canal('adm_aal1', 'https://wa.me/5548999999999') $$, '42501', 'forbidden',
  'administrador sem TOTP não muda o canal de atendimento');

-- =====================================================================================================================
-- Descrição
-- =====================================================================================================================
select is(pg_temp.descrever('adm', pg_temp.w('WB'), E'  01 FD Baly Limão 2 L (6 un.)\r\n+ 01 Energito  ') ->> 'ok', 'true',
  'o administrador edita a descrição da faixa que já tem brinde concedido');
select is((select descricao from public.reward_products where id = pg_temp.w('WB')),
  E'01 FD Baly Limão 2 L (6 un.)\n+ 01 Energito', 'a descrição fica sem espaços nas pontas e com a quebra de linha LF');
select results_eq(
  $$ select a.dados -> 'antes' -> 'descricao', a.dados -> 'depois' ->> 'descricao', a.alerta
       from public.audit_log a
      where a.acao = 'premio_editado' and a.entidade_id = pg_temp.w('WB')::text and a.actor = pg_temp.u(21) and a.at = now() $$,
  $$ values ('null'::jsonb, E'01 FD Baly Limão 2 L (6 un.)\n+ 01 Energito', true) $$,
  'a edição da descrição vai para a auditoria com antes e depois, como alerta à gestão');
select is(pg_temp.descrever('adm', pg_temp.w('WB'), 'Outra descrição', 'Nome Novo WB') ->> 'motivo', 'faixa_com_brindes',
  'com brinde concedido, o nome continua travado (a recusa vale para a chamada inteira)');
select is((select descricao from public.reward_products where id = pg_temp.w('WB')),
  E'01 FD Baly Limão 2 L (6 un.)\n+ 01 Energito', 'a recusa pelo nome não gravou a descrição');
select throws_ok($$ select pg_temp.descrever('adm', pg_temp.w('WN'), '<b>Kit</b>') $$, '22023', 'reward_description_invalid',
  'descrição com HTML é recusada');
select throws_ok($$ select pg_temp.descrever('adm', pg_temp.w('WN'), 'Kit > tudo') $$, '22023', 'reward_description_invalid',
  'descrição com > é recusada');
select throws_ok($$ select pg_temp.descrever('adm', pg_temp.w('WN'), repeat('a', 601)) $$, '22023', 'reward_description_invalid',
  'descrição com 601 caracteres é recusada');
select throws_ok($$ select pg_temp.descrever('adm', pg_temp.w('WN'), E'Kit\tBaly') $$, '22023', 'reward_description_invalid',
  'descrição com caractere de controle (tabulação) é recusada');
select is(pg_temp.descrever('adm', pg_temp.w('WN'), repeat('é', 600)) ->> 'ok', 'true',
  'descrição com 600 caracteres (não bytes) passa');
select is(pg_temp.descrever('adm', pg_temp.w('WN'), E' \n ') ->> 'ok', 'true', 'descrição vazia tira a descrição');
select is((select descricao from public.reward_products where id = pg_temp.w('WN')), null, 'a faixa ficou sem descrição');
select throws_ok($$ update public.reward_products set descricao = '<script>' where id = pg_temp.w('WN') $$, '23514', null,
  'CHECK da tabela: nem direto no banco a descrição aceita HTML');

-- =====================================================================================================================
-- Foto: emitir → reservar → registrar ou recusar; tirar
-- =====================================================================================================================
select set_config('t.up1', pg_temp.emitir('adm', pg_temp.w('WN')) ->> 'id', true);
select results_eq(
  $$ select u.path, u.status, u.emitido_por, u.expira_em > now() and u.expira_em <= now() + interval '60 minutes'
       from private.premio_uploads u where u.id = current_setting('t.up1')::uuid $$,
  $$ values (pg_temp.w('WN')::text || '/' || current_setting('t.up1') || '.jpg', 'emitido', pg_temp.u(21), true) $$,
  'emitir: o caminho é {prêmio}/{uuid}.jpg, decidido pelo banco, com validade curta');
select throws_ok($$ select pg_temp.emitir('adm', 999999999) $$, 'P0002', 'reward_not_found',
  'emitir para faixa que não existe: reward_not_found');
select throws_ok($$ select pg_temp.registrar('adm', current_setting('t.up1')::uuid) $$, 'P0001', 'upload_not_claimed',
  'registrar sem reservar: upload_not_claimed');
select throws_ok($$ select pg_temp.reservar('adm2', current_setting('t.up1')::uuid) $$, 'P0002', 'upload_not_found',
  'outro administrador não reserva o upload de quem emitiu (responde como inexistente)');
select is(pg_temp.reservar('adm', current_setting('t.up1')::uuid) - 'path',
  jsonb_build_object('ok', true, 'premio_id', pg_temp.w('WN')), 'reservar devolve o prêmio (e o caminho)');
select throws_ok($$ select pg_temp.reservar('adm', current_setting('t.up1')::uuid) $$, 'P0001', 'upload_already_processed',
  'reservar de novo: upload_already_processed');
select throws_ok($$ select pg_temp.registrar('adm', current_setting('t.up1')::uuid, 1601) $$, '22023', 'invalid_input',
  'registrar com lado maior que 1.600 px: invalid_input');
select is(pg_temp.registrar('adm', current_setting('t.up1')::uuid),
  jsonb_build_object('ok', true, 'id', pg_temp.w('WN'), 'anterior', null), 'registrar grava a foto (sem anterior)');
select results_eq(
  $$ select w.imagem_path, u.status, u.largura, u.altura,
            (select count(*)::integer from public.audit_log a
              where a.acao = 'premio_editado' and a.entidade_id = w.id::text and a.at = now() and a.alerta
                and a.dados -> 'depois' ->> 'imagem' = w.imagem_path)
       from public.reward_products w join private.premio_uploads u on u.reward_id = w.id
      where u.id = current_setting('t.up1')::uuid $$,
  $$ values (pg_temp.w('WN')::text || '/' || current_setting('t.up1') || '.jpg', 'processado', 800, 600, 1) $$,
  'a faixa fica com o caminho do upload; o upload, processado com as dimensões; e a troca vai para a auditoria');
select throws_ok($$ select pg_temp.registrar('adm', current_setting('t.up1')::uuid) $$, 'P0001', 'upload_already_processed',
  'registrar duas vezes: upload_already_processed');

select set_config('t.up2', pg_temp.emitir('adm', pg_temp.w('WN')) ->> 'id', true);
select pg_temp.reservar('adm', current_setting('t.up2')::uuid);
select is(pg_temp.registrar('adm', current_setting('t.up2')::uuid) ->> 'anterior',
  pg_temp.w('WN')::text || '/' || current_setting('t.up1') || '.jpg',
  'a foto nova devolve o caminho anterior (o servidor apaga o arquivo velho)');

select set_config('t.up3', pg_temp.emitir('adm', pg_temp.w('WN')) ->> 'id', true);
select pg_temp.reservar('adm', current_setting('t.up3')::uuid);
select is(pg_temp.recusar('adm', current_setting('t.up3')::uuid) ->> 'ok', 'true', 'recusar o upload reservado');
select results_eq(
  $$ select u.status, u.motivo from private.premio_uploads u where u.id = current_setting('t.up3')::uuid $$,
  $$ values ('recusado', 'photo_not_jpeg') $$, 'o upload recusado guarda o motivo da lista fechada');
select throws_ok($$ select public.reject_reward_upload(pg_temp.uid('adm'), pg_temp.sid('adm'), current_setting('t.up3')::uuid, 'qualquer') $$,
  '22023', 'invalid_input', 'motivo fora da lista: invalid_input');

select set_config('t.up4', pg_temp.emitir('adm', pg_temp.w('WN')) ->> 'id', true);
update private.premio_uploads set expira_em = now() - interval '1 second' where id = current_setting('t.up4')::uuid;
select throws_ok($$ select pg_temp.reservar('adm', current_setting('t.up4')::uuid) $$, 'P0001', 'upload_expired',
  'reservar depois da validade: upload_expired');

select is(pg_temp.tirar('adm', pg_temp.w('WN')) ->> 'anterior', pg_temp.w('WN')::text || '/' || current_setting('t.up2') || '.jpg',
  'tirar a foto devolve o caminho anterior');
select is((select imagem_path from public.reward_products where id = pg_temp.w('WN')), null, 'a faixa ficou sem foto');
select throws_ok($$ update public.reward_products set imagem_path = pg_temp.w('WB')::text || '/' || gen_random_uuid() || '.jpg'
                     where id = pg_temp.w('WN') $$, '23514', null,
  'CHECK da tabela: o caminho da foto é sempre o do próprio prêmio');

-- Limite: 30 URLs por hora por administrador (as 4 de cima contam); a recusa é devolvida, com o tempo de espera.
select is((select count(*)::integer from generate_series(1, 26) as n where (pg_temp.emitir('adm', pg_temp.w('WN')) ->> 'ok')::boolean),
  26, 'até 30 URLs por hora por administrador');
select is(pg_temp.emitir('adm', pg_temp.w('WN')) ->> 'motivo', 'rate_limited', 'a 31ª URL na hora é recusada (devolvida)');

select results_eq(
  $$ select id::text, public, file_size_limit, allowed_mime_types from storage.buckets
      where id in ('premios', 'premios-upload') order by id $$,
  $$ values ('premios', true, 1048576::bigint, array['image/jpeg']), ('premios-upload', false, 1048576::bigint, array['image/jpeg']) $$,
  'buckets da foto do brinde: entrada privada, final pública, 1 MB e só JPEG');
select is_empty(
  $$ select p.policyname from pg_policies p
      where p.schemaname = 'storage' and p.tablename = 'objects'
        and p.roles && array['anon', 'authenticated', 'public']::name[] $$,
  'nenhuma política em storage.objects para anon/authenticated: ninguém lista nem grava a foto do brinde');

-- =====================================================================================================================
-- Canal de atendimento
-- =====================================================================================================================
create temp table canal_antes on commit drop as select valor from public.settings where chave = 'suporte_url';
select is(pg_temp.canal('adm', ' https://wa.me/5548999999999?text=Ol%C3%A1 ') ->> 'suporte_url',
  'https://wa.me/5548999999999?text=Ol%C3%A1', 'o administrador define o canal https (sem espaços nas pontas)');
select results_eq(
  $$ select a.dados -> 'antes', a.dados ->> 'depois', a.alerta from public.audit_log a
      where a.acao = 'configuracao_alterada' and a.entidade_id = 'suporte_url' and a.actor = pg_temp.u(21) and a.at = now() $$,
  $$ select c.valor, 'https://wa.me/5548999999999?text=Ol%C3%A1', true from canal_antes c $$,
  'a troca do canal vai para a auditoria com antes e depois, como alerta à gestão');
select is(pg_temp.canal('adm', 'https://wa.me/5548999999999?text=Ol%C3%A1') ->> 'alterado', 'false',
  'o mesmo canal de novo não grava nem alerta');
select is(pg_temp.canal('adm', 'mailto:atendimento@baly.com.br?subject=Brindes') ->> 'ok', 'true', 'mailto: também vale');
select throws_ok($$ select pg_temp.canal('adm', 'javascript:alert(1)') $$, '22023', 'support_url_invalid', 'javascript: é recusado');
select throws_ok($$ select pg_temp.canal('adm', 'http://wa.me/5548999999999') $$, '22023', 'support_url_invalid',
  'http: é recusado');
select throws_ok($$ select pg_temp.canal('adm', 'https://wa.me@evil.example.com/x') $$, '22023', 'support_url_invalid',
  'https com usuário antes do host é recusado');
select throws_ok($$ select pg_temp.canal('adm', 'data:text/html,<script>alert(1)</script>') $$, '22023', 'support_url_invalid',
  'data: é recusado');
select throws_ok($$ select pg_temp.canal('adm', 'https://wa.me/' || repeat('5', 287)) $$, '22023', 'support_url_invalid',
  'canal com 301 caracteres é recusado');
select is(pg_temp.canal('adm', 'https://wa.me/' || repeat('5', 286)) ->> 'ok', 'true', 'canal com 300 caracteres passa');
select throws_ok($$ update public.settings set valor = '"javascript:alert(1)"' where chave = 'suporte_url' $$, '23514', null,
  'CHECK da tabela: nem direto no banco o canal aceita javascript:');
select is(pg_temp.canal('adm', 'mailto:atendimento@baly.com.br?subject=Brindes') ->> 'suporte_url',
  'mailto:atendimento@baly.com.br?subject=Brindes', 'o administrador troca para o mailto');
select is(public.regras_publicas() ->> 'suporte_url', 'mailto:atendimento@baly.com.br?subject=Brindes',
  'as regras públicas mostram o canal');
select ok((select 'mailto:atendimento@baly.com.br' ~ s.formato and 'https://wa.me/55' ~ s.formato
                  and 'javascript:alert(1)' !~ s.formato
             from public.settings s where s.chave = 'suporte_url'),
  'o formato descrito em settings aceita https e mailto e recusa javascript:');
select is(pg_temp.canal('adm', null) ->> 'suporte_url', null, 'nulo tira o canal');
select is((select valor from public.settings where chave = 'suporte_url'), 'null'::jsonb, 'o canal ficou nulo');

-- =====================================================================================================================
-- Leituras com a descrição e a foto; tela do administrador
-- =====================================================================================================================
-- A faixa WB (desativada, com o brinde de P) ganha foto pelo segundo administrador.
select set_config('t.up5', pg_temp.emitir('adm2', pg_temp.w('WB')) ->> 'id', true);
select pg_temp.reservar('adm2', current_setting('t.up5')::uuid);
select pg_temp.registrar('adm2', current_setting('t.up5')::uuid);
select set_config('t.wb_img', pg_temp.w('WB')::text || '/' || current_setting('t.up5') || '.jpg', true);
select set_config('t.wb_desc', (select descricao from public.reward_products where id = pg_temp.w('WB')), true);

select results_eq(
  $$ select f ->> 'descricao', f ->> 'imagem_path'
       from jsonb_array_elements(public.cartela(pg_temp.uid('p'), pg_temp.sid('p')) -> 'faixas') f
      where (f ->> 'id')::bigint = pg_temp.w('WB') $$,
  $$ values (current_setting('t.wb_desc'), current_setting('t.wb_img')) $$,
  'cartela: a faixa traz a descrição e o caminho da foto (o servidor monta a URL)');
select results_eq(
  $$ select f ->> 'descricao', f ->> 'imagem_path'
       from jsonb_array_elements(public.premios_logado(pg_temp.uid('p'), pg_temp.sid('p'))) f
      where (f ->> 'id')::bigint = pg_temp.w('WB') $$,
  $$ values (current_setting('t.wb_desc'), current_setting('t.wb_img')) $$,
  'premios listar logado: a faixa traz a descrição e o caminho da foto');
select is(
  (select i -> 'premio' ->> 'imagem_path'
     from jsonb_array_elements(public.historico_resgates(pg_temp.uid('p'), pg_temp.sid('p'), null, null, 50) -> 'itens') i
    where i -> 'premio' ->> 'nome' = 'Faixa Espec WB'),
  current_setting('t.wb_img'), 'historico resgates: o brinde traz o caminho da foto');
select results_eq(
  $$ select x ->> 'descricao', x ->> 'imagem_path'
       from jsonb_array_elements(public.stock_list(pg_temp.uid('l'), pg_temp.sid('l'))) x
      where (x ->> 'premio_id')::bigint = pg_temp.w('WB') $$,
  $$ values (current_setting('t.wb_desc'), current_setting('t.wb_img')) $$,
  'estoque listar (equipe): a faixa traz a descrição e o caminho da foto');

select set_config('t.wb', pg_temp.w('WB')::text, true);
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select is((select descricao || '|' || imagem_path from public.reward_products where id = current_setting('t.wb')::bigint),
  current_setting('t.wb_desc') || '|' || current_setting('t.wb_img'),
  'leitura pública (anon): a faixa mostra a descrição e a foto');
reset role;

select results_eq(
  $$ select x.nome, public.staff_me(s.uid, s.sid) -> 'telas' ? 'atendimento'
       from (values ('adm'), ('a1'), ('ga')) as x (nome) join s on s.nome = x.nome order by x.nome $$,
  $$ values ('a1', false), ('adm', true), ('ga', false) $$,
  'admin eu: só o administrador vê a tela atendimento');

select * from finish();
rollback;
