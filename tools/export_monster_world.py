#!/usr/bin/env python3
"""Export source monster lifecycle capabilities; never accounts or bytecode."""
import argparse
import hashlib
import json
from export_catalog import ROOT, table_rows


def export():
    data, = table_rows('Data')
    # The verified source dataset is empty here. Do not fabricate an empty
    # guild capability if a later export actually contains private records.
    guilds = table_rows('Guilds')
    if guilds:
        raise ValueError('Nonempty guild dataset requires private capability export')
    if data['Flags']:
        raise ValueError('Nonempty world flag memo requires byte-provenance decoding')
    starts = [dict(mapId=int(data[f'StartLocationMap{i}']), x=int(data[f'StartLocationX{i}']),
                   y=int(data[f'StartLocationY{i}']), message=data[f'StartLocationMessage{i}']) for i in range(4)]
    halls = [dict(id=int(r['Number']), mapId=int(r['StartLocationMap']),
                  x=int(r['StartLocationX']), y=int(r['StartLocationY'])) for r in table_rows('Halls')]
    return dict(schemaVersion=1, deathTime=int(data['DeathTime']), objectResetTime=int(data['ObjResetTime']),
                starts=starts, halls=halls, guilds=[], initialFlags={},
                sourceHashes={name: hashlib.sha256((ROOT/'data/source/tables'/f'{name}.csv').read_bytes()).hexdigest()
                              for name in ('Data', 'Guilds', 'Halls')})


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--stdout', action='store_true')
    args = parser.parse_args()
    text = json.dumps(export(), ensure_ascii=False, indent=2)+'\n'
    if args.stdout:
        print(text, end='')
    else:
        (ROOT/'data/source/game/monster-world.json').write_text(text, encoding='utf-8')
