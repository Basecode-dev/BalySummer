# S-32 · A planilha de Entregas segue o filtro e traz o rastreio (P-397; pedido da logística da Baly, 29/12/2026)

**Problema:** com o filtro em "Enviada", "Baixar planilha (CSV)" trazia só os brindes a enviar, sem rastreio. A S-19
decidiu assim em 26/11. Não havia como exportar os enviados com o código de rastreio.

## Decisão do responsável (29/12): muda as decisões 1 e 2 da S-19

1. A planilha traz **a situação escolhida no filtro** da tela. "Todas as situações" traz todas. A busca por protocolo
   não muda a planilha.
2. Três colunas novas, **no fim** (as outras não mudam de lugar): "Código de rastreio", "Link de rastreio" e
   "Enviada em".
3. **Dados mínimos (LGPD):** CPF, celular e endereço só nos brindes a enviar ("Endereço conferido" e "Separada"). Nos
   outros (enviada, entregue, não entregue e cancelada), a cifra nem sai do banco. Nome e e-mail continuam.

O que não muda: só a logística baixa, 5 por hora, alerta à gestão a cada uma, até 5.000 linhas, nada guardado no
servidor, a proteção contra fórmula (S-19).

## Banco (migração `planilha_com_filtro`; pede `aplicar`)

- `logistics_sheet(p_user_id, p_session_id, p_status)`: `p_status` nulo é "todas"; fora das seis situações da
  logística, `invalid_input`, sem gastar o limite. A assinatura antiga sai com `DROP`.
- **Ordem:** primeiro os brindes a enviar, do prazo mais perto ao mais longe; depois os outros, do envio mais recente ao
  mais antigo. Assim o corte de 5.000 nunca tira um brinde a enviar para pôr um já enviado.
- **"Enviada em"** é o último `enviado` do andamento (`redemption_events`), só em enviada, entregue e não entregue. O
  brinde extraviado que voltou para "Separada" vem sem data e sem rastreio.
- O alerta à gestão (`planilha_exportada`) ganha a chave `situacao` (`todas` ou a situação).

## Serviço, CLI e tela

- `logistica.planilha {status?}`. Quem excluiu a conta (nome nulo) sai com o nome vazio, sem derrubar a planilha.
- Código de rastreio só com números, com 12 dígitos ou mais ou com zero na frente, vai como texto (`="0012…"`): o Excel
  o mostraria como `1,23E+13` ou cortaria o zero. Só dígitos entram nessa forma, então não abre caminho para fórmula.
- Nome do arquivo: `entregas-<situação>-AAAA-MM-DD-HHMM.csv`.
- CLI: `logistica planilha [--status <s>]`, ainda só com a contagem e as colunas.
- Tela: o botão usa a situação do filtro; a dica deixa de dizer "(sem CPF)", errada desde 04/12 (P-393).
- **Entre o merge e o `aplicar`:** a função nova ainda não existe, e o botão responde `servico_pausado`. Rodar o
  `aplicar` logo depois do merge.

## Aceite (testes vistos falhar antes do código)

- **pgTAP 051:** cada situação só com as suas linhas; todas, na ordem; as cifras só nos brindes a enviar; o rastreio, o
  link e a data do último envio; o reenviado sem data; situação de fora recusada sem gastar o limite; a situação no
  alerta; o corte.
- **Vitest:** o CSV do enviado e do a enviar; o código numérico; o nome vazio; a entrada; o banco sem a função; a CLI e
  a tela com o filtro.
