// App PROVISÓRIO do Vai de Baly: lado do cliente e lado do auditor (apps/cli/src/provisorio). Só no desenvolvimento;
// será descartado quando entrar o site do colega. JavaScript do navegador, sem framework e sem CDN.
// Regra: nada que veio do servidor entra como HTML (só textContent).

const TOKEN = document.querySelector('meta[name="app-token"]')?.getAttribute('content') ?? ''
const palco = document.getElementById('palco')
const listaDoRegistro = document.getElementById('registro-lista')

const SINAIS = [
  'muitos_itens',
  'pontos_altos',
  'foto_repetida',
  'chave_ja_tentada',
  'conta_nova',
  'mesma_loja_repetida',
  'aparelho_compartilhado',
  'conta_sinalizada',
]

// ── DOM ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Cria um elemento. `texto` vira textContent; `on…` vira evento; o resto vira atributo. Filhos: nós ou textos. */
function el(tag, props = {}, ...filhos) {
  const no = document.createElement(tag)
  for (const [chave, valor] of Object.entries(props)) {
    if (valor === undefined || valor === null || valor === false) continue
    if (chave === 'class') no.className = valor
    else if (chave === 'texto') no.textContent = valor
    else if (chave === 'valor') no.value = valor
    else if (chave.startsWith('on')) no.addEventListener(chave.slice(2), valor)
    else no.setAttribute(chave, valor === true ? '' : String(valor))
  }
  for (const filho of filhos.flat(Infinity)) {
    if (filho === undefined || filho === null || filho === false) continue
    no.append(filho instanceof Node ? filho : String(filho))
  }
  return no
}

function limpar(no) {
  while (no.firstChild) no.firstChild.remove()
  return no
}

// ── Guardado no navegador (só conveniência: aba, persona escolhida, último protocolo) ──────────────────────────────

function lerLocal(chave) {
  try {
    return localStorage.getItem(`app-provisorio:${chave}`)
  } catch {
    return null
  }
}

function gravarLocal(chave, valor) {
  try {
    if (valor === null) localStorage.removeItem(`app-provisorio:${chave}`)
    else localStorage.setItem(`app-provisorio:${chave}`, valor)
  } catch {
    // Sem armazenamento (janela privada, bloqueio): a página segue, só não lembra a escolha.
  }
}

// ── Formatação ──────────────────────────────────────────────────────────────────────────────────────────────────

const DATA_HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  dateStyle: 'short',
  timeStyle: 'short',
})
const HORA = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', timeStyle: 'short' })
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/

function quando(iso) {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? String(iso) : DATA_HORA.format(d)
}

function textoDe(valor) {
  if (valor === null || valor === undefined) return '—'
  if (typeof valor === 'boolean') return valor ? 'sim' : 'não'
  if (typeof valor === 'string' && ISO.test(valor)) return quando(valor)
  if (typeof valor === 'object') return JSON.stringify(valor)
  return String(valor)
}

const novoIdem = () => crypto.randomUUID()

// ── API ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const CABECALHOS = { 'content-type': 'application/json', 'x-app-token': TOKEN }

/** Chama uma ação do servidor do app. Sempre devolve `{ok, …}` (falha de rede vira `{ok:false}`). */
async function chamar(acao, dados = {}, persona = null) {
  const inicio = performance.now()
  let corpo
  try {
    const resposta = await fetch('/api/acao', {
      method: 'POST',
      headers: CABECALHOS,
      body: JSON.stringify({ acao, persona, dados }),
    })
    corpo = await resposta.json()
  } catch {
    corpo = { ok: false, erro: 'sem_resposta', mensagem: 'O servidor do app não respondeu. Ele está rodando?' }
  }
  registrar(acao, corpo, Math.round(performance.now() - inicio))
  return corpo
}

/** A foto do cupom reservado: o servidor busca pela URL de 60 s e devolve os bytes; aqui vira um endereço `blob:`. */
async function buscarFoto(persona, id, fotoId) {
  const inicio = performance.now()
  let corpo
  try {
    const resposta = await fetch('/api/foto', {
      method: 'POST',
      headers: CABECALHOS,
      body: JSON.stringify({ acao: 'auditor.foto', persona, dados: { id, foto_id: fotoId } }),
    })
    if ((resposta.headers.get('content-type') ?? '').startsWith('image/jpeg')) {
      corpo = { ok: true, url: URL.createObjectURL(await resposta.blob()) }
    } else {
      corpo = await resposta.json()
    }
  } catch {
    corpo = { ok: false, erro: 'sem_resposta', mensagem: 'O servidor do app não respondeu.' }
  }
  registrar('auditor.foto', corpo, Math.round(performance.now() - inicio))
  return corpo
}

function registrar(acao, corpo, ms) {
  const marca = corpo.ok ? '✓' : `✗ ${corpo.erro ?? ''}`
  const item = el(
    'li',
    { class: corpo.ok ? 'ok' : 'erro' },
    `${HORA.format(new Date())} · ${acao} · ${marca} · ${ms} ms`,
  )
  listaDoRegistro.prepend(item)
  while (listaDoRegistro.children.length > 40) listaDoRegistro.lastElementChild?.remove()
}

// ── Peças da página ─────────────────────────────────────────────────────────────────────────────────────────────

/** Botão que se desliga enquanto a ação roda (evita clique duplo mandando duas vezes). */
function botao(rotulo, aoClicar, classe = '') {
  const b = el('button', { type: 'button', class: classe, texto: rotulo })
  b.addEventListener('click', async () => {
    if (b.disabled) return
    b.disabled = true
    try {
      await aoClicar()
    } finally {
      b.disabled = false
    }
  })
  return b
}

function campo(rotulo, entrada, ajuda) {
  return el(
    'label',
    { class: 'campo' },
    el('span', { texto: rotulo }),
    entrada,
    ajuda ? el('small', { texto: ajuda }) : null,
  )
}

const entrada = (props = {}) => el('input', { type: 'text', autocomplete: 'off', ...props })

function secao(titulo, explicacao, ...filhos) {
  return el(
    'section',
    { class: 'cartao' },
    el('h2', { texto: titulo }),
    explicacao ? el('p', { class: 'explica', texto: explicacao }) : null,
    filhos,
  )
}

const linha = (...filhos) => el('div', { class: 'linha' }, filhos)

/** Valor qualquer como texto, lista de definição ou tabela (o que o serviço devolveu, sem esconder nada). */
function mostrarDados(valor) {
  if (valor === null || valor === undefined) return el('span', { class: 'vazio', texto: '—' })
  if (Array.isArray(valor)) {
    if (valor.length === 0) return el('span', { class: 'vazio', texto: '(nenhum)' })
    if (valor.every((v) => typeof v === 'object' && v !== null && !Array.isArray(v))) {
      const chaves = [...new Set(valor.flatMap((v) => Object.keys(v)))]
      return tabela(
        valor,
        chaves.map((chave) => ({ titulo: chave, valor: (v) => mostrarDados(v[chave]) })),
      )
    }
    return el('span', { texto: valor.map(textoDe).join(', ') })
  }
  if (typeof valor === 'object') {
    const dl = el('dl', { class: 'dados' })
    for (const [chave, v] of Object.entries(valor)) dl.append(el('dt', { texto: chave }), el('dd', {}, mostrarDados(v)))
    return dl
  }
  return el('span', { texto: textoDe(valor) })
}

/** Tabela: `colunas` = [{titulo, valor: (linha) => nó ou texto}]. */
function tabela(linhas, colunas) {
  return el(
    'div',
    { class: 'tabela' },
    el(
      'table',
      {},
      el(
        'thead',
        {},
        el(
          'tr',
          {},
          colunas.map((c) => el('th', { texto: c.titulo })),
        ),
      ),
      el(
        'tbody',
        {},
        linhas.map((l) =>
          el(
            'tr',
            {},
            colunas.map((c) => {
              const v = c.valor(l)
              return el('td', {}, v instanceof Node ? v : textoDe(v))
            }),
          ),
        ),
      ),
    ),
  )
}

function passosDoRastro(passos) {
  if (!Array.isArray(passos) || passos.length === 0) return null
  return el(
    'div',
    { class: 'passos' },
    el('span', { texto: 'Caminho no backend:' }),
    el(
      'ol',
      {},
      passos.map((p) =>
        el('li', { class: p.ok ? 'ok' : 'erro' }, `${p.ok ? '✓' : '✗'} ${p.servico} · ${p.detalhe} · ${p.ms} ms`),
      ),
    ),
  )
}

/** Área de resultado de uma ação: carregando → ✓ com os dados (ou o desenho pedido) / ✗ com a mensagem e o código. */
function caixa() {
  const no = el('div', { class: 'resultado', hidden: true })
  return {
    no,
    carregando(texto = 'Chamando o servidor…') {
      limpar(no)
      no.hidden = false
      no.className = 'resultado carregando'
      no.append(texto)
    },
    mostrar(corpo, desenhar) {
      limpar(no)
      no.hidden = false
      no.className = corpo.ok ? 'resultado ok' : 'resultado erro'
      no.append(
        el('p', { class: 'resultado-titulo', texto: corpo.ok ? '✓ Deu certo' : `✗ ${corpo.mensagem} (${corpo.erro})` }),
      )
      if (!corpo.ok && corpo.campos) {
        no.append(
          el(
            'ul',
            {},
            Object.entries(corpo.campos).map(([c, t]) => el('li', { texto: `${c}: ${t}` })),
          ),
        )
      }
      if (corpo.ok) no.append(desenhar ? desenhar(corpo.dados) : mostrarDados(corpo.dados))
      const passos = passosDoRastro(corpo.passos)
      if (passos) no.append(passos)
    },
    esconder() {
      limpar(no)
      no.hidden = true
    },
  }
}

/** Chama e mostra na caixa; devolve o corpo para quem quiser continuar. */
async function chamarEMostrar(c, acao, dados, persona, desenhar) {
  c.carregando()
  const corpo = await chamar(acao, dados, persona)
  c.mostrar(corpo, desenhar)
  return corpo
}

// ── Abas ────────────────────────────────────────────────────────────────────────────────────────────────────────

const ABAS = { cliente: desenharCliente, auditor: desenharAuditor }

function abrirAba(nome) {
  const aba = Object.hasOwn(ABAS, nome) ? nome : 'cliente'
  gravarLocal('aba', aba)
  for (const b of document.querySelectorAll('[data-aba]'))
    b.setAttribute('aria-selected', String(b.dataset.aba === aba))
  limpar(palco)
  ABAS[aba]()
}

for (const b of document.querySelectorAll('[data-aba]')) b.addEventListener('click', () => abrirAba(b.dataset.aba))

// ═══ CLIENTE ═══════════════════════════════════════════════════════════════════════════════════════════════════

const SITUACAO = {
  pendente: 'cadastro pendente: confirme o e-mail',
  ativa: 'sessão ativa',
  vencida: 'sessão vencida: entre de novo',
  sem_sessao: 'sem sessão: entre',
}

const cliente = {
  persona: lerLocal('persona-cliente'),
  personas: [],
  fotoId: null,
  idem: novoIdem(),
  catalogo: [],
  premios: [],
}

function definirPersonaCliente(rotulo) {
  cliente.persona = rotulo
  gravarLocal('persona-cliente', rotulo)
}

const personaAtual = () => cliente.personas.find((p) => p.rotulo === cliente.persona) ?? null

function desenharCliente() {
  const barra = barraDoCliente()
  palco.append(
    secao(
      'Participante',
      'Cada participante é uma conta de teste (@teste.local) com IP e aparelho fictícios próprios. O cadastro chama o conta.criar; o e-mail não é enviado na semana, então a confirmação usa o atalho do dev, que gera o código de 10 dígitos por dentro e chama o mesmo caminho do conta.confirmar.',
      barra.no,
    ),
    secaoCartela(),
    secaoCupom(),
    secaoMeusCupons(),
    secaoPremios(),
    secaoMeusResgates(),
    secaoAvisos(),
    secaoPerfil(),
  )
  void barra.atualizar()
}

/**
 * A barra do participante: a escolha da persona, os botões da conta, os formulários e a caixa do resultado são
 * criados uma vez; `atualizar` só refaz a lista, o estado dos botões e o resumo (o resultado da última ação fica).
 */
function barraDoCliente() {
  const c = caixa()
  const resumo = el('p', { class: 'resumo' })
  const escolha = el('select', {
    onchange: (e) => {
      definirPersonaCliente(e.target.value || null)
      void atualizar()
    },
  })

  async function atualizar() {
    const r = await chamar('cliente.personas')
    cliente.personas = r.ok ? r.dados : []
    if (cliente.persona && !personaAtual()) definirPersonaCliente(null)
    if (!cliente.persona && cliente.personas.length > 0) definirPersonaCliente(cliente.personas[0].rotulo)
    limpar(escolha).append(
      el('option', { value: '', texto: cliente.personas.length === 0 ? '(nenhum participante ainda)' : '— escolha —' }),
      ...cliente.personas.map((p) =>
        el('option', {
          value: p.rotulo,
          selected: p.rotulo === cliente.persona,
          texto: `${p.email} · ${SITUACAO[p.situacao]}${p.situacao === 'ativa' && p.sessao_expira_em ? ` até ${HORA.format(new Date(p.sessao_expira_em))}` : ''}`,
        }),
      ),
    )
    const p = personaAtual()
    confirmar.disabled = p?.situacao !== 'pendente'
    entrarGuardada.disabled = !p || p.situacao === 'pendente' || !p.tem_senha_guardada
    sair.disabled = !p || p.situacao !== 'ativa'
    await atualizarResumo(resumo)
  }

  /** Chama, mostra o resultado e, se deu certo, escolhe a persona devolvida e atualiza a barra. */
  async function acao(nome, dados, persona, desenhar) {
    const r = await chamarEMostrar(c, nome, dados, persona, desenhar)
    if (r.ok) {
      if (r.dados?.persona) definirPersonaCliente(r.dados.persona)
      await atualizar()
    }
    return r
  }

  const criar = botao('Criar participante fictício', () =>
    acao('cliente.criarPersona', {}, null, (d) =>
      el('p', { texto: `Cadastro pendente de ${d.email}. Agora clique em "Confirmar e-mail".` }),
    ),
  )
  const confirmar = botao('Confirmar e-mail (atalho do dev)', () =>
    acao('cliente.confirmar', {}, cliente.persona, (d) =>
      el('p', { texto: `Conta criada! Bem-vindo, ${d.primeiro_nome}.` }),
    ),
  )
  const entrarGuardada = botao('Entrar com a senha guardada', () =>
    acao('cliente.entrar', { usar_senha_guardada: true }, cliente.persona, (d) =>
      el('p', { texto: `Olá, ${d.primeiro_nome}! Sessão salva.` }),
    ),
  )
  const sair = botao('Sair', () =>
    acao('cliente.sair', {}, cliente.persona, () =>
      el('p', { texto: 'Você saiu da sua conta (todas as sessões encerradas).' }),
    ),
  )

  const no = el(
    'div',
    {},
    linha(campo('Participante em uso', escolha), botao('Atualizar', atualizar)),
    linha(criar, confirmar, entrarGuardada, sair),
    resumo,
    formularioCadastro(acao),
    formularioEntrar(acao),
    c.no,
  )
  return { no, atualizar }
}

async function atualizarResumo(resumo) {
  limpar(resumo)
  const p = personaAtual()
  if (!p || p.situacao !== 'ativa') return
  const r = await chamar('cliente.resumo', {}, cliente.persona)
  if (!r.ok) {
    resumo.append(`Resumo: ✗ ${r.mensagem} (${r.erro})`)
    return
  }
  const d = r.dados
  resumo.append(
    `Olá, ${d.primeiro_nome} (${d.iniciais}) · saldo ${d.disponivel} pontos · em análise ${d.em_analise} · ` +
      `${d.total_cupons} cupons · ${d.total_resgates} resgates · avisos não lidos ${d.nao_lidas}` +
      (d.termos_pendentes ? ' · termos pendentes' : ''),
  )
}

/** CPF fictício com os dígitos verificadores certos (só para teste; nunca um CPF real). */
function cpfFicticio() {
  const n = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10))
  if (n.every((d) => d === n[0])) n[8] = (n[8] + 1) % 10
  const dv = (base) => {
    const soma = base.reduce((s, d, i) => s + d * (base.length + 1 - i), 0)
    const resto = (soma * 10) % 11
    return resto === 10 ? 0 : resto
  }
  n.push(dv(n))
  n.push(dv(n))
  return `${n.slice(0, 3).join('')}.${n.slice(3, 6).join('')}.${n.slice(6, 9).join('')}-${n.slice(9).join('')}`
}

const sufixo = () => Math.random().toString(16).slice(2, 10)

function formularioCadastro(acao) {
  const nome = entrada({ valor: 'Maria Teste Ficticia', maxlength: '80' })
  const cpf = entrada({ valor: cpfFicticio(), maxlength: '14' })
  const nascimento = el('input', { type: 'date', valor: '1995-05-20' })
  const email = entrada({ valor: `manual-${sufixo()}@teste.local`, maxlength: '120' })
  const celular = entrada({ placeholder: 'opcional: (11) 91234-5678', maxlength: '20' })
  const senha = entrada({ type: 'password', valor: `Teste${sufixo()}9`, maxlength: '72' })
  const termos = el('input', { type: 'checkbox', checked: true })
  const marketing = el('input', { type: 'checkbox' })
  return el(
    'details',
    { class: 'formulario' },
    el('summary', { texto: 'Cadastro manual (para testar o formulário e as mensagens de erro)' }),
    el('p', {
      class: 'explica',
      texto:
        'Só dados fictícios: o e-mail precisa terminar em @teste.local. Mude um campo para ver a recusa do serviço (CPF inválido, menor de 18, senha fraca, e-mail repetido…). A senha fica guardada só no arquivo da sessão de teste, fora do repositório.',
    }),
    el(
      'div',
      { class: 'grade' },
      campo('Nome completo', nome),
      campo('CPF', cpf),
      campo('Nascimento', nascimento),
      campo('E-mail', email),
      campo('Celular', celular),
      campo('Senha', senha, 'letras e números, 8+ caracteres'),
    ),
    linha(
      el('label', {}, termos, ' Aceito o regulamento e a política de privacidade'),
      el('label', {}, marketing, ' Quero receber novidades'),
    ),
    linha(
      botao('Gerar outro CPF fictício', () => {
        cpf.value = cpfFicticio()
      }),
      botao('Cadastrar', async () => {
        const dados = {
          nome: nome.value,
          cpf: cpf.value,
          nascimento: nascimento.value,
          email: email.value,
          senha: senha.value,
          aceite_termos: termos.checked,
          marketing: marketing.checked,
          ...(celular.value.trim() === '' ? {} : { celular: celular.value }),
        }
        const r = await acao('cliente.cadastrar', dados, null, (d) =>
          el('p', { texto: `Cadastro pendente de ${d.email}. Agora clique em "Confirmar e-mail".` }),
        )
        if (r.ok) {
          email.value = `manual-${sufixo()}@teste.local`
          cpf.value = cpfFicticio()
        }
      }),
    ),
  )
}

function formularioEntrar(acao) {
  const email = entrada({ placeholder: 'algo@teste.local', maxlength: '120' })
  const senha = entrada({ type: 'password', maxlength: '72' })
  return el(
    'details',
    { class: 'formulario' },
    el('summary', { texto: 'Entrar com e-mail e senha' }),
    el('div', { class: 'grade' }, campo('E-mail', email), campo('Senha', senha)),
    botao('Entrar', async () => {
      const r = await acao('cliente.entrar', { email: email.value, senha: senha.value }, null, (d) =>
        el('p', { texto: `Olá, ${d.primeiro_nome}! Sessão salva.` }),
      )
      if (r.ok) senha.value = ''
    }),
  )
}

// ── Cartela ──

function secaoCartela() {
  const c = caixa()
  return secao(
    'Cartela',
    'leituras.cartela: saldo (soma do livro-razão, nunca um número guardado), pontos em análise, o próximo prêmio e as últimas atividades.',
    botao('Ver cartela', () => chamarEMostrar(c, 'cliente.cartela', {}, cliente.persona)),
    c.no,
  )
}

// ── Cupom em passos ──

function secaoCupom() {
  const chave = entrada({ maxlength: '44', size: '50', placeholder: '44 caracteres da chave de acesso' })
  const qr = el('textarea', { rows: '2', placeholder: 'ou cole aqui o texto do QR (v1, v2 ou v3)' })
  const usarQr = el('input', { type: 'checkbox' })
  const c1 = caixa()
  const c2 = caixa()
  const c3 = caixa()
  const fotoPronta = el('p', { class: 'nota', texto: 'Nenhuma foto enviada ainda.' })
  const itens = el('div')
  const total = el('p', { class: 'nota' })
  const quantidades = new Map()

  function desenharItens() {
    limpar(itens)
    quantidades.clear()
    if (cliente.catalogo.length === 0) {
      itens.append(el('p', { class: 'nota', texto: 'Catálogo não carregado.' }))
      return
    }
    const atualizarTotal = () => {
      let pontos = 0
      for (const p of cliente.catalogo) pontos += (Number(quantidades.get(p.sku)?.value) || 0) * p.pontos
      total.textContent = `Total (conta da página, só para referência; o banco recalcula): ${pontos} pontos`
    }
    itens.append(
      tabela(cliente.catalogo, [
        { titulo: 'Produto', valor: (p) => `${p.nome} ${p.embalagem}` },
        { titulo: 'SKU', valor: (p) => p.sku },
        { titulo: 'Pontos', valor: (p) => `${p.pontos}${p.acelerador ? ' (acelerador)' : ''}` },
        {
          titulo: 'Quantidade',
          valor: (p) => {
            const q = el('input', {
              type: 'number',
              min: '0',
              max: '99',
              valor: '0',
              class: 'qtd',
              oninput: atualizarTotal,
            })
            quantidades.set(p.sku, q)
            return q
          },
        },
      ]),
    )
    const trad = quantidades.get('trad')
    const limao = quantidades.get('limao')
    if (trad) trad.value = '2'
    if (limao) limao.value = '1'
    atualizarTotal()
  }

  void chamar('cliente.catalogo').then((r) => {
    cliente.catalogo = r.ok ? r.dados : []
    desenharItens()
  })

  return secao(
    'Enviar cupom',
    'Os três passos do assistente: (1) a chave é conferida no servidor (formato, DV, CNPJ, modelo 65, mês da campanha, se já foi usada); (2) a foto fictícia é montada em bytes, enviada à URL de upload de uso único (o servidor do app faz o papel do celular) e tratada sem decodificar (assinatura JPEG, dimensões, metadados removidos, hashes); (3) o envio grava o cupom em análise com os pontos lidos do catálogo pelo banco, no limite de 5 por dia.',
    el('h3', { texto: '1. Chave de acesso' }),
    linha(
      campo('Chave', chave),
      botao('Gerar chave fictícia', async () => {
        const r = await chamar('cliente.gerarChave')
        if (r.ok) {
          chave.value = r.dados.chave
          qr.value = r.dados.qr
        }
      }),
    ),
    campo(
      'Texto do QR',
      qr,
      'o QR de uma nota fictícia (endereço exemplo.test); o servidor lê o QR e manda só a chave',
    ),
    linha(
      el('label', {}, usarQr, ' Conferir pelo texto do QR em vez da chave'),
      botao('Conferir chave', async () => {
        const r = await chamarEMostrar(
          c1,
          'cliente.checarChave',
          usarQr.checked ? { qr: qr.value } : { chave: chave.value },
          cliente.persona,
        )
        if (r.ok) chave.value = r.dados.chave
      }),
    ),
    c1.no,
    el('h3', { texto: '2. Foto do cupom' }),
    el('p', {
      class: 'explica',
      texto:
        'Só foto fictícia nesta semana (regra do dev): uma imagem cinza montada em bytes, com EXIF/GPS falsos que o servidor tem de remover. Sem foto real e sem foto da internet.',
    }),
    linha(
      botao('Tirar foto fictícia e enviar', async () => {
        const r = await chamarEMostrar(c2, 'cliente.enviarFoto', {}, cliente.persona)
        if (r.ok) {
          cliente.fotoId = r.dados.foto_id
          fotoPronta.textContent = `Foto pronta para o envio: ${r.dados.foto_id.slice(0, 8)}… (${r.dados.bytes_final} bytes depois do tratamento)`
        }
      }),
      fotoPronta,
    ),
    c2.no,
    el('h3', { texto: '3. Itens e envio' }),
    itens,
    total,
    botao('Enviar cupom', async () => {
      const lista = [...quantidades].map(([sku, q]) => ({ sku, qtd: Number(q.value) || 0 })).filter((i) => i.qtd > 0)
      const dados = {
        chave: chave.value,
        itens: lista,
        fotos: cliente.fotoId ? [cliente.fotoId] : [],
        idem: cliente.idem,
      }
      const r = await chamarEMostrar(c3, 'cliente.enviarCupom', dados, cliente.persona, (d) =>
        el(
          'div',
          {},
          el('p', {
            class: 'destaque',
            texto: `Cupom ${d.protocolo} em análise: ${d.pontos} pontos (análise até ${quando(d.prazo_ate)}).`,
          }),
          el('p', {
            class: 'nota',
            texto: 'O protocolo ficou guardado: na aba Auditor, "Abrir por protocolo" já vem preenchido com ele.',
          }),
          mostrarDados(d),
        ),
      )
      if (r.ok) {
        gravarLocal('ultimo-protocolo', r.dados.protocolo)
        cliente.idem = novoIdem()
        cliente.fotoId = null
        fotoPronta.textContent = 'Nenhuma foto enviada ainda (cada cupom precisa de uma foto nova).'
      }
    }),
    el('p', {
      class: 'nota',
      texto: 'Repetir o envio com o mesmo formulário (mesmo idem) devolve o mesmo cupom, sem duplicar.',
    }),
    c3.no,
  )
}

// ── Meus cupons ──

function secaoMeusCupons() {
  const c = caixa()
  const desenhar = (d) =>
    el(
      'div',
      {},
      d.itens.length === 0
        ? el('p', { class: 'nota', texto: 'Nenhum cupom ainda.' })
        : tabela(d.itens, [
            { titulo: 'Protocolo', valor: (i) => i.protocolo },
            { titulo: 'Situação', valor: (i) => i.status + (i.corrigido ? ' (corrigido)' : '') },
            { titulo: 'Pontos', valor: (i) => i.pontos },
            { titulo: 'Loja', valor: (i) => i.loja ?? `CNPJ ${i.cnpj}` },
            { titulo: 'Emissão', valor: (i) => i.emissao },
            { titulo: 'Enviado em', valor: (i) => quando(i.enviado_em) },
            { titulo: 'Motivo', valor: (i) => i.motivo ?? '—' },
            {
              titulo: 'Reenvio',
              valor: (i) => (i.pode_reenviar ? botao('Reenviar com foto nova', () => reenviar(i.protocolo)) : '—'),
            },
          ]),
    )
  async function reenviar(protocolo) {
    c.carregando('Enviando uma foto nova…')
    const foto = await chamar('cliente.enviarFoto', {}, cliente.persona)
    if (!foto.ok) {
      c.mostrar(foto)
      return
    }
    await chamarEMostrar(
      c,
      'cliente.reenviarCupom',
      { protocolo, fotos: [foto.dados.foto_id], idem: novoIdem() },
      cliente.persona,
    )
  }
  return secao(
    'Meus cupons',
    'leituras.historicoCupons: cada cupom com a situação, os pontos e, se reprovado por foto ilegível, o reenvio (só foto nova; itens e pontos ficam os do 1º envio).',
    botao('Ver meus cupons', () => chamarEMostrar(c, 'cliente.historicoCupons', {}, cliente.persona, desenhar)),
    c.no,
  )
}

// ── Prêmios e resgate ──

function secaoPremios() {
  const c = caixa()
  const cResgate = caixa()
  const premio = el('select', {}, el('option', { value: '', texto: '(veja os prêmios primeiro)' }))
  const cep = entrada({ valor: '01001-000', maxlength: '9' })
  const logradouro = entrada({ valor: 'Praça da Sé', maxlength: '120' })
  const numero = entrada({ valor: '100', maxlength: '10' })
  const complemento = entrada({ placeholder: 'opcional', maxlength: '60' })
  const bairro = entrada({ valor: 'Sé', maxlength: '80' })
  const cidade = entrada({ valor: 'São Paulo', maxlength: '80' })
  const uf = entrada({ valor: 'SP', maxlength: '2', size: '3' })
  const usarGuardada = el('input', { type: 'checkbox', checked: true })
  const senha = entrada({ type: 'password', maxlength: '72', placeholder: 'se não usar a guardada' })
  let idem = novoIdem()

  function preencherPremios(lista) {
    limpar(premio)
    premio.append(el('option', { value: '', texto: lista.length === 0 ? '(nenhum prêmio ativo)' : '— escolha —' }))
    for (const p of lista) {
      premio.append(
        el('option', {
          value: String(p.id),
          texto: `#${p.id} ${p.nome} · ${p.faixa_pontos} pontos · ${p.disponivel} disponíveis`,
        }),
      )
    }
  }

  const desenhar = (lista) => {
    cliente.premios = lista
    preencherPremios(lista)
    if (lista.length === 0) {
      return el('p', { class: 'nota', texto: 'Nenhum prêmio ativo. Na aba Auditor, crie e ative um prêmio de teste.' })
    }
    return tabela(lista, [
      { titulo: 'Id', valor: (p) => p.id },
      { titulo: 'Prêmio', valor: (p) => `${p.nome} (${p.modelo})` },
      { titulo: 'Faixa', valor: (p) => `${p.faixa_pontos} pontos` },
      { titulo: 'Estado', valor: (p) => p.estado },
      { titulo: 'Disponível', valor: (p) => p.disponivel },
      {
        titulo: '',
        valor: (p) =>
          botao('Escolher', () => {
            premio.value = String(p.id)
            idem = novoIdem()
          }),
      },
    ])
  }

  return secao(
    'Prêmios e resgate',
    'leituras.premiosLogado e resgate.pedir: o resgate pede a senha de novo e o Turnstile, cifra o endereço no servidor, debita os pontos no livro-razão e reserva o estoque sob trava. O pedido nasce "solicitado" e espera a conferência da logística.',
    botao('Ver prêmios', () => chamarEMostrar(c, 'cliente.premios', {}, cliente.persona, desenhar)),
    c.no,
    el('h3', { texto: 'Resgatar' }),
    el(
      'div',
      { class: 'grade' },
      campo('Prêmio', premio),
      campo('CEP', cep),
      campo('Logradouro', logradouro),
      campo('Número', numero),
      campo('Complemento', complemento),
      campo('Bairro', bairro),
      campo('Cidade', cidade),
      campo('UF', uf),
    ),
    el('p', { class: 'nota', texto: 'Endereço fictício (um logradouro público), só para teste.' }),
    linha(
      botao('Buscar CEP (ViaCEP)', async () => {
        const r = await chamarEMostrar(cResgate, 'cliente.cep', { cep: cep.value }, cliente.persona)
        if (r.ok) {
          if (r.dados.logradouro) logradouro.value = r.dados.logradouro
          if (r.dados.bairro) bairro.value = r.dados.bairro
          cidade.value = r.dados.cidade
          uf.value = r.dados.uf
        }
      }),
    ),
    linha(el('label', {}, usarGuardada, ' Usar a senha de teste guardada'), campo('Senha', senha)),
    botao('Confirmar resgate', async () => {
      const dados = {
        premio_id: premio.value,
        idem,
        endereco: {
          cep: cep.value,
          logradouro: logradouro.value,
          numero: numero.value,
          complemento: complemento.value,
          bairro: bairro.value,
          cidade: cidade.value,
          uf: uf.value,
        },
        ...(usarGuardada.checked ? { usar_senha_guardada: true } : { senha: senha.value }),
      }
      const r = await chamarEMostrar(cResgate, 'cliente.resgatar', dados, cliente.persona, (d) =>
        el(
          'div',
          {},
          el('p', {
            class: 'destaque',
            texto: `Resgate confirmado! ${d.protocolo} · ${d.status} · saldo depois: ${d.saldo_apos} pontos.`,
          }),
          mostrarDados(d),
        ),
      )
      if (r.ok) idem = novoIdem()
    }),
    el('p', {
      class: 'nota',
      texto: 'Clicar duas vezes no mesmo formulário (mesmo idem) devolve o mesmo resgate, sem debitar de novo.',
    }),
    cResgate.no,
  )
}

function secaoMeusResgates() {
  const c = caixa()
  const desenhar = (d) =>
    d.itens.length === 0
      ? el('p', { class: 'nota', texto: 'Nenhum resgate ainda.' })
      : tabela(d.itens, [
          { titulo: 'Protocolo', valor: (i) => i.protocolo },
          { titulo: 'Prêmio', valor: (i) => `${i.premio.nome} (${i.premio.modelo})` },
          { titulo: 'Pontos', valor: (i) => i.pontos },
          { titulo: 'Situação', valor: (i) => i.status + (i.cancelado ? ' (cancelado)' : '') },
          { titulo: 'Linha do tempo', valor: (i) => i.eventos.map((e) => `${e.status} ${quando(e.em)}`).join(' → ') },
          { titulo: 'Rastreio', valor: (i) => i.rastreio ?? '—' },
        ])
  return secao(
    'Meus resgates',
    'leituras.historicoResgates: a linha do tempo de cada resgate (solicitado → aprovado → separado → enviado → entregue).',
    botao('Ver meus resgates', () => chamarEMostrar(c, 'cliente.historicoResgates', {}, cliente.persona, desenhar)),
    c.no,
  )
}

function secaoAvisos() {
  const c = caixa()
  return secao(
    'Avisos (o sino)',
    'avisos.listar e avisos.marcarLidas: cupom aprovado ou reprovado, resgate andando…',
    linha(
      botao('Ver avisos', () => chamarEMostrar(c, 'cliente.avisos', {}, cliente.persona)),
      botao('Marcar todos como lidos', () => chamarEMostrar(c, 'cliente.marcarLidas', {}, cliente.persona)),
    ),
    c.no,
  )
}

function secaoPerfil() {
  const c = caixa()
  return secao(
    'Perfil e regras',
    'conta.perfil devolve tudo mascarado (CPF ***.123.456-**, celular com asteriscos). As regras são públicas (sem login).',
    linha(
      botao('Ver meu perfil', () => chamarEMostrar(c, 'cliente.perfil', {}, cliente.persona)),
      botao('Ver regras da campanha', () => chamarEMostrar(c, 'cliente.regras')),
    ),
    c.no,
  )
}

// ═══ AUDITOR ═══════════════════════════════════════════════════════════════════════════════════════════════════

const auditor = { persona: lerLocal('persona-auditor'), personas: [], motivos: [] }

function definirPersonaAuditor(rotulo) {
  auditor.persona = rotulo
  gravarLocal('persona-auditor', rotulo)
}

function desenharAuditor() {
  const barra = barraDoAuditor()
  const areaDoCupom = el('div')
  palco.append(
    secao(
      'Auditor',
      'O auditor de teste nasce como nos roteiros: conta confirmada pela API de administração, com o papel auditor ainda inativo. O papel só vale depois do TOTP de verdade (cadastrado e conferido no Auth); o segredo vai para o cofre de teste fora do repositório e o código é gerado na hora do servidor. A sessão do painel vale até 8 h.',
      barra.no,
    ),
    secaoFila(),
    secaoPegar(areaDoCupom),
    secao(
      'Cupom reservado',
      'moderacao.ver: participante mascarado, loja, itens com os pontos, sinais de risco e a página oficial da nota. A foto é pedida ao moderacao.foto (URL de 60 s, registrada como vista: sem isso o banco não deixa decidir). O auditor decide; nenhum sinal automático aprova ou reprova.',
      areaDoCupom,
    ),
    secaoPremiosDoAuditor(),
  )
  limpar(areaDoCupom).append(el('p', { class: 'nota', texto: 'Pegue um cupom da fila ou abra pelo protocolo.' }))
  void barra.atualizar()
}

/** A barra do auditor, como a do cliente: criada uma vez; `atualizar` refaz a lista, os botões e a moldura (eu). */
function barraDoAuditor() {
  const c = caixa()
  const eu = el('p', { class: 'resumo' })
  const escolha = el('select', {
    onchange: (e) => {
      definirPersonaAuditor(e.target.value || null)
      void atualizar()
    },
  })

  async function atualizar() {
    const r = await chamar('auditor.personas')
    auditor.personas = r.ok ? r.dados : []
    if (auditor.persona && !auditor.personas.some((p) => p.rotulo === auditor.persona)) definirPersonaAuditor(null)
    if (!auditor.persona && auditor.personas.length > 0) definirPersonaAuditor(auditor.personas[0].rotulo)
    limpar(escolha).append(
      el('option', {
        value: '',
        texto: auditor.personas.length === 0 ? '(nenhum auditor de teste ainda)' : '— escolha —',
      }),
      ...auditor.personas.map((p) =>
        el('option', {
          value: p.rotulo,
          selected: p.rotulo === auditor.persona,
          texto: `${p.email} · ${SITUACAO[p.situacao]}`,
        }),
      ),
    )
    const temPersona = Boolean(auditor.persona)
    entrar.disabled = !temPersona
    sair.disabled = !temPersona
    apagar.disabled = !temPersona
    await atualizarEu(eu)
  }

  async function acao(nome, persona, aoDarCerto = () => undefined) {
    const r = await chamarEMostrar(c, nome, {}, persona)
    if (r.ok) {
      aoDarCerto(r)
      await atualizar()
    }
  }

  const criar = botao('Criar auditor de teste (com TOTP)', async () => {
    c.carregando('Criando a conta, cadastrando o TOTP e entrando no painel (leva alguns segundos)…')
    const r = await chamar('auditor.criar')
    c.mostrar(r)
    if (r.ok) {
      definirPersonaAuditor(r.dados.persona)
      await atualizar()
    }
  })
  const entrar = botao('Entrar de novo (senha + TOTP)', () => acao('auditor.entrar', auditor.persona))
  const sair = botao('Sair', () => acao('auditor.sair', auditor.persona))
  const apagar = botao('Apagar este auditor de teste', () =>
    acao('auditor.apagar', auditor.persona, () => definirPersonaAuditor(null)),
  )

  const no = el(
    'div',
    {},
    linha(campo('Auditor em uso', escolha), botao('Atualizar', atualizar)),
    linha(criar, entrar, sair, apagar),
    eu,
    c.no,
  )
  return { no, atualizar }
}

async function atualizarEu(eu) {
  limpar(eu)
  if (!auditor.persona) return
  const r = await chamar('auditor.eu', {}, auditor.persona)
  if (!r.ok) {
    eu.append(`Painel: ✗ ${r.mensagem} (${r.erro}). Use "Entrar de novo".`)
    return
  }
  const d = r.dados
  eu.append(
    `${d.nome || '(sem nome)'} · papel: ${d.papeis.join(', ') || 'nenhum'} · ${d.mfa_ativo ? 'MFA ativo' : 'MFA pendente'} · ` +
      `sessão do painel até ${quando(d.sessao_expira_em)} · telas: ${d.telas.join(', ')}`,
  )
}

function secaoFila() {
  const c = caixa()
  return secao(
    'Fila',
    'moderacao.fila: só números (total, por sinal, o mais antigo); a fila é cega, sem dado pessoal.',
    botao('Ver fila', () => chamarEMostrar(c, 'auditor.fila', {}, auditor.persona)),
    c.no,
  )
}

function secaoPegar(areaDoCupom) {
  const c = caixa()
  const sinal = el(
    'select',
    {},
    el('option', { value: '', texto: 'qualquer sinal' }),
    SINAIS.map((s) => el('option', { value: s, texto: s })),
  )
  const protocolo = entrada({ valor: lerLocal('ultimo-protocolo') ?? '', placeholder: 'C-123', size: '12' })
  const motivo = entrada({ valor: 'Conferência do cupom enviado pelo app provisório', maxlength: '200', size: '50' })
  const abrirCupom = async (r) => {
    c.mostrar(r, (d) =>
      el('p', {
        texto: `Reservado: ${d.protocolo} até ${HORA.format(new Date(d.reservado_ate))} (5 min, renovados a cada ação).`,
      }),
    )
    if (r.ok) await mostrarCupom(areaDoCupom, r.dados.id)
  }
  return secao(
    'Pegar um cupom',
    'moderacao.proximo sorteia entre os 10 primeiros da fila (por risco e idade): pode não ser o cupom que você acabou de enviar, porque o dev tem outros na fila. Para o seu, use "Abrir por protocolo" (exige um motivo, que fica na auditoria).',
    linha(
      campo('Filtro', sinal),
      botao('Próximo da fila', async () => {
        c.carregando()
        await abrirCupom(await chamar('auditor.proximo', sinal.value ? { sinal: sinal.value } : {}, auditor.persona))
      }),
    ),
    linha(
      campo('Protocolo', protocolo),
      campo('Motivo', motivo, 'Não escreva dados pessoais no motivo.'),
      botao('Usar o último cupom do cliente', () => {
        protocolo.value = lerLocal('ultimo-protocolo') ?? ''
      }),
      botao('Abrir por protocolo', async () => {
        c.carregando()
        await abrirCupom(
          await chamar('auditor.abrir', { protocolo: protocolo.value.trim(), motivo: motivo.value }, auditor.persona),
        )
      }),
    ),
    c.no,
  )
}

async function mostrarCupom(area, id) {
  limpar(area).append(el('p', { class: 'nota', texto: 'Carregando o cupom…' }))
  const r = await chamar('auditor.ver', { id }, auditor.persona)
  limpar(area)
  if (!r.ok) {
    const c = caixa()
    c.mostrar(r)
    area.append(c.no)
    return
  }
  const d = r.dados
  if (auditor.motivos.length === 0) {
    const m = await chamar('auditor.motivos', {}, auditor.persona)
    if (m.ok) auditor.motivos = m.dados
  }

  const fotos = el('div', { class: 'fotos' })
  for (const f of d.fotos) {
    const quadro = el('figure', {}, el('figcaption', { texto: `Foto ${f.ordem}: carregando…` }))
    fotos.append(quadro)
    void buscarFoto(auditor.persona, d.id, f.foto_id).then((foto) => {
      limpar(quadro)
      if (foto.ok) {
        quadro.append(
          el('img', { src: foto.url, alt: `Foto ${f.ordem} do cupom ${d.protocolo}` }),
          el('figcaption', { texto: `Foto ${f.ordem} · vista (registrada no banco); a URL de 60 s ficou no servidor` }),
        )
      } else {
        quadro.append(el('figcaption', { class: 'erro', texto: `Foto ${f.ordem}: ✗ ${foto.mensagem} (${foto.erro})` }))
      }
    })
  }

  const aprovadas = new Map()
  const itens = tabela(d.itens, [
    { titulo: 'Produto', valor: (i) => `${i.nome} ${i.embalagem}` },
    { titulo: 'SKU', valor: (i) => i.sku },
    { titulo: 'Qtd declarada', valor: (i) => i.qtd },
    { titulo: 'Pontos un.', valor: (i) => i.pontos_unit },
    { titulo: 'Pontos', valor: (i) => i.pontos + (i.acima_limite ? ' ⚠ acima do limite' : '') },
    {
      titulo: 'Qtd aprovada (para corrigir)',
      valor: (i) => {
        const q = el('input', { type: 'number', min: '0', max: String(i.qtd), valor: String(i.qtd), class: 'qtd' })
        aprovadas.set(i.sku, q)
        return q
      },
    },
  ])

  const pagina = el(
    'select',
    {},
    el('option', { value: '', texto: d.pagina.obrigatoria ? '— obrigatório escolher —' : '(não conferi)' }),
    el('option', { value: 'confere', texto: 'confere (aprovar ou corrigir)' }),
    el('option', { value: 'diverge', texto: 'diverge (reprovar)' }),
    el('option', { value: 'nao_consegui', texto: 'não consegui abrir (liberar e adiar 60 min)' }),
  )
  const motivo = el(
    'select',
    {},
    auditor.motivos.map((m) =>
      el('option', { value: String(m.id), texto: `${m.texto}${m.permite_reenvio ? ' (permite reenvio)' : ''}` }),
    ),
  )
  const cDecisao = caixa()
  const cFicha = caixa()
  const decidir = async (dados) => {
    const comPagina = pagina.value ? { ...dados, pagina: pagina.value } : dados
    const r2 = await chamarEMostrar(cDecisao, 'auditor.decidir', { id: d.id, ...comPagina }, auditor.persona, (s) =>
      el('p', {
        class: 'destaque',
        texto: `${d.protocolo}: ${s.status}${s.pontos_creditados === undefined ? '' : ` · ${s.pontos_creditados} pontos creditados`}${s.permite_reenvio ? ' · o participante pode reenviar' : ''}`,
      }),
    )
    return r2
  }

  area.append(
    el('h3', { texto: `${d.protocolo} · risco ${d.risco} · reservado até ${HORA.format(new Date(d.reservado_ate))}` }),
    mostrarDados({
      enviado_em: d.enviado_em,
      emissao: d.emissao,
      reenvio_de: d.reenvio_de,
      pontos_declarados: d.pontos_declarados,
      teto: d.teto,
    }),
    el('h4', { texto: 'Participante (mascarado)' }),
    mostrarDados(d.participante),
    linha(
      botao('Ver ficha do participante', () =>
        chamarEMostrar(cFicha, 'auditor.ficha', { protocolo: d.protocolo }, auditor.persona),
      ),
    ),
    cFicha.no,
    el('h4', { texto: 'Loja' }),
    mostrarDados(d.loja),
    el('h4', { texto: 'Sinais' }),
    d.sinais.length === 0
      ? el('p', { class: 'nota', texto: 'Nenhum sinal.' })
      : el(
          'ul',
          {},
          d.sinais.map((s) =>
            el('li', {
              texto: `${s.codigo} (${s.gravidade}) ${Object.keys(s.params).length ? JSON.stringify(s.params) : ''}`,
            }),
          ),
        ),
    el('h4', { texto: 'Página oficial da nota' }),
    el(
      'p',
      {},
      `Conferência ${d.pagina.obrigatoria ? 'OBRIGATÓRIA' : 'opcional'} · `,
      // Só vira link um endereço https (nada de javascript: ou outro esquema, venha de onde vier).
      d.pagina.url && /^https:\/\/[^\s]+$/.test(d.pagina.url)
        ? el('a', {
            href: d.pagina.url,
            target: '_blank',
            rel: 'noopener noreferrer',
            texto: 'abrir a página da SEFAZ da UF',
          })
        : d.pagina.url
          ? `endereço fora do padrão (não virou link): ${d.pagina.url}`
          : 'sem endereço para esta UF',
    ),
    linha(
      el('code', { class: 'chave', texto: d.chave }),
      botao('Copiar chave', async () => {
        try {
          await navigator.clipboard.writeText(d.chave)
        } catch {
          // Sem permissão de área de transferência: a chave continua visível para copiar à mão.
        }
      }),
    ),
    el('p', {
      class: 'nota',
      texto:
        'A chave é fictícia: a página da SEFAZ não vai achar a nota. Na conferência de teste, escolha "confere" ou "diverge" à vontade.',
    }),
    el('h4', { texto: 'Fotos' }),
    fotos,
    el('h4', { texto: 'Itens' }),
    itens,
    el('h4', { texto: 'Decisão' }),
    linha(campo('Página oficial', pagina), campo('Motivo da reprovação', motivo)),
    linha(
      botao('Aprovar', () => decidir({ decisao: 'aprovar' }), 'primario'),
      botao('Corrigir quantidades (só para menos)', () =>
        decidir({
          decisao: 'corrigir',
          itens: [...aprovadas].map(([sku, q]) => ({ sku, qtd_aprovada: Number(q.value) || 0 })),
        }),
      ),
      botao('Reprovar', () => decidir({ decisao: 'reprovar', motivo_id: Number(motivo.value) }), 'perigo'),
      botao('Liberar (devolve à fila)', () => decidir({ decisao: 'liberar' })),
    ),
    el('p', {
      class: 'nota',
      texto:
        'Regras do banco: "confere" só com aprovar ou corrigir, "diverge" só com reprovar, "não consegui" só com liberar (aí o cupom só volta à fila em 60 min); teto de 90 decisões por hora; correção só para menos.',
    }),
    cDecisao.no,
  )
}

function secaoPremiosDoAuditor() {
  const c = caixa()
  const cCriar = caixa()
  const nome = entrada({ valor: 'Prêmio de teste do app', maxlength: '80' })
  const modelo = entrada({ valor: 'Modelo de teste', maxlength: '80' })
  const faixa = el('input', { type: 'number', min: '1', valor: '4', class: 'qtd' })
  const valor = entrada({ valor: '19.90', size: '8' })
  const estoqueInicial = el('input', { type: 'number', min: '0', valor: '2', class: 'qtd' })
  let idem = novoIdem()

  const listar = () =>
    chamarEMostrar(c, 'auditor.estoque', {}, auditor.persona, (lista) =>
      lista.length === 0
        ? el('p', { class: 'nota', texto: 'Nenhum prêmio cadastrado.' })
        : tabela(lista, [
            { titulo: 'Id', valor: (p) => p.premio_id },
            { titulo: 'Prêmio', valor: (p) => `${p.nome} (${p.modelo})` },
            { titulo: 'Faixa', valor: (p) => `${p.faixa_pontos} pontos` },
            {
              titulo: 'Estoque',
              valor: (p) => `${p.disponivel} disponíveis de ${p.estoque_total} (${p.reservado} reservados)`,
            },
            { titulo: 'Estado', valor: (p) => p.estado },
            { titulo: 'No site', valor: (p) => (p.ativo ? 'ativo' : 'inativo') },
            {
              titulo: '',
              valor: (p) =>
                botao(p.ativo ? 'Desativar' : 'Ativar', async () => {
                  await chamarEMostrar(
                    cCriar,
                    p.ativo ? 'auditor.desativarPremio' : 'auditor.ativarPremio',
                    { id: p.premio_id },
                    auditor.persona,
                  )
                  await listar()
                }),
            },
          ]),
    )

  return secao(
    'Prêmios (todo auditor edita)',
    'estoque.listar, premios.criar, premios.ativar e premios.desativar, com histórico e auditoria. O dev não tem prêmio ativo: crie um de teste com faixa baixa (ex.: os pontos de um cupom), ative, resgate na aba Cliente e depois desative.',
    botao('Ver prêmios e estoque', listar),
    c.no,
    el('h3', { texto: 'Criar prêmio de teste' }),
    el(
      'div',
      { class: 'grade' },
      campo('Nome', nome),
      campo('Modelo', modelo),
      campo('Faixa (pontos)', faixa),
      campo('Valor de mercado (R$)', valor),
      campo('Estoque inicial', estoqueInicial),
    ),
    botao('Criar (nasce inativo)', async () => {
      const r = await chamarEMostrar(
        cCriar,
        'auditor.criarPremio',
        {
          nome: nome.value,
          modelo: modelo.value,
          faixa_pontos: Number(faixa.value),
          valor_mercado: Number(valor.value.replace(',', '.')),
          estoque_inicial: Number(estoqueInicial.value),
          idem,
        },
        auditor.persona,
        (d) =>
          el('p', {
            texto: `Prêmio #${d.id} ${d.repetido ? 'já existia com este idem' : 'criado (inativo)'}. Ative na lista acima.`,
          }),
      )
      if (r.ok) {
        idem = novoIdem()
        await listar()
      }
    }),
    cCriar.no,
  )
}

// ── Início ──────────────────────────────────────────────────────────────────────────────────────────────────────

async function iniciar() {
  const r = await chamar('app.estado')
  const alvo = document.getElementById('alvo')
  if (r.ok)
    alvo.textContent = `Projeto-alvo: ${r.dados.projeto}${r.dados.desenvolvimento ? ' (desenvolvimento ✓)' : ''}`
  else alvo.textContent = `Servidor: ✗ ${r.mensagem}`
  abrirAba(lerLocal('aba') ?? 'cliente')
}

void iniciar()
