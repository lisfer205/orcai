// Base de insumos em memória: a busca responde na hora, sem ir ao banco a cada letra.
import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { buscarTudo, normalizar } from './util'

let cache = null
const ouvintes = new Set()

const preparar = lista => lista.map(i => ({ ...i, busca: normalizar(`${i.nome} ${i.codigo}`), chave: normalizar(i.nome) }))

export async function carregarInsumos(forcar = false) {
  if (!cache || forcar) {
    cache = buscarTudo(() => supabase.from('insumos').select('id,codigo,nome,unidade,preco,mes_preco,perda,material,obs,ativo').order('nome').order('id')).then(preparar)
    cache.catch(() => { cache = null })
    const lista = await cache
    ouvintes.forEach(f => f(lista))
  }
  return cache
}

export function useInsumos() {
  const [insumos, setInsumos] = useState(null)
  useEffect(() => {
    ouvintes.add(setInsumos)
    carregarInsumos().then(setInsumos).catch(() => setInsumos([]))
    return () => ouvintes.delete(setInsumos)
  }, [])
  return insumos
}

// Todas as palavras, em qualquer ordem: "joelho 90 50mm"
export function procurar(insumos, texto, limite = 30) {
  const palavras = normalizar(texto).split(' ').filter(Boolean)
  if (!palavras.length) return []
  const achados = insumos.filter(i => i.ativo && palavras.every(p => i.busca.includes(p)))
  const nota = i => (i.chave.startsWith(palavras[0]) ? 0 : 1)
  return achados.sort((a, b) => nota(a) - nota(b) || a.chave.length - b.chave.length).slice(0, limite)
}

// Parecidos: para quando o nome colado não existe na base
export function parecidos(insumos, texto, limite = 5) {
  const palavras = [...new Set(normalizar(texto).split(/[^A-Z0-9./"°]+/).filter(p => p.length > 1))]
  if (!palavras.length) return []
  return insumos.filter(i => i.ativo)
    .map(i => ({ i, n: palavras.filter(p => i.busca.includes(p)).length }))
    .filter(x => x.n >= Math.ceil(palavras.length / 2))
    .sort((a, b) => b.n - a.n || a.i.chave.length - b.i.chave.length)
    .slice(0, limite).map(x => x.i)
}
