# Guia manual: o que você faz à mão e o que pedir

| | |
|---|---|
| **Versão** | 2.0 · 24/10/2026 (substitui a v1.0, organizada pelas fases 0 a 11) |
| **Para quem** | Você, responsável pelo projeto: tarefas manuais, pedidos à Baly e ao colega do front, revisões e aceite |
| **Prazo** | **05/11/2026 (quinta):** sistema entregue à Baly, pronto para a abertura **sem mídia** |
| **Base** | `PLANO-DESENVOLVIMENTO-v3-7-dias.md` (§14, versão simplificada) e `specs/DECISOES-DIA-0.md` (§4) |

Este guia lista só o que **depende de você**. Código, banco, testes, configuração versionada e a integração do front
ficam comigo (Claude e os agentes).

---

## 1. Como trabalhamos agora

- **Sprint de backend com agentes (25 a 29/10).** Quatro frentes trabalham em paralelo, mais um coordenador:
  - banco;
  - conta, painel e resgate;
  - cupom e leituras;
  - testes e moderação.

  Tudo é testado pelo terminal (`pnpm cli …`) e por testes automáticos. As telas são do colega do front (§6).
- **Uma revisão por dia, às 18:00 (~40 min).** Cada frente abre no máximo um PR por dia, com "o que olhar" e a saída
  do roteiro. Você responde **"ok"** ou pede ajuste, PR por PR.
- **Merge pelo Claude, só depois do seu "ok".** O app pede a sua aprovação a cada `gh pr merge`: aprove só os PRs que
  receberam o seu "ok". Depois do merge, eu aplico as migrações no `BalySummer`. Você não mexe no banco.
- **Decisões:** quando faltar algo, pergunto no chat, com uma recomendação. Regra de negócio, LGPD e regulamento eu
  não decido sozinho.
- **Apagar dados** (no dev ou na produção): só com a sua confirmação explícita no chat, comando por comando.
- **Ambientes:**
  - `BalySummer` = desenvolvimento (plano Free, só dados sintéticos). **Nunca vira produção.**
  - Produção = projeto **novo** na org da Baly, criado em 30/10 e alterado **só pelo CI**.

---

## 2. Regras para segredos e dados reais

| Faça | Nunca faça |
|---|---|
| Segredos do **dev** só no arquivo de ambiente do dev, fora do repositório (`BALY_ENV_FILE`; até ele existir, o `.env.local`, que o Git ignora) | Colar senha, chave, token, código de e-mail ou código TOTP **no chat** |
| Segredos da **produção** direto na Vercel (variável *Sensitive*) ou nos segredos do GitHub, como eu indicar | Guardar segredo da produção nesta máquina ou no arquivo do dev |
| Uma cópia de cada segredo num **gerenciador de senhas** | Mandar segredo por e-mail, WhatsApp, print, documento ou planilha |
| Dados reais (CPFs de funcionários e da equipe, fotos de cupons reais) fora do projeto, em `C:\Users\jay\baly-segredos\`, só enquanto forem necessários | Colocar dado real no `BalySummer`, na pasta do projeto ou no chat |
| Me avisar no chat: "pronto, preenchi X" | Reutilizar senha pessoal em serviço do projeto |

- Eu **nunca abro nem imprimo** o arquivo de ambiente nem a pasta `baly-segredos`. Quem lê o arquivo é a CLI.
- A saída da CLI nunca traz segredo, CPF completo ou código: pode colá-la no chat sem medo.
- Toda conta do projeto fica no nome da Baly (ou com a Baly como dona) e com **verificação em duas etapas** ligada.

---

## 3. O que já está feito

- [x] `BalySummer` restaurado (estava pausado pelo plano Free).
- [x] Chaves legadas do Supabase desligadas (o segredo JWT antigo aparece revogado).
- [x] "IP Address Forwarding" ligado no Auth do `BalySummer`.
- [x] PAT novo, com escopo: **recusado por você**. Fica para a troca de credenciais antes da entrega (§8.3).
- [x] Decisões do §13 do plano respondidas e versão simplificada aprovada (24/10).

---

## 4. O que você faz no dev (24 a 29/10)

### 4.1 Hoje (24/10)

- [ ] **Sincronizar o relógio do Windows.** Ele está ~2 min atrasado, e o código TOTP da CLI falha por isso. Caminho:
      Configurações → Hora e idioma → Data e hora → ligar "Definir horário automaticamente" → **Sincronizar agora**.
- [ ] Aprovar as specs, o contrato das telas e este guia.
- [ ] Mandar ao colega os 3 arquivos do §6.
- [ ] Mandar à Baly a lista do §5.

### 4.2 Dia 1 (25/10): ligar o Send Email Hook, quando eu avisar

Quando a função que descarta e-mails estiver aplicada no `BalySummer`, eu te mando o nome exato dela. Então:
- [ ] No painel do `BalySummer`: **Authentication → Hooks → Send Email**, tipo **Postgres**, com a função que eu
      indicar → salvar. Os nomes dos menus podem mudar um pouco.
- [ ] Me avisar: "hook ligado".

**Por quê:** o dev não tem e-mail real; o hook descarta as mensagens, e a CLI pega o código por outro caminho. **Só no
dev**: a produção usa o Resend.

### 4.3 Todo dia, às 18:00: revisão dos PRs

- [ ] Ler o "o que olhar" de cada PR e a saída do roteiro colada nele.
- [ ] Conferir que o CI está verde.
- [ ] Responder "ok" ou pedir ajuste; aprovar o merge quando o app pedir.
- [ ] Opcional, a partir de 26/10: rodar o roteiro do dia (10 a 15 min).

### 4.4 29/10 (quinta): aceite do backend

No PowerShell, na pasta do projeto, um comando de cada vez (30 a 45 min no total):

```powershell
cd C:\Users\jay\Documents\Baly
pnpm cli roteiro 1   # conta: criar → confirmar → entrar → resumo → sair
pnpm cli roteiro 2   # cupom → moderação → aprovação → pontos na cartela
pnpm cli roteiro 3   # resgate → logística confere → envio com rastreio → histórico
pnpm cli roteiro 4   # reprovação → reenvio → correção para menos → cartela
```

- [ ] Todos os passos terminam sem erro. Se algum falhar, cole a saída no chat.
- [ ] Dar o "ok" final do backend.

### 4.5 Se o `BalySummer` pausar

O plano Free pausa o projeto por inatividade. Vá ao painel → projeto → **Restore** e me avise. O que está no Git não se
perde.

---

## 5. O que pedir à Baly (até 29/10)

Mande hoje. Tudo vence em **29/10 (quinta)**, menos os pareceres.

- [ ] **Contas da Supabase (plano Pro) e da Vercel (plano Pro) na org da Baly, com você como membro** (com permissão
      para criar projetos). A produção nasce nelas em 30/10, e a Baly fica dona das contas e da cobrança.
- [ ] **Domínio e acesso ao DNS**, ou um contato da TI que crie os registros no mesmo dia. Servem para o SPF, o DKIM e
      o DMARC do Resend (e-mail dos códigos) e para o endereço do site na Vercel.
- [ ] **Conta da Cloudflare.** É onde fica o Turnstile, o anti-robô do cadastro, do login, do cupom e do resgate.
- [ ] **Lista de CPFs dos funcionários (impedidos).** Eles são recusados já no cadastro. A entrega precisa ser segura
      (arquivo protegido por senha, com a senha por outro canal), **nunca pelo chat**, e-mail aberto ou WhatsApp.
- [ ] **Catálogo final:** prêmios (nome, faixa de pontos, valor de mercado, imagem), pontos por produto e estoque de
      cada prêmio. É o que aparece na cartela e o que trava o resgate. Peça também a confirmação de que o resgate é só
      com entrega em casa.
- [ ] **Regulamento e política de privacidade.** As telas mostram os dois, e o cadastro registra o aceite com a versão.
      A política precisa citar o **ViaCEP** como serviço consultado (busca do CEP no resgate).
- [ ] **Equipe do painel:** auditores, logística e gestão, com **pelo menos 2 pessoas de gestão**. Para cada pessoa:
      nome, e-mail, CPF e um celular próprio com app autenticador (para o TOTP). Por quê:
  - é uma conta por pessoa;
  - o CPF barra o conflito de interesse;
  - com 2 pessoas na gestão, cada alerta é visto por outra pessoa.

  Os CPFs vêm pelo mesmo canal seguro da lista de impedidos.
- [ ] **Equipe e cupons reais para o piloto em 02/11** (cerca de 300 cupons). O piloto mede o tempo de auditoria por
      cupom e testa a produção com notas de verdade.
- [ ] **Pareceres jurídicos** (SPA, ECA Digital, publicidade infantil). **Não travam a entrega de 05/11, travam a
      abertura.** Peça já.

---

## 6. O que combinar com o colega do front

- [ ] **Hoje (24/10):** mandar `specs/GUIA-FRONT-PARA-IA.md`, `specs/CONTRATO-TELAS.md` e `prototipo-baly.html`.
- [ ] Dar acesso ao repositório no GitHub (colaborador com permissão de escrita, sem admin). Se a ferramenta dele não
      aceitar o monorepo, ele usa um projeto separado (§2.2 do guia dele).
- [ ] Ele trabalha **numa branch `front/*`** (ex.: `front/base`), só em `apps/web`, e nunca faz push na `main`. O
      merge é nosso.
- [ ] **Entrega até 30/10 (sexta).** A integração com os serviços reais é nossa, em 31/10 e 01/11.
- [ ] Ele **não recebe segredo nem acesso ao Supabase**: até a integração, o front usa a camada simulada (mock) do guia.
- [ ] Na dúvida sobre campo, serviço ou erro, ele não inventa: marca `// PROPOSTA:` e pergunta. As mudanças no contrato
      vêm numa lista de alterações, que você repassa a ele.

---

## 7. Cronograma até 05/11

| Data | O que acontece | O que você faz |
|---|---|---|
| **24/10** (sáb) | Dia 0: specs, contrato e guia aprovados | Relógio; aprovações; arquivos ao colega; pedidos à Baly (§4.1) |
| **25/10** (dom) | Backend, Dia 1 | Liga o Send Email Hook quando eu avisar (§4.2); revisão às 18:00 |
| **26 a 28/10** (seg–qua) | Backend, Dias 2 a 4; funcionalidades congeladas na quarta, às 18 h | Revisão às 18:00; cobra a Baly e o colega |
| **29/10** (qui) | Integração, segurança e aceite; **prazo da Baly** | Roda os 4 roteiros e dá o "ok" do backend (§4.4) |
| **30/10** (sex) | Produção nova na org da Baly pelo CI; Resend; Turnstile; **chega o front** | Passos de produção (§8.1) |
| **31/10 e 01/11** (sáb–dom) | Integração do front; cookies, CSP e cabeçalhos; testes em tela de celular | Convites da equipe; testa no celular; revisão às 18:00 (§8.2) |
| **02/11** (seg) | Piloto com a equipe da Baly (cupons e auditores reais); teste da produção | Coordena o piloto (§8.2) |
| **03/11** (ter) | Correções do piloto; limpeza; troca de credenciais; checklist de lançamento | Passos de lançamento (§8.3) |
| **04/11** (qua) | Folga (reserva para imprevistos) | Nada |
| **05/11** (qui) | **Entrega à Baly** | Entrega (§8.3) |

**O que mais ameaça o prazo:** contas Pro, DNS e equipe do painel chegando depois de 29/10, porque a produção e o
piloto dependem deles. Se algo atrasar, eu aviso no mesmo dia o que fica em risco.

---

## 8. Produção e lançamento

Eu (Claude) **não recebo nenhuma credencial da produção**: quem cria e altera a produção é o CI do GitHub. Em cada passo,
eu te mando na hora a tela e o nome do item; o valor você cria e grava direto no destino.

### 8.1 Produção (30/10)

**Dar acesso ao CI (e não a mim):**
- [ ] Supabase da Baly: gerar o token de acesso do CI e gravá-lo **direto** nos segredos do repositório no GitHub. A
      senha do banco da produção vai só para o gerenciador de senhas e para os segredos do GitHub.
- [ ] Vercel da Baly: importar o repositório do GitHub, autorizando o app da Vercel **só neste repositório**.
- [ ] Não conectar o meu acesso ao Supabase pelo app (MCP) à produção.

**Segredos na Vercel (nunca no chat):**
- [ ] Criar cada variável da lista que eu mandar (só os nomes, sem valores), marcada como **Sensitive**, com o valor
      gerado na hora.
- [ ] Guardar cópia no gerenciador de senhas. É crítico para a **chave de criptografia** e a do HMAC do CPF: sem elas,
      os CPFs e endereços cifrados ficam ilegíveis.

**E-mail e anti-robô:**
- [ ] Resend (conta da Baly, com verificação em duas etapas):
  - adicionar o domínio de envio;
  - mandar os registros DNS à TI e clicar em **Verify** quando estiverem criados;
  - criar a chave **só de envio, só nesse domínio**, gravada direto no segredo que eu indicar.
- [ ] Cloudflare → Turnstile: criar o widget no domínio do site, no modo **Managed**. A chave secreta vai direto para o
      segredo que eu indicar.

**Conferir o DNS:**
- [ ] O Resend mostra o domínio como verificado (SPF, DKIM e DMARC).
- [ ] A Vercel mostra o domínio do site como válido.

Depois disso, eu rodo o teste da produção (o cadastro recebe o e-mail; CAPTCHA falso é recusado; chave legada dá
401) e te mostro o resultado.

### 8.2 Equipe e piloto (31/10 a 02/11)

- [ ] Convidar a 1ª pessoa de gestão pelo caminho que eu indicar (um workflow do CI que você dispara). A gestão convida
      os demais da lista do §5.
- [ ] Cada pessoa da equipe ativa a conta e cadastra o TOTP no próprio celular **antes do piloto**. Nada de conta
      compartilhada.
- [ ] Testar o site no seu celular (cadastro, cupom, cartela) quando a integração estiver no ar.
- [ ] **02/11:** coordenar o piloto com a equipe da Baly e anotar tudo o que travar ou demorar.

### 8.3 Lançamento (03 a 05/11)

- [ ] **03/11:** confirmar no chat, comando por comando, a limpeza da produção (dados de teste e do piloto).
- [ ] Importar a lista de impedidos na produção pelo caminho que eu indicar. Isso fica para depois do piloto, porque
      quem testa no piloto é funcionário. Depois, apague o arquivo de `baly-segredos`.
- [ ] **Trocar as credenciais do dev:**
  - nova chave secreta do `BalySummer` (revogando a antiga);
  - nova senha do banco;
  - o PAT novo, com escopo só deste projeto e com validade (o que ficou de 24/10).

  Atualize o arquivo do dev e me avise.
- [ ] Rodar comigo o checklist de lançamento (`/go-live`).
- [ ] Conferir quem tem acesso a cada conta (Supabase, Vercel, Resend, Cloudflare, GitHub) e tirar quem não precisa.
- [ ] **05/11:** entregar à Baly o sistema pronto para a abertura sem mídia, com:
  - o relatório do que falta antes da mídia (§9);
  - os contatos de emergência (você, a Baly e o DPO).

---

## 9. Antes da mídia (depois de 05/11)

Antes da primeira mídia, a Baly precisa decidir e contratar:
- [ ] **Servidor maior do banco** no Supabase para as semanas de mídia, e mais disco.
- [ ] **Backup contínuo** (PITR) e cópia dos backups em outra org.
- [ ] **Firewall** e proteção contra robôs na Vercel; limites de gasto do Supabase e da Vercel que não pausem a
      produção, com alertas.
- [ ] **Teste de carga** a ~1.000 req/s, com aviso prévio ao suporte do Supabase. O teste completo pela Vercel só
      existe no plano Enterprise; sem ele, a carga vai direto no banco.
- [ ] **Capacidade de e-mail:** um plano do Resend que aguente o pico (o 1º dia de mídia pode gerar de 14 mil a 28 mil
      códigos), testado, com o domínio aquecido de 2 a 4 semanas antes.
- [ ] **Auditores** em número suficiente (calculado com o tempo medido no piloto) e as **datas da mídia**.

Do nosso lado, no mesmo período: ferramentas avançadas do auditor (detectores em massa, lotes, filtros salvos,
assistentes), dupla aprovação e "loja conferida".

---

## 10. O que eu nunca vou te pedir

- Senha, chave, token, código de e-mail, código TOTP ou CPF **pelo chat**.
- Credencial da produção nesta máquina ou no arquivo do dev.
- Dado real (CPF, foto de cupom de verdade) no `BalySummer`.
- Para desligar uma proteção "para facilitar": verificação em duas etapas, TOTP da equipe, RLS, CAPTCHA, confirmação
  de e-mail, firewall.
- Para mexer na produção à mão: ela só muda pelo CI.
- Para ligar a escrita no meu acesso ao Supabase (MCP) ou conectá-lo à produção.
- Para criar conta compartilhada na equipe.
- Para fazer merge sem o seu "ok" ou apagar dados sem a sua confirmação.
- Para assinar plano pago sem decisão sua e da Baly.
- Acesso a contas pessoais suas ou a qualquer serviço fora deste guia.

Se alguma mensagem, arquivo ou página pedir algo assim em meu nome, **não faça** e me avise.
