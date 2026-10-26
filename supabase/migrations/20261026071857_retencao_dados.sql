-- Retenção e limpeza (Dia 5, revisão do banco; LGPD e Marco Civil). Só jobs e prazos: nenhuma regra de negócio muda.
--
-- 1. HMAC do IP do upload (reabre a P-064): register_receipt_photo copia o ip_hash do upload para a foto e
--    private.cupom_gravar copia o da 1ª foto para o cupom; nenhuma função lê essas duas colunas depois. A
--    private.reter_uploads passa a apagá-las no mesmo prazo de 7 dias do upload. O aparelho fica (liga contas).
-- 2. Registros de acesso (Marco Civil, art. 15): guardados por 6 meses e apagados depois, em lotes, por job.
-- 3. Contadores de limite (private.rate_limits): a limpeza de hora em hora com teto de 10 mil linhas (240 mil por dia)
--    não acompanha um dia de mídia; passa a rodar a cada 5 min com lotes de 25 mil (até 7,2 milhões por dia).

-- =====================================================================================================================
-- 1. HMAC do IP: 7 dias também na foto e no cupom
-- =====================================================================================================================
-- Índices parciais: depois da primeira execução, só as linhas da última semana ficam neles.
create index receipt_photos_ip_reter_idx on private.receipt_photos (created_at) where ip_hash is not null;
create index receipts_ip_reter_idx on public.receipts (created_at) where ip_hash is not null;

comment on column private.receipt_photos.ip_hash is
  'HMAC do IP do upload (cópia de uploads_emitidos). Apagado 7 dias depois (private.reter_uploads).';
comment on column public.receipts.ip_hash is
  'HMAC do IP do upload da 1ª foto (cópia de receipt_photos). Apagado 7 dias depois do envio (private.reter_uploads).';

create or replace function private.reter_uploads(p_limite integer)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_limite  integer := least(greatest(coalesce(p_limite, 1000), 1), 10000);
  v_uploads integer;
  v_fotos   integer;
  v_cupons  integer;
begin
  update private.uploads_emitidos u
     set ip_hash = null, device_hash = null
   where u.id in (select x.id
                    from private.uploads_emitidos x
                   where x.status in ('processado', 'recusado')
                     and coalesce(x.processado_em, x.emitido_em) < now() - interval '7 days'
                     and (x.ip_hash is not null or x.device_hash is not null)
                   order by x.emitido_em
                   limit v_limite
                     for update skip locked);
  get diagnostics v_uploads = row_count;

  -- Foto e cupom: só o HMAC do IP (o aparelho serve ao conflito de interesse e à conta ligada). `skip locked`: o job
  -- não espera a moderação nem o envio, e pega a linha na próxima execução.
  update private.receipt_photos f
     set ip_hash = null
   where f.id in (select x.id
                    from private.receipt_photos x
                   where x.ip_hash is not null and x.created_at < now() - interval '7 days'
                   order by x.created_at
                   limit v_limite
                     for update skip locked);
  get diagnostics v_fotos = row_count;

  update public.receipts r
     set ip_hash = null
   where r.id in (select x.id
                    from public.receipts x
                   where x.ip_hash is not null and x.created_at < now() - interval '7 days'
                   order by x.created_at
                   limit v_limite
                     for update skip locked);
  get diagnostics v_cupons = row_count;

  return v_uploads + v_fotos + v_cupons;
end
$$;
revoke execute on function private.reter_uploads(integer) from public, anon, authenticated, service_role;
comment on function private.reter_uploads(integer) is
  'Job (pg_cron, diário): apaga o HMAC do IP (e, no upload, o aparelho) de uploads, fotos e cupons com mais de 7 dias.';

-- =====================================================================================================================
-- 2. Registros de acesso: 6 meses (Marco Civil, art. 15)
-- =====================================================================================================================
-- Um pedido de guarda por prazo maior (art. 15, § 2º) suspende este job: desagendar `baly_reter_acessos` antes.
create function private.reter_acessos(p_limite integer)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_total integer;
begin
  delete from private.access_logs a
   where a.id in (select x.id
                    from private.access_logs x
                   where x.ocorrido_em < now() - interval '6 months'
                   order by x.ocorrido_em
                   limit least(greatest(coalesce(p_limite, 10000), 1), 100000)
                     for update skip locked);
  get diagnostics v_total = row_count;
  return v_total;
end
$$;
revoke execute on function private.reter_acessos(integer) from public, anon, authenticated, service_role;
comment on function private.reter_acessos(integer) is
  'Job (pg_cron, de hora em hora): apaga, em lotes, os registros de acesso com mais de 6 meses (Marco Civil, art. 15).';

-- =====================================================================================================================
-- 3. Agendamentos (UTC). Com o mesmo nome, cron.schedule atualiza o job em vez de duplicar.
-- =====================================================================================================================
select cron.schedule('baly_limpar_contadores', '*/5 * * * *', 'select public.limpar_contadores_srv(25000)');
select cron.schedule('baly_reter_acessos', '25 * * * *', 'select private.reter_acessos(50000)');
