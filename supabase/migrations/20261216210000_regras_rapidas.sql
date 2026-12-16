-- =============================================================================
-- Orçaí — leitura rápida para quem não é gestor
--   "for all" vale também para leitura: o banco conferia a permissão de editar em
--   cada linha de obras que a pessoa nem vê. Escrita agora só em insert/update/delete.
-- =============================================================================
do $$
declare
  t text;
  regra text;
begin
  for t, regra in values
    ('itens',            'pode_editar_sub(subapropriacao_id)'),
    ('subapropriacoes',  'pode_editar_apropriacao(apropriacao_id)'),
    ('precos_obra',      'pode_editar_revisao(revisao_id, ''editar_dados'')'),
    ('torres',           'pode_editar_revisao(revisao_id, ''editar_dados'')'),
    ('tipos_apto',       'pode_editar_revisao(revisao_id, ''editar_dados'')')
  loop
    execute format('drop policy escrever on %I', t);
    execute format('create policy criar   on %I for insert to authenticated with check (%s)', t, regra);
    execute format('create policy editar  on %I for update to authenticated using (%s) with check (%s)', t, regra, regra);
    execute format('create policy excluir on %I for delete to authenticated using (%s)', t, regra);
  end loop;
end $$;

-- soma só os itens da obra pedida (antes somava todas e depois filtrava)
create or replace view apropriacoes_calc with (security_invoker = true) as
select a.*, coalesce(c.itens, 0)::int as itens, coalesce(c.material, 0) as material, coalesce(c.servico, 0) as servico,
       coalesce(c.material, 0) + coalesce(c.servico, 0) as total,
       coalesce(p.n, 0)::int as pendencias
from apropriacoes a
left join (
  select revisao_id, apropriacao_id, count(*) as itens,
         sum(total) filter (where classe = 'material') as material,
         sum(total) filter (where classe = 'servico')  as servico
  from itens_calc group by revisao_id, apropriacao_id
) c on c.revisao_id = a.revisao_id and c.apropriacao_id = a.id
left join (
  select revisao_id, apropriacao_id, count(*) as n from pendencias group by revisao_id, apropriacao_id
) p on p.revisao_id = a.revisao_id and p.apropriacao_id = a.id;
