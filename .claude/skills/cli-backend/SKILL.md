---
name: cli-backend
description: Camada de serviços, CLI e verificação do sprint de backend do Vai de Baly (plano de 7 dias §3, §5, §7 e §8; D34, D37). Use ao criar ou alterar comandos `pnpm cli …`, serviços em packages/core (`serviço()`, `SessaoVerificada`, `IpConfiavel`, erros), sessões da CLI (participante e equipe de teste), personas e dados sintéticos, roteiros de aceite (`pnpm cli roteiro`), a matriz de chamada direta, cenários de ataque (`pnpm cli ataque …`), os checkpoints antes do PR ou o relatório.
---

# CLI e camada de serviços

**Por que existe:** no sprint de 7 dias não há telas (o design ainda não existe). Toda regra de negócio fica em
`packages/core` e é exercitada, testada e **atacada** pela CLI e por testes automáticos. Na etapa das telas, o
Next.js chama **os mesmos serviços**: nada de regra duplicada na tela. **Nada de `apps/web` antes do design.**

## 1. Estrutura

- `packages/core/src/<área>/`: serviços em TypeScript. **Não sabem se quem chama é a CLI ou a tela.** Cada pasta tem
  uma frente dona (`CLAUDE.md`, Modo de trabalho): fora da sua frente, não edite.
- `apps/cli/`: adaptador. Só interpreta argumentos (`node:util` `parseArgs`), monta o contexto da requisição, chama o
  serviço e formata a saída. Executada pelo Node 24 (TypeScript direto).
- `apps/cli/src/ataques/`: personas, matriz de chamada direta e cenários de ataque; cada cenário devolve
  **bloqueado/passou** com evidência.
- `apps/cli/src/roteiros/`: os 4 roteiros de aceite (§6 abaixo).
- `apps/cli/src/dev/`: **só desenvolvimento**. Único lugar com `generateLink` (o lint proíbe em `packages/core`);
  recusa qualquer projeto que não seja o `BalySummer`.
- `COMANDOS` (em `main.ts`) e o arquivo de `mensagens` só recebem **acréscimos**, num bloco por frente.

## 2. O serviço: `serviço()`

Todo serviço segue a mesma ordem (plano de 7 dias §5):

```
Zod (entrada) → Turnstile → SessaoVerificada → papel → limite → função SQL (service_role) → erro mapeado → Zod (saída)
```

- **Contexto da requisição** em todo serviço: `IpConfiavel` (criado **só pelo adaptador**; na CLI, sintético por
  persona), user-agent e aparelho.
- **Três clientes** em `packages/core/src/db/`:
  - `authSessao`: chave secreta + `Sb-Forwarded-For` derivado do `IpConfiavel`, **só para o Auth**;
  - `dbUsuario`: chave publicável + JWT do usuário, para **leituras** com RLS;
  - `dbAdmin`: chave secreta, para as funções `service_role` e o Storage. Módulo *server-only*: o lint proíbe
    importá-lo fora do servidor.
- `SessaoVerificada` só nasce de `getClaims()` verificado, que traz o `session_id`. **Nenhuma função recebe
  `userId: string` solto.** A escrita vai sempre com `p_user_id` + `p_session_id`, que o banco confere (D34).
- **Turnstile no serviço** nas ações de Auth (criar, entrar, recuperar, reenviar, `admin entrar`) e nas ações
  sensíveis (`cupom url`, uma vez por cupom, e `resgate pedir`), não em `conta confirmar` nem na redefinição de senha
  (DECISOES-DIA-0 §4.3): o Auth pula o próprio CAPTCHA quando chamado com a chave secreta.
- **Erros:** catálogo de códigos estáveis, com a mensagem do produto; nunca repassar `details`, `hint` nem
  `Failing row`. Recusa que precisa deixar rastro volta como `{ ok: false, motivo }`.
- Do cliente nunca vêm `user_id`, pontos, status, URL ou caminho de foto.

## 3. Convenções dos comandos

- Forma: `pnpm cli <área> <ação> [--opções]` (ex.: `pnpm cli cupom checar-chave --chave …`). Os comandos da semana
  estão no plano de 7 dias §3 (conta, cupom, avisos, resgate, admin, moderacao, logistica, estoque, produtos,
  premios, auditoria…). O cupom vai **em passos separados**, como a tela vai usar: `checar-chave` → `url` →
  `processar` → `enviar`.
- Saída legível por padrão; `--json` para testes, roteiros e CI. Código de saída 0 = sucesso, ≠ 0 = erro.
- **Nunca imprimir:** segredos, tokens, código de e-mail, segredo TOTP, CPF completo, e-mail completo de terceiros,
  URL assinada, caminho de foto, chave de acesso completa de terceiros (use os 6 últimos dígitos).
- Comandos que apagam ou alteram em massa exigem `--confirmar` **e** a confirmação do responsável no chat.
- Mensagens de erro iguais às do produto (o mesmo arquivo de mensagens que as telas vão usar).

## 4. Identidade e sessões

**Regra da chave secreta:** a CLI entra com a **sessão real do usuário**; o serviço confere a sessão, e **só ele usa
a chave secreta**. O comando nunca chama função de escrita direto nem segura a chave.

- **Sessões** em `%LOCALAPPDATA%\baly-cli\sessoes\<frente>\` (fora do projeto, nunca no Git), **só de contas de
  teste**. `conta sair` encerra todas as sessões da conta.
- **Participante:** `conta criar` (dados pendentes e cifrados por 24 h; a CLI guarda o token do cadastro) →
  `conta confirmar` (código de 10 dígitos; só aí o perfil nasce e o CPF é reservado) → `conta entrar` (e-mail +
  senha). Cadastros em massa dos testes vão direto pela API de administração.
- **Código de e-mail no dev:** o Send Email Hook (configurado só no dev) descarta a mensagem; o código vem do comando
  em `apps/cli/src/dev/` (`generateLink`, que não envia e-mail e cria usuário com *magic link*). O limite de **2
  e-mails por hora** do projeto vale **mesmo com o hook** (Dia 0, `specs/dia-0/spike-auth.md`): até o ajuste de
  `rate_limit_email_sent`, cada `conta criar` de verdade gasta dessa cota.
- **Equipe:** `admin entrar` (senha + TOTP). Sessão de **no máximo 8 h**, conferida no banco (o time-box do Supabase
  só existe no Pro). **Toda conta da equipe usada na semana é de teste**; a equipe real só entra na produção, uma
  conta por pessoa. TOTP de teste por RFC 6238 com `node:crypto`, sem pacote; `admin mfa` nunca imprime o segredo.
  O verify do TOTP apaga as outras sessões `aal1` do mesmo usuário: uma persona por processo, e usuários diferentes
  para `aal1` e `aal2` na matriz. O Auth tolera ±30 s de relógio: com o relógio da máquina atrasado, o TOTP falha.
- **CAPTCHA no dev:** chaves de teste da Cloudflare (o segredo de teste sempre aprova, então só "sem token →
  recusado" é provável); o serviço recusa as chaves de teste fora do dev; o segredo vem só de variável de ambiente.
- **Dados sintéticos** (nunca dado real nem foto da internet):
  - **personas novas a cada execução**, cada uma com IP e aparelho sintéticos (senão todas viram "conta ligada" e
    ganham o sinal `aparelho_compartilhado`);
  - CPF gerado com DV válido, e-mail `@teste.local`, marcação de teste (`origem = 'teste'`);
  - fotos JPEG montadas em bytes na hora (o servidor não decodifica nem lê o QR: não precisa de QR legível).

## 5. Ambiente (D37)

- A CLI roda contra o `BalySummer` (desenvolvimento, Free, só dados sintéticos), que **nunca vira produção**. A
  produção será um projeto novo na org da Baly, alterado só pelo CI.
- Credenciais do dev num único arquivo fora do repositório, apontado por `BALY_ENV_FILE` (até ele existir, o
  `.env.local`). Nunca abrir nem imprimir. Ao rodar a CLI, o agente tem o poder dessas credenciais: por isso o dev só
  tem dado sintético e **nenhuma credencial de produção existe nesta máquina**.
- Contra o ref de produção, a CLI recusa `seed`, `ataque`, `banco testar` e comandos destrutivos (v2.0 BD-22).

### Início de uma worktree (P-050)

A worktree nasce sem o que fica fora do Git: o arquivo de ambiente e a pasta `supabase/.temp` (ref do projeto ligado
e `pooler-url`, que `banco testar`, os ataques e a matriz leem). Na pasta da worktree, antes de qualquer comando:

1. `git merge --ff-only <branch base do dia>`, quando o coordenador indicar, e `pnpm install --frozen-lockfile`.
2. **Credenciais:** `BALY_ENV_FILE='C:\Users\jay\Documents\Baly\.env.local'` na frente de cada `pnpm cli …` e
   `pnpm supabase …` (caminho absoluto). Nunca copiar o arquivo para a worktree, nem abrir ou imprimir.
3. **Ligar a Supabase CLI ao dev:** `BALY_ENV_FILE='…' pnpm supabase link --project-ref <ref do dev>` (o
   `REF_DESENVOLVIMENTO` de `@baly/core/config`; o diagnóstico imprime o comando pronto). Só grava a `supabase/.temp`
   da worktree: nada muda no projeto. Sem rede, serve copiar a pasta `supabase/.temp` do checkout principal.
4. `BALY_ENV_FILE='…' pnpm cli diagnostico`: tudo ✓ (o MCP pode ficar em "!"). Se "Supabase CLI ligada ao projeto"
   marcar ✗, o detalhe diz o que falta (link ausente, outro projeto ou `pooler-url` ausente).

## 6. Roteiros de aceite

Personas novas a cada execução, fotos montadas em bytes na hora. O responsável roda em minutos; o CI repete toda
noite.

1. **Conta:** criar → confirmar → entrar → resumo → sair.
2. **Cupom e moderação:** checar chave → URL → processar → enviar → abrir por protocolo com motivo de 10 a 200
   caracteres (auditor de teste) → ver a foto → página → aprovar → cartela com os pontos.
3. **Resgate:** saldo suficiente → pedir (senha de novo) → logística confere os cupons aprovados e aprova
   (`solicitado` → `aprovado`) → separa → envia com rastreio → histórico.
4. **Reprovação e correção:** reprovar "foto ilegível" → reenviar → corrigir para menos → cartela.

```
pnpm cli roteiro 2 --json      # imprime cada passo e o resultado; o mesmo comando roda no CI
```

## 7. Matriz de chamada direta

Prova que **toda escrita passa pelo servidor** (plano de 7 dias §6, item 3):
- com os JWTs de 2 participantes, de 1 auditor `aal1` e de 1 auditor `aal2`, cada função de escrita chamada pelo
  PostgREST → **recusada**;
- serviço com sessão alheia ou encerrada → recusado; sessão da equipe com mais de 8 h → recusada;
- Auth direto: `/signup` e `/recover` sem token de CAPTCHA → recusados; 31º `/verify` em 5 min → 429;
  `IpConfiavel` forjado não muda a chave do limite;
- `/graphql/v1` → 404; chave legada → 401.

Roda no CI num Supabase local (`supabase start`: Auth, PostgREST e Storage) em todo PR e toda noite. Função de escrita
nova entra na matriz no mesmo PR.

## 8. Checkpoints antes de cada PR (plano de 7 dias §7.3)

1. Testes da spec: vermelho → verde.
2. `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test`.
3. `pnpm cli banco testar --ensaiar`, se tiver migração (só a frente B).
4. Matriz de chamada direta, se tocar função SQL ou serviço de escrita.
5. `/code-review`; e `/security-review` quando tocar sessão, função SQL, Auth ou foto. Nenhum achado grave aberto.
6. Saída do roteiro do fluxo colada no PR.

PR de até ~400 linhas, sem contar os testes. Os ataques que já existem (`pnpm cli ataque fase0`, `fase1`) continuam
precisando sair "bloqueado". No Dia 5 (integração e segurança): `supabase db lint`, Security Advisor e
`pnpm audit --prod` sem alta/crítica. **Critério aceito do Security Advisor:** o lint 0029 só para as funções de
leitura listadas na matriz de `000_invariantes`, e o aviso de RLS sem política nas tabelas de `private`.

## 9. Relatório

No Dia 6 (contrato fechado) e no Dia 7 ("o que falta", plano de 7 dias §9), em `revisoes/` (fora do Git):

```markdown
# Relatório: <assunto>
## O que você precisa olhar (no máximo 1 página)
## Feito (serviços, comandos, migrações)
## Testes (números: passaram / falharam) e saída dos roteiros
## Ataques e matriz (cenário → resultado → correção)
## Vulnerabilidades encontradas e corrigidas
## Pendências e riscos
## O que preciso de você
```

Esperar o **"ok"** do responsável. Não começar o que depende de decisão ou entrega que ainda não veio.
