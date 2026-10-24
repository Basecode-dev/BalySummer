# Checklist de segurança: OWASP ASVS 5.0 nível 2, aplicado ao Vai de Baly

Use na revisão de segurança (Dia 5 do sprint de backend; portão "antes do piloto"; Fases 8 e 10 do v2.0) e antes do
go-live. Cada item deve ter **evidência**: teste, arquivo de configuração ou print. Item que não se aplica (ex.: front
na semana de backend): marcar "N/A" com o motivo.

## V1 · Codificação e sanitização
- [ ] Nenhuma consulta SQL montada com string; funções e supabase-js com parâmetros.
- [ ] Nenhum filtro `.or()`/`.filter()` do PostgREST com entrada do usuário interpolada.
- [ ] Nenhum `dangerouslySetInnerHTML` com dado de usuário ou de API externa.
- [ ] Endereço da página oficial da nota vindo só do servidor, da tabela `consulta_uf` (alterada só por migração); a
      URL do QR enviada pelo cliente nunca é guardada nem vira link.
- [ ] Exportação CSV protegida contra injeção de fórmula (prefixar `'` em células que começam com `= + - @`).

## V2 · Validação e lógica de negócio
- [ ] Todo input validado com Zod no serviço (`.strict()`, limites de tamanho e faixa).
- [ ] Limite de 5 cupons por CPF por dia garantido no banco, sob trava (sem corrida com envios paralelos).
- [ ] Chave de acesso única (índice único parcial); 1 reenvio por chave, só por "foto ilegível", só com foto
      nova (itens congelados do 1º envio; mesma foto → `reenvio_mesma_foto`).
- [ ] Chave validada no formato alfanumérico (`[0-9]{6}[A-Z0-9]{12}[0-9]{26}`), DV com ASCII − 48, DV do CNPJ,
      `tpEmis`, mês no período e número > 0, no serviço e no banco.
- [ ] Aprovação de cupom credita uma única vez (estado de origem + trava + teste de duplo clique).
- [ ] Resgate: saldo e estoque checados na mesma transação, com `FOR UPDATE`; idempotência por chave única.
- [ ] Pontos do cupom congelados no envio; mudança de pontos do SKU não altera cupons antigos.
- [ ] Nenhuma regra de prêmio depende de aleatoriedade (a amostragem da auditoria é controle de qualidade).
- [ ] Moderação com controles no banco: fila única com sorteio entre os 10 primeiros, motivo ao abrir por protocolo,
      foto vista antes de decidir, teto por hora, conflito de interesse, `confere` quando a página é obrigatória;
      nenhum sinal aprova ou reprova sozinho.

## V3 · Segurança do front-end (etapa das telas)
- [ ] CSP: hash nas páginas públicas estáticas, nonce na área logada e no painel, sem `script-src 'unsafe-inline'`
      na área logada; `'wasm-unsafe-eval'` só na tela de cupom.
- [ ] `frame-ancestors 'none'` / `X-Frame-Options: DENY`.
- [ ] Cookie de sessão **`HttpOnly`**, `Secure`, `SameSite=Lax` (o padrão do `@supabase/ssr` não é HttpOnly); sem
      cliente Supabase no navegador; nenhum token em `localStorage` ou `document.cookie`.
- [ ] `proxy.ts` com `matcher` restrito às rotas logadas.
- [ ] `Permissions-Policy` com câmera só no próprio domínio.
- [ ] Nenhum segredo no bundle (buscar `sb_secret`, chaves de e-mail e de criptografia em `.next/static`).

## V4 · API e serviços
- [ ] Todo serviço: Zod → Turnstile → `SessaoVerificada` → papel → limite → função SQL → erro mapeado.
- [ ] **Matriz de chamada direta:** toda função de escrita chamada pelo PostgREST com JWT de participante ou de
      auditor (`aal1` e `aal2`) → recusada; serviço com sessão alheia ou encerrada → recusado.
- [ ] GraphQL, Realtime e S3 desligados (`/graphql/v1` → 404); só o schema `public` exposto.
- [ ] Route Handlers que alteram dados conferem `Origin` (etapa das telas).
- [ ] Respostas sem campos internos nem PII além do necessário; erros sem stack, `details`, `hint` nem `Failing row`.

## V5 · Arquivos (fotos de cupom)
- [ ] Buckets privados, com ≤ 3 MB, só `image/jpeg`, sem `upsert`; protocolo S3 desligado.
- [ ] Upload só por URL emitida pelo servidor, no caminho gerado por ele e registrado em `uploads_emitidos`; cada
      caminho processado uma vez.
- [ ] Servidor sem decodificador de imagem: assinatura JPEG, dimensões pelo SOF (lado ≤ 2.048 px), APP1–APP13,
      APP15 e COM removidos, corte depois do EOI, todo tamanho de segmento conferido; testes com bytes montados à mão.
- [ ] Leitura só por URL assinada de 60 s, gerada depois de checar o papel e registrada em `photo_views`.
- [ ] Fotos órfãs e vencidas apagadas por job.

## V6 · Autenticação
- [ ] Confirmação de e-mail obrigatória; código de **10 dígitos**, válido por 10 min; `/verify` ≤ 30 a cada 5 min
      por IP; 5 tentativas por e-mail no nosso servidor.
- [ ] CAPTCHA do Auth sempre ligado **e** Turnstile validado no serviço em criar, entrar, recuperar e reenviar (o Auth
      pula o CAPTCHA com a chave secreta); chave de emergência `captcha_ativo` testada.
- [ ] Cadastro: CPF reservado só na confirmação; resposta e tempo iguais; pendente cifrado por 24 h.
- [ ] MFA da equipe com 2 autenticadores por pessoa, uma conta por pessoa e procedimento de reset auditado.
- [ ] Mensagens que não revelam existência de conta.
- [ ] Bloqueio após 5 falhas por e-mail + /24; proteção contra senhas vazadas (Pro).
- [ ] Recuperação de senha por código, sem revelar se o e-mail existe.

## V7 · Sessão
- [ ] Autorização no servidor com `getClaims()` (com `session_id`), nunca `getSession()`.
- [ ] Sessão conferida no banco em toda escrita (`private.sessao_valida`); logout encerra todas as sessões; troca de
      senha encerra as outras.
- [ ] Sessão da equipe de no máximo 8 h, conferida no banco; reautenticação no resgate com sessão ou endereço novos.

## V8 · Autorização
- [ ] RLS ligada em todas as tabelas expostas; testes pgTAP de "A não vê B" e "anônimo não vê nada".
- [ ] GRANTs explícitos e mínimos por tabela e coluna (o projeto não expõe tabelas automaticamente), conferidos por
      teste.
- [ ] Toda função de escrita só para `service_role`, com `p_user_id` + `p_session_id` conferidos; nenhuma função de
      `service_role` usa `auth.uid()`; `security definer` com `search_path = ''`.
- [ ] Chamadas ao Auth pelo servidor com chave secreta + `Sb-Forwarded-For` derivado do `IpConfiavel`.
- [ ] Papéis lidos de `admin_roles` por `private.papel`, nunca de `user_metadata`; sem auditor sênior; gestão não
      audita.
- [ ] Auditor não vê endereço; ninguém vê CPF completo na tela.
- [ ] Views com `security_invoker = true`.

## V9 · Tokens
- [ ] JWT do Supabase validado (assinatura e expiração) antes de qualquer decisão; token HS256 legado → 401.
- [ ] Nenhuma decisão de autorização baseada em claim editável pelo usuário.

## V11 · Criptografia
- [ ] CPF, celular e endereço com AES-256-GCM com AAD (IV aleatório por registro, chave com versão).
- [ ] CPF para busca com HMAC-SHA256 + *pepper* com versão (nunca hash sem chave).
- [ ] Chaves fora do código e do banco; no dev, só no arquivo de ambiente fora do repositório; plano de rotação.

## V12 · Comunicação
- [ ] HTTPS em tudo, HSTS ligado; nenhum recurso `http:`.
- [ ] SPF, DKIM e DMARC no domínio de envio.

## V13 · Configuração
- [ ] Chaves novas do Supabase (`sb_publishable_`/`sb_secret_`), separadas por ambiente; legadas desligadas.
- [ ] `config.toml` endurecido e testado (nada de hook de e-mail nem segredo literal na base).
- [ ] Next.js e React na última versão corrigida; críticas aplicadas no mesmo dia.
- [ ] `pnpm audit --prod` sem alta/crítica; lockfile congelado; pnpm 11 com `minimumReleaseAge` e `allowBuilds`.
- [ ] GitHub Actions fixadas por SHA; `GITHUB_TOKEN` com `contents: read`; CODEOWNERS em `.github/`.
- [ ] Firewall da Vercel com regras próprias e Bot Protection; Spend Management sem pausa automática.
- [ ] Nada de teste na produção: comando de `apps/cli/src/dev/`, chaves de teste do Turnstile, hook de descarte e
      TOTP de teste ficam presos ao dev.
- [ ] Admin com `noindex`; `robots.txt` sem expor caminhos sensíveis.

## V14 · Proteção de dados
- [ ] Inventário de dados pessoais atualizado (skill `lgpd-dados-pessoais`).
- [ ] `Cache-Control: private, no-store` em páginas e respostas com dados pessoais.
- [ ] Retenção e exclusão implementadas (fotos, cadastros pendentes, fim da campanha); backups expiram.
- [ ] Registros de acesso (Marco Civil, art. 15) por 6 meses, deduplicados por hora, com IP cifrado e leitura auditada.
- [ ] Fotos copiadas diariamente para a org de backup; nenhuma credencial da aplicação apaga fotos.

## V15 · Código e arquitetura
- [ ] Sem estado mutável em módulo no servidor.
- [ ] Dependências revisadas (skill `dependencias-seguras`).
- [ ] Decisões de segurança documentadas (CSP de páginas estáticas, limites, papéis).

## V16 · Logs e erros
- [ ] `audit_log` só inserção, com ator explícito (`private.audit(p_actor not null)`), ação, entidade e horário.
- [ ] Logs e Sentry sem PII, tokens, códigos ou caminhos de foto.
- [ ] Alertas: pico de erros, fila de moderação acima de 24 h, falhas de login e de `/verify` em massa, cobrança.
