import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import type { ReactNode } from 'react'
import { BotaoSair } from '@/components/app/BotaoSair'
import { NavegacaoAbas, NavegacaoTopo } from '@/components/app/Navegacao'
import { Sino } from '@/components/app/Sino'
import { ProvedorDeToast } from '@/components/app/Toast'
import estilos from '@/components/app/app.module.css'
import { Alerta } from '@/components/ui/Alerta'
import { LinkBotao } from '@/components/ui/Botao'
import { lerRegras, lerResumo } from '@/lib/dados/participante'
import { rotulosDoParticipante as r } from '@/lib/mensagens'
import { urlDeAtendimento } from '@/lib/validacao/url'

export const metadata: Metadata = { robots: { index: false, follow: false } }

/**
 * Moldura de `/app` (A1): dinâmica (cookie `HttpOnly` do participante, CSP com nonce da borda). `conta.resumo` dá o
 * primeiro nome, as iniciais, o contador do sino e os termos pendentes; sessão recusada → `/entrar` (`exigirSessao`).
 * Outro erro do resumo não derruba a área: a moldura aparece sem o nome e a página mostra o próprio erro. O rodapé
 * mostra "Atendimento" só quando o `regras` traz o canal (brindes_especificacao; leitura pública, a mesma do site).
 */
export default async function LayoutDoParticipante({ children }: { readonly children: ReactNode }) {
  await connection()
  const [resumo, regras] = await Promise.all([lerResumo(), lerRegras()])
  const dados = resumo.ok ? resumo.dados : null
  // brindes_especificacao: o canal de atendimento definido pelo administrador (https:// ou mailto:); sem ele, nada.
  const atendimento = urlDeAtendimento(regras.ok ? regras.dados.suporte_url : null)

  return (
    <ProvedorDeToast>
      <div className={estilos.corpo}>
        <header className={estilos.topo}>
          <div className={estilos.topoFaixa} />
          <div className={estilos.topoDentro}>
            <Link className={estilos.marca} href="/app">
              <img src="/img/selo-mini.webp" width={112} height={110} alt="" />
              <span>
                Energia Boa
                <span className={estilos.marcaSub}>{r.area}</span>
              </span>
            </Link>
            <NavegacaoTopo />
            <div className={estilos.lado}>
              <span className={estilos.ctaTopo}>
                <LinkBotao href="/app/cupom" variante="destaque" pequeno>
                  {r.enviar_nota}
                </LinkBotao>
              </span>
              <Sino naoLidas={dados?.nao_lidas ?? 0} />
              {dados === null ? null : (
                <Link className={estilos.avatar} href="/app/perfil" aria-label={r.meu_perfil}>
                  {dados.iniciais}
                </Link>
              )}
              <BotaoSair />
            </div>
          </div>
        </header>

        <main id="conteudo" className={estilos.principal}>
          {dados?.termos_pendentes === true ? (
            <Alerta tipo="atencao">
              {r.termos_pendentes} <Link href="/app/termos">{r.termos_pendentes_link}</Link>
            </Alerta>
          ) : null}
          {children}
        </main>

        <footer className={estilos.rodape}>
          <div className={estilos.rodapeDentro}>
            <span>{r.rodape}</span>
            <a href="/regulamento">{r.regulamento}</a>
            {atendimento === null ? null : (
              <a href={atendimento} rel="noopener noreferrer">
                {r.atendimento}
              </a>
            )}
          </div>
        </footer>
        <NavegacaoAbas />
      </div>
    </ProvedorDeToast>
  )
}
