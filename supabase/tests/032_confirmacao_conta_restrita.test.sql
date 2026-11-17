-- P-247 (decisão do responsável, 05/11/2026), na regulamento_vs3 (S-12, 17/11): a confirmação do resgate saiu e o
-- brinde vai sozinho para a conferência quando o perfil fica com endereço e celular. A liberação automática segue as
-- recusas que a confirmação tinha, como a logística (`private.dono_liberado`): a conta sinalizada, a bloqueada e a
-- impedida (inclusive o CPF que entrou na lista depois da concessão) não têm o brinde liberado. Recusada, nada muda: o
-- brinde continua `disponivel`, sem endereço nem prazo, e nada entra na fila de e-mails. O modo instabilidade não
-- segura a liberação (a edição do perfil nunca parou nele, e o brinde não teria outra chance de sair). A conta
-- liberada tem o brinde liberado normalmente.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem: R1 a R4 participantes com o celular no perfil (sem endereço) e um brinde `disponivel` cada, numa faixa de
-- teste inativa.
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
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem, telefone_enc, uf)
select pg_temp.u(n), 'Restrita Sintética ' || n, pg_temp.h('cpf-' || n), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo',
       'teste', pg_temp.cifra('cel-' || n), 'SP'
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

-- O endereço completa o perfil: devolve quantos brindes foram liberados.
create function pg_temp.completar(p integer) returns text language sql as $$
  select public.set_profile_address(s.uid, s.sid, pg_temp.cifra('end-' || p), pg_temp.h('end-' || p)) ->> 'brindes_liberados'
    from s where s.n = p;
$$;
create function pg_temp.status(p integer) returns text language sql stable as $$
  select d.status from public.redemptions d join b on b.id = d.id where b.n = p;
$$;
create function pg_temp.fila(p integer) returns bigint language sql stable as $$
  select count(*) from private.email_saida e where e.user_id = pg_temp.u(p);
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Recusas
-- ---------------------------------------------------------------------------------------------------------------------
update public.profiles set status = 'sinalizado' where id = pg_temp.u(1);
select is(pg_temp.completar(1), '0', 'conta sinalizada: o perfil completo não libera o brinde (como a logística, P-247)');

-- O CPF entrou na lista de impedidos depois da concessão (regra do regulamento vale para o que muda depois).
insert into private.staff_impedidos (cpf_hash, origem) values (pg_temp.h('cpf-2'), 'teste');
select is(pg_temp.completar(2), '0', 'CPF que entrou nos impedidos depois da concessão: o brinde não é liberado');

update public.profiles set status = 'bloqueado' where id = pg_temp.u(4);
select throws_ok($$ select pg_temp.completar(4) $$, '42501', 'account_blocked', 'conta bloqueada nem edita o perfil');
update public.profiles set status = 'ativo' where id = pg_temp.u(4);

-- Recusada, nada muda.
select is(pg_temp.status(1), 'disponivel', 'o brinde da conta sinalizada continua aguardando');
select is(pg_temp.status(2), 'disponivel', 'o brinde do CPF impedido continua aguardando');
select is(pg_temp.status(4), 'disponivel', 'o brinde da conta bloqueada continua aguardando');
select is((select count(*) from public.redemptions d join b on b.id = d.id
            where b.n in (1, 2, 4) and (d.endereco_enc is not null or d.prazo_postagem_ate is not null)),
          0::bigint, 'nenhuma recusa gravou endereço nem prazo no brinde');
select is((select count(*) from public.notifications n where n.user_id in (pg_temp.u(1), pg_temp.u(2)) and n.tipo = 'brinde_liberado'),
          0::bigint, 'nenhuma recusa avisou liberação no sino');

-- ---------------------------------------------------------------------------------------------------------------------
-- Controle: a conta liberada tem o brinde liberado normalmente
-- ---------------------------------------------------------------------------------------------------------------------
update public.settings set valor = 'true' where chave = 'modo_instabilidade';
select is(pg_temp.completar(3), '1', 'no modo instabilidade, a conta liberada tem o brinde liberado (a edição do perfil não para)');
update public.settings set valor = 'false' where chave = 'modo_instabilidade';
select is(pg_temp.completar(4), '1', 'a conta desbloqueada tem o brinde liberado');
select is(pg_temp.status(4), 'solicitado', 'liberado, o brinde vai para a conferência');
select is((select sum(pg_temp.fila(n)) from generate_series(1, 4) as n), 0::numeric,
          'nenhum e-mail na fila: o fluxo do brinde só avisa no sino (regulamento_vs3)');

select * from finish();
rollback;
