# S-18 · Resumo com dias únicos e a série da campanha (P-342, lista de demandas da Baly, 26/11/2026)

**Problema:** no Resumo do painel, "Cupons na fila por idade" agrupa os dias em faixas ("Até 1 dia útil", "2 a 3",
"4 a 5", "6 a 10", "Mais de 10"), e "Prazos de postagem" também ("Vencem em até 3 dias", "até 7"). Os gráficos por dia
mostram só os últimos 30 dias. **Pedido:** "Ajustar a tela de resumo de dashboard pra ampliar para mais dias": em todos
os gráficos, dias únicos e não conjuntos.

## Decisões do responsável (26/11)

1. **Fila:** um dia por barra, em **dias úteis** (como hoje), com o aviso de que são dias úteis, de 0 até o cupom
   mais antigo da fila.
2. **Prazos de postagem:** também um dia por barra.
3. **Gráficos por dia** (cupons, cadastros, pontos e resgates): a campanha inteira, não só 30 dias.

Os prazos de postagem contam em **dias corridos**: o prazo do regulamento (9.2) é de 30 dias corridos, e a barra da
tela de Entregas já conta assim. Contar em dias úteis faria "faltam 5 dias" virar 7 corridos. O regulamento não muda.

## Banco (migração `resumo_dia_a_dia`)

- Instantâneo do "agora": `fila.por_dia` (`dias_uteis`, `total`), de 0 até o mais antigo, com os dias sem cupom; e
  `prazos_por_dia` (`dias`, `total`), os mesmos pedidos de `prazos` (solicitado, aprovado, separado). Os dias que faltam
  são arredondados para cima, como na tela de Entregas; depois do prazo, negativo. Vai do mais atrasado ao mais longe,
  com os dias sem pedido. As faixas antigas (`por_idade`, `prazos`) continuam, para o site de antes do `aplicar`.
- `admin_resumo`: `prazos_por_dia` nas duas visões. A série vai do primeiro dia do diário até hoje: no mínimo 30 dias
  fechados, como antes, e no máximo 200.
- O instantâneo é refeito no fim da migração, já com as chaves novas.

## Núcleo e tela

- Contrato: `fila.por_dia` e `prazos_por_dia` são nulos quando o banco ainda não tem a migração, porque o site sobe
  antes do `aplicar` (lição da P-333). A série aceita até 201 dias.
- Fila: "0 dias úteis", "1 dia útil", "12 dias úteis"…, com mais de 10 em vermelho. O aviso diz "Dias úteis: de
  segunda a sexta, sem contar feriados".
- Prazos: "Atrasados há 2 dias", "Vencem agora", "Vencem em 1 dia"… As cores são as da tela de Entregas (até 3 dias
  em vermelho, até 7 em amarelo). O aviso diz "Dias corridos".
- Gráficos por dia: "Dia a dia desde o início da campanha, e hoje (parcial)".
- Sem os dias (banco antes do `aplicar`), a tela mostra as faixas de antes.

## Aceite (testes vistos falhar antes do código)

- **pgTAP `050_resumo_dia_a_dia`:**
  - fila: +1 no dia útil de cada cupom; contígua desde 0; a soma é o total; o último dia é o do mais antigo; as faixas
    batem com os dias;
  - prazos: −1, 2 e 30 dias; o enviado não conta; contíguos; a soma bate com as faixas, e os atrasados com os dias
    negativos; a logística vê os mesmos;
  - série: o tamanho, os 150 dias e o teto de 200.
- **pgTAP `040`:** a série com o tamanho da campanha.
- **Vitest:**
  - contrato com e sem as chaves novas, ordem, repetidos e série de 202 dias;
  - textos e níveis dos dias;
  - tela: nas duas visões, com os dias e sem eles.
