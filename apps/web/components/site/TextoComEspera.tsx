import { useState } from 'react'
import { relogio } from './relogio.ts'

/**
 * S-30 (P-382): o aviso do limite com quanto falta, no formato do bloqueio do login ("Tente de novo em 14:32."; com as
 * horas no limite do dia). Os segundos vêm da tela (`useSegundosAte`), que também segura o botão e tira o aviso quando
 * a espera acaba. Num `span`, como no `FormEntrar`: o aviso é flexível, e sem ele cada pedaço vira um item separado.
 *
 * Leitor de tela: o aviso fica num `role="alert"`, que anuncia de novo a cada mudança, e a espera pode durar horas. A
 * contagem que se vê sai da árvore de acessibilidade (`aria-hidden`), e o leitor ouve uma vez a espera de quando o aviso
 * apareceu. A tela remonta o texto a cada espera nova (`key`).
 */
export function TextoComEspera({ texto, segundos }: { readonly texto: string; readonly segundos: number }) {
  const [anunciada] = useState(() => relogio(segundos))
  return (
    <span>
      {texto} Tente de novo em <b aria-hidden="true">{relogio(segundos)}</b>
      <span className="sr-only">{anunciada}</span>.
    </span>
  )
}
