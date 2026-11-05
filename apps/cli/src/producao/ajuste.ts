/**
 * Ajustes da produção que o `db push` e o `config push` não fazem, aplicados pelo workflow logo depois deles:
 *
 * 1. Tira o schema `tests` (P-122): a migração `d34_infra` o cria para o pgTAP, e o `tests.sessao()` forja o que
 *    `private.papel` aceita como MFA da equipe. Na produção não roda pgTAP. Cada função sai com `drop function`
 *    (RESTRICT) e o schema com `drop schema` (RESTRICT): se algo da produção depender deles, o passo falha em vez de
 *    apagar em cascata. Nenhuma migração nova pode tocar no schema `tests` (`workflows.test.ts` confere).
 * 2. Liga no Auth o encaminhamento de IP (`Sb-Forwarded-For`: sem ele, os limites por IP do Auth valem para o IP da
 *    Vercel, o site inteiro dividindo 30 cadastros a cada 5 min) e a recusa de senha vazada (HaveIBeenPwned, só no Pro,
 *    P-044). Nenhum dos dois existe no `config.toml` da Supabase CLI 2.119; vão pela Management API.
 */
import type { Sql } from '../banco/executor.ts'
import { ErroDeUso } from '../saida.ts'
import type { AlvoDaProducao } from './alvo.ts'
import { API_DE_GESTAO } from './conferencia.ts'

export async function tirarSchemaTests(sql: Sql): Promise<'removido' | 'ausente'> {
  return sql.begin(async (tx) => {
    await tx`set local lock_timeout = '5s'`
    const [tests] = await tx<{ existe: boolean }[]>`select to_regnamespace('tests') is not null as existe`
    if (tests?.existe !== true) return 'ausente' as const
    await tx.unsafe(`
      do $$
      declare
        v_funcao regprocedure;
      begin
        for v_funcao in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'tests'::regnamespace loop
          execute format('drop function %s restrict', v_funcao);
        end loop;
        drop schema tests restrict;
      end
      $$`)
    return 'removido' as const
  })
}

/** Campos do Auth fora do `config.toml`, sempre com o mesmo valor (o passo pode rodar de novo sem efeito). */
export const PROTECOES_DO_AUTH = { security_sb_forwarded_for_enabled: true, password_hibp_enabled: true } as const

export async function ligarProtecoesDoAuth(alvo: AlvoDaProducao, token: string, buscar: typeof fetch = fetch) {
  const resposta = await buscar(`${API_DE_GESTAO}/${alvo.ref}/config/auth`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(PROTECOES_DO_AUTH),
  })
  // A resposta traz a configuração inteira do Auth: não é lida nem impressa.
  await resposta.body?.cancel()
  if (!resposta.ok) {
    throw new ErroDeUso(
      `A Management API recusou ligar o encaminhamento de IP e a senha vazada (HTTP ${String(resposta.status)}). A senha vazada exige o plano Pro.`,
    )
  }
}
