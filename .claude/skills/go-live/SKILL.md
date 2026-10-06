---
name: go-live
description: Checklist de lançamento em produção e de preparação para semana de mídia do Vai de Baly. Executar só quando o usuário invocar /go-live.
disable-model-invocation: true
argument-hint: "[lancamento | semana-de-midia]"
---

# Go-live: checklist

Modo: `$ARGUMENTS` (padrão: `lancamento`).

Percorra os itens em ordem. Para cada um, **verifique de verdade** (comando, painel, teste) e marque ✅, ❌ ou
⚠️ com a evidência. **Não altere nada em produção sem confirmação explícita do usuário para aquela ação.** No fim,
apresente a tabela de resultados e a lista do que bloqueia o lançamento. Referência: BRIEFING v2.2 (§4.4, §4.6, §9, §10) e GUIA-MANUAL.md §15.

## Lançamento

**Pré-requisitos legais e de calendário (bloqueiam)**
- [ ] Pareceres J1 (SPA), J4 (idade/ECA Digital) e J8 (publicidade infantil) recebidos; se a SPA exigir autorização,
      ela foi concedida e a data de início respeita o prazo.
- [ ] Domínio de envio aquecido por **3 a 4 semanas** (pré-lançamento sem mídia) e com devolução < 4% e spam < 0,08%.
- [ ] Regulamento, política de privacidade (fotos, registros de acesso, suboperadores) e FAQ finais publicados.
- [ ] DPO confirmou as cláusulas-padrão da ANPD com os fornecedores estrangeiros (J10).

**Saída do modo desenvolvimento (D28), na ordem**
- [ ] Todos os dados de teste apagados (contas, cupons, fotos, resgates, registros, `origem = 'teste'`); conferido por consulta.
- [ ] Relatórios das fases 0 a 10 com todos os ataques bloqueados.
- [ ] **Credenciais trocadas pelo responsável:** chaves secretas do Supabase (antigas revogadas), senha do banco, token
      de acesso pessoal, chave do Resend, token da Vercel; segredos do GitHub e da Vercel atualizados.
- [ ] **MCP do Supabase em somente leitura** (`read_only=true`).
- [ ] `APP_ESTAGIO=lancado`: CLI recusa comandos destrutivos e de seed em produção.

**SEFAZ (D29)**
- [ ] Certificado A1 válido até depois do fim da campanha; alerta de vencimento ativo; arquivo só no servidor.
- [ ] `sefaz_endpoints` conferido (fonte e data); estados sem consulta marcados; `sefaz_ativo` testado.

**Código e testes**
- [ ] `main` protegida; CI verde (tsc, lint, Vitest, pgTAP, `supabase db lint`, Playwright, `pnpm audit`).
- [ ] Next.js 16.x e React na última versão corrigida; **Node 24** no projeto da Vercel e em `engines`.
- [ ] Cadeia de pacotes: pnpm 11 com idade mínima e `allowBuilds`; Actions fixadas por SHA; CODEOWNERS em `.github/`.
- [ ] Leitor de QR v1/v2/v3 testado em iPhone (Safari e **instalado**), iOS antigo (leitura no servidor) e Android;
      chave alfanumérica aceita; selo "QR da foto confere" funcionando.
- [ ] Teste de carga (k6) com *bypass* no firewall, incluindo o caminho de e-mail, com resultados registrados.
- [ ] Revisão de segurança: `seguranca-web/checklist-asvs.md` + OWASP ZAP, sem achado alto aberto.
- [ ] Auditoria de acessibilidade (ABNT NBR 17225 + WCAG 2.2 AA) sem falhas graves.
- [ ] Ensaios de contingência feitos: `captcha_ativo`, `modo_instabilidade`, troca de SMTP, restauração de backup e de foto.
- [ ] Nenhum dado de demonstração, rota de teste ou *seed* em produção.
- [ ] Revisão mensal da BRIEFING §4.3 (changelogs, *security releases*, notas técnicas da NFC-e) agendada.

**Supabase**
- [ ] Chaves novas (`sb_publishable_`/`sb_secret_`); nenhuma chave legada em uso.
- [ ] GRANTs conferidos; nada exposto a `anon` além do catálogo e do estoque.
- [ ] Auth: "Confirm email", SMTP próprio, modelos pt-BR, **limite de e-mails por hora bem acima de 30**, **IP Address
      Forwarding** ligado, limites por IP ajustados ao pico, Turnstile, senhas vazadas, URLs de redirecionamento oficiais.
- [ ] Servidor **mínimo Small**; alerta de cota de disco configurado.
- [ ] Limite de gastos **desligado**, com alertas de cobrança.
- [ ] `pg_dump` a cada 6 h pelo pooler (cliente 17) e **cópia diária das fotos** rodando; restauração testada.
- [ ] Jobs do `pg_cron` ativos e **agendados em UTC** (travas, estatísticas, lojas, alertas, limpezas, retenção de
      fotos e de `access_logs`, conferência do livro-razão).
- [ ] Security Advisor e Performance Advisor sem alertas.
- [ ] Buckets privados com limites de tamanho e tipo; nenhuma credencial da aplicação apaga fotos.
- [ ] MFA com **2 autenticadores** em todas as contas do painel e na organização do Supabase/Vercel.

**Vercel e domínio**
- [ ] **Spend Management:** orçamento = reserva, **pausa automática desligada**, alertas 50/75/100% e webhook.
- [ ] **Skew Protection** e **Observability Plus** ligados; funções em `gru1`.
- [ ] Firewall com regras gerenciadas, *rate limit* nas rotas sensíveis e "Attack Challenge Mode" pronto.
- [ ] HTTPS no site e no `admin.`; cabeçalhos conferidos (CSP por hash nas públicas, nonce na área logada).
- [ ] `proxy.ts` não roda nas páginas públicas (conferir nos logs).
- [ ] Variáveis de produção revisadas; nenhum segredo em `NEXT_PUBLIC_*`.

**E-mail**
- [ ] SPF, DKIM e DMARC alinhados; teste de entrega em Gmail, Outlook/Hotmail, Yahoo, UOL e BOL.
- [ ] **Limite por segundo do Resend ampliado** (padrão 10/s) e plano adequado ao volume; SMTP reserva aquecido.

**Operação**
- [ ] Auditores treinados (incluindo runbook de contingência), com acesso e MFA; manual de moderação entregue.
- [ ] Número de WhatsApp Business + reserva; botão "Falar com o suporte" funcionando.
- [ ] Monitoramento e alertas testados disparando de verdade, incluindo páginas de status de Supabase, Vercel,
      Cloudflare e Resend.
- [ ] Sentry recebendo erros sem PII; `access_logs` gravando com IP criptografado.
- [ ] Contatos de emergência (equipe, Baly, DPO) e runbook (BRIEFING §10.1) acessíveis.

## Semana de mídia

- [ ] Datas e horários de mídia confirmados com a Baly.
- [ ] Servidor do banco aumentado **2 a 3 dias antes**, de madrugada, e conferido (nunca na véspera).
- [ ] Limites do Auth, limite por segundo do Resend e plano de e-mail conferidos para o volume previsto.
- [ ] Orçamento do Spend Management revisado para o pico; pausa continua desligada.
- [ ] Equipe de auditoria reforçada; decisão registrada sobre aprovação automática de risco baixo.
- [ ] Chaves de contingência conferidas no painel; responsável de plantão definido.
- [ ] Data para voltar o servidor ao tamanho normal agendada.
