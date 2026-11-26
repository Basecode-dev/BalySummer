-- planilha_logistica (S-19, P-341; lista de demandas da Baly e decisões do responsável de 26/11): a logística baixa
-- uma planilha (CSV) com os brindes que faltam enviar, para separar e postar.
--
-- - `logistics_sheet` (D34, só `service_role`, só a logística): os brindes com a logística (`aprovado`, "Endereço
--   conferido", e `separado`), do prazo de postagem mais perto ao mais longe, até 5.000 (`cortado` diz se havia mais).
--   Cada linha: protocolo, situação, brinde, faixa, modelo, modelo escolhido (ioiô), entrega, liberação, prazo, atraso,
--   nome, e-mail e as cifras do celular e do endereço (o serviço decifra com a AAD do dono, como no `logistica ver`).
--   **Sem CPF.**
-- - Leitura em massa de dados pessoais, de propósito: em vez do teto de 120 endereços por hora do `logistica ver`, a
--   planilha tem o seu (5 por hora por pessoa, recusa devolvida `rate_limited`), e cada exportação vai para a auditoria
--   **com alerta à gestão** (`planilha_exportada`: quantas linhas e se cortou).

-- Troca um trecho da definição vigente de uma função, conferindo que ele aparece exatamente uma vez. Só desta migração.
create function private.s19_trocar(p_funcao regprocedure, p_de text, p_para text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_def text := pg_get_functiondef(p_funcao);
  v_n   integer := (char_length(v_def) - char_length(replace(v_def, p_de, ''))) / char_length(p_de);
begin
  if v_n <> 1 then
    raise exception 'planilha_logistica: % tem % ocorrência(s) do trecho (esperada 1): %', p_funcao, v_n, left(p_de, 80);
  end if;
  execute replace(v_def, p_de, p_para);
end
$$;

-- =====================================================================================================================
-- 1. A ação nova de alerta e as chaves que ela mostra no painel
-- =====================================================================================================================
select private.s19_trocar('private.acoes_de_alerta()'::regprocedure,
  $t$]::text[];$t$,
  $t$, 'planilha_exportada']::text[];$t$);

select private.s19_trocar('private.audit_chaves(text)'::regprocedure,
  $t$    else array[]::text[]$t$,
  $t$    when 'planilha_exportada'         then array['linhas', 'cortado']
    else array[]::text[]$t$);

drop function private.s19_trocar(regprocedure, text, text);

-- =====================================================================================================================
-- 2. A planilha da logística
-- =====================================================================================================================
create function public.logistics_sheet(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_maximo constant integer := 5000;
  v_itens  jsonb;
  v_n      integer;
begin
  if not private.papel(p_user_id, p_session_id, 'logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not private.contar('planilha:' || p_user_id::text, 5, interval '1 hour') then
    return jsonb_build_object('ok', false, 'motivo', 'rate_limited', 'aguarde_s', private.aguarde_janela(interval '1 hour'));
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'protocolo', x.protocolo, 'status', x.status,
           'premio', x.premio, 'faixa_pontos', x.faixa_pontos, 'modelo', x.modelo, 'modelo_escolhido', x.escolhido,
           'entrega', x.entrega, 'confirmado_em', x.confirmado_em, 'prazo_postagem_ate', x.prazo_postagem_ate,
           'atrasado', private.postagem_atrasada(x.status, x.prazo_postagem_ate),
           'participante', jsonb_build_object('id', x.user_id, 'nome', x.nome, 'email', x.email),
           'telefone_enc', x.telefone_enc, 'endereco_enc', x.endereco_enc)
           order by x.ordem) filter (where x.ordem <= v_maximo), '[]'::jsonb),
         count(*)
    into v_itens, v_n
    from (select d.id, d.protocolo, d.status, d.user_id, d.entrega, d.confirmado_em, d.prazo_postagem_ate,
                 d.endereco_enc, coalesce(d.telefone_enc, p.telefone_enc) as telefone_enc,
                 w.nome as premio, w.faixa_pontos, w.modelo, m.nome as escolhido, p.nome, u.email::text as email,
                 row_number() over (order by d.prazo_postagem_ate nulls last, d.id) as ordem
            from public.redemptions d
            join public.reward_products w on w.id = d.reward_product_id
            join public.profiles p on p.id = d.user_id
            left join auth.users u on u.id = d.user_id
            left join private.reward_models m on m.id = d.reward_model_id
           where d.status in ('aprovado', 'separado') and private.na_logistica(d.origem, d.confirmado_em)
           order by d.prazo_postagem_ate nulls last, d.id
           limit v_maximo + 1) x;

  perform private.alertar_gestao(p_user_id, 'planilha_exportada', 'redemptions', null,
                                 jsonb_build_object('linhas', least(v_n, v_maximo), 'cortado', v_n > v_maximo));
  return jsonb_build_object('ok', true, 'itens', v_itens, 'cortado', v_n > v_maximo, 'gerado_em', now());
end
$$;

comment on function public.logistics_sheet(uuid, uuid) is
  'S-19: a planilha da logística (os brindes a enviar, até 5.000, sem CPF); 5 por hora; alerta à gestão a cada uma.';

-- Quem executa: só o servidor
revoke execute on function public.logistics_sheet(uuid, uuid) from public, anon, authenticated;
grant execute on function public.logistics_sheet(uuid, uuid) to service_role;
