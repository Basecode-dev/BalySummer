-- Equipe, alertas à gestão, configuração e painel (migração 3 do sprint, parte 1 de 3). Specs S-02 e S-08;
-- DECISOES-DIA-0 R1, R4, §4.2 (S9), §4.3, §4.4 e §4.5; P-032 (set_setting).
--
-- Toda função é `security definer`, `search_path = ''` e executável só por `service_role`; recebe (p_actor ou
-- p_user_id, p_session_id) e confere a sessão e o papel no banco (`private.papel`). Recusa que precisa deixar rastro
-- (limite, validação do convite) é devolvida (`{ok: false, motivo}`); as outras são lançadas com o código estável.
-- Os alertas nascem aqui porque a moderação (parte 2) e o resgate (resgate_v2) já os usam.

-- =====================================================================================================================
-- 1. Parâmetros: o que só muda por migração na semana (S-08) e o limite de estoque baixo (§4.5)
-- =====================================================================================================================
alter table public.settings add column so_migracao boolean not null default true;
-- Chaves de contingência: a gestão liga e desliga pelo painel, com alerta.
update public.settings set so_migracao = false where chave in ('captcha_ativo', 'modo_instabilidade');
comment on column public.settings.so_migracao is
  'Verdadeiro: o parâmetro só muda por migração (set_setting recusa com setting_migration_only).';

insert into public.settings (chave, valor, tipo, aceita_nulo, minimo, maximo, inteiro, descricao) values
  ('estoque_baixo_pct', '5', 'number', false, 0.1, 50, false,
   'Prêmio ativo com disponível abaixo deste percentual do total entra no painel e gera o alerta estoque_baixo (5%, protótipo).');

-- A equipe lê configurações e auditoria só por função (lista branca, sessão conferida): nada direto na tabela.
revoke select on public.settings, public.audit_log, public.product_points_history from authenticated;

-- =====================================================================================================================
-- 2. Alertas à gestão: uma marca no próprio registro de auditoria (S-08, §4.5)
-- =====================================================================================================================
-- Coluna nova com padrão constante: não reescreve as linhas nem dispara o gatilho de imutabilidade.
alter table public.audit_log add column alerta boolean not null default false;
create index audit_log_alertas_idx on public.audit_log (id desc) where alerta;
create index audit_log_at_idx on public.audit_log (at);

-- "Visto" por outra pessoa da gestão. Só inserção: o registro de quem viu também é trilha.
-- Sem chave estrangeira para audit_log, como nas outras trilhas: a auditoria segue só de inserção e sem TRUNCATE
-- (o gatilho dela recusa); `audit_alert_seen` confere que a linha existe e é alerta antes de gravar.
create table private.alert_acks (
  audit_id  bigint primary key,
  visto_por uuid not null,
  visto_em  timestamptz not null default now()
);
comment on table private.alert_acks is 'Alerta marcado como visto por outra pessoa da gestão (S-08). Só inserção.';
create index alert_acks_visto_por_idx on private.alert_acks (visto_por);
create trigger alert_acks_no_update_delete
  before update or delete on private.alert_acks
  for each row execute function private.forbid_change();
create trigger alert_acks_no_truncate
  before truncate on private.alert_acks
  for each statement execute function private.forbid_change();
alter table private.alert_acks enable row level security;

-- Lista mínima do §4.5 (não fechada: ação nova sensível entra aqui, por migração).
create function private.acoes_de_alerta()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['premio_criado', 'premio_editado', 'premio_ativado', 'premio_desativado', 'premio_apagado',
               'produto_ativado', 'produto_desativado', 'pontos_produto_alterados', 'estoque_ajustado',
               'estoque_reposto', 'estoque_baixo', 'resgate_cancelado', 'convite_criado', 'papel_alterado',
               'fator_cadastrado', 'totp_falhas', 'configuracao_alterada', 'conflito_interesse_barrado',
               'teto_decisoes_atingido']::text[];
$$;

-- A ação e o alerta são o mesmo registro (uma linha com alerta = true). Sem dado pessoal em `dados`.
create function private.alertar_gestao(p_actor uuid, p_acao text, p_entidade text, p_entidade_id text,
                                       p_dados jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if p_actor is null then
    raise exception 'audit_sem_ator' using errcode = '22004';
  end if;
  if p_acao is null or not (p_acao = any (private.acoes_de_alerta())) then
    raise exception 'alert_action_unknown' using errcode = '22023';
  end if;
  insert into public.audit_log (actor, acao, entidade, entidade_id, dados, alerta)
  values (p_actor, p_acao, p_entidade, p_entidade_id, coalesce(p_dados, '{}'::jsonb), true)
  returning id into v_id;
  return v_id;
end
$$;
revoke execute on function private.alertar_gestao(uuid, text, text, text, jsonb) from public, anon, authenticated, service_role;

-- `alerta visto`: só a gestão, e nunca quem gerou o alerta (precisa de outra pessoa). Já visto: idempotente.
create function public.audit_alert_seen(p_actor uuid, p_session_id uuid, p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_autor  uuid;
  v_alerta boolean;
  v_em     timestamptz;
begin
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select a.actor, a.alerta into v_autor, v_alerta from public.audit_log a where a.id = p_id;
  if not coalesce(v_alerta, false) then
    raise exception 'alert_not_found' using errcode = 'P0002';
  end if;
  if v_autor = p_actor then
    raise exception 'alert_own' using errcode = '42501';
  end if;
  insert into private.alert_acks (audit_id, visto_por) values (p_id, p_actor)
  on conflict (audit_id) do nothing;
  select k.visto_em into v_em from private.alert_acks k where k.audit_id = p_id;
  return jsonb_build_object('id', p_id, 'visto_em', v_em);
end
$$;

-- =====================================================================================================================
-- 3. Auditoria em lista simples por período (S9): autor, ação, alvo legível e só as chaves permitidas de `dados`
-- =====================================================================================================================
-- Lista branca por ação: o que não está aqui não sai, mesmo que alguém grave um campo indevido em `dados`.
create function private.audit_chaves(p_acao text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_acao
    when 'cupom_recebido'             then array['pontos', 'score', 'pagina_obrigatoria', 'reenvio_de']
    when 'cupom_aprovado'             then array['pontos', 'risco', 'pagina', 'corrigido']
    when 'cupom_reprovado'            then array['motivo', 'risco', 'pagina', 'sinaliza_conta']
    when 'cupom_liberado'             then array['pagina', 'adiado']
    when 'conflito_interesse_barrado' then array['etapa', 'ligacao']
    when 'teto_decisoes_atingido'     then array['decisoes', 'teto']
    when 'configuracao_alterada'      then array['antes', 'depois']
    when 'convite_criado'             then array['papel']
    when 'papel_alterado'             then array['antes', 'depois']
    when 'totp_falhas'                then array['falhas']
    when 'pontos_do_produto_alterados' then array['antes', 'depois']
    when 'pontos_produto_alterados'   then array['antes', 'depois']
    when 'estoque_reposto'            then array['quantidade', 'total']
    when 'resgate_criado'             then array['produto', 'pontos']
    when 'resgate_avancado'           then array['de', 'para']
    when 'resgate_cancelado'          then array['de']
    when 'lgpd_pedido_criado'         then array['tipo']
    when 'termos_aceitos'             then array['regulamento', 'privacidade']
    else array[]::text[]
  end;
$$;

-- Alvo legível: protocolo do cupom, do resgate ou do pedido LGPD, nome do prêmio, SKU, chave do parâmetro ou nome
-- da pessoa da equipe. Nunca dado de participante (perfil fica sem alvo).
create function private.audit_alvo(p_entidade text, p_entidade_id text)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_entidade_id is null then null
    when p_entidade = 'receipts' and p_entidade_id ~ '^[0-9]{1,18}$' then 'C-' || p_entidade_id
    when p_entidade = 'redemptions' and p_entidade_id ~ '^[0-9]{1,18}$' then 'BALY-2026-' || lpad(p_entidade_id, 6, '0')
    when p_entidade = 'lgpd_requests' and p_entidade_id ~ '^[0-9]{1,18}$' then 'LGPD-' || lpad(p_entidade_id, 6, '0')
    when p_entidade = 'reward_products' and p_entidade_id ~ '^[0-9]{1,18}$'
      then (select w.nome from public.reward_products w where w.id = p_entidade_id::bigint)
    when p_entidade in ('products', 'settings') then p_entidade_id
    when p_entidade = 'admin_roles'
         and p_entidade_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then (select r.nome from public.admin_roles r where r.user_id = p_entidade_id::uuid)
  end;
$$;

-- `auditoria listar` (gestão e leitura): período em dias inteiros no fuso de São Paulo; keyset por id decrescente.
create function public.audit_list(p_actor uuid, p_session_id uuid, p_de date, p_ate date, p_alertas boolean,
                                  p_pendentes boolean, p_antes_de bigint, p_limite integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 20), 1), 200);
  v_desde  timestamptz := case when p_de is null then null else p_de::timestamp at time zone 'America/Sao_Paulo' end;
  v_ate    timestamptz := case when p_ate is null then null
                               else (p_ate + 1)::timestamp at time zone 'America/Sao_Paulo' end;
  v_itens  jsonb;
  v_total  integer;
  v_ultimo bigint;
begin
  if not private.papel(p_actor, p_session_id, 'gestao', 'leitura') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_de is not null and p_ate is not null and p_de > p_ate then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'em', x.at,
           'autor', case when x.autor_nome is null and x.autor_papel is null then to_jsonb('sistema'::text)
                         else jsonb_build_object('nome', x.autor_nome, 'papel', x.autor_papel) end,
           'acao', x.acao,
           'alvo', private.audit_alvo(x.entidade, x.entidade_id),
           'dados', (select coalesce(jsonb_object_agg(d.key, d.value), '{}'::jsonb)
                       from jsonb_each(x.dados) as d
                      where d.key = any (private.audit_chaves(x.acao))),
           'alerta', x.alerta,
           'visto', case when x.visto_em is null then null
                         else jsonb_build_object('por', x.visto_nome, 'em', x.visto_em) end)
           order by x.id desc), '[]'::jsonb),
         count(*), min(x.id)
    into v_itens, v_total, v_ultimo
    from (select a.id, a.at, a.acao, a.entidade, a.entidade_id, a.dados, a.alerta,
                 r.nome as autor_nome, r.papel as autor_papel, k.visto_em, rv.nome as visto_nome
            from public.audit_log a
            left join public.admin_roles r on r.user_id = a.actor
            left join private.alert_acks k on k.audit_id = a.id
            left join public.admin_roles rv on rv.user_id = k.visto_por
           where (p_antes_de is null or a.id < p_antes_de)
             and (v_desde is null or a.at >= v_desde)
             and (v_ate is null or a.at < v_ate)
             and (not coalesce(p_alertas, false) or a.alerta)
             and (not (coalesce(p_alertas, false) and coalesce(p_pendentes, false)) or k.audit_id is null)
           order by a.id desc
           limit v_limite) x;
  return jsonb_build_object('itens', v_itens, 'proximo_antes_de', case when v_total = v_limite then v_ultimo end);
end
$$;

-- =====================================================================================================================
-- 4. Configuração pela gestão (S-08; P-032): pré-validação antes do UPDATE, nunca `Failing row`
-- =====================================================================================================================
drop function public.set_setting(text, jsonb);

create function public.set_setting(p_actor uuid, p_session_id uuid, p_chave text, p_valor jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_atual  public.settings;
  v_numero numeric;
begin
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_atual from public.settings s where s.chave = p_chave for update;
  if not found then
    raise exception 'setting_not_found' using errcode = 'P0002';
  end if;
  if v_atual.so_migracao then
    raise exception 'setting_migration_only' using errcode = '42501';
  end if;
  if p_valor is null
     or not (jsonb_typeof(p_valor) = v_atual.tipo or (v_atual.aceita_nulo and jsonb_typeof(p_valor) = 'null')) then
    raise exception 'setting_invalid_type' using errcode = '22023';
  end if;
  if jsonb_typeof(p_valor) = 'number' then
    v_numero := (p_valor #>> '{}')::numeric;
    if v_atual.inteiro and v_numero <> trunc(v_numero) then
      raise exception 'setting_invalid_type' using errcode = '22023';
    end if;
    if (v_atual.minimo is not null and v_numero < v_atual.minimo)
       or (v_atual.maximo is not null and v_numero > v_atual.maximo) then
      raise exception 'setting_out_of_range' using errcode = '22023';
    end if;
  elsif jsonb_typeof(p_valor) = 'string' and v_atual.formato is not null and (p_valor #>> '{}') !~ v_atual.formato then
    raise exception 'setting_invalid_type' using errcode = '22023';
  end if;

  begin
    update public.settings s
       set valor = p_valor, updated_by = p_actor, updated_at = now()
     where s.chave = p_chave;
  exception when check_violation then
    -- Regra própria de um parâmetro (ex.: pesos dos sinais): a mensagem do Postgres não sai daqui.
    raise exception 'setting_invalid_type' using errcode = '22023';
  end;

  perform private.alertar_gestao(p_actor, 'configuracao_alterada', 'settings', p_chave,
                                 jsonb_build_object('antes', v_atual.valor, 'depois', p_valor));
  return jsonb_build_object('chave', p_chave, 'antes', v_atual.valor, 'depois', p_valor);
end
$$;

-- `admin config listar` (pode cair): valor, tipo, faixa e se só muda por migração.
create function public.settings_list_staff(p_actor uuid, p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
                   'chave', s.chave, 'valor', s.valor, 'tipo', s.tipo, 'aceita_nulo', s.aceita_nulo,
                   'minimo', s.minimo, 'maximo', s.maximo, 'inteiro', s.inteiro, 'formato', s.formato,
                   'so_migracao', s.so_migracao, 'descricao', s.descricao, 'atualizado_em', s.updated_at)
                   order by s.chave), '[]'::jsonb)
            from public.settings s);
end
$$;

-- =====================================================================================================================
-- 5. Painel (S9): instantâneo recalculado pelo pg_cron a cada minuto, sem contador quente nas escritas
-- =====================================================================================================================
create table private.painel_snapshot (
  id           smallint primary key default 1 check (id = 1),
  calculado_em timestamptz not null,
  dados        jsonb not null
);
comment on table private.painel_snapshot is 'Instantâneo dos números do painel (S9). Uma linha só, recalculada a cada 60 s.';
alter table private.painel_snapshot enable row level security;

-- Índices do recálculo: decididos hoje e participantes de hoje.
create index receipts_reviewed_at_idx on public.receipts (reviewed_at) where reviewed_at is not null;
create index profiles_created_at_idx on public.profiles (created_at);

create function private.painel_recalcular()
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_hoje  timestamptz := date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  v_pct   numeric := (private.setting('estoque_baixo_pct') #>> '{}')::numeric;
  v_dados jsonb;
begin
  select jsonb_build_object(
    'participantes', (select jsonb_build_object('total', count(*), 'hoje', count(*) filter (where p.created_at >= v_hoje))
                        from public.profiles p where p.anonimizado_em is null),
    'cupons', jsonb_build_object(
      'na_fila', (select count(*) from public.receipts r where r.status = 'em_analise'),
      'aprovados_hoje', (select count(*) from public.receipts r where r.reviewed_at >= v_hoje and r.status = 'aprovado'),
      'reprovados_hoje', (select count(*) from public.receipts r where r.reviewed_at >= v_hoje and r.status = 'reprovado')),
    -- Pontos de cupons aprovados, já descontados os estornos (o gatilho do livro-razão mantém `acumulado`).
    'pontos', jsonb_build_object('emitidos', (select coalesce(sum(b.acumulado), 0) from public.balances b)),
    'resgates', (select jsonb_build_object(
                          'solicitado', count(*) filter (where x.status = 'solicitado'),
                          'aprovado', count(*) filter (where x.status = 'aprovado'),
                          'separado', count(*) filter (where x.status = 'separado'),
                          'enviado', count(*) filter (where x.status = 'enviado'),
                          'entregue', count(*) filter (where x.status = 'entregue'),
                          'cancelado', count(*) filter (where x.status = 'cancelado'))
                   from public.redemptions x),
    'estoque_baixo', (select coalesce(jsonb_agg(jsonb_build_object('premio_id', e.id, 'modelo', e.modelo,
                                                                   'pct_restante', e.pct) order by e.pct, e.id), '[]'::jsonb)
                        from (select w.id, w.modelo,
                                     case when w.estoque_total = 0 then 0
                                          else round(w.disponivel * 100.0 / w.estoque_total, 1) end as pct
                                from public.reward_products w
                               where w.ativo and w.disponivel * 100.0 < w.estoque_total * v_pct
                               order by 3, w.id
                               limit 4) e),
    'alertas_nao_vistos', (select count(*) from public.audit_log a
                            where a.alerta and not exists (select 1 from private.alert_acks k where k.audit_id = a.id)))
    into v_dados;

  insert into private.painel_snapshot as s (id, calculado_em, dados) values (1, now(), v_dados)
  on conflict (id) do update set calculado_em = excluded.calculado_em, dados = excluded.dados;
  return v_dados;
end
$$;
comment on function private.painel_recalcular() is 'Job (pg_cron, a cada minuto): recalcula o instantâneo do painel.';

-- `admin painel` (leitura e gestão): lê o instantâneo; se ele tiver mais de 60 s (o job parou), quem chega primeiro
-- recalcula, sem fila (try lock). 30 consultas por minuto por pessoa.
create function public.admin_dashboard(p_actor uuid, p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_snap private.painel_snapshot;
begin
  if not private.papel(p_actor, p_session_id, 'gestao', 'leitura') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not private.contar('painel:' || p_actor::text, 30, interval '1 minute') then
    return jsonb_build_object('ok', false, 'motivo', 'rate_limited', 'aguarde_s', private.aguarde_janela(interval '1 minute'));
  end if;
  select * into v_snap from private.painel_snapshot s where s.id = 1;
  if v_snap.calculado_em is null
     or (v_snap.calculado_em < now() - interval '60 seconds'
         and pg_try_advisory_xact_lock(hashtextextended('baly:painel_recalcular', 0))) then
    perform private.painel_recalcular();
    select * into v_snap from private.painel_snapshot s where s.id = 1;
  end if;
  return jsonb_build_object('ok', true, 'atualizado_em', v_snap.calculado_em) || v_snap.dados;
end
$$;

select cron.schedule('baly_painel', '* * * * *', 'select private.painel_recalcular()');
-- O job de minuto grava 1.440 linhas por dia no histórico do pg_cron: guarda só 7 dias (disco do banco, V17).
select cron.schedule('baly_limpar_cron', '50 6 * * *',
                     $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);

-- =====================================================================================================================
-- 6. Equipe (S-02): convite, ativação, papel, "eu", lista e falhas de TOTP
-- =====================================================================================================================
-- Convite, antes de chamar o Auth (`inviteUserByEmail`): uma conta por pessoa e conflito por CPF. 10 por hora por
-- gestor (a contagem fica gravada mesmo na recusa).
create function public.staff_invite_check(p_actor uuid, p_session_id uuid, p_email text, p_cpf_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(p_email));
begin
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_email is null or char_length(v_email) not between 3 and 254 or position('@' in v_email) < 2
     or coalesce(p_cpf_hash, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if not private.contar('convite:' || p_actor::text, 10, interval '1 hour') then
    return jsonb_build_object('ok', false, 'motivo', 'rate_limited', 'aguarde_s', private.aguarde_janela(interval '1 hour'));
  end if;

  if exists (select 1 from auth.users u join public.admin_roles r on r.user_id = u.id
              where u.email = v_email and r.revogado_em is null) then
    return jsonb_build_object('ok', false, 'motivo', 'ja_na_equipe');
  end if;
  -- Só a equipe ativa: o CPF de quem foi revogado pode voltar com outra conta.
  if exists (select 1 from public.admin_roles r where r.cpf_hash = p_cpf_hash and r.revogado_em is null) then
    return jsonb_build_object('ok', false, 'motivo', 'cpf_ja_na_equipe');
  end if;
  if exists (select 1 from public.profiles p where p.cpf_hash = p_cpf_hash) then
    return jsonb_build_object('ok', false, 'motivo', 'cpf_participante');
  end if;
  -- Qualquer outra conta do Auth com o e-mail (participante com outro CPF, cadastro pendente, equipe revogada).
  if exists (select 1 from auth.users u where u.email = v_email) then
    return jsonb_build_object('ok', false, 'motivo', 'email_indisponivel');
  end if;
  return jsonb_build_object('ok', true);
end
$$;

-- Grava o convite do usuário que o Auth acabou de criar (`inviteUserByEmail`). O convite vale 24 h; o papel só vale
-- depois do TOTP (staff_activate).
create function public.staff_invite(p_actor uuid, p_session_id uuid, p_user_id uuid, p_nome text, p_papel text,
                                    p_cpf_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email  text;
  v_expira timestamptz := now() + interval '24 hours';
begin
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_user_id is null or p_nome is null or char_length(btrim(p_nome)) not between 3 and 120
     or p_papel is null or p_papel not in ('auditor', 'logistica', 'gestao', 'leitura')
     or coalesce(p_cpf_hash, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  -- Só um usuário recém-convidado pelo Auth, que ainda não é participante, equipe nem cadastro pendente.
  select u.email into v_email from auth.users u
   where u.id = p_user_id and u.invited_at is not null and u.email_confirmed_at is null
     and u.created_at > now() - interval '1 hour';
  if v_email is null
     or exists (select 1 from public.profiles p where p.id = p_user_id)
     or exists (select 1 from public.admin_roles r where r.user_id = p_user_id)
     or exists (select 1 from private.cadastros_pendentes c where c.user_id = p_user_id) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if exists (select 1 from public.admin_roles r where r.cpf_hash = p_cpf_hash and r.revogado_em is null) then
    return jsonb_build_object('ok', false, 'motivo', 'cpf_ja_na_equipe');
  end if;
  if exists (select 1 from public.profiles p where p.cpf_hash = p_cpf_hash) then
    return jsonb_build_object('ok', false, 'motivo', 'cpf_participante');
  end if;

  begin
    insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, convite_expira_em, criado_por)
    values (p_user_id, p_papel, btrim(p_nome), p_cpf_hash,
            case when v_email like '%@teste.local' then 'teste' else 'app' end, v_expira, p_actor);
  exception when unique_violation then
    -- Dois convites simultâneos com o mesmo CPF: o índice único entre não revogados decide.
    return jsonb_build_object('ok', false, 'motivo', 'cpf_ja_na_equipe');
  end;
  perform private.alertar_gestao(p_actor, 'convite_criado', 'admin_roles', p_user_id::text,
                                 jsonb_build_object('papel', p_papel));
  return jsonb_build_object('ok', true, 'expira_em', v_expira);
end
$$;

-- Ativação, depois do primeiro TOTP confirmado: sessão aal2 com TOTP no amr e fator verificado. A primeira ativação
-- só com o convite no prazo. Já ativado: nada muda.
create function public.staff_activate(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r public.admin_roles;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into v_r from public.admin_roles r where r.user_id = p_user_id for update;
  if not found or v_r.revogado_em is not null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_r.ativado_em is not null then
    return jsonb_build_object('ok', true, 'ativado_em', v_r.ativado_em, 'novo', false);
  end if;
  if v_r.convite_expira_em is null or v_r.convite_expira_em <= now() then
    raise exception 'convite_invalido';
  end if;
  if not exists (select 1 from auth.sessions s where s.id = p_session_id and s.aal = 'aal2')
     or not exists (select 1 from auth.mfa_amr_claims c
                     where c.session_id = p_session_id and c.authentication_method = 'totp'
                       and c.created_at > now() - interval '8 hours')
     or not exists (select 1 from auth.mfa_factors f
                     where f.user_id = p_user_id and f.factor_type = 'totp' and f.status = 'verified') then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  update public.admin_roles r set ativado_em = now() where r.user_id = p_user_id;
  perform private.alertar_gestao(p_user_id, 'fator_cadastrado', 'admin_roles', p_user_id::text, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'ativado_em', now(), 'novo', true);
end
$$;

-- `admin papel` (gestão): muda ou tira (`nenhum`) o papel de outra pessoa, na hora. Nunca deixa a gestão vazia.
create function public.set_staff_role(p_actor uuid, p_session_id uuid, p_alvo uuid, p_papel text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_r     public.admin_roles;
  v_antes text;
begin
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_alvo is null or p_papel is null or p_papel not in ('auditor', 'logistica', 'gestao', 'leitura', 'nenhum') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if p_alvo = p_actor then
    raise exception 'proprio_papel' using errcode = '42501';
  end if;

  -- Trava a gestão inteira em ordem de user_id (duas gestões tirando uma à outra ao mesmo tempo: sobra uma), depois
  -- o alvo. Com as travas, confere de novo se quem pede continua na gestão.
  perform 1 from public.admin_roles r where r.papel = 'gestao' and r.revogado_em is null order by r.user_id for update;
  select * into v_r from public.admin_roles r where r.user_id = p_alvo for update;
  if not found or v_r.revogado_em is not null then
    raise exception 'staff_not_found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.admin_roles r
                  where r.user_id = p_actor and r.papel = 'gestao' and r.ativado_em is not null and r.revogado_em is null) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_antes := v_r.papel;
  if v_antes = 'gestao' and p_papel <> 'gestao' and v_r.ativado_em is not null
     and not exists (select 1 from public.admin_roles r
                      where r.papel = 'gestao' and r.ativado_em is not null and r.revogado_em is null
                        and r.user_id <> p_alvo) then
    raise exception 'ultimo_gestor' using errcode = '42501';
  end if;
  if p_papel = v_antes then
    return jsonb_build_object('nome', v_r.nome, 'antes', v_antes, 'depois', p_papel);
  end if;

  if p_papel = 'nenhum' then
    update public.admin_roles r set revogado_em = now() where r.user_id = p_alvo;
  else
    update public.admin_roles r set papel = p_papel where r.user_id = p_alvo;
  end if;
  perform private.alertar_gestao(p_actor, 'papel_alterado', 'admin_roles', p_alvo::text,
                                 jsonb_build_object('antes', v_antes, 'depois', p_papel));
  return jsonb_build_object('nome', v_r.nome, 'antes', v_antes, 'depois', p_papel);
end
$$;

-- Telas do menu por papel (L14), calculadas no servidor.
create function private.telas_do_papel(p_papel text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_papel
    when 'auditor'   then array['moderacao', 'estoque', 'catalogo']
    when 'logistica' then array['resgates', 'estoque']
    when 'gestao'    then array['dashboard', 'resgates', 'estoque', 'catalogo', 'auditoria', 'usuarios', 'lgpd']
    when 'leitura'   then array['dashboard', 'auditoria']
    else array[]::text[]
  end;
$$;

-- `admin eu`: aceita sessão aal1 (MFA pendente: telas vazias). Papel revogado ou inexistente: forbidden.
create function public.staff_me(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_r       public.admin_roles;
  v_s       record;
  v_valido  boolean;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into v_r from public.admin_roles r where r.user_id = p_user_id;
  if not found or v_r.revogado_em is not null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select s.aal::text as aal, s.created_at into v_s from auth.sessions s where s.id = p_session_id;
  v_valido := private.papel(p_user_id, p_session_id, v_r.papel);
  return jsonb_build_object(
    'nome', v_r.nome,
    'papel', v_r.papel,
    'ativado_em', v_r.ativado_em,
    'papel_valido', v_valido,
    'mfa', jsonb_build_object(
      'aal', v_s.aal,
      'fatores', (select count(*) from auth.mfa_factors f
                   where f.user_id = p_user_id and f.factor_type = 'totp' and f.status = 'verified'),
      'totp_em', (select max(c.created_at) from auth.mfa_amr_claims c
                   where c.session_id = p_session_id and c.authentication_method = 'totp')),
    'sessao', jsonb_build_object('criada_em', v_s.created_at, 'expira_em', v_s.created_at + interval '8 hours'),
    'telas', to_jsonb(case when v_valido then private.telas_do_papel(v_r.papel) else array[]::text[] end));
end
$$;

-- `admin usuarios` (gestão; pode cair): nome, e-mail, papel, situação, MFA e último acesso. Keyset por criação.
create function public.staff_list(p_actor uuid, p_session_id uuid, p_antes_em timestamptz, p_antes_id uuid,
                                  p_limite integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 20), 1), 200);
  v_itens  jsonb;
  v_total  integer;
begin
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if (p_antes_em is null) <> (p_antes_id is null) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'usuario_id', x.user_id, 'nome', x.nome, 'email', x.email, 'papel', x.papel,
           'situacao', case when x.revogado_em is not null then 'revogado'
                            when x.ativado_em is not null then 'ativo' else 'convidado' end,
           'mfa_ativo', x.mfa, 'ultimo_acesso_em', x.last_sign_in_at, 'criado_em', x.created_at)
           order by x.created_at desc, x.user_id desc), '[]'::jsonb),
         count(*)
    into v_itens, v_total
    from (select r.user_id, r.nome, r.papel, r.ativado_em, r.revogado_em, r.created_at, u.email, u.last_sign_in_at,
                 exists (select 1 from auth.mfa_factors f
                          where f.user_id = r.user_id and f.factor_type = 'totp' and f.status = 'verified') as mfa
            from public.admin_roles r
            join auth.users u on u.id = r.user_id
           where p_antes_em is null or (r.created_at, r.user_id) < (p_antes_em, p_antes_id)
           order by r.created_at desc, r.user_id desc
           limit v_limite) x;
  -- Página cheia: o cursor é o último item ({em, id}); o serviço o embala (base64url) e confere na volta.
  return jsonb_build_object(
    'itens', v_itens,
    'proximo', case when v_total = v_limite
                    then jsonb_build_object('em', v_itens -> (v_total - 1) -> 'criado_em',
                                            'id', v_itens -> (v_total - 1) -> 'usuario_id') end);
end
$$;

-- Falhas de TOTP no 2º passo do `admin entrar` (pode cair): 10 na hora bloqueiam até a hora virar e geram um alerta.
-- Com p_falhou = false, só consulta (o serviço pergunta antes de chamar o Auth).
create function public.staff_totp_check(p_user_id uuid, p_session_id uuid, p_falhou boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_chave  text := 'totp:' || p_user_id::text;
  v_janela timestamptz := private.inicio_janela(interval '1 hour', now());
  v_falhas integer;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_falhou is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if not exists (select 1 from public.admin_roles r where r.user_id = p_user_id and r.revogado_em is null) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_falhou then
    insert into private.rate_limits as l (chave, janela, contador) values (v_chave, v_janela, 1)
    on conflict (chave, janela) do update set contador = l.contador + 1
    returning l.contador into v_falhas;
    if v_falhas = 10 then
      perform private.alertar_gestao(p_user_id, 'totp_falhas', 'admin_roles', p_user_id::text,
                                     jsonb_build_object('falhas', v_falhas));
    end if;
  else
    select l.contador into v_falhas from private.rate_limits l where l.chave = v_chave and l.janela = v_janela;
  end if;
  v_falhas := coalesce(v_falhas, 0);
  return jsonb_build_object('falhas', v_falhas, 'bloqueado', v_falhas >= 10,
                            'aguarde_s', case when v_falhas >= 10 then private.aguarde_janela(interval '1 hour') end);
end
$$;

-- =====================================================================================================================
-- 7. Quem executa: só o servidor. As que leem auth.sessions e auth.mfa_* ficam com dono postgres (como papel_srv)
-- =====================================================================================================================
alter function public.staff_activate(uuid, uuid) owner to postgres;
alter function public.staff_me(uuid, uuid) owner to postgres;
alter function public.staff_list(uuid, uuid, timestamptz, uuid, integer) owner to postgres;

revoke execute on function
  public.audit_alert_seen(uuid, uuid, bigint),
  public.audit_list(uuid, uuid, date, date, boolean, boolean, bigint, integer),
  public.set_setting(uuid, uuid, text, jsonb),
  public.settings_list_staff(uuid, uuid),
  public.admin_dashboard(uuid, uuid),
  public.staff_invite_check(uuid, uuid, text, text),
  public.staff_invite(uuid, uuid, uuid, text, text, text),
  public.staff_activate(uuid, uuid),
  public.set_staff_role(uuid, uuid, uuid, text),
  public.staff_me(uuid, uuid),
  public.staff_list(uuid, uuid, timestamptz, uuid, integer),
  public.staff_totp_check(uuid, uuid, boolean)
  from public, anon, authenticated;

grant execute on function
  public.audit_alert_seen(uuid, uuid, bigint),
  public.audit_list(uuid, uuid, date, date, boolean, boolean, bigint, integer),
  public.set_setting(uuid, uuid, text, jsonb),
  public.settings_list_staff(uuid, uuid),
  public.admin_dashboard(uuid, uuid),
  public.staff_invite_check(uuid, uuid, text, text),
  public.staff_invite(uuid, uuid, uuid, text, text, text),
  public.staff_activate(uuid, uuid),
  public.set_staff_role(uuid, uuid, uuid, text),
  public.staff_me(uuid, uuid),
  public.staff_list(uuid, uuid, timestamptz, uuid, integer),
  public.staff_totp_check(uuid, uuid, boolean)
  to service_role;
