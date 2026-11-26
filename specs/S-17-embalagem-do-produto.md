# S-17 · Editar a embalagem do produto (P-331, lista de demandas da Baly, 26/11/2026)

**Problema:** no painel (Catálogo › Produtos participantes), "Mudar nome" troca só o nome; a embalagem ("473 ml",
"2 L"…) ficou fixa por decisão de 09/11. O Baly Kids está cadastrado como "200 ml", e no cupom ele vem como 220 ml.
**Pedido:** "Campo para editar produto na tabela (Kids 200ml)".

## Decisões do responsável (26/11)

1. A equipe que já muda o nome (auditor e gestão) passa a mudar também a **embalagem**, no mesmo formulário.
2. O Kids passa a **220 ml** nesta entrega (as duas entradas do Anexo I); se estiver errado, a Baly corrige pela tela.
3. Os modelos de ioiô não entram (o pedido é do produto).

O regulamento não muda: o Anexo I não fixa a embalagem do Kids (5), e a lista da página inicial (do colega) mostra
"todas as apresentações" do Kids, sem tamanho.

## Banco (migração `embalagem_produto`)

- **`edit_product(p_user_id, p_session_id, p_sku, p_nome, p_embalagem)`** (D34, só `service_role`): auditor e gestão;
  trava a linha do produto; o nome de 2 a 80 caracteres e a embalagem de 1 a 40 (como a tabela), sem espaço nas
  pontas nem repetido e sem caractere de controle (`invalid_product_name`, `invalid_product_packaging`,
  `product_not_found`). Um alerta à gestão por campo que muda: `produto_renomeado` (já existe) e
  `produto_embalagem_alterada` (novo, com o antes e o depois). Nada muda, nada alerta.
- `set_product_name` continua (a CLI `produtos nome` e o site até o `aplicar`).
- O SKU, os pontos e os cupons já enviados não mudam: os itens do cupom guardam o SKU, e as telas leem o nome e a
  embalagem do catálogo.
- `update` do Kids: `kids_sabores_200` e `kids_limao_200` de "200 ml" para "220 ml" (só se ainda estiverem com 200 ml).

## Serviço, CLI e tela

- `produtos.editar` (`sku`, `nome`, `embalagem`) → `{sku, nome_antes, nome_depois, embalagem_antes, embalagem_depois}`;
  erro novo `embalagem_do_produto_invalida`. CLI: `produtos editar --sku --nome --embalagem`.
- **Painel:** o botão "Mudar nome" vira **"Editar"**; a janela "Editar produto" tem o nome e a embalagem. A auditoria
  mostra "Embalagem do produto alterada".
- Até o `aplicar`, "Editar" falha (a função ainda não existe na produção): rodar o `aplicar` logo depois do deploy.

## Aceite (testes vistos falhar antes do código)

pgTAP `049_embalagem_produto`: quem executa e papéis; só a embalagem, só o nome e os dois juntos, com um alerta por
campo; espaços; nada muda, nada alerta; recusas; o Kids em 220 ml; `000` (matriz de funções), `012` (31 ações de
alerta) e `028` (o Kids em 220 ml). Vitest: o serviço (papéis, espaços, campos e erros do banco), os 145 códigos de
erro e a tela (botão "Editar" e o aviso).
