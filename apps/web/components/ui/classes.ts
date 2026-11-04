/** Junta nomes de classe, ignorando os vazios (as classes de CSS Module podem vir `undefined` no tipo). */
export function classes(...lista: readonly (string | false | null | undefined)[]): string {
  return lista.filter((c): c is string => typeof c === 'string' && c !== '').join(' ')
}
