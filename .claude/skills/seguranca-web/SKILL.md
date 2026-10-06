---
name: seguranca-web
description: Regras de segurança do app Vai de Baly (Next.js App Router + Supabase + Vercel). Use ao criar ou alterar Server Actions, Route Handlers, proxy.ts, autenticação, login por CPF, sessão e cookies, papéis do painel e MFA, cabeçalhos e CSP, segredos e variáveis de ambiente, chaves do Supabase, validação com Zod, rate limit, Turnstile, chamadas a APIs externas (BrasilAPI, ViaCEP, Resend), ou ao revisar segurança (OWASP, ASVS, XSS, CSRF, SSRF, IDOR, injection, race condition, fraude).
---

# Segurança web: Next.js + Supabase

**Modelo de ameaça.** Atacantes querem: (1) pontos e prêmios sem comprar (fraude, a ameaça mais provável);
(2) dados pessoais (CPF, e-mail, celular, endereço, fotos de cupom); (3) derrubar o site num pico de mídia.
O navegador é hostil: tudo que vem dele pode ser forjado, repetido ou enviado em paralelo.

Checklist completo por capítulo do OWASP ASVS 5.0 nível 2: [checklist-asvs.md](checklist-asvs.md).

## 1. Toda entrada no servidor segue 4 passos

Server Actions são **endpoints POST públicos**: qualquer um chama, com qualquer payload, sem passar pela tela.
Route Handlers idem. Middleware/`proxy.ts` e layouts **não** protegem nada sozinhos.

```ts
'use server'
export async function enviarCupom(input: unknown) {
  const parsed = EnviarCupomSchema.safeParse(input)        // 1. valida (Zod, .strict())
  if (!parsed.success) return { erro: 'dados_invalidos' }
  const user = await exigirParticipante()                  // 2. autentica (DAL)
  if (!(await permitir(`cupom:${user.id}`, 20, '1 hour')))  // 3. rate limit
    return { erro: 'muitas_tentativas' }
  return chamarRpc('submit_receipt', { ...parsed.data })   // 4. regra e autorização no banco
}
```

- **DAL** (`lib/server/dal.ts`, com `import 'server-only'` e `cache()` do React): `exigirParticipante()`,
  `exigirPapel('auditor' | 'logistica' | 'gestao')`. Todas as páginas, actions e handlers passam por ela.
- No servidor, autorize com `supabase.auth.getClaims()` ou `getUser()`. **Nunca com `getSession()`**: ela lê o cookie
  sem validar o token.
- `proxy.ts` (Next 16; antigo `middleware.ts`) serve só para renovar a sessão do Supabase e redirecionar por UX.
  A CVE-2025-29927 mostrou que confiar só no middleware abre o sistema.
- **Dono vem da sessão, nunca do payload.** Não aceite `user_id`, `pontos`, `preco`, `status` ou `custo` do cliente.
  O cliente manda só SKU + quantidade, a chave, o caminho da foto (validado contra a pasta do próprio usuário) e IDs
  que o banco confere contra `auth.uid()`.
- **Painel:** papel lido de `admin_roles` (nunca de `user_metadata`, que o usuário edita) e **MFA verificado em toda
  ação**: `aal === 'aal2'` nas claims. O host `admin.` é checado no servidor, não só no proxy.
- Respostas mínimas: devolva só o que a tela usa. Nunca a linha inteira do banco (vaza PII e campos internos).

## 2. Chaves e segredos

- Use as **chaves novas do Supabase**: `sb_publishable_…` (pode ir ao cliente) e `sb_secret_…` (só servidor).
  As legadas `anon`/`service_role` serão removidas no fim de 2026, no meio da campanha; o projeto novo já nasce sem
  elas e com JWT assimétrico (`getClaims()` valida localmente).
- **Chamadas ao Supabase Auth pelo servidor** (cadastro, login, código, recuperação): cliente com a chave secreta e o
  IP do participante no cabeçalho **`Sb-Forwarded-For`**, com "IP Address Forwarding" ligado em
  *Authentication → Rate Limits*. Sem isso, todos os participantes dividem o limite por IP dos servidores da Vercel.
- Cliente com chave secreta (ignora RLS) só em `lib/server/supabase-admin.ts` com `import 'server-only'`, e só para o
  que a RPC não faz: `auth.admin.*`, URLs assinadas do Storage, jobs. O padrão é o cliente com a sessão do usuário,
  para a RLS valer.
- `NEXT_PUBLIC_*` só para: URL do Supabase, chave publicável, *site key* do Turnstile, chave pública VAPID, DSN do Sentry.
- Segredos na Vercel (por ambiente) ou no Vault do Supabase. Chaves diferentes em produção, homologação e local.
  `.env*` no `.gitignore`; *secret scanning* do GitHub ligado.

## 3. Validação e injeção

- Schemas Zod em `lib/schemas/`, compartilhados cliente/servidor; **o servidor sempre revalida**. Objetos com
  `.strict()`. Limites explícitos: strings com `max`, quantidade 1–99, no máximo ~30 itens por cupom, chave
  `^[0-9]{6}[A-Z0-9]{12}[0-9]{26}$` + DV, CPF com DV, CEP `^\d{8}$`.
- Nada de SQL montado com string. No supabase-js, **nunca** interpole entrada do usuário em filtros
  `.or()`/`.filter()` (injeção de filtro do PostgREST); use `.eq()`, `.ilike()` com o valor como parâmetro.
- **Chave de acesso da NFC-e é alfanumérica** desde 01/07/2026: `^[0-9]{6}[A-Z0-9]{12}[0-9]{26}$` (letras só nas
  posições 7–18, do CNPJ) e DV módulo 11 com valor = ASCII − 48. Nunca valide com `^\d{44}$` (o protótipo faz isso).
- **URL do QR da NFC-e:** aceitar v1 (`chNFe=`), v2 (`p=<chave>|2|<amb>|…`) e v3 (`p=<chave>|3|<amb>[|…]`); extrair
  só a chave, a versão e o ambiente com parser estrito; recusar ambiente 2 (homologação) (V5).
- Saída: o React escapa texto. Proibido `dangerouslySetInnerHTML` com dado de usuário. Link vindo de dado externo só
  depois de validar `https:` e o domínio (ex.: URL do QR → só domínios `*.gov.br` de SEFAZ; senão, mostrar como texto).

## 4. Lógica de negócio e concorrência (onde a fraude acontece)

- Toda regra de limite (5 cupons/dia, saldo ≥ custo, estoque ≥ 1, cupom aprovado uma vez) é garantida **dentro da
  transação SQL** com trava (`FOR UPDATE`, advisory lock) **e** por constraint (`UNIQUE`, `CHECK`). Checar no app e
  depois gravar é *race condition*.
- Idempotência em toda ação que gasta ou credita: `idempotency_key` com `UNIQUE`.
- Transições de status só pelas funções, validando o estado de origem (`em_analise → aprovado`, nunca
  `reprovado → aprovado` sem regra).
- Detalhes e modelos SQL: skill `supabase-postgres`.

## 5. Autenticação

- **Turnstile validado sempre no nosso servidor** (`siteverify`, conferindo `success`, `hostname` e `action`) em
  cadastro, login, recuperação, envio de cupom e resgate, **antes** de chamar o Auth. Chamando o Auth com a chave
  secreta, não há garantia de que o Supabase confira o captcha (BRIEFING V8).
- **Chave de emergência `captcha_ativo`** (queda da Cloudflare, V28): desligada, a Server Action pula o Turnstile e
  aplica limites por IP e por conta mais rígidos. Ligar e desligar só pela gestão, com auditoria.
- Mensagens que não revelam se o e-mail ou CPF existe (cadastro, login, recuperação).
- Bloqueio de 15 min após 5 senhas erradas por conta, com e-mail de alerta; limite por IP generoso (operadoras
  móveis usam CGNAT: milhares de pessoas no mesmo IP).
- Senha: mínimo 8 caracteres com letras e números (protótipo) + proteção contra senhas vazadas do Supabase.
- Código OTP de 6 dígitos com validade de 10–15 min (o padrão do Supabase é 1 h). O limite de tentativas do Supabase é
  por IP; nós contamos **por e-mail**: 5 erros invalidam o código e exigem um novo (V26). Login por CPF: o servidor
  resolve o e-mail pelo `cpf_hash` e o erro é sempre genérico.
- Admin: convite, MFA TOTP obrigatório com **2 autenticadores por pessoa** (o Supabase não tem códigos de recuperação;
  reset só por outra pessoa da gestão, com auditoria, V21), sessão curta (re-login após ~8 h), papéis mínimos.

## 6. Sessão, cookies e CSRF

- **O `@supabase/ssr` grava o cookie de sessão com `httpOnly: false` e validade de 400 dias por padrão** (V6). Decisão
  do projeto: **sem cliente Supabase no navegador** para sessão; `createServerClient` com
  `cookieOptions: { httpOnly: true, secure: true, sameSite: 'lax' }` e validade curta no painel. Nenhum token em
  `localStorage` ou em `document.cookie`.
- **Cookie de aparelho** (sinal antifraude) criado **pelo servidor**, `HttpOnly`: cookies criados por JavaScript
  expiram em 7 dias no Safari (ITP, V35).
- **`proxy.ts` só onde precisa:** `matcher` restrito a `/app`, ao host `admin.` e às telas de login. Nunca em páginas
  públicas nem em `_next/static`, imagens e arquivos (V19).
- Server Actions: o Next compara `Origin` com `Host`. Mantenha `serverActions.allowedOrigins` vazio ou só com os
  subdomínios da campanha.
- Route Handlers que alteram dados: confira o `Origin` manualmente. Prefira Server Actions.
- Sem estado mutável em escopo de módulo no servidor (vaza dados entre requisições de usuários diferentes).

## 7. Cabeçalhos

Em `next.config` (`headers()`) e no `proxy.ts` (nonce, só nas rotas logadas):

| Cabeçalho | Valor |
|---|---|
| `Content-Security-Policy` | `default-src 'self'; script-src 'self' 'nonce-{n}' 'strict-dynamic'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://{projeto}.supabase.co; connect-src 'self' https://{projeto}.supabase.co https://viacep.com.br; frame-src https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; upgrade-insecure-requests` |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | `camera=(self), microphone=(), geolocation=(), payment=()` |
| `X-Frame-Options` | `DENY` |
| Admin | + `X-Robots-Tag: noindex`, `Cache-Control: private, no-store` |

- Tela de cupom: o leitor de QR em WebAssembly (`barcode-detector`) exige **`'wasm-unsafe-eval'`** em `script-src`
  só nessa rota, com o `.wasm` servido pelo nosso domínio (nunca de CDN).
- **Nonce obriga renderização dinâmica** e desliga ISR, PPR e cache de CDN (V7). Estratégia do projeto:
  - **páginas públicas estáticas:** CSP por hash com `experimental.sri` do Next (experimental: validar no D1). Se não
    funcionar, CSP sem nonce nessas páginas, que não têm dado de usuário, **nunca** com `script-src 'unsafe-inline'`
    na área logada;
  - **área do participante e painel** (dinâmicas de qualquer forma): nonce + `'strict-dynamic'`.
- iPhone antigo que bloqueie WebAssembly mesmo com `'wasm-unsafe-eval'`: a foto do QR vai ao servidor (V36). Nunca
  liberar `'unsafe-eval'` para contornar.
- Ajuste `connect-src` ao que realmente é chamado do navegador (Sentry via *tunnel* evita liberar domínio externo).
- `style-src 'unsafe-inline'` é risco aceito (estilos inline do React); scripts inline sem nonce, nunca.

## 8. Chamadas externas (SSRF)

- Só hosts fixos no código: BrasilAPI, ViaCEP, Turnstile, Resend, serviços de push. **Nunca** faça `fetch` de URL
  vinda do usuário (inclui a URL do QR: ela é guardada e mostrada, não buscada).
- Sempre `AbortSignal.timeout(3000)` e resposta validada com Zod (é dado não confiável).
- **BrasilAPI nunca no fluxo do participante:** limites não documentados e IPs compartilhados da Vercel podem ser
  bloqueados. Consulta por job em segundo plano, com ritmo controlado e cache em `stores` (V24).

- **SEFAZ (D29):** o certificado e-CNPJ A1 é o segredo mais sensível do projeto (identidade fiscal da Baly). Só dentro
  de `packages/core/sefaz`; cadeia ICP-Brasil oficial em `ca`; **nunca** `rejectUnauthorized: false`; nunca em log,
  erro, saída da CLI ou Sentry. Regras completas na skill `sefaz-nfce`.

## 8.1 Patches, firewall e contingência

- Correções de segurança de Next.js/React/supabase-js em até 48 h; **críticas (CVSS ≥ 9 ou exploradas) no mesmo dia**,
  via homologação. Referência: React2Shell (CVE-2025-55182), RCE sem login no Next 15/16, explorada em 48 h (V32).
- **Firewall da Vercel:** regras gerenciadas ligadas e *rate limit* por rota sensível (cadastro, login, cupom).
- **Registros de acesso (Marco Civil, V27):** toda requisição logada grava IP criptografado, data/hora UTC e fuso em
  `access_logs` (skill `lgpd-dados-pessoais`). IP só pelo cabeçalho da Vercel; a Vercel não informa a porta de origem.

## 9. Rate limits (Postgres)

| Ação | Limite inicial | Chave |
|---|---|---|
| Cadastro | 5/h | IP (hash) |
| Login | 5 falhas / 15 min | conta; + 50 / 15 min por IP |
| Reenvio de código | 1/min, 5/h | e-mail |
| Checar chave do cupom | 30/h | usuário |
| URL de upload da foto | 20/h | usuário |
| Envio de cupom | **5/dia (regra de negócio, exata, no banco)** | CPF |
| Resgate | 10/h | usuário |

IP: use o que a Vercel entrega (`x-real-ip` / `@vercel/functions`), nunca cabeçalho repassável pelo cliente.
**IP é sinal fraco** para antifraude e para bloqueio rígido: CGNAT das operadoras e iCloud Private Relay juntam
milhares de pessoas no mesmo IP (V25). Limites rígidos e sinais fortes ficam em conta, CPF, aparelho e endereço.

## 10. Erros e logs

- Usuário vê mensagem genérica + código de correlação. Detalhes vão ao Sentry com `sendDefaultPii: false` e
  `beforeSend` removendo PII.
- Nunca logar: CPF, e-mail, celular, endereço, chave de acesso completa, tokens, cookies, caminho de foto,
  URL assinada, chaves e certificados.
- Ações administrativas e de segurança vão para `audit_log` (só inserção).

## 11. Antes de concluir mudança sensível

- [ ] Os 4 passos (§1) em toda entrada nova.
- [ ] Teste de abuso: outro usuário, sem login, papel errado, payload extra, chamadas em paralelo.
- [ ] `supabase db lint` e Security Advisor sem alertas novos.
- [ ] Nenhum segredo ou PII novo em cliente, log ou resposta.
- [ ] Skill `revisao-de-codigo`.
