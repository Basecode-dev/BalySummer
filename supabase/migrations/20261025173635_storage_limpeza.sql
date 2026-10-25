-- Limpeza do Storage (P-061, parte da B; S-03; skill upload-foto-cupom; skill supabase-postgres §7): o banco diz o
-- que pode ser apagado e guarda o que o job do serviço conseguiu apagar. Quem apaga é o job, pela API do Storage
-- (nunca por delete em storage.objects). Os nomes são os combinados com a frente U.
--
-- `storage_cleanup_candidates(p_limite)` → lista de {bucket, path, motivo}, da mais antiga para a mais nova:
--   • `original_processado`: original em `cupons-upload` de upload já registrado ou recusado;
--   • `original_vencido`: original de upload emitido e não processado 1 h depois do `expira_em`;
--   • `foto_orfa`: foto final em `cupons` registrada e nunca anexada a cupom, 25 h depois (o envio só aceita foto de
--     até 24 h: a hora a mais evita apagar a foto de um envio que ainda está em andamento); e a foto final que o
--     serviço pode ter gravado sem chegar a registrar (processamento interrompido ou falha depois da gravação).
-- Foto de cupom enviado nunca entra: a retenção dela é outra regra.
-- O token da URL de upload do Storage vale 2 h e não encurta (DECISOES-DIA-0): todo original (e a foto final de upload
-- recusado) só entra 3 h depois da emissão, quando nenhum PUT atrasado pelo mesmo token consegue recriar o arquivo
-- depois de marcado (pedido da frente U). Só caminhos no formato {uuid}/{uuid}.jpg, o mesmo que o job confere.
--
-- `storage_cleanup_done(p_itens)` → {ok, marcados}: marca só os itens que ainda são candidatos (o resto é ignorado),
-- para não voltarem na próxima lista. Upload vencido ainda `emitido` passa a recusado (`upload_expired`).
--
-- Exceções declaradas da D34 (job, sem sessão): só `service_role`. Lista por índices parciais das linhas ainda não
-- apagadas; as já marcadas saem do índice, e a lista não varre a tabela.

-- =====================================================================================================================
-- 1. O que já foi apagado do Storage
-- =====================================================================================================================
alter table private.uploads_emitidos
  add column original_apagado_em timestamptz,
  add column final_apagado_em    timestamptz,
  add constraint uploads_emitidos_original_apagado check (original_apagado_em is null or status in ('processado', 'recusado')),
  add constraint uploads_emitidos_final_apagado check (final_apagado_em is null or status = 'recusado');
comment on column private.uploads_emitidos.original_apagado_em is
  'Quando o job apagou o original de cupons-upload (storage_cleanup_done).';
comment on column private.uploads_emitidos.final_apagado_em is
  'Upload recusado: quando o job apagou de cupons a foto final que pode ter sido gravada sem registro.';

alter table private.receipt_photos
  add column apagada_em timestamptz,
  -- Foto apagada do Storage nunca é anexada a um cupom.
  add constraint receipt_photos_apagada_sem_cupom check (apagada_em is null or receipt_id is null);
comment on column private.receipt_photos.apagada_em is 'Foto órfã apagada de cupons pelo job (storage_cleanup_done).';

create index uploads_emitidos_original_pendente_idx on private.uploads_emitidos (emitido_em)
  where original_apagado_em is null;
create index uploads_emitidos_final_pendente_idx on private.uploads_emitidos (emitido_em)
  where final_apagado_em is null and status = 'recusado'
    and motivo in ('processamento_interrompido', 'storage_unavailable', 'erro_interno');
create index receipt_photos_orfas_pendentes_idx on private.receipt_photos (created_at)
  where receipt_id is null and apagada_em is null;

-- =====================================================================================================================
-- 2. Critérios (os mesmos na lista e na marcação)
-- =====================================================================================================================
-- Motivo do original, ou nulo se ele ainda não pode ser apagado.
create function private.limpeza_original(p_status text, p_motivo text, p_emitido timestamptz, p_expira timestamptz)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_emitido >= now() - interval '3 hours' then null
    when p_status = 'processado' then 'original_processado'
    when p_status = 'recusado' and p_motivo = 'upload_expired' then 'original_vencido'
    when p_status = 'recusado' then 'original_processado'
    when p_status = 'emitido' and p_expira < now() - interval '1 hour' then 'original_vencido'
  end;
$$;

-- Caminho no formato {uuid}/{uuid}.jpg, o mesmo que o job confere. Fotos antigas da Fase 1 fora dele ficam de fora.
create function private.limpeza_caminho(p_path text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_path ~ ('^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
                            '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'), false);
$$;

-- Upload recusado depois que a foto final pode ter sido gravada em `cupons`, sem foto registrada nesse caminho.
create function private.limpeza_final(p_status text, p_motivo text, p_emitido timestamptz, p_path text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_status = 'recusado'
     and p_motivo in ('processamento_interrompido', 'storage_unavailable', 'erro_interno')
     and p_emitido < now() - interval '3 hours'
     and not exists (select 1 from private.receipt_photos f where f.path = p_path);
$$;

-- =====================================================================================================================
-- 3. A lista e a marcação
-- =====================================================================================================================
create function public.storage_cleanup_candidates(p_limite integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 100), 1), 1000);
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object('bucket', x.bucket, 'path', x.path, 'motivo', x.motivo)
                              order by x.em, x.ordem, x.path), '[]'::jsonb)
      from (select y.bucket, y.path, y.motivo, y.em, y.ordem
              from (select 'cupons-upload' as bucket, o.path, o.motivo, o.em, 1 as ordem
                      from (select u.path, u.emitido_em as em,
                                   private.limpeza_original(u.status, u.motivo, u.emitido_em, u.expira_em) as motivo
                              from private.uploads_emitidos u
                             where u.original_apagado_em is null
                               and u.emitido_em < now() - interval '3 hours'
                               and private.limpeza_original(u.status, u.motivo, u.emitido_em, u.expira_em) is not null
                             order by u.emitido_em
                             limit v_limite) o
                    union all
                    select 'cupons', f.path, 'foto_orfa', f.created_at, 2
                      from (select g.path, g.created_at
                              from private.receipt_photos g
                             where g.receipt_id is null and g.apagada_em is null
                               and g.created_at < now() - interval '25 hours'
                               and private.limpeza_caminho(g.path)
                             order by g.created_at
                             limit v_limite) f
                    union all
                    select 'cupons', r.path, 'foto_orfa', r.emitido_em, 3
                      from (select u.path, u.emitido_em
                              from private.uploads_emitidos u
                             where u.final_apagado_em is null and u.status = 'recusado'
                               and u.motivo in ('processamento_interrompido', 'storage_unavailable', 'erro_interno')
                               and private.limpeza_final(u.status, u.motivo, u.emitido_em, u.path)
                             order by u.emitido_em
                             limit v_limite) r) y
             order by y.em, y.ordem, y.path
             limit v_limite) x);
end
$$;

create function public.storage_cleanup_done(p_itens jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_originais text[];
  v_finais    text[];
  v_marcados  integer := 0;
  v_n         integer;
begin
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) > 1000
     or exists (select 1 from jsonb_array_elements(p_itens) as e
                 where jsonb_typeof(e) <> 'object'
                    or coalesce(e ->> 'bucket', '') not in ('cupons-upload', 'cupons')
                    or jsonb_typeof(e -> 'path') is distinct from 'string'
                    or char_length(e ->> 'path') not between 1 and 300) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select coalesce(array_agg(e ->> 'path') filter (where e ->> 'bucket' = 'cupons-upload'), '{}'),
         coalesce(array_agg(e ->> 'path') filter (where e ->> 'bucket' = 'cupons'), '{}')
    into v_originais, v_finais
    from jsonb_array_elements(p_itens) as e;

  -- Originais: só os que ainda são candidatos. O vencido que ainda estava emitido vira recusado (não é mais processado).
  update private.uploads_emitidos u
     set original_apagado_em = now(),
         status = case when u.status = 'emitido' then 'recusado' else u.status end,
         motivo = case when u.status = 'emitido' then 'upload_expired' else u.motivo end,
         processado_em = case when u.status = 'emitido' then now() else u.processado_em end
   where u.path = any (v_originais)
     and u.original_apagado_em is null
     and private.limpeza_original(u.status, u.motivo, u.emitido_em, u.expira_em) is not null;
  get diagnostics v_n = row_count;
  v_marcados := v_marcados + v_n;

  -- Fotos órfãs registradas (nunca a de cupom enviado: receipt_id nulo, e o CHECK garante).
  update private.receipt_photos f
     set apagada_em = now()
   where f.path = any (v_finais)
     and f.receipt_id is null and f.apagada_em is null
     and f.created_at < now() - interval '25 hours'
     and private.limpeza_caminho(f.path);
  get diagnostics v_n = row_count;
  v_marcados := v_marcados + v_n;

  -- Fotos finais de upload recusado, sem registro.
  update private.uploads_emitidos u
     set final_apagado_em = now()
   where u.path = any (v_finais)
     and u.final_apagado_em is null
     and private.limpeza_final(u.status, u.motivo, u.emitido_em, u.path);
  get diagnostics v_n = row_count;
  v_marcados := v_marcados + v_n;

  return jsonb_build_object('ok', true, 'marcados', v_marcados);
end
$$;

-- =====================================================================================================================
-- 4. Quem executa: só o servidor (service_role), sem sessão (job)
-- =====================================================================================================================
revoke execute on function private.limpeza_original(text, text, timestamptz, timestamptz),
                           private.limpeza_final(text, text, timestamptz, text),
                           private.limpeza_caminho(text)
  from public, anon, authenticated, service_role;
revoke execute on function public.storage_cleanup_candidates(integer), public.storage_cleanup_done(jsonb)
  from public, anon, authenticated;
grant execute on function public.storage_cleanup_candidates(integer), public.storage_cleanup_done(jsonb) to service_role;

comment on function public.storage_cleanup_candidates(integer) is
  'Job do Storage (P-061): até p_limite (1 a 1.000) itens {bucket, path, motivo} para apagar pela API do Storage. '
  'Foto de cupom enviado nunca entra.';
comment on function public.storage_cleanup_done(jsonb) is
  'Job do Storage (P-061): marca como apagados os itens [{bucket, path}] que ainda são candidatos; devolve {ok, marcados}.';
