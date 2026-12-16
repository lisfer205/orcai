import { useCallback, useEffect, useState } from 'react'
import { Pencil, Plus } from 'lucide-react'
import { supabase, msgErro } from '../lib/supabase'
import { normalizar, num, paraNumero, paraTexto } from '../lib/util'
import { BotaoIcone, Chave, Janela } from './ui'

// Lista com busca e janela de edição, para as tabelas simples da base.
// campos: [{ chave, nome, tipo: 'texto' | 'numero' | 'escolha', opcoes, mostra, obrigatorio, dica, largo, soJanela }]
export default function Cadastro({ tabela, ordem = 'nome', campos, novo, edita, rotuloNovo, titulo, explica, aviso, ajustar = d => d }) {
  const [lista, setLista] = useState(null)
  const [texto, setTexto] = useState('')
  const [janela, setJanela] = useState(null)
  const [erro, setErro] = useState('')
  const carregar = useCallback(async () => {
    const { data, error } = await supabase.from(tabela).select('*').order(ordem).order('id')
    error ? setErro(msgErro(error)) : setLista(data)
  }, [tabela, ordem])
  useEffect(() => { carregar() }, [carregar])
  if (erro) return <p className="erro">{erro}</p>
  if (!lista) return <p>Carregando…</p>
  const valor = (c, l) => (c.mostra ? c.mostra(l) : c.tipo === 'numero' ? (l[c.chave] == null ? '–' : num(l[c.chave])) : c.tipo === 'escolha' ? c.opcoes.find(o => String(o.id) === String(l[c.chave]))?.nome ?? '–' : l[c.chave])
  const palavras = normalizar(texto).split(' ').filter(Boolean)
  const visiveis = lista.filter(l => palavras.every(p => normalizar(campos.map(c => (c.tipo === 'numero' ? '' : c.tipo === 'escolha' ? valor(c, l) : l[c.chave])).join(' ')).includes(p)))
  const colunas = campos.filter(c => !c.soJanela)
  return (
    <>
      {explica && <p className="sutil pequeno">{explica}</p>}
      <div className="linha">
        {lista.length > 12 && <input className="busca" value={texto} onChange={e => setTexto(e.target.value)} placeholder="Procurar…" aria-label="Procurar" />}
        {edita && <button className="com-icone" onClick={() => setJanela(novo)}><Plus size={17} /> {rotuloNovo}</button>}
      </div>
      <div className="tabela-rolavel">
        <table>
          <thead><tr>{colunas.map(c => <th key={c.chave} className={c.tipo === 'numero' ? 'num' : ''}>{c.nome}</th>)}<th /></tr></thead>
          <tbody>{visiveis.map(l => (
            <tr key={l.id} className={l.ativo ? '' : 'inativa'}>
              {colunas.map(c => <td key={c.chave} className={c.tipo === 'numero' ? 'num' : ''}>{valor(c, l)}</td>)}
              <td className="fim">{edita && <BotaoIcone icone={Pencil} titulo="Editar" aoClicar={() => setJanela(l)} tamanho={15} />}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p className="sutil pequeno">{num(visiveis.length, 0)} de {num(lista.length, 0)}</p>
      {janela && <Editar {...{ tabela, campos, titulo, aviso, ajustar }} linha={janela} aoFechar={() => setJanela(null)} aoSalvar={carregar} />}
    </>
  )
}

function Editar({ tabela, campos, linha, titulo, aviso, ajustar, aoFechar, aoSalvar }) {
  const [f, setF] = useState({ ...Object.fromEntries(campos.map(c => [c.chave, c.tipo === 'numero' ? paraTexto(linha[c.chave]) : linha[c.chave] ?? ''])), ativo: linha.ativo })
  const [erro, setErro] = useState('')
  async function salvar(e) {
    e.preventDefault()
    const dados = { ativo: f.ativo }
    for (const c of campos) {
      const v = c.tipo === 'numero' ? paraNumero(f[c.chave]) : String(f[c.chave]).trim() || null
      if (Number.isNaN(v) || v < 0) return setErro(`${c.nome}: número inválido. Exemplo: 1.234,56`)
      dados[c.chave] = v
    }
    const final = ajustar(dados)
    const { error } = linha.id ? await supabase.from(tabela).update(final).eq('id', linha.id) : await supabase.from(tabela).insert(final)
    if (error) return setErro(msgErro(error))
    await aoSalvar(); aoFechar()
  }
  return (
    <Janela titulo={titulo} aoFechar={aoFechar} largura={560}>
      <form onSubmit={salvar}>
        <div className="linha">
          {campos.map((c, i) => {
            const comum = { value: f[c.chave], onChange: e => setF({ ...f, [c.chave]: e.target.value }), required: c.obrigatorio, autoFocus: i === 0 }
            return (
              <label key={c.chave} className={c.largo ? 'largo' : ''}>{c.nome}
                {c.tipo === 'escolha'
                  ? <select {...comum}><option value="">Escolha…</option>{c.opcoes.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}</select>
                  : <input {...comum} inputMode={c.tipo === 'numero' ? 'decimal' : 'text'} placeholder={c.dica} />}
              </label>
            )
          })}
        </div>
        <Chave ligado={f.ativo} aoMudar={v => setF({ ...f, ativo: v })} rotulo="Ativo" rotuloDesligado="Desativado" />
        {linha.id && aviso && <p className="aviso pequeno">{aviso}</p>}
        {erro && <p className="erro">{erro}</p>}
        <p><button>Salvar</button></p>
      </form>
    </Janela>
  )
}
