-- Leituras do participante, termos novos e retenção dos uploads (migração 3 do sprint, parte 3 de 3). Spec S-05
-- (cartela, históricos, regras públicas e o índice de "em análise"), S-01 (A1 e F5) e LGPD. Pendências P-060 (parte
-- da S-05), P-064 e P-066.
--
-- As leituras logadas são `stable`, `security definer`, `search_path = ''`, executáveis só por `service_role`, com
-- private.sessao_valida antes de tudo; só leem linhas de p_user_id. A RLS e o GRANT de coluna continuam como segunda
-- barreira. A única leitura pública é regras_publicas() (lista fechada de chaves; exceção declarada no
-- 000_invariantes, lint 0028/0029).

-- =====================================================================================================================
-- 1. Regras públicas (S-05 item 1; contrato S4, C1, F6)
-- =====================================================================================================================
insert into public.settings (chave, valor, tipo, aceita_nulo, formato, descricao) values
  ('suporte_url', 'null', 'string', true, '^https://[A-Za-z0-9.-]+\.[a-z]{2,}(/[^[:space:]]*)?$',
   'Link do suporte (WhatsApp) mostrado no app. Nulo até a Baly definir.');

-- Nunca devolve parâmetros do risco ou da amostra, captcha_ativo nem modo_instabilidade.
create function public.regras_publicas()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'max_pontos_cupom', private.setting('max_pontos_cupom'),
    'max_cupons_dia', private.setting('max_cupons_dia'),
    'max_fotos_cupom', private.setting('max_fotos_cupom'),
    'foto_max_bytes', private.setting('foto_max_bytes'),
    'prazo_analise_h', private.setting('prazo_analise_h'),
    'compras_inicio', private.setting('compras_inicio'),
    'compras_fim', private.setting('compras_fim'),
    'idade_minima', private.setting('idade_minima'),
    'suporte_url', private.setting('suporte_url'),
    'termos', jsonb_build_object('regulamento', private.setting('versao_regulamento'),
                                 'privacidade', private.setting('versao_privacidade')));
$$;
revoke execute on function public.regras_publicas() from public;
grant execute on function public.regras_publicas() to anon, authenticated;

-- =====================================================================================================================
-- 2. Cartela e históricos (S-05 item 4; contrato A4 a A7, H2 a H4)
-- =====================================================================================================================
-- "Em análise" por participante sem ler os cupons decididos (cartela e resumo).
create index receipts_em_analise_user_idx on public.receipts (user_id) include (pontos_declarados)
  where status = 'em_analise';

-- Pontos do cupom para o participante: aprovado → aprovados (já corrigidos); em análise → declarados; senão 0.
create function private.pontos_do_cupom(p_status text, p_aprovados integer, p_declarados integer)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_status when 'aprovado' then coalesce(p_aprovados, 0) when 'em_analise' then p_declarados else 0 end;
$$;

-- `cartela`: disponível, acumulado, em análise, usados, próximo prêmio, prêmios liberados e os 5 últimos movimentos.
create function public.cartela(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_saldo     integer;
  v_acumulado integer;
  v_usados    integer;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_user_id and p.anonimizado_em is null) then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  select coalesce(b.saldo, 0), coalesce(b.acumulado, 0), coalesce(b.resgatado, 0)
    into v_saldo, v_acumulado, v_usados
    from (select 1) um left join public.balances b on b.user_id = p_user_id;

  return jsonb_build_object(
    'disponivel', v_saldo,
    'acumulado', v_acumulado,
    'usados', v_usados,
    'em_analise', (select coalesce(sum(r.pontos_declarados), 0) from public.receipts r
                    where r.user_id = p_user_id and r.status = 'em_analise'),
    -- Menor faixa ativa acima do disponível (como nextTier); sem próximo: nulo.
    'proximo_premio', (select jsonb_build_object('id', w.id, 'nome', w.nome, 'faixa_pontos', w.faixa_pontos,
                                                 'faltam', w.faixa_pontos - v_saldo, 'imagem_url', null)
                         from public.reward_products w
                        where w.ativo and w.faixa_pontos > v_saldo
                        order by w.faixa_pontos, w.ordem, w.id
                        limit 1),
    -- Faixas até o disponível, ativas e com estoque; com saldo negativo (estorno), nenhuma.
    'premios_liberados', (select jsonb_build_object(
                                   'quantidade', count(*),
                                   'maior', (select jsonb_build_object('id', m.id, 'nome', m.nome)
                                               from public.reward_products m
                                              where m.ativo and m.disponivel > 0 and m.faixa_pontos <= v_saldo
                                              order by m.faixa_pontos desc, m.ordem, m.id
                                              limit 1))
                            from public.reward_products w
                           where w.ativo and w.disponivel > 0 and w.faixa_pontos <= v_saldo),
    -- Os 5 últimos movimentos (cupons e resgates). A tela monta o rótulo: loja, CNPJ formatado ou modelo do prêmio.
    'atividade', (select coalesce(jsonb_agg(a.item order by a.em desc, a.ordem), '[]'::jsonb)
                    from (select x.item, x.em, x.ordem
                            from (select jsonb_build_object('tipo', 'cupom', 'status', r.status, 'em', r.created_at,
                                                            'cnpj', r.cnpj, 'loja', private.nome_loja(r.cnpj) -> 'loja',
                                                            'pontos', private.pontos_do_cupom(r.status, r.pontos_aprovados,
                                                                                              r.pontos_declarados)) as item,
                                         r.created_at as em, 1 as ordem
                                    from (select q.* from public.receipts q where q.user_id = p_user_id
                                           order by q.created_at desc limit 5) r
                                  union all
                                  select jsonb_build_object('tipo', 'resgate', 'status', d.status, 'em', d.created_at,
                                                            'modelo', w.modelo,
                                                            'pontos', case when d.status = 'cancelado' then 0 else -d.pontos end),
                                         d.created_at, 2
                                    from (select e.* from public.redemptions e where e.user_id = p_user_id
                                           order by e.created_at desc limit 5) d
                                    join public.reward_products w on w.id = d.reward_product_id) x
                           order by x.em desc, x.ordem
                           limit 5) a));
end
$$;

-- `historico cupons` (H2, H3): keyset (created_at, id) decrescente; p_id devolve um cupom só (`cupom ver`). O cursor
-- ({em, id} do último item) é montado e conferido pelo serviço; só linhas de p_user_id.
create function public.historico_cupons(p_user_id uuid, p_session_id uuid, p_antes_em timestamptz, p_antes_id bigint,
                                        p_limite integer, p_id bigint default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 20), 1), 200);
  v_prazo  integer := (private.setting('prazo_analise_h') #>> '{}')::integer;
  v_itens  jsonb;
  v_total  integer;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if (p_antes_em is null) <> (p_antes_id is null) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id,
           'protocolo', 'C-' || x.id,
           'cnpj', x.cnpj,
           'uf', x.uf,
           'loja', private.nome_loja(x.cnpj) -> 'loja',
           'emitido_aamm', x.emitido_aamm,
           'emissao', substr(x.emitido_aamm, 3, 2) || '/20' || substr(x.emitido_aamm, 1, 2),
           'enviado_em', x.created_at,
           'status', x.status,
           'pontos', private.pontos_do_cupom(x.status, x.pontos_aprovados, x.pontos_declarados),
           'corrigido', x.corrigido,
           'qtd_total', (select coalesce(sum(i.qtd), 0) from public.receipt_items i where i.receipt_id = x.id),
           'itens', (select coalesce(jsonb_agg(jsonb_build_object('sku', i.sku, 'nome', pr.nome, 'embalagem', pr.embalagem,
                                                                  'qtd', i.qtd, 'qtd_aprovada', i.qtd_aprovada)
                                               order by i.id), '[]'::jsonb)
                       from public.receipt_items i join public.products pr on pr.sku = i.sku
                      where i.receipt_id = x.id),
           'chave', x.access_key,
           'motivo', x.motivo,
           -- Reenvio: reprovado por motivo que permite (só "Foto ilegível"), que não é reenvio e ainda não foi reenviado.
           'pode_reenviar', x.status = 'reprovado' and coalesce(x.permite_reenvio, false) and x.reenvio_de is null
                            and not exists (select 1 from public.receipts n where n.reenvio_de = x.id),
           'prazo_ate', case when x.status = 'em_analise' then x.created_at + make_interval(hours => v_prazo) end)
           order by x.created_at desc, x.id desc), '[]'::jsonb),
         count(*)
    into v_itens, v_total
    from (select r.id, r.cnpj, r.uf, r.emitido_aamm, r.created_at, r.status, r.pontos_aprovados, r.pontos_declarados,
                 r.corrigido, r.access_key, r.reenvio_de, m.texto as motivo, m.permite_reenvio
            from public.receipts r
            left join public.rejection_reasons m on m.id = r.rejection_reason_id
           where r.user_id = p_user_id
             and (p_id is null or r.id = p_id)
             and (p_antes_em is null or (r.created_at, r.id) < (p_antes_em, p_antes_id))
           order by r.created_at desc, r.id desc
           limit v_limite) x;

  return jsonb_build_object(
    'itens', v_itens,
    'proximo', case when v_total = v_limite
                    then jsonb_build_object('em', v_itens -> (v_total - 1) -> 'enviado_em',
                                            'id', v_itens -> (v_total - 1) -> 'id') end);
end
$$;

-- `historico resgates` (H4): linha do tempo em ordem; sem endereço, hash, chave de idempotência nem motivo interno.
-- O status vai como está no banco; a tela mostra `solicitado` como "Solicitado ✓ · Aprovado em andamento".
create function public.historico_resgates(p_user_id uuid, p_session_id uuid, p_antes_em timestamptz,
                                          p_antes_id bigint, p_limite integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 20), 1), 200);
  v_itens  jsonb;
  v_total  integer;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if (p_antes_em is null) <> (p_antes_id is null) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id,
           'protocolo', x.protocolo,
           'premio', jsonb_build_object('nome', w.nome, 'modelo', w.modelo, 'imagem_url', null),
           'pontos', x.pontos,
           'em', x.created_at,
           'status', x.status,
           'eventos', (select coalesce(jsonb_agg(jsonb_build_object('status', ev.status, 'em', ev.at) order by ev.id),
                                       '[]'::jsonb)
                         from public.redemption_events ev where ev.redemption_id = x.id),
           'rastreio', x.rastreio,
           'cancelado', x.status = 'cancelado')
           order by x.created_at desc, x.id desc), '[]'::jsonb),
         count(*)
    into v_itens, v_total
    from (select d.id, d.protocolo, d.reward_product_id, d.pontos, d.created_at, d.status, d.rastreio
            from public.redemptions d
           where d.user_id = p_user_id
             and (p_antes_em is null or (d.created_at, d.id) < (p_antes_em, p_antes_id))
           order by d.created_at desc, d.id desc
           limit v_limite) x
    join public.reward_products w on w.id = x.reward_product_id;

  return jsonb_build_object(
    'itens', v_itens,
    'proximo', case when v_total = v_limite
                    then jsonb_build_object('em', v_itens -> (v_total - 1) -> 'em',
                                            'id', v_itens -> (v_total - 1) -> 'id') end);
end
$$;

-- `premios listar` logado (S-05 item 5; DECISOES §4.3; antecipada da migração 5 a pedido da frente U): prêmios
-- ativos por faixa, com o estado e as unidades disponíveis (mantido para quem está logado, DECISOES §2).
create function public.premios_logado(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'nome', w.nome, 'modelo', w.modelo,
                                                       'faixa_pontos', w.faixa_pontos, 'estado', w.estado,
                                                       'disponivel', w.disponivel, 'imagem_url', null)
                                    order by w.faixa_pontos, w.ordem, w.id), '[]'::jsonb)
            from (select r.id, r.nome, r.modelo, r.faixa_pontos, r.estado, r.disponivel, r.ordem
                    from public.reward_products r
                   where r.ativo
                   order by r.faixa_pontos, r.ordem, r.id
                   limit 200) w);
end
$$;

-- =====================================================================================================================
-- 3. Termos novos (P-066; contrato A1, F5, L31)
-- =====================================================================================================================
-- Pendente quando o último aceite do regulamento ou da política não é da versão vigente (ou foi recusado).
create function private.termos_pendentes(p_user uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
      from (values ('regulamento', private.setting('versao_regulamento') #>> '{}'),
                   ('privacidade', private.setting('versao_privacidade') #>> '{}')) as t (tipo, versao)
     where not coalesce((select c.versao = t.versao and c.concedido
                           from public.consents c
                          where c.user_id = p_user and c.tipo = t.tipo
                          order by c.at desc, c.id desc
                          limit 1), false));
$$;

-- `conta perfil` com aceite_termos (F5): grava o aceite das versões vigentes que faltam. Nada pendente: nada grava.
create function public.accept_terms(p_user_id uuid, p_session_id uuid, p_ip_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gravados integer;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_ip_hash is not null and p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  -- Ordem de travas: perfil.
  perform 1 from public.profiles p where p.id = p_user_id and p.anonimizado_em is null for update;
  if not found then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;

  insert into public.consents (user_id, tipo, versao, concedido, ip_hash)
  select p_user_id, t.tipo, t.versao, true, p_ip_hash
    from (values ('regulamento', private.setting('versao_regulamento') #>> '{}'),
                 ('privacidade', private.setting('versao_privacidade') #>> '{}')) as t (tipo, versao)
   where not coalesce((select c.versao = t.versao and c.concedido
                         from public.consents c
                        where c.user_id = p_user_id and c.tipo = t.tipo
                        order by c.at desc, c.id desc
                        limit 1), false);
  get diagnostics v_gravados = row_count;
  if v_gravados > 0 then
    perform private.audit(p_user_id, 'termos_aceitos', 'profiles', p_user_id::text,
                          jsonb_build_object('regulamento', private.setting('versao_regulamento'),
                                             'privacidade', private.setting('versao_privacidade')));
  end if;
  return jsonb_build_object('ok', true, 'termos_pendentes', false, 'gravados', v_gravados);
end
$$;

-- `conta resumo` (A1, H1): os campos que faltavam (em análise, totais e termos pendentes). Mesma assinatura.
create or replace function public.account_summary(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_nome text;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select p.nome into v_nome from public.profiles p where p.id = p_user_id and p.anonimizado_em is null;
  if not found then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'nome', v_nome,
    'saldo', coalesce((select b.saldo from public.balances b where b.user_id = p_user_id), 0),
    'nao_lidas', (select count(*) from public.notifications n where n.user_id = p_user_id and not n.lida),
    'em_analise', (select coalesce(sum(r.pontos_declarados), 0) from public.receipts r
                    where r.user_id = p_user_id and r.status = 'em_analise'),
    'total_cupons', (select count(*) from public.receipts r where r.user_id = p_user_id),
    'total_resgates', (select count(*) from public.redemptions d where d.user_id = p_user_id),
    'termos_pendentes', private.termos_pendentes(p_user_id));
end
$$;

-- =====================================================================================================================
-- 4. Retenção dos uploads (P-064, LGPD): o HMAC do IP e o aparelho saem depois de 7 dias
-- =====================================================================================================================
-- Por que 7 dias: o IP do upload só serve ao limite por IP (janela de 1 h, contada em private.rate_limits) e a quem
-- passa o contexto para a foto no registro (minutos). Uma semana cobre a investigação de abuso recente das URLs de
-- upload; a trilha legal do acesso fica em private.access_logs (IP cifrado, 6 meses, Marco Civil). A linha do
-- upload fica (caminho e situação servem ao job do Storage e ao foto_id da moderação), sem o IP e sem o aparelho.
alter table private.uploads_emitidos
  alter column ip_hash drop not null,
  add constraint uploads_emitidos_ip_ate_o_fim check (ip_hash is not null or status in ('processado', 'recusado'));
comment on column private.uploads_emitidos.ip_hash is
  'HMAC do IP de quem pediu a URL. Apagado 7 dias depois do fim do upload (private.reter_uploads; P-064).';

create function private.reter_uploads(p_limite integer)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_total integer;
begin
  update private.uploads_emitidos u
     set ip_hash = null, device_hash = null
   where u.id in (select x.id
                    from private.uploads_emitidos x
                   where x.status in ('processado', 'recusado')
                     and coalesce(x.processado_em, x.emitido_em) < now() - interval '7 days'
                     and (x.ip_hash is not null or x.device_hash is not null)
                   order by x.emitido_em
                   limit least(greatest(coalesce(p_limite, 1000), 1), 10000)
                     for update skip locked);
  get diagnostics v_total = row_count;
  return v_total;
end
$$;
comment on function private.reter_uploads(integer) is
  'Job (pg_cron, diário): apaga o HMAC do IP e o aparelho dos uploads encerrados há mais de 7 dias (P-064).';

select cron.schedule('baly_reter_uploads', '40 6 * * *', 'select private.reter_uploads(10000)');

-- =====================================================================================================================
-- 5. Quem executa: só o servidor
-- =====================================================================================================================
revoke execute on function
  public.cartela(uuid, uuid),
  public.historico_cupons(uuid, uuid, timestamptz, bigint, integer, bigint),
  public.historico_resgates(uuid, uuid, timestamptz, bigint, integer),
  public.premios_logado(uuid, uuid),
  public.accept_terms(uuid, uuid, text)
  from public, anon, authenticated;

grant execute on function
  public.cartela(uuid, uuid),
  public.historico_cupons(uuid, uuid, timestamptz, bigint, integer, bigint),
  public.historico_resgates(uuid, uuid, timestamptz, bigint, integer),
  public.premios_logado(uuid, uuid),
  public.accept_terms(uuid, uuid, text)
  to service_role;
