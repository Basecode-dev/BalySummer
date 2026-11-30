-- corrigir_cupom_aprovado (S-26, P-363 e P-174, 30/11/2026; decisões do responsável): a gestão corrige os pontos de um
-- cupom já aprovado, para mais ou para menos (até zero, que estorna o cupom), pela tela do cupom na planilha.
--
--   1. Só a gestão (como o Reavaliar), uma correção por cupom, com a foto vista, o conflito de interesse barrado, a
--      justificativa (10 a 200 caracteres, fora da auditoria) e o alerta à gestão.
--   2. Os itens corrigidos usam os pontos de cada produto vigentes no envio do cupom (D14).
--   3. Para mais: a diferença até o teto de 200 (`complemento_cupom`, tipo novo do livro-razão) e as faixas alcançadas
--      na hora. Para menos: sai só o que este cupom creditou (`estorno_cupom`, que já existia); os outros cupons não são
--      recalculados.
--   4. O brinde de uma faixa que deixa de ser alcançada é cancelado na hora se ainda não foi enviado (volta ao estoque,
--      com o aviso de cancelamento que já existe); o enviado, entregue ou não entregue fica, com alerta à gestão. O
--      cancelado pela correção não impede uma nova concessão quando o participante voltar à faixa.
--
-- Os itens declarados (`receipt_items`) não mudam; os pontos do cupom (`pontos_aprovados` e `pontos_creditados`) passam
-- a ser os corrigidos, e os de antes ficam em `private.receipt_correcoes`. Funções novas, D34: `security definer`,
-- `search_path = ''`, só `service_role`, sessão e papel conferidos no banco. As funções que já existem e só ganham um
-- trecho são alteradas pela troca do texto da definição vigente, conferindo quantas vezes o trecho aparece.
set lock_timeout = '5s';

-- Segura as aprovações de cupom e a faixa retroativa (que concedem faixas) até o fim da migração: a regra nova da
-- concessão entra inteira, sem concessão no meio.
select pg_advisory_xact_lock(hashtextextended('baly:faixas', 0));

-- Troca um trecho da definição vigente de uma função, conferindo que ele aparece exatamente `p_vezes` vezes. Só desta
-- migração.
create function private.s26_trocar(p_funcao regprocedure, p_de text, p_para text, p_vezes integer default 1)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_def text := pg_get_functiondef(p_funcao);
  v_n   integer := (char_length(v_def) - char_length(replace(v_def, p_de, ''))) / char_length(p_de);
begin
  if v_n <> p_vezes then
    raise exception 'corrigir_cupom_aprovado: % tem % ocorrência(s) do trecho (esperadas %): %', p_funcao, v_n,
      p_vezes, left(p_de, 80);
  end if;
  execute replace(v_def, p_de, p_para);
end
$$;

-- =====================================================================================================================
-- 1. O livro-razão: o complemento do cupom
-- =====================================================================================================================
-- Os CHECKs trocados entram `not valid` e são validados logo depois, na mesma transação (o `drop constraint` já
-- segura a tabela até o fim da migração; as tabelas da produção ainda são pequenas).
alter table public.points_ledger
  drop constraint points_ledger_tipo_check,
  drop constraint points_ledger_sinal_do_tipo,
  drop constraint points_ledger_origem_do_tipo,
  add constraint points_ledger_tipo_check
    check (tipo in ('credito_cupom', 'complemento_cupom', 'estorno_cupom', 'debito_resgate', 'devolucao_resgate'))
    not valid,
  add constraint points_ledger_sinal_do_tipo check (
    (tipo in ('credito_cupom', 'complemento_cupom', 'devolucao_resgate') and valor > 0)
    or (tipo in ('estorno_cupom', 'debito_resgate') and valor < 0)) not valid,
  add constraint points_ledger_origem_do_tipo check (
    (tipo in ('credito_cupom', 'complemento_cupom', 'estorno_cupom') and receipt_id is not null and redemption_id is null)
    or (tipo in ('debito_resgate', 'devolucao_resgate') and redemption_id is not null and receipt_id is null)) not valid;
alter table public.points_ledger validate constraint points_ledger_tipo_check;
alter table public.points_ledger validate constraint points_ledger_sinal_do_tipo;
alter table public.points_ledger validate constraint points_ledger_origem_do_tipo;
-- Uma correção por cupom: um complemento ou um estorno (o índice do estorno já existe).
create unique index points_ledger_um_complemento_por_cupom on public.points_ledger (receipt_id)
  where tipo = 'complemento_cupom';

-- O complemento soma no acumulado, como o crédito e o estorno.
select private.s26_trocar('private.apply_ledger_entry()'::regprocedure,
  $t$case when new.tipo in ('credito_cupom', 'estorno_cupom') then new.valor else 0 end$t$,
  $t$case when new.tipo in ('credito_cupom', 'complemento_cupom', 'estorno_cupom') then new.valor else 0 end$t$);

-- =====================================================================================================================
-- 2. O cupom corrigido e o registro da correção
-- =====================================================================================================================
-- Coluna com valor padrão constante: só metadado, sem regravar a tabela.
alter table public.receipts add column correcao_gestao boolean not null default false;
comment on column public.receipts.correcao_gestao is
  'S-26: os pontos do cupom aprovado foram corrigidos pela gestão (os de antes em private.receipt_correcoes). Só o '
  'corrigido pode ter pontos aprovados acima dos declarados.';
alter table public.receipts
  drop constraint receipts_aprovado_ate_o_declarado,
  add constraint receipts_aprovado_ate_o_declarado
    check (pontos_aprovados is null
           or (pontos_aprovados >= 0 and (correcao_gestao or pontos_aprovados <= pontos_declarados))) not valid;
alter table public.receipts validate constraint receipts_aprovado_ate_o_declarado;

create table private.receipt_correcoes (
  receipt_id         bigint primary key references public.receipts (id),
  -- Os itens como estavam (declarados, com a quantidade aprovada) e os corrigidos, com os pontos de cada produto no
  -- envio do cupom: [{sku, qtd, pontos_unit}] (vazia quando a correção zera o cupom).
  itens_antes        jsonb not null check (jsonb_typeof(itens_antes) = 'array'),
  itens              jsonb not null check (jsonb_typeof(itens) = 'array'),
  pontos_antes       integer not null check (pontos_antes >= 0),
  creditados_antes   integer not null check (creditados_antes >= 0),
  pontos_depois      integer not null check (pontos_depois >= 0),
  creditados_depois  integer not null check (creditados_depois >= 0),
  -- O lançamento no livro-razão: +N (complemento), −N (estorno) ou 0 (o teto absorveu).
  lancamento         integer not null,
  brindes_concedidos integer not null default 0 check (brindes_concedidos >= 0),
  brindes_cancelados integer not null default 0 check (brindes_cancelados >= 0),
  brindes_mantidos   integer not null default 0 check (brindes_mantidos >= 0),
  -- Texto livre da gestão (a tela avisa: sem dado pessoal). Fica aqui, fora da auditoria (como o da reavaliação).
  justificativa      text not null check (char_length(justificativa) between 10 and 200),
  -- Sem chave estrangeira, como na auditoria: o registro não muda se a pessoa da equipe sair.
  corrigido_por      uuid not null,
  corrigido_em       timestamptz not null default now(),
  constraint receipt_correcoes_muda_os_pontos check (pontos_depois <> pontos_antes),
  constraint receipt_correcoes_creditados check (creditados_depois <= pontos_depois)
);
comment on table private.receipt_correcoes is
  'Cupom aprovado que a gestão corrigiu na planilha de participantes (S-26): uma linha por cupom, com os itens e os '
  'pontos de antes e de depois, o lançamento, os brindes, a justificativa e quem corrigiu. Só inserção; sem acesso pela '
  'API.';
create trigger receipt_correcoes_no_update_delete
  before update or delete on private.receipt_correcoes
  for each row execute function private.forbid_change();
create trigger receipt_correcoes_no_truncate
  before truncate on private.receipt_correcoes
  for each statement execute function private.forbid_change();
alter table private.receipt_correcoes enable row level security;

-- =====================================================================================================================
-- 3. O brinde cancelado pela correção não impede uma nova concessão
-- =====================================================================================================================
alter table public.redemptions add column cancelado_na_correcao boolean not null default false;
comment on column public.redemptions.cancelado_na_correcao is
  'S-26: concessão cancelada porque a correção do cupom tirou o participante da faixa. Não conta como "já concedida": '
  'se ele voltar à faixa, ganha o brinde de novo (a cancelada por decisão da equipe continua contando).';

-- "Já concedida" (faixas_so_adm, item 4), na aprovação e na faixa retroativa.
select private.s26_trocar('private.conceder_faixas(uuid, integer, uuid)'::regprocedure,
  $t$(d.origem = 'faixa' or d.status <> 'cancelado')$t$,
  $t$((d.origem = 'faixa' and not d.cancelado_na_correcao) or d.status <> 'cancelado')$t$);
select private.s26_trocar('public.set_reward_active(uuid, uuid, bigint, boolean)'::regprocedure,
  $t$(d.origem = 'faixa' or d.status <> 'cancelado')$t$,
  $t$((d.origem = 'faixa' and not d.cancelado_na_correcao) or d.status <> 'cancelado')$t$, 2);

-- =====================================================================================================================
-- 4. A auditoria e o alerta
-- =====================================================================================================================
select private.s26_trocar('private.acoes_de_alerta()'::regprocedure,
  $t$]::text[];$t$,
  $t$, 'pontos_corrigidos']::text[];$t$);
select private.s26_trocar('private.audit_chaves(text)'::regprocedure,
  $t$    else array[]::text[]$t$,
  $t$    when 'cupom_corrigido_gestao'     then array['direcao', 'pontos_antes', 'pontos_depois', 'lancamento',
                                                     'brindes_concedidos', 'brindes_cancelados', 'brindes_mantidos']
    when 'pontos_corrigidos'          then array['direcao', 'pontos_antes', 'pontos_depois', 'lancamento',
                                                     'brindes_concedidos', 'brindes_cancelados', 'brindes_mantidos']
    else array[]::text[]$t$);
-- O brinde cancelado pela correção mostra o cupom que a causou (o cancelamento da equipe não tem a chave).
select private.s26_trocar('private.audit_chaves(text)'::regprocedure,
  $t$when 'resgate_cancelado'          then array['de', 'pontos']$t$,
  $t$when 'resgate_cancelado'          then array['de', 'pontos', 'cupom']$t$);

-- =====================================================================================================================
-- 5. A correção
-- =====================================================================================================================
-- Os pontos de um produto neste cupom (D14): o do item, se o cupom já o tem (congelado no envio, ou na correção do
-- participante, S-14); senão, o `pontos_antes` da primeira mudança do produto depois do envio; senão, o de agora.
create function private.pontos_no_cupom(p_id bigint, p_sku text)
returns integer
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select i.pontos_unit from public.receipt_items i where i.receipt_id = p_id and i.sku = p_sku),
    (select h.pontos_antes
       from public.product_points_history h
       join public.receipts r on r.id = p_id
      where h.sku = p_sku and h.at > r.created_at
      order by h.at, h.id
      limit 1),
    (select pr.pontos from public.products pr where pr.sku = p_sku));
$$;

-- Cancela, na correção, o brinde que deixou de ser devido: os mesmos efeitos do `cancel_redemption` (estoque da faixa,
-- da peça comum e do modelo, o evento, o alerta `resgate_cancelado` e o aviso ao participante), marcado como cancelado
-- na correção. Quem chama travou o resgate e o produto de resgate.
create function private.cancelar_brinde_na_correcao(p_actor uuid, p_red public.redemptions, p_receipt bigint)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update public.redemptions d
     set status = 'cancelado', cancelado_motivo = 'Correção dos pontos do cupom C-' || p_receipt || '.',
         cancelado_na_correcao = true, updated_at = now()
   where d.id = p_red.id;
  update public.reward_products w set reservado = w.reservado - 1 where w.id = p_red.reward_product_id;
  update private.reward_parts p set reservado = p.reservado - 1
   where p.id = (select w.peca_id from public.reward_products w where w.id = p_red.reward_product_id);
  update private.reward_models m set separado = m.separado - 1 where m.id = p_red.reward_model_id;
  insert into public.redemption_events (redemption_id, user_id, status, por)
  values (p_red.id, p_red.user_id, 'cancelado', p_actor);
  perform private.alertar_gestao(p_actor, 'resgate_cancelado', 'redemptions', p_red.id::text,
                                 jsonb_build_object('de', p_red.status, 'pontos', 0, 'cupom', 'C-' || p_receipt));
  perform private.notify(p_red.user_id, 'resgate_cancelado', 'Seu brinde foi cancelado',
                         p_red.protocolo || ' · fale com o atendimento da campanha para saber o motivo.');
end
$$;

-- `participantes corrigir-pontos` (só a gestão): os itens como estão na foto. Na ordem da `reapprove_receipt`: papel e
-- entrada → travas (faixas, perfil, cupom; depois resgates e produtos de resgate, por id) → só o aprovado, uma vez →
-- conflito de interesse (devolvido, com alerta) → foto vista por quem corrige nos últimos 30 minutos → conta ativa e
-- não impedida → os pontos novos (diferentes dos de agora) → o lançamento, as faixas e os brindes → aviso, auditoria e
-- alerta.
create function public.correct_approved_receipt(p_actor uuid, p_session_id uuid, p_id bigint, p_itens jsonb,
                                                p_justificativa text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_just       text := btrim(p_justificativa);
  v_teto       integer := (private.setting('max_pontos_cpf') #>> '{}')::integer;
  -- O teto por cupom (nulo hoje), como no envio e na correção do participante: os pontos do cupom são least(soma, teto).
  v_teto_cupom integer := (private.setting('max_pontos_cupom') #>> '{}')::integer;
  v_dono       uuid;
  v_situacao   text;
  v_r          public.receipts;
  v_conf       jsonb;
  v_itens      jsonb;
  v_pontos     integer;
  v_antes      integer;
  v_cred_antes integer;
  v_cred       integer;
  v_acumulado  integer;
  v_lanc       integer;
  v_concedidos integer := 0;
  v_cancelados integer := 0;
  v_mantidos   integer := 0;
  v_direcao    text;
  v_dados      jsonb;
  d            public.redemptions;
begin
  -- 1. Papel (só a gestão) e entrada: de 0 a 50 itens, produtos ativos do catálogo (ou já no cupom), sem repetir, de 1
  -- a 99 unidades.
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_just is null or char_length(v_just) not between 10 and 200 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) > 50 then
    raise exception 'correction_invalid' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_itens) as e (item)
              where jsonb_typeof(e.item) <> 'object'
                 or jsonb_typeof(e.item -> 'sku') is distinct from 'string'
                 or jsonb_typeof(e.item -> 'qtd') is distinct from 'number'
                 or (e.item ->> 'qtd') !~ '^[1-9][0-9]?$'
                 -- Produto ativo do catálogo, ou que já está no cupom (desativado depois da compra).
                 or not exists (select 1 from public.products pr
                                 where pr.sku = (e.item ->> 'sku')
                                   and (pr.ativo or exists (select 1 from public.receipt_items i
                                                             where i.receipt_id = p_id and i.sku = pr.sku))))
     or (select count(distinct e.item ->> 'sku') from jsonb_array_elements(p_itens) as e (item))
        <> jsonb_array_length(p_itens) then
    raise exception 'correction_invalid' using errcode = '22023';
  end if;

  -- 2. Travas (BD-04), como na reavaliação: faixas (consultiva, compartilhada) → perfil do dono (`for update`: o teto é
  -- lido sob a trava do perfil) → cupom.
  select r.user_id into v_dono from public.receipts r where r.id = p_id;
  if v_dono is null then
    raise exception 'receipt_not_found' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('baly:faixas', 0));
  select p.status into v_situacao from public.profiles p where p.id = v_dono for update;
  select * into v_r from public.receipts r where r.id = p_id for update;

  -- 3. Só o aprovado, uma correção por cupom.
  if v_r.status <> 'aprovado' then
    raise exception 'receipt_not_approved';
  end if;
  if v_r.correcao_gestao or exists (select 1 from private.receipt_correcoes c where c.receipt_id = p_id) then
    raise exception 'receipt_already_corrected';
  end if;

  -- 4. Conflito de interesse (devolvido e registrado, com alerta à gestão).
  v_conf := private.barrar_conflito(p_actor, p_id, v_dono, 'corrigir');
  if v_conf is not null then
    return v_conf;
  end if;

  -- 5. A foto em uso vista por quem corrige nos últimos 30 minutos.
  if not exists (select 1
                   from private.photo_views w
                   join private.receipt_photos f on f.id = w.photo_id and f.receipt_id = w.receipt_id
                  where w.receipt_id = p_id and w.staff_id = p_actor and w.at > now() - interval '30 minutes'
                    and f.ordem is not null) then
    raise exception 'photo_not_viewed';
  end if;

  -- 6. A conta: ativa (a sinalizada, a bloqueada e a anonimizada não) e não impedida.
  if v_situacao is distinct from 'ativo' then
    raise exception 'owner_restricted' using errcode = '42501';
  end if;
  if private.conta_impedida(v_dono) then
    raise exception 'owner_impeded' using errcode = '42501';
  end if;

  -- 7. Os pontos novos, com os pontos de cada produto neste cupom (`private.pontos_no_cupom`, D14) e o teto por cupom.
  select coalesce(jsonb_agg(jsonb_build_object('sku', x.sku, 'qtd', x.qtd, 'pontos_unit', x.pontos_unit)
                            order by x.ordem), '[]'::jsonb),
         coalesce(sum(x.qtd * x.pontos_unit), 0)::integer
    into v_itens, v_pontos
    from (select e.ordem, e.item ->> 'sku' as sku, (e.item ->> 'qtd')::integer as qtd,
                 private.pontos_no_cupom(p_id, e.item ->> 'sku') as pontos_unit
            from jsonb_array_elements(p_itens) with ordinality as e (item, ordem)) x;
  if v_teto_cupom is not null then
    v_pontos := least(v_pontos, v_teto_cupom);
  end if;
  v_antes := v_r.pontos_aprovados;
  if v_pontos = v_antes then
    raise exception 'correction_unchanged' using errcode = '22023';
  end if;

  -- 8. O crédito. Para mais: a diferença até o teto. Para menos: sai só o que este cupom creditou (o excedente que o
  -- teto cortou não volta, e os outros cupons não são recalculados).
  v_cred_antes := coalesce(v_r.pontos_creditados, v_antes);
  select coalesce(b.acumulado, 0) into v_acumulado
    from (select 1) um left join public.balances b on b.user_id = v_dono;
  if v_pontos > v_antes then
    v_direcao := 'mais';
    v_lanc := least(v_pontos - v_cred_antes, greatest(v_teto - v_acumulado, 0));
    if v_lanc <= 0 then
      raise exception 'points_cap_reached';
    end if;
    v_cred := v_cred_antes + v_lanc;
  else
    v_direcao := 'menos';
    v_cred := least(v_pontos, v_cred_antes);
    v_lanc := v_cred - v_cred_antes;
  end if;

  -- 9. O cupom passa a ter os pontos corrigidos (zerado, fica estornado).
  update public.receipts r
     set pontos_aprovados = v_pontos, pontos_creditados = v_cred, correcao_gestao = true,
         status = case when v_pontos = 0 then 'estornado' else 'aprovado' end
   where r.id = p_id;

  -- 10. As faixas e o lançamento. Ordem de travas: resgates (por id) → produtos de resgate (por id) → saldo (o gatilho
  -- do livro-razão).
  if v_lanc > 0 then
    v_concedidos := private.conceder_faixas(v_dono, v_acumulado + v_lanc, p_actor);
    insert into public.points_ledger (user_id, tipo, valor, receipt_id, created_by)
    values (v_dono, 'complemento_cupom', v_lanc, p_id, p_actor);
  elsif v_lanc < 0 then
    -- Os brindes das faixas acima do novo acumulado.
    perform 1
       from public.redemptions x join public.reward_products w on w.id = x.reward_product_id
      where x.user_id = v_dono and x.origem = 'faixa' and x.status <> 'cancelado'
        and w.faixa_pontos > v_acumulado + v_lanc
      order by x.id
        for update of x;
    perform 1
       from public.reward_products w
      where w.id in (select x.reward_product_id
                       from public.redemptions x join public.reward_products y on y.id = x.reward_product_id
                      where x.user_id = v_dono and x.origem = 'faixa' and x.status <> 'cancelado'
                        and y.faixa_pontos > v_acumulado + v_lanc)
      order by w.id
        for update;
    for d in
      select x.*
        from public.redemptions x join public.reward_products w on w.id = x.reward_product_id
       where x.user_id = v_dono and x.origem = 'faixa' and x.status <> 'cancelado'
         and w.faixa_pontos > v_acumulado + v_lanc
       order by x.id
    loop
      if d.status in ('disponivel', 'solicitado', 'aprovado', 'separado') then
        perform private.cancelar_brinde_na_correcao(p_actor, d, p_id);
        v_cancelados := v_cancelados + 1;
      else
        v_mantidos := v_mantidos + 1;
      end if;
    end loop;
    insert into public.points_ledger (user_id, tipo, valor, receipt_id, created_by)
    values (v_dono, 'estorno_cupom', v_lanc, p_id, p_actor);
  end if;

  -- 11. O registro, o aviso, a auditoria (sem a justificativa nem dado pessoal, BD-17) e o alerta à gestão.
  insert into private.receipt_correcoes (receipt_id, itens_antes, itens, pontos_antes, creditados_antes, pontos_depois,
                                         creditados_depois, lancamento, brindes_concedidos, brindes_cancelados,
                                         brindes_mantidos, justificativa, corrigido_por)
  values (p_id,
          (select coalesce(jsonb_agg(jsonb_build_object('sku', i.sku, 'qtd', i.qtd, 'qtd_aprovada', i.qtd_aprovada,
                                                        'pontos_unit', i.pontos_unit) order by i.id), '[]'::jsonb)
             from public.receipt_items i where i.receipt_id = p_id),
          v_itens, v_antes, v_cred_antes, v_pontos, v_cred, v_lanc, v_concedidos, v_cancelados, v_mantidos, v_just,
          p_actor);
  perform private.notify_cupom(
    v_dono, 'cupom_pontos_corrigidos',
    case when v_lanc > 0 then '+' || v_lanc || ' pontos confirmados'
         when v_lanc < 0 then v_lanc || ' pontos'
         else 'Cupom corrigido' end,
    'Cupom C-' || p_id || ' corrigido pela equipe: ' || v_pontos || ' pontos (eram ' || v_antes || ').'
      || case when v_pontos = 0 then ' O cupom foi estornado.'
              when v_lanc > 0 and v_lanc < v_pontos - v_antes
                then ' Creditados ' || v_lanc || ' (limite de ' || v_teto || ' pontos por CPF).'
              else '' end,
    p_id);
  v_dados := jsonb_build_object('direcao', v_direcao, 'pontos_antes', v_antes, 'pontos_depois', v_pontos,
                                'lancamento', v_lanc, 'brindes_concedidos', v_concedidos,
                                'brindes_cancelados', v_cancelados, 'brindes_mantidos', v_mantidos);
  perform private.audit(p_actor, 'cupom_corrigido_gestao', 'receipts', p_id::text, v_dados);
  perform private.alertar_gestao(p_actor, 'pontos_corrigidos', 'receipts', p_id::text, v_dados);

  return jsonb_build_object('ok', true, 'id', p_id,
                            'status', case when v_pontos = 0 then 'estornado' else 'aprovado' end) || v_dados;
end
$$;

-- =====================================================================================================================
-- 6. As leituras: a equipe e o participante veem a correção
-- =====================================================================================================================
-- A correção pela gestão, com os nomes dos produtos (a equipe vê quem corrigiu e a justificativa; o participante, não).
create function private.correcao_do_cupom(p_id bigint, p_da_equipe boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
           'direcao', case when c.pontos_depois > c.pontos_antes then 'mais' else 'menos' end,
           'pontos_antes', c.pontos_antes,
           'pontos_depois', c.pontos_depois,
           'lancamento', c.lancamento,
           'em', c.corrigido_em,
           'itens', (select coalesce(jsonb_agg(jsonb_build_object(
                                       'sku', a.item ->> 'sku', 'nome', pr.nome, 'embalagem', pr.embalagem,
                                       'qtd', (a.item ->> 'qtd')::integer,
                                       'pontos_unit', (a.item ->> 'pontos_unit')::integer,
                                       'pontos', (a.item ->> 'qtd')::integer * (a.item ->> 'pontos_unit')::integer)
                                     order by a.ordem), '[]'::jsonb)
                       from jsonb_array_elements(c.itens) with ordinality as a (item, ordem)
                       join public.products pr on pr.sku = a.item ->> 'sku'))
         || case when p_da_equipe
                 then jsonb_build_object('creditados_antes', c.creditados_antes,
                                         'creditados_depois', c.creditados_depois,
                                         'brindes_concedidos', c.brindes_concedidos,
                                         'brindes_cancelados', c.brindes_cancelados,
                                         'brindes_mantidos', c.brindes_mantidos,
                                         'justificativa', c.justificativa,
                                         'por', private.pessoa_da_equipe(c.corrigido_por))
                 else '{}'::jsonb end
    from private.receipt_correcoes c
   where c.receipt_id = p_id;
$$;

-- O cupom na planilha: a correção e o quadro "Corrigir pontos" (`correct_approved_receipt`: o aprovado ainda não
-- corrigido, de conta ativa e não impedida; a foto vista e o teto o banco confere na hora; o papel a tela confere).
select private.s26_trocar('public.receipt_for_staff(uuid, uuid, bigint)'::regprocedure,
  $t$p.status <> 'bloqueado' and p.anonimizado_em is null and not private.cadastro_encerrado())$t$,
  $t$p.status <> 'bloqueado' and p.anonimizado_em is null and not private.cadastro_encerrado(),
      -- S-26: a correção dos pontos pela gestão e o quadro "Corrigir pontos".
      'correcao_gestao', private.correcao_do_cupom(v_r.id, true),
      'pode_corrigir', v_r.status = 'aprovado' and not v_r.correcao_gestao
                       and p.status = 'ativo' and p.anonimizado_em is null and not private.conta_impedida(p.id),
      -- O que a tela da gestão precisa para montar a correção e avisar, antes de confirmar, o que ela faz com o saldo e
      -- com os brindes: os produtos que entram (os ativos e os do cupom, com os pontos deles neste cupom), o acumulado
      -- da pessoa, o que este cupom creditou, os tetos e os brindes de faixa não cancelados (o nome, a faixa e a
      -- situação). Só para a gestão e só no aprovado ainda não corrigido.
      'correcao_previa', case when v_r.status = 'aprovado' and not v_r.correcao_gestao
                                   and private.papel(p_actor, p_session_id, 'gestao') then jsonb_build_object(
        'produtos', (select coalesce(jsonb_agg(jsonb_build_object('sku', pr.sku, 'nome', pr.nome,
                                                                  'embalagem', pr.embalagem,
                                                                  'pontos', private.pontos_no_cupom(v_r.id, pr.sku))
                                               order by pr.ordem, pr.sku), '[]'::jsonb)
                       from public.products pr
                      where pr.ativo
                         or exists (select 1 from public.receipt_items i
                                     where i.receipt_id = v_r.id and i.sku = pr.sku)),
        'acumulado', coalesce((select b.acumulado from public.balances b where b.user_id = p.id), 0),
        'creditados', coalesce(v_r.pontos_creditados, v_r.pontos_aprovados),
        'teto', (private.setting('max_pontos_cpf') #>> '{}')::integer,
        'teto_cupom', (private.setting('max_pontos_cupom') #>> '{}')::integer,
        'brindes', (select coalesce(jsonb_agg(jsonb_build_object('nome', w.nome, 'faixa_pontos', w.faixa_pontos,
                                                                 'status', d.status)
                                              order by w.faixa_pontos, d.id), '[]'::jsonb)
                      from public.redemptions d join public.reward_products w on w.id = d.reward_product_id
                     where d.user_id = p.id and d.origem = 'faixa' and d.status <> 'cancelado')) end)$t$);

-- O cupom do participante: a correção da equipe, sem quem corrigiu nem a justificativa.
select private.s26_trocar('public.receipt_for_owner(uuid, uuid, bigint)'::regprocedure,
  $t$'foto_caminho', v_foto);$t$,
  $t$'foto_caminho', v_foto,
    -- S-26: a correção dos pontos pela equipe.
    'correcao_equipe', private.correcao_do_cupom(v_r.id, false));$t$);

drop function private.s26_trocar(regprocedure, text, text, integer);

-- =====================================================================================================================
-- 7. Quem executa: só o servidor; as auxiliares de private, ninguém de fora
-- =====================================================================================================================
revoke all on function public.correct_approved_receipt(uuid, uuid, bigint, jsonb, text) from public, anon, authenticated;
grant execute on function public.correct_approved_receipt(uuid, uuid, bigint, jsonb, text) to service_role;
revoke all on function
  private.cancelar_brinde_na_correcao(uuid, public.redemptions, bigint),
  private.correcao_do_cupom(bigint, boolean),
  private.pontos_no_cupom(bigint, text)
  from public, anon, authenticated, service_role;
