#!/usr/bin/env python3
"""Build the high-resolution (4x) interface art in assets/hd/ from the originals.

1. Upscale each original with Real-ESRGAN (realesr-animevideov3, x4), which keeps
   the original shapes while sharpening edges. Uses the realesrgan-ncnn-vulkan
   release (github.com/xinntao/Real-ESRGAN, v0.2.5.0), which is not in the repo.
2. Touch up by low-frequency back-projection: shrinking the HD image back to the
   original size must give the original's colours and tones. Each pass box-
   downsamples the HD image, measures the error against the original, blurs that
   error slightly (sigma 0.7 px) and adds it back, upsampled. Correcting only tone
   restores the original colours, lights and texture without bringing back the
   original's stair-stepped diagonals (full per-pixel correction would).
3. Write WebP at quality 90 (the 4x interface is ~120 KB instead of 2.8 MB
   lossless; mean difference under one colour level).

Usage: tools/hd_interface.py --realesrgan PATH/realesrgan-ncnn-vulkan
       tools/hd_interface.py --upscaled DIR   (DIR already holds <name>-realesr-animevideov3.png)
Needs numpy and Pillow.
"""
import argparse
import subprocess
import tempfile
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ['interface', 'inventory', 'stats', 'InterfaceLights', 'menu']
MODEL = 'realesr-animevideov3'
SCALE = 4

def downsample(hr):
    h, w, c = hr.shape
    return hr.reshape(h // SCALE, SCALE, w // SCALE, SCALE, c).mean(axis=(1, 3))

def upsample(lr, size):
    return np.stack([np.asarray(Image.fromarray(lr[..., i].astype(np.float32), 'F').resize(size, Image.BICUBIC)) for i in range(lr.shape[2])], axis=-1)

def blur(a, sigma):
    r = int(np.ceil(3 * sigma))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    p = np.pad(a, ((r, r), (0, 0), (0, 0)), mode='edge')
    a = sum(k[i] * p[i:i + a.shape[0]] for i in range(2 * r + 1))
    p = np.pad(a, ((0, 0), (r, r), (0, 0)), mode='edge')
    return sum(k[i] * p[:, i:i + a.shape[1]] for i in range(2 * r + 1))

def back_project(original, hr, passes=8, sigma=0.7):
    target = original.astype(np.float64)
    hr = hr.astype(np.float64)
    size = (hr.shape[1], hr.shape[0])
    for _ in range(passes):
        hr = np.clip(hr + upsample(blur(target - downsample(hr), sigma), size), 0, 255)
    return hr

def error(original, hr):
    """Mean tone error: both images blurred, so it measures colour, not edges."""
    return float(np.abs(blur(downsample(hr.astype(np.float64)), 1.5) - blur(original.astype(np.float64), 1.5)).mean())

def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--realesrgan', type=Path, help='realesrgan-ncnn-vulkan binary (its models/ folder beside it)')
    source.add_argument('--upscaled', type=Path, help='folder of existing <name>-%s.png upscales' % MODEL)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as scratch:
        upscaled = args.upscaled or Path(scratch)
        if args.realesrgan:
            for name in ASSETS:
                rgb = upscaled / f'{name}.png'
                Image.open(ROOT / f'assets/{name}_rsc.png').convert('RGB').save(rgb)
                binary = args.realesrgan.resolve()
                subprocess.run([str(binary), '-i', str(rgb), '-o', str(upscaled / f'{name}-{MODEL}.png'), '-n', MODEL, '-s', str(SCALE)],
                               cwd=binary.parent, check=True, capture_output=True)
        build(upscaled)

def build(upscaled):
    out = ROOT / 'assets/hd'
    out.mkdir(exist_ok=True)
    for name in ASSETS:
        original = np.asarray(Image.open(ROOT / f'assets/{name}_rsc.png').convert('RGB'))
        ai = np.asarray(Image.open(upscaled / f'{name}-{MODEL}.png').convert('RGB'))
        assert ai.shape[:2] == (original.shape[0] * SCALE, original.shape[1] * SCALE), name
        before = error(original, ai)
        hd = back_project(original, ai)
        image = Image.fromarray(np.round(hd).astype(np.uint8), 'RGB')
        target = out / f'{name}@4x.webp'
        image.save(target, quality=90, method=6)
        print(f'{name}: {original.shape[1]}x{original.shape[0]} -> {image.width}x{image.height}, '
              f'tone error {before:.3f} -> {error(original, np.asarray(image)):.3f}, {target.stat().st_size // 1024} KB')

if __name__ == '__main__':
    main()
