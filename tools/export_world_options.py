#!/usr/bin/env python3
"""Export the original World options (the Data table row the server's
frmOptions edited) to data/source/game/world-options.json, field names unchanged.

LastUpdate (the day counter), ObjectData (saved map objects) and Flags (World.Flag,
kept in the world save) are world state, not options, and are left out.
"""
import argparse
import json
from export_catalog import ROOT, table_rows

TEXT = {'MOTD'} | {f'StartLocationMessage{i}' for i in range(5)}
SKIP = {'LastUpdate', 'ObjectData', 'Flags'}


def export_world_options():
    rows = table_rows('Data')
    if len(rows) != 1:
        raise ValueError('Expected exactly one world row')
    row = rows[0]
    options = {}
    for key, value in row.items():
        if key in SKIP:
            continue
        options[key] = (value or '') if key in TEXT else int(value or 0)
    return {
        'schemaVersion': 1,
        'source': 'data/source/tables/Data.csv mapped via data/source/schema.sql (Server/modDatabase.bas LoadWorld, frmOptions btnOk_Click)',
        'options': options,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--stdout', action='store_true')
    args = parser.parse_args()
    text = json.dumps(export_world_options(), ensure_ascii=False, indent=2) + '\n'
    if args.stdout:
        print(text, end='')
    else:
        (ROOT / 'data/source/game/world-options.json').write_text(text, encoding='utf-8')


if __name__ == '__main__':
    main()
