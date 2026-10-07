-- `private.nfce_problem` estava marcada como IMMUTABLE, mas usava `date_trunc` sobre data, que passa por
-- `timestamptz` e depende do fuso da sessão (STABLE). O resultado era o mesmo em qualquer fuso, mas a marcação estava
-- errada (linter do banco). O primeiro dia do mês agora sai de `make_date`, que é de fato imutável.
create or replace function private.nfce_problem(p_chave text, p_inicio date, p_fim date)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_mes     integer;
  v_emissao date;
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
  -- Só NFC-e (modelo 65). SAT e MFE foram extintos; NF-e modelo 55 depende da pergunta R13.
  if substr(p_chave, 21, 2) <> '65' then
    return 'key_invalid_model';
  end if;
  v_mes := substr(p_chave, 5, 2)::integer;
  if v_mes not between 1 and 12 then
    return 'key_invalid_format';
  end if;
  -- A chave só traz ano e mês da emissão: vale o mês inteiro do início e do fim do período.
  v_emissao := make_date(2000 + substr(p_chave, 3, 2)::integer, v_mes, 1);
  if v_emissao < make_date(extract(year from p_inicio)::integer, extract(month from p_inicio)::integer, 1)
     or v_emissao > make_date(extract(year from p_fim)::integer, extract(month from p_fim)::integer, 1) then
    return 'key_out_of_period';
  end if;
  return null;
end
$$;
