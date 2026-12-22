# Contrato das telas: Vai de Baly

| | |
|---|---|
| **Versão** | 1.6 (28/10/2026, Dia 6): **conferido serviço a serviço** contra o código da `main` em `080da7c` (entrada Zod, saída, `erros:` do `servico()` e textos de `mensagens.ts`): os 63 serviços do contrato e o `cupom ver`, que entra no K6. Entram as mudanças dos Dias 4 e 5 (P-147: teto de tentativas no `conta entrar` e no `admin entrar`, `limite_excedido` no passo do TOTP, `fator_ja_cadastrado` e `totp_incorreto` no `admin mfa confirmar`, `conta criar` igual com a cota de e-mails esgotada; `endereco cep` com `sessao_encerrada`; o original da foto que fica para o job), os códigos que chegam em `campos` (§1.3), os serviços que registram acesso (§1.1) e o que as frentes entregaram no Dia 6, nos PRs de 28/10: `sessao_encerrada` no registro de acesso (P-148), `idem`, `repetido` e `idem_reutilizado` no `estoque repor` e no `premios criar` (P-130), falhas passageiras do banco como `tente_novamente` ou `servico_pausado` (P-154, §1.4), `campos.cep: cep_invalido` no `endereco cep` e o teste do Next.js 16 (§6). Sem "serviço no Dia 4": todos existem · 1.5 (25/10/2026): §1.4 com todos os códigos do `MAPA_SQL` e os do resgate que entram no Dia 4 (P-084, P-088); telas da equipe (Q, X), da moderação (M), do resgate, da logística, do estoque, do catálogo e da gestão (P4, P5, L, T, G com o novo G9, U), A1 e F5 iguais aos serviços e às funções SQL do Dia 3; textos da moderação aprovados (§4.6). Onde o serviço ainda não existe, a linha segue a função SQL e diz **serviço no Dia 4** · 1.4 (25/10/2026): §1.1 alinhado ao núcleo da frente A e §1.4 com os códigos do catálogo e do painel (P-019, P-020) · 1.3 · versão simplificada (24/10/2026) · rascunho para aprovação do responsável, alinhado a `DECISOES-DIA-0.md` até o §4.6; o §4 dele (versão simplificada) prevalece sobre o resto dele e sobre este contrato, na ordem §4.6 > §4.5 > §4.4 > §4.1 a §4.3 |
| **Serve a** | `PLANO-DESENVOLVIMENTO-v3-7-dias.md` §3 e §7.2 e o front do colega do responsável (branch `front/*`, integração em 31/10, entrega em 05/11). Conferido serviço a serviço no Dia 6 (28/10); o teste do Next.js 16 importando `@baly/core` está no §6 |
| **Fontes** | `prototipo-baly.html` (as linhas citadas são do arquivo), v3 §3.1 a §3.4, v2.0 Apêndice A, migrações das Fases 0 e 1, `DECISOES-DIA-0.md` §4 |
| **Decisões vigentes** | Auditor de nível único (papéis: auditor, logística, gestão, leitura). Todo auditor edita prêmios e pontos, com histórico, auditoria e alerta à gestão. CPF impedido (funcionário da Baly) recusado já no cadastro. Endereço da equipe não é coletado. Celular do participante opcional. Login por e-mail e senha. Código de 10 dígitos. Resgate só com entrega em casa. Foto comprimida no navegador; o servidor não decodifica imagem nem lê o QR da foto. Sem SEFAZ: o auditor abre a página pública de consulta da UF (`consulta_uf`) ou o endereço impresso no cupom e registra o resultado. Fila única de moderação, por risco. Resgate nos estados do banco, conferido pela logística |
| **Regra** | Uma tela só chama serviços deste contrato. Campo, filtro ou ordenação que não estiver aqui é **lacuna** (§3) e precisa ser resolvido no backend antes das telas |

---

## 1. Convenções

### 1.1 Assinatura dos serviços

```ts
// packages/core/src/nucleo/servico.ts e erros.ts (importados de @baly/core/nucleo)
type Contexto = { ip: IpConfiavel; user_agent: string; aparelho: string | null }; // criado só pelo adaptador (Next ou CLI)

type Resultado<T, E extends CodigoErro = never> = // E = códigos próprios do serviço; os comuns valem sempre
  | { ok: true; dados: T }
  | { ok: false; erro: E | CodigoComum; campos?: Partial<Record<string, CodigoErro>>; aguarde_s?: number };

// com usuário (participante ou equipe): o serviço recebe o access token e verifica a sessão ele mesmo
type Servico<S, E> = (deps: Dependencias, chamada: { entrada: unknown; token: string | null; ctx: Contexto }) => Promise<Resultado<S, E>>;
// público: catalogo, premios listar (anônimo), regras, conta criar/confirmar/reenviar-codigo/entrar/recuperar/redefinir-senha, admin entrar, admin ativar
type ServicoPublico<S, E> = (deps: Dependencias, chamada: { entrada: unknown; ctx: Contexto }) => Promise<Resultado<S, E>>;
```

- **`deps`:** verificador de sessão, Turnstile, papel, limite, registro de acesso, chamada às funções SQL, Auth e leitura com RLS. O adaptador as monta uma vez com `dependenciasPadrao(carregarEnvApi())`; os testes usam dublês.
- **`token`:** o access token do usuário, como o adaptador o guardou (cookie `HttpOnly` no Next; sessão da CLI). `null` ou vazio → `nao_autenticado`.

**Ordem interna (v3 §5):** Zod → Turnstile (quando a linha pede) → `SessaoVerificada` → papel e MFA → limite → registro de acesso (Marco Civil, nos serviços que registram) → função SQL → erro mapeado → Zod da saída.
- O Turnstile é sempre validado pelo nosso servidor: com a chave secreta, o Auth pula o próprio CAPTCHA (confirmado no Dia 0).
- **Onde há Turnstile (só aqui):** `conta criar` (C3), `conta entrar` (E1), `conta reenviar-codigo` (V2), `conta recuperar` (E2, pedir o código), `admin entrar` (Q1), `cupom url` (K7) e `resgate pedir` (P4, também com a senha de novo). **Não há** em `conta confirmar` (V1) nem em `conta redefinir-senha` (E3): o código de 10 dígitos e os limites do Auth já protegem. Também não há em `admin ativar` (Q4), porque o convite tem código (§4.4).
- Se o registro de acesso falhar, a ação é recusada com `tente_novamente`, inclusive a do participante. Com um token cuja sessão já foi encerrada (sair, troca de senha), a resposta é `sessao_encerrada`, como nas funções SQL (P-148), em todos os serviços que registram acesso.

**Serviços que registram acesso** (Marco Civil, `log_access_srv`, uma linha por usuário, IP e hora; são os que podem devolver `tente_novamente` por falha do registro, ou `sessao_encerrada` com a sessão encerrada):
- participante: `conta entrar`, `conta confirmar`, `cupom url`, `cupom processar`, `cupom enviar`, `cupom reenviar` e `resgate pedir`;
- equipe: `admin entrar` (no 2º passo), `admin mfa` (no `confirmar`), `admin ativar`, `admin painel`, `admin usuarios`, `admin lgpd listar`, `admin config`, todos os `moderacao *`, `logistica ver`, `conferir`, `avancar` e `cancelar`, `participante sinalizar`, `estoque repor` e `ajustar`, `produtos pontos`, `ativar` e `desativar`, todos os `premios *` da equipe, `auditoria listar` e `alerta visto`;
- **não registram hoje** (a S-08 diz "todo serviço de equipe"; decisão do responsável na P-146): `admin eu`, `logistica listar`, `estoque listar`, `admin convidar`, `admin papel`, `produtos listar` (equipe) e `produtos historico`.

**Sessão e contexto:**
- `SessaoVerificada` é um tipo com marca, criado só dentro do serviço, a partir do `getClaims()` verificado do `token`; o adaptador nunca a monta. Traz `user_id`, `session_id`, `aal` (`aal1` ou `aal2`) e `amr` (método e horário de cada autenticação). Não há `tipo`: o serviço da equipe declara os papéis, e o papel é conferido no banco (`private.papel`).
- Nenhum serviço recebe `user_id: string` solto. A função SQL recebe `p_user_id` (ou `p_actor`) e `p_session_id` da `SessaoVerificada` e confere a sessão no banco (D34).
- A sessão da equipe exige `aal2` e vale no máximo 8 h, conferidas no banco.
- `IpConfiavel`: no Next vem de `x-real-ip` ou `x-vercel-forwarded-for`; na CLI, é o IP sintético da persona.
- `aparelho`: ID aleatório gravado num cookie próprio `HttpOnly`. O serviço guarda só o HMAC dele.

**Entrada:**
- É validada por Zod dentro do serviço.
- Os schemas de entrada **e de saída** são exportados por `@baly/core`. A tela pré-valida com eles (CPF, idade, senha, chave) sem duplicar regra, e os tipos de "Recebe" vêm deles.
- **Nunca vem do cliente:** `user_id`, pontos, status, risco, estoque, URL ou caminho de foto, versão dos termos, papel e IP.

**Sessão e token do cadastro:**
- O serviço devolve esses dados ao **adaptador**, que os grava em cookie `HttpOnly`.
- Eles nunca chegam ao JavaScript da página. Por isso não aparecem na coluna "Recebe".

**Chamadas:** cada tela chama os serviços de que precisa **em paralelo**. Exemplos: `/app` = `conta resumo` ∥ `cartela`; `/app/premios` = `conta resumo` ∥ `premios listar`.

**Datas:**
- `ts`: ISO 8601 em UTC. A tela mostra no fuso de São Paulo.
- `dia`: `AAAA-MM-DD`.
- `mês`: `MM/AAAA`, porque a chave da nota só traz ano e mês.

### 1.2 Listas por cursor

- **Entrada:** `cursor?: str` (opaco) e `limite?: int`, de 1 a **200**, com padrão 20.
- **Exceção:** o sino (`avisos listar`, A2) pagina em até **50** por vez: a tela mostra só os mais recentes (P-049).
- **Saída:** `{ itens: T[], proximo_cursor: str ou null }`.
- **Ordem:** estável, `(data desc, id desc)`, salvo quando a linha diz outra coisa.
- **Cursor adulterado** → `entrada_invalida`.
- **Sem total:** lista grande nunca devolve contagem. Quando a tela precisa de um número, ele vem de um serviço de resumo (L02).

### 1.3 Erros e mensagens

**Códigos:**
- `erro` é um código estável em `snake_case`. Mudar o texto não muda o código, e código novo entra só por acréscimo.
- `campos` aparece só com `entrada_invalida`, com um código por campo. `aguarde_s` aparece nos limites e no reenvio.
- **Chave de `campos`:** o caminho do campo na entrada, com ponto nos objetos (`cep`, `endereco.cep`, `itens`). O valor é o código da regra quando o esquema tem um; senão, `entrada_invalida` (campo a mais, tipo errado, cursor adulterado, recusa sem caminho). Códigos que chegam assim, conferidos no código em 28/10: os do cadastro (`nome_invalido` a `aceite_obrigatorio`), `codigo_incompleto` (`codigo`), `senha_fraca` (`senha`), `email_invalido` (`email`), `totp_incorreto` (`totp` e `codigo` da equipe), `papel_invalido` (`papel`), `endereco_incompleto` (`endereco.<campo>` do resgate), `motivo_obrigatorio` (`motivo` e `motivo_id`), `rastreio_obrigatorio` (`rastreio`), `quantidade_invalida` (`quantidade`, `estoque_total`), `sku_inexistente` (`sku`), `pontos_invalidos` (`pontos`), `correcao_invalida` (`itens` da correção) e `chave_formato` (`chave` com mais de 100 caracteres). O mesmo código também pode vir sozinho, como `erro`, quando é o banco que recusa.
- Erro do Postgres, `details`, `hint` e exceção não mapeada viram `erro_interno`, registrado sem dado pessoal.
- Recusa que precisa deixar rastro (chave repetida, limite) é **devolvida** pela função SQL, não lançada.

**Textos:**
- Os textos ficam em `packages/core/src/nucleo/mensagens.ts` (`mensagens[codigo]`) e vêm do protótipo, com a linha indicada.
- "novo" = texto que ainda precisa ser aprovado. "novo (S-NN)" = texto proposto pela spec; "**novo**" em negrito = texto criado no alinhamento com `DECISOES-DIA-0.md`, a revisar junto com as specs.
- A tela nunca mostra o código nem a mensagem do banco.
- **Exceção:** os avisos do sino têm o texto gravado pelo banco na criação, copiado de `mensagens`.

**Notação das tabelas:**

| Marca | Significado |
|---|---|
| `str`, `int`, `num`, `bool` | Tipos básicos |
| `ts`, `dia`, `mês` | Datas (§1.1) |
| `[…]` | Lista |
| `?` | Opcional ou nulo |
| `a/b/c` | Valores possíveis |
| **M** | Mascarado no servidor |
| **L** | Só para a logística |
| **60 s** | URL assinada de 60 s |
| **P** | Público, sem login |

#### Códigos comuns a todos os serviços

| Código | Texto (`mensagens`) | Origem |
|---|---|---|
| `nao_autenticado` | Entre na sua conta para continuar. | novo (1554 adaptado) |
| `sessao_encerrada` | Sua sessão terminou. Entre de novo. | novo |
| `sessao_equipe_expirada` | Sessão do painel expirada. Entre de novo com senha e código. | novo |
| `mfa_obrigatorio` | Digite o código do aplicativo autenticador. | novo |
| `sem_permissao` | Seu acesso não permite esta ação. | novo |
| `entrada_invalida` | Confira os campos destacados. (cada campo mostra o texto do próprio código em `campos`) | novo |
| `captcha_invalido` | Aguarde a verificação anti-robô. | 1070 |
| `limite_excedido` | Muitas tentativas. Tente de novo em alguns minutos. | novo |
| `servico_pausado` | Estamos com instabilidade. Tente de novo em alguns minutos. | novo |
| `tente_novamente` | Tente novamente em instantes. (trava ocupada, falha passageira do banco sob carga ou falha do registro de acesso, §1.4; nunca `details`, `hint` nem `Failing row`) | novo (S-04, S-06 a S-08) |
| `erro_interno` | Algo deu errado. Tente de novo. | novo |

#### Códigos por domínio

| Código | Texto (`mensagens`) | Origem |
|---|---|---|
| `nome_invalido` | Informe nome e sobrenome. | 1063 |
| `cpf_invalido` | CPF inválido. Confira os números. | 1045 |
| `nascimento_invalido` | Data inválida. | 1046 |
| `menor_de_idade` | A campanha é para maiores de {idade} anos. | 1046 |
| `email_invalido` | E-mail inválido. | 1066 |
| `celular_invalido` | Celular inválido. (só quando o celular, opcional, é informado) | 1067 |
| `senha_fraca` | Use 8+ caracteres com letras e números. | 1068 |
| `aceite_obrigatorio` | Aceite o regulamento e a política de privacidade para continuar. | 1069 |
| `cpf_impedido` | Este CPF não pode participar da campanha, conforme o regulamento. | **novo** (R3) |
| `codigo_incompleto` | Digite os 10 números do código. | 1100 (6 → 10) |
| `codigo_incorreto` | Código incorreto ou vencido. Confira ou peça um novo. | **novo** (25/10: o Auth responde `otp_expired` para os dois casos e não dá para separá-los; era "Código incorreto.", 1100) |
| `codigo_expirado` | O código expirou. Peça um novo. | novo (1085). **Não é emitido na semana:** o Auth não distingue código vencido de errado (ver `codigo_incorreto`) |
| `codigo_invalidado` | Muitas tentativas erradas. Peça um novo código. | novo |
| `cadastro_expirado` | Seu cadastro expirou. Comece de novo. | novo |
| `cadastro_nao_concluido` (era `cpf_indisponivel`) | Não foi possível concluir o cadastro com esses dados. Fale com o suporte. | novo (S-01) |
| `aguarde_reenvio` | Reenviar em {s}s | 1085 |
| `limite_reenvios` | Você pediu muitos códigos. Tente de novo mais tarde. (S-30: na tela, "Você pediu muitos códigos. Tente de novo em h:mm:ss.") | novo |
| `credenciais_invalidas` | E-mail ou senha incorretos. | novo |
| `acesso_bloqueado` | Após 5 tentativas erradas, o acesso fica bloqueado por 15 minutos. (vem também do teto de 10 tentativas em 15 min, contadas antes do Auth, no `conta entrar` e no `admin entrar`, P-127) | 1116 |
| `conta_restrita` | Não foi possível concluir. Fale com o suporte. (não revela bloqueio nem sinalização; é também o que recebe quem tenta resgatar com conta sinalizada, §4.5) | novo |
| `qr_nao_reconhecido` | Este QR code não é de um cupom fiscal eletrônico. Digite a chave. | novo |
| `qr_homologacao` | Este cupom é de teste e não vale na campanha. | novo |
| `chave_formato` | A chave tem 44 caracteres. | 1280 |
| `chave_dv` | Dígito verificador inválido: confira os números. | 1281 |
| `chave_uf`, `chave_cnpj_dv`, `chave_numero`, `chave_tpemis` | Chave inválida: confira os números. | novo |
| `chave_modelo` | Só valem cupons fiscais eletrônicos (NFC-e). | novo (986) |
| `chave_fora_periodo`, `chave_futura` | Cupom fora do período da campanha. | 1498 |
| `chave_ja_usada` | Cupom já utilizado. Cada cupom vale uma única vez. A tentativa foi registrada para a equipe antifraude. | 1213 (sem a data e sem "por outra conta") |
| `reenvio_nao_permitido` | Este cupom não pode ser enviado de novo. | novo |
| `reenvio_mesma_foto` | Envie uma foto nova do cupom. | novo (S-04) |
| `limite_uploads` | Você enviou muitas fotos. Tente de novo mais tarde. | novo |
| `foto_tipo_invalido` | Envie uma imagem (JPG ou PNG). (o servidor só aceita JPEG; a tela converte antes) | 1287 |
| `foto_grande` | A foto ficou grande demais. Tire outra. (mais de 3 MB ou lado maior que 2.048 px) | novo |
| `foto_corrompida` | Não conseguimos abrir a foto. Tire outra. (JPEG sem SOF ou com segmentos quebrados) | novo |
| `upload_expirado`, `foto_ja_processada`, `foto_invalida` | Envie a foto de novo. | novo |
| `limite_diario` | Você já enviou {n} cupons hoje. Volte amanhã. | novo |
| `itens_invalidos` | Marque os produtos Baly do cupom. | 1239 |
| `produto_inativo` | Um produto marcado saiu da campanha. Revise os itens. | novo |
| `saldo_insuficiente` | Faltam {n} pontos | 1307 |
| `esgotado` | Ops, este prêmio acabou de esgotar. | 1343 |
| `premio_indisponivel` | Este prêmio não está disponível. | novo |
| `endereco_incompleto` | Informe CEP e número. | 1342 |
| `cep_nao_encontrado` | CEP não encontrado. Preencha o endereço. | novo |
| `cep_indisponivel` | Não conseguimos buscar o CEP agora. Preencha o endereço. | novo |
| `cep_invalido` | CEP inválido: são 8 números. (código de campo, em `campos.cep`, do `endereco cep`, pela S-05; no resgate, o CEP do endereço vem como `campos["endereco.cep"]: endereco_incompleto`, pela S-07) | novo |
| `senha_incorreta` | Senha incorreta. | novo |
| `totp_incorreto` | Código do autenticador incorreto. | novo |
| `fator_ja_cadastrado` | Este autenticador já está cadastrado. | novo |
| `convite_invalido` | Convite inválido ou expirado. | novo |
| `ja_na_equipe`, `papel_invalido`, `ultimo_gestor` | Esta pessoa já está na equipe. / Papel inválido. / É preciso manter ao menos uma pessoa na gestão. | novo |
| `cpf_ja_na_equipe` | Este CPF já está na equipe. | **novo** (§4.3) |
| `cpf_participante` | Este CPF já tem conta de participante. Uma conta por pessoa. | **novo** (§4.3) |
| `email_indisponivel` | Este e-mail já é usado por outra conta. (convite com e-mail de participante de outro CPF) | **novo** (§4.4) |
| `proprio_papel` | Você não pode mudar o seu próprio papel. | **novo** (§4.3) |
| `fila_vazia` | Fila zerada! Todos os cupons foram analisados. | 1479 |
| `cupom_nao_encontrado` | Cupom não encontrado. | novo |
| `cupom_ja_decidido` | Este cupom já foi decidido. | novo |
| `reservado_por_outro` | Outro auditor está com este cupom. | novo |
| `reserva_expirada` | Sua reserva deste cupom expirou. | novo |
| `reserva_ativa` | Você já tem um cupom reservado. Decida ou libere antes de pegar outro. | novo (S-06) |
| `conflito_interesse` | Você não pode analisar este cupom. | novo |
| `motivo_obrigatorio` | Informe o motivo. | novo |
| `foto_nao_vista` | Abra a foto do cupom antes de decidir. | novo (S-06) |
| `teto_decisoes` | Limite por hora atingido. Tente de novo mais tarde. (90 decisões por hora) | novo |
| `pagina_pendente` | Abra a página oficial da nota e registre "Confere" antes de aprovar. (página obrigatória sem `confere`) | **novo** (§4 S3) |
| `correcao_invalida` | A correção só pode diminuir quantidades. | novo |
| `correcao_zera` | A correção zera os pontos: reprove o cupom. | novo (S-06) |
| `conta_nao_aprovavel` | Conta bloqueada ou sinalizada: o cupom não pode ser aprovado. | novo |
| `conta_impedida` | Participante impedido pelo regulamento: reprove o cupom. | novo (S-06) |
| `resgate_nao_encontrado`, `resgate_fora_de_conferencia` | Resgate não encontrado. / Este resgate não está aguardando conferência. | novo |
| `resgate_em_conferencia` | Confira o resgate antes de avançar. | novo |
| `conta_sinalizada` (**só equipe**: `logistica conferir` e `logistica avancar`, L3 e L4; o participante nunca recebe este código: o `servico()` troca por `conta_restrita`) | Conta sinalizada: o resgate não pode ser aprovado. Cancele com motivo. | **novo** (§4.4, §4.5) |
| `resgate_final` | Concluído | 1508 |
| `rastreio_obrigatorio` | Informe o código de rastreio para marcar como Enviado. | novo |
| `nao_cancelavel` | Este resgate não pode mais ser cancelado. | novo |
| `quantidade_invalida` | Quantidade inválida. | novo |
| `estoque_abaixo_reservado` | O estoque não pode ficar abaixo do que já foi reservado. | novo |
| `sku_inexistente`, `pontos_invalidos` | Produto não encontrado. / Pontos devem ficar entre 1 e 1.000. | novo |
| `premio_com_resgate` | Prêmio com resgate: só é possível desativar. | novo |
| `alerta_nao_encontrado` | Alerta não encontrado. | novo (S-08) |
| `alerta_proprio` | Este alerta precisa ser visto por outra pessoa da gestão. | novo (S-08) |
| `parametro_desconhecido`, `parametro_so_migracao` | Parâmetro desconhecido. / Este parâmetro só muda por migração durante a semana. (`admin config`, S-08; sem tela neste contrato) | novo (S-08) |
| `idem_reutilizado` | Este pedido já foi feito com outros dados. Atualize a tela e tente de novo. (o mesmo `idem` com outra entrada no `estoque repor` e no `premios criar`, P-130) | novo |

#### Sucesso e rótulos de estado

| Chave | Texto | Origem |
|---|---|---|
| `ok_conta_criada` | Conta criada! Bem-vindo, {nome}. | 1105 |
| `ok_selos_novos` | +{n} selos confirmados na sua cartela! | 1202 |
| `ok_saiu` | Você saiu da sua conta. | 1388 |
| `ok_marketing_on` / `ok_marketing_off` | Consentimento registrado com data e hora. / Pronto, você não receberá mais novidades. | 1389 |
| `ok_cupom_aprovado` / `ok_cupom_reprovado` | {protocolo} aprovado · {n} pontos creditados / {protocolo} reprovado · participante notificado | 1492 |
| `ok_cupom_corrigido` / `ok_cupom_liberado` | {protocolo} corrigido · {n} pontos creditados / {protocolo} devolvido à fila (`{n}` = `pontos_creditados` do M10) | aprovados pelo responsável (DECISOES §4.6, P-084) |
| `ok_resgate_avancou` | {protocolo}: {status} | 1516 |
| `ok_reposto` | +{n} unidades de {modelo}. | 1526 |
| `ok_pedido_lgpd` | Pedido registrado. Atendemos até {data}. | **novo** (§4 S6) |
| `ok_sinalizada` | Conta sinalizada: ela não pode resgatar. | **novo** (§4 S8) |
| Status do cupom | Em análise · Aprovado · Reprovado (1358) · Estornado (novo) · Aprovado com correção (novo, quando `corrigido`) | 1358 |
| Status do resgate | Solicitado · Aprovado · Separado · Enviado · Entregue (772) · Cancelado (novo). Para o participante, `solicitado` aparece como "Solicitado ✓ · Aprovado em andamento". A equipe vê os rótulos do protótipo | 772 |
| Estoque | Disponível · Últimas unidades (abaixo de 8%) · Esgotado | 856 |
| Risco | Risco baixo (< 30) · médio (30 a 39) · alto (≥ 40, limiar em parâmetro, §4.4). O risco é o score: a soma dos pesos dos sinais. A fila é ordenada por risco | 1464 (alto passa de 70 para 40) |
| Página oficial | Confere · Diverge · Não consegui | **novo** (§4 S3) |
| Página oficial sem endereço cadastrado (`pagina.url` nulo) | Use o endereço de consulta impresso no cupom. | **novo** (§4 S3) |
| QR da foto (ajuda visual no navegador do auditor, sem gravar) | QR confere com a chave · QR de outra nota · QR não lido | **novo** (§4 S2) |
| Aviso do "Abrir por protocolo" | Não escreva dados pessoais no motivo. | **novo** (§4 S4) |
| Situação da conta (só equipe) | Ativa · Sinalizada · Bloqueada | **novo** (§4 S7) |
| Ligação entre contas (só equipe) | Mesmo aparelho · Mesmo endereço | **novo** (§4.3) |

#### Sinais do cupom (só equipe; `mensagens.sinais[codigo]`, §4 S7 e §4.4)

Calculados no envio, com pesos (parâmetros, sem pesos negativos); servem ao M1, M2, M7 e M16. O score é a soma dos pesos, e **risco alto é score de 40 ou mais**. O participante nunca vê score, sinais nem sinalização.

| Código | Quando aparece | Peso inicial | Texto para o auditor | Origem |
|---|---|---|---|---|
| `muitos_itens` | 20 unidades ou mais no cupom (parâmetro) | 20 | {n} unidades no cupom. | **novo** |
| `pontos_altos` | 40 pontos ou mais | 20 | Cupom de {n} pontos. | **novo** |
| `foto_repetida` | SHA-256 do original já visto | 40 | Foto igual à de outro cupom ({protocolo}). | **novo** |
| `chave_ja_tentada` | Chave tentada antes por outra conta | 30 | Chave já tentada por outra conta. | **novo** |
| `conta_nova` | Conta com menos de 3 dias | 10 | Conta criada há menos de 3 dias. | **novo** |
| `mesma_loja_repetida` | 3 ou mais notas do mesmo CNPJ no dia, pela conta | 15 | {n} notas da mesma loja hoje nesta conta. | **novo** |
| `aparelho_compartilhado` | Aparelho usado por outras contas | 20 | Aparelho usado por outras {n} contas. | **novo** |
| `conta_sinalizada` (sinal interno) | Conta sinalizada pela gestão (U4) | igual ao limiar (sempre risco alto) | Conta sinalizada. | **novo** (§4.4) |

### 1.4 Códigos SQL → códigos do contrato

Espelho do `MAPA_SQL` (`packages/core/src/nucleo/mapaSql.ts`), conferido de novo em 28/10/2026 com a `main` em `080da7c` e os PRs do Dia 6 (P-130, P-148, P-154): todas as linhas abaixo estão no mapa; as do resgate que entravam no Dia 4 já entraram.
- A função SQL lança o código como mensagem da exceção ou o devolve em `{ok:false, motivo, aguarde_s?}` (recusa que deixa rastro).
- Código fora do mapa vira `erro_interno`, menos as falhas passageiras pelo SQLSTATE (P-154, tabela abaixo); `message`, `details` e `hint` do Postgres nunca saem do serviço. É o caso dos defeitos internos (`alert_action_unknown`, `audit_sem_ator`).
- Depois do mapa, o `servico()` ainda recusa com `erro_interno` o código que o serviço não declarou (os comuns valem sempre) e, em serviço de participante, troca `conta_sinalizada` por `conta_restrita` (§4.5).
- Código SQL novo = linha nova aqui e no `MAPA_SQL`, no mesmo PR.

**Comuns, sessão e papel**

| Código SQL | Código do contrato |
|---|---|
| `not_authenticated` | `nao_autenticado`; nos serviços com sessão, o `servico()` troca sempre por `sessao_encerrada` (o token era válido e a sessão acabou), inclusive no registro de acesso (P-148) |
| `forbidden`, `profile_not_found` | `sem_permissao` |
| `staff_session_expired` (`papel_srv`) | `sessao_equipe_expirada` |
| `mfa_required` (`papel_srv`, `staff_activate`) | `mfa_obrigatorio` |
| `rate_limited` (devolvida, com `aguarde_s`) | `limite_excedido`; no `cupom url`, `limite_uploads` (sobrescrita do serviço) |
| `service_paused` | `servico_pausado` |
| `55P03` (`lock_timeout`), falha do registro de acesso | `tente_novamente` |
| Falha passageira sob carga (P-154; vale qualquer que seja a mensagem): `40P01` (*deadlock*), `40001` (serialização), `57014` (`statement_timeout`), `53300` (conexões esgotadas), `PGRST003` (tempo esgotado esperando conexão do *pool*) | `tente_novamente` (a transação foi desfeita ou nem começou) |
| Banco ou API fora do ar (P-154): `PGRST000`, `PGRST001`, `PGRST002`, classe `08` (conexão), `57P01`, `57P02`, `57P03`, e "sem resposta" (erro de rede, ou HTTP 5xx sem código do PostgREST) | `servico_pausado` |
| `invalid_input` (forma que o banco recusa: sinal fora da lista, protocolo, rastreio, motivo do ajuste, período; o serviço já valida antes) | `entrada_invalida` |
| `invalid_decision`, `invalid_delivery`, `idempotency_required` | `entrada_invalida` (pelo serviço não acontece: decisão e entrega são conferidas no schema, e o `p_idem`, obrigatório no banco, sempre vai: no `estoque repor` e no `premios criar`, o serviço gera um quando a tela não manda, P-130) |
| `idempotency_conflict` | `erro_interno` |

**Conta (`conta_v2`)**

| Código SQL | Código do contrato |
|---|---|
| `account_blocked` | `conta_restrita` |
| `account_flagged` | `conta_restrita` no `resgate pedir` (participante); `conta_sinalizada` no `logistica conferir` e no `logistica avancar` (só equipe; sobrescrita do serviço, P-088) |
| `cpf_indisponivel`, `usuario_invalido`, `pendente_existente`, `inelegivel`, `email_nao_confirmado`, `cpf_divergente`, `conta_equipe` | `cadastro_nao_concluido` (os serviços da conta tratam cada um pelo motivo, como apagar o usuário novo ou encerrar a sessão; este é o destino de quem não trata) |
| `cpf_impedido` | `cpf_impedido` |
| `cadastro_expirado`, `sem_pendente` | `cadastro_expirado` |

**Equipe (`equipe_painel`, `equipe_ajustes`)**

| Código SQL | Código do contrato |
|---|---|
| `ja_na_equipe`, `cpf_ja_na_equipe`, `cpf_participante`, `email_indisponivel` (devolvidos por `staff_invite_check` e `staff_invite`) | os mesmos nomes |
| `proprio_papel`, `ultimo_gestor` (`set_staff_role`) | os mesmos nomes |
| `staff_not_found` (`set_staff_role`: o alvo não está na equipe ou foi revogado) | `papel_invalido` |
| `convite_invalido` (`staff_activate`: convite vencido antes do primeiro TOTP) | `convite_invalido` |

**Cupom (`cupom_v2`)**

| Código SQL | Código do contrato |
|---|---|
| `key_invalid_format`, `key_invalid_dv`, `key_invalid_uf`, `key_invalid_model` | `chave_formato`, `chave_dv`, `chave_uf`, `chave_modelo` |
| `key_invalid_cnpj`, `key_invalid_tpemis`, `key_invalid_number`, `key_future_month` | `chave_cnpj_dv`, `chave_tpemis`, `chave_numero`, `chave_futura` |
| `key_out_of_period` | `chave_fora_periodo` |
| `key_already_used` | `chave_ja_usada` |
| `daily_limit` | `limite_diario` |
| `photo_invalid`, `photo_invalid_path` | `foto_invalida` |
| `upload_not_found`, `upload_not_claimed` | `foto_invalida` ("Envie a foto de novo.", sem revelar o estado do upload) |
| `upload_expired`, `upload_already_processed` | `upload_expirado`, `foto_ja_processada` |
| `photo_not_jpeg`, `photo_too_big`, `photo_too_many_pixels`, `photo_unprocessable` (motivos do `reject_upload`) | `foto_tipo_invalido`, `foto_grande`, `foto_grande`, `foto_corrompida` |
| `storage_unavailable` (motivo do `reject_upload`, serviço) | `servico_pausado` |
| `items_invalid` | `itens_invalidos` |
| `product_inactive` | `produto_inativo` |
| `resend_not_allowed` | `reenvio_nao_permitido` |
| `resend_same_photo` | `reenvio_mesma_foto` |
| `points_mismatch` | `erro_interno` (registrado só com o código: é defeito, não recusa do participante) |

**Moderação (`moderacao_v2`)**

| Código SQL | Código do contrato |
|---|---|
| `receipt_not_found` | `cupom_nao_encontrado` |
| `receipt_not_pending` | `cupom_ja_decidido` |
| `receipt_claimed` | `reservado_por_outro` |
| `receipt_not_claimed` | `reserva_expirada` |
| `claim_active` | `reserva_ativa` |
| `queue_empty` | `fila_vazia` |
| `conflict_of_interest` (devolvido e registrado, com alerta à gestão; no abrir, no ver, na foto, na ficha e na decisão), `self_review` (forma antiga) | `conflito_interesse` |
| `reason_required` | `motivo_obrigatorio` (também no `logistica cancelar` e no `participante sinalizar`) |
| `decision_cap` (devolvido) | `teto_decisoes` |
| `photo_not_viewed` | `foto_nao_vista` |
| `owner_restricted` (conta bloqueada ou sinalizada) | `conta_nao_aprovavel` |
| `owner_impeded` | `conta_impedida` |
| `page_pending` (página obrigatória sem `confere`, ou `diverge`) | `pagina_pendente` |
| `correction_invalid`, `correction_zero` | `correcao_invalida`, `correcao_zera` |
| `photo_not_found` (`moderacao foto` com um `foto_id` que não é deste cupom) | `entrada_invalida` |

**Painel, auditoria e configuração (`equipe_painel`)**

| Código SQL | Código do contrato |
|---|---|
| `alert_not_found`, `alert_own` | `alerta_nao_encontrado`, `alerta_proprio` |
| `setting_not_found`, `setting_migration_only` | `parametro_desconhecido`, `parametro_so_migracao` |
| `setting_invalid_type`, `setting_out_of_range` (`set_setting`) | `entrada_invalida` com `campos.valor: entrada_invalida` (S-08; `admin config`, sem tela). Nenhum código de domínio serve: é valor de tipo ou faixa errados na entrada |

**Resgate, logística, estoque e catálogo (`resgate_v2`, `catalogo_v2`)**

| Código SQL | Código do contrato |
|---|---|
| `address_required` | `endereco_incompleto` |
| `reward_not_found` | `premio_indisponivel` |
| `out_of_stock` | `esgotado` |
| `insufficient_points` | `saldo_insuficiente` |
| `redemption_not_found` | `resgate_nao_encontrado` |
| `redemption_final` | `resgate_final` |
| `tracking_required` | `rastreio_obrigatorio` |
| `redemption_not_cancellable` | `nao_cancelavel` |
| `invalid_quantity` | `quantidade_invalida` |
| `product_not_found`, `invalid_points` (`set_product_points`, `set_product_active`) | `sku_inexistente`, `pontos_invalidos` |
| `not_in_review` (`release_redemption`) | `resgate_fora_de_conferencia` |
| `not_released` (`advance_redemption`) | `resgate_em_conferencia` |
| `address_cap` (devolvido pela `redemption_detail_logistics`, com `aguarde_s`; 600 endereços por hora desde 22/12, eram 120) | `limite_excedido` |
| `stock_below_reserved` (`adjust_stock`) | `estoque_abaixo_reservado` |
| `reward_in_use` (`update_reward`, `delete_reward`) | `premio_com_resgate` |
| `idem_reutilizado` (`restock`, `create_reward`: o mesmo `p_idem` com outros parâmetros; P-130) | `idem_reutilizado` |

A sobrescrita de `account_flagged` para `conta_sinalizada` vale no `logistica conferir` e no `logistica avancar` (P-088, feita).

**Sem código SQL** (a conferência é do serviço ou do Auth, com os contadores `login_check_srv`, `login_fail_srv`, `rate_hit_srv` e `staff_totp_check`): `credenciais_invalidas` e `acesso_bloqueado` (5 erros ou 10 tentativas em 15 min) no `conta entrar` e no `admin entrar`; `senha_incorreta` e `acesso_bloqueado` na reautenticação do `resgate pedir`; `limite_excedido` quando o Auth limita a leitura da conta nessa reautenticação (`getUserById` com HTTP 429, P-154); `limite_excedido` do passo do TOTP (10 falhas ou 10 tentativas na hora); `totp_incorreto` e `fator_ja_cadastrado` (Auth e lista de fatores); `captcha_invalido`; `codigo_*`; `aguarde_reenvio` e `limite_reenvios`; `cep_*`; `qr_*` (no aparelho); `servico_pausado` quando o Storage não assina a URL; e os códigos de campo que o Zod põe em `campos` (§1.3).

**Saíram na versão simplificada** (nenhuma tela usa): `reenvio_aumento`, `qr_obrigatorio`, `qr_ilegivel`, `foto_qr_outra_nota`, `tempo_minimo`, `teto_aberturas`, `teto_fotos`, `teto_liberacoes`, `portal_obrigatorio`, `portal_nao_confere`, `portal_intervalo`, `portal_indisponivel_uf`, `uf_sem_portal`, `resgate_retido`, `notas_pendentes`, `nota_divergente`, `pedido_ja_aberto` (o pedido LGPD repetido devolve o mesmo protocolo) e `sem_acesso_painel` (a entrada da equipe tem resposta única, e no painel já autenticado vale `sem_permissao`). `portal_obrigatorio` e `portal_nao_confere` viraram `pagina_pendente`. `ambiente_nao_permitido` é só da CLI de desenvolvimento, fora deste contrato.

---

## 2. Telas e estados

Colunas: `#` · tela e estado (função e linhas do protótipo) · serviço ou comando · o que a tela **envia** · o que a tela **recebe** · erros possíveis (além dos comuns).

### 2.1 Site público

Página estática, revalidada a cada 60 s. Nenhuma consulta ao banco por visita.

| # | Tela · estado | Serviço | Envia | Recebe | Erros |
|---|---|---|---|---|---|
| S1 | Home · hero e CTA (`viewHome` 944–958; `ctaHref` 941) | — (estático) | — | — | — |
| S2 | Home · Prêmios: faixas com estado do estoque (969–972; `stockState` 856) | `premios listar` **P** | — | `[{id:int, nome:str, modelo:str, faixa_pontos:int, imagem_url:str?, estado:disponivel/ultimas_unidades/esgotado}]`, só ativos, por faixa | `erro_interno` (a página mantém a última versão) |
| S3 | Home · Produtos e "2× pontos" (974–977) | `catalogo` **P** | — | `[{sku:str, nome:str, embalagem:str, pontos:int, acelerador:bool, imagem_url:str?, ordem:int}]`, só ativos | idem |
| S4 | Home · Dúvidas: teto por cupom e prazo (983–992) | `regras` **P** (L03) | — | `{max_pontos_cupom:int? (nulo = sem teto; a frase some), max_cupons_dia:int, max_fotos_cupom:int, foto_max_bytes:int (3 MB, o mesmo `max_bytes` do K7), prazo_analise_h:int, compras_inicio:dia, compras_fim:dia, idade_minima:int, suporte_url:str?, termos:{regulamento:str, privacidade:str}}` | idem |
| S5 | Regulamento e PDF (`viewReg` 998–1006) | — (conteúdo estático) | — | — | — |
| S6 | Menu e rodapé: "Entrar/Participar" ou "Minha cartela" (927–940) | — (cookie-marcador de sessão, sem dado) | — | — | — |

### 2.2 Cadastro e verificação

| # | Tela · estado | Serviço | Envia | Recebe | Erros |
|---|---|---|---|---|---|
| C1 | Cadastro · preenchimento, máscaras, medidor de senha e validação ao digitar (`viewCadastro` 1020–1059) | — (schemas de `@baly/core`) + `regras` | — | `idade_minima`, `termos`. O campo celular aparece marcado como **opcional** | mensagens do C3, mostradas pelo próprio cliente |
| C2 | Cadastro · anti-robô (1038, 1054) | Turnstile (widget) | — | token | — |
| R1 | **Resumo** (tela nova, 12/11): indicadores e gráficos agregados, sem dado pessoal. Auditor, gestão e leitura veem a visão `completa`; a logística, a visão `logistica` (pedidos, brindes por faixa com estoque, prazos e a série de confirmações, envios e entregas) | `admin resumo` | nada | o contrato em `packages/core/src/painel/resumoEsquemas.ts` (`saidaResumo`, união pela `visao`): o "agora" (hoje, fila, brindes por faixa, prazos, pedidos) de um instantâneo de no máximo 60 s (`atualizado_em`); dias fechados, distribuições e totais até ontem do cálculo de madrugada (`noturno_em`, nulo antes do primeiro) | `sem_permissao` (participante), `mfa_obrigatorio`, `limite_excedido` (+`aguarde_s`; 30 por minuto) |
| C3 | Cadastro · "Criar conta" e erros por campo (1060–1074) | `conta criar` | `nome:str, cpf:str(11), nascimento:dia, email:str, celular?:str(11) (opcional), senha:str, aceite_termos:bool, marketing:bool, turnstile:str` | `{email:str M, reenviar_em:ts, expira_em:ts}`. Resposta e tempo **iguais** em qualquer caso, inclusive com CPF ou e-mail já cadastrados e com a cota de e-mails do Auth esgotada (o incidente fica só no registro do servidor, P-126). **Única exceção:** CPF impedido (funcionário da Baly, lista em `private.staff_impedidos`) é recusado já aqui, com `cpf_impedido` (R3; texto neutro que cita o regulamento; Turnstile e limites seguram a enumeração). O token do cadastro fica só no cookie | `entrada_invalida` (campos: `nome_invalido`, `cpf_invalido`, `nascimento_invalido`, `menor_de_idade`, `email_invalido`, `celular_invalido` (só se informado), `senha_fraca`, `aceite_obrigatorio`), `cpf_impedido`, `captcha_invalido`, `limite_excedido` (+`aguarde_s`; S-30: 3 por hora e 5 por dia por e-mail, nos contadores próprios do formulário; na tela, "Muitas tentativas. Tente de novo em h:mm:ss.") |
| V1 | Verificar · código de 10 dígitos em campo único com colar; código errado deixa o campo vermelho (`viewVerificar` 1078–1106; A.2) | `conta confirmar` (sem Turnstile) | `codigo:str(10)` + token do cadastro (cookie) | `{primeiro_nome:str}` + sessão (cookie) → toast `ok_conta_criada` → `/app` | `entrada_invalida` (`campos.codigo: codigo_incompleto`), `codigo_incorreto`, `codigo_expirado` (não é emitido: o Auth não separa), `codigo_invalidado` (5 erros), `cadastro_expirado` (24 h), `cadastro_nao_concluido` (CPF já confirmado por outra conta: o usuário do Auth é apagado e o dono do CPF recebe aviso `cpf_tentativa` no sino), `limite_excedido` |
| V2 | Verificar · "Reenviar em Ns" e validade de 10 min (1085, 1096) | `conta reenviar-codigo` | `turnstile:str` + token (cookie; o adaptador põe o `token_cadastro` na entrada, e a CLI pode mandar `email` no lugar dele) | `{reenviar_em:ts, expira_em:ts}` (60 s entre reenvios; até 3 por hora) | `aguarde_reenvio` (+`aguarde_s`), `limite_reenvios` (+`aguarde_s`, no aviso; S-30), `cadastro_expirado`, `captcha_invalido`. Rodapé (S-30): "Já tem conta? Entrar · Esqueci a senha" |

### 2.3 Entrar, recuperar e sair

| # | Tela · estado | Serviço | Envia | Recebe | Erros |
|---|---|---|---|---|---|
| E1 | Entrar · e-mail e senha (`viewEntrar` 1108–1117; "E-mail ou CPF" vira "E-mail") | `conta entrar` | `email:str, senha:str, turnstile:str` | sessão (cookie) → `/app` (1124) | `credenciais_invalidas` (mesma mensagem e tempo em qualquer caso, inclusive conta sem perfil), `acesso_bloqueado` (+`aguarde_s`; 15 min depois de 5 erros, ou 10 tentativas em 15 min contadas antes do Auth, por e-mail + /24; P-127), `captcha_invalido`, `limite_excedido`, `tente_novamente` (registro de acesso) |
| E2 | Recuperar · pedir código (tela nova, `/recuperar-senha`, com link no E1) | `conta recuperar` | `email:str, turnstile:str` | `{reenviar_em:ts}`, sempre igual, exista a conta ou não | `captcha_invalido`, `aguarde_reenvio`, `limite_reenvios` |
| E3 | Recuperar · código e nova senha (tela nova) | `conta redefinir-senha` (L01; sem Turnstile) | `email:str, codigo:str(10), senha:str` | `{}`; todas as sessões são encerradas, inclusive a que o código abriu → E1 com toast (novo) | `codigo_incorreto`, `codigo_expirado` (não é emitido), `codigo_invalidado` (5 tentativas por hora por e-mail e faixa de IP), `entrada_invalida` (`campos.senha: senha_fraca`, `campos.codigo: codigo_incompleto`, `campos.email: email_invalido`), `limite_excedido` |
| E4 | Sair (`viewPerfil` 1372, 1388; também no painel) | `conta sair` | — | `{}` (encerra todas as sessões) → toast `ok_saiu` → `/` | `nao_autenticado` (ignorado: vai para `/`) |

### 2.4 App: cabeçalho, sino e cartela

| # | Tela · estado | Serviço | Envia | Recebe | Erros |
|---|---|---|---|---|---|
| A1 | Cabeçalho: saldo, sino com não lidas e iniciais (`appShell` 1127–1142) | `conta resumo` (`conta.resumo`, uma chamada à `account_summary` da `leituras_participante`; L02, L31) | — | `{primeiro_nome:str, iniciais:str, disponivel:int, em_analise:int (pontos dos cupons em análise), nao_lidas:int, total_cupons:int, total_resgates:int, termos_pendentes:bool}` | `nao_autenticado`, `sessao_encerrada` → `/entrar` |
| A2 | Sino · lista, ou vazio com "Nenhuma notificação por enquanto." (`bindShell` 1146–1149) | `avisos listar` | `cursor?, limite?` | `itens:[{id:int, tipo:cupom_recebido/cupom_aprovado/cupom_reprovado/resgate_status/login_tentativas/cpf_tentativa/senha_alterada/lgpd_pedido/conta (os gravados pelo banco; tipo desconhecido usa o ícone de `conta`), titulo:str, texto:str, em:ts, lida:bool}], proximo_cursor:str?, nao_lidas:int` (o ícone sai do `tipo`; `nao_lidas` é o total da conta, para o contador do sino) | comuns |
| A3 | Sino · marca como lidas ao abrir (1150) | `avisos marcar-lidas` (L04) | `ate_id:int` (o maior id mostrado; opcional no esquema, e sem ele o banco marca todos: a tela sempre manda) | `{marcadas:int}` | comuns |
| A4 | Cartela · saldo, "+N em análise", acumulados, usados, barra até o próximo prêmio ou "Você pode resgatar qualquer prêmio!" (`viewApp` 1175–1180) | `cartela` | — | `{disponivel:int (pode ficar negativo depois de um estorno), acumulado:int, em_analise:int, usados:int, proximo_premio:{id:int, nome:str, faixa_pontos:int, faltam:int, imagem_url:str?}?, premios_liberados:{quantidade:int, maior:{id:int, nome:str}?}, atividade:[…] (A7)}` | comuns |
| A5 | Cartela · 200 selos em 4 estados; "Cartela 2" acima de 200 (`cartelaHtml` 1153–1162; 1181–1185) | `cartela` (mesma chamada) | — | Calculado na tela: usado até `usados`; confirmado até `acumulado`; em análise até `acumulado + em_analise` | — |
| A6 | Cartela · "Prêmio liberado!" (1188) e "Próximo prêmio" com "Faltam N" (1189–1190) | `cartela` | — | `premios_liberados` (só prêmios ativos e não esgotados) e `proximo_premio` | — |
| A7 | Cartela · atividade recente (5), ou vazia com "Cadastre seu primeiro cupom…" (1166–1169, 1191–1192) | `cartela` | — | `atividade:[{tipo:cupom/resgate, status:str, rotulo:str (loja, CNPJ formatado ou modelo do prêmio), em:ts, pontos:int com sinal (+N, 0, −N)}]` | — |
| A8 | Cartela · selos novos animados, toast `ok_selos_novos` e confete (1199–1203) | `cartela` | — | `acumulado`; a tela compara com o último valor visto neste aparelho (L05) | — |

### 2.5 Cupom em 4 passos

| # | Tela · estado | Serviço | Envia | Recebe | Erros |
|---|---|---|---|---|---|
| K1 | Passo 1 · QR lido pela câmera ou pela foto do QR no aparelho (`viewCupom` 1223–1228; A.2) | `lerQr(texto)` de `@baly/core` **no aparelho**, depois `cupom checar-chave` (L06) | `chave:str(44)` extraída do QR no aparelho (o texto do QR nunca sai do aparelho) | K3 | K4, K5; `qr_nao_reconhecido` e `qr_homologacao` vêm do `lerQr`, no aparelho |
| K2 | Passo 1 · "Digitar a chave" (folha 1270–1284; teclado alfanumérico, maiúsculas) | `cupom checar-chave` | `chave:str(44)` | K3 | K5 |
| K3 | Passo 1 · "Cupom encontrado": loja, emissão, CNPJ, modelo e as 3 conferências (`scanResult` 1214–1217) | (resposta do K1 ou K2) | — | `{chave:str(44), uf:str, cnpj:str (formatado), loja:str? (razão social sem a sequência de CPF do MEI; sem nome conhecido, nulo e a tela mostra o CNPJ), cidade:str?, emissao:mês, modelo:65}` (L06, L10) | — |
| K4 | Passo 1 · "Cupom já utilizado" + "Escanear outro cupom" (1213). Vale também para a chave de um cupom do próprio participante que foi reprovado: o reenvio começa pelo histórico (H3), pelo protocolo (K6) | (resposta) | — | — | `chave_ja_usada` (mensagem única, sem data e sem dizer quem usou) |
| K5 | Passo 1 · chave inválida (1280–1281) | (resposta) | — | — | `chave_formato`, `chave_dv`, `chave_uf`, `chave_cnpj_dv`, `chave_modelo`, `chave_tpemis`, `chave_fora_periodo`, `chave_futura`, `chave_numero`, `limite_excedido` |
| K6 | Reenvio pelo "Enviar novamente" do H3 (1360): a rota leva o **protocolo**, nunca a chave. A tela pula os passos 1 e 3: pede só a foto nova (K7 a K10) e mostra na revisão os itens do primeiro envio, congelados | na carga, `cupom ver` (um item do H2 pelo protocolo; entrou na v1.6: o serviço já existia no código) · no envio, `cupom reenviar` (sem Turnstile: vale a posse do upload emitido no K7) | `cupom ver`: `id:str ("C-123"; também aceita só o número)`. `cupom reenviar`: `protocolo:str ("C-123", ou só o número), fotos:[foto_id] (1 até max_fotos_cupom), idem:str (uuid)` | `cupom ver`: o item do H2 (mesmos campos), só de cupom do próprio participante; a revisão mostra os `itens` e os `pontos` dele. `cupom reenviar`: igual ao K13 → K14. Chave, itens e `pontos` são copiados do primeiro envio (os pontos não são relidos dos produtos, §4.4). Conta no limite de 5 cupons por dia | `cupom ver`: `cupom_nao_encontrado` (inexistente ou de outra pessoa: a mesma resposta). `cupom reenviar`: `reenvio_nao_permitido`, `reenvio_mesma_foto` (mesmo SHA-256 do original da foto reprovada), `limite_diario`, `foto_invalida`, `cupom_nao_encontrado`, `conta_restrita`, `servico_pausado`, `tente_novamente` (registro de acesso) |
| K7 | Passo 2 · "Tirar foto" (câmera ou galeria; 1234–1235) | `cupom url` | `turnstile:str` (o único Turnstile do cupom: uma vez por cupom, só aqui) | `{foto_id:str (uuid), url_upload:str (uso único), max_bytes:int (3 MB), tipo:"image/jpeg", expira_em:ts}`. O token do Storage vale 2 h e não encurta: quem impõe os 5 min é `uploads_emitidos.expira_em`, conferido pelo `cupom processar` (`upload_expirado`) | `limite_uploads` (20 por hora por participante; 60 por hora por IP), `captcha_invalido`, `servico_pausado` (o Storage não assinou a URL), `tente_novamente` (registro de acesso) |
| K8 | Passo 2 · envio do arquivo | — (PUT direto na `url_upload`) | arquivo já comprimido no navegador: JPEG, até 2.000 px no lado maior, até `max_bytes` | — | falha do PUT → mensagem local (novo). Um 2º PUT na mesma `url_upload` é recusado (409 no dev): o original fica no `cupons-upload` até o job `limpar-fotos` apagá-lo, 3 h depois da emissão (P-108) |
| K9 | Passo 2 · foto aceita: "GPS removido" (1231–1233). O servidor não avalia a legibilidade, então "Imagem legível" vira "Foto recebida" (**novo**). Roda enquanto o passo 3 abre; o passo 4 espera o resultado | `cupom processar` (sem Turnstile: vale a posse do upload emitido no K7). Não decodifica a imagem nem lê o QR: confere a assinatura JPEG e as dimensões no cabeçalho, remove os metadados e calcula os hashes | `foto_id:str` | `{foto_id:str, bytes_final:int, metadados_removidos:true}`. O final vai para o `cupons`; o original fica no `cupons-upload` para o job apagar (P-108) | `foto_tipo_invalido`, `foto_grande`, `foto_corrompida` (também `foto_id` sem PUT, dentro dos 5 min), `upload_expirado`, `foto_ja_processada`, `foto_invalida` (upload que não é desta pessoa ou não está esperando processamento), `servico_pausado` (Storage), `tente_novamente` (registro de acesso) |
| K10 | Passo 2 · "Tirar outra foto" (1233, 1286) e até `max_fotos_cupom` fotos (A.2) | `cupom url` + `cupom processar` de novo | idem | idem; a foto descartada fica órfã e é apagada por job | idem |
| K11 | Passo 3 · produtos com stepper de 0 a 99, total ao vivo, teto só se configurado (1237–1242) | `catalogo` + `regras` (já carregados) | — | S3 e `max_pontos_cupom` | — (o total é prévia; o servidor recalcula) |
| K12 | Passo 4 · revisão: loja, cidade, data, foto, itens e total (1243–1248) | — (estado da tela: K3, K9, K11) | — | — | — |
| K13 | Passo 4 · "Enviar cupom" (1292–1297) | `cupom enviar` (L07, L08; sem Turnstile: protegido pela posse do upload emitido com Turnstile e pelos limites no banco) | `chave:str(44), fotos:[foto_id] (1 até max_fotos_cupom), itens:[{sku:str, qtd:int 1–99}] (1 a 50), idem:str (uuid)` | `{id:int, protocolo:str ("C-123"), pontos:int (em análise, congelados), status:"em_analise", prazo_ate:ts}`. Repetir com o mesmo `idem` devolve o mesmo cupom | `limite_diario` (5 por dia, reenvio incluído), `chave_ja_usada`, `foto_invalida`, `itens_invalidos`, `produto_inativo`, `conta_restrita`, `servico_pausado`, `chave_*` do K5 (chave revalidada), `tente_novamente` (registro de acesso) |
| K14 | Sucesso: "Seus N pontos estão em análise…", mini-selos, protocolo, "Ver minha cartela" e "Cadastrar outro" (1249–1255) | (resposta do K13) | — | `pontos`, `protocolo`, `prazo_ate` | — |

### 2.6 Prêmios e resgate

| # | Tela · estado | Serviço | Envia | Recebe | Erros |
|---|---|---|---|---|---|
| P1 | Lista: "Você tem N pontos", "+N em análise", faixas, estado, barra, "Faltam N" ou "Esgotado" (`viewPremios` 1302–1308) | `premios listar` (logado) ∥ `conta resumo` | — | S2 + `disponivel:int` (unidades exatas, só para quem está logado; o público vê só o `estado`). O botão "Resgatar" aparece se o saldo cobre a faixa e o prêmio não está esgotado; a tela calcula e o servidor confere | comuns |
| P2 | Folha · passo 1: prêmio, "N em estoque", saldo atual, −faixa, saldo depois (`resgate` 1316–1319) | — (dados do P1) | — | — | — |
| P3 | Folha · passo 2: só "Receber em casa"; o CEP preenche o endereço (1320–1327, 1340) | `endereco cep` | `cep:str(8)` | `{logradouro:str, bairro:str, cidade:str, uf:str}` (logradouro e bairro vêm vazios no CEP geral de uma cidade). Se falhar, a tela libera a digitação. A sessão é conferida no banco antes do cache e do ViaCEP (P-132) | `cep_nao_encontrado`, `cep_indisponivel`, `limite_excedido` (+`aguarde_s`; 30 por hora por participante, 60 por minuto por faixa de IP), `sessao_encerrada` (token de quem saiu), `entrada_invalida` (`campos.cep: cep_invalido`, S-05) |
| P4 | Folha · "Confirmar resgate" com senha (1341–1347; o campo de senha é novo) | `resgate pedir` (L22, L30), sobre a função `redeem` da `resgate_v2` | `premio_id:int, idem:str (uuid gerado ao abrir a folha), endereco:{cep:str(8), logradouro:str (3 a 120), numero:str (até 10, ou "S/N"), complemento?:str (até 60), bairro:str (2 a 80), cidade:str (2 a 80), uf:str (27 UFs)}, senha:str, turnstile:str` (S-07). Reautenticação: a senha é conferida pelo Auth com o e-mail da sessão, com o contador de erros do `conta entrar`, e o Turnstile é validado pelo nosso servidor, porque o Auth pula o próprio CAPTCHA com a chave secreta (confirmado no Dia 0). O endereço é cifrado pelo servidor; só "Receber em casa" | `{id:int, protocolo:str ("BALY-2026-000123"), status:str (participante), eventos:[{status:str, em:ts}], saldo_apos:int, email:str M}`. O resgate nasce em `solicitado` e reserva uma unidade do estoque. Repetir com o mesmo `idem` devolve o mesmo resgate (sem novo débito) | `senha_incorreta`, `acesso_bloqueado` (+`aguarde_s`; erros de senha, S-07), `saldo_insuficiente`, `esgotado`, `premio_indisponivel` (prêmio inexistente ou inativo), `endereco_incompleto`, `conta_restrita` (conta bloqueada, impedida ou sinalizada: conta sinalizada não resgata, e o texto não revela a sinalização, §4.5), `servico_pausado`, `captcha_invalido`, `limite_excedido` (+`aguarde_s`; 10 pedidos por hora; ou o Auth limitando a reautenticação, P-154), `tente_novamente` (trava ocupada ou registro de acesso), `entrada_invalida` (endereço fora da forma: `campos["endereco.<campo>"]: endereco_incompleto`, S-07) |
| P5 | Folha · "Ops, este prêmio acabou de esgotar." e "Informe CEP e número." (1342–1343) | (resposta do P4) | — | — | `esgotado` (a pré-checagem sem trava e a reconferência com trava recusam igual), `endereco_incompleto` |
| P6 | Folha · "Resgate confirmado!", protocolo, linha do tempo e "Acompanhar" (1328–1332, 1338) | (resposta do P4) | — | `protocolo`, `eventos`, `email`; a linha do tempo mostra "Solicitado ✓ · Aprovado em andamento" enquanto o resgate está em `solicitado`; "Acompanhar" abre o H4 | — |

### 2.7 Histórico

| # | Tela · estado | Serviço | Envia | Recebe | Erros |
|---|---|---|---|---|---|
| H1 | Abas "Cupons (N)" e "Resgates (N)" (`viewHist` 1364) | `conta resumo` | — | `total_cupons`, `total_resgates` (L02) | comuns |
| H2 | Cupons: loja, data, itens, protocolo, status e pontos; vazio com "Nenhum cupom ainda." (1359–1361) | `historico cupons` (um item só, pelo protocolo: `cupom ver`, K6) | `cursor?, limite?` | `itens:[{id:int, protocolo:str, loja:str? (regra do K3), cnpj:str (formatado), uf:str, emissao:mês, enviado_em:ts, status:em_analise/aprovado/reprovado/estornado, pontos:int, corrigido:bool, qtd_total:int, itens:[{sku:str, nome:str, embalagem:str, qtd:int, qtd_aprovada:int?}], chave:str(44), motivo:str?, pode_reenviar:bool, prazo_ate:ts?}]` | comuns |
| H3 | Cupom reprovado aberto, motivo em vermelho e "Enviar novamente" (1360) | (H2) | — | `motivo` (texto de `rejection_reasons`) e `pode_reenviar` (só "foto ilegível", uma vez; "itens não conferem" não permite reenvio). O botão leva ao reenvio pelo `protocolo` (K6); a chave nunca vai na URL | — |
| H4 | Resgates: prêmio, protocolo, status, −pontos, linha do tempo com datas e rastreio; vazio (1362–1363) | `historico resgates` | `cursor?, limite?` | `itens:[{id:int, protocolo:str, premio:{nome:str, modelo:str, imagem_url:str?}, pontos:int, em:ts, status:str (participante), eventos:[{status:str, em:ts}], rastreio:str?, cancelado:bool}]` | comuns |

### 2.8 Perfil e LGPD

| # | Tela · estado | Serviço | Envia | Recebe | Erros |
|---|---|---|---|---|---|
| F1 | "Conta verificada ✓": nome, CPF, nascimento, e-mail, celular (`viewPerfil` 1372–1376) | `conta perfil` | — | `{nome:str, cpf:str M ("***.456.789-**"), nascimento:dia, email:str, celular:str? M ("(11) 9****-4821"; nulo se não informado, opcional), email_confirmado:bool, marketing:bool, pedidos_lgpd:[{protocolo:str, tipo:acesso/exclusao, status:pendente/executado, em:ts, prazo_ate:ts}] (os 10 mais recentes)}` | comuns |
| F2 | Interruptor "Novidades da Baly" (1380, 1389) | `conta perfil` (escrita) | `marketing:bool` | `{marketing:bool, registrado_em:ts}` → toasts `ok_marketing_*` | comuns |
| F3 | "Pedir meus dados" (**novo**; no lugar de "Baixar meus dados (JSON)", 1382, 1390–1396): só registra o pedido e mostra o prazo | `conta pedir-lgpd` (L29) | `tipo:"acesso"` | `{protocolo:str ("LGPD-000123"), tipo:acesso/exclusao, status:"pendente", prazo_ate:ts}` → `ok_pedido_lgpd`. Pedido repetido do mesmo tipo, com outro ainda aberto, devolve o **mesmo protocolo**, sem erro (§4.4). O atendimento (exportar ou anonimizar) é um comando da administração, entregue até 15 dias depois da abertura, dentro do prazo legal; a gestão vê a lista de pedidos (W1) | `limite_excedido` |
| F4 | "Excluir minha conta" e confirmação (1397–1401): só registra o pedido e mostra o prazo | `conta pedir-lgpd` | `tipo:"exclusao"` | Idem, inclusive o pedido repetido. A conta continua ativa até o atendimento (texto novo) | `limite_excedido` |
| F5 | Aceitar a nova versão dos termos (tela nova; consentimento com versão, v3 §3.1) | `conta perfil` (escrita: `conta.aceitarTermos`; na CLI, `conta perfil --aceitar-termos`), sobre `accept_terms` (L31) | `aceite_termos:true` | `{termos_pendentes:false}`. Grava o aceite das versões vigentes que faltam (regulamento e privacidade), com o HMAC do IP; sem nada pendente, não grava nada e responde igual | `entrada_invalida` (`campos.aceite_termos: aceite_obrigatorio`) |
| F6 | "Falar com o suporte" (novo; v2.0 A.2) | `regras` | — | `suporte_url` (WhatsApp). A tela anexa o protocolo, nunca CPF nem e-mail | — |
| F7 | "Editar meus dados" (S-11, P-304, 13/11): nome, nascimento e celular, com a senha de novo e o Turnstile `perfil`; "Alterar endereço" visível no Perfil e nas Recompensas | `conta dados` (`conta.alterarDados`, sobre `set_profile_data`); endereço: `conta endereco definir` | `nome`, `nascimento` (AAAA-MM-DD), `celular?` (em branco mantém o atual), `senha` | `{alterados:('nome'/'nascimento'/'celular')[], brindes_atualizados:int, brindes_com_a_logistica:int}`; o endereço devolve também as duas contagens. O dado novo vale para os brindes `solicitado`; o titular é avisado no sino (`dados_alterados`) | `nome_invalido`, `nascimento_invalido`, `menor_de_idade` (nada gravado), `celular_invalido`, `senha_incorreta`, `acesso_bloqueado`, `conta_restrita`, `limite_excedido`, `captcha_invalido` |

Sair: E4.

### 2.9 Painel: acesso da equipe (telas novas, sem equivalente no protótipo)

| # | Tela · estado | Serviço | Envia | Recebe | Erros |
|---|---|---|---|---|---|
| Q1 | `/admin/entrar` · e-mail e senha, em **uma etapa** | `admin entrar` (L15) | `email:str, senha:str, turnstile:str` | `{proximo:totp/cadastrar_totp}` + sessão `aal1` (cookie), que não abre nenhuma tela do painel. **Resposta única** (mesma mensagem e tempo) para e-mail ou senha errados e para quem não é da equipe, contra enumeração. "Esqueci a senha" leva ao E2 e E3 (`conta recuperar`); o TOTP continua exigido | `credenciais_invalidas` (também para quem não é da equipe, papel revogado ou convite vencido), `acesso_bloqueado` (+`aguarde_s`; como no E1, com chave própria da equipe: 5 erros ou 10 tentativas em 15 min, por e-mail + /24; P-127), `captcha_invalido`, `limite_excedido`, `servico_pausado` |
| Q2 | `/admin/entrar` · código do autenticador, segundo passo | `admin entrar`, segundo passo (`equipe.entrarTotp`, com a sessão `aal1` do Q1) | `totp:str(6)` | `{sessao_expira_em:ts}` + sessão `aal2` de até 8 h → Q6; as outras sessões da conta são encerradas (uma sessão por conta). A 10ª falha de TOTP na hora gera alerta à gestão (`totp_falhas`, U2) e bloqueia até a hora virar | `totp_incorreto` (também na tentativa que completa as 10 falhas e quando a conta não tem fator verificado), `entrada_invalida` (`campos.totp: totp_incorreto`: não são 6 dígitos), `limite_excedido` (+`aguarde_s` até a hora virar: já com 10 falhas na hora, ou já com 10 tentativas na hora, acertos inclusive; nos dois casos nem chama o Auth; P-125), `sem_permissao` (papel revogado ou convite vencido), `sessao_encerrada`, `tente_novamente` (registro de acesso: a sessão nova é encerrada) |
| Q3 | `/admin/mfa` · cadastrar o TOTP (1 por pessoa na semana): QR exibido uma vez, confirmado por código | `admin mfa` (`equipe.cadastrarTotp`) | `acao:"iniciar", nome_fator?:str (1 a 40; a tela não precisa)`, depois `acao:"confirmar", fator_id:str (uuid), codigo:str(6)` | Iniciar: `{fator_id:str, qr_svg:str}`: o QR em SVG que o `mfa.enroll` do Auth já gera, já como URL `data:image/svg+xml…` (até 1 MB; ~400 KB medidos no dev), entregue uma vez; um `iniciar` anterior não confirmado deixa de valer. A tela só exibe como imagem e descarta (sem pacote gerador de QR); a CLI nunca imprime. Confirmar: `{mfa_ativo:true}` + sessão `aal2` (cookie); ativa o papel no banco (`staff_activate`) e o fator novo gera alerta à gestão (`fator_cadastrado`, U2) | Os dois: `convite_invalido` (convite vencido antes do primeiro TOTP: a gestão convida de novo, X2), `sem_permissao` (papel revogado), `limite_excedido` (+`aguarde_s`; 10 chamadas por hora, somando iniciar e confirmar), `sessao_encerrada`, `servico_pausado`. **Iniciar:** `fator_ja_cadastrado` (a conta já tem um fator verificado). **Confirmar** (P-125): `fator_ja_cadastrado` (a conta já tem um fator verificado: o confirmar só aceita o cadastro pendente, para não virar uma 2ª porta do TOTP sem o contador de falhas), `totp_incorreto` (código errado, ou `fator_id` que não é o cadastro pendente desta conta), `entrada_invalida` (`campos.codigo: totp_incorreto`; `campos.fator_id` fora do formato), `tente_novamente` (registro de acesso) |
| Q4 | `/admin/convite` · aceitar o convite e criar a senha | `admin ativar` (`equipe.ativar`; L16; sem Turnstile, como a redefinição de senha) | `email:str, codigo:str(10) (do e-mail do convite), senha:str` | `{proximo:"cadastrar_totp"}` + sessão `aal1` (cookie), que só serve para o Q3 | `convite_invalido`, `codigo_incorreto` (código errado ou vencido: o Auth não separa), `entrada_invalida` (`campos.senha: senha_fraca`, `campos.codigo: codigo_incompleto`, `campos.email: email_invalido`), `limite_excedido` (5 por hora por e-mail e faixa de IP) |
| Q5 | Qualquer tela · sessão de mais de 8 h ou TOTP velho | (qualquer serviço da equipe) | — | — | `sessao_equipe_expirada`, `mfa_obrigatorio` → Q1 |
| Q6 | Moldura: menu por papel, contador da moderação, "Ana Ribeiro · Moderadora · MFA ativo" (`admShell` 1405–1411) | `admin eu` (`equipe.eu`) ∥ `moderacao fila` (só para auditor) (L14) | — | `{nome:str, papeis:[auditor/logistica/gestao/leitura] (um papel por pessoa: a lista tem um item), mfa_ativo:bool, sessao_expira_em:ts, telas:[dashboard/moderacao/resgates/estoque/catalogo/auditoria/usuarios/lgpd]}`. `telas` vem do banco (`staff_me`): auditor → moderação, estoque, catálogo; logística → resgates, estoque; gestão → dashboard, resgates, estoque, catálogo, auditoria, usuários, LGPD; leitura → dashboard, auditoria. Com a sessão `aal1`, TOTP velho ou convite ainda não ativado, `telas` vem vazia e `mfa_ativo` falso (a tela leva ao Q2 ou ao Q3). O contador é `fila.total` | `sem_permissao` (sessão sem papel na equipe, por exemplo depois de o papel ser tirado: a tela mostra o texto e "Sair"), `sessao_encerrada`, `sessao_equipe_expirada` |
| Q7 | Sair do painel | `conta sair` | — | — | — |

### 2.10 Dashboard (papéis leitura e gestão)

| # | Tela · estado | Serviço | Envia | Recebe | Erros |
|---|---|---|---|---|---|
| D1 | KPIs do instantâneo (S9; no lugar dos de 1434–1440): participantes (total e hoje), cupons (na fila, aprovados e reprovados hoje), pontos emitidos, resgates por estado, alertas não vistos (`viewAdmin`) | `admin painel` (L19), sobre `admin_dashboard` (leitura e gestão; 30 leituras por minuto por pessoa) | — | `{atualizado_em:ts, participantes:{total:int, hoje:int}, cupons:{na_fila:int, aprovados_hoje:int, reprovados_hoje:int}, pontos:{emitidos:int}, resgates:{solicitado:int, aprovado:int, separado:int, enviado:int, entregue:int, cancelado:int}, alertas_nao_vistos:int}`. O card de alertas leva ao U2 | `sem_permissao`, `limite_excedido` (+`aguarde_s`) |
| D5 | Estoque baixo (os 4 menores) + "Ver tudo" (1447) | `admin painel` | — | `estoque_baixo:[{premio_id:int, modelo:str, pct_restante:num}]` (4) | — |
| D6 | Fila: pendentes (1448), lidos de `cupons.na_fila` do D1 | `admin painel` | — | `cupons.na_fila` | — |
| D7 | "Ao vivo" (1433, 1456) | `admin painel` a cada 60 s (sem Realtime) | — | `atualizado_em` = hora do instantâneo, recalculado no máximo a cada 60 s (L19) | — |
| D8 | "Exportar CSV" (1433, 1457) | — (L20) | — | — | — |

Saíram na versão simplificada (S9 e §4.5, para depois): o KPI "Fraudes barradas" (1439), o D2 (cupons por dia em 14 dias, 1442), o D3 (participação por UF, 1443), o D4 (funil, 1446) e as métricas extras do D6 (tempo médio, % de aprovação e risco dos primeiros da fila, 1449–1451).

### 2.11 Moderação (papel auditor; a gestão não modera)

Uma fila só, ordenada por risco (maior primeiro) e depois pelo mais antigo, sem lista de nomes (fila cega). Valem a reserva de 5 min, o conflito de interesse (mesmo CPF ou aparelho), o teto de 90 decisões por hora, a foto vista antes de decidir, a correção só para menos e o registro de tudo. Cupom de conta sinalizada só pode ser reprovado ou adiado e traz o sinal interno `conta_sinalizada` (sempre risco alto): o auditor vê "Conta sinalizada.", o participante nunca.

| # | Tela · estado | Serviço | Envia | Recebe | Erros |
|---|---|---|---|---|---|
| M1 | Fila cega: "N na fila" e contagem por sinal (1466; a lista de 1468 vira contagem) | `moderacao fila` (L33) | — | `{total:int, por_sinal:[{sinal:str (código da tabela de sinais, §1.3), quantidade:int}], mais_antigo_em:ts?}` | `sem_permissao` |
| M2 | "Próximo cupom", com filtro opcional por sinal | `moderacao proximo` (L33) | `sinal?:str (código da tabela de sinais)` | `{id:int, protocolo:str, reservado_ate:ts}`, por sorteio entre os 10 primeiros da fila (dentro do filtro, quando houver; cupons do próprio auditor e de contas ligadas a ele ficam fora), com reserva de 5 min → M4 | `fila_vazia` (M13), `teto_decisoes`, `reserva_ativa` |
| M3 | "Abrir por protocolo", com motivo | `moderacao abrir` | `protocolo:str ("C-123"), motivo:str (texto livre, 10 a 200 caracteres)`. A tela mostra o aviso "Não escreva dados pessoais no motivo." (**novo**). O motivo fica em `receipt_opens`, fora da auditoria | igual ao M2 (reabrir o próprio cupom reservado estende o prazo, e a foto vista continua valendo) | `motivo_obrigatorio` (motivo fora de 10 a 200 caracteres: vem como `entrada_invalida` com `campos.motivo: motivo_obrigatorio`), `reserva_ativa`, `cupom_nao_encontrado`, `cupom_ja_decidido`, `reservado_por_outro`, `conflito_interesse` |
| M4 | Cupom aberto · cabeçalho: protocolo, participante, CPF, loja, cidade/UF, risco e "Ver ficha" (1470) | `moderacao ver` (L12) | `id:int` | `{id:int, protocolo:str, enviado_em:ts, emissao:mês, chave:str(44), reenvio_de:str?, participante:{nome:str M ("Carlos M."), cpf:str M, uf:str? (pelo DDD; nulo sem celular), conta_dias:int, email_confirmado_dias:int, cupons_aprovados:int}, loja:{cnpj:str, nome:str?, cidade:str?, uf:str}, risco:int (score: soma dos pesos dos sinais; alto ≥ 40), reservado_ate:ts}`. "Ver ficha" abre o M16 com o `protocolo` deste cupom, enquanto a reserva vale. `nome` é abreviado e `cpf` mascarado pelo serviço (o banco entrega o CPF cifrado só ao serviço); `loja.cnpj` vem formatado e `loja.nome` nunca traz sequência de CPF; `emissao`, `loja.cnpj` e `loja.uf` saem da própria chave; `risco` vai de 0 a 100 | `reserva_expirada` (o cupom não está reservado por este auditor, ou a reserva venceu), `conflito_interesse` (cupom próprio ou de conta ligada: a recusa é registrada, a reserva é solta e a gestão recebe alerta), `cupom_ja_decidido`, `cupom_nao_encontrado` |
| M5 | Foto (no lugar do cupom desenhado em 1471), com zoom e giro feitos na tela. O navegador do auditor pode ler o QR da foto (`barcode-detector`) e comparar com a `chave`: "QR confere com a chave · QR de outra nota · QR não lido" (**novo**), só como ajuda visual, **sem gravar nem enviar** | `moderacao foto` (L11) | `id:int, foto_id:str (uuid, de `fotos` do M6)` | `{url:str 60 s, expira_em:ts}`, registrada em `photo_views` e pedida de novo a cada exibição; `expira_em` nunca promete mais do que a URL vale | `reserva_expirada`, `conflito_interesse` (como no M4: registrado, com alerta), `cupom_nao_encontrado`, `entrada_invalida` (o `foto_id` não é deste cupom), `servico_pausado` (o Storage não assinou), `cupom_ja_decidido` (o serviço já declara o código: P-098 resolvida) |
| M6 | Itens declarados × foto, pontos e teto aplicado (1472–1474) | `moderacao ver` | — | `itens:[{sku:str, nome:str, embalagem:str, qtd:int, pontos_unit:int, pontos:int, acima_limite:bool}], pontos_declarados:int, teto:{de:int, para:int}?, fotos:[{foto_id:str, ordem:int}]` | — |
| M7 | Sinais (1475–1476), calculados no envio | `moderacao ver` (L13) | — | `sinais:[{codigo:muitos_itens/pontos_altos/foto_repetida/chave_ja_tentada/conta_nova/mesma_loja_repetida/aparelho_compartilhado/conta_sinalizada, gravidade:alerta/info, params:obj (números, datas, protocolo relacionado; nunca dado pessoal)}]`; o texto vem de `mensagens.sinais[codigo]` (§1.3) | — |
| M8 | Página oficial da nota + "Copiar chave" + resultado (no lugar de "Consultar SEFAZ", 1477 e 1496) | `moderacao ver` + campo `pagina` do M9 a M12 (L12) | — | `pagina:{obrigatoria:bool, url:str?}`. Obrigatória com risco alto, com 40 pontos ou mais ou na amostra fixa de 5% sorteada no envio (controle de qualidade, não muda prêmio). `url` vem de `consulta_uf` pela UF da nota; nulo = sem linha, e a tela mostra "Use o endereço de consulta impresso no cupom." (**novo**). "Copiar chave" sempre, com a `chave` do M4. O auditor registra `confere`, `diverge` ou `nao_consegui` junto da decisão. **`diverge` sempre impede aprovar**, mesmo com a página não obrigatória (§4.4): com ele, a tela só oferece "Reprovar" (M11) | — |
| M9 | "Aprovar" (1495) | `moderacao decidir` | `id:int, decisao:"aprovar", pagina?:"confere"` (obrigatório se `pagina.obrigatoria`; aprovar só aceita `confere`, e `diverge` aqui é `entrada_invalida`) | `{id:int, status:"aprovado", pontos_creditados:int}` (o crédito é sempre o do banco: pontos congelados no envio) → toast `ok_cupom_aprovado`; a tela pede o próximo (M2) | `pagina_pendente` (página obrigatória sem `confere`), `foto_nao_vista` (a foto não foi pedida desde o início desta reserva), `teto_decisoes` (devolvido; a primeira recusa da hora alerta a gestão), `conta_nao_aprovavel` (conta bloqueada ou sinalizada: só reprovar ou adiar), `conta_impedida`, `conflito_interesse`, `reserva_expirada`, `cupom_ja_decidido`, `cupom_nao_encontrado` |
| M10 | "Aprovar com correção", só para menos (novo) | `moderacao decidir` | `id:int, decisao:"corrigir", itens:[{sku:str, qtd_aprovada:int 0–99}] (1 a 50, sem SKU repetido), pagina?:"confere"` (como no M9: obrigatório se `pagina.obrigatoria`, e só `confere`) | Igual ao M9, com `pontos_creditados` menor → toast `ok_cupom_corrigido` ("C-n corrigido · N pontos creditados", aprovado, §4.6) | os do M9 + `correcao_invalida` (SKU fora do cupom, quantidade maior que a declarada ou nenhum item diminuiu), `correcao_zera`, `entrada_invalida` (SKU repetido: `campos.itens: correcao_invalida`) |
| M11 | "Reprovar" e folha de motivos, com o motivo pré-escolhido pelo risco (1497–1502). Página com `diverge` leva a reprovar | `moderacao motivos` → `moderacao decidir` | `id:int, decisao:"reprovar", motivo_id:int, pagina?:"diverge"` | Motivos: `[{id:int, texto:str, permite_reenvio:bool, sinaliza_conta:bool}]` (só os ativos, na ordem). Decisão: `{id:int, status:"reprovado", permite_reenvio:bool}` (falso num reenvio, mesmo com "foto ilegível"); motivo que sinaliza a conta sinaliza na mesma transação, sem citar isso no aviso ao participante → toast `ok_cupom_reprovado` | `motivo_obrigatorio` (motivo inexistente ou inativo; `motivo_id` fora da forma vem como `entrada_invalida` com `campos.motivo_id: motivo_obrigatorio`), `foto_nao_vista`, `teto_decisoes`, `conflito_interesse`, `reserva_expirada`, `cupom_ja_decidido`, `cupom_nao_encontrado` |
| M12 | "Liberar": devolve o cupom à fila (novo). Com `nao_consegui`, adia o cupom por 60 min | `moderacao decidir` (vai à `release_receipt`) | `id:int, decisao:"liberar", pagina?:"nao_consegui"` (com ele, o cupom só volta à fila depois de 60 min) | `{id:int, status:"em_analise"}` → toast `ok_cupom_liberado` ("C-n devolvido à fila", aprovado, §4.6); com `nao_consegui`, o adiamento (texto do front) | `reserva_expirada`, `cupom_ja_decidido`, `cupom_nao_encontrado` |
| M13 | "Fila zerada!" (1479) | `moderacao proximo` | — | — | `fila_vazia`. Com filtro por sinal, a tela diz "Nenhum cupom com este sinal na fila." (**novo**) |
| M16 | **Ficha do participante** (tela nova, §4 S7): cupons, situação, sinais e contas ligadas, com dados mascarados. Só para o auditor com o cupom reservado (aberto pelo "Ver ficha" do M4); cada abertura fica registrada na auditoria; a gestão não abre a ficha (§4.5) | `moderacao ficha` (L32) | `protocolo:str ("C-123", o cupom reservado pelo auditor), cursor?, limite?` (o cursor é dos cupons) | `{participante:{nome:str M, cpf:str M, email:str?, celular:str?, conta_dias:int, situacao:ativo/sinalizado/bloqueado, cupons_aprovados:int}, cupons:{itens:[{protocolo:str, enviado_em:ts, status:em_analise/aprovado/reprovado/estornado, pontos:int, risco:int, sinais:[str]}], proximo_cursor:str?}, contas_ligadas:[{nome:str M, ligacao:aparelho/endereco, situacao:ativo/sinalizado/bloqueado, cupons_aprovados:int}]}`. Nunca traz nome completo, CPF completo nem endereço. O e-mail e o celular (`(11) 98765-4321`) do dono do cupom saem completos, para a equipe falar com a pessoa; `null` vira "Não cadastrado" (decisão do responsável, 10/11, migração `ficha_contato`, P-292); das contas ligadas, nunca | `reserva_expirada` (o cupom não está reservado por este auditor), `cupom_nao_encontrado`, `conflito_interesse`, `sem_permissao` (quem não é auditor, inclusive a gestão), `entrada_invalida` (cursor adulterado: `campos.cursor`), `cupom_ja_decidido` (como no M5) |

Saíram na versão simplificada (S8): M14 e M15, conferência das notas do resgate pelo auditor. A conferência passou à logística (L2, L3).

### 2.12 Logística (lista: logística e gestão; o resto: só logística)

Estados do banco: `solicitado` → `aprovado` → `separado` → `enviado` (rastreio) → `entregue`, ou `cancelado` com motivo (devolve os pontos). A conferência é a passagem `solicitado` → `aprovado`, feita pela logística.

| # | Tela · estado | Serviço | Envia | Recebe | Erros |
|---|---|---|---|---|---|
| L1 | Tabela: protocolo, participante, prêmio, data, status e botão do próximo status (`viewRes` 1504–1510) | `logistica listar` (L21), sobre `redemptions_for_logistics` (não registra acesso: P-146) | `cursor?, limite? (1 a 200), status?:solicitado/aprovado/separado/enviado/entregue/cancelado, protocolo?:str ("BALY-2026-000123")` | `itens:[{id:int, protocolo:str, participante:str M ("Juliana P."; o banco entrega o nome só ao serviço, que abrevia), premio:{modelo:str}, em:ts, status:solicitado/aprovado/separado/enviado/entregue/cancelado, rastreio:str?}], proximo_cursor:str?`. Com filtro de estado aberto (`solicitado` a `enviado`), o mais antigo vem primeiro; sem filtro ou com `entregue`/`cancelado`, o mais novo. Sem endereço. 10/11 (resgate_celular, pedido da logística): também `confirmado_em:ts?` (a barra do prazo de 30 dias: amarela com 7 dias ou menos, vermelha com 3) e `abertos_da_pessoa:int` (brindes da mesma pessoa ainda na logística, este incluído: o selo "N brindes", para juntar num envio só) | `sem_permissao`, `entrada_invalida` (estado ou protocolo fora do formato) |
| L2 | Detalhe para a conferência e o despacho: cupons aprovados do participante, destinatário e endereço (novo) | `logistica ver` (L21), sobre `redemption_detail_logistics` (só logística) | `id:int, cursor?, limite? (1 a 200)` (o cursor é dos cupons) | `{id:int, protocolo:str, status:str, pontos:int, premio:{nome:str, modelo:str}, destinatario:str L (nome completo), endereco:{cep, logradouro, numero, complemento?, bairro, cidade, uf} ou null L (cifrado no banco; o serviço decifra; null quando a cifra não abre, como em resgate anterior à `resgate_v2`, e a tela mostra "endereço indisponível"), enderecos_outras_contas:int (quantas outras contas já usaram o mesmo endereço; S-07), eventos:[{status:str, em:ts, por:str? (nome da pessoa da equipe; nulo no pedido do participante)}], rastreio:str?, cupons_aprovados:{itens:[{protocolo:str, emissao:mês, loja:{cnpj:str, nome:str?, uf:str}, pontos:int (aprovados), aprovado_em:ts?}], proximo_cursor:str?}}`; cada leitura vai para a auditoria (`endereco_visto`). 10/11 (resgate_celular): também `celular:str?` (completo, `(11) 98765-4321`; o do pedido, ou o do perfil no pedido antigo; nulo = "Não cadastrado"), `endereco.referencia:str?` (ponto de referência), `confirmado_em:ts?` e `outros_brindes:[{id, protocolo, modelo, status, prazo_postagem_ate:ts?}]` (os outros brindes da mesma pessoa na logística, pelo prazo) | `resgate_nao_encontrado`, `limite_excedido` (+`aguarde_s`; 600 endereços por hora por pessoa, parâmetro), `tente_novamente` (registro de acesso) |
| C1 | **Auditar resgates** (tela nova do auditor, auditoria_resgates, 10/11): a fila dos pedidos de resgate confirmados pelos participantes, do mais antigo, antes da logística | `conferencia listar` | `cursor?, limite?` | `{itens:[{id, protocolo, participante:str M (abreviado), situacao:ativo/sinalizado/bloqueado, premio:{nome, modelo}, pontos:int (faixa), confirmado_em:ts?, prazo_postagem_ate:ts?, atrasado:bool, abertos_da_pessoa:int}], proximo_cursor:str?}`. Sem endereço nem celular | `sem_permissao` (só auditor) |
| C2 | **Conferir pedido** (auditor): conferir e decidir. **Confirmar** (`solicitado` → `aprovado`, vai para a logística), **Devolver** com o texto do que corrigir (o brinde volta a `disponivel`, sem endereço, celular nem prazo; o participante vê o texto no aviso e no cartão do brinde e confirma de novo, com novos 30 dias) ou **Cancelar** com motivo (definitivo, alerta à gestão). Conta própria ou ligada: recusa e alerta | `conferencia ver`, `conferencia confirmar`, `conferencia devolver`, `conferencia cancelar` | `id`; `texto` (10 a 400) no devolver; `motivo` (10 a 200) no cancelar | ver: `{id, protocolo, status, pontos, premio, confirmado_em, prazo_postagem_ate, atrasado, participante:{nome (completo), cpf:str M, email:str?, celular:str?, situacao, conta_dias, acumulado, cupons_aprovados}, endereco:{…, referencia:str?}?, enderecos_outras_contas:int, dados_atualizados_em:ts? (S-11: o titular trocou o endereço ou o celular depois da confirmação), outros_brindes:[…]}`; cada abertura vai para a auditoria (`endereco_visto`, com a versão vista) e conta no teto de endereços | `resgate_nao_encontrado`, `resgate_fora_de_conferencia`, `conflito_interesse`, `limite_excedido`, `conta_sinalizada`/`conta_restrita` (confirmar), `resgate_alterado` (confirmar: houve troca depois da última abertura; abra de novo), `motivo_obrigatorio`, `nao_cancelavel` |
| L3 | "Conferir": aprova o resgate depois de ver os cupons aprovados (L2); com problema, cancela com motivo (L5) (novo) | `logistica conferir` (L22), sobre `release_redemption` | `id:int` | `{id:int, status:"aprovado"}`; o evento (por = logística) e o aviso ao participante ("Seu resgate foi aprovado") são criados pelo banco | `resgate_nao_encontrado`, `resgate_fora_de_conferencia` (não está em `solicitado`), `conta_sinalizada` (só equipe: a conta foi sinalizada depois do pedido; só resta cancelar, L5), `conta_restrita` (conta bloqueada: também só resta cancelar), `tente_novamente` |
| L4 | Avançar: Aprovado → Separado → Enviado → Entregue (1508, 1511–1516) | `logistica avancar`, sobre `advance_redemption` | `id:int, rastreio:str (3 a 60)?`, obrigatório para "Enviado" (se o resgate ainda não tiver) | `{id:int, status:str, rastreio:str?}` → toast `ok_resgate_avancou`; em "Entregue", o banco conta a unidade entregue; o evento e o aviso ao participante são criados pelo banco | `rastreio_obrigatorio`, `resgate_em_conferencia` (ainda em `solicitado`: conferir antes, L3), `resgate_final`, `resgate_nao_encontrado`, `conta_sinalizada` (só equipe: só resta cancelar, L5), `conta_restrita` (conta bloqueada), `entrada_invalida` (rastreio fora de 3 a 60: `campos.rastreio: rastreio_obrigatorio`), `tente_novamente` |
| L5 | Cancelar com motivo (novo): de `solicitado`, `aprovado` ou `separado`. Devolve os pontos e a unidade reservada; a gestão recebe alerta (`resgate_cancelado`, U2) e pode sinalizar a conta (U4). Funciona com a conta sinalizada | `logistica cancelar`, sobre `cancel_redemption` | `id:int, motivo:str (10 a 200; fica no resgate, fora da auditoria)` | `{id:int, status:"cancelado", pontos_devolvidos:int}` → toast; o aviso ao participante ("seus N pontos foram devolvidos") é criado pelo banco, sem o motivo | `motivo_obrigatorio` (motivo fora de 10 a 200 vem como `entrada_invalida` com `campos.motivo: motivo_obrigatorio`), `nao_cancelavel`, `resgate_nao_encontrado`, `tente_novamente` |

### 2.13 Estoque (lista: auditor, logística e gestão; repor: logística e gestão; ajustar o total: auditor e gestão, G8)

| # | Tela · estado | Serviço | Envia | Recebe | Erros |
|---|---|---|---|---|---|
| T1 | Tabela: prêmio, faixa, total, restante, nível e "No site" (`viewEst` 1518–1523) | `estoque listar` (L23), sobre `stock_list` (não registra acesso: P-146) | — | `[{premio_id:int, nome:str, modelo:str, faixa_pontos:int, imagem_url:str? (nulo na semana, L25), estoque_total:int, reservado:int, entregue:int, disponivel:int, pct_restante:num (uma casa decimal; 0 sem estoque), estado:disponivel/ultimas_unidades/esgotado, ativo:bool, valor_mercado:num?, teve_resgate:bool}]`, inclusive os inativos, por faixa e ordem (até 500) | `sem_permissao` |
| T2 | "+ Repor" com quantidade (1521, 1524–1526) | `estoque repor`, sobre `restock` (logística e gestão) | `premio_id:int, quantidade:int (de 1 até o teto de reposição, 10.000, parâmetro), idem?:str (uuid gerado ao abrir a folha e repetido no "tentar de novo"; sem ele, o serviço gera um, e cada chamada é um pedido novo)` (P-130) | `{estoque_total:int, disponivel:int, estado:str, repetido:bool}` → toast `ok_reposto`. `repetido`: o mesmo `idem` já tinha reposto, e o banco devolve o resultado da primeira vez, sem somar de novo. Reposição acima de 500 unidades (parâmetro provisório, P-089) gera alerta à gestão (`estoque_reposto`); abaixo disso, só auditoria | `quantidade_invalida` (fora de 1 a 10.000 vem como `entrada_invalida` com `campos.quantidade: quantidade_invalida`), `premio_indisponivel` (prêmio inexistente), `idem_reutilizado` (o mesmo `idem` com outros dados), `tente_novamente` (registro de acesso) |

### 2.14 Catálogo e prêmios (papéis auditor e gestão; telas novas)

Toda mudança vai para a auditoria. Geram alerta para a gestão (S9, §4.5): mudança de pontos (G2), ativar ou desativar produto (G3), criar, editar, ativar, desativar ou apagar prêmio (G5 a G7, G9) e ajuste do estoque (G8). Mudança que não muda nada (os mesmos pontos, o mesmo estado) não grava nem alerta. Serviços sobre as funções da `catalogo_v2`: `catalog_staff_list`, `set_product_points`, `product_points_history_list`, `set_product_active`, `create_reward`, `update_reward`, `set_reward_active`, `delete_reward`, `adjust_stock` (e `stock_list` no G4).

| # | Tela · estado | Serviço | Envia | Recebe | Erros |
|---|---|---|---|---|---|
| G1 | Produtos: lista com pontos, ativo, limite de alerta e última mudança | `produtos listar` (equipe; na CLI, `produtos listar --equipe`; método `produtosEquipe.listar`) | — | `[{sku:str, nome:str, embalagem:str, pontos:int, acelerador:bool, ativo:bool, qtd_alerta:int, ordem:int, imagem_url:str? (nulo na semana), pontos_alterados:{em:ts, por:str?}?}]`, inclusive os inativos, na `ordem`; `por` é o nome da pessoa da equipe (nulo quando quem mudou não está em `admin_roles`) | `sem_permissao` |
| G2 | Produtos · mudar pontos (vale só para cupons enviados depois) e histórico | `produtos pontos` (+ `produtos historico`, L24) | `sku:str, pontos:int (1 a 1.000)`. Histórico: `sku:str` | `{sku:str, pontos_antes:int, pontos_depois:int, vale_desde:ts}`. Histórico: `[{pontos_antes:int, pontos_depois:int, por:str?, em:ts}]`, as 200 mudanças mais recentes; SKU sem histórico (ou inexistente) → lista vazia | `sku_inexistente`, `pontos_invalidos` (fora da forma, os dois vêm como `entrada_invalida` em `campos.sku` e `campos.pontos`; o histórico não tem erro próprio) |
| G3 | Produtos · ativar e desativar | `produtos ativar` / `produtos desativar` | `sku:str` | `{sku:str, ativo:bool}` | `sku_inexistente` |
| G4 | Prêmios · lista com valor de mercado e estoque | `estoque listar` (T1) | — | T1 | — |
| G5 | Prêmios · criar | `premios criar` | `nome:str (2 a 80), faixa_pontos:int (1 a 100.000), modelo:str (2 a 80), valor_mercado:num (0 a 99.999,99, duas casas), estoque_inicial:int (0 a 1.000.000), ordem?:int (0 a 100.000; padrão 0), idem?:str (uuid, como no T2; P-130)` | `{id:int, ativo:false, repetido:bool}`; o prêmio **nasce inativo**: criar e ativar (G7) são dois passos, cada um com alerta (imagem: L25). `repetido`: o mesmo `idem` já tinha criado este prêmio, e nenhum outro é criado | `entrada_invalida`, `idem_reutilizado` (o mesmo `idem` com outros dados) |
| G6 | Prêmios · editar | `premios editar` | `id:int` + `nome?, faixa_pontos?, modelo?, valor_mercado?, ordem?` (as faixas do G5; pelo menos um campo; o estoque não muda aqui); `faixa_pontos` só muda se nunca houve resgate, nem cancelado | `{id:int}`; alerta à gestão com antes e depois, só dos campos que mudaram | `premio_com_resgate`, `premio_indisponivel`, `entrada_invalida` (nenhum campo, ou fora das faixas) |
| G7 | Prêmios · ativar e desativar (prêmio que teve resgate nunca é apagado) | `premios ativar` / `premios desativar` | `id:int` | `{id:int, ativo:bool}` | `premio_indisponivel` |
| G8 | Prêmios · ajustar o estoque total | `estoque ajustar` | `premio_id:int, estoque_total:int (0 a 1.000.000), motivo?:avaria/contagem/devolucao_fornecedor/correcao` (lista fechada: nada de texto livre na auditoria; S-07) | `{estoque_total:int, disponivel:int, estado:str}`; gera alerta à gestão (`estoque_ajustado`, com antes, depois e motivo) e, se o disponível cruzar o limite, também o de estoque baixo (§4.4) | `estoque_abaixo_reservado`, `quantidade_invalida` (fora de 0 a 1.000.000 vem em `campos.estoque_total`), `premio_indisponivel`, `entrada_invalida` (motivo fora da lista: `campos.motivo: entrada_invalida`) |
| G9 | Prêmios · apagar o prêmio nunca usado (acréscimo da S-07): nenhum resgate, nem cancelado, nada reservado nem entregue. Prêmio usado só se desativa (G7) | `premios apagar` | `id:int` | `{id:int, apagado:true}`; alerta à gestão (`premio_apagado`); a tela tira a linha da lista | `premio_com_resgate`, `premio_indisponivel` |

### 2.15 Auditoria (gestão e leitura) e alertas (gestão)

| # | Tela · estado | Serviço | Envia | Recebe | Erros |
|---|---|---|---|---|---|
| U1 | Auditoria em lista simples por período: hora, autor, ação e alvo (`viewAud` 1528–1532); o "N eventos" sai (L28) | `auditoria listar`, sobre `audit_list` (gestão e leitura) | `de?:dia, ate?:dia (dias inteiros no fuso de São Paulo; de ≤ ate), cursor?, limite?, alertas?:bool` | `itens:[{id:int, em:ts, autor:{nome:str (abreviado, "Ana R."; sem nome cadastrado, "(sem nome)"), papel:auditor/logistica/gestao/leitura} ou "sistema", acao:str (código), alvo:str? (protocolo do cupom, do resgate ou do pedido LGPD, nome do prêmio, SKU, chave do parâmetro ou nome da pessoa da equipe; nunca dado de participante, nem CPF mascarado), dados:obj (só as chaves da lista branca da ação, S-08; nunca dado pessoal), alerta:bool, visto:{por:str?, em:ts}? (sempre presente; nulo fora de alerta ou em alerta não visto)}], proximo_cursor:str?`, do mais novo para o mais antigo. O nome da pessoa da equipe no `alvo` também sai abreviado. O texto legível detalhado fica para depois (S9) | `sem_permissao`, `entrada_invalida` (`de` depois de `ate`: `campos.ate`; `pendentes` sem `alertas:true`: `campos.pendentes`), `tente_novamente` (registro de acesso) |
| U2 | Alertas para a gestão (837; v3 §3.3; S9; §4.5): criar, editar, ativar ou desativar prêmio (G5 a G7), ativar ou desativar produto (G3), mudar pontos de produto (G2), ajustar estoque (G8), cancelar resgate (L5), apagar prêmio, repor estoque acima do parâmetro, estoque baixo (abaixo de 5%, 837; nasce no resgate e no ajuste de estoque; parâmetro), papel novo ou removido (X3), convite criado (X2), fator novo (Q3), 10 falhas de TOTP (Q2), mudança de configuração (sobretudo de segurança), conflito de interesse barrado e teto de decisões atingido. Lista mínima (§4.5); os códigos de ação (`acao`) estão na S-08, e o botão "Sinalizar a conta" (U4) aparece no alerta `resgate_cancelado` | `auditoria listar` com `alertas:true` (L27) | `alertas:true, pendentes?:bool (só os ainda não vistos; S-08)` + os filtros do U1 | igual ao U1; aqui o `visto:{por:str?, em:ts}?` importa (`por` = nome abreviado de quem viu; nulo se a pessoa não tem nome cadastrado). A função aceita gestão e leitura (a leitura lista, mas só a gestão marca como visto, U3) | `sem_permissao`, `entrada_invalida` |
| U3 | Marcar alerta como visto, por **outra** pessoa da gestão (tela nova; por isso a semana tem duas contas de gestão de teste, e a produção precisa de pelo menos duas pessoas na gestão) | `alerta visto` (S9), sobre `audit_alert_seen` (só gestão) | `id:int` | `{id:int, visto_em:ts}`; já visto: devolve a primeira marcação, sem erro | `alerta_proprio`, `alerta_nao_encontrado` (inclusive linha da auditoria que não é alerta) |
| U4 | Sinalizar a conta do participante, a partir do alerta de cancelamento de resgate (tela nova, §4 S8). Conta sinalizada não resgata (o participante recebe `conta_restrita`, P4; um resgate já aberto é recusado na conferência e no avanço com `conta_sinalizada`, L3 e L4, e só resta cancelar) e os cupons dela só podem ser reprovados ou adiados (os que já estão na fila ganham o sinal interno `conta_sinalizada`, M7). Tirar a sinalização fica para depois | `participante sinalizar` (gestão; L34), sobre `flag_participant` | `protocolo:str ("C-123" ou "BALY-2026-000123", do resgate ou de um cupom do participante), motivo:str (10 a 200 caracteres, como os outros textos livres, §4.5; fica numa tabela própria, fora da auditoria)` | `{situacao:"sinalizado"/"bloqueado", novo:bool}` → toast `ok_sinalizada`. Idempotente: conta já sinalizada (ou bloqueada) devolve a situação atual com `novo:false`, sem mudar nada. Nenhum aviso ao participante | `resgate_nao_encontrado`, `cupom_nao_encontrado`, `motivo_obrigatorio` (fora de 10 a 200 vem como `entrada_invalida` com `campos.motivo: motivo_obrigatorio`), `entrada_invalida` (protocolo fora dos dois formatos: `campos.protocolo`), `sem_permissao`, `tente_novamente` (registro de acesso) |

### 2.16 Usuários da equipe (gestão; tela nova)

| # | Tela · estado | Serviço | Envia | Recebe | Erros |
|---|---|---|---|---|---|
| X1 | Lista: nome, papéis, situação, MFA e último acesso | `admin usuarios` (L17; método `admin.usuarios`), sobre `staff_list` (gestão) | `cursor?, limite? (1 a 200)` | `itens:[{usuario_id:str, nome:str, email:str, papeis:[…] (um papel por pessoa, como no Q6), situacao:convidado/ativo/revogado, mfa_ativo:bool, ultimo_acesso_em:ts?}], proximo_cursor:str?`, do convite mais novo para o mais antigo; `nome` vazio quando a pessoa não tem nome cadastrado | `sem_permissao`, `entrada_invalida` (cursor adulterado), `tente_novamente` (registro de acesso) |
| X2 | Convidar: e-mail, nome, CPF e papel (o endereço da equipe não é coletado). **Reenviar = convidar de novo** com o mesmo e-mail: convite pendente ou vencido recebe e-mail novo e prazo novo; conta revogada da mesma pessoa (mesmo CPF) volta pela reativação, sem e-mail novo: ela entra com a senha dela e confirma o TOTP (Q3) em até 24 h. O banco (`equipe_ajustes`) e o serviço fazem os dois: na reativação, o serviço pula o Auth (P-099 resolvida) | `admin convidar` (`equipe.convidar`; só gestão) | `email:str, nome:str (nome e sobrenome, 3 a 120, a mesma regra do C3), cpf:str(11) (uma conta por pessoa; conflito de interesse por CPF; vai ao banco só como HMAC), papel:auditor/logistica/gestao/leitura` | `{convidado:true, expira_em:ts}` (o convite vale 24 h; o papel só vale depois do primeiro TOTP, Q3); gera alerta à gestão (`convite_criado`) | `entrada_invalida` (`campos`: `email_invalido`, `nome_invalido`, `cpf_invalido`, `papel_invalido`), `ja_na_equipe` (já ativa na equipe), `cpf_ja_na_equipe`, `cpf_participante` (o CPF já tem conta de participante), `email_indisponivel` (o e-mail é de outra conta: participante, cadastro pendente ou conta revogada de outro CPF), `limite_excedido` (+`aguarde_s`; 10 convites por hora por gestor), `servico_pausado` |
| X3 | Dar ou tirar papel (uma pessoa tem um papel por vez: dar troca o papel; tirar revoga a pessoa da equipe, na hora) | `admin papel` (`equipe.definirPapel`; só gestão) | `usuario_id:str (uuid), papel:auditor/logistica/gestao/leitura, acao:dar/tirar` (tirar só o papel que a pessoa tem agora) | `{papeis:[…]}` (o papel dado; vazio ao tirar); a mudança gera alerta à gestão (`papel_alterado`, U2) | `papel_invalido` (a pessoa não está na equipe, foi revogada ou não tem o papel a tirar), `ultimo_gestor`, `proprio_papel` |

### 2.17 Pedidos LGPD (gestão; tela nova)

| # | Tela · estado | Serviço | Envia | Recebe | Erros |
|---|---|---|---|---|---|
| W1 | Lista dos pedidos LGPD dos participantes, para o atendimento (§4.4; L35) | `admin lgpd listar` (método `admin.lgpdListar`) | `cursor?, limite? (1 a 200)` | `itens:[{protocolo:str ("LGPD-000123"), tipo:acesso/exclusao, status:pendente/executado, em:ts, prazo_ate:ts}]`, sem dado pessoal. O atendimento (`admin lgpd atender`: exportar ou anonimizar) chega até 15 dias depois da abertura, sem tela neste contrato; os códigos dele entram no §1.4 junto com o serviço (P-104) | `sem_permissao`, `entrada_invalida` (cursor adulterado), `tente_novamente` (registro de acesso) |

**Cobertura:** 27 telas e 103 estados, sem mudança na v1.6 (o `cupom ver` serve ao K6, que já existia). Atrás deles, 64 serviços: os 63 da v1.5 e o `cupom ver`. O `admin config` (listar e definir, S-08) existe sem tela.
- **Telas:** home, regulamento, cadastro, verificar, entrar, recuperar, cabeçalho e sino, cartela, cupom (com o reenvio), prêmios, folha de resgate, histórico, perfil, entrar da equipe, MFA, convite, moldura do painel, dashboard, moderação, ficha do participante, logística, estoque, produtos, prêmios da equipe, auditoria e alertas, usuários e pedidos LGPD.
- **Telas novas, fora do protótipo:** recuperar, as três telas de acesso da equipe, ficha do participante, catálogo, usuários e pedidos LGPD.
- **Versão simplificada:** saíram a conferência das notas pelo auditor (M14, M15) e os D2, D3 e D4; entraram a ficha do participante (M16), a sinalização pela gestão (U4) e a lista dos pedidos LGPD (W1); o K6 (reenvio) mudou de forma.

---

## 3. Lacunas

O que alguma tela precisa e o §3 do v3 não traz (serviço, campo, ordenação ou filtro).
- **Sprint** = entra nos 7 dias, na migração ou no dia indicados.
- **Ferramentas** = depois da entrega de 05/11 (etapa 2 do §9 do v3; as ferramentas do auditor ficam para depois da abertura e antes da mídia, §4 S7). Até lá, a tela usa a alternativa indicada.

| # | Lacuna | Telas | Proposta | Quando |
|---|---|---|---|---|
| L01 | Não há serviço para concluir a recuperação de senha | E3 | `conta redefinir-senha`: código de recuperação + nova senha (Auth `verifyOtp` de recuperação + troca de senha); encerra as outras sessões | Sprint (Dia 2, frente A; sem migração) |
| L02 | O `conta resumo` só traz nome, saldo e não lidas | A1, P1, H1 | Acrescentar `iniciais`, `em_analise`, `total_cupons` e `total_resgates` (contagens por usuário, com índice) | Sprint (migração 1: as funções de resumo, perfil, consentimento, LGPD e avisos foram antecipadas) |
| L03 | O `regras` só traz teto e limite diário | S4, C1, K7, K11, F6 | Acrescentar `max_fotos_cupom`, período de compras, `idade_minima`, `prazo_analise_h`, `suporte_url`, versões dos termos e limites da foto. São chaves em `settings`, lidas por uma função pública | Sprint (migração 2) |
| L04 | O `avisos marcar-lidas` marca tudo, inclusive aviso que chegou depois de o sino abrir | A2, A3 | Parâmetro `ate_id`; `tipo` como lista fechada | Sprint (migração 1) |
| L05 | Animação dos selos novos (o protótipo usa `newStamps`) | A8 | A tela guarda no aparelho o último `acumulado` visto (`localStorage`, só conveniência) e anima a diferença. Nenhum serviço novo | Sprint (decisão do contrato, custo zero) |
| L06 | O `cupom checar-chave` só recebe a chave | K1, K3 | O QR é lido no aparelho por `lerQr` (de `@baly/core`, o mesmo código da CLI), que extrai a chave dos textos v1, v2 e v3; o servidor recebe só a chave e nunca vê o texto nem a URL do QR. Devolver `loja`, `cidade` e `emissao`. O reenvio vai por `cupom reenviar --protocolo` (K6: só foto nova, itens congelados) | Sprint (Dia 2, frente U; migração 2) |
| L07 | Repetir o `cupom enviar` depois de uma falha de rede devolveria `chave_ja_usada` | K13 | Campo `idem` (uuid): a repetição devolve o mesmo cupom | Sprint (migração 2) |
| L08 | "Até 3 fotos depois" não pode exigir mudança de contrato | K10, K13 | `fotos:[…]` de 1 até `max_fotos_cupom` desde já. A `submit_receipt` já aceita lista, e o limite fica 1 até a A4 | Sprint (só a forma) |
| L10 | Nome e cidade da loja: `private.stores` não tem job de preenchimento na semana | K3, K12, A7, H2, M4 | Job de lojas. No sprint, `loja` e `cidade` vêm nulos e as telas mostram o CNPJ formatado + UF. Quando houver nome, é a razão social **sem a sequência de CPF** (MEI); sem nome conhecido, só o CNPJ | Ferramentas |
| L11 | Pelo §3.3, a URL da foto vem dentro do `moderacao ver` e vence antes de o auditor terminar | M5 | `moderacao foto`: URL de 60 s por foto, sob demanda, registrada em `photo_views` | Sprint (migração 3) |
| L12 | Não há forma de registrar o resultado da página oficial | M4, M8 a M12 | Campo `pagina` (`confere`/`diverge`/`nao_consegui`) no `moderacao decidir`; aprovar com página obrigatória exige `confere` (`pagina_pendente`). O `ver` devolve `pagina{obrigatoria, url}` (`url` de `consulta_uf`) e `reservado_ate` | Sprint (migração 3) |
| L13 | Sinais do protótipo fora da abertura: UF do cupom ≠ UF do participante, "3 cupons na última hora", "quantidade 4× a média", "foto 98% idêntica" (dHash), miniaturas e o QR da foto (S2). Na abertura valem os 7 sinais da S7 e o sinal interno `conta_sinalizada` (M7) | M7 | Detectores em massa, sinais que comparam cupons e grade de miniaturas (v3 §3.4; §4 S7) | Ferramentas |
| L14 | O `admin eu` não diz quais telas a pessoa pode abrir | Q6 | Acrescentar `telas[]` (menu por papel, calculado no servidor) e `sessao_expira_em` | Sprint (migração 3) |
| L15 | O `admin entrar` recebe senha e TOTP juntos; a tela precisa do TOTP como segundo passo | Q1, Q2 | Entrada em uma etapa: e-mail + senha + Turnstile, com resposta única (`credenciais_invalidas`) para credencial errada e para quem não é da equipe → `aal1` sem acesso + `proximo` (`totp` ou `cadastrar_totp`). Segundo passo: TOTP → `aal2` (§4.3) | Sprint (Dia 3, frente A) |
| L16 | Não há serviço para aceitar o convite da equipe | Q4 | `admin ativar`: código do convite (10 dígitos) + senha → cadastro do TOTP (comando aprovado no Dia 0; sem Turnstile, §4.3) | Sprint (Dia 3, frente A): entregue |
| L17 | Não há lista da equipe para a gestão | X1 | `admin usuarios` | Sprint ("pode cair"): entregue |
| L18 | 2º TOTP (reserva) antes de o papel valer, e reset de fator pela gestão (v2.0 A.3) | Q3 | Acrescentar ao `admin mfa` | Ferramentas |
| L19 | O `admin painel` não detalha os campos do protótipo | D1, D5, D6 | Os números do S9 (D1 e D5), lidos de um **instantâneo recalculado no máximo a cada 60 s** (um recálculo por minuto, qualquer que seja o número de visitas; sem contador incremental no envio, na decisão ou no resgate). D2 (série de 14 dias), D4 (funil) e as métricas extras do D6 (tempo médio, % de aprovação e riscos) saíram da abertura (§4.5) | Sprint ("pode cair", como o plano já marca): entregue (`admin painel`); D2, D4 e as métricas do D6: Ferramentas |
| L20 | "Exportar CSV" (painel e cupons, sem CPF) | D8 | Exportação por função, em *streaming* | Ferramentas |
| L21 | O `logistica listar` não tem filtro, a leitura do endereço não deixa rastro e a logística não vê os cupons do participante | L1, L2 | Filtro `status` e busca por `protocolo`; o `logistica ver` registra cada leitura do endereço e traz os cupons aprovados do participante, para a conferência (S8) | Sprint (migração 4) |
| L22 | A linha do tempo do protótipo não mostra a conferência nem `cancelado` | P4, P6, H4, L3 | Estados atuais do banco, sem estado novo. Para o participante, `solicitado` aparece como "Solicitado ✓ · Aprovado em andamento"; a logística confere (`logistica conferir`: `solicitado` → `aprovado`) ou cancela com motivo; `cancelado` ganha texto próprio (pontos devolvidos, sem o motivo interno) | Sprint (migração 4; spec S-07) |
| L23 | O `estoque listar` não serve à lista de prêmios da equipe | T1, G4 | Acrescentar `valor_mercado`, `ativo` e `teve_resgate` | Sprint (migração 4) |
| L24 | O histórico de pontos do produto não tem leitura | G2 | `produtos historico --sku` | Sprint ("pode cair"): entregue |
| L25 | O `premios criar` pede imagem, mas não há como enviá-la | G5, G6, S2, S3 | Upload da imagem de prêmio e de produto (bucket público). Até lá, `imagem_url` vem nulo e valem as artes do protótipo | Ferramentas |
| L26 | Não há como criar ou editar produto (nome, embalagem, acelerador, ordem, `qtd_alerta`) | G1 | `produtos criar` e `produtos editar` ("limites ajustáveis", v3 §3.4). No sprint, por migração | Ferramentas |
| L27 | Não está definido onde a gestão lê o "alerta para outra pessoa da gestão" | G2, G3, G5–G8, L5, Q2, Q3, X3, U2, U3, D1 | Os alertas da lista do U2 (§4.5) gravam no `audit_log` com marca de alerta (S9); `auditoria listar --alertas` e `alerta visto` | Sprint (migração 4) |
| L28 | Filtros da auditoria e contagem | U1 | No sprint, filtro por período (`de`, `ate`; S9) e cursor, sem total. Autor, ação, alvo e contagem aproximada depois | Sprint (período); resto: Ferramentas |
| L29 | "Pedir meus dados": `lgpd_requests.tipo` só aceita `exclusao` | F3, F4 | Acrescentar o tipo `acesso`. `conta pedir-lgpd` só registra o pedido e devolve `protocolo` e `prazo_ate` (S6); o pedido repetido do mesmo tipo, com outro aberto, devolve o mesmo protocolo (§4.4). O atendimento (exportar ou anonimizar) é um comando da administração, entregue até 15 dias depois da abertura; a automação do "Baixar meus dados" fica para depois | Sprint (tipo, migração 1); automação: Ferramentas |
| L30 | As escritas não devolvem o que a tela de sucesso mostra | K6, K14, P6, M9 | `cupom enviar` e `cupom reenviar` devolvem `prazo_ate`; `resgate pedir` devolve `eventos`, `saldo_apos` e `email` **M**; `moderacao decidir` devolve `pontos_creditados` | Sprint (no domínio de cada serviço) |
| L31 | Não há como a tela saber que os termos mudaram nem registrar o novo aceite | A1, F5 | `conta resumo.termos_pendentes` + `aceite_termos` no `conta perfil` | Sprint (migração 1) |
| L32 | Não há leitura que junte o histórico do participante para o auditor | M4, M16 | `moderacao ficha --protocolo`: cupons (por cursor), situação, sinais e contas ligadas (`aparelho`, `endereco`), com dados mascarados (§4 S7). Só com a reserva vigente do auditor no cupom do protocolo; cada abertura vai para a auditoria; a gestão não abre (§4.5) | Sprint (migração 3, com a moderação) |
| L33 | A fila não conta nem filtra por sinal | M1, M2, M7 | Os 7 sinais da S7 e o sinal interno `conta_sinalizada` gravados no envio; `moderacao fila` devolve `por_sinal`; `moderacao proximo` aceita `sinal` e sorteia dentro do filtro (§4 S4, S7) | Sprint (migrações 2 e 3) |
| L34 | A gestão não tem como sinalizar a conta, e o resgate não recusa conta sinalizada | U4, P4, L3 | `participante sinalizar` (gestão; por protocolo, com motivo de 10 a 200 caracteres, na auditoria); `resgate pedir` recusa conta sinalizada com o neutro `conta_restrita`, e `logistica conferir` recusa resgate já aberto com `conta_sinalizada`, só da equipe (§4.4, §4.5) | Sprint (migração 4) |
| L35 | A gestão vê a lista de pedidos LGPD (§4 S6), mas não há serviço | W1 | `admin lgpd listar` (gestão; por cursor; protocolo, tipo, status, data e prazo, sem dado pessoal), definido no W1 (§4.4, §4.5). O atendimento (`admin lgpd atender`) fica para até 15 dias depois da abertura | Sprint (abertura) |

**Resumo:** 34 lacunas (a L09, leitura do QR no servidor, saiu: o servidor não decodifica imagem, S1 e S2).
- **Sprint:** 28, das quais 3 só em parte (L19: números do S9; L28: filtro por período; L29: tipo `acesso`) e 4 marcadas como "pode cair" (L16, L17, L19, L24). **Conferência do Dia 6 (28/10):** as 28 estão fechadas no código, nenhuma cortada; as 4 que podiam cair foram entregues.
- **Ferramentas:** 6 inteiras (L10, L13, L18, L20, L25, L26) + o resto da L19, da L28 e da L29.

---

## 4. Regras de privacidade na saída

| # | Regra | Como o contrato garante | Teste |
|---|---|---|---|
| 1 | **CPF sempre mascarado** (`***.456.789-**`) | A máscara é aplicada no serviço, no mesmo passo em que o `cripto/` decifra. Nenhum serviço devolve CPF completo, `cpf_enc` ou `cpf_hash`. Vale para o próprio participante (F1), para o auditor (M4, M16) e para a logística (L2). A auditoria não usa CPF nem mascarado (U1) | Varredura das saídas `--json` de todos os roteiros com a regex de CPF: zero ocorrência |
| 2 | Celular mascarado (`(11) 9****-4821`), para todos | Idem | Idem, com a regex de celular |
| 3 | **Endereço só para a logística** | Aparece só no `logistica ver` (papel logística, `aal2`), e cada leitura é registrada. Nunca aparece em listas, histórico, perfil, avisos, painel ou auditoria. O participante não recebe o endereço de volta, nem como pré-preenchimento | Matriz por papel: participante, auditor, gestão e leitura chamando `logistica ver` → `sem_permissao` |
| 4 | **Nenhuma URL assinada guardada pela tela** | A `url_upload` é de uso único, usada na hora e descartada. O token do Storage vale 2 h e não encurta: o `cupom processar` só aceita o upload até `uploads_emitidos.expira_em` (5 min) e uma única vez. A URL da foto é pedida a cada exibição. Nenhuma das duas vai para estado persistente, `localStorage`, cache, histórico do navegador ou log. Respostas com `Cache-Control: no-store`, `<img referrerpolicy="no-referrer">`, sem botão de download. A CLI nunca imprime URL assinada. O original fica no `cupons-upload` até o job `limpar-fotos` (3 h depois da emissão), para um 2º PUT na mesma `url_upload` ser recusado (P-108) | Revisão do código das telas (Fase de telas) + teste: `cupom processar` depois de `expira_em` → `upload_expirado`; o mesmo `foto_id` duas vezes → `foto_ja_processada`; 2º PUT na `url_upload` → recusado (`ataque cupom`, S03-A4) |
| 5 | **Foto só por URL de 60 s** | Nenhum serviço devolve caminho, bucket ou ID de Storage: a foto é identificada por `foto_id` (uuid). O participante nunca recebe a foto de volta (o passo 2 mostra a prévia local do arquivo). O auditor só a recebe pelo `moderacao foto`, registrado em `photo_views`. O QR que o navegador do auditor lê da foto (M5) não é gravado nem enviado | URL lida depois de 61 s → recusada; listar a pasta de outro usuário → vazio |
| 6 | Nome do participante reduzido para a equipe | O auditor vê "Carlos M." (também nas contas ligadas da ficha, M16) e a logística vê "Juliana P." na lista; o nome completo aparece só no `logistica ver` | Matriz por papel |
| 7 | Nada interno para o participante | Ele nunca recebe risco, sinais, página obrigatória, amostra, `sinaliza_conta`, hashes, `qr_url` nem o motivo interno do cancelamento. Status da conta: o bloqueio e a sinalização viram o mesmo `conta_restrita` (§4.5); `conta_sinalizada` é só da equipe (L3, M7) | Teste das saídas do participante contra a lista de chaves proibidas, e nenhuma saída do participante com `conta_sinalizada` |
| 8 | Erros sem dado pessoal | Os códigos vêm do §1.3. `details` e `hint` nunca passam. Nenhuma mensagem repete e-mail, CPF ou chave digitada | Varredura das saídas de erro dos roteiros |
| 9 | Sessão, token do cadastro e segredo do TOTP fora do JavaScript | Sessão e token do cadastro ficam em cookie `HttpOnly`. O QR do TOTP em SVG (`qr_svg`, que contém o segredo) é entregue uma vez, só exibido e não se repete | Teste: segundo `admin mfa iniciar` não devolve o fator anterior |
| 10 | Sem dado pessoal na URL | Rotas e parâmetros usam só id ou protocolo; CPF, e-mail e chave nunca vão em query string | Revisão das rotas (Fase de telas) |
| 11 | Toda visão sensível deixa rastro (Marco Civil) | `photo_views`, `receipt_opens` (abrir por protocolo), abertura da ficha do participante (M16, na auditoria), leitura do endereço, `access_logs` deduplicados por hora, nos serviços listados no §1.1 (os que ainda não registram dependem da P-146). Se o registro de acesso falhar, a ação é recusada (`tente_novamente`), inclusive a do participante | Roteiros 2 e 3 conferem as linhas; o caminho do serviço até `access_logs` é a P-149 |
| 12 | Nome da loja sem CPF | A loja aparece pela razão social **sem a sequência de CPF** (MEI); sem nome conhecido, só o CNPJ (K3, H2, A7, M4) | Varredura da regra 1 nas saídas que trazem `loja` |

---

## 5. Divergências do protótipo assumidas por este contrato

| Protótipo | Contrato | Base |
|---|---|---|
| Código por SMS, 6 campos (1081–1082) | E-mail, 10 dígitos, campo único com colar (V1) | A.2; decisão vigente |
| "E-mail ou CPF" (1112) | Só e-mail (E1) | Decisão vigente |
| Celular obrigatório no cadastro (1067) | Opcional (C1, C3, F1) | R5 (Dia 0) |
| Bloqueio "com alerta por e-mail" (1116) | Alerta no sino (`login_tentativas`) | A.2 |
| Chave só numérica (1272, 1275) | Alfanumérica, letras maiúsculas (K2) | A.2 (M1) |
| "Cadastrado em 12/10 por outra conta" (1213) | Mensagem única, sem data nem autor (K4) | A.4 |
| Emissão "dd/mm" (1216, 1246) | Mês/ano (K3, H2) | A.2 |
| Teto fixo de 30 pontos (752) | `regras.max_pontos_cupom`; nulo = sem teto e sem frase (S4, K11) | A.2 |
| "3,8 MB → 412 KB", 1 foto, "Imagem legível" (1231–1232) | Foto comprimida no navegador (JPEG, até 2.000 px e 3 MB), tamanho real; até `max_fotos_cupom`; "Foto recebida" no lugar de "Imagem legível", porque o servidor não avalia a legibilidade (K8 a K10) | A.2; §4 S1 |
| "Na maioria dos casos é na hora" (987) | "Normalmente em até 48 h" (`prazo_analise_h`) | A.2 |
| "Retirar em loja parceira" (1321) | Só "Receber em casa" (P3) | Decisão vigente |
| Endereço pré-preenchido na conta de demonstração (1323–1324) | Nunca pré-preenchido (P3) | §4 regra 3 |
| Resgate sem senha (1341) | Senha pedida de novo (P4) | v3 §3.1 |
| Excluir conta na hora; "Baixar meus dados (JSON)" na tela (1382, 1390–1400) | "Pedir meus dados" e "Excluir minha conta" só registram o pedido e mostram o prazo; o atendimento é um comando da administração (F3, F4) | v3 §3.1; §4 S6 |
| "Enviar novamente" leva ao cupom inteiro (1360) | Reenvio pelo protocolo: só foto nova, itens congelados (K6) | §4 S5 |
| Fila com nomes e escolha livre (1468) | Fila única por risco, com contagem total e por sinal; "Próximo cupom" por sorteio entre os 10 primeiros, com filtro opcional por sinal; "Abrir por protocolo" com motivo livre (M1–M3); ficha do participante (M16) | v3 §3.3; §4 S4, S7 |
| "Consultar SEFAZ" (1477, 1496) | Página pública de consulta da UF (`consulta_uf`) ou endereço impresso no cupom, "Copiar chave" e resultado confere / diverge / não consegui (M8 a M12) | A.2; sem SEFAZ; §4 S3 |
| Linha do tempo do resgate (1331) | Igual, com `cancelado`; enquanto `solicitado`, "Solicitado ✓ · Aprovado em andamento" (P6, H4) | §4 S8 |
| "Fraudes barradas", cupons por dia em 14 dias, "Participação por UF", funil, tempo médio e % de aprovação da fila (1439, 1442, 1443, 1446, 1449–1451) | Fora da abertura; KPIs do instantâneo de 60 s (D1) | §4 S9; §4.5 |
| Risco alto a partir de 70 (1464) | Risco alto a partir de 40, soma dos pesos dos sinais (§1.3) | §4.4 |
| Auditoria legível (1530) | Lista simples por período: hora, autor, código da ação e alvo (U1) | §4 S9 |
| "Risco baixo aprovado sozinho", "92% automáticos" (1449, 1466) | Todo cupom passa pelo auditor; o card da fila mostra os pendentes (D6) | A.2 |
| Dashboard aberto à moderadora (1407) | Dashboard para leitura e gestão; o auditor entra pela moderação (Q6) | v3 §3.3 |
| Cupom desenhado (1471) | Foto real por URL de 60 s (M5) | v1.4 §3 |
| KPIs que sobem sozinhos (1456) | Atualizados a cada 60 s (D7) | A.2 |
| Barra de demonstração, roteiro, código 482913, "Simular cupom repetido", "Usar foto de exemplo" | Removidos | A.2 |

---

## 6. Conferência do contrato (Dia 6)

1. Cada linha do §2 tem serviço com schema Zod de entrada e de saída exportado por `@baly/core`. A saída `--json` do roteiro correspondente tem exatamente os campos da coluna "Recebe".
2. Cada código usado no §2 existe em `mensagens` (teste: nenhum código sem texto, nenhum texto sem código), e nenhum código da lista "Saíram" do §1.4 aparece em `mensagens` ou numa saída.
3. Teste rápido: um projeto Next.js 16 fora do repositório importa `@baly/core` e chama `regras` (público), `cartela` (participante) e `cupom checar-chave` (com a chave extraída por `lerQr`), recebendo `Resultado<T>` tipado.
4. As lacunas marcadas como Sprint estão fechadas ou cortadas, com registro no relatório; as de Ferramentas estão listadas no relatório "o que falta".

**Resultado da conferência de 28/10 (v1.6, `main` em `080da7c`):**
- **Item 1:** os 64 serviços têm esquema Zod de entrada e de saída; todos exportados por `@baly/core`, menos os do `avisos marcar-lidas` (definidos dentro do serviço, em `conta/avisos.ts`: pendência nova da frente A, sem efeito na tela, que só manda `ate_id`). As colunas "Envia", "Recebe" e "Erros" foram acertadas com o código nesta versão (campos novos, nulos, códigos que chegam em `campos`, `tente_novamente` do registro de acesso). A comparação com a saída `--json` de cada roteiro fica para o aceite (Dia 7).
- **Item 2:** `mensagens.ts` tem texto para os 105 códigos do §1.3 (os 104 da conferência e o `idem_reutilizado`, da P-130) e nenhum a mais (o `satisfies` e o `erros.test.ts` garantem); nenhum código da lista "Saíram" aparece. O `cep_invalido` é emitido pelo `endereco cep` (correção da frente U de 28/10).
- **Item 3:** feito pela frente U em 28/10: um projeto Next.js 16 fora do repositório importou o `@baly/core` e chamou 3 serviços no `next start`. O que ele ensinou está no guia do front (§3.1 e §3.3): Next ≥ 16.4.1, `tsconfig`, `server-only` e os módulos que podem ir ao cliente.
- **Item 4:** as 28 lacunas de Sprint estão fechadas (§3).
- **Entregue nos PRs do Dia 6:** P-148 (`sessao_encerrada` no registro de acesso), P-130 (`idem`, `repetido` e `idem_reutilizado` no `estoque repor` e no `premios criar`), P-154 (falhas passageiras do banco, §1.4) e `cep_invalido` no `endereco cep`.
