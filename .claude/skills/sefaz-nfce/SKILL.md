---
name: sefaz-nfce
description: Consulta de situação de NFC-e na SEFAZ no Vai de Baly (BRIEFING D29, §4.6). Use ao criar ou alterar o cliente da SEFAZ (web service NFeConsultaProtocolo 4.00, SOAP, mTLS com certificado e-CNPJ A1), a tabela sefaz_endpoints, o mapeamento de cStat, a fila de nova consulta, o limite contra consumo indevido (cStat 656), a chave sefaz_ativo, os sinais "nota autorizada/cancelada/não encontrada/incoerente" para o auditor, o teste por estado da Fase 3 ou o manuseio do certificado.
---

# SEFAZ: consulta de situação da NFC-e

**Papel (D29):** apoio ao auditor. A consulta diz se a nota **existe e está autorizada**. **Nunca aprova nem reprova
cupom sozinha** e nunca bloqueia o envio do participante. Ela **não traz os itens**; os itens continuam conferidos pela
foto.

## 1. O serviço

- Web service **`NFeConsultaProtocolo` versão 4.00** (SOAP 1.2) do **autorizador de NFC-e do estado** da chave (`cUF`
  nas 2 primeiras posições). Vários estados usam o autorizador virtual (SVRS); outros têm o próprio.
- **Endereços:** montar `sefaz_endpoints` a partir da **lista oficial de web services de NFC-e** de cada SEFAZ e do
  Portal Nacional. **Nunca usar URL de memória**; registrar a fonte e a data de conferência em `obs`.
- **Requisição** (conferir no Manual de Orientação do Contribuinte e nas notas técnicas vigentes na Fase 3):
  `consSitNFe` com `versao="4.00"`, `tpAmb=1`, `xServ=CONSULTAR` e `chNFe`, dentro do envelope SOAP do serviço.
- **Resposta** `retConsSitNFe`: `cStat` e `xMotivo` da consulta, `protNFe` (protocolo, `dhRecbto`, `cStat` da
  autorização) e eventos (ex.: cancelamento). Ler tudo com Zod depois do parse.

## 2. Certificado e TLS

- **e-CNPJ A1** (arquivo `.pfx`/`.p12` + senha). A3 não serve.
- **CLI (fases 0 a 8):** arquivo em `SEFAZ_CERT_PATH` (fora do projeto) e senha em `SEFAZ_CERT_SENHA`, ambos do
  `.env.local`. **Servidor (Fase 9+):** `.pfx` em base64 numa variável criptografada da Vercel (ou no Vault) + senha.
- Carregar **uma vez por processo**, só dentro de `packages/core/sefaz`, com
  `new https.Agent({ pfx, passphrase, minVersion: 'TLSv1.2', keepAlive: true })`.
- **Cadeia ICP-Brasil:** os servidores das SEFAZ usam certificados que o Node pode não reconhecer. Incluir as
  raízes/intermediárias **oficiais do ITI** (públicas, versionadas no repositório) na opção `ca`, junto com as padrão.
  **Proibido `rejectUnauthorized: false`** (skill `seguranca-web`).
- **Nunca** logar, imprimir, devolver em erro ou mandar ao Sentry o certificado, a senha ou o conteúdo do `pfx`.
  Mensagens de erro de TLS são resumidas ("falha de certificado") antes de qualquer log.
- **Validade:** registrar a data de vencimento em `settings` na Fase 3; job alerta **30 dias antes**.

## 3. Regras de consulta (evitar `cStat 656`, consumo indevido)

- **Uma consulta por chave.** O resultado fica em `receipts.sefaz_*` e não é refeito sem motivo.
- Novas consultas só quando:
  - **SEFAZ indisponível/timeout:** espera crescente (5 min, 30 min, 2 h, 6 h);
  - **"não consta":** 2 h e 12 h depois (NFC-e em contingência pode demorar), depois vira alerta;
  - **botão "Consultar SEFAZ" do auditor:** no máximo **1 vez por hora por chave**.
- **Limite por estado** (`settings.sefaz_limite_por_uf_min`) e consultas da fila em lotes pequenos.
- **`cStat 656`** em qualquer resposta: pausar aquele estado por 1 h (`sefaz_endpoints.bloqueado_ate`) e alertar.
- **`settings.sefaz_ativo = false`** desliga tudo na hora (runbook, BRIEFING §10.1).
- **Timeout curto** (`sefaz_timeout_ms`, ~4 s) e tamanho máximo de resposta.

## 4. Fluxo assíncrono

```
submit_receipt → sefaz_situacao = 'pendente', sefaz_proxima_em = agora
   ├─ tentativa imediata: na CLI, logo após o envio; no site (Fase 9), em after() da Server Action
   └─ fila: `pnpm cli sefaz fila` (fases 0–8) / job agendado (Fase 7+) pega lotes por sefaz_proxima_em
        → record_sefaz_result(...) grava situação, cStat, protocolo, datas e recalcula sinal e score
```

O participante **nunca espera** a SEFAZ. O auditor vê o sinal quando ele chega.

## 5. Mapeamento para sinais (conferir os códigos no MOC vigente)

| Situação (`sefaz_situacao`) | Quando | Sinal para o auditor |
|---|---|---|
| `autorizada` | Protocolo de autorização (ex.: `cStat` 100), `tpAmb = 1`, chave igual à enviada, `dhRecbto` no período | ✓ "Nota autorizada na SEFAZ" (reduz o risco) |
| `cancelada` / `denegada` | Evento de cancelamento homologado (ex.: 101) ou uso denegado (ex.: 110, 301, 302) | ! alerta forte |
| `nao_encontrada` | "Não consta na base" (ex.: 217) após as novas consultas | ! alerta |
| `incoerente` | Autorizada, mas com data fora do período, ambiente errado ou chave divergente | ! alerta |
| `indisponivel` | Serviço paralisado (ex.: 108/109), *timeout*, erro de rede | Neutro; nova consulta agendada |
| `sem_consulta_uf` | Estado que não aceita consulta com certificado de terceiro (Fase 3) | Neutro |
| `pendente` | Ainda não consultada | Neutro |

Código não mapeado → `indisponivel` + alerta para a equipe com `cStat` e `xMotivo` (sem a chave completa).

## 6. Fase 3: teste por estado

1. Com os cupons reais do responsável (`C:\Users\jay\baly-segredos\cupons-teste\`), **uma consulta por chave**.
2. Para cada estado, registrar em `sefaz_endpoints`: `aceita_terceiro` (sim, não, parcial), `tempo_medio_ms` e `obs`
   (códigos recebidos).
3. Entregar o **relatório por estado** ao responsável. Estado que não aceita → `sem_consulta_uf`.
4. Nunca repetir consultas para "ver se muda".

## 7. Segurança e testes

- Parse do XML **sem DTD e sem entidades externas** (parser aprovado pela skill `dependencias-seguras`); limitar o
  tamanho da resposta; validar a estrutura com Zod.
- Testes unitários com **respostas gravadas** (fixtures sem dados pessoais) para cada situação, `cStat` 656,
  *timeout*, XML malformado e resposta enorme. Teste real só com chaves reais, contado e registrado.
- Logs só com: UF, situação, `cStat`, duração e os **6 últimos dígitos** da chave.
- CLI: `pnpm cli sefaz consultar <chave>` (respeita a regra de uma consulta por chave; `--forcar` só com confirmação e
  dentro do limite), `pnpm cli sefaz fila`, `pnpm cli sefaz relatorio-ufs`.
