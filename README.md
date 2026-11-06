# Vai de Baly

Hotsite da campanha de pontos da Baly. O participante cadastra o cupom fiscal (QR, foto e itens), um auditor humano
confere e aprova, os pontos entram na cartela e cada faixa de pontos libera um brinde, que o participante confirma
para receber em casa.

## Estrutura

| Pasta | O que tem |
|---|---|
| `apps/web` | Site do participante e painel da equipe (Next.js 16, App Router), publicado na Vercel |
| `packages/core` | Regras de negócio e serviços (TypeScript), usados pelo site e pela CLI |
| `apps/cli` | CLI de desenvolvimento e verificação (`pnpm cli …`): roteiros de aceite, cenários de ataque, testes do banco; os comandos `producao` só rodam no GitHub Actions |
| `supabase` | Migrações, testes pgTAP e `config.toml` (Postgres, RLS, Auth e Storage) |
| `specs` | Especificações, contrato das telas, pendências, runbook e roteiro da produção |
| `.github` | CI e workflows da produção |

## Desenvolvimento

Requisitos: Node 24 e pnpm 11. O ambiente de desenvolvimento usa **só dados sintéticos**; as credenciais ficam num
arquivo fora do repositório, indicado por `BALY_ENV_FILE` (os nomes das variáveis estão no `.env.example`).

```bash
pnpm install
pnpm cli diagnostico                       # confere ferramentas, arquivo de ambiente e Supabase
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test
pnpm --filter @baly/web dev                # site em http://127.0.0.1:3000 (detalhes em apps/web/LEIA-ME.md)
```

## Produção

A produção é um projeto próprio no Supabase, alterado **só pelos workflows do GitHub** (`.github/workflows/producao*.yml`),
e o site roda na Vercel. O passo a passo, na ordem, está em [`specs/PRODUCAO.md`](specs/PRODUCAO.md); a operação e os
incidentes, em [`specs/RUNBOOK.md`](specs/RUNBOOK.md).

## Segurança e dados pessoais

- Nenhum segredo entra no repositório: os valores ficam no gerenciador de senhas, nos segredos do GitHub e nas
  variáveis da Vercel.
- Toda escrita passa pelo servidor e por funções do banco que conferem a sessão; RLS em todas as tabelas.
- CPF, celular e endereço são cifrados; o CPF é buscado por HMAC. A LGPD se aplica.

As regras de trabalho para agentes de IA estão no [`CLAUDE.md`](CLAUDE.md).
