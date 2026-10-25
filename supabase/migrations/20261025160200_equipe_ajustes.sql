-- Ajustes do convite da equipe (pedidos da frente A; S-02 "Reenviar = convidar de novo"): reconvite de convite
-- pendente ou vencido e de conta revogada com o mesmo e-mail, recusa de e-mail de usuário não confirmado que não é
-- convite e origem `teste` também para convite feito por gestão de teste. Mesmas assinaturas da equipe_painel.
--
-- Fluxo do serviço: staff_invite_check → (se não for reativação) auth.admin.inviteUserByEmail, que para um usuário
-- convidado e ainda não confirmado reenvia o convite e devolve o mesmo id → staff_invite. Na reativação de conta
-- revogada (`reconvite = 'revogado'`), a conta já está confirmada: o serviço pula o Auth e chama staff_invite com o
-- `usuario_id` devolvido; a pessoa entra com a senha dela e confirma o TOTP (staff_activate) dentro de 24 h.

create or replace function public.staff_invite_check(p_actor uuid, p_session_id uuid, p_email text, p_cpf_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email      text := lower(btrim(p_email));
  v_uid        uuid;
  v_confirmado boolean;
  v_convidado  boolean;
  v_r          public.admin_roles;
  v_reconvite  text;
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

  select u.id, u.email_confirmed_at is not null, u.invited_at is not null
    into v_uid, v_confirmado, v_convidado
    from auth.users u where u.email = v_email;
  if v_uid is not null then
    select * into v_r from public.admin_roles r where r.user_id = v_uid;
    if v_r.user_id is not null then
      if v_r.revogado_em is null and v_r.ativado_em is not null then
        return jsonb_build_object('ok', false, 'motivo', 'ja_na_equipe');
      elsif v_r.revogado_em is null then
        -- Convite ainda não ativado (pendente ou vencido): reenviar = convidar de novo.
        v_reconvite := 'convite';
      elsif v_r.cpf_hash is null or v_r.cpf_hash = p_cpf_hash then
        -- Conta revogada da mesma pessoa (uma conta por pessoa): volta pela reativação.
        v_reconvite := 'revogado';
      else
        return jsonb_build_object('ok', false, 'motivo', 'email_indisponivel');
      end if;
    elsif v_confirmado or not v_convidado
          or exists (select 1 from public.profiles p where p.id = v_uid)
          or exists (select 1 from private.cadastros_pendentes c where c.user_id = v_uid) then
      -- Participante, cadastro pendente ou qualquer usuário que não seja um convite: o e-mail não serve.
      return jsonb_build_object('ok', false, 'motivo', 'email_indisponivel');
    else
      -- Convite órfão (o Auth convidou, mas o banco não gravou): o Auth reenvia ao mesmo usuário.
      v_reconvite := 'convite';
    end if;
  end if;

  -- Só a equipe ativa conta (o CPF de quem foi revogado pode voltar), sem contar a própria conta do reconvite.
  if exists (select 1 from public.admin_roles r
              where r.cpf_hash = p_cpf_hash and r.revogado_em is null and r.user_id is distinct from v_uid) then
    return jsonb_build_object('ok', false, 'motivo', 'cpf_ja_na_equipe');
  end if;
  if exists (select 1 from public.profiles p where p.cpf_hash = p_cpf_hash) then
    return jsonb_build_object('ok', false, 'motivo', 'cpf_participante');
  end if;
  if v_reconvite is null then
    return jsonb_build_object('ok', true);
  end if;
  return jsonb_build_object('ok', true, 'reconvite', v_reconvite,
                            'usuario_id', case when v_reconvite = 'revogado' then v_uid end);
end
$$;

create or replace function public.staff_invite(p_actor uuid, p_session_id uuid, p_user_id uuid, p_nome text, p_papel text,
                                               p_cpf_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email     text;
  v_convite   boolean;
  v_r         public.admin_roles;
  v_origem    text;
  v_reconvite text;
  v_expira    timestamptz := now() + interval '24 hours';
begin
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_user_id is null or p_nome is null or char_length(btrim(p_nome)) not between 3 and 120
     or p_papel is null or p_papel not in ('auditor', 'logistica', 'gestao', 'leitura')
     or coalesce(p_cpf_hash, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  -- Convite recém-feito pelo Auth (ou reenviado: o Auth atualiza invited_at) e ainda não confirmado.
  select u.email, u.invited_at is not null and u.invited_at > now() - interval '1 hour' and u.email_confirmed_at is null
    into v_email, v_convite
    from auth.users u where u.id = p_user_id;
  if v_email is null
     or exists (select 1 from public.profiles p where p.id = p_user_id)
     or exists (select 1 from private.cadastros_pendentes c where c.user_id = p_user_id) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  select * into v_r from public.admin_roles r where r.user_id = p_user_id for update;
  if v_r.user_id is null then
    if not v_convite then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
  elsif v_r.revogado_em is null and v_r.ativado_em is not null then
    return jsonb_build_object('ok', false, 'motivo', 'ja_na_equipe');
  elsif v_r.revogado_em is null then
    -- Reenvio de convite pendente ou vencido: só depois de o Auth reenviar o e-mail.
    if not v_convite then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    v_reconvite := 'convite';
  elsif v_r.cpf_hash is null or v_r.cpf_hash = p_cpf_hash then
    v_reconvite := 'revogado';
  else
    return jsonb_build_object('ok', false, 'motivo', 'email_indisponivel');
  end if;

  if exists (select 1 from public.admin_roles r
              where r.cpf_hash = p_cpf_hash and r.revogado_em is null and r.user_id <> p_user_id) then
    return jsonb_build_object('ok', false, 'motivo', 'cpf_ja_na_equipe');
  end if;
  if exists (select 1 from public.profiles p where p.cpf_hash = p_cpf_hash) then
    return jsonb_build_object('ok', false, 'motivo', 'cpf_participante');
  end if;

  -- Conta de teste: e-mail @teste.local ou convite feito por uma gestão de teste (BalySummer, D37).
  v_origem := case when v_email like '%@teste.local'
                     or exists (select 1 from public.admin_roles g where g.user_id = p_actor and g.origem = 'teste')
                   then 'teste' else 'app' end;
  begin
    if v_r.user_id is null then
      insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, convite_expira_em, criado_por)
      values (p_user_id, p_papel, btrim(p_nome), p_cpf_hash, v_origem, v_expira, p_actor);
    else
      -- O papel volta a valer só depois do TOTP (staff_activate), dentro do novo prazo.
      update public.admin_roles r
         set papel = p_papel, nome = btrim(p_nome), cpf_hash = p_cpf_hash, origem = v_origem,
             convite_expira_em = v_expira, criado_por = p_actor, ativado_em = null, revogado_em = null
       where r.user_id = p_user_id;
    end if;
  exception when unique_violation then
    -- Dois convites simultâneos com o mesmo CPF: o índice único entre não revogados decide.
    return jsonb_build_object('ok', false, 'motivo', 'cpf_ja_na_equipe');
  end;
  perform private.alertar_gestao(p_actor, 'convite_criado', 'admin_roles', p_user_id::text,
                                 jsonb_build_object('papel', p_papel, 'reconvite', v_reconvite));
  return jsonb_build_object('ok', true, 'expira_em', v_expira, 'reconvite', v_reconvite);
end
$$;
