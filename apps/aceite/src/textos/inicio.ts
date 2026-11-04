/**
 * A página inicial: o que é o Vai de Baly, o caminho de uma ação pelo sistema, como usar o front e o glossário.
 */
import type { Inicio } from './tipos.ts'

export const INICIO: Inicio = {
  oQueE: [
    'O Vai de Baly é a campanha nacional de pontos da Baly: cerca de 4 meses, com meta de 100 mil participantes.',
    'A pessoa compra produtos Baly e cadastra o cupom fiscal no site: o QR code (ou a chave), uma foto e os itens.',
    'Um auditor humano confere cada cupom (a foto, os sinais de risco e, quando preciso, a nota na página oficial da ' +
      'UF) e aprova ou reprova. Nenhum robô aprova sozinho.',
    'Aprovado o cupom, os pontos entram na cartela; com pontos suficientes, a pessoa resgata prêmios entregues em casa.',
    'Há dados pessoais (CPF, e-mail, endereço, fotos), então tudo é cifrado e segue a LGPD. Este backend é o motor; ' +
      'as telas de verdade são as do colega.',
  ],
  figura: [
    {
      titulo: '1. Tela',
      onde: 'o site (aqui, a CLI faz esse papel)',
      itens: [
        'A pessoa preenche e toca no botão.',
        'Manda só o que digitou: nunca pontos, preço, status ou caminho de foto.',
      ],
    },
    {
      titulo: '2. Serviço',
      onde: 'packages/core, no servidor',
      itens: [
        'Valida os campos (Zod).',
        'Confere a proteção contra robôs (Turnstile).',
        'Confere a sessão (quem é a pessoa).',
        'Confere o papel (auditor, logística, gestão…).',
        'Aplica o limite de tentativas.',
      ],
    },
    {
      titulo: '3. Função no banco',
      onde: 'Postgres (Supabase), só o servidor chama',
      itens: [
        'Confere a sessão de novo, no próprio banco.',
        'Aplica as regras de dinheiro sob trava (limite diário de cupons, estoque, saldo).',
        'Registra tudo na auditoria.',
      ],
    },
    {
      titulo: '4. Tabelas protegidas',
      onde: 'Postgres com RLS',
      itens: [
        'Cada pessoa só lê o que é dela (RLS).',
        'Ninguém escreve direto nas tabelas.',
        'O saldo é a soma do livro-razão: nunca é editado.',
      ],
    },
  ],
  figuraNota:
    'O cliente é tratado como hostil: mesmo que alguém pule a tela e chame a API direto, o banco recusa. É isso que ' +
    'os roteiros e os ataques deste front provam.',
  comoUsar: [
    'Leia esta página e, se quiser sentir o sistema com as próprias mãos, vá em "Explorar como participante" e rode ' +
      'os botões na ordem.',
    'Abra cada roteiro (1 a 4 e o Painel). Leia a história e os passos: cada um explica o que a pessoa faria no ' +
      'site, o que o sistema faz por dentro, que proteção age ali e o que conferir.',
    'Toque em "Rodar este roteiro agora". Leva de 15 segundos a 2 minutos; a página mostra que está rodando e quanto ' +
      'tempo passou. No fim, cada passo ganha ✓ ou ✗, a duração e a evidência que a CLI devolveu.',
    'Em "Segurança: ataques", rode as fases (uma por vez, ou todas em sequência). O certo é "bloqueado ✓" em tudo.',
    'Em "Aceite", confira o checklist (ele se preenche sozinho com o que você rodou), escreva suas observações e ' +
      'gere o texto do aceite para copiar.',
    'Só um comando roda por vez. Tudo acontece no BalySummer (desenvolvimento), com dados fictícios: nada aqui ' +
      'chega à produção.',
  ],
  glossario: [
    {
      termo: 'Persona fictícia',
      significado:
        'Uma participante inventada na hora pelo teste: CPF gerado com dígito verificador válido, e-mail que termina ' +
        'em @teste.local, IP e aparelho sintéticos. Nunca é uma pessoa real.',
    },
    {
      termo: 'Sessão',
      significado:
        'A prova de que alguém entrou com a senha (um token assinado). Todo serviço confere a sessão, e o banco confere ' +
        'de novo. Ao sair, a sessão é encerrada no servidor.',
    },
    {
      termo: 'Autenticador (TOTP)',
      significado:
        'O app do celular (Google Authenticator, por exemplo) que mostra um código de 6 números que muda a cada 30 ' +
        'segundos. A equipe sempre entra com senha + esse código.',
    },
    {
      termo: 'Auditor',
      significado:
        'Pessoa da equipe que confere os cupons e aprova, corrige para menos ou reprova. Todos os auditores têm o ' +
        'mesmo nível. Ninguém audita o próprio cupom.',
    },
    {
      termo: 'Logística',
      significado:
        'Pessoa da equipe que confere os pedidos de resgate, separa e envia os prêmios com código de rastreio. Só ela ' +
        'vê o endereço de entrega.',
    },
    {
      termo: 'Gestão',
      significado:
        'Quem acompanha o painel, muda parâmetros permitidos e vê os alertas. A gestão não audita cupons. Toda mudança ' +
        'gera um alerta que outra pessoa da gestão precisa marcar como visto.',
    },
    {
      termo: 'Leitura',
      significado: 'Papel da equipe que só consulta o painel e a auditoria, sem mudar nada.',
    },
    {
      termo: 'pgTAP',
      significado:
        'Testes automáticos escritos dentro do banco: provam, papel por papel, que cada tabela e cada função só deixam ' +
        'fazer o que devem. Rodam pela CLI (pnpm cli banco testar) e no CI.',
    },
    {
      termo: 'Ataque bloqueado',
      significado:
        'Um cenário em que o teste tenta furar uma proteção (ver dado alheio, escrever direto no banco, mandar arquivo ' +
        'malicioso…) e o sistema recusa. "Bloqueado ✓" é o resultado certo; "passou ✗" é falha.',
    },
    {
      termo: 'CLI',
      significado:
        'A ferramenta de linha de comando do projeto (pnpm cli …). Na semana do backend, ela faz o papel das telas: ' +
        'cada botão deste front roda um comando dela.',
    },
    {
      termo: 'RLS',
      significado: 'Row Level Security: a regra do banco que faz cada pessoa enxergar só as próprias linhas.',
    },
    {
      termo: 'BalySummer',
      significado:
        'O projeto do Supabase de desenvolvimento: só dados fictícios, nunca vira produção. A produção será um projeto ' +
        'novo, na conta da Baly, alterado só pelo CI.',
    },
  ],
}

export const INTRODUCAO_DO_ACEITE: readonly string[] = [
  'O checklist se preenche sozinho a cada roteiro ou fase de ataque que você roda por este front, com quem rodou, ' +
    'quando e o resultado. Ele fica guardado só neste navegador.',
  'Para o aceite, o esperado é: os cinco roteiros com ✓ e todas as fases de ataque com "bloqueado ✓". Escreva o seu ' +
    'nome, as observações e gere o texto para copiar.',
]
