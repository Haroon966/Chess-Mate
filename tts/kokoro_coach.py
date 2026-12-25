#!/usr/bin/env python3
"""Record the English coach clips with Kokoro, on this computer.

Only new or changed texts are recorded. Run from the repo root with the Python that has kokoro_onnx:
  PY=/path/to/tts/.venv/bin/python
  $PY -I tts/kokoro_coach.py plan                     what is missing, per coach
  $PY -I tts/kokoro_coach.py synth --minutes 1        record for about a minute, then stop; run again to go on
  $PY -I tts/kokoro_coach.py check --minutes 1        transcribe the recordings with whisper.cpp and compare with the text
  $PY -I tts/kokoro_coach.py report                   recordings whose transcription differs from the text
  $PY -I tts/kokoro_coach.py sample --coach sana --only 'move.mistake#0' --voice am_fenrir --out x.mp3    try a voice
  $PY -I tts/kokoro_coach.py publish                  encode, write the manifest and clips.json, delete clips no line uses
Exit code 3 from synth or check means "time is up, run it again".

Texts come from game/coach/{lessons,lessons-extra,lines}.json. Each coach's voice is voices.en in coaches.json.
Recordings are kept in the work folder (--work), named after voice + speed + pronunciation, so a changed voice, text or
pronunciation is recorded again and everything else is reused. A clip that is already published with the current text and voice
is not needed in the work folder. The Urdu clips are never touched.
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
COACH = ROOT / "game" / "coach"
AUDIO = COACH / "audio"
MODELS = Path(os.environ.get("KOKORO_MODELS", ROOT.parent / "chess" / "tts" / "models"))
WHISPER = Path(os.environ.get("WHISPER_CPP", Path.home() / "whisper.cpp"))

# One setting per coach: voices.en in coaches.json (b* voices are British, a* American). Changing it records all clips of that coach again.
VOICES = {c["id"]: {"voice": c["voices"]["en"], "speed": c["voices"].get("en_speed", 1.0)} for c in json.loads((COACH / "coaches.json").read_text("utf-8"))["coaches"]}
SR = 24000
TARGET_LUFS, PEAK = -16.0, 0.84
BITRATE = "48k"
LESSON_FIELDS = ("intro", "success", "wrong", "hint", "extra", "wrong_piece")

# ---------------------------------------------------------------- texts


def spoken(o):
    """The words a clip says: say_en, else the caption. None when the caption is filled in at run time (it cannot match a fixed clip)."""
    t = (o.get("say_en") or o.get("en") or "").strip()
    return t if t and "{" not in t else None


def read_texts():
    """{clip id: text}, lessons first."""
    out = {}
    for name in ("lessons.json", "lessons-extra.json"):
        for les in json.loads((COACH / name).read_text("utf-8"))["lessons"]:
            for st in les["steps"]:
                for f in LESSON_FIELDS:
                    if isinstance(st.get(f), dict) and spoken(st[f]):
                        out.setdefault(f"lesson.{les['id']}.{st['id']}.{f}", spoken(st[f]))
    lines = json.loads((COACH / "lines.json").read_text("utf-8"))
    for eid, ev in lines["lines"].items():
        for i, v in enumerate(ev["variants"]):
            if spoken(v):
                out[f"{eid}#{i}"] = spoken(v)
    for fid, fr in lines["frags"].items():
        if spoken(fr):
            out[fid] = spoken(fr)
    return out


def sha(s, n=8):
    return hashlib.sha1(s if isinstance(s, bytes) else s.encode("utf-8")).hexdigest()[:n]


# ---------------------------------------------------------------- pronunciation

LETTER = {"a": "ˈA", "b": "bˈi", "c": "sˈi", "d": "dˈi", "e": "ˈi", "f": "ˈɛf", "g": "ʤˈi", "h": "ˈAʧ"}     # British: iː
DIGIT = {"1": "wˈʌn", "2": "tˈu", "3": "θɹˈi", "4": "fˈɔɹ", "5": "fˈIv", "6": "sˈɪks", "7": "sˈɛvən", "8": "ˈAt"}
NAMES = dict(zip("one two three four five six seven eight".split(), "12345678"))
PIECE = {"K": "King", "Q": "Queen", "R": "Rook", "B": "Bishop", "N": "Knight"}
# word: (American, British)
WORDS = {
    "en passant": ("ˌɑn pæsˈɑnt", "ˌɒn pasˈɒnt"),
    "castling": ("kˈæslɪŋ", "kˈɑːslɪŋ"), "castle": ("kˈæsᵊl", "kˈɑːsᵊl"),
    "recap": ("ɹˈikˌæp", "ɹˈiːkˌap"),
    "castles": ("kˈæsᵊlz", "kˈɑːsᵊlz"), "castled": ("kˈæsᵊld", "kˈɑːsᵊld"),
}
_words = re.compile(r"\b(en passant|recap|castling|castled|castles|castle)\b", re.I)
_square = re.compile(r"\b([KQRBN]?)([a-h])([1-8])\b")
_ay = re.compile(r"\ba(?=-file|-pawn| to h\b| is the first file)")   # the letter a, not the article
_letter = re.compile(r"(?<![\w'’])([b-h])(?![\w'’])")


def mark_up(text):
    """Text for the phonemizer plus the parts it must not guess, as [(is_phonemes, str)]."""
    text = re.sub(r"\b7th\b", "seventh", text)
    toks = []

    def keep(kind, val):
        toks.append((kind, val))
        return f"\x00{len(toks) - 1}\x00"
    t = _words.sub(lambda m: keep("word", m.group(1).lower()), text)
    t = _square.sub(lambda m: (PIECE[m.group(1)] + " " if m.group(1) else "") + keep("letter", m.group(2) + m.group(3)), t)
    t = _ay.sub(lambda m: keep("letter", "a"), t)
    t = _letter.sub(lambda m: keep("letter", m.group(1)), t)
    if re.fullmatch(r"[a-h] (one|two|three|four|five|six|seven|eight)", text):    # frag.sq.*
        t = keep("letter", text[0] + NAMES[text[2:]])
    return t, toks


# espeak notation to the one the Kokoro voices were trained on (as in the misaki library, Apache-2.0)
E2M = [("aɪ", "I"), ("aʊ", "W"), ("dʒ", "ʤ"), ("tʃ", "ʧ"), ("eɪ", "A"), ("ɔɪ", "Y"), ("əl", "ᵊl"), ("ɚ", "əɹ"), ("ɐ", "ə"), ("r", "ɹ")]
E2M_US = [("oʊ", "O"), ("ɜːɹ", "ɜɹ"), ("ɜː", "ɜɹ"), ("ɪə", "iə"), ("ː", ""), ("o", "ɔ"), ("ɾ", "T")]
E2M_GB = [("eə", "ɛː"), ("iə", "ɪə"), ("əʊ", "Q")]


def phonemes(text, british, phonemize):
    marked, toks = mark_up(text)
    out = []
    parts = re.split(r"\x00(\d+)\x00", marked)
    # the phonemizer sees a placeholder-free text: split around the marked parts, spacing and punctuation kept by hand
    for i, p in enumerate(parts):
        if i % 2:
            kind, val = toks[int(p)]
            x = " ".join([LETTER[val[0]]] + [DIGIT[d] for d in val[1:]]) if kind == "letter" else WORDS[val][british]
            out.append(re.sub("i$|i(?= )|u$", lambda m: m.group() + "ː", x).replace("fˈɔɹ", "fˈɔː") if british and kind == "letter" else x)
            continue
        for q in re.split(r"([\s]*[.,!?:;]+[\s]*|^\s+|\s+$|^-)", p):
            if not q:
                continue
            if re.fullmatch(r"[\s.,!?:;-]+", q):
                out.append(" " if q == "-" else q.replace("...", "…"))
            else:
                x = phonemize(q, "en-gb" if british else "en-us")
                for a, b in E2M + (E2M_GB if british else E2M_US):
                    x = x.replace(a, b)
                out.append(x)
    s = re.sub(r"\s+", " ", "".join(out)).strip()
    s = re.sub(r"^smˈɑɹt", "ssmˈɑɹt", s)        # the s at the very start came out too soft ("mark castle")
    # weak forms that the phonemizer cannot see at the end of a part: to and the before a consonant or a vowel
    s = re.sub(r"\btuː?(?= [ˈˌ]?[AiɛIOɑɒæ])", "tʊ", s)
    s = re.sub(r"\btuː?(?= \S)", "tə", s)
    s = re.sub(r"(?<!\S)[ˈˌ]?A(?= kˈ[æɑ])", "ə", s)                  # a castle
    if british:                                                     # southern vowels, as these voices speak
        s = re.sub(r"w([ˈˌ])ɒn(?!t)", r"w\1ʌn", s)
        s = re.sub(r"(?<=[lfp])ˈas(?=t|\b)|(?<!\w)ˈas(?=k)|pˈa(?=θ)|(?<!\w)ˈa(?=ftə)|(?<=ʧ)ˈa(?=ns)|(?<=v)ˈa(?=nt)", lambda m: m.group().replace("a", "ɑː"), s)
    s = re.sub(r"\bðə(?= [ˈˌ]?[AiɛIOɑæ])", "ði", s)
    return s if s[-1] in ".!?:;,…" else s + "."


# A word on its own comes out with an extra sound at the end ("rook" as "rooky"), so fragments are recorded inside a sentence and cut
# out with the durations the model reports. The part between the two marks is kept.
def in_sentence(p, british, phonemize):
    say = lambda t: phonemes(t, british, phonemize)
    return f"{say('Please repeat the next word.')} |{p}| {say('Now the same word once again.')}"


# ---------------------------------------------------------------- work list


class Phon:
    def __init__(self, work):
        self.path = work / "phonemes.json"
        self.c = json.loads(self.path.read_text("utf-8")) if self.path.exists() else {}
        self.tag = sha(Path(__file__).read_text("utf-8").split("# ---------------------------------------------------------------- work list")[0]
                       .split("# ---------------------------------------------------------------- pronunciation")[1])
        self.tok = None

    def get(self, text, british, frag=False):
        k = f"{self.tag}|{int(british)}|{'frag ' if frag else ''}{text}"
        if k not in self.c:
            if not self.tok:
                from kokoro_onnx.tokenizer import Tokenizer
                self.tok = Tokenizer()
            p = phonemes(text, british, self.tok.phonemize)
            self.c[k] = in_sentence(p, british, self.tok.phonemize) if frag else p
        return self.c[k]

    def save(self):
        self.c = {k: v for k, v in self.c.items() if k.startswith(self.tag)}
        self.path.write_text(json.dumps(self.c, ensure_ascii=False, indent=0), "utf-8")


def load_index():
    p = AUDIO / "clips.json"
    return json.loads(p.read_text("utf-8")) if p.exists() else {"voices": {}, "texts": {}, "audio": {}}


def mp3(coach, cid):
    return AUDIO / coach / "en" / (cid.replace("#", "_") + ".mp3")


def spoken_by(p, voice):
    """Corrections for one voice only. Michael's lone "rook" sounds like "rock"."""
    return p.replace("|ɹˈʊk.|", "|ɹˈuk.|") if voice == "am_michael" else p


def vtag(coach):
    v = VOICES[coach]
    return f"{v['voice']} {v['speed']}"


def published(idx, coach, cid, text):
    return idx["voices"].get(coach) == vtag(coach) and idx["texts"].get(cid) == sha(text) and cid in idx["audio"].get(coach, {}) and mp3(coach, cid).exists()


def jobs(args):
    """[(coach, clip id, text, phonemes, recording)] still needed, in order: coach, then lessons before lines."""
    work, idx, texts, ph = args.work, load_index(), read_texts(), Phon(args.work)
    out = []
    for coach in args.coach or VOICES:
        v = VOICES[coach]
        for cid, text in texts.items():
            redo = args.redo and re.search(args.redo, cid)
            if published(idx, coach, cid, text) and not redo:
                continue
            p = spoken_by(ph.get(text, v["voice"][0] == "b", cid.startswith("frag.")), v["voice"])
            out.append((coach, cid, text, p, work / "raw" / f"{sha(vtag(coach) + '|' + p, 16)}.wav"))
    ph.save()
    return out, texts


# ---------------------------------------------------------------- commands


def cmd_plan(args):
    js, texts = jobs(args)
    print(f"{len(texts)} English texts")
    for c in args.coach or VOICES:
        mine = [j for j in js if j[0] == c]
        todo = {j[4]: len(j[2]) for j in mine if not j[4].exists()}
        print(f"  {c} ({vtag(c)}): {len(mine)} clips to publish, {len(todo)} recordings to make ({sum(todo.values())} characters)")


def cmd_synth(args):
    js, _ = jobs(args)
    todo = {}
    for c, cid, text, p, wav in js:
        if not wav.exists() and (not args.only or re.search(args.only, cid)):
            todo.setdefault(wav, (c, cid, p))
    if not todo:
        print("nothing to record")
        return 0
    (args.work / "raw").mkdir(parents=True, exist_ok=True)
    # one process per thread: under load this is much faster than one process with several threads
    items, kids = list(todo.items()), []
    for i in range(min(args.threads, len(items))):
        pid = os.fork()
        if not pid:
            os._exit(record(args, items[i::args.threads]))
        kids.append(pid)
    codes = [os.waitstatus_to_exitcode(os.waitpid(k, 0)[1]) for k in kids]
    left = sum(not w.exists() for w in todo)
    print(f"{len(todo) - left} recorded, {left} left", flush=True)
    return max(codes) if any(c not in (0, 3) for c in codes) else 3 if left else 0


DURATIONS = "/encoder/Clip_output_0"       # the frames per phoneme inside the graph; the published model does not list them as an output


class Voice:
    def __init__(self, threads=1):
        import numpy as np
        import onnxruntime as rt
        from kokoro_onnx.config import DEFAULT_VOCAB
        self.np, self.vocab, self.voices = np, DEFAULT_VOCAB, np.load(MODELS / "voices-v1.0.bin")

        def field(n, b):                    # one protobuf field; appended to the file it adds an output to the graph
            size, head = len(b), bytes([n << 3 | 2])
            while size > 127:
                head, size = head + bytes([size & 127 | 128]), size >> 7
            return head + bytes([size]) + b
        o = rt.SessionOptions()
        o.intra_op_num_threads = o.inter_op_num_threads = threads
        model = (MODELS / "kokoro-v1.0.onnx").read_bytes() + field(7, field(12, field(1, DURATIONS.encode())))
        self.sess = rt.InferenceSession(model, o, providers=["CPUExecutionProvider"])

    def say(self, p, voice, speed):
        """Samples for a string of phonemes; with |...| only the marked part."""
        np, parts = self.np, p.split("|")
        text = "".join(parts)
        unknown = [x for x in text if x not in self.vocab]
        if unknown:
            raise ValueError(f"phonemes not in the model: {unknown} in {p}")
        t = [self.vocab[x] for x in text]
        a, d = self.sess.run(["audio", DURATIONS], {"tokens": np.array([[0, *t, 0]]), "style": self.voices[voice][min(len(t), len(self.voices[voice])) - 1].astype(np.float32),
                                                    "speed": np.array([speed], np.float32)})
        a, d = a.ravel(), np.asarray(d).ravel()
        if len(parts) == 1:
            return a
        edge = np.concatenate([[0], np.cumsum(d)]) * (len(a) / d.sum())
        # the sound runs up to 0.1 s ahead of the reported durations: cut at the softest moment around each edge
        hop, start, stop = SR // 200, edge[1 + len(parts[0])], edge[1 + len(parts[0]) + len(parts[1])]
        level = np.convolve(a ** 2, np.ones(hop) / hop, "same")

        def softest(lo, hi):
            lo = max(0, int(lo * SR))
            return lo + int(np.argmin(level[lo:int(hi * SR)]))
        return a[softest(start / SR - 0.15, start / SR - 0.03):softest(stop / SR - 0.16, stop / SR - 0.05)]


def save(a, wav):
    import soundfile as sf
    wav.parent.mkdir(parents=True, exist_ok=True)
    tmp = wav.with_suffix(".tmp")
    sf.write(tmp, a.clip(-1, 1), SR, subtype="PCM_16", format="WAV")
    os.replace(tmp, wav)


def record(args, items):
    v, end = Voice(), time.time() + args.minutes * 60
    for wav, (c, cid, p) in items:
        if time.time() > end:
            return 3
        try:
            save(v.say(p, VOICES[c]["voice"], VOICES[c]["speed"]), wav)
        except ValueError as e:
            print(f"{cid}: {e}", flush=True)
            return 1
    return 0


def master(raw, short):
    """Cut the silence at both ends, set the loudness (BS.1770, gated), return float samples before limiting."""
    import numpy as np
    import soundfile as sf
    a, _ = sf.read(raw, dtype="float64")
    hop = SR // 200
    e = np.sqrt(np.convolve(a ** 2, np.ones(hop) / hop, "same"))
    on = np.flatnonzero(e > max(e.max() * 10 ** (-42 / 20), 1e-4))
    lead, tail = (0.02, 0.04) if short else (0.04, 0.09)
    s, t = max(0, on[0] - int(lead * SR)), min(len(a), on[-1] + int(tail * SR))
    a = a[s:t] - a.mean()
    n_in, n_out = int(0.004 * SR), int(0.015 * SR)
    a[:n_in] *= np.linspace(0, 1, n_in)
    a[-n_out:] *= np.linspace(1, 0, n_out)
    return a * 10 ** ((TARGET_LUFS - lufs(a)) / 20)


def lufs(a):
    import numpy as np
    n = len(a)
    if n < SR:                                 # short fragments: repeat, so that the 0.4 s blocks have something to measure
        a = np.tile(a, SR // n + 1)
    f = np.fft.rfftfreq(len(a), 1 / SR)
    z = np.exp(-2j * np.pi * f / SR)

    def biquad(kind, f0, q, g=0.0):
        kk, vh = np.tan(np.pi * f0 / SR), 10 ** (g / 20)
        vb, a0 = vh ** 0.4996667741545416, 1 + kk / q + kk * kk
        b = ((vh + vb * kk / q + kk * kk) / a0, 2 * (kk * kk - vh) / a0, (vh - vb * kk / q + kk * kk) / a0) if kind == "shelf" else (1, -2, 1)
        return (b[0] + b[1] * z + b[2] * z * z) / (1 + 2 * (kk * kk - 1) / a0 * z + (1 - kk / q + kk * kk) / a0 * z * z)
    w = np.fft.irfft(np.fft.rfft(a) * biquad("shelf", 1681.974450955533, 0.7071752369554196, 3.999843853973347)
                     * biquad("high", 38.13547087602444, 0.5003270373238773), len(a))
    size, step = int(0.4 * SR), int(0.1 * SR)
    p = np.array([np.mean(w[i:i + size] ** 2) for i in range(0, len(w) - size + 1, step)])
    ld = lambda x: -0.691 + 10 * np.log10(x)
    p = p[p > 10 ** ((-70 + 0.691) / 10)]
    p = p[ld(p) > ld(p.mean()) - 10]
    return ld(p.mean())


def encode(parts, dest):
    """Samples (joined with the player's 40 ms gap when there are several) to a clip, peaks limited."""
    import numpy as np
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".tmp")
    a = np.concatenate([x for p in parts for x in (np.zeros(int(0.04 * SR)), p)][1:])
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-",
                    "-af", f"alimiter=limit={PEAK}:attack=2:release=40:level=0:latency=1", "-ar", str(SR), "-ac", "1", "-c:a", "libmp3lame", "-b:a", BITRATE,
                    "-map_metadata", "-1", "-threads", "1", "-f", "mp3", str(tmp)], input=a.astype(np.float32).tobytes(), check=True)
    os.replace(tmp, dest)


def cmd_sample(args):
    """--only id[,id...]: one mp3 with these clips joined, in --out; --voice tries another voice."""
    c, ids, texts, ph = args.coach[0], args.only.split(","), read_texts(), Phon(args.work)
    conf = {"voice": args.voice, "speed": 1.0} if args.voice else VOICES[c]
    parts, model = [], None
    for cid in ids:
        p = spoken_by(ph.get(texts[cid], conf["voice"][0] == "b", cid.startswith("frag.")), conf["voice"])
        wav = args.work / "raw" / f"{sha(conf['voice'] + ' ' + str(conf['speed']) + '|' + p, 16)}.wav"
        if not wav.exists():
            model = model or Voice(args.threads)
            save(model.say(p, conf["voice"], conf["speed"]), wav)
        parts.append(master(wav, cid.startswith("frag.")))
    ph.save()
    encode(parts, args.out)
    print(args.out, "|", " ".join(texts[i] for i in ids))


def cmd_publish(args):
    js, texts = jobs(args)
    if args.coach:
        sys.exit("publish works on all coaches together")
    missing = [j for j in js if not j[4].exists()]
    if missing:
        sys.exit(f"{len(missing)} clips are not recorded yet, run synth first")
    with ThreadPoolExecutor(args.threads) as pool:
        for n, _ in enumerate(pool.map(lambda j: encode([master(j[4], j[1].startswith("frag."))], mp3(j[0], j[1])), js), 1):
            if n % 200 == 0:
                print(f"  {n}/{len(js)} encoded", flush=True)
    removed = 0
    keep = {c: {mp3(c, i).name for i in texts} for c in VOICES}
    for c in VOICES:
        for f in (AUDIO / c / "en").iterdir():
            if f.name not in keep[c]:
                f.unlink()
                removed += 1
    idx = {"voices": {c: vtag(c) for c in VOICES}, "texts": {i: sha(t) for i, t in texts.items()},
           "audio": {c: {i: sha(mp3(c, i).read_bytes(), 6) for i in texts} for c in VOICES}}
    (AUDIO / "clips.json").write_text(json.dumps(idx, ensure_ascii=False, separators=(",", ":")).replace('},"', '},\n"') + "\n", "utf-8")
    mp = AUDIO / "manifest.json"
    man = json.loads(mp.read_text("utf-8"))
    for c in man:
        man[c]["en"] = list(texts)
    mp.write_text(json.dumps(man, ensure_ascii=False, indent=1), "utf-8")
    size = sum(mp3(c, i).stat().st_size for c in VOICES for i in texts)
    print(f"published: {len(js)} clips encoded, {removed} files removed, {len(texts)} clips per coach, {size / 1048576:.1f} MB in total")
    print("now run: node game/scripts/build-embed.js && node game/test_coach_audio.js")
    return 0


# ---------------------------------------------------------------- check by transcription

NUM = {"zero": "0", "one": "1", "two": "2", "three": "3", "four": "4", "five": "5", "six": "6", "seven": "7", "eight": "8", "nine": "9", "won": "1",
       "for": "4", "to": "2", "too": "2", "ate": "8", "fore": "4", "seventh": "7", "7th": "7"}
SAME = {"night": "knight", "nights": "knights", "centre": "center", "centres": "centers", "colour": "color", "favours": "favors", "okay": "ok", "alright": "right",
        "bee": "b", "be": "b", "see": "c", "sea": "c", "dee": "d", "ee": "e", "eff": "f", "gee": "g", "aitch": "h", "age": "h", "ay": "a", "hey": "a", "eh": "a",
        "pond": "pawn", "ponds": "pawns", "pawned": "pawn", "brook": "rook", "rick": "rook", "defence": "defense", "check": "check", "czech": "check", "its": "it", "mates": "mate"}


def canon(s):
    s = s.lower().replace("’", "'").replace("sixty-four", "64").replace("sixty four", "64")
    s = re.sub(r"\b([knqrb])([a-h][1-8])\b", lambda m: {"k": "king", "q": "queen", "r": "rook", "b": "bishop", "n": "knight"}[m.group(1)] + " " + m.group(2), s)
    s = re.sub(r"\ben[- ]?pass\w*|\bon[- ]?pass\w*|\ban[- ]?pass\w*|\bun[- ]?pass\w*|\bin[- ]pass\w*", "enpassant", s)
    s = re.sub(r"'", "", s)
    s = re.sub(r"(?<=[a-z])(?=\d)|(?<=\d)(?=[a-z])", " ", s)
    w = re.findall(r"[a-z]+|\d", s)
    w = [NUM.get(SAME.get(x, x), SAME.get(x, x)) for x in w]
    return "".join(w)


def distance(a, b):
    d = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        prev, d[0] = d[0], i
        for j, y in enumerate(b, 1):
            prev, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, prev + (x != y))
    return d[-1]


def heard_file(args):
    p = args.work / "heard.json"
    return p, (json.loads(p.read_text("utf-8")) if p.exists() else {})


def cmd_check(args):
    js, _ = jobs(args)
    path, heard = heard_file(args)
    size = {j[4]: len(canon(j[2])) for j in js}
    again = heard.setdefault("again", {})           # heard twice already

    def looped(w):                                  # in a short window whisper sometimes writes the same sentence many times
        return w.stem not in again and len(canon(heard[w.stem])) > 1.4 * size[w] + 1

    todo = [w for w in dict.fromkeys(j[4] for j in js) if w.exists() and (w.stem not in heard or looped(w))]
    todo.sort(key=lambda w: w.stat().st_size)       # clips of the same length together: whisper then listens to a window of that length only
    end, n = time.time() + args.minutes * 60, 0
    tmp = args.work / "stt"
    tmp.mkdir(exist_ok=True)

    def listen(batch):
        for w in batch:
            subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(w), "-af", "adelay=300,apad=pad_dur=0.5", "-ar", "16000", "-ac", "1", str(tmp / w.name)], check=True)
        ctx = 1500 if any(w.stem in heard for w in batch) else min(1500, max(384, int(batch[-1].stat().st_size / 2 / SR * 50) + 128))
        subprocess.run([str(WHISPER / "build/bin/whisper-cli"), "-m", str(WHISPER / "models/ggml-base.en.bin"), "-t", "1", "-ac", str(ctx), "-nt", "-np", "-otxt",
                        "--prompt", "Chess lesson. Knight f3, bishop c4, rook a8, pawn e5. Castling, en passant, stalemate.",
                        *[str(tmp / w.name) for w in batch]], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        out = {}
        for w in batch:
            t = tmp / (w.name + ".txt")
            out[w.stem] = " ".join(t.read_text("utf-8").split())
            if w.stem in heard:
                again[w.stem] = 1
            t.unlink()
            (tmp / w.name).unlink()
        return out
    with ThreadPoolExecutor(args.threads) as pool:
        while todo and time.time() < end:
            batches, todo = [todo[i:i + 6] for i in range(0, 6 * args.threads, 6)], todo[6 * args.threads:]
            for got in pool.map(listen, [b for b in batches if b]):
                heard.update(got)
                n += len(got)
            path.write_text(json.dumps(heard, ensure_ascii=False, indent=0), "utf-8")
    print(f"{n} transcribed, {len(todo)} left", flush=True)
    return 3 if todo else 0


def cmd_report(args):
    import soundfile as sf
    js, _ = jobs(args)
    _, heard = heard_file(args)
    seen, bad, exact, near = set(), [], 0, 0
    for c, cid, text, p, wav in js:
        if wav in seen or not wav.exists():
            continue
        seen.add(wav)
        secs = len(master(wav, cid.startswith("frag."))) / SR
        rate = len(p) / secs
        odd = not (4 if len(p) < 15 else 8) <= rate <= 24
        if wav.stem in heard:
            a, b = canon(text), canon(heard[wav.stem])
            d = distance(a, b)
            if d == 0:
                exact += 1
            else:
                near += 1
            if d / len(a) > args.limit or odd:
                bad.append((d / len(a), c, cid, text, heard[wav.stem], round(secs, 2)))
        elif odd:
            bad.append((0, c, cid, text, "(not transcribed)", round(secs, 2)))
    print(f"{len(seen)} recordings, {exact} transcribed exactly, {near} with a difference, {len(bad)} listed")
    for b in sorted(bad, reverse=True):
        print(f"{b[0]:.2f} {b[1]} {b[2]} {b[5]}s\n     text  {b[3]}\n     heard {b[4]}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cmd", choices=["plan", "synth", "check", "report", "publish", "sample"])
    ap.add_argument("--work", type=Path, default=ROOT / "tts" / "kokoro-work", help="folder for recordings (default tts/kokoro-work, git-ignored)")
    ap.add_argument("--coach", action="append", choices=list(VOICES))
    ap.add_argument("--only", help="record only clip ids matching this pattern")
    ap.add_argument("--redo", help="treat clip ids matching this pattern as not published yet (after a pronunciation change)")
    ap.add_argument("--out", type=Path, help="sample: the mp3 to write")
    ap.add_argument("--voice", help="sample: a voice other than the coach's own")
    ap.add_argument("--minutes", type=float, default=1e9)
    ap.add_argument("--threads", type=int, default=3)
    ap.add_argument("--limit", type=float, default=0.12, help="report: share of letters that may differ")
    args = ap.parse_args()
    args.work.mkdir(parents=True, exist_ok=True)
    sys.exit({"plan": cmd_plan, "synth": cmd_synth, "check": cmd_check, "report": cmd_report, "publish": cmd_publish, "sample": cmd_sample}[args.cmd](args))


if __name__ == "__main__":
    main()
