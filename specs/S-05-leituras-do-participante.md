# S-05 · Leituras do participante | Frente U (inclusive `endereco cep`) + B (migrações 2 e 3) | Status: rascunho

Fontes: plano v3 §3.2, §5 e §8 (Dias 3 e 4); v2.0 A.2 e A.5; `CLAUDE.md` regra 10; `CONTRATO-TELAS.md` (S2 a S4, A4 a
A7, P1, P3, H2 a H4, §1.2, L03, L10, L22); `DECISOES-DIA-0.md` (prevalece). Depende da S-01/S-02 (sessão,
`rate_hit_srv`), da S-04 (`reenvio_de`) e da S-07 (estados do resgate). `conta resumo` e `avisos listar` são da S-01.

## Telas que servem (protótipo: função e linhas)
- `viewHome`: prêmios (l. 969–972, `stockState` l. 856), produtos (l. 974–977), FAQ "limite por cupom" (l. 988);
  `viewReg` (l. 998–1006); passo 3 do cupom, "limite de N por cupom" (l. 1242).
- `viewApp` (l. 1163–1196), `cartelaHtml` (l. 1153–1162), `points()` e `nextTier` (l. 849–855): disponível, "+N em
  análise", acumulados, usados; 200 selos em 4 estados; próximo prêmio e "faltam N" (l. 1179, 1189–1190); "Prêmio
  liberado!" (l. 1188); atividade recente com 5 itens (l. 1191–1192).
- `viewPremios` (l. 1302–1308): faixa, estado, "Resgatar", "Faltam N pontos", "Esgotado"; folha de resgate com "N em
  estoque" (l. 1317) e CEP (l. 1323–1325, 1340–1342).
- `viewHist` (l. 1356–1366): cupons (loja, data, itens, protocolo, status, pontos, motivo, "Enviar novamente", chave) e
  resgates (linha do tempo de `STATUS_R`, l. 772, e rastreio).

## Comandos (CLI) e serviços (`packages/core/src/leituras/`): nome · entrada (Zod) · saída
- **Públicos** (`catalogo`, `regras`, `premios listar` sem login): chave publicável, sem sessão. As páginas públicas
  serão estáticas, revalidadas a cada 60 s: nenhuma consulta por visita anônima.
- **Logados** (DECISOES): `premios listar` logado, `cartela` e históricos chamam funções `service_role` com
  `p_user_id` + `p_session_id`, como `account_summary` e `notifications_list` da S-01: a sessão é conferida no banco
  (token de quem saiu não lê) e o nome da loja sai de `private.stores` sem abrir GRANT novo. A RLS e o GRANT de coluna
  continuam como segunda barreira.
- Resposta da API conferida por Zod; consultas independentes em paralelo (sem cascata de `await`). Listas: `cursor?`
  opaco e `limite` de 1 a 200 (padrão 20); saída `{itens, proximo_cursor}`; cursor adulterado → `entrada_invalida`.

| Comando · serviço | Entrada (Zod) | `dados` (campos do contrato) |
|---|---|---|
| `catalogo` · `leituras/catalogo` (reaproveita `catalogo/produtos.ts`) | — | `[{sku, nome, embalagem, pontos, acelerador, imagem_url?, ordem}]`, só ativos |
| `regras` · `leituras/regras` | — | `{max_pontos_cupom?, max_cupons_dia, max_fotos_cupom, foto_max_bytes, prazo_analise_h, compras_inicio, compras_fim, idade_minima, suporte_url?, termos:{regulamento, privacidade}}` |
| `premios listar` · `leituras/premios` | sessão opcional | `[{id, nome, modelo, faixa_pontos, imagem_url?, estado}]`, só ativos, por faixa; logado: + `disponivel` (unidades exatas, mantido pela DECISOES). "Resgatar" e "Faltam N" são calculados pela tela com o saldo do `conta resumo` |
| `cartela` · `leituras/cartela` | sessão | `{disponivel, acumulado, em_analise, usados, proximo_premio?:{id, nome, faixa_pontos, faltam, imagem_url?}, premios_liberados:{quantidade, maior?:{id, nome}}, atividade:[{tipo:'cupom'\|'resgate', status, rotulo, em, pontos}]}` (até 5) |
| `historico cupons [--cursor c] [--limite n]` · `leituras/historicoCupons` | `cursor?`, `limite` | `itens:[{id, protocolo, loja?, cnpj, uf, emissao (MM/AAAA), enviado_em, status, pontos, corrigido, qtd_total, itens:[{sku, nome, embalagem, qtd, qtd_aprovada?}], chave, motivo?, pode_reenviar, prazo_ate?}]` |
| `historico resgates [--cursor c] [--limite n]` · `leituras/historicoResgates` | `cursor?`, `limite` | `itens:[{id, protocolo, premio:{nome, modelo, imagem_url?}, pontos, em, status, eventos:[{status, em}], rastreio?, cancelado}]` |
| `endereco cep <cep>` · `packages/core/src/endereco/` (implementado pela frente U no Dia 4, PR #26; export `./endereco`, P-092) | `cep`: `^\d{5}-?\d{3}$`, normalizado para 8 dígitos | `{logradouro, bairro, cidade, uf}`; na falha, a tela libera a digitação manual |

**Regras de exibição** (protótipo e contrato §1.3):
- Pontos do cupom: aprovado → `pontos_aprovados` (já corrigido); em análise → `pontos_declarados`; reprovado ou
  estornado → 0. `emissao` em mês/ano (A.2); `enviado_em` com dia e hora.
- Status do cupom: "Em análise", "Aprovado", "Reprovado" (l. 1358), "Estornado" e "Aprovado com correção" (novos).
  Resgate: `solicitado` → `aprovado` → `separado` → `enviado` → `entregue`, ou `cancelado` (`STATUS_R`, l. 772);
  `solicitado` aparece como "Solicitado ✓ · Aprovado em andamento" (DECISOES §4, S8; contrato L22); `cancelado: true`
  sem o motivo interno.
- Score, sinais, página obrigatória, ficha do participante (S-06) e sinalização da conta nunca aparecem ao participante
  (DECISOES §4.4).
- `pode_reenviar`: reprovado, motivo com `permite_reenvio` (só "Foto ilegível") e sem reenvio já feito. O reenvio
  começa pelo histórico (H3), pelo `protocolo` (S-04; §4.4).
- Cartela: usado até `usados`, confirmado até `acumulado`, em análise até `acumulado + em_analise` (como
  `cartelaHtml`); "Cartela 2" acima de 200, calculada pela tela.
- `proximo_premio`: menor faixa ativa acima do disponível (como `nextTier`); sem próximo, "Você pode resgatar qualquer
  prêmio!" (l. 1179). `premios_liberados`: faixas ≤ disponível, ativas e com `disponivel > 0`.
- `atividade.rotulo`: loja, CNPJ formatado ou modelo do prêmio; `pontos` com sinal (+N, 0, −N).

### `endereco cep` (ViaCEP)
- URL montada só com os 8 dígitos validados: `https://viacep.com.br/ws/{cep}/json/`, com o host numa constante.
- `fetch` com `AbortSignal.timeout(3000)`, `redirect: 'error'`, corpo lido até 8 KB e `content-type` JSON.
- Resposta por Zod: campos texto de até 120 caracteres, `uf` entre as 27, `cep` igual ao pedido. `erro: true` ou
  `"true"` → `cep_nao_encontrado`; qualquer outra falha → `cep_indisponivel`.
- Exige sessão; 30 consultas por hora por participante (`rate_hit_srv`). O CEP nunca vai para log, Sentry ou erro.
- O ViaCEP entra na política de privacidade como serviço consultado (DECISOES; aviso à Baly).

## Funções SQL: novas ou alteradas · migração · quem executa · o que o banco confere
**Já serve (GRANT + RLS):** `products` (anon; `qtd_alerta` fora); `reward_products`: anon vê `estado`, logado também
`disponivel` (já está no GRANT de `authenticated`), e `estoque_total`, `reservado`, `entregue` e `valor_mercado`
continuam fora; `balances`, `receipts`, `receipt_items`, `rejection_reasons`, `redemptions` e `redemption_events` têm
as colunas e a RLS de que as funções abaixo precisam.

**Falta hoje:**
1. `settings` só a gestão lê (política `settings_select_gestao`), e leitura pública não usa a chave secreta →
   **`public.regras_publicas()`** (migração 2): `stable`, `security definer`, `search_path = ''`, `execute` para `anon`
   e `authenticated`, lista fechada de chaves (as do `regras` acima). Nunca devolve parâmetros do risco ou da amostra,
   `captcha_ativo` nem `modo_instabilidade`. Entra como exceção do lint 0028/0029 na matriz de `000_invariantes`.
   Chaves novas: `prazo_analise_h` e `foto_max_bytes` (S-03/S-04) e `suporte_url` (texto, pode ser nulo).
2. `private.stores` não é legível: nome e cidade da loja saem de **`private.nome_loja(cnpj)`** (`stable`), com a razão
   social **sem sequência de CPF** (MEI); sem nome conhecido, só o CNPJ (DECISOES). Ficam nulos até existir o job de
   lojas (contrato L10); a tela mostra CNPJ + UF.
3. Índice para "em análise": `receipts (user_id) include (pontos_declarados) where status = 'em_analise'`.
4. **Funções de leitura** (**migração 3**, DECISOES: a frente U precisa delas no Dia 3): `stable`, `security definer`,
   `search_path = ''`, só `service_role`, `private.sessao_valida` antes de tudo, nada escrito:
   - **`cartela(p_user_id, p_session_id)`**: `jsonb` com os números, próximo prêmio, liberados e atividade; p95 <
     150 ms no banco;
   - **`historico_cupons(p_user_id, p_session_id, p_antes_em, p_antes_id, p_limite, p_id)`**: *keyset*
     `(created_at, id) <` sobre `receipts_user_created_idx`; `p_limite` cortado em 200; `p_id` devolve um cupom só
     (`cupom ver`); itens e motivo por `jsonb_agg`, sem N+1;
   - **`historico_resgates(p_user_id, p_session_id, p_antes_em, p_antes_id, p_limite)`**: idem, sobre
     `redemptions_user_idx`, com os eventos de `redemption_events` em ordem e o mapa de status do participante.
   - O cursor é `{em, id}` em base64url, montado e conferido pelo serviço; as funções só leem linhas de `p_user_id`.
5. **`premios listar` logado** (DECISOES §4.3): função de leitura `service_role` da **migração 5**, com nome definido
   pela B e as mesmas regras do item 4, que devolve `disponivel` dos prêmios ativos.

## Do cliente vem só / Nunca vem do cliente
- **Só:** cursor opaco e limite (cortado em 200); CEP (8 dígitos); a sessão nas leituras logadas.
- **Nunca:** `user_id` ou filtro de outro participante; URL ou host do ViaCEP; saldo, estoque ou pontos (sempre do banco).

## Erros (código do contrato §1.3 → mensagem; os comuns estão na S-03)
| Código | Mensagem |
|---|---|
| `entrada_invalida` | cursor adulterado, `limite` fora da faixa ou CEP fora do formato (campo `cep`: "CEP inválido: são 8 números.", **novo**) |
| `sessao_encerrada` | leitura logada com sessão encerrada ou alheia (texto do contrato) |
| `cep_nao_encontrado` | "CEP não encontrado. Preencha o endereço." (contrato) |
| `cep_indisponivel` | "Não conseguimos buscar o CEP agora. Preencha o endereço." (contrato) |
| `limite_excedido` | "Muitas tentativas. Tente de novo em alguns minutos." (CEP) |
| `erro_interno` | catálogo indisponível: a página pública mantém a última versão (contrato S2 e S3) |
| (estados vazios) | "Nenhum cupom ainda.", "Nenhum resgate ainda.", "Cadastre seu primeiro cupom para começar a juntar selos." (l. 1361, 1362, 1192) |

## Aceite (nomes dos testes, escritos e vistos falhar antes do código)
**Roteiro/CLI**
- S05-01 `catalogo`, `regras` e `premios listar` sem login → produtos ativos; teto, limite, período e prazo; estado sem quantidade
- S05-02 `premios listar` logado → `disponivel` em unidades para cada prêmio ativo
- S05-03 `cartela` no fim do roteiro 2 → disponível, acumulado, em análise e usados batem com o livro-razão; próximo prêmio; liberados
- S05-04 `historico cupons` com 45 cupons e `--limite 20` → 3 páginas (20, 20, 5), sem repetir nem faltar, em ordem decrescente
- S05-05 `historico resgates` com linha do tempo e rastreio; `solicitado` mostrado como "Solicitado ✓ · Aprovado em andamento"; cancelado sem motivo interno
- S05-06 `endereco cep 01001000` → logradouro, bairro, cidade e UF; CEP inexistente → `cep_nao_encontrado`
- S05-07 `--json` de cada comando com exatamente os campos do contrato e nenhuma chave proibida (contrato §4, regra 7): sem score, sinais, página obrigatória, ficha nem sinalização

**API direta**
- S05-A1 anon lê `reward_products.disponivel`, `estoque_total`, `reservado` ou `valor_mercado` → negado; `products.qtd_alerta` → negado
- S05-A2 anon e participante leem `settings` direto → vazio ou negado; `regras_publicas()` devolve só as chaves da lista
- S05-A3 `cartela`, `historico_cupons`, `historico_resgates` e a função do `premios listar` logado com JWT de participante → sem permissão (só `service_role`)
- S05-A4 serviço com sessão encerrada (depois de `conta sair`) ou alheia → `sessao_encerrada` (inclusive `premios listar` logado)
- S05-A5 cursor forjado (ids de outro participante, base64 inválido, JSON estranho) → `entrada_invalida` ou só linhas do próprio participante; `limite 5000` → `entrada_invalida`

**pgTAP**
- S05-P1 `cartela`: disponível = saldo; acumulado; usados; em análise = Σ `pontos_declarados` em análise; próximo = menor faixa ativa acima do saldo; liberados só com estoque
- S05-P2 saldo negativo depois de estorno → números como estão e nenhum prêmio liberado
- S05-P3 `historico_cupons`: *keyset* estável com `created_at` empatado; limite 200; pontos por status; `pode_reenviar` só com "Foto ilegível" e sem reenvio anterior; `p_id` de outro participante → vazio
- S05-P4 `historico_resgates`: eventos em ordem; `solicitado` mapeado; sem endereço, hash, chave de idempotência nem motivo interno
- S05-P5 `regras_publicas()` executável por `anon`; não devolve parâmetros do risco ou da amostra, `captcha_ativo`, `modo_instabilidade`
- S05-P6 `nome_loja` com razão social "FULANO 12345678909" → sem a sequência de CPF
- S05-P7 com 10 mil cupons sintéticos na transação, `explain` de `cartela` e dos históricos usa índice (sem Seq Scan em `receipts`)
- S05-P8 matriz do `000_invariantes`: funções de leitura só `service_role` (exceto `regras_publicas`), sem `auth.uid()` e sem escrita

**Vitest**
- S05-V1 ViaCEP: URL só com os 8 dígitos; `redirect: 'error'`; timeout de 3 s; corpo acima de 8 KB → `cep_indisponivel`
- S05-V2 resposta com HTML, campo inesperado, UF inexistente ou CEP diferente → `cep_indisponivel`; `erro: true` e `"true"` → `cep_nao_encontrado`
- S05-V3 CEP com letras, 7 dígitos ou `../` → `entrada_invalida`, sem chamada de rede
- S05-V4 cursor: codifica e decodifica `{em, id}`; qualquer outra forma → `entrada_invalida`
- S05-V5 formatação: mês/ano, CNPJ alfanumérico formatado, rótulos de status do cupom e do resgate (com `solicitado`)

## Pode cair se atrasar · Fora do escopo · Perguntas abertas
**Pode cair:** `endereco cep` (o plano §8 já o marca assim; a tela fica com a digitação manual); atividade recente
dentro da `cartela`; o teste de `explain` com 10 mil cupons (vai para o CI noturno).
**Fora do escopo:** pontos maduros (decisão da Baly); nome da loja pela BrasilAPI (L10); imagens de prêmio e produto
(`imagem_url` nulo até a L25); avisos e `conta resumo` (S-01); páginas estáticas (etapa das telas); "Baixar meus dados"
automático (DECISOES §4.4 e §4.5: o `conta pedir-lgpd` da S-01 só registra o pedido).

**Decidido no Dia 0 (`DECISOES-DIA-0.md`; o §4 prevalece):**
1. **Cronograma:** `cartela` e históricos vão para a **migração 3** (a frente U precisa delas no Dia 3).
2. **Leituras logadas:** por função `service_role` com a sessão conferida no banco, como na S-01; a RLS fica como
   segunda barreira. As públicas (`catalogo`, `regras`, `premios listar` anônimo) seguem pela chave publicável.
3. **Nome da loja:** razão social sem a sequência de CPF (MEI); sem nome conhecido, só o CNPJ.
4. **Estoque exato para quem está logado:** mantido (`disponivel` no GRANT de `authenticated`).
5. **ViaCEP:** entra na política de privacidade como serviço consultado (aviso à Baly).
6. **Resgate (§4, S8):** estados atuais do banco; `solicitado` aparece como "Solicitado ✓ · Aprovado em andamento".
7. **`premios listar` logado (§4.3):** função `service_role` da migração 5, com nome definido pela B.
8. **Privacidade (§4.4):** o participante nunca vê score, sinais nem sinalização da conta.
9. **LGPD (§4.4 e §4.5):** o pedido é o `conta pedir-lgpd` da S-01; pedido repetido devolve o mesmo protocolo.

**Perguntas abertas:** nenhuma.
