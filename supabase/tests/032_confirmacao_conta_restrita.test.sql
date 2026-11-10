-- P-247 (decisão do responsável, 05/11/2026): a confirmação do resgate recusa, como a logística (`private.dono_liberado`)
-- e o `redeem` antigo, a conta sinalizada (`account_flagged`), a bloqueada ou impedida (`account_blocked`, inclusive o
-- CPF que entrou na lista depois da concessão) e o modo instabilidade (`service_paused`). Recusada, nada muda: o brinde
-- continua `disponivel`, sem endereço nem prazo, e nada entra na fila de e-mails. A conta liberada confirma normalmente.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem: R1 a R4 participantes com um brinde `disponivel` cada, numa faixa de teste inativa.
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('e6000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('conta-restrita:' || p, 'sha256'), 'hex');
$$;
-- Cifra fictícia no formato do `cripto/` (v1:iv:cifra:tag), sem endereço dentro.
create function pg_temp.cifra(p text) returns text language sql immutable as $$
  select 'v1:aXY=:' || encode(convert_to(p, 'UTF8'), 'base64') || ':dGFn';
$$;

update public.settings set valor = 'false' where chave = 'modo_instabilidade';

insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 'restrita-' || n || '@teste.local', now() from generate_series(1, 4) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem)
select pg_temp.u(n), 'Restrita Sintética ' || n, pg_temp.h('cpf-' || n), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo',
       'teste'
  from generate_series(1, 4) as n;
create temp table s (n integer primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s select n, pg_temp.u(n), tests.sessao(pg_temp.u(n)) from generate_series(1, 4) as n;

insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo)
values ('Faixa Restrita', 98320, 'Modelo Restrito', 10, 10, false);
create temp table b (n integer primary key, id bigint not null) on commit drop;
insert into b
select s.n, private.conceder_brinde(s.uid, w.id, w.nome, w.faixa_pontos, s.uid)
  from s cross join public.reward_products w
 where w.nome = 'Faixa Restrita' and w.created_at = now();

create function pg_temp.confirmar(p integer) returns jsonb language sql as $$
  select public.confirm_redemption(s.uid, s.sid, b.id, pg_temp.cifra('end-' || p), pg_temp.h('end-' || p), false, 'v1:Y2Vs:Y2VsdWxhcg==:dGFn', 'SP')
    from s join b using (n) where s.n = p;
$$;
create function pg_temp.status(p integer) returns text language sql as $$
  select d.status from public.redemptions d join b on b.id = d.id where b.n = p;
$$;
create function pg_temp.fila(p integer) returns bigint language sql as $$
  select count(*) from private.email_saida e where e.user_id = pg_temp.u(p);
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Recusas
-- ---------------------------------------------------------------------------------------------------------------------
update public.profiles set status = 'sinalizado' where id = pg_temp.u(1);
select throws_ok($$ select pg_temp.confirmar(1) $$, '42501', 'account_flagged',
                 'conta sinalizada não confirma o resgate (como a logística, P-247)');

-- O CPF entrou na lista de impedidos depois da concessão (regra do regulamento vale para o que muda depois).
insert into private.staff_impedidos (cpf_hash, origem) values (pg_temp.h('cpf-2'), 'teste');
select throws_ok($$ select pg_temp.confirmar(2) $$, '42501', 'account_blocked',
                 'CPF que entrou nos impedidos depois da concessão não confirma o resgate');

update public.profiles set status = 'bloqueado' where id = pg_temp.u(4);
select throws_ok($$ select pg_temp.confirmar(4) $$, '42501', 'account_blocked', 'conta bloqueada continua recusada');
update public.profiles set status = 'ativo' where id = pg_temp.u(4);

update public.settings set valor = 'true' where chave = 'modo_instabilidade';
select throws_ok($$ select pg_temp.confirmar(3) $$, 'P0001', 'service_paused',
                 'no modo instabilidade a confirmação para, como o resgate antigo');
update public.settings set valor = 'false' where chave = 'modo_instabilidade';

-- Recusada, nada muda.
select is(pg_temp.status(1), 'disponivel', 'o brinde da conta sinalizada continua disponível');
select is(pg_temp.status(2), 'disponivel', 'o brinde do CPF impedido continua disponível');
select is(pg_temp.status(3), 'disponivel', 'o brinde do modo instabilidade continua disponível');
select is((select count(*) from public.redemptions d join b on b.id = d.id
            where b.n in (1, 2, 3) and (d.endereco_enc is not null or d.prazo_postagem_ate is not null)),
          0::bigint, 'nenhuma recusa gravou endereço nem prazo');
select is((select sum(pg_temp.fila(n)) from generate_series(1, 3) as n), 0::numeric,
          'nenhuma recusa pôs e-mail na fila');

-- ---------------------------------------------------------------------------------------------------------------------
-- Controle: a conta liberada confirma normalmente
-- ---------------------------------------------------------------------------------------------------------------------
select is(pg_temp.confirmar(3) ->> 'status', 'solicitado', 'fora do modo instabilidade, a mesma conta confirma');
select is(pg_temp.confirmar(4) ->> 'status', 'solicitado', 'a conta desbloqueada confirma');
select is(pg_temp.fila(4), 1::bigint, 'a confirmação liberada põe o e-mail na fila');

select * from finish();
rollback;
