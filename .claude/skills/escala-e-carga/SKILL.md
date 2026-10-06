---
name: escala-e-carga
description: Capacidade, picos de tráfego e contingência do Vai de Baly (50 mil a 100 mil participantes, picos de mídia de ~1.000 req/s). Use ao planejar ou testar carga (k6), dimensionar o servidor do Supabase e a cota de disco, avaliar limites de Supabase Auth, PostgREST, Storage, Vercel e Resend (envios por segundo, e-mails por hora), configurar rate limits, cache, CDN e Spend Management, aquecer o domínio de e-mail, montar monitoramento e alertas, ou preparar o runbook de semana de mídia e de quedas (Cloudflare/Turnstile, Supabase, e-mail).
---

# Escala, carga e contingência

**Cenário de projeto (BRIEFING §10):** 50 mil participantes (folga para 100 mil), ~4 cupons cada, picos de
**1.000 req/s por 10 min** em lançamento e semanas de mídia, 99,9% de disponibilidade.

## 1. Para onde vai a carga e onde estão os limites

| Camada | Limite que importa | Regra |
|---|---|---|
| CDN da Vercel (páginas públicas) | Praticamente ilimitado | **Visita anônima nunca toca o banco nem o `proxy.ts`** (estático/ISR, `matcher` restrito) |
| Funções da Vercel | Até 30 mil execuções simultâneas no Pro; escala ~1.000 a cada 10 s por região | Ações rápidas, sem esperar serviço externo lento |
| **Gasto da Vercel** | **Spend Management vem ligado** com orçamento automático (~US$ 200); com a pausa ativa, o site vira 503 | Orçamento = reserva; **pausa desligada**; alertas 50/75/100% e webhook (V2) |
| Supabase Auth | Cadastro/login e verificação: **30 a cada 5 min por IP**; *token* 150/5 min; MFA 15/min; **e-mails: 30/h com SMTP próprio** | IP Address Forwarding + `Sb-Forwarded-For`; subir limites por IP e de e-mail antes do lançamento (M4, V3) |
| **Resend** | **10 envios por segundo por conta** (API e SMTP somados); 50 mil ou 100 mil/mês no Pro | Pedir aumento ao suporte antes do lançamento (V3) |
| **Domínio de e-mail novo** | Resend recomenda **150 no 1º dia → 1.500 no 6º (100/h)**, subindo por semanas | Aquecer **3 a 4 semanas antes**, com pré-lançamento (V30) |
| PostgREST + Postgres | Conexões por tamanho (Micro 60/200 no pooler, Small 90/400, Medium 120/600, Large 160/800) e **cota de disco** | Gargalo provável; ver §2 |
| Storage (fotos) | Upload direto do navegador | Fotos de ~0,5 MB; nada de foto pela função |
| **SEFAZ** | Tempo de resposta variável por estado; consultas repetidas → `cStat 656` e bloqueio do CNPJ | Consulta assíncrona, uma por chave, limite por estado; teste de carga **nunca** chama a SEFAZ real (usar simulação) |
| Fila de moderação | **Pessoas** | Painel de prazo; detectores e lote; aprovação automática como válvula |

## 2. Banco: conexões e disco

- **Disco (V17):** Micro tem 11 MB/s e 500 IOPS de base; Small, 22 MB/s e 1.000 IOPS; pico de 261 MB/s por **~30 min
  por dia**. Esgotada a cota, o banco fica lento, a CPU sobe em espera de disco e até backup e *autovacuum* sofrem.
  - servidor **mínimo Small** na campanha; médio ou grande nas semanas de mídia;
  - **estatísticas incrementais**, nunca recálculo completo durante o dia;
  - alerta de consumo da cota de disco no painel do Supabase.
- **Trocar o tamanho do servidor** derruba o banco por menos de 2 minutos. Em 03/09/2026 o Supabase passou **8,1 h sem
  conseguir trocar tamanho em nenhuma região** (V29): escalar **2 a 3 dias antes** da mídia, de madrugada, nunca na véspera.
- Conferir na documentação atual os números de conexões antes de dimensionar.

## 3. Regras de projeto para escalar

- Uma ida ao banco por ação sempre que possível (RPC que faz tudo na transação).
- Cartela e saldo: 1–2 consultas indexadas; nenhuma agregação pesada por requisição.
- Dashboard e detectores: estatísticas incrementais, consultadas a cada 60 s.
- Estado do estoque no site: ISR de 60 s; a checagem real é na transação do resgate.
- Exportações em *streaming* com cursor (limite de 4,5 MB da Vercel e de 1.000 linhas da API, V18).
- Nada de Realtime/websocket para o participante; o painel usa *polling* de 60 s.
- Toda chamada externa com *timeout* curto e falha controlada; BrasilAPI só por job (V24).
- **Firewall da Vercel:** regras gerenciadas ligadas, *rate limit* por rota sensível e "Attack Challenge Mode" pronto
  para ligar.
- **Skew Protection** ligada: deploy no meio de um fluxo não quebra quem está na tela (V23).

## 4. Teste de carga (k6), antes do go-live

Em **homologação, no tamanho de servidor previsto para o pico**, com seed realista (~500 mil cupons, ~100 mil contas),
Turnstile em modo de teste e **regra de exceção (*bypass*) no firewall da Vercel para os IPs do k6**: sem ela, o teste
é bloqueado como ataque e o resultado sai falso (V12). Mire nas rotas dinâmicas, não na CDN.

| Cenário | Mistura | Critério |
|---|---|---|
| Pico de mídia | 70% páginas públicas, 15% login + cartela, 10% cadastro, 5% envio de cupom | 1.000 req/s por 10 min; erros < 1%; p95 < 300 ms nas ações |
| Rajada de cupons | 300 envios/min com foto de 500 KB (`sharp` + leitura do QR) | Nenhum cupom perdido; p95 da action < 1,5 s |
| **Caminho de e-mail** | Cadastros no ritmo do pico de TV, com o SMTP real (endereços de teste do provedor) | Nenhum 429 do Resend nem do Auth; códigos entregues (V3) |
| Corrida no estoque | 200 resgates simultâneos para 10 unidades | Exatamente 10; zero estoque negativo |
| Fila de moderação | 20 auditores simulados com o painel e os detectores abertos | Nenhum cupom decidido duas vezes; `claim` p95 < 100 ms; **cota de disco preservada** |
| Resistência | 30% do pico por 1 h | Sem crescimento de memória, conexões, latência ou consumo de disco |

Observar: CPU, conexões e **disco** do Postgres, `pg_stat_statements`, funções da Vercel, 429 do Auth e do Resend.
Registrar os resultados.

## 5. Monitoramento e alertas

- Uptime: `/api/health` a cada minuto.
- Alertas: 5xx, p95 das ações, CPU do banco > 70% por 10 min, conexões perto do máximo, **cota de disco**, fila de
  moderação > 24 h, falhas de e-mail (devolução > 4%, spam > 0,08%), gasto em 50/75/100%.
- **Páginas de status** de Supabase, Vercel, Cloudflare e Resend assinadas pela equipe.
- **Logs da Vercel duram 1 dia no Pro:** Observability Plus durante a campanha (30 dias) (V20).
- Sentry com amostragem de *traces* baixa (ex.: 5%).

## 6. Runbook

**Semana de mídia**
1. D-5: confirmar datas com a Baly (O12); conferir plano e limite por segundo do Resend e limites do Auth.
2. **D-3 a D-2, de madrugada:** subir o servidor do banco; conferir conexões, cota de disco e pool.
3. Durante: painel aberto (erros, latência, banco, disco, fila de moderação, e-mails, gasto).
4. Banco saturado: identificar a consulta no `pg_stat_statements`, apertar o firewall, e só então escalar.
5. Depois: voltar o servidor ao tamanho normal; registrar o que aconteceu.

**Contingências** (chaves em `settings`, acionadas pela gestão no painel, sem deploy)

| Situação | Ação |
|---|---|
| **Cloudflare/Turnstile fora** (18/11/2025 ficou ~6 h, V28) | Desligar `captcha_ativo` e o CAPTCHA no painel do Supabase; limites por IP e conta ficam mais rígidos; religar ao normalizar |
| **Supabase fora ou muito lento** (quedas de 3 a 8 h em 2026, V29) | Ligar `modo_instabilidade` (com reserva em arquivo estático se o banco estiver inacessível): páginas públicas seguem pela CDN, app mostra aviso amigável, envio e resgate pausados; comunicado pronto para a Baly |
| **Não consegue escalar o banco** | Aprovação automática de risco baixo (A2) para aliviar a fila; *rate limit* mais rígido no firewall |
| **E-mails não saem** | Conferir 429 do Resend e limite do Auth; trocar para o SMTP reserva (também aquecido); aviso no app |
| **Gasto da Vercel disparou** | Investigar (ataque? cache quebrado?); nunca depender da pausa automática |
| **Vulnerabilidade crítica** | Patch no mesmo dia via homologação; regra temporária no firewall se atrasar |
| **SEFAZ fora, lenta ou com `cStat 656`** | A consulta é assíncrona: o envio de cupom não para. Fila de nova consulta com espera crescente; `656` pausa o estado por 1 h; se persistir, desligar `sefaz_ativo`. Nunca repetir consultas em massa para "recuperar" (skill `sefaz-nfce`) |
