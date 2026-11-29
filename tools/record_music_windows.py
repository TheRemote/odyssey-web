"""Record the map music exactly as Windows plays it (run on Windows).

Plays each assets/music/mus<N>.mid through the default Windows MIDI device (the
"Microsoft GS Wavetable Synth", what you hear when you double-click a .mid file),
records the speaker output digitally with WASAPI loopback (no microphone, no
analogue path), trims the silence and encodes assets/music/mus<N>.mp3.

Recording is real time: all 19 songs take about 75 minutes.

Setup (once):
  1. Install Python 3 for Windows, then:  py -m pip install soundcard numpy
  2. Install ffmpeg for Windows and put ffmpeg.exe on PATH (or pass --ffmpeg C:\\path\\ffmpeg.exe).
  3. Copy the game's assets/music folder (the .mid files) to the VM.
  4. Windows sound settings for the output device: volume 100 %, "Audio enhancements" off,
     spatial sound off, and nothing else playing (system sounds off) while it records.

Usage:
  py tools\\record_music_windows.py [MUSIC_FOLDER] [--only 16] [--ffmpeg PATH] [--bitrate 192k]

Then copy the new mus<N>.mp3 files back into assets/music/ and deploy.
"""
import ctypes, pathlib, subprocess, sys, time, wave

import numpy as np
import soundcard as sc

ROOT = pathlib.Path(__file__).resolve().parent.parent
args = [a for a in sys.argv[1:]]
def option(name, default=None):
    if name in args:
        i = args.index(name); value = args[i + 1]; del args[i:i + 2]; return value
    return default
FFMPEG = option('--ffmpeg', 'ffmpeg')
BITRATE = option('--bitrate', '192k')
ONLY = option('--only')
MUSIC = pathlib.Path(args[0]) if args else ROOT / 'assets' / 'music'

winmm = ctypes.WinDLL('winmm')
def mci(command):
    buffer = ctypes.create_unicode_buffer(256)
    error = winmm.mciSendStringW(command, buffer, 256, None)
    if error:
        message = ctypes.create_unicode_buffer(256); winmm.mciGetErrorStringW(error, message, 256)
        raise RuntimeError(f'MCI "{command}": {message.value}')
    return buffer.value

def song_length_ms(path):
    mci(f'open "{path}" type sequencer alias probe')
    try:
        mci('set probe time format milliseconds'); return int(mci('status probe length'))
    finally:
        mci('close probe')

def record(mid, wav_path):
    speaker = sc.default_speaker()
    loopback = sc.get_microphone(speaker.name, include_loopback=True)
    rate = 48000   # the Windows mixer rate; recording at it avoids resampling
    length = song_length_ms(mid) / 1000
    tail = 3.0     # reverb/release after the last note
    chunks = []
    with loopback.recorder(samplerate=rate, channels=2, blocksize=1024) as rec:
        rec.record(numframes=int(rate * 0.5))   # let the stream settle
        mci(f'open "{mid}" type sequencer alias song')
        try:
            mci('play song')
            started = time.time()
            while time.time() - started < length + tail:
                chunks.append(rec.record(numframes=rate // 10))
        finally:
            mci('stop song'); mci('close song')
    audio = np.concatenate(chunks)
    # Trim leading/trailing silence (below -60 dB), keeping 50 ms of lead-in.
    level = np.abs(audio).max(axis=1)
    loud = np.nonzero(level > 10 ** (-60 / 20))[0]
    if len(loud) == 0:
        raise RuntimeError(f'{mid.name}: recorded silence - is the right output device the default, and unmuted?')
    start = max(0, loud[0] - int(rate * 0.05)); end = min(len(audio), loud[-1] + int(rate * 0.2))
    audio = audio[start:end]
    peak = np.abs(audio).max()
    if peak >= 0.999:
        print(f'  warning: {mid.name} clipped (peak {peak:.3f}); lower the Windows volume a little and record it again')
    pcm = (np.clip(audio, -1, 1) * 32767).astype('<i2')
    with wave.open(str(wav_path), 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(rate); w.writeframes(pcm.tobytes())
    return len(audio) / rate, peak

def main():
    mids = sorted(MUSIC.glob('mus*.mid'), key=lambda p: int(p.stem[3:]))
    if ONLY:
        mids = [m for m in mids if m.stem == f'mus{ONLY}']
    if not mids:
        sys.exit(f'No mus<N>.mid files in {MUSIC}')
    total = sum(song_length_ms(m) for m in mids) / 60000
    print(f'Recording {len(mids)} songs from {MUSIC} (about {total:.0f} minutes, real time).')
    print(f'Output device: {sc.default_speaker().name}')
    for mid in mids:
        wav = mid.with_suffix('.wav'); mp3 = mid.with_suffix('.mp3')
        print(f'{mid.name} ...', flush=True)
        seconds, peak = record(mid, wav)
        # 44.1 kHz stereo MP3 like the current files; ffmpeg's resampler is high quality.
        subprocess.run([FFMPEG, '-y', '-loglevel', 'error', '-i', str(wav), '-ar', '44100',
                        '-codec:a', 'libmp3lame', '-b:a', BITRATE, str(mp3)], check=True)
        wav.unlink()
        print(f'  {mp3.name}: {seconds:.1f} s, peak {peak:.2f}')
    print('Done. Copy the mp3 files into assets/music/ in the game and deploy.')

if __name__ == '__main__':
    main()
