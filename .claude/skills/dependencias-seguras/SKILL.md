---
name: dependencias-seguras
description: Controle da cadeia de suprimentos do Vai de Baly: pacotes npm (pnpm 11) e GitHub Actions, contra slopsquatting, typosquatting, pacotes sequestrados e workflows comprometidos. Use antes de qualquer pnpm add/install, npx/pnpm dlx de pacote desconhecido, atualização de versão, resposta a alerta do Dependabot/pnpm audit, criação ou edição de workflow em .github/, ou quando um código sugerir importar uma biblioteca que ainda não está no package.json.
---

# Dependências e CI seguros

Base: BRIEFING v2.2, decisão D24 e achado V31.

**Por que importa:** entre 2025 e 2026 houve ataques reais à cadeia de pacotes. Em todos, quem atualizou na hora ou
deixou scripts de instalação rodarem foi atingido.
- o worm **Shai-Hulud** infectou centenas de pacotes npm via scripts `preinstall`;
- versões maliciosas do **Axios** foram publicadas com trojan via `postinstall` (mar/2026);
- as tags da GitHub Action do **Trivy** foram sequestradas (mar/2026).

Além disso, modelos de IA às vezes **inventam nomes de pacotes**, que atacantes registram (*slopsquatting*). O nosso
CI guarda as credenciais do banco. O padrão é **não adicionar** nada.

## 1. Antes de adicionar um pacote

1. **Precisa mesmo?** Plataforma (`Intl`, `crypto`, `fetch`, Web APIs), o que já está no projeto ou poucas linhas
   resolvem? Então não adicione.
2. **O nome existe e é o certo?** Repositório oficial linkado, autor esperado, downloads altos, histórico de versões.
   Desconfie de nomes parecidos com pacotes famosos, pacotes recém-criados e versões publicadas há poucas horas.
3. **Mantido e seguro?** Commits recentes, sem *advisory* aberto relevante, licença compatível (MIT, Apache-2.0, BSD, ISC).
4. **Precisa de script de instalação?** Se sim, justificar e incluir em `allowBuilds`.
5. **Peso** no bundle (se for para o cliente) e árvore de dependências.
6. **Pergunte ao usuário** antes de instalar qualquer pacote fora da lista base (§4), com nome, link e motivo.
7. **No sprint de 7 dias, só a frente A mexe no `package.json`** (as outras pedem a ela); `pnpm add` sempre pede a
   aprovação do responsável.

## 2. Configuração do gerenciador (pnpm 11)

- **pnpm 11** em todo o projeto (`packageManager` no `package.json`), com:
  - `minimumReleaseAge: 1440` (24 h; padrão do pnpm 11): versões recém-publicadas não são instaladas;
  - **scripts de instalação bloqueados**, exceto os listados em `allowBuilds` (ex.: a CLI `supabase` baixa binário
    no `postinstall`);
  - bloqueio de dependências exóticas (git/tarball) em subdependências.
- Versões exatas e `pnpm-lock.yaml` commitado; no CI, `pnpm install --frozen-lockfile`.
- `pnpm audit --prod` no CI (bloqueia alta/crítica); Dependabot agrupado e revisado semanalmente.
- Correções de segurança de Next.js/React/supabase-js são exceção à idade mínima: entram em até 48 h, críticas
  no mesmo dia, testadas antes no desenvolvimento (exceção pontual em `minimumReleaseAgeExclude`, removida no PR
  seguinte).
- Nunca rodar `pnpm dlx`/`npx` de pacote desconhecido nem script copiado da internet sem ler.

## 3. GitHub Actions

- **Toda Action fixada por SHA completo** (`uses: actions/checkout@<sha de 40 caracteres> # v4.x`), nunca por tag.
- `permissions:` no topo de cada workflow com `contents: read`; permissões extras só no job que precisa.
- Segredos (banco, Supabase, Vercel) **só nos jobs que os usam**; nada de `secrets: inherit` geral.
- **CODEOWNERS** exigindo revisão para qualquer mudança em `.github/` e nos scripts de CI.
- Workflows de `pull_request` de forks sem acesso a segredos; nunca `pull_request_target` com checkout do código do PR.
- OIDC em vez de chave de longa duração onde o provedor suportar.
- `pg_dump` e a cópia das fotos rodam em jobs isolados, com credenciais próprias e de menor privilégio possível.

## 4. Lista base aprovada (BRIEFING §3.2)

`next`, `react`, `react-dom`, `typescript`, `@supabase/supabase-js`, `@supabase/ssr`, `zod`, `react-hook-form`,
`@hookform/resolvers`, `tailwindcss`, `barcode-detector` (só no front: leitor de QR no navegador do participante e
na foto, na tela do auditor; usa o `zxing-wasm` por baixo, com o `.wasm` servido pelo nosso domínio), `web-push`,
`resend` (só se algum e-mail sair pelo nosso código: os códigos vão pelo SMTP do Auth, configurado só com DNS, S10),
`@sentry/nextjs`, `server-only`, `vitest`,
`@playwright/test`, `eslint`, `typescript-eslint` e `@types/node` (aprovados pelo responsável em 06/10/2026, só
desenvolvimento), `postgres` (driver do executor de pgTAP da CLI; aprovado em 06/10/2026, só em `apps/cli`, nunca no
site), `prettier`, CLI `supabase`, `k6` (binário, fora do npm). Componentes shadcn/ui são código
copiado para o repositório (revisar como código nosso).

**Versões travadas na campanha:** Next.js 16.x, React 19, **Node 24** (`engines`), pnpm 11, supabase-js 2.x.
**Não usar:** `@zxing/browser`/`@zxing/library` (em manutenção), `jsQR` (sem manutenção), Node 20 ou 22, npm/yarn no
lugar do pnpm. **`sharp` e `zxing-wasm` deixaram de ser usados no servidor** (DECISOES-DIA-0 S1 e S2: a foto é
tratada em TypeScript puro e o QR da foto não é lido no servidor); o `zxing-wasm` só entra no front, como dependência
do `barcode-detector`.

Qualquer coisa fora desta lista passa pelo §1 e pela aprovação do usuário.
