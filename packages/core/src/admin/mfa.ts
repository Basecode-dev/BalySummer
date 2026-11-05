import { detalheDoAuth } from '../conta/regras.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro, Resultado } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import type { AjudaComSessao } from '../nucleo/servico.ts'
import { concluirEntradaDaEquipe } from './acesso.ts'
import { erroDoVerify, fatoresTotp, linhaDaEquipe, podeEntrar, removerFator, tipoDoErroDoMfa } from './comum.ts'
import { entradaMfa, saidaMfa } from './esquemas.ts'
import type { saidaMfaConfirmar, saidaMfaIniciar } from './esquemas.ts'
import type { z } from 'zod'

/**
 * `admin mfa` (S-02; CONTRATO-TELAS Q3): 1 TOTP por pessoa na semana. `iniciar` devolve o QR em SVG que o próprio
 * Auth gera (`totp.qr_code` do `mfa.enroll`), uma vez; o segredo e a URI `otpauth://` nunca saem do serviço.
 * `confirmar` verifica o 1º código (a sessão vira `aal2`) e ativa o papel no banco (`staff_activate`).
 */

const NOME_PADRAO_DO_FATOR = 'Vai de Baly'
/**
 * Nome que o aplicativo autenticador mostra para a conta (o `issuer` da URI `otpauth://`). Sem ele, o Auth usa o
 * endereço do site (no dev, "localhost:3000"), o que confunde quem cadastra.
 */
export const EMISSOR_DO_TOTP = 'Baly Energia Boa - Painel'

type Iniciado = z.infer<typeof saidaMfaIniciar>
type Confirmado = z.infer<typeof saidaMfaConfirmar>

async function iniciar(nomeFator: string | undefined, ajuda: AjudaComSessao): Promise<Resultado<Iniciado, CodigoErro>> {
  const fatores = await fatoresTotp(ajuda)
  if (!fatores.ok) return fatores
  if (fatores.dados.verificados.length > 0) return falha('fator_ja_cadastrado')
  // Um `iniciar` anterior que não foi confirmado: o QR antigo deixa de valer (o Auth recusaria o mesmo nome).
  for (const pendente of fatores.dados.pendentes) await removerFator(ajuda, pendente)

  const { data, error } = await ajuda
    .mfa()
    .enroll({ factorType: 'totp', friendlyName: nomeFator ?? NOME_PADRAO_DO_FATOR, issuer: EMISSOR_DO_TOTP })
  if (error !== null) {
    const tipo = tipoDoErroDoMfa(error)
    if (tipo === 'fator') return falha('fator_ja_cadastrado')
    if (tipo === 'limite') return falha('limite_excedido')
    if (tipo === 'pausado') return falha('servico_pausado')
    if (tipo === 'sessao') return falha('sessao_encerrada')
    ajuda.registrar(detalheDoAuth('mfa.enroll', error))
    return falha('erro_interno')
  }
  // Só o id e o QR: o segredo e a URI do TOTP ficam aqui dentro.
  return ok({ fator_id: data.id, qr_svg: data.totp.qr_code })
}

async function confirmar(
  dados: { fator_id: string; codigo: string },
  ajuda: AjudaComSessao,
): Promise<Resultado<Confirmado, CodigoErro>> {
  // Só o cadastro pendente desta conta: confirmar um fator já verificado seria uma 2ª porta de TOTP (aal2), sem o
  // contador de falhas e o alerta do `admin entrar`.
  const fatores = await fatoresTotp(ajuda)
  if (!fatores.ok) return fatores
  if (fatores.dados.verificados.length > 0) return falha('fator_ja_cadastrado')
  if (!fatores.dados.pendentes.includes(dados.fator_id)) return falha('totp_incorreto')

  const { data, error } = await ajuda.mfa().challengeAndVerify({ factorId: dados.fator_id, code: dados.codigo })
  if (error !== null) return falha(erroDoVerify(ajuda, error))
  // A sessão desta chamada agora é `aal2` no banco (o verify a promoveu, com o mesmo session_id).
  const ativado = await ajuda.sql.chamar('staff_activate')
  if (!ativado.ok) {
    // Sem a ativação o papel não vale e o fator verificado travaria um novo cadastro: sai, para tentar de novo.
    await removerFator(ajuda, dados.fator_id)
    const recusa = ativado.erro === 'mfa_obrigatorio' ? falha('erro_interno') : ativado
    return recusa
  }
  const concluida = await concluirEntradaDaEquipe(ajuda, data, 'admin.mfa')
  if (!concluida.ok) return concluida
  return ok({ mfa_ativo: true as const, sessao: concluida.dados.sessao })
}

export const cadastrarTotp = servico({
  nome: 'equipe.cadastrarTotp',
  entrada: entradaMfa,
  saida: saidaMfa,
  erros: ['totp_incorreto', 'fator_ja_cadastrado', 'convite_invalido'],
  limite: (_dados, { sessao }) => [{ uso: 'admin_mfa', valor: sessao.user_id, maximo: 10, janela_s: 3600 }],
  executar: async (dados, ajuda): Promise<Resultado<Iniciado | Confirmado, CodigoErro>> => {
    const linha = await linhaDaEquipe(ajuda)
    if (!linha.ok) return linha
    if (linha.dados?.revogado_em !== null) return falha('sem_permissao')
    if (!podeEntrar(linha.dados)) return falha('convite_invalido')
    return dados.acao === 'iniciar' ? iniciar(dados.nome_fator, ajuda) : confirmar(dados, ajuda)
  },
})
