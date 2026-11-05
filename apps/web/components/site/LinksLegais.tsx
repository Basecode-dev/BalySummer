import { urlDeAtendimento, urlHttps } from '@/lib/validacao/url'

/**
 * Canal de atendimento (cláusula 12.7) e política de privacidade: **só aparecem quando houver o dado** (P-172,
 * pendente com a Baly). Nada inventado: sem URL vinda do servidor (`https://` ou, no atendimento, `mailto:`; definida
 * pelo administrador no painel), o item não é mostrado.
 */
export interface PropsLinksLegais {
  /** `regras.suporte_url` (nulo enquanto a Baly não informar o canal). */
  readonly suporteUrl: string | null
  /** Endereço da política de privacidade (ainda sem fonte: P-172). */
  readonly privacidadeUrl: string | null
  readonly classeDoLink?: string
}

export function LinksLegais({ suporteUrl, privacidadeUrl, classeDoLink }: PropsLinksLegais) {
  const suporte = urlDeAtendimento(suporteUrl)
  const privacidade = urlHttps(privacidadeUrl)
  return (
    <>
      {privacidade === null ? null : (
        <a className={classeDoLink} href={privacidade} rel="noopener noreferrer">
          Política de privacidade
        </a>
      )}
      {suporte === null ? null : (
        <a className={classeDoLink} href={suporte} rel="noopener noreferrer">
          Atendimento
        </a>
      )}
    </>
  )
}
