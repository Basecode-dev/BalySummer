/**
 * E-mail canônico para os contadores (S-01): minúsculas, sem `+sufixo` e, no Gmail, sem pontos. Endereços que caem
 * na mesma caixa contam juntos, então variar o `+sufixo` não multiplica os códigos enviados nem as tentativas.
 * Recebe o e-mail já normalizado pelo esquema (minúsculas, sem espaços).
 */
export function emailCanonico(email: string): string {
  const arroba = email.lastIndexOf('@')
  if (arroba < 1) return email
  const [local = ''] = email.slice(0, arroba).split('+')
  const dominio = email.slice(arroba + 1)
  const gmail = dominio === 'gmail.com' || dominio === 'googlemail.com'
  return gmail ? `${local.replaceAll('.', '')}@gmail.com` : `${local}@${dominio}`
}
