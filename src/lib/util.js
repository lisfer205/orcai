export const num = (v, casas = 2) => (v ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })
export const brl = v => `R$ ${num(v)}`
export const brl0 = v => `R$ ${num(v, 0)}`
// quantidade: mostra só as casas que existem (até 3)
export const qtd = v => (v == null ? '—' : v.toLocaleString('pt-BR', { maximumFractionDigits: 3 }))
export const pct = v => `${((v ?? 0) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`

// Igual à função normalizar() do banco: maiúsculas, sem acento, espaço simples
export const normalizar = s => (s ?? '').toString().toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim()

// O Supabase devolve no máximo 1000 linhas por vez. montar() precisa ter order().
export async function buscarTudo(montar) {
  const TAM = 1000
  const linhas = []
  for (let i = 0; ; i += TAM) {
    const { data, error } = await montar().range(i, i + TAM - 1)
    if (error) throw error
    linhas.push(...data)
    if (data.length < TAM) return linhas
  }
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
// '2026-11-01' → 'nov/26'
export const mesAno = iso => (iso ? `${MESES[+iso.slice(5, 7) - 1]}/${iso.slice(2, 4)}` : '—')

// número digitado em português → texto que o banco entende sem dúvida (12,5)
export const paraTexto = v => (v == null ? '' : String(v).replace('.', ','))

// "1.234,56" → 1234.56 (para campos de valor simples, como preço)
export function paraNumero(s) {
  if (typeof s === 'number') return s
  s = String(s ?? '').trim()
  if (!s) return null
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')
  const n = Number(s)
  return Number.isFinite(n) ? n : NaN
}

// 1.2 antes de 1.10
export const porNumero = (a, b) => {
  const [x, y] = [a.numero, b.numero].map(n => n.split('.').map(Number))
  return x[0] - y[0] || x[1] - y[1]
}

export const SITUACOES = { a_fazer: 'A fazer', fazendo: 'Fazendo', pronta: 'Pronta', nao_se_aplica: 'Não se aplica' }

// O que cada pendência quer dizer e como resolver
export const PROBLEMAS = {
  sem_preco:          { nome: 'Sem preço',                    curto: 'sem preço',       como: 'O insumo não tem preço na base. Enquanto isso, ele soma R$ 0,00.', grave: true },
  sem_quantidade:     { nome: 'Sem quantidade',               curto: 'sem quantidade',  como: 'Preencha a quantidade ou exclua o item.', grave: true },
  quantidade_zero:    { nome: 'Quantidade zero',              curto: 'quantidade zero', como: 'Confirme a quantidade ou exclua o item.', grave: true },
  sem_multiplicador:  { nome: 'Sem multiplicador',            curto: 'sem multiplicador', como: 'Escolha quantas vezes a subapropriação se repete.', grave: true },
  multiplicador_zero: { nome: 'Multiplicador zero',           curto: 'multiplicador zero', como: 'O parâmetro usado está com 0 em Dados da obra.', grave: true },
  insumo_inativo:     { nome: 'Insumo desativado',            curto: 'desativado',      como: 'Troque por um insumo ativo da base.' },
  sem_codigo:         { nome: 'Insumo fora da base',          curto: 'fora da base',    como: 'Veio de planilha com um nome que não existe na base. O valor está certo; falta ligar ao insumo.' },
  sub_vazia:          { nome: 'Subapropriação vazia',         curto: 'vazia',           como: 'Lance os itens ou exclua a subapropriação.' },
  sem_sienge:         { nome: 'Apropriação sem código do Sienge', curto: 'sem Sienge',  como: 'Informe o código do Sienge na apropriação.' },
  indicador_zero:     { nome: 'Indicador da apropriação sem valor', curto: 'indicador zero', como: 'Sem ele não há preço unitário. Preencha o parâmetro em Dados da obra.' },
  aptos_diferentes:   { nome: 'Quantidade de aptos não fecha', curto: 'aptos',          como: 'A soma das torres e a soma dos tipos de apto são diferentes.', grave: true },
}

// tem conta no texto digitado? (um número negativo sozinho não é conta)
export const EH_CONTA = /[+*/x×^²³(]|[\d)]\s*-/i

// '2026-12-16T17:44:30Z' → '16/12/26 14:44'
export const dataHora = iso => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '')
