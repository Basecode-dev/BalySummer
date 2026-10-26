import { nomeAbreviado } from '../cripto/mascaras.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import {
  cursorDaAuditoria,
  entradaAlertaVisto,
  entradaAuditoria,
  entradaConfigDefinir,
  entradaConfigListar,
  entradaPainel,
  LIMITE_PADRAO_DA_AUDITORIA,
  saidaAlertaVisto,
  saidaAuditoria,
  saidaConfigDefinir,
  saidaConfigListar,
  saidaPainel,
} from './esquemas.ts'
import type { ItemDaAuditoria, SaidaAuditoria, SaidaPainel } from './esquemas.ts'
import {
  ATOR_DO_PAINEL,
  FUNCOES_SQL_DO_PAINEL as F,
  respostaAlertaVisto,
  respostaAuditoria,
  respostaConfigDefinir,
  respostaConfigListar,
  respostaPainel,
} from './sql.ts'

/**
 * Painel, auditoria, alertas e configuração da gestão (S-08; S9). A equipe lê só por função `service_role`, nunca por
 * tabela; todo serviço registra o acesso (Marco Civil) antes da função de negócio, e a falha do registro recusa a
 * ação com `tente_novamente` (o `servico()` faz isso).
 */

const COM_ATOR = { ator: ATOR_DO_PAINEL } as const
const LEITURA_E_GESTAO = ['gestao', 'leitura'] as const
const SO_GESTAO = ['gestao'] as const

/** Ações cujo alvo é uma pessoa da equipe (o `audit_alvo` devolve o nome dela): sai abreviado, como o autor. */
const ACOES_COM_ALVO_DA_EQUIPE = new Set(['convite_criado', 'papel_alterado', 'fator_cadastrado', 'totp_falhas'])

/**
 * Chaves que nunca saem em `dados`, mesmo que alguém as plante e a lista branca do banco falhe (S08-P9): defesa em
 * profundidade, e não a regra (a regra é a lista branca por ação, no banco).
 */
const CHAVE_PESSOAL = /cpf|e_?mail|telefone|celular|endereco|nome|nascimento|(^|_)ip($|_)/i

const SEM_NOME = '(sem nome)'

function abreviar(nome: string | null): string {
  const curto = nomeAbreviado(nome ?? '')
  return curto === '' ? SEM_NOME : curto
}

/** `visto.por` (contrato v1.5, U2): nulo quando a pessoa não tem nome cadastrado. */
function abreviarOuNulo(nome: string | null): string | null {
  return nome === null ? null : abreviar(nome)
}

/** Mais fundo que isto, o valor sai como nulo (nenhuma ação grava `dados` assim; evita recursão sem fim). */
const PROFUNDIDADE_MAXIMA = 8

/** Tira as chaves pessoais em qualquer nível, dentro de objetos e de listas (`{antes: {email}}` também). */
function limparValor(valor: unknown, profundidade: number): unknown {
  if (Array.isArray(valor)) {
    return profundidade >= PROFUNDIDADE_MAXIMA ? null : valor.map((v: unknown) => limparValor(v, profundidade + 1))
  }
  if (typeof valor !== 'object' || valor === null) return valor
  if (profundidade >= PROFUNDIDADE_MAXIMA) return null
  return Object.fromEntries(
    Object.entries(valor)
      .filter(([chave]) => !CHAVE_PESSOAL.test(chave))
      .map(([chave, v]) => [chave, limparValor(v, profundidade + 1)]),
  )
}

function semDadoPessoal(dados: Readonly<Record<string, unknown>> | null): Record<string, unknown> {
  return limparValor(dados ?? {}, 0) as Record<string, unknown>
}

/** D1/D5–D7: os números do instantâneo de 60 s (S9). O banco limita a 30 consultas por minuto por pessoa. */
export const painel = servico({
  nome: 'admin.painel',
  entrada: entradaPainel,
  saida: saidaPainel,
  papeis: LEITURA_E_GESTAO,
  registrarAcesso: 'admin.painel',
  executar: async (_dados, { sql }) => {
    const r = await sql.chamar(F.painel, {}, COM_ATOR)
    if (!r.ok) return r
    const lido = respostaPainel.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const d = lido.data
    return ok<SaidaPainel>({
      atualizado_em: d.atualizado_em,
      participantes: { total: d.participantes.total, hoje: d.participantes.hoje },
      cupons: {
        na_fila: d.cupons.na_fila,
        aprovados_hoje: d.cupons.aprovados_hoje,
        reprovados_hoje: d.cupons.reprovados_hoje,
      },
      pontos: { emitidos: d.pontos.emitidos },
      resgates: {
        solicitado: d.resgates.solicitado,
        aprovado: d.resgates.aprovado,
        separado: d.resgates.separado,
        enviado: d.resgates.enviado,
        entregue: d.resgates.entregue,
        cancelado: d.resgates.cancelado,
      },
      estoque_baixo: d.estoque_baixo
        .slice(0, 4)
        .map(({ premio_id, modelo, pct_restante }) => ({ premio_id, modelo, pct_restante: Math.max(0, pct_restante) })),
      alertas_nao_vistos: d.alertas_nao_vistos,
    })
  },
})

/**
 * U1/U2: auditoria em lista simples por período (dias de São Paulo), por cursor. O autor sai abreviado ("Ana R.") com
 * o papel; ação de participante ou de job é "sistema" e nunca leva nome nem CPF. `pendentes` = alertas sem "visto".
 */
export const auditoriaListar = servico({
  nome: 'auditoria.listar',
  entrada: entradaAuditoria,
  saida: saidaAuditoria,
  papeis: LEITURA_E_GESTAO,
  registrarAcesso: 'auditoria.listar',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar(
      F.auditoria,
      {
        p_de: dados.de ?? null,
        p_ate: dados.ate ?? null,
        p_alertas: dados.alertas ?? false,
        p_pendentes: dados.pendentes ?? false,
        p_antes_de: dados.cursor ?? null,
        p_limite: dados.limite ?? LIMITE_PADRAO_DA_AUDITORIA,
      },
      COM_ATOR,
    )
    if (!r.ok) return r
    const lido = respostaAuditoria.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const itens = lido.data.itens.map((item): ItemDaAuditoria => ({
      id: item.id,
      em: item.em,
      autor: item.autor === 'sistema' ? 'sistema' : { nome: abreviar(item.autor.nome), papel: item.autor.papel },
      acao: item.acao,
      alvo: item.alvo !== null && ACOES_COM_ALVO_DA_EQUIPE.has(item.acao) ? abreviar(item.alvo) : item.alvo,
      dados: semDadoPessoal(item.dados),
      alerta: item.alerta,
      visto: item.visto === null ? null : { por: abreviarOuNulo(item.visto.por), em: item.visto.em },
    }))
    const { proximo_antes_de } = lido.data
    return ok<SaidaAuditoria>({
      itens,
      proximo_cursor: proximo_antes_de === null ? null : cursorDaAuditoria(proximo_antes_de),
    })
  },
})

export const ERROS_DO_ALERTA_VISTO = [
  'alerta_nao_encontrado',
  'alerta_proprio',
] as const satisfies readonly CodigoErro[]

/** U3: só a gestão, e nunca quem gerou o alerta (`alerta_proprio`); já visto: idempotente. */
export const alertaVisto = servico({
  nome: 'alerta.visto',
  entrada: entradaAlertaVisto,
  saida: saidaAlertaVisto,
  erros: ERROS_DO_ALERTA_VISTO,
  papeis: SO_GESTAO,
  registrarAcesso: 'alerta.visto',
  executar: async ({ id }, { sql }) => {
    const r = await sql.chamar(F.alertaVisto, { p_id: id }, COM_ATOR)
    if (!r.ok) return r
    const lido = respostaAlertaVisto.safeParse(r.dados)
    if (!lido.success || lido.data.id !== id) return falha('erro_interno')
    return ok({ id: lido.data.id, visto_em: lido.data.visto_em })
  },
})

/** `admin config listar` (pode cair): valor, tipo, faixa e se só muda por migração. Só gestão. */
export const configListar = servico({
  nome: 'admin.config.listar',
  entrada: entradaConfigListar,
  saida: saidaConfigListar,
  papeis: SO_GESTAO,
  registrarAcesso: 'admin.config.listar',
  executar: async (_dados, { sql }) => {
    const r = await sql.chamar(F.configListar, {}, COM_ATOR)
    if (!r.ok) return r
    const lido = respostaConfigListar.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    return ok({
      itens: lido.data.map((p) => ({
        chave: p.chave,
        valor: p.valor,
        tipo: p.tipo,
        aceita_nulo: p.aceita_nulo,
        minimo: p.minimo,
        maximo: p.maximo,
        inteiro: p.inteiro,
        formato: p.formato,
        so_migracao: p.so_migracao,
        descricao: p.descricao,
        atualizado_em: p.atualizado_em,
      })),
    })
  },
})

export const ERROS_DO_CONFIG_DEFINIR = [
  'parametro_desconhecido',
  'parametro_so_migracao',
] as const satisfies readonly CodigoErro[]

/**
 * `admin config definir` (pode cair): só gestão; parâmetro "só por migração" → `parametro_so_migracao`. Tipo ou faixa
 * errados (`setting_invalid_type`, `setting_out_of_range`) saem como `entrada_invalida` no campo `valor` (contrato
 * §1.4). A mudança vai para a auditoria com antes e depois, e alerta a gestão (`configuracao_alterada`).
 */
export const configDefinir = servico({
  nome: 'admin.config.definir',
  entrada: entradaConfigDefinir,
  saida: saidaConfigDefinir,
  erros: ERROS_DO_CONFIG_DEFINIR,
  papeis: SO_GESTAO,
  registrarAcesso: 'admin.config.definir',
  executar: async ({ chave, valor }, { sql }) => {
    const r = await sql.chamar(F.configDefinir, { p_chave: chave, p_valor: valor }, COM_ATOR)
    if (!r.ok) return r.erro === 'entrada_invalida' ? falha('entrada_invalida', { campos: { valor: r.erro } }) : r
    const lido = respostaConfigDefinir.safeParse(r.dados)
    if (!lido.success || lido.data.chave !== chave) return falha('erro_interno')
    return ok({ chave: lido.data.chave, antes: lido.data.antes, depois: lido.data.depois })
  },
})
