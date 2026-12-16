import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CalendarRange, ChevronDown, ChevronRight, MessageSquareText, Pencil, Plus, StretchHorizontal, Trash2, TriangleAlert } from 'lucide-react'
import { supabase, msgErro } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { brl, brl0, buscarTudo, EH_CONTA, mesAno, normalizar, num, paraNumero, paraTexto, pct, porNumero, PROBLEMAS, qtd, somarMeses } from '../lib/util'
import { BotaoIcone, Janela } from '../components/ui'
import { excluirTarefa, JanelaTarefa } from '../components/Tarefas'

const chaveDe = (t, f, m) => `${t}:${f}:${m}`
const horasCurta = v => (v ? v.toLocaleString('pt-BR', { maximumFractionDigits: v < 100 ? 1 : 0 }) : '')

export default function MaoDeObra({ rev, aoMudar }) {
  const { usuario, pode } = useAuth()
  const [busca] = useSearchParams()
  const alvo = +busca.get('tarefa') || null
  const aberta = rev.situacao === 'edicao'
  const editaDados = aberta && pode('editar_dados')
  const [d, setD] = useState(null)          // { resumo, funcoes, tarefas, equipe, aprs, parametros, disciplinas }
  const [horas, setHoras] = useState(new Map())
  const [parte, setParte] = useState('histograma')
  const [janela, setJanela] = useState(null)      // { tipo, tarefa }
  const [erro, setErro] = useState('')

  // o que muda a cada hora lançada: o rateio mexe em todas as tarefas
  const contas = useCallback(async () => {
    const r = await Promise.all([
      supabase.from('mao_obra_calc').select('*').eq('revisao_id', rev.id).single(),
      supabase.from('funcoes_calc').select('*').eq('revisao_id', rev.id).order('ordem').order('id'),
      supabase.from('tarefas_calc').select('*').eq('revisao_id', rev.id).order('ordem').order('id'),
      supabase.from('equipe_calc').select('funcao_id,mes,horas,necessarias,sugerida,ajuste,pessoas').eq('revisao_id', rev.id).order('funcao_id').order('mes'),
    ])
    const falha = r.find(x => x.error)
    if (falha) throw falha.error
    return { resumo: r[0].data, funcoes: r[1].data, tarefas: r[2].data, equipe: new Map(r[3].data.map(e => [`${e.funcao_id}:${e.mes}`, e])) }
  }, [rev.id])
  const carregarHoras = useCallback(async () => {
    const l = await buscarTudo(() => supabase.from('tarefa_horas').select('tarefa_id,funcao_id,mes,horas_texto,horas').eq('revisao_id', rev.id).order('tarefa_id').order('funcao_id').order('mes'))
    setHoras(new Map(l.map(h => [chaveDe(h.tarefa_id, h.funcao_id, h.mes), h])))
  }, [rev.id])
  const carregar = useCallback(async () => {
    try {
      const [c, a, p, s] = await Promise.all([contas(),
        supabase.from('apropriacoes').select('id,numero,nome,disciplina_id,responsavel_id,situacao').eq('revisao_id', rev.id),
        supabase.from('parametros').select('id,nome,grupo,valor').eq('revisao_id', rev.id).order('id'),
        supabase.from('disciplinas').select('*').order('numero'), carregarHoras()])
      const falha = a.error || p.error || s.error
      if (falha) throw falha
      setD({ ...c, aprs: a.data.sort(porNumero), parametros: p.data, disciplinas: s.data }); setErro('')
    } catch (e) { setErro(msgErro(e)) }
  }, [contas, carregarHoras, rev.id])
  useEffect(() => { carregar() }, [carregar, rev.mo_inicio, rev.mo_meses])

  // várias células seguidas: refaz as contas uma vez só
  const espera = useRef(null)
  const recalcular = useCallback(() => {
    clearTimeout(espera.current)
    espera.current = setTimeout(async () => {
      try { const c = await contas(); setD(v => ({ ...v, ...c })) } catch (e) { setErro(msgErro(e)) }
      aoMudar()
    }, 500)
  }, [contas, aoMudar])
  useEffect(() => () => clearTimeout(espera.current), [])

  // celulas: [{ tarefa_id, funcao_id, mes, horas }]. Devolve a mensagem de erro, ou nada se deu certo.
  const gravar1 = useCallback(async celulas => {
    const { error } = await supabase.rpc('gravar_horas', { p_celulas: celulas })
    if (error) return msgErro(error)
    const ids = [...new Set(celulas.map(c => c.tarefa_id))]
    const r = await supabase.from('tarefa_horas').select('tarefa_id,funcao_id,mes,horas_texto,horas').in('tarefa_id', ids).limit(1000)
    if (r.error) return msgErro(r.error)
    setHoras(v => {
      const n = new Map(v)
      for (const [k, h] of v) if (ids.includes(h.tarefa_id)) n.delete(k)
      for (const h of r.data) n.set(chaveDe(h.tarefa_id, h.funcao_id, h.mes), h)
      return n
    })
    recalcular()
  }, [recalcular])
  // uma gravação por vez: digitando rápido, uma resposta atrasada não cobre a mais nova
  const fila = useRef(Promise.resolve())
  const gravarHoras = useCallback(celulas => (fila.current = fila.current.then(() => gravar1(celulas)).catch(msgErro)), [gravar1])
  async function gravarPessoas(funcao_id, mes, texto) {
    const limpo = texto.trim()
    const pessoas = paraNumero(limpo)
    if (limpo && !(Number.isInteger(pessoas) && pessoas >= 0)) return 'Digite um número inteiro de pessoas, ou deixe vazio para usar a conta.'
    const { error } = limpo
      ? await supabase.from('equipe_ajustes').upsert({ funcao_id, mes, pessoas })
      : await supabase.from('equipe_ajustes').delete().eq('funcao_id', funcao_id).eq('mes', mes)
    if (error) return msgErro(error)
    recalcular()
  }

  if (!d) return erro ? <p className="erro">{erro}</p> : <p>Carregando…</p>
  const apr = new Map(d.aprs.map(a => [a.id, a]))
  const editaTarefa = t => aberta && (pode('editar_todas') || (pode('editar_levantamento') && [null, usuario.id].includes(apr.get(t.apropriacao_id)?.responsavel_id ?? null)))
  const podeIncluir = aberta && (pode('editar_todas') || pode('editar_levantamento'))
  const { resumo } = d
  const mudou = async () => { await carregar(); aoMudar() }
  const porServico = d.tarefas.filter(t => t.forma === 'servico')

  async function incluirPadrao() {
    const { data, error } = await supabase.rpc('incluir_tarefas_padrao', { p_revisao: rev.id })
    if (error) return setErro(msgErro(error))
    if (!data) return alert('Todas as tarefas padrão já estão nesta obra.')
    await mudou()
  }
  return (
    <div className="mo">
      <div className="titulo-linha">
        <div className="segmentos">
          {[['histograma', 'Histograma'], ['funcoes', 'Funções e encargos']].map(([k, v]) => <button type="button" key={k} className={parte === k ? 'ligado' : ''} onClick={() => setParte(k)}>{v}</button>)}
        </div>
        <dl className="numeros">
          <div><dt>Horas das tarefas</dt><dd title={`${num(resumo.horas, 1)} horas`}>{brl0(resumo.custo_horas)}</dd></div>
          <div><dt title="Tempo pago e não usado pelas tarefas. Está diluído no valor delas.">Ociosidade</dt><dd>{brl0(resumo.ociosidade)}{resumo.custo_horas > 0 && <span className="sutil"> ({pct(Math.round(resumo.ociosidade / resumo.custo_horas * 100) / 100)})</span>}</dd></div>
          <div className="forte"><dt>Equipe contratada</dt><dd title={brl(resumo.custo_equipe)}>{brl0(resumo.custo_equipe)}</dd></div>
        </dl>
      </div>
      {erro && <p className="erro">{erro}</p>}
      {parte === 'funcoes' ? <Funcoes funcoes={d.funcoes} rev={rev} edita={editaDados} aoMudar={mudou} /> : (
        <>
          <div className="acoes mo-acoes">
            <button type="button" className={`mini com-icone ${rev.mo_inicio ? 'secundario' : ''}`} disabled={!editaDados} onClick={() => setJanela({ tipo: 'periodo' })}>
              <CalendarRange size={15} /> {rev.mo_inicio ? `${mesAno(rev.mo_inicio)} a ${mesAno(somarMeses(rev.mo_inicio, rev.mo_meses - 1))} (${rev.mo_meses} meses)` : 'Definir início e duração'}
            </button>
            {podeIncluir && <button type="button" className="secundario mini com-icone" onClick={() => setJanela({ tipo: 'tarefa' })}><Plus size={15} /> Tarefa</button>}
            {podeIncluir && d.tarefas.length > 0 && <button type="button" className="secundario mini" onClick={incluirPadrao}>Incluir tarefas padrão que faltam</button>}
          </div>
          {!d.tarefas.length ? (
            <div className="cartao vazio">
              <p>Nenhuma tarefa de mão de obra ainda.</p>
              {podeIncluir && <><p className="sutil">A lista padrão traz as tarefas do Now 111, cada uma na sua apropriação. Depois é só lançar as horas.</p>
                <button type="button" onClick={incluirPadrao}>Começar com as tarefas padrão</button></>}
            </div>
          ) : (
            <Histograma d={d} rev={rev} horas={horas} apr={apr} alvo={alvo} editaTarefa={editaTarefa} editaDados={editaDados}
              gravarHoras={gravarHoras} gravarPessoas={gravarPessoas} abrir={(tipo, tarefa) => setJanela({ tipo, tarefa })}
              excluir={async t => { const falha = await excluirTarefa(t); falha ? setErro(falha) : mudou() }} />
          )}
          {porServico.length > 0 && (
            <div className="cartao">
              <h3>Tarefas por preço de serviço <span className="sutil pequeno">ficam fora do histograma</span></h3>
              <div className="tabela-itens">
                <table>
                  <thead><tr><th>Tarefa</th><th className="num">Qtd</th><th>Un</th><th className="num">Preço</th><th className="num">Total</th></tr></thead>
                  <tbody>
                    {porServico.map(t => {
                      const a = apr.get(t.apropriacao_id)
                      return (
                        <tr key={t.id}>
                          <td className="insumo"><button type="button" className="texto" onClick={() => setJanela({ tipo: 'tarefa', tarefa: t })}>{t.nome}</button>
                            <small><Link to={`/obras/${rev.obra_id}/levantamento/${a?.numero}`}>{a?.numero} {a?.nome}</Link>{t.problemas.map(p => <span key={p} className="selo grave">{PROBLEMAS[p]?.curto ?? p}</span>)}</small></td>
                          <td className="num">{qtd(t.qtd)}</td><td>{t.unidade}</td><td className="num">{t.preco_unit == null ? '–' : num(t.preco_unit)}</td><td className="num forte">{num(t.total)}</td>
                        </tr>
                      )
                    })}
                    <tr className="total"><td colSpan={4}>Total</td><td className="num">{num(porServico.reduce((s, t) => s + t.total, 0))}</td></tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
      {janela?.tipo === 'periodo' && <Periodo rev={rev} temHoras={horas.size > 0} aoFechar={() => setJanela(null)} aoSalvar={aoMudar} />}
      {janela?.tipo === 'tarefa' && <JanelaTarefa tarefa={janela.tarefa} apropriacoes={d.aprs.filter(a => a.situacao !== 'nao_se_aplica' && editaTarefa({ apropriacao_id: a.id }))} rev={rev} parametros={d.parametros}
        edita={!janela.tarefa || editaTarefa(janela.tarefa)} ordem={Math.max(0, ...d.tarefas.map(t => t.ordem)) + 1} aoFechar={() => setJanela(null)} aoSalvar={mudou} />}
      {janela?.tipo === 'distribuir' && <Distribuir tarefa={janela.tarefa} funcoes={d.funcoes} rev={rev} horas={horas} gravar={gravarHoras} aoFechar={() => setJanela(null)} />}
    </div>
  )
}

// Uma tabela só: pessoas por função em cima, horas por tarefa embaixo, meses nas colunas
function Histograma({ d, rev, horas, apr, alvo, editaTarefa, editaDados, gravarHoras, gravarPessoas, abrir, excluir }) {
  const [texto, setTexto] = useState('')
  const [disc, setDisc] = useState(0)
  const [abertas, setAbertas] = useState(() => new Set(alvo ? [alvo] : []))
  const [ativa, setAtiva] = useState(null)        // célula em edição: 'h:tarefa:funcao:mes' ou 'p:funcao:mes'
  const [erro, setErro] = useState('')
  const caixa = useRef(null)
  const meses = useMemo(() => Array.from({ length: rev.mo_meses }, (_, i) => i + 1), [rev.mo_meses])
  useEffect(() => { if (alvo) caixa.current?.querySelector(`[data-tarefa="${alvo}"]`)?.scrollIntoView({ block: 'center' }) }, [alvo])

  const todas = d.tarefas.filter(t => t.forma === 'equipe')
  const f = normalizar(texto)
  const tarefas = todas.filter(t => (!disc || apr.get(t.apropriacao_id)?.disciplina_id === disc) && (!f || normalizar(t.nome).includes(f)))
  const discs = d.disciplinas.filter(x => todas.some(t => apr.get(t.apropriacao_id)?.disciplina_id === x.id))
  const porTarefaMes = useMemo(() => {
    const m = new Map()
    for (const h of horas.values()) { const k = `${h.tarefa_id}:${h.mes}`; m.set(k, (m.get(k) ?? 0) + h.horas) }
    return m
  }, [horas])
  const pessoasMes = meses.map(m => d.funcoes.reduce((s, x) => s + (d.equipe.get(`${x.id}:${m}`)?.pessoas ?? 0), 0))
  const maximo = Math.max(1, ...pessoasMes)

  // ações dentro de um ref: as linhas são memorizadas e não redesenham por causa delas
  const avisar = (rotulo, v, falha) => setErro(falha ? `${rotulo}: "${v.trim()}" não foi gravado. ${falha}` : '')
  const acoes = useRef()
  acoes.current = {
    ativar: setAtiva,
    soltar: k => setAtiva(v => (v === k ? null : v)),
    alternar: id => setAbertas(v => { const n = new Set(v); n.has(id) ? n.delete(id) : n.add(id); return n }),
    abrir, excluir,
    async gravar(rotulo, t, func, mes, v) { avisar(rotulo, v, await gravarHoras([{ tarefa_id: t, funcao_id: func, mes, horas: v }])) },
    async pessoas(rotulo, func, mes, v) { avisar(rotulo, v, await gravarPessoas(func, mes, v)) },
    // colar do Excel: meses para a direita, funções para baixo
    async colar(t, func, mes, conteudo) {
      const i0 = d.funcoes.findIndex(x => x.id === func)
      const linhas = conteudo.replace(/\r/g, '').replace(/\n$/, '').split('\n').map(l => l.split('\t'))
      const celulas = []
      for (const [i, l] of linhas.entries()) for (const [j, v] of l.entries()) {
        const funcao = d.funcoes[i0 + i]
        if (!funcao || mes + j > rev.mo_meses) return setErro('O que foi colado passa do fim do histograma. Nada foi gravado.')
        const limpo = v.trim()
        celulas.push({ tarefa_id: t, funcao_id: funcao.id, mes: mes + j, horas: /^-?$/.test(limpo) ? '' : limpo.includes(',') ? limpo.replace(/\./g, '') : limpo })
      }
      setAtiva(null)
      setErro((await gravarHoras(celulas)) ?? '')
    },
  }
  const tudoAberto = tarefas.length > 0 && tarefas.every(t => abertas.has(t.id))
  return (
    <>
      <div className="linha mo-filtro">
        <input className="busca" value={texto} onChange={e => setTexto(e.target.value)} placeholder="Procurar tarefa…" aria-label="Procurar tarefa" />
        <select value={disc} onChange={e => setDisc(+e.target.value)} aria-label="Disciplina">
          <option value={0}>Todas as disciplinas</option>
          {discs.map(x => <option key={x.id} value={x.id}>{x.numero} {x.nome}</option>)}
        </select>
        <button type="button" className="secundario mini" onClick={() => setAbertas(tudoAberto ? new Set() : new Set(tarefas.map(t => t.id)))}>{tudoAberto ? 'Recolher todas' : 'Abrir todas'}</button>
      </div>
      {erro && <p className="erro">{erro}</p>}
      <div className="histo" ref={caixa}>
        <table>
          <thead>
            <tr><th className="fixa">Pessoas por mês</th><th className="num">Horas</th><th className="num">Valor</th>
              {meses.map(m => <th key={m} className="mes">{rev.mo_inicio ? mesAno(somarMeses(rev.mo_inicio, m - 1)) : `mês ${m}`}</th>)}</tr>
          </thead>
          <tbody>
            <tr className="barras">
              <td className="fixa sutil pequeno">Equipe total: {num(d.resumo.pessoas_mes, 0)} pessoas-mês, pico de {Math.max(...pessoasMes)}</td><td /><td />
              {pessoasMes.map((n, i) => <td key={i} title={`${n} ${n === 1 ? 'pessoa' : 'pessoas'}`}><span className="barra" style={{ height: `${n / maximo * 44}px` }} /><b>{n || ''}</b></td>)}
            </tr>
            {d.funcoes.map(x => {
              const linha = meses.map(m => d.equipe.get(`${x.id}:${m}`))
              const total = linha.reduce((s, e) => s + (e?.pessoas ?? 0), 0)
              return (
                <tr key={x.id}>
                  <td className="fixa">{x.nome}</td>
                  <td className="num sutil">{num(linha.reduce((s, e) => s + (e?.horas ?? 0), 0), 0)}</td><td className="num">{num(total * (x.custo_mes ?? 0), 0)}</td>
                  {linha.map((e, i) => {
                    const k = `p:${x.id}:${i + 1}`
                    const falta = e && e.pessoas < e.necessarias
                    const dica = e && `${num(e.horas, 1)} h pedem ${e.necessarias}${e.sugerida !== e.necessarias ? `; a conta mantém ${e.sugerida} para não demitir e contratar` : ''}${e.ajuste != null ? `. Ajustado à mão para ${e.ajuste}` : ''}`
                    return (
                      <Celula key={i} k={k} ativa={ativa === k} edita={editaDados} titulo={dica} acoes={acoes} className={`${e?.ajuste != null ? 'ajustada' : ''} ${falta ? 'falta' : ''}`}
                        mostra={e?.pessoas || (e?.ajuste != null ? '0' : '')} salvo={e?.ajuste == null ? '' : String(e.ajuste)} dicaCampo={String(e?.sugerida ?? '')}
                        rotulo={`${x.nome}, mês ${i + 1}`} gravar={v => acoes.current.pessoas(`${x.nome}, mês ${i + 1}`, x.id, i + 1, v)} vizinhos={[i > 0 && `p:${x.id}:${i}`, i + 1 < meses.length && `p:${x.id}:${i + 2}`]} />
                    )
                  })}
                </tr>
              )
            })}
            <tr className="divisa"><th className="fixa">Horas por tarefa</th><th className="num" /><th className="num" />{meses.map(m => <th key={m} />)}</tr>
            {tarefas.map(t => (
              <Tarefa key={t.id} t={t} a={apr.get(t.apropriacao_id)} obra={rev.obra_id} meses={meses} funcoes={d.funcoes} aberta={abertas.has(t.id)} alvo={t.id === alvo} edita={editaTarefa(t)}
                horas={horas} soma={porTarefaMes} ativa={ativa?.startsWith(`h:${t.id}:`) ? ativa : null} acoes={acoes} />
            ))}
            {!tarefas.length && <tr><td className="fixa sutil">Nada encontrado.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="sutil pequeno">Clique na tarefa para lançar as horas por função. Na equipe, digitar um número troca a conta, e apagar volta para ela. <span className="amostra ajustada">Sublinhado</span> foi ajustado à mão, e <span className="amostra falta">vermelho</span> tem menos gente do que as horas pedem.</p>
    </>
  )
}

const Tarefa = memo(function Tarefa({ t, a, obra, meses, funcoes, aberta, alvo, edita, horas, soma, ativa, acoes }) {
  const Seta = aberta ? ChevronDown : ChevronRight
  return (
    <>
      <tr className={`tarefa ${aberta ? 'aberta' : ''} ${alvo ? 'alvo' : ''}`} data-tarefa={t.id}>
        <td className="fixa">
          <button type="button" className="mo-nome" onClick={() => acoes.current.alternar(t.id)} aria-expanded={aberta} title={t.nome}>
            <Seta size={15} /><span>{t.nome}</span>{t.problemas.length > 0 && <TriangleAlert size={13} className="alerta" aria-label={t.problemas.map(p => PROBLEMAS[p]?.nome ?? p).join(', ')} />}
          </button>
        </td>
        <td className="num">{t.horas ? num(t.horas, 0) : '–'}</td><td className="num">{num(t.total, 0)}</td>
        {meses.map(m => <td key={m} className="cel soma">{horasCurta(soma.get(`${t.id}:${m}`))}</td>)}
      </tr>
      {aberta && (
        <tr className="mo-detalhe">
          <td className="fixa">
            <Link to={`/obras/${obra}/levantamento/${a?.numero}`} className="pequeno">{a?.numero} {a?.nome}</Link>
            <span className="sutil pequeno">{t.qtd > 0 && `${qtd(t.qtd)} ${t.unidade?.toLowerCase()} · ${brl(t.preco_unit)} cada`}</span>
            <span className="mo-botoes">
              {edita && <BotaoIcone icone={StretchHorizontal} titulo="Distribuir horas entre os meses" aoClicar={() => acoes.current.abrir('distribuir', t)} tamanho={16} />}
              <BotaoIcone icone={t.obs && !edita ? MessageSquareText : Pencil} titulo={edita ? 'Editar tarefa' : 'Ver tarefa'} aoClicar={() => acoes.current.abrir('tarefa', t)} tamanho={15} />
              {edita && <BotaoIcone icone={Trash2} titulo="Excluir tarefa" perigo aoClicar={() => acoes.current.excluir(t)} tamanho={15} />}
            </span>
          </td>
          <td colSpan={2 + meses.length} className="sutil pequeno obs">{t.obs}</td>
        </tr>
      )}
      {aberta && funcoes.map((x, n) => {
        const linha = meses.map(m => horas.get(chaveDe(t.id, x.id, m)))
        const total = linha.reduce((s, h) => s + (h?.horas ?? 0), 0)
        return (
          <tr key={x.id} className={`mo-funcao ${total ? '' : 'sem'}`}>
            <td className="fixa">{x.nome}</td><td className="num">{total ? num(total, 1) : ''}</td><td className="num sutil" title="Custo das horas, sem a ociosidade">{total ? num(total * (x.custo_hora ?? 0), 0) : ''}</td>
            {linha.map((h, i) => {
              const m = i + 1, k = `h:${t.id}:${x.id}:${m}`
              const perto = (func, mes) => func && mes >= 1 && mes <= meses.length ? `h:${t.id}:${func.id}:${mes}` : null
              return <Celula key={i} k={k} ativa={ativa === k} edita={edita} acoes={acoes} mostra={horasCurta(h?.horas)} salvo={h?.horas_texto ?? ''} rotulo={`${x.nome}, mês ${m}`}
                titulo={h && (EH_CONTA.test(h.horas_texto) ? `${h.horas_texto} = ${num(h.horas, 2)} h` : `${num(h.horas, 2)} h`)} gravar={v => acoes.current.gravar(`${x.nome}, mês ${m}`, t.id, x.id, m, v)}
                colar={c => acoes.current.colar(t.id, x.id, m, c)} vizinhos={[perto(x, m - 1), perto(x, m + 1), perto(funcoes[n - 1], m), perto(funcoes[n + 1], m)]} />
            })}
          </tr>
        )
      })}
    </>
  )
})

// Mostra o número; com clique (ou Enter) vira campo. Tab e setas andam como no Excel.
function Celula({ k, ativa, edita, mostra, salvo, dicaCampo, titulo, rotulo, className = '', acoes, gravar, colar, vizinhos }) {
  const [esq, dir, cima, baixo] = vizinhos
  const ir = para => acoes.current.ativar(para ?? null)
  if (!ativa || !edita) {
    return (
      <td className={`cel ${className} ${edita ? 'edita' : ''}`} title={titulo || undefined}>
        {edita ? <button type="button" aria-label={`${rotulo}: ${mostra || 'vazio'}`} onClick={() => ir(k)}>{mostra}</button> : mostra}
      </td>
    )
  }
  return <td className={`cel ativa ${className}`}><Campo {...{ salvo, dicaCampo, rotulo, gravar, colar, ir, esq, dir, cima, baixo }} soltar={() => acoes.current.soltar(k)} /></td>
}

function Campo({ salvo, dicaCampo, rotulo, gravar, colar, ir, soltar, esq, dir, cima, baixo }) {
  const [v, setV] = useState(salvo)
  const fim = useRef(false)          // já gravou ou desistiu: o blur que vem depois não repete
  const campo = useRef(null)
  useEffect(() => { campo.current?.select() }, [])
  // grava por trás e já anda para a próxima célula
  function sair(para) {
    if (fim.current) return
    fim.current = true
    if (v.trim() !== salvo) gravar(v)
    para === undefined ? soltar() : ir(para)
  }
  const tecla = e => {
    const c = e.currentTarget, inicio = c.selectionStart === 0, final = c.selectionEnd === v.length, tudo = inicio && final
    const para = { Enter: baixo, Tab: e.shiftKey ? esq : dir, ArrowDown: baixo, ArrowUp: cima,
      ...((tudo || inicio) && { ArrowLeft: esq }), ...((tudo || final) && { ArrowRight: dir }) }
    if (e.key === 'Escape') { fim.current = true; ir(null) }
    else if (e.key in para && (para[e.key] || e.key === 'Enter')) { e.preventDefault(); sair(para[e.key] ?? null) }
  }
  return <input ref={campo} value={v} autoFocus inputMode="text" aria-label={rotulo} placeholder={dicaCampo} onChange={e => setV(e.target.value)} onKeyDown={tecla}
    onBlur={() => sair()} onPaste={colar && (e => {
      const c = e.clipboardData.getData('text')
      if (/[\t\n]/.test(c.replace(/\r?\n$/, ''))) { e.preventDefault(); fim.current = true; colar(c) }
    })} />
}

// Espalha um total de horas por igual entre dois meses
function Distribuir({ tarefa, funcoes, rev, horas, gravar, aoFechar }) {
  const usada = funcoes.find(x => [...horas.values()].some(h => h.tarefa_id === tarefa.id && h.funcao_id === x.id)) ?? funcoes[0]
  const [f, setF] = useState({ funcao: usada?.id ?? '', total: '', de: 1, ate: rev.mo_meses })
  const [conta, setConta] = useState(null)        // { total, porMes }
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const rotulo = m => (rev.mo_inicio ? mesAno(somarMeses(rev.mo_inicio, m - 1)) : `mês ${m}`)
  const meses = Array.from({ length: rev.mo_meses }, (_, i) => i + 1)
  const n = f.ate - f.de + 1
  const tem = [...horas.values()].filter(h => h.tarefa_id === tarefa.id && h.funcao_id === +f.funcao).reduce((s, h) => s + h.horas, 0)
  const dia = rev.horas_dia

  useEffect(() => {
    setConta(null); setErro('')
    if (!f.total.trim()) return
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc('calcular', { p_texto: f.total })
      error ? setErro(msgErro(error)) : data > 0 ? setConta(data) : setErro('Informe um total de horas maior que zero.')
    }, 350)
    return () => clearTimeout(t)
  }, [f.total])
  async function enviar(e) {
    e.preventDefault()
    if (!conta || n < 1) return
    const cada = Math.floor(conta / n * 100) / 100
    // a sobra do arredondamento fica no último mês, para o total fechar
    const valor = m => (m < f.de || m > f.ate ? '' : paraTexto(m === f.ate ? +(conta - cada * (n - 1)).toFixed(2) : cada))
    setSalvando(true)
    const falha = await gravar(meses.map(m => ({ tarefa_id: tarefa.id, funcao_id: +f.funcao, mes: m, horas: valor(m) })))
    setSalvando(false)
    falha ? setErro(falha) : aoFechar()
  }
  return (
    <Janela titulo="Distribuir horas" aoFechar={aoFechar} largura={520}>
      <form onSubmit={enviar}>
        <p><b>{tarefa.nome}</b>{tarefa.obs && <><br /><span className="sutil pequeno">{tarefa.obs}</span></>}</p>
        <label>Função<select value={f.funcao} onChange={e => setF({ ...f, funcao: e.target.value })}>{funcoes.map(x => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></label>
        <label>Total de horas<input value={f.total} onChange={e => setF({ ...f, total: e.target.value })} placeholder={`Ex.: ${tarefa.qtd > 1 ? qtd(tarefa.qtd) : 5}*${paraTexto(dia)}`} required autoFocus /></label>
        <p className="sutil pequeno">Aceita conta. Uma pessoa em um dia = {qtd(dia)} h. {tarefa.qtd > 1 && `Esta tarefa tem ${qtd(tarefa.qtd)} ${tarefa.unidade.toLowerCase()}.`}</p>
        <div className="linha">
          <label>De<select value={f.de} onChange={e => setF({ ...f, de: +e.target.value, ate: Math.max(+e.target.value, f.ate) })}>{meses.map(m => <option key={m} value={m}>{rotulo(m)}</option>)}</select></label>
          <label>Até<select value={f.ate} onChange={e => setF({ ...f, ate: +e.target.value })}>{meses.filter(m => m >= f.de).map(m => <option key={m} value={m}>{rotulo(m)}</option>)}</select></label>
        </div>
        {conta > 0 && <p className="conta-preco">{num(conta, 1)} h ÷ {n} {n === 1 ? 'mês' : 'meses'} = <b>{num(conta / n, 1)} h por mês</b></p>}
        {tem > 0 && <p className="aviso pequeno">Substitui as {num(tem, 1)} horas já lançadas desta função nesta tarefa.</p>}
        {erro && <p className="erro">{erro}</p>}
        <button disabled={!conta || salvando}>{salvando ? 'Gravando…' : 'Distribuir'}</button>
      </form>
    </Janela>
  )
}

function Periodo({ rev, temHoras, aoFechar, aoSalvar }) {
  const [f, setF] = useState({ inicio: (rev.mo_inicio ?? '').slice(0, 7), meses: String(rev.mo_meses), mover: true })
  const [erro, setErro] = useState('')
  const mudouInicio = rev.mo_inicio && f.inicio && f.inicio !== rev.mo_inicio.slice(0, 7)
  async function enviar(e) {
    e.preventDefault()
    const { error } = await supabase.rpc('definir_periodo', { p_revisao: rev.id, p_inicio: `${f.inicio}-01`, p_meses: +f.meses, p_mover: f.mover })
    if (error) return setErro(msgErro(error))
    await aoSalvar(); aoFechar()
  }
  return (
    <Janela titulo="Período da mão de obra" aoFechar={aoFechar}>
      <form onSubmit={enviar}>
        <div className="linha">
          <label>Primeiro mês<input type="month" value={f.inicio} onChange={e => setF({ ...f, inicio: e.target.value })} required autoFocus /></label>
          <label>Duração (meses)<input type="number" min={1} max={84} value={f.meses} onChange={e => setF({ ...f, meses: e.target.value })} required /></label>
        </div>
        {mudouInicio && temHoras && (
          <>
            <label className="check"><input type="radio" name="mover" checked={f.mover} onChange={() => setF({ ...f, mover: true })} /> Levar as horas junto (a obra mudou de data)</label>
            <label className="check"><input type="radio" name="mover" checked={!f.mover} onChange={() => setF({ ...f, mover: false })} /> Manter cada hora no mesmo mês do calendário</label>
          </>
        )}
        {erro && <p className="erro">{erro}</p>}
        <button>Salvar</button>
      </form>
    </Janela>
  )
}

function Funcoes({ funcoes, rev, edita, aoMudar }) {
  const [erro, setErro] = useState('')
  const [nova, setNova] = useState('')
  async function rodar(acao) {
    setErro('')
    const { data, error } = await acao
    if (error) { setErro(/foreign key/i.test(error.message) ? 'Esta função tem horas lançadas no histograma. Apague as horas antes.' : msgErro(error)); return false }
    if (data && !data.length) { setErro('Você não pode mudar os dados desta obra.'); return false }
    await aoMudar(); return true
  }
  const mudar = (x, campo) => v => rodar(supabase.from('funcoes').update({ [campo]: v }).eq('id', x.id).select('id'))
  return (
    <div className="cartao">
      <div className="linha mo-jornada">
        <div className="campo">Horas por dia<CampoNumero valor={rev.horas_dia} rotulo="Horas por dia" edita={edita} salvar={v => rodar(supabase.from('revisoes').update({ horas_dia: v }).eq('id', rev.id).select('id'))} /></div>
        <div className="campo">Dias por mês<CampoNumero valor={rev.dias_mes} rotulo="Dias por mês" edita={edita} salvar={v => rodar(supabase.from('revisoes').update({ dias_mes: v }).eq('id', rev.id).select('id'))} /></div>
        <p className="sutil pequeno">Uma pessoa trabalha {num(rev.horas_dia * rev.dias_mes, 1)} h por mês. Encargos (PIV) é o fator sobre o salário: 1,80 quer dizer salário + 80%. Estes valores são só desta obra e não seguem o INCC.</p>
      </div>
      {erro && <p className="erro">{erro}</p>}
      <div className="tabela-itens mo-funcoes">
        <table>
          <thead><tr><th>Função</th><th className="num">Salário (R$)</th><th className="num">Encargos (PIV)</th><th className="num">Custo por mês</th><th className="num">Custo por hora</th>{edita && <th />}</tr></thead>
          <tbody>
            {funcoes.map(x => (
              <tr key={x.id}>
                <td className="nome">{x.nome}</td>
                <td className="num"><CampoNumero valor={x.salario} rotulo={`Salário de ${x.nome}`} edita={edita} vazio salvar={mudar(x, 'salario')} /></td>
                <td className="num"><CampoNumero valor={x.encargos} rotulo={`Encargos de ${x.nome}`} edita={edita} salvar={mudar(x, 'encargos')} /></td>
                <td className="num">{x.custo_mes ? num(x.custo_mes) : <span className="selo grave">sem salário</span>}</td><td className="num">{x.custo_hora ? num(x.custo_hora) : '–'}</td>
                {edita && <td className="fim"><BotaoIcone icone={Trash2} titulo="Excluir função" perigo tamanho={15} aoClicar={() => rodar(supabase.from('funcoes').delete().eq('id', x.id).select('id'))} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edita && (
        <form className="linha espaco" onSubmit={async e => {
          e.preventDefault()
          if (await rodar(supabase.from('funcoes').insert({ revisao_id: rev.id, nome: nova, ordem: Math.max(0, ...funcoes.map(x => x.ordem)) + 1 }).select('id'))) setNova('')
        }}>
          <label>Nova função<input value={nova} onChange={e => setNova(e.target.value)} placeholder="Ex.: Encarregado" required /></label>
          <button className="secundario">Incluir</button>
        </form>
      )}
    </div>
  )
}

function CampoNumero({ valor, rotulo, edita, vazio, salvar }) {
  const salvo = paraTexto(valor == null ? null : +valor.toFixed(4))      // só grava se a pessoa mudar
  const [v, setV] = useState(salvo)
  const [ruim, setRuim] = useState(false)
  useEffect(() => { setV(salvo); setRuim(false) }, [salvo])
  if (!edita) return <b>{valor == null ? '–' : valor.toLocaleString('pt-BR', { maximumFractionDigits: 4 })}</b>
  async function gravar() {
    if (v.trim() === salvo) return setRuim(false)
    const n = paraNumero(v)
    if (n == null ? !vazio : !(n >= 0)) return setRuim(true)
    if (!(await salvar(n))) setRuim(true)
  }
  return <input value={v} className={ruim ? 'ruim' : ''} inputMode="decimal" aria-label={rotulo} onChange={e => setV(e.target.value)} onFocus={e => e.target.select()} onBlur={gravar} onKeyDown={e => e.key === 'Enter' && e.target.blur()} />
}
