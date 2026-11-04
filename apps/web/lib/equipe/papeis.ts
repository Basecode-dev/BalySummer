/**
 * Que botões a tela **mostra** para o papel que o servidor devolveu em `equipe.eu` (guia do front §6.11: esconder o
 * que o papel não tem). Não é controle de acesso: **quem barra é o serviço** (o banco confere papel, `aal2`, TOTP
 * recente e as 8 h em cada ação). O papel nunca é escolhido no cliente.
 */
type Papeis = readonly string[]

const tem = (papeis: Papeis, ...algum: readonly string[]) => papeis.some((p) => algum.includes(p))

/** T2: repor estoque (logística e gestão). */
export const podeRepor = (papeis: Papeis) => tem(papeis, 'logistica', 'gestao')

/** G8: ajustar o estoque total (auditor e gestão). */
export const podeAjustar = (papeis: Papeis) => tem(papeis, 'auditor', 'gestao')

/**
 * G5 a G9: criar, ativar, desativar, editar e apagar faixas (prêmios): **só o administrador** (`adm` de `equipe.eu`,
 * auditor com `admin_roles.adm`; decisão do responsável). Sem a leitura do `eu`, nada aparece.
 */
export const podeEditarFaixas = (eu: { readonly adm: boolean } | null) => eu?.adm === true

/** L2 a L5: detalhe e passos do resgate (só logística; a gestão só vê a lista). */
export const ehLogistica = (papeis: Papeis) => tem(papeis, 'logistica')
