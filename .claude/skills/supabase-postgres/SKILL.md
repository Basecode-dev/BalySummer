---
name: supabase-postgres
description: Regras de banco do Vai de Baly no Supabase Postgres. Use antes de criar ou alterar tabelas, colunas, tipos, migrações, políticas RLS, funções SQL e RPCs (submit_receipt, review_receipt, claim_next_receipt, redeem), a D34 (escrita só por service_role com p_user_id e p_session_id, private.sessao_valida, private.papel, private.audit), papéis da equipe, triggers, índices, views, livro-razão de pontos, estoque, travas e concorrência, rate limit no Postgres, pg_cron, seed, testes pgTAP (tests.sessao), e ao investigar consulta lenta, timeout, deadlock, conexões esgotadas ou dados visíveis para o usuário errado.
---

# Supabase Postgres

O banco é a **última linha de defesa** e o **gargalo provável** num pico. Cada regra crítica (dono, saldo, estoque,
limite diário, aprovação única, sessão válida) é garantida aqui, não só no serviço.

Modelos prontos (D34, RLS, papéis, livro-razão, resgate, fila, rate limit, pgTAP): [sql-modelos.md](sql-modelos.md).

**No sprint de 7 dias, só a frente B cria migração** (`supabase/**`). As outras frentes pedem o que precisam num
arquivo de pedidos, e a B implementa um dia à frente.

## 1. Segurança, RLS e a D34

**Leitura: RLS + GRANT de coluna.**
- **RLS ligada em toda tabela** do schema `public` (`alter table … enable row level security`) no mesmo arquivo de
  migração que cria a tabela. Sem política = ninguém acessa (*deny-by-default*).
- **GRANT explícito e mínimo** em toda tabela/view nova: o projeto **não expõe tabelas à API automaticamente**, nem
  para `anon`, `authenticated` ou `service_role`. Tabela sem `GRANT` = "permission denied" ou lista vazia. Conceda
  só o que se lê (normalmente `select` de colunas para `authenticated`; quase nada para `anon`). Coluna interna
  (risco, sinais, situação antifraude, hashes) fica fora do GRANT, e a equipe lê por função.
- Participante só **lê** o que é dele: `using ((select auth.uid()) = user_id)`. Escreva sempre `(select auth.uid())`,
  não `auth.uid()` (avaliado uma vez por consulta, não por linha). Na RLS, `auth.uid()` vem do JWT de quem consulta.
- **Views com `with (security_invoker = true)`**; sem isso a view ignora a RLS de quem consulta.

**Escrita: só pelo servidor (D34), sem exceções.**
- Toda função de escrita, do participante e da equipe, é `security definer` + `set search_path = ''` + nomes
  totalmente qualificados, e é executável **só por `service_role`**:
  `revoke execute … from public, anon, authenticated` + `grant execute … to service_role`.
- Recebe **`p_user_id` + `p_session_id`** e, antes de tudo, confere no banco:
  - `private.sessao_valida(uid, sid)`: a sessão existe em `auth.sessions` e é do usuário. Para a equipe, também que
    foi criada há menos de **8 h** (o time-box do Supabase só existe no Pro, então quem limita é o nosso banco);
  - na equipe, `private.papel(uid, sid, papéis…)` (variádica, S-02): lê `admin_roles` (papel ativado e não
    revogado), `auth.sessions.aal` e `auth.mfa_amr_claims` (TOTP recente), do mais barato ao mais caro. É **uma
    função só**, usada pela RLS e pelas escritas (na RLS, os argumentos vêm do JWT de quem consulta). Substitui o
    `private.has_role`, que sai com `DROP` depois de trocar as políticas que o usam.
- **Nenhuma função de `service_role` usa `auth.uid()` ou `auth.jwt()`**: com a chave secreta eles são nulos. O pgTAP
  de invariantes barra `auth.uid(` nessas funções.
- Trilha: `private.audit(p_actor not null, …)`, com o ator explícito. A assinatura antiga (que lia `auth.uid()`) é
  apagada.
- Ao converter uma função, a assinatura antiga sai com **`DROP FUNCTION`**: `revoke` deixa o *overload* vivo e
  chamável. Os testes daquele domínio são ajustados no mesmo PR.
- `register_receipt_photo` passa a confiar só no GRANT (não na claim `role`).
- `auth.sessions` e `auth.mfa_amr_claims` não são legíveis por `service_role`, `authenticated` nem `anon` (Dia 0):
  `private.sessao_valida` e `private.papel` são `security definer` com dono `postgres`. No Free, `not_after` vem nulo;
  `refreshed_at` é `timestamp` sem fuso; o limite de 8 h usa `sessions.created_at`.
- **Send Email Hook (só no dev):** função Postgres `(event jsonb) returns jsonb`, **sem** `security definer`, com
  `usage`/`execute` só para `supabase_auth_admin` (revogado de `authenticated`, `anon`, `public`); o *payload* traz o
  código, então ela descarta (`return '{}'::jsonb`) **sem gravar nada**; entra na matriz de funções. O CI falha se o
  `config.toml` base habilitar o hook.
- Funções expostas a `authenticated` ficam **só para leitura**, cada uma com limite no banco.
- Erros com códigos estáveis (`raise exception 'out_of_stock'`), traduzidos pelo serviço para a mensagem do produto.
  Recusa que precisa deixar rastro é **devolvida** (`{ok:false, motivo}`), não lançada: uma exceção desfaria o
  próprio registro.
- Funções auxiliares e tabelas internas (`rate_limits`, cadastros pendentes, `access_logs`, `photo_views`) no schema
  **`private`**, que não é exposto pela API.
- Revogue `insert, update, delete` de `anon` e `authenticated` em todas as tabelas de negócio.

**Papéis da equipe** (decisões de 24/10/2026):
- `admin_roles` é a única fonte de papel (nunca `raw_user_meta_data`, que o usuário edita), com nome e `cpf_hash`.
- Papéis: **auditor** (todos do mesmo nível: **não existe auditor sênior**; o papel `auditor_senior` sai na migração
  1 e as contas de teste com ele viram `auditor`), **logística**, **gestão** e **leitura**.
- **A gestão não audita** e não herda o papel de auditor. Uma conta por pessoa; conta compartilhada é proibida.
- O que era exclusivo do sênior vale para qualquer auditor, **com motivo** (ex.: abrir cupom por protocolo, com
  motivo de 10 a 200 caracteres guardado em `receipt_opens`).
- Catálogo e prêmios: **auditor e gestão** editam prêmios e pontos dos produtos, com histórico, auditoria e alerta à
  gestão. Prêmio que já teve resgate nunca é apagado, só desativado; estoque nunca abaixo do reservado.
- Conflito de interesse no banco: a fila e a decisão recusam conta impedida (funcionários da Baly) e conta ligada ao
  auditor por CPF ou aparelho (o endereço dos auditores não é coletado; entre participantes, o endereço também liga).
- Nunca desligue a RLS para "testar". Teste com pgTAP (modelo no arquivo de modelos).

## 2. Modelagem

- Chave primária `bigint generated always as identity` (ou `uuid` quando o id é exposto e não pode ser sequencial,
  como protocolos públicos). Identificadores em minúsculas com `_`.
- Tipos certos: `timestamptz` (nunca `timestamp`), `integer` para pontos, `text` + `check` em vez de `varchar(n)`,
  `char(44)` para a chave de acesso (**alfanumérica**: `check (access_key ~ '^[0-9]{6}[A-Z0-9]{12}[0-9]{26}$')`),
  CNPJ como `text` (pode ter letras), enums como `text` + `check` (mais fáceis de migrar que `enum`).
- Constraints contam a regra: `not null`, `check (qtd between 1 and 99)`, `check (estoque_total - reservado >= 0)`,
  `unique (idempotency_key)`, índice único parcial da chave de acesso (`where bloqueia_chave`).
- **Toda FK tem índice** na coluna que referencia (o Postgres não cria sozinho).
- **Livro-razão de pontos só de inserção** (`revoke update, delete, truncate` + trigger que levanta exceção; o
  invariante confere `tgenabled`). `balances` é derivada por trigger; nunca recebe `UPDATE` do app.
- Pontos do cupom **congelados** em `receipt_items.pontos_unit` no envio, lidos **uma vez só**.
- A URL do QR enviada pelo cliente **não é guardada** (`qr_url` nula). O endereço da página oficial sai de
  `consulta_uf` (UF → página pública de consulta da NFC-e, com fonte citada), alterada **só por migração**.
- Datas de "por dia" usam o fuso **`America/Sao_Paulo`**, nunca o UTC do servidor.
- Pesos e cortes do score mudam só por migração durante a semana; sinais guardados como código + parâmetros, **sem
  pesos negativos**.

## 3. Concorrência (onde mora a fraude)

- Ler e depois gravar em duas chamadas é *race condition*. A regra vive **numa transação**.
- **Ordem fixa de travas** (v2.0 BD-04), comentada em cada função: **perfil → cupom ou resgate (por id) → produto de
  resgate → saldo (por `user_id`) → estatísticas (por chave)**. Lotes travam cupons por id e creditam em ordem de
  `user_id`.
  - **resgate:** pré-checagem do saldo **sem trava** (barra a rajada de quem não tem saldo), depois `for update` no
    produto e no saldo, nesta ordem; `lock_timeout` de 2 s (`set` na função) e erro `tente_novamente`;
  - **5 cupons/dia:** `pg_advisory_xact_lock(hashtext('cupom:' || uid))` antes de contar, senão dois envios
    simultâneos com 4 cupons passam os dois;
  - **fila de moderação:** uma fila só, por risco (maior primeiro) e depois pelo mais antigo; sorteio entre os **10
    primeiros** dessa ordem (nunca ordem determinística) + `for update skip locked` + `claimed_by`/`claimed_until`
    (reserva de 5 min);
  - **aprovar/reprovar:** `select … for update` + checar `status = 'em_analise'` e `claimed_by = p_user_id`; foto
    vista antes de decidir (`foto_nao_vista`) e teto de decisões por hora conferidos no banco.
- `lock_timeout` de 2 a 3 s em `redeem`, `review`, `claim` e `submit` (BD-05).
- A constraint é a garantia final; a checagem no serviço é só para dar mensagem amigável.
- Transações curtas: nada de chamada HTTP, `pg_sleep` ou laço longo dentro delas.
- Idempotência: `unique (idempotency_key)`; em `unique_violation`, devolva o registro existente.
- Conta bloqueada ou sinalizada não é aprovada nem resgata (recusa no banco).

## 4. Performance

- Índice para **toda** coluna usada em política RLS, filtro, `join` ou `order by` de caminho quente. Principais:
  - `receipts (user_id, created_at desc)`: histórico e limite diário;
  - índice parcial da fila (`where status = 'em_analise'`) que cubra o risco e a idade do cupom;
  - `points_ledger (user_id)`, `receipt_items (receipt_id)`, `redemptions (user_id)`, `redemptions (status, created_at)`;
  - `receipt_photos (sha256)`.
- `explain (analyze, buffers)` nos caminhos quentes **com volume realista**: a semente de 100 mil perfis e 1 milhão de
  cupons roda no Postgres descartável do CI (v2.0 BD-11), nunca no `BalySummer` (Free, 500 MB). *Seq scan* em tabela
  grande no caminho quente = bug.
- Listas com paginação por cursor (*keyset*: `where (created_at, id) < ($1, $2)`), não `offset` alto. As leituras da
  semana (`cartela`, históricos, avisos, logística, auditoria) já nascem com `--cursor`.
- **A API do Supabase devolve no máximo 1.000 linhas por padrão** (V18): listas sempre paginadas; exportações por
  função própria com cursor. Nunca confie num `select` sem limite.
- **Nada de `count(*)` por requisição** e **nada de recalcular tudo a cada poucos minutos**: estatísticas (`stats_*`)
  **incrementais**, atualizadas na mesma transação do envio/decisão (`bump_stats`). Percentis e recálculo completo
  só de madrugada.
- **Disco (V17):** servidores pequenos só sustentam picos por ~30 min por dia; esgotada a cota, o banco fica lento e
  até o backup sofre. Consultas e jobs pesados são bugs de performance.
- Evite N+1: uma função ou consulta com `join` em vez de laços no serviço.
- `pg_stat_statements` para achar as consultas mais caras; Performance Advisor sem alertas.
- Mantenha os `statement_timeout` padrão do Supabase (`anon` 3 s, `authenticated` 8 s); não aumente para "consertar"
  consulta lenta.

## 5. Conexões

- O serviço fala com o banco via supabase-js (PostgREST, HTTP): não abre conexões Postgres diretas por requisição.
- Conexão direta (scripts, jobs) a partir de serverless: **pooler em modo transação (porta 6543)**, com
  *prepared statements* desligados.
- A conexão direta do Supabase (`db.<ref>.supabase.co`) é **só IPv6**. GitHub Actions e outros ambientes IPv4 usam o
  **pooler em modo sessão**. O cliente `pg_dump` precisa ser da versão 17: instalar `postgresql-client-17` no runner.
- A capacidade de conexões e do pool do PostgREST depende do tamanho do servidor: ver skill `escala-e-carga`.

## 6. Migrações

- **Só a frente B.** `pnpm supabase migration new <nome>` → SQL + teste pgTAP → `pnpm cli banco testar --ensaiar`
  (aplica as pendentes e os testes numa transação desfeita; só a B, com o semáforo do coordenador) → PR → o
  **coordenador** faz o `db push`, a partir da `main` limpa, nas janelas (13 h e 18 h) → `pnpm cli banco testar` →
  Advisors. Nenhum agente roda `db push` nem `db reset`.
- O executor de pgTAP recusa `commit` no meio do arquivo; os ensaios usam `lock_timeout` + trava consultiva.
- Esta máquina não tem Docker: `supabase start`, `supabase db reset` e `supabase test db` rodam só no CI.
- **Nunca edite migração já aplicada** (o CI falha se uma migração aplicada mudar; toda noite as migrações aplicadas
  no `BalySummer` são conferidas contra os arquivos da `main`).
- Migrações da semana: `d34_infra` (Dia 1) → `cupom_v2` (Dia 2) → `moderacao_v2` e `resgate_v2` (Dia 3) →
  `participante_leituras` (Dia 4). Cada domínio converte **as próprias funções** para a D34.
- **Uma só política permissiva por tabela, papel e ação** ("dono OU equipe" na mesma política): duas políticas são
  avaliadas em toda consulta (lint 0006). O teste `000_invariantes` barra a repetição.
- Uma migração = um assunto, com RLS, índices, `grant`/`revoke` e comentários no mesmo arquivo.
- Mudança incompatível em etapas: **expandir** → código usa as duas → **migrar dados** → **contrair** em outra
  migração.
- Índice em tabela grande já em produção: `create index concurrently` (em migração própria, fora de transação).
- `supabase db lint` limpo antes do PR. A produção (projeto novo, D37) só recebe migração pelo CI.
- Seed só com dados fictícios; nunca dados reais.

## 7. Jobs (`pg_cron`)

- Jobs idempotentes e curtos, com lote limitado (ex.: 1.000 linhas por execução) e `skip locked`.
- **O `pg_cron` agenda em UTC** (V22): 00:00 de Brasília = `0 3 * * *`. A regra de "por dia" do negócio continua
  usando `America/Sao_Paulo` explicitamente no SQL.
- Agenda (cada job nasce na etapa que o usa): soltar travas vencidas da fila (1 min), alerta de fila > 24 h (15 min),
  limpeza de `rate_limits` (1 h), **cadastros pendentes vencidos (24 h; o usuário do Auth é apagado junto)**,
  recálculo completo de estatísticas (madrugada), conferência do livro-razão (diário), fotos órfãs (margem de 25 h),
  retenção de fotos (diário), **`access_logs` com mais de 6 meses (V27)**, CNPJ na BrasilAPI em lotes pequenos.
- Apagar arquivo do Storage é pela **API do Storage**, não por `delete` em `storage.objects`. **Só o job de
  retenção apaga fotos**, com credencial própria: o backup do Supabase **não inclui arquivos** (V4). A cópia diária
  das fotos vai para a org de backup separada (v2.0 D41), na produção.
- **Chaves de contingência** (`captcha_ativo`, `modo_instabilidade`…) ficam em `settings`, alteradas só por função
  com papel de gestão e auditoria.

## 8. Checklist da migração

- [ ] RLS ligada e políticas mínimas; `GRANT` explícito só do necessário; nenhum `insert/update/delete` concedido.
- [ ] Função de escrita: `security definer`, `search_path = ''`, `p_user_id` + `p_session_id`, `private.sessao_valida`
      (e `private.papel` na equipe), `private.audit(p_actor)`, `execute` só para `service_role`, sem `auth.uid()`.
- [ ] Assinatura antiga apagada com `DROP`; função nova na matriz de `000_invariantes` e na matriz de chamada direta.
- [ ] Ordem de travas respeitada e comentada; `lock_timeout` onde há fila de trava.
- [ ] Índices em FKs, colunas de RLS e filtros quentes.
- [ ] Nenhuma consulta nova que dependa de mais de 1.000 linhas pela API; estatísticas incrementais; `pg_cron` em UTC.
- [ ] Constraints que representam as regras de negócio.
- [ ] Teste pgTAP novo cobrindo acesso permitido, acesso negado, sessão alheia ou vencida e a regra.
- [ ] `pnpm cli banco testar --ensaiar` e `supabase db lint` verdes (no CI: `db reset` + `test db`).
