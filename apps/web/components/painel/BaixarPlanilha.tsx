'use client'

import { useState } from 'react'
import { baixarPlanilha } from '@/lib/acoes/logistica'
import { useAvisos } from './Avisos'
import { px } from './colega.ts'
import { useAcao } from './useAcao'

/**
 * S-19 (P-341, 26/11): "Baixar planilha" na tela de Entregas, só para a logística. O servidor monta o CSV dos brindes
 * que faltam enviar (endereço conferido e separados, do prazo mais perto ao mais longe, até 5.000; 5 por hora; alerta
 * à gestão) e o navegador o salva direto, sem passar por link nem guardar o arquivo no servidor. Sem brinde a enviar,
 * não baixa nada.
 */
export function BaixarPlanilha() {
  const executar = useAcao()
  const avisar = useAvisos()
  const [enviando, setEnviando] = useState(false)

  async function baixar() {
    setEnviando(true)
    const r = await executar(() => baixarPlanilha())
    setEnviando(false)
    if (!r.ok) {
      avisar(r.mensagem, { erro: true })
      return
    }
    const { csv, linhas, cortado, arquivo } = r.dados
    if (linhas === 0) {
      avisar('Nenhum brinde a enviar agora: a planilha não foi gerada.')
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
    avisar(textoDoDownload(linhas, cortado))
  }

  return (
    <button
      className={px('botao botao--contorno')}
      type="button"
      disabled={enviando}
      title="Os brindes com endereço conferido e os separados, com nome, e-mail, celular e endereço (sem CPF)."
      onClick={() => void baixar()}
    >
      {enviando ? 'Gerando a planilha…' : 'Baixar planilha (CSV)'}
    </button>
  )
}

/** O aviso depois de baixar: quantos brindes, se cortou e o cuidado com o arquivo (tem dado pessoal). */
export function textoDoDownload(linhas: number, cortado: boolean): string {
  const quantos = `Planilha com ${linhas.toLocaleString('pt-BR')} ${linhas === 1 ? 'brinde' : 'brindes'} baixada.`
  const corte = cortado ? ' Só os 5.000 de prazo mais perto: envie estes e baixe de novo.' : ''
  return `${quantos}${corte} Ela tem dados pessoais: use só para a entrega e apague o arquivo depois do envio.`
}
