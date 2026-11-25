-- devolver_para_correcao (25/11/2026, spec S-14; P-334). Pedido urgente da Baly, decisões do responsável:
--
--   O auditor (ou a gestão) devolve ao participante o cupom em análise que tem informação divergente, com um motivo de
--   uma lista curta; a gestão devolve também um cupom já recusado, com justificativa. O participante corrige os itens e,
--   se quiser, a foto (a nova substitui a anterior na tela do auditor), até o fim do cadastro, e o cupom volta à fila com
--   a data do envio original. Uma devolução por cupom; aprovado não volta (seria estorno, P-174). Aviso só no sino.
--
--   - `receipts.status` ganha `devolvido` (fora da fila, sem pontos);
--   - `private.receipt_returns`: a devolução (uma por cupom) e a correção;
--   - `return_receipt`, `return_rejected_receipt` e `correct_receipt`: só `service_role` (D34);
--   - `historico_cupons` ganha `devolucao` e `pode_corrigir`; `receipt_for_review` ganha `correcao` e só mostra as fotos
--     em uso (a foto substituída fica no cupom, com `ordem` nula).
set lock_timeout = '5s';

-- =====================================================================================================================
-- 1. O status e a devolução
-- =====================================================================================================================
-- `not valid` + `validate`: a validação da tabela inteira não segura `receipts` em ACCESS EXCLUSIVE (banco no ar).
alter table public.receipts drop constraint receipts_status_check;
alter table public.receipts add constraint receipts_status_check
  check (status in ('em_analise', 'aprovado', 'reprovado', 'estornado', 'devolvido')) not valid;
alter table public.receipts validate constraint receipts_status_check;

create table private.receipt_returns (
  receipt_id      bigint primary key references public.receipts (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  motivo          text not null check (motivo in ('itens', 'foto', 'outra_nota')),
  status_anterior text not null check (status_anterior in ('em_analise', 'reprovado')),
  devolvido_por   uuid references auth.users (id) on delete set null,
  devolvido_em    timestamptz not null default now(),
  -- Só na devolução de um cupom recusado (gestão). Texto livre: fica aqui, fora da auditoria (como o `receipt_opens`).
  justificativa   text check (char_length(justificativa) between 10 and 200),
  itens_antes     jsonb not null check (jsonb_typeof(itens_antes) = 'array'),
  pontos_antes    integer not null check (pontos_antes >= 0),
  corrigido_em    timestamptz,
  foto_nova       boolean,
  idem_correcao   uuid,
  constraint receipt_returns_justificativa_da_recusa check ((status_anterior = 'reprovado') = (justificativa is not null)),
  constraint receipt_returns_correcao_completa
    check ((corrigido_em is null) = (foto_nova is null) and (corrigido_em is null) = (idem_correcao is null))
);
comment on table private.receipt_returns is
  'Cupom devolvido ao participante para correção (S-14): uma linha por cupom (uma devolução), com o motivo, quem '
  'devolveu, os itens e pontos de antes e a correção. Sem acesso pela API.';
alter table private.receipt_returns enable row level security;
create index receipt_returns_user_idx on private.receipt_returns (user_id);
create index receipt_returns_devolvido_por_idx on private.receipt_returns (devolvido_por);

-- O texto do motivo que o participante vê (no sino e no histórico). O painel mostra os mesmos textos.
create function private.texto_da_devolucao(p_motivo text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_motivo
           when 'itens' then 'Os itens não conferem com o cupom.'
           when 'foto' then 'A foto está ilegível ou cortada.'
           when 'outra_nota' then 'A foto é de outra nota.'
         end;
$$;

-- A devolução, com o cupom já travado e conferido por quem chama: guarda os itens e pontos de antes, tira o cupom da
-- fila, avisa o participante e registra na auditoria. A segunda devolução é recusada. Do recusado sai a decisão inteira
-- (motivo, quem, quando e a página oficial): o cupom volta como se não tivesse sido decidido, e a recusa fica na
-- auditoria (`cupom_reprovado`). Conta bloqueada ou anonimizada não recebe devolução (não teria como corrigir).
create function private.devolver(p_staff uuid, p_r public.receipts, p_motivo text, p_justificativa text)
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from private.receipt_returns d where d.receipt_id = p_r.id) then
    raise exception 'return_not_allowed';
  end if;
  -- O perfil já está travado (for share) por quem chama.
  if exists (select 1 from public.profiles p
              where p.id = p_r.user_id and (p.status = 'bloqueado' or p.anonimizado_em is not null)) then
    raise exception 'owner_restricted' using errcode = '42501';
  end if;
  insert into private.receipt_returns (receipt_id, user_id, motivo, status_anterior, devolvido_por, justificativa,
                                       itens_antes, pontos_antes)
  values (p_r.id, p_r.user_id, p_motivo, p_r.status, p_staff, p_justificativa,
          (select coalesce(jsonb_agg(jsonb_build_object('sku', i.sku, 'qtd', i.qtd, 'pontos_unit', i.pontos_unit)
                                     order by i.id), '[]'::jsonb)
             from public.receipt_items i where i.receipt_id = p_r.id),
          p_r.pontos_declarados);
  update public.receipts r
     set status = 'devolvido', rejection_reason_id = null,
         claimed_by = null, claimed_at = null, claimed_until = null,
         reviewed_by = case when p_r.status = 'reprovado' then null else r.reviewed_by end,
         reviewed_at = case when p_r.status = 'reprovado' then null else r.reviewed_at end,
         pagina_resultado = case when p_r.status = 'reprovado' then null else r.pagina_resultado end,
         pagina_por = case when p_r.status = 'reprovado' then null else r.pagina_por end,
         pagina_em = case when p_r.status = 'reprovado' then null else r.pagina_em end
   where r.id = p_r.id;
  perform private.notify(p_r.user_id, 'cupom_devolvido', 'Cupom devolvido para correção',
                         'O cupom C-' || p_r.id || ' voltou para você corrigir. ' || private.texto_da_devolucao(p_motivo)
                         || ' Corrija em Histórico, na aba Cupons, até o fim do cadastro.');
  -- Sem a justificativa (texto livre) nem dado pessoal na auditoria (BD-17).
  perform private.audit(p_staff, 'cupom_devolvido', 'receipts', p_r.id::text,
                        jsonb_build_object('motivo', p_motivo, 'status_anterior', p_r.status, 'risco', p_r.risk_score));
  return jsonb_build_object('ok', true, 'id', p_r.id, 'status', 'devolvido');
end
$$;

-- =====================================================================================================================
-- 2. Devolver o cupom em análise (auditor e gestão, com a reserva e a foto vista)
-- =====================================================================================================================
create function public.return_receipt(p_user_id uuid, p_session_id uuid, p_id bigint, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_dono uuid;
  v_r    public.receipts;
  v_conf jsonb;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if private.texto_da_devolucao(p_motivo) is null then
    raise exception 'return_reason_invalid' using errcode = '22023';
  end if;

  -- Travas (BD-04): perfil do dono → cupom.
  select r.user_id into v_dono from public.receipts r where r.id = p_id;
  if v_dono is null then
    raise exception 'receipt_not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.profiles p where p.id = v_dono for share;
  select * into v_r from public.receipts r where r.id = p_id for update;

  -- Como na decisão: em análise, reservado por quem devolve, sem conflito de interesse e com a foto vista.
  if v_r.status <> 'em_analise' then
    raise exception 'receipt_not_pending';
  end if;
  if v_r.claimed_by is distinct from p_user_id or v_r.claimed_until is null or v_r.claimed_until <= now() then
    raise exception 'receipt_not_claimed';
  end if;
  v_conf := private.barrar_conflito(p_user_id, p_id, v_dono, 'devolver');
  if v_conf is not null then
    return v_conf;
  end if;
  if not exists (select 1 from private.photo_views v
                  where v.receipt_id = p_id and v.staff_id = p_user_id and v.at >= v_r.claimed_at) then
    raise exception 'photo_not_viewed';
  end if;
  -- Depois do fim do cadastro, o participante não teria como corrigir.
  if private.cadastro_encerrado() then
    return jsonb_build_object('ok', false, 'motivo', 'cadastro_encerrado');
  end if;
  return private.devolver(p_user_id, v_r, p_motivo, null);
end
$$;

-- =====================================================================================================================
-- 3. Devolver o cupom já recusado (só a gestão, pelo protocolo, com justificativa)
-- =====================================================================================================================
create function public.return_rejected_receipt(p_user_id uuid, p_session_id uuid, p_id bigint, p_motivo text,
                                               p_justificativa text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_just text := btrim(p_justificativa);
  v_dono uuid;
  v_r    public.receipts;
  v_conf jsonb;
begin
  if not private.papel(p_user_id, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if private.texto_da_devolucao(p_motivo) is null then
    raise exception 'return_reason_invalid' using errcode = '22023';
  end if;
  if v_just is null or char_length(v_just) not between 10 and 200 then
    raise exception 'reason_required' using errcode = '22023';
  end if;

  select r.user_id into v_dono from public.receipts r where r.id = p_id;
  if v_dono is null then
    raise exception 'receipt_not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.profiles p where p.id = v_dono for share;
  select * into v_r from public.receipts r where r.id = p_id for update;

  -- Só o recusado que ainda prende a chave e nunca foi reenviado (o aprovado seria estorno, P-174; o em análise volta
  -- pela moderação).
  if v_r.status <> 'reprovado' or not v_r.bloqueia_chave
     or exists (select 1 from public.receipts n where n.reenvio_de = p_id) then
    raise exception 'return_not_allowed';
  end if;
  v_conf := private.barrar_conflito(p_user_id, p_id, v_dono, 'devolver');
  if v_conf is not null then
    return v_conf;
  end if;
  if private.cadastro_encerrado() then
    return jsonb_build_object('ok', false, 'motivo', 'cadastro_encerrado');
  end if;
  return private.devolver(p_user_id, v_r, p_motivo, v_just);
end
$$;

-- =====================================================================================================================
-- 4. Corrigir (o participante, pelo protocolo, até o fim do cadastro)
-- =====================================================================================================================
create function public.correct_receipt(p_user_id uuid, p_session_id uuid, p_id bigint, p_items jsonb,
                                       p_foto_ids uuid[], p_idem uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_status   text;
  v_r        public.receipts;
  v_d        private.receipt_returns;
  v_itens    jsonb;
  v_soma     integer;
  v_unidades integer;
  v_teto     integer := (private.setting('max_pontos_cupom') #>> '{}')::integer;
  v_pontos   integer;
  v_fotos    bigint[];
  v_pesos    jsonb := private.setting('sinais_pesos');
  v_corte    integer := (private.setting('risco_alto_corte') #>> '{}')::integer;
  v_minimo   integer := (private.setting('pontos_altos_minimo') #>> '{}')::integer;
  v_sinais   jsonb;
  v_n        integer;
  v_score    integer;
  v_motivos  text[];
begin
  -- O preparo do envio (`cupom_preparar`) sem o limite diário: a correção não é cupom novo.
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_idem is null then
    raise exception 'idempotency_required' using errcode = '22023';
  end if;
  select p.status into v_status from public.profiles p where p.id = p_user_id and p.anonimizado_em is null for share;
  if not found then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  if v_status = 'bloqueado' then
    raise exception 'account_blocked' using errcode = '42501';
  end if;
  if (private.setting('modo_instabilidade') #>> '{}')::boolean then
    raise exception 'service_paused';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('cupom:' || p_user_id::text, 0));

  -- Cupom de outra conta responde igual a um inexistente.
  select * into v_r from public.receipts r where r.id = p_id and r.user_id = p_user_id for update;
  if not found then
    raise exception 'receipt_not_found' using errcode = 'P0002';
  end if;
  select * into v_d from private.receipt_returns d where d.receipt_id = p_id for update;
  -- O mesmo idem devolve a mesma correção (L07).
  if v_d.idem_correcao = p_idem then
    return private.cupom_resposta(p_id);
  end if;
  if v_r.status <> 'devolvido' or v_d.receipt_id is null then
    raise exception 'correction_not_allowed';
  end if;
  if private.cadastro_encerrado() then
    return jsonb_build_object('ok', false, 'motivo', 'cadastro_encerrado');
  end if;

  -- Itens como no envio (pontos do catálogo agora, teto por cupom); foto nova opcional, com as regras do envio.
  v_itens := private.cupom_itens(p_items);
  select sum((i.item ->> 'qtd')::integer * (i.item ->> 'pontos_unit')::integer)::integer,
         sum((i.item ->> 'qtd')::integer)::integer
    into v_soma, v_unidades
    from jsonb_array_elements(v_itens) as i (item);
  v_pontos := case when v_teto is null then v_soma else least(v_soma, v_teto) end;
  if coalesce(cardinality(p_foto_ids), 0) > 0 then
    v_fotos := private.cupom_fotos(p_user_id, p_foto_ids);
  end if;

  -- Sinais: os do envio continuam (são do envio: conta nova, mesma loja, aparelho, chave tentada); refeitos os que
  -- dependem dos itens, da foto nova e da situação da conta agora.
  select coalesce(jsonb_agg(s.item order by s.ordem), '[]'::jsonb) into v_sinais
    from jsonb_array_elements(v_r.signals) with ordinality as s (item, ordem)
   where s.item ->> 'codigo' not in ('muitos_itens', 'pontos_altos', 'conta_sinalizada');
  if v_unidades >= (private.setting('sinal_muitos_itens_unidades') #>> '{}')::integer then
    v_sinais := v_sinais || jsonb_build_array(jsonb_build_object(
      'codigo', 'muitos_itens', 'peso', (v_pesos ->> 'muitos_itens')::integer,
      'params', jsonb_build_object('unidades', v_unidades)));
  end if;
  if v_pontos >= v_minimo then
    v_sinais := v_sinais || jsonb_build_array(jsonb_build_object(
      'codigo', 'pontos_altos', 'peso', (v_pesos ->> 'pontos_altos')::integer,
      'params', jsonb_build_object('pontos', v_pontos)));
  end if;
  if v_fotos is not null and not v_sinais @> '[{"codigo": "foto_repetida"}]'::jsonb then
    -- A mesma regra do envio, sem contar as fotos deste próprio cupom.
    select count(distinct g.id) into v_n
      from private.receipt_photos f
      join private.receipt_photos g
        on g.id <> f.id
       and (g.sha256_original = f.sha256_original or g.sha256 = f.sha256)
       and (g.user_id <> p_user_id or g.receipt_id is not null)
       and g.receipt_id is distinct from p_id
     where f.id = any (v_fotos);
    if v_n > 0 then
      v_sinais := v_sinais || jsonb_build_array(jsonb_build_object(
        'codigo', 'foto_repetida', 'peso', (v_pesos ->> 'foto_repetida')::integer,
        'params', jsonb_build_object('fotos', v_n)));
    end if;
  end if;
  if v_status = 'sinalizado' then
    v_sinais := v_sinais || jsonb_build_array(jsonb_build_object(
      'codigo', 'conta_sinalizada', 'peso', v_corte, 'params', '{}'::jsonb));
  end if;
  select least(100, coalesce(sum((s.item ->> 'peso')::integer), 0))::integer into v_score
    from jsonb_array_elements(v_sinais) as s (item);
  -- Página obrigatória: a amostra do envio continua; risco alto e pontos altos são refeitos.
  select coalesce(array_agg(m), '{}') into v_motivos
    from unnest(v_r.pagina_motivos) as m
   where m not in ('risco_alto', 'pontos_altos');
  if v_score >= v_corte then
    v_motivos := array_append(v_motivos, 'risco_alto');
  end if;
  if v_pontos >= v_minimo then
    v_motivos := array_append(v_motivos, 'pontos_altos');
  end if;

  delete from public.receipt_items i where i.receipt_id = p_id;
  insert into public.receipt_items (receipt_id, user_id, sku, qtd, pontos_unit)
  select p_id, p_user_id, i.sku, i.qtd, i.pontos_unit
    from jsonb_to_recordset(v_itens) as i (sku text, qtd integer, pontos_unit integer);

  -- A foto nova substitui a anterior na tela do auditor; a anterior continua no cupom (ordem nula).
  if v_fotos is not null then
    update private.receipt_photos f set ordem = null where f.receipt_id = p_id and f.ordem is not null;
    update private.receipt_photos f
       set receipt_id = p_id, ordem = array_position(v_fotos, f.id)
     where f.id = any (v_fotos);
    insert into private.devices as d (device_hash, user_id)
    select f.device_hash, p_user_id from private.receipt_photos f where f.id = v_fotos[1] and f.device_hash is not null
    on conflict (device_hash, user_id) do update set last_seen = now();
  end if;

  -- De volta à fila, com a data do envio original.
  update public.receipts r
     set status = 'em_analise', pontos_declarados = v_pontos, risk_score = v_score::smallint, signals = v_sinais,
         sinais = coalesce((select array_agg(s.item ->> 'codigo') from jsonb_array_elements(v_sinais) as s (item)), '{}'),
         pagina_obrigatoria = cardinality(v_motivos) > 0, pagina_motivos = v_motivos,
         claimed_by = null, claimed_at = null, claimed_until = null
   where r.id = p_id;
  update private.receipt_returns d
     set corrigido_em = now(), foto_nova = v_fotos is not null, idem_correcao = p_idem
   where d.receipt_id = p_id;

  -- AC-28: os pontos do cupom são exatamente os dos itens gravados (com o teto).
  if v_pontos is distinct from (select case when v_teto is null then sum(i.pontos) else least(sum(i.pontos), v_teto) end
                                  from public.receipt_items i where i.receipt_id = p_id) then
    raise exception 'points_mismatch';
  end if;

  perform private.audit(p_user_id, 'cupom_corrigido', 'receipts', p_id::text,
                        jsonb_build_object('pontos_antes', v_d.pontos_antes, 'pontos', v_pontos,
                                           'foto_nova', v_fotos is not null, 'score', v_score));
  perform private.notify(p_user_id, 'cupom_corrigido', 'Correção recebida',
                         'O cupom C-' || p_id || ' voltou para a análise com ' || v_pontos || ' pontos.');
  return private.cupom_resposta(p_id);
end
$$;

-- =====================================================================================================================
-- 5. Leituras: o histórico do participante e o cupom do auditor
-- =====================================================================================================================
create function private.s14_trocar(p_funcao regprocedure, p_de text, p_para text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_def text := pg_get_functiondef(p_funcao);
  v_n   integer := (char_length(v_def) - char_length(replace(v_def, p_de, ''))) / char_length(p_de);
begin
  if v_n <> 1 then
    raise exception 'devolver_para_correcao: % tem % ocorrência(s) do trecho (esperada 1): %', p_funcao, v_n,
      left(p_de, 80);
  end if;
  execute replace(v_def, p_de, p_para);
end
$$;

-- Histórico: o motivo, o texto e o prazo (o fim do cadastro) do cupom devolvido, e se ainda dá para corrigir.
select private.s14_trocar(
  'public.historico_cupons(uuid, uuid, timestamptz, bigint, integer, bigint)'::regprocedure,
  $t$'prazo_ate', case when x.status = 'em_analise' then x.created_at + make_interval(hours => v_prazo) end)$t$,
  $t$'prazo_ate', case when x.status = 'em_analise' then x.created_at + make_interval(hours => v_prazo) end,
           -- S-14: devolvido para correção, com o motivo e o prazo (o fim do cadastro).
           'devolucao', case when x.status = 'devolvido' then
                          (select jsonb_build_object('motivo', d.motivo, 'texto', private.texto_da_devolucao(d.motivo),
                                                     'ate', (private.setting('cadastro_fim') #>> '{}')::timestamptz)
                             from private.receipt_returns d where d.receipt_id = x.id) end,
           'pode_corrigir', x.status = 'devolvido' and not private.cadastro_encerrado())$t$);

-- A foto substituída na correção não abre nem conta como vista (a URL e a vista passam por aqui).
select private.s14_trocar(
  'private.foto_do_cupom_reservado(uuid, bigint, uuid)'::regprocedure,
  $t$where up.id = p_foto_id and f.receipt_id = p_id;$t$,
  $t$where up.id = p_foto_id and f.receipt_id = p_id and f.ordem is not null;$t$);

-- Cupom do auditor: só as fotos em uso (a substituída na correção fica fora) e a correção do participante.
select private.s14_trocar(
  'public.receipt_for_review(uuid, uuid, bigint)'::regprocedure,
  $t$where f.receipt_id = v_r.id)$t$,
  $t$where f.receipt_id = v_r.id and f.ordem is not null)$t$);
select private.s14_trocar(
  'public.receipt_for_review(uuid, uuid, bigint)'::regprocedure,
  $t$'reservado_ate', v_r.claimed_until)$t$,
  $t$'reservado_ate', v_r.claimed_until,
      -- S-14: corrigido pelo participante depois de devolvido (o que era antes e se veio foto nova).
      'correcao', (select jsonb_build_object(
                            'motivo', d.motivo, 'devolvido_em', d.devolvido_em, 'corrigido_em', d.corrigido_em,
                            'pontos_antes', d.pontos_antes, 'foto_nova', d.foto_nova,
                            'itens_antes', (select coalesce(jsonb_agg(jsonb_build_object(
                                                     'sku', a.item ->> 'sku', 'nome', pr.nome, 'embalagem', pr.embalagem,
                                                     'qtd', (a.item ->> 'qtd')::integer) order by a.ordem), '[]'::jsonb)
                                              from jsonb_array_elements(d.itens_antes) with ordinality as a (item, ordem)
                                              join public.products pr on pr.sku = a.item ->> 'sku'))
                     from private.receipt_returns d where d.receipt_id = v_r.id and d.corrigido_em is not null))$t$);

drop function private.s14_trocar(regprocedure, text, text);

-- =====================================================================================================================
-- 6. Quem executa: só o servidor
-- =====================================================================================================================
revoke execute on function
  public.return_receipt(uuid, uuid, bigint, text),
  public.return_rejected_receipt(uuid, uuid, bigint, text, text),
  public.correct_receipt(uuid, uuid, bigint, jsonb, uuid[], uuid),
  private.devolver(uuid, public.receipts, text, text),
  private.texto_da_devolucao(text)
  from public, anon, authenticated;
grant execute on function
  public.return_receipt(uuid, uuid, bigint, text),
  public.return_rejected_receipt(uuid, uuid, bigint, text, text),
  public.correct_receipt(uuid, uuid, bigint, jsonb, uuid[], uuid)
  to service_role;
