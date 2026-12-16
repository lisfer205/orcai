// Carrega a base e uma obra num banco em memória e compara cada linha com a planilha.
// uso: node scripts/conferir_obra.mjs now-111
import { readFileSync } from 'node:fs'
import { criarBanco } from '../supabase/tests/base.mjs'

const obra = process.argv[2]
const db = await criarBanco('supabase/migrations')
for (const arq of ['base', 'padrao', obra]) {
  try { await db.exec(readFileSync(`dados/${arq}.sql`, 'utf8')) }
  catch (e) { console.error(`Erro ao carregar ${arq}.sql: ${e.message}`, e.detail ?? '', e.where ?? ''); process.exit(1) }
}
const planilha = JSON.parse(readFileSync(`dados/${obra}.conferir.json`, 'utf8'))
const { rows } = await db.query(`select c.*, i.origem from itens_calc c join itens i on i.id = c.id`)
const f = v => Number(v ?? 0)
const brl = v => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

let iguais = 0, sis = 0, pla = 0
const dif = []
const vistos = new Set()
for (const r of rows) {
  const p = planilha.itens[r.origem]
  vistos.add(r.origem)
  sis += f(r.total); pla += p.total
  const ok = Math.abs(f(r.total) - p.total) < 0.005 && (p.unidade === 'None' || r.tipo === 'verba' || Math.abs(f(r.qtd_total) - p.qtd_total) < 0.0005)
  if (ok) iguais++
  else dif.push({ origem: r.origem, nome: r.nome, unidade: p.unidade, qtd: r.qtd_texto, mult: r.multiplicador, qtdSistema: f(r.qtd_total), qtdPlanilha: p.qtd_total, sistema: f(r.total), planilha: p.total })
}
const faltou = Object.keys(planilha.itens).filter(o => !vistos.has(o))
console.log(`\n${planilha.obra}: ${rows.length} itens, ${iguais} iguais, ${dif.length} diferentes, ${faltou.length} não carregados`)
console.log(`planilha ${brl(pla)} · sistema ${brl(sis)} · diferença ${brl(sis - pla)}`)
const { rows: cl } = await db.query(`select tipo, count(*)::int n, sum(total)::float v from itens_calc group by tipo order by tipo`)
console.log(cl.map(c => `${c.tipo}: ${c.n} itens, ${brl(c.v)}`).join(' · '))
const motivo = d => d.unidade !== d.unidade.trim() ? 'unidade "UN " com espaço: a planilha não arredondou' : 'outro'
for (const m of new Set(dif.map(motivo))) {
  const g = dif.filter(d => motivo(d) === m)
  console.log(`\n${m}: ${g.length} itens, ${brl(g.reduce((s, d) => s + d.sistema - d.planilha, 0))}`)
  console.table(g.slice(0, 12).map(d => ({ ...d, nome: d.nome.slice(0, 32) })))
}
const { rows: pen } = await db.query(`select problema, count(*)::int n from pendencias group by problema order by n desc`)
console.log('\npendências:'); console.table(pen)
if (faltou.length) console.log('não carregados:', faltou.slice(0, 10))
