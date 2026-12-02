'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import type { CSSProperties } from 'react'
import type { SaidaChecarChave, SaidaEnvio } from '@baly/core/cupom/esquemas'
import { cx } from '@/components/app/colega'
import { Icone } from '@/components/app/Icone'
import { useToast } from '@/components/app/Toast'
import { enviarCupomAcao } from '@/lib/acoes/cupom'
import { itensDoEnvio, limitarQuantidade, somarItens } from '@/lib/cupom/catalogo'
import type { Produto, Quantidades } from '@/lib/cupom/catalogo'
import { ehErroDeSessao, passoDoErro } from '@/lib/cupom/erros'
import { proximaTentativa, semQueda } from '@/lib/cupom/semQueda'
import type { Tentativa } from '@/lib/cupom/semQueda'
import { mensagem, rotulosDoParticipante } from '@/lib/mensagens'
import { estadoDaRecusa, PassoChave } from './PassoChave.tsx'
import type { EstadoDaChave, PeriodoDasCompras } from './PassoChave.tsx'
import { PassoFoto, textoDaFoto } from './PassoFoto.tsx'
import type { FotoEnviada } from './PassoFoto.tsx'
import { nomeDoProduto, PassoItens } from './PassoItens.tsx'

/**
 * O cupom em 4 passos do `app-cupom.html` do colega (K1 a K14): cupom → foto → produtos → revisão → "Seus N pontos
 * estão em análise". Recebe do servidor o catálogo e as regras já lidas. O `idem` acompanha o conteúdo do envio
 * (`proximaTentativa`, S-29): o mesmo conteúdo enviado de novo depois de uma falha leva o mesmo `idem`; chave, foto ou
 * itens mudados levam um novo. "Cadastrar outro cupom" zera tudo.
 * Recusa do envio: chave → volta ao passo 1 com o estado do mockup; foto → passo 2; o resto fica na revisão, nos
 * avisos do mockup (muitos envios, já utilizado, produto fora da lista, conta suspensa, serviço pausado).
 */

export interface RegrasDoAssistente {
  readonly max_cupons_dia: number | null
  readonly foto_max_bytes: number | null
  /** Período das compras (`dd/mm/aaaa`), do `regras` ou do regulamento (P-259). */
  readonly periodo: PeriodoDasCompras
}

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

function novoIdem(): string {
  return crypto.randomUUID()
}

/** O aviso do mockup para cada recusa que fica na revisão; outra, o texto do serviço. */
function avisoDaRevisao(erro: string, texto: string): { readonly texto: string; readonly alerta: boolean } {
  switch (erro) {
    case 'limite_excedido':
      return { texto: 'Muitos envios em pouco tempo. Tente de novo em alguns minutos.', alerta: false }
    case 'chave_ja_usada':
      return {
        texto: 'Este documento fiscal já foi utilizado no programa. Cada documento vale uma única vez.',
        alerta: false,
      }
    case 'produto_inativo':
    case 'itens_invalidos':
      return { texto: 'Um produto marcado não participa do programa. Revise os itens.', alerta: false }
    case 'conta_restrita':
      return { texto: 'Sua participação está em análise. Fale com o atendimento para mais informações.', alerta: false }
    case 'servico_pausado':
      return {
        texto: 'Estamos com instabilidade. Tente de novo em alguns minutos; o prazo de cadastro não será prejudicado.',
        alerta: true,
      }
    default:
      return { texto, alerta: false }
  }
}

const PASSOS = ['Cupom', 'Foto', 'Produtos', 'Revisão'] as const

export function AssistenteCupom({
  catalogo,
  regras,
  nonce,
  origemDoUpload,
}: {
  readonly catalogo: readonly Produto[]
  readonly regras: RegrasDoAssistente
  readonly nonce: string | undefined
  /** A origem do Supabase do projeto (do servidor): a foto só vai para ela. */
  readonly origemDoUpload: string | null
}) {
  const router = useRouter()
  const { mostrar } = useToast()
  const tentativa = useRef<Tentativa | null>(null)
  const [passo, setPasso] = useState(1)
  const [nota, setNota] = useState<SaidaChecarChave | null>(null)
  const [estadoDaChave, setEstadoDaChave] = useState<EstadoDaChave | null>(null)
  const [foto, setFoto] = useState<FotoEnviada | null>(null)
  const [erroDaFoto, setErroDaFoto] = useState<string | null>(null)
  const [qtds, setQtds] = useState<Quantidades>({})
  const [aviso, setAviso] = useState<{ readonly texto: string; readonly alerta: boolean } | null>(null)
  const [enviado, setEnviado] = useState<SaidaEnvio | null>(null)
  const [pendente, iniciar] = useTransition()
  const caixa = useRef<HTMLDivElement>(null)
  const primeiraVez = useRef(true)

  // A cada passo, o foco vai para o título (o leitor de tela anuncia onde a pessoa está), como no mockup.
  useEffect(() => {
    if (primeiraVez.current) {
      primeiraVez.current = false
      return
    }
    const el = caixa.current
    if (el === null) return
    if (el.getBoundingClientRect().top < 0) el.scrollIntoView()
    el.querySelector<HTMLElement>('section:not([hidden]) h2')?.focus({ preventScroll: true })
  }, [passo])

  // A prévia é local (`blob:`): liberada ao trocar de foto e ao sair.
  useEffect(() => {
    const previa = foto?.previa
    return () => {
      if (previa !== undefined) URL.revokeObjectURL(previa)
    }
  }, [foto])

  const sessaoEncerrada = useCallback(() => {
    router.replace('/entrar')
  }, [router])

  const descartarFoto = useCallback(() => {
    setFoto(null)
  }, [])

  function ir(n: number): void {
    setAviso(null)
    setPasso(n)
  }

  function recomecar(): void {
    tentativa.current = null
    setNota(null)
    setEstadoDaChave(null)
    setFoto(null)
    setErroDaFoto(null)
    setQtds({})
    setAviso(null)
    setEnviado(null)
    setPasso(1)
  }

  const itens = itensDoEnvio(catalogo, qtds)
  const soma = somarItens(catalogo, qtds)

  function enviar(): void {
    const atual = foto
    if (nota === null || atual === null || itens.length === 0) return
    setAviso(null)
    iniciar(async () => {
      const processada = await atual.processamento
      if (!processada.ok) {
        // S-29 (P-344): o processamento não respondeu; o passo 2 pede a foto de novo.
        if (processada.erro === 'sem_resposta') {
          setFoto(null)
          setErroDaFoto(rotulosDoParticipante.foto_nao_conferida)
          setPasso(2)
          return
        }
        if (ehErroDeSessao(processada.erro)) {
          sessaoEncerrada()
          return
        }
        setFoto(null)
        setErroDaFoto(textoDaFoto(processada.erro, processada.mensagem))
        setPasso(2)
        return
      }
      const entrada = { chave: nota.chave, fotos: [atual.foto_id], itens }
      tentativa.current = proximaTentativa(tentativa.current, JSON.stringify(entrada), novoIdem)
      const { idem } = tentativa.current
      const resposta = await semQueda(() => enviarCupomAcao({ ...entrada, idem }))
      if (resposta.ok) {
        setEnviado(resposta.dados)
        setPasso(5)
        return
      }
      // S-29 (P-344): o envio não respondeu. Tudo fica preenchido, e o 2º toque com o mesmo conteúdo leva o mesmo `idem`:
      // se o 1º chegou a gravar, o banco devolve o mesmo cupom (sem duplicar e sem "Documento já utilizado").
      if (resposta.erro === 'sem_resposta') {
        setAviso({ texto: rotulosDoParticipante.envio_nao_confirmado, alerta: true })
        return
      }
      if (ehErroDeSessao(resposta.erro)) {
        sessaoEncerrada()
        return
      }
      const texto =
        resposta.erro === 'limite_diario' && regras.max_cupons_dia !== null
          ? mensagem('limite_diario', { n: regras.max_cupons_dia })
          : resposta.mensagem
      const destino = passoDoErro(resposta.erro)
      if (resposta.erro === 'produto_inativo') router.refresh()
      if (destino === 'chave' && resposta.erro !== 'chave_ja_usada') {
        setNota(null)
        setEstadoDaChave(estadoDaRecusa(resposta.erro, texto))
        setPasso(1)
        return
      }
      if (destino === 'foto') {
        setFoto(null)
        setErroDaFoto(textoDaFoto(resposta.erro, texto))
        setPasso(2)
        return
      }
      setAviso(avisoDaRevisao(resposta.erro, texto))
    })
  }

  const loja = nota === null ? '' : `${nota.loja ?? `CNPJ ${nota.cnpj}`} · ${nota.uf}`

  return (
    <div ref={caixa} className={cx('cartao cartao--grande pilha')} style={g('22px')}>
      <ol className={cx('passos')}>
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

      <section className={cx('pilha')} style={g('16px')} hidden={passo !== 1} aria-label="Passo 1: cupom">
        <h2 tabIndex={-1}>Leia o QR code do cupom fiscal</h2>
        <p className={cx('suave peq')}>
          Valem cupons e notas fiscais eletrônicas de lojas físicas ou on-line, com compra entre {regras.periodo.inicio}{' '}
          a {regras.periodo.fim}. Cada documento vale uma única vez.
        </p>
        {passo === 1 ? (
          <PassoChave
            periodo={regras.periodo}
            encontrada={nota}
            estadoInicial={estadoDaChave}
            aoEncontrar={(dados) => {
              setEstadoDaChave(null)
              setNota(dados)
            }}
            aoLimpar={() => {
              setNota(null)
              setEstadoDaChave(null)
            }}
            aoSessaoEncerrada={sessaoEncerrada}
          />
        ) : null}
        <div className={cx('acoes')}>
          <span />
          <button
            className={cx('botao')}
            type="button"
            disabled={nota === null}
            onClick={() => {
              ir(2)
            }}
          >
            Continuar
          </button>
        </div>
      </section>

      <section className={cx('pilha')} style={g('16px')} hidden={passo !== 2} aria-label="Passo 2: foto">
        <h2 tabIndex={-1}>Foto do cupom</h2>
        <p className={cx('suave')}>
          Envie uma imagem legível do documento inteiro, com loja, data, produtos e quantidades visíveis. Se o cupom for
          comprido, envie até 3 fotos.
        </p>
        {passo === 2 ? (
          <PassoFoto
            nonce={nonce}
            origemDoUpload={origemDoUpload}
            maxBytes={regras.foto_max_bytes}
            foto={foto}
            erroInicial={erroDaFoto}
            aoEnviar={(nova) => {
              setErroDaFoto(null)
              setFoto(nova)
            }}
            aoDescartar={descartarFoto}
            aoSessaoEncerrada={sessaoEncerrada}
          />
        ) : null}
        <div className={cx('acoes')}>
          <button
            className={cx('botao botao--contorno')}
            type="button"
            onClick={() => {
              ir(1)
            }}
          >
            Voltar
          </button>
          <button
            className={cx('botao')}
            type="button"
            disabled={foto === null}
            onClick={() => {
              ir(3)
            }}
          >
            Continuar
          </button>
        </div>
      </section>

      <section className={cx('pilha')} style={g('12px')} hidden={passo !== 3} aria-label="Passo 3: produtos">
        <h2 tabIndex={-1}>Quais produtos Baly estão no cupom?</h2>
        <p className={cx('suave')}>
          Informe a quantidade de cada produto participante. “Sabores” são todos os sabores, exceto Tradicional e Limão.
          Versões com e sem açúcar contam igual. Os pontos são conferidos na análise.
        </p>
        <PassoItens
          catalogo={catalogo}
          quantidades={qtds}
          aoMudar={(sku, qtd) => {
            setQtds((atuais) => ({ ...atuais, [sku]: limitarQuantidade(qtd) }))
          }}
        />
        <div className={cx('total')} aria-live="polite">
          <span>
            <b>{soma.unidades}</b> itens
          </span>
          <span>
            Total: <b className={cx('num')}>{soma.pontos}</b> pontos
          </span>
        </div>
        <p className={cx('mini suave')}>
          Outros produtos do mesmo cupom não geram pontos. A lista completa está no{' '}
          <a href="/regulamento">Anexo I do regulamento</a>.
        </p>
        <div className={cx('acoes')}>
          <button
            className={cx('botao botao--contorno')}
            type="button"
            onClick={() => {
              ir(2)
            }}
          >
            Voltar
          </button>
          <button
            className={cx('botao')}
            type="button"
            onClick={() => {
              if (itens.length === 0) {
                mostrar('Informe a quantidade de pelo menos um produto.')
                return
              }
              ir(4)
            }}
          >
            Revisar
          </button>
        </div>
      </section>

      <section className={cx('pilha')} style={g('16px')} hidden={passo !== 4} aria-label="Passo 4: revisão">
        <h2 tabIndex={-1}>Revise antes de enviar</h2>
        <dl className={cx('dados')}>
          <dt>Loja</dt>
          <dd>{loja}</dd>
          <dt>Compra</dt>
          <dd>{nota?.emissao ?? ''}</dd>
          <dt>Fotos</dt>
          <dd>{foto === null ? '0 fotos' : '1 foto'}</dd>
        </dl>
        <div className={cx('lista')}>
          {itens.map((item) => {
            const produto = catalogo.find((p) => p.sku === item.sku)
            if (produto === undefined) return null
            return (
              <div key={item.sku} className={cx('item')}>
                <span className={cx('item__ico mini')}>{item.qtd}×</span>
                <span>{nomeDoProduto(produto)}</span>
                <span className={cx('pts')}>{produto.pontos * item.qtd} pts</span>
              </div>
            )
          })}
        </div>
        <div className={cx('linha entre')}>
          <b>Total</b>
          <b className={cx('num')}>{soma.pontos} pontos</b>
        </div>
        {aviso === null ? null : (
          <div className={cx('aviso', aviso.alerta ? 'aviso--alerta' : 'aviso--erro')} role="status">
            <Icone nome="alerta" />
            <div>{aviso.texto}</div>
          </div>
        )}
        <div className={cx('acoes')}>
          <button
            className={cx('botao botao--contorno')}
            type="button"
            disabled={pendente}
            onClick={() => {
              ir(3)
            }}
          >
            Voltar
          </button>
          <button
            className={cx('botao botao--destaque')}
            type="button"
            disabled={pendente || foto === null}
            onClick={enviar}
          >
            {pendente ? 'Enviando…' : 'Enviar cupom'}
          </button>
        </div>
      </section>

      {enviado === null ? null : (
        <section
          className={cx('pilha')}
          style={{ ...g('16px'), justifyItems: 'center', textAlign: 'center' }}
          hidden={passo !== 5}
          aria-label="Cupom enviado"
        >
          <span className={cx('resultado__ico')} style={{ width: 64, height: 64 }}>
            <Icone nome="check" />
          </span>
          <h2 tabIndex={-1}>Seus {enviado.pontos} pontos estão em análise</h2>
          <p className={cx('suave')}>
            Protocolo <b className={cx('mono')}>{enviado.protocolo}</b>. A análise leva até 10 dias úteis. Avisamos
            assim que os pontos forem validados.
          </p>
          <div className={cx('selinhos')}>
            {Array.from({ length: Math.min(enviado.pontos, 200) }, (_, i) => (
              <i key={i} style={{ '--i': String(i) } as CSSProperties} />
            ))}
          </div>
          <div className={cx('linha')} style={{ justifyContent: 'center' }}>
            <Link className={cx('botao')} href="/app">
              Ver minha cartela
            </Link>
            <button className={cx('botao botao--contorno')} type="button" onClick={recomecar}>
              Cadastrar outro cupom
            </button>
          </div>
        </section>
      )}
    </div>
  )
}
