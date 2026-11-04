import { preencher, rotulosDoParticipante as r } from '@/lib/mensagens'
import estilos from './cupom.module.css'

/** Barra dos 4 passos do cupom: o atual com `aria-current="step"`, os anteriores marcados como feitos. */
export function Passos({ atual }: { readonly atual: number }) {
  return (
    <ol className={estilos.passos} aria-label={preencher(r.passo_aria, { n: Math.min(atual, 4) })}>
      {r.passos.map((nome, i) => {
        const numero = i + 1
        return (
          <li
            key={nome}
            aria-current={numero === atual ? 'step' : undefined}
            {...(numero < atual ? { 'data-feito': '' } : {})}
          >
            <span>
              {numero}. {nome}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
