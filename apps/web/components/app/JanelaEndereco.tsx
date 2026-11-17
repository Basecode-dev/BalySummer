'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, useState, useTransition } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import type { AcaoTurnstile } from '@baly/core/nucleo'
import { Turnstile } from '@/components/seguranca/Turnstile'
import type { TurnstileControle } from '@/components/seguranca/Turnstile'
import { buscarCepAcao, definirEnderecoAcao } from '@/lib/acoes/perfil'
import { ehErroDeSessao } from '@/lib/cupom/erros'
import { rotulosDoParticipante as r } from '@/lib/mensagens'
import { contagensDoEndereco } from './AvisosDoPerfil.tsx'
import type { ContagensDosBrindes } from './AvisosDoPerfil.tsx'
import { cx } from './colega.ts'
import { Icone } from './Icone.tsx'

/**
 * A janela do endereço do perfil ("Alterar endereço" / "Cadastrar endereço"), no padrão da janela do `app-premios.html`
 * do colega (Endereço → Confirmar): o endereço campo a campo, a senha de novo e o Turnstile no passo "Confirmar". S-12
 * (regulamento vs3, 17/11): saiu o modo do resgate ("Confirmar entrega"); o brinde é concedido automaticamente e sai
 * sozinho para a conferência quando o perfil tem endereço e celular, e a janela só salva o endereço do perfil (o
 * serviço devolve quantos brindes foram liberados, atualizados ou já estão com a logística; quem a abriu mostra o
 * aviso). 10/11 (pedido da logística): o ponto de referência, opcional. A senha nunca volta.
 */

type CampoDoEndereco = 'cep' | 'logradouro' | 'numero' | 'complemento' | 'bairro' | 'cidade' | 'uf' | 'referencia'
type Erros = Partial<Record<CampoDoEndereco | 'senha', string>>

const VAZIO: Readonly<Record<CampoDoEndereco, string>> = {
  cep: '',
  logradouro: '',
  numero: '',
  complemento: '',
  bairro: '',
  cidade: '',
  uf: '',
  referencia: '',
}

const PASSOS = ['Endereço', 'Confirmar'] as const

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

/** `00000-000` enquanto digita; o servidor recebe e normaliza os 8 dígitos. */
function mascaraDoCep(valor: string): string {
  const digitos = valor.replace(/\D/g, '').slice(0, 8)
  return digitos.length > 5 ? `${digitos.slice(0, 5)}-${digitos.slice(5)}` : digitos
}

/** "Rua Exemplo, 123 · Centro · Tubarão/SC · 88700-000", como o mockup mostra no passo "Confirmar". */
function resumoDoEndereco(v: Readonly<Record<CampoDoEndereco, string>>): string {
  const rua = [v.logradouro.trim(), v.numero.trim(), v.complemento.trim()].filter((p) => p !== '').join(', ')
  const cidade = [v.cidade.trim(), v.uf.trim().toUpperCase()].filter((p) => p !== '').join('/')
  const referencia = v.referencia.trim() === '' ? '' : `referência: ${v.referencia.trim()}`
  return [rua, v.bairro.trim(), cidade, v.cep, referencia].filter((p) => p !== '').join(' · ')
}

/**
 * A ação do Turnstile que `conta.definirEndereco` exige. Com a chave real, a Cloudflare devolve a ação do widget e o
 * núcleo recusa outra (`captcha_invalido`); a chave de teste do dev não devolve ação (P-305: só a produção falhava).
 */
export const ACAO_DO_TURNSTILE_DA_JANELA: AcaoTurnstile = 'endereco'

export function JanelaEndereco({
  aberta,
  aoFechar,
  nonce,
  aoSalvar,
}: {
  readonly aberta: boolean
  readonly aoFechar: () => void
  readonly nonce: string | undefined
  /**
   * Depois de salvar: quantos brindes foram liberados para o envio, quantos em conferência receberam o endereço novo e
   * quantos já estão com a logística (a janela fecha; quem a abriu mostra o aviso).
   */
  readonly aoSalvar?: (contagens: ContagensDosBrindes) => void
}) {
  const router = useRouter()
  // S-11: ids únicos por janela (o Perfil e as Recompensas podem ter mais de uma janela na página).
  const base = useId()
  const ids = (nome: string) => `${base}-${nome}`
  const janela = useRef<HTMLDialogElement>(null)
  const turnstile = useRef<TurnstileControle>(null)
  const [passo, setPasso] = useState(1)
  const [valores, setValores] = useState(VAZIO)
  const [senha, setSenha] = useState('')
  const [erros, setErros] = useState<Erros>({})
  const [erroGeral, setErroGeral] = useState<string | null>(null)
  const [avisoCep, setAvisoCep] = useState<string | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [buscando, iniciarBusca] = useTransition()
  const [salvando, iniciarSalvar] = useTransition()

  useEffect(() => {
    const el = janela.current
    if (el === null) return
    if (aberta && !el.open) {
      setPasso(1)
      setErros({})
      setErroGeral(null)
      setAvisoCep(null)
      el.showModal()
    } else if (!aberta && el.open) {
      el.close()
    }
  }, [aberta])

  useEffect(() => {
    janela.current?.scrollTo({ top: 0 })
    const titulo = janela.current?.querySelector<HTMLElement>(`[data-passo="${String(passo)}"] h3`)
    if (titulo !== null && titulo !== undefined) titulo.focus({ preventScroll: true })
  }, [passo])

  function mudar(campo: CampoDoEndereco, valor: string): void {
    setValores((atuais) => ({ ...atuais, [campo]: valor }))
    setErros((atuais) => Object.fromEntries(Object.entries(atuais).filter(([nome]) => nome !== campo)))
  }

  function buscarCep(): void {
    const cep = valores.cep.replace(/\D/g, '')
    if (cep.length !== 8) return
    setAvisoCep(null)
    iniciarBusca(async () => {
      const resposta = await buscarCepAcao(cep)
      if (resposta.ok) {
        setValores((atuais) => ({
          ...atuais,
          logradouro: resposta.dados.logradouro === '' ? atuais.logradouro : resposta.dados.logradouro,
          bairro: resposta.dados.bairro === '' ? atuais.bairro : resposta.dados.bairro,
          cidade: resposta.dados.cidade,
          uf: resposta.dados.uf,
        }))
        return
      }
      if (ehErroDeSessao(resposta.erro)) {
        router.replace('/entrar')
        return
      }
      // Os dois avisos do mockup: CEP não encontrado ou busca fora do ar; nos dois, a pessoa preenche à mão.
      setAvisoCep(
        resposta.erro === 'entrada_invalida' || resposta.campos?.cep !== undefined
          ? 'CEP não encontrado. Preencha o endereço.'
          : 'Não conseguimos buscar o CEP agora. Preencha o endereço.',
      )
    })
  }

  function salvar(evento: SubmitEvent<HTMLFormElement>): void {
    evento.preventDefault()
    if (token === null) {
      setErroGeral(r.endereco_aguarde_robo)
      return
    }
    const form = new FormData(evento.currentTarget)
    for (const [campo, valor] of Object.entries(valores)) form.set(campo, valor)
    setErroGeral(null)
    setErros({})
    iniciarSalvar(async () => {
      const resposta = await definirEnderecoAcao(form)
      turnstile.current?.reiniciar()
      setSenha('')
      if (resposta.ok) {
        aoSalvar?.(contagensDoEndereco(resposta.dados))
        aoFechar()
        setValores(VAZIO)
        router.refresh()
        return
      }
      if (ehErroDeSessao(resposta.erro)) {
        router.replace('/entrar')
        return
      }
      const porCampo: Erros = {}
      for (const [caminho, campo] of Object.entries(resposta.campos ?? {})) {
        const nome = caminho.replace(/^endereco\./, '')
        if (nome in VAZIO || nome === 'senha') porCampo[nome as CampoDoEndereco | 'senha'] = campo.mensagem
      }
      if (resposta.erro === 'senha_incorreta') porCampo.senha = resposta.mensagem
      setErros(porCampo)
      if (Object.keys(porCampo).some((nome) => nome !== 'senha')) {
        setPasso(1)
      } else if (resposta.erro !== 'senha_incorreta' && porCampo.senha === undefined) {
        setErroGeral(resposta.mensagem)
      }
    })
  }

  const campo = (
    id: CampoDoEndereco,
    rotulo: string,
    extra: { readonly opcional?: boolean; readonly auto?: string },
  ) => (
    <div className={cx('campo', erros[id] !== undefined && 'campo--erro')}>
      <label htmlFor={ids(`end-${id}`)}>
        {rotulo}
        {extra.opcional === true ? (
          <>
            {' '}
            <span className={cx('suave')}>(opcional)</span>
          </>
        ) : null}
      </label>
      <input
        className={cx('entrada')}
        id={ids(`end-${id}`)}
        name={id}
        autoComplete={extra.auto ?? 'off'}
        maxLength={id === 'uf' ? 2 : undefined}
        value={valores[id]}
        aria-invalid={erros[id] === undefined ? undefined : true}
        aria-describedby={erros[id] === undefined ? undefined : ids(`end-${id}-erro`)}
        onChange={(e) => {
          mudar(id, id === 'uf' ? e.currentTarget.value.toUpperCase() : e.currentTarget.value)
        }}
      />
      {erros[id] === undefined ? null : (
        <p className={cx('campo__erro')} id={ids(`end-${id}-erro`)}>
          {erros[id]}
        </p>
      )}
    </div>
  )

  return (
    <dialog
      ref={janela}
      className={cx('janela')}
      id={ids('endereco')}
      aria-labelledby={ids('endereco-t')}
      onClose={aoFechar}
      onClick={(evento) => {
        if (evento.target === janela.current) janela.current.close()
      }}
    >
      <div className={cx('janela__topo')}>
        <h2 id={ids('endereco-t')}>Endereço de entrega</h2>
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
        <div className={cx('pilha')} style={g('18px')}>
          <ol className={cx('passos')} style={{ '--n': String(PASSOS.length) } as CSSProperties}>
            {PASSOS.map((rotulo, i) => (
              <li
                key={rotulo}
                aria-current={passo === i + 1 ? 'step' : undefined}
                data-feito={i + 1 < passo ? '' : undefined}
              >
                <span>{rotulo}</span>
              </li>
            ))}
          </ol>

          <form
            className={cx('pilha')}
            style={g('14px')}
            hidden={passo !== 1}
            data-passo="1"
            noValidate
            onSubmit={(e) => {
              e.preventDefault()
              setPasso(2)
            }}
          >
            <h3 className={cx('sr')} tabIndex={-1}>
              Endereço
            </h3>
            <p className={cx('peq')}>
              Entrega grátis em qualquer endereço do Brasil, com postagem em até 30 dias da confirmação da faixa.
            </p>
            <div className={cx('linha')} style={{ alignItems: 'flex-end' }}>
              <div className={cx('campo', erros.cep !== undefined && 'campo--erro')} style={{ flex: 1 }}>
                <label htmlFor={ids('end-cep')}>CEP</label>
                <input
                  className={cx('entrada')}
                  id={ids('end-cep')}
                  name="cep"
                  inputMode="numeric"
                  placeholder="00000-000"
                  autoComplete="postal-code"
                  value={valores.cep}
                  aria-invalid={erros.cep === undefined ? undefined : true}
                  aria-describedby={erros.cep === undefined ? undefined : ids('end-cep-erro')}
                  onChange={(e) => {
                    mudar('cep', mascaraDoCep(e.currentTarget.value))
                  }}
                  onBlur={buscarCep}
                />
              </div>
              <button className={cx('botao botao--contorno')} type="button" disabled={buscando} onClick={buscarCep}>
                Buscar
              </button>
            </div>
            {erros.cep === undefined ? null : (
              <p className={cx('campo__erro')} id={ids('end-cep-erro')}>
                {erros.cep}
              </p>
            )}
            {avisoCep === null ? null : (
              <div className={cx('aviso aviso--alerta')} role="status">
                <Icone nome="alerta" />
                <div>{avisoCep}</div>
              </div>
            )}
            {campo('logradouro', 'Rua', { auto: 'address-line1' })}
            <div className={cx('grade')}>
              {campo('numero', 'Número', {})}
              {campo('complemento', 'Complemento', { opcional: true, auto: 'address-line2' })}
            </div>
            <div className={cx('grade')} style={{ '--c': '3' } as CSSProperties}>
              {campo('bairro', 'Bairro', {})}
              {campo('cidade', 'Cidade', { auto: 'address-level2' })}
              {campo('uf', 'UF', { auto: 'address-level1' })}
            </div>
            {campo('referencia', 'Ponto de referência', { opcional: true })}
            <div className={cx('acoes')}>
              <span />
              <button className={cx('botao')} type="submit">
                Continuar
              </button>
            </div>
          </form>

          <form
            className={cx('pilha')}
            style={g('14px')}
            hidden={passo !== 2}
            data-passo="2"
            noValidate
            onSubmit={salvar}
          >
            <h3 className={cx('sr')} tabIndex={-1}>
              Confirmar
            </h3>
            <dl className={cx('dados')}>
              <dt>Entregar em</dt>
              <dd>{resumoDoEndereco(valores)}</dd>
              <dt>Prazo</dt>
              <dd>postagem em até 30 dias corridos da confirmação da faixa, sem custo de frete</dd>
            </dl>
            <div className={cx('campo', erros.senha !== undefined && 'campo--erro')}>
              <label htmlFor={ids('end-senha')}>Confirme sua senha</label>
              <input
                className={cx('entrada')}
                id={ids('end-senha')}
                name="senha"
                type="password"
                autoComplete="current-password"
                value={senha}
                aria-invalid={erros.senha === undefined ? undefined : true}
                aria-describedby={erros.senha === undefined ? undefined : ids('end-senha-erro')}
                onChange={(e) => {
                  setSenha(e.currentTarget.value)
                  setErros((atuais) => Object.fromEntries(Object.entries(atuais).filter(([nome]) => nome !== 'senha')))
                }}
              />
              {erros.senha === undefined ? null : (
                <p className={cx('campo__erro')} id={ids('end-senha-erro')}>
                  {erros.senha}
                </p>
              )}
            </div>
            {aberta && passo === 2 ? (
              <Turnstile
                ref={turnstile}
                acao={ACAO_DO_TURNSTILE_DA_JANELA}
                aoMudar={setToken}
                {...(nonce === undefined ? {} : { nonce })}
              />
            ) : null}
            {erroGeral === null ? null : (
              <div className={cx('aviso aviso--erro')} role="status">
                <Icone nome="alerta" />
                <div>{erroGeral}</div>
              </div>
            )}
            <div className={cx('acoes')}>
              <button
                className={cx('botao botao--contorno')}
                type="button"
                onClick={() => {
                  setPasso(1)
                }}
              >
                Voltar
              </button>
              <button className={cx('botao botao--destaque')} type="submit" disabled={salvando || token === null}>
                Salvar
              </button>
            </div>
          </form>
        </div>
      </div>
    </dialog>
  )
}
