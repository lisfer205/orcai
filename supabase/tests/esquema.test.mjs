// Testa o esquema do Orçaí. Dados inventados: nenhum preço ou obra real aqui.
import { criarBanco } from './base.mjs'

const db = await criarBanco(process.argv[2])
const G = '00000000-0000-0000-0000-00000000000a'   // gestor
const A = '00000000-0000-0000-0000-00000000000b'   // orçamentista da obra 1
const B = '00000000-0000-0000-0000-00000000000c'   // orçamentista da obra 2
const V = '00000000-0000-0000-0000-00000000000d'   // visualizador da obra 1
const X = '00000000-0000-0000-0000-00000000000e'   // conta criada, mas não liberada

let ok = 0, falhas = 0
async function como(uid, q) {
  await db.exec(`reset role; set request.jwt.claim.sub = '${uid ?? ''}'; ${uid ? 'set role authenticated;' : ''}`)
  try { return (await db.query(q)).rows } finally { await db.exec('reset role') }
}
async function t(nome, uid, q, { erro, check, igual } = {}) {
  let r
  try { r = await como(uid, q) } catch (e) {
    if (erro && new RegExp(erro, 'i').test(e.message)) { ok++; return console.log(`✓ ${nome} — barrado: ${e.message}`) }
    falhas++; return console.log(`✗ ${nome}: ${e.message}`)
  }
  if (erro) { falhas++; return console.log(`✗ ${nome}: esperava erro /${erro}/, passou`, r) }
  if (igual !== undefined) {
    const v = r[0] && Object.values(r[0])[0]
    if (JSON.stringify(v) !== JSON.stringify(igual)) { falhas++; return console.log(`✗ ${nome}: esperava ${JSON.stringify(igual)}, veio ${JSON.stringify(v)}`) }
  }
  if (check && !check(r)) { falhas++; return console.log(`✗ ${nome}: resultado inesperado`, JSON.stringify(r)) }
  ok++; console.log(`✓ ${nome}`)
  return r
}

// --- Contas digitadas
for (const [texto, valor] of [['8*2+3', 19], ['=8*2+3', 19], ['12,5*4', 50], ['1.234,56', 1234.56], [',5', 0.5], ['35.5', 35.5],
  ['10/4', 2.5], ['1/2', 0.5], ['(2+3)*4', 20], ['3x4', 12], ['', null], ['-2+5', 3], ['2*-3', -6],
  ['10*2', 20], ['(10/2)+(5^2)', 30], ['5²', 25], ['2³+1', 9], ['2*3^2', 18], ['9^0,5', 3], ['(1+1)^10', 1024], ['(10 / 2) + (5 ^ 2)', 30]]) {
  await t(`conta "${texto}"`, null, `select calcular('${texto}')::float`, { igual: valor })
}
for (const [texto, erro] of [['1.234', 'ambíguo'], ['1/0', 'zero'], ['2+', 'inválida'], ['abc', 'inválida'], ['1;drop table itens', 'inválida'],
  ['1--1', 'inválida'], ['1/*2', 'inválida'], ['1,2,3', 'inválido'], ['select 1', 'inválida'], ['()', 'inválida'],
  ['9^999', 'simples'], ['2^(3)', 'simples'], ['2^', 'simples'], ['^2', 'inválida'], ['99^99', 'grande'], ['((9^99)^99)^99', 'inválida|grande'], ['2^1.234', 'simples']]) {
  await t(`conta "${texto}" é recusada`, null, `select calcular('${texto}')`, { erro })
}

// --- Dados de base
await db.exec(`
  insert into auth.users (id, email) values ('${G}','g@x'), ('${A}','a@x'), ('${B}','b@x'), ('${V}','v@x'), ('${X}','x@x');
  insert into usuarios (id, nome, login, perfil_id) values ('${G}','Gestor','gestor',1), ('${A}','Ana','ana',2), ('${B}','Beto','beto',2), ('${V}','Vera','vera',3);
  insert into incc values ('2026-01-01', 1000), ('2026-06-01', 1100);
  insert into disciplinas (numero, sigla, nome) values (1,'ELE','ELÉTRICA'), (5,'HDS','HIDROSSANITÁRIO');
  insert into apropriacoes_padrao (disciplina_id, numero, nome, codigo_sienge, indicador, grupo) values
    (1,'1.1','PAREDES','01.001','Apartamento','Elétrica'), (1,'1.2','LAJES',null,'Pavimento','Elétrica'), (2,'5.1','PRUMADA','01.002','Verba','Hidro');
  insert into funcoes_padrao (nome, ordem, salario, encargos) values ('Eletricista',1,5000,1.8), ('Ajudante',2,3000,2);
  insert into tarefas_padrao (apropriacao_padrao_id, nome, unidade, obs) values (1,'Caixas na alvenaria','PAVIMENTO','1 oficial faz 1 pavimento por dia'), (3,'Prumada','VERBA',null);
`)
await t('gestor cadastra insumo', G, `insert into insumos (codigo, nome, unidade, preco, mes_preco, perda) values
  ('a1','Caixa  de luz 4x2','un ',2,'2026-01-01',0.04), ('a2','Eletroduto 3/4','M',1.5,'2026-06-01',0.04), ('a3','Sem preço','UN',null,null,0)`)
await t('unidade e nome são limpos na entrada', G, `select codigo || '|' || nome || '|' || unidade from insumos where id = 1`, { igual: 'A1|Caixa de luz 4x2|UN' })
await t('nome repetido (com outro acento/caixa) é recusado', G, `insert into insumos (codigo, nome, unidade) values ('a9','CAIXA DE LUZ 4X2','UN')`, { erro: 'insumo_nome_unico' })
await t('preço sem mês do INCC é recusado', G, `insert into insumos (codigo, nome, unidade, preco) values ('a8','Z','UN',1)`, { erro: 'preco_precisa_de_mes' })
await t('orçamentista NÃO mexe na base', A, `update insumos set preco = 99 returning id`, { check: r => r.length === 0 })

// --- Obra
await t('orçamentista NÃO cria obra', A, `select criar_obra('Obra X', null, '2026-06-01')`, { erro: 'permissão' })
await t('gestor cria obra 1', G, `select criar_obra('Obra 1', 'Goiânia', '2026-06-01')`, { igual: 1 })
await t('gestor cria obra 2', G, `select criar_obra('Obra 2', null, '2026-06-01')`, { igual: 2 })
await t('nome de obra repetido é recusado', G, `select criar_obra('OBRA 1', null, '2026-06-01')`, { erro: 'obra_nome_unico' })
await t('obra nasce com as apropriações padrão ligadas ao indicador', G,
  `select a.numero, p.nome from apropriacoes a left join parametros p on p.id = a.indicador_id where a.revisao_id = 1 order by a.id`,
  { check: r => r.length === 3 && r[0].nome === 'APARTAMENTO' && r[1].nome === 'PAVIMENTO' && r[2].nome === 'VERBA' })
await db.exec(`insert into usuario_obra values ('${A}',1), ('${V}',1), ('${B}',2)`)

// --- Quem vê o quê
await t('orçamentista vê só a obra dele', A, `select string_agg(nome, ',') from obras`, { igual: 'Obra 1' })
await t('conta não liberada não vê nada', X, `select (select count(*) from obras) + (select count(*) from insumos) + (select count(*) from itens)`, { igual: 0 })

// --- Dados da obra
await t('orçamentista cadastra tipo de apto', A, `insert into tipos_apto (revisao_id, nome, qtde, area, banheiros) values (1,'Canto',88,36.5,1), (1,'Centro',179,35,2)`)
await t('aptos somados sozinhos', A, `select valor::float from parametros where revisao_id = 1 and chave = 'aptos'`, { igual: 267 })
await t('banheiros somados sozinhos', A, `select valor::float from parametros where revisao_id = 1 and chave = 'banheiros'`, { igual: 446 })
await t('tipo de apto vira multiplicador', A, `select valor::float from parametros where revisao_id = 1 and nome = 'APTOS · CANTO'`, { igual: 88 })
await t('parâmetro digitado aceita conta', A, `update parametros set valor_texto = '2336,68*3' where revisao_id = 1 and nome = 'ÁREA TOTAL DE GARAGEM' returning valor::float`, { igual: 7010.04 })
await t('parâmetro somado ignora digitação', A, `update parametros set valor_texto = '5' where revisao_id = 1 and chave = 'aptos' returning valor::float`, { igual: 267 })
await t('somado pode virar digitado', A, `update parametros set automatico = false, valor_texto = '300' where revisao_id = 1 and chave = 'kits_pex' returning valor::float`, { igual: 300 })
await t('visualizador NÃO muda os dados', V, `update parametros set valor_texto = '1' where revisao_id = 1 returning id`, { check: r => r.length === 0 })
await t('orçamentista de outra obra NÃO cadastra torre', B, `insert into torres (revisao_id, nome) values (1,'T')`, { erro: 'row-level' })
await t('aptos da torre ≠ tipos vira pendência', A, `insert into torres (revisao_id, nome, aptos, pavimentos) values (1,'Torre 1',270,26)`)
await t('  … e aparece na lista', A, `select onde from pendencias where revisao_id = 1 and problema = 'aptos_diferentes'`, { igual: 'Torres: 270 aptos · Tipos de apto: 267 aptos' })

// --- Levantamento e cálculo
const canto = (await como(G, `select id from parametros where revisao_id = 1 and nome = 'APTOS · CANTO'`))[0].id
const canto2 = (await como(G, `select id from parametros where revisao_id = 2 and chave = 'aptos'`))[0].id
await t('cria subapropriação com multiplicador ligado ao tipo', A, `insert into subapropriacoes (apropriacao_id, nome, mult_param_id) values (1,'Aptos de canto',${canto}) returning revisao_id`, { igual: 1 })
await t('multiplicador de outra obra é recusado', A, `insert into subapropriacoes (apropriacao_id, nome, mult_param_id) values (1,'Z',${canto2})`, { erro: 'outra obra' })
await t('sub vazia é pendência', A, `select count(*)::int from pendencias where problema = 'sub_vazia'`, { igual: 1 })
await t('lança itens', A, `insert into itens (subapropriacao_id, insumo_id, qtd_texto) values (1,1,'8*2+1'), (1,2,'35,5')`)
// 17 × 88 × 1,04 = 1555,84 → 1556; preço 2 × 1100/1000 = 2,2
await t('UN arredonda para cima e o preço é corrigido pelo INCC', A, `select qtd_total::float q, preco_unit::float p, total::float v from itens_calc where id = 1`, { check: r => r[0].q === 1556 && r[0].p === 2.2 && Math.abs(r[0].v - 3423.2) < 1e-9 })
await t('metro não arredonda', A, `select qtd_total::float from itens_calc where id = 2`, { igual: 3248.96 })
await t('mudou a quantidade de aptos, recalcula', A, `update tipos_apto set qtde = 90 where nome = 'Canto' returning qtde`, { igual: 90 })
await t('  … item', A, `select qtd_total::float from itens_calc where id = 1`, { igual: 1592 })   // 1591,2 → 1592
await t('multiplicador próprio vence o da sub', A, `update itens set mult_texto = '1' where id = 2`)
await t('  … item', A, `select qtd_total::float from itens_calc where id = 2`, { igual: 36.92 })
await t('divisão exata não arredonda para cima à toa', A, `insert into itens (subapropriacao_id, insumo_id, qtd_texto, mult_texto) values (1,3,'2/3','3')`)
await t('  … (2/3)×3 = 2', A, `select qtd_total::float from itens_calc where id = 3`, { igual: 2 })
await t('sem preço vira pendência, não R$ 0 calado', A, `select problemas::text from itens_calc where id = 3`, { igual: '{sem_preco}' })
await t('sem quantidade vira pendência', A, `insert into itens (subapropriacao_id, insumo_id) values (1,1)`)
await t('  … item', A, `select problemas::text from itens_calc where id = 4`, { igual: '{sem_quantidade}' })
await t('item digitado solto é recusado', A, `insert into itens (subapropriacao_id, descricao, qtd_texto) values (1,'CAIXA QUALQUER','1')`, { erro: 'Escolha o insumo' })
await t('verba é aceita', A, `insert into itens (subapropriacao_id, tipo, classe, descricao, unidade, preco, qtd_texto, mult_texto) values (1,'verba','servico','Laudo','vb',8000,'1','1')`)
await t('verba não é corrigida pelo INCC', A, `select total::float from itens_calc where nome = 'Laudo'`, { igual: 8000 })
await t('perda diferente sem motivo é recusada', A, `update itens set perda = 0.2 where id = 1`, { erro: 'motivo' })
await t('perda diferente com motivo passa', A, `update itens set perda = 0.1, perda_motivo = 'Trecho com muitas curvas' where id = 1 returning perda::float`, { igual: 0.1 })
await t('perda igual à da base volta a seguir a base', A, `update itens set perda = 0.04, perda_motivo = null where id = 1 returning perda`, { igual: null })
await t('conta errada não é salva', A, `update itens set qtd_texto = '8**2' where id = 1`, { erro: 'inválida' })
await t('preço só desta obra', A, `insert into precos_obra values (1,1,5,'2026-06-01','Cotação da obra')`)
await t('  … vale no item', A, `select preco_unit::float from itens_calc where id = 1`, { igual: 5 })
await t('arredondamento normal (planilhas antigas)', null, `update revisoes set arredondamento = 'normal' where id = 1`)
await t('  … 1591,2 → 1591', A, `select qtd_total::float from itens_calc where id = 1`, { igual: 1591 })
await t('total da apropriação = soma dos itens', A, `select (a.total = (select sum(total) from itens_calc where apropriacao_id = 1)) and a.servico = 8000 from apropriacoes_calc a where a.id = 1`, { igual: true })
await t('total da obra = soma das apropriações', A, `select r.total = (select sum(total) from apropriacoes_calc where revisao_id = 1) from revisoes_calc r where r.id = 1`, { igual: true })
await t('apropriação com item e sem código do Sienge é pendência', null, `insert into subapropriacoes (apropriacao_id, nome, mult_texto) values (2,'Hall','1')`)
await t('  … lança', A, `insert into itens (subapropriacao_id, insumo_id, qtd_texto) select id,1,'1' from subapropriacoes where nome = 'HALL'`)
await t('  … aparece', A, `select count(*)::int from pendencias where problema = 'sem_sienge' and apropriacao_id = 2`, { igual: 1 })
await t('parâmetro em uso não pode ser apagado', A, `delete from tipos_apto where nome = 'Canto'`, { erro: 'foreign key' })

// --- Observação
await t('observação no item', A, `update itens set obs = 'Conferir no projeto R03' where id = 1`)
await t('  … aparece no levantamento', A, `select obs from itens_calc where id = 1`, { igual: 'Conferir no projeto R03' })
await t('visualizador NÃO escreve observação', V, `update itens set obs = 'x' where id = 1 returning id`, { check: r => r.length === 0 })

// --- Copiar
await t('copia sub na mesma obra', A, `select copiar_sub(1, 3, 'Cópia') > 0`, { igual: true })
await t('  … com o mesmo total', A, `select (select sum(total) from itens_calc where subapropriacao_id = 1) = (select sum(total) from itens_calc where subapropriacao_id = (select id from subapropriacoes where nome = 'CÓPIA'))`, { igual: true })
await t('copia para outra obra: multiplicador que não existe lá vira pendência', G, `select copiar_sub(1, 4) > 0`, { igual: true })
await t('  … sem multiplicador', G, `select count(*)::int from itens_calc where revisao_id = 2 and 'sem_multiplicador' = any (problemas)`, { igual: 2 })
await t('quem não edita o destino NÃO copia', B, `select copiar_sub(1, 4)`, { erro: 'não encontrada' })

// --- Mão de obra
await t('obra nasce com as funções da base', A, `select string_agg(nome || ' ' || salario, ', ' order by ordem) from funcoes where revisao_id = 1`, { igual: 'Eletricista 5000, Ajudante 3000' })
await t('tarefas padrão entram com a quantidade ligada ao parâmetro', A, `select incluir_tarefas_padrao(1)`, { igual: 2 })
await t('  … e não repetem', A, `select incluir_tarefas_padrao(1)`, { igual: 0 })
await t('  … 1 tarefa por pavimento (26)', A, `select qtd::float from tarefas_calc where nome = 'CAIXAS NA ALVENARIA'`, { igual: 26 })
await t('tarefa sem horas é pendência', A, `select count(*)::int from pendencias where problema = 'sem_horas' and tarefa_id is not null`, { igual: 2 })
await t('visualizador NÃO traz tarefas', V, `select incluir_tarefas_padrao(1)`, { igual: 0 })
const T = (await como(null, `select id from tarefas where revisao_id = 1 order by apropriacao_id`)).map(x => x.id)
const F = (await como(null, `select id from funcoes where revisao_id = 1 order by ordem`)).map(x => x.id)
const F2 = (await como(null, `select id from funcoes where revisao_id = 2 order by ordem`))[0].id
const horas = (...c) => `select gravar_horas('${JSON.stringify(c.map(([tarefa_id, funcao_id, mes, horas]) => ({ tarefa_id, funcao_id, mes, horas })))}')`
await t('período do histograma', A, `select definir_periodo(1, '2026-07-15', 3)`)
await t('  … começa no dia 1', A, `select mo_inicio::text || ' ' || mo_meses from revisoes_calc where id = 1`, { igual: '2026-07-01 3' })
await t('orçamentista de outra obra NÃO muda o período', B, `select definir_periodo(1, '2026-07-01', 5)`, { erro: 'não pode' })
await t('lança horas, com conta', A, horas([T[0], F[0], 1, '8,8*22'], [T[0], F[0], 2, '100'], [T[0], F[0], 3, '200'], [T[1], F[1], 1, '50'], [T[1], F[1], 3, '50']))
await t('outra obra NÃO lança horas', B, horas([T[0], F[0], 1, '1']), { erro: 'não pode' })
await t('visualizador NÃO lança horas', V, horas([T[0], F[0], 1, '1']), { erro: 'não pode' })
await t('função de outra obra é recusada', G, horas([T[0], F2, 1, '1']), { erro: 'outra obra' })
await t('mês fora do período é recusado', A, horas([T[0], F[0], 4, '1']), { erro: 'fora do período' })
await t('horas negativas são recusadas', A, horas([T[0], F[0], 1, '-5']), { erro: 'negativas' })
// 193,6 h = 1 pessoa exata; 200 h = 2. Ajudante: 1, 0, 1 → mantém 1 no mês do meio
await t('pessoas = horas ÷ 193,6 para cima, e queda de um mês mantém a equipe', A, `select string_agg(pessoas::text, ' ' order by funcao_id, mes) from equipe_calc where revisao_id = 1`, { igual: '1 1 2 1 1 1' })
// sem isso, com estatísticas velhas, o Postgres refaz o histograma para cada tarefa e passa do limite de 8 s
await t('o histograma é somado uma vez só por consulta', null, `select (length(d) - length(replace(d, 'AS MATERIALIZED', ''))) / 15 from pg_get_viewdef('tarefas_calc'::regclass) d`, { igual: 2 })
await t('custo da equipe: 4 × 9.000 + 3 × 6.000', A, `select custo_equipe::float from mao_obra_calc where revisao_id = 1`, { igual: 54000 })
await t('custo das horas e ociosidade', A, `select round(custo_horas, 2)::float h, round(ociosidade, 2)::float o from mao_obra_calc where revisao_id = 1`, { check: r => r[0].h === 26045.45 && r[0].o === 27954.55 })
await t('as tarefas somam a equipe inteira', A, `select round(sum(total), 6)::float from tarefas_calc where revisao_id = 1`, { igual: 54000 })
await t('  … na proporção do custo das horas', A, `select round(total, 2)::float t, round(preco_unit, 2)::float u from tarefas_calc where id = ${T[0]}`, { check: r => r[0].t === 47574.49 && r[0].u === 1829.79 })
await t('mão de obra entra na apropriação', A, `select round(mao_obra, 2)::float m, tarefas, (total = material + servico + mao_obra) ok from apropriacoes_calc where id = 1`, { check: r => r[0].m === 47574.49 && r[0].tarefas === 1 && r[0].ok })
await t('  … e no total da obra', A, `select round(r.total - (select sum(total) from apropriacoes_calc where revisao_id = 1), 6)::float from revisoes_calc r where r.id = 1`, { igual: 0 })
await t('ajuste da equipe abaixo do necessário é pendência', A, `insert into equipe_ajustes (funcao_id, mes, pessoas) values (${F[0]}, 3, 1) returning revisao_id`, { igual: 1 })
await t('  … e muda o custo', A, `select custo_equipe::float from mao_obra_calc where revisao_id = 1`, { igual: 45000 })
await t('  … e aparece', A, `select onde from pendencias where problema = 'equipe_menor'`, { igual: 'Eletricista · mês 3' })
await t('visualizador NÃO ajusta a equipe', V, `insert into equipe_ajustes (funcao_id, mes, pessoas) values (${F[0]}, 1, 5)`, { erro: 'row-level' })
await t('volta para a conta', A, `delete from equipe_ajustes returning pessoas`, { check: r => r.length === 1 })
await t('encargos mudam só nesta obra', A, `update funcoes set encargos = 2 where id = ${F[0]} returning revisao_id`, { igual: 1 })
await t('  … base igual', G, `select encargos::float from funcoes_padrao where nome = 'Eletricista'`, { igual: 1.8 })
await t('orçamentista NÃO muda a função da base', A, `update funcoes_padrao set salario = 1 returning id`, { check: r => r.length === 0 })
await t('função sem salário com horas é pendência', A, `update funcoes set salario = null where id = ${F[1]}`)
await t('  … aparece', A, `select count(*)::int from pendencias where problema = 'sem_salario'`, { igual: 1 })
await t('  … volta', A, `update funcoes set salario = 3000 where id = ${F[1]}`)
await t('função com horas não pode ser apagada', A, `delete from funcoes where id = ${F[0]}`, { erro: 'foreign key' })
await t('diminuir o período com horas lançadas é recusado', A, `select definir_periodo(1, '2026-07-01', 2)`, { erro: 'até o mês 3' })
await t('começar antes sem levar as horas: continuam no mesmo mês do calendário', A, `select definir_periodo(1, '2026-06-01', 4, false)`)
await t('  … passaram do mês 1 para o 2', A, `select string_agg(mes::text, ' ' order by mes) from tarefa_horas where tarefa_id = ${T[0]}`, { igual: '2 3 4' })
await t('começar depois das horas é recusado', A, `select definir_periodo(1, '2026-09-01', 4, false)`, { erro: 'antes do novo início' })
await t('mudar o início levando as horas junto', A, `select definir_periodo(1, '2027-01-01', 4)`)
await t('  … mesmos meses do histograma', A, `select string_agg(mes::text, ' ' order by mes) from tarefa_horas where tarefa_id = ${T[0]}`, { igual: '2 3 4' })
await t('apagar a célula', A, horas([T[0], F[0], 4, '']))
await t('  … sumiu', A, `select count(*)::int from tarefa_horas where tarefa_id = ${T[0]}`, { igual: 2 })
await t('gestor cadastra serviço na base', G, `insert into servicos (nome, unidade, preco, mes_preco) values ('Escavação  manual','m³ escavado',100,'2026-01-01') returning nome || '|' || unidade`, { igual: 'Escavação manual|M³ ESCAVADO' })
await t('tarefa por preço de serviço', A, `insert into tarefas (apropriacao_id, nome, forma, servico_id, qtd_texto) values (2,'Escavar','servico',1,'10*2') returning unidade`, { igual: 'M³ ESCAVADO' })
await t('  … preço corrigido pelo INCC: 20 × 110', A, `select total::float from tarefas_calc where nome = 'ESCAVAR'`, { igual: 2200 })
await t('  … não entra no rateio da equipe', A, `select round((select sum(total) from tarefas_calc where revisao_id = 1) - custo_equipe, 6)::float from mao_obra_calc where revisao_id = 1`, { igual: 2200 })
await t('preço diferente da base pede motivo', A, `update tarefas set preco = 120 where nome = 'ESCAVAR'`, { erro: 'motivo' })
await t('  … com motivo vale', A, `update tarefas set preco = 120, preco_motivo = 'Cotação' where nome = 'ESCAVAR'`)
await t('  … 20 × 120', A, `select total::float from tarefas_calc where nome = 'ESCAVAR'`, { igual: 2400 })
await t('trocar de equipe para serviço guarda as horas e tira do histograma', A, `update tarefas set forma = 'servico' where id = ${T[1]} returning forma`, { igual: 'servico' })
await t('  … equipe só da outra tarefa', A, `select count(*)::int from equipe_calc where funcao_id = ${F[1]} and revisao_id = 1 and pessoas > 0`, { igual: 0 })
await t('  … sem preço é pendência', A, `select problemas::text from tarefas_calc where id = ${T[1]}`, { igual: '{sem_preco}' })
await t('  … volta para equipe com as horas', A, `update tarefas set forma = 'equipe' where id = ${T[1]}`)
await t('  … 100 h', A, `select horas::float from tarefas_calc where id = ${T[1]}`, { igual: 100 })
await t('quantidade de parâmetro de outra obra é recusada', A, `update tarefas set qtd_param_id = ${canto2}, qtd_texto = null where id = ${T[0]}`, { erro: 'outra obra' })
await t('orçamentista de outra obra NÃO vê a mão de obra', B, `select (select count(*) from tarefas where revisao_id = 1) + (select count(*) from tarefa_horas where revisao_id = 1) + (select count(*) from funcoes where revisao_id = 1) + (select count(*) from equipe_calc where revisao_id = 1)`, { igual: 0 })
await t('conta não liberada NÃO vê salários', X, `select (select count(*) from funcoes) + (select count(*) from funcoes_padrao) + (select count(*) from servicos)`, { igual: 0 })
await t('horas por dia da obra', A, `update revisoes set horas_dia = 8 where id = 1 returning horas_dia::float`, { igual: 8 })
await t('  … duração só pela tela do período', A, `update revisoes set mo_meses = 1 where id = 1`, { erro: 'permission denied' })
await t('histórico do histograma diz a tarefa e a função', G, `select count(*) > 0 from historico where tabela = 'tarefa_horas' and registro_id = '1:${T[0]}:${F[0]}:4'`, { igual: true })

// --- Responsável, estrutura e revisão fechada
await t('orçamentista NÃO muda a estrutura', A, `update apropriacoes set nome = 'X' where id = 1`, { erro: 'situação' })
await t('orçamentista marca a apropriação como pronta', A, `update apropriacoes set situacao = 'pronta' where id = 1 returning situacao`, { igual: 'pronta' })
await t('gestor passa a apropriação para outra pessoa', G, `update apropriacoes set responsavel_id = '${V}' where id = 1 returning numero`, { igual: '1.1' })
await t('  … e quem não é responsável não edita mais', A, `update itens set qtd_texto = '1' where id = 1 returning id`, { check: r => r.length === 0 })
await t('visualizador NÃO lança item', V, `insert into itens (subapropriacao_id, insumo_id, qtd_texto) select id,1,'1' from subapropriacoes where nome = 'HALL'`, { erro: 'row-level' })
await t('fecha a revisão (etapa 3)', null, `update revisoes set situacao = 'fechada' where id = 1`)
await t('revisão fechada não muda nem para o gestor', G, `update itens set qtd_texto = '999' where revisao_id = 1 returning id`, { check: r => r.length === 0 })
await t('  … nem as horas', G, horas([T[0], F[0], 1, '9']), { erro: 'não pode' })
await t('  … nem o período', G, `select definir_periodo(1, '2026-01-01', 9)`, { erro: 'não pode' })
await t('  … nem os dados da obra', G, `update parametros set valor_texto = '9' where revisao_id = 1 returning id`, { check: r => r.length === 0 })
await t('ninguém reabre revisão pelo site', G, `update revisoes set situacao = 'edicao' where id = 1`, { erro: 'permission denied' })
await t('histórico guarda o autor', G, `select count(*) > 0 from historico where tabela = 'itens' and usuario = '${A}'`, { igual: true })
await t('orçamentista NÃO lê o histórico', A, `select count(*)::int from historico`, { igual: 0 })
await t('Beto não vira gestor sozinho', B, `update usuarios set perfil_id = 1 where id = '${B}' returning id`, { check: r => r.length === 0 })

// --- Feedbacks
await t('manda feedback (tenta já marcar como feito)', A, `insert into feedbacks (tipo, texto, tela, status) values ('problema', 'botão não funciona', '/obras', 'feito') returning status`, { igual: 'novo' })
await t('outra pessoa NÃO vê o feedback', B, `select count(*)::int from feedbacks`, { igual: 0 })
await t('quem mandou NÃO responde', A, `update feedbacks set status = 'feito' returning id`, { check: r => r.length === 0 })
await t('conta não liberada NÃO manda feedback', X, `insert into feedbacks (tipo, texto) values ('ideia', 'oi')`, { erro: 'row-level|foreign key' })
await db.exec(`insert into usuario_permissoes values ('${B}', 'feedbacks', 'dar')`)
await t('quem responde NÃO edita o texto', B, `update feedbacks set texto = 'mudei', status = 'em_analise' returning texto`, { igual: 'botão não funciona' })
await t('quem responde NÃO exclui', B, `delete from feedbacks returning id`, { check: r => r.length === 0 })
await t('gestor responde', G, `update feedbacks set status = 'feito', resposta = 'corrigido' returning respondido_por`, { igual: G })
await t('  … e quem mandou vê a resposta', A, `select resposta from feedbacks`, { igual: 'corrigido' })
await t('gestor exclui feedback', G, `delete from feedbacks returning id`, { check: r => r.length === 1 })

await t('gestor exclui obra com tudo dentro', G, `delete from obras where id = 1 returning id`, { igual: 1 })
await t('  … sem deixar itens soltos', null, `select count(*)::int from itens where revisao_id = 1`, { igual: 0 })
await t('visitante sem login não lê nada', null, `select has_table_privilege('anon','itens','select') or has_table_privilege('anon','itens_calc','select') or has_table_privilege('anon','insumos','select') or has_table_privilege('anon','funcoes','select') or has_table_privilege('anon','tarefas_calc','select') or has_table_privilege('anon','revisoes_calc','select') or has_table_privilege('anon','funcoes_padrao','select') or has_table_privilege('anon','feedbacks','select')`, { igual: false })
await t('permissão de editar não roda na leitura (deixaria lento)', null, `select count(*)::int from pg_policies where schemaname = 'public' and cmd in ('ALL', 'SELECT') and qual like '%pode_editar%'`, { igual: 0 })
await t('toda tabela tem RLS', null, `select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`, { igual: 0 })

console.log(`\n${ok} ok, ${falhas} falha(s)`)
process.exit(falhas ? 1 : 0)
