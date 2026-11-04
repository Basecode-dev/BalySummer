/**
 * No Next, `server-only` e `client-only` são resolvidos pelo compilador (o build falha se um Client Component
 * importar um módulo `server-only`). Nos testes (Vitest, Node puro) os dois viram este módulo vazio.
 */
export {}
