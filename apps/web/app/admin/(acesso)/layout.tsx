import { connection } from 'next/server'
import type { ReactNode } from 'react'
import { px } from '@/components/painel/colega'

/**
 * Moldura das telas de acesso da equipe (Q1 a Q4), portada 1:1 do `admin-entrar.html` do colega: a marca "Painel Vai
 * e Volta" e, embaixo, o cartão de cada tela. Dinâmicas (`connection()`): a CSP de `/admin` tem nonce, e página
 * estática não receberia o nonce nos scripts do Next. Nenhuma leitura de sessão aqui: estas rotas nunca redirecionam.
 */
export default async function LayoutDoAcesso({ children }: { readonly children: ReactNode }) {
  await connection()
  return (
    <div className={px('raiz')}>
      <main className={px('acesso-painel')} id="conteudo">
        <div className={px('acesso-painel__cartao')}>
          <a className={px('acesso-painel__marca')} href="/">
            <img src="/img/selo-mini.webp" width={112} height={110} alt="" />
            <span>
              Painel Vai e Volta<small>Acesso restrito à equipe Baly</small>
            </span>
          </a>
          {children}
        </div>
      </main>
    </div>
  )
}
