# Decisões do Dia 0 (24/10/2026)

Fonte única para alinhar as specs S-01 a S-08, o `CONTRATO-TELAS.md` e o `GUIA-FRONT-PARA-IA.md`. Onde uma spec
divergir deste arquivo, vale este arquivo.

## 1. Do responsável

| # | Decisão | Consequência |
|---|---|---|
| R1 | **Todos os auditores têm o mesmo nível** (sem auditor sênior) | Papéis: auditor, logística, gestão, leitura. `auditor_senior` sai na migração 1. O que era exclusivo do sênior vale para qualquer auditor, com motivo e teto |
| R2 | **Todo auditor edita prêmios e pontos dos produtos** | Com histórico, auditoria e alerta à gestão |
| R3 | **Impedidos = funcionários da Baly**: a Baly fornece a lista de CPFs | O cadastro com CPF impedido é **recusado já no cadastro**, com código `cpf_impedido` e mensagem que cita o regulamento. Não há mais nada a esconder: os funcionários sabem que não participam. A lista entra em `private.staff_impedidos` (HMAC do CPF) |
| R4 | **Não coletar o endereço dos auditores** (eles trabalham dentro da Baly) | "Conta ligada" da equipe = mesmo CPF ou mesmo aparelho. O endereço continua ligando **participantes entre si** (rede de contas no resgate) |
| R5 | **Celular do participante opcional** | Migração: `profiles.telefone_enc` aceita nulo (expandir; o CHECK do formato vale só quando houver valor). O sinal "UF do participante ≠ UF da nota" só existe quando há celular. A participação por UF no painel usa a **UF da nota** |

## 2. Técnicas (coordenador), a partir das perguntas das specs

### S-01 (conta)
- As funções de perfil, consentimento, LGPD, resumo e avisos entram na **migração 1**, não na 5: a frente A precisa delas no Dia 2.
- CPF que já aparece como confirmado na hora de confirmar: resposta `cadastro_nao_concluido`, o usuário do Auth é apagado e o dono do CPF recebe aviso no sino.
- **Escritas sem sessão** (cadastro pendente, contadores, bloqueio): exceção declarada da D34. Só `service_role`, cada uma com conferências próprias, listadas na matriz do `000_invariantes`.
- **Teto por e-mail somando todas as faixas de IP:** 50 falhas por hora → aviso no sino do titular. É defesa contra força bruta distribuída.
- **Pedido LGPD na semana:** tipos `acesso` e `exclusao`.

### S-02 (equipe e MFA)
- `admin ativar` (aceitar o convite com código + senha) entra como comando.
- **1 TOTP por pessoa na semana.** O 2º fator (reserva) e o reset pela gestão vêm antes do piloto.
- **Termo de confidencialidade e treinamento** como condição do papel: antes do piloto, não na semana.
- A equipe recupera a senha por `conta recuperar`; o TOTP continua exigido para o papel valer.
- O limite de TOTP do próprio Auth (15 por minuto por IP, não ajustável) é aceito. Sem hook (o hook é só do plano Team).

### S-03 a S-05 (chave, foto, envio, leituras)
- **`nfce_portais`:** um agente focado levanta os hosts e as páginas oficiais de consulta das 27 UFs, com fonte citada (Portal Nacional da NFC-e e SEFAZ de cada estado), na frente U, Dias 1 a 3. Será conferido com os cupons da equipe da Baly. Até lá, a UF fica `uf_sem_portal`, sem sinal, e o auditor usa "copiar chave".
- **`tpEmis`:** só 1 (normal) e 9 (contingência offline) para NFC-e.
- **`sharp` `failOn: 'warning'`** (o mais rigoroso, como a documentação do sharp recomenda para entrada não confiável) até o piloto; as recusas ficam registradas, e o valor é recalibrado com fotos reais. A S-03 deve ser alinhada.
- **Pesos iniciais do score aceitos**, inclusive `pontos_altos` (+20) e `qr_outra_nota_conta` (+30). Sem pesos negativos (CHECK).
- **Amostragem da página oficial:** 5% até 10 pontos, subindo em linha reta até 100% em 40 pontos.
- **Reenvio:**
  - conta no limite de 5 por dia;
  - "sem aumentar" vale **por SKU** (nem SKU novo, nem quantidade maior);
  - **recusado se vier com a mesma foto** (mesmo SHA-256 do original).
- **Conta sinalizada:** o envio é aceito e vai para a trilha `risco_alto`.
- **QR ilegível com chave digitada:**
  - em **conta com menos de 3 dias**: recusa no envio, com orientação para tirar nova foto com o QR visível. É defesa contra o DoS econômico na auditoria;
  - nas demais contas: sinal + página obrigatória.
- **Limite por IP:** 60 URLs de upload por hora, além das 20 por participante.
- **`cartela` e históricos:** as funções vão para a **migração 3** (a frente U precisa delas no Dia 3).
- **Leituras logadas:** por função `service_role` com a sessão conferida no banco, como na S-01. A RLS continua como segunda barreira. As leituras públicas (`catalogo`, `regras`, `premios listar` anônimo) seguem pela chave publicável.
- **Nome da loja:** razão social **sem a sequência de CPF** (MEI); sem nome conhecido, só o CNPJ.
- **Estoque exato para quem está logado:** mantido como hoje (`disponivel` no GRANT de `authenticated`).
- **ViaCEP:** entra na política de privacidade como serviço consultado (aviso à Baly).

### Divergências resolvidas entre specs e contrato
- **Códigos de erro:** vale o **contrato** (`sessao_encerrada`, `captcha_invalido`, `limite_excedido`, `servico_pausado`). A S-01 deve ser alinhada.
- **Turnstile no envio de cupom:** exigido **só em `cupom url`** (uma vez por cupom). `cupom processar` e `cupom enviar` ficam protegidos pela posse do upload emitido com Turnstile e pelos limites no banco. Pedir CAPTCHA duas vezes por cupom piora a experiência sem ganho real.
- **Validade da URL de upload:** o token do Storage vale 2 h e não dá para encurtar, então quem impõe os 5 min é `uploads_emitidos.expira_em` (S-03). O contrato deve dizer isso.
- **"Itens não conferem" passa a `permite_reenvio = false`** na **migração 3** (S-06). A S-04 só remete a ela.
- **Códigos novos** que entram no §1.4 do contrato: `reenvio_mesma_foto`, `tente_novamente`, `cpf_impedido`, `cadastro_nao_concluido`, `uf_sem_portal` e os listados pelas S-06 a S-08 (`reserva_ativa`, `foto_nao_vista`, `teto_liberacoes`, `portal_indisponivel_uf`, `conta_impedida`, `correcao_zera`, `resgate_retido`, `notas_pendentes`, `nota_divergente`, `alerta_proprio`, `alerta_nao_encontrado`, `parametro_desconhecido`, `parametro_so_migracao`).

### S-06 (moderação)
- **Valores iniciais aceitos:**
  - 10 cupons no sorteio; reserva de 5 min;
  - tempo mínimo de 8 s (20 s no risco alto);
  - 90 decisões por hora; 5 aberturas por id por hora; 10 liberações por hora; 225 fotos por hora;
  - 15 s depois do link oficial; adiamento de 60 min.

  Na semana, só mudam por migração.
- **Conta sinalizada:** na semana, os cupons dela só podem ser reprovados ou ficar na fila. Tirar a sinalização é ferramenta da gestão (antes do piloto).
- **Motivo do "abrir por id":** lista fechada + texto opcional curto, guardado fora da auditoria (sem dado pessoal).

### S-07 (resgate, logística, estoque, catálogo)
- **D43:** o **auditor** registra a conferência das notas; a **logística** só libera.
- **Nota que não confere:** o resgate fica retido e a gestão recebe alerta, sem sinalizar a conta automaticamente. Cancelar sem devolver os pontos depende do estorno do cupom (antes do piloto).
- Até **3 notas** por resgate, cobrindo o total já resgatado pelo participante.
- **Papéis:**
  - repor estoque: logística e gestão;
  - ajustar estoque: auditor e gestão;
  - cancelar resgate: logística.
- **Prêmio novo nasce inativo.** Criar e ativar são dois passos, cada um com alerta.

### S-08 (painel e auditoria)
- **"Fraudes barradas"** = cupons reprovados por motivo que sinaliza a conta + tentativas de chave já usada.
- **Participação por UF:** pela UF da nota (R5).
- **Painel:** instantâneo recalculado no máximo a cada 60 s. **Isso muda a lacuna L19 do contrato**, que pedia contadores incrementais.
- **Duas contas de gestão de teste** na semana. **Na produção, a Baly precisa de pelo menos 2 pessoas com papel de gestão**, para os alertas serem vistos por outra pessoa.
- **Falha no registro de acesso (Marco Civil) recusa a ação**, inclusive a do participante.

### Contrato das telas
- **Fila cega na moderação:** contagem por trilha + "Próximo cupom" (sorteio entre os mais antigos) + "Abrir por protocolo" com motivo. Não há lista de nomes.
- **Reautenticação no resgate:** o Turnstile é validado pelo nosso servidor, porque o Auth pula o próprio CAPTCHA com a chave secreta (confirmado no Dia 0).
- **Estado `conferencia`:** para o participante, aparece como "Solicitado ✓ · Aprovado em andamento".

## 3. Pendente com o responsável
- **Textos de erro marcados como "novo"** nas specs e no contrato: revisão junto com a aprovação das specs.

## 4. Versão simplificada (aprovada pelo responsável em 24/10/2026)

Prazo: **05/11/2026, entrega à Baly pronta para a abertura sem mídia**. A versão simplificada tira de 4 a 6 dias de
trabalho sem mexer na segurança essencial. **Onde esta seção divergir das seções 1 a 3, vale esta seção.**

### 4.1 O que não muda (segurança essencial)
- Login com e-mail confirmado por código de 10 dígitos, senha e Turnstile; equipe com TOTP e sessão de no máximo 8 h.
- D34: toda escrita passa pelo nosso servidor, com a sessão conferida no banco (`private.sessao_valida`, `private.papel`).
- RLS e GRANT de coluna em toda tabela; pontos só do banco; livro-razão; chave única por nota; 5 cupons por dia; estoque com trava.
- CPF, celular e endereço cifrados; CPF por HMAC; nada pessoal em log, URL ou erro.
- O auditor humano decide; registro de acesso (Marco Civil); produção nova na org da Baly, só pelo CI; testes e ataques antes de cada entrega.

### 4.2 Simplificações
| # | Assunto | Como fica | Sai |
|---|---|---|---|
| S1 | **Foto** | O navegador comprime (JPEG, até 2.000 px no lado maior, até 3 MB). O servidor **não decodifica imagem**: confere a assinatura JPEG, lê largura e altura no cabeçalho (marcador SOF; recusa sem SOF ou com lado maior que 2.048 px), percorre os segmentos removendo APP1 a APP13, APP15 e COM (mantém APP0 e APP14), corta o que vier depois do EOI e calcula o SHA-256 do original e do final. Código em TypeScript puro em `packages/core/src/foto/`, com testes Vitest de bytes montados à mão. `cupom processar` continua (lê de `cupons-upload`, grava em `cupons`) | `sharp`, `zxing-wasm` no servidor, processo filho, permissões do Node, `failOn`, `ZXING_WASM_SHA256` e o **projeto separado de fotos (AC-18)** |
| S2 | **QR da foto** | Não é lido no servidor. O sinal "QR da foto ≠ chave" sai do score. Na tela de moderação, o navegador do auditor pode ler o QR da foto (`barcode-detector`) e mostrar "confere / não confere" só como ajuda visual, sem gravar. A chave impressa no cupom também fica visível na foto | Sinais `qr_outra_nota*` e `qr_ilegivel` |
| S3 | **Página oficial da nota** | Tabela simples `consulta_uf` (UF → endereço da página pública de consulta da NFC-e), preenchida com fonte citada; sem linha, o auditor usa o endereço impresso no cupom. "Copiar chave" sempre. Página **obrigatória** quando: score de risco alto, **ou** cupom com 40 pontos ou mais, **ou** amostra fixa de 5% sorteada no envio (controle de qualidade, não muda prêmio). O auditor registra `confere`, `diverge` ou `nao_consegui`: aprovar exige `confere`; `diverge` leva a reprovar; `nao_consegui` adia o cupom por 60 min | `nfce_portais` com validação de host, link montado a partir do QR, amostragem que sobe com os pontos, cronômetro de 15 s, `uf_sem_portal`, `portal_indisponivel_uf` |
| S4 | **Moderação** | Uma fila só, ordenada por risco (maior primeiro) e depois pelo mais antigo; "Próximo cupom" sorteia entre os 10 primeiros dessa ordem (fila cega). Ficam: reserva de 5 min, conflito de interesse (mesmo CPF ou aparelho), teto de 90 decisões por hora, foto vista antes de decidir (`foto_nao_vista`), correção só para menos, registro de tudo, conta sinalizada só pode ter cupom reprovado ou adiado. "Abrir por protocolo" com motivo em texto livre (10 a 200 caracteres, com aviso de não escrever dado pessoal), guardado em `receipt_opens` | Trilhas separadas, tempo mínimo por cupom, tetos de fotos, aberturas e liberações por hora, lista fechada de motivos, `teto_liberacoes` |
| S5 | **Reenvio** | Identificado pelo protocolo (`cupom reenviar --protocolo`; a chave nunca vai na URL). Só uma **foto nova**; os itens ficam congelados do primeiro envio. Conta nos 5 por dia. Recusado com a mesma foto (`reenvio_mesma_foto`, pelo SHA-256 do original) | Regra "por SKU", `reenvio_aumento`, recusa de QR ilegível em conta com menos de 3 dias |
| S6 | **LGPD** | `lgpd pedir` registra pedidos de `acesso` e `exclusao`; a gestão vê a lista. O atendimento (exportar ou anonimizar) é um comando de administração entregue até 15 dias depois da abertura, dentro do prazo legal | Automação de "Baixar meus dados" na abertura |
| S7 | **Ferramentas do auditor na abertura** | Sinais calculados no envio, com pesos (sem pesos negativos): `muitos_itens` (20 unidades ou mais no cupom, parâmetro), `pontos_altos` (40 ou mais), `foto_repetida` (SHA-256 do original já visto), `chave_ja_tentada` (chave tentada antes por outra conta), `conta_nova` (menos de 3 dias), `mesma_loja_repetida` (3 ou mais notas do mesmo CNPJ no dia, pela conta), `aparelho_compartilhado` (aparelho usado por outras contas). Filtro da fila por sinal (o sorteio continua dentro do filtro). **Ficha do participante** (`moderacao ficha --protocolo`): cupons, situação, sinais e contas ligadas, com dados mascarados | **Para depois da abertura e antes da mídia:** detectores em massa, assistentes guiados, ações em lote, filtros salvos, comparação, controle de qualidade da equipe, **dupla aprovação e "loja conferida"** (eram "antes do piloto", decisão 6) |
| S8 | **Resgate** | Estados atuais do banco: `solicitado` → `aprovado` → `separado` → `enviado` (rastreio) → `entregue`, ou `cancelado` com motivo (devolve os pontos). **A conferência é a passagem `solicitado` → `aprovado`, feita pela logística**, que vê os cupons aprovados do participante. Problema na conferência: a logística cancela com motivo, a gestão recebe alerta e pode sinalizar a conta (`participante sinalizar`). **Conta sinalizada não resgata.** Para o participante, `solicitado` aparece como "Solicitado ✓ · Aprovado em andamento" | Estado `conferencia`, D43 (auditor conferindo notas), regra das 3 notas, resgate retido, `resgate_retido`, `notas_pendentes`, `nota_divergente` |
| S9 | **Painel** | Instantâneo recalculado a cada 60 s: participantes (total e hoje), cupons (na fila, aprovados e reprovados hoje), pontos emitidos, resgates por estado, estoque baixo e alertas não vistos. Alertas (edição de prêmio ou pontos, cancelamento de resgate, estoque baixo) com `alerta visto`. Auditoria em lista simples por período | "Fraudes barradas", participação por UF e auditoria legível detalhada (vão para depois) |
| S10 | **E-mail** | **Resend como SMTP do Auth para os códigos** (muda a D31), no domínio da Baly, configurado só com DNS | Configuração do relay do Google para os códigos |
| S11 | **Processo** | Uma janela de revisão do responsável por dia (18:00), um PR por frente por dia; `db push` pelo coordenador depois do merge | Janela das 12:30 |
| S12 | **Front** | O front inteiro é do colega do responsável, numa branch `front/*` (pode criar `apps/web` agora). Nossas frentes não tocam em `apps/web` até a integração (31/10) | — |

### 4.3 Pendências dos alinhamentos, resolvidas pelo coordenador
- **Contrato × specs:** o `CONTRATO-TELAS.md` é a referência das telas; nomes de campo em `snake_case`; os códigos de erro valem como estão no §1.3 do contrato, com os acréscimos e remoções desta seção.
- **Impedidos (R3):** só funcionários da Baly (saem agência e BPO de `staff_impedidos`). O texto de `cpf_impedido` é neutro e cita o regulamento, sem a palavra "funcionário". Turnstile e limites seguram a enumeração.
- **Turnstile:** em `conta criar`, `conta entrar`, `conta reenviar`, `conta recuperar` (pedir o código), `admin entrar`, `cupom url` e `resgate pedir` (este também com a senha de novo). **Não** em `conta confirmar` nem na redefinição de senha: o código de 10 dígitos e os limites do Auth já protegem.
- **Entrada da equipe:** uma etapa, resposta única para e-mail ou senha errados e para quem não é da equipe (contra enumeração); o TOTP vem depois, como segundo passo.
- **Convite:** `admin convidar` pede e-mail e CPF (uma conta por pessoa; conflito de interesse por CPF); `admin ativar` aceita o convite com código e senha. Códigos: `ja_na_equipe`, `cpf_ja_na_equipe`, `cpf_participante` (CPF já tem conta de participante), `convite_invalido`, `ultimo_gestor`, `proprio_papel`.
- **Papéis de leitura:** `estoque listar` para auditor, logística e gestão; `logistica listar` para logística e gestão.
- **Conflito de interesse:** código `conflito_interesse`; ligações da equipe por `mesmo_cpf` ou `aparelho`; entre participantes também por `endereco` (rede de contas no resgate).
- **QR do TOTP:** o servidor devolve o QR em SVG que o `mfa.enroll` do Auth já gera; o front só exibe (sem pacote gerador de QR).
- **Parâmetros:** nomes de colunas e chaves de `settings` (limites, pesos, 60 uploads por IP) são definidos pela frente B no PR da migração; as specs citam o parâmetro pelo significado.
- **`premios listar` logado:** função de leitura `service_role` na migração 5, com nome definido pela B.
- **Códigos que saem:** `uf_sem_portal`, `portal_indisponivel_uf`, `qr_obrigatorio`/`qr_ilegivel_conta_nova`, `teto_liberacoes`, `resgate_retido`, `notas_pendentes`, `nota_divergente`, `reenvio_aumento`. **Códigos que entram:** `pagina_pendente` (aprovar sem `confere` quando a página é obrigatória) e `conta_sinalizada` (resgatar com conta sinalizada).

### 4.4 Detalhes da versão simplificada (coordenador, depois da 2ª rodada de alinhamento)
- **Pesos iniciais dos sinais** (parâmetros, sem pesos negativos): `muitos_itens` 20, `pontos_altos` 20, `foto_repetida` 40, `chave_ja_tentada` 30, `conta_nova` 10, `mesma_loja_repetida` 15, `aparelho_compartilhado` 20. **Risco alto: score de 40 ou mais.** Conta sinalizada entra como o sinal interno `conta_sinalizada`, com peso igual ao limiar (sempre risco alto). O participante nunca vê score, sinais nem sinalização.
- **Página obrigatória:** colunas descritas como `pagina_obrigatoria` (sim/não) e `pagina_motivos` (`risco_alto`, `pontos_altos`, `amostra`); o nome final é da frente B. Não existe mais `trilha`. **`diverge` sempre impede aprovar**, mesmo quando a página não era obrigatória.
- **Reenvio:** chave, itens e **pontos copiados do primeiro envio** (os pontos não são relidos dos produtos). `cupom checar-chave` com a chave de um cupom próprio reprovado continua respondendo `chave_ja_usada`; o reenvio começa pelo histórico (H3), pelo protocolo.
- **QR:** saem também `foto_qr_outra_nota` e o aviso `qr_ilegivel`. `cupom checar-chave` recebe a chave; a saída não traz dados de QR.
- **LGPD:** o comando do participante é `conta pedir-lgpd` (nome do contrato). Pedido repetido do mesmo tipo com outro aberto devolve o **mesmo protocolo**, sem erro (sai `pedido_ja_aberto`). A gestão tem `admin lgpd listar` na abertura; `admin lgpd atender` (exportar ou anonimizar) chega até 15 dias depois da abertura.
- **Equipe:** sem `sem_acesso_painel` (resposta única `credenciais_invalidas`); sem Turnstile em `admin ativar` (o convite tem código); QR do TOTP em `qr_svg`. `email_indisponivel` entra na lista (convite com e-mail que já é de participante com outro CPF). `ambiente_nao_permitido` é só da CLI de desenvolvimento, fora do contrato. Alertas de papel novo, fator novo e 10 falhas de TOTP continuam, como tipos da tabela de alertas.
- **Moderação:** a ficha do participante só abre com o cupom reservado pelo auditor. Saem `--segunda-opiniao` e o sinal `contingencia` (a segunda opinião volta com a dupla aprovação, antes da mídia); NFC-e em contingência que ainda não aparece na página cai em `nao_consegui` e é adiada. Saem também os códigos `tempo_minimo`, `teto_aberturas`, `teto_fotos`, `portal_obrigatorio`, `portal_nao_confere` e `portal_intervalo`.
- **Resgate e conta sinalizada:** `participante sinalizar --protocolo <cupom ou resgate> --motivo <10 a 200>` (gestão). Resgate já aberto quando a conta é sinalizada: `logistica conferir` recusa com `conta_sinalizada`, e só resta cancelar. O texto de `conta_sinalizada` ao participante é neutro e não revela a sinalização. O alerta `estoque_baixo` nasce no `redeem` e no ajuste de estoque; o limite é parâmetro, com o valor do protótipo.
- **Painel:** indicadores do contrato trocados pelos números do S9; `auditoria visto` passa a `alerta visto`; saem as telas M14/M15 e o rótulo "Em conferência".

### 4.5 Fechamento do contrato v1.2 (coordenador)
- **Privacidade da sinalização:** o participante **nunca** recebe `conta_sinalizada`. Resgatar com conta sinalizada devolve o código neutro **`conta_restrita`** (o mesmo da conta bloqueada). O código interno da função SQL pode ser `account_flagged`, e o serviço o converte. **`conta_sinalizada` sai do contrato** e fica só como código interno da equipe (`logistica conferir`).
- **LGPD:** o nome vale como no §4.4: `conta pedir-lgpd` (participante) e `admin lgpd listar` (gestão; tela na L35). `pedido_ja_aberto` sai: o pedido repetido devolve o mesmo protocolo.
- **Painel:** D2 (série de 14 dias), D4 (funil) e as métricas extras do D6 saem da abertura e vão para depois.
- **Alertas à gestão (lista mínima, não fechada):** criar, editar, ativar, desativar ou apagar prêmio ou produto (G3, G7; R2); mudar pontos de produto; ajustar estoque (G8); repor estoque acima do parâmetro; cancelar resgate; estoque baixo; papel novo ou removido; fator novo; 10 falhas de TOTP; convite criado; mudança de configuração (sobretudo de segurança, como o CAPTCHA); conflito de interesse barrado; teto de decisões atingido. O alerta é uma marca no registro de auditoria (coluna descrita como `audit_log.alerta`; nome com a B), lido pelo painel.
- **Ficha do participante (M16):** só para o auditor com o cupom reservado; cada abertura fica registrada na auditoria; a gestão não abre a ficha.
- **`participante sinalizar`:** motivo de 10 a 200 caracteres, como os outros textos livres.
- **`sem_acesso_painel`:** não aparece na entrada da equipe (resposta única). Só fica se alguma tela já autenticada precisar dele; senão, sai.
- Aceitos como propostos pelo contrato: `idem` no `cupom reenviar`, campo `pagina` na decisão (aprovar só aceita `confere`) e o texto "Foto recebida".
- **Depois do contrato v1.3:**
  - alerta tanto para produto (G3) quanto para prêmio (G7);
  - faixa "médio" de risco de 30 a 39 (do protótipo), sem escala de 0 a 100;
  - estoque: **alerta à gestão abaixo de 5%** e rótulo **"Últimas unidades" abaixo de 8%** para o participante (os dois do protótipo, em parâmetros);
  - ao sinalizar uma conta, a mesma função acrescenta o sinal `conta_sinalizada` aos cupons dela que estão na fila, que sobem por risco; a aprovação já é barrada pela situação da conta de qualquer forma;
  - o motivo do `participante sinalizar` leva o aviso de não escrever dado pessoal e fica numa tabela própria da sinalização, fora do texto da auditoria (nome com a B);
  - `cupom checar-chave` recebe **só a `chave`**: o QR é lido no aparelho por `lerQr` (de `@baly/core`), que extrai a chave; o texto e a URL do QR nunca chegam ao servidor (como na S-03; o contrato K1/K3/L06 foi ajustado). Sem `origem` na saída;
  - **qualquer transição da logística** (conferir, separar, enviar, entregar) com a conta sinalizada recusa com `conta_sinalizada`; só resta cancelar. Motivo de cancelamento com 10 a 200 caracteres, como os outros textos livres;
  - `conta_sinalizada` tem texto para a equipe na lista de sinais e serve de filtro da fila, como os outros sinais;
  - o reenvio segue as mesmas regras de prazo da campanha e o limite diário do envio; os pontos copiados não mudam se os produtos mudaram.
- **Depois do guia do front v2.0:**
  - `reserva_ativa` com texto sem protocolo: "Você já tem um cupom reservado. Decida ou libere antes de pegar outro." (a tela já guardou a reserva);
  - códigos de ação dos alertas: `premio_criado`, `premio_editado`, `premio_ativado`, `premio_desativado`, `premio_apagado`, `produto_ativado`, `produto_desativado`, `pontos_produto_alterados`, `estoque_ajustado`, `estoque_reposto`, `estoque_baixo`, `resgate_cancelado`, `convite_criado`, `papel_alterado`, `fator_cadastrado`, `totp_falhas`, `configuracao_alterada`, `conflito_interesse_barrado`, `teto_decisoes_atingido`. O botão "Sinalizar a conta" aparece no alerta `resgate_cancelado`;
  - `contas_ligadas.situacao` na ficha: `ativo`, `sinalizado` ou `bloqueado` (só a equipe vê);
  - TOTP só pelo QR (`qr_svg`), sem chave para digitar: a equipe cadastra pelo computador e lê o QR com o celular. Chave manual pode entrar depois;
  - leitura do QR da foto no navegador do auditor depende do CORS da URL assinada do Storage: conferir na integração (31/10); sem CORS, a tela mostra "QR não lido" e nada muda na decisão.

### 4.6 Decisões do responsável no Dia 3 (25/10/2026)
- **Conta de teste com cupom (P-076):** nenhuma exceção nos gatilhos só de inserção (`points_ledger`, `photo_views`, `receipt_opens`). No dev, a persona que já tem cupom, foto ou movimento no livro-razão **não é apagada**: fica marcada como teste. O `conta apagar-teste` recusa com mensagem clara nesse caso. A produção nasce vazia (D37).
- **Schema `tests` (P-035):** fica como está, também na produção. Só o dono do banco executa o `tests.sessao`, ele fica fora da API, e o `000_invariantes` confere os privilégios no CI.
- **`consulta_uf` (P-073):** RS e RR entram (a consulta pela SVRS exige login gov.br, e o auditor usa a conta dele); AC, CE e MA ficam sem linha (página oficial só em http; o auditor usa o endereço impresso no cupom), e o CHECK de https continua.
- **Textos da moderação (P-084):** aprovados "C-n corrigido · N pontos creditados" e "C-n devolvido à fila".
