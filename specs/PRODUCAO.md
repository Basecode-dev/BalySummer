# Roteiro da produção (05/11/2026)

Passo a passo para pôr o Vai de Baly no ar, **na ordem**, da criação das contas ao teste de fumaça. Vale no lugar do
`GUIA-MANUAL.md` §8.1 onde os dois divergem (o e-mail agora é o relay do Google da Baly, não o Resend).

**Regras do dia (D37):**
- A produção é um **projeto novo na organização da Baly** e é alterada **só pelos workflows do GitHub**. Ninguém muda
  o Auth, o banco ou o Storage da produção pelo painel do Supabase: o próximo `config push` desfaria a mudança.
- Segredo só em três lugares: o **gerenciador de senhas da Baly**, os **segredos do GitHub** e as **variáveis da
  Vercel**. Nunca no chat, e-mail, planilha, print ou commit. Os agentes de IA não recebem, não leem e não usam
  nenhuma credencial da produção, e **nunca disparam nem aprovam** os workflows de produção.
- Quem dispara os workflows é o responsável (login em `RESPONSAVEIS` nos workflows, o mesmo dono do `.github/` no
  `CODEOWNERS`).

| Passo | Quem | Tempo |
|---|---|---|
| (a) Contas e convites | Baly (com o responsável) | 1 a 2 h, mais a espera do DNS |
| (b) Segredos e variáveis no GitHub | Responsável | 20 min |
| (c) Variáveis na Vercel | Responsável | 20 min |
| (d) DNS no Registro.br | Quem tem o login do domínio | 15 min, mais a propagação |
| (e) Workflows de produção | Responsável | 30 min |
| (f) Dados iniciais pelo painel | Administrador | 30 min |
| (g) Teste de fumaça e limpeza | Responsável e equipe | 1 h |
| (h) O que fica para antes da mídia | Responsável e Baly | lista |

---

## (a) Contas da Baly

Cada conta fica **no nome da Baly**, com verificação em duas etapas em todo login, e o responsável entra como
convidado. Ao terminar, anote no gerenciador de senhas quem é dono de cada uma.

### 1. GitHub (antes de tudo: decide como guardar os segredos)

O repositório `Basecode-dev/BalySummer` é **privado** e a organização `Basecode-dev` está no plano **Free**, sem
plano pago (decisão de 06/11). Conferido em 06/11: mesmo no Free, o repositório privado tem o **environment
`producao`** com segredos, variáveis e a regra "só a `main`" (nota do GitHub de 15/05/2025; a documentação ainda diz o
contrário). O que o Free **não** tem é o revisor obrigatório; no lugar dele, os workflows rodam em duas rodadas
(`plano` e `aplicar`) e só aceitam quem está em `RESPONSAVEIS` (P-219).

- Os segredos vão **só no environment**, nunca como segredo do repositório (esses, qualquer workflow de qualquer branch
  lê).
- Só o responsável tem escrita no repositório (conferido em 06/11). Antes de dar acesso a outra pessoa, releia este
  passo.

### 2. Supabase (organização da Baly, plano Pro)

1. A Baly cria a organização (ou usa a dela), assina o **Pro** e convida o responsável como **Owner** ou
   **Administrator**.
2. Novo projeto: nome `vai-de-baly`, região **South America (São Paulo)** `sa-east-1`, Postgres 17. Senha do banco
   gerada pelo gerenciador de senhas (longa, sem espaço), guardada só nele e no GitHub. Compute: o padrão por enquanto
   (dimensionar antes da mídia, P-222).
3. Anote o **ref** do projeto: as 20 letras do endereço `https://supabase.com/dashboard/project/<ref>`. Ele não é
   segredo, mas não pode ser o do dev (`secupwrdwffdslkfnkja`): os workflows recusam.
4. **Settings → API Keys:** copie a chave **publicável** (`sb_publishable_…`) e crie **duas chaves secretas**
   (`sb_secret_…`): `vercel` (para o site) e `ci-equipe` (só para o workflow do primeiro administrador; revogue
   depois que a equipe inicial entrar, P-223). Chave legada (`anon`, `service_role`) não é usada.
5. **Token de gestão** (Account → Access Tokens → Generate new token), com validade até o fim da campanha (revogar
   então, P-223). Use o token **com escopo** (*Resource access* → **Project** → organização da Baly → `vai-de-baly`),
   não o clássico, que vale para todas as organizações e projetos da conta. Permissões (o resto em *No access*;
   tabela oficial em supabase.com/docs/guides/platform/personal-access-tokens):
   - **Read-write:** Project Settings (a Supabase exige junto com o Auth Config para mudar o Auth), Auth Config, Data
     API Config, Storage Config, Database Config e Connection Pooling (o `config push`);
   - **Read:** Database, Migrations, API Keys (o `supabase link` lê as chaves), Network Restrictions e SSL Enforcement.

   Se o `plano` parar com HTTP 403, o registro diz qual chamada faltou: gere outro token com a permissão a mais (nunca
   o clássico) e troque o segredo.
6. Não ligue nada à mão no painel do projeto: os workflows ligam o que falta (Auth, e-mail, CAPTCHA, encaminhamento
   de IP, senha vazada). Também não conecte ferramentas de IA (MCP) à produção.

### 3. Vercel (equipe da Baly, plano Pro)

1. A Baly cria a equipe Pro e convida o responsável. A conta da Vercel do responsável precisa estar ligada ao GitHub
   dele (**Account Settings → Authentication → GitHub**): no Pro, a Vercel bloqueia o deploy de commit cujo autor não é
   da equipe.
2. **Add New → Project → Import**, com a **equipe da Baly** escolhida no seletor (não a conta pessoal), autorizando o
   app da Vercel **só neste repositório**. **Root Directory** `apps/web`; framework Next.js; a região `gru1` vem do
   `apps/web/vercel.json`. Ainda na tela do import, em **Environment Variables**: `ENABLE_EXPERIMENTAL_COREPACK` = `1`.
   Sem ela, a Vercel escolhe o pnpm 10 pelo `pnpm-lock.yaml`, e o projeto usa o pnpm 11 (`packageManager` e as travas de
   instalação do `pnpm-workspace.yaml`). O primeiro deploy **passa** sem as variáveis (06/11): as páginas públicas são
   estáticas e o servidor só lê as variáveis na primeira chamada. Até o passo (c) e o Redeploy dele, cadastro, login e
   painel respondem erro, e o endereço `*.vercel.app` não deve ser divulgado. A chave pública do Turnstile e a origem
   do Supabase na CSP das páginas públicas entram **no build**: sem o Redeploy, o anti-robô não carrega.
3. Em **Settings**, **Node.js Version**: `24.x`.
4. **Settings → Advanced:** ligar **Skew Protection**. **Observability Plus** ligado (sem ele, os registros duram só
   1 dia).
5. **Spend Management:** definir limite com **aviso por e-mail**; cuidado com a opção de **pausar** o projeto ao bater
   o limite, que tira o site do ar (decidir o valor com a Baly).
6. Previews (P-225): as variáveis da produção vão **só** no ambiente Production. Recomendado: **Settings → Git →
   Ignored Build Step**, comando `if [ "$VERCEL_ENV" = "production" ]; then exit 1; else exit 0; fi` (só a `main` gera
   deploy; as outras branches são ignoradas).
7. **Se o repositório mudar de dono no GitHub depois do import** (a transferência para a organização da Baly): a
   ligação com o Git quebra e os pushes deixam de gerar deploy. Em **Settings → Git**: **Disconnect** e depois
   **Connect Git Repository**, escolhendo o repositório na organização nova (instale o app da Vercel nela, só neste
   repositório). Variáveis, domínios e configurações continuam no projeto.

### 4. Cloudflare Turnstile (gratuito, sem cartão)

O Turnstile é a caixinha "não sou robô" do cadastro, do login, do envio da nota e do endereço. O plano gratuito não
tem limite de desafios e **não pede cartão de crédito**. Não é preciso passar o domínio nem o DNS para a Cloudflare.

1. Alguém da Baly abre **dash.cloudflare.com/sign-up**, cria a conta com um e-mail **da Baly** (de preferência uma caixa
   compartilhada da equipe, não pessoal) e uma senha do gerenciador de senhas, e confirma o e-mail que a Cloudflare
   manda. Se aparecer a pergunta sobre "adicionar um site" ou escolher um plano pago, **pule**: não é necessário.
2. **My Profile → Authentication:** ligar a **verificação em duas etapas** (aplicativo autenticador).
3. **Manage Account → Members:** convidar o responsável (papel **Administrator**), para ele acompanhar e trocar a chave
   se precisar.
4. No menu da esquerda, **Turnstile → Add widget** (em algumas contas aparece como **Add site**):
   - **Widget name:** `promobaly`;
   - **Hostname management → Add hostnames:** `promobaly.com.br` e `www.promobaly.com.br` (sem `https://`);
   - **Widget mode:** **Managed**;
   - **Pre-clearance:** **No**;
   - **Create**.
5. A tela seguinte mostra duas chaves:
   - **Site key** (pública, começa com `0x`): vai na Vercel como `NEXT_PUBLIC_TURNSTILE_SITE_KEY`;
   - **Secret key** (secreta): vai **direto** no segredo `TURNSTILE_SECRET_KEY` do GitHub (passo b) **e** na variável
     `TURNSTILE_SECRET_KEY` da Vercel (passo c), e numa cópia no gerenciador de senhas. É a mesma chave nos três lugares:
     o site confere o desafio, e o CAPTCHA do Supabase Auth barra quem tentar o Auth direto.
   Copie e cole de uma tela para a outra; não mande por chat, e-mail ou print.
6. Para trocar a secret key depois (vazamento, saída de alguém): **Turnstile → `promobaly` → Settings → Rotate secret
   key** e siga o `RUNBOOK.md` item 7.

### 5. Google Workspace da Baly (relay SMTP)

Feito pelo administrador do Google Workspace da Baly.

1. **Remetente:** um endereço de um domínio que a Baly **já usa para e-mail** no Workspace (ex.:
   `nao-responda@<domínio da Baly>`). Domínio novo (inclusive `promobaly.com.br`, se for adicionado só agora) precisa de
   2 a 4 semanas de aquecimento e cai mais no spam.
2. **Conta que autentica no relay:** um usuário do Workspace (de preferência dedicado, ex.: `relay-promo@…`), com
   **verificação em duas etapas** ligada e uma **senha de app** (Conta Google → Segurança → Senhas de app). O endereço
   dessa conta é o `SMTP_USER`; a senha de app é o `SMTP_PASS`.
3. **Admin Console → Apps → Google Workspace → Gmail → Roteamento → Serviço de redirecionamento SMTP (SMTP relay
   service) → Configurar:**
   - Remetentes permitidos: **Somente endereços nos meus domínios**;
   - Autenticação: marcar **Exigir autenticação SMTP** e **não** restringir por IP (a Supabase não tem IP fixo);
   - Criptografia: marcar **Exigir criptografia TLS**.
   A regra pode levar alguns minutos (até 24 h) para valer.
4. **DNS do domínio do remetente** (onde estiver o DNS desse domínio):
   - **SPF:** TXT na raiz `v=spf1 include:_spf.google.com ~all` (se já existir um SPF, só acrescente o
     `include:_spf.google.com`; nunca dois registros SPF);
   - **DKIM:** Admin Console → Gmail → **Autenticar e-mail** → gerar registro (2048 bits) → publicar o TXT
     `google._domainkey` → voltar e clicar em **Iniciar autenticação**;
   - **DMARC:** TXT `_dmarc` com `v=DMARC1; p=none; rua=mailto:<caixa da Baly que recebe relatórios>` para começar.
5. Limite: cerca de **10 mil mensagens por remetente a cada 24 h**. A produção fica em 400 códigos por hora (9.600
   por dia), o que cobre a abertura sem mídia; dia de mídia pede mais (P-214).

### 6. Registro.br

Quem é o titular de `promobaly.com.br` confirma o login no registro.br (titular ou contato técnico). É ele quem faz o
passo (d).

---

## (b) Segredos e variáveis no GitHub

**Repositório → Settings → Environments → New environment → `producao`** (existe no Free; ver (a)1):
- **Deployment branches and tags:** trocar *No restriction* por *Selected branches and tags* → **Add deployment
  branch or tag rule** → `main`. Sem isso, um workflow de qualquer branch leria os segredos.
- **Required reviewers:** não existe no Free; os gates são as duas rodadas e o `RESPONSAVEIS`.
- Os nomes abaixo, **exatamente assim**. Em segredo, o GitHub nunca mostra o valor de volta.

**Variáveis (não secretas)**

| Nome | Valor | Usado em |
|---|---|---|
| `REF_PRODUCAO` | ref do projeto (20 letras) | os dois workflows |
| `BALY_SITE_URL` | `https://promobaly.com.br` | `site_url` do Auth |
| `SMTP_ADMIN_EMAIL` | o endereço do remetente (a)5.1 | remetente dos códigos |
| `SMTP_SENDER_NAME` | `Baly Energia Boa Sempre Volta` | nome do remetente |

**Segredos**

| Nome | De onde vem | Usado em |
|---|---|---|
| `SUPABASE_ACCESS_TOKEN` | token de gestão (a)2.5 | link, push, conferência |
| `SUPABASE_DB_PASSWORD` | senha do banco (a)2.2 | link, push, ajustes, conferência |
| `SUPABASE_SECRET_KEY` | chave secreta `ci-equipe` (a)2.4 | só o workflow do primeiro administrador |
| `TURNSTILE_SECRET_KEY` | secret key do Turnstile (a)4.3 | CAPTCHA do Auth |
| `SMTP_USER` | conta que autentica no relay (a)5.2 | SMTP do Auth |
| `SMTP_PASS` | senha de app dessa conta (a)5.2 | SMTP do Auth |

Só no environment `producao`, nunca como segredo de repositório (ver (a)1). Nada disso vai para a Vercel,
exceto o `TURNSTILE_SECRET_KEY`, que também vai para lá.

---

## (c) Variáveis na Vercel

**Project → Settings → Environment Variables**, marcando só **Production** e **Sensitive** em todas as secretas. As do
site estão em `apps/web/LEIA-ME.md`; a lista completa:

| Nome | Valor |
|---|---|
| `SUPABASE_PROJECT_REF` | ref do projeto |
| `SUPABASE_URL` | `https://<ref>.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | chave publicável (`sb_publishable_…`) |
| `SUPABASE_SECRET_KEY` | chave secreta `vercel` (`sb_secret_…`) |
| `APP_ENCRYPTION_KEY` | `v1:` + 32 bytes aleatórios em base64 (gerar, abaixo) |
| `CPF_HMAC_PEPPER` | 32 bytes aleatórios em base64 (gerar) |
| `SIGNALS_HMAC_KEY` | 32 bytes aleatórios em base64 (gerar) |
| `TURNSTILE_SECRET_KEY` | secret key do Turnstile (a mesma do GitHub) |
| `TURNSTILE_HOSTNAMES` | `promobaly.com.br,www.promobaly.com.br` |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | site key do Turnstile (pública) |
| `NEXT_TELEMETRY_DISABLED` | `1` |
| `CRON_SECRET` | 32 bytes aleatórios em hexadecimal ou base64 (gerar, abaixo); a Vercel o manda às rotas de cron (fotos, pendentes e e-mails) |
| `SMTP_USER` | a conta que autentica no relay (a mesma do GitHub, (a)5.2): e-mail do resgate |
| `SMTP_PASS` | a senha de app dessa conta (a mesma do GitHub) |
| `SMTP_ADMIN_EMAIL` | o endereço do remetente (o mesmo do GitHub) |
| `SMTP_SENDER_NAME` | `Baly Energia Boa Sempre Volta` |

**Nunca na Vercel:** `SUPABASE_DB_PASSWORD`, `SUPABASE_ACCESS_TOKEN`, a chave `ci-equipe`, `BALY_MODO`, `BALY_API_URL`,
`BALY_PUBLISHABLE_KEY`, `BALY_SECRET_KEY`, `BALY_ENV_FILE`. Nenhum valor do dev é reaproveitado. As quatro `SMTP_*`
são as mesmas do GitHub: o Auth manda os códigos e o site manda a confirmação do resgate pelo mesmo remetente, que divide
o limite diário do relay (P-214).

**Gerar as três chaves (e o `CRON_SECRET`)** sem que o valor apareça na tela: no PowerShell, o comando abaixo copia para a área de
transferência; cole direto no campo da Vercel **e** no gerenciador de senhas da Baly (sem cópia guardada, um CPF ou
endereço cifrado nunca mais é lido). Para a `APP_ENCRYPTION_KEY`, troque `''` por `'v1:'`.

```powershell
$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); '' + [Convert]::ToBase64String($b) | Set-Clipboard
```

Depois de salvar, **Deployments → Redeploy** a última produção, desmarcando **Use existing Build Cache**, para o site
ler as variáveis (a chave pública do Turnstile e a origem do Supabase na CSP só entram num build novo).

---

## (d) DNS no Registro.br (apontar para a Vercel)

**O que é:** o DNS é a "lista telefônica" do domínio. Hoje `promobaly.com.br` não aponta para o site; aqui entram dois
registros: um para `promobaly.com.br` (a "raiz") e outro para `www.promobaly.com.br`, os dois levando à Vercel. Leva
uns 15 minutos; a internet demora de minutos a algumas horas para enxergar.

1. **Pegue os valores na Vercel:** Project → **Settings → Domains → Add** → digite `promobaly.com.br` → aceite a
   sugestão de também adicionar `www.promobaly.com.br` redirecionando para `promobaly.com.br`. Os dois aparecem com
   "Invalid Configuration" e, ao lado, o **tipo** e o **valor** do registro que falta. Deixe essa tela aberta: use
   **exatamente** esses valores (o mais comum é um registro **A** para a raiz, com um IP como `76.76.21.21`, e um
   **CNAME** para o `www`, como `cname.vercel-dns.com`; a Vercel pode mostrar outros para o seu projeto).
2. **Entre no Registro.br:** em **registro.br**, clique em **Entrar** e use o login do **titular** do domínio (CPF ou
   CNPJ e senha, ou o contato técnico cadastrado), com o código de verificação, se pedir.
3. **Abra o domínio:** no **Painel** aparece a lista de domínios; clique em `promobaly.com.br`.
4. **Veja quem cuida do DNS:** na seção **DNS** aparecem os "servidores DNS".
   **Situação em 06/11:** o `promobaly.com.br` está delegado a `ns6.sercomtel.com.br` e `ns7.sercomtel.com.br`, que **não
   respondem** (o domínio não abre nada hoje). Em vez de procurar o painel da Sercomtel, troque para os servidores do
   próprio Registro.br: **Alterar servidores DNS → Utilizar os servidores DNS do Registro.br → Salvar**. A edição da zona
   (passo 5) libera em alguns minutos, e a internet passa a enxergar a troca de minutos a algumas horas.
   - Se forem `a.auto.dns.br` e `b.auto.dns.br` (os do próprio Registro.br), siga no passo 5 aqui mesmo.
   - Se forem de outra empresa (ex.: `*.cloudflare.com`, `*.locaweb.com.br`, `*.hostgator.com.br`), os registros vão
     **no painel dessa empresa**, com os mesmos tipos e valores; pule para o passo 6.
5. **Edite a zona:** clique em **Editar zona** (ou **Configurar zona DNS**). Se o painel oferecer o "modo avançado" de
   DNS, ative (pode levar alguns minutos para liberar a edição). Então:
   - **Nova entrada** → tipo **A** → **Nome** em branco (é a raiz, `promobaly.com.br`) → **Dados**: o IP que a Vercel
     mostrou;
   - **Nova entrada** → tipo **CNAME** → **Nome**: `www` → **Dados**: o valor que a Vercel mostrou (se o campo pedir,
     com um ponto no final, como `cname.vercel-dns.com.`);
   - se já existir um registro **A** na raiz ou um **CNAME** no `www` apontando para outro lugar (página de
     estacionamento, hospedagem antiga), troque pelo da Vercel em vez de criar um segundo;
   - **Salvar alterações**.
6. **Cuidados (em qualquer painel):**
   - **Não apague** registros de e-mail que já existam (MX, e os TXT de SPF, DKIM e DMARC).
   - Se existir um registro **CAA**, ele precisa permitir `letsencrypt.org` (é quem emite o certificado da Vercel).
   - Se o DNS for da Cloudflare, deixe a nuvem **cinza** ("DNS only", sem proxy): o site usa o IP real que a Vercel
     recebe (`x-real-ip`) para os limites por pessoa, e o proxy da Cloudflare esconderia esse IP.
7. **Confira:** volte à tela de domínios da Vercel e espere aparecer **Valid Configuration** nos dois (de minutos a
   algumas horas). O certificado HTTPS (o cadeado) é emitido sozinho. Para conferir de fora: dnschecker.org com
   `promobaly.com.br`, ou `nslookup promobaly.com.br` no terminal. Depois, abra `https://promobaly.com.br` e
   `https://www.promobaly.com.br` (este deve levar ao primeiro).

---

## (e) Workflows de produção

Pré-requisito: o PR desta frente na `main` e os passos (a) a (c) feitos. Os workflows nunca rodaram contra um projeto
de verdade (não havia produção): na primeira vez, leia cada passo com atenção (P-231).

### 1. Produção: banco e Auth

1. **Actions → Produção → Run workflow**, branch `main`, ação **`plano`**. Se o environment pedir aprovação, aprove
   (**Review deployments → producao → Approve and deploy**).
2. Leia o registro do job **Plano**:
   - "Migrações que seriam aplicadas": na primeira vez, todas as de `supabase/migrations`;
   - "Diferenças de configuração": precisa dizer `using [remotes.producao]` e mostrar, entre outros, `smtp-relay.gmail.com`,
     `site_url` de promobaly.com.br, código de 10 dígitos, CAPTCHA `turnstile` e os modelos de e-mail. Campos
     secretos aparecem como "set/differs", nunca com o valor. Nada de hook de e-mail.
3. Tudo certo: **Run workflow** de novo, ação **`aplicar`** (aprove os jobs, se pedir). O job **Aplicar** roda o
   `db push` (com o `--dry-run` impresso antes), o `config push`, os ajustes (tira o schema `tests`, P-122; liga o
   encaminhamento de IP e a recusa de senha vazada, P-044), o linter do banco e a **conferência**.
4. A conferência precisa terminar com **"Produção conferida: tudo certo."** Cada item com ✗ diz o que falta, por
   exemplo: `auth.senha_vazada` (a organização ainda não é Pro), `auth.site` (falta a variável `BALY_SITE_URL`),
   `auth.smtp_remetente` (falta `SMTP_ADMIN_EMAIL`), `banco.migracoes` (migração nova na `main`: rode de novo).

Sempre que entrar migração nova ou mudar o `supabase/config.toml` na `main`, repita (plano e depois aplicar).

### 2. Primeiro administrador e equipe inicial (P-185)

A produção nasce sem equipe e ninguém convida pela tela ainda (P-228). O workflow **Produção · primeiro
administrador** convida o **primeiro de cada cargo**, e só se o cargo estiver vago:

| Ação | Papel | Para quê |
|---|---|---|
| `auditor` | auditor com `adm` (administrador) | modera, cria as faixas, CPFs impedidos |
| `gestao` | gestão | convida o resto da equipe quando a tela existir; alertas |
| `logistica` | logística | confere, separa, envia e entrega os brindes |

A gestão e a logística por este caminho são uma proposta desta frente, para a produção não ficar sem quem convide e
sem quem envie os brindes (confirmar: P-227). A equipe inicial fica sem o CPF no cadastro da equipe (o CI não tem o
pepper do CPF), então o bloqueio de conflito de interesse por CPF não vale para ela (P-224).

Para cada um (pessoas diferentes; a gestão não audita):

1. **Actions → Produção · primeiro administrador → Run workflow** (branch `main`), com o **e-mail de trabalho**, o
   **nome completo** e o **papel**. O e-mail e o nome ficam visíveis a quem tem acesso ao repositório; o comando não os
   imprime no registro.
2. O job confere a produção (se a conferência do passo 1 não estiver verde, para aqui) e envia o convite.
3. A pessoa recebe o e-mail "Convite para a equipe · Baly Energia Boa Sempre Volta" com um código de 10 dígitos que
   **vale 10 minutos** (combine o horário com ela). Ela abre `https://promobaly.com.br/admin/convite`, digita o e-mail
   e o código, cria a senha e cadastra um aplicativo autenticador no celular (QR mostrado uma vez). O papel só vale
   depois do autenticador.
4. Código vencido: rode o workflow de novo com o **mesmo e-mail** (reenvia; o convite no banco vale 24 h). Cargo
   ocupado por engano: só a gestão (ou uma migração) resolve.

Depois da equipe inicial: **revogue a chave secreta `ci-equipe`** no Supabase e apague o segredo
`SUPABASE_SECRET_KEY` do GitHub (P-223).

---

## (f) Dados iniciais pelo painel

1. O administrador entra em `https://promobaly.com.br/admin/entrar` (senha e código do autenticador).
2. **Prêmios (`/admin/catalogo`):** cadastrar e ativar as **8 faixas** do regulamento (P-200), com nome, pontos,
   modelo, valor de mercado e estoque inicial: 30 Ioiô Baly · 45 FD Baly Limão + Energito · 60 Ioiô Baly · 75 FD Baly
   + Cooler · 90 Ioiô Baly · 120 Ioiô Baly · 150 Ioiô Baly · 200 Kit Caixa Baly Verão. A descrição e a arte de cada
   faixa no site vêm do regulamento (`apps/web/components/site/conteudo.ts`): confira que nome e pontos batem com o
   que o site mostra. Cadastre **antes** de qualquer participante ter pontos: ativar uma faixa concede o brinde a todos
   que já passaram dela (P-203).
3. **Canal de atendimento (`suporte_url`):** a Baly ainda não informou (P-172), e hoje ele só muda pela CLI, que não
   roda contra a produção (P-220). Até lá, o site não mostra o link (é o comportamento previsto).

---

## (g) Teste de fumaça e limpeza

Antes de divulgar o endereço. Use uma nota de compra feita **a partir de 05/11** (antes disso é "fora do período",
P-177) e uma conta de e-mail real de quem testa.

1. **Cadastro:** em `https://promobaly.com.br`, criar a conta. O e-mail "Seu código de confirmação" chega em até 1 min,
   em português, do remetente da Baly, **fora do spam** (se cair no spam, revise SPF/DKIM do passo (a)5). Confirmar
   com o código.
2. **CAPTCHA:** o desafio do Turnstile aparece e o cadastro passa. (Os ataques de CAPTCHA falso e chave legada já
   rodam no CI; aqui é só o caminho feliz.)
3. **Nota:** enviar a nota com a foto e os itens.
4. **Aprovação:** o administrador abre a moderação, vê a foto e aprova. Os pontos aparecem na cartela.
5. **Faixa:** para chegar a uma faixa sem 30 pontos, o administrador cria uma faixa **"TESTE de fumaça (não usar)"**
   com 1 ponto e estoque 1, e a ativa. O brinde aparece para a conta de teste.
6. **Endereço:** o participante preenche o endereço de entrega no perfil.
7. **Logística:** a logística confere, separa e envia com rastreio, e a conta de teste vê o andamento.
8. **Recuperação de senha:** "Esqueci minha senha" envia o código e a troca funciona.

**Limpeza** (nesta ordem):
- a logística **cancela** o brinde de teste (o estoque volta);
- o administrador **desativa** a faixa de teste (faixa com brinde, mesmo cancelado, não pode ser apagada: fica
  desativada com o nome de teste);
- a conta de teste fica como uma conta comum de quem testou (dados reais dele, com consentimento). Se pelo regulamento
  essa pessoa não puder participar, a conta sai pelo atendimento LGPD quando ele existir (P-103); até lá, nada se apaga
  à mão no banco: cupom, pontos e auditoria são imutáveis por regra (P-221).

---

## (h) O que fica para antes da mídia

- **P-214** e-mail: o relay do Google não aguenta um dia de mídia (15 a 30 mil códigos); mais remetentes ou outro
  provedor, e o `email_sent` do `config.toml` ajustado.
- **P-181 e P-207** limite de requisições no firewall da Vercel para `/app` e `/admin` (cookie de refresh forjado).
- **Carga:** teste com k6 e dimensionamento do compute e do pool do banco (skill `escala-e-carga`; P-222).
- **P-137** onde rodam na produção os jobs `limpar-fotos` e `limpar-pendentes` (sem eles, os originais das fotos ficam
  no bucket): decidir **logo depois da abertura**, não só antes da mídia.
- **P-152** força bruta no `/verify` (suporte da Supabase) e o runbook da semana de mídia (skill `go-live`).
- **P-228 e P-220** telas da gestão (usuários e convites, configuração) ou outro caminho para a equipe e os parâmetros:
  sem elas, a equipe da produção é só o primeiro de cada cargo. Decidir **antes da abertura**, não da mídia.
- Pendências da Baly: canal de atendimento, política de privacidade e especificações dos brindes (P-172).
