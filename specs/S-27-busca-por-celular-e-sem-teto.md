# S-27 · Buscar participante pelo celular e sem o limite de decisões por hora (P-367, P-368; 30/11/2026)

**Problema 1 (P-367):** o SAC atende pelo WhatsApp e só tem o número de quem chama. A planilha de participantes (S-24)
busca só pelo nome. O celular existe só cifrado (`profiles.telefone_enc`, AES com AAD), sem hash de busca.

**Problema 2 (P-368):** a Baly pediu a remoção total do limite por hora de validação. Uma auditora fica bloqueada pelo
"Limite de decisões por hora" (`mod_decisoes_hora`, 300 por pessoa por hora desde 24/11) enquanto valida.

## Decisões do responsável (30/11)

1. **Busca exata pelo celular completo**, com DDD, no mesmo campo da busca pelo nome ("Buscar pelo nome ou pelo
   celular"). Aceita com ou sem +55, com o zero do DDD, com espaços, parênteses, traços (inclusive os Unicode) e as
   marcas invisíveis que o WhatsApp põe no número copiado, e o número do WhatsApp sem o 9 (10 dígitos, quando o número
   começa de 6 a 9, viram 11; um fixo nunca vira o celular de outra pessoa). Busca por trecho do número não é possível
   com o celular cifrado, e facilitaria vasculhar a base. Até 20 contas por número.
2. **Quem busca:** os mesmos papéis da planilha (auditor, logística e gestão).
3. **Cada busca por celular vai para a auditoria**, sem o número (só quantos achou).
4. **Os já cadastrados:** uma preparação única, que decifra cada celular e grava o hash. Roda no servidor, com a chave
   que só ele tem: pela CLI no dev e por um botão da gestão na planilha, na produção. Sem workflow novo.
5. **Sem o limite de decisões por hora:** sai o teto da moderação (`mod_decisoes_hora` fica nulo; voltar a ter teto é
   uma migração) e saem os limites por hora de Reavaliar e de Corrigir pontos (60), que também são decisões.
   - Ficam (interpretação do agente: não são de validação, e o responsável pode pedir para tirar): os de leitura de dados
     pessoais (endereços, exportação, abrir pessoa, cupom e foto da planilha), os de convite, foto de prêmio e os de
     TOTP e senha da equipe.

## Banco (migração `busca_celular_sem_teto`)

- `profiles.telefone_hash`: o HMAC do celular normalizado (11 dígitos), 64 hex, com índice parcial. Fica fora do GRANT
  do participante e é apagado na exclusão LGPD (`lgpd_anonymize`). `set_profile_data` apaga o hash quando o celular muda;
  o serviço grava o novo logo depois.
- `profile_phone_hash_set(p_user_id, p_session_id, p_telefone_enc, p_hash)`: o serviço grava o hash do próprio perfil,
  na sessão do participante (cadastro e troca do celular), só se a cifra gravada ainda é a que ele acabou de mandar
  (duas trocas ao mesmo tempo não deixam o hash do outro número).
- `phone_hash_pending(p_actor, p_session_id, p_limite, p_depois)` e `phone_hash_fill(p_actor, p_session_id, p_itens)`,
  só da gestão:
  - a primeira devolve, só ao serviço, até 500 perfis com celular e sem hash depois do cursor (o id e a cifra; a cifra
    que não abre fica para trás e não volta a cada lote) e quantos faltam; com `p_limite` 0, só a contagem;
  - a segunda grava os hashes só onde o hash ainda é nulo e a cifra é a mesma que foi lida (uma troca no meio não
    recebe o hash velho);
  - a auditoria registra `busca_celular_preparada`, com quantos foram gravados.
- `participants_by_phone(p_actor, p_session_id, p_hash)`, para auditor, logística e gestão: as pessoas não anonimizadas
  com o hash (até 20), no formato da planilha. Audita `participantes_buscados_por_celular` com quantas achou, sem o
  número.
- `mod_decisoes_hora` passa a aceitar nulo e fica nulo: as três funções que o conferem (o próximo cupom, decidir e
  reavaliar) deixam de barrar sem mudar o código (a comparação com nulo nunca barra).

As funções novas são `security definer`, com `search_path = ''`, só `service_role`, e a sessão e o papel conferidos no
banco.

## Núcleo, CLI e telas

- **`Cripto.hmacCelular`:** o HMAC com o mesmo pepper do CPF, com o prefixo `celular:` para separar os domínios.
  `celularDaBusca` normaliza o que a equipe digita.
- **Cadastro e troca de celular:** o serviço chama `profile_phone_hash_set` depois do sucesso. Antes do `aplicar`, a
  função não existe: a falha é registrada e o cadastro segue; a preparação cobre depois.
- **`participantes.listar`:** quando a busca tem cara de celular (só dígitos depois de tirar os separadores), busca pelo
  hash (sem paginação); senão, pelo nome, como hoje.
- **`participantes.prepararCelulares`**, só da gestão: um lote de até 500 por chamada, a partir do cursor do lote
  anterior, que devolve quantos gravou, quantos não abriram, quantos faltam e o cursor do próximo. A CLI
  `participantes preparar-celulares` e o botão da tela repetem até o último lote.
- O cenário de ataque do teto de 300 decisões por hora sai com o teto, e o aviso da moderação deixa de citar o 300.
- **Tela da planilha:** o campo vira "Buscar pelo nome ou pelo celular". Para a gestão, quando falta preparar, um quadro
  com quantos faltam e o botão "Preparar a busca por celular".
- **Os limites de Reavaliar e de Corrigir pontos saem do serviço.** As leituras ficam como estão.
- **Roteiro 4:** o auditor também acha o participante de teste pelo celular dele.

## Ordem de subida

O deploy antes do `aplicar`:
- a busca por celular responde "serviço pausado" até o `aplicar`; a busca pelo nome não muda;
- o cadastro segue, sem o hash;
- o teto de decisões só sai com o `aplicar`.

Depois do `aplicar`, a gestão aperta "Preparar a busca por celular" até zerar.

## Aceite (testes vistos falhar antes do código)

**pgTAP (arquivo novo):**
- os papéis de cada função (a leitura e o participante fora da preparação e da busca);
- a busca acha só pelo hash, sem anonimizados, e audita sem o número;
- o pendente traz só quem tem celular e não tem hash;
- o preenchimento não sobrescreve um hash e não grava sobre uma cifra trocada;
- a troca do celular apaga o hash, e a exclusão LGPD também;
- o participante grava só o próprio hash;
- `mod_decisoes_hora` nulo, e uma decisão acima de 300 na hora passa.

**Matrizes:** a `000` (as funções só `service_role`, a coluna fora do GRANT) e a de chamada direta.

**Vitest:**
- o HMAC e a normalização (com +55, sem o 9, com separadores);
- a busca do núcleo (celular ou nome; a cifra e o número nunca saem);
- a preparação;
- o cadastro e a troca do celular gravam o hash e seguem se a função faltar;
- os limites da planilha sem as decisões;
- a tela (o campo e o quadro da gestão).

**Roteiro 4:** o participante de teste achado pelo celular.
