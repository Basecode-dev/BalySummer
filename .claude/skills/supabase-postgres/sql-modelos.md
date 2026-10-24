# Modelos SQL do Vai de Baly

Modelos de referência. **Ajuste nomes, colunas e assinaturas ao schema real** (as migrações em `supabase/migrations/`
e as specs aprovadas em `specs/`) antes de usar. As funções da D34 (`private.sessao_valida`, `private.papel`,
`private.audit`, `tests.sessao`) nascem na migração `d34_infra` (frente B, Dia 1), com as assinaturas da S-02: quando
ela existir, **a migração vale**, não este arquivo. As colunas de `auth.sessions`, `auth.mfa_amr_claims` e
`auth.mfa_factors` são conferidas no teste rápido do Dia 0 (`specs/dia-0/`).

## D34: sessão e papel conferidos no banco

```sql
-- A sessão existe e é do usuário. Na equipe, também foi criada há menos de 8 h
-- (o time-box do Supabase só existe no Pro, então quem limita é o nosso banco).
create or replace function private.sessao_valida(p_uid uuid, p_sid uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.sessions s
     where s.id = p_sid
       and s.user_id = p_uid
       and (s.not_after is null or s.not_after > now())
       and (s.created_at > now() - interval '8 hours'                                -- equipe: no máximo 8 h
            or not exists (select 1 from public.admin_roles r where r.user_id = p_uid))
  );
$$;

-- Uma função só para a RLS e para as escritas (S-02). Sem hierarquia: compara com a lista exata de papéis da ação.
-- Sem auditor sênior; a gestão NÃO herda o papel de auditor.
create or replace function private.papel(p_uid uuid, p_sid uuid, variadic p_papeis text[])
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.admin_roles r                                            -- do mais barato
                  where r.user_id = p_uid and r.papel = any (p_papeis)
                    and r.ativado_em is not null and r.revogado_em is null)
     and private.sessao_valida(p_uid, p_sid)
     and exists (select 1 from auth.sessions s where s.id = p_sid and s.aal = 'aal2')
     and exists (select 1 from auth.mfa_amr_claims c
                  where c.session_id = p_sid
                    and c.authentication_method = 'totp'
                    and c.created_at > now() - interval '8 hours')                               -- TOTP recente
     and exists (select 1 from auth.mfa_factors f
                  where f.user_id = p_uid and f.factor_type = 'totp' and f.status = 'verified'); -- ao mais caro
$$;
revoke execute on function private.sessao_valida(uuid, uuid) from public, anon;
revoke execute on function private.papel(uuid, uuid, text[]) from public, anon;
grant execute on function private.papel(uuid, uuid, text[]) to authenticated, service_role;  -- RLS e escritas
-- has_role sai com DROP, depois de trocar as políticas que o usam

-- Trilha com o ator explícito (com service_role, auth.uid() é nulo).
create or replace function private.audit(p_actor uuid, p_acao text, p_entidade text, p_entidade_id text,
                                         p_dados jsonb default '{}'::jsonb)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if p_actor is null then
    raise exception 'audit_sem_ator' using errcode = '22004';
  end if;
  insert into public.audit_log (actor, acao, entidade, entidade_id, dados)
  values (p_actor, p_acao, p_entidade, p_entidade_id, coalesce(p_dados, '{}'::jsonb));   -- sem dado pessoal em dados
end $$;
-- a assinatura antiga, private.audit(text, text, text, jsonb), sai com DROP FUNCTION na mesma migração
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
  -- demais colunas: as da migração real
);

alter table public.receipts enable row level security;

-- Tabela grande: só "dono". A equipe lê por função (v2.0 BD-17: nada de política "dono OU papel" em tabela grande).
create policy receipts_select_own on public.receipts
  for select to authenticated
  using ((select auth.uid()) = user_id);

-- O projeto não expõe tabelas automaticamente: conceda só as colunas que o participante lê.
grant select (id, access_key, status, created_at) on public.receipts to authenticated;   -- risco e sinais fora do GRANT
-- sem grant de insert/update/delete: escrita só por função de service_role (D34)

create index receipts_user_created_idx on public.receipts (user_id, created_at desc);
create unique index receipts_access_key_uniq on public.receipts (access_key) where bloqueia_chave;

-- Tabela pequena da equipe (ex.: configurações), lida pela RLS com o JWT de quem consulta:
-- using ((select private.papel((select auth.uid()), ((select auth.jwt()) ->> 'session_id')::uuid, 'gestao')))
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
-- o 000_invariantes confere que os gatilhos estão ligados (pg_trigger.tgenabled = 'O')
```

## Função de escrita (D34): esqueleto

```sql
create or replace function public.nome_da_acao(p_user_id uuid, p_session_id uuid, p_param bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'                     -- onde houver fila de trava
as $$
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  -- equipe: if not private.papel(p_user_id, p_session_id, 'auditor') then
  --           raise exception 'forbidden' using errcode = '42501'; end if;
  -- NUNCA auth.uid() nem auth.jwt() aqui: com service_role eles são nulos.

  -- 1. travar o que será lido e alterado (ordem fixa: perfil → cupom/resgate → produto → saldo → estatísticas)
  -- 2. checar a regra com os dados travados (conta bloqueada ou sinalizada → recusa)
  -- 3. gravar
  -- 4. perform private.audit(p_user_id, 'acao', 'entidade', '…', '{}');
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function public.nome_da_acao(uuid, uuid, bigint) from public, anon, authenticated;
grant execute on function public.nome_da_acao(uuid, uuid, bigint) to service_role;
-- versão antiga (sem p_user_id/p_session_id): DROP FUNCTION, não só revoke (o overload ficaria chamável)
```

## Resgate (saldo + estoque + idempotência)

```sql
create or replace function public.redeem(p_user_id uuid, p_session_id uuid, p_reward_id bigint, p_idem uuid,
                                         p_endereco_enc text, p_endereco_hash text)  -- cifra e HMAC feitos pelo serviço
returns public.redemptions
language plpgsql security definer set search_path = '' set lock_timeout = '2s'
as $$
declare
  v_reward public.reward_products;
  v_saldo  integer;
  v_red    public.redemptions;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_red from public.redemptions where idempotency_key = p_idem and user_id = p_user_id;
  if found then return v_red; end if;                                   -- repetição do mesmo pedido

  if exists (select 1 from public.profiles where id = p_user_id and status in ('bloqueado', 'sinalizado')) then
    raise exception 'account_blocked';
  end if;

  -- pré-checagem SEM trava: a rajada de quem não tem saldo não entra na fila do produto (AC-12)
  if coalesce((select saldo from public.balances where user_id = p_user_id), 0)
     < (select faixa_pontos from public.reward_products where id = p_reward_id) then
    raise exception 'insufficient_points';
  end if;

  -- ordem fixa de travas: produto → saldo (lock_timeout estourado → o serviço devolve "tente_novamente")
  select * into v_reward from public.reward_products where id = p_reward_id and ativo for update;
  if not found then raise exception 'reward_not_found'; end if;
  if v_reward.estoque_total - v_reward.reservado < 1 then raise exception 'out_of_stock'; end if;

  select saldo into v_saldo from public.balances where user_id = p_user_id for update;
  if coalesce(v_saldo, 0) < v_reward.faixa_pontos then raise exception 'insufficient_points'; end if;

  insert into public.redemptions (user_id, reward_product_id, pontos, status, endereco_enc, endereco_hash, idempotency_key)
  values (p_user_id, p_reward_id, v_reward.faixa_pontos, 'solicitado', p_endereco_enc, p_endereco_hash, p_idem)
  returning * into v_red;   -- unique(idempotency_key) barra a corrida de dois pedidos iguais

  insert into public.points_ledger (user_id, tipo, valor, redemption_id, created_by)
  values (p_user_id, 'debito_resgate', -v_reward.faixa_pontos, v_red.id, p_user_id);

  update public.reward_products set reservado = reservado + 1 where id = p_reward_id;

  perform private.audit(p_user_id, 'resgate_criado', 'redemptions', v_red.id::text,
                        jsonb_build_object('reward', p_reward_id));
  return v_red;
end $$;
-- o resgate nasce em 'solicitado'; a conferência é a passagem 'solicitado' → 'aprovado', feita pela logística, que vê
-- os cupons aprovados do participante (DECISOES-DIA-0 S8). Problema: a logística cancela com motivo (devolve os
-- pontos) e a gestão recebe alerta. Conta sinalizada não resgata.
```

## Limite de 5 cupons por dia (sem corrida)

```sql
-- dentro de submit_receipt, depois de conferir a sessão e antes de inserir
perform pg_advisory_xact_lock(hashtext('cupom:' || p_user_id::text));

if (select count(*) from public.receipts
     where user_id = p_user_id
       and created_at >= (date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')
   ) >= (private.setting('max_cupons_dia'))::int then
  raise exception 'daily_limit';
end if;
```

## Fila de moderação (fila única: sorteio entre os 10 primeiros; dois auditores nunca pegam o mesmo cupom)

Regras completas na S-06 (`specs/S-06-moderacao.md`), com a versão simplificada (DECISOES-DIA-0 S4): uma fila só,
por risco e depois idade; elegibilidade, reserva vigente, conta ligada.

```sql
create or replace function public.claim_next_receipt(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '2s'
as $$
declare
  v_k  integer := (private.setting('mod_k_sorteio'))::int;            -- tamanho do sorteio (S4: 10)
  v_id bigint;
  c    record;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor') then       -- a gestão não audita
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- os 10 primeiros elegíveis (maior risco, depois o mais antigo), lidos SEM trava e embaralhados (contra sincronizar
  -- o envio com o turno); reserva o 1º que travar. O sorteio decide só a ordem do trabalho, nunca prêmio.
  -- Filtro opcional por sinal (S7): o sorteio continua dentro do filtro.
  for c in
    select k.id from (
      select r.id
        from public.receipts r
       where r.status = 'em_analise'
         and r.user_id <> p_user_id
         and (r.claimed_until is null or r.claimed_until < now())
         -- e pular conta impedida ou ligada ao auditor (private.conta_ligada, S-02)
       order by r.risk_score desc, r.created_at
       limit v_k
    ) k
    order by gen_random_uuid()
  loop
    select r.id into v_id from public.receipts r
     where r.id = c.id and r.status = 'em_analise'
       and (r.claimed_until is null or r.claimed_until < now())
       for update skip locked;
    exit when found;
  end loop;
  if v_id is null then return null; end if;

  update public.receipts
     set claimed_by = p_user_id, claimed_at = now(), claimed_until = now() + interval '5 minutes'
   where id = v_id;
  perform private.audit(p_user_id, 'cupom_reservado', 'receipts', v_id::text);
  return private.receipt_for_review(v_id);   -- saída mascarada: sem *_enc, caminho de foto nem qr_url
end $$;

-- abrir por protocolo (claim_receipt): qualquer auditor, com motivo em texto livre (10 a 200 caracteres) em receipt_opens.
-- review_receipt: select … for update; exigir status = 'em_analise' e claimed_by = p_user_id;
--   foto vista antes de decidir (photo_views; senão foto_nao_vista) e teto de decisões por hora conferidos no banco;
--   recusar o próprio cupom, conta impedida ou ligada; conta bloqueada ou sinalizada: só reprovar ou adiar;
--   correção só para menos (qtd_aprovada <= qtd), justificativa obrigatória;
--   página obrigatória (risco alto, 40 pontos ou mais, ou amostra fixa de 5% sorteada no envio): aprovar exige
--   'confere' (senão pagina_pendente); 'diverge' leva a reprovar; 'nao_consegui' adia o cupom por 60 min;
--   aprovar = mudar status + crédito no ledger com os pontos congelados (ou corrigidos) + private.audit(p_user_id, …).
-- dupla aprovação (2º auditor escolhido às cegas pelo sistema): depois da abertura e antes da mídia, não na semana.
```

## Rate limit no Postgres

```sql
create unlogged table private.rate_limits (
  chave    text        not null,                 -- já vem como HMAC do serviço (nunca e-mail ou IP em claro)
  janela   timestamptz not null,
  contador integer     not null default 0,
  primary key (chave, janela)
);

create or replace function private.rate_hit_srv(p_chave text, p_limite int, p_janela interval)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  -- origem no fuso de São Paulo (-03, sem horário de verão desde 2019): a janela diária vira à meia-noite de Brasília
  v_janela timestamptz := date_bin(p_janela, now(), timestamptz '2000-01-01 00:00:00-03');
  v_cont   integer;
begin
  insert into private.rate_limits as r (chave, janela, contador) values (p_chave, v_janela, 1)
  on conflict (chave, janela) do update set contador = r.contador + 1
  returning r.contador into v_cont;
  return v_cont <= p_limite;     -- quem chama DEVOLVE a recusa ({ok:false}); exceção desfaria a contagem
end $$;
revoke execute on function private.rate_hit_srv(text, int, interval) from public, anon, authenticated;
-- limpeza por pg_cron (de hora em hora): delete from private.rate_limits where janela < now() - interval '1 day';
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

**Fora da versão simplificada** (DECISOES-DIA-0 S1 e S2): o dHash exige decodificar a imagem, e o servidor não
decodifica nem lê o QR da foto. O sinal forte é o **SHA-256 do original igual** (`foto_repetida`). Se o dHash voltar
por decisão nova: cupons da mesma loja têm layout quase idêntico e geram falso positivo (BRIEFING V9), então use-o só
como apoio (job, v2.0 §7.2), com limiar calibrado.

```sql
select r.id, 64 - bit_count((p.dhash # $1)::bit(64)) as bits_iguais
  from public.receipt_photos p
  join public.receipts r on r.id = p.receipt_id
 where bit_count((p.dhash # $1)::bit(64)) <= 4      -- calibrar na 1ª semana de campanha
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

## Leitura da equipe paginada por cursor (sem o limite de 1.000 linhas, V18)

```sql
-- Leitura (não escrita): pode ficar para authenticated, com o papel conferido pelo JWT de quem chama e limite.
create or replace function public.export_receipts(p_after_id bigint, p_limit int default 1000)
returns setof public.v_export_receipts            -- view sem CPF completo
language sql stable security definer set search_path = '' as $$
  select * from public.v_export_receipts
   where (select private.papel((select auth.uid()), ((select auth.jwt()) ->> 'session_id')::uuid, 'gestao'))
     and id > coalesce(p_after_id, 0)
   order by id
   limit least(p_limit, 1000);
$$;
-- quem chama repete em laço (cursor = último id); toda exportação vai para a auditoria
```

## Registro de acesso (Marco Civil, art. 15, V27)

```sql
create table private.access_logs (
  id          bigint generated always as identity primary key,
  user_id     uuid,
  ip_hash     text not null,                 -- HMAC do IP (SIGNALS_HMAC_KEY), para deduplicar
  ip_enc      text not null,                 -- IP cifrado pelo servidor (v2.0 LGPD-02: cifra selada); nunca em claro
  hora        timestamptz not null default date_trunc('hour', now()),
  ocorrido_em timestamptz not null default now(),
  fuso        text not null default 'UTC',
  unique (user_id, ip_hash, hora)            -- uma linha por usuário, IP e hora
);
-- log_access_srv (service_role, com p_user_id + p_session_id): insert … on conflict do nothing
-- v2.0 BD-02: particionada por mês; UPDATE proibido; retenção de 6 meses por DROP PARTITION; legal_holds fora da limpeza
```

## Teste pgTAP (D34)

```sql
begin;
select plan(4);

-- 1. dados (como postgres): participantes A e B e as sessões de teste
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'a@teste.local'),
  ('22222222-2222-2222-2222-222222222222', 'b@teste.local');
-- tests.sessao(uid, aal, criada_ha, totp) (S-02; migração d34_infra) cria a sessão, o amr e o fator de teste;
-- confira os tipos na migração antes de usar
create temp table s on commit drop as
  select tests.sessao('11111111-1111-1111-1111-111111111111', 'aal1', interval '0', false) as sid_a,
         tests.sessao('22222222-2222-2222-2222-222222222222', 'aal1', interval '0', false) as sid_b;
grant select on s to authenticated, service_role;

-- 2. leitura: A não vê os cupons de B (RLS com o JWT de A)
select set_config('request.jwt.claims',
  '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select is_empty(
  $$ select 1 from public.receipts where user_id = '22222222-2222-2222-2222-222222222222' $$,
  'A não vê cupons de B');

-- 3. escrita: authenticated não executa função de escrita (nem com a própria sessão)
select throws_ok(
  $$ select public.nome_da_acao('11111111-1111-1111-1111-111111111111', (select sid_a from s), 1) $$,
  '42501', null, 'participante não chama função de escrita direto');
reset role;

-- 4. service_role: sessão alheia é recusada; a própria passa
set local role service_role;
select throws_ok(
  $$ select public.nome_da_acao('11111111-1111-1111-1111-111111111111', (select sid_b from s), 1) $$,
  '28000', null, 'sessão de B não serve para A');
select lives_ok(
  $$ select public.nome_da_acao('11111111-1111-1111-1111-111111111111', (select sid_a from s), 1) $$,
  'A com a própria sessão');
reset role;

select * from finish();
rollback;
```

O banco do `BalySummer` já tem dados de teste: o teste confere **só o que ele mesmo cria** (`where at = now()`),
nunca totais do banco inteiro. A sessão da equipe com mais de 8 h, o `aal1` e o TOTP antigo também precisam de teste
(recusados).
