-- convite_reenviar (10/11/2026, pedido da Baly): "Reenviar convite" na tela Equipe. Antes, reenviar exigia convidar de
-- novo com e-mail, CPF, nome e papel (o `staff_invite_check` reconhece o reconvite), e a tela não tem o CPF de ninguém.
-- Esta função recebe só o id da pessoa: só a gestão (D34: só `service_role`, com a sessão e o papel conferidos no
-- banco), só para convite pendente (nem aceito, nem revogado, e-mail ainda não confirmado), vencido ou não. Renova as
-- 24 h, avisa a gestão (`convite_criado`, `reconvite` = 'reenvio') e devolve o e-mail ao servidor, que reenvia o código
-- pelo Auth (`inviteUserByEmail` reenvia o convite de quem ainda não confirmou). Conta no mesmo limite dos convites
-- (10 por hora por gestor). Recusa devolvida, não lançada: o limite já contou.
create function public.staff_invite_resend(p_actor uuid, p_session_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_r          public.admin_roles;
  v_email      text;
  v_confirmado boolean;
  v_expira     timestamptz := now() + interval '24 hours';
begin
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_user_id is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if not private.contar('convite:' || p_actor::text, 10, interval '1 hour') then
    return jsonb_build_object('ok', false, 'motivo', 'rate_limited', 'aguarde_s', private.aguarde_janela(interval '1 hour'));
  end if;

  select * into v_r from public.admin_roles r where r.user_id = p_user_id for update;
  select u.email, u.email_confirmed_at is not null into v_email, v_confirmado from auth.users u where u.id = p_user_id;
  if v_r.user_id is null or v_r.ativado_em is not null or v_r.revogado_em is not null
     or v_email is null or v_confirmado then
    return jsonb_build_object('ok', false, 'motivo', 'invite_not_pending');
  end if;

  update public.admin_roles r set convite_expira_em = v_expira where r.user_id = p_user_id;
  perform private.alertar_gestao(p_actor, 'convite_criado', 'admin_roles', p_user_id::text,
                                 jsonb_build_object('papel', v_r.papel, 'reconvite', 'reenvio'));
  return jsonb_build_object('ok', true, 'email', v_email, 'expira_em', v_expira);
end
$$;

revoke execute on function public.staff_invite_resend(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.staff_invite_resend(uuid, uuid, uuid) to service_role;
