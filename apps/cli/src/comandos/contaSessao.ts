/**
 * Sessões da CLI (frente A; CLAUDE.md, Modo de trabalho, item 3): o "cookie" do adaptador da CLI. Ficam em
 * `%LOCALAPPDATA%\baly-cli\sessoes\<frente>\<rotulo>.json`, fora do projeto, **só de contas de teste** (`@teste.local`).
 * Nada daqui é impresso: tokens, senha de teste e token do cadastro só passam da CLI para o serviço.
 *
 * Formato (versão 1), para as outras frentes lerem com `lerSessao`:
 * ```json
 * { "versao": 1, "email": "persona-…@teste.local", "user_id": "<uuid ou null>",
 *   "contexto": { "ip": "2001:db8:…", "user_agent": "baly-cli/1 (…)", "aparelho": "<uuid>" },
 *   "token_cadastro": "<só entre criar e confirmar>", "senha_de_teste": "<só persona gerada>",
 *   "sessao": { "access_token": "…", "refresh_token": "…", "expira_em": 1730000000 }, "atualizada_em": "<ISO>" }
 * ```
 * O contexto (IP, aparelho, user-agent) vem das variáveis `BALY_CLI_IP`, `BALY_CLI_APARELHO` e `BALY_CLI_USER_AGENT`
 * quando existem (roteiros da frente M); senão, do arquivo; senão, é sintético e fica gravado.
 */
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { criarIpConfiavel } from '@baly/core/adaptador'
import type { FonteDeEnv } from '@baly/core/config'
import type { Contexto } from '@baly/core/nucleo'
import { ErroDeUso } from '../saida.ts'

export const DOMINIO_DE_TESTE = '@teste.local'
const ROTULO = /^[a-z0-9][a-z0-9-]{0,40}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const ROTULO_PADRAO = 'padrao'
const FRENTE_PADRAO = 'geral'

export interface SessaoDaCli {
  readonly versao: 1
  readonly email: string
  readonly user_id: string | null
  readonly contexto: { readonly ip: string; readonly user_agent: string; readonly aparelho: string }
  readonly token_cadastro?: string
  readonly senha_de_teste?: string
  readonly sessao?: { readonly access_token: string; readonly refresh_token: string; readonly expira_em: number }
  readonly atualizada_em: string
}

const ehTexto = (valor: unknown): valor is string => typeof valor === 'string' && valor !== '' && valor.length <= 4096
const ehObjeto = (valor: unknown): valor is Record<string, unknown> =>
  typeof valor === 'object' && valor !== null && !Array.isArray(valor)

/** Confere o formato da versão 1 campo a campo (a CLI não depende do zod) e devolve só os campos conhecidos. */
function lerFormato(bruto: unknown): SessaoDaCli | null {
  if (!ehObjeto(bruto) || bruto.versao !== 1 || !ehObjeto(bruto.contexto)) return null
  const { email, user_id, contexto, token_cadastro, senha_de_teste, sessao, atualizada_em } = bruto
  if (!ehTexto(email) || !email.endsWith(DOMINIO_DE_TESTE) || !ehTexto(atualizada_em)) return null
  if (user_id !== null && !(ehTexto(user_id) && UUID.test(user_id))) return null
  const { ip, user_agent, aparelho } = contexto
  if (!ehTexto(ip) || typeof user_agent !== 'string' || !ehTexto(aparelho)) return null
  if (token_cadastro !== undefined && !ehTexto(token_cadastro)) return null
  if (senha_de_teste !== undefined && !ehTexto(senha_de_teste)) return null
  let tokens: SessaoDaCli['sessao']
  if (sessao !== undefined) {
    if (!ehObjeto(sessao)) return null
    const { access_token, refresh_token, expira_em } = sessao
    if (!ehTexto(access_token) || !ehTexto(refresh_token) || !Number.isInteger(expira_em)) return null
    tokens = { access_token, refresh_token, expira_em: Number(expira_em) }
  }
  return {
    versao: 1,
    email,
    user_id,
    contexto: { ip, user_agent, aparelho },
    ...(token_cadastro === undefined ? {} : { token_cadastro }),
    ...(senha_de_teste === undefined ? {} : { senha_de_teste }),
    ...(tokens === undefined ? {} : { sessao: tokens }),
    atualizada_em,
  }
}

/** `%LOCALAPPDATA%\baly-cli\sessoes\<BALY_CLI_FRENTE>` (fora do Windows, `~/.local/share/baly-cli/…`). */
export function pastaDeSessoes(fonte: FonteDeEnv = process.env): string {
  const frente = fonte.BALY_CLI_FRENTE?.trim() ?? ''
  if (frente !== '' && !ROTULO.test(frente)) {
    throw new ErroDeUso('BALY_CLI_FRENTE aceita só letras minúsculas, números e hífen (até 41 caracteres).')
  }
  const base = fonte.LOCALAPPDATA?.trim() ?? ''
  const raiz = base === '' ? join(homedir(), '.local', 'share') : base
  return join(raiz, 'baly-cli', 'sessoes', frente === '' ? FRENTE_PADRAO : frente)
}

function arquivo(pasta: string, rotulo: string): string {
  if (!ROTULO.test(rotulo)) throw new ErroDeUso('--sessao aceita só letras minúsculas, números e hífen.')
  return join(pasta, `${rotulo}.json`)
}

export function exigirEmailDeTeste(email: string): void {
  if (!email.trim().toLowerCase().endsWith(DOMINIO_DE_TESTE)) {
    throw new ErroDeUso(`A CLI só trabalha com contas de teste (e-mail ${DOMINIO_DE_TESTE}).`)
  }
}

/** A sessão gravada, ou `null` se não existe. Arquivo estragado ou de conta que não é de teste → erro de uso. */
export function lerSessao(pasta: string, rotulo: string = ROTULO_PADRAO): SessaoDaCli | null {
  let texto: string
  try {
    texto = readFileSync(arquivo(pasta, rotulo), 'utf8')
  } catch (erro) {
    if (erro instanceof Error && 'code' in erro && erro.code === 'ENOENT') return null
    throw new ErroDeUso('Não foi possível ler o arquivo da sessão.')
  }
  let bruto: unknown
  try {
    bruto = JSON.parse(texto)
  } catch {
    throw new ErroDeUso(`O arquivo da sessão "${rotulo}" está estragado: apague-o e entre de novo.`)
  }
  const lido = lerFormato(bruto)
  if (lido === null) throw new ErroDeUso(`O arquivo da sessão "${rotulo}" não é uma sessão de teste válida.`)
  return lido
}

export function gravarSessao(pasta: string, rotulo: string, sessao: Omit<SessaoDaCli, 'atualizada_em'>): SessaoDaCli {
  exigirEmailDeTeste(sessao.email)
  const completa = lerFormato({ ...sessao, atualizada_em: new Date().toISOString() })
  if (completa === null) throw new ErroDeUso('Sessão em formato inesperado: nada foi gravado.')
  mkdirSync(pasta, { recursive: true, mode: 0o700 })
  writeFileSync(arquivo(pasta, rotulo), `${JSON.stringify(completa, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  return completa
}

export function apagarSessao(pasta: string, rotulo: string = ROTULO_PADRAO): void {
  rmSync(arquivo(pasta, rotulo), { force: true })
}

/** IPv6 de documentação (RFC 3849) com 96 bits sorteados: cada sessão sintética numa faixa própria. */
function ipSintetico(): string {
  const grupos = Array.from({ length: 6 }, () => randomBytes(2).toString('hex'))
  return ['2001', 'db8', ...grupos].join(':')
}

export function contextoSintetico(): SessaoDaCli['contexto'] {
  return { ip: ipSintetico(), user_agent: 'baly-cli/1', aparelho: randomUUID() }
}

/** O contexto da requisição: variáveis `BALY_CLI_*` > arquivo da sessão > sintético. */
export function contextoDaSessao(sessao: SessaoDaCli | null, fonte: FonteDeEnv = process.env): SessaoDaCli['contexto'] {
  const base = sessao?.contexto ?? contextoSintetico()
  const doAmbiente = (nome: string) => {
    const valor = fonte[nome]?.trim() ?? ''
    return valor === '' ? undefined : valor
  }
  return {
    ip: doAmbiente('BALY_CLI_IP') ?? base.ip,
    user_agent: doAmbiente('BALY_CLI_USER_AGENT') ?? base.user_agent,
    aparelho: doAmbiente('BALY_CLI_APARELHO') ?? base.aparelho,
  }
}

/** O `Contexto` do serviço: só o adaptador cria o `IpConfiavel`. IP mal formado é erro de uso. */
export function contextoDoServico(contexto: SessaoDaCli['contexto']): Contexto {
  let ip: Contexto['ip']
  try {
    ip = criarIpConfiavel(contexto.ip)
  } catch {
    throw new ErroDeUso('O IP do contexto (BALY_CLI_IP ou o da sessão) não é um IPv4 ou IPv6 válido.')
  }
  return { ip, user_agent: contexto.user_agent.slice(0, 200), aparelho: contexto.aparelho.slice(0, 100) }
}
