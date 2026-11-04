import Link from 'next/link'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Carregando } from './Carregando.tsx'
import { classes } from './classes.ts'
import estilos from './ui.module.css'

/**
 * Botões (do `.botao` do colega). `destaque` usa o laranja de ação (#b84f00, AA com branco), nunca o #ec6807 da
 * campanha. Alvo de toque de 44 px em todas as variantes. Sem `className` livre: a aparência vem das props.
 */
export type VarianteDoBotao = 'primaria' | 'destaque' | 'contorno' | 'texto'

interface PropsVisuais {
  readonly variante?: VarianteDoBotao
  readonly pequeno?: boolean
  /** Largura toda (formulários no celular). */
  readonly bloco?: boolean
}

function classesDoBotao({ variante = 'primaria', pequeno = false, bloco = false }: PropsVisuais): string {
  return classes(
    estilos.botao,
    variante === 'destaque' && estilos.destaque,
    variante === 'contorno' && estilos.contorno,
    variante === 'texto' && estilos.texto,
    pequeno && estilos.pequeno,
    bloco && estilos.bloco,
  )
}

export interface PropsBotao extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'>, PropsVisuais {
  /** Ação pendente: desabilita (evita duplo envio) e mostra o indicador. */
  readonly carregando?: boolean
}

/** `type="button"` por padrão: só envia o formulário quem pede `type="submit"`. */
export function Botao({
  variante,
  pequeno,
  bloco,
  carregando = false,
  type = 'button',
  disabled,
  children,
  ...resto
}: PropsBotao) {
  return (
    <button
      {...resto}
      type={type}
      className={classesDoBotao({
        ...(variante === undefined ? {} : { variante }),
        pequeno: pequeno === true,
        bloco: bloco === true,
      })}
      disabled={disabled === true || carregando}
      aria-busy={carregando ? true : undefined}
    >
      {carregando ? <Carregando /> : null}
      {children}
    </button>
  )
}

export interface PropsLinkBotao extends PropsVisuais {
  /** Só rota interna, fixa no código (nada de URL vinda do usuário). */
  readonly href: `/${string}`
  readonly children: ReactNode
  /** `false` em links do painel que abrem leitura auditada (o prefetch registraria uma leitura que não houve). */
  readonly prefetch?: boolean
}

export function LinkBotao({ href, children, prefetch, variante, pequeno, bloco }: PropsLinkBotao) {
  return (
    <Link
      href={href}
      className={classesDoBotao({
        ...(variante === undefined ? {} : { variante }),
        pequeno: pequeno === true,
        bloco: bloco === true,
      })}
      {...(prefetch === undefined ? {} : { prefetch })}
    >
      {children}
    </Link>
  )
}
