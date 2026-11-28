-- planilha_de_participantes (S-24, P-349 e P-350, 28/11/2026; decisões do responsável de 27/11, combinadas com a Baly):
-- a equipe de auditoria e o SAC não tinham onde ver um cupom já decidido nem os cupons de uma pessoa (a abertura por
-- protocolo da moderação só serve ao cupom em análise e o reserva); desde a `recusa_unica` (10/11) ninguém sabia depois
-- por que um cupom foi recusado; e o recusado por engano só voltava ao participante para corrigir (S-14). Agora:
--
--   1. a planilha de participantes (auditor, auditor administrador e gestão; logística e leitura, não): os não
--      anonimizados, até 50 por vez, em ordem alfabética sem acento nem maiúsculas (`private.nome_chave`), com a busca
--      por trecho do nome (`pg_trgm`) e o número de cupons (`participants_list`); a pessoa e os cupons dela
--      (`participant_for_staff`); o cupom em qualquer situação, sem reserva nem decisão, com o histórico
--      (`receipt_for_staff`) e a foto (`receipt_photo_path_for_staff` e `receipt_photo_view_for_staff`). Cada abertura
--      de pessoa e de cupom vai para a auditoria; o conflito de interesse vale como na moderação;
--   2. o motivo interno da recusa (`receipts.motivo_interno`), fora do GRANT de coluna do participante: ele continua
--      vendo só o motivo genérico, que o CHECK do recusado exige (uma linha nova em `rejection_reasons` vazaria pela
--      API e mudaria o reenvio). `reject_receipt` confere o motivo e chama a `review_receipt` (todas as conferências da
--      moderação) na mesma transação; "Suspeita de fraude" não sinaliza a conta;
--   3. a reavaliação pela gestão (`reapprove_receipt`): o recusado vira aprovado (ou corrigido, só para menos), com as
--      proteções da moderação e o mesmo crédito (`private.aprovar_cupom`: teto, faixas, aviso e auditoria), e a recusa
--      desfeita e a justificativa guardadas fora da auditoria (`private.receipt_reavaliacoes`, uma por cupom).
--
-- Funções novas, D34: `security definer`, `search_path = ''`, executáveis só por `service_role`, com a sessão conferida
-- no banco (`private.papel`); as auxiliares de private, ninguém de fora. As funções que já existem e só ganham um
-- trecho são alteradas pela troca do texto da definição vigente, conferindo que o trecho aparece uma vez só (como a
-- cupom_do_participante). Travas (BD-04): trava consultiva das faixas (compartilhada) → perfil → cupom.
set lock_timeout = '5s';

-- =====================================================================================================================
-- 1. A busca pelo nome
-- =====================================================================================================================
create extension if not exists pg_trgm with schema extensions;

-- A chave do nome, para a ordem, o cursor e a busca: minúsculas e sem acento. Por `translate` (a extensão `unaccent`
-- não é imutável e não entra em índice); as maiúsculas acentuadas vão direto para a minúscula sem acento, porque o
-- `lower` de alguns locales só muda o ASCII.
create function private.nome_chave(p_nome text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(translate(p_nome, 'ÁÀÂÃÄÅáàâãäåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñÝýÿ',
                                 'aaaaaaaaaaaaeeeeeeeeiiiiiiiioooooooooouuuuuuuuccnnyyy'));
$$;
comment on function private.nome_chave(text) is
  'S-24: o nome em minúsculas e sem acento (translate), para a ordem, o cursor e a busca da planilha de participantes.';

-- A ordem e o cursor da planilha (nome_chave, id) e a busca por trecho (trigramas), só dos não anonimizados (a
-- anonimização apaga o nome, e a planilha não os mostra).
create index profiles_nome_chave_idx on public.profiles (private.nome_chave(nome), id) where anonimizado_em is null;
create index profiles_nome_trgm_idx on public.profiles using gin (private.nome_chave(nome) extensions.gin_trgm_ops)
  where anonimizado_em is null;

-- =====================================================================================================================
-- 2. O motivo interno da recusa
-- =====================================================================================================================
-- Coluna nova sem valor padrão: só metadado, sem regravar a tabela. O GRANT de `receipts` ao `authenticated` é por
-- coluna, então ela nasce fora do alcance do participante (o pgTAP 000 trava a lista).
alter table public.receipts add column motivo_interno text;
comment on column public.receipts.motivo_interno is
  'Motivo interno da recusa (S-24), só da equipe: itens, foto, periodo, fraude, produto ou outro. Fora do GRANT do '
  'participante, que vê só o motivo genérico (rejection_reason_id). Só no recusado: a devolução (S-14) e a reavaliação '
  'o apagam (o de antes fica na auditoria e em private.receipt_reavaliacoes).';
-- `not valid` + `validate`: a validação não segura `receipts` em ACCESS EXCLUSIVE (a coluna nasce nula).
alter table public.receipts
  add constraint receipts_motivo_interno_valido
    check (motivo_interno in ('itens', 'foto', 'periodo', 'fraude', 'produto', 'outro')) not valid,
  add constraint receipts_motivo_interno_so_recusado
    check (motivo_interno is null or status = 'reprovado') not valid;
alter table public.receipts validate constraint receipts_motivo_interno_valido;
alter table public.receipts validate constraint receipts_motivo_interno_so_recusado;

-- O texto do motivo interno, como a equipe o vê (nulo para código desconhecido).
create function private.texto_do_motivo_interno(p_codigo text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_codigo
           when 'itens'   then 'Itens não conferem com o cupom'
           when 'foto'    then 'Foto ilegível ou cortada'
           when 'periodo' then 'Cupom fora do período'
           when 'fraude'  then 'Suspeita de fraude'
           when 'produto' then 'Produto não participante'
           when 'outro'   then 'Outro'
         end;
$$;

-- O motivo interno nas leituras da equipe: {codigo, texto}, ou nulo.
create function private.motivo_interno_json(p_codigo text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when p_codigo is not null
              then jsonb_build_object('codigo', p_codigo, 'texto', private.texto_do_motivo_interno(p_codigo)) end;
$$;

-- Quem é a pessoa da equipe nas leituras da planilha: {nome, papel}, ou nulo (quem não é da equipe).
create function private.pessoa_da_equipe(p_uid uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('nome', r.nome, 'papel', r.papel) from public.admin_roles r where r.user_id = p_uid;
$$;

-- =====================================================================================================================
-- 3. A reavaliação: a recusa desfeita e a justificativa (só inserção, fora da API)
-- =====================================================================================================================
create table private.receipt_reavaliacoes (
  receipt_id           bigint primary key references public.receipts (id),
  decisao              text not null check (decisao in ('aprovar', 'corrigir')),
  -- Texto livre da gestão (a tela avisa: sem dado pessoal). Fica aqui, fora da auditoria (como o da S-14).
  justificativa        text not null check (char_length(justificativa) between 10 and 200),
  -- Sem chave estrangeira, como na auditoria: o registro não muda se a pessoa da equipe sair.
  reavaliado_por       uuid not null,
  reavaliado_em        timestamptz not null default now(),
  -- A recusa desfeita: quem e quando recusou, o motivo que o participante via e o interno.
  recusado_por         uuid,
  recusado_em          timestamptz not null,
  motivo_antes         smallint not null,
  motivo_interno_antes text check (motivo_interno_antes in ('itens', 'foto', 'periodo', 'fraude', 'produto', 'outro')),
  pontos_aprovados     integer not null check (pontos_aprovados >= 0)
);
comment on table private.receipt_reavaliacoes is
  'Cupom recusado que a gestão aprovou na planilha de participantes (S-24): uma linha por cupom, com a decisão, a '
  'justificativa, quem reavaliou e a recusa desfeita (quem, quando e os motivos). Só inserção; sem acesso pela API.';
create trigger receipt_reavaliacoes_no_update_delete
  before update or delete on private.receipt_reavaliacoes
  for each row execute function private.forbid_change();
create trigger receipt_reavaliacoes_no_truncate
  before truncate on private.receipt_reavaliacoes
  for each statement execute function private.forbid_change();
alter table private.receipt_reavaliacoes enable row level security;

-- =====================================================================================================================
-- 4. A tela, as chaves da auditoria e a devolução (trechos das funções vigentes)
-- =====================================================================================================================
-- Troca um trecho da definição vigente de uma função, conferindo que ele aparece exatamente uma vez. Só desta migração.
create function private.s24_trocar(p_funcao regprocedure, p_de text, p_para text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_def text := pg_get_functiondef(p_funcao);
  v_n   integer := (char_length(v_def) - char_length(replace(v_def, p_de, ''))) / char_length(p_de);
begin
  if v_n <> 1 then
    raise exception 'planilha_de_participantes: % tem % ocorrência(s) do trecho (esperada 1): %', p_funcao, v_n,
      left(p_de, 80);
  end if;
  execute replace(v_def, p_de, p_para);
end
$$;

-- A tela Participantes, logo depois da Moderação, para o auditor (e o administrador, que é auditor) e a gestão. Não é a
-- primeira de ninguém (a primeira é a de entrada depois do TOTP). O núcleo precisa conhecê-la antes (TELAS).
select private.s24_trocar('private.telas_do_papel(text)'::regprocedure,
  $t$when 'auditor'   then array['moderacao', 'conferencia', 'resumo', 'estoque', 'catalogo']$t$,
  $t$when 'auditor'   then array['moderacao', 'participantes', 'conferencia', 'resumo', 'estoque', 'catalogo']$t$);
select private.s24_trocar('private.telas_do_papel(text)'::regprocedure,
  $t$array['dashboard', 'resumo', 'moderacao', 'conferencia', 'resgates', 'estoque', 'catalogo',$t$,
  $t$array['dashboard', 'resumo', 'moderacao', 'participantes', 'conferencia', 'resgates', 'estoque', 'catalogo',$t$);

-- As chaves que a Auditoria mostra das ações novas (a abertura da pessoa só diz a página: perfil não tem alvo).
select private.s24_trocar('private.audit_chaves(text)'::regprocedure,
  $t$    else array[]::text[]$t$,
  $t$    when 'cupom_motivo_interno'       then array['motivo']
    when 'cupom_consultado'           then array['status']
    when 'participante_consultado'    then array['pagina']
    when 'cupom_reavaliado'           then array['decisao', 'pontos', 'creditados', 'motivo_interno_antes', 'pagina']
    else array[]::text[]$t$);

-- A devolução do recusado (S-14) tira a decisão inteira: o motivo interno sai junto com o genérico (fica na auditoria,
-- `cupom_motivo_interno`), e o CHECK `receipts_motivo_interno_so_recusado` vale.
select private.s24_trocar('private.devolver(uuid, public.receipts, text, text)'::regprocedure,
  $t$set status = 'devolvido', rejection_reason_id = null,$t$,
  $t$set status = 'devolvido', rejection_reason_id = null, motivo_interno = null,$t$);

drop function private.s24_trocar(regprocedure, text, text);

-- =====================================================================================================================
-- 5. A planilha: a lista e a pessoa
-- =====================================================================================================================
-- `participantes listar`: os não anonimizados, por (nome_chave, id), até 50 por vez, com a busca por trecho do nome
-- (3 a 60 caracteres depois de aparar; `\`, `%` e `_` como texto). Cada linha traz o `cpf_enc` só para o serviço, que
-- mascara e descarta. O número de cupons é contado só para a página. Página cheia com mais gente depois: `proximo` é a
-- chave e o id da última linha (o serviço o embala; ele carrega o nome, então nunca vai para a URL).
create function public.participants_list(p_actor uuid, p_session_id uuid, p_busca text, p_cursor_chave text,
                                         p_cursor_id uuid, p_limite integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 50), 1), 50);
  v_termo  text := btrim(p_busca);
  v_padrao text;
  v_itens  jsonb;
  v_n      integer;
  v_ultimo jsonb;
begin
  if not private.papel(p_actor, p_session_id, 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if (p_cursor_chave is null) <> (p_cursor_id is null) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if p_busca is not null then
    if char_length(v_termo) not between 3 and 60 then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    -- O trecho como texto: `\`, `%` e `_` escapados (o `like` escapa com `\`).
    v_padrao := '%' || replace(replace(replace(private.nome_chave(v_termo), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  -- profiles_nome_chave_idx (a ordem e o cursor) e profiles_nome_trgm_idx (o trecho); uma linha a mais diz se há
  -- próxima página. Os cupons: receipts_user_created_idx (user_id, …).
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'nome', x.nome, 'cpf_enc', x.cpf_enc, 'uf', x.uf, 'situacao', x.status,
           'cadastro_em', x.created_at,
           'cupons', (select count(*) from public.receipts r where r.user_id = x.id))
           order by x.ordem) filter (where x.ordem <= v_limite), '[]'::jsonb),
         count(*)::integer,
         (array_agg(jsonb_build_object('chave', x.chave, 'id', x.id)) filter (where x.ordem = v_limite))[1]
    into v_itens, v_n, v_ultimo
    from (select p.id, p.nome, p.cpf_enc, p.uf, p.status, p.created_at, private.nome_chave(p.nome) as chave,
                 row_number() over (order by private.nome_chave(p.nome), p.id) as ordem
            from public.profiles p
           where p.anonimizado_em is null
             and (v_padrao is null or private.nome_chave(p.nome) like v_padrao)
             and (p_cursor_id is null or (private.nome_chave(p.nome), p.id) > (p_cursor_chave, p_cursor_id))
           order by private.nome_chave(p.nome), p.id
           limit v_limite + 1) x;

  return jsonb_build_object('ok', true, 'itens', v_itens, 'proximo', case when v_n > v_limite then v_ultimo end);
end
$$;

-- Conflito de interesse ao abrir a pessoa (como `private.barrar_conflito` do cupom, que exige um cupom): a conta
-- ligada a quem consulta (mesmo CPF, aparelho, endereço a um salto) não abre; vira alerta à gestão, com a etapa e a
-- ligação (a pessoa da equipe não vê qual foi). Sem conflito: nulo.
create function private.barrar_conflito_pessoa(p_staff uuid, p_user uuid)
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
  perform private.alertar_gestao(p_staff, 'conflito_interesse_barrado', 'profiles', p_user::text,
                                 jsonb_build_object('etapa', 'pessoa', 'ligacao', v_ligacao));
  return jsonb_build_object('ok', false, 'motivo', 'conflict_of_interest');
end
$$;

-- `participantes ver`: o cabeçalho da pessoa (como na lista, com o total de cupons) e os cupons dela, do mais novo, até
-- 50 por vez (cursor: `proximo` {em, id}). O anonimizado responde como o inexistente; a conta ligada a quem consulta,
-- como no cupom (conflito de interesse). **Toda** chamada vai para a auditoria (o cursor vem do cliente e não tem
-- assinatura: um cursor forjado traria a primeira página), com a página e sem alvo legível (o perfil não aparece na
-- Auditoria, de propósito).
create function public.participant_for_staff(p_actor uuid, p_session_id uuid, p_user_id uuid, p_cursor_em timestamptz,
                                             p_cursor_id bigint, p_limite integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 50), 1), 50);
  v_p      public.profiles;
  v_conf   jsonb;
  v_cupons jsonb;
  v_n      integer;
  v_ultimo jsonb;
begin
  if not private.papel(p_actor, p_session_id, 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if (p_cursor_em is null) <> (p_cursor_id is null) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select * into v_p from public.profiles p where p.id = p_user_id and p.anonimizado_em is null;
  if not found then
    raise exception 'participant_not_found' using errcode = 'P0002';
  end if;
  v_conf := private.barrar_conflito_pessoa(p_actor, p_user_id);
  if v_conf is not null then
    return v_conf;
  end if;
  perform private.audit(p_actor, 'participante_consultado', 'profiles', p_user_id::text,
                        jsonb_build_object('pagina',
                                           case when p_cursor_id is null then 'primeira' else 'seguinte' end));

  -- receipts_user_created_idx (user_id, created_at desc); uma linha a mais diz se há próxima página.
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'protocolo', 'C-' || x.id, 'status', x.status, 'enviado_em', x.created_at,
           'decidido_em', x.reviewed_at, 'pontos_declarados', x.pontos_declarados,
           'pontos_aprovados', x.pontos_aprovados, 'motivo_interno', private.motivo_interno_json(x.motivo_interno),
           'reavaliado', exists (select 1 from private.receipt_reavaliacoes a where a.receipt_id = x.id))
           order by x.ordem) filter (where x.ordem <= v_limite), '[]'::jsonb),
         count(*)::integer,
         (array_agg(jsonb_build_object('em', x.created_at, 'id', x.id)) filter (where x.ordem = v_limite))[1]
    into v_cupons, v_n, v_ultimo
    from (select r.id, r.status, r.created_at, r.reviewed_at, r.pontos_declarados, r.pontos_aprovados,
                 r.motivo_interno, row_number() over (order by r.created_at desc, r.id desc) as ordem
            from public.receipts r
           where r.user_id = p_user_id
             and (p_cursor_id is null or (r.created_at, r.id) < (p_cursor_em, p_cursor_id))
           order by r.created_at desc, r.id desc
           limit v_limite + 1) x;

  return jsonb_build_object(
    'ok', true,
    'participante', jsonb_build_object(
      'id', v_p.id, 'nome', v_p.nome, 'cpf_enc', v_p.cpf_enc, 'uf', v_p.uf, 'situacao', v_p.status,
      'cadastro_em', v_p.created_at,
      'cupons', (select count(*) from public.receipts r where r.user_id = v_p.id)),
    'cupons', v_cupons,
    'proximo', case when v_n > v_limite then v_ultimo end);
end
$$;

-- =====================================================================================================================
-- 6. O cupom e a foto, sem reserva
-- =====================================================================================================================
-- `participantes cupom`: o cupom em qualquer situação, sem reservar nem decidir. O conteúdo da moderação
-- (`receipt_for_review`: itens, pontos, sinais, risco, página oficial com `consulta_uf`, a correção) mais a devolução,
-- quem decidiu, o motivo que o participante vê, o motivo interno, a reavaliação, o histórico do cupom (a auditoria
-- dele, só com as chaves de `audit_chaves`, sem as próprias consultas nem os alertas à gestão) e o que a tela oferece
-- (`pode_reavaliar`, `pode_devolver` e a página exigida na reavaliação). O conflito de interesse vale como na moderação
-- ao abrir; cada abertura vai para a auditoria. Do dono anonimizado, sem fotos. Nunca: caminho da foto, e-mail,
-- celular, endereço, aparelho ou IP.
create function public.receipt_for_staff(p_actor uuid, p_session_id uuid, p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r    public.receipts;
  v_conf jsonb;
begin
  if not private.papel(p_actor, p_session_id, 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_r from public.receipts r where r.id = p_id;
  if not found then
    raise exception 'receipt_not_found' using errcode = 'P0002';
  end if;
  v_conf := private.barrar_conflito(p_actor, p_id, v_r.user_id, 'ver');
  if v_conf is not null then
    return v_conf;
  end if;
  perform private.audit(p_actor, 'cupom_consultado', 'receipts', p_id::text, jsonb_build_object('status', v_r.status));

  return (
    select jsonb_build_object(
      'ok', true,
      'id', v_r.id,
      'protocolo', 'C-' || v_r.id,
      'status', v_r.status,
      'enviado_em', v_r.created_at,
      'emissao', substr(v_r.emitido_aamm, 3, 2) || '/20' || substr(v_r.emitido_aamm, 1, 2),
      'chave', v_r.access_key,
      'modelo', private.modelo_do_documento(v_r.access_key),
      'reenvio_de', v_r.reenvio_de,
      -- O reenvio deste cupom (receipts_reenvio_unico), se houve.
      'reenviado_como', (select n.id from public.receipts n where n.reenvio_de = v_r.id),
      'participante', jsonb_build_object(
        -- O id é o AAD da cifra do CPF (`profiles.cpf_enc:<id>`): só o serviço o usa, para decifrar e mascarar.
        'id', p.id,
        'nome', p.nome,
        'cpf_enc', p.cpf_enc,
        'uf', p.uf,
        'situacao', p.status,
        'conta_dias', (now()::date - p.created_at::date),
        'email_confirmado_dias', (now()::date - u.email_confirmed_at::date),
        'cupons_aprovados', (select count(*) from public.receipts q where q.user_id = p.id and q.status = 'aprovado'),
        'anonimizado', p.anonimizado_em is not null),
      'loja', (select jsonb_build_object('cnpj', v_r.cnpj, 'uf', v_r.uf, 'nome', l.v -> 'loja', 'cidade', l.v -> 'cidade')
                 from (select private.nome_loja(v_r.cnpj) as v) l),
      'risco', v_r.risk_score,
      'sinais', v_r.signals,
      'pontos_declarados', v_r.pontos_declarados,
      'pontos_aprovados', v_r.pontos_aprovados,
      'pontos_creditados', v_r.pontos_creditados,
      'corrigido', v_r.corrigido,
      'itens', (select coalesce(jsonb_agg(jsonb_build_object(
                         'sku', i.sku, 'nome', pr.nome, 'embalagem', pr.embalagem, 'qtd', i.qtd,
                         'qtd_aprovada', i.qtd_aprovada, 'pontos_unit', i.pontos_unit, 'pontos', i.pontos,
                         'acima_limite', i.qtd > pr.qtd_alerta) order by i.id), '[]'::jsonb)
                  from public.receipt_items i join public.products pr on pr.sku = i.sku
                 where i.receipt_id = v_r.id),
      'teto', (select case when sum(i.pontos) > v_r.pontos_declarados
                           then jsonb_build_object('de', sum(i.pontos), 'para', v_r.pontos_declarados) end
                 from public.receipt_items i where i.receipt_id = v_r.id),
      -- foto_id = id do upload (S-03), só das fotos em uso; o caminho fica só com o servidor (a foto abaixo). Do dono
      -- anonimizado (exclusão pelo titular), nenhuma: a foto pode trazer o CPF impresso e ainda não é apagada (P-102).
      'fotos', case when p.anonimizado_em is not null then '[]'::jsonb
                    else (select coalesce(jsonb_agg(jsonb_build_object('foto_id', up.id, 'ordem', f.ordem)
                                                    order by f.ordem), '[]'::jsonb)
                            from private.receipt_photos f join private.uploads_emitidos up on up.photo_id = f.id
                           where f.receipt_id = v_r.id and f.ordem is not null) end,
      'pagina', jsonb_build_object(
        'obrigatoria', v_r.pagina_obrigatoria,
        'motivos', to_jsonb(v_r.pagina_motivos),
        'url', case when private.modelo_do_documento(v_r.access_key) = 'nfe'
                    then private.setting('consulta_nfe_url') #>> '{}'
                    else (select c.url from private.consulta_uf c where c.uf = v_r.uf) end,
        'resultado', v_r.pagina_resultado,
        -- A reavaliação só aprova com o "confere" de quem reavalia (`reapprove_receipt`, `page_pending`).
        'exigida_na_reavaliacao', coalesce(v_r.pagina_obrigatoria, false)
                                  or v_r.pagina_resultado is not distinct from 'diverge'),
      -- Em análise e reservado por alguém da moderação: até quando.
      'reservado_ate', case when v_r.claimed_until > now() then v_r.claimed_until end,
      -- Como na moderação: o corrigido pelo participante depois de devolvido (S-14).
      'correcao', (select jsonb_build_object(
                            'motivo', d.motivo, 'devolvido_em', d.devolvido_em, 'corrigido_em', d.corrigido_em,
                            'pontos_antes', d.pontos_antes, 'foto_nova', d.foto_nova,
                            'itens_antes', (select coalesce(jsonb_agg(jsonb_build_object(
                                                     'sku', a.item ->> 'sku', 'nome', pr.nome, 'embalagem', pr.embalagem,
                                                     'qtd', (a.item ->> 'qtd')::integer) order by a.ordem), '[]'::jsonb)
                                              from jsonb_array_elements(d.itens_antes) with ordinality as a (item, ordem)
                                              join public.products pr on pr.sku = a.item ->> 'sku'))
                     from private.receipt_returns d where d.receipt_id = v_r.id and d.corrigido_em is not null),
      -- A devolução (S-14), corrigida ou não, com quem devolveu e a justificativa da gestão (só no recusado).
      'devolucao', (select jsonb_build_object(
                             'motivo', d.motivo, 'texto', private.texto_da_devolucao(d.motivo),
                             'status_anterior', d.status_anterior, 'por', private.pessoa_da_equipe(d.devolvido_por),
                             'devolvido_em', d.devolvido_em, 'corrigido_em', d.corrigido_em,
                             'justificativa', d.justificativa)
                      from private.receipt_returns d where d.receipt_id = v_r.id),
      'decidido_por', private.pessoa_da_equipe(v_r.reviewed_by),
      'decidido_em', v_r.reviewed_at,
      -- O motivo que o participante vê (rejection_reasons.texto), só no recusado.
      'motivo_recusa', (select m.texto from public.rejection_reasons m where m.id = v_r.rejection_reason_id),
      'motivo_interno', private.motivo_interno_json(v_r.motivo_interno),
      'reavaliacao', (select jsonb_build_object(
                               'decisao', a.decisao, 'justificativa', a.justificativa,
                               'por', private.pessoa_da_equipe(a.reavaliado_por), 'em', a.reavaliado_em,
                               'recusado_por', private.pessoa_da_equipe(a.recusado_por), 'recusado_em', a.recusado_em,
                               'motivo_interno_antes', private.motivo_interno_json(a.motivo_interno_antes))
                        from private.receipt_reavaliacoes a where a.receipt_id = v_r.id),
      -- audit_log_entidade_idx (entidade, entidade_id): os 100 últimos eventos, na ordem em que aconteceram. Sem as
      -- consultas pela planilha e sem os alertas à gestão (o conflito barrado traz a ligação, que a pessoa da equipe
      -- não vê; o teto barrado, a contagem de quem decidiu): eles ficam na Auditoria da gestão. Fica de fora tanto a
      -- linha gravada como alerta quanto a ação de alerta registrada sem ele (o teto repetido na hora).
      'historico', (select coalesce(jsonb_agg(jsonb_build_object(
                             'em', h.at, 'acao', h.acao,
                             'autor', case when h.actor = v_r.user_id then to_jsonb('participante'::text)
                                           else coalesce(private.pessoa_da_equipe(h.actor), to_jsonb('sistema'::text))
                                      end,
                             'dados', (select coalesce(jsonb_object_agg(d.key, d.value), '{}'::jsonb)
                                         from jsonb_each(h.dados) as d
                                        where d.key = any (private.audit_chaves(h.acao))))
                             order by h.id), '[]'::jsonb)
                      from (select a.id, a.at, a.acao, a.actor, a.dados
                              from public.audit_log a
                             where a.entidade = 'receipts' and a.entidade_id = v_r.id::text
                               and a.acao <> 'cupom_consultado'
                               and not a.alerta and not (a.acao = any (private.acoes_de_alerta()))
                             order by a.id desc
                             limit 100) h),
      -- O que a tela oferece, com as condições das funções que executam (o banco confere tudo de novo, e o papel de
      -- gestão a tela decide pelo `admin eu`). Reavaliar (`reapprove_receipt`): o recusado sem reenvio, com a chave
      -- livre, de conta ativa e não impedida (a foto vista, o teto de decisões e a página são da hora de reavaliar).
      'pode_reavaliar', v_r.status = 'reprovado'
                        and not exists (select 1 from public.receipts n where n.reenvio_de = v_r.id)
                        and not exists (select 1 from public.receipts o
                                         where o.access_key = v_r.access_key and o.id <> v_r.id
                                           and (o.bloqueia_chave
                                                or o.status in ('em_analise', 'aprovado', 'devolvido')))
                        and p.status = 'ativo' and p.anonimizado_em is null and not private.conta_impedida(p.id),
      -- Devolver para correção (`return_rejected_receipt` e `private.devolver`, S-14): o recusado que prende a chave,
      -- sem reenvio nem devolução anterior, de conta nem bloqueada nem anonimizada, antes do fim do cadastro.
      'pode_devolver', v_r.status = 'reprovado' and v_r.bloqueia_chave
                       and not exists (select 1 from public.receipts n where n.reenvio_de = v_r.id)
                       and not exists (select 1 from private.receipt_returns d where d.receipt_id = v_r.id)
                       and p.status <> 'bloqueado' and p.anonimizado_em is null and not private.cadastro_encerrado())
      from public.profiles p
      left join auth.users u on u.id = p.id
     where p.id = v_r.user_id);
end
$$;

-- Conferências comuns aos dois passos da foto sem reserva: o cupom existe, o dono não foi anonimizado (exclusão pelo
-- titular: a foto pode trazer o CPF impresso e ainda não é apagada, P-102; o cupom abre sem fotos), o conflito de
-- interesse (devolvido, auditado e com a reserva de quem pede solta, como na moderação) e a foto pedida (o `foto_id` é
-- o id do upload e precisa ser uma foto em uso deste cupom; a substituída na correção fica no cupom com `ordem` nula).
create function private.foto_do_cupom_para_equipe(p_staff uuid, p_id bigint, p_foto_id uuid,
                                                  out conflito jsonb, out foto bigint, out caminho text)
language plpgsql
set search_path = ''
as $$
declare
  v_dono uuid;
begin
  select r.user_id into v_dono from public.receipts r where r.id = p_id;
  if v_dono is null then
    raise exception 'receipt_not_found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.profiles p where p.id = v_dono and p.anonimizado_em is not null) then
    raise exception 'photo_not_found' using errcode = 'P0002';
  end if;
  conflito := private.barrar_conflito(p_staff, p_id, v_dono, 'foto');
  if conflito is not null then
    return;
  end if;
  select f.id, f.path into foto, caminho
    from private.uploads_emitidos up join private.receipt_photos f on f.id = up.photo_id
   where up.id = p_foto_id and f.receipt_id = p_id and f.ordem is not null;
  if foto is null then
    raise exception 'photo_not_found' using errcode = 'P0002';
  end if;
end
$$;

-- `participantes foto`, passo 1 (como o P-171 da moderação): o caminho, só para o servidor assinar por 60 s. Não grava
-- a vista.
create function public.receipt_photo_path_for_staff(p_actor uuid, p_session_id uuid, p_id bigint, p_foto_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conf jsonb;
  v_path text;
begin
  if not private.papel(p_actor, p_session_id, 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select f.conflito, f.caminho into v_conf, v_path from private.foto_do_cupom_para_equipe(p_actor, p_id, p_foto_id) f;
  if v_conf is not null then
    return v_conf;
  end if;
  return jsonb_build_object('ok', true, 'bucket', 'cupons', 'path', v_path);
end
$$;

-- `participantes foto`, passo 2: a vista em `private.photo_views`, só depois da URL assinada (vale para a reavaliação).
create function public.receipt_photo_view_for_staff(p_actor uuid, p_session_id uuid, p_id bigint, p_foto_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conf jsonb;
  v_foto bigint;
begin
  if not private.papel(p_actor, p_session_id, 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select f.conflito, f.foto into v_conf, v_foto from private.foto_do_cupom_para_equipe(p_actor, p_id, p_foto_id) f;
  if v_conf is not null then
    return v_conf;
  end if;
  insert into private.photo_views (receipt_id, photo_id, staff_id) values (p_id, v_foto, p_actor);
  return jsonb_build_object('ok', true);
end
$$;

-- =====================================================================================================================
-- 7. Recusar com o motivo interno
-- =====================================================================================================================
-- `moderacao decidir --decisao reprovar --motivo <código>` (auditor e gestão): confere o motivo interno e chama a
-- `review_receipt` com o motivo genérico da `recusa_unica` (todas as conferências e efeitos da moderação: reserva,
-- conflito, teto, foto vista, página, aviso e auditoria `cupom_reprovado`). Recusa devolvida por ela volta como veio,
-- sem gravar o motivo interno; com a recusa feita, grava o motivo e a auditoria `cupom_motivo_interno`. Mesma transação.
create function public.reject_receipt(p_user_id uuid, p_session_id uuid, p_id bigint, p_motivo text, p_pagina text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_generico smallint;
  v_res      jsonb;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if private.texto_do_motivo_interno(p_motivo) is null then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  -- O motivo genérico (sem reenvio e sem sinalizar a conta): o único que o participante vê.
  select m.id into v_generico
    from public.rejection_reasons m
   where m.texto = 'O cupom não foi aprovado na análise.' and m.ativo and not m.permite_reenvio
     and not m.sinaliza_conta;
  if v_generico is null then
    raise exception 'generic_reason_missing';
  end if;

  v_res := public.review_receipt(p_user_id, p_session_id, p_id, 'reprovar', v_generico, null, p_pagina);
  if v_res ->> 'ok' is distinct from 'true' then
    return v_res;
  end if;
  update public.receipts r set motivo_interno = p_motivo where r.id = p_id;
  perform private.audit(p_user_id, 'cupom_motivo_interno', 'receipts', p_id::text,
                        jsonb_build_object('motivo', p_motivo));
  return v_res || jsonb_build_object('motivo_interno', p_motivo);
end
$$;

-- =====================================================================================================================
-- 8. A reavaliação pela gestão
-- =====================================================================================================================
-- `participantes reavaliar` (só a gestão): o recusado vira aprovado (`aprovar`) ou corrigido (`corrigir`, só para
-- menos), tudo ou nada, com as proteções da moderação na ordem da `review_receipt` e o mesmo crédito
-- (`private.aprovar_cupom`: teto, faixas concedidas na hora, aviso e auditoria `cupom_aprovado`).
create function public.reapprove_receipt(p_actor uuid, p_session_id uuid, p_id bigint, p_decisao text, p_itens jsonb,
                                         p_pagina text, p_justificativa text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_just     text := btrim(p_justificativa);
  v_dono     uuid;
  v_situacao text;
  v_r        public.receipts;
  v_conf     jsonb;
  v_decisoes integer;
  v_teto     integer := (private.setting('mod_decisoes_hora') #>> '{}')::integer;
  v_pontos   integer;
  v_credito  jsonb;
begin
  -- 1. Papel (só a gestão) e entrada.
  if not private.papel(p_actor, p_session_id, 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_decisao is null or p_decisao not in ('aprovar', 'corrigir')
     or (p_pagina is not null and p_pagina not in ('confere', 'diverge')) then
    raise exception 'invalid_decision' using errcode = '22023';
  end if;
  if v_just is null or char_length(v_just) not between 10 and 200 then
    raise exception 'reason_required' using errcode = '22023';
  end if;

  -- 2. Travas (BD-04), como no crédito da moderação: faixas (consultiva, compartilhada) → perfil do dono (`for update`:
  -- o teto é lido sob a trava do perfil) → cupom.
  select r.user_id into v_dono from public.receipts r where r.id = p_id;
  if v_dono is null then
    raise exception 'receipt_not_found' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('baly:faixas', 0));
  select p.status into v_situacao from public.profiles p where p.id = v_dono for update;
  select * into v_r from public.receipts r where r.id = p_id for update;

  -- 3. Só o recusado, nunca reenviado e com a chave livre: outro cupom com a mesma chave (em análise, aprovado,
  -- devolvido ou que a prende) pontuaria a mesma nota duas vezes, ou violaria receipts_access_key_uniq.
  if v_r.status <> 'reprovado' then
    raise exception 'receipt_not_rejected';
  end if;
  if exists (select 1 from public.receipts n where n.reenvio_de = p_id) then
    raise exception 'receipt_resubmitted';
  end if;
  if exists (select 1 from public.receipts o
              where o.access_key = v_r.access_key and o.id <> p_id
                and (o.bloqueia_chave or o.status in ('em_analise', 'aprovado', 'devolvido'))) then
    raise exception 'key_in_use';
  end if;

  -- 4. Conflito de interesse (devolvido e registrado, com alerta à gestão).
  v_conf := private.barrar_conflito(p_actor, p_id, v_dono, 'decidir');
  if v_conf is not null then
    return v_conf;
  end if;

  -- 5. Teto de decisões na última hora (a reavaliação conta: `reviewed_by` passa a ser quem reavalia).
  v_decisoes := private.decisoes_na_hora(p_actor);
  if v_decisoes >= v_teto then
    if private.contar('alerta_teto:' || p_actor::text, 1, interval '1 hour') then
      perform private.alertar_gestao(p_actor, 'teto_decisoes_atingido', 'receipts', p_id::text,
                                     jsonb_build_object('decisoes', v_decisoes, 'teto', v_teto));
    else
      perform private.audit(p_actor, 'teto_decisoes_atingido', 'receipts', p_id::text,
                            jsonb_build_object('decisoes', v_decisoes, 'teto', v_teto));
    end if;
    return jsonb_build_object('ok', false, 'motivo', 'decision_cap');
  end if;

  -- 6. A foto em uso vista por quem reavalia nos últimos 30 minutos (fora da reserva não há `claimed_at`).
  if not exists (select 1
                   from private.photo_views w
                   join private.receipt_photos f on f.id = w.photo_id and f.receipt_id = w.receipt_id
                  where w.receipt_id = p_id and w.staff_id = p_actor and w.at > now() - interval '30 minutes'
                    and f.ordem is not null) then
    raise exception 'photo_not_viewed';
  end if;

  -- 7. A conta (a sinalizada nunca é aprovada; a impedida, também não) e a página oficial: obrigatória, ou registrada
  -- como "diverge" na recusa, só com um "confere" de quem reavalia.
  if v_situacao is distinct from 'ativo' then
    raise exception 'owner_restricted' using errcode = '42501';
  end if;
  if private.conta_impedida(v_dono) then
    raise exception 'owner_impeded' using errcode = '42501';
  end if;
  if p_pagina = 'diverge'
     or ((v_r.pagina_obrigatoria or v_r.pagina_resultado = 'diverge') and p_pagina is distinct from 'confere') then
    raise exception 'page_pending';
  end if;
  v_pontos := case when p_decisao = 'aprovar' then v_r.pontos_declarados
                   else private.corrigir_itens(p_id, p_itens, v_r.pontos_declarados) end;

  -- 8. A recusa desfeita fica guardada. O cupom solta o motivo interno e volta a prender a chave (a recusa com reenvio
  -- a soltava) antes do crédito; o motivo genérico sai depois dele (o CHECK do recusado o exige até lá).
  insert into private.receipt_reavaliacoes (receipt_id, decisao, justificativa, reavaliado_por, recusado_por,
                                            recusado_em, motivo_antes, motivo_interno_antes, pontos_aprovados)
  values (p_id, p_decisao, v_just, p_actor, v_r.reviewed_by, v_r.reviewed_at, v_r.rejection_reason_id,
          v_r.motivo_interno, v_pontos);
  update public.receipts r set motivo_interno = null, bloqueia_chave = true where r.id = p_id;
  v_credito := private.aprovar_cupom(p_actor, p_id, v_pontos, p_decisao = 'corrigir', p_pagina);
  update public.receipts r set rejection_reason_id = null where r.id = p_id;
  -- Sem a justificativa (texto livre) nem dado pessoal na auditoria (BD-17).
  perform private.audit(p_actor, 'cupom_reavaliado', 'receipts', p_id::text,
                        jsonb_build_object('decisao', p_decisao, 'pontos', v_pontos,
                                           'creditados', (v_credito ->> 'pontos_creditados')::integer,
                                           'motivo_interno_antes', v_r.motivo_interno, 'pagina', p_pagina));
  return jsonb_build_object('ok', true, 'id', p_id, 'status', 'aprovado', 'pontos_aprovados', v_pontos,
                            'pontos_creditados', (v_credito ->> 'pontos_creditados')::integer,
                            'brindes_concedidos', (v_credito ->> 'brindes_concedidos')::integer,
                            'corrigido', p_decisao = 'corrigir');
end
$$;

-- =====================================================================================================================
-- 9. Quem executa: só o servidor; as auxiliares de private, ninguém de fora
-- =====================================================================================================================
revoke all on function
  public.participants_list(uuid, uuid, text, text, uuid, integer),
  public.participant_for_staff(uuid, uuid, uuid, timestamptz, bigint, integer),
  public.receipt_for_staff(uuid, uuid, bigint),
  public.receipt_photo_path_for_staff(uuid, uuid, bigint, uuid),
  public.receipt_photo_view_for_staff(uuid, uuid, bigint, uuid),
  public.reject_receipt(uuid, uuid, bigint, text, text),
  public.reapprove_receipt(uuid, uuid, bigint, text, jsonb, text, text)
  from public, anon, authenticated;
grant execute on function
  public.participants_list(uuid, uuid, text, text, uuid, integer),
  public.participant_for_staff(uuid, uuid, uuid, timestamptz, bigint, integer),
  public.receipt_for_staff(uuid, uuid, bigint),
  public.receipt_photo_path_for_staff(uuid, uuid, bigint, uuid),
  public.receipt_photo_view_for_staff(uuid, uuid, bigint, uuid),
  public.reject_receipt(uuid, uuid, bigint, text, text),
  public.reapprove_receipt(uuid, uuid, bigint, text, jsonb, text, text)
  to service_role;
revoke all on function
  private.nome_chave(text),
  private.texto_do_motivo_interno(text),
  private.motivo_interno_json(text),
  private.pessoa_da_equipe(uuid),
  private.barrar_conflito_pessoa(uuid, uuid),
  private.foto_do_cupom_para_equipe(uuid, bigint, uuid)
  from public, anon, authenticated, service_role;
