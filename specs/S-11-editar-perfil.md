# S-11 · O participante corrige o próprio cadastro (P-304, 13/11)

**Pedido do responsável e do colega (13/11):** um participante escreveu ao SAC porque cadastrou a data de nascimento
errada, e hoje só o endereço tem "Alterar". O regulamento pede no 9.6.1 que o participante mantenha "seus dados
cadastrais e endereço de entrega permanentemente atualizados na plataforma oficial". **Decisões (13/11, as quatro
recomendações):**

1. **Campos:** o participante corrige sozinho o **nome**, a **data de nascimento** e o **celular**, além do endereço (que
   já corrigia). O **CPF** fica de fora: o 5.4 permite uma conta por CPF, e o teto de 200 pontos e as faixas também são
   por CPF. Erro de CPF continua pelo atendimento. O **e-mail** também fica de fora, porque foi confirmado por código no
   cadastro.
2. **Brindes já confirmados:** a correção do endereço ou do celular vale também para os brindes em `solicitado` (ainda
   não conferidos pelo auditor), com um evento na linha do tempo do pedido. Do `aprovado` em diante, o brinde já está
   com a logística e não muda; a tela diz quantos estão nessa situação e orienta falar com o atendimento.
3. **Tela:** um botão "Editar meus dados" no cartão "Meus dados" abre uma janela no padrão da do endereço (folha de
   baixo no celular). "Alterar endereço" vira um botão visível no Perfil e ganha um atalho nas Recompensas. A frase
   "Para alterar nome, CPF ou data de nascimento, fale com o atendimento." passa a citar só o CPF.
4. **Proteção:** toda alteração pede a senha de novo e o Turnstile (ação nova `perfil` para os dados e `endereco` para o
   endereço) e avisa o participante no sino (defesa contra conta invadida desviando brinde). A auditoria guarda só
   **quais** campos mudaram, nunca os valores. Sem alerta à gestão.

**Regras que valem nas duas pontas:** a data nova passa pela regra dos 18 anos (5.1, `private.idade_ok` com o parâmetro
`idade_minima`). Se der menos de 18, a alteração é recusada **sem gravar nada**, e a tela orienta falar com o atendimento.
O nome segue a regra do cadastro: nome e sobrenome, de 3 a 120 caracteres. O celular só é trocado, nunca apagado
(o resgate exige celular), e a UF sai do DDD. Conta bloqueada ou anonimizada não edita; a sinalizada edita, como hoje
no endereço.

## Banco (migração `perfil_editavel`, frente B)

Funções `security definer`, `search_path = ''`, executáveis só por `service_role`, com `lock_timeout` de 2 s. Ordem das
travas: perfil (`for no key update`) → resgates `solicitado` do titular, por id.

| Função | Faz | Recusas |
|---|---|---|
| `set_profile_data(p_user_id, p_session_id, p_nome, p_nascimento, p_telefone_enc, p_uf)` (nova) | confere a sessão **antes** de validar a entrada; grava o nome (`btrim`), o nascimento e, quando `p_telefone_enc` vem, o celular e a UF (nulos = manter); copia o celular para os resgates `solicitado`; um evento `dados_atualizados` por resgate alterado; sino `dados_alterados` com os campos; auditoria `perfil_alterado` com `{campos, brindes_atualizados}`; sem nada mudado, devolve `alterados: []` sem efeitos | `not_authenticated`, `invalid_input` (nome fora de 3 a 120, nascimento nulo, cifra ou UF fora do formato, só uma das duas), `profile_not_found` (anonimizado), `account_blocked`; **devolvida** `{ok:false, motivo:'inelegivel'}` (menor de 18) |
| `set_profile_address` (muda, mesma assinatura) | como hoje, mais: copia o endereço (cifra e hash) para os resgates `solicitado` com entrega em casa, um evento `dados_atualizados` por resgate, sino `dados_alterados`; devolve `brindes_atualizados` (real) e `brindes_com_a_logistica` (`aprovado`, `separado`, `enviado`) | as de hoje |

Devolve `{ok, alterados: ('nome'|'nascimento'|'celular')[], brindes_atualizados, brindes_com_a_logistica}`. O evento novo
`dados_atualizados` **não muda o status** do resgate: todo leitor de `redemption_events` (linha do tempo do titular e
da equipe, resumo, contagens) tem de continuar certo com ele. `private.audit_chaves` ganha `perfil_alterado` e as
chaves novas do `endereco_definido`.

## Núcleo, CLI e site (frentes A e U)

- **`conta.alterarDados`** (novo): `{nome, nascimento, celular?, senha, turnstile}` com os esquemas do cadastro
  (`esquemaNome`, `esquemaNascimento`, `esquemaCelular`) → Turnstile `perfil` → sessão → limite `DADOS_POR_HORA` (10) →
  registro de acesso → senha (`reautenticar`) → celular cifrado com `aadDoCelular` e UF do DDD → `set_profile_data`.
  `inelegivel` vira `menor_de_idade`. Devolve `{alterados, brindes_atualizados, brindes_com_a_logistica}`.
- **`conta.definirEndereco`**: passa a devolver `brindes_atualizados` (real) e `brindes_com_a_logistica`.
- **CLI:** `conta dados --nome … --nascimento AAAA-MM-DD [--celular …]`, com a senha pela entrada padrão ou a da persona.
- **Site:** `JanelaDados` (nova, classes do colega): nome e nascimento já preenchidos (o dono já os vê na tela), celular
  em branco ("deixe em branco para manter o atual"), senha e Turnstile `perfil`; foco no primeiro campo com erro; ao
  salvar, fecha, recarrega e mostra "Dados atualizados." no Perfil. A `JanelaEndereco` passa a usar ids únicos
  (`useId`), porque as Recompensas ganham uma segunda instância. Depois de salvar o endereço, a tela mostra quantos
  brindes em conferência foram atualizados e quantos já estão com a logística. Sino com o tipo `dados_alterados`.

## Revisão de 13/11 (desvios da spec, para o ok do responsável no PR)

Três revisores independentes leram a implementação, e a correção trouxe quatro ajustes que a spec não previa:

1. **Conferência do auditor (D30, regra 17):** como o endereço e o celular de um `solicitado` agora podem mudar entre a
   abertura do pedido pelo auditor e o clique em "Confirmar", o `redemption_review_detail` trava o resgate `for share`
   (2 s), devolve `dados_atualizados_em` (aviso na tela da conferência e na CLI) e grava na abertura auditada
   (`endereco_visto`) só a versão vista. O `release_redemption` recusa com `redemption_changed` (núcleo:
   `resgate_alterado`) quando houve troca depois da última abertura de quem confirma: o auditor abre de novo e confere.
   Sem troca nenhuma, a conferência fica como era.
2. **Pedidos já com a logística e sem celular gravado** (confirmados antes da `resgate_celular`, que leem o do perfil):
   na troca do celular, recebem o celular **de antes**, para a troca não chegar à logística.
3. **Contagem "com a logística" do endereço:** só entrega em casa (a retirada não tem endereço).
4. **Janela do deploy:** o núcleo aceita a resposta antiga do `set_profile_address` (sem `brindes_com_a_logistica`) e
   do `redemption_review_detail` (sem `dados_atualizados_em`) até o `aplicar` na produção; depois volta a exigir (P-306).

Ficaram para decisão do responsável (P-307 a P-312): o nome do destinatário (a logística lê o nome do perfil na hora),
e-mail ou aviso que não se apaga na troca de dados, endereço novo só para os pedidos que usavam o endereço anterior,
"nada mudado" no celular e no endereço, a confirmação de brinde copiando o dado novo para os outros `solicitado` e o
lembrete de confirmar a entrega depois do atalho das Recompensas.

## Aceite (testes vistos falhar antes)

- pgTAP `perfil_editavel`: caminho feliz dos três campos; nada mudado sem efeito; menor de 18 recusado sem gravar
  (perfil, eventos, sino e auditoria intactos); conta bloqueada e anonimizada; sessão de outro usuário; entrada inválida;
  celular e endereço copiados **só** para o `solicitado` do próprio titular (o `aprovado` e os de outra conta não mudam);
  evento `dados_atualizados` sem mudar o status; sino e auditoria sem dado pessoal; `brindes_com_a_logistica`;
  matrizes do `000_invariantes`; leitores de `redemption_events` com o evento novo.
- Vitest: `conta.alterarDados` (ordem do pipeline, ação do Turnstile `perfil`, senha conferida pelo e-mail da sessão,
  limite, cifra com a AAD do perfil, UF do DDD, `menor_de_idade`, campo a mais recusado); `definirEndereco` com as
  contagens; `JanelaDados` e o Perfil renderizados (valores preenchidos, ação do Turnstile, frase do CPF); Server Action.
- Roteiro no dev pela CLI com uma persona: corrigir os três campos, menor de 18 recusado, endereço com brinde em
  `solicitado` e outro em `aprovado`.
