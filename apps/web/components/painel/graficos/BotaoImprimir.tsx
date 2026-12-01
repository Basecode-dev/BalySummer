'use client'

import { px } from '@/components/painel/colega'
import { gx } from './classes.ts'

/**
 * S-28: imprime (ou salva em PDF) só a seção `alvo`. Uma cópia dela vai direto para o `<body>`, dentro da `.raiz` do
 * painel (as cores e as fontes), e o `<body>` ganha a marca que, no papel, esconde todo o resto (`graficos.module.css`).
 * Depois da impressão, a cópia e a marca saem. O Ctrl+P, sem o botão, imprime a página inteira, como antes.
 */
export function imprimirSecao(doc: Document, janela: Window, alvo: string): void {
  const secao = doc.getElementById(alvo)
  if (secao === null) return
  const classeDaCopia = gx('copia')
  // Uma cópia que sobrou (navegador que não avisou o fim da impressão) não sai duas vezes no papel.
  for (const velha of Array.from(doc.body.children)) {
    if (velha.classList.contains(classeDaCopia)) velha.remove()
  }
  const copia = doc.createElement('div')
  copia.className = `${px('raiz')} ${classeDaCopia}`
  // A cópia de um elemento é um elemento; sem ids, para não repetir os da página enquanto ela existe.
  const clone = secao.cloneNode(true) as HTMLElement
  clone.removeAttribute('id')
  for (const comId of Array.from(clone.querySelectorAll('[id]'))) comId.removeAttribute('id')
  copia.append(clone)
  doc.body.append(copia)
  const marca = gx('imprimindo')
  doc.body.classList.add(marca)
  const limpar = () => {
    copia.remove()
    doc.body.classList.remove(marca)
    janela.removeEventListener('afterprint', limpar)
  }
  janela.addEventListener('afterprint', limpar)
  janela.print()
}

export function BotaoImprimir({ alvo }: { readonly alvo: string }) {
  return (
    <button
      className={`${px('botao botao--contorno')} ${gx('sem-impressao')}`}
      type="button"
      onClick={() => {
        imprimirSecao(document, window, alvo)
      }}
    >
      Imprimir ou salvar em PDF
    </button>
  )
}
