# Checklist de segurança: OWASP ASVS 5.0 nível 2, aplicado ao Vai de Baly

Use na revisão de segurança (Fases 8 e 10 do plano; portão de cada fase) e antes do go-live. Cada item deve ter **evidência**: teste, arquivo
de configuração ou print. Item que não se aplica: marcar "N/A" com o motivo.

## V1 · Codificação e sanitização
- [ ] Nenhuma consulta SQL montada com string; RPC e supabase-js com parâmetros.
- [ ] Nenhum filtro `.or()`/`.filter()` do PostgREST com entrada do usuário interpolada.
- [ ] Nenhum `dangerouslySetInnerHTML` com dado de usuário ou de API externa.
- [ ] Links vindos de dados (URL do QR) validados por esquema `https:` e domínio permitido.
- [ ] Exportação CSV protegida contra injeção de fórmula (prefixar `'` em células que começam com `= + - @`).

## V2 · Validação e lógica de negócio
- [ ] Todo input validado com Zod no servidor (`.strict()`, limites de tamanho e faixa).
- [ ] Limite de 5 cupons por CPF por dia garantido no banco, sob trava (sem corrida com envios paralelos).
- [ ] Chave de acesso única (índice único parcial) e reenvio só pelo mesmo participante com motivo que permite.
- [ ] Chave validada no formato alfanumérico (`[0-9]{6}[A-Z0-9]{12}[0-9]{26}`) e DV com ASCII − 48, no servidor e no banco.
- [ ] Aprovação de cupom credita uma única vez (estado de origem + trava + teste de duplo clique).
- [ ] Resgate: saldo e estoque checados na mesma transação, com `FOR UPDATE`; idempotência por chave única.
- [ ] Pontos do cupom congelados no envio; mudança de pontos do SKU não altera cupons antigos.
- [ ] Nenhuma regra depende de aleatoriedade (promoção sem SPA).

## V3 · Segurança do front-end
- [ ] CSP: hash/SRI nas páginas públicas estáticas, nonce na área logada e no painel, sem `script-src 'unsafe-inline'`
      na área logada; `'wasm-unsafe-eval'` só na tela de cupom.
- [ ] `frame-ancestors 'none'` / `X-Frame-Options: DENY`.
- [ ] Cookie de sessão **`HttpOnly`**, `Secure`, `SameSite=Lax` (o padrão do `@supabase/ssr` não é HttpOnly); sem
      cliente Supabase no navegador; nenhum token em `localStorage` ou `document.cookie`.
- [ ] `proxy.ts` com `matcher` restrito às rotas logadas.
- [ ] `Permissions-Policy` com câmera só no próprio domínio.
- [ ] Nenhum segredo no bundle (buscar `sb_secret`, `RESEND`, chave de criptografia em `.next/static`).

## V4 · API e serviços
- [ ] Toda Server Action e Route Handler: valida → autentica → autoriza → executa.
- [ ] Route Handlers que alteram dados conferem `Origin`.
- [ ] Respostas sem campos internos nem PII além do necessário.
- [ ] Erros sem stack trace nem mensagem do Postgres para o cliente.

## V5 · Arquivos (fotos de cupom)
- [ ] Buckets privados, com limite de tamanho e tipos MIME configurados.
- [ ] Upload só por URL assinada emitida pelo servidor, no caminho do próprio usuário.
- [ ] Tipo validado pelo conteúdo; imagem regravada com `sharp` (sem metadados) e `limitInputPixels`.
- [ ] Leitura só por URL assinada curta, gerada após checar o papel.
- [ ] Fotos órfãs e vencidas apagadas por job.

## V6 · Autenticação
- [ ] Confirmação de e-mail obrigatória; código de 6 dígitos com validade curta; **5 tentativas por e-mail** (contador nosso).
- [ ] Turnstile validado no nosso servidor em toda ação sensível; chave de emergência `captcha_ativo` testada.
- [ ] MFA do painel com 2 autenticadores por pessoa e procedimento de reset auditado.
- [ ] Mensagens que não revelam existência de conta.
- [ ] Bloqueio por conta após 5 falhas; proteção contra senhas vazadas; Turnstile.
- [ ] Admin com MFA obrigatório (`aal2` checado no servidor em toda ação).
- [ ] Recuperação de senha por código, sem revelar se o e-mail existe.

## V7 · Sessão
- [ ] Autorização no servidor com `getClaims()`/`getUser()`, nunca `getSession()`.
- [ ] Logout invalida a sessão; troca de senha encerra outras sessões.
- [ ] Sessão de admin curta; reautenticação para ações críticas (ajuste de pontos, papéis).

## V8 · Autorização
- [ ] RLS ligada em todas as tabelas expostas; testes pgTAP de "A não vê B" e "anônimo não vê nada".
- [ ] GRANTs explícitos e mínimos por tabela (o projeto não expõe tabelas automaticamente), conferidos por teste.
- [ ] Chamadas ao Auth pelo servidor com chave secreta + `Sb-Forwarded-For`; IP Address Forwarding ligado.
- [ ] Papéis do painel lidos de `admin_roles`, nunca de `user_metadata`.
- [ ] Auditor não vê endereço; ninguém vê CPF completo na tela.
- [ ] Funções `SECURITY DEFINER` com `search_path = ''`, checagem de `auth.uid()`/papel e `EXECUTE` revogado de `public`/`anon`.
- [ ] Views com `security_invoker = true`.

## V9 · Tokens
- [ ] JWT do Supabase validado (assinatura e expiração) antes de qualquer decisão.
- [ ] Nenhuma decisão de autorização baseada em claim editável pelo usuário.

## V11 · Criptografia
- [ ] CPF, celular e endereço com AES-256-GCM (IV aleatório por registro, chave com versão).
- [ ] CPF para busca com HMAC-SHA256 + *pepper* (nunca hash sem chave: CPF tem só 10^9 combinações úteis).
- [ ] Chaves fora do código e do banco de dados comum (Vercel/Vault); plano de rotação.

## V12 · Comunicação
- [ ] HTTPS em tudo, HSTS ligado; nenhum recurso `http:`.
- [ ] SPF, DKIM e DMARC no domínio de envio.

## V13 · Configuração
- [ ] Chaves novas do Supabase (`sb_publishable_`/`sb_secret_`), separadas por ambiente.
- [ ] Next.js e React na última versão corrigida (conferir os *security releases*); críticas aplicadas no mesmo dia.
- [ ] `pnpm audit --prod` sem alta/crítica; lockfile congelado; Dependabot; pnpm 11 com `minimumReleaseAge` e `allowBuilds`.
- [ ] GitHub Actions fixadas por SHA; `GITHUB_TOKEN` com `contents: read`; CODEOWNERS em `.github/`; segredos só nos jobs que precisam.
- [ ] Firewall da Vercel com regras gerenciadas e *rate limit*; Spend Management sem pausa automática.
- [ ] Páginas de debug, rotas de teste e dados de demonstração fora da produção.
- [ ] Admin com `noindex`; `robots.txt` sem expor caminhos sensíveis.

## V14 · Proteção de dados
- [ ] Inventário de dados pessoais atualizado (skill `lgpd-dados-pessoais`).
- [ ] `Cache-Control: private, no-store` em páginas e respostas com dados pessoais.
- [ ] Retenção e exclusão implementadas (fotos, contas não confirmadas, fim da campanha); backups e cópias de fotos expiram.
- [ ] Registros de acesso (Marco Civil, art. 15) gravados por 6 meses, com IP criptografado e leitura auditada.
- [ ] Fotos copiadas diariamente; nenhuma credencial da aplicação apaga fotos.

## V15 · Código e arquitetura
- [ ] Sem estado mutável em módulo no servidor.
- [ ] Dependências revisadas (skill `dependencias-seguras`).
- [ ] Decisões de segurança documentadas (CSP de páginas estáticas, limites, papéis).

## V16 · Logs e erros
- [ ] `audit_log` só inserção, com autor, ação, entidade e horário de toda ação administrativa.
- [ ] Logs e Sentry sem PII, tokens ou caminhos de foto.
- [ ] Alertas: pico de erros, fila de moderação acima de 24 h, falhas de login em massa, cobrança.
