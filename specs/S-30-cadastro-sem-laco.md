# S-30 · Cadastro sem laço: o formulário não trava a saída, e a tela mostra a saída e a espera (P-385 l, P-388, P-382; 03/12/2026)

**Problema (P-385 l, P-388):** o SAC relatou 4 participantes presos no cadastro. Na produção (03/12), a limpeza roda e
os códigos chegam para quase todos (em 24 h, 115 contas concluídas e 16 esperando o código): não há falha no site
inteiro. Os relatos (1), (3) e (4) se explicam por um laço nos nossos contadores:
- refazer o "Crie sua conta" com o cadastro pendente não envia nada (`conta/cadastro.ts:115-117`), mas a tela diz
  "Enviamos um código…" (`FormVerificar.tsx:111`);
- mesmo assim, o formulário gasta 1 dos 3 envios por hora e 1 dos 5 por dia (`cadastro.ts:184-188`), antes de olhar o
  pendente;
- esses contadores são os mesmos do "Reenviar código" e do "Esqueci a senha" (`conta/regras.ts:73-91`): a saída trava
  junto, e o rodapé "60 segundos entre reenvios, até 3 por hora." (`FormVerificar.tsx:169`) não é verdade;
- os contadores do formulário somam em paralelo, mesmo depois de estourar (`nucleo/contadores.ts:64-68`;
  `conta_v2.sql:37-41`): insistir na hora bloqueada gasta o dia, e o bloqueio vai até a meia-noite;
- a saída que funciona ("Esqueci a senha" e depois "Entrar", S-29; só "Entrar" para quem já confirmou) não aparece na
  tela do código;
- o "Muitas tentativas" não diz até quando (P-382); o "Você pediu muitos códigos" diz "1 hora" até no limite do dia, e o
  botão chega a mostrar "Reenviar em 43000s" (`FormVerificar.tsx:71, 163`).

O relato (2) (o código não chega, nem com o reenvio) **não** se explica pelo laço: o "Reenviar código" com o cookie
manda o `resend` de verdade. Ele segue aberto (P-385 g; registro de entrega do Google; P-388 e).

**Revisão (03/12):** três desenhos comparados e duas revisões independentes. A opção (iii) da P-380 (o formulário
reenvia quando a senha digitada é a do pendente) saiu desta spec: ver o item 6.

## Decisões (03/12: o responsável aprovou tudo, com as recomendações)

Aprovados: o contador próprio, a contagem em sequência, o rodapé com os dois links, a espera no formato do login (com
as horas), o texto do núcleo sem o "em 1 hora" e a orientação ao SAC. A P-380 fica para depois.

1. **Contador próprio do formulário (muda a S01-06).** O "Crie sua conta" passa a contar em `cadastro_email_hora` (3 por
   hora) e `cadastro_email_dia` (5 por dia), por e-mail canônico, iguais em qualquer estado da conta (e-mail novo,
   pendente, conta confirmada). Deixa de gastar `envio_email_hora` e `envio_email_dia`, que ficam só para os envios
   pedidos ("Reenviar código" e "Esqueci a senha"). A faixa de IP (120 por minuto), o Turnstile e o intervalo de 60 s
   não mudam.
   - Efeito: refazer o formulário, até com senha vazada (P-385 d, em parte), não trava mais a saída. O rodapé "até 3 por
     hora" passa a ser verdade.
   - Sem enumeração: o formulário toca os mesmos contadores em todos os estados, e nenhum outro serviço os lê.
   - **Relaxamento declarado**, por caixa de e-mail. Por hora, de 3 para 4 e-mails (o 1º código e 3 reenvios). Por dia,
     de 5 para 6 no caso comum, porque refazer o formulário com o pendente não envia nada. No pior caso, 6 por hora e
     10 por dia: quando cada formulário faz um `signUp` novo (usuário do Auth apagado logo depois,
     `cadastro.ts:161-170`; pendente vencido com o usuário ainda lá, P-385 h). Pesa pouco na cota do Gmail (cerca de
     2 mil por dia; P-214).
   - **Revisão de 03/12:** o pior caso também se alcança de propósito, com variações do mesmo e-mail (`+sufixo`; pontos
     no Gmail). Os contadores usam o e-mail canônico, e o pendente e o Auth usam o e-mail digitado, então cada variação
     cria um usuário e manda um código para a mesma caixa. O teto continua o aprovado: 6 por hora e 10 por dia por caixa
     canônica (3 + 3 e 5 + 5).
   - Recomendação: aprovar. Alternativa: manter o contador dividido (o laço continua).
2. **Contagem em sequência no formulário.** A hora primeiro; o dia só conta se a hora passar, como já faz o reenvio
   (`regras.ts:82-89`). Os tetos não mudam. A recusa é `limite_excedido` com `aguarde_s` (até a hora cheia ou até a
   meia-noite de Brasília) e deixa uma linha no registro, sem dado pessoal (`limite: cadastro_email_hora` ou `_dia`).
   Hoje a recusa no limite não deixa linha (`nucleo/servico.ts:455-458`), o que dificultou a P-388. Recomendação:
   aprovar.
3. **Rodapé na tela do código (posição nova na tela do colega).** Abaixo de "60 segundos entre reenvios, até 3 por
   hora.": "Já tem conta? Entrar · Esqueci a senha", com palavras que já existem (`FormCadastro.tsx:259`;
   `FormEntrar.tsx:130`). Aparece sempre, sem depender do estado da conta.
   - Sem ele, quem confirmou e ficou sem perfil (o caso preso que existe hoje na produção) não vê saída na tela: o
     "Reenviar código" não manda nada para e-mail confirmado (P-383 d), e só o SAC orienta.
   - Ligação com a P-380: "Esqueci a senha" e depois "Entrar" concluem qualquer pendente válido, inclusive um plantado
     por outra pessoa, e o perfil nasce com os dados de quem plantou. O "Reenviar código", que já está nesta tela, leva
     ao mesmo resultado e ainda deixa a senha de quem plantou. O rodapé não cria esse caminho; mostra outro.
   - Opções: os dois links (recomendado); só "Já tem conta? Entrar"; nada (só a orientação do SAC).
4. **Espera real no aviso (P-382; textos novos).** O serviço já calcula a espera (`aguarde_s`: `contadores.ts:77`;
   `regras.ts:88`).
   - "Crie sua conta": "Muitas tentativas. Tente de novo em **1:00:00**.";
   - tela do código e "Esqueci a senha", no `limite_reenvios`: "Você pediu muitos códigos. Tente de novo em
     **13:59:59**.", e o botão fica "Reenviar código", desabilitado, no lugar de "Reenviar em 43000s";
   - o texto do núcleo do `limite_reenvios` (CLI e telas sem a espera) perde o "em 1 hora", falso no limite do dia: "Você
     pediu muitos códigos. Tente de novo mais tarde.";
   - formato: o do bloqueio do login (`FormEntrar.tsx:93-98`: "Tente de novo em **14:32**."), com as horas quando passa
     de 60 min. Alternativas: "2 h 15 min"; ou "amanhã" no limite do dia;
   - o login fica de fora: o `limite_excedido` do Auth (HTTP 429) não traz a espera (`conta/acesso.ts:118`);
   - recomendação: aprovar, com o formato do login.
5. **Orientação ao SAC no dia da subida (fora do site; troca a (a) da P-388):** "Na tela do código, espere a contagem e
   toque em Reenviar código, no mesmo navegador em que preencheu o cadastro. Não refaça o formulário: ele não manda
   outro código, e valem os dados do 1º. Se nada chegar em 5 minutos, ou se não lembra a senha: Esqueci a senha e
   depois Entrar. Se já confirmou o e-mail: Entrar. No Muitas tentativas, a tela diz quanto falta." As orientações (b) a
   (e) da P-388 continuam. Para o SAC (revisão de 03/12): se, depois da espera, a tela voltar a recusar com mais
   tempo, é o limite do dia, que libera à meia-noite de Brasília.
6. **P-380, cadastro antecipado: fica para depois (decisão do responsável, regra 16).** A 1ª versão desta spec trazia a
   opção (iii) e, com ela, o "Entrar antes de confirmar". As revisões a derrubaram como estava:
   - oráculo de senha pelos efeitos: só a senha certa soma os `envios` do pendente, e isso troca a chave das tentativas
     do código (`email|envios`, `cadastro.ts:332`). Como o `confirmar` não tem Turnstile e o token sai de qualquer
     formulário, dá para testar até 5 senhas por dia, fora do bloqueio do login;
   - tempo: a senha certa soma o `signInWithPassword` e o `resend` (que provavelmente envia pelo Gmail dentro da
     requisição), e o `comTempoMinimo` só garante 1 s no mínimo; nada disso foi medido;
   - depende da ordem interna do Auth (conferir a senha antes de "e-mail não confirmado"), não conferida, e da janela de
     60 s alinhada ao minuto (P-385 f): no caso típico (refazer logo depois), o Auth recusa com 429 e nada sai;
   - o ganho é pequeno com o item 1: depois de refazer o formulário, o "Reenviar código" volta a funcionar 60 s depois.

   A (ii) (a confirmação exige o código e a senha) é a que fecha o golpe; fica numa spec própria, se o responsável
   quiser. A (i) (vale o último formulário) não é recomendada: pede migração e deixa qualquer pessoa derrubar o cadastro
   não confirmado de outra.

## Fica de fora

- A P-380 inteira (item 6).
- O relato (2) da P-388: o código que não chega nem com o reenvio (P-385 g; registro de entrega no Admin do Google
  Workspace).
- O tempo do `signUp` e do `resend` com o envio pelo Gmail: o e-mail novo (envia) pode demorar mais que o já cadastrado
  (não envia), e o `comTempoMinimo` só garante o mínimo (o S01-02 pede diferença de p95 abaixo de 50 ms). Já existia; a
  medição nos logs do Auth da produção é do responsável (P-389).
- Devolver a tentativa quando o Auth recusa a senha (P-385 d): pede migração (o `rate_hit_srv` só soma). Com o item 1, a
  senha vazada gasta só o contador do formulário.
- P-385 c, e, f, g, h, i e k; o oráculo antigo da senha vazada com pendente (P-383 f); `semQueda` nas telas da conta
  (P-381); a espera no `limite_excedido` do login.

## Limites conhecidos (revisão de 03/12, P-390)

- **A espera da hora com o dia já estourado.** Na contagem em sequência, a recusa da hora não lê o dia (o `rate_hit_srv`
  só soma, e ler o dia sem gastar pede uma função nova da frente B). Quem já recebeu a espera até a meia-noite e tenta
  de novo na mesma hora (por exemplo, depois de recarregar a página) vê a espera até a hora cheia. Na hora seguinte, a
  tela volta a dizer até a meia-noite. O bloqueio real não muda, e nada fica travado além da meia-noite.
- **O leitor de tela ouve a espera uma vez.** O aviso fica num `role="alert"`, e a contagem que se vê fica fora da
  árvore de acessibilidade: senão, cada segundo seria anunciado, por horas. O leitor ouve a espera medida pelo instante
  em que libera, quando o aviso aparece; quem volta ao aviso depois ouve esse mesmo tempo (P-390 e).

## Onde muda (sem migração)

- **Núcleo:**
  - `conta/regras.ts`: `USO_CADASTRO_HORA` e `USO_CADASTRO_DIA`; `contarFormulario` (hora, depois dia, com
    `limite_excedido` e `aguarde_s`);
  - `conta/cadastro.ts`: o `limite` do `conta.criar` fica só com o `cadastro_ip`; o `executar` conta o formulário
    primeiro (antes do `cpf_impedido_srv`, como hoje) e registra a recusa;
  - `nucleo/mensagens.ts`: o texto do `limite_reenvios` (item 4).
- **Web:**
  - `components/site/relogio.ts`: horas, com o arredondamento para cima de hoje;
  - `FormCadastro.tsx` (aviso com a espera); `FormVerificar.tsx` (rodapé, aviso e botão); `FormRecuperar.tsx` (aviso e
    botão; pode cair);
  - `lib/mensagens.ts`: só acréscimos ("Muitas tentativas." e "Você pediu muitos códigos.").
- **Specs:** S-01 (S01-06); CONTRATO-TELAS (`limite_reenvios` e V2); PENDENCIAS (P-380, P-382, P-385, P-388, P-389).
- **Banco:** nada. O `rate_hit_srv` aceita o prefixo novo (`conta_v2.sql:52-54`). Os contadores novos nascem zerados: na
  subida, quem estava bloqueado fica livre no formulário; o reenvio e a recuperação seguem a janela que já corre. A subida é só do site; para voltar, o Instant Rollback da
  Vercel.
- Cerca de 150 linhas sem os testes.

## Pode cair

- 1º: a espera na tela do "Esqueci a senha". 2º: o rodapé, se o responsável não aprovar (com o aviso do item 3).
- Nunca: os testes, os itens 1 e 2 (são a correção do laço), a resposta igual em todos os estados, o Turnstile e os
  limites (nenhum é desligado).

## Aceite (testes vistos falhar antes do código)

**Núcleo (Vitest, com os dublês):**
1. **Laço:** 4 formulários na mesma hora (o 1º cria o pendente; os outros com outra senha) → o 4º dá `limite_excedido`
   com `aguarde_s` até a hora cheia; 60 s depois, `reenviarCodigo` dá ok; mais 60 s, `recuperar` dá ok. Hoje:
   `limite_reenvios`.
2. **Sequência:** mais 10 formulários na hora bloqueada; na hora seguinte, 2 passam e o 3º dá `limite_excedido` com
   `aguarde_s` até a meia-noite. Hoje: tudo recusado até a meia-noite.
3. **Senha vazada (P-385 d, em parte):** 3× `senha_vazada`, a 4ª `limite_excedido`, e o `recuperar` dá ok 60 s depois.
   Hoje: `limite_reenvios`.
4. **Sem enumeração (amplia o S01-02):** e-mail novo, pendente válido e conta confirmada → a mesma resposta, nenhuma
   antes de 1 s, e os mesmos contadores tocados (`cadastro_email_hora`, `cadastro_email_dia` e o de 60 s);
   `envio_email_hora` e `envio_email_dia` nunca tocados pelo formulário.
5. **S01-06 reescrito (por decisão, não enfraquecido):** depois do `criar`, a sequência do reenvio dá
   `aguarde_reenvio`, ok, ok, ok e o 5º `limite_reenvios`; para o e-mail sem pendente, as mesmas respostas, sem
   `resend`. Os tetos do reenvio (60 s, 3 por hora, 5 por dia) não mudam.
6. **Registro:** a recusa por limite do formulário deixa uma linha com o uso, sem e-mail, CPF ou id.

**Web (Vitest):**
1. `relogio`: 3600 → "1:00:00"; 3599,2 → "1:00:00"; 50399 → "13:59:59". Os casos de hoje continuam (59,2 → "1:00").
2. `FormCadastro` com `limite_excedido` e `aguarde_s` 3600 → "Muitas tentativas. Tente de novo em 1:00:00."; sem
   `aguarde_s`, o texto de hoje.
3. `FormVerificar`: o rodapé com os links para /entrar e /recuperar-senha; com `limite_reenvios` e `aguarde_s` 43000 →
   "Você pediu muitos códigos. Tente de novo em 11:56:40." e o botão "Reenviar código", desabilitado. Hoje: "Reenviar
   em 43000s".
4. (Pode cair) `FormRecuperar`: o mesmo aviso no `limite_reenvios`.

**Fora do repositório (saída colada no PR):**
- **Dev, `BalySummer`, persona sintética `@teste.local`, pela CLI:** `conta criar`; mais 3 `conta criar` com outra
  senha (o 4º com `limite_excedido` e `aguarde_s`); `conta reenviar-codigo` ok (código novo no *payload* do hook);
  `conta recuperar` ok; `conta redefinir-senha`; `conta entrar` conclui o cadastro.
- **Navegador, dev:** o aviso com a espera no cadastro e na tela do código; o rodapé.
- `pnpm cli ataque fase0` inteiro "bloqueado"; `/code-review` e `/security-review` (Auth) sem achado grave aberto.
