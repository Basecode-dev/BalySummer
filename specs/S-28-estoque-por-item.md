# S-28 · Estoque por item, para apresentar (P-371, P-372; 01/12/2026)

**Problema (P-371):** a tabela do Estoque é por faixa. Nas faixas que levam o fardo, o nome é o do brinde inteiro, mas os
números são só da outra peça (Energito, Cooler, caixa do kit). O fardo fica numa linha à parte, e os ioiôs, numa seção
embaixo, com outros nomes de coluna. A Baly precisa apresentar o estoque **por item físico** para pedir mais compras, num
farol semanal ("em gráfico de barra, pra eu poder passar um farol semanal de quando precisa comprar mais").

**Problema (P-372):** o aviso "Faltam N … Reponha" aparece para o fardo e para os ioiôs, mas não para a faixa com estoque
próprio que fica negativa. Na produção, em 01/12, o kit da faixa de 200 tinha mais brindes concedidos que o total, e a
tela só dizia "Esgotado".

## Decisões (01/12: o responsável e a Baly aprovaram o esboço)

1. **A tabela da logística e a seção dos ioiôs por modelo não mudam.** Uma seção nova, **"Estoque por item"**, entra
   embaixo de tudo, na mesma tela e para os mesmos papéis (logística, auditor e gestão). Ela só lê: não repõe nem ajusta.
2. **Cada item físico aparece uma vez,** somando as faixas que o levam:

   | Item | Comprado | Prometido | Entregue |
   |---|---|---|---|
   | Cada peça comum (hoje, o Fardo Baly Limão, das faixas de 45, 75 e 200) | o total da peça | o reservado da peça | o entregue da peça |
   | Cada faixa com estoque próprio (hoje, Energito, Minicooler e Kit Caixa Baly Verão) | o total da faixa | o reservado da faixa | o entregue da faixa |
   | **Ioiô Baly (todos os modelos):** uma linha só, para as faixas por modelo | o total dos modelos | os já separados mais os concedidos à espera da separação | o entregue das faixas de ioiô |

   - **Prometido:** os brindes já concedidos, entregues ou não. **Livre:** o comprado menos o prometido. Quando fica
     negativo, aparece como "faltam N". No ioiô, o livre é o "Restante" da seção dos modelos.
   - Uma faixa inativa sem total e sem brinde fica fora. Com números, aparece com a nota "faixa inativa".
   - **A ordem:** as peças primeiro, depois as faixas com estoque próprio, pela faixa, e o ioiô por último.
3. **O farol é pelo % livre** (livre ÷ comprado), como no esboço. O núcleo guarda os limites.

   | Farol | % livre |
   |---|---|
   | Verde ("Em dia") | 30% ou mais |
   | Amarelo ("Atenção") | de 10% a menos de 30% |
   | Vermelho ("Comprar já") | menos de 10%, zerado, em falta ou sem nada comprado |
4. **"Dura": por quanto tempo o livre dá, no ritmo dos últimos 14 dias.**
   - O ritmo de um item são as concessões não canceladas das faixas dele nos últimos 14 dias, divididas por 14 (por
     dia). O fardo soma as três faixas, e o ioiô soma as cinco.
   - O "Dura" é o livre dividido pelo ritmo, em semanas, arredondado para baixo: "≈ N semanas".
   - Menos de 7 dias: "menos de 1 semana". Livre zero ou negativo: "já falta". Sem concessão em 14 dias: "sem saída em
     14 dias".
   - O "Dura" é só informação. O farol continua pelo % livre. Se a Baly quiser o farol pelo "Dura", basta trocar a regra
     no núcleo, sem migração.
5. **O nome de cada item.** O campo novo `nome_no_estoque` da faixa dá "Minicooler", como no esboço. A migração preenche
   as faixas de 45 (Energito), 75 (Minicooler) e 200 (Kit Caixa Baly Verão).
   - Sem o campo (antes do `aplicar`, ou numa faixa criada depois), o nome sai do da faixa: o que vem depois do último
     "+", sem a quantidade na frente ("01 Cooler" vira "Cooler"). Sem "+", o nome inteiro.
   - O nome do fardo é o da peça. O do ioiô é "Ioiô Baly (todos os modelos)".
   - O nome do participante e o do regulamento não mudam. Trocar o nome no estoque pede uma migração: a tela para isso
     fica para depois.
6. **O que a seção mostra,** como no esboço:
   - **Três quadros no topo:** "Comprar já", "Atenção" e "Em dia", cada um com os nomes dos itens da sua cor. Com um item
     só no quadro, vem também o detalhe dele: "faltam 14 para os brindes já concedidos" ou "73 livres (20%) · ≈ 2
     semanas". Sem item na cor: "Nenhum item".
   - **Uma barra por item,** na escala dele (o maior entre o comprado e o prometido):
     - **as partes:** entregue (verde), prometido a entregar (azul), falta (vermelho listrado) e livre (verde-claro);
     - **o que acompanha:** a legenda, o farol de cada item e a linha "N comprados · N prometidos · N livres (P%)" ou
       "faltam N".
   - **A tabela-resumo,** com as colunas Item, Comprado, Prometido, Entregue, Livre, Farol e Dura.
   - "Atualizado em dd/mm/aaaa, hh:mm", no horário de Brasília.
   - O botão **"Imprimir ou salvar em PDF"**. A impressão leva só a seção, sem o menu nem o resto da tela.
   - As cores são só os tokens do colega. A cor nunca é a única pista: o farol vem escrito, e a barra traz os números no
     `aria-label`.
7. **P-372 entra junto.** Na tabela da logística, cada faixa com estoque próprio negativo ganha o mesmo aviso do fardo:
   "Faltam N de {faixa} para os brindes já concedidos. Reponha no Estoque."

## Banco (migração `estoque_por_item`)

- **`reward_products.nome_no_estoque`:**
  - texto opcional, de 2 a 40 caracteres;
  - fica fora do GRANT do participante;
  - a migração o preenche nas três faixas com o fardo, achadas pela `peca_id` e pela faixa (45, 75 e 200).
- **`stock_list` devolve também o `nome_no_estoque`:** mesma assinatura, com `create or replace`.
- **`stock_pace(p_user_id, p_session_id)`:**
  - devolve `{dias: 14, desde, faixas: [{premio_id, concedidos}]}`, com as concessões não canceladas criadas nos
    últimos 14 dias, por faixa;
  - leitura para logística, auditor e gestão;
  - `security definer`, com `search_path = ''`, só `service_role`, e a sessão e o papel conferidos no banco.
- **Índice em `redemptions (created_at)`:** a janela de 14 dias não varre a tabela inteira. Já existia (o
  `redemptions_created_at_idx`, da migração `resumo`); o repetido que a `estoque_por_item` criou sai na
  `estoque_indice_repetido` (o Performance Advisor acusou em 01/12).

Não há função de escrita nova. A seção não guarda nem mostra dado pessoal: só contagens.

## Núcleo, CLI e tela

- **`estoque.ritmo`:** um serviço de leitura, com os mesmos papéis, que chama a `stock_pace`.
- **`estoquePorItem({ faixas, pecas, modelos, ritmo })`:** função pura em `packages/core/src/resgate/`. Devolve os itens,
  o farol, o "Dura" e os quadros. Com `ritmo` nulo, o "Dura" fica vazio.
- **A CLI `estoque por-item [--json]`** chama as quatro leituras e a mesma função.
- **`saidaEstoqueListar`** aceita o `nome_no_estoque` opcional (nulo antes do `aplicar`).
- **Tela:**
  - o componente de servidor `EstoquePorItem`, mais o botão de imprimir no cliente;
  - a impressão num CSS module novo (o CSS do colega não muda);
  - a página carrega o ritmo no mesmo `Promise.all` das outras leituras;
  - o aviso "Faltam" das faixas vai no `Estoque.tsx`.

## Ordem de subida

O deploy vem antes do `aplicar`. Até lá:
- sem a `stock_pace`, a coluna "Dura" mostra "—", com a nota "o ritmo aparece depois da atualização do banco";
- sem o campo, o nome sai da regra (aparece "Cooler");
- o resto usa as leituras que já existem.

## Pode cair

- O botão de imprimir: a Baly pode tirar print da tela.
- O "Dura": fica só o farol pelo % livre, e a migração leva só o campo do nome.

Nunca caem os testes nem o aviso "Faltam" das faixas.

## Aceite (testes vistos falhar antes do código)

**pgTAP (arquivo novo):**
- o campo preenchido nas três faixas e fora do GRANT do participante;
- a `stock_list` devolve o campo;
- a `stock_pace` conta, numa faixa criada pelo teste, só as concessões não canceladas dos últimos 14 dias;
- os papéis: a logística, o auditor e a gestão leem; o participante e a leitura não;
- a matriz da `000` (a função só para `service_role`).

**Vitest:**
- a junção:
  - o fardo somando as três faixas, também no ritmo;
  - o ioiô pelos modelos;
  - o kit em falta: vermelho e "já falta";
- os limites do farol:
  - 9,9%, 10%, 29,9% e 30%;
  - nada comprado;
- o "Dura":
  - menos de 1 semana;
  - sem saída;
  - sem ritmo;
- os itens:
  - a faixa inativa, vazia ou com números;
  - o nome pelo campo e pela regra;
  - a ordem;
- o serviço `estoque.ritmo`;
- o esquema sem o campo;
- a tela:
  - a seção embaixo de tudo, com os quadros, as barras e a tabela;
  - sem o ritmo;
  - o aviso "Faltam" da faixa (P-372).

**Ataques:** a `stock_pace` na lista de funções só `service_role` e o `nome_no_estoque` nas colunas internas.

**CLI:** a saída de `estoque por-item --json` no dev, colada no PR.
