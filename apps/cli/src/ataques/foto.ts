/**
 * Ataques de foto (P-031; S-03, S1): arquivos que um participante mal-intencionado mandaria no lugar da foto do cupom.
 *
 * Hoje (Dia 2) o alvo é o tratamento puro, `tratarFoto` de `@baly/core/foto`, o mesmo que o `cupom processar` usa: sem
 * rede, sem banco, sem decodificar imagem. Cada um dos 29 `ARQUIVOS_HOSTIS` do gerador precisa sair recusado com o
 * código do contrato; a foto cheia de metadados precisa sair limpa; e os de tamanho não podem passar nem travar a CPU.
 * No Dia 3, os mesmos arquivos vão contra o serviço `cupom processar`, pelo Storage.
 */
import { FOTO_MAX_BYTES, tratarFoto } from '@baly/core/foto'
import type { ErroFoto, ResultadoFoto } from '@baly/core/foto'
import {
  app0Jfif,
  ARQUIVOS_HOSTIS,
  concatenar,
  dadosCinza,
  dht,
  dqt,
  fotoCupomSintetica,
  fotoCupomSinteticaLimpa,
  GPS_SINTETICO,
  jpegMinimo,
  MARCADOR,
  marcador,
  sof,
  sos,
} from '@baly/core/foto/sintetico'
import type { Cenario, ResultadoDoCenario } from './tipos.ts'

/** Bloqueado só quando o tratamento recusa com o código esperado: outro código mostraria a mensagem errada. */
export function avaliarRecusa(esperado: ErroFoto, resultado: ResultadoFoto): ResultadoDoCenario {
  if (resultado.ok) {
    const { largura, altura } = resultado.dados
    return {
      bloqueado: false,
      evidencia: `ACEITA como foto ${String(largura)}×${String(altura)}, esperado ${esperado}`,
    }
  }
  if (resultado.erro !== esperado) {
    return { bloqueado: false, evidencia: `recusada com ${resultado.erro}, esperado ${esperado}` }
  }
  return { bloqueado: true, evidencia: `recusada: ${resultado.erro} (${resultado.motivo}, ${resultado.detalhe})` }
}

const contem = (bytes: Uint8Array, agulha: Uint8Array | string): boolean =>
  Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).includes(
    typeof agulha === 'string' ? agulha : Buffer.from(agulha),
  )

const iguais = (a: Uint8Array, b: Uint8Array): boolean => Buffer.compare(a, b) === 0

const hostis: readonly Cenario[] = Object.entries(ARQUIVOS_HOSTIS).map(([chave, hostil]) => ({
  id: `foto-hostil-${chave}`,
  ataque: `Mandar ${hostil.descricao} como foto do cupom`,
  executar: () => Promise.resolve(avaliarRecusa(hostil.erro, tratarFoto(hostil.bytes()))),
}))

/** Metadados de todo tipo (EXIF com GPS, XMP, ICC, Photoshop, APP15, comentário) e HTML depois do EOI (S03-03). */
const metadados: Cenario = {
  id: 'foto-metadados',
  ataque: 'Mandar foto com GPS no EXIF, XMP, perfil ICC, comentário e HTML colado depois do EOI',
  executar() {
    const resultado = tratarFoto(fotoCupomSintetica())
    if (!resultado.ok) {
      return Promise.resolve({
        bloqueado: false,
        evidencia: `recusada (${resultado.erro}): a foto limpável não passou`,
      })
    }
    const { bytes, largura, altura, segmentosRemovidos } = resultado.dados
    const sobras = [
      ...(contem(bytes, GPS_SINTETICO) ? ['GPS'] : []),
      ...(contem(bytes, 'Exif') ? ['Exif'] : []),
      ...(contem(bytes, 'xmpmeta') ? ['XMP'] : []),
      ...(contem(bytes, '<html>') ? ['HTML'] : []),
    ]
    const limpa = sobras.length === 0 && iguais(bytes, fotoCupomSinteticaLimpa())
    return Promise.resolve({
      bloqueado: limpa,
      evidencia: limpa
        ? `aceita limpa (${String(largura)}×${String(altura)}): ${String(segmentosRemovidos)} segmentos de metadados ` +
          'removidos e o lixo depois do EOI cortado; sem GPS, Exif, XMP nem HTML no arquivo final'
        : `aceita, mas o arquivo final ${sobras.length > 0 ? `ainda tem ${sobras.join(', ')}` : 'não é o esperado'}`,
    })
  },
}

/** 5 MB: um JPEG válido seguido de zeros. O tamanho é conferido antes de qualquer leitura dos bytes. */
const arquivoGrande: Cenario = {
  id: 'foto-arquivo-grande',
  ataque: 'Mandar um arquivo de 5 MB (o limite é 3 MB)',
  executar: () =>
    Promise.resolve(
      avaliarRecusa('foto_grande', tratarFoto(concatenar(jpegMinimo(), new Uint8Array(5 * 1024 * 1024)))),
    ),
}

/** Tempo máximo para o tratamento de um arquivo no limite de tamanho: muito acima do esperado (tempo linear). */
const TEMPO_MAXIMO_MS = 2000

/**
 * Quase 3 MB só de comentários vazios (`FF FE 00 02`) antes da imagem: centenas de milhares de segmentos, para tentar
 * esgotar a CPU do servidor. A varredura é uma passada só; os comentários saem e a foto passa.
 */
const segmentosEmMassa: Cenario = {
  id: 'foto-segmentos-em-massa',
  ataque: 'Mandar quase 3 MB de segmentos vazios para travar a CPU do servidor',
  executar() {
    const imagem = concatenar(app0Jfif(), dqt(), sof(64, 48), dht(), sos(), dadosCinza(64, 48))
    const quantidade = Math.floor((FOTO_MAX_BYTES - imagem.length - 4) / 4)
    const pequenos = new Uint8Array(quantidade * 4)
    for (let i = 0; i < quantidade; i++) pequenos.set([0xff, MARCADOR.COM, 0, 2], i * 4)
    const arquivo = concatenar(marcador(MARCADOR.SOI), pequenos, imagem, marcador(MARCADOR.EOI))

    const inicio = performance.now()
    const resultado = tratarFoto(arquivo)
    const ms = Math.round(performance.now() - inicio)
    const removidos = resultado.ok ? resultado.dados.segmentosRemovidos : 0
    const rapido = ms <= TEMPO_MAXIMO_MS
    const tamanho = `${String(Math.round(arquivo.length / 1024))} KB`
    if (!resultado.ok) {
      return Promise.resolve({
        bloqueado: rapido,
        evidencia: `${tamanho}: recusada (${resultado.erro}) em ${String(ms)} ms`,
      })
    }
    return Promise.resolve({
      bloqueado: rapido && removidos === quantidade,
      evidencia:
        `${tamanho}: ${String(removidos)} de ${String(quantidade)} segmentos removidos em ${String(ms)} ms ` +
        `(limite ${String(TEMPO_MAXIMO_MS)} ms)`,
    })
  },
}

export const foto: readonly Cenario[] = [...hostis, metadados, arquivoGrande, segmentosEmMassa]
