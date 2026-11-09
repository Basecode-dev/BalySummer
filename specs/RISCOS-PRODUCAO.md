# Riscos de produção e opções de solução (08/11/2026)

Análise pedida pelo responsável na véspera da abertura. Dois agentes trabalharam só lendo o código: um procurou os
problemas que podem aparecer na produção, o outro conferiu cada um e montou as opções. O coordenador conferiu os pontos
principais no código antes de registrar. Custos e cotas de plano ficaram de fora, a pedido. Cada item tem a pendência
correspondente em `specs/PENDENCIAS.md` (seção 7).

**Já decidido em 08/11 (fora desta lista):**
- **Limites de pico (P-267):** e-mails por hora 3.000, limites por IP mais altos, aviso de spam e colar o link do QR.
- **Leitor de QR em WebAssembly (P-202):** antes da mídia, importantíssimo.
- **Cookie de refresh forjado (P-181, P-207):** aceito por enquanto, importantíssimo.
- **Infraestrutura e operação:** o servidor do banco sobe quando precisar; a fila de auditoria pode crescer.

**Legenda do esforço** (horas com testes e revisão), e do que muda: **C** código, **M** migração (só a frente B),
**Cf** configuração, **P** processo, **T** texto (texto ou tela do front do colega só com autorização).

## Os 5 primeiros, em ordem

1. **Cadastro preso (itens 2 e 10):** completar o perfil na entrada e transformar o cadastro feito de novo em reenvio
   do código. ~4 h, sem migração. É o que mais vai aparecer já na abertura.
2. **Ordem do deploy (item 4):** promoção manual na Vercel depois do `aplicar` e guarda no CI. ~1,5 h, antes do
   próximo merge com migração.
3. **Alertas mínimos (item 5):** monitor que avisa quando um cron para de mandar sinal, mais o monitor da página
   inicial. ~2 h.
4. **TOTP perdido (item 7):** hoje, 2 gestores, 2 administradores e TOTP com cópia de segurança; o "zerar TOTP" da
   gestão antes da mídia.
5. **Regularização e estorno (itens 3 e 17):** guia do auditor hoje; funções e telas até 12/11 (P-174).

**Sem código, para hoje:**
- corrigir o RUNBOOK §2 (item 1);
- escrever a seção "Quedas" do RUNBOOK (item 8);
- ligar o *pay-as-you-go* da Resend (item 6);
- conferir o ES256 no painel do Supabase (item 15);
- ativar as faixas antes do primeiro cupom aprovado (item 12, P-200).

---

## 1. Códigos que não chegam e "Reenviar" que não resolve (P-270)

Quando o Auth recusa por limite de envios (`over_email_send_rate_limit`, `packages/core/src/conta/cadastro.ts:125`):
- a tela responde como se tivesse enviado, de propósito, para não revelar quem já tem conta;
- mas o usuário não foi criado, nenhum pendente foi gravado e o "Reenviar" não envia nada.

Quando o SMTP recusa (remetente de teste, cota da Resend), a tela mostra instabilidade. O RUNBOOK §2 manda "Reenviar",
o que não funciona nesse caso. Com 3.000 por hora, o caso fica raro.

- **A.** Teto global próprio de envios no serviço, abaixo do do Auth (por exemplo, 2.400 por hora para o cadastro), com
  o `rate_hit_srv` numa chave global. Estourou, todo cadastro responde "muitos cadastros agora, tente em X min". A
  resposta é igual para qualquer e-mail e sobra cota para recuperação e convites. 2–3 h · baixo · C.
- **B.** Corrigir o RUNBOOK §2 e o texto ("não chegou em 10 min? confira o spam ou cadastre de novo mais tarde"). 0,5 h
  · T.
- **C.** Criar o usuário pela API de administração e mandar o código com `resend`. 5–6 h · médio (senha vazada, CAPTCHA
  e enumeração mudam de caminho) · C.

**Recomendado:** B antes de abrir; A antes da mídia (resolve junto o item 6).

## 2. Conta confirmada sem perfil fica presa por ~24 h (P-269)

O perfil nasce na confirmação do código do cadastro. Quem não confirmou (trocou de aparelho, não achou o e-mail) e
usa "Esqueci a senha" acaba assim:
- o código da recuperação confirma o e-mail e a senha muda, mas nada cria o perfil;
- a entrada sem perfil responde "e-mail ou senha incorretos" (`packages/core/src/conta/acesso.ts:128`);
- o cadastro feito de novo responde "enviado" sem enviar.

Só destrava quando o `limpar-pendentes` apaga o usuário. O mesmo acontece se o `create_profile` falhar depois do
código.

- **A.** Na entrada, quando não há perfil, chamar o mesmo caminho da confirmação (lê o pendente e chama
  `create_profile`, com as recusas de CPF e de equipe). Sem pendente, a resposta de hoje. 2–3 h · baixo · C.
- **B.** A, mais: pendente vencido e conta sem papel nem convite → apagar o usuário dentro da sessão verificada e
  responder "cadastre-se de novo" (fecha a P-070 nesse caminho). +2 h · médio · C.
- **C.** Só um texto na tela de entrar. 0,5 h · T · não resolve.

**Recomendado:** A antes de abrir, se couber, ou no 1º dia; B antes da mídia.

## 3. Conta sinalizada congela de vez (P-271)

Uma reprovação "Suspeita de fraude" (`sinaliza_conta`), inclusive por engano, deixa a conta sem saída:
- nenhum cupom pode mais ser aprovado;
- brindes não podem ser confirmados;
- a logística segura o que já estava confirmado;
- o retroativo pula a conta.

Nenhuma função volta a conta para `ativo`, o que conflita com o regulamento (7.7, 8.6.3 e 10.3).

- **A.** Função `set_account_status` só da gestão, com auditoria e alerta. Ao voltar para `ativo`, concede as faixas
  puladas (`private.conceder_faixas`). Mais o serviço e o botão no painel. 8–10 h · médio · M + C + tela.
- **B.** "Sinalizado" só sobe o risco e exige a página oficial; só `bloqueado` trava. 4–6 h · M · regra de negócio,
  decisão do responsável.
- **C.** No guia do auditor: motivo 4 só com fraude clara; na dúvida, adiar. 0,5 h · P.

**Recomendado:** C hoje; A antes da mídia, junto com o item 17.

## 4. Site no ar antes da migração, ou o contrário (P-272)

A Vercel publica a `main` sozinha no merge; a migração só vai pelo `aplicar`, disparado à mão. Duas falhas possíveis:
- uma função SQL nova ainda não existe na produção (PGRST202 → `erro_interno`);
- um DROP de assinatura quebra o código antigo.

Já aconteceu no dev (P-232).

- **A.** "Migração primeiro": um PR só com a migração (só acrescentando), merge, `aplicar`, e depois o PR do código.
  Guarda no CI que recusa PR mexendo ao mesmo tempo em `supabase/migrations/` e no código. 1–1,5 h · baixo · P + C.
- **B.** Na Vercel, desligar a promoção automática da produção: o merge gera o build, e o responsável clica "Promote"
  depois do `aplicar` verde. Atualizar o RUNBOOK §5. 0,5 h · baixo · Cf + P.
- **C.** Ação `publicar` no workflow `Produção`, chamando o Deploy Hook da Vercel depois de conferir que não há
  migração pendente. 3–4 h · médio · C + Cf.

Em qualquer opção, mapear o PGRST202 para `servico_pausado`, registrando "função ausente" (1 h · C).

**Recomendado:** B e a guarda de A antes do próximo merge com migração.

## 5. Sem rastreamento de erros nem alertas (P-137)

O `registrarFalha` só escreve no registro da Vercel (`apps/web/lib/servicos/nucleo.ts:44`), e não há Sentry. Ninguém
fica sabendo de:
- cron falhando;
- SMTP recusado;
- fila de e-mails crescendo;
- `erro_interno` em massa.

- **A.** Monitor externo "sem sinal = alerta": cada cron, ao terminar bem, faz um `fetch` para a URL do monitor
  (variável sensível na Vercel); sem sinal em 2 h, alerta por e-mail. Mais um monitor de disponibilidade da página
  inicial e do `/entrar`. 1–2 h · baixo · C + Cf, sem pacote.
- **B.** Log Drain da Vercel com alertas por padrão (linhas `[baly]`, `over_email_send_rate_limit`, falhas dos crons),
  filtrando só as linhas `[baly]` (o registro da Vercel tem IP). 1–2 h · Cf.
- **C.** Sentry só no servidor, sem dado pessoal (pela skill `dependencias-seguras`). 4–6 h · médio · C.

**Recomendado:** A antes de abrir; B ou C antes da mídia.

## 6. Abuso da cota de e-mails e devoluções (P-270)

Com o *pay-as-you-go* ligado, a cota do mês deixa de travar. Ficam dois riscos:
- um ataque com o Turnstile resolvido por serviço pago esgotar os 3.000 por hora e travar recuperação e convites;
- e-mails inventados subirem a taxa de devolução da Resend, que pode limitar a conta acima de ~4%.

- **A.** Tetos globais separados (item 1A): cadastro ~2.400 por hora e uma reserva para reenvio e recuperação. 2–3 h,
  junto com o item 1 · baixo · C.
- **B.** Antes do `signUp`, conferir se o domínio do e-mail recebe correio (MX, `node:dns`, com cache; falha de DNS
  deixa passar) e recusar domínios descartáveis de uma lista fixa. 2–3 h · baixo · C.
- **C.** Na Resend: *pay-as-you-go* ligado, endereços devolvidos bloqueados sozinhos e a taxa de devolução olhada todo
  dia. 0,5 h · Cf + P.

**Recomendado:** C antes de abrir; A e B antes da mídia.

## 7. Perda do celular com o TOTP (P-273)

O fator antigo não sai para quem perdeu o celular:
- a gestão não consegue zerá-lo;
- o reconvite de quem foi revogado existe (`packages/core/src/admin/gestao.ts`), mas a entrada continua pedindo o TOTP;
- o `fator_ja_cadastrado` impede ter um fator reserva;
- o workflow do primeiro administrador só funciona com o cargo vago.

Se for o único gestor ou o único administrador, não há saída sem mexer no banco.

- **A.** A gestão "zera o TOTP" de outra pessoa da equipe:
  - o serviço apaga os fatores dela (`auth.admin.mfa.deleteFactor`);
  - uma função nova registra a auditoria e alerta toda a gestão;
  - nunca vale para si mesmo, e a identidade é confirmada fora do sistema;
  - o botão fica em `/admin/usuarios`.

  6–8 h · médio · M + C + tela.
- **B.** Saída de emergência pelo workflow do primeiro administrador. 3–4 h · médio: exige manter a chave `ci-equipe`,
  que a P-223 manda revogar · C.
- **C.** Pelo menos 2 gestores e 2 administradores logo na abertura, com o TOTP num aplicativo com cópia de segurança.
  0 h · P.

**Recomendado:** C hoje; A antes da mídia.

## 8. Sem contingência para quedas (P-274)

Uma queda da Cloudflare (o Turnstile vira `servico_pausado`) trava cadastro, entrada, foto, confirmação de brinde e a
entrada da equipe. Não há seção para quedas no RUNBOOK. O `modo_instabilidade` já é ajustável pela gestão
(`so_migracao = false` desde a `equipe_painel`; o core tem o `configDefinir`), mas falta a tela. O `captcha_ativo`
não é lido por nenhum código: é um interruptor que não faz nada.

- **A.** Seção "Quedas" no RUNBOOK, para Cloudflare, Auth, banco, Resend e Vercel. Para cada uma: página de status,
  comunicação, `modo_instabilidade` e Instant Rollback da Vercel. 1–2 h · T/P.
- **B.** Tela da gestão para os interruptores, sobre o `configDefinir`. 2–3 h · baixo · C + tela.
- **C.** SMTP reserva pronto em outro fornecedor (Amazon SES em São Paulo, P-253), trocável por uma entrada do
  workflow. 3–4 h, mais a conta · médio · Cf + C.

Liberar o site sem Turnstile numa queda da Cloudflare **não** é opção (regra 11).

**Recomendado:** A antes de abrir; B e C antes da mídia; decidir se o `captcha_ativo` é usado ou removido.

## 9. Sem tempo limite nas chamadas ao Auth e ao PostgREST (P-161)

O `opcoesGlobais` (`packages/core/src/db/clientes.ts`) não põe tempo limite. Numa lentidão, as funções da Vercel
ficam presas até o `maxDuration`.

- **A.** No `opcoesGlobais`, que é o ponto único, usar um `fetch` com `AbortSignal.timeout` (~10 s para Auth e funções
  SQL, ~30 s para Storage); estouro vira `servico_pausado`. 2–3 h · baixo a médio · C.
- **B.** A, mais um `maxDuration` menor e o `statement_timeout` do papel `service_role`. +1 h · C (+ M).
- **C.** Só o `rpc`. 1 h · deixa o Auth sem prazo.

**Recomendado:** A antes da mídia (mexe na camada do banco; não na véspera).

## 10. Confirmação do cadastro presa ao mesmo navegador (P-269)

O token do cadastro fica num cookie daquele navegador. É comum com o navegador dentro de apps (Instagram, TikTok). O
cadastro feito de novo responde "enviado" e não envia, e os contadores (3 por hora) ficam apertados. (O "Reenviar"
no outro aparelho funciona.)

- **A.** Cadastro feito de novo com pendente vira reenvio: passado o intervalo de 60 s, chama o reenvio do Auth, com
  a mesma resposta e o mesmo tempo. 1–2 h · baixo · C.
- **B.** O `/verificar` aceitar e-mail e código sem o cookie (o serviço já aceita o e-mail; falta a tela). 2–3 h ·
  baixo · C + tela.
- **C.** Só texto. 0,5 h · T.

**Recomendado:** A antes de abrir, junto com o item 2.

## 11. Limpeza de pendentes lenta para um pico (P-070)

São 100 por execução, 2 por hora: ~4.800 por dia. Na abertura sem mídia, não faz falta.

- **A.** A cada 10 min, até 300 por execução: ~40 mil por dia. 1–2 h · baixo · C + Cf.
- **B.** Validade do pendente de 24 h para ~6 h. 2–3 h · regra de negócio · C + M.

**Recomendado:** A antes da mídia.

## 12. Concessão retroativa manual, de 100 em 100 (P-200)

Se as 8 faixas forem ativadas antes do primeiro cupom aprovado, o retroativo não tem para quem dar. Cada aprovação já
concede as faixas ativas que faltam. O retroativo só importa quando uma faixa é reativada, e para quem já está no teto
de 200 pontos.

- **A.** Ativar as faixas antes do primeiro cupom aprovado. 0 h · P.
- **B.** O painel continuar sozinho enquanto houver `restantes`, com 1 a 2 s de pausa entre lotes. 1–2 h · baixo · C.
- **C.** Job agendado que continua o retroativo. 4–6 h · médio · M + C.

**Recomendado:** A agora; B antes da mídia.

## 13. Capacidade da moderação e o prazo prometido (P-275)

As 48 h do `prazo_analise_h` não aparecem no site. O que aparece é o texto do colega "A análise leva até 5 dias
úteis", em dois lugares:
- no envio do cupom (`apps/web/components/cupom/AssistenteCupom.tsx:408`);
- no resumo do aceite (`/app/termos`).

O regulamento não fixa prazo, e a fila pode crescer (decisão de 08/11).

- **A.** Texto sem prazo ("Avisamos assim que a análise terminar"). 0,5 h · T, com autorização.
- **B.** Conta da equipe: auditores ≈ cupons do dia ÷ (60 por hora × 7 h); acompanhar todo dia a idade do cupom mais
  antigo da fila. 0 h · P.
- **C.** Alinhar o `prazo_analise_h` ao que a tela promete. 1 h · M.

**Recomendado:** A e B antes da mídia; C na próxima migração de parâmetros.

## 14. Uma única foto de até 2.000 px para cupons longos (P-276)

Um cupom de supermercado de 8 × 60 cm fica com uns 270 px de largura, com itens e QR ilegíveis. "Foto ilegível"
permite um reenvio só.

- **A.** Limitar por área em vez do lado: lado maior até ~6.000 px e até ~5 MP, mantendo os 3 MB (`FOTO_LADO_MAX` e
  `LADO_MAXIMO`). O servidor continua só lendo as dimensões. 2–3 h · baixo · C.
- **B.** Aceitar 2 ou 3 fotos (`max_fotos_cupom`, junto com a P-123). 8–12 h · médio · M + C + telas.
- **C.** Um segundo reenvio de "Foto ilegível". 3–4 h · médio · M.

**Recomendado:** A antes da mídia, ou já no 1º dia se aparecerem reprovações por foto ilegível.

## 15. A conferência não verifica se os tokens são ES256 (P-277)

O core pressupõe ES256 com `kid`. Com HS256, cada requisição chama o Auth pela rede. Afeta o desempenho, não a
segurança.

- **A.** Conferir no painel do Supabase (JWT Keys). 5 min · P.
- **B.** Item na conferência: ler o JWKS público e reprovar sem chave ES256 com `kid`. 1 h · C.

**Recomendado:** A antes de abrir; B antes da mídia.

## 16. LGPD: pedidos recebidos e sem atendimento pelo serviço (P-103)

O banco tem `lgpd_export` e `lgpd_anonymize`. Faltam o serviço (P-103, até 20/11) e as decisões P-102 e P-105. A LGPD
dá 15 dias para o pedido de acesso.

- **A.** `admin lgpd atender` e botões em `/admin/lgpd`: a gestão baixa a exportação e anonimiza com confirmação.
  8–12 h · médio · C + tela.
- **B.** O participante baixa os próprios dados no perfil, digitando a senha de novo. 4–6 h · M + C + tela.
- **C.** Provisório: registrar cada pedido e responder pelo canal oficial dentro do prazo. 0 h · P.

**Recomendado:** C a partir da abertura; A até 20/11 (decidir antes a P-102 e a P-105).

## 17. Falta regularização e estorno (P-174, P-271)

O auditor já pode corrigir os pontos para menos, e o livro-razão já tem o tipo `estorno_cupom`. Falta a função que
lança o estorno, e "Itens não conferem" reprova sem reenvio.

- **A.** Função de estorno da gestão (ou do auditor, com alerta): lança o estorno, marca o cupom, avisa o participante
  com a justificativa e audita. Cancelar brindes não postados só por decisão do responsável. 6–10 h · médio · M + C +
  tela.
- **B.** "Itens não conferem" volta a liberar a chave para um envio novo (`permite_reenvio`). 2–3 h · baixo · M.
- **C.** "Pedir revisão" (P-216). 6–8 h · médio.

**Recomendado:** B e A antes da mídia (P-174, 12/11); C depois.

## 18. Limite de 60 fotos por hora por IP exato (P-278)

`upload_limite_ip_hora` = 60 (`packages/core/src/cupom/upload.ts:53`). O caso ruim é 4G com IP dividido, ou promotor
ajudando clientes na loja. Cada pedido de upload já exige Turnstile, e há o limite de 20 por hora por conta.

- **A.** Migração: 60 → 300 por hora. 1 h · baixo · M.
- **B.** A, mais deixar a gestão ajustar o valor pela tela do item 8B. +1 h · M + tela.
- **C.** Tirar o limite: **não** (regra 11).

**Recomendado:** B antes da mídia e antes de qualquer ação em loja.
