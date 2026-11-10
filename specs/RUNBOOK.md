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

**O que fazer:** desde 09/11 o SMTP principal é o Google Workspace da Baly (relay ~10 mil por dia; Gmail comum ~2 mil)
e a Resend é a reserva (gratuita: 100 por dia). Se o Google recusar (limite do dia: erro `5.4.5` nos registros do
Auth), **alternar para a Resend** pelo `specs/PRODUCAO.md` (a)5C (`SMTP_PROVEDOR` = `resend`, `aplicar` e deploy), e
voltar ao Google quando completar 24 horas. Se for a Resend que parou, conferir **Metrics** e **Logs** dela (cota do
plano). Nos dois casos, avisar no site que o código pode demorar e que dá para pedir de novo ("Reenviar código").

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

## 5. Mudar o banco ou a configuração da produção

**Quando:** entrou na `main` uma migração nova ou uma mudança no `supabase/config.toml` (Auth, e-mail, modelos,
Storage, API).

**O que fazer:** Actions → **Produção** → Run workflow na `main`, primeiro com a ação `plano` (só leitura: migrações
pendentes e `config diff`); conferido o registro, de novo com `aplicar`. O último passo ("Conferência da produção")
precisa terminar em "tudo certo". Roteiro completo e significado de cada item da conferência: `specs/PRODUCAO.md` (e).

**Nunca:** mudar o Auth, o banco ou o Storage da produção pelo painel do Supabase (o próximo `config push` desfaz, e a
mudança fica sem registro); rodar `supabase config push`, `db push` ou `db reset` contra a produção de uma máquina;
pôr credencial da produção num computador da equipe ou deixar um agente de IA disparar ou aprovar esses workflows.

## 6. Equipe da produção (convite, código vencido, troca de administrador)

**Quando:** falta o primeiro administrador, a primeira gestão ou a primeira logística; ou o código do convite venceu.

**O que fazer:** Actions → **Produção · primeiro administrador**, com o e-mail de trabalho, o nome e o papel. Código
vencido (10 minutos): rodar de novo com o mesmo e-mail. O workflow recusa cargo já ocupado (conta ativa ou convite de
outra pessoa no prazo). Os demais da equipe entram pela gestão, quando houver a tela (P-228). Trocar o administrador:
a gestão revoga o papel do atual; só então o workflow aceita outro.

**Nunca:** gravar papel ou `adm` direto no banco; compartilhar conta da equipe; mandar o código do convite por chat.

## 7. Troca de segredo da produção

**Quando:** suspeita de vazamento, saída de alguém com acesso, ou a validade venceu (token de gestão, senha de app).

**O que fazer:** gerar o valor novo no serviço de origem (Supabase, Cloudflare, Google), trocar **nos dois lugares**
onde ele existe (segredo do GitHub e, se for o caso, variável da Vercel, com Redeploy), rodar o workflow **Produção**
com `aplicar` quando o segredo for do Auth (Turnstile, SMTP) e só então revogar o antigo. A lista de quem usa cada
segredo está em `specs/PRODUCAO.md` (b) e (c). `APP_ENCRYPTION_KEY` e `CPF_HMAC_PEPPER` **não** se trocam assim: perder
ou trocar sem migração deixa os dados cifrados ilegíveis (a rotação da chave de criptografia é `v1:…,v2:…`).

## 8. Os códigos por e-mail não chegam

**Quando:** participantes dizem que o código não chegou, sem pico de cadastros (para o pico, ver o item 2).

**O que fazer:** na Resend, **Emails** (situação de cada envio: entregue, devolvido, marcado como spam) e **Domains**
(o domínio de envio continua verificado?): rejeição (chave revogada, remetente fora do domínio verificado) ou entrega
no spam. Conferir SPF, DKIM e DMARC do domínio de envio (`specs/PRODUCAO.md` (a)5). Se a chave foi revogada, criar
outra só de envio e trocar o `SMTP_PASS` (item 7).

**Nunca:** trocar o SMTP pelo painel do Supabase (o próximo push desfaz) nem ligar o envio padrão da Supabase (só
entrega para a própria equipe do projeto e tem limite de poucos e-mails por hora).
