-- P-171: a foto só conta como vista depois que o servidor conseguiu assinar a URL de leitura. Até aqui,
-- `receipt_photo_view` gravava a vista em `private.photo_views` e devolvia o caminho no mesmo passo; se a assinatura
-- falhasse depois (Storage fora ou arquivo inexistente), o auditor não via nada, mas o banco já contava "foto vista"
-- e deixava decidir. Agora são dois passos, na ordem do serviço `moderacao foto`:
--   1. `receipt_photo_path` (nova): as mesmas conferências (papel auditor, reserva vigente, conflito de interesse e a
--      foto ser deste cupom) e o caminho, só para o servidor assinar por 60 s. **Não grava a vista.**
--   2. `receipt_photo_view` (mesma assinatura, `create or replace`): confere tudo de novo e só então grava a vista.
--      Passa a devolver só `{ok}`: o caminho sai apenas do passo 1.
-- O `review_receipt` continua exigindo a vista desde o início da reserva (`photo_not_viewed`). As duas são executáveis
-- só por `service_role` e recebem a sessão do auditor (D34).

-- =====================================================================================================================
-- 1. Conferências comuns aos dois passos (o papel fica em cada função pública, com a sessão)
-- =====================================================================================================================
-- Cupom reservado pelo auditor (lança o código da recusa), conflito de interesse (devolvido, auditado e com a reserva
-- solta) e a foto pedida: o `foto_id` é o id do upload (S-03) e precisa ser deste cupom.
create function private.foto_do_cupom_reservado(p_staff uuid, p_id bigint, p_foto_id uuid,
                                                out conflito jsonb, out foto bigint, out caminho text)
language plpgsql
set search_path = ''
as $$
declare
  v_r public.receipts;
begin
  v_r := private.cupom_reservado(p_staff, p_id);
  conflito := private.barrar_conflito(p_staff, p_id, v_r.user_id, 'foto');
  if conflito is not null then
    return;
  end if;
  select f.id, f.path into foto, caminho
    from private.uploads_emitidos up join private.receipt_photos f on f.id = up.photo_id
   where up.id = p_foto_id and f.receipt_id = p_id;
  if foto is null then
    raise exception 'photo_not_found' using errcode = 'P0002';
  end if;
end
$$;

-- =====================================================================================================================
-- 2. Passo 1: o caminho, só para o servidor assinar (sem gravar a vista)
-- =====================================================================================================================
create function public.receipt_photo_path(p_user_id uuid, p_session_id uuid, p_id bigint, p_foto_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conf jsonb;
  v_path text;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select f.conflito, f.caminho into v_conf, v_path
    from private.foto_do_cupom_reservado(p_user_id, p_id, p_foto_id) f;
  if v_conf is not null then
    return v_conf;
  end if;
  return jsonb_build_object('ok', true, 'bucket', 'cupons', 'path', v_path);
end
$$;

comment on function public.receipt_photo_path(uuid, uuid, bigint, uuid) is
  '`moderacao foto`, passo 1 (P-171): caminho da foto para o servidor assinar por 60 s. Não grava a vista.';

-- =====================================================================================================================
-- 3. Passo 2: a vista, só depois da URL assinada
-- =====================================================================================================================
create or replace function public.receipt_photo_view(p_user_id uuid, p_session_id uuid, p_id bigint, p_foto_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conf jsonb;
  v_foto bigint;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select f.conflito, f.foto into v_conf, v_foto
    from private.foto_do_cupom_reservado(p_user_id, p_id, p_foto_id) f;
  if v_conf is not null then
    return v_conf;
  end if;
  insert into private.photo_views (receipt_id, photo_id, staff_id) values (p_id, v_foto, p_user_id);
  return jsonb_build_object('ok', true);
end
$$;

comment on function public.receipt_photo_view(uuid, uuid, bigint, uuid) is
  '`moderacao foto`, passo 2 (P-171): grava a vista em photo_views depois que o servidor assinou a URL de 60 s.';

-- =====================================================================================================================
-- 4. Quem executa: só o servidor (a receipt_photo_view mantém os GRANTs da moderacao_v2)
-- =====================================================================================================================
revoke execute on function private.foto_do_cupom_reservado(uuid, bigint, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.receipt_photo_path(uuid, uuid, bigint, uuid) from public, anon, authenticated;
grant execute on function public.receipt_photo_path(uuid, uuid, bigint, uuid) to service_role;
