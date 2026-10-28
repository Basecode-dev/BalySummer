// Front PROVISÓRIO de aceite do backend do Vai de Baly (apps/aceite). Só no desenvolvimento; será descartado.
// JavaScript do navegador, sem framework e sem CDN. Regra: nada que veio da CLI entra como HTML (só textContent).

const TOKEN = document.querySelector('meta[name="aceite-token"]')?.getAttribute('content') ?? ''
const conteudo = document.getElementById('conteudo')
const barraRodando = document.getElementById('rodando')
const situacaoDoAlvo = document.getElementById('alvo-situacao')

let TEXTOS = null
let alvoOk = true
/** O comando que esta aba mandou rodar (os botões ficam desligados enquanto isso). */
let rodandoAqui = null
/** A sequência "rodar todas as fases" em andamento (os botões ficam desligados entre uma fase e outra). */
let sequenciaAtiva = false

// ── DOM ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Cria um elemento. `texto` vira textContent; `on…` vira evento; o resto vira atributo. Filhos: nós ou textos. */
function el(tag, props = {}, ...filhos) {
  const no = document.createElement(tag)
  for (const [chave, valor] of Object.entries(props)) {
    if (valor === undefined || valor === null || valor === false) continue
    if (chave === 'class') no.className = valor
    else if (chave === 'texto') no.textContent = valor
    else if (chave.startsWith('on')) no.addEventListener(chave.slice(2), valor)
    else no.setAttribute(chave, valor === true ? '' : String(valor))
  }
  for (const filho of filhos.flat(Infinity)) {
    if (filho === undefined || filho === null || filho === false) continue
    no.append(filho instanceof Node ? filho : String(filho))
  }
  return no
}

/** Como `no.append`, mas ignora nulo, indefinido e falso (o `append` do DOM os escreveria como texto). */
function anexar(no, ...filhos) {
  for (const filho of filhos.flat(Infinity)) {
    if (filho !== undefined && filho !== null && filho !== false) no.append(filho)
  }
  return no
}

const limpar = (no) => {
  while (no.firstChild) no.firstChild.remove()
  return no
}

const paragrafos = (lista) => lista.map((t) => el('p', { texto: t }))

function codigo(texto) {
  return el('code', { class: 'comando', texto })
}

// ── Formatação ──────────────────────────────────────────────────────────────────────────────────────────────────

const DATA_HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  dateStyle: 'short',
  timeStyle: 'short',
})
const DATA = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short' })

function duracao(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '—'
  if (ms < 1000) return `${String(ms)} ms`
  const s = ms / 1000
  if (s < 60) return `${s.toFixed(1).replace('.', ',')} s`
  const min = Math.floor(s / 60)
  return `${String(min)} min ${String(Math.round(s % 60)).padStart(2, '0')} s`
}

function relogio(ms) {
  const total = Math.max(0, Math.floor(ms / 1000))
  return `${String(Math.floor(total / 60))}:${String(total % 60).padStart(2, '0')}`
}

const quando = (iso) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : DATA_HORA.format(d)
}

// ── Registro local do aceite (só neste navegador) ───────────────────────────────────────────────────────────────

const CHAVE_DO_REGISTRO = 'aceite-baly.v1'

function lerRegistro() {
  try {
    const texto = localStorage.getItem(CHAVE_DO_REGISTRO)
    const lido = texto === null ? null : JSON.parse(texto)
    const r = lido !== null && typeof lido === 'object' && !Array.isArray(lido) ? lido : {}
    return {
      nome: typeof r.nome === 'string' ? r.nome : '',
      observacoes: typeof r.observacoes === 'string' ? r.observacoes : '',
      roteiros: r.roteiros !== null && typeof r.roteiros === 'object' ? r.roteiros : {},
      ataques: r.ataques !== null && typeof r.ataques === 'object' ? r.ataques : {},
    }
  } catch {
    return { nome: '', observacoes: '', roteiros: {}, ataques: {} }
  }
}

function gravarRegistro(registro) {
  try {
    localStorage.setItem(CHAVE_DO_REGISTRO, JSON.stringify(registro))
    return true
  } catch {
    return false
  }
}

function alterarRegistro(alterar) {
  const registro = lerRegistro()
  alterar(registro)
  return gravarRegistro(registro)
}

/** Guarda o resultado de um roteiro ou fase de ataque para o checklist do aceite. */
function registrarResultado(id, vista) {
  const r = vista.resultado
  if (r === null || r === undefined) return
  const json = r.json
  const quem = lerRegistro().nome.trim() || '(sem nome)'
  const base = { execucao: vista.execucao, quando: vista.iniciada_em, quem, ms: r.ms }
  if (id.startsWith('roteiro-')) {
    const passos = Array.isArray(json?.passos) ? json.passos : []
    alterarRegistro((reg) => {
      reg.roteiros[id] = {
        ...base,
        ok: r.codigo_saida === 0 && json?.ok === true,
        passos_ok: passos.filter((p) => p.estado === 'ok').length,
        passos_total: passos.length,
      }
    })
  } else if (id.startsWith('ataque-')) {
    const contagem = contarAtaque(json)
    alterarRegistro((reg) => {
      reg.ataques[id] = { ...base, ok: veredictoDoAtaque(r), ...contagem }
    })
  }
}

// ── API do servidor local ───────────────────────────────────────────────────────────────────────────────────────

async function api(caminho, { metodo = 'GET', corpo } = {}) {
  const cabecalhos = { 'X-Aceite-Token': TOKEN }
  if (corpo !== undefined) cabecalhos['Content-Type'] = 'application/json'
  const resposta = await fetch(caminho, {
    method: metodo,
    headers: cabecalhos,
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
    cache: 'no-store',
    credentials: 'same-origin',
  })
  let dados = null
  try {
    dados = await resposta.json()
  } catch {
    dados = null
  }
  return { status: resposta.status, dados }
}

const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const MENSAGENS_DO_SERVIDOR = {
  ocupado: 'Já há um comando rodando. Espere ele terminar (veja o quadro "Rodando agora" no menu).',
  alvo_recusado: 'O servidor recusou: o arquivo de ambiente não aponta para o projeto de desenvolvimento.',
  comando_desconhecido: 'Comando fora da lista do front.',
  cep_invalido: 'CEP inválido: use 8 números, com ou sem hífen (ex.: 01001-000).',
  parametros_invalidos: 'Parâmetros inválidos.',
  token_recusado: 'O servidor foi reiniciado: recarregue a página (F5).',
}

/** Acompanha uma execução até o fim, chamando `aoAtualizar` a cada segundo. */
async function acompanhar(execucao, aoAtualizar) {
  for (;;) {
    let r
    try {
      r = await api(`/api/execucao/${execucao}`)
    } catch {
      return { erro: 'O servidor local não respondeu. Ele ainda está rodando no terminal?' }
    }
    if (r.status !== 200 || r.dados === null) {
      return { erro: MENSAGENS_DO_SERVIDOR[r.dados?.erro] ?? `O servidor respondeu ${String(r.status)}.` }
    }
    aoAtualizar(r.dados)
    if (r.dados.estado === 'terminou') return { vista: r.dados }
    await esperar(1000)
  }
}

/** Manda rodar um comando da lista branca e acompanha até o fim. Registra o resultado no checklist. */
async function rodar(id, parametros, aoAtualizar) {
  rodandoAqui = id
  atualizarBotoes()
  try {
    let r
    try {
      r = await api('/api/executar', { metodo: 'POST', corpo: parametros === undefined ? { id } : { id, parametros } })
    } catch {
      return { erro: 'O servidor local não respondeu. Ele ainda está rodando no terminal?' }
    }
    if (r.status !== 202) {
      const codigoDoErro = r.dados?.erro
      return {
        erro: r.dados?.mensagem ?? MENSAGENS_DO_SERVIDOR[codigoDoErro] ?? `O servidor respondeu ${String(r.status)}.`,
      }
    }
    const fim = await acompanhar(r.dados.execucao, aoAtualizar)
    if (fim.vista !== undefined) registrarResultado(id, fim.vista)
    return fim
  } finally {
    rodandoAqui = null
    atualizarBotoes()
    atualizarEstado()
  }
}

/** Se o comando já rodou (ou está rodando) desde que o servidor subiu, devolve o id da execução mais recente. */
async function ultimaExecucao(id) {
  try {
    const r = await api('/api/estado')
    return r.dados?.ultimas?.[id] ?? null
  } catch {
    return null
  }
}

/**
 * Volta a acompanhar a última execução de um comando (a página foi trocada ou recarregada no meio). Se ela ainda estava
 * rodando, o resultado vai para o checklist; um resultado antigo só é mostrado (não volta a um checklist limpo).
 */
async function retomar(id, execucao, atualizar) {
  let estavaRodando = null
  const fim = await acompanhar(execucao, (vista) => {
    if (estavaRodando === null) estavaRodando = vista.estado === 'rodando'
    atualizar(vista)
  })
  if (fim.vista !== undefined && estavaRodando === true) registrarResultado(id, fim.vista)
  return fim
}

function atualizarBotoes() {
  const desligar = rodandoAqui !== null || sequenciaAtiva || !alvoOk
  for (const botao of document.querySelectorAll('button[data-rodar]')) botao.disabled = desligar
}

async function atualizarEstado() {
  let r
  try {
    r = await api('/api/estado')
  } catch {
    situacaoDoAlvo.textContent = 'Servidor local fora do ar: suba de novo com "pnpm aceite".'
    situacaoDoAlvo.className = 'faixa-situacao faixa-erro'
    return
  }
  if (r.status !== 200 || r.dados === null) {
    situacaoDoAlvo.textContent = MENSAGENS_DO_SERVIDOR[r.dados?.erro] ?? 'Servidor local com problema.'
    situacaoDoAlvo.className = 'faixa-situacao faixa-erro'
    return
  }
  const { alvo, ocupado, projeto } = r.dados
  document.getElementById('projeto-alvo').textContent = projeto
  alvoOk = alvo.ok === true
  situacaoDoAlvo.textContent = alvoOk ? 'Trava do dev: ✓ conferida' : `Atenção: ${alvo.motivo}`
  situacaoDoAlvo.className = alvoOk ? 'faixa-situacao' : 'faixa-situacao faixa-erro'
  if (ocupado === null) {
    barraRodando.hidden = true
  } else {
    barraRodando.hidden = false
    limpar(barraRodando).append(
      el('strong', { texto: 'Rodando agora' }),
      el('span', { texto: `${ocupado.comando} · ${relogio(ocupado.decorrido_ms)}` }),
    )
  }
  atualizarBotoes()
}

// ── Peças comuns das páginas ────────────────────────────────────────────────────────────────────────────────────

const ROTULO_DO_PAPEL = {
  participante: 'Participante',
  auditor: 'Auditor',
  logistica: 'Logística',
  gestao: 'Gestão',
  leitura: 'Leitura',
}

/** As quatro perguntas de um passo. */
function explicacao(passo) {
  return el(
    'dl',
    { class: 'explicacao' },
    el('dt', { texto: 'No site real' }),
    el('dd', { texto: passo.site }),
    el('dt', { texto: 'Por dentro' }),
    el('dd', { texto: passo.dentro }),
    el('dt', { texto: 'Proteção' }),
    el('dd', { texto: passo.protecao }),
    el('dt', { texto: 'O que conferir' }),
    el('dd', { texto: passo.conferir }),
  )
}

function selo(classe, texto) {
  return el('span', { class: `selo ${classe}`, texto })
}

/** Painel "rodando há 0:42". */
function painelRodando(alvo, comando, estimativa) {
  limpar(alvo).append(
    el(
      'p',
      { class: 'aviso rodando', role: 'status' },
      el('span', { class: 'girando', 'aria-hidden': 'true' }),
      ` Rodando ${comando}… `,
      el('strong', { class: 'tempo', texto: '0:00' }),
      estimativa ? ` (costuma levar ${estimativa})` : '',
    ),
  )
  return (vista) => {
    const tempo = alvo.querySelector('.tempo')
    if (tempo !== null) tempo.textContent = relogio(vista.decorrido_ms)
  }
}

function caixaDeErro(alvo, mensagem) {
  limpar(alvo).append(el('p', { class: 'aviso falha', role: 'alert', texto: mensagem }))
}

/** O que a CLI devolveu quando não houve JSON (erro de uso, ambiente, tempo esgotado). */
function semJson(resultado) {
  const partes = [
    el('p', {
      class: 'aviso falha',
      texto: resultado.tempo_esgotado
        ? `O comando passou do tempo limite e foi encerrado (${duracao(resultado.ms)}).`
        : `A CLI terminou sem devolver JSON (código de saída ${String(resultado.codigo_saida)}).`,
    }),
  ]
  if (resultado.erro) {
    partes.push(el('p', { texto: 'Saída de erro (filtrada):' }), el('pre', { class: 'saida', texto: resultado.erro }))
  }
  return partes
}

function blocoJson(json, titulo = 'O que voltou (JSON da CLI)') {
  return el(
    'details',
    { class: 'json' },
    el('summary', { texto: titulo }),
    el('pre', { texto: JSON.stringify(json, null, 2) }),
  )
}

// ── Página: Início ──────────────────────────────────────────────────────────────────────────────────────────────

function paginaInicio() {
  const { inicio } = TEXTOS
  const registro = lerRegistro()
  const campoNome = el('input', {
    id: 'nome-inicio',
    type: 'text',
    autocomplete: 'name',
    maxlength: '80',
    value: registro.nome,
    oninput: (e) => {
      alterarRegistro((r) => {
        r.nome = e.target.value
      })
    },
  })
  const figura = []
  inicio.figura.forEach((caixa, i) => {
    if (i > 0) figura.push(el('div', { class: 'seta', 'aria-hidden': 'true', texto: '→' }))
    figura.push(
      el(
        'div',
        { class: 'caixa' },
        el('h3', { texto: caixa.titulo }),
        el('p', { class: 'onde', texto: caixa.onde }),
        el(
          'ul',
          {},
          caixa.itens.map((item) => el('li', { texto: item })),
        ),
      ),
    )
  })
  return [
    el('h1', { texto: 'Aceite do backend do Vai de Baly' }),
    el(
      'p',
      { class: 'destaque' },
      'Este front é provisório: serve para você seguir os roteiros e fazer o aceite do backend, e para a equipe ' +
        'entender o sistema. Cada botão roda a própria CLI do projeto, com as mesmas proteções dos roteiros.',
    ),
    el(
      'section',
      {},
      el('h2', { texto: 'O que é o Vai de Baly' }),
      el(
        'ol',
        { class: 'o-que-e' },
        inicio.oQueE.map((t) => el('li', { texto: t })),
      ),
    ),
    el(
      'section',
      {},
      el('h2', { texto: 'O caminho de uma ação pelo sistema' }),
      el('div', { class: 'figura' }, figura),
      el('p', { class: 'nota', texto: inicio.figuraNota }),
    ),
    el(
      'section',
      {},
      el('h2', { texto: 'Como usar esta página' }),
      el(
        'ol',
        {},
        inicio.comoUsar.map((t) => el('li', { texto: t })),
      ),
    ),
    el(
      'section',
      {},
      el('h2', { texto: 'Seu nome (para o registro do aceite)' }),
      el('label', { for: 'nome-inicio', texto: 'Nome de quem está fazendo o aceite' }),
      campoNome,
      el('p', {
        class: 'nota',
        texto: 'Fica guardado só neste navegador e aparece no checklist e no texto do aceite.',
      }),
    ),
    el(
      'section',
      {},
      el('h2', { texto: 'Glossário' }),
      el(
        'dl',
        { class: 'glossario' },
        inicio.glossario.map((g) => [el('dt', { texto: g.termo }), el('dd', { texto: g.significado })]),
      ),
    ),
  ]
}

// ── Página: Explorar como participante ──────────────────────────────────────────────────────────────────────────

function resultadoDoExplorar(alvo, passo, vista) {
  const r = vista.resultado
  limpar(alvo)
  if (r.json === null || typeof r.json !== 'object') {
    alvo.append(...semJson(r))
    return
  }
  const deuCerto = r.json.ok === true
  const certo = passo.esperado === 'recusa' ? !deuCerto : deuCerto
  const rotulo =
    passo.esperado === 'recusa'
      ? deuCerto
        ? '✗ deu certo, mas devia ser recusado'
        : '✓ recusado, como devia'
      : deuCerto
        ? '✓ deu certo'
        : '✗ recusado'
  const linha = el(
    'p',
    { class: 'linha-resultado' },
    selo(certo ? 'ok' : 'falha', rotulo),
    ` ${duracao(r.ms)} · código de saída ${String(r.codigo_saida)}`,
  )
  alvo.append(linha)
  if (!deuCerto) {
    alvo.append(
      el(
        'p',
        { class: 'evidencia' },
        el('strong', { texto: 'Resposta do sistema: ' }),
        `${r.json.mensagem ?? ''} `,
        r.json.erro ? codigo(String(r.json.erro)) : '',
      ),
    )
  }
  alvo.append(blocoJson(r.json))
  if (r.erro)
    alvo.append(
      el(
        'details',
        {},
        el('summary', { texto: 'Saída de erro (filtrada)' }),
        el('pre', { class: 'saida', texto: r.erro }),
      ),
    )
}

function paginaExplorar() {
  const { explorar } = TEXTOS
  const cards = explorar.passos.map((passo, i) => {
    const area = el('div', { class: 'resultado', 'aria-live': 'polite' })
    let campoCep = null
    if (passo.comCep) {
      campoCep = el('input', {
        id: `cep-${passo.id}`,
        type: 'text',
        inputmode: 'numeric',
        maxlength: '9',
        value: '01001-000',
        pattern: '[0-9]{5}-?[0-9]{3}',
      })
    }
    const botao = el('button', {
      type: 'button',
      class: 'rodar',
      'data-rodar': passo.id,
      texto: 'Rodar',
      onclick: async () => {
        let parametros
        if (campoCep !== null) {
          const cep = campoCep.value.trim()
          if (!/^\d{5}-?\d{3}$/.test(cep)) {
            caixaDeErro(area, MENSAGENS_DO_SERVIDOR.cep_invalido)
            return
          }
          parametros = { cep }
        }
        const atualizar = painelRodando(area, passo.titulo.toLowerCase(), null)
        const fim = await rodar(passo.id, parametros, atualizar)
        if (fim.erro !== undefined) caixaDeErro(area, fim.erro)
        else resultadoDoExplorar(area, passo, fim.vista)
      },
    })
    const card = el(
      'article',
      { class: 'passo', id: `passo-${passo.id}` },
      el('header', {}, el('span', { class: 'numero', texto: String(i + 1) }), el('h3', { texto: passo.titulo })),
      el('p', { class: 'equivalente' }, 'Comando equivalente: ', codigo(passo.equivalente)),
      explicacao(passo),
      el(
        'div',
        { class: 'acoes' },
        campoCep === null ? null : [el('label', { for: `cep-${passo.id}`, texto: 'CEP' }), campoCep],
        botao,
      ),
      area,
    )
    // Reencontra o último resultado deste botão (se a página foi trocada no meio).
    ultimaExecucao(passo.id).then(async (execucao) => {
      if (execucao === null) return
      const atualizar = painelRodando(area, passo.titulo.toLowerCase(), null)
      const fim = await retomar(passo.id, execucao, atualizar)
      if (fim.vista !== undefined) resultadoDoExplorar(area, passo, fim.vista)
      else limpar(area)
    })
    return card
  })
  return [
    el('h1', { texto: 'Explorar como participante' }),
    paragrafos(explorar.introducao),
    el(
      'p',
      { class: 'nota' },
      'Sessão usada por esta página: ',
      codigo('--sessao aceite-participante'),
      ' na pasta ',
      codigo('BALY_CLI_FRENTE=aceite'),
      '.',
    ),
    cards,
  ]
}

// ── Página: Roteiro ─────────────────────────────────────────────────────────────────────────────────────────────

const MARCA_DO_PASSO = { ok: ['ok', '✓ passou'], falhou: ['falha', '✗ falhou'], pulado: ['pulado', '– não executado'] }

function resultadoDoPasso(passo) {
  const [classe, rotulo] = MARCA_DO_PASSO[passo.estado] ?? ['pulado', passo.estado]
  if (passo.estado === 'pulado') {
    return [
      el('p', { class: 'linha-resultado' }, selo(classe, rotulo), ' um passo anterior falhou, então este não rodou.'),
    ]
  }
  return [
    el(
      'p',
      { class: 'linha-resultado' },
      selo(classe, rotulo),
      ` ${duracao(passo.ms)} · código de saída ${String(passo.codigo_saida)}`,
      passo.codigo_erro ? [' · ', codigo(passo.codigo_erro)] : '',
    ),
    el('p', { class: 'evidencia' }, el('strong', { texto: 'Evidência da CLI: ' }), passo.evidencia || '(vazia)'),
  ]
}

function verificacao(v, rotulo) {
  if (v === null || v === undefined || typeof v !== 'object') return []
  return [
    el('p', { class: 'linha-resultado' }, selo(v.ok ? 'ok' : 'falha', v.ok ? `✓ ${rotulo}` : `✗ ${rotulo}`)),
    el('p', { class: 'evidencia' }, el('strong', { texto: 'Evidência da CLI: ' }), v.evidencia ?? ''),
  ]
}

function personasDoResultado(json) {
  const linhas = []
  if (json.persona) {
    linhas.push(
      `Participante fictícia: CPF ${json.persona.cpf} · IP ${json.persona.ip} · aparelho ${json.persona.aparelho}`,
    )
  }
  if (json.personas?.participante) {
    const p = json.personas.participante
    linhas.push(`Participante fictício: CPF ${p.cpf} · IP ${p.ip} · aparelho ${p.aparelho}`)
  }
  if (json.personas?.auditor) {
    linhas.push(`Auditor de teste: IP ${json.personas.auditor.ip} · aparelho ${json.personas.auditor.aparelho}`)
  }
  for (const membro of Array.isArray(json.personas?.equipe) ? json.personas.equipe : []) {
    linhas.push(
      `Equipe de teste (${ROTULO_DO_PAPEL[membro.papel] ?? membro.papel}): IP ${membro.ip} · aparelho ${membro.aparelho}`,
    )
  }
  return linhas
}

function paginaRoteiro(roteiro) {
  const areaGeral = el('div', { class: 'resultado-geral', 'aria-live': 'polite' })
  const areaPreparacao = el('div', { class: 'resultado' })
  const areaLimpeza = el('div', { class: 'resultado' })
  const areasDosPassos = []
  const extras = el('div', {})

  const cards = roteiro.passos.map((passo, i) => {
    const area = el('div', { class: 'resultado' })
    areasDosPassos.push({ area, passo })
    return el(
      'article',
      { class: 'passo', id: `passo-${String(i + 1)}` },
      el(
        'header',
        {},
        el('span', { class: 'numero', texto: String(i + 1) }),
        el('h3', { texto: passo.titulo }),
        el('span', { class: `papel papel-${passo.quem}`, texto: ROTULO_DO_PAPEL[passo.quem] ?? passo.quem }),
      ),
      el('p', { class: 'equivalente' }, 'Passo da CLI: ', codigo(passo.comando)),
      explicacao(passo),
      area,
    )
  })

  function limparResultados() {
    for (const { area } of areasDosPassos) limpar(area)
    limpar(areaPreparacao)
    limpar(areaLimpeza)
    limpar(extras)
  }

  function mostrar(vista, retomado) {
    const r = vista.resultado
    limparResultados()
    limpar(areaGeral)
    const json = r.json
    if (json === null || typeof json !== 'object' || !Array.isArray(json.passos)) {
      areaGeral.append(...semJson(r))
      if (json !== null && typeof json === 'object') areaGeral.append(blocoJson(json))
      return
    }
    const passou = r.codigo_saida === 0 && json.ok === true
    const total = json.passos.length
    const certos = json.passos.filter((p) => p.estado === 'ok').length
    anexar(
      areaGeral,
      el(
        'p',
        { class: `veredito ${passou ? 'ok' : 'falha'}` },
        passou ? `✓ Roteiro ${roteiro.numero} PASSOU` : `✗ Roteiro ${roteiro.numero} NÃO PASSOU`,
        ` · ${String(certos)} de ${String(total)} passos ✓ · ${duracao(r.ms)}`,
      ),
      el(
        'p',
        { class: 'nota' },
        `${retomado ? 'Último resultado, ' : 'Rodado '}em ${quando(vista.iniciada_em)} · execução ${json.execucao ?? '—'} · projeto ${json.alvo?.projeto ?? '—'}`,
      ),
      el(
        'ul',
        { class: 'personas' },
        personasDoResultado(json).map((t) => el('li', { texto: t })),
      ),
      passou
        ? null
        : el('p', {
            class: 'aviso falha',
            texto: 'Veja abaixo o passo com ✗: a evidência diz o que a CLI recebeu e o que esperava.',
          }),
    )
    areaPreparacao.append(...verificacao(json.preparacao, 'preparação'))
    areaLimpeza.append(...verificacao(json.limpeza, 'limpeza'))
    for (const passo of json.passos) {
      const alvo = areasDosPassos[passo.n - 1]
      if (alvo !== undefined && alvo.passo.comando === passo.comando) {
        alvo.area.append(...resultadoDoPasso(passo))
      } else {
        // O roteiro mudou e o texto não acompanhou: mostra o passo mesmo assim, avisando.
        extras.append(
          el(
            'article',
            { class: 'passo' },
            el(
              'header',
              {},
              el('span', { class: 'numero', texto: String(passo.n) }),
              el('h3', { texto: passo.comando }),
            ),
            el('p', { class: 'aviso', texto: 'Este passo não tem explicação nesta página (o roteiro da CLI mudou).' }),
            el('div', { class: 'resultado' }, resultadoDoPasso(passo)),
          ),
        )
      }
    }
    areaGeral.append(blocoJson(json, 'JSON completo devolvido pela CLI'))
    if (r.erro)
      areaGeral.append(
        el(
          'details',
          {},
          el('summary', { texto: 'Saída de erro (filtrada)' }),
          el('pre', { class: 'saida', texto: r.erro }),
        ),
      )
  }

  const botao = el('button', {
    type: 'button',
    class: 'rodar grande',
    'data-rodar': roteiro.id,
    texto: 'Rodar este roteiro agora',
    onclick: async () => {
      limparResultados()
      const atualizar = painelRodando(areaGeral, `o Roteiro ${roteiro.numero}`, roteiro.duracao)
      const fim = await rodar(roteiro.id, undefined, atualizar)
      if (fim.erro !== undefined) caixaDeErro(areaGeral, fim.erro)
      else mostrar(fim.vista, false)
    },
  })

  ultimaExecucao(roteiro.id).then(async (execucao) => {
    if (execucao === null) return
    const atualizar = painelRodando(areaGeral, `o Roteiro ${roteiro.numero}`, roteiro.duracao)
    const fim = await retomar(roteiro.id, execucao, atualizar)
    if (fim.vista !== undefined) mostrar(fim.vista, true)
    else limpar(areaGeral)
  })

  return [
    el('h1', { texto: `Roteiro ${roteiro.numero === 'painel' ? 'do painel' : roteiro.numero} · ${roteiro.titulo}` }),
    el('p', { class: 'destaque', texto: roteiro.resumo }),
    el('section', {}, el('h2', { texto: 'A história' }), paragrafos(roteiro.historia)),
    el(
      'section',
      { class: 'painel-rodar' },
      el('h2', { texto: 'Rodar' }),
      el('p', {}, 'Comando equivalente: ', codigo(roteiro.equivalente), ` · costuma levar ${roteiro.duracao}.`),
      el('p', {
        class: 'nota',
        texto:
          'Leia os passos abaixo antes. Ao terminar, cada passo ganha ✓ ou ✗, a duração e a evidência que a CLI devolveu.',
      }),
      botao,
      areaGeral,
    ),
    roteiro.preparacao === null
      ? null
      : el(
          'article',
          { class: 'passo etapa' },
          el('header', {}, el('span', { class: 'numero', texto: '0' }), el('h3', { texto: 'Preparação' })),
          el('p', { texto: roteiro.preparacao }),
          areaPreparacao,
        ),
    el('h2', { texto: `Os ${String(roteiro.passos.length)} passos` }),
    cards,
    extras,
    el(
      'article',
      { class: 'passo etapa' },
      el('header', {}, el('span', { class: 'numero', texto: '∎' }), el('h3', { texto: 'Limpeza' })),
      el('p', { texto: roteiro.limpeza }),
      areaLimpeza,
    ),
  ]
}

// ── Página: Ataques ─────────────────────────────────────────────────────────────────────────────────────────────

function contarAtaque(json) {
  if (json === null || typeof json !== 'object') return { tentados: 0, bloqueados: 0, passaram: 0, nao_se_aplica: 0 }
  if (json.resumo !== undefined && Array.isArray(json.funcoes)) {
    return {
      tentados: json.resumo.recusadas + json.resumo.falhas,
      bloqueados: json.resumo.recusadas,
      passaram: json.resumo.falhas,
      nao_se_aplica: 0,
    }
  }
  const cenarios = Array.isArray(json.cenarios) ? json.cenarios : []
  const tentados = cenarios.filter((c) => c.naoSeAplica !== true)
  return {
    tentados: tentados.length,
    bloqueados: tentados.filter((c) => c.bloqueado).length,
    passaram: tentados.filter((c) => !c.bloqueado).length,
    nao_se_aplica: cenarios.length - tentados.length,
  }
}

/** O portão é o código de saída da CLI (0 = todos bloqueados e limpeza certa). */
function veredictoDoAtaque(resultado) {
  return resultado.codigo_saida === 0 && resultado.json !== null && typeof resultado.json === 'object'
}

const MARCA_DA_MATRIZ = {
  recusado: ['ok', '✓ recusada'],
  leitura: ['ok', '✓ leitura permitida'],
  pendente: ['aviso-selo', '… pendente'],
  falha: ['falha', '✗ FALHA'],
}

function linhasDaMatriz(titulo, linhas) {
  return el(
    'details',
    { class: 'json' },
    el('summary', { texto: `${titulo} (${String(linhas.length)})` }),
    el(
      'ul',
      { class: 'cenarios' },
      linhas.map((l) => {
        const [classe, rotulo] = MARCA_DA_MATRIZ[l.classe] ?? ['pulado', l.classe]
        const falhas = (l.resultados ?? []).filter((s) => s.classe === 'falha')
        return el(
          'li',
          {},
          selo(classe, rotulo),
          ' ',
          codigo(l.alvo),
          falhas.map((s) => el('p', { class: 'evidencia', texto: `${s.identidade} ${s.operacao}: ${s.evidencia}` })),
        )
      }),
    ),
  )
}

function resultadoDaMatriz(json) {
  const { resumo } = json
  return [
    el(
      'p',
      {},
      `${String(resumo.recusadas)} tentativas recusadas · ${String(resumo.leituras)} leituras permitidas · ${String(resumo.pendentes)} pendentes de conversão · ${String(resumo.falhas)} falhas · ${String(resumo.avisos)} avisos`,
    ),
    el('p', {
      class: 'nota',
      texto: `Identidades: ${(json.identidades ?? []).map((i) => `${i.rotulo} (${i.papel})`).join(', ')}`,
    }),
    el(
      'ul',
      { class: 'cenarios' },
      (json.controles ?? []).map((c) =>
        el(
          'li',
          {},
          selo(c.ok ? 'ok' : 'falha', c.ok ? '✓ controle' : '✗ controle'),
          ` ${c.identidade}: ${c.evidencia}`,
        ),
      ),
    ),
    linhasDaMatriz('Funções de public', json.funcoes ?? []),
    linhasDaMatriz('Tabelas de public (insert, update e delete)', json.tabelas ?? []),
    (json.avisos ?? []).length === 0
      ? null
      : el(
          'ul',
          {},
          json.avisos.map((a) => el('li', { class: 'aviso', texto: a })),
        ),
    json.limpeza
      ? el('p', {
          class: 'nota',
          texto: `Contas de teste: ${String(json.limpeza.criadas)} criadas, ${String(json.limpeza.apagadas)} apagadas${json.limpeza.falhas?.length ? `; ficaram: ${json.limpeza.falhas.join(', ')}` : ''}.`,
        })
      : null,
  ]
}

function resultadoDoAtaque(alvo, fase, vista) {
  const r = vista.resultado
  limpar(alvo)
  if (r.json === null || typeof r.json !== 'object') {
    alvo.append(...semJson(r))
    return
  }
  const ok = veredictoDoAtaque(r)
  const c = contarAtaque(r.json)
  alvo.append(
    el(
      'p',
      { class: `veredito ${ok ? 'ok' : 'falha'}` },
      ok ? '✓ Tudo bloqueado' : '✗ Algo passou (ou a limpeza falhou)',
      ` · ${String(c.bloqueados)} de ${String(c.tentados)} bloqueados`,
      c.nao_se_aplica > 0 ? ` · ${String(c.nao_se_aplica)} não se aplicam` : '',
      ` · ${duracao(r.ms)}`,
    ),
    el('p', { class: 'nota', texto: `Rodado em ${quando(vista.iniciada_em)}.` }),
  )
  if (fase.fase === 'matriz' && r.json.resumo !== undefined) {
    anexar(alvo, resultadoDaMatriz(r.json))
  } else {
    const cenarios = Array.isArray(r.json.cenarios) ? r.json.cenarios : []
    alvo.append(
      el(
        'ul',
        { class: 'cenarios' },
        cenarios.map((cen) => {
          const [classe, rotulo] =
            cen.naoSeAplica === true
              ? ['pulado', '– não se aplica']
              : cen.bloqueado
                ? ['ok', 'bloqueado ✓']
                : ['falha', 'passou ✗']
          return el(
            'li',
            {},
            selo(classe, rotulo),
            ` ${cen.ataque}`,
            el('p', { class: 'evidencia', texto: `Evidência: ${cen.evidencia}` }),
          )
        }),
      ),
    )
    if (r.json.limpeza) alvo.append(...verificacao(r.json.limpeza, 'limpeza'))
  }
  alvo.append(blocoJson(r.json))
  if (r.erro)
    alvo.append(
      el(
        'details',
        {},
        el('summary', { texto: 'Saída de erro (filtrada)' }),
        el('pre', { class: 'saida', texto: r.erro }),
      ),
    )
}

function paginaAtaques() {
  const { ataques } = TEXTOS
  const areas = new Map()

  async function rodarFase(fase) {
    const area = areas.get(fase.id)
    const atualizar = painelRodando(area, `a fase ${fase.fase}`, fase.duracao)
    const fim = await rodar(fase.id, undefined, atualizar)
    if (fim.erro !== undefined) caixaDeErro(area, fim.erro)
    else resultadoDoAtaque(area, fase, fim.vista)
    return fim
  }

  const cards = ataques.fases.map((fase) => {
    const area = el('div', { class: 'resultado', 'aria-live': 'polite' })
    areas.set(fase.id, area)
    ultimaExecucao(fase.id).then(async (execucao) => {
      if (execucao === null) return
      const atualizar = painelRodando(area, `a fase ${fase.fase}`, fase.duracao)
      const fim = await retomar(fase.id, execucao, atualizar)
      if (fim.vista !== undefined) resultadoDoAtaque(area, fase, fim.vista)
      else limpar(area)
    })
    return el(
      'article',
      { class: 'passo', id: `fase-${fase.fase}` },
      el(
        'header',
        {},
        el('h3', { texto: `${fase.titulo} ` }, codigo(fase.fase)),
        fase.demorada ? el('span', { class: 'papel papel-demorada', texto: 'demorada' }) : null,
      ),
      el('p', { class: 'tenta', texto: fase.tenta }),
      el('details', {}, el('summary', { texto: 'Mais detalhes' }), el('p', { texto: fase.detalhe })),
      el('p', { class: 'equivalente' }, 'Comando equivalente: ', codigo(fase.equivalente), ` · ${fase.duracao}.`),
      el(
        'div',
        { class: 'acoes' },
        el('button', {
          type: 'button',
          class: 'rodar',
          'data-rodar': fase.id,
          texto: 'Rodar esta fase',
          onclick: () => rodarFase(fase),
        }),
      ),
      area,
    )
  })

  const situacaoDaSequencia = el('p', { class: 'nota', 'aria-live': 'polite' })
  const botaoTodas = el('button', {
    type: 'button',
    class: 'rodar grande',
    'data-rodar': 'todas',
    texto: 'Rodar todas as fases, uma depois da outra',
    onclick: async () => {
      if (sequenciaAtiva) return
      sequenciaAtiva = true
      atualizarBotoes()
      const inicio = Date.now()
      try {
        let i = 0
        for (const fase of ataques.fases) {
          i += 1
          situacaoDaSequencia.textContent = `Fase ${String(i)} de ${String(ataques.fases.length)}: ${fase.fase}…`
          const fim = await rodarFase(fase)
          if (fim.erro !== undefined) {
            situacaoDaSequencia.textContent = `A sequência parou na fase ${fase.fase}: ${fim.erro}`
            return
          }
        }
        situacaoDaSequencia.textContent = `Sequência completa em ${duracao(Date.now() - inicio)}. Confira cada fase abaixo e o resumo na página "Aceite".`
      } finally {
        sequenciaAtiva = false
        atualizarBotoes()
      }
    },
  })

  return [
    el('h1', { texto: 'Segurança: ataques' }),
    paragrafos(ataques.introducao),
    el(
      'section',
      { class: 'painel-rodar' },
      el('p', {
        texto:
          'Todas as fases em sequência levam cerca de 15 a 20 minutos (a "moderacao" espera 61 s de propósito e a "corridas" dispara dezenas de pedidos).',
      }),
      botaoTodas,
      situacaoDaSequencia,
    ),
    cards,
  ]
}

// ── Página: Aceite ──────────────────────────────────────────────────────────────────────────────────────────────

function linhaDoRoteiro(roteiro, registro) {
  const r = registro.roteiros[roteiro.id]
  const nome = `Roteiro ${roteiro.numero === 'painel' ? 'do painel' : roteiro.numero} · ${roteiro.titulo}`
  if (r === undefined)
    return {
      nome,
      marca: '–',
      classe: 'pulado',
      detalhe: 'ainda não rodado por este front',
      resumo: `${nome}: não rodado`,
    }
  const detalhe = `${r.ok ? '✓' : '✗'} ${String(r.passos_ok)} de ${String(r.passos_total)} passos · ${quando(r.quando)} · por ${r.quem}`
  return {
    nome,
    marca: r.ok ? '✓' : '✗',
    classe: r.ok ? 'ok' : 'falha',
    detalhe,
    resumo: `${nome} ${r.ok ? '✓' : '✗'} (${quando(r.quando)}, por ${r.quem})`,
  }
}

function textoDoAceite(registro) {
  const roteiros = TEXTOS.roteiros.map((r) => linhaDoRoteiro(r, registro))
  const fases = TEXTOS.ataques.fases
  const rodadas = fases.filter((f) => registro.ataques[f.id] !== undefined)
  const certas = rodadas.filter((f) => registro.ataques[f.id].ok)
  const todosRoteiros = TEXTOS.roteiros.every((r) => registro.roteiros[r.id]?.ok === true)
  const todosAtaques = certas.length === fases.length
  const hoje = DATA.format(new Date())
  const nome = registro.nome.trim() || '(sem nome)'
  const observacoes = registro.observacoes.trim()
  const linhaAtaques = `${String(rodadas.length)} de ${String(fases.length)} fases rodadas, ${String(certas.length)} com tudo bloqueado`
  return [
    `Aceite do backend em ${hoje}: roteiros 1 a 4 e painel ${todosRoteiros ? '✓' : '✗ (incompleto)'}, ataques ${todosAtaques ? '✓' : '✗ (incompleto)'}${observacoes ? ', observações abaixo' : ''}.`,
    '',
    `Responsável: ${nome}`,
    'Ambiente: BalySummer (desenvolvimento), dados fictícios, pelo front provisório de aceite (apps/aceite).',
    '',
    'Roteiros:',
    ...roteiros.map((r) => `- ${r.resumo}`),
    '',
    `Ataques: ${linhaAtaques}.`,
    ...fases.map((f) => {
      const a = registro.ataques[f.id]
      if (a === undefined) return `- ${f.fase}: não rodada`
      return `- ${f.fase}: ${a.ok ? '✓ bloqueado' : '✗ algo passou'} (${String(a.bloqueados)} de ${String(a.tentados)}${a.nao_se_aplica ? `, ${String(a.nao_se_aplica)} não se aplicam` : ''}; ${quando(a.quando)})`
    }),
    '',
    `Observações: ${observacoes || 'nenhuma.'}`,
  ].join('\n')
}

function paginaAceite() {
  const registro = lerRegistro()
  const tabelaRoteiros = el(
    'table',
    { class: 'checklist' },
    el(
      'thead',
      {},
      el('tr', {}, el('th', { texto: '' }), el('th', { texto: 'Roteiro' }), el('th', { texto: 'Resultado' })),
    ),
    el(
      'tbody',
      {},
      TEXTOS.roteiros.map((r) => {
        const linha = linhaDoRoteiro(r, registro)
        return el(
          'tr',
          {},
          el('td', {}, selo(linha.classe, linha.marca)),
          el('td', {}, el('a', { href: `#${r.id}`, texto: linha.nome })),
          el('td', { texto: linha.detalhe }),
        )
      }),
    ),
  )
  const tabelaAtaques = el(
    'table',
    { class: 'checklist' },
    el(
      'thead',
      {},
      el('tr', {}, el('th', { texto: '' }), el('th', { texto: 'Fase' }), el('th', { texto: 'Resultado' })),
    ),
    el(
      'tbody',
      {},
      TEXTOS.ataques.fases.map((f) => {
        const a = registro.ataques[f.id]
        const marca = a === undefined ? selo('pulado', '–') : selo(a.ok ? 'ok' : 'falha', a.ok ? '✓' : '✗')
        const detalhe =
          a === undefined
            ? 'ainda não rodada por este front'
            : `${String(a.bloqueados)} de ${String(a.tentados)} bloqueados · ${quando(a.quando)} · por ${a.quem}`
        return el(
          'tr',
          {},
          el('td', {}, marca),
          el('td', {}, el('a', { href: `#fase-${f.fase}`, texto: f.titulo })),
          el('td', { texto: detalhe }),
        )
      }),
    ),
  )
  const campoNome = el('input', {
    id: 'nome-aceite',
    type: 'text',
    autocomplete: 'name',
    maxlength: '80',
    value: registro.nome,
    oninput: (e) => {
      alterarRegistro((r) => {
        r.nome = e.target.value
      })
    },
  })
  const campoObs = el('textarea', {
    id: 'observacoes',
    rows: '5',
    maxlength: '4000',
    oninput: (e) => {
      alterarRegistro((r) => {
        r.observacoes = e.target.value
      })
    },
  })
  campoObs.value = registro.observacoes
  const saida = el('textarea', { id: 'texto-aceite', rows: '16', readonly: true })
  const situacao = el('p', { class: 'nota', 'aria-live': 'polite' })
  const avisoArmazenamento = gravarRegistro(lerRegistro())
    ? null
    : el('p', {
        class: 'aviso',
        texto: 'Este navegador não deixa guardar dados (janela anônima?): o checklist some ao fechar.',
      })

  return [
    el('h1', { texto: 'Aceite' }),
    paragrafos(TEXTOS.aceite.introducao),
    avisoArmazenamento,
    el('section', {}, el('label', { for: 'nome-aceite', texto: 'Seu nome' }), campoNome),
    el('section', {}, el('h2', { texto: 'Roteiros' }), tabelaRoteiros),
    el('section', {}, el('h2', { texto: 'Ataques' }), tabelaAtaques),
    el('section', {}, el('h2', {}, el('label', { for: 'observacoes', texto: 'Observações' })), campoObs),
    el(
      'section',
      {},
      el('h2', { texto: 'Texto do aceite' }),
      el(
        'div',
        { class: 'acoes' },
        el('button', {
          type: 'button',
          class: 'rodar',
          texto: 'Gerar o texto do aceite',
          onclick: () => {
            saida.value = textoDoAceite(lerRegistro())
            situacao.textContent = 'Texto gerado. Confira e copie.'
          },
        }),
        el('button', {
          type: 'button',
          texto: 'Copiar',
          onclick: async () => {
            if (saida.value === '') saida.value = textoDoAceite(lerRegistro())
            try {
              await navigator.clipboard.writeText(saida.value)
              situacao.textContent = 'Copiado para a área de transferência.'
            } catch {
              saida.select()
              situacao.textContent = 'Não deu para copiar sozinho: o texto está selecionado, use Ctrl+C.'
            }
          },
        }),
        el('button', {
          type: 'button',
          class: 'perigo',
          texto: 'Limpar os registros deste navegador',
          onclick: () => {
            if (!window.confirm('Apagar o checklist, o nome e as observações guardados neste navegador?')) return
            gravarRegistro({ nome: '', observacoes: '', roteiros: {}, ataques: {} })
            mostrarPagina()
          },
        }),
      ),
      saida,
      situacao,
    ),
  ]
}

// ── Navegação ───────────────────────────────────────────────────────────────────────────────────────────────────

function rotaAtual() {
  const hash = window.location.hash.replace(/^#/, '')
  if (hash.startsWith('fase-') || hash.startsWith('passo-')) return { pagina: null, ancora: hash }
  return { pagina: hash || 'inicio', ancora: null }
}

let paginaMostrada = null

function mostrarPagina() {
  const { pagina, ancora } = rotaAtual()
  if (pagina === null) {
    // Âncora dentro de uma página: a de fase leva à página dos ataques; a de passo fica na página atual.
    if (ancora.startsWith('fase-') && paginaMostrada !== 'ataques') desenhar('ataques')
    else if (paginaMostrada === null) desenhar('inicio')
    document.getElementById(ancora)?.scrollIntoView({ block: 'start' })
    return
  }
  desenhar(pagina)
}

function desenhar(pagina) {
  let nos
  const roteiro = TEXTOS.roteiros.find((r) => r.id === pagina)
  if (pagina === 'explorar') nos = paginaExplorar()
  else if (roteiro !== undefined) nos = paginaRoteiro(roteiro)
  else if (pagina === 'ataques') nos = paginaAtaques()
  else if (pagina === 'aceite') nos = paginaAceite()
  else {
    pagina = 'inicio'
    nos = paginaInicio()
  }
  paginaMostrada = pagina
  limpar(conteudo).append(...[nos].flat(Infinity).filter((n) => n !== null && n !== undefined))
  for (const link of document.querySelectorAll('nav.menu a')) {
    if (link.getAttribute('href') === `#${pagina}`) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
  atualizarBotoes()
  window.scrollTo(0, 0)
  conteudo.focus({ preventScroll: true })
}

async function iniciar() {
  try {
    const resposta = await fetch('/textos.json', { cache: 'no-store' })
    TEXTOS = await resposta.json()
  } catch {
    limpar(conteudo).append(
      el('p', { class: 'aviso falha', texto: 'Não foi possível carregar os textos. O servidor local está rodando?' }),
    )
    return
  }
  await atualizarEstado()
  window.addEventListener('hashchange', mostrarPagina)
  mostrarPagina()
  setInterval(atualizarEstado, 3000)
}

iniciar()
