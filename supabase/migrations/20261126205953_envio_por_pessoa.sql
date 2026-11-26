-- envio_por_pessoa (S-22, P-346, 26/11/2026, pedido da Baly com as decisões do responsável): um envio só por pessoa em
-- Entregas. A lista tem uma linha por grupo (os brindes do mesmo dono, na mesma situação, com a mesma entrega, o mesmo
-- endereço e o mesmo rastreio); o detalhe mostra o envio do brinde (em preparo: os `aprovado` e `separado` do mesmo
-- dono, entrega e endereço; enviado: os do mesmo dono com o mesmo rastreio); separar, enviar (um código e um link) e
-- marcar como entregue valem para o envio inteiro, tudo ou nada, com um aviso só ao participante e, no envio, um
-- e-mail só com a lista dos brindes. Cancelar, "não entregue", reenviar e corrigir o rastreio continuam um a um.
--
-- Funções novas, D34: `security definer`, `search_path = ''`, executáveis só por `service_role`, conferem a sessão e o
-- papel no banco. As de um brinde só continuam (a CLI, os desfechos e o site até o `aplicar`). As regras do avanço são
-- as do `advance_redemption` (dono liberado, situação, código e link na entrega em casa, modelo com saldo na separação
-- dos ioiôs, contadores de entregue do prêmio e do fardo), para o grupo. Travas (BD-04): os pedidos, por id, em ordem;
-- depois os modelos, por id; depois os prêmios e o fardo (na entrega).

-- =====================================================================================================================
-- 1. A lista por envio
-- =====================================================================================================================
create function public.redemptions_for_logistics_by_shipment(p_user_id uuid, p_session_id uuid, p_status text,
                                                             p_protocolo text, p_cursor bigint, p_limite integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 20), 1), 200);
  v_asc    boolean := coalesce(p_status in ('aprovado', 'separado', 'enviado'), false);
  v_id     bigint;
  v_itens  jsonb;
  v_total  integer;
begin
  if not private.papel(p_user_id, p_session_id, 'logistica', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if (p_status is not null and p_status not in ('aprovado', 'separado', 'enviado', 'entregue', 'nao_entregue', 'cancelado'))
     or (p_protocolo is not null and p_protocolo !~ '^BALY-2026-[0-9]{6,12}$') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  v_id := case when p_protocolo is null then null else substr(p_protocolo, 11)::bigint end;

  -- A página anda pela cabeça de cada grupo (o brinde de menor id), no índice (status, id): não agrega a tabela.
  with cabecas as (
    select d.id, d.user_id, d.status, d.entrega, d.endereco_hash, d.rastreio
      from public.redemptions d
     where private.na_logistica(d.origem, d.confirmado_em) and d.status <> 'solicitado'
       and (p_status is null or d.status = p_status)
       and (p_cursor is null or (v_asc and d.id > p_cursor) or (not v_asc and d.id < p_cursor))
       and not exists (select 1 from public.redemptions o
                        where o.user_id = d.user_id and o.status = d.status and o.id < d.id
                          and o.entrega = d.entrega and o.endereco_hash is not distinct from d.endereco_hash
                          and o.rastreio is not distinct from d.rastreio
                          and private.na_logistica(o.origem, o.confirmado_em))
       and (v_id is null or exists (select 1 from public.redemptions b
                                     where b.id = v_id and b.user_id = d.user_id and b.status = d.status
                                       and b.entrega = d.entrega and b.endereco_hash is not distinct from d.endereco_hash
                                       and b.rastreio is not distinct from d.rastreio
                                       and private.na_logistica(b.origem, b.confirmado_em)))
     order by case when v_asc then d.id end, d.id desc
     limit v_limite)
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'participante', p.nome, 'status', c.status, 'rastreio', c.rastreio, 'brindes', g.brindes,
           'em', g.em, 'origem', g.origem, 'confirmado_em', g.confirmado_em, 'prazo_postagem_ate', g.prazo,
           'atrasado', g.atrasado, 'abertos_da_pessoa', private.brindes_abertos(c.user_id))
           order by case when v_asc then c.id end, c.id desc), '[]'::jsonb),
         count(*)
    into v_itens, v_total
    from cabecas c
    join public.profiles p on p.id = c.user_id
   cross join lateral (
     select jsonb_agg(jsonb_build_object('id', m.id, 'protocolo', m.protocolo, 'modelo', w.modelo, 'pontos', m.pontos)
                      order by m.pontos, m.id) as brindes,
            min(m.created_at) as em, min(m.origem) as origem, min(m.confirmado_em) as confirmado_em,
            min(m.prazo_postagem_ate) as prazo, bool_or(private.postagem_atrasada(m.status, m.prazo_postagem_ate)) as atrasado
       from public.redemptions m
       join public.reward_products w on w.id = m.reward_product_id
      where m.user_id = c.user_id and m.status = c.status and m.entrega = c.entrega
        and m.endereco_hash is not distinct from c.endereco_hash and m.rastreio is not distinct from c.rastreio
        and private.na_logistica(m.origem, m.confirmado_em)) g;
  return jsonb_build_object(
    'itens', v_itens,
    'proximo', case when v_total = v_limite then (v_itens -> (v_total - 1) ->> 'id')::bigint end);
end
$$;

-- =====================================================================================================================
-- 2. O envio de um brinde (sem endereço: o endereço é o do detalhe, auditado)
-- =====================================================================================================================
create function public.shipment_for_logistics(p_user_id uuid, p_session_id uuid, p_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_red public.redemptions;
  v_ids bigint[];
begin
  if not private.papel(p_user_id, p_session_id, 'logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_red from public.redemptions d
   where d.id = p_id and private.na_logistica(d.origem, d.confirmado_em) and d.status <> 'solicitado';
  if not found then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  -- Em preparo: os aprovados e separados do mesmo dono, entrega e endereço; enviado: os do mesmo dono, entrega,
  -- endereço e rastreio (o mesmo grupo da lista e da entrega no avanço).
  select array_agg(m.id order by m.id) into v_ids
    from public.redemptions m
   where m.user_id = v_red.user_id and private.na_logistica(m.origem, m.confirmado_em)
     and case when v_red.status in ('aprovado', 'separado')
              then m.status in ('aprovado', 'separado') and m.entrega = v_red.entrega
                   and m.endereco_hash is not distinct from v_red.endereco_hash
              when v_red.status = 'enviado'
              then m.status = 'enviado' and m.entrega = v_red.entrega
                   and m.endereco_hash is not distinct from v_red.endereco_hash
                   and m.rastreio is not distinct from v_red.rastreio
              else m.id = v_red.id end;
  return jsonb_build_object(
    'ok', true,
    'id', p_id,
    'brindes', (select jsonb_agg(jsonb_build_object(
                         'id', d.id, 'protocolo', d.protocolo, 'status', d.status, 'pontos', d.pontos,
                         'entrega', d.entrega, 'premio', jsonb_build_object('nome', w.nome, 'modelo', w.modelo),
                         'por_modelo', w.por_modelo,
                         'modelo_escolhido', (select jsonb_build_object('id', mo.id, 'nome', mo.nome)
                                                from private.reward_models mo where mo.id = d.reward_model_id),
                         'rastreio', d.rastreio, 'rastreio_url', d.rastreio_url,
                         'confirmado_em', d.confirmado_em, 'prazo_postagem_ate', d.prazo_postagem_ate,
                         'atrasado', private.postagem_atrasada(d.status, d.prazo_postagem_ate))
                         order by d.pontos, d.id)
                  from public.redemptions d
                  join public.reward_products w on w.id = d.reward_product_id
                 where d.id = any (v_ids)),
    'modelos_disponiveis', case when exists (select 1 from public.redemptions d
                                               join public.reward_products w on w.id = d.reward_product_id
                                              where d.id = any (v_ids) and d.status = 'aprovado' and w.por_modelo)
                                then (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'nome', m.nome,
                                                                                   'disponivel', m.disponivel)
                                                                order by m.ordem, m.id), '[]'::jsonb)
                                        from private.reward_models m where m.ativo and m.disponivel > 0)
                                else '[]'::jsonb end);
end
$$;

-- =====================================================================================================================
-- 3. O aviso e o e-mail do envio com vários brindes
-- =====================================================================================================================

-- A lista `junto` do e-mail `brinde_enviado` (os outros brindes do envio, além do de `protocolo` e `nome`).
create function private.junto_do_envio_valido(p_junto jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_junto is null
      or (jsonb_typeof(p_junto) = 'array' and jsonb_array_length(p_junto) between 1 and 19
          and not exists (
            select 1 from jsonb_array_elements(p_junto) as e (item)
             where case when jsonb_typeof(e.item) <> 'object' then true
                        else exists (select 1 from jsonb_object_keys(e.item) as k (chave)
                                      where k.chave not in ('protocolo', 'nome'))
                             or coalesce(e.item ->> 'protocolo', '') !~ '^BALY-2026-[0-9]{6,12}$'
                             or char_length(coalesce(e.item ->> 'nome', '')) not between 1 and 200 end));
$$;

-- Troca um trecho da definição vigente de uma função, conferindo que ele aparece exatamente uma vez. Só desta migração.
create function private.s22_trocar(p_funcao regprocedure, p_de text, p_para text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_def text := pg_get_functiondef(p_funcao);
  v_n   integer := (char_length(v_def) - char_length(replace(v_def, p_de, ''))) / char_length(p_de);
begin
  if v_n <> 1 then
    raise exception 'envio_por_pessoa: % tem % ocorrência(s) do trecho (esperada 1): %', p_funcao, v_n, left(p_de, 80);
  end if;
  execute replace(v_def, p_de, p_para);
end
$$;

select private.s22_trocar('private.email_saida_dados_validos(text, jsonb)'::regprocedure,
  $t$where k.chave not in ('protocolo', 'nome', 'rastreio', 'link', 'corrigido'))$t$,
  $t$where k.chave not in ('protocolo', 'nome', 'rastreio', 'link', 'corrigido', 'junto'))$t$);
select private.s22_trocar('private.email_saida_dados_validos(text, jsonb)'::regprocedure,
  $t$       and jsonb_typeof(p_dados -> 'corrigido') is not distinct from 'boolean';$t$,
  $t$       and jsonb_typeof(p_dados -> 'corrigido') is not distinct from 'boolean'
       -- S-22: o envio com vários brindes lista os outros em `junto`.
       and private.junto_do_envio_valido(p_dados -> 'junto');$t$);
drop function private.s22_trocar(regprocedure, text, text);

-- O envio com vários brindes: um aviso (com o link) e um e-mail com a lista. `p_ids` em ordem; o primeiro vai em
-- `protocolo` e `nome`, os outros em `junto`.
create function private.avisar_envio_grupo(p_dono uuid, p_ids bigint[])
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_primeiro   public.redemptions;
  v_nome       text;
  v_protocolos text;
  v_junto      jsonb;
begin
  select * into v_primeiro from public.redemptions d where d.id = p_ids[1];
  select w.nome into v_nome from public.reward_products w where w.id = v_primeiro.reward_product_id;
  select string_agg(d.protocolo, ', ' order by d.id) into v_protocolos from public.redemptions d where d.id = any (p_ids);
  select jsonb_agg(jsonb_build_object('protocolo', d.protocolo, 'nome', w.nome) order by d.id) into v_junto
    from public.redemptions d
    join public.reward_products w on w.id = d.reward_product_id
   where d.id = any (p_ids) and d.id <> v_primeiro.id;
  insert into public.notifications (user_id, tipo, titulo, texto, link)
  values (p_dono, 'resgate_enviado', 'Seus ' || cardinality(p_ids) || ' brindes foram enviados',
          v_protocolos || ' · ' || v_primeiro.rastreio, v_primeiro.rastreio_url);
  insert into private.email_saida (user_id, modelo, dados)
  values (p_dono, 'brinde_enviado',
          jsonb_build_object('protocolo', v_primeiro.protocolo, 'nome', v_nome, 'rastreio', v_primeiro.rastreio,
                             'link', v_primeiro.rastreio_url, 'corrigido', false, 'junto', v_junto));
end
$$;

-- =====================================================================================================================
-- 4. Avançar o envio
-- =====================================================================================================================
create function public.advance_redemptions(p_user_id uuid, p_session_id uuid, p_ids bigint[], p_para text,
                                           p_rastreio text default null, p_rastreio_url text default null,
                                           p_modelos jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_rastreio   text := nullif(btrim(p_rastreio), '');
  v_url        text := nullif(btrim(p_rastreio_url), '');
  v_modelos    jsonb := coalesce(p_modelos, '{}'::jsonb);
  v_antes      text;
  v_dono       uuid;
  v_ids        bigint[];
  v_n          integer;
  v_entrega    text;
  v_conta      record;
  v_protocolos text;
  v_final      public.redemptions;
begin
  if not private.papel(p_user_id, p_session_id, 'logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_antes := case p_para when 'separado' then 'aprovado' when 'enviado' then 'separado' when 'entregue' then 'enviado' end;
  if v_antes is null or jsonb_typeof(v_modelos) <> 'object'
     or (p_para <> 'separado' and v_modelos <> '{}'::jsonb)
     or (p_para <> 'enviado' and (v_rastreio is not null or v_url is not null))
     or (v_rastreio is not null and char_length(v_rastreio) not between 3 and 60) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if v_url is not null and not private.link_de_rastreio_valido(v_url) then
    raise exception 'tracking_link_invalid' using errcode = '22023';
  end if;
  v_dono := private.dono_do_grupo(p_ids);
  v_ids := (select array_agg(x order by x) from unnest(p_ids) as x);
  v_n := cardinality(v_ids);
  perform private.dono_liberado(v_dono);
  perform 1 from public.redemptions d where d.id = any (v_ids) order by d.id for update;
  -- Depois da trava: todos na situação anterior, no mesmo envio (entrega e endereço; na entrega, o mesmo rastreio).
  if exists (select 1 from public.redemptions d where d.id = any (v_ids) and d.status = 'solicitado') then
    raise exception 'not_released';
  end if;
  -- A situação mudou desde que a tela abriu (outra aba, outra pessoa, um cancelamento): abrir de novo.
  if exists (select 1 from public.redemptions d
              where d.id = any (v_ids) and (d.status <> v_antes or not private.na_logistica(d.origem, d.confirmado_em))) then
    raise exception 'shipment_changed';
  end if;
  if (select count(*) from (select distinct d.entrega, d.endereco_hash,
                                            case when p_para = 'entregue' then d.rastreio end
                              from public.redemptions d where d.id = any (v_ids)) x) <> 1 then
    raise exception 'redemptions_not_grouped' using errcode = '22023';
  end if;
  select d.entrega into v_entrega from public.redemptions d where d.id = v_ids[1];
  -- S-16: para enviar à casa do participante, o código e o link da transportadora (os mesmos para o envio todo).
  if p_para = 'enviado' and v_entrega = 'casa' and v_rastreio is null then
    raise exception 'tracking_required' using errcode = '22023';
  end if;
  if p_para = 'enviado' and v_entrega = 'casa' and v_url is null then
    raise exception 'tracking_link_required' using errcode = '22023';
  end if;

  -- S-13: na separação, o modelo de cada ioiô (`p_modelos`: id do pedido → id do modelo), com saldo para todos os do
  -- mesmo modelo; nenhum modelo para os outros brindes nem para pedido de fora do envio.
  if p_para = 'separado' then
    if exists (select 1 from jsonb_each(v_modelos) as e (chave, valor)
                where e.chave !~ '^[1-9][0-9]{0,17}$' or not e.chave::bigint = any (v_ids)
                   or jsonb_typeof(e.valor) <> 'number' or (e.valor #>> '{}') !~ '^[1-9][0-9]{0,17}$') then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    if exists (select 1 from public.redemptions d join public.reward_products w on w.id = d.reward_product_id
                where d.id = any (v_ids) and w.por_modelo and not v_modelos ? d.id::text) then
      raise exception 'model_required' using errcode = '22023';
    end if;
    if exists (select 1 from public.redemptions d join public.reward_products w on w.id = d.reward_product_id
                where d.id = any (v_ids) and not w.por_modelo and v_modelos ? d.id::text) then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    for v_conta in select (e.valor #>> '{}')::bigint as modelo, count(*)::integer as n
                     from jsonb_each(v_modelos) as e (chave, valor)
                    group by 1
                    order by 1 loop
      perform 1 from private.reward_models m where m.id = v_conta.modelo for update;
      if not exists (select 1 from private.reward_models m where m.id = v_conta.modelo and m.ativo) then
        raise exception 'model_not_found' using errcode = 'P0002';
      end if;
      if (select m.disponivel from private.reward_models m where m.id = v_conta.modelo) < v_conta.n then
        raise exception 'model_out_of_stock';
      end if;
      update private.reward_models m set separado = m.separado + v_conta.n where m.id = v_conta.modelo;
    end loop;
  end if;

  update public.redemptions d
     set status = p_para,
         rastreio = case when p_para = 'enviado' then coalesce(v_rastreio, d.rastreio) else d.rastreio end,
         rastreio_url = case when p_para = 'enviado' then coalesce(v_url, d.rastreio_url) else d.rastreio_url end,
         reward_model_id = case when v_modelos ? d.id::text then (v_modelos ->> d.id::text)::bigint
                                else d.reward_model_id end,
         updated_at = now()
   where d.id = any (v_ids);
  if p_para = 'entregue' then
    perform 1 from public.reward_products w
     where w.id in (select d.reward_product_id from public.redemptions d where d.id = any (v_ids))
     order by w.id
       for update;
    perform 1 from private.reward_parts p
     where p.id in (select w.peca_id from public.redemptions d
                      join public.reward_products w on w.id = d.reward_product_id where d.id = any (v_ids))
     order by p.id
       for update;
    update public.reward_products w set entregue = w.entregue + x.n
      from (select d.reward_product_id, count(*)::integer as n from public.redemptions d
             where d.id = any (v_ids) group by 1) x
     where w.id = x.reward_product_id;
    -- S-15: a peça comum (o fardo) também.
    update private.reward_parts p set entregue = p.entregue + x.n
      from (select w.peca_id, count(*)::integer as n from public.redemptions d
              join public.reward_products w on w.id = d.reward_product_id
             where d.id = any (v_ids) and w.peca_id is not null group by 1) x
     where p.id = x.peca_id;
  end if;
  insert into public.redemption_events (redemption_id, user_id, status, por)
  select x, v_dono, p_para, p_user_id from unnest(v_ids) as x order by x;
  perform private.audit(p_user_id, 'resgate_avancado', 'redemptions', d.id::text,
                        jsonb_build_object('de', v_antes, 'para', p_para)
                        || case when v_modelos ? d.id::text then jsonb_build_object('modelo', m.nome) else '{}'::jsonb end)
     from public.redemptions d
     left join private.reward_models m on m.id = d.reward_model_id
    where d.id = any (v_ids)
    order by d.id;

  -- Um aviso só (no envio à casa, com o link; com vários brindes, também um e-mail só com a lista).
  select * into v_final from public.redemptions d where d.id = v_ids[1];
  select string_agg(d.protocolo, ', ' order by d.id) into v_protocolos from public.redemptions d where d.id = any (v_ids);
  if p_para = 'enviado' and v_final.rastreio is not null and v_final.rastreio_url is not null then
    if v_n = 1 then
      perform private.avisar_envio(v_dono, v_ids[1], false);
    else
      perform private.avisar_envio_grupo(v_dono, v_ids);
    end if;
  else
    perform private.notify(v_dono, 'resgate_' || p_para,
                           case p_para
                             when 'separado' then case when v_n = 1 then 'Seu brinde está sendo separado'
                                                       else 'Seus ' || v_n || ' brindes estão sendo separados' end
                             when 'enviado' then case when v_n = 1 then 'Seu brinde foi enviado'
                                                      else 'Seus ' || v_n || ' brindes foram enviados' end
                             else case when v_n = 1 then 'Seu brinde foi entregue'
                                       else 'Seus ' || v_n || ' brindes foram entregues' end end,
                           v_protocolos || coalesce(' · ' || v_final.rastreio, ''));
  end if;
  return jsonb_build_object('ok', true, 'ids', to_jsonb(v_ids), 'status', p_para, 'rastreio', v_final.rastreio,
                            'rastreio_url', v_final.rastreio_url);
end
$$;

-- D34: só o servidor (service_role) chama; as auxiliares de private, ninguém de fora.
revoke all on function public.redemptions_for_logistics_by_shipment(uuid, uuid, text, text, bigint, integer)
  from public, anon, authenticated;
revoke all on function public.shipment_for_logistics(uuid, uuid, bigint) from public, anon, authenticated;
revoke all on function public.advance_redemptions(uuid, uuid, bigint[], text, text, text, jsonb)
  from public, anon, authenticated;
revoke all on function private.junto_do_envio_valido(jsonb) from public, anon, authenticated;
revoke all on function private.avisar_envio_grupo(uuid, bigint[]) from public, anon, authenticated;
grant execute on function public.redemptions_for_logistics_by_shipment(uuid, uuid, text, text, bigint, integer) to service_role;
grant execute on function public.shipment_for_logistics(uuid, uuid, bigint) to service_role;
grant execute on function public.advance_redemptions(uuid, uuid, bigint[], text, text, text, jsonb) to service_role;
