"""Voiceover v3: Polly generative Arjun (en-IN, male). One synthesis per sentence, joined with 300 ms of
silence, so every sentence's start and end are known exactly (the generative engine has no word marks).
Writes vo3/<id>.wav (44.1 kHz mono) and vo3/timing.json {id: {dur, sents: [[start, end, text], ...]}}.
Usage: AWS_PROFILE=winter-safe python tools/vo3.py [ids...]"""
import json, os, re, subprocess, sys, wave

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'vo3'); os.makedirs(OUT, exist_ok=True)
GAP = 0.30
# How Polly should say a few things (the captions keep the written form).
SAY = [(r'\b112\b', 'one one two'), (r'\b108\b', 'one oh eight'), (r'14,617', 'fourteen thousand, six hundred and seventeen'),
       (r'\b2023\b', 'twenty twenty-three'), (r'\bSNS\b', 'S N S'), (r'\bAWS\b', 'A W S'), (r'\bAPI\b', 'A P I'),
       (r'hour-by-hour', 'hour by hour'), (r'two-wheeler', 'two wheeler'), (r'back-testing', 'back testing')]

def spoken(t):
    for a, b in SAY: t = re.sub(a, b, t)
    return t

def synth(text, path):
    ssml = '<speak>' + spoken(text).replace('&', 'and') + '</speak>'
    subprocess.run(['aws', 'polly', 'synthesize-speech', '--region', 'us-east-1', '--engine', 'generative', '--voice-id', 'Arjun',
                    '--output-format', 'mp3', '--sample-rate', '24000', '--text-type', 'ssml', '--text', ssml, path + '.mp3'],
                   check=True, capture_output=True, shell=False)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', path + '.mp3',
                    '-af', 'silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse,aresample=44100',
                    '-ar', '44100', '-ac', '1', path + '.wav'], check=True)
    os.remove(path + '.mp3')
    with wave.open(path + '.wav') as w: return w.getnframes() / w.getframerate()

script = json.load(open(os.path.join(ROOT, 'script3.json'), encoding='utf-8'))
only = sys.argv[1:]
tpath = os.path.join(OUT, 'timing.json')
timing = json.load(open(tpath)) if os.path.exists(tpath) else {}
for line in script['lines']:
    lid = line['id']
    if only and lid not in only: continue
    parts, sents, t = [], [], 0.0
    for k, s in enumerate(line['text']):
        p = os.path.join(OUT, f'{lid}_{k}')
        d = synth(s, p)
        sents.append([round(t, 3), round(t + d, 3), s]); parts.append(p + '.wav'); t += d + GAP
    # join with 300 ms gaps
    lst = os.path.join(OUT, lid + '.txt')
    sil = os.path.join(OUT, 'gap.wav')
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', f'anullsrc=r=44100:cl=mono', '-t', str(GAP), sil], check=True)
    with open(lst, 'w') as f:
        for i, p in enumerate(parts):
            f.write(f"file '{p.replace(os.sep, '/')}'\n")
            if i < len(parts) - 1: f.write(f"file '{sil.replace(os.sep, '/')}'\n")
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'pcm_s16le', os.path.join(OUT, lid + '.wav')], check=True)
    with wave.open(os.path.join(OUT, lid + '.wav')) as w: dur = w.getnframes() / w.getframerate()
    timing[lid] = {'dur': round(dur, 3), 'sents': sents}
    print(lid, round(dur, 2), 's')
json.dump(timing, open(tpath, 'w'), indent=1)
print('total voice', round(sum(v['dur'] for v in timing.values()), 1), 's')
