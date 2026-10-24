---
name: lgpd-dados-pessoais
description: Tratamento de dados pessoais e obrigações legais de dados no Vai de Baly (LGPD, Marco Civil da Internet, ECA Digital, transferência internacional da ANPD). Use ao coletar, guardar, exibir, exportar ou apagar CPF, nome, nascimento, e-mail, celular, endereço, IP, identificador de aparelho ou fotos de cupom; ao implementar criptografia e HMAC do CPF, máscaras, consentimentos, "Baixar meus dados", "Excluir minha conta", retenção e anonimização, registros de acesso (6 meses), exportação fiscal, verificação de CPF ou de idade, logs sem PII, acesso do painel a dados pessoais ou resposta a incidente.
---

# LGPD e dados pessoais

Princípios que guiam toda decisão: **necessidade** (coletar o mínimo), **finalidade** (só para a campanha),
**segurança** e **transparência**. Decisões jurídicas (bases legais, prazos de retenção, textos) são da Baly e do
encarregado (DPO): se faltar definição, pergunte; não invente.

## 1. Inventário (manter atualizado)

| Dado | Onde | Proteção | Quem vê no painel | Retenção (proposta) |
|---|---|---|---|---|
| Nome | `profiles.nome` | RLS | Auditor, logística, gestão | Fim da campanha + J6 |
| CPF | `profiles.cpf_enc` + `cpf_hash` | AES-GCM + HMAC | Só mascarado (`***.456.789-**`) | Idem |
| Nascimento | `profiles.nascimento` | RLS | Ninguém (só checagem de idade) | Idem |
| E-mail | `auth.users` | Supabase Auth + RLS | Gestão (busca) | Idem |
| Celular | `profiles.telefone_enc` | AES-GCM | Mascarado; completo só no botão do WhatsApp (gestão) | Idem |
| Endereço | `redemptions.endereco_enc` | AES-GCM | Logística | Entrega + prazo de reclamação |
| Fotos de cupom | Storage `cupons` (privado) + **cópia diária** na org de backup separada (produção, v2.0 D41) | URL assinada de 60 s, registrada em `photo_views` | Auditor (cupom reservado ou aberto com motivo) | 90 dias após fim dos resgates (A7), original e cópia |
| Cadastro pendente | `private` (até a confirmação do código) | AES-GCM | Ninguém | **24 h**; o usuário do Auth é apagado junto |
| URL do QR enviada pelo cliente | **Não é guardada** (pode trazer o CPF do consumidor); fica só a chave | — | — | — |
| IP, aparelho (sinais) | `*_hash` | HMAC com `SIGNALS_HMAC_KEY` e prefixos | Ninguém (só sinais de risco) | Fim da campanha + 30 dias |
| **IP de acesso (Marco Civil)** | `access_logs` (uma linha por usuário, IP e hora): HMAC do IP para deduplicar + IP cifrado | Cifra selada (v2.0 LGPD-02), schema privado | Ninguém; só gestão **mediante ordem judicial**, com auditoria | **6 meses** (obrigação legal, art. 15 da Lei 12.965/2014) |
| Resultado do Serpro (se O14) | `profiles.cpf_verificacao` | RLS | Gestão | Fim da campanha |
| Consentimentos | `consents` (só inserção) | RLS | Gestão | Enquanto houver obrigação de comprovar |

Campo novo com dado pessoal = linha nova nesta tabela **e** na política de privacidade.

## 2. Criptografia

- **AES-256-GCM** (`node:crypto`) **com AAD** (`tabela.coluna:id`, v2.0 LGPD-02), IV aleatório de 12 bytes por
  valor, formato `v1:<iv>:<cifra>:<tag>` em base64. Chave de 32 bytes em variável de ambiente do servidor, **com
  versão** (`v1`, `v2`) para permitir rotação. Trocar o AAD faz a decifração falhar (teste obrigatório).
- **CPF para unicidade e busca:** `HMAC-SHA256(pepper, cpf_só_dígitos)`, com versão. Hash sem chave não protege CPF
  (dá para testar todas as combinações).
- Funções em `packages/core/src/cripto/` (frente A), só no servidor; nunca no cliente; nunca chave no banco. O
  endereço do resgate é cifrado pelo serviço, nunca recebido cifrado do cliente.
- Descriptografar só onde a tela precisa e o papel permite.

## 3. Exibição e minimização

- Máscaras do protótipo: CPF `***.456.789-**`, celular `(11) 9****-4821`, para participante **e** equipe.
- Endereço só pedido no resgate; nascimento só para checar idade; nada de campo "por precaução".
- Server Components passam ao cliente só os campos exibidos.
- Fotos nunca em URL pública, log, e-mail ou exportação CSV.
- Exportações do painel (CSV) sem CPF completo; endereço só na exportação da logística; toda exportação vai para `audit_log`.

## 4. Logs, erros e terceiros

- Proibido em log, Sentry, analytics e URL: CPF, e-mail, celular, endereço, nascimento, foto, IP em claro.
- Sentry com `sendDefaultPii: false` e `beforeSend` que remove campos sensíveis.
- Suboperadores (Supabase, Vercel, Resend para os códigos de e-mail (S10), Cloudflare, Sentry, GitHub; o Google
  Workspace só se enviar e-mail a participantes; e, se O14, Serpro) listados na política de privacidade. Serviço novo que recebe dado
  pessoal precisa de aprovação da Baly.
- **Transferência internacional (Resolução CD/ANPD 19/2024, V11):** desde 23/08/2025, enviar dado pessoal a fornecedor
  estrangeiro exige as **cláusulas-padrão da ANPD** (ou outro mecanismo legal) no contrato. Vercel, Resend, Google,
  Sentry, Cloudflare e Supabase são estrangeiros: o DPO da Baly confere os DPAs (J10). Não adicionar
  fornecedor estrangeiro novo sem isso.
- E-mails com **modelos só com o código**, sem link e sem dado pessoal (v2.0 LGPD-16).

## 4.1 Registros de acesso (Marco Civil, art. 15, V27)

- A Baly, como provedora de aplicação com fins econômicos, **deve guardar por 6 meses**, em sigilo e ambiente seguro, os
  registros de acesso: **IP, data e hora, fuso** (o STJ inclui a **porta de origem**, que a Vercel não informa: parecer J9).
- Implementação: `log_access_srv` (só `service_role`, com a sessão conferida; o participante não grava o próprio
  registro) no login, envio, resgate e decisões da equipe → `access_logs` deduplicado por usuário, HMAC do IP e hora,
  com o IP **cifrado** (cifra selada, v2.0 LGPD-02), data e hora em UTC e fuso. Retenção de 6 meses (v2.0 BD-02:
  partições mensais apagadas por `DROP PARTITION`, salvo *legal hold*).
- Base legal: cumprimento de obrigação legal (LGPD art. 7º, II). Por isso **a exclusão de conta não apaga esses
  registros** antes de completar os 6 meses.
- Leitura só pela gestão, **mediante ordem judicial**, com registro na auditoria. Nunca em log, Sentry ou painel comum.

## 5. Consentimentos

- Tabela `consents` só de inserção: `tipo` (regulamento, privacidade, marketing), `versao`, `concedido`, `at`, `ip_hash`.
- Regulamento + privacidade: obrigatórios no cadastro. Marketing: **separado, opcional, desmarcado por padrão**,
  revogável no perfil a qualquer momento (cada mudança = nova linha).
- Nova versão do regulamento/política: registrar a versão aceita; pedir novo aceite se a Baly exigir.

## 6. Direitos do titular (tela Perfil do protótipo)

- **Baixar meus dados:** JSON gerado na hora com cadastro (descriptografado para o próprio titular), consentimentos,
  cupons (sem as fotos) e resgates. Exige sessão recente; não fica salvo em lugar nenhum.
- **Na abertura (S6):** `lgpd pedir` só registra o pedido (`acesso` ou `exclusao`) e a gestão vê a lista; o
  atendimento (exportar ou anonimizar) é um comando de administração entregue até 15 dias depois da abertura, dentro
  do prazo legal (bloqueado com resgate pendente ou fraude aberta).
- **Excluir minha conta:** confirmação do protótipo → cria pedido em `lgpd_requests` → a equipe executa em até
  15 dias: anonimiza `profiles` (nome, CPF, celular, nascimento → nulos/hash irreversível), apaga fotos e endereços,
  bloqueia o login. Livro-razão, cupons e auditoria ficam **anonimizados** (prestação de contas da promoção). Os
  registros de acesso ficam até completar 6 meses (obrigação legal) e a exportação fiscal já enviada fica com a
  contabilidade da Baly.
- Correção de dados e demais pedidos: pelo canal do encarregado (DPO).

## 6.0 Dados durante o desenvolvimento (D37)

- O `BalySummer` é o desenvolvimento e **nunca vira produção**; a produção é um projeto novo, que nasce sem nenhum dado
  de teste. **No sprint de backend, só dados sintéticos:** CPF gerado com DV, e-mail `@teste.local`, fotos JPEG montadas
  em bytes por script (sem QR legível), contas marcadas `origem = 'teste'`. Toda conta da equipe usada no dev é de teste.
- Nenhum cupom, foto ou CPF real no dev, no repositório, em fixtures ou em relatórios. Exceção futura (piloto e teste
  por UF): só cupons da equipe da Baly, com CPF tarjado e consentimento escrito, apagados no fim, com contagem
  (v2.0 AC-35). `C:\Users\jay\baly-segredos\` fica fora do alcance do agente.
- Sem SEFAZ (D30): o endereço da página oficial da nota sai de `consulta_uf` (ou do endereço impresso no cupom);
  nenhum dado do participante é enviado a terceiros para conferir a nota.

## 6.1 Idade, CPF e dados fiscais

- **ECA Digital (Lei 15.211/2025, em vigor desde 17/03/2026, V10):** em serviços de acesso provável por crianças e
  adolescentes, a **autodeclaração de idade é proibida** onde a verificação é exigida. A forma de verificar a idade
  (hoje: data de nascimento, 18+) depende do parecer J4. Se menores puderem participar: consentimento dos pais
  (LGPD art. 14). Não decidir sozinho.
- **CPF no Serpro (opcional, O14, V14):** só no resgate ou em contas sinalizadas; guardar só o resultado (existe,
  nome e nascimento conferem), nunca a resposta inteira.
- **Exportação fiscal (V33):** CPF completo, nome, prêmio, valor de mercado e data, para o IRRF se aplicável. Só a
  gestão gera, sempre auditada, em arquivo com link temporário; nunca por e-mail ou chat.

## 7. Retenção e fim da campanha

- Jobs: cadastros pendentes com mais de 24 h (o usuário do Auth é apagado junto), fotos órfãs (25 h), fotos vencidas e
  suas cópias (A7), dados de `rate_limits`, `access_logs` com mais de 6 meses (v2.0 §9.3).
- No encerramento: script auditado de anonimização/exclusão, com relatório do que foi feito; backups também
  expiram no prazo combinado.

## 8. Incidente de segurança

- Suspeita de vazamento: conter (revogar chaves, bloquear acesso), preservar evidências (logs, `audit_log`), avisar a
  Baly e o DPO **imediatamente**.
- A comunicação à ANPD e aos titulares tem prazo curto em regulamento (conferir com o DPO o prazo vigente; a
  resolução atual fala em 3 dias úteis). Manter registro do incidente.
