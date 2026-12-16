"""Lê a mão de obra de um orçamento no formato do Now 111 e gera a carga (fora do repositório).

uso: python scripts/importar_mao_de_obra.py "<planilha>" "<nome da obra>" [--padrao]
     --padrao  também grava dados/padrao-mo.sql: funções, serviços e tarefas padrão da base

A obra já precisa ter os materiais carregados (importar_obra.py). Entram:
  HISTOGRAMA                 funções, tarefas, horas por mês e ajustes da equipe
  linhas de MÃO DE OBRA      tarefa do histograma, tarefa por preço de serviço ou
                             contrato (insumo da base, numa subapropriação MÃO DE OBRA)
"""
import sys, re, json, math, collections
from pathlib import Path
import openpyxl
from planilhas import mes_incc, limpo, normalizar, sql, conta, inserir

planilha, obra = sys.argv[1:3]
pasta = Path(__file__).resolve().parent.parent / 'dados'
wb = openpyxl.load_workbook(planilha, data_only=True, read_only=True)
num = lambda v: v if isinstance(v, (int, float)) and not isinstance(v, bool) else 0


def aba(nome, colunas):
    return {n: (None,) + l for n, l in enumerate(wb[nome].iter_rows(min_col=1, max_col=colunas, values_only=True), start=1)}


# --- Histograma: A tarefa, C qtd, D unidade, F função, G em diante um mês por coluna, AV:AX funções
h = aba('HISTOGRAMA', 55)
PRIMEIRO = 7
fim_meses = next(c for c in range(PRIMEIRO, 55) if 'TOTAL' in str(h[1][c]).upper())
meses = fim_meses - PRIMEIRO
inicio = h[1][PRIMEIRO].strftime('%Y-%m-01')
fim = next(n for n, l in h.items() if n > 1 and 'EFETIVO NECESS' in str(l[1]).upper())
ajustado = next(n for n, l in h.items() if 'AJUSTADO MANUAL' in str(l[1]).upper())
horas_mes = h[1][55]
tabela = {normalizar(h[n][48]): (h[n][49], h[n][50]) for n in range(2, 12) if h[n][48] and num(h[n][49])}
funcoes, contratada = [], {}
for n in range(ajustado + 1, ajustado + 1 + len(tabela)):
    nome = limpo(h[n][6])
    salario, encargos = tabela[normalizar(nome)]
    funcoes.append((nome, len(funcoes) + 1, salario, encargos))
    contratada[nome] = [int(h[n][c]) for c in range(PRIMEIRO, fim_meses)]
nome_funcao = {normalizar(f[0]): f[0] for f in funcoes}

tarefas = collections.OrderedDict()
for n in range(2, fim):
    l = h[n]
    if not l[1]:
        continue
    t = tarefas.setdefault(normalizar(l[1]), dict(horas=[], obs=None, usada=False))
    if l[40] and not t['obs']:
        t['obs'] = limpo(l[40])
    for m in range(1, meses + 1):
        if num(l[PRIMEIRO + m - 1]):
            t['horas'].append((nome_funcao[normalizar(l[6])], m, l[PRIMEIRO + m - 1]))

# --- Preços por serviço (sem data na planilha: valem no mês do INCC da obra)
dados = aba('DADOS', 20)
mes_obra = mes_incc(dados[1][7])
servicos, insumos = {}, {}
for n, l in dados.items():
    if n >= 5 and l[18]:
        servicos.setdefault(normalizar(l[18]), (limpo(l[18]), limpo(l[19]) if limpo(l[19]) not in ('', '-') else 'VERBA', l[20] or None))
    if n >= 5 and l[4]:
        insumos.setdefault(normalizar(l[4]), dict(un=limpo(l[5]), preco=l[6], mes=mes_incc(l[7]), perda=l[9] or 0, corrigido=l[12]))

# --- Linhas de mão de obra dos levantamentos
linhas, contratos, conferir, siglas = [], [], {}, collections.Counter()
for nome_aba in wb.sheetnames:
    if not nome_aba.startswith('| LEV'):
        continue
    folha = aba(nome_aba, 16)
    disciplina, seq, numero, parte = int(folha[2][7]), 0, None, ''
    for n, l in folha.items():
        if n < 5:
            continue
        nivel = str(l[7]).count('.') if l[7] is not None and re.match(r'^\d+(\.\d+)+$', str(l[7])) else 0
        if nivel == 1:
            seq += 1; numero, parte = f'{disciplina}.{seq}', ''
        elif nivel == 2:
            parte = limpo(l[9]).upper()
        if nivel or not numero or not parte.startswith('MÃO DE OBRA') or not limpo(l[9]):
            continue
        nome, chave, total = limpo(l[9]), normalizar(l[9]), num(l[16])
        origem = f'{nome_aba.strip("| ")} linha {n}'
        conferir[origem] = dict(apropriacao=numero, nome=nome, total=total)
        if chave in tarefas:
            if tarefas[chave]['usada']:
                sys.exit(f'Tarefa do histograma em duas apropriações: {nome}')
            tarefas[chave]['usada'] = True
            linhas.append((numero, len(linhas) + 1, nome, 'equipe', limpo(l[11]) or 'VERBA', conta(l[10]), None, None, None, tarefas[chave]['obs'], origem))
        elif chave in servicos:
            base = servicos[chave][2]
            outro = round(num(l[14]), 6) or None if base is None or abs(num(l[14]) - base) > 1e-9 else None
            linhas.append((numero, len(linhas) + 1, nome, 'servico', limpo(l[11]) or None, conta(l[10]), servicos[chave][0], outro, 'Preço da planilha original' if outro else None, None, origem))
        elif chave in insumos:
            d = insumos[chave]
            contratos.append((numero, len(contratos) + 1, nome, conta(l[10]), conta(l[11]), d['preco'] or None, d['mes'], d['perda'], d['un'], d['corrigido'] or None, origem))
        else:
            sys.exit(f'Linha de mão de obra sem origem conhecida: {origem} {nome}')
soltas = [k for k, t in tarefas.items() if not t['usada']]
if soltas:
    sys.exit(f'Tarefas do histograma fora do levantamento: {soltas}')

arq = re.sub(r'[^a-z0-9]+', '-', normalizar(obra).lower()).strip('-')
if '--padrao' in sys.argv:
    with open(pasta / 'padrao-mo.sql', 'w', encoding='utf-8', newline='\n') as f:
        f.writelines(inserir('funcoes_padrao', ['nome', 'ordem', 'salario', 'encargos'], funcoes))
        f.writelines(inserir('servicos', ['nome', 'unidade', 'preco', 'mes_preco'], [s + (mes_obra if s[2] else None,) for s in servicos.values()]))
        for x in linhas:
            if x[3] == 'equipe':
                f.write(f"insert into tarefas_padrao (apropriacao_padrao_id, nome, unidade, obs, ordem) select id, {sql(x[2])}, {sql(x[4])}, {sql(x[9])}, {x[1]} from apropriacoes_padrao where numero = {sql(x[0])};\n")

REV = f"(select r.id from revisoes r join obras o on o.id = r.obra_id where o.nome = {sql(obra)} and r.numero = 0)"
o = [f"""do $$ begin
  if {REV} is null then raise exception 'A obra ainda não foi carregada.'; end if;
  if exists (select 1 from tarefas where revisao_id = {REV}) or exists (select 1 from funcoes where revisao_id = {REV}) then raise exception 'Esta obra já tem mão de obra.'; end if;
end $$;
update revisoes set mo_inicio = {sql(inicio)}, mo_meses = {meses}, dias_mes = 22, horas_dia = {sql(round(horas_mes / 22, 6))} where id = {REV};
create temp table carga_rev as select {REV} as id;
"""]
o.append("create temp table carga_f (nome text, ordem int, salario numeric, encargos numeric);\n")
o += inserir('carga_f', ['nome', 'ordem', 'salario', 'encargos'], funcoes)
o.append("insert into funcoes (revisao_id, nome, ordem, salario, encargos) select r.id, f.* from carga_rev r, carga_f f order by f.ordem;\n")
o.append("create temp table carga_t (apropriacao text, n int, nome text, forma text, unidade text, qtd text, servico text, preco numeric, motivo text, obs text, origem text);\n")
o += inserir('carga_t', ['apropriacao', 'n', 'nome', 'forma', 'unidade', 'qtd', 'servico', 'preco', 'motivo', 'obs', 'origem'], linhas)
o.append("""insert into tarefas (apropriacao_id, ordem, nome, forma, unidade, qtd_texto, servico_id, preco, preco_motivo, obs, origem)
  select a.id, t.n, t.nome, t.forma, t.unidade, t.qtd, s.id, t.preco, t.motivo, t.obs, t.origem
  from carga_t t join apropriacoes a on a.revisao_id = (select id from carga_rev) and a.numero = t.apropriacao
  left join servicos s on normalizar(s.nome) = normalizar(t.servico) order by t.n;
""")
o.append("create temp table carga_h (tarefa text, funcao text, mes int, horas text);\n")
o += inserir('carga_h', ['tarefa', 'funcao', 'mes', 'horas'], [(k, f, m, conta(v)) for k, t in tarefas.items() for f, m, v in t['horas']])
o.append("""insert into tarefa_horas (tarefa_id, funcao_id, mes, horas_texto)
  select t.id, f.id, c.mes, c.horas from carga_h c
  join tarefas t on t.revisao_id = (select id from carga_rev) and t.forma = 'equipe' and normalizar(t.nome) = c.tarefa
  join funcoes f on f.revisao_id = t.revisao_id and f.nome = c.funcao;
create temp table carga_e (funcao text, mes int, pessoas int);
""")
o += inserir('carga_e', ['funcao', 'mes', 'pessoas'], [(f, m, p) for f, ps in contratada.items() for m, p in enumerate(ps, start=1)])
o.append("""-- só o que a pessoa mudou à mão em relação à conta
insert into equipe_ajustes (funcao_id, mes, pessoas)
  select e.funcao_id, e.mes, c.pessoas from equipe_calc e join funcoes f on f.id = e.funcao_id join carga_e c on c.funcao = f.nome and c.mes = e.mes
  where e.revisao_id = (select id from carga_rev) and c.pessoas <> e.sugerida;
create temp table carga_c (apropriacao text, n int, nome text, qtd text, mult text, preco numeric, mes date, perda numeric, unidade text, corrigido numeric, origem text);
""")
o += inserir('carga_c', ['apropriacao', 'n', 'nome', 'qtd', 'mult', 'preco', 'mes', 'perda', 'unidade', 'corrigido', 'origem'], contratos)
o.append("""insert into subapropriacoes (apropriacao_id, nome, ordem, mult_texto)
  select distinct a.id, 'MÃO DE OBRA', coalesce((select max(ordem) from subapropriacoes where apropriacao_id = a.id), 0) + 1, '1'
  from carga_c c join apropriacoes a on a.revisao_id = (select id from carga_rev) and a.numero = c.apropriacao;
insert into precos_obra (revisao_id, insumo_id, preco, mes_preco, motivo)
  select distinct on (i.id) (select id from carga_rev), i.id, c.preco, c.mes, 'Preço usado na planilha original'
  from carga_c c join insumos i on normalizar(i.nome) = normalizar(c.nome)
  where c.preco > 0 and c.mes is not null and (i.preco is distinct from c.preco or i.mes_preco is distinct from c.mes)
  on conflict do nothing;
insert into itens (subapropriacao_id, ordem, tipo, classe, insumo_id, descricao, unidade, preco, qtd_texto, mult_texto, perda, perda_motivo, origem)
  select s.id, c.n, 'insumo', 'servico', i.id, c.nome, c.unidade, c.corrigido, c.qtd, nullif(c.mult, '1'),
         case when i.perda is distinct from c.perda then c.perda end, case when i.id is not null and i.perda is distinct from c.perda then 'Perda da planilha original' end, c.origem
  from carga_c c join apropriacoes a on a.revisao_id = (select id from carga_rev) and a.numero = c.apropriacao
  join subapropriacoes s on s.apropriacao_id = a.id and s.nome = 'MÃO DE OBRA'
  left join insumos i on normalizar(i.nome) = normalizar(c.nome) order by c.n;
-- apropriação que só tinha mão de obra
update apropriacoes a set situacao = 'pronta' where a.revisao_id = (select id from carga_rev) and a.situacao = 'nao_se_aplica'
  and (exists (select 1 from tarefas t where t.apropriacao_id = a.id) or exists (select 1 from subapropriacoes s where s.apropriacao_id = a.id));
drop table carga_f, carga_t, carga_h, carga_e, carga_c, carga_rev;
""")
(pasta / f'{arq}-mo.sql').write_text(''.join(o), encoding='utf-8', newline='\n')
json.dump(dict(obra=obra, linhas=conferir, equipe=num(h[ajustado + 1 + len(tabela)][37]), horas=num(h[fim][37])),
          open(pasta / f'{arq}-mo.conferir.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(f"{obra}: {len(funcoes)} funções, {meses} meses desde {inicio}, {horas_mes} h por pessoa no mês")
print(f"  {len(tarefas)} tarefas no histograma, {sum(len(t['horas']) for t in tarefas.values())} lançamentos de horas")
print(f"  {len(linhas) - len(tarefas)} tarefas por preço de serviço, {len(contratos)} contratos, {len(servicos)} serviços na base")
print(f"  mão de obra na planilha: {sum(x['total'] for x in conferir.values()):.2f}")
