'use client'

import { useRouter } from 'next/navigation'
import { useRef, useState, useTransition } from 'react'
import type { SubmitEvent } from 'react'
import { UFS } from '@baly/core/endereco/esquemas'
import { Turnstile } from '@/components/seguranca/Turnstile'
import type { TurnstileControle } from '@/components/seguranca/Turnstile'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { Campo } from '@/components/ui/Campo'
import { classes } from '@/components/ui/classes'
import ui from '@/components/ui/ui.module.css'
import { buscarCepAcao, definirEnderecoAcao } from '@/lib/acoes/perfil'
import { ehErroDeSessao } from '@/lib/cupom/erros'
import { formatarData } from '@/lib/cupom/formatos'
import { preencher, rotulosDoParticipante as r } from '@/lib/mensagens'
import { useToast } from './Toast.tsx'
import estilos from './app.module.css'

/**
 * Endereço de entrega no perfil (S-09, R2 item 3; regulamento 9.6). Do servidor vem só o resumo **mascarado**; o
 * formulário nunca é preenchido com o endereço salvo (só pelo CEP, a pedido, ou pelo autocompletar do navegador).
 * Salvar pede a senha de novo e o Turnstile (`endereco`); os erros de cada campo aparecem embaixo dele.
 */

type CampoDoEndereco = 'cep' | 'logradouro' | 'numero' | 'complemento' | 'bairro' | 'cidade' | 'uf'

const VAZIO: Readonly<Record<CampoDoEndereco, string>> = {
  cep: '',
  logradouro: '',
  numero: '',
  complemento: '',
  bairro: '',
  cidade: '',
  uf: '',
}

type ErrosDoEndereco = Partial<Record<CampoDoEndereco | 'senha', string>>

/** Os erros sem o do campo que a pessoa voltou a editar. */
function semErro(erros: ErrosDoEndereco, campo: CampoDoEndereco | 'senha'): ErrosDoEndereco {
  return Object.fromEntries(Object.entries(erros).filter(([nome]) => nome !== campo))
}

/** `00000-000` enquanto digita; o servidor recebe e normaliza os 8 dígitos. */
function mascaraDoCep(valor: string): string {
  const digitos = valor.replace(/\D/g, '').slice(0, 8)
  return digitos.length > 5 ? `${digitos.slice(0, 5)}-${digitos.slice(5)}` : digitos
}

export function EnderecoEntrega({
  cadastrado,
  resumo,
  atualizadoEm,
  nonce,
}: {
  readonly cadastrado: boolean
  readonly resumo: string | null
  readonly atualizadoEm: string | null
  readonly nonce: string | undefined
}) {
  const router = useRouter()
  const { mostrar } = useToast()
  const [aberto, setAberto] = useState(!cadastrado)
  const [valores, setValores] = useState(VAZIO)
  const [erros, setErros] = useState<ErrosDoEndereco>({})
  const [erroGeral, setErroGeral] = useState<string | null>(null)
  const [avisoCep, setAvisoCep] = useState<string | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [buscando, iniciarBusca] = useTransition()
  const [salvando, iniciarSalvar] = useTransition()
  const turnstile = useRef<TurnstileControle>(null)
  const [senha, setSenha] = useState('')

  function mudar(campo: CampoDoEndereco, valor: string): void {
    setValores((atuais) => ({ ...atuais, [campo]: valor }))
    setErros((atuais) => semErro(atuais, campo))
  }

  function buscarCep(): void {
    const cep = valores.cep.replace(/\D/g, '')
    if (cep.length !== 8) return
    setAvisoCep(null)
    iniciarBusca(async () => {
      const resposta = await buscarCepAcao(cep)
      if (resposta.ok) {
        setValores((atuais) => ({
          ...atuais,
          logradouro: resposta.dados.logradouro === '' ? atuais.logradouro : resposta.dados.logradouro,
          bairro: resposta.dados.bairro === '' ? atuais.bairro : resposta.dados.bairro,
          cidade: resposta.dados.cidade,
          uf: resposta.dados.uf,
        }))
        return
      }
      if (ehErroDeSessao(resposta.erro)) {
        router.replace('/entrar')
        return
      }
      // CEP não encontrado, busca fora do ar ou limite: a pessoa preenche à mão.
      setAvisoCep(resposta.campos?.cep?.mensagem ?? resposta.mensagem)
    })
  }

  function salvar(evento: SubmitEvent<HTMLFormElement>): void {
    evento.preventDefault()
    if (token === null) {
      setErroGeral(r.endereco_aguarde_robo)
      return
    }
    const form = new FormData(evento.currentTarget)
    setErroGeral(null)
    setErros({})
    iniciarSalvar(async () => {
      const resposta = await definirEnderecoAcao(form)
      turnstile.current?.reiniciar()
      setSenha('')
      if (resposta.ok) {
        const liberados = resposta.dados.brindes_liberados
        mostrar(
          liberados === 0
            ? r.endereco_ok
            : liberados === 1
              ? r.endereco_ok_brinde
              : preencher(r.endereco_ok_brindes, { n: liberados }),
        )
        setValores(VAZIO)
        setAberto(false)
        router.refresh()
        return
      }
      if (ehErroDeSessao(resposta.erro)) {
        router.replace('/entrar')
        return
      }
      const porCampo: ErrosDoEndereco = {}
      for (const [caminho, campo] of Object.entries(resposta.campos ?? {})) {
        const nome = caminho.replace(/^endereco\./, '')
        if (nome in VAZIO || nome === 'senha') porCampo[nome as CampoDoEndereco | 'senha'] = campo.mensagem
      }
      if (resposta.erro === 'senha_incorreta') porCampo.senha = resposta.mensagem
      setErros(porCampo)
      if (Object.keys(porCampo).length === 0 || resposta.erro !== 'entrada_invalida') {
        if (resposta.erro !== 'senha_incorreta') setErroGeral(resposta.mensagem)
      }
    })
  }

  return (
    <section id="endereco" className={estilos.cartao} aria-labelledby="endereco-titulo">
      <h2 id="endereco-titulo">{r.endereco_titulo}</h2>
      <p className={classes(estilos.peq, estilos.suave)}>{r.endereco_dica}</p>
      {cadastrado ? (
        <div>
          <p className={estilos.mono}>{resumo ?? '—'}</p>
          {atualizadoEm === null ? null : (
            <p className={classes(estilos.mini, estilos.suave)}>
              {preencher(r.endereco_atualizado, { data: formatarData(atualizadoEm) })}
            </p>
          )}
        </div>
      ) : (
        <p className={estilos.suave}>{r.endereco_nao_cadastrado}</p>
      )}
      {!aberto ? (
        <div>
          <Botao
            variante="contorno"
            pequeno
            onClick={() => {
              setAberto(true)
            }}
          >
            {cadastrado ? r.endereco_trocar : r.endereco_cadastrar}
          </Botao>
        </div>
      ) : (
        <form className={estilos.pilha} onSubmit={salvar} noValidate>
          {cadastrado ? <p className={classes(estilos.mini, estilos.suave)}>{r.endereco_aviso_troca}</p> : null}
          <div className={classes(estilos.linha)}>
            <Campo
              rotulo={r.endereco_cep}
              nome="cep"
              autoComplete="postal-code"
              inputMode="numeric"
              value={valores.cep}
              erro={erros.cep ?? null}
              onChange={(e) => {
                mudar('cep', mascaraDoCep(e.currentTarget.value))
              }}
              onBlur={buscarCep}
            />
            <Botao variante="contorno" pequeno carregando={buscando} onClick={buscarCep}>
              {buscando ? r.endereco_buscando : r.endereco_buscar_cep}
            </Botao>
          </div>
          {avisoCep === null ? null : <Alerta tipo="atencao">{avisoCep}</Alerta>}
          <Campo
            rotulo={r.endereco_logradouro}
            nome="logradouro"
            autoComplete="address-line1"
            value={valores.logradouro}
            erro={erros.logradouro ?? null}
            onChange={(e) => {
              mudar('logradouro', e.currentTarget.value)
            }}
          />
          <Campo
            rotulo={r.endereco_numero}
            nome="numero"
            autoComplete="off"
            dica={r.endereco_numero_dica}
            value={valores.numero}
            erro={erros.numero ?? null}
            onChange={(e) => {
              mudar('numero', e.currentTarget.value)
            }}
          />
          <Campo
            rotulo={r.endereco_complemento}
            nome="complemento"
            autoComplete="address-line2"
            opcional
            value={valores.complemento}
            erro={erros.complemento ?? null}
            onChange={(e) => {
              mudar('complemento', e.currentTarget.value)
            }}
          />
          <Campo
            rotulo={r.endereco_bairro}
            nome="bairro"
            autoComplete="address-level3"
            value={valores.bairro}
            erro={erros.bairro ?? null}
            onChange={(e) => {
              mudar('bairro', e.currentTarget.value)
            }}
          />
          <Campo
            rotulo={r.endereco_cidade}
            nome="cidade"
            autoComplete="address-level2"
            value={valores.cidade}
            erro={erros.cidade ?? null}
            onChange={(e) => {
              mudar('cidade', e.currentTarget.value)
            }}
          />
          <div className={ui.campo}>
            <label htmlFor="campo-uf" className={ui.rotulo}>
              {r.endereco_uf}
            </label>
            <select
              id="campo-uf"
              name="uf"
              autoComplete="address-level1"
              className={ui.entrada}
              value={valores.uf}
              aria-invalid={erros.uf === undefined ? undefined : true}
              aria-describedby={erros.uf === undefined ? undefined : 'campo-uf-erro'}
              onChange={(e) => {
                mudar('uf', e.currentTarget.value)
              }}
            >
              <option value="">{r.endereco_uf_escolha}</option>
              {UFS.map((uf) => (
                <option key={uf} value={uf}>
                  {uf}
                </option>
              ))}
            </select>
            {erros.uf === undefined ? null : (
              <p id="campo-uf-erro" className={ui.erroDoCampo}>
                {erros.uf}
              </p>
            )}
          </div>
          <Campo
            rotulo={r.endereco_senha}
            nome="senha"
            tipo="password"
            autoComplete="current-password"
            value={senha}
            erro={erros.senha ?? null}
            onChange={(e) => {
              setSenha(e.currentTarget.value)
              setErros((atuais) => semErro(atuais, 'senha'))
            }}
          />
          <Turnstile ref={turnstile} acao="endereco" aoMudar={setToken} {...(nonce === undefined ? {} : { nonce })} />
          {erroGeral === null ? null : <Alerta tipo="erro">{erroGeral}</Alerta>}
          <div className={estilos.acoes}>
            {cadastrado ? (
              <Botao
                variante="contorno"
                onClick={() => {
                  setAberto(false)
                  setErros({})
                  setErroGeral(null)
                }}
              >
                {r.cancelar}
              </Botao>
            ) : (
              <span />
            )}
            <Botao type="submit" carregando={salvando} disabled={token === null}>
              {salvando ? r.endereco_salvando : r.endereco_salvar}
            </Botao>
          </div>
        </form>
      )}
    </section>
  )
}
