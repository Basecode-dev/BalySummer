/**
 * Leitura defensiva do que uma Server Action recebe (o cliente é hostil): cada campo é lido e convertido aqui, um a
 * um, e só então vai para a entrada do serviço (nunca `{ ...dadosDoCliente }`). O serviço valida de novo com Zod.
 */

/** Texto até `maximo` caracteres; outro tipo vira vazio (o serviço responde `entrada_invalida`). */
export function texto(valor: unknown, maximo: number): string {
  return typeof valor === 'string' ? valor.slice(0, maximo) : ''
}

/** Texto do `FormData` (campo ausente ou arquivo → vazio). */
export function textoDoForm(form: FormData, campo: string, maximo: number): string {
  return texto(form.get(campo), maximo)
}

/** Inteiro seguro ou `null`. */
export function inteiro(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isSafeInteger(valor) ? valor : null
}

/** Lista de textos (ex.: os `foto_id`), com no máximo `quantos` itens de até `maximo` caracteres. */
export function textos(valor: unknown, quantos: number, maximo: number): string[] {
  if (!Array.isArray(valor)) return []
  return valor.slice(0, quantos).map((v) => texto(v, maximo))
}

/** Os itens do cupom, campo a campo: `{ sku, qtd }`, no máximo `quantos`. */
export function itensDoCliente(valor: unknown, quantos: number): { sku: string; qtd: number }[] {
  if (!Array.isArray(valor)) return []
  return valor.slice(0, quantos).map((item: unknown) => {
    if (typeof item !== 'object' || item === null) return { sku: '', qtd: 0 }
    return { sku: texto(Reflect.get(item, 'sku'), 40), qtd: inteiro(Reflect.get(item, 'qtd')) ?? 0 }
  })
}

/** Campo de um objeto vindo do cliente, sem confiar no tipo. */
export function campo(objeto: unknown, nome: string): unknown {
  return typeof objeto === 'object' && objeto !== null ? Reflect.get(objeto, nome) : undefined
}
