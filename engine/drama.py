#!/usr/bin/env python3
"""AI drama pipeline: Google only (Nano Banana images, Gemini Omni video, Gemini TTS voice).

Every command that costs money runs as a dry run first: it prints what it would
generate and an estimated cost. Nothing is sent to Google until you add --yes.

  python3 drama.py check                  check tools and that your API key is set (no API call)
  python3 drama.py status                 overview of all episodes
  python3 drama.py characters [--yes]     character reference sheets (keeps faces consistent)
  python3 drama.py images  EP01 [--yes]   one start-frame image per shot
  python3 drama.py video   EP01 [--yes]   one video clip per shot
  python3 drama.py voice   EP01 [--yes]   one voice file per dialogue line, per language (--lang hi)
  python3 drama.py prompts EP01           print prompts to paste into Flow / Gemini app by hand (free route)
  python3 drama.py assemble EP01          one finished 9:16 episode per language: EP01_final_en.mp4 ... (free)

Add --only S01,S03 to generate just some shots, --force to redo files that exist.
Standard library only; assemble needs ffmpeg and ffprobe.
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CONFIG = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
KEY_FILE = Path.home() / ".config" / "ai-drama" / "gemini.env"
API_URL = "https://generativelanguage.googleapis.com/v1beta/interactions"


# ---------------------------------------------------------------- helpers
def die(msg: str) -> None:
    print(f"ERROR: {msg}", file=sys.stderr)
    sys.exit(1)


def read_key_file() -> str:
    if not KEY_FILE.is_file():
        return ""
    for line in KEY_FILE.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line.startswith("GEMINI_API_KEY="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    return ""


def api_key() -> str:
    key = os.environ.get("GEMINI_API_KEY", "").strip() or read_key_file()
    if not key:
        die(f"GEMINI_API_KEY is not set. Put it in {KEY_FILE} (see README.md).")
    return key


def ep_dir(ep: str) -> Path:
    ep = ep.upper()
    if not ep.startswith("EP"):
        ep = f"EP{int(ep):02d}"
    d = ROOT / "episodes" / ep
    if not d.is_dir():
        die(f"episode folder {d} not found")
    return d


def load_shots(d: Path) -> dict:
    data = json.loads((d / "shots.json").read_text(encoding="utf-8"))
    if not data.get("shots"):
        die(f"{d.name}/shots.json has no shots yet. Ask Claude Code to write the episode first.")
    return data


def characters() -> dict:
    data = json.loads((ROOT / "series" / "characters.json").read_text(encoding="utf-8"))
    return {c["id"]: c for c in data.get("characters", [])}


def selected(shots: list, only: str | None) -> list:
    if not only:
        return shots
    want = {s.strip().upper() for s in only.split(",")}
    return [s for s in shots if s["id"].upper() in want]


def call_api(body: dict, timeout: int) -> dict:
    req = urllib.request.Request(
        API_URL,
        data=json.dumps(body).encode("utf-8"),
        method="POST",
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": api_key(),
            "Api-Revision": CONFIG.get("api_revision", "2026-05-20"),
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:  # noqa: S310
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        detail = e.read()[:600].decode("utf-8", "replace")
        die(f"Google API returned HTTP {e.code}: {detail}")
    except urllib.error.URLError as e:
        die(f"network error: {e.reason}")
    return {}


def find_media(resp: object, kind: str) -> bytes:
    """Return the first media block of the given type (image/video/audio) in an API response."""
    stack = [resp]
    while stack:
        node = stack.pop(0)
        if isinstance(node, dict):
            if node.get("type") == kind and isinstance(node.get("data"), str):
                return base64.b64decode(node["data"])
            if node.get("type") == kind and isinstance(node.get("uri"), str):
                req = urllib.request.Request(node["uri"], headers={"x-goog-api-key": api_key()})
                with urllib.request.urlopen(req, timeout=600) as r:  # noqa: S310
                    return r.read()
            stack.extend(node.values())
        elif isinstance(node, list):
            stack.extend(node)
    die(f"no {kind} in the API response (it may have been blocked by a safety filter)")
    return b""


def img_part(path: Path) -> dict:
    head = path.read_bytes()[:4]
    mime = "image/png" if head.startswith(b"\x89PNG") else "image/jpeg"
    return {"type": "image", "mime_type": mime, "data": base64.b64encode(path.read_bytes()).decode()}


def confirm(lines: list[str], cost: float, yes: bool) -> bool:
    print("\n".join(lines))
    print(f"\nEstimated cost: about ${cost:.2f} (rough, from prices in config.json; check Google's pricing page)")
    if not yes:
        print("DRY RUN: nothing was sent to Google. Re-run with --yes to generate.")
        return False
    return True


# ---------------------------------------------------------------- Vertex AI backend
def vertex() -> bool:
    return CONFIG.get("backend", "gemini_api") == "vertex"


def vertex_token() -> str:
    if not shutil.which("gcloud"):
        die("gcloud is not installed. See README.md, 'Vertex AI setup'.")
    r = subprocess.run(["gcloud", "auth", "application-default", "print-access-token"],
                       capture_output=True, text=True)
    if r.returncode != 0 or not r.stdout.strip():
        die("not signed in to Google Cloud. Run: gcloud auth application-default login")
    return r.stdout.strip()


def vertex_post(url: str, body: dict, timeout: int = 300) -> dict:
    import time
    data = json.dumps(body).encode("utf-8")
    for attempt in range(6):
        req = urllib.request.Request(url, data=data, method="POST",
                                     headers={"Content-Type": "application/json",
                                              "Authorization": f"Bearer {vertex_token()}"})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:  # noqa: S310
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 503) and attempt < 5:
                wait = 15 * (2 ** attempt)
                print(f"  Google is busy (HTTP {e.code}); retrying in {wait}s...", flush=True)
                time.sleep(wait)
                continue
            die(f"Vertex AI returned HTTP {e.code}: {e.read()[:800].decode('utf-8', 'replace')}")
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            reason = getattr(e, "reason", e)
            if attempt < 3:
                wait = 10 * (attempt + 1)
                print(f"  network problem ({reason}); retrying in {wait}s...", flush=True)
                time.sleep(wait)
                continue
            die(f"network error: {reason}")
    return {}


def vertex_model_url(model: str, location: str, method: str) -> str:
    project = CONFIG.get("vertex_project", "")
    if not project or project.startswith("YOUR"):
        die("set vertex_project in config.json to your Google Cloud project ID")
    host = "aiplatform.googleapis.com" if location == "global" else f"{location}-aiplatform.googleapis.com"
    return (f"https://{host}/v1/projects/{project}/locations/{location}"
            f"/publishers/google/models/{model}:{method}")


def inline_data(resp: dict) -> tuple[bytes, str]:
    for cand in resp.get("candidates", []):
        for part in cand.get("content", {}).get("parts", []):
            blob = part.get("inlineData") or part.get("inline_data")
            if blob and blob.get("data"):
                return base64.b64decode(blob["data"]), blob.get("mimeType", blob.get("mime_type", ""))
    die("no media in the Vertex AI response (it may have been blocked by a safety filter)")
    return b"", ""


def pcm_to_wav(pcm: bytes, rate: int = 24000) -> bytes:
    import io
    import wave
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm)
    return buf.getvalue()


def clip_seconds(requested: int) -> int:
    """Snap a shot length to what the video model accepts."""
    allowed = CONFIG.get("vertex_video_durations", [4, 6, 8]) if vertex() else list(range(3, 16))
    return min(allowed, key=lambda a: (abs(a - int(requested)), -a))


# ---------------------------------------------------------------- generators (both backends)
def as_png(data: bytes) -> bytes:
    """Vertex may return JPEG; store everything as real PNG (macOS sips, else ffmpeg)."""
    if data.startswith(b"\x89PNG"):
        return data
    import tempfile
    with tempfile.TemporaryDirectory() as tmp:
        src, dst = Path(tmp) / "in.jpg", Path(tmp) / "out.png"
        src.write_bytes(data)
        if shutil.which("sips"):
            subprocess.run(["sips", "-s", "format", "png", str(src), "--out", str(dst)], capture_output=True, check=True)
        else:
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), str(dst)], check=True)
        return dst.read_bytes()


def gen_image(prompt: str, refs: list[Path]) -> bytes:
    if vertex():
        parts = [{"inlineData": {"mimeType": img_part(p)["mime_type"], "data": img_part(p)["data"]}} for p in refs]
        body = {"contents": [{"role": "user", "parts": parts + [{"text": prompt}]}],
                "generationConfig": {"responseModalities": ["IMAGE"],
                                     "imageConfig": {"aspectRatio": "9:16", "imageSize": CONFIG["image_size"]}}}
        url = vertex_model_url(CONFIG["vertex_image_model"], CONFIG.get("vertex_image_location", "global"),
                               "generateContent")
        return as_png(inline_data(vertex_post(url, body))[0])
    body = {"model": CONFIG["image_model"],
            "input": [img_part(p) for p in refs] + [{"type": "text", "text": prompt}] if refs else prompt,
            "response_format": {"type": "image", "mime_type": "image/png",
                                "aspect_ratio": "9:16", "image_size": CONFIG["image_size"]}}
    return find_media(call_api(body, 300), "image")


def gen_video(prompt: str, start: Path | None, seconds: int, audio: bool | None = None) -> bytes:
    if vertex():
        import time
        model, loc = CONFIG["vertex_video_model"], CONFIG.get("vertex_video_location", "us-central1")
        instance: dict = {"prompt": prompt}
        if start is not None:
            instance["image"] = {"bytesBase64Encoded": img_part(start)["data"], "mimeType": img_part(start)["mime_type"]}
        body = {"instances": [instance],
                "parameters": {"aspectRatio": "9:16", "durationSeconds": seconds, "sampleCount": 1,
                               "resolution": CONFIG["vertex_video_resolution"],
                               "generateAudio": bool(CONFIG.get("vertex_video_audio", False)) if audio is None else audio,
                               "personGeneration": "allow_adult"}}
        op = vertex_post(vertex_model_url(model, loc, "predictLongRunning"), body)
        name = op.get("name") or die("Veo did not return an operation id")
        print(f"  Veo job started, waiting (usually 1-3 minutes)...", flush=True)
        poll = vertex_model_url(model, loc, "fetchPredictOperation")
        for _ in range(180):
            time.sleep(10)
            st = vertex_post(poll, {"operationName": name})
            if st.get("done"):
                if st.get("error"):
                    die(f"Veo failed: {st['error'].get('message', st['error'])}")
                resp = st.get("response", {})
                vids = resp.get("videos") or []
                if not vids:
                    die(f"Veo returned no video (filtered count: {resp.get('raiMediaFilteredCount', '?')}, "
                        f"reasons: {resp.get('raiMediaFilteredReasons', '?')})")
                if vids[0].get("bytesBase64Encoded"):
                    return base64.b64decode(vids[0]["bytesBase64Encoded"])
                die(f"Veo saved the video to {vids[0].get('gcsUri')} instead of returning it")
        die(f"Veo job timed out; operation: {name}")
    inp = [img_part(start), {"type": "text", "text": prompt}] if start is not None else prompt
    body = {"model": CONFIG["video_model"], "input": inp,
            "response_format": {"type": "video", "aspect_ratio": "9:16",
                                "resolution": CONFIG["video_resolution"], "duration": f"{seconds}s"}}
    return find_media(call_api(body, 1800), "video")


def gen_voice(text: str, voice: str) -> bytes:
    if vertex():
        body = {"contents": [{"role": "user", "parts": [{"text": text}]}],
                "generationConfig": {"responseModalities": ["AUDIO"],
                                     "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}}}}
        url = vertex_model_url(CONFIG["vertex_tts_model"], CONFIG.get("vertex_tts_location", "global"),
                               "generateContent")
        data, mime = inline_data(vertex_post(url, body))
        return data if data[:4] == b"RIFF" else pcm_to_wav(data)
    body = {"model": CONFIG["tts_model"],
            "input": [{"type": "user_input", "content": [{"type": "text", "text": text}]}],
            "response_format": {"type": "audio", "mime_type": "audio/wav"},
            "generation_config": {"speech_config": [{"voice": voice}]}}
    return find_media(call_api(body, 300), "audio")


def price_per_video_second() -> float:
    if vertex():
        key = "with_audio" if CONFIG.get("vertex_video_audio") else "silent"
        return CONFIG["vertex_price_per_video_second_usd"][key]
    return CONFIG["price_per_video_second_usd"]


def languages() -> list[str]:
    return CONFIG.get("languages", ["en"])


def line_text(line: dict, lang: str) -> str:
    t = line.get("text", "")
    if isinstance(t, dict):
        return t.get(lang) or t.get(languages()[0], "")
    return t


def pick_langs(arg: str | None) -> list[str]:
    if not arg or arg == "all":
        return languages()
    langs = [x.strip() for x in arg.split(",")]
    bad = [x for x in langs if x not in languages()]
    if bad:
        die(f"unknown language {bad}; config.json languages are {languages()}")
    return langs


def style_prefix() -> str:
    s = CONFIG.get("style", "")
    return f"{s} " if s else ""


def shot_refs(shot: dict) -> list[Path]:
    refs = []
    for cid in shot.get("characters", []):
        p = ROOT / "series" / "refs" / f"{cid}.png"
        if p.exists():
            refs.append(p)
    return refs


def who_desc(cid: str) -> str:
    """Short visual description used to tell Veo who is speaking, e.g. 'Meera, a 26-year-old South Asian woman'."""
    look = characters().get(cid, {}).get("look", cid)
    return ",".join(look.split(",")[:2]).strip()


def speaking_prompt(s: dict, lang: str) -> str:
    """Video prompt where Veo itself speaks the dialogue (real lip sync), in one language."""
    name = CONFIG.get("language_names", {}).get(lang, lang)
    text = f"{style_prefix()}{s['video_prompt']}"
    lines = []
    for l in s.get("dialogue", []):
        who = who_desc(l["speaker"])
        if l["speaker"] not in s.get("characters", []):
            who = f"An off-screen voice on the phone ({who.split(',')[0]})"
        how = f", {l['emotion']}" if l.get("emotion") else ""
        lines.append(f'{who} says in {name}{how}: "{line_text(l, lang)}"')
    if lines:
        text += " " + " Then ".join(lines) + f" Natural lip sync, spoken in {name}."
    return text + " Realistic ambient sound. No background music. No subtitles, no on-screen text."


def video_prompt(s: dict) -> str:
    text = f"{style_prefix()}{s['video_prompt']}"
    if s.get("dialogue") and CONFIG.get("video_speaks_dialogue"):
        text += " Dialogue: " + " ".join(f'{l["speaker"]} says: "{line_text(l, languages()[0])}"' for l in s["dialogue"])
    elif s.get("dialogue"):
        text += " Characters may move their lips; no music and no spoken words, ambient sound only."
    return text


# ---------------------------------------------------------------- commands
def cmd_check(_a) -> None:
    for tool in ("python3", "ffmpeg", "ffprobe"):
        where = shutil.which(tool)
        print(f"{tool:8} {'OK  ' + where if where else 'MISSING'}")
    if vertex():
        print(f"backend  Vertex AI, project={CONFIG.get('vertex_project')}")
        g = shutil.which("gcloud")
        print(f"gcloud   {'OK  ' + g if g else 'MISSING: brew install --cask google-cloud-sdk'}")
        if g:
            r = subprocess.run(["gcloud", "auth", "application-default", "print-access-token"],
                               capture_output=True, text=True)
            print(f"sign-in  {'OK' if r.returncode == 0 else 'NOT SIGNED IN: gcloud auth application-default login'}")
        print(f"models   image={CONFIG['vertex_image_model']}  video={CONFIG['vertex_video_model']}  "
              f"voice={CONFIG['vertex_tts_model']}")
    else:
        has = bool(os.environ.get("GEMINI_API_KEY")) or len(read_key_file()) > 10
        print(f"backend  Gemini API, key {'set' if has else 'NOT SET: edit ' + str(KEY_FILE)}")
        print(f"models   image={CONFIG['image_model']}  video={CONFIG['video_model']}  voice={CONFIG['tts_model']}")


def cmd_status(_a) -> None:
    for d in sorted((ROOT / "episodes").glob("EP*")):
        shots = json.loads((d / "shots.json").read_text(encoding="utf-8")).get("shots", [])
        if not shots:
            print(f"{d.name}: not written yet")
            continue
        imgs = sum((d / "images" / f"{s['id']}.png").exists() for s in shots)
        clips = sum((d / "clips" / f"{s['id']}.mp4").exists() for s in shots)
        secs = sum(int(s.get("duration", 0)) for s in shots)
        done = [g for g in languages() if (d / f"{d.name}_final_{g}.mp4").exists()]
        final = f"  FINAL: {','.join(done)}" if done else ""
        print(f"{d.name}: {len(shots)} shots, {secs}s planned, images {imgs}/{len(shots)}, clips {clips}/{len(shots)}{final}")


def cmd_characters(a) -> None:
    out = ROOT / "series" / "refs"
    out.mkdir(exist_ok=True)
    todo = [c for c in characters().values() if a.force or not (out / f"{c['id']}.png").exists()]
    if not todo:
        print("All character sheets exist (or no characters in series/characters.json).")
        return
    if not confirm([f"Character sheet {c['id']}: {c['name']}" for c in todo],
                   CONFIG["price_per_image_usd"] * len(todo), a.yes):
        return
    for c in todo:
        prompt = (f"{style_prefix()}Character reference sheet: full body front view and close-up of the face, "
                  f"plain light background, no text. {c['look']}")
        (out / f"{c['id']}.png").write_bytes(gen_image(prompt, []))
        print(f"saved series/refs/{c['id']}.png")


def cmd_images(a) -> None:
    d = ep_dir(a.episode)
    data = load_shots(d)
    (d / "images").mkdir(exist_ok=True)
    todo = [s for s in selected(data["shots"], a.only)
            if a.force or not (d / "images" / f"{s['id']}.png").exists()]
    if not todo:
        print("All images exist.")
        return
    lines = [f"{d.name} {s['id']}: start frame, character refs={[p.stem for p in shot_refs(s)]}" for s in todo]
    if not confirm(lines, CONFIG["price_per_image_usd"] * len(todo), a.yes):
        return
    for s in todo:
        text = f"{style_prefix()}Vertical 9:16 film still. {s['image_prompt']} No text, no subtitles, no logo."
        (d / "images" / f"{s['id']}.png").write_bytes(gen_image(text, shot_refs(s)))
        print(f"saved {d.name}/images/{s['id']}.png")


def cmd_video(a) -> None:
    d = ep_dir(a.episode)
    data = load_shots(d)
    speak = getattr(a, "speak", None)
    if speak and speak not in languages():
        die(f"--speak must be one of {languages()}")
    cdir = d / (f"clips_speak_{speak}" if speak else "clips")
    cdir.mkdir(exist_ok=True)
    todo = [s for s in selected(data["shots"], a.only)
            if a.force or not (cdir / f"{s['id']}.mp4").exists()]
    if not todo:
        print("All clips exist.")
        return
    no_frame = [s["id"] for s in todo if not (d / "images" / f"{s['id']}.png").exists()]
    if no_frame and not getattr(a, "text_only", False):
        die(f"missing start frames for {', '.join(no_frame)}: run `images {d.name}` first "
            "(or add --text-only to make those clips without one; faces will not match)")
    secs = sum(clip_seconds(s["duration"]) for s in todo)
    lines = [f"{d.name} {s['id']}: {clip_seconds(s['duration'])}s, start frame "
             f"{'yes' if (d / 'images' / (s['id'] + '.png')).exists() else 'NO (text only)'}" for s in todo]
    res = CONFIG["vertex_video_resolution"] if vertex() else CONFIG["video_resolution"]
    model = CONFIG["vertex_video_model"] if vertex() else CONFIG["video_model"]
    audio = (" with audio" if (speak or CONFIG.get("vertex_video_audio")) else " silent") if vertex() else ""
    if speak:
        audio += f", characters speak {speak} on screen"
    lines.append(f"Total {secs}s of video, {model}, {res}{audio}")
    rate = CONFIG["vertex_price_per_video_second_usd"]["with_audio"] if (speak and vertex()) else price_per_video_second()
    if not confirm(lines, rate * secs, a.yes):
        return
    for s in todo:
        start = d / "images" / f"{s['id']}.png"
        prompt = speaking_prompt(s, speak) if speak else video_prompt(s)
        data = gen_video(prompt, start if start.exists() else None, clip_seconds(s["duration"]),
                         audio=True if speak else None)
        (cdir / f"{s['id']}.mp4").write_bytes(data)
        print(f"saved {d.name}/{cdir.name}/{s['id']}.mp4")


def cmd_voice(a) -> None:
    d = ep_dir(a.episode)
    data, chars = load_shots(d), characters()
    todo = []
    for lang in pick_langs(a.lang):
        (d / "voice" / lang).mkdir(parents=True, exist_ok=True)
        for s in selected(data["shots"], a.only):
            for i, line in enumerate(s.get("dialogue", []), 1):
                out = d / "voice" / lang / f"{s['id']}_{i:02d}.wav"
                if a.force or not out.exists():
                    todo.append((lang, line, out))
    if not todo:
        print("No voice lines to generate.")
        return
    total_chars = sum(len(line_text(l, g)) for g, l, _ in todo)
    lines = [f"{g}/{o.name}: {l['speaker']}: {line_text(l, g)[:60]}" for g, l, o in todo]
    if not confirm(lines, CONFIG["price_per_1k_voice_chars_usd"] * total_chars / 1000, a.yes):
        return
    for lang, line, out in todo:
        voice = chars.get(line["speaker"], {}).get("voice", CONFIG["default_voice"])
        # Only the line itself: Gemini TTS reads any stage directions aloud.
        text = line_text(line, lang)
        out.write_bytes(gen_voice(text, voice))
        print(f"saved {d.name}/voice/{lang}/{out.name}")


def cmd_prompts(a) -> None:
    d = ep_dir(a.episode)
    data = load_shots(d)
    print(f"# {d.name}: {data.get('title', '')}\n"
          f"# Free route: paste these into Google Flow or the Gemini app, download each clip,\n"
          f"# save it as episodes/{d.name}/clips/<shot id>.mp4, then run: python3 drama.py assemble {d.name}\n")
    for s in data["shots"]:
        print(f"## {s['id']} ({s['duration']}s, vertical 9:16)\n"
              f"IMAGE: {style_prefix()}{s['image_prompt']}\nVIDEO: {video_prompt(s)}\n")


def probe_duration(p: Path) -> float:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)],
                         capture_output=True, text=True, check=True).stdout.strip()
    return float(out)


def has_audio(p: Path) -> bool:
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index",
                          "-of", "csv=p=0", str(p)], capture_output=True, text=True).stdout.strip()
    return bool(out)


def srt_time(t: float) -> str:
    ms = int(round(t * 1000))
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"


def cmd_assemble(a) -> None:
    if getattr(a, "speak", None):
        assemble_one(a, a.speak, speak=True)
        return
    dub = getattr(a, "dub_from", None)
    if dub and dub not in languages():
        die(f"--dub-from must be one of {languages()}")
    for lang in pick_langs(a.lang):
        assemble_one(a, lang, dub_from=dub)


def assemble_one(a, lang: str, speak: bool = False, dub_from: str | None = None) -> None:
    """speak: Veo's own lip-synced clips. dub_from: another language's speaking clips with their
    speech muted under this language's voices (no extra video cost). Neither: shared silent clips + voices."""
    d = ep_dir(a.episode)
    data = load_shots(d)
    w, h = CONFIG["output_width"], CONFIG["output_height"]
    cdir = d / (f"clips_speak_{lang}" if speak else f"clips_speak_{dub_from}" if dub_from else "clips")
    work = d / "build" / (f"speak_{lang}" if speak else f"dub_{lang}" if dub_from else lang)
    work.mkdir(parents=True, exist_ok=True)
    missing = [s["id"] for s in data["shots"] if not (cdir / f"{s['id']}.mp4").exists()]
    if missing:
        die(f"missing clips: {', '.join(missing)} (run video, or save clips from Flow into {d.name}/clips/)")
    parts, subs, t = [], [], 0.0
    for s in data["shots"]:
        clip = cdir / f"{s['id']}.mp4"
        dur = probe_duration(clip)
        vdir = d / "voice" / lang
        voices = [] if speak else (sorted(vdir.glob(f"{s['id']}_*.wav")) if vdir.is_dir() else [])
        if speak and s.get("dialogue"):
            # Veo speaks the lines; spread the subtitles over the shot by text length.
            texts = [line_text(l, lang) for l in s["dialogue"]]
            total = sum(len(x) for x in texts) or 1
            c0 = t + 0.3
            for x in texts:
                span = (dur - 0.5) * len(x) / total
                subs.append((c0, c0 + span, x))
                c0 += span
        cmd = ["ffmpeg", "-y", "-v", "error", "-i", str(clip)]
        for v in voices:
            cmd += ["-i", str(v)]
        if has_audio(clip):
            base = "[0:a]"
        else:
            cmd += ["-f", "lavfi", "-t", f"{dur}", "-i", "anullsrc=r=48000:cl=stereo"]
            base = f"[{len(voices) + 1}:a]"
        filters = [f"[0:v]scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},"
                   f"fps=30,format=yuv420p,setsar=1[v]"]
        # Dubbed: the clip's own audio is speech in another language, so mute it under the voices.
        bg_vol = (0.0 if dub_from else CONFIG["clip_audio_volume_under_voice"]) if voices else 1.0
        filters.append(f"{base}aresample=48000,aformat=channel_layouts=stereo,volume={bg_vol}[bg]")
        mix, cursor = ["[bg]"], 0.3  # voice lines play one after another, 0.3s after the cut
        # If the lines don't fit the shot, speed them up a little (max 1.35x) instead of cutting them off.
        need = 0.3 + sum(probe_duration(v) for v in voices) + 0.2 * max(0, len(voices) - 1)
        tempo = min(1.35, need / (dur - 0.2)) if voices and need > dur - 0.2 else 1.0
        if tempo > 1.0:
            print(f"  {s['id']} ({lang}): speeding voice up {tempo:.2f}x to fit {dur:.0f}s")
        dialogue = s.get("dialogue", [])
        for i, v in enumerate(voices, 1):
            line = dialogue[i - 1] if i - 1 < len(dialogue) else {"speaker": "", "text": ""}
            start = max(cursor, float(line.get("at", 0)))
            ms = int(start * 1000)
            filters.append(f"[{i}:a]aresample=48000,aformat=channel_layouts=stereo,atempo={tempo:.3f},adelay={ms}|{ms}[v{i}]")
            mix.append(f"[v{i}]")
            vd = probe_duration(v) / tempo
            if start + vd > dur + 0.05:
                print(f"warning: {s['id']} line {i} runs past the end of the clip ({start + vd:.1f}s > {dur:.1f}s)")
            subs.append((t + start, t + min(start + vd, dur), line_text(line, lang)))
            cursor = start + vd + 0.2
        filters.append(f"{''.join(mix)}amix=inputs={len(mix)}:duration=first:normalize=0[a]")
        out = work / f"{s['id']}.mp4"
        cmd += ["-filter_complex", ";".join(filters), "-map", "[v]", "-map", "[a]", "-t", f"{dur}",
                "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-c:a", "aac", "-b:a", "192k", str(out)]
        subprocess.run(cmd, check=True)
        parts.append(out)
        t += dur
    lst = work / "list.txt"
    lst.write_text("".join(f"file '{p.name}'\n" for p in parts), encoding="utf-8")
    final = d / (f"{d.name}_final_{lang}_v2.mp4" if speak else f"{d.name}_final_{lang}_dub.mp4" if dub_from
                 else f"{d.name}_final_{lang}.mp4")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", str(lst),
                    "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
                    str(final)], check=True)
    final.with_suffix(".srt").write_text(
        "".join(f"{i}\n{srt_time(a0)} --> {srt_time(a1)}\n{txt}\n\n" for i, (a0, a1, txt) in enumerate(subs, 1)),
        encoding="utf-8")
    print(f"done: {final.relative_to(ROOT)} ({t:.1f}s) + subtitles {final.with_suffix('.srt').name}")
    if abs(t - CONFIG["episode_seconds"]) > 5:
        print(f"note: episode is {t:.0f}s long; target is {CONFIG['episode_seconds']}s")


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("check").set_defaults(fn=cmd_check)
    sub.add_parser("status").set_defaults(fn=cmd_status)
    c = sub.add_parser("characters")
    c.add_argument("--yes", action="store_true")
    c.add_argument("--force", action="store_true")
    c.set_defaults(fn=cmd_characters)
    for name, fn in (("images", cmd_images), ("video", cmd_video), ("voice", cmd_voice)):
        s = sub.add_parser(name)
        if name == "voice":
            s.add_argument("--lang", help="en, hi, ne, or a list like en,hi (default: all)")
        if name == "video":
            s.add_argument("--speak", help="language the characters speak on screen (real lip sync, with audio), e.g. hi")
            s.add_argument("--text-only", action="store_true", help="allow clips without a start frame")
        s.add_argument("episode")
        s.add_argument("--only")
        s.add_argument("--yes", action="store_true")
        s.add_argument("--force", action="store_true")
        s.set_defaults(fn=fn)
    for name, fn in (("prompts", cmd_prompts), ("assemble", cmd_assemble)):
        s = sub.add_parser(name)
        if name == "assemble":
            s.add_argument("--lang", help="en, hi, ne, or a list like en,hi (default: all)")
            s.add_argument("--speak", help="assemble the clips where characters speak this language (v2)")
            s.add_argument("--dub-from", help="dub: use the clips where characters speak this other language, "
                                               "muted under the --lang voices (no extra video cost)")
        s.add_argument("episode")
        s.set_defaults(fn=fn)
    a = p.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
