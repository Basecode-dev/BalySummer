import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import type { ReactNode } from 'react'
import { cx } from '@/components/app/colega'
import { DocumentoDaArea } from '@/components/app/DocumentoDaArea'
import { Icone } from '@/components/app/Icone'
import { NavegacaoAbas, NavegacaoTopo } from '@/components/app/Navegacao'
import { Sino } from '@/components/app/Sino'
import { ProvedorDeToast } from '@/components/app/Toast'
import { acumuladoNaCartela } from '@/lib/cartela/faixas'
import { lerRegras, lerResumo } from '@/lib/dados/participante'
import { urlDeAtendimento } from '@/lib/validacao/url'

export const metadata: Metadata = {
  title: { default: 'Minha cartela', template: '%s · Vai e Volta Baly' },
  robots: { index: false, follow: false },
}

/**
 * Moldura de `/app` (A1), portada 1:1 do front do colega (`app.html`: topo, abas do celular e rodapé). Dinâmica
 * (cookie `HttpOnly` do participante, CSP com nonce da borda). `conta.resumo` dá as iniciais, o saldo do topo, o
 * contador do sino e os termos pendentes; sessão recusada → `/entrar` (`exigirSessao`). Outro erro do resumo não
 * derruba a área: a moldura aparece sem esses dados e a página mostra o próprio erro. "Suporte" só aparece com o canal
 * de atendimento do `regras` (https:// ou mailto:).
 */
export default async function LayoutDoParticipante({ children }: { readonly children: ReactNode }) {
  await connection()
  const [resumo, regras] = await Promise.all([lerResumo(), lerRegras()])
  const dados = resumo.ok ? resumo.dados : null
  const suporte = urlDeAtendimento(regras.ok ? regras.dados.suporte_url : null)
  const pontos =
    dados === null ? null : acumuladoNaCartela(dados.disponivel, regras.ok ? regras.dados.max_pontos_cpf : undefined)

  return (
    <div className={cx('raiz')}>
      <DocumentoDaArea />
      <ProvedorDeToast>
        <header className={cx('topo')}>
          <div className={cx('topo__faixa')} />
          <div className={cx('topo__in')}>
            <Link className={cx('topo__marca')} href="/app">
              <img src="/img/selo-mini.webp" width={112} height={110} alt="" />
              <span>
                Vai e Volta<small>Área do participante</small>
              </span>
            </Link>
            <NavegacaoTopo />
            <div className={cx('topo__lado')}>
              <Link className={cx('botao botao--destaque botao--peq')} href="/app/cupom">
                <Icone nome="mais" />
                Cadastrar cupom
              </Link>
              {dados === null || pontos === null ? null : (
                <div className={cx('saldo')}>
                  <b className={cx('num')}>{pontos} pts</b>
                  {dados.em_analise > 0 ? <small>+{dados.em_analise} em análise</small> : null}
                </div>
              )}
              <Sino naoLidas={dados?.nao_lidas ?? 0} />
              {dados === null ? null : (
                <Link className={cx('avatar')} href="/app/perfil" aria-label="Meu perfil">
                  {dados.iniciais}
                </Link>
              )}
            </div>
          </div>
        </header>
        <main className={cx('conteudo')} id="conteudo">
          {dados?.termos_pendentes === true ? (
            <div className={cx('aviso aviso--alerta')} role="status">
              <Icone nome="alerta" />
              <div>
                Atualizamos o regulamento. Para continuar participando,{' '}
                <Link href="/app/termos">leia e aceite a nova versão</Link>.
              </div>
            </div>
          ) : null}
          {children}
        </main>
        <footer className={cx('rodape-app')}>
          <div>
            <span>
              Vai de Baly, Energia Boa Sempre Volta · Bebidas Grassi do Brasil Ltda. · CNPJ 01.731.172/0001-06
            </span>
            <nav>
              <a href="/regulamento">Regulamento</a>
              <a href="/regulamento#privacidade">Privacidade</a>
              {suporte === null ? null : (
                <a href={suporte} rel="noopener noreferrer">
                  Suporte
                </a>
              )}
            </nav>
          </div>
        </footer>
        <NavegacaoAbas />
      </ProvedorDeToast>
    </div>
  )
}
