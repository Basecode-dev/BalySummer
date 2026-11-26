-- conferencia_por_pessoa (S-21, P-346, 26/11/2026, pedido da Baly com as decisões do responsável): "Auditar resgates"
-- por pessoa. A fila tem uma linha por pessoa; o pedido abre o **grupo** (os brindes da pessoa em conferência com o
-- mesmo tipo de entrega e o mesmo endereço do brinde aberto); confirmar e devolver valem para o grupo inteiro, tudo ou
-- nada, com um aviso só ao participante. Cancelar continua um a um (`cancel_redemption`).
--
-- Funções novas, D34: `security definer`, `search_path = ''`, executáveis só por `service_role`, conferem a sessão e o
-- papel no banco (auditor, gestão e logística, S-20). As de um brinde só continuam (a CLI e o site até o `aplicar`).
-- As regras são as mesmas da conferência de um brinde: conflito de interesse (um alerta por chamada), teto de
-- endereços por hora (uma leitura por abertura do grupo), D30 (um `endereco_visto` por brinde, cada um com a versão;
-- confirmar confere cada um), dono liberado, auditoria por brinde com as ações de hoje (`resgate_conferido`,
-- `resgate_devolvido`). Travas (BD-04): os pedidos, por id, em ordem.

-- =====================================================================================================================
-- A fila: uma linha por pessoa
-- =====================================================================================================================
create function public.redemptions_for_review_by_person(p_user_id uuid, p_session_id uuid, p_cursor bigint, p_limite integer)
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
  if not private.papel(p_user_id, p_session_id, 'auditor', 'gestao', 'logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- O id da linha (o link e o cursor) é o do brinde mais antigo da pessoa em conferência.
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.primeiro, 'participante', x.nome, 'situacao', x.situacao, 'brindes', x.brindes,
           'confirmado_em', x.confirmado_em, 'prazo_postagem_ate', x.prazo, 'atrasado', x.atrasado,
           'abertos_da_pessoa', private.brindes_abertos(x.user_id))
           order by x.primeiro), '[]'::jsonb),
         count(*)
    into v_itens, v_total
    from (select g.user_id, g.primeiro, g.brindes, g.confirmado_em, g.prazo, g.atrasado, p.nome, p.status as situacao
            from (select d.user_id, min(d.id) as primeiro,
                         jsonb_agg(jsonb_build_object('id', d.id, 'protocolo', d.protocolo, 'pontos', d.pontos,
                                                      'premio', jsonb_build_object('nome', w.nome, 'modelo', w.modelo))
                                   order by d.pontos, d.id) as brindes,
                         min(d.confirmado_em) as confirmado_em, min(d.prazo_postagem_ate) as prazo,
                         bool_or(private.postagem_atrasada('solicitado', d.prazo_postagem_ate)) as atrasado
                    from public.redemptions d
                    join public.reward_products w on w.id = d.reward_product_id
                   where d.status = 'solicitado' and private.na_logistica(d.origem, d.confirmado_em)
                   group by d.user_id
                  having p_cursor is null or min(d.id) > p_cursor
                   order by min(d.id)
                   limit v_limite) g
            join public.profiles p on p.id = g.user_id) x;
  return jsonb_build_object(
    'itens', v_itens,
    'proximo', case when v_total = v_limite then (v_itens -> (v_total - 1) ->> 'id')::bigint end);
end
$$;

-- =====================================================================================================================
-- O grupo de um brinde em conferência
-- =====================================================================================================================
create function public.redemption_review_person(p_user_id uuid, p_session_id uuid, p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_red   public.redemptions;
  v_conf  jsonb;
  v_grupo bigint[];
begin
  if not private.papel(p_user_id, p_session_id, 'auditor', 'gestao', 'logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_red from public.redemptions d where d.id = p_id and private.na_logistica(d.origem, d.confirmado_em);
  if not found then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  if v_red.status <> 'solicitado' then
    raise exception 'not_in_review';
  end if;
  v_conf := private.barrar_conflito_resgate(p_user_id, p_id, v_red.user_id, 'conferencia');
  if v_conf is not null then
    return v_conf;
  end if;
  if not private.contar('endereco:' || p_user_id::text, (private.setting('logistica_enderecos_hora') #>> '{}')::integer,
                        interval '1 hour') then
    return jsonb_build_object('ok', false, 'motivo', 'address_cap', 'aguarde_s', private.aguarde_janela(interval '1 hour'));
  end if;
  -- O grupo, travado para leitura em ordem de id (BD-04), conferido de novo depois da trava.
  select array_agg(x.id order by x.id) into v_grupo
    from (select d.id from public.redemptions d
           where d.user_id = v_red.user_id and d.status = 'solicitado' and private.na_logistica(d.origem, d.confirmado_em)
             and d.entrega = v_red.entrega and d.endereco_hash is not distinct from v_red.endereco_hash
           order by d.id
             for share) x;
  if v_grupo is null or not p_id = any (v_grupo) then
    raise exception 'not_in_review';
  end if;
  -- Relido depois da trava: o endereço e o celular devolvidos são os da versão que a D30 guarda abaixo (uma troca
  -- entre a primeira leitura e a trava não passa sem ser vista).
  select * into v_red from public.redemptions d where d.id = p_id;
  -- D30: um `endereco_visto` por brinde do grupo, com a versão vista (o último `dados_atualizados` ou `solicitado`),
  -- que a confirmação confere.
  perform private.audit(p_user_id, 'endereco_visto', 'redemptions', g.id::text, jsonb_build_object('versao', g.versao))
     from (select x.id, coalesce((select max(e.id) from public.redemption_events e
                                   where e.redemption_id = x.id and e.status in ('dados_atualizados', 'solicitado')), 0) as versao
             from unnest(v_grupo) as x (id)) g
    order by g.id;

  return (
    select jsonb_build_object(
      'ok', true,
      'id', v_red.id,
      'participante', jsonb_build_object(
        'id', p.id, 'nome', p.nome, 'cpf_enc', p.cpf_enc, 'situacao', p.status,
        'email', (select u.email from auth.users u where u.id = p.id),
        'conta_dias', (now()::date - p.created_at::date),
        'acumulado', private.acumulado_do_participante(p.id),
        'cupons_aprovados', (select count(*) from public.receipts q where q.user_id = p.id and q.status = 'aprovado')),
      'endereco_enc', v_red.endereco_enc,
      'telefone_enc', coalesce(v_red.telefone_enc, p.telefone_enc),
      'enderecos_outras_contas', (select count(distinct o.user_id) from public.redemptions o
                                   where o.endereco_hash = v_red.endereco_hash and o.user_id <> v_red.user_id),
      'brindes', (select jsonb_agg(jsonb_build_object(
                           'id', d.id, 'protocolo', d.protocolo, 'status', d.status, 'pontos', d.pontos,
                           'premio', jsonb_build_object('nome', w.nome, 'modelo', w.modelo),
                           'confirmado_em', d.confirmado_em, 'prazo_postagem_ate', d.prazo_postagem_ate,
                           'atrasado', private.postagem_atrasada(d.status, d.prazo_postagem_ate),
                           'dados_atualizados_em', (select max(e.at) from public.redemption_events e
                                                     where e.redemption_id = d.id and e.status = 'dados_atualizados'
                                                       and e.at >= coalesce(d.confirmado_em, '-infinity'::timestamptz)))
                           order by d.pontos, d.id)
                    from public.redemptions d
                    join public.reward_products w on w.id = d.reward_product_id
                   where d.id = any (v_grupo)),
      'outros_brindes', (select coalesce(jsonb_agg(jsonb_build_object(
                                  'id', o.id, 'protocolo', o.protocolo, 'modelo', w.modelo, 'status', o.status,
                                  'prazo_postagem_ate', o.prazo_postagem_ate)
                                  order by o.prazo_postagem_ate nulls last, o.id), '[]'::jsonb)
                           from public.redemptions o
                           join public.reward_products w on w.id = o.reward_product_id
                          where o.user_id = v_red.user_id and not o.id = any (v_grupo)
                            and o.status in ('solicitado', 'aprovado', 'separado', 'enviado')
                            and private.na_logistica(o.origem, o.confirmado_em)))
      from public.profiles p where p.id = v_red.user_id);
end
$$;

-- =====================================================================================================================
-- Confirmar e devolver o grupo
-- =====================================================================================================================

-- Os ids do grupo, conferidos antes das travas: de 1 a 20, sem repetição, todos existentes e do mesmo dono. Devolve o
-- dono. Depois das travas, quem chama confere a situação e o endereço (`private.grupo_conferivel`).
create function private.dono_do_grupo(p_ids bigint[])
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_n      integer := coalesce(cardinality(p_ids), 0);
  v_unicos integer;
  v_achados integer;
  v_donos  integer;
  v_dono   uuid;
begin
  select count(distinct x) into v_unicos from unnest(p_ids) as x where x is not null;
  if v_n not between 1 and 20 or v_unicos <> v_n then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select count(*), count(distinct d.user_id), min(d.user_id::text)::uuid into v_achados, v_donos, v_dono
    from public.redemptions d where d.id = any (p_ids);
  if v_achados <> v_n then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  if v_donos <> 1 then
    raise exception 'redemptions_not_grouped' using errcode = '22023';
  end if;
  return v_dono;
end
$$;

-- O conflito de interesse de cada dono dos ids (antes da recusa por dono diferente): toda tentativa com conta ligada
-- vira alerta à gestão, como na conferência de um brinde. Devolve a primeira recusa, ou nulo.
create function private.conflito_do_grupo(p_staff uuid, p_ids bigint[], p_etapa text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_dono record;
  v_conf jsonb;
  v_primeira jsonb;
begin
  for v_dono in select d.user_id, min(d.id) as id from public.redemptions d where d.id = any (p_ids)
                 group by d.user_id order by min(d.id) loop
    v_conf := private.barrar_conflito_resgate(p_staff, v_dono.id, v_dono.user_id, p_etapa);
    v_primeira := coalesce(v_primeira, v_conf);
  end loop;
  return v_primeira;
end
$$;

-- Depois das travas: todos em conferência (`not_in_review`) e no mesmo envio (mesmo tipo de entrega e mesmo endereço).
create function private.grupo_conferivel(p_ids bigint[])
returns void
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.redemptions d where d.id = any (p_ids) and d.status <> 'solicitado') then
    raise exception 'not_in_review';
  end if;
  if (select count(*) from (select distinct d.entrega, d.endereco_hash
                              from public.redemptions d where d.id = any (p_ids)) x) <> 1 then
    raise exception 'redemptions_not_grouped' using errcode = '22023';
  end if;
end
$$;

create function public.release_redemptions(p_user_id uuid, p_session_id uuid, p_ids bigint[])
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_dono       uuid;
  v_conf       jsonb;
  v_ids        bigint[];
  v_protocolos text;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor', 'gestao', 'logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_conf := private.conflito_do_grupo(p_user_id, p_ids, 'confirmar');
  if v_conf is not null then
    return v_conf;
  end if;
  v_dono := private.dono_do_grupo(p_ids);
  v_ids := (select array_agg(x order by x) from unnest(p_ids) as x);
  perform private.dono_liberado(v_dono);
  perform 1 from public.redemptions d where d.id = any (v_ids) order by d.id for update;
  perform private.grupo_conferivel(v_ids);
  -- D30 (perfil_editavel e regulamento_vs3), para cada brinde: o titular trocou o endereço ou o celular, ou o pedido
  -- foi liberado de novo, depois da última abertura de quem confirma.
  if exists (select 1 from unnest(v_ids) as x (id)
              where exists (select 1 from public.redemption_events e
                             where e.redemption_id = x.id and e.status in ('dados_atualizados', 'solicitado')
                               and e.id > coalesce((select (a.dados ->> 'versao')::bigint from public.audit_log a
                                                     where a.entidade = 'redemptions' and a.entidade_id = x.id::text
                                                       and a.acao = 'endereco_visto' and a.actor = p_user_id
                                                     order by a.id desc limit 1), 0))) then
    raise exception 'redemption_changed';
  end if;

  update public.redemptions d set status = 'aprovado', updated_at = now() where d.id = any (v_ids);
  insert into public.redemption_events (redemption_id, user_id, status, por)
  select x, v_dono, 'aprovado', p_user_id from unnest(v_ids) as x order by x;
  perform private.audit(p_user_id, 'resgate_conferido', 'redemptions', x::text,
                        jsonb_build_object('de', 'solicitado', 'para', 'aprovado'))
     from unnest(v_ids) as x
    order by x;
  select string_agg(d.protocolo, ', ' order by d.id) into v_protocolos from public.redemptions d where d.id = any (v_ids);
  perform private.notify(v_dono, 'resgate_aprovado',
                         case when cardinality(v_ids) = 1 then 'Seu brinde foi conferido'
                              else 'Seus ' || cardinality(v_ids) || ' brindes foram conferidos' end,
                         v_protocolos);
  return jsonb_build_object('ok', true, 'ids', to_jsonb(v_ids), 'status', 'aprovado');
end
$$;

create function public.return_redemptions(p_user_id uuid, p_session_id uuid, p_ids bigint[], p_texto text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_texto  text := regexp_replace(btrim(coalesce(p_texto, '')), '\s+', ' ', 'g');
  v_dono   uuid;
  v_conf   jsonb;
  v_ids    bigint[];
  v_nomes  text;
  v_sufixo text;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor', 'gestao', 'logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if char_length(v_texto) not between 10 and 400 or v_texto ~ '[[:cntrl:]]' then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  v_conf := private.conflito_do_grupo(p_user_id, p_ids, 'devolver');
  if v_conf is not null then
    return v_conf;
  end if;
  v_dono := private.dono_do_grupo(p_ids);
  v_ids := (select array_agg(x order by x) from unnest(p_ids) as x);
  perform 1 from public.redemptions d where d.id = any (v_ids) order by d.id for update;
  perform private.grupo_conferivel(v_ids);
  if exists (select 1 from public.redemptions d where d.id = any (v_ids) and d.origem <> 'faixa') then
    raise exception 'not_in_review';
  end if;

  update public.redemptions d
     set status = 'disponivel', endereco_enc = null, endereco_hash = null, telefone_enc = null, confirmado_em = null,
         prazo_postagem_ate = null, correcao_pedida = v_texto, correcao_pedida_em = now(), updated_at = now()
   where d.id = any (v_ids);
  insert into public.redemption_events (redemption_id, user_id, status, por)
  select x, v_dono, 'disponivel', p_user_id from unnest(v_ids) as x order by x;
  perform private.audit(p_user_id, 'resgate_devolvido', 'redemptions', x::text,
                        jsonb_build_object('de', 'solicitado', 'para', 'disponivel'))
     from unnest(v_ids) as x
    order by x;
  -- Um aviso só: os brindes (pelo nome), o texto e o que fazer (no limite de 500 caracteres do aviso). Com nomes que
  -- não cabem ao lado do texto (até 400), "N brindes": o corte fica só no texto, como no aviso de um brinde.
  select string_agg(distinct w.nome, ', ' order by w.nome) into v_nomes
    from public.redemptions d join public.reward_products w on w.id = d.reward_product_id
   where d.id = any (v_ids);
  if cardinality(v_ids) > 1 and char_length(v_nomes) > 80 then
    v_nomes := cardinality(v_ids) || ' brindes';
  end if;
  v_sufixo := case when cardinality(v_ids) = 1
                   then ' Corrija no Perfil: o brinde volta para a conferência quando o perfil for salvo.'
                   else ' Corrija no Perfil: os brindes voltam para a conferência quando o perfil for salvo.' end;
  perform private.notify(v_dono, 'resgate_status',
                         case when cardinality(v_ids) = 1 then 'Corrija os dados de entrega do seu brinde'
                              else 'Corrija os dados de entrega dos seus brindes' end,
                         left(v_nomes || ' · ' || v_texto, greatest(500 - char_length(v_sufixo), 0)) || v_sufixo);
  return jsonb_build_object('ok', true, 'ids', to_jsonb(v_ids), 'status', 'disponivel');
end
$$;

-- D34: só o servidor (service_role) chama; as auxiliares de private, ninguém de fora.
revoke all on function public.redemptions_for_review_by_person(uuid, uuid, bigint, integer) from public, anon, authenticated;
revoke all on function public.redemption_review_person(uuid, uuid, bigint) from public, anon, authenticated;
revoke all on function public.release_redemptions(uuid, uuid, bigint[]) from public, anon, authenticated;
revoke all on function public.return_redemptions(uuid, uuid, bigint[], text) from public, anon, authenticated;
revoke all on function private.dono_do_grupo(bigint[]) from public, anon, authenticated;
revoke all on function private.grupo_conferivel(bigint[]) from public, anon, authenticated;
revoke all on function private.conflito_do_grupo(uuid, bigint[], text) from public, anon, authenticated;
grant execute on function public.redemptions_for_review_by_person(uuid, uuid, bigint, integer) to service_role;
grant execute on function public.redemption_review_person(uuid, uuid, bigint) to service_role;
grant execute on function public.release_redemptions(uuid, uuid, bigint[]) to service_role;
grant execute on function public.return_redemptions(uuid, uuid, bigint[], text) to service_role;
