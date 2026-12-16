import { useCallback, useEffect, useState } from 'react'
import { Pencil, Plus } from 'lucide-react'
import { supabase, msgErro } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { carregarInsumos, useInsumos } from '../lib/base'
import { brl, mesAno, normalizar, num, paraNumero, paraTexto, pct, porNumero } from '../lib/util'
import { BotaoIcone, Chave, Janela } from '../components/ui'
import Cadastro from '../components/Cadastro'

const ABAS = { insumos: 'Insumos', servicos: 'Serviços', funcoes: 'Funções', incc: 'INCC', padrao: 'Apropriações padrão', tarefas: 'Tarefas padrão' }
const PARTES = { insumos: Insumos, servicos: Servicos, funcoes: FuncoesPadrao, incc: Incc, padrao: Padrao, tarefas: TarefasPadrao }

export default function Base() {
  const [aba, setAba] = useState('insumos')
  const Parte = PARTES[aba]
  return (
    <>
      <div className="titulo-linha">
        <h2>Base de preços</h2>
        <div className="segmentos rola">{Object.entries(ABAS).map(([k, v]) => <button type="button" key={k} className={aba === k ? 'ligado' : ''} onClick={() => setAba(k)}>{v}</button>)}</div>
      </div>
      <Parte />
    </>
  )
}

const PASSO = 100
function Insumos() {
  const { pode } = useAuth()
  const insumos = useInsumos()
  const [texto, setTexto] = useState('')
  const [filtro, setFiltro] = useState('todos')
  const [limite, setLimite] = useState(PASSO)
  const [editando, setEditando] = useState(null)
  const [meses, setMeses] = useState([])
  useEffect(() => { supabase.from('incc').select('mes,indice').order('mes', { ascending: false }).then(({ data }) => setMeses(data ?? [])) }, [])
  useEffect(() => { setLimite(PASSO) }, [texto, filtro])
  if (!insumos) return <p>Carregando…</p>
  const hoje = meses[0]
  const indice = new Map(meses.map(m => [m.mes, m.indice]))
  const atual = i => (i.preco && hoje ? i.preco * hoje.indice / indice.get(i.mes_preco) : null)
  const velho = i => i.mes_preco && hoje && (Date.parse(hoje.mes) - Date.parse(i.mes_preco)) / 864e5 > 540
  const FILTROS = {
    todos: ['Todos', i => i.ativo], sem_preco: ['Sem preço', i => i.ativo && !i.preco], velhos: ['Preço com mais de 18 meses', i => i.ativo && velho(i)],
    revisar: ['Código a revisar', i => i.ativo && i.codigo.startsWith('REVISAR')], inativos: ['Desativados', i => !i.ativo],
  }
  const palavras = normalizar(texto).split(' ').filter(Boolean)
  const lista = insumos.filter(i => FILTROS[filtro][1](i) && palavras.every(p => i.busca.includes(p)))
  return (
    <>
      <div className="linha">
        <input className="busca" value={texto} onChange={e => setTexto(e.target.value)} placeholder="Procurar por nome ou código…" aria-label="Procurar insumo" autoFocus />
        {pode('cad_base') && <button className="com-icone" onClick={() => setEditando({ codigo: '', nome: '', unidade: 'UN', preco: null, mes_preco: hoje?.mes, perda: 0.04, ativo: true })}><Plus size={17} /> Novo insumo</button>}
      </div>
      <div className="chips">
        {Object.entries(FILTROS).map(([k, [nome, f]]) => <button type="button" key={k} className={`chip ${filtro === k ? 'ligado' : ''}`} onClick={() => setFiltro(k)}>{nome} ({num(insumos.filter(f).length, 0)})</button>)}
      </div>
      <div className="tabela-rolavel">
        <table>
          <thead><tr><th>Insumo</th><th>Código</th><th>Un</th><th className="num">Preço cotado</th><th>Cotado em</th><th className="num">Em {mesAno(hoje?.mes)}</th><th className="num">Perda</th><th /></tr></thead>
          <tbody>
            {lista.slice(0, limite).map(i => (
              <tr key={i.id} className={i.ativo ? '' : 'inativa'}>
                <td>{i.nome}</td><td className="sutil">{i.codigo}</td><td>{i.unidade}</td>
                <td className="num">{i.preco ? num(i.preco) : <span className="selo grave">sem preço</span>}</td>
                <td className={velho(i) ? 'texto-aviso' : 'sutil'}>{mesAno(i.mes_preco)}</td>
                <td className="num">{i.preco ? num(atual(i)) : '–'}</td><td className="num">{pct(i.perda)}</td>
                <td className="fim">{pode('cad_base') && <BotaoIcone icone={Pencil} titulo="Editar" aoClicar={() => setEditando(i)} tamanho={15} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="titulo-linha">
        <span className="sutil pequeno">{num(Math.min(limite, lista.length), 0)} de {num(lista.length, 0)} insumos</span>
        {lista.length > limite && <button className="secundario mini" onClick={() => setLimite(l => l + 300)}>Mostrar mais</button>}
      </div>
      {editando && <EditarInsumo insumo={editando} meses={meses} aoFechar={() => setEditando(null)} />}
    </>
  )
}

function EditarInsumo({ insumo, meses, aoFechar }) {
  const [f, setF] = useState({ codigo: insumo.codigo, nome: insumo.nome, unidade: insumo.unidade, preco: paraTexto(insumo.preco), mes_preco: insumo.mes_preco ?? meses[0]?.mes, perda: paraTexto(+(insumo.perda * 100).toFixed(4)), material: insumo.material ?? '', obs: insumo.obs ?? '', ativo: insumo.ativo })
  const [erro, setErro] = useState('')
  const campo = k => ({ value: f[k], onChange: e => setF({ ...f, [k]: e.target.value }) })
  async function salvar(e) {
    e.preventDefault()
    const preco = paraNumero(f.preco), perda = paraNumero(f.perda) ?? 0
    if (Number.isNaN(preco) || preco < 0) return setErro('Preço inválido. Exemplo: 1.234,56')
    if (Number.isNaN(perda) || perda < 0 || perda >= 100) return setErro('A perda deve ficar entre 0 e 99%.')
    const dados = { ...f, preco: preco || null, mes_preco: preco ? f.mes_preco : null, perda: +(perda / 100).toFixed(6), material: f.material.trim() || null, obs: f.obs.trim() || null }
    const { error } = insumo.id ? await supabase.from('insumos').update(dados).eq('id', insumo.id) : await supabase.from('insumos').insert(dados)
    if (error) return setErro(msgErro(error))
    await carregarInsumos(true); aoFechar()
  }
  return (
    <Janela titulo={insumo.id ? 'Editar insumo' : 'Novo insumo'} aoFechar={aoFechar} largura={560}>
      <form onSubmit={salvar}>
        <label>Nome (insumo - detalhe)<input {...campo('nome')} placeholder='Ex.: JOELHO PVC ESGOTO - 90° SÉRIE NORMAL 50MM' required autoFocus /></label>
        <div className="linha">
          <label>Código de instalações<input {...campo('codigo')} placeholder="HD-191-9S1478" required /></label>
          <label>Unidade<input {...campo('unidade')} list="unidades" required /><datalist id="unidades">{['UN', 'M', 'M²', 'M³', 'KG', 'L'].map(u => <option key={u} value={u} />)}</datalist></label>
          <label>Perda (%)<input {...campo('perda')} inputMode="decimal" /></label>
        </div>
        <div className="linha">
          <label>Preço (R$)<input {...campo('preco')} inputMode="decimal" placeholder="Vazio = sem preço" /></label>
          <label>Cotado em<select {...campo('mes_preco')}>{meses.map(m => <option key={m.mes} value={m.mes}>{mesAno(m.mes)}</option>)}</select></label>
          <label>Material<input {...campo('material')} placeholder="PVC, aço…" /></label>
        </div>
        <label>Observação<input {...campo('obs')} /></label>
        {insumo.id && <Chave ligado={f.ativo} aoMudar={v => setF({ ...f, ativo: v })} rotulo="Ativo" rotuloDesligado="Desativado (não aparece na busca)" />}
        {insumo.id && <p className="aviso pequeno">Mudar o preço ou a perda recalcula todas as obras em edição que usam este insumo.</p>}
        {erro && <p className="erro">{erro}</p>}
        <button>Salvar</button>
      </form>
    </Janela>
  )
}

function Incc() {
  const { pode } = useAuth()
  const [meses, setMeses] = useState(null)
  const [indice, setIndice] = useState('')
  const [erro, setErro] = useState('')
  const carregar = useCallback(() => supabase.from('incc').select('*').order('mes', { ascending: false }).then(({ data }) => setMeses(data ?? [])), [])
  useEffect(() => { carregar() }, [carregar])
  if (!meses) return <p>Carregando…</p>
  const ultimo = meses[0]
  const prox = ultimo && new Date(Date.UTC(+ultimo.mes.slice(0, 4), +ultimo.mes.slice(5, 7), 1)).toISOString().slice(0, 10)
  async function incluir(e) {
    e.preventDefault()
    const v = paraNumero(indice)
    if (!(v > 0)) return setErro('Índice inválido. Exemplo: 1304,539')
    if (Math.abs(v / ultimo.indice - 1) > 0.05 && !confirm(`O índice varia ${pct(v / ultimo.indice - 1)} em um mês. Está certo?`)) return
    const { error } = await supabase.from('incc').insert({ mes: prox, indice: v })
    if (error) return setErro(msgErro(error))
    setErro(''); setIndice(''); carregar()
  }
  return (
    <>
      {pode('cad_base') && ultimo && (
        <form className="cartao linha" onSubmit={incluir}>
          <label>Índice de {mesAno(prox)}<input value={indice} onChange={e => setIndice(e.target.value)} inputMode="decimal" placeholder={`Último: ${num(ultimo.indice, 3)}`} required /></label>
          <button>Incluir mês</button>
        </form>
      )}
      {erro && <p className="erro">{erro}</p>}
      <div className="tabela-rolavel estreita">
        <table>
          <thead><tr><th>Mês</th><th className="num">Índice</th><th className="num">No mês</th><th className="num">Em 12 meses</th></tr></thead>
          <tbody>{meses.map((m, i) => (
            <tr key={m.mes}><td>{mesAno(m.mes)}</td><td className="num">{num(m.indice, 3)}</td>
              <td className="num">{meses[i + 1] ? pct(m.indice / meses[i + 1].indice - 1) : '–'}</td><td className="num">{meses[i + 12] ? pct(m.indice / meses[i + 12].indice - 1) : '–'}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </>
  )
}

function Padrao() {
  const { pode } = useAuth()
  const [lista, setLista] = useState(null)
  const [disciplinas, setDisciplinas] = useState([])
  const [params, setParams] = useState([])
  const [editando, setEditando] = useState(null)
  const carregar = useCallback(async () => {
    const [a, d, p] = await Promise.all([supabase.from('apropriacoes_padrao').select('*'), supabase.from('disciplinas').select('*').order('numero'), supabase.from('parametros_padrao').select('nome').order('id')])
    setLista((a.data ?? []).sort(porNumero)); setDisciplinas(d.data ?? []); setParams((p.data ?? []).map(x => x.nome))
  }, [])
  useEffect(() => { carregar() }, [carregar])
  if (!lista) return <p>Carregando…</p>
  return (
    <>
      <p className="sutil pequeno">Toda obra nova nasce com esta lista. Mudar aqui não altera obras já criadas.</p>
      {pode('cad_padrao') && <button className="com-icone" onClick={() => setEditando({ disciplina_id: disciplinas[0]?.id, numero: '', nome: '', codigo_sienge: '', indicador: '', grupo: '', ativo: true })}><Plus size={17} /> Nova apropriação</button>}
      <div className="tabela-rolavel espaco">
        <table>
          <thead><tr><th>Nº</th><th>Apropriação</th><th>Código Sienge</th><th>Indicador</th><th>Grupo no resumo</th><th /></tr></thead>
          <tbody>{lista.map(a => (
            <tr key={a.id} className={a.ativo ? '' : 'inativa'}>
              <td>{a.numero}</td><td>{a.nome}</td><td>{a.codigo_sienge ?? <span className="selo">sem código</span>}</td><td className="sutil">{a.indicador}</td><td className="sutil">{a.grupo}</td>
              <td className="fim">{pode('cad_padrao') && <BotaoIcone icone={Pencil} titulo="Editar" aoClicar={() => setEditando(a)} tamanho={15} />}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {editando && <EditarPadrao a={editando} disciplinas={disciplinas} params={params} aoFechar={() => setEditando(null)} aoSalvar={carregar} />}
    </>
  )
}

function EditarPadrao({ a, disciplinas, params, aoFechar, aoSalvar }) {
  const [f, setF] = useState({ disciplina_id: a.disciplina_id, numero: a.numero, nome: a.nome, codigo_sienge: a.codigo_sienge ?? '', indicador: normalizar(a.indicador), grupo: a.grupo ?? '', ativo: a.ativo })
  const [erro, setErro] = useState('')
  const campo = k => ({ value: f[k], onChange: e => setF({ ...f, [k]: e.target.value }) })
  async function salvar(e) {
    e.preventDefault()
    if (!/^\d+\.\d+$/.test(f.numero)) return setErro('Número no formato 1.12.')
    const dados = { ...f, disciplina_id: +f.disciplina_id, nome: f.nome.trim(), codigo_sienge: f.codigo_sienge.trim() || null, grupo: f.grupo.trim() || null, indicador: params.find(p => normalizar(p) === f.indicador) ?? null }
    const { error } = a.id ? await supabase.from('apropriacoes_padrao').update(dados).eq('id', a.id) : await supabase.from('apropriacoes_padrao').insert(dados)
    if (error) return setErro(msgErro(error))
    await aoSalvar(); aoFechar()
  }
  return (
    <Janela titulo={a.id ? `Apropriação ${a.numero}` : 'Nova apropriação'} aoFechar={aoFechar}>
      <form onSubmit={salvar}>
        <div className="linha">
          <label>Disciplina<select {...campo('disciplina_id')}>{disciplinas.map(d => <option key={d.id} value={d.id}>{d.numero} {d.nome}</option>)}</select></label>
          <label>Número<input {...campo('numero')} placeholder="1.19" required /></label>
        </div>
        <label>Nome<input {...campo('nome')} required /></label>
        <div className="linha"><label>Código do Sienge<input {...campo('codigo_sienge')} /></label><label>Grupo no resumo<input {...campo('grupo')} /></label></div>
        <label>Indicador<select {...campo('indicador')}><option value="">Nenhum</option>{params.map(p => <option key={p} value={normalizar(p)}>{p}</option>)}</select></label>
        <Chave ligado={f.ativo} aoMudar={v => setF({ ...f, ativo: v })} rotulo="Entra nas obras novas" rotuloDesligado="Não entra nas obras novas" />
        {erro && <p className="erro">{erro}</p>}
        <button>Salvar</button>
      </form>
    </Janela>
  )
}

function Servicos() {
  const { pode } = useAuth()
  const [meses, setMeses] = useState(null)
  useEffect(() => { supabase.from('incc').select('mes').order('mes', { ascending: false }).then(({ data }) => setMeses((data ?? []).map(m => ({ id: m.mes, nome: mesAno(m.mes) })))) }, [])
  if (!meses) return <p>Carregando…</p>
  return (
    <Cadastro tabela="servicos" edita={pode('cad_base')} rotuloNovo="Novo serviço" titulo="Serviço" novo={{ ativo: true, mes_preco: meses[0]?.id }}
      explica="Preços de mão de obra por serviço, para as tarefas que não usam o histograma."
      aviso="Mudar o preço recalcula todas as obras em edição que usam este serviço."
      ajustar={d => ({ ...d, mes_preco: d.preco ? d.mes_preco : null, preco: d.preco || null })}
      campos={[
        { chave: 'nome', nome: 'Serviço', obrigatorio: true, largo: true },
        { chave: 'unidade', nome: 'O que se conta', obrigatorio: true, dica: 'PAVIMENTO, M³ ESCAVADO…' },
        { chave: 'preco', nome: 'Preço (R$)', tipo: 'numero', dica: 'Vazio = sem preço', mostra: s => (s.preco ? num(s.preco) : <span className="selo grave">sem preço</span>) },
        { chave: 'mes_preco', nome: 'Preço de', tipo: 'escolha', opcoes: meses },
      ]} />
  )
}

function FuncoesPadrao() {
  const { pode } = useAuth()
  return (
    <Cadastro tabela="funcoes_padrao" ordem="ordem" edita={pode('cad_base')} rotuloNovo="Nova função" titulo="Função" novo={{ ativo: true, encargos: 1.8, ordem: 99 }}
      explica="Toda obra nova nasce com estas funções. Mudar aqui não altera obras já criadas: nelas, o salário e os encargos ficam em Mão de obra."
      campos={[
        { chave: 'nome', nome: 'Função', obrigatorio: true, largo: true },
        { chave: 'salario', nome: 'Salário (R$)', tipo: 'numero', mostra: f => (f.salario ? num(f.salario) : <span className="selo grave">sem salário</span>) },
        { chave: 'encargos', nome: 'Encargos (PIV)', tipo: 'numero', obrigatorio: true, dica: '1,80 = salário + 80%', mostra: f => num(f.encargos, 4) },
        { chave: 'ordem', nome: 'Ordem na lista', tipo: 'numero', obrigatorio: true, soJanela: true },
      ]} />
  )
}

function TarefasPadrao() {
  const { pode } = useAuth()
  const [aprs, setAprs] = useState(null)
  const [unidades, setUnidades] = useState([])
  useEffect(() => {
    Promise.all([supabase.from('apropriacoes_padrao').select('id,numero,nome'), supabase.from('parametros_padrao').select('nome').order('nome')]).then(([a, p]) => {
      setUnidades((p.data ?? []).map(x => ({ id: x.nome, nome: x.nome })))
      setAprs((a.data ?? []).sort(porNumero).map(x => ({ id: x.id, nome: `${x.numero} ${x.nome}` })))
    })
  }, [])
  if (!aprs) return <p>Carregando…</p>
  return (
    <Cadastro tabela="tarefas_padrao" ordem="ordem" edita={pode('cad_padrao')} rotuloNovo="Nova tarefa" titulo="Tarefa padrão" novo={{ ativo: true, unidade: 'VERBA', ordem: 999 }}
      explica="Lista que a aba Mão de obra oferece para cada obra, sem horas. Mudar aqui não altera obras que já têm as tarefas."
      campos={[
        { chave: 'nome', nome: 'Tarefa', obrigatorio: true, largo: true },
        { chave: 'apropriacao_padrao_id', nome: 'Apropriação', tipo: 'escolha', opcoes: aprs, obrigatorio: true, largo: true },
        { chave: 'unidade', nome: 'Quantidade', tipo: 'escolha', opcoes: unidades, obrigatorio: true },
        { chave: 'obs', nome: 'Produtividade de referência', dica: 'Ex.: 1 oficial faz 1 pavimento por dia', largo: true },
      ]} />
  )
}
