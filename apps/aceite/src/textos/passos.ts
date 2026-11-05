/**
 * Explicações dos passos que se repetem entre os roteiros (conta, cupom, entrada da equipe, moderação). Cada roteiro
 * monta a sua lista a partir daqui, na mesma ordem em que a CLI roda (`textos.test.ts` confere).
 */
import type { ExplicacaoDoPasso, Papel } from './tipos.ts'

// ── Participante: conta ──────────────────────────────────────────────────────────────────────────────────────────

export const contaCriar: ExplicacaoDoPasso = {
  comando: 'conta criar',
  titulo: 'Criar a conta',
  quem: 'participante',
  site:
    'A pessoa toca em "Participar" e preenche nome, CPF, data de nascimento, e-mail e senha, marca o aceite do ' +
    'regulamento e da política de privacidade e envia. A verificação anti-robô (Turnstile) roda sem ela perceber.',
  dentro:
    'O serviço "conta criar" (packages/core/src/conta) valida os campos (CPF com dígito verificador, 18 anos ou mais ' +
    'no fuso de São Paulo, senha com 8 ou mais caracteres, letras e números), confere o anti-robô e pede ao Supabase ' +
    'Auth a criação do usuário. Os dados ficam pendentes e cifrados por até 24 horas: o perfil ainda não existe e o ' +
    'CPF ainda não é reservado. O Auth gera um código de 10 dígitos para o e-mail (no desenvolvimento nenhum e-mail ' +
    'sai de verdade).',
  protecao:
    'Anti-robô conferido pelo nosso servidor; resposta igual e tempo mínimo fixo, exista ou não o e-mail (ninguém ' +
    'descobre quem já é cadastrado); dados pessoais cifrados; senha só pela entrada padrão, nunca na linha de comando.',
  conferir:
    '✓ com "cadastro pendente, código enviado". O e-mail aparece mascarado; o CPF completo e a senha nunca aparecem.',
}

export const contaConfirmar: ExplicacaoDoPasso = {
  comando: 'conta confirmar',
  titulo: 'Confirmar o e-mail com o código de 10 dígitos',
  quem: 'participante',
  site: 'A pessoa abre o e-mail, copia o código de 10 dígitos e digita no site.',
  dentro:
    'Como no desenvolvimento não há e-mail real, a CLI pega o código por um atalho que só existe no projeto de ' +
    'desenvolvimento (--codigo-dev, em apps/cli/src/dev), sem imprimi-lo. O serviço "conta confirmar" verifica o ' +
    'código no Auth e chama a função do banco create_profile, que cria o perfil (tabela profiles) e reserva o CPF ' +
    'pelo HMAC, nunca pelo número em claro. A pessoa já sai logada.',
  protecao:
    'O código vale 10 minutos e tem limite de tentativas; só quem confirma primeiro fica com o CPF (um CPF, uma ' +
    'conta); o atalho do código recusa qualquer projeto que não seja o BalySummer; o acesso é registrado (Marco Civil).',
  conferir: '✓ com "perfil criado": o primeiro nome devolvido confere com o do cadastro.',
}

export const contaEntrar: ExplicacaoDoPasso = {
  comando: 'conta entrar',
  titulo: 'Entrar com e-mail e senha',
  quem: 'participante',
  site: 'Na tela "Entrar", a pessoa digita e-mail e senha.',
  dentro:
    'O serviço "conta entrar" confere o anti-robô, conta as tentativas e pede a sessão ao Supabase Auth. A sessão (um ' +
    'token assinado) fica guardada pela CLI fora do projeto, como o site vai guardar num cookie protegido. O acesso ' +
    'vai para o registro de acessos (private.access_logs).',
  protecao:
    'Anti-robô; bloqueio de 15 minutos depois de 5 senhas erradas; teto de 10 tentativas em 15 minutos; o token nunca ' +
    'é impresso.',
  conferir: '✓ com "sessão salva".',
}

export const contaResumo: ExplicacaoDoPasso = {
  comando: 'conta resumo',
  titulo: 'Ver o cabeçalho do app',
  quem: 'participante',
  site: 'Logo depois de entrar, o topo do app mostra "Olá, Persona", o saldo de pontos e o sino de avisos.',
  dentro:
    'O serviço "conta resumo" verifica a sessão e lê, com as permissões do próprio usuário (RLS), o perfil, o saldo ' +
    '(a soma do livro-razão points_ledger) e os avisos não lidos.',
  protecao:
    'Sem sessão válida nada é lido; a RLS do banco só deixa cada pessoa ver as próprias linhas; o saldo nunca é ' +
    'editado, é sempre uma soma.',
  conferir: '✓ com o primeiro nome certo, saldo 0 (conta nova) e o número de avisos não lidos.',
}

export const contaSair: ExplicacaoDoPasso = {
  comando: 'conta sair',
  titulo: 'Sair',
  quem: 'participante',
  site: 'A pessoa toca em "Sair".',
  dentro: 'O serviço "conta sair" encerra todas as sessões da conta no Supabase Auth, e a CLI apaga o token guardado.',
  protecao:
    'Encerra no servidor, não só no aparelho: um token copiado antes deixa de valer (o ataque "idor" prova isso).',
  conferir: '✓ com "sessões encerradas".',
}

export const contaResumoDepoisDeSair: ExplicacaoDoPasso = {
  comando: 'conta resumo depois de sair',
  titulo: 'Tentar ver o resumo depois de sair',
  quem: 'participante',
  site: 'É como alguém voltar ao app pelo botão "voltar" do navegador depois de ter saído.',
  dentro: 'O mesmo "conta resumo" de antes, agora sem sessão.',
  protecao: 'Recusa com nao_autenticado (sem token) ou sessao_encerrada (com um token antigo).',
  conferir:
    'Aqui o ✓ quer dizer que o sistema RECUSOU, como devia: "recusado como esperado: nao_autenticado". Se este passo ' +
    'desse certo, seria uma falha.',
}

// ── Participante: cupom ──────────────────────────────────────────────────────────────────────────────────────────

export const cupomChecarChave: ExplicacaoDoPasso = {
  comando: 'cupom checar-chave',
  titulo: 'Ler a chave do cupom fiscal',
  quem: 'participante',
  site:
    'A pessoa aponta a câmera para o QR code do cupom fiscal (ou digita os 44 caracteres da chave). O site mostra a ' +
    'UF e o mês da compra.',
  dentro:
    'O serviço "cupom checar-chave" (packages/core/src/cupom, regras em nfce/) confere a chave: dígito verificador, ' +
    'CNPJ válido, modelo 65 (NFC-e) ou 55 (NF-e), tipo de emissão, mês dentro do período da campanha e não futuro, número maior ' +
    'que zero. A função do banco check_receipt_key diz se a chave é inédita. Aqui a chave é fictícia, gerada na hora ' +
    'com dígitos válidos.',
  protecao:
    'Chave única: o mesmo cupom não pontua duas vezes. O endereço do QR nunca é guardado nem aberto (pode ser ' +
    'forjado). Chave já tentada por outra conta vira sinal para o auditor.',
  conferir: '✓ com "chave válida e inédita (UF, emissão MM/AAAA)".',
}

export function cupomUrl(qual = 'a foto'): ExplicacaoDoPasso {
  return {
    comando: 'cupom url',
    titulo: `Pedir onde enviar ${qual} e enviá-la`,
    quem: 'participante',
    site: 'A pessoa tira a foto do cupom; o navegador comprime a imagem (JPEG) e a envia.',
    dentro:
      'O serviço "cupom url" confere o anti-robô e gera, no servidor, um endereço de envio de uso único no Storage ' +
      '(bucket temporário cupons-upload; o caminho é escolhido pelo servidor e registrado em uploads_emitidos). A CLI ' +
      'faz o papel do celular e envia uma foto montada em bytes na hora (não é foto real nem da internet).',
    protecao:
      'O caminho da foto nunca vem do cliente; o endereço assinado nunca é impresso; até 20 por hora; só JPEG de até ' +
      '3 MB.',
    conferir: '✓ com "URL de upload emitida (não impressa) e foto enviada".',
  }
}

export const cupomProcessar: ExplicacaoDoPasso = {
  comando: 'cupom processar',
  titulo: 'Tratar a foto',
  quem: 'participante',
  site: 'Nada visível: acontece logo depois do envio da foto.',
  dentro:
    'O serviço "cupom processar" baixa a foto do bucket temporário e a trata em TypeScript puro, sem decodificar a ' +
    'imagem: confere a assinatura JPEG, lê as dimensões no cabeçalho, remove os metadados (GPS incluído), calcula o ' +
    'SHA-256 e grava a versão limpa no bucket cupons, registrada pela função register_receipt_photo.',
  protecao:
    'Não decodificar imagem no servidor evita falhas graves já conhecidas em bibliotecas de imagem; arquivo que não ' +
    'é JPEG é recusado; cada foto é processada uma vez e só pelo dono.',
  conferir: '✓ com "metadados removidos (N bytes)".',
}

export const cupomEnviar: ExplicacaoDoPasso = {
  comando: 'cupom enviar',
  titulo: 'Enviar o cupom',
  quem: 'participante',
  site: 'A pessoa marca os produtos Baly que comprou e as quantidades (aqui: 2 Tradicional 473 ml e 1 Limão Sem Açúcar 473 ml) e toca em "Enviar".',
  dentro:
    'O serviço "cupom enviar" chama a função do banco submit_receipt, que trava o perfil, confere o limite ' +
    'diário de cupons (fuso de São Paulo), o fim do cadastro e o teto de 200 pontos aprovados, lê os pontos de cada produto no catálogo, grava o cupom "em análise" com os ' +
    'pontos congelados (tabela receipts), calcula os sinais e o score de risco e sorteia a amostra da página oficial.',
  protecao:
    'Os pontos vêm só do banco, nunca do cliente; limite diário sob trava; chave única; a foto precisa ser do ' +
    'próprio participante; o acesso é registrado. Nenhum ponto entra no saldo agora: só depois da aprovação humana.',
  conferir: '✓ com "C-<número> em análise, 9 pontos declarados" (2 × 3 pontos + 1 × 3 pontos).',
}

export function cartela(conferir: string): ExplicacaoDoPasso {
  return {
    comando: 'cartela',
    titulo: 'Ver a cartela de pontos',
    quem: 'participante',
    site: 'A tela "Minha cartela" mostra os pontos acumulados (até 200), os em análise, as faixas e o próximo brinde.',
    dentro:
      'O serviço "cartela" (packages/core/src/leituras) lê, com a sessão do participante, uma função do banco que ' +
      'soma o livro-razão points_ledger.',
    protecao: 'O saldo nunca é editado: é sempre a soma do livro-razão, e cada pessoa só vê o próprio.',
    conferir,
  }
}

export const sairDoParticipante: ExplicacaoDoPasso = {
  ...contaSair,
  conferir: '✓ com "sessões do participante encerradas".',
}

// ── Equipe: entrada com senha + autenticador ────────────────────────────────────────────────────────────────────

const NOME_DO_PAPEL: Readonly<Record<Papel, string>> = {
  participante: 'O participante',
  auditor: 'O auditor de teste',
  logistica: 'A pessoa da logística de teste',
  gestao: 'A pessoa da gestão de teste',
  leitura: 'A pessoa de leitura de teste',
}

/** `admin entrar` (aal1) → `admin mfa` (TOTP de teste) → `admin entrar` (senha + TOTP: aal2). */
export function entradaDaEquipe(quem: Papel, rotulo = ''): ExplicacaoDoPasso[] {
  const nome = NOME_DO_PAPEL[quem]
  const sufixo = rotulo === '' ? '' : ` (${rotulo})`
  return [
    {
      comando: 'admin entrar',
      titulo: `Entrar no painel da equipe com e-mail e senha${sufixo}`,
      quem,
      site: `${nome} abre o painel da equipe (/admin) e digita e-mail e senha.`,
      dentro:
        'Na preparação, o roteiro criou esta conta de teste com o papel já atribuído, mas sem autenticador. O serviço ' +
        '"admin entrar" confere o anti-robô e a senha e abre uma sessão de nível 1 (aal1), que ainda não permite nada: ' +
        'o próximo passo exigido é cadastrar o autenticador.',
      protecao:
        'Equipe sempre com senha + autenticador no celular (TOTP); bloqueio por tentativas; uma conta por pessoa.',
      conferir: '✓ com "sessão aal1; próximo passo: cadastrar_totp".',
    },
    {
      comando: 'admin mfa',
      titulo: `Cadastrar o autenticador (TOTP)${sufixo}`,
      quem,
      site:
        'No primeiro acesso, o painel mostra um QR code para ler com o app autenticador do celular (Google ' +
        'Authenticator, por exemplo) e pede os 6 números que ele mostra.',
      dentro:
        'O serviço "admin mfa" cadastra o fator TOTP no Supabase Auth e o confirma com um código. Pela CLI, isso só ' +
        'funciona para conta de teste no desenvolvimento: o segredo fica num atalho de dev e nunca é impresso.',
      protecao: 'O segredo e o QR nunca aparecem na saída; só conta de teste; código errado é recusado.',
      conferir: '✓ com "TOTP de teste cadastrado (segredo e QR não impressos)".',
    },
    {
      comando: 'admin entrar',
      titulo: `Entrar de novo: senha + código do autenticador${sufixo}`,
      quem,
      site: `${nome} entra com a senha e os 6 números do autenticador.`,
      dentro:
        'Agora a sessão sobe para o nível 2 (aal2). Cada função do banco confere o papel com private.papel (papel em ' +
        'admin_roles + sessão aal2 + autenticador usado há pouco) e a idade da sessão com private.sessao_valida.',
      protecao: 'Sem aal2, nenhum comando da equipe funciona; a sessão da equipe vale no máximo 8 horas.',
      conferir: '✓ com "senha + TOTP: sessão aal2 até <hora>".',
    },
  ]
}

// ── Equipe: moderação ────────────────────────────────────────────────────────────────────────────────────────────

export function moderacaoAbrir(oQue = 'o cupom'): ExplicacaoDoPasso {
  return {
    comando: 'moderacao abrir',
    titulo: `Abrir ${oQue} para auditar`,
    quem: 'auditor',
    site: 'O auditor procura o cupom pelo protocolo (C-…) e escreve o motivo da abertura.',
    dentro:
      'O serviço "moderacao abrir" chama a função claim_receipt, que reserva o cupom para este auditor por alguns ' +
      'minutos (ninguém mais decide ao mesmo tempo) e registra o motivo na auditoria. No dia a dia, o auditor usa ' +
      '"próximo cupom", um sorteio entre os 10 primeiros da fila.',
    protecao:
      'Motivo obrigatório; ninguém audita o próprio cupom nem o de conta ligada (mesmo CPF ou aparelho); a gestão ' +
      'não audita; teto de aberturas por hora.',
    conferir: '✓ com "C-… reservado até <hora>".',
  }
}

export function moderacaoVer(extra = ''): ExplicacaoDoPasso {
  return {
    comando: 'moderacao ver',
    titulo: 'Ver o cupom, com os dados mascarados',
    quem: 'auditor',
    site:
      'A tela mostra o cupom: nome abreviado e CPF mascarado do participante, loja, itens, pontos, sinais de risco e ' +
      `se a consulta da nota na página oficial é obrigatória.${extra}`,
    dentro:
      'O serviço "moderacao ver" lê o cupom reservado por uma função da equipe; o CPF chega cifrado, o serviço decifra, ' +
      'mascara (***.123.456-**) e descarta.',
    protecao:
      'O auditor nunca vê e-mail, celular, endereço nem o CPF completo; a chave aparece só pelos 6 últimos caracteres. ' +
      'O roteiro confere que nada disso vazou na saída.',
    conferir: '✓ com "participante e CPF mascarados; página oficial obrigatória ou opcional; N sinais".',
  }
}

export const moderacaoFoto: ExplicacaoDoPasso = {
  comando: 'moderacao foto',
  titulo: 'Ver a foto do cupom',
  quem: 'auditor',
  site: 'O auditor abre a foto do cupom.',
  dentro:
    'O serviço "moderacao foto" pega o caminho da foto (função receipt_photo_path), gera um endereço de leitura que ' +
    'vale 60 segundos e só então registra em photo_views que a foto foi vista (função receipt_photo_view). A CLI ' +
    'nunca imprime o endereço.',
  protecao:
    'Decidir sem ter visto a foto é recusado; se o endereço não puder ser gerado (arquivo ausente ou armazenamento ' +
    'fora do ar), a foto não conta como vista; o endereço expira em 60 segundos (o ataque "moderacao" prova com 61).',
  conferir: '✓ com "foto vista (URL de 60 s não impressa)".',
}

export const moderacaoAprovar: ExplicacaoDoPasso = {
  comando: 'moderacao decidir',
  titulo: 'Aprovar o cupom',
  quem: 'auditor',
  site: 'O auditor confere a foto e, quando pedido, a nota na página oficial de consulta da UF, marca "confere" e aprova.',
  dentro:
    'O serviço "moderacao decidir" chama a função review_receipt, que trava o cupom e confere a reserva, a foto ' +
    'vista, a página oficial (quando obrigatória) e o teto de 90 decisões por hora; muda o status para "aprovado" e ' +
    'grava UM crédito no livro-razão points_ledger, com os pontos congelados no envio.',
  protecao:
    'Um crédito por cupom (regra de unicidade no banco); pontos do envio, nunca do cliente; aprovar sem "confere" ' +
    'quando a página é obrigatória é recusado; tudo vai para a auditoria.',
  conferir: '✓ com "aprovado com a página "confere": 9 pontos creditados".',
}

/** Os 6 passos do participante até o cupom ficar em análise (roteiros 2, 3, 4 e painel). */
export const ATE_O_CUPOM_EM_ANALISE: readonly ExplicacaoDoPasso[] = [
  contaCriar,
  { ...contaConfirmar, conferir: '✓ com "perfil criado e sessão salva".' },
  cupomChecarChave,
  cupomUrl(),
  cupomProcessar,
  cupomEnviar,
]
