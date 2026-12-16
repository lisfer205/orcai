// Carrega a base, a obra e a mão de obra num banco em memória e compara com a planilha.
// uso: node scripts/conferir_mao_de_obra.mjs now-111
import { readFileSync } from 'node:fs'
import { criarBanco } from '../supabase/tests/base.mjs'

const obra = process.argv[2]
const db = await criarBanco('supabase/migrations')
for (const arq of ['base', 'padrao', obra, 'padrao-mo', `${obra}-mo`]) {
  try { await db.exec(readFileSync(`dados/${arq}.sql`, 'utf8')) }
  catch (e) { console.error(`Erro ao carregar ${arq}.sql: ${e.message}`, e.detail ?? '', e.where ?? ''); process.exit(1) }
}
const p = JSON.parse(readFileSync(`dados/${obra}-mo.conferir.json`, 'utf8'))
const brl = v => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const um = async q => (await db.query(q)).rows[0]

const { rows } = await db.query(`
  select origem, nome, total::float, forma as tipo, (select numero from apropriacoes where id = t.apropriacao_id) as apr from tarefas_calc t
  union all select i.origem, c.nome, c.total::float, 'contrato', (select numero from apropriacoes where id = c.apropriacao_id)
  from itens_calc c join itens i on i.id = c.id where i.origem = any ($1)`, [Object.keys(p.linhas)])
const dif = rows.filter(r => !p.linhas[r.origem] || Math.abs(r.total - p.linhas[r.origem].total) > 0.005 || r.apr !== p.linhas[r.origem].apropriacao)
const soma = t => rows.filter(r => !t || r.tipo === t).reduce((s, r) => s + r.total, 0)
console.log(`\n${p.obra}: ${rows.length} linhas de ${Object.keys(p.linhas).length}, ${dif.length} diferentes`)
if (dif.length) console.table(dif.slice(0, 20).map(d => ({ ...d, nome: d.nome.slice(0, 40), planilha: p.linhas[d.origem]?.total })))
console.log(`planilha ${brl(Object.values(p.linhas).reduce((s, l) => s + l.total, 0))} · sistema ${brl(soma())}  (equipe ${brl(soma('equipe'))} · serviço ${brl(soma('servico'))} · contratos ${brl(soma('contrato'))})`)
const m = await um('select * from mao_obra_calc')
console.log(`equipe: planilha ${brl(p.equipe)} · sistema ${brl(m.custo_equipe)}\nhoras:  planilha ${brl(p.horas)} · sistema ${brl(m.custo_horas)}\nociosidade ${brl(m.ociosidade)} · ${m.pessoas_mes} pessoas-mês · ${brl(m.horas)} h`)
const r = await um('select * from revisoes_calc')
console.log(`obra: material ${brl(r.material)} + serviço ${brl(r.servico)} + mão de obra ${brl(r.mao_obra)} = ${brl(r.total)}`)
console.log('ajustes da equipe:'); console.table((await db.query(`select f.nome, e.mes, round(e.horas, 2)::float horas, e.necessarias, e.sugerida, e.pessoas from equipe_calc e join funcoes f on f.id = e.funcao_id where e.ajuste is not null order by f.ordem, e.mes`)).rows)
console.log('pendências:'); console.table((await db.query(`select problema, count(*)::int n, case when count(*) < 6 then string_agg(left(onde, 60), ' | ') end onde from pendencias group by problema order by n desc`)).rows)
process.exit(dif.length ? 1 : 0)
