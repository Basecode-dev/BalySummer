# S-02 · Equipe e MFA | Frente A (Dia 3; banco pela Frente B) | Status: rascunho

Base: plano v3 §3.3 (acesso da equipe e regras da moderação), §5.1, §6 (itens 3 e 9), §13 (decisões 11 a 14); v2.0
AC-8, AC-9, AC-10, AC-33, SEG-08, §6.4, §8.5, A.6; `specs/dia-0/spike-auth.md`. **Decisões de 24/10**
(`specs/DECISOES-DIA-0.md` com o §4, versão simplificada, e os §4.4 e §4.5, que prevalecem sobre esta spec): auditores num só nível (R1;
`auditor_senior` sai na migração 1); todo auditor edita prêmios e pontos (R2); o endereço da equipe não é coletado (R4);
a gestão não audita; uma conta por pessoa (convite com CPF, senha própria, TOTP no próprio celular); sessão da equipe de
no máximo 8 h, conferida no banco por `auth.sessions.created_at`. Nomes de campo em `snake_case`; o formato exato das
entradas e saídas é o do `CONTRATO-TELAS.md` (§2.9 e §2.16; §4.3).

## Telas que servem (protótipo: função e linhas)
| Tela | Função · linhas | Observação |
|---|---|---|
| Moldura do painel | `admShell` 1405–1412 (menu 1407; "Ana Ribeiro · Moderadora · MFA ativo", 1410) | `admin eu` dá nome, papel, MFA e as áreas do menu |
| Auditoria (autor) | `viewAud` 1528–1532; exemplos 833–839 ("Ana (moderação)", "Carla (gestão)") | O autor sai de `admin_roles.nome` |
| Moderação | `viewMod` 1460–1503 (fila 1461 e 1468) | Fila cega: uma fila só, por risco e antiguidade, "Próximo cupom" e "Abrir por protocolo" com motivo (S4); nunca entrega cupom de conta ligada ao auditor |
| Entrar no painel, convite, TOTP | **Não existem no protótipo** | Textos propostos no padrão de `viewEntrar` (1108–1124); telas no front (S12) |

## Papéis (fonte única; S-06 a S-08 seguem esta tabela)
| Área | auditor | logística | gestão | leitura |
|---|:-:|:-:|:-:|:-:|
| Moderação (`moderacao …`) | ✓ | | **não** | |
| Catálogo e prêmios (`produtos pontos/ativar/desativar`, `premios …`, `estoque ajustar`), com histórico, auditoria e alerta à gestão (R2) | ✓ | | ✓ | |
| `estoque listar` | ✓ | ✓ | ✓ | |
| `estoque repor` · `logistica listar` | | ✓ | ✓ | |
| Logística (`logistica …`): conferência do resgate (passagem `solicitado` → `aprovado`, vendo os cupons aprovados do participante), avançar e cancelar com motivo (S8) | | ✓ | | |
| `participante sinalizar --protocolo <cupom ou resgate> --motivo <10 a 200 caracteres>` (S8, §4.4; comando na S-07) | | | ✓ | |
| `admin lgpd listar` (S-01) · `admin lgpd atender`, até 15 dias depois da abertura (S6, §4.4) | | | ✓ | |
| `admin painel` · `auditoria listar` | | | ✓ · ✓ | ✓ · |
| `admin convidar` · `admin papel` | | | ✓ | |
| `admin eu` · `admin mfa` | ✓ | ✓ | ✓ | ✓ |

Sem hierarquia: `private.papel` compara com a lista exata de papéis da ação; a gestão não herda o auditor (AC-33).
Sem auditor sênior (R1): o que era exclusivo do sênior vale para qualquer auditor, com motivo registrado (S-06).

## Comandos (CLI) e serviços (packages/core)
- **Sessão:** a `SessaoEquipe {userId, sessionId, criadaEm}` (tipo marcado) só nasce de `getClaims()` com `aal2`; fica em
  `%LOCALAPPDATA%\baly-cli\sessoes\<frente>\` só para contas de teste (plano §1; a equipe real não existe aqui, D37). Toda
  função confere de novo no banco (`private.papel`). Contexto como na S-01; uma persona por processo (cada entrada
  derruba as outras sessões da conta). 🛡 = Turnstile no serviço: aqui, só no 1º passo do `admin entrar` (§4.3).
- **E-mail do convite:** no dev, o código sai só por `apps/cli/src/dev/` (`generateLink` tipo `invite`), nunca impresso;
  na produção, pelo SMTP do Auth (Resend, S10), como os códigos da S-01.
- **Recuperação:** a equipe recupera a senha por `conta recuperar` e `conta redefinir-senha` (S-01); o TOTP continua
  exigido para o papel valer.

| Comando · serviço | Entrada (Zod) | Saída | Regras |
|---|---|---|---|
| `admin entrar`, 1º passo · `equipe.entrar` 🛡 | `email` · `senha` 1–72 · `turnstile` | `{proximo: totp\|cadastrar_totp}`; sessão `aal1` salva, que só serve ao 2º passo, ao `admin mfa` e ao `admin eu` | Bloqueio da S-01 com chave própria (`admin:`). `signInWithPassword` → papel não revogado. **Resposta única** (§4.3): e-mail inexistente, senha errada, conta sem papel (de participante) ou revogada → `credenciais_invalidas`, no mesmo formato e com o tempo mínimo da S-01, com `signOut` da sessão criada; todas contam no bloqueio. Não há `sem_acesso_painel` nem `senha_incorreta` na entrada |
| `admin entrar`, 2º passo · `equipe.entrarTotp` | `totp` `^\d{6}$` + sessão `aal1` do 1º passo | `{sessao_expira_em}`; sessão `aal2` salva | `mfa.challengeAndVerify` (`aal2`; o Auth já apaga as outras sessões `aal1`) → `signOut('others')` → `log_access_srv` (grava `staff_devices`; se falhar, `tente_novamente` e a sessão é encerrada). TOTP errado → `totp_incorreto`; 10 falhas/h por conta → 1 h de `limite_excedido` e alerta "10 falhas de TOTP". Chamada direta ao Auth: vale o limite dele (15 TOTP/min por IP, não ajustável), aceito; sem hook (só no plano Team). Na CLI, `admin entrar` faz os dois passos |
| `admin eu` · `equipe.eu` | sessão | `{nome, papel, mfa:{fatores, aal, totp_em}, sessao:{criada_em, expira_em}, areas[]}` | `staff_me`. Com `aal1`: `areas: []` e "MFA pendente" |
| `admin convidar` · `equipe.convidar` | `email` · `cpf` com DV · `nome` 3–120 · `papel` `auditor\|logistica\|gestao\|leitura` (sem endereço, R4) | `{email, papel, expira_em}` | Só gestão; 10/h por gestor. `staff_invite_check` (`ja_na_equipe`, `cpf_ja_na_equipe`, `cpf_participante`, `email_indisponivel`) → `auth.admin.inviteUserByEmail` → `staff_invite`; se esta falhar, apaga o usuário do Auth. O convite vale 24 h; o código, 10 min (`otp_expiry`). Reenviar = convidar de novo |
| `admin ativar` · `equipe.ativar` | `email` · `codigo` 10 dígitos · `senha` (regra da S-01) | `{ok, proximo:'cadastrar_totp'}`; sessão `aal1` salva | Sem Turnstile, como `conta confirmar` (§4.3). `verifyOtp(type:'invite')` → `updateUser({password})`. Convite vencido → `convite_invalido`; código errado → `codigo_incorreto`. Sem TOTP, o papel não vale |
| `admin mfa` · `equipe.cadastrarTotp` | `acao` `iniciar` (`nome_fator` 1–40) ou `confirmar` (`fator_id` · `codigo` `^\d{6}$`) | iniciar: `{fator_id, qr_svg}`, uma vez; confirmar: `{mfa_ativo: true}` | `iniciar`: `mfa.enroll({factorType:'totp', friendlyName})`; o servidor devolve o SVG que o Auth já gera (`totp.qr_code`) e a tela só exibe, sem pacote gerador de QR (§4.3). `confirmar`: `mfa.challengeAndVerify` → `staff_activate`. Na semana, **1 TOTP por pessoa**: com um fator verificado, `iniciar` → `fator_ja_cadastrado`; o 2º fator (reserva) e o reset pela gestão vêm antes do piloto. **Na CLI, só conta de teste no `BalySummer`** (`admin_roles.origem = 'teste'`; senão `ambiente_nao_permitido`, código só da CLI de desenvolvimento): o segredo do `enroll` vai direto ao módulo `apps/cli/src/dev/` (guardado fora do repositório, junto da persona), o código sai de RFC 6238 com `node:crypto`, e nem o segredo nem o SVG são impressos; se a confirmação falhar, `mfa.unenroll` |
| `admin papel` · `equipe.definirPapel` | `email` ou `usuario_id` · `papel` `auditor\|logistica\|gestao\|leitura\|nenhum` | `{nome, antes, depois}` | Só gestão. `proprio_papel` e `ultimo_gestor`. `nenhum` revoga (`revogado_em`) e vale na hora, porque `private.papel` lê `admin_roles` |

## Funções SQL
| Função / objeto | Migração | Quem executa | O que o banco confere |
|---|---|---|---|
| `private.sessao_valida(p_uid, p_sid)` | 1 `d34_infra` | só outras funções (dono `postgres`) | Em `auth.sessions`: `id = p_sid`, `user_id = p_uid`, `not_after` vazio ou futuro. Se `p_uid` está em `admin_roles`, também `created_at > now() - 8 h` (o *time-box* do Auth é só do Pro) |
| `private.papel(p_uid, p_sid, variadic p_papeis text[])` | 1 | `authenticated` (RLS) e funções | Do mais barato ao mais caro: `admin_roles` com `papel = any(p_papeis)`, `ativado_em` preenchido e `revogado_em` vazio → `sessao_valida` → `auth.sessions.aal = 'aal2'` → `auth.mfa_amr_claims` da sessão com `totp` há < 8 h → fator `totp` `verified`. Substitui `has_role` (**DROP**, depois de trocar as 5 políticas que o usam). Na RLS: `(select private.papel((select auth.uid()), (select (auth.jwt()->>'session_id')::uuid), 'gestao'))` |
| `private.audit(p_actor uuid not null, …)` | 1 | funções | Ator obrigatório; a assinatura antiga sai (**DROP**) |
| `admin_roles` (alterada) | 1 | — | Ganha `nome`, `cpf_hash` (único entre não revogados: uma conta por pessoa), `origem` (`app`/`teste`), `convite_expira_em`, `ativado_em`, `revogado_em`. Sem endereço (R4). CHECK do papel: `auditor`, `logistica`, `gestao`, `leitura` (`auditor_senior` vira `auditor` antes, R1). GRANT de coluna **sem** `cpf_hash` |
| `private.staff_impedidos` | 1 | ninguém pela API | `cpf_hash` (PK), `origem`, `incluido_por`, `incluido_em`. **Só funcionários da Baly** (R3; agência e BPO não entram, §4.3), lista fornecida pela Baly; o cadastro com CPF da lista é recusado (`cpf_impedido`, S-01). Na semana, só dados de teste (seed e pgTAP) |
| `private.staff_devices` | 1 | `log_access_srv` | `(device_hash, user_id)`, `first_seen`, `last_seen` |
| `tests.sessao(uid, aal, criada_ha, totp)` | 1 | pgTAP | Cria a sessão, o `amr` e o fator de teste |
| `staff_invite_check(p_actor, p_session_id, p_email, p_cpf_hash)` · `staff_invite(p_actor, p_session_id, p_user_id, p_nome, p_papel, p_cpf_hash)` | 3 `moderacao_v2` | `service_role` | `papel('gestao')`. E-mail de conta da equipe → `ja_na_equipe`. CPF na equipe ativa, com outra conta → `cpf_ja_na_equipe`; CPF em `profiles` → `cpf_participante`; e-mail de participante com outro CPF → `email_indisponivel` (§4.4). `staff_invite`: usuário novo, fora de `profiles` e de `admin_roles`. 10/h por gestor. Auditoria + alerta "papel novo" |
| `staff_activate(p_user_id, p_session_id)` | 3 | `service_role` | `sessao_valida`; papel não revogado; a 1ª ativação só com convite não vencido; `aal2` + `totp` no `amr` + fator verificado → `ativado_em`. Alerta "fator novo" |
| `set_staff_role(p_actor, p_session_id, p_alvo, p_papel)` | 3 | `service_role` | `papel('gestao')`; alvo ≠ ator (`proprio_papel`); trava as linhas da gestão (`for update`, em ordem de `user_id`) e nunca deixa zero gestão ativa (`ultimo_gestor`). Auditoria (antes e depois); alerta "papel novo" quando dá papel (a revogação só vai para a auditoria) |
| `staff_me(p_user_id, p_session_id)` | 3 | `service_role` | `sessao_valida` → nome, papel, `ativado_em`, `aal`, nº de fatores, hora do TOTP, início e fim da sessão, `papel_valido` |
| `private.conta_impedida(p_participante)` · `private.conta_ligada(p_auditor, p_participante)` | 3 | funções da moderação (S-06) | Definições abaixo; índice em toda coluna usada |

**Alertas à gestão** (§4.4 e §4.5): tipos da tabela de alertas da S-08 (linha do `audit_log` com `alerta = true`,
gravada por `private.alertar_gestao`; o código de cada ação entra na lista da S-08). Esta spec gera: **convite criado**
(`staff_invite`, ação `convite_criado`), **papel novo ou removido** (`set_staff_role`, `papel_alterado`), **fator novo**
(`staff_activate`, `fator_cadastrado`) e **10 falhas de TOTP** em 1 h (`totp_falhas`). Os
alertas de prêmios, pontos, estoque e resgate são das S-07 e S-08; o painel (S-08) lista. Conta da equipe não tem
`profiles` nem sino. Na semana, **duas contas de gestão de teste**; na produção, a Baly precisa de **pelo menos 2
pessoas com papel de gestão**, para os alertas serem vistos por outra pessoa.

## Conta impedida, conta ligada e conflito de interesse
**Conta impedida** (o regulamento veda a participação): o `cpf_hash` do perfil está em `private.staff_impedidos`
(funcionários da Baly, R3) ou em `admin_roles.cpf_hash` (inclusive revogados).

**Conta ligada ao auditor A** (§4.3): `conta_ligada` devolve o 1º motivo achado, ou nulo. IP **não** liga contas
(CGNAT). O endereço liga só participantes entre si (`endereco`, rede de contas no resgate; S-06 e S-07), nunca a
equipe (R4). A ligação não pune ninguém: só tira o cupom das mãos daquele auditor.

| Motivo | Regra (dados do banco) |
|---|---|
| `mesmo_cpf` | `profiles(P).cpf_hash = admin_roles(A).cpf_hash`: a própria pessoa, com outra conta |
| `aparelho` | Um `device_hash` de `private.staff_devices(A)` aparece em `private.devices(P)`, ou em `receipts.device_hash` / `receipt_photos.device_hash` de P, em qualquer data da campanha |

**Regras de conflito** (no banco; a S-06 implementa):
1. Ninguém reserva, abre, vê foto nem decide cupom de conta ligada a si: `moderacao proximo` pula; `abrir`, `ver` e
   `decidir` → `conflito_interesse`. A recusa vai para a auditoria com o motivo; o auditor não vê qual foi.
2. Conta impedida: o cupom nunca é aprovado (só reprovado, com motivo do regulamento) e o resgate é recusado. O cadastro
   com CPF da lista já é recusado (`cpf_impedido`, R3); esta regra cobre o que mudar depois do cadastro.
3. A gestão não audita: `private.papel(…, 'auditor')` é falso para ela.
4. Quem tem papel não tem perfil, e vice-versa: `staff_invite` e `create_profile` recusam (invariante no pgTAP).
5. Uma conta por pessoa: `cpf_hash` único entre não revogados, e `admin entrar` derruba as outras sessões da conta.
6. Auditor que muda pontos ou prêmios gera alerta à gestão (S-07).

## Do cliente vem só / Nunca vem do cliente
- **Vem só:** e-mail, senha, TOTP de 6 dígitos, código do convite, nome do fator, `fator_id` devolvido pelo `iniciar`,
  token do Turnstile. Da gestão: e-mail, CPF, nome e papel (lista fechada) do convidado; endereço, nunca (R4).
- **Nunca vem:** papel efetivo, `aal`, fatores e hora do TOTP (lidos do Auth e do banco); ator e `session_id` (da
  `SessaoEquipe`); `cpf_hash`; segredo do TOTP e SVG do QR (saem do Auth; o segredo não sai do servidor nem do `dev/`);
  início e fim da sessão; "conta ligada", "impedida" e `origem`.

## Erros (código estável → mensagem: o protótipo não tem estas telas)
Códigos e textos do contrato (`CONTRATO-TELAS.md` §1.3), com os acréscimos e remoções dos §4.3 a §4.5; os demais textos
são **novo**. Não usados aqui (§4.5): `sem_acesso_painel` (a entrada tem resposta única e o `admin eu` com `aal1` devolve
`areas: []`) e `senha_incorreta`. `conta_sinalizada` é só código interno da equipe (`logistica conferir`, S-07); o
participante recebe `conta_restrita`.

| Código | Mensagem |
|---|---|
| `credenciais_invalidas` | "E-mail ou senha incorretos." (resposta única do 1º passo, como na S-01) |
| `acesso_bloqueado` | "Após 5 tentativas erradas, o acesso fica bloqueado por 15 minutos." (protótipo, 1116) |
| `totp_incorreto` · `fator_ja_cadastrado` | "Código do autenticador incorreto." (2º passo e `admin mfa confirmar`) · "Este autenticador já está cadastrado." (1 TOTP por pessoa na semana) |
| `sessao_encerrada` · `sessao_equipe_expirada` | "Sua sessão terminou. Entre de novo." · "Sessão do painel expirada. Entre de novo com senha e código." |
| `mfa_obrigatorio` · `sem_permissao` | "Digite o código do aplicativo autenticador." · "Seu acesso não permite esta ação." |
| `convite_invalido` · `codigo_incorreto` | "Convite inválido ou expirado." · "Código incorreto." |
| `ja_na_equipe` · `cpf_ja_na_equipe` | "Esta pessoa já está na equipe." · **novo** (contrato): "Este CPF já está na equipe." |
| `cpf_participante` | **novo** (contrato): "Este CPF já tem conta de participante. Uma conta por pessoa." |
| `email_indisponivel` | **novo**: "Este e-mail já tem uma conta." (e-mail de participante com outro CPF; entra na lista, §4.4) |
| `proprio_papel` · `ultimo_gestor` | **novo** (contrato): "Você não pode mudar o seu próprio papel." · "É preciso manter ao menos uma pessoa na gestão." |
| `ambiente_nao_permitido` | **novo**: "Comando de teste: só no projeto de desenvolvimento." (só da CLI de desenvolvimento, fora do contrato, §4.4) |
| `conflito_interesse` · `conta_impedida` | "Você não pode analisar este cupom." · "Participante impedido pelo regulamento: reprove o cupom." (usados pela S-06) |
| `captcha_invalido`, `limite_excedido`, `servico_pausado`, `tente_novamente`, `erro_interno` | Textos do contrato (§1.3), como na S-01 |

## Aceite (testes escritos antes do código)
**Roteiro/CLI**
- **S02-01** convidar → ativar → mfa → entrar (2 passos) → eu: papel `auditor`, MFA ativo, `sessao_expira_em` ≤ 8 h. O segredo do TOTP, a URI `otpauth://` e o SVG do QR não aparecem na saída, no `--json` nem nos logs (varredura).
- **S02-02** Entrada sem enumeração: e-mail inexistente, senha errada, conta de participante com a senha certa e conta revogada → a mesma `credenciais_invalidas`, no mesmo formato e tempo, sem sessão aberta; na 6ª tentativa, `acesso_bloqueado`. Conta da equipe com a senha certa → `proximo` (`totp` ou `cadastrar_totp`) e sessão `aal1`, que dá `mfa_obrigatorio` em `moderacao proximo`; TOTP errado no 2º passo → `totp_incorreto`.
- **S02-03** `admin convidar` por auditor, logística ou leitura → `sem_permissao`; por gestão `aal1` → `mfa_obrigatorio`; gestão em `moderacao proximo` → `sem_permissao` (a gestão não audita).
- **S02-04** Convite com CPF de participante → `cpf_participante`; com CPF de quem já está na equipe, em outro e-mail → `cpf_ja_na_equipe`; com e-mail de conta da equipe → `ja_na_equipe`; com e-mail de participante e outro CPF → `email_indisponivel`.
- **S02-05** Gestão muda o próprio papel → `proprio_papel`; remover a última gestão → `ultimo_gestor`; auditor revogado → o próximo comando, na mesma sessão, dá `sem_permissao` (efeito imediato).
- **S02-06** Convite vencido (ajustado pelo seed) → `convite_invalido`; `admin ativar` sem Turnstile segue normalmente (§4.3).
- **S02-07** 2º `admin entrar` da mesma conta → a sessão anterior dá `sessao_encerrada` (uma sessão por conta).
- **S02-08** `admin mfa` com conta sem `origem = 'teste'`, ou com ref diferente do `BalySummer` → `ambiente_nao_permitido`.
- **S02-09** `admin mfa iniciar` de quem já tem um TOTP verificado → `fator_ja_cadastrado` (1 TOTP por pessoa na semana).
- **S02-10** Auditor redefine a senha pela S-01 → a sessão da recuperação (`aal1`) não passa em nenhum comando da equipe; só `admin entrar` com TOTP devolve o papel.
- **S02-11** Matriz de papéis (quando os comandos das S-06 a S-08 existirem): `estoque listar` passa para auditor, logística e gestão, e leitura → `sem_permissao`; `logistica listar` passa para logística e gestão, e auditor e leitura → `sem_permissao`; a conferência do resgate (`solicitado` → `aprovado`) só passa para a logística; `participante sinalizar` (motivo de 10 a 200 caracteres) e `admin lgpd listar` só para a gestão.
**API direta**
- **S02-A1** Matriz de chamada direta: com os JWTs de participante, de auditor `aal1` e de auditor `aal2` (usuários diferentes; ver `spike-auth.md`), `staff_*` e `set_staff_role` em `/rest/v1/rpc/*` → recusados (42501); `private.*` fora da API.
- **S02-A2** Auditor `aal2` lê de `admin_roles` só a própria linha; a gestão lê todas. Ninguém recebe `cpf_hash`.
- **S02-A3** JWT HS256 forjado com `aal: 'aal2'` ou `role: 'service_role'` (segredo qualquer) → 401 em `/rest/v1` e `/auth/v1`.
- **S02-A4** `POST /auth/v1/factors` com sessão `aal1` de quem já tem fator verificado → recusado pelo Auth (SEG-08, **não confirmado**).
- **S02-A5** 50 TOTP errados direto em `/auth/v1/factors/{id}/verify` → o Auth recusa acima de 15 por minuto do mesmo IP (limite dele, não ajustável, aceito; sem hook). Registrar o resultado.
- **S02-A6** O access token da gestão depois de `signOut`, ainda no `exp`, lê `audit_log` pela RLS → 0 linhas (a RLS confere a sessão viva).

**pgTAP**
- **S02-P1** `private.papel` só é verdadeiro com tudo junto: papel ativo, sessão viva ≤ 8 h, `aal2`, `totp` no `amr` e fator verificado. Tirar cada item o torna falso (6 casos, com `tests.sessao()`).
- **S02-P2** `sessao_valida` da equipe: 8 h e 1 min → falso; 7 h e 59 min → verdadeiro. Participante com sessão de 9 h → verdadeiro.
- **S02-P3** Sem hierarquia: a gestão não passa em `'auditor'`, o auditor não passa em `'gestao'`; `papel(…, 'auditor', 'gestao')` aceita os dois.
- **S02-P4** `auditor_senior` não existe: o CHECK recusa (23514) e nenhuma linha o tem. O teste 001 é ajustado por decisão, não enfraquecido.
- **S02-P5** Invariantes: `admin_roles.user_id` nunca está em `profiles`; `cpf_hash` é único entre não revogados; `private.audit` sem ator → erro.
- **S02-P6** `set_staff_role`: `proprio_papel`, `ultimo_gestor` (inclusive duas gestões removendo uma à outra em paralelo: sobra uma); auditoria com ator.
- **S02-P7** `conta_ligada` com os casos `mesmo_cpf`, `aparelho` e nenhum (endereço não liga a equipe, R4); `conta_impedida` por `staff_impedidos` e por `admin_roles.cpf_hash`.
- **S02-P8** As 5 políticas que usavam `has_role` agora usam `private.papel`; com sessão encerrada → 0 linhas. `has_role` não existe mais.
- **S02-P9** Matriz do `000_invariantes`: funções `staff_*` só para `service_role`, sem `auth.uid()`; `private.papel` executável por `authenticated`; `staff_impedidos` e `staff_devices` sem acesso pela API.
- **S02-P10** `staff_invite_check`: `ja_na_equipe`, `cpf_ja_na_equipe` (só equipe ativa: CPF de revogado passa), `cpf_participante` e `email_indisponivel`.

**Vitest**
- **S02-V1** TOTP com `node:crypto` contra os vetores do apêndice B da RFC 6238.
- **S02-V2** A `SessaoEquipe` só nasce com `aal2` e `session_id`; `expiraEm = criadaEm + 8 h` (relógio falso).
- **S02-V3** Guarda do dev: `generateLink` e o cofre do segredo só existem em `apps/cli/src/dev/` (lint); ref diferente do `BalySummer` → erro.
- **S02-V4** A saída de `admin mfa`, `eu` e `convidar` não tem `otpauth://`, `<svg`, base32 com 16 ou mais caracteres nem CPF completo.
- **S02-V5** E-mail inexistente, senha errada, conta sem papel e conta revogada no 1º passo → o mesmo erro, no mesmo formato (dublês do Auth).
- **S02-V6** `log_access_srv` falhando (dublê) → 2º passo do `admin entrar` recusado com `tente_novamente` e sessão encerrada (registro de acesso, Marco Civil).
- **S02-V7** `admin mfa iniciar` (dublê do Auth) devolve em `qr_svg` o `totp.qr_code` do `enroll`, sem `secret` nem `uri`.

## Pode cair se atrasar · Fora do escopo · Perguntas abertas
- **Pode cair:** o alerta de 10 falhas de TOTP; reativar conta revogada pelo `admin papel` (fica só um convite novo).
  **Nunca** caem testes nem itens do §6.
- **Fora do escopo:** telas do painel, subdomínio e cookies `__Host-`; 2º fator (reserva) e reset de fator pela gestão
  (SEG-08, antes do piloto); termo de confidencialidade e treinamento como condição do papel (AC-8, LGPD-07, antes do
  piloto); endereço da equipe (R4, não é coletado); carga real da lista de impedidos (a Baly entrega na etapa 4);
  revisão semanal de acessos; **dupla aprovação** (depois da abertura, antes da mídia; §4.2 S7) e marca d'água (S-06);
  a equipe real (só na produção, D37).
- **Depende do Dia 1:** sincronizar o relógio do Windows (~117 s atrasado: o TOTP falha); configuração só do dev; o
  verify TOTP apaga as sessões `aal1` do mesmo usuário (testes com usuários diferentes, `spike-auth.md`).
- **Decidido** (`DECISOES-DIA-0.md`, 24/10, §2 S-02, R1 a R4 e §4.3):
  1. Entrada em uma etapa (e-mail, senha e Turnstile), com `credenciais_invalidas` para e-mail ou senha errados e para quem não é da equipe; o TOTP vem como 2º passo.
  2. `admin convidar` com e-mail e CPF; `admin ativar` com código e senha, sem Turnstile. Códigos `ja_na_equipe`, `cpf_ja_na_equipe`, `cpf_participante`, `convite_invalido`, `ultimo_gestor`, `proprio_papel` e `conflito_interesse`.
  3. Impedidos: só funcionários da Baly, recusados já no cadastro (`cpf_impedido`, R3). Ligação da equipe só por `mesmo_cpf` ou `aparelho` (R4).
  4. `estoque listar` para auditor, logística e gestão; `logistica listar` para logística e gestão; a conferência do resgate é da logística (S8); a gestão tem `participante sinalizar`.
  5. QR do TOTP: o SVG do `mfa.enroll`, sem pacote gerador de QR.
  6. 1 TOTP por pessoa na semana; o 2º (reserva), o reset pela gestão, o termo de confidencialidade e o treinamento vêm antes do piloto.
  7. A equipe recupera a senha pela S-01; o TOTP continua exigido. Limite de TOTP do Auth (15 por minuto por IP) aceito, sem hook.
  8. §4.4 e §4.5: sem `sem_acesso_painel` (resposta única `credenciais_invalidas`); `admin ativar` sem Turnstile; QR do TOTP em `qr_svg`; `email_indisponivel` entra; `ambiente_nao_permitido` só na CLI de desenvolvimento, fora do contrato.
  9. Alertas de convite criado, papel novo ou removido, fator novo e 10 falhas de TOTP, como tipos da tabela de alertas (lista mínima do §4.5).
  10. `participante sinalizar --protocolo <cupom ou resgate> --motivo <10 a 200>` é da gestão; `admin lgpd listar` também, na abertura (§4.4, §4.5).
- **Perguntas ao responsável:** nenhuma aberta (as duas anteriores foram resolvidas no §4.3; textos **novo** na revisão
  das specs).
