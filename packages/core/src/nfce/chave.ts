// Chave de acesso da NFC-e (modelo 65) e da NF-e (modelo 55; regulamento 3.1, S-09) — 44 caracteres, CNPJ
// alfanumérico desde 01/07/2026. TypeScript puro, sem API do Node: roda no navegador do participante, na CLI e no
// serviço. A regra é a mesma de `private.nfce_problem` no banco, que continua sendo a autoridade; os vetores em
// `vetores-chave.json` provam que as duas concordam.
//
// Posições (1 a 44): cUF (1–2) · AAMM (3–6) · CNPJ (7–20) · modelo (21–22) · série (23–25) · número (26–34) ·
// tpEmis (35) · código numérico (36–43) · DV (44). Letras só nas posições 7 a 18 (base do CNPJ).

/** Código do contrato → código da função SQL (`private.nfce_problem`, migração `cupom_v2`). */
export const CODIGO_SQL_DA_CHAVE = {
  chave_formato: 'key_invalid_format',
  chave_dv: 'key_invalid_dv',
  chave_uf: 'key_invalid_uf',
  chave_cnpj_dv: 'key_invalid_cnpj',
  chave_modelo: 'key_invalid_model',
  chave_tpemis: 'key_invalid_tpemis',
  chave_numero: 'key_invalid_number',
  chave_fora_periodo: 'key_out_of_period',
  chave_futura: 'key_future_month',
} as const

export type CodigoChave = keyof typeof CODIGO_SQL_DA_CHAVE

/** Datas `AAAA-MM-DD`. `hoje` é a data de São Paulo (`hojeEmSaoPaulo`), dada por quem chama, como no banco. */
export interface PeriodoCampanha {
  readonly inicio: string
  readonly fim: string
  readonly hoje: string
}

/** 65 = NFC-e (cupom fiscal eletrônico), 55 = NF-e (nota fiscal eletrônica, comum nas compras online). */
export type ModeloDaChave = 55 | 65

/** O documento como os serviços e as telas o nomeiam (`moderacao ver`, `regras.modelos_aceitos`). */
export type ModeloDoDocumento = 'nfce' | 'nfe'

/**
 * tpEmis válido de cada modelo, pelo MOC (campo B22, como reproduzido na NT 2021.002). NF-e: 1 normal, 2 FS-IA,
 * 3 regime especial NFF, 4 EPEC, 5 FS-DA, 6 SVC-AN, 7 SVC-RS. NFC-e: 1 normal, 9 off-line e 4 EPEC ("a critério da
 * UF", NT 2015/002). O 9 é só da NFC-e.
 */
const TPEMIS_POR_MODELO: Readonly<Record<string, readonly string[]>> = {
  '55': ['1', '2', '3', '4', '5', '6', '7'],
  '65': ['1', '4', '9'],
}

/** tpEmis que não são contingência: 1 (normal) e 3 (regime especial NFF, emissão própria). */
const TPEMIS_SEM_CONTINGENCIA = new Set([1, 3])

export interface DadosChave {
  readonly chave: string
  readonly codigoUf: string
  readonly uf: string
  /** `MM/AAAA`: a chave só traz ano e mês. */
  readonly emissao: string
  readonly cnpj: string
  readonly cnpjFormatado: string
  readonly modelo: ModeloDaChave
  readonly documento: ModeloDoDocumento
  readonly serie: number
  readonly numero: number
  /** 1 a 7 (NF-e) ou 1, 4 e 9 (NFC-e). */
  readonly tpEmis: number
  /** Emitida em contingência (qualquer tpEmis fora 1 e 3). */
  readonly contingencia: boolean
}

export const REGEX_CHAVE = /^[0-9]{6}[A-Z0-9]{12}[0-9]{26}$/

const REGEX_DATA = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

/** Código do IBGE → sigla, igual a `private.uf_do_codigo`. */
const UF_DO_CODIGO: Readonly<Record<string, string>> = {
  '11': 'RO',
  '12': 'AC',
  '13': 'AM',
  '14': 'RR',
  '15': 'PA',
  '16': 'AP',
  '17': 'TO',
  '21': 'MA',
  '22': 'PI',
  '23': 'CE',
  '24': 'RN',
  '25': 'PB',
  '26': 'PE',
  '27': 'AL',
  '28': 'SE',
  '29': 'BA',
  '31': 'MG',
  '32': 'ES',
  '33': 'RJ',
  '35': 'SP',
  '41': 'PR',
  '42': 'SC',
  '43': 'RS',
  '50': 'MS',
  '51': 'MT',
  '52': 'GO',
  '53': 'DF',
}

/**
 * O que o participante digitou → a forma que os serviços e o banco recebem: sem espaços (inclusive os do meio, de
 * quem copia a chave em grupos de 4) e com as letras em maiúsculas. Só mexe em `a-z`: caracteres fora do ASCII
 * continuam como estão (e a chave fica inválida), para nenhum deles virar letra válida por `toUpperCase()`.
 */
export function normalizarChave(entrada: string): string {
  return entrada.replace(/\s+/g, '').replace(/[a-z]/g, (letra) => letra.toUpperCase())
}

/**
 * Módulo 11 com pesos de 2 a 9 da direita para a esquerda e valor de cada caractere = ASCII − 48 (para dígitos, o
 * cálculo de sempre). É o DV da chave e cada um dos 2 DVs do CNPJ alfanumérico.
 */
export function dvModulo11(texto: string): number {
  let soma = 0
  let peso = 2
  for (let i = texto.length - 1; i >= 0; i--) {
    soma += (texto.charCodeAt(i) - 48) * peso
    peso = peso === 9 ? 2 : peso + 1
  }
  const resto = soma % 11
  return resto < 2 ? 0 : 11 - resto
}

/** DV da chave a partir dos 43 primeiros caracteres (como `private.nfce_dv`). */
export function dvChave(base43: string): number {
  return dvModulo11(base43)
}

/**
 * CNPJ de 14 caracteres (base alfanumérica de 12 + 2 DVs numéricos), com os DVs pelo módulo 11 ASCII − 48 da Receita.
 * Os 14 caracteres iguais (como `00000000000000`, cujo DV confere) são recusados.
 */
export function cnpjValido(cnpj: string): boolean {
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(cnpj) || /^(.)\1{13}$/.test(cnpj)) return false
  const base = cnpj.slice(0, 12)
  const dv1 = dvModulo11(base)
  const dv2 = dvModulo11(base + String(dv1))
  return cnpj.slice(12) === `${dv1}${dv2}`
}

/**
 * Regras 1 a 7 da S-03 e o mês de 01 a 12, sem o período nem o mês futuro. Serve para pré-validar na tela e para
 * decompor a chave. Com mais de um problema, vale a primeira regra da ordem (a mesma do banco).
 */
export function validarEstruturaChave(chave: string): CodigoChave | null {
  if (typeof chave !== 'string' || !REGEX_CHAVE.test(chave)) return 'chave_formato'
  if (dvChave(chave.slice(0, 43)) !== Number(chave.charAt(43))) return 'chave_dv'
  if (UF_DO_CODIGO[chave.slice(0, 2)] === undefined) return 'chave_uf'
  if (!cnpjValido(chave.slice(6, 20))) return 'chave_cnpj_dv'
  const tpEmisValidos = TPEMIS_POR_MODELO[chave.slice(20, 22)]
  if (tpEmisValidos === undefined) return 'chave_modelo'
  if (!tpEmisValidos.includes(chave.charAt(34))) return 'chave_tpemis'
  if (Number(chave.slice(25, 34)) === 0) return 'chave_numero'
  const mes = Number(chave.slice(4, 6))
  if (mes < 1 || mes > 12) return 'chave_formato'
  return null
}

/** `AAAA-MM-DD` → número do mês (ano × 12 + mês), para comparar meses inteiros. */
function mesDaData(data: string, nome: string): number {
  const partes = REGEX_DATA.exec(data)
  if (partes === null) throw new TypeError(`${nome} deve ser uma data AAAA-MM-DD`)
  return Number(partes[1]) * 12 + Number(partes[2])
}

/**
 * Todas as regras da chave (S-03, regras 1 a 8), na ordem do banco: formato, DV, UF, DV do CNPJ, modelo, tpEmis,
 * número, mês de 01 a 12, período (mês inteiro do início e do fim) e mês futuro (depois do mês de `hoje`).
 * Recebe a chave já normalizada (`normalizarChave`). Devolve o código do contrato ou `null` se a chave vale.
 * Período mal formado é erro de quem chama (`TypeError`).
 */
export function validarChave(chave: string, periodo: PeriodoCampanha): CodigoChave | null {
  const inicio = mesDaData(periodo.inicio, 'inicio')
  const fim = mesDaData(periodo.fim, 'fim')
  const hoje = mesDaData(periodo.hoje, 'hoje')
  const problema = validarEstruturaChave(chave)
  if (problema !== null) return problema
  const emissao = (2000 + Number(chave.slice(2, 4))) * 12 + Number(chave.slice(4, 6))
  if (emissao < inicio || emissao > fim) return 'chave_fora_periodo'
  if (emissao > hoje) return 'chave_futura'
  return null
}

/** `12ABC34501DE35` → `12.ABC.345/01DE-35`. */
export function formatarCnpj(cnpj: string): string {
  return `${cnpj.slice(0, 2)}.${cnpj.slice(2, 5)}.${cnpj.slice(5, 8)}/${cnpj.slice(8, 12)}-${cnpj.slice(12, 14)}`
}

/**
 * `nfe` (modelo 55) ou `nfce` (65), lido das posições 21–22 (como `private.modelo_do_documento`). Outro modelo ou
 * texto que não é chave → `null`. Não confere as demais regras: use em chave já validada.
 */
export function modeloDoDocumento(chave: string): ModeloDoDocumento | null {
  if (typeof chave !== 'string' || !REGEX_CHAVE.test(chave)) return null
  const modelo = chave.slice(20, 22)
  return modelo === '55' ? 'nfe' : modelo === '65' ? 'nfce' : null
}

/** Campos da chave (K3). `null` se a estrutura não vale (`validarEstruturaChave`). */
export function decomporChave(chave: string): DadosChave | null {
  if (validarEstruturaChave(chave) !== null) return null
  const codigoUf = chave.slice(0, 2)
  const cnpj = chave.slice(6, 20)
  const documento = modeloDoDocumento(chave) ?? 'nfce'
  const tpEmis = Number(chave.charAt(34))
  return {
    chave,
    codigoUf,
    uf: UF_DO_CODIGO[codigoUf] ?? '',
    emissao: `${chave.slice(4, 6)}/20${chave.slice(2, 4)}`,
    cnpj,
    cnpjFormatado: formatarCnpj(cnpj),
    modelo: documento === 'nfe' ? 55 : 65,
    documento,
    serie: Number(chave.slice(22, 25)),
    numero: Number(chave.slice(25, 34)),
    tpEmis,
    contingencia: !TPEMIS_SEM_CONTINGENCIA.has(tpEmis),
  }
}

const DATA_EM_SAO_PAULO = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Data de hoje (`AAAA-MM-DD`) no fuso de São Paulo, qualquer que seja o fuso da máquina. */
export function hojeEmSaoPaulo(agora: Date = new Date()): string {
  const partes = DATA_EM_SAO_PAULO.formatToParts(agora)
  const parte = (tipo: Intl.DateTimeFormatPartTypes): string => partes.find((p) => p.type === tipo)?.value ?? ''
  return `${parte('year')}-${parte('month')}-${parte('day')}`
}
