#!/usr/bin/env python3
"""Export only object IDs requiring USEOBJ hooks; never names/source/bytecode."""
import argparse
import json
from export_catalog import ROOT, table_rows


def export_policy():
    scripts = {row['Name'].upper() for row in table_rows('Scripts')}
    ids = sorted(int(row['Number']) for row in table_rows('Objects')
                 if f"USEOBJ{int(row['Number'])}" in scripts)
    return {'schemaVersion': 1, 'useScriptObjectIds': ids}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--stdout', action='store_true')
    args = parser.parse_args()
    text = json.dumps(export_policy(), indent=2) + '\n'
    if args.stdout:
        print(text, end='')
    else:
        (ROOT / 'data/game/consumable-policy.json').write_text(text, encoding='utf-8')


if __name__ == '__main__':
    main()
