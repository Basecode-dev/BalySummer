# Relatório da Fase 0: Preparação

| | |
|---|---|
| **Data** | 06/10/2026 |
| **Branch / PR** | `fase-0/preparacao` · PR nº 1 em `Basecode-dev/BalySummer` |
| **Projeto Supabase** | `BalySummer` (organização Basecode), `sa-east-1`, Postgres 17.11, plano Free |
| **Situação** | Entregas da fase concluídas. Aguardando o "ok" do responsável para o merge e para a Fase 1 |

## Feito

- **Repositório:** pasta ligada a `Basecode-dev/BalySummer` (privado), branch da fase e PR aberto.
- **Workspace pnpm 11 endurecido** (BRIEFING D24): `minimumReleaseAge: 1440` (em modo estrito), `strictDepBuilds`,
  `allowBuilds` vazio, `blockExoticSubdeps`, `trustPolicy: no-downgrade`, versões exatas, lockfile congelado no CI.
- **`packages/core`:** validação das 8 variáveis do `.env.local` com Zod (devolve só nome, estado e dica de formato,
  nunca o valor) e serviço de diagnóstico.
- **`apps/cli`:** `pnpm cli diagnostico` e `pnpm cli ataque fase0`, com saída legível e `--json`. Toda escrita no
  terminal passa por um único módulo, e o lint proíbe `console` no resto do código.
- **Supabase CLI** como dependência do projeto, ligada ao projeto (`supabase link`), com o atalho `pnpm supabase`,
  que repassa ao processo da CLI só o token de acesso e a senha do banco.
- **Chaves geradas:** `APP_ENCRYPTION_KEY` (chaveiro com versão, `v1:`) e `CPF_HMAC_PEPPER`, gravadas no `.env.local`
  sem passar pelo chat nem pelo terminal.
- **CI:** Actions fixadas por SHA completo, `GITHUB_TOKEN` só de leitura, `persist-credentials: false`, assinaturas
  do registro, `pnpm audit`, tipos, lint, formatação e testes. CODEOWNERS e Dependabot (agrupado, semanal).
- **Fora do Git:** `.env.local`, `BRIEFING.md`, `PLANO-DESENVOLVIMENTO.md` e `briefing-baly.html`.

**Validações técnicas da fase (BRIEFING T3):**

| Validação | Resultado |
|---|---|
| Node 24 rodando TypeScript direto, inclusive entre pacotes do workspace | Funciona, sem etapa de build |
| Supabase CLI como dependência, com scripts de instalação bloqueados | Funciona: a CLI vem como binário por plataforma, sem `postinstall` |
| Regra das 24 h do pnpm | Barrou a Supabase CLI 2.120.0 (publicada 5 h antes) e instalou a 2.119.0 |

## Testes

| Verificação | Resultado |
|---|---|
| `pnpm typecheck` | sem erros |
| `pnpm lint` (regras estritas com tipos) | sem erros |
| `pnpm format:check` | sem diferenças |
| `pnpm test` | **85 passaram, 0 falharam** (6 arquivos) |
| `pnpm audit --prod --audit-level high` | nenhuma vulnerabilidade conhecida |
| `pnpm audit signatures` | 179 pacotes com assinatura verificada |
| `pnpm cli diagnostico` contra o projeto real | 20 de 20 verificações ✓ e 1 aviso informativo (sem `.mcp.json`) |
| `pnpm supabase db lint --linked` | nenhum erro de schema |
| Security Advisor e Performance Advisor do Supabase | 0 alertas |
| CI no PR nº 1 | ver "Situação do CI", no fim |

## Ataques (`pnpm cli ataque fase0`)

| Cenário | Resultado | Evidência |
|---|---|---|
| Achar uma credencial em qualquer commit, branch, mensagem de commit ou arquivo prestes a ser versionado | **Bloqueado** | Todos os objetos do Git (histórico inteiro, todas as branches) e os arquivos novos varridos atrás dos 5 valores reais do `.env.local` e de 5 formatos conhecidos de credencial: nada encontrado |
| Versionar o `.env.local` ou um documento interno, agora ou no histórico | **Bloqueado** | Os 4 arquivos estão ignorados e ausentes de todo o histórico |
| Comprometer o CI por Action fixada por tag ou token com escrita | **Bloqueado** | Toda Action por SHA de 40 caracteres; `permissions` do topo só com leitura |
| Receber pacote sequestrado por versão solta, publicação recente ou script de instalação | **Bloqueado** | 3 `package.json` com versões exatas; Node 24 e pnpm 11 travados; idade mínima, scripts e subdependências conferidos |

Os cenários de CI e de versões também rodam nos testes automáticos, então uma regressão é barrada em todo PR. O
cenário de credencial tem testes próprios com um repositório temporário: ele acha um segredo commitado e depois
apagado, um segredo em mensagem de commit e um segredo em arquivo ainda não versionado.

## Vulnerabilidades e desvios encontrados

| # | Achado | Gravidade | Situação |
|---|---|---|---|
| 1 | O conector do Supabase no Claude estava autorizado para **outra organização**, com permissão de escrita. Uma migração poderia ter ido para o banco errado | Alta | **Corrigido:** reautorizado só para a organização Basecode; passo a conferir o ref do projeto antes de qualquer escrita |
| 2 | O projeto foi criado **com exposição automática**: tudo o que for criado no schema `public` nasce com todos os privilégios para `anon`, `authenticated` e `service_role`, inclusive `EXECUTE` em funções. O BRIEFING (M2) supunha o contrário | Alta | **Aberto, sem exposição hoje** (não há tabelas). A primeira migração da Fase 1 revoga esses privilégios padrão e um teste pgTAP passa a exigir GRANT explícito |
| 3 | **Chaves legadas** (`anon` em formato JWT) estão ativas no projeto. O BRIEFING (M3, D20) pede só as chaves novas | Média | **Aberto:** depende de você desligar no painel (ver abaixo) |
| 4 | **Proteção da `main` indisponível:** o plano Free do GitHub recusa proteção de branch e *rulesets* em repositório privado (HTTP 403). O CODEOWNERS existe, mas não é imposto | Média | **Aberto:** decisão sua (ver abaixo) |
| 5 | Alertas do Dependabot desligados no repositório | Baixa | **Aberto:** posso ligar com o seu ok |
| 6 | A organização do GitHub não exige verificação em duas etapas | Baixa | **Aberto:** ajuste seu no painel |
| 7 | `BRIEFING.md` e `PLANO-DESENVOLVIMENTO.md` (condições comerciais internas) iriam para um repositório que pode ser transferido à Baly | Média | **Corrigido antes do primeiro commit:** ficam fora do Git |

## Pendências e riscos

- **Supabase no plano Free** (decisão do responsável; o BRIEFING §11 previa Pro + Small desde a Fase 0). Onde o Free
  deve travar, a confirmar quando cada ponto chegar: proteção contra senhas vazadas (Fase 2), testes com 500 mil
  cupons num banco de 500 MB (Fases 5 e 8), backups (Fase 7), pausa do projeto após 7 dias sem uso.
- **pgTAP sem Docker:** falta confirmar que `pnpm supabase test db --linked` roda nesta máquina, que não tem Docker.
  É a primeira tarefa da Fase 1; se exigir Docker, apresento as alternativas antes de escrever os testes.
- **Extensões `pg_cron` e `pgtap`:** disponíveis no projeto, ainda não instaladas. Entram por migração na Fase 1.
- **MCP pelo conector do app**, não por `.mcp.json` restrito ao projeto (GUIA §4.5). Funciona, e hoje só enxerga a
  organização Basecode. Na Fase 11, o modo somente leitura terá de ser feito por esse caminho.
- **TypeScript 6.0.3**, não a linha 7: o `typescript-eslint` ainda não aceita a 7. O Dependabot está instruído a não
  propor essa troca.
- **Não verificado nesta fase:** o comportamento do Dependabot com o lockfile do pnpm 11 (só dá para ver depois do
  merge na `main`).

## O que preciso de você para a Fase 1

Do `GUIA-MANUAL.md` §5:

1. **R1/R2, produtos e pontos (provisórios servem).** Proposta: usar os 9 produtos e os pontos do protótipo. Um deles
   é o "Baly Kids 200 ml", que esbarra no risco de publicidade infantil (V13, J8): entra no seed ou fica de fora?
2. **A1, teto de pontos por cupom.** Sem resposta, sigo **sem teto**, como decidido no BRIEFING (D8).

Ajustes manuais que saíram desta fase:

3. **Desligar as chaves legadas** no painel do Supabase (Settings → API Keys). Usamos só `sb_publishable_` e `sb_secret_`.
4. **Proteção da `main`:** subir a organização do GitHub para o plano pago, ou seguir sem proteção até a transferência.
5. **Verificação em duas etapas** exigida na organização do GitHub.
6. **Dependabot:** autorizar que eu ligue os alertas no repositório.
7. **Cópia das duas chaves geradas** (`APP_ENCRYPTION_KEY`, `CPF_HMAC_PEPPER`) no seu gerenciador de senhas.

## Situação do CI

**Verde.** Execução do commit `d6e1794` no PR nº 1 (Ubuntu 24.04, Node 24, pnpm 11.28.2): instalação com lockfile
congelado, assinaturas do registro, `pnpm audit`, tipos, lint, formatação e os 85 testes passaram.

O commit que acrescenta este relatório dispara uma nova execução no mesmo PR; o resultado aparece lá.
