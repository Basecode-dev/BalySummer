-- ficha_contato (10/11/2026, pedido do responsável): a ficha do participante (M16) passa a mostrar ao auditor o e-mail
-- e o celular de quem enviou o cupom, para a equipe falar com a pessoa (regulamento 9.7: "comunicando o participante
-- pelos canais cadastrados"; 13.2 f e g: atendimento e prevenção de fraudes). Decisão do responsável: completos, sem
-- máscara, na ficha que já só abre com o cupom reservado pelo auditor e que já vai para a auditoria a cada abertura.
-- O banco devolve o e-mail (de `auth.users`) e o celular **cifrado** (`profiles.telefone_enc`); quem decifra é o
-- serviço, como o CPF. Só do dono do cupom: as contas ligadas continuam sem e-mail, celular e CPF.
-- Mesma assinatura: `create or replace` mantém o dono e os GRANTs (só `service_role`).
create or replace function public.participant_sheet_for_review(p_user_id uuid, p_session_id uuid, p_id bigint,
                                                               p_antes_de bigint, p_limite integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limite  integer := least(greatest(coalesce(p_limite, 20), 1), 200);
  v_r       public.receipts;
  v_conf    jsonb;
  v_cupons  jsonb;
  v_total   integer;
  v_ultimo  bigint;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_r := private.cupom_reservado(p_user_id, p_id);
  v_conf := private.barrar_conflito(p_user_id, p_id, v_r.user_id, 'ficha');
  if v_conf is not null then
    return v_conf;
  end if;
  perform private.audit(p_user_id, 'ficha_aberta', 'receipts', p_id::text, '{}'::jsonb);

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'protocolo', 'C-' || x.id, 'enviado_em', x.created_at, 'status', x.status,
           'pontos', case x.status when 'aprovado' then x.pontos_aprovados when 'em_analise' then x.pontos_declarados
                                   else 0 end,
           'risco', x.risk_score, 'sinais', to_jsonb(x.sinais))
           order by x.id desc), '[]'::jsonb),
         count(*), min(x.id)
    into v_cupons, v_total, v_ultimo
    from (select q.id, q.created_at, q.status, q.pontos_aprovados, q.pontos_declarados, q.risk_score, q.sinais
            from public.receipts q
           where q.user_id = v_r.user_id
             and (p_antes_de is null or q.id < p_antes_de)
           order by q.id desc
           limit v_limite) x;

  return (
    select jsonb_build_object(
      'ok', true,
      'participante', jsonb_build_object(
        'id', p.id, 'nome', p.nome, 'cpf_enc', p.cpf_enc, 'situacao', p.status,
        'email', (select u.email from auth.users u where u.id = p.id),
        'telefone_enc', p.telefone_enc,
        'conta_dias', (now()::date - p.created_at::date),
        'cupons_aprovados', (select count(*) from public.receipts q where q.user_id = p.id and q.status = 'aprovado')),
      'cupons', v_cupons,
      'proximo_antes_de', case when v_total = v_limite then v_ultimo end,
      'contas_ligadas', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'nome', lp.nome, 'ligacao', l.ligacao, 'situacao', lp.status,
                 'cupons_aprovados', (select count(*) from public.receipts q where q.user_id = lp.id and q.status = 'aprovado'))
                 order by l.user_id), '[]'::jsonb)
          from (select y.user_id, min(y.ligacao) as ligacao
                  from (select d2.user_id, 'aparelho'::text as ligacao
                          from private.devices d1
                          join private.devices d2 on d2.device_hash = d1.device_hash and d2.user_id <> d1.user_id
                         where d1.user_id = v_r.user_id
                        union
                        select e2.user_id, 'endereco'::text
                          from public.redemptions e1
                          join public.redemptions e2 on e2.endereco_hash = e1.endereco_hash and e2.user_id <> e1.user_id
                         where e1.user_id = v_r.user_id and e1.endereco_hash is not null) y
                 group by y.user_id
                 order by y.user_id
                 limit 20) l
          join public.profiles lp on lp.id = l.user_id))
      from public.profiles p
     where p.id = v_r.user_id);
end
$$;
