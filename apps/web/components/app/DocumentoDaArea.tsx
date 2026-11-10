'use client'

import { useEffect } from 'react'
import { documentoNasceuFora } from '@/lib/navegacao/area'

/** Uma recarga por documento (o modo estrito do React roda o efeito duas vezes no desenvolvimento). */
let recarregando = false

/**
 * Rede de segurança da P-286: se a área do participante foi aberta por uma navegação interna a partir de outra rota
 * (o documento nasceu numa página pública, com a CSP dela, que bloqueia o envio da foto ao Storage), recarrega a página
 * uma vez, para valer a CSP do `/app`. O login, a confirmação do cadastro e o botão do topo já entram recarregando
 * (`lib/navegacao/area.ts`); isto cobre um caminho esquecido.
 *
 * Não entra em laço: depois da recarga, o documento nasce no `/app` e a conferência dá falso; se a sessão caiu, a borda
 * manda para `/entrar`, que não tem esta moldura. Nada vai ao armazenamento do navegador (o lint proíbe).
 */
export function DocumentoDaArea() {
  useEffect(() => {
    if (recarregando) return
    const [entrada] = performance.getEntriesByType('navigation')
    if (!documentoNasceuFora(entrada?.name)) return
    recarregando = true
    window.location.reload()
  }, [])
  return null
}
