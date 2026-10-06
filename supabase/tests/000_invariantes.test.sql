-- Invariantes do banco inteiro. Toda migração que cria tabela ou função exposta atualiza as matrizes daqui.
-- BRIEFING M2: nada acessível pela API sem GRANT explícito; RLS em toda tabela.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

-- ---------------------------------------------------------------------------------------------------------------------
-- RLS ligada em toda tabela de public
-- ---------------------------------------------------------------------------------------------------------------------
select is_empty(
  $$ select c.relname::text
       from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity $$,
  'toda tabela de public tem RLS ligada');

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
-- Matriz de GRANTs das tabelas: só o que está escrito aqui pode existir
-- ---------------------------------------------------------------------------------------------------------------------
select results_eq(
  -- Os catálogos usam a ordenação "C"; `collate "default"` iguala as colunas às da lista esperada.
  $$ select g.table_name::text collate "default",
            g.grantee::text collate "default",
            string_agg(g.privilege_type::text, ',' order by g.privilege_type) collate "default"
       from information_schema.role_table_grants g
      where g.table_schema = 'public' and g.grantee in ('anon', 'authenticated', 'service_role')
      group by 1, 2
      order by 1, 2 $$,
  $$ values ('admin_roles', 'authenticated', 'SELECT'),
            ('audit_log',   'authenticated', 'SELECT'),
            ('settings',    'authenticated', 'SELECT'),
            ('settings',    'service_role',  'SELECT') $$,
  'tabelas de public: GRANTs exatamente como previsto (anon não lê nada)');

-- ---------------------------------------------------------------------------------------------------------------------
-- Matriz de funções que a API pode chamar
-- ---------------------------------------------------------------------------------------------------------------------
select results_eq(
  $$ select p.proname::text collate "default", r.papel
       from pg_proc p
      cross join (values ('anon'), ('authenticated'), ('service_role')) as r (papel)
      where p.pronamespace = 'public'::regnamespace and has_function_privilege(r.papel, p.oid, 'EXECUTE')
      order by 1, 2 $$,
  $$ values ('set_setting', 'authenticated') $$,
  'funções de public: só as previstas são executáveis pela API');

select is_empty(
  $$ select p.proname::text
       from pg_proc p
      where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
        and p.prosecdef
        and not coalesce(p.proconfig, '{}') @> array['search_path=""'] $$,
  'toda função security definer fixa search_path vazio');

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

select table_privs_are('public', '_sonda_tabela', 'anon', array[]::text[], 'tabela nova: nada para anon');
select table_privs_are('public', '_sonda_tabela', 'authenticated', array[]::text[], 'tabela nova: nada para authenticated');
select table_privs_are('public', '_sonda_tabela', 'service_role', array[]::text[], 'tabela nova: nada para service_role');
select sequence_privs_are('public', '_sonda_sequencia', 'authenticated', array[]::text[], 'sequência nova: nada para authenticated');
select is_empty(
  $$ select r.papel
       from (values ('anon'), ('authenticated'), ('service_role')) as r (papel)
      where has_function_privilege(r.papel, 'public._sonda_funcao()', 'EXECUTE') $$,
  'função nova: ninguém da API executa (nem pelo EXECUTE padrão de PUBLIC)');

select * from finish();
rollback;
