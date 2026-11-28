/**
 * Saída dos comandos `moderacao` (frente M; S-06): o que pode ir ao terminal, legível ou em `--json`. Os serviços já
 * devolvem nome e CPF mascarados e nunca devolvem caminho de foto; aqui saem ainda a URL assinada (nunca impressa: só
 * "vista" e `expira_em`) e a chave inteira (só os 6 últimos caracteres, CLAUDE.md, Modo de trabalho, item 3).
 */
import { preencher, textosDaModeracao } from '@baly/core/mensagens'
import { TEXTOS_DOS_MOTIVOS_INTERNOS, textoDoSinal } from '@baly/core/moderacao'
import type {
  SaidaDecisao,
  SaidaFicha,
  SaidaFila,
  SaidaFoto,
  SaidaMotivos,
  SaidaReserva,
  SaidaVer,
} from '@baly/core/moderacao'

/** Os 6 últimos caracteres da chave, como a CLI mostra a de terceiros. */
export function chaveCurta(chave: string): string {
  return `…${chave.slice(-6)}`
}

export type VerNaCli = Omit<SaidaVer, 'chave'> & { readonly chave: string }

/** `ver` para o terminal: tudo do contrato, com a chave encurtada ("Copiar chave" é o `--copiar-chave`). */
export function verParaCli(dados: SaidaVer): VerNaCli {
  return { ...dados, chave: chaveCurta(dados.chave) }
}

export interface FotoNaCli {
  readonly foto_id: string
  readonly vista: true
  readonly expira_em: string
}

/** `foto` para o terminal: a URL de 60 s fica de fora, sempre. */
export function fotoParaCli(fotoId: string, dados: SaidaFoto): FotoNaCli {
  return { foto_id: fotoId, vista: true, expira_em: dados.expira_em }
}

/** Faixas do contrato §1.3: baixo (< 30), médio (30 a 39), alto (≥ 40, limiar em parâmetro). Só rótulo de tela. */
export function rotuloDoRisco(risco: number): string {
  const { baixo, medio, alto } = textosDaModeracao.risco
  return `${risco >= 40 ? alto : risco >= 30 ? medio : baixo} · ${String(risco)}`
}

export function textoDaFila(d: SaidaFila): string {
  const linhas = [`${String(d.total)} na fila`]
  if (d.mais_antigo_em !== null) linhas.push(`Mais antigo: ${d.mais_antigo_em}`)
  for (const { sinal, quantidade } of d.por_sinal) {
    linhas.push(`  ${sinal.padEnd(24)} ${String(quantidade).padStart(5)}`)
  }
  return linhas.join('\n')
}

export function textoDaReserva(d: SaidaReserva): string {
  return `${d.protocolo} reservado para você até ${d.reservado_ate}. Veja com: pnpm cli moderacao ver --id ${String(d.id)}`
}

export function textoDoVer(d: VerNaCli): string {
  const p = d.participante
  const loja = [d.loja.nome, d.loja.cidade].filter((parte) => parte !== null).join(' · ')
  const linhas = [
    `${d.protocolo} · ${p.nome} · CPF ${p.cpf}${p.uf === null ? '' : ` · ${p.uf}`} · ${rotuloDoRisco(d.risco)}`,
    `Conta há ${String(p.conta_dias)} dias (e-mail confirmado há ${String(p.email_confirmado_dias)}) · ` +
      `${String(p.cupons_aprovados)} cupons aprovados`,
    `Loja ${d.loja.cnpj}${loja === '' ? '' : ` · ${loja}`} · ${d.loja.uf} · emissão ${d.emissao} · chave ${d.chave}`,
    `Enviado em ${d.enviado_em}${d.reenvio_de === null ? '' : ` · reenvio de ${d.reenvio_de}`} · reservado até ${d.reservado_ate}`,
    '',
    'Itens declarados:',
    ...d.itens.map(
      (i) =>
        `  ${i.sku.padEnd(8)} ${`${i.nome} ${i.embalagem}`.padEnd(32)} ${String(i.qtd).padStart(3)} × ` +
        `${String(i.pontos_unit)} = ${String(i.pontos)}${i.acima_limite ? ' (acima do limite)' : ''}`,
    ),
    `Total: ${String(d.pontos_declarados)} pontos${d.teto === null ? '' : ` (limitado de ${String(d.teto.de)} para ${String(d.teto.para)})`}`,
    '',
    'Sinais:',
    ...(d.sinais.length === 0
      ? ['  nenhum']
      : d.sinais.map((s) => `  ${s.gravidade === 'alerta' ? '!' : 'i'} ${textoDoSinal(s.codigo, s.params)}`)),
    '',
    `Página oficial: ${d.pagina.obrigatoria ? 'OBRIGATÓRIA' : 'opcional'} · ${d.pagina.url ?? textosDaModeracao.pagina_sem_endereco}`,
    'Registre o resultado no decidir: --pagina confere | diverge | nao_consegui',
    `Fotos: ${d.fotos.map((f) => `${String(f.ordem)}) ${f.foto_id}`).join(' · ')}`,
    `Abra antes de decidir: pnpm cli moderacao foto --id ${String(d.id)} --foto <foto_id>`,
  ]
  return linhas.join('\n')
}

export function textoDaFoto(d: FotoNaCli, destino: 'nenhum' | 'salva' | 'aberta'): string {
  const onde =
    destino === 'salva'
      ? ' Salva no arquivo indicado.'
      : destino === 'aberta'
        ? ' Aberta no visualizador do sistema.'
        : ' Use --abrir ou --salvar <arquivo.jpg> para vê-la.'
  return `Foto ${d.foto_id} vista (a URL de 60 s não é impressa; vale até ${d.expira_em}).${onde}`
}

export function textoDaFicha(d: SaidaFicha): string {
  const p = d.participante
  const situacao = (s: keyof typeof textosDaModeracao.situacao) => textosDaModeracao.situacao[s]
  return [
    `${p.nome} · CPF ${p.cpf} · ${situacao(p.situacao)} · conta há ${String(p.conta_dias)} dias · ` +
      `${String(p.cupons_aprovados)} cupons aprovados`,
    `E-mail: ${p.email ?? 'Não cadastrado'} · Celular: ${p.celular ?? 'Não cadastrado'}`,
    '',
    'Cupons:',
    ...d.cupons.itens.map(
      (c) =>
        `  ${c.protocolo.padEnd(10)} ${c.enviado_em} ${c.status.padEnd(10)} ${String(c.pontos).padStart(4)} pts · ` +
        `risco ${String(c.risco)}${c.sinais.length === 0 ? '' : ` · ${c.sinais.join(', ')}`}`,
    ),
    ...(d.cupons.proximo_cursor === null ? [] : [`  Mais: --cursor ${d.cupons.proximo_cursor}`]),
    '',
    'Contas ligadas:',
    ...(d.contas_ligadas.length === 0
      ? ['  nenhuma']
      : d.contas_ligadas.map(
          (l) =>
            `  ${l.nome} · ${textosDaModeracao.ligacao[l.ligacao]} · ${situacao(l.situacao)} · ` +
            `${String(l.cupons_aprovados)} cupons aprovados`,
        )),
  ].join('\n')
}

export function textoDosMotivos(d: SaidaMotivos): string {
  return d
    .map(
      (m) =>
        `  ${String(m.id).padStart(3)}  ${m.texto}${m.permite_reenvio ? ' · permite reenvio' : ''}` +
        (m.sinaliza_conta ? ' · sinaliza a conta' : ''),
    )
    .join('\n')
}

export type DecisaoPedida = 'aprovar' | 'corrigir' | 'reprovar' | 'liberar'

export function textoDaDecisao(d: SaidaDecisao, pedida: DecisaoPedida): string {
  const protocolo = `C-${String(d.id)}`
  const n = d.pontos_creditados
  if (pedida === 'liberar') return preencher(textosDaModeracao.ok_cupom_liberado, { protocolo })
  if (pedida === 'reprovar') {
    const reenvio = d.permite_reenvio === true ? ' (pode reenviar com foto nova)' : ''
    // S-24: o motivo interno que ficou gravado (só a equipe vê).
    const interno =
      d.motivo_interno === undefined ? '' : ` · motivo interno: ${TEXTOS_DOS_MOTIVOS_INTERNOS[d.motivo_interno]}`
    return `${preencher(textosDaModeracao.ok_cupom_reprovado, { protocolo })}${reenvio}${interno}`
  }
  if (pedida === 'corrigir') {
    return preencher(textosDaModeracao.ok_cupom_corrigido, { protocolo, n })
  }
  return preencher(textosDaModeracao.ok_cupom_aprovado, { protocolo, n })
}
