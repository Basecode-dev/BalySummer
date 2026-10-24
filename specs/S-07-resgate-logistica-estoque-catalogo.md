# S-07 · Resgate, logística, estoque, catálogo e prêmios | Frente A (serviços e CLI) + B (migração 4 `resgate_v2`) | Status: rascunho

> **Fontes:** plano v3 §3.1 (resgate), §3.3 (logística, estoque, catálogo e prêmios; decisões 7 e 11 do §13), §4, §5
> (migração 4), §6 (itens 3, 11 e 12) e §14; v2 AC-4, AC-12, AC-26, AC-31, BD-04 a BD-06, A.5; `CONTRATO-TELAS.md`
> P1–P6, L1–L5, T1–T2, G1–G8, U4, lacunas L21–L27 e L30. **Decisões:** `DECISOES-DIA-0.md` vale sobre esta spec, e o
> **§4 dele (versão simplificada: S8)** vale sobre o resto (ordem: §4.5 > §4.4 > §4.1–4.3). Senha pedida de novo;
> endereço cifrado pelo servidor; **a conferência é a passagem `solicitado` → `aprovado`, feita pela logística**; todo
> auditor edita prêmios e pontos dos produtos, com histórico e auditoria, e as ações da lista do §4.5 geram alerta à
> gestão (R2); um só nível de auditor (R1: papéis auditor,
> logística, gestão e leitura). **Depende de:** S-01 (contador e `authSessao` do `conta entrar`), S-02 (papéis), S-05
> (`endereco cep`, `historico resgates`, `premios listar`), S-08 (`private.alertar_gestao`, `log_access_srv` nas ações
> da equipe, limite de estoque baixo).

## Telas que servem (protótipo: função e linhas)
- `viewPremios` (L1302–1309) e `resgate()` (L1310–1352): saldo atual / este prêmio / saldo após (L1318); "Como quer
  receber?" com CEP, Número e Endereço (L1320–1327); "Informe CEP e número." (L1342); "Ops, este prêmio acabou de
  esgotar." (L1343); "Resgate confirmado!" + protocolo + linha do tempo (L1330–1331). **Ajustes (contrato §5):** só
  "Receber em casa"; senha pedida de novo; endereço nunca pré-preenchido; `solicitado` aparece ao participante como
  "Solicitado ✓ · Aprovado em andamento" (L22; `STATUS_R`, L772).
- `viewRes` (L1504–1517): tabela (L1507–1508), avançar (L1511–1516), rastreio (L1513). `viewEst` (L1518–1527):
  estoque, nível, "No site" (`stockState`, L856), "+ Repor" (L1524–1527). Prêmios e produtos: campos de `TIERS`
  (L753–762) e `SKUS` (L739–749). Catálogo e prêmios da equipe: telas novas (G1–G8).

## Comandos (CLI) e serviços (`packages/core/src/resgate`, `…/logistica`, `…/catalogo`)
`serviço()` = Zod → Turnstile (só no resgate) → `SessaoVerificada` → papel + MFA (equipe) → limite → `log_access_srv`
→ função SQL (`service_role`) → erro mapeado → Zod da saída. Listas: cursor opaco, `limite` de 1 a 200 (contrato §1.2).

| Comando · papel | Entrada (Zod) | Saída (contrato) |
|---|---|---|
| `resgate pedir --premio 3 --cep … --numero … --logradouro … --bairro … --cidade … --uf SP [--complemento …]` · participante | `premio_id: int`; `senha` (lida do terminal sem eco; 1–72; nunca em log nem erro); `turnstile`; `endereco{cep: /^\d{8}$/ (aceita hífen), logradouro 3–120, numero /^([0-9A-Za-z\/ -]{1,10}\|S\/N)$/, complemento? ≤ 60, bairro 2–80, cidade 2–80, uf: enum(27)}`; `idem: uuid` (a CLI gera; a tela gera ao abrir a folha) | P4 `{id, protocolo, status, eventos[{status, em}], saldo_apos, email M}`; mesmo `idem` devolve o mesmo resgate |
| `logistica listar [--status …] [--protocolo …] [--cursor …] [--limite 20]` · logística, gestão | `status?: enum`; `protocolo?: /^BALY-2026-\d{6}$/` | L1 `itens[{id, protocolo, participante M ("Juliana P."), premio{modelo}, em, status, rastreio?}]`; abertos: mais antigo primeiro |
| `logistica ver --id …` · **só logística** | `id: int` | L2 + **endereço decifrado** e `destinatario` (nome completo) **L**, `eventos[{status, em, por}]`, cupons aprovados do participante `[{protocolo, loja (CNPJ, UF), emissao, pontos}]` por cursor, "endereço usado em N outras contas" |
| `logistica conferir --id …` · logística (a conferência, depois de ver os cupons aprovados) | `id` | L3 `{id, status: 'aprovado'}`; dono com conta sinalizada → `conta_sinalizada` (código só da equipe), e só resta cancelar (§4.4) |
| `logistica avancar --id … [--rastreio …]` · logística | `rastreio?: 3–60` (obrigatório em "Enviado") | L4 `{id, status, rastreio?}` → `ok_resgate_avancou` (L1516) |
| `logistica cancelar --id … --motivo "…"` · logística (inclusive por problema na conferência) | `motivo: 10–200` | L5 `{id, status: 'cancelado', pontos_devolvidos}`; alerta à gestão |
| `participante sinalizar --protocolo <cupom ou resgate> --motivo "…"` · gestão (U4) | `protocolo`: `/^C-\d{1,12}$/` (cupom) ou `/^BALY-2026-\d{6}$/` (resgate); `motivo: string.trim()` de 10 a 200 caracteres (conferido também no banco), com o aviso "Não escreva dados pessoais no motivo." (§4.4, §4.5) | U4 `{situacao: 'sinalizado'}` → `ok_sinalizada`; idempotente; nenhum aviso ao participante |
| `estoque listar` · logística, auditor, gestão | — | T1 `[{premio_id, nome, modelo, faixa_pontos, imagem_url?, estoque_total, reservado, entregue, disponivel, pct_restante, estado, ativo, valor_mercado, teve_resgate}]` |
| `estoque repor --id … --quantidade N` · logística, gestão | `quantidade: 1` até o teto de reposição (10.000) | T2 `{estoque_total, disponivel, estado}` → `ok_reposto` (L1526) |
| `estoque ajustar --id … --total N [--motivo avaria\|contagem\|devolucao_fornecedor\|correcao]` · auditor, gestão | `estoque_total: 0–1.000.000`; `motivo?` em lista fechada (acréscimo ao G8: nada de texto livre na auditoria) | G8 `{estoque_total, disponivel, estado}` |
| `produtos listar` (equipe) · auditor, gestão | — | G1 `[{sku, nome, embalagem, pontos, acelerador, ativo, qtd_alerta, ordem, imagem_url?, pontos_alterados{em, por}?}]` |
| `produtos pontos --sku trad --pontos 2` · auditor, gestão | `sku: /^[a-z][a-z0-9_]{1,30}$/`; `pontos: 1–1000` | G2 `{sku, pontos_antes, pontos_depois, vale_desde}` + "Vale só para cupons enviados a partir de agora." |
| `produtos historico --sku …` · auditor, gestão | `sku` | G2 `[{pontos_antes, pontos_depois, por, em}]` (L24, pode cair) |
| `produtos ativar\|desativar --sku …` · auditor, gestão | `sku` | G3 `{sku, ativo}` |
| `premios criar --nome … --faixa 30 --modelo … --valor 19.90 --estoque 500 [--ordem N]` · auditor, gestão | `nome 2–80`; `faixa_pontos: 1–100.000`; `modelo 2–80`; `valor_mercado: 0–99.999,99`; `estoque_inicial: 0–1.000.000` (imagem: L25, depois) | G5 `{id}`; **nasce inativo** (ativar é outro passo; cada um com alerta) |
| `premios editar --id … [--nome] [--faixa] [--modelo] [--valor] [--ordem]` · auditor, gestão | os do G5, opcionais (pelo menos um), sem estoque | G6 `{id}`; `faixa_pontos` só muda se o prêmio nunca teve resgate |
| `premios ativar\|desativar --id …` · auditor, gestão | `id` | G7 `{id, ativo}` |
| `premios apagar --id …` · auditor, gestão (acréscimo ao contrato, G9) | `id` | `{id, apagado: true}` ou `premio_com_resgate` |

**Resgate no serviço, antes do banco:** (1) Turnstile validado no serviço (o teste do Dia 0 mostrou que o Auth pula o
CAPTCHA com a chave secreta); (2) **reautenticação** pelo `authSessao` (`signInWithPassword` com o e-mail da sessão
verificada, como o `conta entrar` da S-01, inclusive o contador de 5 erros em 15 min); a sessão nova é encerrada na
hora e nunca guardada; (3) endereço normalizado, cifrado com AES-256-GCM (chave da classe "endereço", versão `v1:`,
**AAD `endereco:<user_id>`**) e HMAC (`SIGNALS_HMAC_KEY`, prefixo `end:v1:`) de CEP + número + complemento; (4) `redeem`.

## Funções SQL (migração 4; `security definer`, `search_path = ''`, **EXECUTE só para `service_role`**, `p_user_id` + `p_session_id`, `private.sessao_valida`, `private.papel` na equipe; assinaturas antigas com `DROP`)

| Função | Situação | O que o banco confere |
|---|---|---|
| `redeem(uid, sid, p_reward_id, p_idem, p_endereco_enc, p_endereco_hash)` | alterada (sai `p_entrega`) | Regras abaixo |
| `release_redemption(uid, sid, p_id)` | nova (L3) | Logística; perfil do dono (`for share`) → resgate (`for update`); só de `solicitado` (`not_in_review`) → `aprovado`; dono `sinalizado` → `account_flagged` (o serviço devolve `conta_sinalizada` à logística; só resta cancelar, §4.4); evento (por = logística); aviso "Seu resgate foi aprovado" |
| `advance_redemption(uid, sid, p_id, p_rastreio)` | alterada | Logística; perfil do dono (`for share`) → resgate (`for update`); dono `sinalizado` → `account_flagged` (§4.5: só resta cancelar); de `solicitado` → `not_released` (passa pelo `conferir`); o resto como hoje (rastreio em "Enviado"; `entregue + 1`) |
| `cancel_redemption(uid, sid, p_id, p_motivo)` | alterada | Logística; `solicitado`, `aprovado` ou `separado`; travas resgate → prêmio → saldo; devolve pontos e estoque (como hoje); `alertar_gestao('resgate_cancelado', …)` com `{protocolo, de}` (o motivo fica no resgate) |
| sinalizar participante (nome: B) | nova | Gestão; dono do cupom ou do resgate do protocolo (`receipt_not_found`, `redemption_not_found`); motivo de 10 a 200 caracteres (`reason_required`), guardado fora do `audit_log`; na mesma transação, acrescenta o sinal `conta_sinalizada` aos cupons do dono que estão na fila (sobem por risco, §4.5), como os outros textos livres (local: B); trava o perfil (`for update`); `ativo` → `sinalizado` (já sinalizado: idempotente); auditoria; nenhum aviso ao participante. Tirar a sinalização fica para depois |
| `redemptions_for_logistics(uid, sid, p_status, p_protocolo, p_cursor, p_limite)` | nova (L21) | Logística ou gestão; *keyset*; ≤ 200; sem endereço; nome abreviado no serviço |
| `redemption_detail_logistics(uid, sid, p_id)` | nova (L21) | **Só logística**; devolve `endereco_enc` ao serviço (que decifra), o nome e os cupons `aprovado` do dono (*keyset*); teto de 120 endereços por hora (parâmetro) → devolvida `address_cap`; cada leitura vai para a auditoria (`endereco_visto`) |
| `stock_list(uid, sid)` | nova (L23) | Logística, auditor ou gestão |
| `restock(uid, sid, p_reward_id, p_quantidade)` | alterada | Logística ou gestão; 1 até o teto de reposição; trava prêmio; auditoria; alerta à gestão quando a quantidade passa do parâmetro de reposição grande (lista mínima do §4.5) |
| `adjust_stock(uid, sid, p_reward_id, p_total, p_motivo)` | nova | Auditor ou gestão; trava prêmio; `p_total ≥ reservado` (`stock_below_reserved`; o CHECK `reward_products_estoque_nao_negativo` é a última linha); alerta `{antes, depois, motivo}`; se o disponível cruzar o limite de estoque baixo, também `alertar_gestao('estoque_baixo', …)` (§4.4) |
| `set_product_points(uid, sid, p_sku, p_pontos)` | alterada | Auditor ou gestão (antes: só gestão); trava a linha de `products`; `product_points_history.alterado_por = uid`; alerta. Cupons já enviados não mudam: `pontos_unit` congelado no envio, lido uma vez (S-04) |
| `set_product_active(uid, sid, p_sku, p_ativo)` · `catalog_staff_list(uid, sid)` · `product_points_history_list(uid, sid, p_sku)` | novas | Auditor ou gestão; alerta na escrita |
| `create_reward(…)` · `update_reward(uid, sid, p_id, …; nulo = não muda)` · `set_reward_active(uid, sid, p_id, p_ativo)` | novas | Auditor ou gestão; faixas acima; `create` com `ativo = false`; trava prêmio; `faixa_pontos` com resgate → `reward_in_use`; criar, ativar e desativar geram alerta com antes/depois (sem dado pessoal); editar vai só para a auditoria (§4.5) |
| `delete_reward(uid, sid, p_id)` | nova | Auditor ou gestão; trava prêmio; **nunca usado**: nenhuma linha em `redemptions` (nem cancelada), `reservado = 0`, `entregue = 0` → senão `reward_in_use`; a FK `redemptions.reward_product_id` é a última linha; auditoria |

**Regras de `redeem`, na ordem:** (1) sessão viva; perfil existe e não anonimizado; bloqueado → `account_blocked`;
**sinalizado → `account_flagged`** (conta sinalizada não resgata; o serviço devolve ao participante o código neutro
`conta_restrita`, o mesmo do bloqueio, e **nunca** `conta_sinalizada`, §4.5); `modo_instabilidade` →
`service_paused`. (2) Mesma `p_idem` do mesmo usuário devolve o resgate (`repetido`); de outro →
`idempotency_conflict`. (3) `rate_hit_srv('resgate:'…, 10/h)` → devolvida `rate_limited`. (4) **Pré-checagem sem trava** (AC-12): prêmio ativo com `disponivel ≥ 1`
(`out_of_stock`) e `saldo ≥ faixa_pontos` (`insufficient_points`). (5) `lock_timeout` de 2 s (`55P03` →
`tente_novamente`); **travas perfil (`for share`) → prêmio (`for update`) → saldo (`for update`)**; reconfere tudo. (6)
Grava `entrega = 'casa'`, `status = 'solicitado'`, cifra e hash do servidor (regex já existentes); débito no
livro-razão; `reservado + 1`; evento; auditoria; aviso "Resgate confirmado" (texto atual); se o disponível cruzar o
limite de estoque baixo (parâmetro, com o valor do protótipo: alerta à gestão abaixo de 5% do total, L837; o rótulo "Últimas unidades" do participante é abaixo de 8%, L856; S-08),
`alertar_gestao('estoque_baixo', …)`. Saldo = soma do livro-razão: pontos em análise não contam e saldo negativo
bloqueia.

**Ordem de travas (comentada em cada função):** perfil → cupom ou resgate → produto de resgate → saldo → estatísticas.
`redeem`: perfil → prêmio → saldo. `release`: perfil → resgate. `cancel`: resgate → prêmio → saldo. `advance`: resgate → prêmio.
Sinalizar: perfil. Estoque e prêmios: só o prêmio. `set_product_points`: só a linha de `products`.

**Esquema (migração 4):** estados do resgate como hoje (`solicitado` → `aprovado` → `separado` → `enviado` →
`entregue`, ou `cancelado` com motivo); `retirada` recusada pela função (o CHECK fica); índice `redemptions (status,
id)`; parâmetros (nomes: B) com `so_migracao = true`: teto de reposição (10.000) e endereços por hora na logística
(120). O limite de estoque baixo é parâmetro da S-08.

## Do cliente vem só / Nunca vem do cliente
- **Vem só:** id do prêmio, endereço em claro (o servidor cifra), senha, token do Turnstile, `idem`; na equipe: ids,
  protocolo, quantidade, total, motivo da lista, rastreio, motivo do cancelamento, campos do prêmio, SKU e pontos.
- **Nunca:** `user_id`, custo em pontos, saldo, status, estoque, reservado, cifra ou hash do endereço, forma de
  entrega, horários.

## Erros (código do contrato ← código SQL → mensagem; "novo" = acréscimo ao contrato §1.3/§1.4 no mesmo PR)
| Contrato ← SQL | Mensagem |
|---|---|
| `esgotado` ← `out_of_stock` · `saldo_insuficiente` ← `insufficient_points` | "Ops, este prêmio acabou de esgotar." (L1343) · "Faltam {n} pontos" (L1307) |
| `endereco_incompleto` (Zod) · `premio_indisponivel` ← `reward_not_found` | "Informe CEP e número." (L1342) · texto do contrato |
| `senha_incorreta` · `acesso_bloqueado` (+`aguarde_s`) | "Senha incorreta." · texto do contrato (L1116) |
| `captcha_invalido` (Turnstile, só no resgate) · `sessao_encerrada` · `sem_permissao` · `mfa_obrigatorio` · `sessao_equipe_expirada` | Textos do contrato §1.3 |
| `conta_restrita` ← `account_blocked`, `account_flagged` (no `resgate pedir`) · `servico_pausado` ← `service_paused` · `limite_excedido` ← `rate_limited`, `address_cap` | Textos do contrato (não revelam bloqueio nem sinalização) |
| `conta_sinalizada` ← `account_flagged` (só no `logistica conferir` e no `logistica avancar`; código interno da equipe, fora do contrato, §4.5; nome SQL proposto) | "Conta sinalizada: este resgate só pode ser cancelado." (**novo**) |
| `cupom_nao_encontrado` ← `receipt_not_found` · `motivo_obrigatorio` ← `reason_required` (`participante sinalizar`) | Textos do contrato |
| `erro_interno` ← `idempotency_conflict` · `tente_novamente` ← `55P03` (comum) | Textos do contrato · "Tente novamente em instantes." |
| `resgate_nao_encontrado` · `resgate_fora_de_conferencia` ← `not_in_review` · `resgate_em_conferencia` ← `not_released` | Textos do contrato |
| `rastreio_obrigatorio` · `resgate_final` · `nao_cancelavel` | Textos do contrato (← `tracking_required`, `redemption_final`, `redemption_not_cancellable`) |
| `quantidade_invalida` · `estoque_abaixo_reservado` ← `stock_below_reserved` | Textos do contrato |
| `sku_inexistente` ← `product_not_found` · `pontos_invalidos` ← `invalid_points` · `premio_com_resgate` ← `reward_in_use` | Textos do contrato |

## Aceite (testes escritos antes do código; cada um falha sem a regra)
**Roteiro/CLI:** S07-01 Roteiro 3 (v3 §8): saldo suficiente → `resgate pedir` (senha de novo) → `logistica ver` (cupons
aprovados) → `logistica conferir` → `avancar` com rastreio → `historico resgates` · S07-02 catálogo: auditor muda
pontos → cupom enviado antes credita o valor antigo e o novo, o novo; a gestão vê o alerta · S07-03 prêmio: criar
(inativo) → ativar → resgatar → apagar recusado → desativar · S07-04 `ataque resgate`: tudo "bloqueado" · S07-05
problema na conferência: `logistica cancelar` → pontos de volta → a gestão vê o alerta → `participante sinalizar
--protocolo <resgate> --motivo "<texto>"` → novo `resgate pedir` → `conta_restrita` (nunca `conta_sinalizada`) ·
S07-06 resgate aberto antes da sinalização (pelo protocolo de um cupom): `logistica conferir` → `conta_sinalizada`; resgate já `aprovado`: `logistica avancar` → `conta_sinalizada`; `logistica cancelar` funciona; cupom do dono que estava na fila ganha o sinal `conta_sinalizada`;
`logistica cancelar` → aceito.
**API direta:** S07-A1 JWT de participante → `redeem` e as demais funções → recusadas (42501/403) · S07-A2 JWT de
auditor e de logística `aal2` → todas as funções desta spec → recusadas · S07-A3 `endereco_enc`, `endereco_hash`,
`valor_mercado`, `estoque_total`, `reservado` pela API → recusados · S07-A4 **sessão roubada:** access token de P no
serviço sem a senha → `senha_incorreta`; depois de `conta sair`, o mesmo token → `sessao_encerrada`.
**pgTAP (`0NN_resgate_v2.test.sql`, só com dados criados no teste):**
- S07-P1 matriz: funções só `service_role`, sem `auth.uid()`; `redeem(bigint, uuid, text, text, text)` não existe mais.
- S07-P2 `p_user_id` de A com a sessão de B → recusado · S07-P3 conta bloqueada → `account_blocked`; sinalizada → `account_flagged` no `redeem`, no `release_redemption` e no `advance_redemption`; sinalizar: só a gestão, pelo protocolo de cupom ou de resgate, motivo de 9 ou 201 caracteres → `reason_required`, de `ativo` para `sinalizado`, auditado, sem aviso ao participante.
- S07-P4 pontos em análise não contam; saldo negativo bloqueia · S07-P5 idempotência: mesma chave → `repetido`; chave de outro → `idempotency_conflict`.
- S07-P6 novo resgate nasce `solicitado`; `avancar` → `not_released`; `conferir` → `aprovado`; `conferir` fora de `solicitado` → `not_in_review`.
- S07-P7 `logistica ver` traz só os cupons `aprovado` do dono (nenhum de outro participante, em análise ou reprovado).
- S07-P8 cancelar devolve pontos e estoque e grava **um** alerta; em `enviado` → `redemption_not_cancellable`.
- S07-P9 resgate ou ajuste de estoque que faz o disponível cruzar o limite de estoque baixo → um alerta `estoque_baixo`; o seguinte, abaixo do limite, não repete.
- S07-P10 **auditor apagando prêmio com resgate** (mesmo cancelado) → `reward_in_use`; nunca usado → apagado; criar nasce inativo; desativado não é resgatado; faixa de prêmio com resgate não muda.
- S07-P11 **estoque abaixo do reservado** → `stock_below_reserved`; repor 0 ou acima do máximo → `invalid_quantity`; repor acima do parâmetro de reposição grande gera alerta; abaixo dele, só auditoria.
- S07-P12 **mudança de pontos só em cupons novos:** cupom enviado antes de `set_product_points` credita o valor antigo; histórico, auditoria e alerta gravados.
- S07-P13 papéis: participante e leitura sem escrita; auditor, gestão e leitura não veem endereço; logística não edita prêmios nem ajusta estoque; auditor não repõe nem cancela; só a gestão sinaliza; 121º endereço na hora → `address_cap`.
**Vitest:** S07-V1 Zod do endereço e do prêmio · S07-V2 cifra: AAD de outro usuário falha; a cifra não contém CEP nem
número · S07-V3 hash igual para "Rua X, 10" e "rua x 10" · S07-V4 reautenticação encerra a sessão nova; senha nunca
em log nem em erro · S07-V5 **200 resgates simultâneos para 10 unidades → exatamente 10** (Supabase local) · S07-V6
**500 pedidos sem saldo + 10 legítimos:** p95 dos legítimos < 300 ms, nenhum `55P03` neles · S07-V7 trava segurada por
outra conexão → `tente_novamente` em < 3,5 s · S07-V8 todo código SQL desta spec tem código do contrato e mensagem;
`account_flagged` vira `conta_restrita` no `resgate pedir` e `conta_sinalizada` só no `logistica conferir` e no `logistica avancar`.

## Pode cair se atrasar · Fora do escopo · Decidido · Perguntas abertas
- **Pode cair:** `produtos historico`; "endereço usado em N contas"; `premios editar --faixa`. **Nunca cai:** `redeem`
  na D34, reautenticação, conferência pela logística, conta sinalizada sem resgate, travas, apagar só se nunca usado,
  estoque ≥ reservado, alertas.
- **Fora:** retirada em loja; maturação dos pontos e retenção extra (decisões da Baly); exportação de logística;
  Serpro; imagem de prêmio (L25); criar e editar produto (L26); dupla autorização de pontos (AC-33: o alerta fica, e um
  pedido pendente pode entrar depois sem mudar as funções); e-mail "resgate solicitado"; estorno do cupom; tirar a
  sinalização.
- **Decidido (`DECISOES-DIA-0.md`, §4; o §4.5 prevalece sobre o §4.4, e este sobre o resto):**
  - a conferência é `solicitado` → `aprovado` pela logística, que vê os cupons aprovados; problema → a logística
    cancela com motivo (devolve os pontos), a gestão recebe alerta e pode sinalizar a conta; conta sinalizada não
    resgata (S8). Papéis: repor = logística e gestão; ajustar = auditor e gestão; cancelar = logística. Prêmio novo
    nasce **inativo**;
  - `participante sinalizar --protocolo <cupom ou resgate> --motivo <10 a 200>`, só a gestão (§4.4, §4.5);
  - resgate já aberto quando a conta é sinalizada: `logistica conferir` e `logistica avancar` recusam com `conta_sinalizada`, e só resta
    cancelar (§4.4);
  - o participante com conta sinalizada recebe `conta_restrita`, nunca `conta_sinalizada` (§4.5);
  - `estoque_baixo` nasce no `redeem` e no ajuste de estoque; limite em parâmetro, com o valor do protótipo (§4.4);
  - alertas pela lista mínima do §4.5 (criar, ativar e desativar prêmio e produto, mudar pontos, ajustar estoque,
    cancelar resgate, estoque baixo); editar ou apagar prêmio também alertam (R2), e repor estoque alerta acima do parâmetro (lista mínima do §4.5).
  - Saíram (§4.2 S8): o estado próprio de conferência, a conferência das notas pelo auditor (D43), as 3 notas e o
    resgate retido.
- **Perguntas abertas:** nenhuma.
