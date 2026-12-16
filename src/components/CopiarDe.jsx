import { useEffect, useState } from 'react'
import { supabase, msgErro } from '../lib/supabase'
import { brl0, buscarTudo, normalizar } from '../lib/util'
import { Janela } from './ui'

// Copia uma subapropriação pronta, desta obra ou de outra
export default function CopiarDe({ rev, apropriacao, aoFechar, aoCopiar }) {
  const [revisoes, setRevisoes] = useState([])
  const [origem, setOrigem] = useState(rev.id)
  const [subs, setSubs] = useState(null)
  const [filtro, setFiltro] = useState('')
  const [erro, setErro] = useState('')
  const [copiando, setCopiando] = useState(null)

  useEffect(() => {
    supabase.from('revisoes').select('id,numero,obras(nome)').order('id').then(({ data }) => setRevisoes(data ?? []))
  }, [])
  useEffect(() => {
    setSubs(null)
    Promise.all([
      buscarTudo(() => supabase.from('subapropriacoes').select('id,nome,apropriacoes(numero,nome)').eq('revisao_id', origem).order('id')),
      buscarTudo(() => supabase.from('itens_calc').select('id,subapropriacao_id,total').eq('revisao_id', origem).order('id')),
    ]).then(([s, i]) => {
      const soma = new Map()
      for (const x of i) { const a = soma.get(x.subapropriacao_id) ?? { n: 0, v: 0 }; a.n++; a.v += x.total; soma.set(x.subapropriacao_id, a) }
      setSubs(s.map(x => ({ ...x, ...(soma.get(x.id) ?? { n: 0, v: 0 }), busca: normalizar(`${x.apropriacoes.numero} ${x.apropriacoes.nome} ${x.nome}`) })).filter(x => x.n))
    }).catch(e => { setSubs([]); setErro(msgErro(e)) })
  }, [origem])

  async function copiar(s) {
    setErro(''); setCopiando(s.id)
    const { data, error } = await supabase.rpc('copiar_sub', { p_sub: s.id, p_apropriacao: apropriacao.id })
    setCopiando(null)
    if (error) return setErro(msgErro(error))
    aoCopiar(data); aoFechar()
  }
  // sem filtro, mostra primeiro as da mesma apropriação
  const palavras = normalizar(filtro).split(' ').filter(Boolean)
  const lista = (subs ?? []).filter(s => palavras.every(p => s.busca.includes(p)))
    .sort((a, b) => (normalizar(b.apropriacoes.nome) === normalizar(apropriacao.nome)) - (normalizar(a.apropriacoes.nome) === normalizar(apropriacao.nome)))
  return (
    <Janela titulo={`Copiar para ${apropriacao.numero} ${apropriacao.nome}`} aoFechar={aoFechar} largura={720}>
      <div className="linha">
        <label>Obra
          <select value={origem} onChange={e => setOrigem(+e.target.value)}>
            {revisoes.map(r => <option key={r.id} value={r.id}>{r.obras?.nome}{r.id === rev.id ? ' (esta)' : ''}</option>)}
          </select>
        </label>
        <label>Procurar<input value={filtro} onChange={e => setFiltro(e.target.value)} placeholder="Ex.: lajes canto" autoFocus /></label>
      </div>
      {origem !== rev.id && <p className="sutil pequeno">De outra obra, vêm os insumos e as quantidades unitárias. Os preços são os da base de hoje. Se o multiplicador não existir aqui, fica como pendência para você escolher.</p>}
      {erro && <p className="erro">{erro}</p>}
      {!subs ? <p>Carregando…</p> : (
        <div className="lista-copiar">
          {lista.slice(0, 80).map(s => (
            <button type="button" key={s.id} disabled={copiando != null} onClick={() => copiar(s)}>
              <span><b>{s.nome}</b><small>{s.apropriacoes.numero} {s.apropriacoes.nome}</small></span>
              <small>{copiando === s.id ? 'Copiando…' : `${s.n} itens · ${brl0(s.v)}`}</small>
            </button>
          ))}
          {!lista.length && <p className="sutil">Nada encontrado.</p>}
        </div>
      )}
    </Janela>
  )
}
