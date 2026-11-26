-- logistica_confere (S-20, P-345, 26/11/2026, pedido da Baly com as decisões do responsável): a logística também
-- confere os pedidos de resgate (fila, pedido, confirmar, devolver e cancelar o que está em conferência), com as mesmas
-- regras do auditor e da gestão: conflito de interesse, abrir antes de confirmar (D30), teto de endereços por hora,
-- auditoria e avisos. O auditor e a gestão continuam conferindo; a moderação de cupons continua fora da logística.
--
-- Como na `gestao_audita`: as 4 funções da conferência são lidas da definição em vigor (`pg_get_functiondef`), a
-- conferência do papel é trocada exatamente uma vez em cada uma e a função é recriada (o dono, os GRANTs, o `security
-- definer` e o `search_path` ficam). Se o texto não for o esperado, a migração para com erro e nada muda.
--
-- O `cancel_redemption` é reescrito: ele decidia pelo papel (o auditor e a gestão só cancelam em conferência; a
-- logística, só depois). Com a logística nos dois, ele passa a decidir pela situação do pedido, depois da trava: em
-- conferência (`solicitado`), quem confere cancela, com o conflito de interesse; depois dela (`disponivel`, `aprovado`
-- ou `separado`), só a logística, como antes. O conflito de interesse vale como antes para o auditor e a gestão (em
-- qualquer situação: a tentativa vira alerta à gestão) e, para a logística, no pedido em conferência; ele vem antes da
-- recusa por situação. O resto do corpo é o vigente (estoque por modelo, S-13; fardo, S-15). O pgTAP 052 confere o
-- resultado.
do $$
declare
  v_funcoes text[] := array['redemptions_for_review', 'redemption_review_detail', 'release_redemption',
                            'return_redemption'];
  v_antes  constant text := 'private.papel(p_user_id, p_session_id, ''auditor'', ''gestao'')';
  v_depois constant text := 'private.papel(p_user_id, p_session_id, ''auditor'', ''gestao'', ''logistica'')';
  v_nome   text;
  v_oid    oid;
  v_def    text;
  v_vezes  integer;
  v_feitas integer := 0;
begin
  foreach v_nome in array v_funcoes loop
    select p.oid into strict v_oid
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname = v_nome;
    v_def := pg_get_functiondef(v_oid);
    v_vezes := (char_length(v_def) - char_length(replace(v_def, v_antes, ''))) / char_length(v_antes);
    if v_vezes <> 1 then
      raise exception 'logistica_confere: % tem % conferência(s) do papel (esperada 1)', v_nome, v_vezes;
    end if;
    execute replace(v_def, v_antes, v_depois);
    v_feitas := v_feitas + 1;
  end loop;
  if v_feitas <> 4 then
    raise exception 'logistica_confere: % funções alteradas (esperadas 4)', v_feitas;
  end if;
end
$$;

create or replace function public.cancel_redemption(p_user_id uuid, p_session_id uuid, p_id bigint, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_motivo     text := btrim(p_motivo);
  v_red        public.redemptions;
  v_dono       uuid;
  v_conf       jsonb;
  -- S-20: quem confere (auditor, gestão e logística) cancela em conferência; depois dela, só a logística.
  v_conferente boolean := private.papel(p_user_id, p_session_id, 'auditor', 'gestao', 'logistica');
  v_logistica  boolean := private.papel(p_user_id, p_session_id, 'logistica');
  v_devolvidos integer := 0;
begin
  if not v_conferente then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_motivo is null or char_length(v_motivo) not between 10 and 200 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  select d.user_id into v_dono from public.redemptions d where d.id = p_id;
  if v_dono is null then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  -- Travas: resgate → produto de resgate → saldo (gatilho do livro-razão, só no resgate antigo).
  select * into v_red from public.redemptions d where d.id = p_id for update;
  -- O conflito de interesse: para o auditor e a gestão, sempre (como antes); para a logística, em conferência.
  if v_red.status = 'solicitado' or not v_logistica then
    v_conf := private.barrar_conflito_resgate(p_user_id, p_id, v_dono, 'cancelar');
    if v_conf is not null then
      return v_conf;
    end if;
  end if;
  if not (v_red.status = 'solicitado' or (v_logistica and v_red.status in ('disponivel', 'aprovado', 'separado'))) then
    raise exception 'redemption_not_cancellable';
  end if;
  perform 1 from public.reward_products w where w.id = v_red.reward_product_id for update;

  update public.redemptions d set status = 'cancelado', cancelado_motivo = v_motivo, updated_at = now() where d.id = p_id;
  update public.reward_products w set reservado = w.reservado - 1 where w.id = v_red.reward_product_id;
  -- S-15: a peça comum (o fardo) volta junto.
  update private.reward_parts p set reservado = p.reservado - 1
   where p.id = (select w.peca_id from public.reward_products w where w.id = v_red.reward_product_id);
  -- S-13: o pedido já separado devolve a unidade ao modelo.
  update private.reward_models m set separado = m.separado - 1 where m.id = v_red.reward_model_id;
  if v_red.origem = 'pedido' then
    insert into public.points_ledger (user_id, tipo, valor, redemption_id, created_by)
    values (v_red.user_id, 'devolucao_resgate', v_red.pontos, p_id, p_user_id);
    v_devolvidos := v_red.pontos;
  end if;
  insert into public.redemption_events (redemption_id, user_id, status, por) values (p_id, v_red.user_id, 'cancelado', p_user_id);
  perform private.alertar_gestao(p_user_id, 'resgate_cancelado', 'redemptions', p_id::text,
                                 jsonb_build_object('de', v_red.status, 'pontos', v_devolvidos));
  if v_red.origem = 'pedido' then
    perform private.notify(v_red.user_id, 'resgate_cancelado', 'Seu resgate foi cancelado',
                           v_red.protocolo || ' · seus ' || v_red.pontos || ' pontos foram devolvidos.');
  else
    perform private.notify(v_red.user_id, 'resgate_cancelado', 'Seu brinde foi cancelado',
                           v_red.protocolo || ' · fale com o atendimento da campanha para saber o motivo.');
  end if;
  return jsonb_build_object('ok', true, 'id', p_id, 'status', 'cancelado', 'pontos_devolvidos', v_devolvidos);
end
$$;

-- As telas: a logística ganha "Auditar resgates", antes de Entregas (a ordem do menu dos outros papéis); passa a ser a
-- tela de entrada dela.
create or replace function private.telas_do_papel(p_papel text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_papel
    when 'auditor'   then array['moderacao', 'conferencia', 'resumo', 'estoque', 'catalogo']
    when 'logistica' then array['conferencia', 'resgates', 'resumo', 'estoque']
    when 'gestao'    then array['dashboard', 'resumo', 'moderacao', 'conferencia', 'resgates', 'estoque', 'catalogo',
                                'auditoria', 'usuarios', 'lgpd']
    when 'leitura'   then array['dashboard', 'resumo', 'auditoria']
    else array[]::text[]
  end;
$$;
