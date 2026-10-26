-- Atendimento dos pedidos LGPD pela gestão (S6: o pedido já é registrado por `lgpd_request_create`; agora vem o
-- `admin lgpd atender`). Specs S-01 e S-08; DECISOES-DIA-0 §4.2 (S6), §4.4 e §4.5; skill lgpd-dados-pessoais §4.1 e
-- §6; v2.0 LGPD-10 a LGPD-12 e §9.3.
--
-- `lgpd_export` (pedido de acesso): devolve os dados do titular ao serviço, com os campos cifrados ainda cifrados (o
-- serviço decifra com o AAD de cada linha) e sem nada interno (score, sinais, situação da conta, hashes, caminho de
-- foto, motivo interno do cancelamento: §4.4 e §4.5). Os dados saem uma vez por pedido.
--
-- `lgpd_anonymize` (pedido de exclusão): apaga os dados pessoais do perfil, bloqueia a conta e encerra as sessões no
-- banco. Ficam o livro-razão, os cupons fiscais com os itens, os resgates e os registros de acesso (Marco Civil, 6
-- meses). O e-mail e o login ficam no Auth: o serviço bane o usuário e troca o e-mail pela API de administração,
-- com o `user_id` devolvido (a repetição do mesmo pedido devolve o id de novo, sem mudar nada).
-- O que ainda não está decidido fica recusado, com o pedido pendente (regra de ouro 16): resgate em andamento e conta
-- sinalizada (LGPD-11: resgate pendente ou caso de fraude aberto), prêmio já entregue (o registro fiscal separado da
-- LGPD-12 ainda não existe) e cupom na fila. Fotos e endereços dos resgates encerrados ficam até a decisão.
--
-- As duas são `security definer`, `search_path = ''`, executáveis só por `service_role`, com (p_actor, p_session_id)
-- conferidos por `private.papel(…, 'gestao')`. Ordem de travas (BD-04): perfil → pedido.

-- =====================================================================================================================
-- 1. Pedido pelo protocolo (LGPD-000123): só a forma exata, achado pela chave primária
-- =====================================================================================================================
create function private.lgpd_pedido_id(p_protocolo text)
returns bigint
language plpgsql
immutable
set search_path = ''
as $$
begin
  -- `protocolo` é 'LGPD-' || lpad(id, 6, '0'): 6 dígitos, ou mais sem zero à esquerda.
  if p_protocolo is null or p_protocolo !~ '^LGPD-[0-9]{6,12}$'
     or (char_length(p_protocolo) > 11 and substr(p_protocolo, 6, 1) = '0') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  return substr(p_protocolo, 6)::bigint;
end
$$;

-- =====================================================================================================================
-- 2. Exportação (pedido de acesso)
-- =====================================================================================================================
-- O tamanho é limitado pelas regras da campanha (5 cupons por dia por conta; acessos deduplicados por hora e IP).
create function private.lgpd_dados_titular(p_user uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'perfil', (select jsonb_build_object('nome', p.nome, 'cpf_enc', p.cpf_enc, 'nascimento', p.nascimento,
                                         'telefone_enc', p.telefone_enc, 'uf', p.uf, 'email', u.email,
                                         'email_confirmado_em', u.email_confirmed_at, 'criado_em', p.created_at,
                                         'anonimizado_em', p.anonimizado_em)
                 from public.profiles p left join auth.users u on u.id = p.id
                where p.id = p_user),
    'consentimentos', (select coalesce(jsonb_agg(jsonb_build_object('tipo', c.tipo, 'versao', c.versao,
                                                                    'concedido', c.concedido, 'em', c.at)
                                                 order by c.id), '[]'::jsonb)
                         from public.consents c where c.user_id = p_user),
    'cupons', (select coalesce(jsonb_agg(jsonb_build_object(
                         'protocolo', 'C-' || r.id, 'chave', r.access_key, 'cnpj', r.cnpj, 'uf', r.uf,
                         'emissao', substr(r.emitido_aamm, 3, 2) || '/20' || substr(r.emitido_aamm, 1, 2),
                         'status', r.status, 'pontos_declarados', r.pontos_declarados,
                         'pontos_aprovados', r.pontos_aprovados, 'corrigido', r.corrigido,
                         'motivo_reprovacao', m.texto, 'reenvio_de', 'C-' || r.reenvio_de,
                         'enviado_em', r.created_at, 'decidido_em', r.reviewed_at,
                         'itens', (select coalesce(jsonb_agg(jsonb_build_object(
                                            'sku', i.sku, 'produto', pr.nome, 'qtd', i.qtd, 'qtd_aprovada', i.qtd_aprovada,
                                            'pontos_unit', i.pontos_unit, 'pontos', i.pontos) order by i.id), '[]'::jsonb)
                                     from public.receipt_items i join public.products pr on pr.sku = i.sku
                                    where i.receipt_id = r.id))
                       order by r.id), '[]'::jsonb)
                 from public.receipts r left join public.rejection_reasons m on m.id = r.rejection_reason_id
                where r.user_id = p_user),
    'pontos', (select coalesce(jsonb_agg(jsonb_build_object('tipo', l.tipo, 'valor', l.valor, 'cupom', 'C-' || l.receipt_id,
                                                            'resgate', d.protocolo, 'em', l.created_at)
                                         order by l.id), '[]'::jsonb)
                 from public.points_ledger l left join public.redemptions d on d.id = l.redemption_id
                where l.user_id = p_user),
    'saldo', (select jsonb_build_object('saldo', coalesce(b.saldo, 0), 'acumulado', coalesce(b.acumulado, 0),
                                        'resgatado', coalesce(b.resgatado, 0))
                from (select 1) um left join public.balances b on b.user_id = p_user),
    'resgates', (select coalesce(jsonb_agg(jsonb_build_object(
                           'protocolo', d.protocolo, 'premio', jsonb_build_object('nome', w.nome, 'modelo', w.modelo),
                           'pontos', d.pontos, 'status', d.status, 'entrega', d.entrega, 'endereco_enc', d.endereco_enc,
                           'rastreio', d.rastreio, 'criado_em', d.created_at, 'atualizado_em', d.updated_at,
                           'eventos', (select coalesce(jsonb_agg(jsonb_build_object('status', e.status, 'em', e.at)
                                                                 order by e.id), '[]'::jsonb)
                                         from public.redemption_events e where e.redemption_id = d.id))
                         order by d.id), '[]'::jsonb)
                   from public.redemptions d join public.reward_products w on w.id = d.reward_product_id
                  where d.user_id = p_user),
    'avisos', (select coalesce(jsonb_agg(jsonb_build_object('tipo', n.tipo, 'titulo', n.titulo, 'texto', n.texto,
                                                            'lida', n.lida, 'em', n.created_at)
                                         order by n.id), '[]'::jsonb)
                 from public.notifications n where n.user_id = p_user),
    'acessos', (select coalesce(jsonb_agg(jsonb_build_object('em', a.ocorrido_em, 'fuso', a.fuso, 'rota', a.rota,
                                                             'ip_enc', a.ip_enc)
                                          order by a.id), '[]'::jsonb)
                  from private.access_logs a where a.user_id = p_user),
    'pedidos_lgpd', (select coalesce(jsonb_agg(jsonb_build_object('protocolo', q.protocolo, 'tipo', q.tipo,
                                                                  'status', q.status, 'em', q.at,
                                                                  'executado_em', q.executado_em)
                                               order by q.id), '[]'::jsonb)
                       from public.lgpd_requests q where q.user_id = p_user));
$$;

create function public.lgpd_export(p_actor uuid, p_session_id uuid, p_protocolo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_id     bigint;
  v_titular uuid;
  v_pedido public.lgpd_requests;
  v_dados  jsonb;
begin
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_id := private.lgpd_pedido_id(p_protocolo);
  select r.user_id into v_titular from public.lgpd_requests r where r.id = v_id and r.protocolo = p_protocolo;
  if v_titular is null then
    raise exception 'lgpd_request_not_found' using errcode = 'P0002';
  end if;

  -- Travas: perfil (a anonimização não corre junto) → pedido.
  perform 1 from public.profiles p where p.id = v_titular for share;
  select * into v_pedido from public.lgpd_requests r where r.id = v_id for update;
  if v_pedido.tipo <> 'acesso' then
    raise exception 'lgpd_wrong_type';
  end if;
  if v_pedido.status <> 'pendente' then
    raise exception 'lgpd_request_not_pending';
  end if;

  v_dados := private.lgpd_dados_titular(v_titular);
  update public.lgpd_requests r set status = 'executado', executado_por = p_actor, executado_em = now() where r.id = v_id;
  -- Sem dado pessoal: o alvo (LGPD-000123) e a ação bastam.
  perform private.audit(p_actor, 'lgpd_exportado', 'lgpd_requests', v_id::text, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'protocolo', v_pedido.protocolo, 'tipo', v_pedido.tipo, 'user_id', v_titular)
         || v_dados;
end
$$;
-- Lê auth.users (e-mail do titular).
alter function public.lgpd_export(uuid, uuid, text) owner to postgres;

-- =====================================================================================================================
-- 3. Anonimização (pedido de exclusão)
-- =====================================================================================================================
create function public.lgpd_anonymize(p_actor uuid, p_session_id uuid, p_protocolo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_id       bigint;
  v_titular  uuid;
  v_situacao text;
  v_pedido   public.lgpd_requests;
begin
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_id := private.lgpd_pedido_id(p_protocolo);
  select r.user_id into v_titular from public.lgpd_requests r where r.id = v_id and r.protocolo = p_protocolo;
  if v_titular is null then
    raise exception 'lgpd_request_not_found' using errcode = 'P0002';
  end if;

  -- Travas: perfil (for update: o resgate e o envio de cupom travam o perfil antes de gravar) → pedido.
  select p.status into v_situacao from public.profiles p where p.id = v_titular for update;
  select * into v_pedido from public.lgpd_requests r where r.id = v_id for update;
  if v_pedido.tipo <> 'exclusao' then
    raise exception 'lgpd_wrong_type';
  end if;
  if v_pedido.status <> 'pendente' then
    -- Já atendido: nada muda. O id volta para o serviço refazer o passo do Auth, se ele tiver falhado.
    perform private.audit(p_actor, 'lgpd_anonimizado_repetido', 'lgpd_requests', v_id::text, '{}'::jsonb);
    return jsonb_build_object('ok', true, 'protocolo', v_pedido.protocolo, 'user_id', v_titular, 'repetido', true);
  end if;

  -- Recusas (o pedido continua pendente; nada muda). Sinalizada = caso de fraude aberto (LGPD-11).
  if v_situacao = 'sinalizado' then
    raise exception 'account_flagged' using errcode = '42501';
  end if;
  if v_situacao <> 'ativo' then
    raise exception 'account_blocked' using errcode = '42501';
  end if;
  if exists (select 1 from public.redemptions d
              where d.user_id = v_titular and d.status in ('solicitado', 'aprovado', 'separado', 'enviado')) then
    raise exception 'redemption_pending';
  end if;
  -- Prêmio entregue: nome e CPF podem ser exigidos para o registro fiscal (LGPD-12), que ainda não existe à parte.
  if exists (select 1 from public.redemptions d where d.user_id = v_titular and d.status = 'entregue') then
    raise exception 'redemption_delivered';
  end if;
  if exists (select 1 from public.receipts r where r.user_id = v_titular and r.status = 'em_analise') then
    raise exception 'receipt_pending';
  end if;

  -- Dados pessoais do perfil apagados. O HMAC do CPF fica: mantém a regra de um cadastro por CPF e liga os cupons
  -- guardados à mesma pessoa (pergunta aberta ao responsável). Bloqueada: o resgate e a moderação recusam a conta.
  update public.profiles p
     set nome = null, cpf_enc = null, nascimento = null, telefone_enc = null, uf = null,
         cpf_verificado_em = null, cpf_verificacao = null, status = 'bloqueado', anonimizado_em = now()
   where p.id = v_titular;
  -- Sessões encerradas no banco: nenhuma função D34 aceita mais o token de antes (private.sessao_valida).
  delete from auth.sessions s where s.user_id = v_titular;
  update public.lgpd_requests r set status = 'executado', executado_por = p_actor, executado_em = now() where r.id = v_id;
  perform private.audit(p_actor, 'lgpd_anonimizado', 'lgpd_requests', v_id::text, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'protocolo', v_pedido.protocolo, 'user_id', v_titular, 'repetido', false);
end
$$;
-- Apaga linhas de auth.sessions: security definer com dono postgres, como private.sessao_valida.
alter function public.lgpd_anonymize(uuid, uuid, text) owner to postgres;

-- =====================================================================================================================
-- 4. Quem executa: só o servidor (service_role)
-- =====================================================================================================================
revoke execute on function private.lgpd_pedido_id(text), private.lgpd_dados_titular(uuid)
  from public, anon, authenticated, service_role;
revoke execute on function public.lgpd_export(uuid, uuid, text), public.lgpd_anonymize(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.lgpd_export(uuid, uuid, text), public.lgpd_anonymize(uuid, uuid, text) to service_role;

comment on function public.lgpd_export(uuid, uuid, text) is
  'admin lgpd atender (acesso), só gestão: dados do titular com as cifras para o serviço decifrar; marca o pedido como '
  'executado. Uma vez por pedido.';
comment on function public.lgpd_anonymize(uuid, uuid, text) is
  'admin lgpd atender (exclusão), só gestão: apaga os dados pessoais do perfil, bloqueia a conta e encerra as sessões; '
  'guarda livro-razão, cupons e registros de acesso. Recusa resgate em andamento ou entregue, conta sinalizada e cupom '
  'na fila. O serviço bane o usuário no Auth com o user_id devolvido.';
