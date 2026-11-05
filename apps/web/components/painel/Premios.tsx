'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { SubmitEvent } from 'react'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { Campo } from '@/components/ui/Campo'
import { classes } from '@/components/ui/classes'
import { DESCRICAO_DO_PREMIO_MAXIMA } from '@baly/core/resgate/esquemas'
import type { SaidaEstoqueListar } from '@baly/core/resgate/esquemas'
import { apagarPremio, ativarPremio, criarPremio, editarPremio } from '@/lib/acoes/gestao'
import { numero, reais } from '@/lib/equipe/datas'
import { releDepoisDaFalha } from '@/lib/equipe/premios'
import { preencher, rotulosDoPainel, rotulosDosPremios } from '@/lib/mensagens'
import { useAvisos } from './Avisos'
import { Folha } from './Folha'
import { FotoDoBrinde } from './FotoDoBrinde'
import estilos from './painel.module.css'
import { erroDoCampo, useAcao } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * Prêmios da campanha = as faixas do regulamento (G4 a G7, G9). **Só o administrador** (`eu.adm`, decisão do
 * responsável) cria, ativa, desativa, edita e apaga, com auditoria e alerta à gestão no banco; para os demais a lista
 * é só leitura, com a frase de quem altera (o serviço também recusa: esconder não é controle de acesso). O prêmio
 * nasce inativo (criar e ativar são dois passos). S-09: ativar concede o brinde, na hora e em lote, a quem já tem o
 * acumulado (a tela avisa antes; com `restantes`, oferece continuar); a pontuação só muda com a faixa desativada
 * (`faixa_ativa`) e sem resgate; apagar só o nunca usado. Faixa que já concedeu brindes (`faixa_com_brindes`): o texto
 * do serviço e a lista relida. O formulário de criar gera um `idem` ao abrir (P-130). Na edição, só os campos que
 * mudaram vão para o servidor. brindes_especificacao: na edição, a descrição do brinde (texto simples, até 600
 * caracteres, vazio tira; muda mesmo com brindes concedidos) e a foto (comprimida aqui, enviada direto ao Storage pela
 * URL assinada e tratada no servidor sem decodificar); a lista mostra a miniatura e o começo da descrição.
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
  // As faixas ativas primeiro, cada grupo da menor para a maior.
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
    avisar(aberta.tipo === 'criar' ? rotulosDosPremios.ok_criado : rotulosDosPremios.ok_editado)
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

  return (
    <>
      {podeEditar ? (
        <div>
          <Botao
            onClick={() => {
              setFalha(null)
              setAberta({ tipo: 'criar', idem: crypto.randomUUID() })
            }}
          >
            {rotulosDosPremios.novo}
          </Botao>
        </div>
      ) : (
        <p className={estilos.suave}>{rotulosDosPremios.so_administrador}</p>
      )}

      {pendente === null || !podeEditar ? null : (
        <Alerta tipo="atencao">
          {preencher(rotulosDosPremios.retroativos_restantes, { n: pendente.restantes })}{' '}
          <Botao pequeno carregando={enviando} onClick={() => void ativar(pendente.item)}>
            {rotulosDosPremios.continuar_concessao}
          </Botao>
        </Alerta>
      )}
      {falha !== null && confirmar === null && aberta === null ? <Alerta tipo="erro">{falha.mensagem}</Alerta> : null}

      <section className={estilos.cartao}>
        {ordenados.length === 0 ? (
          <p className={estilos.vazio}>{rotulosDosPremios.vazio}</p>
        ) : (
          <div className={estilos.rolagem}>
            <table className={estilos.tabela}>
              <thead>
                <tr>
                  <th scope="col" className={estilos.dir}>
                    {rotulosDosPremios.faixa}
                  </th>
                  <th scope="col">{rotulosDosPremios.premio}</th>
                  <th scope="col" className={estilos.dir}>
                    {rotulosDosPremios.valor}
                  </th>
                  <th scope="col" className={estilos.dir}>
                    {rotulosDosPremios.estoque}
                  </th>
                  <th scope="col">{rotulosDosPremios.situacao}</th>
                  {podeEditar ? <th scope="col">{rotulosDoPainel.acoes}</th> : null}
                </tr>
              </thead>
              <tbody>
                {ordenados.map((item) => {
                  const nuncaUsado = !item.teve_resgate && item.reservado === 0 && item.entregue === 0
                  return (
                    <tr key={item.premio_id}>
                      <td className={estilos.dir}>
                        <b>{numero(item.faixa_pontos)} pts</b>
                      </td>
                      <td className={estilos.quebra}>
                        {item.imagem_url === null ? null : (
                          <img
                            className={estilos.miniatura}
                            src={item.imagem_url}
                            width={40}
                            height={40}
                            alt=""
                            loading="lazy"
                            referrerPolicy="no-referrer"
                          />
                        )}
                        <b>{item.nome}</b>
                        <br />
                        <span className={estilos.suave}>{item.modelo}</span>
                        {item.descricao === null ? null : (
                          <span className={estilos.descricaoCurta}>{item.descricao}</span>
                        )}
                      </td>
                      <td className={estilos.dir}>{item.valor_mercado === null ? '—' : reais(item.valor_mercado)}</td>
                      <td className={estilos.dir}>{numero(item.disponivel)}</td>
                      <td>
                        <span className={estilos.linha}>
                          <span className={classes(estilos.status, item.ativo ? estilos.statusOk : undefined)}>
                            {item.ativo ? rotulosDosPremios.ativo : rotulosDosPremios.inativo}
                          </span>
                          {item.teve_resgate ? (
                            <span className={estilos.mini}>{rotulosDosPremios.teve_resgate}</span>
                          ) : null}
                        </span>
                      </td>
                      {podeEditar ? (
                        <td>
                          <span className={estilos.linha}>
                            <Botao
                              pequeno
                              variante="contorno"
                              onClick={() => {
                                abrirEdicao(item)
                              }}
                            >
                              {rotulosDosPremios.editar}
                            </Botao>
                            <Botao
                              pequeno
                              variante="texto"
                              onClick={() => {
                                setFalha(null)
                                setConfirmar({ tipo: item.ativo ? 'desativar' : 'ativar', item })
                              }}
                            >
                              {item.ativo ? rotulosDosPremios.desativar : rotulosDosPremios.ativar}
                            </Botao>
                            {nuncaUsado ? (
                              <Botao
                                pequeno
                                variante="texto"
                                onClick={() => {
                                  setFalha(null)
                                  setConfirmar({ tipo: 'apagar', item })
                                }}
                              >
                                {rotulosDosPremios.apagar}
                              </Botao>
                            ) : null}
                          </span>
                        </td>
                      ) : null}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {podeEditar ? (
        <>
          <Folha
            aberta={aberta !== null}
            titulo={
              aberta?.tipo === 'editar' ? `${rotulosDosPremios.editar} · ${aberta.item.nome}` : rotulosDosPremios.novo
            }
            aoFechar={() => {
              setAberta(null)
            }}
          >
            <form className={estilos.pilha} onSubmit={(e) => void enviar(e)} noValidate>
              {falha === null || falha.campos !== undefined ? null : <Alerta tipo="erro">{falha.mensagem}</Alerta>}
              <Campo
                rotulo={rotulosDosPremios.nome}
                nome="nome"
                autoComplete="off"
                maxLength={80}
                required={editando === null}
                defaultValue={editando?.nome ?? ''}
                erro={erroDoCampo(falha, 'nome')}
              />
              <Campo
                rotulo={rotulosDosPremios.modelo}
                nome="modelo"
                autoComplete="off"
                maxLength={80}
                required={editando === null}
                defaultValue={editando?.modelo ?? ''}
                erro={erroDoCampo(falha, 'modelo')}
              />
              <Campo
                rotulo={rotulosDosPremios.faixa_de_pontos}
                nome="faixa_pontos"
                tipo="number"
                inputMode="numeric"
                min={1}
                autoComplete="off"
                required={editando === null}
                disabled={editando !== null && (editando.ativo || editando.teve_resgate)}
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
                rotulo={rotulosDosPremios.valor_de_mercado}
                nome="valor_mercado"
                inputMode="decimal"
                autoComplete="off"
                required={editando === null}
                defaultValue={valorAtual === null ? '' : String(valorAtual).replace('.', ',')}
                dica={rotulosDosPremios.dica_valor}
                erro={erroDoCampo(falha, 'valor_mercado')}
              />
              {editando === null ? (
                <Campo
                  rotulo={rotulosDosPremios.estoque_inicial}
                  nome="estoque_inicial"
                  tipo="number"
                  inputMode="numeric"
                  min={0}
                  autoComplete="off"
                  required
                  erro={erroDoCampo(falha, 'estoque_inicial')}
                />
              ) : null}
              {editando === null ? null : (
                <div className={estilos.campo}>
                  <label htmlFor="campo-descricao-premio">{rotulosDosPremios.descricao}</label>
                  <p id="campo-descricao-premio-dica" className={estilos.mini}>
                    {rotulosDosPremios.dica_descricao}
                  </p>
                  <textarea
                    id="campo-descricao-premio"
                    name="descricao"
                    className={estilos.entrada}
                    maxLength={DESCRICAO_DO_PREMIO_MAXIMA}
                    value={descricao}
                    onChange={(e) => {
                      setDescricao(e.target.value)
                    }}
                    aria-invalid={erroDescricao === null ? undefined : true}
                    aria-describedby={
                      erroDescricao === null
                        ? 'campo-descricao-premio-dica'
                        : 'campo-descricao-premio-dica campo-descricao-premio-erro'
                    }
                  />
                  <span className={estilos.contagem}>
                    {descricaoNormalizada(descricao).length}/{DESCRICAO_DO_PREMIO_MAXIMA}
                  </span>
                  {erroDescricao === null ? null : (
                    <p id="campo-descricao-premio-erro" className={estilos.erroDoCampo}>
                      {erroDescricao}
                    </p>
                  )}
                </div>
              )}
              {editando === null ? <p className={estilos.peq}>{rotulosDosPremios.nasce_inativo}</p> : null}
              <Botao type="submit" carregando={enviando}>
                {editando === null ? rotulosDosPremios.criar : rotulosDosPremios.salvar}
              </Botao>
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
            titulo={confirmar === null ? '' : `${rotulosDosPremios[confirmar.tipo]} · ${confirmar.item.nome}`}
            aoFechar={() => {
              setConfirmar(null)
            }}
          >
            {confirmar === null ? null : (
              <div className={estilos.pilha}>
                <p>
                  {preencher(rotulosDosPremios[`confirmar_${confirmar.tipo}`], {
                    faixa: numero(confirmar.item.faixa_pontos),
                  })}
                </p>
                {falha === null ? null : <Alerta tipo="erro">{falha.mensagem}</Alerta>}
                <Botao
                  variante={confirmar.tipo === 'apagar' ? 'destaque' : 'primaria'}
                  carregando={enviando}
                  onClick={() => void executarConfirmacao()}
                >
                  {rotulosDosPremios[confirmar.tipo]}
                </Botao>
              </div>
            )}
          </Folha>
        </>
      ) : null}
    </>
  )
}
