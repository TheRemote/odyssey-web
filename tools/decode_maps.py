#!/usr/bin/env python3
"""Decode raw Jet Memo UTF-16LE objects to validated Odyssey map JSON.

CompressString's size prefix is little endian. ConvertMap's numeric map
fields are BIG endian (DoubleChar/QuadChar). These are separate formats.
"""
import argparse
import hashlib
import json
from pathlib import Path
import struct
import zlib

MAP_SIZE = 2677
LAYERS = ('ground', 'ground2', 'bg1', 'bg2', 'fg1', 'fg2')


def decode_memo(blob):
    # Windows maps the five undefined CP1252 slots to identical C1 controls.
    # Python's strict cp1252 codec rejects them; preserve those byte values.
    text = blob.decode('utf-16le')
    packed = bytes(ord(c) if ord(c) < 256 else c.encode('cp1252')[0] for c in text)
    if len(packed) < 6:
        raise ValueError('truncated memo')
    size, = struct.unpack_from('<I', packed)
    if size != MAP_SIZE:
        raise ValueError(f'unexpected map size {size}')
    dec = zlib.decompressobj()
    result = dec.decompress(packed[4:], size + 1)
    if not dec.eof or dec.unused_data or dec.unconsumed_tail or len(result) != size:
        raise ValueError('incomplete, oversized, or trailing compressed map data')
    return result


def parse_map(map_id, data):
    if len(data) != MAP_SIZE:
        raise ValueError(f'map length {len(data)} != {MAP_SIZE}')
    def u16(offset):
        return struct.unpack_from('>H', data, offset)[0]
    def location(offset):
        return {'map': u16(offset), 'x': data[offset+2], 'y': data[offset+3]}
    tiles = []
    for y in range(12):
        for x in range(12):
            o = 85 + y * 216 + x * 18
            tile = dict(zip(LAYERS, struct.unpack_from('>6H', data, o)))
            tile.update(x=x, y=y, att=data[o+12], attData=list(data[o+13:o+17]), att2=data[o+17])
            tiles.append(tile)
    return {
        'id': map_id, 'name': data[:30].decode('cp1252', errors='replace').rstrip(' \0'),
        'version': struct.unpack_from('>I', data, 30)[0], 'npc': u16(34), 'midi': data[36],
        'exits': dict(zip(('up', 'down', 'left', 'right'), (u16(o) for o in (37,39,41,43)))),
        'boot': location(45), 'death': location(49), 'flags': data[53], 'flags2': data[54],
        'monsterSpawns': [{'monster': u16(55+3*i), 'rate': data[57+3*i]} for i in range(10)],
        'width': 12, 'height': 12, 'tiles': tiles,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('raw', type=Path, help='directory with manifest.json and map_NNNN.memo')
    parser.add_argument('output', type=Path, help='original-format maps (data/source/game/maps; tools/stitch_world.mjs builds data/game/maps)')
    parser.add_argument('binaries', type=Path, nargs='?', help='decoded map bytes for round-trip checks (data/source/decoded-maps)')
    args = parser.parse_args()
    manifest = json.loads((args.raw/'manifest.json').read_text())
    entries = manifest['maps']
    ids = [e['id'] for e in entries]
    if len(ids) != len(set(ids)) or len(ids) != manifest['count']:
        raise ValueError('manifest count/ID mismatch')
    maps = []
    # Decode the entire dataset before writing anything: never publish partial success.
    for entry in entries:
        blob = (args.raw / entry['file']).read_bytes()
        if len(blob) != entry['bytes']:
            raise ValueError(f'memo length mismatch for map {entry["id"]}')
        data = decode_memo(blob)
        item = parse_map(entry['id'], data)
        item['sha256'] = hashlib.sha256(data).hexdigest()
        maps.append((item, data))
    args.output.mkdir(parents=True, exist_ok=True)
    binaries = args.binaries or args.output
    binaries.mkdir(parents=True, exist_ok=True)
    index = []
    for item, data in sorted(maps, key=lambda pair: pair[0]['id']):
        stem = f'map_{item["id"]:04d}'
        (binaries / (stem+'.bin')).write_bytes(data)
        (args.output / (stem+'.json')).write_text(json.dumps(item, separators=(',', ':'))+'\n')
        index.append({k: item[k] for k in ('id','name','exits','sha256')})
    (args.output/'index.json').write_text(json.dumps(index, indent=2)+'\n')
    print(json.dumps({'decoded': len(index), 'bytes_per_map': MAP_SIZE, 'min_id': min(ids), 'max_id': max(ids), 'output': str(args.output)}, indent=2))

if __name__ == '__main__':
    main()
