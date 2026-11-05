import Link from 'next/link'
import { classes } from '@/components/ui/classes'
import { montarFaixas, proximaFaixa } from '@/lib/cartela/faixas'
import type { FaixaDoServidor } from '@/lib/cartela/faixas'
import { formatarData } from '@/lib/cupom/formatos'
import { preencher, rotulosDoParticipante as r } from '@/lib/mensagens'
import estilos from './app.module.css'

/** Status em que a postagem ainda está por vir (o prazo do regulamento 9.2 faz sentido mostrar). */
const ANTES_DA_POSTAGEM = new Set(['aguardando_endereco', 'solicitado', 'aprovado', 'separado'])

/**
 * As faixas de brindes (regulamento 8.2): cada faixa com "Faixa atingida" ou "Faltam N", pelo acumulado (até o teto).
 * Com a `cartela` da S-09, cada faixa traz o nome do brinde e, quando concedido, o estado do envio e o prazo de
 * postagem; com a especificação (brindes_especificacao), o que vem no brinde e a foto (bucket público, `alt` vazio: o
 * nome ao lado já diz o brinde). Sem nenhuma faixa ativa no banco, mostra as 8 faixas do regulamento, só com os pontos.
 */
export function Faixas({
  acumulado,
  faixas,
  comLinkParaBrindes = false,
}: {
  readonly acumulado: number
  readonly faixas?: readonly FaixaDoServidor[] | null
  readonly comLinkParaBrindes?: boolean
}) {
  const lista = montarFaixas(acumulado, faixas)
  const proxima = proximaFaixa(lista)
  return (
    <section className={estilos.cartao} aria-labelledby="faixas-titulo">
      <div className={classes(estilos.linha, estilos.entre)}>
        <h2 id="faixas-titulo">{r.faixas_titulo}</h2>
        <span className={classes(estilos.mini, estilos.suave)}>
          {proxima === null ? r.faixa_todas : preencher(r.faixa_proxima, { n: proxima.pontos })}
        </span>
      </div>
      <p className={classes(estilos.peq, estilos.suave)}>{r.faixas_dica}</p>
      <ol className={estilos.faixas}>
        {lista.map((f) => (
          <li key={f.chave} className={classes(estilos.faixa, f.atingida && estilos.faixaAtingida)}>
            <span className={estilos.faixaPontos}>{f.pontos}</span>
            <span>
              <b>{f.nome ?? preencher(r.faixa_pontos, { n: f.pontos })}</b>
              {f.nome === null ? null : (
                <span className={classes(estilos.mini, estilos.suave)}>
                  {' '}
                  · {preencher(r.faixa_pontos, { n: f.pontos })}
                </span>
              )}
              {f.descricao === null ? null : <span className={estilos.faixaDescricao}>{f.descricao}</span>}
              {f.imagem_url === null ? null : (
                <img
                  className={estilos.faixaFoto}
                  src={f.imagem_url}
                  width={56}
                  height={56}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                />
              )}
              {f.brinde === null ? null : (
                <span className={classes(estilos.bloco, estilos.mini)}>
                  {f.brinde.rotulo}
                  {f.brinde.prazo_postagem_ate !== null && ANTES_DA_POSTAGEM.has(f.brinde.status) ? (
                    <span className={estilos.suave}>
                      {' '}
                      · {preencher(r.brinde_prazo, { data: formatarData(f.brinde.prazo_postagem_ate) })}
                    </span>
                  ) : null}
                </span>
              )}
            </span>
            {f.atingida ? (
              <span className={classes(estilos.status, estilos.statusOk)}>{r.faixa_atingida}</span>
            ) : (
              <span className={classes(estilos.mini, estilos.suave)}>{preencher(r.faixa_faltam, { n: f.faltam })}</span>
            )}
          </li>
        ))}
      </ol>
      {comLinkParaBrindes ? (
        <Link className={estilos.peq} href="/app/brindes">
          {r.ver_brindes}
        </Link>
      ) : null}
    </section>
  )
}
