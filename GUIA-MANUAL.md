# Guia manual: o que você precisa fazer e me entregar

| | |
|---|---|
| **Versão** | 1.0 · 06/10/2026 |
| **Para quem** | Você (responsável pelo projeto), que faz as tarefas manuais e me entrega acessos e decisões |
| **Base** | `BRIEFING.md` v2.2 e `PLANO-DESENVOLVIMENTO.md` v1.4 |

Este guia lista **tudo o que só você pode fazer**: criar contas, pagar planos, clicar em painéis, pedir coisas à Baly e
à TI dela, e me entregar acessos com segurança. O resto (código, banco, testes, configurações versionáveis) é comigo.

---

## 1. Como vamos trabalhar: o ciclo de cada fase

```
┌───────────────────────────────────────────────────────────────────────────────────────────┐
│  1. Eu peço           2. Você entrega        3. Eu desenvolvo       4. Eu testo e ataco       │
│  (lista da fase) ──►  (acessos/decisões) ──► a fase pela CLI   ──►  o que fiz (testes +      │
│                                                                     caça a vulnerabilidades) │
│                                                                              │               │
│  6. Próxima fase  ◄── 5. Você lê o relatório da fase e responde "ok, segue" ◄┘               │
└───────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Fases 0 a 8: só backend.** Nada de telas. Tudo é testado por **comandos no terminal** (CLI), por exemplo
  `pnpm cli cupom enviar --chave … --foto cupom.jpg`. Eu rodo os testes, procuro vulnerabilidades e corrijo.
- **Fases 9 a 11: o site e o painel** (telas do protótipo) usando exatamente o mesmo backend, os testes no celular e o
  lançamento.
- **No fim de cada fase** eu entrego um **relatório** com: o que foi feito, resultados dos testes, vulnerabilidades
  encontradas e corrigidas, pendências e **o que vou precisar de você na fase seguinte**.
- **Só avançamos com o seu "ok".** Se faltar algo seu, eu aviso no começo da fase e não começo sem ele.
- Algumas fases não precisam de nada seu: elas estão marcadas como **"Nada a entregar"**.

**Ambiente:** por decisão sua, desenvolvemos e testamos **direto no projeto de produção do Supabase**, que só abre ao
público no lançamento (Fase 11). Antes de abrir, eu apago todos os dados de teste, trocamos todas as chaves e senhas e
o meu acesso passa a ser somente leitura.

---

## 2. Regras para me entregar segredos

| Faça | Nunca faça |
|---|---|
| Colocar chaves e senhas no arquivo **`.env.local`** na pasta do projeto (`C:\Users\jay\Documents\Baly\.env.local`). Ele fica fora do Git | Colar senha, chave, token ou certificado **no chat** |
| Guardar arquivos sensíveis (certificado, fotos reais de cupons) numa pasta **fora do projeto**: `C:\Users\jay\baly-segredos\` | Mandar segredo por e-mail, WhatsApp ou print |
| Guardar uma cópia de cada segredo num **gerenciador de senhas** (ex.: Bitwarden, 1Password) | Salvar segredo em documento, planilha ou na pasta do projeto fora do `.env.local` |
| Me avisar no chat: "pronto, preenchi X no `.env.local`" | Reutilizar senha pessoal em qualquer serviço do projeto |

- Eu **leio** o `.env.local` quando preciso, mas **nunca imprimo** o conteúdo no chat nem em logs.
- Chaves que eu mesmo posso gerar (criptografia, *pepper* do CPF, chaves de push) **eu gero e gravo** no `.env.local`.
  Você só faz a cópia para o gerenciador de senhas.
- **Contas no nome da Baly** (decisão D11): use um e-mail da Baly ou um e-mail do projeto controlado por ela, com
  verificação em duas etapas ligada em **todas** as contas.

---

## 3. Visão geral: o que cada fase pede de você

| Fase | O que eu construo | O que preciso de você | Duração estimada |
|---|---|---|---|
| **0. Preparação** | Repositório, estrutura, CI seguro, CLI de diagnóstico | Programas no PC, GitHub, Supabase (projeto + chaves), MCP do Supabase, `.env.local` | 2 dias |
| **1. Banco e regras** | Tabelas, RLS, funções de cupom/moderação/resgate, livro-razão, testes do banco | Pontos e produtos participantes (provisórios servem) | 3 dias |
| **2. Contas e e-mail** | Cadastro, código por e-mail, login por e-mail/CPF, recuperação, bloqueio, papéis e MFA do painel | **Resend + DNS do e-mail** (começa o aquecimento), um ajuste no painel do Supabase | 2 dias |
| **3. SEFAZ** | Consulta da nota na SEFAZ por estado, cache, reconsulta, sinais para o auditor | **Certificado e-CNPJ A1** + senha + autorização da Baly; cupons reais de vários estados | 3 dias |
| **4. Envio de cupom** | Chave/QR v1–v3, foto (upload, `sharp`, QR da foto), sinais, limite diário, nome da loja | Fotos reais de cupons (boas e ruins) | 2 dias |
| **5. Moderação e auditoria** | Fila, decisões, correção, lote, detectores, conferência do livro-razão, exportações | Decisões de auditoria (ou aceitar os padrões propostos) | 3 dias |
| **6. Resgate e avisos** | Resgate, estoque, logística, exportação fiscal, e-mails, notificações | Prêmios finais, estoque, valor de mercado, forma de entrega; Serpro (se quiser) | 2 dias |
| **7. Operação** | Jobs, backups, cópia das fotos, registros de acesso, contingência, alertas | Projeto de homologação no Supabase, Sentry, limite de gastos do Supabase | 2 dias |
| **8. Ataque ao backend** | Teste de invasão interno, concorrência, carga no banco, correções | **Nada a entregar** | 2 dias |
| **9. Site e painel** | Telas do protótipo sobre o mesmo backend, segurança do navegador, PWA | **Vercel**, domínio e DNS do site, Turnstile, visual final, textos, WhatsApp | 5 dias |
| **10. Testes do site** | Carga, acessibilidade, aparelhos, contingência no site | Aparelhos (ou pessoas) para testar, decisão sobre auditoria de acessibilidade | 2 dias |
| **11. Lançamento** | Limpeza, troca de chaves, acesso somente leitura, go-live | Aceite da Baly, auditores, pareceres, aquecimento de e-mail concluído, SPA (se exigida) | 1 dia + calendário |

**Total estimado:** ~29 dias úteis de desenvolvimento, mais o tempo das suas entregas entre as fases.

**Prazos de calendário que não dependem de mim (comece já):**
- **Pareceres jurídicos J1, J4 e J8** (SPA, ECA Digital, publicidade infantil): se a SPA exigir autorização, o pedido
  sai **40 a 120 dias antes** do início da campanha.
- **Aquecimento do e-mail:** o domínio de envio precisa de **3 a 4 semanas** de uso gradual antes do lançamento. Ele
  começa na Fase 2.

---

## 4. Fase 0: preparação

**Objetivo:** seu computador pronto, contas criadas e eu com acesso ao GitHub e ao Supabase.

### 4.1 Programas no seu computador

Abra o **PowerShell** (não precisa ser administrador, salvo onde indicado) e rode um comando por vez.

1. **Git:**
   ```powershell
   winget install --id Git.Git -e
   ```
2. **GitHub CLI:**
   ```powershell
   winget install --id GitHub.cli -e
   ```
3. **Node.js 24 (LTS):** baixe o instalador da linha **24.x** em `nodejs.org` (página de downloads, versão 24) e
   instale com as opções padrão. **Não instale a 26 nem a 22**: o projeto usa a 24.
4. **Feche e abra o PowerShell de novo** e instale o **pnpm 11**:
   ```powershell
   npm install --global pnpm@latest-11
   ```
5. Confira as versões (cole a saída no chat):
   ```powershell
   git --version; gh --version; node -v; pnpm -v
   ```
   Esperado: `node -v` começa com `v24.` e `pnpm -v` com `11.`.

> O **Supabase CLI** não precisa ser instalado: eu coloco ele como dependência do projeto. O **Docker** não é
> necessário por enquanto, porque vamos usar o projeto remoto.

### 4.2 GitHub

1. Crie (ou use) a **conta/organização do GitHub no nome da Baly** e ative a verificação em duas etapas.
2. Faça login no terminal:
   ```powershell
   gh auth login
   ```
   Escolha: `GitHub.com` → `HTTPS` → `Login with a web browser` e siga as instruções.
3. Me diga no chat **qual conta ou organização** deve ser dona do repositório. Eu crio o repositório **privado** e
   configuro as proteções da branch `main` pelo `gh` (você aprova cada comando).

### 4.3 Supabase (projeto de produção)

1. Em `supabase.com`, crie a **organização da Baly**, ative a verificação em duas etapas e assine o **plano Pro**.
2. **New project:**
   - nome: `vai-de-baly`;
   - região: **South America (São Paulo)**;
   - senha do banco: clique em **gerar**, copie e guarde no gerenciador de senhas;
   - deixe as opções de exposição automática de tabelas **desligadas** (o padrão atual; eu concedo acesso tabela por
     tabela).
3. Em **Settings → Compute and Disk**, escolha o servidor **Small**.
4. Pegue os dados abaixo (os nomes dos menus podem mudar um pouco):

   | Dado | Onde fica |
   |---|---|
   | **Project ref** | Na URL do painel (`/project/<ref>`) ou em Settings → General |
   | **Chave publicável** (`sb_publishable_…`) | Settings → API Keys |
   | **Chave secreta** (`sb_secret_…`) | Settings → API Keys → crie uma nova chamada `cli-dev` |
   | **Senha do banco** | A que você gerou no passo 2 |
   | **Token de acesso pessoal** (`sbp_…`) | Seu avatar → Account → **Access Tokens** → gere um chamado `claude-code-baly` |

### 4.4 Arquivo `.env.local`

Crie o arquivo `C:\Users\jay\Documents\Baly\.env.local` (no Bloco de Notas, salve com esse nome exato, sem `.txt`) com:

```dotenv
# ===== Fase 0: Supabase (projeto de produção, usado no desenvolvimento até o lançamento) =====
SUPABASE_PROJECT_REF=
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SECRET_KEY=
SUPABASE_DB_PASSWORD=
SUPABASE_ACCESS_TOKEN=
```

Preencha e me avise: **"`.env.local` da Fase 0 pronto"**. Eu gero e acrescento sozinho as chaves de criptografia e o
*pepper* do CPF.

### 4.5 MCP do Supabase (meu acesso direto ao banco pelo Claude Code)

O MCP me deixa consultar e alterar o banco, ver logs e rodar SQL no projeto, com o seu login. Fica **restrito a este
projeto**. No lançamento, passa a **somente leitura**.

1. No PowerShell, dentro da pasta do projeto:
   ```powershell
   cd C:\Users\jay\Documents\Baly
   claude mcp add --scope project --transport http supabase "https://mcp.supabase.com/mcp?project_ref=SEU_PROJECT_REF"
   ```
   Troque `SEU_PROJECT_REF` pelo *ref* do passo 4.3. Isso cria o arquivo `.mcp.json` na pasta, sem nenhum segredo.
2. Ainda no PowerShell, abra o Claude Code no terminal:
   ```powershell
   claude
   ```
   Digite `/mcp`, escolha **supabase** → **Authenticate**. O navegador abre: entre com a conta do Supabase da Baly e
   autorize **só a organização da Baly**. Depois saia com `/exit`.
3. Abra uma **nova sessão** aqui no app (o servidor carrega ao iniciar). Se aparecer um pedido para aprovar o servidor
   `supabase`, aprove.
4. Me avise: **"MCP pronto"**. Eu faço uma consulta de teste.

### 4.6 Em paralelo, já peça à Baly (não bloqueia a Fase 0)

- **Pareceres jurídicos J1, J4 e J8** (ver `BRIEFING.md` §15). São os mais urgentes.
- **R1 e R2:** lista de produtos participantes (SKUs) e pontos de cada um. Provisória já serve para a Fase 1.
- **C1:** qual serviço de e-mail a Baly já tem, e o contato da **TI da Baly** para DNS (necessário na Fase 2).
- **O13:** o certificado e-CNPJ A1 (necessário na Fase 3; detalhes no §7).

### 4.7 O que eu faço na Fase 0

- `git init` na pasta, repositório privado no GitHub, proteções da `main`, `.gitignore` (com `.env*`).
- Estrutura do projeto: camada de serviços (onde fica toda a regra de negócio), CLI e, mais tarde, o site.
- **pnpm 11** endurecido (idade mínima de 24 h, scripts de instalação bloqueados), CI com Actions fixadas por SHA.
- Supabase CLI no projeto e ligação com o seu projeto (`supabase link`).
- Comando `pnpm cli diagnostico`, que confere versões, `.env.local`, conexão com o Supabase e o MCP.

**Para avançar:** você roda `pnpm cli diagnostico` e vê tudo ✓, e o CI está verde.

---

## 5. Fase 1: banco e regras centrais

**O que preciso de você:**
- [ ] **R1/R2:** produtos participantes e pontos (provisórios servem; os finais podem vir até a Fase 9).
- [ ] **A1:** teto de pontos por cupom. Se não vier, uso **sem teto**, como decidido no briefing.

**O que eu faço:** todas as tabelas, RLS, GRANTs, funções de envio, moderação e resgate, livro-razão imutável,
registros de acesso e testes do banco. Na CLI: `pnpm cli produtos`, `pnpm cli seed`, `pnpm cli banco testar`.

**Como eu valido:** testes pgTAP, tentativas de burlar RLS e permissões com usuários de teste, corridas (cliques
duplos, 200 pedidos simultâneos) e o linter de segurança do Supabase.

---

## 6. Fase 2: contas e e-mail

**O que preciso de você:**

**6.1 Decidir o e-mail (C1).** Se a Baly já tiver um provedor que aguente o volume, me passe o host, a porta, o
usuário e a senha SMTP (no `.env.local`). Caso contrário, siga o Resend abaixo, que é o padrão.

**6.2 Resend** (conta no nome da Baly):
1. Crie a conta em `resend.com` e ative a verificação em duas etapas.
2. **Domains → Add domain:** use o subdomínio de envio combinado com a TI da Baly (ex.: `mail.vaidebaly.balybrasil.com.br`).
   Se houver opção de região, escolha **São Paulo**.
3. O Resend mostra os registros DNS (SPF, DKIM, retorno e a sugestão de DMARC). **Envie a lista para a TI da Baly**
   criar exatamente como aparece. Quando estiverem criados, clique em **Verify**.
4. **API Keys → Create:** permissão **Sending access**, restrita a esse domínio. Copie para o `.env.local`.
5. **Peça aumento do limite de envios por segundo** ao suporte do Resend (o padrão é 10/s). Texto sugerido:
   > "Campanha promocional nacional com picos de mídia; esperamos até 50 envios por segundo de e-mails transacionais
   > (código de confirmação e recuperação de senha). Podem aumentar o limite da conta?"
6. Acrescente ao `.env.local`:
   ```dotenv
   # ===== Fase 2: e-mail =====
   RESEND_API_KEY=
   EMAIL_REMETENTE=Vai de Baly <nao-responda@SEU-SUBDOMINIO>
   ```

**6.3 Painel do Supabase** (o único ajuste que não consigo versionar):
- **Authentication → Rate Limits → ligue "IP Address Forwarding"**. Sem isso, todos os participantes dividem o limite
  de tentativas dos servidores.

**6.4 Decidir O15:** vai haver **pré-lançamento sem mídia** de 1 a 2 semanas para esquentar o e-mail? O
**aquecimento começa nesta fase**: daqui em diante, os e-mails de teste já contam.

**O que eu faço:** cadastro, código por e-mail, login por e-mail ou CPF, recuperação de senha, bloqueio após 5 erros,
contador de tentativas por e-mail, papéis e MFA do painel. Configuração do Auth versionada (modelos de e-mail em
pt-BR, SMTP, limites, validade do código), aplicada com `supabase config push` depois que você aprovar. Na CLI:
`pnpm cli conta criar`, `pnpm cli conta confirmar`, `pnpm cli conta entrar`, `pnpm cli admin convidar`.

**Como eu valido:** descobrir se um e-mail ou CPF existe, força bruta de código e de senha, limites por IP e por
e-mail, MFA obrigatório no painel. Uso as chaves de teste oficiais do Turnstile; as reais vêm na Fase 9.

---

## 7. Fase 3: SEFAZ

**O que preciso de você:**

**7.1 Certificado digital (O13)**
- [ ] **Certificado e-CNPJ do tipo A1** (arquivo `.pfx` ou `.p12`) e a **senha**. O tipo **A3 (token ou cartão) não
      serve**, porque o servidor precisa do arquivo.
- [ ] **Validade até pelo menos julho de 2027** (cobre a campanha e o encerramento). Se vencer antes, a Baly renova a tempo.
- [ ] **Autorização por escrito da Baly** para usar o certificado em consultas automáticas.
- [ ] **Qual CNPJ usar.** Recomendação: o certificado de um CNPJ da Baly que **não emita notas no dia a dia** (ex.:
      filial sem faturamento). Se a SEFAZ bloquear temporariamente o CNPJ por excesso de consultas, a operação de
      faturamento da Baly não é afetada. O sistema é feito para nunca chegar a esse bloqueio, mas é a opção mais segura.

**Como entregar:** salve o arquivo em `C:\Users\jay\baly-segredos\certificado-sefaz.pfx` e acrescente:
```dotenv
# ===== Fase 3: SEFAZ =====
SEFAZ_CERT_PATH=C:\Users\jay\baly-segredos\certificado-sefaz.pfx
SEFAZ_CERT_SENHA=
```

**7.2 Cupons reais para teste**
- [ ] **20 a 30 cupons fiscais (NFC-e) reais**, de pelo menos **6 estados diferentes** (ex.: SP, RJ, MG, PR, RS, BA,
      PE, CE, GO, DF). Podem ser de qualquer compra; não precisam ter Baly.
- [ ] Para cada cupom, uma **foto tirada pelo celular** como um participante faria, com o QR visível.
- [ ] De preferência **sem CPF na nota**. Se tiver, tudo bem: o material fica só no seu computador.
- [ ] Se conseguir: um cupom **cancelado** e um emitido **em contingência** (o QR é diferente).
- Guarde em `C:\Users\jay\baly-segredos\cupons-teste\` e me avise. **Não coloque na pasta do projeto.**

**O que eu faço:**
1. **Teste estado por estado:** quais SEFAZ aceitam a consulta de situação feita com o certificado de outra empresa, e
   em quanto tempo respondem. Desde 2020, a consulta **completa** da nota é restrita ao emitente e ao destinatário;
   ainda não está claro se a consulta de **situação** também é. Por isso esse teste vem primeiro.
2. Cliente de consulta com o certificado, tabela de endereços por estado, **uma consulta por chave** (resultado
   guardado, para nunca levar bloqueio por excesso de consultas), nova consulta automática quando a SEFAZ estiver fora.
3. Sinais para o auditor: "Nota autorizada na SEFAZ" (sinal bom); "não encontrada", "cancelada" ou com
   "incoerência" (alerta para o auditor analisar melhor); "SEFAZ indisponível" (informativo). **A SEFAZ nunca aprova
   nem reprova sozinha.**
4. Na CLI: `pnpm cli sefaz consultar <chave>`, `pnpm cli sefaz relatorio-ufs`.

**Como eu valido:** o certificado e a senha nunca aparecem em log, erro ou saída; tempos de espera e quedas
simuladas; nenhuma consulta repetida. Eu te entrego o **relatório por estado** (aceita / não aceita / tempo médio).

---

## 8. Fase 4: envio de cupom

**O que preciso de você:**
- [ ] As fotos da Fase 3 já servem. Se puder, mande também algumas **ruins de propósito**: borrada, cortada, escura,
      sem o QR aparecendo e a foto de um cupom com a chave de **outro**.
- [ ] (Opcional) **R13:** compras online (NF-e modelo 55, sem QR) entram? Se não vier, ficam de fora.

**O que eu faço:** leitura da chave e do QR (versões 1, 2 e 3; chave com letras), upload da foto, regravação sem
metadados, **leitura do QR na própria foto**, consulta à SEFAZ, sinais de risco, limite de 5 cupons por dia e job do
nome da loja. Na CLI: `pnpm cli cupom enviar --chave … --foto …`, `pnpm cli cupom ver`.

**Como eu valido:** arquivos falsos (PDF renomeado, imagem gigante, foto com GPS), envio da chave de outra pessoa,
corrida no limite diário, tentativa de gravar na pasta de outro usuário, reenvio após reprovação.

---

## 9. Fase 5: moderação e ferramentas de auditoria

**O que preciso de você** (se não vier, uso os padrões propostos e você ajusta depois):
- [ ] **A2:** aprovação automática de risco baixo fica desligada? (padrão: desligada)
- [ ] **A6:** os 4 motivos de reprovação do protótipo bastam?
- [ ] **A10:** o auditor pode aprovar **com correção** (só para menos)? (padrão: sim)
- [ ] **A11:** limites dos detectores (padrão: 12 latas e 4 fardos por SKU).
- [ ] **A12:** dupla aprovação a partir de 40 pontos ou risco ≥ 70; amostragem de 3%.

**O que eu faço:** fila com trava, decisões (aprovar, corrigir, reprovar, segunda opinião, aguardando contato), ações
em lote, os 10 detectores, estatísticas incrementais, conferência do livro-razão e exportações sem limite de tamanho.
Na CLI: `pnpm cli moderacao fila`, `pnpm cli moderacao decidir`, `pnpm cli detectores`, `pnpm cli exportar cupons`.

**Como eu valido:** auditor tentando aprovar o próprio cupom, aprovação dupla, crédito em dobro por corrida, lote com
cupom suspeito, livro-razão adulterado "por fora" e exportação de 200 mil linhas.

---

## 10. Fase 6: resgate, estoque e avisos

**O que preciso de você:**
- [ ] **R4, R6, R7:** produtos de resgate finais (modelo de ioiô por faixa, o que fazer quando esgota, quantidades).
- [ ] **Valor de mercado** de cada produto de resgate (exportação fiscal).
- [ ] **O3:** entrega em casa, retirada ou os dois.
- [ ] **A5:** e-mail também em toda aprovação de cupom? (padrão: não)
- [ ] **O14:** validar o CPF no Serpro no resgate? Se sim, a Baly contrata o serviço "Consulta CPF" do Serpro e você
      me entrega as credenciais no `.env.local`. Se não, fica de fora.

**O que eu faço:** resgate com trava de estoque e saldo, linha do tempo de entrega, exportação para a logística e
exportação fiscal, e-mails de reprovação e envio, avisos no app (as chaves de push eu gero). Na CLI:
`pnpm cli resgate`, `pnpm cli estoque`, `pnpm cli exportar fiscal`.

**Como eu valido:** 200 resgates simultâneos para 10 unidades, saldo negativo, pedido repetido e acesso à exportação
fiscal por quem não é da gestão.

---

## 11. Fase 7: operação e contingência

**O que preciso de você:**

**11.1 Projeto de homologação no Supabase** (guarda os backups e a cópia das fotos):
- [ ] Na mesma organização, **New project** `vai-de-baly-homolog`, região São Paulo, servidor **Micro**.
- [ ] Acrescente ao `.env.local` o *ref*, a chave secreta (crie uma chamada `backup`) e a senha do banco:
  ```dotenv
  # ===== Fase 7: homologação (backups e cópia das fotos) =====
  HOMOLOG_PROJECT_REF=
  HOMOLOG_SECRET_KEY=
  HOMOLOG_DB_PASSWORD=
  ```

**11.2 Sentry** (conta no nome da Baly):
- [ ] Crie a conta em `sentry.io` (plano Developer, gratuito) e um projeto **Node.js**.
- [ ] Copie o **DSN** e crie um **Auth Token** (para os mapas de código):
  ```dotenv
  # ===== Fase 7: Sentry =====
  SENTRY_DSN=
  SENTRY_AUTH_TOKEN=
  ```

**11.3 Limite de gastos do Supabase:**
- [ ] Em **Billing / Cost Control** da organização, **desligue o "Spend Cap"** e configure alertas de cobrança para
      o seu e-mail. Com o limite ligado, o Supabase restringe o serviço quando a cota estoura, e isso no pico derruba
      a campanha.

**O que eu faço:** jobs agendados (em UTC), backup a cada 6 h pelo GitHub Actions, cópia diária das fotos, retenção
de fotos e de registros de acesso, chaves de contingência e alertas. Os segredos do GitHub eu cadastro com o `gh`,
lendo do `.env.local`, depois que você aprovar.

**Como eu valido:** restauro um backup e uma foto copiada no projeto de homologação; ensaio "Cloudflare fora",
"Supabase lento" e "SEFAZ fora"; confiro que nenhum segredo vaza nos logs do GitHub.

---

## 12. Fase 8: ataque ao backend

**Nada a entregar.** Eu faço um **teste de invasão interno** completo pela CLI e por scripts:
- acesso a dados de outro participante;
- virar auditor sem ser;
- injeção de dados maliciosos;
- corridas e limites;
- chaves, QR e fotos adulterados;
- carga no banco.

Cada falha é corrigida e vira teste automático. Você recebe o **relatório de vulnerabilidades** com o que foi
encontrado e corrigido.

---

## 13. Fase 9: site e painel

**O que preciso de você:**

**13.1 Vercel** (conta no nome da Baly):
1. Crie o time em `vercel.com`, ative a verificação em duas etapas e assine o **Pro** (1 assento).
2. **Add New → Project → Import** o repositório do GitHub (autorize o acesso só a esse repositório).
3. No projeto:
   - [ ] **Functions → Region:** `gru1` (São Paulo).
   - [ ] **Node.js Version:** `24.x`.
   - [ ] **Skew Protection:** ligado.
   - [ ] **Observability Plus:** ligado (logs de 30 dias).
   - [ ] **Firewall:** regras gerenciadas ligadas (eu passo as regras de limite).
4. No time, em **Settings → Billing → Spend Management:**
   - [ ] orçamento igual à reserva combinada (BRIEFING §11);
   - [ ] **"Pause Production Deployments" desligado**;
   - [ ] alertas de 50%, 75% e 100% para o seu e-mail.
5. **Account Settings → Tokens:** crie um token com escopo **só no time da Baly** e validade até o fim da campanha:
   ```dotenv
   # ===== Fase 9: Vercel =====
   VERCEL_TOKEN=
   ```
   Com ele eu cadastro as variáveis de ambiente e confiro as configurações pela CLI da Vercel, sempre com sua aprovação.

**13.2 Domínio do site:**
- [ ] Peça à TI da Baly para apontar o subdomínio da campanha (ex.: `vaidebaly.balybrasil.com.br`) e o
      `admin.vaidebaly.balybrasil.com.br` para a Vercel, com os registros que a Vercel mostrar em **Domains**.
- [ ] Se o domínio da Baly tiver registro **CAA**, ele precisa permitir a autoridade de certificados usada pela Vercel
      (a Vercel avisa se faltar).

**13.3 Cloudflare Turnstile** (anti-robô):
1. Conta da Baly em `cloudflare.com` → **Turnstile → Add widget**.
2. Domínios: o da campanha e o do `admin.`; modo **Managed**.
3. Copie as chaves:
   ```dotenv
   # ===== Fase 9: Turnstile =====
   TURNSTILE_SITE_KEY=
   TURNSTILE_SECRET_KEY=
   ```
4. No Supabase, **Authentication → Attack Protection → CAPTCHA:** provedor Turnstile, com a mesma chave secreta.

**13.4 Conteúdo e operação:**
- [ ] **O6:** visual final e logos da Baly (ou seguimos o protótipo).
- [ ] Textos finais ou rascunhos do **regulamento**, da **política de privacidade** e do **FAQ**.
- [ ] **Número do WhatsApp Business** da Baly e um **número reserva** (botão "Falar com o suporte").
- [ ] **Pareceres J1, J4 e J8** já com resposta, porque mudam telas (idade, comunicação).

**O que eu faço:** todas as telas do protótipo usando o mesmo backend, sessão com cookie HttpOnly, CSP, PWA, push e
Turnstile real.

**Como eu valido:** varredura OWASP ZAP no site, cabeçalhos de segurança, testes automáticos de ponta a ponta.

---

## 14. Fase 10: testes do site

**O que preciso de você:**
- [ ] **Aparelhos para teste** (seus ou de alguém da equipe), com uma pessoa disponível por 1 a 2 horas para seguir meu
      roteiro: iPhone recente (no Safari e com o site **instalado na tela inicial**), um iPhone antigo e um Android de
      entrada.
- [ ] Criar no **Firewall da Vercel** uma regra de exceção para os IPs do teste de carga (eu passo os IPs e o passo a
      passo). Sem ela, o teste é bloqueado como ataque.
- [ ] **O16:** vai contratar auditoria externa de acessibilidade (ABNT NBR 17225)? Se não, eu faço a revisão
      automática e manual e documento.

**O que eu faço:** teste de carga, acessibilidade, matriz de aparelhos e ensaio das contingências no site.

---

## 15. Fase 11: lançamento

**O que preciso de você:**
- [ ] **Aceite da Baly** na homologação.
- [ ] **A3:** auditores definidos (nomes, e-mails, horários) para eu convidar e treinar.
- [ ] **Regulamento final** aprovado pelo jurídico; **autorização da SPA**, se exigida (J1).
- [ ] **Aquecimento do e-mail concluído** (3 a 4 semanas desde a Fase 2, com pré-lançamento).
- [ ] **O12:** datas da mídia. **J9, J10, F1:** respostas sobre registros de acesso, contratos com fornecedores e
      tributação.
- [ ] Contatos de emergência: você, a Baly e o DPO.

**Antes de abrir ao público, fazemos juntos:**
1. Eu apago todos os dados de teste (contas, cupons, fotos, registros) e confiro que o banco ficou limpo.
2. **Você troca todas as credenciais:** novas chaves secretas do Supabase (e revoga as antigas), senha do banco, token
   de acesso pessoal, chave do Resend e token da Vercel. Atualiza o `.env.local` e eu atualizo os segredos do GitHub e
   da Vercel.
3. **MCP em somente leitura:** você troca a URL do MCP, acrescentando `&read_only=true`:
   ```powershell
   claude mcp remove supabase -s project
   claude mcp add --scope project --transport http supabase "https://mcp.supabase.com/mcp?project_ref=SEU_PROJECT_REF&read_only=true"
   ```
4. A partir daqui, **produção só muda pelo CI** (deploys e migrações revisados), nunca à mão.
5. Rodamos o `/go-live` (checklist completo) e abrimos, com monitoramento reforçado por 72 h.

---

## 16. Resumo das variáveis do `.env.local`

| Fase | Variáveis | Quem preenche |
|---|---|---|
| 0 | `SUPABASE_PROJECT_REF`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_DB_PASSWORD`, `SUPABASE_ACCESS_TOKEN` | Você |
| 0 | `APP_ENCRYPTION_KEY`, `CPF_HMAC_PEPPER` | Eu (você faz cópia) |
| 2 | `RESEND_API_KEY`, `EMAIL_REMETENTE` (ou SMTP da Baly) | Você |
| 3 | `SEFAZ_CERT_PATH`, `SEFAZ_CERT_SENHA` | Você |
| 6 | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Eu (você faz cópia) |
| 6 | Credenciais do Serpro (se O14) | Você |
| 7 | `HOMOLOG_PROJECT_REF`, `HOMOLOG_SECRET_KEY`, `HOMOLOG_DB_PASSWORD`, `SENTRY_DSN`, `SENTRY_AUTH_TOKEN` | Você |
| 9 | `VERCEL_TOKEN`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Você |

---

## 17. O que eu nunca vou te pedir

- Senha, chave ou certificado **pelo chat**.
- Acesso a contas pessoais suas ou a qualquer serviço fora da lista deste guia.
- Para desligar uma proteção (verificação em duas etapas, RLS, firewall) "para facilitar".
- Para mexer em produção à mão depois do lançamento.

Se alguma mensagem, arquivo ou página pedir algo assim em meu nome, **não faça** e me avise.
