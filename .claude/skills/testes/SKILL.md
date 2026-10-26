---
name: testes
description: Estratégia e padrões de teste do Vai de Baly com TDD. Use ao escrever, corrigir ou revisar testes; ao implementar regra de negócio ou de segurança nova; ao criar testes pgTAP de RLS e funções SQL (D34, sessões com tests.sessao()), a matriz de chamada direta, os roteiros de aceite em --json, personas sintéticas com IP e aparelho, fotos JPEG montadas em bytes, testes Vitest de lib (chave NFC-e, CPF, máscaras, schemas, cripto, tratamento da foto), testes de concorrência, testes E2E com Playwright (etapa das telas), testes de carga com k6, ou ao configurar o CI.
---

# Testes

## 1. Ciclo TDD para regra de negócio e segurança

1. **Vermelho:** escreva o teste que descreve a regra e **veja falhar pelo motivo certo**. No sprint, os nomes dos
   testes são o aceite da spec (`specs/`): todos vistos falhar antes do código.
2. **Verde:** a menor mudança que faz passar.
3. **Refatorar** com os testes verdes.

Bug corrigido = teste que reproduz o bug **antes** da correção (skill `debug-sistematico`).

**Proibido:** apagar, pular (`.skip`, `.only` esquecido), afrouxar asserção ou trocar o esperado pelo obtido para
"passar". Teste instável é bug: investigar, não repetir até passar.

## 2. Onde cada coisa é testada

| Camada | Ferramenta | O que cobre |
|---|---|---|
| Banco | **pgTAP** (`pnpm cli banco testar`; no CI, `supabase test db`) | RLS (dono, outro usuário, anônimo, cada papel), funções de escrita da D34 (sessão própria, alheia, encerrada, equipe > 8 h), constraints, gatilhos do livro-razão, transições de status, invariantes |
| Lógica pura | **Vitest** | Chave de acesso (DV mód. 11 com ASCII − 48, DV do CNPJ, UF, AAMM, `tpEmis`, modelo), leitura do QR v1/v2/v3, CPF, máscaras, schemas Zod, `cripto/` (AAD trocado faz a decifração falhar), tratamento da foto em bytes (`foto/`: assinatura, SOF, segmentos, EOI, SHA-256), sinais e score |
| Serviços | **Vitest + Supabase** | Serviços de ponta a ponta com sessão real, **matriz de chamada direta**, ataques de foto, **concorrência** (resgate, limite diário, aprovação, fila, cadastro com o mesmo CPF) |
| Aceite | **Roteiros da CLI** (`pnpm cli roteiro <n> --json`) | Os 4 fluxos do plano de 7 dias §8, com personas novas |
| Ponta a ponta | **Playwright** (etapa das telas) | Fluxos do protótipo em celular (375×812) e desktop |
| Carga | **k6** (antes do lançamento) | Cenários da skill `escala-e-carga` |

**Banco de verdade, não *mock*,** em tudo que envolve RLS, sessão, transação ou constraint. *Mocks* só para serviços
externos (ViaCEP, BrasilAPI, push, provedor de e-mail). Turnstile: chaves de teste oficiais da Cloudflare (o segredo
de teste **sempre aprova**, então na semana só dá para provar "sem token → recusado").

**Onde roda:** esta máquina não tem Docker. Local, os testes rodam contra o `BalySummer` (só dados sintéticos; banco
compartilhado entre as frentes: testes que reservam a fila inteira rodam fora das janelas dos roteiros). No CI, um
Supabase local por execução (`supabase start`: Auth, PostgREST e Storage).

**E-mail no dev:** o Send Email Hook descarta a mensagem; o código vem do comando em `apps/cli/src/dev/`
(`generateLink`). Cadastros em massa vão direto pela API de administração.

## 3. Testes obrigatórios (plano de 7 dias §6; v2.0 Apêndice B)

Cada item do §6 do plano de 7 dias vira pelo menos um teste automatizado. Os de maior risco:
- **Matriz de chamada direta:** com os JWTs de 2 participantes, de 1 auditor `aal1` e de 1 auditor `aal2`, cada
  função de escrita pelo PostgREST → recusada; serviço com sessão alheia ou encerrada → recusado; sessão da equipe
  com mais de 8 h → recusada.
- **Invariantes (pgTAP):** nenhuma função de escrita executável por `authenticated`; nenhuma função de `service_role`
  usa `auth.uid()` ou `auth.jwt()`; gatilhos de imutabilidade ligados (`tgenabled`); GRANTs previstos por tabela e
  coluna (`table_privs_are`); `anon` não lê dado privado.
- **Auth:** `/signup` e `/recover` sem token → recusados; serviço sem token do Turnstile → recusado; 31º `/verify` em
  5 min → 429; `IpConfiavel` forjado não muda a chave do limite; chave legada → 401; `/graphql/v1` → 404.
- **Cadastro:** dois cadastros com o mesmo CPF, inclusive simultâneos → só o 1º que **confirmar** fica com ele;
  respostas e tempos iguais; pendente vencido não reserva CPF.
- **Cupom:** chave inválida (DV, DV do CNPJ, `tpEmis`, mês futuro ou fora do período, número zero, modelo ≠ 65,
  homologação) → recusada; alfanumérica válida → aceita; QR v1, v2 e v3 (inclusive contingência) aceitos pelo
  parser; o endereço da página oficial vem de `consulta_uf` pela UF da chave; a URL do QR do cliente não fica em
  coluna nenhuma.
- **6º cupom do dia recusado**, inclusive com 2 envios simultâneos partindo de 4; mesma chave por outra conta
  barrada; 1 reenvio só por "foto ilegível", pelo protocolo e só com foto nova (itens congelados); mesma foto →
  `reenvio_mesma_foto`.
- **Fotos** (Vitest com bytes montados à mão): PDF, SVG e PNG renomeados, JPEG sem SOF ou com lado > 2.048 px,
  segmento com tamanho além do fim, foto com GPS (APP1), bytes depois do EOI → recusados ou limpos; arquivo de 5 MB e
  mesmo caminho processado duas vezes → recusados; listar a pasta de outro → vazio; URL de leitura depois de 61 s →
  recusada.
- **Moderação:** auditor no próprio cupom, em cupom de conta ligada, abrindo por protocolo sem motivo, decidindo sem
  ver a foto, acima de 90 decisões por hora ou aprovando sem `confere` um cupom com página obrigatória → tudo
  recusado; "Próximo cupom" sorteia só entre os 10 primeiros da fila (risco, depois idade); a gestão não modera;
  aprovar credita os pontos **congelados**; 12 aprovações simultâneas → 1 crédito; correção só para menos.
- **Resgate:** 200 resgates simultâneos para 10 unidades → exatamente 10; conta bloqueada ou sinalizada não resgata;
  resgate nasce em `solicitado` e só a logística aprova (`solicitado` → `aprovado`); cancelar devolve os pontos.
- **Dados cifrados:** `cpf_enc` não contém o CPF; trocar o AAD faz a decifração falhar.
- **Marco Civil:** login, envio, resgate e decisões geram linha em `access_logs`, deduplicada por hora.
- **Livro-razão** rejeita `update`/`delete`.
- **Teste nunca chega à produção:** o CI falha se o `config.toml` base habilitar o hook de e-mail ou trouxer segredo
  literal; o lint proíbe `generateLink` em `packages/core`; o comando de `apps/cli/src/dev/` recusa projeto fora da
  lista.

## 4. Padrões

**pgTAP (modelo em `supabase-postgres/sql-modelos.md`):**
- Leitura com RLS: simular o usuário com `request.jwt.claims` + `set local role authenticated`.
- Escrita (D34): sessões criadas por **`tests.sessao()`** (migração `d34_infra`); `authenticated` recebe `42501`;
  `service_role` com sessão alheia é recusado e com a própria passa.
- Um arquivo por assunto em `supabase/tests/`; testar **acesso permitido e negado**. O `BalySummer` já tem dados de
  teste: o teste confere **só o que ele mesmo cria** (`where at = now()`), nunca totais do banco inteiro.
  Exceção aceita (26/10, `025_consistencia_global`): **igualdades** que valem para quaisquer dados, como saldo =
  soma do livro-razão por usuário e estoque reservado ou entregue = contagem de resgates por prêmio. Nunca contagem ou
  total esperado.
- Função de escrita nova entra nas matrizes de `000_invariantes` no mesmo PR.

**Personas sintéticas** (harness da frente M em `apps/cli/src/ataques/`):
- **novas a cada execução**, cada uma com **IP e aparelho sintéticos** (`IpConfiavel` próprio): sem isso, todas as
  personas da mesma máquina viram "conta ligada" e o roteiro muda de resultado;
- CPF gerado com DV válido, e-mail `@teste.local`, marcação de teste; **nunca dado real**;
- sessão real pelo serviço (`conta entrar`, `admin entrar`); TOTP de teste por RFC 6238 com `node:crypto`, sem pacote,
  sem imprimir o segredo (o Auth tolera ±30 s: relógio da máquina sincronizado);
- o verify do TOTP **apaga as outras sessões `aal1`** do mesmo usuário: na matriz, um usuário para `aal1` e outro
  para `aal2`;
- o validador do Auth recusou `@teste.local` no `signUp` direto (Dia 0; com o hook ligado, confirmar no Dia 1); o
  limite de 2 e-mails por hora do projeto vale mesmo com o hook: cadastros em massa só pela API de administração.

**Fotos JPEG montadas em bytes** na hora (SOI, APP0, SOF, SOS, dados, EOI), sem precisar de QR legível (o servidor
não decodifica nem lê o QR), **nunca baixadas da internet**: foto válida, foto com APP1 (EXIF e GPS) e COM, foto com
bytes depois do EOI e os arquivos hostis do §3.

**Fixtures:** geradores de chave de acesso válida **numérica e alfanumérica** (letras nas posições 7–18, DV módulo 11
com ASCII − 48, CNPJ com DV válido: as chaves de teste antigas têm CNPJ inválido) e de URLs de QR v1, v2 e v3.

**Concorrência (Vitest), sempre pelo serviço, com a sessão de cada persona** (chamar a função SQL direto é recusado
pela D34). Forma ilustrativa; os nomes reais são os da spec:

```ts
test('estoque não fica negativo com resgates simultâneos', async () => {
  const premio = await criarPremio({ estoque: 10, pontos: 30 })
  const personas = await criarPersonasComSaldo(200, 30)          // IP e aparelho sintéticos por persona
  const resultados = await Promise.allSettled(
    personas.map((p) => pedirResgate(p.sessao, p.contexto, { premioId: premio.id, idem: crypto.randomUUID() })),
  )
  const sucessos = resultados.filter((r) => r.status === 'fulfilled' && r.value.ok)
  expect(sucessos).toHaveLength(10)
  expect(await estoqueDisponivel(premio.id)).toBe(0)
})
```

**Roteiros de aceite** (`apps/cli/src/roteiros/`): `pnpm cli roteiro <1-4> --json` imprime cada passo e o
resultado; personas novas e fotos montadas a cada execução; a saída vai colada no PR e o CI repete toda noite.

**Playwright (etapa das telas):** seletores por papel e texto acessível; fluxos do protótipo; código de e-mail obtido
no ambiente de teste, nunca na produção; perfis iPhone (WebKit) e Android de entrada; o **modo instalado do iPhone** e
o iOS antigo à mão; `@axe-core/playwright` (pacote pela skill `dependencias-seguras`).

**Ensaios de contingência (antes do lançamento):** desligar e religar `captcha_ativo`, ligar e desligar
`modo_instabilidade`, trocar o SMTP para a reserva, restaurar backup e uma foto copiada. Resultado registrado.

## 5. CI (GitHub Actions)

- Bloqueia o merge: `tsc --noEmit`, ESLint (com as regras de segurança: `dbAdmin` fora do servidor, `generateLink`
  em `packages/core`), Prettier, Vitest, `supabase db reset` + `supabase test db`, `supabase db lint`,
  `pnpm audit --prod` (alta/crítica), instalação com `--frozen-lockfile`.
- Job com `supabase start` (Auth, PostgREST e Storage locais) que roda a **matriz de chamada direta** e os
  **roteiros em `--json`** em todo PR e toda noite (`schedule:`).
- Falha se uma migração aplicada for alterada; teste do `config.toml` (nada de hook de e-mail nem segredo literal na
  base).
- Toda noite: conferência das migrações aplicadas no `BalySummer` contra os arquivos da `main`.
- Actions fixadas por SHA (skill `dependencias-seguras`). Playwright no *preview* e k6 entram na etapa das telas e
  antes do lançamento.

## 6. Antes de dizer "pronto"

Rode a suíte afetada e informe o resultado real (quantos passaram, quais falharam, com a saída). Se não deu para
rodar algo (ex.: sem Docker para o Supabase local), diga isso explicitamente.
