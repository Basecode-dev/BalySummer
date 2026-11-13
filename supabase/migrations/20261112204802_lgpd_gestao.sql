-- lgpd_gestao (12/11/2026, P-298, spec S-10): a gestão atende os pedidos LGPD pelo painel. Decisões do responsável
-- (12/11):
-- 1. Acesso: a gestão LIBERA; o titular baixa os próprios dados no site, com a senha, por 7 dias. A gestão nunca vê os
--    dados: sai `lgpd_export` (devolvia tudo à gestão) e entra `lgpd_meus_dados` (do próprio titular).
-- 2. Exclusão resolvida no atendimento: os brindes que ainda não saíram são cancelados; cupom na fila e brinde a
--    caminho esperam (a tela mostra quais); do brinde entregue ficam só o brinde, as datas e o rastreio (endereço,
--    celular e texto de correção saem); conta sinalizada ou bloqueada e pedido de acesso pendente são recusados.
-- 3. Responder sem atender (só exclusão), com motivo de lista fixa: o titular vê o motivo no site.
-- 4. Avisos: alerta à gestão no pedido novo e em cada atendimento (P-105: os dois); o titular recebe sino e e-mail só
--    com o protocolo ao liberar e ao responder (na exclusão, o serviço manda o e-mail antes de trocar o do Auth).
-- O arquivo do titular deixa de trazer os registros de acesso (IP): só o encarregado, por pedido (skill LGPD §4.1).
-- Fotos, HMAC do CPF, aparelho e IP continuam na P-102 (sem decisão).
--
-- Todas `security definer`, `search_path = ''`, executáveis só por `service_role`; a gestão por `private.papel`
-- (MFA, TOTP recente e sessão de até 8 h). Ordem de travas (BD-04): perfil → pedido → resgates (por id) → produtos de
-- resgate. Nada de dado pessoal em auditoria, alerta, aviso ou e-mail.

-- =====================================================================================================================
-- 1. Pedidos: a resposta sem atendimento, a liberação do acesso e o fim do login
-- =====================================================================================================================
alter table public.lgpd_requests
  drop constraint lgpd_requests_status_check,
  drop constraint lgpd_requests_execucao,
  add column disponivel_ate     timestamptz,
  add column baixado_em         timestamptz,
  add column resposta_motivo    text,
  add column login_encerrado_em timestamptz,
  add constraint lgpd_requests_status_check check (status in ('pendente', 'executado', 'respondido')),
  -- Atendido ou respondido: com quando (e por quem, que pode sumir se a conta da equipe for apagada).
  add constraint lgpd_requests_execucao check ((status = 'pendente') = (executado_em is null)),
  add constraint lgpd_requests_resposta
    check ((status = 'respondido') = (resposta_motivo is not null)
           and (resposta_motivo is null
                or (tipo = 'exclusao' and resposta_motivo in ('analise_de_fraude', 'obrigacao_legal')))),
  add constraint lgpd_requests_liberacao check (disponivel_ate is null or (tipo = 'acesso' and status = 'executado')),
  add constraint lgpd_requests_baixado check (baixado_em is null or disponivel_ate is not null),
  add constraint lgpd_requests_login check (login_encerrado_em is null or (tipo = 'exclusao' and status = 'executado'));
comment on table public.lgpd_requests is
  'Pedidos do titular (acesso e exclusão), atendidos pela gestão no painel em até 15 dias (S-10).';
comment on column public.lgpd_requests.disponivel_ate is
  'Acesso liberado: o titular baixa os próprios dados no site, com a senha, até o fim do 7º dia (São Paulo).';
comment on column public.lgpd_requests.resposta_motivo is
  'Exclusão respondida sem atender: motivo de lista fixa, mostrado ao titular (analise_de_fraude, obrigacao_legal).';
comment on column public.lgpd_requests.login_encerrado_em is
  'Exclusão: quando o serviço trocou o e-mail e baniu o usuário no Auth (conferido no banco). Fora do GRANT.';

-- Exclusões com o acesso ainda não encerrado: contadas a cada página do painel da gestão.
create index lgpd_requests_a_concluir_idx on public.lgpd_requests (id)
  where tipo = 'exclusao' and status = 'executado' and login_encerrado_em is null;

-- O titular vê a situação, o prazo para baixar e o motivo da resposta (o fim do login fica com a gestão).
grant select (disponivel_ate, baixado_em, resposta_motivo) on public.lgpd_requests to authenticated;

-- =====================================================================================================================
-- 2. Resgates: o endereço pode faltar só no pedido encerrado (entregue ou cancelado) apagado pela LGPD
-- =====================================================================================================================
alter table public.redemptions
  add column dados_apagados_em timestamptz,
  drop constraint redemptions_endereco_para_entrega,
  add constraint redemptions_endereco_para_entrega
    check (entrega <> 'casa' or endereco_enc is not null or status in ('disponivel', 'cancelado')
           or (dados_apagados_em is not null and status in ('entregue', 'cancelado')));
comment on column public.redemptions.dados_apagados_em is
  'Exclusão LGPD: endereço, celular e texto de correção apagados; ficam o brinde, as datas e o rastreio.';

-- =====================================================================================================================
-- 3. Alertas e chaves da auditoria
-- =====================================================================================================================
-- Como a gestao_audita: lê a definição em vigor, troca o trecho (exatamente uma vez) e recria; senão, para com erro.
do $$
declare
  v_def   text;
  v_antes text;
begin
  v_def := pg_get_functiondef('private.acoes_de_alerta()'::regprocedure);
  v_antes := '''produto_renomeado'']::text[]';
  if (char_length(v_def) - char_length(replace(v_def, v_antes, ''))) / char_length(v_antes) <> 1 then
    raise exception 'lgpd_gestao: acoes_de_alerta fora do esperado';
  end if;
  execute replace(v_def, v_antes,
                  '''produto_renomeado'', ''lgpd_pedido_criado'', ''lgpd_liberado'', ''lgpd_anonimizado'', '
                  || '''lgpd_respondido'']::text[]');

  v_def := pg_get_functiondef('private.audit_chaves(text)'::regprocedure);
  v_antes := '    else array[]::text[]';
  if (char_length(v_def) - char_length(replace(v_def, v_antes, ''))) / char_length(v_antes) <> 1 then
    raise exception 'lgpd_gestao: audit_chaves fora do esperado';
  end if;
  execute replace(v_def, v_antes,
                  '    when ''lgpd_anonimizado''           then array[''cancelados'']' || chr(10)
                  || '    when ''lgpd_respondido''            then array[''motivo'']' || chr(10) || v_antes);

  -- O pedido novo vira alerta à gestão (hoje só ia para a auditoria, e ninguém via).
  v_def := pg_get_functiondef('public.lgpd_request_create(uuid, uuid, text)'::regprocedure);
  v_antes := 'perform private.audit(p_user_id, ''lgpd_pedido_criado'',';
  if (char_length(v_def) - char_length(replace(v_def, v_antes, ''))) / char_length(v_antes) <> 1 then
    raise exception 'lgpd_gestao: lgpd_request_create fora do esperado';
  end if;
  execute replace(v_def, v_antes, 'perform private.alertar_gestao(p_user_id, ''lgpd_pedido_criado'',');
end
$$;

-- =====================================================================================================================
-- 4. E-mails da fila: liberado e respondido (só o protocolo e, no liberado, até quando baixar)
-- =====================================================================================================================
create or replace function private.email_saida_dados_validos(p_modelo text, p_dados jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_item jsonb;
begin
  if jsonb_typeof(p_dados) is distinct from 'object' then
    return false;
  end if;
  if p_modelo = 'lgpd_liberado' then
    return not exists (select 1 from jsonb_object_keys(p_dados) as k (chave)
                        where k.chave not in ('protocolo', 'disponivel_ate'))
       and coalesce(p_dados ->> 'protocolo', '') ~ '^LGPD-[0-9]{6,12}$'
       and jsonb_typeof(p_dados -> 'disponivel_ate') is not distinct from 'string';
  end if;
  if p_modelo = 'lgpd_respondido' then
    return not exists (select 1 from jsonb_object_keys(p_dados) as k (chave) where k.chave <> 'protocolo')
       and coalesce(p_dados ->> 'protocolo', '') ~ '^LGPD-[0-9]{6,12}$';
  end if;
  if p_modelo is distinct from 'resgate_confirmado' then
    return false;
  end if;
  -- `resgate_confirmado`, como antes: `{brindes: [{protocolo, nome, modelo, faixa_pontos, prazo_postagem_ate}]}`.
  if exists (select 1 from jsonb_object_keys(p_dados) as k (chave) where k.chave <> 'brindes') then
    return false;
  end if;
  if jsonb_typeof(p_dados -> 'brindes') is distinct from 'array' then
    return false;
  end if;
  if jsonb_array_length(p_dados -> 'brindes') not between 1 and 50 then
    return false;
  end if;
  for v_item in select b.item from jsonb_array_elements(p_dados -> 'brindes') as b (item) loop
    if jsonb_typeof(v_item) is distinct from 'object' then
      return false;
    end if;
    if exists (select 1 from jsonb_object_keys(v_item) as k (chave)
                where k.chave not in ('protocolo', 'nome', 'modelo', 'faixa_pontos', 'prazo_postagem_ate')) then
      return false;
    end if;
    if coalesce(v_item ->> 'protocolo', '') !~ '^BALY-2026-[0-9]{6,12}$'
       or jsonb_typeof(v_item -> 'nome') is distinct from 'string'
       or jsonb_typeof(v_item -> 'modelo') is distinct from 'string'
       or jsonb_typeof(v_item -> 'faixa_pontos') is distinct from 'number'
       or jsonb_typeof(v_item -> 'prazo_postagem_ate') is distinct from 'string' then
      return false;
    end if;
  end loop;
  return true;
end
$$;

-- =====================================================================================================================
-- 5. Os dados do titular (o arquivo que ele baixa): sem os registros de acesso; com o celular e a correção do resgate
-- =====================================================================================================================
create or replace function private.lgpd_dados_titular(p_user uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'perfil', (select jsonb_build_object('nome', p.nome, 'cpf_enc', p.cpf_enc, 'nascimento', p.nascimento,
                                         'telefone_enc', p.telefone_enc, 'uf', p.uf, 'email', u.email,
                                         'email_confirmado_em', u.email_confirmed_at, 'criado_em', p.created_at,
                                         'endereco_enc', p.endereco_enc, 'endereco_em', p.endereco_em)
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
                         'pontos_aprovados', r.pontos_aprovados, 'pontos_creditados', r.pontos_creditados,
                         'corrigido', r.corrigido,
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
                           'protocolo', d.protocolo, 'origem', d.origem,
                           'premio', jsonb_build_object('nome', w.nome, 'modelo', w.modelo),
                           'pontos', d.pontos, 'status', d.status, 'entrega', d.entrega, 'endereco_enc', d.endereco_enc,
                           'telefone_enc', d.telefone_enc, 'rastreio', d.rastreio, 'confirmado_em', d.confirmado_em,
                           'prazo_postagem_ate', d.prazo_postagem_ate, 'correcao_pedida', d.correcao_pedida,
                           'criado_em', d.created_at, 'atualizado_em', d.updated_at,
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
    'pedidos_lgpd', (select coalesce(jsonb_agg(jsonb_build_object('protocolo', q.protocolo, 'tipo', q.tipo,
                                                                  'status', q.status, 'em', q.at,
                                                                  'executado_em', q.executado_em,
                                                                  'disponivel_ate', q.disponivel_ate,
                                                                  'resposta_motivo', q.resposta_motivo)
                                               order by q.id), '[]'::jsonb)
                       from public.lgpd_requests q where q.user_id = p_user));
$$;

-- A gestão não recebe mais os dados do titular.
drop function public.lgpd_export(uuid, uuid, text);

-- =====================================================================================================================
-- 6. A lista da gestão: situação, liberação e resposta; quantos pendentes, vencendo (até 3 dias) e vencidos
-- =====================================================================================================================
create or replace function public.lgpd_requests_list(p_actor uuid, p_session_id uuid, p_antes_de bigint, p_limite integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 20), 1), 200);
  v_hoje   date := (now() at time zone 'America/Sao_Paulo')::date;
  v_itens  jsonb;
  v_total  integer;
  v_ultimo bigint;
  v_contas jsonb;
begin
  if not private.sessao_valida(p_actor, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('protocolo', x.protocolo, 'tipo', x.tipo, 'status', x.status, 'em', x.at,
                                               'prazo_ate', (x.at at time zone 'America/Sao_Paulo')::date + 15,
                                               'executado_em', x.executado_em, 'disponivel_ate', x.disponivel_ate,
                                               'baixado_em', x.baixado_em, 'resposta_motivo', x.resposta_motivo,
                                               'login_encerrado_em', x.login_encerrado_em)
                            order by x.id desc), '[]'::jsonb),
         count(*), min(x.id)
    into v_itens, v_total, v_ultimo
    from (select r.id, r.protocolo, r.tipo, r.status, r.at, r.executado_em, r.disponivel_ate, r.baixado_em,
                 r.resposta_motivo, r.login_encerrado_em
            from public.lgpd_requests r
           where p_antes_de is null or r.id < p_antes_de
           order by r.id desc
           limit v_limite) x;
  -- Pendentes (e quantos vencem em até 3 dias ou já venceram) e exclusões com o acesso ainda não encerrado (o Auth
  -- falhou depois de apagar os dados: a gestão precisa repetir).
  select jsonb_build_object(
           'pendentes', count(*) filter (where r.status = 'pendente'),
           'vencendo', count(*) filter (where r.status = 'pendente'
                                          and (r.at at time zone 'America/Sao_Paulo')::date + 15 between v_hoje and v_hoje + 3),
           'vencidos', count(*) filter (where r.status = 'pendente'
                                          and (r.at at time zone 'America/Sao_Paulo')::date + 15 < v_hoje),
           'a_concluir', count(*) filter (where r.status = 'executado'))
    into v_contas
    from public.lgpd_requests r
   where r.status = 'pendente' or (r.tipo = 'exclusao' and r.status = 'executado' and r.login_encerrado_em is null);
  return jsonb_build_object('itens', v_itens, 'proximo_antes_de', case when v_total = v_limite then v_ultimo end)
         || v_contas;
end
$$;

-- =====================================================================================================================
-- 7. O detalhe de um pedido (gestão): o que trava e o que a exclusão vai fazer, só por protocolos
-- =====================================================================================================================
create function public.lgpd_request_detail(p_actor uuid, p_session_id uuid, p_protocolo text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id       bigint;
  v_p        public.lgpd_requests;
  v_situacao text;
  v_anon     timestamptz;
begin
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_id := private.lgpd_pedido_id(p_protocolo);
  select * into v_p from public.lgpd_requests r where r.id = v_id and r.protocolo = p_protocolo;
  if not found then
    raise exception 'lgpd_request_not_found' using errcode = 'P0002';
  end if;
  select p.status, p.anonimizado_em into v_situacao, v_anon from public.profiles p where p.id = v_p.user_id;
  return jsonb_build_object(
    'protocolo', v_p.protocolo, 'tipo', v_p.tipo, 'status', v_p.status, 'em', v_p.at,
    'prazo_ate', (v_p.at at time zone 'America/Sao_Paulo')::date + 15,
    'executado_em', v_p.executado_em,
    'executado_por_nome', (select a.nome from public.admin_roles a where a.user_id = v_p.executado_por limit 1),
    'disponivel_ate', v_p.disponivel_ate, 'baixado_em', v_p.baixado_em, 'resposta_motivo', v_p.resposta_motivo,
    'login_encerrado_em', v_p.login_encerrado_em,
    'conta', case when v_anon is not null then 'excluida'
                  when v_situacao = 'ativo' then 'ativa'
                  when v_situacao = 'sinalizado' then 'sinalizada'
                  else 'bloqueada' end,
    -- Acesso ainda não entregue: pendente, ou liberado e não baixado dentro do prazo (a exclusão espera).
    'acesso_pendente', (select q.protocolo from public.lgpd_requests q
                         where q.user_id = v_p.user_id and q.tipo = 'acesso' and q.id <> v_p.id
                           and (q.status = 'pendente'
                                or (q.status = 'executado' and q.baixado_em is null and q.disponivel_ate > now()))
                         order by q.id desc limit 1),
    'cupons_na_fila', (select coalesce(jsonb_agg('C-' || x.id order by x.id), '[]'::jsonb)
                         from (select r.id from public.receipts r
                                where r.user_id = v_p.user_id and r.status = 'em_analise'
                                order by r.id limit 50) x),
    'cupons_na_fila_total', (select count(*) from public.receipts r
                              where r.user_id = v_p.user_id and r.status = 'em_analise'),
    'brindes_a_caminho', (select coalesce(jsonb_agg(d.protocolo order by d.id), '[]'::jsonb)
                            from public.redemptions d where d.user_id = v_p.user_id and d.status = 'enviado'),
    'brindes_a_cancelar', (select coalesce(jsonb_agg(jsonb_build_object('protocolo', d.protocolo, 'status', d.status)
                                                     order by d.id), '[]'::jsonb)
                             from public.redemptions d
                            where d.user_id = v_p.user_id
                              and d.status in ('disponivel', 'solicitado', 'aprovado', 'separado')),
    'brindes_entregues', (select count(*) from public.redemptions d
                           where d.user_id = v_p.user_id and d.status = 'entregue'));
end
$$;

-- =====================================================================================================================
-- 8. Acesso: a gestão libera; o titular baixa
-- =====================================================================================================================
create function public.lgpd_liberar(p_actor uuid, p_session_id uuid, p_protocolo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_id      bigint;
  v_titular uuid;
  v_anon    timestamptz;
  v_p       public.lgpd_requests;
  v_ate     timestamptz;
begin
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_id := private.lgpd_pedido_id(p_protocolo);
  select r.user_id into v_titular from public.lgpd_requests r where r.id = v_id and r.protocolo = p_protocolo;
  if v_titular is null then
    raise exception 'lgpd_request_not_found' using errcode = 'P0002';
  end if;
  -- Travas: perfil → pedido.
  select p.anonimizado_em into v_anon from public.profiles p where p.id = v_titular for share;
  select * into v_p from public.lgpd_requests r where r.id = v_id for update;
  if v_p.tipo <> 'acesso' then
    raise exception 'lgpd_wrong_type';
  end if;
  if v_p.status = 'executado' and v_p.disponivel_ate is not null then
    return jsonb_build_object('ok', true, 'protocolo', v_p.protocolo, 'disponivel_ate', v_p.disponivel_ate,
                              'repetido', true);
  end if;
  if v_p.status <> 'pendente' then
    raise exception 'lgpd_request_not_pending';
  end if;
  if v_anon is not null then
    raise exception 'lgpd_holder_deleted';
  end if;

  -- Até o fim do 7º dia em São Paulo: o titular vê só a data (no sino, no e-mail e no site).
  v_ate := (((now() at time zone 'America/Sao_Paulo')::date + 8)::timestamp at time zone 'America/Sao_Paulo')
           - interval '1 second';
  update public.lgpd_requests r
     set status = 'executado', executado_por = p_actor, executado_em = now(), disponivel_ate = v_ate
   where r.id = v_id;
  perform private.notify(v_titular, 'lgpd_liberado', 'Seus dados estão prontos',
                         v_p.protocolo || ' · baixe a cópia em Regulamento > Seus dados até '
                         || to_char(v_ate at time zone 'America/Sao_Paulo', 'DD/MM') || '.');
  insert into private.email_saida (user_id, modelo, dados)
  values (v_titular, 'lgpd_liberado', jsonb_build_object('protocolo', v_p.protocolo, 'disponivel_ate', v_ate));
  perform private.alertar_gestao(p_actor, 'lgpd_liberado', 'lgpd_requests', v_id::text);
  return jsonb_build_object('ok', true, 'protocolo', v_p.protocolo, 'disponivel_ate', v_ate, 'repetido', false);
end
$$;

-- O titular baixa os próprios dados (o serviço já conferiu a senha e o Turnstile e decifra as cifras com a AAD do
-- dono). Pedido de outra pessoa responde como inexistente. 5 por dia; recusa por limite é devolvida (fica o rastro).
create function public.lgpd_meus_dados(p_user_id uuid, p_session_id uuid, p_protocolo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_id bigint;
  v_p  public.lgpd_requests;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  v_id := private.lgpd_pedido_id(p_protocolo);
  -- Travas: perfil → pedido.
  perform 1 from public.profiles p where p.id = p_user_id and p.anonimizado_em is null for share;
  if not found then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  select * into v_p from public.lgpd_requests r
   where r.id = v_id and r.protocolo = p_protocolo and r.user_id = p_user_id
     for update;
  if not found then
    raise exception 'lgpd_request_not_found' using errcode = 'P0002';
  end if;
  if v_p.tipo <> 'acesso' then
    raise exception 'lgpd_wrong_type';
  end if;
  if v_p.status <> 'executado' or v_p.disponivel_ate is null then
    raise exception 'lgpd_request_not_released';
  end if;
  if v_p.disponivel_ate <= now() then
    raise exception 'lgpd_download_expired';
  end if;
  if not private.contar('lgpd_baixar:' || p_user_id::text, 5, interval '1 day') then
    return jsonb_build_object('ok', false, 'motivo', 'rate_limited');
  end if;
  update public.lgpd_requests r set baixado_em = coalesce(r.baixado_em, now()) where r.id = v_id;
  perform private.audit(p_user_id, 'lgpd_baixado', 'lgpd_requests', v_id::text, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'protocolo', v_p.protocolo, 'gerado_em', now(),
                            'dados', private.lgpd_dados_titular(p_user_id));
end
$$;

-- =====================================================================================================================
-- 9. Exclusão: cancela o que ainda não saiu, apaga os dados pessoais e encerra as sessões
-- =====================================================================================================================
create or replace function public.lgpd_anonymize(p_actor uuid, p_session_id uuid, p_protocolo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_id         bigint;
  v_titular    uuid;
  v_situacao   text;
  v_pedido     public.lgpd_requests;
  v_motivo     text;
  v_red        record;
  v_cancelados integer := 0;
begin
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_id := private.lgpd_pedido_id(p_protocolo);
  select r.user_id into v_titular from public.lgpd_requests r where r.id = v_id and r.protocolo = p_protocolo;
  if v_titular is null then
    raise exception 'lgpd_request_not_found' using errcode = 'P0002';
  end if;

  -- Travas: perfil (o resgate e o envio de cupom travam o perfil antes de gravar) → pedido. `for no key update`:
  -- espera as outras travas do perfil, mas não as chaves estrangeiras (um evento ou aviso gravado por quem já travou
  -- um resgate do titular não cai em impasse com esta exclusão).
  select p.status into v_situacao from public.profiles p where p.id = v_titular for no key update;
  select * into v_pedido from public.lgpd_requests r where r.id = v_id for update;
  if v_pedido.tipo <> 'exclusao' then
    raise exception 'lgpd_wrong_type';
  end if;
  if v_pedido.status = 'executado' then
    perform private.audit(p_actor, 'lgpd_anonimizado_repetido', 'lgpd_requests', v_id::text, '{}'::jsonb);
    return jsonb_build_object('ok', true, 'protocolo', v_pedido.protocolo, 'user_id', v_titular, 'repetido', true,
                              'login_encerrado', v_pedido.login_encerrado_em is not null, 'cancelados', 0);
  end if;
  if v_pedido.status <> 'pendente' then
    raise exception 'lgpd_request_not_pending';
  end if;

  -- Recusas (nada muda): caso de fraude aberto ou conta bloqueada (a gestão responde com motivo), acesso ainda não
  -- entregue (pendente, ou liberado e não baixado dentro do prazo: depois da exclusão o titular não entra para
  -- baixar), cupom na fila (a gestão decide antes) e brinde a caminho (espera a entrega).
  if v_situacao = 'sinalizado' then
    raise exception 'lgpd_account_flagged';
  end if;
  if v_situacao <> 'ativo' then
    raise exception 'lgpd_account_blocked';
  end if;
  if exists (select 1 from public.lgpd_requests q
              where q.user_id = v_titular and q.tipo = 'acesso'
                and (q.status = 'pendente'
                     or (q.status = 'executado' and q.baixado_em is null and q.disponivel_ate > now()))) then
    raise exception 'lgpd_access_pending';
  end if;
  if exists (select 1 from public.receipts r where r.user_id = v_titular and r.status = 'em_analise') then
    raise exception 'receipt_pending';
  end if;
  if exists (select 1 from public.redemptions d where d.user_id = v_titular and d.status = 'enviado') then
    raise exception 'redemption_in_transit';
  end if;

  -- Os brindes que ainda não saíram são cancelados (o site já avisa que se perdem). Travas: os resgates (por id) e só
  -- depois os produtos de resgate (por id), como a logística.
  v_motivo := 'Exclusão dos dados pedida pelo participante (' || v_pedido.protocolo || ').';
  perform 1 from public.redemptions d
   where d.user_id = v_titular and d.status in ('disponivel', 'solicitado', 'aprovado', 'separado')
   order by d.id
     for update;
  perform 1 from public.reward_products w
   where w.id in (select d.reward_product_id from public.redemptions d
                   where d.user_id = v_titular and d.status in ('disponivel', 'solicitado', 'aprovado', 'separado'))
   order by w.id
     for update;
  for v_red in
    select d.id, d.reward_product_id, d.origem, d.pontos
      from public.redemptions d
     where d.user_id = v_titular and d.status in ('disponivel', 'solicitado', 'aprovado', 'separado')
     order by d.id
  loop
    update public.redemptions d set status = 'cancelado', cancelado_motivo = v_motivo, updated_at = now()
     where d.id = v_red.id;
    update public.reward_products w set reservado = w.reservado - 1 where w.id = v_red.reward_product_id;
    if v_red.origem = 'pedido' then
      insert into public.points_ledger (user_id, tipo, valor, redemption_id, created_by)
      values (v_titular, 'devolucao_resgate', v_red.pontos, v_red.id, p_actor);
    end if;
    insert into public.redemption_events (redemption_id, user_id, status, por)
    values (v_red.id, v_titular, 'cancelado', p_actor);
    v_cancelados := v_cancelados + 1;
  end loop;

  -- Dos resgates fica o registro mínimo: brinde, situação, datas e rastreio.
  update public.redemptions d
     set endereco_enc = null, endereco_hash = null, telefone_enc = null, correcao_pedida = null,
         correcao_pedida_em = null, dados_apagados_em = now(), updated_at = now()
   where d.user_id = v_titular;

  update public.profiles p
     set nome = null, cpf_enc = null, nascimento = null, telefone_enc = null, uf = null,
         cpf_verificado_em = null, cpf_verificacao = null,
         endereco_enc = null, endereco_hash = null, endereco_em = null,
         status = 'bloqueado', anonimizado_em = now()
   where p.id = v_titular;
  delete from auth.sessions s where s.user_id = v_titular;
  -- Os avisos do sino são cópias de eventos para o titular (alguns com o texto de correção, que pode ter endereço), e
  -- os tokens de uso único do Auth guardam o e-mail: saem com a conta, que não entra mais.
  delete from public.notifications n where n.user_id = v_titular;
  delete from auth.one_time_tokens t where t.user_id = v_titular;
  update public.lgpd_requests r set status = 'executado', executado_por = p_actor, executado_em = now()
   where r.id = v_id;
  perform private.alertar_gestao(p_actor, 'lgpd_anonimizado', 'lgpd_requests', v_id::text,
                                 jsonb_build_object('cancelados', v_cancelados));
  return jsonb_build_object('ok', true, 'protocolo', v_pedido.protocolo, 'user_id', v_titular, 'repetido', false,
                            'login_encerrado', false, 'cancelados', v_cancelados);
end
$$;

-- Depois da exclusão, o serviço troca o e-mail e bane o usuário no Auth; aqui o banco confere que isso aconteceu,
-- tira o e-mail antigo de onde o Auth ainda o guarda e grava o fim do login (até lá, a lista e a tela pedem repetir).
create function public.lgpd_login_encerrado(p_actor uuid, p_session_id uuid, p_protocolo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_id     bigint;
  v_p      public.lgpd_requests;
  v_email  text;
  v_ban    timestamptz;
begin
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_id := private.lgpd_pedido_id(p_protocolo);
  select * into v_p from public.lgpd_requests r where r.id = v_id and r.protocolo = p_protocolo for update;
  if not found then
    raise exception 'lgpd_request_not_found' using errcode = 'P0002';
  end if;
  if v_p.tipo <> 'exclusao' then
    raise exception 'lgpd_wrong_type';
  end if;
  if v_p.status <> 'executado' then
    raise exception 'lgpd_request_not_pending';
  end if;
  if v_p.login_encerrado_em is not null then
    return jsonb_build_object('ok', true, 'protocolo', v_p.protocolo, 'login_encerrado_em', v_p.login_encerrado_em,
                              'repetido', true);
  end if;
  select u.email, u.banned_until into v_email, v_ban from auth.users u where u.id = v_p.user_id;
  if v_email is distinct from 'excluido-' || v_p.user_id::text || '@excluido.invalid'
     or v_ban is null or v_ban < now() + interval '1 year' then
    raise exception 'lgpd_login_not_closed';
  end if;
  -- O e-mail antigo sai de onde o Auth ainda o guarda: a identidade, o metadado do cadastro, a troca de e-mail
  -- pendente e os tokens de uso único.
  update auth.identities i
     set identity_data = jsonb_set(i.identity_data, '{email}', to_jsonb(v_email)), updated_at = now()
   where i.user_id = v_p.user_id and i.identity_data ? 'email';
  update auth.users u
     set raw_user_meta_data = case when u.raw_user_meta_data ? 'email'
                                   then jsonb_set(u.raw_user_meta_data, '{email}', to_jsonb(v_email))
                                   else u.raw_user_meta_data end,
         email_change = '', email_change_token_new = '', email_change_token_current = '', recovery_token = '',
         confirmation_token = ''
   where u.id = v_p.user_id;
  delete from auth.one_time_tokens t where t.user_id = v_p.user_id;
  update public.lgpd_requests r set login_encerrado_em = now() where r.id = v_id;
  perform private.audit(p_actor, 'lgpd_login_encerrado', 'lgpd_requests', v_id::text, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'protocolo', v_p.protocolo, 'login_encerrado_em', now(), 'repetido', false);
end
$$;

-- =====================================================================================================================
-- 10. Responder sem atender (só exclusão), com motivo de lista fixa
-- =====================================================================================================================
create function public.lgpd_responder(p_actor uuid, p_session_id uuid, p_protocolo text, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_id      bigint;
  v_titular uuid;
  v_p       public.lgpd_requests;
begin
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_motivo is null or p_motivo not in ('analise_de_fraude', 'obrigacao_legal') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  v_id := private.lgpd_pedido_id(p_protocolo);
  select r.user_id into v_titular from public.lgpd_requests r where r.id = v_id and r.protocolo = p_protocolo;
  if v_titular is null then
    raise exception 'lgpd_request_not_found' using errcode = 'P0002';
  end if;
  -- Travas: perfil → pedido.
  perform 1 from public.profiles p where p.id = v_titular for share;
  select * into v_p from public.lgpd_requests r where r.id = v_id for update;
  if v_p.tipo <> 'exclusao' then
    raise exception 'lgpd_wrong_type';
  end if;
  if v_p.status <> 'pendente' then
    raise exception 'lgpd_request_not_pending';
  end if;

  update public.lgpd_requests r
     set status = 'respondido', resposta_motivo = p_motivo, executado_por = p_actor, executado_em = now()
   where r.id = v_id;
  perform private.notify(v_titular, 'lgpd_respondido', 'Resposta ao seu pedido',
                         v_p.protocolo || ' · veja a resposta em Regulamento > Seus dados.');
  insert into private.email_saida (user_id, modelo, dados)
  values (v_titular, 'lgpd_respondido', jsonb_build_object('protocolo', v_p.protocolo));
  perform private.alertar_gestao(p_actor, 'lgpd_respondido', 'lgpd_requests', v_id::text,
                                 jsonb_build_object('motivo', p_motivo));
  return jsonb_build_object('ok', true, 'protocolo', v_p.protocolo, 'motivo', p_motivo);
end
$$;

-- =====================================================================================================================
-- 11. Quem executa: só o servidor (service_role)
-- =====================================================================================================================
-- Leem ou gravam linhas de auth.* (e-mail, sessões, identidades): dono postgres, como a lgpd_anonymize.
alter function public.lgpd_meus_dados(uuid, uuid, text) owner to postgres;
alter function public.lgpd_login_encerrado(uuid, uuid, text) owner to postgres;

revoke execute on function
  public.lgpd_request_detail(uuid, uuid, text),
  public.lgpd_liberar(uuid, uuid, text),
  public.lgpd_meus_dados(uuid, uuid, text),
  public.lgpd_login_encerrado(uuid, uuid, text),
  public.lgpd_responder(uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function
  public.lgpd_request_detail(uuid, uuid, text),
  public.lgpd_liberar(uuid, uuid, text),
  public.lgpd_meus_dados(uuid, uuid, text),
  public.lgpd_login_encerrado(uuid, uuid, text),
  public.lgpd_responder(uuid, uuid, text, text)
  to service_role;

comment on function public.lgpd_request_detail(uuid, uuid, text) is
  'admin lgpd ver (gestão): o pedido e, sem dado pessoal, o que trava ou muda na exclusão (protocolos de cupons e '
  'brindes, situação da conta, acesso pendente).';
comment on function public.lgpd_liberar(uuid, uuid, text) is
  'admin lgpd liberar (gestão): o titular baixa os próprios dados no site por 7 dias; sino, e-mail só com o protocolo e '
  'alerta. A gestão não vê os dados.';
comment on function public.lgpd_meus_dados(uuid, uuid, text) is
  'conta baixar-lgpd (titular, depois da senha e do Turnstile): os próprios dados do pedido liberado e no prazo, com as '
  'cifras para o serviço decifrar. 5 por dia.';
comment on function public.lgpd_anonymize(uuid, uuid, text) is
  'admin lgpd excluir (gestão): cancela os brindes que não saíram, apaga os dados pessoais do perfil e dos resgates, '
  'bloqueia a conta e encerra as sessões; ficam livro-razão, cupons, registro dos brindes e acessos. O serviço troca o '
  'e-mail e bane o usuário no Auth com o user_id devolvido.';
comment on function public.lgpd_login_encerrado(uuid, uuid, text) is
  'admin lgpd excluir, último passo (gestão): confere no Auth o e-mail trocado e o ban, alinha a identidade e grava o '
  'fim do login.';
comment on function public.lgpd_responder(uuid, uuid, text, text) is
  'admin lgpd responder (gestão): exclusão respondida sem atender, com motivo de lista fixa; sino, e-mail só com o '
  'protocolo e alerta.';
