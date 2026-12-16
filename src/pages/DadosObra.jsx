import { useCallback, useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { supabase, msgErro } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { EH_CONTA, mesAno, num, paraNumero, paraTexto, qtd } from '../lib/util'
import { BotaoIcone, Chave } from '../components/ui'

const TIPOS = [
  { chave: 'nome', nome: 'Tipo de apto', texto: true, exemplo: 'Ex.: Canto' }, { chave: 'qtde', nome: 'Aptos', total: true }, { chave: 'area', nome: 'Área (m²)' },
  { chave: 'banheiros', nome: 'Banheiros' }, { chave: 'kits_esgoto', nome: 'Kits esgoto' }, { chave: 'kits_pex', nome: 'Kits PEX' },
]
const TORRES = [
  { chave: 'nome', nome: 'Torre', texto: true, exemplo: 'Ex.: Torre 1' }, { chave: 'aptos', nome: 'Aptos', total: true }, { chave: 'pavimentos', nome: 'Pavimentos', total: true },
  { chave: 'prumadas_incendio', nome: 'Prumadas incêndio' }, { chave: 'prumadas_gas', nome: 'Prumadas gás' }, { chave: 'prumadas_agua', nome: 'Prumadas água' },
  { chave: 'area_terreo', nome: 'Área do térreo (m²)' },
]

export default function DadosObra({ rev, aoMudar }) {
  const { pode } = useAuth()
  const edita = rev.situacao === 'edicao' && pode('editar_dados')
  const [d, setD] = useState(null)
  const [meses, setMeses] = useState([])
  const [erro, setErro] = useState('')

  const carregar = useCallback(async () => {
    const [t, o, p] = await Promise.all(['tipos_apto', 'torres', 'parametros'].map(x => supabase.from(x).select('*').eq('revisao_id', rev.id).order('id')))
    const falha = t.error || o.error || p.error
    if (falha) return setErro(msgErro(falha))
    setD({ tipos: t.data, torres: o.data, parametros: p.data })
  }, [rev.id])
  useEffect(() => {
    carregar()
    supabase.from('incc').select('mes,indice').order('mes', { ascending: false }).then(({ data }) => setMeses(data ?? []))
  }, [carregar])
  const mudou = async () => { await carregar(); aoMudar() }

  async function mudarIncc(mes) {
    if (!confirm(`Trazer todos os preços desta obra para o INCC de ${mesAno(mes)}?\n\nO total vai mudar.`)) return
    const { error } = await supabase.from('revisoes').update({ mes_incc: mes }).eq('id', rev.id)
    error ? setErro(msgErro(error)) : aoMudar()
  }

  if (erro && !d) return <p className="erro">{erro}</p>
  if (!d) return <p>Carregando…</p>
  const grupos = [...new Set(d.parametros.filter(p => p.chave !== 'tipo').map(p => p.grupo))]
  const aptosTipos = d.tipos.reduce((s, t) => s + t.qtde, 0)
  const aptosTorres = d.torres.reduce((s, t) => s + t.aptos, 0)
  return (
    <>
      {erro && <p className="erro">{erro}</p>}
      {!edita && <p className="aviso pequeno">Você pode ver, mas não editar os dados desta obra.</p>}
      <div className="cartao linha base-incc">
        <label>INCC do orçamento
          <select value={rev.mes_incc} disabled={!edita} onChange={e => mudarIncc(e.target.value)}>
            {meses.map(m => <option key={m.mes} value={m.mes}>{mesAno(m.mes)} ({num(m.indice, 3)})</option>)}
          </select>
        </label>
        <p className="sutil pequeno">Fica travado. Um mês novo na base não muda esta obra sozinho.</p>
      </div>

      <Tabela titulo="Tipos de apartamento" ajuda="Cada tipo vira um multiplicador no levantamento." tabela="tipos_apto" colunas={TIPOS} linhas={d.tipos} rev={rev} edita={edita} aoMudar={mudou} />
      <Tabela titulo="Torres" tabela="torres" colunas={TORRES} linhas={d.torres} rev={rev} edita={edita} aoMudar={mudou} />
      {aptosTipos > 0 && aptosTorres > 0 && aptosTipos !== aptosTorres && <p className="aviso">As torres somam {aptosTorres} aptos e os tipos somam {aptosTipos}. Confira qual está certo.</p>}

      <h3>Parâmetros</h3>
      <p className="sutil pequeno">São os multiplicadores do levantamento e as quantidades que dão o preço unitário. Os marcados como "soma" vêm das tabelas acima.</p>
      <div className="grade-param">
        {grupos.map(g => (
          <div key={g} className="cartao">
            <h4>{g}</h4>
            {d.parametros.filter(p => p.grupo === g && p.chave !== 'tipo').map(p => <Parametro key={p.id} p={p} edita={edita} aoMudar={mudou} />)}
          </div>
        ))}
        {edita && <NovoParametro rev={rev} aoMudar={mudou} />}
      </div>
    </>
  )
}

function Tabela({ titulo, ajuda, tabela, colunas, linhas, rev, edita, aoMudar }) {
  const [erro, setErro] = useState('')
  async function rodar(acao) {
    setErro('')
    const { error } = await acao
    if (error) { setErro(msgErro(error)); return false }
    await aoMudar(); return true
  }
  async function incluir() {
    // "Tipo 1", "Tipo 2"… até achar um nome livre
    const base = tabela === 'torres' ? 'Torre' : 'Tipo'
    let n = linhas.length + 1
    while (linhas.some(l => l.nome.toLowerCase() === `${base} ${n}`.toLowerCase())) n++
    await rodar(supabase.from(tabela).insert({ revisao_id: rev.id, nome: `${base} ${n}` }))
  }
  return (
    <div className="cartao">
      <h3>{titulo} {ajuda && <span className="sutil pequeno">{ajuda}</span>}</h3>
      {linhas.length > 0 && (
        <div className="tabela-itens">
          <table>
            <thead><tr>{colunas.map(c => <th key={c.chave} className={c.texto ? '' : 'num'}>{c.nome}</th>)}{edita && <th />}</tr></thead>
            <tbody>
              {linhas.map(l => (
                <tr key={l.id}>
                  {colunas.map(c => (
                    <td key={c.chave} className={c.texto ? 'nome' : 'num'}>
                      <Celula valor={l[c.chave]} coluna={c} edita={edita} salvar={v => rodar(supabase.from(tabela).update({ [c.chave]: v }).eq('id', l.id))} />
                    </td>
                  ))}
                  {edita && <td className="fim"><BotaoIcone icone={Trash2} titulo="Excluir" perigo tamanho={15} aoClicar={() => rodar(supabase.from(tabela).delete().eq('id', l.id))} /></td>}
                </tr>
              ))}
              {linhas.length > 1 && (
                <tr className="total"><td>Total</td>{colunas.slice(1).map(c => <td key={c.chave} className="num">{c.total ? qtd(linhas.reduce((s, l) => s + l[c.chave], 0)) : ''}</td>)}{edita && <td />}</tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {erro && <p className="erro">{erro}</p>}
      {edita && <button type="button" className="secundario mini com-icone" onClick={incluir}><Plus size={15} /> Incluir</button>}
    </div>
  )
}

function Celula({ valor, coluna, edita, salvar }) {
  const salvo = coluna.texto ? valor : paraTexto(valor)
  const [v, setV] = useState(salvo)
  const [ruim, setRuim] = useState(false)
  useEffect(() => { setV(salvo); setRuim(false) }, [salvo])
  if (!edita) return coluna.texto ? valor : qtd(valor)
  async function gravar() {
    if (v === salvo) return setRuim(false)
    const novo = coluna.texto ? v.trim() : v.trim() === '' ? 0 : paraNumero(v)
    if (coluna.texto ? !novo : Number.isNaN(novo) || novo < 0) return setRuim(true)
    if (!(await salvar(novo))) setRuim(true)
  }
  return <input value={v} className={ruim ? 'ruim' : ''} placeholder={coluna.exemplo} inputMode={coluna.texto ? 'text' : 'decimal'} aria-label={coluna.nome}
    onChange={e => setV(e.target.value)} onBlur={gravar} onFocus={e => e.target.select()} onKeyDown={e => e.key === 'Enter' && e.target.blur()} />
}

function Parametro({ p, edita, aoMudar }) {
  const salvo = p.valor_texto ?? ''
  const [v, setV] = useState(salvo)
  const [erro, setErro] = useState('')
  useEffect(() => { setV(salvo); setErro('') }, [salvo])
  async function gravar(campos) {
    const { error } = await supabase.from('parametros').update(campos).eq('id', p.id)
    error ? setErro(msgErro(error)) : (setErro(''), aoMudar())
  }
  async function excluir() {
    const { error } = await supabase.from('parametros').delete().eq('id', p.id)
    error ? setErro(msgErro(error)) : aoMudar()
  }
  const somavel = p.chave && !['area_construida', 'tempo_obra'].includes(p.chave)
  const conta = !p.automatico && EH_CONTA.test(salvo)
  return (
    <div className="parametro">
      <span className="nome">{p.nome} <small>{p.unidade}</small></span>
      {p.automatico ? <b>{qtd(p.valor)}</b>
        : edita ? <input value={v} className={erro ? 'ruim' : ''} inputMode="text" aria-label={p.nome} onChange={e => setV(e.target.value)} onFocus={e => e.target.select()}
            onBlur={() => v.trim() !== salvo && gravar({ valor_texto: v.trim() || null })} onKeyDown={e => e.key === 'Enter' && e.target.blur()} />
          : <b>{qtd(p.valor)}</b>}
      {somavel && <Chave ligado={p.automatico} desabilitado={!edita} rotulo="soma" rotuloDesligado="digitado" titulo="Somar das tabelas ou digitar"
        aoMudar={l => gravar(l ? { automatico: true } : { automatico: false, valor_texto: paraTexto(p.valor) })} />}
      {!p.chave && p.grupo === 'Outros' && edita && <BotaoIcone icone={Trash2} titulo="Excluir parâmetro" perigo tamanho={14} aoClicar={excluir} />}
      {conta && <small className="resultado">= {qtd(p.valor)}</small>}
      {erro && <small className="texto-erro resultado">{erro}</small>}
    </div>
  )
}

function NovoParametro({ rev, aoMudar }) {
  const [f, setF] = useState({ nome: '', valor: '' })
  const [erro, setErro] = useState('')
  async function criar(e) {
    e.preventDefault()
    const { error } = await supabase.from('parametros').insert({ revisao_id: rev.id, nome: f.nome, valor_texto: f.valor || null, grupo: 'Outros' })
    if (error) return setErro(msgErro(error))
    setErro(''); setF({ nome: '', valor: '' }); aoMudar()
  }
  return (
    <form className="cartao" onSubmit={criar}>
      <h4>Novo parâmetro</h4>
      <label>Nome<input value={f.nome} onChange={e => setF({ ...f, nome: e.target.value })} placeholder="Ex.: Pontos de carro elétrico" required /></label>
      <label>Valor<input value={f.valor} onChange={e => setF({ ...f, valor: e.target.value })} placeholder="Número ou conta" /></label>
      {erro && <p className="erro">{erro}</p>}
      <button className="secundario">Incluir</button>
    </form>
  )
}
