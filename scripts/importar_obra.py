"""Lê um orçamento no formato do Now 111 e gera a carga da obra (fora do repositório).

uso: python scripts/importar_obra.py "<planilha>" "<nome da obra>" "<cidade>" [--padrao]
     --padrao  também grava dados/padrao.sql com a lista padrão de apropriações

Gera dados/<obra>.sql e dados/<obra>.conferir.json (total de cada linha na planilha).
Etapa 1: materiais e custos diretos. As linhas de MÃO DE OBRA entram na etapa 2.
"""
import sys, re, json, collections
from pathlib import Path
import openpyxl
from planilhas import mes_incc, limpo, normalizar, sql, conta, inserir

planilha, obra, cidade = sys.argv[1:4]
pasta = Path(__file__).resolve().parent.parent / 'dados'
wb = openpyxl.load_workbook(planilha, data_only=True, read_only=True)


def aba(nome, colunas):
    return {n: (None,) + l for n, l in enumerate(wb[nome].iter_rows(min_col=1, max_col=colunas, values_only=True), start=1)}


num = lambda v: v if isinstance(v, (int, float)) and not isinstance(v, bool) else 0

# --- Dados da obra
info = aba('INFO', 24)
parametros = {limpo(l[3]).upper(): l[4] for l in info.values() if l[3] and isinstance(l[4], (int, float))}
torres = [(limpo(info[n][13]) + f' {n - 5}', num(info[n][15]), num(info[n][19]), num(info[n][16]), num(info[n][17]), num(info[n][18]), num(info[n][21]))
          for n in range(6, 11) if info[n][13]]
tipos = [(limpo(info[n][13]), num(info[n][14]), num(info[n][15]), num(info[n][16]), num(info[n][17]), num(info[n][18]))
         for n in range(14, 24) if info[n][13]]

# --- Preços que a planilha usou (a primeira linha de cada nome, como o PROCX)
dados, bruto = {}, aba('DADOS', 12)
mes_obra = mes_incc(bruto[1][7])
for n, l in bruto.items():
    if n >= 5 and l[4]:
        dados.setdefault(normalizar(l[4]), dict(codigo=limpo(l[3]), un=str(l[5] or ''), preco=l[6], mes=mes_incc(l[7]), perda=l[9] or 0, corrigido=l[12]))

# --- Classe (material ou serviço) de cada apropriação e código do Sienge
resumo = {}
for l in aba('RESUMO DE CUSTOS', 6).values():
    if l[2] is not None and re.match(r'^\d+\.\d+$', str(l[2])):
        resumo[str(l[2])] = dict(nome=limpo(l[3]), servico=num(l[4]), material=num(l[5]))
orcamento = {}
for l in aba('ORÇAMENTO DE INSTALAÇÕES', 14).values():
    if l[2]:
        codigo = limpo(l[1])
        orcamento[normalizar(l[2])] = dict(sienge=None if 'SEM' in codigo.upper() else codigo, indicador=limpo(l[3]) or None, grupo=limpo(l[14]) or None)

# --- Levantamento
disciplinas, apropriacoes, conferir, fora, rascunho = [], [], {}, [], []
for nome_aba in wb.sheetnames:
    if not nome_aba.startswith('| LEV'):
        continue
    sigla = re.search(r'LEV\. (.+?) \|', nome_aba)[1]
    linhas = aba(nome_aba, 16)
    disciplinas.append((int(linhas[2][7]), sigla, limpo(linhas[2][9])))
    apr = parte = sub = None
    for n, l in linhas.items():
        if n < 5:
            continue
        numero = str(l[7]) if l[7] is not None else ''
        if re.match(r'^\d+(\.\d+)+$', numero):
            nivel = numero.count('.')
            if nivel == 1:
                # 5.10 lido como número vira 5.1: usa a ordem em que aparece
                seq = 1 + sum(1 for a in apropriacoes if a['sigla'] == sigla)
                apr = dict(sigla=sigla, numero=f'{disciplinas[-1][0]}.{seq}', nome=limpo(l[9]), subs=[])
                apropriacoes.append(apr); parte = sub = None
            elif nivel == 2:
                parte, sub = limpo(l[9]).upper() or 'FIM', None      # número repetido sem título fecha o bloco
            elif not parte.startswith('MÃO DE OBRA'):
                sub = dict(nome=limpo(l[9]) or 'GERAL', itens=[]); apr['subs'].append(sub)
            continue
        desc, total = limpo(l[9]), num(l[16])
        if not apr or (parte or '').startswith('MÃO DE OBRA'):
            if desc or total:
                fora.append((nome_aba, n, desc, total))
            continue
        if not desc and not total:
            continue
        if parte == 'FIM':
            rascunho.append((nome_aba, n, desc, total))             # conta solta fora da tabela: a planilha não soma
            continue
        if sub is None:
            sub = dict(nome=parte or 'GERAL', itens=[]); apr['subs'].append(sub)
        origem = f'{nome_aba.strip("| ")} linha {n}'
        if parte == 'MATERIAIS':
            d = dados.get(normalizar(desc))
            sub['itens'].append(dict(tipo='insumo', desc=desc, d=d, qtd=l[10], mult=l[11], un=l[13], origem=origem))
        else:
            q, p = num(l[10]), num(l[15])
            if abs(q * p - total) > 0.005:
                q, p = 1, total
            sub['itens'].append(dict(tipo='verba', desc=desc or sub['nome'], qtd=q, mult=1, preco=p, un='VB', origem=origem))
        conferir[origem] = dict(apropriacao=apr['numero'], nome=desc, unidade=str(l[13]), qtd_total=num(l[14]), preco=num(l[15]), total=total)

for a in apropriacoes:
    if normalizar(resumo.get(a['numero'], {}).get('nome')) != normalizar(a['nome']):
        print('  ! numeração difere do RESUMO DE CUSTOS:', a['numero'], a['nome'], resumo.get(a['numero']))
    a.update(orcamento.get(normalizar(a['nome']), dict(sienge=None, indicador=None, grupo=None)))

# --- Lista padrão
if '--padrao' in sys.argv:
    with open(pasta / 'padrao.sql', 'w', encoding='utf-8', newline='\n') as f:
        f.writelines(inserir('disciplinas', ['numero', 'sigla', 'nome'], disciplinas))
        for a in sorted(apropriacoes, key=lambda a: [int(x) for x in a['numero'].split('.')]):
            f.write(f"insert into apropriacoes_padrao (disciplina_id, numero, nome, codigo_sienge, indicador, grupo) select id, "
                    f"{sql(a['numero'])}, {sql(a['nome'])}, {sql(a['sienge'])}, {sql(a['indicador'])}, {sql(a['grupo'])} from disciplinas where sigla = {sql(a['sigla'])};\n")

# --- Carga da obra. Usa tabelas temporárias para achar os ids pelo nome.
o = []
o.append(f"insert into obras (nome, cidade) values ({sql(obra)}, {sql(cidade)});\n")
REV = f"(select r.id from revisoes r join obras o on o.id = r.obra_id where o.nome = {sql(obra)} and r.numero = 0)"
o.append(f"insert into revisoes (obra_id, numero, mes_incc, arredondamento, origem) select id, 0, {sql(mes_obra)}, 'normal', 'planilha' from obras where nome = {sql(obra)};\n")
o.append(f"create temp table carga_rev as select {REV} as id;\n")
o.append("insert into parametros (revisao_id, nome, grupo, unidade, chave, automatico, valor_texto) select (select id from carga_rev), nome, grupo, unidade, chave, automatico, case when nome = 'VERBA' then '1' end from parametros_padrao order by id;\n")
for t in tipos:
    o.append(f"insert into tipos_apto (revisao_id, nome, qtde, area, banheiros, kits_esgoto, kits_pex) select id, {', '.join(sql(x) for x in t)} from carga_rev;\n")
for t in torres:
    o.append(f"insert into torres (revisao_id, nome, aptos, pavimentos, prumadas_incendio, prumadas_gas, prumadas_agua, area_terreo) select id, {', '.join(sql(x) for x in t)} from carga_rev;\n")
# o que a planilha calcula diferente da soma automática entra como digitado, com o valor da planilha
for nome, valor in parametros.items():
    o.append(f"update parametros set automatico = false, valor_texto = {sql(conta(valor))} where revisao_id = (select id from carga_rev) and normalizar(nome) = normalizar({sql(nome)}) and valor is distinct from {sql(valor)}::numeric;\n")
    o.append(f"insert into parametros (revisao_id, nome, valor_texto) select id, {sql(nome)}, {sql(conta(valor))} from carga_rev where not exists (select 1 from parametros p where p.revisao_id = carga_rev.id and normalizar(p.nome) = normalizar({sql(nome)}));\n")

for a in apropriacoes:
    o.append(f"insert into apropriacoes (revisao_id, disciplina_id, padrao_id, numero, nome, codigo_sienge, grupo, indicador_id, situacao) select c.id, d.id, (select id from apropriacoes_padrao where numero = {sql(a['numero'])} and nome = {sql(a['nome'])}), {sql(a['numero'])}, {sql(a['nome'])}, {sql(a['sienge'])}, {sql(a['grupo'])}, (select id from parametros where revisao_id = c.id and normalizar(nome) = normalizar({sql(a['indicador'])})), {sql('pronta' if any(s['itens'] for s in a['subs']) else 'nao_se_aplica')} from carga_rev c, disciplinas d where d.sigla = {sql(a['sigla'])};\n")

linhas = []
for a in apropriacoes:
    classe = 'servico' if resumo.get(a['numero'], {}).get('servico') and not resumo[a['numero']]['material'] else 'material'
    for i, s in enumerate(a['subs'], start=1):
        # multiplicador mais comum fica na subapropriação; os outros, no próprio item
        comum = collections.Counter(conta(x['mult']) for x in s['itens'] if conta(x['mult'])).most_common(1)
        s['mult'] = comum[0][0] if comum else None
        for j, x in enumerate(s['itens'], start=1):
            m = conta(x['mult'])
            d = x.get('d') or {}
            linhas.append((a['numero'], i, s['nome'], s['mult'], j, x['tipo'], classe if x['tipo'] == 'verba' else 'material', x['desc'],
                           d.get('un') or x.get('un') if d or x['tipo'] == 'verba' else None, x.get('preco', d.get('corrigido') or None), conta(x['qtd']),
                           m if m != s['mult'] else None, d.get('perda'), d.get('preco') or None, d.get('mes'), x['origem']))
        if not s['itens']:
            linhas.append((a['numero'], i, s['nome'], s['mult'], None) + (None,) * 11)
o.append("create temp table carga (apropriacao text, sub_n int, sub text, sub_mult text, n int, tipo text, classe text, descricao text, unidade text, preco numeric, qtd text, mult text, perda numeric, preco_dados numeric, mes_dados date, origem text);\n")
o += inserir('carga', ['apropriacao', 'sub_n', 'sub', 'sub_mult', 'n', 'tipo', 'classe', 'descricao', 'unidade', 'preco', 'qtd', 'mult', 'perda', 'preco_dados', 'mes_dados', 'origem'], linhas)
o.append("""insert into subapropriacoes (apropriacao_id, nome, ordem, mult_texto)
  select distinct a.id, c.sub, c.sub_n, c.sub_mult from carga c
  join apropriacoes a on a.revisao_id = (select id from carga_rev) and a.numero = c.apropriacao;
-- preço que a planilha usou e que hoje é outro na base
insert into precos_obra (revisao_id, insumo_id, preco, mes_preco, motivo)
  select distinct on (i.id) (select id from carga_rev), i.id, c.preco_dados, c.mes_dados, 'Preço usado na planilha original'
  from carga c join insumos i on normalizar(i.nome) = normalizar(c.descricao)
  where c.tipo = 'insumo' and c.preco_dados > 0 and c.mes_dados is not null
    and (i.preco is distinct from c.preco_dados or i.mes_preco is distinct from c.mes_dados);
insert into itens (subapropriacao_id, ordem, tipo, classe, insumo_id, descricao, unidade, preco, qtd_texto, mult_texto, perda, perda_motivo, origem)
  select s.id, c.n, c.tipo, c.classe, i.id, c.descricao, c.unidade, c.preco, c.qtd, c.mult,
         case when i.id is null or i.perda is distinct from c.perda then c.perda end,
         case when i.id is not null and i.perda is distinct from c.perda then 'Perda da planilha original' end, c.origem
  from carga c
  join apropriacoes a on a.revisao_id = (select id from carga_rev) and a.numero = c.apropriacao
  join subapropriacoes s on s.apropriacao_id = a.id and s.ordem = c.sub_n
  left join insumos i on c.tipo = 'insumo' and normalizar(i.nome) = normalizar(c.descricao)
  where c.n is not null
  order by a.id, s.ordem, c.n;
drop table carga; drop table carga_rev;
""")
arq = re.sub(r'[^a-z0-9]+', '-', normalizar(obra).lower()).strip('-')
(pasta / f'{arq}.sql').write_text(''.join(o), encoding='utf-8', newline='\n')
json.dump(dict(obra=obra, itens=conferir, total_mao_de_obra=sum(x[3] for x in fora)), open(pasta / f'{arq}.conferir.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(f"{obra}: {len(apropriacoes)} apropriações, {sum(len(a['subs']) for a in apropriacoes)} subapropriações, {len(conferir)} itens")
print(f"  materiais + custos diretos na planilha: {sum(x['total'] for x in conferir.values()):.2f}")
print(f"  mão de obra (fica para a etapa 2): {sum(x[3] for x in fora):.2f} em {len(fora)} linhas")
if rascunho:
    print('  fora da tabela, ignorado:', [(a.strip('| '), n, round(t, 2)) for a, n, _, t in rascunho])
