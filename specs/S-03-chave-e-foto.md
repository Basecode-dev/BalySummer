# S-03 · Chave e foto do cupom | Frente U (serviços e CLI) + B (migração 2 `cupom_v2`) | Status: rascunho

Fontes: plano v3 §3.1, §5.2, §6 (itens 7 e 8); v2.0 §6.5, AC-1, AC-14, AC-29, AC-30; `CONTRATO-TELAS.md` (K1–K10,
§1.3, §1.4, L06); `DECISOES-DIA-0.md` (prevalece; versão simplificada no §4, S1 a S3, e os §4.4 e §4.5). Depende da S-01/S-02 (sessão,
`IpConfiavel`, Turnstile, `rate_hit_srv`, `private.sessao_valida`, `tests.sessao()`: migração 1). A S-04 consome o
`foto_id`; a S-06 usa `consulta_uf`.

## Telas que servem (protótipo: função e linhas)
- `viewCupom` passo 1 (l. 1223–1228), `scanResult` (l. 1211–1218), `doScan` (l. 1258–1262): "Cupom encontrado" e
  "Cupom já utilizado · Bloqueado" (l. 1213). Contrato K1 a K6.
- Folha "Digitar chave de acesso" (l. 1270–1284). **Ajustes (v2 A.2):** chave alfanumérica, letras em maiúsculas;
  emissão em mês/ano, não dd/mm.
- `viewCupom` passo 2 (l. 1229–1236, 1287). Contrato K7 a K10. **Ajuste:** "JPG ou PNG · até 10 MB" (l. 1234) vale
  para o arquivo escolhido no aparelho; o navegador comprime (JPEG, lado maior até 2.000 px, até 3 MB) e o servidor só
  recebe esse JPEG.

## Comandos (CLI) e serviços (`packages/core`): nome · entrada (Zod) · saída
Ordem: `Zod → (Turnstile) → SessaoVerificada → limite → função SQL → erro mapeado → Zod`; contexto `IpConfiavel` +
user-agent + aparelho (sintéticos por persona na CLI); resultado `{ok, dados}` ou `{ok:false, erro}` (contrato §1.1).
**Turnstile só em `cupom url`**, uma vez por cupom (DECISOES): `checar-chave` não pede; `processar` (e o `enviar` da
S-04) ficam protegidos pela posse do upload emitido e pelos limites no banco.
Saída legível e `--json`; a CLI **nunca imprime** a `url_upload`, o caminho nem o texto do QR.

| Comando · serviço | Entrada (Zod) | `dados` |
|---|---|---|
| `cupom checar-chave --chave … \| --qr "…"` · `cupom/checarChave` | só `chave` (trim, sem espaços, maiúsculas, `^[0-9]{6}[A-Z0-9]{12}[0-9]{26}$`), §4.4. Com `--qr`, a CLI faz o papel do aparelho: extrai a chave com `lerQr` e envia só ela | `{chave, uf, cnpj (formatado), loja?, cidade?, emissao (MM/AAAA), modelo:65}`, sem dados do QR (§4.4) |
| `cupom url [--arquivo f.jpg]` · `cupom/pedirUpload` | `turnstile` (1–2.048) | `{foto_id (uuid), url_upload, max_bytes, tipo:'image/jpeg', expira_em}`. A CLI mostra só `foto_id` e `expira_em`; com `--arquivo`, faz o PUT na `url_upload` (papel do celular) |
| `cupom processar --foto <uuid>` · `cupom/processarFoto` | `foto_id` (uuid) | `{foto_id, bytes_final, metadados_removidos:true}` |

Módulos puros, sem banco (Dia 1): `nfce/chave.ts` (`validarChave(chave, {inicio, fim, hoje})`, a mesma regra do banco),
`nfce/qr.ts` (`lerQr(texto)` → `{chave, versao, ambiente}`; roda no aparelho, importado de `@baly/core`, e na CLI, nunca
no serviço) e `foto/` (tratamento do JPEG em TypeScript puro).

### Regras da chave (cliente, serviço e banco; AC-29)
Posições: cUF (1–2) · AAMM (3–6) · CNPJ (7–20) · modelo (21–22) · série (23–25) · número (26–34) · `tpEmis` (35) ·
cNF (36–43) · DV (44).
1. formato alfanumérico; 2. DV módulo 11 com ASCII − 48 (como hoje); 3. cUF existente;
4. **DV do CNPJ alfanumérico** (2 dígitos, módulo 11, pesos 2 a 9 da direita, ASCII − 48); CNPJ de 14 caracteres
   iguais recusado; 5. modelo 65; 6. **`tpEmis` ∈ {1, 9}** (9 = contingência); 7. **número > 0**;
8. mês de 01 a 12, **dentro do período** (`compras_inicio`/`compras_fim`, mês inteiro) e **não futuro** (mês corrente
   no fuso de São Paulo).

### Leitura do QR (V5): pura, sem rede, no aparelho
- O serviço recebe só a chave (§4.4): o texto do QR é lido no aparelho (ou na CLI, com `--qr`) e não sai dele.
- v1: parâmetro `chNFe`; v2: `p=<chave>|2|<amb>|…`; v3: `p=<chave>|3|<amb>` e, em contingência,
  `…|<dia>|<valor>|<tp_idDest>|<idDest>|<assinatura>`.
- Parser WHATWG (`URL`) e só o parâmetro de 1º nível (`URLSearchParams`), nunca busca por `p=` no texto. Parâmetro
  ausente ou repetido → `qr_nao_reconhecido`; `amb = 2` → `qr_homologacao`.
- **Sem validação de host** (DECISOES §4, S3): a URL nunca é aberta, então só a chave interessa. Só a chave segue para
  o serviço; versão, ambiente, URL, `cDest` e `idDest` são descartados no aparelho: nada vai para banco, log, Sentry ou
  saída. Ninguém acessa a URL do QR (SSRF).
- O QR lido no aparelho só fornece a chave (o cliente pode forjá-lo). **O servidor não lê o QR da foto** (S2): na
  moderação, o navegador do auditor pode lê-lo só como ajuda visual, sem gravar (S-06). Saem `foto_qr_outra_nota` e
  o aviso `qr_ilegivel` (§4.4).

### Pipeline de `cupom processar` (§5.2; DECISOES §4, S1)
1. `claim_upload`: upload do dono, `emitido` e dentro de `expira_em` → `processando`. Uma vez só; na corrida, um vence.
2. Tamanho pelos metadados do Storage **antes de baixar**: acima de 3 MB → `photo_too_big`.
3. O serviço baixa os bytes de `cupons-upload` (cliente secreto) e chama `foto/` (TypeScript puro, sem dependência e
   **sem decodificar a imagem**; uma passada, e todo tamanho lido do arquivo é conferido contra o que resta dele):
   - assinatura `FF D8 FF`, senão `photo_not_jpeg` (PDF, SVG, PNG, HEIC e texto param aqui);
   - segmentos: tamanho menor que 2 ou além do fim, arquivo truncado ou sem EOI → `photo_unprocessable`;
   - dimensões pelo SOF: sem SOF → `photo_unprocessable`; lado maior que 2.048 px → `photo_too_many_pixels`;
   - **remove** APP1 a APP13 (EXIF, GPS, XMP, ICC…), APP15 e COM; **mantém** APP0, APP14 e os segmentos da imagem;
   - **corta** o que vier depois do EOI;
   - SHA-256 do original (bytes recebidos) e do final (bytes gravados).
4. Grava o final em `cupons/{uid}/{foto_id}.jpg` (sem `upsert`) → `register_receipt_photo`. O original **fica** no
   `cupons-upload` (P-108): com o caminho ocupado, a URL de upload recusa um segundo PUT (409); o job `limpar-fotos`
   o apaga 3 h depois da emissão, com o token de 2 h vencido. Registro recusado → apaga o final; recusa do passo 3 ou outra falha → `reject_upload` com o motivo. Meta: p95 < 1,5 s por
   foto, medido no roteiro.

## Funções SQL: novas ou alteradas · migração · quem executa · o que o banco confere
Migração 2 `cupom_v2` (frente B, Dia 2). Todas `security definer`, `search_path = ''`, executáveis **só por
`service_role`**, com `p_user_id` + `p_session_id` conferidos por `private.sessao_valida`. Assinaturas antigas: `DROP`.

| Função | O que o banco confere |
|---|---|
| `private.nfce_problem(p_chave, p_inicio, p_fim, p_hoje)`: nova assinatura, imutável (`p_hoje` = data de São Paulo, dada por quem chama); a de 3 parâmetros sai | regras 1 a 8; códigos novos `key_invalid_cnpj`, `key_invalid_tpemis`, `key_invalid_number`, `key_future_month`; auxiliar `private.cnpj_dv_ok` |
| `check_receipt_key(p_user_id, p_session_id, p_access_key)` (sai a de `authenticated`) | sessão; 30/h por participante (`rate_hit_srv`, recusa devolvida); chave; ocupada → `key_already_used` **sem `proprio`** (o reenvio é pelo protocolo, S-04); `key_attempts` como hoje; `loja`/`cidade` por `private.nome_loja` (S-05) |
| `issue_upload(p_user_id, p_session_id, p_ip_hash, p_device_hash)`: nova | sessão; `modo_instabilidade`; 20/h por participante e 60/h por HMAC do IP (devolvido); `id` e `path = {uid}/{id}.jpg` **gerados no banco**; `expira_em = now() + upload_validade_min` (5) |
| `claim_upload(p_user_id, p_session_id, p_upload_id)`: nova | dono, senão `upload_not_found` (igual a id inexistente); `update … where status = 'emitido' returning`; vencido → `upload_expired`; usado → `upload_already_processed` |
| `register_receipt_photo(p_user_id, p_session_id, p_upload_id, p_bytes, p_largura, p_altura, p_sha256, p_sha256_original)`: nova assinatura; sai a de 10 parâmetros e o teste da claim `role` | upload `processando` do dono; caminho, aparelho e IP lidos de `uploads_emitidos`, nunca de parâmetro; marca `processado` e liga a foto |
| `reject_upload(p_user_id, p_session_id, p_upload_id, p_motivo)`: nova | upload do dono em `processando`; motivo de lista fechada; marca `recusado` |

**Tabelas, colunas e Storage** (RLS ligada; nada no GRANT de `anon`/`authenticated`):
- `private.uploads_emitidos (id uuid pk, user_id → profiles, path unique, status ('emitido', 'processando',
  'processado', 'recusado'), motivo, photo_id → receipt_photos, ip_hash, device_hash, emitido_em, expira_em,
  processado_em)`; índices `(user_id, emitido_em desc)` e `(status, emitido_em)`. O token do Storage vale 2 h e não
  encurta: quem impõe os 5 min é o `expira_em`.
- **`consulta_uf`** (DECISOES §4, S3): tabela simples, UF → endereço da página pública de consulta da NFC-e, com a
  fonte citada; colunas pela B, **só por migração**, sem função de escrita. A frente U levanta as 27 UFs (Portal
  Nacional da NFC-e e SEFAZ de cada estado), conferidas com os cupons da equipe da Baly. UF sem linha: o auditor usa o
  endereço impresso no cupom; "copiar chave" sempre (S-06). Nenhum endereço é montado a partir do QR.
- `private.receipt_photos` ganha `sha256_original` (com índice); `qr_lido`, `qr_confere` e `dhash` ficam nulos.
- Buckets `cupons-upload` e `cupons` (insert em `storage.buckets` + `config.toml` local): privados, 3 MB,
  `allowed_mime_types = {image/jpeg}`, **nenhuma política** em `storage.objects` para `anon`/`authenticated`. S3
  desligado (migração 1).
- `settings`: `upload_limite_hora` (20), `upload_validade_min` (5), `chave_limite_hora` (30), `foto_max_bytes`
  (3.145.728). Chaves de teste refeitas com CNPJ válido (`seed`, `004_cupons.test.sql`, `ataque fase1`; AC-29).

## Do cliente vem só / Nunca vem do cliente
- **Só:** a chave, digitada ou extraída do QR no próprio aparelho (`lerQr`); token do Turnstile; o arquivo, direto ao
  Storage pela `url_upload`; `foto_id`.
- **Nunca:** caminho, bucket ou nome do arquivo; `user_id`; hashes ou dimensões; texto ou URL do QR; aparelho e IP (vêm
  do adaptador, pelo `IpConfiavel`).
- **Nunca sai para o participante** (§4.4 e §4.5): score, sinais, a situação da conta nem o código `conta_sinalizada`;
  recusa por situação da conta é `conta_restrita`.

## Erros (código do contrato §1.3 ← código SQL → mensagem)
Os comuns (`nao_autenticado`, `sessao_encerrada`, `entrada_invalida`, `captcha_invalido`, `servico_pausado`,
`erro_interno`) seguem o contrato. Código SQL novo vira linha nova no §1.4 do contrato, no mesmo PR.

| Contrato ← SQL | Mensagem |
|---|---|
| `chave_formato` / `chave_dv` ← `key_invalid_format` / `key_invalid_dv` | "A chave tem 44 caracteres." (l. 1280) / "Dígito verificador inválido: confira os números." (l. 1281) |
| `chave_uf`, `chave_cnpj_dv`, `chave_tpemis`, `chave_numero` ← `key_invalid_uf`, `_cnpj`, `_tpemis`, `_number` | "Chave inválida: confira os números." |
| `chave_modelo` ← `key_invalid_model` | "Só valem cupons fiscais eletrônicos (NFC-e)." |
| `chave_fora_periodo`, `chave_futura` ← `key_out_of_period`, `key_future_month` | "Cupom fora do período da campanha." |
| `chave_ja_usada` ← `key_already_used` | "Cupom já utilizado. Cada cupom vale uma única vez. A tentativa foi registrada para a equipe antifraude." (l. 1213, **sem** a data e o "por outra conta") |
| `qr_nao_reconhecido`, `qr_homologacao` (de `lerQr`, no aparelho e na CLI; o serviço não recebe o QR) | "Este QR code não é de um cupom fiscal eletrônico. Digite a chave." / "Este cupom é de teste e não vale na campanha." |
| `limite_excedido` ← `rate_limited` (chave); `limite_uploads` ← `rate_limited` (upload: 20 por participante ou 60 por IP) | "Muitas tentativas. Tente de novo em alguns minutos." / "Você enviou muitas fotos. Tente de novo mais tarde." |
| `foto_tipo_invalido` ← `photo_not_jpeg` | "Envie uma imagem (JPG ou PNG)." (l. 1287) |
| `foto_grande` ← `photo_too_big` (> 3 MB), `photo_too_many_pixels` (lado > 2.048 px); `foto_corrompida` ← `photo_unprocessable` (sem SOF, segmento inválido, truncado, sem EOI) | "A foto ficou grande demais. Tire outra." / "Não conseguimos abrir a foto. Tire outra." |
| `upload_expirado`, `foto_ja_processada`, `foto_invalida` ← `upload_expired`, `upload_already_processed`, `upload_not_found` | "Envie a foto de novo." |
| `servico_pausado` ← `service_paused`, `storage_unavailable` | "Estamos com instabilidade. Tente de novo em alguns minutos." |
| `erro_interno` ← qualquer outro | "Algo deu errado. Tente de novo." Nunca `details`, `hint` nem `Failing row` (AC-30) |

## Aceite (nomes dos testes, escritos e vistos falhar antes do código)
**Roteiro/CLI**
- S03-01 `checar-chave --qr` com QR v1, v2 e v3 gerados (online e contingência) → a CLI extrai a chave e o serviço, que recebe só ela, responde "Cupom encontrado" com UF, CNPJ e mês/ano
- S03-02 `checar-chave --chave` com minúsculas, espaços e CNPJ com letras → normalizada e aceita
- S03-03 `url --arquivo` com JPEG montado em bytes (APP1 com EXIF e GPS, COM e lixo depois do EOI) → `processar` → `metadados_removidos` e `bytes_final` menor que o original
- S03-04 `url --arquivo` com PNG renomeado → `foto_tipo_invalido`; com lado de 3.000 px no SOF → `foto_grande`; as duas com `reject_upload`
- S03-05 `--json` dos três comandos com exatamente os campos do contrato, sem caminho, `url_upload`, texto do QR nem dados do QR (versão, ambiente, origem)
- S03-06 chave de um cupom próprio reprovado no `checar-chave` → `chave_ja_usada`, como qualquer chave ocupada (o reenvio é pelo protocolo, S-04)

**API direta e ataques (JWT de participante no PostgREST e no Storage; §6, itens 7 e 8)**
- S03-A1 as 6 funções da tabela com JWT de participante → sem permissão; as assinaturas antigas não existem
- S03-A2 upload direto nos dois buckets com o JWT, sem URL assinada → recusado; listar a pasta de outro → vazio; token de A com o caminho de B → recusado
- S03-A3 arquivo de 5 MB na URL assinada → recusado pelo bucket; `content-type` PNG ou SVG → recusado
- S03-A4 reusar a `url_upload` depois de processada (original já apagado) → o arquivo novo nunca é processado
- S03-A5 o mesmo `foto_id` processado duas vezes, em sequência e em paralelo → um `processado`, o outro `foto_ja_processada`
- S03-A6 `processar` com o `foto_id` de outro participante → `foto_invalida`, igual a um id inexistente
- S03-A7 QR com host falso, sufixo falso, usuário na URL ou redirecionador → só a chave é usada; nenhum host ou URL na saída nem no banco

**pgTAP**
- S03-P1 `nfce_problem`: DV do CNPJ, CNPJ repetido, `tpEmis` 1 e 9 aceitos e os demais recusados, número zero, mês futuro (`p_hoje`), fora do período, modelo 55, UF 99
- S03-P2 chave com CNPJ alfanumérico válido aceita; as chaves de teste antigas (CNPJ inválido) → `key_invalid_cnpj`
- S03-P3 `check_receipt_key` sem `proprio`; chave inválida grava `key_attempts`; 31ª conferência na hora → `rate_limited` devolvido e contado
- S03-P4 `issue_upload` gera `{uid}/{uuid}.jpg`; 21º na hora → `rate_limited`; 61º do mesmo IP na hora, em contas diferentes → `rate_limited`; sessão alheia ou encerrada → recusada. `claim_upload` duas vezes → a 2ª recusada; depois de `expira_em` → `upload_expired`; de outro usuário → `upload_not_found`
- S03-P5 `register_receipt_photo` sem `claim_upload` → recusado; caminho, aparelho e IP vêm de `uploads_emitidos`; `sha256_original` gravado
- S03-P6 `uploads_emitidos` em `private`, sem GRANT; `consulta_uf` sem função de escrita; buckets privados, 3 MB, só JPEG, sem política para `anon`/`authenticated`
- S03-P7 matriz do `000_invariantes`: funções novas só `service_role`; nenhuma usa `auth.uid()` ou `auth.jwt()`

**Vitest** (fotos em bytes montados à mão, sem arquivo de imagem nem pacote gerador)
- S03-V1 `validarChave` com a mesma tabela de casos do S03-P1
- S03-V2 `lerQr` v1, v2 e v3 (online e contingência); `amb = 2` → `qr_homologacao`; parâmetro repetido ou ausente → `qr_nao_reconhecido`; host qualquer → só a chave. O schema do `checarChave` recusa `qr_texto` (`entrada_invalida`, sem chamar o banco)
- S03-V3 APP1 (EXIF com GPS), APP2–APP13, APP15 e COM removidos, inclusive entre dois SOS; APP0, APP14 e os segmentos da imagem iguais e na mesma ordem; nenhum `Exif` nem GPS no final
- S03-V4 PNG, SVG, PDF e texto renomeados para `.jpg` → `foto_tipo_invalido`
- S03-V5 sem SOF → `foto_corrompida`; lado de 2.049 px no SOF → `foto_grande` e 2.048 passa; metadados de 5 MB → `foto_grande`, sem baixar
- S03-V6 bytes depois do EOI (HTML, ZIP) cortados: o final termina em `FF D9`
- S03-V7 arquivo truncado, sem EOI ou com segmento de tamanho < 2 ou além do fim → `foto_corrompida`, sem exceção nem laço infinito
- S03-V8 `FF 00` e RST dentro dos dados não encerram a varredura; JPEG progressivo (vários SOS) passa
- S03-V9 SHA-256 do original = o dos bytes recebidos; o do final = o dos bytes gravados; o mesmo arquivo dá o mesmo SHA-256 final
- S03-V10 erro do banco com `details` ou `Failing row` → `erro_interno`, sem o texto original (AC-30)
- S03-V11 `cupom url` sem token do Turnstile → `captcha_invalido`, sem chamar o banco; `checar-chave` e `processar` não chamam o Turnstile
- S03-V12 toda recusa do tratamento (tipo, tamanho, arquivo corrompido) → `reject_upload` chamado com o motivo

## Pode cair se atrasar · Fora do escopo · Perguntas abertas
**Pode cair:** medição do p95.
**Fora do escopo:** leitura do QR da foto no servidor (S2; o navegador do auditor pode ler, S-06); miniatura e dHash
(exigiriam decodificar a imagem); até 3 fotos (A4; hoje `max_fotos_cupom = 1`, mas a forma já é lista); sinal
`cpf_nota` (AC-1); job de fotos órfãs; cópia diária; SEFAZ.

**Decidido no Dia 0 (`DECISOES-DIA-0.md`; o §4 prevalece):**
1. **Foto (§4, S1):** o servidor não decodifica imagem. Saem `sharp`, `zxing-wasm` no servidor, processo filho,
   permissões do Node, `failOn`, `ZXING_WASM_SHA256` e o projeto separado de fotos (AC-18).
2. **QR da foto (§4, S2; §4.4):** não é lido no servidor; saem os sinais de QR, o código `foto_qr_outra_nota` e o
   aviso `qr_ilegivel`.
3. **Página oficial (§4, S3):** `consulta_uf` no lugar de `nfce_portais`, sem validação de host nem link montado a
   partir do QR; sai `uf_sem_portal`.
4. **`tpEmis`:** só 1 (normal) e 9 (contingência offline).
5. **Limite por IP:** 60 URLs de upload por hora, além das 20 por participante.
6. **Turnstile:** só em `cupom url`. **Validade:** 5 min por `uploads_emitidos.expira_em` (o token do Storage vale 2 h).
7. **`checar-chave` (§4.4):** recebe só a chave; a saída não traz dados do QR. O QR é lido no aparelho por `lerQr`.
8. **Chave do próprio cupom reprovado (§4.4):** o `checar-chave` continua respondendo `chave_ja_usada`; o reenvio
   começa pelo histórico (H3), pelo protocolo (S-04).
9. **Privacidade (§4.4, §4.5):** o participante nunca vê score, sinais nem sinalização, e nunca recebe
   `conta_sinalizada` (usa `conta_restrita`).

**Perguntas abertas:** nenhuma.
