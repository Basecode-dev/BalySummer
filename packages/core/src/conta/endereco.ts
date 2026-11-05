import { z } from 'zod'
import { falha, ok } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import { cifrarEndereco, decifrarEndereco, hashDoEndereco, resumoDoEndereco } from '../resgate/endereco.ts'
import type { EnderecoDecifrado } from '../resgate/endereco.ts'
import { entradaDefinirEndereco, saidaDefinirEndereco, saidaEnderecoDoPerfil } from '../resgate/esquemas.ts'
import type { SaidaDefinirEndereco, SaidaEnderecoDoPerfil } from '../resgate/esquemas.ts'
import { entradaVazia } from './esquemas.ts'
import { reautenticar } from './reautenticacao.ts'

/**
 * Endereço de entrega no perfil (S-09; regulamento 9.6.1: "manter atualizado na plataforma"). Desde a resgate_confirmado
 * (regulamento 8.6.1), ele só pré-preenche o resgate: cada brinde `disponivel` vai para a logística quando o participante
 * confirma o resgate (`resgate.confirmar`), com o endereço do perfil ou outro. O endereço é cifrado e o HMAC calculado
 * só aqui, com a AAD do dono (`redemptions.endereco_enc:<uid>`), a mesma das concessões: o banco copia a cifra para o
 * brinde confirmado sem decifrar. Para o participante, só o resumo mascarado.
 */

/** Trocas de endereço por participante por hora (contadas aqui: a recusa lançada desfaria o contador do banco). */
export const ENDERECOS_POR_HORA = 10

const DO_PERFIL = z.object({ endereco_enc: z.string().nullable(), atualizado_em: z.string().nullable() })

/** `conta endereco` (ler): `{ cadastrado, resumo, atualizado_em }`; cifra que não abre → resumo nulo (registrado). */
export const endereco = servico({
  nome: 'conta.endereco',
  entrada: entradaVazia,
  saida: saidaEnderecoDoPerfil,
  executar: async (_dados, ajuda) => {
    const r = await ajuda.sql.chamar('profile_address')
    if (!r.ok) return r
    const lido = DO_PERFIL.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const { endereco_enc, atualizado_em } = lido.data
    if (endereco_enc === null)
      return ok<SaidaEnderecoDoPerfil>({ cadastrado: false, resumo: null, atualizado_em: null })
    const decifrado: EnderecoDecifrado | null = decifrarEndereco(ajuda.cripto(), ajuda.sessao.user_id, endereco_enc)
    if (decifrado === null) ajuda.registrar('endereco_nao_decifrado')
    return ok<SaidaEnderecoDoPerfil>({
      cadastrado: true,
      resumo: decifrado === null ? null : resumoDoEndereco(decifrado),
      atualizado_em,
    })
  },
})

const GRAVADO = z.object({
  ok: z.literal(true),
  atualizado_em: z.string(),
  brindes_liberados: z.int().min(0),
  brindes_atualizados: z.int().min(0),
})

/**
 * `conta endereco definir` (S-09), na ordem: (1) Turnstile `endereco`, validado pelo serviço; (2) a senha de novo,
 * conferida pelo Auth com o e-mail da conta (bloqueio de 5 erros em 15 min); (3) endereço cifrado e HMAC aqui; (4)
 * `set_profile_address`, que trava o perfil e grava (nenhum brinde muda: `brindes_liberados` e `brindes_atualizados`
 * vêm sempre 0). Conta bloqueada → `conta_restrita`. A senha nunca sai; o endereço volta só como resumo mascarado.
 */
export const definirEndereco = servico({
  nome: 'conta.definirEndereco',
  entrada: entradaDefinirEndereco,
  saida: saidaDefinirEndereco,
  erros: ['senha_incorreta', 'acesso_bloqueado', 'endereco_incompleto', 'conta_restrita'],
  turnstile: 'endereco',
  semSessao: ['login_check_srv', 'login_fail_srv'],
  limite: (_dados, { sessao }) => [
    { uso: 'endereco', valor: sessao.user_id, maximo: ENDERECOS_POR_HORA, janela_s: 3600 },
  ],
  registrarAcesso: 'conta.definirEndereco',
  executar: async (dados, ajuda) => {
    const reautenticado = await reautenticar(ajuda, dados.senha)
    if (!reautenticado.ok) return reautenticado

    const uid = ajuda.sessao.user_id
    const r = await ajuda.sql.chamar('set_profile_address', {
      p_endereco_enc: cifrarEndereco(ajuda.cripto(), uid, dados.endereco),
      p_endereco_hash: hashDoEndereco(ajuda.sinais(), dados.endereco),
    })
    if (!r.ok) return r
    const lido = GRAVADO.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const { atualizado_em, brindes_liberados, brindes_atualizados } = lido.data
    const { complemento, ...resto } = dados.endereco
    return ok<SaidaDefinirEndereco>({
      resumo: resumoDoEndereco({ ...resto, complemento: complemento ?? null }),
      atualizado_em,
      brindes_liberados,
      brindes_atualizados,
    })
  },
})
