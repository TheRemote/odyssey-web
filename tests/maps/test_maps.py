"""Regression tests against actual extracted City of Crendale data.

The original-format maps live in data/source/game/maps (tools/stitch_world.mjs
stitches them into the world maps of data/game/maps)."""
import importlib.util
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]

class MapTests(unittest.TestCase):
    def test_crendale_encoding_and_big_endian_fields(self):
        path = ROOT / 'tools' / 'decode_maps.py'
        self.assertTrue(path.exists(), 'map decoder has not been implemented')
        spec = importlib.util.spec_from_file_location('decode_maps', path)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        raw = (ROOT / 'tests' / 'fixtures' / 'crendale.memo').read_bytes()
        data = mod.decode_memo(raw)
        self.assertEqual(len(data), 2677)
        item = mod.parse_map(1, data)
        self.assertEqual(item['id'], 1)
        self.assertEqual(item['name'], 'City of Crendale')
        self.assertEqual(item['version'], 16)
        self.assertEqual(item['exits'], {'up': 12, 'down': 107, 'left': 119, 'right': 2})
        self.assertEqual(item['boot'], {'map': 1, 'x': 5, 'y': 5})
        self.assertEqual(len(item['tiles']), 144)

    def test_all_exported_maps_round_trip_without_byte_loss(self):
        import hashlib
        import json
        import struct
        manifest = json.loads((ROOT/'data/source/maps/manifest.json').read_text())
        index = json.loads((ROOT/'data/source/game/maps/index.json').read_text())
        self.assertEqual(manifest['count'], manifest['table_rows'])
        self.assertEqual(len(index), manifest['count'])
        self.assertEqual({e['id'] for e in index}, {e['id'] for e in manifest['maps']})
        for entry in index:
            with self.subTest(map_id=entry['id']):
                stem = f'map_{entry["id"]:04d}'
                m = json.loads((ROOT/'data/source/game/maps'/f'{stem}.json').read_text())
                b = (ROOT/'data/source/decoded-maps'/f'{stem}.bin').read_bytes()
                self.assertEqual(len(b), 2677)
                self.assertEqual(hashlib.sha256(b).hexdigest(), entry['sha256'])
                # Independently rebuild every numeric field in ConvertMap order.
                rebuilt = bytearray(b[:30])  # preserve original name padding
                rebuilt += struct.pack('>IHB4H', m['version'], m['npc'], m['midi'],
                    *(m['exits'][k] for k in ('up','down','left','right')))
                for k in ('boot','death'):
                    rebuilt += struct.pack('>HBB', m[k]['map'], m[k]['x'], m[k]['y'])
                rebuilt += bytes((m['flags'],m['flags2']))
                for spawn in m['monsterSpawns']:
                    rebuilt += struct.pack('>HB',spawn['monster'],spawn['rate'])
                for i,t in enumerate(m['tiles']):
                    self.assertEqual((t['x'],t['y']), (i%12,i//12))
                    rebuilt += struct.pack('>6H', *(t[k] for k in ('ground','ground2','bg1','bg2','fg1','fg2')))
                    rebuilt += bytes([t['att'],*t['attData'],t['att2']])
                self.assertEqual(bytes(rebuilt), b)

if __name__ == '__main__':
    unittest.main()
