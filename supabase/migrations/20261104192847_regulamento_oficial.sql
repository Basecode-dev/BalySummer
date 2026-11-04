-- Regulamento oficial "Baly Energia Boa Sempre Volta" (PDF de 2026; spec S-09, frente R1; decisões do responsável de
-- 04/11/2026): catálogo do Anexo I com os pontos da cláusula 6.2, período de compras e fim do cadastro (4.1, 4.2, 12.6),
-- NF-e modelo 55 além da NFC-e (3.1), recusa do envio quando o participante já tem 200 pontos aprovados (6.6, 7.1),
-- limite diário só contra abuso (100), regras públicas novas, versão do regulamento (D13) e a página oficial da NF-e
-- na moderação.
--
-- O crédito limitado a 200 na aprovação, as faixas automáticas e os impedidos são da frente R2 (`brindes_por_faixa`),
-- que também insere `max_pontos_cpf` (as duas com `on conflict do nothing`).

-- =====================================================================================================================
-- 1. Catálogo do Anexo I (6.1, 6.2, 6.7, 6.8; Anexo I §1 a §6) e respostas da Promotora de 04/11/2026
-- =====================================================================================================================
-- Os 9 SKUs provisórios (06/10) saem da campanha sem ser apagados: há cupons de teste com eles e o histórico precisa
-- do nome. O regulamento não tem produto acelerador nem fardo (os pontos são por unidade, 6.3).
update public.products
   set ativo = false, acelerador = false, updated_at = now()
 where sku in ('trad', 'trad2', 'trop', 'limao', 'mel', 'cer', 'zero', 'kids', 'fardo');
update public.products set acelerador = false, updated_at = now() where acelerador;

-- As 81 apresentações do Anexo I, mais 3 da resposta da Promotora em 04/11/2026. Pontos por unidade (6.2, com o
-- Anexo I §6.2 a §6.4): Tradicional, com ou sem açúcar, em qualquer apresentação, e Limão = 3; outros sabores em lata
-- de 250 ou 473 ml = 2, em 1 L ou 2 L = 1; Pro e Free = 2 (Free Tradicional 473 ml = 2, §6.3).
-- Resposta da Promotora em 04/11/2026 (registrada pelo responsável):
--   - "Baly Limão" com açúcar existe só em 2 L e vale 3 pontos, como o Limão Sem Açúcar (que segue como no Anexo I);
--   - Baly Kids (Anexo I §5): todos os sabores valem 2 pontos e o Kids Limão, 3. A lista de sabores não veio: entram
--     duas entradas ativas, "Baly Kids (demais sabores)" e "Baly Kids Limão", e o auditor confere o sabor na foto. O
--     Anexo I não indica embalagem do Kids: vale a do Kids provisório (200 ml);
--   - funcionários podem participar (nada muda no cupom).
-- SKU = sabor, `_sa` (sem açúcar) e tamanho; `pro_`, `free_` e `kids_` na frente das linhas Pro, Free e Kids. Ordem por
-- linha (100 Tradicionais, 200 Sem Açúcar, 300 Pro, 400 Free, 500 Kids), sabor na ordem do Anexo e tamanho. Alerta de
-- quantidade alta (A11): 12 unidades, como nos provisórios.
insert into public.products (sku, nome, embalagem, pontos, qtd_alerta, ordem) values
  ('trad_250',                'Baly Tradicional',                    '250 ml', 3, 12, 101),
  ('trad_473',                'Baly Tradicional',                    '473 ml', 3, 12, 102),
  ('trad_2l',                 'Baly Tradicional',                    '2 L',    3, 12, 103),
  ('trop_250',                'Baly Tropical',                       '250 ml', 2, 12, 104),
  ('trop_473',                'Baly Tropical',                       '473 ml', 2, 12, 105),
  ('trop_2l',                 'Baly Tropical',                       '2 L',    1, 12, 106),
  ('maca_verde_250',          'Baly Maçã Verde',                     '250 ml', 2, 12, 107),
  ('maca_verde_473',          'Baly Maçã Verde',                     '473 ml', 2, 12, 108),
  ('maca_verde_2l',           'Baly Maçã Verde',                     '2 L',    1, 12, 109),
  ('melancia_250',            'Baly Melancia',                       '250 ml', 2, 12, 110),
  ('melancia_473',            'Baly Melancia',                       '473 ml', 2, 12, 111),
  ('melancia_2l',             'Baly Melancia',                       '2 L',    1, 12, 112),
  ('morango_pessego_250',     'Baly Morango e Pêssego',              '250 ml', 2, 12, 113),
  ('morango_pessego_473',     'Baly Morango e Pêssego',              '473 ml', 2, 12, 114),
  ('morango_pessego_2l',      'Baly Morango e Pêssego',              '2 L',    1, 12, 115),
  ('coco_acai_250',           'Baly Coco e Açaí',                    '250 ml', 2, 12, 116),
  ('coco_acai_473',           'Baly Coco e Açaí',                    '473 ml', 2, 12, 117),
  ('coco_acai_2l',            'Baly Coco e Açaí',                    '2 L',    1, 12, 118),
  ('tadaly_473',              'Baly Tadaly',                         '473 ml', 2, 12, 119),
  ('tadaly_2l',               'Baly Tadaly',                         '2 L',    1, 12, 120),
  ('uva_verde_250',           'Baly Uva Verde',                      '250 ml', 2, 12, 121),
  ('uva_verde_473',           'Baly Uva Verde',                      '473 ml', 2, 12, 122),
  ('uva_verde_2l',            'Baly Uva Verde',                      '2 L',    1, 12, 123),
  ('abacaxi_hortela_250',     'Baly Abacaxi com Hortelã',            '250 ml', 2, 12, 124),
  ('abacaxi_hortela_473',     'Baly Abacaxi com Hortelã',            '473 ml', 2, 12, 125),
  ('abacaxi_hortela_2l',      'Baly Abacaxi com Hortelã',            '2 L',    1, 12, 126),
  ('amora_hortela_473',       'Baly Amora com Hortelã',              '473 ml', 2, 12, 127),
  ('freegells_473',           'Baly Freegells',                      '473 ml', 2, 12, 128),
  ('summer_loko_473',         'Baly Summer Loko',                    '473 ml', 2, 12, 129),
  ('celebre_floripa_250',     'Baly Celebre Floripa',                '250 ml', 2, 12, 130),
  ('celebre_champanhe_250',   'Baly Celebre Champanhe',              '250 ml', 2, 12, 131),
  ('celebre_caipirinha_250',  'Baly Celebre Caipirinha',             '250 ml', 2, 12, 132),
  ('redragon_473',            'Baly Redragon',                       '473 ml', 2, 12, 133),
  ('limao_2l',                'Baly Limão',                          '2 L',    3, 12, 134),
  ('trad_sa_250',             'Baly Tradicional Sem Açúcar',         '250 ml', 3, 12, 201),
  ('trad_sa_473',             'Baly Tradicional Sem Açúcar',         '473 ml', 3, 12, 202),
  ('trad_sa_1l',              'Baly Tradicional Sem Açúcar',         '1 L',    3, 12, 203),
  ('trad_sa_2l',              'Baly Tradicional Sem Açúcar',         '2 L',    3, 12, 204),
  ('trop_sa_250',             'Baly Tropical Sem Açúcar',            '250 ml', 2, 12, 205),
  ('trop_sa_473',             'Baly Tropical Sem Açúcar',            '473 ml', 2, 12, 206),
  ('trop_sa_1l',              'Baly Tropical Sem Açúcar',            '1 L',    1, 12, 207),
  ('maca_verde_sa_250',       'Baly Maçã Verde Sem Açúcar',          '250 ml', 2, 12, 208),
  ('maca_verde_sa_473',       'Baly Maçã Verde Sem Açúcar',          '473 ml', 2, 12, 209),
  ('maca_verde_sa_1l',        'Baly Maçã Verde Sem Açúcar',          '1 L',    1, 12, 210),
  ('melancia_sa_250',         'Baly Melancia Sem Açúcar',            '250 ml', 2, 12, 211),
  ('melancia_sa_473',         'Baly Melancia Sem Açúcar',            '473 ml', 2, 12, 212),
  ('melancia_sa_1l',          'Baly Melancia Sem Açúcar',            '1 L',    1, 12, 213),
  ('morango_pessego_sa_250',  'Baly Morango e Pêssego Sem Açúcar',   '250 ml', 2, 12, 214),
  ('morango_pessego_sa_473',  'Baly Morango e Pêssego Sem Açúcar',   '473 ml', 2, 12, 215),
  ('morango_pessego_sa_1l',   'Baly Morango e Pêssego Sem Açúcar',   '1 L',    1, 12, 216),
  ('coco_acai_sa_250',        'Baly Coco e Açaí Sem Açúcar',         '250 ml', 2, 12, 217),
  ('coco_acai_sa_473',        'Baly Coco e Açaí Sem Açúcar',         '473 ml', 2, 12, 218),
  ('coco_acai_sa_1l',         'Baly Coco e Açaí Sem Açúcar',         '1 L',    1, 12, 219),
  ('uva_verde_sa_250',        'Baly Uva Verde Sem Açúcar',           '250 ml', 2, 12, 220),
  ('uva_verde_sa_473',        'Baly Uva Verde Sem Açúcar',           '473 ml', 2, 12, 221),
  ('uva_verde_sa_1l',         'Baly Uva Verde Sem Açúcar',           '1 L',    1, 12, 222),
  ('abacaxi_hortela_sa_250',  'Baly Abacaxi com Hortelã Sem Açúcar', '250 ml', 2, 12, 223),
  ('abacaxi_hortela_sa_473',  'Baly Abacaxi com Hortelã Sem Açúcar', '473 ml', 2, 12, 224),
  ('abacaxi_hortela_sa_1l',   'Baly Abacaxi com Hortelã Sem Açúcar', '1 L',    1, 12, 225),
  ('amora_hortela_sa_250',    'Baly Amora com Hortelã Sem Açúcar',   '250 ml', 2, 12, 226),
  ('amora_hortela_sa_473',    'Baly Amora com Hortelã Sem Açúcar',   '473 ml', 2, 12, 227),
  ('summer_loko_sa_250',      'Baly Summer Loko Sem Açúcar',         '250 ml', 2, 12, 228),
  ('summer_loko_sa_473',      'Baly Summer Loko Sem Açúcar',         '473 ml', 2, 12, 229),
  ('summer_loko_sa_1l',       'Baly Summer Loko Sem Açúcar',         '1 L',    1, 12, 230),
  ('limao_sa_250',            'Baly Limão Sem Açúcar',               '250 ml', 3, 12, 231),
  ('limao_sa_473',            'Baly Limão Sem Açúcar',               '473 ml', 3, 12, 232),
  ('limao_sa_1l',             'Baly Limão Sem Açúcar',               '1 L',    3, 12, 233),
  ('jabuticaba_sa_250',       'Baly Jabuticaba Sem Açúcar',          '250 ml', 2, 12, 234),
  ('jabuticaba_sa_473',       'Baly Jabuticaba Sem Açúcar',          '473 ml', 2, 12, 235),
  ('jabuticaba_sa_1l',        'Baly Jabuticaba Sem Açúcar',          '1 L',    1, 12, 236),
  ('bergamota_sa_250',        'Baly Bergamota Sem Açúcar',           '250 ml', 2, 12, 237),
  ('bergamota_sa_473',        'Baly Bergamota Sem Açúcar',           '473 ml', 2, 12, 238),
  ('bergamota_sa_1l',         'Baly Bergamota Sem Açúcar',           '1 L',    1, 12, 239),
  ('cereja_sa_250',           'Baly Cereja Sem Açúcar',              '250 ml', 2, 12, 240),
  ('cereja_sa_473',           'Baly Cereja Sem Açúcar',              '473 ml', 2, 12, 241),
  ('cereja_sa_1l',            'Baly Cereja Sem Açúcar',              '1 L',    1, 12, 242),
  ('cereja_sa_2l',            'Baly Cereja Sem Açúcar',              '2 L',    1, 12, 243),
  ('pro_trop_250',            'Baly Pro Tropical',                   '250 ml', 2, 12, 301),
  ('pro_morango_pessego_250', 'Baly Pro Morango e Pêssego',          '250 ml', 2, 12, 302),
  ('pro_banana_250',          'Baly Pro Banana',                     '250 ml', 2, 12, 303),
  ('free_trad_473',           'Baly Free Tradicional',               '473 ml', 2, 12, 401),
  ('free_maca_verde_473',     'Baly Free Maçã Verde',                '473 ml', 2, 12, 402),
  ('kids_sabores_200',        'Baly Kids (demais sabores)',          '200 ml', 2, 12, 501),
  ('kids_limao_200',          'Baly Kids Limão',                     '200 ml', 3, 12, 502);

-- =====================================================================================================================
-- 2. Período, fim do cadastro, teto por CPF, versão do regulamento e página da NF-e (só por migração)
-- =====================================================================================================================
-- A chave só traz ano e mês: compras de 1 a 4/11/2026 passam nela, e o auditor recusa pelo dia na foto ("fora do
-- período").
update public.settings
   set valor = '"2026-11-05"', updated_at = now(),
       descricao = 'Primeiro dia de compra válido (regulamento 4.1). A chave só traz o mês: o dia é conferido na foto.'
 where chave = 'compras_inicio';
update public.settings
   set valor = '"2027-02-28"', updated_at = now(),
       descricao = 'Último dia de compra válido (regulamento 4.1).'
 where chave = 'compras_fim';
update public.settings
   set valor = '"2026-11-05"', updated_at = now(),
       descricao = 'Versão vigente do regulamento: o PDF oficial de 05/11/2026 (D13). Mudar pede novo aceite.'
 where chave = 'versao_regulamento';
-- Decisão do responsável de 04/11/2026: o regulamento não tem limite por dia; o limite fica só contra abuso de
-- requisições, em 100 cupons por participante por dia (São Paulo). O teto da faixa sobe de 50 para 1.000.
update public.settings
   set maximo = 1000, valor = '100', updated_at = now(),
       descricao = 'Máximo de cupons por participante por dia, no fuso de São Paulo, contando os reenvios. Só proteção '
                   'contra abuso de requisições (o regulamento não tem limite por dia; decisão de 04/11/2026).'
 where chave = 'max_cupons_dia';

insert into public.settings (chave, valor, tipo, aceita_nulo, minimo, maximo, inteiro, formato, descricao) values
  ('cadastro_fim', '"2027-02-28T23:59:59-03:00"', 'string', false, null, null, false,
   '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$',
   'Fim do cadastro de cupons, com o fuso (regulamento 4.1 e 12.6). Depois dele, nada de chave, foto ou envio novos; '
   'o reenvio de cupom cadastrado no prazo continua (4.3).'),
  ('consulta_nfe_url',
   '"https://www.nfe.fazenda.gov.br/portal/consultaRecaptcha.aspx?tipoConsulta=resumo&tipoConteudo=7PhJ+gAVw2g="',
   'string', false, null, null, false, '^https://[a-z0-9.-]+\.[a-z]{2,}(/[^[:space:]]*)?$',
   'Página pública de consulta da NF-e (modelo 55) para o auditor: "Consultar NF-e" do Portal Nacional da NF-e '
   '(https://www.nfe.fazenda.gov.br/portal, menu Consultas; acesso em 04/11/2026). A NFC-e usa a consulta da UF.');
insert into public.settings (chave, valor, tipo, aceita_nulo, minimo, maximo, inteiro, descricao) values
  ('max_pontos_cpf', '200', 'number', false, 1, 100000, true,
   'Teto de pontos por CPF na campanha inteira (regulamento 2.4, 6.6 e 6.9).')
on conflict (chave) do nothing;

-- =====================================================================================================================
-- 3. Chave: NF-e modelo 55 além da NFC-e, com o tpEmis de cada modelo
-- =====================================================================================================================
-- Mesma assinatura e mesma ordem de regras (vetores-chave.json): formato, DV, UF, DV do CNPJ, modelo, tpEmis, número,
-- mês 01 a 12, período, futuro. tpEmis pelo MOC (campo B22, como reproduzido na NT 2021.002): NF-e 1 (normal),
-- 2 (FS-IA), 3 (regime especial NFF), 4 (EPEC), 5 (FS-DA), 6 (SVC-AN) e 7 (SVC-RS); NFC-e 1, 9 (off-line) e 4 (EPEC,
-- "a critério da UF"). O 9 é só da NFC-e.
create or replace function private.nfce_problem(p_chave text, p_inicio date, p_fim date, p_hoje date)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_mes     integer;
  v_emissao date;
  v_modelo  text;
  v_tpemis  text;
begin
  if p_chave is null or p_chave !~ '^[0-9]{6}[A-Z0-9]{12}[0-9]{26}$' then
    return 'key_invalid_format';
  end if;
  if private.nfce_dv(left(p_chave, 43)) <> substr(p_chave, 44, 1)::integer then
    return 'key_invalid_dv';
  end if;
  if private.uf_do_codigo(left(p_chave, 2)) is null then
    return 'key_invalid_uf';
  end if;
  if not private.cnpj_dv_ok(substr(p_chave, 7, 14)) then
    return 'key_invalid_cnpj';
  end if;
  v_modelo := substr(p_chave, 21, 2);
  if v_modelo not in ('55', '65') then
    return 'key_invalid_model';
  end if;
  v_tpemis := substr(p_chave, 35, 1);
  if (v_modelo = '55' and v_tpemis not in ('1', '2', '3', '4', '5', '6', '7'))
     or (v_modelo = '65' and v_tpemis not in ('1', '4', '9')) then
    return 'key_invalid_tpemis';
  end if;
  if substr(p_chave, 26, 9)::bigint = 0 then
    return 'key_invalid_number';
  end if;
  v_mes := substr(p_chave, 5, 2)::integer;
  if v_mes not between 1 and 12 then
    return 'key_invalid_format';
  end if;
  -- A chave só traz ano e mês: vale o mês inteiro do início, do fim e de hoje.
  v_emissao := make_date(2000 + substr(p_chave, 3, 2)::integer, v_mes, 1);
  if v_emissao < make_date(extract(year from p_inicio)::integer, extract(month from p_inicio)::integer, 1)
     or v_emissao > make_date(extract(year from p_fim)::integer, extract(month from p_fim)::integer, 1) then
    return 'key_out_of_period';
  end if;
  if v_emissao > make_date(extract(year from p_hoje)::integer, extract(month from p_hoje)::integer, 1) then
    return 'key_future_month';
  end if;
  return null;
end
$$;

-- 'nfe' (55) ou 'nfce' (65), para a moderação. Nulo para outro modelo (a chave gravada já passou pela regra acima).
create function private.modelo_do_documento(p_chave text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case substr(p_chave, 21, 2) when '55' then 'nfe' when '65' then 'nfce' end;
$$;

-- =====================================================================================================================
-- 4. Fim do cadastro e teto por CPF (auxiliares do envio)
-- =====================================================================================================================
-- Depois de cadastro_fim (data e hora com fuso), nenhum documento novo (12.6).
create function private.cadastro_encerrado()
returns boolean
language sql
stable
set search_path = ''
as $$
  select now() > (private.setting('cadastro_fim') #>> '{}')::timestamptz;
$$;

-- Cupom que o participante ainda pode reenviar (as mesmas condições do resubmit_receipt): reprovado por motivo com
-- reenvio, que não é reenvio e ainda não foi reenviado. Depois do prazo, só ele justifica uma URL de foto (4.3).
create function private.tem_reenvio_pendente(p_user_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1
                   from public.receipts r
                   join public.rejection_reasons m on m.id = r.rejection_reason_id
                  where r.user_id = p_user_id
                    and r.status = 'reprovado'
                    and m.permite_reenvio
                    and r.reenvio_de is null
                    and not exists (select 1 from public.receipts n where n.reenvio_de = r.id));
$$;

-- Pontos aprovados (o acumulado do livro-razão, já descontados os estornos) no teto da campanha (6.6). Os pontos em
-- análise não contam: o excedente de quem passa de 200 numa aprovação é cortado no crédito (frente R2).
create function private.limite_campanha_atingido(p_user_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select b.acumulado from public.balances b where b.user_id = p_user_id), 0)
         >= (private.setting('max_pontos_cpf') #>> '{}')::integer;
$$;

-- =====================================================================================================================
-- 5. Conferir a chave, URL de foto e envio: recusas devolvidas por prazo e por teto
-- =====================================================================================================================
create or replace function public.check_receipt_key(p_user_id uuid, p_session_id uuid, p_access_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_problema text;
  v_chave    char(44);
  v_perfil   boolean;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  -- Regulamento 12.6 e 6.6: fim do cadastro e teto de 200 pontos aprovados (devolvidos, antes de olhar a chave).
  if private.cadastro_encerrado() then
    return jsonb_build_object('ok', false, 'motivo', 'cadastro_encerrado');
  end if;
  if private.limite_campanha_atingido(p_user_id) then
    return jsonb_build_object('ok', false, 'motivo', 'limite_campanha');
  end if;
  -- Contra varredura de chaves: 30 por hora por participante (recusa devolvida, para a contagem ficar gravada).
  if not private.contar('chave:' || p_user_id::text, (private.setting('chave_limite_hora') #>> '{}')::integer,
                        interval '1 hour') then
    return jsonb_build_object('ok', false, 'motivo', 'rate_limited', 'aguarde_s', private.aguarde_janela(interval '1 hour'));
  end if;

  v_perfil := exists (select 1 from public.profiles p where p.id = p_user_id);
  v_problema := private.chave_problema(p_access_key);
  if v_problema is not null then
    -- Fora do formato a chave não cabe na tabela; as demais tentativas viram sinal para a equipe.
    if v_problema <> 'key_invalid_format' and v_perfil then
      insert into private.key_attempts (access_key, user_id, resultado)
      values (p_access_key, p_user_id,
              case when v_problema in ('key_out_of_period', 'key_future_month') then 'fora_do_periodo' else 'invalida' end);
    end if;
    return jsonb_build_object('ok', false, 'motivo', v_problema);
  end if;

  -- Ocupada por qualquer cupom, inclusive um reprovado do próprio participante: o reenvio é pelo protocolo (S5).
  v_chave := p_access_key;
  if exists (select 1 from public.receipts r where r.access_key = v_chave) then
    if v_perfil then
      insert into private.key_attempts (access_key, user_id, resultado) values (v_chave, p_user_id, 'duplicada');
    end if;
    return jsonb_build_object('ok', false, 'motivo', 'key_already_used');
  end if;

  -- UF, CNPJ, mês e modelo o serviço tira da própria chave; daqui só sai o que o banco sabe (S-05).
  return jsonb_build_object('ok', true) || private.nome_loja(substr(v_chave, 7, 14));
end
$$;

create or replace function public.issue_upload(p_user_id uuid, p_session_id uuid, p_ip_hash text, p_device_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id        uuid := gen_random_uuid();
  v_path      text;
  v_expira    timestamptz;
  v_ok_conta  boolean;
  v_ok_ip     boolean;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if coalesce(p_ip_hash, '') !~ '^[0-9a-f]{64}$' or (p_device_hash is not null and p_device_hash !~ '^[0-9a-f]{64}$') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  -- Só participante (a foto fica na pasta do perfil). A conta bloqueada é barrada no envio (S-04).
  if not exists (select 1 from public.profiles p where p.id = p_user_id and p.anonimizado_em is null) then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  if (private.setting('modo_instabilidade') #>> '{}')::boolean then
    raise exception 'service_paused';
  end if;
  -- Regulamento 12.6: depois do fim do cadastro, foto só para reenviar um cupom cadastrado no prazo (4.3). Devolvida,
  -- antes de contar no limite.
  if private.cadastro_encerrado() then
    if not private.tem_reenvio_pendente(p_user_id) then
      return jsonb_build_object('ok', false, 'motivo', 'cadastro_encerrado');
    end if;
  end if;

  -- 20 por participante e 60 por IP por hora; a contagem fica gravada mesmo na recusa (devolvida). O IP só conta
  -- depois que a conta passou: quem insiste além das 20 dele não gasta a cota de quem divide o IP (CGNAT do celular).
  v_ok_conta := private.contar('upload:' || p_user_id::text,
                               (private.setting('upload_limite_hora') #>> '{}')::integer, interval '1 hour');
  v_ok_ip := false;
  if v_ok_conta then
    v_ok_ip := private.contar('upload_ip:' || p_ip_hash,
                              (private.setting('upload_limite_ip_hora') #>> '{}')::integer, interval '1 hour');
  end if;
  if not v_ok_ip then
    return jsonb_build_object('ok', false, 'motivo', 'rate_limited', 'aguarde_s', private.aguarde_janela(interval '1 hour'));
  end if;

  v_path := p_user_id::text || '/' || v_id::text || '.jpg';
  v_expira := now() + make_interval(mins => (private.setting('upload_validade_min') #>> '{}')::integer);
  insert into private.uploads_emitidos (id, user_id, path, ip_hash, device_hash, expira_em)
  values (v_id, p_user_id, v_path, p_ip_hash, p_device_hash, v_expira);

  -- O serviço assina a URL do bucket cupons-upload com este caminho; o tamanho máximo é o de foto_max_bytes.
  return jsonb_build_object('ok', true, 'id', v_id, 'path', v_path, 'expira_em', v_expira);
end
$$;

-- Do cliente vêm só a chave, os itens (sku, qtd), os `foto_id` emitidos pelo servidor e o `idem`.
create or replace function public.submit_receipt(p_user_id uuid, p_session_id uuid, p_access_key text, p_items jsonb,
                                                 p_foto_ids uuid[], p_idem uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_preparo  jsonb;
  v_problema text;
  v_chave    char(44);
  v_fotos    bigint[];
  v_itens    jsonb;
  v_soma     integer;
  v_teto     integer;
  v_pontos   integer;
  v_id       bigint;
begin
  v_preparo := private.cupom_preparar(p_user_id, p_session_id, p_idem);
  if v_preparo ? 'existente' then
    return v_preparo -> 'existente';
  end if;

  -- Regulamento 12.6 e 6.6, depois da idempotência (o mesmo idem de um envio feito no prazo devolve o mesmo cupom) e
  -- sob a trava do participante: fim do cadastro e teto de 200 pontos aprovados. Devolvidas, sem gravar nada.
  if private.cadastro_encerrado() then
    return jsonb_build_object('ok', false, 'motivo', 'cadastro_encerrado');
  end if;
  if private.limite_campanha_atingido(p_user_id) then
    return jsonb_build_object('ok', false, 'motivo', 'limite_campanha');
  end if;

  -- 4. Chave: regras 1 a 8 e ocupação. Ocupada → recusa devolvida, para a tentativa ficar registrada.
  v_problema := private.chave_problema(p_access_key);
  if v_problema is not null then
    raise exception using message = v_problema;
  end if;
  v_chave := p_access_key;
  if exists (select 1 from public.receipts r where r.access_key = v_chave) then
    insert into private.key_attempts (access_key, user_id, resultado) values (v_chave, p_user_id, 'duplicada');
    return jsonb_build_object('ok', false, 'motivo', 'key_already_used');
  end if;

  -- 5 e 6.
  v_fotos := private.cupom_fotos(p_user_id, p_foto_ids);
  v_itens := private.cupom_itens(p_items);
  select sum((i.item ->> 'qtd')::integer * (i.item ->> 'pontos_unit')::integer)::integer into v_soma
    from jsonb_array_elements(v_itens) as i (item);
  v_teto := (private.setting('max_pontos_cupom') #>> '{}')::integer;
  v_pontos := case when v_teto is null then v_soma else least(v_soma, v_teto) end;

  -- 7.
  v_id := private.cupom_gravar(p_user_id, v_preparo ->> 'status', v_chave, v_itens, v_pontos, v_fotos, p_idem, null);

  -- AC-28: os pontos do cupom são exatamente os dos itens gravados (com o teto).
  if v_pontos is distinct from (select case when v_teto is null then sum(i.pontos) else least(sum(i.pontos), v_teto) end
                                  from public.receipt_items i where i.receipt_id = v_id) then
    raise exception 'points_mismatch';
  end if;
  return private.cupom_resposta(v_id);
end
$$;

-- =====================================================================================================================
-- 6. Regras públicas: fim do cadastro, teto por CPF e modelos aceitos (S-09 item 5)
-- =====================================================================================================================
-- Nunca devolve parâmetros do risco ou da amostra, captcha_ativo nem modo_instabilidade.
create or replace function public.regras_publicas()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'max_pontos_cupom', private.setting('max_pontos_cupom'),
    'max_cupons_dia', private.setting('max_cupons_dia'),
    'max_fotos_cupom', private.setting('max_fotos_cupom'),
    'foto_max_bytes', private.setting('foto_max_bytes'),
    'prazo_analise_h', private.setting('prazo_analise_h'),
    'compras_inicio', private.setting('compras_inicio'),
    'compras_fim', private.setting('compras_fim'),
    'cadastro_fim', private.setting('cadastro_fim'),
    'max_pontos_cpf', private.setting('max_pontos_cpf'),
    -- Os modelos que private.nfce_problem aceita (NFC-e 65 e NF-e 55).
    'modelos_aceitos', '["nfce", "nfe"]'::jsonb,
    'idade_minima', private.setting('idade_minima'),
    'suporte_url', private.setting('suporte_url'),
    'termos', jsonb_build_object('regulamento', private.setting('versao_regulamento'),
                                 'privacidade', private.setting('versao_privacidade')));
$$;

-- =====================================================================================================================
-- 7. Moderação: o modelo do documento e a página oficial dele (frente M; só estes dois campos mudam)
-- =====================================================================================================================
-- `moderacao ver`: o cupom para análise. O CPF vai cifrado só ao serviço (que decifra, mascara e descarta). Nunca:
-- caminho da foto, URL do QR, e-mail, celular, endereço, aparelho, IP nem a situação na SEFAZ. NF-e → consulta do
-- Portal Nacional da NF-e (consulta_nfe_url); NFC-e → consulta da UF, como antes.
create or replace function public.receipt_for_review(p_user_id uuid, p_session_id uuid, p_id bigint)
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
      'modelo', private.modelo_do_documento(v_r.access_key),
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
        'url', case when private.modelo_do_documento(v_r.access_key) = 'nfe'
                    then private.setting('consulta_nfe_url') #>> '{}'
                    else (select c.url from private.consulta_uf c where c.uf = v_r.uf) end,
        'resultado', v_r.pagina_resultado),
      'reservado_ate', v_r.claimed_until)
      from public.profiles p
      join auth.users u on u.id = p.id
     where p.id = v_r.user_id);
end
$$;
