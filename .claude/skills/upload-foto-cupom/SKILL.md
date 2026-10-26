---
name: upload-foto-cupom
description: Pipeline da foto do cupom fiscal e da leitura do QR no Vai de Baly (versão simplificada, DECISOES-DIA-0 §4). Use ao mexer na leitura e validação do QR (texto v1/v2/v3, chave), em `cupom url` (URL de upload, uploads_emitidos, buckets do Supabase Storage), em `cupom processar` (TypeScript puro, sem decodificar imagem: assinatura JPEG, dimensões pelo SOF, remoção de APP1–APP13, APP15 e COM, corte depois do EOI, SHA-256), na URL de leitura da moderação (60 s, photo_views), no link da página oficial (consulta_uf), nas fotos de teste montadas em bytes, na limpeza de órfãs, na retenção e, na etapa das telas, na compressão no navegador (JPEG até 2.000 px e 3 MB), na câmera, foto do QR, iPhone instalado, HEIC e na leitura do QR da foto no navegador do auditor (barcode-detector).
---

# Foto do cupom e leitura do QR: do celular à tela do auditor

A foto contém dado pessoal (pode ter **CPF na nota**) e é a principal evidência do auditor: sem SEFAZ (D30), quem
decide é o humano, com a foto, a chave, os sinais e, quando há gatilho, a página oficial da nota. Metas: **privada**,
**leve** (JPEG até 2.000 px no lado maior e até 3 MB), **sem metadados** e, na produção, **com cópia de segurança**
(o backup do Supabase não inclui arquivos).

**Versão simplificada (DECISOES-DIA-0 §4, S1 e S2):** o navegador comprime; o servidor **não decodifica imagem** e
**não lê o QR da foto**. Saem `sharp`, `zxing-wasm` no servidor, processo filho, permissões do Node, `failOn`,
`ZXING_WASM_SHA256` e o projeto separado de fotos (AC-18). Onde uma spec ainda citar esses itens, vale o §4.

```
aparelho (telas) ou CLI (semana): foto → JPEG, lado maior ≤ 2.000 px, ≤ 3 MB → upload direto (URL do servidor)
                                                                                │
cupom url:       sessão + Turnstile + limite → caminho {uid}/{uuid}.jpg gerado pelo servidor → uploads_emitidos
cupom processar: tamanho → assinatura JPEG → segmentos: SOF (dimensões), sai APP1–APP13, APP15 e COM → corta após
                 o EOI → SHA-256 (original e final) → grava em `cupons` → register_receipt_photo (o original fica: P-108)
moderação:       auditor com papel → URL de leitura de 60 s (photo_views) → página oficial (consulta_uf) + "copiar
                 chave" → QR da foto lido no navegador do auditor (barcode-detector), só como ajuda visual
```

## 1. QR e chave (passo 1)

- **Texto do QR (V5):** aceitar v1 (`chNFe=`), v2 (`p=<chave>|2|<amb>|<idCSC>|<hash>`) e v3 (`p=<chave>|3|<amb>` e,
  em contingência, `…|<dia>|<valor>|<tp_idDest>|<idDest>|<assinatura>`). Recusar `amb = 2`. Parser estrito em
  `packages/core/src/nfce/`, o mesmo para a câmera e a foto do QR.
- **Chave (`cupom checar-chave`):** formato alfanumérico com DV ASCII − 48 (M1), DV do CNPJ, `tpEmis`, mês dentro do
  período e não futuro, número > 0, modelo 65.
- **A URL do QR enviada pelo cliente nunca é guardada nem aberta** (pode ser forjada e pode trazer o CPF do
  consumidor): no banco fica só a **chave**. Ninguém faz `fetch` da URL do QR (SSRF).
- **Link do auditor (S3):** o servidor mostra o endereço de `consulta_uf` (UF → página pública de consulta da NFC-e,
  preenchida com fonte citada) pela UF da chave. Sem linha para a UF, o auditor usa o endereço impresso no cupom.
  "Copiar chave" sempre.
- **Etapa das telas:**
  - leitor ao vivo: `BarcodeDetector` nativo quando existir; senão `barcode-detector` (WebAssembly) com o `.wasm`
    servido pelo nosso domínio e `'wasm-unsafe-eval'` na CSP dessa rota; `import()` dinâmico;
  - **nenhuma troca de rota ou de hash durante a leitura:** no iPhone com o site instalado, o WebKit revoga a câmera a
    cada navegação (V16);
  - **iPhone instalado** (`display-mode: standalone` + iOS): o padrão é **"Tirar foto do QR"** (`<input type="file"
    accept="image/*" capture="environment">`); a câmera ao vivo fica como opção;
  - se o leitor do aparelho falhar (iOS antigo, V36): o participante digita a chave. O servidor não lê QR.

## 2. Foto do cupom no aparelho (passo 2; etapa das telas)

- `<input type="file" accept="image/*" capture="environment">` + botão para galeria (sem `capture`).
- Decodificar com `createImageBitmap(file, { imageOrientation: 'from-image' })` e desenhar em `OffscreenCanvas` (ou
  `<canvas>`) **redimensionando: lado maior ≤ 2.000 px** (nunca criar canvas do tamanho original).
- `toBlob('image/jpeg', …)`, **até 3 MB**; até 3 fotos por cupom. O canvas remove EXIF e GPS e já aplica a
  orientação (o servidor descarta o APP1, onde fica a orientação do EXIF).
- **HEIC:** o Safari decodifica; o Chrome no Android geralmente não. Se falhar, pedir a foto pela câmera do site. O
  servidor só aceita JPEG.
- Legibilidade (variância do Laplaciano, brilho) **só alerta**; dica "enquadre o cupom inteiro, **com o QR e a chave
  visíveis**".
- Mostrar os ✓ do protótipo com valores reais ("3,8 MB → ~0,9 MB").
- **Na semana**, a CLI faz o papel do celular: envia **JPEG montado em bytes** pelo script (SOI, APP0, SOF, SOS,
  dados, EOI), sem precisar de QR legível; nunca foto baixada da internet.

## 3. URL de upload (`cupom url`)

- Buckets **privados**, criados por migração (frente B):
  - `cupons-upload`: entrada temporária, `file_size_limit` **3 MB**, `allowed_mime_types` só **`image/jpeg`** (confere
    só o tipo declarado; os bytes são conferidos no processamento);
  - `cupons`: versão final, gravada só pelo servidor.
- **Nenhuma política de `storage.objects` para `anon`/`authenticated`**: o participante não lista, não lê e não grava
  diretamente. Protocolo S3 desligado.
- Serviço: sessão + Turnstile (o único do cupom) + limites (**20 por hora por participante e 60 por hora por IP**) →
  caminho `{user_id}/{uuid}.jpg` gerado **no servidor** e registrado em `uploads_emitidos` →
  `createSignedUploadUrl(caminho)` com o `dbAdmin`, **sem `upsert`** → devolve `{ path, token }`. O cliente nunca
  escolhe o caminho.
- O cliente envia com `uploadToSignedUrl(path, token, blob, { contentType: 'image/jpeg' })`. A foto não passa pela
  função (limite de 4,5 MB da Vercel, na etapa das telas).
- O token do Storage vale 2 h e não dá para encurtar: quem impõe os **5 min** é `uploads_emitidos.expira_em`. Por
  isso **cada caminho de `uploads_emitidos` é processado uma vez só**, e o `processar` **não apaga o original**
  (P-108): com o caminho ocupado, um segundo PUT na mesma URL (sem `upsert`) dá 409. Quem apaga é o job
  `limpar-fotos`, que só recebe o original 3 h depois da emissão; na produção, esse job precisa estar agendado.

## 4. Processamento (`cupom processar`)

**TypeScript puro em `packages/core/src/foto/`, sem dependência e sem decodificador de imagem:** o código só percorre
os marcadores do JPEG. Os bytes continuam sendo do atacante: todo tamanho lido do arquivo é conferido contra o que
resta dele antes de usar, e a varredura é uma passada só (tempo linear). Lê de `cupons-upload`, grava em `cupons`.

1. **Caminho só de `uploads_emitidos`** (do participante, dentro de `expira_em`, ainda não processado) e **tamanho
   pelos metadados antes de baixar** (> 3 MB → `foto_grande`).
2. **Assinatura:** começa com `FF D8 FF`; senão `foto_tipo_invalido` (PDF, SVG, PNG, HEIC e GIF param aqui).
3. **Segmentos:** cada marcador é `FF xx` (bytes `FF` de preenchimento podem vir antes). Fora dos dados, só SOI e EOI
   não têm tamanho (RST, TEM ou um segundo SOI ali → `foto_corrompida`); os demais têm 2 bytes de tamanho (big-endian,
   contando os próprios 2). Tamanho < 2 ou que passa do fim do arquivo → `foto_corrompida`.
   - **Mantém** APP0 (`E0`, JFIF) e APP14 (`EE`, Adobe), que os decodificadores usam, e os segmentos da imagem.
   - **Remove** APP1 a APP13 (`E1`–`ED`: EXIF, GPS, XMP, perfil ICC…), APP15 (`EF`) e COM (`FE`), onde estiverem.
     Sem o perfil ICC, as cores podem mudar um pouco; a leitura do cupom não muda.
   - Depois de cada SOS (`DA`), os dados comprimidos vão até o próximo marcador: `FF 00` e RST0–RST7 (`D0`–`D7`)
     fazem parte dos dados. JPEG progressivo tem vários SOS, com outros segmentos entre eles.
4. **Dimensões pelo SOF** (`C0`–`CF`, exceto `C4`, `C8` e `CC`): altura nos bytes 5–6 e largura nos 7–8, contando
   do `FF` do marcador. Sem SOF, com dois SOF, SOF depois do SOS ou lado 0 → `foto_corrompida`; lado maior que
   **2.048 px** → `foto_grande`.
5. **Corte no EOI** (`FF D9`): tudo o que vem depois sai (ZIP, HTML, outro arquivo colado). Fim do arquivo sem EOI →
   `foto_corrompida`.
6. **SHA-256 do original** (bytes recebidos) **e do final** (bytes regravados), com `node:crypto`. O do original
   alimenta `foto_repetida` e `reenvio_mesma_foto`.
7. **Gravação:** grava a foto final em `cupons`, chama `register_receipt_photo` (só `service_role`, com `p_user_id` +
   `p_session_id`; caminho, aparelho e IP lidos de `uploads_emitidos`, nunca de parâmetro). O original fica para o job
   `limpar-fotos` (P-108). Em
   `receipt_photos`: caminho, bytes, largura, altura e os dois SHA-256 (nomes de coluna definidos pela frente B).
   Nada de QR da foto no banco.

Esboço (os códigos são os do contrato; a S-03 alinhada é a referência):

```ts
// packages/core/src/foto/jpeg.ts: só percorre bytes; nenhum decodificador de imagem
import { createHash } from 'node:crypto'

const LADO_MAX = 2048
const remover = (m: number): boolean => (m >= 0xe1 && m <= 0xed) || m === 0xef || m === 0xfe // APP1–13, APP15, COM
const ehSof = (m: number): boolean => m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc
const ehRst = (m: number): boolean => m >= 0xd0 && m <= 0xd7
const CORROMPIDA = { ok: false, erro: 'foto_corrompida' } as const

export function limparJpeg(bytes: Uint8Array) {
  const b = (k: number): number => bytes[k] ?? -1 // fora do arquivo = -1: nunca lê além do fim
  if (b(0) !== 0xff || b(1) !== 0xd8 || b(2) !== 0xff) return { ok: false, erro: 'foto_tipo_invalido' } as const
  const partes: Uint8Array[] = [bytes.subarray(0, 2)] // SOI
  let i = 2
  let largura = 0
  let altura = 0
  let sofs = 0
  let viuSos = false
  for (;;) {
    if (b(i) !== 0xff) return CORROMPIDA
    while (b(i + 1) === 0xff) i++ // preenchimento antes do marcador
    const m = b(i + 1)
    if (m === 0xd9) {
      partes.push(bytes.subarray(i, i + 2)) // EOI: o que vem depois é descartado
      break
    }
    if (m < 0 || m === 0x00 || m === 0x01 || m === 0xd8 || ehRst(m) || i + 4 > bytes.length) return CORROMPIDA
    const fim = i + 2 + ((b(i + 2) << 8) | b(i + 3)) // o tamanho conta os próprios 2 bytes
    if (fim < i + 4 || fim > bytes.length) return CORROMPIDA
    if (ehSof(m)) {
      sofs += 1
      if (sofs > 1 || viuSos || fim < i + 9) return CORROMPIDA
      altura = (b(i + 5) << 8) | b(i + 6)
      largura = (b(i + 7) << 8) | b(i + 8)
    }
    if (!remover(m)) partes.push(bytes.subarray(i, fim))
    i = fim
    if (m === 0xda) {
      // SOS: dados comprimidos até o próximo marcador (FF 00 e RSTn fazem parte dos dados)
      if (sofs === 0) return CORROMPIDA
      viuSos = true
      let j = i
      while (j < bytes.length && !(b(j) === 0xff && b(j + 1) !== 0x00 && !ehRst(b(j + 1)))) j++
      if (j >= bytes.length) return CORROMPIDA // acabou sem EOI
      partes.push(bytes.subarray(i, j))
      i = j
    }
  }
  if (sofs === 0 || largura === 0 || altura === 0) return CORROMPIDA
  if (largura > LADO_MAX || altura > LADO_MAX) return { ok: false, erro: 'foto_grande' } as const
  const final = Buffer.concat(partes)
  const sha = (x: Uint8Array): string => createHash('sha256').update(x).digest('hex')
  return { ok: true, final, largura, altura, sha256Original: sha(bytes), sha256Final: sha(final) } as const
}
```

**Resultados e sinais** (o sistema aponta, o auditor decide):
- **SHA-256 do original igual** ao de outro cupom → sinal `foto_repetida`; reenvio com o mesmo SHA-256 do original →
  `reenvio_mesma_foto`.
- Estrutura inválida → foto recusada ("Não conseguimos abrir a foto. Tire outra.").
- Saem os sinais `qr_outra_nota*` e `qr_ilegivel` (S2): o servidor não lê o QR da foto.
- Miniatura e dHash (v2.0 §6.5) ficam fora da versão simplificada: exigiriam decodificar a imagem no servidor.

## 5. Leitura na moderação (`moderacao ver`)

- O serviço confere o papel (`private.papel`, auditor) e só então gera **`createSignedUrl(caminho, 60)`**: URL de
  **60 s**, registrada em `photo_views`, só para o cupom reservado pelo auditor (ou aberto por protocolo, com motivo).
- **Nunca** gravar URL assinada no banco, em log, na saída da CLI ou no Sentry. Nunca usar URL pública.
- A saída da equipe é mascarada: sem caminho de foto, sem `*_enc`, sem URL crua do QR.
- **QR da foto (S2, etapa das telas):** o navegador do auditor pode ler o QR da foto com `barcode-detector` e mostrar
  "confere / não confere" com a chave do cupom, **só como ajuda visual**: nada é gravado nem enviado ao servidor. A
  chave impressa também fica visível na foto.
- O participante não vê a foto depois de enviada; se isso mudar, URL assinada só para o dono.
- Etapa das telas: CSP do painel com `img-src` do projeto Supabase; sem download, `no-store`, `no-referrer`.

## 6. Cópia, limpeza e retenção

- **Na produção:** cópia diária das fotos para a **org de backup separada**, com identidade só-leitura (v2.0 D41,
  §10.3), e teste de restauração antes do go-live. Na semana, o dev só tem fotos sintéticas.
- **Ninguém apaga fotos** pela aplicação: só o job de retenção, com credencial própria.
- Fotos em `cupons-upload` sem processamento (órfãs): apagar por job, com margem de 25 h.
- Fotos de `cupons` e da cópia após o prazo da A7 (proposta: 90 dias depois do fim dos resgates): apagar em lotes.
- Apagar pela **API do Storage**, não por SQL em `storage.objects`.

## 7. Testes obrigatórios

Vitest com **bytes montados à mão** (sem arquivo de imagem e sem pacote gerador):
- [ ] JPEG mínimo (SOI, APP0, DQT, SOF0, DHT, SOS, dados, EOI) passa, com largura e altura lidas do SOF.
- [ ] APP1 com EXIF e GPS, APP2–APP13, APP15 e COM saem (também entre dois SOS); APP0, APP14 e os segmentos da imagem
      ficam iguais e na mesma ordem.
- [ ] Bytes depois do EOI (HTML, ZIP) são cortados; poliglota JPEG+HTML em COM ou depois do EOI sai limpo.
- [ ] SHA-256 do original = o dos bytes recebidos; o do final = o dos bytes gravados.
- [ ] Sem SOF, dois SOF, SOF depois do SOS ou lado 0 → `foto_corrompida`; lado de 2.049 px → `foto_grande`; 2.048 px
      passa.
- [ ] PDF, PNG, SVG, GIF e HEIC renomeados para `.jpg` → `foto_tipo_invalido`.
- [ ] Tamanho de segmento < 2 ou além do fim, arquivo truncado e arquivo sem EOI → `foto_corrompida`, sem exceção.
- [ ] `FF 00` e RST dentro dos dados não encerram a varredura; preenchimento `FF FF` antes de marcador é aceito.
- [ ] Arquivo de 3 MB só de segmentos pequenos: uma passada, sem estourar tempo nem memória.

Serviço e banco:
- [ ] Arquivo de 5 MB é recusado antes de baixar.
- [ ] O mesmo caminho processado duas vezes → recusado; caminho vencido (5 min) ou de outro participante → recusado.
- [ ] Usuário A não consegue ler, listar nem sobrescrever o caminho de B (listar a pasta de outro → vazio).
- [ ] 21ª URL de upload na hora do participante e 61ª do IP → recusadas.
- [ ] URL de leitura depois de 61 s → recusada; toda URL emitida tem linha em `photo_views`.
- [ ] Foto idêntica gera `foto_repetida`; reenvio com a mesma foto → `reenvio_mesma_foto`.
- [ ] QR v1, v2 e v3 (inclusive contingência) aceitos pelo parser; a URL do QR do cliente não aparece em coluna nenhuma.
- [ ] Etapa das telas: compressão (≤ 2.000 px, ≤ 3 MB) em iPhone (Safari e **instalado**) e Android de entrada; QR da
      foto lido no navegador do auditor.
- [ ] Produção: cópia diária roda e uma foto copiada é restaurada.
