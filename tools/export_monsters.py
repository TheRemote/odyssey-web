#!/usr/bin/env python3
"""Export public monster definitions only, using schema names and verified VB6 fields.

Run from anywhere: python tools/export_monsters.py [--stdout]
No accounts, scripts, script bytecode, or runtime monster instances are read/exported.
"""
import argparse
import csv
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
# data/source/schema.sql:527-549; loader Server/modDatabase.bas:480-507.
COLUMNS = (
    'Number', 'Name', 'Description', 'Sprite', 'Strength', 'Armor', 'Speed',
    'Sight', 'Agility', 'Flags', 'Experience', 'MagicDefense', 'Version',
    'Object0', 'Value0', 'Object1', 'Value1', 'Object2', 'Value2', 'HP',
)
FIELDS = {
    'Number': 'id', 'Sprite': 'sprite', 'Strength': 'strength', 'Armor': 'armor',
    'Speed': 'speed', 'Sight': 'sight', 'Agility': 'agility', 'Flags': 'flags',
    'Experience': 'experience', 'MagicDefense': 'magicDefense', 'Version': 'version',
    'HP': 'hp',
}


def export_monsters():
    schema = (ROOT / 'data/source/schema.sql').read_text(encoding='utf-8')
    match = re.search(r'CREATE TABLE \[Monsters\]\s*\((.*?)\);', schema, re.S)
    if not match:
        raise ValueError('Missing Monsters schema')
    definitions = re.findall(r'\[([^]]+)\]\s+(Long Integer|Integer|Byte|Text \(\d+\))', match[1])
    columns = [name for name, _ in definitions]
    if tuple(columns) != COLUMNS:
        raise ValueError('Monsters schema differs from verified VB6 mapping')
    monsters = []
    with (ROOT / 'data/source/tables/Monsters.csv').open(encoding='utf-8', newline='') as handle:
        for line, values in enumerate(csv.reader(handle), 1):
            if len(values) != len(columns):
                raise ValueError(f'Monsters row {line}: CSV width differs from schema')
            row = {}
            for (name, kind), value in zip(definitions, values):
                if kind.startswith('Text'):
                    if len(value) > int(re.search(r'\d+', kind)[0]):
                        raise ValueError(f'Monsters row {line}: {name} exceeds schema width')
                    row[name] = value
                else:
                    # Only these three fields have null-to-zero loader behavior.
                    number = int(value or '0') if name in ('Experience', 'MagicDefense', 'Version') else int(value)
                    low, high = {'Byte': (0, 255), 'Integer': (-32768, 32767),
                                 'Long Integer': (-2147483648, 2147483647)}[kind]
                    if not low <= number <= high:
                        raise ValueError(f'Monsters row {line}: {name} exceeds {kind}')
                    row[name] = number
            if row['Number'] <= 0 or not row['Name']:
                # Mirror loader acceptance without deleting/mutating the source database.
                continue
            monster = {field: row[column] for column, field in FIELDS.items()}
            monster.update(name=row['Name'], description=row['Description'],
                           loot=[dict(slot=i, objectId=row[f'Object{i}'], value=row[f'Value{i}'])
                                 for i in range(3)])
            monsters.append(monster)
    monsters.sort(key=lambda item: item['id'])
    if len({item['id'] for item in monsters}) != len(monsters):
        raise ValueError('Duplicate monster ID')
    return dict(
        schemaVersion=1, monsters=monsters,
        spriteSheet=dict(asset='sprites_rsc.png', cellSize=32, columns=12,
                         indexBase=1, framesPerDirection=3, directions=['up', 'down', 'left', 'right']),
        source=dict(table='Monsters.csv mapped via data/source/schema.sql:527-549',
                    loader='Server/modDatabase.bas:480-507',
                    sprites='DirectXClient/modOdyssey.bas:1481-1524'),
        limitations=[
            'Definitions only: no combat, spawning, AI, loot execution, scripts or player stats implemented.',
            'Description is preserved schema data but is not loaded by the original VB6 server.',
            'Speed is a loaded raw byte, not the movement or attack interval; those use flag bits.',
            'Loot is three equally selected source slots, including empty objectId=0; value is type-specific.',
            'Unknown map monster references are not repaired or replaced; see COMBAT_SOURCE_NOTES.md.',
        ],
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--stdout', action='store_true')
    args = parser.parse_args()
    text = json.dumps(export_monsters(), ensure_ascii=False, indent=2) + '\n'
    if args.stdout:
        print(text, end='')
    else:
        (ROOT / 'data/game/monsters.json').write_text(text, encoding='utf-8')


if __name__ == '__main__':
    main()
