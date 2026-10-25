import { z } from 'zod'
import type { RespostaSql } from '../db/dbAdmin.ts'

/**
 * `job limpar-pendentes` (S-01, S01-16; P-070): apaga do Auth os usuários que não viraram participante nem equipe.
 * `signup_pending_expired(p_limite)` (exceção declarada da D34, sem sessão) devolve até N usuários criados há mais de
 * 24 h sem perfil, sem papel e sem pendente válido, e apaga os pendentes vencidos deles; o usuário do Auth sai pela
 * API de administração, nunca por SQL. Poupa quem tem convite aberto (< 24 h, AC-27), conferido de novo no Auth.
 *
 * **Caso de borda (P-070):** quem se cadastrou, não confirmou e deixou o pendente vencer continua no Auth até este job
 * rodar. Nesse intervalo, um novo `conta criar` com o mesmo e-mail responde "ok" (resposta única, sem enumeração),
 * mas o `signUp` devolve o usuário antigo, o `signup_pending_save` o recusa (`usuario_invalido`, criado há mais de
 * 5 min) e nada é gravado; o `conta confirmar` seguinte responde `cadastro_expirado`. A pessoa só se cadastra depois
 * da limpeza. Tratamento: rodar este job de hora em hora (na integração, um cron da Vercel; na semana, à mão),
 * o que limita a janela a ~1 h depois das 24 h do pendente. Apagar o usuário antigo dentro do `conta criar` (um
 * caminho anônimo) foi descartado: só o job, com a lista do banco, decide quem sai.
 */

/** O que o job usa do Auth de administração (injetável nos testes). */
export interface AdminDaLimpeza {
  getUserById(id: string): Promise<{
    data: { user: { invited_at?: string | undefined } | null }
    error: { status?: number | undefined; code?: string | undefined } | null
  }>
  deleteUser(id: string): Promise<{ error: { status?: number | undefined; code?: string | undefined } | null }>
}

export interface DependenciasDaLimpeza {
  rpc(funcao: string, args: Readonly<Record<string, unknown>>): Promise<RespostaSql>
  readonly admin: AdminDaLimpeza
}

export interface ResultadoDaLimpeza {
  readonly encontrados: number
  readonly apagados: number
  readonly poupados: number
  readonly falhas: number
}

const CONVITE_ABERTO_MS = 24 * 3600_000
const RESPOSTA = z.object({ usuarios: z.array(z.uuid()) })

/**
 * Um lote. `ensaiar`: só conta quem seria apagado (a função do banco ainda remove os pendentes **já vencidos**
 * desses usuários, que o `pg_cron` removeria de qualquer jeito; nenhum usuário do Auth é apagado).
 */
export async function limparPendentes(
  deps: DependenciasDaLimpeza,
  opcoes: { readonly limite?: number; readonly ensaiar?: boolean },
): Promise<ResultadoDaLimpeza> {
  const limite = Math.min(Math.max(Math.trunc(opcoes.limite ?? 100), 1), 1000)
  const r = await deps.rpc('signup_pending_expired', { p_limite: limite })
  // Só o SQLSTATE: a mensagem do banco pode trazer dado da linha.
  if (r.error !== null) throw new Error(`signup_pending_expired: sqlstate ${r.error.code ?? '?'}`)
  const { usuarios } = RESPOSTA.parse(r.data)
  if (opcoes.ensaiar === true) return { encontrados: usuarios.length, apagados: 0, poupados: 0, falhas: 0 }

  let apagados = 0
  let poupados = 0
  let falhas = 0
  for (const id of usuarios) {
    const atual = await deps.admin.getUserById(id)
    if (atual.error !== null && atual.error.status !== 404) {
      falhas++
      continue
    }
    const convidadoEm = Date.parse(atual.data.user?.invited_at ?? '')
    if (Number.isFinite(convidadoEm) && Date.now() - convidadoEm < CONVITE_ABERTO_MS) {
      poupados++
      continue
    }
    if (atual.data.user === null) continue
    const apagado = await deps.admin.deleteUser(id)
    if (apagado.error === null || apagado.error.status === 404) apagados++
    else falhas++
  }
  return { encontrados: usuarios.length, apagados, poupados, falhas }
}
