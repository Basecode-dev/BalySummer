'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, useState, useTransition } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import type { AcaoTurnstile } from '@baly/core/nucleo'
import { Turnstile } from '@/components/seguranca/Turnstile'
import type { TurnstileControle } from '@/components/seguranca/Turnstile'
import { buscarCepAcao, definirEnderecoAcao } from '@/lib/acoes/perfil'
import { confirmarResgate } from '@/components/premios/confirmarResgate'
import { emailDaResposta, ETAPAS_DA_ENTREGA } from '@/lib/cartela/recompensas'
import { mascararCelular } from '@/lib/formatos/mascaras'
import { ehErroDeSessao } from '@/lib/cupom/erros'
import { rotulosDoParticipante as r } from '@/lib/mensagens'
import { contagensDoEndereco } from './AvisosDoPerfil.tsx'
import type { ContagensDosBrindes } from './AvisosDoPerfil.tsx'
import { cx } from './colega.ts'
import { Icone } from './Icone.tsx'

/**
 * A janela "Confirmar entrega" do `app-premios.html` do colega (Recompensa → Endereço → Confirmar → "Entrega
 * confirmada!"), por recompensa: o regulamento novo (8.6 a 8.6.4, 9.2) pede que o participante selecione o brinde
 * disponível e confirme o resgate, com o endereço; o prazo de postagem conta da confirmação. O passo "Endereço" já vem
 * com o endereço do perfil (o resumo mascarado que o servidor manda: o endereço em si nunca volta ao navegador), com a
 * opção de entregar em outro e salvá-lo no perfil; a senha de novo e o Turnstile ficam no passo "Confirmar", no lugar
 * do quadro de exemplo. A confirmação vai por `confirmarResgate` (ligação provisória: ver o arquivo). Sem recompensa
 * (o "Alterar" do perfil), a mesma janela começa no endereço e salva o endereço do perfil. A senha nunca volta.
 * 10/11 (pedido da logística): no resgate, o celular é obrigatório (vira o do perfil); o endereço ganha o ponto de
 * referência, opcional.
 */

export interface RecompensaDaJanela {
  readonly nome: string
  readonly faixa: number
  readonly descricao: string | null
  readonly imagem: string | null
  readonly protocolo: string | null
  /** O id da concessão, para a confirmação (nulo enquanto a `cartela` não o trouxer). */
  readonly id: number | null
}

type CampoDoEndereco = 'cep' | 'logradouro' | 'numero' | 'complemento' | 'bairro' | 'cidade' | 'uf' | 'referencia'
type Erros = Partial<Record<CampoDoEndereco | 'senha' | 'celular', string>>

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
 * A ação do Turnstile que o serviço chamado exige: `endereco` no "Alterar" do perfil (`conta.definirEndereco`) e
 * `resgate` no "Confirmar entrega" (`resgate.confirmar`). Com a chave real, a Cloudflare devolve a ação do widget e o
 * núcleo recusa outra (`captcha_invalido`); a chave de teste do dev não devolve ação, por isso só a produção falhava.
 */
export function acaoDoTurnstileDaJanela(recompensa: RecompensaDaJanela | null): AcaoTurnstile {
  return recompensa === null ? 'endereco' : 'resgate'
}

export function JanelaEndereco({
  aberta,
  aoFechar,
  recompensa,
  enderecoCadastrado = null,
  nonce,
  aoSalvar,
}: {
  readonly aberta: boolean
  readonly aoFechar: () => void
  /** Sem recompensa: o "Alterar" do perfil (Endereço → Confirmar). */
  readonly recompensa: RecompensaDaJanela | null
  /** O resumo mascarado do endereço do perfil (`conta.endereco`): no resgate, já vem escolhido. */
  readonly enderecoCadastrado?: string | null
  readonly nonce: string | undefined
  /**
   * S-11: só no "Alterar" do perfil, depois de salvar: quantos brindes em conferência receberam o endereço novo e
   * quantos já estão com a logística (a janela fecha; quem a abriu mostra o aviso).
   */
  readonly aoSalvar?: (contagens: ContagensDosBrindes) => void
}) {
  const router = useRouter()
  // S-11: ids únicos por janela (o atalho das Recompensas põe uma segunda janela na mesma página).
  const base = useId()
  const ids = (nome: string) => `${base}-${nome}`
  const janela = useRef<HTMLDialogElement>(null)
  const turnstile = useRef<TurnstileControle>(null)
  const comRecompensa = recompensa !== null
  const primeiro = comRecompensa ? 1 : 2
  const [passo, setPasso] = useState(primeiro)
  const [valores, setValores] = useState(VAZIO)
  const [senha, setSenha] = useState('')
  const [celular, setCelular] = useState('')
  const [erros, setErros] = useState<Erros>({})
  const [erroGeral, setErroGeral] = useState<string | null>(null)
  const [avisoCep, setAvisoCep] = useState<string | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [emailMascarado, setEmailMascarado] = useState<string | null>(null)
  const [protocoloConfirmado, setProtocoloConfirmado] = useState<string | null>(null)
  const podeUsarCadastrado = comRecompensa && enderecoCadastrado !== null
  const [usarCadastrado, setUsarCadastrado] = useState(podeUsarCadastrado)
  const [buscando, iniciarBusca] = useTransition()
  const [salvando, iniciarSalvar] = useTransition()

  useEffect(() => {
    const el = janela.current
    if (el === null) return
    if (aberta && !el.open) {
      setPasso(primeiro)
      setUsarCadastrado(podeUsarCadastrado)
      setProtocoloConfirmado(null)
      setErros({})
      setErroGeral(null)
      setAvisoCep(null)
      el.showModal()
    } else if (!aberta && el.open) {
      el.close()
    }
  }, [aberta, primeiro, podeUsarCadastrado])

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

  function confirmar(evento: SubmitEvent<HTMLFormElement>): void {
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
      const resposta =
        recompensa === null
          ? await definirEnderecoAcao(form)
          : await confirmarResgate({
              id: recompensa.id,
              ...(usarCadastrado ? {} : { endereco: valores }),
              celular,
              senha,
              turnstile: token,
            })
      turnstile.current?.reiniciar()
      setSenha('')
      if (resposta.ok) {
        setEmailMascarado(emailDaResposta(resposta.dados))
        const novo: unknown = Reflect.get(resposta.dados, 'protocolo')
        setProtocoloConfirmado(typeof novo === 'string' ? novo : null)
        if (comRecompensa) {
          setPasso(4)
        } else {
          aoSalvar?.(contagensDoEndereco(resposta.dados))
          aoFechar()
        }
        setValores(VAZIO)
        setCelular('')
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
        if (nome in VAZIO || nome === 'senha' || nome === 'celular') {
          porCampo[nome as CampoDoEndereco | 'senha' | 'celular'] = campo.mensagem
        }
      }
      if (resposta.erro === 'senha_incorreta') porCampo.senha = resposta.mensagem
      setErros(porCampo)
      if (Object.keys(porCampo).some((nome) => nome !== 'senha')) {
        setPasso(2)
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

  const passos = comRecompensa ? ['Recompensa', 'Endereço', 'Confirmar'] : ['Endereço', 'Confirmar']

  return (
    <dialog
      ref={janela}
      className={cx('janela')}
      id={ids('resgate')}
      aria-labelledby={ids('resgate-t')}
      onClose={aoFechar}
      onClick={(evento) => {
        if (evento.target === janela.current) janela.current.close()
      }}
    >
      <div className={cx('janela__topo')}>
        <h2 id={ids('resgate-t')}>{comRecompensa ? 'Confirmar entrega' : 'Endereço de entrega'}</h2>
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
          <ol className={cx('passos')} style={{ '--n': String(passos.length) } as CSSProperties}>
            {passos.map((rotulo, i) => {
              const n = i + primeiro
              return (
                <li
                  key={rotulo}
                  aria-current={passo === n ? 'step' : undefined}
                  data-feito={n < passo ? '' : undefined}
                >
                  <span>{rotulo}</span>
                </li>
              )
            })}
          </ol>

          {recompensa === null ? null : (
            <div className={cx('pilha')} style={g('16px')} hidden={passo !== 1} data-passo="1">
              <div className={cx('linha')} style={{ ...g('16px'), flexWrap: 'nowrap' }}>
                {recompensa.imagem === null ? null : (
                  <img
                    src={recompensa.imagem}
                    alt={recompensa.nome}
                    width={88}
                    height={88}
                    referrerPolicy="no-referrer"
                    style={{
                      width: 88,
                      height: 88,
                      objectFit: 'contain',
                      background: '#fbf8ea',
                      borderRadius: 8,
                      padding: 6,
                    }}
                  />
                )}
                <div>
                  <b>{recompensa.nome}</b>
                  <p className={cx('peq suave')}>Faixa de {recompensa.faixa} pontos</p>
                  {recompensa.descricao === null ? null : <p className={cx('mini suave')}>{recompensa.descricao}</p>}
                </div>
              </div>
              <div className={cx('aviso aviso--ok')} role="status">
                <Icone nome="check" />
                <div>Seus pontos não são descontados: a recompensa é sua por ter atingido a faixa.</div>
              </div>
              <button
                className={cx('botao botao--bloco')}
                type="button"
                onClick={() => {
                  setPasso(2)
                }}
              >
                Continuar
              </button>
            </div>
          )}

          <form
            className={cx('pilha')}
            style={g('14px')}
            hidden={passo !== 2}
            data-passo="2"
            noValidate
            onSubmit={(e) => {
              e.preventDefault()
              // O celular é obrigatório no resgate; o servidor confere de novo (DDD e formato).
              if (comRecompensa && celular.replace(/\D/g, '').length !== 11) {
                setErros((atuais) => ({ ...atuais, celular: 'Informe o celular com DDD.' }))
                return
              }
              setPasso(3)
            }}
          >
            <h3 className={cx('sr')} tabIndex={-1}>
              Endereço
            </h3>
            <p className={cx('peq')}>
              Entrega grátis em qualquer endereço do Brasil, com postagem em até 30 dias após a confirmação.
            </p>
            {usarCadastrado && enderecoCadastrado !== null ? (
              <>
                <dl className={cx('dados')}>
                  <dt>Entregar em</dt>
                  <dd>{enderecoCadastrado}</dd>
                </dl>
                <button
                  className={cx('botao botao--texto peq')}
                  type="button"
                  style={{ justifySelf: 'start' }}
                  onClick={() => {
                    setUsarCadastrado(false)
                  }}
                >
                  Entregar em outro endereço
                </button>
              </>
            ) : null}
            <div className={cx('linha')} style={{ alignItems: 'flex-end' }} hidden={usarCadastrado}>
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
            {usarCadastrado ? null : (
              <>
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
                {podeUsarCadastrado ? (
                  <button
                    className={cx('botao botao--texto peq')}
                    type="button"
                    style={{ justifySelf: 'start' }}
                    onClick={() => {
                      setUsarCadastrado(true)
                    }}
                  >
                    Usar o endereço cadastrado
                  </button>
                ) : null}
              </>
            )}
            {comRecompensa ? (
              <div className={cx('campo', erros.celular !== undefined && 'campo--erro')}>
                <label htmlFor={ids('end-celular')}>Celular</label>
                <input
                  className={cx('entrada')}
                  id={ids('end-celular')}
                  name="celular"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel-national"
                  placeholder="(00) 00000-0000"
                  required
                  value={celular}
                  aria-invalid={erros.celular === undefined ? undefined : true}
                  aria-describedby={ids(erros.celular === undefined ? 'end-celular-dica' : 'end-celular-erro')}
                  onChange={(e) => {
                    setCelular(mascararCelular(e.currentTarget.value))
                    setErros((atuais) =>
                      Object.fromEntries(Object.entries(atuais).filter(([nome]) => nome !== 'celular')),
                    )
                  }}
                />
                {erros.celular === undefined ? (
                  <p className={cx('mini suave')} id={ids('end-celular-dica')}>
                    Para a entrega falar com você, se precisar. Fica salvo no seu cadastro.
                  </p>
                ) : (
                  <p className={cx('campo__erro')} id={ids('end-celular-erro')}>
                    {erros.celular}
                  </p>
                )}
              </div>
            ) : null}
            <div className={cx('acoes')}>
              {comRecompensa ? (
                <button
                  className={cx('botao botao--contorno')}
                  type="button"
                  onClick={() => {
                    setPasso(1)
                  }}
                >
                  Voltar
                </button>
              ) : (
                <span />
              )}
              <button className={cx('botao')} type="submit">
                Continuar
              </button>
            </div>
          </form>

          <form
            className={cx('pilha')}
            style={g('14px')}
            hidden={passo !== 3}
            data-passo="3"
            noValidate
            onSubmit={confirmar}
          >
            <h3 className={cx('sr')} tabIndex={-1}>
              Confirmar
            </h3>
            <dl className={cx('dados')}>
              <dt>Entregar em</dt>
              <dd>{usarCadastrado && enderecoCadastrado !== null ? enderecoCadastrado : resumoDoEndereco(valores)}</dd>
              {comRecompensa ? (
                <>
                  <dt>Celular</dt>
                  <dd>{celular}</dd>
                </>
              ) : null}
              <dt>Prazo</dt>
              <dd>postagem em até 30 dias corridos após a confirmação, sem custo de frete</dd>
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
            {aberta && passo === 3 ? (
              <Turnstile
                ref={turnstile}
                acao={acaoDoTurnstileDaJanela(recompensa)}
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
                  setPasso(2)
                }}
              >
                Voltar
              </button>
              <button className={cx('botao botao--destaque')} type="submit" disabled={salvando || token === null}>
                {comRecompensa ? 'Confirmar entrega' : 'Salvar'}
              </button>
            </div>
          </form>

          {recompensa === null ? null : (
            <div
              className={cx('pilha')}
              style={{ ...g('14px'), justifyItems: 'center', textAlign: 'center' }}
              hidden={passo !== 4}
              data-passo="4"
            >
              <span className={cx('resultado__ico')} style={{ width: 60, height: 60 }}>
                <Icone nome="check" />
              </span>
              <h3 tabIndex={-1}>Entrega confirmada!</h3>
              <p className={cx('peq suave')}>
                {(protocoloConfirmado ?? recompensa.protocolo) === null ? null : (
                  <>
                    Protocolo <b className={cx('mono')}>{protocoloConfirmado ?? recompensa.protocolo}</b>.{' '}
                  </>
                )}
                {emailMascarado === null
                  ? 'Enviamos os detalhes para o seu e-mail. '
                  : `Enviamos os detalhes para ${emailMascarado}. `}
                A postagem é feita em até 30 dias corridos a partir desta confirmação.
              </p>
              <ol className={cx('tempo')} style={{ width: '100%' }}>
                {ETAPAS_DA_ENTREGA.map((rotulo, i) => (
                  <li key={rotulo} data-feito={i <= 1 ? '' : undefined}>
                    {rotulo}
                  </li>
                ))}
              </ol>
              <Link className={cx('botao')} href="/app/historico#recompensas">
                Acompanhar entrega
              </Link>
            </div>
          )}
        </div>
      </div>
    </dialog>
  )
}
