import { relogio } from './relogio.ts'

/**
 * S-30 (P-382): o aviso do limite com quanto falta, no formato do bloqueio do login ("Tente de novo em 14:32."; com as
 * horas no limite do dia). Os segundos vêm da tela (`useSegundosAte`), que também segura o botão e tira o aviso quando
 * a espera acaba. Num `span`, como no `FormEntrar`: o aviso é flexível, e sem ele cada pedaço vira um item separado.
 */
export function TextoComEspera({ texto, segundos }: { readonly texto: string; readonly segundos: number }) {
  return (
    <span>
      {texto} Tente de novo em <b>{relogio(segundos)}</b>.
    </span>
  )
}
