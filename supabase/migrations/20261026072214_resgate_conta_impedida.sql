-- Resgate de conta que ficou impedida depois do pedido (Dia 5, revisão do banco; S-02, regra 2; S-07).
--
-- O `redeem` recusa a conta impedida (CPF na lista de funcionários da Baly ou de alguém da equipe, inclusive
-- revogado), mas a conferência e o avanço pela logística só olhavam `sinalizado` e `bloqueado`: um resgate
-- `solicitado` de um CPF que entrou na lista depois podia ser conferido e entregue. A regra do regulamento vale para o
-- que muda depois do cadastro. Agora `private.dono_liberado` também recusa a conta impedida, com o mesmo código neutro
-- do `redeem` (`account_blocked`, que o serviço já traduz para `conta_restrita`). Cancelar continua permitido.
create or replace function private.dono_liberado(p_user uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
begin
  -- Ordem de travas: perfil (for share), antes do resgate.
  select p.status into v_status from public.profiles p where p.id = p_user for share;
  if v_status = 'sinalizado' then
    raise exception 'account_flagged' using errcode = '42501';
  end if;
  if v_status = 'bloqueado' or private.conta_impedida(p_user) then
    raise exception 'account_blocked' using errcode = '42501';
  end if;
end
$$;
comment on function private.dono_liberado(uuid) is
  'Logística (conferir e avançar): recusa conta sinalizada (account_flagged), bloqueada ou impedida (account_blocked).';
