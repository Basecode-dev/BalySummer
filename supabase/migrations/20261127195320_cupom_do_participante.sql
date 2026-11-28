-- cupom_do_participante (S-23, P-347 e P-348, 27/11/2026, decisões do responsável): o participante que recebia no sino
-- "Cupom reprovado: O cupom não foi aprovado na análise." não sabia qual cupom era. Desde a `recusa_unica` (10/11), o
-- aviso de recusa era o único aviso de cupom sem o protocolo. Agora:
--
--   1. o aviso guarda o cupom (`notifications.receipt_id`), para o "Ver mais" do sino abrir a tela do cupom;
--   2. a recusa grava o aviso com o cupom e o protocolo no texto (`private.notify_cupom` e `private.texto_da_recusa`);
--   3. o sino devolve o protocolo do cupom de cada aviso (`notifications_list`, campo `cupom`), e o histórico diz qual
--      cupom tem o "Ver mais" (`historico_cupons`, campo `ver_mais`: antes do `aplicar`, nem o sino nem o histórico
--      levam à tela nova);
--   4. os avisos de recusa já existentes ganham o cupom e o protocolo, sem voltar a "não lido"
--      (`private.ligar_avisos_de_recusa`, chamada aqui; roda sobre dados reais na produção: decisão 3 do responsável),
--      e a recusa que ainda corria com a definição antiga no `aplicar` é ligada na hora (`private.ligar_recusa_em_curso`);
--   5. o participante lê o próprio cupom (`receipt_for_owner`), com o caminho só da foto em uso, que o servidor
--      assina e descarta. O motivo real da recusa continua fora (a S-24 cria o motivo interno, só da equipe).
--
-- Funções novas, D34: `security definer`, `search_path = ''`; a leitura é executável só por `service_role` e confere a
-- sessão no banco; as auxiliares de private, ninguém de fora. As funções que já existem e só ganham um trecho são
-- alteradas pela troca do texto da definição vigente, conferindo que o trecho aparece uma vez só (como a
-- envio_por_pessoa).
set lock_timeout = '5s';

-- =====================================================================================================================
-- 1. O cupom do aviso
-- =====================================================================================================================
-- Coluna nova sem valor padrão: só metadado, sem regravar a tabela. Entra no `grant select` da tabela inteira ao
-- `authenticated`, com a RLS do dono (o participante só vê os próprios avisos).
alter table public.notifications add column receipt_id bigint references public.receipts (id) on delete cascade;
comment on column public.notifications.receipt_id is
  'Cupom do aviso (S-23: a recusa; o sino mostra "Ver mais" para a tela do cupom). Nulo nos outros avisos. O `link` '
  'continua só para o rastreio (https externo, S-16).';
create index notifications_receipt_idx on public.notifications (receipt_id) where receipt_id is not null;

-- Como `private.notify`, com o cupom. Nome novo e sem `default`: um overload de `notify` deixaria ambíguas as chamadas
-- de 4 argumentos que já existem.
create function private.notify_cupom(p_user_id uuid, p_tipo text, p_titulo text, p_texto text, p_receipt_id bigint)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, tipo, titulo, texto, receipt_id)
  values (p_user_id, p_tipo, p_titulo, p_texto, p_receipt_id);
$$;

-- O texto do aviso de recusa. Com o motivo genérico da `recusa_unica`, o protocolo entra na frase; com um motivo antigo
-- (anteriores a 10/11), o protocolo vem antes do motivo, que mantém a instrução que trazia ("envie uma nova foto…").
create function private.texto_da_recusa(p_id bigint, p_motivo text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_motivo = 'O cupom não foi aprovado na análise.'
              then 'O cupom C-' || p_id || ' não foi aprovado na análise.'
              else 'Cupom C-' || p_id || ': ' || p_motivo end;
$$;
comment on function private.texto_da_recusa(bigint, text) is
  'Texto do aviso de recusa (S-23): "O cupom C-<id> não foi aprovado na análise." com o motivo genérico; '
  '"Cupom C-<id>: <motivo>" com um motivo antigo.';

-- =====================================================================================================================
-- 2. A recusa e o sino
-- =====================================================================================================================
-- Troca um trecho da definição vigente de uma função, conferindo que ele aparece exatamente uma vez. Só desta migração.
create function private.s23_trocar(p_funcao regprocedure, p_de text, p_para text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_def text := pg_get_functiondef(p_funcao);
  v_n   integer := (char_length(v_def) - char_length(replace(v_def, p_de, ''))) / char_length(p_de);
begin
  if v_n <> 1 then
    raise exception 'cupom_do_participante: % tem % ocorrência(s) do trecho (esperada 1): %', p_funcao, v_n,
      left(p_de, 80);
  end if;
  execute replace(v_def, p_de, p_para);
end
$$;

-- A recusa: o aviso com o cupom e o protocolo no texto (o resto da decisão não muda; o papel é o da gestao_audita).
select private.s23_trocar('public.review_receipt(uuid, uuid, bigint, text, integer, jsonb, text)'::regprocedure,
  $t$perform private.notify(v_dono, 'cupom_reprovado', 'Cupom reprovado', v_motivo.texto);$t$,
  $t$-- S-23: com o cupom (o "Ver mais" do sino) e o protocolo no texto.
  perform private.notify_cupom(v_dono, 'cupom_reprovado', 'Cupom reprovado',
                               private.texto_da_recusa(p_id, v_motivo.texto), p_id);$t$);

-- O sino: o protocolo do cupom de cada aviso (nulo nos avisos sem cupom).
select private.s23_trocar('public.notifications_list(uuid, uuid, bigint, integer)'::regprocedure,
  $t$'em', x.created_at, 'link', x.link)$t$,
  $t$'em', x.created_at, 'link', x.link,
                                               -- S-23: o cupom do aviso, para o "Ver mais".
                                               'cupom', 'C-' || x.receipt_id)$t$);
select private.s23_trocar('public.notifications_list(uuid, uuid, bigint, integer)'::regprocedure,
  $t$n.lida, n.created_at, n.link$t$,
  $t$n.lida, n.created_at, n.link, n.receipt_id$t$);

-- O histórico: o recusado tem o "Ver mais" para a tela do cupom. O campo é desta migração: antes do `aplicar`, ele não
-- vem e a linha fica sem o link (o site pode subir antes sem levar a um "não encontrado" do próprio cupom).
select private.s23_trocar('public.historico_cupons(uuid, uuid, timestamptz, bigint, integer, bigint)'::regprocedure,
  $t$'pode_corrigir', x.status = 'devolvido' and not private.cadastro_encerrado())$t$,
  $t$'pode_corrigir', x.status = 'devolvido' and not private.cadastro_encerrado(),
           -- S-23: o recusado tem a tela do cupom ("Ver mais").
           'ver_mais', x.status = 'reprovado')$t$);

drop function private.s23_trocar(regprocedure, text, text);

-- =====================================================================================================================
-- 3. Os avisos de recusa que já existem
-- =====================================================================================================================
-- Toda versão da `review_receipt` grava o aviso e a auditoria `cupom_reprovado` na mesma transação, então
-- `notifications.created_at = audit_log.at` (o `now()` da transação). O aviso sem cupom é ligado ao cupom da auditoria
-- daquele instante, do mesmo dono, quando há exatamente um casamento: uma auditoria só para o aviso e um aviso só da
-- pessoa naquele instante (dois cupons recusados na mesma transação ficam como estão). Não usa `receipts.reviewed_at`:
-- a devolução de um recusado o zera, e o cupom corrigido pode ser recusado de novo. Grava o cupom e troca o texto pelo
-- `texto_da_recusa`; `lida` não muda. Idempotente: só olha avisos ainda sem cupom. Devolve quantos ligou.
create function private.ligar_avisos_de_recusa()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_n integer;
begin
  with casados as (
    select n.id, min(r.id) as receipt_id
      from public.notifications n
      -- audit_log_at_idx (at) e a chave de receipts.
      join public.audit_log a
        on a.at = n.created_at and a.acao = 'cupom_reprovado' and a.entidade = 'receipts'
      join public.receipts r
        on r.id = case when a.entidade_id ~ '^[1-9][0-9]{0,17}$' then a.entidade_id::bigint end
       and r.user_id = n.user_id
     where n.tipo = 'cupom_reprovado' and n.receipt_id is null
       -- notifications_user_idx (user_id, created_at): outro aviso de recusa da pessoa no mesmo instante.
       and not exists (select 1 from public.notifications o
                        where o.user_id = n.user_id and o.created_at = n.created_at and o.tipo = 'cupom_reprovado'
                          and o.id <> n.id)
     group by n.id
    having count(*) = 1)
  update public.notifications n
     set receipt_id = c.receipt_id, texto = private.texto_da_recusa(c.receipt_id, n.texto)
    from casados c
   where n.id = c.id
     -- O limite do texto do aviso (os motivos têm até 200 caracteres; aqui só por garantia).
     and char_length(private.texto_da_recusa(c.receipt_id, n.texto)) <= 500;
  get diagnostics v_n = row_count;
  return v_n;
end
$$;
comment on function private.ligar_avisos_de_recusa() is
  'S-23: liga cada aviso cupom_reprovado sem cupom ao cupom da auditoria da mesma transação (exatamente um casamento), '
  'com o protocolo no texto; lida não muda. Idempotente. Devolve quantos ligou.';

select private.ligar_avisos_de_recusa();

-- A recusa em curso no `aplicar`: uma chamada da `review_receipt` que começou antes do commit desta migração continua
-- com a definição antiga (o plpgsql compila a função no início da chamada). Ela pode já ter travado o cupom e esperar,
-- no `update` dele, as travas desta migração; com o commit, segue e grava o aviso pelo `private.notify`, sem o cupom e
-- sem o protocolo, depois da ligação acima (que não roda de novo). Este gatilho liga esse aviso na hora: a recusa grava
-- o cupom (`status`, `reviewed_at = now()`) antes do aviso, na mesma transação. Exatamente um casamento, senão o aviso
-- fica como está. A recusa nova já grava o cupom (`notify_cupom`) e não o dispara.
create function private.ligar_recusa_em_curso()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_ids bigint[];
begin
  -- receipts_reviewed_at_idx (reviewed_at).
  select array_agg(r.id) into v_ids
    from public.receipts r
   where r.reviewed_at = now() and r.user_id = new.user_id and r.status = 'reprovado';
  if cardinality(v_ids) = 1 and char_length(private.texto_da_recusa(v_ids[1], new.texto)) <= 500 then
    new.receipt_id := v_ids[1];
    new.texto := private.texto_da_recusa(v_ids[1], new.texto);
  end if;
  return new;
end
$$;
comment on function private.ligar_recusa_em_curso() is
  'S-23: liga ao cupom o aviso cupom_reprovado que nasce sem ele (a recusa que corria com a definição antiga da '
  'review_receipt no aplicar), pelo cupom recusado na mesma transação (exatamente um), com o protocolo no texto.';
create trigger notifications_recusa_em_curso
  before insert on public.notifications
  for each row
  when (new.tipo = 'cupom_reprovado' and new.receipt_id is null)
  execute function private.ligar_recusa_em_curso();

-- =====================================================================================================================
-- 4. O cupom do participante
-- =====================================================================================================================
-- `cupom ver` na tela do cupom: o cupom do próprio participante (de outro dono ou inexistente responde igual). A loja,
-- a emissão, os pontos da tela e as regras de reenvio e de correção vêm da linha do histórico (`historico_cupons`),
-- para a tela e o histórico nunca divergirem. O caminho é só o da foto em uso e só vai ao servidor, que assina a URL e
-- o descarta. Nunca: sinais, risco, página oficial, reserva, quem decidiu, a justificativa da gestão nem o motivo
-- interno.
create function public.receipt_for_owner(p_user_id uuid, p_session_id uuid, p_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_r    public.receipts;
  v_h    jsonb;
  v_foto text;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into v_r from public.receipts r where r.id = p_id and r.user_id = p_user_id;
  if not found then
    raise exception 'receipt_not_found' using errcode = 'P0002';
  end if;
  v_h := public.historico_cupons(p_user_id, p_session_id, null, null, 1, p_id) -> 'itens' -> 0;
  -- A foto substituída na correção fica no cupom com `ordem` nula.
  select f.path into v_foto
    from private.receipt_photos f
   where f.receipt_id = p_id and f.user_id = p_user_id and f.ordem is not null
   order by f.ordem
   limit 1;

  return jsonb_build_object(
    'id', v_r.id,
    'protocolo', 'C-' || v_r.id,
    'status', v_r.status,
    'loja', v_h -> 'loja',
    'cnpj', v_r.cnpj,
    'uf', v_r.uf,
    'emissao', v_h -> 'emissao',
    'serie', v_r.serie,
    'numero', v_r.numero,
    'enviado_em', v_r.created_at,
    'decidido_em', v_r.reviewed_at,
    'pontos', v_h -> 'pontos',
    'pontos_declarados', v_r.pontos_declarados,
    'pontos_aprovados', v_r.pontos_aprovados,
    'pontos_creditados', v_r.pontos_creditados,
    'corrigido', v_r.corrigido,
    'itens', (select coalesce(jsonb_agg(jsonb_build_object('sku', i.sku, 'nome', pr.nome, 'embalagem', pr.embalagem,
                                                           'qtd', i.qtd, 'qtd_aprovada', i.qtd_aprovada,
                                                           'pontos', i.pontos)
                                        order by i.id), '[]'::jsonb)
                from public.receipt_items i join public.products pr on pr.sku = i.sku
               where i.receipt_id = p_id),
    -- O motivo que o participante já recebia no aviso (rejection_reasons.texto), só no recusado.
    'motivo', case when v_r.status = 'reprovado' then v_h -> 'motivo' end,
    -- A devolução (S-14), com o texto do motivo e as datas; o prazo só enquanto devolvido.
    'devolucao', (select jsonb_build_object('motivo', d.motivo, 'texto', private.texto_da_devolucao(d.motivo),
                                            'devolvido_em', d.devolvido_em, 'corrigido_em', d.corrigido_em,
                                            'ate', v_h #> '{devolucao,ate}')
                    from private.receipt_returns d where d.receipt_id = p_id),
    'pode_reenviar', v_h -> 'pode_reenviar',
    'pode_corrigir', v_h -> 'pode_corrigir',
    'foto_caminho', v_foto);
end
$$;

-- =====================================================================================================================
-- 5. Quem executa: só o servidor; as auxiliares de private, ninguém de fora
-- =====================================================================================================================
revoke all on function public.receipt_for_owner(uuid, uuid, bigint) from public, anon, authenticated;
revoke all on function private.notify_cupom(uuid, text, text, text, bigint) from public, anon, authenticated;
revoke all on function private.texto_da_recusa(bigint, text) from public, anon, authenticated;
revoke all on function private.ligar_avisos_de_recusa() from public, anon, authenticated;
revoke all on function private.ligar_recusa_em_curso() from public, anon, authenticated;
grant execute on function public.receipt_for_owner(uuid, uuid, bigint) to service_role;
