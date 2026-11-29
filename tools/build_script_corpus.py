#!/usr/bin/env python3
"""Validate existing CSV Source text against independently copied raw Jet memos.
No numeric script ID exists: rowOrdinal is export order, Name is the actual key.
Never exports compiled Data. Writes data/source/game/scripts.json (never an HTTP route).
"""
import csv
import hashlib
import json
import os
from pathlib import Path
from export_catalog import ROOT, table_rows

ORIGINAL = Path(os.environ.get('ODYSSEY_ORIGINAL', ROOT / 'originalsource/OdysseyClassic-master'))
MEMOS = ROOT / 'data/source/script-memos'
OUT = ROOT / 'data/source/game/scripts.json'

def decode_memo(raw):
    if not raw.startswith(b'\xff\xfe'):
        return raw.decode('utf-16le')
    raw = raw[2:]
    utf16 = bytearray()
    compressed = True
    i = 0
    while i < len(raw):
        if compressed:
            value = raw[i]
            i += 1
            if value == 0:
                compressed = False
            else:
                utf16.extend((value, 0))
        else:
            if i + 1 >= len(raw):
                raise ValueError('Incomplete uncompressed character')
            pair = raw[i:i+2]
            i += 2
            if pair == b'\0\0':
                compressed = True
            else:
                utf16.extend(pair)
    return utf16.decode('utf-16le')

def build():
    rows = table_rows('Scripts')
    audit = list(csv.reader((MEMOS / 'memo-lengths.tsv').open(), delimiter='\t'))
    assert len(rows) == len(audit)
    corpus = []
    for i, (row, meta) in enumerate(zip(rows, audit)):
        assert meta[0] == str(i) and meta[1] == row['Name']
        raw = (MEMOS / f'{i}.memo').read_bytes()
        assert len(raw) == int(meta[3]), (i, 'memo extent')
        source = decode_memo(raw)
        assert source == row['Source'], (i, row['Name'], 'CSV text mismatch')
        corpus.append(dict(rowOrdinal=i, name=row['Name'], source=source,
                           sourceSha256=hashlib.sha256(source.encode()).hexdigest(),
                           memoSha256=hashlib.sha256(raw).hexdigest(), memoBytes=len(raw),
                           chars=len(source), lines=len(source.splitlines())))
    assert len({r['name'].upper() for r in corpus}) == len(corpus)
    inc = (ORIGINAL / 'DirectXClient/mbsc.inc').read_text()
    import re
    natives = []
    for match in re.finditer(r'^EXTERNAL (FUNCTION|SUB) (\w+)\(([^)]*)\)(?: AS (\w+))? = (\d+)', inc, re.I|re.M):
        kind, name, args, result, index = match.groups()
        params = [dict(name=m[0], type=m[1].upper()) for m in re.findall(r'(\w+)\s+AS\s+(\w+)', args, re.I)]
        natives.append(dict(name=name, kind=kind.upper(), params=params, result=(result or 'VOID').upper(), index=int(index)))
    constants = {n.upper():int(v) for n,v in re.findall(r'^CONST (\w+) = (-?\d+)', inc, re.M)}
    result = dict(schemaVersion=1, provenance=dict(source='verified existing data/source/tables/Scripts.csv; fresh independent raw memo copies',
        databaseSha256=hashlib.sha256((ORIGINAL / 'Server/server.dat').read_bytes()).hexdigest(),
        csvSha256=hashlib.sha256((ROOT / 'data/source/tables/Scripts.csv').read_bytes()).hexdigest(),
        includeSha256=hashlib.sha256((ORIGINAL / 'DirectXClient/mbsc.inc').read_bytes()).hexdigest()),
        rows=corpus, natives=natives, constants=constants)
    OUT.write_text(json.dumps(result, ensure_ascii=False))
    print(json.dumps(dict(rows=len(corpus), verifiedMemoBytes=sum(x['memoBytes'] for x in corpus),
        chars=sum(x['chars'] for x in corpus), lines=sum(x['lines'] for x in corpus),
        empty=sum(not x['source'].strip() for x in corpus), nativeDeclarations=len(natives), constants=len(constants))))

if __name__ == '__main__':
    build()
