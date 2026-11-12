-- gestao_audita (12/11/2026, pedido do responsável): a gestão passa a ter os poderes do auditor. Ela modera cupons
-- (fila, abrir, ver, foto, ficha, motivos, decidir e liberar) e confere os pedidos de resgate (fila, pedido,
-- confirmar, devolver e cancelar o que está em conferência), com as mesmas regras do auditor: conflito de interesse,
-- reserva por pessoa, foto vista, teto de 90 decisões por hora, auditoria e alertas.
--
-- O que NÃO muda:
-- - `private.papel` continua sem hierarquia (a gestão não "é" auditor). Mudar a regra lá dentro valeria também para as
--   funções do administrador das faixas (`private.eh_adm`, que exige papel auditor), para a RLS e para todo serviço com
--   papeis ['auditor'] no núcleo. Por isso a gestão entra, nome a nome, só nas 15 funções abaixo.
-- - As faixas, os CPFs impedidos e o canal de atendimento continuam só do auditor administrador (`adm`).
-- - Os alertas das decisões de um gestor continuam indo para a gestão; o próprio autor não marca o seu como visto
--   (`alert_own`), então outro gestor precisa ver. Mantenha pelo menos duas pessoas na gestão.
--
-- Como: em vez de copiar o corpo inteiro de cada função (centenas de linhas, com risco de copiar uma versão velha), a
-- migração lê a definição em vigor (`pg_get_functiondef`), troca a conferência do papel e recria a função. Cada troca
-- precisa acontecer exatamente uma vez; se o texto não for o esperado, a migração para com erro e nada muda. O dono,
-- os GRANTs, o `security definer` e o `search_path` são mantidos pelo `create or replace`. O pgTAP 039 confere o
-- resultado (a gestão passa, a leitura e a logística continuam fora) e que as 15 funções aceitam a gestão.
do $$
declare
  v_funcoes text[] := array[
    -- Moderação de cupons
    'moderation_queue_stats', 'claim_next_receipt', 'claim_receipt', 'receipt_for_review', 'receipt_photo_path',
    'receipt_photo_view', 'participant_sheet_for_review', 'rejection_reasons_staff', 'review_receipt',
    'release_receipt',
    -- Conferência dos pedidos de resgate (auditoria_resgates)
    'redemptions_for_review', 'redemption_review_detail', 'release_redemption', 'return_redemption',
    'cancel_redemption'];
  v_antes  constant text := 'private.papel(p_user_id, p_session_id, ''auditor'')';
  v_depois constant text := 'private.papel(p_user_id, p_session_id, ''auditor'', ''gestao'')';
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
      raise exception 'gestao_audita: % tem % conferência(s) do papel auditor (esperada 1)', v_nome, v_vezes;
    end if;
    v_def := replace(v_def, v_antes, v_depois);
    -- O comentário dentro do `review_receipt` dizia o contrário.
    v_def := replace(v_def, '(a gestão não audita)', '(auditor ou gestão, gestao_audita)');
    execute v_def;
    v_feitas := v_feitas + 1;
  end loop;
  if v_feitas <> 15 then
    raise exception 'gestao_audita: % funções alteradas (esperadas 15)', v_feitas;
  end if;
end
$$;

-- As telas: a gestão ganha "Moderação" e "Auditar resgates".
create or replace function private.telas_do_papel(p_papel text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_papel
    when 'auditor'   then array['moderacao', 'conferencia', 'estoque', 'catalogo']
    when 'logistica' then array['resgates', 'estoque']
    when 'gestao'    then array['dashboard', 'moderacao', 'conferencia', 'resgates', 'estoque', 'catalogo', 'auditoria',
                                'usuarios', 'lgpd']
    when 'leitura'   then array['dashboard', 'auditoria']
    else array[]::text[]
  end;
$$;
