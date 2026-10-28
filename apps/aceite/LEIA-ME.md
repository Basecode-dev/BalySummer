# Front provisório de aceite do backend

**PROVISÓRIO.** Uma página local para o responsável seguir os roteiros e fazer o aceite do backend (29/10/2026), e
para a equipe entender o sistema. Não é o site: o front de verdade é o do colega (`apps/web`, branch `front/*`).

- Só roda **nesta máquina** (`127.0.0.1:4590`) e **só no projeto de desenvolvimento** (BalySummer), com dados
  fictícios. Antes de cada comando, o servidor confere que o arquivo de ambiente aponta para o dev, ou recusa.
- Cada botão roda a própria CLI (`node apps/cli/src/main.ts … --json`), com as mesmas proteções e máscaras dos
  roteiros; a página mostra o comando equivalente (`pnpm cli …`).
- Sem pacote novo, sem framework e sem CDN: servidor em Node puro (`src/`), página em HTML, CSS e JavaScript
  simples (`publico/`).

## Como subir

```powershell
$env:BALY_ENV_FILE = 'C:\Users\jay\Documents\Baly\.env.local'   # só de uma worktree; no checkout principal, dispensável
pnpm aceite
```

Abra o endereço que aparece no terminal (`http://127.0.0.1:4590/`). Para parar: `Ctrl+C`. A cada início, o
servidor gera um token novo: se reiniciar, recarregue a página.

## O que tem

Início (o sistema em uma figura e o glossário) · Explorar como participante (um comando por botão) · Roteiros 1 a 4 e
o do painel (cada passo explicado antes de rodar, com ✓/✗ e a evidência depois) · Segurança: as 12 fases de ataque ·
Aceite (checklist guardado no navegador, observações e o texto do aceite para copiar).

## Proteções do servidor

Escuta só em `127.0.0.1`; recusa `Host` diferente de `127.0.0.1:4590`/`localhost:4590` (DNS rebinding); a API exige
o token desta execução no cabeçalho `X-Aceite-Token` e, no `POST`, a `Origin` da própria página; o navegador manda só
um identificador da lista branca (`src/comandos.ts`) e o servidor monta os argumentos (único campo livre: o CEP,
validado); `spawn` sem shell; um comando por vez, com tempo limite; a CLI filha não herda credenciais do terminal; ao
navegador volta só o JSON da CLI (limpo de novo), o código de saída, a duração e a saída de erro filtrada; CSP sem
inline e `Cache-Control: no-store`. Testes: `src/*.test.ts` (`pnpm test`).

## Como descartar

1. Apague a pasta `apps/aceite/`.
2. Tire o script `"aceite"` do `package.json` da raiz.
3. Tire o bloco "Front provisório de aceite" do `eslint.config.js`.

As sessões que o modo "explorar" deixou ficam em `%LOCALAPPDATA%\baly-cli\sessoes\aceite\` (só contas de teste) e
podem ser apagadas junto.
