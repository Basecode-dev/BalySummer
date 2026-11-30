import { z } from 'zod'
import { aadDoCelular } from '../cripto/celular.ts'
import { falha, ok } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import { CAMPOS_ALTERAVEIS, entradaAlterarDados, saidaAlterarDados, ufDoCelular } from './esquemas.ts'
import type { SaidaAlterarDados } from './esquemas.ts'
import { reautenticar } from './reautenticacao.ts'

/**
 * O participante corrige o próprio cadastro (S-11, P-304; regulamento 9.6.1: "manter os dados cadastrais
 * permanentemente atualizados na plataforma"): nome, data de nascimento e celular. CPF e e-mail ficam de fora (só pelo
 * atendimento). A nova data passa pela regra dos 18 anos (5.1) aqui, no esquema, e de novo no banco, com o parâmetro
 * `idade_minima`: menor de 18 é recusado sem gravar nada.
 */

/** Alterações dos dados por participante por hora (contadas aqui: a recusa lançada desfaria o contador do banco). */
export const DADOS_POR_HORA = 10

const GRAVADO = z.object({
  ok: z.literal(true),
  alterados: z.array(z.enum(CAMPOS_ALTERAVEIS)),
  brindes_atualizados: z.int().min(0),
  brindes_com_a_logistica: z.int().min(0),
  // Janela do deploy (S-12): o site entra no ar no merge e a regulamento_vs3 só no `aplicar`; até lá a função antiga
  // responde sem a contagem (e não libera nada). Ausente = 0. Depois do `aplicar`, contrair: voltar a exigir a chave.
  brindes_liberados: z.int().min(0).default(0),
})

/**
 * `conta dados` (S-11), na ordem: (1) Turnstile `perfil`, validado pelo serviço; (2) o limite por hora, antes da senha;
 * (3) o registro de acesso (Marco Civil); (4) a senha de novo, conferida pelo Auth com o e-mail da conta (bloqueio de 5
 * erros em 15 min, o mesmo do endereço, do resgate e da cópia LGPD); (5) o celular, se veio, cifrado aqui com a AAD do
 * perfil e a UF do DDD (como no cadastro e no resgate); (6) `set_profile_data`, que trava o perfil, confere a idade de
 * novo, grava, copia o celular para os brindes em conferência (`solicitado`) e avisa no sino, com a auditoria só dos
 * nomes dos campos. S-12 (regulamento vs3): com o perfil completo (endereço e celular), o banco também libera os
 * brindes que esperavam (`disponivel` → `solicitado`, prazo de 30 dias) e devolve quantos (`brindes_liberados`). Menor
 * de 18 pelo banco (`inelegivel`) → `menor_de_idade` no campo do nascimento; conta bloqueada → `conta_restrita`. A
 * senha nunca sai; a resposta diz só **quais** campos mudaram e as contagens dos brindes.
 */
export const alterarDados = servico({
  nome: 'conta.alterarDados',
  entrada: entradaAlterarDados,
  saida: saidaAlterarDados,
  erros: ['senha_incorreta', 'acesso_bloqueado', 'conta_restrita'],
  turnstile: 'perfil',
  semSessao: ['login_check_srv', 'login_fail_srv'],
  limite: (_dados, { sessao }) => [{ uso: 'dados', valor: sessao.user_id, maximo: DADOS_POR_HORA, janela_s: 3600 }],
  registrarAcesso: 'conta.alterarDados',
  executar: async (dados, ajuda) => {
    const reautenticado = await reautenticar(ajuda, dados.senha)
    if (!reautenticado.ok) return reautenticado

    const uid = ajuda.sessao.user_id
    const { celular } = dados
    // O esquema já recusa DDD que não existe; a conferência fica para o tipo. Sem celular, os dois nulos: o atual fica.
    const uf = celular === undefined ? null : ufDoCelular(celular)
    if (celular !== undefined && uf === null)
      return falha('entrada_invalida', { campos: { celular: 'celular_invalido' } })
    const telefoneEnc = celular === undefined ? null : ajuda.cripto().cifrar(celular, aadDoCelular(uid))
    const r = await ajuda.sql.chamar('set_profile_data', {
      p_nome: dados.nome,
      p_nascimento: dados.nascimento,
      p_telefone_enc: telefoneEnc,
      p_uf: uf,
    })
    if (!r.ok) {
      // A idade mínima do parâmetro pode ser maior que a do esquema (18 a 21): nada foi gravado.
      if (r.motivo === 'inelegivel') return falha('entrada_invalida', { campos: { nascimento: 'menor_de_idade' } })
      return r
    }
    // S-27: o celular novo apagou o hash da busca no banco; o novo vai logo depois. Antes do `aplicar`, a função não
    // existe: registra e segue (a preparação da gestão cobre depois).
    if (celular !== undefined && telefoneEnc !== null) {
      const hash = await ajuda.sql.chamar('profile_phone_hash_set', {
        p_telefone_enc: telefoneEnc,
        p_hash: ajuda.cripto().hmacCelular(celular),
      })
      if (!hash.ok) ajuda.registrar('hash do celular não gravado na troca')
    }
    const lido = GRAVADO.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const { alterados, brindes_liberados, brindes_atualizados, brindes_com_a_logistica } = lido.data
    return ok<SaidaAlterarDados>({ alterados, brindes_liberados, brindes_atualizados, brindes_com_a_logistica })
  },
})
