-- Invariantes do banco inteiro. Toda migração que cria tabela ou função exposta atualiza as matrizes daqui.
-- BRIEFING M2: nada acessível pela API sem GRANT explícito; RLS em toda tabela.
begin;
create extension if not exists pgtap with schema extensions;
select plan(44);

-- ---------------------------------------------------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------------------------------------------------
select is_empty(
  $$ select c.relnamespace::regnamespace::text || '.' || c.relname
       from pg_class c
      where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace)
        and c.relkind in ('r', 'p')
        and not c.relrowsecurity $$,
  'toda tabela de public e de private tem RLS ligada');

-- Duas políticas permissivas para o mesmo papel e a mesma ação são avaliadas em toda consulta: "dono OU equipe" fica
-- numa política só (Performance Advisor, lint 0006).
select is_empty(
  $$ select p.tablename::text, p.cmd, p.roles::text
       from pg_policies p
      where p.schemaname = 'public' and p.permissive = 'PERMISSIVE'
      group by p.tablename, p.cmd, p.roles
     having count(*) > 1 $$,
  'no máximo uma política permissiva por tabela, papel e ação');

-- ---------------------------------------------------------------------------------------------------------------------
-- Matriz de GRANTs: só o que está escrito aqui pode existir
-- ---------------------------------------------------------------------------------------------------------------------
-- Tabela inteira. Os catálogos usam a ordenação "C"; `collate "default"` iguala as colunas às da lista esperada.
select results_eq(
  $$ select g.table_name::text collate "default",
            g.grantee::text collate "default",
            string_agg(g.privilege_type::text, ',' order by g.privilege_type) collate "default"
       from information_schema.role_table_grants g
      where g.table_schema = 'public' and g.grantee in ('anon', 'authenticated', 'service_role')
      group by 1, 2
      order by 1, 2 $$,
  $$ values ('balances',               'authenticated', 'SELECT'),
            ('notifications',          'authenticated', 'SELECT'),
            ('receipt_items',          'authenticated', 'SELECT'),
            ('settings',               'service_role',  'SELECT') $$,
  'tabelas de public: GRANTs de tabela inteira exatamente como previsto (anon não lê nada; a equipe lê auditoria e '
  'configurações só por função, S-08)');

-- Só algumas colunas: nas tabelas com dado interno, o participante lê apenas o que está listado.
select results_eq(
  $$ select c.relname::text collate "default",
            acl.grantee::regrole::text collate "default",
            acl.privilege_type collate "default",
            string_agg(a.attname::text, ',' order by a.attnum) collate "default"
       from pg_attribute a
       join pg_class c on c.oid = a.attrelid
      cross join lateral aclexplode(a.attacl) as acl
      where c.relnamespace = 'public'::regnamespace and a.attacl is not null
      group by 1, 2, 3
      order by 1, 2, 3 $$,
  $$ values ('admin_roles',       'authenticated', 'SELECT', 'user_id,papel,criado_por,created_at,nome,convite_expira_em,ativado_em,revogado_em'),
            ('consents',          'authenticated', 'SELECT', 'id,user_id,tipo,versao,concedido,at'),
            ('lgpd_requests',     'authenticated', 'SELECT', 'id,user_id,tipo,status,executado_em,at,protocolo,disponivel_ate,baixado_em,resposta_motivo'),
            ('points_ledger',     'authenticated', 'SELECT', 'id,user_id,tipo,valor,receipt_id,redemption_id,created_at'),
            ('products',          'anon',          'SELECT', 'sku,nome,embalagem,pontos,acelerador,ativo,imagem_path,ordem'),
            ('products',          'authenticated', 'SELECT', 'sku,nome,embalagem,pontos,acelerador,ativo,imagem_path,ordem'),
            ('profiles',          'authenticated', 'SELECT', 'id,nome,cpf_enc,nascimento,telefone_enc,uf,created_at'),
            ('receipts',          'authenticated', 'SELECT', 'id,user_id,access_key,cnpj,uf,emitido_aamm,status,pontos_declarados,pontos_aprovados,corrigido,reviewed_at,rejection_reason_id,created_at'),
            ('redemption_events', 'authenticated', 'SELECT', 'id,redemption_id,user_id,status,at'),
            ('redemptions',       'authenticated', 'SELECT', 'id,protocolo,user_id,reward_product_id,pontos,status,entrega,rastreio,created_at,updated_at'),
            ('rejection_reasons', 'authenticated', 'SELECT', 'id,texto,permite_reenvio,ativo,ordem'),
            -- S-09 (brindes_por_faixa): o estoque (estado e disponível) é só interno; a faixa continua pública, com a
            -- descrição e a foto (brindes_especificacao).
            ('reward_products',   'anon',          'SELECT', 'id,nome,faixa_pontos,modelo,imagem_path,ativo,ordem,descricao'),
            ('reward_products',   'authenticated', 'SELECT', 'id,nome,faixa_pontos,modelo,imagem_path,ativo,ordem,descricao') $$,
  'tabelas de public: GRANTs por coluna exatamente como previsto');

select is_empty(
  $$ select c.relname::text
       from pg_class c
      cross join (values ('anon'), ('authenticated'), ('service_role')) as r (papel)
      where c.relnamespace = 'private'::regnamespace and c.relkind in ('r', 'p')
        and has_any_column_privilege(r.papel, c.oid, 'SELECT, INSERT, UPDATE, REFERENCES') $$,
  'tabelas de private: nenhum papel da API tem privilégio');

-- As matrizes acima listam os GRANTs diretos aos papéis da API; um GRANT a PUBLIC valeria para todos sem aparecer
-- nelas. Nada de public, private ou tests é concedido a PUBLIC (tabela, coluna ou sequência).
select is_empty(
  $$ select c.relnamespace::regnamespace::text || '.' || c.relname || ' ' || acl.privilege_type
       from pg_class c cross join lateral aclexplode(c.relacl) as acl
      where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace, 'tests'::regnamespace)
        and acl.grantee = 0
     union all
     select c.relnamespace::regnamespace::text || '.' || c.relname || '.' || a.attname || ' ' || acl.privilege_type
       from pg_attribute a join pg_class c on c.oid = a.attrelid cross join lateral aclexplode(a.attacl) as acl
      where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace, 'tests'::regnamespace)
        and acl.grantee = 0 $$,
  'nada de public, private ou tests concedido a PUBLIC');

-- Privilégio efetivo (direto, por PUBLIC ou por papel herdado): nenhum papel da API escreve em tabela de public.
select is_empty(
  $$ select c.relname::text || ' ' || r.papel
       from pg_class c
      cross join (values ('anon'), ('authenticated'), ('service_role')) as r (papel)
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
        and (has_table_privilege(r.papel, c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
             or has_any_column_privilege(r.papel, c.oid, 'INSERT, UPDATE, REFERENCES')) $$,
  'tabelas de public: nenhum papel da API tem privilégio de escrita, nem por PUBLIC ou herança');

select is_empty(
  $$ select c.relnamespace::regnamespace::text || '.' || c.relname || ' ' || r.papel
       from pg_class c
      cross join (values ('anon'), ('authenticated'), ('service_role')) as r (papel)
      where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace, 'tests'::regnamespace)
        and c.relkind = 'S'
        and has_sequence_privilege(r.papel, c.oid, 'USAGE, SELECT, UPDATE') $$,
  'sequências: nenhum papel da API usa, lê ou avança');

-- View sem security_invoker roda com os direitos do dono e ignora a RLS de quem consulta. Hoje não há nenhuma.
select is_empty(
  $$ select c.relnamespace::regnamespace::text || '.' || c.relname
       from pg_class c
      where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace, 'tests'::regnamespace)
        and c.relkind in ('v', 'm')
        and not coalesce(c.reloptions, '{}') @> array['security_invoker=true'] $$,
  'toda view de public, private e tests tem security_invoker (respeita a RLS de quem consulta)');

-- ---------------------------------------------------------------------------------------------------------------------
-- Matriz de funções que a API pode chamar
-- ---------------------------------------------------------------------------------------------------------------------
select results_eq(
  $$ select p.proname::text collate "default", r.papel
       from pg_proc p
      cross join (values ('anon'), ('authenticated'), ('service_role')) as r (papel)
      where p.pronamespace = 'public'::regnamespace and has_function_privilege(r.papel, p.oid, 'EXECUTE')
      order by p.proname::text collate "C", r.papel collate "C" $$,
  $$ values ('accept_terms',                 'service_role'),
            ('account_summary',              'service_role'),
            ('adjust_model_stock',           'service_role'),
            ('adjust_part_stock',            'service_role'),
            ('adjust_stock',                 'service_role'),
            ('admin_dashboard',              'service_role'),
            ('admin_resumo',                 'service_role'),
            ('advance_redemption',           'service_role'),
            -- S-22 (envio_por_pessoa): só service_role
            ('advance_redemptions',          'service_role'),
            ('audit_alert_seen',             'service_role'),
            ('audit_list',                   'service_role'),
            ('aviso_senha_alterada',         'service_role'),
            ('cancel_redemption',            'service_role'),
            ('cartela',                      'service_role'),
            ('catalog_staff_list',           'service_role'),
            ('check_receipt_key',            'service_role'),
            ('claim_next_receipt',           'service_role'),
            ('claim_receipt',                'service_role'),
            ('claim_reward_upload',          'service_role'),
            ('claim_upload',                 'service_role'),
            ('close_redemption_undelivered', 'service_role'),
            ('consent_set',                  'service_role'),
            -- S-26 (corrigir_cupom_aprovado): só service_role
            ('correct_approved_receipt',     'service_role'),
            ('correct_receipt',              'service_role'),
            ('cpf_impedido_srv',             'service_role'),
            ('create_profile',               'service_role'),
            ('create_reward',                'service_role'),
            ('create_reward_model',          'service_role'),
            ('delete_reward',                'service_role'),
            ('edit_product',                 'service_role'),
            ('email_saida_marcar',           'service_role'),
            ('email_saida_reservar',         'service_role'),
            ('email_saida_resumo',           'service_role'),
            ('flag_participant',             'service_role'),
            ('historico_cupons',             'service_role'),
            ('historico_resgates',           'service_role'),
            ('impedido_add',                 'service_role'),
            ('impedido_remove',              'service_role'),
            ('impedidos_list',               'service_role'),
            ('issue_reward_upload',          'service_role'),
            ('issue_upload',                 'service_role'),
            ('lgpd_anonymize',               'service_role'),
            ('lgpd_liberar',                 'service_role'),
            ('lgpd_login_encerrado',         'service_role'),
            ('lgpd_meus_dados',              'service_role'),
            ('lgpd_request_create',          'service_role'),
            ('lgpd_request_detail',          'service_role'),
            ('lgpd_requests_list',           'service_role'),
            ('lgpd_responder',               'service_role'),
            ('limpar_contadores_srv',        'service_role'),
            ('log_access_srv',               'service_role'),
            ('login_alerta_srv',             'service_role'),
            ('login_check_srv',              'service_role'),
            ('login_fail_srv',               'service_role'),
            ('logistics_sheet',              'service_role'),
            ('mark_notifications_read',      'service_role'),
            ('moderation_queue_stats',       'service_role'),
            ('notifications_list',           'service_role'),
            ('papel_srv',                    'service_role'),
            -- S-24 (planilha_de_participantes): só service_role
            ('participant_for_staff',        'service_role'),
            ('participant_sheet_for_review', 'service_role'),
            -- S-27 (busca_celular_sem_teto): só service_role
            ('participants_by_phone',        'service_role'),
            -- S-24 (planilha_de_participantes): só service_role
            ('participants_list',            'service_role'),
            -- S-27 (busca_celular_sem_teto): só service_role
            ('phone_hash_fill',              'service_role'),
            ('phone_hash_pending',           'service_role'),
            ('premios_logado',               'service_role'),
            ('product_points_history_list',  'service_role'),
            ('profile_address',              'service_role'),
            -- S-27 (busca_celular_sem_teto): só service_role
            ('profile_phone_hash_set',       'service_role'),
            ('profile_read',                 'service_role'),
            ('rate_hit_srv',                 'service_role'),
            -- S-24 (planilha_de_participantes): só service_role
            ('reapprove_receipt',            'service_role'),
            -- S-23 (cupom_do_participante): só service_role
            ('receipt_for_owner',            'service_role'),
            ('receipt_for_review',           'service_role'),
            -- S-24 (planilha_de_participantes): só service_role
            ('receipt_for_staff',            'service_role'),
            ('receipt_photo_path',           'service_role'),
            -- S-24 (planilha_de_participantes): só service_role
            ('receipt_photo_path_for_staff', 'service_role'),
            ('receipt_photo_view',           'service_role'),
            -- S-24 (planilha_de_participantes): só service_role
            ('receipt_photo_view_for_staff', 'service_role'),
            ('redeem',                       'service_role'),
            ('redemption_detail_logistics',  'service_role'),
            ('redemption_review_detail',     'service_role'),
            -- S-21 (conferencia_por_pessoa): só service_role
            ('redemption_review_person',     'service_role'),
            ('redemptions_for_logistics',    'service_role'),
            ('redemptions_for_logistics_by_shipment', 'service_role'),
            ('redemptions_for_review',       'service_role'),
            ('redemptions_for_review_by_person', 'service_role'),
            ('register_receipt_photo',       'service_role'),
            ('regras_publicas',              'anon'),
            ('regras_publicas',              'authenticated'),
            -- S-24 (planilha_de_participantes): só service_role
            ('reject_receipt',               'service_role'),
            ('reject_reward_upload',         'service_role'),
            ('reject_upload',                'service_role'),
            ('rejection_reasons_staff',      'service_role'),
            ('release_receipt',              'service_role'),
            ('release_redemption',           'service_role'),
            ('release_redemptions',          'service_role'),
            ('remove_reward_image',          'service_role'),
            ('remove_reward_model',          'service_role'),
            ('resend_redemption',            'service_role'),
            ('restock',                      'service_role'),
            ('restock_model',                'service_role'),
            ('restock_part',                 'service_role'),
            ('resubmit_receipt',             'service_role'),
            ('return_receipt',               'service_role'),
            ('return_redemption',            'service_role'),
            ('return_redemptions',           'service_role'),
            ('return_rejected_receipt',      'service_role'),
            ('review_receipt',               'service_role'),
            ('set_product_active',           'service_role'),
            ('set_product_name',             'service_role'),
            ('set_product_points',           'service_role'),
            ('set_profile_address',          'service_role'),
            ('set_profile_data',             'service_role'),
            ('set_reward_active',            'service_role'),
            ('set_reward_image',             'service_role'),
            ('set_setting',                  'service_role'),
            ('set_staff_role',               'service_role'),
            ('set_support_url',              'service_role'),
            ('settings_list_staff',          'service_role'),
            -- S-22 (envio_por_pessoa): só service_role
            ('shipment_for_logistics',       'service_role'),
            ('signup_pending_expired',       'service_role'),
            ('signup_pending_get',           'service_role'),
            ('signup_pending_save',          'service_role'),
            ('signup_pending_status',        'service_role'),
            ('staff_activate',               'service_role'),
            ('staff_invite',                 'service_role'),
            ('staff_invite_check',           'service_role'),
            ('staff_invite_resend',          'service_role'),
            ('staff_list',                   'service_role'),
            ('staff_me',                     'service_role'),
            ('staff_totp_check',             'service_role'),
            ('stock_list',                   'service_role'),
            ('stock_models',                 'service_role'),
            -- S-28 (estoque_por_item): só service_role
            ('stock_pace',                   'service_role'),
            ('stock_parts',                  'service_role'),
            ('storage_cleanup_candidates',   'service_role'),
            ('storage_cleanup_done',         'service_role'),
            ('submit_receipt',               'service_role'),
            ('update_redemption_tracking',   'service_role'),
            ('update_reward',                'service_role') $$,
  'funções de public: só as previstas são executáveis pela API');

-- `papel` é chamada pelas políticas de RLS em nome de quem consulta; `descartar_email` é o Send Email Hook do dev, que
-- o Auth executa como `supabase_auth_admin`. O `has_role` saiu na catalogo_v2 (P-033).
select results_eq(
  $$ select p.proname::text collate "default", r.papel
       from pg_proc p
      cross join (values ('anon'), ('authenticated'), ('service_role'), ('supabase_auth_admin')) as r (papel)
      where p.pronamespace = 'private'::regnamespace and has_function_privilege(r.papel, p.oid, 'EXECUTE')
      order by 1, 2 $$,
  $$ values ('descartar_email', 'supabase_auth_admin'),
            ('papel',           'authenticated') $$,
  'funções de private: só papel (RLS) e o hook de e-mail são executáveis de fora');

select is_empty(
  $$ select p.pronamespace::regnamespace::text || '.' || p.proname
       from pg_proc p
      cross join (values ('anon'), ('authenticated'), ('service_role')) as r (papel)
      where p.pronamespace = 'tests'::regnamespace and has_function_privilege(r.papel, p.oid, 'EXECUTE') $$,
  'funções de tests: nenhum papel da API executa');

select is_empty(
  $$ select p.proname::text
       from pg_proc p
      where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace, 'tests'::regnamespace)
        and p.prosecdef
        and not coalesce(p.proconfig, '{}') @> array['search_path=""'] $$,
  'toda função security definer fixa search_path vazio');

-- Função da API que trava linha define lock_timeout (BD-05): a espera longa vira 55P03 (`tente_novamente`) em vez de
-- segurar a conexão. As auxiliares de private herdam o valor de quem as chama; os jobs usam `skip locked`.
select is_empty(
  $$ select p.proname::text
       from pg_proc p
      where p.pronamespace = 'public'::regnamespace
        and p.prosrc ~* 'for\s+(update|share|no\s+key\s+update|key\s+share)\M'
        and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) as c where c like 'lock\_timeout=%') $$,
  'toda função de public que trava linha (for update/share) define lock_timeout');

-- Uma security definer roda com os direitos do dono: todas pertencem ao postgres, o dono das migrações (nunca a um
-- papel da API nem ao supabase_admin, criadas por fora das migrações).
select is_empty(
  $$ select p.pronamespace::regnamespace::text || '.' || p.proname || ' (' || pg_get_userbyid(p.proowner) || ')'
       from pg_proc p
      where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace, 'tests'::regnamespace)
        and p.proowner <> 'postgres'::regrole $$,
  'toda função de public, private e tests pertence ao postgres');

select results_eq(
  $$ select p.prosecdef, p.provolatile::text collate "default"
       from pg_proc p where p.oid = 'private.descartar_email(jsonb)'::regprocedure $$,
  $$ values (false, 'i') $$,
  'o hook de e-mail não é security definer e não grava nada (imutável)');

-- ---------------------------------------------------------------------------------------------------------------------
-- D34: toda escrita pelo servidor (service_role), com a sessão conferida no banco
-- ---------------------------------------------------------------------------------------------------------------------
-- Funções da Fase 1 ainda não convertidas. Cada domínio, ao convertê-las, apaga a assinatura antiga (DROP) e a tira
-- daqui no mesmo PR. A LISTA SÓ PODE ENCOLHER: `fase1` é a lista congelada do Dia 1 e nunca recebe nome novo.
create temp table fase1 (assinatura text primary key) on commit drop;
insert into fase1 values
  ('public.advance_redemption(bigint, text)'),
  ('public.cancel_redemption(bigint, text)'),
  ('public.check_receipt_key(text)'),
  ('public.claim_next_receipt()'),
  ('public.claim_receipt(bigint)'),
  ('public.log_access(text, text, text, text)'),
  ('public.mark_notifications_read()'),
  ('public.redeem(bigint, uuid, text, text, text)'),
  ('public.register_receipt_photo(uuid, text, integer, integer, integer, text, bigint, text, text, text)'),
  ('public.release_receipt(bigint)'),
  ('public.restock(bigint, integer)'),
  ('public.review_receipt(bigint, text, integer)'),
  ('public.set_product_points(text, integer)'),
  ('public.set_setting(text, jsonb)'),
  ('public.submit_receipt(text, jsonb, bigint[], text, integer)'),
  ('private.audit(text, text, text, jsonb)'),
  ('private.has_role(text)');

-- Zerada na catalogo_v2 (P-032, P-033): todo domínio foi convertido. A tabela fica para a regra valer se algo voltar.
create temp table pendentes_de_conversao (assinatura text primary key, quem_converte text not null) on commit drop;

-- Assinatura legível de cada função de public, private e tests.
create temp view assinaturas as
  select p.oid,
         (p.pronamespace::regnamespace::text || '.' || p.proname || '(' || oidvectortypes(p.proargtypes) || ')')
           collate "default" as assinatura
    from pg_proc p
   where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace, 'tests'::regnamespace);

select is_empty(
  $$ select assinatura from pendentes_de_conversao except select assinatura from fase1 $$,
  'pendentes de conversão: só funções da Fase 1 (a lista só encolhe)');
select is_empty(
  $$ select assinatura from fase1 intersect select assinatura from assinaturas $$,
  'nenhuma assinatura da Fase 1 sobrou: a lista de pendentes de conversão zerou (P-032, P-033)');

-- Leituras públicas declaradas (S-05: regras_publicas, lint 0028/0029 aceito): executáveis por anon e authenticated,
-- estáveis e com lista fechada de chaves. Nenhuma outra função entra para a API.
create temp table leituras_publicas (assinatura text primary key) on commit drop;
insert into leituras_publicas values ('public.regras_publicas()');
select is_empty(
  $$ select l.assinatura from leituras_publicas l
      where not exists (select 1 from assinaturas a join pg_proc p on p.oid = a.oid
                         where a.assinatura = l.assinatura and p.provolatile in ('s', 'i') and p.prosecdef) $$,
  'toda leitura pública declarada existe, é estável e security definer (não grava nada)');

-- Nenhuma escrita nova entra para authenticated.
select is_empty(
  $$ select a.assinatura from assinaturas a
      where a.assinatura like 'public.%' and has_function_privilege('authenticated', a.oid, 'EXECUTE')
     except
     select assinatura from pendentes_de_conversao
     except
     select assinatura from leituras_publicas $$,
  'nenhuma função de escrita é executável por authenticated, fora as pendentes de conversão e as leituras públicas');

select is_empty(
  $$ select assinatura from pendentes_de_conversao except select assinatura from assinaturas $$,
  'toda pendente de conversão ainda existe (a convertida sai da lista no mesmo PR)');

select is_empty(
  $$ select a.assinatura from assinaturas a
      where has_function_privilege('anon', a.oid, 'EXECUTE')
     except
     select assinatura from leituras_publicas $$,
  'nenhuma função de public, private ou tests é executável por anon, fora as leituras públicas declaradas');
select is_empty(
  $$ select l.assinatura from leituras_publicas l join assinaturas a on a.assinatura = l.assinatura
      where not (has_function_privilege('anon', a.oid, 'EXECUTE') and has_function_privilege('authenticated', a.oid, 'EXECUTE')) $$,
  'leitura pública vale igual para anon e authenticated (a página pública não depende de login)');

-- Com a chave secreta, auth.uid() e auth.jwt() são nulos: só as pendentes ainda os usam. A leitura direta das claims
-- (`request.jwt.claims`), a forma com aspas (`"auth"."uid"()`), auth.role() e auth.email() são o mesmo atalho.
select is_empty(
  $$ select a.assinatura from assinaturas a join pg_proc p on p.oid = a.oid
      where p.prosrc ~* 'auth"?\s*\.\s*"?(uid|jwt|role|email)"?\s*\(' or p.prosrc ~* 'request\.jwt'
     except
     select assinatura from pendentes_de_conversao $$,
  'nenhuma função usa auth.uid(), auth.jwt(), auth.role(), auth.email() nem request.jwt.claims, fora as pendentes de conversão');

-- Toda função de service_role recebe a sessão: (p_user_id ou p_actor, p_session_id). As exceções declaradas da D34
-- (escritas sem sessão, S-01) ficam listadas aqui, cada uma com as conferências próprias na spec.
create temp table sem_sessao_declaradas (assinatura text primary key) on commit drop;
insert into sem_sessao_declaradas values
  -- Cadastro: a sessão ainda não existe (S-01).
  ('public.cpf_impedido_srv(text)'),
  ('public.signup_pending_save(uuid, text, text, text, date, boolean, text, text)'),
  ('public.signup_pending_status(text, boolean)'),
  -- Contadores, bloqueio de login e aviso de força bruta distribuída (antes de haver sessão).
  ('public.rate_hit_srv(text, integer, interval)'),
  ('public.login_check_srv(text)'),
  ('public.login_fail_srv(text)'),
  ('public.login_alerta_srv(text)'),
  -- Jobs de limpeza.
  ('public.signup_pending_expired(integer)'),
  ('public.limpar_contadores_srv(integer)'),
  -- Limpeza do Storage (P-061): o job do serviço lista os arquivos e marca o que apagou.
  ('public.storage_cleanup_candidates(integer)'),
  ('public.storage_cleanup_done(jsonb)'),
  -- Fila de saída de e-mails (resgate_confirmado): o job do servidor reserva, marca e resume, sem dado pessoal.
  ('public.email_saida_reservar(integer)'),
  ('public.email_saida_marcar(uuid, jsonb)'),
  ('public.email_saida_resumo()');
select is_empty(
  $$ select a.assinatura from assinaturas a join pg_proc p on p.oid = a.oid
      where a.assinatura like 'public.%'
        and has_function_privilege('service_role', a.oid, 'EXECUTE')
        and coalesce(p.proargnames[1:2], '{}') not in ('{p_user_id,p_session_id}', '{p_actor,p_session_id}')
     except select assinatura from sem_sessao_declaradas
     except select assinatura from pendentes_de_conversao $$,
  'toda função de service_role recebe (p_user_id ou p_actor, p_session_id), fora as exceções declaradas');
select is_empty(
  $$ select assinatura from sem_sessao_declaradas except select assinatura from assinaturas $$,
  'toda exceção declarada da D34 ainda existe (a removida sai da lista)');

-- Receber a sessão não basta: a função tem de passá-la a um conferidor (revisão do banco, Dia 5). O 020 prova o mesmo
-- pelo comportamento; este pega a função nova que recebe (p_user_id, p_session_id) e os ignora.
create temp table conferidores (nome text primary key) on commit drop;
-- private.eh_adm (S-09): o administrador dos CPFs impedidos (papel auditor válido + admin_roles.adm).
insert into conferidores values ('private.sessao_valida'), ('private.papel'), ('private.cupom_preparar'), ('private.eh_adm');
select is_empty(
  $$ select a.assinatura from assinaturas a join pg_proc p on p.oid = a.oid
      where a.assinatura like 'public.%'
        and has_function_privilege('service_role', a.oid, 'EXECUTE')
        and coalesce(p.proargnames[1:2], '{}') in ('{p_user_id,p_session_id}', '{p_actor,p_session_id}')
        and not exists (select 1 from conferidores c
                         where p.prosrc ~ (replace(c.nome, '.', '\.') || '\(\s*' || p.proargnames[1] || '\s*,\s*p_session_id\M')) $$,
  'toda função que recebe a sessão a passa a private.sessao_valida, private.papel, private.cupom_preparar ou private.eh_adm');
select is_empty(
  $$ select c.nome from conferidores c
      where not exists (select 1 from pg_proc p
                         where p.pronamespace::regnamespace::text || '.' || p.proname = c.nome
                           and (c.nome = 'private.sessao_valida'
                                or p.prosrc ~ 'private\.sessao_valida\(\s*p_(uid|user_id)\s*,\s*p_(sid|session_id)\M')) $$,
  'todo conferidor existe e chama private.sessao_valida com os próprios argumentos');

-- Gatilhos de imutabilidade ligados (uma tabela só de inserção com o gatilho desligado aceitaria UPDATE e DELETE).
select results_eq(
  $$ select t.tgrelid::regclass::text collate "default", count(*)::integer
       from pg_trigger t
       join pg_proc p on p.oid = t.tgfoid
      where not t.tgisinternal
        and p.pronamespace = 'private'::regnamespace
        and p.proname in ('forbid_change', 'forbid_change_except_cascade')
        and t.tgenabled in ('O', 'A')
      group by 1 order by 1 $$,
  $$ values ('audit_log', 2), ('consents', 2), ('points_ledger', 2), ('private.account_flags', 2), ('private.alert_acks', 2),
            ('private.idempotencia', 2), ('private.photo_views', 2),
            -- S-26 (corrigir_cupom_aprovado): a correção do cupom aprovado pela gestão.
            ('private.receipt_correcoes', 2),
            ('private.receipt_opens', 2),
            -- S-24 (planilha_de_participantes): a reavaliação da gestão.
            ('private.receipt_reavaliacoes', 2), ('product_points_history', 2),
            ('redemption_events', 2) $$,
  'gatilhos de imutabilidade ligados em todas as tabelas só de inserção');

-- Os dois gatilhos de cada tabela só de inserção cobrem coisas diferentes: um, por linha e antes, UPDATE e DELETE; o
-- outro, por comando e antes, TRUNCATE (que não dispara gatilho de linha). Bits de tgtype: 1 linha, 2 antes,
-- 8 DELETE, 16 UPDATE, 32 TRUNCATE.
select is_empty(
  $$ select t.tgrelid::regclass::text
       from pg_trigger t join pg_proc p on p.oid = t.tgfoid
      where not t.tgisinternal and p.pronamespace = 'private'::regnamespace
        and p.proname in ('forbid_change', 'forbid_change_except_cascade')
      group by t.tgrelid
     having not bool_or(t.tgtype & 27 = 27 and t.tgenabled in ('O', 'A'))
         or not bool_or(t.tgtype & 34 = 34 and t.tgenabled in ('O', 'A')) $$,
  'cada tabela só de inserção barra UPDATE e DELETE por linha e TRUNCATE por comando');

-- Nenhum gatilho desligado (D) ou só de réplica (R, não dispara nas sessões normais) em public e private: o saldo
-- derivado do livro-razão, a reserva de estoque e os demais dependem deles.
select is_empty(
  $$ select t.tgrelid::regclass::text || '.' || t.tgname || ' (' || t.tgenabled::text || ')'
       from pg_trigger t join pg_class c on c.oid = t.tgrelid
      where not t.tgisinternal
        and c.relnamespace in ('public'::regnamespace, 'private'::regnamespace)
        and t.tgenabled not in ('O', 'A') $$,
  'nenhum gatilho de public ou private desligado');

-- O mesmo conferidor que o `supabase db lint` usa, aqui dentro dos testes: assim ele roda também no ensaio, antes de
-- a migração ser aplicada (e ficar imutável).
create extension if not exists plpgsql_check with schema extensions;
select is_empty(
  $$ select p.pronamespace::regnamespace::text || '.' || p.proname || ': ' || c.message
       from pg_proc p
      cross join lateral extensions.plpgsql_check_function_tb(p.oid) as c
      where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace, 'tests'::regnamespace)
        and p.prolang = (select l.oid from pg_language l where l.lanname = 'plpgsql')
        and p.prorettype <> 'trigger'::regtype
        and c.level in ('error', 'warning')
      union all
     select p.pronamespace::regnamespace::text || '.' || p.proname || ' (gatilho): ' || c.message
       from pg_trigger t
       join pg_proc p on p.oid = t.tgfoid
      cross join lateral extensions.plpgsql_check_function_tb(p.oid, t.tgrelid) as c
      where not t.tgisinternal
        and p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
        and c.level in ('error', 'warning') $$,
  'plpgsql_check: nenhuma função com erro ou aviso');

-- ---------------------------------------------------------------------------------------------------------------------
-- Schema privado fora do alcance de anon
-- ---------------------------------------------------------------------------------------------------------------------
select schema_privs_are('private', 'anon', array[]::text[], 'anon não entra no schema private');
select schema_privs_are('private', 'authenticated', array['USAGE'], 'authenticated só usa o schema private (políticas de RLS)');
select schema_privs_are('private', 'service_role', array[]::text[], 'service_role não entra no schema private');
select schema_privs_are('private', 'supabase_auth_admin', array['USAGE'], 'o Auth só usa o schema private (hook de e-mail)');
select schema_privs_are('tests', 'anon', array[]::text[], 'anon não entra no schema tests');
select schema_privs_are('tests', 'authenticated', array[]::text[], 'authenticated não entra no schema tests');
select schema_privs_are('tests', 'service_role', array[]::text[], 'service_role não entra no schema tests');
-- Criar objeto em public (direto ou por PUBLIC) deixaria um papel da API pôr função ou tabela no caminho da API.
select is_empty(
  $$ select s.nome || ' ' || r.papel
       from (values ('public'), ('private'), ('tests')) as s (nome)
      cross join (values ('anon'), ('authenticated'), ('service_role')) as r (papel)
      where has_schema_privilege(r.papel, s.nome, 'CREATE') $$,
  'nenhum papel da API cria objetos em public, private ou tests');

-- ---------------------------------------------------------------------------------------------------------------------
-- Objeto novo nasce sem privilégio nenhum (privilégios padrão revogados)
-- ---------------------------------------------------------------------------------------------------------------------
create table public._sonda_tabela (id integer);
create sequence public._sonda_sequencia;
create function public._sonda_funcao() returns integer language sql as 'select 1';

select is_empty(
  $$ select r.papel
       from (values ('anon'), ('authenticated'), ('service_role')) as r (papel)
      where has_any_column_privilege(r.papel, 'public._sonda_tabela', 'SELECT, INSERT, UPDATE, REFERENCES')
         or has_table_privilege(r.papel, 'public._sonda_tabela', 'DELETE, TRUNCATE, TRIGGER') $$,
  'tabela nova: nenhum papel da API tem privilégio');
select table_privs_are('public', '_sonda_tabela', 'authenticated', array[]::text[], 'tabela nova: nada para authenticated');
select sequence_privs_are('public', '_sonda_sequencia', 'authenticated', array[]::text[], 'sequência nova: nada para authenticated');
select is_empty(
  $$ select r.papel
       from (values ('anon'), ('authenticated'), ('service_role')) as r (papel)
      where has_function_privilege(r.papel, 'public._sonda_funcao()', 'EXECUTE') $$,
  'função nova: ninguém da API executa (nem pelo EXECUTE padrão de PUBLIC)');

select * from finish();
rollback;
