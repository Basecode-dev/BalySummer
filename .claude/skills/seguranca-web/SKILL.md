---
name: seguranca-web
description: Regras de segurança do Vai de Baly (serviços em packages/core + Supabase; depois Next.js App Router + Vercel). Use ao criar ou alterar serviços, autenticação (cadastro, login por e-mail e senha, código de 10 dígitos, recuperação), Turnstile, IP confiável (IpConfiavel, Sb-Forwarded-For), sessão e cookies, papéis da equipe e MFA, página oficial da nota (consulta_uf), segredos e variáveis de ambiente, chaves do Supabase, validação com Zod, rate limit, chamadas a APIs externas (ViaCEP, BrasilAPI, e-mail), Server Actions, Route Handlers, proxy.ts, cabeçalhos e CSP, ou ao revisar segurança (OWASP, ASVS, XSS, CSRF, SSRF, IDOR, injection, race condition, fraude).
---

# Segurança: serviços + Supabase (depois Next.js + Vercel)

**Modelo de ameaça.** Atacantes querem: (1) pontos e prêmios sem comprar (fraude, a ameaça mais provável);
(2) dados pessoais (CPF, e-mail, celular, endereço, fotos de cupom); (3) derrubar o site num pico de mídia. Também:
auditor desonesto (aprovar comparsa, colher dados) e quem chama a API do Supabase direto. **Tudo o que o Supabase
expõe (`/auth/v1`, `/rest/v1/rpc`, `/storage/v1`, `/graphql/v1`) é público** (D36): a segurança não depende de a
chave publicável ficar secreta.

Checklist completo por capítulo do OWASP ASVS 5.0 nível 2: [checklist-asvs.md](checklist-asvs.md).

## 1. Toda entrada passa pelo serviço, na mesma ordem

Na semana, quem chama é a CLI; na etapa das telas, Server Actions e Route Handlers (endpoints POST públicos: qualquer
um chama, com qualquer payload). **Os dois são só adaptadores**: a regra fica no serviço de `packages/core`.

```
Zod (.strict()) → Turnstile → SessaoVerificada → papel → limite (rate_hit_srv) → função SQL de service_role → erro mapeado
```

- **Toda escrita passa pelo servidor (D34).** A CLI (e depois a tela) entra com a sessão real do usuário; o serviço
  confere a sessão, e só ele usa a chave secreta. A função SQL recebe `p_user_id` + `p_session_id` e confere de novo
  no banco (`private.sessao_valida`, `private.papel`). Leitura: cliente com o JWT do usuário (`dbUsuario`) e RLS.
- `SessaoVerificada` só nasce de `getClaims()` verificado (traz o `session_id`). **Nunca `getSession()`**: ela lê o
  cookie sem validar o token. Nenhuma função recebe `userId: string` solto (um bug que trocasse o id seria IDOR).
- **Dono vem da sessão, nunca do payload.** O cliente manda só SKU + quantidade, a chave e IDs que o banco confere
  contra o `p_user_id` da sessão. Nunca `user_id`, pontos, preço, status, custo, URL ou caminho de foto.
- **Equipe:** papel de `admin_roles` (nunca `user_metadata`, que o usuário edita), conferido no banco por
  `private.papel` (papel + sessão `aal2` + TOTP recente + sessão de no máximo 8 h). Papéis: auditor (todos do mesmo
  nível, sem sênior), logística, gestão e leitura; a gestão não audita.
- Respostas mínimas: devolva só o que a tela usa. Nunca a linha inteira do banco (vaza PII e campos internos). Para a
  equipe, saída mascarada: nada de `*_enc`, caminho de foto nem URL crua.
- Na etapa das telas: DAL (`server-only`, `cache()` do React) com `exigirParticipante()` e `exigirPapel(…)`;
  `proxy.ts` serve só para renovar a sessão e redirecionar por UX (a CVE-2025-29927 mostrou que confiar só no
  middleware abre o sistema); o host do painel é checado no servidor.

## 2. Chaves e segredos

- **Chaves novas do Supabase**: `sb_publishable_…` (pode ir ao cliente) e `sb_secret_…` (só servidor). As legadas
  `anon`/`service_role` estão desligadas e o segredo JWT legado é revogado (token HS256 → 401).
- **Três clientes** em `packages/core/src/db/`: `authSessao` (chave secreta + `Sb-Forwarded-For`, só para o Auth),
  `dbUsuario` (publicável + JWT, leituras) e `dbAdmin` (chave secreta: funções `service_role` e Storage). O `dbAdmin`
  é *server-only* e o lint proíbe importá-lo fora do servidor.
- **`generateLink` só em `apps/cli/src/dev/`** (o lint proíbe em `packages/core`): o tipo *recovery* entregaria
  qualquer conta e o *magiclink* cria usuário. O comando recusa qualquer projeto que não seja o `BalySummer`.
- **Dev:** credenciais num único arquivo fora do repositório (`BALY_ENV_FILE`), nunca abertas nem impressas pelo
  agente; só dados sintéticos. **Produção:** projeto novo (D37), segredos direto nas variáveis *sensitive* da Vercel,
  no environment do GitHub e no gerenciador de senhas; **nunca nesta máquina**.
- `TURNSTILE_SECRET_KEY` e `SIGNALS_HMAC_KEY` só por variável de ambiente; nunca literal no `config.toml`.
- `NEXT_PUBLIC_*` (etapa das telas) só para: URL do Supabase, chave publicável, *site key* do Turnstile, chave pública
  VAPID, DSN do Sentry. `.env*` no `.gitignore`; *secret scanning* ligado.

## 3. Validação e injeção

- Schemas Zod no serviço; **o servidor sempre revalida**. Objetos com `.strict()`. Limites explícitos: strings com
  `max`, quantidade 1–99, no máximo ~30 itens por cupom, CPF com DV, CEP `^\d{8}$`.
- Nada de SQL montado com string. No supabase-js, **nunca** interpole entrada do usuário em filtros
  `.or()`/`.filter()` (injeção de filtro do PostgREST); use `.eq()`, `.ilike()` com o valor como parâmetro.
- **Chave de acesso da NFC-e é alfanumérica** desde 01/07/2026: `^[0-9]{6}[A-Z0-9]{12}[0-9]{26}$` (letras só nas
  posições 7–18, do CNPJ) e DV módulo 11 com valor = ASCII − 48. Validar também o DV do CNPJ, `tpEmis`, mês dentro do
  período e não futuro, número > 0 e modelo 65. Nunca valide com `^\d{44}$` (o protótipo faz isso).
- **Texto do QR da NFC-e:** aceitar v1 (`chNFe=`), v2 (`p=<chave>|2|<amb>|…`) e v3 (`p=<chave>|3|<amb>[|…]`); extrair
  só a chave, a versão e o ambiente com parser estrito; recusar ambiente 2 (homologação da SEFAZ) (V5).
- **Página oficial da nota (D30, DECISOES-DIA-0 S3): o endereço vem só do servidor**, da tabela `consulta_uf` (UF →
  página pública de consulta da NFC-e, com fonte citada), pela UF da chave. A tabela muda **só por migração**. Sem
  linha para a UF, o auditor usa o endereço impresso no cupom; "copiar chave" sempre. A URL do QR enviada pelo
  cliente **nunca é guardada, aberta nem vira link** (pode ser forjada e pode trazer o CPF do consumidor).
- Saída (etapa das telas): o React escapa texto; proibido `dangerouslySetInnerHTML` com dado de usuário.

## 4. Lógica de negócio e concorrência (onde a fraude acontece)

- Toda regra de limite (5 cupons/dia, saldo ≥ custo, estoque ≥ 1, cupom aprovado uma vez) é garantida **dentro da
  transação SQL** com trava (`FOR UPDATE`, advisory lock) **e** por constraint (`UNIQUE`, `CHECK`). Checar no serviço
  e depois gravar é *race condition*.
- Idempotência em toda ação que gasta ou credita: `idempotency_key` com `UNIQUE`.
- Transições de status só pelas funções, validando o estado de origem.
- Moderação com controles **no banco**, não na tela: fila única (risco, depois idade) com sorteio entre os 10
  primeiros, abrir por protocolo só com motivo, foto vista antes de decidir, teto de decisões por hora, conflito de
  interesse, página `confere` quando obrigatória (risco alto, 40 pontos ou mais, amostra de 5%).
- Detalhes e modelos SQL: skill `supabase-postgres`.

## 5. Autenticação (Auth endurecido, D36)

- **Login por e-mail e senha** (CPF fica para depois). Mensagem e tempo iguais em qualquer caso.
- **Turnstile validado no serviço nas ações de Auth** (criar, entrar, pedir o código de recuperação, reenviar
  código, `admin entrar`) e nas ações sensíveis (`cupom url`, uma vez por cupom, e `resgate pedir`); não em
  `conta confirmar` nem na redefinição de senha (DECISOES-DIA-0 §4.3): `siteverify`, conferindo `success`, `hostname` e `action`. Motivo:
  o Auth **pula o próprio CAPTCHA** quando chamado com a chave secreta. O **CAPTCHA do Auth fica sempre ligado** e
  barra as chamadas diretas a `/signup`, `/recover`, `/resend`, `/otp` e `/token` com senha. O token é de uso único.
- Na semana: chaves de teste da Cloudflare (o segredo sempre aprova; só "sem token → recusado" é provável). O
  serviço **recusa as chaves de teste fora do dev**.
- **Chave de emergência `captcha_ativo`** (queda da Cloudflare, V28): desligada, o serviço pula o Turnstile e aplica
  limites mais rígidos por IP e por conta. Ligar e desligar só pela gestão, com auditoria.
- **Cadastro sem enumeração e sem sequestro de CPF:** resposta idêntica e tempo mínimo fixo; os dados ficam
  **pendentes e cifrados por 24 h**; **o CPF só é reservado na confirmação** do código (aí o perfil nasce); o pendente
  que expira apaga o usuário do Auth; CPF já confirmado → mesma resposta, aviso só no sino da conta dona.
- **Código de e-mail: 10 dígitos**, válido por 10 min, 60 s entre reenvios, até 3 por hora (contador por HMAC do
  e-mail); `/verify` ≤ 30 a cada 5 min por IP (o `/verify` não tem CAPTCHA); 5 erros invalidam o código quando o
  fluxo passa pelo nosso servidor. **Confirmação de e-mail sempre ligada** (nunca desligar, nem com o e-mail parado).
- **Bloqueio de login:** 15 min depois de 5 erros, por e-mail + /24 (só por e-mail viraria DoS contra uma conta-alvo);
  alerta no sino.
- Senha: mínimo 8 caracteres com letras e números; `secure_password_change`; proteção contra senhas vazadas (só no
  Pro). Login anônimo, `passkey` e `web3` desligados.
- **Equipe:** uma conta por pessoa (conta compartilhada é proibida): convite por e-mail, senha própria e TOTP no
  próprio celular; 2 autenticadores verificados antes de o papel valer (o Supabase não tem códigos de recuperação;
  reset só pela gestão, auditado); sessão de **no máximo 8 h, conferida no banco** (o time-box do Supabase só existe
  no Pro). Na semana, só contas de equipe de teste; o segredo TOTP nunca é impresso.

## 6. IP confiável (SEG-09)

- O IP vem **só** do adaptador: na Vercel, `x-real-ip` / `x-vercel-forwarded-for`; na CLI, sintético por persona.
  Vira o tipo **`IpConfiavel`**, que só o adaptador cria; o serviço nunca lê cabeçalho repassável pelo cliente.
- `Sb-Forwarded-For` é derivado do `IpConfiavel`, só com a chave secreta, **em todas as chamadas ao Auth**, com
  "IP Address Forwarding" ligado. Sem isso, todos os participantes dividem o limite por IP do servidor.
- `X-Forwarded-For` forjado não muda a chave do limite (teste obrigatório).
- **IP é sinal fraco:** CGNAT e iCloud Private Relay juntam milhares de pessoas no mesmo IP (V25). Limites finos e
  sinais fortes ficam em conta, CPF, e-mail, aparelho e endereço.

## 7. Sessão, cookies e CSRF (etapa das telas)

- **O `@supabase/ssr` grava o cookie de sessão com `httpOnly: false` e validade de 400 dias por padrão** (V6).
  Decisão: **sem cliente Supabase no navegador** para sessão; `createServerClient` com
  `cookieOptions: { httpOnly: true, secure: true, sameSite: 'lax' }` e `maxAge` explícito; prefixo `__Host-` no
  painel. Nenhum token em `localStorage` ou em `document.cookie`. Respostas com `Set-Cookie`: `private, no-store`.
- **Cookie de aparelho** (sinal antifraude) criado **pelo servidor**, `HttpOnly`: cookies criados por JavaScript
  expiram em 7 dias no Safari (ITP, V35).
- **`proxy.ts` só onde precisa:** `matcher` restrito à área logada, ao painel e às telas de login (V19).
- Server Actions: `serverActions.allowedOrigins` vazio. Route Handlers que alteram dados conferem o `Origin`.
- Reautenticação (senha) no resgate quando o endereço ou a sessão forem novos. A troca de senha encerra as outras
  sessões. Sem estado mutável em escopo de módulo no servidor.

## 8. Cabeçalhos (etapa das telas)

| Cabeçalho | Valor |
|---|---|
| `Content-Security-Policy` | `default-src 'self'; script-src 'self' 'nonce-{n}' 'strict-dynamic'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://{projeto}.supabase.co; connect-src 'self' https://{projeto}.supabase.co; frame-src https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; upgrade-insecure-requests` |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` (`no-referrer` no painel) |
| `Permissions-Policy` | `camera=(self), microphone=(), geolocation=(), payment=()` |
| `X-Frame-Options` | `DENY` |
| Painel | + `X-Robots-Tag: noindex`, `Cache-Control: private, no-store` |

- Tela de cupom: o leitor de QR em WebAssembly (`barcode-detector`) exige **`'wasm-unsafe-eval'`** em `script-src`
  só nessa rota, com o `.wasm` servido pelo nosso domínio (nunca de CDN).
- **Nonce obriga renderização dinâmica** e desliga ISR, PPR e cache de CDN (V7): **páginas públicas** com CSP por hash
  (ou sem nonce, já que não têm dado de usuário), **nunca** `script-src 'unsafe-inline'` na área logada; **área do
  participante e painel** com nonce + `'strict-dynamic'`.
- iPhone antigo que bloqueie WebAssembly: o participante digita a chave; o servidor não lê QR (V36, S2). Nunca
  liberar `'unsafe-eval'`.
- `style-src 'unsafe-inline'` é risco aceito (estilos inline do React); scripts inline sem nonce, nunca.

## 9. Chamadas externas (SSRF)

- Só hosts fixos no código: ViaCEP, BrasilAPI, Turnstile, provedor de e-mail, serviços de push. **Nunca** faça
  `fetch` de URL vinda do usuário (a URL do QR nunca é buscada nem guardada).
- Sempre timeout curto (`AbortSignal.timeout(3000)`), `redirect: 'error'`, tamanho máximo e resposta validada com
  Zod (é dado não confiável). `endereco cep`: ViaCEP com host fixo, timeout de 3 s, resposta conferida e digitação
  manual se falhar.
- **BrasilAPI nunca no fluxo do participante:** limites não documentados; consulta de CNPJ só por job, com cache.

## 10. Patches, firewall e registros de acesso

- Correções de segurança de Next.js/React/supabase-js em até 48 h; **críticas (CVSS ≥ 9 ou exploradas) no
  mesmo dia**. Referência: React2Shell (CVE-2025-55182), explorada em 48 h (V32).
- **Firewall da Vercel** (etapa das telas): o OWASP CRS gerenciado só existe no Enterprise; no Pro, regras próprias de
  limite nas rotas dinâmicas + Bot Protection.
- **Registros de acesso (Marco Civil, V27):** `log_access_srv` (só `service_role`) grava uma linha por usuário, IP e
  hora (deduplicada pelo HMAC do IP), com o IP cifrado (skill `lgpd-dados-pessoais`).

## 11. Rate limits (Postgres, `rate_hit_srv`)

| Ação | Limite inicial | Chave (sempre HMAC) |
|---|---|---|
| Cadastro | generoso por IP (CGNAT); resposta e tempo iguais | IP; limites finos por e-mail e CPF |
| Login | 5 falhas / 15 min | e-mail + /24 |
| Reenvio de código | 60 s entre envios; 3/h | e-mail |
| `/verify` (Auth) | 30 / 5 min | IP (no Auth) |
| Checar chave do cupom | 30/h | usuário |
| URL de upload da foto | 20/h; 60/h por IP | usuário; IP |
| Envio de cupom | **5/dia (regra de negócio, exata, no banco, fuso de São Paulo)** | CPF |
| Resgate | 10/h | usuário |
| Moderação | 90 decisões por hora | auditor |

## 12. Erros e logs

- O usuário vê mensagem genérica + código estável (catálogo de erros). Nunca `details`, `hint` nem `Failing row`.
- Nunca logar: CPF, e-mail, celular, endereço, chave de acesso completa, tokens, cookies, código de e-mail, segredo
  TOTP, caminho de foto, URL assinada, chaves.
- Ações administrativas e de segurança vão para `audit_log` (só inserção) com o ator explícito.

## 13. Antes de concluir mudança sensível

- [ ] A ordem do §1 em toda entrada nova; escrita só por função de `service_role` com sessão conferida.
- [ ] Teste de abuso: outro usuário, sessão alheia ou encerrada, sem login, papel errado, payload extra, chamadas em
      paralelo; função nova na matriz de chamada direta.
- [ ] Nada de teste que possa chegar à produção (`generateLink`, chaves de teste do Turnstile, hook de descarte).
- [ ] `supabase db lint` e Security Advisor sem alertas novos.
- [ ] Nenhum segredo ou PII novo em cliente, log ou resposta.
- [ ] `/security-review` e skill `revisao-de-codigo`.
