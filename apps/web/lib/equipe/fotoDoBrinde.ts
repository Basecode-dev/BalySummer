/**
 * A foto do brinde no navegador do administrador (brindes_especificacao), na ordem do cupom: comprime (JPEG, lado
 * maior ≤ 1.600 px, até 1 MB) → pede a URL de upload (o servidor decide o caminho) → PUT direto na URL assinada (sem
 * cookie, só na origem do Supabase do projeto) → o servidor trata sem decodificar e troca a foto. As etapas chegam
 * injetadas (a tela passa as reais; os testes, dublês). Puro: nenhum segredo, nada guardado; a URL de upload nunca é
 * registrada.
 */

export type ErroDaFoto = 'foto_tipo_invalido' | 'foto_grande' | 'foto_corrompida'

export type FotoPreparadaDoBrinde =
  { readonly ok: true; readonly blob: Blob } | { readonly ok: false; readonly erro: ErroDaFoto }

export interface FalhaDoServidor {
  readonly ok: false
  readonly erro: string
  readonly mensagem: string
}

export type RespostaDoPedido =
  { readonly ok: true; readonly dados: { readonly upload_id: string; readonly url_upload: string } } | FalhaDoServidor

export type RespostaDoProcessamento =
  { readonly ok: true; readonly dados: { readonly imagem_url: string | null } } | FalhaDoServidor

export interface EtapasDaFoto {
  preparar(): Promise<FotoPreparadaDoBrinde>
  pedir(): Promise<RespostaDoPedido>
  enviar(url: string, foto: Blob): Promise<{ readonly ok: boolean }>
  processar(uploadId: string): Promise<RespostaDoProcessamento>
}

export type ResultadoDaFoto =
  | { readonly ok: true; readonly imagemUrl: string | null }
  /** `codigo`: da compressão (texto do contrato pelo código) ou do servidor (com a mensagem pronta). */
  | { readonly ok: false; readonly etapa: 'preparar'; readonly codigo: ErroDaFoto }
  | { readonly ok: false; readonly etapa: 'pedir' | 'processar'; readonly falha: FalhaDoServidor }
  | { readonly ok: false; readonly etapa: 'enviar' }

export async function enviarFotoDoBrinde(etapas: EtapasDaFoto): Promise<ResultadoDaFoto> {
  // Comprimir antes de pedir a URL: uma foto que não abre não gasta o limite de uploads.
  const preparada = await etapas.preparar()
  if (!preparada.ok) return { ok: false, etapa: 'preparar', codigo: preparada.erro }
  const pedido = await etapas.pedir()
  if (!pedido.ok) return { ok: false, etapa: 'pedir', falha: pedido }
  const envio = await etapas.enviar(pedido.dados.url_upload, preparada.blob)
  if (!envio.ok) return { ok: false, etapa: 'enviar' }
  const processado = await etapas.processar(pedido.dados.upload_id)
  if (!processado.ok) return { ok: false, etapa: 'processar', falha: processado }
  return { ok: true, imagemUrl: processado.dados.imagem_url }
}
