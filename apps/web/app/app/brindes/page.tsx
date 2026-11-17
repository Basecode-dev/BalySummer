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
 * Recompensas (S-09), portada 1:1 do `app-premios.html` do colega: as faixas da `cartela` (brinde automático por
 * faixa, sem débito de pontos), com o estado do brinde de cada uma. S-12 (regulamento vs3): sem "Confirmar entrega"; o
 * brinde que aguarda o endereço e o celular leva ao Perfil (com o que o auditor pediu para corrigir, se devolveu). A
 * linha do tempo de cada brinde fica na aba "Recompensas" do Histórico.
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
              : { protocolo: f.brinde.protocolo, status: f.brinde.status, correcao: f.brinde.correcao ?? null },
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
