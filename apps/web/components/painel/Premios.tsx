'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import { Icone } from '@/components/app/Icone'
import { DESCRICAO_DO_PREMIO_MAXIMA } from '@baly/core/resgate/esquemas'
import type { SaidaEstoqueListar } from '@baly/core/resgate/esquemas'
import { apagarPremio, ativarPremio, criarPremio, editarPremio } from '@/lib/acoes/gestao'
import { imagemDaFaixa } from '@/lib/cartela/recompensas'
import { numero, reais } from '@/lib/equipe/datas'
import { releDepoisDaFalha } from '@/lib/equipe/premios'
import { preencher, rotulosDosPremios } from '@/lib/mensagens'
import { Aviso } from './Aviso.tsx'
import { useAvisos } from './Avisos'
import { Campo } from './Campo.tsx'
import { px } from './colega.ts'
import { Folha } from './Folha'
import { FotoDoBrinde } from './FotoDoBrinde'
import { erroDoCampo, useAcao } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * A aba "Faixas e recompensas" do `admin-catalogo.html` do colega: os prêmios da campanha = as faixas do regulamento
 * (G4 a G7, G9). **Só o administrador** (`eu.adm`, decisão do responsável) cria, ativa, desativa, edita e apaga, com
 * auditoria e alerta à gestão no banco; para os demais a lista é só leitura, com a frase de quem altera (o serviço
 * também recusa: esconder não é controle de acesso). O prêmio nasce inativo (criar e ativar são dois passos). S-09:
 * ativar concede o brinde, na hora e em lote, a quem já tem o acumulado (a tela avisa antes; com `restantes`, oferece
 * continuar); a pontuação só muda com a faixa desativada e sem resgate; apagar só o nunca usado. Na edição, só os
 * campos que mudaram vão para o servidor; a descrição (texto simples, até 600) e a "Imagem" (comprimida aqui, enviada
 * direto ao Storage e tratada no servidor sem decodificar).
 */
type Item = SaidaEstoqueListar[number]
type Aberta =
  { readonly tipo: 'criar'; readonly idem: string } | { readonly tipo: 'editar'; readonly item: Item } | null
type Confirmacao = { readonly tipo: 'ativar' | 'desativar' | 'apagar'; readonly item: Item } | null

export interface PropsPremios {
  readonly itens: SaidaEstoqueListar
  readonly podeEditar: boolean
  /** Origem do Supabase do projeto (a mesma da CSP): o PUT da foto do brinde só sai para ela. */
  readonly origemSupabase?: string | null
}

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

/** Como o servidor vai guardar (CR e CRLF viram LF; espaços e quebras nas pontas saem): para saber se mudou. */
function descricaoNormalizada(texto: string): string {
  return texto.replace(/\r\n?/g, '\n').replace(/^[ \n]+|[ \n]+$/g, '')
}

export function Premios({ itens, podeEditar, origemSupabase = null }: PropsPremios) {
  const router = useRouter()
  const avisar = useAvisos()
  const executar = useAcao()
  const [aberta, setAberta] = useState<Aberta>(null)
  const [confirmar, setConfirmar] = useState<Confirmacao>(null)
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)
  const [pendente, setPendente] = useState<{ readonly item: Item; readonly restantes: number } | null>(null)
  const [descricao, setDescricao] = useState('')
  // A ordem das faixas (as ativas primeiro, cada grupo da menor para a maior).
  const ordenados = [...itens].sort((a, b) => Number(b.ativo) - Number(a.ativo) || a.faixa_pontos - b.faixa_pontos)

  function soOQueMudou(form: FormData, item: Item): FormData {
    const original: Record<string, string> = {
      nome: item.nome,
      modelo: item.modelo,
      faixa_pontos: String(item.faixa_pontos),
      valor_mercado: item.valor_mercado === null ? '' : String(item.valor_mercado).replace('.', ','),
    }
    const saida = new FormData()
    for (const [chave, antes] of Object.entries(original)) {
      const agora = form.get(chave)
      if (typeof agora === 'string' && agora.trim() !== '' && agora.trim() !== antes) saida.set(chave, agora)
    }
    // A descrição vai também vazia (tira a descrição), mas só quando mudou.
    const agora = form.get('descricao')
    if (typeof agora === 'string' && descricaoNormalizada(agora) !== (item.descricao ?? '')) {
      saida.set('descricao', agora)
    }
    return saida
  }

  function abrirEdicao(item: Item) {
    setFalha(null)
    setDescricao(item.descricao ?? '')
    setAberta({ tipo: 'editar', item })
  }

  /** O texto que o serviço devolveu; se a lista ficou velha (idem já usado, faixa com brindes), relê a lista. */
  function falhou(r: FalhaDaAcao) {
    setFalha(r)
    if (releDepoisDaFalha(r.erro)) router.refresh()
  }

  async function enviar(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (aberta === null) return
    const form = new FormData(evento.currentTarget)
    setEnviando(true)
    setFalha(null)
    let r
    if (aberta.tipo === 'criar') {
      form.set('idem', aberta.idem)
      r = await executar(() => criarPremio(form))
    } else {
      const mudou = soOQueMudou(form, aberta.item)
      const id = aberta.item.premio_id
      r = [...mudou.keys()].length === 0 ? null : await executar(() => editarPremio(id, mudou))
    }
    setEnviando(false)
    if (r === null) {
      setAberta(null)
      return
    }
    if (!r.ok) {
      falhou(r)
      return
    }
    avisar(aberta.tipo === 'criar' ? 'Prêmio criado como inativo.' : 'Prêmio salvo.')
    setAberta(null)
    router.refresh()
  }

  async function executarConfirmacao() {
    if (confirmar === null) return
    setEnviando(true)
    setFalha(null)
    const { tipo, item } = confirmar
    if (tipo === 'ativar') {
      await ativar(item)
      return
    }
    const r =
      tipo === 'apagar'
        ? await executar(() => apagarPremio(item.premio_id))
        : await executar(() => ativarPremio(item.premio_id, false))
    setEnviando(false)
    if (!r.ok) {
      falhou(r)
      return
    }
    avisar(rotulosDosPremios[`ok_${tipo}`])
    setConfirmar(null)
    router.refresh()
  }

  /** Ativar (ou continuar a concessão retroativa, chamando de novo com a faixa já ativa). */
  async function ativar(item: Item) {
    setEnviando(true)
    setFalha(null)
    const r = await executar(() => ativarPremio(item.premio_id, true))
    setEnviando(false)
    if (!r.ok) {
      falhou(r)
      return
    }
    avisar(preencher(rotulosDosPremios.ok_ativar, { n: r.dados.retroativos.concedidos }))
    setPendente(r.dados.retroativos.restantes > 0 ? { item, restantes: r.dados.retroativos.restantes } : null)
    setConfirmar(null)
    router.refresh()
  }

  const editando = aberta?.tipo === 'editar' ? aberta.item : null
  const valorAtual = editando?.valor_mercado ?? null
  // A lista relida (depois de trocar a foto) traz a versão nova do item aberto.
  const editandoAtual = editando === null ? null : (itens.find((i) => i.premio_id === editando.premio_id) ?? editando)
  const erroDescricao = erroDoCampo(falha, 'descricao')
  const faixaTravada = editando !== null && (editando.ativo || editando.teve_resgate)

  return (
    <>
      <div className={px('linha entre')}>
        <p className={px('peq suave')}>
          As 8 faixas seguem o item 9.1 do regulamento. Mudanças de faixa ou recompensa exigem revisão do regulamento.
          {podeEditar ? null : ` ${rotulosDosPremios.so_administrador}`}
        </p>
        {podeEditar ? (
          <button
            className={px('botao botao--peq')}
            type="button"
            onClick={() => {
              setFalha(null)
              setAberta({ tipo: 'criar', idem: crypto.randomUUID() })
            }}
          >
            <Icone nome="mais" />
            Criar prêmio
          </button>
        ) : null}
      </div>

      {pendente === null || !podeEditar ? null : (
        <Aviso tipo="alerta">
          {preencher(rotulosDosPremios.retroativos_restantes, { n: pendente.restantes })}
          <div style={{ marginTop: '10px' }}>
            <button
              className={px('botao botao--peq')}
              type="button"
              disabled={enviando}
              onClick={() => void ativar(pendente.item)}
            >
              {rotulosDosPremios.continuar_concessao}
            </button>
          </div>
        </Aviso>
      )}
      {falha !== null && confirmar === null && aberta === null ? <Aviso tipo="erro">{falha.mensagem}</Aviso> : null}

      <div className={px('cartao tabela-cartao')}>
        <div className={px('rolagem')}>
          <table className={px('tabela')}>
            <thead>
              <tr>
                <th>Recompensa</th>
                <th className={px('dir')}>Faixa</th>
                <th className={px('dir')}>Valor de mercado</th>
                <th>Já desbloqueada</th>
                {podeEditar ? <th /> : null}
              </tr>
            </thead>
            <tbody>
              {ordenados.length === 0 ? (
                <tr>
                  <td colSpan={podeEditar ? 5 : 4} className={px('suave')}>
                    {rotulosDosPremios.vazio}
                  </td>
                </tr>
              ) : (
                ordenados.map((item) => {
                  const nuncaUsado = !item.teve_resgate && item.reservado === 0 && item.entregue === 0
                  const imagem = item.imagem_url ?? imagemDaFaixa(item.faixa_pontos, null)
                  return (
                    <tr key={item.premio_id}>
                      <td>
                        <div className={px('linha')} style={{ ...g('10px'), flexWrap: 'nowrap' }}>
                          {imagem === null ? null : (
                            <img
                              src={imagem}
                              alt=""
                              width={40}
                              height={40}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              style={{ width: 40, height: 40, objectFit: 'contain' }}
                            />
                          )}
                          <span>
                            <b>{item.nome}</b>
                            {item.ativo ? null : <span className={px('mini suave')}> · inativo</span>}
                            <br />
                            <span className={px('mini suave')}>{item.descricao ?? item.modelo}</span>
                          </span>
                        </div>
                      </td>
                      <td className={px('dir')}>{numero(item.faixa_pontos)}</td>
                      <td className={px('dir')}>{item.valor_mercado === null ? '—' : reais(item.valor_mercado)}</td>
                      <td>{item.teve_resgate ? 'Sim' : 'Não'}</td>
                      {podeEditar ? (
                        <td className={px('dir')}>
                          <div
                            className={px('linha')}
                            style={{ ...g('6px'), flexWrap: 'nowrap', justifyContent: 'flex-end' }}
                          >
                            <button
                              className={px('botao botao--contorno botao--peq')}
                              type="button"
                              onClick={() => {
                                abrirEdicao(item)
                              }}
                            >
                              Editar
                            </button>
                            <button
                              className={px('botao botao--texto peq')}
                              type="button"
                              onClick={() => {
                                setFalha(null)
                                setConfirmar({ tipo: item.ativo ? 'desativar' : 'ativar', item })
                              }}
                            >
                              {item.ativo ? rotulosDosPremios.desativar : rotulosDosPremios.ativar}
                            </button>
                            {nuncaUsado ? (
                              <button
                                className={px('botao botao--texto peq')}
                                type="button"
                                onClick={() => {
                                  setFalha(null)
                                  setConfirmar({ tipo: 'apagar', item })
                                }}
                              >
                                {rotulosDosPremios.apagar}
                              </button>
                            ) : null}
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {podeEditar ? (
        <>
          <Folha
            aberta={aberta !== null}
            titulo={aberta?.tipo === 'editar' ? 'Editar prêmio' : 'Criar prêmio'}
            aoFechar={() => {
              setAberta(null)
            }}
          >
            {editando === null ? null : (
              <p>
                <b>
                  {editando.nome} · {editando.faixa_pontos} pts
                </b>
              </p>
            )}
            <form className={px('pilha')} style={g('14px')} onSubmit={(e) => void enviar(e)} noValidate>
              {falha === null || falha.campos !== undefined ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
              <Campo
                id="pn"
                rotulo="Nome"
                name="nome"
                type="text"
                autoComplete="off"
                maxLength={80}
                required={editando === null}
                defaultValue={editando?.nome ?? ''}
                erro={erroDoCampo(falha, 'nome')}
              />
              <Campo
                id="pm"
                rotulo={rotulosDosPremios.modelo}
                name="modelo"
                type="text"
                autoComplete="off"
                maxLength={80}
                required={editando === null}
                defaultValue={editando?.modelo ?? ''}
                erro={erroDoCampo(falha, 'modelo')}
              />
              {editando === null ? null : (
                <div className={px('campo', erroDescricao !== null && 'campo--erro')}>
                  <label htmlFor="ed">Descrição</label>
                  <textarea
                    className={px('entrada')}
                    id="ed"
                    name="descricao"
                    maxLength={DESCRICAO_DO_PREMIO_MAXIMA}
                    value={descricao}
                    onChange={(e) => {
                      setDescricao(e.target.value)
                    }}
                    aria-invalid={erroDescricao === null ? undefined : true}
                  />
                  <small>
                    {rotulosDosPremios.dica_descricao} ({descricaoNormalizada(descricao).length}/
                    {DESCRICAO_DO_PREMIO_MAXIMA})
                  </small>
                  {erroDescricao === null ? null : <p className={px('campo__erro')}>{erroDescricao}</p>}
                </div>
              )}
              <div className={px('grade')}>
                <Campo
                  id="ef"
                  rotulo="Faixa (pontos)"
                  name="faixa_pontos"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  autoComplete="off"
                  required={editando === null}
                  disabled={faixaTravada}
                  defaultValue={editando === null ? '' : String(editando.faixa_pontos)}
                  {...(editando === null
                    ? {}
                    : editando.ativo
                      ? { dica: rotulosDosPremios.faixa_ativa }
                      : editando.teve_resgate
                        ? { dica: rotulosDosPremios.faixa_travada }
                        : {})}
                  erro={erroDoCampo(falha, 'faixa_pontos')}
                />
                <Campo
                  id="ev"
                  rotulo="Valor de mercado"
                  name="valor_mercado"
                  type="text"
                  inputMode="decimal"
                  placeholder="R$ 0,00"
                  autoComplete="off"
                  required={editando === null}
                  defaultValue={valorAtual === null ? '' : String(valorAtual).replace('.', ',')}
                  erro={erroDoCampo(falha, 'valor_mercado')}
                />
              </div>
              {editando === null ? (
                <Campo
                  id="pe"
                  rotulo="Estoque inicial"
                  name="estoque_inicial"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  autoComplete="off"
                  required
                  erro={erroDoCampo(falha, 'estoque_inicial')}
                />
              ) : null}
              {editando === null ? (
                <p className={px('mini suave')}>O prêmio nasce inativo. Ativar é um segundo passo e gera alerta.</p>
              ) : null}
              <button className={px('botao botao--bloco')} type="submit" disabled={enviando}>
                {editando === null ? 'Criar prêmio' : 'Salvar'}
              </button>
            </form>
            {editandoAtual === null ? null : (
              <FotoDoBrinde
                key={editandoAtual.premio_id}
                premioId={editandoAtual.premio_id}
                nome={editandoAtual.nome}
                imagemUrl={editandoAtual.imagem_url}
                origemSupabase={origemSupabase}
                aoMudar={() => {
                  router.refresh()
                }}
              />
            )}
          </Folha>

          <Folha
            aberta={confirmar !== null}
            titulo={confirmar === null ? '' : `${rotulosDosPremios[confirmar.tipo]} prêmio`}
            aoFechar={() => {
              setConfirmar(null)
            }}
          >
            {confirmar === null ? null : (
              <>
                <p>
                  <b>
                    {confirmar.item.nome} · {confirmar.item.faixa_pontos} pts
                  </b>
                </p>
                <p className={px('peq suave')}>
                  {preencher(rotulosDosPremios[`confirmar_${confirmar.tipo}`], {
                    faixa: numero(confirmar.item.faixa_pontos),
                  })}
                </p>
                {falha === null ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
                <button
                  className={px('botao botao--bloco', confirmar.tipo === 'apagar' && 'botao--destaque')}
                  type="button"
                  disabled={enviando}
                  onClick={() => void executarConfirmacao()}
                >
                  {rotulosDosPremios[confirmar.tipo]}
                </button>
              </>
            )}
          </Folha>
        </>
      ) : null}
    </>
  )
}
