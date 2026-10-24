# S-08 · Painel, auditoria, alertas à gestão e Marco Civil | Frente M (painel e auditoria) + A (`serviço()`) + B (migração 3) | Status: rascunho

> **Fontes:** plano v3 §3.3 (Painel), §5.1 (`log_access_srv`), §6 (itens 3 e 11) e §14 (item 9); v2 §6.3 (SEG-15),
> BD-02, BD-09, BD-13, BD-17, A.2 (Dashboard), A.6; `CONTRATO-TELAS.md` D1–D8, U1–U3, lacunas L19 (muda: instantâneo
> de 60 s), L27, L28 e L35. **Decisões:** `DECISOES-DIA-0.md` vale sobre esta spec, e o **§4 dele (versão
> simplificada: S9)** vale sobre o resto (ordem: §4.5 > §4.4 > §4.1–4.3). Toda mudança de pontos, prêmios, estoque e
> configuração vai para a auditoria; as ações da lista do §4.5 também geram alerta para **outra** pessoa da gestão (R2:
> todo auditor edita prêmios e pontos); a gestão não audita; um só nível de auditor (R1). **Depende de:** migração 1
> (`private.papel`, `private.audit(p_actor…)`, `admin_roles.nome`, `log_access_srv` e `lgpd_requests` da S-01),
> migração 2 (`settings.so_migracao`, S-04) e os eventos das S-02, S-06 e S-07. O que é de alerta nasce na
> **migração 3**, porque as migrações 3 e 4 já o usam.

## Telas que servem (protótipo: função e linhas)
- `viewAdmin` (L1429–1458): KPIs (L1434–1440), estoque crítico (L1447), fila (L1448). **Ajustes (§4, S9, e §4.5):**
  só os números da tabela abaixo; "Ao vivo" e KPIs que sobem sozinhos (L1433, L1455–1456) viram atualização a cada
  60 s (D7); série de 14 dias (D2, L1442), participação por UF (L1443), funil (D4, L1446), métricas extras da fila
  (D6: tempo médio e % de aprovação, L1449–1451), "fraudes barradas" e "Exportar CSV" (L1433, L1457) ficam para depois.
- `viewAud` (L1528–1532): hora, autor e ação (o código; o texto legível do `audit()`, L857, fica para depois); o "N
  eventos" sai (L28). Alertas (U2): mesma tela, filtrada. `admShell` "Ana Ribeiro · Moderadora · MFA ativo" (L1410) é
  o `admin eu` da S-02.

## Comandos (CLI) e serviços (`packages/core/src/admin`, `…/auditoria`)
`serviço()` = Zod → `SessaoVerificada` → papel + MFA → limite → `log_access_srv` → função SQL (`service_role`) → erro
mapeado → Zod da saída. A equipe lê só por função `service_role`, nunca por tabela.

| Comando · papel | Entrada (Zod) | Saída (contrato) |
|---|---|---|
| `admin painel` · leitura, gestão | — | Indicadores (tabela abaixo; nomes finais no contrato) |
| `auditoria listar [--de AAAA-MM-DD] [--ate AAAA-MM-DD] [--alertas] [--pendentes] [--cursor …] [--limite 20]` · gestão, leitura | `de?`, `ate?`: dias no fuso de São Paulo, `de ≤ ate`; `alertas?: bool`; `pendentes?: bool` (só com `alertas`); cursor opaco; `limite: 1–200` | U1/U2 `{itens[{id, em, autor{nome, papel} \| "sistema", acao, alvo?, dados, alerta, visto{por, em}?}], proximo_cursor}` |
| `alerta visto --id N` · gestão, **outra pessoa** | `id: int > 0` | U3 `{id, visto_em}` |
| `admin lgpd listar [--cursor …] [--limite 20]` · gestão (§4.4, §4.5; L35) | cursor opaco; `limite: 1–200` | `{itens[{protocolo, tipo: acesso/exclusao, status: pendente/executado, em, prazo_ate}], proximo_cursor}`, sem dado pessoal. O atendimento (`admin lgpd atender`) chega até 15 dias depois da abertura |
| `admin config listar` · `admin config definir --chave … --valor …` · gestão (pode cair) | `chave: /^[a-z][a-z0-9_]*$/`; `valor`: JSON | Valor, tipo, faixa, `so_migracao` · `{chave, antes, depois}` |

**Lista simples (S9):** a função devolve o código da ação, o alvo legível (`C-id`, protocolo, nome do prêmio, SKU,
chave do parâmetro) e só as chaves de `dados` da **lista branca daquela ação**. A CLI mostra "14:02 · Ana R.
(auditor) · cupom_aprovado · C-123". Ação de participante ou de job aparece como "sistema" (L834) e **nunca leva CPF**,
nem mascarado (contrato U1). O texto legível por ação, no tom do protótipo, fica para depois.

## Indicadores do `admin painel` (S9; só agregados, nenhum id nem dado pessoal)
| Indicador | Definição |
|---|---|
| participantes `{total, hoje}` | `profiles` não anonimizados; hoje no fuso de São Paulo |
| cupons `{na_fila, aprovados_hoje, reprovados_hoje}` | `em_analise`; decididos hoje (`reviewed_at`), por resultado |
| pontos `{emitidos}` | Σ `points_ledger` (`credito_cupom` + `estorno_cupom`) |
| resgates `{por_estado}` | Contagem por estado (`solicitado`, `aprovado`, `separado`, `enviado`, `entregue`, `cancelado`) |
| `estoque_baixo` | Prêmios ativos abaixo do limite de estoque baixo (parâmetro, com o valor do protótipo: abaixo de 5% do total, L837): `[{premio_id, modelo, pct_restante}]` |
| alertas `{nao_vistos}` | Linhas com `alerta` sem `alert_acks` |
| `atualizado_em` | Hora do instantâneo |

**Desempenho (regra de ouro 10):** a função lê um **instantâneo** (`private.painel_snapshot`). Se ele tem mais de 60 s,
quem chega primeiro recalcula com `pg_try_advisory_xact_lock` e `statement_timeout` local de 5 s; os outros recebem o
instantâneo atual. No máximo um recálculo por minuto, qualquer que seja o número de visitas, e sem contador "quente" no
envio, na decisão ou no resgate (muda a lacuna L19 do contrato). Medido na semente do CI (BD-11).

## Funções SQL (migração 3; `security definer`, `search_path = ''`, **EXECUTE só para `service_role`**, `p_user_id` + `p_session_id` + `private.papel`; assinatura antiga com `DROP`)

| Função | Situação | O que o banco confere |
|---|---|---|
| `admin_dashboard(uid, sid)` | nova | Leitura ou gestão; instantâneo de 60 s (acima); `rate_hit_srv('painel:'…, 30/min)` → devolvida |
| `audit_list(uid, sid, p_de, p_ate, p_alertas, p_pendentes, p_cursor, p_limite)` | nova | Gestão ou leitura; período em `at` (dias inteiros no fuso de São Paulo); *keyset* por `id desc`, `least(p_limite, 200)`; autor por `admin_roles.nome` + papel (sem papel → "sistema"); alvo legível; `dados` filtrado pela lista branca |
| `private.alertar_gestao(p_actor, p_acao, p_entidade, p_entidade_id, p_dados)` | nova | `p_actor not null`; só as ações da lista de alertas (abaixo); grava **uma** linha no `audit_log` com `alerta = true` (a ação e o alerta são o mesmo registro) |
| `audit_alert_seen(uid, sid, p_id)` | nova | Gestão; linha com `alerta`; quem gerou não marca (`alert_own`); já visto → idempotente; INSERT em `private.alert_acks` |
| leitura dos pedidos LGPD (nome: B) | nova | Gestão; *keyset*, `least(p_limite, 200)`; devolve protocolo, tipo, status, data e prazo de `lgpd_requests`, sem `user_id`, nome, CPF nem e-mail |
| `set_setting(uid, sid, p_chave, p_valor)` | alterada (DROP da antiga) | Gestão; `so_migracao` → `setting_migration_only`; pré-valida tipo, faixa (`minimo`/`maximo`) e formato antes do UPDATE (nunca `Failing row`); trava a linha; `private.audit` com `{antes, depois}` (configuração não está na lista de alertas do §4.5) |
| `settings_list_staff(uid, sid)` | nova (pode cair) | Gestão |
| `log_access_srv(p_user_id, p_session_id, p_ip_enc, p_ip_hash, p_rota, p_ua_hash, p_device_hash)` | migração 1 (S-01) | Esta spec define **quando** é chamada (abaixo) |

**Esquema (migração 3):**
- `audit_log.alerta boolean not null default false` (coluna nova com padrão constante: não reescreve linhas nem dispara o
  gatilho de imutabilidade); índices `audit_log (id desc) where alerta` e `audit_log (at)` (período).
- `private.alert_acks (audit_id pk → audit_log, visto_por, visto_em)`, só inserção (`forbid_change`; `tgenabled`).
- `captcha_ativo` e `modo_instabilidade` com `so_migracao = false`; todo o resto fica `so_migracao = true` na semana,
  inclusive o limite de estoque baixo (nome: B; valor do protótipo, 5% do total, §4.5).
- `private.painel_snapshot (id, calculado_em, dados jsonb)`; índice `receipts (reviewed_at) where reviewed_at is not
  null` para o recálculo.
- `revoke select` de `authenticated` em `audit_log`, `settings` e `product_points_history`; saem as políticas com `has_role`.

**Alertas à gestão (§4.5; ação → origem):** `premio_criado`, `premio_ativado`, `premio_desativado`,
`produto_ativado`, `produto_desativado` (G3), `pontos_produto_alterados`, `estoque_ajustado` (G8), `resgate_cancelado`
e `estoque_baixo` (quando um resgate ou um ajuste de estoque faz o disponível cruzar o limite, uma vez por cruzamento)
(S-07) · `premio_editado`, `premio_apagado`, `estoque_reposto` (acima do parâmetro) (S-07) · `convite_criado`, `papel_alterado` (novo ou
removido), `fator_cadastrado` e `totp_falhas` (10 em 1 h) (S-02) · `configuracao_alterada` (sobretudo de segurança, como o CAPTCHA)
· `conflito_interesse_barrado` e `teto_decisoes_atingido` (S-06). É uma lista mínima (§4.5): ação nova sensível entra
nela. **Outra pessoa da gestão:** na semana, duas contas de gestão de teste; na produção, a Baly precisa de pelo
menos 2 pessoas com papel de gestão, para os alertas serem vistos por outra pessoa.

## Marco Civil (`log_access_srv` nas ações da equipe)
- **Quando:** dentro do `serviço()`, depois da sessão verificada e antes da função de negócio, em **todo** serviço de
  equipe (`admin entrar`, `admin eu`, S-06, S-07 de equipe, S-08) e nas ações de participante do v3 §6 item 11 (login,
  envio, resgate). Se o registro falhar, a ação é recusada (`tente_novamente`), inclusive a do participante: a
  obrigação legal vem antes (decidido).
- **O que grava (assinatura da S-01):** `user_id`, **IP cifrado** (`ip_enc`, que permite atender a uma ordem judicial)
  + HMAC do IP (deduplicação), hora, rota = código do serviço sem parâmetros (`moderacao.decidir`), HMAC do UA,
  aparelho (`private.devices` ou `private.staff_devices`). Uma linha por (usuário, HMAC do IP, hora).
- **Leitura:** ninguém pela API nem pela CLI na semana; consulta só por roteiro SQL revisado, com duas pessoas.

## Do cliente vem só / Nunca vem do cliente
- **Vem só:** período, cursor, limite, `alertas`, `pendentes`, id do alerta, chave e valor da configuração (o
  `admin lgpd listar` recebe só cursor e limite).
- **Nunca:** papel, ator, `user_id`, nome do autor, horários, contagens, IP (vem do `IpConfiavel`).

## Erros (código do contrato ← código SQL → mensagem; "novo" = acréscimo ao contrato §1.3/§1.4 no mesmo PR)
| Contrato ← SQL | Mensagem |
|---|---|
| `sem_permissao` ← `forbidden` · `sessao_encerrada` (sessão alheia ou encerrada) · `mfa_obrigatorio` · `sessao_equipe_expirada` | Textos do contrato §1.3 |
| `limite_excedido` ← `rate_limited` | Texto do contrato |
| `entrada_invalida` ← cursor adulterado ou período inválido (Zod); `setting_invalid_type`, `setting_out_of_range` (em `campos.valor`) | "Valor do tipo errado." / "Valor fora da faixa (mín. X, máx. Y)." |
| `alerta_nao_encontrado` ← `alert_not_found` · `alerta_proprio` ← `alert_own` | "Alerta não encontrado." · "Este alerta precisa ser visto por outra pessoa da gestão." |
| `parametro_desconhecido` ← `setting_not_found` · `parametro_so_migracao` ← `setting_migration_only` | "Parâmetro desconhecido." · "Este parâmetro só muda por migração durante a semana." |
| `tente_novamente` ← `55P03` ou falha do registro de acesso (comum) | "Tente novamente em instantes." |

## Aceite (testes escritos antes do código; cada um falha sem a regra)
**Roteiro/CLI:** S08-01 `admin painel` com persona leitura mostra os indicadores; a saída (humana e `--json`) não tem
CPF, e-mail nem nome de participante · S08-02 depois do Roteiro 2, `auditoria listar --de <hoje>` mostra "Ana R.
(auditor) · cupom_aprovado · C-…"; o cursor percorre tudo sem repetir; o dia anterior não aparece · S08-03 (duas
contas de gestão de teste) auditor muda pontos → gestão B vê o alerta em `--alertas --pendentes` e roda `alerta
visto`; a gestão A não marca o alerta de uma mudança feita por ela (`alerta_proprio`) · S08-04 `ataque painel`: tudo
"bloqueado" · S08-05 `conta pedir-lgpd --tipo acesso` (S-01) → `admin lgpd listar` (gestão) mostra o pedido, sem dado
pessoal.
**API direta:** S08-A1 JWT de participante, auditor, leitura e gestão `aal2` → `select` em `audit_log`, `settings`,
`product_points_history`, `access_logs`, `alert_acks` → recusado · S08-A2 RPCs desta spec com qualquer JWT → recusadas.
**pgTAP (`0NN_painel_auditoria.test.sql`, só com dados criados no teste):**
- S08-P1 matriz: funções só `service_role`, sem `auth.uid()`; `set_setting(text, jsonb)` não existe mais.
- S08-P2 papéis: painel e auditoria para leitura e gestão; `visto`, pedidos LGPD e configuração só gestão; auditor, logística e participante → `forbidden` (leitura também, nos pedidos LGPD).
- S08-P3 sessão encerrada ou de equipe com mais de 8 h → recusada.
- S08-P4 painel: **diferença** entre dois recálculos, antes e depois dos dados criados no teste (nunca totais do banco), inclusive resgates por estado e estoque baixo; instantâneo com menos de 60 s não recalcula; "hoje" no fuso de São Paulo.
- S08-P5 auditoria: *keyset* estável; `limite` 500 vira 200; período nos limites do dia de São Paulo; chave fora da lista branca (`cpf` plantado em `dados`) não sai; autor com nome e papel.
- S08-P6 alertas: cada ação da lista gera **uma** linha com `alerta`; ação fora da lista (editar prêmio, repor estoque) gera auditoria sem `alerta`; o autor não marca; outra gestão marca; UPDATE/DELETE em `alert_acks` → `append_only`.
- S08-P7 `set_setting`: `so_migracao` → recusado; fora da faixa → `setting_out_of_range` sem `Failing row`; aceito → auditoria com antes/depois.
- S08-P8 **Marco Civil:** decisão da S-06, resgate e `admin entrar` geram linha em `access_logs`; 2ª ação na mesma hora e IP não duplica; outro IP gera nova; `ip_enc` preenchido.
- S08-P9 invariante: `audit_log.dados` das ações novas sem `cpf`, `email`, `telefone`, `endereco`, `nome`, `ip`.
- S08-P10 pedidos LGPD: a gestão vê os pedidos criados no teste (protocolo, tipo, status, data, prazo), por *keyset*, sem `user_id`, nome, CPF nem e-mail.
**Vitest:** S08-V1 nome abreviado ("Ana R.") · S08-V2 o `serviço()` chama `log_access_srv` antes da função de negócio
e recusa se ele falhar, também nos serviços do participante · S08-V3 todo código SQL desta spec tem código do contrato
e mensagem.

## Pode cair se atrasar · Fora do escopo · Decidido · Perguntas abertas
- **Pode cair:** `admin config`. **Nunca cai:** painel do S9, alertas e `alerta visto`, `admin lgpd listar`,
  `set_setting` na D34, Marco Civil, auditoria com autor e período.
- **Fora (depois):** "fraudes barradas", participação por UF, série de 14 dias (D2), funil (D4), métricas extras da
  fila (D6: tempo médio e % de aprovação); texto legível por ação e filtros por autor, ação e alvo (L28); exportar CSV
  (D8, L20, BD-13); métricas por auditor; consulta aos registros de acesso; resumo diário em hash (BD-18); alerta por
  e-mail ou push (BD-20); partições e retenção de `access_logs` (BD-02); `admin lgpd atender` (até 15 dias depois da
  abertura).
- **Decidido (`DECISOES-DIA-0.md`, §4; o §4.5 prevalece sobre o §4.4, e este sobre o resto):**
  - painel enxuto, instantâneo recalculado no máximo a cada 60 s (muda a L19); auditoria em lista simples por período;
    duas contas de gestão de teste na semana e pelo menos 2 pessoas na gestão na produção; falha no registro de acesso
    **recusa a ação**, inclusive a do participante (S9);
  - saem do painel a série de 14 dias, o funil e as métricas extras (§4.5);
  - alertas à gestão pela lista mínima do §4.5 (não fechada), com `alerta visto` (§4.4, §4.5);
  - `admin lgpd listar` para a gestão na abertura (§4.4, §4.5);
  - limite de estoque baixo: parâmetro, com o valor do protótipo (5%, L837; §4.5). O rótulo "Últimas unidades" do participante usa 8% (L856).
- **Perguntas abertas:** nenhuma.
