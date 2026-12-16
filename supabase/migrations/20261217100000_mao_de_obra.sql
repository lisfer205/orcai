-- =============================================================================
-- Orçaí — etapa 2: mão de obra
--
-- Cada tarefa fica numa apropriação e é de um de dois jeitos:
--   equipe  = horas por função e mês (histograma)
--   servico = quantidade × preço do serviço
--
-- Conta do histograma (a mesma da planilha do Now 111):
--   custo da hora    = salário × encargos ÷ (dias do mês × horas do dia)
--   pessoas no mês   = horas da função no mês ÷ horas de uma pessoa, para cima
--                      (uma queda de um mês só mantém a equipe; dá para ajustar à mão)
--   equipe           = pessoas × salário × encargos
--   valor da tarefa  = equipe × custo das horas da tarefa ÷ custo de todas as horas
--   ociosidade       = equipe − custo de todas as horas
-- O mês é guardado como número (1 = primeiro mês): mudar o início leva tudo junto.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Base única
-- -----------------------------------------------------------------------------
create table funcoes_padrao (
  id       serial primary key,
  nome     text not null check (length(trim(nome)) > 0),
  ordem    smallint not null default 0,
  salario  numeric check (salario >= 0),
  encargos numeric not null default 1 check (encargos between 1 and 5),      -- fator sobre o salário: 1,80 = +80%
  ativo    boolean not null default true
);
create unique index funcao_padrao_unica on funcoes_padrao (normalizar(nome));

create table servicos (
  id        serial primary key,
  nome      text not null check (length(trim(nome)) > 0),
  unidade   text not null check (length(trim(unidade)) > 0),     -- o que se conta: PAVIMENTO, M³ ESCAVADO…
  preco     numeric check (preco >= 0),
  mes_preco date references incc,
  ativo     boolean not null default true,
  constraint preco_precisa_de_mes check (preco is null or mes_preco is not null)
);
create unique index servico_nome_unico on servicos (normalizar(nome));

create table tarefas_padrao (
  id                    serial primary key,
  apropriacao_padrao_id int not null references apropriacoes_padrao on delete cascade,
  nome                  text not null check (length(trim(nome)) > 0),
  unidade               text not null default 'VERBA',           -- nome do parâmetro, ou VERBA
  obs                   text,                                    -- produtividade de referência
  ordem                 double precision not null default 0,
  ativo                 boolean not null default true
);
create index on tarefas_padrao (apropriacao_padrao_id);

create function preparar_base_mo() returns trigger
language plpgsql set search_path = public as $$
begin
  new.nome := regexp_replace(trim(new.nome), '\s+', ' ', 'g');
  if tg_table_name <> 'funcoes_padrao' then
    new.unidade := upper(regexp_replace(trim(new.unidade), '\s+', ' ', 'g'));
  end if;
  return new;
end $$;
create trigger preparar before insert or update on funcoes_padrao for each row execute function preparar_base_mo();
create trigger preparar before insert or update on servicos       for each row execute function preparar_base_mo();
create trigger preparar before insert or update on tarefas_padrao for each row execute function preparar_base_mo();

-- -----------------------------------------------------------------------------
-- Na obra
-- -----------------------------------------------------------------------------
alter table revisoes
  add column horas_dia numeric  not null default 8.8 check (horas_dia > 0 and horas_dia <= 24),
  add column dias_mes  numeric  not null default 22  check (dias_mes > 0 and dias_mes <= 31),
  add column mo_inicio date check (extract(day from mo_inicio) = 1),
  add column mo_meses  smallint not null default 24  check (mo_meses between 1 and 84);

create table funcoes (
  id         serial primary key,
  revisao_id int not null references revisoes on delete cascade,
  nome       text not null check (length(trim(nome)) > 0),
  ordem      smallint not null default 0,
  salario    numeric check (salario >= 0),
  encargos   numeric not null default 1 check (encargos between 1 and 5)
);
create unique index funcao_unica on funcoes (revisao_id, normalizar(nome));

create table tarefas (
  id             serial primary key,
  revisao_id     int not null references revisoes on delete cascade,
  apropriacao_id int not null references apropriacoes on delete cascade,
  ordem          double precision not null default 0,
  nome           text not null check (length(trim(nome)) > 0),
  forma          text not null default 'equipe' check (forma in ('equipe', 'servico')),
  unidade        text,
  qtd_param_id   int references parametros,       -- quantidade ligada a um parâmetro da obra
  qtd_texto      text,                            -- ou digitada (aceita conta)
  qtd            numeric check (qtd >= 0),
  servico_id     int references servicos,
  preco          numeric check (preco > 0),       -- preço só desta obra; vazio = o do serviço
  preco_motivo   text,
  obs            text,
  origem         text,
  alterado_em    timestamptz not null default now(),
  alterado_por   uuid references usuarios on delete set null,
  constraint uma_quantidade check (qtd_param_id is null or qtd_texto is null)
);
create index on tarefas (apropriacao_id);
create index on tarefas (revisao_id);

create table tarefa_horas (
  tarefa_id   int not null references tarefas on delete cascade,
  funcao_id   int not null references funcoes,
  mes         smallint not null check (mes >= 1),
  revisao_id  int not null references revisoes on delete cascade,
  horas_texto text not null,
  horas       numeric not null check (horas > 0),
  primary key (tarefa_id, funcao_id, mes)
);
create index on tarefa_horas (revisao_id);
create index on tarefa_horas (funcao_id);

-- pessoas decididas à mão; sem linha aqui vale a conta
create table equipe_ajustes (
  funcao_id  int not null references funcoes on delete cascade,
  mes        smallint not null check (mes >= 1),
  revisao_id int not null references revisoes on delete cascade,
  pessoas    smallint not null check (pessoas between 0 and 500),
  primary key (funcao_id, mes)
);
create index on equipe_ajustes (revisao_id);

create function preparar_funcao() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then new.revisao_id := old.revisao_id; end if;
  new.nome := regexp_replace(trim(new.nome), '\s+', ' ', 'g');
  return new;
end $$;
create trigger preparar before insert or update on funcoes for each row execute function preparar_funcao();

create function preparar_tarefa() returns trigger
language plpgsql set search_path = public as $$
begin
  new.revisao_id := (select revisao_id from apropriacoes where id = new.apropriacao_id);
  if tg_op = 'UPDATE' and new.revisao_id <> old.revisao_id then
    raise exception 'A tarefa não pode mudar de obra.';
  end if;
  new.nome := upper(regexp_replace(trim(new.nome), '\s+', ' ', 'g'));
  new.qtd_texto := nullif(trim(new.qtd_texto), '');
  new.qtd := calcular(new.qtd_texto);
  if new.qtd < 0 then raise exception 'A quantidade não pode ser negativa.'; end if;
  perform conferir_parametro(new.qtd_param_id, new.revisao_id);
  new.unidade := nullif(upper(regexp_replace(trim(new.unidade), '\s+', ' ', 'g')), '');
  if new.unidade is null then
    new.unidade := coalesce((select nome from parametros where id = new.qtd_param_id), (select unidade from servicos where id = new.servico_id), 'VERBA');
  end if;
  new.preco_motivo := nullif(trim(new.preco_motivo), '');
  if new.preco is null then
    new.preco_motivo := null;
  elsif new.servico_id is not null and new.preco_motivo is null then
    raise exception 'Para usar um preço diferente da base, escreva o motivo.';
  end if;
  new.alterado_em := now(); new.alterado_por := auth.uid();
  return new;
end $$;
create trigger preparar before insert or update on tarefas for each row execute function preparar_tarefa();

create function preparar_mes() returns trigger
language plpgsql set search_path = public as $$
declare
  v_funcao int;
  v_meses int;
begin
  select f.revisao_id, r.mo_meses into v_funcao, v_meses
    from funcoes f join revisoes r on r.id = f.revisao_id where f.id = new.funcao_id;
  if tg_table_name = 'tarefa_horas' then
    new.revisao_id := (select revisao_id from tarefas where id = new.tarefa_id);
    new.horas_texto := trim(new.horas_texto);
    new.horas := calcular(new.horas_texto);
    if new.revisao_id is distinct from v_funcao then raise exception 'Esta função é de outra obra ou revisão.'; end if;
  else
    new.revisao_id := v_funcao;
  end if;
  if new.mes > v_meses then
    raise exception 'O mês % está fora do período da mão de obra (% meses).', new.mes, v_meses;
  end if;
  return new;
end $$;
create trigger preparar before insert or update on tarefa_horas   for each row execute function preparar_mes();
create trigger preparar before insert or update on equipe_ajustes for each row execute function preparar_mes();

-- o registro do histórico passa a dizer também a tarefa e a função
create or replace function registrar_historico() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_linha jsonb := to_jsonb(coalesce(new, old));
begin
  if auth.uid() is null then return coalesce(new, old); end if;
  if tg_op = 'UPDATE' and to_jsonb(new) = to_jsonb(old) then return new; end if;
  insert into historico (tabela, registro_id, acao, antes, depois)
  values (
    tg_table_name,
    coalesce(v_linha ->> 'id', concat_ws(':', v_linha ->> 'usuario_id', v_linha ->> 'revisao_id', v_linha ->> 'obra_id',
                                              v_linha ->> 'insumo_id', v_linha ->> 'permissao', v_linha ->> 'tarefa_id',
                                              v_linha ->> 'funcao_id', v_linha ->> 'mes')),
    lower(tg_op),
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;

create trigger hist after insert or update or delete on funcoes_padrao for each row execute function registrar_historico();
create trigger hist after insert or update or delete on servicos       for each row execute function registrar_historico();
create trigger hist after insert or update or delete on tarefas_padrao for each row execute function registrar_historico();
create trigger hist after insert or update or delete on funcoes        for each row execute function registrar_historico();
create trigger hist after insert or update or delete on equipe_ajustes for each row execute function registrar_historico();
create trigger hist after update or delete           on tarefas        for each row execute function registrar_historico();
create trigger hist after update or delete           on tarefa_horas   for each row execute function registrar_historico();

-- =============================================================================
-- O cálculo
-- =============================================================================
create view funcoes_calc with (security_invoker = true) as
select f.*, f.salario * f.encargos as custo_mes,
       f.salario * f.encargos / (r.dias_mes * r.horas_dia) as custo_hora,
       r.dias_mes * r.horas_dia as horas_mes
from funcoes f join revisoes r on r.id = f.revisao_id;

-- pessoas por função e mês
create view equipe_calc with (security_invoker = true) as
select s.revisao_id, s.funcao_id, s.mes, s.horas, s.necessarias, s.sugerida, s.ajuste,
       coalesce(s.ajuste, s.sugerida)::int as pessoas,
       coalesce(coalesce(s.ajuste, s.sugerida) * s.custo_mes, 0) as custo
from (
  select n.*,
         -- queda de um mês só: mantém a equipe, em vez de demitir e contratar
         case when n.necessarias < lag(n.necessarias) over w and n.necessarias < lead(n.necessarias) over w
              then lag(n.necessarias) over w else n.necessarias end as sugerida
  from (
    select f.revisao_id, f.id as funcao_id, m.mes, coalesce(h.horas, 0) as horas, f.custo_mes,
           -- o round(…, 6) tira a sujeira da divisão antes de arredondar para cima
           ceil(round(coalesce(h.horas, 0) / f.horas_mes, 6))::int as necessarias,
           a.pessoas as ajuste
    from funcoes_calc f
    join revisoes r on r.id = f.revisao_id
    cross join lateral generate_series(1, r.mo_meses) as m(mes)
    left join (
      select th.revisao_id, th.funcao_id, th.mes, sum(th.horas) as horas
      from tarefa_horas th join tarefas t on t.id = th.tarefa_id and t.forma = 'equipe'
      group by th.revisao_id, th.funcao_id, th.mes
    ) h on h.revisao_id = f.revisao_id and h.funcao_id = f.id and h.mes = m.mes
    left join equipe_ajustes a on a.revisao_id = f.revisao_id and a.funcao_id = f.id and a.mes = m.mes
  ) n
  window w as (partition by n.revisao_id, n.funcao_id order by n.mes)
) s;

-- resumo do histograma de cada revisão
create view mao_obra_calc with (security_invoker = true) as
select r.id as revisao_id, coalesce(h.horas, 0) as horas, coalesce(h.custo, 0) as custo_horas,
       coalesce(e.custo, 0) as custo_equipe, coalesce(e.custo, 0) - coalesce(h.custo, 0) as ociosidade,
       coalesce(e.pessoas, 0)::int as pessoas_mes
from revisoes r
left join (
  select th.revisao_id, sum(th.horas) as horas, sum(th.horas * f.custo_hora) as custo
  from tarefa_horas th
  join tarefas t on t.id = th.tarefa_id and t.forma = 'equipe'
  join funcoes_calc f on f.id = th.funcao_id
  group by th.revisao_id
) h on h.revisao_id = r.id
left join (select revisao_id, sum(custo) as custo, sum(pessoas) as pessoas from equipe_calc group by revisao_id) e on e.revisao_id = r.id;

create view tarefas_calc with (security_invoker = true) as
select v.id, v.revisao_id, v.apropriacao_id, v.ordem, v.nome, v.forma, v.unidade, v.qtd_param_id, v.qtd_texto, v.qtd,
       v.servico_id, v.servico, v.preco_base, v.mes_preco, v.preco_obra, v.preco_motivo,
       v.horas, v.custo_horas, v.total,
       case when v.forma = 'servico' then v.preco_serv when v.qtd > 0 then v.total / v.qtd end as preco_unit,
       v.obs, v.origem, v.alterado_em,
       array_remove(array[
         case when v.qtd is null then 'sem_quantidade' when v.qtd = 0 then 'quantidade_zero' end,
         case when v.forma = 'equipe' and v.horas = 0 then 'sem_horas' end,
         case when v.forma = 'equipe' and v.sem_salario then 'sem_salario' end,
         case when v.forma = 'servico' and coalesce(v.preco_serv, 0) = 0 then 'sem_preco' end
       ], null) as problemas
from (
  select b.*,
         case when b.forma = 'servico' then coalesce(b.qtd * b.preco_serv, 0)
              when m.custo_horas > 0   then b.custo_horas * m.custo_equipe / m.custo_horas
              else 0 end as total
  from (
    select t.id, t.revisao_id, t.apropriacao_id, t.ordem, t.nome, t.forma, t.unidade, t.qtd_param_id, t.qtd_texto,
           case when t.qtd_param_id is not null then p.valor else t.qtd end as qtd,
           t.servico_id, s.nome as servico, s.preco as preco_base, s.mes_preco, t.preco as preco_obra, t.preco_motivo,
           coalesce(t.preco, s.preco * ir.indice / si.indice) as preco_serv,
           coalesce(h.horas, 0) as horas, coalesce(h.custo, 0) as custo_horas, coalesce(h.sem_salario, false) as sem_salario,
           t.obs, t.origem, t.alterado_em
    from tarefas t
    join revisoes r on r.id = t.revisao_id
    join incc ir on ir.mes = r.mes_incc
    left join parametros p on p.id = t.qtd_param_id
    left join servicos s on s.id = t.servico_id
    left join incc si on si.mes = s.mes_preco
    left join (
      select th.revisao_id, th.tarefa_id, sum(th.horas) as horas, sum(th.horas * f.custo_hora) as custo,
             bool_or(coalesce(f.salario, 0) = 0) as sem_salario
      from tarefa_horas th join funcoes_calc f on f.id = th.funcao_id
      group by th.revisao_id, th.tarefa_id
    ) h on h.revisao_id = t.revisao_id and h.tarefa_id = t.id
  ) b
  left join mao_obra_calc m on m.revisao_id = b.revisao_id
) v;

create or replace view pendencias with (security_invoker = true) as
  select c.revisao_id, c.apropriacao_id, c.subapropriacao_id, c.id as item_id, p.problema, c.nome as onde, null::int as tarefa_id
  from itens_calc c cross join lateral unnest(c.problemas) as p(problema)
union all
  select t.revisao_id, t.apropriacao_id, null, null, p.problema, t.nome, t.id
  from tarefas_calc t cross join lateral unnest(t.problemas) as p(problema)
union all
  select s.revisao_id, s.apropriacao_id, s.id, null, 'sub_vazia', s.nome, null
  from subapropriacoes s
  where not exists (select 1 from itens i where i.subapropriacao_id = s.id)
union all
  select a.revisao_id, a.id, null, null, 'sem_sienge', a.numero || ' ' || a.nome, null
  from apropriacoes a
  where coalesce(trim(a.codigo_sienge), '') = ''
    and (exists (select 1 from itens i join subapropriacoes s on s.id = i.subapropriacao_id where s.apropriacao_id = a.id)
         or exists (select 1 from tarefas t where t.apropriacao_id = a.id))
union all
  select a.revisao_id, a.id, null, null, 'indicador_zero', a.numero || ' ' || a.nome, null
  from apropriacoes a left join parametros p on p.id = a.indicador_id
  where coalesce(p.valor, 0) = 0
    and (exists (select 1 from itens i join subapropriacoes s on s.id = i.subapropriacao_id where s.apropriacao_id = a.id)
         or exists (select 1 from tarefas t where t.apropriacao_id = a.id))
union all
  select r.id, null, null, null, 'aptos_diferentes',
         'Torres: ' || t.n || ' aptos · Tipos de apto: ' || q.n || ' aptos', null
  from revisoes r
  cross join lateral (select coalesce(sum(aptos), 0) n from torres where revisao_id = r.id) t
  cross join lateral (select coalesce(sum(qtde), 0) n from tipos_apto where revisao_id = r.id) q
  where t.n <> q.n and t.n > 0 and q.n > 0
union all
  select e.revisao_id, null, null, null, 'equipe_menor', f.nome || ' · mês ' || string_agg(e.mes::text, ', ' order by e.mes), null
  from equipe_calc e join funcoes f on f.id = e.funcao_id
  where e.pessoas < e.necessarias
  group by e.revisao_id, f.id, f.nome
union all
  select m.revisao_id, null, null, null, 'equipe_sem_horas', 'Histograma', null
  from mao_obra_calc m where m.custo_equipe > 0 and m.custo_horas = 0;

create or replace view apropriacoes_calc with (security_invoker = true) as
select a.*, coalesce(c.itens, 0)::int as itens, coalesce(c.material, 0) as material, coalesce(c.servico, 0) as servico,
       coalesce(c.material, 0) + coalesce(c.servico, 0) + coalesce(t.total, 0) as total,
       coalesce(p.n, 0)::int as pendencias,
       coalesce(t.total, 0) as mao_obra, coalesce(t.n, 0)::int as tarefas
from apropriacoes a
left join (
  select revisao_id, apropriacao_id, count(*) as itens,
         sum(total) filter (where classe = 'material') as material,
         sum(total) filter (where classe = 'servico')  as servico
  from itens_calc group by revisao_id, apropriacao_id
) c on c.revisao_id = a.revisao_id and c.apropriacao_id = a.id
left join (
  select revisao_id, apropriacao_id, count(*) as n, sum(total) as total from tarefas_calc group by revisao_id, apropriacao_id
) t on t.revisao_id = a.revisao_id and t.apropriacao_id = a.id
left join (
  select revisao_id, apropriacao_id, count(*) as n from pendencias group by revisao_id, apropriacao_id
) p on p.revisao_id = a.revisao_id and p.apropriacao_id = a.id;

drop view revisoes_calc;
create view revisoes_calc with (security_invoker = true) as
select r.*, o.nome as obra, o.cidade, o.ativa, i.indice as indice_incc,
       coalesce(c.itens, 0)::int as itens, coalesce(c.material, 0) as material, coalesce(c.servico, 0) as servico,
       coalesce(t.total, 0) as mao_obra, coalesce(t.n, 0)::int as tarefas,
       coalesce(c.total, 0) + coalesce(t.total, 0) as total, coalesce(p.n, 0)::int as pendencias,
       (select valor from parametros where revisao_id = r.id and chave = 'area_construida') as area_construida,
       (select valor from parametros where revisao_id = r.id and chave = 'aptos') as aptos
from revisoes r
join obras o on o.id = r.obra_id
join incc i on i.mes = r.mes_incc
left join (
  select revisao_id, count(*) as itens, sum(total) as total,
         sum(total) filter (where classe = 'material') as material,
         sum(total) filter (where classe = 'servico')  as servico
  from itens_calc group by revisao_id
) c on c.revisao_id = r.id
left join (select revisao_id, count(*) as n, sum(total) as total from tarefas_calc group by revisao_id) t on t.revisao_id = r.id
left join (select revisao_id, count(*) as n from pendencias group by revisao_id) p on p.revisao_id = r.id;

-- =============================================================================
-- Ações
-- =============================================================================
create function pode_editar_tarefa(p_tarefa int) returns boolean
language sql stable security definer set search_path = public as $$
  select pode_editar_apropriacao((select apropriacao_id from tarefas where id = p_tarefa))
$$;

-- Grava várias células do histograma de uma vez: [{tarefa_id, funcao_id, mes, horas}].
-- Vazio ou zero apaga a célula.
create function gravar_horas(p_celulas jsonb) returns void
language plpgsql security invoker set search_path = public as $$
declare
  c record;
  v numeric;
begin
  if exists (select 1 from (select distinct (x ->> 'tarefa_id')::int as t from jsonb_array_elements(p_celulas) x) d
             where not coalesce(pode_editar_tarefa(d.t), false)) then
    raise exception 'Você não pode editar esta tarefa.';
  end if;
  for c in select * from jsonb_to_recordset(p_celulas) as x(tarefa_id int, funcao_id int, mes smallint, horas text) loop
    v := calcular(c.horas);
    if v < 0 then raise exception 'As horas não podem ser negativas.'; end if;
    if coalesce(v, 0) = 0 then
      delete from tarefa_horas where tarefa_id = c.tarefa_id and funcao_id = c.funcao_id and mes = c.mes;
    else
      insert into tarefa_horas (tarefa_id, funcao_id, mes, horas_texto) values (c.tarefa_id, c.funcao_id, c.mes, c.horas)
      on conflict (tarefa_id, funcao_id, mes) do update set horas_texto = excluded.horas_texto;
    end if;
  end loop;
end $$;

-- Início e duração do histograma. p_mover = as horas acompanham o novo início;
-- sem mover, cada hora continua no mesmo mês do calendário.
create function definir_periodo(p_revisao int, p_inicio date, p_meses int, p_mover boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare
  r revisoes;
  v_desloca int := 0;
  v_de int;
  v_ate int;
  v_horas tarefa_horas[];
  v_ajustes equipe_ajustes[];
begin
  if not pode_editar_revisao(p_revisao, 'editar_dados') then
    raise exception 'Você não pode editar os dados desta obra.';
  end if;
  if p_inicio is null or p_meses is null or p_meses not between 1 and 84 then
    raise exception 'Informe o mês de início e uma duração entre 1 e 84 meses.';
  end if;
  p_inicio := date_trunc('month', p_inicio)::date;
  select * into r from revisoes where id = p_revisao for update;
  if not p_mover and r.mo_inicio is not null then
    v_desloca := (extract(year from r.mo_inicio) - extract(year from p_inicio)) * 12
               + extract(month from r.mo_inicio) - extract(month from p_inicio);
  end if;
  select min(mes), max(mes) into v_de, v_ate from (
    select mes from tarefa_horas where revisao_id = p_revisao
    union all select mes from equipe_ajustes where revisao_id = p_revisao) x;
  if v_de + v_desloca < 1 then
    raise exception 'Há horas lançadas antes do novo início. Apague-as ou escolha levar as horas junto.';
  elsif v_ate + v_desloca > p_meses then
    raise exception 'Há horas lançadas até o mês % do novo período. Aumente a duração ou apague-as.', v_ate + v_desloca;
  end if;
  if v_desloca <> 0 then
    select array_agg(h) into v_horas   from tarefa_horas h   where h.revisao_id = p_revisao;
    select array_agg(a) into v_ajustes from equipe_ajustes a where a.revisao_id = p_revisao;
    delete from tarefa_horas   where revisao_id = p_revisao;
    delete from equipe_ajustes where revisao_id = p_revisao;
  end if;
  update revisoes set mo_inicio = p_inicio, mo_meses = p_meses where id = p_revisao;
  if v_desloca <> 0 then
    insert into tarefa_horas (tarefa_id, funcao_id, mes, horas_texto)
      select h.tarefa_id, h.funcao_id, h.mes + v_desloca, h.horas_texto from unnest(v_horas) h;
    insert into equipe_ajustes (funcao_id, mes, pessoas)
      select a.funcao_id, a.mes + v_desloca, a.pessoas from unnest(v_ajustes) a;
  end if;
end $$;

-- Traz as tarefas padrão que ainda faltam, sem horas. Devolve quantas entraram.
create function incluir_tarefas_padrao(p_revisao int) returns int
language plpgsql security invoker set search_path = public as $$
declare
  n int;
begin
  insert into tarefas (apropriacao_id, ordem, nome, unidade, qtd_param_id, qtd_texto, obs)
  select a.id, tp.ordem, tp.nome, tp.unidade, p.id, case when tp.unidade = 'VERBA' then '1' end, tp.obs
  from tarefas_padrao tp
  join apropriacoes a on a.padrao_id = tp.apropriacao_padrao_id and a.revisao_id = p_revisao and a.situacao <> 'nao_se_aplica'
  left join parametros p on p.revisao_id = p_revisao and normalizar(p.nome) = normalizar(tp.unidade) and tp.unidade <> 'VERBA'
  where tp.ativo and pode_editar_apropriacao(a.id)
    and not exists (select 1 from tarefas t where t.apropriacao_id = a.id and normalizar(t.nome) = normalizar(tp.nome))
  order by tp.ordem, tp.id;
  get diagnostics n = row_count;
  return n;
end $$;

-- obra nova também nasce com as funções da base
create or replace function criar_obra(p_nome text, p_cidade text, p_mes_incc date) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_obra int;
  v_revisao int;
begin
  if not tem('cad_obras') then
    raise exception 'Você não tem permissão para criar obras.';
  end if;
  insert into obras (nome, cidade) values (trim(p_nome), nullif(trim(p_cidade), '')) returning id into v_obra;
  if not tem('todas_obras') then
    insert into usuario_obra values (auth.uid(), v_obra);
  end if;
  insert into revisoes (obra_id, numero, mes_incc) values (v_obra, 0, p_mes_incc) returning id into v_revisao;
  insert into parametros (revisao_id, nome, grupo, unidade, chave, automatico, valor_texto)
    select v_revisao, nome, grupo, unidade, chave, automatico, case when nome = 'VERBA' then '1' end
    from parametros_padrao order by id;
  insert into apropriacoes (revisao_id, disciplina_id, padrao_id, numero, nome, codigo_sienge, grupo, indicador_id)
    select v_revisao, p.disciplina_id, p.id, p.numero, p.nome, p.codigo_sienge, p.grupo, pa.id
    from apropriacoes_padrao p
    left join parametros pa on pa.revisao_id = v_revisao and normalizar(pa.nome) = normalizar(p.indicador)
    where p.ativo order by p.id;
  insert into funcoes (revisao_id, nome, ordem, salario, encargos)
    select v_revisao, nome, ordem, salario, encargos from funcoes_padrao where ativo order by ordem, id;
  return v_obra;
end $$;

-- =============================================================================
-- Quem vê e quem edita (leitura e escrita em regras separadas: ver regras_rapidas)
-- =============================================================================
do $$
declare
  t text;
  regra text;
begin
  for t, regra in values
    ('funcoes_padrao', null), ('servicos', null), ('tarefas_padrao', null),
    ('funcoes',        'pode_editar_revisao(revisao_id, ''editar_dados'')'),
    ('equipe_ajustes', 'pode_editar_revisao(revisao_id, ''editar_dados'')'),
    ('tarefas',        'pode_editar_apropriacao(apropriacao_id)'),
    ('tarefa_horas',   'pode_editar_tarefa(tarefa_id)')
  loop
    execute format('alter table %I enable row level security', t);
    if regra is null then
      execute format('create policy ler on %I for select to authenticated using ((select eh_usuario()))', t);
      regra := format('(select tem(%L))', case when t = 'tarefas_padrao' then 'cad_padrao' else 'cad_base' end);
    else
      execute format('create policy ler on %I for select to authenticated using (revisao_id in (select minhas_revisoes()))', t);
    end if;
    execute format('create policy criar   on %I for insert to authenticated with check (%s)', t, regra);
    execute format('create policy editar  on %I for update to authenticated using (%s) with check (%s)', t, regra, regra);
    execute format('create policy excluir on %I for delete to authenticated using (%s)', t, regra);
    execute format('revoke all on %I from anon', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
  end loop;
end $$;

revoke all on funcoes_calc, equipe_calc, mao_obra_calc, tarefas_calc, revisoes_calc from anon, authenticated;
grant select on funcoes_calc, equipe_calc, mao_obra_calc, tarefas_calc, revisoes_calc to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke all on all sequences in schema public from anon;
grant update (horas_dia, dias_mes) on revisoes to authenticated;

revoke execute on function preparar_base_mo(), preparar_funcao(), preparar_tarefa(), preparar_mes(), pode_editar_tarefa(int),
  gravar_horas(jsonb), definir_periodo(int, date, int, boolean), incluir_tarefas_padrao(int) from public, anon;
grant execute on function pode_editar_tarefa(int), gravar_horas(jsonb), definir_periodo(int, date, int, boolean),
  incluir_tarefas_padrao(int) to authenticated;

update permissoes set ajuda = 'Parâmetros, torres, tipos de apto, mês do INCC, funções, encargos e equipe da mão de obra.' where chave = 'editar_dados';
update permissoes set rotulo = 'Editar o levantamento e a mão de obra' where chave = 'editar_levantamento';
update permissoes set rotulo = 'Base de preços: insumos, serviços, funções e INCC' where chave = 'cad_base';
update permissoes set rotulo = 'Lista padrão de apropriações e tarefas' where chave = 'cad_padrao';
