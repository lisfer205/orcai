import { useState } from 'react'
import { qtd } from '../lib/util'
import { Janela } from './ui'

// Escolhe o multiplicador: um parâmetro da obra (recalcula sozinho) ou um número digitado.
// aoSalvar recebe { mult_param_id, mult_texto }
export default function Multiplicador({ titulo, atual, parametros, herdado, aoSalvar, aoFechar }) {
  const [modo, setModo] = useState(atual.mult_param_id ? 'parametro' : atual.mult_texto || herdado === undefined ? (atual.mult_texto ? 'digitado' : 'parametro') : 'herdado')
  const [param, setParam] = useState(atual.mult_param_id ?? '')
  const [texto, setTexto] = useState(atual.mult_texto ?? '')
  const [erro, setErro] = useState('')
  const grupos = [...new Set(parametros.map(p => p.grupo))].sort((a, b) => (b === 'Tipos de apto') - (a === 'Tipos de apto'))

  async function salvar(e) {
    e.preventDefault()
    if (modo === 'parametro' && !param) return setErro('Escolha o parâmetro.')
    if (modo === 'digitado' && !texto.trim()) return setErro('Digite o multiplicador.')
    const falha = await aoSalvar({ mult_param_id: modo === 'parametro' ? +param : null, mult_texto: modo === 'digitado' ? texto : null })
    falha ? setErro(falha) : aoFechar()
  }
  return (
    <Janela titulo={titulo} aoFechar={aoFechar}>
      <form onSubmit={salvar}>
        <div className="segmentos">
          {herdado !== undefined && <button type="button" className={modo === 'herdado' ? 'ligado' : ''} onClick={() => setModo('herdado')}>Da subapropriação (× {qtd(herdado)})</button>}
          <button type="button" className={modo === 'parametro' ? 'ligado' : ''} onClick={() => setModo('parametro')}>Parâmetro da obra</button>
          <button type="button" className={modo === 'digitado' ? 'ligado' : ''} onClick={() => setModo('digitado')}>Digitar</button>
        </div>
        {modo === 'parametro' && (
          <label className="espaco">Multiplica por
            <select value={param} onChange={e => setParam(e.target.value)} autoFocus>
              <option value="">Escolha…</option>
              {grupos.map(g => (
                <optgroup key={g} label={g}>
                  {parametros.filter(p => p.grupo === g).map(p => <option key={p.id} value={p.id}>{p.nome} ({p.valor == null ? 'vazio' : qtd(p.valor)})</option>)}
                </optgroup>
              ))}
            </select>
          </label>
        )}
        {modo === 'digitado' && <label className="espaco">Multiplica por<input value={texto} onChange={e => setTexto(e.target.value)} placeholder="Ex.: 23 ou 26-3" autoFocus /></label>}
        <p className="sutil pequeno">{modo === 'parametro' ? 'Mudou em Dados da obra, recalcula aqui sozinho.' : modo === 'digitado' ? 'Fica fixo. Use só quando não houver parâmetro.' : 'Segue o multiplicador da subapropriação.'}</p>
        {erro && <p className="erro">{erro}</p>}
        <button>Aplicar</button>
      </form>
    </Janela>
  )
}
