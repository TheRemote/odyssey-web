#!/usr/bin/env python3
"""Private bounded spell contract; no script source or compiled data exported."""
import argparse
import hashlib
import json
from export_catalog import ROOT, table_rows

PINS = {
    'SPELL117': '5f13d3e85373607a3b8642526acfc2f31181f5247697645561be0a509e043124',
    'SPELL255': '627979ebf61190e8bab466e228f7cfc954c238e86b13660538b0fd35236566e0',
    'SPELL175': '6f97419da74039854b2e262881728b88816a9b976e415c443dbf31ffeecdb7a6',
    'CHECKMAP': 'ff4a2ca3e98b70d82b0f4f8ff78e581a5142eaf662c60819a0b8140de7b3e991',
    'SPELLCOOLDOWN': '5f4047111e4418651dda2042d2226e9a5058d0d66f25e0947105adfc1021f2d7',
    'COOLDOWN': 'ec0e837b8b7aec2a36273dac1b6e7fee463c7f01aa03e2fb12b423e93257ea79',
}

def export():
    rows = list(table_rows('Scripts'))
    sources = {r['Name'].upper(): r['Source'] for r in rows}
    if len(sources) != len(rows):
        raise ValueError('Duplicate script name')
    for name, pin in PINS.items():
        if hashlib.sha256(sources[name].encode()).hexdigest() != pin:
            raise ValueError(name + ' source drift: re-audit required')
    return {'schemaVersion': 1, 'pins': PINS, 'present': sorted(sources)}

if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--stdout', action='store_true')
    args = p.parse_args()
    text = json.dumps(export(), indent=2) + '\n'
    if args.stdout:
        print(text, end='')
    else:
        (ROOT / 'data/source/game/spell-policy.json').write_text(text)
