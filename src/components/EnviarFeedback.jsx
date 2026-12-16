import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Bug, Lightbulb } from 'lucide-react'
import { supabase, msgErro } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { ArquivoEscolhido, EnviarArquivo, Janela } from './ui'
import { VERSAO } from './Configuracoes'

export const TIPOS_FEEDBACK = { problema: { nome: 'Problema', icone: Bug }, ideia: { nome: 'Ideia', icone: Lightbulb } }

export function EscolhaTipo({ tipo, aoMudar }) {
  return (
    <div className="segmentos">
      {Object.entries(TIPOS_FEEDBACK).map(([k, { nome, icone: Icone }]) => (
        <button type="button" key={k} className={`com-icone ${tipo === k ? 'ligado' : ''}`} onClick={() => aoMudar(k)}><Icone size={16} /> {nome}</button>
      ))}
    </div>
  )
}

// "PC Windows · Chrome · 1440×900"
function dispositivo() {
  const ua = navigator.userAgent
  const so = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iPhone' : /Windows/i.test(ua) ? 'Windows' : /Mac/i.test(ua) ? 'Mac' : 'Outro'
  const nav = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Outro'
  return `${/Mobi|Android|iPhone/i.test(ua) ? 'Celular' : 'PC'} ${so} · ${nav} · ${innerWidth}×${innerHeight}`
}

// Diminui a imagem antes de enviar (máx. 1600 px, JPEG)
async function reduzirImagem(arquivo, max = 1600) {
  const img = await createImageBitmap(arquivo)
  const escala = Math.min(1, max / Math.max(img.width, img.height))
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * escala), height: Math.round(img.height * escala) })
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height)
  ctx.drawImage(img, 0, 0, c.width, c.height)
  return new Promise((ok, ruim) => c.toBlob(b => (b ? ok(b) : ruim(new Error('imagem inválida'))), 'image/jpeg', 0.85))
}

export default function EnviarFeedback({ aoFechar, aoEnviar }) {
  const { usuario } = useAuth()
  const { pathname } = useLocation()
  const [tipo, setTipo] = useState('problema')
  const [texto, setTexto] = useState('')
  const [foto, setFoto] = useState(null)        // { arquivo, url }
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')
  const [enviado, setEnviado] = useState(false)
  useEffect(() => () => { if (foto) URL.revokeObjectURL(foto.url) }, [foto])

  function escolherFoto(arq) {
    if (!arq.type.startsWith('image/')) return setErro('Escolha uma imagem (print ou foto).')
    setErro(''); setFoto({ arquivo: arq, url: URL.createObjectURL(arq) })
  }
  function colar(e) {
    const arq = [...e.clipboardData.files].find(f => f.type.startsWith('image/'))
    if (arq) { e.preventDefault(); escolherFoto(arq) }
  }
  async function enviar(e) {
    e.preventDefault()
    if (!texto.trim()) return setErro(tipo === 'problema' ? 'Conte o que aconteceu.' : 'Conte a sua ideia.')
    setEnviando(true); setErro('')
    let anexo = null
    if (foto) {
      try {
        const imagem = await reduzirImagem(foto.arquivo)
        anexo = `${usuario.id}/${Date.now()}.jpg`
        const { error } = await supabase.storage.from('feedback').upload(anexo, imagem, { contentType: 'image/jpeg' })
        if (error) throw error
      } catch (falha) { setEnviando(false); return setErro(`Não consegui enviar a imagem: ${msgErro(falha)}`) }
    }
    const { error } = await supabase.from('feedbacks').insert({ tipo, texto: texto.trim(), tela: pathname, versao: VERSAO, dispositivo: dispositivo(), anexo })
    setEnviando(false)
    if (error) return setErro(msgErro(error))
    setEnviado(true); aoEnviar?.()
  }
  return (
    <Janela titulo="Enviar feedback" aoFechar={aoFechar} largura={500}>
      {enviado ? (
        <>
          <p className="ok">Recebido, obrigado! A resposta aparece na tela Feedbacks.</p>
          <button type="button" className="secundario" onClick={aoFechar}>Fechar</button>
        </>
      ) : (
        <form onSubmit={enviar} onPaste={colar}>
          <EscolhaTipo tipo={tipo} aoMudar={setTipo} />
          <label className="espaco">{tipo === 'problema' ? 'O que aconteceu? O que você esperava?' : 'Qual é a sua ideia?'}
            <textarea rows={5} value={texto} maxLength={4000} onChange={e => setTexto(e.target.value)} autoFocus />
          </label>
          {foto ? (
            <div className="anexo-previa">
              <img src={foto.url} alt="Imagem anexada" />
              <ArquivoEscolhido nome={foto.arquivo.name} aoTirar={() => setFoto(null)} />
            </div>
          ) : <EnviarArquivo aceitar="image/*" texto="Print ou foto (opcional)" dica="Cole com Ctrl+V, arraste ou clique para escolher" aoEscolher={escolherFoto} />}
          {erro && <p className="erro">{erro}</p>}
          <button className="espaco" disabled={enviando}>{enviando ? 'Enviando…' : 'Enviar'}</button>
        </form>
      )}
    </Janela>
  )
}
