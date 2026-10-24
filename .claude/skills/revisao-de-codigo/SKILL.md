---
name: revisao-de-codigo
description: Revisão de código antes de concluir qualquer tarefa no Vai de Baly. Use ao terminar uma implementação, antes de commit ou PR, ao revisar um diff ou PR de outra pessoa, ou quando o usuário pedir revisão, auditoria ou "confere se está certo". Cobre correção, segurança, RLS, concorrência, LGPD, performance, testes, migrações e fidelidade ao protótipo.
---

# Revisão de código

Revise **o diff inteiro** (`git diff` / `git diff main...HEAD`), lendo o contexto ao redor de cada mudança, não só as
linhas alteradas. Para cada achado: arquivo:linha, o problema, o cenário concreto em que quebra e a correção.
Ordene do mais grave ao menos grave. Não invente problema para ter o que dizer; se está bom, diga que está bom.

## 1. Correção
- [ ] Faz o que a tarefa pede, nos casos normais **e** nos de borda (vazio, zero, máximo, repetido, fuso de São Paulo).
- [ ] Erros tratados com mensagem do protótipo; nenhum erro engolido.
- [ ] Tipos sem `any`, `as` forçado, `!` não justificado, `@ts-ignore`.

## 2. Segurança (skill `seguranca-web`)
- [ ] Todo serviço novo: Zod → Turnstile → `SessaoVerificada` → papel → limite → função SQL → erro mapeado; Server
      Action e Route Handler (etapa das telas) são só adaptadores.
- [ ] Nada de `user_id`, pontos, preço, estoque, status, URL ou caminho de foto vindo do cliente; nenhuma função
      recebe `userId: string` solto; o `IpConfiavel` só nasce no adaptador.
- [ ] `dbAdmin` só no servidor; `generateLink` só em `apps/cli/src/dev/`; nada de teste que possa chegar à produção
      (chaves de teste do Turnstile, hook de descarte, segredo literal no `config.toml`).
- [ ] A CLI não segura a chave secreta nem imprime segredo, código, segredo TOTP, URL assinada ou caminho de foto.
- [ ] Nenhum segredo no cliente (`NEXT_PUBLIC_*`), em log ou em resposta.
- [ ] Sem `dangerouslySetInnerHTML`, filtro PostgREST interpolado, `fetch` de URL do usuário.
- [ ] Turnstile conferido no servidor nas ações sensíveis; cookies de sessão e de aparelho criados pelo servidor e
      `HttpOnly`; `proxy.ts` sem ampliar o `matcher`; CSP sem `'unsafe-inline'`/`'unsafe-eval'` novos.
- [ ] Workflow novo em `.github/`: Actions por SHA, `permissions` mínimas, segredos só no job que usa.

## 3. Banco (skill `supabase-postgres`)
- [ ] Tabela nova com RLS, GRANT de coluna e políticas mínimas; escrita só por função (D34).
- [ ] Função de escrita: `security definer`, `search_path = ''`, `p_user_id` + `p_session_id` conferidos
      (`private.sessao_valida`; `private.papel` na equipe), `private.audit(p_actor)`, `execute` só para `service_role`,
      **sem `auth.uid()`/`auth.jwt()`**; assinatura antiga apagada com `DROP`; função nova nas matrizes.
- [ ] Papéis: sem auditor sênior; a gestão não audita; conflito de interesse e controles da moderação no banco.
- [ ] Regras de limite/saldo/estoque/aprovação dentro da transação, com trava (na ordem fixa) e constraint.
- [ ] Migração só da frente B (e só ela roda `--ensaiar`); ninguém roda `db push` fora do coordenador.
- [ ] Índices para os filtros, FKs e colunas de RLS novas.
- [ ] Migração nova (nunca edição de migração aplicada); mudança incompatível em etapas.
- [ ] `GRANT` explícito e mínimo na tabela nova; nada que dependa de mais de 1.000 linhas pela API; horários de
      `pg_cron` em UTC; estatísticas incrementais em vez de recálculo completo.

## 4. Concorrência e fraude
- [ ] O que acontece com duplo clique, duas abas, 200 requisições simultâneas, requisição repetida?
- [ ] Idempotência onde gasta ou credita pontos.

## 5. LGPD (skill `lgpd-dados-pessoais`)
- [ ] Dado pessoal novo está no inventário, criptografado se for CPF/celular/endereço, mascarado na tela.
- [ ] Nada de PII em log, Sentry, URL, analytics ou props de Client Component.
- [ ] Ação logada nova (login, envio, resgate, decisão) grava o registro de acesso pelo `log_access_srv` (Marco
      Civil); exportação com CPF só para a gestão, auditada; só dados sintéticos no dev.

## 6. Performance (skills `nextjs-performance` e `escala-e-carga`)
- [ ] Sem `await` em cascata; sem N+1; sem `count(*)` por requisição.
- [ ] Página pública continua estática; dado pessoal não entra em cache compartilhado.
- [ ] Imports pesados com `import()` dinâmico; bundle sem regressão relevante.
- [ ] Respostas grandes (exportações) em *streaming*, nunca acima de 4,5 MB; consulta pesada nova não esgota a cota
      de disco do banco.

## 7. Testes (skill `testes`)
- [ ] Regra nova/bug corrigido tem teste que falharia sem a mudança (no sprint: os testes da spec, vistos falhar).
- [ ] Matriz de chamada direta rodada se tocou função SQL ou serviço de escrita; saída do roteiro do fluxo no PR.
- [ ] Nenhum teste apagado, pulado ou afrouxado.
- [ ] Suítes afetadas rodadas, com resultado informado.

## 8. Produto e UI (skill `ui-prototipo`)
- [ ] Tela, textos e estados iguais ao protótipo (ou à exceção do Apêndice A.2 do v2.0). Na semana de backend: o
      serviço entrega o que o contrato das telas pede (campos e erros).
- [ ] Funciona em 375 px; acessível por teclado; rótulos e foco visíveis.

## 9. Higiene
- [ ] Sem código morto, `console.log`, TODO sem dono, arquivos de debug, dados de demonstração.
- [ ] Nomes e estilo iguais ao código ao redor; comentários só onde o "porquê" não é óbvio.
- [ ] Dependência nova passou pela skill `dependencias-seguras` (e veio da frente A).
- [ ] Só arquivos da própria frente; PR de até ~400 linhas, sem contar os testes.

**Saída:** lista de achados por gravidade (bloqueia / deveria corrigir / sugestão) e, no fim, o que foi verificado e
como (testes rodados, fluxo executado). Se não deu para verificar algo, diga.
