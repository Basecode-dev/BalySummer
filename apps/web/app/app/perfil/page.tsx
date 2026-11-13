import type { CSSProperties } from 'react'
import type { Metadata } from 'next'
import { connection } from 'next/server'
import { BotaoSair } from '@/components/app/BotaoSair'
import { cx } from '@/components/app/colega'
import { DadosDoPerfil } from '@/components/app/DadosDoPerfil'
import { dataDoDia } from '@/components/app/datas'
import { EnderecoDoPerfil } from '@/components/app/EnderecoDoPerfil'
import { Icone } from '@/components/app/Icone'
import { Marketing } from '@/components/app/Marketing'
import { lerEndereco, lerPerfil, lerRegras } from '@/lib/dados/participante'
import { lerNonce } from '@/lib/servicos'
import { urlDeAtendimento } from '@/lib/validacao/url'

export const metadata: Metadata = { title: 'Perfil' }

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

/**
 * Perfil (F1, F2, F6, E4; S-09), portado do `app-perfil.html` do colega. Os dados chegam **mascarados** do servidor
 * (CPF, celular e o resumo do endereço); "Alterar endereço" abre a janela do endereço (senha e Turnstile). S-11
 * (P-304): "Editar meus dados" abre a janela de nome, nascimento e celular (senha e Turnstile `perfil`), com o nome e o
 * nascimento que a página já mostra; o CPF continua só pelo atendimento. "Atendimento" só aparece com o canal
 * configurado. "Seus dados (LGPD)" (F3, F4) saiu daqui em 08/11, por decisão do responsável: fica no regulamento,
 * depois da política de privacidade (`PedidosLgpdDoSite`). `conta.perfil` ∥ `conta.endereco` ∥ `regras` ∥ nonce.
 */
export default async function Perfil() {
  await connection()
  const [perfil, endereco, regras, nonce] = await Promise.all([lerPerfil(), lerEndereco(), lerRegras(), lerNonce()])
  if (!perfil.ok) {
    return (
      <div className={cx('aviso aviso--erro')} role="status">
        <Icone nome="alerta" />
        <div>{perfil.mensagem}</div>
      </div>
    )
  }
  const p = perfil.dados
  const suporte = urlDeAtendimento(regras.ok ? regras.dados.suporte_url : null)

  return (
    <>
      <div className={cx('cabeca')}>
        <div>
          <span className={cx('rotulo')}>Perfil</span>
          <h1>{p.nome}</h1>
        </div>
        {p.email_confirmado ? <span className={cx('status status--ok')}>Conta verificada</span> : null}
      </div>
      <div className={cx('colunas')}>
        <div className={cx('pilha')} style={g('20px')}>
          <section className={cx('cartao pilha')} style={g('14px')}>
            <h2>Meus dados</h2>
            <dl className={cx('dados')}>
              <dt>Nome</dt>
              <dd>{p.nome}</dd>
              <dt>CPF</dt>
              <dd className={cx('mono')}>{p.cpf}</dd>
              <dt>Nascimento</dt>
              <dd>{dataDoDia(p.nascimento)}</dd>
              <dt>E-mail</dt>
              <dd>{p.email}</dd>
              <dt>Celular</dt>
              <dd className={cx('mono')}>{p.celular ?? '—'}</dd>
              <dt>Endereço</dt>
              <dd>
                {endereco.ok ? (
                  <EnderecoDoPerfil resumo={endereco.dados.cadastrado ? endereco.dados.resumo : null} nonce={nonce} />
                ) : (
                  endereco.mensagem
                )}
              </dd>
            </dl>
            <p className={cx('mini suave')}>
              Mantenha seus dados atualizados para receber as recompensas. Para corrigir o CPF, fale com o atendimento.
            </p>
            <DadosDoPerfil nome={p.nome} nascimento={p.nascimento} nonce={nonce} />
          </section>
          <section className={cx('cartao linha entre')} style={{ ...g('16px'), flexWrap: 'nowrap' }}>
            <div>
              <h2>Novidades da Baly</h2>
              <p className={cx('peq suave')}>
                Receber ofertas e novidades por e-mail. Opcional, não interfere na sua participação.
              </p>
            </div>
            <Marketing ligado={p.marketing} />
          </section>
        </div>
        <div className={cx('pilha')} style={g('20px')}>
          {suporte === null ? null : (
            <section className={cx('cartao linha entre')} style={g('16px')}>
              <div>
                <h2>Atendimento</h2>
                <p className={cx('peq suave')}>
                  Dúvidas sobre cadastro, pontos, cupons e entregas. Tenha o protocolo em mãos e nunca envie sua senha.
                </p>
              </div>
              <a className={cx('botao botao--contorno botao--peq')} href={suporte} rel="noopener noreferrer">
                <Icone nome="conversa" />
                Falar com a Baly
              </a>
            </section>
          )}
          <BotaoSair />
        </div>
      </div>
    </>
  )
}
