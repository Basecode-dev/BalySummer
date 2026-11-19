-- fila_mais_antigo (19/11/2026; P-324, entrega do contrato, primeiro filtro da fila): "Pegar o mais antigo". Pedido do
-- responsável, com pressa (a Baly quer até o meio-dia): um botão na fila que reserva o cupom mais antigo, no lugar do
-- sorteio entre os 10 primeiros por risco.
--
-- `claim_next_receipt` ganha `p_mais_antigo` (padrão false, que mantém o comportamento de hoje):
--   * false: os 10 primeiros elegíveis por risco e depois pelo mais antigo, embaralhados (como na moderacao_v2);
--   * true: os 10 mais antigos elegíveis, tentados em ordem de idade (o primeiro que travar, `skip locked`).
-- Tudo o mais é igual: papéis auditor e gestão (gestao_audita), filtro por sinal, reserva ativa, teto por hora, conta
-- própria ou ligada pulada em silêncio, `disponivel_em`. A ordem decide só a ordem do trabalho, nunca prêmio.
--
-- Ordem do deploy: o núcleo manda `p_mais_antigo` só no botão novo, então o "Pegar próximo cupom" funciona antes e
-- depois do `aplicar`; o botão novo responde erro até a migração estar aplicada.
set lock_timeout = '5s';

drop function public.claim_next_receipt(uuid, uuid, text);

create function public.claim_next_receipt(p_user_id uuid, p_session_id uuid, p_sinal text default null,
                                          p_mais_antigo boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_k      integer := (private.setting('mod_sorteio_k') #>> '{}')::integer;
  v_antigo boolean := coalesce(p_mais_antigo, false);
  v_ids    bigint[];
  v_cand   bigint;
  v_id     bigint;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_sinal is not null and not (p_sinal = any (private.sinais_da_fila())) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if exists (select 1 from public.receipts r
              where r.claimed_by = p_user_id and r.status = 'em_analise' and r.claimed_until > now()) then
    raise exception 'claim_active';
  end if;
  if private.decisoes_na_hora(p_user_id) >= (private.setting('mod_decisoes_hora') #>> '{}')::integer then
    raise exception 'decision_cap';
  end if;

  -- Duas consultas com ORDER BY fixo, cada uma no seu índice parcial (receipts_fila_idx e receipts_fila_antigo_idx).
  if v_antigo then
    select array_agg(k.id order by k.created_at, k.id) into v_ids
      from (select r.id, r.created_at
              from public.receipts r
             where r.status = 'em_analise'
               and (r.claimed_until is null or r.claimed_until <= now())
               and (r.disponivel_em is null or r.disponivel_em <= now())
               and (p_sinal is null or r.sinais @> array[p_sinal])
               and private.conta_ligada(p_user_id, r.user_id) is null
             order by r.created_at, r.id
             limit v_k) k;
  else
    select array_agg(k.id order by gen_random_uuid()) into v_ids
      from (select r.id
              from public.receipts r
             where r.status = 'em_analise'
               and (r.claimed_until is null or r.claimed_until <= now())
               and (r.disponivel_em is null or r.disponivel_em <= now())
               and (p_sinal is null or r.sinais @> array[p_sinal])
               and private.conta_ligada(p_user_id, r.user_id) is null
             order by r.risk_score desc, r.created_at, r.id
             limit v_k) k;
  end if;

  foreach v_cand in array coalesce(v_ids, array[]::bigint[]) loop
    select r.id into v_id
      from public.receipts r
     where r.id = v_cand and r.status = 'em_analise'
       and (r.claimed_until is null or r.claimed_until <= now())
       and (r.disponivel_em is null or r.disponivel_em <= now())
       for update skip locked;
    exit when v_id is not null;
  end loop;
  if v_id is null then
    raise exception 'queue_empty';
  end if;

  update public.receipts r
     set claimed_by = p_user_id, claimed_at = now(),
         claimed_until = now() + make_interval(mins => (private.setting('mod_reserva_min') #>> '{}')::integer)
   where r.id = v_id;
  return private.reserva_resposta(v_id);
end
$$;

comment on function public.claim_next_receipt(uuid, uuid, text, boolean) is
  'Reserva o próximo cupom da fila (auditor ou gestão): sorteio entre os 10 primeiros por risco ou, com p_mais_antigo, '
  'o mais antigo elegível. Só service_role.';

create index receipts_fila_antigo_idx on public.receipts (created_at, id) where status = 'em_analise';

revoke execute on function public.claim_next_receipt(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.claim_next_receipt(uuid, uuid, text, boolean) to service_role;
