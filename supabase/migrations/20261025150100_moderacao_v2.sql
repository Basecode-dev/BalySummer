-- Moderação na D34 (migração 3 do sprint, parte 2 de 3): fila única com sorteio entre os 10 primeiros, reserva de
-- 5 min, abrir por protocolo com motivo, foto vista antes de decidir, página oficial (confere, diverge, não consegui),
-- correção só para menos, teto de 90 decisões por hora, conflito de interesse e conta sinalizada. Specs S-06 e S-02
-- (conta ligada e impedida); DECISOES-DIA-0 §4.2 (S3, S4, S7), §4.4 e §4.5; P-032 (moderação) e P-060.
--
-- Todas as funções: `security definer`, `search_path = ''`, executáveis só por `service_role`, com
-- private.papel(p_user_id, p_session_id, 'auditor') antes de tudo (a gestão não audita). Ordem fixa de travas
-- (BD-04): perfil → cupom → saldo (gatilho do livro-razão). Recusa que deixa rastro (conflito de interesse, teto de
-- decisões) é devolvida; as outras são lançadas com o código estável.

-- =====================================================================================================================
-- 1. Parâmetros da moderação (S4; na semana, só por migração)
-- =====================================================================================================================
insert into public.settings (chave, valor, tipo, aceita_nulo, minimo, maximo, inteiro, descricao) values
  ('mod_sorteio_k', '10', 'number', false, 1, 50, true,
   'Tamanho do sorteio do "Próximo cupom": os N primeiros da fila (maior risco, depois o mais antigo).'),
  ('mod_reserva_min', '5', 'number', false, 1, 60, true,
   'Minutos de reserva do cupom aberto pelo auditor.'),
  ('mod_decisoes_hora', '90', 'number', false, 1, 1000, true,
   'Teto de decisões (aprovar, corrigir, reprovar) por auditor na última hora.'),
  ('mod_adiamento_min', '60', 'number', false, 1, 1440, true,
   'Minutos fora da fila do cupom liberado com "não consegui" na página oficial.');

-- "Itens não conferem" não permite reenvio: só "Foto ilegível" reenvia (S-04, S-06; DECISOES-DIA-0 §2).
update public.rejection_reasons set permite_reenvio = false where texto like 'Itens declarados não conferem%';

-- =====================================================================================================================
-- 2. Cupom: reserva com início, adiamento e resultado da página oficial; sai a última coluna da SEFAZ (P-060)
-- =====================================================================================================================
alter table public.receipts
  -- Início da reserva: a foto precisa ser vista depois dele.
  add column claimed_at       timestamptz,
  -- Fora da fila até esta hora ("não consegui" na página oficial). Nulo = disponível.
  add column disponivel_em    timestamptz,
  add column pagina_resultado text check (pagina_resultado in ('confere', 'diverge', 'nao_consegui')),
  -- Sem chave estrangeira, como na auditoria: o registro não muda se a pessoa da equipe sair.
  add column pagina_por       uuid,
  add column pagina_em        timestamptz,
  add constraint receipts_pagina_resultado_completo check (
    (pagina_resultado is null) = (pagina_por is null) and (pagina_resultado is null) = (pagina_em is null)
  );
comment on column public.receipts.pagina_resultado is
  'Resultado da página oficial registrado pelo auditor (confere, diverge, nao_consegui). Fora do GRANT.';

update public.receipts set claimed_at = claimed_until - interval '5 minutes'
 where claimed_by is not null and claimed_at is null;
alter table public.receipts
  add constraint receipts_reserva_completa check ((claimed_by is null) = (claimed_at is null));

-- Teto de decisões: decisões do auditor na última hora (o índice antigo, só por auditor, fica coberto por este).
drop index public.receipts_reviewed_by_idx;
create index receipts_reviewed_by_at_idx on public.receipts (reviewed_by, reviewed_at desc) where reviewed_by is not null;

-- =====================================================================================================================
-- 3. Fotos vistas e aberturas por protocolo: só inserção, fora da API
-- =====================================================================================================================
create table private.photo_views (
  id         bigint generated always as identity primary key,
  receipt_id bigint not null references public.receipts (id),
  -- Sem chave estrangeira: o registro sobrevive à retenção da foto.
  photo_id   bigint not null,
  staff_id   uuid not null,
  at         timestamptz not null default now()
);
comment on table private.photo_views is 'Cada URL de foto (60 s) emitida a um auditor (S-06 L11). Só inserção.';
create index photo_views_receipt_staff_idx on private.photo_views (receipt_id, staff_id, at);
create trigger photo_views_no_update_delete
  before update or delete on private.photo_views
  for each row execute function private.forbid_change();
create trigger photo_views_no_truncate
  before truncate on private.photo_views
  for each statement execute function private.forbid_change();
alter table private.photo_views enable row level security;

create table private.receipt_opens (
  id         bigint generated always as identity primary key,
  receipt_id bigint not null references public.receipts (id),
  staff_id   uuid not null,
  -- Texto livre do auditor (a tela avisa: sem dado pessoal). Fica fora do audit_log.
  motivo     text not null check (char_length(motivo) between 10 and 200),
  at         timestamptz not null default now()
);
comment on table private.receipt_opens is 'Abertura de cupom por protocolo, com o motivo (S4). Só inserção.';
create index receipt_opens_receipt_idx on private.receipt_opens (receipt_id);
create index receipt_opens_staff_idx on private.receipt_opens (staff_id, at desc);
create trigger receipt_opens_no_update_delete
  before update or delete on private.receipt_opens
  for each row execute function private.forbid_change();
create trigger receipt_opens_no_truncate
  before truncate on private.receipt_opens
  for each statement execute function private.forbid_change();
alter table private.receipt_opens enable row level security;

-- =====================================================================================================================
-- 4. Conta impedida, conta ligada e conflito de interesse (S-02; R3, R4, §4.3)
-- =====================================================================================================================
-- Impedida: CPF na lista de funcionários da Baly ou de alguém da equipe (inclusive revogado). Ninguém aprova.
create function private.conta_impedida(p_user uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.profiles p
                  where p.id = p_user
                    and (exists (select 1 from private.staff_impedidos i where i.cpf_hash = p.cpf_hash)
                         or exists (select 1 from public.admin_roles r where r.cpf_hash = p.cpf_hash)));
$$;

-- Ligada ao auditor: o 1º motivo achado, ou nulo. Da equipe valem o mesmo CPF e o mesmo aparelho (o endereço da
-- equipe não é coletado, R4); o endereço só liga participantes entre si, um salto a partir de uma conta ligada.
-- IP não liga contas (CGNAT). A ligação não pune ninguém: só tira o cupom das mãos daquele auditor.
create function private.conta_ligada(p_staff uuid, p_user uuid)
returns text
language sql
stable
set search_path = ''
as $$
  with conta_cpf as (
    select p.id from public.profiles p join public.admin_roles r on r.cpf_hash = p.cpf_hash where r.user_id = p_staff
  ),
  aparelhos_staff as (
    select d.device_hash from private.staff_devices d where d.user_id = p_staff
    union
    select d.device_hash from private.devices d join conta_cpf c on c.id = d.user_id
  ),
  aparelhos_p as (
    select d.device_hash from private.devices d where d.user_id = p_user
    union
    select r.device_hash from public.receipts r where r.user_id = p_user and r.device_hash is not null
    union
    select f.device_hash from private.receipt_photos f where f.user_id = p_user and f.device_hash is not null
  )
  select case
    when exists (select 1 from conta_cpf c where c.id = p_user) then 'mesmo_cpf'
    when exists (select 1 from aparelhos_p a join aparelhos_staff s on s.device_hash = a.device_hash) then 'aparelho'
    when exists (select 1
                   from public.redemptions x
                   join public.redemptions y on y.endereco_hash = x.endereco_hash and y.user_id <> x.user_id
                  where x.user_id = p_user and x.endereco_hash is not null
                    and (exists (select 1 from conta_cpf c where c.id = y.user_id)
                         or exists (select 1 from private.devices d join aparelhos_staff s on s.device_hash = d.device_hash
                                     where d.user_id = y.user_id))) then 'endereco'
  end;
$$;

-- Conflito: registra (alerta à gestão, §4.5), solta a reserva do auditor, se houver, e devolve a recusa. O auditor
-- não vê qual foi a ligação. Sem conflito: nulo.
create function private.barrar_conflito(p_staff uuid, p_receipt bigint, p_user uuid, p_etapa text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_ligacao text := private.conta_ligada(p_staff, p_user);
begin
  if v_ligacao is null then
    return null;
  end if;
  update public.receipts r
     set claimed_by = null, claimed_at = null, claimed_until = null
   where r.id = p_receipt and r.claimed_by = p_staff;
  perform private.alertar_gestao(p_staff, 'conflito_interesse_barrado', 'receipts', p_receipt::text,
                                 jsonb_build_object('etapa', p_etapa, 'ligacao', v_ligacao));
  return jsonb_build_object('ok', false, 'motivo', 'conflict_of_interest');
end
$$;

-- =====================================================================================================================
-- 5. Auxiliares da fila e da decisão
-- =====================================================================================================================
-- Sinais que filtram a fila (S7 e o interno conta_sinalizada, §4.4).
create function private.sinais_da_fila()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['muitos_itens', 'pontos_altos', 'foto_repetida', 'chave_ja_tentada', 'conta_nova',
               'mesma_loja_repetida', 'aparelho_compartilhado', 'conta_sinalizada']::text[];
$$;

create function private.decisoes_na_hora(p_staff uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::integer from public.receipts r
   where r.reviewed_by = p_staff and r.reviewed_at > now() - interval '1 hour';
$$;

-- Cupom reservado pelo auditor, dentro do prazo (leituras: sem trava). Lança o código da recusa.
create function private.cupom_reservado(p_staff uuid, p_id bigint)
returns public.receipts
language plpgsql
stable
set search_path = ''
as $$
declare
  v_r public.receipts;
begin
  select * into v_r from public.receipts r where r.id = p_id;
  if not found then
    raise exception 'receipt_not_found' using errcode = 'P0002';
  end if;
  if v_r.status <> 'em_analise' then
    raise exception 'receipt_not_pending';
  end if;
  if v_r.claimed_by is distinct from p_staff or v_r.claimed_until is null or v_r.claimed_until <= now() then
    raise exception 'receipt_not_claimed';
  end if;
  return v_r;
end
$$;

-- Resposta comum de "próximo" e "abrir" (M2, M3).
create function private.reserva_resposta(p_id bigint)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'id', r.id, 'protocolo', 'C-' || r.id, 'reservado_ate', r.claimed_until,
                            'pagina_obrigatoria', r.pagina_obrigatoria)
    from public.receipts r where r.id = p_id;
$$;

-- Conta sinalizada (§4.5): o perfil fica `sinalizado` e os cupons dele na fila ganham o sinal interno
-- conta_sinalizada (peso = corte do risco alto), sobem por risco e passam a exigir a página oficial. Quem chama já
-- travou o perfil (`for update`) e grava a auditoria. Devolve quantos cupons foram marcados.
create function private.sinalizar_conta(p_user uuid)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_corte integer := (private.setting('risco_alto_corte') #>> '{}')::integer;
  v_total integer;
begin
  update public.profiles p set status = 'sinalizado' where p.id = p_user and p.status = 'ativo';
  update public.receipts r
     set signals            = r.signals || jsonb_build_array(jsonb_build_object('codigo', 'conta_sinalizada',
                                                                                'peso', v_corte, 'params', '{}'::jsonb)),
         sinais             = array_append(r.sinais, 'conta_sinalizada'),
         risk_score         = least(100, r.risk_score + v_corte)::smallint,
         pagina_motivos     = case when 'risco_alto' = any (r.pagina_motivos) then r.pagina_motivos
                                   else array_append(r.pagina_motivos, 'risco_alto') end,
         pagina_obrigatoria = true
   where r.user_id = p_user and r.status = 'em_analise' and not ('conta_sinalizada' = any (r.sinais));
  get diagnostics v_total = row_count;
  return v_total;
end
$$;

-- Correção só para menos (S-06 regra 8): grava qtd_aprovada de todos os itens (o que não veio fica como estava) e
-- devolve os pontos corrigidos, com o teto dos pontos declarados. Lança correction_invalid ou correction_zero.
create function private.corrigir_itens(p_id bigint, p_itens jsonb, p_declarados integer)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_pontos integer;
begin
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) not between 1 and 50 then
    raise exception 'correction_invalid' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_itens) as e (item)
              where jsonb_typeof(e.item) <> 'object'
                 or jsonb_typeof(e.item -> 'sku') is distinct from 'string'
                 or jsonb_typeof(e.item -> 'qtd_aprovada') is distinct from 'number'
                 or (e.item ->> 'qtd_aprovada') !~ '^[0-9]{1,2}$'
                 or not exists (select 1 from public.receipt_items i
                                 where i.receipt_id = p_id and i.sku = (e.item ->> 'sku')
                                   and (e.item ->> 'qtd_aprovada')::integer <= i.qtd))
     or (select count(distinct e.item ->> 'sku') from jsonb_array_elements(p_itens) as e (item))
        <> jsonb_array_length(p_itens)
     or not exists (select 1 from jsonb_array_elements(p_itens) as e (item)
                      join public.receipt_items i on i.receipt_id = p_id and i.sku = (e.item ->> 'sku')
                     where (e.item ->> 'qtd_aprovada')::integer < i.qtd) then
    raise exception 'correction_invalid' using errcode = '22023';
  end if;

  update public.receipt_items i
     set qtd_aprovada = coalesce((select (e.item ->> 'qtd_aprovada')::integer
                                    from jsonb_array_elements(p_itens) as e (item)
                                   where (e.item ->> 'sku') = i.sku), i.qtd)
   where i.receipt_id = p_id;
  select least(coalesce(sum(i.qtd_aprovada * i.pontos_unit), 0), p_declarados)::integer into v_pontos
    from public.receipt_items i where i.receipt_id = p_id;
  if v_pontos = 0 then
    raise exception 'correction_zero' using errcode = '22023';
  end if;
  return v_pontos;
end
$$;

-- Único ponto de crédito de cupom (livro-razão + aviso + auditoria). A dupla aprovação entra depois, como um estado
-- antes deste (second_reviewed_by já existe). Quem chama já travou o perfil e o cupom.
create function private.aprovar_cupom(p_actor uuid, p_id bigint, p_pontos integer, p_corrigido boolean, p_pagina text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_r public.receipts;
begin
  update public.receipts r
     set status = 'aprovado', pontos_aprovados = p_pontos, corrigido = p_corrigido,
         reviewed_by = p_actor, reviewed_at = now(),
         claimed_by = null, claimed_at = null, claimed_until = null,
         pagina_resultado = coalesce(p_pagina, r.pagina_resultado),
         pagina_por = case when p_pagina is null then r.pagina_por else p_actor end,
         pagina_em = case when p_pagina is null then r.pagina_em else now() end
   where r.id = p_id
  returning * into v_r;

  if p_pontos > 0 then
    insert into public.points_ledger (user_id, tipo, valor, receipt_id, created_by)
    values (v_r.user_id, 'credito_cupom', p_pontos, p_id, p_actor);
  end if;

  if p_corrigido then
    perform private.notify(v_r.user_id, 'cupom_aprovado', '+' || p_pontos || ' pontos confirmados',
                           'Cupom C-' || p_id || ' validado com correção: ' || p_pontos || ' de '
                           || v_r.pontos_declarados || ' pontos.');
  else
    perform private.notify(v_r.user_id, 'cupom_aprovado', '+' || p_pontos || ' pontos confirmados',
                           'Cupom C-' || p_id || ' validado. Seus selos já estão na cartela!');
  end if;
  perform private.audit(p_actor, 'cupom_aprovado', 'receipts', p_id::text,
                        jsonb_build_object('pontos', p_pontos, 'risco', v_r.risk_score, 'pagina', p_pagina,
                                           'corrigido', p_corrigido));
end
$$;

-- =====================================================================================================================
-- 6. Fila (M1, M2, M3): contagem, próximo cupom e abrir por protocolo
-- =====================================================================================================================
drop function public.claim_next_receipt();
drop function public.claim_receipt(bigint);
drop function public.release_receipt(bigint);
drop function public.review_receipt(bigint, text, integer);
drop function private.receipt_for_review(bigint);

-- Sem a leitura antiga, nada mais lê nem grava a situação na SEFAZ (D30; expandir na cupom_v2, contrair aqui).
alter table public.receipts drop column sefaz_situacao;

-- Fila cega: só agregados, sem dado pessoal nem ids.
create function public.moderation_queue_stats(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.papel(p_user_id, p_session_id, 'auditor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (select jsonb_build_object(
                   'total', count(*),
                   'mais_antigo_em', min(r.created_at),
                   'por_sinal', (select coalesce(jsonb_agg(jsonb_build_object('sinal', s.sinal, 'quantidade', s.n)
                                                           order by s.sinal), '[]'::jsonb)
                                   from (select x.sinal, count(*) as n
                                           from public.receipts q cross join lateral unnest(q.sinais) as x (sinal)
                                          where q.status = 'em_analise'
                                          group by x.sinal) s))
            from public.receipts r
           where r.status = 'em_analise');
end
$$;

-- "Próximo cupom": os 10 primeiros elegíveis (maior risco, depois o mais antigo) lidos sem trava, embaralhados por
-- gen_random_uuid() e reservado o 1º que travar (skip locked). Cupom próprio ou de conta ligada é pulado em silêncio;
-- o filtro por sinal vale antes do sorteio. O sorteio decide só a ordem do trabalho, nunca prêmio.
create function public.claim_next_receipt(p_user_id uuid, p_session_id uuid, p_sinal text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_k  integer := (private.setting('mod_sorteio_k') #>> '{}')::integer;
  v_id bigint;
  c    record;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_sinal is not null and not (p_sinal = any (private.sinais_da_fila())) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if exists (select 1 from public.receipts r
              where r.claimed_by = p_user_id and r.status = 'em_analise' and r.claimed_until > now()) then
    raise exception 'claim_active';
  end if;
  if private.decisoes_na_hora(p_user_id) >= (private.setting('mod_decisoes_hora') #>> '{}')::integer then
    raise exception 'decision_cap';
  end if;

  for c in
    select k.id
      from (select r.id
              from public.receipts r
             where r.status = 'em_analise'
               and (r.claimed_until is null or r.claimed_until <= now())
               and (r.disponivel_em is null or r.disponivel_em <= now())
               and (p_sinal is null or r.sinais @> array[p_sinal])
               and private.conta_ligada(p_user_id, r.user_id) is null
             order by r.risk_score desc, r.created_at, r.id
             limit v_k) k
     order by gen_random_uuid()
  loop
    select r.id into v_id
      from public.receipts r
     where r.id = c.id and r.status = 'em_analise'
       and (r.claimed_until is null or r.claimed_until <= now())
       and (r.disponivel_em is null or r.disponivel_em <= now())
       for update skip locked;
    exit when v_id is not null;
  end loop;
  if v_id is null then
    raise exception 'queue_empty';
  end if;

  update public.receipts r
     set claimed_by = p_user_id, claimed_at = now(),
         claimed_until = now() + make_interval(mins => (private.setting('mod_reserva_min') #>> '{}')::integer)
   where r.id = v_id;
  return private.reserva_resposta(v_id);
end
$$;

-- Abrir por protocolo: qualquer auditor, com motivo de 10 a 200 caracteres (guardado em receipt_opens, fora da
-- auditoria). Conta própria ou ligada → recusa devolvida e registrada.
create function public.claim_receipt(p_user_id uuid, p_session_id uuid, p_id bigint, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_motivo text := btrim(p_motivo);
  v_r      public.receipts;
  v_conf   jsonb;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_motivo is null or char_length(v_motivo) not between 10 and 200 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  if exists (select 1 from public.receipts r
              where r.claimed_by = p_user_id and r.status = 'em_analise' and r.claimed_until > now() and r.id <> p_id) then
    raise exception 'claim_active';
  end if;

  select * into v_r from public.receipts r where r.id = p_id for update;
  if not found then
    raise exception 'receipt_not_found' using errcode = 'P0002';
  end if;
  if v_r.status <> 'em_analise' then
    raise exception 'receipt_not_pending';
  end if;
  if v_r.claimed_by is distinct from p_user_id and v_r.claimed_until > now() then
    raise exception 'receipt_claimed';
  end if;
  v_conf := private.barrar_conflito(p_user_id, p_id, v_r.user_id, 'abrir');
  if v_conf is not null then
    return v_conf;
  end if;

  insert into private.receipt_opens (receipt_id, staff_id, motivo) values (p_id, p_user_id, v_motivo);
  -- Reabrir o próprio cupom reservado estende o prazo sem mudar o início (a foto vista continua valendo).
  update public.receipts r
     set claimed_by = p_user_id,
         claimed_at = case when r.claimed_by = p_user_id and r.claimed_until > now() then r.claimed_at else now() end,
         claimed_until = now() + make_interval(mins => (private.setting('mod_reserva_min') #>> '{}')::integer)
   where r.id = p_id;
  perform private.audit(p_user_id, 'cupom_aberto_por_protocolo', 'receipts', p_id::text, '{}'::jsonb);
  return private.reserva_resposta(p_id);
end
$$;

-- =====================================================================================================================
-- 7. Leituras do auditor com o cupom reservado (M4 a M8, M11, M16)
-- =====================================================================================================================
-- `moderacao ver`: o cupom para análise. O CPF vai cifrado só ao serviço (que decifra, mascara e descarta). Nunca:
-- caminho da foto, URL do QR, e-mail, celular, endereço, aparelho, IP nem a situação na SEFAZ.
create function public.receipt_for_review(p_user_id uuid, p_session_id uuid, p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r    public.receipts;
  v_conf jsonb;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_r := private.cupom_reservado(p_user_id, p_id);
  v_conf := private.barrar_conflito(p_user_id, p_id, v_r.user_id, 'ver');
  if v_conf is not null then
    return v_conf;
  end if;

  return (
    select jsonb_build_object(
      'ok', true,
      'id', v_r.id,
      'protocolo', 'C-' || v_r.id,
      'status', v_r.status,
      'enviado_em', v_r.created_at,
      'emissao', substr(v_r.emitido_aamm, 3, 2) || '/20' || substr(v_r.emitido_aamm, 1, 2),
      'chave', v_r.access_key,
      'reenvio_de', v_r.reenvio_de,
      'participante', jsonb_build_object(
        -- O id é o AAD da cifra do CPF (`profiles.cpf_enc:<id>`): só o serviço o usa, para decifrar e mascarar.
        'id', p.id,
        'nome', p.nome,
        'cpf_enc', p.cpf_enc,
        'uf', p.uf,
        'situacao', p.status,
        'conta_dias', (now()::date - p.created_at::date),
        'email_confirmado_dias', (now()::date - u.email_confirmed_at::date),
        'cupons_aprovados', (select count(*) from public.receipts q where q.user_id = p.id and q.status = 'aprovado')),
      'loja', (select jsonb_build_object('cnpj', v_r.cnpj, 'uf', v_r.uf, 'nome', l.v -> 'loja', 'cidade', l.v -> 'cidade')
                 from (select private.nome_loja(v_r.cnpj) as v) l),
      'risco', v_r.risk_score,
      'sinais', v_r.signals,
      'pontos_declarados', v_r.pontos_declarados,
      'itens', (select coalesce(jsonb_agg(jsonb_build_object(
                         'sku', i.sku, 'nome', pr.nome, 'embalagem', pr.embalagem, 'qtd', i.qtd,
                         'qtd_aprovada', i.qtd_aprovada, 'pontos_unit', i.pontos_unit, 'pontos', i.pontos,
                         'acima_limite', i.qtd > pr.qtd_alerta) order by i.id), '[]'::jsonb)
                  from public.receipt_items i join public.products pr on pr.sku = i.sku
                 where i.receipt_id = v_r.id),
      'teto', (select case when sum(i.pontos) > v_r.pontos_declarados
                           then jsonb_build_object('de', sum(i.pontos), 'para', v_r.pontos_declarados) end
                 from public.receipt_items i where i.receipt_id = v_r.id),
      -- foto_id = id do upload (S-03); o caminho fica só com o servidor, que assina por 60 s (receipt_photo_view).
      'fotos', (select coalesce(jsonb_agg(jsonb_build_object('foto_id', up.id, 'ordem', f.ordem) order by f.ordem), '[]'::jsonb)
                  from private.receipt_photos f join private.uploads_emitidos up on up.photo_id = f.id
                 where f.receipt_id = v_r.id),
      'pagina', jsonb_build_object(
        'obrigatoria', v_r.pagina_obrigatoria,
        'motivos', to_jsonb(v_r.pagina_motivos),
        'url', (select c.url from private.consulta_uf c where c.uf = v_r.uf),
        'resultado', v_r.pagina_resultado),
      'reservado_ate', v_r.claimed_until)
      from public.profiles p
      join auth.users u on u.id = p.id
     where p.id = v_r.user_id);
end
$$;

-- `moderacao foto`: caminho da foto só para o servidor assinar por 60 s; cada emissão fica em photo_views.
create function public.receipt_photo_view(p_user_id uuid, p_session_id uuid, p_id bigint, p_foto_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r     public.receipts;
  v_conf  jsonb;
  v_foto  bigint;
  v_path  text;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_r := private.cupom_reservado(p_user_id, p_id);
  v_conf := private.barrar_conflito(p_user_id, p_id, v_r.user_id, 'foto');
  if v_conf is not null then
    return v_conf;
  end if;
  select f.id, f.path into v_foto, v_path
    from private.uploads_emitidos up join private.receipt_photos f on f.id = up.photo_id
   where up.id = p_foto_id and f.receipt_id = p_id;
  if v_foto is null then
    raise exception 'photo_not_found' using errcode = 'P0002';
  end if;
  insert into private.photo_views (receipt_id, photo_id, staff_id) values (p_id, v_foto, p_user_id);
  return jsonb_build_object('ok', true, 'bucket', 'cupons', 'path', v_path);
end
$$;

-- `moderacao ficha` (S7, M16): só com o cupom reservado pelo auditor (a gestão não abre); cada abertura vai para a
-- auditoria. Cupons do participante por keyset de id (o cursor é o menor id da página) e contas ligadas a ele (um
-- salto: mesmo aparelho ou mesmo endereço de entrega). Nomes completos e o id do participante (AAD do CPF) só para o
-- serviço, que abrevia e mascara; nunca CPF das contas ligadas.
create function public.participant_sheet_for_review(p_user_id uuid, p_session_id uuid, p_id bigint, p_antes_de bigint,
                                                    p_limite integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limite  integer := least(greatest(coalesce(p_limite, 20), 1), 200);
  v_r       public.receipts;
  v_conf    jsonb;
  v_cupons  jsonb;
  v_total   integer;
  v_ultimo  bigint;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_r := private.cupom_reservado(p_user_id, p_id);
  v_conf := private.barrar_conflito(p_user_id, p_id, v_r.user_id, 'ficha');
  if v_conf is not null then
    return v_conf;
  end if;
  perform private.audit(p_user_id, 'ficha_aberta', 'receipts', p_id::text, '{}'::jsonb);

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'protocolo', 'C-' || x.id, 'enviado_em', x.created_at, 'status', x.status,
           'pontos', case x.status when 'aprovado' then x.pontos_aprovados when 'em_analise' then x.pontos_declarados
                                   else 0 end,
           'risco', x.risk_score, 'sinais', to_jsonb(x.sinais))
           order by x.id desc), '[]'::jsonb),
         count(*), min(x.id)
    into v_cupons, v_total, v_ultimo
    from (select q.id, q.created_at, q.status, q.pontos_aprovados, q.pontos_declarados, q.risk_score, q.sinais
            from public.receipts q
           where q.user_id = v_r.user_id
             and (p_antes_de is null or q.id < p_antes_de)
           order by q.id desc
           limit v_limite) x;

  return (
    select jsonb_build_object(
      'ok', true,
      'participante', jsonb_build_object(
        'id', p.id, 'nome', p.nome, 'cpf_enc', p.cpf_enc, 'situacao', p.status,
        'conta_dias', (now()::date - p.created_at::date),
        'cupons_aprovados', (select count(*) from public.receipts q where q.user_id = p.id and q.status = 'aprovado')),
      'cupons', v_cupons,
      'proximo_antes_de', case when v_total = v_limite then v_ultimo end,
      'contas_ligadas', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'nome', lp.nome, 'ligacao', l.ligacao, 'situacao', lp.status,
                 'cupons_aprovados', (select count(*) from public.receipts q where q.user_id = lp.id and q.status = 'aprovado'))
                 order by l.user_id), '[]'::jsonb)
          from (select y.user_id, min(y.ligacao) as ligacao
                  from (select d2.user_id, 'aparelho'::text as ligacao
                          from private.devices d1
                          join private.devices d2 on d2.device_hash = d1.device_hash and d2.user_id <> d1.user_id
                         where d1.user_id = v_r.user_id
                        union
                        select e2.user_id, 'endereco'::text
                          from public.redemptions e1
                          join public.redemptions e2 on e2.endereco_hash = e1.endereco_hash and e2.user_id <> e1.user_id
                         where e1.user_id = v_r.user_id and e1.endereco_hash is not null) y
                 group by y.user_id
                 order by y.user_id
                 limit 20) l
          join public.profiles lp on lp.id = l.user_id))
      from public.profiles p
     where p.id = v_r.user_id);
end
$$;

-- `moderacao motivos`: com sinaliza_conta (fora do GRANT do participante).
create function public.rejection_reasons_staff(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.papel(p_user_id, p_session_id, 'auditor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'texto', m.texto, 'permite_reenvio', m.permite_reenvio,
                                                       'sinaliza_conta', m.sinaliza_conta) order by m.ordem, m.id), '[]'::jsonb)
            from public.rejection_reasons m where m.ativo);
end
$$;

-- =====================================================================================================================
-- 8. Decisão (M9 a M12)
-- =====================================================================================================================
-- Aprovar, corrigir (só para menos) ou reprovar, na ordem das regras da S-06. Página oficial: `confere` ou
-- `diverge` (`nao_consegui` só com liberar). Aprovar e corrigir exigem `confere` quando a página é obrigatória, e
-- `diverge` sempre impede (page_pending).
create function public.review_receipt(p_user_id uuid, p_session_id uuid, p_id bigint, p_decisao text,
                                      p_reason_id integer default null, p_itens jsonb default null,
                                      p_pagina text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_motivo   public.rejection_reasons;
  v_dono     uuid;
  v_situacao text;
  v_r        public.receipts;
  v_conf     jsonb;
  v_decisoes integer;
  v_teto     integer := (private.setting('mod_decisoes_hora') #>> '{}')::integer;
  v_pontos   integer;
  v_reenvio  boolean;
begin
  -- 1. Papel (a gestão não audita) e entrada.
  if not private.papel(p_user_id, p_session_id, 'auditor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_decisao is null or p_decisao not in ('aprovar', 'corrigir', 'reprovar')
     or (p_pagina is not null and p_pagina not in ('confere', 'diverge')) then
    raise exception 'invalid_decision' using errcode = '22023';
  end if;
  if p_decisao = 'reprovar' then
    select * into v_motivo from public.rejection_reasons m where m.id = p_reason_id and m.ativo;
    if not found then
      raise exception 'reason_required' using errcode = '22023';
    end if;
  end if;

  -- 2. Travas (BD-04): perfil do dono (for update quando a decisão sinaliza a conta) → cupom.
  select r.user_id into v_dono from public.receipts r where r.id = p_id;
  if v_dono is null then
    raise exception 'receipt_not_found' using errcode = 'P0002';
  end if;
  if coalesce(v_motivo.sinaliza_conta, false) then
    select p.status into v_situacao from public.profiles p where p.id = v_dono for update;
  else
    select p.status into v_situacao from public.profiles p where p.id = v_dono for share;
  end if;
  select * into v_r from public.receipts r where r.id = p_id for update;

  -- 3. Estado e reserva.
  if v_r.status <> 'em_analise' then
    raise exception 'receipt_not_pending';
  end if;
  if v_r.claimed_by is distinct from p_user_id or v_r.claimed_until is null or v_r.claimed_until <= now() then
    raise exception 'receipt_not_claimed';
  end if;

  -- 4. Conflito de interesse (devolvido e registrado).
  v_conf := private.barrar_conflito(p_user_id, p_id, v_dono, 'decidir');
  if v_conf is not null then
    return v_conf;
  end if;

  -- 5. Teto de decisões na última hora (devolvido e registrado; o alerta sai uma vez por hora).
  v_decisoes := private.decisoes_na_hora(p_user_id);
  if v_decisoes >= v_teto then
    if private.contar('alerta_teto:' || p_user_id::text, 1, interval '1 hour') then
      perform private.alertar_gestao(p_user_id, 'teto_decisoes_atingido', 'receipts', p_id::text,
                                     jsonb_build_object('decisoes', v_decisoes, 'teto', v_teto));
    else
      perform private.audit(p_user_id, 'teto_decisoes_atingido', 'receipts', p_id::text,
                            jsonb_build_object('decisoes', v_decisoes, 'teto', v_teto));
    end if;
    return jsonb_build_object('ok', false, 'motivo', 'decision_cap');
  end if;

  -- 6. Foto vista pelo auditor desde o início da reserva.
  if not exists (select 1 from private.photo_views v
                  where v.receipt_id = p_id and v.staff_id = p_user_id and v.at >= v_r.claimed_at) then
    raise exception 'photo_not_viewed';
  end if;

  -- 7 e 8. Aprovar e corrigir.
  if p_decisao in ('aprovar', 'corrigir') then
    if v_situacao is distinct from 'ativo' then
      raise exception 'owner_restricted' using errcode = '42501';
    end if;
    if private.conta_impedida(v_dono) then
      raise exception 'owner_impeded' using errcode = '42501';
    end if;
    if p_pagina = 'diverge' or (v_r.pagina_obrigatoria and p_pagina is distinct from 'confere') then
      raise exception 'page_pending';
    end if;
    v_pontos := case when p_decisao = 'aprovar' then v_r.pontos_declarados
                     else private.corrigir_itens(p_id, p_itens, v_r.pontos_declarados) end;
    perform private.aprovar_cupom(p_user_id, p_id, v_pontos, p_decisao = 'corrigir', p_pagina);
    return jsonb_build_object('ok', true, 'id', p_id, 'status', 'aprovado', 'pontos_creditados', v_pontos,
                              'corrigido', p_decisao = 'corrigir');
  end if;

  -- 9. Reprovar. Só "Foto ilegível" libera a chave, e nunca num reenvio (S-04).
  v_reenvio := v_motivo.permite_reenvio and v_r.reenvio_de is null;
  update public.receipts r
     set status = 'reprovado', rejection_reason_id = v_motivo.id, reviewed_by = p_user_id, reviewed_at = now(),
         bloqueia_chave = not v_reenvio,
         claimed_by = null, claimed_at = null, claimed_until = null,
         pagina_resultado = coalesce(p_pagina, r.pagina_resultado),
         pagina_por = case when p_pagina is null then r.pagina_por else p_user_id end,
         pagina_em = case when p_pagina is null then r.pagina_em else now() end
   where r.id = p_id;
  if v_motivo.sinaliza_conta then
    perform private.sinalizar_conta(v_dono);
  end if;
  -- O aviso nunca cita a sinalização (§4.4).
  perform private.notify(v_dono, 'cupom_reprovado', 'Cupom reprovado', v_motivo.texto);
  perform private.audit(p_user_id, 'cupom_reprovado', 'receipts', p_id::text,
                        jsonb_build_object('motivo', v_motivo.id, 'risco', v_r.risk_score, 'pagina', p_pagina,
                                           'sinaliza_conta', v_motivo.sinaliza_conta));
  return jsonb_build_object('ok', true, 'id', p_id, 'status', 'reprovado', 'permite_reenvio', v_reenvio);
end
$$;

-- Liberar: devolve à fila na hora; com `nao_consegui` (página oficial fora do ar, NFC-e em contingência que ainda não
-- aparece), grava o resultado e tira o cupom da fila por 60 min.
create function public.release_receipt(p_user_id uuid, p_session_id uuid, p_id bigint, p_pagina text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_r      public.receipts;
  v_ate    timestamptz;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_pagina is not null and p_pagina <> 'nao_consegui' then
    raise exception 'invalid_decision' using errcode = '22023';
  end if;
  select * into v_r from public.receipts r where r.id = p_id for update;
  if not found then
    raise exception 'receipt_not_found' using errcode = 'P0002';
  end if;
  if v_r.status <> 'em_analise' then
    raise exception 'receipt_not_pending';
  end if;
  if v_r.claimed_by is distinct from p_user_id or v_r.claimed_until is null or v_r.claimed_until <= now() then
    raise exception 'receipt_not_claimed';
  end if;

  if p_pagina = 'nao_consegui' then
    v_ate := now() + make_interval(mins => (private.setting('mod_adiamento_min') #>> '{}')::integer);
  end if;
  update public.receipts r
     set claimed_by = null, claimed_at = null, claimed_until = null,
         disponivel_em = v_ate,
         pagina_resultado = coalesce(p_pagina, r.pagina_resultado),
         pagina_por = case when p_pagina is null then r.pagina_por else p_user_id end,
         pagina_em = case when p_pagina is null then r.pagina_em else now() end
   where r.id = p_id;
  perform private.audit(p_user_id, 'cupom_liberado', 'receipts', p_id::text,
                        jsonb_build_object('pagina', p_pagina, 'adiado', v_ate is not null));
  return jsonb_build_object('ok', true, 'id', p_id, 'status', 'em_analise', 'disponivel_em', v_ate);
end
$$;

-- =====================================================================================================================
-- 9. Quem executa: só o servidor (as assinaturas antigas saíram com DROP acima)
-- =====================================================================================================================
alter function public.receipt_for_review(uuid, uuid, bigint) owner to postgres;

revoke execute on function
  public.moderation_queue_stats(uuid, uuid),
  public.claim_next_receipt(uuid, uuid, text),
  public.claim_receipt(uuid, uuid, bigint, text),
  public.receipt_for_review(uuid, uuid, bigint),
  public.receipt_photo_view(uuid, uuid, bigint, uuid),
  public.participant_sheet_for_review(uuid, uuid, bigint, bigint, integer),
  public.rejection_reasons_staff(uuid, uuid),
  public.review_receipt(uuid, uuid, bigint, text, integer, jsonb, text),
  public.release_receipt(uuid, uuid, bigint, text)
  from public, anon, authenticated;

grant execute on function
  public.moderation_queue_stats(uuid, uuid),
  public.claim_next_receipt(uuid, uuid, text),
  public.claim_receipt(uuid, uuid, bigint, text),
  public.receipt_for_review(uuid, uuid, bigint),
  public.receipt_photo_view(uuid, uuid, bigint, uuid),
  public.participant_sheet_for_review(uuid, uuid, bigint, bigint, integer),
  public.rejection_reasons_staff(uuid, uuid),
  public.review_receipt(uuid, uuid, bigint, text, integer, jsonb, text),
  public.release_receipt(uuid, uuid, bigint, text)
  to service_role;
