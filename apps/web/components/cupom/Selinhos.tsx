import estilos from './cupom.module.css'

const MAXIMO = 60

/** Mini-selos do sucesso (K14): um por ponto em análise (até 60), entrando em sequência; decorativo. */
export function Selinhos({ quantidade }: { readonly quantidade: number }) {
  const n = Math.max(0, Math.min(MAXIMO, Math.floor(quantidade)))
  return (
    <ul className={estilos.selinhos} aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <li key={i} style={{ animationDelay: `${String(i * 50)}ms` }} />
      ))}
    </ul>
  )
}
