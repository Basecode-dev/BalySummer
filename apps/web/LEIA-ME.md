# `@baly/web`: o site do Vai de Baly (Next.js 16)

Base da integração do front com o backend (frente base, 04/11/2026). Plano: `arquitetura-web.md` (aprovado pelo
coordenador); regras: `CLAUDE.md` da raiz, `specs/GUIA-FRONT-PARA-IA.md` e `specs/CONTRATO-TELAS.md`.

## Subir no desenvolvimento

O Next não lê o `.env.local` da raiz, e nada de segredo é copiado para cá: o `scripts/dev.ts` lê o arquivo de
`BALY_ENV_FILE` (ou o `.env.local` da raiz) e passa ao processo do Next **só o que está na lista de permissão** de
`scripts/ambiente.ts` (as variáveis que o servidor do site lê, mais o mínimo do sistema: `PATH`, `SystemRoot`, pasta
temporária…); senha do banco, token de gestão, tokens de outras ferramentas e `NEXT_PUBLIC_*` desconhecidas ficam de
fora. Nunca imprime valor e **recusa qualquer projeto que não seja o de desenvolvimento** (ou a pilha local do CI,
`BALY_MODO=local`). Variável nova que o servidor do site precise ler entra em `VARIAVEIS_DO_SITE`. Sem
`NEXT_PUBLIC_TURNSTILE_SITE_KEY`, usa a chave pública de teste da Cloudflare (`1x00000000000000000000AA`). O servidor ouve só `127.0.0.1` (passe `--hostname` para mudar).

```powershell
$env:BALY_ENV_FILE = 'C:\caminho\absoluto\.env.local'
pnpm --filter @baly/web dev            # http://127.0.0.1:3000 (outra porta: ... dev --port 3917)
pnpm --filter @baly/web build:dev      # build com as variáveis do dev
pnpm --filter @baly/web start          # depois do build:dev
```

Conta de teste para entrar: cadastre pela tela (ou `pnpm cli conta criar --persona --aceite-termos`) e confirme com
`pnpm cli conta confirmar --codigo-dev` (no dev não há e-mail; o `generateLink` continua só em `apps/cli/src/dev/`).

Da raiz, `pnpm typecheck`, `pnpm lint`, `pnpm format:check` e `pnpm test` já cobrem o `apps/web` (o `typecheck` e o
`test` da raiz chamam os deste pacote; o lint usa o `apps/web/eslint.config.js`, o mais próximo de cada arquivo).

**Vercel:** Root Directory `apps/web`, região `gru1` (`vercel.json`), build `next build`. Variáveis só de servidor
(nunca `NEXT_PUBLIC_`): `SUPABASE_PROJECT_REF`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`,
`APP_ENCRYPTION_KEY`, `CPF_HMAC_PEPPER`, `TURNSTILE_SECRET_KEY`, `SIGNALS_HMAC_KEY`, `TURNSTILE_HOSTNAMES`,
`CRON_SECRET` (≥ 32 caracteres, ex.: `openssl rand -hex 32`; a Vercel o manda às rotas de cron), e as dos e-mails da
fila (desde a S-12, o do brinde não entregue e os do atendimento LGPD), com os **mesmos nomes e valores do SMTP do Auth** (`supabase/config.toml`,
[auth.email.smtp]; porta 587, STARTTLS obrigatório): `SMTP_PROVEDOR` (`google` ou `resend`, desde 09/11; vazia =
`resend`), as da Resend `SMTP_USER` (sempre `resend`), `SMTP_PASS` (chave só de envio, `re_…`) e `SMTP_ADMIN_EMAIL`,
as do Google `SMTP_HOST_GOOGLE`, `SMTP_USER_GOOGLE`, `SMTP_PASS_GOOGLE` (senha de app) e `SMTP_ADMIN_EMAIL_GOOGLE`,
e o nome comum `SMTP_SENDER_NAME` (como alternar: `specs/PRODUCAO.md` (a)5C);
públicas:
`NEXT_PUBLIC_TURNSTILE_SITE_KEY` (a real); e `NEXT_TELEMETRY_DISABLED=1`.

**Cron (P-137, `vercel.json`):** `GET /api/cron/limpar-fotos` a cada 15 min (originais do `cupons-upload` 3 h depois
da emissão e fotos órfãs 25 h depois, até 1.000 por execução) e `GET /api/cron/limpar-pendentes` a cada 30 min
(cadastros não confirmados há mais de 24 h, até 100 por execução) e `GET /api/cron/enviar-emails` a cada 5 min (a fila
`private.email_saida`: o do brinde não entregue e os do atendimento LGPD, até 20 por execução: no máximo ~5.800 por dia, que contam
no limite do serviço escolhido junto com os códigos do Auth, P-214; sem as `SMTP_*` do serviço, responde
`situacao: smtp_nao_configurado` e a fila fica como está; com alguma faltando, 500 e só os nomes no registro). Só com `Authorization: Bearer <CRON_SECRET>`
(conferido em tempo constante); sem o segredo, 503 (nada roda); resposta só com contagens. O Vercel Cron só chama o
deploy de produção. No dev, sem `CRON_SECRET` no arquivo de ambiente as rotas respondem 503; com ele, chamar a rota
**apaga de verdade** no projeto de desenvolvimento (o mesmo que `pnpm cli job … --confirmar`). As `SMTP_*` não entram
no dev (fora da lista de `scripts/ambiente.ts`): lá a rota de e-mail só responde `smtp_nao_configurado`; para ver a
fila, `pnpm cli job emails` (só contagens) e `pnpm cli job emails --enviar-fake` (transporte falso, nada sai).

## Estrutura

```
proxy.ts                 só /app e /admin: CSP com nonce, renovação da sessão (conta.renovar), GET sem sessão → login
next.config.ts           CSP fixa das páginas públicas, cabeçalhos globais, /img sem script, images.unoptimized
app/layout.tsx           pt-BR, fontes (app/fontes.css: @font-face com os nomes do colega), "Pular para o conteúdo"; tokens.css; not-found; global-error
app/(site)/              início, regulamento e prêmios, com o cabeçalho e o rodapé do colega (components/site/paginas.module.css)
app/(acesso)/            cadastro, verificar, entrar e recuperar-senha: a tela dividida do colega, sem o cabeçalho do site
app/app/page.tsx         /app (placeholder dinâmico; a frente participante substitui)
app/admin/(painel)/page.tsx  /admin (placeholder dinâmico; a frente painel substitui)
app/api/cron/*/route.ts  só do Vercel Cron (limpar-fotos, limpar-pendentes, enviar-emails): Bearer CRON_SECRET → lib/servicos/cron.ts
lib/servicos/**          a porta para o @baly/core (server-only): ver o contrato abaixo
lib/dados/{participante,equipe}.ts   sementes com cache() do React (lerResumo, lerEu); cada frente acrescenta as suas
lib/cabecalhos.ts        CSPs e cabeçalhos (puro: o next.config e a borda montam daqui)
lib/mensagens.ts         reexporta @baly/core/mensagens + rótulos só do front (um bloco por frente)
lib/estado.ts            passagem entre páginas em memória do cliente (client-only): guardar / tomar / espiar
lib/marcador.ts          nome do cookie marcador sem dado (o único legível por JS) e temMarcador(document.cookie)
components/ui/           Botao, LinkBotao, Campo, Alerta, Carregando (CSS Module com os tokens)
components/seguranca/Turnstile.tsx   widget com next/script, só na página que o usa (prop nonce em /app e /admin)
public/fonts, public/img fontes OFL e artes do colega (SVGs conferidos: sem script, on*, foreignObject nem link externo)
scripts/dev.ts           dev | build | start | typegen com o ambiente do dev
```

Fora daqui (decisão do coordenador): sem Tailwind (CSS puro com tokens), sem `sharp` (`ignoredOptionalDependencies`),
sem `next/image` para foto de cupom, nenhum pacote além de `next`, `react` e `react-dom` (o `nodemailer` do e-mail do
resgate é dependência do `@baly/core`, carregado só por `@baly/core/email/smtp` no job do cron).

## Contrato de `lib/servicos` (para as frentes site, participante e painel)

Tudo `server-only` (o build falha se um Client Component importar). Importe de `@/lib/servicos`.

```ts
// Chamadores: o serviço é o do @baly/core; a entrada é montada campo a campo (nunca { ...dadosDoCliente }).
participante(): Promise<Chamador>      // token do cookie do participante + contexto da requisição
equipe(): Promise<Chamador>            // token do cookie da equipe (nunca o do participante)
anonimo(): Promise<ChamadorPublico>    // ações sem usuário (criar, confirmar, entrar, recuperar, admin entrar…); cria o cookie do aparelho
publico(): Publico                     // páginas estáticas: { chamar, leituras: { catalogo, regras, premios } }, sem cookies()/headers()
nucleo(): Nucleo                       // { env, deps, cupom, moderacao, cep, publicas }, uma vez por instância

interface Chamador       { chamar<S, C>(servico: Servico<S, C>, entrada: unknown): Promise<Resposta<S, C>> }
interface ChamadorPublico { chamar<S, C>(servico: ServicoPublico<S, C>, entrada: unknown): Promise<Resposta<S, C>> }

type Resposta<T, C> =
  | { ok: true; dados: T }
  | { ok: false; erro: C | CodigoComum; mensagem: string;          // texto de @baly/core/mensagens ({s} já preenchido)
      campos?: Record<string, { erro: CodigoErro; mensagem: string }>; aguarde_s?: number }

// Sessão (só em Server Action ou Route Handler: o Next não deixa gravar cookie num Server Component)
gravarSessao(area: 'participante' | 'equipe', sessao: SessaoDoAuth): Promise<void>
apagarSessao(area): Promise<void>                       // sair de uma área não derruba a outra
gravarTokenCadastro(token, expiraEm) / lerTokenCadastro() / apagarTokenCadastro()
garantirAparelho(): Promise<string | null>

limpar(valor, { manter?: ['qr_svg'] }): Limpo<T>        // SEMPRE no retorno de toda Server Action
exigirSessao(resposta, area): Resposta                  // Server Component: erro de sessão → redirect('/entrar' | '/admin/entrar')
lerNonce(): Promise<string | undefined>                 // para <Turnstile nonce> em /app e /admin
```

Exemplos:

```ts
// lib/acoes/conta.ts ('use server'): entrar
const r = await (await anonimo()).chamar(conta.entrar, { email: texto(form, 'email'), senha: texto(form, 'senha'), turnstile: texto(form, 'cf-turnstile-response') })
if (r.ok) await gravarSessao('participante', r.dados.sessao)
return limpar(r)                       // a sessão nunca volta ao cliente

// lib/acoes/cupom.ts: serviços com Storage vêm do núcleo
const r = await (await participante()).chamar(nucleo().cupom.pedirUpload, { turnstile })

// página estática
const { chamar, leituras } = publico()
const [catalogo, regras] = await Promise.all([chamar(leituras.catalogo, {}), chamar(leituras.regras, {})])
```

### Cookies (§2 do plano)

| Cookie (na Vercel) | Fora da Vercel | Conteúdo | Opções |
|---|---|---|---|
| `__Host-baly_s` / `__Host-baly_r` | `baly_s` / `baly_r` | access / refresh do participante | HttpOnly, Lax, 30 dias |
| `__Host-baly_eq_s` / `__Host-baly_eq_r` | `baly_eq_s` / `baly_eq_r` | access / refresh da equipe | HttpOnly, **Strict**, 8 h (o banco confere as 8 h) |
| `__Host-baly_cad` | `baly_cad` | token do cadastro | HttpOnly, Lax, até o `expira_em` |
| `__Host-baly_ap` | `baly_ap` | aparelho (UUID) | HttpOnly, Lax, 180 dias |
| `__Host-baly_m` | `baly_m` | `1` (marcador sem dado) | **legível por JS**, Lax, 30 dias |

Na Vercel, Secure e prefixo `__Host-`; em `http://localhost`, sem os dois (o navegador recusaria).

### Contexto e borda

- IP: `x-real-ip` **só** com `VERCEL=1` (a plataforma sobrescreve); fora, `127.0.0.1`; `X-Forwarded-For` nunca. Na
  Vercel sem `x-real-ip` válido, a chamada responde `erro_interno` (falha fechado). User-agent cortado em 200.
- A borda renova quando faltam menos de 120 s para o `exp` do access token (lido sem verificar); recusa definitiva
  (`sessao_encerrada`) apaga os cookies da área e manda **só GET** ao login; falha passageira deixa tudo como está.
  `/admin/entrar`, `/admin/mfa` e `/admin/convite` nunca são redirecionadas. `'wasm-unsafe-eval'` só em
  `/app/cupom`, `/app/cupom/reenviar/[protocolo]` e `/admin/moderacao/[id]`.

## Lint (o que barra)

`@supabase/*` em qualquer lugar; infraestrutura do core (`db`, `nucleo`, `adaptador`, `config`, `cripto`, `foto`,
`diagnostico`) fora de `lib/servicos`; serviços do core (`conta`, `cupom`, `leituras`, `admin`, `moderacao`,
`resgate`, `painel`, `endereco`, `catalogo`) fora de `lib/servicos`, `lib/acoes` e `lib/dados` (tipos podem ir a
qualquer lugar); caminho relativo para `packages/core`; `*/sintetico` fora dos testes; `dangerouslySetInnerHTML`;
`localStorage`, `sessionStorage` e `document.cookie` (exceções por arquivo do guia: `lib/cartela/ultimoVisto.ts` e
`components/site/MenuSessao.tsx`); `console`; `eval`; `runtime = 'edge'`; `as IpConfiavel`, `as SessaoVerificada` e
`generateLink`. Os testes em `test/lint.test.ts` rodam essas regras de verdade.
