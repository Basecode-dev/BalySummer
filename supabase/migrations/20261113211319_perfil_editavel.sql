-- perfil_editavel (13/11/2026, P-304, spec S-11): o participante corrige o próprio cadastro. Decisões do responsável
-- (13/11):
-- 1. Campos: nome, data de nascimento e celular, além do endereço (que já corrigia). O CPF fica de fora (5.4: uma conta
--    por CPF; o teto de 200 pontos e as faixas são por CPF) e o e-mail também (confirmado por código no cadastro).
-- 2. Brindes já confirmados: o celular ou o endereço novos valem também para os brindes em `solicitado` (ainda não
--    conferidos pelo auditor), com um evento `dados_atualizados` na linha do tempo de cada pedido. Do `aprovado` em
--    diante, o brinde já está com a logística e não muda: a resposta diz quantos estão assim.
-- 3. Proteção: o serviço pede a senha de novo e o Turnstile; o banco avisa o titular no sino (defesa contra conta
--    invadida desviando brinde) e audita só QUAIS campos mudaram, nunca os valores. Sem alerta à gestão.
-- Regras das duas pontas: a data nova passa pela regra dos 18 anos (5.1, `private.idade_ok` com `idade_minima`) e,
-- abaixo dela, nada é gravado (recusa devolvida, `inelegivel`); o nome segue o cadastro (3 a 120 caracteres); o
-- celular só é trocado, nunca apagado (o resgate exige celular), com a UF do DDD; conta bloqueada ou anonimizada não
-- edita; a sinalizada edita, como no endereço.
--
-- O evento `dados_atualizados` NÃO muda o status do resgate. As linhas do tempo de status (o histórico do participante,
-- o detalhe da logística e a resposta do pedido antigo, desligado) o deixam de fora: quem as lê (núcleo e telas) monta
-- as etapas da entrega e só aceita status. O resumo já filtra os eventos pelo status. O arquivo LGPD do titular traz a
-- linha do tempo completa (é dado dele).
--
-- Funções `security definer`, `search_path = ''`, executáveis só por `service_role`, com `lock_timeout` de 2 s; recebem
-- (p_user_id, p_session_id) e conferem a sessão no banco antes da entrada. Travas (BD-04): perfil → resgates do
-- titular, por id. O perfil é travado `for no key update` (como a `lgpd_anonymize`): espera as outras travas do perfil,
-- mas não as chaves estrangeiras, e assim quem já travou um resgate do titular (a conferência ou a logística, que gravam
-- evento e aviso) não cai em impasse com esta edição.
--
-- Revisão (13/11, seção 5 e ajustes nas funções): o auditor só confirma um pedido depois de abri-lo com os dados da
-- última troca (D30); o pedido que já passou da conferência não muda nem pelo celular de reserva do perfil (o pedido
-- antigo, sem celular, guarda o de antes); a contagem "com a logística" do endereço é só de entrega em casa.

-- =====================================================================================================================
-- 1. O aviso no sino: só os nomes dos campos
-- =====================================================================================================================
-- `p_campos`: 'nome', 'nascimento', 'celular' ou 'endereco', na ordem da tela. Nada de valor no título nem no texto.
create function private.avisar_dados_alterados(p_user uuid, p_campos text[])
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_nomes text[];
  v_lista text;
begin
  select array_agg(case c.campo when 'nome' then 'nome'
                                when 'nascimento' then 'data de nascimento'
                                when 'celular' then 'celular'
                                when 'endereco' then 'endereço de entrega' end
                   order by c.ordem)
    into v_nomes
    from unnest(p_campos) with ordinality as c (campo, ordem);
  if v_nomes is null or array_position(v_nomes, null) is not null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  v_lista := case when cardinality(v_nomes) = 1 then v_nomes[1]
                  else array_to_string(v_nomes[1:cardinality(v_nomes) - 1], ', ') || ' e ' || v_nomes[cardinality(v_nomes)]
             end;
  perform private.notify(p_user, 'dados_alterados', 'Seus dados foram alterados',
                         'Alteramos: ' || v_lista || '. Se não foi você, troque sua senha e fale com o atendimento.');
end
$$;
comment on function private.avisar_dados_alterados(uuid, text[]) is
  'S-11: aviso no sino (tipo dados_alterados) com os nomes dos campos alterados, sem os valores.';

-- =====================================================================================================================
-- 2. `conta dados`: nome, nascimento e celular (S-11)
-- =====================================================================================================================
-- O servidor já conferiu a senha e o Turnstile e, se veio celular, o cifrou com a AAD do perfil
-- (`profiles.telefone_enc:<user_id>`, a mesma do pedido) e tirou a UF do DDD. Celular e UF nulos: mantém o de hoje.
create function public.set_profile_data(p_user_id uuid, p_session_id uuid, p_nome text, p_nascimento date,
                                        p_telefone_enc text, p_uf text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_perfil    public.profiles;
  v_nome      text := btrim(p_nome);
  v_alterados text[] := array[]::text[];
  v_n         integer := 0;
  v_logistica integer;
  v_agora     timestamptz := now();
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  -- Como no cadastro (`create_profile`): nome de 3 a 120 caracteres sem os espaços das pontas; nascimento
  -- obrigatório; celular e UF juntos, na forma da cifra do `cripto/` (até 512, o limite do pedido) e da UF.
  if v_nome is null or char_length(v_nome) not between 3 and 120 or p_nascimento is null
     or (p_telefone_enc is null) <> (p_uf is null)
     or (p_telefone_enc is not null
         and (p_telefone_enc !~ '^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'
              or char_length(p_telefone_enc) > 512 or p_uf !~ '^[A-Z]{2}$')) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  -- Travas (BD-04): perfil → resgates (por id).
  select * into v_perfil from public.profiles p where p.id = p_user_id and p.anonimizado_em is null for no key update;
  if not found then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  if v_perfil.status = 'bloqueado' then
    raise exception 'account_blocked' using errcode = '42501';
  end if;
  -- Regulamento 5.1 (18 anos no fuso de São Paulo, parâmetro `idade_minima`): abaixo, nada é gravado.
  if not private.idade_ok(p_nascimento) then
    return jsonb_build_object('ok', false, 'motivo', 'inelegivel');
  end if;

  if v_nome is distinct from v_perfil.nome then
    v_alterados := array_append(v_alterados, 'nome');
  end if;
  if p_nascimento is distinct from v_perfil.nascimento then
    v_alterados := array_append(v_alterados, 'nascimento');
  end if;
  -- A cifra muda a cada vez (IV novo): celular informado conta como alterado.
  if p_telefone_enc is not null then
    v_alterados := array_append(v_alterados, 'celular');
  end if;
  -- Os brindes que já estão com a logística não mudam: a tela orienta falar com o atendimento.
  select count(*)::integer into v_logistica
    from public.redemptions d
   where d.user_id = p_user_id and d.status in ('aprovado', 'separado', 'enviado');
  if cardinality(v_alterados) = 0 then
    return jsonb_build_object('ok', true, 'alterados', '[]'::jsonb, 'brindes_atualizados', 0,
                              'brindes_com_a_logistica', v_logistica);
  end if;

  update public.profiles p
     set nome = v_nome, nascimento = p_nascimento,
         telefone_enc = coalesce(p_telefone_enc, p.telefone_enc), uf = coalesce(p_uf, p.uf)
   where p.id = p_user_id;

  -- O celular novo vale também para os brindes ainda em conferência (decisão de 13/11), um evento por brinde. Os que
  -- já passaram da conferência não mudam: o pedido confirmado antes da resgate_celular não guarda o celular, e a
  -- logística e a conferência leem o do perfil no lugar; ele recebe o celular de antes (o mesmo que a logística já
  -- via), para a troca não chegar lá. Sem celular no perfil, não havia o que ver: nada a guardar.
  if p_telefone_enc is not null then
    perform 1 from public.redemptions d
     where d.user_id = p_user_id
       and (d.status = 'solicitado'
            or (d.status in ('aprovado', 'separado', 'enviado', 'entregue') and d.telefone_enc is null))
     order by d.id
       for update;
    if v_perfil.telefone_enc is not null then
      update public.redemptions d set telefone_enc = v_perfil.telefone_enc
       where d.user_id = p_user_id and d.status in ('aprovado', 'separado', 'enviado', 'entregue')
         and d.telefone_enc is null;
    end if;
    with copiados as (
      update public.redemptions d set telefone_enc = p_telefone_enc, updated_at = v_agora
       where d.user_id = p_user_id and d.status = 'solicitado'
      returning d.id
    )
    insert into public.redemption_events (redemption_id, user_id, status, por)
    select c.id, p_user_id, 'dados_atualizados', p_user_id from copiados c order by c.id;
    get diagnostics v_n = row_count;
  end if;

  perform private.avisar_dados_alterados(p_user_id, v_alterados);
  perform private.audit(p_user_id, 'perfil_alterado', 'profiles', p_user_id::text,
                        jsonb_build_object('campos', to_jsonb(v_alterados), 'brindes_atualizados', v_n));
  return jsonb_build_object('ok', true, 'alterados', to_jsonb(v_alterados), 'brindes_atualizados', v_n,
                            'brindes_com_a_logistica', v_logistica);
end
$$;

revoke execute on function public.set_profile_data(uuid, uuid, text, date, text, text) from public, anon, authenticated;
grant execute on function public.set_profile_data(uuid, uuid, text, date, text, text) to service_role;

-- =====================================================================================================================
-- 3. `conta endereco definir`: o endereço novo vale também para os brindes em conferência com entrega em casa
-- =====================================================================================================================
-- Como na resgate_confirmado (o endereço do perfil pré-preenche o resgate e não libera brinde), mais: a cifra e o hash
-- novos vão para os brindes `solicitado` com entrega em casa (um evento por brinde), o sino avisa e a resposta traz
-- quantos brindes mudaram (`brindes_atualizados`, de verdade) e quantos, com entrega em casa, já estão com a logística.
create or replace function public.set_profile_address(p_user_id uuid, p_session_id uuid, p_endereco_enc text, p_endereco_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_status    text;
  v_em        timestamptz := now();
  v_n         integer;
  v_logistica integer;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_endereco_enc is null or p_endereco_hash is null then
    raise exception 'address_required' using errcode = '22023';
  end if;
  if p_endereco_enc !~ '^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$' or char_length(p_endereco_enc) > 2048
     or p_endereco_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  -- Travas (BD-04): perfil → resgates (por id).
  select p.status into v_status from public.profiles p where p.id = p_user_id and p.anonimizado_em is null for no key update;
  if v_status is null then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  if v_status = 'bloqueado' then
    raise exception 'account_blocked' using errcode = '42501';
  end if;

  update public.profiles p
     set endereco_enc = p_endereco_enc, endereco_hash = p_endereco_hash, endereco_em = v_em
   where p.id = p_user_id;

  perform 1 from public.redemptions d
   where d.user_id = p_user_id and d.status = 'solicitado' and d.entrega = 'casa'
   order by d.id
     for update;
  with copiados as (
    update public.redemptions d set endereco_enc = p_endereco_enc, endereco_hash = p_endereco_hash, updated_at = v_em
     where d.user_id = p_user_id and d.status = 'solicitado' and d.entrega = 'casa'
    returning d.id
  )
  insert into public.redemption_events (redemption_id, user_id, status, por)
  select c.id, p_user_id, 'dados_atualizados', p_user_id from copiados c order by c.id;
  get diagnostics v_n = row_count;

  -- Só os de entrega em casa: a retirada não tem endereço a corrigir.
  select count(*)::integer into v_logistica
    from public.redemptions d
   where d.user_id = p_user_id and d.status in ('aprovado', 'separado', 'enviado') and d.entrega = 'casa';
  perform private.avisar_dados_alterados(p_user_id, array['endereco']);
  perform private.audit(p_user_id, 'endereco_definido', 'profiles', p_user_id::text,
                        jsonb_build_object('brindes_atualizados', v_n));
  return jsonb_build_object('ok', true, 'atualizado_em', v_em, 'brindes_liberados', 0, 'brindes_atualizados', v_n,
                            'brindes_com_a_logistica', v_logistica);
end
$$;

-- =====================================================================================================================
-- 4. Linhas do tempo de status sem o evento novo; a chave da auditoria nova
-- =====================================================================================================================
-- Como a gestao_audita e a lgpd_gestao: lê a definição em vigor, troca o trecho (exatamente uma vez) e recria; senão,
-- para com erro e nada muda. O dono, os GRANTs, o `security definer` e o `search_path` ficam.
do $$
declare
  v_def   text;
  v_antes text;
begin
  -- Histórico do participante (`historico_resgates`): o núcleo valida cada evento como status e monta as etapas.
  v_def := pg_get_functiondef('public.historico_resgates(uuid, uuid, timestamptz, bigint, integer)'::regprocedure);
  v_antes := 'from public.redemption_events ev where ev.redemption_id = x.id)';
  if (char_length(v_def) - char_length(replace(v_def, v_antes, ''))) / char_length(v_antes) <> 1 then
    raise exception 'perfil_editavel: historico_resgates fora do esperado';
  end if;
  execute replace(v_def, v_antes,
                  'from public.redemption_events ev' || chr(10)
                  || '                        where ev.redemption_id = x.id and ev.status <> ''dados_atualizados'')');

  -- Detalhe da logística: a mesma linha do tempo de status (o núcleo também só aceita status).
  v_def := pg_get_functiondef('public.redemption_detail_logistics(uuid, uuid, bigint, bigint, integer)'::regprocedure);
  v_antes := 'where e.redemption_id = v_red.id)';
  if (char_length(v_def) - char_length(replace(v_def, v_antes, ''))) / char_length(v_antes) <> 1 then
    raise exception 'perfil_editavel: redemption_detail_logistics fora do esperado';
  end if;
  execute replace(v_def, v_antes, 'where e.redemption_id = v_red.id and e.status <> ''dados_atualizados'')');

  -- Resposta do pedido antigo (o `redeem` está desligado e responde `resgate_desativado`): a mesma regra, para não
  -- voltar diferente se um dia for religado.
  v_def := pg_get_functiondef('private.resgate_resposta(bigint, boolean)'::regprocedure);
  v_antes := 'where e.redemption_id = d.id)';
  if (char_length(v_def) - char_length(replace(v_def, v_antes, ''))) / char_length(v_antes) <> 1 then
    raise exception 'perfil_editavel: resgate_resposta fora do esperado';
  end if;
  execute replace(v_def, v_antes, 'where e.redemption_id = d.id and e.status <> ''dados_atualizados'')');

  -- Auditoria: o painel mostra os campos (só os nomes) e quantos brindes mudaram. O `endereco_definido` já mostra
  -- `brindes_atualizados`.
  v_def := pg_get_functiondef('private.audit_chaves(text)'::regprocedure);
  v_antes := '    else array[]::text[]';
  if (char_length(v_def) - char_length(replace(v_def, v_antes, ''))) / char_length(v_antes) <> 1 then
    raise exception 'perfil_editavel: audit_chaves fora do esperado';
  end if;
  execute replace(v_def, v_antes,
                  '    when ''perfil_alterado''            then array[''campos'', ''brindes_atualizados'']' || chr(10)
                  || v_antes);
end
$$;

comment on column public.redemption_events.status is
  'Status do resgate a partir deste evento, ou `dados_atualizados` (S-11): o titular trocou o celular ou o endereço do '
  'pedido em conferência; não muda o status. As linhas do tempo de status o deixam de fora.';

-- =====================================================================================================================
-- 5. A conferência e a troca (revisão de 13/11; D30: a decisão humana vale para o dado que o auditor viu)
-- =====================================================================================================================
-- Antes da S-11, o endereço e o celular de um pedido `solicitado` não mudavam até a conferência. Agora o titular (ou
-- quem invadiu a conta) pode trocá-los entre a abertura do pedido pelo auditor e o clique em "Confirmar". Então:
-- - `redemption_review_detail` trava o resgate `for share` (a troca, que trava `for update`, espera a leitura, ou a
--   leitura espera a troca terminar), devolve `dados_atualizados_em` (a última troca depois da confirmação, o sinal
--   na tela da conferência) e grava na abertura auditada (`endereco_visto`) só a versão vista: o id do último
--   `dados_atualizados` do pedido (0 sem troca). Nada de dado pessoal.
-- - `release_redemption` recusa (`redemption_changed`, lançada: nada a guardar) quando houve troca depois da última
--   abertura de quem confirma: ele abre o pedido de novo e confere. Sem troca nenhuma, nada muda.
-- Assinaturas iguais (nenhum DROP); a mesma técnica da seção 4.
do $$
declare
  v_def   text;
  v_troca text[];
begin
  v_def := pg_get_functiondef('public.redemption_review_detail(uuid, uuid, bigint)'::regprocedure);
  foreach v_troca slice 1 in array array[
    array['  v_conf jsonb;' || chr(10) || 'begin',
          '  v_conf jsonb;' || chr(10) || '  v_versao bigint;' || chr(10) || 'begin'],
    array['from public.redemptions d where d.id = p_id and private.na_logistica(d.origem, d.confirmado_em);',
          'from public.redemptions d where d.id = p_id and private.na_logistica(d.origem, d.confirmado_em)'
          || chr(10) || '     for share;'],
    array['  perform private.audit(p_user_id, ''endereco_visto'', ''redemptions'', p_id::text, ''{}''::jsonb);',
          '  -- perfil_editavel: a versão vista (o último `dados_atualizados`; 0 sem troca), que a confirmação confere.'
          || chr(10) || '  select coalesce(max(e.id), 0) into v_versao from public.redemption_events e'
          || chr(10) || '   where e.redemption_id = p_id and e.status = ''dados_atualizados'';'
          || chr(10) || '  perform private.audit(p_user_id, ''endereco_visto'', ''redemptions'', p_id::text,'
          || chr(10) || '                        jsonb_build_object(''versao'', v_versao));'],
    array['      ''enderecos_outras_contas'', (select count(distinct o.user_id) from public.redemptions o',
          '      ''dados_atualizados_em'', (select max(e.at) from public.redemption_events e'
          || chr(10) || '                                where e.redemption_id = v_red.id and e.status = ''dados_atualizados'''
          || chr(10) || '                                  and e.at >= coalesce(v_red.confirmado_em, ''-infinity''::timestamptz)),'
          || chr(10) || '      ''enderecos_outras_contas'', (select count(distinct o.user_id) from public.redemptions o']]
  loop
    if (char_length(v_def) - char_length(replace(v_def, v_troca[1], ''))) / char_length(v_troca[1]) <> 1 then
      raise exception 'perfil_editavel: redemption_review_detail fora do esperado (%)', left(v_troca[1], 60);
    end if;
    v_def := replace(v_def, v_troca[1], v_troca[2]);
  end loop;
  execute v_def;

  v_def := pg_get_functiondef('public.release_redemption(uuid, uuid, bigint)'::regprocedure);
  v_troca := array[
    '    raise exception ''not_in_review'';' || chr(10) || '  end if;',
    '    raise exception ''not_in_review'';' || chr(10) || '  end if;'
    || chr(10) || '  -- perfil_editavel: o titular trocou o endereço ou o celular depois da última abertura de quem confirma.'
    || chr(10) || '  if exists (select 1 from public.redemption_events e'
    || chr(10) || '              where e.redemption_id = p_id and e.status = ''dados_atualizados'''
    || chr(10) || '                and e.id > coalesce((select (a.dados ->> ''versao'')::bigint from public.audit_log a'
    || chr(10) || '                                      where a.entidade = ''redemptions'' and a.entidade_id = p_id::text'
    || chr(10) || '                                        and a.acao = ''endereco_visto'' and a.actor = p_user_id'
    || chr(10) || '                                      order by a.id desc limit 1), 0)) then'
    || chr(10) || '    raise exception ''redemption_changed'';'
    || chr(10) || '  end if;'];
  if (char_length(v_def) - char_length(replace(v_def, v_troca[1], ''))) / char_length(v_troca[1]) <> 1 then
    raise exception 'perfil_editavel: release_redemption fora do esperado';
  end if;
  execute replace(v_def, v_troca[1], v_troca[2]);
end
$$;

-- O pedido do auditor passa a travar o resgate: a espera longa vira 55P03 (`tente_novamente`), como nas outras.
alter function public.redemption_review_detail(uuid, uuid, bigint) set lock_timeout = '2s';
