import { connection } from 'next/server'
import type { ReactNode } from 'react'
import { classes } from '@/components/ui/classes'
import estilos from '@/components/painel/painel.module.css'

/**
 * Moldura das telas de acesso da equipe (Q1 a Q4). Dinâmicas (`connection()`): a CSP de `/admin` tem nonce, e página
 * estática não receberia o nonce nos scripts do Next. Nenhuma leitura de sessão aqui: estas rotas nunca redirecionam.
 */
export default async function LayoutDoAcesso({ children }: { readonly children: ReactNode }) {
  await connection()
  return (
    <main id="conteudo" className={estilos.acesso}>
      <div className={classes(estilos.cartao, estilos.acessoCartao)}>
        <div className={estilos.marca}>
          <img src="/img/selo-mini.webp" width={112} height={110} alt="" />
          <span>
            Painel Vai de Baly<small>Equipe Baly</small>
          </span>
        </div>
        {children}
      </div>
    </main>
  )
}
