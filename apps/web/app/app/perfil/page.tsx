import type { Metadata } from 'next'
import { connection } from 'next/server'
import { BotaoSair } from '@/components/app/BotaoSair'
import { Marketing } from '@/components/app/Marketing'
import { PedidosLgpd } from '@/components/app/PedidosLgpd'
import estilos from '@/components/app/app.module.css'
import { Alerta } from '@/components/ui/Alerta'
import { classes } from '@/components/ui/classes'
import { formatarDia } from '@/lib/cupom/formatos'
import { linkDoSuporte } from '@/lib/cupom/suporte'
import { lerPerfil, lerRegras } from '@/lib/dados/participante'
import { rotulosDoParticipante as r } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'Perfil' }

/**
 * Perfil (F1 a F4, F6, E4): os dados chegam **mascarados** do servidor (CPF e celular); marketing opcional; pedidos
 * LGPD só registrados, com o prazo. O endereço de entrega entra na fase 2 (S-09, R2 item 3: `conta.endereco` e
 * `conta.definirEndereco` com senha e Turnstile), no lugar marcado abaixo.
 */
export default async function Perfil() {
  await connection()
  const [perfil, regras] = await Promise.all([lerPerfil(), lerRegras()])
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

          {/* Fase 2 (S-09, R2 item 3): endereço de entrega dos brindes (resumo mascarado + trocar com senha e Turnstile). */}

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
