# Vai de Baly: instruções para o Claude

Hotsite nacional de pontos da Baly: comprou → cadastrou o cupom (QR + **foto** + itens) → **SEFAZ consultada como
apoio** → **auditor humano aprova** → pontuou → resgatou. Campanha de ~4 meses, dimensionada para 50 mil participantes
com folga para 100 mil, picos de mídia de até ~1.000 req/s. Dados pessoais (CPF, e-mail, celular, endereço, fotos de
cupom): LGPD se aplica.

**Documentos (ler antes de mudar regra de negócio):**
- `BRIEFING.md` (**v2.2, definitivo**): decisões (D1–D29), stack, regras, segurança, operação e runbook (§10.1),
  custos, pendências e a **verificação da infraestrutura e dos riscos até 2027 (§4: M1–M7, V1–V36 e SEFAZ em §4.6)**.
- `PLANO-DESENVOLVIMENTO.md` (v1.4): execução: fluxos detalhados, camada de serviços e CLI (§4.3), ferramentas de
  auditoria (§5.9), critérios de aceite (§9) e **as 12 fases** (§8). Segue o briefing.
- `GUIA-MANUAL.md`: o que o responsável faz à mão e **me entrega antes de cada fase**.
- `prototipo-baly.html`: fonte da verdade de telas, textos e comportamento (exceto os ajustes da §3 do plano).

**Stack (travada até o fim da campanha):** Next.js **16.x** (App Router, TypeScript estrito) em **Node 24** na Vercel
(`gru1`, Skew Protection, Observability Plus) · **pnpm 11** (workspace: `packages/core`, `apps/cli`, depois
`apps/web`) · Supabase Pro (`sa-east-1`, **Postgres 17**, servidor ≥ Small, chaves `sb_publishable_`/`sb_secret_`,
GRANTs explícitos): Postgres + RLS, Auth, Storage, `pg_cron` · **SEFAZ** (`NFeConsultaProtocolo`, certificado
e-CNPJ A1, mTLS) · Resend (e-mail) · Turnstile · Web Push · Sentry · Zod · Tailwind · `barcode-detector` (QR no
navegador) · `zxing-wasm` (QR no servidor e na foto) · `sharp` · Vitest, pgTAP, Playwright, k6.

---

## Modo de trabalho: 12 fases (BRIEFING D27, plano §8)

1. **Início da fase:** confira no `GUIA-MANUAL.md` o que o responsável precisa entregar. Se faltar algo, **peça e não
   comece** a parte que depende disso.
2. **Fases 0 a 8: só backend, sem telas.** Toda regra de negócio fica em `packages/core` e é exercitada pela **CLI**
   (`pnpm cli <área> <ação> --opções`). Não criar `apps/web` antes da Fase 9.
3. **CLI:** comandos de participante agem com a **sessão do participante** (RLS valendo), nunca com a chave secreta;
   comandos de administração exigem papel e MFA; saída legível e `--json`; nunca imprime segredo, CPF completo, URL
   assinada ou caminho de foto.
4. **Fim da fase (portão):** testes automáticos → **ataque ao que foi feito** (cenários do plano §8) → correções (cada
   falha vira teste) → `supabase db lint` + Security Advisor + `pnpm audit` → **relatório da fase** (feito, números,
   vulnerabilidades encontradas e corrigidas, pendências, o que a próxima fase pede) → esperar o "ok" do responsável.
5. **Ambiente (D28):** até o lançamento, o **projeto de produção** do Supabase é o ambiente de desenvolvimento e testes.
   Na Fase 11: apagar todos os dados de teste, trocar todas as credenciais, MCP somente leitura; depois, produção só
   pelo CI.

---

## Regras de ouro

1. **Entenda antes de mudar.** Leia os arquivos do fluxo inteiro (CLI/tela → serviço → função SQL → RLS) antes de
   editar. Para bug, ache a causa raiz antes de propor correção (skill `debug-sistematico`).
2. **Plano curto antes de mudança grande.** Mais de ~3 arquivos ou qualquer migração: descreva o plano e os riscos
   primeiro. Mudanças pequenas, focadas, um assunto por vez.
3. **O cliente é hostil.** Todo input é validado com Zod **no servidor** (ou no serviço, quando vem da CLI). Toda
   entrada valida → autentica → autoriza → executa. Pontos, custos, estoque e status nunca vêm do cliente.
4. **O banco é a última linha de defesa.** RLS em toda tabela, escrita sensível só por função SQL
   (`SECURITY DEFINER`, `search_path = ''`), `UNIQUE`/`CHECK`/`FOR UPDATE` nas regras críticas. Saldo nunca recebe
   `UPDATE`: é a soma do livro-razão.
5. **Segredos só no servidor.** Nunca em `NEXT_PUBLIC_*`, código, log, Sentry, commit, saída da CLI ou mensagem de
   erro. Ler do `.env.local` sem imprimir. **Certificado A1** só pelo caminho em `SEFAZ_CERT_PATH` (fora do projeto).
6. **Sem dado pessoal em log, URL, analytics ou erro.** CPF, celular e endereço criptografados; CPF buscado por HMAC.
   Cupons reais de teste ficam fora do projeto (`C:\Users\jay\baly-segredos\`).
7. **Nunca invente pacote, API, função, coluna ou flag.** Na dúvida, leia os tipos, o código ou a documentação oficial.
   Dependência nova só pela skill `dependencias-seguras`.
8. **Teste junto com o código.** Regra de negócio ou de segurança nova = teste que falharia sem ela (pgTAP para RLS e
   funções). Nunca apague, pule ou enfraqueça um teste para fazê-lo passar.
9. **Verifique antes de dizer "pronto".** `tsc`, lint, testes e o fluxo rodando de verdade pela CLI. Relate falhas como
   são, com a saída. "Deve funcionar" não é verificação.
10. **Performance é padrão, não ajuste final.** Sem cascata de `await`, índice em toda coluna de filtro/RLS,
    estatísticas incrementais, páginas públicas estáticas (Fase 9), nenhuma consulta ao banco por visita anônima.
11. **Nunca desligue uma proteção para "fazer funcionar":** RLS, CSP, rate limit, Turnstile, `strict` do TypeScript,
    `any`, `@ts-ignore`, `eslint-disable`, `--no-verify`, `--force`. Se uma proteção bloqueia, o problema está em outro lugar.
12. **Migração aplicada é imutável.** Mudança de banco = nova migração, testada com pgTAP. Mudanças incompatíveis em
    duas etapas (expandir → migrar → contrair).
13. **Produção (D28):** até a Fase 11 o projeto de produção é o ambiente de desenvolvimento; mesmo assim, comando
    destrutivo (apagar dados, `db reset`, remover bucket) só com confirmação explícita do responsável. **Depois do
    lançamento, produção só pelo CI.**
14. **Fidelidade ao protótipo.** Telas, textos e estados como em `prototipo-baly.html`; divergências só as da §3 do plano.
15. **Nada de sorte nas regras de premiação.** Nenhum sorteio, item surpresa ou aleatoriedade (o enquadramento na SPA
    depende do parecer J1).
16. **Conflito com segurança, LGPD ou regulamento → pare e pergunte.** Não decida sozinho uma regra de negócio.
17. **SEFAZ é apoio, nunca decisão (D29).** Uma consulta por chave, resultado guardado; nada aprova ou reprova cupom
    sozinho por causa da SEFAZ.

---

## Armadilhas já mapeadas (BRIEFING §4)

- **NFC-e:** chave **alfanumérica** (posições 7–18, DV com ASCII − 48); QR **v1, v2 e v3**; só modelo 65.
- **SEFAZ:** consulta de nota de terceiro pode ser recusada em alguns estados (testar na Fase 3); consultas repetidas
  dão **`cStat 656`** e bloqueiam o CNPJ; NFC-e em contingência pode demorar a constar; certificado A1 (não A3).
- **Supabase:** tabela sem `GRANT` não aparece na API; API devolve no máximo **1.000 linhas**; Auth pelo servidor com
  chave secreta + `Sb-Forwarded-For`; e-mails do Auth limitados a **30/h** até ajustar; `@supabase/ssr` **não é
  HttpOnly** por padrão; backup **não inclui fotos**; disco dos servidores pequenos esgota; `pg_cron` em **UTC**;
  `pg_dump` só pelo pooler.
- **Vercel:** resposta máxima de **4,5 MB**; Spend Management pode **pausar o site**; logs de 1 dia sem Observability
  Plus; `proxy.ts` só com `matcher` restrito; CSP com nonce desliga o cache estático.
- **E-mail:** Resend com **10 envios/s**; domínio novo precisa de **3 a 4 semanas de aquecimento** (começa na Fase 2).
- **iPhone:** câmera ao vivo falha com o site instalado (usar foto do QR); cookies criados por JS duram 7 dias.
- **Legal:** registros de acesso por **6 meses** (Marco Civil); pareceres pendentes sobre SPA, ECA Digital e
  publicidade infantil (J1, J4, J8).
- **Nada de:** chaves legadas, Node < 24, npm/yarn, `@zxing/browser`, Actions por tag, `select` sem limite em
  exportação, front-end antes da Fase 9.

---

## Skills deste projeto (`.claude/skills/`)

| Skill | Quando usar |
|---|---|
| `cli-backend` | Comandos da CLI, camada de serviços, portão de fim de fase (testes + ataque + relatório) |
| `sefaz-nfce` | Consulta à SEFAZ: certificado A1, mTLS, endpoints por estado, `cStat`, cache, nova consulta, sinais |
| `seguranca-web` | Autenticação, sessão, papéis, CSP, segredos, validação, rate limit, APIs externas |
| `supabase-postgres` | Tabelas, migrações, RLS, funções SQL, índices, transações, travas, `pg_cron`, consultas lentas |
| `upload-foto-cupom` | Leitura do QR (câmera, foto do QR, iPhone instalado, leitor no servidor) e foto do cupom: compressão, upload assinado, `sharp`, hashes, QR da foto, Storage, cópia diária, URL assinada |
| `nextjs-performance` | (Fase 9+) Páginas, componentes, cache, bundle, imagens, fontes, Core Web Vitals |
| `escala-e-carga` | Capacidade, picos de mídia, disco do banco, k6, limites do Supabase/Vercel/Resend, Spend Management, aquecimento do e-mail, monitoramento e runbook de contingência |
| `lgpd-dados-pessoais` | CPF, e-mail, celular, endereço, fotos, consentimentos, exportação/exclusão, retenção, logs, registros de acesso (Marco Civil), ECA Digital, transferência internacional, exportação fiscal |
| `testes` | Escrever ou corrigir testes (pgTAP, Vitest, Playwright, k6), TDD, testes de concorrência |
| `debug-sistematico` | Qualquer bug, teste falhando ou comportamento inesperado |
| `revisao-de-codigo` | Antes de concluir uma tarefa, revisar um diff ou PR |
| `dependencias-seguras` | Antes de adicionar, atualizar ou remover pacote (pnpm) ou de mexer em workflows do GitHub Actions |
| `ui-prototipo` | (Fase 9+) Telas e componentes: fidelidade ao protótipo, design tokens, acessibilidade, mobile-first |
| `go-live` | Só por comando (`/go-live`): checklist de lançamento e de semana de mídia |

---

## Mapa do projeto

**Existe hoje (Fases 0 e 1):**

```
packages/core/src/config/        variáveis de ambiente: validação com Zod, nunca expõe valores
packages/core/src/diagnostico/   serviço do `pnpm cli diagnostico` (ferramentas, .env.local, Supabase, MCP)
packages/core/src/db/            clientes Supabase (publicável e secreto), sem sessão guardada
packages/core/src/catalogo/      leitura do catálogo público
apps/cli/src/main.ts             entrada da CLI: carrega o .env.local e despacha `<área> [<ação>]`
apps/cli/src/comandos/           um arquivo por comando; registrar em COMANDOS no main.ts
apps/cli/src/ataques/            cenários de ataque do portão de cada fase (`fase0.ts`, `fase1.ts`…); `ambiente.ts` cria
                                 dados de teste e sessões simultâneas; registrar em comandos/ataque.ts
apps/cli/src/saida.ts            único ponto de escrita no terminal (o lint proíbe `console`)
apps/cli/src/banco/              executor de pgTAP sem Docker (conexão com TLS conferido, leitura de TAP, ensaio de migração)
scripts/supabase.ts              atalho `pnpm supabase …`: repassa à CLI só o token e a senha do banco
supabase/config.toml             configuração da Supabase CLI
supabase/migrations/             migrações (aplicadas são imutáveis)
supabase/tests/                  pgTAP: `000_invariantes` (RLS, matriz de GRANTs e de funções) + um arquivo por assunto
supabase/certs/                  autoridade certificadora da Supabase (pública), usada para conferir o TLS do banco
.github/                         CI (Actions por SHA), CODEOWNERS, Dependabot
```

O código roda direto no Node 24 (sem build): imports relativos com extensão `.ts`, sem `enum` nem
*parameter properties* (`erasableSyntaxOnly`). `BRIEFING.md` e `PLANO-DESENVOLVIMENTO.md` ficam **fora do Git**.

**Estrutura planejada (plano §4.3):**

```
packages/core/         serviços: conta, cupom, sefaz, moderação, auditoria, resgate, exportações, jobs
packages/core/nfce/    chave de acesso (DV mód. 11 com ASCII − 48, UF, AAMM), leitura da URL do QR v1/v2/v3
packages/core/sefaz/   consulta de situação (mTLS com certificado A1), endpoints, cache, nova consulta
packages/core/foto/    regravação, hashes e leitura do QR (sharp + zxing-wasm)
packages/core/db/      clientes Supabase, DAL (sessão, papéis), rate limit, registro de acesso, contingência
apps/cli/              CLI (`pnpm cli …`) e cenários de ataque
apps/web/              (Fase 9) Next.js: site, participante e painel sobre packages/core
supabase/migrations/   schema, RLS, funções, Storage, pg_cron
supabase/tests/        pgTAP
e2e/ · k6/             (Fases 9–10) Playwright · carga
```

**Banco (Fase 1), uma migração por assunto em `supabase/migrations/`:** `fundacao` (privilégios negados por padrão,
`private.has_role`, `audit_log`, `settings`) · `contas` (`profiles`, `consents`, `private.access_logs`, avisos) ·
`catalogo` (`products`, `reward_products`, `rejection_reasons`) · `cupons` (chave NFC-e, `receipts`, fotos) ·
`pontos_e_resgates` (`points_ledger`, `balances`, `redemptions`, moderação e resgate).

**Convenções do banco que os testes impõem** (`supabase/tests/000_invariantes.test.sql`):
- o participante tem o próprio token e pode chamar a API direto: o que ele lê é **GRANT de coluna + RLS**; coluna
  interna (risco, sinais, situação antifraude, hashes, SEFAZ) fica fora do GRANT, e a equipe lê por função;
- tabela interna vai no schema `private` (sem acesso pela API); função do servidor (chave secreta) recebe
  `grant … to service_role` e confere o papel pelo JWT (ex.: `register_receipt_photo`);
- recusa que precisa deixar rastro (limite de tentativas, chave repetida) é **devolvida** (`{ok:false, motivo}`), não
  lançada: uma exceção desfaria o próprio registro;
- ordem fixa de travas: cupom ou resgate → produto de resgate → saldo.
- o banco do projeto já tem dados de teste gravados (D28): teste pgTAP confere **só o que ele mesmo cria**
  (`where at = now()` isola as linhas da própria transação), nunca totais do banco inteiro.

**Fluxos críticos e onde moram:**
- Envio de cupom: `register_receipt_photo` (servidor) → `check_receipt_key` → `submit_receipt`
  (`supabase/migrations/*_cupons.sql`). CLI `cupom …` e `packages/core/cupom` + `sefaz`: Fases 3 e 4.
- Moderação: `claim_next_receipt` / `claim_receipt` / `release_receipt` / `review_receipt`
  (`*_pontos_e_resgates.sql`). Correção, segunda opinião, lote e detectores: Fase 5.
- Resgate: `redeem` / `advance_redemption` / `cancel_redemption` / `restock` (`*_pontos_e_resgates.sql`).

## Comandos

```bash
pnpm cli diagnostico    # confere versões, .env.local, Supabase e MCP (--json para testes)
pnpm cli ataque fase0   # portão da fase: cada cenário precisa sair "bloqueado" (rodar antes de todo push)
pnpm cli ataque fase1   # corridas (estoque, saldo, limite diário…) e API anônima; grava dados de teste no projeto
pnpm cli produtos listar  # catálogo como o site público vê
pnpm cli seed --participantes 5  # participantes de teste com saldo e cupom na fila
pnpm cli <área> <ação>  # ver plano §4.3 (conta, cupom, sefaz, moderacao, resgate, exportar, job, ataque…)
pnpm typecheck          # tsc --noEmit
pnpm lint               # ESLint (typescript-eslint, regras estritas com tipos)
pnpm format:check       # Prettier (pnpm format corrige)
pnpm test               # Vitest
pnpm audit --prod --audit-level high   # vulnerabilidades; `pnpm audit signatures` confere as assinaturas
pnpm supabase <args>    # Supabase CLI do projeto com as credenciais do .env.local
pnpm supabase db lint --linked          # linter do banco no projeto ligado
pnpm cli banco testar                   # pgTAP no projeto ligado (cada arquivo roda numa transação e é desfeito)
pnpm cli banco testar --ensaiar         # idem, aplicando antes as migrações pendentes dentro da mesma transação
pnpm supabase db push --linked --yes    # aplica as migrações pendentes de verdade (só depois do ensaio verde)
```

**Ciclo de uma migração** (esta máquina não tem Docker; `supabase test db` e `supabase db reset` só rodam no CI):
`pnpm supabase migration new <nome>` → SQL + teste pgTAP → `pnpm cli banco testar --ensaiar` até ficar verde →
`pnpm supabase db push --linked --yes` → `pnpm cli banco testar` → Security e Performance Advisor (MCP) →
atualizar as matrizes de `supabase/tests/000_invariantes.test.sql`. O Security Advisor acusa o lint 0029 para toda
função `security definer` chamável por `authenticated`: é esperado **só** para as funções listadas na matriz.
