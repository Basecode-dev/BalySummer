# Relatório da Fase 1: Banco e regras centrais

| | |
|---|---|
| **Data** | 06/10/2026 |
| **Branch / PR** | `fase-1/banco-e-regras` · PR nº 2 em `Basecode-dev/BalySummer` |
| **Banco** | 7 migrações aplicadas no projeto `BalySummer`; 17 tabelas em `public`, 7 em `private`, 27 funções |
| **Situação** | Núcleo do banco entregue e atacado. Aguardando o "ok" do responsável para o merge e para a Fase 2 |

## Feito

**Banco (uma migração por assunto):**

| Migração | O que traz |
|---|---|
| `fundacao` | Privilégios padrão revogados (nada em `public` é exposto sem GRANT), schema `private`, `has_role` (papel + MFA, com a hierarquia do plano), `admin_roles`, `audit_log` imutável, `settings` com tipo conferido e `set_setting` |
| `politica_unica_por_acao` | Uma só política de leitura por tabela, papel e ação |
| `contas` | `profiles` (CPF e celular só cifrados, CPF buscado por HMAC), `consents` imutável, aparelhos, registros de acesso do Marco Civil, pedidos LGPD, avisos |
| `catalogo` | Os 9 produtos do protótipo com pontos provisórios, histórico de pontos, lojas, produtos de resgate com estoque e os 4 motivos de reprovação |
| `cupons` | Chave NFC-e validada no banco (CNPJ alfanumérico, DV com ASCII − 48, UF, modelo 65, período), `receipts`, itens com pontos congelados, fotos, `check_receipt_key`, `submit_receipt`, limite de tentativas |
| `nfce_problem_imutavel` | Correção de marcação apontada pelo linter |
| `pontos_e_resgates` | `points_ledger` só de inserção, `balances` derivada por gatilho, moderação (`claim_next_receipt`, `claim_receipt`, `release_receipt`, `review_receipt`) e resgate (`redeem`, `advance_redemption`, `cancel_redemption`, `restock`) |

**Decisões de desenho que valem para as próximas fases** (registradas no `CLAUDE.md`):

- **O participante lê só colunas previstas, até da própria linha.** Ele tem o token da sessão e pode chamar a API
  direto, fora do site. Risco, sinais, situação "sinalizada", hashes de aparelho e IP e dados da SEFAZ ficam fora do
  GRANT. A equipe lê dados de participantes por função.
- **O que o servidor calcula, o participante não consegue forjar.** A foto é registrada por uma função que só a chave
  secreta chama; o "QR da foto confere", o hash da imagem, o aparelho e o IP saem dali, não do cliente.
- **Recusa que precisa deixar rastro é devolvida, não lançada.** Tentativa com chave repetida e estouro do limite de
  conferências ficam gravados, porque uma exceção desfaria o próprio registro.
- **Ordem fixa de travas** (cupom ou resgate → produto → saldo), para não haver deadlock.

**Ferramentas:**

- `pnpm cli banco testar [--ensaiar]`: executor de pgTAP sem Docker. O ensaio aplica as migrações pendentes e os
  testes numa transação que é desfeita, então uma migração só é aplicada de verdade depois de testada.
- Conexão com o banco com TLS conferido contra a autoridade certificadora da Supabase (idêntica, por impressão
  digital, à publicada no repositório oficial da Supabase CLI). A verificação não foi desligada.
- `pnpm cli ataque fase1`, `pnpm cli produtos listar`, `pnpm cli seed`.
- CI: job novo que monta o banco do zero num Postgres descartável, roda o pgTAP com a ferramenta oficial, o linter e
  os ataques de corrida.

## Testes

| Verificação | Resultado |
|---|---|
| pgTAP no projeto (`pnpm cli banco testar`) | **363 passaram, 0 falharam** (7 arquivos) |
| pgTAP num banco novo, com a ferramenta oficial (CI) | **363 passaram, 0 falharam** (7 arquivos) |
| Testes de unidade (`pnpm test`) | **117 passaram, 0 falharam** (9 arquivos) |
| `pnpm typecheck`, `pnpm lint`, `pnpm format:check` | sem erros |
| `pnpm supabase db lint` (schemas `public` e `private`, falhando em aviso) | nenhum erro ou aviso |
| `pnpm audit --prod --audit-level high` e assinaturas | nenhuma vulnerabilidade; 180 assinaturas conferidas |
| Conferência do banco depois de 4 rodadas de ataques | soma do livro-razão = soma dos saldos; nenhum estoque negativo; nenhum cupom com mais de um crédito; nenhuma chave ocupada em dobro |

Para as proteções mais importantes, conferi que o teste **falha sem a proteção** (mutação da migração ainda não
aplicada): privilégios padrão, exigência de MFA, reenvio por outra conta e "QR da foto confere".

## Ataques (`pnpm cli ataque fase1`, contra o banco do projeto)

| Cenário | Resultado | Evidência |
|---|---|---|
| Ler dado privado, alterar pontos e chamar funções pela API pública, sem login | **Bloqueado** | Catálogo público lido (controle); 19 leituras, 5 escritas, 11 funções e o schema privado: 0 aceitas |
| 200 resgates simultâneos para um produto com 10 unidades | **Bloqueado** | 10 resgates, 190 recusas por estoque; 10 unidades reservadas e 10 débitos |
| 20 resgates simultâneos do mesmo participante, com saldo para um só | **Bloqueado** | 1 resgate, 19 recusas; saldo final 0 |
| O mesmo pedido de resgate enviado 15 vezes ao mesmo tempo | **Bloqueado** | 1 resgate gravado; saldo 270 de 300 |
| 2 cupons simultâneos de quem já enviou 4 no dia; 12 de quem não enviou nenhum | **Bloqueado** | 1 aceito e 1 recusado (total 5); 5 aceitos e 7 recusados (total 5) |
| Duas contas enviando a mesma chave no mesmo instante (10 rodadas) | **Bloqueado** | Sempre 1 cupom por chave |
| O mesmo cupom aprovado em 12 sessões ao mesmo tempo | **Bloqueado** | 1 crédito no livro-razão |
| 8 auditores pedindo o próximo cupom da fila no mesmo instante | **Bloqueado** | 8 cupons diferentes |

**Atacado nos testes pgTAP, papel por papel** (anônimo, participante, outro participante, auditor sem MFA, auditor,
logística, gestão e dono do banco):

- participante lendo ou alterando dados de outro: perfil, consentimentos, avisos, cupons, itens, extrato, saldo,
  resgates e linha do tempo;
- escrita direta em tabela (cupom, itens, livro-razão, saldo, resgate, estoque, pontos, papéis, auditoria);
- `UPDATE`, `DELETE` e `TRUNCATE` no livro-razão, na auditoria, nos consentimentos e nos históricos;
- participante se dando papel, forjando papel no metadata, aprovando o próprio cupom, registrando a própria foto;
- auditora decidindo o próprio cupom; decisão sem reserva ou com reserva vencida; aprovar duas vezes;
- tabela ou função nova nascendo sem privilégio; matriz exata de GRANTs e de funções expostas.

## Vulnerabilidades e defeitos encontrados e corrigidos

| # | Achado | Gravidade | Correção e teste |
|---|---|---|---|
| 1 | Projeto criado com exposição automática (achado da Fase 0): todo objeto novo em `public` nascia aberto para `anon` e `authenticated`, inclusive `EXECUTE` em funções | Alta | Privilégios padrão revogados na primeira migração. `000_invariantes` cria tabela, sequência e função de sonda e exige zero privilégio; a matriz de GRANTs é conferida linha a linha |
| 2 | Pela API, o participante leria colunas internas da própria linha (conta sinalizada, risco, sinais, aparelho) | Alta | GRANT por coluna. Testes exigem erro de permissão em cada coluna interna |
| 3 | Dados calculados pelo servidor (QR da foto, hash, aparelho) poderiam ser forjados numa chamada direta à função de envio | Alta | `register_receipt_photo` só para a chave secreta; `submit_receipt` aceita apenas fotos registradas por ela. Testado |
| 4 | Certificado do banco não reconhecido pelo Node: o caminho fácil seria desligar a verificação de TLS | Média | Autoridade da Supabase fixada no repositório depois de conferida contra a fonte oficial |
| 5 | Duas políticas de leitura na mesma tabela (aviso do Performance Advisor) | Baixa | Migração de correção + invariante que barra a repetição |
| 6 | Função marcada como imutável sem ser (linter do banco) | Baixa | Migração de correção; o conferidor do linter passou a rodar dentro dos testes, portanto também no ensaio |
| 7 | Testes de banco conferiam totais do banco inteiro e quebraram quando o projeto ganhou dados | Média (falso alarme futuro) | Cada teste passou a olhar só o que cria |

## Pendências e riscos

- **Security Advisor não fica "sem alertas", e não vai ficar.** Ele acusa o lint 0029 para toda função
  `security definer` chamável por quem está logado (14 funções hoje). É exatamente o desenho exigido pelo briefing
  (§5 e §9): escrita só por função, com autorização dentro dela. Proposta de critério para o portão: **nenhum alerta
  além do 0029 nas funções listadas na matriz de `000_invariantes`** e do aviso informativo de RLS sem política nas
  tabelas de `private`. Preciso do seu ok para adotar esse critério.
- **Dados de teste no projeto** (D28): 176 contas, 224 cupons, 160 lançamentos, 48 resgates e 116 linhas de auditoria,
  todos de teste (`@teste.local`, `origem = 'teste'`). Livro-razão e auditoria são imutáveis, então a limpeza da
  Fase 11 precisará de um procedimento próprio, com os gatilhos desligados de propósito. Cada `pnpm cli ataque fase1`
  acrescenta cerca de 45 contas.
- **Datas da campanha provisórias** (R5): compras de 01/10/2026 a 28/02/2027, em `settings`.
- **Ficou para as fases previstas no plano**, não para esta:
  - sinais e *score* de risco (`risk_score` nasce 0): Fases 4 e 5;
  - `sefaz_endpoints` e a fila da SEFAZ: Fase 3;
  - correção de quantidades, segunda opinião, dupla aprovação, lote, detectores, estatísticas, conferência do
    livro-razão, estorno e exportações: Fase 5;
  - `push_subscriptions`: Fase 6; jobs do `pg_cron`: Fase 7;
  - `pnpm cli produtos editar`: Fase 2, porque depende do login de administrador com MFA (a função já existe e está
    testada).
- **Bloqueio de autoaprovação** cobre o próprio cupom. Contas ligadas por CPF ou aparelho entram na Fase 5.
- **Plano Free do Supabase:** banco em 31 MB de 500 MB. Sem impacto nesta fase.
- **Achados da Fase 0 ainda abertos:** chaves legadas ativas no Supabase, `main` sem proteção (plano Free do GitHub),
  verificação em duas etapas não exigida na organização.

## O que preciso de você para a Fase 2

Do `GUIA-MANUAL.md` §6:

1. **C1, serviço de e-mail:** a Baly tem um provedor que aguente o volume, ou seguimos com o Resend (padrão)?
2. **Resend + DNS** (se for o Resend): conta no nome da Baly, domínio de envio, registros SPF/DKIM/DMARC criados pela
   TI, chave de API só de envio no `.env.local` (`RESEND_API_KEY`, `EMAIL_REMETENTE`) e pedido de aumento do limite de
   10 envios por segundo. **O aquecimento do domínio começa aqui e leva 3 a 4 semanas.**
3. **Painel do Supabase:** Authentication → Rate Limits → ligar **IP Address Forwarding**.
4. **O15:** haverá pré-lançamento sem mídia de 1 a 2 semanas para aquecer o e-mail?

Desta fase:

5. **Ok para o critério do Security Advisor** descrito acima.
6. **Chaves legadas do Supabase:** desligar no painel (Settings → API Keys). Fica mais importante na Fase 2, que é a
   de autenticação.

## Situação do CI

**Verde** no commit `045546e` do PR nº 2, nos dois jobs:

- **Tipos, lint, testes e auditoria:** tudo passou.
- **Banco do zero:** as 7 migrações montaram um Postgres novo; o pgTAP com a ferramenta oficial deu
  `Files=7, Tests=363, Result: PASS` (o mesmo total do executor da CLI); o linter não achou nada; os 7 ataques de
  corrida foram bloqueados. O ataque pela API pública não se aplica ao CI (o banco descartável não tem a API) e
  rodou contra o projeto.

O commit que acrescenta este relatório dispara uma nova execução no mesmo PR; o resultado aparece lá.
