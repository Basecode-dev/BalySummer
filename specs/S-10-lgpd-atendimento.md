# S-10 · Atendimento LGPD pela gestão (P-298, 12/11)

**Pedido do responsável (12/11):** chegou um pedido LGPD na produção e ninguém sabia onde ver nem como atender. A
gestão passa a atender pelo painel. **Decisões (12/11, as quatro recomendações):**

1. **Acesso:** a gestão clica "Liberar a cópia". O titular recebe aviso no sino e e-mail só com o protocolo, entra no
   site, confirma a senha e baixa o arquivo em Regulamento > Seus dados até o **fim do 7º dia** (São Paulo). A gestão nunca vê os dados. Sai
   a `lgpd_export` (a gestão recebia tudo); entra a `lgpd_meus_dados`, do próprio titular.
2. **Exclusão, resolvida no atendimento:** cancela os brindes que ainda não saíram (`disponivel`, `solicitado`,
   `aprovado`, `separado`); cupom na fila: a tela mostra os protocolos e a gestão decide antes; brinde `enviado`: espera
   a entrega; brinde `entregue`: apaga endereço, celular e texto de correção e guarda o registro mínimo (brinde, datas,
   rastreio). **Confirmar com o jurídico da Baly** se a entrega precisa guardar nome e CPF (IRRF, prestação de contas).
   Conta sinalizada ou bloqueada: recusa (a gestão responde com motivo). Pedido de acesso do mesmo titular ainda não
   entregue (pendente, ou liberado e não baixado no prazo): recusa (libere e espere o download ou o fim do prazo). Os
   avisos do sino e os tokens de uso único do Auth saem com a conta.
3. **Responder sem atender** (só exclusão): motivo de lista fixa, sem texto livre; o titular vê o motivo no site.
4. **Avisos:** alerta à gestão no pedido novo e em cada atendimento (P-105: os dois); contador de pendentes no menu;
   prazo em até 3 dias em destaque; titular avisado (sino e e-mail só com protocolo) ao liberar e ao responder; na
   exclusão, e-mail enviado pelo serviço **antes** de trocar o e-mail no Auth.

Fica para a P-102 (sem decisão): fotos dos cupons, HMAC do CPF, aparelho e IP. O arquivo do titular **não** traz os
registros de acesso (IP): só o encarregado, por pedido (skill LGPD §4.1, S-08); o texto `sobre` do arquivo diz isso.

## Banco (migração `lgpd_gestao`, frente B)

`lgpd_requests`: `status` em (`pendente`, `executado`, `respondido`); colunas novas `disponivel_ate`, `baixado_em`,
`resposta_motivo` (`analise_de_fraude` | `obrigacao_legal`), `login_encerrado_em`. Participante lê (GRANT) também
`disponivel_ate`, `baixado_em` e `resposta_motivo`. `redemptions.dados_apagados_em`: o endereço pode faltar só no
pedido apagado pela LGPD. Todas `security definer`, `search_path = ''`, só `service_role`, travas perfil → pedido →
resgates (por id) → produto de resgate.

| Função | Quem | Faz | Recusas (código SQL) |
|---|---|---|---|
| `lgpd_request_create` (muda) | titular | como hoje + alerta `lgpd_pedido_criado` | as de hoje |
| `lgpd_requests_list(p_actor, p_session_id, p_antes_de, p_limite)` (muda) | gestão | itens com `protocolo, tipo, status, em, prazo_ate (date), executado_em, disponivel_ate, baixado_em, resposta_motivo, login_encerrado_em`; mais `pendentes`, `vencendo` (prazo em até 3 dias), `vencidos` e `a_concluir` (exclusão feita com o acesso ainda não encerrado) | `forbidden` |
| `lgpd_request_detail(p_actor, p_session_id, p_protocolo)` (nova) | gestão | o pedido, `executado_por_nome`, `login_encerrado_em`, `conta` (`ativa`/`sinalizada`/`bloqueada`/`excluida`), `acesso_pendente`, `cupons_na_fila` (até 50 + total), `brindes_a_caminho`, `brindes_a_cancelar` [{protocolo, status}], `brindes_entregues`; sem dado pessoal | `forbidden`, `invalid_input`, `lgpd_request_not_found` |
| `lgpd_liberar(p_actor, p_session_id, p_protocolo)` (nova) | gestão | acesso pendente → `executado`, `disponivel_ate` = fim do 7º dia em São Paulo; sino `lgpd_liberado`; e-mail `lgpd_liberado`; alerta | `lgpd_wrong_type`, `lgpd_request_not_pending` (respondido), `lgpd_holder_deleted`; já executado → `repetido: true` |
| `lgpd_anonymize(p_actor, p_session_id, p_protocolo)` (muda) | gestão | cancela brindes não saídos, apaga dados pessoais dos resgates e do perfil, bloqueia, encerra sessões, `executado`, alerta; devolve `user_id`, `repetido`, `login_encerrado`, `cancelados` | `lgpd_wrong_type`, `lgpd_request_not_pending` (respondido), `lgpd_account_flagged`, `lgpd_account_blocked`, `lgpd_access_pending` (acesso pendente, ou liberado e não baixado no prazo), `receipt_pending`, `redemption_in_transit` |
| `lgpd_login_encerrado(p_actor, p_session_id, p_protocolo)` (nova) | gestão | confere no `auth.users` o e-mail trocado (`excluido-<uid>@excluido.invalid`) e o ban, alinha `auth.identities` e grava `login_encerrado_em` | `lgpd_wrong_type`, `lgpd_request_not_pending`, `lgpd_login_not_closed` |
| `lgpd_responder(p_actor, p_session_id, p_protocolo, p_motivo)` (nova) | gestão | exclusão pendente → `respondido` com motivo; sino `lgpd_respondido`; e-mail `lgpd_respondido`; alerta | `invalid_input`, `lgpd_wrong_type`, `lgpd_request_not_pending` |
| `lgpd_meus_dados(p_user_id, p_session_id, p_protocolo)` (nova) | titular | o próprio pedido de acesso liberado e no prazo → `{ok, protocolo, gerado_em, dados}` (cifras como estão); grava `baixado_em` e audita; 5 por dia | `lgpd_request_not_found` (inclusive de outra pessoa), `lgpd_wrong_type`, `lgpd_request_not_released`, `lgpd_download_expired`, `{ok:false, motivo:'rate_limited'}` |

E-mail na fila (CHECK `email_saida_dados_validos`): `lgpd_liberado` `{protocolo, disponivel_ate}` e `lgpd_respondido`
`{protocolo}`. Sai `lgpd_export` (DROP).

## Núcleo, CLI e site (frentes A e U)

- `admin.lgpdListar` (prazo como fim do dia em São Paulo, como o `conta.perfil`; totais), `admin.lgpdVer`,
  `admin.lgpdLiberar`, `admin.lgpdExcluir` (SQL → e-mail de exclusão direto pelo transporte, se houver → Auth: e-mail
  `excluido-<uid>@excluido.invalid` confirmado e ban → `lgpd_login_encerrado`; repetir conclui o que faltou),
  `admin.lgpdResponder`; `conta.lgpdPedidos` (sem decifrar CPF) e `conta.lgpdBaixar` (senha + Turnstile; decifra cada
  campo e devolve `null` no que não decifrar; arquivo com `sobre` e `dados`). Papel: só gestão nos `admin.*`.
- CLI: `admin lgpd listar|ver|liberar|excluir|responder`; `conta lgpd-pedidos`, `conta baixar-lgpd --saida <arquivo>`
  (nunca imprime os dados).
- Site: `/admin/lgpd` (totais, prazo em destaque, protocolo leva ao detalhe), `/admin/lgpd/[protocolo]` (ações com
  `Folha`; a exclusão pede digitar o protocolo); contador no menu; bloco "Seus dados" com situação, prazo, "Baixar" e o
  motivo da resposta.

## Aceite (testes vistos falhar antes)

pgTAP `018_lgpd_atendimento` (reescrito para o fluxo novo; `012` e `027` acompanham): cada recusa da tabela; liberar → sino, e-mail na fila, alerta, `disponivel_ate`; baixar só o
próprio, só liberado e no prazo, 5 por dia, `baixado_em`; exclusão cancela os brindes não saídos (estoque e eventos),
recusa com cupom na fila, brinde enviado, acesso pendente e conta sinalizada; apaga endereço e celular do brinde
entregue; `login_encerrado` só com o Auth trocado; responder com motivo fixo; GRANTs e matriz de funções. Vitest dos
serviços (dublês), da decifra tolerante e dos e-mails; testes do site (estados e ações). **Pode cair:** nada do §6.

**Textos novos** (sino, e-mails, motivos, `sobre` do arquivo, confirmações): aprovação do responsável no PR.
