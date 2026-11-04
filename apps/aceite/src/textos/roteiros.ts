/**
 * Os cinco roteiros de aceite (plano v3 §8; `apps/cli/src/roteiros/`), explicados passo a passo, na ordem exata em que
 * a CLI os roda. `textos.test.ts` confere essa ordem contra os próprios roteiros.
 */
import {
  ATE_O_CUPOM_EM_ANALISE,
  cartela,
  contaConfirmar,
  contaCriar,
  contaEntrar,
  contaResumo,
  contaResumoDepoisDeSair,
  contaSair,
  cupomProcessar,
  cupomUrl,
  entradaDaEquipe,
  moderacaoAbrir,
  moderacaoAprovar,
  moderacaoFoto,
  moderacaoVer,
  sairDoParticipante,
} from './passos.ts'
import type { ExplicacaoDoPasso, Roteiro } from './tipos.ts'

const LIMPEZA_COMUM =
  'Depois do último passo (ou do passo que falhou), o roteiro apaga o que criou: as contas da equipe de teste, as ' +
  'fotos temporárias e as pastas de sessão desta execução. O participante que enviou cupom fica no projeto de ' +
  'desenvolvimento, marcado como teste (decisão P-076: as tabelas só de inserção, como o livro-razão, prendem a ' +
  'conta). A limpeza roda sempre, mesmo quando um passo falha, e também precisa dar ✓.'

// ── Roteiro 1 ────────────────────────────────────────────────────────────────────────────────────────────────────

const ROTEIRO_1: Roteiro = {
  id: 'roteiro-1',
  numero: '1',
  titulo: 'Conta',
  resumo: 'Uma pessoa fictícia cria a conta, confirma o e-mail, entra, vê o cabeçalho do app e sai.',
  historia: [
    'Persona é uma participante inventada na hora: CPF gerado com dígito verificador válido, e-mail que termina em ' +
      '@teste.local, IP e aparelho sintéticos. Ela cria a conta, recebe o código de 10 dígitos (aqui pelo atalho do ' +
      'desenvolvimento, porque não sai e-mail de verdade), confirma, entra com e-mail e senha e vê o topo do app com ' +
      'o nome dela e o saldo zerado.',
    'Depois ela sai. O último passo prova que, depois de sair, ninguém consegue ler os dados dela com a sessão antiga.',
  ],
  duracao: 'cerca de 15 segundos',
  preparacao: null,
  limpeza:
    'A conta da Persona é apagada no fim (ela não enviou cupom, então nada a prende). A limpeza roda sempre, mesmo ' +
    'quando um passo falha, e também precisa dar ✓.',
  passos: [contaCriar, contaConfirmar, contaEntrar, contaResumo, contaSair, contaResumoDepoisDeSair],
}

// ── Roteiro 2 ────────────────────────────────────────────────────────────────────────────────────────────────────

const moderacaoFicha: ExplicacaoDoPasso = {
  comando: 'moderacao ficha',
  titulo: 'Ver a ficha do participante',
  quem: 'auditor',
  site: 'Botão "Ficha do participante": o histórico de cupons da pessoa e as contas ligadas a ela.',
  dentro:
    'O serviço "moderacao ficha" (função participant_sheet_for_review) só abre com o cupom reservado pelo próprio ' +
    'auditor, e cada abertura vai para a auditoria. Contas ligadas são as que usam o mesmo aparelho ou o mesmo ' +
    'endereço de entrega.',
  protecao: 'Mascarada como o "ver" (nada de e-mail, celular, endereço ou CPF completo); a gestão não abre a ficha.',
  conferir: '✓ com "ficha aberta (auditada): N cupons, N contas ligadas".',
}

const ROTEIRO_2: Roteiro = {
  id: 'roteiro-2',
  numero: '2',
  titulo: 'Cupom e auditoria',
  resumo: 'O participante envia um cupom com foto; um auditor confere e aprova; os pontos aparecem na cartela.',
  historia: [
    'Uma participante fictícia cria a conta e envia um cupom: a chave da nota (fictícia, com dígitos válidos), uma ' +
      'foto montada em bytes na hora e os itens (2 Baly Tradicional e 1 Baly Limão Sem Açúcar, 473 ml, 9 pontos). O cupom fica "em ' +
      'análise": nenhum ponto entra ainda.',
    'Um auditor de teste entra no painel da equipe com senha e autenticador, abre o cupom pelo protocolo (com ' +
      'motivo), vê os dados mascarados e a foto, olha a ficha da participante e aprova. Só então os 9 pontos entram ' +
      'na cartela dela.',
  ],
  duracao: '30 segundos a 1 minuto',
  preparacao:
    'Antes do primeiro passo, o roteiro cria o auditor de teste (com o papel de auditor, ainda sem autenticador) e ' +
    'monta a foto do cupom em bytes. Se a preparação falhar, nenhum passo roda.',
  limpeza: LIMPEZA_COMUM,
  passos: [
    ...ATE_O_CUPOM_EM_ANALISE,
    ...entradaDaEquipe('auditor'),
    moderacaoAbrir(),
    moderacaoVer(),
    moderacaoFoto,
    moderacaoFicha,
    moderacaoAprovar,
    cartela('✓ com "disponível 4, em análise 0": os pontos só entraram depois que o auditor aprovou.'),
    sairDoParticipante,
  ],
}

// ── Roteiro 3 ────────────────────────────────────────────────────────────────────────────────────────────────────

const premiosCriar: ExplicacaoDoPasso = {
  comando: 'premios criar',
  titulo: 'Cadastrar um prêmio de teste',
  quem: 'auditor',
  site: 'No painel, o auditor cadastra um prêmio: nome, faixa de pontos, modelo, valor de mercado e estoque inicial.',
  dentro:
    'O serviço "premios criar" grava o prêmio em reward_products, inativo. Aqui ele custa exatamente os 9 pontos do ' +
    'cupom e tem 1 unidade. Todo auditor pode editar prêmios (decisão do responsável), com histórico e auditoria.',
  protecao: 'Só a equipe com papel e autenticador; a mudança vai para a auditoria e gera alerta para a gestão.',
  conferir: '✓ com "prêmio de teste N criado inativo (faixa 9, 1 unidade)".',
}

const premiosAtivar: ExplicacaoDoPasso = {
  comando: 'premios ativar',
  titulo: 'Ativar o prêmio',
  quem: 'auditor',
  site: 'O auditor liga o prêmio para ele aparecer no site.',
  dentro: 'O serviço "premios ativar" muda o prêmio para ativo; a partir daí ele pode ser resgatado.',
  protecao: 'Prêmio que já teve resgate nunca é apagado, só desativado (a limpeza do roteiro desativa este).',
  conferir: '✓ com "prêmio N ativo".',
}

const resgatePedir: ExplicacaoDoPasso = {
  comando: 'resgate pedir',
  titulo: 'Pedir o resgate do prêmio',
  quem: 'participante',
  site:
    'A participante escolhe o prêmio, digita o endereço de entrega (aqui um endereço fictício no CEP da Praça da Sé) ' +
    'e confirma com a senha de novo.',
  dentro:
    'O serviço "resgate pedir" confere o anti-robô e a senha de novo, cifra o endereço no servidor e chama a função ' +
    'redeem, que trava o perfil, o prêmio e o saldo, confere saldo e estoque, baixa o estoque e lança o débito no ' +
    'livro-razão. O resgate nasce "solicitado" (tabela redemptions).',
  protecao:
    'Senha pedida de novo; endereço cifrado; pedido idempotente (repetir não resgata duas vezes); estoque nunca ' +
    'negativo; conta sinalizada não resgata; pontos em análise não contam.',
  conferir: '✓ com "BALY-2026-… solicitado (senha conferida de novo); saldo depois: 0".',
}

const logisticaConferir: ExplicacaoDoPasso = {
  comando: 'logistica conferir',
  titulo: 'Logística confere o pedido',
  quem: 'logistica',
  site: 'A logística vê o pedido, confere as notas da participante e libera o envio.',
  dentro:
    'O serviço "logistica conferir" chama a função release_redemption: o resgate passa de "solicitado" para ' +
    '"aprovado". Só a logística vê o endereço decifrado.',
  protecao: 'Só o papel de logística, com autenticador; cada mudança de estado vai para a auditoria.',
  conferir: '✓ com "BALY-2026-… conferido: solicitado → aprovado".',
}

const logisticaSeparar: ExplicacaoDoPasso = {
  comando: 'logistica avancar',
  titulo: 'Logística separa o prêmio',
  quem: 'logistica',
  site: 'A logística marca o pedido como separado no estoque.',
  dentro:
    'O serviço "logistica avancar" chama a função advance_redemption: o resgate vai de "aprovado" para "separado".',
  protecao: 'Os estados só andam na ordem certa; nada de pular etapas.',
  conferir: '✓ com "BALY-2026-… → separado".',
}

const logisticaEnviar: ExplicacaoDoPasso = {
  comando: 'logistica avancar',
  titulo: 'Logística envia, com o código de rastreio',
  quem: 'logistica',
  site: 'A logística marca como enviado e informa o código de rastreio dos Correios.',
  dentro: 'O mesmo "logistica avancar", agora para "enviado", com o rastreio gravado no resgate.',
  protecao: 'Rastreio obrigatório para "enviado".',
  conferir: '✓ com "BALY-2026-… → enviado (com rastreio)".',
}

const historicoResgates: ExplicacaoDoPasso = {
  comando: 'historico resgates',
  titulo: 'A participante acompanha o resgate',
  quem: 'participante',
  site: 'Na tela "Meus resgates", a participante vê a linha do tempo do pedido e o código de rastreio.',
  dentro: 'O serviço "historico resgates" lê, com a sessão dela, os próprios resgates e os eventos de cada um.',
  protecao: 'Cada pessoa só vê os próprios resgates (RLS); o endereço não volta nesta tela.',
  conferir: '✓ com "BALY-2026-… enviado, com rastreio e N eventos".',
}

const ROTEIRO_3: Roteiro = {
  id: 'roteiro-3',
  numero: '3',
  titulo: 'Resgate e logística',
  resumo: 'Com pontos aprovados, o participante resgata um prêmio; a logística confere, separa e envia com rastreio.',
  historia: [
    'Uma participante fictícia envia um cupom de 9 pontos e um auditor de teste o aprova (o saldo nasce pelo caminho ' +
      'normal da auditoria, nunca escrito direto). O auditor também cadastra um prêmio de teste que custa exatamente ' +
      '9 pontos, com 1 unidade, e o ativa.',
    'A participante pede o resgate, com a senha de novo e um endereço fictício. Uma pessoa de logística de teste ' +
      'entra com autenticador, confere o pedido, separa e envia com código de rastreio. No fim, a participante vê o ' +
      'pedido "enviado" no histórico dela.',
  ],
  duracao: '1 a 2 minutos',
  preparacao:
    'Antes do primeiro passo, o roteiro cria duas contas da equipe de teste (auditor e logística, sem autenticador) ' +
    'e monta a foto do cupom em bytes. Se a preparação falhar, nenhum passo roda.',
  limpeza: `${LIMPEZA_COMUM} Antes, o prêmio de teste é desativado (com resgate, ele nunca é apagado).`,
  passos: [
    ...ATE_O_CUPOM_EM_ANALISE,
    ...entradaDaEquipe('auditor'),
    moderacaoAbrir(),
    moderacaoVer(),
    moderacaoFoto,
    moderacaoAprovar,
    premiosCriar,
    premiosAtivar,
    cartela('✓ com "disponível 9, em análise 0": saldo suficiente para o prêmio de 9 pontos.'),
    resgatePedir,
    ...entradaDaEquipe('logistica'),
    logisticaConferir,
    logisticaSeparar,
    logisticaEnviar,
    historicoResgates,
    sairDoParticipante,
  ],
}

// ── Roteiro 4 ────────────────────────────────────────────────────────────────────────────────────────────────────

const moderacaoMotivos: ExplicacaoDoPasso = {
  comando: 'moderacao motivos',
  titulo: 'Ver a lista de motivos de reprovação',
  quem: 'auditor',
  site: 'Ao tocar em "Reprovar", abre a lista de motivos.',
  dentro:
    'O serviço "moderacao motivos" lê os motivos ativos (tabela rejection_reasons), cada um dizendo se permite ' +
    'reenvio e se sinaliza a conta.',
  protecao: 'O participante só pode reenviar quando o motivo permite: só "Foto ilegível".',
  conferir: '✓ com "motivo N "Foto ilegível" permite reenvio".',
}

const moderacaoReprovar: ExplicacaoDoPasso = {
  comando: 'moderacao decidir',
  titulo: 'Reprovar por "Foto ilegível"',
  quem: 'auditor',
  site: 'O auditor reprova escolhendo o motivo "Foto ilegível".',
  dentro:
    'O serviço "moderacao decidir --reprovar" chama review_receipt: o cupom fica "reprovado", com o motivo, e ' +
    'nenhum ponto é creditado. O participante recebe um aviso no sino.',
  protecao: 'Motivo obrigatório; a decisão vai para a auditoria; reprovar não mexe no saldo.',
  conferir: '✓ com "C-… reprovado por foto ilegível; pode reenviar com foto nova".',
}

const historicoCupons: ExplicacaoDoPasso = {
  comando: 'historico cupons',
  titulo: 'O participante vê o cupom reprovado',
  quem: 'participante',
  site: 'Em "Meus cupons", o cupom aparece reprovado, com o motivo e o botão "Enviar novamente".',
  dentro: 'O serviço "historico cupons" lê, com a sessão do participante, os próprios cupons, por cursor.',
  protecao: 'Cada pessoa só vê os próprios cupons (RLS); o score e os sinais de risco nunca aparecem para ela.',
  conferir: '✓ com "C-… reprovado, com o motivo e "Enviar novamente"".',
}

const cupomReenviar: ExplicacaoDoPasso = {
  comando: 'cupom reenviar',
  titulo: 'Reenviar com a foto nova',
  quem: 'participante',
  site: 'O participante toca em "Enviar novamente" e manda só a foto nova; os itens não mudam.',
  dentro:
    'O serviço "cupom reenviar" chama a função resubmit_receipt, que cria um cupom novo ligado ao reprovado ' +
    '(reenvio_de), com os itens e os pontos copiados do 1º envio, e o coloca de volta na fila.',
  protecao: 'Um reenvio por chave, só quando o motivo permite, e sem aumentar quantidades; o reenvio vira sinal.',
  conferir: '✓ com "C-… em análise (reenvio de C-…), 9 pontos do 1º envio".',
}

const moderacaoCorrigir: ExplicacaoDoPasso = {
  comando: 'moderacao decidir',
  titulo: 'Corrigir para menos e aprovar',
  quem: 'auditor',
  site: 'O auditor vê que, na foto, só há 1 Tradicional (e não 2): corrige a quantidade e aprova.',
  dentro:
    'O serviço "moderacao decidir --corrigir" chama review_receipt com as quantidades aprovadas: o crédito é ' +
    'recalculado com os pontos congelados (1 Tradicional + 1 Limão Sem Açúcar = 6 pontos) e lançado no livro-razão.',
  protecao: 'Correção só para menos (o banco recusa aumentar); página "confere" quando obrigatória; auditoria.',
  conferir: '✓ com "C-… corrigido para menos (trad_473:1): 6 de 9 pontos creditados".',
}

const ROTEIRO_4: Roteiro = {
  id: 'roteiro-4',
  numero: '4',
  titulo: 'Reprovação e reenvio',
  resumo: 'O auditor reprova por foto ilegível; o participante reenvia com foto nova; o auditor corrige para menos.',
  historia: [
    'Um participante fictício envia um cupom de 9 pontos (2 Tradicional e 1 Limão Sem Açúcar). O auditor de teste reprova com ' +
      'o motivo "Foto ilegível", o único que permite mandar de novo.',
    'O participante vê a reprovação no histórico e reenvia só uma foto nova (os itens ficam como estavam). O auditor ' +
      'abre o reenvio, vê que ele é ligado ao primeiro e corrige a quantidade para menos: 1 Tradicional. A cartela ' +
      'fica com 6 pontos.',
  ],
  duracao: '1 a 2 minutos',
  preparacao:
    'Antes do primeiro passo, o roteiro cria o auditor de teste (sem autenticador) e monta duas fotos diferentes em ' +
    'bytes (a do envio e a do reenvio). Se a preparação falhar, nenhum passo roda.',
  limpeza: LIMPEZA_COMUM,
  passos: [
    ...ATE_O_CUPOM_EM_ANALISE,
    ...entradaDaEquipe('auditor'),
    moderacaoAbrir(),
    moderacaoVer(),
    moderacaoFoto,
    moderacaoMotivos,
    moderacaoReprovar,
    historicoCupons,
    cupomUrl('a foto nova'),
    cupomProcessar,
    cupomReenviar,
    moderacaoAbrir('o reenvio'),
    moderacaoVer(' Aqui ela também diz de qual cupom este é o reenvio.'),
    moderacaoFoto,
    moderacaoCorrigir,
    cartela('✓ com "disponível 3, em análise 0": os pontos corrigidos, não os 4 declarados.'),
    sairDoParticipante,
  ],
}

// ── Painel da gestão ─────────────────────────────────────────────────────────────────────────────────────────────

const adminPainel: ExplicacaoDoPasso = {
  comando: 'admin painel',
  titulo: 'Ver o painel de números',
  quem: 'leitura',
  site: 'A pessoa de leitura abre o painel: participantes, cupons na fila e decididos hoje, pontos, resgates, alertas.',
  dentro:
    'O serviço "admin painel" lê um retrato com só números agregados, refeito a cada minuto pelo pg_cron (o banco não ' +
    'recalcula tudo a cada visita).',
  protecao: 'Só os papéis de leitura e gestão; só agregados, nenhum dado pessoal; o roteiro confere que nada vazou.',
  conferir: '✓ com "instantâneo de <hora>: N participantes, N na fila, N alertas não vistos (só agregados)".',
}

const auditoriaDeHoje: ExplicacaoDoPasso = {
  comando: 'auditoria listar',
  titulo: 'Ver a auditoria de hoje',
  quem: 'leitura',
  site: 'A pessoa de leitura abre a trilha de auditoria do dia: quem fez o quê, e quando.',
  dentro:
    'O serviço "auditoria listar" lê o audit_log por cursor, com o autor abreviado e o papel. O roteiro procura a ' +
    'aprovação do cupom que acabou de acontecer.',
  protecao: 'O participante não aparece; o autor sai abreviado ("[teste] R."); só leitura e gestão.',
  conferir: '✓ com "[teste] R. (auditor) · cupom_aprovado · C-…".',
}

const auditoriaOntem: ExplicacaoDoPasso = {
  comando: 'auditoria listar',
  titulo: 'Filtrar a auditoria pelo dia anterior',
  quem: 'leitura',
  site: 'A pessoa troca o filtro para ontem.',
  dentro: 'O mesmo serviço, com --de e --ate no dia anterior (fuso de São Paulo).',
  protecao: 'O filtro de datas é respeitado no banco: nada de hoje pode aparecer.',
  conferir: '✓ com "dia anterior: N registros, nenhum de hoje".',
}

const auditoriaPagina1: ExplicacaoDoPasso = {
  comando: 'auditoria listar',
  titulo: 'Paginar a auditoria: página 1',
  quem: 'leitura',
  site: 'A lista mostra poucos registros por vez, com "ver mais".',
  dentro: 'O serviço devolve 2 registros e um cursor opaco para a página seguinte (listas nunca vêm inteiras).',
  protecao: 'Listas sempre por cursor e com teto: a API nunca devolve tudo de uma vez.',
  conferir: '✓ com "página 1 com 2 registros e cursor para a seguinte".',
}

const auditoriaPagina2: ExplicacaoDoPasso = {
  comando: 'auditoria listar',
  titulo: 'Paginar a auditoria: página 2',
  quem: 'leitura',
  site: 'A pessoa toca em "ver mais".',
  dentro: 'O serviço usa o cursor da página 1 e devolve os registros seguintes.',
  protecao: 'Cursor adulterado é recusado; a página 2 continua a 1 sem repetir.',
  conferir: '✓ com "página 2 continua a 1, sem repetir".',
}

const configListar: ExplicacaoDoPasso = {
  comando: 'admin config',
  titulo: 'Ver os parâmetros da campanha',
  quem: 'gestao',
  site: 'A gestão abre a tela de parâmetros (anti-robô ligado, limites, prazos…).',
  dentro:
    'O serviço "admin config listar" lê a tabela settings, dizendo quais parâmetros mudam pelo painel e quais só por ' +
    'migração (mudança no código, revisada).',
  protecao: 'Só a gestão; os parâmetros que valem dinheiro (como o limite de cupons por dia) não mudam pelo painel.',
  conferir: '✓ com "N parâmetros; captcha_ativo muda pelo painel, max_cupons_dia não".',
}

const configSoMigracao: ExplicacaoDoPasso = {
  comando: 'admin config',
  titulo: 'Tentar mudar um parâmetro "só por migração"',
  quem: 'gestao',
  site: 'A gestão tenta mudar o limite de cupons por dia para 50.',
  dentro: 'O serviço "admin config definir" recusa: esse parâmetro só muda por migração.',
  protecao: 'Regra de negócio sensível nunca muda pelo painel, nem para a gestão.',
  conferir: 'Aqui o ✓ quer dizer que o sistema RECUSOU: "recusado como esperado: parametro_so_migracao".',
}

const configMesmoValor: ExplicacaoDoPasso = {
  comando: 'admin config',
  titulo: 'Mudar um parâmetro permitido (para o mesmo valor)',
  quem: 'gestao',
  site: 'A gestão salva o parâmetro do anti-robô.',
  dentro:
    'O serviço grava o parâmetro com o mesmo valor de antes (nada muda de verdade no dev), mas a mudança vai para a ' +
    'auditoria e gera um alerta para outra pessoa da gestão ver.',
  protecao: 'Toda mudança de configuração deixa rastro e gera alerta.',
  conferir: '✓ com "captcha_ativo: valor → mesmo valor (registrado com alerta)".',
}

const alertaPendente: ExplicacaoDoPasso = {
  comando: 'auditoria listar',
  titulo: 'Ver o alerta pendente',
  quem: 'gestao',
  site: 'A gestão abre a lista de alertas ainda não vistos.',
  dentro: 'O serviço "auditoria listar --alertas --pendentes" mostra o alerta que acabou de nascer.',
  protecao: 'O alerta registra quem fez a mudança, abreviado.',
  conferir: '✓ com "alerta #N configuracao_alterada pendente, de [teste] R. (gestao)".',
}

const vistoPeloAutor: ExplicacaoDoPasso = {
  comando: 'alerta visto',
  titulo: 'O autor tenta marcar o próprio alerta como visto',
  quem: 'gestao',
  site: 'A mesma pessoa da gestão que fez a mudança tenta dar "visto" no alerta.',
  dentro: 'O serviço "alerta visto" recusa: quem marca é sempre outra pessoa.',
  protecao: 'Ninguém confere a si mesmo (controle de quatro olhos).',
  conferir: 'Aqui o ✓ quer dizer que o sistema RECUSOU: "recusado como esperado: alerta_proprio".',
}

const vistoPelaLeitura: ExplicacaoDoPasso = {
  comando: 'alerta visto',
  titulo: 'A leitura tenta marcar o alerta como visto',
  quem: 'leitura',
  site: 'A pessoa de leitura tenta dar "visto" no alerta.',
  dentro: 'O mesmo serviço recusa: o papel de leitura só lê.',
  protecao: 'Papel conferido no banco a cada chamada.',
  conferir: 'Aqui o ✓ quer dizer que o sistema RECUSOU: "recusado como esperado: sem_permissao".',
}

const vistoPelaOutra: ExplicacaoDoPasso = {
  comando: 'alerta visto',
  titulo: 'Outra pessoa da gestão marca o alerta como visto',
  quem: 'gestao',
  site: 'Uma segunda pessoa da gestão vê o alerta e dá "visto".',
  dentro: 'O serviço "alerta visto" grava quem viu e quando.',
  protecao: 'Só a gestão, e só quem não fez a mudança.',
  conferir: '✓ com "alerta #N visto por outra pessoa da gestão".',
}

const alertaVisto: ExplicacaoDoPasso = {
  comando: 'auditoria listar',
  titulo: 'Conferir que o alerta saiu dos pendentes',
  quem: 'gestao',
  site: 'A lista de alertas mostra o alerta como visto, e por quem.',
  dentro: 'O serviço "auditoria listar --alertas" devolve o alerta com o "visto por".',
  protecao: 'O rastro fica: quem mudou, quem viu e quando.',
  conferir: '✓ com "alerta #N visto por [teste] R.".',
}

const ROTEIRO_PAINEL: Roteiro = {
  id: 'roteiro-painel',
  numero: 'painel',
  titulo: 'Painel da gestão',
  resumo: 'Números do painel, trilha de auditoria, parâmetros da campanha e alertas que outra pessoa precisa ver.',
  historia: [
    'Primeiro, um cupom fictício é enviado e aprovado por um auditor de teste, para haver o que mostrar. Depois, uma ' +
      'pessoa com papel de leitura vê o painel (só números), procura essa aprovação na trilha de auditoria, filtra ' +
      'pelo dia anterior e pagina a lista.',
    'Em seguida, uma pessoa da gestão vê os parâmetros, tenta mudar um que só muda por migração (recusado) e salva um ' +
      'permitido com o mesmo valor, o que gera um alerta. Ela não pode dar "visto" no próprio alerta, nem a pessoa de ' +
      'leitura: quem marca é uma segunda pessoa da gestão.',
  ],
  duracao: '1 a 2 minutos',
  preparacao:
    'Antes do primeiro passo, o roteiro cria quatro contas da equipe de teste (auditor, leitura e duas da gestão, ' +
    'todas sem autenticador) e monta a foto do cupom em bytes. Se a preparação falhar, nenhum passo roda.',
  limpeza: LIMPEZA_COMUM,
  passos: [
    ...ATE_O_CUPOM_EM_ANALISE,
    ...entradaDaEquipe('auditor'),
    moderacaoAbrir(),
    moderacaoVer(),
    moderacaoFoto,
    moderacaoAprovar,
    ...entradaDaEquipe('leitura'),
    adminPainel,
    auditoriaDeHoje,
    auditoriaOntem,
    auditoriaPagina1,
    auditoriaPagina2,
    ...entradaDaEquipe('gestao', 'gestão A'),
    configListar,
    configSoMigracao,
    configMesmoValor,
    alertaPendente,
    vistoPeloAutor,
    vistoPelaLeitura,
    ...entradaDaEquipe('gestao', 'gestão B'),
    vistoPelaOutra,
    alertaVisto,
    sairDoParticipante,
  ],
}

export const ROTEIROS: readonly Roteiro[] = [ROTEIRO_1, ROTEIRO_2, ROTEIRO_3, ROTEIRO_4, ROTEIRO_PAINEL]
