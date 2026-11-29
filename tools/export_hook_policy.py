#!/usr/bin/env python3
"""Private hook-name inventory and unchanged-source migration provenance.
Never export Source/Data blobs. A changed source stops generation for re-audit.
"""
import argparse
import hashlib
import json
import re
from export_catalog import ROOT, table_rows

PIN = '4f0ef47c655f2b383d16a7033ecd778389d5e449ac5e3290eb2b16ba36c8a3e3'
RATIONS = {
    'GETOBJ7': 'caf9a37e47ae09c22074454c8fe47b7105a2ec20e272e44dc8aa23432d542763',
    'GETOBJ48': '250693063d9b88772cac926092c92cec02000bbd91370a83f82a302e66b7626a',
    'ENERGYRATION': 'c037436f6ddd2620be971a5a8389227d25f681e01543a55de8d4af03b5cdabfd',
    'RATION': '8a0469cb044ff736fa946d83c6e1876230e0e6f7cb3e259f15875c62d6436637',
    'GETOBJ407': '861a0051aaf803f803e4ae4b47d6c8ec2a90ce5ebf9b5aecc5bd92350cc09edc',
}
LIFECYCLE = {
    'PLAYERDIE': 'ae066d7d1731dc72a6be6ab10b0ea9ac30a4f371fbabfd92961a82d6143e1d6e',
    'PLAYERRESURRECT': 'd41299b7da49826de6138172014f6b0d9866e9069ec4baed592c70759be397d7',
    'SPRITE': '7877950919d1f42ed3ec6588d41a7aade53795f6fe8eb7d92531d15fc3e432c9',
    'JOINMAP1': 'b4b332631b89df017092a630df6594c0466ce185e90ef10cdec606fee88699a0',
    'JOINMAP677': 'f4994493737e2c3dec32b3164d36d0cd9ed922e70bff89e03381304369dbd926',
    'PARTMAP677': '962dfbfae9b8d287874c35286a2a65588f3b392a89d88731b3e12f778165d4d6',
}


ENCOUNTERS = {'MONSTERDIE1': '5c7cb9ccc9ff63299e08fd68a72734fa664e6b5482225a92db6f6d8bb6a57bdc',
              'RAREDROP': '6f061fd686f1258d7b8285433b12a7d11a7709c0df50c0b18cea5466393fdde2'}
RINGS = {'USEOBJ56': '4c5b5e9b9a4a4f8fc38e5e0a01e9de63f2b504297670aabf3de8db2629f2cf88'}

def export():
    rows = list(table_rows('Scripts'))
    sources = {r['Name'].upper(): r['Source'] for r in rows}
    if len(sources) != len(rows):
        raise ValueError('Duplicate script names')
    source = sources['USEOBJ1']
    if hashlib.sha256(source.encode()).hexdigest() != PIN:
        raise ValueError('USEOBJ1 changed: source re-audit required')

    data = table_rows('Data')[0]
    for name, pin in {**RATIONS, **LIFECYCLE, **ENCOUNTERS, **RINGS}.items():
        if hashlib.sha256(sources[name].encode()).hexdigest() != pin:
            raise ValueError(name + ' changed: source re-audit required')
    return {'schemaVersion': 1, 'present': sorted(sources),
            'encounters': {'pins': ENCOUNTERS},
            'lifecycle': {'pins': LIFECYCLE, 'deathTime': int(data['DeathTime']),
                          'start': {'mapId': int(data['StartLocationMap2']), 'x': int(data['StartLocationX2']), 'y': int(data['StartLocationY2'])}},
            'objectResetTime': int(data['ObjResetTime']),
            'genericSources': {name: {'sourceSha256': hashlib.sha256(sources[name].encode()).hexdigest()}
                               for name in ['USEOBJ1', 'GETOBJ7', 'GETOBJ48', 'ENERGYRATION', 'RATION', 'GETOBJ407', 'USEOBJ56']},
            'translations': {}}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--stdout', action='store_true')
    args = parser.parse_args()
    text = json.dumps(export(), ensure_ascii=False, indent=2) + '\n'
    if args.stdout:
        print(text, end='')
    else:
        (ROOT / 'data/source/game/hook-policy.json').write_text(text, encoding='utf-8')
