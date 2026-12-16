import { useCallback, useEffect, useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useParams } from 'react-router-dom'
import { ChevronLeft, Lock } from 'lucide-react'
import { supabase, msgErro } from '../lib/supabase'
import { brl, brl0, mesAno, num } from '../lib/util'
import Levantamento from './Levantamento'
import DadosObra from './DadosObra'
import Pendencias from './Pendencias'
import MaoDeObra from './MaoDeObra'

export default function Obra() {
  const { id } = useParams()
  const [rev, setRev] = useState(null)
  const [erro, setErro] = useState('')

  const recarregar = useCallback(async () => {
    const { data, error } = await supabase.from('revisoes_calc').select('*').eq('obra_id', id).order('numero', { ascending: false }).limit(1)
    if (error) return setErro(msgErro(error))
    if (!data.length) return setErro('Obra não encontrada, ou você não tem acesso a ela.')
    setRev(data[0])
  }, [id])
  useEffect(() => { setRev(null); setErro(''); recarregar() }, [recarregar])

  if (erro) return <p className="erro">{erro} <Link to="/obras">Voltar para as obras</Link></p>
  if (!rev) return <p>Carregando…</p>
  const fechada = rev.situacao === 'fechada'
  return (
    <>
      <div className="cabeca-obra">
        <Link to="/obras" className="voltar" title="Voltar para as obras"><ChevronLeft size={20} /></Link>
        <div>
          <h2>{rev.obra} <span className="sutil">R{String(rev.numero).padStart(2, '0')}</span></h2>
          <span className="sutil pequeno">
            {fechada ? <><Lock size={12} /> Revisão fechada</> : 'Em edição'} · INCC {mesAno(rev.mes_incc)}
            {rev.arredondamento === 'normal' && ' · arredondamento da planilha original'}
          </span>
        </div>
        <dl className="numeros">
          <div><dt>Material</dt><dd>{brl0(rev.material)}</dd></div>
          <div><dt title="Contratos, taxas e verbas de serviço">Serviço</dt><dd>{brl0(rev.servico)}</dd></div>
          <div><dt title="Equipe própria e preço por serviço">Mão de obra</dt><dd>{brl0(rev.mao_obra)}</dd></div>
          {rev.area_construida > 0 && <div><dt>Por m²</dt><dd>R$ {num(rev.total / rev.area_construida, 0)}</dd></div>}
          {rev.aptos > 0 && <div><dt>Por apto</dt><dd>{brl0(rev.total / rev.aptos)}</dd></div>}
          <div className="forte"><dt>Total</dt><dd title={brl(rev.total)}>{brl0(rev.total)}</dd></div>
        </dl>
      </div>
      <nav className="abas">
        <NavLink to={`/obras/${id}/levantamento`}>Levantamento</NavLink>
        <NavLink to={`/obras/${id}/mao-de-obra`}>Mão de obra</NavLink>
        <NavLink to={`/obras/${id}/dados`}>Dados da obra</NavLink>
        <NavLink to={`/obras/${id}/pendencias`}>Pendências {rev.pendencias > 0 && <span className="contador">{num(rev.pendencias, 0)}</span>}</NavLink>
      </nav>
      <Routes>
        <Route path="levantamento" element={<Levantamento rev={rev} aoMudar={recarregar} />} />
        <Route path="levantamento/:apr" element={<Levantamento rev={rev} aoMudar={recarregar} />} />
        <Route path="mao-de-obra" element={<MaoDeObra rev={rev} aoMudar={recarregar} />} />
        <Route path="dados" element={<DadosObra rev={rev} aoMudar={recarregar} />} />
        <Route path="pendencias" element={<Pendencias rev={rev} />} />
        <Route path="*" element={<Navigate to={`/obras/${id}/levantamento`} replace />} />
      </Routes>
    </>
  )
}
