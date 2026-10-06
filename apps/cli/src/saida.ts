/**
 * Único ponto de escrita da CLI no terminal. Concentrar a saída aqui é o que permite garantir que nenhum comando
 * imprime segredo, CPF completo, URL assinada ou caminho de foto (plano §4.3).
 */

export function escrever(texto: string): void {
  process.stdout.write(`${texto}\n`)
}

export function escreverErro(texto: string): void {
  process.stderr.write(`${texto}\n`)
}

export function escreverJson(valor: unknown): void {
  escrever(JSON.stringify(valor, null, 2))
}

/** Erro causado por uso incorreto da CLI (comando ou opção inexistente). A mensagem é segura para exibir. */
export class ErroDeUso extends Error {
  constructor(mensagem: string) {
    super(mensagem)
    this.name = 'ErroDeUso'
  }
}
