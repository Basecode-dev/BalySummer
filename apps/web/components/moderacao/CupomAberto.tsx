'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useState } from 'react'
import type { CSSProperties } from 'react'
import { diaRelativo, hora as horaSp } from '@/components/app/datas'
import { Icone } from '@/components/app/Icone'
import { Aviso } from '@/components/painel/Aviso'
import { useAvisos } from '@/components/painel/Avisos'
import { px } from '@/components/painel/colega'
import { Folha } from '@/components/painel/Folha'
import { useAcao } from '@/components/painel/useAcao'
import type { FalhaDaAcao } from '@/components/painel/useAcao'
import { useAgora } from '@/components/painel/useAgora'
import { MOTIVOS_DA_DEVOLUCAO, motivoDaRecusa, TEXTOS_DA_DEVOLUCAO } from '@baly/core/moderacao/esquemas'
import type {
  CodigoSinal,
  MotivoDaDevolucao,
  ResultadoPagina,
  SaidaMotivos,
  SaidaVer,
} from '@baly/core/moderacao/esquemas'
import { decidir, devolver, proximo } from '@/lib/acoes/moderacao'
import { dataHora, relogio, segundosAte } from '@/lib/equipe/datas'
import { guardar } from '@/lib/estado'
import { mensagem, preencher, rotulosDoPainel, textosDaModeracao } from '@/lib/mensagens'
import {
  calcularCorrecao,
  chaveEmGrupos,
  correcaoEnviavel,
  decisoesPermitidas,
  diasForaDoPeriodo,
  enderecoDoCupom,
  linkSeguro,
  nivelRisco,
  paginaDaDecisao,
} from '@/lib/moderacao/regras'
import type { Decisao, OrdemDaFila } from '@/lib/moderacao/regras'
import { FichaParticipante } from './FichaParticipante'
import { FotoCupom } from './FotoCupom'

/**
 * O cupom reservado do `admin-moderacao-cupom.html` do colega (M4 a M12, M16), só com a reserva desta pessoa. A tela
 * segue a tabela do guia §6.12 (página oficial × decisões) e deixa as decisões desabilitadas até a foto carregar;
 * **quem barra é o servidor** (`foto_nao_vista`, `pagina_pendente`, `conta_nao_aprovavel`, `correcao_invalida`…), e
 * a recusa aparece nos avisos do mockup, no topo. "Aprovar com correção" liga o modo de correção da tabela (só para
 * menos), com "Confirmar correção".
 */
export type CupomDaTela = Omit<SaidaVer, 'sinais'>

export interface SinalDaTela {
  readonly codigo: CodigoSinal
  readonly gravidade: 'alerta' | 'info'
  readonly texto: string
}

export interface PropsCupomAberto {
  readonly cupom: CupomDaTela
  readonly sinais: readonly SinalDaTela[]
  readonly motivos: SaidaMotivos | null
  readonly periodo: { readonly inicio: string; readonly fim: string } | null
  /** O filtro por sinal da fila, para pedir o próximo com o mesmo filtro. */
  readonly sinalDoFiltro: CodigoSinal | ''
  /** A ordem da fila (P-324): depois de cada decisão, o próximo vem na mesma ordem (por risco ou o mais antigo). */
  readonly ordem: OrdemDaFila
}

/** Erros que encerram este cupom para esta pessoa: a tela só oferece voltar à fila. */
const ENCERRAM = new Set(['reserva_expirada', 'conflito_interesse', 'cupom_nao_encontrado', 'cupom_ja_decidido'])

const NIVEL = {
  baixo: ['baixo', 'status--ok'],
  medio: ['médio', 'status--analise'],
  alto: ['alto', 'status--erro'],
} as const

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

/** O texto do mockup para as recusas que ele mostra; outra, o texto do serviço. */
function textoDaRecusa(falha: FalhaDaAcao): string {
  switch (falha.erro) {
    case 'foto_nao_vista':
      return 'Abra a foto do cupom antes de decidir.'
    case 'pagina_pendente':
      return 'Abra a página oficial da nota e registre “Confere” antes de aprovar.'
    case 'conta_nao_aprovavel':
      return 'Conta bloqueada ou sinalizada: este cupom só pode ser recusado ou liberado.'
    default:
      return falha.mensagem
  }
}

export function CupomAberto({ cupom, sinais, motivos, periodo, sinalDoFiltro, ordem }: PropsCupomAberto) {
  const router = useRouter()
  const avisar = useAvisos()
  const executar = useAcao()
  const agora = useAgora(1000)
  const [fotoVista, setFotoVista] = useState(false)
  const [pagina, setPagina] = useState<ResultadoPagina | null>(null)
  const [corrigindo, setCorrigindo] = useState(false)
  const [aprovadas, setAprovadas] = useState<Readonly<Record<string, number>>>({})
  const [decidindo, setDecidindo] = useState<Decisao | null>(null)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)
  const [encerrado, setEncerrado] = useState<FalhaDaAcao | null>(null)
  const [folhaReprovar, setFolhaReprovar] = useState(false)
  const [folhaFicha, setFolhaFicha] = useState(false)
  // S-14: devolver para correção, com um motivo da lista.
  const [folhaDevolver, setFolhaDevolver] = useState(false)
  const [motivoDaDevolucao, setMotivoDaDevolucao] = useState<MotivoDaDevolucao | null>(null)
  const [devolvendo, setDevolvendo] = useState(false)
  // Recusa única (10/11, pedido da Baly): sem escolher motivo; o painel manda sempre o genérico (`recusa_unica`).
  const recusa = motivos === null ? null : motivoDaRecusa(motivos)

  const restante = agora === null ? null : segundosAte(cupom.reservado_ate, agora)
  const reservaValendo = encerrado === null && restante !== 0
  const contaSinalizada = sinais.some((s) => s.codigo === 'conta_sinalizada')
  const permitidas = decisoesPermitidas({
    pagina,
    obrigatoria: cupom.pagina.obrigatoria,
    contaSinalizada,
    fotoVista,
    reservaValendo,
  })
  const correcao = calcularCorrecao(cupom.itens, corrigindo ? aprovadas : {})
  const podeCorrigir = permitidas.corrigir && correcaoEnviavel(correcao)
  const link = linkSeguro(cupom.pagina.url)
  const foraDoPeriodo = periodo === null ? null : diasForaDoPeriodo(cupom.emissao, periodo.inicio, periodo.fim)
  const [rotuloDoNivel, classeDoNivel] = NIVEL[nivelRisco(cupom.risco)]

  const aoVer = useCallback(() => {
    setFotoVista(true)
  }, [])
  const aoEncerrar = useCallback((f: FalhaDaAcao) => {
    setEncerrado(f)
  }, [])

  function mudarQuantidade(sku: string, valor: number, maximo: number) {
    setAprovadas((atuais) => ({ ...atuais, [sku]: Math.min(maximo, Math.max(0, valor)) }))
  }

  async function seguirParaOProximo() {
    const r = await executar(() => proximo(sinalDoFiltro, ordem === 'antigo'))
    if (r.ok) {
      guardar('reserva', { id: r.dados.id, protocolo: r.dados.protocolo, reservado_ate: r.dados.reservado_ate })
      router.replace(enderecoDoCupom(r.dados.id, sinalDoFiltro, ordem))
      return
    }
    router.replace('/admin/moderacao')
    router.refresh()
  }

  async function decidirCom(decisao: Decisao) {
    setDecidindo(decisao)
    setFalha(null)
    const valorDaPagina = paginaDaDecisao(decisao, pagina)
    const pedido = {
      id: cupom.id,
      decisao,
      ...(valorDaPagina === undefined ? {} : { pagina: valorDaPagina }),
      ...(decisao === 'corrigir' ? { itens: correcao.itens } : {}),
      ...(decisao === 'reprovar' && recusa !== null ? { motivo_id: recusa.id } : {}),
    }
    const r = await executar(() => decidir(pedido))
    if (!r.ok) {
      setDecidindo(null)
      setFalha(r)
      setFolhaReprovar(false)
      if (ENCERRAM.has(r.erro)) setEncerrado(r)
      return
    }
    setFolhaReprovar(false)
    const n = r.dados.pontos_creditados ?? 0
    if (decisao === 'aprovar') avisar(`${cupom.protocolo} aprovado. ${String(n)} pontos creditados.`)
    else if (decisao === 'corrigir') avisar(`${cupom.protocolo} aprovado com correção. ${String(n)} pontos creditados.`)
    else if (decisao === 'reprovar') avisar(`${cupom.protocolo} recusado. O participante foi avisado.`)
    else if (valorDaPagina === 'nao_consegui')
      avisar(preencher(rotulosDoPainel.ok_cupom_adiado, { protocolo: cupom.protocolo }))
    else avisar('Cupom devolvido à fila.')
    if (decisao === 'liberar') {
      router.replace('/admin/moderacao')
      router.refresh()
      return
    }
    await seguirParaOProximo()
  }

  async function devolverParaCorrecao() {
    if (motivoDaDevolucao === null) return
    setDevolvendo(true)
    setFalha(null)
    const r = await executar(() => devolver(cupom.id, motivoDaDevolucao))
    setDevolvendo(false)
    setFolhaDevolver(false)
    if (!r.ok) {
      setFalha(r)
      if (ENCERRAM.has(r.erro)) setEncerrado(r)
      return
    }
    avisar(`${cupom.protocolo} devolvido para correção. O participante foi avisado.`)
    await seguirParaOProximo()
  }

  const enviadoDia = diaRelativo(cupom.enviado_em)
  // Devolver: com a reserva e a foto vista (o banco confere de novo); uma vez por cupom.
  const podeDevolver = reservaValendo && fotoVista && cupom.correcao === null
  const vencida = encerrado !== null || restante === 0

  return (
    <>
      <div className={px('cabeca')}>
        <div>
          <span className={px('rotulo')}>
            <Link href="/admin/moderacao">Moderação</Link> ·{' '}
            {restante === null ? (
              `reservado para você até ${dataHora(cupom.reservado_ate)}`
            ) : !vencida ? (
              <>
                reservado para você por <span className={px('relogio')}>{relogio(restante)}</span>
              </>
            ) : (
              <span className={px('relogio')}>reserva expirada</span>
            )}
          </span>
          <h1>Cupom {cupom.protocolo}</h1>
        </div>
        <div className={px('linha')}>
          <span className={px('risco')}>
            Risco {cupom.risco}{' '}
            <div
              className={px('barra')}
              role="progressbar"
              aria-valuenow={cupom.risco}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <span style={{ width: `${String(cupom.risco)}%` }} />
            </div>{' '}
            <span className={px('status', classeDoNivel)}>{rotuloDoNivel}</span>
          </span>
          <button
            className={px('botao botao--contorno botao--peq')}
            type="button"
            disabled={!reservaValendo}
            onClick={() => {
              setFolhaFicha(true)
            }}
          >
            <Icone nome="perfil" />
            Ver ficha
          </button>
        </div>
      </div>

      {vencida ? (
        <Aviso tipo="erro">
          {encerrado === null || encerrado.erro === 'reserva_expirada'
            ? 'Sua reserva deste cupom expirou.'
            : encerrado.mensagem}{' '}
          <Link href="/admin/moderacao">Voltar à fila</Link>
        </Aviso>
      ) : null}
      {contaSinalizada ? (
        <Aviso tipo="erro">Conta bloqueada ou sinalizada: este cupom só pode ser recusado ou liberado.</Aviso>
      ) : null}
      {falha === null ||
      ENCERRAM.has(falha.erro) ||
      (contaSinalizada && falha.erro === 'conta_nao_aprovavel') ? null : (
        <Aviso tipo="erro">{textoDaRecusa(falha)}</Aviso>
      )}
      {cupom.reenvio_de === null ? null : <Aviso>Reenvio de {cupom.reenvio_de}, com foto nova.</Aviso>}
      {cupom.correcao === null ? null : (
        <Aviso tipo="alerta">
          <b>Corrigido pelo participante</b> {diaRelativo(cupom.correcao.corrigido_em)} às{' '}
          {horaSp(cupom.correcao.corrigido_em)}, depois de devolvido ({TEXTOS_DA_DEVOLUCAO[cupom.correcao.motivo]})
          {cupom.correcao.foto_nova ? ', com foto nova' : ', com a mesma foto'}. Antes:{' '}
          {cupom.correcao.itens_antes.map((i) => `${String(i.qtd)}× ${i.nome} ${i.embalagem}`).join(', ')} ={' '}
          {cupom.correcao.pontos_antes} pts. Esta é a única correção: não dá para devolver de novo.
        </Aviso>
      )}
      {foraDoPeriodo === null ? null : (
        <Aviso tipo="alerta">
          {preencher(rotulosDoPainel.dia_da_compra_alerta, {
            emissao: cupom.emissao,
            de: foraDoPeriodo.de,
            ate: foraDoPeriodo.ate,
          })}
        </Aviso>
      )}

      <section className={px('cartao')}>
        <dl className={px('dados')}>
          <dt>Participante</dt>
          <dd>
            {cupom.participante.nome} · CPF {cupom.participante.cpf}
            {cupom.participante.uf === null ? '' : ` · ${cupom.participante.uf} (pelo DDD)`}
          </dd>
          <dt>Conta</dt>
          <dd>
            criada há {cupom.participante.conta_dias} {cupom.participante.conta_dias === 1 ? 'dia' : 'dias'} · e-mail
            confirmado · {cupom.participante.cupons_aprovados}{' '}
            {cupom.participante.cupons_aprovados === 1 ? 'cupom aprovado' : 'cupons aprovados'}
          </dd>
          <dt>Loja</dt>
          <dd>
            {cupom.loja.nome === null ? '' : `${cupom.loja.nome} · `}CNPJ {cupom.loja.cnpj} ·{' '}
            {cupom.loja.cidade === null ? cupom.loja.uf : `${cupom.loja.cidade}/${cupom.loja.uf}`}
          </dd>
          <dt>Emissão</dt>
          <dd>
            {cupom.emissao} · enviado {enviadoDia} às {horaSp(cupom.enviado_em)}
            {cupom.modelo === 'nfe' ? ' · NF-e' : ''}
          </dd>
          <dt>Chave</dt>
          <dd className={px('mono mini')}>{chaveEmGrupos(cupom.chave)}</dd>
        </dl>
      </section>

      <div className={px('moderar')}>
        <FotoCupom
          id={cupom.id}
          protocolo={cupom.protocolo}
          chave={cupom.chave}
          fotos={cupom.fotos}
          aoVer={aoVer}
          aoEncerrar={aoEncerrar}
        />

        <div className={px('pilha')} style={g('16px')}>
          <section className={px('cartao pilha')} style={g('10px')}>
            <div className={px('linha entre')}>
              <h2>Itens declarados</h2>
              <b className={px('num')}>
                <span>{correcao.diminuiu ? correcao.total : cupom.pontos_declarados}</span> pts
              </b>
            </div>
            <div className={px('rolagem')}>
              <table className={px('tabela')}>
                <thead>
                  <tr>
                    <th>Produto</th>
                    <th className={px('dir')}>Qtd</th>
                    <th className={px('dir')}>Pts un.</th>
                    <th className={px('dir')}>Pts</th>
                  </tr>
                </thead>
                <tbody>
                  {cupom.itens.map((item) => {
                    const valor = corrigindo ? (aprovadas[item.sku] ?? item.qtd) : item.qtd
                    const nome = `${item.nome} ${item.embalagem}`
                    return (
                      <tr key={item.sku}>
                        <td className={px('quebra')}>
                          {nome}{' '}
                          {item.acima_limite ? (
                            <span className={px('status status--alerta')}>quantidade alta</span>
                          ) : null}
                        </td>
                        <td className={px('dir')}>
                          {corrigindo ? (
                            <span className={px('qtd')} style={{ gridTemplateColumns: '34px 38px 34px' }}>
                              <button
                                type="button"
                                aria-label={`Menos ${nome}`}
                                disabled={!reservaValendo || valor <= 0}
                                onClick={() => {
                                  mudarQuantidade(item.sku, valor - 1, item.qtd)
                                }}
                              >
                                −
                              </button>
                              <output aria-label={`Quantidade aprovada de ${nome}`}>{valor}</output>
                              <button
                                type="button"
                                aria-label={`Mais ${nome}`}
                                disabled={!reservaValendo || valor >= item.qtd}
                                onClick={() => {
                                  mudarQuantidade(item.sku, valor + 1, item.qtd)
                                }}
                              >
                                +
                              </button>
                            </span>
                          ) : (
                            item.qtd
                          )}
                        </td>
                        <td className={px('dir')}>{item.pontos_unit}</td>
                        <td className={px('dir')}>{corrigindo ? valor * item.pontos_unit : item.pontos}</td>
                      </tr>
                    )
                  })}
                  {cupom.teto === null ? null : (
                    <tr>
                      <td className={px('quebra')} colSpan={3}>
                        {preencher(rotulosDoPainel.teto_aplicado, { de: cupom.teto.de, para: cupom.teto.para })}
                      </td>
                      <td className={px('dir')}>{cupom.teto.para}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className={px('cartao pilha')} style={g('6px')}>
            <h2>Sinais</h2>
            {sinais.length === 0 ? (
              <p className={px('peq suave')}>{rotulosDoPainel.sem_sinais}</p>
            ) : (
              <div className={px('lista')}>
                {sinais.map((s) => (
                  <div key={s.codigo} className={px('item')}>
                    <span className={px('item__ico', s.gravidade === 'alerta' && 'item__ico--alerta')}>
                      <Icone nome={s.gravidade === 'alerta' ? 'alerta' : 'info'} />
                    </span>
                    <span>{s.texto}</span>
                    <span className={px('status', s.gravidade === 'alerta' ? 'status--erro' : 'status--info')}>
                      {s.gravidade === 'alerta' ? 'alerta' : 'info'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className={px('cartao pilha')} style={g('12px')}>
            <div className={px('linha entre')}>
              <h2>Página oficial da nota</h2>
              {cupom.pagina.obrigatoria ? <span className={px('status status--alerta')}>Obrigatória</span> : null}
            </div>
            <p className={px('peq suave')}>
              Obrigatória com risco alto, com 40 pontos ou mais ou quando o cupom cai na amostra de 5%. Abra a consulta
              da SEFAZ, confira e registre o resultado.
            </p>
            <div className={px('linha')} style={g('8px')}>
              {link === null ? (
                <p className={px('peq')}>{textosDaModeracao.pagina_sem_endereco}</p>
              ) : (
                <a
                  className={px('botao botao--contorno botao--peq')}
                  href={link}
                  target="_blank"
                  rel="noopener noreferrer"
                  referrerPolicy="no-referrer"
                >
                  <Icone nome="externo" />
                  Abrir SEFAZ-{cupom.loja.uf}
                </a>
              )}
              <button
                className={px('botao botao--contorno botao--peq')}
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(cupom.chave.replace(/\s/g, '')).then(
                    () => {
                      avisar('Chave copiada.')
                    },
                    () => {
                      avisar(rotulosDoPainel.chave_nao_copiada, { erro: true })
                    },
                  )
                }}
              >
                <Icone nome="copiar" />
                Copiar chave
              </button>
            </div>
            <div className={px('segmentado')} role="radiogroup" aria-label="Resultado da conferência">
              {(['confere', 'diverge', 'nao_consegui'] as const).map((valor) => (
                <label key={valor}>
                  <input
                    type="radio"
                    name="pagina"
                    value={valor}
                    checked={pagina === valor}
                    disabled={!reservaValendo}
                    onChange={() => {
                      setPagina(valor)
                    }}
                  />
                  <span>{textosDaModeracao.pagina[valor]}</span>
                </label>
              ))}
            </div>
            {pagina === 'diverge' ? (
              <p className={px('peq')}>
                <b>Diverge impede aprovar:</b> só resta recusar.
              </p>
            ) : null}
            {pagina === 'nao_consegui' ? (
              <p className={px('peq')}>Com “Não consegui”, liberar adia o cupom por 60 minutos.</p>
            ) : null}
          </section>

          <section className={px('cartao pilha')} style={g('12px')}>
            {fotoVista ? null : <p className={px('peq suave')}>Abra a foto antes de decidir.</p>}
            <div className={px('linha')} style={g('8px')}>
              <button
                className={px('botao')}
                type="button"
                disabled={!permitidas.aprovar || corrigindo || decidindo !== null}
                onClick={() => void decidirCom('aprovar')}
              >
                <Icone nome="check" />
                Aprovar
              </button>
              <button
                className={px('botao botao--contorno')}
                type="button"
                aria-pressed={corrigindo}
                disabled={!permitidas.corrigir || decidindo !== null}
                onClick={() => {
                  setCorrigindo((c) => !c)
                  setAprovadas({})
                }}
              >
                Aprovar com correção
              </button>
              <button
                className={px('botao botao--contorno')}
                type="button"
                disabled={!permitidas.reprovar || decidindo !== null}
                onClick={() => {
                  setFolhaReprovar(true)
                }}
              >
                Recusar
              </button>
              <button
                className={px('botao botao--contorno')}
                type="button"
                disabled={!podeDevolver || decidindo !== null || devolvendo}
                onClick={() => {
                  setMotivoDaDevolucao(null)
                  setFolhaDevolver(true)
                }}
              >
                Devolver para correção
              </button>
              <button
                className={px('botao botao--texto')}
                type="button"
                disabled={!permitidas.liberar || decidindo !== null}
                onClick={() => void decidirCom('liberar')}
              >
                Liberar
              </button>
            </div>
            {corrigindo ? (
              <Aviso tipo="alerta">
                Corrija as quantidades na tabela acima (só para menos) e confirme. Se os pontos zerarem, recuse o cupom.
                <div style={{ marginTop: '10px' }}>
                  <button
                    className={px('botao botao--peq')}
                    type="button"
                    disabled={!podeCorrigir || decidindo !== null}
                    onClick={() => void decidirCom('corrigir')}
                  >
                    Confirmar correção
                  </button>
                </div>
              </Aviso>
            ) : null}
            {corrigindo && correcao.diminuiu && correcao.total === 0 ? (
              <p className={px('peq')}>{mensagem('correcao_zera')}</p>
            ) : null}
          </section>
        </div>
      </div>

      <Folha
        aberta={folhaReprovar}
        titulo="Recusar cupom"
        aoFechar={() => {
          setFolhaReprovar(false)
        }}
      >
        <p className={px('peq suave')}>
          O participante vê só que o cupom foi recusado, sem motivo, e não pode reenviar este documento.
        </p>
        {recusa === null ? (
          <Aviso tipo="erro">{mensagem('erro_interno')}</Aviso>
        ) : (
          <form
            className={px('pilha')}
            style={g('14px')}
            onSubmit={(e) => {
              e.preventDefault()
              void decidirCom('reprovar')
            }}
          >
            <button className={px('botao botao--bloco')} type="submit" disabled={decidindo !== null}>
              Recusar cupom
            </button>
          </form>
        )}
      </Folha>

      <Folha
        aberta={folhaDevolver}
        titulo="Devolver para correção"
        aoFechar={() => {
          setFolhaDevolver(false)
        }}
      >
        <p className={px('peq suave')}>
          O cupom sai da fila e volta para o participante corrigir os itens e, se quiser, a foto, até o fim do cadastro.
          Ele vê o motivo no sino e no histórico. Depois da correção, o cupom volta à fila com a data do envio. Cada
          cupom só pode ser devolvido uma vez.
        </p>
        <form
          className={px('pilha')}
          style={g('14px')}
          onSubmit={(e) => {
            e.preventDefault()
            void devolverParaCorrecao()
          }}
        >
          <div className={px('pilha')} style={g('8px')} role="radiogroup" aria-label="Motivo da devolução">
            {MOTIVOS_DA_DEVOLUCAO.map((m) => (
              <label key={m} className={px('linha')} style={g('8px')}>
                <input
                  type="radio"
                  name="motivo_devolucao"
                  value={m}
                  checked={motivoDaDevolucao === m}
                  onChange={() => {
                    setMotivoDaDevolucao(m)
                  }}
                />
                <span>{TEXTOS_DA_DEVOLUCAO[m]}</span>
              </label>
            ))}
          </div>
          <button
            className={px('botao botao--bloco')}
            type="submit"
            disabled={motivoDaDevolucao === null || devolvendo}
          >
            {devolvendo ? 'Devolvendo…' : 'Devolver ao participante'}
          </button>
        </form>
      </Folha>

      <Folha
        aberta={folhaFicha}
        titulo="Ficha do participante"
        lateral
        aoFechar={() => {
          setFolhaFicha(false)
        }}
      >
        <FichaParticipante protocolo={cupom.protocolo} />
      </Folha>
    </>
  )
}
