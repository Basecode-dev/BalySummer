# S-04 · Envio de cupom | Frente U (serviços e CLI) + B (migração 2 `cupom_v2`) | Status: rascunho

Fontes: plano v3 §3.1, §3.3 (sinais e regras) e §4; v2.0 §8.1 a §8.3, A.4, AC-28, AC-30; `CONTRATO-TELAS.md` (K11 a
K14, H2, H3, L07, L08, L30); `DECISOES-DIA-0.md` (prevalece; versão simplificada no §4, S3, S5 e S7, e os §4.4 e
§4.5). Depende da
S-01/S-02 (sessão, `log_access_srv`, `private.audit(p_actor, …)`) e da S-03 (chave, `foto_id`, Turnstile em
`cupom url`). Alimenta a S-06 (sinais, score, página obrigatória) e a S-05 (`cupom ver` = item do histórico).

## Telas que servem (protótipo: função e linhas)
- `viewCupom` passo 3 (l. 1237–1242): catálogo, *stepper* de 0 a 99, total ao vivo, "limite por cupom"; passo 4
  (l. 1243–1248): "Confira e envie"; sucesso (l. 1249–1255): pontos em análise e protocolo; `send` (l. 1292–1297).
  **Ajustes (v2 A.2):** "normalmente em até 48 h" (`prazo_ate`); o teto por cupom só aparece se existir.
- `viewHist`, "Enviar novamente" (l. 1360): o reenvio pelo protocolo, só com foto nova (contrato K6 e H3). `cupom ver`:
  um cupom (l. 1359–1361).

## Comandos (CLI) e serviços (`packages/core/src/cupom/`): nome · entrada (Zod) · saída
| Comando · serviço | Entrada (Zod) | `dados` |
|---|---|---|
| `cupom enviar --chave … --item sku=qtd … --foto <uuid> … [--idem <uuid>]` · `cupom/enviarCupom` | `chave` (esquema da S-03); `fotos`: 1 a `max_fotos_cupom` `foto_id` (uuid), sem repetição; `itens`: 1 a 50 de `{sku: ^[a-z][a-z0-9_]{1,30}$, qtd: inteiro 1–99}`, sem SKU repetido; `idem` (uuid; a CLI gera se faltar) | `{id, protocolo:'C-<id>', pontos, status:'em_analise', prazo_ate}`. O mesmo `idem` devolve o mesmo cupom |
| `cupom reenviar --protocolo <C-123\|123> --foto <uuid> … [--idem <uuid>]` · `cupom/reenviarCupom` | `protocolo` (inteiro > 0; aceita `C-`); `fotos` e `idem` como no `enviar`; **sem chave e sem itens** | igual ao `enviar` |
| `cupom ver --id <C-123\|123>` · `cupom/verCupom` | `id` (inteiro > 0; aceita `C-`) | um item de `historico cupons` (contrato H2; S-05) |

`enviarCupom` e `reenviarCupom`: Zod → `SessaoVerificada` → `log_access_srv` (rota `cupom.enviar` ou `cupom.reenviar`)
→ função SQL → erro mapeado → Zod. **Sem Turnstile** (DECISOES): ele é pedido só em `cupom url` (S-03), uma vez por
cupom. A chave nunca vai na URL: o reenvio é identificado pelo protocolo. **A saída nunca traz score, sinais,
sinalização nem página obrigatória** (contrato §4, regra 7; §4.4), e o participante nunca recebe `conta_sinalizada`
(§4.5). `verCupom` chama `historico_cupons(…, p_id)` da S-05.

## Funções SQL: novas ou alteradas · migração · quem executa · o que o banco confere
`submit_receipt(p_user_id, p_session_id, p_access_key, p_items, p_foto_ids uuid[], p_idem uuid)`, migração 2:
`security definer`, `search_path = ''`, `lock_timeout` de 2 s, **só `service_role`**; a assinatura
`(text, jsonb, bigint[], text, integer)` de `authenticated` sai com `DROP`. Numa transação, com travas na ordem perfil →
trava consultiva do dia → cupom original (reenvio) → fotos:
1. `private.sessao_valida`; perfil `bloqueado` → `account_blocked`; `modo_instabilidade` → `service_paused`. Perfil
   `sinalizado` **não** é recusado: o envio é aceito e ganha o sinal interno `conta_sinalizada` (abaixo).
2. `idem` já usado pelo dono → devolve o cupom existente (L07; `unique (user_id, idem)`).
3. **5 por dia:** `pg_advisory_xact_lock('cupom:' || uid)` (como hoje) e contagem dos cupons do dia no fuso de São
   Paulo, de qualquer status e com reenvio → `daily_limit` acima de `max_cupons_dia` (5).
4. Chave: `nfce_problem(…, p_hoje)` (S-03). Ocupada por outro → `key_already_used` + `key_attempts` (devolvido).
5. Fotos: `foto_ids` do dono, `processado`, sem cupom e com menos de 24 h (`for update`), senão `photo_invalid`.
6. **Pontos lidos uma vez (AC-28):** um único `select` dos `products` para um array local; SKU inexistente →
   `items_invalid`, inativo → `product_inactive`. Soma, teto (`max_pontos_cupom`) e `receipt_items` saem do mesmo array;
   no fim o banco confere `pontos_declarados = least(Σ qtd × pontos_unit, teto)` (senão aborta: `erro_interno`).
7. Sinais, score e página obrigatória (abaixo); INSERT (`unique_violation` → `key_already_used`), itens, fotos,
   `devices`, `stores`, `audit` e `notify`, como hoje. Devolve `prazo_ate = now() + prazo_analise_h`.

**Reenvio** (DECISOES §4, S5; §4.4; migração 2, função própria ou parâmetro do `submit_receipt`, com nome definido pela
B): recebe o protocolo do original, `foto_ids` e `idem`; **a chave, os itens e os pontos vêm do original**, nunca do
cliente: `receipt_items` (com `pontos_unit`) e `pontos_declarados` são copiados, e o passo 6 não relê os `products`.
`cupom checar-chave` com a chave de um cupom próprio reprovado continua respondendo `chave_ja_usada` (S-03); o reenvio
começa pelo histórico (H3), pelo protocolo. Segue os passos 1 a 5 e 7 (conta no limite de 5 por dia) e, entre o 3 e o
4, com o original travado (`for update`), confere: do mesmo dono, senão `receipt_not_found` (igual a inexistente);
`reprovado`, com motivo de `permite_reenvio`, não é reenvio e não tem reenvio (`unique (reenvio_de)`), senão
`resend_not_allowed`; nenhuma foto com o `sha256_original` de uma foto do original, senão `resend_same_photo`.

### Sinais e score (no INSERT; `signals jsonb` = `[{codigo, peso, params}]`, `sinais text[]` = os códigos)
Pesos em `settings` (objeto): **inteiros de 0 a 100, conferidos por CHECK no banco (sem pesos negativos)**;
score = min(100, Σ pesos). Limiares e pesos com nomes definidos pela B. A S-06 filtra a fila por `sinais`. O
participante nunca vê score, sinais nem sinalização (§4.4).

| Código | Quando | Peso inicial (§4.4) |
|---|---|---:|
| `muitos_itens` | 20 unidades ou mais no cupom (Σ `qtd`; parâmetro) | 20 |
| `pontos_altos` | `pontos_declarados` ≥ 40 (parâmetro) | 20 |
| `foto_repetida` | SHA-256 do original já visto em outra foto | 40 |
| `chave_ja_tentada` | `key_attempts` desta chave por outra conta | 30 |
| `conta_nova` | perfil com menos de 3 dias (parâmetro) | 10 |
| `mesma_loja_repetida` | 3 ou mais cupons do mesmo CNPJ enviados pela conta no dia (São Paulo) | 15 |
| `aparelho_compartilhado` | o aparelho do envio aparece em outras contas (`private.devices`) | 20 |
| `conta_sinalizada` (interno) | perfil `sinalizado` no envio | igual ao corte de risco alto |

**Risco alto:** score ≥ corte de risco alto (**40**, §4.4). O sinal interno `conta_sinalizada` tem peso igual ao corte
(lido do mesmo parâmetro), então o cupom de conta sinalizada sempre fica com risco alto.

**Página obrigatória** (colunas descritas como `pagina_obrigatoria` (sim/não) e `pagina_motivos` (`risco_alto`,
`pontos_altos`, `amostra`); nome final pela B; não existe `trilha`; DECISOES §4, S3; §4.4): motivo `risco_alto`,
`pontos_altos` (40 pontos ou mais) ou `amostra`, sorteio fixo de 5% (parâmetro) no envio, no banco, por
`private.sortear(chance)` com `gen_random_uuid()` (nunca `random()` nem o `id`). **A amostra é controle de qualidade,
não prêmio:** não muda pontos, status nem prazo, e o participante não vê. Na moderação (S-06), aprovar com página
obrigatória exige `confere` (`pagina_pendente`), e **`diverge` sempre impede aprovar**, mesmo quando a página não era
obrigatória (§4.4).

Pesos, limiares, corte e chance da amostra ficam com `settings.nivel = 'so_migracao'` (coluna da S-08, que nasce na
migração 3 com esse padrão): `set_setting` recusa (`setting_migration_only`).

### Colunas e dados (migração 2)
- `receipts`: `pagina_obrigatoria`, `pagina_motivos` (nomes finais pela B), `reenvio_de bigint unique → receipts`,
  `idem uuid` (`unique (user_id, idem)`). Sem coluna `trilha` (a fila é uma só, S-06). Tudo fora do GRANT do
  participante, como score e sinais hoje.
- `qr_url` sempre nula: `check (qr_url is null) not valid` e depois `validate`; sai o índice `receipts_sefaz_fila_idx`.
- Índices: `receipt_photos (sha256_original)` (S-03) e o que `mesma_loja_repetida` consulta (conta, CNPJ e dia; a B
  define).
- `settings`: limiares e pesos dos sinais (valores iniciais do §4.4), corte de risco alto (40), chance da amostra e
  `prazo_analise_h` (48).
- **Na S-06 (migração 3; DECISOES):** "Itens declarados não conferem" passa a `permite_reenvio = false` (só "Foto
  ilegível" reenvia). A S-04 só lê `permite_reenvio`.

### O que fica registrado
- `audit_log` (`private.audit(p_actor := uid, …)`): `cupom_recebido` `{pontos, score, pagina_obrigatoria,
  reenvio_de}`. Nunca CPF, chave, caminho, IP ou aparelho (invariante BD-17).
- `access_logs` (`log_access_srv`, uma linha por usuário + HMAC do IP + hora): toda chamada com sessão válida de
  `cupom url`, `processar`, `enviar` e `reenviar`, inclusive as recusadas; rota sem parâmetros (`cupom.enviar`).
- `notifications`: `cupom_recebido`, como hoje. `key_attempts`: chave ocupada.

## Do cliente vem só / Nunca vem do cliente
- **Só:** chave e itens (`sku`, `qtd`) no envio; protocolo no reenvio; os `foto_id` devolvidos por `cupom url`; `idem`
  (o Turnstile vai só no `cupom url`, S-03).
- **Nunca:** pontos, teto, status, score, sinais, página obrigatória, amostra, chave ou itens no reenvio, `user_id`,
  `qr_url`/`qr_versao`, aparelho e IP (vêm do adaptador) e data.

## Erros (código do contrato §1.3 ← código SQL → mensagem; os de chave e os comuns estão na S-03)
| Contrato ← SQL | Mensagem |
|---|---|
| `limite_diario` ← `daily_limit` | "Você já enviou {n} cupons hoje. Volte amanhã." (contrato) |
| `conta_restrita` ← `account_blocked` | "Não foi possível concluir. Fale com o suporte." (não revela bloqueio nem sinalização; o envio de conta sinalizada é aceito) |
| `foto_invalida` ← `photo_invalid` | "Envie a foto de novo." |
| `itens_invalidos` ← `items_invalid`; `produto_inativo` ← `product_inactive` | "Marque os produtos Baly do cupom." (l. 1239) / "Um produto marcado saiu da campanha. Revise os itens." |
| `reenvio_nao_permitido` ← `resend_not_allowed` | "Este cupom não pode ser enviado de novo." |
| `reenvio_mesma_foto` ← `resend_same_photo` | "Envie uma foto nova do cupom." (**novo**) |
| `tente_novamente` ← `55P03` do `lock_timeout` | "Tente novamente em instantes." (**novo**) |
| `cupom_nao_encontrado` ← `receipt_not_found` | "Cupom não encontrado." (`cupom ver` e `cupom reenviar`; cupom de outro participante dá a mesma resposta) |

## Aceite (nomes dos testes, escritos e vistos falhar antes do código)
**Roteiro/CLI**
- S04-01 roteiro 2 até o envio: `checar-chave` → `url` → `processar` → `enviar` → `cupom ver` mostra "Em análise" com os pontos e `prazo_ate`
- S04-02 6º cupom do dia → `limite_diario` com a mensagem
- S04-03 conta sinalizada → envio aceito, com o sinal `conta_sinalizada`, risco alto e página obrigatória; a saída não mostra nada disso nem traz `conta_sinalizada`
- S04-04 reprovado por "Foto ilegível" (auditor de teste) → `checar-chave` da mesma chave dá `chave_ja_usada`; `cupom reenviar --protocolo` com foto nova → aceito, com os itens e os pontos do original e `reenvio_de`
- S04-05 2º reenvio → `reenvio_nao_permitido`; reprovado por motivo sem reenvio → `reenvio_nao_permitido`; mesma foto → `reenvio_mesma_foto`
- S04-06 o mesmo `idem` duas vezes → o mesmo protocolo; `idem` novo com a mesma chave → `chave_ja_usada`
- S04-07 `--json` do `enviar` e do `reenviar` com exatamente os campos do contrato (K13), sem score, sinais, página obrigatória, caminho ou URL

**API direta e ataques**
- S04-A1 `submit_receipt` e a função de reenvio com JWT de participante e de auditor → sem permissão; a assinatura antiga não existe
- S04-A2 serviço com `foto_id` de outro participante → `foto_invalida`
- S04-A3 participante lê de `receipts` as colunas `risk_score`, `signals`, `sinais`, `pagina_obrigatoria`, `pagina_motivos` (nomes finais da B) → permissão negada
- S04-A4 participante B pede `cupom ver` do cupom de A → `cupom_nao_encontrado`; select direto → vazio
- S04-A5 corrida no limite diário: 10 envios simultâneos com 4 já feitos no dia → exatamente 1 aceito
- S04-A6 troca de pontos em laço (`set_product_points`) durante 50 envios → todo cupom com `pontos_declarados = least(Σ qtd × pontos_unit, teto)`
- S04-A7 a mesma chave enviada ao mesmo tempo por duas contas → 1 aceito; o outro `chave_ja_usada`, com `key_attempts`
- S04-A8 `cupom reenviar` com o protocolo de outro participante → `cupom_nao_encontrado`, igual a um inexistente; chave ou itens no reenvio → `entrada_invalida`

**pgTAP**
- S04-P1 cada um dos 7 sinais e o interno `conta_sinalizada`, acionado sozinho, grava o código e o peso de `settings` (valores iniciais do §4.4); score = min(100, soma)
- S04-P2 pesos negativos, decimais ou acima de 100 → recusados pelo banco
- S04-P3 página obrigatória: score ≥ 40 → `risco_alto`; 40 pontos → `pontos_altos`; abaixo disso, só com `amostra`; nada disso muda pontos, status ou prazo
- S04-P4 amostra: `private.sortear(0,05)` em 10.000 sorteios fica entre 3,5% e 6,5%; o resultado não depende do `id` nem dos pontos
- S04-P5 perfil `sinalizado`, sem outro sinal → aceito, com `conta_sinalizada` de peso igual ao corte, risco alto e `risco_alto` em `pagina_motivos`
- S04-P6 limite diário vira à meia-noite de São Paulo, não à do UTC; o 6º é recusado; o reenvio conta
- S04-P7 leitura única dos pontos: a invariante vale em todo INSERT; a troca de pontos depois do envio não muda o cupom
- S04-P8 reenvio: só o mesmo dono; só motivo com `permite_reenvio`; original que já é reenvio → recusado; `unique (reenvio_de)`; chave, itens e pontos copiados do original (com `set_product_points` entre o envio e o reenvio, os pontos não mudam); mesmo `sha256_original` → `resend_same_photo`
- S04-P9 `key_already_used` é devolvido, não lançado: `key_attempts` gravado e nenhum cupom criado
- S04-P10 conta bloqueada → `account_blocked`; sessão de outro usuário ou encerrada (`tests.sessao()`) → recusada; `idem` repetido → mesmo cupom
- S04-P11 `audit_log` `cupom_recebido` com `actor` = participante e só as chaves permitidas em `dados`; aviso criado
- S04-P12 `qr_url` sempre nula (CHECK validado); nenhuma recusa devolve `Failing row`

**Vitest**
- S04-V1 entrada: SKU repetido, `qtd` 0, 100 ou 1,5, fotos demais ou repetidas, `idem` que não é uuid, protocolo inválido, chave ou itens no reenvio → `entrada_invalida`, sem chamar o banco
- S04-V2 todo código desta spec tem texto em `mensagens`; código SQL desconhecido → `erro_interno`
- S04-V3 `enviarCupom` e `reenviarCupom` não chamam o Turnstile (só o `cupom url` chama; DECISOES)
- S04-V4 `log_access_srv` chamado uma vez por envio ou reenvio (inclusive recusado depois da sessão), com rota sem parâmetros

## Pode cair se atrasar · Fora do escopo · Perguntas abertas
**Pode cair:** nada desta spec.
**Fora do escopo:** sinais que comparam cupons, detectores em massa, assistentes, ações em lote, filtros salvos,
dupla aprovação e "loja conferida" (depois da abertura e antes da mídia; DECISOES §4, S7); sinais do QR da foto (S2);
CNPJ pela BrasilAPI; dHash; estatísticas incrementais; e-mail e push do "cupom recebido".

**Decidido no Dia 0 (`DECISOES-DIA-0.md`; o §4 prevalece):**
1. **Sinais (§4, S7; §4.4):** os 7 da tabela, sem pesos negativos (CHECK), com os pesos iniciais do §4.4
   (`muitos_itens` 20, `pontos_altos` 20, `foto_repetida` 40, `chave_ja_tentada` 30, `conta_nova` 10,
   `mesma_loja_repetida` 15, `aparelho_compartilhado` 20). **Risco alto: score de 40 ou mais.** Saem os de QR,
   `loja_nova`, `sku_acima_limite`, `contingencia`, `reenvio` e as trilhas (não existe `trilha`).
2. **Página obrigatória (§4, S3; §4.4):** risco alto, 40 pontos ou mais, ou amostra fixa de 5% sorteada no envio;
   colunas descritas como `pagina_obrigatoria` e `pagina_motivos` (`risco_alto`, `pontos_altos`, `amostra`), nome final
   pela B. `diverge` sempre impede aprovar (S-06). Sai a amostragem que sobe com os pontos.
3. **Reenvio (§4, S5; §4.4):** pelo protocolo, só foto nova; chave, itens e **pontos copiados do primeiro envio** (não
   relidos dos `products`); conta nos 5 por dia; recusado com a mesma foto. A chave própria reprovada no `checar-chave`
   continua `chave_ja_usada`; o reenvio começa pelo histórico (H3). Saem a regra por SKU, `reenvio_aumento` e a recusa
   de QR ilegível em conta nova.
4. **Conta sinalizada (§4.4):** o envio é aceito e ganha o sinal interno `conta_sinalizada`, com peso igual ao corte de
   risco alto (sempre risco alto). O participante nunca vê score, sinais nem sinalização, e nunca recebe
   `conta_sinalizada` (§4.5: usa `conta_restrita`).
5. **Turnstile:** só em `cupom url` (S-03); o `enviar` e o `reenviar` não pedem.
6. **"Itens não conferem":** `permite_reenvio = false` na migração 3 (S-06).

**Perguntas abertas:** nenhuma.
