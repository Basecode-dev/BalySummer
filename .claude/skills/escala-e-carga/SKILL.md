---
name: escala-e-carga
description: Capacidade, picos de tráfego e contingência do Vai de Baly (meta de 100 mil participantes, D33; picos de mídia de ~1.000 req/s). Use ao planejar ou testar carga (k6), dimensionar o servidor do Supabase e a cota de disco, avaliar limites de Supabase Auth, PostgREST, Storage, Vercel e do e-mail (Resend como SMTP do Auth para os códigos, e-mails por hora e por dia), configurar rate limits, cache, CDN e Spend Management, aquecer o domínio de e-mail, montar monitoramento e alertas, ou preparar o runbook de semana de mídia e de quedas (Cloudflare/Turnstile, Supabase, e-mail).
---

# Escala, carga e contingência

**Cenário de projeto (v2.0 §4):** **100 mil participantes** confirmados em ~120 dias (mais 15% de cadastros não
confirmados), de **400 mil a 1 milhão de cupons** na campanha, picos de **1.000 req/s por 10 min** em lançamento e
semanas de mídia (~20% dinâmicas). O 1º dia pode ter 10 mil cadastros (20 mil no estresse) e de **14 mil a 28 mil
códigos de e-mail**. Os números são revistos no 7º dia de campanha com dados reais.

**No sprint de 7 dias só de backend** não há carga: o `BalySummer` é Free (500 MB de banco) e só recebe dados
sintéticos. Carga, restauração e ensaio de produção acontecem no projeto de produção (D37), nunca no Free; a semente de
volume (100 mil perfis, 1 milhão de cupons) roda no Postgres descartável do CI.

## 1. Para onde vai a carga e onde estão os limites

| Camada | Limite que importa | Regra |
|---|---|---|
| CDN da Vercel (páginas públicas) | Praticamente ilimitado | **Visita anônima nunca toca o banco nem o `proxy.ts`** (estático/ISR, `matcher` restrito) |
| Funções da Vercel | Até 30 mil simultâneas no Pro; **rajada de 1.000 a cada 10 s por região**, depois `503` | Ações rápidas, timeouts curtos em toda chamada externa; disjuntor |
| **Gasto da Vercel** | **Spend Management vem ligado** com orçamento automático; com a pausa ativa, o site vira 503 | Orçamento = reserva; **pausa desligada**; alertas 50/75/100% e webhook (V2) |
| Supabase Auth | Por IP: cadastro, recuperação, reenvio e OTP 30/5 min; `/verify` 30/5 min; `/token` 150/5 min; MFA 15/min. **E-mails: só 2 por hora sem SMTP próprio** (o Send Email Hook não tira esse limite, Dia 0); com SMTP próprio, o teto por hora é configurável (meta ≥ 12 mil/h) | IP Address Forwarding + `Sb-Forwarded-For` em todas as chamadas, inclusive `/token`; limites versionados no `config.toml` |
| **Resend** (SMTP do Auth para os códigos; DECISOES-DIA-0 S10, muda a D31) | Pro de 100 mil/mês (US$ 35); 10 envios por segundo por conta | No domínio da Baly, configurado só com DNS; **capacidade ≥ 47 mil por 24 h** (D39); pedir aumento do limite por segundo antes da mídia |
| Relay do Google Workspace | **10 mil mensagens por remetente a cada 24 h móveis**; o Workspace exige OAuth para apps | **Não é configurado para os códigos** (S10). Se for usado para outro e-mail, respeitar esse teto |
| **Domínio de e-mail novo** | Aquecimento gradual por semanas | Pré-lançamento sem mídia de **2 a 4 semanas** (O15) com volume real |
| PostgREST + Postgres | Conexões por tamanho (Small 90/400, Medium 120/600, Large 160/800) e **cota de disco** | Gargalo provável; ver §2 |
| Storage (fotos) | Upload direto, ≤ 3 MB, só JPEG; URL de upload vale 2 h | Fotos de ~0,9 MB; nada de foto pela função; nunca Image Transformations; o servidor não decodifica imagem (S1) |
| Fila de moderação | **Pessoas**: de 14 a 21 auditores na média (v2.0 §8.6), escala própria na semana de lançamento | Painel de prazo; detectores e lote; aprovação automática (A2) desligada, só por decisão registrada |

## 2. Banco: conexões e disco

- **Dimensionamento (v2.0 D42, aguarda ok):** Medium no dia a dia; **Large** de 3 dias antes a 2 dias depois de cada
  semana de mídia; XL se a CPU passar de 60% no Large; disco de **20 GB** provisionado antes do lançamento, com alerta
  em 70%.
- **Disco (V17):** servidores pequenos só sustentam picos por ~30 min por dia. Esgotada a cota, o banco fica lento, a
  CPU sobe em espera de disco e até backup e *autovacuum* sofrem:
  - **estatísticas incrementais**, nunca recálculo completo durante o dia;
  - `access_logs` deduplicado por usuário, IP e hora (por requisição seriam 20 a 30 GB);
  - alerta de consumo da cota de disco.
- **Trocar o tamanho do servidor** derruba o banco por menos de 2 minutos, e já houve dia inteiro sem conseguir trocar
  (V29): escalar **2 a 3 dias antes** da mídia, de madrugada, nunca na véspera nem durante queda regional.
- Filas de trava (resgate, fila de moderação) quebram antes das conexões: pré-checagem sem trava e `lock_timeout`.
- Conferir na documentação atual os números de conexões antes de dimensionar.

## 3. Regras de projeto para escalar

- Uma ida ao banco por ação sempre que possível (função que faz tudo na transação).
- Cartela e saldo: uma função indexada; nenhuma agregação pesada por requisição.
- Dashboard e detectores: estatísticas incrementais, consultadas a cada 60 s.
- Estado do estoque no site: ISR de 60 s; a checagem real é na transação do resgate.
- Listas e exportações por cursor (limite de 4,5 MB da Vercel e de 1.000 linhas da API, V18).
- Nada de Realtime/websocket para o participante; o painel usa *polling* de 60 s.
- Toda chamada externa com *timeout* curto e falha controlada; BrasilAPI só por job (V24).
- **E-mail é recurso escasso:** códigos antes de avisos, subteto para avisos; avisos de segurança também no sino;
  nenhuma fila guarda o código em claro.
- **Firewall da Vercel:** o OWASP CRS gerenciado só existe no Enterprise; no Pro, regras próprias de limite nas rotas
  dinâmicas (generosas por IP, por causa do CGNAT), Bot Protection e "Attack Challenge Mode" pronto para ligar.
- **Skew Protection** ligada: deploy no meio de um fluxo não quebra quem está na tela (V23).

## 4. Teste de carga (k6), antes do lançamento

- **Pela política da Vercel, teste de carga é só no Enterprise.** Carga plena **direto no Supabase** (PostgREST e
  Auth), no projeto de produção antes do lançamento, em Large, com aviso ao suporte e só dados sintéticos; na Vercel,
  degraus modestos no Preview. De uma VM em São Paulo, com as chaves de teste do Turnstile.
- Cenários (v2.0 Apêndice B.2):

| Cenário | Carga | Critério |
|---|---|---|
| S1 Pico de TV | Rampa a 1.000 req/s em 3 min, 10 min sustentados (80% públicas, 20% dinâmicas) | Metas do v2.0 §4.5 |
| S2 Resistência | 30% do S1 por 2 h | Memória, conexões, latência e disco estáveis |
| S3 Rajada de cupons | 300 envios/min por 15 min, com fotos variadas | Nenhum cupom perdido |
| S4 E-mail | 5/s por 30 min para um coletor; 300 reais para um domínio de teste | p95 de chegada < 10 s; SPF, DKIM e DMARC aprovados; nunca o teto real do domínio de produção |
| S5 Estoque | 200 resgates para 10 unidades | Exatamente 10 |
| S6 Auditoria | 25 auditores junto com o S2 | `claim` p95 < 100 ms; nenhum cupom decidido duas vezes |
| S7 Auth isolado | 15 logins/s + 5 cadastros/s por 10 min | Zero 429 |
| S8 Degradação | Banco lento, Turnstile fora, SMTP fora | As chaves de contingência funcionam |

Observar: CPU, conexões e **disco** do Postgres, `pg_stat_statements`, funções da Vercel, 429 do Auth, recusas do
provedor de e-mail. Registrar os resultados.

## 5. Monitoramento e alertas

- Uptime: `/api/health` a cada minuto.
- Alertas: 5xx, p95 das ações, CPU do banco > 70%, conexões > 70%, **cota de disco** > 70%, fila de moderação com o
  mais antigo > 24 h, falhas de login e de `/verify` acima da linha de base, e-mail (falha SMTP > 1% em 15 min; uso
  > 60% e > 80% da capacidade; spam > 0,1%; devolução > 4%), gasto em 50/75/100%.
- **Páginas de status** de Supabase, Vercel, Cloudflare, Resend, Google Workspace e GitHub.
- **Logs da Vercel duram 1 dia no Pro:** Observability Plus durante a campanha (V20).
- Sentry com amostragem de *traces* baixa (ex.: 5%).

## 6. Runbook

**Semana de mídia**
1. D-5: confirmar datas com a Baly (O12); conferir a capacidade de e-mail (D39), os limites do Auth e o orçamento.
2. **D-3 a D-2, de madrugada:** subir o servidor do banco; conferir conexões, cota de disco e pool.
3. Durante: painel aberto (erros, latência, banco, disco, fila de moderação, e-mails, gasto).
4. Banco saturado: identificar a consulta no `pg_stat_statements`, apertar o firewall, e só então escalar.
5. Depois: voltar o servidor ao tamanho normal; registrar o que aconteceu.

**Contingências** (chaves em `settings` e na Global Config da Vercel; vale a mais restritiva; acionadas pela gestão,
sem deploy)

| Situação | Ação |
|---|---|
| **Cloudflare/Turnstile fora** (18/11/2025 ficou ~6 h, V28) | Desligar `captcha_ativo` e o CAPTCHA do Auth (Management API); limites por IP e conta mais rígidos; religar ao normalizar |
| **Supabase fora ou muito lento** (quedas de 3 a 8 h em 2026, V29) | `modo_instabilidade` (com cópia fora do banco): páginas públicas seguem pela CDN, app com aviso, envio e resgate pausados; comunicado pronto para a Baly |
| **Banco saturado / não consegue escalar** | `modo_pico` (pausa cadastro e envio; login e cartela continuam); *rate limit* mais rígido no firewall; A2 só por decisão registrada da gestão |
| **E-mails não saem ou uso > 80%** | Aviso no app; `emails_avisos_ativo = false`; trocar para a reserva (aquecida); sem saída nenhuma, `cadastro_ativo = false`. **Nunca desligar a confirmação de e-mail** |
| **Força bruta em `/verify`** | Baixar o limite por IP; Bot Protection; verificar as contas atingidas |
| **Gasto da Vercel disparou** | Investigar (ataque? cache quebrado?); nunca depender da pausa automática |
| **Vulnerabilidade crítica** | Patch no mesmo dia; regra temporária no firewall se atrasar |
| **Fila de auditoria > 24 h** | BPO de reserva; `aviso_global`; A2 só por decisão registrada |
