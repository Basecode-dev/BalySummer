---
name: supabase-postgres
description: Regras de banco do Vai de Baly no Supabase Postgres. Use antes de criar ou alterar tabelas, colunas, tipos, migrações, políticas RLS, funções SQL e RPCs (submit_receipt, review_receipt, claim_next_receipt, redeem), triggers, índices, views, livro-razão de pontos, estoque, travas e concorrência, rate limit no Postgres, pg_cron, seed, testes pgTAP, e ao investigar consulta lenta, timeout, deadlock, conexões esgotadas ou dados visíveis para o usuário errado.
---

# Supabase Postgres

O banco é a **última linha de defesa** e o **gargalo provável** num pico. Cada regra crítica (dono, saldo, estoque,
limite diário, aprovação única) é garantida aqui, não só no app.

Modelos prontos (RLS, função RPC, papéis, livro-razão, resgate, fila, rate limit, pgTAP): [sql-modelos.md](sql-modelos.md).

## 1. Segurança e RLS

- **RLS ligada em toda tabela** do schema `public` (`alter table … enable row level security`) no mesmo arquivo de
  migração que cria a tabela. Sem política = ninguém acessa (*deny-by-default*).
- **GRANT explícito e mínimo** em toda tabela/view nova: o projeto (criado após 30/05/2026) **não expõe tabelas à API
  automaticamente**, nem para `anon`, `authenticated` ou `service_role`. Tabela sem `GRANT` = "permission denied" ou
  lista vazia no app. Conceda só o que o app usa (normalmente `select` para `authenticated`; quase nada para `anon`;
  `service_role` só onde o servidor usa a chave secreta). Funções `security definer` não dependem desses GRANTs.
- Participante só **lê** o que é dele: `using ((select auth.uid()) = user_id)`. Escreva sempre `(select auth.uid())`,
  não `auth.uid()` (avaliado uma vez por consulta, não por linha: ordens de grandeza mais rápido).
- **Escrita sensível só por função SQL.** Revogue `insert, update, delete` de `anon` e `authenticated` em `receipts`,
  `receipt_items`, `points_ledger`, `balances`, `redemptions`, `reward_products`, `audit_log` e afins.
- Funções que o app chama (RPC):
  - `security definer` + `set search_path = ''` + nomes totalmente qualificados (`public.receipts`);
  - primeira linha checa `auth.uid()` e, no painel, o papel (`private.has_role(...)`, que também exige `aal2`);
  - `revoke execute … from public, anon` (por padrão o Postgres dá `EXECUTE` a `PUBLIC`!) e `grant` só a quem usa;
  - erros com códigos estáveis (`raise exception 'out_of_stock'`) que o app traduz para a mensagem do protótipo.
- Funções auxiliares e tabelas internas (`rate_limits`, papéis) no schema **`private`**, que não é exposto pela API.
- **Views com `with (security_invoker = true)`**; sem isso a view ignora a RLS de quem consulta.
- Papel nunca vem de `raw_user_meta_data` (o usuário edita). Use `admin_roles` (ou `app_metadata` via servidor).
- Nunca desligue a RLS para "testar". Teste com pgTAP simulando o usuário (modelo no arquivo de modelos).

## 2. Modelagem

- Chave primária `bigint generated always as identity` (ou `uuid` quando o id é exposto e não pode ser sequencial,
  como protocolos públicos). Identificadores em minúsculas com `_`.
- Tipos certos: `timestamptz` (nunca `timestamp`), `integer` para pontos, `text` + `check` em vez de `varchar(n)`,
  `char(44)` para a chave de acesso (**alfanumérica**: `check (access_key ~ '^[0-9]{6}[A-Z0-9]{12}[0-9]{26}$')`),
  CNPJ como `text` (pode ter letras), enums como `text` + `check` (mais fáceis de migrar que `enum`).
- Constraints contam a regra: `not null`, `check (qtd between 1 and 99)`, `check (estoque_total - reservado >= 0)`,
  `unique (idempotency_key)`, índice único parcial da chave de acesso (`where bloqueia_chave`).
- **Toda FK tem índice** na coluna que referencia (o Postgres não cria sozinho).
- **Livro-razão de pontos só de inserção** (`revoke update, delete, truncate` + trigger que levanta exceção).
  `balances` é derivada por trigger; nunca recebe `UPDATE` do app.
- Pontos do cupom **congelados** em `receipt_items.pontos_unit` no envio.
- Datas de "por dia" usam o fuso **`America/Sao_Paulo`**, nunca o UTC do servidor.

## 3. Concorrência (onde mora a fraude)

- Ler e depois gravar em duas chamadas do app é *race condition*. A regra vive **numa transação**:
  - **resgate:** `select … for update` na linha do produto **e** do saldo, nesta ordem fixa (evita *deadlock*);
  - **5 cupons/dia:** `pg_advisory_xact_lock(hashtext('cupom:' || uid))` antes de contar, senão dois envios
    simultâneos com 4 cupons passam os dois;
  - **fila de moderação:** `for update skip locked` + `claimed_by`/`claimed_until`;
  - **aprovar/reprovar:** `select … for update` + checar `status = 'em_analise'` e `claimed_by = auth.uid()`.
- A constraint é a garantia final; a checagem no código é só para dar mensagem amigável.
- Transações curtas: nada de chamada HTTP, `pg_sleep` ou laço longo dentro delas.
- Idempotência: `unique (idempotency_key)`; em `unique_violation`, devolva o registro existente.

## 4. Performance

- Índice para **toda** coluna usada em política RLS, filtro, `join` ou `order by` de caminho quente. Principais:
  - `receipts (user_id, created_at desc)`: histórico e limite diário;
  - `receipts (risk_score desc, created_at) where status = 'em_analise'`: fila (índice parcial);
  - `points_ledger (user_id)`, `receipt_items (receipt_id)`, `redemptions (user_id)`, `redemptions (status, created_at)`;
  - `receipt_photos (sha256)`.
- Rode `explain (analyze, buffers)` nos caminhos quentes **com volume realista** (seed com ~500 mil cupons) antes de
  dar por pronto. *Seq scan* em tabela grande no caminho quente = bug.
- Listas do painel com paginação por cursor (*keyset*: `where (created_at, id) < ($1, $2)`), não `offset` alto.
- **A API do Supabase devolve no máximo 1.000 linhas por padrão** (V18): listas sempre paginadas; exportações por
  função própria com cursor, entregues em *streaming* pelo servidor. Nunca confie num `select` sem limite.
- **Nada de `count(*)` por requisição** no dashboard e **nada de recalcular tudo a cada poucos minutos**: estatísticas
  (`stats_*`) **incrementais**, atualizadas na mesma transação do envio/decisão do cupom (`bump_stats`). Percentis e
  recálculo completo só de madrugada.
- **Disco (V17):** servidores Micro (11 MB/s) e Small (22 MB/s) só sustentam picos por ~30 min por dia; esgotada a
  cota, o banco fica lento e até o backup sofre. Consultas e jobs pesados são bugs de performance; acompanhar o
  "Disk IO budget" no painel e ter alerta.
- Evite N+1: uma RPC ou consulta com `join` em vez de laços no app.
- `pg_stat_statements` para achar as consultas mais caras; Performance Advisor sem alertas.
- Mantenha os `statement_timeout` padrão do Supabase (`anon` 3 s, `authenticated` 8 s); não aumente para "consertar"
  consulta lenta.

## 5. Conexões

- O app fala com o banco via supabase-js (PostgREST, HTTP): não abre conexões Postgres diretas por requisição.
- Conexão direta (scripts, jobs) a partir de serverless: **pooler em modo transação (porta 6543)**, com
  *prepared statements* desligados.
- A conexão direta do Supabase (`db.<ref>.supabase.co`) é **só IPv6**. GitHub Actions e outros ambientes IPv4 (o
  `pg_dump` agendado, migrações no CI) usam o **pooler em modo sessão**. O cliente `pg_dump` precisa ser da versão
  17 (igual ou maior que a do servidor): instalar `postgresql-client-17` no runner.
- A capacidade de conexões e do pool do PostgREST depende do tamanho do servidor: ver skill `escala-e-carga`.

## 6. Migrações

- `pnpm supabase migration new <nome>` → SQL + teste pgTAP → `pnpm cli banco testar --ensaiar` (aplica as migrações
  pendentes e os testes numa transação que é desfeita) → `pnpm supabase db push --linked --yes` →
  `pnpm cli banco testar` → Advisors → commit. A máquina do responsável não tem Docker: `supabase db reset` e
  `supabase test db` rodam só no CI, num banco novo. Nunca edite migração já aplicada em algum ambiente.
- **Uma só política permissiva por tabela, papel e ação** ("dono OU equipe" na mesma política): duas políticas são
  avaliadas em toda consulta (lint 0006). O teste `000_invariantes` barra a repetição.
- Uma migração = um assunto, com RLS, índices, `grant`/`revoke` e comentários no mesmo arquivo.
- Mudança incompatível em etapas: **expandir** (coluna nova, opcional) → código usa as duas → **migrar dados** →
  **contrair** (remover a antiga) em outra migração.
- Índice em tabela grande já em produção: `create index concurrently` (em migração própria, fora de transação).
- `supabase db lint` limpo antes do PR. Produção só recebe `db push` pelo CI, a partir da `main` protegida.
- Seed (`supabase/seed.sql`) só com dados fictícios; nunca dados reais.

## 7. Jobs (`pg_cron`)

- Jobs idempotentes e curtos, com lote limitado (ex.: 1.000 linhas por execução).
- **O `pg_cron` agenda em UTC** (V22): 00:00 de Brasília = `0 3 * * *`. A regra de "por dia" do negócio continua
  usando `America/Sao_Paulo` explicitamente no SQL.
- Agenda: soltar travas vencidas da fila (1 min), nome das lojas na BrasilAPI em lotes pequenos (5 min, via Route
  Handler, V24), alerta de fila > 24 h (15 min), limpeza de `rate_limits` (1 h), recálculo completo de estatísticas
  (madrugada), conferência do livro-razão (diário), contas não confirmadas há 7 dias (diário), retenção de fotos
  (diário), **`access_logs` com mais de 6 meses (diário, V27)**.
- Apagar arquivo do Storage é pela **API do Storage** (Route Handler chamado pelo job), não por `delete` em
  `storage.objects`. **Só o job de retenção apaga fotos**, com credencial própria: o backup do Supabase **não inclui
  arquivos** (V4). A cópia diária das fotos para o projeto de homologação roda no GitHub Actions.
- **Chaves de contingência** (`captcha_ativo`, `modo_instabilidade`) ficam em `settings`, alteradas só por função com
  papel de gestão e auditoria (V28, V29).

## 8. Checklist da migração

- [ ] RLS ligada e políticas mínimas; `GRANT` explícito só do necessário; `insert/update/delete` não concedidos onde
      a escrita é por função.
- [ ] Funções com `security definer`, `search_path = ''`, checagem de `auth.uid()`/papel, `execute` revogado de `public, anon`.
- [ ] Índices em FKs, colunas de RLS e filtros quentes.
- [ ] Nenhuma consulta nova que dependa de mais de 1.000 linhas pela API; estatísticas incrementais, sem recálculo
      completo fora da madrugada; horários do `pg_cron` em UTC.
- [ ] Constraints que representam as regras de negócio.
- [ ] Teste pgTAP novo cobrindo acesso permitido, acesso negado e a regra.
- [ ] `supabase db reset` + `supabase test db` + `supabase db lint` verdes.
