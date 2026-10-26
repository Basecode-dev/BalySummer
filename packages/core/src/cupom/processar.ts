import { FOTO_MAX_BYTES, tratarFoto } from '../foto/index.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro, Falha } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import type { ChamadorSql, Servico } from '../nucleo/servico.ts'
import type { ArmazemDeFotos } from './armazem.ts'
import { entradaProcessarFoto, saidaProcessarFoto } from './esquemas.ts'
import type { SaidaProcessarFoto } from './esquemas.ts'
import { caminhoDaFoto, FUNCOES_SQL_DO_CUPOM, respostaReservarUpload } from './sql.ts'
import type { MotivoRecusaUpload } from './sql.ts'

export const ERROS_DO_PROCESSAR = [
  'foto_tipo_invalido',
  'foto_grande',
  'foto_corrompida',
  'upload_expirado',
  'foto_ja_processada',
  'foto_invalida',
] as const satisfies readonly CodigoErro[]
export type CodigoDoProcessar = (typeof ERROS_DO_PROCESSAR)[number]
type ErroDoProcessar = CodigoDoProcessar | 'servico_pausado' | 'erro_interno'

export interface ExtrasDoProcessarFoto {
  readonly fotos: ArmazemDeFotos
}

/**
 * Marca o upload como recusado, com o motivo da lista fechada, e devolve o código do contrato. Melhor esforço: se o
 * próprio registro falhar, o participante recebe o mesmo código (o upload fica `processando` até o job de órfãs).
 */
async function recusar(
  sql: ChamadorSql,
  fotoId: string,
  motivo: MotivoRecusaUpload,
  erro: ErroDoProcessar,
): Promise<Falha<ErroDoProcessar>> {
  try {
    await sql.chamar(FUNCOES_SQL_DO_CUPOM.recusarUpload, { p_upload_id: fotoId, p_motivo: motivo })
  } catch {
    // o código devolvido não muda
  }
  return falha(erro)
}

/**
 * `cupom processar` (K9; S-03, pipeline; DECISOES §4, S1), sem Turnstile (vale a posse do upload emitido):
 * 1. `claim_upload`: do dono, `emitido` e dentro de `expira_em` → `processando`, uma vez só;
 * 2. tamanho pelos metadados, antes de baixar (> 3 MB → `photo_too_big`);
 * 3. baixa do `cupons-upload` e trata em TypeScript puro, **sem decodificar a imagem** (`tratarFoto`);
 * 4. grava o final no `cupons` (sem `upsert`) → `register_receipt_photo`.
 * Toda recusa dos passos 2 e 3, e a falha do Storage, chamam `reject_upload` com o motivo; registro recusado apaga a
 * foto final. Nada de caminho, hash ou dimensão vem do cliente, e nada disso sai na resposta.
 *
 * O original **fica** no `cupons-upload` (P-108): com o caminho ocupado, a `url_upload` (sem `upsert`, token de 2 h)
 * recusa um PUT repetido com 409, em vez de aceitar um arquivo que nunca seria processado. Quem o apaga é o job
 * `limpar-fotos`, que o recebe da `storage_cleanup_candidates` só 3 h depois da emissão, com o token já vencido.
 */
export function criarProcessarFoto({ fotos }: ExtrasDoProcessarFoto): Servico<SaidaProcessarFoto, CodigoDoProcessar> {
  return servico({
    nome: 'cupom.processar',
    entrada: entradaProcessarFoto,
    saida: saidaProcessarFoto,
    erros: ERROS_DO_PROCESSAR,
    registrarAcesso: 'cupom.processar',
    executar: async ({ foto_id }, { sessao, sql }) => {
      const reservado = await sql.chamar(FUNCOES_SQL_DO_CUPOM.reservarUpload, { p_upload_id: foto_id })
      if (!reservado.ok) return reservado
      const caminho = caminhoDaFoto(sessao.user_id, foto_id)
      const lido = respostaReservarUpload.safeParse(reservado.dados)
      // Caminho fora da pasta de quem pediu: nada é lido nem gravado, e o upload reservado é encerrado.
      if (!lido.success || lido.data.path !== caminho) return recusar(sql, foto_id, 'erro_interno', 'erro_interno')

      const metadados = await fotos.metadadosDoOriginal(caminho)
      if (metadados === null) return recusar(sql, foto_id, 'storage_unavailable', 'servico_pausado')
      if (!metadados.existe) return recusar(sql, foto_id, 'photo_unprocessable', 'foto_corrompida')
      if (metadados.bytes !== null && metadados.bytes > FOTO_MAX_BYTES) {
        return recusar(sql, foto_id, 'photo_too_big', 'foto_grande')
      }

      const baixado = await fotos.baixarOriginal(caminho, FOTO_MAX_BYTES)
      if (!baixado.ok) {
        if (baixado.motivo === 'grande') return recusar(sql, foto_id, 'photo_too_big', 'foto_grande')
        if (baixado.motivo === 'ausente') return recusar(sql, foto_id, 'photo_unprocessable', 'foto_corrompida')
        return recusar(sql, foto_id, 'storage_unavailable', 'servico_pausado')
      }

      const tratada = tratarFoto(baixado.bytes, { maxBytes: FOTO_MAX_BYTES })
      if (!tratada.ok) return recusar(sql, foto_id, tratada.motivo, tratada.erro)
      const foto = tratada.dados

      if (!(await fotos.gravarFinal(caminho, foto.bytes))) {
        return recusar(sql, foto_id, 'storage_unavailable', 'servico_pausado')
      }
      const registro = await sql.chamar(FUNCOES_SQL_DO_CUPOM.registrarFoto, {
        p_upload_id: foto_id,
        p_bytes: foto.bytesFinal,
        p_largura: foto.largura,
        p_altura: foto.altura,
        p_sha256: foto.sha256Final,
        p_sha256_original: foto.sha256Original,
      })
      if (!registro.ok) {
        await fotos.apagarFinal(caminho)
        return registro
      }
      return ok<SaidaProcessarFoto>({ foto_id, bytes_final: foto.bytesFinal, metadados_removidos: true })
    },
  })
}
