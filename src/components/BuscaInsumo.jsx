import { useEffect, useRef, useState } from 'react'
import { procurar, useInsumos } from '../lib/base'
import { brl, mesAno } from '../lib/util'

// Busca na base: digita as palavras em qualquer ordem, ↑ ↓ escolhe, Enter inclui.
export default function BuscaInsumo({ aoEscolher, placeholder = 'Incluir insumo: digite parte do nome…', inicial = '', refCampo, autoFoco }) {
  const insumos = useInsumos()
  const [texto, setTexto] = useState(inicial)
  const [pos, setPos] = useState(0)
  const [aberta, setAberta] = useState(Boolean(autoFoco))
  const lista = useRef(null)
  const achados = insumos && aberta ? procurar(insumos, texto) : []

  useEffect(() => { lista.current?.children[pos]?.scrollIntoView({ block: 'nearest' }) }, [pos])

  function escolher(i) {
    if (!i) return
    setTexto(''); setPos(0); setAberta(false)
    aoEscolher(i)
  }
  function tecla(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setPos(p => Math.min(p + 1, achados.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setPos(p => Math.max(p - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); escolher(achados[pos]) }
    else if (e.key === 'Escape' && aberta && texto) { e.stopPropagation(); setAberta(false) }
  }
  return (
    <div className="busca-insumo">
      <input ref={refCampo} value={texto} placeholder={insumos ? placeholder : 'Carregando a base…'} disabled={!insumos}
        aria-label="Buscar insumo na base" autoFocus={autoFoco}
        onChange={e => { setTexto(e.target.value); setPos(0); setAberta(true) }}
        onFocus={() => setAberta(true)} onBlur={() => setTimeout(() => setAberta(false), 150)} onKeyDown={tecla} />
      {aberta && texto.trim() && (
        <div className="achados" ref={lista} role="listbox">
          {achados.map((i, n) => (
            <button type="button" key={i.id} role="option" aria-selected={n === pos} className={n === pos ? 'sel' : ''}
              onMouseDown={e => e.preventDefault()} onMouseEnter={() => setPos(n)} onClick={() => escolher(i)}>
              <span>{i.nome}</span>
              <small>{i.codigo} · {i.unidade} · {i.preco ? `${brl(i.preco)} (${mesAno(i.mes_preco)})` : 'sem preço'}</small>
            </button>
          ))}
          {!achados.length && <p className="sutil pequeno">Nada na base com essas palavras. Se o insumo é novo, cadastre em Base de preços.</p>}
        </div>
      )}
    </div>
  )
}
