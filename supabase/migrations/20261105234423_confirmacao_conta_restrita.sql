-- P-247 (decisão do responsável, 05/11/2026): a confirmação do resgate (resgate_confirmado) só recusava conta
-- `bloqueado`. Conta sinalizada, CPF que entrou nos impedidos depois da concessão e o modo instabilidade passavam: não
-- havia ganho indevido (a logística barra com `private.dono_liberado`), mas o item ficava preso na fila dela e o e-mail
-- "postagem até" saía. Agora a confirmação recusa os mesmos casos, antes de gravar e de enfileirar o e-mail. A mesma
-- assinatura (o GRANT só para `service_role` continua); o resto da função é igual ao da resgate_confirmado.
create or replace function public.confirm_redemption(p_user_id uuid, p_session_id uuid, p_id bigint, p_endereco_enc text,
                                          p_endereco_hash text, p_salvar_no_perfil boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_perfil public.profiles;
  v_red    public.redemptions;
  v_w      public.reward_products;
  v_enc    text;
  v_hash   text;
  v_agora  timestamptz := now();
  v_dias   integer := (private.setting('prazo_postagem_dias') #>> '{}')::integer;
  v_prazo  timestamptz;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_id is null or p_salvar_no_perfil is null or (p_endereco_enc is null) <> (p_endereco_hash is null)
     or (p_salvar_no_perfil and p_endereco_enc is null) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if p_endereco_enc is not null
     and (p_endereco_enc !~ '^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'
          or char_length(p_endereco_enc) > 2048 or p_endereco_hash !~ '^[0-9a-f]{64}$') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  -- Travas (BD-04): perfil → resgate.
  select * into v_perfil from public.profiles p where p.id = p_user_id and p.anonimizado_em is null for update;
  if not found then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  -- P-247: as mesmas recusas da logística (`private.dono_liberado`) e do `redeem` antigo. Sinalizada → account_flagged;
  -- bloqueada ou impedida (inclusive o CPF que entrou na lista depois da concessão) → account_blocked; modo
  -- instabilidade → service_paused. Recusada, nada muda e nada entra na fila de e-mails.
  if v_perfil.status = 'bloqueado' or private.conta_impedida(p_user_id) then
    raise exception 'account_blocked' using errcode = '42501';
  end if;
  if v_perfil.status = 'sinalizado' then
    raise exception 'account_flagged' using errcode = '42501';
  end if;
  if (private.setting('modo_instabilidade') #>> '{}')::boolean then
    raise exception 'service_paused';
  end if;
  select * into v_red from public.redemptions d where d.id = p_id and d.user_id = p_user_id for update;
  if not found or v_red.origem <> 'faixa' then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  if v_red.status = 'cancelado' then
    raise exception 'redemption_not_available';
  end if;
  if v_red.status <> 'disponivel' then
    raise exception 'redemption_already_confirmed';
  end if;

  v_enc := coalesce(p_endereco_enc, v_perfil.endereco_enc);
  v_hash := coalesce(p_endereco_hash, v_perfil.endereco_hash);
  if v_enc is null or v_hash is null then
    raise exception 'address_required' using errcode = '22023';
  end if;
  if p_salvar_no_perfil then
    update public.profiles p set endereco_enc = p_endereco_enc, endereco_hash = p_endereco_hash, endereco_em = v_agora
     where p.id = p_user_id;
  end if;

  v_prazo := v_agora + make_interval(days => v_dias);
  update public.redemptions d
     set status = 'solicitado', endereco_enc = v_enc, endereco_hash = v_hash, confirmado_em = v_agora,
         prazo_postagem_ate = v_prazo, updated_at = v_agora
   where d.id = p_id;
  insert into public.redemption_events (redemption_id, user_id, status, por) values (p_id, p_user_id, 'solicitado', p_user_id);

  select * into v_w from public.reward_products w where w.id = v_red.reward_product_id;
  perform private.notify(p_user_id, 'resgate_status', 'Resgate confirmado',
                         v_w.nome || ' · protocolo ' || v_red.protocolo || ' · postagem em até ' || v_dias || ' dias.');
  perform private.audit(p_user_id, 'resgate_confirmado', 'redemptions', p_id::text,
                        jsonb_build_object('faixa_pontos', v_red.pontos,
                                           'endereco', case when p_endereco_enc is null then 'perfil' else 'informado' end,
                                           'salvo_no_perfil', p_salvar_no_perfil));
  -- O e-mail de confirmação, na mesma transação: só protocolo, brinde e prazo.
  perform private.enfileirar_resgate_confirmado(p_user_id, jsonb_build_object(
    'protocolo', v_red.protocolo, 'nome', v_w.nome, 'modelo', v_w.modelo, 'faixa_pontos', v_red.pontos,
    'prazo_postagem_ate', v_prazo));

  return jsonb_build_object('ok', true, 'id', p_id, 'protocolo', v_red.protocolo, 'status', 'solicitado',
                            'confirmado_em', v_agora, 'prazo_postagem_ate', v_prazo,
                            'endereco_salvo', p_salvar_no_perfil);
end
$$;
