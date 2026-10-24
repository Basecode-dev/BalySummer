# S-06 · Moderação (auditoria humana) | Frente M (serviços e CLI) + B (migração 3 `moderacao_v2`) | Status: rascunho

> **Fontes:** plano v3 §3.3, §4, §5.1, §6 (itens 3, 9 e 12) e §14; v2 AC-5, AC-10, AC-13, AC-19, AC-26, AC-31, BD-04,
> BD-05, BD-10, §8.3 a §8.5; `CONTRATO-TELAS.md` M1–M13 e M16, lacunas L11 e L12. **Decisões:** `DECISOES-DIA-0.md`
> vale sobre esta spec, e o **§4 dele (versão simplificada: S2, S3, S4 e S7)** vale sobre o resto (ordem: §4.5 > §4.4 >
> §4.1–4.3). Um só nível de auditor
> (R1: papéis auditor, logística, gestão e leitura); a gestão não audita; controles no banco. **Depende de:** migração
> 1 (`private.sessao_valida`, `private.papel` **sem herança**, `private.audit(p_actor…)`, `log_access_srv` da S-01,
> que grava o aparelho da equipe em `private.staff_devices`, `admin_roles.nome/cpf_hash`, `private.staff_impedidos`),
> migração 2 / S-04 (score, sinais, página obrigatória, `settings.so_migracao`) e `consulta_uf` (S-03).

## Telas que servem (protótipo: função e linhas)
- `viewMod` (L1460–1503): fila (L1468, vira contagem), cabeçalho com nome, CPF mascarado, loja e risco (L1470), foto
  (L1471), itens × cupom (L1473–1474), sinais (L1476), Aprovar / Reprovar (L1477), "Fila zerada!" (L1479), auditoria,
  aviso e toast (L1484–1494), folha "Motivo da reprovação" (L1497–1502). `admShell`: contador da fila (L1406–1407).
- **Ajustes (v2 A.2 e §4):** "Consultar SEFAZ" vira "Abrir página oficial" + "Copiar chave" + resultado; sai o texto
  "risco baixo aprovado sozinho" (L1466); **fila cega**: contagem + "Próximo cupom" (com filtro por sinal) + "Abrir
  por protocolo" com motivo, sem lista de nomes; botão "Ficha do participante" (novo); o navegador do auditor pode ler
  o QR da foto (`barcode-detector`) e mostrar "confere / não confere" só como ajuda, sem gravar (S2).

## Comandos (CLI) e serviços (`packages/core/src/moderacao`)
`serviço()` = Zod → `SessaoVerificada` → papel `auditor` + MFA → limite → `log_access_srv` → função SQL (`service_role`)
→ erro mapeado → Zod da saída. Contexto (`IpConfiavel`, UA, aparelho) vem só do adaptador.

| Comando | Entrada (Zod) | Saída (contrato) |
|---|---|---|
| `moderacao fila` | — | M1 `{total, por_sinal[{sinal, quantidade}], mais_antigo_em}`. Sem dado pessoal nem ids alheios |
| `moderacao proximo [--sinal <código>]` | `sinal?: enum` (os sinais da S-04: os 7 do S7 e o interno `conta_sinalizada`, §4.4) | M2 `{id, protocolo, reservado_ate, pagina_obrigatoria}` |
| `moderacao abrir --protocolo C-123 --motivo "…"` | `protocolo: /^C-\d{1,12}$/`; `motivo: string.trim()` de 10 a 200 caracteres (conferido também no banco). A CLI e a tela avisam: "Não escreva dados pessoais no motivo." (texto do contrato) | M3 = M2 |
| `moderacao ver --id 123 [--copiar-chave]` | `id: int > 0` | M4, M6, M7, M8: cupom mascarado (abaixo), `fotos[{foto_id, ordem}]`, `pagina{obrigatoria, url?, situacao?}`, `reservado_ate` |
| `moderacao foto --id 123 --foto <foto_id> [--abrir]` | `id`; `foto_id` (formato da S-03) | M5 `{url (60 s), expira_em}`, pedida de novo a cada exibição |
| `moderacao ficha --protocolo C-123 [--cursor …] [--limite 20]` (novo, S7; só com o cupom reservado pelo auditor) | `protocolo`; `cursor?`, `limite` (dos cupons) | M16: ficha mascarada (abaixo) |
| `moderacao motivos` | — | M11 `[{id, texto, permite_reenvio, sinaliza_conta}]` ativos, na ordem |
| `moderacao decidir --id 123 (--aprovar \| --corrigir --itens trad:2,limao:0 \| --reprovar --motivo 1 \| --liberar) [--pagina confere\|diverge\|nao_consegui]` | união discriminada por `decisao`; `itens: [{sku, qtd_aprovada: 0–99}]`; `motivo_id: int`; `pagina: enum` ligado à decisão: `confere` só com aprovar ou corrigir, `diverge` só com reprovar, `nao_consegui` só com liberar (§4.5) | M9–M12 `{id, status, pontos_creditados?, permite_reenvio?}` → `ok_cupom_aprovado` / `ok_cupom_reprovado` (L1492); propostos: "C-123 corrigido · 8 de 12 pontos creditados", "C-123 devolvido à fila" |

**`ver` mascarado:** nome abreviado ("Carlos M.", como `meName`, L858); CPF `***.312.448-**` (o banco devolve `cpf_enc`
**só ao serviço**, que decifra, mascara e descarta); UF (pelo DDD, só quando há celular: R5); `conta_dias`;
`email_confirmado_dias`; `cupons_aprovados`; loja (CNPJ, nome e cidade quando houver, UF); chave (a CLI mostra os 6
últimos); emissão (mês); itens (nome, qtd, pontos congelados, `acima_limite`); total e teto; risco; sinais (código +
params, texto em `mensagens`). **Nunca:** `*_enc`, caminho da foto, `qr_url`, e-mail, celular, endereço, aparelho, IP.
**URL da foto:** fica só no objeto do serviço; a CLI **nunca a imprime** (`--abrir` entrega ao navegador do sistema;
`--json` traz `expira_em`).

**Ficha do participante (S7; M16):** abre **só com o cupom do protocolo reservado pelo auditor**; cada abertura vai
para a auditoria; a gestão não abre a ficha (§4.4 e §4.5). Traz: participante (nome e CPF mascarados como no `ver`,
situação `ativo`/`bloqueado`/`sinalizado`, `conta_dias`, `cupons_aprovados`); cupons `[{protocolo, enviado_em, status,
pontos, risco, sinais}]` por cursor (contrato §1.2); contas ligadas a ele, um salto, `[{nome M, ligacao:
aparelho/endereco, situacao, cupons_aprovados}]` (mesmo aparelho em `private.devices`; mesmo endereço de entrega em
`redemptions.endereco_hash`). Mesmo **Nunca** do `ver`.

**Risco (calculado no envio pela S-04; §4.4):** score = min(100, Σ pesos dos sinais), com pesos em parâmetros e sem
pesos negativos: `muitos_itens` 20, `pontos_altos` 20, `foto_repetida` 40, `chave_ja_tentada` 30, `conta_nova` 10,
`mesma_loja_repetida` 15, `aparelho_compartilhado` 20. **Risco alto: score de 40 ou mais.** Conta sinalizada entra
como o sinal interno `conta_sinalizada`, com peso igual ao limiar (sempre risco alto). O participante nunca vê score,
sinais nem sinalização.

**Página oficial (S3):** obrigatória quando o score é de risco alto, o cupom tem 40 pontos ou mais ou caiu na amostra
fixa de 5% sorteada no envio (S-04; controle de qualidade, não muda prêmio). O `ver` devolve o endereço da página
pública de consulta da UF da chave, lido de `consulta_uf` (só por migração, com fonte citada); sem linha, `url` nulo e
o auditor usa o endereço impresso no cupom. "Copiar chave" sempre (a CLI copia com `--copiar-chave`, sem imprimir). A
URL do QR enviada pelo participante nunca é guardada nem aberta. O auditor registra `confere`, `diverge` ou
`nao_consegui`. NFC-e emitida em contingência que ainda não aparece na página: `nao_consegui`, e o cupom é adiado (§4.4).

## Funções SQL (migração 3; `security definer`, `search_path = ''`, **EXECUTE só para `service_role`**, `p_user_id` + `p_session_id`, `private.papel(uid, sid, 'auditor')`; assinaturas antigas com `DROP`)

| Função | Situação | O que o banco confere |
|---|---|---|
| `moderation_queue_stats(uid, sid)` | nova | Papel; só agregados |
| `claim_next_receipt(uid, sid, p_sinal)` | alterada | **Uma fila só:** ordena os elegíveis por risco (maior primeiro) e depois pelo mais antigo, lê os **10 primeiros** sem trava, embaralha por `gen_random_uuid()` (como a S-04) e reserva o 1º que travar (`for update skip locked`). Elegível: `em_analise`; sem reserva vigente; `disponivel_em <= now()`; com o sinal pedido, se houver (o sorteio continua dentro do filtro); **não é próprio nem de conta ligada** (pulados em silêncio). Ator com reserva vigente → `claim_active`. Grava `claimed_by/until/at` (reserva de 5 min). O sorteio decide só a ordem do trabalho, nunca prêmio |
| `claim_receipt(uid, sid, p_id, p_motivo)` | alterada | Motivo de 10 a 200 caracteres (`reason_required`); próprio ou ligado → **devolvida** `conflict_of_interest`, registrada na auditoria (não é alerta: fora da lista do §4.5); o motivo vai para `private.receipt_opens` (fora do `audit_log`); mesmas regras de estado e reserva |
| `receipt_for_review(uid, sid, p_id)` | alterada (era `private`, sem sessão) | Só com a reserva vigente do ator (`receipt_not_claimed`); página da UF por `consulta_uf`; sem `path`, `qr_url`, `ip_hash`, `device_hash` |
| `receipt_photo_view(uid, sid, p_id, p_foto_id)` | nova (L11) | Reserva vigente; foto do cupom; INSERT em `private.photo_views`; devolve o caminho **só ao serviço**, que assina por 60 s |
| leitura da ficha (nome: B) | nova (S7) | Papel `auditor` (a gestão não abre); só com a reserva vigente do ator no cupom do protocolo (`receipt_not_claimed`), como o `receipt_for_review`, o que já barra conta própria ou ligada; cada abertura grava `private.audit` (ator e protocolo, sem dado pessoal); devolve `cpf_enc` só ao serviço |
| `rejection_reasons_staff(uid, sid)` | nova | Papel (`sinaliza_conta` está fora do GRANT do participante) |
| `review_receipt(uid, sid, p_id, p_decisao, p_reason_id, p_itens, p_pagina)` | alterada | Regras abaixo |
| `release_receipt(uid, sid, p_id, p_pagina)` | alterada | Reserva vigente do ator; com `nao_consegui`, grava o resultado e `disponivel_em = now()` + 60 min; sem ele, volta à fila na hora; auditoria |
| `private.conta_ligada(p_staff, p_user)` · `private.conta_impedida(p_user)` | novas | Ligada: `mesmo_cpf`, `aparelho`, `endereco` ou nulo (abaixo). Impedida: `cpf_hash` em `private.staff_impedidos` (R3: CPFs dos funcionários, lista da Baly) |
| `private.aprovar_cupom(…)` | nova | **Único ponto de crédito** (livro-razão + aviso + auditoria). A dupla aprovação entra depois (antes da mídia) como um estado antes dele (`second_reviewed_by` já existe) |

**Regras de `review_receipt`, na ordem (todas no banco):**
1. Sessão viva + `auditor` com `aal2` e TOTP recente. Gestão, leitura e logística → `forbidden` (**a gestão não audita**).
2. **Travas (ordem da BD-04: perfil → cupom ou resgate → produto de resgate → saldo → estatísticas): perfil do dono
   (`for share`; `for update` quando a decisão sinaliza) → cupom (`for update`) → saldo (gatilho do livro-razão) →
   estatísticas (nenhuma na semana).** `lock_timeout` de 2 s; `55P03` → `tente_novamente`.
3. Cupom `em_analise` (`receipt_not_pending`) e reservado pelo ator dentro do prazo (`receipt_not_claimed`).
4. Próprio CPF ou conta ligada → devolvida `conflict_of_interest` (auditada).
5. **Teto:** decisões do ator na última hora (`reviewed_by`, `reviewed_at`) ≥ 90 (parâmetro) → devolvida
   `decision_cap` (auditada).
6. **Foto vista:** ≥ 1 linha em `photo_views` do ator para o cupom desde `claimed_at` → senão `photo_not_viewed`.
7. **Aprovar e corrigir:** dono `ativo` (bloqueado ou sinalizado → `owner_restricted`: conta sinalizada só tem cupom
   reprovado ou adiado) e não impedido (`owner_impeded`). Página obrigatória sem `confere` → `page_pending`.
   **`diverge` sempre impede aprovar e corrigir, mesmo com página não obrigatória** (`page_pending`; §4.4): `diverge`
   leva a reprovar; `nao_consegui` vai com liberar.
8. **Corrigir (só para menos):** só SKUs do cupom; `0 ≤ qtd_aprovada ≤ qtd`; pelo menos uma menor
   (`correction_invalid`); pontos = Σ `qtd_aprovada × pontos_unit` (congelado), limitado a `pontos_declarados`; zero →
   `correction_zero`. Grava `qtd_aprovada` e `corrigido = true`; o CHECK `receipts_aprovado_ate_o_declarado` é a última linha.
9. **Reprovar:** motivo ativo (`reason_required`); `sinaliza_conta` → perfil `sinalizado`, e os outros cupons do dono na fila ganham o sinal `conta_sinalizada` (§4.5) (o aviso ao participante
   nunca cita a sinalização, §4.4); só "Foto ilegível" libera a chave ("Itens não conferem" passa a
   `permite_reenvio = false` nesta migração; a S-04 remete a ela); reprovar um **reenvio** sempre bloqueia a chave (S-04).
10. Grava `reviewed_by/at` e, quando informado, o resultado da página com quem e quando registrou;
    `private.audit(ator, …)` com `{pontos, risco, pagina, tela_s}` (sem dado pessoal); aviso ao participante
    (aprovado: textos de L1489; corrigido, proposto: "+8 pontos confirmados" / "Cupom C-123 validado com correção: 8 de 12 pontos.").

**Conta ligada** ao auditor E (R4: o endereço da equipe não é coletado; da equipe, valem o mesmo CPF e o mesmo
aparelho): (a) `profiles.cpf_hash` = `admin_roles.cpf_hash` de E; (b) aparelho do participante (`private.devices`)
visto em E (`private.staff_devices`) ou na conta com o CPF de E; (c) endereço de entrega (`redemptions.endereco_hash`)
igual ao de uma conta ligada a E por (a) ou (b): o endereço só liga participantes entre si. Um salto só. **Conta
impedida** (R3: CPF na lista de funcionários da Baly; o cadastro já recusa esse CPF): ninguém aprova; reprovar é
permitido. **Conta sinalizada:** os cupons dela só podem ser reprovados ou adiados (liberar); tirar a sinalização é
ferramenta da gestão (antes do piloto).

**Esquema (migração 3; nomes de colunas e de `settings`: B):** lê do envio (S-04, migração 2) as colunas descritas
como `pagina_obrigatoria` (sim/não) e `pagina_motivos` (`risco_alto`, `pontos_altos`, `amostra`), com nome final da B
(§4.4); `receipts.claimed_at`, `disponivel_em`, resultado da página (CHECK: `confere`, `diverge`, `nao_consegui`) e
quem e quando o registrou; `private.photo_views` e
`private.receipt_opens` (motivo de 10 a 200 caracteres; só inserção, com `forbid_change` e `tgenabled` no
invariante); `private.staff_devices` se a S-02 não criar; índice da fila `(risk_score desc, created_at) where status =
'em_analise'`; parâmetros (10 no sorteio, reserva de 5 min, 90 decisões por hora, adiamento de 60 min) com
`so_migracao = true`; `rejection_reasons`: "Itens não conferem" passa a `permite_reenvio = false`.

## Do cliente vem só / Nunca vem do cliente
- **Vem só:** id ou protocolo do cupom; motivo do "abrir" (texto); sinal do filtro; decisão; id do motivo de
  reprovação; itens corrigidos; resultado da página oficial; `foto_id`. IP confiável, UA e aparelho vêm do adaptador.
- **Nunca:** `user_id`/ator, pontos, status, score, sinais do cupom, página obrigatória, horários (reserva, adiamento),
  caminho ou URL da foto, endereço da página oficial.

## Erros (código do contrato ← código SQL → mensagem; "novo" = acréscimo ao contrato §1.3/§1.4 no mesmo PR)
| Contrato ← SQL | Mensagem |
|---|---|
| `fila_vazia` ← fila sem elegível | "Fila zerada! Todos os cupons foram analisados." (L1479) |
| `sem_permissao` ← `forbidden` · `sessao_encerrada` (sessão alheia ou encerrada) · `mfa_obrigatorio` · `sessao_equipe_expirada` | Textos do contrato §1.3 |
| `cupom_nao_encontrado` · `cupom_ja_decidido` · `reservado_por_outro` · `reserva_expirada` | Textos do contrato (← `receipt_not_found`, `receipt_not_pending`, `receipt_claimed`, `receipt_not_claimed`) |
| `reserva_ativa` ← `claim_active` | "Decida ou libere o cupom C-123 antes de pegar outro." |
| `motivo_obrigatorio` ← `reason_required` | "Informe o motivo." |
| `teto_decisoes` ← `decision_cap` | "Limite por hora atingido. Tente de novo mais tarde." |
| `conflito_interesse` ← `conflict_of_interest`, `self_review` | "Você não pode analisar este cupom." |
| `foto_nao_vista` ← `photo_not_viewed` | "Abra a foto do cupom antes de decidir." |
| `pagina_pendente` ← `page_pending` (nome SQL proposto) | Texto do contrato (página obrigatória sem `confere`, ou `diverge`) |
| `conta_nao_aprovavel` ← `owner_restricted` · `conta_impedida` ← `owner_impeded` | Texto do contrato · "Participante impedido pelo regulamento: reprove o cupom." |
| `correcao_invalida` ← `correction_invalid` · `correcao_zera` ← `correction_zero` | "A correção só pode diminuir quantidades." · "A correção zera os pontos: reprove o cupom." |
| `tente_novamente` ← `55P03` (comum) | "Tente novamente em instantes." (nunca `details`, `hint` nem `Failing row`) |

## Aceite (testes escritos antes do código; cada um falha sem a regra)
**Roteiro/CLI:** S06-01 Roteiro 2 (v3 §8): cupom → `abrir --protocolo --motivo "<texto>"` → `ver` → `foto` → `ficha` →
página (amostra) `confere` → aprovar → cartela · S06-02 Roteiro 4 (parte moderação): reprovar "foto ilegível" →
reenvio → corrigir para menos → cartela · S06-03 saídas (humana e `--json`) sem CPF inteiro, e-mail, URL assinada,
caminho de foto · S06-04 `ataque moderacao`: todos os cenários abaixo saem "bloqueado".
**API direta (JWT de 2 participantes, auditor `aal1`, auditor `aal2`, gestão):** S06-A1 toda função desta spec →
recusada (42501/403) · S06-A2 colunas internas de `receipts` (`risk_score`, `claimed_by`, página obrigatória e seus
motivos, resultado da página) → recusadas · S06-A3 listar o bucket `cupons` → vazio; URL de foto depois de 61 s → recusada.
**pgTAP (`0NN_moderacao_v2.test.sql`, só com dados criados no teste):**
- S06-P1 matriz: funções só `service_role`; nenhuma usa `auth.uid()`/`auth.jwt()`; assinaturas antigas não existem.
- S06-P2 sessão alheia, encerrada ou de equipe com mais de 8 h → recusada · S06-P3 **gestão**, leitura e logística → `forbidden` em todas.
- S06-P4 auditor `aal1` ou sem TOTP recente → recusado.
- S06-P5 **próprio cupom** (mesmo CPF noutra conta): pulado no `proximo`; `abrir` → `conflict_of_interest` gravado na auditoria; `decidir` recusado.
- S06-P6 **conta ligada** por aparelho e por endereço (1 salto) → idem; conta impedida: aprovar recusado, reprovar aceito.
- S06-P7 **abrir por protocolo** com motivo de 9 ou 201 caracteres → `reason_required`; com 10 → linha em `receipt_opens`.
- S06-P8 **fila única:** com 12 elegíveis, os 2 últimos na ordem (risco, idade) não saem; o filtro por sinal só entrega cupons com o sinal; cupom adiado não sai antes de `disponivel_em`.
- S06-P9 **200 decisões por hora:** 90 passam, as outras 110 voltam `decision_cap`.
- S06-P10 aprovar sem foto vista → `photo_not_viewed`.
- S06-P11 **página obrigatória** (risco alto com score 40, 40 pontos, amostra) sem resultado ou com `diverge` → `page_pending`; com `confere` → aprova; **sem página obrigatória**, aprovar com `diverge` → `page_pending`; reprovar com `diverge` grava o resultado; liberar com `nao_consegui` não volta antes de 60 min; liberar simples volta na hora.
- S06-P12 **correção para mais** → recusada; igual → `correction_invalid`; zero → `correction_zero`; válida → crédito = corrigido.
- S06-P13 conta bloqueada ou sinalizada → aprovar e corrigir `owner_restricted`, reprovar e liberar aceitos; reprovar com `sinaliza_conta` sinaliza o perfil, e o outro cupom do dono na fila passa a ter o sinal `conta_sinalizada` e sobe na ordem.
- S06-P14 sorteio: dois auditores recebem cupons diferentes; 30 sorteios não repetem a mesma ordem.
- S06-P15 12 aprovações do mesmo cupom → 1 crédito; reserva vencida → `receipt_not_claimed`; `claim_active` com reserva vigente.
- S06-P16 `receipt_for_review` e ficha sem reserva → recusados; cada abertura da ficha gera uma linha de auditoria; saídas sem caminho, `qr_url`, `*_enc`, aparelho, IP.
- S06-P17 toda URL emitida tem linha em `photo_views`; UPDATE/DELETE em `photo_views`/`receipt_opens` → `append_only`.
- S06-P18 reprovar "Foto ilegível" libera a chave; outro motivo (inclusive "Itens não conferem", agora com `permite_reenvio = false`) ou reenvio reprovado → chave bloqueada.
- S06-P19 **pontos congelados:** aprovar depois de `set_product_points` (S-07) credita o valor do envio.
- S06-P20 ordem de travas: aprovar × reprovar com sinalização × `redeem` do mesmo participante, simultâneos → zero `40P01`.
**Vitest:** S06-V1 Zod de `decidir` (uma decisão só; itens; `confere` só com aprovar ou corrigir, `diverge` só com
reprovar, `nao_consegui` só com liberar) · S06-V2 máscara de CPF e
nome · S06-V3 saída da CLI nunca contém URL assinada, caminho nem CPF inteiro · S06-V4 todo código SQL desta spec tem
código do contrato e mensagem · S06-V5 todo código de sinal da S-04 tem texto em `mensagens.sinais`.

## Pode cair se atrasar · Fora do escopo · Decidido · Perguntas abertas
- **Pode cair:** `--abrir` e `--copiar-chave` da CLI (a tela faz o mesmo). **Nunca cai:** controles no banco,
  conflito de interesse, teto de decisões, `photo_views`, página obrigatória, matriz, travas.
- **Fora (depois da abertura, antes da mídia; §4, S7):** detectores em massa, assistentes guiados, ações em lote,
  filtros salvos, comparação, controle de qualidade da equipe (cupons-isca, métricas por auditor), **dupla aprovação**
  (entra por `private.aprovar_cupom`) e **"loja conferida"**. Também fora: grade do nível 1; notas internas; marca
  d'água; "aguardando contato"; estorno; tirar a conta de "sinalizada" (ferramenta da gestão); segunda opinião (volta
  com a dupla aprovação, §4.4).
- **Decidido (`DECISOES-DIA-0.md`, §4; o §4.5 prevalece sobre o §4.4, e este sobre o resto):**
  - fila única por risco e idade, sorteio entre os 10 primeiros, filtro por sinal, reserva de 5 min, 90 decisões/h,
    adiamento de 60 min (na semana, só mudam por migração); motivo do "abrir" em texto livre; conta ligada (R4, §4.3);
    conta sinalizada só reprova ou adia; "Itens não conferem" sem reenvio; fila cega (R1);
  - pesos do §4.4 e risco alto com score de 40 ou mais; `conta_sinalizada` como sinal interno com peso igual ao limiar;
  - `diverge` sempre impede aprovar, mesmo com página não obrigatória (§4.4);
  - ficha só com o cupom reservado pelo auditor, cada abertura na auditoria, sem acesso da gestão (§4.4, §4.5);
  - contingência que ainda não aparece na página: `nao_consegui` e adiamento (§4.4);
  - conflito de interesse e teto de decisões vão para a auditoria, sem alerta (fora da lista do §4.5).
  - Saíram (§4.2 S4, §4.4): trilhas, tempo mínimo, tetos de fotos, aberturas e liberações, intervalo depois do link,
    `--segunda-opiniao` e o sinal `contingencia`.
- **Perguntas abertas:** nenhuma.
