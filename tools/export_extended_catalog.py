#!/usr/bin/env python3
"""Public definition fields only; VB loaders modDatabase.bas:549-660.

Keep stored Icon/IconType/CastTimer distinct from runtime defaults (all 1 in
this checkout because their loader assignments are commented out). No scripts
or private memo tables are read. Original rows are never modified.
"""
import argparse
import csv
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
AFFIX = ('Number', 'Name', 'ModificationType', 'ModificationValue', 'OccursNaturally', 'Version')
COLUMNS = {'Magic': ('Number', 'Name', 'Level', 'Class', 'Version', 'Icon', 'IconType', 'CastTimer', 'Description'),
           'Prefix': AFFIX, 'Suffix': AFFIX}


def export():
    schema = (ROOT / 'data/source/schema.sql').read_text()
    tables = {}
    for table, columns in COLUMNS.items():
        body = re.search(r'CREATE TABLE \[' + table + r'\]\s*\((.*?)\);', schema, re.S)[1]
        fields = re.findall(r'\[([^]]+)\]\s+(Integer|Byte|Text \(\d+\))', body)
        if tuple(name for name, _ in fields) != columns:
            raise ValueError('Schema differs from audited loader: ' + table)
        rows = []
        with (ROOT / 'data/source/tables' / (table + '.csv')).open(newline='', encoding='utf-8') as handle:
            for values in csv.reader(handle):
                if len(values) != len(fields):
                    raise ValueError('CSV width: ' + table)
                row = {}
                for (name, kind), value in zip(fields, values):
                    if kind.startswith('Text'):
                        if len(value) > int(re.search(r'\d+', kind)[0]):
                            raise ValueError('Text width: ' + table + '.' + name)
                        row[name] = value
                    else:
                        # These numeric fields have no nullable loader default. Never
                        # silently repair a malformed present source value.
                        n = int(value)
                        lo, hi = (0, 255) if kind == 'Byte' else (-32768, 32767)
                        if not lo <= n <= hi:
                            raise ValueError('Numeric range: ' + table + '.' + name)
                        row[name] = n
                if row['Number'] > 0 and row['Name'] and (table != 'Magic' or row['Level'] != 255):
                    rows.append(row)
        rows.sort(key=lambda r: r['Number'])
        if len({r['Number'] for r in rows}) != len(rows):
            raise ValueError('Duplicate ID: ' + table)
        tables[table] = rows
    return {'schemaVersion': 1, 'tables': tables}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--stdout', action='store_true')
    args = parser.parse_args()
    text = json.dumps(export(), ensure_ascii=False, indent=2) + '\n'
    if args.stdout:
        print(text, end='')
    else:
        (ROOT / 'data/game/extended-catalog.json').write_text(text, encoding='utf-8')
