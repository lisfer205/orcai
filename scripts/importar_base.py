"""Lê a BASE DE DADOS E INCC e gera dados/base.sql (fora do repositório).

uso: python scripts/importar_base.py "<caminho da BASE DE DADOS E INCC.xlsx>"
"""
import sys, json, collections
from pathlib import Path
import openpyxl
from planilhas import mes_incc, limpo, normalizar, inserir

saida = Path(__file__).resolve().parent.parent / 'dados'
saida.mkdir(exist_ok=True)
wb = openpyxl.load_workbook(sys.argv[1], data_only=True, read_only=True)

incc = []
for l in wb['INCC'].iter_rows(min_row=3, min_col=2, max_col=3, values_only=True):
    if mes_incc(l[0]) and l[1]:
        incc.append((mes_incc(l[0]), l[1]))
meses = {m for m, _ in incc}

avisos = collections.defaultdict(list)
insumos, nomes, codigos = [], {}, set()
for n, l in enumerate(wb['MATERIAIS'].iter_rows(min_row=3, min_col=2, max_col=17, values_only=True), start=3):
    codigo, nome, un, preco, mes, perda, material = limpo(l[6]), limpo(l[7]), l[8], l[9], mes_incc(l[10]), l[12], limpo(l[15])
    if not nome or nome.startswith('# - VAZIO'):
        continue
    chave = normalizar(nome)
    if chave in nomes:          # o Excel sempre usa a primeira linha
        p = nomes[chave]
        avisos['repetidos'].append(dict(linha=n, primeira=p['linha'], nome=nome, preco_usado=p['preco'], preco_ignorado=preco))
        continue
    if str(un) != limpo(un).upper():
        avisos['unidade_com_espaco'].append(dict(linha=n, nome=nome, unidade=str(un)))
    if not codigo or '#' in codigo or codigo.upper() in codigos:
        novo = f'REVISAR-{n}'
        avisos['codigo_ruim'].append(dict(linha=n, nome=nome, codigo=codigo, novo=novo))
        codigo = novo
    codigos.add(codigo.upper())
    if not preco:
        avisos['sem_preco'].append(dict(linha=n, nome=nome)); preco = None
    if preco is not None and mes not in meses:
        avisos['mes_invalido'].append(dict(linha=n, nome=nome, mes=str(l[10]))); preco = None
    nomes[chave] = dict(linha=n, preco=preco)
    insumos.append((codigo, nome, limpo(un).upper(), preco, mes if mes in meses else None, round(perda or 0, 6), material or None))

with open(saida / 'base.sql', 'w', encoding='utf-8', newline='\n') as f:
    f.writelines(inserir('incc', ['mes', 'indice'], incc))
    f.writelines(inserir('insumos', ['codigo', 'nome', 'unidade', 'preco', 'mes_preco', 'perda', 'material'], insumos))
json.dump(avisos, open(saida / 'base_avisos.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(f'{len(incc)} meses de INCC, {len(insumos)} insumos')
for k, v in avisos.items():
    print(f'  {k}: {len(v)}', v[:3])
