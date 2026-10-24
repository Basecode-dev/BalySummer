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
apresente a tabela de resultados e a lista do que bloqueia o lançamento. Referência: `PLANO-DESENVOLVIMENTO.md` v2.0
(§9, §10, §11 e Apêndice B), plano de 7 dias §9 e BRIEFING v2.2 onde o v2.0 não muda.

## Lançamento

**Pré-requisitos legais e de calendário (bloqueiam)**
- [ ] Pareceres J1 (SPA), J4 (idade/ECA Digital) e J8 (publicidade infantil) recebidos; se a SPA exigir autorização,
      ela foi concedida e a data de início respeita o prazo.
- [ ] Domínio de envio aquecido no pré-lançamento sem mídia (**2 a 4 semanas**, O15), com devolução < 4% e spam < 0,1%.
- [ ] Regulamento, política de privacidade (fotos, registros de acesso, suboperadores) e FAQ finais publicados.
- [ ] DPO confirmou as cláusulas-padrão da ANPD com os fornecedores estrangeiros (J10).

**Produção nova e limpa (D37), na ordem**
- [ ] Produção é um **projeto novo** na org da Baly (Pro), criado e alterado **só pelo CI**; o `BalySummer` (dev)
      nunca virou produção. Nenhum dado de teste (garantido pela criação do zero); conferido por consulta.
- [ ] Relatórios do sprint de backend e das etapas seguintes com todos os ataques e a matriz de chamada direta bloqueados.
- [ ] **Nada de teste na produção:** sem Send Email Hook de descarte, sem chaves de teste do Turnstile (o serviço as
      recusa fora do dev), sem o comando de `apps/cli/src/dev/`, sem TOTP de teste; o `config.toml` base passa no
      teste do CI.
- [ ] **Credenciais novas** da produção (chaves secretas, senha do banco, chaveiros e *pepper*), gravadas direto na
      Vercel (*sensitive*), no environment do GitHub e no gerenciador; **nenhuma credencial de produção na máquina de
      desenvolvimento**; nenhum MCP na produção.
- [ ] A CLI recusa `seed`, `ataque`, `banco testar` e comandos destrutivos contra o ref de produção.
- [ ] Smoke da produção: cadastro recebe o e-mail; token de CAPTCHA falso → recusado; chave legada → 401.

**Auditoria e página oficial da nota (D30)**
- [ ] `consulta_uf` conferida (fonte e data de cada UF); sem linha para a UF, o auditor usa o endereço impresso no cupom.
- [ ] Auditores com uma conta por pessoa, TOTP e treinamento; fila única, amostra de 5% e controles da moderação
      testados.

**Código e testes**
- [ ] `main` protegida; CI verde (tsc, lint, Vitest, pgTAP, `supabase db lint`, Playwright, `pnpm audit`).
- [ ] Next.js 16.x e React na última versão corrigida; **Node 24** no projeto da Vercel e em `engines`.
- [ ] Cadeia de pacotes: pnpm 11 com idade mínima e `allowBuilds`; Actions fixadas por SHA; CODEOWNERS em `.github/`.
- [ ] Leitor de QR v1/v2/v3 testado em iPhone (Safari e **instalado**), iOS antigo (chave digitada) e Android;
      chave alfanumérica aceita; leitura do QR da foto no navegador do auditor (só ajuda visual) funcionando.
- [ ] Teste de carga (k6) direto no Supabase (carga plena) e em degraus na Vercel (teste de carga na Vercel só no
      Enterprise), incluindo o caminho de e-mail (S4), com resultados registrados.
- [ ] Revisão de segurança: `seguranca-web/checklist-asvs.md` + OWASP ZAP, sem achado alto aberto.
- [ ] Auditoria de acessibilidade (ABNT NBR 17225 + WCAG 2.2 AA) sem falhas graves.
- [ ] Ensaios de contingência feitos: `captcha_ativo`, `modo_instabilidade`, troca de SMTP, restauração de backup e de foto.
- [ ] Nenhum dado de demonstração, rota de teste ou *seed* em produção.
- [ ] Revisão mensal da BRIEFING §4.3 (changelogs, *security releases*, notas técnicas da NFC-e) agendada.

**Supabase**
- [ ] Chaves novas (`sb_publishable_`/`sb_secret_`); nenhuma chave legada em uso.
- [ ] GRANTs conferidos; nada exposto a `anon` além do catálogo e do estoque.
- [ ] Auth: "Confirm email", SMTP próprio, modelos pt-BR só com o código, código de **10 dígitos**, limite de e-mails
      por hora ≥ 12 mil, **IP Address Forwarding** ligado, `/verify` ≤ 30 por 5 min por IP, CAPTCHA (Turnstile) ligado,
      senhas vazadas, login anônimo/`passkey`/`web3` desligados.
- [ ] Servidor Medium (Large nas semanas de mídia, D42); disco de 20 GB; alerta de cota de disco configurado.
- [ ] Limite de gastos **desligado**, com alertas de cobrança.
- [ ] PITR de 7 dias, dump diário cifrado e **cópia diária das fotos** na org de backup separada (D41); restauração testada.
- [ ] Jobs do `pg_cron` ativos e **agendados em UTC** (travas, estatísticas, lojas, alertas, limpezas, retenção de
      fotos e de `access_logs`, conferência do livro-razão).
- [ ] Security Advisor e Performance Advisor sem alertas.
- [ ] Buckets privados com limites de tamanho e tipo; nenhuma credencial da aplicação apaga fotos.
- [ ] MFA com **2 autenticadores** em todas as contas do painel e na organização do Supabase/Vercel.

**Vercel e domínio**
- [ ] **Spend Management:** orçamento = reserva, **pausa automática desligada**, alertas 50/75/100% e webhook.
- [ ] **Skew Protection** e **Observability Plus** ligados; funções em `gru1`.
- [ ] Firewall com regras próprias de *rate limit* nas rotas sensíveis, Bot Protection e "Attack Challenge Mode" pronto
      (o OWASP CRS gerenciado só existe no Enterprise).
- [ ] HTTPS no site e no `admin.`; cabeçalhos conferidos (CSP por hash nas públicas, nonce na área logada).
- [ ] `proxy.ts` não roda nas páginas públicas (conferir nos logs).
- [ ] Variáveis de produção revisadas; nenhum segredo em `NEXT_PUBLIC_*`.

**E-mail**
- [ ] Resend como SMTP do Auth para os códigos (DECISOES-DIA-0 S10, muda a D31), no domínio da Baly, configurado só
      com DNS; **capacidade ≥ 47 mil por 24 h** configurada e documentada (D39); reserva aquecida.
- [ ] SPF, DKIM e DMARC alinhados; Postmaster Tools; teste de entrega em Gmail, Outlook/Hotmail, Yahoo, UOL e BOL.
- [ ] Resend: limite por segundo ampliado (padrão 10/s) e plano adequado ao volume.

**Operação**
- [ ] Auditores treinados (incluindo runbook de contingência), com acesso e MFA; manual de moderação entregue.
- [ ] Número de WhatsApp Business + reserva; botão "Falar com o suporte" funcionando.
- [ ] Monitoramento e alertas testados disparando de verdade, incluindo páginas de status de Supabase, Vercel,
      Cloudflare, Resend e Google Workspace.
- [ ] Sentry recebendo erros sem PII; `access_logs` gravando com IP criptografado.
- [ ] Contatos de emergência (equipe, Baly, DPO) e runbook (v2.0 §10.6) acessíveis.

## Semana de mídia

- [ ] Datas e horários de mídia confirmados com a Baly.
- [ ] Servidor do banco aumentado **2 a 3 dias antes**, de madrugada, e conferido (nunca na véspera).
- [ ] Limites do Auth e capacidade de e-mail (D39; limite por segundo do Resend) conferidos para o volume previsto.
- [ ] Orçamento do Spend Management revisado para o pico; pausa continua desligada.
- [ ] Equipe de auditoria reforçada; decisão registrada sobre aprovação automática de risco baixo.
- [ ] Chaves de contingência conferidas no painel; responsável de plantão definido.
- [ ] Data para voltar o servidor ao tamanho normal agendada.
