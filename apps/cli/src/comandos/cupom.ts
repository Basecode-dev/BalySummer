/**
 * `pnpm cli cupom <ação>` (frente U; S-03 e S-04; CONTRATO-TELAS K1 a K14): o cupom em passos, como a tela vai chamar,
 * sobre a sessão da CLI da frente A (`--sessao`, padrão `padrao`):
 *
 *   checar-chave → url (+ PUT do arquivo) → processar → enviar      ·      reenviar (pelo protocolo, só foto nova)
 *   corrigir (S-14: o cupom devolvido pela equipe, pelo protocolo, com os itens e foto nova opcional)
 *
 * A CLI faz o papel do aparelho: lê o QR com `lerQr` e manda só a chave; monta a foto sintética e faz o PUT na
 * `url_upload`. Nunca imprime a `url_upload`, o caminho da foto nem o texto do QR.
 */
import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import {
  checarChave,
  corrigirCupom,
  criarArmazemDeFotos,
  criarServicosDoCupom,
  enviarCupom,
  reenviarCupom,
} from '@baly/core/cupom'
import type { ServicosDoCupom } from '@baly/core/cupom'
import { criarDbAdmin } from '@baly/core/db'
import { lerQr } from '@baly/core/nfce'
import { falha, hashesDoContextoPadrao } from '@baly/core/nucleo'
import type { Comando } from '../comando.ts'
import { escrever, escreverErro, escreverJson, ErroDeUso } from '../saida.ts'
import type { AmbienteDaCli } from './contaCli.ts'
import {
  ambienteDaCli,
  chamadaComSessao,
  exigirOpcao,
  imprimirResultado,
  OPCOES_COMUNS,
  OPCOES_TURNSTILE,
  tokenTurnstile,
} from './contaCli.ts'
import {
  ehTipoDeArquivo,
  enviarArquivo,
  fotoSinteticaVariada,
  lerArquivoDaFoto,
  lerItens,
  TIPOS_DE_ARQUIVO,
} from './cupomArquivo.ts'
import type { EnvioDoArquivo } from './cupomArquivo.ts'

/** As dependências reais do `cupom url` e do `cupom processar`: Storage do cliente secreto e o HMAC do contexto. */
export function servicosDoCupom(amb: AmbienteDaCli): ServicosDoCupom {
  return criarServicosDoCupom({
    fotos: criarArmazemDeFotos(criarDbAdmin(amb.env).storage),
    hashes: hashesDoContextoPadrao(),
  })
}

const pontos = (n: number) => `${String(n)} ${n === 1 ? 'ponto' : 'pontos'}`

const checar: Comando = {
  uso: 'cupom checar-chave (--chave <c> | --qr <texto>)',
  resumo:
    'Confere a chave da NFC-e ou da NF-e (K1–K5); com --qr (só NFC-e), a CLI lê o QR como o aparelho e envia só a chave',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, chave: { type: 'string' }, qr: { type: 'string' } },
    })
    if ((values.chave === undefined) === (values.qr === undefined)) {
      throw new ErroDeUso('Informe --chave ou --qr (um dos dois).')
    }
    let chave = values.chave ?? ''
    if (values.qr !== undefined) {
      // O aparelho lê o QR e manda só a chave: versão, ambiente e URL ficam aqui e não são impressos.
      const lido = lerQr(values.qr)
      if (!lido.ok) return imprimirResultado(falha(lido.erro), values.json, () => '')
      chave = lido.chave
    }
    const amb = ambienteDaCli()
    const { token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    const r = await checarChave(amb.deps, { entrada: { chave }, token, ctx })
    return imprimirResultado(
      r,
      values.json,
      (d) =>
        `Nota encontrada: ${d.loja ?? `CNPJ ${d.cnpj}`} · ${d.uf} · emissão ${d.emissao} · ` +
        (d.modelo === 55 ? 'NF-e (modelo 55)' : 'NFC-e (modelo 65)'),
    )
  },
}

function imprimirUpload(
  json: boolean,
  dados: { foto_id: string; max_bytes: number; tipo: string; expira_em: string },
  arquivo: EnvioDoArquivo | undefined,
): number {
  const falhou = arquivo !== undefined && !arquivo.enviado
  const status = arquivo?.status_http ?? null
  const http = status === null ? 'sem resposta' : `HTTP ${String(status)}`
  // Falha do PUT (K8): mensagem local da CLI, sem o corpo da resposta do Storage (pode repetir o caminho).
  const recusa = `O Storage não aceitou o arquivo (${http}). Peça outra URL e tente de novo.`
  if (json) {
    // `dados` com os campos do contrato menos a `url_upload`; o resultado do PUT fica fora de `dados`.
    const extra = arquivo === undefined ? {} : { arquivo }
    escreverJson(
      falhou
        ? { ok: false, erro: 'arquivo_recusado', mensagem: recusa, dados, ...extra }
        : { ok: true, dados, ...extra },
    )
    return falhou ? 1 : 0
  }
  escrever(`Foto ${dados.foto_id} pronta para envio (vale até ${dados.expira_em}).`)
  if (arquivo?.enviado === true) escrever(`Arquivo enviado (${String(arquivo.bytes)} bytes).`)
  if (falhou) escreverErro(`✗ ${recusa} (arquivo_recusado)`)
  return falhou ? 1 : 0
}

const url: Comando = {
  uso: 'cupom url [--arquivo <f.jpg> | --foto-sintetica] [--tipo <mime>]',
  resumo: 'URL de upload (K7, com Turnstile); com --arquivo ou --foto-sintetica, faz o PUT como o celular',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: {
        ...OPCOES_COMUNS,
        ...OPCOES_TURNSTILE,
        arquivo: { type: 'string' },
        'foto-sintetica': { type: 'boolean', default: false },
        tipo: { type: 'string' },
      },
    })
    if (values.arquivo !== undefined && values['foto-sintetica']) {
      throw new ErroDeUso('Use --arquivo ou --foto-sintetica, não os dois.')
    }
    const tipo = values.tipo ?? 'image/jpeg'
    if (!ehTipoDeArquivo(tipo)) throw new ErroDeUso(`--tipo aceita: ${TIPOS_DE_ARQUIVO.join(', ')}.`)
    // O arquivo é lido antes de pedir a URL: um erro de uso não gasta o limite de uploads.
    let bytes: Uint8Array | undefined
    if (values.arquivo !== undefined) bytes = lerArquivoDaFoto(values.arquivo)
    else if (values['foto-sintetica']) bytes = fotoSinteticaVariada()

    const amb = ambienteDaCli()
    const { token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    const r = await servicosDoCupom(amb).pedirUpload(amb.deps, {
      entrada: tokenTurnstile(values, amb.env),
      token,
      ctx,
    })
    if (!r.ok) return imprimirResultado(r, values.json, () => '')
    const { foto_id, max_bytes, tipo: tipoAceito, expira_em, url_upload } = r.dados
    const arquivo =
      bytes === undefined
        ? undefined
        : await enviarArquivo(url_upload, bytes, {
            origem: amb.env.SUPABASE_URL,
            apikey: amb.env.SUPABASE_PUBLISHABLE_KEY,
            tipo,
          })
    return imprimirUpload(values.json, { foto_id, max_bytes, tipo: tipoAceito, expira_em }, arquivo)
  },
}

const processar: Comando = {
  uso: 'cupom processar --foto <foto_id>',
  resumo: 'Trata a foto enviada (K9): assinatura, dimensões, metadados removidos e hashes, sem decodificar',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, foto: { type: 'string' } } })
    const fotoId = exigirOpcao(values.foto, '--foto')
    const amb = ambienteDaCli()
    const { token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    const r = await servicosDoCupom(amb).processarFoto(amb.deps, { entrada: { foto_id: fotoId }, token, ctx })
    return imprimirResultado(
      r,
      values.json,
      (d) => `Foto recebida: ${String(d.bytes_final)} bytes, metadados removidos (GPS incluído).`,
    )
  },
}

const OPCOES_DO_ENVIO = {
  ...OPCOES_COMUNS,
  foto: { type: 'string', multiple: true },
  idem: { type: 'string' },
} as const

function textoDoEnvio(idem: string) {
  return (d: { protocolo: string; pontos: number; prazo_ate: string }) =>
    `Cupom ${d.protocolo} em análise: ${pontos(d.pontos)} (análise até ${d.prazo_ate}). idem ${idem}`
}

const enviar: Comando = {
  uso: 'cupom enviar --chave <c> --item sku=qtd… --foto <foto_id>… [--idem <uuid>]',
  resumo: 'Envia o cupom (K13); o mesmo --idem devolve o mesmo cupom',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_DO_ENVIO, chave: { type: 'string' }, item: { type: 'string', multiple: true } },
    })
    const chave = exigirOpcao(values.chave, '--chave')
    const itens = lerItens(values.item ?? [])
    const idem = values.idem ?? randomUUID()
    const amb = ambienteDaCli()
    const { token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    const entrada = { chave, itens, fotos: values.foto ?? [], idem }
    const r = await enviarCupom(amb.deps, { entrada, token, ctx })
    return imprimirResultado(r, values.json, textoDoEnvio(idem))
  },
}

const reenviar: Comando = {
  uso: 'cupom reenviar --protocolo <C-123> --foto <foto_id>… [--idem <uuid>]',
  resumo: 'Reenvia um cupom reprovado por foto ilegível (K6): só foto nova, itens e pontos do 1º envio',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_DO_ENVIO, protocolo: { type: 'string' } } })
    const protocolo = exigirOpcao(values.protocolo, '--protocolo')
    const idem = values.idem ?? randomUUID()
    const amb = ambienteDaCli()
    const { token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    const r = await reenviarCupom(amb.deps, { entrada: { protocolo, fotos: values.foto ?? [], idem }, token, ctx })
    return imprimirResultado(r, values.json, textoDoEnvio(idem))
  },
}

const corrigir: Comando = {
  uso: 'cupom corrigir --protocolo <C-123> --item sku=qtd… [--foto <foto_id>] [--idem <uuid>]',
  resumo: 'Corrige o cupom devolvido pela equipe (S-14): todos os itens de novo e, se quiser, uma foto nova',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_DO_ENVIO, protocolo: { type: 'string' }, item: { type: 'string', multiple: true } },
    })
    const protocolo = exigirOpcao(values.protocolo, '--protocolo')
    const itens = lerItens(values.item ?? [])
    const idem = values.idem ?? randomUUID()
    const amb = ambienteDaCli()
    const { token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    const entrada = { protocolo, itens, fotos: values.foto ?? [], idem }
    const r = await corrigirCupom(amb.deps, { entrada, token, ctx })
    return imprimirResultado(r, values.json, textoDoEnvio(idem))
  },
}

export const comandosDoCupom = { checar, url, processar, enviar, reenviar, corrigir }
