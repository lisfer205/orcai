import { useState } from 'react'
import { HashRouter, Routes, Route, Navigate, NavLink } from 'react-router-dom'
import { Settings } from 'lucide-react'
import { configurado } from './lib/supabase'
import Configuracoes, { VERSAO } from './components/Configuracoes'
import { BotaoIcone } from './components/ui'
import { AuthProvider, useAuth } from './lib/auth'
import Login from './pages/Login'
import Obras from './pages/Obras'
import Obra from './pages/Obra'
import Base from './pages/Base'
import Usuarios from './pages/Usuarios'
import Permissoes from './pages/Permissoes'

export default function App() {
  if (!configurado) {
    return (
      <div className="centro">
        <div className="cartao">
          <h1>Orçaí</h1>
          <p>Falta configurar o Supabase: crie o arquivo <code>.env.local</code> a partir do <code>.env.example</code>.</p>
        </div>
      </div>
    )
  }
  return (
    <AuthProvider>
      <HashRouter>
        <Portao />
      </HashRouter>
      <span className="versao-app" title={`Versão ${VERSAO}`}>v{VERSAO.split(' ')[0]}</span>
    </AuthProvider>
  )
}

const TELAS = [
  { caminho: '/obras', nome: 'Obras', elemento: <Obras />, ver: () => true },
  { caminho: '/base', nome: 'Base de preços', elemento: <Base />, ver: () => true },
  { caminho: '/usuarios', nome: 'Usuários', elemento: <Usuarios />, ver: p => p('usuarios') },
  { caminho: '/permissoes', nome: 'Permissões', elemento: <Permissoes />, ver: p => p('permissoes') },
]

function Portao() {
  const { sessao, usuario, pode, sair } = useAuth()
  const [config, setConfig] = useState(false)
  if (sessao === undefined || (sessao && !usuario)) return <div className="centro">Carregando…</div>
  if (!sessao) return <Login />
  if (usuario.semCadastro || !usuario.ativo) {
    return (
      <div className="centro">
        <div className="cartao">
          <h2>Acesso pendente</h2>
          <p>Seu login existe, mas ainda não foi liberado por um gestor.</p>
          <button onClick={sair}>Sair</button>
        </div>
      </div>
    )
  }
  const telas = TELAS.filter(t => t.ver(pode))
  return (
    <>
      <header className="topo">
        <span className="marca">Orça<b>í</b></span>
        <nav>{telas.map(t => <NavLink key={t.caminho} to={t.caminho}>{t.nome}</NavLink>)}</nav>
        <span className="quem">
          <span className="quem-nome">{usuario.nome.split(' ')[0]}</span>
          <BotaoIcone icone={Settings} titulo="Configurações" aoClicar={() => setConfig(true)} tamanho={20} />
        </span>
      </header>
      {config && <Configuracoes aoFechar={() => setConfig(false)} />}
      <main>
        <Routes>
          {telas.map(t => <Route key={t.caminho} path={t.caminho} element={t.elemento} />)}
          <Route path="/obras/:id/*" element={<Obra />} />
          <Route path="*" element={<Navigate to="/obras" replace />} />
        </Routes>
      </main>
    </>
  )
}
