"""Voiceover with Amazon Polly (neural, Kajal, en-IN), one clip per script line, using the deploy profile.

Polly's neural voices give MP3 at 24 kHz at most, so each clip is synthesized at 24 kHz and resampled to
44.1 kHz with ffmpeg. Writes video/vo/NN.mp3 and video/vo/durations.json (seconds, from ffprobe).
Usage: python vo.py [ids...]
"""
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VO = ROOT / "vo"
PROFILE, REGION = "winter-safe", "ap-south-1"


def dur(p: Path) -> float:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)],
                         capture_output=True, text=True, check=True).stdout
    return round(float(out.strip()), 2)


def main(only):
    lines = json.loads((ROOT / "script.json").read_text(encoding="utf-8"))["lines"]
    durations = {}
    for line in lines:
        i = line["id"]
        out = VO / f"{i}.mp3"
        if not only or i in only:
            raw = VO / f"{i}.24k.mp3"
            ssml = f'<speak><prosody rate="96%">{line["ssml"]}</prosody></speak>'
            subprocess.run(["aws", "polly", "synthesize-speech", "--profile", PROFILE, "--region", REGION,
                            "--engine", "neural", "--voice-id", "Kajal", "--language-code", "en-IN",
                            "--text-type", "ssml", "--text", ssml, "--output-format", "mp3", "--sample-rate", "24000",
                            str(raw)], check=True, capture_output=True)
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(raw), "-ar", "44100", "-ac", "1",
                            "-c:a", "libmp3lame", "-b:a", "192k", str(out)], check=True)
            raw.unlink()
            # word timings for the captions (same SSML, so the same timing as the audio)
            marks = VO / f"{i}.marks.json"
            subprocess.run(["aws", "polly", "synthesize-speech", "--profile", PROFILE, "--region", REGION,
                            "--engine", "neural", "--voice-id", "Kajal", "--language-code", "en-IN",
                            "--speech-mark-types", "word", "--text-type", "ssml", "--text", ssml,
                            "--output-format", "json", str(marks)], check=True, capture_output=True)
        durations[i] = dur(out)
        print(i, durations[i], "s")
    (VO / "durations.json").write_text(json.dumps(durations), encoding="utf-8")
    print("total voice", round(sum(durations.values()), 1), "s")


if __name__ == "__main__":
    main(set(sys.argv[1:]))
