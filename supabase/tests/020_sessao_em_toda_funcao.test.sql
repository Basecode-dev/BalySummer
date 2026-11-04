-- D34 (plano v3 §6, item 3, no banco): toda função de public que recebe (p_user_id ou p_actor, p_session_id) recusa a
-- sessão de outro usuário, a sessão apagada (saiu) ou nula e, na equipe, a sessão criada há mais de 8 h.
--
-- A lista é guiada pelo catálogo (pg_proc): função nova com sessão entra sozinha. Cada função é chamada com os dois
-- primeiros argumentos e o resto nulo (ou o da tabela `chamadas_especiais`, quando a função confere a entrada antes da
-- sessão). Prova por diferença: para cada conta de teste, a mesma chamada com a PRÓPRIA sessão passa da conferência
-- (controle positivo: o motivo não é de sessão nem de papel) e, trocando só a sessão, é recusada. Se nenhuma conta
-- passa do controle positivo, o teste falha: a função precisa de uma conta ou de uma chamada especial aqui.
--
-- Cada chamada roda numa subtransação desfeita logo depois: nada do que ela grava sobra para a próxima.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem: um participante e uma pessoa de cada papel (ativada), mais um convite ainda não ativado; cada conta tem um
-- "gêmeo" do mesmo tipo, dono da sessão alheia (válida para ele em tudo: só o dono muda).
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('7a000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('sessao-em-toda-funcao:' || p, 'sha256'), 'hex');
$$;

create temp table cand (
  nome   text primary key,
  ordem  integer not null,
  uid    uuid not null,
  gemeo  uuid not null,
  papel  text,          -- nulo: participante
  ativo  boolean not null
) on commit drop;
insert into cand values
  ('participante', 1, pg_temp.u(1),  pg_temp.u(2),  null,        true),
  ('auditor',      2, pg_temp.u(3),  pg_temp.u(4),  'auditor',   true),
  ('logistica',    3, pg_temp.u(5),  pg_temp.u(6),  'logistica', true),
  ('gestao',       4, pg_temp.u(7),  pg_temp.u(8),  'gestao',    true),
  ('leitura',      5, pg_temp.u(9),  pg_temp.u(10), 'leitura',   true),
  ('convidado',    6, pg_temp.u(11), pg_temp.u(12), 'auditor',   false),
  -- S-09: o administrador (auditor com admin_roles.adm) é quem passa nas funções dos CPFs impedidos.
  ('administrador', 7, pg_temp.u(13), pg_temp.u(14), 'auditor',   true);

insert into auth.users (id, email, email_confirmed_at, invited_at, created_at, updated_at)
select x.id, 'sessao-' || x.id::text || '@teste.local', now(), case when not c.ativo then now() end, now(), now()
  from cand c cross join lateral (values (c.uid), (c.gemeo)) as x (id);

insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, origem)
select x.id, 'Pessoa Sintética', pg_temp.h(x.id::text), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'teste'
  from cand c cross join lateral (values (c.uid), (c.gemeo)) as x (id)
 where c.papel is null;

insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, convite_expira_em, ativado_em)
select x.id, c.papel, 'Equipe Sintética', pg_temp.h(x.id::text), 'teste',
       case when not c.ativo then now() + interval '1 day' end, case when c.ativo then now() end
  from cand c cross join lateral (values (c.uid), (c.gemeo)) as x (id)
 where c.papel is not null;
update public.admin_roles set adm = true where user_id in (pg_temp.u(13), pg_temp.u(14));

-- Sessões de cada conta: a de agora, a de 7 h (dentro do limite da equipe), a de 9 h (fora dele, com o TOTP renovado
-- agora, para a recusa vir só da idade), a apagada e a do gêmeo. Participante em aal1; equipe em aal2 com TOTP.
create temp table s (
  nome      text primary key references cand,
  atual     uuid not null,
  h7        uuid not null,
  h9        uuid not null,
  apagada   uuid not null,
  do_gemeo  uuid not null
) on commit drop;
insert into s
select c.nome,
       tests.sessao(c.uid,   case when c.papel is null then 'aal1' else 'aal2' end, interval '0',       c.papel is not null),
       tests.sessao(c.uid,   case when c.papel is null then 'aal1' else 'aal2' end, interval '7 hours', c.papel is not null),
       tests.sessao(c.uid,   case when c.papel is null then 'aal1' else 'aal2' end, interval '9 hours', c.papel is not null),
       tests.sessao(c.uid,   case when c.papel is null then 'aal1' else 'aal2' end, interval '0',       c.papel is not null),
       tests.sessao(c.gemeo, case when c.papel is null then 'aal1' else 'aal2' end, interval '0',       c.papel is not null)
  from cand c;
update auth.mfa_amr_claims m set created_at = now() where m.session_id in (select h9 from s);
delete from auth.sessions x where x.id in (select apagada from s);

-- ---------------------------------------------------------------------------------------------------------------------
-- As funções, as chamadas e os motivos
-- ---------------------------------------------------------------------------------------------------------------------
create temp view funcoes as
  select p.oid, p.oid::regprocedure::text collate "default" as assinatura, p.proname::text as nome, p.pronargs
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and has_function_privilege('service_role', p.oid, 'EXECUTE')
     and coalesce(p.proargnames[1:2], '{}') in ('{p_user_id,p_session_id}', '{p_actor,p_session_id}');

-- Argumentos (a partir do 3º) das funções que conferem a entrada antes da sessão. O resto vai nulo.
create temp table chamadas_especiais (
  nome    text not null,
  posicao integer not null check (posicao > 2),
  expr    text not null,
  primary key (nome, posicao)
) on commit drop;
insert into chamadas_especiais values
  ('papel_srv', 3, $$array['auditor', 'logistica', 'gestao', 'leitura']$$);

create function pg_temp.chamada(p_oid oid) returns text language sql stable as $$
  select format('select public.%I($1, $2%s)', p.proname,
                coalesce((select string_agg(', ' || coalesce(e.expr, 'null') || '::' || format_type(t.tipo, null), ''
                                            order by t.pos)
                            from unnest(p.proargtypes::oid[]) with ordinality as t (tipo, pos)
                            left join chamadas_especiais e on e.nome = p.proname and e.posicao = t.pos
                           where t.pos > 2), ''))
    from pg_proc p where p.oid = p_oid;
$$;

-- Motivo da chamada: a mensagem da exceção, o `motivo` de {ok:false} ou 'passou'. Desfaz o que a chamada gravou.
create function pg_temp.motivo(p_sql text, p_uid uuid, p_sid uuid) returns text language plpgsql as $$
declare
  v_res    jsonb;
  v_motivo text;
begin
  begin
    execute p_sql into v_res using p_uid, p_sid;
    v_motivo := case when jsonb_typeof(v_res) = 'object' and v_res ->> 'ok' = 'false'
                     then coalesce(v_res ->> 'motivo', 'recusa sem motivo') else 'passou' end;
    raise exception 'desfazer' using errcode = 'T0001';
  exception
    when sqlstate 'T0001' then null;
    when others then v_motivo := sqlerrm;
  end;
  return v_motivo;
end
$$;

-- Recusas de sessão e de papel. `forbidden` entra porque as funções que só chamam private.papel (que confere a
-- sessão dentro dela) recusam assim; a prova por diferença garante que a recusa veio da sessão trocada.
create temp table recusas_de_sessao (codigo text primary key) on commit drop;
insert into recusas_de_sessao values ('not_authenticated'), ('forbidden'), ('staff_session_expired'), ('mfa_required');

create temp table r on commit drop as
  select f.assinatura, c.nome as conta, c.papel is not null as equipe,
         pg_temp.motivo(x.sql, c.uid, s.atual)    as atual,
         pg_temp.motivo(x.sql, c.uid, s.h7)       as h7,
         pg_temp.motivo(x.sql, c.uid, s.h9)       as h9,
         pg_temp.motivo(x.sql, c.uid, s.apagada)  as apagada,
         pg_temp.motivo(x.sql, c.uid, null)       as nula,
         pg_temp.motivo(x.sql, c.uid, s.do_gemeo) as alheia
    from funcoes f
   cross join lateral (select pg_temp.chamada(f.oid) as sql) x
   cross join cand c
    join s on s.nome = c.nome;

-- Contas que passam da conferência com a própria sessão (as únicas em que a recusa prova alguma coisa).
create temp view aptas as
  select * from r where atual not in (select codigo from recusas_de_sessao);

-- ---------------------------------------------------------------------------------------------------------------------
-- Cobertura
-- ---------------------------------------------------------------------------------------------------------------------
-- 65 funções com sessão em 26/10/2026 (Dia 5). Pode crescer; encolher só apagando função de propósito.
select cmp_ok((select count(*)::integer from funcoes), '>=', 65,
  'a lista guiada pelo catálogo tem todas as funções com sessão (não encolheu sem querer)');
select is_empty(
  $$ select e.nome || ' #' || e.posicao from chamadas_especiais e
      where not exists (select 1 from funcoes f where f.nome = e.nome and e.posicao <= f.pronargs) $$,
  'toda chamada especial aponta para uma função e um argumento que existem');
select is_empty(
  $$ select f.assinatura from funcoes f
      where not exists (select 1 from aptas a where a.assinatura = f.assinatura) $$,
  'controle positivo: em toda função com sessão, alguma conta de teste passa da conferência com a própria sessão');

-- ---------------------------------------------------------------------------------------------------------------------
-- As recusas
-- ---------------------------------------------------------------------------------------------------------------------
select is_empty(
  $$ select assinatura || ' / ' || conta || ': ' || alheia from aptas
      where alheia not in (select codigo from recusas_de_sessao) $$,
  'sessão de outro usuário (válida para ele) é recusada em toda função com sessão');
select is_empty(
  $$ select assinatura || ' / ' || conta || ': ' || apagada from aptas
      where apagada not in (select codigo from recusas_de_sessao) $$,
  'sessão apagada (a pessoa saiu) é recusada em toda função com sessão');
select is_empty(
  $$ select assinatura || ' / ' || conta || ': ' || nula from aptas
      where nula not in (select codigo from recusas_de_sessao) $$,
  'sessão nula é recusada em toda função com sessão');
select is_empty(
  $$ select assinatura || ' / ' || conta || ': ' || h9 from aptas
      where equipe and h9 not in (select codigo from recusas_de_sessao) $$,
  'equipe: sessão criada há 9 h (TOTP renovado agora) é recusada em toda função com sessão');
select is_empty(
  $$ select assinatura || ' / ' || conta || ': ' || h7 from aptas
      where equipe and h7 in (select codigo from recusas_de_sessao) $$,
  'equipe: sessão criada há 7 h ainda passa (a recusa de 9 h vem do limite de 8 h, não de qualquer idade)');
select is_empty(
  $$ select assinatura || ' / ' || conta || ': ' || h9 from aptas
      where not equipe and h9 in (select codigo from recusas_de_sessao) $$,
  'participante: sessão de 9 h continua valendo (o limite de 8 h é só da equipe)');

select * from finish();
rollback;
