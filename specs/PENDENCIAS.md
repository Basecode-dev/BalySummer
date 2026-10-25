# Pendências do Vai de Baly

Lista única de tudo o que está aberto. Pedido do responsável em 25/10/2026: **nada se perde e nada é empurrado para o
fim por esquecimento.**

**Regras**
- Toda pendência nova entra aqui na hora: relatório de agente, revisão, CI, pedido de frente ou decisão adiada.
- Cada item tem número fixo (`P-NNN`, nunca reaproveitado), dono e prazo.
- Ao resolver, marque `[x]` com a data e onde foi resolvido (PR, commit ou decisão). O item **não é apagado**: vai
  para "Resolvidas" no fim do arquivo.
- O coordenador relê este arquivo no começo e no fim de cada dia e cita no boletim o que venceu.
- Item que mudou de prazo leva o motivo ao lado. Item que deixou de fazer sentido é marcado `[x]` com "descartado:
  motivo".

**Donos:** C coordenador (Claude) · B banco · A conta/núcleo · U cupom · M testes/moderação · R responsável ·
Baly · Colega (front).

---

## 1. Fechamento do Dia 1 (hoje, 25/10)

- [ ] **P-005** `config push` do Auth (código de 10 dígitos, confirmação, TOTP, senha forte, reenvio de 60 s, Turnstile) depois do P-003, **com o ok do responsável**. Antes: `supabase config diff` mostrando só os alvos do Auth, e o `scripts/supabase.ts` repassando `TURNSTILE_SECRET_KEY` (pedido da B; o `config.toml` usa `env(TURNSTILE_SECRET_KEY)`). **Depende do P-047**: o push liga o CAPTCHA do Auth — C/R — 26/10 (adiado de 25/10: o CAPTCHA do Auth quebraria a matriz antes do P-047)
- [ ] **P-007** Confirmar que o `signUp` com `@teste.local` passa com o hook ligado (o validador recusava sem ele) — A — 26/10
- [ ] **P-010** Sincronizar o relógio do Windows (estava ~2 min atrasado; o TOTP da equipe falha assim). Precisa estar feito antes do Dia 3 (equipe e MFA) — R — 27/10

## 2. CI e ferramentas (coordenador)

- [ ] **P-011** Job `integracao` rodando a matriz de chamada direta: `BALY_MODO=local`; extrair a chave secreta da pilha local para `BALY_SECRET_KEY` (confirmar o nome da saída na Supabase CLI 2.119); gerar `APP_ENCRYPTION_KEY` e `CPF_HMAC_PEPPER` só para o CI; `TURNSTILE_SECRET_KEY` de teste para o `supabase start` — C — 26/10 · **25/10: job pronto em `1085ae2`**: `API_URL`, `DB_URL`, `PUBLISHABLE_KEY` e `SECRET_KEY` da `supabase status -o env` (nomes conferidos no binário da CLI 2.119; a documentação on-line ainda cita só `ANON_KEY`/`SERVICE_ROLE_KEY`), chaveiro e pepper gerados e mascarados a cada execução, segredo de teste do Turnstile no job; a matriz substitui a conferência provisória do catálogo. **Fica aberto até a 1ª execução verde no CI do PR** (a tarefa não podia dar push). As personas já mandam o token de teste (`personas.ts`); se o CAPTCHA do Auth recusar a entrada, o motivo é o P-047
- [ ] **P-044** Ligar a proteção contra senha vazada (HaveIBeenPwned) do Auth na produção: só existe no plano Pro (Security Advisor, 25/10) — C — 30/10
- [ ] **P-050** Numa worktree, o `pnpm cli diagnostico` ainda marca ✗ em "Supabase CLI ligada ao projeto": a `supabase/.temp` (`project-ref` e `pooler-url`) não vai com a worktree, e `banco testar` e a matriz no modo ligado leem o `pooler-url`. O ✗ é verdadeiro (não foi mascarado no P-015); falta pôr no procedimento de início das frentes rodar `pnpm supabase link` na worktree — C — 26/10

## 3. Contrato e specs (coordenador)

- [ ] **P-021** Motivos devolvidos pelas funções da `conta_v2` no `MAPA_SQL` (bloco da A): `usuario_invalido`, `pendente_existente`, `inelegivel`, `cpf_impedido`, `email_nao_confirmado`, `cadastro_expirado`, `sem_pendente`, `cpf_divergente`, `conta_equipe`, `cpf_indisponivel`, `rate_limited` — A — 26/10
- [ ] **P-048** `MAPA_SQL` (bloco da A) com as linhas novas do contrato §1.4 (v1.4): `product_not_found` → `sku_inexistente`, `invalid_points` → `pontos_invalidos`, `setting_invalid_type` → `entrada_invalida` com o código em `campos.valor`; hoje as três viram `erro_interno`. Junto com a conversão de `set_product_points` e `set_setting` — A — 27/10
- [ ] **P-049** `avisos listar` (S-01) e `notifications_list` limitam a página a 50; o contrato §1.2 diz de 1 a 200 para toda lista. Decidir: registrar a exceção do sino no contrato ou subir para 200 (função da B, serviço da A) — C — 26/10
- [ ] **P-023** Textos novos de aviso da `conta_v2` para aprovação do responsável: CPF já usado, pedido LGPD registrado, senha alterada, tentativas de login — R — 27/10

## 4. Dia 2 (26/10): pedidos entre frentes

- [ ] **P-028** Limite e registro de acesso ligados de verdade no `servico()` (`rate_hit_srv`, `log_access_srv`; hoje falham fechado) e a variável `SIGNALS_HMAC_KEY` (gerada) que o limite pede — A — 26/10
- [ ] **P-030** `apps/cli/src/dev/`: atalho do código de e-mail por `generateLink`, recusando qualquer projeto que não seja o `BalySummer`; o lint já proíbe `generateLink` no core — A — 26/10
- [ ] **P-031** Roteiro 1 (criar → confirmar → entrar → resumo → sair) e ataques de foto com `ARQUIVOS_HOSTIS` — M — 26/10 · **andamento 25/10:** ataques de foto prontos e o Roteiro 1 escrito (PR #16); fecha quando o roteiro rodar de verdade no dev (P-057)
- [ ] **P-032** Converter e tirar da lista "pendentes de conversão" do `000_invariantes`: cupom (Dia 2: `check_receipt_key`, `submit_receipt`, `register_receipt_photo`); moderação e painel (Dia 3: `claim_next_receipt`, `claim_receipt`, `release_receipt`, `review_receipt`, `set_setting`); resgate e catálogo (Dia 3: `redeem`, `advance_redemption`, `cancel_redemption`, `restock`, `set_product_points`) — B/U/M/A — 27/10 · **andamento:** 25/10, cupom convertido na `cupom_v2` (`check_receipt_key`, `submit_receipt`, `register_receipt_photo`); faltam moderação, resgate, `set_setting`, `set_product_points`, `private.audit(text…)` e `has_role`
- [ ] **P-033** Contrair: `DROP` da assinatura antiga de `private.audit(text…)` e do `private.has_role` na migração que converter a última função do P-032 — B — 27/10
- [ ] **P-051** Ponta a ponta do cupom depois do merge da `cupom_v2`: Roteiro 2 até o envio, testes S03-A* e S04-A*, e os comandos `pnpm cli cupom …` sobre a sessão da CLI da frente A — U — 26/10
- [ ] **P-052** `HashesDoContexto` real (HMAC do IP e do aparelho, com a mesma chave e derivação do `log_access_srv`) e a ligação `criarServicosDoCupom({ fotos: criarArmazemDeFotos(criarDbAdmin(env).storage), hashes })`; sem isso o `cupom url` não roda com as dependências reais — A — 26/10
- [ ] **P-054** Contrato §1.4: os 14 códigos SQL novos que a U pôs no `MAPA_SQL` (`key_invalid_cnpj`, `key_invalid_tpemis`, `key_invalid_number`, `key_future_month`, `upload_not_found`, `upload_expired`, `upload_already_processed`, `photo_*`, `storage_unavailable`, `product_inactive`, `resend_not_allowed`) — C — 26/10
- [ ] **P-055** Os comandos `conta` seguem o contrato da CLI que o Roteiro 1 espera (`CONTRATO_DA_CLI` em `apps/cli/src/roteiros/roteiro1.ts`: opções do `conta criar` e do `conta confirmar --codigo-dev`, senha pela entrada padrão, `BALY_CLI_IP`/`APARELHO`/`USER_AGENT`/`FRENTE`, saída `{ok, dados}` ou `{ok:false, erro}`), ou a diferença volta para a M ajustar — A/M — 26/10
- [ ] **P-056** `apps/cli/src/dev/` usa o `REF_DESENVOLVIMENTO` do core (o teste da P-013 recusa o ref escrito por extenso) — A — 26/10
- [ ] **P-057** Rodar o `pnpm cli roteiro 1 --json` de verdade no dev depois dos merges da A e da M, ajustar o contrato da CLI se precisar e colar a saída no PR — M — 26/10
- [ ] **P-058** Descomentar o passo "Roteiro 1" no job `integracao` do CI depois do P-057 — C — 26/10
- [ ] **P-059** **Bloqueante para o merge da `cupom_v2`:** os cenários de cupom do `ataque fase1` (`ambiente.ts`, `fase1.ts`) e a lista da `matriz.ts` usam as assinaturas antigas; o job "Banco do zero" do CI quebra. A M adapta numa branch sobre a da B; a validação é o CI do PR da B — M — 25/10
- [ ] **P-060** Na `moderacao_v2`: tirar `sefaz_situacao` e as chaves `sefaz` e `qr_url` da `receipt_for_review`; incluir `regras_publicas()` e o índice de cupons "em análise" da S-05 (eram da migração 2) — B — 26/10
- [ ] **P-061** Job do serviço que apaga do Storage os originais recusados ou vencidos e as fotos órfãs (o banco já marca os uploads parados; a B entrega a função que lista os arquivos quando pedida) — U/A — 27/10
- [ ] **P-062** `MAPA_SQL` (bloco da A): motivos do `papel_srv` (`staff_session_expired` → `sessao_equipe_expirada`, `mfa_required` → `mfa_obrigatorio`, `not_authenticated` → `sessao_encerrada`, `forbidden` → `sem_permissao`) e `FUNCOES_SEM_SESSAO` com `cpf_impedido_srv`/`login_alerta_srv`/`limpar_contadores_srv` se o serviço chamar — A — 26/10
- [ ] **P-063** Conferir no CI do PR da B ("Banco do zero") que a pilha local aceita `create extension pg_cron` e o insert em `storage.buckets`; o `db push` cria no `BalySummer` a extensão, os 3 jobs e os 2 buckets — C — 25/10
- [ ] **P-064** Prazo de retenção para `private.uploads_emitidos`, que guarda o HMAC do IP (LGPD) — B — 30/10
- [ ] **P-065** Dados da `consulta_uf`: endereço da página pública de consulta da NFC-e das 27 UFs, cada um com fonte citada (Portal Nacional e SEFAZ de cada estado) — U — 27/10

## 5. Antes da produção (30/10)

- [ ] **P-034** Turnstile: lista de hostnames do site na conferência do token (hoje desligada) — A — 30/10
- [ ] **P-035** O schema `tests` (auxiliar do pgTAP) também existirá na produção: avaliar tirá-lo do caminho da produção (é só executável pelo dono do banco e fica fora da API) — B/C — 30/10
- [ ] **P-036** Troca de todas as credenciais do dev e PAT com escopo (o responsável recusou trocar o PAT agora; relembrar nesta etapa) — R — 30/10
- [ ] **P-037** Revogar o segredo HS256 antigo que aparece em "Previously used keys" no painel de JWT (recomendado) — R — 30/10
- [ ] **P-038** CORS da URL assinada do Storage para o navegador do auditor ler o QR da foto (conferir na integração) — C — 31/10
- [ ] **P-039** Alertas do Dependabot: não perguntar antes; relembrar na etapa das telas e no go-live (memória do responsável) — C — 31/10

## 6. Responsável, Baly e colega

- [ ] **P-040** Pedidos à Baly do `GUIA-MANUAL.md` §5: contas Supabase Pro e Vercel Pro, domínio e DNS, Cloudflare, CPFs dos funcionários (canal seguro), catálogo final, regulamento e política de privacidade, equipe do painel (≥ 2 de gestão), equipe e cupons do piloto em 02/11 — R/Baly — 29/10
- [ ] **P-041** Colega do front: confirmar a data de entrega (até 30/10) e dar acesso ao GitHub (branch `front/*`) — R/Colega — 26/10
- [ ] **P-042** Pareceres jurídicos (SPA, ECA Digital, publicidade infantil): não travam a entrega, travam a abertura — Baly — antes da abertura

---

## Resolvidas

- [x] **P-R01** `zod` 4.6.5 → 4.6.6 (vulnerabilidade alta que derrubava o `pnpm audit` da `main`) — 24/10, PR #6
- [x] **P-R02** CI com a pilha local da Supabase e o Mailpit fora das exclusões — 24/10, PR #6
- [x] **P-R03** Pacotes de foto (`sharp`, `zxing-wasm`) — descartado: a versão simplificada (S1) não decodifica imagem no servidor; removidos — 24/10, PR #6
- [x] **P-R04** CLI rodando das worktrees sem copiar segredos (`BALY_ENV_FILE`) — 24/10, PR #8
- [x] **P-R05** Conflito das exportações do `packages/core/package.json` entre as frentes U e A — 24/10, resolvido na branch da A (PR #11)
- [x] **P-R06** Testes TypeScript de `supabase/` fora do Vitest, do `tsc` e do lint (pedido da B) — 24/10, PR #12 (`7a05296`)
- [x] **P-R07** Chave de teste do Turnstile no arquivo de ambiente do dev — 25/10, conferida pelo coordenador sem abrir o arquivo: é a última das 9 variáveis, aparece uma vez, sem espaços nem aspas
- [x] **P-R08** Specs S-01 a S-08, contrato das telas e textos novos aprovados pelo responsável — 24/10
- [x] **P-R09** Texto do QR até 1.024 caracteres no guia do front, como o `lerQr` — 24/10, PR #8
- [x] **P-001** CI do PR #12 verde. O job "Banco do zero" falhou porque o ambiente de ataque criava auditores sem `ativado_em`; corrigido em `e20f2c4`, falta conferir a nova execução — C — 25/10 · **resolvido:** 25/10, CI do #12 verde nos 3 jobs depois do `e20f2c4`
- [x] **P-002** Merge do PR #12 (frente B) — R — 25/10 · **resolvido:** 25/10, #12 mergeado pelo coordenador com o ok do responsável
- [x] **P-003** `db push` da `d34_infra` e da `conta_v2` no `BalySummer`, da `main` limpa, depois do merge (aprovado pelo responsável em 25/10); depois, `pnpm cli banco testar`, Security e Performance Advisor (MCP só leitura) — C — 25/10 · **resolvido:** 25/10, `db push` das duas migrações; `banco testar` 538 de 538; `db lint` sem erros; matriz com 228 recusadas, 0 falhas; Security Advisor só com o esperado (0029 das 12 pendentes de conversão e RLS sem política em `private`); achados novos viraram P-043 a P-046
- [x] **P-004** Ligar o Send Email Hook no painel do dev (Authentication → Hooks → Send Email → Postgres → schema `private`, função `descartar_email`) depois do P-003 — R — 25/10 · **resolvido:** 25/10, ligado pelo responsável; a API de gestão confirma `hook_send_email_enabled = true` e a URI `pg-functions://postgres/private/descartar_email`. Ainda na API: `rate_limit_email_sent = 2` (P-006) e código de 8 dígitos (P-005)
- [x] **P-006** PATCH em `rate_limit_email_sent` pela Management API depois do hook; testar se a API aceita sem SMTP. É mudança de configuração: **com o ok do responsável** — C/R — 26/10 · **resolvido:** 25/10, com o ok do responsável: PATCH pela Management API devolveu 200 e a leitura confirma `rate_limit_email_sent = 100`, **sem SMTP configurado** (a dúvida do Dia 0 está respondida)
- [x] **P-008** Apagar o usuário sintético `nucleo-dia1-…@teste.local` que ficou no `BalySummer`, sem perfil — C — 26/10 · **resolvido:** 25/10, com o ok do responsável: apagado só o `nucleo-dia1-8cf57c2e@teste.local` (DELETE 200; a consulta depois dá 404)
- [x] **P-009** Limpar as worktrees dos agentes do Dia 1 e as pastas `tmp-spikes/` depois dos merges — C — 26/10 · **resolvido:** 25/10: as 6 worktrees de agentes (Dia 0 e Dia 1) e a pasta `tmp-spikes/` da raiz removidas; branches do Dia 1 apagadas (já na `main`); as 2 do Dia 0 ficam (commits copiados para a `main` ou descartados). No Windows, o `git worktree remove` esbarra no limite de caminho do `node_modules`: apagar a sobra com `rm -rf` do Git Bash
- [x] **P-018** As worktrees criadas pelos agentes nascem da `main`, não da branch atual. No começo de cada dia, a branch base do dia precisa estar mergeada antes de lançar as frentes, ou cada frente traz o commit dela — C — 26/10 · **resolvido:** 25/10: as frentes do Dia 2 partem da `main` já com os PRs do Dia 1; o trabalho do coordenador fica numa branch própria (`sprint/coordenador-dia-2`), que o agente de pendências usa como base
- [x] **P-012** Conferir a mudança no grupo de concorrência do CI (`ci-${{ github.event_name }}-${{ github.ref }}`) — C — 26/10 · **resolvido:** 25/10/2026, `1085ae2`: o grupo já separava `push` de `pull_request` e cancelava a execução antiga do mesmo PR, mas também cancelava o push anterior na main (o CI do merge do #12 foi cancelado pelo do #13). Agora: PR por `github.ref`, com cancelamento; push e agendamento por commit (`github.sha`), sem cancelar
- [x] **P-015** `pnpm cli diagnostico` ignora `BALY_ENV_FILE` na checagem "o arquivo existe" e marca ✗ dentro de uma worktree — C — 26/10 · **resolvido:** 25/10/2026, `07f2207` e `c7dabc7`: a checagem usa `arquivoDeAmbiente` (o indicado em `BALY_ENV_FILE` é obrigatório; sem ele, o `.env.local` da raiz), só confere que é arquivo e não exibe o caminho; testes Vitest vistos falhar antes. O ✗ que ainda aparece numa worktree é o do `supabase link` (P-050)
- [x] **P-016** `.env.example`: incluir `TURNSTILE_SECRET_KEY` e documentar `BALY_MODO` e `BALY_ENV_FILE` — C — 26/10 · **resolvido:** 25/10/2026, `d739d4f`: também documenta `BALY_DEPURAR` e as variáveis do modo local (`BALY_API_URL`, `BALY_DB_URL`, `BALY_PUBLISHABLE_KEY`, `BALY_SECRET_KEY`), sem nenhum valor (o segredo de teste da Cloudflare só em comentário)
- [x] **P-019** Contrato §1.1: a assinatura do serviço é `(deps, {entrada, token, ctx})`; `Contexto` usa `user_agent`; `SessaoVerificada` tem `user_id`, `session_id`, `aal` e `amr` — C — 26/10 · **resolvido:** 25/10/2026, `f5d7bfe` (contrato 1.4), conferido em `packages/core/src/nucleo/servico.ts` e `sessao.ts`: sem `tipo` na sessão (o papel é conferido no banco); o guia do front não descreve a assinatura e não mudou
- [x] **P-020** Contrato §1.4: linhas para `product_not_found`, `invalid_points` e `setting_invalid_type` (hoje viram `erro_interno`) — C — 26/10 · **resolvido:** 25/10/2026, `f5d7bfe`: `sku_inexistente`, `pontos_invalidos` (os da S-07) e `entrada_invalida` em `campos.valor` (nenhum código de domínio serve; a S-08 já tratava assim). O `MAPA_SQL` da A ficou no P-048
- [x] **P-022** Página do `lgpd_requests_list`: a S-08 diz 200 por página, a S-01 dizia 50. Decisão do coordenador: 200 com cursor; alinhar a S-01 — C — 26/10 · **resolvido:** 25/10/2026, `3915759`: S-01 com `limite` 1–200 e o nome `lgpd_requests_list` (a função da `conta_v2` já limita a 200). O sino (`avisos listar`) continua em 50: P-049
- [x] **P-029** Serviços do cupom em passos (`checar-chave`, `url`, `processar`, `enviar`, `reenviar`); testes S03-V2 (o schema recusa `qr_texto`) e V10 a V12 — U — 26/10 · **resolvido:** 25/10, PR #15 (5 serviços com testes de dublês; ponta a ponta no P-051)
- [x] **P-043** Tirar `log_access` e `mark_notifications_read()` da lista "pendentes de conversão" da matriz (a `conta_v2` apagou as duas; a matriz avisa) — M — 26/10 · **resolvido:** 25/10, PR #16; matriz no dev com 0 falhas e 0 avisos
- [x] **P-047** Antes do `config push`: as personas da matriz e dos roteiros entram com `signInWithPassword` pela chave publicável e, com o CAPTCHA do Auth ligado, precisam mandar `captchaToken`. No dev, com a chave de teste da Cloudflare, um token fictício basta; o atalho fica só para o projeto de dev e nunca no core — M — 26/10 · **resolvido:** 25/10, PR #16: token de teste só no dev e na pilha local, recusado antes de qualquer requisição em outro alvo
- [x] **P-013** Ref do dev numa lista só: `REF_DESENVOLVIMENTO` (`@baly/core/config`) passa a ser usado por `apps/cli/src/ataques/alvo.ts` e pelo futuro `apps/cli/src/dev/` — M — 26/10 · **resolvido:** 25/10, PR #16: `REF_DESENVOLVIMENTO` do core; teste recusa o ref por extenso em `apps/cli/src`
- [x] **P-014** (opcional) `alvoDaApi` e `destinoDoBanco` da M usarem `carregarEnvApi()`/`modoDoAmbiente()` do core, para não haver duas validações do modo local — M — 27/10 · **resolvido:** 25/10, PR #16
- [x] **P-017** `pg_cron` não está instalado no `BalySummer`: instalar e agendar os jobs (limpeza de contadores e de pendentes vencidos, uploads órfãos, instantâneo do painel a cada 60 s). Extensão nova = migração da B — B — 27/10 · **resolvido:** 25/10, branch da frente B (`cupom_v2`/`ajustes_d34`), ensaio com 780 testes: `pg_cron` com 3 jobs em UTC (contadores, pendentes vencidos há mais de 1 dia, uploads parados); o instantâneo do painel fica para o Dia 3
- [x] **P-024** `cupom_v2` com os 94 vetores de `packages/core/src/nfce/vetores-chave.json` num laço `jsonb` no pgTAP; regras novas (DV do CNPJ, `tpEmis` 1 ou 9, número > 0, mês não futuro) na ordem 1 a 8 da S-03; chaves antigas do `004_cupons.test.sql` passam a `key_invalid_cnpj` — B — 26/10 · **resolvido:** 25/10, branch da frente B (`cupom_v2`/`ajustes_d34`), ensaio com 780 testes: os 94 vetores concordam com o TypeScript; o teste é gerado por `supabase/vetores-chave.ts` e conferido por Vitest
- [x] **P-025** Função `service_role` que embrulha `private.papel` e devolve `{ok, motivo}` (pedido da A para o `conferirPapel`) — B — 26/10 · **resolvido:** 25/10, branch da frente B (`cupom_v2`/`ajustes_d34`), ensaio com 780 testes: `papel_srv(p_user_id, p_session_id, p_papeis)` → `{ok}` ou `{ok:false, motivo}` (`forbidden`, `not_authenticated`, `staff_session_expired`, `mfa_required`)
- [x] **P-026** Confirmar com a A os nomes de `FUNCOES_SEM_SESSAO` e da checagem de CPF impedido; recusas no formato `{ok:false, motivo, aguarde_s?}` — B/A — 26/10 · **resolvido:** 25/10, branch da frente B (`cupom_v2`/`ajustes_d34`), ensaio com 780 testes: nomes conferem; recusas em `{ok:false, motivo, aguarde_s?}`
- [x] **P-027** Tabela `consulta_uf` (UF → endereço da página pública de consulta), com fonte citada por UF — B/U — 27/10 · **resolvido:** 25/10, branch da frente B (`cupom_v2`/`ajustes_d34`), ensaio com 780 testes: tabela `consulta_uf` criada, vazia; os dados viraram a P-065
- [x] **P-045** Performance Advisor (0003): reescrever as 5 políticas de leitura da `d34_infra` com `((select auth.jwt()) ->> 'session_id')::uuid` (`admin_roles`, `audit_log`, `settings`, `lgpd_requests`, `product_points_history`). Hoje já são avaliadas uma vez por consulta, mas o linter acusa — B — 26/10 · **resolvido:** 25/10, branch da frente B (`cupom_v2`/`ajustes_d34`), ensaio com 780 testes: 5 políticas na forma `((select auth.jwt()) ->> 'session_id')`
- [x] **P-046** Sobras da SEFAZ no banco (ex.: índice `receipts_sefaz_fila_idx` e as colunas dele): remover na `cupom_v2`, em expandir → contrair — B — 26/10 · **resolvido:** 25/10, branch da frente B (`cupom_v2`/`ajustes_d34`), ensaio com 780 testes: saíram o índice e 6 colunas da SEFAZ; `sefaz_situacao` ficou (lida pela `receipt_for_review`) e virou a P-060
- [x] **P-053** Conferir com a U as assinaturas e os retornos das funções da `cupom_v2` (`check_receipt_key`, `issue_upload`, `claim_upload`, `register_receipt_photo`, `reject_upload` com o motivo `storage_unavailable`, `submit_receipt`, `resubmit_receipt`); `check_receipt_key` não pode devolver `account_blocked` (viraria `erro_interno` para o participante) — B/U — 26/10 · **andamento:** 25/10, a B confirmou as assinaturas; diferenças (`loja`/`cidade` nulas, `reject_upload` com `erro_interno`, 5 códigos SQL novos) enviadas à U para ajustar o PR #15 · **resolvido:** 25/10, PR #15 (`9a03c43`): `loja`/`cidade` nulas aceitas, `reject_upload('erro_interno')` quando o caminho do upload não confere, `upload_not_claimed` → `foto_invalida`, `points_mismatch` → `erro_interno`; 886 testes
