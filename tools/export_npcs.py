#!/usr/bin/env python3
"""Export public NPC definitions, never script source/data or account records.

Headerless CSV uses data/source/schema.sql through export_catalog.table_rows.
Original mapping: Server/modDatabase.bas:450-466. Trade: modProcess.bas:2487-2575.
"""
import argparse
import json
from export_catalog import ROOT, table_rows


def export_npcs():
    objects = {int(r['Number']): int(r['Type']) for r in table_rows('Objects')}
    # Only a derived boolean leaves this process; script names/bodies stay private.
    scripts = {r['Name'].upper() for r in table_rows('Scripts')}
    npcs = []
    for row in table_rows('NPCs'):
        number = int(row['Number'])
        if number < 1 or not row['Name']:
            continue  # original loader ignores unnamed / nonpositive records
        offers = []
        for index in range(10):
            give, take = (int(row[f'{key}Object{index}']) for key in ('Give', 'Take'))
            gv, tv = (int(row[f'{key}Value{index}']) for key in ('Give', 'Take'))
            if give < 1 or take < 1:
                continue
            # Preserve dangling original IDs; Shops rejects them, never guesses a type.
            if not all(0 <= value <= 2147483647 for value in (gv, tv)):
                raise ValueError(f'NPC {number} offer {index}: invalid Long value')
            offers.append(dict(index=index, giveObjectId=give, giveValue=gv,
                               giveQuantity=(gv if objects[give] in (6, 11) else 1) if give in objects else None,
                               takeObjectId=take, takeValue=tv,
                               takeQuantity=(tv if objects[take] in (6, 11) else 1) if take in objects else None,
                               requiresScripts=f'GETOBJ{give}' in scripts or f'DROPOBJ{take}' in scripts))
        npcs.append(dict(id=number, name=row['Name'], greeting=row['JoinText'],
                         farewell=row['LeaveText'], sayings=[row[f'SayText{i}'] for i in range(5)],
                         flags=int(row['Flags']), offers=offers))
    npcs.sort(key=lambda n: n['id'])
    if len({n['id'] for n in npcs}) != len(npcs):
        raise ValueError('Duplicate NPC ID')
    return dict(npcs=npcs)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--stdout', action='store_true')
    args = parser.parse_args()
    text = json.dumps(export_npcs(), ensure_ascii=False, indent=2) + '\n'
    if args.stdout:
        print(text, end='')
    else:
        (ROOT / 'data/game/npcs.json').write_text(text, encoding='utf-8')
