-- Página pública de consulta da NFC-e por UF (P-074; P-065 e P-073): as 20 UFs com endereço https confirmado no site
-- oficial, levantadas pela frente U em 25/10/2026 (specs/dados/consulta-uf.json, campo carregar = true, commit b07326a).
-- AC, CE e MA ficam sem linha (a página só existe em http; o auditor usa o endereço impresso no cupom) e o CHECK de
-- https continua. PA, RJ, RN e SE ficam sem linha até a página ser vista no site oficial. RR e RS entram por decisão
-- do responsável (P-073): a consulta exige login gov.br, que o auditor usa; a fonte já registra isso.
-- conferido_em fica nulo: é a data da conferência com os cupons da equipe da Baly (S-03). Só migração altera a tabela.
insert into private.consulta_uf (uf, url, fonte) values
  ('AL', 'https://nfce.sefaz.al.gov.br/consultaNFCe.htm',
   'SEFAZ-AL: página de consulta da NFC-e no próprio site (https://nfce.sefaz.al.gov.br/consultaNFCe.htm); acesso em 25/10/2026'),
  ('AM', 'https://www.sefaz.am.gov.br/nfce/consulta',
   'SEFAZ-AM: página de consulta da NFC-e no próprio site (https://www.sefaz.am.gov.br/nfce/formConsulta.do); acesso em 25/10/2026'),
  ('AP', 'https://www.sefaz.ap.gov.br/sate/seg/SEGf_AcessarFuncao.jsp?cdFuncao=FIS_1261',
   'SEFAZ-AP: função de consulta da NFC-e do próprio site (Consulta NFC-e); endereço visto em listas de terceiros (Oobj); acesso em 25/10/2026'),
  ('BA', 'https://nfe.sefaz.ba.gov.br/servicos/nfce/Modulos/Geral/NFCEC_consulta_chave_acesso.aspx',
   'SEFAZ-BA: página de consulta da NFC-e por chave de acesso no próprio site (nfe.sefaz.ba.gov.br); acesso em 25/10/2026'),
  ('DF', 'https://www.fazenda.df.gov.br/nfce/consulta',
   'SEF-DF: o endereço do Portal Nacional, no site da Fazenda do DF, leva ao Portal de Serviços da Receita (documentosfiscais/consultar); acesso em 25/10/2026'),
  ('ES', 'https://app.sefaz.es.gov.br/ConsultaNFCe/',
   'SEFAZ-ES: página ''URL dos Web Services'' (https://sefaz.es.gov.br/url-dos-web-services) liga para a Consulta NFC-e; acesso em 25/10/2026'),
  ('GO', 'https://www.sefaz.go.gov.br/nfce/consulta',
   'SEFAZ-GO: o endereço do Portal Nacional leva à Consulta Pública de Documentos Fiscais (nfeweb.sefaz.go.gov.br); acesso em 25/10/2026'),
  ('MG', 'https://portalsped.fazenda.mg.gov.br/portalnfce/sistema/consultaarg.xhtml',
   'SEF-MG: página de consulta da NFC-e, ambiente de produção (portalsped.fazenda.mg.gov.br/portalnfce); acesso em 25/10/2026'),
  ('MS', 'https://www.dfe.ms.gov.br/nfce/consulta',
   'SEFAZ-MS: página de consulta da NFC-e no portal DF-e do estado (https://www.dfe.ms.gov.br/nfce/consulta); acesso em 25/10/2026'),
  ('MT', 'https://www.sefaz.mt.gov.br/nfce/consultanfce',
   'SEFAZ-MT: página de consulta da NFC-e no próprio site (https://www.sefaz.mt.gov.br/nfce/consultanfce); acesso em 25/10/2026'),
  ('PB', 'https://www.sefaz.pb.gov.br/servirtual/documentos-fiscais/nfc-e/consultar-nfc-e',
   'SEFAZ-PB: página ''Consulta por Chave de Acesso'' da NFC-e no próprio site (servirtual); acesso em 25/10/2026'),
  ('PE', 'https://nfce.sefaz.pe.gov.br/nfce/consulta',
   'SEFAZ-PE: página ''Consulta NFC-e'' no próprio site (https://nfce.sefaz.pe.gov.br/nfce/consulta); acesso em 25/10/2026'),
  ('PI', 'https://www.sefaz.pi.gov.br/nfce/consulta',
   'SEFAZ-PI: página de consulta da NFC-e no próprio site (https://www.sefaz.pi.gov.br/nfce); acesso em 25/10/2026'),
  ('PR', 'https://sped.fazenda.pr.gov.br/NFCe/webservices/sped/nfce/completa',
   'Governo do Paraná: serviço ''Consultar NFC-e'' (parana.pr.gov.br) liga para a consulta no SPED da SEFA-PR; acesso em 25/10/2026'),
  ('RO', 'https://www.sefin.ro.gov.br/nfce/consulta',
   'SEFIN-RO: portal da NFC-e de Rondônia, consulta por chave de acesso (www.nfce.sefin.ro.gov.br); acesso em 25/10/2026'),
  ('RR', 'https://dfe-portal.svrs.rs.gov.br/NFCE/Consulta',
   'SEFAZ-RR: o site (https://www.sefaz.rr.gov.br/) liga para o portal da NFC-e da SVRS, cuja consulta exige login gov.br; acesso em 25/10/2026'),
  ('RS', 'https://www.sefaz.rs.gov.br/nfce/consulta',
   'SEFAZ-RS: o endereço do Portal Nacional leva à consulta pública de DF-e da SVRS (dfe-portal.svrs.rs.gov.br), que exige login gov.br; acesso em 25/10/2026'),
  ('SC', 'https://sat.sef.sc.gov.br/nfce/consulta',
   'SEF-SC: serviço ''Consultar Nota Fiscal de Consumidor Eletrônica (NFC-e)'' (sef.sc.gov.br, atualizado em 15/07/2025) liga para esse endereço; acesso em 25/10/2026'),
  ('SP', 'https://www.nfce.fazenda.sp.gov.br/consulta',
   'SEFAZ-SP: página ''Consulta NFC-e'' (Consulta Pública) no próprio site (https://www.nfce.fazenda.sp.gov.br/consulta); acesso em 25/10/2026'),
  ('TO', 'https://www.sefaz.to.gov.br/nfce',
   'SEFAZ-TO: página ''Consulta de NFC-e'' no próprio site (https://www.sefaz.to.gov.br/nfce); acesso em 25/10/2026')
on conflict (uf) do update set url = excluded.url, fonte = excluded.fonte, atualizado_em = now();
