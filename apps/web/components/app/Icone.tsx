/**
 * Ícones de traço da área do participante (os do front do colega, redesenhados em JSX: nada de SVG inline por
 * `dangerouslySetInnerHTML`). Sempre decorativos (`aria-hidden`): o texto ao lado diz o que é.
 */
export type NomeDoIcone =
  | 'inicio'
  | 'mais'
  | 'nota'
  | 'brinde'
  | 'historico'
  | 'perfil'
  | 'sino'
  | 'ok'
  | 'alerta'
  | 'fechar'
  | 'camera'
  | 'galeria'
  | 'teclado'
  | 'conta'

const TRACOS: Readonly<Record<NomeDoIcone, readonly string[]>> = {
  inicio: [
    'M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
    'M7 9h2M11 9h2M15 9h2M7 13h2M11 13h2M15 13h2',
  ],
  mais: ['M12 5v14M5 12h14'],
  nota: ['M5 3h14v18l-2.5-1.5L14 21l-2-1.5L10 21l-2.5-1.5L5 21Z', 'M9 8h6M9 12h6'],
  brinde: [
    'M3 9.5A1.5 1.5 0 0 1 4.5 8h15A1.5 1.5 0 0 1 21 9.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 19.5Z',
    'M12 8v13M3 12h18M12 8c-2-4-6-4-6-1.5S9 8 12 8Zm0 0c2-4 6-4 6-1.5S15 8 12 8Z',
  ],
  historico: ['M3 12a9 9 0 1 0 3-6.7L3 8', 'M3 3v5h5M12 7v5l3 2'],
  perfil: ['M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z', 'M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6'],
  sino: ['M6 16V11a6 6 0 1 1 12 0v5l2 2H4Z', 'M10 20a2 2 0 0 0 4 0'],
  ok: ['m5 12.5 4.5 4.5L19 7.5'],
  alerta: ['M12 3 2 20h20Z', 'M12 10v4M12 17v.5'],
  fechar: ['M6 6l12 12M18 6 6 18'],
  camera: ['M4 7h3l2-3h6l2 3h3v13H4Z', 'M12 9a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z'],
  galeria: [
    'M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
    'M9 8a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z',
    'm21 16-5-5-8 9',
  ],
  teclado: [
    'M2 8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z',
    'M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10',
  ],
  conta: ['M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z', 'M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6'],
}

export function Icone({ nome }: { readonly nome: NomeDoIcone }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {TRACOS[nome].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  )
}
