'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import type { SaidaChecarChave } from '@baly/core/cupom/esquemas'
import { cx } from '@/components/app/colega'
import { Icone } from '@/components/app/Icone'
import { checarChaveAcao } from '@/lib/acoes/cupom'
import { chaveDoTextoColado, formatarChave, prevalidarChave, TAMANHO_DA_CHAVE } from '@/lib/cupom/chave'
import { ehErroDeSessao } from '@/lib/cupom/erros'
import { semQueda } from '@/lib/cupom/semQueda'
import { mensagem } from '@/lib/mensagens'
import { chaveDoCodigoDeBarras, chaveDoQr } from '@/lib/qr/chaveLida'
import { criarDetectorDeChave, iphoneInstalado, lerDaImagem } from '@/lib/qr/leitor'
import type { Detector } from '@/lib/qr/leitor'
import { LeitorCamera } from './LeitorCamera.tsx'

/** S-29: a pausa antes de a câmera aceitar de novo o mesmo QR, depois de uma conferência sem resposta. */
const PAUSA_DEPOIS_DE_SEM_RESPOSTA_MS = 3000

/**
 * Passo 1 do `app-cupom.html` do colega (K1 a K5): o leitor (câmera ao vivo, que lê o QR da NFC-e e o código de
 * barras da NF-e no **aparelho**), "Ler de uma foto" e "Digitar a chave" (a janela dele). Só a chave vai ao servidor
 * (`checarChave`); o texto lido nunca sai do aparelho. Os resultados são os 5 estados do mockup (encontrado, já
 * utilizado, chave inválida, fora do período, QR não reconhecido), no mesmo lugar; outra recusa usa o texto do serviço.
 */

export type EstadoDaChave =
  { readonly tipo: 'usado' | 'invalida' | 'periodo' | 'qr' } | { readonly tipo: 'outro'; readonly mensagem: string }

const DA_CHAVE_INVALIDA = new Set([
  'chave_formato',
  'chave_dv',
  'chave_uf',
  'chave_cnpj_dv',
  'chave_modelo',
  'chave_tpemis',
  'chave_numero',
])

/** O estado do mockup para uma recusa do servidor (também usado pelo envio, que devolve a pessoa ao passo 1). */
export function estadoDaRecusa(erro: string, texto: string): EstadoDaChave {
  if (erro === 'chave_ja_usada') return { tipo: 'usado' }
  if (erro === 'chave_fora_periodo' || erro === 'chave_futura') return { tipo: 'periodo' }
  if (DA_CHAVE_INVALIDA.has(erro)) return { tipo: 'invalida' }
  return { tipo: 'outro', mensagem: texto }
}

/** Período das compras já formatado (`dd/mm/aaaa`), que o servidor lê do `regras` (P-259). */
export interface PeriodoDasCompras {
  readonly inicio: string
  readonly fim: string
}

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

function Recusa({
  estado,
  periodo,
  aoLerOutro,
}: {
  readonly estado: EstadoDaChave
  readonly periodo: PeriodoDasCompras
  readonly aoLerOutro: () => void
}) {
  const textos: Record<EstadoDaChave['tipo'], readonly [string, string | null]> = {
    usado: ['Documento já utilizado', 'Cada documento fiscal vale uma única vez no programa, em um único CPF.'],
    invalida: [
      'Chave inválida',
      'Confira os números. A chave tem 44 dígitos e precisa ser de um documento fiscal eletrônico válido.',
    ],
    periodo: ['Compra fora do período', `Só valem compras feitas entre ${periodo.inicio} a ${periodo.fim}.`],
    qr: ['QR code não reconhecido', 'Este QR code não é de um documento fiscal eletrônico. Digite a chave de acesso.'],
    outro: [estado.tipo === 'outro' ? estado.mensagem : '', null],
  }
  const [titulo, texto] = textos[estado.tipo]
  return (
    <div className={cx('resultado resultado--erro')} role="status">
      <span className={cx('resultado__ico')}>
        <Icone nome="alerta" />
      </span>
      <div className={cx('pilha')} style={g('6px')}>
        <b>{titulo}</b>
        {texto === null ? null : <p className={cx('suave peq')}>{texto}</p>}
        {estado.tipo === 'usado' ? (
          <button
            className={cx('botao botao--contorno botao--peq')}
            type="button"
            style={{ justifySelf: 'start' }}
            onClick={aoLerOutro}
          >
            Ler outro cupom
          </button>
        ) : null}
      </div>
    </div>
  )
}

export function PassoChave({
  periodo,
  encontrada,
  estadoInicial,
  aoEncontrar,
  aoLimpar,
  aoSessaoEncerrada,
}: {
  readonly periodo: PeriodoDasCompras
  readonly encontrada: SaidaChecarChave | null
  readonly estadoInicial: EstadoDaChave | null
  readonly aoEncontrar: (dados: SaidaChecarChave) => void
  readonly aoLimpar: () => void
  readonly aoSessaoEncerrada: () => void
}) {
  const [detector, setDetector] = useState<Detector | null>(null)
  const [instalado, setInstalado] = useState(false)
  const [cameraFalhou, setCameraFalhou] = useState(false)
  const [estado, setEstado] = useState<EstadoDaChave | null>(estadoInicial)
  const [digitada, setDigitada] = useState('')
  const [erroDoCampo, setErroDoCampo] = useState<string | null>(null)
  const [lendoFoto, setLendoFoto] = useState(false)
  const [pendente, iniciar] = useTransition()
  const arquivo = useRef<HTMLInputElement>(null)
  const janela = useRef<HTMLDialogElement>(null)
  /** O último código lido pela câmera: lido de novo (ainda na frente da câmera), é ignorado, sem nova consulta. */
  const ultimoLido = useRef<string | null>(null)

  useEffect(() => {
    let vivo = true
    setInstalado(iphoneInstalado())
    void criarDetectorDeChave().then((d) => {
      if (vivo) setDetector(d)
    })
    return () => {
      vivo = false
    }
  }, [])

  useEffect(() => {
    setEstado(estadoInicial)
  }, [estadoInicial])

  function conferir(chave: string): void {
    setEstado(null)
    iniciar(async () => {
      const resposta = await semQueda(() => checarChaveAcao(chave))
      janela.current?.close()
      if (resposta.ok) {
        setDigitada('')
        aoEncontrar(resposta.dados)
        return
      }
      // S-29 (P-344): a conferência não respondeu (só leitura); a pessoa confere de novo. Depois de uma pausa, a câmera
      // volta a aceitar o mesmo QR (sem isso, ignoraria a leitura repetida; sem a pausa, consultaria em ciclo enquanto
      // o QR fica na frente dela).
      if (resposta.erro === 'sem_resposta') {
        setEstado({ tipo: 'outro', mensagem: mensagem('tente_novamente') })
        setTimeout(() => {
          ultimoLido.current = null
        }, PAUSA_DEPOIS_DE_SEM_RESPOSTA_MS)
        return
      }
      if (ehErroDeSessao(resposta.erro)) {
        aoSessaoEncerrada()
        return
      }
      setEstado(estadoDaRecusa(resposta.erro, resposta.mensagem))
    })
  }

  /** O texto lido (câmera ou foto) → a chave, no aparelho: QR da NFC-e ou código de barras da NF-e. */
  function aoLerTexto(texto: string): void {
    const doQr = chaveDoQr(texto)
    if (doQr.ok) {
      conferir(doQr.chave)
      return
    }
    const deBarras = chaveDoCodigoDeBarras(texto)
    if (deBarras !== null) conferir(deBarras)
    else setEstado({ tipo: 'qr' })
  }

  async function aoEscolherFoto(lista: FileList | null): Promise<void> {
    const foto = lista?.[0]
    if (arquivo.current !== null) arquivo.current.value = ''
    if (foto === undefined || detector === null) return
    setEstado(null)
    setLendoFoto(true)
    const texto = await lerDaImagem(foto, detector)
    setLendoFoto(false)
    if (texto === null) setEstado({ tipo: 'qr' })
    else aoLerTexto(texto)
  }

  function aoEnviarDigitada(evento: SubmitEvent<HTMLFormElement>): void {
    evento.preventDefault()
    const problema = prevalidarChave(digitada)
    if (problema !== null) {
      setErroDoCampo(mensagem(problema))
      return
    }
    setErroDoCampo(null)
    conferir(digitada)
  }

  function lerOutro(): void {
    setEstado(null)
    setCameraFalhou(false)
    ultimoLido.current = null
    aoLimpar()
  }

  const cameraAtiva = detector !== null && !instalado && encontrada === null && !pendente && !cameraFalhou

  return (
    <>
      <LeitorCamera
        detector={detector}
        ativa={cameraAtiva}
        aviso={
          detector === null
            ? 'Leitura do QR indisponível neste navegador. Digite a chave.'
            : instalado
              ? 'No app instalado, leia o QR de uma foto.'
              : cameraFalhou
                ? 'Não foi possível usar a câmera. Leia de uma foto ou digite a chave.'
                : pendente
                  ? 'Conferindo…'
                  : null
        }
        aoLer={(texto) => {
          ultimoLido.current = texto
          aoLerTexto(texto)
        }}
        ignorar={(texto) => texto === ultimoLido.current}
        aoFalhar={() => {
          setCameraFalhou(true)
        }}
      />
      <div className={cx('linha')}>
        <>
          <button
            className={cx('botao botao--contorno')}
            type="button"
            disabled={detector === null || lendoFoto || pendente}
            onClick={() => {
              arquivo.current?.click()
            }}
          >
            <Icone nome="galeria" />
            Ler de uma foto
          </button>
          <input
            ref={arquivo}
            className={cx('sr')}
            type="file"
            accept="image/*"
            capture="environment"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(evento) => {
              void aoEscolherFoto(evento.currentTarget.files)
            }}
          />
        </>
        <button
          className={cx('botao botao--contorno')}
          type="button"
          onClick={() => {
            setErroDoCampo(null)
            janela.current?.showModal()
          }}
        >
          <Icone nome="teclado" />
          Digitar a chave
        </button>
      </div>

      {lendoFoto ? (
        <p className={cx('peq suave')} role="status">
          Lendo a foto…
        </p>
      ) : null}

      {encontrada === null ? null : (
        <div className={cx('resultado')} role="status">
          <span className={cx('resultado__ico')}>
            <Icone nome="check" />
          </span>
          <div className={cx('pilha')} style={{ ...g('12px'), minWidth: 0 }}>
            <b>Documento fiscal encontrado</b>
            <dl className={cx('dados')}>
              <dt>Loja</dt>
              <dd>
                {encontrada.loja === null ? null : `${encontrada.loja} · `}CNPJ {encontrada.cnpj}
              </dd>
              <dt>UF</dt>
              <dd>{encontrada.uf}</dd>
              <dt>Compra</dt>
              <dd>{encontrada.emissao}</dd>
              <dt>Tipo</dt>
              <dd>{encontrada.modelo === 65 ? 'NFC-e (cupom fiscal eletrônico)' : 'NF-e (nota fiscal eletrônica)'}</dd>
              <dt>Chave</dt>
              <dd className={cx('mono mini')}>{formatarChave(encontrada.chave)}</dd>
            </dl>
            <div className={cx('conferido')}>
              <span>Chave válida</span>
              <span>Compra dentro do período</span>
              <span>Ainda não cadastrado</span>
            </div>
          </div>
        </div>
      )}
      {estado === null || encontrada !== null ? null : (
        <Recusa estado={estado} periodo={periodo} aoLerOutro={lerOutro} />
      )}

      <dialog
        ref={janela}
        className={cx('janela')}
        id="digitar"
        aria-labelledby="digitar-t"
        onClick={(evento) => {
          if (evento.target === janela.current) janela.current.close()
        }}
      >
        <div className={cx('janela__topo')}>
          <h2 id="digitar-t">Digitar a chave</h2>
          <button
            className={cx('fechar')}
            type="button"
            aria-label="Fechar"
            onClick={() => {
              janela.current?.close()
            }}
          >
            ×
          </button>
        </div>
        <div className={cx('janela__corpo')}>
          <p className={cx('suave peq')}>
            A chave de acesso tem 44 números. No cupom (NFC-e) fica abaixo do QR code; na nota de compra on-line (NF-e)
            fica no topo do documento.
          </p>
          <p className={cx('suave peq')}>
            No iPhone: aponte a câmera do celular para o QR code, toque e segure o link que aparece, escolha
            &quot;Copiar&quot; e cole aqui.
          </p>
          <form className={cx('pilha')} style={g('14px')} onSubmit={aoEnviarDigitada} noValidate>
            <div className={cx('campo', erroDoCampo !== null && 'campo--erro')}>
              <label htmlFor="chave">Chave de acesso</label>
              <input
                className={cx('entrada mono')}
                id="chave"
                inputMode="text"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                placeholder="0000 0000 0000 0000 …"
                value={formatarChave(digitada)}
                aria-invalid={erroDoCampo === null ? undefined : true}
                aria-describedby={erroDoCampo === null ? 'chave-conta' : 'chave-conta chave-erro'}
                onChange={(evento) => {
                  // Os 44 caracteres ou o link do QR colado (iPhone): o link é lido aqui e só a chave fica.
                  const colado = chaveDoTextoColado(evento.currentTarget.value)
                  if ('erro' in colado) {
                    setDigitada('')
                    setErroDoCampo(mensagem('qr_nao_reconhecido'))
                    return
                  }
                  setErroDoCampo(null)
                  setDigitada(colado.chave)
                }}
              />
              <small id="chave-conta">{digitada.length} de 44 números</small>
              {erroDoCampo === null ? null : (
                <p className={cx('campo__erro')} id="chave-erro">
                  {erroDoCampo}
                </p>
              )}
            </div>
            <button
              className={cx('botao botao--bloco')}
              type="submit"
              disabled={pendente || digitada.length !== TAMANHO_DA_CHAVE}
            >
              Conferir chave
            </button>
          </form>
        </div>
      </dialog>
    </>
  )
}
