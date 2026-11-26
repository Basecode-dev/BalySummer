-- rastreio_link (25/11/2026, spec S-16; P-340, pedido urgente da Baly): o código e o link de rastreio chegam ao
-- participante no sino (com o link) e por e-mail. Decisões do responsável (25/11):
--
--   1. Código e link obrigatórios para marcar como enviado (entrega em casa).
--   2. O link aceita qualquer endereço que comece com https:// (até 300 caracteres).
--   3. A logística corrige os dois enquanto o brinde está enviado; o participante recebe outro aviso e outro e-mail.
--   4. No reenvio (9.10), o código e o link voltam a ser pedidos (e avisam de novo).
--   5. Nada retroativo: os já enviados recebem o link pela correção.
--   6. Um e-mail por envio, pela fila que já existe (private.email_saida).
--
-- O link é digitado pela equipe e vai por e-mail: só https://, sem espaço, controle, aspas, < > nem barra invertida.
-- As funções que já existem e só ganham um trecho são alteradas pela troca do texto da definição vigente, conferindo
-- que o trecho aparece uma vez só (como a fardo_comum); a `advance_redemption`, que muda de assinatura, é recriada.
set lock_timeout = '5s';

-- =====================================================================================================================
-- 1. O formato do link e as colunas
-- =====================================================================================================================
create function private.link_de_rastreio_valido(p_link text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(char_length(p_link) <= 300
                  and p_link ~ '^https://[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+(:[0-9]{1,5})?([/?#][^[:space:][:cntrl:]"<>\\]*)?$',
                  false);
$$;
comment on function private.link_de_rastreio_valido(text) is
  'Link de rastreio (S-16): https://, domínio, porta opcional e caminho sem espaço, controle, aspas, < > nem \\; até 300.';

alter table public.redemptions add column rastreio_url text
  constraint redemptions_rastreio_url_valido check (rastreio_url is null or private.link_de_rastreio_valido(rastreio_url));
comment on column public.redemptions.rastreio_url is
  'Link da página de rastreio da transportadora (S-16), informado pela logística com o código. Fora do GRANT.';

alter table public.notifications add column link text
  constraint notifications_link_valido check (link is null or private.link_de_rastreio_valido(link));
comment on column public.notifications.link is
  'Link do aviso (S-16: a página de rastreio do brinde enviado). O sino mostra "Acompanhar entrega".';

-- =====================================================================================================================
-- 2. O aviso do envio: sino com o link e e-mail na fila
-- =====================================================================================================================
create function private.avisar_envio(p_dono uuid, p_id bigint, p_corrigido boolean)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_red  public.redemptions;
  v_nome text;
begin
  select * into v_red from public.redemptions d where d.id = p_id;
  select w.nome into v_nome from public.reward_products w where w.id = v_red.reward_product_id;
  insert into public.notifications (user_id, tipo, titulo, texto, link)
  values (p_dono,
          case when p_corrigido then 'resgate_rastreio' else 'resgate_enviado' end,
          case when p_corrigido then 'Rastreio do seu brinde atualizado' else 'Seu brinde foi enviado' end,
          v_red.protocolo || ' · ' || v_red.rastreio,
          v_red.rastreio_url);
  insert into private.email_saida (user_id, modelo, dados)
  values (p_dono, 'brinde_enviado',
          jsonb_build_object('protocolo', v_red.protocolo, 'nome', v_nome, 'rastreio', v_red.rastreio,
                             'link', v_red.rastreio_url, 'corrigido', p_corrigido));
end
$$;

-- Troca um trecho da definição vigente de uma função, conferindo que ele aparece exatamente uma vez. Só desta migração.
create function private.s16_trocar(p_funcao regprocedure, p_de text, p_para text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_def text := pg_get_functiondef(p_funcao);
  v_n   integer := (char_length(v_def) - char_length(replace(v_def, p_de, ''))) / char_length(p_de);
begin
  if v_n <> 1 then
    raise exception 'rastreio_link: % tem % ocorrência(s) do trecho (esperada 1): %', p_funcao, v_n, left(p_de, 80);
  end if;
  execute replace(v_def, p_de, p_para);
end
$$;

-- A fila aceita o e-mail do envio: protocolo, nome do brinde, código, link e se é correção.
select private.s16_trocar('private.email_saida_dados_validos(text, jsonb)'::regprocedure,
  $t$  -- O modelo antigo `resgate_confirmado` continua aceito$t$,
  $t$  -- S-16: brinde enviado (ou rastreio corrigido).
  if p_modelo = 'brinde_enviado' then
    return not exists (select 1 from jsonb_object_keys(p_dados) as k (chave)
                        where k.chave not in ('protocolo', 'nome', 'rastreio', 'link', 'corrigido'))
       and coalesce(p_dados ->> 'protocolo', '') ~ '^BALY-2026-[0-9]{6,12}$'
       and char_length(coalesce(p_dados ->> 'nome', '')) between 1 and 200
       and char_length(coalesce(p_dados ->> 'rastreio', '')) between 3 and 60
       and private.link_de_rastreio_valido(p_dados ->> 'link')
       and jsonb_typeof(p_dados -> 'corrigido') is not distinct from 'boolean';
  end if;
  -- O modelo antigo `resgate_confirmado` continua aceito$t$);

-- =====================================================================================================================
-- 3. Marcar como enviado com o código e o link (a assinatura de 5 argumentos sai)
-- =====================================================================================================================
drop function public.advance_redemption(uuid, uuid, bigint, text, bigint);

create function public.advance_redemption(p_user_id uuid, p_session_id uuid, p_id bigint, p_rastreio text default null,
                                          p_modelo_id bigint default null, p_rastreio_url text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_red        public.redemptions;
  v_dono       uuid;
  v_novo       text;
  v_rastreio   text := nullif(btrim(p_rastreio), '');
  v_url        text := nullif(btrim(p_rastreio_url), '');
  -- O código e o link depois do avanço (os novos, ou os que o pedido já tinha); `v_red` fica com o estado de antes.
  v_cod_final  text;
  v_url_final  text;
  v_por_modelo boolean;
  v_modelo     private.reward_models;
begin
  if not private.papel(p_user_id, p_session_id, 'logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_rastreio is not null and char_length(v_rastreio) not between 3 and 60 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if v_url is not null and not private.link_de_rastreio_valido(v_url) then
    raise exception 'tracking_link_invalid' using errcode = '22023';
  end if;
  select d.user_id into v_dono from public.redemptions d where d.id = p_id;
  if v_dono is null then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  perform private.dono_liberado(v_dono);
  select * into v_red from public.redemptions d where d.id = p_id for update;
  v_novo := case v_red.status when 'aprovado' then 'separado' when 'separado' then 'enviado' when 'enviado' then 'entregue' end;
  if v_red.status = 'solicitado' then
    raise exception 'not_released';
  end if;
  if v_novo is null then
    raise exception 'redemption_final';
  end if;
  v_cod_final := coalesce(v_rastreio, v_red.rastreio);
  v_url_final := coalesce(v_url, v_red.rastreio_url);
  -- S-16: para enviar à casa do participante, o código e o link da transportadora.
  if v_novo = 'enviado' and v_red.entrega = 'casa' and v_cod_final is null then
    raise exception 'tracking_required' using errcode = '22023';
  end if;
  if v_novo = 'enviado' and v_red.entrega = 'casa' and v_url_final is null then
    raise exception 'tracking_link_required' using errcode = '22023';
  end if;

  -- S-13: na separação de uma faixa por modelo, o modelo é obrigatório, ativo e com saldo. Travas: perfil → resgate →
  -- modelo. Fora da separação dessas faixas, mandar modelo é entrada inválida.
  select w.por_modelo into v_por_modelo from public.reward_products w where w.id = v_red.reward_product_id;
  if v_novo = 'separado' and v_por_modelo then
    if p_modelo_id is null then
      raise exception 'model_required' using errcode = '22023';
    end if;
    select * into v_modelo from private.reward_models m where m.id = p_modelo_id for update;
    if not found or not v_modelo.ativo then
      raise exception 'model_not_found' using errcode = 'P0002';
    end if;
    if v_modelo.disponivel <= 0 then
      raise exception 'model_out_of_stock';
    end if;
    update private.reward_models m set separado = m.separado + 1 where m.id = p_modelo_id;
  elsif p_modelo_id is not null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  update public.redemptions d
     set status = v_novo, rastreio = v_cod_final, rastreio_url = v_url_final,
         reward_model_id = coalesce(v_modelo.id, d.reward_model_id), updated_at = now()
   where d.id = p_id;
  if v_novo = 'entregue' then
    update public.reward_products w set entregue = w.entregue + 1 where w.id = v_red.reward_product_id;
    -- S-15: a peça comum (o fardo) também.
    update private.reward_parts p set entregue = p.entregue + 1
     where p.id = (select w.peca_id from public.reward_products w where w.id = v_red.reward_product_id);
  end if;
  insert into public.redemption_events (redemption_id, user_id, status, por) values (p_id, v_dono, v_novo, p_user_id);
  perform private.audit(p_user_id, 'resgate_avancado', 'redemptions', p_id::text,
                        jsonb_build_object('de', v_red.status, 'para', v_novo)
                        || case when v_modelo.id is null then '{}'::jsonb
                                else jsonb_build_object('modelo', v_modelo.nome) end);
  -- S-16: o envio com código e link avisa no sino (com o link) e por e-mail; os outros avanços, como antes.
  if v_novo = 'enviado' and v_cod_final is not null and v_url_final is not null then
    perform private.avisar_envio(v_dono, p_id, false);
  else
    perform private.notify(v_dono, 'resgate_' || v_novo, case v_novo when 'separado' then 'Seu brinde está sendo separado' when 'enviado' then 'Seu brinde foi enviado' else 'Seu brinde foi entregue' end,
                           v_red.protocolo || coalesce(' · ' || v_cod_final, ''));
  end if;
  -- O modelo só vem na separação de uma faixa por modelo (a resposta dos outros avanços não muda).
  return jsonb_build_object('ok', true, 'id', p_id, 'status', v_novo, 'rastreio', v_cod_final,
                            'rastreio_url', v_url_final)
         || case when v_modelo.id is null then '{}'::jsonb
                 else jsonb_build_object('modelo', jsonb_build_object('id', v_modelo.id, 'nome', v_modelo.nome)) end;
end
$$;

-- =====================================================================================================================
-- 4. Corrigir o código e o link do brinde enviado (logística)
-- =====================================================================================================================
create function public.update_redemption_tracking(p_user_id uuid, p_session_id uuid, p_id bigint, p_rastreio text,
                                                  p_rastreio_url text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_rastreio text := nullif(btrim(p_rastreio), '');
  v_url      text := nullif(btrim(p_rastreio_url), '');
  v_red      public.redemptions;
  v_dono     uuid;
  v_conf     jsonb;
begin
  if not private.papel(p_user_id, p_session_id, 'logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_url is not null and not private.link_de_rastreio_valido(v_url) then
    raise exception 'tracking_link_invalid' using errcode = '22023';
  end if;
  if v_rastreio is not null and char_length(v_rastreio) not between 3 and 60 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if v_rastreio is null then
    raise exception 'tracking_required' using errcode = '22023';
  end if;
  if v_url is null then
    raise exception 'tracking_link_required' using errcode = '22023';
  end if;
  select d.user_id into v_dono from public.redemptions d where d.id = p_id;
  if v_dono is null then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  v_conf := private.barrar_conflito_resgate(p_user_id, p_id, v_dono, 'rastreio');
  if v_conf is not null then
    return v_conf;
  end if;
  -- Travas (BD-04): perfil (for share, em `dono_liberado`) → resgate.
  perform private.dono_liberado(v_dono);
  select * into v_red from public.redemptions d where d.id = p_id for update;
  if v_red.status <> 'enviado' then
    raise exception 'tracking_not_editable';
  end if;
  -- Os mesmos valores: nada muda e ninguém é avisado de novo (o clique repetido não manda outro e-mail).
  if v_red.rastreio is not distinct from v_rastreio and v_red.rastreio_url is not distinct from v_url then
    return jsonb_build_object('ok', true, 'id', p_id, 'protocolo', v_red.protocolo, 'status', v_red.status,
                              'rastreio', v_red.rastreio, 'rastreio_url', v_red.rastreio_url, 'alterado', false);
  end if;
  update public.redemptions d set rastreio = v_rastreio, rastreio_url = v_url, updated_at = now() where d.id = p_id;
  perform private.audit(p_user_id, 'rastreio_corrigido', 'redemptions', p_id::text,
                        jsonb_build_object('codigo_mudou', v_red.rastreio is distinct from v_rastreio,
                                           'link_mudou', v_red.rastreio_url is distinct from v_url));
  perform private.avisar_envio(v_dono, p_id, true);
  return jsonb_build_object('ok', true, 'id', p_id, 'protocolo', v_red.protocolo, 'status', v_red.status,
                            'rastreio', v_rastreio, 'rastreio_url', v_url, 'alterado', true);
end
$$;

-- A auditoria mostra o que mudou na correção (sem o código nem o link).
select private.s16_trocar('private.audit_chaves(text)'::regprocedure,
  $t$    when 'brinde_reenvio'             then array['de', 'para', 'rastreio_anterior']$t$,
  $t$    when 'brinde_reenvio'             then array['de', 'para', 'rastreio_anterior']
    when 'rastreio_corrigido'         then array['codigo_mudou', 'link_mudou']$t$);

-- O reenvio apaga o link junto com o código: o novo envio pede os dois.
select private.s16_trocar('public.resend_redemption(uuid, uuid, bigint)'::regprocedure,
  $t$set status = 'separado', rastreio = null, updated_at = now()$t$,
  $t$set status = 'separado', rastreio = null, rastreio_url = null, updated_at = now()$t$);

-- =====================================================================================================================
-- 5. Leituras com o link
-- =====================================================================================================================
select private.s16_trocar('public.historico_resgates(uuid, uuid, timestamp with time zone, bigint, integer)'::regprocedure,
  $t$           'rastreio', x.rastreio,$t$,
  $t$           'rastreio', x.rastreio,
           'rastreio_url', x.rastreio_url,$t$);
select private.s16_trocar('public.historico_resgates(uuid, uuid, timestamp with time zone, bigint, integer)'::regprocedure,
  $t$d.status, d.rastreio,$t$,
  $t$d.status, d.rastreio, d.rastreio_url,$t$);
select private.s16_trocar('public.redemption_detail_logistics(uuid, uuid, bigint, bigint, integer)'::regprocedure,
  $t$'rastreio', v_red.rastreio,$t$,
  $t$'rastreio', v_red.rastreio, 'rastreio_url', v_red.rastreio_url,$t$);
select private.s16_trocar('public.notifications_list(uuid, uuid, bigint, integer)'::regprocedure,
  $t$'lida', x.lida, 'em', x.created_at)$t$,
  $t$'lida', x.lida, 'em', x.created_at, 'link', x.link)$t$);
select private.s16_trocar('public.notifications_list(uuid, uuid, bigint, integer)'::regprocedure,
  $t$n.lida, n.created_at$t$,
  $t$n.lida, n.created_at, n.link$t$);
select private.s16_trocar('private.lgpd_dados_titular(uuid)'::regprocedure,
  $t$'rastreio', d.rastreio,$t$,
  $t$'rastreio', d.rastreio, 'rastreio_url', d.rastreio_url,$t$);
select private.s16_trocar('private.lgpd_dados_titular(uuid)'::regprocedure,
  $t$'lida', n.lida, 'em', n.created_at)$t$,
  $t$'lida', n.lida, 'em', n.created_at, 'link', n.link)$t$);

drop function private.s16_trocar(regprocedure, text, text);

-- =====================================================================================================================
-- 6. Quem executa: só o servidor
-- =====================================================================================================================
revoke execute on function
  public.advance_redemption(uuid, uuid, bigint, text, bigint, text),
  public.update_redemption_tracking(uuid, uuid, bigint, text, text),
  private.link_de_rastreio_valido(text),
  private.avisar_envio(uuid, bigint, boolean)
  from public, anon, authenticated;
grant execute on function
  public.advance_redemption(uuid, uuid, bigint, text, bigint, text),
  public.update_redemption_tracking(uuid, uuid, bigint, text, text)
  to service_role;
