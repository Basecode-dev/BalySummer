/**
 * Leitura do `FormData` nas Server Actions (regras das frentes: entrada montada **campo a campo**, nunca
 * `{ ...dados }` do cliente). Só texto: um arquivo enviado no lugar de um campo vira texto vazio, e o serviço recusa.
 */

/** O texto do campo como veio (sem `trim`: a senha vale como foi digitada), ou `''`. */
export function texto(form: FormData, nome: string): string {
  const valor = form.get(nome)
  return typeof valor === 'string' ? valor : ''
}

/** Caixa de marcar: `true` só com o valor que o navegador manda para a caixa marcada (`on`). */
export function marcado(form: FormData, nome: string): boolean {
  return form.get(nome) === 'on'
}

/** O campo oculto que o widget do Turnstile cria dentro do formulário. */
export const CAMPO_DO_TURNSTILE = 'cf-turnstile-response'
