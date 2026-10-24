---
name: ui-prototipo
description: Fidelidade visual e de comportamento ao protótipo prototipo-baly.html, design tokens, componentes, acessibilidade (WCAG 2.2 AA) e mobile-first no Vai de Baly. Use ao criar ou alterar qualquer tela ou componente visual (site, cadastro, cartela, assistente de cupom, prêmios, histórico, perfil, painel, moderação), textos da interface, mensagens de erro, animações, responsividade ou tema Tailwind.
---

# UI fiel ao protótipo

**Quando:** telas só na etapa das telas, **depois do design** (nada de `apps/web` antes). O visual final vem do design
da Baly; o protótipo continua valendo para fluxos e textos. **No sprint de backend**, o protótipo serve para o
**contrato das telas** (`specs/`: tela → serviços → campos de entrada e saída → erros), que garante que as telas não
voltem ao backend.

**Fonte da verdade:** `prototipo-baly.html` (CSS no `<style>`, telas nas funções `view*`). Antes de construir uma
tela, abra a função correspondente e reproduza estrutura, textos, estados e interações. Divergências permitidas: só
as do **Apêndice A.2 do `PLANO-DESENVOLVIMENTO.md` (v2.0)**: código por e-mail com 10 dígitos (campo único, com
colar) no lugar do SMS de 6 campos; **"Abrir nota no portal"** (link do servidor) no lugar do botão "Consultar
SEFAZ"; até 3 fotos reais; "normalmente em até 48 h"; sem barra de demonstração; etc.

| Tela | Função no protótipo |
|---|---|
| Home | `viewHome` · Regulamento: `viewReg` |
| Cadastro / código / login | `viewCadastro`, `viewVerificar`, `viewEntrar` |
| Cartela | `viewApp`, `cartelaHtml` |
| Envio de cupom (4 passos) | `viewCupom`, `scanResult` |
| Prêmios e resgate | `viewPremios`, `resgate` |
| Histórico / Perfil | `viewHist`, `viewPerfil` |
| Painel | `viewAdmin`, `viewMod`, `viewRes`, `viewEst`, `viewAud` |

## 1. Design tokens (copiar para o tema, como variáveis CSS)

```
--y #FFD200  --y2 #FFE15A  --y-deep #F2C200  --y-soft #FFF5C4
--ink #2C2A29  --ink-2 #363433  --ink-3 #45423F  --ink-4 #5B5853
--paper #FFFFFF  --stage #F3F2EE  --stage-2 #E9E7E1  --muted #6B6762
--line rgba(44,42,41,.12)  --line-2 rgba(44,42,41,.2)
--ok #17803D / --ok-bg #D3F5DF   --hi #C8302F / --hi-bg #FFE0DD
--mid #8A5A00 / --mid-bg #FFE9A6 --lo #57534E / --lo-bg #ECEAE4
--r-lg 22px  --r-md 16px  --r-sm 10px
--ease cubic-bezier(.2,.75,.2,1)  --spring cubic-bezier(.34,1.56,.64,1)
```

Fonte Poppins (400–900) via `next/font`. Tema **só claro** (`color-scheme: only light`), como o protótipo.
Confira os valores no `<style>` do protótipo se algum token mudar.

## 2. Componentes a extrair (uma vez, reutilizar sempre)

Botões (`btn-dark`, `btn-ghost`, `btn-y`, `btn-ok`, `btn-hi`, `sm`, `block`), *pills* (`ok`, `mid`, `hi`, `lo`, `y`,
`ink`), card e card escuro (`dk`), folha (*sheet*; vira painel inferior abaixo de 560 px), *toast* (`aria-live`),
*stepper* −/+, código de 10 dígitos em campo único (colar, `autocomplete="one-time-code"`; o protótipo tem 6 campos), cartela de 200 selos (4 estados), bolinha de
risco (lo/md/hi), barra de progresso, lista de ✓ animada (`checks`), grade chave-valor (`kv`), linha do tempo (`tl`),
tabelas (`tbl`, `itbl`), barra de abas inferior com botão "+" central, menu lateral do painel com contador,
ilustrações SVG (latas, ioiôs, mascote, cooler, caixa) e ícones do *sprite*.

## 3. Textos

- Português do Brasil, tom do protótipo (direto, leve, "Bora encher de selos?"), **falando com adultos**: energético não
  é recomendado para crianças e prêmio-brinquedo com apelo infantil é risco jurídico (V13, parecer J8). Nada de
  linguagem, personagens ou chamadas voltadas a crianças.
- Botão **"Falar com o suporte"** no app (perfil, histórico e cupom em "aguardando contato"): abre o WhatsApp Business
  da Baly com mensagem pronta e o protocolo. É o participante quem inicia a conversa (V15).
- Reaproveite os textos do protótipo palavra por palavra, exceto onde o plano mudou a regra (ex.: os avisos seguem a
  tabela do Apêndice A.5 do v2.0; FAQ dos pontos em análise; "normalmente em até 48 h").
- Erros dizem o que aconteceu e o que fazer ("CPF inválido. Confira os números."). Nunca mostre erro técnico.
- Erros do banco (`out_of_stock`, `daily_limit`, `insufficient_points`…) mapeados num único arquivo de mensagens.

## 4. Mobile-first

- Projete em **375 px** primeiro; teste também em 320 px e desktop. Sem rolagem horizontal.
- Alvos de toque ≥ 44 px; `safe-area-inset` na barra inferior; teclado certo (`inputmode="numeric"`, `tel`, `email`)
  e `autocomplete` (`name`, `email`, `tel`, `bday`, `one-time-code`, `new-password`), como no protótipo.
- Câmera: pedir permissão só ao entrar no passo 1; alternativa clara se negada (digitar a chave, galeria).
- **"Digitar a chave" é alfanumérico** (CNPJ com letras desde 07/2026): `inputmode="text"`,
  `autocapitalize="characters"`, `autocomplete="off"`, letras convertidas para maiúsculas e máscara de 4 em 4.
  **Não copie** o `inputmode="numeric"` nem a remoção de não dígitos do protótipo.
- **iPhone com o site instalado:** o passo 1 abre com "Tirar foto do QR" como ação principal e a câmera ao vivo como
  opção (bugs do WebKit, V16). A leitura nunca troca de rota.

## 5. Acessibilidade (ABNT NBR 17225 + WCAG 2.2 AA)

Acessibilidade é **obrigatória** (Lei Brasileira de Inclusão, art. 63). A **ABNT NBR 17225** (março de 2025) é a
referência brasileira e o MPF está cobrando sites privados (V34). Auditoria antes do go-live (Fase 10 do v2.0).

- Todo campo com `<label>`; erro ligado ao campo (`aria-describedby`) e foco no primeiro campo com erro.
- `:focus-visible` como no protótipo (contorno de 3 px); navegação completa por teclado, inclusive no painel.
- Folhas e diálogos: `role="dialog"`, `aria-modal`, foco preso dentro, `Esc` fecha, foco volta ao botão de origem.
- *Toasts* e mudanças de saldo em região `aria-live="polite"`.
- Contraste: texto `--ink` sobre amarelo; **nunca texto branco sobre `--y`**. Estado não depende só de cor (pills
  têm texto; selos têm legenda).
- Cartela com `aria-label` resumindo os números (como o protótipo); SVGs decorativos com `aria-hidden`.
- `prefers-reduced-motion`: sem confete, sem animação de selos, sem *float*.

## 6. Como verificar

Abra o protótipo e a tela nova lado a lado no navegador, em 375 px e em desktop, e compare: estrutura, textos,
estados (vazio, carregando, erro, sucesso), animações e navegação por teclado.
