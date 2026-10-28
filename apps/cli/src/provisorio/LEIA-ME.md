# App provisório: cliente e auditor

**PROVISÓRIO.** Um app local, sem capricho visual, para usar o sistema de verdade pelos dois lados: o **participante**
(cadastro, cupom, cartela, prêmios, resgate) e o **auditor** (fila, cupom, foto, decisão, prêmios). Uma aba no topo
alterna entre os dois. Não é o site: o front de verdade é o do colega (`apps/web`, branch `front/*`).

- Só roda **nesta máquina** (`127.0.0.1:4591`) e **só no projeto de desenvolvimento** (BalySummer), com contas, chaves e
  fotos fictícias. Fora do dev, o servidor nem sobe.
- Chama os **serviços de verdade** de `@baly/core`, com a sessão real de cada persona: o servidor do app é o adaptador,
  como a CLI (por isso mora em `apps/cli`, onde a chave secreta é permitida). A página nunca vê token, senha, URL
  assinada nem segredo do TOTP.
- Diferenças em relação ao site, todas da semana de desenvolvimento: o código de e-mail usa o atalho do dev (nenhum
  e-mail é enviado); o Turnstile usa o token de teste da Cloudflare; a foto é sintética, montada em bytes (nada de foto
  real); o TOTP do auditor sai do cofre de teste (fora do repositório), em vez do celular.

## Como subir

```powershell
$env:BALY_ENV_FILE = 'C:\Users\jay\Documents\Baly\.env.local'   # só de uma worktree; no checkout principal, dispensável
pnpm app
```

Abra `http://127.0.0.1:4591/`. Para parar: `Ctrl+C`. A cada início, o servidor gera um token novo: se reiniciar,
recarregue a página. As sessões das personas ficam em `%LOCALAPPDATA%\baly-cli\sessoes\app-provisorio\` (participantes)
e `…\app-provisorio\equipe\` (auditores e o cofre do TOTP), só de contas `@teste.local`.

## Roteiro de teste completo (uns 3 minutos)

1. **Cliente**: "Criar participante fictício" → "Confirmar e-mail (atalho do dev)".
2. **Enviar cupom**: "Gerar chave fictícia" → "Conferir chave" → "Tirar foto fictícia e enviar" → "Enviar cupom" (2
   Tradicional + 1 Limão = 4 pontos). O protocolo fica guardado para a aba Auditor.
3. **Auditor**: "Criar auditor de teste (com TOTP)" → "Abrir por protocolo" (já preenchido) → confira a foto → "Aprovar".
4. **Prêmios (auditor)**: crie um prêmio de teste com faixa 4 e ative.
5. **Cliente**: "Ver cartela" (4 pontos) → "Ver prêmios" → "Escolher" → "Confirmar resgate" (endereço fictício, senha de
   teste guardada). O resgate nasce "solicitado" (a conferência da logística não está neste app).
6. Limpeza: desative o prêmio de teste e, se quiser, "Apagar este auditor de teste". O participante com cupom fica no
   dev (decisão P-076).

Cada resultado mostra o **caminho no backend** (os serviços chamados, ✓/✗, código e tempo), e a faixa escura embaixo
registra todas as chamadas.

## Proteções do servidor

Escuta só em `127.0.0.1`; recusa `Host` diferente de `127.0.0.1:4591`/`localhost:4591` (DNS rebinding); a API só aceita
`POST` com o token desta execução (`X-App-Token`, em tempo constante), a `Origin` da própria página e JSON de até 16 KB;
as ações vêm de uma lista branca; a persona é só um rótulo no formato `cliente-<8 hex>`/`auditor-<8 hex>`; toda
resposta passa por uma última barreira que tira sessão, token do cadastro, QR do TOTP, URL assinada, JWT, chaves e CPF
completo; a foto do cupom chega à página em bytes (a URL de 60 s fica no servidor); CSP sem inline e
`Cache-Control: no-store`. Testes: `*.test.ts` desta pasta (`pnpm test`).

## Como descartar (P-169)

1. Apague a pasta `apps/cli/src/provisorio/`.
2. Tire o script `app` do `package.json` da raiz e o bloco "App provisório" do `eslint.config.js`.
3. Se quiser, apague `%LOCALAPPDATA%\baly-cli\sessoes\app-provisorio\` (só contas de teste).
