'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { SubmitEvent } from 'react'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { Campo } from '@/components/ui/Campo'
import { classes } from '@/components/ui/classes'
import type { SaidaEstoqueListar } from '@baly/core/resgate/esquemas'
import { MOTIVOS_DO_AJUSTE, REPOSICAO_MAXIMA } from '@baly/core/resgate/esquemas'
import { ajustarEstoque, reporEstoque } from '@/lib/acoes/gestao'
import { numero } from '@/lib/equipe/datas'
import { preencher, rotulosDoEstoque, rotulosDoPainel } from '@/lib/mensagens'
import { useAvisos } from './Avisos'
import { Folha } from './Folha'
import estilos from './painel.module.css'
import { erroDoCampo, useAcao } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * Estoque dos prêmios (T1, T2, G8): controle interno da equipe. "+ Repor" (logística e gestão) gera um `idem` ao abrir
 * a folha e o repete no "tentar de novo" (P-130); "Ajustar total" (auditor e gestão) leva o motivo da lista fechada
 * (nada de texto livre na auditoria). Os botões seguem o papel do `equipe.eu`; quem barra é o serviço.
 */
type Item = SaidaEstoqueListar[number]
type Folhas = { readonly tipo: 'repor' | 'ajustar'; readonly item: Item; readonly idem: string } | null

const ESTADO = {
  disponivel: estilos.statusOk,
  ultimas_unidades: estilos.statusAlerta,
  esgotado: estilos.statusErro,
} as const

export interface PropsEstoque {
  readonly itens: SaidaEstoqueListar
  readonly podeRepor: boolean
  readonly podeAjustar: boolean
}

export function Estoque({ itens, podeRepor, podeAjustar }: PropsEstoque) {
  const router = useRouter()
  const avisar = useAvisos()
  const executar = useAcao()
  const [folha, setFolha] = useState<Folhas>(null)
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)

  function abrir(tipo: 'repor' | 'ajustar', item: Item) {
    setFalha(null)
    setFolha({ tipo, item, idem: crypto.randomUUID() })
  }

  async function enviar(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (folha === null) return
    const form = new FormData(evento.currentTarget)
    form.set('idem', folha.idem)
    setEnviando(true)
    setFalha(null)
    const premio = folha.item.premio_id
    const quantidade = form.get('quantidade')
    const r =
      folha.tipo === 'repor'
        ? await executar(() => reporEstoque(premio, form))
        : await executar(() => ajustarEstoque(premio, form))
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      if (r.erro === 'idem_reutilizado') router.refresh()
      return
    }
    avisar(
      folha.tipo === 'repor'
        ? preencher(rotulosDoEstoque.ok_reposto, {
            n: typeof quantidade === 'string' ? quantidade : '',
            modelo: folha.item.modelo,
          })
        : rotulosDoEstoque.ok_ajustado,
    )
    setFolha(null)
    router.refresh()
  }

  return (
    <>
      <section className={estilos.cartao}>
        {itens.length === 0 ? (
          <p className={estilos.vazio}>{rotulosDoEstoque.vazio}</p>
        ) : (
          <div className={estilos.rolagem}>
            <table className={estilos.tabela}>
              <thead>
                <tr>
                  <th scope="col">{rotulosDoEstoque.premio}</th>
                  <th scope="col" className={estilos.dir}>
                    {rotulosDoEstoque.faixa}
                  </th>
                  <th scope="col" className={estilos.dir}>
                    {rotulosDoEstoque.total}
                  </th>
                  <th scope="col" className={estilos.dir}>
                    {rotulosDoEstoque.reservado}
                  </th>
                  <th scope="col" className={estilos.dir}>
                    {rotulosDoEstoque.entregue}
                  </th>
                  <th scope="col" className={estilos.dir}>
                    {rotulosDoEstoque.disponivel}
                  </th>
                  <th scope="col">{rotulosDoEstoque.nivel}</th>
                  <th scope="col">{rotulosDoEstoque.no_site}</th>
                  {podeRepor || podeAjustar ? <th scope="col">{rotulosDoPainel.acoes}</th> : null}
                </tr>
              </thead>
              <tbody>
                {itens.map((item) => (
                  <tr key={item.premio_id}>
                    <td className={estilos.quebra}>
                      <b>{item.nome}</b>
                      <br />
                      <span className={estilos.suave}>{item.modelo}</span>
                    </td>
                    <td className={estilos.dir}>{numero(item.faixa_pontos)} pts</td>
                    <td className={estilos.dir}>{numero(item.estoque_total)}</td>
                    <td className={estilos.dir}>{numero(item.reservado)}</td>
                    <td className={estilos.dir}>{numero(item.entregue)}</td>
                    <td className={estilos.dir}>{numero(item.disponivel)}</td>
                    <td>
                      <span className={estilos.linha}>
                        <span
                          className={estilos.medidor}
                          role="img"
                          aria-label={`${String(item.pct_restante)}% restante`}
                        >
                          <span style={{ width: `${String(Math.min(100, Math.max(0, item.pct_restante)))}%` }} />
                        </span>
                        <span className={classes(estilos.status, ESTADO[item.estado])}>
                          {rotulosDoEstoque.estados[item.estado]}
                        </span>
                      </span>
                    </td>
                    <td>
                      <span className={classes(estilos.status, item.ativo ? estilos.statusOk : undefined)}>
                        {item.ativo ? rotulosDoEstoque.ativo : rotulosDoEstoque.inativo}
                      </span>
                    </td>
                    {podeRepor || podeAjustar ? (
                      <td>
                        <span className={estilos.linha}>
                          {podeRepor ? (
                            <Botao
                              pequeno
                              variante="contorno"
                              onClick={() => {
                                abrir('repor', item)
                              }}
                            >
                              {rotulosDoEstoque.repor}
                            </Botao>
                          ) : null}
                          {podeAjustar ? (
                            <Botao
                              pequeno
                              variante="texto"
                              onClick={() => {
                                abrir('ajustar', item)
                              }}
                            >
                              {rotulosDoEstoque.ajustar}
                            </Botao>
                          ) : null}
                        </span>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Folha
        aberta={folha !== null}
        titulo={
          folha === null
            ? ''
            : `${folha.tipo === 'repor' ? rotulosDoEstoque.repor : rotulosDoEstoque.ajustar} · ${folha.item.nome}`
        }
        aoFechar={() => {
          setFolha(null)
        }}
      >
        {folha === null ? null : (
          <form className={estilos.pilha} onSubmit={(e) => void enviar(e)} noValidate>
            {falha === null || falha.campos !== undefined ? null : <Alerta tipo="erro">{falha.mensagem}</Alerta>}
            {folha.tipo === 'repor' ? (
              <Campo
                rotulo={rotulosDoEstoque.quantidade}
                nome="quantidade"
                tipo="number"
                inputMode="numeric"
                min={1}
                max={REPOSICAO_MAXIMA}
                autoComplete="off"
                required
                dica={preencher(rotulosDoEstoque.dica_repor, { max: numero(REPOSICAO_MAXIMA) })}
                erro={erroDoCampo(falha, 'quantidade')}
              />
            ) : (
              <>
                <Campo
                  rotulo={rotulosDoEstoque.novo_total}
                  nome="estoque_total"
                  tipo="number"
                  inputMode="numeric"
                  min={0}
                  autoComplete="off"
                  required
                  defaultValue={folha.item.estoque_total}
                  dica={preencher(rotulosDoEstoque.dica_ajustar, { reservado: numero(folha.item.reservado) })}
                  erro={erroDoCampo(falha, 'estoque_total')}
                />
                <div className={estilos.campo}>
                  <label htmlFor="campo-motivo-ajuste">{rotulosDoEstoque.motivo}</label>
                  <select id="campo-motivo-ajuste" name="motivo" className={estilos.entrada} defaultValue="">
                    <option value="">{rotulosDoEstoque.sem_motivo}</option>
                    {MOTIVOS_DO_AJUSTE.map((m) => (
                      <option key={m} value={m}>
                        {rotulosDoEstoque.motivos[m]}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
            <Botao type="submit" carregando={enviando}>
              {rotulosDoPainel.confirmar}
            </Botao>
          </form>
        )}
      </Folha>
    </>
  )
}
