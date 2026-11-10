'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import { acessoRelativo } from '@/components/app/datas'
import { Icone } from '@/components/app/Icone'
import { convidar, definirPapel, reenviarConvite } from '@/lib/acoes/equipe'
import { rotuloDoPapel } from '@/lib/equipe/auditoria'
import { Aviso } from './Aviso.tsx'
import { useAvisos } from './Avisos'
import { Campo } from './Campo.tsx'
import { px } from './colega.ts'
import { Folha } from './Folha'
import { erroDoCampo, useAcao } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * A equipe do `admin-usuarios.html` do colega (X1 a X3; só a gestão): a tabela (nome, e-mail, papel, autenticador e
 * último acesso), "Convidar pessoa" (nome, e-mail, CPF e papel; o código vai por e-mail), "Reenviar convite" (só de
 * quem ainda não entrou; 10/11) e "Papéis" (as opções dele;
 * uma pessoa tem **um** papel por vez, então marcar um desmarca os outros; ninguém muda o próprio papel, o banco
 * confere). Quem barra tudo é o serviço.
 */
export interface PessoaDaEquipe {
  readonly usuario_id: string
  readonly nome: string
  readonly email: string
  readonly papeis: readonly string[]
  readonly situacao: 'convidado' | 'ativo' | 'revogado'
  readonly mfa_ativo: boolean
  readonly ultimo_acesso_em: string | null
}

const PAPEIS = [
  { valor: 'auditor', rotulo: 'Auditor', dica: 'Modera cupons' },
  { valor: 'logistica', rotulo: 'Logística', dica: 'Cuida das entregas e do estoque' },
  { valor: 'gestao', rotulo: 'Gestão', dica: 'Acesso completo e alertas' },
  { valor: 'leitura', rotulo: 'Leitura', dica: 'Só visualiza dashboard e auditoria' },
] as const

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

export function Equipe({
  itens,
  proximos,
}: {
  readonly itens: readonly PessoaDaEquipe[]
  readonly proximos: string | null
}) {
  const router = useRouter()
  const avisar = useAvisos()
  const executar = useAcao()
  const [convidando, setConvidando] = useState(false)
  const [pessoa, setPessoa] = useState<PessoaDaEquipe | null>(null)
  const [escolhido, setEscolhido] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)
  const [reenviando, setReenviando] = useState<string | null>(null)

  async function enviarConvite(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    const formulario = evento.currentTarget
    const form = new FormData(formulario)
    setEnviando(true)
    setFalha(null)
    const r = await executar(() => convidar(form))
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      return
    }
    formulario.reset()
    setConvidando(false)
    avisar('Convite enviado. Vale por 24 horas.')
    router.refresh()
  }

  async function reenviar(id: string) {
    setReenviando(id)
    const r = await executar(() => reenviarConvite(id))
    setReenviando(null)
    if (!r.ok) {
      avisar(r.mensagem, { erro: true })
      return
    }
    avisar('Convite reenviado. Vale por 24 horas.')
    router.refresh()
  }

  async function salvarPapel(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (pessoa === null) return
    const atual = pessoa.papeis[0] ?? null
    if (escolhido === atual) {
      setPessoa(null)
      return
    }
    setEnviando(true)
    setFalha(null)
    const id = pessoa.usuario_id
    const r =
      escolhido === null
        ? await executar(() => definirPapel(id, atual, 'tirar'))
        : await executar(() => definirPapel(id, escolhido, 'dar'))
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      return
    }
    setPessoa(null)
    avisar('Papéis atualizados.')
    router.refresh()
  }

  return (
    <>
      <div className={px('cabeca')}>
        <div>
          <span className={px('rotulo')}>Sistema</span>
          <h1>Equipe</h1>
        </div>
        <div className={px('linha')}>
          <button
            className={px('botao botao--peq')}
            type="button"
            onClick={() => {
              setFalha(null)
              setConvidando(true)
            }}
          >
            <Icone nome="mais" />
            Convidar pessoa
          </button>
        </div>
      </div>
      <div className={px('cartao tabela-cartao')}>
        <div className={px('rolagem')}>
          <table className={px('tabela')}>
            <thead>
              <tr>
                <th>Nome</th>
                <th>E-mail</th>
                <th>Papéis</th>
                <th>Autenticador</th>
                <th>Último acesso</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {itens.map((p) => (
                <tr key={p.usuario_id}>
                  <td>
                    <b>{p.nome === '' ? '—' : p.nome}</b>
                  </td>
                  <td>{p.email}</td>
                  <td>{p.papeis.length === 0 ? '—' : p.papeis.map(rotuloDoPapel).join(', ')}</td>
                  <td>
                    {p.mfa_ativo ? (
                      <span className={px('status status--ok')}>Ativo</span>
                    ) : (
                      <span className={px('status status--analise')}>Pendente</span>
                    )}
                  </td>
                  <td className={px('peq suave')}>
                    {p.ultimo_acesso_em !== null
                      ? acessoRelativo(p.ultimo_acesso_em)
                      : p.situacao === 'convidado'
                        ? 'convite enviado'
                        : p.situacao === 'revogado'
                          ? 'revogado'
                          : '—'}
                  </td>
                  <td className={px('dir')}>
                    <div className={px('linha')} style={{ ...g('8px'), justifyContent: 'flex-end' }}>
                      {p.situacao === 'convidado' ? (
                        <button
                          className={px('botao botao--contorno botao--peq')}
                          type="button"
                          disabled={reenviando !== null}
                          onClick={() => void reenviar(p.usuario_id)}
                        >
                          {reenviando === p.usuario_id ? 'Reenviando…' : 'Reenviar convite'}
                        </button>
                      ) : null}
                      <button
                        className={px('botao botao--contorno botao--peq')}
                        type="button"
                        onClick={() => {
                          setFalha(null)
                          setEscolhido(p.papeis[0] ?? null)
                          setPessoa(p)
                        }}
                      >
                        Papéis
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {proximos === null ? null : (
        <Link className={px('botao botao--contorno')} href={proximos} style={{ justifySelf: 'center' }}>
          Carregar mais
        </Link>
      )}
      <p className={px('mini suave')}>
        Mantenha pelo menos duas pessoas na gestão: os alertas precisam ser vistos por outra pessoa.
      </p>

      <Folha
        aberta={convidando}
        titulo="Convidar pessoa"
        aoFechar={() => {
          setConvidando(false)
        }}
      >
        <form className={px('pilha')} style={g('14px')} onSubmit={(e) => void enviarConvite(e)} noValidate>
          {falha === null || falha.campos !== undefined ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
          <Campo
            id="cn"
            rotulo="Nome"
            name="nome"
            type="text"
            autoComplete="off"
            required
            erro={erroDoCampo(falha, 'nome')}
          />
          <Campo
            id="ce"
            rotulo="E-mail"
            name="email"
            type="email"
            placeholder="nome@baly.com.br"
            autoComplete="off"
            required
            erro={erroDoCampo(falha, 'email')}
          />
          <Campo
            id="cc"
            rotulo="CPF"
            name="cpf"
            type="text"
            placeholder="000.000.000-00"
            inputMode="numeric"
            autoComplete="off"
            maxLength={14}
            required
            dica="Uma conta por pessoa. O CPF é usado para evitar conflito de interesse."
            erro={erroDoCampo(falha, 'cpf')}
          />
          <div className={px('campo')}>
            <label htmlFor="cp">Papel</label>
            <select className={px('entrada')} id="cp" name="papel" defaultValue="auditor">
              {PAPEIS.map((p) => (
                <option key={p.valor} value={p.valor}>
                  {p.rotulo}
                </option>
              ))}
            </select>
          </div>
          <button className={px('botao botao--bloco')} type="submit" disabled={enviando}>
            Enviar convite
          </button>
        </form>
      </Folha>

      <Folha
        aberta={pessoa !== null}
        titulo="Papéis da pessoa"
        aoFechar={() => {
          setPessoa(null)
        }}
      >
        {pessoa === null ? null : (
          <>
            <p>
              <b>{pessoa.nome === '' ? pessoa.email : pessoa.nome}</b>
            </p>
            <form className={px('pilha')} style={g('12px')} onSubmit={(e) => void salvarPapel(e)} noValidate>
              <div className={px('opcoes')}>
                {PAPEIS.map((p) => (
                  <label key={p.valor} className={px('opcao')}>
                    <input
                      type="checkbox"
                      checked={escolhido === p.valor}
                      onChange={(e) => {
                        setEscolhido(e.currentTarget.checked ? p.valor : null)
                      }}
                    />
                    <span>
                      {p.rotulo}
                      <small>{p.dica}</small>
                    </span>
                  </label>
                ))}
              </div>
              {falha === null ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
              <p className={px('mini suave')}>Você não pode mudar o seu próprio papel.</p>
              <button className={px('botao botao--bloco')} type="submit" disabled={enviando}>
                Salvar
              </button>
            </form>
          </>
        )}
      </Folha>
    </>
  )
}
