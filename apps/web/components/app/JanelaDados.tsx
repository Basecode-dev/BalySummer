'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, useState, useTransition } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import { Turnstile } from '@/components/seguranca/Turnstile'
import type { TurnstileControle } from '@/components/seguranca/Turnstile'
import { alterarDadosAcao } from '@/lib/acoes/perfil'
import { mascararCelular, mascararData } from '@/lib/formatos/mascaras'
import { rotulosDoParticipante as r } from '@/lib/mensagens'
import type { DadosSalvos } from './AvisosDoPerfil.tsx'
import { cx } from './colega.ts'
import { falhaDosDados, validarDados } from './dadosNaTela.ts'
import type { AvisoDaJanela, CampoDosDados, ErrosDosDados, ValoresDosDados } from './dadosNaTela.ts'
import { dataDoDia } from './datas.ts'
import { Icone } from './Icone.tsx'

/**
 * "Editar meus dados" (S-11, P-304; regulamento 9.6.1): o participante corrige nome, data de nascimento e celular, no
 * padrão da janela do endereço (`<dialog class="janela">`; folha de baixo no celular, até 560 px). Nome e nascimento já
 * vêm preenchidos com o que a página mostra (o dono já os vê); o celular começa em branco (mantém o atual: o servidor
 * só manda o mascarado). CPF e e-mail não se editam aqui: só pelo atendimento. A senha de novo e o Turnstile (`perfil`,
 * montado só com a janela aberta) protegem contra conta invadida. A validação daqui só espelha a do servidor
 * (`lib/validacao/cadastro.ts`), que confere tudo de novo, e o banco confere a idade outra vez. O que cada recusa
 * mostra fica em `dadosNaTela.ts` (puro, testado). Depois de uma recusa, o foco vai para o primeiro campo com erro ou,
 * sem campo, para o aviso (`role="alert"`). Ao salvar, fecha, recarrega e o Perfil diz o que mudou (`aoSalvar`). A
 * senha nunca volta. S-12 (regulamento vs3): com o endereço e o celular no perfil, os brindes que os aguardavam são
 * liberados para o envio, e o Perfil diz quantos.
 */

type Campo = CampoDosDados
type Erros = ErrosDosDados
type Valores = ValoresDosDados
type Aviso = AvisoDaJanela

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

export function JanelaDados({
  aberta,
  aoFechar,
  aoSalvar,
  nome,
  nascimento,
  nonce,
}: {
  readonly aberta: boolean
  readonly aoFechar: () => void
  readonly aoSalvar: (dados: DadosSalvos) => void
  /** O nome como a página mostra. */
  readonly nome: string
  /** `AAAA-MM-DD`, como o `conta.perfil` devolve; a janela mostra dd/mm/aaaa. */
  readonly nascimento: string
  readonly nonce: string | undefined
}) {
  const router = useRouter()
  const base = useId()
  const janela = useRef<HTMLDialogElement>(null)
  const avisoRef = useRef<HTMLDivElement>(null)
  const turnstile = useRef<TurnstileControle>(null)
  const [valores, setValores] = useState<Valores>(() => ({
    nome,
    nascimento: dataDoDia(nascimento),
    celular: '',
    senha: '',
  }))
  const [erros, setErros] = useState<Erros>({})
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [tentativa, setTentativa] = useState(0)
  const [salvando, iniciarSalvar] = useTransition()

  useEffect(() => {
    const el = janela.current
    if (el === null) return
    if (aberta && !el.open) {
      setValores({ nome, nascimento: dataDoDia(nascimento), celular: '', senha: '' })
      setErros({})
      setAviso(null)
      // O Turnstile é montado de novo ao abrir: o token de uma abertura anterior não vale mais.
      setToken(null)
      el.showModal()
    } else if (!aberta && el.open) {
      el.close()
    }
  }, [aberta, nome, nascimento])

  // Depois de cada tentativa recusada (aqui ou no servidor): foco no primeiro campo com erro ou, sem campo (robô,
  // limite, bloqueio, instabilidade), no aviso, para o leitor de tela ler o motivo.
  useEffect(() => {
    if (tentativa === 0) return
    const campoComErro = janela.current?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? null
    if (campoComErro === null) avisoRef.current?.focus()
    else campoComErro.focus()
  }, [tentativa])

  function mudar(campo: Campo, valor: string): void {
    setValores((atuais) => ({ ...atuais, [campo]: valor }))
    setErros((atuais) => Object.fromEntries(Object.entries(atuais).filter(([chave]) => chave !== campo)))
  }

  function salvar(evento: SubmitEvent<HTMLFormElement>): void {
    evento.preventDefault()
    const locais = validarDados(valores)
    if (Object.keys(locais.erros).length > 0) {
      setErros(locais.erros)
      setAviso(locais.aviso)
      setTentativa((t) => t + 1)
      return
    }
    if (token === null) {
      setAviso({ texto: r.endereco_aguarde_robo, alerta: false })
      setTentativa((t) => t + 1)
      return
    }
    const form = new FormData(evento.currentTarget)
    form.set('cf-turnstile-response', token)
    setErros({})
    setAviso(null)
    iniciarSalvar(async () => {
      const resposta = await alterarDadosAcao(form)
      turnstile.current?.reiniciar()
      setValores((atuais) => ({ ...atuais, senha: '' }))
      if (resposta.ok) {
        const { alterados, brindes_liberados, brindes_atualizados, brindes_com_a_logistica } = resposta.dados
        aoSalvar({ alterados, brindes_liberados, brindes_atualizados, brindes_com_a_logistica })
        aoFechar()
        router.refresh()
        return
      }
      const falha = falhaDosDados(resposta)
      if (falha.destino !== null) {
        router.replace(falha.destino)
        return
      }
      setErros(falha.erros)
      setAviso(falha.aviso)
      setTentativa((t) => t + 1)
    })
  }

  const id = (campo: string) => `${base}-${campo}`

  const campo = (
    nomeDoCampo: Campo,
    rotulo: string,
    extra: {
      readonly tipo?: 'text' | 'tel' | 'password'
      readonly auto: string
      readonly modo?: 'numeric' | 'tel'
      readonly exemplo?: string
      readonly dica?: string
      readonly mascara?: (valor: string) => string
    },
  ) => {
    const erro = erros[nomeDoCampo]
    const descricao = erro === undefined ? (extra.dica === undefined ? undefined : 'dica') : 'erro'
    return (
      <div className={cx('campo', erro !== undefined && 'campo--erro')}>
        <label htmlFor={id(nomeDoCampo)}>{rotulo}</label>
        <input
          className={cx('entrada')}
          id={id(nomeDoCampo)}
          name={nomeDoCampo}
          type={extra.tipo ?? 'text'}
          inputMode={extra.modo}
          autoComplete={extra.auto}
          placeholder={extra.exemplo}
          value={valores[nomeDoCampo]}
          aria-invalid={erro === undefined ? undefined : true}
          aria-describedby={descricao === undefined ? undefined : id(`${nomeDoCampo}-${descricao}`)}
          onChange={(e) => {
            const digitado = e.currentTarget.value
            mudar(nomeDoCampo, extra.mascara === undefined ? digitado : extra.mascara(digitado))
          }}
        />
        {erro === undefined ? (
          extra.dica === undefined ? null : (
            <p className={cx('mini suave')} id={id(`${nomeDoCampo}-dica`)}>
              {extra.dica}
            </p>
          )
        ) : (
          <p className={cx('campo__erro')} id={id(`${nomeDoCampo}-erro`)}>
            {erro}
          </p>
        )}
      </div>
    )
  }

  return (
    <dialog
      ref={janela}
      className={cx('janela')}
      aria-labelledby={id('titulo')}
      onClose={aoFechar}
      onClick={(evento) => {
        if (evento.target === janela.current) janela.current.close()
      }}
    >
      <div className={cx('janela__topo')}>
        <h2 id={id('titulo')}>{r.dados_editar}</h2>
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
        <form className={cx('pilha')} style={g('14px')} noValidate onSubmit={salvar}>
          <p className={cx('peq')}>{r.dados_dica}</p>
          {campo('nome', r.dados_nome, { auto: 'name' })}
          {/* Topo: o campo do nascimento, sem dica, não estica até a altura do celular (que tem a dica embaixo). */}
          <div className={cx('grade')} style={{ alignItems: 'start' }}>
            {campo('nascimento', r.dados_nascimento, {
              auto: 'bday',
              modo: 'numeric',
              exemplo: 'dd/mm/aaaa',
              mascara: mascararData,
            })}
            {campo('celular', r.dados_celular, {
              tipo: 'tel',
              auto: 'tel-national',
              modo: 'tel',
              exemplo: '(00) 00000-0000',
              dica: r.dados_celular_dica,
              mascara: mascararCelular,
            })}
          </div>
          {campo('senha', r.dados_senha, { tipo: 'password', auto: 'current-password' })}
          {aberta ? (
            <Turnstile ref={turnstile} acao="perfil" aoMudar={setToken} {...(nonce === undefined ? {} : { nonce })} />
          ) : null}
          {aviso === null ? null : (
            <div
              ref={avisoRef}
              className={cx('aviso', aviso.alerta ? 'aviso--alerta' : 'aviso--erro')}
              role="alert"
              tabIndex={-1}
            >
              <Icone nome="alerta" />
              <div>{aviso.texto}</div>
            </div>
          )}
          <div className={cx('acoes')}>
            <button
              className={cx('botao botao--contorno')}
              type="button"
              onClick={() => {
                janela.current?.close()
              }}
            >
              {r.cancelar}
            </button>
            <button className={cx('botao botao--destaque')} type="submit" disabled={salvando || token === null}>
              {salvando ? r.endereco_salvando : r.dados_salvar}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  )
}
