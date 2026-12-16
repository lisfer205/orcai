import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link2, MessageSquare, MessageSquareText, Trash2 } from 'lucide-react'
import { supabase, msgErro } from '../lib/supabase'
import { brl, EH_CONTA, mesAno, num, paraNumero, paraTexto, pct, PROBLEMAS, qtd } from '../lib/util'
import { BotaoIcone, Janela } from './ui'
import Multiplicador from './Multiplicador'
import BuscaInsumo from './BuscaInsumo'

// Tabela de itens de uma subapropriação. Enter na quantidade desce para a próxima linha.
export default function Itens({ itens, parametros, edita, rev, multSub, focar, alvo, aoTerminar, recarregarItens, aoDesfazer }) {
  const corpo = useRef(null)
  const [janela, setJanela] = useState(null)       // { tipo, item }
  const campo = id => corpo.current?.querySelector(`tr[data-id="${id}"] input.qtd`)
  useEffect(() => { if (focar) campo(focar)?.focus() }, [focar])
  useEffect(() => { if (alvo) corpo.current?.querySelector(`tr[data-id="${alvo}"]`)?.scrollIntoView({ block: 'center' }) }, [alvo])

  async function salvar(id, campos) {
    const { data, error } = await supabase.from('itens').update(campos).eq('id', id).select('id')
    if (error) return msgErro(error)
    if (!data.length) return 'Não salvou: o item foi excluído ou você não pode editar aqui.'
    await recarregarItens([id])
  }
  async function excluir(item) {
    const { data, error } = await supabase.from('itens').delete().eq('id', item.id)
      .select('subapropriacao_id,ordem,tipo,classe,insumo_id,descricao,unidade,preco,qtd_texto,mult_param_id,mult_texto,perda,perda_motivo,obs,origem')
    if (error) return alert(msgErro(error))
    await recarregarItens([item.id])
    if (data.length) aoDesfazer({
      texto: `"${item.nome}" excluído.`,
      acao: async () => {
        const r = await supabase.from('itens').insert(data[0]).select('id').single()
        r.error ? alert(msgErro(r.error)) : await recarregarItens([r.data.id])
      },
    })
  }
  function proximo(id) {
    const i = itens.findIndex(x => x.id === id)
    const prox = itens[i + 1]
    prox ? campo(prox.id)?.focus() : aoTerminar()
  }
  // as linhas são memorizadas: recebem sempre o mesmo objeto, com as ações atuais dentro
  const acoes = useRef()
  acoes.current = { salvar, excluir, proximo, abrir: (tipo, item) => setJanela({ tipo, item }) }
  const fechar = () => setJanela(null)
  const { tipo, item } = janela ?? {}
  return (
    <>
      <div className="tabela-itens">
        <table>
          <thead><tr>
            <th>Insumo</th><th className="num">Qtd</th><th className="num">Mult</th><th className="num">Perda</th><th>Un</th>
            <th className="num">Qtd total</th><th className="num">Preço</th><th className="num">Total</th><th />
          </tr></thead>
          <tbody ref={corpo}>
            {itens.map(i => <Linha key={i.id} item={i} edita={edita} alvo={i.id === alvo} acoes={acoes} />)}
          </tbody>
        </table>
      </div>
      {tipo === 'mult' && <Multiplicador titulo={item.nome} atual={item.mult_proprio ? item : {}} herdado={multSub} parametros={parametros} aoSalvar={c => salvar(item.id, c)} aoFechar={fechar} />}
      {tipo === 'perda' && <Perda item={item} salvar={c => salvar(item.id, c)} aoFechar={fechar} />}
      {tipo === 'preco' && <Preco item={item} rev={rev} edita={edita} aoFechar={fechar} salvarVerba={c => salvar(item.id, c)}
        aoSalvar={() => recarregarItens(itens.filter(i => i.insumo_id === item.insumo_id).map(i => i.id))} />}
      {tipo === 'obs' && <Observacao item={item} edita={edita} salvar={c => salvar(item.id, c)} aoFechar={fechar} />}
      {tipo === 'trocar' && (
        <Janela titulo="Trocar insumo" aoFechar={fechar} largura={560}>
          <p>Hoje: <b>{item.nome}</b></p>
          <BuscaInsumo autoFoco placeholder="Procure na base…" aoEscolher={async i => {
            const falha = await salvar(item.id, { tipo: 'insumo', insumo_id: i.id, perda: null, perda_motivo: null })
            falha ? alert(falha) : fechar()
          }} />
          <p className="sutil pequeno">A quantidade continua igual. Unidade, perda e preço passam a ser os do novo insumo{item.insumo_id ? '' : ', o que pode mudar o valor da planilha original'}.</p>
          <div className="espaco-busca" />
        </Janela>
      )}
    </>
  )
}

const Linha = memo(function Linha({ item, edita, alvo, acoes }) {
  const salvo = item.qtd_texto ?? ''
  const [texto, setTexto] = useState(salvo)
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [focado, setFocado] = useState(false)
  const campo = useRef(null)
  useEffect(() => { setTexto(salvo); setErro('') }, [salvo])
  useLayoutEffect(() => { if (focado) campo.current?.select() }, [focado])

  async function gravar() {
    if (texto.trim() === salvo) return setErro('')
    setSalvando(true)
    const falha = await acoes.current.salvar(item.id, { qtd_texto: texto.trim() || null })
    setSalvando(false); setErro(falha ?? '')
  }
  // como no Excel: fora do campo aparece o resultado; dentro, a conta
  const ehConta = EH_CONTA.test(salvo) && item.qtd != null
  const mostrarResultado = ehConta && !focado && texto === salvo
  const falta = p => item.problemas.includes(p)
  const ligar = falta('sem_codigo')
  return (
    <>
      <tr data-id={item.id} className={`${item.problemas.length ? 'com-problema' : ''} ${alvo ? 'alvo' : ''} ${salvando ? 'salvando' : ''}`}>
        <td className="insumo">
          <button type="button" className="texto" disabled={!edita || item.tipo === 'verba'} onClick={() => acoes.current.abrir('trocar', item)} title={edita ? 'Trocar insumo' : undefined}>{item.nome}</button>
          <small>
            {item.tipo === 'verba' ? `verba · ${item.classe === 'servico' ? 'serviço' : 'material'}` : item.codigo}
            {item.problemas.map(p => <span key={p} className={`selo ${PROBLEMAS[p]?.grave ? 'grave' : ''}`} title={PROBLEMAS[p]?.como}>{PROBLEMAS[p]?.curto ?? p}</span>)}
          </small>
        </td>
        <td className="num">
          {edita ? (
            <input ref={campo} className={`qtd ${erro ? 'ruim' : ''}`} value={mostrarResultado ? qtd(item.qtd) : texto} inputMode="text" aria-label={`Quantidade de ${item.nome}`}
              title={ehConta ? `Conta: ${salvo}` : 'Aceita conta: 10*2 ou (10/2)+(5^2)'}
              onChange={e => setTexto(e.target.value)} onFocus={() => setFocado(true)} onBlur={() => { setFocado(false); gravar() }}
              onMouseDown={e => { if (!focado) { e.preventDefault(); e.currentTarget.focus() } }}   // o 1º clique seleciona tudo
              onKeyDown={e => {
                if (e.key === 'Enter') { e.preventDefault(); acoes.current.proximo(item.id) }
                if (e.key === 'Escape') { setTexto(salvo); setErro('') }
              }} />
          ) : ehConta ? qtd(item.qtd) : salvo}
          {ehConta && texto === salvo && <small className="conta" title={salvo}>{focado ? `= ${qtd(item.qtd)}` : salvo.replace(/^=/, '')}</small>}
        </td>
        <td className="num">
          <button type="button" className={`texto ${item.mult_proprio ? 'proprio' : ''}`} disabled={!edita} onClick={() => acoes.current.abrir('mult', item)}
            title={item.mult_proprio ? 'Multiplicador só deste item' : 'Da subapropriação'}>{item.multiplicador == null ? '?' : qtd(item.multiplicador)}</button>
        </td>
        <td className="num">
          {item.tipo === 'verba' ? '–' : (
            <button type="button" className={`texto ${item.perda_motivo ? 'proprio' : ''}`} disabled={!edita || !item.insumo_id} onClick={() => acoes.current.abrir('perda', item)}
              title={item.perda_motivo ?? 'Perda da base'}>{pct(item.perda)}</button>
          )}
        </td>
        <td>{item.unidade ?? '–'}</td>
        <td className="num">{qtd(item.qtd_total)}</td>
        <td className="num">
          <button type="button" className={`texto ${item.preco_da_obra ? 'proprio' : ''} ${falta('sem_preco') ? 'ruim' : ''}`} onClick={() => acoes.current.abrir('preco', item)}
            title={item.preco_motivo ?? 'Ver de onde vem o preço'}>{item.preco_unit ? num(item.preco_unit, item.preco_unit < 1 ? 4 : 2) : 'sem preço'}</button>
        </td>
        <td className="num forte">{num(item.total)}</td>
        <td className="fim">
          {edita && ligar && <BotaoIcone icone={Link2} titulo="Ligar a um insumo da base" aoClicar={() => acoes.current.abrir('trocar', item)} tamanho={15} tabIndex={-1} />}
          {(edita || item.obs) && <BotaoIcone icone={item.obs ? MessageSquareText : MessageSquare} titulo={item.obs ? `Observação: ${item.obs}` : 'Escrever observação'}
            className={item.obs ? 'com-obs' : ''} aoClicar={() => acoes.current.abrir('obs', item)} tamanho={16} tabIndex={-1} />}
          {edita && <BotaoIcone icone={Trash2} titulo="Excluir item" perigo aoClicar={() => acoes.current.excluir(item)} tamanho={15} tabIndex={-1} />}
        </td>
      </tr>
      {erro && <tr className="linha-erro"><td colSpan={9}>{erro}</td></tr>}
    </>
  )
})

function Observacao({ item, edita, salvar, aoFechar }) {
  const [texto, setTexto] = useState(item.obs ?? '')
  const [erro, setErro] = useState('')
  async function gravar(obs) {
    const falha = await salvar({ obs })
    falha ? setErro(falha) : aoFechar()
  }
  return (
    <Janela titulo={`Observação · ${item.nome}`} aoFechar={aoFechar}>
      {!edita ? <p className="texto-feedback">{item.obs}</p> : (
        <form onSubmit={e => { e.preventDefault(); gravar(texto.trim() || null) }}>
          <textarea rows={5} maxLength={2000} value={texto} onChange={e => setTexto(e.target.value)} aria-label="Observação" autoFocus
            placeholder="Ex.: medido na prancha HID-03, conferir na revisão do projeto"
            onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); gravar(texto.trim() || null) } }} />
          {erro && <p className="erro">{erro}</p>}
          <div className="acoes">
            <button>Salvar</button>
            {item.obs && <button type="button" className="secundario" onClick={() => gravar(null)}>Apagar observação</button>}
          </div>
        </form>
      )}
    </Janela>
  )
}

function Perda({ item, salvar, aoFechar }) {
  const [valor, setValor] = useState(paraTexto(+(item.perda * 100).toFixed(4)))
  const [motivo, setMotivo] = useState(item.perda_motivo ?? '')
  const [erro, setErro] = useState('')
  async function enviar(e) {
    e.preventDefault()
    const v = paraNumero(valor)
    if (v == null || Number.isNaN(v) || v < 0 || v >= 100) return setErro('Informe uma perda entre 0 e 99%.')
    const falha = await salvar({ perda: +(v / 100).toFixed(6), perda_motivo: motivo })
    falha ? setErro(falha) : aoFechar()
  }
  async function voltar() {
    const falha = await salvar({ perda: null, perda_motivo: null })
    falha ? setErro(falha) : aoFechar()
  }
  return (
    <Janela titulo={`Perda · ${item.nome}`} aoFechar={aoFechar}>
      <form onSubmit={enviar}>
        <p className="sutil pequeno">Na base, a perda deste insumo é {pct(item.perda_base)}.</p>
        <label>Perda neste item (%)<input value={valor} onChange={e => setValor(e.target.value)} inputMode="decimal" autoFocus /></label>
        <label>Motivo<input value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Obrigatório se for diferente da base" /></label>
        {erro && <p className="erro">{erro}</p>}
        <div className="acoes">
          <button>Salvar</button>
          {item.perda_motivo && <button type="button" className="secundario" onClick={voltar}>Voltar para a da base</button>}
        </div>
      </form>
    </Janela>
  )
}

// De onde vem o preço, e a opção de usar outro só nesta obra
function Preco({ item, rev, edita, aoFechar, aoSalvar, salvarVerba }) {
  const daBase = Boolean(item.insumo_id)
  const [meses, setMeses] = useState([])
  const [f, setF] = useState({
    preco: item.preco_da_obra || !daBase ? paraTexto(item.preco_base) : '',
    mes: item.preco_da_obra ? item.mes_preco : rev.mes_incc,
    motivo: item.preco_motivo ?? '',
  })
  const [erro, setErro] = useState('')
  useEffect(() => { supabase.from('incc').select('mes').order('mes', { ascending: false }).then(({ data }) => setMeses(data ?? [])) }, [])

  async function enviar(e) {
    e.preventDefault()
    const preco = paraNumero(f.preco)
    if (!(preco > 0)) return setErro('Informe um preço maior que zero. Exemplo: 1.234,56')
    if (!daBase) {
      const falha = await salvarVerba({ preco })
      return falha ? setErro(falha) : aoFechar()
    }
    const { error } = await supabase.from('precos_obra').upsert({ revisao_id: rev.id, insumo_id: item.insumo_id, preco, mes_preco: f.mes, motivo: f.motivo })
    if (error) return setErro(msgErro(error))
    await aoSalvar(); aoFechar()
  }
  async function voltar() {
    const { error } = await supabase.from('precos_obra').delete().eq('revisao_id', rev.id).eq('insumo_id', item.insumo_id)
    if (error) return setErro(msgErro(error))
    await aoSalvar(); aoFechar()
  }
  return (
    <Janela titulo={item.nome} aoFechar={aoFechar}>
      {daBase && (item.preco_base
        ? <p className="conta-preco">{brl(item.preco_base)} <small>em {mesAno(item.mes_preco)}{item.preco_da_obra && ', preço desta obra'}</small> → <b>{brl(item.preco_unit)}</b> <small>no INCC de {mesAno(rev.mes_incc)}</small></p>
        : <p className="aviso">Este insumo está sem preço na base.</p>)}
      {edita && (
        <form onSubmit={enviar}>
          <h4>{daBase ? 'Usar outro preço só nesta obra' : 'Preço unitário'}</h4>
          <div className="linha">
            <label>Preço (R$)<input value={f.preco} onChange={e => setF({ ...f, preco: e.target.value })} inputMode="decimal" required autoFocus /></label>
            {daBase && (
              <label>Cotado em
                <select value={f.mes} onChange={e => setF({ ...f, mes: e.target.value })}>{meses.map(m => <option key={m.mes} value={m.mes}>{mesAno(m.mes)}</option>)}</select>
              </label>
            )}
          </div>
          {daBase && <label>Motivo<input value={f.motivo} onChange={e => setF({ ...f, motivo: e.target.value })} placeholder="Ex.: cotação do fornecedor para esta obra" required /></label>}
          {daBase && <p className="sutil pequeno">Vale para todos os itens desta obra com este insumo. Para mudar em todas as obras, use a Base de preços.</p>}
          {erro && <p className="erro">{erro}</p>}
          <div className="acoes">
            <button>Salvar</button>
            {item.preco_da_obra && <button type="button" className="secundario" onClick={voltar}>Voltar para o preço da base</button>}
          </div>
        </form>
      )}
    </Janela>
  )
}
