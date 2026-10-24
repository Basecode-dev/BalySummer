# Dia 0 · Teste rápido de foto e QR (24/10/2026)

> **Superado em 24/10/2026 pela versão simplificada (S1 e S2 de `DECISOES-DIA-0.md`):** o servidor não decodifica imagem nem lê QR, e `sharp` e `zxing-wasm` foram removidos. Este registro fica como histórico.

**Resultado: o pipeline funciona** no Node 24.15 + pnpm 11 endurecido (Windows), num processo filho com `env: {}` e
com o modelo de permissões do Node (`--permission --allow-fs-read=<dirs> --allow-addons`). Nenhuma proteção foi
desligada.

**Pacotes** (commit `6b8e6d2` na branch `worktree-agent-a5ac9494d211c8bcc`, só `packages/core/package.json` e o
lockfile):
- `sharp` 0.35.5: repositório `lovell/sharp`, proveniência SLSA, 27 dias de publicação; binários `@img/*` com libvips LGPL-3.0 (ligação dinâmica, aceitável).
- `zxing-wasm` 3.1.6: repositório `Sec-ant/zxing-wasm`, proveniência, 5 dias de publicação.
- Nenhum `allowBuilds`.
- `pnpm audit signatures`: 213 ok.

| Teste | Resultado |
|---|---|
| Regravação (rotate + resize + mozjpeg) | Sem EXIF, GPS, XMP nem ICC no final; orientação corrigida |
| QR da foto final | Confere / outra nota / ilegível, como esperado |
| Rede | 0 tentativas; `.wasm` local, com o SHA conferido contra `ZXING_WASM_SHA256` |
| PNG, SVG ou texto renomeados | Recusados pela assinatura dos bytes (0,1 ms); o `sharp.block` também recusa sozinho |
| WebP, TIFF, GIF, AVIF, SVG | Recusados pelo `sharp.block` (no controle sem bloqueio, são lidos) |
| Cabeçalho de 30.000² ou 10.000² | Recusado em ~2 ms (`limitInputPixels: 40M`) |
| JPEG truncado / 11 MB | Recusado |
| Filho travado | Morto pelo timeout do `fork` (~2 s) |
| Tempo (foto de ~1 MB) | **269 ms** com o filho já aberto; **514 ms** abrindo um filho por foto |

**APIs para `packages/core/src/foto/`:**
- `sharp.block({ operation: ['VipsForeignLoad'] })`;
- `sharp.unblock({ operation: ['VipsForeignLoadJpegBuffer'] })`;
- `sharp.concurrency(1)` e `sharp.cache(false)`;
- entrada com `limitInputPixels: 40_000_000`, `failOn`, `sequentialRead: true`;
- `.timeout({seconds:10}).rotate().resize({width:2000,height:2000,fit:'inside',withoutEnlargement:true}).jpeg({quality:80,mozjpeg:true})`;
- `prepareZXingModule({ overrides: { wasmBinary } })`, com o SHA conferido;
- `readBarcodes(final, { formats:['QRCode'], tryHarder:true, maxNumberOfSymbols:1 })`, **sempre conferindo `isValid`**.

## Cuidados para o Dia 1 em diante
1. **Nunca passar o upload bruto ao zxing.** O decodificador interno dele não tem limite de pixels (10.000² levou 1,1 s e 306 MB). Ler o QR **só da imagem já regravada pelo sharp**, inclusive no plano B da leitura no servidor.
2. **`failOn`:** a documentação do sharp recomenda `'warning'` para entrada não confiável. Decidir com fotos reais de celular no piloto. Até lá, usar `'warning'` e registrar as recusas.
3. **`sharp.block` vale para o processo inteiro:** só dentro do processo filho (quebraria o `next/image` no servidor).
4. **No Windows, `env: {}` não chega vazio** (o libuv copia PATH, USERPROFILE etc.); os segredos do pai **não** chegam. No Linux (CI, Vercel), o ambiente vem vazio de fato.
5. **A memória da libvips fica fora do heap do V8:** as proteções reais são `limitInputPixels` e o timeout do `fork`.
6. **O SHA-256 do final depende da versão do sharp e do mozjpeg:** para "foto idêntica", comparar também o hash do original. Não atualizar o sharp no meio da campanha sem pensar nisso.
7. Na Vercel (etapa das telas), o tracing precisa incluir o `.wasm` e o arquivo do processo filho.

## Encontrado de passagem (não é dos pacotes novos)
- **`zod` 4.6.5 com vulnerabilidade de gravidade alta** (GHSA-mrhx-c7xc-m3w5, corrigida em 4.6.6). Por causa dela, **`pnpm audit --prod --audit-level high` já falha hoje na `main`**. Corrigir pela skill `dependencias-seguras`.
- `vite` 8.3.0 a 8.3.2 (via `vitest`, só desenvolvimento).
