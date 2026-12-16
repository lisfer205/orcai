import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CircleCheck } from 'lucide-react'
import { supabase, msgErro } from '../lib/supabase'
import { buscarTudo, PROBLEMAS } from '../lib/util'

export default function Pendencias({ rev }) {
  const [lista, setLista] = useState(null)
  const [aprs, setAprs] = useState(new Map())
  const [erro, setErro] = useState('')

  useEffect(() => {
    Promise.all([
      buscarTudo(() => supabase.from('pendencias').select('*').eq('revisao_id', rev.id).order('apropriacao_id').order('subapropriacao_id').order('item_id').order('tarefa_id').order('problema')),
      supabase.from('apropriacoes').select('id,numero,nome').eq('revisao_id', rev.id),
    ]).then(([p, a]) => { setLista(p); setAprs(new Map((a.data ?? []).map(x => [x.id, x]))) })
      .catch(e => { setLista([]); setErro(msgErro(e)) })
  }, [rev.id])

  if (erro) return <p className="erro">{erro}</p>
  if (!lista) return <p>Carregando…</p>
  if (!lista.length) return <div className="cartao vazio"><CircleCheck size={32} className="verde" /><p>Nenhuma pendência nesta obra.</p></div>
  const tipos = Object.keys(PROBLEMAS).filter(k => lista.some(p => p.problema === k))
  return (
    <>
      {tipos.map(k => {
        const itens = lista.filter(p => p.problema === k)
        const { nome, como, grave } = PROBLEMAS[k]
        return (
          <details key={k} className={`cartao grupo-pend ${grave ? 'grave' : ''}`} open={itens.length <= 12}>
            <summary><b>{nome}</b> <span className="contador neutro">{itens.length}</span><span className="sutil pequeno">{como}</span></summary>
            <ul>
              {itens.map((p, i) => {
                const a = aprs.get(p.apropriacao_id)
                const noHistograma = ['sem_horas', 'sem_salario', 'equipe_menor', 'equipe_sem_horas'].includes(k)
                const para = noHistograma ? `/obras/${rev.obra_id}/mao-de-obra${p.tarefa_id ? `?tarefa=${p.tarefa_id}` : ''}`
                  : a && p.tarefa_id ? `/obras/${rev.obra_id}/levantamento/${a.numero}?tarefa=${p.tarefa_id}` : a ? `/obras/${rev.obra_id}/levantamento/${a.numero}${p.subapropriacao_id ? `?sub=${p.subapropriacao_id}${p.item_id ? `&item=${p.item_id}` : ''}` : ''}` : `/obras/${rev.obra_id}/dados`
                return (
                  <li key={i}>
                    <Link to={para}>{p.onde}</Link>
                    {a && (p.subapropriacao_id || p.tarefa_id) && <span className="sutil pequeno">{a.numero} {a.nome}</span>}
                  </li>
                )
              })}
            </ul>
          </details>
        )
      })}
    </>
  )
}
