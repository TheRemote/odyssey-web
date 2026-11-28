#!/usr/bin/env python3
"""Export public world stats and the active VB6 class configuration, no user data."""
import argparse
import json
import os
from pathlib import Path
import re
from export_catalog import ROOT, table_rows

SOURCE = Path(os.environ.get('ODYSSEY_ORIGINAL', ROOT / 'originalsource/OdysseyClassic-master')) / 'Server/modClasses.bas'
WORLD_FIELDS = ('MaxLevel', 'StatStrength', 'StatEndurance', 'StatIntelligence',
                'StatConcentration', 'StatConstitution', 'StatStamina', 'StatWisdom')
CLASS_FIELDS = ('StartHP', 'StartEnergy', 'StartMana', 'MaxHP', 'MaxEnergy', 'MaxMana')


def export_character_config():
    rows = table_rows('Data')
    if len(rows) != 1:
        raise ValueError('Expected exactly one world row')
    world = {key: int(rows[0][key]) for key in WORLD_FIELDS}
    if not 1 <= world['MaxLevel'] <= 255:
        raise ValueError('Invalid world level bound')
    text = SOURCE.read_text(encoding='cp1252')
    port = int(rows[0]['ServerPort'])
    branches = list(re.finditer(r'If World\.ServerPort = (\d+) Then.*?\n(.*?)Exit Sub\s*End If', text, re.S))
    active = next((m[2] for m in branches if int(m[1]) == port), None)
    if active is None:
        active = text[branches[-1].end():]
    classes = []
    for match in re.finditer(r"With Class\((\d+)\)\s*'([^\r\n]+)\s*\n(.*?)End With", active, re.S):
        fields = {key: int(value) for key, value in re.findall(r'\.(\w+)\s*=\s*(\d+)', match[3])}
        if set(fields) != set(CLASS_FIELDS):
            raise ValueError('Incomplete class definition')
        classes.append(dict(id=int(match[1]), name=match[2].strip(), **fields))
    classes.sort(key=lambda row: row['id'])
    if [row['id'] for row in classes] != [1, 2, 3, 4]:
        raise ValueError('Expected all four source classes')
    return dict(world=world, classes=classes, source={
        'world': 'Data.csv mapped via data/source/schema.sql; Server/modDatabase.bas:231-260',
        'classes': f'Server/modClasses.bas CreateClassData; active ServerPort {port}',
        'stats': 'Server/modServer.bas:2397-2875 CalculateStats',
    })


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--stdout', action='store_true')
    args = parser.parse_args()
    text = json.dumps(export_character_config(), ensure_ascii=False, indent=2) + '\n'
    if args.stdout:
        print(text, end='')
    else:
        (ROOT / 'data/game/character-config.json').write_text(text, encoding='utf-8')


if __name__ == '__main__':
    main()
