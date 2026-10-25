# Pendências que o Dia 0 levantou para o Dia 1

> **Substituído por `specs/PENDENCIAS.md` em 25/10/2026.** Os itens abertos daqui foram para lá; este arquivo fica como histórico.

## Do teste de Auth (`spike-auth.md`)
- [ ] **B:** alinhar o `config.toml` ao remoto **antes** de qualquer `config push`. Hoje ele desligaria a confirmação de e-mail e o TOTP, voltaria o código para 6 dígitos e o reenvio para 1 s. Alvo: tabela do `spike-auth.md`.
- [ ] **B:** separar a configuração só do dev (hook que descarta, segredo de teste do CAPTCHA por `env()`). Conferir `[remotes.<nome>]` na CLI 2.119.0. Teste de CI: o `config.toml` base nunca liga o hook nem traz segredo literal.
- [ ] **B:** função `private.descartar_email(event jsonb) returns jsonb` (sem `security definer`; GRANT para `supabase_auth_admin`; não registra nada) e matriz do `000_invariantes`.
- [ ] **Responsável:** depois da função aplicada, ligar o Send Email Hook no painel do dev (o caminho será enviado).
- [ ] **B:** PATCH em `rate_limit_email_sent` pela Management API depois do hook (testar se aceita sem SMTP).
- [ ] **B/A:** `private.sessao_valida` e `private.papel` com dono `postgres` (`auth.sessions` e `auth.mfa_amr_claims` só o `postgres` lê); `aal` é o enum `auth.aal_level`; limite de 8 h por `sessions.created_at`.
- [ ] **M:** na matriz, auditor `aal1` e auditor `aal2` como **usuários diferentes** (o verify TOTP apaga as sessões `aal1` do mesmo usuário).
- [ ] **A:** o TOTP de teste compensa o desvio de relógio ou exige o relógio sincronizado (o Windows está ~117 s atrasado; **responsável: sincronizar**).
- [ ] **A:** o Turnstile no serviço é obrigatório (o Auth pula o próprio CAPTCHA com a chave secreta). Os testes de "sem CAPTCHA → recusado" no Auth usam a chave publicável.

## Do teste de fotos (`spike-fotos.md`, branch `worktree-agent-a5ac9494d211c8bcc`, commit `6b8e6d2`)
- [x] ~~**C:** juntar o commit dos pacotes (`sharp` 0.35.5, `zxing-wasm` 3.1.6) à branch do Dia 0.~~ Descartado: a versão simplificada (S1) tira os dois pacotes; removidos.
- [x] **C:** **corrigir o `zod` 4.6.5 → 4.6.6** (vulnerabilidade alta; o `pnpm audit` do CI já falha na `main`), pela skill `dependencias-seguras`.
- [x] ~~**U:** ler o QR só da imagem já regravada pelo sharp; `failOn`.~~ Descartado (S1 e S2): o servidor não decodifica imagem nem lê QR.
- [ ] **U:** tratamento da foto em TypeScript puro (S1): assinatura JPEG, SOF, remoção de APP1–APP13/APP15/COM, corte depois do EOI, SHA-256; testes com bytes montados à mão.
- [ ] **C:** apagar `tmp-spikes/` das worktrees ao limpar (atrapalha o `format:check` local).

## Do CI (`ci.yml`, branch `worktree-agent-aebde089ffa64a378`, commit `aa50dd7`)
- [ ] **C:** juntar à branch do Dia 0 (feito, sem commit) e enviar ao GitHub (com a confirmação do responsável) para a 1ª execução do job `integracao`.
- [x] **C:** tirar `mailpit` da lista de exclusões (o cadastro local envia e-mail).
- [ ] **M:** "modo local" da CLI (URL da API e chaves da pilha local), senão `ataque matriz` e `roteiro` não rodam no job `integracao`. Hoje `carregarEnv()` exige `https://<ref>.supabase.co`, e `banco testar` lê o `pooler-url` do projeto ligado.
- [ ] Conferir a mudança no grupo de concorrência (`ci-${{ github.event_name }}-${{ github.ref }}`).
