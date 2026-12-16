"""Funções comuns das importações. As planilhas do SharePoint são abertas só para leitura."""
import re, unicodedata

MESES = dict(JAN=1, FEV=2, MAR=3, ABR=4, MAI=5, JUN=6, JUL=7, AGO=8, SET=9, OUT=10, NOV=11, DEZ=12)


def mes_incc(texto):
    """'INCC ABR/25' -> '2025-04-01'"""
    m = re.search(r'([A-Z]{3})/(\d{2})', str(texto or '').upper())
    return f'20{m[2]}-{MESES[m[1]]:02d}-01' if m and m[1] in MESES else None


def limpo(s):
    return re.sub(r'\s+', ' ', str(s)).strip() if s is not None else ''


def normalizar(s):
    """Igual à função normalizar() do banco: maiúsculas, sem acento, espaço simples."""
    s = limpo(s).upper()
    return ''.join(c for c in unicodedata.normalize('NFD', s) if not unicodedata.combining(c))


def sql(v):
    if v is None or v == '':
        return 'null'
    if isinstance(v, bool):
        return 'true' if v else 'false'
    if isinstance(v, (int, float)):
        return repr(v)
    return "'" + str(v).replace("'", "''") + "'"


def conta(v):
    """Número como texto digitado, com vírgula decimal (o ponto seria ambíguo)."""
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return None
    if float(v).is_integer():
        return str(int(v))
    return format(v, '.10f').rstrip('0').rstrip('.').replace('.', ',')


def inserir(tabela, colunas, linhas, lote=400):
    """insert em lotes; cada valor já vem em Python."""
    for i in range(0, len(linhas), lote):
        yield f"insert into {tabela} ({', '.join(colunas)}) values\n" + \
            ',\n'.join('(' + ', '.join(sql(v) for v in l) + ')' for l in linhas[i:i + lote]) + ';\n'
