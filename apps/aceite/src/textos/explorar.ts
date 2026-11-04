/**
 * O modo "explorar como participante": um comando da CLI por botão, na ordem, com a sessão de rótulo fixo do front
 * (`--sessao aceite-participante`, pasta `aceite`).
 */
import type { PassoDoExplorar } from './tipos.ts'

export const INTRODUCAO_DO_EXPLORAR: readonly string[] = [
  'Aqui você conduz, um botão por vez, o que uma participante faz no site. Cada botão roda um comando da CLI, o ' +
    'mesmo que o site vai chamar, e mostra o que voltou. Siga a ordem: criar, confirmar e entrar primeiro; depois as ' +
    'leituras; por fim sair, ver a recusa e apagar a conta fictícia.',
  'A conta é inventada na hora (CPF com dígito verificador válido, e-mail @teste.local, IP e aparelho sintéticos) e ' +
    'fica guardada numa sessão só deste front. Se você criar de novo, começa uma persona nova: a anterior, se não foi ' +
    'confirmada, some sozinha em 24 horas; se foi, use "Apagar a conta fictícia" antes.',
  'O envio de cupom não está aqui de propósito: ele precisa de uma chave fictícia, de uma foto montada em bytes e de ' +
    'um auditor de teste com autenticador para aprovar, e uma conta com cupom não pode mais ser apagada (fica no dev, ' +
    'decisão P-076). O Roteiro 2 prepara tudo isso e limpa sozinho: rode-o para ver o cupom.',
]

export const PASSOS_DO_EXPLORAR: readonly PassoDoExplorar[] = [
  {
    id: 'explorar-criar',
    titulo: 'Criar a conta fictícia',
    site: 'A pessoa preenche o cadastro (nome, CPF, nascimento, e-mail, senha), aceita os termos e envia.',
    dentro:
      'O serviço "conta criar" valida tudo, confere o anti-robô e pede ao Supabase Auth o usuário. Os dados ficam ' +
      'pendentes e cifrados por até 24 horas; o perfil só nasce na confirmação. Com --persona, a própria CLI inventa ' +
      'os dados e guarda a senha de teste na sessão deste front.',
    protecao: 'Anti-robô; resposta igual exista ou não o e-mail; dados cifrados; só e-mail @teste.local na CLI.',
    conferir: 'Volta "ok", o e-mail mascarado (p***@teste.local) e até quando o código vale. Nada de CPF ou senha.',
    esperado: 'sucesso',
  },
  {
    id: 'explorar-confirmar',
    titulo: 'Confirmar com o código de desenvolvimento',
    site: 'A pessoa digita o código de 10 dígitos que chegou por e-mail.',
    dentro:
      'Sem e-mail real no dev, a CLI pega o código por um atalho que só funciona no BalySummer (--codigo-dev) e não o ' +
      'imprime. O serviço "conta confirmar" verifica o código, cria o perfil e reserva o CPF (função create_profile).',
    protecao: 'Código de 10 dígitos com validade e limite de tentativas; um CPF, uma conta; atalho só no dev.',
    conferir: 'Volta "ok" com o primeiro nome ("Persona"). A pessoa já fica logada.',
    esperado: 'sucesso',
  },
  {
    id: 'explorar-entrar',
    titulo: 'Entrar com e-mail e senha',
    site: 'A pessoa digita e-mail e senha na tela "Entrar".',
    dentro:
      'O serviço "conta entrar" confere o anti-robô e a senha (aqui, a senha de teste guardada na sessão do front) e ' +
      'abre uma sessão nova no Supabase Auth. O acesso é registrado (Marco Civil).',
    protecao: 'Bloqueio de 15 minutos depois de 5 senhas erradas; o token da sessão nunca aparece.',
    conferir: 'Volta "ok" com o primeiro nome.',
    esperado: 'sucesso',
  },
  {
    id: 'explorar-resumo',
    titulo: 'Ver o resumo (topo do app)',
    site: 'O topo do app: "Olá, Persona", saldo e avisos não lidos.',
    dentro:
      'O serviço "conta resumo" confere a sessão e lê, com as permissões da própria pessoa (RLS), perfil e saldo.',
    protecao: 'Sem sessão, nada; cada pessoa só lê o que é dela; o saldo é a soma do livro-razão.',
    conferir: 'Saldo (disponivel) 0, em análise 0, 0 cupons e 0 resgates: é uma conta nova.',
    esperado: 'sucesso',
  },
  {
    id: 'explorar-perfil',
    titulo: 'Ver "Meus dados"',
    site: 'A tela de perfil, com os dados da pessoa e o consentimento de novidades.',
    dentro: 'O serviço "conta perfil" decifra os dados no servidor e devolve o CPF mascarado.',
    protecao: 'O CPF nunca sai completo (***.123.456-**); os dados pessoais ficam cifrados no banco (LGPD).',
    conferir: 'O CPF aparece mascarado; o e-mail é o fictício @teste.local; e-mail confirmado: sim.',
    esperado: 'sucesso',
  },
  {
    id: 'explorar-cartela',
    titulo: 'Ver a cartela de pontos',
    site: '"Minha cartela": acumulado (até 200), em análise, as faixas com os brindes, a próxima faixa e a atividade.',
    dentro: 'O serviço "cartela" lê uma função indexada do banco que soma o livro-razão points_ledger.',
    protecao: 'Cada pessoa só vê a própria cartela; pontos em análise ainda não contam para as faixas.',
    conferir: 'Tudo zerado e a atividade vazia (a conta ainda não enviou cupom).',
    esperado: 'sucesso',
  },
  {
    id: 'explorar-regras',
    titulo: 'Ver as regras públicas',
    site: 'O que o site mostra a todos: limite diário, tamanho da foto, período das compras, idade mínima.',
    dentro: 'O serviço "regras" é público (sem login) e lê os parâmetros da campanha (tabela settings).',
    protecao: 'Só leitura; os parâmetros que valem dinheiro só mudam por migração, nunca pelo site.',
    conferir:
      'max_cupons_dia 100, idade_minima 18, período das compras, fim do cadastro, teto de 200 pontos e ' +
      'versões dos termos.',
    esperado: 'sucesso',
  },
  {
    id: 'explorar-catalogo',
    titulo: 'Ver o catálogo de produtos',
    site: 'A vitrine pública dos produtos Baly que valem pontos.',
    dentro: 'O serviço "catalogo" é público e lê os produtos ativos com os pontos de cada um.',
    protecao: 'Os pontos do envio vêm sempre daqui, pelo banco, nunca do aparelho da pessoa.',
    conferir: 'A lista de produtos (Tradicional 473 ml: 1 ponto; Limão: 2 pontos, com acelerador…).',
    esperado: 'sucesso',
  },
  {
    id: 'explorar-premios',
    titulo: 'Ver os prêmios (logada)',
    site: 'A vitrine de prêmios, com a faixa de pontos e o estoque.',
    dentro: 'O serviço "premios listar --logado" lê os prêmios ativos com a sessão, incluindo as unidades em estoque.',
    protecao: 'Colunas internas (valor de mercado, reservado) nunca aparecem.',
    conferir:
      'Uma lista (pode vir vazia: no dev, nenhum prêmio fica ativo; os prêmios de teste dos roteiros são desativados ' +
      'na limpeza).',
    esperado: 'sucesso',
  },
  {
    id: 'explorar-historico-cupons',
    titulo: 'Ver o histórico de cupons',
    site: '"Meus cupons": protocolo, data, itens, status, pontos e motivo de reprovação.',
    dentro: 'O serviço "historico cupons" lê os próprios cupons, por cursor (nunca a lista inteira).',
    protecao: 'Cada pessoa só vê os próprios; score e sinais de risco nunca aparecem para ela.',
    conferir: 'Lista vazia (itens: []), sem próxima página.',
    esperado: 'sucesso',
  },
  {
    id: 'explorar-historico-resgates',
    titulo: 'Ver o histórico de resgates',
    site: '"Meus resgates": linha do tempo de cada pedido e o rastreio.',
    dentro: 'O serviço "historico resgates" lê os próprios resgates, por cursor.',
    protecao: 'Cada pessoa só vê os próprios; o endereço não volta nesta tela.',
    conferir: 'Lista vazia (itens: []).',
    esperado: 'sucesso',
  },
  {
    id: 'explorar-avisos',
    titulo: 'Ver o sino de avisos',
    site: 'O sino: avisos de cupom aprovado, reprovado, resgate enviado…',
    dentro: 'O serviço "avisos listar" lê os avisos da pessoa (até 50 por vez) e quantos não foram lidos.',
    protecao: 'Cada pessoa só vê os próprios avisos.',
    conferir: 'Lista vazia e nao_lidas 0.',
    esperado: 'sucesso',
  },
  {
    id: 'explorar-cep',
    titulo: 'Consultar um CEP',
    site: 'Na hora do resgate, a pessoa digita o CEP e o site preenche rua, bairro, cidade e UF.',
    dentro:
      'O serviço "endereco cep" confere a sessão e consulta o ViaCEP com endereço fixo, tempo limite de 3 segundos e ' +
      'resposta conferida. Este é o único campo livre do front: o servidor só aceita 8 dígitos (com ou sem hífen).',
    protecao:
      'Só com sessão; o servidor fala só com o ViaCEP (nada de endereço vindo do cliente); se o ViaCEP falhar, o site ' +
      'libera a digitação manual.',
    conferir:
      'Para 01001-000: Praça da Sé, Sé, São Paulo, SP. Se o ViaCEP estiver fora do ar, a recusa cep_indisponivel ' +
      'também é um comportamento correto.',
    esperado: 'sucesso',
    comCep: true,
  },
  {
    id: 'explorar-sair',
    titulo: 'Sair',
    site: 'A pessoa toca em "Sair".',
    dentro: 'O serviço "conta sair" encerra todas as sessões da conta no Supabase Auth; a CLI apaga o token guardado.',
    protecao: 'Encerra no servidor, não só no aparelho: um token copiado antes deixa de valer.',
    conferir: 'Volta "ok".',
    esperado: 'sucesso',
  },
  {
    id: 'explorar-resumo-depois',
    titulo: 'Tentar ver o resumo depois de sair',
    site: 'Como voltar ao app pelo botão "voltar" do navegador depois de sair.',
    dentro: 'O mesmo "conta resumo", agora sem sessão.',
    protecao: 'Sem sessão, a resposta é nao_autenticado (ou sessao_encerrada com um token antigo).',
    conferir: 'O certo aqui é a RECUSA: "Entre na sua conta para continuar." (nao_autenticado).',
    esperado: 'recusa',
  },
  {
    id: 'explorar-apagar',
    titulo: 'Apagar a conta fictícia',
    site: 'Não existe no site: é um atalho só do desenvolvimento, para não deixar lixo no BalySummer.',
    dentro:
      'O comando "conta apagar-teste" confere que a conta é de teste (@teste.local) e a apaga. Conta com cupom ou ' +
      'foto fica no dev (P-076), e o comando avisa.',
    protecao: 'Só no projeto de desenvolvimento e só para contas de teste.',
    conferir: 'Volta "conta": "apagada". Se rodar de novo, a recusa diz que não há conta para apagar.',
    esperado: 'sucesso',
  },
]
