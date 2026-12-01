-- estoque_indice_repetido (01/12/2026, S-28): a estoque_por_item criou `redemptions_created_idx`, igual ao
-- `redemptions_created_at_idx` que a migração resumo (12/11) já tinha criado em `redemptions (created_at)`. O
-- Performance Advisor acusou o índice duplicado. A `stock_pace` segue usando o da resumo.
set lock_timeout = '5s';

drop index if exists public.redemptions_created_idx;
