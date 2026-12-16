import { useState } from 'react'
import { LogOut, RefreshCw } from 'lucide-react'
import { supabase, msgErro } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { EscolhaTema } from '../lib/tema'
import { Janela } from './ui'

export const VERSAO = __VERSAO__

// Procura uma versão nova do app publicada; se houver, troca e recarrega
export async function buscarAtualizacao() {
  const r = await fetch(`${import.meta.env.BASE_URL}versao.json?${Date.now()}`, { cache: 'no-store' }).catch(() => null)
  const publicada = r?.ok ? (await r.json()).versao : null
  if (publicada && publicada === VERSAO) return false
  const reg = await navigator.serviceWorker?.getRegistration()
  if (reg) {
    await reg.update().catch(() => {})
    await new Promise(ok => {
      navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true })
      setTimeout(ok, 4000)
    })
  }
  location.reload()
  return true
}

export default function Configuracoes({ aoFechar }) {
  const { usuario, sair } = useAuth()
  const [senha, setSenha] = useState({ aberto: false, novo: '', repetir: '' })
  const [msg, setMsg] = useState({ erro: '', ok: '' })
  const [buscando, setBuscando] = useState(false)

  async function salvarSenha(e) {
    e.preventDefault()
    setMsg({ erro: '', ok: '' })
    if (senha.novo.length < 6) return setMsg({ erro: 'A senha precisa ter pelo menos 6 caracteres.', ok: '' })
    if (senha.novo !== senha.repetir) return setMsg({ erro: 'As duas senhas não conferem.', ok: '' })
    const { error } = await supabase.auth.updateUser({ password: senha.novo })
    if (error) return setMsg({ erro: msgErro(error), ok: '' })
    setSenha({ aberto: false, novo: '', repetir: '' })
    setMsg({ erro: '', ok: 'Senha alterada. Use a nova senha no próximo login.' })
  }

  async function atualizar() {
    setBuscando(true); setMsg({ erro: '', ok: '' })
    const trocou = await buscarAtualizacao()
    setBuscando(false)
    if (!trocou) setMsg({ erro: '', ok: 'Você já está na versão mais recente.' })
  }

  return (
    <Janela titulo="Configurações" aoFechar={aoFechar}>
      <section className="cfg">
        <div className="cfg-quem">
          <b>{usuario.nome}</b>
          <span className="sutil">{usuario.login} · {usuario.perfil_nome}</span>
        </div>
      </section>

      <section className="cfg">
        <h4>Tema</h4>
        <EscolhaTema />
      </section>

      <section className="cfg">
        <h4>Minha senha</h4>
        {!senha.aberto ? (
          <button type="button" className="secundario" onClick={() => setSenha({ ...senha, aberto: true })}>Trocar minha senha</button>
        ) : (
          <form onSubmit={salvarSenha}>
            <label>Nova senha (mínimo 6)<input type="password" autoComplete="new-password" value={senha.novo}
              onChange={e => setSenha({ ...senha, novo: e.target.value })} autoFocus /></label>
            <label>Repita a nova senha<input type="password" autoComplete="new-password" value={senha.repetir}
              onChange={e => setSenha({ ...senha, repetir: e.target.value })} /></label>
            <div className="acoes">
              <button>Salvar senha</button>
              <button type="button" className="secundario" onClick={() => setSenha({ aberto: false, novo: '', repetir: '' })}>Cancelar</button>
            </div>
          </form>
        )}
      </section>

      {msg.erro && <p className="erro">{msg.erro}</p>}
      {msg.ok && <p className="ok">{msg.ok}</p>}

      <section className="cfg cfg-versao">
        <span className="sutil pequeno">Versão {VERSAO}</span>
        <button type="button" className="secundario" onClick={atualizar} disabled={buscando}>
          <RefreshCw size={16} className={buscando ? 'girando' : ''} /> {buscando ? 'Buscando…' : 'Buscar atualização'}
        </button>
      </section>

      <button type="button" className="sair" onClick={sair}><LogOut size={18} /> Sair</button>
    </Janela>
  )
}
