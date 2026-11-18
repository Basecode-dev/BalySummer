import type { CSSProperties, Ref } from 'react'
import type { CampoAlteravel } from '@baly/core/conta'
import { preencher, rotulosDoParticipante as r } from '@/lib/mensagens'
import { cx } from './colega.ts'
import { Icone } from './Icone.tsx'

/**
 * S-11 (P-304): o que o Perfil diz depois de salvar os dados ou o endereço. A correção vale também para os brindes
 * ainda em conferência (`solicitado`); os que já estão com a logística (`aprovado` em diante) não mudam, e o aviso
 * orienta falar com o atendimento. S-12 (regulamento vs3): com o endereço e o celular no perfil, os brindes que os
 * aguardavam são liberados para o envio, e a primeira frase diz quantos. Nenhum valor de campo entra aqui: só **o que**
 * mudou e as contagens que o serviço devolve. As funções são puras (servem ao teste); o componente só desenha a lista.
 */

export interface AvisoDoPerfil {
  readonly texto: string
  /** Orientação para falar com o atendimento (o brinde já está com a logística). */
  readonly alerta: boolean
}

export interface ContagensDosBrindes {
  /** S-12: brindes que aguardavam endereço e celular e foram liberados para o envio agora. */
  readonly brindes_liberados: number
  /** Brindes em conferência (`solicitado`) que receberam o dado novo. */
  readonly brindes_atualizados: number
  /** Brindes já com a logística (`aprovado`, `separado`, `enviado`): seguem com o dado de antes. */
  readonly brindes_com_a_logistica: number
}

export interface DadosSalvos extends ContagensDosBrindes {
  /** Só **quais** campos mudaram (`conta.alterarDados`); vazio: nada foi gravado. */
  readonly alterados: readonly CampoAlteravel[]
}

function contagem(n: number, um: string, varios: string): string {
  return n === 1 ? um : preencher(varios, { n })
}

/** A primeira frase: "salvo" sozinho ou, com brindes liberados, "salvo. N brindes liberados para envio." */
function salvo(liberados: number, textos: { readonly ok: string; readonly um: string; readonly varios: string }) {
  return { texto: liberados > 0 ? contagem(liberados, textos.um, textos.varios) : textos.ok, alerta: false }
}

function dosBrindes(
  c: ContagensDosBrindes,
  textos: { readonly um: string; readonly varios: string; readonly umLog: string; readonly variosLog: string },
  comLogistica: boolean,
): AvisoDoPerfil[] {
  const avisos: AvisoDoPerfil[] = []
  if (c.brindes_atualizados > 0) {
    avisos.push({ texto: contagem(c.brindes_atualizados, textos.um, textos.varios), alerta: false })
  }
  if (comLogistica && c.brindes_com_a_logistica > 0) {
    avisos.push({ texto: contagem(c.brindes_com_a_logistica, textos.umLog, textos.variosLog), alerta: true })
  }
  return avisos
}

/**
 * Depois de "Editar meus dados". Os brindes só recebem o celular (o nome a logística lê do perfil, na hora); por
 * isso a orientação sobre os que já estão com a logística só aparece quando o celular mudou.
 */
export function avisosDosDados(d: DadosSalvos): readonly AvisoDoPerfil[] {
  if (d.alterados.length === 0) return [{ texto: r.dados_nada_mudou, alerta: false }]
  return [
    salvo(d.brindes_liberados, { ok: r.dados_ok, um: r.dados_ok_brinde, varios: r.dados_ok_brindes }),
    ...dosBrindes(
      d,
      {
        um: r.dados_brinde_atualizado,
        varios: r.dados_brindes_atualizados,
        umLog: r.dados_brinde_logistica,
        variosLog: r.dados_brindes_logistica,
      },
      d.alterados.includes('celular'),
    ),
  ]
}

/** Depois de salvar o endereço do perfil. */
export function avisosDoEndereco(c: ContagensDosBrindes): readonly AvisoDoPerfil[] {
  return [
    salvo(c.brindes_liberados, { ok: r.endereco_ok, um: r.endereco_ok_brinde, varios: r.endereco_ok_brindes }),
    ...dosBrindes(
      c,
      {
        um: r.endereco_brinde_atualizado,
        varios: r.endereco_brindes_atualizados,
        umLog: r.endereco_brinde_logistica,
        variosLog: r.endereco_brindes_logistica,
      },
      true,
    ),
  ]
}

function inteiroDe(dados: object, campo: string): number {
  const valor: unknown = Reflect.get(dados, campo)
  return typeof valor === 'number' && Number.isSafeInteger(valor) && valor > 0 ? valor : 0
}

/** As contagens da resposta do endereço, sem confiar no tipo (campo que falta ou fora do formato conta 0). */
export function contagensDoEndereco(dados: object): ContagensDosBrindes {
  return {
    brindes_liberados: inteiroDe(dados, 'brindes_liberados'),
    brindes_atualizados: inteiroDe(dados, 'brindes_atualizados'),
    brindes_com_a_logistica: inteiroDe(dados, 'brindes_com_a_logistica'),
  }
}

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

/**
 * Os avisos com as classes do colega (`aviso--ok`; a orientação em `aviso--alerta`), numa região `role="status"`.
 * Focável (`tabIndex={-1}`): quem a mostra põe o foco nela depois que a janela fecha, porque a região nasce já com o
 * texto e o leitor de tela poderia não anunciá-la.
 */
export function AvisosDoPerfil({
  avisos,
  ref,
}: {
  readonly avisos: readonly AvisoDoPerfil[]
  readonly ref?: Ref<HTMLDivElement>
}) {
  return (
    <div ref={ref} className={cx('pilha')} style={g('8px')} role="status" tabIndex={-1}>
      {avisos.map((aviso) => (
        <div key={aviso.texto} className={cx('aviso', aviso.alerta ? 'aviso--alerta' : 'aviso--ok')}>
          <Icone nome={aviso.alerta ? 'alerta' : 'check'} />
          <div>{aviso.texto}</div>
        </div>
      ))}
    </div>
  )
}
