/**
 * As classes do front do colega pelo nome original (`'botao botao--destaque botao--peq'`), lidas de um CSS Module: a
 * marcação portada fica com as mesmas classes do HTML dele, e o CSS Module só lhes dá o escopo. Nome que não existe
 * no módulo some; o teste `colega.test.ts` confere que todo nome usado nas telas existe no CSS.
 */
export function classesDo(
  modulo: Readonly<Record<string, string>>,
): (...listas: (string | false | null | undefined)[]) => string {
  return (...listas) =>
    listas
      .filter((lista): lista is string => typeof lista === 'string' && lista !== '')
      .flatMap((lista) => lista.split(' '))
      .map((nome) => (nome === '' ? '' : (modulo[nome] ?? '')))
      .filter((classe) => classe !== '')
      .join(' ')
}
