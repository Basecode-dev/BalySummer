# S-29 · Cadastro, login e envio do cupom sem saída (P-374, P-344; 02/12/2026)

**Problema (P-374):** participantes não conseguem se cadastrar nem entrar. O usuário do Auth fica **confirmado e sem
perfil** quando a pessoa usa o "Esqueci a senha" antes de digitar o código (o Auth confirma o e-mail na recuperação) ou
quando algo falha entre o `verifyOtp` e o `create_profile` (tempo esgotado, trava, queda). Nesse estado, o login responde
"E-mail ou senha incorretos" com a senha certa, e o cadastro diz "código enviado" sem mandar nada. Além disso, refazer o
formulário com o cadastro pendente não manda e-mail, e a senha vazada (HIBP) aparece como "Use 8+ caracteres…", abaixo
do medidor que aprovou a senha: a pessoa repete a mesma senha até o "Muitas tentativas".

**Problema (P-344):** no cadastro do cupom, uma Server Action que falha inteira (rede, tempo esgotado, 5xx) derruba a
tela na página "Algo deu errado. Tente de novo." e perde o que foi preenchido. Se a falha vem depois de o banco gravar, o
cupom existe e a pessoa não sabe. O passo 2 não avisa quando o processamento da foto falha.

## Decisões (02/12: o responsável aprovou a proposta e os três textos)

1. **O login conclui o cadastro.** Em `conta.entrar`, com a senha certa e sem perfil, o serviço chama o mesmo
   `concluirNaSessao` da confirmação do código:
   - pendente válido → o perfil nasce com os dados guardados no cadastro, e a pessoa entra (registro `conta.entrar`);
   - sem pendente, pendente vencido ou conta da equipe → `credenciais_invalidas` e a sessão encerrada, **como hoje**;
     nada é apagado;
   - CPF já em outro perfil, CPF impedido ou idade → o usuário do Auth é apagado e `cadastro_nao_concluido`, como na
     confirmação (S01-03).

   Só roda depois de o Auth aceitar a senha: para quem não sabe a senha, resposta e tempo continuam iguais (sem
   enumeração). Uma exceção no meio (pendente que não decifra) encerra a sessão que o login abriu.

   **Revisão (02/12): a senha do pendente sai quando a recuperação não termina.** O código do "Esqueci a senha" confirma
   o e-mail no Auth. Se a troca da senha falha depois dele (senha vazada, Auth fora) numa conta com o cadastro pendente,
   a senha que ficaria é a do formulário do cadastro, que pode ser de outra pessoa (quem se cadastrou antes com este
   e-mail), e o login concluiria esse cadastro com ela. No lugar dela entra uma senha aleatória: o dono da caixa pede
   outro código (o primeiro já foi usado) e escolhe a dele. Conta sem pendente (participante com perfil, equipe) fica
   como antes, com a senha antiga.
2. ~~**O formulário refeito com o cadastro pendente reenvia o código.**~~ **Saiu na revisão de 02/12** (a spec o marcava
   como "pode cair"). Com o reenvio, o formulário da própria pessoa mandaria a ela o código de um cadastro plantado antes
   por outra pessoa com o mesmo e-mail e a senha dessa outra pessoa: confirmar entregaria a conta (cadastro antecipado).
   O golpe já existia pelo "Reenviar código"; o reenvio pelo formulário o tornaria o caminho padrão. Fica como antes:
   sem reenvio, a resposta de sempre, e o "Reenviar código" da tela do código. A decisão sobre o cadastro antecipado
   (vale a 1ª senha ou a última, ou a confirmação passa a exigir a senha) é do responsável: P-380.
3. **Senha vazada:** o Auth recusa com `weak_password` e o motivo `pwned` → campo `senha_vazada`, com o texto "Essa senha
   aparece em vazamentos de outros sites. Escolha outra." Vale no cadastro, na redefinição da senha e no convite da
   equipe. Os outros motivos continuam `senha_fraca`.
4. **As telas do cupom seguram a falha inteira.** A chamada passa por `semQueda`: a rejeição vira o resultado
   `sem_resposta`, e o redirecionamento do Next continua passando como hoje (`unstable_rethrow`). A ação que o servidor
   não conhece (aba aberta de antes de um deploy, fora da Skew Protection) também continua lançada: tocar de novo
   falharia para sempre, e a página de erro recarrega a página no "Tentar de novo".
   - **Processamento da foto sem resposta:** o passo 2 avisa "Não conseguimos conferir a foto. Envie de novo." e
     descarta a foto. Vale no assistente, na correção e no reenvio.
   - **Envio, correção ou reenvio sem resposta:** tudo continua preenchido, com a mensagem "Não conseguimos confirmar o
     envio. Confira a conexão e toque em Enviar de novo; o cupom não será duplicado." O 2º toque com o mesmo conteúdo
     leva o mesmo `idem`: se o 1º chegou a gravar, o banco devolve o mesmo cupom (`cupom_preparar`), sem duplicar e sem
     "Documento já utilizado". **O `idem` acompanha o conteúdo** (revisão de 02/12): se a pessoa volta e muda a chave, a
     foto ou os itens, vai um `idem` novo; com o antigo, o banco devolveria o cupom do 1º toque como se fosse o novo.
   - **Conferir a chave sem resposta:** "Tente novamente em instantes." (texto que já existe). Depois de 3 s, a câmera
     volta a aceitar o mesmo QR.

**Fica de fora:**
- o limite de tempo nas chamadas ao Storage: só depois de o log mostrar lentidão, porque um corte mal calibrado
  recusaria fotos boas;
- a hora real no "Muitas tentativas": o texto ainda precisa do ok do responsável (P-382);
- as outras telas com Server Action sem `semQueda` (cadastro, código, recuperação, endereço, sino…): P-381;
- os achados baixos da revisão (corrida de dois logins, conta com CPF da equipe, dublês, aviso na tela do código,
  correção sem foto nova): P-383.

## Onde muda (sem migração)

- **Núcleo:**
  - `conta/acesso.ts` (`entrar`, `redefinirSenha`);
  - `conta/cadastro.ts` (`concluirPendente`, com o rótulo do acesso; `criarConta` só na senha vazada);
  - `conta/regras.ts` (`codigoDaSenhaRecusada`);
  - `admin/acesso.ts` (convite);
  - `nucleo/erros.ts` e `nucleo/mensagens.ts` (só acréscimos: `senha_vazada`).
- **Web:**
  - `lib/cupom/semQueda.ts` (novo: `semQueda` e `proximaTentativa`);
  - `components/cupom/{AssistenteCupom,PassoFoto,PassoChave,CorrecaoCupom,ReenvioCupom}.tsx`;
  - `lib/mensagens.ts` (dois rótulos).
- **Banco, regras de pontos, limites e fila:** não mudam. A subida é só do site (sem `aplicar`). Para voltar atrás,
  basta o Instant Rollback da Vercel.

## Pode cair

- O item 2 (reenviar pelo formulário): caiu na revisão de 02/12 (P-380).
- Nunca: os testes, o item 1, a proteção contra enumeração e a guarda das telas do cupom.

## Aceite (testes vistos falhar antes do código)

**Núcleo (Vitest, com os dublês):**
1. **"Esqueci a senha" antes do código:** `criar` → `recuperar` → `redefinir-senha` → `entrar` com a senha nova → entra,
   com o primeiro nome. O perfil existe e o acesso fica registrado.
2. **`create_profile` falha na confirmação (trava):** `entrar` → entra, e o perfil nasce.
3. **Senha errada na conta presa:** `credenciais_invalidas`, sem chamar o `create_profile`.
4. **Pendente vencido:** `credenciais_invalidas`, sessão encerrada, ninguém apagado.
5. **Conta da equipe com pendente:** `credenciais_invalidas`, nada apagado.
6. **CPF tomado por outro perfil enquanto estava presa:** `cadastro_nao_concluido`, e o usuário do Auth apagado.
7. **Formulário de novo com pendente (item 2 fora):** sem `signUp`, sem `resend`; a senha e os envios do pendente não
   mudam.
7a. **Cadastro antecipado + recuperação recusada (senha vazada):** a senha do formulário do cadastro deixa de valer
   (`entrar` com ela → `credenciais_invalidas`, sem perfil); com outro código e uma senha aceita, entra e conclui.
7b. **Exceção no meio da conclusão no login:** `erro_interno` e a sessão do login encerrada.
8. **Senha vazada:**
   - `pwned` → `senha_vazada` no cadastro, na redefinição e no convite da equipe;
   - outro motivo → `senha_fraca`.

**Web (Vitest):**
1. `semQueda`:
   - rejeição de rede → `sem_resposta`;
   - redirecionamento do Next e ação de outro deploy → relançados;
   - sucesso e falha tratada → passam iguais.
1a. `proximaTentativa`: o mesmo conteúdo leva o mesmo `idem`; chave, foto ou itens mudados levam um novo.
2. **Guarda:** nenhuma Server Action das telas do cupom é chamada fora do `semQueda`.

**Fora do repositório (saída colada no PR):**
- **Telas reais num DOM falso**, com a ação rejeitada:
  - a página de erro não aparece;
  - aparecem as mensagens no passo certo;
  - o 2º toque leva o mesmo `idem`, e um envio com os itens mudados leva outro.
- **Dev, `BalySummer`, persona sintética:** a conta presa pelos dois caminhos (recuperação antes do código; confirmação
  sem perfil) responde `credenciais_invalidas` antes da correção e entra depois dela.
- **Navegador, dev:** a chamada do envio derrubada no navegador mostra a mensagem, e o 2º toque devolve o mesmo
  protocolo.
