# Arquitetura do apps/web (Next.js 16) — plano aprovado pelo coordenador em 04/11/2026

Fonte: agente de arquitetura (Plan), revisado pelo coordenador. Relatórios irmãos na mesma pasta:
`analise-front.md` (front do colega) e `regulamento-x-backend.md` (regulamento oficial × backend).

## Decisões do coordenador (técnicas)
- **Sem camada de mock**: `lib/servicos/` chama `@baly/core` direto no servidor; tipos vêm do core.
- **Sem Tailwind**: CSS puro com tokens (o CSS do colega é puro; Tailwind traz binários nativos). Divergência do
  stack registrada.
- **CSP das páginas públicas estáticas**: fixa no `headers()` do next.config, `script-src 'self' 'unsafe-inline'
  https://challenges.cloudflare.com` (o Next precisa de inline no RSC estático), resto estrito; nenhuma dessas páginas
  mostra conteúdo de usuário. `/app` e `/admin`: nonce pelo `proxy.ts` (render dinâmico).
- **Renovação de sessão**: serviço novo `conta.renovar` em `packages/core/src/conta/` (servicoPublico com
  `{refresh_token}`, `auth.refreshSession` com a chave secreta e `Sb-Forwarded-For` do IpConfiavel, token novo
  verificado; revogada → `sessao_encerrada`; 5xx → `servico_pausado`), com testes.
- **Fontes**: as do colega (Montserrat 400/600, Fira Sans 600, Fira Sans Extra Condensed 900, woff2 OFL) via
  `next/font/local` — não Poppins.

## 1. Estrutura (pacote `@baly/web`, sem `src/`)
```
proxy.ts                matcher ['/app/:path*','/admin/:path*']: renova a sessão, CSP com nonce, no-store
app/layout.tsx          html pt-BR, next/font/local · not-found · global-error
app/(site)/             ESTÁTICAS: page (/) · regulamento · premios · cadastro · verificar · entrar · recuperar-senha
app/app/                DINÂMICAS: layout (resumo) · page (cartela) · cupom · cupom/reenviar/[protocolo] · premios · historico · perfil · termos
app/admin/(acesso)/     entrar · mfa · convite (dinâmicas por causa do nonce)
app/admin/(painel)/     layout (eu ∥ fila) · page · moderacao[/id] · resgates[/id] · estoque · catalogo · auditoria · usuarios · lgpd
lib/servicos/**         'server-only': nucleo.ts · contexto.ts · cookies.ts · sessao.ts · chamar.ts · publico.ts · borda.ts · limpar.ts
lib/acoes/*.ts          um 'use server' por área: conta, cupom, avisos, resgate, perfil, equipe, moderacao, logistica, gestao
lib/dados/              cache() do React: participante.ts, equipe.ts
lib/{validacao,formatos,cupom,qr,cartela,equipe,moderacao}, lib/mensagens.ts (reexporta @baly/core/mensagens)
components/{ui,site,app,cupom,premios,painel,moderacao,seguranca}
public/img (assets do colega, revisados) · public/fonts
```
- **Nenhum Route Handler de escrita.** Toda escrita é Server Action em `lib/acoes/`, que monta a entrada campo a campo
  (nunca repassa o objeto do cliente) e chama `lib/servicos`.
- Página pública que saia dinâmica (ƒ) no build é bug.

**Contrato interno de `lib/servicos` (frente base):**
- `publico()`: leituras públicas com contexto do servidor, sem `cookies()`/`headers()`.
- `anonimo()`: contexto da requisição, para as ações de login/cadastro.
- `participante()` e `equipe()`: devolvem `chamar(servico, entrada)` tipado pelo `Servico<S, E>` do core, com o token
  do cookie da área e o contexto da requisição.
- `nucleo()`: `deps`, `cupom` (`criarServicosDoCupom`), `moderacao`, `cep`, criados uma vez por instância.
- `gravarSessao(area, s)`, `apagarSessao(area)`, `{gravar,ler,apagar}TokenCadastro()`.
- `limpar(valor)`: segunda barreira que tira `sessao`, `token_cadastro`, `access_token`, `refresh_token`, JWT de
  qualquer saída (o `qr_svg` passa só na ação do MFA).
- Resultado para o cliente sempre `{ok:true, dados} | {ok:false, erro, mensagem, campos?, aguarde_s?}` com a
  mensagem de `@baly/core/mensagens`.

## 2. Sessão
- Cookies só do servidor: participante `__Host-baly_s` (access) e `__Host-baly_r` (refresh), HttpOnly, Secure,
  SameSite=Lax, Path=/, Max-Age 30 d; equipe `__Host-baly_eq_s`/`__Host-baly_eq_r`, SameSite=Strict, Max-Age 8 h (o
  banco confere as 8 h); cadastro `__Host-baly_cad` (token_cadastro, até expira_em); aparelho `__Host-baly_ap` (UUID,
  180 d); marcador `__Host-baly_m=1` (único legível por JS, sem dado). Fora da Vercel (http://localhost): sem prefixo
  `__Host-` e `secure: false`.
- `/app` só lê os cookies do participante; `/admin` só os da equipe. Sair de um não derruba o outro.
- Renovação no `proxy.ts` (runtime Node): lê o `exp` do JWT sem verificar só para decidir; < 120 s → `conta.renovar`;
  grava os cookies novos na requisição (`request.cookies.set` + `NextResponse.next({ request })`) e na resposta;
  falhou → apaga os cookies e redireciona **só GET** para `/entrar` ou `/admin/entrar` (POST passa e a ação devolve
  `nao_autenticado`). O proxy não autoriza nada: quem confere é o serviço. `refresh_token_reuse_interval = 10`.
- Cliente nunca manda `user_id`. Sair: `conta.sair` e apagar cookies em qualquer resultado.

## 3. Contexto e lint
- IP: `criarIpConfiavel(x-real-ip)` só com `process.env.VERCEL === '1'`; fora, `127.0.0.1`; inválido falha fechado.
  `X-Forwarded-For` nunca é lido. user_agent cortado em 200. aparelho: cookie UUID ou null.
- `apps/web/eslint.config.js` próprio (o ESLint 10 usa a config mais próxima): strictTypeChecked +
  stylisticTypeChecked; `@typescript-eslint/no-restricted-imports` (allowTypeImports) proibindo os módulos de servidor
  do core (`db`, `nucleo`, `adaptador`, `config`, `conta`, `cupom`, `leituras`, `admin`, `moderacao`, `resgate`,
  `painel`, `endereco`, `cripto`, `foto`, `catalogo`, `diagnostico`, `**/core/src/**`) e `@supabase/*` fora de
  `lib/servicos/**` e `lib/acoes/**`/`lib/dados/**` (que só importam `lib/servicos`); liberados: `@baly/core/mensagens`,
  `@baly/core/nfce`, `*/esquemas`; repetir FORJAR_IP, FORJAR_SESSAO, GENERATE_LINK; proibir `dangerouslySetInnerHTML`,
  `localStorage`/`sessionStorage`/`document.cookie` (exceção por arquivo), `no-console`.
- `import 'server-only'` na 1ª linha de todo `lib/servicos/*`, `lib/dados/*` (fecha a P-155 no web).

## 4. CSRF, CSP, Turnstile
- Server Actions: POST + Origin conferido pelo Next; `allowedOrigins` vazio.
- CSP `/app` e `/admin` (nonce): `script-src 'self' 'nonce-…' 'strict-dynamic' https://challenges.cloudflare.com`;
  `style-src 'self' 'unsafe-inline'`; `img-src 'self' data: blob: https://<ref>.supabase.co`; `connect-src 'self'
  https://<ref>.supabase.co`; `frame-src https://challenges.cloudflare.com`; `frame-ancestors 'none'`; `object-src
  'none'`; `base-uri 'none'`; `form-action 'self'`. Layouts com `await connection()`.
- `/img/:path*`: `default-src 'none'; style-src 'unsafe-inline'; sandbox`.
- Globais: HSTS, nosniff, X-Frame-Options DENY, COOP, Referrer-Policy strict-origin-when-cross-origin (painel:
  no-referrer + X-Robots-Tag noindex), Permissions-Policy camera=(self), microphone=(), geolocation=(), payment=().
- Turnstile: componente com `next/script` só nas ações que o exigem; dev: site key de teste `1x00000000000000000000AA`.

## 5. Fluxos (resumo)
- Cadastro: ação → `conta.criar` → cookie `__Host-baly_cad` → `/verificar` → `conta.confirmar` (cookie) → sessão.
  No dev não há e-mail: cadastrar pela tela, rodar `pnpm cli conta confirmar --email <e> --codigo-dev` e entrar
  (`generateLink` continua só em `apps/cli/src/dev/`).
- Cupom: QR com `BarcodeDetector` nativo (pacote `barcode-detector` pode cair; "digitar a chave" sempre existe);
  `lerQr` de `@baly/core/nfce` no aparelho, só a chave vai ao servidor; `cupom.pedirUpload` (Turnstile) → foto
  comprimida no `canvas` (JPEG, lado ≤ 2000 px, ≤ max_bytes) → **PUT direto do navegador** na `url_upload`
  (`credentials:'omit'`, `x-upsert:false`; testar se o gateway pede `apikey`) → `processarFoto` → `enviarCupom` com
  `idem` → `revalidatePath('/app','layout')`.
- Painel: `/admin/entrar` senha + Turnstile (aal1) → TOTP (aal2) → `equipe.eu` → telas do papel; `cadastrar_totp` →
  `/admin/mfa` com o `qr_svg` mostrado uma vez; convite; moderação com a foto pela URL de 60 s direto no
  `<img referrerPolicy="no-referrer">` (sem next/image).

## 6. Dependências (conferidas em 04/11; 14 dias = 21/10)
| Pacote | Versão | Nota |
|---|---|---|
| next | 16.4.2 (15/10) | 16.4.0 tem RCE; 16.4.1+ corrige. Opcional sharp → `ignoredOptionalDependencies: [sharp]` no pnpm-workspace + `images.unoptimized: true`, sem next/image; `/_next/image` deve dar 404. |
| react, react-dom | 19.3.1 (14/10) | |
| @types/react, @types/react-dom | 19.3.0 | |
| barcode-detector | 3.2.3 (19/10) | opcional; pode cair |
| @playwright/test | 1.64.1 | opcional; `channel: 'chrome'` |
Mesmas versões da raiz para typescript 6.0.3, @types/node 24.19.1, eslint 10.12.0, typescript-eslint 8.71.1, vitest
5.0.3. Fora: Tailwind, eslint-config-next, eslint-plugin-react-hooks, server-only (vem com o Next).
next.config.ts: poweredByHeader false, reactStrictMode, transpilePackages ['@baly/core'], images.unoptimized, headers().
Vercel: `vercel.json` `{"regions":["gru1"]}`, Root Directory `apps/web`.

## 7. Testes
Vitest (`apps/web/vitest.config.ts`, alias `server-only` → stub): opções de cookie, contexto (XFF ignorado,
x-real-ip só na Vercel), borda (limiar, propagação, GET redireciona/POST passa), `limpar`, ações com `vi.mock` dos
serviços (entrada campo a campo; nada de sessão na saída), funções puras (QR v1/v2/v3, máscaras). Playwright pode cair.

## 8. Frentes
| Frente | Posse | Depende |
|---|---|---|
| base | configs do apps/web, `proxy.ts`, `lib/servicos/**`, `app/layout`, `global-error`, `not-found`, `components/{ui,seguranca}`, `lib/{mensagens,estado}`, CSS de tokens e fontes, `public/fonts`, `public/img`; no core, `conta.renovar`; raiz: pnpm-workspace, lockfile, .gitignore | nada |
| site | `app/(site)/**`, `components/site/**`, `lib/acoes/conta.ts`, `lib/{validacao,formatos}/**` | base |
| participante | `app/app/**`, `components/{app,cupom,premios}/**`, `lib/acoes/{cupom,avisos,resgate,perfil}.ts`, `lib/{dados/participante,cupom,qr,cartela}` | base |
| painel | `app/admin/**`, `components/{painel,moderacao}/**`, `lib/acoes/{equipe,moderacao,logistica,gestao}.ts`, `lib/{dados/equipe,equipe,moderacao}` | base |
Pode cair: sino, animações, ajuda visual do QR na moderação, câmera ao vivo, catálogo/prêmios do painel, usuários,
LGPD, auditoria, dashboard além dos KPIs. **Nunca caem**: testes, CSP, cookies, lint, server-only.
