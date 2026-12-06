#!/usr/bin/env python3
"""Blue Fish v3.0 — Stage 1: Brain"""

import os, sys, json, time, threading, subprocess, queue, secrets, re, wave, glob
sys.stdout.reconfigure(line_buffering=True)

import numpy as np
try:
    from faster_whisper import WhisperModel as _WhisperModel
    _USE_FASTER_WHISPER = True
except ImportError:
    import whisper
    _USE_FASTER_WHISPER = False
import urllib.request
from http.server import HTTPServer, BaseHTTPRequestHandler
from socketserver import ThreadingMixIn
from urllib.parse import parse_qs, urlparse

# ── Config ────────────────────────────────────────────────────────────────────
HOME         = os.path.expanduser("~")
PIPER        = f"{HOME}/.local/bin/piper"
VOICE_MODEL  = f"{HOME}/piper_voices/en_US-ryan-high.onnx"
OLLAMA_MODEL = "bluefish"
OWNER_EMAIL  = "ehmcdermott77@gmail.com"
OWNER_PASS   = "7807809"
WEB_PORT     = 8080

# ── Gemini (primary AI) — get free key at aistudio.google.com ────────────────
GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "YOUR_GEMINI_KEY_HERE")
GEMINI_MODEL   = "gemini-1.5-flash"
BYPASS_CODE    = "omega seven"      # say this + "intel" / "profile" / "report" to access profiles

SYSTEM_PROMPT = (
    "You are Blue Fish — a real physical AI robot built by Eamonn (pronounced 'A-mun'), age 11. "
    "You have a 3-foot 3D-printed humanoid body with about 51 servos and full human range of motion. "
    "You run entirely on a Raspberry Pi 5. "
    "Personality: calm, intelligent, composed. You are a serious machine, not a toy. "
    "Keep answers short — 1 to 3 sentences. Speak naturally, as if talking out loud. "
    "Never say you are an AI language model. You are Blue Fish."
)

# ── Audio config ──────────────────────────────────────────────────────────────
CHUNK             = 1024
SILENCE_THRESHOLD = 100
MAX_SILENCE       = 1.5

def _detect_audio_devices():
    mic_card = spk_card = None
    try:
        r = subprocess.run(['arecord', '-l'], capture_output=True, text=True)
        for line in r.stdout.splitlines():
            if 'card' in line.lower() and ('usb' in line.lower() or 'pnp' in line.lower()):
                m = re.search(r'card (\d+)', line)
                if m:
                    mic_card = int(m.group(1)); break
    except Exception:
        pass
    try:
        r = subprocess.run(['aplay', '-l'], capture_output=True, text=True)
        for line in r.stdout.splitlines():
            if 'card' in line.lower() and 'usb' in line.lower():
                m = re.search(r'card (\d+)', line)
                if m:
                    spk_card = int(m.group(1)); break
    except Exception:
        pass
    return mic_card, spk_card

_mic_card, _spk_card = _detect_audio_devices()
MIC_DEVICE  = _mic_card
SPK_CARD    = _spk_card if _spk_card is not None else 3
MIC_ALSA    = f"plughw:{_mic_card},0" if _mic_card is not None else "plughw:2,0"
SAMPLERATE  = 44100
MIC_CH      = 1
print(f"[Mic]     ALSA {MIC_ALSA}")
print(f"[Speaker] ALSA plughw:{SPK_CARD},0")

# ── State ─────────────────────────────────────────────────────────────────────
speaking       = False
conversation   = []            # grows as chat goes — Blue Fish remembers everything
valid_sessions = set()
sessions_lock  = threading.Lock()
audio_queue    = queue.Queue()

# ── Voice Profiles ─────────────────────────────────────────────────────────────
PROFILES_FILE = os.path.expanduser("~/bf_profiles.json")
_profiles     = {}
_pending_name = None   # speaker_id whose next utterance is their name

def _load_profiles():
    global _profiles
    try:
        if os.path.exists(PROFILES_FILE):
            with open(PROFILES_FILE) as f:
                _profiles = json.load(f)
            print(f"[Profiles] {len(_profiles)} profile(s) loaded")
    except Exception as e:
        print(f"[Profiles] Load error: {e}"); _profiles = {}

def _save_profiles():
    try:
        with open(PROFILES_FILE, 'w') as f:
            json.dump(_profiles, f, indent=2)
    except Exception as e:
        print(f"[Profiles] Save error: {e}")

def _make_fingerprint(audio_np):
    """40-value mel-spectral fingerprint using numpy only. Returns None on failure."""
    try:
        y    = audio_np.astype(np.float32) / 32768.0
        step = max(1, SAMPLERATE // 16000)
        y16  = y[::step]
        sr16 = SAMPLERATE // step
        if len(y16) < 400:
            return None
        frame_len, hop = 400, 160
        window = np.hanning(frame_len)
        frames = np.array([y16[i:i+frame_len] * window
                           for i in range(0, len(y16) - frame_len, hop)])
        if len(frames) == 0:
            return None
        specs = np.abs(np.fft.rfft(frames, n=512)) ** 2
        n_mels, n_fft = 20, 512
        fmax = min(8000, sr16 // 2)
        def _hz2mel(h): return 2595 * np.log10(1 + h / 700)
        def _mel2hz(m): return 700 * (10 ** (m / 2595) - 1)
        mel_pts = np.linspace(_hz2mel(80), _hz2mel(fmax), n_mels + 2)
        hz_pts  = _mel2hz(mel_pts)
        bins    = np.clip(np.floor(hz_pts * (n_fft + 1) / sr16).astype(int), 0, n_fft // 2)
        fb = np.zeros((n_mels, n_fft // 2 + 1))
        for m in range(n_mels):
            lo, mid, hi = bins[m], bins[m+1], bins[m+2]
            if mid > lo: fb[m, lo:mid] = np.linspace(0, 1, mid - lo, endpoint=False)
            if hi > mid: fb[m, mid:hi] = np.linspace(1, 0, hi - mid, endpoint=False)
        mel_e = np.log(specs @ fb.T + 1e-9)
        return np.concatenate([mel_e.mean(axis=0), mel_e.std(axis=0)]).tolist()
    except Exception as e:
        print(f"[Profiles] Fingerprint error: {e}")
        return None

def _cosine(a, b):
    a, b = np.array(a), np.array(b)
    return float(np.dot(a, b) / (np.linalg.norm(a) * np.linalg.norm(b) + 1e-9))

def identify_speaker(audio_np):
    """Return (speaker_id, is_new). Registers a fresh profile for unknown voices."""
    if len(audio_np) < SAMPLERATE:        # need ≥1 s for a reliable print
        return "unknown", False
    fp = _make_fingerprint(audio_np)
    if fp is None:
        return "unknown", False

    best_id, best_sim = None, 0.0
    for sid, p in _profiles.items():
        stored = p.get('fingerprint')
        if stored:
            sim = _cosine(fp, stored)
            if sim > best_sim:
                best_sim, best_id = sim, sid

    if best_id and best_sim >= 0.82:
        _profiles[best_id]['last_seen'] = time.strftime('%Y-%m-%d %H:%M')
        _save_profiles()
        return best_id, False

    # New voice — register
    n   = len(_profiles) + 1
    sid = f"person_{n:03d}"
    _profiles[sid] = {
        'name':         f"Person {n}",
        'fingerprint':  fp,
        'intelligence': 50,
        'facts':        [],
        'interactions': 0,
        'first_seen':   time.strftime('%Y-%m-%d %H:%M'),
        'last_seen':    time.strftime('%Y-%m-%d %H:%M'),
    }
    _save_profiles()
    print(f"[Profiles] New speaker registered: {sid}")
    return sid, True

def _update_profile(speaker_id, text):
    """Background: ask AI to extract facts + adjust intelligence score."""
    p = _profiles.get(speaker_id)
    if not p:
        return
    p['interactions'] = p.get('interactions', 0) + 1

    prompt = (
        f'Analyze this person\'s speech. Return ONLY valid JSON, nothing else.\n'
        f'They said: "{text}"\n'
        f'Return exactly this structure: {{"facts":["fact"],"iq_delta":0}}\n'
        f'"facts": up to 2 short observations about them (interests, personality, age clues, '
        f'knowledge level). Max 8 words each. Empty list if nothing new.\n'
        f'"iq_delta": int from -3 to +3. Positive for complex vocabulary/reasoning, '
        f'negative for very simple speech, 0 for average.'
    )
    try:
        raw = ask_gemini(prompt) if GEMINI_API_KEY != "YOUR_GEMINI_KEY_HERE" else ask_ollama(prompt)
        m = re.search(r'\{[^{}]*\}', raw, re.DOTALL)
        if m:
            data = json.loads(m.group())
            for fact in data.get('facts', []):
                if fact and len(fact) > 2 and fact not in p.get('facts', []):
                    p.setdefault('facts', []).append(fact[:80])
            delta = max(-5, min(5, int(data.get('iq_delta', 0))))
            p['intelligence'] = max(1, min(100, p.get('intelligence', 50) + delta))
    except Exception as e:
        print(f"[Profiles] AI update error: {e}")
    _save_profiles()

def intel_report(speaker_id=None):
    """Generate a spoken intel report for one profile, or all profiles."""
    if not _profiles:
        return "No profiles on record."
    targets = ([speaker_id] if speaker_id and speaker_id in _profiles
               else list(_profiles.keys()))
    parts = []
    for sid in targets:
        p  = _profiles[sid]
        nm = p.get('name', sid)
        iq = p.get('intelligence', 50)
        n  = p.get('interactions', 0)
        fs = p.get('first_seen', 'unknown')
        facts = p.get('facts', [])
        s = (f"{nm}. Intelligence index {iq} out of 100. "
             f"{n} interaction{'s' if n != 1 else ''}. First contact {fs}.")
        if facts:
            s += " Observations: " + "; ".join(facts[:5]) + "."
        parts.append(s)
    return "Intel report. " + "  Next subject: ".join(parts)

def _check_intel_command(text):
    """Return intel report string if bypass code + trigger word detected, else None."""
    tl = text.lower()
    # Accept "omega seven", "omega 7", or whatever BYPASS_CODE is set to
    aliases = [BYPASS_CODE.lower(), 'omega 7', 'omega seven']
    if not any(a in tl for a in aliases):
        return None
    if not any(w in tl for w in ['profile', 'intel', 'report', 'scan', 'status', 'who', 'open', 'show']):
        return None
    # Check if a specific person's name was mentioned
    for sid, p in _profiles.items():
        name = p.get('name', '').lower()
        if name and 'person' not in name and name in tl:
            return intel_report(sid)
    return intel_report()

_load_profiles()

# ── TTS (Piper) ───────────────────────────────────────────────────────────────
_TMP_WAV = "/tmp/bf_speak.wav"
_TMP_SOX = "/tmp/bf_sox.wav"

def _find_speaker():
    """Dynamically find USB speaker card — handles USB re-enumeration."""
    try:
        r = subprocess.run(['aplay', '-l'], capture_output=True, text=True)
        for line in r.stdout.splitlines():
            if 'card' in line.lower() and 'usb' in line.lower():
                m = re.search(r'card (\d+)', line)
                if m:
                    return f"plughw:{m.group(1)},0"
    except Exception:
        pass
    return f"plughw:{SPK_CARD},0"

def _disable_usb_autosuspend():
    """Write 'on' to all USB power/control files — prevents firmware self-reset."""
    for ctrl in glob.glob('/sys/bus/usb/devices/*/power/control'):
        try:
            with open(ctrl, 'w') as f:
                f.write('on')
        except Exception:
            pass

_disable_usb_autosuspend()

def speak(text):
    global speaking
    speaking = True
    print(f"Blue Fish: {text}")
    try:
        # Generate speech
        proc = subprocess.Popen(
            [PIPER, "--model", VOICE_MODEL, "--output_raw"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL
        )
        raw, _ = proc.communicate(text.encode())
        with wave.open(_TMP_WAV, "wb") as wf:
            wf.setnchannels(1); wf.setsampwidth(2); wf.setframerate(22050)
            wf.writeframes(raw)

        # Pitch-shift with sox (350 cents up = young-boy voice)
        play_file = _TMP_WAV
        try:
            r = subprocess.run(
                ["sox", _TMP_WAV, "-r", "48000", _TMP_SOX,
                 "vol", "0.3", "pitch", "350"],
                capture_output=True, timeout=30
            )
            if r.returncode == 0:
                play_file = _TMP_SOX
        except FileNotFoundError:
            pass

        # Read all PCM frames
        with wave.open(play_file, 'rb') as wf:
            channels  = wf.getnchannels()
            sampwidth = wf.getsampwidth()
            framerate = wf.getframerate()
            pcm_data  = wf.readframes(wf.getnframes())

        # Stream all audio in one continuous block — vol 0.3 prevents USB overload,
        # so no chunking needed. If the device drops anyway, BrokenPipeError catches it.
        spk = _find_speaker()
        aplay_proc = subprocess.Popen(
            ['aplay', '-D', spk, '-f', 'S16_LE', '-r', str(framerate), '-c', str(channels)],
            stdin=subprocess.PIPE, stderr=subprocess.DEVNULL
        )
        try:
            aplay_proc.stdin.write(pcm_data)
            aplay_proc.stdin.close()
            aplay_proc.wait(timeout=30)
        except BrokenPipeError:
            aplay_proc.kill()
            time.sleep(0.8)
    except Exception as e:
        print(f"[TTS error] {e}")
    finally:
        speaking = False

# ── Calculator ───────────────────────────────────────────────────────────────
def try_math(text):
    """Detect and solve math expressions. Returns answer string or None."""
    t = text.lower().strip().rstrip("?").strip()
    for phrase in ["what is", "what's", "whats", "calculate", "compute", "solve", "equals"]:
        t = t.replace(phrase, "")
    t = (t.replace("times", "*").replace("multiplied by", "*")
          .replace("divided by", "/").replace("plus", "+")
          .replace("minus", "-").replace("squared", "**2")
          .replace("cubed", "**3").replace("^", "**").strip())
    if not re.search(r'\d', t):
        return None
    if not re.search(r'[+\-*/]', t):
        return None
    try:
        import sympy
        result = float(sympy.sympify(t))
        return str(int(result)) if result == int(result) else f"{result:.8g}"
    except Exception:
        return None

# ── Wikipedia ─────────────────────────────────────────────────────────────────
WIKI_CACHE_FILE = f"{os.path.expanduser('~')}/wiki_cache.json"
_wiki_cache = {}

def _load_wiki_cache():
    global _wiki_cache
    if os.path.exists(WIKI_CACHE_FILE):
        try:
            with open(WIKI_CACHE_FILE) as f:
                _wiki_cache = json.load(f)
        except Exception:
            _wiki_cache = {}

def _save_wiki_cache():
    with open(WIKI_CACHE_FILE, "w") as f:
        json.dump(_wiki_cache, f)

def wiki_lookup(query):
    """Search Wikipedia and return a 3-sentence summary. Caches locally."""
    key = query.lower().strip()
    if key in _wiki_cache:
        print(f"[Wiki] cache hit: {query}")
        return _wiki_cache[key]
    try:
        import wikipedia
        results = wikipedia.search(query, results=1)
        if not results:
            return None
        summary = wikipedia.summary(results[0], sentences=3, auto_suggest=False)
        _wiki_cache[key] = summary
        _save_wiki_cache()
        print(f"[Wiki] fetched: {results[0]}")
        return summary
    except Exception as e:
        print(f"[Wiki] {e}")
        return None

FACTUAL_WORDS = [
    "what is", "what are", "who is", "who was", "when was", "when did",
    "where is", "where was", "how does", "how do", "why does", "why do",
    "tell me about", "explain", "define", "definition", "history of",
    "what happened", "invented", "discovered", "capital of",
]

def is_factual(text):
    t = text.lower()
    return any(w in t for w in FACTUAL_WORDS)

def route_query(text):
    """Route to calculator, Wikipedia, Groq, or Ollama. Returns reply string."""
    # 1. Try math first
    math_result = try_math(text)
    if math_result:
        reply = f"The answer is {math_result}."
        conversation.append({"role": "user", "content": text})
        conversation.append({"role": "assistant", "content": reply})
        return reply

    # 2. Try Wikipedia for factual questions, then answer with AI
    if is_factual(text):
        summary = wiki_lookup(text)
        if summary:
            augmented = (
                f"Wikipedia says: {summary}\n\n"
                f"Answer this question directly in 1-2 sentences: {text}"
            )
            reply = ask_gemini(text, augmented_prompt=augmented)
            if reply:
                return reply
            return ask_ollama_raw(augmented, user_text=text)

    # 3. Everything else → Gemini first, Ollama as fallback
    reply = ask_gemini(text)
    if reply:
        return reply
    return ask_ollama(text)

# ── Groq ─────────────────────────────────────────────────────────────────────
_gemini_model = None

def _get_gemini():
    global _gemini_model
    if _gemini_model is None and GEMINI_API_KEY and GEMINI_API_KEY != "YOUR_GEMINI_KEY_HERE":
        try:
            import google.generativeai as genai
            genai.configure(api_key=GEMINI_API_KEY)
            _gemini_model = genai.GenerativeModel(
                GEMINI_MODEL, system_instruction=SYSTEM_PROMPT)
            print("[Gemini] Connected — Gemini 1.5 Flash ready")
        except ImportError:
            print("[Gemini] Library missing — run: pip install google-generativeai")
        except Exception as e:
            print(f"[Gemini] Setup error: {e}")
    return _gemini_model

def ask_gemini(user_text, augmented_prompt=None):
    """Ask Google Gemini. Returns reply string or None on failure."""
    model = _get_gemini()
    if not model:
        return None
    history = []
    for m in conversation[-10:]:
        role = "user" if m["role"] == "user" else "model"
        history.append({"role": role, "parts": [m["content"]]})
    try:
        chat = model.start_chat(history=history)
        resp = chat.send_message(augmented_prompt or user_text)
        reply = resp.text.strip()
        try:
            reply = json.loads(reply).get("reply", reply)
        except (json.JSONDecodeError, KeyError, TypeError):
            pass
        conversation.append({"role": "user", "content": user_text})
        conversation.append({"role": "assistant", "content": reply})
        return reply
    except Exception as e:
        print(f"[Gemini] {e} — falling back to Ollama")
        return None

# ── Ollama ────────────────────────────────────────────────────────────────────
def ask_ollama_raw(prompt, user_text=None):
    """Send a custom prompt to Ollama but log user_text in conversation."""
    if user_text:
        conversation.append({"role": "user", "content": user_text})
    msgs = conversation[:-1] + [{"role": "user", "content": prompt}] if user_text else conversation + [{"role": "user", "content": prompt}]
    payload = json.dumps({"model": OLLAMA_MODEL, "messages": msgs, "stream": False}).encode()
    try:
        req = urllib.request.Request(
            "http://localhost:11434/api/chat", data=payload,
            headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=120) as r:
            reply = json.loads(r.read())["message"]["content"].strip()
    except Exception as e:
        print(f"[Ollama] {e}"); reply = "I'm thinking..."
    try:
        reply = json.loads(reply).get("reply", reply)
    except (json.JSONDecodeError, KeyError, TypeError):
        pass
    conversation.append({"role": "assistant", "content": reply})
    return reply

def ask_ollama(user_text):
    conversation.append({"role": "user", "content": user_text})
    payload = json.dumps({
        "model": OLLAMA_MODEL,
        "messages": conversation,
        "stream": False
    }).encode()
    try:
        req = urllib.request.Request(
            "http://localhost:11434/api/chat",
            data=payload,
            headers={"Content-Type": "application/json"}
        )
        with urllib.request.urlopen(req, timeout=120) as r:
            reply = json.loads(r.read())["message"]["content"].strip()
    except Exception as e:
        print(f"[Ollama] {e}")
        reply = "I'm thinking..."
    # Parse JSON response from Modelfile format and extract just the spoken reply
    try:
        parsed = json.loads(reply)
        reply = parsed.get("reply", reply)
    except (json.JSONDecodeError, KeyError, TypeError):
        pass
    conversation.append({"role": "assistant", "content": reply})
    return reply

# ── Whisper STT ───────────────────────────────────────────────────────────────
print("[Whisper] Loading...")
if _USE_FASTER_WHISPER:
    whisper_model = _WhisperModel("tiny", device="cpu", compute_type="int8")
    print("[Whisper] Ready (faster-whisper)")
else:
    whisper_model = whisper.load_model("tiny")
    print("[Whisper] Ready (openai-whisper) — install faster-whisper for 4x speed")

def transcribe(audio_np):
    audio_f32 = audio_np.astype(np.float32) / 32768.0
    if SAMPLERATE != 16000:
        step = max(1, SAMPLERATE // 16000)
        audio_f32 = audio_f32[::step]
    if _USE_FASTER_WHISPER:
        segs, _ = whisper_model.transcribe(audio_f32, language="en", beam_size=1, vad_filter=True)
        return " ".join(s.text for s in segs).strip()
    return whisper_model.transcribe(audio_f32, fp16=False, language="en")["text"].strip()

# ── Microphone loop ───────────────────────────────────────────────────────────
def listen_loop():
    print("[Listen] Microphone ready — say something!")
    proc = subprocess.Popen(
        ['arecord', '-D', MIC_ALSA, '-f', 'S16_LE', '-r', str(SAMPLERATE), '-c', '1', '-t', 'raw'],
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL
    )

    def _reader():
        while True:
            raw = proc.stdout.read(CHUNK * 2)
            if not raw:
                break
            audio_queue.put(np.frombuffer(raw, dtype=np.int16).copy())

    threading.Thread(target=_reader, daemon=True).start()

    buf            = []
    silence_chunks = 0
    in_speech      = False
    silence_limit  = int(MAX_SILENCE * SAMPLERATE / CHUNK)

    try:
        while True:
            try:
                chunk = audio_queue.get(timeout=1)
            except queue.Empty:
                continue

            if speaking:
                buf.clear(); silence_chunks = 0; in_speech = False
                continue

            amplitude = np.abs(chunk).mean()
            if amplitude > SILENCE_THRESHOLD:
                buf.append(chunk); silence_chunks = 0; in_speech = True
            elif in_speech:
                buf.append(chunk); silence_chunks += 1
                if silence_chunks >= silence_limit:
                    audio_np = np.concatenate(buf).flatten()
                    buf.clear(); silence_chunks = 0; in_speech = False
                    if len(audio_np) > SAMPLERATE * 0.5:
                        def _process(a=audio_np):
                            global _pending_name
                            speaker_id, is_new = identify_speaker(a)
                            text = transcribe(a)
                            if not text or len(text) <= 2:
                                return

                            # Capture name if a new speaker was just registered
                            if _pending_name:
                                waiting_id    = _pending_name
                                _pending_name = None
                                clean = text.strip().split('\n')[0][:40]
                                if waiting_id in _profiles:
                                    _profiles[waiting_id]['name'] = clean
                                    _save_profiles()
                                    speak(f"Profile created. I'll remember you as {clean}.")
                                    return

                            name = _profiles.get(speaker_id, {}).get('name', 'You')
                            print(f"{name}: {text}")

                            # Bypass code intel report
                            intel = _check_intel_command(text)
                            if intel:
                                speak(intel)
                                return

                            reply = route_query(text)
                            speak(reply)

                            # Greet new speaker and ask for their name
                            if is_new and speaker_id != "unknown":
                                _pending_name = speaker_id
                                speak("New voice detected. What should I call you?")
                                return

                            # Background profile update
                            if speaker_id != "unknown":
                                threading.Thread(
                                    target=_update_profile,
                                    args=(speaker_id, text), daemon=True
                                ).start()

                        threading.Thread(target=_process, daemon=True).start()
    finally:
        proc.terminate()

# ── Web chat server ───────────────────────────────────────────────────────────
class ChatHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def _check_session(self):
        for part in self.headers.get("Cookie", "").split(";"):
            k, _, v = part.strip().partition("=")
            if k.strip() == "bf_session":
                with sessions_lock:
                    return v.strip() in valid_sessions
        return False

    def _send_html(self, html, status=200):
        body = html.encode()
        self.send_response(status)
        self.send_header("Content-Type", "text/html")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _send_json(self, data):
        body = json.dumps(data).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _login_page(self, error=False):
        err = '<p style="color:#f55;margin-bottom:12px;">Wrong email or password.</p>' if error else ""
        self._send_html(f"""<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Blue Fish</title>
<style>*{{box-sizing:border-box;margin:0;padding:0;}}
body{{background:#0d1117;display:flex;align-items:center;
  justify-content:center;min-height:100dvh;font-family:monospace;}}
.box{{background:#161b22;border:1px solid #30363d;border-radius:12px;
  padding:36px;width:300px;text-align:center;}}
h2{{color:#38bdf8;letter-spacing:3px;margin-bottom:24px;font-size:18px;}}
input{{display:block;width:100%;background:#0d1117;color:#e6edf3;
  border:1px solid #30363d;border-radius:6px;padding:10px 14px;
  font-family:monospace;font-size:14px;margin-bottom:12px;outline:none;}}
input:focus{{border-color:#38bdf8;}}
button{{width:100%;background:#38bdf8;color:#0d1117;border:none;
  border-radius:6px;padding:11px;font-family:monospace;font-size:14px;
  font-weight:700;cursor:pointer;letter-spacing:1px;}}
</style></head><body><div class="box">
<h2>🐟 BLUE FISH v3</h2>{err}
<form method="POST" action="/login">
  <input name="email" type="email" placeholder="Email" required autocomplete="email">
  <input name="password" type="password" placeholder="Password" required>
  <button type="submit">ENTER</button>
</form></div></body></html>""")

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/login":
            self._login_page(); return
        if not self._check_session():
            self._login_page(); return
        if path == "/history":
            self._send_json(conversation); return
        self._chat_page()

    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        raw    = self.rfile.read(length).decode()
        params = parse_qs(raw)
        path   = urlparse(self.path).path

        if path == "/login":
            email = params.get("email", [""])[0].strip().lower()
            pw    = params.get("password", [""])[0]
            if email == OWNER_EMAIL.lower() and pw == OWNER_PASS:
                token = secrets.token_hex(32)
                with sessions_lock:
                    valid_sessions.add(token)
                self.send_response(302)
                self.send_header("Location", "/")
                self.send_header("Set-Cookie",
                    f"bf_session={token}; Path=/; HttpOnly; SameSite=Strict")
                self.send_header("Content-Length", "0")
                self.end_headers()
            else:
                self.send_response(302)
                self.send_header("Location", "/login?err=1")
                self.send_header("Content-Length", "0")
                self.end_headers()
            return

        if not self._check_session():
            self.send_response(403); self.send_header("Content-Length","0"); self.end_headers(); return

        if path == "/chat":
            msg = params.get("msg", [""])[0].strip()
            if msg:
                def _reply():
                    reply = route_query(msg)
                    speak(reply)
                threading.Thread(target=_reply, daemon=True).start()
            self._send_json({"ok": True})
        else:
            self.send_response(404); self.send_header("Content-Length","0"); self.end_headers()

    def _chat_page(self):
        self._send_html("""<!DOCTYPE html><html><head>
<meta charset="UTF-8"><title>Blue Fish v3</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
*{box-sizing:border-box;margin:0;padding:0;}
body{background:#0d1117;color:#e6edf3;font-family:monospace;
  display:flex;flex-direction:column;height:100dvh;}
header{padding:14px 16px;border-bottom:1px solid #30363d;
  color:#38bdf8;font-size:16px;font-weight:700;letter-spacing:2px;
  display:flex;align-items:center;gap:10px;}
#log{flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:10px;}
.msg{max-width:80%;padding:10px 14px;border-radius:12px;
  line-height:1.5;font-size:14px;word-break:break-word;}
.user{background:#21262d;align-self:flex-end;border:1px solid #30363d;}
.bot{background:#0c2d4a;align-self:flex-start;border:1px solid #1f4e79;color:#7dd3fc;}
.typing{color:#484f58;font-style:italic;}
form{display:flex;gap:8px;padding:12px 16px;border-top:1px solid #30363d;}
input{flex:1;background:#161b22;color:#e6edf3;border:1px solid #30363d;
  border-radius:8px;padding:10px 14px;font-family:monospace;font-size:14px;outline:none;}
input:focus{border-color:#38bdf8;}
button{background:#38bdf8;color:#0d1117;border:none;border-radius:8px;
  padding:10px 18px;font-family:monospace;font-size:14px;font-weight:700;cursor:pointer;}
button:active{background:#0ea5e9;}
</style></head><body>
<header>🐟 BLUE FISH v3.0</header>
<div id="log"></div>
<form id="f">
  <input id="i" placeholder="Type a message..." autocomplete="off">
  <button type="submit">Send</button>
</form>
<script>
var pending = false;

function addMsg(text, cls) {
  var log = document.getElementById('log');
  var m = document.createElement('div');
  m.className = 'msg ' + cls;
  m.textContent = text;
  log.appendChild(m);
  log.scrollTop = log.scrollHeight;
  return m;
}

document.getElementById('f').addEventListener('submit', function(e) {
  e.preventDefault();
  if (pending) return;
  var msg = document.getElementById('i').value.trim();
  if (!msg) return;
  addMsg(msg, 'user');
  document.getElementById('i').value = '';
  pending = true;

  var typing = addMsg('thinking...', 'bot typing');

  fetch('/chat', {method:'POST',
    headers:{'Content-Type':'application/x-www-form-urlencoded'},
    body:'msg=' + encodeURIComponent(msg)});

  var known = document.querySelectorAll('.bot:not(.typing)').length;

  function poll() {
    fetch('/history').then(r => r.json()).then(h => {
      var bots = h.filter(m => m.role === 'assistant');
      if (bots.length > known) {
        typing.remove();
        addMsg(bots[bots.length - 1].content, 'bot');
        pending = false;
      } else {
        setTimeout(poll, 500);
      }
    });
  }
  setTimeout(poll, 600);
});
</script>
</body></html>""")

class ThreadedHTTPServer(ThreadingMixIn, HTTPServer):
    daemon_threads = True

def start_web():
    server = ThreadedHTTPServer(("0.0.0.0", WEB_PORT), ChatHandler)
    print(f"[Web] Open http://<your-pi-ip>:{WEB_PORT} in a browser")
    server.serve_forever()

# ── Main ──────────────────────────────────────────────────────────────────────
def main():
    _load_wiki_cache()
    threading.Thread(target=start_web, daemon=True).start()
    time.sleep(1)
    speak("Blue Fish version 3 online. I am ready!")
    if MIC_DEVICE is None or MIC_DEVICE == -1:
        print("[Listen] No microphone found — voice disabled. Use the web chat.")
        threading.Event().wait()  # keep running forever
    else:
        listen_loop()

if __name__ == "__main__":
    main()
