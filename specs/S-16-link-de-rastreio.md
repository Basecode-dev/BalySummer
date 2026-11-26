# S-16 · Link e código de rastreio para o participante (P-340, pedido urgente da Baly, 25/11/2026)

**Problema:** a logística já informa o **código** de rastreio ao marcar o brinde como enviado, e o participante o vê no
sino e em Prêmios, só como texto. Não há **link** da página de rastreio (Correios ou outra transportadora) e o envio não
manda **e-mail**. **Pedido:** "[URGENTE] Campo para enviar código de rastreio ao cliente": um campo para qualquer link,
com o código, que chegue ao participante no sino do app e por e-mail.

## Decisões do responsável (25/11)

1. **Código e link obrigatórios** para marcar como enviado (entrega em casa).
2. O link aceita **qualquer endereço que comece com `https://`** (até 300 caracteres), de qualquer transportadora.
3. A logística **corrige** o código e o link enquanto o brinde está enviado; o participante recebe outro aviso e outro
   e-mail.
4. No **reenvio** (9.10), o código e o link voltam a ser pedidos, e sai outro aviso e outro e-mail.
5. Brindes que **já estão enviados** não recebem nada retroativo; a logística completa o link pela correção (item 3).
6. **Um e-mail por envio**, pela fila que já existe (`private.email_saida`, com o relay do Google).

O regulamento não muda. Riscos aceitos: o link é digitado pela equipe e vai por e-mail a participantes. Por isso: só
`https://`, sem espaço, aspas, `<`, `>` nem barra invertida, o domínio aparece ao lado, abre em outra aba, e fica
registrado quem colocou e quando.

## Banco (migração `rastreio_link`)

- **`redemptions.rastreio_url`** e **`notifications.link`** (o mesmo formato, conferido no banco). O link do sino é do
  próprio participante (RLS da tabela); o do brinde não vai para a API (fora do GRANT de coluna).
- **`advance_redemption`** ganha `p_rastreio_url` (a assinatura de 5 argumentos sai com `DROP`): para `enviado` com
  entrega em casa, o código e o link são obrigatórios (`tracking_required`, `tracking_link_required`; formato errado:
  `tracking_link_invalid`). Ao enviar, o aviso no sino leva o link e entra o e-mail `brinde_enviado` na fila.
- **`update_redemption_tracking`** (logística, D34): só com o brinde `enviado`; código e link obrigatórios; o mesmo
  código e link não avisam de novo; conflito de interesse barrado (como no reenvio); auditoria `rastreio_corrigido`;
  aviso e e-mail de novo ("Rastreio atualizado").
- **`resend_redemption`** apaga o link junto com o código.
- **Leituras:** `historico_resgates`, `redemption_detail_logistics`, `notifications_list` e a cópia dos dados (LGPD)
  passam a trazer o link.
- E-mail `brinde_enviado`: protocolo, nome do brinde, código, link e se é correção (o CHECK da fila confere a forma).

## Serviços, CLI e telas

- `logistica.avancar` com `rastreio_url`; `logistica.corrigirRastreio` (`id`, `rastreio`, `rastreio_url`). CLI:
  `logistica avancar --link`, `logistica rastreio --id --rastreio --link`.
- **Painel (detalhe do brinde):** "Link de rastreio" ao lado do código para marcar como enviada; com o brinde enviado,
  "Corrigir rastreio".
- **Site:** o sino mostra "Acompanhar entrega" quando o aviso tem link; em Histórico › Recompensas, o código e o link
  (com o domínio), abrindo em outra aba.
- O núcleo aceita o banco **sem** a migração (campos novos com padrão nulo); até o `aplicar`, marcar como enviada falha
  (a função ainda não tem o link): rodar o `aplicar` logo depois do deploy.

## Aceite (testes vistos falhar antes do código)

pgTAP `048_rastreio_link`: link obrigatório e no formato; código obrigatório; aviso com link e e-mail na fila ao enviar;
correção só do enviado, com aviso e e-mail, e sem repetir quando nada muda; reenvio apaga o link; papéis; conflito de
interesse; leituras com o link; assinatura antiga apagada; matriz de funções (000). Vitest: serviços, e-mail, esquemas
(banco antigo e novo) e telas; roteiro 3 com o link.
