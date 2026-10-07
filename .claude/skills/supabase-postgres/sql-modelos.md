# Modelos SQL do Vai de Baly

Modelos de referência. Ajuste nomes e colunas ao schema real (plano §6 e briefing §5) antes de usar.

## Schema privado e papéis

```sql
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;   -- para políticas e funções usarem; não é exposto pela API

create or replace function private.has_role(p_papel text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
           select 1 from public.admin_roles
           where user_id = (select auth.uid()) and papel = p_papel
         )
     and coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2';   -- MFA obrigatório no painel
$$;
revoke execute on function private.has_role(text) from public, anon;
grant execute on function private.has_role(text) to authenticated;
```

## Tabela com RLS (participante lê só o que é dele)

```sql
create table public.receipts (
  id             bigint generated always as identity primary key,
  user_id        uuid not null references auth.users (id),
  access_key     char(44) not null check (access_key ~ '^[0-9]{6}[A-Z0-9]{12}[0-9]{26}$'),  -- CNPJ alfanumérico (NT 2026.004)
  cnpj           text not null,                                                            -- 14 caracteres, pode ter letras
  status         text not null default 'em_analise'
                   check (status in ('em_analise', 'aprovado', 'reprovado', 'estornado')),
  bloqueia_chave boolean not null default true,
  risk_score     smallint not null default 0 check (risk_score between 0 and 100),
  claimed_by     uuid,
  claimed_until  timestamptz,
  created_at     timestamptz not null default now()
  -- demais colunas: plano §6
);

alter table public.receipts enable row level security;

-- Uma só política por papel e ação: "dono OU equipe" juntos (duas políticas seriam avaliadas em toda consulta).
-- `has_role('auditor')` já vale para auditor sênior e gestão.
create policy receipts_select on public.receipts
  for select to authenticated
  using ((select auth.uid()) = user_id or (select private.has_role('auditor')));

-- O projeto não expõe tabelas automaticamente (Supabase, desde 30/05/2026): conceda só o que o app usa.
grant select on public.receipts to authenticated;                            -- leitura filtrada pela RLS
-- sem grant de insert/update/delete: escrita só por função security definer
-- sem grant para anon; service_role só se o servidor ler esta tabela com a chave secreta

create index receipts_user_created_idx on public.receipts (user_id, created_at desc);
create index receipts_queue_idx on public.receipts (risk_score desc, created_at) where status = 'em_analise';
create unique index receipts_access_key_uniq on public.receipts (access_key) where bloqueia_chave;
```

## Livro-razão só de inserção

```sql
create or replace function private.forbid_change()
returns trigger language plpgsql as $$
begin
  raise exception 'tabela % é só de inserção', tg_table_name using errcode = '42501';
end $$;

create trigger points_ledger_no_update_delete
  before update or delete on public.points_ledger
  for each row execute function private.forbid_change();
create trigger points_ledger_no_truncate
  before truncate on public.points_ledger
  for each statement execute function private.forbid_change();

revoke update, delete, truncate on public.points_ledger from public, anon, authenticated, service_role;
```

## Função RPC: esqueleto

```sql
create or replace function public.nome_da_acao(p_param bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  -- painel: if not private.has_role('auditor') then raise exception 'forbidden' using errcode = '42501'; end if;

  -- 1. travar o que será lido e alterado (ordem fixa entre funções)
  -- 2. checar a regra com os dados travados
  -- 3. gravar
  -- 4. registrar em public.audit_log
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function public.nome_da_acao(bigint) from public, anon;
grant execute on function public.nome_da_acao(bigint) to authenticated;
```

## Resgate (saldo + estoque + idempotência)

```sql
create or replace function public.redeem(p_reward_id bigint, p_idem uuid, p_entrega text, p_endereco_enc text)
returns public.redemptions
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_reward public.reward_products;
  v_saldo  integer;
  v_red    public.redemptions;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;

  select * into v_red from public.redemptions where idempotency_key = p_idem and user_id = v_uid;
  if found then return v_red; end if;                                   -- repetição do mesmo pedido

  if exists (select 1 from public.profiles where id = v_uid and status = 'bloqueado') then
    raise exception 'account_blocked';
  end if;

  -- ordem fixa de travas: produto → saldo
  select * into v_reward from public.reward_products where id = p_reward_id and ativo for update;
  if not found then raise exception 'reward_not_found'; end if;
  if v_reward.estoque_total - v_reward.reservado < 1 then raise exception 'out_of_stock'; end if;

  select saldo into v_saldo from public.balances where user_id = v_uid for update;
  if coalesce(v_saldo, 0) < v_reward.faixa_pontos then raise exception 'insufficient_points'; end if;

  insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, endereco_enc, idempotency_key)
  values (v_uid, p_reward_id, v_reward.faixa_pontos, 'solicitado', p_entrega, p_endereco_enc, p_idem)
  returning * into v_red;   -- unique(idempotency_key) barra a corrida de dois pedidos iguais

  insert into public.points_ledger (user_id, tipo, valor, redemption_id, created_by)
  values (v_uid, 'debito_resgate', -v_reward.faixa_pontos, v_red.id, v_uid);

  update public.reward_products set reservado = reservado + 1 where id = p_reward_id;

  insert into public.audit_log (actor, acao, entidade, entidade_id, dados)
  values (v_uid, 'resgate_criado', 'redemptions', v_red.id::text, jsonb_build_object('reward', p_reward_id));

  return v_red;
end $$;
```

## Limite de 5 cupons por dia (sem corrida)

```sql
-- dentro de submit_receipt, antes de inserir
perform pg_advisory_xact_lock(hashtext('cupom:' || v_uid::text));

if (select count(*) from public.receipts
     where user_id = v_uid
       and created_at >= (date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')
   ) >= (select (valor)::int from public.settings where chave = 'max_cupons_dia') then
  raise exception 'daily_limit';
end if;
```

## Fila de moderação (dois auditores nunca pegam o mesmo cupom)

```sql
create or replace function public.claim_next_receipt()
returns public.receipts
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_r   public.receipts;
begin
  if not private.has_role('auditor') then raise exception 'forbidden' using errcode = '42501'; end if;

  select * into v_r
    from public.receipts
   where status = 'em_analise'
     and (claimed_until is null or claimed_until < now() or claimed_by = v_uid)
   order by risk_score desc, created_at
   limit 1
   for update skip locked;
  if not found then return null; end if;

  update public.receipts
     set claimed_by = v_uid, claimed_until = now() + interval '5 minutes'
   where id = v_r.id
  returning * into v_r;
  return v_r;
end $$;

-- review_receipt: select … for update; exigir status = 'em_analise' e claimed_by = auth.uid();
-- bloquear autoaprovação: recusar se o cupom for do próprio auditor ou de conta ligada (CPF, aparelho, IP);
-- correção só para menos: qtd_aprovada <= qtd em todos os itens, justificativa obrigatória;
-- dupla aprovação (plano §5.9): acima do limite, a 1ª aprovação só registra; o crédito entra na 2ª, de outro auditor;
-- aprovar = mudar status + inserir crédito no ledger com os pontos aprovados (congelados ou corrigidos) + audit_log.
```

## Rate limit no Postgres

```sql
create unlogged table private.rate_limits (
  chave    text        not null,
  janela   timestamptz not null,
  contador integer     not null default 0,
  primary key (chave, janela)
);

create or replace function private.rate_hit(p_chave text, p_limite int, p_janela interval)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_janela timestamptz := date_bin(p_janela, now(), timestamptz '2000-01-01');
  v_cont   integer;
begin
  insert into private.rate_limits (chave, janela, contador) values (p_chave, v_janela, 1)
  on conflict (chave, janela) do update set contador = private.rate_limits.contador + 1
  returning contador into v_cont;
  return v_cont <= p_limite;
end $$;
-- limpeza por pg_cron: delete from private.rate_limits where janela < now() - interval '1 day';
-- regra de negócio exata (5 cupons/dia) NÃO usa esta tabela: conta em public.receipts.
```

## View que respeita RLS

```sql
create view public.v_meus_pontos with (security_invoker = true) as
select user_id,
       sum(valor) filter (where valor > 0)  as acumulado,
       -sum(valor) filter (where valor < 0) as usado,
       sum(valor)                           as disponivel
  from public.points_ledger
 group by user_id;
```

## Foto parecida (dHash, distância de Hamming): sinal FRACO

Cupons da mesma loja têm layout quase idêntico e geram falso positivo (BRIEFING V9). O sinal forte é o **QR lido da
foto** (`receipt_photos.qr_confere`). Use o dHash só como apoio, com limiar calibrado em fotos reais.

```sql
select r.id, 64 - bit_count((p.dhash # $1)::bit(64)) as bits_iguais
  from public.receipt_photos p
  join public.receipts r on r.id = p.receipt_id
 where bit_count((p.dhash # $1)::bit(64)) <= 4      -- calibrar na 1ª semana
   and r.user_id is distinct from $2
 limit 5;
```

## Estatísticas incrementais (não recalcular tudo, V17)

```sql
-- chamada dentro da transação de submit_receipt / review_receipt
create or replace function private.bump_stats(p_sku text, p_user uuid, p_qtd int, p_delta int)
returns void language sql security definer set search_path = '' as $$
  insert into public.stats_sku (sku, n, soma_qtd) values (p_sku, p_delta, p_delta * p_qtd)
  on conflict (sku) do update
     set n = public.stats_sku.n + excluded.n,
         soma_qtd = public.stats_sku.soma_qtd + excluded.soma_qtd;
  insert into public.stats_participante_sku (user_id, sku, n, soma_qtd) values (p_user, p_sku, p_delta, p_delta * p_qtd)
  on conflict (user_id, sku) do update
     set n = public.stats_participante_sku.n + excluded.n,
         soma_qtd = public.stats_participante_sku.soma_qtd + excluded.soma_qtd;
$$;
-- média = soma_qtd / nullif(n, 0); percentis (p95/p99) recalculados só de madrugada por pg_cron ('0 6 * * *' = 03:00 BRT)
```

## Exportação paginada por cursor (sem o limite de 1.000 linhas, V18)

```sql
create or replace function public.export_receipts(p_after_id bigint, p_limit int default 5000)
returns setof public.v_export_receipts            -- view sem CPF completo
language sql stable security definer set search_path = '' as $$
  select * from public.v_export_receipts
   where (select private.has_role('gestao')) and id > coalesce(p_after_id, 0)
   order by id
   limit least(p_limit, 5000);
$$;
-- o Route Handler chama em laço (cursor = último id) e escreve o CSV em streaming na resposta
```

## Registro de acesso (Marco Civil, art. 15, V27)

```sql
create table private.access_logs (
  id           bigint generated always as identity primary key,
  user_id      uuid,
  ip_enc       text not null,                 -- AES-GCM feito no servidor; nunca IP em claro
  ocorrido_em  timestamptz not null default now(),
  fuso         text not null default 'UTC',
  rota         text,
  user_agent_hash text
);
create index access_logs_ocorrido_idx on private.access_logs (ocorrido_em);
-- retenção: pg_cron diário apaga em lotes o que tiver mais de 6 meses
-- delete from private.access_logs where id in (select id from private.access_logs
--   where ocorrido_em < now() - interval '6 months' limit 10000);
```

## Teste pgTAP

```sql
begin;
select plan(3);

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'a@teste.local'),
  ('22222222-2222-2222-2222-222222222222', 'b@teste.local');
-- inserir cupons de A e de B aqui (como postgres, antes de trocar de papel)

-- agir como o participante A
select set_config('request.jwt.claims',
  '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;

select is_empty(
  $$ select 1 from public.receipts where user_id = '22222222-2222-2222-2222-222222222222' $$,
  'A não vê cupons de B');

select throws_ok(
  $$ insert into public.points_ledger (user_id, tipo, valor) values ('11111111-1111-1111-1111-111111111111', 'credito', 999) $$,
  '42501', null, 'participante não credita pontos direto');

select throws_ok(
  $$ select public.claim_next_receipt() $$,
  '42501', null, 'participante não acessa a fila de moderação');

reset role;
select * from finish();
rollback;
```
