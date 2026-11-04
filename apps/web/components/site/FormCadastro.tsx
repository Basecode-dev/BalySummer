'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { startTransition, useActionState, useEffect, useRef, useState } from 'react'
import type { SubmitEvent } from 'react'
import { Turnstile } from '@/components/seguranca/Turnstile'
import type { TurnstileControle } from '@/components/seguranca/Turnstile'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { Campo } from '@/components/ui/Campo'
import { criarConta } from '@/lib/acoes/conta'
import { guardar } from '@/lib/estado'
import { mascararCelular, mascararCpf, mascararData } from '@/lib/formatos/mascaras'
import { mensagem, rotulosDoSite } from '@/lib/mensagens'
import { CAMPOS_DO_CADASTRO, IDADE_MINIMA, validarCadastro, validarCampoDoCadastro } from '@/lib/validacao/cadastro'
import type { CampoDoCadastro, ValoresDoCadastro } from '@/lib/validacao/cadastro'
import { CampoSenha } from './CampoSenha.tsx'
import { POLITICA_DE_PRIVACIDADE_URL } from './conteudo.ts'
import { errosNaTela } from './respostas.ts'
import estilos from './acesso.module.css'

/**
 * Cadastro (CONTRATO-TELAS C1 a C3; guia do front §6.3). Pré-valida ao sair do campo e no envio com as mesmas regras do
 * servidor (`lib/validacao/cadastro.ts`), manda pela ação `criarConta` (que monta a entrada campo a campo e grava o
 * token do cadastro em cookie `HttpOnly`) e, em `ok`, leva o e-mail mascarado e os prazos ao `/verificar` pela
 * passagem em memória. A resposta é igual exista ou não o CPF/e-mail: a tela não tenta saber.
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
    const naTela = errosNaTela(estado, CAMPOS_DO_CADASTRO, { cpf_impedido: 'cpf' })
    setErros(naTela.campos)
    setAlerta(naTela.alerta)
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
      setAlerta(mensagem('entrada_invalida'))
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
    <form ref={formulario} className={estilos.formulario} onSubmit={aoEnviar} noValidate>
      {alerta === null ? null : <Alerta tipo="erro">{alerta}</Alerta>}
      <Campo
        rotulo="Nome completo"
        nome="nome"
        autoComplete="name"
        value={valores.nome}
        onChange={(e) => {
          mudar('nome', e.target.value)
        }}
        onBlur={() => {
          conferir('nome')
        }}
        erro={erros.nome ?? null}
        maxLength={120}
      />
      <div className={estilos.dupla}>
        <Campo
          rotulo="CPF"
          nome="cpf"
          autoComplete="off"
          inputMode="numeric"
          placeholder="000.000.000-00"
          value={valores.cpf}
          onChange={(e) => {
            mudar('cpf', mascararCpf(e.target.value))
          }}
          onBlur={() => {
            conferir('cpf')
          }}
          erro={erros.cpf ?? null}
        />
        <Campo
          rotulo="Data de nascimento"
          nome="nascimento"
          autoComplete="bday"
          inputMode="numeric"
          placeholder="dd/mm/aaaa"
          value={valores.nascimento}
          onChange={(e) => {
            mudar('nascimento', mascararData(e.target.value))
          }}
          onBlur={() => {
            conferir('nascimento')
          }}
          erro={erros.nascimento ?? null}
        />
      </div>
      <Campo
        rotulo="E-mail"
        nome="email"
        tipo="email"
        autoComplete="email"
        dica="O código de confirmação vai para este e-mail."
        value={valores.email}
        onChange={(e) => {
          mudar('email', e.target.value)
        }}
        onBlur={() => {
          conferir('email')
        }}
        erro={erros.email ?? null}
        maxLength={254}
      />
      <Campo
        rotulo="Celular"
        nome="celular"
        tipo="tel"
        autoComplete="tel-national"
        inputMode="tel"
        placeholder="(00) 00000-0000"
        opcional
        value={valores.celular}
        onChange={(e) => {
          mudar('celular', mascararCelular(e.target.value))
        }}
        onBlur={() => {
          conferir('celular')
        }}
        erro={erros.celular ?? null}
      />
      <CampoSenha
        rotulo="Senha"
        nome="senha"
        autoComplete="new-password"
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
      <div className={estilos.aceites}>
        <label className={estilos.marcar}>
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
            {POLITICA_DE_PRIVACIDADE_URL === null ? (
              'política de privacidade'
            ) : (
              <a href={POLITICA_DE_PRIVACIDADE_URL} rel="noopener noreferrer">
                política de privacidade
              </a>
            )}
            .
          </span>
        </label>
        {erros.aceite_termos === undefined ? null : (
          <p id="campo-aceite_termos-erro" className={estilos.erroDoAceite}>
            {erros.aceite_termos}
          </p>
        )}
        <label className={estilos.marcar}>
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
      <Turnstile acao="cadastro" ref={turnstile} />
      <Botao type="submit" variante="destaque" bloco carregando={pendente}>
        {pendente ? rotulosDoSite.enviando : 'Criar conta'}
      </Botao>
      <p className={estilos.rodapeDoFormulario}>
        Já tem conta? <Link href="/entrar">Entrar</Link>
      </p>
    </form>
  )
}
