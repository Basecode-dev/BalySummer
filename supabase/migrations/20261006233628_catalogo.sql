-- Catálogo: produtos participantes e seus pontos, lojas, produtos de resgate e motivos de reprovação.
-- BRIEFING §6, D14 (pontos editáveis, congelados no cupom) e D16; plano §5.3 (motivos) e §5.5 (resgate).

-- =====================================================================================================================
-- 1. Produtos participantes
-- =====================================================================================================================
create table public.products (
  sku         text primary key check (sku ~ '^[a-z][a-z0-9_]{1,30}$'),
  nome        text not null check (char_length(nome) between 2 and 80),
  embalagem   text not null check (char_length(embalagem) between 1 and 40),
  pontos      integer not null check (pontos between 1 and 1000),
  -- Limite do detector "Quantidade alta" para este produto (plano §5.9; A11).
  qtd_alerta  integer not null check (qtd_alerta between 1 and 99),
  -- Mostra o selo "2×" (produto acelerador). O valor em si está em `pontos`.
  acelerador  boolean not null default false,
  ativo       boolean not null default true,
  imagem_path text,
  ordem       integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
comment on table public.products is
  'Produtos Baly que pontuam. Os pontos são editáveis pela gestão e ficam congelados em cada cupom no envio (D14).';

alter table public.products enable row level security;

-- Catálogo é público. Produto inativo continua legível: o histórico de cupons antigos precisa do nome.
create policy products_select on public.products
  for select to anon, authenticated
  using (true);

-- Fora do GRANT: qtd_alerta (limite interno do antifraude).
grant select (sku, nome, embalagem, pontos, acelerador, ativo, imagem_path, ordem)
  on public.products to anon, authenticated;

create table public.product_points_history (
  id            bigint generated always as identity primary key,
  sku           text not null references public.products (sku),
  pontos_antes  integer not null,
  pontos_depois integer not null,
  alterado_por  uuid references auth.users (id) on delete set null,
  at            timestamptz not null default now()
);
create index product_points_history_sku_idx on public.product_points_history (sku, at desc);
create index product_points_history_alterado_por_idx on public.product_points_history (alterado_por);

create trigger product_points_history_no_update_delete
  before update or delete on public.product_points_history
  for each row execute function private.forbid_change();
create trigger product_points_history_no_truncate
  before truncate on public.product_points_history
  for each statement execute function private.forbid_change();

alter table public.product_points_history enable row level security;

create policy product_points_history_select on public.product_points_history
  for select to authenticated
  using ((select private.has_role('gestao')));

grant select on public.product_points_history to authenticated;

-- Altera os pontos de um produto. Cupons já enviados não mudam: o valor deles foi congelado no envio.
create function public.set_product_points(p_sku text, p_pontos integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_antes integer;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not private.has_role('gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_pontos is null or p_pontos not between 1 and 1000 then
    raise exception 'invalid_points' using errcode = '22023';
  end if;

  select pontos into v_antes from public.products where sku = p_sku for update;
  if not found then
    raise exception 'product_not_found' using errcode = 'P0002';
  end if;
  if v_antes = p_pontos then
    return;
  end if;

  update public.products set pontos = p_pontos, updated_at = now() where sku = p_sku;

  insert into public.product_points_history (sku, pontos_antes, pontos_depois, alterado_por)
  values (p_sku, v_antes, p_pontos, (select auth.uid()));

  perform private.audit('pontos_do_produto_alterados', 'products', p_sku,
                        jsonb_build_object('antes', v_antes, 'depois', p_pontos));
end
$$;
grant execute on function public.set_product_points(text, integer) to authenticated;

-- =====================================================================================================================
-- 2. Lojas (cache do nome por CNPJ, preenchido por job; V24) e lista opcional de lojas (O10)
-- =====================================================================================================================
-- CNPJ alfanumérico (M1): 12 caracteres [0-9A-Z] + 2 dígitos verificadores.
create table private.stores (
  cnpj              text primary key check (cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$'),
  razao_social      text,
  uf                text check (uf ~ '^[A-Z]{2}$'),
  cidade            text,
  fonte             text,
  pendente_consulta boolean not null default true,
  tentativas        integer not null default 0,
  atualizado_em     timestamptz,
  created_at        timestamptz not null default now()
);
create index stores_pendentes_idx on private.stores (created_at) where pendente_consulta;
alter table private.stores enable row level security;

create table private.stores_allowlist (
  cnpj text primary key check (cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$'),
  nome text not null,
  uf   text check (uf ~ '^[A-Z]{2}$')
);
alter table private.stores_allowlist enable row level security;

-- =====================================================================================================================
-- 3. Produtos de resgate
-- =====================================================================================================================
create table public.reward_products (
  id            bigint generated always as identity primary key,
  nome          text not null check (char_length(nome) between 2 and 80),
  faixa_pontos  integer not null check (faixa_pontos > 0),
  -- Modelo definido pela faixa ou escolhido pelo participante: nunca sorteado (BRIEFING §1).
  modelo        text not null check (char_length(modelo) between 2 and 80),
  -- Valor de mercado, para a exportação fiscal (V33).
  valor_mercado numeric(10, 2) check (valor_mercado >= 0),
  imagem_path   text,
  estoque_total integer not null check (estoque_total >= 0),
  -- Unidades comprometidas com resgates não cancelados (inclui as já entregues).
  reservado     integer not null default 0 check (reservado >= 0),
  entregue      integer not null default 0 check (entregue >= 0),
  ativo         boolean not null default true,
  ordem         integer not null default 0,
  created_at    timestamptz not null default now(),
  -- O que a tela mostra, sem expor as quantidades internas a quem não está logado.
  disponivel    integer generated always as (estoque_total - reservado) stored,
  estado        text generated always as (
    case
      when estoque_total - reservado <= 0 then 'esgotado'
      when (estoque_total - reservado) * 100 < estoque_total * 8 then 'ultimas_unidades'
      else 'disponivel'
    end
  ) stored,
  constraint reward_products_estoque_nao_negativo check (estoque_total - reservado >= 0),
  constraint reward_products_entregue_ate_reservado check (entregue <= reservado)
);
comment on table public.reward_products is
  'Produtos de resgate e estoque. O estoque só muda dentro das funções de resgate, sob trava.';

create index reward_products_faixa_idx on public.reward_products (faixa_pontos) where ativo;

alter table public.reward_products enable row level security;

create policy reward_products_select on public.reward_products
  for select to anon, authenticated
  using (true);

-- Quem não está logado vê só o estado ("Disponível", "Últimas unidades", "Esgotado"); logado, também a quantidade.
-- Fora do GRANT: valor_mercado, estoque_total, reservado, entregue.
grant select (id, nome, faixa_pontos, modelo, imagem_path, ativo, ordem, estado)
  on public.reward_products to anon, authenticated;
grant select (disponivel) on public.reward_products to authenticated;

-- =====================================================================================================================
-- 4. Motivos de reprovação
-- =====================================================================================================================
create table public.rejection_reasons (
  id              smallint generated always as identity primary key,
  texto           text not null unique check (char_length(texto) between 5 and 200),
  -- O mesmo participante pode reenviar a mesma chave (plano §5.3).
  permite_reenvio boolean not null,
  -- A conta fica sinalizada para a equipe.
  sinaliza_conta  boolean not null default false,
  ativo           boolean not null default true,
  ordem           integer not null default 0
);

alter table public.rejection_reasons enable row level security;

create policy rejection_reasons_select on public.rejection_reasons
  for select to authenticated
  using (true);

-- Fora do GRANT: sinaliza_conta (não revelar ao participante que a conta foi sinalizada).
grant select (id, texto, permite_reenvio, ativo, ordem) on public.rejection_reasons to authenticated;

-- =====================================================================================================================
-- 5. Dados iniciais
-- =====================================================================================================================
-- Produtos e pontos provisórios do protótipo (R1/R2), autorizados pelo responsável em 06/10/2026. Os definitivos
-- entram pelo painel. Limite de alerta inicial: 12 unidades, 4 fardos (A11).
insert into public.products (sku, nome, embalagem, pontos, qtd_alerta, acelerador, ordem) values
  ('trad',  'Baly Tradicional',       '473 ml',     1, 12, false, 1),
  ('trad2', 'Baly Tradicional',       '2 L',        3, 12, false, 2),
  ('trop',  'Baly Tropical',          '473 ml',     1, 12, false, 3),
  ('limao', 'Baly Limão',             '473 ml',     2, 12, true,  4),
  ('mel',   'Baly Melancia',          '473 ml',     1, 12, false, 5),
  ('cer',   'Baly Cereja',            '473 ml',     1, 12, false, 6),
  ('zero',  'Baly Zero Açúcar',       '473 ml',     1, 12, false, 7),
  ('kids',  'Baly Kids',              '200 ml',     1, 12, false, 8),
  ('fardo', 'Fardo Baly Tradicional', '6 × 473 ml', 6, 4,  false, 9);

-- Os 4 motivos do protótipo, com as regras de reenvio do plano §5.3 (A6).
insert into public.rejection_reasons (texto, permite_reenvio, sinaliza_conta, ordem) values
  ('Foto ilegível: envie uma nova foto com o cupom inteiro.', true,  false, 1),
  ('Itens declarados não conferem com o cupom.',              true,  false, 2),
  ('Cupom fora do período da campanha.',                      false, false, 3),
  ('Suspeita de fraude: imagem repetida ou adulterada.',      false, true,  4);
