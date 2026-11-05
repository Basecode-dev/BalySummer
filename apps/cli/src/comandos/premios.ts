/**
 * `pnpm cli premios <criar|editar|ativar|desativar|apagar>` (frente A; S-07, CONTRATO-TELAS G5 a G7 e apagar), com a
 * sessão do administrador (auditor com `admin_roles.adm`; faixas-adm). O `premios listar` do participante é da frente
 * U (leituras).
 *
 * Contrato (`--sessao <rótulo> --json`): `premios criar --nome n --faixa f --modelo m --valor 19.90 --estoque e
 * [--ordem o] [--idem <uuid>]` → `{id, ativo:false, repetido}` (nasce inativo; P-130); `premios editar --id n [--nome]
 * [--faixa] [--modelo] [--valor] [--ordem] [--descricao t]` → `{id}`; `premios ativar|desativar --id n` → `{id, ativo,
 * retroativos}`; `premios apagar --id n` → `{id, apagado:true}`. brindes_especificacao: `premios imagem --id n
 * (--foto-sintetica | --arquivo f.jpg)` → `{id, imagem_url, bytes_final, metadados_removidos}` (a CLI faz o PUT como o
 * navegador e nunca imprime a URL de upload) e `premios imagem remover --id n` → `{id, removida}`.
 */
import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import { criarDbAdmin } from '@baly/core/db'
import { fotoCupomSintetica } from '@baly/core/foto/sintetico'
import { criarArmazemDeImagensDoPremio, criarServicosDaImagemDoPremio, premios } from '@baly/core/resgate'
import type { ServicosDaImagemDoPremio } from '@baly/core/resgate'
import type { Comando } from '../comando.ts'
import { ErroDeUso, escreverErro, escreverJson } from '../saida.ts'
import { ambienteDaEquipe, sessaoDaPersona } from './adminCli.ts'
import { imprimirResultado, OPCOES_COMUNS } from './contaCli.ts'
import type { AmbienteDaCli } from './contaCli.ts'
import { enviarArquivo, lerArquivoDaFoto } from './cupomArquivo.ts'
import { numeroOuTexto } from './resgate.ts'

/** Reais com ponto ou vírgula ("19,90"); o resto segue cru e o Zod do serviço recusa. */
function valorEmReais(valor: string | undefined): number | string | undefined {
  if (valor === undefined) return undefined
  const normalizado = valor.replace(',', '.')
  return /^\d{1,5}(\.\d{1,2})?$/.test(normalizado) ? Number(normalizado) : valor
}

const OPCOES_DO_PREMIO = {
  nome: { type: 'string' },
  faixa: { type: 'string' },
  modelo: { type: 'string' },
  valor: { type: 'string' },
  ordem: { type: 'string' },
} as const

function camposDoPremio(values: { [K in keyof typeof OPCOES_DO_PREMIO]?: string | undefined }) {
  const campos = {
    nome: values.nome,
    faixa_pontos: numeroOuTexto(values.faixa),
    modelo: values.modelo,
    valor_mercado: valorEmReais(values.valor),
    ordem: numeroOuTexto(values.ordem),
  }
  return Object.fromEntries(Object.entries(campos).filter(([, valor]) => valor !== undefined))
}

const criar: Comando = {
  uso: 'premios criar --nome <n> --faixa <pts> --modelo <m> --valor <R$> --estoque <n> [--ordem <n>] [--idem <uuid>]',
  resumo: 'Cria um prêmio (G5; só o administrador): nasce inativo; o mesmo --idem devolve o mesmo prêmio',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, ...OPCOES_DO_PREMIO, estoque: { type: 'string' }, idem: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    // P-130: gerado aqui, como a tela gera ao abrir a folha; repetir com o mesmo --idem não cria outro prêmio.
    const idem = values.idem ?? randomUUID()
    const entrada = {
      ...camposDoPremio(values),
      ...(values.estoque === undefined ? {} : { estoque_inicial: numeroOuTexto(values.estoque) }),
      idem,
    }
    const r = await premios.criar(amb.deps, { entrada, token, ctx })
    return imprimirResultado(
      r,
      values.json,
      (d) =>
        `Prêmio #${String(d.id)} ${d.repetido ? 'já criado com este idem (nenhum novo)' : 'criado (inativo)'}. ` +
        `Ative: pnpm cli premios ativar --id ${String(d.id)} · idem ${idem}`,
    )
  },
}

const editar: Comando = {
  uso: 'premios editar --id <n> [--nome] [--faixa] [--modelo] [--valor] [--ordem] [--descricao <texto>]',
  resumo:
    'Edita um prêmio (G6; só o administrador): pontos só sem resgate; nome e modelo só sem brinde; descrição sempre ("" tira)',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, ...OPCOES_DO_PREMIO, id: { type: 'string' }, descricao: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    // brindes_especificacao: `\n` digitado vira quebra de linha (o terminal não manda Enter dentro do argumento).
    const descricao = values.descricao?.replaceAll('\\n', '\n')
    const entrada = {
      id: numeroOuTexto(values.id),
      ...camposDoPremio(values),
      ...(descricao === undefined ? {} : { descricao }),
    }
    const r = await premios.editar(amb.deps, { entrada, token, ctx })
    return imprimirResultado(r, values.json, (d) => `Prêmio #${String(d.id)} atualizado.`)
  },
}

/** Os serviços da foto do brinde com o Storage do cliente secreto (como os do cupom). */
export function servicosDaImagemDoPremio(amb: AmbienteDaCli): ServicosDaImagemDoPremio {
  return criarServicosDaImagemDoPremio({ imagens: criarArmazemDeImagensDoPremio(criarDbAdmin(amb.env).storage) })
}

/** Foto do brinde sintética (metadados de todo tipo e lixo depois do EOI), no limite de 1.600 px; nunca da internet. */
export function fotoDoBrindeSintetica(): Uint8Array {
  return fotoCupomSintetica({ largura: 1200, altura: 900 })
}

const imagem: Comando = {
  uso: 'premios imagem --id <n> (--arquivo <f.jpg> | --foto-sintetica) | premios imagem remover --id <n>',
  resumo:
    'Foto da faixa (só o administrador): URL de upload, PUT como o navegador e tratamento sem decodificar; ou remover',
  async executar({ args }) {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        ...OPCOES_COMUNS,
        id: { type: 'string' },
        arquivo: { type: 'string' },
        'foto-sintetica': { type: 'boolean', default: false },
      },
    })
    const remover = positionals[0] === 'remover'
    if (positionals.length > 1 || (positionals.length === 1 && !remover)) {
      throw new ErroDeUso('Use premios imagem --id <n> --foto-sintetica|--arquivo <f.jpg>, ou premios imagem remover.')
    }
    const amb = ambienteDaEquipe()
    const servicos = servicosDaImagemDoPremio(amb)
    if (remover) {
      const { token, ctx } = sessaoDaPersona(amb, values.sessao)
      const r = await servicos.removerImagem(amb.deps, { entrada: { id: numeroOuTexto(values.id) }, token, ctx })
      return imprimirResultado(r, values.json, (d) =>
        d.removida ? `Foto do prêmio #${String(d.id)} removida.` : `O prêmio #${String(d.id)} já estava sem foto.`,
      )
    }
    if ((values.arquivo === undefined) === !values['foto-sintetica']) {
      throw new ErroDeUso('Informe --arquivo <f.jpg> ou --foto-sintetica (um dos dois).')
    }
    // O arquivo é lido antes de pedir a URL: um erro de uso não gasta o limite de uploads.
    const bytes = values.arquivo === undefined ? fotoDoBrindeSintetica() : lerArquivoDaFoto(values.arquivo)
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const pedido = await servicos.pedirUploadImagem(amb.deps, {
      entrada: { id: numeroOuTexto(values.id) },
      token,
      ctx,
    })
    if (!pedido.ok) return imprimirResultado(pedido, values.json, () => '')
    // O papel do navegador do administrador: PUT direto na URL assinada (nunca impressa), sem upsert.
    const arquivo = await enviarArquivo(pedido.dados.url_upload, bytes, {
      origem: amb.env.SUPABASE_URL,
      apikey: amb.env.SUPABASE_PUBLISHABLE_KEY,
    })
    if (!arquivo.enviado) {
      const http = arquivo.status_http === null ? 'sem resposta' : `HTTP ${String(arquivo.status_http)}`
      const mensagem = `O Storage não aceitou o arquivo (${http}). Tente de novo.`
      if (values.json) escreverJson({ ok: false, erro: 'arquivo_recusado', mensagem, arquivo })
      else escreverErro(`✗ ${mensagem} (arquivo_recusado)`)
      return 1
    }
    const r = await servicos.processarImagem(amb.deps, { entrada: { upload_id: pedido.dados.upload_id }, token, ctx })
    return imprimirResultado(
      r,
      values.json,
      (d) =>
        `Foto do prêmio #${String(d.id)} trocada: ${String(d.bytes_final)} bytes, metadados removidos. ` +
        `Pública em ${d.imagem_url ?? '(sem URL)'}`,
    )
  },
}

function ativacao(ativo: boolean): Comando {
  const acao = ativo ? 'ativar' : 'desativar'
  return {
    uso: `premios ${acao} --id <n>`,
    resumo: ativo
      ? 'Ativa a faixa (G7): aparece no site e concede o brinde, em lote, a quem já tem os pontos (S-09)'
      : 'Desativa a faixa (G7): sai do site; brinde já concedido continua; com resgate, nunca é apagada',
    async executar({ args }) {
      const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, id: { type: 'string' } } })
      const amb = ambienteDaEquipe()
      const { token, ctx } = sessaoDaPersona(amb, values.sessao)
      const servico = ativo ? premios.ativar : premios.desativar
      const r = await servico(amb.deps, { entrada: { id: numeroOuTexto(values.id) }, token, ctx })
      return imprimirResultado(
        r,
        values.json,
        (d) =>
          `Prêmio #${String(d.id)} ${d.ativo ? 'ativo (no site)' : 'inativo (fora do site)'}.` +
          (d.retroativos.concedidos === 0 ? '' : ` ${String(d.retroativos.concedidos)} brinde(s) concedido(s) agora.`) +
          (d.retroativos.restantes === 0
            ? ''
            : ` Faltam ${String(d.retroativos.restantes)}: rode premios ativar --id ${String(d.id)} de novo.`),
      )
    },
  }
}

const apagar: Comando = {
  uso: 'premios apagar --id <n>',
  resumo: 'Apaga o prêmio nunca usado (só o administrador); com resgate, só desativar',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, id: { type: 'string' } } })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await premios.apagar(amb.deps, { entrada: { id: numeroOuTexto(values.id) }, token, ctx })
    return imprimirResultado(r, values.json, (d) => `Prêmio #${String(d.id)} apagado.`)
  },
}

export const comandosDosPremios = {
  criar,
  editar,
  ativar: ativacao(true),
  desativar: ativacao(false),
  apagar,
  imagem,
}
