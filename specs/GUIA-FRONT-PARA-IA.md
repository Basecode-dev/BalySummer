# Guia do front-end para a IA: Vai de Baly

| | |
|---|---|
| **Para quem** | A IA de programação (e o desenvolvedor) que vai construir **todo o front-end** do Vai de Baly enquanto o backend é terminado |
| **Versão** | 2.2 · 28/10/2026 · acompanha o `specs/CONTRATO-TELAS.md` v1.6 (conferido serviço a serviço contra o código) e o §4 do `specs/DECISOES-DIA-0.md` (**versão simplificada**, até o §4.6). O que mudou desde a 2.1 está no §0.1 |
| **Como ler** | **DEVE** = obrigatório. **NÃO DEVE** = proibido. **PODE** = livre escolha. Na dúvida, pare e pergunte (§11). Não invente |
| **Ordem de prioridade** | 1º este guia · 2º `specs/CONTRATO-TELAS.md` (telas, estados, campos, erros) · 3º `prototipo-baly.html` (fluxos, estados e textos; o **visual final virá do design**, que ainda não existe). Onde o contrato divergir do §4 do `specs/DECISOES-DIA-0.md`, vale o §4 (§4.6 > §4.5 > §4.4 > §4.1 a §4.3); este guia já aplica os dois |
| **Prazos** | Integração com o backend a partir de **31/10/2026**; entrega à Baly em **05/11/2026**, pronta para a abertura sem mídia |
| **O projeto** | Hotsite nacional de pontos da Baly (bebidas). O participante se cadastra, cadastra o cupom fiscal (QR + foto + itens), um auditor humano aprova, ele pontua e resgata prêmios. Painel da equipe (auditoria, logística, gestão, leitura) com MFA. Até 100 mil participantes, picos de mídia, dados pessoais (LGPD) |

---

## 0. Resumo em 12 regras

1. O front **nunca fala com o banco nem com o Supabase**. Tudo passa por `servicos()`, chamado **só no servidor do Next** (Server Components e Server Actions).
2. Até a integração, `servicos()` devolve um **mock** com os tipos deste guia. Na integração, nós trocamos o mock pelo real; o resto do seu código não muda.
3. Os tipos ficam em `lib/servicos/tipos.ts` e `lib/servicos/porta.ts` (§5). Páginas, componentes e ações **só** importam tipos daí.
4. Toda resposta é `Resultado<T>`: `{ ok: true, dados }` ou `{ ok: false, erro }`. O erro é um **código estável**; o texto vem de `mensagem(codigo)`.
5. Página pública é **estática** (sem `cookies()`, sem `headers()`, sem dado por visita) e revalida a cada 60 s.
6. Nenhum token, segredo ou dado pessoal em `localStorage`, URL, `console`, analytics, título de página ou mensagem de erro.
7. A foto do cupom é **comprimida no aparelho** (JPEG, lado maior até 2.000 px, até 3 MB) e enviada **direto** para a URL assinada. Nunca passa por Server Action, e o servidor não decodifica a imagem.
8. A foto na moderação usa uma URL de 60 s pedida na hora. Nunca é guardada e nunca passa por `next/image`. O QR dela pode ser lido no navegador do auditor **só como ajuda visual**, sem gravar nem enviar.
9. O endereço só aparece na tela da logística. CPF e celular aparecem sempre como chegam (mascarados). O participante nunca vê risco, sinais nem a sinalização da conta.
10. Mobile-first a partir de 375 px, WCAG 2.2 AA, LCP < 2,5 s, INP < 200 ms, CLS < 0,1.
11. Dependência nova só com justificativa, para revisão (§3.3).
12. Campo, serviço ou erro que não está aqui: **não invente**. Registre como `// PROPOSTA:` (§10) e pergunte.

### 0.1 O que mudou desde a 2.1 (28/10/2026, contrato v1.6)

O backend terminou os serviços (Dias 4 e 5) e o contrato foi conferido serviço a serviço contra o código (Dia 6). Todos os serviços existem: saem as marcas "serviço no Dia 4". Entram também as entregas das frentes no Dia 6 (PRs de 28/10) e o que o teste rápido com o Next.js 16 ensinou. As mudanças são pequenas; aplique como CT-01 a CT-13 (§11).

| # | Assunto | O que muda em `tipos.ts`, `porta.ts`, `mensagens.ts` ou nas telas |
|---|---|---|
| CT-01 | Lint (P-144) | `apps/web/eslint.config.js` proíbe `@baly/core/db`, `@baly/core/nucleo` e `@baly/core/adaptador` fora de `lib/servicos/**`, em `.ts` **e** `.tsx` (trecho pronto no §3.2). A exceção do mock passa a ser `lib/servicos/**` (a fábrica `index.ts` importa o mock) |
| CT-02 | Reenvio (K6) | Novo método `cupom.ver({ id: 'C-123' })` → `CupomHistorico` (`cupom_nao_encontrado`). A página `/app/cupom/reenviar/[protocolo]` carrega `regras` ∥ `cupom.ver` e mostra os itens congelados mesmo depois de recarregar; o reenvio sai da `passagem` (§6.1, §6.6.1). **70 métodos para 64 serviços** |
| CT-03 | Erros que chegam em `campos` | `ErroRedefinir` perde `senha_fraca` (chega como `entrada_invalida` com `campos.senha`). No `/verificar`, `codigo_incompleto` também chega em `campos.codigo`. No passo do TOTP, código fora do formato chega em `campos.totp` (ou `campos.codigo` no MFA) com `totp_incorreto`. Motivo, rastreio, quantidade e endereço fora da forma chegam em `campos` (lista no §1.3 do contrato) |
| CT-04 | Entrar e TOTP (P-147) | `acesso_bloqueado` também pelo teto de 10 tentativas em 15 min (`conta.entrar` e `admin.entrar`); `limite_excedido` no passo do TOTP também com 10 tentativas na hora (acertos inclusive); no `admin.mfaConfirmar`, `fator_ja_cadastrado` quando a conta já tem fator verificado e `totp_incorreto` quando o `fator_id` não é o cadastro pendente. `conta.criar` responde igual com a cota de e-mails esgotada (nada muda na tela) |
| CT-05 | Foto (K9) | `ErroProcessar` ganha `foto_invalida`; `foto_id` sem PUT dá `foto_corrompida` (o gatilho do mock muda, §5.5). Um 2º PUT na mesma `url_upload` é recusado (P-108) |
| CT-06 | Moderação (M5, M16) | `ErroFoto` e `ErroFicha` ganham `cupom_ja_decidido` (P-098 resolvida) |
| CT-07 | Campos | `Regras.foto_max_bytes`; `avisos.listar` devolve `ListaAvisos` (com `nao_lidas`); `CupomAprovadoResgate.aprovado_em` e `ItemEstoque.valor_mercado` podem ser nulos; `EventoAuditoria` traz `visto` sempre (nulo fora de alerta) e `autor.papel: Papel`; `AlertaGestao` vira alias de `EventoAuditoria` |
| CT-08 | Equipe (X1, X2) | `admin.usuarios` existe (a tela X1 deixa de ser "pode cair"); a reativação de conta revogada já funciona no serviço (P-099) |
| CT-09 | CEP (P3) | O `endereco.cep` confere a sessão no banco antes do ViaCEP (`sessao_encerrada` para quem saiu). CEP fora do formato: `entrada_invalida` com `campos.cep: 'cep_invalido'` |
| CT-10 | Sessão encerrada (P-148) | Com a sessão já encerrada (sair, troca de senha), os serviços que registram acesso (envio de cupom, resgate, moderação, painel…) respondem `sessao_encerrada`, não `tente_novamente`. Nada muda nos tipos: os dois são comuns, e a tela já trata os dois (§6.1) |
| CT-11 | Idempotência da equipe (P-130) | `ReporEntrada` e `PremioCriarEntrada` ganham `idem?: string` (uuid: gere ao abrir a folha e reaproveite no "tentar de novo", como no cupom); as saídas ganham `repetido: boolean` (`Reposicao`, `PremioCriado`); erro novo `idem_reutilizado` ("Este pedido já foi feito com outros dados. Atualize a tela e tente de novo.") em `estoque.repor` e `premios.criar` |
| CT-12 | Falhas passageiras (P-154) | O banco sobrecarregado ou fora do ar deixa de virar `erro_interno`: vira `tente_novamente` (concorrência, *timeout*, conexões esgotadas) ou `servico_pausado` (banco ou API fora do ar, sem resposta). No resgate, o Auth limitando vira `limite_excedido`. Nada muda nos tipos (códigos comuns); mostre "Tentar de novo" nos dois |
| CT-13 | Next.js e integração | Next **≥ 16.4.1** (a 16.4.0 tem falhas críticas, §3); `tsconfig` com `esModuleInterop` e `resolveJsonModule` (§3.1); `server-only`, os módulos do `@baly/core` que podem ir ao cliente, contexto, cookies e as páginas públicas na integração (§3.3) |

### 0.2 O que mudou da 2.0 para a 2.1 (25/10/2026, contrato v1.5)

O backend entregou nos Dias 2 e 3 a conta, o cupom, as leituras, a equipe e a moderação, e as funções SQL do resgate, da logística, do estoque, do catálogo e do painel. Esta versão deixa os tipos, a porta e as mensagens iguais ao código. Onde o serviço ainda não existe, o tipo segue a função SQL e a porta diz **serviço no Dia 4** (§5.3): o mock segue igual, e a troca na integração não muda a assinatura.

| Assunto | O que muda em `tipos.ts`, `porta.ts` ou `mensagens.ts` |
|---|---|
| Equipe: `admin eu` (Q6) | `papeis` tem sempre um item (um papel por pessoa); `telas` vem do banco por papel e vem **vazia** com a sessão `aal1`, TOTP velho ou convite não ativado (a tela leva ao Q2 ou ao Q3). Erros: `sessao_encerrada`, `sessao_equipe_expirada` e `sem_permissao` |
| Equipe: MFA e convite (Q3, Q4) | `admin.mfaIniciar` e `admin.mfaConfirmar` ganham `convite_invalido` (convite vencido antes do primeiro TOTP). `qr_svg` já vem como URL `data:image/svg+xml…` e pesa até 1 MB (~400 KB medidos): `srcQrTotp` aceita até 1 MB (§A.3; antes cortava em 50 KB e daria `erro_interno`). `ErroAtivar` perde `senha_fraca`: senha fraca e código incompleto chegam como `entrada_invalida` com `campos` |
| Equipe: usuários (X1, X2) | `UsuarioEquipe.situacao`: `convidado`, `ativo` ou `revogado`. Convidar de novo o mesmo e-mail é o "reenviar" (convite pendente ou vencido); conta revogada da mesma pessoa volta pela reativação (no banco já; no serviço, P-099) |
| Moderação (M4, M5, M9 a M12, M16) | `cupom_nao_encontrado` entra em `ErroVer`, no novo `ErroFoto` e em `ErroDecidir`; `conflito_interesse` também na foto. `moderacao.foto` pode devolver `entrada_invalida` (`foto_id` de outro cupom). Toasts aprovados: `ok_cupom_corrigido` = "{protocolo} corrigido · {n} pontos creditados" e `ok_cupom_liberado` = "{protocolo} devolvido à fila" (sem o "de {de}") |
| Resgate (P4) | `ErroResgate` ganha `acesso_bloqueado` (erros de senha na reautenticação); `limite_excedido` com `aguarde_s` (10 pedidos por hora). Serviço no Dia 4 |
| Logística (L1 a L5) | `ResgateDespacho.enderecos_outras_contas` (quantas outras contas usaram o mesmo endereço); `conta_restrita` (conta bloqueada) em `ErroConferir` e `ErroAvancar`; `resgate_nao_encontrado` no cancelamento (`ErroCancelar`); o `logistica ver` tem teto de 120 endereços por hora (`limite_excedido`). Serviços no Dia 4 |
| Estoque e prêmios (T2, G1 a G9) | Novo **G9** `premios.apagar` (prêmio nunca usado; `PremioApagado`). `premios.criar` devolve `{ id, ativo: false }`; `PremioEditarEntrada` com todos os campos opcionais (pelo menos um); `estoque.ajustar` aceita `motivo?` (`MotivoAjusteEstoque`) e ganha `quantidade_invalida` e `premio_indisponivel`; `produtos.historico` não tem erro próprio (SKU sem histórico: lista vazia); `por` pode ser nulo. Serviços no Dia 4 |
| Painel e auditoria (D1, U1 a U4) | `EventoAuditoria` ganha `dados` (só as chaves permitidas da ação) e `alerta`; `auditoria.alertas` aceita `pendentes?`; `visto.por` pode ser nulo. `participante.sinalizar` devolve `{ situacao, novo }` (idempotente). Serviços no Dia 4 |
| Conta (F3) | `PedidoLgpd` ganha `tipo` (o serviço já devolve) |
| Contagem | 69 métodos para 63 serviços (entrou `premios.apagar`) |

### 0.3 O que mudou da versão 1.0 para a 2.0

| Assunto | Agora |
|---|---|
| QR do cupom | Lido **no aparelho**: a chave é extraída do texto do QR no navegador (`lerChaveDoQr`, depois `lerQr` de `@baly/core`) e o `cupom checar-chave` recebe **só a `chave`** (sai `qr_texto`; sai `origem` da resposta). `qr_nao_reconhecido` e `qr_homologacao` nascem no aparelho |
| Foto (S1, S2) | Compressão no aparelho até 2.000 px e 3 MB (era 4.096 px e 1,2 MB); `cupom processar` recebe só o `foto_id` e não lê QR (saem `qr`, `qr_ilegivel` e `foto_qr_outra_nota`); "Imagem legível" vira "Foto recebida" |
| Turnstile | Também em `cupom url` (uma vez por cupom) e obrigatório no resgate; **não** em confirmar, redefinir senha nem aceitar convite (§4.2) |
| Reenvio (S5) | `cupom reenviar` pelo protocolo, numa rota própria, só com foto nova (sai o `reenvio` do `checar-chave` e o `reenvio_aumento`) |
| Página oficial (S3) | `pagina: { obrigatoria, url }` (`url` de `consulta_uf`), "Copiar chave" e resultado `confere`/`diverge`/`nao_consegui` na decisão; sai o portal com cronômetro e as 6 situações |
| Moderação (S4, S7) | Fila única com contagem por sinal; "Próximo cupom" com filtro por sinal; 7 sinais + o interno `conta_sinalizada`; ficha do participante (M16). Saem trilhas, tempo mínimo, tetos de fotos e aberturas e a marca d'água |
| Resgate (S8) | Estados do banco (`solicitado` → … → `entregue` ou `cancelado`); a logística confere vendo os cupons aprovados; conta sinalizada recebe `conta_restrita` (participante) e trava qualquer passo da logística com `conta_sinalizada` (só equipe); motivo do cancelamento de 10 a 200 |
| Painel (S9) | Só os números do instantâneo (D1, D5, D6); saem D2, D3, D4 e as métricas extras; alertas com `alerta visto`; auditoria em lista simples; "Sinalizar a conta" (U4); pedidos LGPD (W1) |
| Equipe | Entrada em uma etapa com resposta única; QR do TOTP pronto em `qr_svg` (sem gerador de QR); convite com e-mail e CPF; `admin ativar` com e-mail, código e senha |
| LGPD | `conta pedir-lgpd` devolve `protocolo`; pedido repetido devolve o mesmo protocolo (sai `pedido_ja_aberto`) |
| Códigos | Entram `tente_novamente`, `cpf_impedido`, `cadastro_nao_concluido` (era `cpf_indisponivel`), `reenvio_mesma_foto`, `reserva_ativa`, `foto_nao_vista`, `pagina_pendente`, `correcao_zera`, `conta_impedida`, `cpf_ja_na_equipe`, `cpf_participante`, `email_indisponivel`, `proprio_papel`, `alerta_*`, `parametro_*` e `conta_sinalizada` (só equipe). Saem `pedido_ja_aberto`, `sem_acesso_painel`, `reenvio_aumento`, `foto_qr_outra_nota`, `tempo_minimo`, `teto_aberturas`, `teto_fotos` e `portal_*` |

---

## 1. Objetivo e como o trabalho vai se encaixar

```
 Navegador (celular)                 Servidor do Next.js (apps/web)                       Backend (nós)
 ───────────────────                 ──────────────────────────────                       ─────────────
 Client Components ──Server Action──▶ lib/acoes/*.ts ──┐
                                                        ├──▶ servicos() ──▶ AGORA:  lib/servicos/mock/*
 Server Components (páginas) ──────────────────────────┘                 DEPOIS: adaptador → @baly/core → Supabase
 PUT da foto (fetch) ──────────────────────────────────────────────────▶ url_upload (assinada, uso único)
```

- **O backend** vira serviços em `packages/core` (pacote `@baly/core`). Cada serviço valida a entrada com Zod, confere a sessão no banco, aplica papel, MFA e limites e devolve `Resultado<T>` com códigos de erro estáveis. Eles estão sendo escritos agora.
- **O front** chama esses serviços **só pelo servidor do Next.js**:
  - leitura: Server Components (páginas e layouts);
  - escrita e leituras sob demanda: Server Actions.
- **Até a integração**, o front usa uma **camada de serviços simulada (mock)** em `lib/servicos/mock/`, com exatamente os tipos deste guia.
- **Na integração (a partir de 31/10), quem trabalha somos nós:**
  1. `lib/servicos/index.ts` passa a montar a sessão (cookies `HttpOnly`) e o contexto (IP, aparelho) e a chamar `@baly/core`;
  2. `lib/servicos/tipos.ts` vira reexportação dos tipos de `@baly/core`, **com os mesmos nomes**;
  3. `lib/mensagens.ts` passa a vir de `@baly/core` (os textos do contrato; os rótulos só do front continuam aqui);
  4. `lib/servicos/borda.ts` (usado pelo `proxy.ts`) passa a renovar a sessão;
  5. `lib/qr/lerChaveDoQr.ts` passa a chamar o `lerQr` de `@baly/core` (o mesmo código da CLI), mantendo a assinatura;
  6. cabeçalhos de segurança, CSP, cookies e região do servidor;
  7. `app/api/mock/` é apagado; o mock continua só para os testes de tela.
- **O que deve ficar igual depois da troca:** páginas, componentes, Server Actions, validação do cliente e estilos. Se você perceber que algo disso vai precisar mudar na integração, avise cedo (§11).

---

## 2. Onde trabalhar

### 2.1 Preferência: no mesmo repositório

- **DEVE** trabalhar em `apps/web`, numa branch própria `front/<assunto>` (ex.: `front/base`, `front/cupom`), criada a partir da `main` atualizada.
- O repositório é um workspace pnpm (`pnpm-workspace.yaml` já inclui `apps/*`). Nome do pacote: `@baly/web`.
- **NÃO DEVE** importar `@baly/core` agora: os serviços ainda estão sendo escritos. A dependência `"@baly/core": "workspace:*"` entra na integração.
- **NÃO DEVE** alterar nada fora de `apps/web/`, exceto o `pnpm-lock.yaml` (gerado). Se precisar mudar um arquivo da raiz (`eslint.config.js`, `.prettierignore`, `tsconfig.json`, `vitest.config.ts`, CI), **liste no PR e pergunte**.
- **NÃO DEVE** mexer em `packages/`, `supabase/`, `apps/cli/`, `.github/` nem `.claude/`.
- **NÃO DEVE** usar a pasta `apps/web/src/`: a configuração da raiz inclui `apps/*/src` no `tsc` e no Vitest com regras de Node, e isso quebraria os dois. Use `apps/web/app`, `apps/web/components`, `apps/web/lib`.
- Comandos: `pnpm --filter @baly/web dev | build | typecheck | lint | test | e2e`.
- Git: commits pequenos, mensagem no padrão `Front: <o que mudou>`. **NÃO DEVE** usar `--no-verify`, `--force` em branch compartilhada nem fazer push na `main`. O merge é nosso.

### 2.2 Alternativa: projeto separado

Se a ferramenta não permitir o monorepo:
- crie um projeto Next.js com **a mesma estrutura de pastas** do §3.4, as mesmas versões do §3 e pnpm 11;
- mantenha `lib/servicos/` isolado e sem dependência de nada fora dele, a não ser `next`, `react` e `zod`;
- entregue como repositório Git; nós copiamos `app/`, `components/`, `lib/` (menos `lib/servicos/mock/`), `public/`, `proxy.ts` e as configurações para `apps/web`.

### 2.3 O `CLAUDE.md` e as skills do repositório

- O `CLAUDE.md` da raiz é do sprint de backend e já registra que **`apps/web` é seu**, numa branch `front/*`: as frentes do backend não tocam em `apps/web` até a integração (31/10). **NÃO DEVE** editar o `CLAUDE.md`.
- As regras de ouro do `CLAUDE.md` que valem para você também: entender antes de mudar; nunca inventar pacote, API, função ou flag; nunca desligar proteção (`strict`, `any`, `@ts-ignore`, `eslint-disable`, `--no-verify`); verificar de verdade antes de dizer "pronto".
- As skills `ui-prototipo`, `nextjs-performance`, `seguranca-web` e `upload-foto-cupom` (compressão da foto e leitor de QR no navegador) em `.claude/skills/` complementam este guia. **Em conflito, vale este guia** (exemplo: se alguma citar variáveis `NEXT_PUBLIC_` do Supabase, aqui elas são proibidas).

---

## 3. Stack obrigatória

| Item | Versão | Observação |
|---|---|---|
| Node | **24** (`.node-version` da raiz) | Nada de Node < 24 |
| pnpm | **11** (`packageManager` da raiz) | Nada de npm ou yarn |
| Next.js | **16.x, no mínimo 16.4.1** | App Router; `proxy.ts` (não `middleware.ts`); Turbopack. **Nunca a 16.4.0:** tem duas falhas críticas de execução remota de código (GHSA-2464-fhr4-w9xw, GHSA-673q-mjm6-r5xr) e uma de negação de serviço (GHSA-p3m5-59mp-jv5r). O teste de 28/10 com o `@baly/core` rodou na 16.4.1 |
| React / React DOM | 19.x, na versão que o Next pedir | Server Components, Server Actions, `useTransition`, `useOptimistic` |
| TypeScript | **6.0.3** (a mesma da raiz) | Estrito (§3.1); sem `any`, sem `@ts-ignore`, sem `enum` |
| Tailwind CSS | **4.x** (`@tailwindcss/postcss`) | Tokens em `@theme` (§8.4) |
| Zod | 4.x, **a mesma versão exata usada pelo `packages/core`** depois da correção de segurança (4.6.6 ou mais nova; nunca a 4.6.5) | Só para validação de UX no cliente |
| Testes | Playwright (E2E em 375 px); Vitest (funções puras) | Vitest já está na raiz |

- **Versões exatas** no `package.json` (o workspace usa `savePrefix: ''`; sem `^` nem `~`).
- O workspace **não instala versões publicadas há menos de 24 h** (`minimumReleaseAge`) e **bloqueia scripts de instalação** (`strictDepBuilds`). Se `pnpm install` pedir aprovação para o script de build de algum pacote, **NÃO DEVE** liberar sozinho (`allowBuilds`): liste o pacote no PR.

### 3.1 `apps/web/tsconfig.json`

Use as mesmas regras estritas do `packages/core`, para que os tipos do backend encaixem sem atrito na integração:

```jsonc
{
  "compilerOptions": {
    "target": "ES2024",
    "lib": ["DOM", "DOM.Iterable", "ES2024"],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "preserve", // ou o valor que o Next escrever
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noImplicitOverride": true,
    "noImplicitReturns": true,
    "noFallthroughCasesInSwitch": true,
    "verbatimModuleSyntax": true,
    "isolatedModules": true,
    "erasableSyntaxOnly": true, // sem enum e sem parameter properties, como no core
    "allowImportingTsExtensions": true, // o core importa com extensão .ts
    "esModuleInterop": true, // o Next 16 escreve estes dois no tsconfig: deixe-os (teste de 28/10)
    "resolveJsonModule": true,
    "noEmit": true,
    "skipLibCheck": true,
    "incremental": true,
    "plugins": [{ "name": "next" }],
    "paths": { "@/*": ["./*"] } // sem baseUrl
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
```

### 3.2 Lint, formatação e scripts

- **Prettier da raiz** (`.prettierrc.json`): sem ponto e vírgula, aspas simples, largura 120, vírgula final. `pnpm format:check` da raiz precisa passar com os seus arquivos.
- **ESLint** com configuração própria em `apps/web/eslint.config.js` (flat config): `typescript-eslint` `strictTypeChecked` + `stylisticTypeChecked` (os mesmos da raiz) + o plugin oficial do Next (o `next lint` não existe no Next 16). Consequência prática: tipo de objeto é `interface`; `type` fica para uniões, interseções e aliases.
- **A configuração da raiz não vale para `apps/web`:** o ESLint usa a configuração mais próxima de cada arquivo. Por isso a sua **DEVE** repetir a trava da chave secreta da raiz (P-144): `@baly/core/db`, `@baly/core/nucleo` e `@baly/core/adaptador` só dentro de `lib/servicos/**`, em `.ts` **e** `.tsx` (a da raiz cobre só `.ts`). Hoje você não importa `@baly/core` (§2.1); a trava já fica pronta para a integração, quando a fábrica `lib/servicos/index.ts` passar a montar os serviços reais.
- No flat config, a regra de um bloco posterior **substitui** a do anterior (as opções não se somam): por isso o bloco de `lib/servicos/**` repete a parte que continua valendo lá. Forma obrigatória, com as regras:

```js
// apps/web/eslint.config.js (forma; o plugin oficial do Next entra onde o comentário indica)
import { defineConfig, globalIgnores } from 'eslint/config'
import tseslint from 'typescript-eslint'

const SUPABASE = { group: ['@supabase/*'], message: 'O front não fala com o Supabase.' }
const MOCK = { group: ['@/lib/servicos/mock', '@/lib/servicos/mock/*'], message: 'Use servicos() de @/lib/servicos.' }
// P-144: copiado do eslint.config.js da raiz. A chave secreta só existe no servidor, atrás de lib/servicos/.
const CHAVE_SECRETA = [
  {
    group: ['@baly/core/db', '@baly/core/db/*', '**/core/src/db/*'],
    message: 'Clientes do Supabase (chave secreta) são server-only: só em lib/servicos/.',
  },
  {
    group: ['@baly/core/nucleo', '@baly/core/adaptador', '**/core/src/nucleo/*'],
    message: 'O núcleo cria os clientes com a chave secreta (dependenciasPadrao): só em lib/servicos/.',
  },
]

export default defineConfig(
  globalIgnores(['.next/', 'node_modules/', 'playwright-report/', 'test-results/', 'next-env.d.ts']),
  // + o plugin oficial do Next aqui (é ele que traz as regras react/*, como a react/no-danger abaixo)
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      'no-console': 'error', // nada de console: dado pessoal vaza por aí
      eqeqeq: 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }], // como na raiz
      'react/no-danger': 'error', // proíbe dangerouslySetInnerHTML
      'no-restricted-imports': ['error', { patterns: [SUPABASE, MOCK, ...CHAVE_SECRETA] }],
      'no-restricted-globals': ['error', 'localStorage', 'sessionStorage'],
      'no-restricted-properties': [
        'error',
        { object: 'window', property: 'localStorage' },
        { object: 'window', property: 'sessionStorage' },
        { object: 'document', property: 'cookie' },
      ],
    },
  },
  {
    // A única porta: a fábrica (index.ts) monta o mock agora e, na integração, os serviços reais com o núcleo e o
    // adaptador de @baly/core. O Supabase continua proibido: quem fala com ele é o @baly/core.
    files: ['lib/servicos/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': ['error', { patterns: [SUPABASE] }] },
  },
  // ...as exceções por arquivo abaixo, cada uma num bloco próprio
)
// exceções por arquivo, nunca com comentário eslint-disable:
// - lib/servicos/**: pode importar o mock e, na integração, @baly/core/nucleo, @baly/core/adaptador e @baly/core/db
//   (bloco acima);
// - lib/cartela/ultimoVisto.ts: única leitura e escrita de localStorage (§6.5, A8);
// - components/site/MenuSessao.tsx: única leitura de document.cookie (o marcador sem dado, §6.2);
// - components/moderacao/FotoCupom.tsx e components/painel/QrTotp.tsx: '@next/next/no-img-element' desligado
//   (a foto não pode passar pelo next/image; o QR do TOTP é uma URL data: exibida uma vez).
```

- **Scripts** em `apps/web/package.json`: `dev`, `build`, `start`, `typecheck` (`tsc --noEmit`), `lint` (`eslint .`), `test` (Vitest com configuração própria), `e2e` (Playwright).

### 3.3 Dependências

**Toda dependência nova será revisada.** Antes de instalar, liste no PR: nome, versão exata, por que precisa, alternativa sem pacote considerada.

| Situação | Pacotes |
|---|---|
| Esperadas (liste mesmo assim) | `next`, `react`, `react-dom`, `typescript`, `@types/react`, `@types/react-dom`, `@types/node` (24.x), `tailwindcss`, `@tailwindcss/postcss`, `zod`, plugin ESLint do Next, `typescript-eslint`, `client-only` (se o Next não o resolver sozinho; o `server-only` **já vem no Next 16**: não instale), `@playwright/test`, **`barcode-detector` `3.2.3`** (leitor de QR em WebAssembly, §6.6 e §6.12; versão conferida em 24/10/2026 no README e nos tipos publicados no unpkg; ela fixa `zxing-wasm` em `3.1.6`) |
| A decidir (pergunte antes) | `@axe-core/playwright` (acessibilidade nos testes) |
| **NÃO DEVE** | Qualquer `@supabase/*`; gerador de QR (o QR do TOTP vem pronto do servidor em `qr_svg`); compressão ou conversão de imagem em pacote (`browser-image-compression`, conversor de HEIC…: use `canvas`); kits de UI com dependências (Radix, MUI, Chakra…); estado global (Redux, Zustand…); formulários (react-hook-form…); datas (date-fns, dayjs, moment: use `Intl`); ícones em pacote (use o sprite SVG do protótipo); animação (framer-motion…); gráficos; confete em pacote; axios; lodash; wrapper do Turnstile; analytics, telemetria ou qualquer script de terceiro |

**O `@baly/core` no Next (teste rápido de 28/10).** Um projeto Next.js 16.4.1 fora do repositório importou o `@baly/core` e chamou três serviços (`catalogo` e `regras` numa página estática, `conta resumo` e `cartela` com sessão, `endereco cep` numa rota) no `next start`. Hoje você não importa o core (§2.1); isto vale para a integração e para quem escrever `lib/servicos/`:
- **`server-only` em todo arquivo que importa os módulos de servidor do core** (`@baly/core/nucleo`, `@baly/core/adaptador`, `@baly/core/db`, `@baly/core/config` e os serviços): a primeira linha é `import 'server-only'`, junto com a regra de lint do §3.2 (P-144). Motivo, visto no teste: o build **não** barra um Client Component que importe `@baly/core/db` (o core não usa `server-only`), e o cliente do Supabase vai para o pacote do navegador; só o `exigirServidor()` quebra, já no navegador. Com o `import 'server-only'` no adaptador, o `next build` falha, como deve.
- **No cliente, só os módulos puros do core:** `@baly/core/nfce` (o `lerQr`), os `*/esquemas` (`@baly/core/cupom/esquemas`, `@baly/core/leituras/esquemas`, `@baly/core/moderacao/esquemas`, `@baly/core/resgate/esquemas`, `@baly/core/painel/esquemas`, `@baly/core/endereco/esquemas`) e `@baly/core/mensagens`.
- **Contexto:** o `IpConfiavel` vem de `x-real-ip` **só na Vercel** (lá a plataforma sobrescreve o cabeçalho; fora dela ele é forjável, e o adaptador usa um IP fixo). Sessão e aparelho ficam em cookies `HttpOnly` criados pelo servidor. O serviço do CEP (`criarConsultarCep()`) é criado **uma vez por instância** do servidor (ele guarda um cache curto por CEP), nunca a cada requisição.
- **Páginas públicas:** hoje o `catalogo` e o `regras` exigem as dependências completas (`dependenciasPadrao(env)`), que pedem a chave secreta e o chaveiro já no `next build` e na revalidação, embora as leituras usem só a chave publicável. Isso vai mudar (pendência das frentes A e U: as leituras públicas sem as dependências do servidor). **Até lá:** no mock, nada muda (`servicosPublicos()` continua sem cookies e sem headers); na integração, as variáveis do servidor ficam disponíveis no ambiente do build (na Vercel, variáveis só de servidor, nunca `NEXT_PUBLIC_`), e só `lib/servicos/index.ts`, com `import 'server-only'`, as lê. Não troque a página estática por dinâmica para contornar.

### 3.4 Estrutura de pastas

```
apps/web/
  app/
    (site)/                     layout com cabeçalho e rodapé do site
      page.tsx                  /            (S1–S4, S6)
      regulamento/page.tsx      /regulamento (S5)
      (auth)/cadastro · verificar · entrar · recuperar-senha
    (participante)/app/         layout com cabeçalho (A1), sino (A2–A3) e barra de abas
      page.tsx · cupom/ · cupom/reenviar/[protocolo]/ · premios/ · historico/ · perfil/ · termos/
    admin/
      (acesso)/entrar · mfa · convite
      (painel)/                 layout com a moldura (Q6)
        page.tsx · moderacao/ · moderacao/[id]/ · resgates/ · resgates/[id]/ · estoque/ · catalogo/
        auditoria/ · usuarios/ · lgpd/
    api/mock/upload/[fotoId]/route.ts   SÓ DO MOCK (recebe o PUT da foto); apagado na integração
    api/mock/foto/[fotoId]/route.ts     SÓ DO MOCK (serve uma imagem sintética na moderação); apagado na integração
    layout.tsx · not-found.tsx · global-error.tsx
  components/   ui/ · site/ · app/ · cupom/ · premios/ · painel/ · moderacao/ · seguranca/
  lib/
    servicos/   tipos.ts · porta.ts · index.ts · tratar.ts · borda.ts · constantes.ts · mock/
    acoes/      um arquivo 'use server' por área + formulario.ts (auxiliares, SEM 'use server')
    dados/      leituras do servidor com cache() do React (server-only)
    validacao/  CPF, chave, protocolo, datas, senha, schemas Zod do cliente
    formatos/   máscaras, datas (Intl, America/Sao_Paulo), números
    cupom/      prepararFoto.ts · enviarFoto.ts (só cliente)
    qr/         leitorQr.ts · lerChaveDoQr.ts · conferirQr.ts (só cliente; cupom e moderação)
    moderacao/  risco.ts
    equipe/     qrTotp.ts
    estado/     passagem.ts (memória do cliente entre páginas; client-only)
    cartela/    selos.ts · ultimoVisto.ts (único uso de localStorage)
    mensagens.ts
  public/wasm/  zxing_reader.wasm (§A.3)
  proxy.ts · next.config.ts · postcss.config.mjs · eslint.config.js · playwright.config.ts · .env.example
```

- **DEVE** nomear código em português, como o resto do repositório (`listarProdutos`, `prepararFoto`). Nomes de arquivo do framework seguem o Next (`page.tsx`, `layout.tsx`).

### 3.5 Variáveis de ambiente

| Variável | Onde | Para quê |
|---|---|---|
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | cliente | *Site key* do Turnstile. No desenvolvimento, use a chave pública **de teste** da Cloudflare `1x00000000000000000000AA` (sempre aprova; **só para teste**, nunca em produção; confira na documentação da Cloudflare) |
| `NEXT_PUBLIC_SITE_URL` | cliente | URL pública do site (metadados, links absolutos) |
| `MOCK_LATENCIA_MS` | servidor (só mock) | Atraso simulado dos serviços (padrão 300), para você ver os estados de carregamento |

- **Só essas duas** podem ter `NEXT_PUBLIC_`. Valores reais ficam em `apps/web/.env.local` (já ignorado pelo Git); versione só o `apps/web/.env.example`, **sem valores**.
- **NÃO DEVE** abrir, ler, copiar ou imprimir o `.env.local` da raiz do repositório: ele é do backend.

---

## 4. Regras de arquitetura e segurança

### 4.1 NÃO DEVE

| Regra | Por quê |
|---|---|
| Usar cliente Supabase (ou qualquer SDK de banco) no navegador | Toda escrita passa pelo servidor, com a sessão conferida no banco; o navegador não tem como fazer isso |
| Ter qualquer chave secreta no front | O que vai ao navegador é público |
| Usar `NEXT_PUBLIC_` para algo além da *site key* do Turnstile e da URL pública | Tudo com `NEXT_PUBLIC_` vai para o bundle |
| Chamar APIs do Supabase direto (`/rest`, `/auth`, `/storage`, `/graphql`) | A única porta é `servicos()`. **Exceções:** o PUT da foto na `url_upload` e, na moderação, a leitura da foto pela URL de 60 s recebida do `moderacao foto` |
| Guardar token, sessão ou dado pessoal em `localStorage`, `sessionStorage` ou `document.cookie` | Qualquer script na página lê; a sessão fica em cookie `HttpOnly`, que nós configuramos |
| Usar `dangerouslySetInnerHTML` (nem para o SVG do TOTP) | XSS; o React já escapa o texto, e o SVG do TOTP vai num `<img>` (§A.3) |
| Montar `href`, `src` ou rota com dado do participante (CPF, e-mail, nome, chave, telefone) | Vaza em histórico, `Referer` e logs. **Exceções:** id numérico ou protocolo em rota interna (`/admin/resgates/123`, `/app/cupom/reenviar/C-123`) e o protocolo no link do suporte (§6.9) |
| Aceitar URL vinda do usuário (`?next=`, `?volta=`, link colado, texto do QR) para navegar, buscar ou exibir | Redirecionamento aberto, SSRF, *phishing*. Destinos de navegação são fixos no código; as únicas URLs externas são as que o servidor manda (`pagina.url`, `suporte_url`, URL da foto), sempre conferidas com `https://` |
| Mostrar, guardar, registrar ou abrir o texto de um QR (do cupom ou da foto na moderação) | Pode ser forjado e pode trazer o CPF do consumidor; na moderação, só o resultado da comparação aparece |
| Mandar o texto do QR do cupom ao servidor (nem a uma Server Action) | A chave é extraída no aparelho (`lerChaveDoQr`) e só ela sai do navegador; o texto, a URL e os outros parâmetros do QR ficam no aparelho |
| Enviar ao servidor o resultado da leitura do QR na moderação | É ajuda visual: o servidor não lê nem guarda o QR da foto (S2) |
| Passar a foto do cupom por Server Action ou Route Handler do Next | Limite de tamanho do corpo, carga desnecessária e bytes do atacante no servidor errado; o PUT vai direto à `url_upload` |
| Usar `next/image` na foto do cupom | O otimizador do Next baixaria e guardaria a foto em cache |
| Espalhar objeto do cliente na entrada de um serviço (`{ ...dados }`) | *Mass assignment*: monte a entrada campo a campo |
| Exportar de arquivo `'use server'` algo que não seja Server Action | Toda função exportada ali vira endpoint público |
| Definir Server Action inline dentro de componente | Fecha sobre variáveis do servidor; ações ficam em `lib/acoes/` |
| Usar `export const runtime = 'edge'` | Server Actions e serviços rodam só no runtime Node |
| Mostrar `error.message`, `details`, `hint` ou texto vindo de exceção | Pode trazer dado interno ou pessoal; a tela mostra `mensagem(codigo)` |
| Usar `console.*` | Dado pessoal vaza por log; o lint barra |
| Adicionar analytics, pixel, chat, Sentry ou fonte externa em tempo de execução | Dado pessoal em terceiros; decisão nossa, depois |
| Usar `eval`, `new Function`, `<script>` inline sem `next/script` ou atributo `on*` em string | A CSP com nonce que vamos ligar bloqueia, e é vetor de XSS |
| Confiar no `proxy.ts` para autorizar | O controle de acesso está no serviço; o `proxy.ts` só redireciona por conveniência |
| Bloquear "colar" em campos de senha e de código | Acessibilidade (WCAG 3.3.8) e gerenciadores de senha |

### 4.2 DEVE

| Regra | Por quê |
|---|---|
| Formulários chamam Server Actions de `lib/acoes/`, que chamam `servicos()` | Um caminho só, fácil de trocar na integração |
| Validar com Zod também no cliente (só para UX), sabendo que **o servidor é que manda** | Feedback rápido; o serviço revalida tudo e pode recusar o que o cliente aceitou |
| Mostrar erros pelos códigos estáveis, com `mensagem(codigo, params)` | O texto muda sem mudar o código; a tela nunca mostra o código nem a mensagem do banco |
| Tratar `campos` (erro por campo) e `aguarde_s` (contagem regressiva) quando vierem | O contrato devolve os dois em `entrada_invalida` e nos limites |
| Deixar a sessão inteiramente com o servidor | O cookie é `HttpOnly`; o front não lê, não grava e não repassa token |
| Renderizar o widget do Turnstile **só nas 7 ações do contrato**: criar conta (C3), entrar (E1), reenviar código (V2), recuperar senha · pedir o código (E2), entrada da equipe (Q1), `cupom url` (K7, passo 2 do cupom e do reenvio) e pedir resgate (P4, junto com a senha) | O serviço valida o token antes de seguir (com a chave secreta, o Auth pula o próprio CAPTCHA). **Não** há Turnstile em confirmar o código (V1), redefinir a senha (E3), aceitar convite (Q4), `cupom processar`, `cupom enviar` nem `cupom reenviar` |
| Reiniciar o Turnstile depois de cada uso do token, com sucesso ou não | O token é de uso único |
| Chamar os serviços de uma tela **em paralelo** (`Promise.all`) | Sem cascata de `await` (desempenho) |
| Gerar `idem` com `crypto.randomUUID()` uma vez por cupom, por reenvio, por resgate, por reposição de estoque e por prêmio criado, e reaproveitar na repetição | Repetir depois de falha de rede devolve o mesmo cupom ou resgate, sem duplicar |
| Desabilitar o botão enquanto a ação está pendente | Evita duplo envio |
| Envolver toda chamada de Server Action feita pelo cliente em `try/catch` e mostrar `mensagem('erro_interno')` na falha | Falha de rede ou de servidor lança no cliente |
| Usar `prefetch={false}` em links do painel que abrem leitura auditada (`/admin/moderacao/[id]`, `/admin/resgates/[id]`) e carregar a ficha do participante (M16) só no clique | O *prefetch* registraria leituras que a pessoa não fez |
| Usar o fuso `America/Sao_Paulo` em toda data mostrada | O servidor roda em UTC; sem fuso explícito há erro de dia e de hidratação |

### 4.3 Server Actions: o que saber

- Ações chamadas pelo cliente são executadas **uma de cada vez** pelo Next. **NÃO DEVE** usar Server Action para *polling*. Atualização periódica = `router.refresh()` (§6.11).
- Depois de uma escrita que muda dados de outra tela, chame `revalidatePath` na ação (ex.: `revalidatePath('/app', 'layout')` depois de enviar ou reenviar cupom e de resgatar, para o saldo do cabeçalho).
- A ação devolve o `Resultado` do serviço como está: ele já é mínimo. **NÃO DEVE** acrescentar campos à resposta.
- Os argumentos de uma ação são **não confiáveis**, mesmo tipados: o serviço revalida. A ação só monta a entrada. Argumentos simples chegam como `unknown` e passam por `texto()` (§5.6).

### 4.4 Compatível com a CSP que vamos ligar

Nós configuramos cabeçalhos e CSP na integração. Escreva o código já compatível:
- scripts só pelo bundle do Next ou por `next/script` (recebem o nonce);
- nenhum script externo além do Turnstile (`https://challenges.cloudflare.com`);
- o `.wasm` do leitor de QR é servido pelo nosso domínio (`public/wasm/`), nunca de CDN; as rotas do cupom (`/app/cupom`, `/app/cupom/reenviar/[protocolo]`) e do cupom aberto na moderação (`/admin/moderacao/[id]`) terão `'wasm-unsafe-eval'`, as outras não;
- `style` inline do React é aceito; `<style>` injetado por biblioteca desconhecida, não;
- imagens de `data:` e `blob:` são permitidas (prévia local da foto, QR do TOTP);
- o PUT da foto e a leitura da foto na moderação vão ao host do Storage que nós liberamos em `connect-src` e `img-src`. Use só a URL recebida, sem montar outra.

---

## 5. Camada de serviços

### 5.1 Convenções

- Nomes de campo em `snake_case`, como no contrato.
- **Saídas:** o `?` do contrato vira `T | null` (o campo sempre existe). **Entradas:** vira `campo?: T`. (A confirmar com o backend, §11.)
- Datas: `Ts` (ISO 8601 em UTC), `Dia` (`AAAA-MM-DD`), `Mes` (`MM/AAAA`).
- Listas grandes usam cursor opaco: entrada `{ cursor?, limite? }` (limite de 1 a 200, padrão 20), saída `{ itens, proximo_cursor }`. **Nunca** monte, interprete ou altere o cursor. Lista grande não traz total: números vêm de serviços de resumo.
- Campos marcados **M** no contrato chegam mascarados do servidor: mostre como chegaram.

### 5.2 `lib/servicos/tipos.ts`

Copie inteiro. Na integração, este arquivo vira reexportação de `@baly/core` **com os mesmos nomes**.

```ts
// lib/servicos/tipos.ts
// Espelho do specs/CONTRATO-TELAS.md v1.6 (versão simplificada) e dos esquemas de @baly/core em 28/10/2026.
// Não acrescente campo sem marcar `// PROPOSTA:` (guia §10).

// ── Datas e utilitários ────────────────────────────────────────────────────────────────────────────────────────
/** ISO 8601 em UTC. Mostre sempre no fuso America/Sao_Paulo. */
export type Ts = string
/** AAAA-MM-DD */
export type Dia = string
/** MM/AAAA (a chave da nota só traz ano e mês) */
export type Mes = string
export type Vazio = Record<string, never>

// ── Códigos de erro (contrato §1.3). União fechada: código novo só entra por acréscimo ─────────────────────────
export type CodigoComum =
  | 'nao_autenticado'
  | 'sessao_encerrada'
  | 'sessao_equipe_expirada'
  | 'mfa_obrigatorio'
  | 'sem_permissao'
  | 'entrada_invalida'
  | 'captcha_invalido'
  | 'limite_excedido'
  | 'servico_pausado'
  | 'tente_novamente'
  | 'erro_interno'

export type CodigoCampoCadastro =
  | 'nome_invalido'
  | 'cpf_invalido'
  | 'nascimento_invalido'
  | 'menor_de_idade'
  | 'email_invalido'
  | 'celular_invalido'
  | 'senha_fraca'
  | 'aceite_obrigatorio'

export type CodigoCodigoEmail = 'codigo_incompleto' | 'codigo_incorreto' | 'codigo_expirado' | 'codigo_invalidado'

export type CodigoChave =
  | 'chave_formato'
  | 'chave_dv'
  | 'chave_uf'
  | 'chave_cnpj_dv'
  | 'chave_numero'
  | 'chave_tpemis'
  | 'chave_modelo'
  | 'chave_fora_periodo'
  | 'chave_futura'

export type CodigoConta =
  | 'cpf_impedido'
  | 'cadastro_expirado'
  | 'cadastro_nao_concluido'
  | 'aguarde_reenvio'
  | 'limite_reenvios'
  | 'credenciais_invalidas'
  | 'acesso_bloqueado'
  /** conta bloqueada ou sinalizada: o texto não revela qual */
  | 'conta_restrita'

export type CodigoCupom =
  | 'qr_nao_reconhecido'
  | 'qr_homologacao'
  | 'chave_ja_usada'
  | 'reenvio_nao_permitido'
  | 'reenvio_mesma_foto'
  | 'limite_uploads'
  | 'foto_tipo_invalido'
  | 'foto_grande'
  | 'foto_corrompida'
  | 'upload_expirado'
  | 'foto_ja_processada'
  | 'foto_invalida'
  | 'limite_diario'
  | 'itens_invalidos'
  | 'produto_inativo'

export type CodigoResgate =
  | 'saldo_insuficiente'
  | 'esgotado'
  | 'premio_indisponivel'
  | 'endereco_incompleto'
  | 'cep_nao_encontrado'
  | 'cep_indisponivel'
  /** código de campo (`campos.cep`) */
  | 'cep_invalido'
  | 'senha_incorreta'

export type CodigoEquipe =
  | 'totp_incorreto'
  | 'fator_ja_cadastrado'
  | 'convite_invalido'
  | 'ja_na_equipe'
  | 'cpf_ja_na_equipe'
  | 'cpf_participante'
  | 'email_indisponivel'
  | 'papel_invalido'
  | 'ultimo_gestor'
  | 'proprio_papel'

export type CodigoModeracao =
  | 'fila_vazia'
  | 'cupom_nao_encontrado'
  | 'cupom_ja_decidido'
  | 'reservado_por_outro'
  | 'reserva_expirada'
  | 'reserva_ativa'
  | 'conflito_interesse'
  | 'motivo_obrigatorio'
  | 'foto_nao_vista'
  | 'teto_decisoes'
  | 'pagina_pendente'
  | 'correcao_invalida'
  | 'correcao_zera'
  | 'conta_nao_aprovavel'
  | 'conta_impedida'

export type CodigoLogisticaCatalogo =
  | 'resgate_nao_encontrado'
  | 'resgate_fora_de_conferencia'
  | 'resgate_em_conferencia'
  /** só equipe (`logistica conferir`, L3): o participante nunca recebe este código */
  | 'conta_sinalizada'
  | 'resgate_final'
  | 'rastreio_obrigatorio'
  | 'nao_cancelavel'
  | 'quantidade_invalida'
  | 'estoque_abaixo_reservado'
  | 'sku_inexistente'
  | 'pontos_invalidos'
  | 'premio_com_resgate'
  /** o mesmo `idem` de um pedido já feito (repor, criar prêmio) chegou com outros dados */
  | 'idem_reutilizado'

export type CodigoGestao =
  | 'alerta_nao_encontrado'
  | 'alerta_proprio'
  /** `admin config`: sem tela neste contrato */
  | 'parametro_desconhecido'
  | 'parametro_so_migracao'

export type CodigoErro =
  | CodigoComum
  | CodigoCampoCadastro
  | CodigoCodigoEmail
  | CodigoChave
  | CodigoConta
  | CodigoCupom
  | CodigoResgate
  | CodigoEquipe
  | CodigoModeracao
  | CodigoLogisticaCatalogo
  | CodigoGestao

// ── Resultado e listas ─────────────────────────────────────────────────────────────────────────────────────────
export interface Ok<T> { ok: true; dados: T }
export interface Falha<E extends CodigoErro = never> {
  ok: false
  erro: E | CodigoComum
  /** Só com `entrada_invalida`: um código por campo da entrada. */
  campos?: Partial<Record<string, CodigoErro>>
  /** Segundos de espera, nos limites e no reenvio. */
  aguarde_s?: number
}
/** E = códigos próprios do serviço; os comuns valem sempre. */
export type Resultado<T, E extends CodigoErro = never> = Ok<T> | Falha<E>

/** limite: 1 a 200 (padrão 20). O cursor é opaco. */
export interface EntradaLista { cursor?: string; limite?: number }
export interface Pagina<T> { itens: T[]; proximo_cursor: string | null }

// ── Valores fechados ───────────────────────────────────────────────────────────────────────────────────────────
export type EstadoEstoque = 'disponivel' | 'ultimas_unidades' | 'esgotado'
export type StatusCupom = 'em_analise' | 'aprovado' | 'reprovado' | 'estornado'
/** Estados do banco, os mesmos para o participante e para a equipe. Para o participante, `solicitado` aparece como
 * "Solicitado ✓ · Aprovado em andamento". A conferência da logística é a passagem `solicitado` → `aprovado`. */
export type StatusResgate = 'solicitado' | 'aprovado' | 'separado' | 'enviado' | 'entregue' | 'cancelado'
export type Papel = 'auditor' | 'logistica' | 'gestao' | 'leitura'
/** Situação da pessoa da equipe (X1): convite ainda não ativado pelo primeiro TOTP, ativa ou revogada. */
export type SituacaoEquipe = 'convidado' | 'ativo' | 'revogado'
export type TelaPainel =
  | 'dashboard'
  | 'moderacao'
  | 'resgates'
  | 'estoque'
  | 'catalogo'
  | 'auditoria'
  | 'usuarios'
  | 'lgpd'
/** Sinais do cupom (só equipe): os 7 da abertura + o interno `conta_sinalizada` (sempre risco alto). */
export type CodigoSinal =
  | 'muitos_itens'
  | 'pontos_altos'
  | 'foto_repetida'
  | 'chave_ja_tentada'
  | 'conta_nova'
  | 'mesma_loja_repetida'
  | 'aparelho_compartilhado'
  | 'conta_sinalizada'
/** Resultado da página oficial da nota, registrado pelo auditor junto da decisão. */
export type ResultadoPagina = 'confere' | 'diverge' | 'nao_consegui'
export type SituacaoConta = 'ativo' | 'sinalizado' | 'bloqueado'
export type LigacaoConta = 'aparelho' | 'endereco'
export type TipoAviso =
  | 'cupom_recebido'
  | 'cupom_aprovado'
  | 'cupom_reprovado'
  | 'resgate_status'
  | 'login_tentativas'
  | 'cpf_tentativa'
  | 'senha_alterada'
  | 'lgpd_pedido'
  | 'conta'
export type TipoPedidoLgpd = 'acesso' | 'exclusao'
export type StatusPedidoLgpd = 'pendente' | 'executado'

// ── Público (S2–S4) ────────────────────────────────────────────────────────────────────────────────────────────
export interface PremioPublico {
  id: number
  nome: string
  modelo: string
  faixa_pontos: number
  imagem_url: string | null
  estado: EstadoEstoque
}
export interface Produto {
  sku: string
  nome: string
  embalagem: string
  pontos: number
  acelerador: boolean
  imagem_url: string | null
  ordem: number
}
export interface Regras {
  /** nulo = sem teto: a frase sobre teto some da tela */
  max_pontos_cupom: number | null
  max_cupons_dia: number
  max_fotos_cupom: number
  /** teto da foto comprimida (3 MB): o mesmo `max_bytes` do `cupom url` */
  foto_max_bytes: number
  prazo_analise_h: number
  compras_inicio: Dia
  compras_fim: Dia
  idade_minima: number
  /** WhatsApp do suporte */
  suporte_url: string | null
  /** versões vigentes */
  termos: { regulamento: string; privacidade: string }
}

// ── Conta (C, V, E, A1, F) ─────────────────────────────────────────────────────────────────────────────────────
export interface TurnstileEntrada { turnstile: string }
export interface ContaCriarEntrada {
  nome: string
  /** 11 dígitos, sem máscara */
  cpf: string
  nascimento: Dia
  email: string
  /** opcional: 11 dígitos, sem máscara; vazio = não envie o campo */
  celular?: string
  senha: string
  aceite_termos: boolean
  marketing: boolean
  turnstile: string
}
/** CPF impedido pelo regulamento é a única recusa visível no cadastro (texto neutro). */
export type ErroCriar = 'cpf_impedido'
/** Igual em qualquer caso (inclusive CPF ou e-mail já cadastrados). O token do cadastro fica só no cookie. */
export interface CadastroPendente { email: string; reenviar_em: Ts; expira_em: Ts } // email: M
export interface ContaConfirmarEntrada { codigo: string } // 10 dígitos; sem Turnstile
export interface ContaConfirmada { primeiro_nome: string }
export type ErroConfirmar = CodigoCodigoEmail | 'cadastro_expirado' | 'cadastro_nao_concluido'
export interface ReenvioCodigo { reenviar_em: Ts; expira_em: Ts }
export interface ContaEntrarEntrada { email: string; senha: string; turnstile: string }
export interface ContaRecuperarEntrada { email: string; turnstile: string }
export interface RecuperacaoPedida { reenviar_em: Ts }
/** Sem Turnstile: o código de 10 dígitos e os limites do Auth protegem. */
export interface ContaRedefinirEntrada { email: string; codigo: string; senha: string }
/** Senha fraca e código incompleto chegam como `entrada_invalida`, em `campos` (senha_fraca, codigo_incompleto). */
export type ErroRedefinir = 'codigo_incorreto' | 'codigo_expirado' | 'codigo_invalidado'
export interface ContaResumo {
  primeiro_nome: string
  iniciais: string
  disponivel: number
  em_analise: number
  nao_lidas: number
  total_cupons: number
  total_resgates: number
  termos_pendentes: boolean
}
export interface Aviso { id: number; tipo: TipoAviso; titulo: string; texto: string; em: Ts; lida: boolean }
/** A2: a página do sino e o total de não lidas da conta (para o contador). */
export interface ListaAvisos extends Pagina<Aviso> { nao_lidas: number }
/** Pedido LGPD como o participante (F1) e a gestão (W1) veem: sem dado pessoal. */
export interface PedidoLgpdItem {
  protocolo: string // LGPD-000123
  tipo: TipoPedidoLgpd
  status: StatusPedidoLgpd
  em: Ts
  prazo_ate: Ts
}
export interface Perfil {
  nome: string
  cpf: string // M: ***.456.789-**
  nascimento: Dia
  email: string
  /** M: (11) 9****-4821; nulo se não informado (opcional) */
  celular: string | null
  email_confirmado: boolean
  marketing: boolean
  /** os 10 mais recentes */
  pedidos_lgpd: PedidoLgpdItem[]
}
export interface MarketingRegistrado { marketing: boolean; registrado_em: Ts }
/** Pedido repetido do mesmo tipo, com outro ainda aberto, devolve o MESMO protocolo, sem erro. */
export interface PedidoLgpd { protocolo: string; tipo: TipoPedidoLgpd; status: 'pendente'; prazo_ate: Ts }

// ── Cartela (A4–A8) ────────────────────────────────────────────────────────────────────────────────────────────
export interface Atividade {
  tipo: 'cupom' | 'resgate'
  status: StatusCupom | StatusResgate
  /** loja, CNPJ formatado ou modelo do prêmio */
  rotulo: string
  em: Ts
  /** com sinal: +N, 0, −N */
  pontos: number
}
export interface Cartela {
  /** pode ficar negativo depois de um estorno */
  disponivel: number
  acumulado: number
  em_analise: number
  usados: number
  proximo_premio: { id: number; nome: string; faixa_pontos: number; faltam: number; imagem_url: string | null } | null
  /** só prêmios ativos e não esgotados */
  premios_liberados: { quantidade: number; maior: { id: number; nome: string } | null }
  /** até 5 */
  atividade: Atividade[]
}

// ── Cupom (K1–K14) ─────────────────────────────────────────────────────────────────────────────────────────────
/** Só a chave: digitada ou extraída do QR no próprio aparelho. O texto do QR nunca vai ao servidor. */
export interface ChecarChaveEntrada { chave: string }
export interface ItemQtd { sku: string; qtd: number }
export interface ChaveConferida {
  chave: string // 44 caracteres
  uf: string
  cnpj: string // formatado
  /** razão social sem a sequência de CPF do MEI; nulo no sprint (L10): mostre CNPJ + UF */
  loja: string | null
  cidade: string | null
  emissao: Mes
  modelo: 65
}
/** `chave_ja_usada` também para a chave de um cupom próprio reprovado: o reenvio começa pelo histórico (K6).
 * `qr_nao_reconhecido` e `qr_homologacao` não vêm daqui: nascem no aparelho, na leitura do QR (`lerChaveDoQr`). */
export type ErroChecarChave = CodigoChave | 'chave_ja_usada'
export interface UrlUpload {
  foto_id: string // uuid
  /** uso único: use na hora e descarte */
  url_upload: string
  /** 3 MB */
  max_bytes: number
  tipo: 'image/jpeg'
  /** depois disso, o `cupom processar` devolve `upload_expirado` (5 min) */
  expira_em: Ts
}
/** Só o `foto_id`: o servidor não decodifica a imagem nem lê o QR. */
export interface ProcessarEntrada { foto_id: string }
export interface FotoProcessada { foto_id: string; bytes_final: number; metadados_removidos: true }
/** `foto_corrompida` também para `foto_id` sem PUT; `foto_invalida`: upload que não é desta pessoa ou não espera
 * processamento. */
export type ErroProcessar =
  | 'foto_tipo_invalido'
  | 'foto_grande'
  | 'foto_corrompida'
  | 'upload_expirado'
  | 'foto_ja_processada'
  | 'foto_invalida'
export interface EnviarEntrada {
  chave: string
  /** de 1 até regras.max_fotos_cupom */
  fotos: string[]
  /** de 1 a 50 itens; qtd de 1 a 99 */
  itens: ItemQtd[]
  /** uuid gerado uma vez por cupom; repetir devolve o mesmo cupom */
  idem: string
}
/** `cupom ver` (K6): um item do histórico pelo protocolo; o campo se chama `id`, mas recebe o protocolo. */
export interface VerCupomEntrada { id: string } // C-123
/** Reenvio (K6): pelo protocolo, só com foto nova. Chave, itens e pontos vêm do primeiro envio. */
export interface ReenviarEntrada {
  protocolo: string // C-123
  /** de 1 até regras.max_fotos_cupom */
  fotos: string[]
  /** uuid gerado uma vez por reenvio */
  idem: string
}
export interface CupomEnviado { id: number; protocolo: string; pontos: number; status: 'em_analise'; prazo_ate: Ts }
export type ErroEnviar =
  | CodigoChave
  | 'limite_diario'
  | 'chave_ja_usada'
  | 'foto_invalida'
  | 'itens_invalidos'
  | 'produto_inativo'
  | 'conta_restrita'
export type ErroReenviar =
  | 'reenvio_nao_permitido'
  | 'reenvio_mesma_foto'
  | 'limite_diario'
  | 'foto_invalida'
  | 'cupom_nao_encontrado'
  | 'conta_restrita'

// ── Prêmios e resgate (P1–P6) ──────────────────────────────────────────────────────────────────────────────────
export interface PremioParticipante extends PremioPublico {
  disponivel: number // unidades
}
export interface EnderecoEntrada {
  cep: string // 8 dígitos
  logradouro: string
  numero: string
  complemento?: string
  bairro: string
  cidade: string
  uf: string
}
export interface EnderecoSaida extends Omit<EnderecoEntrada, 'complemento'> {
  complemento: string | null
}
export interface EnderecoCep { logradouro: string; bairro: string; cidade: string; uf: string }
export interface EventoResgate { status: StatusResgate; em: Ts }
export interface ResgatePedirEntrada {
  premio_id: number
  /** uuid gerado ao abrir a folha */
  idem: string
  endereco: EnderecoEntrada
  /** reautenticação */
  senha: string
  turnstile: string
}
export interface ResgateConfirmado {
  id: number
  protocolo: string // BALY-2026-000123
  /** nasce em `solicitado` */
  status: StatusResgate
  eventos: EventoResgate[]
  saldo_apos: number
  email: string // M
}
/** Conta bloqueada ou sinalizada recebe `conta_restrita`: o texto não revela a sinalização.
 * `acesso_bloqueado` (com `aguarde_s`): erros de senha na reautenticação, com o contador do `conta entrar`. */
export type ErroResgate =
  | 'senha_incorreta'
  | 'acesso_bloqueado'
  | 'saldo_insuficiente'
  | 'esgotado'
  | 'premio_indisponivel'
  | 'endereco_incompleto'
  | 'conta_restrita'

// ── Histórico (H2–H4) ──────────────────────────────────────────────────────────────────────────────────────────
export interface ItemCupomHistorico { sku: string; nome: string; embalagem: string; qtd: number; qtd_aprovada: number | null }
export interface CupomHistorico {
  id: number
  protocolo: string // C-123
  loja: string | null
  cnpj: string
  uf: string
  emissao: Mes
  enviado_em: Ts
  status: StatusCupom
  pontos: number
  corrigido: boolean
  qtd_total: number
  itens: ItemCupomHistorico[]
  chave: string
  /** texto do motivo de reprovação */
  motivo: string | null
  /** só "foto ilegível", uma vez */
  pode_reenviar: boolean
  prazo_ate: Ts | null
}
export interface ResgateHistorico {
  id: number
  protocolo: string
  premio: { nome: string; modelo: string; imagem_url: string | null }
  pontos: number
  em: Ts
  status: StatusResgate
  eventos: EventoResgate[]
  rastreio: string | null
  cancelado: boolean
}

// ── Equipe: acesso e moldura (Q1–Q6) ───────────────────────────────────────────────────────────────────────────
export interface AdminEntrarEntrada { email: string; senha: string; turnstile: string }
export interface AdminProximoPasso { proximo: 'totp' | 'cadastrar_totp' }
export interface SessaoEquipe { sessao_expira_em: Ts }
/** Entregue uma vez. `qr_svg` é o SVG que o Auth gera, já como URL `data:image/svg+xml…` (até 1 MB), e contém o
 * segredo: exiba como imagem e descarte (§A.3). */
export interface MfaIniciado { fator_id: string; qr_svg: string }
export interface MfaConfirmarEntrada { fator_id: string; codigo: string } // uuid do iniciar; 6 dígitos
/** `convite_invalido`: o convite venceu antes do primeiro TOTP (a gestão convida de novo, X2). */
export type ErroMfa = 'totp_incorreto' | 'fator_ja_cadastrado' | 'convite_invalido'
/** Aceitar o convite: e-mail, código de 10 dígitos do e-mail do convite e senha nova. Sem Turnstile. */
export interface AdminAtivarEntrada { email: string; codigo: string; senha: string }
/** Senha fraca e código incompleto chegam como `entrada_invalida`, em `campos` (senha_fraca, codigo_incompleto). */
export type ErroAtivar = 'convite_invalido' | 'codigo_incorreto'
export interface EuEquipe {
  nome: string
  /** um papel por pessoa: a lista tem um item */
  papeis: Papel[]
  mfa_ativo: boolean
  sessao_expira_em: Ts
  /** menu calculado no banco, por papel; vazio com a sessão `aal1`, TOTP velho ou convite não ativado */
  telas: TelaPainel[]
}

// ── Dashboard (D1, D5–D7): o instantâneo do S9, recalculado no máximo a cada 60 s ─────────────────────────────────
export interface PainelGestao {
  atualizado_em: Ts
  participantes: { total: number; hoje: number }
  cupons: { na_fila: number; aprovados_hoje: number; reprovados_hoje: number }
  pontos: { emitidos: number }
  resgates: Record<StatusResgate, number>
  alertas_nao_vistos: number
  /** os 4 menores */
  estoque_baixo: { premio_id: number; modelo: string; pct_restante: number }[]
}

// ── Moderação (M1–M13, M16) ────────────────────────────────────────────────────────────────────────────────────
export interface FilaModeracao {
  total: number
  por_sinal: { sinal: CodigoSinal; quantidade: number }[]
  mais_antigo_em: Ts | null
}
/** Reserva de 5 min */
export interface Reserva { id: number; protocolo: string; reservado_ate: Ts }
export type ErroProximo = 'fila_vazia' | 'teto_decisoes' | 'reserva_ativa'
export interface AbrirEntrada { protocolo: string; motivo: string } // motivo: texto livre de 10 a 200
export type ErroAbrir =
  | 'motivo_obrigatorio'
  | 'reserva_ativa'
  | 'cupom_nao_encontrado'
  | 'cupom_ja_decidido'
  | 'reservado_por_outro'
  | 'conflito_interesse'
export interface Sinal {
  codigo: CodigoSinal // texto em textosSinal[codigo]
  gravidade: 'alerta' | 'info'
  /** números, datas, protocolo relacionado; nunca dado pessoal */
  params: Record<string, string | number | boolean | null>
}
export interface ItemModeracao {
  sku: string
  nome: string
  embalagem: string
  qtd: number
  pontos_unit: number
  pontos: number
  acima_limite: boolean
}
export interface CupomModeracao {
  id: number
  protocolo: string
  enviado_em: Ts
  emissao: Mes
  chave: string
  reenvio_de: string | null
  participante: {
    nome: string // M: "Carlos M."
    cpf: string // M
    /** pelo DDD; nulo sem celular */
    uf: string | null
    conta_dias: number
    email_confirmado_dias: number
    cupons_aprovados: number
  }
  /** cnpj formatado; nome nunca traz sequência de CPF (MEI) */
  loja: { cnpj: string; nome: string | null; cidade: string | null; uf: string }
  /** score de 0 a 100: soma dos pesos dos sinais (alto ≥ 40) */
  risco: number
  reservado_ate: Ts
  itens: ItemModeracao[]
  pontos_declarados: number
  teto: { de: number; para: number } | null
  fotos: { foto_id: string; ordem: number }[]
  sinais: Sinal[]
  /** `url` de `consulta_uf` pela UF da nota; nula = use o endereço impresso no cupom */
  pagina: { obrigatoria: boolean; url: string | null }
}
/** `conflito_interesse`: cupom próprio ou de conta ligada (a recusa é registrada e a reserva, solta). */
export type ErroVer = 'reserva_expirada' | 'conflito_interesse' | 'cupom_ja_decidido' | 'cupom_nao_encontrado'
export interface FotoEntrada { id: number; foto_id: string } // foto_id de `fotos`; de outro cupom: entrada_invalida
/** URL de 60 s: nunca guarde */
export interface FotoUrl { url: string; expira_em: Ts }
export type ErroFoto = 'reserva_expirada' | 'conflito_interesse' | 'cupom_nao_encontrado' | 'cupom_ja_decidido'
export interface MotivoReprovacao { id: number; texto: string; permite_reenvio: boolean; sinaliza_conta: boolean }
/** Aprovar e corrigir só aceitam `confere` (obrigatório se `pagina.obrigatoria`); `diverge` leva a reprovar;
 * `nao_consegui` adia o cupom por 60 min ao liberar. */
export type DecidirEntrada =
  | { id: number; decisao: 'aprovar'; pagina?: 'confere' }
  | { id: number; decisao: 'corrigir'; itens: { sku: string; qtd_aprovada: number }[]; pagina?: 'confere' }
  | { id: number; decisao: 'reprovar'; motivo_id: number; pagina?: 'diverge' }
  | { id: number; decisao: 'liberar'; pagina?: 'nao_consegui' }
export type Decisao =
  | { id: number; status: 'aprovado'; pontos_creditados: number }
  | { id: number; status: 'reprovado'; permite_reenvio: boolean }
  | { id: number; status: 'em_analise' }
export type ErroDecidir =
  | 'pagina_pendente'
  | 'foto_nao_vista'
  | 'teto_decisoes'
  | 'conta_nao_aprovavel'
  | 'conta_impedida'
  | 'conflito_interesse'
  | 'reserva_expirada'
  | 'cupom_ja_decidido'
  | 'cupom_nao_encontrado'
  | 'correcao_invalida'
  | 'correcao_zera'
  | 'motivo_obrigatorio'
/** Ficha do participante (M16): só com o cupom reservado pelo auditor; o cursor é dos cupons. */
export interface FichaEntrada extends EntradaLista { protocolo: string }
export interface CupomFicha {
  protocolo: string
  enviado_em: Ts
  status: StatusCupom
  pontos: number
  risco: number
  sinais: CodigoSinal[]
}
export interface FichaParticipante {
  participante: { nome: string; cpf: string; conta_dias: number; situacao: SituacaoConta; cupons_aprovados: number } // M
  cupons: Pagina<CupomFicha>
  /** nome M; um salto, por aparelho ou endereço */
  contas_ligadas: { nome: string; ligacao: LigacaoConta; situacao: SituacaoConta; cupons_aprovados: number }[]
}
export type ErroFicha = 'reserva_expirada' | 'cupom_nao_encontrado' | 'conflito_interesse' | 'cupom_ja_decidido'

// ── Logística (L1–L5) ──────────────────────────────────────────────────────────────────────────────────────────
/** Com `status` aberto (solicitado a enviado), o mais antigo vem primeiro; senão, o mais novo. */
export interface LogisticaListarEntrada extends EntradaLista {
  status?: StatusResgate
  protocolo?: string // BALY-2026-000123
}
export interface ResgateLogistica {
  id: number
  protocolo: string
  participante: string // M: "Juliana P."
  premio: { modelo: string }
  em: Ts
  status: StatusResgate
  rastreio: string | null
}
export interface LogisticaVerEntrada extends EntradaLista { id: number } // o cursor é dos cupons
export interface CupomAprovadoResgate {
  protocolo: string
  emissao: Mes
  loja: { cnpj: string; nome: string | null; uf: string }
  pontos: number
  aprovado_em: Ts | null
}
/** Só para o papel logística; cada leitura vai para a auditoria (teto de 120 por hora: `limite_excedido`). */
export interface ResgateDespacho {
  id: number
  protocolo: string
  status: StatusResgate
  pontos: number
  premio: { nome: string; modelo: string }
  destinatario: string // L: nome completo
  endereco: EnderecoSaida | null // L; null quando a cifra não abre (mostre "endereço indisponível")
  /** quantas outras contas já usaram o mesmo endereço (rede de contas) */
  enderecos_outras_contas: number
  /** `por`: nome da pessoa da equipe; nulo no pedido do participante */
  eventos: { status: StatusResgate; em: Ts; por: string | null }[]
  rastreio: string | null
  /** para a conferência (L3) */
  cupons_aprovados: Pagina<CupomAprovadoResgate>
}
export interface ResgateConferido { id: number; status: 'aprovado' }
/** Conta sinalizada (`conta_sinalizada`) ou bloqueada (`conta_restrita`) trava qualquer passo da logística
 * (conferir, separar, enviar, entregar): só resta cancelar. */
export type ErroConferir =
  | 'resgate_nao_encontrado'
  | 'resgate_fora_de_conferencia'
  | 'conta_sinalizada'
  | 'conta_restrita'
export interface AvancarEntrada { id: number; rastreio?: string } // rastreio: 3 a 60, obrigatório para "enviado"
export interface ResgateAvancado { id: number; status: StatusResgate; rastreio: string | null }
export type ErroAvancar =
  | 'rastreio_obrigatorio'
  | 'resgate_em_conferencia'
  | 'resgate_final'
  | 'resgate_nao_encontrado'
  | 'conta_sinalizada'
  | 'conta_restrita'
export interface CancelarEntrada { id: number; motivo: string } // texto livre de 10 a 200
export interface ResgateCancelado { id: number; status: 'cancelado'; pontos_devolvidos: number }
export type ErroCancelar = 'motivo_obrigatorio' | 'nao_cancelavel' | 'resgate_nao_encontrado'

// ── Estoque, catálogo e prêmios da equipe (T1–T2, G1–G9) ───────────────────────────────────────────────────────
export interface ItemEstoque {
  premio_id: number
  nome: string
  modelo: string
  faixa_pontos: number
  imagem_url: string | null
  estoque_total: number
  reservado: number
  entregue: number
  disponivel: number
  pct_restante: number
  estado: EstadoEstoque
  ativo: boolean
  valor_mercado: number | null
  teve_resgate: boolean
}
export interface EstoqueAtualizado { estoque_total: number; disponivel: number; estado: EstadoEstoque }
/** Repor: de 1 até o teto de reposição (10.000). `idem`: uuid gerado ao abrir a folha e reaproveitado no "tentar de
 * novo" (sem ele, o servidor gera um e cada chamada é um pedido novo). */
export interface ReporEntrada { premio_id: number; quantidade: number; idem?: string }
/** `repetido`: o mesmo `idem` já tinha reposto; o servidor devolve o resultado da primeira vez, sem somar de novo. */
export interface Reposicao extends EstoqueAtualizado { repetido: boolean }
/** Lista fechada: nada de texto livre na auditoria. */
export type MotivoAjusteEstoque = 'avaria' | 'contagem' | 'devolucao_fornecedor' | 'correcao'
/** Ajustar o total: de 0 a 1.000.000, nunca abaixo do reservado. */
export interface AjustarEntrada { premio_id: number; estoque_total: number; motivo?: MotivoAjusteEstoque }
export type ErroAjustar = 'estoque_abaixo_reservado' | 'quantidade_invalida' | 'premio_indisponivel'
export interface ProdutoEquipe extends Produto {
  ativo: boolean
  qtd_alerta: number
  /** `por`: nome da pessoa da equipe; nulo quando quem mudou não está na equipe (`admin_roles`) */
  pontos_alterados: { em: Ts; por: string | null } | null
}
export interface PontosAlterados { sku: string; pontos_antes: number; pontos_depois: number; vale_desde: Ts }
/** As 200 mudanças mais recentes; SKU sem histórico (ou inexistente): lista vazia. */
export interface HistoricoPontos { pontos_antes: number; pontos_depois: number; por: string | null; em: Ts }
export interface ProdutoAtivo { sku: string; ativo: boolean }
export interface PremioCriarEntrada {
  nome: string // 2 a 80
  faixa_pontos: number // 1 a 100.000
  modelo: string // 2 a 80
  valor_mercado: number // 0 a 99.999,99, duas casas
  estoque_inicial: number // 0 a 1.000.000
  ordem?: number // 0 a 100.000; padrão 0
  idem?: string // uuid, como no repor
}
/** Nasce inativo: ativar (G7) é outro passo. `repetido`: o mesmo `idem` já tinha criado este prêmio (nenhum outro). */
export interface PremioCriado { id: number; ativo: false; repetido: boolean }
/** Só os campos que mudam (pelo menos um); o estoque não muda aqui. `faixa_pontos` só muda se o prêmio nunca teve
 * resgate, nem cancelado (`premio_com_resgate`). */
export interface PremioEditarEntrada extends Partial<Omit<PremioCriarEntrada, 'estoque_inicial' | 'idem'>> {
  id: number
}
export interface PremioAtivo { id: number; ativo: boolean }
/** G9: só o prêmio nunca usado (nenhum resgate, nada reservado nem entregue); o usado se desativa (G7). */
export interface PremioApagado { id: number; apagado: true }

// ── Auditoria, alertas e sinalização (U1–U4) ───────────────────────────────────────────────────────────────────
/** Dias inteiros no fuso de São Paulo; `de` depois de `ate` é `entrada_invalida`. */
export interface PeriodoEntrada extends EntradaLista { de?: Dia; ate?: Dia }
/** U2: `pendentes` = só os alertas ainda não vistos. */
export interface AlertasEntrada extends PeriodoEntrada { pendentes?: boolean }
export interface EventoAuditoria {
  id: number
  em: Ts
  /** nome abreviado ("Ana R."); sem nome cadastrado, "(sem nome)" */
  autor: { nome: string; papel: Papel } | 'sistema'
  /** código da ação; o texto legível fica para depois */
  acao: string
  /** protocolo, nome do prêmio, SKU, parâmetro ou nome da pessoa da equipe; nunca dado de participante */
  alvo: string | null
  /** só as chaves da lista branca da ação (S-08); nunca dado pessoal. Mostre como chegou ou ignore */
  dados: Record<string, unknown>
  alerta: boolean
  /** sempre presente: nulo fora de alerta ou em alerta não visto; `por` abreviado, nulo sem nome cadastrado */
  visto: { por: string | null; em: Ts } | null
}
/** U2: o mesmo item, lido com `alertas: true` (aqui o `visto` importa). */
export type AlertaGestao = EventoAuditoria
/** Já visto: devolve a primeira marcação, sem erro. */
export interface AlertaVisto { id: number; visto_em: Ts }
export type ErroAlertaVisto = 'alerta_proprio' | 'alerta_nao_encontrado'
export interface SinalizarEntrada {
  /** do resgate (BALY-2026-000123) ou de um cupom do participante (C-123) */
  protocolo: string
  /** texto livre de 10 a 200 */
  motivo: string
}
/** Idempotente: conta já sinalizada (ou bloqueada) devolve a situação atual com `novo: false`. */
export interface ContaSinalizada { situacao: 'sinalizado' | 'bloqueado'; novo: boolean }
export type ErroSinalizar = 'resgate_nao_encontrado' | 'cupom_nao_encontrado' | 'motivo_obrigatorio'

// ── Usuários da equipe (X1–X3) ─────────────────────────────────────────────────────────────────────────────────
export interface UsuarioEquipe {
  usuario_id: string
  nome: string
  email: string
  /** um papel por pessoa, como no `admin eu` */
  papeis: Papel[]
  situacao: SituacaoEquipe
  mfa_ativo: boolean
  ultimo_acesso_em: Ts | null
}
/** O endereço da equipe não é coletado. CPF: uma conta por pessoa e conflito de interesse.
 * Convidar de novo o mesmo e-mail = reenviar (convite pendente ou vencido) ou reativar (conta revogada, mesmo CPF). */
export interface ConvidarEntrada { email: string; nome: string; cpf: string; papel: Papel }
export interface Convite { convidado: true; expira_em: Ts }
export type ErroConvidar = 'ja_na_equipe' | 'cpf_ja_na_equipe' | 'cpf_participante' | 'email_indisponivel'
export interface PapelEntrada { usuario_id: string; papel: Papel; acao: 'dar' | 'tirar' }
export type ErroPapel = 'papel_invalido' | 'ultimo_gestor' | 'proprio_papel'
```

### 5.3 `lib/servicos/porta.ts`: a interface que o mock e o real implementam

Nenhum método recebe sessão, usuário ou IP: quem cuida disso é a fábrica `servicos()` (§5.4).

```ts
// lib/servicos/porta.ts
import type * as T from '@/lib/servicos/tipos'

type R<D, E extends T.CodigoErro = never> = Promise<T.Resultado<D, E>>

/** Pode ser chamado por páginas ESTÁTICAS (build e ISR): sem sessão, sem cookies, sem headers. */
export interface ServicosPublicos {
  catalogo(): R<T.Produto[]> // S3, K11
  regras(): R<T.Regras> // S4, C1, K7, K11, F6
  premios: {
    listar(): R<T.PremioPublico[]> // S2
  }
}

export interface Servicos extends ServicosPublicos {
  conta: {
    criar(e: T.ContaCriarEntrada): R<T.CadastroPendente, T.ErroCriar> // C3 (Turnstile)
    confirmar(e: T.ContaConfirmarEntrada): R<T.ContaConfirmada, T.ErroConfirmar> // V1 (sem Turnstile)
    reenviarCodigo(e: T.TurnstileEntrada): R<T.ReenvioCodigo, 'aguarde_reenvio' | 'limite_reenvios' | 'cadastro_expirado'> // V2 (Turnstile)
    entrar(e: T.ContaEntrarEntrada): R<T.Vazio, 'credenciais_invalidas' | 'acesso_bloqueado'> // E1 (Turnstile)
    recuperar(e: T.ContaRecuperarEntrada): R<T.RecuperacaoPedida, 'aguarde_reenvio' | 'limite_reenvios'> // E2 (Turnstile)
    redefinirSenha(e: T.ContaRedefinirEntrada): R<T.Vazio, T.ErroRedefinir> // E3 (sem Turnstile)
    sair(): R<T.Vazio> // E4, Q7
    resumo(): R<T.ContaResumo> // A1, P1, H1
    perfil(): R<T.Perfil> // F1
    alterarMarketing(e: { marketing: boolean }): R<T.MarketingRegistrado> // F2 ("conta perfil", escrita)
    aceitarTermos(e: { aceite_termos: true }): R<{ termos_pendentes: false }> // F5 ("conta perfil", escrita)
    pedirLgpd(e: { tipo: T.TipoPedidoLgpd }): R<T.PedidoLgpd> // F3, F4 (repetido: mesmo protocolo)
  }
  avisos: {
    listar(e: T.EntradaLista): R<T.ListaAvisos> // A2 (limite até 50)
    marcarLidas(e: { ate_id: number }): R<{ marcadas: number }> // A3
  }
  cartela(): R<T.Cartela> // A4–A8
  cupom: {
    checarChave(e: T.ChecarChaveEntrada): R<T.ChaveConferida, T.ErroChecarChave> // K1–K5 (só a chave)
    url(e: T.TurnstileEntrada): R<T.UrlUpload, 'limite_uploads'> // K7, K10 (o único Turnstile do cupom)
    processar(e: T.ProcessarEntrada): R<T.FotoProcessada, T.ErroProcessar> // K9
    enviar(e: T.EnviarEntrada): R<T.CupomEnviado, T.ErroEnviar> // K13
    ver(e: T.VerCupomEntrada): R<T.CupomHistorico, 'cupom_nao_encontrado'> // K6 (carga do reenvio), H2
    reenviar(e: T.ReenviarEntrada): R<T.CupomEnviado, T.ErroReenviar> // K6
  }
  premios: ServicosPublicos['premios'] & {
    listarLogado(): R<T.PremioParticipante[]> // P1 ("premios listar" com sessão)
    criar(e: T.PremioCriarEntrada): R<T.PremioCriado, 'idem_reutilizado'> // G5 (nasce inativo; idem, P-130)
    editar(e: T.PremioEditarEntrada): R<{ id: number }, 'premio_com_resgate' | 'premio_indisponivel'> // G6
    ativar(e: { id: number }): R<T.PremioAtivo, 'premio_indisponivel'> // G7
    desativar(e: { id: number }): R<T.PremioAtivo, 'premio_indisponivel'> // G7
    apagar(e: { id: number }): R<T.PremioApagado, 'premio_com_resgate' | 'premio_indisponivel'> // G9
  }
  endereco: {
    cep(e: { cep: string }): R<T.EnderecoCep, 'cep_nao_encontrado' | 'cep_indisponivel'> // P3
  }
  resgate: {
    pedir(e: T.ResgatePedirEntrada): R<T.ResgateConfirmado, T.ErroResgate> // P4–P6 (senha + Turnstile)
  }
  historico: {
    cupons(e: T.EntradaLista): R<T.Pagina<T.CupomHistorico>> // H2, H3
    resgates(e: T.EntradaLista): R<T.Pagina<T.ResgateHistorico>> // H4
  }
  admin: {
    entrar(e: T.AdminEntrarEntrada): R<T.AdminProximoPasso, 'credenciais_invalidas' | 'acesso_bloqueado'> // Q1 (Turnstile; resposta única)
    entrarTotp(e: { totp: string }): R<T.SessaoEquipe, 'totp_incorreto'> // Q2
    mfaIniciar(): R<T.MfaIniciado, 'fator_ja_cadastrado' | 'convite_invalido'> // Q3
    mfaConfirmar(e: T.MfaConfirmarEntrada): R<{ mfa_ativo: true }, T.ErroMfa> // Q3
    ativar(e: T.AdminAtivarEntrada): R<{ proximo: 'cadastrar_totp' }, T.ErroAtivar> // Q4 (sem Turnstile)
    eu(): R<T.EuEquipe> // Q6 (sem papel na equipe: sem_permissao)
    painel(): R<T.PainelGestao> // D1, D5–D7
    usuarios(e: T.EntradaLista): R<T.Pagina<T.UsuarioEquipe>> // X1
    convidar(e: T.ConvidarEntrada): R<T.Convite, T.ErroConvidar> // X2
    papel(e: T.PapelEntrada): R<{ papeis: T.Papel[] }, T.ErroPapel> // X3
    lgpdListar(e: T.EntradaLista): R<T.Pagina<T.PedidoLgpdItem>> // W1
  }
  moderacao: {
    fila(): R<T.FilaModeracao> // M1, Q6
    proximo(e: { sinal?: T.CodigoSinal }): R<T.Reserva, T.ErroProximo> // M2, M13
    abrir(e: T.AbrirEntrada): R<T.Reserva, T.ErroAbrir> // M3
    ver(e: { id: number }): R<T.CupomModeracao, T.ErroVer> // M4, M6–M8
    foto(e: T.FotoEntrada): R<T.FotoUrl, T.ErroFoto> // M5
    motivos(): R<T.MotivoReprovacao[]> // M11
    decidir(e: T.DecidirEntrada): R<T.Decisao, T.ErroDecidir> // M9–M12
    ficha(e: T.FichaEntrada): R<T.FichaParticipante, T.ErroFicha> // M16
  }
  logistica: {
    listar(e: T.LogisticaListarEntrada): R<T.Pagina<T.ResgateLogistica>> // L1
    ver(e: T.LogisticaVerEntrada): R<T.ResgateDespacho, 'resgate_nao_encontrado'> // L2
    conferir(e: { id: number }): R<T.ResgateConferido, T.ErroConferir> // L3
    avancar(e: T.AvancarEntrada): R<T.ResgateAvancado, T.ErroAvancar> // L4
    cancelar(e: T.CancelarEntrada): R<T.ResgateCancelado, T.ErroCancelar> // L5
  }
  estoque: {
    listar(): R<T.ItemEstoque[]> // T1, G4
    repor(e: T.ReporEntrada): R<T.Reposicao, 'quantidade_invalida' | 'premio_indisponivel' | 'idem_reutilizado'> // T2 (idem, P-130)
    ajustar(e: T.AjustarEntrada): R<T.EstoqueAtualizado, T.ErroAjustar> // G8
  }
  produtos: {
    listar(): R<T.ProdutoEquipe[]> // G1
    pontos(e: { sku: string; pontos: number }): R<T.PontosAlterados, 'sku_inexistente' | 'pontos_invalidos'> // G2
    historico(e: { sku: string }): R<T.HistoricoPontos[]> // G2 (L24)
    ativar(e: { sku: string }): R<T.ProdutoAtivo, 'sku_inexistente'> // G3
    desativar(e: { sku: string }): R<T.ProdutoAtivo, 'sku_inexistente'> // G3
  }
  auditoria: {
    listar(e: T.PeriodoEntrada): R<T.Pagina<T.EventoAuditoria>> // U1
    alertas(e: T.AlertasEntrada): R<T.Pagina<T.AlertaGestao>> // U2 ("auditoria listar" com alertas: true)
  }
  alerta: {
    visto(e: { id: number }): R<T.AlertaVisto, T.ErroAlertaVisto> // U3 (outra pessoa da gestão)
  }
  participante: {
    sinalizar(e: T.SinalizarEntrada): R<T.ContaSinalizada, T.ErroSinalizar> // U4 (gestão)
  }
}
```

**Todos os serviços existem** (conferidos contra o código em 28/10, contrato v1.6, com as entregas do Dia 6). Os tipos acima são os das saídas reais.

**Total: 70 métodos**, cobrindo os 64 serviços do contrato (entrou o `cupom.ver`). Cinco serviços viraram dois ou três métodos porque têm entradas e saídas diferentes:

| Serviço do contrato | Métodos |
|---|---|
| `premios listar` (público e logado) | `premios.listar` (público, S2) · `premios.listarLogado` (P1, com `disponivel`) |
| `conta perfil` (leitura e escrita) | `conta.perfil` · `conta.alterarMarketing` · `conta.aceitarTermos` |
| `admin entrar` (duas etapas) | `admin.entrar` (senha) · `admin.entrarTotp` (código) |
| `admin mfa` (`iniciar` e `confirmar`) | `admin.mfaIniciar` · `admin.mfaConfirmar` |
| `auditoria listar` (com e sem `alertas`) | `auditoria.listar` (U1) · `auditoria.alertas` (U2, traz `visto`) |

Os demais seguem o nome do contrato em *camelCase*: `conta reenviar-codigo` → `conta.reenviarCodigo`, `conta redefinir-senha` → `conta.redefinirSenha`, `conta pedir-lgpd` → `conta.pedirLgpd`, `cupom checar-chave` → `cupom.checarChave`, `cupom ver` → `cupom.ver`, `cupom reenviar` → `cupom.reenviar`, `avisos marcar-lidas` → `avisos.marcarLidas`, `admin ativar` → `admin.ativar`, `admin lgpd listar` → `admin.lgpdListar`, `moderacao ficha` → `moderacao.ficha`, `alerta visto` → `alerta.visto`, `participante sinalizar` → `participante.sinalizar`.

### 5.4 Fábrica: `lib/servicos/index.ts`, `tratar.ts`, `constantes.ts` e `borda.ts`

```ts
// lib/servicos/index.ts — ÚNICO arquivo que a integração reescreve (junto com borda.ts)
import 'server-only'
import type { Servicos, ServicosPublicos } from '@/lib/servicos/porta'
import { criarServicosMock, servicosPublicosMock } from '@/lib/servicos/mock'

/** Para Server Components dinâmicos e Server Actions. Na integração, lê cookies() e headers() aqui dentro. */
export function servicos(): Promise<Servicos> {
  barrarMockEmProducao()
  return Promise.resolve(criarServicosMock())
}

/** Para páginas estáticas (build e ISR). Nunca lê cookies() nem headers(). */
export function servicosPublicos(): ServicosPublicos {
  barrarMockEmProducao()
  return servicosPublicosMock
}

function barrarMockEmProducao(): void {
  if (process.env.VERCEL_ENV === 'production') throw new Error('mock_em_producao')
}
```

```ts
// lib/servicos/tratar.ts — erros de sessão em Server Components
import 'server-only'
import { redirect } from 'next/navigation'
import type { CodigoErro, Resultado } from '@/lib/servicos/tipos'

const SESSAO_APP = new Set<CodigoErro>(['nao_autenticado', 'sessao_encerrada'])
const SESSAO_ADMIN = new Set<CodigoErro>(['nao_autenticado', 'sessao_encerrada', 'sessao_equipe_expirada', 'mfa_obrigatorio'])

/** Erro de sessão vira redirecionamento; qualquer outro (inclusive sem_permissao) volta para a tela tratar. */
export function exigirSessao<T, E extends CodigoErro>(r: Resultado<T, E>, area: 'app' | 'admin'): Resultado<T, E> {
  if (!r.ok) {
    if (area === 'app' && SESSAO_APP.has(r.erro)) redirect('/entrar')
    if (area === 'admin' && SESSAO_ADMIN.has(r.erro)) redirect('/admin/entrar')
  }
  return r
}
```

```ts
// lib/servicos/constantes.ts — pode ser importado pelo cliente (sem 'server-only')
/** Cookie SEM dado (valor "1"), criado pelo servidor e legível pelo JS, só para o menu do site estático (S6). */
export const COOKIE_MARCADOR = 'baly_marcador' // nome a confirmar na integração
```

```ts
// proxy.ts — só redireciona por conveniência; quem autoriza é o serviço
import type { NextRequest } from 'next/server'
import { tratarBorda } from '@/lib/servicos/borda'

export function proxy(request: NextRequest) {
  return tratarBorda(request)
}

export const config = { matcher: ['/app/:path*', '/admin/:path*'] }
```

- `lib/servicos/borda.ts` (mock): sem o cookie da sessão simulada, redireciona `/app/*` para `/entrar` e `/admin/*` para `/admin/entrar`, **deixando passar** `/admin/entrar`, `/admin/mfa` e `/admin/convite`. Na integração, nós reescrevemos este arquivo para renovar a sessão.
- **DEVE** deduplicar leituras repetidas na mesma requisição com `cache()` do React, em `lib/dados/` (ex.: o layout do app e a página de prêmios precisam do `conta.resumo`):

```ts
// lib/dados/participante.ts
import 'server-only'
import { cache } from 'react'
import { servicos } from '@/lib/servicos'

export const lerResumo = cache(async () => (await servicos()).conta.resumo())
```

### 5.5 O mock

**Regras:**
- **DEVE** implementar **todos** os 70 métodos, com `satisfies Servicos`, dados sintéticos (e-mails `@teste.local`, nomes genéricos, CPFs gerados com dígito verificador e já mascarados nas saídas, protocolos nos formatos `C-123`, `BALY-2026-000123` e `LGPD-000123`) e latência de `MOCK_LATENCIA_MS`.
- **DEVE** cobrir os estados do contrato: vazio, cheio, cada erro listado na coluna "Erros" (pelos gatilhos abaixo).
- **DEVE** manter o estado em memória num objeto em `globalThis` (sobrevive ao recarregamento do servidor de desenvolvimento). Isso só é aceitável no mock.
- **DEVE** simular a sessão com um cookie `HttpOnly` próprio do mock (ex.: `baly_mock_sessao` com o id da persona) e o `COOKIE_MARCADOR`, gravados e apagados **só dentro de `lib/servicos/mock/`**.
- **NÃO DEVE** usar foto, CPF, e-mail ou cupom reais. Nenhuma imagem de cupom fiscal de verdade no repositório.
- A `url_upload` do mock aponta para `/api/mock/upload/<foto_id>`, um Route Handler que aceita `PUT` de `image/jpeg` até `max_bytes`, guarda em memória **só** o tamanho e se os 3 primeiros bytes são `FF D8 FF` (JPEG), e descarta os bytes. O `cupom.processar` do mock decide por esses dois dados.
- A URL do `moderacao.foto` do mock aponta para `/api/mock/foto/<foto_id>`, que serve uma imagem **sintética** feita por vocês (pode ter o QR de uma chave de teste, para exercitar a ajuda visual do M5).

```ts
// lib/servicos/mock/util.ts
import 'server-only'
import type { CodigoErro, Falha, Ok, Vazio } from '@/lib/servicos/tipos'

export const VAZIO: Vazio = {}

export function ok<T>(dados: T): Ok<T> {
  return { ok: true, dados }
}

export function falha<E extends CodigoErro>(erro: E, extra: Pick<Falha, 'campos' | 'aguarde_s'> = {}): Falha<E> {
  return { ok: false, erro, ...extra }
}

export function esperar(): Promise<void> {
  const ms = Number(process.env.MOCK_LATENCIA_MS ?? '300')
  return new Promise((resolve) => setTimeout(resolve, ms))
}
```

```ts
// lib/servicos/mock/conta.ts (trecho)
import 'server-only'
import { cookies } from 'next/headers'
import { COOKIE_MARCADOR } from '@/lib/servicos/constantes'
import type { Servicos } from '@/lib/servicos/porta'
import { COOKIE_SESSAO_MOCK, PERSONAS } from '@/lib/servicos/mock/dados'
import { esperar, falha, ok, VAZIO } from '@/lib/servicos/mock/util'

export const contaMock: Servicos['conta'] = {
  async entrar({ email, senha, turnstile }) {
    await esperar()
    if (turnstile === '') return falha('captcha_invalido')
    if (email === 'bloqueado@teste.local') return falha('acesso_bloqueado', { aguarde_s: 900 })
    const persona = PERSONAS.find((p) => p.email === email && p.tipo === 'participante')
    if (persona === undefined || senha === 'errada123') return falha('credenciais_invalidas')
    const jar = await cookies()
    const seguro = process.env.NODE_ENV === 'production'
    jar.set(COOKIE_SESSAO_MOCK, persona.id, { httpOnly: true, sameSite: 'lax', secure: seguro, path: '/' })
    jar.set(COOKIE_MARCADOR, '1', { httpOnly: false, sameSite: 'lax', secure: seguro, path: '/' })
    return ok(VAZIO)
  },
  // ... os outros 11 métodos de conta
}
```

```ts
// lib/servicos/mock/index.ts (forma)
import 'server-only'
import type { Servicos, ServicosPublicos } from '@/lib/servicos/porta'
// ... imports de cada área

export const servicosPublicosMock: ServicosPublicos = { catalogo, regras, premios: { listar: listarPremios } }

export function criarServicosMock(): Servicos {
  return {
    ...servicosPublicosMock,
    premios: { ...servicosPublicosMock.premios, ...premiosEquipeMock },
    conta: contaMock,
    avisos: avisosMock,
    cartela: cartelaMock,
    cupom: cupomMock,
    endereco: enderecoMock,
    resgate: resgateMock,
    historico: historicoMock,
    admin: adminMock,
    moderacao: moderacaoMock,
    logistica: logisticaMock,
    estoque: estoqueMock,
    produtos: produtosMock,
    auditoria: auditoriaMock,
    alerta: alertaMock,
    participante: participanteMock,
  } satisfies Servicos
}
```

**Gatilhos do mock** (documente a tabela final no PR; os testes E2E usam estes valores):

| Serviço | Entrada | Resultado |
|---|---|---|
| `conta.criar`, `conta.entrar`, `conta.reenviarCodigo`, `conta.recuperar`, `admin.entrar`, `cupom.url`, `resgate.pedir` | `turnstile` vazio | `captcha_invalido` |
| `conta.criar` | CPF sintético "impedido" (válido, escolhido por vocês e documentado em `mock/dados.ts`) | `cpf_impedido` |
| `conta.entrar` | `participante@teste.local` + senha com letras e números | ok: persona com saldo, cupons em todos os status (um reprovado por foto ilegível, com `pode_reenviar`) e resgates em todos os estados |
| `conta.entrar` | `novo@teste.local` | ok: persona sem nada (todos os estados vazios), sem celular |
| `conta.entrar` | `restrita@teste.local` | ok: persona com saldo cuja conta está restrita (o resgate devolve `conta_restrita`) |
| `conta.entrar` | `bloqueado@teste.local` | `acesso_bloqueado` com `aguarde_s` 900 |
| `conta.entrar` | senha `errada123` | `credenciais_invalidas` |
| `conta.redefinirSenha` | senha sem número | `entrada_invalida` com `campos.senha: 'senha_fraca'` |
| `conta.confirmar` | `0000000000` · `1111111111` · `2222222222` · `9999999999` · outro | `codigo_incorreto` · `codigo_expirado` · `codigo_invalidado` · `cadastro_nao_concluido` · ok |
| `conta.reenviarCodigo` | antes de `reenviar_em` | `aguarde_reenvio` com `aguarde_s` |
| `conta.pedirLgpd` | segundo pedido do mesmo tipo com outro pendente | ok com o **mesmo** `protocolo` |
| `cupom.checarChave` | chave válida com cNF (posições 36–43) `00000001` | `chave_ja_usada` |
| `cupom.checarChave` | mês da chave fora de `compras_inicio` a `compras_fim` | `chave_fora_periodo` |
| (sem serviço) `lerChaveDoQr`, no aparelho | QR v2 ou v3 com ambiente 2 · texto que não é URL de NFC-e | `qr_homologacao` · `qr_nao_reconhecido` (não passa pelo mock: é código local, §A.3) |
| `cupom.url` | 21ª URL na mesma hora | `limite_uploads` |
| `cupom.processar` | `foto_id` sem PUT · PUT que não é JPEG · PUT acima de `max_bytes` · o mesmo `foto_id` de novo · `foto_id` emitido há mais de 5 min · `foto_id` desconhecido | `foto_corrompida` · `foto_tipo_invalido` · `foto_grande` · `foto_ja_processada` · `upload_expirado` · `foto_invalida` |
| `cupom.ver` | protocolo do cupom reprovado por foto ilegível · `C-404` | ok (itens e pontos do primeiro envio) · `cupom_nao_encontrado` |
| `cupom.enviar` | 6º envio do dia da persona (reenvios contam) | `limite_diario` |
| `cupom.reenviar` | protocolo do cupom reprovado por foto ilegível · o mesmo `foto_id` do primeiro envio · cupom reprovado por "itens não conferem" · `C-404` | ok · `reenvio_mesma_foto` · `reenvio_nao_permitido` · `cupom_nao_encontrado` |
| `endereco.cep` | `00000000` · `99999999` · `123` · outro | `cep_nao_encontrado` · `cep_indisponivel` · `entrada_invalida` com `campos.cep: 'cep_invalido'` · endereço fictício |
| `resgate.pedir` | senha `errada123` · prêmio esgotado · persona `restrita@` | `senha_incorreta` · `esgotado` · `conta_restrita` |
| `admin.entrar` | `auditor@`, `logistica@`, `gestao@`, `gestao2@`, `leitura@`, `multipapel@teste.local` | `{ proximo: 'totp' }` |
| `admin.entrar` | `semtotp@teste.local` · `participante@teste.local` ou desconhecido | `{ proximo: 'cadastrar_totp' }` · `credenciais_invalidas` (resposta única) |
| `admin.entrarTotp`, `admin.mfaConfirmar` | `123456` · `000000` · `12345` (5 dígitos) | ok · `totp_incorreto` · `entrada_invalida` com `campos.totp` (ou `campos.codigo`): `'totp_incorreto'` |
| `admin.entrarTotp` | 11ª tentativa na mesma hora (certa ou errada) | `limite_excedido` com `aguarde_s` |
| `admin.mfaConfirmar` | persona que já tem fator verificado · `fator_id` diferente do devolvido pelo `mfaIniciar` | `fator_ja_cadastrado` · `totp_incorreto` |
| `admin.mfaIniciar`, `admin.mfaConfirmar` | persona `convite-vencido@teste.local` (entrou com a senha, mas o convite venceu) | `convite_invalido` |
| `admin.eu` | persona `semtotp@teste.local` (sessão `aal1`) | ok com `telas: []` e `mfa_ativo: false` |
| `admin.ativar` | código `0000000000` · e-mail `convite-vencido@teste.local` · senha sem número | `codigo_incorreto` · `convite_invalido` · `entrada_invalida` com `campos.senha: 'senha_fraca'` |
| `admin.convidar` | e-mail já da equipe · CPF da persona participante · e-mail da persona participante com outro CPF | `ja_na_equipe` · `cpf_participante` · `email_indisponivel` |
| `admin.papel` | o próprio `usuario_id` | `proprio_papel` |
| `moderacao.proximo` | sinal sem cupons · já com uma reserva aberta | `fila_vazia` · `reserva_ativa` |
| `moderacao.abrir` | protocolo `C-404` · motivo com menos de 10 caracteres | `cupom_nao_encontrado` · `entrada_invalida` com `campos.motivo: 'motivo_obrigatorio'` |
| `moderacao.ver`, `moderacao.foto`, `moderacao.decidir` | id `404` · cupom de uma persona ligada ao auditor | `cupom_nao_encontrado` · `conflito_interesse` |
| `moderacao.foto`, `moderacao.ficha` | cupom que outro auditor acabou de decidir | `cupom_ja_decidido` |
| `moderacao.foto` | `foto_id` que não está em `fotos` | `entrada_invalida` |
| `moderacao.decidir` | antes de pedir a foto · aprovar com `pagina.obrigatoria` sem `confere` · cupom com o sinal `conta_sinalizada` · correção que zera | `foto_nao_vista` · `pagina_pendente` · `conta_nao_aprovavel` · `correcao_zera` |
| `moderacao.ficha` | protocolo de cupom que não é a reserva do auditor | `reserva_expirada` |
| `logistica.ver` | 121ª leitura de endereço na hora | `limite_excedido` com `aguarde_s` |
| `logistica.conferir`, `logistica.avancar` | resgate de conta sinalizada · de conta bloqueada | `conta_sinalizada` · `conta_restrita` |
| `logistica.conferir` | resgate fora de `solicitado` | `resgate_fora_de_conferencia` |
| `premios.apagar`, `premios.editar` (mudando `faixa_pontos`) | prêmio que já teve resgate | `premio_com_resgate` |
| `estoque.ajustar` | `estoque_total` abaixo do `reservado` | `estoque_abaixo_reservado` |
| `estoque.repor`, `premios.criar` | o mesmo `idem` com os mesmos dados · o mesmo `idem` com outros dados | ok com `repetido: true` (sem somar nem criar de novo) · `idem_reutilizado` |
| `participante.sinalizar` | protocolo de conta já sinalizada | ok com `novo: false` |
| `alerta.visto` | alerta criado pela própria pessoa | `alerta_proprio` |
| Qualquer serviço do painel | papel sem a tela | `sem_permissao` |

### 5.6 Server Actions

```ts
// lib/acoes/formulario.ts — SEM 'use server' (tudo que um arquivo 'use server' exporta vira endpoint público)
export function campo(fd: FormData, nome: string): string {
  const v = fd.get(nome)
  return typeof v === 'string' ? v : ''
}

export function marcado(fd: FormData, nome: string): boolean {
  return fd.get(nome) === 'on'
}

export function soDigitos(v: string): string {
  return v.replace(/\D/g, '')
}

/** Argumento simples de Server Action: chega do cliente e não é confiável. */
export function texto(v: unknown): string {
  return typeof v === 'string' ? v : ''
}
```

```ts
// lib/acoes/conta.ts
'use server'

import { servicos } from '@/lib/servicos'
import { campo, marcado, soDigitos } from '@/lib/acoes/formulario'
import type { ContaCriarEntrada } from '@/lib/servicos/tipos'
import { dataBrParaDia } from '@/lib/validacao/datas'

export async function criarContaAcao(fd: FormData) {
  const s = await servicos()
  // Entrada montada campo a campo. O serviço valida tudo de novo.
  const entrada: ContaCriarEntrada = {
    nome: campo(fd, 'nome').trim(),
    cpf: soDigitos(campo(fd, 'cpf')),
    nascimento: dataBrParaDia(campo(fd, 'nascimento')) ?? '', // vazio: o serviço devolve nascimento_invalido
    email: campo(fd, 'email').trim(),
    senha: campo(fd, 'senha'),
    aceite_termos: marcado(fd, 'aceite_termos'),
    marketing: marcado(fd, 'marketing'),
    turnstile: campo(fd, 'cf-turnstile-response'),
  }
  const celular = soDigitos(campo(fd, 'celular'))
  if (celular !== '') entrada.celular = celular // opcional: vazio não é enviado
  return s.conta.criar(entrada)
}

export async function entrarAcao(fd: FormData) {
  const s = await servicos()
  return s.conta.entrar({
    email: campo(fd, 'email').trim(),
    senha: campo(fd, 'senha'),
    turnstile: campo(fd, 'cf-turnstile-response'),
  })
}

export async function sairAcao() {
  const s = await servicos()
  return s.conta.sair()
}
```

```tsx
// components/app/FormEntrar.tsx (forma; o visual vem do design)
'use client'

import { useRef, useState, useTransition, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { entrarAcao } from '@/lib/acoes/conta'
import { mensagem } from '@/lib/mensagens'
import { Turnstile, type TurnstileControle } from '@/components/seguranca/Turnstile'

export function FormEntrar() {
  const router = useRouter()
  const turnstile = useRef<TurnstileControle>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [pendente, iniciar] = useTransition()

  function aoEnviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const fd = new FormData(evento.currentTarget) // inclui cf-turnstile-response
    iniciar(async () => {
      try {
        const r = await entrarAcao(fd)
        if (r.ok) {
          router.replace('/app') // destino fixo: nunca de um parâmetro da URL
          return
        }
        setErro(mensagem(r.erro, { s: r.aguarde_s }))
      } catch {
        setErro(mensagem('erro_interno'))
      } finally {
        turnstile.current?.reiniciar() // token de uso único
      }
    })
  }

  return (
    <form onSubmit={aoEnviar} noValidate>
      {/* campos com <label>, autocomplete="email" e "current-password" */}
      <Turnstile acao="entrar" ref={turnstile} />
      <button type="submit" disabled={pendente}>Entrar</button>
      <p role="alert">{erro}</p>
    </form>
  )
}
```

- Use `onSubmit` + `useTransition` (como acima) em vez de `<form action={…}>`: o `action` do React 19 limpa os campos depois do envio, e o participante perderia o que digitou.
- Ações sem formulário (cupom, moderação, sino) recebem argumentos simples e montam a entrada do mesmo jeito. O token do Turnstile, quando não há formulário, vem do `aoMudar` do componente (§A.4):

```ts
// lib/acoes/cupom.ts
'use server'

import { revalidatePath } from 'next/cache'
import { servicos } from '@/lib/servicos'
import { texto } from '@/lib/acoes/formulario'
import type { EnviarEntrada, ReenviarEntrada } from '@/lib/servicos/tipos'

/** Só a chave (digitada ou extraída do QR no aparelho por lerChaveDoQr). Nunca receba o texto do QR aqui. */
export async function checarChaveAcao(chave: unknown) {
  const s = await servicos()
  return s.cupom.checarChave({ chave: texto(chave) })
}

/** `cupom url`: o único Turnstile do cupom (um token novo por chamada). */
export async function urlFotoAcao(turnstile: unknown) {
  const s = await servicos()
  return s.cupom.url({ turnstile: texto(turnstile) })
}

/** `cupom processar`: só o foto_id. */
export async function processarFotoAcao(fotoId: unknown) {
  const s = await servicos()
  return s.cupom.processar({ foto_id: texto(fotoId) })
}

export async function enviarCupomAcao(e: EnviarEntrada) {
  const s = await servicos()
  const r = await s.cupom.enviar({ chave: e.chave, fotos: e.fotos, itens: e.itens, idem: e.idem })
  if (r.ok) revalidatePath('/app', 'layout') // saldo "em análise" do cabeçalho
  return r
}

export async function reenviarCupomAcao(e: ReenviarEntrada) {
  const s = await servicos()
  const r = await s.cupom.reenviar({ protocolo: e.protocolo, fotos: e.fotos, idem: e.idem })
  if (r.ok) revalidatePath('/app', 'layout')
  return r
}
```

### 5.7 Erros e mensagens: `lib/mensagens.ts`

Textos do contrato (§1.3), copiados palavra por palavra. "(novo)" = texto ainda não aprovado. Na integração, os textos do contrato passam a vir de `@baly/core`; os rótulos só do front continuam aqui.

```ts
// lib/mensagens.ts
import type { NivelRisco } from '@/lib/moderacao/risco'
import type { ConferenciaQr } from '@/lib/qr/conferirQr'
import type {
  CodigoErro,
  CodigoSinal,
  EstadoEstoque,
  LigacaoConta,
  MotivoAjusteEstoque,
  Papel,
  ResultadoPagina,
  SituacaoConta,
  SituacaoEquipe,
  StatusCupom,
  StatusPedidoLgpd,
  StatusResgate,
  TipoPedidoLgpd,
} from '@/lib/servicos/tipos'

const LIMITE_HORA = 'Limite por hora atingido. Tente de novo mais tarde.'
const CHAVE_INVALIDA = 'Chave inválida: confira os números.'
const FORA_PERIODO = 'Cupom fora do período da campanha.'
const FOTO_DE_NOVO = 'Envie a foto de novo.'

export const mensagens = {
  // comuns
  nao_autenticado: 'Entre na sua conta para continuar.',
  sessao_encerrada: 'Sua sessão terminou. Entre de novo.',
  sessao_equipe_expirada: 'Sessão do painel expirada. Entre de novo com senha e código.',
  mfa_obrigatorio: 'Digite o código do aplicativo autenticador.',
  sem_permissao: 'Seu acesso não permite esta ação.',
  entrada_invalida: 'Confira os campos destacados.', // (novo) o texto de cada campo vem do código em `campos`
  captcha_invalido: 'Aguarde a verificação anti-robô.',
  limite_excedido: 'Muitas tentativas. Tente de novo em alguns minutos.',
  servico_pausado: 'Estamos com instabilidade. Tente de novo em alguns minutos.',
  tente_novamente: 'Tente novamente em instantes.',
  erro_interno: 'Algo deu errado. Tente de novo.',
  // cadastro e conta
  nome_invalido: 'Informe nome e sobrenome.',
  cpf_invalido: 'CPF inválido. Confira os números.',
  nascimento_invalido: 'Data inválida.',
  menor_de_idade: 'A campanha é para maiores de {idade} anos.',
  email_invalido: 'E-mail inválido.',
  celular_invalido: 'Celular inválido.',
  senha_fraca: 'Use 8+ caracteres com letras e números.',
  aceite_obrigatorio: 'Aceite o regulamento e a política de privacidade para continuar.',
  cpf_impedido: 'Este CPF não pode participar da campanha, conforme o regulamento.',
  codigo_incompleto: 'Digite os 10 números do código.',
  codigo_incorreto: 'Código incorreto ou vencido. Confira ou peça um novo.',
  codigo_expirado: 'O código expirou. Peça um novo.',
  codigo_invalidado: 'Muitas tentativas erradas. Peça um novo código.',
  cadastro_expirado: 'Seu cadastro expirou. Comece de novo.',
  cadastro_nao_concluido: 'Não foi possível concluir o cadastro com esses dados. Fale com o suporte.',
  aguarde_reenvio: 'Reenviar em {s}s',
  limite_reenvios: 'Você pediu muitos códigos. Tente de novo mais tarde.',
  credenciais_invalidas: 'E-mail ou senha incorretos.',
  acesso_bloqueado: 'Após 5 tentativas erradas, o acesso fica bloqueado por 15 minutos.',
  conta_restrita: 'Não foi possível concluir. Fale com o suporte.',
  // cupom
  qr_nao_reconhecido: 'Este QR code não é de um cupom fiscal eletrônico. Digite a chave.',
  qr_homologacao: 'Este cupom é de teste e não vale na campanha.',
  chave_formato: 'A chave tem 44 caracteres.',
  chave_dv: 'Dígito verificador inválido: confira os números.',
  chave_uf: CHAVE_INVALIDA,
  chave_cnpj_dv: CHAVE_INVALIDA,
  chave_numero: CHAVE_INVALIDA,
  chave_tpemis: CHAVE_INVALIDA,
  chave_modelo: 'Só valem cupons fiscais eletrônicos (NFC-e).',
  chave_fora_periodo: FORA_PERIODO,
  chave_futura: FORA_PERIODO,
  chave_ja_usada:
    'Cupom já utilizado. Cada cupom vale uma única vez. A tentativa foi registrada para a equipe antifraude.',
  reenvio_nao_permitido: 'Este cupom não pode ser enviado de novo.',
  reenvio_mesma_foto: 'Envie uma foto nova do cupom.',
  limite_uploads: 'Você enviou muitas fotos. Tente de novo mais tarde.',
  foto_tipo_invalido: 'Envie uma imagem (JPG ou PNG).',
  foto_grande: 'A foto ficou grande demais. Tire outra.',
  foto_corrompida: 'Não conseguimos abrir a foto. Tire outra.',
  upload_expirado: FOTO_DE_NOVO,
  foto_ja_processada: FOTO_DE_NOVO,
  foto_invalida: FOTO_DE_NOVO,
  limite_diario: 'Você já enviou {n} cupons hoje. Volte amanhã.',
  itens_invalidos: 'Marque os produtos Baly do cupom.',
  produto_inativo: 'Um produto marcado saiu da campanha. Revise os itens.',
  // prêmios e resgate
  saldo_insuficiente: 'Faltam {n} pontos',
  esgotado: 'Ops, este prêmio acabou de esgotar.',
  premio_indisponivel: 'Este prêmio não está disponível.',
  endereco_incompleto: 'Informe CEP e número.',
  cep_nao_encontrado: 'CEP não encontrado. Preencha o endereço.',
  cep_indisponivel: 'Não conseguimos buscar o CEP agora. Preencha o endereço.',
  cep_invalido: 'CEP inválido: são 8 números.',
  senha_incorreta: 'Senha incorreta.',
  // equipe
  totp_incorreto: 'Código do autenticador incorreto.',
  fator_ja_cadastrado: 'Este autenticador já está cadastrado.',
  convite_invalido: 'Convite inválido ou expirado.',
  ja_na_equipe: 'Esta pessoa já está na equipe.',
  cpf_ja_na_equipe: 'Este CPF já está na equipe.',
  cpf_participante: 'Este CPF já tem conta de participante. Uma conta por pessoa.',
  email_indisponivel: 'Este e-mail já é usado por outra conta.',
  papel_invalido: 'Papel inválido.',
  ultimo_gestor: 'É preciso manter ao menos uma pessoa na gestão.',
  proprio_papel: 'Você não pode mudar o seu próprio papel.',
  // moderação
  fila_vazia: 'Fila zerada! Todos os cupons foram analisados.',
  cupom_nao_encontrado: 'Cupom não encontrado.',
  cupom_ja_decidido: 'Este cupom já foi decidido.',
  reservado_por_outro: 'Outro auditor está com este cupom.',
  reserva_expirada: 'Sua reserva deste cupom expirou.',
  reserva_ativa: 'Você já tem um cupom reservado. Decida ou libere antes de pegar outro.',
  conflito_interesse: 'Você não pode analisar este cupom.',
  motivo_obrigatorio: 'Informe o motivo.',
  foto_nao_vista: 'Abra a foto do cupom antes de decidir.',
  teto_decisoes: LIMITE_HORA,
  pagina_pendente: 'Abra a página oficial da nota e registre "Confere" antes de aprovar.',
  correcao_invalida: 'A correção só pode diminuir quantidades.',
  correcao_zera: 'A correção zera os pontos: reprove o cupom.',
  conta_nao_aprovavel: 'Conta bloqueada ou sinalizada: o cupom não pode ser aprovado.',
  conta_impedida: 'Participante impedido pelo regulamento: reprove o cupom.',
  // logística, estoque e catálogo
  resgate_nao_encontrado: 'Resgate não encontrado.',
  resgate_fora_de_conferencia: 'Este resgate não está aguardando conferência.',
  resgate_em_conferencia: 'Confira o resgate antes de avançar.',
  conta_sinalizada: 'Conta sinalizada: o resgate não pode ser aprovado. Cancele com motivo.', // só equipe (L3)
  resgate_final: 'Concluído',
  rastreio_obrigatorio: 'Informe o código de rastreio para marcar como Enviado.',
  nao_cancelavel: 'Este resgate não pode mais ser cancelado.',
  quantidade_invalida: 'Quantidade inválida.',
  estoque_abaixo_reservado: 'O estoque não pode ficar abaixo do que já foi reservado.',
  sku_inexistente: 'Produto não encontrado.',
  pontos_invalidos: 'Pontos devem ficar entre 1 e 1.000.',
  premio_com_resgate: 'Prêmio com resgate: só é possível desativar.',
  idem_reutilizado: 'Este pedido já foi feito com outros dados. Atualize a tela e tente de novo.', // (novo) P-130
  // gestão
  alerta_nao_encontrado: 'Alerta não encontrado.',
  alerta_proprio: 'Este alerta precisa ser visto por outra pessoa da gestão.',
  parametro_desconhecido: 'Parâmetro desconhecido.',
  parametro_so_migracao: 'Este parâmetro só muda por migração durante a semana.',
} satisfies Record<CodigoErro, string>

export const textosOk = {
  ok_conta_criada: 'Conta criada! Bem-vindo, {nome}.',
  ok_selos_novos: '+{n} selos confirmados na sua cartela!',
  ok_saiu: 'Você saiu da sua conta.',
  ok_marketing_on: 'Consentimento registrado com data e hora.',
  ok_marketing_off: 'Pronto, você não receberá mais novidades.',
  ok_cupom_aprovado: '{protocolo} aprovado · {n} pontos creditados',
  ok_cupom_reprovado: '{protocolo} reprovado · participante notificado',
  ok_cupom_corrigido: '{protocolo} corrigido · {n} pontos creditados', // aprovado (DECISOES §4.6)
  ok_cupom_liberado: '{protocolo} devolvido à fila', // aprovado (DECISOES §4.6)
  ok_cupom_adiado: '{protocolo} adiado por 60 minutos', // (novo)
  ok_resgate_avancou: '{protocolo}: {status}',
  ok_resgate_cancelado: '{protocolo}: Cancelado · {n} pontos devolvidos', // (novo)
  ok_reposto: '+{n} unidades de {modelo}.',
  ok_senha_redefinida: 'Senha alterada. Entre com a nova senha.', // (novo)
  ok_pedido_lgpd: 'Pedido registrado. Atendemos até {data}.',
  ok_sinalizada: 'Conta sinalizada: ela não pode resgatar.',
  ok_alerta_visto: 'Alerta marcado como visto.', // (novo)
  ok_chave_copiada: 'Chave copiada.', // (novo)
} as const

/** Sinais do cupom (só equipe; o `mensagens.sinais` do contrato). */
export const textosSinal = {
  muitos_itens: '{n} unidades no cupom.',
  pontos_altos: 'Cupom de {n} pontos.',
  foto_repetida: 'Foto igual à de outro cupom ({protocolo}).',
  chave_ja_tentada: 'Chave já tentada por outra conta.',
  conta_nova: 'Conta criada há menos de 3 dias.',
  mesma_loja_repetida: '{n} notas da mesma loja hoje nesta conta.',
  aparelho_compartilhado: 'Aparelho usado por outras {n} contas.',
  conta_sinalizada: 'Conta sinalizada.',
} satisfies Record<CodigoSinal, string>

/** Nome curto do sinal, para a contagem e o filtro da fila (novo). */
export const rotuloSinal = {
  muitos_itens: 'Muitos itens',
  pontos_altos: 'Pontos altos',
  foto_repetida: 'Foto repetida',
  chave_ja_tentada: 'Chave já tentada',
  conta_nova: 'Conta nova',
  mesma_loja_repetida: 'Mesma loja repetida',
  aparelho_compartilhado: 'Aparelho compartilhado',
  conta_sinalizada: 'Conta sinalizada',
} satisfies Record<CodigoSinal, string>

// ── Rótulos de estado (contrato §1.3) ──────────────────────────────────────────────────────────────────────────
export const rotuloStatusCupom = {
  em_analise: 'Em análise',
  aprovado: 'Aprovado',
  reprovado: 'Reprovado',
  estornado: 'Estornado', // (novo)
} satisfies Record<StatusCupom, string>
export const ROTULO_APROVADO_COM_CORRECAO = 'Aprovado com correção' // (novo) quando `corrigido`

/** A equipe vê estes rótulos; o participante também, menos em `solicitado` (linha do tempo abaixo). */
export const rotuloStatusResgate = {
  solicitado: 'Solicitado',
  aprovado: 'Aprovado',
  separado: 'Separado',
  enviado: 'Enviado',
  entregue: 'Entregue',
  cancelado: 'Cancelado', // (novo)
} satisfies Record<StatusResgate, string>
export const SOLICITADO_PARTICIPANTE = 'Solicitado ✓ · Aprovado em andamento'
export const CANCELADO_PARTICIPANTE = 'Cancelado · pontos devolvidos' // (novo) sem o motivo interno

export const rotuloEstoque = {
  disponivel: 'Disponível',
  ultimas_unidades: 'Últimas unidades',
  esgotado: 'Esgotado',
} satisfies Record<EstadoEstoque, string>

export const rotuloRisco = { baixo: 'Risco baixo', medio: 'Risco médio', alto: 'Risco alto' } satisfies Record<NivelRisco, string>

export const rotuloPagina = { confere: 'Confere', diverge: 'Diverge', nao_consegui: 'Não consegui' } satisfies Record<
  ResultadoPagina,
  string
>
export const PAGINA_SEM_ENDERECO = 'Use o endereço de consulta impresso no cupom.'

export const rotuloQr = {
  confere: 'QR confere com a chave',
  outra_nota: 'QR de outra nota',
  nao_lido: 'QR não lido',
} satisfies Record<ConferenciaQr, string>

export const AVISO_MOTIVO_LIVRE = 'Não escreva dados pessoais no motivo.'
export const FILA_VAZIA_COM_FILTRO = 'Nenhum cupom com este sinal na fila.'

export const rotuloSituacao = { ativo: 'Ativa', sinalizado: 'Sinalizada', bloqueado: 'Bloqueada' } satisfies Record<
  SituacaoConta,
  string
>
export const rotuloLigacao = { aparelho: 'Mesmo aparelho', endereco: 'Mesmo endereço' } satisfies Record<LigacaoConta, string>
export const rotuloPapel = { auditor: 'Auditor', logistica: 'Logística', gestao: 'Gestão', leitura: 'Leitura' } satisfies Record<
  Papel,
  string
>
export const rotuloSituacaoEquipe = {
  convidado: 'Convite pendente', // (novo)
  ativo: 'Ativo', // (novo)
  revogado: 'Sem acesso', // (novo)
} satisfies Record<SituacaoEquipe, string>
export const rotuloMotivoAjuste = {
  avaria: 'Avaria', // (novo)
  contagem: 'Contagem', // (novo)
  devolucao_fornecedor: 'Devolução ao fornecedor', // (novo)
  correcao: 'Correção', // (novo)
} satisfies Record<MotivoAjusteEstoque, string>
export const rotuloTipoLgpd = { acesso: 'Cópia dos dados', exclusao: 'Exclusão da conta' } satisfies Record<TipoPedidoLgpd, string> // (novo)
export const rotuloStatusLgpd = { pendente: 'Pendente', executado: 'Atendido' } satisfies Record<StatusPedidoLgpd, string> // (novo)

// ── Funções ────────────────────────────────────────────────────────────────────────────────────────────────────
type Params = Record<string, string | number | boolean | null | undefined>

/** Troca {chave} pelo parâmetro; parâmetro ausente some sem deixar espaço duplo. */
function preencher(texto: string, params: Params): string {
  return texto.replace(/\{(\w+)\}/g, (_: string, chave: string) => String(params[chave] ?? '')).replace(/ {2,}/g, ' ')
}

export function mensagem(codigo: CodigoErro, params: Params = {}): string {
  return preencher(mensagens[codigo], params)
}

export function textoOk(chave: keyof typeof textosOk, params: Params = {}): string {
  return preencher(textosOk[chave], params)
}

export function ehCodigoErro(valor: string): valor is CodigoErro {
  return Object.hasOwn(mensagens, valor)
}

export function ehCodigoSinal(valor: string): valor is CodigoSinal {
  return Object.hasOwn(textosSinal, valor)
}

/** Código desconhecido (servidor mais novo que a tela) vira um texto genérico, sem quebrar. */
export function textoSinal(codigo: string, params: Params = {}): string {
  return ehCodigoSinal(codigo) ? preencher(textosSinal[codigo], params) : `Sinal: ${codigo}`
}
```

**De onde vêm os parâmetros:** `{idade}` = `regras.idade_minima`; `{n}` de `limite_diario` = `regras.max_cupons_dia`; `{s}` = `aguarde_s` ou a contagem até `reenviar_em`; `{n}` de `saldo_insuficiente` = faixa do prêmio − `disponivel`; `{nome}` = `primeiro_nome`; `{data}` de `ok_pedido_lgpd` = `prazo_ate` em `dd/mm/aaaa` (§A.1, `formatarData`); `{n}` de `ok_cupom_aprovado` e de `ok_cupom_corrigido` = `pontos_creditados`; `{protocolo}` dos toasts da moderação = o `protocolo` do cupom aberto; nos sinais, os `params` do próprio sinal. `reserva_ativa` não tem parâmetro: a tela mostra a reserva que guardou ao lado (§6.12).

---

## 6. Fluxos tela a tela

Resumo operacional. Os campos, estados e erros completos estão no `specs/CONTRATO-TELAS.md` (os IDs S1, C3, K9… são de lá). As linhas citadas são do `prototipo-baly.html`.

### 6.0 Mapa de rotas

| Rota | Telas do contrato | Renderização | Serviços na carga |
|---|---|---|---|
| `/` | S1–S4, S6 | **estática**, revalida a cada 60 s | `servicosPublicos()`: `premios.listar` ∥ `catalogo` ∥ `regras` |
| `/regulamento` | S5 | estática | `regras` (versões) |
| `/cadastro` | C1–C3 | estática | `regras` (idade mínima, termos) |
| `/verificar` | V1–V2 | estática | — |
| `/entrar` | E1 | estática | — |
| `/recuperar-senha` | E2–E3 | estática | — |
| `/app` | A1–A8 | dinâmica | layout: `conta.resumo` · página: `cartela` |
| `/app/cupom` | K1–K5, K7–K14 | dinâmica | `catalogo` ∥ `regras` |
| `/app/cupom/reenviar/[protocolo]` | K6 (+ K7–K10, K12, K14) | dinâmica | `regras` ∥ `cupom.ver({ id: protocolo })` |
| `/app/premios` | P1–P6 | dinâmica | `premios.listarLogado` ∥ `conta.resumo` (o mesmo do layout, via `cache()`) |
| `/app/historico?aba=cupons` ou `resgates` | H1–H4 | dinâmica | `conta.resumo` ∥ `historico.cupons` ou `historico.resgates` |
| `/app/perfil` | F1–F4, F6, E4 | dinâmica | `conta.perfil` ∥ `regras` |
| `/app/termos` | F5 | dinâmica | `regras` |
| `/admin/entrar` | Q1–Q2, Q5 | estática | — |
| `/admin/mfa` | Q3 | dinâmica | — |
| `/admin/convite` | Q4 | estática | — |
| `/admin` | D1, D5–D8 | dinâmica, `router.refresh()` a cada 60 s | layout: `admin.eu` ∥ `moderacao.fila` · página: `admin.painel` |
| `/admin/moderacao` | M1–M3, M13 | dinâmica | `moderacao.fila` |
| `/admin/moderacao/[id]` | M4–M12, M16 (folha) | dinâmica, sem *prefetch* | `moderacao.ver` ∥ `moderacao.motivos` |
| `/admin/resgates` | L1 | dinâmica | `logistica.listar` |
| `/admin/resgates/[id]` | L2–L5 | dinâmica, sem *prefetch* | `logistica.ver` |
| `/admin/estoque` | T1–T2 | dinâmica | `estoque.listar` |
| `/admin/catalogo` | G1–G9 | dinâmica | `produtos.listar` ∥ `estoque.listar` |
| `/admin/auditoria?aba=trilha` ou `alertas` | U1–U4 | dinâmica | `auditoria.listar` ou `auditoria.alertas` |
| `/admin/usuarios` | X1–X3 | dinâmica | `admin.usuarios` |
| `/admin/lgpd` | W1 | dinâmica | `admin.lgpdListar` |

- No futuro, o painel pode ir para um subdomínio (`admin.`). Use links relativos e **nunca** dependa do *host*.
- Parâmetros de URL permitidos: aba, filtro de status, período, protocolo, id numérico e cursor. Nada de CPF, e-mail, nome ou chave.
- Rota dinâmica: no Next 16, `params` é uma `Promise` (`const { protocolo } = await params`). Valide o protocolo com `protocoloCupomValido` (§A.1) e chame `notFound()` se não bater.

### 6.1 Comportamentos comuns

- **Carregando:** `loading.tsx` com esqueleto do mesmo tamanho do conteúdo (CLS). Botões pendentes com texto ("Enviando…") e `aria-busy`.
- **Vazio:** texto do protótipo (ex.: "Nenhum cupom ainda.", "Nenhuma notificação por enquanto.").
- **Erro de serviço numa página:** componente `ErroTela` com `mensagem(r.erro)` e "Tentar de novo" (`router.refresh()`). `error.tsx` e `global-error.tsx` mostram só texto genérico; **nunca** `error.message`. `tente_novamente` também oferece "Tentar de novo".
- **Sessão:** em Server Components, `exigirSessao(r, 'app' | 'admin')`. No cliente, se uma ação devolver `nao_autenticado` ou `sessao_encerrada`, vá para `/entrar`; `sessao_equipe_expirada` ou `mfa_obrigatorio`, para `/admin/entrar`.
- **Toasts:** um único `Toaster` no layout raiz, em região `role="status"` com `aria-live="polite"`, alimentado por um estado do cliente. A ação devolve o resultado, o cliente mostra o toast e então navega (`router.push` ou `router.replace`): o toast sobrevive à navegação porque o layout raiz não desmonta.
- **Passar dados entre páginas sem URL:** `lib/estado/passagem.ts`, um armazenamento **em memória do cliente** (`import 'client-only'`), que a página de destino lê e apaga. Usos: e-mail mascarado do cadastro para o `/verificar`; a última reserva da moderação (id, protocolo, `reservado_ate`). (O reenvio não usa mais: a página carrega o cupom pelo `cupom.ver`.) Se a pessoa recarregar, a página funciona sem o dado (texto genérico).
- **Contagens regressivas** (`aguarde_s`, `reenviar_em`, `reservado_ate`): calcule a partir do relógio, atualize a cada segundo e anuncie só a mudança de estado (não cada segundo) para leitores de tela.
- **Datas:** `Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', … })` (§A.1, `lib/formatos/datas.ts`). `Mes` aparece como `MM/AAAA`. Números com `Intl.NumberFormat('pt-BR')`.
- **Máscaras** (regex, como no protótipo): CPF `000.000.000-00`, celular `(00) 00000-0000`, data `dd/mm/aaaa`, CEP `00000-000`, chave em grupos de 4. A tela envia só os dígitos.
- **Textos livres com limite** (motivo do "Abrir por protocolo", da sinalização e do cancelamento do resgate, 10 a 200; rastreio, 3 a 60): `maxLength`, contador visível e pré-validação (§A.1).
- **Confirmação** antes de ação destrutiva ou irreversível: excluir conta, cancelar resgate, reprovar, sinalizar conta, desativar prêmio, mudar pontos.
- **Folhas e diálogos:** `<dialog>` nativo com `showModal()` (foco preso e `Esc` nativos); foco volta ao botão de origem; abaixo de 560 px, folha inferior.

### 6.2 Site público (S1–S6)

- **Estático**, `export const revalidate = 60`, dados de `servicosPublicos()`. **NÃO DEVE** chamar `cookies()`, `headers()` nem ler `searchParams` no servidor dessas páginas.
- Se algum serviço público falhar, **lance um erro sem dado** (`throw new Error('dados_publicos_indisponiveis')`): o ISR mantém a última versão boa (S2: "a página mantém a última versão").
- Confira no `next build` que `/`, `/regulamento`, `/cadastro`, `/verificar`, `/entrar`, `/recuperar-senha`, `/admin/entrar` e `/admin/convite` saem como estáticas (○). Página pública dinâmica (ƒ) é bug.
- **S1** hero e CTA (`viewHome` 944–958). O CTA vai para `/cadastro` ou, com sessão, para `/app/cupom`.
- **S2** prêmios por faixa com o estado do estoque (969–972, `stockState` 856): pill Disponível · Últimas unidades · Esgotado. Sem quantidade.
- **S3** produtos com "2×" quando `acelerador` (974–977).
- **S4** dúvidas (983–992): teto por cupom **só se `max_pontos_cupom` não for nulo** (senão a frase some); prazo "Normalmente em até {prazo_analise_h} h"; período de compras; idade mínima.
- **S5** regulamento estático e PDF (998–1006).
- **S6** menu e rodapé (927–940): "Entrar" e "Participar", ou "Minha cartela". O servidor da página não sabe quem é a pessoa: um Client Component (`components/site/MenuSessao.tsx`) lê **só** o `COOKIE_MARCADOR` (sem dado) depois da hidratação. Renderize primeiro "Entrar / Participar" e troque depois, reservando a mesma largura (sem CLS).
- `imagem_url` nula → use as artes SVG do protótipo (latas, ioiôs, cooler, caixa). Não nula → `next/image` só se começar com `https://`.

### 6.3 Cadastro e verificação (C1–C3, V1–V2)

**`/cadastro`** (`viewCadastro` 1020–1076):
- Campos: nome completo (`autocomplete="name"`), CPF (`inputmode="numeric"`, `autocomplete="off"`, máscara), nascimento (`inputmode="numeric"`, `autocomplete="bday"`, máscara `dd/mm/aaaa`), e-mail (`type="email"`), **celular (opcional)** (rótulo "Celular (opcional)", `inputmode="tel"`, `autocomplete="tel"`, máscara), senha (`autocomplete="new-password"`, medidor de 4 barras com a mesma pontuação do protótipo, 1048–1053), aceite obrigatório do regulamento e da política (links para `/regulamento`), marketing opcional, Turnstile (`acao="cadastro"`).
- **Validação ao digitar e no envio** (§A.1): nome com 2 palavras; CPF com DV; data válida e idade ≥ `regras.idade_minima` no fuso de São Paulo (`menor_de_idade` com `{idade}`); e-mail; celular **só se preenchido**, com 11 dígitos; senha ≥ 8 com letras e números; aceite marcado. Foco no primeiro campo com erro; erro ligado ao campo por `aria-describedby`.
- Envio: `criarContaAcao` (celular vazio não é enviado) → em `ok`, guarde `{ email, reenviar_em, expira_em }` em `passagem` e vá para `/verificar`. Erros: `campos` (um por campo), `cpf_impedido` (no campo CPF, com o texto neutro que cita o regulamento), `captcha_invalido`, `limite_excedido`.
- A resposta é **igual** em qualquer outro caso, inclusive com CPF ou e-mail já cadastrados: a tela não tem como saber, e não deve tentar.
- Depois do sucesso, limpe o estado do formulário (o CPF digitado não fica em memória).

**`/verificar`** (`viewVerificar` 1078–1106, com os ajustes do contrato):
- Título "Confirme seu e-mail"; "Enviamos um código de 10 dígitos para {email}" (`email` mascarado da `passagem`; sem ela, "para o seu e-mail").
- **Campo único** de 10 dígitos: `inputmode="numeric"`, `autocomplete="one-time-code"`, `maxLength={10}`; aceita colar (remove o que não for dígito e corta em 10); envia sozinho ao completar 10. Código errado deixa o campo em vermelho (`aria-invalid`). **Sem Turnstile.**
- `conta.confirmar` → em `ok`, toast `ok_conta_criada` com `{nome}` e `router.replace('/app')`. Erros: `codigo_incompleto` (chega como `entrada_invalida` com `campos.codigo`), `codigo_incorreto`, `codigo_expirado`, `codigo_invalidado`, `cadastro_expirado` (com link para `/cadastro`), `cadastro_nao_concluido` (com "Falar com o suporte"), `limite_excedido`.
- **Reenviar (V2):** "Reenviar em {s}s" até `reenviar_em` (60 s); depois, "Reenviar código" com Turnstile (`acao="reenviar_codigo"`) → `conta.reenviarCodigo` atualiza `reenviar_em` e `expira_em`. Mostre "O código expira em 10 minutos". Erros: `aguarde_reenvio` (+`aguarde_s`), `limite_reenvios`, `cadastro_expirado`, `captcha_invalido`.

### 6.4 Entrar, recuperar e sair (E1–E4)

- **`/entrar`** (`viewEntrar` 1108–1117): rótulo **"E-mail"** (não "E-mail ou CPF"); senha; Turnstile (`acao="entrar"`); link "Esqueci minha senha" → `/recuperar-senha`; texto "Após 5 tentativas erradas, o acesso fica bloqueado por 15 minutos." **sem** "enviamos um alerta por e-mail". `ok` → `/app`. Erros: `credenciais_invalidas` (mensagem única para qualquer caso), `acesso_bloqueado` com contagem de `aguarde_s` (5 erros, ou 10 tentativas em 15 min, por e-mail e rede), `captcha_invalido`, `limite_excedido`, `tente_novamente`.
- **`/recuperar-senha`** (tela nova, duas etapas na mesma página):
  1. e-mail + Turnstile (`acao="recuperar"`) → `conta.recuperar` → `{ reenviar_em }`. A resposta é sempre igual, exista a conta ou não. Texto (novo): "Se houver uma conta com este e-mail, enviamos um código de 10 dígitos."
  2. código (mesmo componente do `/verificar`) + nova senha (com medidor), **sem Turnstile** → `conta.redefinirSenha` → toast `ok_senha_redefinida` e `router.replace('/entrar')`. Erros: `codigo_incorreto`, `codigo_expirado`, `codigo_invalidado` (5 tentativas por hora), `entrada_invalida` com `campos` (`senha: senha_fraca`, `codigo: codigo_incompleto`; mostre cada um no seu campo), `limite_excedido`. "Reenviar código" repete a etapa 1 (novo token do Turnstile).
  - O e-mail fica no estado do componente entre as etapas, **nunca** na URL.
  - A equipe também recupera a senha por aqui ("Esqueci a senha" do `/admin/entrar`); o TOTP continua exigido.
- **Sair (E4):** no perfil e no painel → `sairAcao` → toast `ok_saiu` → `router.replace('/')` (ou `/admin/entrar` no painel). `nao_autenticado` é ignorado: vai para `/` do mesmo jeito.

### 6.5 App: cabeçalho, sino e cartela (A1–A8)

**Layout `/app`** (`appShell` 1127–1142): logo, abas (Cartela · Prêmios · Cupom · Histórico · Perfil), saldo (`disponivel` pontos), sino com `nao_lidas`, iniciais → `/app/perfil`; no celular, barra inferior com o botão "+" central para `/app/cupom`, com `safe-area-inset`.
- `conta.resumo` (via `lerResumo`) com `exigirSessao(…, 'app')`.
- `termos_pendentes: true` → faixa no topo "Atualizamos o regulamento. Leia e aceite para continuar." com link para `/app/termos` (se a faixa vai bloquear ações é decisão em aberto, §11).
- Depois de enviar ou reenviar cupom, resgatar ou marcar avisos como lidos, a ação chama `revalidatePath('/app', 'layout')`.

**Sino (A2–A3)** (`bindShell` 1146–1150): botão com `aria-label="Notificações: N novas"`. Ao abrir, a folha chama `avisos.listar` (ação), mostra os itens (ícone pelo `tipo`, `titulo`, `texto`, hora) ou "Nenhuma notificação por enquanto.", e "Carregar mais" quando há `proximo_cursor`. Na primeira abertura com itens, chama `avisos.marcarLidas({ ate_id })` com **o maior id mostrado** e zera o contador.

**Cartela `/app`** (`viewApp` 1163–1204):
- **A4** cartão escuro: `disponivel` "pontos disponíveis"; pill "+{em_analise} em análise" (se > 0); "{acumulado} acumulados"; "{usados} usados em resgates" (se > 0); barra "Próximo: {proximo_premio.nome} · faltam {faltam}" (largura = `disponivel / faixa_pontos`), ou "Você pode resgatar qualquer prêmio!" quando `proximo_premio` é nulo.
- **A5** 200 selos, 4 estados, calculados na tela (§A.5): selo `i` (de 1 a 200) = usado se `i ≤ usados`; confirmado se `i ≤ acumulado`; em análise se `i ≤ acumulado + em_analise`; senão, a conquistar. Acima de 200, abas "Cartela 1", "Cartela 2"… com os selos 201–400 e seguintes. Legenda (Confirmado · Em análise · Usado em resgate · A conquistar) e `aria-label` com o resumo: "Cartela: {usados} selos usados em resgates, {disponivel} disponíveis e {em_analise} em análise". Componente memorizado; estados por classe CSS.
- **A6** "Prêmio liberado!" quando `premios_liberados.quantidade > 0`: "Com {disponivel} pontos você já pode resgatar {maior.nome} e mais N opções." → "Resgatar agora" (`/app/premios`). Cartão "Próximo prêmio" com "Faltam N pontos".
- **A7** atividade recente (até 5): ícone por `tipo`; título "Cupom aprovado/em análise/reprovado" ou "Resgate: {rotulo}"; `rotulo` · data; `pontos` com sinal e cor. Vazia: "Cadastre seu primeiro cupom para começar a juntar selos." + botão.
- **A8** selos novos: `lib/cartela/ultimoVisto.ts` guarda **só o número** `acumulado` visto por último neste aparelho, em `localStorage` (é a única exceção, aprovada no contrato, L05; sempre dentro de `try/catch`). Se o valor atual for maior, anime os selos novos (CSS com `animation-delay`), toast `ok_selos_novos` e confete (import dinâmico, desligado com `prefers-reduced-motion`); depois grave o valor novo. Na primeira visita, só grave.

### 6.6 Cupom em 4 passos (K1–K5, K7–K14)

`/app/cupom` é um Client Component (o assistente) que recebe do servidor `catalogo` e `regras`. Barra de 4 passos com `aria-label="Passo N de 4"`. "Voltar" mantém o que foi feito. "Cadastrar outro" zera tudo (novo `idem`).

**Passo 1: chave do cupom** (`viewCupom` 1223–1228, `scanResult` 1211–1218)
- **Leitura pela câmera (K1):** pedir a câmera **só** ao entrar no passo 1 (botão "Abrir câmera" ou ao montar, conforme o design). `getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })`, `<video playsInline muted>`, detecção a cada ~200 ms. Pare as trilhas (`track.stop()`) ao ler, ao sair do passo, ao desmontar e quando a aba fica oculta.
- **Leitor de QR:** use o `BarcodeDetector` nativo quando ele existir e suportar `qr_code`; senão, **importe sob demanda** `lib/qr/leitorQr.ts`, que carrega o pacote `barcode-detector` (só no passo 1, nunca no bundle inicial), com o `.wasm` servido pelo nosso domínio (§A.3).
- **"Tirar foto do QR":** `<input type="file" accept="image/*" capture="environment">` → `lerDaFoto` com o mesmo detector. No **iPhone com o site instalado** (modo *standalone*), esta é a ação principal e a câmera ao vivo fica como opção (a câmera ao vivo falha nesse modo). Nunca troque de rota durante a leitura.
- Câmera negada ou indisponível → texto claro + "Tirar foto do QR" + "Digitar a chave".
- **O texto lido fica no aparelho:** passe-o a `lerChaveDoQr(texto)` (§A.3), no próprio navegador. Falha → `mensagem(erro)` (`qr_nao_reconhecido` ou `qr_homologacao`) com "Digitar a chave". Sucesso → pré-valide o DV (`validarChave`, §A.1) e chame `checarChaveAcao(chave)` **só com a chave**. **Nunca** mande o texto do QR ao servidor (nem a uma Server Action) e nunca o abra, mostre, guarde ou registre (pode ser forjado e pode trazer o CPF do consumidor). Texto com mais de 1.024 caracteres já sai como `qr_nao_reconhecido`.
- **"Digitar a chave" (K2)** (folha 1270–1284): `inputmode="text"`, `autocapitalize="characters"`, `autocomplete="off"`, `spellcheck={false}`, letras convertidas para maiúsculas, máscara de 4 em 4, até 44 caracteres. **A chave é alfanumérica** (letras nas posições 7 a 18): **NÃO** copie o `inputmode="numeric"` nem a remoção de letras do protótipo. Pré-valide formato e DV (§A.1: `chave_formato`, `chave_dv`) e chame `checarChaveAcao(chave)`.
- **"Cupom encontrado" (K3):** chave formatada; pill "NFC-e · {uf}"; loja (ou, se nula, o CNPJ formatado), emissão `MM/AAAA`, CNPJ, "65 · NFC-e"; as 3 conferências do protótipo (1217). "Continuar" libera o passo 2.
- **"Cupom já utilizado" (K4):** cartão com a mensagem única de `chave_ja_usada` (sem data, sem dizer quem usou) e "Escanear outro cupom". A chave de um cupom do próprio participante que foi reprovado também cai aqui: o reenvio começa pelo histórico (§6.6.1).
- **Chave inválida (K5):** mensagem do código no campo ou no cartão. `qr_nao_reconhecido` e `qr_homologacao` (do aparelho) oferecem "Digitar a chave".

**Passo 2: foto do cupom** (1229–1236)
- Widget do Turnstile (`acao="cupom_url"`) no topo do passo: é o **único** Turnstile do cupom. Botões "Tirar foto" (`<input type="file" accept="image/*" capture="environment">`) e "Escolher da galeria" (mesmo input, sem `capture`), habilitados quando o token chegar (`aoMudar`, §A.4). Texto "Enquadre o cupom inteiro, com boa luz".
- **Sequência obrigatória** (código no §A.2):
  1. `urlFotoAcao(token)` → `cupom url` (`foto_id`, `url_upload`, `max_bytes`, `expira_em`); em seguida reinicie o Turnstile (token de uso único). Erros: `limite_uploads`, `captcha_invalido`.
  2. **No aparelho**, `prepararFoto(arquivo, max_bytes)`: redimensiona para **lado maior ≤ 2.000 px** (nunca cria um canvas do tamanho original), regrava em **JPEG** baixando a qualidade e, se preciso, a escala, até caber em `max_bytes` (3 MB). O EXIF (inclusive o GPS) some porque o `canvas` não copia metadados. HEIC que o navegador não abre → `foto_tipo_invalido`.
  3. `enviarFoto(url_upload, blob)`: **PUT direto** na URL, uma vez, e descarte a URL. Falha → texto local (novo): "Não conseguimos enviar a foto. Confira sua conexão e tente de novo."
  4. `processarFotoAcao(foto_id)` → `cupom processar` (só o `foto_id`), **disparado sem esperar**: guarde a promessa e abra o passo 3. O passo 4 espera o resultado.
- Mostre a **prévia local** (`URL.createObjectURL(blob)`, revogada ao sair) e a lista animada: "Comprimida no celular: {original} → {final}" (tamanhos reais), "Localização (GPS) removida da imagem", "Envio criptografado" e, quando o processamento voltar, **"Foto recebida"** (novo; o servidor não avalia a legibilidade, então não existe mais "Imagem legível").
- "Tirar outra foto" (K10) repete a sequência inteira (novo token, nova URL); a foto antiga é descartada (o servidor limpa). A tela já suporta até `regras.max_fotos_cupom` fotos (hoje 1): com mais de 1, aparece "Adicionar foto".
- Erros do processamento (`foto_tipo_invalido`, `foto_grande`, `foto_corrompida`, `upload_expirado`, `foto_ja_processada`, `foto_invalida`) levam de volta ao passo 2 com a mensagem; `servico_pausado` e `tente_novamente`, também, com "Tentar de novo". Um PUT repetido na mesma `url_upload` é recusado: "Tirar outra foto" sempre pede uma URL nova.
- **NÃO DEVE** mostrar a foto vinda do servidor (o participante nunca a recebe de volta), guardar a `url_upload` em estado persistente, mandar a foto por Server Action nem ler o QR da foto do cupom aqui.

**Passo 3: itens** (1237–1242)
- Lista do `catalogo` (ativos, na `ordem`), com arte, nome, "2×" se `acelerador`, "{embalagem} · {pontos} ponto(s) cada" e *stepper* de 0 a 99 (`aria-label="Adicionar {nome}"` e "Remover {nome}", valor em `<output aria-live="polite">`).
- Barra de total ao vivo: Σ `pontos × qtd`; se `max_pontos_cupom` não for nulo e o total passar dele, mostre o teto aplicado ("Limite de {n} pontos por cupom aplicado"); se for nulo, nenhuma frase de teto. O total é **prévia**: o servidor recalcula.
- "Revisar" só com pelo menos 1 item.

**Passo 4: revisão e envio** (1243–1248, 1292–1297)
- Loja (ou CNPJ), cidade/UF (ou só UF), emissão, "Foto anexada ✓", itens com pontos e total. Texto: "Depois de enviado, este cupom não pode ser cadastrado de novo, nem por outra pessoa."
- "Enviar cupom": espere a promessa do processamento; se falhou, volte ao passo 2. Depois `enviarCupomAcao({ chave, fotos: [foto_id…], itens, idem })`, com o `idem` gerado uma vez para este cupom e **reaproveitado** se a pessoa tentar de novo depois de uma falha. Sem Turnstile aqui.
- Erros: `limite_diario` (com `{n}`), `chave_ja_usada` e `chave_*` (volta ao passo 1), `foto_invalida` (passo 2), `itens_invalidos`, `produto_inativo` (passo 3; recarrega o catálogo com `router.refresh()`), `conta_restrita`, `servico_pausado`.
- **Sucesso (K14)** (1249–1255): "Cupom enviado!"; "Seus {pontos} pontos estão em análise. Avisaremos aqui quando forem confirmados (normalmente em até {prazo_analise_h} h)." (texto a aprovar); mini-selos; "Protocolo {protocolo}"; "Ver minha cartela" e "Cadastrar outro". Confete com `prefers-reduced-motion` respeitado. **Sem** o aviso de demonstração.

#### 6.6.1 Reenvio (K6): `/app/cupom/reenviar/[protocolo]`

- Começa no "Enviar novamente" do histórico (H3), que aparece **só** com `pode_reenviar` (hoje, só "foto ilegível", uma vez), e navega para `/app/cupom/reenviar/{protocolo}`. **A rota leva o protocolo, nunca a chave.**
- A página valida o protocolo (`protocoloCupomValido`, senão `notFound()`), carrega `regras` ∥ `cupom.ver({ id: protocolo })` e abre o assistente reduzido: **pula os passos 1 e 3**. Título "Reenvio do cupom {protocolo}" (novo). `cupom_nao_encontrado` (inexistente ou de outra pessoa) → mensagem e "Voltar ao histórico"; cupom com `pode_reenviar` falso → o mesmo texto de `reenvio_nao_permitido`, sem o passo de foto.
- Passo de foto igual ao passo 2 do cupom (Turnstile `cupom_url`, `prepararFoto`, PUT, `processarFotoAcao`). É obrigatório usar **foto nova**.
- Revisão: loja (ou CNPJ), emissão, os itens e os pontos **do primeiro envio, congelados** (do `cupom.ver`), com o texto (novo) "Os itens e os pontos são os do primeiro envio. Só a foto muda."
- "Enviar foto nova" → `reenviarCupomAcao({ protocolo, fotos, idem })`, com `idem` próprio do reenvio, reaproveitado na repetição. Sucesso igual ao K14 (o reenvio conta no limite de 5 cupons por dia).
- Erros: `reenvio_mesma_foto` (volta ao passo de foto: "Envie uma foto nova do cupom."), `foto_invalida` (passo de foto), `reenvio_nao_permitido`, `cupom_nao_encontrado` (com "Voltar ao histórico"), `limite_diario`, `conta_restrita`, `servico_pausado`.

### 6.7 Prêmios e resgate (P1–P6)

- **Lista (P1)** (`viewPremios` 1302–1308): "Você tem {disponivel} pontos disponíveis"; pill "+{em_analise} pontos em análise"; cartões com faixa, pill de estado, e: "Resgatar" se `disponivel ≥ faixa_pontos` e o estado não é `esgotado`; senão, barra + "Faltam N pontos" ou "Esgotado". A tela calcula; o servidor confere.
- **Folha de resgate** (`resgate` 1310–1352), com um `idem = crypto.randomUUID()` gerado ao abrir:
  1. **P2:** arte, nome, "{disponivel} em estoque", tabela "Saldo atual · Este prêmio −{faixa} · Saldo após o resgate".
  2. **P3:** só **"Receber em casa"** ("Envio pelos Correios com rastreio · até 15 dias úteis"); **sem** "Retirar em loja". CEP com máscara; ao completar 8 dígitos, `endereco.cep` preenche logradouro, bairro, cidade e UF (editáveis). Em `cep_nao_encontrado`, `cep_indisponivel` ou `limite_excedido`, libere a digitação manual de todos os campos. CEP fora do formato vem como `entrada_invalida` com `campos.cep: 'cep_invalido'` ("CEP inválido: são 8 números.", no campo). Número e complemento. O endereço **nunca** vem pré-preenchido pelo servidor (o `autocomplete` do navegador pode: `postal-code`, `address-line1`, `address-level2`…). Texto: "O endereço só é pedido agora, no resgate, e é usado apenas para a entrega."
  3. **P4:** campo **"Confirme sua senha"** (`autocomplete="current-password"`), Turnstile (`acao="resgate"`, **obrigatório**) e "Confirmar resgate" → `resgate.pedir`. Endereço fora da forma volta como `entrada_invalida` com `campos["endereco.<campo>"]: 'endereco_incompleto'` (marque o campo). Erros: `senha_incorreta` (no campo), `acesso_bloqueado` (erros de senha demais: contagem de `aguarde_s`, como no `/entrar`), `saldo_insuficiente` (`{n}`), `esgotado` (P5: mensagem e lista atualizada), `premio_indisponivel`, `endereco_incompleto` (P5), `conta_restrita` (conta bloqueada **ou sinalizada**: o texto é neutro e a tela não sugere motivo), `servico_pausado`, `captcha_invalido`, `limite_excedido` (10 pedidos por hora, com `aguarde_s`), `tente_novamente`.
  4. **P6:** "Resgate confirmado!", "Protocolo {protocolo}. Enviamos os detalhes para {email}." (mascarado), linha do tempo a partir de `eventos`: enquanto o status é `solicitado`, mostre **"Solicitado ✓ · Aprovado em andamento"** (`SOLICITADO_PARTICIPANTE`), depois Separado · Enviado · Entregue. "Acompanhar" → `/app/historico?aba=resgates` e "Fechar". A ação chama `revalidatePath('/app', 'layout')`.
- Se a folha for fechada e reaberta, gere outro `idem`. Se a mesma tentativa falhar por rede, repita com o **mesmo** `idem`.

### 6.8 Histórico (H1–H4)

- Abas "Cupons ({total_cupons})" e "Resgates ({total_resgates})" (`viewHist` 1364), em `?aba=`. Só a aba ativa é carregada. "Carregar mais" com `proximo_cursor` (ação), acrescentando no cliente.
- **Cupons (H2)** (1359–1361): linha expansível (`<details>`) com loja (ou CNPJ) · emissão · `qtd_total` itens · protocolo; pill de status (Aprovado com correção quando `corrigido`); pontos ("+N", ou 0 se reprovado). Corpo:
  - `em_analise`: "Seu cupom está na fila de validação. Prazo: até {prazo_ate}."
  - `aprovado`: "Validado e creditado na sua cartela." Com `corrigido`, mostre `qtd_aprovada` de cada item.
  - `reprovado` (H3, aberto por padrão): `motivo` em vermelho e "Enviar novamente" **só** se `pode_reenviar` (fluxo do §6.6.1). Também "Falar com o suporte" com o protocolo.
  - itens ("2× Nome Embalagem · …") e a chave formatada.
  - Vazio: "Nenhum cupom ainda."
- **Resgates (H4)** (1362–1363): prêmio, protocolo, pill de status, "−{pontos} pts", linha do tempo com as datas de `eventos` (em `solicitado`, "Solicitado ✓ · Aprovado em andamento"), rastreio como **texto** (não monte link com ele). `cancelado`: "Cancelado · pontos devolvidos" (novo), sem motivo interno. Vazio: "Nenhum resgate ainda."

### 6.9 Perfil e LGPD (F1–F6)

- **F1** (`viewPerfil` 1370–1376): "Conta verificada ✓" quando `email_confirmado`; nome, CPF (mascarado), nascimento (`dd/mm/aaaa`), e-mail, celular (mascarado; nulo → "Não informado", novo). Texto: "CPF e celular aparecem mascarados até para a equipe da Baly, conforme o nível de acesso."
- **F2** "Novidades da Baly" (interruptor acessível): `conta.alterarMarketing` com `useOptimistic` e volta atrás no erro; toast `ok_marketing_on` ou `ok_marketing_off`. "Participação na campanha · Obrigatório" fica fixo.
- **F3** "Pedir meus dados" (novo; no lugar de "Baixar meus dados (JSON)"): `conta.pedirLgpd({ tipo: 'acesso' })` → toast `ok_pedido_lgpd` com `{data}` = `prazo_ate`. **Só registra o pedido e mostra o prazo; não há download na tela.**
- **F4** "Excluir minha conta": diálogo de confirmação com texto novo ("Seu pedido será atendido até {data}. Até lá, sua conta continua ativa.") → `conta.pedirLgpd({ tipo: 'exclusao' })` → toast `ok_pedido_lgpd`.
- Pedido repetido do mesmo tipo, com outro ainda aberto, devolve **o mesmo protocolo**, sem erro: mostre o mesmo toast e a mesma linha na lista. Único erro próprio: `limite_excedido`.
- Lista de `pedidos_lgpd`: protocolo, tipo (`rotuloTipoLgpd`), status (`rotuloStatusLgpd`), data e prazo.
- **F6** "Falar com o suporte": só se `regras.suporte_url` começar com `https://`. Monte o link com `new URL(suporte_url)` e `searchParams.set('text', …)` contendo **apenas** o protocolo (validado por `protocoloValido`, §A.1), nunca CPF, e-mail ou nome. `target="_blank" rel="noopener noreferrer"`.
- **F5** `/app/termos`: versões vigentes (`regras.termos`), links para o regulamento e a política, caixa "Li e aceito" → `conta.aceitarTermos({ aceite_termos: true })` → `router.replace('/app')`.
- "Sair" (E4).

### 6.10 Painel: acesso da equipe (Q1–Q5, telas novas)

- **`/admin/entrar`**, etapa 1 (Q1), **em uma etapa só**: e-mail, senha, Turnstile (`acao="admin_entrar"`) → `admin.entrar`. `{ proximo: 'totp' }` → mostra a etapa 2 na mesma página; `{ proximo: 'cadastrar_totp' }` → `/admin/mfa`. Erros: `credenciais_invalidas` (**resposta única** para e-mail ou senha errados e para quem não é da equipe), `acesso_bloqueado`, `captcha_invalido`, `limite_excedido`. "Esqueci a senha" → `/recuperar-senha`.
- Etapa 2 (Q2), segundo passo: código de 6 dígitos (`inputmode="numeric"`, `autocomplete="one-time-code"`) → `admin.entrarTotp` → chame `admin.eu` e vá para a primeira tela de `telas` (gestão e leitura: dashboard; auditor: moderação; logística: resgates). Erros: `totp_incorreto` (também em `campos.totp`, código fora do formato), `limite_excedido` (10 falhas, ou 10 tentativas, certas ou erradas, na hora: contagem de `aguarde_s` até a hora virar), `sem_permissao` (papel tirado ou convite vencido: mensagem e "Sair"), `sessao_encerrada` (volta à etapa 1), `tente_novamente`.
- **`/admin/mfa`** (Q3): "Cadastrar autenticador" → `admin.mfaIniciar` → `{ fator_id, qr_svg }`. Exiba o QR **uma vez**, num `<img>` com `src={srcQrTotp(qr_svg)}` (§A.3; nunca `dangerouslySetInnerHTML`) e `alt="QR code para o aplicativo autenticador"`; se `srcQrTotp` devolver `null`, mostre `mensagem('erro_interno')`. Pedir de novo invalida o QR anterior. Campo de 6 dígitos → `admin.mfaConfirmar({ fator_id, codigo })` → `/admin`. Ao sair da tela ou depois de confirmar, descarte o QR do estado. Nunca guarde, nunca registre. **Sem** pacote gerador de QR e sem "digitar a chave" (o contrato só entrega o `qr_svg`, §11). Erros: `fator_ja_cadastrado` (no iniciar e no confirmar: a conta já tem autenticador; leve ao `/admin/entrar`, etapa 2), `totp_incorreto` (no confirmar: código errado, ou o QR exibido não é mais o vigente; peça um novo QR), `convite_invalido` (o convite venceu antes do primeiro TOTP: peça à gestão um convite novo), `sem_permissao`, `limite_excedido` (10 por hora, somando iniciar e confirmar), `tente_novamente`.
- **`/admin/convite`** (Q4), página estática: e-mail, **código de 10 dígitos** do e-mail do convite (mesmo componente do `/verificar`) e senha nova (com medidor), **sem Turnstile** → `admin.ativar` → `/admin/mfa`. Nada vai na URL. Erros: `convite_invalido`, `codigo_incorreto` (errado ou vencido), `entrada_invalida` com `campos` (`senha: senha_fraca`, `codigo: codigo_incompleto`, `email: email_invalido`; mostre cada um no seu campo), `limite_excedido` (5 tentativas por hora).
- **Q5:** qualquer serviço da equipe pode devolver `sessao_equipe_expirada` ou `mfa_obrigatorio` → `/admin/entrar` com a mensagem.

### 6.11 Painel: moldura e dashboard (Q6, Q7, D1, D5–D8)

- **Moldura** (`admShell` 1405–1411): layout de `admin/(painel)` chama `admin.eu` ∥ `moderacao.fila` com `exigirSessao(…, 'admin')`. Menu **só com as `telas`** recebidas (Dashboard · Moderação · Resgates · Estoque · Catálogo · Auditoria · Usuários · Pedidos LGPD). O banco decide por papel: auditor → moderação, estoque, catálogo; logística → resgates, estoque; gestão → dashboard, resgates, estoque, catálogo, auditoria, usuários, LGPD; leitura → dashboard, auditoria. Não copie essa tabela para o código: use só `telas`. Contador da moderação = `fila.total` (se a fila devolver `sem_permissao`, sem contador). Rodapé: "{nome} · {papel} · MFA ativo" (`papeis` tem um item) e "Sessão até HH:MM". `telas` vazia com `mfa_ativo: false` = MFA pendente: leve ao `/admin/entrar` (etapa 2) ou ao `/admin/mfa`. `admin.eu` com `sem_permissao` (sessão sem papel na equipe, por exemplo depois de o papel ser tirado) → tela com `mensagem('sem_permissao')` + Sair.
- Página fora das `telas` da pessoa: o serviço devolve `sem_permissao` → mostre a mensagem, sem redirecionar.
- Esconda os botões de ação que o papel não tem (ex.: repor estoque para o auditor), mas lembre que **quem barra é o serviço**.
- Metadados do painel: `robots: { index: false, follow: false }`.
- **Dashboard** (`viewAdmin` 1429–1453), papéis leitura e gestão, só com os números do instantâneo (`admin.painel`; 30 leituras por minuto por pessoa, então nada de recarregar mais que a cada 60 s):
  - **D1** KPIs: participantes (total, "+{hoje} hoje"); cupons (na fila, aprovados hoje, reprovados hoje); pontos emitidos; resgates por estado (Solicitado · Aprovado · Separado · Enviado · Entregue · Cancelado); alertas não vistos (para a gestão, o card leva a `/admin/auditoria?aba=alertas`).
  - **D5** estoque baixo (os 4 menores, barras com `pct_restante`) + "Ver tudo" (só se a pessoa tiver a tela `estoque`).
  - **D6** fila: "{cupons.na_fila} pendentes" e "Abrir moderação" só com a tela `moderacao`. **Sem** tempo médio, % de aprovação, bolinhas de risco nem "92% automáticos".
  - **D7** "Ao vivo" + "Atualizado às HH:MM" (`atualizado_em`). Um Client Component chama `router.refresh()` a cada 60 s, pausado com a aba oculta. Sem WebSocket, sem Realtime, sem Server Action em *polling*.
  - **D8** "Exportar CSV": fica fora agora (oculto).
  - **Saíram (não faça):** "Fraudes barradas", cupons por dia (D2), participação por UF (D3) e funil (D4).

### 6.12 Moderação (M1–M13, M16; papel auditor; a gestão não modera)

Uma fila só, ordenada por risco e depois pelo mais antigo, **sem lista de cupons nem nomes** (fila cega). Valem a reserva de 5 min, o conflito de interesse, o teto de 90 decisões por hora, a foto vista antes de decidir e a correção só para menos. Cupom de conta sinalizada só pode ser reprovado ou adiado.

**`/admin/moderacao`: fila cega (M1–M3, M13)**
- **M1:** "{total} na fila" e "Mais antigo: há N h" (`mais_antigo_em`). Contagem por sinal com os itens de `por_sinal` ("Foto repetida · 3", com `rotuloSinal`). Cada contagem serve também para escolher o filtro do M2.
- **M2:** filtro opcional por sinal ("Todos" por padrão) + botão "Próximo cupom" → `moderacao.proximo(sinal ? { sinal } : {})` → guarde a reserva (`id`, `protocolo`, `reservado_ate`) em `passagem` e `router.push('/admin/moderacao/' + id)`. Erros: `fila_vazia` (M13: "Fila zerada! Todos os cupons foram analisados."; com filtro, "Nenhum cupom com este sinal na fila."), `teto_decisoes`, `reserva_ativa` (mensagem com o `{protocolo}` da reserva guardada, quando houver, e o botão "Voltar ao cupom {protocolo}").
- **M3:** "Abrir por protocolo": protocolo (`C-123`) + motivo obrigatório (textarea de **10 a 200** caracteres, com contador e o aviso **"Não escreva dados pessoais no motivo."**) → `moderacao.abrir`. Erros: `motivo_obrigatorio` (motivo curto ou longo chega como `entrada_invalida` com `campos.motivo: 'motivo_obrigatorio'`: mostre no campo), `reserva_ativa`, `cupom_nao_encontrado`, `cupom_ja_decidido`, `reservado_por_outro`, `conflito_interesse`.

**`/admin/moderacao/[id]`: cupom aberto (M4–M12)**
- Carga: `moderacao.ver({ id })` ∥ `moderacao.motivos()`. Erros na carga (`reserva_expirada`, `conflito_interesse`, `cupom_ja_decidido`, `cupom_nao_encontrado`) → mensagem + "Voltar à fila". Com `conflito_interesse`, a reserva já foi solta pelo banco.
- **M4 cabeçalho:** "{protocolo} · {participante.nome}"; "CPF {cpf} · {loja.nome ou CNPJ} · {cidade}/{uf}"; pill de risco com `nivelRisco(risco)` e `rotuloRisco` ("Risco alto · 52"); contexto: conta há {conta_dias} dias, e-mail confirmado há {email_confirmado_dias} dias, {cupons_aprovados} cupons aprovados; "Reenvio de {reenvio_de}" quando houver; emissão; chave formatada com **"Copiar chave"** (`navigator.clipboard.writeText`, toast `ok_chave_copiada`). Contagem regressiva da reserva (`reservado_ate`): ao vencer, "Sua reserva deste cupom expirou." e ações desabilitadas. Botão **"Ver ficha"** (M16).
- **M5 foto** (`components/moderacao/FotoCupom.tsx`, Client Component):
  - ao montar, para a foto escolhida em `fotos` (abas por `ordem`), chama `moderacao.foto({ id, foto_id })` e põe a URL **só** no `src` de um `<img referrerPolicy="no-referrer" draggable={false}>`;
  - **nunca** guarde a URL em `localStorage`, estado persistente, cache, URL da página ou log; **nunca** `next/image`; **sem** botão de baixar; **sem** marca d'água;
  - se a imagem falhar (URL vencida), peça outra uma vez; `reserva_expirada`, `conflito_interesse`, `cupom_nao_encontrado` ou `cupom_ja_decidido` → mensagem + "Voltar à fila"; `entrada_invalida` (o `foto_id` não é deste cupom: defeito da tela) e `servico_pausado` → mensagem e "Tentar de novo";
  - zoom (+/−, ajustar) e giro (90°) feitos na tela com `transform`, **com botões** (não só gesto) e teclado;
  - a foto é pedida **assim que o cupom abre**: o banco exige que ela tenha sido vista antes da decisão (`foto_nao_vista`). Deixe os botões de decisão desabilitados até a primeira foto carregar;
  - **ajuda visual do QR (S2):** com a mesma URL, logo depois de recebê-la, importe sob demanda `lib/qr/leitorQr.ts` e chame `lerDaUrl` (baixa a foto de novo só na memória, `cache: 'no-store'`) → `conferirQr(texto, cupom.chave)` → pill com `rotuloQr` ("QR confere com a chave · QR de outra nota · QR não lido") e a nota (novo) "Ajuda visual: confira a chave impressa na foto." O texto do QR **nunca** aparece; o resultado **não é gravado nem enviado** e **não bloqueia** nenhuma decisão. Falha de rede ou de CORS = "QR não lido".
- **M6 itens declarados:** tabela Produto · Qtd. · Pts un. · Pts, com destaque e pill "Acima do limite" quando `acima_limite`; total `pontos_declarados`; "limitado de {de} para {para}" quando há `teto`.
- **M7 sinais:** lista com ícone por `gravidade` (alerta ou info) e `textoSinal(codigo, params)`. O sinal `conta_sinalizada` ("Conta sinalizada.") aparece em destaque e, com ele, "Aprovar" e "Aprovar com correção" ficam desabilitados (o servidor recusa com `conta_nao_aprovavel`).
- **M8 página oficial:** se `pagina.url` existir **e** começar com `https://`, botão "Abrir página oficial" (`<a href={pagina.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">`); se for nula, o texto "Use o endereço de consulta impresso no cupom." "Copiar chave" sempre. Com `pagina.obrigatoria`, pill "Obrigatória". Grupo de opções "Resultado da página" (Confere · Diverge · Não consegui, com "Limpar"), que decide os botões:

  | Resultado escolhido | Aprovar / Corrigir | Reprovar | Liberar |
  |---|---|---|---|
  | nenhum, página **não** obrigatória | sim, sem `pagina` | sim, sem `pagina` | sim, sem `pagina` |
  | nenhum, página obrigatória | **não** (servidor: `pagina_pendente`) | sim, sem `pagina` | sim, sem `pagina` |
  | `confere` | sim, com `pagina: 'confere'` | sim, sem `pagina` | sim, sem `pagina` |
  | `diverge` | **não** (`diverge` sempre impede aprovar) | sim, com `pagina: 'diverge'` | não |
  | `nao_consegui` | não | não | sim, com `pagina: 'nao_consegui'` ("Adiar 60 min") |

  - **M9 Aprovar (A):** `moderacao.decidir({ id, decisao: 'aprovar', pagina? })` → toast `ok_cupom_aprovado` com `pontos_creditados`.
  - **M10 Aprovar com correção (C):** folha com *stepper* por item de 0 até a `qtd` declarada (só para menos), novo total ao vivo; confirmar só se pelo menos um item diminuiu e o total não é zero (zero = reprovar, `correcao_zera`). `decisao: 'corrigir'`, `itens: [{ sku, qtd_aprovada }]` (sem SKU repetido), `pagina?` → toast `ok_cupom_corrigido` ("{protocolo} corrigido · {n} pontos creditados", com `pontos_creditados`).
  - **M11 Reprovar (R):** folha com os `motivos` (rádios; teclas 1 a 4 escolhem; `Enter` confirma). Pré-seleção pelo risco: com risco alto (≥ 40), o primeiro motivo com `sinaliza_conta`; senão, o primeiro com `permite_reenvio`. `decisao: 'reprovar'`, `motivo_id`, `pagina?` → toast `ok_cupom_reprovado`. Texto: "O participante recebe o motivo no app. A decisão fica na trilha de auditoria."
  - **M12 Liberar (L):** devolve à fila (`decisao: 'liberar'`) → toast `ok_cupom_liberado`; com `nao_consegui`, o cupom só volta depois de 60 min → toast `ok_cupom_adiado`. Depois, `/admin/moderacao`.
  - Depois de aprovar, corrigir ou reprovar: toast e, em seguida, `moderacao.proximo` com o mesmo filtro → próximo cupom, ou "Fila zerada!".
  - Erros: `pagina_pendente`, `foto_nao_vista`, `teto_decisoes`, `conta_nao_aprovavel`, `conta_impedida`, `correcao_invalida`, `correcao_zera`, `motivo_obrigatorio`, `conflito_interesse`, `reserva_expirada`, `cupom_ja_decidido` e `cupom_nao_encontrado` (estes quatro voltam à fila). Liberar só recusa com os três últimos.
- **Atalhos:** `A` aprova · `C` abre a correção · `R` abre a reprovação · `L` libera · `P` abre a página oficial (`window.open(pagina.url, '_blank', 'noopener,noreferrer')`, só com `url` em `https://`) · `Esc` fecha folhas. Respeitam a tabela acima. Ignorados com foco em campo de texto ou com Ctrl, Alt ou Meta. Lista visível na tela (`<kbd>`), `aria-keyshortcuts` nos botões e um interruptor "Atalhos de teclado" para desligar (WCAG 2.1.4).
- **Sem** tempo mínimo por cupom, contagem para decidir, trilhas, lista fechada de motivos de abertura nem tetos de fotos e aberturas.

**M16 Ficha do participante (folha sobre o cupom aberto)**
- "Ver ficha" abre uma folha e só então chama `fichaAcao(protocolo)` → `moderacao.ficha({ protocolo })`, com o protocolo **deste cupom reservado**. Cada abertura fica registrada na auditoria: carregue só no clique, nunca por *prefetch* nem a cada renderização.
- Mostra: participante (nome e CPF mascarados, conta há N dias, situação com `rotuloSituacao`, cupons aprovados); cupons (protocolo, data, status, pontos, risco e os sinais com `rotuloSinal`), com "Carregar mais" pelo cursor; contas ligadas (nome mascarado, `rotuloLigacao`, situação, cupons aprovados).
- Sem links para os outros cupons (não estão reservados), sem botão de copiar e nada além do que chegou (nunca nome completo, CPF completo, e-mail, celular ou endereço).
- Erros: `reserva_expirada` (a reserva venceu: feche a folha), `cupom_nao_encontrado`, `cupom_ja_decidido`, `conflito_interesse`, `sem_permissao` (quem não é auditor, inclusive a gestão), `entrada_invalida` (cursor adulterado: recarregue a ficha do começo).

### 6.13 Logística (L1–L5; lista: logística e gestão; o resto: só logística)

Estados: `solicitado` → `aprovado` → `separado` → `enviado` (rastreio) → `entregue`, ou `cancelado` com motivo (devolve os pontos). A conferência é a passagem `solicitado` → `aprovado`.
- **L1 `/admin/resgates`** (`viewRes` 1504–1510): tabela Protocolo · Participante (abreviado) · Prêmio · Data · Status · botão do próximo passo. Filtros `?status=` e `?protocolo=` (formato `BALY-2026-000123`); "Carregar mais" com cursor. Com filtro de estado aberto (`solicitado` a `enviado`), o mais antigo vem primeiro; sem filtro, o mais novo: abra a tela já filtrada em `solicitado` para a logística. **Nenhum endereço na lista.** Para a logística, o protocolo leva ao detalhe com `prefetch={false}`, e em `solicitado` o botão é **"Conferir"**, que abre o detalhe (a conferência exige ver os cupons). Para a gestão, a lista é só leitura (sem links nem botões).
- **L2 `/admin/resgates/[id]`** (tela nova): destinatário (nome completo) e endereço, pontos, eventos (status, data, por quem; "por" vazio no pedido do participante), rastreio e os **cupons aprovados do participante** (protocolo, emissão, loja ou CNPJ + UF, pontos, data da aprovação, que pode vir nula), com "Carregar mais" pelo cursor. Com `enderecos_outras_contas > 0`, mostre em destaque (novo) "Endereço usado por outras {n} contas.", que ajuda a decidir a conferência. **Só esta tela mostra endereço.** Cada carga é registrada na auditoria e conta no teto de 120 endereços por hora (`limite_excedido`, com `aguarde_s`): não recarregue à toa (sem `router.refresh()` periódico).
- **L3 "Conferir"** (só em `solicitado`, depois de ver os cupons) → `logistica.conferir` → status Aprovado. Erros: `resgate_nao_encontrado`, `resgate_fora_de_conferencia`, `conta_sinalizada` (só equipe: a conta foi sinalizada depois do pedido; destaque o "Cancelar", único caminho), `conta_restrita` (conta bloqueada: o mesmo caminho), `tente_novamente`.
- **L4 Avançar:** botão com o próximo status (Aprovado → Separado → Enviado → Entregue). Para "Enviado", folha com o código de rastreio (3 a 60 caracteres). Toast `ok_resgate_avancou`. Erros: `rastreio_obrigatorio`, `resgate_em_conferencia`, `resgate_final`, `resgate_nao_encontrado`, `conta_sinalizada` e `conta_restrita` (qualquer passo da logística com a conta sinalizada ou bloqueada é recusado; só resta cancelar), `entrada_invalida` (rastreio fora de 3 a 60: `campos.rastreio: 'rastreio_obrigatorio'`), `tente_novamente`.
- **L5 Cancelar com motivo** (texto livre de **10 a 200** caracteres, com contador) e confirmação, de `solicitado`, `aprovado` ou `separado` → `logistica.cancelar` → toast `ok_resgate_cancelado` com `pontos_devolvidos`. Funciona com a conta sinalizada. A gestão recebe alerta e pode sinalizar a conta (U4). Erros: `motivo_obrigatorio` (fora de 10 a 200 chega em `campos.motivo`), `nao_cancelavel`, `resgate_nao_encontrado`, `tente_novamente`.

### 6.14 Estoque, catálogo e prêmios (T1–T2, G1–G9)

- **`/admin/estoque`** (`viewEst` 1518–1523; lista para auditor, logística e gestão): tabela Prêmio · Faixa · Total · Restante · Nível (barra) · No site (pill) · "+ Repor" (só logística e gestão). A lista traz também os inativos. **T2:** folha com quantidade (inteiro de 1 a 10.000) → `estoque.repor` → toast `ok_reposto`. A folha gera um `idem` (`crypto.randomUUID()`) ao abrir e o reaproveita no "tentar de novo", como o resgate (P-130); com `repetido: true`, a reposição já tinha sido feita (mesmo toast, sem somar de novo). Erros: `quantidade_invalida` (fora da faixa chega em `campos.quantidade`), `premio_indisponivel`, `idem_reutilizado` (feche a folha e recarregue a lista).
- **`/admin/catalogo`** (auditor e gestão; tela nova). Aviso fixo: "Toda mudança vai para a auditoria. Mudanças de pontos, de produtos, de prêmios e do estoque geram alerta para a gestão." (novo)
  - **G1 Produtos:** SKU, nome, embalagem, pontos, 2×, ativo, limite de alerta, "última mudança: {por} em {em}" (`por` nulo: só a data).
  - **G2 Mudar pontos** (1 a 1.000), com confirmação "Vale só para cupons enviados depois da mudança." → `produtos.pontos`; "Histórico" abre folha com `produtos.historico` (as 200 mudanças mais recentes; pode vir vazio). Erros: `sku_inexistente`, `pontos_invalidos`.
  - **G3** ativar e desativar produto, com confirmação.
  - **G4 Prêmios:** dados do `estoque.listar` com valor de mercado, ativo e "teve resgate".
  - **G5 Criar prêmio:** nome (2 a 80), faixa de pontos (1 a 100.000), modelo (2 a 80), valor de mercado (até 99.999,99), estoque inicial (0 a 1.000.000), ordem (opcional). Sem imagem por enquanto (usa a arte padrão). O prêmio **nasce inativo** (`ativo: false` na resposta): depois de criar, mostre (novo) "Prêmio criado inativo. Ative para ele aparecer no site." e o botão de ativar (G7). Como no T2, um `idem` por abertura do formulário, reaproveitado no "tentar de novo" (`repetido: true` = o mesmo prêmio, nenhum outro criado; `idem_reutilizado` = recarregue a lista antes de criar de novo).
  - **G6 Editar:** os mesmos campos menos o estoque; mande **só os que mudaram** (pelo menos um; nenhum = `entrada_invalida`); `faixa_pontos` desabilitada quando `teve_resgate`. Erros: `premio_com_resgate`, `premio_indisponivel`, `entrada_invalida`.
  - **G7** ativar e desativar prêmio (prêmio com resgate nunca é apagado).
  - **G8 Ajustar estoque total** (auditor e gestão), com o motivo opcional da lista (`rotuloMotivoAjuste`: Avaria · Contagem · Devolução ao fornecedor · Correção; sem texto livre) → `estoque.ajustar`. Erros: `estoque_abaixo_reservado`, `quantidade_invalida`, `premio_indisponivel`.
  - **G9 Apagar prêmio** (novo estado): botão "Apagar" só quando `teve_resgate` é falso e não há nada reservado nem entregue; confirmação → `premios.apagar` → tire a linha da lista. Prêmio usado só se desativa (G7). Erros: `premio_com_resgate` (alguém resgatou nesse meio-tempo: ofereça "Desativar"), `premio_indisponivel`.

### 6.15 Auditoria, alertas, usuários e pedidos LGPD (U1–U4, X1–X3, W1)

- **`/admin/auditoria?aba=trilha`** (U1; `viewAud` 1528–1532; gestão e leitura): filtro por período (`de` e `ate`, datas no fuso de São Paulo; `de` depois de `ate` é `entrada_invalida`) e lista simples com hora, autor ("{nome} ({papel})" ou "Sistema"), **código** da ação (mostrado como está, em `<code>`; o texto legível vem depois), alvo e um marcador quando `alerta`. `dados` (só as chaves permitidas da ação) pode ficar oculto ou num detalhe recolhido, como chegou. **Sem** o contador "N eventos". "Carregar mais" com cursor. Texto: "Toda ação administrativa e de segurança fica registrada com autor e horário. Ninguém consegue editar nem apagar."
- **`/admin/auditoria?aba=alertas`** (U2; gestão; a leitura também lista, mas só a gestão marca): `auditoria.alertas`, com o filtro "Só não vistos" (`pendentes: true`) → mesma lista, mais "Visto por {por} em {em}" (sem `por`, só a data) ou o botão **"Marcar como visto"** (U3, só gestão) → `alerta.visto({ id })` → toast `ok_alerta_visto`. O alerta precisa ser visto por **outra** pessoa da gestão: `alerta_proprio` → mensagem (na semana há duas contas de gestão de teste). Erro `alerta_nao_encontrado`. Lista mínima de alertas (pode crescer; a tela não depende dela): criar, editar, ativar, desativar ou apagar prêmio ou produto; mudar pontos; ajustar estoque; repor estoque acima do limite; cancelar resgate; estoque baixo (abaixo de 5%); papel novo ou removido; convite criado; fator novo; 10 falhas de TOTP; mudança de configuração; conflito de interesse barrado; teto de decisões atingido.
- **U4 "Sinalizar a conta"** (só gestão): botão nos alertas de cancelamento de resgate (o protocolo do alvo vem preenchido) e um formulário avulso na aba de alertas. Campos: protocolo (do resgate ou de um cupom do participante, validado por `protocoloValido`) e motivo de **10 a 200** caracteres (contador e o aviso "Não escreva dados pessoais no motivo."). Confirmação (novo): "A conta não poderá resgatar, e os cupons dela só poderão ser reprovados ou adiados. Tirar a sinalização ainda não é possível." → `participante.sinalizar` → toast `ok_sinalizada` (com `novo: false`, a conta já estava sinalizada ou bloqueada: o mesmo toast serve). Erros: `resgate_nao_encontrado`, `cupom_nao_encontrado`, `motivo_obrigatorio`, `entrada_invalida` (protocolo fora dos dois formatos), `sem_permissao`.
- **`/admin/usuarios`** (gestão; tela nova): **X1** lista (nome, e-mail, papel, situação com `rotuloSituacaoEquipe`, MFA, último acesso), por cursor (`admin.usuarios`; `nome` vazio quando a pessoa não tem nome cadastrado). **X2** "Convidar": e-mail, nome, **CPF** (máscara e DV) e papel (o endereço da equipe não é coletado) → `admin.convidar`. Reenviar = convidar de novo: na linha de um convite pendente ou vencido, "Reenviar convite" abre o X2 com o e-mail, o nome e o papel preenchidos, e a gestão digita o CPF de novo (a lista nunca traz CPF). Erros: `entrada_invalida` (`campos`), `ja_na_equipe`, `cpf_ja_na_equipe`, `cpf_participante`, `email_indisponivel`, `limite_excedido` (10 convites por hora). **X3** dar ou tirar papel (uma pessoa tem um papel por vez: dar troca; tirar revoga), com confirmação → `admin.papel`; na própria linha, sem botões de papel (`proprio_papel`). Erros: `papel_invalido`, `ultimo_gestor`, `proprio_papel`.
- **`/admin/lgpd`** (W1; gestão; tela nova): lista dos pedidos (protocolo, tipo, status, data e prazo; destaque para prazo em até 3 dias, novo), por cursor, **sem dado pessoal** e **sem ações** (o atendimento é um comando da administração, fora das telas).

---

## 7. Privacidade na tela

- **CPF sempre mascarado**, como chega do servidor (`***.456.789-**`). Os únicos CPFs completos que o front vê são os digitados no cadastro e no convite da equipe: ficam só no formulário e são limpos depois do envio.
- **Celular mascarado** do mesmo jeito.
- **Endereço só para a logística**, na tela de detalhe do resgate. Nunca em listas, histórico, perfil, avisos, painel ou auditoria. O participante não recebe o endereço de volta.
- **Nome reduzido para a equipe** ("Carlos M."), inclusive na ficha (M16) e nas contas ligadas; o nome completo só aparece no detalhe da logística.
- **Nada de dado pessoal** em URL, `console`, analytics, título da página (`<title>`), nome de arquivo, atributo `data-*`, `id` de elemento ou mensagem de erro.
- **Foto só por URL de 60 s**, pedida a cada exibição, com `referrerPolicy="no-referrer"`, sem download e fora do `next/image`.
- **Nenhuma URL assinada guardada** (nem a de upload, nem a da foto): fora de `localStorage`, cache, histórico do navegador e logs.
- **Nada interno para o participante:** a tela do participante nunca mostra risco, sinais, página obrigatória, amostra ou sinalização da conta (o serviço não envia; a tela não deve tentar inferir). No resgate, conta sinalizada recebe o mesmo `conta_restrita` da conta bloqueada.
- **Textos livres da equipe** (abrir por protocolo, sinalizar): aviso para não escrever dado pessoal.
- **Mensagens de erro** nunca repetem e-mail, CPF ou chave digitada.
- **Texto do QR** nunca é exibido, guardado nem aberto; na moderação, só o resultado da comparação aparece, e ele não sai do navegador.
- **QR do TOTP** (contém o segredo): exibido uma vez num `<img>` e descartado.

---

## 8. Desempenho e qualidade

### 8.1 Desempenho

- **Metas** (celular de entrada, 4G): LCP < 2,5 s, INP < 200 ms, CLS < 0,1.
- **Páginas públicas estáticas**, sem `cookies()`, sem `headers()` e sem banco: o pico de mídia cai na CDN. Área logada e painel são dinâmicos.
- **`proxy.ts` só em `/app` e `/admin`** (`matcher` do §5.4): sem isso, cada visita pública vira execução de função.
- **Server Component por padrão**; `'use client'` só nas folhas interativas (*stepper*, código, câmera, folhas, toasts, sino, atalhos, cartela animada). Passe ao cliente só os campos que ele usa.
- **Imports dinâmicos** (`import()`) para câmera e leitor de QR (no passo 1 do cupom, só sem `BarcodeDetector` nativo, e no M5 da moderação), compressão da foto e confete.
- **Orçamento de JavaScript inicial** (gzip): site ≤ 120 KB; área do participante ≤ 170 KB por rota. Confira na saída do `next build`.
- Sem cascata de `await` (`Promise.all`); `Suspense` em volta de partes lentas; `cache()` para não repetir leitura.
- Fonte **Poppins** via `next/font` (só os pesos usados, `display: 'swap'`). Turnstile só nas páginas que o usam (`next/script`).
- Cartela de 200 selos: estados por classe CSS, animação com `transform` e `opacity`; `content-visibility: auto` em listas longas.
- Espaço reservado para tudo que carrega depois (imagens, cartela, cartões, Turnstile com `min-height`).
- Foto: teste a compressão em Android de entrada e no iPhone (Safari e site instalado); fotos de 48 MP pesam na memória.

### 8.2 Acessibilidade (WCAG 2.2 AA; referência brasileira ABNT NBR 17225)

- Todo campo com `<label>`; erro ligado ao campo (`aria-describedby`, `aria-invalid`); foco no primeiro campo com erro.
- Navegação completa por teclado, inclusive no painel; `:focus-visible` com contorno de 3 px; o foco nunca fica escondido atrás da barra inferior fixa (`scroll-padding-bottom`).
- Folhas e diálogos com foco preso, `Esc` fecha e o foco volta ao botão de origem.
- Toasts e mudança de saldo em `aria-live="polite"`.
- Contraste AA: texto escuro sobre o amarelo; **nunca** texto branco sobre o amarelo. Estado nunca só por cor (pills com texto; selos com legenda; risco e QR com texto).
- Alvos de toque ≥ 44 px; zoom e giro da foto também por botão (não só gesto).
- `prefers-reduced-motion`: sem confete, sem animação de selos, sem flutuação.
- Teclado certo e `autocomplete` em cada campo (`name`, `email`, `tel`, `bday`, `one-time-code`, `new-password`, `current-password`, `postal-code`).
- Colar permitido em senha e código.

### 8.3 Mobile-first

- Projete em **375 px**; teste também em 320 px e em desktop. Sem rolagem horizontal.
- `safe-area-inset` na barra inferior; câmera pede permissão só no passo 1.

### 8.4 Estilo e textos

- Tailwind 4 com os tokens do protótipo em `@theme` (cores `--y #FFD200`, `--ink #2C2A29`, `--ok #17803D`, `--hi #C8302F`, `--mid #8A5A00`, raios 22/16/10 px etc.; os valores estão no `<style>` do protótipo). **O design final vai trocar o visual**: componentes usam tokens, nunca cor fixa no meio do código.
- Componentes a extrair uma vez (`components/ui/`): botões, pills, cartão, folha, toast, *stepper*, campo de código, barra de progresso, lista de ✓ animada, grade chave-valor, linha do tempo, tabelas, abas, pill de risco.
- **Textos do protótipo** onde o design não decidir outra coisa, falando com adultos, exceto onde o contrato mudou a regra (§5 do contrato: código por e-mail com 10 dígitos, chave alfanumérica, mês/ano, celular opcional, sem "Retirar em loja", resgate com senha, pedidos LGPD só registrados, "Foto recebida", reenvio só com foto nova, fila cega, página oficial no lugar da SEFAZ, sem demonstração).
- Remova toda a demonstração do protótipo: barra de demonstração, código 482913, "Simular cupom repetido", "Usar foto de exemplo", "Usar chave de exemplo", KPIs que sobem sozinhos.

### 8.5 Testes (bem-vindos)

- **Playwright** nos fluxos principais, contra o mock, com `viewport: { width: 375, height: 812 }`, `locale: 'pt-BR'`, `timezoneId: 'America/Sao_Paulo'`:
  1. cadastro (sem celular) → verificar → cartela;
  2. entrar → cupom pelos 4 passos com "Digitar a chave" e foto de teste → sucesso;
  3. cupom com chave já usada, chave inválida e foto recusada (`foto_grande`);
  4. resgate com CEP que falha (digitação manual), senha errada e conta restrita;
  5. histórico → "Enviar novamente" → foto nova → sucesso; a mesma foto → `reenvio_mesma_foto`;
  6. painel: entrar (duas etapas) → moderação → próximo com filtro por sinal → página obrigatória com "Confere" → aprovar pelo teclado → fila zerada;
  7. logística: abrir o resgate → ver os cupons aprovados → conferir → avançar com rastreio;
  8. gestão: alerta de cancelamento → marcar como visto (pela segunda conta de gestão) → sinalizar a conta.
- Foto de teste: imagem **sintética** gerada por vocês, sem dado real. Nunca foto de cupom de verdade.
- **Vitest** para funções puras (máscaras, CPF, chave, protocolo, datas, idade, cálculo da cartela, `lerChaveDoQr` com QR v1, v2 e v3 sintéticos, `conferirQr`, `nivelRisco`, `srcQrTotp`).
- Testes nunca chamam backend real.

---

## 9. O que NÃO fazer agora

- **PWA:** sem `manifest`, sem *service worker*, sem modo *offline*.
- **Web Push** e qualquer notificação fora do sino.
- **Qualquer integração real com o Supabase** (nenhum `@supabase/*`, nenhuma chave, nenhum endpoint). A integração é nossa.
- Cabeçalhos de segurança e CSP finais, cookies reais de sessão, região, domínio e implantação em produção (nós fazemos; o código só precisa ser compatível, §4.4).
- Sentry, analytics, pixels e testes A/B.
- Exportar CSV, upload de imagem de prêmio ou produto, criar e editar produto (nome, embalagem, acelerador), filtros da auditoria além do período, texto legível da auditoria.
- Dashboard além do instantâneo: "Fraudes barradas", cupons por dia, participação por UF, funil, tempo médio e % de aprovação.
- Ferramentas avançadas do auditor (detectores em massa, grade de miniaturas, comparação de cupons, ações em lote, filtros salvos, segunda opinião, dupla aprovação, "loja conferida").
- Tirar a sinalização da conta, atender pedidos LGPD (exportar ou anonimizar), 2º TOTP de reserva e reset de fator pela gestão.
- Login por CPF, troca de senha ou de e-mail logado, download automático dos dados (LGPD).

---

## 10. Critério de pronto e checklist de entrega

### 10.1 Critério de pronto

- [ ] Todas as rotas do §6.0 existem e mostram **cada estado** das 27 telas do contrato (carregando, vazio, cheio, cada erro, sucesso), usando o mock.
- [ ] `pnpm --filter @baly/web typecheck`, `lint`, `build` e `test` verdes; `pnpm format:check` da raiz verde.
- [ ] No `next build`, as rotas públicas saem estáticas (○) e as do app e do painel, dinâmicas (ƒ).
- [ ] Nenhum import de `lib/servicos/mock` fora de `lib/servicos/` (o lint garante).
- [ ] Nenhum Client Component importa `@/lib/servicos` em tempo de execução (só `import type`); `server-only` garante.
- [ ] Buscas no código sem resultado: `dangerouslySetInnerHTML`, `console.`, `: any`, `as any`, `@ts-ignore`, `@ts-expect-error`, `eslint-disable`, `@supabase`; `NEXT_PUBLIC_` só com as duas variáveis do §3.5; `localStorage` só em `lib/cartela/ultimoVisto.ts`; `document.cookie` só em `components/site/MenuSessao.tsx`.
- [ ] `<Turnstile` só nas 7 ações do §4.2 (cadastro, reenviar código, entrar, recuperar, entrada da equipe, passo de foto do cupom e do reenvio, folha de resgate).
- [ ] Todo erro mostrado sai de `mensagem(codigo)`; nenhum texto de erro escrito à mão nas telas.
- [ ] Navegação por teclado conferida em todas as telas; Lighthouse (celular) da home dentro das metas.
- [ ] Playwright dos fluxos do §8.5 verde em 375 px (se feitos).

### 10.2 Como deixar pronto para trocar o mock

- Toda chamada de dados passa por `servicos()` ou `servicosPublicos()`.
- Tipos só de `lib/servicos/tipos.ts` e `porta.ts`; nenhum tipo de resposta declarado em outro lugar.
- Cookies, sessão e IP só dentro de `lib/servicos/` (mock e borda); páginas e componentes nunca chamam `cookies()`.
- O PUT da foto só em `lib/cupom/enviarFoto.ts`; a leitura da foto na moderação só em `lib/qr/leitorQr.ts` e `components/moderacao/FotoCupom.tsx`; a extração da chave do QR só em `lib/qr/lerChaveDoQr.ts`; o Turnstile só em `components/seguranca/Turnstile.tsx`; nomes de cookie só em `lib/servicos/constantes.ts`.
- Campo, serviço ou erro que a tela precisou e o contrato não tem: acrescentado em `tipos.ts` com o comentário `// PROPOSTA: <tela> <motivo>` e listado no PR. **Nunca** em silêncio.

### 10.3 O que mandar de volta (descrição do PR)

1. Link do PR (rascunho) da branch `front/…`, atualizada com a `main`, sem conflitos e sem mudanças fora de `apps/web/` (exceto o lockfile).
2. Saída do `next build` (tabela de rotas ○/ƒ e tamanhos de JS).
3. Tabela "tela do contrato → rota → componente → estados cobertos".
4. Dependências: nome, versão exata, por quê, alternativa considerada.
5. Propostas ao contrato (`// PROPOSTA:`) e divergências do protótipo, cada uma com o motivo.
6. Textos novos usados (que não estão no protótipo nem no contrato) e textos que o design mudou.
7. Tabela final de gatilhos do mock.
8. Resultado das buscas do §10.1 e dos testes.
9. Capturas em 375 px de cada tela (opcional, ajuda a revisão).
10. Lista do que ficou faltando ou em dúvida.

---

## 11. Lacunas abertas e perguntas

O contrato (v1.6) foi **conferido serviço a serviço contra o código** em 28/10 (Dia 6). Mudanças são avisadas por uma **lista de alterações numerada** (CT-01, CT-02…), cada item dizendo o que muda em `tipos.ts`, `porta.ts` ou `mensagens.ts`. A primeira lista (CT-01 a CT-13) está no §0.1. Aplique e cite o número no commit.

**O que ainda pode mudar (construa de forma que a troca seja pequena):**

| # | Assunto | Situação hoje | Como se proteger |
|---|---|---|---|
| 1 | Nomes de campo | Este guia segue o contrato (`snake_case`: `primeiro_nome`, `proximo_cursor`) | Use só os nomes de `tipos.ts`; não espalhe nomes de campo por strings |
| 2 | Nulo × opcional nas saídas | **Conferido no Dia 6:** as saídas do backend usam `T \| null` com o campo sempre presente, como este guia. A exceção é a `Decisao` da moderação (união: `pontos_creditados` só no aprovado, `permite_reenvio` só no reprovado) | Mesmo assim, trate os dois (`valor ?? null`) nos componentes |
| 3 | PUT da foto | Formato exato (corpo cru ou multipart, cabeçalhos) e host da `url_upload` | Só `lib/cupom/enviarFoto.ts` conhece o formato |
| 4 | Leitura do QR do cupom | `lerChaveDoQr` é provisório: na integração, chama o `lerQr` de `@baly/core`, que pode ter regras a mais (ex.: contingência) | Use só `lerChaveDoQr` e o tipo `LeituraQr`; nada de outro parser |
| 5 | Nomes das ações do Turnstile | `cadastro`, `reenviar_codigo`, `entrar`, `recuperar`, `admin_entrar`, `cupom_url`, `resgate`, `endereco`, `lgpd_baixar`, `perfil` (vão dentro do token; o servidor confere a ação de cada serviço, e com a chave real a ação errada é recusada: P-305) | Constantes num lugar só (`AcaoTurnstile`, §A.4) |
| 6 | `reserva_ativa` | **Resolvido:** o texto não tem parâmetro ("Você já tem um cupom reservado. Decida ou libere antes de pegar outro."); a tela mostra a reserva que guardou | — |
| 7 | Códigos de ação dos alertas | **Resolvido:** `premio_criado`, `premio_editado`, `premio_ativado`, `premio_desativado`, `premio_apagado`, `produto_ativado`, `produto_desativado`, `pontos_produto_alterados`, `estoque_ajustado`, `estoque_reposto`, `estoque_baixo`, `resgate_cancelado`, `convite_criado`, `papel_alterado`, `fator_cadastrado`, `totp_falhas`, `configuracao_alterada`, `conflito_interesse_barrado`, `teto_decisoes_atingido`. O botão "Sinalizar a conta" (U4) aparece no alerta `resgate_cancelado` | Um mapa só de código → rótulo; código desconhecido aparece como está |
| 8 | Faixas de risco | Contrato: baixo < 30, médio 30 a 39, alto ≥ 40, com o limiar em parâmetro do servidor | `nivelRisco` num arquivo só (§A.6) |
| 9 | CORS da foto na moderação | A ajuda visual do QR baixa a foto pela URL de 60 s; o CORS do Storage é conferido na integração (31/10) | Falha vira "QR não lido"; a foto e a decisão não dependem disso |
| 10 | `contas_ligadas.situacao` (M16) | **Resolvido:** `ativo`, `sinalizado` ou `bloqueado` (`SituacaoConta`) | Rótulo com reserva para valor desconhecido |
| 11 | Chave manual do TOTP | **Decidido:** só o QR (`qr_svg`); a equipe cadastra pelo computador e lê com o celular. A chave manual pode entrar depois | Componente `QrTotp` isolado |
| 12 | Termos pendentes (F5) | Se a faixa bloqueia ações até aceitar | Faixa num componente só |
| 13 | Nome do cookie marcador | `baly_marcador` | Constante em `lib/servicos/constantes.ts` |
| 14 | Formato dos protocolos | `C-123`, `BALY-2026-000123`, `LGPD-000123` são exemplos do contrato | Regex só em `lib/validacao/protocolo.ts` |
| 15 | Textos "novo" | Ainda não aprovados (inclusive os do §1.3 marcados assim) | Todos em `lib/mensagens.ts`, marcados "(novo)" |
| 16 | Painel em subdomínio | Pode ir para `admin.` na produção | Links relativos |
| 17 | Páginas públicas na integração | Hoje o `catalogo` e o `regras` pedem as dependências completas do servidor (chave secreta e chaveiro já no build); vai mudar (pendência das frentes A e U) | Só `lib/servicos/index.ts` (com `server-only`) monta os serviços; a página continua estática (§3.3) |

**Perguntas:** registre no PR, com a tela e a linha do contrato. Até a resposta, siga o contrato e marque `// PROPOSTA:`.

---

## Apêndice A. Código de apoio

### A.1 Validação e formatos (`lib/validacao/`, `lib/formatos/`)

```ts
// lib/validacao/chave.ts — chave da NFC-e: alfanumérica nas posições 7 a 18, DV módulo 11 com valor = ASCII − 48
export const REGEX_CHAVE = /^[0-9]{6}[A-Z0-9]{12}[0-9]{26}$/

export function normalizarChave(entrada: string): string {
  return entrada.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 44)
}

export function formatarChave(chave: string): string {
  return chave.replace(/(.{4})(?=.)/g, '$1 ')
}

function dvChave(primeiros43: string): number {
  let soma = 0
  let peso = 2
  for (let i = primeiros43.length - 1; i >= 0; i--) {
    soma += (primeiros43.charCodeAt(i) - 48) * peso
    peso = peso === 9 ? 2 : peso + 1
  }
  const resto = soma % 11
  return resto < 2 ? 0 : 11 - resto
}

/** Pré-validação de UX. O servidor confere também UF, DV do CNPJ, modelo, tpEmis, número e período. */
export function validarChave(chave: string): 'chave_formato' | 'chave_dv' | null {
  if (!REGEX_CHAVE.test(chave)) return 'chave_formato'
  return dvChave(chave.slice(0, 43)) === Number(chave.charAt(43)) ? null : 'chave_dv'
}
```

```ts
// lib/validacao/cpf.ts
export function cpfValido(valor: string): boolean {
  const d = valor.replace(/\D/g, '')
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false
  const digito = (n: number): number => {
    let soma = 0
    for (let i = 0; i < n; i++) soma += Number(d.charAt(i)) * (n + 1 - i)
    const resto = (soma * 10) % 11
    return resto === 10 ? 0 : resto
  }
  return digito(9) === Number(d.charAt(9)) && digito(10) === Number(d.charAt(10))
}
```

```ts
// lib/validacao/protocolo.ts — os únicos identificadores que podem ir em rota ou no link do suporte
export const REGEX_PROTOCOLO_CUPOM = /^C-\d{1,12}$/
export const REGEX_PROTOCOLO_RESGATE = /^BALY-\d{4}-\d{6,12}$/
export const REGEX_PROTOCOLO_LGPD = /^LGPD-\d{6,12}$/

export function protocoloCupomValido(valor: string): boolean {
  return REGEX_PROTOCOLO_CUPOM.test(valor)
}

export function protocoloValido(valor: string): boolean {
  return [REGEX_PROTOCOLO_CUPOM, REGEX_PROTOCOLO_RESGATE, REGEX_PROTOCOLO_LGPD].some((r) => r.test(valor))
}
```

```ts
// lib/validacao/datas.ts
import type { Dia } from '@/lib/servicos/tipos'

export function hojeEmSaoPaulo(): Dia {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

/** dd/mm/aaaa → AAAA-MM-DD, ou null se a data não existe. */
export function dataBrParaDia(valor: string): Dia | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(valor)
  if (m === null) return null
  const iso = `${m[3] ?? ''}-${m[2] ?? ''}-${m[1] ?? ''}`
  const data = new Date(`${iso}T12:00:00Z`)
  return !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === iso ? iso : null
}

export function idade(nascimento: Dia, hoje: Dia): number {
  const anos = Number(hoje.slice(0, 4)) - Number(nascimento.slice(0, 4))
  return hoje.slice(5) < nascimento.slice(5) ? anos - 1 : anos
}
```

```ts
// lib/formatos/datas.ts — toda data mostrada sai daqui, no fuso de São Paulo
import type { Ts } from '@/lib/servicos/tipos'

const DATA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})
const DATA_HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

export function formatarData(ts: Ts): string {
  return DATA.format(new Date(ts))
}

export function formatarDataHora(ts: Ts): string {
  return DATA_HORA.format(new Date(ts))
}
```

```ts
// lib/validacao/esquemas.ts — Zod só para UX; a mensagem de cada regra é um CodigoErro
import { z } from 'zod'
import { ehCodigoErro } from '@/lib/mensagens'
import type { CodigoErro } from '@/lib/servicos/tipos'
import { cpfValido } from '@/lib/validacao/cpf'

export const esquemaEntrar = z.object({
  email: z.email({ error: 'email_invalido' }),
  senha: z.string().min(1, { error: 'credenciais_invalidas' }),
})

export const esquemaSenha = z
  .string()
  .refine((v) => v.length >= 8 && /[a-z]/i.test(v) && /\d/.test(v), { error: 'senha_fraca' })

export const esquemaCpf = z.string().refine(cpfValido, { error: 'cpf_invalido' })

/** Celular opcional: vazio vale; preenchido, 11 dígitos (sem máscara). */
export const esquemaCelular = z.string().refine((v) => v === '' || /^\d{11}$/.test(v), { error: 'celular_invalido' })

/** Motivo livre da equipe (abrir por protocolo, sinalizar a conta, cancelar resgate): 10 a 200 caracteres. */
export const esquemaMotivoLivre = z
  .string()
  .trim()
  .min(10, { error: 'motivo_obrigatorio' })
  .max(200, { error: 'motivo_obrigatorio' })

/** Converte as falhas do Zod em { campo: código }, para a tela mostrar com mensagem(). */
export function errosPorCampo(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
): Partial<Record<string, CodigoErro>> {
  const erros: Partial<Record<string, CodigoErro>> = {}
  for (const issue of issues) {
    const campo = String(issue.path[0] ?? '')
    if (erros[campo] === undefined && ehCodigoErro(issue.message)) erros[campo] = issue.message
  }
  return erros
}
```

### A.2 Foto do cupom (`lib/cupom/`, só no cliente)

```ts
// lib/cupom/prepararFoto.ts
/** Contrato K8: JPEG, lado maior até 2.000 px, até `max_bytes` (3 MB). O servidor não decodifica a imagem e recusa
 * lado maior que 2.048 px (`foto_grande`) ou JPEG sem cabeçalho de dimensões (`foto_corrompida`). */
export const LADO_MAXIMO = 2000
const QUALIDADES = [0.85, 0.75, 0.65] as const
const REDUCAO = 0.8
const TENTATIVAS = 4

export type FotoPreparada =
  | { ok: true; blob: Blob; bytes_original: number; largura: number; altura: number }
  | { ok: false; erro: 'foto_tipo_invalido' | 'foto_grande' | 'foto_corrompida' }

async function decodificar(arquivo: Blob): Promise<ImageBitmap | HTMLImageElement | null> {
  try {
    return await createImageBitmap(arquivo, { imageOrientation: 'from-image' })
  } catch {
    const url = URL.createObjectURL(arquivo)
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      return img
    } catch {
      return null // HEIC fora do Safari, arquivo que não é imagem
    } finally {
      URL.revokeObjectURL(url)
    }
  }
}

function paraJpeg(canvas: HTMLCanvasElement, qualidade: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob(resolve, 'image/jpeg', qualidade)
  })
}

/** Redimensiona (lado maior ≤ 2.000 px) e regrava em JPEG até caber em maxBytes. O canvas não copia EXIF nem GPS. */
export async function prepararFoto(arquivo: File, maxBytes: number): Promise<FotoPreparada> {
  if (arquivo.type !== '' && !arquivo.type.startsWith('image/')) return { ok: false, erro: 'foto_tipo_invalido' }
  const fonte = await decodificar(arquivo)
  if (fonte === null) return { ok: false, erro: 'foto_tipo_invalido' }
  const canvas = document.createElement('canvas')
  try {
    const largura = fonte instanceof HTMLImageElement ? fonte.naturalWidth : fonte.width
    const altura = fonte instanceof HTMLImageElement ? fonte.naturalHeight : fonte.height
    const ctx = canvas.getContext('2d')
    if (ctx === null || largura === 0 || altura === 0) return { ok: false, erro: 'foto_corrompida' }
    // Nunca crie um canvas do tamanho original: a escala já nasce limitada ao lado máximo.
    let escala = Math.min(1, LADO_MAXIMO / Math.max(largura, altura))
    for (let tentativa = 0; tentativa < TENTATIVAS; tentativa++) {
      canvas.width = Math.max(1, Math.floor(largura * escala))
      canvas.height = Math.max(1, Math.floor(altura * escala))
      ctx.drawImage(fonte, 0, 0, canvas.width, canvas.height)
      for (const qualidade of QUALIDADES) {
        const blob = await paraJpeg(canvas, qualidade)
        if (blob?.type !== 'image/jpeg') return { ok: false, erro: 'foto_corrompida' }
        if (blob.size <= maxBytes) {
          return { ok: true, blob, bytes_original: arquivo.size, largura: canvas.width, altura: canvas.height }
        }
      }
      escala *= REDUCAO
    }
    return { ok: false, erro: 'foto_grande' }
  } finally {
    if (!(fonte instanceof HTMLImageElement)) fonte.close()
    canvas.width = 0 // libera a memória do canvas (Safari)
    canvas.height = 0
  }
}
```

```ts
// lib/cupom/enviarFoto.ts — ÚNICO lugar que conhece o formato do PUT (a confirmar na integração, §11)
export async function enviarFoto(urlUpload: string, foto: Blob): Promise<boolean> {
  try {
    const resposta = await fetch(urlUpload, {
      method: 'PUT',
      body: foto,
      headers: { 'content-type': 'image/jpeg' },
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(30_000),
    })
    return resposta.ok
  } catch {
    return false // nunca registre a URL
  }
}
```

```ts
// trecho do passo de foto (Client Component do assistente; o mesmo no reenvio)
async function aoEscolherFoto(arquivo: File) {
  const token = tokenTurnstile.current // de aoMudar do widget do passo (cupom url: o único Turnstile do cupom)
  if (token === null) {
    mostrarErro(mensagem('captcha_invalido'))
    return
  }
  const url = await urlFotoAcao(token) // 1. cupom url
  turnstile.current?.reiniciar() // token de uso único: a próxima foto pede outro
  if (!url.ok) {
    mostrarErro(mensagem(url.erro))
    return
  }
  const foto = await prepararFoto(arquivo, url.dados.max_bytes) // 2. no aparelho: ≤ 2.000 px, JPEG, ≤ 3 MB
  if (!foto.ok) {
    mostrarErro(mensagem(foto.erro))
    return
  }
  if (!(await enviarFoto(url.dados.url_upload, foto.blob))) {
    mostrarErro(FALHA_ENVIO_FOTO) // 3. PUT direto; texto local (novo)
    return
  }
  processamento.current = processarFotoAcao(url.dados.foto_id) // 4. só o foto_id; dispara sem esperar
  definirFoto({ foto_id: url.dados.foto_id, previa: URL.createObjectURL(foto.blob), antes: foto.bytes_original, depois: foto.blob.size })
  irParaProximoPasso()
}
```

### A.3 Leitor de QR, ajuda visual da moderação e QR do TOTP

**Versão conferida:** `barcode-detector` **3.2.3** (README e `dist/es/*.d.ts` no unpkg, 24/10/2026): o subcaminho `barcode-detector/ponyfill` exporta `BarcodeDetector` (`new BarcodeDetector({ formats: ['qr_code'] })`, `detect(imagem)` → `[{ rawValue, format, boundingBox, cornerPoints }]`, estático `getSupportedFormats()`) e reexporta do `zxing-wasm/reader` `prepareZXingModule`, `ZXING_WASM_VERSION` e `ZXING_WASM_SHA256` (`setZXingModuleOverrides` está obsoleto). O `zxing-wasm` fixado é o **3.1.6**, cujo `.wasm` se chama `zxing_reader.wasm` (em `dist/reader/`); sem o `locateFile`, ele é baixado do jsDelivr. Se instalar outra versão, confira de novo esses nomes.

```ts
// lib/qr/leitorQr.ts — só no cliente, importado sob demanda (passo 1 do cupom e M5 da moderação)
export interface Detector {
  detect(fonte: ImageBitmapSource): Promise<{ rawValue: string }[]>
}
interface ConstrutorNativo {
  new (opcoes: { formats: string[] }): Detector
  getSupportedFormats(): Promise<string[]>
}

export async function criarDetector(): Promise<Detector> {
  const Nativo = (globalThis as typeof globalThis & { BarcodeDetector?: ConstrutorNativo }).BarcodeDetector
  if (Nativo !== undefined && (await Nativo.getSupportedFormats()).includes('qr_code')) {
    return new Nativo({ formats: ['qr_code'] })
  }
  // Reserva em WebAssembly (barcode-detector 3.2.3): `ponyfill` não mexe no objeto global.
  const { BarcodeDetector, prepareZXingModule } = await import('barcode-detector/ponyfill')
  prepareZXingModule({
    overrides: {
      // O .wasm vem do nosso domínio (public/wasm/), nunca do jsDelivr.
      locateFile: (caminho: string, prefixo: string) => (caminho.endsWith('.wasm') ? `/wasm/${caminho}` : prefixo + caminho),
    },
  })
  return new BarcodeDetector({ formats: ['qr_code'] })
}

export async function lerDaFoto(imagem: Blob, detector: Detector): Promise<string | null> {
  const bitmap = await createImageBitmap(imagem)
  try {
    const [primeiro] = await detector.detect(bitmap)
    return primeiro?.rawValue ?? null
  } finally {
    bitmap.close()
  }
}

export async function lerDaCamera(video: HTMLVideoElement, detector: Detector, sinal: AbortSignal): Promise<string | null> {
  while (!sinal.aborted) {
    if (video.readyState >= 2) {
      const [primeiro] = await detector.detect(video)
      if (primeiro !== undefined) return primeiro.rawValue
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  return null
}

/** Moderação (M5): baixa a foto de novo, só na memória, para a ajuda visual. Qualquer falha (CORS, rede) = null. */
export async function lerDaUrl(url: string, detector: Detector, sinal: AbortSignal): Promise<string | null> {
  try {
    const resposta = await fetch(url, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: sinal })
    if (!resposta.ok) return null
    return await lerDaFoto(await resposta.blob(), detector)
  } catch {
    return null // nunca registre a URL nem o erro
  }
}

export function iphoneInstalado(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean }
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
  return ios && (nav.standalone === true || matchMedia('(display-mode: standalone)').matches)
}
```

```ts
// lib/qr/lerChaveDoQr.ts — K1: extrai a chave do texto do QR NO APARELHO; o texto nunca sai daqui
// PROVISÓRIO: na integração, o corpo passa a chamar o `lerQr` de @baly/core (o mesmo código da CLI), com esta assinatura.
import { REGEX_CHAVE } from '@/lib/validacao/chave'

export type LeituraQr = { ok: true; chave: string } | { ok: false; erro: 'qr_nao_reconhecido' | 'qr_homologacao' }

const TAMANHO_MAXIMO = 1024 // o mesmo TAMANHO_MAXIMO_QR do lerQr de @baly/core
const NAO_RECONHECIDO: LeituraQr = { ok: false, erro: 'qr_nao_reconhecido' }

/** v1: parâmetro `chNFe` (ambiente em `tpAmb`); v2 e v3: `p=<chave>|<versão>|<ambiente>|…`. Só parâmetro de 1º nível. */
function extrair(parametros: URLSearchParams): { bruta: string; ambiente: string | undefined } | null {
  const v1 = parametros.getAll('chNFe')
  const p = parametros.getAll('p')
  if (v1.length === 1 && p.length === 0) {
    const amb = parametros.getAll('tpAmb')
    return { bruta: v1[0] ?? '', ambiente: amb.length === 1 ? amb[0] : undefined }
  }
  if (p.length === 1 && v1.length === 0) {
    const [bruta = '', versao, ambiente] = (p[0] ?? '').split('|')
    return (versao === '2' || versao === '3') && ambiente !== undefined ? { bruta, ambiente } : null
  }
  return null // parâmetro ausente ou repetido
}

/** A URL do QR nunca é aberta; versão, ambiente e os outros parâmetros são descartados aqui. Ambiente 2 = homologação. */
export function lerChaveDoQr(texto: string): LeituraQr {
  if (texto.length > TAMANHO_MAXIMO) return NAO_RECONHECIDO
  let parametros: URLSearchParams
  try {
    parametros = new URL(texto.trim()).searchParams
  } catch {
    return NAO_RECONHECIDO
  }
  const extraido = extrair(parametros)
  if (extraido === null) return NAO_RECONHECIDO
  const chave = extraido.bruta.trim().toUpperCase()
  if (!REGEX_CHAVE.test(chave)) return NAO_RECONHECIDO
  return extraido.ambiente === '2' ? { ok: false, erro: 'qr_homologacao' } : { ok: true, chave }
}
```

```ts
// lib/qr/conferirQr.ts — ajuda visual da moderação (M5): o resultado não é gravado nem enviado
import { validarChave } from '@/lib/validacao/chave'

export type ConferenciaQr = 'confere' | 'outra_nota' | 'nao_lido'

const CANDIDATA = /[0-9]{6}[A-Z0-9]{12}[0-9]{26}/g

/** Procura chaves válidas no texto do QR (v1, v2 ou v3) e compara com a chave do cupom. O texto nunca é mostrado. */
export function conferirQr(textoQr: string | null, chave: string): ConferenciaQr {
  if (textoQr === null) return 'nao_lido'
  const validas = [...textoQr.toUpperCase().matchAll(CANDIDATA)]
    .map((m) => m[0])
    .filter((c) => validarChave(c) === null)
  if (validas.includes(chave)) return 'confere'
  return validas.length > 0 ? 'outra_nota' : 'nao_lido'
}
```

```ts
// lib/equipe/qrTotp.ts — Q3: o QR do TOTP vem pronto do servidor (`qr_svg`); a tela só exibe e descarta
/** O mesmo teto do servidor: o SVG do Auth tem um retângulo por módulo (~400 KB medidos no dev em 25/10). */
const TAMANHO_MAXIMO = 1_000_000

/**
 * Devolve a URL `data:` para um <img>. Dentro de <img>, o SVG não executa script nem carrega nada externo.
 * Nunca insira o SVG no DOM. Formato inesperado → null (a tela mostra erro_interno).
 */
export function srcQrTotp(qrSvg: string): string | null {
  const valor = qrSvg.trim()
  if (valor.length === 0 || valor.length > TAMANHO_MAXIMO) return null
  if (valor.startsWith('data:image/svg+xml')) return valor
  return valor.includes('<svg') ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(valor)}` : null
}
```

- O `.wasm` vai para `public/wasm/zxing_reader.wasm` por um script de cópia (sem `postinstall`), da **mesma versão** do `zxing-wasm` que o `barcode-detector` instalado fixa (confira `ZXING_WASM_VERSION`), com o SHA-256 conferido contra `ZXING_WASM_SHA256`. Nunca de CDN.

### A.4 Turnstile (`components/seguranca/Turnstile.tsx`)

```tsx
'use client'

import Script from 'next/script'
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'

interface OpcoesTurnstile {
  sitekey: string
  action: string
  language: string
  callback: (token: string) => void
  'expired-callback': () => void
  'error-callback': () => void
}

declare global {
  interface Window {
    turnstile?: {
      render(el: HTMLElement, opcoes: OpcoesTurnstile): string
      reset(id: string): void
      remove(id: string): void
    }
  }
}

/** As 7 ações do contrato (§4.2). O nome vai dentro do token e o servidor confere (nomes a confirmar, §11). */
export type AcaoTurnstile =
  | 'cadastro'
  | 'reenviar_codigo'
  | 'entrar'
  | 'recuperar'
  | 'admin_entrar'
  | 'cupom_url'
  | 'resgate'
  | 'endereco'
  | 'lgpd_baixar'
  | 'perfil'
export interface TurnstileControle { reiniciar(): void }

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

/** Em formulário, o widget cria o campo oculto `cf-turnstile-response`. Fora de formulário (passo de foto), use `aoMudar`. */
export function Turnstile(props: {
  acao: AcaoTurnstile
  aoMudar?: (token: string | null) => void
  ref?: Ref<TurnstileControle>
}) {
  const { acao, aoMudar, ref } = props
  const caixa = useRef<HTMLDivElement>(null)
  const widget = useRef<string | null>(null)
  const avisar = useRef(aoMudar)
  const [scriptPronto, setScriptPronto] = useState(false)

  useEffect(() => {
    avisar.current = aoMudar
  })

  useEffect(() => {
    const api = window.turnstile
    const el = caixa.current
    if (scriptPronto && api !== undefined && el !== null && widget.current === null) {
      widget.current = api.render(el, {
        sitekey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '',
        action: acao,
        language: 'pt-br',
        callback: (token) => {
          avisar.current?.(token)
        },
        'expired-callback': () => {
          avisar.current?.(null)
        },
        'error-callback': () => {
          avisar.current?.(null)
        },
      })
    }
    return () => {
      if (widget.current !== null) window.turnstile?.remove(widget.current)
      widget.current = null
    }
  }, [scriptPronto, acao])

  useImperativeHandle(ref, () => ({
    reiniciar() {
      if (widget.current !== null) window.turnstile?.reset(widget.current)
      avisar.current?.(null)
    },
  }))

  return (
    <>
      <Script
        src={SCRIPT}
        strategy="afterInteractive"
        onReady={() => {
          setScriptPronto(true)
        }}
      />
      <div ref={caixa} className="min-h-[65px]" />
    </>
  )
}
```

### A.5 Cálculo da cartela (puro, testável com Vitest)

```ts
// lib/cartela/selos.ts
export type EstadoSelo = 'usado' | 'confirmado' | 'em_analise' | 'vazio'

export function estadoDoSelo(i: number, c: { usados: number; acumulado: number; em_analise: number }): EstadoSelo {
  if (i <= c.usados) return 'usado'
  if (i <= c.acumulado) return 'confirmado'
  if (i <= c.acumulado + c.em_analise) return 'em_analise'
  return 'vazio'
}

/** Quantas cartelas de 200 selos mostrar ("Cartela 2" acima de 200). */
export function quantidadeDeCartelas(c: { acumulado: number; em_analise: number }): number {
  return Math.max(1, Math.ceil((c.acumulado + c.em_analise) / 200))
}
```

### A.6 Risco na moderação (puro)

```ts
// lib/moderacao/risco.ts — rótulo do risco (contrato §1.3). Quem decide se a página é obrigatória é o servidor.
export type NivelRisco = 'baixo' | 'medio' | 'alto'

/** Risco alto: score de 40 ou mais (o limiar é parâmetro do servidor; mudou lá, muda aqui). Médio: de 30 a 39. */
export const RISCO_ALTO = 40
export const RISCO_MEDIO = 30

export function nivelRisco(score: number): NivelRisco {
  if (score >= RISCO_ALTO) return 'alto'
  return score >= RISCO_MEDIO ? 'medio' : 'baixo'
}
```
