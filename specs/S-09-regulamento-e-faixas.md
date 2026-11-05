# S-09 · Regulamento oficial, faixas automáticas, NF-e e CPFs impedidos (04/11/2026)

Spec do coordenador, com as decisões do responsável de 04/11/2026 (respostas no chat). Fonte da regra: regulamento oficial
`C:\Users\jay\Downloads\2026_regulamento_Baly_Energia_Boa (1).pdf` (leia as cláusulas citadas). Análise completa:
`regulamento-x-backend.md` (mesma pasta desta spec; IDs R-nn e D-nn citados abaixo vêm de lá).

## Decisões do responsável (04/11)
1. **Alinhar tudo ao regulamento antes da abertura**: catálogo do Anexo I, teto de 200 pontos por CPF, compras de
   05/11/2026 a 28/02/2027 e cadastro só até 28/02/2027 23:59:59 (São Paulo).
2. **Faixas automáticas hoje**: concessão automática, uma por faixa por CPF, sem débito de pontos, cumulativa (8.1–8.9).
3. **Aceitar NF-e (modelo 55) além da NFC-e (65)**: não há leitura automática de nota; o auditor confere a foto e os itens
   declarados. A chave continua obrigatória e única (cada documento uma vez, 7.2).
4. **CPFs impedidos**: tela no painel para adicionar/remover CPFs impedidos de se cadastrar, **só para administrador** =
   conta de auditor com `admin_roles.adm = true` (coluna nova, ligada só no banco, sem tela para conceder).
5. **Limite diário de cupons: 100 por participante** (responsável, 04/11), só como proteção contra abuso de requisições;
   não é regra da campanha (o regulamento não tem limite por dia) e não aparece como regra nos textos do site. Na migração
   da R1 (`max_cupons_dia = 100`). O sistema não sorteia nada (a cor do ioiô é da Promotora, D8).
6. **O regulamento não é alterado nem questionado por nós** (responsável, 04/11: "deixe ele exatamente como era o
   original; não temos nenhuma responsabilidade quanto a isso"). O site publica o **PDF oficial sem nenhuma alteração**
   (`/regulamento` serve o arquivo original); textos do site sobre a mecânica só repetem o que o PDF diz, sem acrescentar
   regra. Nenhum pedido de cláusula ou errata à Baly. O regulamento transcrito pelo colega não vai ao ar.

## Decisões do responsável sobre o front (04/11, à noite)
- **Front EXATAMENTE IGUAL ao do colega**, ao pé da letra: marcação, CSS, artes e **textos** dele (inclusive o nome
  "Vai e Volta", as datas 03/11 a 26/02, "troque pontos por prêmios" e os prazos que ele escreveu), mesmo onde
  divergem do regulamento oficial. Só sai o que é de demonstração do mockup (seletor "ESTADO DA TELA (MOCKUP)"); dados
  de exemplo viram os reais; segurança sem mudar o visual.
- **`/regulamento`**: visual e layout da página do colega; o texto das cláusulas é o do **PDF oficial, transcrito sem
  mudar uma vírgula**, com o PDF para baixar. Um regulamento só no ar.
- **Política de privacidade**: a seção 13 ("Proteção de dados pessoais") do regulamento do colega, palavra por palavra,
  em `/regulamento#privacidade`.

## Regulamento vs1 (05/11): o participante confirma o resgate
A Baly mandou a vs1 (`2026_regulamento_Baly_Energia_Boa_vs1.pdf`, sha256 `92313a10…`), publicada sem alteração em
`/regulamento` e para baixar. Muda a mecânica do brinde (8.1, 8.6.1, 8.6.2 e 9.2); o resto da S-09 continua valendo.
- Ao atingir a faixa (inclusive na concessão retroativa), o brinde nasce **`disponivel`**, sem endereço e sem prazo.
  Nada vai à logística sem a confirmação do participante; os pontos continuam sem débito.
- **`resgate confirmar`** (`confirm_redemption`, migração `resgate_confirmado`): só a concessão `disponivel` do próprio
  participante, uma vez; endereço do perfil ou outro, que passa a ser o do perfil (decisão de 05/11, sem a
  escolha, como no mockup do colega); senha de novo, Turnstile `resgate` e 20
  por hora. Vira `solicitado`, grava `confirmado_em` e `prazo_postagem_ate` = confirmação + 30 dias, e põe o e-mail de
  confirmação na fila `private.email_saida` na mesma transação (P-218; envio pelo relay do Google a cada 5 min).
- `set_profile_address` não libera mais brinde nenhum. `aguardando_endereco` é legado: a migração converteu os que
  havia para `disponivel` e o banco não o grava mais. A logística só vê do `solicitado` em diante.
- Cadastro (9.6, decisão do responsável de 05/11): celular opcional; endereço só no resgate, nunca no cadastro.
- Telas: a janela "Confirmar entrega" do `app-premios.html` do colega chama `confirmarResgateAcao`.

## Frente R1 · catálogo, período, NF-e, recusa no teto (B + U)
Posse: migração `regulamento_oficial` + pgTAP; `packages/core/src/{nfce,cupom}` e `leituras` **só** o serviço `regras`;
textos novos num bloco "R1" de `nucleo/mensagens.ts` e `MAPA_SQL`; CLI e roteiros/ataques que quebrarem por causa disto.
1. **Catálogo** (D5, R-10..R-14): inserir as 81 apresentações do Anexo I com SKU estável e legível
   (ex.: `trad-473`, `trad-sa-1l`, `pro-trop-250`), `nome`, `embalagem`, `pontos` (3/2/1 pela regra 6.2 e Anexo I §6.2–6.4) e
   `ordem` que agrupe por linha (Tradicionais, Sem Açúcar, Pro, Free, Kids) e sabor; **desativar** os 9 provisórios (não
   apagar: há cupons de teste com eles); `acelerador = false` em todos; sem `fardo`. **Respostas da Promotora (04/11)**:
   Baly Limão com açúcar existe só em 2 L e vale 3 pontos (como o Limão Sem Açúcar) → incluir "Baly Limão 2 L" ativo;
   Baly Kids: demais sabores 2 pontos, Kids Limão 3 pontos → duas entradas ativas ("Baly Kids (demais sabores)" e "Baly
   Kids Limão"), o auditor confere o sabor na foto; funcionários podem participar (lista de impedidos vazia).
2. **Período** (D3): `compras_inicio = 2026-11-05`, `compras_fim = 2027-02-28`, nova `cadastro_fim =
   2027-02-28T23:59:59-03:00` (só por migração). `check_receipt_key`, `issue_upload` e `submit_receipt` recusam depois de
   `cadastro_fim` com o código novo `cadastro_encerrado` (devolvido, não lançado). Reenvio por foto ilegível de cupom
   cadastrado no prazo continua permitido depois (4.3, 12.6).
3. **NF-e 55** (decisão 3): a chave aceita modelo 55 e 65 no SQL (`nfce_problem`/`check_receipt_key`) e no TS
   (`packages/core/src/nfce/chave.ts`), com o `tpEmis` válido de cada modelo pelos manuais oficiais; o QR continua só da
   NFC-e (a NF-e é digitada ou lida do código de barras do DANFE pelo navegador). Página oficial: NF-e → consulta do Portal
   Nacional da NF-e (confirme o endereço oficial); NFC-e → `consulta_uf` como hoje. `moderacao.ver` e o histórico passam a
   dizer o modelo (`modelo: 'nfce' | 'nfe'`). Textos para o participante: "nota fiscal" (não só "NFC-e").
4. **Teto, lado do envio** (D2): setting `max_pontos_cpf = 200` (insira com `on conflict do nothing`; a frente R2 também
   insere). `check_receipt_key` e `submit_receipt` recusam com `limite_campanha` quando o acumulado **aprovado** do
   participante já é ≥ 200. (O crédito limitado na aprovação é da R2.)
5. **`regras`** passa a devolver também `cadastro_fim`, `max_pontos_cpf` e `modelos_aceitos: ['nfce','nfe']`.
6. `versao_regulamento = '2026-11-05'` (D13).

## Frente R2 · faixas automáticas, teto no crédito, endereço no perfil, impedidos (B + A, com M na aprovação)
*(O status inicial `aguardando_endereco` e a liberação pelo endereço do perfil, abaixo, foram substituídos pela
confirmação do resgate da vs1: ver a seção "Regulamento vs1".)*
Posse: migração `brindes_por_faixa` + pgTAP; `private.aprovar_cupom` (e o caminho de "corrigir"); funções de resgate,
logística, estoque, leituras do participante (`cartela`, `premiosLogado`, `historicoResgates`); `packages/core/src/{conta,
resgate,admin}` e `leituras/logadas.ts`; textos num bloco "R2" de `mensagens.ts` e `MAPA_SQL`; CLI (`conta endereco`,
`admin impedidos`), roteiro 3 e ataques que quebrarem por causa disto.
1. **Teto no crédito** (R-15, D2): crédito = `least(pontos, 200 − acumulado_creditado)` sob a trava do perfil; excedente
   registrado no cupom (`pontos_creditados` ≠ `pontos`) e perdido.
2. **Concessão automática** (R-21..R-27, D1, D9): as faixas são os `reward_products` ativos (`faixa_pontos`). Depois de cada
   crédito, sob trava, para toda faixa ativa com `faixa_pontos ≤ acumulado` ainda não concedida: cria a concessão (pode
   reaproveitar `redemptions` com `origem = 'faixa'`), **sem lançar débito** no livro-razão, **única por (participante,
   faixa)** enquanto não cancelada (índice único parcial). Status inicial `aguardando_endereco` se o perfil não tem endereço,
   senão `solicitado` (com o endereço copiado cifrado). `prazo_postagem_ate = concedido_em + 30 dias`. Estoque vira só
   controle interno: nunca recusa nem aparece ao público. Ativar uma faixa depois concede, retroativamente, a quem já tem o
   acumulado (em lote, com limite). O `redeem` antigo (resgate pedido com débito) fica **desligado** (`resgate_desativado`).
3. **Endereço no perfil** (D1 d): `conta.endereco` (ler) → `{ cadastrado, resumo | null, atualizado_em | null }`, com o
   resumo mascarado (sem número completo nem CEP completo). `conta.definirEndereco` `{ endereco, senha, turnstile }` →
   confere a senha (como o resgate fazia), cifra no servidor, grava e passa as concessões `aguardando_endereco` para
   `solicitado` com o endereço → `{ resumo, brindes_liberados }`. Trocar o endereço não muda concessões já `aprovado` ou além.
4. **Leituras do participante**: `cartela` → `{ acumulado (≤ teto), teto, pontos_perdidos, em_analise, faixas: [{ id, nome,
   modelo, faixa_pontos, imagem_url, atingida, brinde: null | { protocolo, status, prazo_postagem_ate } }], proxima_faixa:
   null | { id, nome, faixa_pontos, faltam }, atividade }` (sem "saldo após", sem "disponível" de estoque);
   `historicoResgates` lista as concessões com a linha do tempo. `premiosLogado` = as faixas (sem estoque).
5. **Logística**: as concessões entram no fluxo atual (conferir → aprovado → separado → enviado → entregue; cancelar com
   motivo); a lista mostra `prazo_postagem_ate` e `atrasado`; filtro por `aguardando_endereco`.
6. **Administrador e CPFs impedidos** (decisão 4): `admin_roles.adm boolean not null default false`; função
   `private.eh_adm(uid, sid)` = papel auditor ativo + aal2 + sessão ≤ 8 h + `adm`. Serviços (só adm; senão `sem_permissao`
   ou o código equivalente que já existe): `admin.impedidosListar {cursor?, limite?}` → `{ itens: [{ id, cpf: '***.123.456-**',
   motivo, criado_em, criado_por }], proximo_cursor }`; `admin.impedidoAdicionar { cpf, motivo }` → `{ id, ja_cadastrado }`
   (CPF por HMAC, guarda só o mascarado; `cpf_invalido`, `cpf_ja_impedido`); `admin.impedidoRemover { id }` → `{ id }`.
   Tudo auditado. Reaproveite a tabela de impedidos que já existe (`private.staff_impedidos`, D6). `equipe.eu` devolve
   `adm` e, se adm, a tela `impedidos` em `telas`.

## Front (apps/web) que depende disto
- Participante: cartela com as 8 faixas (30, 45, 60, 75, 90, 120, 150, 200), progresso até 200, brindes com status e
  prazo; perfil com endereço de entrega (senha + Turnstile); cupom com "NFC-e (QR)" ou "NF-e (digitar a chave ou ler o
  código de barras)"; textos tirados do regulamento sem acrescentar regra (`regulamento-x-backend.md` §5); a página `/regulamento` publica o
  PDF oficial sem alteração.
- Painel: logística com prazo/atraso; prêmios = faixas (criar/ativar); tela **CPFs impedidos** só quando `eu.adm`.

## Verificação (cada frente)
pgTAP (`pnpm cli banco testar --ensaiar`, repetir se der trava ocupada por outra frente), Vitest, `pnpm typecheck && pnpm
lint && pnpm format:check && pnpm test`, matriz de chamada direta (`pnpm cli ataque matriz`) com as funções novas, roteiros
1–4 e painel e as fases de ataque afetadas, `--json`. `000_invariantes` atualizado com as funções novas.
