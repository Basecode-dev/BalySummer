# S-12 · Regulamento vs3: brinde automático e desfechos da entrega (17/11/2026)

**Fonte:** o regulamento novo da Baly (`2026_regulamento_Baly_Energia_Boa_1_.docx`, de 16/11; sha256 `127d58fb…`), publicado
sem alteração (decisão de 04/11, S-09: o regulamento não é alterado nem questionado por nós). A comparação palavra a
palavra com a vs2 (no ar desde 10/11) mostrou que **os anexos não mudam** (produtos, pontuação, faixas e brindes iguais)
e que mudam estes trechos:

| Trecho | Antes (vs2) | Agora (vs3) | Efeito no sistema |
|---|---|---|---|
| 2.2, 5.2 h, título 8, 8.1, 8.2.1, 8.6 a 8.7, 11.1 | o participante confirma o resgate (8.6.1 a 8.6.4) | concessão **automática**, "independentemente de solicitação de resgate"; saem 8.6.1 a 8.6.4 | sai o "Confirmar entrega" |
| 4.4 e 9.2 | 30 dias da confirmação do resgate | 30 dias "da confirmação do atingimento da respectiva faixa", "após a validação dos documentos fiscais e dos dados cadastrais" | prazo conta da liberação para a entrega |
| 4.3 e 7.4.1 | validação em até 10 dias úteis | sem prazo ("poderão ser validados posteriormente"); sai o 7.4.1 | P-288 deixa de valer |
| 5.3 | cadastro com todos os campos, incluindo endereço completo | dados verdadeiros "conforme os campos exigidos pela plataforma" | P-287: o endereço segue fora do cadastro |
| 9.1 | Correios ou empresa especializada | "exclusivamente" Correios, PAC | rastreio dos Correios (P-315) |
| 9.10 (novo) | — | "entregue" = status do rastreio dos Correios | procedimento da logística (P-315) |
| 9.11 (novo) | — | até 3 tentativas; depois, o participante perde o brinde, sem reenvio, e é avisado | desfecho "não entregue" |
| 9.8 e 12.9 | foro de Tubarão no 12.9 | envios e atendimento até 31/03/2027 | P-316 |
| 7.3.1, 9.4.1, 9.6.1, 9.6.2 | — | saem (o 9.6 é reescrito) | nenhum |

## Decisões do responsável (17/11)

1. **Brinde automático, aguardando endereço e celular:** ao atingir a faixa (inclusive na concessão retroativa), se o
   perfil tem endereço **e** celular, o brinde vai sozinho para a conferência do auditor (`solicitado`) e depois para a
   logística, e os 30 dias começam a contar. Sem um dos dois, ele fica aguardando (aviso no sino e destaque nas
   Recompensas e na Cartela), e os 30 dias contam de quando o perfil fica completo. Os brindes `disponivel` de hoje entram
   no mesmo fluxo. Sem senha nem botão de confirmação.
2. **Dois desfechos para o brinde enviado:** "Não entregue (3 tentativas)" encerra sem reenvio (9.11) e avisa no sino e
   por e-mail; "Extraviado ou avariado" volta para a separação e é enviado de novo (9.9). Os dois pedem confirmação,
   ficam na auditoria e geram alerta à gestão. Resolve a P-303.
3. **Sem novo aceite:** troca o texto e o PDF (como na vs2); `versao_regulamento` não muda.
4. **PDF gerado aqui:** o .docx convertido pelo LibreOffice 26.8.3 (instalador oficial conferido por hash e assinatura,
   só extraído, sem instalar), 7 páginas em Arial, sem mudar o conteúdo. sha256 do PDF publicado:
   `3da0ee5a2088393be515ad149f18a783524f27123c51ced069e8187f2cf6b469`.
5. **E-mails:** só o sino no fluxo do brinde (sai o e-mail de "resgate confirmado"); fica o e-mail do 9.11.

## Banco (migração `regulamento_vs3`, frente B)

- **`disponivel` passa a querer dizer "aguardando endereço e celular"** (mesmo nome, para não mexer em todos os leitores):
  concedido, sem dados de entrega, sem prazo. `confirmado_em` passa a ser "liberado para a entrega em" (comentário novo).
- **`private.conceder_brinde`**: com endereço e celular no perfil, nasce `solicitado`, com a cópia do endereço (cifra e
  hash) e do celular, `confirmado_em = now()` e prazo de 30 dias; sem um deles, nasce `disponivel`. Sino com o texto
  certo para cada caso, sem e-mail.
- **Liberação**: `set_profile_address` e `set_profile_data`, quando gravam algo e o perfil fica com endereço e celular,
  passam todos os `disponivel` de faixa do titular para `solicitado` (mesma cópia, prazo de 30 dias da liberação, evento
  `solicitado` feito pelo titular, sino). Travas: perfil → resgates por id.
- **`confirm_redemption`**: sai (`DROP`; entra em `ASSINATURAS_APAGADAS`). O `enfileirar_resgate_confirmado` deixa de ser
  chamado.
- **`return_redemption`** (o "Devolver" do auditor): como hoje (volta a `disponivel`, sem dados, com o texto do que
  corrigir); o texto do sino troca "confirme a entrega de novo" por "corrija no Perfil". A correção no perfil libera.
- **Status novo `nao_entregue`** (terminal). Funções novas, só da logística (os mesmos papéis do `advance_redemption`):
  `close_redemption_undelivered(p_actor, p_session_id, p_id)` (enviado → `nao_entregue`; sino; e-mail novo
  `brinde_nao_entregue` só com o protocolo; auditoria com alerta) e `resend_redemption(p_actor, p_session_id, p_id)`
  (enviado → `separado`, o rastreio antigo vai para a auditoria e o pedido fica sem rastreio; sino; auditoria com alerta).
- **Migração dos dados**: os `disponivel` de hoje cujo perfil tem endereço e celular viram `solicitado` com prazo de 30
  dias a partir da migração (sino); os outros ficam aguardando.
- Atualizar quem lê status: resumo, linhas do tempo, LGPD (`lgpd_anonymize` trata `nao_entregue` como encerrado e
  apaga os dados dele; `disponivel` continua cancelado na exclusão), CHECKs (`redemptions_status_check`, endereço para
  entrega, dados apagados).

## Núcleo, CLI e site (frentes A, U e M)

- Sai `resgate.confirmar` e o `brindes confirmar` da CLI; entram `logistica.naoEntregue` e `logistica.reenviar` (CLI
  `logistica nao-entregue --id` e `logistica reenviar --id`, com confirmação). Status `nao_entregue` em todos os esquemas.
- **Recompensas e Cartela:** o brinde aguardando mostra "Aguardando endereço e celular" com o atalho para o Perfil; sem
  "Confirmar entrega". Os outros mostram o andamento (em conferência, separando, enviado com rastreio, entregue, não
  entregue).
- **Logística:** os dois desfechos no pedido enviado, com janela de confirmação; filtro com "Não entregue".
- **Conferência:** o texto do "Devolver" diz que o participante corrige no Perfil.
- **Textos do site** que falam em confirmar a entrega ou em "resgate" saem ou passam a repetir o regulamento.
- **Regulamento:** `public/regulamento.pdf` = vs3, hash no teste, transcrição sem alteração e testes dos trechos novos.
- Roteiro 3 e ataques: o participante cadastra endereço e celular antes da aprovação; o brinde nasce `solicitado`.

## Revisão de 17/11 (desvios da spec, para o ok do responsável no PR)

Duas revisões independentes (banco; núcleo, CLI e telas) não acharam nada alto. Entraram estes ajustes:

1. **Conta restrita** (sinalizada, CPF impedido ou bloqueada): o brinde não é liberado nem nasce em conferência
   (caminho conservador, como a confirmação recusava pela P-247); a decisão de liberar depois fica na P-318.
2. **Conferência do auditor (D30):** a versão vista conta também o evento `solicitado`. Um pedido liberado depois da
   última abertura (por exemplo, devolvido e corrigido no Perfil) só é confirmado depois de aberto de novo, e confirmar
   sem nunca ter aberto o pedido é sempre recusado (a tela abre antes; o roteiro 3 também). Depois do `aplicar`, o
   primeiro "Confirmar" de um pedido aberto antes pede para abrir de novo, uma vez.
3. **Migração dos dados:** os `disponivel` devolvidos pelo auditor não são liberados; esperam o titular salvar o perfil.
4. **Reenvio:** a mesma barreira de conflito de interesse da conferência (conta ligada a quem reenvia: recusa com alerta);
   sem limite de reenvios e sem mexer no estoque (decisão na P-318).
5. **Brinde devolvido na tela:** selo "Correção pedida", o texto do auditor e "Corrija no Perfil e salve" nas
   Recompensas, na Cartela e no Histórico (sem correção, fica "Aguardando endereço e celular").
6. **Avisos do sino** sem "resgate" ("Seu brinde foi conferido / está sendo separado / foi enviado / foi entregue") e o
   reenvio repetindo o 9.9 inteiro.
7. **`aplicar` com tráfego:** a migração usa `lock_timeout` de 5 s; se uma trava demorar, ela falha inteira e pode ser
   repetida.

## Aceite (testes vistos falhar antes)

- pgTAP: concessão com e sem dados; liberação ao completar o perfil (endereço, depois celular, e o contrário); prazo de
  30 dias da liberação; `Devolver` e correção; migração dos `disponivel`; os dois desfechos (papéis, só de `enviado`,
  sino, e-mail, auditoria com alerta, sem dado pessoal); `confirm_redemption` apagada; LGPD com `nao_entregue`;
  matrizes do `000_invariantes`.
- Vitest: serviços novos e removidos, esquemas com `nao_entregue`, telas (Recompensas, Cartela, Logística) e o
  regulamento (hash e trechos novos).
- Dev: `db push`, roteiro 3 com o brinde automático, ataques e as telas.
