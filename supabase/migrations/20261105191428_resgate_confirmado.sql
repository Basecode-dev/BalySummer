-- Resgate confirmado pelo participante e e-mail de confirmação (regulamento oficial novo da Baly, 05/11/2026,
-- cláusulas 2.2, 4.4, 5.2 h, 8.1, 8.2.1, 8.6 a 8.6.4, 9.2 e 9.6 a 9.6.2; decisões do responsável de 05/11):
--
--   1. o brinde da faixa deixa de ser enviado automaticamente: a concessão nasce `disponivel` (sempre, também na
--      concessão retroativa ao ativar uma faixa) e só vai para a logística quando o participante **confirma o
--      resgate** (8.6.1, 8.6.2), com o endereço de entrega informado ali ou o do perfil. Os pontos continuam sem
--      desconto (8.7); a faixa continua cumulativa e única por CPF (8.2.1 a 8.2.3);
--   2. o prazo de postagem (30 dias, `prazo_postagem_dias`) passa a contar da confirmação (4.4, 9.2): a concessão
--      `disponivel` não tem prazo nem endereço; `confirmado_em` registra a confirmação;
--   3. o endereço do perfil serve só para pré-preencher o resgate: `set_profile_address` deixa de liberar ou trocar o
--      endereço das concessões (responde 0 nos dois contadores antigos, mantidos pela tela);
--   4. `confirm_redemption` (participante, D34): confere a sessão, trava perfil → resgate (BD-04), aceita só a
--      concessão `disponivel` do próprio participante e uma vez só, copia a cifra do endereço (a informada, cifrada
--      pelo servidor com a AAD do dono, ou a do perfil), opcionalmente a salva no perfil, grava `confirmado_em`, o
--      prazo e o status `solicitado`, e **enfileira o e-mail** na mesma transação;
--   5. fila de saída de e-mails `private.email_saida` (outbox): só o que não é dado pessoal (protocolo, nome e modelo
--      do brinde, faixa e prazo), conferido por CHECK; o e-mail do destinatário é lido do Auth só na reserva do lote
--      (`email_saida_reservar`, `for update skip locked`), nunca guardado; `email_saida_marcar` grava enviado, falha
--      (com espera crescente e limite de 5 tentativas), recusa permanente ou devolução; retenção diária (pg_cron):
--      enviados saem em 7 dias, desistidos em 30. Confirmações do mesmo participante antes do envio vão no mesmo
--      e-mail (o relay do Google Workspace aceita ~10 mil por remetente a cada 24 h, P-214);
--   6. logística, leituras e LGPD com o status novo: a logística não vê `disponivel` (só o confirmado entra na fila
--      dela), as leituras do participante trazem o id e `confirmado_em` para a tela de resgate, e a anonimização conta
--      `disponivel` como em andamento (como o antigo `aguardando_endereco`).
--
-- Funções novas ou trocadas: `security definer` (as de public), `search_path = ''`, executáveis só por
-- `service_role`; as de escrita do participante recebem (p_user_id, p_session_id) e conferem a sessão no banco. As do
-- job da fila são exceções declaradas da D34 (sem sessão, como a limpeza do Storage). Ordem de travas (BD-04):
-- perfil → resgate (por id) → fila de e-mail.

-- =====================================================================================================================
-- 1. Concessão `disponivel` e confirmação do resgate
-- =====================================================================================================================
alter table public.redemptions
  add column confirmado_em timestamptz,
  drop constraint redemptions_status_check,
  drop constraint redemptions_endereco_para_entrega,
  drop constraint redemptions_faixa_com_prazo;

-- Concessões que esperavam o endereço passam a esperar a confirmação (só há no desenvolvimento: a produção nasce
-- depois desta migração). O prazo some: ele conta da confirmação.
with migradas as (
  update public.redemptions d
     set status = 'disponivel', prazo_postagem_ate = null, endereco_enc = null, endereco_hash = null, updated_at = now()
   where d.origem = 'faixa' and d.status = 'aguardando_endereco'
  returning d.id, d.user_id
)
insert into public.redemption_events (redemption_id, user_id, status, por)
select m.id, m.user_id, 'disponivel', null from migradas m;

-- Concessões já liberadas antes desta migração: a confirmação é a data em que viraram `solicitado`.
update public.redemptions d
   set confirmado_em = coalesce((select min(e.at) from public.redemption_events e
                                  where e.redemption_id = d.id and e.status = 'solicitado'), d.created_at)
 where d.origem = 'faixa' and d.status <> 'cancelado' and d.status <> 'disponivel';
update public.redemptions d
   set confirmado_em = (select min(e.at) from public.redemption_events e
                         where e.redemption_id = d.id and e.status = 'solicitado')
 where d.origem = 'faixa' and d.status = 'cancelado';

alter table public.redemptions
  add constraint redemptions_status_check
    check (status in ('disponivel', 'solicitado', 'aprovado', 'separado', 'enviado', 'entregue', 'cancelado')),
  add constraint redemptions_endereco_para_entrega
    check (entrega <> 'casa' or endereco_enc is not null or status in ('disponivel', 'cancelado')),
  -- `disponivel`: sem endereço, sem confirmação e sem prazo. Confirmado (da faixa): com os dois.
  add constraint redemptions_disponivel_sem_confirmacao
    check (status <> 'disponivel'
           or (origem = 'faixa' and endereco_enc is null and endereco_hash is null and confirmado_em is null
               and prazo_postagem_ate is null)),
  add constraint redemptions_faixa_confirmada
    check (origem <> 'faixa' or status in ('disponivel', 'cancelado')
           or (confirmado_em is not null and prazo_postagem_ate is not null));
comment on column public.redemptions.confirmado_em is
  'Confirmação do resgate pelo participante (regulamento 8.6.1). Nulo enquanto `disponivel`.';
comment on column public.redemptions.prazo_postagem_ate is
  'Postagem até esta data: confirmação + prazo_postagem_dias (regulamento 4.4 e 9.2). Nulo enquanto `disponivel`.';
comment on column public.redemptions.status is
  '`disponivel` (faixa atingida, falta o participante confirmar o resgate) → `solicitado` (confirmado) → `aprovado` '
  '→ `separado` → `enviado` → `entregue`; ou `cancelado`.';

-- Fila de cada participante para a cartela, o histórico e a tela de resgate.
create index redemptions_disponiveis_idx on public.redemptions (user_id) where status = 'disponivel';

-- Uma concessão: sempre `disponivel` (8.6), sem endereço nem prazo. Quem chama já travou o perfil e atualiza o
-- contador do produto depois (ordem de travas). A assinatura antiga (com o endereço do perfil) sai com DROP.
drop function private.conceder_brinde(uuid, bigint, text, integer, text, text, uuid);
create function private.conceder_brinde(p_user uuid, p_reward bigint, p_nome text, p_faixa integer, p_actor uuid)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_id bigint;
begin
  insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, idempotency_key, origem)
  values (p_user, p_reward, p_faixa, 'disponivel', 'casa', gen_random_uuid(), 'faixa')
  returning id into v_id;
  insert into public.redemption_events (redemption_id, user_id, status, por) values (v_id, p_user, 'disponivel', p_actor);
  perform private.notify(p_user, 'brinde_concedido', 'Faixa de ' || p_faixa || ' pontos atingida!',
                         'Você ganhou: ' || p_nome || '. Entre em Prêmios e confirme o resgate para receber o brinde.');
  perform private.audit(p_actor, 'brinde_concedido', 'redemptions', v_id::text,
                        jsonb_build_object('faixa_pontos', p_faixa, 'status', 'disponivel'));
  return v_id;
end
$$;

-- Toda faixa ativa até o acumulado que o participante ainda não recebeu, como na faixas_so_adm, sem o endereço.
create or replace function private.conceder_faixas(p_user uuid, p_acumulado integer, p_actor uuid)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  w       record;
  v_disp  integer;
  v_total integer;
  v_n     integer := 0;
begin
  for w in
    select r.id, r.nome, r.faixa_pontos
      from public.reward_products r
     where r.ativo and r.faixa_pontos <= p_acumulado
       and not exists (select 1 from public.redemptions d
                        where d.user_id = p_user and d.reward_product_id = r.id
                          and (d.origem = 'faixa' or d.status <> 'cancelado'))
     order by r.id
  loop
    perform private.conceder_brinde(p_user, w.id, w.nome, w.faixa_pontos, p_actor);
    -- Produto de resgate depois do resgate (BD-04), um de cada vez, por id.
    update public.reward_products r set reservado = r.reservado + 1 where r.id = w.id
    returning r.disponivel, r.estoque_total into v_disp, v_total;
    perform private.alertar_estoque_concessao(p_actor, w.id, v_disp + 1, v_disp, v_total);
    v_n := v_n + 1;
  end loop;
  return v_n;
end
$$;

-- Ativar ou desativar a faixa (só o administrador), como na faixas_so_adm: a concessão retroativa também nasce
-- `disponivel`; o perfil continua travado (skip locked) antes do produto.
create or replace function public.set_reward_active(p_user_id uuid, p_session_id uuid, p_id bigint, p_ativo boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_w      public.reward_products;
  v_lote   integer := (private.setting('faixas_lote') #>> '{}')::integer;
  c        record;
  v_n      integer := 0;
  v_restam integer := 0;
  v_disp   integer;
begin
  if not private.eh_adm(p_user_id, p_session_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_ativo is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  -- Consultiva exclusiva: espera as aprovações em curso e segura as novas até o fim desta transação.
  perform pg_advisory_xact_lock(hashtextextended('baly:faixas', 0));
  select * into v_w from public.reward_products w where w.id = p_id;
  if not found then
    raise exception 'reward_not_found' using errcode = 'P0002';
  end if;

  if p_ativo then
    for c in
      select p.id
        from public.balances b
        join public.profiles p on p.id = b.user_id
       where b.acumulado >= v_w.faixa_pontos and p.status = 'ativo' and p.anonimizado_em is null
         and not exists (select 1 from private.staff_impedidos i where i.cpf_hash = p.cpf_hash)
         and not exists (select 1 from public.admin_roles r where r.cpf_hash = p.cpf_hash)
         and not exists (select 1 from public.redemptions d
                          where d.user_id = p.id and d.reward_product_id = p_id
                            and (d.origem = 'faixa' or d.status <> 'cancelado'))
       order by p.id
       limit v_lote
    loop
      perform 1
        from public.profiles p
       where p.id = c.id and p.status = 'ativo' and p.anonimizado_em is null
         for update skip locked;
      continue when not found;
      perform private.conceder_brinde(c.id, p_id, v_w.nome, v_w.faixa_pontos, p_user_id);
      v_n := v_n + 1;
    end loop;
    select count(*)::integer into v_restam
      from public.balances b
      join public.profiles p on p.id = b.user_id
     where b.acumulado >= v_w.faixa_pontos and p.status = 'ativo' and p.anonimizado_em is null
       and not exists (select 1 from private.staff_impedidos i where i.cpf_hash = p.cpf_hash)
       and not exists (select 1 from public.admin_roles r where r.cpf_hash = p.cpf_hash)
       and not exists (select 1 from public.redemptions d
                        where d.user_id = p.id and d.reward_product_id = p_id
                          and (d.origem = 'faixa' or d.status <> 'cancelado'));
  end if;

  -- Produto de resgate por último.
  select * into v_w from public.reward_products w where w.id = p_id for update;
  update public.reward_products w set ativo = p_ativo, reservado = w.reservado + v_n where w.id = p_id
  returning w.disponivel into v_disp;
  if v_w.ativo <> p_ativo then
    perform private.alertar_gestao(p_user_id, case when p_ativo then 'premio_ativado' else 'premio_desativado' end,
                                   'reward_products', p_id::text, jsonb_build_object('ativo', p_ativo));
  end if;
  if v_n > 0 then
    perform private.audit(p_user_id, 'faixa_retroativa', 'reward_products', p_id::text,
                          jsonb_build_object('concedidos', v_n, 'restantes', v_restam));
    perform private.alertar_estoque_concessao(p_user_id, p_id, v_disp + v_n, v_disp, v_w.estoque_total);
  end if;
  return jsonb_build_object('ok', true, 'id', p_id, 'ativo', p_ativo,
                            'retroativos', jsonb_build_object('concedidos', v_n, 'restantes', v_restam));
end
$$;

-- =====================================================================================================================
-- 2. Fila de saída de e-mails (outbox), sem dado pessoal
-- =====================================================================================================================
-- Tentativas por e-mail antes de desistir (uma fonte só para a reserva e a marcação).
create function private.email_saida_tentativas_max()
returns integer
language sql
immutable
set search_path = ''
as $$
  select 5;
$$;

-- Os dados do modelo `resgate_confirmado`: `{brindes: [{protocolo, nome, modelo, faixa_pontos, prazo_postagem_ate}]}`,
-- de 1 a 50 brindes, nenhuma outra chave. Nada de e-mail, nome da pessoa, CPF ou endereço cabe aqui. Em plpgsql (sem
-- inlining): cada passo só roda depois do anterior, e nenhum lança com a entrada fora da forma.
create function private.email_saida_dados_validos(p_modelo text, p_dados jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_item jsonb;
begin
  if p_modelo is distinct from 'resgate_confirmado' or jsonb_typeof(p_dados) is distinct from 'object' then
    return false;
  end if;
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

create table private.email_saida (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  modelo        text not null,
  dados         jsonb not null,
  criado_em     timestamptz not null default now(),
  tentativas    integer not null default 0 check (tentativas between 0 and 5),
  -- Próxima vez em que o item pode ser reservado: a reserva o empurra (prazo da reserva) e a falha também (espera).
  disponivel_em timestamptz not null default now(),
  reserva       uuid,
  enviado_em    timestamptz,
  desistido_em  timestamptz,
  -- Só o código do erro (lista do job), nunca a mensagem do servidor de e-mail.
  erro_codigo   text check (erro_codigo ~ '^[a-z][a-z_]{0,39}$'),
  constraint email_saida_dados_validos check (private.email_saida_dados_validos(modelo, dados)),
  constraint email_saida_um_fim check (enviado_em is null or desistido_em is null),
  constraint email_saida_reserva_aberta check (reserva is null or (enviado_em is null and desistido_em is null))
);
comment on table private.email_saida is
  'Fila de saída de e-mails (outbox): só protocolo, brinde e prazo; o destinatário vem do Auth só na reserva do lote.';
comment on column private.email_saida.dados is
  'Só o que não é dado pessoal, na forma conferida por private.email_saida_dados_validos.';

create index email_saida_fila_idx on private.email_saida (disponivel_em, id) where enviado_em is null and desistido_em is null;
create index email_saida_user_idx on private.email_saida (user_id);
create index email_saida_enviados_idx on private.email_saida (enviado_em) where enviado_em is not null;
create index email_saida_desistidos_idx on private.email_saida (desistido_em) where desistido_em is not null;
alter table private.email_saida enable row level security;

-- Enfileira o e-mail do resgate confirmado. Confirmação do mesmo participante enquanto o e-mail anterior ainda não
-- saiu (nem foi reservado) vai no mesmo e-mail. Quem chama travou o perfil: as confirmações dele não correm juntas.
create function private.enfileirar_resgate_confirmado(p_user uuid, p_brinde jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update private.email_saida e
     set dados = jsonb_build_object('brindes', (e.dados -> 'brindes') || jsonb_build_array(p_brinde))
   where e.id = (select x.id from private.email_saida x
                  where x.user_id = p_user and x.modelo = 'resgate_confirmado'
                    and x.enviado_em is null and x.desistido_em is null and x.reserva is null and x.tentativas = 0
                    and jsonb_array_length(x.dados -> 'brindes') < 50
                  order by x.id desc
                  limit 1
                    for update skip locked);
  if not found then
    insert into private.email_saida (user_id, modelo, dados)
    values (p_user, 'resgate_confirmado', jsonb_build_object('brindes', jsonb_build_array(p_brinde)));
  end if;
end
$$;

-- =====================================================================================================================
-- 3. Confirmar o resgate (participante; regulamento 8.6.1 e 9.2)
-- =====================================================================================================================
-- O servidor já conferiu a senha e o Turnstile e, se veio endereço, o cifrou com a AAD do dono e calculou o HMAC. Sem
-- endereço, vale o do perfil; sem nenhum, `address_required`. Só a concessão `disponivel` do próprio participante (a
-- de outra pessoa responde como inexistente) e uma vez só.
create function public.confirm_redemption(p_user_id uuid, p_session_id uuid, p_id bigint, p_endereco_enc text,
                                          p_endereco_hash text, p_salvar_no_perfil boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_perfil public.profiles;
  v_red    public.redemptions;
  v_w      public.reward_products;
  v_enc    text;
  v_hash   text;
  v_agora  timestamptz := now();
  v_dias   integer := (private.setting('prazo_postagem_dias') #>> '{}')::integer;
  v_prazo  timestamptz;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_id is null or p_salvar_no_perfil is null or (p_endereco_enc is null) <> (p_endereco_hash is null)
     or (p_salvar_no_perfil and p_endereco_enc is null) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if p_endereco_enc is not null
     and (p_endereco_enc !~ '^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'
          or char_length(p_endereco_enc) > 2048 or p_endereco_hash !~ '^[0-9a-f]{64}$') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  -- Travas (BD-04): perfil → resgate.
  select * into v_perfil from public.profiles p where p.id = p_user_id and p.anonimizado_em is null for update;
  if not found then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  if v_perfil.status = 'bloqueado' then
    raise exception 'account_blocked' using errcode = '42501';
  end if;
  select * into v_red from public.redemptions d where d.id = p_id and d.user_id = p_user_id for update;
  if not found or v_red.origem <> 'faixa' then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  if v_red.status = 'cancelado' then
    raise exception 'redemption_not_available';
  end if;
  if v_red.status <> 'disponivel' then
    raise exception 'redemption_already_confirmed';
  end if;

  v_enc := coalesce(p_endereco_enc, v_perfil.endereco_enc);
  v_hash := coalesce(p_endereco_hash, v_perfil.endereco_hash);
  if v_enc is null or v_hash is null then
    raise exception 'address_required' using errcode = '22023';
  end if;
  if p_salvar_no_perfil then
    update public.profiles p set endereco_enc = p_endereco_enc, endereco_hash = p_endereco_hash, endereco_em = v_agora
     where p.id = p_user_id;
  end if;

  v_prazo := v_agora + make_interval(days => v_dias);
  update public.redemptions d
     set status = 'solicitado', endereco_enc = v_enc, endereco_hash = v_hash, confirmado_em = v_agora,
         prazo_postagem_ate = v_prazo, updated_at = v_agora
   where d.id = p_id;
  insert into public.redemption_events (redemption_id, user_id, status, por) values (p_id, p_user_id, 'solicitado', p_user_id);

  select * into v_w from public.reward_products w where w.id = v_red.reward_product_id;
  perform private.notify(p_user_id, 'resgate_status', 'Resgate confirmado',
                         v_w.nome || ' · protocolo ' || v_red.protocolo || ' · postagem em até ' || v_dias || ' dias.');
  perform private.audit(p_user_id, 'resgate_confirmado', 'redemptions', p_id::text,
                        jsonb_build_object('faixa_pontos', v_red.pontos,
                                           'endereco', case when p_endereco_enc is null then 'perfil' else 'informado' end,
                                           'salvo_no_perfil', p_salvar_no_perfil));
  -- O e-mail de confirmação, na mesma transação: só protocolo, brinde e prazo.
  perform private.enfileirar_resgate_confirmado(p_user_id, jsonb_build_object(
    'protocolo', v_red.protocolo, 'nome', v_w.nome, 'modelo', v_w.modelo, 'faixa_pontos', v_red.pontos,
    'prazo_postagem_ate', v_prazo));

  return jsonb_build_object('ok', true, 'id', p_id, 'protocolo', v_red.protocolo, 'status', 'solicitado',
                            'confirmado_em', v_agora, 'prazo_postagem_ate', v_prazo,
                            'endereco_salvo', p_salvar_no_perfil);
end
$$;

-- `conta endereco definir`: só grava o endereço do perfil (para pré-preencher o resgate). Nenhuma concessão muda:
-- o endereço de cada brinde é o confirmado no resgate. Os dois contadores da resposta ficam (a tela os lê), sempre 0.
create or replace function public.set_profile_address(p_user_id uuid, p_session_id uuid, p_endereco_enc text, p_endereco_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_status text;
  v_em     timestamptz := now();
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
  select p.status into v_status from public.profiles p where p.id = p_user_id and p.anonimizado_em is null for update;
  if v_status is null then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  if v_status = 'bloqueado' then
    raise exception 'account_blocked' using errcode = '42501';
  end if;

  update public.profiles p
     set endereco_enc = p_endereco_enc, endereco_hash = p_endereco_hash, endereco_em = v_em
   where p.id = p_user_id;
  perform private.audit(p_user_id, 'endereco_definido', 'profiles', p_user_id::text, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'atualizado_em', v_em, 'brindes_liberados', 0, 'brindes_atualizados', 0);
end
$$;

-- =====================================================================================================================
-- 4. Job da fila (exceções declaradas da D34: sem sessão, só `service_role`)
-- =====================================================================================================================
-- Reserva até `p_limite` e-mails (1 a 100): conta a tentativa e empurra o item 10 min (se o job cair no meio, ele
-- volta sozinho). O e-mail do destinatário vem do Auth só aqui, na resposta, e nunca é gravado na fila. Antes, desiste
-- do que não tem mais como sair: sem e-mail confirmado, conta anonimizada ou tentativas esgotadas sem marcação.
create function public.email_saida_reservar(p_limite integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_limite  integer := least(greatest(coalesce(p_limite, 20), 1), 100);
  v_max     integer := private.email_saida_tentativas_max();
  v_reserva uuid := gen_random_uuid();
  v_itens   jsonb;
begin
  update private.email_saida e
     set desistido_em = now(), reserva = null,
         erro_codigo = case when e.tentativas >= v_max then coalesce(e.erro_codigo, 'sem_confirmacao')
                            else 'sem_destinatario' end
   where e.id in (select x.id
                    from private.email_saida x
                   where x.enviado_em is null and x.desistido_em is null and x.disponivel_em <= now()
                     and (x.tentativas >= v_max
                          or not exists (select 1 from auth.users u join public.profiles p on p.id = u.id
                                          where u.id = x.user_id and p.anonimizado_em is null
                                            and u.email is not null and u.email_confirmed_at is not null))
                   order by x.disponivel_em, x.id
                   limit v_limite
                     for update of x skip locked);

  with escolhidos as (
    select x.id, u.email
      from private.email_saida x
      join auth.users u on u.id = x.user_id
      join public.profiles p on p.id = x.user_id
     where x.enviado_em is null and x.desistido_em is null and x.disponivel_em <= now() and x.tentativas < v_max
       and p.anonimizado_em is null and u.email is not null and u.email_confirmed_at is not null
     order by x.disponivel_em, x.id
     limit v_limite
       for update of x skip locked
  ), reservados as (
    update private.email_saida e
       set tentativas = e.tentativas + 1, reserva = v_reserva, disponivel_em = now() + interval '10 minutes'
      from escolhidos s
     where e.id = s.id
    returning e.id, e.modelo, e.dados, s.email
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'modelo', r.modelo, 'dados', r.dados, 'email', r.email)
                            order by r.id), '[]'::jsonb)
    into v_itens
    from reservados r;

  return jsonb_build_object('reserva', case when jsonb_array_length(v_itens) > 0 then v_reserva end, 'itens', v_itens);
end
$$;

-- Marca o lote: `[{id, resultado, erro?}]` com resultado `enviado`, `falha` (passageira: espera 5, 10, 20, 40 min;
-- na 5ª tentativa desiste), `permanente` (desiste já) ou `devolvido` (não tentado: a tentativa não conta). Só o item
-- ainda reservado por esta reserva; o resto é ignorado (reserva vencida e refeita por outra execução, já marcado).
create function public.email_saida_marcar(p_reserva uuid, p_itens jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_max        integer := private.email_saida_tentativas_max();
  v_item       jsonb;
  v_id         bigint;
  v_resultado  text;
  v_erro       text;
  v_tentativas integer;
  v_enviados   integer := 0;
  v_falhas     integer := 0;
  v_desistidos integer := 0;
  v_devolvidos integer := 0;
  v_ignorados  integer := 0;
begin
  if p_reserva is null or jsonb_typeof(p_itens) is distinct from 'array' or jsonb_array_length(p_itens) > 100 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  for v_item in select i.item from jsonb_array_elements(p_itens) as i (item) loop
    v_id := case when coalesce(v_item ->> 'id', '') ~ '^[1-9][0-9]{0,17}$' then (v_item ->> 'id')::bigint end;
    v_resultado := v_item ->> 'resultado';
    v_erro := v_item ->> 'erro';
    if v_id is null or v_resultado is null or v_resultado not in ('enviado', 'falha', 'permanente', 'devolvido')
       or (v_resultado in ('falha', 'permanente') and coalesce(v_erro, '') !~ '^[a-z][a-z_]{0,39}$') then
      v_ignorados := v_ignorados + 1;
      continue;
    end if;
    select e.tentativas into v_tentativas
      from private.email_saida e
     where e.id = v_id and e.reserva = p_reserva and e.enviado_em is null and e.desistido_em is null
       for update;
    if not found then
      v_ignorados := v_ignorados + 1;
      continue;
    end if;
    if v_resultado = 'enviado' then
      update private.email_saida e set enviado_em = now(), reserva = null, erro_codigo = null where e.id = v_id;
      v_enviados := v_enviados + 1;
    elsif v_resultado = 'devolvido' then
      update private.email_saida e
         set reserva = null, disponivel_em = now(), tentativas = greatest(e.tentativas - 1, 0)
       where e.id = v_id;
      v_devolvidos := v_devolvidos + 1;
    elsif v_resultado = 'permanente' or v_tentativas >= v_max then
      update private.email_saida e set desistido_em = now(), reserva = null, erro_codigo = v_erro where e.id = v_id;
      v_desistidos := v_desistidos + 1;
    else
      update private.email_saida e
         set reserva = null, erro_codigo = v_erro,
             disponivel_em = now() + make_interval(mins => least(5 * (2 ^ greatest(v_tentativas - 1, 0))::integer, 120))
       where e.id = v_id;
      v_falhas := v_falhas + 1;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'enviados', v_enviados, 'falhas', v_falhas, 'desistidos', v_desistidos,
                            'devolvidos', v_devolvidos, 'ignorados', v_ignorados);
end
$$;

-- Só números (e os códigos de erro, de uma lista fechada pelo CHECK): para a CLI e o monitoramento.
create function public.email_saida_resumo()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'pendentes', count(*) filter (where e.enviado_em is null and e.desistido_em is null and e.reserva is null),
    'em_envio', count(*) filter (where e.reserva is not null),
    'enviados', count(*) filter (where e.enviado_em is not null),
    'desistidos', count(*) filter (where e.desistido_em is not null),
    'pendente_mais_antigo_min',
      coalesce(floor(extract(epoch from now() - min(e.criado_em) filter (where e.enviado_em is null
                                                                          and e.desistido_em is null)) / 60)::integer, 0),
    'por_erro', (select coalesce(jsonb_object_agg(x.erro_codigo, x.n), '{}'::jsonb)
                   from (select y.erro_codigo, count(*) as n from private.email_saida y
                          where y.erro_codigo is not null and y.enviado_em is null
                          group by y.erro_codigo) x))
    from private.email_saida e;
$$;

-- Retenção (pg_cron, diária): enviados saem em 7 dias, desistidos em 30.
create function private.email_saida_reter(p_limite integer)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_total integer;
begin
  delete from private.email_saida e
   where e.id in (select x.id
                    from private.email_saida x
                   where x.enviado_em < now() - interval '7 days' or x.desistido_em < now() - interval '30 days'
                   order by x.id
                   limit least(greatest(coalesce(p_limite, 1000), 1), 100000)
                     for update skip locked);
  get diagnostics v_total = row_count;
  return v_total;
end
$$;
select cron.schedule('baly_reter_emails', '45 6 * * *', 'select private.email_saida_reter(10000)');

-- =====================================================================================================================
-- 5. Logística: só o resgate confirmado; atraso a partir da confirmação
-- =====================================================================================================================
-- `logistica cancelar` (L5): também da concessão `disponivel` (antes da confirmação, por exemplo para a anonimização),
-- como era com `aguardando_endereco`. O resto, como na brindes_por_faixa.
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
  v_devolvidos integer := 0;
begin
  if not private.papel(p_user_id, p_session_id, 'logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_motivo is null or char_length(v_motivo) not between 10 and 200 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  -- Travas: resgate → produto de resgate → saldo (gatilho do livro-razão, só no resgate antigo).
  select * into v_red from public.redemptions d where d.id = p_id for update;
  if not found then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  if v_red.status not in ('disponivel', 'solicitado', 'aprovado', 'separado') then
    raise exception 'redemption_not_cancellable';
  end if;
  perform 1 from public.reward_products w where w.id = v_red.reward_product_id for update;

  update public.redemptions d set status = 'cancelado', cancelado_motivo = v_motivo, updated_at = now() where d.id = p_id;
  update public.reward_products w set reservado = w.reservado - 1 where w.id = v_red.reward_product_id;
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

-- Entra na fila da logística: o resgate antigo (`pedido`) e o brinde confirmado pelo participante.
create function private.na_logistica(p_origem text, p_confirmado_em timestamptz)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_origem = 'pedido' or p_confirmado_em is not null;
$$;

-- `logistica listar` (L1; logística e gestão), como na brindes_por_faixa, sem `disponivel` (filtro recusado: não é
-- estado da logística) e só com o que entra na fila dela.
create or replace function public.redemptions_for_logistics(p_user_id uuid, p_session_id uuid, p_status text,
                                                            p_protocolo text, p_cursor bigint, p_limite integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 20), 1), 200);
  v_asc    boolean := coalesce(p_status in ('solicitado', 'aprovado', 'separado', 'enviado'), false);
  v_id     bigint;
  v_itens  jsonb;
  v_total  integer;
begin
  if not private.papel(p_user_id, p_session_id, 'logistica', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if (p_status is not null and p_status not in ('solicitado', 'aprovado', 'separado', 'enviado', 'entregue', 'cancelado'))
     or (p_protocolo is not null and p_protocolo !~ '^BALY-2026-[0-9]{6,12}$') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  v_id := case when p_protocolo is null then null else substr(p_protocolo, 11)::bigint end;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'protocolo', x.protocolo, 'participante', x.nome, 'premio', jsonb_build_object('modelo', x.modelo),
           'em', x.created_at, 'status', x.status, 'rastreio', x.rastreio, 'origem', x.origem,
           'prazo_postagem_ate', x.prazo_postagem_ate, 'atrasado', private.postagem_atrasada(x.status, x.prazo_postagem_ate))
           order by case when v_asc then x.id end, x.id desc), '[]'::jsonb),
         count(*)
    into v_itens, v_total
    from (select d.id, d.protocolo, d.created_at, d.status, d.rastreio, d.origem, d.prazo_postagem_ate, p.nome, w.modelo
            from public.redemptions d
            join public.profiles p on p.id = d.user_id
            join public.reward_products w on w.id = d.reward_product_id
           where private.na_logistica(d.origem, d.confirmado_em)
             and (p_status is null or d.status = p_status)
             and (v_id is null or d.id = v_id)
             and (p_cursor is null or (v_asc and d.id > p_cursor) or (not v_asc and d.id < p_cursor))
           order by case when v_asc then d.id end, d.id desc
           limit v_limite) x;
  return jsonb_build_object(
    'itens', v_itens,
    'proximo', case when v_total = v_limite then (v_itens -> (v_total - 1) ->> 'id')::bigint end);
end
$$;

-- `logistica ver` (L2; só logística), como na brindes_por_faixa; a concessão ainda não confirmada não existe para a
-- logística (sem endereço nem prazo: nada a ver nem a auditar).
create or replace function public.redemption_detail_logistics(p_user_id uuid, p_session_id uuid, p_id bigint,
                                                              p_antes_de bigint, p_limite integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 20), 1), 200);
  v_red    public.redemptions;
  v_cupons jsonb;
  v_total  integer;
  v_ultimo bigint;
begin
  if not private.papel(p_user_id, p_session_id, 'logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_red from public.redemptions d where d.id = p_id and private.na_logistica(d.origem, d.confirmado_em);
  if not found then
    raise exception 'redemption_not_found' using errcode = 'P0002';
  end if;
  if not private.contar('endereco:' || p_user_id::text, (private.setting('logistica_enderecos_hora') #>> '{}')::integer,
                        interval '1 hour') then
    return jsonb_build_object('ok', false, 'motivo', 'address_cap', 'aguarde_s', private.aguarde_janela(interval '1 hour'));
  end if;
  perform private.audit(p_user_id, 'endereco_visto', 'redemptions', p_id::text, '{}'::jsonb);

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'protocolo', 'C-' || x.id,
           'emissao', substr(x.emitido_aamm, 3, 2) || '/20' || substr(x.emitido_aamm, 1, 2),
           'loja', jsonb_build_object('cnpj', x.cnpj, 'uf', x.uf, 'nome', private.nome_loja(x.cnpj) -> 'loja'),
           'pontos', x.pontos_aprovados, 'aprovado_em', x.reviewed_at)
           order by x.id desc), '[]'::jsonb),
         count(*), min(x.id)
    into v_cupons, v_total, v_ultimo
    from (select r.id, r.emitido_aamm, r.cnpj, r.uf, r.pontos_aprovados, r.reviewed_at
            from public.receipts r
           where r.user_id = v_red.user_id and r.status = 'aprovado'
             and (p_antes_de is null or r.id < p_antes_de)
           order by r.id desc
           limit v_limite) x;

  return (
    select jsonb_build_object(
      'ok', true,
      'id', v_red.id, 'protocolo', v_red.protocolo, 'status', v_red.status, 'pontos', v_red.pontos,
      'entrega', v_red.entrega, 'rastreio', v_red.rastreio, 'origem', v_red.origem,
      'prazo_postagem_ate', v_red.prazo_postagem_ate,
      'atrasado', private.postagem_atrasada(v_red.status, v_red.prazo_postagem_ate),
      'premio', (select jsonb_build_object('nome', w.nome, 'modelo', w.modelo)
                   from public.reward_products w where w.id = v_red.reward_product_id),
      'participante', jsonb_build_object('id', p.id, 'nome', p.nome),
      'endereco_enc', v_red.endereco_enc,
      'enderecos_outras_contas', (select count(distinct o.user_id) from public.redemptions o
                                   where o.endereco_hash = v_red.endereco_hash and o.user_id <> v_red.user_id),
      'eventos', (select coalesce(jsonb_agg(jsonb_build_object('status', e.status, 'em', e.at, 'por', r.nome) order by e.id),
                                  '[]'::jsonb)
                    from public.redemption_events e left join public.admin_roles r on r.user_id = e.por
                   where e.redemption_id = v_red.id),
      'cupons_aprovados', jsonb_build_object('itens', v_cupons,
                                             'proximo_antes_de', case when v_total = v_limite then v_ultimo end))
      from public.profiles p where p.id = v_red.user_id);
end
$$;

-- =====================================================================================================================
-- 6. Leituras do participante: o id da concessão e a confirmação, para a tela de resgate
-- =====================================================================================================================
create or replace function private.faixas_do_participante(p_user uuid, p_acumulado integer)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', w.id, 'nome', w.nome, 'modelo', w.modelo, 'faixa_pontos', w.faixa_pontos,
           'descricao', w.descricao, 'imagem_path', w.imagem_path,
           'atingida', w.faixa_pontos <= p_acumulado,
           'brinde', (select jsonb_build_object('id', d.id, 'protocolo', d.protocolo, 'status', d.status,
                                                'confirmado_em', d.confirmado_em,
                                                'prazo_postagem_ate', d.prazo_postagem_ate)
                        from public.redemptions d
                       where d.user_id = p_user and d.reward_product_id = w.id and d.origem = 'faixa'
                       order by d.id desc
                       limit 1))
           order by w.faixa_pontos, w.ordem, w.id), '[]'::jsonb)
    from (select r.id, r.nome, r.modelo, r.faixa_pontos, r.ordem, r.descricao, r.imagem_path
            from public.reward_products r
           where r.ativo
              or exists (select 1 from public.redemptions d
                          where d.user_id = p_user and d.reward_product_id = r.id and d.origem = 'faixa')
           order by r.faixa_pontos, r.ordem, r.id
           limit 50) w;
$$;

create or replace function public.historico_resgates(p_user_id uuid, p_session_id uuid, p_antes_em timestamptz,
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
           'origem', x.origem,
           'premio', jsonb_build_object('nome', w.nome, 'modelo', w.modelo, 'imagem_path', w.imagem_path),
           'faixa_pontos', x.pontos,
           'em', x.created_at,
           'status', x.status,
           'eventos', (select coalesce(jsonb_agg(jsonb_build_object('status', ev.status, 'em', ev.at) order by ev.id),
                                       '[]'::jsonb)
                         from public.redemption_events ev where ev.redemption_id = x.id),
           'rastreio', x.rastreio,
           'cancelado', x.status = 'cancelado',
           'confirmado_em', x.confirmado_em,
           'prazo_postagem_ate', x.prazo_postagem_ate)
           order by x.created_at desc, x.id desc), '[]'::jsonb),
         count(*)
    into v_itens, v_total
    from (select d.id, d.protocolo, d.origem, d.reward_product_id, d.pontos, d.created_at, d.status, d.rastreio,
                 d.confirmado_em, d.prazo_postagem_ate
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

-- =====================================================================================================================
-- 7. LGPD: a concessão `disponivel` conta como em andamento (a equipe a cancela antes, com motivo)
-- =====================================================================================================================
create or replace function public.lgpd_anonymize(p_actor uuid, p_session_id uuid, p_protocolo text)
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
    perform private.audit(p_actor, 'lgpd_anonimizado_repetido', 'lgpd_requests', v_id::text, '{}'::jsonb);
    return jsonb_build_object('ok', true, 'protocolo', v_pedido.protocolo, 'user_id', v_titular, 'repetido', true);
  end if;

  if v_situacao = 'sinalizado' then
    raise exception 'account_flagged' using errcode = '42501';
  end if;
  if v_situacao <> 'ativo' then
    raise exception 'account_blocked' using errcode = '42501';
  end if;
  if exists (select 1 from public.redemptions d
              where d.user_id = v_titular
                and d.status in ('disponivel', 'solicitado', 'aprovado', 'separado', 'enviado')) then
    raise exception 'redemption_pending';
  end if;
  if exists (select 1 from public.redemptions d where d.user_id = v_titular and d.status = 'entregue') then
    raise exception 'redemption_delivered';
  end if;
  if exists (select 1 from public.receipts r where r.user_id = v_titular and r.status = 'em_analise') then
    raise exception 'receipt_pending';
  end if;

  update public.profiles p
     set nome = null, cpf_enc = null, nascimento = null, telefone_enc = null, uf = null,
         cpf_verificado_em = null, cpf_verificacao = null,
         endereco_enc = null, endereco_hash = null, endereco_em = null,
         status = 'bloqueado', anonimizado_em = now()
   where p.id = v_titular;
  delete from auth.sessions s where s.user_id = v_titular;
  update public.lgpd_requests r set status = 'executado', executado_por = p_actor, executado_em = now() where r.id = v_id;
  perform private.audit(p_actor, 'lgpd_anonimizado', 'lgpd_requests', v_id::text, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'protocolo', v_pedido.protocolo, 'user_id', v_titular, 'repetido', false);
end
$$;

-- =====================================================================================================================
-- 8. Auditoria: as chaves mostradas da ação nova (o resto, como na brindes_por_faixa)
-- =====================================================================================================================
create or replace function private.audit_chaves(p_acao text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_acao
    when 'cupom_recebido'             then array['pontos', 'score', 'pagina_obrigatoria', 'reenvio_de']
    when 'cupom_aprovado'             then array['pontos', 'creditados', 'brindes', 'risco', 'pagina', 'corrigido']
    when 'cupom_reprovado'            then array['motivo', 'risco', 'pagina', 'sinaliza_conta']
    when 'cupom_liberado'             then array['pagina', 'adiado']
    when 'conflito_interesse_barrado' then array['etapa', 'ligacao']
    when 'teto_decisoes_atingido'     then array['decisoes', 'teto']
    when 'configuracao_alterada'      then array['antes', 'depois']
    when 'convite_criado'             then array['papel', 'reconvite']
    when 'papel_alterado'             then array['antes', 'depois']
    when 'totp_falhas'                then array['falhas']
    when 'pontos_do_produto_alterados' then array['antes', 'depois']
    when 'pontos_produto_alterados'   then array['antes', 'depois']
    when 'produto_ativado'            then array['ativo']
    when 'produto_desativado'         then array['ativo']
    when 'estoque_reposto'            then array['quantidade', 'total']
    when 'estoque_ajustado'           then array['antes', 'depois', 'motivo']
    when 'estoque_baixo'              then array['disponivel', 'total']
    when 'estoque_insuficiente'       then array['disponivel', 'total']
    when 'premio_criado'              then array['faixa_pontos', 'estoque_total']
    when 'premio_editado'             then array['antes', 'depois']
    when 'premio_ativado'             then array['ativo']
    when 'premio_desativado'          then array['ativo']
    when 'premio_apagado'             then array['nome', 'modelo']
    when 'faixa_retroativa'           then array['concedidos', 'restantes']
    when 'brinde_concedido'           then array['faixa_pontos', 'status']
    when 'resgate_confirmado'         then array['faixa_pontos', 'endereco', 'salvo_no_perfil']
    when 'endereco_definido'          then array['brindes_liberados', 'brindes_atualizados']
    when 'resgate_criado'             then array['produto', 'pontos']
    when 'resgate_conferido'          then array['de', 'para']
    when 'resgate_avancado'           then array['de', 'para']
    when 'resgate_cancelado'          then array['de', 'pontos']
    when 'conta_sinalizada'           then array['origem', 'cupons_marcados']
    when 'impedido_adicionado'        then array['ja_cadastrado']
    when 'lgpd_pedido_criado'         then array['tipo']
    when 'termos_aceitos'             then array['regulamento', 'privacidade']
    else array[]::text[]
  end;
$$;

-- =====================================================================================================================
-- 9. Quem executa
-- =====================================================================================================================
-- lgpd_anonymize e email_saida_reservar leem ou apagam linhas de auth.*: dono postgres (o das migrações).
revoke execute on function
  private.conceder_brinde(uuid, bigint, text, integer, uuid),
  private.email_saida_tentativas_max(),
  private.email_saida_dados_validos(text, jsonb),
  private.enfileirar_resgate_confirmado(uuid, jsonb),
  private.email_saida_reter(integer),
  private.na_logistica(text, timestamptz)
  from public, anon, authenticated, service_role;

revoke execute on function
  public.confirm_redemption(uuid, uuid, bigint, text, text, boolean),
  public.email_saida_reservar(integer),
  public.email_saida_marcar(uuid, jsonb),
  public.email_saida_resumo()
  from public, anon, authenticated;

grant execute on function
  public.confirm_redemption(uuid, uuid, bigint, text, text, boolean),
  public.email_saida_reservar(integer),
  public.email_saida_marcar(uuid, jsonb),
  public.email_saida_resumo()
  to service_role;
