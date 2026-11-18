# Vai de Baly: instruções para o Claude

Hotsite nacional de pontos da Baly: comprou → cadastrou o cupom (QR + **foto** + itens) → **auditor humano decide**
(foto, QR lido da foto, sinais e, quando há gatilho, a página oficial da nota) → pontuou → resgatou. **Sem SEFAZ**
(D30). Campanha de ~4 meses, meta de **100 mil participantes** (D33), picos de mídia de até ~1.000 req/s. Dados
pessoais (CPF, e-mail, celular, endereço, fotos de cupom): LGPD se aplica.

**Agora (06/11):** backend e front integrados em `apps/web` (Next.js 16), a partir do front do colega, que fica
**exatamente igual** (plano em `specs/ARQUITETURA-WEB.md`). **Regulamento oficial** da Baly alinhado na S-09
(`specs/S-09-regulamento-e-faixas.md`): catálogo do Anexo I, teto de 200 pontos por CPF, faixas de brinde automáticas
sem débito, NFC-e e NF-e; o participante confirma cada brinde e a postagem é em até 30 dias da confirmação. **O
regulamento é publicado sem alteração e não é questionado por nós** (decisão do responsável; única exceção, de 08/11:
o 13.8, com um e-mail que não é o SAC da Baly, saiu da página, e o PDF vs1 ainda o traz: P-268). **Próximo passo: a
produção**, num projeto novo na organização da Baly e só pelos workflows, na ordem de `specs/PRODUCAO.md`; o
repositório passa para o GitHub da Baly.

**Documentos (ler antes de mudar regra de negócio):**
- `PLANO-DESENVOLVIMENTO-v3-7-dias.md` (v3.0): **fonte da verdade da semana**: escopo (§3), regras que não mudam (§4),
  arquitetura e D34 (§5), segurança e guardrails (§6), frentes e método (§7), dias e roteiros (§8), "depois" (§9),
  decisões (§13).
- `PLANO-DESENVOLVIMENTO.md` (**v2.0, definitivo**): plano completo e roteiro do "depois": D30–D43 (§1), correções
  AC-1 a AC-37 (§3), escala (§4), SEG-n (§6), BD-n (§7), antifraude (§8), LGPD (§9), operação (§10), aceite
  (Apêndice B). Na semana, o plano de 7 dias prevalece onde divergem (ex.: sem auditor sênior, login só por e-mail).
- `BRIEFING.md` (v2.2): D1–D29, M1–M7, V1–V36. Vale **exceto** onde o v2.0 muda (§1.2: SEFAZ, Resend, D28…).
- `specs/S-NN-*.md`: as 8 specs da semana e o contrato das telas (tela → serviços → campos → erros).
- `prototipo-baly.html`: fonte da verdade de telas, textos e comportamento (exceto o Apêndice A.2 do v2.0).
- `GUIA-MANUAL.md` (v2.0): tarefas manuais do responsável e o que pedir à Baly, com datas.
- **`specs/PENDENCIAS.md`: lista única de pendências** (ver regra de ouro 18).
- `PLANO-DESENVOLVIMENTO-v1.4.md`: **arquivado**, só consulta.
- Planos, briefing e `revisoes/` ficam **fora do Git**: numa worktree, leia-os em `C:\Users\jay\Documents\Baly\`.

**Stack (travada até o fim da campanha):** Next.js **16.x** (App Router, TypeScript estrito; **só depois do design**)
em **Node 24** na Vercel (`gru1`, Skew Protection, Observability Plus) · **pnpm 11** (workspace: `packages/core`,
`apps/cli`, depois `apps/web`) · Supabase (`sa-east-1`, **Postgres 17**, chaves `sb_publishable_`/`sb_secret_`,
GRANTs explícitos): Postgres + RLS, Auth (e-mail + senha, código de 10 dígitos, CAPTCHA, TOTP na equipe), Storage,
`pg_cron` · **Dev:** `BalySummer` (Free) · **Produção:** projeto novo na org da Baly (Pro), só pelo CI (D37) ·
**E-mail:** SMTP do Auth para os códigos e para a confirmação do resgate, alternável por `SMTP_PROVEDOR` (decisão de
09/11): o Google Workspace da Baly como principal (`nao-responda@promobaly.com.br`, só senha de app; relay ~10 mil por
dia, Gmail comum ~2 mil) e a Resend de reserva (`smtp.resend.com`, gratuita: 100 por dia); a troca é do responsável
(`specs/PRODUCAO.md` (a)5C; MCP da Resend nunca ligado no agente; no dev, sem e-mail real) · Turnstile da Cloudflare (gratuito e sem limite de desafios; a Baly cria a conta e o
widget de promobaly.com.br; a mesma chave secreta vai no serviço e no CAPTCHA do Supabase Auth, que só aceita Turnstile ou
hCaptcha; reCAPTCHA descartado por custo: 10 mil verificações grátis por mês) · Web Push · Sentry · Zod · CSS puro com tokens (sem Tailwind; fontes OFL do colega: Montserrat e Fira
Sans) · `BarcodeDetector` nativo (QR no navegador)
· foto tratada em TypeScript puro, **sem decodificar imagem no servidor** (S1) · Vitest, pgTAP, Playwright, k6.

---

## Modo de trabalho: sprint de 7 dias só de backend (substitui as Fases 2 a 6 do v2.0)

1. **Início:** a spec da tarefa (spec de 1 página em `specs/`) está aprovada e o Dia 0 (§2) entregou o que ela pede?
   Se faltar algo, **peça e não comece** a parte que depende disso. O aceite da spec é a lista de testes, vistos falhar
   antes do código; regra fora da spec: pergunte (regra 16).
2. **Regra de negócio só no core.** Toda regra de negócio fica em `packages/core` e é exercitada pela **CLI**
   (`pnpm cli <área> <ação> --opções`) e por testes automáticos. O `apps/web` é só adaptador: Server Actions montam a
   entrada campo a campo e chamam `@/lib/servicos` (server-only), que chama o core; nenhuma regra mora na tela.
3. **CLI:** entra com a **sessão real do usuário** (conta de teste); **o serviço confere a sessão, e só ele usa a
   chave secreta**. Comando de equipe exige papel, TOTP e sessão de no máximo 8 h. Saída legível e `--json`; nunca
   imprime segredo, código de e-mail, segredo TOTP, CPF completo, URL assinada ou caminho de foto. Sessões em
   `%LOCALAPPDATA%\baly-cli\sessoes\<frente>\`, só de contas de teste.
4. **Frentes com posse de arquivos** (worktree de um dia, da `main` atualizada, com `pnpm install`); fora da sua,
   não edite: peça à dona. `COMANDOS` da CLI e `mensagens` só recebem acréscimos, num bloco por frente.
   - **C** coordenador: boletim, integração, `db push`, semáforo do banco · `specs/`, `CLAUDE.md`, `.claude/`.
   - **B** banco: migrações 1 a 5 e pgTAP, **única que cria migração** e roda `--ensaiar`; implementa um dia à frente
     de quem usa (pedidos num arquivo) · `supabase/**`.
   - **A** conta → painel → resgate: núcleo (`serviço()`, sessão, contexto, erros, `cripto/`, Turnstile), conta,
     equipe e MFA, resgate, prêmios, logística, estoque · `packages/core/src/{db,cripto,conta,admin,resgate}` e
     `package.json` (**única que adiciona pacote**).
   - **U** cupom → leituras: `nfce/`, `foto/`, cupom em passos, cartela, históricos, regras, catálogo ·
     `packages/core/src/{nfce,foto,cupom,leituras}`.
   - **M** testes → moderação: personas, matriz, ataques, roteiros, moderação, painel, auditoria ·
     `apps/cli/src/{ataques,roteiros}` e `packages/core/src/moderacao`.
5. **Checkpoints antes de cada PR** (§7.3): testes da spec vermelho → verde; `pnpm typecheck && pnpm lint &&
   pnpm format:check && pnpm test`; `--ensaiar` se houver migração (só a B); matriz de chamada direta se tocar função
   SQL ou serviço de escrita; `/code-review` (e `/security-review` em sessão, função SQL, Auth ou foto) sem achado
   grave aberto; saída do roteiro colada no PR. PR de até ~400 linhas, sem contar os testes.
6. **Cadência (§7.4):** revisão do responsável às 18:00 (uma janela por dia, um PR por frente), e merge pelo Claude só depois do "ok" dele (o `gh pr merge` pede a aprovação a cada vez); `db push` só pelo coordenador, da `main` limpa,
   às 13 h e às 18 h. Se atrasar, cai só o que a spec marca como "pode cair", **nunca** testes nem os itens do §6.
7. **Ambiente (D37, substitui a D28):** o `BalySummer` é o desenvolvimento (Free, **só dados sintéticos**) e **nunca
   vira produção**. A produção será um projeto novo na org da Baly, criado e alterado só pelo CI. Nenhuma credencial
   de produção existe nesta máquina. **Agente de IA nunca dispara nem aprova os workflows de produção** e não recebe,
   lê nem usa credencial dela: quem dispara é o responsável (`RESPONSAVEIS` nos workflows), pelo `specs/PRODUCAO.md`.

---

## Regras de ouro

1. **Entenda antes de mudar.** Leia o fluxo inteiro (CLI → serviço → função SQL → RLS) antes de editar. Para bug,
   ache a causa raiz antes de propor correção (skill `debug-sistematico`).
2. **Plano curto antes de mudança grande.** Fora do que a spec aprovada cobre, mais de ~3 arquivos ou qualquer
   migração: descreva o plano e os riscos primeiro. Mudanças pequenas, focadas, um assunto por vez.
3. **O cliente é hostil; toda escrita passa pelo servidor (D34).** A CLI (e depois a tela) entra com a sessão real
   do usuário; o serviço confere a sessão, e só ele usa a chave secreta. Todo serviço segue: Zod → Turnstile →
   `SessaoVerificada` → papel → limite → função SQL → erro mapeado. Do cliente nunca vêm `user_id`, pontos, custos,
   estoque, status, URL ou caminho de foto.
4. **O banco é a última linha de defesa.** RLS e GRANT de coluna em toda tabela (leitura). Escrita só por função
   `SECURITY DEFINER` (`search_path = ''`) executável **só por `service_role`**, que confere `p_user_id` +
   `p_session_id` no banco. `UNIQUE`/`CHECK`/`FOR UPDATE` nas regras críticas. Saldo nunca recebe `UPDATE`: é a soma
   do livro-razão.
5. **Segredos só no servidor.** Nunca em `NEXT_PUBLIC_*`, código, log, Sentry, commit, saída da CLI ou mensagem de
   erro. Credenciais do dev num único arquivo fora do repositório (`BALY_ENV_FILE`; até ele existir, o `.env.local`):
   nunca abrir nem imprimir. Segredo do Turnstile só por variável de ambiente, nunca literal no `config.toml`.
6. **Sem dado pessoal em log, URL, analytics ou erro.** CPF, celular e endereço cifrados; CPF buscado por HMAC. Na
   semana, **só dados sintéticos** (CPF gerado com DV, e-mail `@teste.local`, fotos geradas com o QR da chave);
   nunca dado real nem foto da internet. `C:\Users\jay\baly-segredos\` não é aberto pelo agente.
7. **Nunca invente pacote, API, função, coluna ou flag.** Na dúvida, leia os tipos, o código ou a documentação oficial.
   Dependência nova só pela skill `dependencias-seguras` (e só a frente A mexe no `package.json`).
8. **Teste junto com o código.** Regra de negócio ou de segurança nova = teste que falharia sem ela (pgTAP para RLS e
   funções; matriz de chamada direta para escrita). Nunca apague, pule ou enfraqueça um teste para fazê-lo passar.
9. **Verifique antes de dizer "pronto".** `tsc`, lint, testes e o fluxo rodando de verdade pela CLI (o roteiro em
   `--json`). Relate falhas como são, com a saída. "Deve funcionar" não é verificação.
10. **Performance é padrão, não ajuste final.** Sem cascata de `await`, índice em toda coluna de filtro/RLS,
    estatísticas incrementais, listas por cursor (a API devolve no máximo 1.000 linhas). Na etapa das telas: páginas
    públicas estáticas e nenhuma consulta ao banco por visita anônima.
11. **Nunca desligue uma proteção para "fazer funcionar":** RLS, CAPTCHA, confirmação de e-mail, CSP, rate limit,
    Turnstile, `strict` do TypeScript, `any`, `@ts-ignore`, `eslint-disable`, `--no-verify`, `--force`. Se uma
    proteção bloqueia, o problema está em outro lugar.
12. **Migração aplicada é imutável.** Mudança de banco = nova migração (só a frente B), testada com pgTAP. Mudanças
    incompatíveis em duas etapas (expandir → migrar → contrair); assinatura antiga de função sai com `DROP`.
13. **Ambientes (D37).** O `BalySummer` nunca vira produção; a produção será um projeto novo, alterado só pelo CI.
    No dev, `db push` só pelo coordenador, e comando destrutivo (apagar dados, `db reset`, remover bucket) só com
    confirmação explícita do responsável. MCP do Supabase só leitura.
14. **Fidelidade ao protótipo.** Telas, textos e estados como em `prototipo-baly.html`; divergências só as do
    Apêndice A.2 do v2.0. Na semana, o protótipo define o contrato das telas (serviços de leitura e campos).
15. **Nada de sorte nas regras de premiação.** Nenhum sorteio, item surpresa ou aleatoriedade no prêmio (o
    enquadramento na SPA depende do parecer J1). A amostragem da auditoria é controle de qualidade e não muda prêmio.
    O sistema não sorteia nada: a cor do ioiô de cada faixa é definida pela Promotora (regulamento 8.3–8.6; D8, 04/11).
16. **Conflito com segurança, LGPD ou regulamento → pare e pergunte.** Não decida sozinho uma regra de negócio.
17. **O auditor humano decide (D30).** Sem SEFAZ. Nenhum sinal automático aprova ou reprova; a única exceção possível
    é a A2, desligada e só por decisão registrada da gestão. O endereço da página oficial vem de `consulta_uf` (ou do
    impresso no cupom), com "copiar chave"; a URL do QR enviada pelo cliente nunca é guardada nem aberta.
18. **Pendência nunca fica só na conversa.** Todo item aberto (relatório de agente, revisão, CI, pedido entre frentes,
    decisão adiada) entra na hora em `specs/PENDENCIAS.md` com número, dono e prazo. Ao resolver, marque `[x]` com data
    e onde foi resolvido; nunca apague. O coordenador relê o arquivo no começo e no fim de cada dia e cita no boletim o
    que venceu. Agente de frente devolve suas pendências no relatório, e o coordenador as registra.

---

## Armadilhas já mapeadas (v2.0 §3 e §4; plano de 7 dias §1 e §6)

- **NFC-e e NF-e:** chave **alfanumérica** (posições 7–18, DV com ASCII − 48); QR **v1, v2 e v3** só da NFC-e; modelos
  65 (tpEmis 1, 4, 9) e 55 (tpEmis 1 a 7, decisão de 04/11: o auditor confere a foto do DANFE); validar
  também DV do CNPJ, `tpEmis`, mês (no período, não futuro) e número > 0. As chaves de teste antigas têm CNPJ
  inválido (AC-29).
- **Supabase Auth:** com a chave secreta, o Auth **pula o próprio CAPTCHA** (o serviço valida o Turnstile; o CAPTCHA
  do Auth barra só as chamadas diretas); sem SMTP próprio, só **2 e-mails por hora** no projeto, e o Send Email Hook
  **não** tira esse limite (Dia 0), mas o PATCH em `rate_limit_email_sent` pela Management API funciona sem SMTP (no dev,
  100 por hora desde 25/10); `generateLink` não envia e-mail, devolve o código e **cria usuário** com *magic
  link*; confirmar uma conta pendente pelo *magic link* **apaga a senha** dela (Auth, notado em 17/11): o atalho do dev
  confirma pelo link de `signup`, com a senha, como o código da produção; com o hook ligado, o *payload* traz o código (a função não grava nada); **time-box de sessão só no Pro** (as
  8 h da equipe são conferidas no banco); o verify do TOTP **apaga as outras sessões `aal1`** do mesmo usuário;
  `/verify` não tem CAPTCHA; um `config push` com o `config.toml` desalinhado **desfaz** configurações do Auth; Auth
  pelo servidor sempre com `Sb-Forwarded-For` derivado do `IpConfiavel`. Resultados do Dia 0 em `specs/dia-0/`.
- **Supabase banco e API:** tabela sem `GRANT` não aparece na API; a API devolve no máximo **1.000 linhas**; com
  `service_role`, `auth.uid()` e `auth.jwt()` são **nulos**; `revoke` deixa a assinatura antiga viva (use `DROP`);
  Free: **500 MB** de banco e pausa por inatividade; `@supabase/ssr` **não é HttpOnly** por padrão; backup **não
  inclui fotos**; disco dos servidores pequenos esgota; `pg_cron` em **UTC**; `pg_dump` só pelo pooler.
- **Driver `postgres.js` (CLI e ataques):** um texto JSON num parâmetro `::jsonb` é serializado de novo e chega ao
  banco como string, não como lista ou objeto: passe o valor com `sql.json(valor)` (no Dia 3, todo envio de cupom dos
  ataques voltou `items_invalid` por isso).
- **Fotos:** decodificador de imagem no servidor já deu RCE (`sharp` por SVG, libwebp): por isso **o servidor não
  decodifica** (S1): assinatura JPEG, dimensões pelo SOF, metadados removidos por segmento e hashes, em TypeScript
  puro. Quem decodifica é o navegador (do participante ao comprimir, do auditor ao ver).
- **Vercel (etapa das telas):** resposta máxima de **4,5 MB**; Spend Management pode **pausar o site**; logs de 1 dia
  sem Observability Plus; `proxy.ts` só com `matcher` restrito; CSP com nonce desliga o cache estático; teste de carga
  e OWASP CRS do firewall só no Enterprise.
- **E-mail (Resend, 08/11):** o gratuito para em **100 por dia**; o Pro tem **50 mil por mês** e, com o
  *pay-as-you-go* desligado, o envio **para** quando a cota acaba (os códigos de cadastro param junto). Limite de **10
  envios por segundo** por equipe, também pelo SMTP. O 1º dia de mídia pode gerar de 14 mil a 28 mil códigos: plano
  antes da mídia (P-214); domínio novo precisa de **2 a 4 semanas de aquecimento**.
- **Agente de IA:** as regras de `deny` do `.claude/settings.json` evitam acidentes, mas **não seguram subprocesso**
  (`node -e`, `grep -r`); rodando a CLI, o agente tem o poder das credenciais do dev. A barreira real: o dev só tem
  dado sintético e não há credencial de produção na máquina.
- **iPhone:** câmera ao vivo falha com o site instalado (usar foto do QR); cookies criados por JS duram 7 dias.
- **Legal:** registros de acesso por **6 meses** (Marco Civil); pareceres pendentes sobre SPA, ECA Digital e
  publicidade infantil (J1, J4, J8).
- **Nada de:** chaves legadas, Node < 24, npm/yarn, `@zxing/browser`, Actions por tag, `select` sem limite em
  exportação, `apps/web` fora da branch do front, `sharp` ou decodificador de imagem no servidor, `auth.uid()` em função de `service_role`, função de escrita para
  `authenticated`, `userId: string` solto no serviço, autorização por `user_metadata`, `generateLink` fora de
  `apps/cli/src/dev/`.

---

## Skills deste projeto (`.claude/skills/`)

| Skill | Quando usar |
|---|---|
| `cli-backend` | Comandos da CLI, `serviço()`, sessões da CLI, personas, roteiros de aceite, matriz de chamada direta, checkpoints antes do PR, relatório |
| `seguranca-web` | Auth endurecido, Turnstile, `IpConfiavel`, sessão, papéis e MFA, link oficial da nota, segredos, validação, rate limit, APIs externas; CSP e cookies na etapa das telas |
| `supabase-postgres` | Tabelas, migrações, RLS, D34 (`private.sessao_valida`, `private.papel`, `private.audit`), funções SQL, índices, travas, `pg_cron`, consultas lentas |
| `upload-foto-cupom` | Foto do cupom: compressão no navegador, URL de upload, tratamento sem decodificar (assinatura, SOF, metadados, hashes), buckets, URL de leitura de 60 s, retenção; QR no navegador |
| `testes` | Testes (pgTAP com `tests.sessao()`, Vitest, matriz, roteiros `--json`, Playwright, k6), personas sintéticas, fotos geradas, TDD, concorrência |
| `escala-e-carga` | Capacidade para 100 mil, picos de mídia, disco do banco, k6, limites do Supabase/Vercel/e-mail, Spend Management, aquecimento do e-mail, runbook |
| `lgpd-dados-pessoais` | CPF, e-mail, celular, endereço, fotos, consentimentos, exportação/exclusão, retenção, logs, registros de acesso (Marco Civil), ECA Digital, transferência internacional, exportação fiscal |
| `debug-sistematico` | Qualquer bug, teste falhando ou comportamento inesperado |
| `revisao-de-codigo` | Antes de concluir uma tarefa, revisar um diff ou PR |
| `dependencias-seguras` | Antes de adicionar, atualizar ou remover pacote (pnpm) ou de mexer em workflows do GitHub Actions |
| `nextjs-performance` | (Etapa das telas) Páginas, componentes, cache, bundle, imagens, fontes, Core Web Vitals |
| `ui-prototipo` | (Etapa das telas; na semana, só o contrato das telas) Fidelidade ao protótipo, tokens, acessibilidade, mobile-first |
| `go-live` | Só por comando (`/go-live`): checklist de lançamento e de semana de mídia |

---

## Mapa do projeto

**Existe hoje (Fases 0 e 1):**

```
packages/core/src/config/        variáveis de ambiente: validação com Zod, nunca expõe valores
packages/core/src/diagnostico/   serviço do `pnpm cli diagnostico` (ferramentas, arquivo de ambiente, Supabase, MCP)
packages/core/src/db/            clientes Supabase (publicável e secreto), sem sessão guardada
packages/core/src/catalogo/      leitura do catálogo público
apps/cli/src/main.ts             entrada da CLI: carrega o arquivo de ambiente e despacha `<área> [<ação>]`
apps/cli/src/comandos/           um arquivo por comando; registrar em COMANDOS no main.ts
apps/cli/src/ataques/            cenários de ataque (`fase0.ts`, `fase1.ts`…); `ambiente.ts` cria dados de teste e
                                 sessões simultâneas; registrar em comandos/ataque.ts
apps/cli/src/saida.ts            único ponto de escrita no terminal (o lint proíbe `console`)
apps/cli/src/banco/              executor de pgTAP sem Docker (conexão com TLS conferido, leitura de TAP, ensaio de migração)
scripts/supabase.ts              atalho `pnpm supabase …`: repassa à CLI só o token e a senha do banco
supabase/config.toml             configuração da Supabase CLI
supabase/migrations/             migrações (aplicadas são imutáveis)
supabase/tests/                  pgTAP: `000_invariantes` (RLS, matriz de GRANTs e de funções) + um arquivo por assunto
supabase/certs/                  autoridade certificadora da Supabase (pública), usada para conferir o TLS do banco
.github/                         CI (Actions por SHA), CODEOWNERS, Dependabot
.github/workflows/producao*.yml  produção (banco e Auth; primeiro de cada cargo): só o responsável dispara, nunca um agente
apps/cli/src/producao/           comandos `producao …`: só no Actions, a partir da `main`, e recusam o ref do dev
specs/PRODUCAO.md                roteiro da produção, na ordem: contas, segredos, Vercel, DNS, workflows e teste de fumaça
```

**Entra na semana** (plano de 7 dias §5): as pastas das frentes (Modo de trabalho, item 4), mais
`apps/cli/src/dev/` (só desenvolvimento: código de e-mail por `generateLink`, recusa projeto que não seja o
`BalySummer`) e `specs/`. Em `packages/core/src/db/`: `authSessao` (só Auth, com `Sb-Forwarded-For`), `dbUsuario`
(leitura com RLS) e `dbAdmin` (funções `service_role` e Storage; *server-only*, o lint proíbe fora do servidor).
**Na integração (31/10):** `apps/web/` (do colega), `e2e/` e, antes da mídia, `k6/`. O projeto separado de fotos
(AC-18) não existe mais: o servidor não decodifica imagem. O código roda direto no Node 24 (sem build): imports relativos com extensão `.ts`, sem `enum`
nem *parameter properties* (`erasableSyntaxOnly`).

**Banco:** Fase 1, uma migração por assunto: `fundacao` (privilégios negados por padrão, papéis, `audit_log`,
`settings`) · `contas` (`profiles`, `consents`, `private.access_logs`, avisos) · `catalogo` (`products`,
`reward_products`, `rejection_reasons`) · `cupons` (chave NFC-e, `receipts`, fotos) · `pontos_e_resgates`
(`points_ledger`, `balances`, `redemptions`, moderação e resgate). **Na semana (só a B):** `d34_infra` (Dia 1) →
`cupom_v2` (Dia 2) → `moderacao_v2` e `resgate_v2` (Dia 3) → `participante_leituras` (Dia 4).

**Convenções do banco que os testes impõem** (`supabase/tests/000_invariantes.test.sql`; D34):
- **leitura** por GRANT de coluna + RLS (o participante pode chamar a API direto); coluna interna (risco, sinais,
  situação antifraude, hashes) fica fora do GRANT, e a equipe lê por função;
- **escrita só por `service_role`:** a função recebe `p_user_id` + `p_session_id` e confere no banco com
  `private.sessao_valida(uid, sid)` (sessão em `auth.sessions`, do usuário; na equipe, criada há menos de 8 h) e
  `private.papel(uid, sid, papéis…)` (`admin_roles` + `aal` + TOTP recente; a mesma função serve à RLS; substitui o
  `has_role`);
  `private.audit(p_actor not null, …)`; nenhuma função de `service_role` usa `auth.uid()` ou `auth.jwt()`; nenhuma
  função de escrita executável por `authenticated`; gatilhos de imutabilidade ligados (`tgenabled`);
- papéis: auditor (todos do mesmo nível, **sem auditor sênior**), logística, gestão e leitura; desde a `gestao_audita`
  (12/11) a gestão também modera cupons e confere resgates (as 15 funções aceitam 'auditor' e 'gestao'; `private.papel`
  continua sem hierarquia e as faixas seguem só do auditor administrador);
  todo auditor edita prêmios e pontos (com histórico, auditoria e alerta à gestão); uma conta por pessoa;
- tabela interna vai no schema `private` (sem acesso pela API);
- recusa que precisa deixar rastro (limite de tentativas, chave repetida) é **devolvida** (`{ok:false, motivo}`), não
  lançada: uma exceção desfaria o próprio registro;
- ordem fixa de travas (v2.0 BD-04): perfil → cupom ou resgate (por id) → produto de resgate → saldo → estatísticas;
- o `BalySummer` já tem dados de teste: teste pgTAP confere **só o que ele mesmo cria** (`where at = now()`), com
  sessões criadas por `tests.sessao()`, nunca totais do banco inteiro.

**Fluxos críticos e onde moram** (cada domínio converte as próprias funções para a D34):
- **Cupom** (U, `cupom_v2`): `cupom checar-chave` (`check_receipt_key`) → `cupom url` (caminho do servidor em
  `uploads_emitidos`) → `cupom processar` (tratamento sem decodificar; `register_receipt_photo`, que passa a confiar só no GRANT)
  → `cupom enviar` (`submit_receipt`: pontos lidos uma vez, limite diário de 100 só antiabuso sob trava, cadastro até
  `cadastro_fim`, recusa com 200 pontos, sinais e score).
- **Moderação** (M, `moderacao_v2`): `claim_next_receipt` (sorteio entre os 10 primeiros da fila única, por risco e
  idade, com filtro por sinal) / `claim_receipt` (por protocolo, com motivo) / `release_receipt` / `review_receipt`
  (teto de 90 por hora, foto vista, correção só para menos, página `confere` quando obrigatória).
- **Brindes por faixa** (S-09, `brindes_por_faixa`): a aprovação credita até o teto de 200 e concede, sob trava, cada
  faixa ativa atingida (uma por CPF, sem débito; `aguardando_endereco` até o endereço do perfil, cifrado e definido com
  senha); ativar faixa concede retroativamente; o `redeem` antigo responde `resgate_desativado`; logística confere e
  envia em até 30 dias (`advance_redemption` / `cancel_redemption`); CPFs impedidos só pelo administrador
  (`admin_roles.adm`).
- **Conta** (A, `d34_infra`): `create_profile` (na confirmação, quando o CPF é reservado), `log_access_srv`,
  `rate_hit_srv`.

## Comandos

```bash
pnpm cli diagnostico    # confere versões, arquivo de ambiente, Supabase e MCP (--json para testes)
pnpm cli ataque fase0   # cenários de ataque: cada um precisa sair "bloqueado" (rodar antes de todo push)
pnpm cli ataque fase1   # corridas (estoque, saldo, limite diário…) e API anônima; grava dados de teste no projeto
pnpm cli produtos listar  # catálogo como o site público vê
pnpm cli seed --participantes 5  # participantes de teste com saldo e cupom na fila
pnpm cli roteiro 2 --json  # roteiro de aceite (1 conta, 2 cupom e moderação, 3 resgate, 4 reprovação); a partir do Dia 2
pnpm cli <área> <ação>  # comandos da semana: plano de 7 dias §3 (conta, cupom, moderacao, resgate, logistica, admin…)
pnpm typecheck          # tsc --noEmit
pnpm lint               # ESLint (typescript-eslint, regras estritas com tipos)
pnpm format:check       # Prettier (pnpm format corrige)
pnpm test               # Vitest
pnpm audit --prod --audit-level high   # vulnerabilidades; `pnpm audit signatures` confere as assinaturas
pnpm supabase <args>    # Supabase CLI do projeto com as credenciais do dev
pnpm supabase db lint --linked          # linter do banco no projeto ligado
pnpm cli banco testar                   # pgTAP no projeto ligado (cada arquivo roda numa transação e é desfeito)
pnpm cli banco testar --ensaiar         # só a frente B, com o semáforo: aplica as pendentes na mesma transação
pnpm supabase db push --linked --yes    # só o coordenador, a partir da `main` limpa, nas janelas
```

**Ciclo de uma migração** (só a frente B; sem Docker aqui: `supabase start`, `test db` e `db reset` só no CI):
`pnpm supabase migration new <nome>` → SQL + teste pgTAP → `pnpm cli banco testar --ensaiar` até ficar verde → PR →
o coordenador aplica (`db push`) depois do merge → `pnpm cli banco testar` → Security e Performance Advisor (MCP só
leitura) → matrizes de `supabase/tests/000_invariantes.test.sql`. O Security Advisor acusa o lint 0029 para função
`security definer` chamável por `authenticated`: esperado **só** para as funções de leitura da matriz (e o aviso de
RLS sem política nas tabelas de `private`).
