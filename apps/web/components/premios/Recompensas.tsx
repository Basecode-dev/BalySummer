import Link from 'next/link'
import { cx } from '@/components/app/colega'
import { EnderecoDoPerfil } from '@/components/app/EnderecoDoPerfil'
import { Icone } from '@/components/app/Icone'
import {
  aguardaEnderecoECelular,
  imagemDaFaixa,
  pedeCorrecao,
  progressoAteAFaixa,
  seloDaRecompensa,
} from '@/lib/cartela/recompensas'
import { rotulosDoParticipante as r } from '@/lib/mensagens'

/**
 * A grade de recompensas do `app-premios.html` do colega (S-09: brindes automáticos por faixa, sem débito): cada faixa
 * com a foto, os pontos, o selo do estado, o nome e o que vem; bloqueada, a barra e "Faltam N pontos". S-12
 * (regulamento vs3, 17/11): sem "Confirmar entrega". O brinde que aguarda o endereço e o celular mostra o que falta e o
 * atalho "Completar o perfil" (onde ficam "Editar meus dados" e "Alterar endereço"); com os dois, ele segue sozinho, e
 * os outros estados mostram o andamento com "Acompanhar entrega". O devolvido pelo auditor (aguardando, com o texto
 * do que corrigir) é "Correção pedida": o texto do auditor, a dica de corrigir no Perfil e salvar, e "Corrigir no
 * Perfil" (a pessoa pode já ter o endereço e o celular). S-11: no topo, o endereço do perfil com "Alterar
 * endereço" (a mesma linha do Perfil; a troca vale também para os brindes ainda em conferência). Se a leitura do
 * endereço falhou, como no Perfil: só a mensagem, sem botão (falha não é "nenhum endereço cadastrado").
 */

export interface FaixaDaGrade {
  readonly chave: string
  /** Nulo enquanto nenhuma faixa está ativa no banco (as 8 do regulamento, só com os pontos). */
  readonly nome: string | null
  readonly faixa_pontos: number
  readonly descricao: string | null
  readonly imagem_url: string | null
  readonly atingida: boolean
  readonly brinde: {
    readonly protocolo: string
    readonly status: string
    /** auditoria_resgates: o que o auditor pediu para corrigir no Perfil (só no brinde devolvido). */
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
  /** O resumo mascarado do endereço do perfil (o atalho "Alterar endereço" do topo). */
  readonly enderecoCadastrado: string | null
  /** A mensagem quando a leitura do endereço falhou (nulo se leu, com ou sem endereço). */
  readonly falhaDoEndereco: string | null
  readonly nonce: string | undefined
}) {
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
          const correcao = f.brinde?.correcao ?? null
          const selo = seloDaRecompensa(f.brinde?.status ?? null, f.atingida, correcao)
          const corrigir = pedeCorrecao(f.brinde?.status, correcao)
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
                  {/* S-12: "Aguardando endereço e celular" é mais largo que o card; o selo quebra a linha em vez de
                      esticar o card (o `.status` do colega é `nowrap`). Os selos curtos ficam numa linha só. */}
                  <span className={cx('status', selo.classe)} style={{ whiteSpace: 'normal' }}>
                    {selo.rotulo}
                  </span>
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
                ) : corrigir ? (
                  <>
                    <div className={cx('aviso aviso--alerta')} role="status">
                      <Icone nome="alerta" />
                      <div>
                        <b>{r.brinde_correcao_titulo}</b> {correcao}
                      </div>
                    </div>
                    <p className={cx('peq')}>{r.brinde_correcao_dica}</p>
                    <Link className={cx('botao botao--destaque botao--bloco')} href="/app/perfil">
                      {r.brinde_corrigir_perfil}
                    </Link>
                  </>
                ) : aguardaEnderecoECelular(f.brinde?.status) ? (
                  <>
                    <p className={cx('peq')}>{r.brinde_aguardando_dica}</p>
                    <Link className={cx('botao botao--destaque botao--bloco')} href="/app/perfil">
                      {r.brinde_completar_perfil}
                    </Link>
                  </>
                ) : f.brinde === null ? null : (
                  <>
                    {f.brinde.status === 'nao_entregue' ? (
                      <p className={cx('peq suave')}>{r.brinde_nao_entregue_dica}</p>
                    ) : null}
                    <Link className={cx('botao botao--contorno botao--bloco')} href="/app/historico#recompensas">
                      Acompanhar entrega
                    </Link>
                  </>
                )}
              </div>
            </article>
          )
        })}
      </div>
    </>
  )
}
