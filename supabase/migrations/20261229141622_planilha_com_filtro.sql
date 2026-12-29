-- planilha_com_filtro (S-32, P-397; pedido da logística da Baly, 29/12/2026): a planilha de Entregas segue o filtro da
-- tela e traz o rastreio. Muda as decisões 1 e 2 da S-19 (só o que falta enviar, sem rastreio).
--
-- - `logistics_sheet` ganha `p_status`: uma das seis situações da logística, ou nulo (todas). A assinatura antiga sai.
-- - Colunas novas: código e link de rastreio e a data do último envio (`redemption_events`), esta só no que está
--   enviado, entregue ou não entregue (o extraviado que voltou para a separação vem sem ela).
-- - Dados mínimos (LGPD): as cifras do CPF, do celular e do endereço só nos brindes a enviar (`aprovado`, `separado`).
-- - Ordem: os a enviar primeiro, do prazo mais perto ao mais longe; depois os outros, do envio mais recente ao mais
--   antigo. O corte de 5.000 nunca tira um a enviar para pôr um já enviado.
-- - O alerta à gestão (`planilha_exportada`) diz qual situação foi exportada.
-- O resto é da S-19: só a logística, 5 por hora por pessoa (recusa devolvida), só `service_role`.

-- =====================================================================================================================
-- 1. A situação nas chaves que o painel mostra do alerta
-- =====================================================================================================================
do $$
declare
  v_def  text := pg_get_functiondef('private.audit_chaves(text)'::regprocedure);
  v_de   constant text := $t$when 'planilha_exportada'         then array['linhas', 'cortado']$t$;
  v_para constant text := $t$when 'planilha_exportada'         then array['situacao', 'linhas', 'cortado']$t$;
begin
  if (char_length(v_def) - char_length(replace(v_def, v_de, ''))) / char_length(v_de) <> 1 then
    raise exception 'planilha_com_filtro: private.audit_chaves fora do esperado';
  end if;
  execute replace(v_def, v_de, v_para);
end
$$;

-- =====================================================================================================================
-- 2. A planilha com a situação
-- =====================================================================================================================
drop function public.logistics_sheet(uuid, uuid);

create function public.logistics_sheet(p_user_id uuid, p_session_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_maximo  constant integer := 5000;
  v_todas   constant text[] := array['aprovado', 'separado', 'enviado', 'entregue', 'nao_entregue', 'cancelado'];
  v_status  text[];
  v_itens   jsonb;
  v_n       integer;
begin
  if not private.papel(p_user_id, p_session_id, 'logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_status is not null and not p_status = any (v_todas) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  v_status := case when p_status is null then v_todas else array[p_status] end;
  if not private.contar('planilha:' || p_user_id::text, 5, interval '1 hour') then
    return jsonb_build_object('ok', false, 'motivo', 'rate_limited', 'aguarde_s', private.aguarde_janela(interval '1 hour'));
  end if;

  with linhas as (
    select d.id, d.status in ('aprovado', 'separado') as a_enviar, d.prazo_postagem_ate as prazo,
           case when d.status in ('enviado', 'entregue', 'nao_entregue') then
             (select max(e.at) from public.redemption_events e where e.redemption_id = d.id and e.status = 'enviado')
           end as enviada_em
      from public.redemptions d
     where d.status = any (v_status) and private.na_logistica(d.origem, d.confirmado_em)),
  escolhidas as (
    select l.id, l.a_enviar, l.enviada_em,
           row_number() over (order by l.a_enviar desc, case when l.a_enviar then l.prazo end nulls last,
                                       l.enviada_em desc nulls last,
                                       case when l.a_enviar then l.id else -l.id end) as ordem
      from linhas l
     order by ordem
     limit v_maximo + 1)
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', d.id, 'protocolo', d.protocolo, 'status', d.status,
           'premio', w.nome, 'faixa_pontos', w.faixa_pontos, 'modelo', w.modelo, 'modelo_escolhido', m.nome,
           'entrega', d.entrega, 'confirmado_em', d.confirmado_em, 'prazo_postagem_ate', d.prazo_postagem_ate,
           'atrasado', private.postagem_atrasada(d.status, d.prazo_postagem_ate),
           'participante', jsonb_build_object('id', d.user_id, 'nome', p.nome, 'email', u.email,
                                              'cpf_enc', case when x.a_enviar then p.cpf_enc end),
           'telefone_enc', case when x.a_enviar then coalesce(d.telefone_enc, p.telefone_enc) end,
           'endereco_enc', case when x.a_enviar then d.endereco_enc end,
           'rastreio', d.rastreio, 'rastreio_url', d.rastreio_url, 'enviada_em', x.enviada_em)
           order by x.ordem) filter (where x.ordem <= v_maximo), '[]'::jsonb),
         count(*)
    into v_itens, v_n
    from escolhidas x
    join public.redemptions d on d.id = x.id
    join public.reward_products w on w.id = d.reward_product_id
    join public.profiles p on p.id = d.user_id
    left join auth.users u on u.id = d.user_id
    left join private.reward_models m on m.id = d.reward_model_id;

  perform private.alertar_gestao(p_user_id, 'planilha_exportada', 'redemptions', null,
                                 jsonb_build_object('situacao', coalesce(p_status, 'todas'),
                                                    'linhas', least(v_n, v_maximo), 'cortado', v_n > v_maximo));
  return jsonb_build_object('ok', true, 'itens', v_itens, 'cortado', v_n > v_maximo, 'gerado_em', now());
end
$$;

comment on function public.logistics_sheet(uuid, uuid, text) is
  'S-19 e S-32: a planilha da logística, com a situação do filtro (nulo = todas), até 5.000, os a enviar primeiro; CPF, '
  'celular e endereço (cifras) só nos a enviar; 5 por hora; alerta à gestão a cada uma.';

-- Quem executa: só o servidor
revoke execute on function public.logistics_sheet(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.logistics_sheet(uuid, uuid, text) to service_role;
