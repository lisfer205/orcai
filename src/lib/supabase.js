import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

export const configurado = Boolean(url && key)

export const supabase = configurado
  ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } })
  : null

// O login é por nome de usuário + senha. Por baixo, o Supabase usa e-mail: geramos um e-mail interno.
export const DOMINIO = 'orcai.app'
export const emailDoLogin = login => `${login.trim().toLowerCase()}@${DOMINIO}`

// Cliente separado para o gestor criar contas sem perder a própria sessão
export function clienteSemSessao() {
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'orcai-cadastro' } })
}

// Mensagem de erro legível
export function msgErro(e) {
  if (!e) return ''
  const m = e.message || String(e)
  if (/Invalid login credentials/i.test(m)) return 'Usuário ou senha incorretos.'
  if (/insumo_nome_unico/i.test(m)) return 'Já existe um insumo com este nome.'
  if (/insumos_codigo_key/i.test(m)) return 'Já existe um insumo com este código.'
  if (/obra_nome_unico/i.test(m)) return 'Já existe uma obra com este nome.'
  if (/parametro_nome_unico/i.test(m)) return 'Já existe um parâmetro com este nome nesta obra.'
  if (/funcao_unica|funcao_padrao_unica/i.test(m)) return 'Já existe uma função com este nome.'
  if (/servico_nome_unico/i.test(m)) return 'Já existe um serviço com este nome.'
  if (/encargos_check/i.test(m)) return 'Os encargos (PIV) ficam entre 1 e 5. Exemplo: 1,80.'
  if (/preco_precisa_de_mes/i.test(m)) return 'Informe o mês do INCC em que o preço foi cotado.'
  if (/foreign key constraint/i.test(m)) return 'Não dá para excluir: está em uso em alguma obra.'
  if (/permission denied/i.test(m)) return 'Você não tem permissão para isso.'
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Sem conexão com o banco. Confira a internet e tente de novo.'
  if (/duplicate key/i.test(m)) return 'Já existe um registro igual.'
  if (/row-level security/i.test(m)) return 'Você não tem permissão para isso.'
  return m
}
