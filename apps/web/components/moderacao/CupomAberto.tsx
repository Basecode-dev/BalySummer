'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useState } from 'react'
import { useAvisos } from '@/components/painel/Avisos'
import { Folha } from '@/components/painel/Folha'
import estilos from '@/components/painel/painel.module.css'
import { useAcao } from '@/components/painel/useAcao'
import type { FalhaDaAcao } from '@/components/painel/useAcao'
import { useAgora } from '@/components/painel/useAgora'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { classes } from '@/components/ui/classes'
import type { CodigoSinal, ResultadoPagina, SaidaMotivos, SaidaVer } from '@baly/core/moderacao/esquemas'
import { decidir, proximo } from '@/lib/acoes/moderacao'
import { dataHora, relogio, segundosAte } from '@/lib/equipe/datas'
import { guardar } from '@/lib/estado'
import { mensagem, preencher, rotulosDoPainel, textosDaModeracao } from '@/lib/mensagens'
import {
  calcularCorrecao,
  chaveEmGrupos,
  correcaoEnviavel,
  decisoesPermitidas,
  diaBr,
  diasForaDoPeriodo,
  linkSeguro,
  motivoSugerido,
  nivelRisco,
  paginaDaDecisao,
} from '@/lib/moderacao/regras'
import type { Decisao } from '@/lib/moderacao/regras'
import { FichaParticipante } from './FichaParticipante'
import { FotoCupom } from './FotoCupom'
import m from './moderacao.module.css'

/**
 * Cupom aberto (M4 a M12, M16), só com a reserva desta pessoa. A tela segue a tabela do guia §6.12 (página oficial ×
 * decisões) e deixa as decisões desabilitadas até a foto carregar; **quem barra é o servidor** (`foto_nao_vista`,
 * `pagina_pendente`, `conta_nao_aprovavel`, `correcao_invalida`…), e a mensagem dele aparece como chega.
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
}

/** Erros que encerram este cupom para esta pessoa: a tela só oferece voltar à fila. */
const ENCERRAM = new Set(['reserva_expirada', 'conflito_interesse', 'cupom_nao_encontrado', 'cupom_ja_decidido'])

const NIVEL = { baixo: estilos.statusOk, medio: estilos.statusAnalise, alto: estilos.statusErro } as const

export function CupomAberto({ cupom, sinais, motivos, periodo, sinalDoFiltro }: PropsCupomAberto) {
  const router = useRouter()
  const avisar = useAvisos()
  const executar = useAcao()
  const agora = useAgora(1000)
  const [fotoVista, setFotoVista] = useState(false)
  const [pagina, setPagina] = useState<ResultadoPagina | null>(null)
  const [aprovadas, setAprovadas] = useState<Readonly<Record<string, number>>>({})
  const [decidindo, setDecidindo] = useState<Decisao | null>(null)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)
  const [encerrado, setEncerrado] = useState<FalhaDaAcao | null>(null)
  const [folhaReprovar, setFolhaReprovar] = useState(false)
  const [folhaFicha, setFolhaFicha] = useState(false)
  const [motivoId, setMotivoId] = useState<number | null>(() =>
    motivos === null ? null : motivoSugerido(motivos, cupom.risco),
  )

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
  const correcao = calcularCorrecao(cupom.itens, aprovadas)
  const podeCorrigir = permitidas.corrigir && correcaoEnviavel(correcao)
  const link = linkSeguro(cupom.pagina.url)
  const foraDoPeriodo = periodo === null ? null : diasForaDoPeriodo(cupom.emissao, periodo.inicio, periodo.fim)
  const nivel = nivelRisco(cupom.risco)
  const documento = cupom.modelo === 'nfe' ? 'NF-e (modelo 55)' : 'NFC-e (modelo 65)'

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
    const r = await executar(() => proximo(sinalDoFiltro))
    if (r.ok) {
      guardar('reserva', { id: r.dados.id, protocolo: r.dados.protocolo, reservado_ate: r.dados.reservado_ate })
      router.replace(`/admin/moderacao/${String(r.dados.id)}${sinalDoFiltro === '' ? '' : `?sinal=${sinalDoFiltro}`}`)
      return
    }
    if (r.erro === 'fila_vazia') {
      avisar(sinalDoFiltro === '' ? mensagem('fila_vazia') : textosDaModeracao.fila_vazia_com_sinal)
    } else if (r.erro !== 'erro_interno') {
      avisar(r.mensagem, { erro: true })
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
      ...(decisao === 'reprovar' && motivoId !== null ? { motivo_id: motivoId } : {}),
    }
    const r = await executar(() => decidir(pedido))
    if (!r.ok) {
      setDecidindo(null)
      setFalha(r)
      if (ENCERRAM.has(r.erro)) setEncerrado(r)
      return
    }
    setFolhaReprovar(false)
    const params = { protocolo: cupom.protocolo, n: r.dados.pontos_creditados ?? 0 }
    if (decisao === 'aprovar') avisar(preencher(textosDaModeracao.ok_cupom_aprovado, params))
    else if (decisao === 'corrigir') avisar(preencher(textosDaModeracao.ok_cupom_corrigido, params))
    else if (decisao === 'reprovar') avisar(preencher(textosDaModeracao.ok_cupom_reprovado, params))
    else if (valorDaPagina === 'nao_consegui') avisar(preencher(rotulosDoPainel.ok_cupom_adiado, params))
    else avisar(preencher(textosDaModeracao.ok_cupom_liberado, params))
    if (decisao === 'liberar') {
      router.replace('/admin/moderacao')
      router.refresh()
      return
    }
    await seguirParaOProximo()
  }

  const motivoDoBloqueio = !reservaValendo
    ? null
    : !fotoVista
      ? mensagem('foto_nao_vista')
      : contaSinalizada
        ? rotulosDoPainel.conta_sinalizada_so_reprovar
        : pagina === 'diverge'
          ? rotulosDoPainel.diverge_so_reprovar
          : pagina === 'nao_consegui'
            ? rotulosDoPainel.nao_consegui_so_liberar
            : cupom.pagina.obrigatoria && pagina !== 'confere'
              ? mensagem('pagina_pendente')
              : null

  return (
    <>
      <div className={estilos.cabeca}>
        <div>
          <span className={estilos.rotulo}>
            <Link href="/admin/moderacao">{rotulosDoPainel.moderacao}</Link> ·{' '}
            {restante === null ? (
              `${rotulosDoPainel.reservado_ate} ${dataHora(cupom.reservado_ate)}`
            ) : restante > 0 && encerrado === null ? (
              <>
                {rotulosDoPainel.reservado_por} <span className={m.relogio}>{relogio(restante)}</span>
              </>
            ) : (
              <span className={classes(m.relogio, m.relogioVencido)}>{rotulosDoPainel.reserva_vencida}</span>
            )}
          </span>
          <h1>Cupom {cupom.protocolo}</h1>
        </div>
        <div className={estilos.linha}>
          <span className={classes(estilos.status, NIVEL[nivel])}>
            {textosDaModeracao.risco[nivel]} · {cupom.risco}
          </span>
          <Botao
            pequeno
            variante="contorno"
            disabled={!reservaValendo}
            onClick={() => {
              setFolhaFicha(true)
            }}
          >
            {rotulosDoPainel.ver_ficha}
          </Botao>
        </div>
      </div>

      {encerrado !== null || restante === 0 ? (
        <Alerta tipo="erro">
          {encerrado?.mensagem ?? mensagem('reserva_expirada')}{' '}
          <Link href="/admin/moderacao">{rotulosDoPainel.voltar_a_fila}</Link>
        </Alerta>
      ) : null}

      <section className={estilos.cartao} aria-label={rotulosDoPainel.dados_do_cupom}>
        <dl className={estilos.dados}>
          <dt>Participante</dt>
          <dd>
            {cupom.participante.nome} · CPF {cupom.participante.cpf}
            {cupom.participante.uf === null ? '' : ` · ${cupom.participante.uf} (pelo DDD)`}
          </dd>
          <dt>Conta</dt>
          <dd>
            criada há {cupom.participante.conta_dias} dias · e-mail confirmado há{' '}
            {cupom.participante.email_confirmado_dias} dias · {cupom.participante.cupons_aprovados} cupons aprovados
          </dd>
          <dt>Loja</dt>
          <dd>
            {cupom.loja.nome ?? `CNPJ ${cupom.loja.cnpj}`}
            {cupom.loja.nome === null ? '' : ` · CNPJ ${cupom.loja.cnpj}`} ·{' '}
            {cupom.loja.cidade === null ? cupom.loja.uf : `${cupom.loja.cidade}/${cupom.loja.uf}`}
          </dd>
          <dt>Documento</dt>
          <dd>{documento}</dd>
          <dt>Emissão</dt>
          <dd>
            {cupom.emissao} · enviado em {dataHora(cupom.enviado_em)}
          </dd>
          {cupom.reenvio_de === null ? null : (
            <>
              <dt>Reenvio de</dt>
              <dd>{cupom.reenvio_de}</dd>
            </>
          )}
          <dt>Chave</dt>
          <dd className={classes(estilos.mono, estilos.mini)}>{chaveEmGrupos(cupom.chave)}</dd>
        </dl>
        {foraDoPeriodo === null ? (
          <p className={estilos.peq}>
            {periodo === null
              ? rotulosDoPainel.dia_da_compra_generico
              : preencher(rotulosDoPainel.dia_da_compra_periodo, {
                  inicio: diaBr(periodo.inicio),
                  fim: diaBr(periodo.fim),
                })}
          </p>
        ) : (
          <Alerta tipo="atencao">
            {preencher(rotulosDoPainel.dia_da_compra_alerta, {
              emissao: cupom.emissao,
              de: foraDoPeriodo.de,
              ate: foraDoPeriodo.ate,
            })}
          </Alerta>
        )}
      </section>

      <div className={m.moderar}>
        <FotoCupom
          id={cupom.id}
          protocolo={cupom.protocolo}
          fotos={cupom.fotos}
          aoVer={aoVer}
          aoEncerrar={aoEncerrar}
        />

        <div className={estilos.pilha}>
          <section className={estilos.cartao} aria-labelledby="titulo-itens">
            <div className={classes(estilos.linha, estilos.entre)}>
              <h2 id="titulo-itens">{rotulosDoPainel.itens_declarados}</h2>
              <b>
                {correcao.diminuiu ? `${String(correcao.total)} de ` : ''}
                {cupom.pontos_declarados} pts
              </b>
            </div>
            {cupom.teto === null ? null : (
              <p className={estilos.peq}>
                {preencher(rotulosDoPainel.teto_aplicado, { de: cupom.teto.de, para: cupom.teto.para })}
              </p>
            )}
            <div className={estilos.rolagem}>
              <table className={estilos.tabela}>
                <thead>
                  <tr>
                    <th scope="col">Produto</th>
                    <th scope="col" className={estilos.dir}>
                      Qtd.
                    </th>
                    <th scope="col" className={estilos.dir}>
                      Pts un.
                    </th>
                    <th scope="col" className={estilos.dir}>
                      Pts
                    </th>
                    <th scope="col" className={estilos.dir}>
                      {rotulosDoPainel.qtd_aprovada}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {cupom.itens.map((item) => {
                    const valor = aprovadas[item.sku] ?? item.qtd
                    return (
                      <tr key={item.sku} className={valor < item.qtd ? m.diminuido : undefined}>
                        <td className={estilos.quebra}>
                          {item.nome} {item.embalagem}{' '}
                          {item.acima_limite ? (
                            <span className={classes(estilos.status, estilos.statusAlerta)}>
                              {rotulosDoPainel.acima_do_limite}
                            </span>
                          ) : null}
                        </td>
                        <td className={estilos.dir}>{item.qtd}</td>
                        <td className={estilos.dir}>{item.pontos_unit}</td>
                        <td className={estilos.dir}>{item.pontos}</td>
                        <td className={estilos.dir}>
                          <span className={m.passo}>
                            <button
                              type="button"
                              aria-label={`Diminuir ${item.nome} ${item.embalagem}`}
                              disabled={!reservaValendo || valor <= 0}
                              onClick={() => {
                                mudarQuantidade(item.sku, valor - 1, item.qtd)
                              }}
                            >
                              −
                            </button>
                            <output aria-label={`Quantidade aprovada de ${item.nome} ${item.embalagem}`}>
                              {valor}
                            </output>
                            <button
                              type="button"
                              aria-label={`Aumentar ${item.nome} ${item.embalagem}`}
                              disabled={!reservaValendo || valor >= item.qtd}
                              onClick={() => {
                                mudarQuantidade(item.sku, valor + 1, item.qtd)
                              }}
                            >
                              +
                            </button>
                          </span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <p className={classes(estilos.mini, estilos.suave)}>{rotulosDoPainel.correcao_so_para_menos}</p>
          </section>

          <section className={estilos.cartao} aria-labelledby="titulo-sinais">
            <h2 id="titulo-sinais">{rotulosDoPainel.sinais}</h2>
            {sinais.length === 0 ? (
              <p className={estilos.suave}>{rotulosDoPainel.sem_sinais}</p>
            ) : (
              <ul className={m.sinais}>
                {sinais.map((s) => (
                  <li key={s.codigo} className={s.codigo === 'conta_sinalizada' ? m.destaque : undefined}>
                    <span>{s.texto}</span>
                    <span
                      className={classes(
                        estilos.status,
                        s.gravidade === 'alerta' ? estilos.statusErro : estilos.statusInfo,
                      )}
                    >
                      {s.gravidade === 'alerta' ? 'alerta' : 'info'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={estilos.cartao} aria-labelledby="titulo-pagina">
            <div className={classes(estilos.linha, estilos.entre)}>
              <h2 id="titulo-pagina">
                {cupom.modelo === 'nfe' ? rotulosDoPainel.pagina_oficial_nfe : rotulosDoPainel.pagina_oficial_nfce}
              </h2>
              {cupom.pagina.obrigatoria ? (
                <span className={classes(estilos.status, estilos.statusAlerta)}>{rotulosDoPainel.obrigatoria}</span>
              ) : null}
            </div>
            <div className={estilos.linha}>
              {link === null ? (
                <p className={estilos.peq}>{textosDaModeracao.pagina_sem_endereco}</p>
              ) : (
                <a
                  className={m.linkExterno}
                  href={link}
                  target="_blank"
                  rel="noopener noreferrer"
                  referrerPolicy="no-referrer"
                >
                  {rotulosDoPainel.abrir_pagina_oficial}
                </a>
              )}
              <Botao
                pequeno
                variante="contorno"
                onClick={() => {
                  void navigator.clipboard.writeText(cupom.chave.replace(/\s/g, '')).then(
                    () => {
                      avisar(rotulosDoPainel.chave_copiada)
                    },
                    () => {
                      avisar(rotulosDoPainel.chave_nao_copiada, { erro: true })
                    },
                  )
                }}
              >
                {rotulosDoPainel.copiar_chave}
              </Botao>
            </div>
            <fieldset className={m.segmentado} disabled={!reservaValendo}>
              <legend className="sr-only">{rotulosDoPainel.resultado_da_pagina}</legend>
              {(['confere', 'diverge', 'nao_consegui'] as const).map((valor) => (
                <label key={valor}>
                  <input
                    type="radio"
                    name="pagina"
                    value={valor}
                    checked={pagina === valor}
                    onChange={() => {
                      setPagina(valor)
                    }}
                  />
                  <span>{textosDaModeracao.pagina[valor]}</span>
                </label>
              ))}
            </fieldset>
            {pagina === null ? null : (
              <div>
                <Botao
                  pequeno
                  variante="texto"
                  onClick={() => {
                    setPagina(null)
                  }}
                >
                  {rotulosDoPainel.limpar}
                </Botao>
              </div>
            )}
          </section>

          <section className={estilos.cartao} aria-labelledby="titulo-decisao">
            <h2 id="titulo-decisao">{rotulosDoPainel.decisao}</h2>
            {motivoDoBloqueio === null ? null : <p className={estilos.peq}>{motivoDoBloqueio}</p>}
            {falha === null || ENCERRAM.has(falha.erro) ? null : <Alerta tipo="erro">{falha.mensagem}</Alerta>}
            <div className={m.decisoes}>
              <Botao
                disabled={!permitidas.aprovar || correcao.diminuiu || decidindo !== null}
                carregando={decidindo === 'aprovar'}
                onClick={() => void decidirCom('aprovar')}
              >
                {rotulosDoPainel.aprovar}
              </Botao>
              <Botao
                variante="contorno"
                disabled={!podeCorrigir || decidindo !== null}
                carregando={decidindo === 'corrigir'}
                onClick={() => void decidirCom('corrigir')}
              >
                {correcao.diminuiu
                  ? preencher(rotulosDoPainel.aprovar_com_correcao_total, { n: correcao.total })
                  : rotulosDoPainel.aprovar_com_correcao}
              </Botao>
              <Botao
                variante="contorno"
                disabled={!permitidas.reprovar || decidindo !== null}
                onClick={() => {
                  setFolhaReprovar(true)
                }}
              >
                {rotulosDoPainel.reprovar}
              </Botao>
              <Botao
                variante="texto"
                disabled={!permitidas.liberar || decidindo !== null}
                carregando={decidindo === 'liberar'}
                onClick={() => void decidirCom('liberar')}
              >
                {pagina === 'nao_consegui' ? rotulosDoPainel.adiar_60 : rotulosDoPainel.liberar}
              </Botao>
            </div>
            {correcao.diminuiu && correcao.total === 0 ? (
              <p className={estilos.peq}>{mensagem('correcao_zera')}</p>
            ) : null}
          </section>
        </div>
      </div>

      <Folha
        aberta={folhaReprovar}
        titulo={`${rotulosDoPainel.reprovar} ${cupom.protocolo}`}
        aoFechar={() => {
          setFolhaReprovar(false)
        }}
      >
        {motivos === null || motivos.length === 0 ? (
          <Alerta tipo="erro">{mensagem('erro_interno')}</Alerta>
        ) : (
          <form
            className={estilos.pilha}
            onSubmit={(e) => {
              e.preventDefault()
              void decidirCom('reprovar')
            }}
          >
            <fieldset className={estilos.opcoes}>
              <legend className={estilos.legenda}>{rotulosDoPainel.motivo_da_reprovacao}</legend>
              {motivos.map((motivo) => (
                <label key={motivo.id} className={estilos.opcao}>
                  <input
                    type="radio"
                    name="motivo_id"
                    value={motivo.id}
                    checked={motivoId === motivo.id}
                    onChange={() => {
                      setMotivoId(motivo.id)
                    }}
                  />
                  <span>
                    {motivo.texto}
                    {motivo.permite_reenvio ? <small>{rotulosDoPainel.permite_reenvio}</small> : null}
                  </span>
                </label>
              ))}
            </fieldset>
            <p className={estilos.peq}>{rotulosDoPainel.reprovar_aviso}</p>
            {falha === null || ENCERRAM.has(falha.erro) ? null : <Alerta tipo="erro">{falha.mensagem}</Alerta>}
            <Botao type="submit" variante="destaque" carregando={decidindo === 'reprovar'} disabled={motivoId === null}>
              {pagina === 'diverge' ? rotulosDoPainel.reprovar_diverge : rotulosDoPainel.reprovar}
            </Botao>
          </form>
        )}
      </Folha>

      <Folha
        aberta={folhaFicha}
        titulo={rotulosDoPainel.ficha_do_participante}
        aoFechar={() => {
          setFolhaFicha(false)
        }}
      >
        <FichaParticipante protocolo={cupom.protocolo} />
      </Folha>
    </>
  )
}
