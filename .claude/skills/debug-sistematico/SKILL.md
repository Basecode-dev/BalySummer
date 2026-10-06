---
name: debug-sistematico
description: Método de depuração por causa raiz para o Vai de Baly. Use diante de qualquer bug, erro, teste falhando, comportamento inesperado, lentidão, falha de deploy ou relato de usuário ("não funciona", "deu erro", "os pontos não entraram", "a foto não sobe"), antes de propor qualquer correção.
---

# Depuração sistemática

**Regra central: nenhuma correção antes de encontrar a causa raiz.** Corrigir sintoma esconde o bug e cria outro.
Método inspirado na skill `systematic-debugging` (obra/superpowers, MIT), adaptado ao projeto.

## Fase 1: investigar

1. **Leia a mensagem de erro inteira** e o *stack trace*: arquivo, linha, código do Postgres (`42501` = permissão,
   `23505` = único violado, `P0001` = `raise exception` nosso, `57014` = *timeout*).
2. **Reproduza de forma confiável.** Anote os passos exatos. Se não reproduz, colete mais dados antes de mexer.
3. **O que mudou?** `git log`/`git diff` recentes, migrações novas, dependências atualizadas, variáveis de ambiente,
   configuração do Supabase/Vercel, chaves de contingência em `settings` (`captcha_ativo`, `modo_instabilidade`).
   **O problema é nosso?** Confira as páginas de status de Supabase, Vercel, Cloudflare e Resend antes de mexer em
   código (quedas reais de 3 a 8 h em 2025–2026).
4. **Siga o dado pelo caminho todo:** tela → Server Action → RPC/consulta → RLS → resposta. Descubra em que ponto o
   valor fica errado. Ferramentas:
   - navegador: console e rede (o que a action recebeu e devolveu);
   - Vercel: logs da função (no Pro só 1 dia; com Observability Plus, 30); Sentry: erro com contexto;
   - Supabase: logs de API/Auth/Postgres/Storage; `explain (analyze, buffers)`; `pg_stat_statements`; **cota de disco**
     (lentidão geral costuma ser disco esgotado); 429 no Auth (limite por IP) ou no Resend (limite por segundo);
   - limites que "cortam" sem erro: 1.000 linhas da API do Supabase, 4,5 MB de resposta da Vercel;
   - SQL direto no banco local simulando o usuário (`request.jwt.claims` + `set local role authenticated`).

## Fase 2: comparar

- Ache código parecido que **funciona** (outra action, outra política RLS, outro fluxo do protótipo) e liste todas as
  diferenças, inclusive as que "não devem importar".
- Confira as premissas: a sessão existe? o papel tem `aal2`? o fuso é `America/Sao_Paulo`? a política usa a coluna
  certa? a função tem `grant execute`?

## Fase 3: hipótese e teste

- Formule **uma** hipótese específica: "o crédito não entra porque `review_receipt` checa `claimed_by` e a trava
  venceu".
- Teste com a **menor mudança possível**, uma variável por vez. Se não confirmou, volte à Fase 1 com o que aprendeu;
  não empilhe tentativas.

## Fase 4: corrigir

1. Escreva o **teste que falha** reproduzindo o bug (pgTAP, Vitest ou Playwright).
2. Uma correção, na causa raiz.
3. Rode o teste novo e a suíte afetada. Verifique o fluxo real.
4. Mensagem do commit: sintoma, causa raiz, correção.

## Sinais de alerta (pare e volte à Fase 1)

- Vontade de "tentar isso aqui pra ver" sem hipótese.
- Várias mudanças ao mesmo tempo.
- Desligar proteção (RLS, CSP, rate limit, tipos) para o erro sumir.
- `try/catch` que engole o erro, `?.` ou valor padrão que só esconde o `undefined`.
- **Três correções falharam:** o problema provavelmente é de arquitetura ou de premissa. Pare, resuma o que sabe e
  discuta com o usuário antes da quarta tentativa.
