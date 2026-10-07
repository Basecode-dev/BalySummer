-- Uma só política permissiva por tabela, papel e ação.
-- Com duas políticas de leitura para o mesmo papel, o Postgres avalia as duas em toda consulta (Performance Advisor,
-- lint 0006). Em `admin_roles` o custo é desprezível, mas a regra vale para as tabelas grandes que vêm a seguir:
-- "dono OU equipe" fica numa única política.
drop policy admin_roles_select_own on public.admin_roles;
drop policy admin_roles_select_gestao on public.admin_roles;

create policy admin_roles_select on public.admin_roles
  for select to authenticated
  using ((select auth.uid()) = user_id or (select private.has_role('gestao')));
