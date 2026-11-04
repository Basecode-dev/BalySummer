'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import type { ItemHistoricoCupom } from '@baly/core/leituras/esquemas'
import { Alerta } from '@/components/ui/Alerta'
import { Botao, LinkBotao } from '@/components/ui/Botao'
import { classes } from '@/components/ui/classes'
import { maisCuponsAcao } from '@/lib/acoes/cupom'
import { documentoDaChave, formatarChave } from '@/lib/cupom/chave'
import { ehErroDeSessao } from '@/lib/cupom/erros'
import { comPontoFinal, contagem, formatarData } from '@/lib/cupom/formatos'
import { preencher, rotulosDoParticipante as r } from '@/lib/mensagens'
import { Icone } from './Icone.tsx'
import estilos from './app.module.css'

/**
 * Minhas notas (H2, H3): cada nota com loja (ou CNPJ), emissão, status, pontos e itens; reprovada com o motivo e,
 * quando permitido, "Enviar nova foto" (o reenvio vai pelo **protocolo**, nunca pela chave). "Carregar mais" pelo cursor.
 */

export type NotaDaLista = ItemHistoricoCupom & { readonly rotulo: string }

const CLASSE_DO_STATUS: Readonly<Record<ItemHistoricoCupom['status'], string | undefined>> = {
  em_analise: estilos.statusAnalise,
  aprovado: estilos.statusOk,
  reprovado: estilos.statusErro,
  estornado: estilos.statusNeutro,
}

function Nota({ nota }: { readonly nota: NotaDaLista }) {
  const documento = documentoDaChave(nota.chave)
  return (
    <li className={estilos.cartao}>
      <details open={nota.status === 'reprovado'}>
        <summary className={classes(estilos.linha, estilos.entre)}>
          <span>
            <b>{nota.loja ?? nota.cnpj}</b> <span className={estilos.suave}>· {nota.uf}</span>
          </span>
          <span className={classes(estilos.status, CLASSE_DO_STATUS[nota.status])}>{nota.rotulo}</span>
        </summary>
        <div className={estilos.pilha}>
          <p className={classes(estilos.peq, estilos.suave)}>
            {preencher(r.historico_emissao, { mes: nota.emissao })} ·{' '}
            {preencher(r.historico_enviada, { data: formatarData(nota.enviado_em) })} ·{' '}
            {contagem(nota.qtd_total, r.historico_item, r.historico_itens)} ·{' '}
            <span className={estilos.mono}>{nota.protocolo}</span>
            {documento === null ? null : <> · {documento === 'nfe' ? 'NF-e' : 'NFC-e'}</>}
          </p>
          <p className={classes(estilos.pontos, nota.status === 'aprovado' && estilos.pontosMais)}>
            {nota.status === 'reprovado' || nota.status === 'estornado' ? '0' : `+${String(nota.pontos)}`} pts
          </p>
          {nota.status === 'em_analise' ? <p className={estilos.peq}>{r.historico_analise}</p> : null}
          {nota.status === 'aprovado' ? <p className={estilos.peq}>{r.historico_aprovado}</p> : null}
          {nota.status === 'reprovado' ? (
            <Alerta tipo="erro">
              {nota.motivo === null ? null : (
                <p>{preencher(r.historico_motivo, { motivo: comPontoFinal(nota.motivo) })}</p>
              )}
              {nota.pode_reenviar ? (
                <p>
                  <LinkBotao href={`/app/cupom/reenviar/${nota.protocolo}`} pequeno>
                    {r.historico_reenviar}
                  </LinkBotao>
                </p>
              ) : null}
            </Alerta>
          ) : null}
          <ul className={classes(estilos.lista, estilos.peq)}>
            {nota.itens.map((item) => (
              <li key={item.sku}>
                {item.qtd}× {item.nome} {item.embalagem}
                {nota.corrigido && item.qtd_aprovada !== null ? (
                  <span className={estilos.suave}>
                    {' '}
                    · {preencher(r.historico_aprovada_qtd, { n: item.qtd_aprovada })}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
          <p className={classes(estilos.mini, estilos.suave, estilos.mono)}>{formatarChave(nota.chave)}</p>
        </div>
      </details>
    </li>
  )
}

export function ListaDeNotas({
  iniciais,
  cursorInicial,
}: {
  readonly iniciais: readonly NotaDaLista[]
  readonly cursorInicial: string | null
}) {
  const router = useRouter()
  const [notas, setNotas] = useState(iniciais)
  const [cursor, setCursor] = useState(cursorInicial)
  const [erro, setErro] = useState<string | null>(null)
  const [pendente, iniciar] = useTransition()

  if (notas.length === 0) {
    return (
      <div className={classes(estilos.cartao, estilos.vazio)}>
        <Icone nome="nota" />
        <p>{r.historico_vazio}</p>
        <LinkBotao href="/app/cupom">{r.enviar_nota}</LinkBotao>
      </div>
    )
  }

  return (
    <div className={estilos.pilha}>
      <ul className={estilos.pilha}>
        {notas.map((n) => (
          <Nota key={n.id} nota={n} />
        ))}
      </ul>
      {erro === null ? null : <Alerta tipo="erro">{erro}</Alerta>}
      {cursor === null ? null : (
        <div>
          <Botao
            variante="contorno"
            carregando={pendente}
            onClick={() => {
              iniciar(async () => {
                const resposta = await maisCuponsAcao(cursor)
                if (!resposta.ok) {
                  if (ehErroDeSessao(resposta.erro)) router.replace('/entrar')
                  else setErro(resposta.mensagem)
                  return
                }
                setErro(null)
                setNotas((atuais) => [...atuais, ...resposta.dados.itens])
                setCursor(resposta.dados.proximo_cursor)
              })
            }}
          >
            {r.historico_mais}
          </Botao>
        </div>
      )}
    </div>
  )
}
