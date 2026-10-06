export interface ContextoDoComando {
  /** Pasta raiz do repositório. */
  readonly raiz: string
  /** Argumentos que sobraram depois do nome do comando. */
  readonly args: readonly string[]
}

export interface Comando {
  /** Forma de uso mostrada na ajuda, sem o `pnpm cli` na frente. */
  readonly uso: string
  readonly resumo: string
  /** Devolve o código de saída do processo: 0 = sucesso. */
  executar(contexto: ContextoDoComando): Promise<number>
}
