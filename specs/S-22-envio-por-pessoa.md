# S-22 · Um envio só por pessoa em Entregas (P-346, segunda parte; pedido da Baly, 26/11/2026)

> **Mudou na [S-31](S-31-envio-parcial.md) (29/12/2026):** O envio deixou de esperar todos: quem envia escolhe os brindes da caixa.

**Problema:** em Entregas, cada brinde é uma linha e um pedido, com o próprio código de rastreio. Quem ganhou três
faixas aparece três vezes, e a logística separa, envia (três códigos) e marca como entregue um a um. A Baly: "se a
pessoa já resgatou mais de um prêmio, tem que aparecer no mesmo pra enviar, pra logística já enviar todos de uma vez";
"dessa forma teremos que gerar um código de rastreio por item pra mesma pessoa, sendo que o ideal seria poder ser por
mandatário".

## Decisões do responsável (26/11)

1. Uma linha por envio na lista (os brindes da mesma pessoa, na mesma situação, para o mesmo endereço).
2. No detalhe, os brindes do envio juntos: **separar**, **enviar** (um código e um link de rastreio só, um aviso e um
   e-mail só ao participante) e **marcar como entregue** de uma vez. Os protocolos continuam um por brinde.
3. Só junta o que vai para o mesmo endereço e com o mesmo tipo de entrega. Cancelar, "não entregue", reenviar e
   corrigir o rastreio continuam um a um.

## O envio

- **Em preparo** (`aprovado` e `separado`): os brindes do mesmo dono, com o mesmo tipo de entrega e o mesmo endereço
  (`endereco_hash`). Do `aprovado` em diante o pedido guarda o endereço da época (perfil_editavel): se a pessoa trocou
  de endereço no meio, são dois envios.
- **Enviado:** os brindes do mesmo dono com o mesmo código de rastreio.
- Na lista, cada linha é um grupo da mesma situação (dono, entrega, endereço, situação e rastreio).

## Banco (migração `envio_por_pessoa`)

Funções novas, D34 (só `service_role`, `p_user_id` + `p_session_id`). As de um brinde só continuam (a CLI, os
desfechos e o site até o `aplicar`).

- **`redemptions_for_logistics_by_shipment(p_status, p_protocolo, p_cursor, p_limite)`** (logística e gestão): uma
  linha por grupo, com os brindes (id, protocolo, modelo, pontos), o desbloqueio e a liberação mais antigos, o prazo
  que vence primeiro e o atraso. A página anda pela "cabeça" do grupo (o menor id), no índice `(status, id)`: não
  agrega a tabela inteira. A busca por protocolo traz o grupo do brinde.
- **`shipment_for_logistics(p_id)`** (logística): os brindes do envio do brinde `p_id`, cada um com a situação, a faixa,
  o prazo e, nos ioiôs, o modelo; mais os modelos com saldo. Sem endereço (o endereço é o do detalhe, auditado).
- **`advance_redemptions(p_ids, p_para, p_rastreio, p_rastreio_url, p_modelos)`** (logística): de 1 a 20 ids do mesmo
  dono, todos na situação anterior a `p_para` (`aprovado` → `separado` → `enviado` → `entregue`), com a mesma entrega e
  o mesmo endereço (e, para marcar como entregue, o mesmo rastreio); senão `redemptions_not_grouped`. Tudo ou nada.
  - Separar: o modelo de cada ioiô (`p_modelos`: id do pedido → id do modelo), com saldo para todos os do mesmo
    modelo; os outros brindes não levam modelo.
  - Enviar: o código e o link obrigatórios na entrega em casa, os mesmos para todos.
  - Entregue: os contadores de entregue de cada prêmio e da peça comum (fardo), como no avanço de um brinde.
  - Um evento e um registro de auditoria por brinde (`resgate_avancado`, como hoje) e **um** aviso ao participante;
    no envio, **um** e-mail com todos os brindes (`brinde_enviado` com a lista `junto`; a fila aceita a chave nova).

## Serviço, CLI e tela

- Núcleo: `logistica.envios`, `logistica.envio` e `logistica.avancarEnvio`; o e-mail do envio lista os brindes
  (assunto novo "Seus brindes foram enviados", para aprovação no PR).
- CLI: `logistica envios`, `logistica envio --id` e `logistica avancar-envio --ids --para [--rastreio --link]
  [--modelos 12:3,13:4]`. O roteiro 3 separa e envia pelo envio.
- Site: Entregas com uma linha por envio ("3 brindes"); no detalhe, o quadro "Neste envio" com os brindes e os botões
  ("Marcar os 3 como separados", com o modelo de cada ioiô; "Marcar os 3 como enviados", com um código e um link;
  "Marcar os 3 como entregues"). Com mais de um brinde no envio, o passo de um brinde só sai das Ações (cancelar e os
  desfechos ficam). Até o `aplicar`, a lista falha (as funções novas ainda não existem na produção): rodar o
  `aplicar` logo depois do deploy.

## Aceite (testes vistos falhar antes do código)

pgTAP `054_envio_por_pessoa`: quem executa (matriz da `000`); a lista por envio (agrupa, separa por endereço e por
rastreio, o cursor, a busca); o envio de um brinde; separar com e sem modelo (saldo, modelo que falta ou sobra),
enviar com o código e o link (um aviso, um e-mail com a lista), entregue com os contadores; tudo ou nada (dono, endereço,
situação, ids); a gestão e a leitura fora das ações. Vitest: os serviços, o e-mail com a lista, os comandos, o roteiro 3
e as telas.
