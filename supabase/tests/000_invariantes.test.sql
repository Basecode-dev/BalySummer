-- Invariantes do banco inteiro. Toda migração que cria tabela ou função exposta atualiza as matrizes daqui.
-- BRIEFING M2: nada acessível pela API sem GRANT explícito; RLS em toda tabela.
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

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
  $$ values ('admin_roles',            'authenticated', 'SELECT'),
            ('audit_log',              'authenticated', 'SELECT'),
            ('balances',               'authenticated', 'SELECT'),
            ('notifications',          'authenticated', 'SELECT'),
            ('product_points_history', 'authenticated', 'SELECT'),
            ('receipt_items',          'authenticated', 'SELECT'),
            ('settings',               'authenticated', 'SELECT'),
            ('settings',               'service_role',  'SELECT') $$,
  'tabelas de public: GRANTs de tabela inteira exatamente como previsto (anon não lê nada)');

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
  $$ values ('consents',          'authenticated', 'SELECT', 'id,user_id,tipo,versao,concedido,at'),
            ('lgpd_requests',     'authenticated', 'SELECT', 'id,user_id,tipo,status,executado_em,at'),
            ('points_ledger',     'authenticated', 'SELECT', 'id,user_id,tipo,valor,receipt_id,redemption_id,created_at'),
            ('products',          'anon',          'SELECT', 'sku,nome,embalagem,pontos,acelerador,ativo,imagem_path,ordem'),
            ('products',          'authenticated', 'SELECT', 'sku,nome,embalagem,pontos,acelerador,ativo,imagem_path,ordem'),
            ('profiles',          'authenticated', 'SELECT', 'id,nome,cpf_enc,nascimento,telefone_enc,uf,created_at'),
            ('receipts',          'authenticated', 'SELECT', 'id,user_id,access_key,cnpj,uf,emitido_aamm,status,pontos_declarados,pontos_aprovados,corrigido,reviewed_at,rejection_reason_id,created_at'),
            ('redemption_events', 'authenticated', 'SELECT', 'id,redemption_id,user_id,status,at'),
            ('redemptions',       'authenticated', 'SELECT', 'id,protocolo,user_id,reward_product_id,pontos,status,entrega,rastreio,created_at,updated_at'),
            ('rejection_reasons', 'authenticated', 'SELECT', 'id,texto,permite_reenvio,ativo,ordem'),
            ('reward_products',   'anon',          'SELECT', 'id,nome,faixa_pontos,modelo,imagem_path,ativo,ordem,estado'),
            ('reward_products',   'authenticated', 'SELECT', 'id,nome,faixa_pontos,modelo,imagem_path,ativo,ordem,disponivel,estado') $$,
  'tabelas de public: GRANTs por coluna exatamente como previsto');

select is_empty(
  $$ select c.relname::text
       from pg_class c
      cross join (values ('anon'), ('authenticated'), ('service_role')) as r (papel)
      where c.relnamespace = 'private'::regnamespace and c.relkind in ('r', 'p')
        and has_any_column_privilege(r.papel, c.oid, 'SELECT, INSERT, UPDATE, REFERENCES') $$,
  'tabelas de private: nenhum papel da API tem privilégio');

-- ---------------------------------------------------------------------------------------------------------------------
-- Matriz de funções que a API pode chamar
-- ---------------------------------------------------------------------------------------------------------------------
select results_eq(
  $$ select p.proname::text collate "default", r.papel
       from pg_proc p
      cross join (values ('anon'), ('authenticated'), ('service_role')) as r (papel)
      where p.pronamespace = 'public'::regnamespace and has_function_privilege(r.papel, p.oid, 'EXECUTE')
      order by 1, 2 $$,
  $$ values ('advance_redemption',      'authenticated'),
            ('cancel_redemption',       'authenticated'),
            ('check_receipt_key',       'authenticated'),
            ('claim_next_receipt',      'authenticated'),
            ('claim_receipt',           'authenticated'),
            ('log_access',              'authenticated'),
            ('mark_notifications_read', 'authenticated'),
            ('redeem',                  'authenticated'),
            ('register_receipt_photo',  'service_role'),
            ('release_receipt',         'authenticated'),
            ('restock',                 'authenticated'),
            ('review_receipt',          'authenticated'),
            ('set_product_points',      'authenticated'),
            ('set_setting',             'authenticated'),
            ('submit_receipt',          'authenticated') $$,
  'funções de public: só as previstas são executáveis pela API');

select results_eq(
  $$ select p.proname::text collate "default", r.papel
       from pg_proc p
      cross join (values ('anon'), ('authenticated'), ('service_role')) as r (papel)
      where p.pronamespace = 'private'::regnamespace and has_function_privilege(r.papel, p.oid, 'EXECUTE')
      order by 1, 2 $$,
  $$ values ('has_role', 'authenticated') $$,
  'funções de private: só has_role (usada pelas políticas) é executável por quem está logado');

select is_empty(
  $$ select p.proname::text
       from pg_proc p
      where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
        and p.prosecdef
        and not coalesce(p.proconfig, '{}') @> array['search_path=""'] $$,
  'toda função security definer fixa search_path vazio');

-- O mesmo conferidor que o `supabase db lint` usa, aqui dentro dos testes: assim ele roda também no ensaio, antes de
-- a migração ser aplicada (e ficar imutável).
create extension if not exists plpgsql_check with schema extensions;
select is_empty(
  $$ select p.pronamespace::regnamespace::text || '.' || p.proname || ': ' || c.message
       from pg_proc p
      cross join lateral extensions.plpgsql_check_function_tb(p.oid) as c
      where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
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
