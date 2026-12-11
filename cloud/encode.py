"""encode.py <folder of frames> <sound.wav> <out>      → <out>.mp4 (H.264, full quality) and <out>-small.mp4 (AV1, under 30 MiB)

At eight megabits a second H.264 washes the rain and the grain of the leaves away; AV1 keeps them, because it
takes the film grain out, sends it as a description, and puts it back on playing."""
import os, subprocess, sys

FPS = 60
os.environ['SVT_LOG'] = '1'      # the AV1 encoder says what goes wrong, and nothing else
SCALE = 'scale=in_range=full:out_range=tv:out_color_matrix=bt709:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p'
# a near stroke of lightning goes over the top of the scale without this
LIMIT = ['-af', 'aresample=192000,alimiter=limit=0.84:level=false:attack=2:release=60,aresample=48000']
TAG = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv']


def source(d):
    return ['ffmpeg', '-y', '-loglevel', 'error', '-nostats', '-framerate', str(FPS), '-i', f'{d}/%04d.png']


def full(d, sound, out, crf=18):
    subprocess.run([*source(d), '-i', sound, '-vf', SCALE, '-c:v', 'libx264', '-preset', 'slow', '-crf', str(crf), '-profile:v', 'high', '-level', '4.2',
                    '-maxrate', '50M', '-bufsize', '62M', '-x264-params', 'aq-mode=3:aq-strength=0.9:deblock=-1,-1', *TAG,
                    *LIMIT, '-c:a', 'aac', '-b:a', '256k', '-t', '30', '-movflags', '+faststart', out], check=True)


def small(d, sound, out, limit=29.6, preset=6):
    rate = limit * 8.388608 / 30 - 0.2
    for _ in range(4):
        for p in (1, 2):
            video = ['-c:v', 'libsvtav1', '-preset', str(preset), '-b:v', f'{rate:.3f}M', '-svtav1-params', 'tune=0:film-grain=10:film-grain-denoise=1',
                     '-g', '240', '-pass', str(p), '-passlogfile', '/tmp/av1']
            end = ['-an', '-f', 'null', '/dev/null'] if p == 1 else [*LIMIT, '-c:a', 'aac', '-b:a', '192k', '-t', '30', '-movflags', '+faststart', out]
            subprocess.run([*source(d), *([] if p == 1 else ['-i', sound]), '-vf', SCALE, *video, *TAG, *end], check=True)
        mb = os.path.getsize(out) / 1048576
        print(f'asked for {rate:.2f} Mbit/s, got {mb:.1f} MiB', flush=True)
        if mb <= limit:
            return
        rate *= limit / mb * 0.985


if __name__ == '__main__':
    frames, wav, name = sys.argv[1:4]
    small(frames, wav, name + '-small.mp4')
    full(frames, wav, name + '.mp4')
