---
name: cli-backend
description: Camada de serviços, CLI de testes e portão de fim de fase do Vai de Baly (BRIEFING D27, D28; plano §4.3 e §8). Use ao criar ou alterar comandos `pnpm cli …`, serviços em packages/core, sessões de participante e de admin na CLI, dados de teste, cenários de ataque (`pnpm cli ataque …`), ao rodar o portão de segurança de uma fase ou ao escrever o relatório de fim de fase.
---

# CLI e camada de serviços

**Por que existe:** nas fases 0 a 8 não há telas. Toda regra de negócio fica em `packages/core` e é exercitada,
testada e **atacada** pela CLI. Nas fases 9 a 11, o site usa **os mesmos serviços**: nada de regra duplicada na tela.

## 1. Estrutura

- `packages/core/<área>/`: serviços puros em TypeScript (entrada validada com Zod, autorização, chamada às funções SQL,
  integrações). **Não sabem se quem chama é a CLI ou o site.**
- `apps/cli/`: só interpreta argumentos, chama o serviço e formata a saída. Argumentos com `node:util` `parseArgs`;
  executada pelo Node 24 (TypeScript direto). Dependência nova só pela skill `dependencias-seguras`.
- `apps/cli/ataques/`: cenários de ataque por fase (`fase1-rls-outro-participante.ts`…), cada um retorna
  **passou/bloqueado** com evidência.

## 2. Convenções dos comandos

- Forma: `pnpm cli <área> <ação> [--opções]` (ex.: `pnpm cli cupom enviar --chave … --foto … --itens trad:2,limao:1`).
- Saída legível por padrão; `--json` para testes e scripts. Código de saída 0 = sucesso, ≠ 0 = erro.
- **Nunca imprimir:** segredos, tokens, CPF completo, e-mail completo de terceiros, URL assinada, caminho de foto, chave
  de acesso completa de terceiros (use os 6 últimos dígitos).
- Comandos que apagam ou alteram em massa exigem `--confirmar` **e** a confirmação do responsável no chat.
- Mensagens de erro iguais às do produto (mesmo arquivo de mensagens que o site vai usar).

## 3. Identidade na CLI

- **Participante:** `pnpm cli conta entrar --perfil <nome>` faz login real no Supabase Auth; a sessão fica em
  `%LOCALAPPDATA%\baly-cli\sessoes\<perfil>.json` (fora do projeto, nunca no Git) e expira como no site. Comandos de
  participante usam **essa sessão** (RLS valendo). **Nunca a chave secreta.**
- **Admin/auditor:** mesma lógica, com papel em `admin_roles` e **MFA** (`--totp <código>`); sem `aal2`, recusado.
- **Serviço (jobs, SEFAZ, Storage):** chave secreta só dentro dos serviços que precisam, nunca exposta a comando de usuário.
- **Dados de teste:** contas e cupons criados por `pnpm cli seed …` ficam marcados (`origem = 'teste'`) para a limpeza
  da Fase 11. Fotos e cupons reais do responsável **não** vão para o repositório.

## 4. Ambiente (D28)

- Até a Fase 11, a CLI roda contra o **projeto de produção**, que ainda não é público.
- Depois do lançamento: variável `APP_ESTAGIO=lancado` → a CLI **recusa** comandos destrutivos e de seed em produção e
  passa a apontar para a homologação por padrão.

## 5. Portão de fim de fase (obrigatório)

1. **Testes:** `pnpm typecheck`, `pnpm lint`, `pnpm test`, pgTAP; todos verdes.
2. **Ataque:** rodar os cenários da fase (plano §8, coluna "Portão") com `pnpm cli ataque fase<N>` e, à mão, os que
   não forem automatizáveis. **Todo ataque precisa ser bloqueado.** Cada falha encontrada → correção → novo teste.
3. **Banco e dependências:** `supabase db lint`, Security Advisor e Performance Advisor sem alertas novos;
   `pnpm audit --prod` sem alta/crítica.
4. **Revisão:** skills `revisao-de-codigo` e `seguranca-web` sobre o diff da fase.
5. **Relatório da fase** (no chat e em `relatorios/fase-<N>.md`):

```markdown
# Relatório da Fase N: <nome>
## Feito
## Testes (números: passaram / falharam)
## Ataques (cenário → resultado → correção)
## Vulnerabilidades encontradas e corrigidas
## Pendências e riscos
## O que preciso de você para a Fase N+1 (do GUIA-MANUAL.md)
```

6. Esperar o **"ok"** do responsável. Não começar a fase seguinte sem ele nem sem as entregas listadas no guia.
