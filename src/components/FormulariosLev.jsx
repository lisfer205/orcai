import { useState } from 'react'
import { paraNumero, qtd } from '../lib/util'
import { Janela } from './ui'

// Nas três janelas, salvar() devolve a mensagem de erro, ou nada se deu certo.

export function EditarSub({ sub, parametros, salvar, aoFechar }) {
  const [nome, setNome] = useState(sub?.nome ?? '')
  const [param, setParam] = useState('')
  const [texto, setTexto] = useState('1')
  const [erro, setErro] = useState('')
  async function enviar(e) {
    e.preventDefault()
    const falha = await salvar(sub ? { nome } : { nome, mult_param_id: param ? +param : null, mult_texto: param ? null : texto })
    falha ? setErro(falha) : aoFechar()
  }
  return (
    <Janela titulo={sub ? 'Renomear subapropriação' : 'Nova subapropriação'} aoFechar={aoFechar}>
      <form onSubmit={enviar}>
        <label>Nome<input value={nome} onChange={e => setNome(e.target.value)} placeholder="Ex.: Aptos de canto · tipo" required autoFocus /></label>
        {!sub && (
          <>
            <label>Repete quantas vezes?
              <select value={param} onChange={e => setParam(e.target.value)}>
                <option value="">Digitar um número</option>
                {parametros.filter(p => p.valor > 0).sort((a, b) => (b.grupo === 'Tipos de apto') - (a.grupo === 'Tipos de apto'))
                  .map(p => <option key={p.id} value={p.id}>{p.nome} ({qtd(p.valor)})</option>)}
              </select>
            </label>
            {!param && <label>Número<input value={texto} onChange={e => setTexto(e.target.value)} required /></label>}
            <p className="sutil pequeno">Ligado a um parâmetro, o total recalcula sozinho se a obra mudar.</p>
          </>
        )}
        {erro && <p className="erro">{erro}</p>}
        <button>Salvar</button>
      </form>
    </Janela>
  )
}

export function Verba({ salvar, aoFechar }) {
  const [f, setF] = useState({ descricao: '', classe: 'servico', unidade: 'VB', preco: '', qtd_texto: '1' })
  const [erro, setErro] = useState('')
  const campo = k => ({ value: f[k], onChange: e => setF({ ...f, [k]: e.target.value }) })
  async function enviar(e) {
    e.preventDefault()
    const preco = paraNumero(f.preco)
    if (!(preco > 0)) return setErro('Informe o preço. Exemplo: 8.000,00')
    const falha = await salvar({ ...f, preco, mult_texto: '1' })
    falha ? setErro(falha) : aoFechar()
  }
  return (
    <Janela titulo="Incluir verba" aoFechar={aoFechar}>
      <form onSubmit={enviar}>
        <p className="sutil pequeno">Para contrato, taxa ou custo fechado. Material e peça entram pela busca de insumos.</p>
        <label>Descrição<input {...campo('descricao')} required autoFocus /></label>
        <div className="linha">
          <label>Tipo<select {...campo('classe')}><option value="servico">Serviço</option><option value="material">Material</option></select></label>
          <label>Unidade<input {...campo('unidade')} required /></label>
        </div>
        <div className="linha">
          <label>Quantidade<input {...campo('qtd_texto')} required /></label>
          <label>Preço unitário (R$)<input {...campo('preco')} inputMode="decimal" required /></label>
        </div>
        {erro && <p className="erro">{erro}</p>}
        <button>Incluir</button>
      </form>
    </Janela>
  )
}

export function EditarApropriacao({ apr, parametros, usuarios, salvar, aoFechar }) {
  const [f, setF] = useState({
    nome: apr.nome, codigo_sienge: apr.codigo_sienge ?? '', grupo: apr.grupo ?? '',
    indicador_id: apr.indicador_id ?? '', responsavel_id: apr.responsavel_id ?? '',
  })
  const [erro, setErro] = useState('')
  const campo = k => ({ value: f[k], onChange: e => setF({ ...f, [k]: e.target.value }) })
  async function enviar(e) {
    e.preventDefault()
    const falha = await salvar({
      nome: f.nome.trim(), codigo_sienge: f.codigo_sienge.trim() || null, grupo: f.grupo.trim() || null,
      indicador_id: +f.indicador_id || null, responsavel_id: f.responsavel_id || null,
    })
    falha ? setErro(falha) : aoFechar()
  }
  return (
    <Janela titulo={`Apropriação ${apr.numero}`} aoFechar={aoFechar}>
      <form onSubmit={enviar}>
        <label>Nome<input {...campo('nome')} required /></label>
        <div className="linha">
          <label>Código do Sienge<input {...campo('codigo_sienge')} placeholder="01.006.001.005" /></label>
          <label>Grupo no resumo<input {...campo('grupo')} /></label>
        </div>
        <label>Indicador (dá o preço unitário)
          <select {...campo('indicador_id')}>
            <option value="">Nenhum</option>
            {parametros.map(p => <option key={p.id} value={p.id}>{p.nome} ({qtd(p.valor)})</option>)}
          </select>
        </label>
        <label>Responsável
          <select {...campo('responsavel_id')}>
            <option value="">Qualquer orçamentista da obra</option>
            {usuarios.map(u => <option key={u.id} value={u.id}>{u.nome}</option>)}
          </select>
        </label>
        {erro && <p className="erro">{erro}</p>}
        <button>Salvar</button>
      </form>
    </Janela>
  )
}
