-- busca_celular_sem_teto (S-27, P-367 e P-368, 30/11/2026; decisões do responsável):
--
--   1. A planilha de participantes busca também pelo celular completo (o SAC atende pelo WhatsApp). O celular existe só
--      cifrado; a busca usa o HMAC do número normalizado (`profiles.telefone_hash`, como o `cpf_hash`), que o servidor
--      calcula (a chave nunca vem ao banco). Mesmos papéis da planilha; cada busca vai para a auditoria, sem o número.
--   2. O hash é gravado pelo serviço no cadastro e na troca do celular; a troca o apaga antes, no banco. Os já
--      cadastrados recebem o hash numa preparação única da gestão (o servidor decifra e grava em lotes).
--   3. Sem o limite de decisões por hora (pedido da Baly): `mod_decisoes_hora` fica nulo. As três funções que o
--      conferem (`claim_next_receipt`, `review_receipt` e `reapprove_receipt`) comparam com ele, e a comparação com nulo
--      nunca barra; voltar a ter teto é uma migração.
--
-- Funções novas, D34: `security definer`, `search_path = ''`, só `service_role`, a sessão e o papel conferidos no banco.
-- As funções que já existem e só ganham um trecho são alteradas pela troca do texto da definição vigente, conferindo
-- que o trecho aparece uma vez só.
set lock_timeout = '5s';

-- Troca um trecho da definição vigente de uma função, conferindo que ele aparece exatamente uma vez. Só desta migração.
create function private.s27_trocar(p_funcao regprocedure, p_de text, p_para text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_def text := pg_get_functiondef(p_funcao);
  v_n   integer := (char_length(v_def) - char_length(replace(v_def, p_de, ''))) / char_length(p_de);
begin
  if v_n <> 1 then
    raise exception 'busca_celular_sem_teto: % tem % ocorrência(s) do trecho (esperada 1): %', p_funcao, v_n,
      left(p_de, 80);
  end if;
  execute replace(v_def, p_de, p_para);
end
$$;

-- =====================================================================================================================
-- 1. Sem o limite de decisões por hora
-- =====================================================================================================================
update public.settings
   set aceita_nulo = true, valor = 'null', updated_at = now(),
       descricao = 'Teto de decisões (aprovar, corrigir, reprovar) por pessoa da equipe na última hora. Nulo: sem teto '
                   '(desde 30/11/2026, a pedido da Baly; voltar a ter teto é uma migração).'
 where chave = 'mod_decisoes_hora';

-- =====================================================================================================================
-- 2. O hash do celular
-- =====================================================================================================================
-- Coluna nova sem valor padrão: só metadado. Fora do GRANT do participante (a matriz da 000 confere).
alter table public.profiles
  add column telefone_hash text check (telefone_hash ~ '^[0-9a-f]{64}$');
comment on column public.profiles.telefone_hash is
  'S-27: HMAC do celular normalizado (11 dígitos), calculado pelo servidor (o mesmo pepper do CPF, outro domínio), para '
  'a busca da planilha. Nulo sem celular, enquanto não preparado e depois da exclusão LGPD.';
-- Tabela ainda pequena na produção: índice normal (sem `concurrently`, que não roda em transação).
create index profiles_telefone_hash_idx on public.profiles (telefone_hash) where telefone_hash is not null;
-- Os que faltam preparar (celular e sem hash), para a preparação em lotes.
create index profiles_telefone_sem_hash_idx on public.profiles (id)
  where telefone_enc is not null and telefone_hash is null and anonimizado_em is null;

-- A troca do celular apaga o hash (o serviço grava o novo logo depois; sem ele, a preparação cobre).
select private.s27_trocar('public.set_profile_data(uuid, uuid, text, date, text, text)'::regprocedure,
  $t$telefone_enc = coalesce(p_telefone_enc, p.telefone_enc), uf = coalesce(p_uf, p.uf)$t$,
  $t$telefone_enc = coalesce(p_telefone_enc, p.telefone_enc), uf = coalesce(p_uf, p.uf),
         -- S-27: o celular novo invalida o hash da busca.
         telefone_hash = case when p_telefone_enc is null then p.telefone_hash end$t$);

-- A exclusão pelo titular apaga o hash junto com o celular.
select private.s27_trocar('public.lgpd_anonymize(uuid, uuid, text)'::regprocedure,
  $t$nascimento = null, telefone_enc = null, uf = null,$t$,
  $t$nascimento = null, telefone_enc = null, telefone_hash = null, uf = null,$t$);

-- O serviço grava o hash do próprio perfil, na sessão do participante (cadastro e troca do celular), só se a cifra
-- gravada ainda é a que ele acabou de mandar (duas trocas ao mesmo tempo não deixam o hash do número da outra).
-- Sem celular, nada.
create function public.profile_phone_hash_set(p_user_id uuid, p_session_id uuid, p_telefone_enc text, p_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' or p_telefone_enc is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  update public.profiles p
     set telefone_hash = p_hash
   where p.id = p_user_id and p.telefone_enc = p_telefone_enc and p.anonimizado_em is null;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'gravado', v_n = 1);
end
$$;

-- A preparação (só a gestão), passo 1: até 500 perfis com celular e sem hash depois do cursor (`p_depois`, o último id
-- do lote anterior: a cifra que não abre não volta a cada lote), com o id e a cifra só para o serviço decifrar, e
-- quantos faltam ao todo. Com `p_limite` 0, só a contagem (o quadro da gestão), sem cifra nenhuma.
create function public.phone_hash_pending(p_actor uuid, p_session_id uuid, p_limite integer, p_depois uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 500), 0), 500);
begin
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'ok', true,
    -- profiles_telefone_sem_hash_idx.
    'itens', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'telefone_enc', x.telefone_enc) order by x.id),
                              '[]'::jsonb)
                from (select p.id, p.telefone_enc
                        from public.profiles p
                       where p.telefone_enc is not null and p.telefone_hash is null and p.anonimizado_em is null
                         and (p_depois is null or p.id > p_depois)
                       order by p.id
                       limit v_limite) x),
    'faltam', (select count(*) from public.profiles p
                where p.telefone_enc is not null and p.telefone_hash is null and p.anonimizado_em is null));
end
$$;

-- A preparação, passo 2: grava os hashes só onde ainda é nulo e a cifra é a mesma que foi lida (a troca do celular no
-- meio não recebe o hash do número velho). Até 500 por vez; auditoria com quantos gravou.
create function public.phone_hash_fill(p_actor uuid, p_session_id uuid, p_itens jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) > 500 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_itens) as e (item)
              where jsonb_typeof(e.item) <> 'object'
                 or coalesce(e.item ->> 'id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                 or coalesce(e.item ->> 'hash', '') !~ '^[0-9a-f]{64}$'
                 or jsonb_typeof(e.item -> 'telefone_enc') is distinct from 'string') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  update public.profiles p
     set telefone_hash = e.item ->> 'hash'
    from jsonb_array_elements(p_itens) as e (item)
   where p.id = (e.item ->> 'id')::uuid
     and p.telefone_hash is null and p.anonimizado_em is null
     and p.telefone_enc = (e.item ->> 'telefone_enc');
  get diagnostics v_n = row_count;
  if v_n > 0 then
    perform private.audit(p_actor, 'busca_celular_preparada', 'profiles', null, jsonb_build_object('gravados', v_n));
  end if;
  return jsonb_build_object('ok', true, 'gravados', v_n);
end
$$;

-- A busca (auditor, logística e gestão): as pessoas não anonimizadas com o hash (até 20), no formato da planilha (o
-- `cpf_enc` só para o serviço mascarar). Cada busca vai para a auditoria, sem o número (só quantas achou).
create function public.participants_by_phone(p_actor uuid, p_session_id uuid, p_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_itens jsonb;
begin
  if not private.papel(p_actor, p_session_id, 'auditor', 'logistica', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  -- profiles_telefone_hash_idx. Os cupons: receipts_user_created_idx (user_id, …).
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'nome', x.nome, 'cpf_enc', x.cpf_enc, 'uf', x.uf, 'situacao', x.status,
           'cadastro_em', x.created_at,
           'cupons', (select count(*) from public.receipts r where r.user_id = x.id))
           order by private.nome_chave(x.nome), x.id), '[]'::jsonb)
    into v_itens
    from (select p.id, p.nome, p.cpf_enc, p.uf, p.status, p.created_at
            from public.profiles p
           where p.telefone_hash = p_hash and p.anonimizado_em is null
           order by p.id
           limit 20) x;
  perform private.audit(p_actor, 'participantes_buscados_por_celular', 'profiles', null,
                        jsonb_build_object('encontrados', jsonb_array_length(v_itens)));
  return jsonb_build_object('ok', true, 'itens', v_itens, 'proximo', null);
end
$$;

-- As chaves que a Auditoria mostra das ações novas.
select private.s27_trocar('private.audit_chaves(text)'::regprocedure,
  $t$    else array[]::text[]$t$,
  $t$    when 'participantes_buscados_por_celular' then array['encontrados']
    when 'busca_celular_preparada'    then array['gravados']
    else array[]::text[]$t$);

drop function private.s27_trocar(regprocedure, text, text);

-- =====================================================================================================================
-- 3. Quem executa: só o servidor
-- =====================================================================================================================
revoke all on function
  public.profile_phone_hash_set(uuid, uuid, text, text),
  public.phone_hash_pending(uuid, uuid, integer, uuid),
  public.phone_hash_fill(uuid, uuid, jsonb),
  public.participants_by_phone(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function
  public.profile_phone_hash_set(uuid, uuid, text, text),
  public.phone_hash_pending(uuid, uuid, integer, uuid),
  public.phone_hash_fill(uuid, uuid, jsonb),
  public.participants_by_phone(uuid, uuid, text)
  to service_role;
