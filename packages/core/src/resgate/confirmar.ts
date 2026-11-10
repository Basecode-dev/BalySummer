import { z } from 'zod'
import { ufDoCelular } from '../conta/esquemas.ts'
import { reautenticar } from '../conta/reautenticacao.ts'
import { aadDoCelular } from '../cripto/celular.ts'
import { mascararEmail } from '../cripto/mascaras.ts'
import { falha, ok } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import { cifrarEndereco, hashDoEndereco } from './endereco.ts'
import { entradaConfirmarResgate, saidaConfirmarResgate } from './esquemas.ts'
import type { SaidaConfirmarResgate } from './esquemas.ts'

/**
 * `resgate confirmar` (regulamento oficial novo, 8.6.1 e 9.2; migração resgate_confirmado): o brinde da faixa nasce
 * `disponivel` e só vai para a logística quando o participante confirma o resgate. Na ordem: (1) Turnstile `resgate`,
 * validado pelo serviço; (2) a senha de novo, conferida pelo Auth com o e-mail da conta (bloqueio de 5 erros em 15
 * min); (3) o endereço informado, se veio, cifrado com a AAD do dono e o HMAC calculado aqui (sem endereço, o banco usa
 * o do perfil); (4) `confirm_redemption`, que trava perfil → resgate, aceita só a concessão `disponivel` do próprio
 * participante e uma vez só, grava a confirmação e o prazo (30 dias dela) e enfileira o e-mail de confirmação na
 * mesma transação (sem dado pessoal na fila). A resposta traz o e-mail da conta só mascarado; a senha, o endereço e
 * o celular nunca voltam. O celular é obrigatório (resgate_celular, 10/11): cifrado com a AAD do perfil, vira o do
 * perfil (com a UF do DDD, como no cadastro) e vai para a logística.
 */

/** Confirmações por participante por hora (há no máximo 8 faixas; o resto é erro ou abuso). */
export const CONFIRMACOES_POR_HORA = 20

const CONFIRMADO = z.object({
  ok: z.literal(true),
  id: z.int().positive(),
  protocolo: z.string(),
  status: z.literal('solicitado'),
  confirmado_em: z.string(),
  prazo_postagem_ate: z.string(),
  endereco_salvo: z.boolean(),
})

export const confirmar = servico({
  nome: 'resgate.confirmar',
  entrada: entradaConfirmarResgate,
  saida: saidaConfirmarResgate,
  erros: [
    'senha_incorreta',
    'acesso_bloqueado',
    'endereco_incompleto',
    'conta_restrita',
    'resgate_nao_encontrado',
    'resgate_ja_confirmado',
    'resgate_indisponivel',
  ],
  turnstile: 'resgate',
  semSessao: ['login_check_srv', 'login_fail_srv'],
  limite: (_dados, { sessao }) => [
    { uso: 'confirmar_resgate', valor: sessao.user_id, maximo: CONFIRMACOES_POR_HORA, janela_s: 3600 },
  ],
  registrarAcesso: 'resgate.confirmar',
  executar: async (dados, ajuda) => {
    const reautenticado = await reautenticar(ajuda, dados.senha)
    if (!reautenticado.ok) return reautenticado

    const uid = ajuda.sessao.user_id
    const endereco = dados.endereco
    // O esquema já recusa DDD que não existe; a conferência fica para o tipo.
    const uf = ufDoCelular(dados.celular)
    if (uf === null) return falha('entrada_invalida', { campos: { celular: 'celular_invalido' } })
    const r = await ajuda.sql.chamar('confirm_redemption', {
      p_id: dados.id,
      p_endereco_enc: endereco === undefined ? null : cifrarEndereco(ajuda.cripto(), uid, endereco),
      p_endereco_hash: endereco === undefined ? null : hashDoEndereco(ajuda.sinais(), endereco),
      // O endereço informado sempre vira o do perfil (decisão de 05/11); sem ele, vale o do perfil e nada muda.
      p_salvar_no_perfil: endereco !== undefined,
      p_telefone_enc: ajuda.cripto().cifrar(dados.celular, aadDoCelular(uid)),
      p_uf: uf,
    })
    if (!r.ok) return r
    const lido = CONFIRMADO.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const { id, protocolo, status, confirmado_em, prazo_postagem_ate, endereco_salvo } = lido.data
    return ok<SaidaConfirmarResgate>({
      id,
      protocolo,
      status,
      confirmado_em,
      prazo_postagem_ate,
      endereco_salvo,
      email: mascararEmail(reautenticado.dados),
    })
  },
})
