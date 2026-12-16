import { useMemo, useState } from 'react'
import { useInsumos, parecidos } from '../lib/base'
import { normalizar } from '../lib/util'
import { supabase, msgErro } from '../lib/supabase'
import BuscaInsumo from './BuscaInsumo'
import { Janela } from './ui'

// número copiado do Excel em português: "1.234,50" → "1234,50"; "1.234" → "1234"
const numeroExcel = s => {
  const t = s.trim().replace(/\s|R\$/g, '')
  if (!t || !/^-?[\d.,]+$/.test(t)) return null
  return /,/.test(t) || /^-?\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t
}

// Cada linha: descrição (ou código) + quantidade + multiplicador (opcional)
function ler(texto) {
  return texto.split(/\r?\n/).filter(l => l.trim()).map(l => {
    const celulas = l.split('\t')
    const nome = celulas.find(c => c.trim().length > 2 && numeroExcel(c) == null)?.trim() ?? ''
    const depois = celulas.slice(celulas.findIndex(c => c.trim() === nome) + 1)
    const numeros = depois.map(numeroExcel).filter(n => n != null)
    return { nome, qtd: numeros[0] ?? '', mult: numeros[1] ?? '' }
  }).filter(l => l.nome)
}

export default function ColarExcel({ sub, ordem, aoFechar, aoIncluir }) {
  const insumos = useInsumos()
  const [texto, setTexto] = useState('')
  const [usarMult, setUsarMult] = useState(false)
  const [trocas, setTrocas] = useState({})          // nome colado → insumo escolhido (ou 'pular')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)

  const linhas = useMemo(() => {
    if (!insumos) return []
    const porNome = new Map(insumos.map(i => [i.chave, i]))
    const porCodigo = new Map(insumos.map(i => [i.codigo, i]))
    return ler(texto).map(l => ({ ...l, insumo: trocas[l.nome] ?? porNome.get(normalizar(l.nome)) ?? porCodigo.get(l.nome.toUpperCase()) ?? null }))
  }, [texto, insumos, trocas])
  const faltam = [...new Set(linhas.filter(l => !l.insumo).map(l => l.nome))]
  const prontas = linhas.filter(l => l.insumo && l.insumo !== 'pular')
  const temMult = linhas.some(l => l.mult)

  async function incluir() {
    setErro(''); setSalvando(true)
    const { error } = await supabase.from('itens').insert(prontas.map((l, i) => ({
      subapropriacao_id: sub.id, insumo_id: l.insumo.id, qtd_texto: l.qtd || null, mult_texto: usarMult && l.mult ? l.mult : null, ordem: ordem + i + 1,
    })))
    setSalvando(false)
    if (error) return setErro(msgErro(error))
    aoIncluir(); aoFechar()
  }

  return (
    <Janela titulo={`Colar do Excel em ${sub.nome}`} aoFechar={aoFechar} largura={820}>
      {!linhas.length ? (
        <>
          <p className="sutil pequeno">No Excel, selecione as colunas descrição (ou código) e quantidade, copie e cole aqui. A próxima coluna com número, se houver, pode ser o multiplicador.</p>
          <textarea className="colar" rows={8} value={texto} onChange={e => setTexto(e.target.value)} placeholder="Cole aqui (Ctrl+V)" autoFocus />
        </>
      ) : (
        <>
          <p><b>{linhas.length}</b> linhas lidas, <b>{prontas.length}</b> prontas{faltam.length > 0 && <>, <span className="texto-erro">{faltam.length} nome(s) fora da base</span></>}.</p>
          {faltam.map(nome => (
            <div key={nome} className="painel fora-base">
              <b>{nome}</b>
              <div className="chips">
                {parecidos(insumos, nome).map(i => <button type="button" key={i.id} className="chip" onClick={() => setTrocas({ ...trocas, [nome]: i })}>{i.nome}</button>)}
              </div>
              <div className="linha">
                <BuscaInsumo placeholder="Ou procure na base…" aoEscolher={i => setTrocas({ ...trocas, [nome]: i })} />
                <button type="button" className="secundario mini" onClick={() => setTrocas({ ...trocas, [nome]: 'pular' })}>Não incluir</button>
              </div>
            </div>
          ))}
          {temMult && <label className="check"><input type="checkbox" checked={usarMult} onChange={e => setUsarMult(e.target.checked)} /> Usar a coluna de multiplicador colada (sem marcar, vale o da subapropriação)</label>}
          <div className="tabela-rolavel baixa">
            <table>
              <thead><tr><th>Insumo</th><th className="num">Qtd</th>{temMult && usarMult && <th className="num">Mult</th>}</tr></thead>
              <tbody>{linhas.map((l, i) => (
                <tr key={i} className={l.insumo === 'pular' ? 'inativa' : ''}>
                  <td>{l.insumo && l.insumo !== 'pular' ? l.insumo.nome : <span className="texto-erro">{l.nome}</span>}</td>
                  <td className="num">{l.qtd || <span className="texto-erro">vazia</span>}</td>
                  {temMult && usarMult && <td className="num">{l.mult}</td>}
                </tr>
              ))}</tbody>
            </table>
          </div>
          {erro && <p className="erro">{erro}</p>}
          <div className="acoes">
            <button onClick={incluir} disabled={salvando || faltam.length > 0 || !prontas.length}>{salvando ? 'Incluindo…' : `Incluir ${prontas.length} itens`}</button>
            <button type="button" className="secundario" onClick={() => { setTexto(''); setTrocas({}) }}>Colar de novo</button>
          </div>
          {faltam.length > 0 && <p className="sutil pequeno">Resolva os nomes fora da base para incluir.</p>}
        </>
      )}
    </Janela>
  )
}
