"""Edits the final video in one ffmpeg run (one encode at the end).

Title card (Fraunces) → 13 screen clips, each trimmed to lead + voiceover + gap, 0.4 s crossfades → end card.
Lower-third captions (Inter) from the script's third column; burned-in captions from Polly word timings;
voice loudness normalized to -14 LUFS (two-pass loudnorm). libx264 veryfast crf 20, AAC 192 kbps, +faststart.
Writes video/winter-safe-final.mp4 and video/captions.srt.
"""
import json
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW, VO, FONTS = ROOT / "raw", ROOT / "vo", ROOT / "fonts"
BUILD = ROOT / "build"; BUILD.mkdir(exist_ok=True)
XF = 0.4                 # crossfade
LEAD = XF + 0.1          # voice starts once the clip is fully in
TITLE, END = 0.0, 5.0     # no title card: the cold open comes first
TARGET = 171.0           # aim for about 2:51
LIVE = "main.d2dgfvrljuexjl.amplifyapp.com/?demo=1"
REPO = "github.com/Rohith-vijay/Winter-Safe"
# where the action of each raw clip starts (s): aligns clicks and drags with the words
START = {"04": 3.0, "05": 6.45, "07": 0.5, "12": 2.5}   # keyed by raw clip; others start at 0.3

lines = json.loads((ROOT / "script.json").read_text(encoding="utf-8"))["lines"]
dur = json.loads((VO / "durations.json").read_text())
ids = [l["id"] for l in lines]
RAWOF = {l["id"]: l.get("raw", l["id"]) for l in lines}
voice = sum(dur[i] for i in ids)
gap = (TARGET - TITLE - END - voice - len(ids) * LEAD + (len(ids) + (1 if TITLE else 0)) * XF) / len(ids)
gap = max(0.6, min(2.45, gap))
L = {i: round(LEAD + dur[i] + gap, 3) for i in ids}


def esc(s: str) -> str:
    """drawtext text escaping"""
    return s.replace("\\", "\\\\").replace(":", "\\:").replace("'", "\u2019").replace("%", "\\%").replace(",", "\\,")


def fontfile(name: str) -> str:
    return (FONTS / name).as_posix().replace(":", "\\:")


def srt_time(t: float) -> str:
    ms = int(round(t * 1000)); h, ms = divmod(ms, 3600000); m, ms = divmod(ms, 60000); s, ms = divmod(ms, 1000)
    return f"{h:02}:{m:02}:{s:02},{ms:03}"


def chunks(text: str, width: int = 44):
    """Caption cues of at most two lines of about `width` characters, broken at sentence or comma ends."""
    parts = re.split(r"(?<=[.:;?!])\s+|(?<=,)\s+(?=\S{3,})", text)
    out, cur = [], ""
    for p in parts:
        if len(cur) + len(p) + 1 <= 2 * width:
            cur = (cur + " " + p).strip()
        else:
            if cur: out.append(cur)
            while len(p) > 2 * width:                      # very long clause: split on words
                cut = p.rfind(" ", 0, 2 * width); out.append(p[:cut]); p = p[cut + 1:]
            cur = p
    if cur: out.append(cur)

    def two(c):
        if len(c) <= width: return c
        mid = c.rfind(" ", 0, len(c) // 2 + 6)
        return c[:mid] + "\n" + c[mid + 1:]
    return [two(c) for c in out]


# ---- timeline -----------------------------------------------------------------------------------------
starts, t = {}, (TITLE - XF if TITLE else 0.0)
for i in ids:
    starts[i] = t; t += L[i] - XF
end_start = t; total = round(end_start + END, 3)

# ---- captions.srt from Polly word marks -----------------------------------------------------------------
cues = []
for l in lines:
    i = l["id"]; t0 = starts[i] + LEAD
    marks = [json.loads(x) for x in (VO / f"{i}.marks.json").read_text(encoding="utf-8").splitlines() if x.strip()]
    words = [m["time"] / 1000 for m in marks if m.get("type") == "word"] or [0.0]
    cs = chunks(l["text"]); nwords = [len(c.split()) for c in cs]; total_w = sum(nwords); acc = 0
    for k, c in enumerate(cs):
        a = words[min(len(words) - 1, round(acc / total_w * len(words)))]
        acc += nwords[k]
        b = words[min(len(words) - 1, round(acc / total_w * len(words)))] if k < len(cs) - 1 else dur[i]
        cues.append((t0 + a, t0 + max(b - 0.05, a + 0.8), c))
srt = "\n".join(f"{n}\n{srt_time(a)} --> {srt_time(b)}\n{c}\n" for n, (a, b, c) in enumerate(cues, 1))
(ROOT / "captions.srt").write_text(srt, encoding="utf-8")

# ---- filter graph ---------------------------------------------------------------------------------------
inputs, f = [], []
bg = BUILD / "title-bg.png"
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", "1", "-i", str(RAW / "n02.mp4"), "-frames:v", "1",
                "-vf", "gblur=sigma=34,eq=brightness=-0.16", str(bg)], check=True)
inputs += ["-loop", "1", "-t", str(max(TITLE, 0.1)), "-i", str(bg)]                     # 0 title bg
inputs += ["-loop", "1", "-t", str(END), "-i", str(bg)]                       # 1 end bg
for i in ids:
    inputs += ["-i", str(RAW / f"{RAWOF[i]}.mp4")]
for i in ids:
    inputs += ["-i", str(VO / f"{i}.mp3")]
nv = 2; na = 2 + len(ids)
FR, FI, FB = fontfile("Fraunces-Bold.ttf"), fontfile("Inter-Medium.ttf"), fontfile("Inter-Bold.ttf")
fade = lambda a, b: f"alpha='if(lt(t,{a}+0.5),(t-{a})/0.5,if(gt(t,{b}-0.5),({b}-t)/0.5,1))'"

if TITLE: f.append(f"[0:v]fps=30,format=yuv420p,setsar=1,"
         f"drawtext=fontfile='{FR}':text='Winter Safe':fontsize=132:fontcolor=white:x=(w-tw)/2:y=(h/2)-150:{fade(0.15, TITLE)},"
                    f"drawtext=fontfile='{FI}':text='{esc('When to travel in fog, ice and snow')}':fontsize=44:fontcolor=white@0.92:x=(w-tw)/2:y=(h/2)+20:{fade(0.45, TITLE)}[v_title]")
f.append(f"[1:v]fps=30,format=yuv420p,setsar=1,"
         f"drawtext=fontfile='{FR}':text='Winter Safe':fontsize=120:fontcolor=white:x=(w-tw)/2:y=300,"
         f"drawtext=fontfile='{FI}':text='{esc('When to travel through fog, black ice and snow.')}':fontsize=44:fontcolor=white@0.92:x=(w-tw)/2:y=460,"
         f"drawtext=fontfile='{FB}':text='{esc('Live demo  ' + LIVE)}':fontsize=38:fontcolor=0x7dd3fc:x=(w-tw)/2:y=600,"
         f"drawtext=fontfile='{FB}':text='{esc('Code  ' + REPO)}':fontsize=38:fontcolor=white:x=(w-tw)/2:y=664,"
         f"drawtext=fontfile='{FR}':text='Built on AWS':fontsize=48:fontcolor=0xffb547:x=(w-tw)/2:y=800[v_end]")
for k, i in enumerate(ids):
    f.append(f"[{nv + k}:v]trim=start={START.get(RAWOF[i], 0.3)},setpts=PTS-STARTPTS,fps=30,scale=1920:1080,setsar=1,format=yuv420p,"
             f"tpad=stop_mode=clone:stop_duration={L[i]},trim=duration={L[i]},setpts=PTS-STARTPTS[v{i}]")
chain = (["v_title"] if TITLE else []) + [f"v{i}" for i in ids] + ["v_end"]
lens = ([TITLE] if TITLE else []) + [L[i] for i in ids] + [END]
cur, acc = chain[0], lens[0]
for k in range(1, len(chain)):
    out = f"x{k}"
    f.append(f"[{cur}][{chain[k]}]xfade=transition=fade:duration={XF}:offset={acc - XF:.3f}[{out}]")
    acc += lens[k] - XF; cur = out
# lower thirds
lt = cur
for n, l in enumerate(lines):
    if not l["lower"]: continue
    a, b = starts[l["id"]] + 0.9, starts[l["id"]] + L[l["id"]] - 0.7
    out = f"lt{n}"
    f.append(f"[{lt}]drawtext=fontfile='{FI}':text='{esc(l['lower'])}':fontsize=34:fontcolor=white:x=72:y=h-250:"
             f"box=1:boxcolor=0x0b1220@0.68:boxborderw=20:enable='between(t,{a:.2f},{b:.2f})':{fade(round(a, 2), round(b, 2))}[{out}]")
    lt = out
srt_path = (ROOT / "captions.srt").as_posix().replace(":", "\\:")
fonts_dir = FONTS.as_posix().replace(":", "\\:")
f.append(f"[{lt}]subtitles=filename='{srt_path}':fontsdir='{fonts_dir}':force_style='FontName=Inter,FontSize=15,"
         f"PrimaryColour=&H00FFFFFF,OutlineColour=&H00101010,BorderStyle=1,Outline=1.6,Shadow=0,MarginV=26,Alignment=2,WrapStyle=2'[vout]")
# voice track
for k, i in enumerate(ids):
    ms = int(round((starts[i] + LEAD) * 1000))
    f.append(f"[{na + k}:a]aresample=44100,adelay={ms}|{ms},apad[a{i}]")
f.append("".join(f"[a{i}]" for i in ids) + f"amix=inputs={len(ids)}:normalize=0:duration=longest,atrim=duration={total}[amix]")


def run(audio_filter: str, out: Path, extra):
    graph = ";".join(f + [f"[amix]{audio_filter}[aout]"])
    (BUILD / "graph.txt").write_text(graph, encoding="utf-8")
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-stats", *inputs, "-/filter_complex", str(BUILD / "graph.txt"),
           "-map", "[vout]", "-map", "[aout]", "-t", str(total), *extra, str(out)]
    return subprocess.run(cmd, capture_output=True, text=True)


# pass 1: measure loudness (audio only)
p1 = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", *[x for x in inputs], "-filter_complex",
                     ";".join([x for x in f if ":a]" in x or x.startswith("[a")]) + ";[amix]loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json[aout]",
                     "-map", "[aout]", "-f", "null", "-"], capture_output=True, text=True)
m = json.loads(p1.stderr[p1.stderr.rfind("{"):p1.stderr.rfind("}") + 1])
ln = (f"loudnorm=I=-14:TP=-1.5:LRA=11:measured_I={m['input_i']}:measured_TP={m['input_tp']}:measured_LRA={m['input_lra']}:"
      f"measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true,aresample=44100")
final = ROOT / "winter-safe-final.mp4"
r = run(ln, final, ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-r", "30",
                    "-c:a", "aac", "-b:a", "192k", "-ar", "44100", "-ac", "2", "-movflags", "+faststart"])
if r.returncode:
    print(r.stderr[-3000:]); raise SystemExit(1)
print(json.dumps({"voice_s": round(voice, 1), "gap_s": round(gap, 2), "total_s": total, "clips": L, "starts": {k: round(v, 2) for k, v in starts.items()}}, indent=1))
