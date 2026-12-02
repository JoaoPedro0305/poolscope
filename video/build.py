"""
Monta o vídeo de demonstração do PoolScope (1920x1080, 30 fps).

1. Gera a narração de cada cena com edge-tts (voz neural da Microsoft) e as legendas (.srt).
2. Desenha cada quadro a partir das capturas do site em 2x: câmera com zoom/pan em precisão
   de subpixel, destaques (anel + escurecimento do resto) e legendas.
3. Codifica com ffmpeg e junta a trilha de narração.

Uso:  python -I build.py            (tudo)
      python -I build.py --preview  (só alguns quadros de amostra em out/preview/)
Coordenadas das cenas em pixels CSS das páginas (capturadas a 1440 px de largura, densidade 2).
"""
from __future__ import annotations

import json
import math
import re
import subprocess
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "assets"
AUDIO = ROOT / "audio"
OUT = ROOT / "out"
W, H, FPS = 1920, 1080, 30
VOICE = "en-US-AndrewNeural"
ACCENT = (57, 135, 229)
INTRO_S = 3.2
TAIL_S = 0.7        # silêncio depois da fala de cada cena
XFADE_S = 0.5       # transição entre cenas
END_HOLD_S = 3.0    # cartão final depois da última fala

FONT = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", 38)


# ----------------------------------------------------------------------------- cenas

@dataclass
class Key:
    t: float                 # 0..1 dentro do trecho
    cx: float
    cy: float
    w: float                 # largura do recorte em px CSS (altura = w * 9/16)


@dataclass
class Callout:
    rect: tuple[float, float, float, float]   # x, y, w, h em px CSS
    t0: float
    t1: float


@dataclass
class Shot:
    image: str
    scale: float              # pixels da imagem por px CSS
    keys: list[Key]
    callouts: list[Callout] = field(default_factory=list)
    t0: float = 0.0           # fração da cena em que o trecho começa
    t1: float = 1.0


@dataclass
class Scene:
    name: str
    text: str
    shots: list[Shot]


SCENES: list[Scene] = [
    Scene(
        "s1_finding",
        "Since December first, PoolScope has watched 1,051 new Solana pools open with at least twelve and a half "
        "thousand dollars of real money in them. 753 have already been emptied by the same people who put the money in. "
        "On PumpSwap, the median time from launch to that withdrawal is 35 minutes.",
        [Shot("overview.png", 2, [
            Key(0.00, 824, 505, 1180), Key(0.40, 824, 505, 1140),
            Key(0.72, 520, 600, 640), Key(1.00, 520, 690, 640)],
            [Callout((285, 422, 440, 98), 0.30, 0.70), Callout((285, 717, 440, 33), 0.78, 1.0)])],
    ),
    Scene(
        "s2_fake_liquidity",
        "The usual liquidity number can't show this. It values a token at its own pool price, so this pool reports "
        "seventy-three billion dollars of liquidity. The USDC actually inside is about fifteen thousand. PoolScope only "
        "counts the SOL, USDC or USDT side, computed from the pool's real balance.",
        [Shot("abrcoin.png", 2, [
            Key(0.00, 824, 340, 1180), Key(0.30, 824, 345, 1100),
            Key(0.55, 457, 300, 640), Key(1.00, 457, 300, 600)],
            [Callout((469, 268, 160, 84), 0.38, 0.62), Callout((285, 268, 160, 84), 0.62, 1.0)])],
    ),
    Scene(
        "s3_how",
        "Every ten minutes, a scheduler in Supabase triggers our collector. It finds new pools with the CoinGecko "
        "megafilter, reads them fifty at a time with their composition, and keeps reading each one as it ages. When a "
        "pool loses half its liquidity between two readings, we pull its liquidity events from CoinGecko to see who took "
        "the money out.",
        [Shot("card-how.png", 2, [Key(0.0, 960, 540, 1920), Key(1.0, 980, 560, 1760)],
              [Callout((160, 380, 300, 380), 0.02, 0.20), Callout((925, 481, 510, 64), 0.22, 0.42),
               Callout((925, 561, 510, 64), 0.42, 0.66), Callout((925, 641, 510, 64), 0.72, 1.0)])],
    ),
    Scene(
        "s4_case",
        "Here is one. This pool opened with eight hundred and thirty-two SOL. Ten minutes after launch, the provider "
        "took out six hundred. It came back five more times over the next six and a half hours, most of them paired with "
        "a tiny deposit of one hundredth of a SOL, until a final withdrawal of over a thousand SOL emptied it. Every "
        "event links to its Solana transaction, so anyone can check it instead of trusting us.",
        [Shot("buffett.png", 2, [
            Key(0.00, 824, 400, 1180), Key(0.18, 705, 520, 900), Key(0.42, 705, 520, 860),
            Key(0.60, 824, 1480, 1180), Key(1.00, 824, 1480, 1120)],
            [Callout((285, 473, 392, 83), 0.16, 0.44), Callout((285, 1735, 1100, 36), 0.62, 0.78),
             Callout((285, 1366, 1100, 36), 0.80, 1.0)])],
    ),
    Scene(
        "s5_rigor",
        # sem hífen: com "Kaplan-Meier" o serviço de voz fecha a conexão (testado); a legenda recebe o hífen
        "The curve uses a Kaplan Meier estimate, so a pool only counts from the moment we first saw it. One hour after "
        "launch, only 18 percent still have their liquidity. We also don't rebuild old cohorts from listings. We measured "
        "that public listings drop dead pools: a thirty-day-old window shows ten pools, where a fresh one shows two "
        "hundred and seventy-four. Our thirty-day numbers will appear when the data exists, not before.",
        [
            Shot("overview.png", 2, [Key(0.0, 824, 640, 1121), Key(1.0, 824, 640, 1040)],
                 [Callout((748, 422, 616, 456), 0.05, 0.45), Callout((285, 570, 440, 33), 0.50, 1.0)], 0.0, 0.40),
            Shot("survival.png", 2, [Key(0.0, 824, 640, 1121), Key(0.35, 540, 700, 640), Key(0.75, 540, 700, 620),
                                     Key(1.0, 824, 470, 1121)],
                 [Callout((285, 622, 510, 37), 0.30, 0.55), Callout((285, 733, 510, 37), 0.55, 0.80),
                  Callout((1118, 410, 190, 30), 0.86, 1.0)], 0.40, 1.0),
        ],
    ),
    Scene(
        "s6_close",
        "If you are about to buy into a pool that is an hour old, this is the base rate you are betting against. "
        "PoolScope is live, open source, and built on the CoinGecko on-chain API.",
        [
            Shot("overview.png", 2, [Key(0.0, 824, 640, 1121), Key(1.0, 824, 505, 1180)], [], 0.0, 0.55),
            Shot("card-end.png", 2, [Key(0.0, 960, 540, 1920), Key(1.0, 960, 540, 1860)], [], 0.55, 1.0),
        ],
    ),
]


# ----------------------------------------------------------------------------- áudio

def run(cmd: list[str]) -> str:
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"falhou: {' '.join(cmd[:3])}...\n{r.stderr[-1500:]}")
    return r.stdout


def duration(path: Path) -> float:
    return float(run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)]).strip())


def srt_cues(path: Path) -> list[tuple[float, float, str]]:
    def ts(s: str) -> float:
        h, m, rest = s.split(":")
        sec, ms = rest.replace(".", ",").split(",")
        return int(h) * 3600 + int(m) * 60 + int(sec) + int(ms) / 1000

    cues = []
    for block in re.split(r"\n\s*\n", path.read_text(encoding="utf-8").strip()):
        lines = [l for l in block.splitlines() if l.strip()]
        tl = next((l for l in lines if "-->" in l), None)
        if not tl:
            continue
        a, b = [x.strip() for x in tl.split("-->")]
        text = " ".join(lines[lines.index(tl) + 1:]).strip().replace("Kaplan Meier", "Kaplan-Meier")
        cues.append((ts(a), ts(b), text))
    return cues


def make_audio() -> list[dict]:
    AUDIO.mkdir(exist_ok=True)
    info = []
    for s in SCENES:
        mp3, srt = AUDIO / f"{s.name}.mp3", AUDIO / f"{s.name}.srt"
        txt = AUDIO / f"{s.name}.txt"
        def cached_ok() -> bool:
            if not (mp3.exists() and srt.exists() and txt.exists() and txt.read_text(encoding="utf-8") == s.text):
                return False
            try:
                return duration(mp3) > 1
            except RuntimeError:
                return False

        if not cached_ok():
            txt.write_text(s.text, encoding="utf-8")
            # o serviço às vezes fecha a conexão antes do áudio; tenta de novo com espera crescente
            for attempt in range(4):
                try:
                    run([sys.executable, "-m", "edge_tts", "--voice", VOICE, "--rate=-4%", "--file", str(txt),
                         "--write-media", str(mp3), "--write-subtitles", str(srt)])
                    duration(mp3)
                    break
                except RuntimeError:
                    mp3.unlink(missing_ok=True)
                    srt.unlink(missing_ok=True)
                    if attempt == 3:
                        txt.unlink(missing_ok=True)
                        raise
                    time.sleep(6 * (attempt + 1))
        info.append({"name": s.name, "audio": mp3, "dur": duration(mp3), "cues": srt_cues(srt)})
    return info


# ----------------------------------------------------------------------------- desenho

_images: dict[str, Image.Image] = {}


def img(name: str) -> Image.Image:
    if name not in _images:
        _images[name] = Image.open(ASSETS / name).convert("RGB")
    return _images[name]


def ease(x: float) -> float:
    x = min(1.0, max(0.0, x))
    return x * x * (3 - 2 * x)


def camera(keys: list[Key], u: float) -> tuple[float, float, float]:
    if u <= keys[0].t:
        k = keys[0]
        return k.cx, k.cy, k.w
    for a, b in zip(keys, keys[1:]):
        if a.t <= u <= b.t:
            f = ease((u - a.t) / (b.t - a.t) if b.t > a.t else 1)
            return a.cx + (b.cx - a.cx) * f, a.cy + (b.cy - a.cy) * f, a.w + (b.w - a.w) * f
    k = keys[-1]
    return k.cx, k.cy, k.w


def render_shot(shot: Shot, u: float) -> Image.Image:
    im = img(shot.image)
    s = shot.scale
    cx, cy, cw = camera(shot.keys, u)
    ch = cw * 9 / 16
    # mantém o recorte dentro da imagem
    iw, ih = im.width / s, im.height / s
    cw = min(cw, iw)
    ch = cw * 9 / 16
    cx = min(max(cx, cw / 2), iw - cw / 2)
    cy = min(max(cy, ch / 2), ih - ch / 2)
    x0, y0 = cx - cw / 2, cy - ch / 2
    frame = im.transform((W, H), Image.Transform.EXTENT, (x0 * s, y0 * s, (x0 + cw) * s, (y0 + ch) * s),
                         resample=Image.Resampling.BICUBIC)

    k = W / cw  # px do quadro por px CSS
    for c in shot.callouts:
        if not (c.t0 <= u <= c.t1):
            continue
        fade = min(1.0, (u - c.t0) / 0.04, (c.t1 - u) / 0.04 if c.t1 < 1 else 1.0)
        rx, ry, rw, rh = c.rect
        pad = 8
        box = ((rx - x0) * k - pad, (ry - y0) * k - pad, (rx + rw - x0) * k + pad, (ry + rh - y0) * k + pad)
        shade = Image.new("L", (W, H), int(110 * fade))
        ImageDraw.Draw(shade).rounded_rectangle(box, radius=12, fill=0)
        frame = Image.composite(Image.new("RGB", (W, H), (0, 0, 0)), frame, shade)
        ring = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        ImageDraw.Draw(ring).rounded_rectangle(box, radius=12, outline=ACCENT + (int(255 * fade),), width=4)
        frame.paste(ring, (0, 0), ring)
    return frame


def wrap(text: str, maxw: int) -> list[str]:
    words, lines, cur = text.split(), [], ""
    for w_ in words:
        t = (cur + " " + w_).strip()
        if FONT.getlength(t) <= maxw:
            cur = t
        else:
            lines.append(cur)
            cur = w_
    if cur:
        lines.append(cur)
    return lines


def draw_caption(frame: Image.Image, text: str) -> Image.Image:
    lines = wrap(text, 1500)
    if len(lines) > 2:  # quebra cues longos em dois blocos visuais
        lines = lines[:2] if len(lines) == 3 else lines
    lh = 50
    bw = int(max(FONT.getlength(l) for l in lines)) + 56
    bh = lh * len(lines) + 28
    x0, y0 = (W - bw) // 2, H - bh - 54
    over = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(over)
    d.rounded_rectangle((x0, y0, x0 + bw, y0 + bh), radius=14, fill=(13, 13, 13, 205))
    for i, l in enumerate(lines):
        d.text(((W - FONT.getlength(l)) / 2, y0 + 12 + i * lh), l, font=FONT, fill=(240, 239, 236, 255))
    frame = frame.convert("RGBA")
    frame.alpha_composite(over)
    return frame.convert("RGB")


def split_long_cue(a: float, b: float, text: str) -> list[tuple[float, float, str]]:
    """Cues com mais de 2 linhas viram blocos menores, com tempo proporcional ao tamanho."""
    lines = wrap(text, 1500)
    if len(lines) <= 2:
        return [(a, b, text)]
    chunks = [" ".join(lines[i:i + 2]) for i in range(0, len(lines), 2)]
    total = sum(len(c) for c in chunks)
    out, t = [], a
    for c in chunks:
        dt = (b - a) * len(c) / total
        out.append((t, t + dt, c))
        t += dt
    return out


# ----------------------------------------------------------------------------- linha do tempo

def timeline(audio: list[dict]):
    """Retorna cenas com início/fim absolutos e as legendas em tempo absoluto."""
    t = INTRO_S
    scenes, cues = [], []
    for i, (s, a) in enumerate(zip(SCENES, audio)):
        dur = a["dur"] + TAIL_S + (END_HOLD_S if i == len(SCENES) - 1 else 0)
        start = t - (XFADE_S if i > 0 else 0)
        scenes.append({"scene": s, "start": start, "end": start + dur, "speech": start + (XFADE_S if i > 0 else 0.2)})
        for ca, cb, text in a["cues"]:
            for pa, pb, pt in split_long_cue(ca, cb, text):
                cues.append((scenes[-1]["speech"] + pa, scenes[-1]["speech"] + pb, pt))
        t = start + dur
    return scenes, cues, t


def frame_at(t: float, scenes: list[dict], cues) -> Image.Image:
    if t < INTRO_S:
        f = render_shot(Shot("card-intro.png", 2, [Key(0, 960, 540, 1920), Key(1, 960, 540, 1840)]), t / INTRO_S)
        a = min(1.0, t / 0.6)
        frame = Image.blend(Image.new("RGB", (W, H), (0, 0, 0)), f, a)
    else:
        active = [s for s in scenes if s["start"] <= t < s["end"]]
        layers = []
        for s in active:
            u = (t - s["start"]) / (s["end"] - s["start"])
            shot = next(sh for sh in s["scene"].shots if sh.t0 <= u <= sh.t1 + 1e-9)
            su = (u - shot.t0) / (shot.t1 - shot.t0)
            f = render_shot(shot, su)
            # transição entre trechos da mesma cena
            idx = s["scene"].shots.index(shot)
            if idx + 1 < len(s["scene"].shots):
                nxt = s["scene"].shots[idx + 1]
                span = (s["end"] - s["start"])
                to_next = (nxt.t0 - u) * span
                if 0 <= to_next < 0.4:
                    f = Image.blend(f, render_shot(nxt, 0.0), 1 - to_next / 0.4)
            layers.append((s, f))
        if len(layers) == 1:
            frame = layers[0][1]
        else:
            (sa, fa), (sb, fb) = layers[0], layers[-1]
            frame = Image.blend(fa, fb, min(1.0, (t - sb["start"]) / XFADE_S))
    cue = next((c for c in cues if c[0] <= t < c[1]), None)
    if cue:
        frame = draw_caption(frame, cue[2])
    return frame


def build_audio_track(scenes: list[dict], audio: list[dict], total: float) -> Path:
    OUT.mkdir(exist_ok=True)
    track = OUT / "narration.wav"
    inputs, filters = [], []
    for i, (s, a) in enumerate(zip(scenes, audio)):
        inputs += ["-i", str(a["audio"])]
        ms = int(s["speech"] * 1000)
        filters.append(f"[{i}:a]aresample=48000,adelay={ms}|{ms}[a{i}]")
    mix = "".join(f"[a{i}]" for i in range(len(audio)))
    fc = ";".join(filters) + f";{mix}amix=inputs={len(audio)}:normalize=0,apad,atrim=0:{total:.3f}[out]"
    run(["ffmpeg", "-y", *inputs, "-filter_complex", fc, "-map", "[out]", "-ac", "2", str(track)])
    return track


def main():
    audio = make_audio()
    scenes, cues, total = timeline(audio)
    print(f"duração total: {total:.1f} s")
    for s in scenes:
        print(f"  {s['scene'].name:18s} {s['start']:6.1f} -> {s['end']:6.1f}")

    if "--preview" in sys.argv:
        pv = OUT / "preview"
        pv.mkdir(parents=True, exist_ok=True)
        times = [1.5] + [s["start"] + (s["end"] - s["start"]) * f for s in scenes for f in (0.15, 0.5, 0.85)]
        for t in times:
            frame_at(t, scenes, cues).save(pv / f"t{t:06.1f}.jpg", quality=88)
        print(f"{len(times)} quadros em {pv}")
        return

    track = build_audio_track(scenes, audio, total)
    final = OUT / "poolscope-demo.mp4"
    n = int(math.ceil(total * FPS))
    enc = subprocess.Popen(
        ["ffmpeg", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
         "-i", str(track), "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", str(final)],
        stdin=subprocess.PIPE, stderr=subprocess.DEVNULL)
    for i in range(n):
        enc.stdin.write(frame_at(i / FPS, scenes, cues).tobytes())
        if i % 300 == 0:
            print(f"  quadro {i}/{n}", flush=True)
    enc.stdin.close()
    if enc.wait() != 0:
        raise RuntimeError("ffmpeg falhou ao codificar")
    (OUT / "timeline.json").write_text(json.dumps(
        {"total_s": total, "scenes": [{"name": s["scene"].name, "start": s["start"], "end": s["end"]} for s in scenes],
         "captions": cues}, indent=2), encoding="utf-8")
    print(f"pronto: {final} ({duration(final):.1f} s)")


if __name__ == "__main__":
    main()
