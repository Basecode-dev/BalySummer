import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { diaMesAno } from '@/components/app/datas'
import { CuponsDaPessoa } from '@/components/painel/participantes/CuponsDaPessoa'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { lerParticipante } from '@/lib/dados/equipe'
import { SELO_DA_CONTA } from '@/lib/equipe/participantes'
import { preencher, rotulosDaPlanilha as R, textosDaModeracao } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'Participante' }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * S-24: a pessoa da planilha (o cabeçalho como na lista: nome, CPF mascarado, UF, situação, cadastro e cupons) e a
 * tabela dos cupons dela, do mais novo. Leitura auditada (`participante_consultado`, em toda página): os links para cá
 * usam `prefetch={false}`. Id fora do formato não chega ao serviço; a conta ligada a quem consulta não abre (conflito
 * de interesse, com alerta à gestão).
 */
export default async function Participante({ params }: { readonly params: Promise<{ id: string }> }) {
  const id = (await params).id.toLowerCase()
  if (!UUID.test(id)) notFound()
  const r = await lerParticipante(id)

  const voltar = (
    <span className={px('rotulo')}>
      <Link href="/admin/participantes">{R.rotulo}</Link>
    </span>
  )

  if (!r.ok) {
    return (
      <>
        <div className={px('cabeca')}>
          <div>
            {voltar}
            <h1>{R.titulo}</h1>
          </div>
        </div>
        <Aviso tipo="erro">
          {r.erro === 'conflito_interesse' ? R.erro_conflito_pessoa : r.mensagem}{' '}
          <Link href="/admin/participantes">{R.voltar}</Link>
        </Aviso>
      </>
    )
  }

  const p = r.dados.participante
  return (
    <>
      <div className={px('cabeca')}>
        <div>
          {voltar}
          <h1>{p.nome === '' ? R.sem_nome : p.nome}</h1>
        </div>
        <span className={px('status', SELO_DA_CONTA[p.situacao])}>{textosDaModeracao.situacao[p.situacao]}</span>
      </div>
      <section className={px('cartao')}>
        <dl className={px('dados')}>
          <dt>{R.cpf}</dt>
          <dd className={px('mono')}>{p.cpf}</dd>
          <dt>{R.uf}</dt>
          <dd>{p.uf === null ? R.sem_uf : preencher(R.uf_pelo_ddd, { uf: p.uf })}</dd>
          <dt>{R.cadastro}</dt>
          <dd>{diaMesAno(p.cadastro_em)}</dd>
          <dt>{R.cupons}</dt>
          <dd>{p.cupons === 1 ? R.um_cupom : preencher(R.n_cupons, { n: p.cupons })}</dd>
        </dl>
      </section>
      <CuponsDaPessoa id={p.id} inicial={r.dados.cupons} />
      <p className={px('mini suave')}>{R.so_mascarado}</p>
    </>
  )
}
