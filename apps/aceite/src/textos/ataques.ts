/**
 * As fases de ataque (`pnpm cli ataque <fase>`; `apps/cli/src/ataques/`), uma frase cada, para quem não é dev.
 */
import type { FaseDeAtaque } from './tipos.ts'

const fase = (
  nome: string,
  titulo: string,
  tenta: string,
  detalhe: string,
  duracao: string,
  demorada = false,
): FaseDeAtaque => ({ id: `ataque-${nome}`, fase: nome, titulo, tenta, detalhe, duracao, demorada })

export const INTRODUCAO_DOS_ATAQUES: readonly string[] = [
  'Cada fase faz o papel de um atacante (ou de um descuido) e tenta furar uma proteção de verdade, contra o projeto ' +
    'de desenvolvimento, com contas fictícias criadas na hora. O resultado certo é sempre o mesmo: "bloqueado ✓" em ' +
    'todos os cenários. Um "passou ✗" quer dizer que a proteção falhou e precisa de correção antes da entrega.',
  '"Não se aplica" aparece quando o cenário não pode ser tentado neste ambiente (por exemplo, algo que só existe no ' +
    'CI): não conta como falha nem como bloqueio.',
  'As fases criam e apagam contas de teste. As que enviaram cupom ficam no dev, marcadas como teste (decisão P-076). ' +
    'Rode uma por vez: o servidor só deixa um comando rodar de cada vez.',
]

export const FASES: readonly FaseDeAtaque[] = [
  fase(
    'matriz',
    'Matriz de chamada direta',
    'Tenta escrever direto no banco, sem passar pelo servidor, como anônimo, como participante e como auditor.',
    'O catálogo do banco diz quem pode executar cada função e escrever em cada tabela. Cada combinação que deveria ' +
      'estar fechada é tentada de verdade pela API pública (anônimo, 2 participantes com sessão real, auditor com e ' +
      'sem autenticador) e precisa voltar recusada. É a prova de que toda escrita passa pelo servidor (D34).',
    '1 a 2 minutos',
  ),
  fase(
    'fase0',
    'Segredos e configuração do repositório',
    'Procura segredos (chaves, tokens, senhas) no Git e confere o .gitignore, as permissões do CI e as versões travadas.',
    'Varre os arquivos e o histórico do Git atrás de chaves do Supabase, tokens do GitHub, chaves privadas e dos ' +
      'valores reais das credenciais do dev; confere que os arquivos de segredo estão ignorados e que os workflows ' +
      'do CI usam permissões mínimas e ações fixadas por versão exata.',
    'alguns segundos',
  ),
  fase(
    'fase1',
    'Corridas contra o banco',
    'Abre muitas sessões ao mesmo tempo tentando pedir resgate, passar do teto de 200 pontos e do limite diário.',
    'Cada cenário dispara chamadas simultâneas de verdade contra o banco e confere o que ficou gravado: nenhum ' +
      'resgate pedido, teto de 200 pontos com uma concessão por faixa, nunca acima do limite diário de cupons, um crédito por cupom.',
    'cerca de 1 minuto',
  ),
  fase(
    'cupom',
    'Cupom pela API e pelos serviços',
    'Troca a foto de outra pessoa, reusa a chave de outra conta, passa do limite diário e manda pontos pelo cliente.',
    'Três participantes de teste com sessão real: um é o alvo, outro o atacante, outro testa a corrida do limite ' +
      'diário. Cada tentativa precisa ser recusada com o código certo, sem vazar caminho de foto nem endereço assinado.',
    '1 a 2 minutos',
  ),
  fase(
    'leituras',
    'Leituras pela API',
    'Tenta ler pela API colunas internas (estoque, valor de mercado, risco) e dados de outras pessoas.',
    'Como anônimo e como participante, pede direto à API o que a tela não mostra. Tudo o que é interno precisa ' +
      'voltar recusado por permissão (só o GRANT de coluna e a RLS liberam o que é público ou da própria pessoa).',
    'menos de 1 minuto',
  ),
  fase(
    'conta',
    'Cadastro e login',
    'Ataca o cadastro e o login: Auth direto sem CAPTCHA, serviço sem anti-robô, IP forjado, chave antiga, JWT falso.',
    'Também tenta GraphQL e esquemas internos da API e dois cadastros simultâneos com o mesmo CPF (só o primeiro a ' +
      'confirmar pode ficar com ele, com respostas e tempos iguais para não revelar nada).',
    '1 a 2 minutos',
  ),
  fase(
    'idor',
    'Ver ou mexer no que é dos outros (IDOR)',
    'Um participante tenta ver ou mexer no que é de outro, e o token de quem saiu tenta continuar valendo.',
    'O participante B, com a própria sessão, tenta o cupom, a foto, o resgate, os avisos e a cartela de A. A resposta ' +
      'para "não é seu" precisa ser igual à de "não existe" (ninguém descobre o que existe). Depois de "sair", o ' +
      'token antigo é recusado em leituras e escritas.',
    'menos de 30 segundos',
  ),
  fase(
    'moderacao',
    'Moderação',
    'Auditor no próprio cupom, sem motivo, sem "confere", acima de 90 decisões por hora; gestão moderando; foto após 61 s.',
    'Também tenta moderar sem autenticador e com sessão da equipe de mais de 8 horas. O último cenário espera 61 ' +
      'segundos de propósito para provar que o endereço da foto (que vale 60 s) deixa de funcionar.',
    '2 a 3 minutos (espera 61 s de propósito)',
    true,
  ),
  fase(
    'painel',
    'Painel da gestão',
    'Papéis errados chamam o painel, a auditoria, os alertas e a configuração; e as funções do painel direto na API.',
    'Participante, auditor e logística tentam os cinco serviços do painel; a gestão tenta as funções direto na API. ' +
      'Os pedidos que mudariam algo usam alvos que não existem: mesmo que uma proteção falhasse, nada mudaria.',
    'menos de 1 minuto',
  ),
  fase(
    'corridas',
    'Corridas pelos serviços',
    'Dispara 24 pedidos de resgate simultâneos, confirma o resgate do mesmo brinde em paralelo e cadastra o mesmo CPF ' +
      'duas vezes.',
    'É o caminho do site (anti-robô, senha de novo, endereço cifrado), não o banco direto. Esperado: nenhum resgate ' +
      'pedido é gravado, o brinde é confirmado uma vez só (com um e-mail só na fila) e o CPF fica com um só.',
    '2 a 4 minutos',
    true,
  ),
  fase(
    'acessos',
    'Registro de acessos (Marco Civil)',
    'Confere que login, envio de cupom, endereço de entrega e decisão gravam o registro de acesso, sem dado pessoal em claro.',
    'Cada ação roda com um IP sintético novo e precisa gerar exatamente uma linha em private.access_logs, com o IP ' +
      'só cifrado e em HMAC (nunca em claro), a rota do serviço e nenhum dado pessoal legível.',
    '1 a 2 minutos',
  ),
  fase(
    'foto',
    'Fotos maliciosas',
    'Manda arquivos maliciosos no lugar da foto do cupom: PDF renomeado, SVG, PNG gigante, arquivo de 5 MB, foto com GPS.',
    'Dezenas de arquivos hostis vão contra o tratamento da foto (o mesmo do "cupom processar"): todos precisam ser ' +
      'recusados com o código certo, e as fotos que só têm metadados precisam sair limpas, sem travar a CPU.',
    'alguns segundos',
  ),
]
