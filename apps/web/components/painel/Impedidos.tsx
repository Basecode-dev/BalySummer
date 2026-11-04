'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { SubmitEvent } from 'react'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { Campo } from '@/components/ui/Campo'
import type { SaidaImpedidosListar } from '@baly/core/admin'
import { adicionarImpedido, removerImpedido } from '@/lib/acoes/impedidos'
import { dataHora } from '@/lib/equipe/datas'
import { preencher, rotulosDoPainel, rotulosDosImpedidos, textosDaModeracao } from '@/lib/mensagens'
import { useAvisos } from './Avisos'
import { Folha } from './Folha'
import estilos from './painel.module.css'
import { erroDoCampo, useAcao } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * CPFs impedidos (S-09, decisão 4; só o administrador). O CPF digitado fica só no formulário e é limpo depois do
 * envio; a lista mostra só o mascarado que o servidor devolve. Já existindo conta com o CPF, a tela avisa (o cadastro
 * não é apagado). Remover pede confirmação.
 */
type Item = SaidaImpedidosListar['itens'][number]

const MOTIVO_MAXIMO = 200

export function Impedidos({ itens }: { readonly itens: SaidaImpedidosListar['itens'] }) {
  const router = useRouter()
  const avisar = useAvisos()
  const executar = useAcao()
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)
  const [motivo, setMotivo] = useState('')
  const [jaCadastrado, setJaCadastrado] = useState(false)
  const [remover, setRemover] = useState<Item | null>(null)
  const [falhaRemover, setFalhaRemover] = useState<FalhaDaAcao | null>(null)

  async function adicionar(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    const formulario = evento.currentTarget
    const form = new FormData(formulario)
    setEnviando(true)
    setFalha(null)
    setJaCadastrado(false)
    const r = await executar(() => adicionarImpedido(form))
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      return
    }
    // O CPF completo sai do formulário assim que o servidor responde.
    formulario.reset()
    setMotivo('')
    setJaCadastrado(r.dados.ja_cadastrado)
    avisar(rotulosDosImpedidos.ok_adicionado)
    router.refresh()
  }

  async function confirmarRemocao() {
    if (remover === null) return
    setEnviando(true)
    setFalhaRemover(null)
    const id = remover.id
    const r = await executar(() => removerImpedido(id))
    setEnviando(false)
    if (!r.ok) {
      setFalhaRemover(r)
      if (r.erro === 'impedido_nao_encontrado') router.refresh()
      return
    }
    setRemover(null)
    avisar(rotulosDosImpedidos.ok_removido)
    router.refresh()
  }

  const erroMotivo = erroDoCampo(falha, 'motivo')

  return (
    <>
      <section className={estilos.cartao} aria-labelledby="titulo-adicionar">
        <h2 id="titulo-adicionar">{rotulosDosImpedidos.adicionar}</h2>
        {jaCadastrado ? <Alerta tipo="atencao">{rotulosDosImpedidos.ok_ja_cadastrado}</Alerta> : null}
        <form className={estilos.pilha} onSubmit={(e) => void adicionar(e)} noValidate>
          {falha === null || falha.campos !== undefined ? null : <Alerta tipo="erro">{falha.mensagem}</Alerta>}
          <Campo
            rotulo={rotulosDosImpedidos.cpf}
            nome="cpf"
            autoComplete="off"
            inputMode="numeric"
            maxLength={14}
            placeholder="000.000.000-00"
            required
            erro={erroDoCampo(falha, 'cpf')}
          />
          <div className={estilos.campo}>
            <label htmlFor="campo-motivo-impedido">{rotulosDosImpedidos.motivo}</label>
            <p id="campo-motivo-impedido-dica" className={estilos.mini}>
              {textosDaModeracao.aviso_motivo}
            </p>
            <textarea
              id="campo-motivo-impedido"
              name="motivo"
              className={estilos.entrada}
              minLength={10}
              maxLength={MOTIVO_MAXIMO}
              required
              value={motivo}
              onChange={(e) => {
                setMotivo(e.target.value)
              }}
              aria-invalid={erroMotivo === null ? undefined : true}
              aria-describedby={
                erroMotivo === null
                  ? 'campo-motivo-impedido-dica'
                  : 'campo-motivo-impedido-dica campo-motivo-impedido-erro'
              }
            />
            <span className={estilos.contagem}>
              {motivo.trim().length}/{MOTIVO_MAXIMO}
            </span>
            {erroMotivo === null ? null : (
              <p id="campo-motivo-impedido-erro" className={estilos.erroDoCampo}>
                {erroMotivo}
              </p>
            )}
          </div>
          <div>
            <Botao type="submit" carregando={enviando}>
              {rotulosDosImpedidos.adicionar}
            </Botao>
          </div>
        </form>
      </section>

      <section className={estilos.cartao}>
        {itens.length === 0 ? (
          <p className={estilos.vazio}>{rotulosDosImpedidos.vazio}</p>
        ) : (
          <div className={estilos.rolagem}>
            <table className={estilos.tabela}>
              <thead>
                <tr>
                  <th scope="col">{rotulosDosImpedidos.cpf}</th>
                  <th scope="col">{rotulosDosImpedidos.motivo_coluna}</th>
                  <th scope="col">{rotulosDosImpedidos.criado_em}</th>
                  <th scope="col">{rotulosDosImpedidos.criado_por}</th>
                  <th scope="col">{rotulosDoPainel.acoes}</th>
                </tr>
              </thead>
              <tbody>
                {itens.map((item) => (
                  <tr key={item.id}>
                    <td className={estilos.mono}>{item.cpf}</td>
                    <td className={estilos.quebra}>{item.motivo ?? rotulosDosImpedidos.origens[item.origem]}</td>
                    <td>{dataHora(item.criado_em)}</td>
                    <td>{item.criado_por ?? rotulosDosImpedidos.sem_autor}</td>
                    <td>
                      <Botao
                        pequeno
                        variante="texto"
                        onClick={() => {
                          setFalhaRemover(null)
                          setRemover(item)
                        }}
                      >
                        {rotulosDosImpedidos.remover}
                      </Botao>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Folha
        aberta={remover !== null}
        titulo={`${rotulosDosImpedidos.remover} ${remover?.cpf ?? ''}`}
        aoFechar={() => {
          setRemover(null)
        }}
      >
        {remover === null ? null : (
          <div className={estilos.pilha}>
            <p>{preencher(rotulosDosImpedidos.confirmar_remover, { cpf: remover.cpf })}</p>
            {falhaRemover === null ? null : <Alerta tipo="erro">{falhaRemover.mensagem}</Alerta>}
            <Botao variante="destaque" carregando={enviando} onClick={() => void confirmarRemocao()}>
              {rotulosDosImpedidos.remover}
            </Botao>
          </div>
        )}
      </Folha>
    </>
  )
}
