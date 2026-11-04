-- `public.redeem` desligado (S-09, migração brindes_por_faixa) mantém a assinatura antiga para o serviço e a matriz
-- continuarem achando a função, mas o linter do banco (`supabase db lint --fail-on warning`, no CI) acusa os quatro
-- parâmetros que ela não usa mais. Mesma função, mesma assinatura e mesmos GRANTs (create or replace): só marca os
-- parâmetros como ignorados de propósito. Nada muda no comportamento: confere a sessão e recusa sempre.
create or replace function public.redeem(p_user_id uuid, p_session_id uuid, p_reward_id bigint, p_idem uuid,
                                         p_endereco_enc text, p_endereco_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  -- Parâmetros da assinatura antiga, ignorados de propósito: não há pedido de resgate nem débito (regulamento 8.1).
  perform p_reward_id, p_idem, p_endereco_enc, p_endereco_hash;
  raise exception 'resgate_desativado';
end
$$;
