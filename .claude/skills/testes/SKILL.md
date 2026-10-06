---
name: testes
description: Estratégia e padrões de teste do Vai de Baly com TDD. Use ao escrever, corrigir ou revisar testes; ao implementar regra de negócio ou de segurança nova; ao criar testes pgTAP de RLS e funções SQL, testes Vitest de lib (chave NFC-e, CPF, máscaras, schemas, dHash), testes de integração e concorrência contra o Supabase local, testes E2E com Playwright (celular e desktop), testes de carga com k6, ou ao configurar o CI.
---

# Testes

## 1. Ciclo TDD para regra de negócio e segurança

1. **Vermelho:** escreva o teste que descreve a regra e **veja falhar pelo motivo certo**.
2. **Verde:** a menor mudança que faz passar.
3. **Refatorar** com os testes verdes.

Bug corrigido = teste que reproduz o bug **antes** da correção (skill `debug-sistematico`).

**Proibido:** apagar, pular (`.skip`, `.only` esquecido), afrouxar asserção ou trocar o esperado pelo obtido para
"passar". Teste instável é bug: investigar, não repetir até passar.

## 2. Onde cada coisa é testada

| Camada | Ferramenta | O que cobre |
|---|---|---|
| Banco | **pgTAP** (`supabase test db`) | RLS (dono, outro usuário, anônimo, cada papel), funções RPC, constraints, triggers do livro-razão, transições de status |
| Lógica pura | **Vitest** | Chave de acesso (DV mód. 11, UF, AAMM, modelo), leitura da URL do QR, CPF, máscaras, schemas Zod, cálculo de pontos, sinais de risco, dHash |
| Integração | **Vitest + Supabase local** | Server Actions de ponta a ponta, upload de foto, **concorrência** (resgate, limite diário, aprovação dupla, fila) |
| Ponta a ponta | **Playwright** | Fluxos do protótipo em viewport de celular (375×812) e desktop |
| Carga | **k6** | Cenários da skill `escala-e-carga` |

**Banco de verdade, não *mock*,** em tudo que envolve RLS, transação ou constraint. *Mocks* só para serviços externos
(Resend, BrasilAPI, ViaCEP, push) e Turnstile (chaves de teste oficiais da Cloudflare).

**Fases 0 a 8 (sem telas):** os testes de ponta a ponta são feitos pela **CLI** (`pnpm cli … --json`), e cada fase
tem cenários de **ataque** em `apps/cli/ataques/` (skill `cli-backend`). Nenhuma fase avança com ataque passando.
**SEFAZ:** testes usam respostas gravadas; consulta real só com chaves reais, uma vez por chave (skill `sefaz-nfce`).

## 3. Testes obrigatórios (plano §9)

Cada item do plano §9 vira pelo menos um teste automatizado. Os de maior risco:
- RLS: participante A não lê/altera nada de B; anônimo não lê nada privado; auditor não vê endereço.
- Mesma chave por outra conta é barrada; reenvio só pelo mesmo dono e com motivo que permite.
- 6º cupom do dia é recusado, **inclusive com 2 envios simultâneos partindo de 4**.
- Aprovar credita os pontos **congelados**; aprovar duas vezes credita uma vez.
- 200 resgates simultâneos para 10 unidades → exatamente 10.
- Foto com GPS sai sem EXIF; arquivo falso é recusado.
- Livro-razão rejeita `update`/`delete`.
- Chave com CNPJ alfanumérico válida é aceita; letra fora das posições 7–18 ou DV errado é recusada.
- GRANTs: cada tabela só tem as permissões previstas (pgTAP com `table_privs_are`); `anon` não lê dados privados.
- QR **v1, v2 e v3** (inclusive v3 em contingência) lidos pelo parser; ambiente de homologação recusado (V5).
- **QR da foto:** foto da nota certa → `confere`; foto de outra nota → `nao confere`; sem QR visível → `ilegivel` (V9).
- Exportação de **200 mil linhas** completa, sem corte em 1.000 linhas nem erro de 4,5 MB (V18).
- Contador de código: 5 erros para o mesmo e-mail, vindos de IPs diferentes, invalidam o código (V26).
- Server Action chamada sem token do Turnstile é recusada; com `captcha_ativo` desligado, passa com limites rígidos (V8, V28).
- `modo_instabilidade` ligado: páginas públicas no ar, app com aviso, envio e resgate pausados (V29).
- `access_logs` recebe uma linha por requisição logada, com IP criptografado; o job apaga o que passa de 6 meses (V27).
- Cookie de sessão `HttpOnly`/`Secure`; nada de token em `document.cookie` ou `localStorage` (V6).
- Visita a página pública não executa o `proxy.ts` (V19).

## 4. Padrões

**pgTAP:** modelo em `supabase-postgres/sql-modelos.md` (simular usuário com `request.jwt.claims` + `set local role
authenticated`). Um arquivo por tabela/função em `supabase/tests/`. Testar **acesso permitido e negado**.

**Concorrência (Vitest + Supabase local):**

```ts
test('estoque não fica negativo com resgates simultâneos', async () => {
  const produto = await criarProdutoDeResgate({ estoque: 10, pontos: 30 })
  const clientes = await criarParticipantesComSaldo(200, 30)
  const resultados = await Promise.allSettled(
    clientes.map((c) => c.rpc('redeem', { p_reward_id: produto.id, p_idem: crypto.randomUUID(), /* … */ })),
  )
  const sucessos = resultados.filter((r) => r.status === 'fulfilled' && !r.value.error)
  expect(sucessos).toHaveLength(10)
  expect(await estoqueDisponivel(produto.id)).toBe(0)
})
```

**Fixtures:** geradores de chave de acesso válida **numérica e alfanumérica** (letras nas posições 7–18, DV módulo 11
com ASCII − 48; o `makeKey` do protótipo só gera numérica), **URLs de QR v1, v2 e v3**, CPF válido, foto JPEG com e
sem GPS, **foto de cupom com QR legível da mesma chave e de outra chave** e foto sem QR, em `tests/fixtures/`. Dados
sempre fictícios.

**Playwright:**
- Seletores por papel e texto acessível (`getByRole('button', { name: 'Enviar cupom' })`), nunca por classe CSS.
- Fluxos: cadastro → código (lido do Inbucket/Mailpit do Supabase local) → cartela; envio de cupom com foto de
  fixture → moderação aprova → selos na cartela; reprovação → reenvio; resgate → status no histórico.
- Rodar contra o *preview* da Vercel no CI.
- Perfis de aparelho: iPhone (WebKit) e Android de entrada; o **modo instalado do iPhone** e o iOS antigo são testados
  à mão na matriz de aparelhos (Playwright não emula o modo instalado).
- **Acessibilidade automática** com `@axe-core/playwright` nas telas principais (complementa a auditoria NBR 17225,
  que é manual; pacote passa pela skill `dependencias-seguras`).

**Ensaios de contingência (Fases 7 e 10):** desligar e religar `captcha_ativo`, ligar e desligar `modo_instabilidade`,
trocar o SMTP para o reserva, restaurar backup e uma foto copiada. Resultado registrado.

## 5. CI (GitHub Actions)

Bloqueia o merge: `tsc --noEmit`, ESLint, Vitest, `supabase db reset` + `supabase test db`, `supabase db lint`,
Playwright no *preview*, `pnpm audit --prod` (alta/crítica), instalação com `--frozen-lockfile`. Actions fixadas por
SHA (skill `dependencias-seguras`). k6 roda sob demanda antes de go-live e de semanas de mídia, com *bypass* no
firewall da Vercel para os IPs do teste.

## 6. Antes de dizer "pronto"

Rode a suíte afetada e informe o resultado real (quantos passaram, quais falharam, com a saída). Se não deu para
rodar algo (ex.: sem Docker para o Supabase local), diga isso explicitamente.
