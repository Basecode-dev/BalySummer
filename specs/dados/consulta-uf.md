# `consulta_uf`: página de consulta da NFC-e por UF (P-065)

Levantamento de 25/10/2026, do coordenador, para conferência do responsável. Os dados ficam em `consulta-uf.json`, no
formato das colunas de `private.consulta_uf` (`uf`, `url`, `fonte`, `conferido_em`) mais os campos de rastreio. A
frente B carrega por migração só as linhas com `carregar: true`. As outras UFs ficam sem linha: o auditor usa o
endereço impresso no cupom e "copiar chave".

## Resumo

| Situação | UFs | Quantas |
|---|---|---|
| Confirmado no site oficial, com https (carregar) | AL, AM, AP, BA, DF, ES, GO, MG, MS, MT, PB, PE, PI, PR, RO, RR, RS, SC, SP, TO | 20 |
| Confirmado no site oficial, **só em http** (a tabela só aceita https: sem linha) | AC, CE, MA | 3 |
| Só citado em terceiros (página não vista: sem linha) | PA, RJ, RN, SE | 4 |
| Não encontrado | (nenhuma) | 0 |

**Para decidir** (pendências novas no `PENDENCIAS.md`):
- **RS e RR:** a consulta é a da SVRS, que **exige login gov.br**. Ou o auditor usa a própria conta gov.br nessas
  notas, ou a página fica sem linha e essas notas vão para `nao_consegui` quando a página for obrigatória.
- **AC, CE e MA:** a página oficial só funciona em http. Recomendação: **ficar sem linha** (o endereço impresso no
  cupom é o mesmo) e não afrouxar o CHECK de https.
- **PA, RJ, RN e SE:** conferir num navegador, junto com os cupons da equipe da Baly, antes de carregar.

## Como foi feito

- **Fontes:** o site da SEFAZ (ou do governo) de cada estado. O **Portal Nacional da NFC-e (ENCAT)** não respondeu em
  25/10/2026 (`nfce.encat.org`: conexão recusada no 443 e sem resposta no 80; o arquivo da web não está ao alcance
  do WebFetch).
  A tabela de endereços de consulta por chave da ENCAT (`urlChave`) foi lida pela cópia do projeto libnfc
  ([consulta.tsv](https://github.com/icaroraci/libnfc/blob/main/docs/enderecos/consulta.tsv), capturada em
  04/10/2026), que é de terceiros: serve de ponto de partida, nunca de confirmação.
- **Confirmado no site oficial:** a página foi aberta no host oficial, em https, e mostrou o campo da chave de 44
  dígitos; ou uma página oficial do estado liga para ela. Exceções anotadas: em RS e RR, o endereço oficial leva ao
  login gov.br da SVRS (a consulta em si não foi vista); no DF, o campo está no código da aplicação, mas não foi
  conferido se ela pede login.
- **Ferramentas, só leitura:** WebSearch e WebFetch. Como o WebFetch recusa servidores que não enviam o certificado
  intermediário e não abre http, cada endereço também foi aberto por `curl` com o Schannel do Windows (a mesma
  validação do navegador do auditor), lendo só o código HTTP, os redirecionamentos e o conteúdo da página.
- **Escolha do endereço:** o `urlChave` da ENCAT em https quando ele chega à consulta (é o que o cupom imprime e o
  estado mantém); senão, a página oficial onde o campo da chave apareceu.
- **`conferido_em`** fica nulo: é a data da conferência com os cupons da equipe da Baly (S-03). A data deste acesso
  está em `acessado_em` no JSON.
- Muitos `urlChave` da ENCAT não levam mais à consulta (404, notícia, manutenção ou certificado de outro nome): AL,
  AP, BA, CE, ES, MA, MG, PR, RR e TO; os de RN e SE estavam fora do ar. Vale avisar a Baly: o endereço impresso
  nesses cupons pode não abrir.

## Tabela

| UF | IBGE | URL para a tabela | Confiança | Carregar | Fonte | Observação |
|---|---|---|---|---|---|---|
| AC | 12 | — (só http: `http://www.sefaznet.ac.gov.br/nfce/consulta`) | confirmado no site oficial | não | SEFAZ-AC, a própria página | No https, o certificado é de `*.sefaz.ac.gov.br` |
| AL | 27 | `https://nfce.sefaz.al.gov.br/consultaNFCe.htm` | confirmado no site oficial | sim | SEFAZ-AL, a própria página | O `urlChave` abre página de manutenção |
| AM | 13 | `https://www.sefaz.am.gov.br/nfce/consulta` | confirmado no site oficial | sim | SEFAZ-AM, a própria página | Vai para `formConsulta.do`; código de imagem |
| AP | 16 | `https://www.sefaz.ap.gov.br/sate/seg/SEGf_AcessarFuncao.jsp?cdFuncao=FIS_1261` | confirmado no site oficial | sim | SEFAZ-AP, a própria página (achada na lista da Oobj) | Abre "Consulta NFC-e"; o `urlChave` dá 404 |
| BA | 29 | `https://nfe.sefaz.ba.gov.br/servicos/nfce/Modulos/Geral/NFCEC_consulta_chave_acesso.aspx` | confirmado no site oficial | sim | SEFAZ-BA, a própria página | O `urlChave` leva a uma notícia |
| CE | 23 | — (só http: `http://nfce.sefaz.ce.gov.br/pages/consultaNota.jsf`) | confirmado no site oficial | não | SEFAZ-CE, a própria página | https com certificado autoassinado na cadeia |
| DF | 53 | `https://www.fazenda.df.gov.br/nfce/consulta` | confirmado no site oficial | sim | SEF-DF, Portal de Serviços da Receita | Aplicação Angular com o campo da chave; não conferido se pede login |
| ES | 32 | `https://app.sefaz.es.gov.br/ConsultaNFCe/` | confirmado no site oficial | sim | [SEFAZ-ES, URL dos Web Services](https://sefaz.es.gov.br/url-dos-web-services) | reCAPTCHA; o `urlChave` dá 404 |
| GO | 52 | `https://www.sefaz.go.gov.br/nfce/consulta` | confirmado no site oficial | sim | SEFAZ-GO, Consulta Pública de Documentos Fiscais | Proteção contra robôs no acesso automatizado |
| MA | 21 | — (só http: `http://www.nfce.sefaz.ma.gov.br/portal/consultaNFe.do?method=preFilterCupom`) | confirmado no site oficial | não | SEFAZ-MA, a própria página | No https, certificado de outro nome; o `urlChave` dá 404 |
| MG | 31 | `https://portalsped.fazenda.mg.gov.br/portalnfce/sistema/consultaarg.xhtml` | confirmado no site oficial | sim | SEF-MG, a própria página | O `urlChave` (`nfce.fazenda.mg.gov.br`) falha no https |
| MS | 50 | `https://www.dfe.ms.gov.br/nfce/consulta` | confirmado no site oficial | sim | SEFAZ-MS, a própria página | reCAPTCHA |
| MT | 51 | `https://www.sefaz.mt.gov.br/nfce/consultanfce` | confirmado no site oficial | sim | SEFAZ-MT, a própria página | reCAPTCHA |
| PA | 15 | `https://www.sefa.pa.gov.br/nfce/consulta` | só citado em terceiros | não | ENCAT pela cópia da libnfc; TecnoSpeed | Redireciona para `app.sefa.pa.gov.br/consulta-nfce`, que não respondeu |
| PB | 25 | `https://www.sefaz.pb.gov.br/servirtual/documentos-fiscais/nfc-e/consultar-nfc-e` | confirmado no site oficial | sim | SEFAZ-PB, a própria página | O `urlChave` leva à consulta do ATF (FIS_1410) |
| PE | 26 | `https://nfce.sefaz.pe.gov.br/nfce/consulta` | confirmado no site oficial | sim | SEFAZ-PE, a própria página | reCAPTCHA |
| PI | 22 | `https://www.sefaz.pi.gov.br/nfce/consulta` | confirmado no site oficial | sim | SEFAZ-PI, a própria página | Vai para `/nfce` |
| PR | 41 | `https://sped.fazenda.pr.gov.br/NFCe/webservices/sped/nfce/completa` | confirmado no site oficial | sim | [Governo do PR, serviço "Consultar NFC-e"](https://www.parana.pr.gov.br/servicos/Economia-e-Financas/Documentos-fiscais-eletronicos/Consultar-NFC-e-nota-fiscal-do-consumidor-eletronica-gzNEE1NO) | O `urlChave` passa por `www.sped…`, com certificado de outro nome |
| RJ | 33 | `https://www.fazenda.rj.gov.br/nfce/consulta` | só citado em terceiros | não | ENCAT pela cópia da libnfc; impresso em cupons recentes | Atrás de verificação contra robôs; conferir no navegador |
| RN | 24 | `https://www.set.rn.gov.br/nfce/consulta` | só citado em terceiros | não | ENCAT pela cópia da libnfc; TecnoSpeed | O site da SET-RN não respondeu |
| RO | 11 | `https://www.sefin.ro.gov.br/nfce/consulta` | confirmado no site oficial | sim | SEFIN-RO, portal da NFC-e | Aba "Por Chave de Acesso" |
| RR | 14 | `https://dfe-portal.svrs.rs.gov.br/NFCE/Consulta` | confirmado no site oficial | sim | [SEFAZ-RR](https://www.sefaz.rr.gov.br/) liga para o portal NFC-e da SVRS | **Exige login gov.br**; o `urlChave` dá 404 |
| RS | 43 | `https://www.sefaz.rs.gov.br/nfce/consulta` | confirmado no site oficial | sim | SEFAZ-RS → consulta de DF-e da SVRS | **Exige login gov.br** |
| SC | 42 | `https://sat.sef.sc.gov.br/nfce/consulta` | confirmado no site oficial | sim | [SEF-SC, serviço "Consultar NFC-e"](https://www.sef.sc.gov.br/servicos/consultar-nota-fiscal-de-consumidor-eletronica-nfce) (15/07/2025) | Verificação contra robôs antes da consulta |
| SE | 28 | `https://nfce.sefaz.se.gov.br/nfce/consulta` | só citado em terceiros | não | ENCAT pela cópia da libnfc; TecnoSpeed | Recusou conexão, como o portal da ENCAT |
| SP | 35 | `https://www.nfce.fazenda.sp.gov.br/consulta` | confirmado no site oficial | sim | SEFAZ-SP, a própria página | Captcha |
| TO | 17 | `https://www.sefaz.to.gov.br/nfce` | confirmado no site oficial | sim | SEFAZ-TO, a própria página | O `urlChave` e o antigo `consulta.jsf` dão 404 |

A maioria das páginas pede captcha ou verificação contra robôs: o auditor abre a página no navegador, cola a chave
("copiar chave") e registra `confere`, `diverge` ou `nao_consegui`. Nenhuma consulta é automatizada (D30).
