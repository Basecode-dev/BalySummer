# S-01 · Conta do participante | Frente A (Dia 2; banco pela Frente B) | Status: rascunho

Base: plano v3 §3.1, §3.2, §4, §5.1, §6 (itens 3, 4, 6, 10, 11, 12); v2.0 SEG-01 a SEG-04, SEG-07, SEG-09, AC-2, AC-3,
AC-9, AC-23, AC-27, LGPD-13 e LGPD-14; `specs/dia-0/spike-auth.md`; `specs/DECISOES-DIA-0.md` (R3, R5, S-01 e o §4,
versão simplificada, com os §4.4 e §4.5; prevalece sobre esta spec). Login só por e-mail + senha (CPF depois). Nomes de campo em
`snake_case`; o formato exato das entradas e saídas é o do `CONTRATO-TELAS.md` (§2.2 a §2.4 e §2.8; §4.3).

## Telas que servem (protótipo: função e linhas)
| Tela | Função · linhas | O que muda no sistema real (v2.0 A.2) |
|---|---|---|
| Criar conta | `viewCadastro` 1020–1076 (campos 1025–1040; validações 1045–1046 e 1060–1071; CAPTCHA 1038, 1054, 1070) | A demonstração (1024, 1055–1059) sai; a idade é conferida no servidor, no fuso de SP |
| Confirmar | `viewVerificar` 1078–1107 (erros 1100; reenviar 1085; sucesso 1105) | Código por **e-mail**, **10 dígitos**, campo único com colar; reenvio em 60 s; sem CAPTCHA (§4.3) |
| Entrar | `viewEntrar` 1108–1124 (aviso de bloqueio 1116) | Só e-mail (o rótulo "E-mail ou CPF", 1112, fica para depois); o alerta vai para o sino, não para o e-mail |
| Cabeçalho do app | `appShell` 1127–1143 (saldo 1135, sino 1136, iniciais 1137); "Olá" 1172 | Dados de `conta resumo` |
| Sino | `bindShell` 1144–1152 (abre e marca tudo como lido, 1150) | `avisos listar` + `avisos marcar-lidas --ate-id` |
| Meus dados | `viewPerfil` 1370–1402 (dados 1375; consentimentos 1378–1380; LGPD 1381–1383; sair 1388; marketing 1389; baixar 1390; excluir 1397–1401) | "Celular ✓" vira "E-mail confirmado há N dias". Baixar e excluir viram **pedido**, só registrado; o atendimento é comando de administração (`admin lgpd atender`, S6) |

## Comandos (CLI) e serviços (packages/core)
- **Todo serviço:** `Zod → Turnstile (🛡) → SessaoVerificada → limite → Auth/SQL → erro mapeado → Zod`. Contexto:
  `IpConfiavel` (só o adaptador cria; na CLI, sintético por persona), user-agent e aparelho. Auth pelo `authSessao`
  (chave secreta + `Sb-Forwarded-For` do `IpConfiavel`); nada em `user_metadata`. Senha pela entrada padrão ou pela
  persona de teste, nunca em argumento.
- **Contadores:** chave = HMAC (`SIGNALS_HMAC_KEY`, prefixo por uso) do e-mail canônico (minúsculas, sem `+sufixo`, sem
  pontos no Gmail) e/ou da faixa de IP (/24 no IPv4, /48 no IPv6). **Resposta idêntica e tempo mínimo de 1,0 s** em
  criar, reenviar, entrar e recuperar (pedido). No criar, a exceção declarada é `cpf_impedido` (R3): Turnstile e limites
  seguram a enumeração da lista (§4.3).
- 🛡 = Turnstile no serviço (`siteverify`) antes do Auth, que pula o próprio CAPTCHA com a chave secreta (Dia 0); chaves
  de teste da Cloudflare recusadas fora do `BalySummer`. **Só em criar, reenviar, entrar e recuperar (pedido).**
  `conta confirmar` e `conta redefinir-senha` não pedem: o código de 10 dígitos e os limites do Auth já protegem (§4.3).
- **E-mail dos códigos (S10):** na produção, o Auth envia pelo **Resend como SMTP próprio**, no domínio da Baly
  (configurado só com DNS; ajuste do Auth só pelo CI, D37). No dev, sem e-mail real: continua o hook que descarta, e o
  código sai só pelo atalho `generateLink` de `apps/cli/src/dev/`, nunca impresso.

| Comando · serviço | Entrada (Zod) | Saída | Regras |
|---|---|---|---|
| `conta criar` · `conta.criar` 🛡 | `nome` 3–120, ≥ 2 palavras · `cpf` 11 dígitos com DV (aceita máscara) · `nascimento` data válida, idade ≥ a idade mínima (parâmetro) no fuso de SP · `email` ≤ 254 · `celular` **opcional** (R5); se vier, 11 dígitos, DDD válido · `senha` 8–72, letras e números · `aceite_termos` `true` · `marketing` boolean · `turnstile` | `{ok, token_cadastro, destino}` **sempre igual** (fora `cpf_impedido`) | 120/min por faixa de IP (P-267, 08/11; eram 30/min por IP); 3/h e 5/dia por e-mail, nos contadores próprios do formulário, em sequência (S-30; antes, os mesmos do reenvio). CPF em `private.staff_impedidos` (HMAC; só funcionários da Baly) → `cpf_impedido` antes do Auth, nada gravado (R3). Com pendente para o e-mail, não chama o Auth. `signUp(email, senha)` → `signup_pending_save` com os dados cifrados (AES-256-GCM, AAD `cadastros_pendentes.dados:<user_id>`). `token_cadastro` = e-mail selado por 24 h; a CLI guarda |
| `conta confirmar` · `conta.confirmar` | `token_cadastro` ou `email` · `codigo` `^\d{10}$` | `{ok, primeiro_nome}`; sessão salva | Sem Turnstile. 5 erros por código (chave: e-mail + nº do envio) invalidam o código (`codigo_invalidado`). `verifyOtp(type:'signup')` → `signup_pending_get` → decifra → `create_profile`. CPF já confirmado (`cpf_indisponivel` do banco): apaga o usuário do Auth, avisa a conta dona no sino, devolve `cadastro_nao_concluido` |
| `conta reenviar-codigo` · `conta.reenviarCodigo` 🛡 | `token_cadastro` ou `email` · `turnstile` | `{ok}` sempre igual | 60 s entre envios, 3/h e 5/dia por e-mail (contados mesmo sem pendente). Só reenvia (`resend(type:'signup')`) se há pendente válido |
| `conta entrar` · `conta.entrar` 🛡 | `email` · `senha` 1–72 · `turnstile` | `{ok, primeiro_nome}`; sessão salva | 5 falhas em 15 min na chave e-mail + faixa → 15 min sem chamar o Auth (o contador vale também para e-mail inexistente). Teto por e-mail somando todas as faixas: 50 falhas/h → aviso no sino do titular (força bruta distribuída; não bloqueia). "E-mail não confirmado" e "sem perfil" (inclusive conta da equipe) = `credenciais_invalidas`, com `signOut`. Depois: `log_access_srv`; se ele falhar, a entrada é recusada (`tente_novamente`), com `signOut` (Marco Civil) |
| `conta recuperar` · `conta.pedirRecuperacao` 🛡 | `email` · `turnstile` | `{ok}` sempre igual | Mesmos contadores do reenvio (contados mesmo sem conta) |
| `conta redefinir-senha` · `conta.redefinirSenha` | `email` · `codigo` `^\d{10}$` · `senha` (regra do criar) | `{ok}` | Sem Turnstile. 5 erros invalidam o código. `verifyOtp(type:'recovery')` → `updateUser({password})` → `admin.signOut(jwt,'global')` → aviso "Senha alterada" no sino; a pessoa entra de novo. Serve também à equipe (sem sino; o TOTP continua exigido para o papel, S-02) |
| `conta sair` · `conta.sair` | sessão | `{ok}` | `auth.admin.signOut(jwt, 'global')` + apaga as sessões locais da conta |
| `conta perfil` · `conta.perfil` | `--marketing sim\|nao` (opcional) | `{nome, cpf:'***.456.789-**', nascimento, email, celular:'(11) 9****-4821' ou null, email_confirmado_em, marketing:{concedido, versao, em}}` | `profile_read`, decifra e mascara no servidor. Com `--marketing`, `consent_set` (a versão vem do banco) |
| `conta pedir-lgpd` (nome do contrato, §4.4; o `lgpd pedir` do §4.2 S6) · `conta.pedirLgpd` | `tipo` `acesso\|exclusao` · `confirmar` `true` (exclusão) | `{protocolo:'LGPD-000123', tipo, prazo_ate}` | **Só registra** o pedido. Pedido repetido do mesmo tipo com outro aberto devolve o **mesmo protocolo**, sem erro (não existe `pedido_ja_aberto`, §4.5); aviso "Pedido recebido" no sino só no 1º. A gestão vê a lista (`admin lgpd listar`). O atendimento (exportar ou anonimizar, `admin lgpd atender`) chega até 15 dias depois da abertura, dentro do prazo legal (S6) |
| `admin lgpd listar` · `admin.lgpdListar` | `cursor` opaco (opcional) · `limite` 1–200 (20), como a S-08 e o §1.2 do contrato | `{itens:[{protocolo, tipo, status, em, prazo_ate}], proximo_cursor}` | **Só gestão** (`private.papel`, S-02). Sem dado pessoal (nem nome, CPF ou e-mail), como propõe a L35 do contrato. Keyset por `id` decrescente: o serviço transforma o `proximo_antes_de` da função no cursor opaco |
| `conta resumo` · `conta.resumo` | sessão | `{primeiro_nome, iniciais, saldo, nao_lidas}` | Uma chamada: `account_summary` |
| `avisos listar` · `avisos.listar` | `cursor` opaco (opcional) · `limite` 1–50 (20) | `{itens:[{id, tipo, titulo, texto, lida, em}], proximo_cursor, nao_lidas}` | Keyset por `id` decrescente |
| `avisos marcar-lidas` · `avisos.marcarLidas` | `ate_id` inteiro > 0 (opcional) | `{marcadas}` | Só até o último aviso visto |
| `job limpar-pendentes` · `conta.limparPendentes` | `--ensaiar` | `{apagados}` | Pendente vencido → `admin.deleteUser`. Poupa quem tem perfil, papel ou convite aberto (AC-27) |

## Funções SQL
Todas `security definer`, `search_path = ''`, EXECUTE **só para `service_role`**. Recusa que deixa rastro volta como `{ok:false, motivo}`.
**Funções sem sessão** (cadastro pendente, contadores, bloqueio e a conferência do CPF impedido): exceção declarada da
D34. Só `service_role`, cada uma com as conferências da tabela, e listadas na matriz do `000_invariantes`.

| Função / objeto | Migração | O que o banco confere |
|---|---|---|
| `private.sessao_valida(uid, sid)` (definida na S-02) | 1 `d34_infra` | Em toda função com `p_session_id`: a sessão existe em `auth.sessions` e é do `uid` (para a equipe, também ≤ 8 h) |
| tabela `private.cadastros_pendentes` | 1 | `user_id` único; `email_hash`; `cpf_hash` **sem** unicidade (dois pendentes podem ter o mesmo CPF); `dados_enc`; versões aceitas; `envios`; `expira_em = now() + 24 h`. RLS sem política |
| `signup_pending_save(p_user_id, p_email_hash, p_cpf_hash, p_dados_enc, p_nascimento, p_marketing, p_ip_hash, p_device_hash)` | 1 | **Sem sessão** (ela ainda não existe): o usuário existe no Auth, não está confirmado e foi criado há < 5 min; não há pendente dele (nunca sobrescreve); idade ≥ a idade mínima no fuso de SP (`p_nascimento` não é gravado em claro); grava as versões vigentes lidas de `settings` |
| `signup_pending_status(p_email_hash)` | 1 | Sem sessão: diz se há pendente válido (para o reenvio). Não devolve dado pessoal |
| conferência do CPF impedido (nome pela Frente B) | 1 | Sem sessão: diz só se o `cpf_hash` está em `private.staff_impedidos`; não grava nada (R3) |
| `signup_pending_get(p_user_id, p_session_id)` | 1 | Sessão; e-mail confirmado; pendente não vencido → `dados_enc`, `cpf_hash` |
| `create_profile(p_user_id, p_session_id, p_nome, p_cpf_hash, p_cpf_enc, p_nascimento, p_telefone_enc, p_uf)` | 1 | Sessão. `p_cpf_hash` igual ao do pendente; idade de novo; `uid` e CPF fora de `admin_roles`; CPF fora de `private.staff_impedidos` (`cpf_impedido`). `p_telefone_enc` e `p_uf` nulos sem celular (R5). CPF único: `unique_violation` → `cpf_indisponivel`, sem exceção. Grava `profiles` (origem `teste` no dev), `consents` com as versões do pendente e `private.devices`; apaga o pendente; `private.audit(p_actor => uid, 'conta_criada')` sem dado pessoal |
| `signup_pending_expired(p_limite)` | 1 | Apaga e devolve até N pendentes vencidos, mais os usuários do Auth sem perfil, sem papel e sem convite há > 24 h |
| `rate_hit_srv(p_chave, p_limite, p_janela)` | 1 | Chave já em HMAC (`^[a-z_]+:[0-9a-f]{64}$`); janela diária com origem no fuso de SP; limpeza por job (AC-23) |
| `login_check_srv(p_chave)` · `login_fail_srv(p_chave)` | 1 | A consulta não conta. A falha conta; a 5ª em 15 min bloqueia por 15 min (`{bloqueado, ate}`) |
| `log_access_srv(p_user_id, p_session_id, p_ip_enc, p_ip_hash, p_rota, p_ua_hash, p_device_hash)` | 1 | Sessão; uma linha por usuário + IP + hora (AC-3); grava o aparelho em `private.devices` (ou `staff_devices`, S-02). **DROP** de `log_access` |
| `profile_read(p_user_id, p_session_id)` | 1 | Sessão → `nome`, `cpf_enc`, `nascimento`, `telefone_enc` (pode ser nulo), `email_confirmed_at`, último consentimento de marketing |
| `consent_set(p_user_id, p_session_id, p_concedido, p_ip_hash)` | 1 | Sessão; só `marketing`; versão vigente de `settings`; igual ao último → não grava; 20/dia |
| `lgpd_request_create(p_user_id, p_session_id, p_tipo)` | 1 | Sessão; `tipo` ∈ `acesso`, `exclusao` (amplia o CHECK); um pendente por tipo (devolve o existente, com o mesmo protocolo, sem erro); 3/dia; aviso + auditoria. Só registra (S6) |
| `lgpd_requests_list(p_actor, p_session_id, p_antes_de, p_limite)` | 1 | `private.papel(…, 'gestao')`; `p_limite` de 1 a 200 (padrão 20; decisão do coordenador em 25/10, P-022, como a S-08); devolve protocolo, tipo, status, data e prazo, sem dado pessoal, e `proximo_antes_de` |
| `account_summary(p_user_id, p_session_id)` | 1 | Sessão → nome, `balances.saldo` (0 sem linha), não lidas (`notifications_nao_lidas_idx`) |
| `notifications_list(p_user_id, p_session_id, p_antes_de, p_limite)` | 1 | Sessão; `p_limite ≤ 50`; só do `p_user_id` |
| `mark_notifications_read(p_user_id, p_session_id, p_ate_id)` | 1 | Sessão; só do `p_user_id` e `id ≤ p_ate_id`. **DROP** da versão sem argumentos |

**Parâmetros novos em `settings` (migração 1; nomes pela Frente B, §4.3):** idade mínima (número, 18, de 18 a 21) e as
versões vigentes do regulamento, da privacidade e do marketing (texto).

As funções de perfil, consentimento, LGPD, resumo e avisos ficam na **migração 1**, não na 5: a frente A as usa no
Dia 2 (decidido).

**Celular opcional (R5, migração 1, expandir):** `profiles.telefone_enc` aceita nulo (sai do CHECK
`profiles_dados_completos`; o CHECK do formato vale só quando há valor). Sem celular, `uf` fica nula.

## Do cliente vem só / Nunca vem do cliente
- **Vem só:** nome, CPF, nascimento, e-mail, celular (opcional), senha, aceite, opção de marketing, código de 10 dígitos, token do
  Turnstile, `token_cadastro`, `cursor`, `ate_id`, tipo do pedido LGPD. IP, user-agent e aparelho chegam pelo adaptador, nunca pelo corpo.
- **Nunca vem:** `user_id` e `session_id` (do `getClaims()` verificado → `SessaoVerificada`); `cpf_hash`, cifras e HMACs
  (feitos no servidor); UF (derivada do DDD; nula sem celular); versão do consentimento; origem; status, saldo e não lidas; expiração do
  pendente; protocolo LGPD. O código do e-mail nunca aparece numa resposta.
- **Nunca sai para o participante** (§4.4 e §4.5): score, sinais, a situação da conta (sinalizada ou bloqueada) nem
  o código `conta_sinalizada`. Recusa por situação da conta é sempre `conta_restrita`, com texto neutro.

## Erros (código estável → mensagem)
Códigos e textos do contrato (`CONTRATO-TELAS.md` §1.3 e §1.4), com os acréscimos e remoções dos §4.3 a §4.5; onde
divergirem, vale o contrato. **novo** = texto ainda a aprovar. `pedido_ja_aberto` não é usado (§4.5).

| Código | Mensagem (protótipo, contrato ou **novo**) |
|---|---|
| `entrada_invalida` | Por campo (`campos`), do protótipo: `nome_invalido` "Informe nome e sobrenome." · `cpf_invalido` "CPF inválido. Confira os números." · `nascimento_invalido` "Data inválida." · `menor_de_idade` "A campanha é para maiores de {idade} anos." (nada é gravado) · `email_invalido` "E-mail inválido." · `celular_invalido` "Celular inválido." (só quando vier) · `senha_fraca` "Use 8+ caracteres com letras e números." · `aceite_obrigatorio` "Aceite o regulamento e a política de privacidade para continuar." |
| `captcha_invalido` | "Aguarde a verificação anti-robô." (criar, reenviar, entrar e recuperar: token ausente ou recusado pelo `siteverify`) |
| `cpf_impedido` | **novo**: "Este CPF não pode participar da campanha, conforme o regulamento." (R3; texto neutro, sem citar funcionário) |
| `codigo_incompleto` · `codigo_incorreto` | "Digite os 10 números do código." · "Código incorreto." |
| `codigo_expirado` · `codigo_invalidado` · `cadastro_expirado` | "O código expirou. Peça um novo." (vencido) · "Muitas tentativas erradas. Peça um novo código." (5 erros) · "Seu cadastro expirou. Comece de novo." (pendente vencido) |
| `aguarde_reenvio` · `limite_reenvios` | "Reenviar em {s}s" · "Você pediu muitos códigos. Tente de novo mais tarde." (S-30: a tela diz "Tente de novo em h:mm:ss.") |
| `cadastro_nao_concluido` | **novo**: "Não foi possível concluir o cadastro com esses dados. Fale com o suporte." |
| `credenciais_invalidas` | "E-mail ou senha incorretos." |
| `acesso_bloqueado` | "Após 5 tentativas erradas, o acesso fica bloqueado por 15 minutos." |
| `limite_excedido` · `tente_novamente` | "Muitas tentativas. Tente de novo em alguns minutos." · "Tente novamente em instantes." (falha do registro de acesso) |
| `sessao_encerrada` · `sem_permissao` | "Sua sessão terminou. Entre de novo." (sessão encerrada, alheia ou vencida) · "Seu acesso não permite esta ação." (conta sem perfil, como a da equipe) |
| `servico_pausado` · `erro_interno` | "Estamos com instabilidade. Tente de novo em alguns minutos." · "Algo deu errado. Tente de novo." (nunca repassa `message`, `details` nem `hint`) |

**Sucessos do protótipo:** "Conta criada! Bem-vindo, {nome}." (1105) · "Você saiu da sua conta." (1388) · "Consentimento registrado com data e hora." e "Pronto, você não receberá mais novidades." (1389).

## Aceite (testes escritos antes do código; cada um falharia sem a regra)
**Roteiro/CLI**
- **S01-01** `roteiro 1`: criar → confirmar → entrar → resumo (saldo 0) → sair. Prova o fluxo feliz.
- **S01-02** Enumeração no cadastro: e-mail novo, já confirmado, com pendente, e CPF já confirmado → mesma saída `--json` (fora o token) e p95 com diferença < 50 ms em 20 rodadas (SEG-02).
- **S01-03** Sequestro de CPF: B cadastra o CPF de A (já confirmado) → `cadastro_nao_concluido` na confirmação, usuário de B apagado do Auth, aviso no sino de A. Prova que o CPF não troca de dono.
- **S01-04** Corrida: 2 pendentes com o mesmo CPF confirmados ao mesmo tempo (20 rodadas) → 1 perfil (§6 item 12).
- **S01-05** 18 anos amanhã, no fuso de SP → `entrada_invalida` (campo `menor_de_idade`); nenhum usuário no Auth, nenhum pendente (LGPD-14).
- **S01-06** Reenvio: o 2º em < 60 s → `aguarde_reenvio`; o 4º reenvio na hora → `limite_reenvios`; e-mail sem cadastro recebe as mesmas respostas (SEG-04, sem enumeração). Desde a S-30 (03/12), o 1º código, do formulário, conta à parte; os tetos do reenvio não mudam.
- **S01-07** Força bruta no código: 5 errados → o 6º, mesmo certo, dá `codigo_invalidado`; reenviar libera.
- **S01-08** Força bruta no login: 5 senhas erradas da mesma /24 → `acesso_bloqueado`, inclusive com a senha certa e sem chamar o Auth. De outra /24, a senha certa entra (o bloqueio não vira DoS). E-mail inexistente bloqueia igual.
- **S01-09** Recuperar: e-mail inexistente = mesma resposta; `conta redefinir-senha` com o código certo e senha nova → sessões antigas `sessao_encerrada` e senha antiga recusada.
- **S01-10** Sessão encerrada: depois de `conta sair`, o access token antigo (ainda no `exp`) em `conta resumo` → `sessao_encerrada`. Prova a sessão conferida no banco.
- **S01-11** Máscara: `conta perfil` (legível e `--json`) sem CPF completo, celular completo, cifra, hash, segredo, código nem a situação da conta (varredura da saída).
- **S01-12** Marketing: ligar e desligar → 2 linhas em `consents` com a versão de `settings`; repetir o valor não grava.
- **S01-13** LGPD: `conta pedir-lgpd --tipo exclusao` duas vezes → mesmo protocolo, sem erro, 1 aviso, auditoria sem dado pessoal; nada é exportado nem anonimizado (S6).
- **S01-14** Avisos: 45 avisos → páginas de 20 + 20 + 5, sem repetição; `marcar-lidas --ate-id` não marca o aviso que chegou depois.
- **S01-15** Turnstile (§4.3): sem token em criar, reenviar, entrar e recuperar (pedido) → `captcha_invalido`, sem nenhuma chamada ao Auth. `conta confirmar` e `conta redefinir-senha` sem token seguem normalmente.
- **S01-16** `job limpar-pendentes`: pendente vencido → usuário apagado do Auth; conta da equipe e convite aberto ficam.
- **S01-17** CPF impedido: CPF de `private.staff_impedidos` (seed de teste) → `cpf_impedido` no `conta criar`; nenhum usuário no Auth, nenhum pendente (R3). A mensagem não cita funcionário.
- **S01-18** Força bruta distribuída: 50 falhas de login na mesma hora para um e-mail, de 10 faixas → aviso no sino do titular; com 49, nenhum.
- **S01-19** Sem celular: criar e confirmar sem `celular` → perfil com `telefone_enc` e `uf` nulos; `conta perfil` devolve `celular: null` (R5).
- **S01-20** `admin lgpd listar`: a gestão (`aal2`) vê o pedido do S01-13 com protocolo, tipo, status e prazo, sem nome, CPF nem e-mail; participante, auditor, logística e leitura → `sem_permissao`.

**API direta** (`fetch` no `BalySummer`)
- **S01-A1** `/auth/v1/signup`, `/recover`, `/resend` e `/token?grant_type=password` sem `captcha_token`, com a chave publicável → recusados (SEG-01).
- **S01-A2** 31º `/auth/v1/verify` do mesmo IP em 5 min → 429 (AC-2).
- **S01-A3** Matriz de chamada direta: com os JWTs de 2 participantes, cada função desta spec em `/rest/v1/rpc/*` → recusada (42501); `log_access` e `mark_notifications_read()` antigas → inexistentes (D34).
- **S01-A4** JWT de A não lê `profiles`, `consents`, `notifications` nem `lgpd_requests` de B; `cadastros_pendentes` fora da API.
- **S01-A5** `/auth/v1/signup` direto para e-mail com pendente → não troca a senha nem o pendente (**não confirmado**; testar no Dia 1).
- **S01-A6** JWT HS256 forjado (segredo qualquer, `sub` de A) → 401 em `/rest/v1` e `/auth/v1/user`.

**pgTAP**
- **S01-P1** Matriz do `000_invariantes`: as funções da S-01 com `security definer`, `search_path = ''`, EXECUTE só para `service_role`; nenhuma usa `auth.uid()` ou `auth.jwt()`; as funções sem sessão aparecem como exceção declarada da D34.
- **S01-P2** `sessao_valida` com `tests.sessao()`: o par certo passa; `sid` de outro usuário ou sessão apagada → recusa.
- **S01-P3** `create_profile` recusa sem exceção: CPF repetido (`cpf_indisponivel`), pendente vencido, 18 anos menos 1 dia no fuso de SP (`inelegivel`), `uid` com papel, `cpf_hash` diferente do pendente, CPF em `private.staff_impedidos` (`cpf_impedido`).
- **S01-P4** `create_profile` feliz: perfil, consentimentos com as versões do pendente, pendente apagado, auditoria com ator e `dados` sem CPF nem e-mail.
- **S01-P5** `signup_pending_save` recusa usuário confirmado, criado há > 5 min ou que já tem pendente (sem sobrescrever).
- **S01-P6** `rate_hit_srv`: a janela diária vira à 0 h de SP (03:00 UTC); chave fora do formato HMAC → erro.
- **S01-P7** `login_fail_srv`: a 5ª falha bloqueia; bloqueio com `ate` no passado libera.
- **S01-P8** `log_access_srv`: 2 chamadas na mesma hora e IP → 1 linha; grava `private.devices`.
- **S01-P9** `consent_set`, `lgpd_request_create`, `account_summary`, `notifications_list` e `mark_notifications_read`: as regras da tabela, e cada uma recusa sessão alheia. A listagem dos pedidos LGPD recusa quem não tem papel de gestão.
- **S01-P10** `signup_pending_expired` nunca devolve usuário com perfil, papel ou convite aberto.

**Vitest**
- **S01-V1** Zod: CPF (DV, dígitos repetidos), nascimento no fuso de SP (18 anos hoje passa, amanhã não), DDD, senha, e-mail canônico.
- **S01-V2** `conta.criar`: o mesmo formato de resposta e ≥ 1,0 s nos 4 casos (relógio falso).
- **S01-V3** Turnstile: sem token → `captcha_invalido`, sem chamar o Auth; chave de teste fora do dev → `erro_interno`.
- **S01-V4** `IpConfiavel` só nasce no adaptador (tipo marcado); `X-Forwarded-For` na entrada não muda a chave; /24 e /48.
- **S01-V5** Cifra: `dados_enc` e `cpf_enc` não contêm o CPF; trocar o AAD faz a decifração falhar (§6 item 10).
- **S01-V6** Máscaras de CPF e celular; `token_cadastro` adulterado ou vencido → `codigo_incorreto`.
- **S01-V7** Nenhum `message`, `details` ou `hint` do Supabase sai do serviço; todo erro tem código desta tabela.
- **S01-V8** Lint: `generateLink` proibido em `packages/core`; `dbAdmin` só em módulo de servidor.
- **S01-V9** `log_access_srv` falhando (dublê) → `conta entrar` recusada com `tente_novamente` e sessão encerrada (registro de acesso, Marco Civil).

## Pode cair se atrasar · Fora do escopo · Perguntas abertas
- **Pode cair:** aviso de bloqueio no sino; agendamento do job (o comando fica); `--ate-id`; medição de p95 do S01-02
  (o tempo mínimo fica). **Nunca** caem testes nem itens do §6.
- **Fora do escopo:** login por CPF; troca de senha ou de e-mail logado; atendimento dos pedidos LGPD (exportar e
  anonimizar: `admin lgpd atender`, entregue até 15 dias depois da abertura, S6); `nascimento_enc`; e-mail real na
  semana (Resend só na produção, S10); cookies `HttpOnly`; reautenticação no resgate (S-07); Serpro.
- **Dependem do Dia 1:** `signUp` com `@teste.local` deu `email_address_invalid` sem o hook (`spike-auth.md`); o
  S01-A5; o `config.toml` alinhado antes de qualquer `config push`; o hook de e-mail **não** tira o limite de 2
  e-mails/hora do projeto, que exige PATCH em `rate_limit_email_sent` (não confirmado sem SMTP).
- **Decidido** (`DECISOES-DIA-0.md`, 24/10):
  1. Perfil, consentimento, pedido LGPD, resumo e avisos entram na **migração 1**.
  2. CPF já confirmado na hora de confirmar: `cadastro_nao_concluido`, o usuário do Auth é apagado e o dono do CPF recebe aviso no sino.
  3. Funções sem sessão (cadastro pendente, contadores, bloqueio): exceção declarada da D34, só `service_role`, listadas na matriz do `000_invariantes`.
  4. Teto por e-mail somando todas as faixas de IP: 50 falhas/h → aviso no sino do titular.
  5. Pedido LGPD: `acesso` e `exclusao`, só registrados, por `conta pedir-lgpd`; pedido repetido devolve o mesmo protocolo, sem erro (sai `pedido_ja_aberto`). A gestão tem `admin lgpd listar` na abertura; `admin lgpd atender` (exportar ou anonimizar) chega até 15 dias depois da abertura (§4.2 S6, §4.4, §4.5).
  6. Celular **opcional** (R5). CPF impedido (só funcionários da Baly) recusado já no cadastro, com `cpf_impedido` e texto neutro (R3, §4.3). Códigos de erro do contrato.
  7. Turnstile só em criar, reenviar, entrar e recuperar (pedido); não em confirmar nem na redefinição de senha (§4.3).
  8. E-mail dos códigos pelo Resend como SMTP do Auth na produção; no dev, o hook que descarta e o `generateLink` (§4.2 S10).
  9. O participante nunca vê score, sinais nem sinalização, e nunca recebe `conta_sinalizada`: recusa por situação da conta é `conta_restrita` (§4.4, §4.5).
- **Perguntas ao responsável:** nenhuma aberta (textos **novo** na revisão das specs).
