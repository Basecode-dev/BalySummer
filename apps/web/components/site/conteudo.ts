/**
 * Textos do site tirados do **regulamento oficial** (PDF publicado em `/regulamento.pdf`, sem nenhuma alteração; S-09,
 * decisão 6). Cada trecho repete o que o regulamento diz e cita a cláusula; nada de regra a mais (sem prazo de análise,
 * sem limite por dia, sem estoque, sem "esgotado", sem "aleatório" ligado a quem recebe). Mudou o regulamento, muda
 * aqui (e só aqui).
 */

/** Nome oficial da campanha (cláusula 1.2). */
export const CAMPANHA = 'Baly Energia Boa Sempre Volta'

/** Título da aba: `<página> · <campanha>` (o modelo do layout raiz ainda diz "Vai de Baly"). */
export function tituloDaPagina(pagina: string): { readonly absolute: string } {
  return { absolute: `${pagina} · ${CAMPANHA}` }
}

/** Compras, cadastro das notas e acúmulo de pontos (cláusula 4.1; o cadastro encerra em 28/02/2027, 12.6). */
export const PERIODO = { inicio: '05/11/2026', fim: '28/02/2027' } as const

/** Promotora (cláusula 1). */
export const PROMOTORA = {
  razao: 'Bebidas Grassi do Brasil Ltda.',
  cnpj: '01.731.172/0001-06',
  endereco: 'Rodovia BR 101, nº 3378, Km 344, São Cristóvão, Tubarão/SC, CEP 88703-105',
} as const

/**
 * Política de privacidade: ainda não existe documento publicado (P-172, pendente com a Baly). Quando houver, entra aqui
 * (ou num campo do `regras`) e o link aparece no rodapé e no aceite do cadastro; até lá, nenhum link é mostrado.
 */
export const POLITICA_DE_PRIVACIDADE_URL: string | null = null

/** Regulamento oficial, publicado sem nenhuma alteração (S-09, decisão 6). */
export const REGULAMENTO_PDF = { href: '/regulamento.pdf', tamanho: 'PDF, 230 KB' } as const

/** Limite de pontos por CPF em toda a campanha (cláusulas 2.4 e 6.6). */
export const LIMITE_DE_PONTOS = 200

export type ArteDoBrinde = 'ioios' | 'energito' | 'cooler' | 'caixa'

export interface Faixa {
  readonly pontos: number
  /** Como na tabela da cláusula 8.2 e no Anexo II. */
  readonly brinde: string
  readonly arte: ArteDoBrinde
}

/** As 8 faixas e brindes (cláusula 8.2 e Anexo II), na ordem do regulamento. */
export const FAIXAS: readonly Faixa[] = [
  { pontos: 30, brinde: '01 ioiô Baly', arte: 'ioios' },
  { pontos: 45, brinde: '01 FD Baly Limão + 01 Energito', arte: 'energito' },
  { pontos: 60, brinde: '01 ioiô Baly', arte: 'ioios' },
  { pontos: 75, brinde: '01 FD Baly + 01 Cooler', arte: 'cooler' },
  { pontos: 90, brinde: '01 ioiô Baly', arte: 'ioios' },
  { pontos: 120, brinde: '01 ioiô Baly', arte: 'ioios' },
  { pontos: 150, brinde: '01 ioiô Baly', arte: 'ioios' },
  { pontos: 200, brinde: '01 Kit Caixa Baly Verão', arte: 'caixa' },
]

/** Fotos dos brindes (artes do colega; meramente ilustrativas). */
export const ARTES_DOS_BRINDES: Readonly<Record<ArteDoBrinde, { src: string; largura: number; altura: number }>> = {
  ioios: { src: '/img/premios/lista-ioios.webp', largura: 407, altura: 560 },
  energito: { src: '/img/premios/lista-energito.webp', largura: 346, altura: 560 },
  cooler: { src: '/img/premios/lista-mini-cooler.webp', largura: 310, altura: 560 },
  caixa: { src: '/img/premios/lista-frasqueira.webp', largura: 1000, altura: 453 },
}

/** Regras dos brindes, cada uma com a cláusula de onde saiu. */
export const REGRAS_DOS_BRINDES: readonly { readonly texto: string; readonly clausula: string }[] = [
  {
    texto:
      'Os brindes são concedidos automaticamente, depois da validação das notas fiscais e da confirmação dos requisitos de participação. Não é preciso pedir resgate.',
    clausula: '8.1 e 8.7',
  },
  {
    texto:
      'Os brindes são cumulativos e progressivos: um brinde por faixa atingida, uma única vez por CPF, em toda a campanha.',
    clausula: '8.2.1 e 8.2.3',
  },
  {
    texto:
      'Se os pontos de uma vez alcançarem duas ou mais faixas, você tem direito a todos os brindes das faixas alcançadas, inclusive as intermediárias.',
    clausula: '8.2.2',
  },
  {
    texto:
      'A concessão dos brindes não desconta os pontos: eles continuam na sua conta para você acompanhar a evolução até 200 pontos.',
    clausula: '8.8',
  },
  {
    texto: 'Com 200 pontos, você tem direito aos 8 brindes, um de cada faixa.',
    clausula: '8.9',
  },
  {
    texto:
      'Os ioiôs das faixas de 30, 60, 90, 120 e 150 pontos são do mesmo modelo e mudam só na cor, definida pela Promotora, sem escolha pelo participante. São até 5 ioiôs por participante, um por faixa.',
    clausula: '8.3 e 8.4',
  },
  {
    texto: `Cada participante acumula até ${String(LIMITE_DE_PONTOS)} pontos em toda a campanha.`,
    clausula: '6.6',
  },
  {
    texto:
      'A postagem é feita em até 30 dias corridos depois da confirmação da faixa, pelos Correios ou por empresa de logística, sem nenhum custo de frete para você.',
    clausula: '9.1, 9.2 e 9.5',
  },
  {
    texto: 'Mantenha seu endereço completo e atualizado na plataforma para receber os brindes.',
    clausula: '9.6',
  },
  {
    texto: 'Os brindes não podem ser trocados por dinheiro nem transferidos a terceiros.',
    clausula: '8.10',
  },
]

/** Os 5 passos da participação (cláusulas 5.2, 6.4 e 8.7). */
export const PASSOS: readonly { readonly titulo: string; readonly texto: string }[] = [
  {
    titulo: 'Compre Baly',
    texto: `Compre produtos Baly participantes de ${PERIODO.inicio} a ${PERIODO.fim}, em qualquer loja física ou virtual do Brasil, e guarde a nota fiscal.`,
  },
  {
    titulo: 'Cadastre a nota fiscal',
    texto: 'Na sua conta, cadastre a nota fiscal da compra com uma foto e marque os produtos Baly comprados.',
  },
  {
    titulo: 'A equipe confere',
    texto: 'Um auditor analisa a nota fiscal e valida os produtos participantes.',
  },
  {
    titulo: 'Os pontos entram',
    texto: 'Com a nota validada, os pontos entram na sua conta: 1, 2 ou 3 pontos por unidade, conforme o produto.',
  },
  {
    titulo: 'Brindes automáticos',
    texto: 'A cada faixa de pontos atingida, o brinde é seu, sem pedir resgate e sem descontar pontos.',
  },
]

export interface Pergunta {
  readonly pergunta: string
  readonly resposta: string
  readonly clausula: string
}

/** Dúvidas frequentes: só o que o regulamento diz. */
export const DUVIDAS: readonly Pergunta[] = [
  {
    pergunta: 'Quem pode participar?',
    resposta:
      'Pessoas físicas maiores de 18 anos, residentes e domiciliadas no Brasil, com CPF. É permitida uma conta por CPF.',
    clausula: '5.1 e 5.4',
  },
  {
    pergunta: 'Qual é o período da campanha?',
    resposta: `Compras, cadastro das notas fiscais e acúmulo de pontos de ${PERIODO.inicio} a ${PERIODO.fim}. Só valem notas fiscais de compras feitas e cadastradas nesse período.`,
    clausula: '4.1 e 4.2',
  },
  {
    pergunta: 'Onde posso comprar?',
    resposta:
      'Em qualquer estabelecimento, físico ou virtual, localizado no Brasil, que venda os produtos participantes e emita documento fiscal válido. A loja não precisa aderir à campanha.',
    clausula: '3.1 e 3.2',
  },
  {
    pergunta: 'Quais produtos participam?',
    resposta:
      'Só os produtos Baly listados no Anexo I do regulamento, nas apresentações e sabores indicados. Produtos fora da lista não geram pontos, mesmo sendo da marca Baly.',
    clausula: '6.1 e 6.8',
  },
  {
    pergunta: 'Quando os pontos entram na minha conta?',
    resposta:
      'Depois da validação da nota fiscal. A compra, sozinha, não gera pontos: é preciso cadastrar a nota fiscal e ela ser validada.',
    clausula: '5.5 e 6.4',
  },
  {
    pergunta: 'Os pontos são descontados quando recebo um brinde?',
    resposta:
      'Não. Os pontos continuam na sua conta. Cada faixa atingida dá direito a um brinde, e com 200 pontos você tem direito aos 8 brindes.',
    clausula: '8.8 e 8.9',
  },
  {
    pergunta: 'Preciso pedir o resgate dos brindes?',
    resposta:
      'Não. Os brindes são concedidos automaticamente depois da validação das notas fiscais e da confirmação dos requisitos de participação.',
    clausula: '8.1 e 8.7',
  },
  {
    pergunta: 'Existe limite de pontos?',
    resposta:
      'Sim: até 200 pontos por CPF em toda a campanha. Se uma nota fiscal passar desse limite, só os pontos que completam os 200 são creditados, e o excedente é desconsiderado.',
    clausula: '6.6 e 6.9',
  },
  {
    pergunta: 'Como recebo os brindes?',
    resposta:
      'Pelos Correios ou por empresa de logística, no endereço cadastrado, com postagem em até 30 dias corridos depois da confirmação da faixa e sem custo de frete. Mantenha seu endereço atualizado.',
    clausula: '9.1, 9.2, 9.5 e 9.6',
  },
  {
    pergunta: 'Posso cadastrar a mesma nota fiscal mais de uma vez?',
    resposta: 'Não. Cada nota fiscal pode ser cadastrada uma única vez, qualquer que seja o CPF.',
    clausula: '7.2',
  },
  {
    pergunta: 'Por que guardar a nota fiscal?',
    resposta:
      'Porque a Promotora pode pedir informações complementares ou a nota fiscal original, física ou eletrônica, para conferir a participação.',
    clausula: '5.2 e 7.4',
  },
  {
    pergunta: 'Os pontos valem dinheiro?',
    resposta:
      'Não. Os pontos não têm valor monetário e não podem ser convertidos em dinheiro. Os brindes também não podem ser trocados por dinheiro.',
    clausula: '12.5 e 8.10',
  },
  {
    pergunta: 'Como meus dados pessoais são usados?',
    resposta:
      'A Promotora trata os dados para operar a campanha: cadastro, validação das notas fiscais, controle dos pontos, concessão e entrega dos brindes, prevenção a fraudes e atendimento, conforme a Lei Geral de Proteção de Dados (LGPD).',
    clausula: '11.1 e 11.2',
  },
]

/**
 * Quais documentos fiscais valem: o regulamento aceita "documento fiscal válido" de loja física ou virtual (3.1, 7.3);
 * o sistema aceita os modelos de `regras.modelos_aceitos` (NFC-e e NF-e desde a R1). Sem a leitura, a pergunta some.
 */
export function perguntaDosDocumentos(modelos: readonly string[]): Pergunta | null {
  const partes = [
    modelos.includes('nfce') ? 'a NFC-e (o cupom fiscal eletrônico do caixa)' : null,
    modelos.includes('nfe') ? 'a NF-e (a nota fiscal eletrônica, comum nas compras on-line)' : null,
  ].filter((parte) => parte !== null)
  if (partes.length === 0) return null
  return {
    pergunta: 'Quais documentos fiscais valem?',
    resposta: `Documento fiscal válido de compra feita no Brasil, em loja física ou virtual: ${partes.join(' ou ')}. Cada documento pode ser cadastrado uma única vez.`,
    clausula: '3.1, 7.2 e 7.3',
  }
}

/** As dúvidas da página, com a dos documentos logo depois de "Onde posso comprar?". */
export function montarDuvidas(modelos: readonly string[]): readonly Pergunta[] {
  const documentos = perguntaDosDocumentos(modelos)
  if (documentos === null) return DUVIDAS
  const depois = DUVIDAS.findIndex((d) => d.pergunta === 'Onde posso comprar?') + 1
  return [...DUVIDAS.slice(0, depois), documentos, ...DUVIDAS.slice(depois)]
}

/** Pontos por unidade (cláusula 6.2), em palavras do regulamento. */
export const CRITERIOS_DE_PONTOS: readonly { readonly pontos: 1 | 2 | 3; readonly texto: string }[] = [
  {
    pontos: 3,
    texto:
      'Baly Limão ou Tradicional (inclusive Tradicional Sem Açúcar), nas apresentações do Anexo I, e Baly Kids Limão.',
  },
  {
    pontos: 2,
    texto:
      'Latas de 250 ml ou 473 ml dos demais sabores (inclusive sem açúcar), Baly Kids (exceto Limão), Baly Pro e Baly Free.',
  },
  {
    pontos: 1,
    texto: 'Garrafas de 1 litro ou 2 litros dos demais sabores (inclusive sem açúcar).',
  },
]
