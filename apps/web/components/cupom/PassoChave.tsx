'use client'

import { useEffect, useId, useRef, useState, useTransition } from 'react'
import type { SubmitEvent } from 'react'
import type { SaidaChecarChave } from '@baly/core/cupom/esquemas'
import { Icone } from '@/components/app/Icone'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { Campo } from '@/components/ui/Campo'
import { classes } from '@/components/ui/classes'
import { checarChaveAcao } from '@/lib/acoes/cupom'
import { formatarChave, normalizarDigitada, prevalidarChave, TAMANHO_DA_CHAVE } from '@/lib/cupom/chave'
import { ehErroDeSessao } from '@/lib/cupom/erros'
import { mensagem, preencher, rotulosDoParticipante as r } from '@/lib/mensagens'
import { chaveDoCodigoDeBarras, chaveDoQr } from '@/lib/qr/chaveLida'
import { criarDetector, iphoneInstalado, lerDaImagem } from '@/lib/qr/leitor'
import type { Detector } from '@/lib/qr/leitor'
import { LeitorCamera } from './LeitorCamera.tsx'
import estilos from './cupom.module.css'

/**
 * Passo 1 · a chave (K1 a K5). NFC-e: QR pela câmera ou por foto (`BarcodeDetector` nativo, `qr_code`) e leitura da
 * chave pelo `lerQr` do core **no aparelho**. NF-e: código de barras do DANFE (`code_128`). "Digitar a chave" sempre
 * existe. Só a chave vai ao servidor (`checarChave`); o texto lido nunca sai do aparelho.
 */

export type TipoDeNota = 'nfce' | 'nfe'

export interface PropsPassoChave {
  readonly tipo: TipoDeNota
  readonly encontrada: SaidaChecarChave | null
  readonly erroInicial: string | null
  readonly aoEncontrar: (dados: SaidaChecarChave) => void
  readonly aoLimpar: () => void
  readonly aoSessaoEncerrada: () => void
}

type Modo = 'escolher' | 'camera' | 'digitar'

export function PassoChave({
  tipo,
  encontrada,
  erroInicial,
  aoEncontrar,
  aoLimpar,
  aoSessaoEncerrada,
}: PropsPassoChave) {
  const formato = tipo === 'nfce' ? 'qr_code' : 'code_128'
  const [detector, setDetector] = useState<Detector | null>(null)
  const [instalado, setInstalado] = useState(false)
  const [modo, setModo] = useState<Modo>('escolher')
  const [digitada, setDigitada] = useState('')
  const [erroDoCampo, setErroDoCampo] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(erroInicial)
  const [pendente, iniciar] = useTransition()
  const arquivo = useRef<HTMLInputElement>(null)
  const idDoArquivo = useId()

  useEffect(() => {
    let vivo = true
    setDetector(null)
    setInstalado(iphoneInstalado())
    void criarDetector(formato).then((d) => {
      if (vivo) setDetector(d)
    })
    return () => {
      vivo = false
    }
  }, [formato])

  useEffect(() => {
    setErro(erroInicial)
  }, [erroInicial])

  function conferir(chave: string): void {
    setErro(null)
    iniciar(async () => {
      const resposta = await checarChaveAcao(chave)
      if (resposta.ok) {
        setModo('escolher')
        setDigitada('')
        aoEncontrar(resposta.dados)
        return
      }
      if (ehErroDeSessao(resposta.erro)) {
        aoSessaoEncerrada()
        return
      }
      setErro(resposta.mensagem)
    })
  }

  /** O texto lido (câmera ou foto) → a chave, no aparelho; o texto não é guardado nem mostrado. */
  function aoLerTexto(texto: string): void {
    setModo('escolher')
    if (tipo === 'nfce') {
      const lida = chaveDoQr(texto)
      if (lida.ok) conferir(lida.chave)
      else setErro(mensagem(lida.erro))
      return
    }
    const chave = chaveDoCodigoDeBarras(texto)
    if (chave === null) setErro(r.leitura_falhou)
    else conferir(chave)
  }

  async function aoEscolherFoto(lista: FileList | null): Promise<void> {
    const foto = lista?.[0]
    if (arquivo.current !== null) arquivo.current.value = ''
    if (foto === undefined || detector === null) return
    setErro(null)
    const texto = await lerDaImagem(foto, detector)
    if (texto === null) setErro(r.leitura_falhou)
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

  if (encontrada !== null) {
    return (
      <div className={estilos.resultado}>
        <span className={estilos.resultadoIcone}>
          <Icone nome="ok" />
        </span>
        <div className={estilos.resultadoCorpo}>
          <b>{r.nota_encontrada}</b>
          <dl className={estilos.dados}>
            {encontrada.loja === null ? null : (
              <>
                <dt>{r.dado_loja}</dt>
                <dd>{encontrada.loja}</dd>
              </>
            )}
            <dt>{r.dado_cnpj}</dt>
            <dd className={estilos.mono}>{encontrada.cnpj}</dd>
            <dt>{r.dado_uf}</dt>
            <dd>{encontrada.cidade === null ? encontrada.uf : `${encontrada.cidade}/${encontrada.uf}`}</dd>
            <dt>{r.dado_emissao}</dt>
            <dd>{encontrada.emissao}</dd>
            <dt>{r.dado_tipo}</dt>
            <dd>{encontrada.modelo === 65 ? r.modelo_65 : r.modelo_55}</dd>
            <dt>{r.dado_chave}</dt>
            <dd className={classes(estilos.mono, estilos.mini)}>{formatarChave(encontrada.chave)}</dd>
          </dl>
          <ul className={estilos.conferido}>
            <li>{r.conferido_chave}</li>
            <li>{r.conferido_periodo}</li>
            <li>{r.conferido_inedita}</li>
          </ul>
          <div>
            <Botao variante="contorno" pequeno onClick={aoLimpar}>
              {r.outra_nota}
            </Botao>
          </div>
        </div>
      </div>
    )
  }

  const textoCamera = tipo === 'nfce' ? r.ler_camera_qr : r.ler_camera_barras
  const textoFoto = tipo === 'nfce' ? r.ler_foto_qr : r.ler_foto_barras

  return (
    <div className={estilos.painel}>
      {modo === 'camera' && detector !== null ? (
        <>
          <LeitorCamera
            detector={detector}
            dica={tipo === 'nfce' ? r.camera_aponte_qr : r.camera_aponte_barras}
            aoLer={aoLerTexto}
            aoFalhar={() => {
              setModo('escolher')
              setErro(r.camera_indisponivel)
            }}
          />
          <div>
            <Botao
              variante="contorno"
              onClick={() => {
                setModo('escolher')
              }}
            >
              {r.parar_camera}
            </Botao>
          </div>
        </>
      ) : null}

      <div className={estilos.linha}>
        {detector !== null && !instalado && modo !== 'camera' ? (
          <Botao
            onClick={() => {
              setErro(null)
              setModo('camera')
            }}
          >
            <span className={estilos.botaoIcone}>
              <Icone nome="camera" />
            </span>
            {textoCamera}
          </Botao>
        ) : null}
        {detector !== null ? (
          <>
            <Botao
              variante={instalado ? 'primaria' : 'contorno'}
              onClick={() => {
                arquivo.current?.click()
              }}
            >
              <span className={estilos.botaoIcone}>
                <Icone nome="galeria" />
              </span>
              {textoFoto}
            </Botao>
            <input
              ref={arquivo}
              id={idDoArquivo}
              className={estilos.arquivo}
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
        ) : null}
        {modo !== 'digitar' ? (
          <Botao
            variante={detector === null ? 'primaria' : 'contorno'}
            onClick={() => {
              setErro(null)
              setModo('digitar')
            }}
          >
            <span className={estilos.botaoIcone}>
              <Icone nome="teclado" />
            </span>
            {r.digitar_chave}
          </Botao>
        ) : null}
      </div>

      {modo === 'digitar' ? (
        <form className={classes(estilos.painel, estilos.campoChave)} onSubmit={aoEnviarDigitada} noValidate>
          <Campo
            rotulo={r.chave_rotulo}
            nome="chave"
            autoComplete="off"
            inputMode="text"
            autoCapitalize="characters"
            spellCheck={false}
            dica={r.chave_dica}
            erro={erroDoCampo}
            value={formatarChave(digitada)}
            onChange={(evento) => {
              setErroDoCampo(null)
              setDigitada(normalizarDigitada(evento.currentTarget.value))
            }}
          />
          <p className={classes(estilos.mini, estilos.suave)}>{preencher(r.chave_conta, { n: digitada.length })}</p>
          <div>
            <Botao type="submit" carregando={pendente} disabled={digitada.length !== TAMANHO_DA_CHAVE}>
              {pendente ? r.conferindo : r.conferir_chave}
            </Botao>
          </div>
        </form>
      ) : null}

      {pendente && modo !== 'digitar' ? <p className={estilos.peq}>{r.conferindo}</p> : null}

      {erro === null ? null : <Alerta tipo="erro">{erro}</Alerta>}
    </div>
  )
}
