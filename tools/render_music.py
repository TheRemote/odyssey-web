#!/usr/bin/env python3
"""Render the original map music (DirectXClient/mus<N>.mid) to MP3 for the web client.

The original client played these MIDI files through FMOD, i.e. Windows' default
General MIDI (Roland GS-derived) wavetable set. Browsers cannot play MIDI, so each
file is rendered once with FluidSynth (libfluidsynth via ctypes) and a GM soundfont,
then encoded with ffmpeg.

Usage: python3 tools/render_music.py [SOUNDFONT.sf2|gm.dls] [--ffmpeg PATH]
Writes assets/music/mus<N>.mp3 next to the original .mid files.
"""
import ctypes, ctypes.util, os, subprocess, sys, tempfile, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
MUSIC = ROOT / 'assets' / 'music'
args = [a for a in sys.argv[1:] if not a.startswith('--')]
# Default: Windows' own General MIDI bank (C:\Windows\System32\drivers\gm.dls, copied
# from a licensed Windows install), which is exactly what the original client played
# through. FluidSynth reads DLS via libinstpatch. Don't redistribute the bank or renders.
soundfont = args[0] if args else '/home/james/Downloads/gm.dls'
ffmpeg = sys.argv[sys.argv.index('--ffmpeg') + 1] if '--ffmpeg' in sys.argv else '/home/james/.hermes/tools/ffmpeg-9.0.1-linux-x64/bin/ffmpeg'

lib = ctypes.CDLL(ctypes.util.find_library('fluidsynth') or 'libfluidsynth.so.3')
P = ctypes.c_void_p
for name, res, argt in [
    ('new_fluid_settings', P, []), ('delete_fluid_settings', None, [P]),
    ('fluid_settings_setstr', ctypes.c_int, [P, ctypes.c_char_p, ctypes.c_char_p]),
    ('fluid_settings_setnum', ctypes.c_int, [P, ctypes.c_char_p, ctypes.c_double]),
    ('fluid_settings_setint', ctypes.c_int, [P, ctypes.c_char_p, ctypes.c_int]),
    ('new_fluid_synth', P, [P]), ('delete_fluid_synth', None, [P]),
    ('fluid_synth_sfload', ctypes.c_int, [P, ctypes.c_char_p, ctypes.c_int]),
    ('new_fluid_player', P, [P]), ('delete_fluid_player', None, [P]),
    ('fluid_player_add', ctypes.c_int, [P, ctypes.c_char_p]),
    ('fluid_player_play', ctypes.c_int, [P]), ('fluid_player_get_status', ctypes.c_int, [P]),
    ('new_fluid_file_renderer', P, [P]), ('delete_fluid_file_renderer', None, [P]),
    ('fluid_file_renderer_process_block', ctypes.c_int, [P]),
    ('new_fluid_mod', P, []), ('delete_fluid_mod', None, [P]),
    ('fluid_mod_set_source1', None, [P, ctypes.c_int, ctypes.c_int]), ('fluid_mod_set_source2', None, [P, ctypes.c_int, ctypes.c_int]),
    ('fluid_mod_set_dest', None, [P, ctypes.c_int]), ('fluid_mod_set_amount', None, [P, ctypes.c_double]),
    ('fluid_synth_remove_default_mod', ctypes.c_int, [P, P]),
    ('fluid_synth_set_interp_method', ctypes.c_int, [P, ctypes.c_int, ctypes.c_int]),
]:
    fn = getattr(lib, name); fn.restype = res; fn.argtypes = argt

PLAYING = 1
TAIL_BLOCKS = int(44100 * 2 / 64)  # two seconds of release after the last event

def render(mid: pathlib.Path, wav: str):
    s = lib.new_fluid_settings()
    lib.fluid_settings_setstr(s, b'audio.file.name', wav.encode())
    lib.fluid_settings_setstr(s, b'audio.file.type', b'wav')
    lib.fluid_settings_setstr(s, b'player.timing-source', b'sample')
    lib.fluid_settings_setint(s, b'synth.lock-memory', 0)
    lib.fluid_settings_setnum(s, b'synth.sample-rate', 44100.0)
    lib.fluid_settings_setnum(s, b'synth.gain', 0.4)
    # Behave like Microsoft's DLS Level 1 software synth rather than an SF2 player.
    lib.fluid_settings_setint(s, b'synth.chorus.active', 0)          # no chorus unit
    lib.fluid_settings_setint(s, b'synth.reverb.active', 1)          # a light, fixed room
    lib.fluid_settings_setnum(s, b'synth.reverb.room-size', 0.3)
    lib.fluid_settings_setnum(s, b'synth.reverb.damp', 0.4)
    lib.fluid_settings_setnum(s, b'synth.reverb.width', 0.5)
    lib.fluid_settings_setnum(s, b'synth.reverb.level', 0.5)
    synth = lib.new_fluid_synth(s)
    # DLS1 has no filter: drop SF2's default velocity -> filter cutoff modulator
    # (source velocity, linear negative unipolar; switch on velocity; dest FILTERFC).
    mod = lib.new_fluid_mod()
    lib.fluid_mod_set_source1(mod, 2, 1); lib.fluid_mod_set_source2(mod, 2, 12)
    lib.fluid_mod_set_dest(mod, 8); lib.fluid_mod_set_amount(mod, -2400)
    if lib.fluid_synth_remove_default_mod(synth, mod) != 0: print('warning: velocity filter modulator not removed', file=sys.stderr)
    lib.delete_fluid_mod(mod)
    lib.fluid_synth_set_interp_method(synth, -1, 1)                   # linear interpolation
    if lib.fluid_synth_sfload(synth, soundfont.encode(), 1) < 0:
        sys.exit(f'Could not load soundfont {soundfont}')
    player = lib.new_fluid_player(synth)
    lib.fluid_player_add(player, str(mid).encode())
    lib.fluid_player_play(player)
    renderer = lib.new_fluid_file_renderer(synth)
    while lib.fluid_player_get_status(player) == PLAYING:
        if lib.fluid_file_renderer_process_block(renderer) != 0: break
    for _ in range(TAIL_BLOCKS): lib.fluid_file_renderer_process_block(renderer)
    lib.delete_fluid_file_renderer(renderer); lib.delete_fluid_player(player)
    lib.delete_fluid_synth(synth); lib.delete_fluid_settings(s)

for mid in sorted(MUSIC.glob('mus*.mid'), key=lambda p: int(p.stem[3:])):
    out = MUSIC / f'{mid.stem}.mp3'
    with tempfile.TemporaryDirectory() as tmp:
        wav = os.path.join(tmp, 'out.wav')
        render(mid, wav)
        subprocess.run([ffmpeg, '-loglevel', 'error', '-y', '-i', wav, '-af', 'silenceremove=stop_periods=1:stop_duration=1.5:stop_threshold=-70dB',
                        '-codec:a', 'libmp3lame', '-b:a', '128k', str(out)], check=True)
    dur = subprocess.run([os.path.join(os.path.dirname(ffmpeg), 'ffprobe'), '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(out)], capture_output=True, text=True).stdout.strip()
    print(f'{out.name}: {float(dur):.1f}s, {out.stat().st_size // 1024} KB')
