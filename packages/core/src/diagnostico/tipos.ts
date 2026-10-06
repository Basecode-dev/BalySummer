export type EstadoVerificacao = 'ok' | 'falha' | 'aviso'

export type GrupoVerificacao = 'Ferramentas' | 'Arquivo .env.local' | 'Supabase' | 'Claude Code'

export interface Verificacao {
  readonly id: string
  readonly grupo: GrupoVerificacao
  readonly titulo: string
  readonly estado: EstadoVerificacao
  /** Explicação curta do que foi encontrado ou do que fazer. Nunca contém segredo. */
  readonly detalhe?: string
}

export interface ResultadoDiagnostico {
  /** Verdadeiro quando nenhuma verificação falhou (avisos não reprovam). */
  readonly ok: boolean
  readonly verificacoes: readonly Verificacao[]
}
