/**
 * Valores da produção que o `supabase/config.toml`, os workflows de produção e os comandos `pnpm cli producao …`
 * precisam ter iguais. Os testes (`supabase/config-toml.test.ts`, `supabase/modelos-email.test.ts` e
 * `producao/workflows.test.ts`) conferem cada um contra os arquivos.
 */

/**
 * `project_id` de [remotes.producao] no config.toml: 20 letras, como um ref, para a Supabase CLI aceitar o arquivo, mas
 * de nenhum projeto. Só o workflow de produção o troca pelo ref de verdade, dentro do runner.
 */
export const MARCADOR_DO_REF_DE_PRODUCAO = 'trocadopeloworkflowx'

/**
 * E-mails por hora do Auth na produção (`[auth.rate_limit] email_sent`): 3.000 (decisão do responsável de 08/11), cerca
 * de 1 por segundo, bem abaixo dos 10 envios por segundo da Resend; o teto do mês do plano é a P-214.
 */
export const EMAILS_POR_HORA = 3000

/** Modelo de e-mail do Auth → arquivo em `supabase/templates/` (todos só com o código de 10 dígitos). */
export const MODELOS_DE_EMAIL = {
  confirmation: 'confirmacao.html',
  recovery: 'recuperacao.html',
  invite: 'convite.html',
  magic_link: 'codigo-de-acesso.html',
  email_change: 'troca-de-email.html',
  reauthentication: 'reautenticacao.html',
} as const

/** Os únicos workflows de onde os comandos `producao` rodam (conferido em `GITHUB_WORKFLOW_REF`). */
export const WORKFLOW_DE_PRODUCAO = '.github/workflows/producao.yml'
export const WORKFLOW_DO_PRIMEIRO_ADMIN = '.github/workflows/producao-primeiro-admin.yml'
