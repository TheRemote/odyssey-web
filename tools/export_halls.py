#!/usr/bin/env python3
"""Export guild halls (data/source/tables/Halls.csv, schema [Halls]) to data/source/game/halls.json."""
import json
import sys
from export_catalog import ROOT, table_rows

def export_halls():
    return [dict(id=int(r['Number']), name=r['Name'], price=int(r['Price']), upkeep=int(r['Upkeep']),
                 start=dict(map=int(r['StartLocationMap']), x=int(r['StartLocationX']), y=int(r['StartLocationY'])))
            for r in table_rows('Halls')]

def main():
    text = json.dumps(export_halls(), indent=2) + '\n'
    if '--stdout' in sys.argv:
        sys.stdout.write(text)
    else:
        (ROOT / 'data/source/game/halls.json').write_text(text, encoding='utf-8')

if __name__ == '__main__':
    main()
