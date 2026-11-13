/**
 * `pnpm cli conta lgpd-pedidos` e `pnpm cli conta baixar-lgpd` (frente A; S-10, P-298): os pedidos LGPD do titular e a
 * cópia dos próprios dados, com os mesmos serviços do bloco "Seus dados" do site.
 *
 * O `baixar-lgpd` pede a senha de novo (entrada padrão, nunca em argumento; na persona gerada, a de teste guardada na
 * sessão) e o Turnstile `lgpd_baixar`, grava o arquivo em `--saida` e imprime **só** o caminho e quantos campos não
 * decifraram: nunca o conteúdo. O arquivo tem dados pessoais (no dev, sintéticos): fica fora da pasta do projeto, não
 * sobrescreve outro e é criado só para o usuário.
 */
import { existsSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { conta, TEXTOS_DOS_MOTIVOS_LGPD } from '@baly/core/conta'
import type { SaidaLgpdBaixar, SaidaPedidoLgpdDoTitular } from '@baly/core/conta'
import { ok } from '@baly/core/nucleo'
import type { Comando } from '../comando.ts'
import { ErroDeUso } from '../saida.ts'
import {
  ambienteDaCli,
  chamadaComSessao,
  exigirOpcao,
  imprimirResultado,
  linhasDaEntrada,
  OPCOES_COMUNS,
  OPCOES_TURNSTILE,
  tokenTurnstile,
} from './contaCli.ts'

const DIA = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short' })
const DIA_E_HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  dateStyle: 'short',
  timeStyle: 'short',
})

const TIPO = { acesso: 'acesso aos dados', exclusao: 'exclusão da conta' } as const
const SITUACAO = { pendente: 'em atendimento', executado: 'atendido', respondido: 'respondido' } as const

function linhaDoPedido(p: SaidaPedidoLgpdDoTitular): string {
  const base = `${p.protocolo} · ${TIPO[p.tipo]} · ${SITUACAO[p.status]}`
  if (p.status === 'pendente') return `${base} · atendemos até ${DIA.format(new Date(p.prazo_ate))}`
  if (p.resposta_motivo !== null) return `${base} · ${TEXTOS_DOS_MOTIVOS_LGPD[p.resposta_motivo]}`
  if (p.pode_baixar && p.disponivel_ate !== null) {
    return (
      `${base} · baixe até ${DIA_E_HORA.format(new Date(p.disponivel_ate))}: ` +
      `pnpm cli conta baixar-lgpd --protocolo ${p.protocolo} --saida <arquivo>`
    )
  }
  if (p.tipo === 'acesso' && p.disponivel_ate !== null) return `${base} · prazo para baixar encerrado`
  return base
}

export function textoDosPedidosLgpd(d: { itens: readonly SaidaPedidoLgpdDoTitular[] }): string {
  return d.itens.length === 0 ? 'Nenhum pedido LGPD.' : d.itens.map(linhaDoPedido).join('\n')
}

const JA_EXISTE = 'Já existe um arquivo com esse nome: escolha outro --saida (nada foi sobrescrito).'

/**
 * O destino do arquivo (`saida`, relativo à pasta atual), conferido **antes** do download: baixar conta no limite de 5
 * por dia e grava `baixado_em`, e não pode ser gasto à toa. Recusa a pasta do projeto (o arquivo tem dados pessoais e
 * não pode ir ao Git), uma pasta que não existe e um arquivo que já existe.
 */
export function destinoDoArquivoLgpd(raiz: string, saida: string): string {
  const destino = resolve(saida)
  const dentro = relative(resolve(raiz), destino)
  // Fora só se subir de pasta (`..` ou `../…`) ou estiver em outro disco: `..dados.json` na raiz é dentro do projeto.
  const fora = dentro === '..' || dentro.startsWith(`..${sep}`) || isAbsolute(dentro)
  if (!fora) {
    throw new ErroDeUso('Grave o arquivo fora da pasta do projeto: ele tem dados pessoais e não pode ir ao Git.')
  }
  if (existsSync(destino)) throw new ErroDeUso(JA_EXISTE)
  // Uma pasta errada só falharia na gravação, depois de o banco contar o download e gravar `baixado_em`.
  if (!ehPasta(dirname(destino))) throw new ErroDeUso('A pasta de --saida não existe: crie a pasta antes de baixar.')
  return destino
}

function ehPasta(caminho: string): boolean {
  try {
    return statSync(caminho).isDirectory()
  } catch {
    // ENOENT, ou ENOTDIR quando um pedaço do caminho é arquivo.
    return false
  }
}

/**
 * Grava o arquivo do titular em `saida` e devolve só o que pode ser impresso: o caminho e quantos campos não
 * decifraram. Confere o destino de novo e nunca sobrescreve (`wx`).
 */
export function gravarArquivoLgpd(
  raiz: string,
  saida: string,
  dados: Pick<SaidaLgpdBaixar, 'arquivo'>,
): { arquivo: string; campos_ilegiveis: number } {
  const destino = destinoDoArquivoLgpd(raiz, saida)
  try {
    writeFileSync(destino, `${JSON.stringify(dados.arquivo, null, 2)}\n`, { encoding: 'utf8', flag: 'wx', mode: 0o600 })
  } catch (erro) {
    if (erro instanceof Error && 'code' in erro && erro.code === 'EEXIST') throw new ErroDeUso(JA_EXISTE)
    throw new ErroDeUso('Não foi possível gravar o arquivo em --saida: confira a pasta.')
  }
  return { arquivo: destino, campos_ilegiveis: dados.arquivo.sobre.campos_ilegiveis.length }
}

const lgpdPedidos: Comando = {
  uso: 'conta lgpd-pedidos',
  resumo: 'Seus pedidos LGPD (S-10): situação, prazo, resposta e se a cópia dos dados está liberada',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: OPCOES_COMUNS })
    const amb = ambienteDaCli()
    const { token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    const r = await conta.lgpdPedidos(amb.deps, { entrada: {}, token, ctx })
    return imprimirResultado(r, values.json, textoDosPedidosLgpd)
  },
}

const baixarLgpd: Comando = {
  uso: 'conta baixar-lgpd --protocolo <LGPD-…> --saida <arquivo>  (entrada padrão: senha)',
  resumo: 'Baixa a cópia dos seus dados (S-10): senha + Turnstile; grava o arquivo e imprime só o caminho',
  async executar({ raiz, args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, ...OPCOES_TURNSTILE, protocolo: { type: 'string' }, saida: { type: 'string' } },
    })
    const protocolo = exigirOpcao(values.protocolo, '--protocolo')
    const saida = exigirOpcao(values.saida, '--saida')
    // Antes de qualquer sessão ou chamada: um destino recusado depois do download gastaria um dos 5 do dia.
    destinoDoArquivoLgpd(raiz, saida)
    const amb = ambienteDaCli()
    const { sessao, token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    const [digitada = ''] = await linhasDaEntrada()
    const senha = digitada === '' ? sessao?.senha_de_teste : digitada
    if (senha === undefined) throw new ErroDeUso('Passe a senha pela entrada padrão (nunca como argumento).')

    const r = await conta.lgpdBaixar(amb.deps, {
      entrada: { protocolo, senha, ...tokenTurnstile(values, amb.env) },
      token,
      ctx,
    })
    // O conteúdo nunca vai ao terminal (nem no --json): só o caminho do arquivo e a contagem dos ilegíveis.
    if (!r.ok) return imprimirResultado(r, values.json, () => '')
    const gravado = gravarArquivoLgpd(raiz, saida, r.dados)
    return imprimirResultado(ok(gravado), values.json, (d) =>
      [
        `Arquivo gravado: ${d.arquivo}`,
        d.campos_ilegiveis === 0
          ? 'Todos os campos foram lidos.'
          : `${String(d.campos_ilegiveis)} campo(s) não puderam ser lidos (estão como null; veja sobre.campos_ilegiveis).`,
      ].join('\n'),
    )
  },
}

export const comandosDaLgpdDaConta = { lgpdPedidos, baixarLgpd }
