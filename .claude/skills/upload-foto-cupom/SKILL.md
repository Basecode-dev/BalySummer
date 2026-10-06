---
name: upload-foto-cupom
description: Pipeline da foto do cupom fiscal e da leitura do QR no Vai de Baly. Use ao mexer no passo 1 (leitura do QR pela câmera, foto do QR, modo instalado do iPhone, leitura no servidor) ou no passo 2 do envio de cupom (câmera, galeria, HEIC, compressão e remoção de EXIF/GPS, URL de upload assinada, buckets do Supabase Storage e políticas, regravação com sharp, SHA-256 e dHash, leitura do QR da própria foto com zxing-wasm), na URL assinada da moderação, na cópia diária das fotos, na limpeza de órfãs e na retenção.
---

# Foto do cupom e leitura do QR: do celular à tela do auditor

A foto contém dado pessoal (pode ter **CPF na nota**) e é a principal evidência contra fraude. Metas: **privada**,
**leve** (~0,5 MB), **sem metadados**, **com o QR conferido** e **com cópia de segurança** (o backup do Supabase não
inclui arquivos).

```
celular: foto → decodifica → reduz p/ 2.000 px → JPEG q≈0,8 (sem EXIF) → upload direto (URL assinada)
                                                                              │
servidor: baixa de cupons-upload → valida conteúdo → sharp regrava → SHA-256 + dHash + QR da foto (zxing-wasm)
          → grava em cupons → apaga original                                   │
painel: auditor com papel → URL assinada de 5 min → foto + selo "QR da foto confere / é de outra nota / ilegível"
job:    cópia diária das fotos novas → projeto de homologação (bucket privado cupons-copia)
```

## 1. Leitura do QR (passo 1)

- **Leitor ao vivo:** `BarcodeDetector` nativo quando existir (Chrome/Android); senão `barcode-detector` (ZXing-C++ em
  WebAssembly) com o `.wasm` servido pelo nosso domínio e `'wasm-unsafe-eval'` na CSP dessa rota. `import()` dinâmico.
- **Nenhuma troca de rota ou de hash durante a leitura:** no iPhone com o site instalado, o WebKit revoga a câmera e
  para o vídeo a cada navegação (V16). Toda a leitura acontece num único componente, sem mudar a URL.
- **iPhone com o site instalado** (`display-mode: standalone` + iOS): o padrão é **"Tirar foto do QR"** com
  `<input type="file" accept="image/*" capture="environment">` e leitura da imagem. A câmera ao vivo fica como opção.
- **Se o leitor do aparelho falhar** (WebAssembly bloqueado em iOS antigo, erro de câmera, V36): enviar a foto do QR
  (comprimida, ~1.000 px) a uma Server Action que lê com `zxing-wasm` no servidor.
- **URL do QR (V5):** aceitar v1 (`chNFe=`), v2 (`p=<chave>|2|<amb>|<idCSC>|<hash>`) e v3 (`p=<chave>|3|<amb>` e, em
  contingência, `…|<dia>|<valor>|<tp_idDest>|<idDest>|<assinatura>`). Recusar `amb = 2`. Chave validada no formato
  alfanumérico com DV ASCII − 48 (M1).

## 2. Foto do cupom no aparelho (passo 2)

- `<input type="file" accept="image/*" capture="environment">` + botão para galeria (sem `capture`).
- Decodificar com `createImageBitmap(file, { imageOrientation: 'from-image' })`; desenhar em `OffscreenCanvas` (Web
  Worker quando disponível) ou `<canvas>`, lado maior ≤ 2.000 px. Nunca criar canvas do tamanho original (o iOS limita
  a área do canvas e aparelhos de entrada ficam sem memória com fotos de 48 MP).
- `toBlob('image/jpeg', 0.8)`; acima de 600 KB, repetir com qualidade menor (mínimo ~0,6). O canvas remove EXIF e GPS.
- **HEIC:** o Safari decodifica; o Chrome no Android geralmente não. Se falhar, pedir a foto pela câmera do site. O
  `sharp` do servidor **não** lê HEIC.
- Recusar antes de enviar: arquivo > 10 MB ou que não decodifica.
- Legibilidade (só alerta): variância do Laplaciano e brilho em ~512 px; dica "enquadre o cupom inteiro, **com o QR
  visível**", porque o QR da foto é conferido.
- Mostrar os ✓ do protótipo com valores reais ("3,8 MB → 412 KB").

## 3. Upload direto ao Storage

- Buckets **privados**, criados por migração:
  - `cupons-upload`: entrada temporária. `file_size_limit` 10 MB, `allowed_mime_types` `image/jpeg`, `image/png`, `image/webp`;
  - `cupons`: versão final, gravada só pelo servidor.
- **Nenhuma política de `storage.objects` para `anon`/`authenticated`**: o participante não lista, não lê e não grava
  diretamente.
- Server Action `pedirUploadFoto()`: sessão + Turnstile + rate limit (20/h) → caminho `{user_id}/{uuid}.jpg` gerado
  **no servidor** → `createSignedUploadUrl(caminho)` com o cliente secreto → devolve `{ path, token }`.
- O navegador envia com `uploadToSignedUrl(path, token, blob, { contentType: 'image/jpeg' })`. A foto não passa pela
  função da Vercel (limite de 4,5 MB).

## 4. Processamento no servidor (antes de `submit_receipt`)

Runtime **Node** (o `sharp` e o `zxing-wasm` não rodam no Edge). Validar que `path` começa com o `user_id` da sessão.

```ts
import sharp from 'sharp'
import { createHash } from 'node:crypto'
import { readBarcodes } from 'zxing-wasm/reader'

const original = await baixar('cupons-upload', path)            // Buffer; recusar se > 10 MB
const meta = await sharp(original, { limitInputPixels: 40_000_000 }).metadata()
if (!['jpeg', 'png', 'webp'].includes(meta.format ?? '')) throw new Error('formato_invalido')

const final = await sharp(original, { limitInputPixels: 40_000_000, failOn: 'error' })
  .rotate()                                                   // aplica a orientação do EXIF
  .resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true })
  .jpeg({ quality: 80, mozjpeg: true })                       // o sharp não copia metadados por padrão
  .toBuffer()

const sha256 = createHash('sha256').update(final).digest('hex')
const dhash = await dHash(final)                              // bigint de 64 bits (sinal fraco)

// QR da própria foto (V9): confere com a chave enviada?
const [qr] = await readBarcodes(new Uint8Array(final), { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 1 })
const chaveDaFoto = qr ? extrairChaveDaUrlQr(qr.text) : null  // mesmo parser do passo 1 (v1/v2/v3)
const qrConfere = chaveDaFoto === null ? 'ilegivel' : chaveDaFoto === chaveEnviada ? 'sim' : 'nao'

await gravar('cupons', `${userId}/${uuid}.jpg`, final)
await apagar('cupons-upload', path)
```

- **QR da foto** é o sinal antifraude mais forte da foto: `nao` (outra nota) pesa muito; `sim` reduz o risco e
  dispensa o auditor de conferir a chave à mão; `ilegivel` é só informativo (não bloqueia o envio).
- **dHash é sinal fraco:** cupons da mesma loja têm layout quase idêntico e geram falso positivo. Distância de Hamming
  ≤ 4 (calibrar com fotos reais) → "foto parecida", peso baixo. **SHA-256 igual** → "foto idêntica", peso alto.
- Se `sharp` falhar, o cupom **não** é criado ("Não conseguimos processar a foto. Tente de novo com boa luz."). Se só o
  QR falhar, segue com `ilegivel`.
- Guardar em `receipt_photos`: caminho, bytes, largura, altura, `sha256`, `dhash`, `qr_lido`, `qr_confere`. Várias
  fotos por cupom (`ordem`), até `settings.max_fotos_cupom`.

## 5. Leitura na moderação

- A página de moderação (Server Component) chama a DAL com papel `auditor` ou `gestao` e só então gera
  `createSignedUrl(caminho, 300)`. Pré-gerar também a URL do próximo cupom da fila.
- **Nunca** gravar URL assinada no banco, em log ou no Sentry. Nunca usar URL pública.
- O participante não vê a foto depois de enviada; se isso mudar, URL assinada só para o dono.
- CSP do painel: `img-src` com o domínio do projeto Supabase.

## 6. Cópia, limpeza e retenção

- **Cópia diária (V4):** job no GitHub Actions copia as fotos novas de `cupons` para o bucket privado `cupons-copia`
  do projeto de homologação e marca `copiada_em`. Teste de restauração antes do go-live.
- **Ninguém apaga fotos** pela aplicação: só o job de retenção, com credencial própria.
- Fotos em `cupons-upload` com mais de 24 h (órfãs): apagar por job.
- Fotos de `cupons` e da cópia após o prazo da A7 (proposta: 90 dias depois do fim dos resgates): apagar em lotes.
- Apagar pela **API do Storage** (Route Handler protegido chamado pelo job), não por SQL em `storage.objects`.

## 7. Testes obrigatórios

- [ ] JPEG com GPS enviado direto (burlando o cliente) sai sem EXIF.
- [ ] Arquivo `.jpg` que na verdade é PDF/HTML é recusado.
- [ ] Imagem gigante (ex.: 20.000 × 20.000) é recusada pelo `limitInputPixels`, sem derrubar a função.
- [ ] Usuário A não consegue ler, listar nem sobrescrever o caminho de B.
- [ ] Foto da nota certa → `qr_confere = sim`; foto de outra nota → `nao`; foto sem QR visível → `ilegivel`.
- [ ] Foto idêntica gera o sinal forte; duas notas diferentes da mesma loja **não** geram "foto idêntica".
- [ ] QR v1, v2 e v3 (inclusive contingência) lidos da câmera e da foto.
- [ ] Fluxo completo em iPhone (Safari e **instalado**), iOS antigo (leitura no servidor) e Android de entrada.
- [ ] Cópia diária roda e uma foto copiada é restaurada.
