---
name: nextjs-performance
description: Regras de performance do front e do servidor Next.js (App Router) no Vai de Baly. Use ao criar ou alterar páginas, layouts, Server e Client Components, busca de dados, cache e revalidação (ISR, use cache), Server Actions, bundle e imports, carregamento da câmera/QR, imagens, fontes (Poppins), animações da cartela, e ao investigar LCP, INP, CLS, TTFB ou lentidão no celular.
---

# Performance: Next.js

**Quando:** só na etapa das telas, **depois do design** (nada de `apps/web` antes). As páginas chamam os mesmos
serviços de `packages/core` construídos no sprint de backend.

**Metas (v2.0 §4.5):** LCP < 2,5 s em 4G, INP < 200 ms, CLS < 0,1; p95 da cartela < 400 ms, login < 800 ms, cadastro
≤ 1,5 s (tempo mínimo fixo), envio do cupom < 500 ms. O público usa **celular de entrada em 4G**: teste nessas
condições, não no notebook com fibra.

Base: diretrizes de performance de React/Next da Vercel Engineering (vercel-labs/agent-skills, MIT),
adaptadas a este projeto.

## 1. Estratégia de renderização por área

| Área | Estratégia | Por quê |
|---|---|---|
| Site público (`/`, regulamento, FAQ) | **Estático/ISR**; estado do estoque revalidado a cada 60 s | Pico de mídia cai na CDN, nunca no banco |
| Cadastro, login, verificar | Página estática + Server Action | Formulário não precisa de dado do servidor |
| Área do participante (`/app/*`) | Dinâmica, `Cache-Control: private, no-store` | Dados pessoais |
| Painel (`admin.`) | Dinâmica, `private, no-store`; KPIs atualizados a cada 60 s | Dados internos |

- Confirme a API de cache da versão instalada do Next (Next 16: Cache Components com `'use cache'`/`cacheLife`,
  ou `revalidate`). Nunca coloque dado de usuário em cache compartilhado.
- Página com cookies/sessão é dinâmica por natureza: não tente torná-la estática.
- **CSP com nonce obriga renderização dinâmica** e desliga ISR, PPR e cache de CDN (V7). Nas páginas públicas, CSP por
  hash (`experimental.sri`) ou sem nonce; nonce só na área logada e no painel (detalhes na skill `seguranca-web`).
- **`proxy.ts` com `matcher` restrito** a `/app`, ao host `admin.` e às telas de login. Sem isso, cada visita pública
  e cada arquivo estático vira execução de função: mais latência e cota estourada no pico (V19).

## 2. Busca de dados sem cascata

- Disparar consultas independentes juntas: `const [saldo, cupons] = await Promise.all([...])`.
- Comece as promessas cedo e dê `await` tarde; não faça `await` sequencial do que não depende.
- `Suspense` em volta das partes lentas (ex.: atividade recente) para o resto da página aparecer antes.
- `cache()` do React para não repetir a mesma consulta na mesma requisição (ex.: sessão na DAL).
- Prefira **uma RPC/consulta que devolve tudo da tela** a várias idas ao banco.
- `after()` para trabalho que não pode atrasar a resposta (enviar push, métricas). **Nunca** para o que precisa ser
  garantido (auditoria e crédito de pontos ficam na transação SQL).

## 3. Server e Client Components

- **Server Component por padrão.** `'use client'` só nas folhas interativas: *stepper*, OTP, câmera, folhas (*sheets*),
  *toasts*, sino de notificações, atalhos da moderação.
- Passe para o cliente só os campos que ele usa (performance **e** segurança: nada de PII sobrando no HTML).
- Sem estado mutável em escopo de módulo no servidor.
- Server Actions devolvem pouco (`{ ok, erro, protocolo }`); depois use `revalidatePath`/`refresh` em vez de devolver a tela inteira.
- **Respostas de função têm limite de 4,5 MB** na Vercel e a API do Supabase devolve no máximo 1.000 linhas por padrão.
  Exportações (CSV de cupons, logística, fiscal) são Route Handlers que leem por cursor e escrevem a resposta em
  *streaming* (ou geram arquivo privado com link temporário) (V18).

## 4. Bundle (JavaScript no celular)

- Orçamento de JS inicial (gzip): **site ≤ 120 KB**, área do participante ≤ 170 KB por rota. Conferir na saída do
  `next build` e com `@next/bundle-analyzer`; regressão acima de 10% exige justificativa no PR.
- `import()` dinâmico para o que só uma tela usa: leitor de QR (`barcode-detector` + `.wasm`, carregado só no passo 1
  e só se o `BarcodeDetector` nativo não existir), compressão de imagem, confete,
  gráficos do painel.
- Importe direto do módulo, não de *barrel files* (`index.ts` que reexporta tudo).
- Nada de biblioteca grande para o que dá para fazer em poucas linhas (datas: `Intl`; máscaras: regex do protótipo).
- Scripts de terceiros (Turnstile) só nas páginas que usam, com `next/script` e estratégia adequada.

## 5. Imagens, fontes e ícones

- Ilustrações do protótipo são SVG: manter como componentes/*sprite* inline, com poucos pontos decimais.
- Fotos do catálogo com `next/image` (`sizes` corretos, `priority` só na imagem do LCP).
- **Poppins via `next/font`** (auto-hospedada, só os pesos usados, `display: swap`): elimina a ida ao Google Fonts e
  simplifica a CSP.
- Reservar espaço de tudo que carrega depois (imagens, cartela, card do cupom) para não causar CLS.

## 6. Renderização no cliente

- **Cartela de 200 selos:** um componente memorizado; estados por classe CSS; animação dos selos novos em CSS
  (`transform`/`opacity`) com `animation-delay`, não com `setTimeout` por selo.
- `content-visibility: auto` em listas longas (histórico, tabelas do painel).
- Estado derivado é calculado no render, não sincronizado com `useEffect`.
- Entradas que disparam trabalho pesado (busca no painel) com `useDeferredValue`/`useTransition`.
- Animações respeitam `prefers-reduced-motion` (confete desligado), como no protótipo.

## 7. Infra

- Funções da Vercel na região **`gru1`**, perto do banco em `sa-east-1`. Conferir em `vercel.json`/configuração do projeto.
- **O servidor não decodifica as fotos** (DECISOES-DIA-0 S1): o navegador comprime (JPEG até 2.000 px e 3 MB) e
  `cupom processar` só percorre os bytes do JPEG em TypeScript puro, no runtime Node. Sai o projeto separado de fotos
  (v2.0 AC-18).
- Cabeçalhos de cache corretos: estáticos com `immutable`; páginas privadas com `private, no-store`.
- **Skew Protection** ligada no projeto da Vercel: quem está no meio do envio de um cupom durante um deploy continua
  falando com a versão antiga, sem o erro "Failed to find Server Action" (V23).
- Rotas de exportação no runtime Node, com memória e duração ajustadas.

## 8. Como medir

- Lighthouse (modo celular) no *preview* de cada PR que mexe em página pública ou na cartela.
- Web Vitals reais em produção (`useReportWebVitals` ou Speed Insights, se habilitado).
- `next build`: conferir quais rotas ficaram estáticas (○) e quais dinâmicas (ƒ). Página pública dinâmica = bug.
- Performance do banco: skill `supabase-postgres` §4. Carga: skill `escala-e-carga`.
