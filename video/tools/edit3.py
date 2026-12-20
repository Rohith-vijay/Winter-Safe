"""Edit v3: raw3/<id>.mp4 + vo3/<id>.wav -> winter-safe-final.mp4 (1920x1080, 30 fps, H.264 + AAC, -14 LUFS, TP -1 dB),
burned-in captions in a fixed band, lower thirds top left, 0.3 s crossfades, eased punch-ins. Also writes captions.srt.
Encoded once. Usage: python tools/edit3.py"""
import json, os, re, subprocess, textwrap

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
R = lambda *p: os.path.join(ROOT, *p)
S = json.load(open(R('script3.json'), encoding='utf-8'))['lines']
T = json.load(open(R('vo3', 'timing.json')))
LEAD, XF = 1.0, 0.3
PRE = {'s01': 0.25}                    # voice starts PRE s into the scene (default 0.5)
POST = {'s13': 6.0, 's05': 1.2}        # after the voice (default 0.6); the end card holds 5 s and more
# Punch-ins: (scene time, zoom, centre x, centre y) keyframes, eased between consecutive points.
# Scene time = raw time - (LEAD - PRE).
Z = {
    's01': [(0, 1.0, .5, .45), (9.0, 1.12, .55, .42)],
    's03': [(0, 1.0, .5, .42), (0.7, 1.9, .2, .42), (1.7, 1.9, .2, .42), (2.3, 1.9, .5, .42), (2.8, 1.9, .5, .42), (3.4, 1.9, .8, .42),
            (4.6, 1.9, .8, .42), (5.4, 1.3, .5, .42)],
    's04': [(0, 1.0, .5, .5), (0.7, 1.6, .34, .46), (7.2, 1.6, .34, .46), (8.0, 1.9, .79, .45)],
    's05': [(0, 1.0, .45, .45), (0.7, 1.45, .43, .45), (5.5, 1.45, .43, .45), (6.3, 1.8, .79, .62), (10.9, 1.8, .79, .62), (11.6, 1.6, .72, .8)],
    's06': [(0, 1.0, .6, .6), (0.7, 1.8, .79, .76), (4.9, 1.8, .79, .76), (5.7, 1.5, .4, .45)],
    's07': [(0, 1.0, .5, .45), (12.0, 1.12, .5, .42)],
    's08': [(0, 1.0, .6, .5), (0.8, 1.6, .78, .4)],
    's09': [(0, 1.0, .45, .45), (0.7, 1.45, .42, .5)],
    's10': [(0, 1.0, .6, .5), (0.7, 1.9, .79, .5), (6.0, 1.9, .79, .5), (6.8, 1.5, .5, .36)],
}
# Scene-time ranges where the captions go to the top band (the content being shown is at the bottom).
TOP = {'s05': [(10.8, 99)], 's06': [(0.5, 5.6)]}

ids = [l['id'] for l in S]
pre = {i: PRE.get(i, 0.5) for i in ids}
L = {i: pre[i] + T[i]['dur'] + POST.get(i, 0.6) for i in ids}
off, t = {}, 0.0
for i in ids:
    off[i] = t; t += L[i] - XF
TOTAL = round(t + XF, 3)
print('total', TOTAL)

def eased(keys, k):
    """ffmpeg expression for component k (1 zoom, 2 cx, 3 cy) of the keyframes, smoothstep between points."""
    if len(keys) == 1: return f'{keys[0][k]}'
    e = f'{keys[-1][k]}'
    for a, b in reversed(list(zip(keys, keys[1:]))):
        u = f'clip((t-{a[0]})/{max(0.01, b[0] - a[0])},0,1)'
        e = f'if(lt(t,{b[0]}),{a[k]}+({b[k]}-{a[k]})*({u})*({u})*(3-2*({u})),{e})'
    return f'if(lt(t,{keys[0][0]}),{keys[0][k]},{e})'

def punch(i):
    keys = Z.get(i)
    if not keys: return ''
    # zoompan with d=1 works frame by frame on video; its clock is 'it' (input time). Fixed 1920x1080 output.
    z, cx, cy = (eased(keys, k).replace('t-', 'it-').replace('lt(t,', 'lt(it,') for k in (1, 2, 3))
    return (f",zoompan=z='{z}':x='clip(({cx})*iw-iw/zoom/2,0,iw-iw/zoom)':y='clip(({cy})*ih-ih/zoom/2,0,ih-ih/zoom)'"
            f":d=1:s=1920x1080:fps=30")

# ---- captions: each sentence split into cues of at most 2 lines x 42 characters, timed by characters
def cues():
    out = []
    for l in S:
        i = l['id']
        for (a, b, text) in T[i]['sents']:
            lines = textwrap.wrap(text, 42)
            groups = [lines[k:k + 2] for k in range(0, len(lines), 2)]
            n = sum(len(' '.join(g)) for g in groups)
            st = off[i] + pre[i] + a
            span = b - a
            for g in groups:
                d = span * len(' '.join(g)) / n
                top = any(x <= st - off[i] < y for x, y in TOP.get(i, []))
                out.append((st, st + d, g, top)); st += d
    # no gaps under 0.25 s flicker: extend each cue to the next if close
    for k in range(len(out) - 1):
        if 0 < out[k + 1][0] - out[k][1] < 0.45: out[k] = (out[k][0], out[k + 1][0], out[k][2], out[k][3])
    return out

def ts(x, srt=False):
    h, m, s = int(x // 3600), int(x % 3600 // 60), x % 60
    return f'{h:02d}:{m:02d}:{s:06.3f}'.replace('.', ',') if srt else f'{h}:{m:02d}:{s:05.2f}'

C = cues()
with open(R('captions.srt'), 'w', encoding='utf-8') as f:
    for k, (a, b, g, _) in enumerate(C, 1):
        f.write(f'{k}\n{ts(a, True)} --> {ts(b, True)}\n' + '\n'.join(g) + '\n\n')

ass = ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1920', 'PlayResY: 1080', 'WrapStyle: 2', '',
       '[V4+ Styles]',
       'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
       'Style: Cap,Inter,40,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,2,80,80,14,1',
       'Style: Lower,Inter,28,&H00FFFFFF,&H00FFFFFF,&H40101A2E,&H40101A2E,-1,0,0,0,100,100,0,0,3,12,0,7,40,40,40,1',
       '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text']
bands_bot, bands_top = [], []
for a, b, g, top in C:
    txt = r'\N'.join(x.replace('{', '(').replace('}', ')') for x in g)
    if top: ass.append(f'Dialogue: 1,{ts(a)},{ts(b)},Cap,,0,0,0,,{{\\an8\\pos(960,{14 + (60 if len(g) == 1 else 22)})}}{txt}'); bands_top.append((a, b))
    else: ass.append(f'Dialogue: 1,{ts(a)},{ts(b)},Cap,,0,0,0,,{{\\an2\\pos(960,{1080 - (38 if len(g) == 1 else 14)})}}{txt}'); bands_bot.append((a, b))
for l in S:
    if l.get('lower'):
        a = off[l['id']] + pre[l['id']] + l.get('lower_at', 0.2)
        ass.append(f"Dialogue: 2,{ts(a)},{ts(a + 3.0)},Lower,,0,0,0,,{{\\fad(300,300)}}{l['lower']}")
open(R('build', 'captions3.ass'), 'w', encoding='utf-8').write('\n'.join(ass) + '\n')

def merge(r):
    out = []
    for a, b in sorted(r):
        if out and a - out[-1][1] < 0.6: out[-1] = (out[-1][0], max(out[-1][1], b))
        else: out.append((a, b))
    return '+'.join(f'between(t,{a:.2f},{b:.2f})' for a, b in out) or '0'

# ---- filtergraph
inp, fg = [], []
for n, i in enumerate(ids):
    start = LEAD - pre[i]
    inp += ['-ss', f'{start:.3f}', '-t', f'{L[i] + 0.05:.3f}', '-i', R('raw3', i + '.mp4')]
    fg.append(f'[{n}:v]fps=30,setpts=PTS-STARTPTS,format=yuv420p{punch(i)},setsar=1,trim=duration={L[i]:.3f}[v{n}]')
cur = 'v0'
for n in range(1, len(ids)):
    o = off[ids[n]]
    fg.append(f'[{cur}][v{n}]xfade=transition=fade:duration={XF}:offset={o:.3f}[x{n}]'); cur = f'x{n}'
fontsdir = R('fonts').replace('\\', '/').replace(':', '\\:')
assp = R('build', 'captions3.ass').replace('\\', '/').replace(':', '\\:')
fg.append(f"[{cur}]drawbox=x=0:y=ih-120:w=iw:h=120:color=black@0.6:t=fill:enable='{merge(bands_bot)}',"
          f"drawbox=x=0:y=0:w=iw:h=120:color=black@0.6:t=fill:enable='{merge(bands_top)}',"
          f"subtitles='{assp}':fontsdir='{fontsdir}',trim=duration={TOTAL},format=yuv420p[vout]")
# audio: each line's voice at its scene offset + PRE
na = len(ids)
for n, i in enumerate(ids):
    inp += ['-i', R('vo3', i + '.wav')]
    d = int(round((off[i] + pre[i]) * 1000))
    fg.append(f'[{na + n}:a]aresample=48000,adelay={d}|{d}[a{n}]')
fg.append(''.join(f'[a{n}]' for n in range(na)) + f'amix=inputs={na}:normalize=0,apad,atrim=duration={TOTAL},'
          'loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000,aformat=channel_layouts=stereo[aout]')
open(R('build', 'edit3.filter'), 'w').write(';\n'.join(fg))
out = R('winter-safe-final.mp4')
cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-stats'] + inp + ['-/filter_complex', R('build', 'edit3.filter'), '-map', '[vout]', '-map', '[aout]',
       '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-r', '30', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
       '-movflags', '+faststart', out]
subprocess.run(cmd, check=True)
json.dump({'total': TOTAL, 'offsets': off, 'lengths': L, 'pre': pre}, open(R('build', 'edit3.json'), 'w'), indent=1)
print('done', out)
