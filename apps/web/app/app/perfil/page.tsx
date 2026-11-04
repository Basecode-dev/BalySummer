import type { Metadata } from 'next'
import { connection } from 'next/server'
import { BotaoSair } from '@/components/app/BotaoSair'
import { EnderecoEntrega } from '@/components/app/EnderecoEntrega'
import { Marketing } from '@/components/app/Marketing'
import { PedidosLgpd } from '@/components/app/PedidosLgpd'
import estilos from '@/components/app/app.module.css'
import { Alerta } from '@/components/ui/Alerta'
import { classes } from '@/components/ui/classes'
import { formatarDia } from '@/lib/cupom/formatos'
import { linkDoSuporte } from '@/lib/cupom/suporte'
import { lerEndereco, lerPerfil, lerRegras } from '@/lib/dados/participante'
import { rotulosDoParticipante as r } from '@/lib/mensagens'
import { lerNonce } from '@/lib/servicos'

export const metadata: Metadata = { title: 'Perfil' }

/**
 * Perfil (F1 a F4, F6, E4; S-09): os dados chegam **mascarados** do servidor (CPF e celular); endereço de entrega dos
 * brindes (resumo mascarado; trocar com senha e Turnstile); marketing opcional; pedidos LGPD só registrados, com o
 * prazo. `conta.perfil` ∥ `conta.endereco` ∥ `regras` ∥ nonce.
 */
export default async function Perfil() {
  await connection()
  const [perfil, endereco, regras, nonce] = await Promise.all([lerPerfil(), lerEndereco(), lerRegras(), lerNonce()])
  if (!perfil.ok) return <Alerta tipo="erro">{perfil.mensagem}</Alerta>
  const p = perfil.dados
  const suporte = linkDoSuporte(regras.ok ? regras.dados.suporte_url : null)

  return (
    <>
      <div className={estilos.cabeca}>
        <div>
          <span className={estilos.rotulo}>{r.perfil_rotulo}</span>
          <h1>{p.nome}</h1>
        </div>
        {p.email_confirmado ? (
          <span className={classes(estilos.status, estilos.statusOk)}>{r.conta_verificada}</span>
        ) : null}
      </div>

      <div className={estilos.colunas}>
        <div className={estilos.pilha}>
          <section className={estilos.cartao} aria-labelledby="dados-titulo">
            <h2 id="dados-titulo">{r.meus_dados}</h2>
            <dl className={estilos.dados}>
              <dt>{r.dado_nome}</dt>
              <dd>{p.nome}</dd>
              <dt>{r.dado_cpf}</dt>
              <dd className={estilos.mono}>{p.cpf}</dd>
              <dt>{r.dado_nascimento}</dt>
              <dd>{formatarDia(p.nascimento)}</dd>
              <dt>{r.dado_email}</dt>
              <dd>{p.email}</dd>
              <dt>{r.dado_celular}</dt>
              <dd className={estilos.mono}>{p.celular ?? r.nao_informado}</dd>
            </dl>
            <p className={classes(estilos.mini, estilos.suave)}>{r.dados_mascarados}</p>
          </section>

          {endereco.ok ? (
            <EnderecoEntrega
              cadastrado={endereco.dados.cadastrado}
              resumo={endereco.dados.resumo}
              atualizadoEm={endereco.dados.atualizado_em}
              nonce={nonce}
            />
          ) : (
            <Alerta tipo="erro">{endereco.mensagem}</Alerta>
          )}

          <section className={classes(estilos.cartao, estilos.linha, estilos.entre)} aria-labelledby="novidades-titulo">
            <div>
              <h2 id="novidades-titulo">{r.novidades}</h2>
              <p className={classes(estilos.peq, estilos.suave)}>{r.novidades_dica}</p>
            </div>
            <Marketing ligado={p.marketing} />
          </section>
        </div>

        <div className={estilos.pilha}>
          <PedidosLgpd pedidos={p.pedidos_lgpd} />
          {suporte === null ? null : (
            <section
              className={classes(estilos.cartao, estilos.linha, estilos.entre)}
              aria-labelledby="atendimento-titulo"
            >
              <div>
                <h2 id="atendimento-titulo">{r.atendimento}</h2>
                <p className={classes(estilos.peq, estilos.suave)}>{r.atendimento_dica}</p>
              </div>
              <a href={suporte} target="_blank" rel="noopener noreferrer">
                {r.falar_suporte}
              </a>
            </section>
          )}
          <BotaoSair rotulo={r.sair_conta} variante="contorno" bloco />
        </div>
      </div>
    </>
  )
}
