/**
 * As classes do front do colega pelo nome original (`'cta-svg cta-svg--nav'`), lidas de um CSS Module: a marcação
 * portada fica com as mesmas classes do HTML dele, e o CSS Module só lhes dá o escopo. Nome que não existe no módulo
 * some (o teste `classesDoColega.test.ts` confere que todo nome usado existe no CSS).
 */
export function classesDo(modulo: Readonly<Record<string, string>>): (lista: string) => string {
  return (lista) =>
    lista
      .split(' ')
      .map((nome) => (nome === '' ? '' : (modulo[nome] ?? '')))
      .filter((classe) => classe !== '')
      .join(' ')
}
