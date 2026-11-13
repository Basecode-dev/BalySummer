'use client'

import Link from 'next/link'
import { useState } from 'react'
import { cx } from '@/components/app/colega'
import { EnderecoDoPerfil } from '@/components/app/EnderecoDoPerfil'
import { Icone } from '@/components/app/Icone'
import { JanelaEndereco } from '@/components/app/JanelaEndereco'
import type { RecompensaDaJanela } from '@/components/app/JanelaEndereco'
import { esperaConfirmacao, imagemDaFaixa, progressoAteAFaixa, seloDaRecompensa } from '@/lib/cartela/recompensas'
import { rotulosDoParticipante as r } from '@/lib/mensagens'

/**
 * A grade de recompensas do `app-premios.html` do colega (S-09: brindes automáticos por faixa, sem débito): cada faixa
 * com a foto, os pontos, o selo do estado, o nome e o que vem; bloqueada, a barra e "Faltam N pontos"; desbloqueada e
 * esperando o endereço, "Confirmar entrega" (a janela do endereço); com o endereço, "Acompanhar entrega". S-11: no
 * topo, o endereço do perfil com "Alterar endereço" (a mesma linha do Perfil; a troca vale também para os brindes
 * ainda em conferência). Se a leitura do endereço falhou, como no Perfil: só a mensagem, sem botão (falha não é
 * "nenhum endereço cadastrado").
 */

export interface FaixaDaGrade {
  readonly chave: string
  /** Nulo enquanto nenhuma faixa está ativa no banco (as 8 do regulamento, só com os pontos). */
  readonly nome: string | null
  readonly faixa_pontos: number
  readonly descricao: string | null
  readonly imagem_url: string | null
  readonly atingida: boolean
  /** `id`: a concessão, para confirmar o resgate (nulo enquanto a `cartela` não o trouxer). */
  readonly brinde: {
    readonly id: number | null
    readonly protocolo: string
    readonly status: string
    /** auditoria_resgates: o que o auditor pediu para corrigir (só no brinde devolvido). */
    readonly correcao?: string | null
  } | null
}

export function Recompensas({
  faixas,
  pontos,
  enderecoCadastrado,
  falhaDoEndereco,
  nonce,
}: {
  readonly faixas: readonly FaixaDaGrade[]
  readonly pontos: number
  /** O resumo mascarado do endereço do perfil, para já vir escolhido na confirmação. */
  readonly enderecoCadastrado: string | null
  /** A mensagem quando a leitura do endereço falhou (nulo se leu, com ou sem endereço). */
  readonly falhaDoEndereco: string | null
  readonly nonce: string | undefined
}) {
  const [escolhida, setEscolhida] = useState<RecompensaDaJanela | null>(null)
  const [aberta, setAberta] = useState(false)

  return (
    <>
      {/* S-11: atalho para o endereço do perfil (com o resumo mascarado), sem passar pelo Perfil. */}
      <dl className={cx('dados')}>
        <dt>{r.endereco_titulo}</dt>
        <dd>{falhaDoEndereco ?? <EnderecoDoPerfil resumo={enderecoCadastrado} nonce={nonce} />}</dd>
      </dl>
      <div className={cx('premios')}>
        {faixas.map((f) => {
          const imagem = imagemDaFaixa(f.faixa_pontos, f.imagem_url)
          const selo = seloDaRecompensa(f.brinde?.status ?? null, f.atingida)
          const bloqueada = !f.atingida
          const faltam = Math.max(0, f.faixa_pontos - pontos)
          const progresso = progressoAteAFaixa(pontos, f.faixa_pontos)
          return (
            <article key={f.chave} className={cx('cartao premio', bloqueada && 'premio--bloqueado')}>
              <div className={cx('premio__foto')}>
                {imagem === null ? null : <img src={imagem} alt="" decoding="async" referrerPolicy="no-referrer" />}
              </div>
              <div className={cx('premio__corpo')}>
                <div className={cx('linha entre')}>
                  <span className={cx('premio__pts num')}>{f.faixa_pontos} pts</span>
                  <span className={cx('status', selo.classe)}>{selo.rotulo}</span>
                </div>
                <div>
                  <h3>{f.nome ?? `Faixa de ${String(f.faixa_pontos)} pontos`}</h3>
                  {f.descricao === null ? null : <p className={cx('peq suave')}>{f.descricao}</p>}
                </div>
                {bloqueada ? (
                  <>
                    <div
                      className={cx('barra')}
                      role="progressbar"
                      aria-valuenow={progresso}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <span style={{ width: `${String(progresso)}%` }} />
                    </div>
                    <p className={cx('peq')}>
                      <b>
                        Faltam {faltam} {faltam === 1 ? 'ponto' : 'pontos'}
                      </b>
                    </p>
                  </>
                ) : esperaConfirmacao(f.brinde?.status) ? (
                  <>
                    {(f.brinde?.correcao ?? null) === null ? null : (
                      <div className={cx('aviso aviso--alerta')} role="status">
                        <Icone nome="alerta" />
                        <div>
                          <b>Precisamos de uma correção:</b> {f.brinde?.correcao}
                        </div>
                      </div>
                    )}
                    <button
                      className={cx('botao botao--destaque botao--bloco')}
                      type="button"
                      onClick={() => {
                        setEscolhida({
                          nome: f.nome ?? `Faixa de ${String(f.faixa_pontos)} pontos`,
                          faixa: f.faixa_pontos,
                          descricao: f.descricao,
                          imagem,
                          protocolo: f.brinde?.protocolo ?? null,
                          id: f.brinde?.id ?? null,
                        })
                        setAberta(true)
                      }}
                    >
                      Confirmar entrega
                    </button>
                  </>
                ) : f.brinde === null ? null : (
                  <Link className={cx('botao botao--contorno botao--bloco')} href="/app/historico#recompensas">
                    Acompanhar entrega
                  </Link>
                )}
              </div>
            </article>
          )
        })}
      </div>
      <JanelaEndereco
        aberta={aberta}
        aoFechar={() => {
          setAberta(false)
        }}
        recompensa={escolhida}
        enderecoCadastrado={enderecoCadastrado}
        nonce={nonce}
      />
    </>
  )
}
