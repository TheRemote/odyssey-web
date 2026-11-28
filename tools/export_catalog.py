#!/usr/bin/env python3
"""Export only public object definitions and starter IDs; never export accounts/scripts.

Headerless mdb-export CSV is mapped through data/source/schema.sql, not positional guesses.
Run from anywhere: python tools/export_catalog.py [--stdout]
"""
import argparse
import csv
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]


def table_rows(name):
    schema = (ROOT / 'data/source/schema.sql').read_text(encoding='utf-8')
    match = re.search(r'CREATE TABLE \[' + re.escape(name) + r'\]\s*\((.*?)\);', schema, re.S)
    if not match:
        raise ValueError(f'Missing schema for {name}')
    columns = re.findall(r'\[([^]]+)\]', match[1])
    with (ROOT / 'data/source/tables' / f'{name}.csv').open(encoding='utf-8', newline='') as handle:
        rows = list(csv.reader(handle))
    if any(len(row) != len(columns) for row in rows):
        raise ValueError(f'{name} CSV width differs from schema')
    return [dict(zip(columns, row)) for row in rows]


def export_catalog():
    objects = []
    for row in table_rows('Objects'):
        objects.append(dict(id=int(row['Number']), name=row['Name'], description=row['Description'],
                            sprite=int(row['Picture']), type=int(row['Type']),
                            data=[int(row[f'Data{i}']) for i in range(1, 5)],
                            classRestrictionMask=int(row['ClassReq']), levelRequired=int(row['LevelReq']),
                            sellPrice=int(row['SellPrice']), flags=int(row['Flags'])))
    objects.sort(key=lambda obj: obj['id'])
    by_id = {obj['id']: obj for obj in objects}
    if len(by_id) != len(objects):
        raise ValueError('Duplicate object ID')
    data_rows = table_rows('Data')
    if len(data_rows) != 1:
        raise ValueError('Expected one world configuration row')
    world = data_rows[0]
    config = [dict(slot=i, objectId=int(world[f'StartingObj{i}']), value=int(world[f'StartingObjVal{i}']))
              for i in range(1, 9)]
    starters = []
    for entry in config:
        if not entry['objectId']:
            continue
        obj = by_id[entry['objectId']]
        kind = obj['type']
        # GiveStartingEQ differs from GiveObj: only money (not ammo) uses configured Value.
        value = obj['data'][0] * 10 if kind in (1, 2, 3, 4) else (
            obj['data'][1] * 10 if kind == 8 else entry['value'] if kind == 6 else 0)
        starters.append(dict(slot=entry['slot'], objectId=obj['id'], quantity=value if kind in (6, 11) else 1,
                             equipped=False, value=value,
                             durability=value if kind in (1, 2, 3, 4, 8) else None))
    return dict(objects=objects, startingItems=starters, startingConfig=config,
                spriteSheet=dict(asset='objects_rsc.png', width=32, cellSize=32, columns=1, indexBase=1),
                source=dict(objects='Objects.csv mapped via data/source/schema.sql',
                            starters='Data.StartingObj1..8; Server/modProcess.bas:816-846; Server/modServer.bas:2254-2279',
                            fields='Server/modDatabase.bas:410-430; Data1..4 map to Object.Data(0..3)',
                            sprites='DirectXClient/modProcess.bas:1997: source x=0, y=(Picture-1)*32, size=32x32'),
                limitations=[
                    'Actual configured starter inventory is empty; no equipment, coins or potions are invented.',
                    'Stable item slots and equipped booleans approximate separate original inventory/equipment arrays.',
                    'Equipment toggles only; no combat stats, wear, scripts, prefixes/suffixes, loot or persistence.',
                    'Restorative type5 use is supported by the consumables engine; harmful/scripted/class-restricted use, keys, ammo and projectile weapons remain unsupported.',
                    'Raw data[0..3] are original type-specific fields, not universal combat statistics.',
                ])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--stdout', action='store_true')
    args = parser.parse_args()
    text = json.dumps(export_catalog(), ensure_ascii=False, indent=2) + '\n'
    if args.stdout:
        print(text, end='')
    else:
        (ROOT / 'data/game/catalog.json').write_text(text, encoding='utf-8')


if __name__ == '__main__':
    main()
