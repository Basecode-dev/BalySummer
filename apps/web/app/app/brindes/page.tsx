import type { Metadata } from 'next'
import { connection } from 'next/server'
import { cx } from '@/components/app/colega'
import { Icone } from '@/components/app/Icone'
import { Recompensas } from '@/components/premios/Recompensas'
import { acumuladoNaCartela, montarFaixas } from '@/lib/cartela/faixas'
import { lerCartela, lerEndereco } from '@/lib/dados/participante'
import { lerNonce } from '@/lib/servicos'

export const metadata: Metadata = { title: 'Recompensas' }

/**
 * O id da concessão, que a confirmação do resgate pede (regulamento vs1). A `cartela` o traz desde a migração
 * resgate_confirmado; num banco sem ela vem nulo e a janela responde que não há o que confirmar.
 */
function idDaConcessao(brinde: object): number | null {
  const id: unknown = Reflect.get(brinde, 'id')
  return typeof id === 'number' && Number.isInteger(id) && id > 0 ? id : null
}

/**
 * Recompensas (S-09), portada 1:1 do `app-premios.html` do colega: as faixas da `cartela` (brinde automático por
 * faixa, sem débito de pontos), com o estado do brinde de cada uma e a janela "Confirmar entrega" (o endereço, com a
 * senha e o Turnstile). A linha do tempo de cada brinde fica na aba "Recompensas" do Histórico.
 */
export default async function PaginaDasRecompensas() {
  await connection()
  const [cartela, endereco, nonce] = await Promise.all([lerCartela(), lerEndereco(), lerNonce()])
  if (!cartela.ok) {
    return (
      <div className={cx('aviso aviso--erro')} role="status">
        <Icone nome="alerta" />
        <div>{cartela.mensagem}</div>
      </div>
    )
  }
  const { acumulado, teto, em_analise: emAnalise, faixas } = cartela.dados
  const pontos = acumuladoNaCartela(acumulado, teto)

  return (
    <>
      <div className={cx('cabeca')}>
        <div>
          <span className={cx('rotulo')}>Recompensas</span>
          <h1>Você tem {pontos} pontos</h1>
        </div>
        {emAnalise > 0 ? <span className={cx('status status--analise')}>+{emAnalise} em análise</span> : null}
      </div>
      <p className={cx('suave')}>
        Cada faixa atingida libera uma recompensa, uma vez por CPF. Os pontos não são descontados e as faixas são
        cumulativas: chegando a 200 pontos, você recebe as 8 recompensas.
      </p>
      <Recompensas
        faixas={montarFaixas(pontos, faixas).map((f) => ({
          chave: f.chave,
          nome: f.nome,
          faixa_pontos: f.pontos,
          descricao: f.descricao,
          imagem_url: f.imagem_url,
          atingida: f.atingida,
          brinde:
            f.brinde === null
              ? null
              : { id: idDaConcessao(f.brinde), protocolo: f.brinde.protocolo, status: f.brinde.status },
        }))}
        pontos={pontos}
        enderecoCadastrado={endereco.ok && endereco.dados.cadastrado ? endereco.dados.resumo : null}
        falhaDoEndereco={endereco.ok ? null : endereco.mensagem}
        nonce={nonce}
      />
      <p className={cx('mini suave')}>
        Imagens ilustrativas. Se uma recompensa esgotar, a Baly pode substituí-la por produtos Baly ou outra recompensa
        da campanha de valor equivalente, com aviso prévio.
      </p>
    </>
  )
}
