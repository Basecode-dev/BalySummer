-- regulamento_vs3 (17/11/2026, spec S-12; regulamento novo da Baly, cláusulas 2.2, 4.4, 8.1, 8.6, 9.1, 9.2, 9.9 a 9.11):
-- o brinde da faixa é concedido automaticamente, "independentemente de solicitação de resgate". Decisões do
-- responsável (17/11):
--
--   1. Sem confirmação do participante: ao atingir a faixa (também na concessão retroativa ao ativar uma faixa), se o
--      perfil tem endereço E celular, o brinde nasce `solicitado` (vai sozinho para a conferência do auditor), com a
--      cópia do endereço (cifra e hash) e do celular do perfil, `confirmado_em = now()` e o prazo de postagem de 30
--      dias contando dali. Sem um dos dois, nasce `disponivel` (agora "aguardando endereço e celular", mesmo nome) e os
--      30 dias contam de quando o perfil fica completo. Só o sino avisa; nenhum e-mail no fluxo do brinde.
--   2. Liberação: `set_profile_address` e `set_profile_data`, quando gravam algo e o perfil fica com endereço e celular,
--      passam todos os `disponivel` de faixa do titular para `solicitado` (mesma cópia, prazo de 30 dias da liberação,
--      evento `solicitado` feito pelo titular, um aviso no sino). A resposta traz `brindes_liberados` de verdade.
--   3. `confirm_redemption` sai (DROP), com o `enfileirar_resgate_confirmado` que só ela chamava. O modelo de e-mail
--      `resgate_confirmado` continua aceito na fila, para as linhas antigas.
--   4. "Devolver" do auditor: como antes (volta a `disponivel`, sem dados nem prazo, com o texto do que corrigir); o
--      aviso diz para corrigir no Perfil (título "Corrija os dados de entrega do seu brinde"). A correção no perfil
--      libera o brinde de novo; como os dados mudaram, o auditor só confirma depois de abrir o pedido outra vez (D30:
--      a versão vista e a confirmação passam a contar também os eventos `solicitado`).
--   5. Dois desfechos do brinde enviado, só da logística: "Não entregue (3 tentativas)" encerra sem reenvio (9.11,
--      status novo `nao_entregue`, terminal), com sino e e-mail só com o protocolo; "Extraviado ou avariado" volta para
--      a separação e é enviado de novo (9.9), sem o rastreio antigo (que vai para a auditoria). Os dois ficam na
--      auditoria com alerta à gestão.
--   5b. Os avisos do andamento no sino falam do brinde, sem "resgate" nem o status cru (conferido, sendo separado,
--      enviado, entregue); o tipo e o corpo ficam.
--   6. Os `disponivel` de hoje entram no mesmo fluxo: os de perfil completo são liberados aqui (prazo de 30 dias a
--      partir desta migração, evento `solicitado` sem autor: o sistema), com um aviso por titular.
--
-- Caso que a spec não cobre (caminho conservador, relatado como desvio): a conta restrita — sinalizada, impedida
-- (CPF na lista ou na equipe) ou bloqueada — não tem o brinde liberado nem nascendo `solicitado`, como a confirmação
-- recusava (P-247). Ele fica `disponivel` até a conta voltar a ser liberada e o perfil ser salvo.
--
-- Funções novas ou trocadas: `security definer` (as de public), `search_path = ''`, executáveis só por `service_role`,
-- `lock_timeout` de 2 s nas que travam linha; recebem (p_user_id ou p_actor, p_session_id) e conferem a sessão no banco
-- antes da entrada. Ordem de travas (BD-04): perfil → resgates (por id) → produto de resgate. Nada de dado pessoal em
-- auditoria, alerta, aviso ou e-mail. Para trocar só um trecho de uma função grande em vigor, a técnica da
-- gestao_audita: lê a definição (`pg_get_functiondef`), troca o trecho exatamente uma vez e recria; senão, para com
-- erro e nada muda.

-- Com tráfego, o `aplicar` não espera trava sem fim: depois de 5 s a migração falha inteira (55P03) e pode ser repetida.
-- `set local` vale só nesta transação (a da migração; no ensaio, a do teste) e some no fim dela; as funções com
-- `lock_timeout` próprio continuam com o delas.
set local lock_timeout = '5s';

-- =====================================================================================================================
-- 1. O status novo e o significado das colunas
-- =====================================================================================================================
alter table public.redemptions
  drop constraint redemptions_status_check,
  add constraint redemptions_status_check
    check (status in ('disponivel', 'solicitado', 'aprovado', 'separado', 'enviado', 'entregue', 'nao_entregue',
                      'cancelado')),
  -- O endereço só falta no brinde aguardando (`disponivel`), no cancelado e, depois da exclusão LGPD, no encerrado
  -- (entregue, não entregue ou cancelado).
  drop constraint redemptions_endereco_para_entrega,
  add constraint redemptions_endereco_para_entrega
    check (entrega <> 'casa' or endereco_enc is not null or status in ('disponivel', 'cancelado')
           or (dados_apagados_em is not null and status in ('entregue', 'nao_entregue', 'cancelado')));

comment on column public.redemptions.status is
  '`disponivel` (faixa atingida, aguardando endereço e celular no perfil) → `solicitado` (liberado para a entrega, em '
  'conferência) → `aprovado` → `separado` → `enviado` → `entregue` ou `nao_entregue` (3 tentativas dos Correios, sem '
  'reenvio, regulamento 9.11); o `enviado` extraviado ou avariado volta a `separado` (reenvio, 9.9); ou `cancelado`.';
comment on column public.redemptions.confirmado_em is
  'Liberado para a entrega em (regulamento vs3, 4.4 e 9.2): quando o brinde foi para a conferência com o endereço e o '
  'celular do perfil (na concessão ou ao completar o perfil). Nulo enquanto `disponivel`.';
comment on column public.redemptions.prazo_postagem_ate is
  'Postagem até esta data: liberação (`confirmado_em`) + prazo_postagem_dias (regulamento 4.4 e 9.2). Nulo enquanto '
  '`disponivel`.';
comment on column public.redemptions.correcao_pedida is
  'Devolução pelo auditor: o que o participante precisa corrigir no Perfil. Mostrado só enquanto `disponivel`; sai '
  'quando o brinde é liberado de novo.';
comment on column public.redemptions.dados_apagados_em is
  'Exclusão LGPD: endereço, celular e texto de correção apagados; ficam o brinde, as datas e o rastreio (entregue, não '
  'entregue ou cancelado).';

-- =====================================================================================================================
-- 2. A liberação: os brindes aguardando vão para a conferência quando o perfil fica completo
-- =====================================================================================================================
-- Perfil pronto para a entrega: endereço (cifra e hash) e celular, conta ativa, não anonimizada e não impedida. Quem
-- chama já travou o perfil.
create function private.perfil_pronto_para_entrega(p_user uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select p.status = 'ativo' and p.anonimizado_em is null and p.endereco_enc is not null
                          and p.endereco_hash is not null and p.telefone_enc is not null
                     from public.profiles p where p.id = p_user), false)
         and not private.conta_impedida(p_user);
$$;
comment on function private.perfil_pronto_para_entrega(uuid) is
  'regulamento_vs3: o perfil tem endereço e celular e a conta está liberada (ativa, não anonimizada nem impedida).';

-- Passa os `disponivel` de faixa (entrega em casa) do titular para `solicitado`, com a cópia do endereço e do celular
-- do perfil (a mesma cifra e a mesma AAD), a liberação agora e o prazo de 30 dias dela; sai o texto de uma devolução
-- anterior. `p_com_devolvidos`: o titular salvou o perfil (a correção pedida pelo auditor), então os devolvidos também
-- vão; sem ele (a migração dos dados), o devolvido espera o titular salvar o perfil. Um evento `solicitado` por brinde
-- (`p_por` nulo: o sistema) e um aviso no sino. Devolve quantos. Quem chama já travou o perfil (BD-04); os resgates
-- são travados aqui, por id.
create function private.liberar_brindes(p_user uuid, p_por uuid, p_com_devolvidos boolean)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_perfil public.profiles;
  v_dias   integer := (private.setting('prazo_postagem_dias') #>> '{}')::integer;
  v_agora  timestamptz := now();
  v_n      integer;
begin
  if not private.perfil_pronto_para_entrega(p_user) then
    return 0;
  end if;
  select * into v_perfil from public.profiles p where p.id = p_user;
  perform 1 from public.redemptions d
   where d.user_id = p_user and d.origem = 'faixa' and d.status = 'disponivel' and d.entrega = 'casa'
     and (p_com_devolvidos or d.correcao_pedida is null)
   order by d.id
     for update;
  with liberados as (
    update public.redemptions d
       set status = 'solicitado', endereco_enc = v_perfil.endereco_enc, endereco_hash = v_perfil.endereco_hash,
           telefone_enc = v_perfil.telefone_enc, confirmado_em = v_agora,
           prazo_postagem_ate = v_agora + make_interval(days => v_dias),
           correcao_pedida = null, correcao_pedida_em = null, updated_at = v_agora
     where d.user_id = p_user and d.origem = 'faixa' and d.status = 'disponivel' and d.entrega = 'casa'
       and (p_com_devolvidos or d.correcao_pedida is null)
    returning d.id
  )
  insert into public.redemption_events (redemption_id, user_id, status, por)
  select l.id, p_user, 'solicitado', p_por from liberados l order by l.id;
  get diagnostics v_n = row_count;
  if v_n = 1 then
    perform private.notify(p_user, 'brinde_liberado', 'Brinde liberado para envio',
                           'Seu endereço e seu celular estão no Perfil: o brinde foi para a conferência e será postado '
                           || 'em até ' || v_dias || ' dias.');
  elsif v_n > 1 then
    perform private.notify(p_user, 'brinde_liberado', v_n || ' brindes liberados para envio',
                           'Seu endereço e seu celular estão no Perfil: os brindes foram para a conferência e serão '
                           || 'postados em até ' || v_dias || ' dias.');
  end if;
  return v_n;
end
$$;
comment on function private.liberar_brindes(uuid, uuid, boolean) is
  'regulamento_vs3: com o perfil completo, os brindes aguardando (`disponivel`) do titular vão para a conferência, com '
  'a cópia do endereço e do celular e o prazo de 30 dias da liberação. Quem chama travou o perfil.';

-- =====================================================================================================================
-- 3. A concessão: `solicitado` com o perfil completo, `disponivel` sem (mesma assinatura da resgate_confirmado)
-- =====================================================================================================================
-- Quem chama já travou o perfil (a aprovação do cupom e a ativação da faixa) e atualiza o contador do produto depois
-- (ordem de travas).
create or replace function private.conceder_brinde(p_user uuid, p_reward bigint, p_nome text, p_faixa integer, p_actor uuid)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_perfil public.profiles;
  v_dias   integer := (private.setting('prazo_postagem_dias') #>> '{}')::integer;
  v_agora  timestamptz := now();
  v_id     bigint;
  v_status text := 'disponivel';
begin
  if private.perfil_pronto_para_entrega(p_user) then
    v_status := 'solicitado';
    select * into v_perfil from public.profiles p where p.id = p_user;
    insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, idempotency_key, origem,
                                    endereco_enc, endereco_hash, telefone_enc, confirmado_em, prazo_postagem_ate)
    values (p_user, p_reward, p_faixa, 'solicitado', 'casa', gen_random_uuid(), 'faixa', v_perfil.endereco_enc,
            v_perfil.endereco_hash, v_perfil.telefone_enc, v_agora, v_agora + make_interval(days => v_dias))
    returning id into v_id;
    -- Liberado pelo sistema, na própria concessão.
    insert into public.redemption_events (redemption_id, user_id, status, por) values (v_id, p_user, 'solicitado', null);
    perform private.notify(p_user, 'brinde_concedido', 'Faixa de ' || p_faixa || ' pontos atingida!',
                           'Você ganhou: ' || p_nome || '. Seu brinde foi para a conferência e será postado em até '
                           || v_dias || ' dias.');
  else
    insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, idempotency_key, origem)
    values (p_user, p_reward, p_faixa, 'disponivel', 'casa', gen_random_uuid(), 'faixa')
    returning id into v_id;
    insert into public.redemption_events (redemption_id, user_id, status, por) values (v_id, p_user, 'disponivel', p_actor);
    perform private.notify(p_user, 'brinde_concedido', 'Faixa de ' || p_faixa || ' pontos atingida!',
                           'Você ganhou: ' || p_nome || '. Cadastre endereço e celular no Perfil para receber o brinde.');
  end if;
  perform private.audit(p_actor, 'brinde_concedido', 'redemptions', v_id::text,
                        jsonb_build_object('faixa_pontos', p_faixa, 'status', v_status));
  return v_id;
end
$$;

-- =====================================================================================================================
-- 4. O perfil libera: `conta endereco definir` e `conta dados` (as versões da perfil_editavel, mais a liberação)
-- =====================================================================================================================
create or replace function public.set_profile_address(p_user_id uuid, p_session_id uuid, p_endereco_enc text, p_endereco_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_status    text;
  v_em        timestamptz := now();
  v_n         integer;
  v_liberados integer;
  v_logistica integer;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_endereco_enc is null or p_endereco_hash is null then
    raise exception 'address_required' using errcode = '22023';
  end if;
  if p_endereco_enc !~ '^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$' or char_length(p_endereco_enc) > 2048
     or p_endereco_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  -- Travas (BD-04): perfil → resgates (por id).
  select p.status into v_status from public.profiles p where p.id = p_user_id and p.anonimizado_em is null for no key update;
  if v_status is null then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  if v_status = 'bloqueado' then
    raise exception 'account_blocked' using errcode = '42501';
  end if;

  update public.profiles p
     set endereco_enc = p_endereco_enc, endereco_hash = p_endereco_hash, endereco_em = v_em
   where p.id = p_user_id;

  -- O endereço novo vale para os brindes em conferência com entrega em casa (perfil_editavel, S-11).
  perform 1 from public.redemptions d
   where d.user_id = p_user_id and d.status = 'solicitado' and d.entrega = 'casa'
   order by d.id
     for update;
  with copiados as (
    update public.redemptions d set endereco_enc = p_endereco_enc, endereco_hash = p_endereco_hash, updated_at = v_em
     where d.user_id = p_user_id and d.status = 'solicitado' and d.entrega = 'casa'
    returning d.id
  )
  insert into public.redemption_events (redemption_id, user_id, status, por)
  select c.id, p_user_id, 'dados_atualizados', p_user_id from copiados c order by c.id;
  get diagnostics v_n = row_count;

  -- regulamento_vs3: com o endereço e o celular no perfil, os brindes aguardando vão para a conferência.
  v_liberados := private.liberar_brindes(p_user_id, p_user_id, true);

  -- Só os de entrega em casa: a retirada não tem endereço a corrigir.
  select count(*)::integer into v_logistica
    from public.redemptions d
   where d.user_id = p_user_id and d.status in ('aprovado', 'separado', 'enviado') and d.entrega = 'casa';
  perform private.avisar_dados_alterados(p_user_id, array['endereco']);
  perform private.audit(p_user_id, 'endereco_definido', 'profiles', p_user_id::text,
                        jsonb_build_object('brindes_atualizados', v_n, 'brindes_liberados', v_liberados));
  return jsonb_build_object('ok', true, 'atualizado_em', v_em, 'brindes_liberados', v_liberados, 'brindes_atualizados', v_n,
                            'brindes_com_a_logistica', v_logistica);
end
$$;

create or replace function public.set_profile_data(p_user_id uuid, p_session_id uuid, p_nome text, p_nascimento date,
                                                   p_telefone_enc text, p_uf text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_perfil    public.profiles;
  v_nome      text := btrim(p_nome);
  v_alterados text[] := array[]::text[];
  v_n         integer := 0;
  v_liberados integer;
  v_logistica integer;
  v_agora     timestamptz := now();
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  -- Como no cadastro (`create_profile`): nome de 3 a 120 caracteres sem os espaços das pontas; nascimento
  -- obrigatório; celular e UF juntos, na forma da cifra do `cripto/` (até 512, o limite do pedido) e da UF.
  if v_nome is null or char_length(v_nome) not between 3 and 120 or p_nascimento is null
     or (p_telefone_enc is null) <> (p_uf is null)
     or (p_telefone_enc is not null
         and (p_telefone_enc !~ '^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'
              or char_length(p_telefone_enc) > 512 or p_uf !~ '^[A-Z]{2}$')) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  -- Travas (BD-04): perfil → resgates (por id).
  select * into v_perfil from public.profiles p where p.id = p_user_id and p.anonimizado_em is null for no key update;
  if not found then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  if v_perfil.status = 'bloqueado' then
    raise exception 'account_blocked' using errcode = '42501';
  end if;
  -- Regulamento 5.1 (18 anos no fuso de São Paulo, parâmetro `idade_minima`): abaixo, nada é gravado.
  if not private.idade_ok(p_nascimento) then
    return jsonb_build_object('ok', false, 'motivo', 'inelegivel');
  end if;

  if v_nome is distinct from v_perfil.nome then
    v_alterados := array_append(v_alterados, 'nome');
  end if;
  if p_nascimento is distinct from v_perfil.nascimento then
    v_alterados := array_append(v_alterados, 'nascimento');
  end if;
  -- A cifra muda a cada vez (IV novo): celular informado conta como alterado.
  if p_telefone_enc is not null then
    v_alterados := array_append(v_alterados, 'celular');
  end if;
  -- Os brindes que já estão com a logística não mudam: a tela orienta falar com o atendimento.
  select count(*)::integer into v_logistica
    from public.redemptions d
   where d.user_id = p_user_id and d.status in ('aprovado', 'separado', 'enviado');
  if cardinality(v_alterados) = 0 then
    return jsonb_build_object('ok', true, 'alterados', '[]'::jsonb, 'brindes_atualizados', 0, 'brindes_liberados', 0,
                              'brindes_com_a_logistica', v_logistica);
  end if;

  update public.profiles p
     set nome = v_nome, nascimento = p_nascimento,
         telefone_enc = coalesce(p_telefone_enc, p.telefone_enc), uf = coalesce(p_uf, p.uf)
   where p.id = p_user_id;

  -- O celular novo vale também para os brindes ainda em conferência (decisão de 13/11), um evento por brinde. Os que
  -- já passaram da conferência não mudam: o pedido confirmado antes da resgate_celular não guarda o celular, e a
  -- logística e a conferência leem o do perfil no lugar; ele recebe o celular de antes (o mesmo que a logística já
  -- via), para a troca não chegar lá. Sem celular no perfil, não havia o que ver: nada a guardar.
  if p_telefone_enc is not null then
    perform 1 from public.redemptions d
     where d.user_id = p_user_id
       and (d.status = 'solicitado'
            or (d.status in ('aprovado', 'separado', 'enviado', 'entregue', 'nao_entregue') and d.telefone_enc is null))
     order by d.id
       for update;
    if v_perfil.telefone_enc is not null then
      update public.redemptions d set telefone_enc = v_perfil.telefone_enc
       where d.user_id = p_user_id and d.status in ('aprovado', 'separado', 'enviado', 'entregue', 'nao_entregue')
         and d.telefone_enc is null;
    end if;
    with copiados as (
      update public.redemptions d set telefone_enc = p_telefone_enc, updated_at = v_agora
       where d.user_id = p_user_id and d.status = 'solicitado'
      returning d.id
    )
    insert into public.redemption_events (redemption_id, user_id, status, por)
    select c.id, p_user_id, 'dados_atualizados', p_user_id from copiados c order by c.id;
    get diagnostics v_n = row_count;
  end if;

  -- regulamento_vs3: com o endereço e o celular no perfil, os brindes aguardando vão para a conferência (depois da
  -- cópia acima: o brinde liberado agora já leva o celular novo e não ganha `dados_atualizados`).
  v_liberados := private.liberar_brindes(p_user_id, p_user_id, true);

  perform private.avisar_dados_alterados(p_user_id, v_alterados);
  perform private.audit(p_user_id, 'perfil_alterado', 'profiles', p_user_id::text,
                        jsonb_build_object('campos', to_jsonb(v_alterados), 'brindes_atualizados', v_n,
                                           'brindes_liberados', v_liberados));
  return jsonb_build_object('ok', true, 'alterados', to_jsonb(v_alterados), 'brindes_atualizados', v_n,
                            'brindes_liberados', v_liberados, 'brindes_com_a_logistica', v_logistica);
end
$$;

-- =====================================================================================================================
-- 5. Sai a confirmação do resgate (e o e-mail que só ela enfileirava)
-- =====================================================================================================================
drop function public.confirm_redemption(uuid, uuid, bigint, text, text, boolean, text, text);
drop function private.enfileirar_resgate_confirmado(uuid, jsonb);

-- =====================================================================================================================
-- 6. Trechos das funções em vigor: o "Devolver", o filtro da logística, a fila de e-mails, alertas e auditoria
-- =====================================================================================================================
do $$
declare
  v_def   text;
  v_antes text;
begin
  -- O aviso do "Devolver" (return_redemption, em vigor desde a gestao_audita): corrige no Perfil, sem confirmar, e o
  -- título deixa de falar em "resgate".
  v_def := pg_get_functiondef('public.return_redemption(uuid, uuid, bigint, text)'::regprocedure);
  -- O aviso cabe nos 500 caracteres cortando só o texto do auditor: a instrução vai sempre inteira (o nome da faixa tem
  -- até 80 caracteres).
  v_antes := $t$left(v_w.nome || ' · ' || v_texto || ' Depois, confirme a entrega de novo.', 500)$t$;
  if (char_length(v_def) - char_length(replace(v_def, v_antes, ''))) / char_length(v_antes) <> 1 then
    raise exception 'regulamento_vs3: return_redemption fora do esperado (texto)';
  end if;
  v_def := replace(v_def, v_antes,
                   $t$v_w.nome || ' · ' || left(v_texto, greatest(500 - char_length(v_w.nome || ' · '$t$
                   || $t$ || ' Corrija no Perfil: o brinde volta para a conferência quando o perfil for salvo.'), 0))$t$
                   || chr(10)
                   || $t$                         || ' Corrija no Perfil: o brinde volta para a conferência quando o perfil for salvo.'$t$);
  v_antes := $t$'Corrija o resgate do seu brinde'$t$;
  if (char_length(v_def) - char_length(replace(v_def, v_antes, ''))) / char_length(v_antes) <> 1 then
    raise exception 'regulamento_vs3: return_redemption fora do esperado (título)';
  end if;
  execute replace(v_def, v_antes, $t$'Corrija os dados de entrega do seu brinde'$t$);

  -- D30 (a decisão humana vale para o dado que o auditor viu; perfil_editavel, seção 5): com a liberação automática, o
  -- pedido devolvido volta a `solicitado` com dados novos (evento `solicitado` do titular), sem `dados_atualizados`. A
  -- versão vista na abertura (`redemption_review_detail`) passa a ser o maior id entre os eventos `dados_atualizados` e
  -- `solicitado` do pedido, e a confirmação (`release_redemption`) recusa (`redemption_changed`) quando há evento de um
  -- dos dois depois da última abertura de quem confirma. O brinde que nasce `solicitado` tem o evento antes de qualquer
  -- abertura: abrir e confirmar continua passando; só quem não abriu depois da última liberação ou troca abre de novo.
  v_def := pg_get_functiondef('public.redemption_review_detail(uuid, uuid, bigint)'::regprocedure);
  v_antes := $t$  -- perfil_editavel: a versão vista (o último `dados_atualizados`; 0 sem troca), que a confirmação confere.$t$;
  if (char_length(v_def) - char_length(replace(v_def, v_antes, ''))) / char_length(v_antes) <> 1 then
    raise exception 'regulamento_vs3: redemption_review_detail fora do esperado (comentário)';
  end if;
  v_def := replace(v_def, v_antes,
                   $t$  -- perfil_editavel e regulamento_vs3: a versão vista (o último `dados_atualizados` ou `solicitado`), que a$t$
                   || chr(10) || $t$  -- confirmação confere.$t$);
  v_antes := $t$e.redemption_id = p_id and e.status = 'dados_atualizados'$t$;
  if (char_length(v_def) - char_length(replace(v_def, v_antes, ''))) / char_length(v_antes) <> 1 then
    raise exception 'regulamento_vs3: redemption_review_detail fora do esperado (versão)';
  end if;
  execute replace(v_def, v_antes, $t$e.redemption_id = p_id and e.status in ('dados_atualizados', 'solicitado')$t$);

  v_def := pg_get_functiondef('public.release_redemption(uuid, uuid, bigint)'::regprocedure);
  v_antes := $t$  -- perfil_editavel: o titular trocou o endereço ou o celular depois da última abertura de quem confirma.$t$;
  if (char_length(v_def) - char_length(replace(v_def, v_antes, ''))) / char_length(v_antes) <> 1 then
    raise exception 'regulamento_vs3: release_redemption fora do esperado (comentário)';
  end if;
  v_def := replace(v_def, v_antes,
                   $t$  -- perfil_editavel e regulamento_vs3: o titular trocou o endereço ou o celular, ou o pedido foi liberado$t$
                   || chr(10) || $t$  -- de novo, depois da última abertura de quem confirma.$t$);
  v_antes := $t$e.redemption_id = p_id and e.status = 'dados_atualizados'$t$;
  if (char_length(v_def) - char_length(replace(v_def, v_antes, ''))) / char_length(v_antes) <> 1 then
    raise exception 'regulamento_vs3: release_redemption fora do esperado (versão)';
  end if;
  v_def := replace(v_def, v_antes, $t$e.redemption_id = p_id and e.status in ('dados_atualizados', 'solicitado')$t$);
  -- O aviso da conferência fala do brinde (sem "resgate"); o tipo e o corpo (o protocolo) ficam.
  v_antes := $t$'Seu resgate foi aprovado'$t$;
  if (char_length(v_def) - char_length(replace(v_def, v_antes, ''))) / char_length(v_antes) <> 1 then
    raise exception 'regulamento_vs3: release_redemption fora do esperado (aviso)';
  end if;
  execute replace(v_def, v_antes, $t$'Seu brinde foi conferido'$t$);

  -- O aviso de cada passo da logística (advance_redemption, em vigor desde a resgate_v2): um título por passo, sem
  -- "resgate" nem o status cru; o tipo (`resgate_<status>`) e o corpo (protocolo e rastreio) ficam.
  v_def := pg_get_functiondef('public.advance_redemption(uuid, uuid, bigint, text)'::regprocedure);
  v_antes := $t$'Seu resgate foi ' || v_novo$t$;
  if (char_length(v_def) - char_length(replace(v_def, v_antes, ''))) / char_length(v_antes) <> 1 then
    raise exception 'regulamento_vs3: advance_redemption fora do esperado (aviso)';
  end if;
  execute replace(v_def, v_antes,
                  $t$case v_novo when 'separado' then 'Seu brinde está sendo separado'$t$
                  || $t$ when 'enviado' then 'Seu brinde foi enviado' else 'Seu brinde foi entregue' end$t$);

  -- O filtro da logística aceita o desfecho novo (em vigor desde a auditoria_resgates).
  v_def := pg_get_functiondef('public.redemptions_for_logistics(uuid, uuid, text, text, bigint, integer)'::regprocedure);
  v_antes := $t$'enviado', 'entregue', 'cancelado'))$t$;
  if (char_length(v_def) - char_length(replace(v_def, v_antes, ''))) / char_length(v_antes) <> 1 then
    raise exception 'regulamento_vs3: redemptions_for_logistics fora do esperado';
  end if;
  execute replace(v_def, v_antes, $t$'enviado', 'entregue', 'nao_entregue', 'cancelado'))$t$);

  -- A fila de e-mails aceita o aviso do 9.11: `{protocolo}` e nada mais (em vigor desde a lgpd_gestao).
  v_def := pg_get_functiondef('private.email_saida_dados_validos(text, jsonb)'::regprocedure);
  v_antes := $t$  if p_modelo is distinct from 'resgate_confirmado' then$t$;
  if (char_length(v_def) - char_length(replace(v_def, v_antes, ''))) / char_length(v_antes) <> 1 then
    raise exception 'regulamento_vs3: email_saida_dados_validos fora do esperado';
  end if;
  execute replace(v_def, v_antes,
                  $t$  -- regulamento_vs3: brinde não entregue depois de 3 tentativas (9.11), só com o protocolo.$t$ || chr(10)
                  || $t$  if p_modelo = 'brinde_nao_entregue' then$t$ || chr(10)
                  || $t$    return not exists (select 1 from jsonb_object_keys(p_dados) as k (chave) where k.chave <> 'protocolo')$t$ || chr(10)
                  || $t$       and coalesce(p_dados ->> 'protocolo', '') ~ '^BALY-2026-[0-9]{6,12}$';$t$ || chr(10)
                  || $t$  end if;$t$ || chr(10)
                  || $t$  -- O modelo antigo `resgate_confirmado` continua aceito para as linhas de antes da regulamento_vs3.$t$ || chr(10)
                  || v_antes);

  -- Os dois desfechos viram alerta à gestão (em vigor desde a lgpd_gestao).
  v_def := pg_get_functiondef('private.acoes_de_alerta()'::regprocedure);
  v_antes := $t$'lgpd_respondido']::text[]$t$;
  if (char_length(v_def) - char_length(replace(v_def, v_antes, ''))) / char_length(v_antes) <> 1 then
    raise exception 'regulamento_vs3: acoes_de_alerta fora do esperado';
  end if;
  execute replace(v_def, v_antes, $t$'lgpd_respondido', 'brinde_nao_entregue', 'brinde_reenvio']::text[]$t$);

  -- Chaves mostradas no painel da auditoria: os desfechos e os brindes liberados pela edição do perfil.
  v_def := pg_get_functiondef('private.audit_chaves(text)'::regprocedure);
  v_antes := $t$    when 'perfil_alterado'            then array['campos', 'brindes_atualizados']$t$;
  if (char_length(v_def) - char_length(replace(v_def, v_antes, ''))) / char_length(v_antes) <> 1 then
    raise exception 'regulamento_vs3: audit_chaves (perfil_alterado) fora do esperado';
  end if;
  v_def := replace(v_def, v_antes,
                   $t$    when 'perfil_alterado'            then array['campos', 'brindes_atualizados', 'brindes_liberados']$t$);
  v_antes := $t$    else array[]::text[]$t$;
  if (char_length(v_def) - char_length(replace(v_def, v_antes, ''))) / char_length(v_antes) <> 1 then
    raise exception 'regulamento_vs3: audit_chaves fora do esperado';
  end if;
  execute replace(v_def, v_antes,
                  $t$    when 'brinde_nao_entregue'        then array['de', 'para']$t$ || chr(10)
                  || $t$    when 'brinde_reenvio'             then array['de', 'para', 'rastreio_anterior']$t$ || chr(10)
                  || v_antes);
end
$$;

-- =====================================================================================================================
-- 7. Os dois desfechos do brinde enviado (só a logística, como o `advance_redemption`)
-- =====================================================================================================================
-- `logistica nao-entregue` (9.11): depois de 3 tentativas dos Correios, o brinde enviado é encerrado como não entregue,
-- sem reenvio. Só de `enviado`. Avisa no sino e por e-mail (só o protocolo) e alerta a gestão. Não recusa a conta
-- restrita (é o registro de um fato, como o cancelamento); o estoque não muda (a unidade saiu).
create function public.close_redemption_undelivered(p_actor uuid, p_session_id uuid, p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_red  public.redemptions;
  v_dono uuid;
begin
  if not private.papel(p_actor, p_session_id, 'logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select d.user_id into v_dono from public.redemptions d where d.id = p_id;
  if v_dono is null then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  -- Travas (BD-04): perfil (for share, como a logística) → resgate.
  perform 1 from public.profiles p where p.id = v_dono for share;
  select * into v_red from public.redemptions d where d.id = p_id for update;
  if v_red.status <> 'enviado' then
    raise exception 'redemption_final';
  end if;

  update public.redemptions d set status = 'nao_entregue', updated_at = now() where d.id = p_id;
  insert into public.redemption_events (redemption_id, user_id, status, por) values (p_id, v_dono, 'nao_entregue', p_actor);
  perform private.alertar_gestao(p_actor, 'brinde_nao_entregue', 'redemptions', p_id::text,
                                 jsonb_build_object('de', 'enviado', 'para', 'nao_entregue'));
  perform private.notify(v_dono, 'brinde_nao_entregue', 'Seu brinde não foi entregue',
                         v_red.protocolo || ' · os Correios fizeram 3 tentativas de entrega sem sucesso. Pelo '
                         || 'regulamento (9.11), o brinde não é reenviado.');
  insert into private.email_saida (user_id, modelo, dados)
  values (v_dono, 'brinde_nao_entregue', jsonb_build_object('protocolo', v_red.protocolo));
  return jsonb_build_object('ok', true, 'id', p_id, 'protocolo', v_red.protocolo, 'status', 'nao_entregue');
end
$$;

-- `logistica reenviar` (9.9): o brinde enviado e extraviado ou avariado volta para a separação e é enviado de novo. Só
-- de `enviado`; conta própria ou ligada à de quem reenvia é recusada (devolvida, com alerta à gestão:
-- `private.barrar_conflito_resgate`, a barreira da conferência), e a conta restrita, como no avanço
-- (`private.dono_liberado`). O rastreio antigo vai para a
-- auditoria (com alerta à gestão) e o pedido fica sem rastreio, para o envio novo levar o dele. O prazo de postagem não
-- muda; o estoque também não (a unidade nova é ajuste da logística).
create function public.resend_redemption(p_actor uuid, p_session_id uuid, p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_red  public.redemptions;
  v_dono uuid;
  v_conf jsonb;
begin
  if not private.papel(p_actor, p_session_id, 'logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select d.user_id into v_dono from public.redemptions d where d.id = p_id;
  if v_dono is null then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  v_conf := private.barrar_conflito_resgate(p_actor, p_id, v_dono, 'reenviar');
  if v_conf is not null then
    return v_conf;
  end if;
  -- Travas (BD-04): perfil (for share, em `dono_liberado`) → resgate.
  perform private.dono_liberado(v_dono);
  select * into v_red from public.redemptions d where d.id = p_id for update;
  if v_red.status <> 'enviado' then
    raise exception 'redemption_final';
  end if;

  update public.redemptions d set status = 'separado', rastreio = null, updated_at = now() where d.id = p_id;
  insert into public.redemption_events (redemption_id, user_id, status, por) values (p_id, v_dono, 'separado', p_actor);
  perform private.alertar_gestao(p_actor, 'brinde_reenvio', 'redemptions', p_id::text,
                                 jsonb_build_object('de', 'enviado', 'para', 'separado', 'rastreio_anterior', v_red.rastreio));
  perform private.notify(v_dono, 'brinde_reenvio', 'Seu brinde será enviado de novo',
                         v_red.protocolo || ' · o envio anterior teve extravio, avaria ou falha na entrega da operação '
                         || 'logística. Vamos enviar de novo, com um novo código de rastreio.');
  return jsonb_build_object('ok', true, 'id', p_id, 'protocolo', v_red.protocolo, 'status', 'separado');
end
$$;

-- =====================================================================================================================
-- 8. Os `disponivel` de hoje entram no fluxo novo (prazo de 30 dias a partir daqui; o evento é do sistema)
-- =====================================================================================================================
-- Todo titular com brinde aguardando e perfil completo tem os aguardando liberados, menos os devolvidos pelo auditor
-- (`correcao_pedida`): esses esperam o titular salvar o perfil, como no fluxo normal. Em função (o pgTAP 042 a confere);
-- devolve quantos brindes liberou.
create function private.liberar_aguardando_da_migracao()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_user uuid;
  v_n    integer := 0;
begin
  for v_user in
    select distinct d.user_id
      from public.redemptions d
     where d.origem = 'faixa' and d.status = 'disponivel' and d.entrega = 'casa' and d.correcao_pedida is null
     order by d.user_id
  loop
    -- Travas (BD-04): perfil → resgates (dentro de `liberar_brindes`).
    perform 1 from public.profiles p where p.id = v_user for no key update;
    v_n := v_n + private.liberar_brindes(v_user, null, false);
  end loop;
  return v_n;
end
$$;
comment on function private.liberar_aguardando_da_migracao() is
  'regulamento_vs3 (só a migração): libera os brindes aguardando de quem já tem o perfil completo, menos os devolvidos.';

do $$
begin
  perform private.liberar_aguardando_da_migracao();
end
$$;

-- Ninguém mais chama a confirmação apagada nem a fila dela.
do $$
begin
  if exists (select 1 from pg_proc p
              where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
                and p.prosrc ~ '(public\.confirm_redemption|private\.enfileirar_resgate_confirmado)\s*\(') then
    raise exception 'regulamento_vs3: ainda há função que chama a confirmação do resgate apagada';
  end if;
end
$$;

-- =====================================================================================================================
-- 9. Quem executa: só o servidor (service_role)
-- =====================================================================================================================
revoke execute on function
  private.perfil_pronto_para_entrega(uuid),
  private.liberar_brindes(uuid, uuid, boolean),
  private.liberar_aguardando_da_migracao()
  from public, anon, authenticated, service_role;

revoke execute on function
  public.close_redemption_undelivered(uuid, uuid, bigint),
  public.resend_redemption(uuid, uuid, bigint)
  from public, anon, authenticated;
grant execute on function
  public.close_redemption_undelivered(uuid, uuid, bigint),
  public.resend_redemption(uuid, uuid, bigint)
  to service_role;

comment on function public.close_redemption_undelivered(uuid, uuid, bigint) is
  'logistica nao-entregue (só logística): enviado → nao_entregue depois de 3 tentativas dos Correios, sem reenvio '
  '(regulamento 9.11); sino, e-mail só com o protocolo e alerta à gestão.';
comment on function public.resend_redemption(uuid, uuid, bigint) is
  'logistica reenviar (só logística): enviado extraviado ou avariado → separado, para enviar de novo (regulamento 9.9); '
  'o rastreio antigo vai para a auditoria (alerta à gestão) e o pedido fica sem rastreio.';
comment on function public.set_profile_address(uuid, uuid, text, text) is
  'conta endereco definir: o endereço do perfil, o dos brindes em conferência e, com o celular, a liberação dos brindes '
  'aguardando (regulamento_vs3).';
comment on function public.set_profile_data(uuid, uuid, text, date, text, text) is
  'conta dados: nome, nascimento e celular (S-11); o celular dos brindes em conferência e, com o endereço, a liberação '
  'dos brindes aguardando (regulamento_vs3).';
