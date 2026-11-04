/**
 * Recusas dos prêmios (faixas) que querem dizer "a lista desta tela ficou velha": o `idem` do formulário já foi usado
 * (P-130) ou a faixa já concedeu brindes (`faixa_com_brindes`, S-09: não se apaga, nem muda a pontuação). A tela
 * mostra o texto que o serviço devolveu e relê a lista (leitura comum, sem auditoria de endereço).
 */
const RELER_NA_FALHA: ReadonlySet<string> = new Set(['idem_reutilizado', 'faixa_com_brindes'])

export function releDepoisDaFalha(erro: string): boolean {
  return RELER_NA_FALHA.has(erro)
}
