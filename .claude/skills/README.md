# Skills do projeto Vai de Baly

Skills que o Claude Code carrega sozinho quando a tarefa combina com a descrição (exceto `go-live`, que só roda por
`/go-live`). As regras sempre ativas ficam no `CLAUDE.md` da raiz.

| Skill | Foco |
|---|---|
| `cli-backend` | Camada de serviços (`serviço()`), CLI do sprint de backend, sessões da CLI, personas, roteiros de aceite, matriz de chamada direta, checkpoints antes do PR, relatório |
| `seguranca-web` (+ `checklist-asvs.md`) | Ordem do serviço (Zod → Turnstile → sessão → papel → limite → SQL), D34, Auth endurecido (código de 10 dígitos, Turnstile no serviço), `IpConfiavel`, papéis/MFA, página oficial por `consulta_uf`, segredos, validação (chave alfanumérica, QR v1–v3), rate limit, SSRF; CSP e cookies na etapa das telas; checklist OWASP ASVS 5.0 nível 2 |
| `supabase-postgres` (+ `sql-modelos.md`) | RLS, GRANTs, D34 (`service_role`, `private.sessao_valida`, `private.papel`, `private.audit`), papéis sem auditor sênior, livro-razão, ordem de travas, índices, limite de 1.000 linhas, estatísticas incrementais, migrações (só a frente B), `pg_cron` em UTC, pgTAP com `tests.sessao()` |
| `upload-foto-cupom` | QR e chave, URL de upload (`uploads_emitidos`), foto tratada em TypeScript puro sem decodificar (assinatura JPEG, SOF, remoção de APP1–APP13/APP15/COM, corte no EOI), SHA-256, URL de leitura de 60 s, retenção; compressão no navegador, câmera e QR da foto no navegador do auditor na etapa das telas |
| `nextjs-performance` | (Etapa das telas) Renderização por área, CSP × cache, `proxy.ts`, cascatas, bundle, exportações em *streaming*, Skew Protection, Core Web Vitals |
| `escala-e-carga` | Capacidade para 100 mil, limites de Supabase/Vercel/e-mail, disco do banco, Spend Management, aquecimento do e-mail, k6, monitoramento, runbook de mídia e de contingência |
| `lgpd-dados-pessoais` | Inventário, criptografia, máscaras, consentimentos, direitos do titular, Marco Civil (6 meses), ECA Digital, ANPD, exportação fiscal, retenção, incidente |
| `testes` | TDD, pgTAP (D34), Vitest, matriz de chamada direta, roteiros `--json`, personas sintéticas, fotos JPEG montadas em bytes, concorrência, Playwright, k6, CI |
| `debug-sistematico` | Causa raiz em 4 fases antes de qualquer correção; páginas de status e limites que cortam sem erro |
| `revisao-de-codigo` | Checklist de revisão do diff antes de concluir |
| `dependencias-seguras` | pnpm 11 (idade mínima, scripts bloqueados), GitHub Actions por SHA, slopsquatting, lista base aprovada |
| `ui-prototipo` | Fidelidade ao `prototipo-baly.html`, tokens, componentes, NBR 17225 + WCAG 2.2 AA, comunicação para adultos, mobile-first |
| `go-live` | Checklist de lançamento e de semana de mídia (só por comando) |

As regras das skills seguem o **`PLANO-DESENVOLVIMENTO.md` v2.0** e, durante o sprint de 7 dias só de backend, o
**`PLANO-DESENVOLVIMENTO-v3-7-dias.md`**, que prevalece onde os dois divergem. O **BRIEFING v2.2** (achados M1–M7 e
V1–V36) vale exceto onde o v2.0 muda. Sem SEFAZ (D30): a skill `sefaz-nfce` foi removida em 24/10/2026. A **versão
simplificada** (`specs/DECISOES-DIA-0.md` §4, aprovada em 24/10/2026) prevalece sobre todos eles.

## Fontes pesquisadas (outubro de 2026)

As skills foram **escritas para este projeto**, a partir destas referências (nenhum arquivo de terceiros foi copiado
ou instalado):

- Formato de skills do Claude Code: [code.claude.com/docs/en/skills](https://code.claude.com/docs/en/skills)
- Supabase Agent Skills, `supabase-postgres-best-practices` (MIT): [github.com/supabase/agent-skills](https://github.com/supabase/agent-skills)
- Vercel Agent Skills, `react-best-practices` (MIT): [github.com/vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills)
- Superpowers, `systematic-debugging` e `test-driven-development` (MIT): [github.com/obra/superpowers](https://github.com/obra/superpowers)
- Trail of Bits Skills, `insecure-defaults`, `supply-chain-risk-auditor`, `differential-review` (CC BY-SA 4.0): [github.com/trailofbits/skills](https://github.com/trailofbits/skills)
- Anthropic Skills: [github.com/anthropics/skills](https://github.com/anthropics/skills)
- OWASP ASVS 5.0: [owasp.org/projects/asvs](https://owasp.org/projects/asvs?tab=main)
- Chaves novas do Supabase: [supabase.com/docs/guides/getting-started/migrating-to-new-api-keys](https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys)
- Next.js 16 `proxy.ts` e autenticação: [vercel.com/academy/nextjs-foundations/proxy-basics](https://vercel.com/academy/nextjs-foundations/proxy-basics)
- Security release do Next.js de maio de 2026: [advisories.gitlab.com/npm/next/CVE-2026-44576](https://advisories.gitlab.com/npm/next/CVE-2026-44576/)
- Incidente de RLS em apps gerados por IA (CVE-2025-48757): [superblocks.com/blog/lovable-rls-breach](https://www.superblocks.com/blog/lovable-rls-breach)
- Slopsquatting: [CSA Research Note](https://labs.cloudsecurityalliance.org/research-rb/csa-research-note-slopsquatting-ai-coding-assistant-supply-c/)
- Checklist de segurança do Supabase: [bastion.tech/blog/supabase-security-best-practices](https://bastion.tech/blog/supabase-security-best-practices)
- Verificação aprofundada de 03 e 04/10/2026 (V1 a V36): fontes completas no **BRIEFING v2.2, §4.5**, entre elas
  [pnpm: segurança da cadeia](https://pnpm.io/supply-chain-security),
  [Next.js: CSP](https://nextjs.org/docs/app/guides/content-security-policy),
  [Supabase: compute e disco](https://supabase.com/docs/guides/platform/compute-and-disk),
  [Vercel: Spend Management](https://vercel.com/docs/spend-management) e
  [Resend: aquecimento de domínio](https://resend.com/docs/knowledge-base/warming-up).

## Manutenção

- Revisar as skills quando mudar a versão do Next.js/Supabase ou uma decisão do plano.
- Skill nova: pasta `.claude/skills/<nome>/SKILL.md`, com `name` e `description` (o que faz + quando usar) no
  topo, e menos de ~300 linhas; detalhes em arquivos de referência ao lado.
