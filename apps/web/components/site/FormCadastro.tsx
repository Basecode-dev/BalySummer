'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { startTransition, useActionState, useEffect, useRef, useState } from 'react'
import type { SubmitEvent } from 'react'
import { Turnstile } from '@/components/seguranca/Turnstile'
import type { TurnstileControle } from '@/components/seguranca/Turnstile'
import { criarConta } from '@/lib/acoes/conta'
import { guardar } from '@/lib/estado'
import { mascararCelular, mascararCpf, mascararData } from '@/lib/formatos/mascaras'
import { mensagem, rotulosDoSite } from '@/lib/mensagens'
import { CAMPOS_DO_CADASTRO, IDADE_MINIMA, validarCadastro, validarCampoDoCadastro } from '@/lib/validacao/cadastro'
import type { CampoDoCadastro, ValoresDoCadastro } from '@/lib/validacao/cadastro'
import { CampoDoSite } from './CampoDoSite.tsx'
import { CampoSenha } from './CampoSenha.tsx'
import { errosNaTela, esperaNaTela } from './respostas.ts'
import type { EsperaNaTela } from './respostas.ts'
import { TextoComEspera } from './TextoComEspera.tsx'
import { useSegundosAte } from './useContagem.ts'
import { ax } from './estilos.ts'

/**
 * Cadastro (CONTRATO-TELAS C1 a C3; guia do front §6.3), com a marcação da `cadastro.html` do colega. Pré-valida ao
 * sair do campo e no envio com as mesmas regras do servidor (`lib/validacao/cadastro.ts`), manda pela ação
 * `criarConta` (que monta a entrada campo a campo e grava o token do cadastro em cookie `HttpOnly`) e, em `ok`, leva o
 * e-mail mascarado e os prazos ao `/verificar` pela passagem em memória. Estados do mockup, agora reais: "Erros por
 * campo" embaixo de cada campo; "CPF impedido" e "Muitas tentativas" no aviso acima do formulário, com o texto do
 * serviço. A resposta é igual exista ou não o CPF/e-mail: a tela não tenta saber.
 */

const VAZIO: ValoresDoCadastro = {
  nome: '',
  cpf: '',
  nascimento: '',
  email: '',
  celular: '',
  senha: '',
  aceite_termos: false,
}

type Erros = Partial<Record<CampoDoCadastro, string | undefined>>

function textoDoErro(codigo: Parameters<typeof mensagem>[0]): string {
  return mensagem(codigo, { idade: IDADE_MINIMA })
}

export function FormCadastro() {
  const router = useRouter()
  const formulario = useRef<HTMLFormElement>(null)
  const turnstile = useRef<TurnstileControle>(null)
  const [estado, enviar, pendente] = useActionState(criarConta, null)
  const [valores, setValores] = useState<ValoresDoCadastro>(VAZIO)
  const [marketing, setMarketing] = useState(false)
  const [erros, setErros] = useState<Erros>({})
  const [alerta, setAlerta] = useState<string | null>(null)
  // S-30 (P-382): "Muitas tentativas." com quanto falta; o aviso some quando a espera acaba.
  const [espera, setEspera] = useState<EsperaNaTela | null>(null)
  const segundosDaEspera = useSegundosAte(espera?.ate ?? null)
  const [tentativa, setTentativa] = useState(0)

  // Resposta do servidor: o token do Turnstile é de uso único (reinicia sempre); `ok` segue para o código.
  useEffect(() => {
    if (estado === null) return
    turnstile.current?.reiniciar()
    if (estado.ok) {
      guardar('cadastro', estado.dados)
      // O CPF e a senha digitados não ficam na memória da tela.
      setValores(VAZIO)
      router.push('/verificar')
      return
    }
    const naTela = errosNaTela(estado, CAMPOS_DO_CADASTRO)
    const limite = esperaNaTela(estado)
    setErros(naTela.campos)
    setEspera(limite)
    // Como no mockup: com erro por campo, só os campos; o resto (CPF impedido, muitas tentativas…), no aviso.
    setAlerta(
      limite !== null || (estado.erro === 'entrada_invalida' && naTela.alerta === estado.mensagem)
        ? null
        : naTela.alerta,
    )
    setTentativa((t) => t + 1)
  }, [estado, router])

  // Foco no primeiro campo com erro, depois de cada tentativa recusada.
  useEffect(() => {
    if (tentativa === 0) return
    formulario.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [tentativa])

  function mudar<K extends keyof ValoresDoCadastro>(campo: K, valor: ValoresDoCadastro[K]) {
    setValores((v) => ({ ...v, [campo]: valor }))
    if (erros[campo] !== undefined) setErros((e) => ({ ...e, [campo]: undefined }))
  }

  function conferir(campo: CampoDoCadastro) {
    const codigo = validarCampoDoCadastro(campo, valores)
    // Campo vazio só acusa no envio (não interrompe quem está preenchendo na ordem).
    const vazio = campo !== 'aceite_termos' && valores[campo] === ''
    setErros((e) => ({ ...e, [campo]: codigo === null || vazio ? undefined : textoDoErro(codigo) }))
  }

  function aoEnviar(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    const locais = validarCadastro(valores)
    const lista = Object.entries(locais)
    if (lista.length > 0) {
      setErros(Object.fromEntries(lista.map(([campo, codigo]) => [campo, textoDoErro(codigo)])))
      setAlerta(null)
      setTentativa((t) => t + 1)
      return
    }
    setAlerta(null)
    const dados = new FormData(evento.currentTarget)
    startTransition(() => {
      enviar(dados)
    })
  }

  return (
    <>
      {espera !== null && segundosDaEspera > 0 ? (
        <div className={ax('aviso aviso--erro')} role="alert">
          <TextoComEspera key={espera.ate} texto={espera.texto} segundos={segundosDaEspera} ate={espera.ate} />
        </div>
      ) : alerta === null ? null : (
        <div className={ax('aviso aviso--erro')} role="alert">
          {alerta}
        </div>
      )}
      <form ref={formulario} className={ax('formulario')} onSubmit={aoEnviar} noValidate>
        <CampoDoSite
          rotulo="Nome completo"
          nome="nome"
          placeholder="Nome e sobrenome"
          autoComplete="name"
          value={valores.nome}
          onChange={(e) => {
            mudar('nome', e.target.value)
          }}
          onBlur={() => {
            conferir('nome')
          }}
          erro={erros.nome}
          maxLength={120}
        />
        <div className={ax('formulario__dupla')}>
          <CampoDoSite
            rotulo="CPF"
            nome="cpf"
            placeholder="000.000.000-00"
            inputMode="numeric"
            autoComplete="off"
            value={valores.cpf}
            onChange={(e) => {
              mudar('cpf', mascararCpf(e.target.value))
            }}
            onBlur={() => {
              conferir('cpf')
            }}
            erro={erros.cpf}
          />
          <CampoDoSite
            rotulo="Data de nascimento"
            nome="nascimento"
            placeholder="dd/mm/aaaa"
            inputMode="numeric"
            autoComplete="bday"
            value={valores.nascimento}
            onChange={(e) => {
              mudar('nascimento', mascararData(e.target.value))
            }}
            onBlur={() => {
              conferir('nascimento')
            }}
            erro={erros.nascimento}
          />
        </div>
        <CampoDoSite
          rotulo="E-mail"
          nome="email"
          tipo="email"
          placeholder="voce@email.com"
          autoComplete="email"
          dica="O código de confirmação vai para este e-mail."
          value={valores.email}
          onChange={(e) => {
            mudar('email', e.target.value)
          }}
          onBlur={() => {
            conferir('email')
          }}
          erro={erros.email}
          maxLength={254}
        />
        <CampoDoSite
          rotulo="Celular"
          nome="celular"
          tipo="tel"
          placeholder="(00) 00000-0000"
          inputMode="numeric"
          autoComplete="tel-national"
          value={valores.celular}
          onChange={(e) => {
            mudar('celular', mascararCelular(e.target.value))
          }}
          onBlur={() => {
            conferir('celular')
          }}
          erro={erros.celular}
        />
        <CampoSenha
          rotulo="Senha"
          nome="senha"
          autoComplete="new-password"
          placeholder="Mínimo de 8 caracteres"
          valor={valores.senha}
          aoMudar={(v) => {
            mudar('senha', v)
          }}
          aoSair={() => {
            conferir('senha')
          }}
          erro={erros.senha}
          comMedidor
          dica={rotulosDoSite.regra_da_senha}
        />
        <div className={ax('formulario__aceites')}>
          <label className={ax('marcar')}>
            <input
              type="checkbox"
              name="aceite_termos"
              checked={valores.aceite_termos}
              onChange={(e) => {
                mudar('aceite_termos', e.target.checked)
              }}
              aria-invalid={erros.aceite_termos === undefined ? undefined : true}
              aria-describedby={erros.aceite_termos === undefined ? undefined : 'campo-aceite_termos-erro'}
            />
            <span>
              Li e aceito o <Link href="/regulamento">regulamento</Link> e a{' '}
              <Link href="/regulamento#privacidade">política de privacidade</Link>.
            </span>
          </label>
          {erros.aceite_termos === undefined ? null : (
            <span id="campo-aceite_termos-erro" className={ax('campo__erro')}>
              {erros.aceite_termos}
            </span>
          )}
          <label className={ax('marcar')}>
            <input
              type="checkbox"
              name="marketing"
              checked={marketing}
              onChange={(e) => {
                setMarketing(e.target.checked)
              }}
            />
            <span>Quero receber novidades da Baly (opcional).</span>
          </label>
        </div>
        <div className={ax('turnstile')}>
          <Turnstile acao="cadastro" ref={turnstile} />
        </div>
        <button
          className={ax('botao botao--laranja botao--grande')}
          type="submit"
          disabled={pendente}
          aria-busy={pendente ? true : undefined}
        >
          {pendente ? rotulosDoSite.enviando : 'Criar conta'}
        </button>
        <p className={ax('formulario__rodape')}>
          Já tem conta? <Link href="/entrar">Entrar</Link>
        </p>
      </form>
    </>
  )
}
