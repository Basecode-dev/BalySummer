# Runbook do Vai de Baly

Procedimentos de operação para quem cuida da campanha (responsável, gestão da Baly). Cada item diz **quando usar**,
**o que fazer** e **o que nunca fazer**. Começou no Dia 6 do sprint de backend (28/10/2026) e cresce até o go-live
(skill `go-live`, que tem o checklist de lançamento e da semana de mídia).

Regras gerais: nenhuma ação na produção é feita à mão nesta máquina (D37: a produção é alterada só pelo CI); dado
pessoal nunca vai para chat, e-mail comum ou planilha; toda ação fica registrada na auditoria do painel.

---

## 1. Pedido judicial de guarda dos registros de acesso (Marco Civil, art. 15, §2)

**Quando:** chega uma ordem (polícia, Ministério Público ou juiz) pedindo que os registros de acesso de uma ou mais
contas sejam guardados por mais de 6 meses.

**Por que importa:** o job `baly_reter_acessos` (de hora em hora, migração `retencao_dados`) apaga de
`private.access_logs` tudo o que passa de 6 meses. Sem ação, os registros pedidos somem no prazo normal.

**O que fazer:**
1. Registrar o pedido (número, prazo, contas) no canal jurídico da Baly. Não copiar dados pessoais para o pedido.
2. Enquanto não existir a exceção por conta (pendência P-141), **suspender o job inteiro** na produção, pelo CI, com
   `cron.alter_job(<id do baly_reter_acessos>, active := false)`. Isso guarda os registros de **todas** as contas
   até a reativação, por isso o prazo da suspensão deve ser o mínimo necessário e anotado.
3. Pedir à frente de banco a tabela de exceção por conta (o job deixa de apagar só as contas com guarda vigente) e
   reativar o job assim que ela entrar.
4. Entregar os registros só pelo canal oficial, com o IP decifrado pelo serviço, nunca exportando a tabela inteira.

**Nunca:** apagar ou editar registros de acesso à mão; deixar o job suspenso sem prazo.

## 2. Cota de e-mails do Auth esgotada

**Quando:** pico de cadastros; o Auth recusa envios (`over_email_send_rate_limit` nos registros do serviço).

**O que acontece:** o `conta criar` responde como sempre, sem revelar quem tem conta (P-126). Quem é novo vê "código
enviado", mas o e-mail não chega até a cota voltar. O incidente fica registrado.

**O que fazer:** o SMTP é o relay do Google Workspace da Baly (cerca de 10 mil mensagens por remetente a cada 24 h):
conferir no console do Google se o limite do remetente estourou; se for o caso, acrescentar um segundo remetente
autorizado no relay (decisão da Baly) e subir o `rate_limit_email_sent` do Auth, pelo CI;
avisar no site que o código pode demorar e que dá para pedir de novo ("Reenviar código").

## 3. Limpeza de fotos parada

**Quando:** o job `limpar-fotos` não roda (P-137 define onde ele roda na produção).

**Por que importa:** desde a P-108 o original de cada foto fica no bucket `cupons-upload` até o job apagar (3 h depois
da emissão). Parado, o bucket cresce e guarda originais que podem ter localização (EXIF), quando o aparelho não
comprimiu a foto.

**O que fazer:** conferir o agendamento; rodar `job limpar-fotos --ensaiar` (só lista) e, com o ok da gestão,
`--confirmar` pelo canal da produção; olhar o tamanho do bucket.

## 4. Força bruta no código de e-mail (`/auth/v1/verify`)

**Quando:** pico de falhas de `verify` nos registros do Auth, de muitos IPs.

**Contexto:** o limite por IP do `/verify` pode ser driblado com o cabeçalho `Sb-Forwarded-For` e a chave publicável
(achado de plataforma, P-152). O risco é contido pelos códigos de 10 dígitos que valem 10 minutos.

**O que fazer:** acionar o suporte da Supabase com o relato (rascunho em `revisoes/`, fora do Git); avaliar reduzir o
prazo do código; bloquear faixas de IP no firewall, se o ataque tiver origem concentrada.
