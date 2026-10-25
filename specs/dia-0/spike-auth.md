# Dia 0 · Teste rápido de Auth e TOTP no `BalySummer` (24/10/2026)

Só leitura de configuração. Usuários de teste criados e apagados (0 restantes). Nenhuma configuração remota alterada.
Scripts descartáveis em `tmp-spikes/` (ignorados pelo Git).

## Resultados

| Teste | Resultado | Para o Dia 1 |
|---|---|---|
| `admin.generateLink({type:'signup'})` | ✅ Devolve `properties.email_otp` (hoje com **8 dígitos** no remoto), `hashed_token`, `action_link`, `verification_type`. Não envia e-mail. O usuário nasce sem confirmação. Num usuário confirmado → 422 `email_exists` | O atalho de código do dev funciona. Para 10 dígitos, só configuração |
| `verifyOtp({type:'signup'})` com a chave publicável | ✅ Gera sessão e confirma o e-mail; reusar o código → 403 `otp_expired` | Fluxo `signUp → generateLink → verifyOtp` viável |
| `generateLink` e `verifyOtp` com `type:'recovery'` | ✅ Sessão nova, `amr=['otp']`, `aal1` | Recuperação testável pela CLI |
| `getClaims()` | ✅ ES256 com `kid` (verificação local). Claims: `aal`, `amr` (lista `{method, timestamp}`), `session_id`, `sub`, `role`, `email`… O HS256 aparece **revogado**, o ES256 em uso, e as chaves legadas desligadas | `SessaoVerificada` pode sair de `getClaims()` |
| TOTP (RFC 6238 com `node:crypto`, sem pacote) | ✅ `enroll → challenge → verify` dá `aal2` e `amr=['totp','otp']`, com o mesmo `session_id`. TOTP ligado no remoto | ⚠️ O relógio do Windows está **~117 s atrasado** (o Auth tolera ±30 s). ⚠️ O verify TOTP **apaga as outras sessões `aal1` do mesmo usuário** |
| Leitura de `auth.sessions` e `auth.mfa_amr_claims` | ✅ Como `postgres` (TLS conferido), em transação somente leitura. `sessions`: `id, user_id, created_at, aal (enum auth.aal_level), not_after (nulo no Free), refreshed_at (sem fuso), user_agent, ip, …`. `mfa_amr_claims`: `session_id, authentication_method, created_at`. **`service_role`, `authenticated` e `anon` não leem** | `private.sessao_valida` e `private.papel` são `security definer` com dono `postgres`. O limite de 8 h usa `sessions.created_at` |
| `signUp` direto com `@teste.local` | ❌ 400 `email_address_invalid` (validador de domínio do e-mail embutido) | Com o Send Email Hook ligado, o caminho deve passar antes do validador. **Confirmar no Dia 1** |
| CAPTCHA com a chave secreta | O Auth **pula** o CAPTCHA quando a credencial é de administrador (código-fonte + `/admin/*` aceitando `sb_secret_`) | O Turnstile no serviço é obrigatório. O CAPTCHA do Auth barra só as chamadas diretas com a chave publicável |
| `otp_length = 10` | Aceito (de 6 a 10) | Pode configurar |
| Send Email Hook em Postgres | `(event jsonb) returns jsonb`; GRANT de `usage` e `execute` para `supabase_auth_admin`; revoke de `authenticated`, `anon` e `public`; **sem** `security definer`; URI `pg-functions://postgres/<schema>/<função>`; limite de 2 s; o payload traz o código, então **não registrar nada** | Descartar com `return '{}'::jsonb`. Incluir na matriz de funções |

## Configuração do Auth: atual × alvo do `config push`

| Assunto | API (hoje) | `config.toml` | Alvo |
|---|---|---|---|
| Comprimento do código | `mailer_otp_length` = 8 | `[auth.email] otp_length` = 6 | 10 |
| Validade | `mailer_otp_exp` = 3600 | `otp_expiry` | 600 |
| Confirmação de e-mail | ligada (`mailer_autoconfirm` = false) | `enable_confirmations` = false | true |
| CAPTCHA | desligado (hcaptcha, sem segredo) | `[auth.captcha]` | turnstile, segredo por `env()` (chave de teste só no dev) |
| TOTP | ligado | `[auth.mfa.totp]` false/false | true/true |
| IP Address Forwarding | **ligado** | não existe no `config.toml` (CLI 2.119.0) | o push não mexe |
| Send Email Hook | desligado | `[auth.hook.send_email]` | só no dev |
| E-mails por hora (projeto) | `rate_limit_email_sent` = 2 | `[auth.rate_limit] email_sent` (a CLI só envia **com SMTP ligado**) | PATCH direto na Management API depois do hook: **confirmado sem SMTP em 25/10** (dev em 100/h) |
| Verify / sign-in e sign-up / token (por IP, a cada 5 min) | 30 / 30 / 150 | `token_verifications` / `sign_in_sign_ups` / `token_refresh` | 30 / 30 / 150 (revisar antes da mídia) |
| Senha | mínimo 6, sem requisitos | `minimum_password_length`, `password_requirements` | 8, `letters_digits` |
| Troca de senha segura | false | `secure_password_change` | true |
| Intervalo entre reenvios | 60 s | `max_frequency` = "1s" | "60s" |
| `site_url` / redirecionamentos | `http://localhost:3000` / vazio | `127.0.0.1` | decidir (o push sobrescreve) |
| Anônimo, passkey, web3 | desligados | — | false |

## Riscos

1. **Um `config push` com o `config.toml` de hoje desfaria configurações** (confirmação, TOTP, 6 dígitos, reenvio em 1 s). Alinhar o arquivo antes de qualquer push.
2. **O hook não tira o limite de 2 e-mails por hora**, que vale para o projeto inteiro e roda antes do hook. É preciso um PATCH direto em `rate_limit_email_sent`. **Confirmado em 25/10: a API aceita sem SMTP** (dev em 100/h).
3. **Relógio do Windows ~2 min atrasado**: sincronizar (Configurações → Hora e idioma → Data e hora → "Sincronizar agora"). Senão o TOTP da CLI falha.
4. **O verify TOTP apaga as sessões `aal1` do mesmo usuário**: na matriz de chamada direta, usar usuários diferentes para `aal1` e `aal2`.
5. **O hook só pode ficar no dev**: separar a configuração (seções `[remotes.<nome>]` ou arquivo só do dev), conferindo a sintaxe na CLI 2.119.0.
6. `auth.sessions.refreshed_at` é `timestamp` sem fuso.
