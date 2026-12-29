# S-19 · Planilha da logística (P-341, lista de demandas da Baly, 26/11/2026)

> **Mudou em 29/12/2026 (S-32, `specs/S-32-planilha-com-filtro.md`):** a planilha segue o filtro da tela e traz o
> rastreio. As decisões 1 e 2 abaixo ficam como registro; o CPF entrou em 04/12 (P-393).

**Problema:** a logística vê os brindes no painel (Entregas) um a um. Para separar e postar fora do sistema (etiquetas,
transportadora), ela não tem como tirar a lista. **Pedido:** "Opção de Exportar Planilha para a Logística".

## Decisões do responsável (26/11)

1. Entram **só os brindes que faltam enviar**: "Endereço conferido" (`aprovado`) e "Separada" (`separado`).
2. Com **e-mail e celular**, **sem CPF**.
3. Formato **CSV**, sem pacote novo.

## Cuidados (dados pessoais, LGPD-18 do v2.0)

- É leitura em massa de endereços, de propósito. O `logistica ver` tem um teto de 120 endereços por hora. A planilha
  tem o seu próprio limite: **5 por hora por pessoa**, com a recusa devolvida (`rate_limited` → `limite_excedido`).
- Cada exportação vai para a auditoria **com alerta à gestão** (`planilha_exportada`), só com a contagem (`linhas`,
  `cortado`). Nenhum dado pessoal vai para a auditoria.
- O arquivo não é guardado no servidor e não tem link. O navegador da logística o salva direto. O aviso da tela diz
  para usar só na entrega e apagar depois.
- Só a logística baixa a planilha (o banco, o serviço e a tela conferem o papel).
- **Injeção de fórmula:** toda célula vai entre aspas. A que começa com `=`, `+`, `-` ou `@` ganha um apóstrofo.
  Quebras de linha e tabulações viram espaço.
- Texto com cara de JWT sai da célula. Sem isso, o filtro do site (`limpar`) tiraria a planilha inteira da resposta.
- Até 5.000 linhas (cerca de 2,5 MB, abaixo dos 4,5 MB da Vercel), do prazo de postagem mais perto ao mais longe. Se
  houver mais, a planilha diz que cortou, e o alerta também.

## Banco (migração `planilha_logistica`)

- **`logistics_sheet(p_user_id, p_session_id)`** (D34, só `service_role`, só a logística). Devolve os brindes
  `aprovado` e `separado` que estão na fila da logística (`na_logistica`), na ordem do prazo e até 5.000. Cada linha
  traz:
  - protocolo, situação, brinde, faixa, modelo e modelo escolhido (ioiô);
  - entrega, liberação, prazo e atraso;
  - o participante: id, para decifrar; nome; e-mail;
  - as cifras do celular (a do pedido ou a do perfil) e do endereço.
- `planilha_exportada` entra nas ações de alerta, com as chaves `linhas` e `cortado`.

## Serviço, CLI e tela

- `logistica.planilha` → `{csv, linhas, cortado, arquivo}`. O celular e o endereço são decifrados com a AAD do dono,
  como no `logistica ver`. Se uma cifra não abre, as células ficam vazias e o caso é registrado só pelo motivo.
- Formato do CSV, para o Excel em português:
  - `;` como separador, UTF-8 com BOM e CRLF;
  - 21 colunas, de "Protocolo" a "Ponto de referência";
  - datas no horário de Brasília;
  - CEP com hífen, para o Excel não cortar o zero da frente;
  - nome do arquivo `brindes-a-enviar-AAAA-MM-DD-HHMM.csv`.
- CLI: `logistica planilha` mostra só quantas linhas há e as colunas, **nunca as linhas** (nem no `--json`). O
  roteiro 3 confere isso com a varredura de saída.
- **Painel (Entregas):** botão "Baixar planilha (CSV)", só para a logística. Sem brinde a enviar, não baixa nada.

## Aceite (testes vistos falhar antes do código)

- **pgTAP `051_planilha_logistica`:**
  - papéis: só a logística; auditor, gestão e sem sessão recusados;
  - linhas: só as situações certas, na ordem do prazo; as colunas, e nada de CPF; o celular do pedido ou do perfil;
    o modelo escolhido;
  - auditoria: alerta à gestão só com a contagem;
  - limite: 5 por hora, e a recusa não alerta;
  - corte: com mais de 5.000, a planilha e o alerta dizem que cortou;
  - mais `000` (matriz de funções) e `012` (32 ações de alerta).
- **Vitest:**
  - CSV: BOM, `;`, CRLF, colunas, campos decifrados, datas e CEP;
  - injeção de fórmula e texto com cara de JWT;
  - cifra que não abre, vazia e com corte;
  - papéis, limite e respostas fora da forma;
  - CLI (roteiro 3) e tela.
