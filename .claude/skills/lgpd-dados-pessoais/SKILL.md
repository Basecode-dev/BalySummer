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
| Fotos de cupom | Storage `cupons` (privado) + **cópia diária** em `cupons-copia` (homologação) | URL assinada de 5 min | Auditor, gestão | 90 dias após fim dos resgates (A7), original e cópia |
| IP, aparelho (sinais) | `*_hash` | HMAC | Ninguém (só sinais de risco) | Fim da campanha |
| **IP de acesso (Marco Civil)** | `access_logs.ip_enc` + data/hora UTC e fuso | AES-GCM, schema privado | Ninguém; só gestão **mediante ordem judicial**, com auditoria | **6 meses** (obrigação legal, art. 15 da Lei 12.965/2014) |
| Resultado do Serpro (se O14) | `profiles.cpf_verificacao` | RLS | Gestão | Fim da campanha |
| Consentimentos | `consents` (só inserção) | RLS | Gestão | Enquanto houver obrigação de comprovar |

Campo novo com dado pessoal = linha nova nesta tabela **e** na política de privacidade.

## 2. Criptografia

- **AES-256-GCM** (`node:crypto`), IV aleatório de 12 bytes por valor, formato `v1:<iv>:<cifra>:<tag>` em base64.
  Chave de 32 bytes em variável de ambiente do servidor, **com versão** (`v1`, `v2`) para permitir rotação.
- **CPF para unicidade e busca:** `HMAC-SHA256(pepper, cpf_só_dígitos)`. Hash sem chave não protege CPF (dá para
  testar todas as combinações).
- Funções em `lib/server/crypto.ts` com `import 'server-only'`; nunca no cliente; nunca chave no banco.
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
- Suboperadores (Supabase, Vercel, Resend, Cloudflare, Sentry e, se O14, Serpro) listados na política de privacidade.
  Serviço novo que recebe dado pessoal precisa de aprovação da Baly.
- **Transferência internacional (Resolução CD/ANPD 19/2024, V11):** desde 23/08/2025, enviar dado pessoal a fornecedor
  estrangeiro exige as **cláusulas-padrão da ANPD** (ou outro mecanismo legal) no contrato. Vercel, Resend, Sentry,
  Cloudflare e Supabase são estrangeiros: o DPO da Baly confere os DPAs (J10). Não adicionar fornecedor estrangeiro
  novo sem isso.

## 4.1 Registros de acesso (Marco Civil, art. 15, V27)

- A Baly, como provedora de aplicação com fins econômicos, **deve guardar por 6 meses**, em sigilo e ambiente seguro, os
  registros de acesso: **IP, data e hora, fuso** (o STJ inclui a **porta de origem**, que a Vercel não informa: parecer J9).
- Implementação: `log_access` em toda requisição logada (participante e painel) → `access_logs` com IP **criptografado**
  (AES-GCM), `ocorrido_em` em UTC, fuso, rota e hash do user agent. Job diário apaga o que passar de 6 meses.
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
- **Excluir minha conta:** confirmação do protótipo → cria pedido em `lgpd_requests` → a equipe executa em até
  15 dias: anonimiza `profiles` (nome, CPF, celular, nascimento → nulos/hash irreversível), apaga fotos e endereços,
  bloqueia o login. Livro-razão, cupons e auditoria ficam **anonimizados** (prestação de contas da promoção). Os
  registros de acesso ficam até completar 6 meses (obrigação legal) e a exportação fiscal já enviada fica com a
  contabilidade da Baly.
- Correção de dados e demais pedidos: pelo canal do encarregado (DPO).

## 6.0 Dados reais durante o desenvolvimento (D28)

- Cupons e fotos **reais** enviados pelo responsável para testes (podem ter CPF na nota) ficam em
  `C:\Users\jay\baly-segredos\cupons-teste\`, **nunca** no repositório, em fixtures ou em relatórios.
- Contas de teste usam dados fictícios (CPF gerado, e-mails do domínio de teste) e ficam marcadas `origem = 'teste'`.
- Na Fase 11, **tudo** o que foi criado no projeto de produção durante o desenvolvimento é apagado.
- A SEFAZ é órgão público e recebe só a chave de acesso; não é suboperador de dados pessoais do participante.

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

- Jobs: contas não confirmadas há 7 dias, fotos órfãs (24 h), fotos vencidas e suas cópias (A7), dados de
  `rate_limits`, `access_logs` com mais de 6 meses.
- No encerramento: script auditado de anonimização/exclusão, com relatório do que foi feito; backups também
  expiram no prazo combinado.

## 8. Incidente de segurança

- Suspeita de vazamento: conter (revogar chaves, bloquear acesso), preservar evidências (logs, `audit_log`), avisar a
  Baly e o DPO **imediatamente**.
- A comunicação à ANPD e aos titulares tem prazo curto em regulamento (conferir com o DPO o prazo vigente; a
  resolução atual fala em 3 dias úteis). Manter registro do incidente.
