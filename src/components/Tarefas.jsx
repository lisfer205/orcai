import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { MessageSquareText, Pencil, Plus, Trash2 } from 'lucide-react'
import { supabase, msgErro } from '../lib/supabase'
import { brl, EH_CONTA, mesAno, num, paraNumero, paraTexto, PROBLEMAS, qtd } from '../lib/util'
import { BotaoIcone, Janela } from './ui'

// Devolve a mensagem de erro, ou nada se deu certo
export async function excluirTarefa(t) {
  if (!confirm(`Excluir a tarefa "${t.nome}"${t.horas > 0 ? ` com ${num(t.horas, 1)} horas lançadas` : ''}?\n\nNão dá para desfazer.`)) return
  const { data, error } = await supabase.from('tarefas').delete().eq('id', t.id).select('id')
  return error ? msgErro(error) : data.length ? undefined : 'Você não pode excluir esta tarefa.'
}

// Mão de obra dentro de uma apropriação do levantamento
export function TarefasDaApropriacao({ apr, rev, parametros, edita, alvo, aoMudar, aoCarregar }) {
  const [lista, setLista] = useState(null)
  const [janela, setJanela] = useState(null)      // 'nova' | tarefa
  const [erro, setErro] = useState('')

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.from('tarefas_calc').select('*').eq('apropriacao_id', apr.id).order('ordem').order('id')
    if (error) return setErro(msgErro(error))
    setLista(data); aoCarregar(data.reduce((s, t) => s + t.total, 0))
  }, [apr.id, aoCarregar])
  useEffect(() => { carregar() }, [carregar])
  const mudou = async () => { await carregar(); aoMudar() }

  if (erro && !lista) return <p className="erro">{erro}</p>
  if (!lista || (!lista.length && !edita)) return null
  const histograma = `/obras/${rev.obra_id}/mao-de-obra`
  return (
    <div className="cartao sub">
      <div className="sub-topo">
        <b className="mo-titulo">Mão de obra</b>
        {lista.some(t => t.forma === 'equipe') && <Link to={histograma} className="pequeno">ver no histograma</Link>}
        {lista.length > 0 && <span className="sub-total"><span className="sutil pequeno">{lista.length} {lista.length === 1 ? 'tarefa' : 'tarefas'}</span> <b>{brl(lista.reduce((s, t) => s + t.total, 0))}</b></span>}
      </div>
      {erro && <p className="erro">{erro}</p>}
      {lista.length > 0 && (
        <div className="tabela-itens">
          <table>
            <thead><tr><th>Tarefa</th><th className="num">Qtd</th><th>Un</th><th className="num">Horas</th><th className="num">Preço</th><th className="num">Total</th><th /></tr></thead>
            <tbody>
              {lista.map(t => (
                <tr key={t.id} className={`${t.problemas.length ? 'com-problema' : ''} ${t.id === alvo ? 'alvo' : ''}`}>
                  <td className="insumo">{t.nome}
                    <small>
                      {t.forma === 'equipe' ? 'equipe própria' : t.preco_obra ? 'preço por serviço, só desta obra' : 'preço por serviço'}
                      {t.problemas.map(p => <span key={p} className={`selo ${PROBLEMAS[p]?.grave ? 'grave' : ''}`} title={PROBLEMAS[p]?.como}>{PROBLEMAS[p]?.curto ?? p}</span>)}
                    </small>
                  </td>
                  <td className="num" title={EH_CONTA.test(t.qtd_texto ?? '') ? `Conta: ${t.qtd_texto}` : undefined}>{qtd(t.qtd)}</td>
                  <td>{t.unidade}</td>
                  <td className="num">{t.forma === 'equipe' ? num(t.horas, 1) : '–'}</td>
                  <td className="num">{t.preco_unit == null ? '–' : num(t.preco_unit)}</td>
                  <td className="num forte">{num(t.total)}</td>
                  <td className="fim">
                    {t.obs && <BotaoIcone icone={MessageSquareText} titulo={t.obs} className="com-obs" aoClicar={() => setJanela(t)} tamanho={16} />}
                    {edita && <BotaoIcone icone={Pencil} titulo="Editar tarefa" aoClicar={() => setJanela(t)} tamanho={15} />}
                    {edita && <BotaoIcone icone={Trash2} titulo="Excluir tarefa" perigo tamanho={15} aoClicar={async () => { const falha = await excluirTarefa(t); falha ? setErro(falha) : mudou() }} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {edita && <button type="button" className="secundario mini com-icone mo-incluir" onClick={() => setJanela('nova')}><Plus size={15} /> Tarefa</button>}
      {janela && <JanelaTarefa tarefa={janela === 'nova' ? null : janela} apr={apr} rev={rev} parametros={parametros} edita={edita}
        ordem={Math.max(0, ...lista.map(t => t.ordem)) + 1} aoFechar={() => setJanela(null)} aoSalvar={mudou} />}
    </div>
  )
}

// Criar ou editar. Sem "apr", pede a apropriação (lista "apropriacoes").
export function JanelaTarefa({ tarefa, apr, apropriacoes, rev, parametros, edita = true, ordem = 1, aoFechar, aoSalvar }) {
  const [servicos, setServicos] = useState([])
  const [f, setF] = useState({
    apropriacao_id: tarefa?.apropriacao_id ?? apr?.id ?? '', nome: tarefa?.nome ?? '', forma: tarefa?.forma ?? 'equipe',
    unidade: tarefa?.unidade ?? '', param: tarefa?.qtd_param_id ?? '', qtd: tarefa ? tarefa.qtd_texto ?? '' : '1',
    servico: tarefa?.servico_id ?? '', preco: paraTexto(tarefa?.preco_obra), motivo: tarefa?.preco_motivo ?? '', obs: tarefa?.obs ?? '',
  })
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  useEffect(() => { supabase.from('servicos').select('*').order('nome').then(({ data }) => setServicos(data ?? [])) }, [])
  const campo = k => ({ value: f[k], onChange: e => setF({ ...f, [k]: e.target.value }) })
  const porServico = f.forma === 'servico'
  const servico = servicos.find(s => s.id === +f.servico)

  function escolherServico(e) {
    const s = servicos.find(x => x.id === +e.target.value)
    const p = s && parametros.find(x => x.nome === s.unidade)
    setF({ ...f, servico: e.target.value, ...(s && { nome: f.nome || s.nome, unidade: s.unidade, ...(!tarefa && { param: p?.id ?? '', qtd: '' }) }) })
  }
  async function enviar(e) {
    e.preventDefault(); setErro('')
    const preco = porServico ? paraNumero(f.preco) : null
    if (Number.isNaN(preco) || preco < 0) return setErro('Preço inválido. Exemplo: 1.234,56')
    if (porServico && !servico && !preco) return setErro('Escolha o serviço da base ou digite o preço.')
    const param = parametros.find(p => p.id === +f.param)
    const dados = {
      nome: f.nome, forma: f.forma, unidade: param ? param.nome : f.unidade.trim() || null,
      qtd_param_id: param?.id ?? null, qtd_texto: param ? null : f.qtd.trim() || null, obs: f.obs.trim() || null,
      // a tarefa de equipe guarda o serviço e o preço, para o caso de voltar
      ...(porServico && { servico_id: servico?.id ?? null, preco: preco || null, preco_motivo: f.motivo.trim() || null }),
    }
    setSalvando(true)
    const r = tarefa
      ? await supabase.from('tarefas').update(dados).eq('id', tarefa.id).select('id')
      : await supabase.from('tarefas').insert({ ...dados, apropriacao_id: +f.apropriacao_id, ordem }).select('id')
    setSalvando(false)
    if (r.error) return setErro(msgErro(r.error))
    if (!r.data.length) return setErro('Não salvou: a tarefa foi excluída ou você não pode editar aqui.')
    await aoSalvar(r.data[0].id); aoFechar()
  }
  const grupos = [...new Set(parametros.map(p => p.grupo))]
  return (
    <Janela titulo={tarefa ? 'Tarefa de mão de obra' : 'Nova tarefa de mão de obra'} aoFechar={aoFechar} largura={560}>
      <form onSubmit={enviar}>
        <fieldset disabled={!edita} className="sem-borda">
          {!apr && !tarefa && (
            <label>Apropriação
              <select {...campo('apropriacao_id')} required>
                <option value="">Escolha…</option>
                {apropriacoes.map(a => <option key={a.id} value={a.id}>{a.numero} {a.nome}</option>)}
              </select>
            </label>
          )}
          <div className="segmentos">
            <button type="button" className={porServico ? '' : 'ligado'} onClick={() => setF({ ...f, forma: 'equipe' })}>Equipe própria (histograma)</button>
            <button type="button" className={porServico ? 'ligado' : ''} onClick={() => setF({ ...f, forma: 'servico' })}>Preço por serviço</button>
          </div>
          <p className="sutil pequeno">{porServico ? 'Vale a quantidade × o preço do serviço.' : 'O valor vem das horas lançadas na aba Mão de obra.'}
            {tarefa?.horas > 0 && porServico && ` As ${num(tarefa.horas, 1)} horas lançadas saem da conta, mas ficam guardadas.`}</p>
          {porServico && (
            <label>Serviço da base
              <select value={f.servico} onChange={escolherServico}>
                <option value="">Nenhum (digitar o preço)</option>
                {servicos.filter(s => s.ativo || s.id === +f.servico).map(s => <option key={s.id} value={s.id}>{s.nome}</option>)}
              </select>
            </label>
          )}
          <label>Nome<input {...campo('nome')} placeholder="Ex.: Serviço de tubulação na laje" required autoFocus={!tarefa} /></label>
          <div className="linha">
            <label>Quantidade
              <select {...campo('param')}>
                <option value="">Digitar</option>
                {grupos.map(g => <optgroup key={g} label={g}>{parametros.filter(p => p.grupo === g).map(p => <option key={p.id} value={p.id}>{p.nome} ({p.valor == null ? 'vazio' : qtd(p.valor)})</option>)}</optgroup>)}
              </select>
            </label>
            {!f.param && <label>Número ou conta<input {...campo('qtd')} placeholder="Ex.: 23,5 ou 2*13" /></label>}
            {!f.param && <label>Unidade<input {...campo('unidade')} placeholder="VERBA" /></label>}
          </div>
          {porServico && (
            <>
              {servico && <p className="conta-preco">{servico.preco ? <>{brl(servico.preco)} <small>por {servico.unidade.toLowerCase()}, em {mesAno(servico.mes_preco)}. Vai para o INCC de {mesAno(rev.mes_incc)}.</small></> : <span className="texto-aviso">Este serviço está sem preço na base.</span>}</p>}
              <div className="linha">
                <label>{servico ? 'Outro preço só nesta obra (R$)' : 'Preço (R$)'}<input {...campo('preco')} inputMode="decimal" placeholder={servico ? 'Vazio = usa o da base' : ''} /></label>
                {servico && f.preco.trim() && <label>Motivo<input {...campo('motivo')} required /></label>}
              </div>
            </>
          )}
          <label>Observação<textarea rows={2} maxLength={2000} {...campo('obs')} placeholder="Ex.: 1 oficial e 1 ajudante fazem 1 pavimento por dia" /></label>
          {erro && <p className="erro">{erro}</p>}
          {edita && <button disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>}
        </fieldset>
      </form>
    </Janela>
  )
}
