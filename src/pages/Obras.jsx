import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Pencil, Plus, TriangleAlert } from 'lucide-react'
import { supabase, msgErro } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { brl0, mesAno, num } from '../lib/util'
import { BotaoIcone, Chave, Janela } from '../components/ui'

export default function Obras() {
  const { pode } = useAuth()
  const [obras, setObras] = useState(null)
  const [erro, setErro] = useState('')
  const [janela, setJanela] = useState(null)      // 'nova' | obra em edição
  const [arquivadas, setArquivadas] = useState(false)

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.from('revisoes_calc').select('*').order('obra').order('numero')
    if (error) { setObras([]); return setErro(msgErro(error)) }
    // uma revisão por obra: a mais nova
    setObras([...new Map(data.map(r => [r.obra_id, r])).values()])
  }, [])
  useEffect(() => { carregar() }, [carregar])

  if (!obras) return <p>Carregando…</p>
  const visiveis = obras.filter(o => o.ativa || arquivadas)
  return (
    <>
      <div className="titulo-linha">
        <h2>Obras</h2>
        {obras.some(o => !o.ativa) && <Chave ligado={arquivadas} aoMudar={setArquivadas} rotulo="Mostrar arquivadas" />}
        {pode('cad_obras') && <button className="com-icone" onClick={() => setJanela('nova')}><Plus size={18} /> Nova obra</button>}
      </div>
      {erro && <p className="erro">{erro}</p>}
      {!visiveis.length && !erro && (
        <div className="cartao vazio">
          <p>{pode('cad_obras') ? 'Nenhuma obra ainda. Clique em "Nova obra" para começar.' : 'Nenhuma obra ligada a você. Fale com o gestor.'}</p>
        </div>
      )}
      <div className="grade-obras">
        {visiveis.map(o => (
          <div key={o.id} className={`cartao obra ${o.ativa ? '' : 'inativa'}`}>
            <Link to={`/obras/${o.obra_id}/levantamento`}>
              <b>{o.obra}</b>
              <span className="sutil pequeno">{[o.cidade, `R${String(o.numero).padStart(2, '0')}`, `INCC ${mesAno(o.mes_incc)}`].filter(Boolean).join(' · ')}</span>
              <span className="valor-grande">{brl0(o.total)}</span>
              <span className="sutil pequeno">
                {o.area_construida > 0 && <>R$ {num(o.total / o.area_construida, 0)}/m² · </>}
                {o.aptos > 0 && <>{brl0(o.total / o.aptos)}/apto · </>}
                {num(o.itens, 0)} itens
              </span>
              {o.pendencias > 0 && <span className="pendente"><TriangleAlert size={14} /> {num(o.pendencias, 0)} pendências</span>}
            </Link>
            {pode('cad_obras') && <BotaoIcone icone={Pencil} titulo="Editar obra" aoClicar={() => setJanela(o)} />}
          </div>
        ))}
      </div>
      {visiveis.length > 0 && <p className="sutil pequeno">Os valores ainda não incluem a mão de obra, que entra na próxima etapa do sistema.</p>}
      {janela === 'nova' && <NovaObra aoFechar={() => setJanela(null)} />}
      {janela && janela !== 'nova' && <EditarObra obra={janela} aoFechar={() => setJanela(null)} aoSalvar={() => { setJanela(null); carregar() }} />}
    </>
  )
}

function NovaObra({ aoFechar }) {
  const ir = useNavigate()
  const [meses, setMeses] = useState([])
  const [f, setF] = useState({ nome: '', cidade: '', mes: '' })
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  useEffect(() => {
    supabase.from('incc').select('mes,indice').order('mes', { ascending: false }).then(({ data }) => {
      setMeses(data ?? []); setF(x => ({ ...x, mes: x.mes || data?.[0]?.mes || '' }))
    })
  }, [])
  async function criar(e) {
    e.preventDefault(); setErro(''); setSalvando(true)
    const { data, error } = await supabase.rpc('criar_obra', { p_nome: f.nome, p_cidade: f.cidade, p_mes_incc: f.mes })
    setSalvando(false)
    if (error) return setErro(msgErro(error))
    ir(`/obras/${data}/dados`)
  }
  return (
    <Janela titulo="Nova obra" aoFechar={aoFechar}>
      <form onSubmit={criar}>
        <label>Nome da obra<input value={f.nome} onChange={e => setF({ ...f, nome: e.target.value })} required autoFocus /></label>
        <label>Cidade<input value={f.cidade} onChange={e => setF({ ...f, cidade: e.target.value })} /></label>
        <label>INCC do orçamento
          <select value={f.mes} onChange={e => setF({ ...f, mes: e.target.value })} required>
            {meses.map(m => <option key={m.mes} value={m.mes}>{mesAno(m.mes)} ({num(m.indice, 3)})</option>)}
          </select>
        </label>
        <p className="sutil pequeno">Todos os preços são trazidos para este mês. Ele fica travado até alguém mudar em Dados da obra.</p>
        {erro && <p className="erro">{erro}</p>}
        <button disabled={salvando}>{salvando ? 'Criando…' : 'Criar obra'}</button>
      </form>
    </Janela>
  )
}

function EditarObra({ obra, aoFechar, aoSalvar }) {
  const [f, setF] = useState({ nome: obra.obra, cidade: obra.cidade ?? '', ativa: obra.ativa })
  const [confirma, setConfirma] = useState(null)
  const [erro, setErro] = useState('')
  async function salvar(e) {
    e.preventDefault()
    const { error } = await supabase.from('obras').update({ nome: f.nome.trim(), cidade: f.cidade.trim() || null, ativa: f.ativa }).eq('id', obra.obra_id)
    error ? setErro(msgErro(error)) : aoSalvar()
  }
  async function excluir() {
    const { error } = await supabase.from('obras').delete().eq('id', obra.obra_id)
    error ? setErro(msgErro(error)) : aoSalvar()
  }
  return (
    <Janela titulo={obra.obra} aoFechar={aoFechar}>
      <form onSubmit={salvar}>
        <label>Nome<input value={f.nome} onChange={e => setF({ ...f, nome: e.target.value })} required /></label>
        <label>Cidade<input value={f.cidade} onChange={e => setF({ ...f, cidade: e.target.value })} /></label>
        <Chave ligado={f.ativa} aoMudar={v => setF({ ...f, ativa: v })} rotulo="Obra ativa" rotuloDesligado="Arquivada" />
        {erro && <p className="erro">{erro}</p>}
        <div className="acoes separado">
          <button>Salvar</button>
          {confirma == null && <button type="button" className="perigo" onClick={() => setConfirma('')}>Excluir obra…</button>}
        </div>
      </form>
      {confirma != null && (
        <div className="painel">
          <p>Apaga a obra com <b>{num(obra.itens, 0)} itens</b> de levantamento. Não dá para desfazer. Para só esconder, desligue "Obra ativa".</p>
          <label>Digite o nome da obra para confirmar<input value={confirma} onChange={e => setConfirma(e.target.value)} autoFocus /></label>
          <button type="button" className="perigo-cheio" disabled={confirma.trim() !== obra.obra} onClick={excluir}>Excluir tudo</button>
        </div>
      )}
    </Janela>
  )
}
