-- Logo depois de criar uma obra as estatísticas do banco ainda são antigas, e o Postgres refazia o
-- histograma inteiro para cada tarefa (passava do limite de 8 s). "materialized" obriga a calcular uma vez só.
create or replace view tarefas_calc with (security_invoker = true) as
with horas as materialized (
  select th.revisao_id, th.tarefa_id, sum(th.horas) as horas, sum(th.horas * f.custo_hora) as custo,
         bool_or(coalesce(f.salario, 0) = 0) as sem_salario
  from tarefa_horas th join funcoes_calc f on f.id = th.funcao_id
  group by th.revisao_id, th.tarefa_id
), resumo as materialized (
  select revisao_id, custo_horas, custo_equipe from mao_obra_calc
)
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
    left join horas h on h.revisao_id = t.revisao_id and h.tarefa_id = t.id
  ) b
  left join resumo m on m.revisao_id = b.revisao_id
) v;
