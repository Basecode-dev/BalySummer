'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import type { SaidaChecarChave, SaidaEnvio } from '@baly/core/cupom/esquemas'
import { Icone } from '@/components/app/Icone'
import { Alerta } from '@/components/ui/Alerta'
import { Botao, LinkBotao } from '@/components/ui/Botao'
import { classes } from '@/components/ui/classes'
import { enviarCupomAcao } from '@/lib/acoes/cupom'
import { itensDoEnvio, limitarQuantidade, somarItens } from '@/lib/cupom/catalogo'
import type { Produto, Quantidades } from '@/lib/cupom/catalogo'
import { ehErroDeSessao, passoDoErro } from '@/lib/cupom/erros'
import { contagem } from '@/lib/cupom/formatos'
import { mensagem, preencher, rotulosDoParticipante as r } from '@/lib/mensagens'
import { PassoChave } from './PassoChave.tsx'
import type { TipoDeNota } from './PassoChave.tsx'
import { PassoFoto } from './PassoFoto.tsx'
import type { FotoEnviada } from './PassoFoto.tsx'
import { PassoItens } from './PassoItens.tsx'
import { Passos } from './Passos.tsx'
import { Selinhos } from './Selinhos.tsx'
import estilos from './cupom.module.css'

/**
 * O assistente do cupom (K1 a K14): tipo de nota e chave → foto → produtos → revisão → envio. Recebe do servidor o
 * catálogo e as regras já lidas. O `idem` nasce ao abrir o assistente e é reaproveitado se o envio for repetido depois
 * de uma falha; "Enviar outra nota" zera tudo, com um `idem` novo.
 */

export interface RegrasDoAssistente {
  readonly max_cupons_dia: number | null
  readonly foto_max_bytes: number | null
}

type Passo = 'chave' | 'foto' | 'itens' | 'revisao' | 'sucesso'

const NUMERO_DO_PASSO: Readonly<Record<Passo, number>> = { chave: 1, foto: 2, itens: 3, revisao: 4, sucesso: 5 }

function novoIdem(): string {
  return crypto.randomUUID()
}

export function AssistenteCupom({
  catalogo,
  regras,
  nonce,
  origemDoUpload,
}: {
  readonly catalogo: readonly Produto[]
  readonly regras: RegrasDoAssistente
  readonly nonce: string | undefined
  /** A origem do Supabase do projeto (do servidor): a foto só vai para ela. */
  readonly origemDoUpload: string | null
}) {
  const router = useRouter()
  const [idem, setIdem] = useState(novoIdem)
  const [passo, setPasso] = useState<Passo>('chave')
  const [tipo, setTipo] = useState<TipoDeNota | null>(null)
  const [nota, setNota] = useState<SaidaChecarChave | null>(null)
  const [foto, setFoto] = useState<FotoEnviada | null>(null)
  const [qtds, setQtds] = useState<Quantidades>({})
  const [erros, setErros] = useState<Partial<Record<Passo, string>>>({})
  const [enviado, setEnviado] = useState<SaidaEnvio | null>(null)
  const [pendente, iniciar] = useTransition()
  const titulo = useRef<HTMLHeadingElement>(null)
  const primeiraVez = useRef(true)

  // A cada passo, o foco vai para o título (o leitor de tela anuncia onde a pessoa está).
  useEffect(() => {
    if (primeiraVez.current) {
      primeiraVez.current = false
      return
    }
    titulo.current?.focus()
  }, [passo])

  // A prévia é local (`blob:`): liberada ao trocar de foto e ao sair.
  useEffect(() => {
    const previa = foto?.previa
    return () => {
      if (previa !== undefined) URL.revokeObjectURL(previa)
    }
  }, [foto])

  const sessaoEncerrada = useCallback(() => {
    router.replace('/entrar')
  }, [router])

  const descartarFoto = useCallback(() => {
    setFoto(null)
  }, [])

  function irPara(destino: Passo, erro?: string): void {
    setErros(erro === undefined ? {} : { [destino]: erro })
    setPasso(destino)
  }

  function recomecar(): void {
    setIdem(novoIdem())
    setTipo(null)
    setNota(null)
    setFoto(null)
    setQtds({})
    setErros({})
    setEnviado(null)
    setPasso('chave')
  }

  const itens = itensDoEnvio(catalogo, qtds)
  const soma = somarItens(catalogo, qtds)

  function enviar(): void {
    const atual = foto
    if (nota === null || atual === null || itens.length === 0) return
    setErros({})
    iniciar(async () => {
      const processada = await atual.processamento
      if (!processada.ok) {
        if (ehErroDeSessao(processada.erro)) {
          sessaoEncerrada()
          return
        }
        setFoto(null)
        irPara('foto', processada.mensagem)
        return
      }
      const resposta = await enviarCupomAcao({ chave: nota.chave, fotos: [atual.foto_id], itens, idem })
      if (resposta.ok) {
        setEnviado(resposta.dados)
        setPasso('sucesso')
        return
      }
      if (ehErroDeSessao(resposta.erro)) {
        sessaoEncerrada()
        return
      }
      const texto =
        resposta.erro === 'limite_diario' && regras.max_cupons_dia !== null
          ? mensagem('limite_diario', { n: regras.max_cupons_dia })
          : resposta.mensagem
      const destino = passoDoErro(resposta.erro)
      if (destino === 'chave') setNota(null)
      if (destino === 'foto') setFoto(null)
      if (resposta.erro === 'produto_inativo') router.refresh()
      irPara(destino, texto)
    })
  }

  if (passo === 'sucesso' && enviado !== null) {
    return (
      <div className={estilos.assistente}>
        <section className={estilos.sucesso} aria-labelledby="cupom-passo">
          <span className={estilos.sucessoIcone}>
            <Icone nome="ok" />
          </span>
          <h2 id="cupom-passo" ref={titulo} tabIndex={-1}>
            {r.sucesso_titulo}
          </h2>
          <p className={estilos.suave}>{preencher(r.sucesso_texto, { n: enviado.pontos })}</p>
          <p>
            {r.protocolo} <b className={estilos.mono}>{enviado.protocolo}</b>
          </p>
          <Selinhos quantidade={enviado.pontos} />
          <div className={estilos.linha}>
            <LinkBotao href="/app">{r.ver_cartela}</LinkBotao>
            <Botao variante="contorno" onClick={recomecar}>
              {r.enviar_outra}
            </Botao>
          </div>
        </section>
      </div>
    )
  }

  const numero = NUMERO_DO_PASSO[passo]

  return (
    <div className={estilos.assistente}>
      <Passos atual={numero} />

      {passo === 'chave' ? (
        <section className={estilos.painel} aria-labelledby="cupom-passo">
          {tipo === null ? null : (
            <h2 id="cupom-passo" ref={titulo} tabIndex={-1}>
              {tipo === 'nfce' ? r.chave_titulo_nfce : r.chave_titulo_nfe}
            </h2>
          )}
          {nota === null ? (
            <fieldset className={estilos.opcoes}>
              <legend id={tipo === null ? 'cupom-passo' : undefined}>{r.tipo_titulo}</legend>
              {(['nfce', 'nfe'] as const).map((opcao) => (
                <label key={opcao} className={estilos.opcao}>
                  <input
                    type="radio"
                    name="tipo"
                    value={opcao}
                    checked={tipo === opcao}
                    onChange={() => {
                      setErros({})
                      setTipo(opcao)
                    }}
                  />
                  <span>
                    <b>{opcao === 'nfce' ? r.tipo_nfce : r.tipo_nfe}</b>
                    <span className={classes(estilos.peq, estilos.suave)}>
                      {opcao === 'nfce' ? r.tipo_nfce_dica : r.tipo_nfe_dica}
                    </span>
                  </span>
                </label>
              ))}
            </fieldset>
          ) : null}
          {tipo === null ? null : (
            <PassoChave
              tipo={tipo}
              encontrada={nota}
              erroInicial={erros.chave ?? null}
              aoEncontrar={(dados) => {
                setErros({})
                setNota(dados)
              }}
              aoLimpar={() => {
                setNota(null)
              }}
              aoSessaoEncerrada={sessaoEncerrada}
            />
          )}
          <div className={estilos.acoes}>
            <span />
            <Botao
              disabled={nota === null}
              onClick={() => {
                irPara('foto')
              }}
            >
              {r.continuar}
            </Botao>
          </div>
        </section>
      ) : null}

      {passo === 'foto' ? (
        <section className={estilos.painel} aria-labelledby="cupom-passo">
          <h2 id="cupom-passo" ref={titulo} tabIndex={-1}>
            {r.foto_titulo}
          </h2>
          <PassoFoto
            nonce={nonce}
            origemDoUpload={origemDoUpload}
            maxBytes={regras.foto_max_bytes}
            foto={foto}
            erroInicial={erros.foto ?? null}
            aoEnviar={setFoto}
            aoDescartar={descartarFoto}
            aoSessaoEncerrada={sessaoEncerrada}
          />
          <div className={estilos.acoes}>
            <Botao
              variante="contorno"
              onClick={() => {
                irPara('chave')
              }}
            >
              {r.voltar}
            </Botao>
            <Botao
              disabled={foto === null}
              onClick={() => {
                irPara('itens')
              }}
            >
              {r.continuar}
            </Botao>
          </div>
        </section>
      ) : null}

      {passo === 'itens' ? (
        <section className={estilos.painel} aria-labelledby="cupom-passo">
          <h2 id="cupom-passo" ref={titulo} tabIndex={-1}>
            {r.itens_titulo}
          </h2>
          {erros.itens === undefined ? null : <Alerta tipo="erro">{erros.itens}</Alerta>}
          <PassoItens
            catalogo={catalogo}
            quantidades={qtds}
            aoMudar={(sku, qtd) => {
              setQtds((atuais) => ({ ...atuais, [sku]: limitarQuantidade(qtd) }))
            }}
          />
          <div className={estilos.acoes}>
            <Botao
              variante="contorno"
              onClick={() => {
                irPara('foto')
              }}
            >
              {r.voltar}
            </Botao>
            <Botao
              disabled={itens.length === 0}
              onClick={() => {
                irPara('revisao')
              }}
            >
              {r.revisar}
            </Botao>
          </div>
        </section>
      ) : null}

      {passo === 'revisao' && nota !== null ? (
        <section className={estilos.painel} aria-labelledby="cupom-passo">
          <h2 id="cupom-passo" ref={titulo} tabIndex={-1}>
            {r.revisao_titulo}
          </h2>
          <dl className={estilos.dados}>
            <dt>{nota.loja === null ? r.dado_cnpj : r.dado_loja}</dt>
            <dd>{nota.loja ?? nota.cnpj}</dd>
            <dt>{r.dado_uf}</dt>
            <dd>{nota.cidade === null ? nota.uf : `${nota.cidade}/${nota.uf}`}</dd>
            <dt>{r.dado_emissao}</dt>
            <dd>{nota.emissao}</dd>
            <dt>{r.dado_tipo}</dt>
            <dd>{nota.modelo === 65 ? r.modelo_65 : r.modelo_55}</dd>
            <dt>{r.revisao_foto}</dt>
            <dd>{foto === null ? '—' : '✓'}</dd>
          </dl>
          <ul className={estilos.itensRevisao}>
            {itens.map((item) => {
              const produto = catalogo.find((p) => p.sku === item.sku)
              if (produto === undefined) return null
              return (
                <li key={item.sku}>
                  <span className={estilos.qtdRevisao}>{item.qtd}×</span>
                  <span>
                    {produto.nome} {produto.embalagem}
                  </span>
                  <span className={classes(estilos.mono, estilos.peq)}>{produto.pontos * item.qtd} pts</span>
                </li>
              )
            })}
          </ul>
          <div className={estilos.totalRevisao}>
            <span>{contagem(soma.unidades, r.itens_unidade, r.itens_unidades)}</span>
            <span>{preencher(r.itens_soma, { n: soma.pontos })}</span>
          </div>
          <p className={classes(estilos.peq, estilos.suave)}>{r.revisao_aviso}</p>
          {erros.revisao === undefined ? null : <Alerta tipo="erro">{erros.revisao}</Alerta>}
          <div className={estilos.acoes}>
            <Botao
              variante="contorno"
              disabled={pendente}
              onClick={() => {
                irPara('itens')
              }}
            >
              {r.voltar}
            </Botao>
            <Botao variante="destaque" carregando={pendente} disabled={foto === null} onClick={enviar}>
              {pendente ? r.enviando : r.enviar}
            </Botao>
          </div>
        </section>
      ) : null}
    </div>
  )
}
