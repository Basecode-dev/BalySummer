'use client'

import { useState } from 'react'
import type { StatusDoResgate } from '@baly/core/resgate/esquemas'
import { baixarPlanilha } from '@/lib/acoes/logistica'
import { useAvisos } from './Avisos'
import { px } from './colega.ts'
import { useAcao } from './useAcao'

/**
 * S-19 (P-341, 26/11): "Baixar planilha" na tela de Entregas, só para a logística. O servidor monta o CSV (até 5.000; 5
 * por hora; alerta à gestão) e o navegador o salva direto, sem passar por link nem guardar o arquivo no servidor. S-32
 * (P-397, 29/12): vem a situação do filtro da tela (sem ela, todas), com o rastreio; a busca por protocolo não muda a
 * planilha. Sem brinde na situação, não baixa nada.
 */
export function BaixarPlanilha({ status }: { readonly status: StatusDoResgate | undefined }) {
  const executar = useAcao()
  const avisar = useAvisos()
  const [enviando, setEnviando] = useState(false)

  async function baixar() {
    setEnviando(true)
    const r = await executar(() => baixarPlanilha(status))
    setEnviando(false)
    if (!r.ok) {
      avisar(r.mensagem, { erro: true })
      return
    }
    const { csv, linhas, cortado, arquivo } = r.dados
    if (linhas === 0) {
      avisar('Nenhum brinde nesta situação: a planilha não foi gerada.')
      return
    }
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = arquivo
    document.body.append(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    avisar(textoDoDownload(linhas, cortado, status))
  }

  return (
    <button
      className={px('botao botao--contorno')}
      type="button"
      disabled={enviando}
      title="Os brindes da situação escolhida no filtro, com o rastreio. CPF, celular e endereço só nos que faltam enviar."
      onClick={() => void baixar()}
    >
      {enviando ? 'Gerando a planilha…' : 'Baixar planilha (CSV)'}
    </button>
  )
}

/** O aviso depois de baixar: quantos brindes, se cortou e o cuidado com o arquivo (tem dado pessoal). */
export function textoDoDownload(linhas: number, cortado: boolean, status: StatusDoResgate | undefined): string {
  const quantos = `Planilha com ${linhas.toLocaleString('pt-BR')} ${linhas === 1 ? 'brinde' : 'brindes'} baixada.`
  const corte = cortado ? ` ${textoDoCorte(status)}` : ''
  return `${quantos}${corte} Ela tem dados pessoais: use só para a entrega e apague o arquivo depois de usar.`
}

/** O que ficou de fora com mais de 5.000, pela ordem do banco (os a enviar primeiro, depois os envios mais recentes). */
function textoDoCorte(status: StatusDoResgate | undefined): string {
  if (status === undefined) {
    return 'Só 5.000 cabem: primeiro os que faltam enviar, depois os envios mais recentes. Para ver os outros, filtre por situação.'
  }
  return status === 'aprovado' || status === 'separado'
    ? 'Só os 5.000 de prazo mais perto: envie estes e baixe de novo.'
    : 'Só os 5.000 mais recentes.'
}
