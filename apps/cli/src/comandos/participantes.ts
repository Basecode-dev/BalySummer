/**
 * `pnpm cli participantes <ação>` (frente M; S-24): a planilha de participantes pela CLI, com os mesmos serviços da
 * tela e a sessão da equipe que o `admin entrar` guardou (`aal2`, TOTP, até 8 h). Auditor, gestão e, desde a S-25, a
 * logística (o SAC) consultam (cada abertura de pessoa e de cupom vai para a auditoria no banco); só a gestão
 * reavalia e, desde a S-26, corrige os pontos do cupom aprovado. S-27: a busca também pelo celular completo (o
 * `--busca` com cara de número) e a preparação dos já cadastrados (só a gestão). Nunca imprime CPF completo, URL assinada nem caminho de foto; a chave da nota sai só com os 6 últimos
 * caracteres.
 */
import { parseArgs } from 'node:util'
import { criarDbAdmin } from '@baly/core/db'
import { criarAssinadorDeFotos, criarServicosDaPlanilha } from '@baly/core/moderacao'
import type { ServicosDaPlanilha } from '@baly/core/moderacao'
import type { CodigoErro, Resultado } from '@baly/core/nucleo'
import type { Comando } from '../comando.ts'
import { ErroDeUso, escreverErro } from '../saida.ts'
import { ambienteDaEquipe } from './adminCli.ts'
import { chamadaComSessao, exigirOpcao, imprimirResultado, OPCOES_COMUNS } from './contaCli.ts'
import type { AmbienteDaCli } from './contaCli.ts'
import { abrirFoto, baixarFoto, salvarFoto } from './moderacaoFoto.ts'
import { fotoParaCli, textoDaFoto } from './moderacaoSaida.ts'
import {
  cupomDaEquipeParaCli,
  entradaDaCorrecao,
  entradaDaLista,
  entradaDaReavaliacao,
  primeiraFoto,
  textoDaCorrecao,
  textoDaLista,
  textoDaPreparacao,
  textoDaPessoa,
  textoDaReavaliacao,
  textoDoCupomDaEquipe,
} from './participantesSaida.ts'

type Chamada = Parameters<ServicosDaPlanilha['listar']>[1]

/** As dependências reais, a sessão da equipe (`--sessao`) e os serviços, com o Storage só para assinar a URL de 60 s. */
function preparar(rotulo: string) {
  const amb: AmbienteDaCli = ambienteDaEquipe()
  const { token, ctx } = chamadaComSessao(amb.pasta, rotulo)
  const servicos = criarServicosDaPlanilha({ fotos: criarAssinadorDeFotos(criarDbAdmin(amb.env).storage) })
  const chamada = (entrada: unknown): Chamada => ({ entrada, token, ctx })
  return { amb, servicos, chamada }
}

function mapear<A, B>(r: Resultado<A, CodigoErro>, f: (dados: A) => B): Resultado<B, CodigoErro> {
  return r.ok ? { ok: true, dados: f(r.dados) } : r
}

const listar: Comando = {
  uso: 'participantes listar [--busca <trecho do nome | celular com DDD>] [--cursor <c>]',
  resumo:
    'Planilha de participantes (S-24): 50 por vez, por nome, com o CPF mascarado; busca por trecho do nome ou, desde ' +
    'a S-27, pelo celular completo',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, busca: { type: 'string' }, cursor: { type: 'string' } },
    })
    const { amb, servicos, chamada } = preparar(values.sessao)
    const r = await servicos.listar(amb.deps, chamada(entradaDaLista(values)))
    return imprimirResultado(r, values.json, (d) => textoDaLista(d, values.busca))
  },
}

const ver: Comando = {
  uso: 'participantes ver --id <id da planilha> [--cursor <c>]',
  resumo: 'Uma pessoa da planilha e os cupons dela, do mais novo (S-24); cada abertura é auditada',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, id: { type: 'string' }, cursor: { type: 'string' } },
    })
    const entrada = {
      id: exigirOpcao(values.id, '--id'),
      ...(values.cursor === undefined ? {} : { cursor: values.cursor }),
    }
    const { amb, servicos, chamada } = preparar(values.sessao)
    const r = await servicos.ver(amb.deps, chamada(entrada))
    return imprimirResultado(r, values.json, textoDaPessoa)
  },
}

const cupom: Comando = {
  uso: 'participantes cupom --protocolo C-123',
  resumo: 'O cupom em qualquer situação (S-24): itens, motivos, quem decidiu, histórico; sem reservar; auditado',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, protocolo: { type: 'string' } } })
    const { amb, servicos, chamada } = preparar(values.sessao)
    const r = await servicos.cupom(amb.deps, chamada({ protocolo: exigirOpcao(values.protocolo, '--protocolo') }))
    return imprimirResultado(mapear(r, cupomDaEquipeParaCli), values.json, textoDoCupomDaEquipe)
  },
}

const foto: Comando = {
  uso: 'participantes foto --protocolo C-123 [--foto <foto_id>] [--abrir | --salvar <arquivo.jpg>]',
  resumo: 'Foto do cupom da planilha por URL de 60 s, registrada como vista (S-24); a URL nunca é impressa',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: {
        ...OPCOES_COMUNS,
        protocolo: { type: 'string' },
        foto: { type: 'string' },
        abrir: { type: 'boolean', default: false },
        salvar: { type: 'string' },
      },
    })
    if (values.abrir && values.salvar !== undefined) throw new ErroDeUso('Use --abrir ou --salvar, não os dois.')
    const protocolo = exigirOpcao(values.protocolo, '--protocolo')
    const { amb, servicos, chamada } = preparar(values.sessao)
    // Sem --foto: a primeira foto em uso do cupom (a abertura do cupom também vai para a auditoria).
    let fotoId = values.foto
    if (fotoId === undefined) {
      const aberto = await servicos.cupom(amb.deps, chamada({ protocolo }))
      if (!aberto.ok) return imprimirResultado(aberto, values.json, () => '')
      fotoId = primeiraFoto(aberto.dados) ?? undefined
      if (fotoId === undefined) throw new ErroDeUso(`${protocolo} não tem foto em uso.`)
    }
    const r = await servicos.foto(amb.deps, chamada({ protocolo, foto_id: fotoId }))
    let destino: 'nenhum' | 'salva' | 'aberta' = 'nenhum'
    if (r.ok && (values.abrir || values.salvar !== undefined)) {
      const bytes = await baixarFoto(r.dados.url, amb.env.SUPABASE_URL)
      if (values.salvar === undefined) {
        await abrirFoto(bytes)
        destino = 'aberta'
      } else {
        salvarFoto(values.salvar, bytes)
        destino = 'salva'
      }
    }
    const vista = fotoId.toLowerCase()
    return imprimirResultado(
      mapear(r, (d) => fotoParaCli(vista, d)),
      values.json,
      (d) => textoDaFoto(d, destino),
    )
  },
}

const reavaliar: Comando = {
  uso: 'participantes reavaliar --protocolo C-123 --decisao (aprovar | corrigir --itens trad_473:2) [--pagina confere] --justificativa "10 a 200 caracteres"',
  resumo: 'Só a gestão: aprova o cupom recusado (S-24), com a foto vista e justificativa (sem dado pessoal); sem volta',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: {
        ...OPCOES_COMUNS,
        protocolo: { type: 'string' },
        decisao: { type: 'string' },
        itens: { type: 'string' },
        pagina: { type: 'string' },
        justificativa: { type: 'string' },
      },
    })
    const entrada = entradaDaReavaliacao(values)
    escreverErro('Aviso: não escreva dados pessoais na justificativa.')
    const { amb, servicos, chamada } = preparar(values.sessao)
    const r = await servicos.reavaliar(amb.deps, chamada(entrada))
    return imprimirResultado(r, values.json, textoDaReavaliacao)
  },
}

/** Rodadas no máximo por comando (500 por rodada): 100 mil cadastros, folga para a campanha toda. */
const RODADAS_DA_PREPARACAO = 400

const prepararCelulares: Comando = {
  uso: 'participantes preparar-celulares',
  resumo:
    'Só a gestão (S-27): prepara a busca por celular dos já cadastrados (decifra no servidor e grava o hash), em ' +
    'lotes de 500, até acabar; o número nunca é impresso',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS } })
    const { amb, servicos, chamada } = preparar(values.sessao)
    let gravados = 0
    let ignorados = 0
    let depois: string | null = null
    let ultimo: Awaited<ReturnType<ServicosDaPlanilha['prepararCelulares']>> | null = null
    // Lote a lote, pelo cursor (o que não abriu fica para trás), até o último lote ou até não faltar ninguém.
    for (let rodada = 0; rodada < RODADAS_DA_PREPARACAO; rodada += 1) {
      ultimo = await servicos.prepararCelulares(amb.deps, chamada(depois === null ? {} : { depois }))
      if (!ultimo.ok) break
      gravados += ultimo.dados.gravados
      ignorados += ultimo.dados.ignorados
      depois = ultimo.dados.proximo
      if (depois === null || ultimo.dados.faltam === 0) break
    }
    if (ultimo !== null && !ultimo.ok && gravados > 0) {
      escreverErro(`${String(gravados)} celular(es) preparado(s) antes da falha; rode de novo para continuar.`)
    }
    const r = ultimo?.ok
      ? { ok: true as const, dados: { gravados, ignorados, faltam: ultimo.dados.faltam } }
      : (ultimo ?? { ok: false as const, erro: 'erro_interno' as const })
    return imprimirResultado(r, values.json, textoDaPreparacao)
  },
}

const corrigirPontos: Comando = {
  uso: 'participantes corrigir-pontos --protocolo C-123 --itens sku:qtd[,sku:qtd] --justificativa "10 a 200 caracteres"',
  resumo:
    'Só a gestão (S-26): corrige os pontos do cupom aprovado pelos itens da foto, para mais ou para menos (--itens "" ' +
    'zera e estorna); uma vez por cupom, sem volta',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: {
        ...OPCOES_COMUNS,
        protocolo: { type: 'string' },
        itens: { type: 'string' },
        justificativa: { type: 'string' },
      },
    })
    const entrada = entradaDaCorrecao(values)
    escreverErro('Aviso: não escreva dados pessoais na justificativa.')
    const { amb, servicos, chamada } = preparar(values.sessao)
    const r = await servicos.corrigir(amb.deps, chamada(entrada))
    return imprimirResultado(r, values.json, textoDaCorrecao)
  },
}

export const comandosDosParticipantes = {
  listar,
  ver,
  cupom,
  foto,
  reavaliar,
  'corrigir-pontos': corrigirPontos,
  'preparar-celulares': prepararCelulares,
}
