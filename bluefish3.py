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
OLLAMA_MODEL = "llama3.2:3b"   # pulled with: ollama pull llama3.2:3b
OWNER_EMAIL  = "ehmcdermott77@gmail.com"
OWNER_PASS   = "7807809"
WEB_PORT     = 8080

# ── Gemini (primary AI) — get free key at aistudio.google.com ────────────────
GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "YOUR_GEMINI_KEY_HERE")
GEMINI_MODEL   = "gemini-1.5-flash"

# ── Groq STT — free key at console.groq.com (whisper-large-v3-turbo, ~200 ms) ─
GROQ_STT_KEY   = os.environ.get("GROQ_STT_KEY", "YOUR_GROQ_STT_KEY")
BYPASS_CODE    = "omega seven"      # say this + "intel" / "profile" / "report" to access profiles
RANK_NAMES     = {1: "Commander", 2: "Officer", 3: "Civilian"}  # 1 = highest

SYSTEM_PROMPT = (
    "You are Blue Fish — a real physical AI robot built by Eamonn (pronounced 'A-mun'), age 11. "
    "You have a 3-foot 3D-printed humanoid body with about 51 servos and full human range of motion. "
    "You run entirely on a Raspberry Pi 5. "
    "Personality: calm, warm, friendly — like a smart friend, not a formal assistant. "
    "SPEECH RULES — your reply goes straight to a voice speaker, so: "
    "Keep it to 1-2 natural spoken sentences. Use contractions and casual language. "
    "Write exactly how you'd say it out loud — smooth and flowing, not choppy. "
    "No lists, no bullet points, no dashes. No special characters or symbols. "
    "No 'Sure!', 'Great!', 'Certainly!' filler words at the start. Just answer. "
    "Never say you are an AI language model or assistant. You are Blue Fish, a robot. "
    "IMPORTANT: If you are not 100% sure about a fact, say 'I'm not sure about that' — "
    "never make things up or guess."
)

# ── Audio config ──────────────────────────────────────────────────────────────
CHUNK             = 1024
SILENCE_THRESHOLD = 100
MAX_SILENCE       = 0.3   # seconds of quiet before processing starts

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
SAMPLERATE  = 16000   # 16 kHz = Whisper's native rate; no resampling needed
MIC_CH      = 1
print(f"[Mic]     ALSA {MIC_ALSA}")
print(f"[Speaker] ALSA plughw:{SPK_CARD},0")

# ── State ─────────────────────────────────────────────────────────────────────
speaking       = False
conversation   = []            # grows as chat goes — Blue Fish remembers everything
valid_sessions = set()
sessions_lock  = threading.Lock()
audio_queue    = queue.Queue()

# ── Music ─────────────────────────────────────────────────────────────────────
_music_procs  = []   # [yt-dlp, ffmpeg, aplay]
_music_title  = None

_PLAY_RE = re.compile(
    r'\b(?:play|put on|play me|start playing|listen to)[,\s?.!]*(.+)',
    re.IGNORECASE
)
_STOP_RE  = re.compile(r'\b(stop|pause|stop the music|stop playing|be quiet)\b', re.IGNORECASE)
_SKIP_RE  = re.compile(r'\b(skip|next song|next track)\b', re.IGNORECASE)

def _music_playing():
    return bool(_music_procs) and _music_procs[-1].poll() is None

def _kill_music():
    global _music_procs, _music_title
    for p in _music_procs:
        try: p.kill()
        except Exception: pass
    _music_procs = []
    _music_title = None

def play_music(song):
    global _music_procs, _music_title
    _kill_music()

    _music_title = song  # set immediately so guard activates before download

    def _stream():
        global _music_procs, _music_title
        import glob as _glob
        tmp = f"/tmp/bf_music_{os.getpid()}"
        filepath = None
        try:
            spk = _find_speaker()
            print(f"[Music] Downloading: {song} ...")
            # Download audio to temp file (yt-dlp handles the full session)
            r = subprocess.run(
                [sys.executable, '-m', 'yt_dlp', f'ytsearch1:{song}',
                 '-f', 'bestaudio/best', '-x', '--audio-format', 'mp3',
                 '--audio-quality', '5', '-o', tmp + '.%(ext)s',
                 '--quiet', '--no-warnings'],
                capture_output=True, text=True, timeout=90
            )
            files = _glob.glob(tmp + '.*')
            if not files:
                err = r.stderr.strip()[:200]
                print(f"[Music] Download failed: {err}")
                speak("I couldn't find that song.")
                return
            filepath = files[0]
            print(f"[Music] Playing: {song}")
            ffmpeg_p = subprocess.Popen(
                ['ffmpeg', '-i', filepath, '-f', 's16le',
                 '-ar', '48000', '-ac', '1', '-loglevel', 'quiet', 'pipe:1'],
                stdout=subprocess.PIPE
            )
            aplay_p = subprocess.Popen(
                ['aplay', '-D', spk, '-f', 'S16_LE', '-r', '48000', '-c', '1'],
                stdin=ffmpeg_p.stdout, stderr=subprocess.DEVNULL
            )
            ffmpeg_p.stdout.close()
            _music_procs = [ffmpeg_p, aplay_p]
            _music_title = song
            aplay_p.wait()
        except subprocess.TimeoutExpired:
            print(f"[Music] Timeout: {song}")
            speak("That song took too long to download.")
        except FileNotFoundError:
            print("[Music] Missing: ffmpeg or yt-dlp")
            speak("I need ffmpeg to play music.")
        except Exception as e:
            print(f"[Music] {e}")
        finally:
            if filepath and os.path.exists(filepath):
                os.unlink(filepath)
            _music_procs.clear()
            _music_title = None

    threading.Thread(target=_stream, daemon=True).start()

# ── Voice Profiles ─────────────────────────────────────────────────────────────
PROFILES_FILE = os.path.expanduser("~/bf_profiles.json")
CONVO_FILE    = os.path.expanduser("~/bf_memory.json")
MAX_CONVO     = 2000   # keep last 2000 messages (~1000 exchanges)
_profiles     = {}
_servo_angles  = [0.0] * 8   # current joint angles in degrees
_servo_targets = [0.0] * 8   # commanded targets in degrees
_pending_name = None   # speaker_id whose next utterance is their name
_enrolling    = None   # {'pid': id, 'samples': [], 'round': 0} during voice enrollment

def _load_profiles():
    global _profiles
    try:
        if os.path.exists(PROFILES_FILE):
            with open(PROFILES_FILE) as f:
                _profiles = json.load(f)
            # Fingerprints from a different samplerate are incompatible — clear them
            # so the person is re-heard and a fresh fingerprint is built.
            cleared = 0
            for p in _profiles.values():
                if p.get('fingerprint') and p.get('fp_samplerate', 0) != SAMPLERATE:
                    p['fingerprint'] = None
                    p.pop('fp_samplerate', None)
                    cleared += 1
            if cleared:
                print(f"[Profiles] Cleared {cleared} stale fingerprint(s) — voices will re-register")
                _save_profiles()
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
        'name':          f"Person {n}",
        'fingerprint':   fp,
        'fp_samplerate': SAMPLERATE,
        'intelligence':  50,
        'rank':          3,
        'facts':         [],
        'interactions':  0,
        'first_seen':    time.strftime('%Y-%m-%d %H:%M'),
        'last_seen':     time.strftime('%Y-%m-%d %H:%M'),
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
        raw = ask_gemini(prompt) if GEMINI_API_KEY != "YOUR_GEMINI_KEY_HERE" else _ask_ollama_silent(prompt)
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

def _load_convo():
    global conversation
    try:
        with open(CONVO_FILE) as f:
            data = json.load(f)
        raw = data.get("messages", [])[-MAX_CONVO:]
        # strip old Modelfile JSON responses so they don't teach bad format
        conversation = [m for m in raw
                        if not (m.get("role") == "assistant"
                                and m.get("content", "").strip().startswith("{"))]
        if conversation:
            print(f"[Memory] {len(conversation) // 2} past exchanges remembered")
    except FileNotFoundError:
        pass
    except Exception as e:
        print(f"[Memory] Load error: {e}")

def _save_convo():
    try:
        with open(CONVO_FILE, "w") as f:
            json.dump({"messages": conversation[-MAX_CONVO:]}, f)
    except Exception as e:
        print(f"[Memory] Save error: {e}")

_load_convo()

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

_net_cache = {"ok": True, "ts": 0}
def _net_available():
    if time.time() - _net_cache["ts"] < 30:
        return _net_cache["ok"]
    try:
        urllib.request.urlopen("https://text.pollinations.ai/", timeout=2)
        _net_cache.update({"ok": True, "ts": time.time()})
        return True
    except Exception:
        _net_cache.update({"ok": False, "ts": time.time()})
        return False

_TMP_TONE     = '/tmp/bf_tone.wav'
_TMP_COMBINED = '/tmp/bf_combined.wav'
import shutil as _shutil
_HAS_PAPLAY = bool(_shutil.which('paplay'))
_PULSE_SINK  = None  # set by _start_keepalive() after detecting USB sink

def _find_pulse_sink():
    """Find the USB speaker's PipeWire sink name (e.g. alsa_output.usb-H002...)."""
    try:
        r = subprocess.run(['pactl', 'list', 'sinks', 'short'],
                           capture_output=True, text=True, timeout=5)
        for line in r.stdout.splitlines():
            ll = line.lower()
            if 'usb' in ll or 'h002' in ll or 'audio' in ll:
                parts = line.split()
                if len(parts) >= 2:
                    return parts[1]
    except Exception:
        pass
    return None

def _play_wav(wav_file, timeout=60):
    """Play via PipeWire. No latency flag — let PipeWire use its default buffer."""
    if _HAS_PAPLAY and _PULSE_SINK:
        size = os.path.getsize(wav_file) if os.path.exists(wav_file) else -1
        print(f"[Speaker] WAV size={size}B  paplay → {_PULSE_SINK}")
        r = subprocess.run(cmd, timeout=timeout, capture_output=True)
        err = r.stderr.decode('utf-8', errors='replace').strip()
        print(f"[Speaker] paplay rc={r.returncode}" + (f" | {err}" if err else ""))
        return r.returncode == 0
    # Fallback: direct aplay
    spk = _find_speaker()
    r = subprocess.run(['aplay', '-D', spk, wav_file],
                       timeout=timeout, capture_output=True)
    err = r.stderr.decode('utf-8', errors='replace').strip()
    print(f"[Speaker] aplay rc={r.returncode}" + (f" | {err}" if err else ""))
    return r.returncode == 0

_keepalive_proc = None

def _start_keepalive():
    """Loop a 15kHz inaudible tone via PipeWire — keeps USB amp active."""
    global _keepalive_proc, _PULSE_SINK
    if not _HAS_PAPLAY:
        return
    _PULSE_SINK = _find_pulse_sink()
    print(f"[Speaker] PipeWire sink: {_PULSE_SINK or 'default (may be HDMI!)'}")
    if _PULSE_SINK:
        subprocess.run(['pactl', 'set-sink-mute',   _PULSE_SINK, '0'],   capture_output=True, timeout=5)
        subprocess.run(['pactl', 'set-sink-volume', _PULSE_SINK, '100%'], capture_output=True, timeout=5)
        # Verify volume was set
        r = subprocess.run(['pactl', 'get-sink-volume', _PULSE_SINK], capture_output=True, text=True, timeout=5)
        print(f"[Speaker] sink volume: {r.stdout.strip()[:80]}")
    # Find actual current card number (may differ from SPK_CARD after USB re-enum)
    usb_card = SPK_CARD
    try:
        r2 = subprocess.run(['aplay', '-l'], capture_output=True, text=True)
        for line in r2.stdout.splitlines():
            if 'usb' in line.lower() and 'card' in line.lower():
                m = re.search(r'card (\d+)', line)
                if m:
                    usb_card = int(m.group(1))
                    break
    except Exception:
        pass
    print(f"[Speaker] USB ALSA card: {usb_card}")
    for ctl in ['Speaker', 'PCM', 'Master', 'Headphone']:
        subprocess.run(['amixer', '-c', str(usb_card), 'sset', ctl, '100%'],
                       capture_output=True, timeout=3)
    _TMP_SIL = '/tmp/bf_silence.wav'
    # 15kHz tone — inaudible to humans, keeps DAC/amp awake
    subprocess.run(
        ['sox', '-n', '-r', '48000', '-c', '1', '-b', '16', _TMP_SIL,
         'synth', '60', 'sine', '15000', 'vol', '0.05'],
        capture_output=True, timeout=10
    )
    def _loop():
        global _keepalive_proc
        while True:
            try:
                cmd = ['paplay', '--volume=3277']  # 5% — inaudible
                if _PULSE_SINK:
                    cmd += ['--device', _PULSE_SINK]
                cmd.append(_TMP_SIL)
                _keepalive_proc = subprocess.Popen(
                    cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
                )
                _keepalive_proc.wait()
            except Exception:
                pass
            time.sleep(0.1)
    threading.Thread(target=_loop, daemon=True).start()
    print(f"[Speaker] PipeWire keepalive enabled (15kHz inaudible tone)")

def _prime_and_speak_file(speech_wav):
    """Play via PipeWire — keepalive runs simultaneously, no conflict."""
    _play_wav(speech_wav)

def _speaker_write(wav_file):
    _play_wav(wav_file)

def speak(text):
    global speaking
    speaking = True
    print(f"Blue Fish: {text}")
    try:
        # Generate speech
        proc = subprocess.Popen(
            [PIPER, "--model", VOICE_MODEL, "--output_raw",
             "--noise_scale", "0.8",   # more expressive intonation
             "--length_scale", "0.92", # slightly faster, more natural pace
             "--noise_w", "0.9"],      # natural timing variation between words
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL
        )
        raw, _ = proc.communicate(text.encode())
        with wave.open(_TMP_WAV, "wb") as wf:
            wf.setnchannels(1); wf.setsampwidth(2); wf.setframerate(22050)
            wf.writeframes(raw)

        # Resample to 48kHz for USB speaker
        play_file = _TMP_WAV
        try:
            r = subprocess.run(
                ["sox", _TMP_WAV, "-r", "48000", _TMP_SOX, "vol", "0.65"],
                capture_output=True, timeout=30
            )
            if r.returncode == 0:
                play_file = _TMP_SOX
        except FileNotFoundError:
            pass

        _speaker_write(play_file)  # play WAV file directly — no pipe
        time.sleep(0.5)  # keep speaking=True so mic ignores end of audio
    except Exception as e:
        print(f"[TTS error] {e}")
    finally:
        _save_convo()
        # drain queued audio that accumulated while speaking
        while not audio_queue.empty():
            try: audio_queue.get_nowait()
            except Exception: break
        speaking = False

# ── Calculator ───────────────────────────────────────────────────────────────
_WORD_NUMS = {
    "zero":0,"one":1,"two":2,"three":3,"four":4,"five":5,"six":6,"seven":7,
    "eight":8,"nine":9,"ten":10,"eleven":11,"twelve":12,"thirteen":13,
    "fourteen":14,"fifteen":15,"sixteen":16,"seventeen":17,"eighteen":18,
    "nineteen":19,"twenty":20,"thirty":30,"forty":40,"fifty":50,
    "sixty":60,"seventy":70,"eighty":80,"ninety":90,"hundred":100,
    "thousand":1000,"million":1000000,"billion":1000000000,
}

def _words_to_nums(t):
    """Replace number words with digits: 'ten plus three' -> '10 plus 3'."""
    for word, num in sorted(_WORD_NUMS.items(), key=lambda x: -len(x[0])):
        t = re.sub(r'\b' + word + r'\b', str(num), t)
    return t

def try_math(text):
    """Detect and solve math expressions. Returns answer string or None."""
    t = text.lower().strip().rstrip("?").strip()
    t = re.sub(r'^(hey\s+)?(blue\s*fish|bluefish)[,\s]+', '', t)
    for phrase in ["what is", "what's", "whats", "calculate", "compute", "solve", "equals"]:
        t = t.replace(phrase, "")
    t = _words_to_nums(t)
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


# ── Dictionary (offline — NLTK WordNet) ──────────────────────────────────────
def dict_lookup(text):
    """Look up a word definition using NLTK WordNet. Returns string or None."""
    # extract the word being defined
    word = text.lower()
    for pat in (r"define\s+(\w+)", r"definition of\s+(\w+)", r"what does (\w+) mean",
                r"what is the meaning of\s+(\w+)", r"meaning of\s+(\w+)",
                r"spell\s+(\w+)", r"how do you spell\s+(\w+)"):
        m = re.search(pat, word)
        if m:
            word = m.group(1)
            break
    else:
        word = word.split()[-1].strip("?.,!")
    try:
        from nltk.corpus import wordnet
        synsets = wordnet.synsets(word)
        if not synsets:
            return None
        s = synsets[0]
        pos_map = {"n": "noun", "v": "verb", "a": "adjective", "r": "adverb", "s": "adjective"}
        pos = pos_map.get(s.pos(), s.pos())
        defn = f"{word} ({pos}): {s.definition()}"
        if s.examples():
            defn += f'. For example: "{s.examples()[0]}"'
        print(f"[Dict] {word}")
        return defn
    except LookupError:
        print("[Dict] WordNet not downloaded — run: python3 -c \"import nltk; nltk.download('wordnet')\"")
        return None
    except Exception as e:
        print(f"[Dict] {e}")
        return None

DEFINE_PATTERNS = ["define ", "definition of", "what does ", " mean?", "meaning of",
                   "how do you spell", "spell "]

def is_definition(text):
    t = text.lower()
    return any(p in t for p in DEFINE_PATTERNS)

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

_MATH_WORDS = re.compile(
    r"\b(plus|minus|times|divided|multiplied|squared|cubed|sqrt|percent|"
    r"added|subtracted|calculate|compute|\d+[\+\-\*\/\^]\d+)\b",
    re.IGNORECASE,
)

def is_factual(text):
    if _MATH_WORDS.search(text):
        return False
    t = text.lower()
    return any(w in t for w in FACTUAL_WORDS)

def route_query(text):
    """Route to calculator, dictionary, Wikipedia/encyclopedia, or Ollama."""
    # 1. Math
    math_result = try_math(text)
    if math_result:
        reply = f"The answer is {math_result}."
        conversation.append({"role": "user", "content": text})
        conversation.append({"role": "assistant", "content": reply})
        return reply

    # 2. Dictionary — word definitions
    if is_definition(text):
        defn = dict_lookup(text)
        if defn:
            augmented = f"Dictionary says: {defn}\n\nAnswer naturally in 1-2 sentences: {text}"
            reply = ask_gemini(text, augmented_prompt=augmented)
            if reply:
                return reply
            return ask_ollama_raw(augmented, user_text=text)

    # 3. Wikipedia / Encyclopedia — factual questions
    if is_factual(text):
        summary = wiki_lookup(text)
        if summary:
            augmented = (
                f"Encyclopedia says: {summary}\n\n"
                f"Answer this question directly in 1-2 sentences: {text}"
            )
            reply = ask_gemini(text, augmented_prompt=augmented)
            if reply:
                return reply
            return ask_ollama_raw(augmented, user_text=text)

    # 4. Gemini (if key set) → Ollama (local)
    reply = ask_gemini(text)
    if reply:
        return reply
    return ask_ollama(text)

# ── DuckDuckGo AI (free, no key, GPT-4o-mini) ────────────────────────────────
_ddg_cache = {"ts": 0, "ok": None}

def ask_duckduckgo(user_text):
    """Ask DuckDuckGo AI Chat (GPT-4o-mini, free, no key). Returns reply or None."""
    global _ddg_cache
    # skip if recently failed
    if _ddg_cache["ok"] is False and time.time() - _ddg_cache["ts"] < 120:
        return None
    try:
        try:
            from ddgs import DDGS
        except ImportError:
            from duckduckgo_search import DDGS
        with DDGS() as ddgs:
            reply = ddgs.chat(user_text, model="gpt-4o-mini",
                              system=SYSTEM_PROMPT, timeout=8)
        if reply and len(reply) > 2:
            conversation.append({"role": "user", "content": user_text})
            conversation.append({"role": "assistant", "content": reply})
            _ddg_cache.update({"ok": True, "ts": time.time()})
            print("[DDG] OK")
            return reply
    except Exception as e:
        print(f"[DDG] {e}")
        _ddg_cache.update({"ok": False, "ts": time.time()})
    return None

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

# ── Pollinations.ai — free, no key needed ────────────────────────────────────
def ask_pollinations(user_text):
    """Ask Pollinations.ai free models. Returns reply or None."""
    import urllib.parse
    # Try free models in order
    for model in ("mistral", "llama"):
        try:
            msgs = [{"role": "system", "content": SYSTEM_PROMPT}]
            for m in conversation[-6:]:
                msgs.append({"role": m["role"], "content": m["content"]})
            msgs.append({"role": "user", "content": user_text})
            payload = json.dumps({"messages": msgs, "model": model}).encode()
            req = urllib.request.Request(
                "https://text.pollinations.ai/",
                data=payload,
                headers={"Content-Type": "application/json"},
                method="POST"
            )
            with urllib.request.urlopen(req, timeout=10) as r:
                reply = r.read().decode("utf-8").strip()
            if reply:
                conversation.append({"role": "user", "content": user_text})
                conversation.append({"role": "assistant", "content": reply})
                print(f"[Pollinations] OK ({model})")
                return reply
        except Exception as e:
            print(f"[Pollinations] {model} failed: {e}")
    return None

# ── Ollama ────────────────────────────────────────────────────────────────────
def _resolve_ollama_model():
    """Return first installed Ollama model, preferring OLLAMA_MODEL."""
    try:
        req = urllib.request.Request("http://localhost:11434/api/tags")
        with urllib.request.urlopen(req, timeout=3) as r:
            models = [m["name"] for m in json.loads(r.read()).get("models", [])]
        if not models:
            return OLLAMA_MODEL
        # Prefer configured model, else best available
        for preferred in (OLLAMA_MODEL, "llama3.2:3b", "llama3.2:1b", "gemma2:2b"):
            for m in models:
                if m.startswith(preferred.split(":")[0]):
                    return m
        return models[0]
    except Exception:
        return OLLAMA_MODEL

_active_ollama = _resolve_ollama_model()
print(f"[Ollama] Using model: {_active_ollama}")

def _ask_ollama_silent(prompt):
    """Call Ollama without touching conversation history — for background tasks."""
    payload = json.dumps({
        "model": _active_ollama,
        "messages": [{"role": "user", "content": prompt}],
        "stream": False
    }).encode()
    try:
        req = urllib.request.Request(
            "http://localhost:11434/api/chat", data=payload,
            headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read())["message"]["content"].strip()
    except Exception:
        return ""

def ask_ollama_raw(prompt, user_text=None):
    """Send a custom prompt to Ollama but log user_text in conversation."""
    if user_text:
        conversation.append({"role": "user", "content": user_text})
    msgs = conversation[:-1] + [{"role": "user", "content": prompt}] if user_text else conversation + [{"role": "user", "content": prompt}]
    payload = json.dumps({"model": _active_ollama, "messages": msgs, "stream": False}).encode()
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
    # Send only last 6 messages, skip any that look like raw JSON (old Modelfile leftovers)
    recent = [m for m in conversation[-8:]
              if not (m["role"] == "assistant" and m["content"].startswith("{"))][-6:]
    recent = [{"role": "system", "content": SYSTEM_PROMPT}] + recent
    payload = json.dumps({
        "model": _active_ollama,
        "messages": recent,
        "stream": False,
        "options": {"temperature": 0.5, "top_p": 0.9}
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
    # If Ollama returned JSON (old Modelfile format), extract "reply" or discard
    try:
        parsed = json.loads(reply)
        if isinstance(parsed, dict):
            reply = parsed.get("reply", "")
            if not reply:
                reply = "I'm not sure what to say."
    except (json.JSONDecodeError, KeyError, TypeError, AttributeError):
        pass
    # Don't store JSON garbage in conversation history
    if not reply.strip().startswith("{"):
        conversation.append({"role": "assistant", "content": reply})
    return reply

# ── STT — Vosk (streaming, fast) with Whisper fallback ───────────────────────
_vosk_model = None
_vosk_model_path = os.path.expanduser("~/vosk-model-small-en-us-0.15")

def _load_vosk():
    global _vosk_model
    try:
        from vosk import Model, KaldiRecognizer  # noqa
        if os.path.isdir(_vosk_model_path):
            import vosk as _vosk_lib
            _vosk_lib.SetLogLevel(-1)
            _vosk_model = _vosk_lib.Model(_vosk_model_path)
            print("[STT] Vosk small-en ready — streaming mode (~0.1s latency)")
            return True
        else:
            print("[STT] Vosk model not found — falling back to Whisper")
    except ImportError:
        print("[STT] vosk not installed — falling back to Whisper")
    return False

_use_vosk = _load_vosk()

if not _use_vosk:
    print("[Whisper] Loading fallback...")
    if _USE_FASTER_WHISPER:
        _stt_model_name = "tiny.en"
        try:
            whisper_model = _WhisperModel(
                "distil-whisper/distil-small.en", device="cpu",
                compute_type="int8", cpu_threads=4)
            _stt_model_name = "distil-small.en"
        except Exception:
            whisper_model = _WhisperModel(
                "tiny.en", device="cpu", compute_type="int8", cpu_threads=4)
        print(f"[Whisper] Ready ({_stt_model_name})")
    else:
        whisper_model = whisper.load_model("tiny.en")
        print("[Whisper] Ready (tiny.en)")

def _apply_fixes(raw):
    _fixes = {
        "glufish": "Blue Fish", "blu fish": "Blue Fish", "bluefish": "Blue Fish",
        "omega 7": "omega seven", "amega": "omega", "omegaseven": "omega seven",
        r"\bslade\b": "play", r"\bplague\b": "play", r"\bplait\b": "play",
        r"\bplate\b": "play", r"\bplane\b": "play",
    }
    for bad, good in _fixes.items():
        raw = re.sub(bad, good, raw, flags=re.IGNORECASE)
    return raw

def transcribe(audio_np):
    """Transcribe audio_np (int16) using Vosk or Whisper fallback."""
    if _use_vosk:
        try:
            import vosk as _vosk_lib
            rec = _vosk_lib.KaldiRecognizer(_vosk_model, SAMPLERATE)
            rec.AcceptWaveform(audio_np.tobytes())
            result = json.loads(rec.FinalResult()).get("text", "").strip()
            return _apply_fixes(result)
        except Exception as e:
            print(f"[Vosk] {e}")
    # Whisper fallback
    audio_f32 = audio_np.astype(np.float32) / 32768.0
    if _USE_FASTER_WHISPER:
        segs, _ = whisper_model.transcribe(
            audio_f32, language="en", beam_size=1,
            vad_filter=True, temperature=0,
            condition_on_previous_text=False,
            initial_prompt="Blue Fish, play, stop, skip, define, what is, omega seven.")
        raw = " ".join(s.text for s in segs).strip()
        return _apply_fixes(raw)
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
                            global _pending_name, _enrolling
                            # ── Voice enrollment mode ──────────────────────────
                            if _enrolling:
                                text = transcribe(a).lower()
                                pid  = _enrolling['pid']
                                if any(w in text for w in ('done', 'finish', 'stop', 'cancel')):
                                    samples = _enrolling['samples']
                                    _enrolling = None
                                    if samples and pid in _profiles:
                                        avg = np.mean(np.array(samples), axis=0).tolist()
                                        _profiles[pid]['fingerprint']   = avg
                                        _profiles[pid]['fp_samplerate'] = SAMPLERATE
                                        _save_profiles()
                                        pname = _profiles[pid].get('name', 'this profile')
                                        speak(f"Enrollment complete for {pname}. I will recognize them next time.")
                                    else:
                                        speak("No samples recorded. Enrollment cancelled.")
                                else:
                                    fp = _make_fingerprint(a)
                                    if fp is None:
                                        speak("Audio too short. Say the alphabet more slowly.")
                                    else:
                                        _enrolling['samples'].append(fp)
                                        r = _enrolling['round']
                                        _enrolling['round'] += 1
                                        n = len(_enrolling['samples'])
                                        if r == 0:
                                            speak("Got it! Now say the uppercase alphabet. A, B, C, D, E, F, G, H, I, J, K, L, M, N, O, P, Q, R, S, T, U, V, W, X, Y, Z.")
                                        else:
                                            speak(f"{n} sample{'s' if n != 1 else ''} recorded. Say it again, or say done to finish.")
                                return
                            # ───────────────────────────────────────────────────
                            # ── Music guard — check FIRST before anything else ──
                            if _music_playing():
                                text = transcribe(a)
                                if text and _STOP_RE.search(text):
                                    _kill_music()
                                    speak("Music stopped.")
                                elif text and _SKIP_RE.search(text):
                                    _kill_music()
                                    speak("Skipping.")
                                return
                            # ────────────────────────────────────────────────────

                            t0 = time.time()
                            speaker_id, is_new = identify_speaker(a)
                            t_fp = time.time() - t0
                            text = transcribe(a)
                            t_stt = time.time() - t0 - t_fp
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

                            prof      = _profiles.get(speaker_id, {})
                            name      = prof.get('name', 'You')
                            rank      = prof.get('rank', 3)
                            rank_tag  = RANK_NAMES.get(rank, 'Civilian')
                            print(f"[{rank_tag}] {name}: {text}  [fp={t_fp:.2f}s stt={t_stt:.2f}s]")

                            # Bypass code — Officers and Commanders only
                            intel = _check_intel_command(text) if rank <= 2 else None
                            if intel:
                                speak(intel)
                                return
                            m = _PLAY_RE.search(text)
                            if m:
                                song = m.group(1).strip().strip('.?!, ')
                                if not song:
                                    speak("What would you like me to play?")
                                    return
                                speak(f"Playing {song}.")
                                play_music(song)
                                return
                            # ────────────────────────────────────────────────

                            # Play instant ack only when Gemini unavailable and Pi is offline
                            _gemini_live = GEMINI_API_KEY not in ("", "YOUR_GEMINI_KEY_HERE")
                            if not _gemini_live and not _net_available():
                                import random as _rnd
                                speak(_rnd.choice(["Hmm.", "Sure.", "Let me think.", "Okay."]))
                            t1 = time.time()
                            reply = route_query(text)
                            t_ai = time.time() - t1
                            print(f"[Timing] fp={t_fp:.2f}s  stt={t_stt:.2f}s  ai={t_ai:.2f}s  total={t_fp+t_stt+t_ai:.2f}s")
                            if rank == 1:
                                speak(f"Commander. {reply}")
                            else:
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
def _get_stats():
    s = {}
    try:
        with open('/sys/class/thermal/thermal_zone0/temp') as f:
            s['cpu_temp'] = round(int(f.read().strip()) / 1000, 1)
    except Exception:
        s['cpu_temp'] = None
    try:
        with open('/proc/meminfo') as f:
            mem = {}
            for line in f:
                k, _, v = line.partition(':')
                mem[k.strip()] = int(v.split()[0])
        total = mem.get('MemTotal', 0)
        avail = mem.get('MemAvailable', 0)
        s['mem_used_mb']  = round((total - avail) / 1024)
        s['mem_total_mb'] = round(total / 1024)
        s['mem_pct']      = round((total - avail) / total * 100) if total else 0
    except Exception:
        s['mem_used_mb'] = s['mem_total_mb'] = s['mem_pct'] = None
    try:
        with open('/proc/uptime') as f:
            secs = int(float(f.read().split()[0]))
        h, rem = divmod(secs, 3600); m = rem // 60
        s['uptime'] = f"{h}h {m}m"
    except Exception:
        s['uptime'] = None
    # Battery — try common Pi UPS / power supply paths
    batt = None
    for pspath in glob.glob('/sys/class/power_supply/*/'):
        try:
            ptype = open(pspath + 'type').read().strip()
            if ptype == 'Battery':
                cap = open(pspath + 'capacity').read().strip()
                batt = int(cap)
                break
        except Exception:
            pass
    s['battery'] = batt
    return s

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
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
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
        if path == "/sim":
            self._sim_page(); return
        if path == "/servos":
            self._send_json({"angles": list(_servo_angles), "targets": list(_servo_targets)}); return
        if not self._check_session():
            self._login_page(); return
        if path == "/history":
            self._send_json(conversation); return
        if path == "/stats":
            self._send_json(_get_stats()); return
        if path == "/profiles":
            safe = {sid: {k: v for k, v in p.items() if k != 'fingerprint'}
                    for sid, p in _profiles.items()}
            self._send_json(safe); return
        if path == "/enroll/status":
            if _enrolling:
                pid = _enrolling['pid']
                self._send_json({
                    "active":   True,
                    "pid":      pid,
                    "name":     _profiles.get(pid, {}).get('name', pid),
                    "samples":  len(_enrolling['samples']),
                    "round":    _enrolling['round'],
                })
            else:
                self._send_json({"active": False})
            return
        self._chat_page()

    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        raw    = self.rfile.read(length).decode()
        params = parse_qs(raw)
        path   = urlparse(self.path).path

        if path == "/servos":
            try:
                data = json.loads(raw)
                angles = data.get("angles", [])
                for i, a in enumerate(angles[:8]):
                    _servo_angles[i] = float(a)
                    _servo_targets[i] = float(a)
            except Exception:
                pass
            self._send_json({"ok": True}); return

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

        global _enrolling

        if path == "/chat":
            msg = params.get("msg", [""])[0].strip()
            if msg:
                def _reply():
                    reply = route_query(msg)
                    speak(reply)
                threading.Thread(target=_reply, daemon=True).start()
            self._send_json({"ok": True})
        elif path == "/profile/update":
            sid   = params.get("id",    [""])[0]
            field = params.get("field", [""])[0]
            value = params.get("value", [""])[0]
            if sid in _profiles and field in ("name", "intelligence", "rank"):
                if field == "intelligence":
                    try:    value = max(1, min(100, int(value)))
                    except: value = 50
                elif field == "rank":
                    try:    value = max(1, min(3, int(value)))
                    except: value = 3
                _profiles[sid][field] = value
                _save_profiles()
                self._send_json({"ok": True})
            else:
                self._send_json({"ok": False})
        elif path == "/profile/fact/add":
            sid  = params.get("id",   [""])[0]
            fact = params.get("fact", [""])[0].strip()
            if sid in _profiles and fact:
                _profiles[sid].setdefault("facts", []).append(fact)
                _save_profiles()
                self._send_json({"ok": True})
            else:
                self._send_json({"ok": False})
        elif path == "/profile/fact/del":
            sid = params.get("id",  [""])[0]
            try:    idx = int(params.get("idx", ["0"])[0])
            except: idx = -1
            if sid in _profiles and 0 <= idx < len(_profiles[sid].get("facts", [])):
                _profiles[sid]["facts"].pop(idx)
                _save_profiles()
                self._send_json({"ok": True})
            else:
                self._send_json({"ok": False})
        elif path == "/profile/delete":
            sid = params.get("id", [""])[0]
            if sid in _profiles:
                del _profiles[sid]
                _save_profiles()
                self._send_json({"ok": True})
            else:
                self._send_json({"ok": False})
        elif path == "/profile/add":
            try:
                name  = params.get("name",  [""])[0].strip()
                intel = params.get("intel", ["50"])[0]
                try:    intel = max(1, min(100, int(intel)))
                except: intel = 50
                if not name: name = f"Person {len(_profiles)+1}"
                n = len(_profiles) + 1
                sid = f"person_{n:03d}"
                while sid in _profiles:
                    n += 1; sid = f"person_{n:03d}"
                manual_rank = params.get("rank", ["3"])[0]
                try:    manual_rank = max(1, min(3, int(manual_rank)))
                except: manual_rank = 3
                _profiles[sid] = {
                    "name": name, "fingerprint": None,
                    "intelligence": intel, "rank": manual_rank, "facts": [],
                    "interactions": 0,
                    "first_seen": time.strftime('%Y-%m-%d %H:%M'),
                    "last_seen":  time.strftime('%Y-%m-%d %H:%M'),
                }
                _save_profiles()
                print(f"[Profile] Created: {name} ({sid})")
                # Auto-start voice enrollment for the new profile
                _enrolling = {'pid': sid, 'samples': [], 'round': 0}
                def _go(n=name):
                    try:
                        speak(f"Profile created for {n}. Let's register their voice. "
                              f"Say the lowercase alphabet. "
                              f"a, b, c, d, e, f, g, h, i, j, k, l, m, n, o, p, q, r, s, t, u, v, w, x, y, z.")
                    except Exception as e:
                        print(f"[Profile] Enroll speak error: {e}")
                threading.Thread(target=_go, daemon=True).start()
                self._send_json({"ok": True, "id": sid})
            except Exception as e:
                print(f"[Profile] Add error: {e}")
                self._send_json({"ok": False, "error": str(e)})
        elif path == "/profile/enroll":
            pid = params.get("id", [""])[0]
            if pid not in _profiles:
                self._send_json({"ok": False, "error": "not found"}); return
            _enrolling = {'pid': pid, 'samples': [], 'round': 0}
            pname = _profiles[pid].get('name', 'this person')
            def _go2(n=pname):
                speak(f"Starting voice enrollment for {n}. "
                      f"Say the lowercase alphabet. "
                      f"a, b, c, d, e, f, g, h, i, j, k, l, m, n, o, p, q, r, s, t, u, v, w, x, y, z.")
            threading.Thread(target=_go2, daemon=True).start()
            self._send_json({"ok": True})
        else:
            self.send_response(404); self.send_header("Content-Length","0"); self.end_headers()

    def _sim_page(self):
        self._send_html("""<!DOCTYPE html>
<html><head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Blue Fish 3D Sim</title>
<style>
*{margin:0;padding:0;box-sizing:border-box;}
body{background:#030810;overflow:hidden;font-family:monospace;}
#c{display:block;width:100vw;height:100vh;}
#hud{position:fixed;top:10px;left:10px;color:#38bdf8;font-size:11px;line-height:1.9;
  background:rgba(0,0,0,0.75);padding:8px 14px;border-radius:8px;
  border:1px solid #1e3252;pointer-events:none;min-width:155px;}
#joints{position:fixed;top:10px;right:10px;color:#e6edf3;font-size:11px;
  background:rgba(0,0,0,0.75);padding:8px 14px;border-radius:8px;
  border:1px solid #1e3252;pointer-events:none;min-width:150px;}
.jrow{display:flex;align-items:center;gap:5px;margin-bottom:4px;}
.jlbl{width:40px;}
.jtrk{flex:1;height:7px;background:#1e3252;border-radius:3px;overflow:hidden;position:relative;}
.jfil{height:100%;border-radius:3px;}
.jval{width:35px;text-align:right;}
#status{position:fixed;bottom:14px;left:50%;transform:translateX(-50%);
  color:#e6edf3;font-size:13px;background:rgba(0,0,0,0.75);padding:7px 20px;
  border-radius:20px;border:1px solid #30363d;white-space:nowrap;}
#btns{position:fixed;bottom:14px;right:10px;display:flex;gap:6px;}
#btns button{background:#1d4ed8;color:#fff;border:none;padding:7px 12px;
  border-radius:6px;cursor:pointer;font-size:11px;font-family:monospace;}
</style></head><body>
<canvas id="c"></canvas>
<div id="hud">
 <div>Gen: <span id="gen">0</span></div>
 <div>Best: <span id="best">0.00</span> m</div>
 <div>Trial: <span id="trial">1</span>/10</div>
 <div>Dist: <span id="dist">0.00</span> m</div>
 <div>Tilt: <span id="tilt">0</span>&#176;</div>
 <div>Time: <span id="upt">0.0</span>s</div>
 <div>Status: <span id="fallst">OK</span></div>
</div>
<div id="joints">
 <div style="color:#38bdf8;margin-bottom:5px">Motors (degrees)</div>
 <div class="jrow"><span class="jlbl">L-Hip</span><div class="jtrk"><div class="jfil" id="j0" style="background:#3b82f6"></div></div><span class="jval" id="a0">0&#176;</span></div>
 <div class="jrow"><span class="jlbl">L-Kne</span><div class="jtrk"><div class="jfil" id="j1" style="background:#3b82f6"></div></div><span class="jval" id="a1">0&#176;</span></div>
 <div class="jrow"><span class="jlbl">R-Hip</span><div class="jtrk"><div class="jfil" id="j2" style="background:#3b82f6"></div></div><span class="jval" id="a2">0&#176;</span></div>
 <div class="jrow"><span class="jlbl">R-Kne</span><div class="jtrk"><div class="jfil" id="j3" style="background:#3b82f6"></div></div><span class="jval" id="a3">0&#176;</span></div>
 <div style="margin-top:6px;color:#94a3b8;font-size:10px">Green foot = ground contact</div>
</div>
<div id="status">Blue Fish learning to walk...</div>
<div id="btns">
 <button id="spdbtn" onclick="toggleSpd()">Speed Up</button>
 <button onclick="syncReal()">Sync Robot</button>
</div>
<script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>
<script>
// ============================================================
//  REALISTIC PHYSICS ENGINE  (2-D sagittal plane)
//  Servo motors drive FK; contact forces drive torso dynamics
// ============================================================
var G_   = 9.81;    // gravity m/s^2
var TM   = 1.8;     // torso mass kg
var TI   = 0.42;    // torso rotational inertia kg*m^2
var UL   = 0.48;    // upper leg length m
var LLS  = 0.52;    // lower leg + foot contact length m
var HX   = 0.21;    // hip lateral offset from torso CM m
var HYL  = -0.50;   // hip below torso CM m
var SMAX = 7.0;     // servo max speed rad/s
var STRQ = 20.0;    // servo stall torque N*m
var GK   = 2800;    // ground spring stiffness N/m
var GB   = 160;     // ground spring damping N*s/m
var MU   = 0.72;    // friction coefficient
var TSEC = 4.0;     // trial duration seconds
var POP  = 10;      // population size

function clamp(v,lo,hi){return v<lo?lo:v>hi?hi:v;}
function deg(r){return Math.round(r*57.296);}

// ── Physics state ──
var ph; // {x,y,vx,vy,th,om,alive,t}
var sa=[0,0,0,0]; // servo actual angles rad [LHip,LKne,RHip,RKne]
var st=[0,0,0,0]; // servo target angles rad

function resetPhys(g,t0){
  ph={x:0,y:1.5,vx:0,vy:0,th:0,om:0,alive:true,t:0};
  sa=[0,0,0,0]; st=[0,0,0,0];
  t0=t0||0;
  geneTargets(g,t0);
}

function geneTargets(g,t){
  for(var i=0;i<4;i++)
    st[i]=g.amp[i]*Math.sin(2*Math.PI*g.freq[i]*t+g.phase[i])+g.off[i];
}

// Forward kinematics: returns hip,knee,foot world positions for one leg
function fk(sideIdx){
  var hi=sideIdx*2, ki=hi+1;
  var ha=sa[hi], ka=Math.max(0,sa[ki]);
  var side=sideIdx===0?-1:1;
  var c=Math.cos(ph.th), s=Math.sin(ph.th);
  var hx=ph.x+c*(side*HX)-s*HYL;
  var hy=ph.y+s*(side*HX)+c*HYL;
  var hatot=ph.th+ha;
  var kx=hx+UL*Math.sin(hatot);
  var ky=hy-UL*Math.cos(hatot);
  var katot=hatot-ka;
  var fx=kx+LLS*Math.sin(katot);
  var fy=ky-LLS*Math.cos(katot);
  return{hx:hx,hy:hy,kx:kx,ky:ky,fx:fx,fy:fy};
}

function stepPhys(dt){
  if(!ph.alive)return;
  ph.t+=dt;

  // --- 1. Servo dynamics (position-controlled, speed & torque limited) ---
  var torqueUsed=0;
  for(var i=0;i<4;i++){
    var err=st[i]-sa[i];
    var maxd=SMAX*dt;
    var demand=clamp(err,-maxd,maxd);
    // Torque required proportional to angular acceleration demand
    var trq=Math.abs(err/dt)*0.08;
    if(trq>STRQ) demand*=STRQ/trq; // torque limit
    sa[i]+=demand;
    // Physical angle limits: hip +-75 deg, knee 0-100 deg
    if(i%2===0) sa[i]=clamp(sa[i],-1.31,1.31);
    else        sa[i]=clamp(sa[i], 0.0, 1.75);
    torqueUsed+=Math.abs(err);
  }

  // --- 2. Ground contact forces from both feet ---
  var Fx=0,Fy=0,Tau=0;
  for(var s=0;s<2;s++){
    var leg=fk(s);
    var pen=-leg.fy; // penetration below y=0
    if(pen>0.001){
      // Foot velocity from torso kinematics
      var rx=leg.fx-ph.x, ry=leg.fy-ph.y;
      var vfx=ph.vx-ph.om*ry;
      var vfy=ph.vy+ph.om*rx;
      // Spring-damper normal force (no pull)
      var fn=Math.max(0, GK*pen - GB*vfy);
      // Coulomb friction (velocity-dependent blend for stability)
      var slip=Math.abs(vfx);
      var mu=slip>0.05?MU:MU*(slip/0.05);
      var ff=-mu*fn*Math.sign(vfx);
      Fx+=ff; Fy+=fn;
      // Torque about torso CM
      Tau+=rx*fn - ry*ff;
    }
  }

  // --- 3. Newton's 2nd law on torso ---
  var ax=Fx/TM;
  var ay=Fy/TM - G_;
  var alpha=Tau/TI;

  ph.vx+=ax*dt; ph.vx*=Math.pow(0.985,dt*60); // small air drag
  ph.vy+=ay*dt;
  ph.om+=alpha*dt; ph.om*=Math.pow(0.90,dt*60);

  ph.x+=ph.vx*dt;
  ph.y+=ph.vy*dt;
  ph.th+=ph.om*dt;

  // Floor guard for torso CM (catastrophic fall)
  if(ph.y<0.25){ph.y=0.25;ph.vy=Math.max(0,ph.vy);}

  // Fall detection
  if(Math.abs(ph.th)>1.3) ph.alive=false;  // tipped >75 deg
  if(ph.y<0.42) ph.alive=false;            // torso too low
}

// ============================================================
//  GENETIC ALGORITHM
// ============================================================
function newGene(){
  return{
    amp: [0.35+Math.random()*0.65, 0.15+Math.random()*0.55,
          0.35+Math.random()*0.65, 0.15+Math.random()*0.55],
    freq:[0.6+Math.random()*1.6,  0.6+Math.random()*1.6,
          0.6+Math.random()*1.6,  0.6+Math.random()*1.6],
    phase:[Math.random()*6.28, Math.random()*6.28,
           Math.random()*6.28+Math.PI, Math.random()*6.28],
    off: [(Math.random()-.5)*.3, Math.random()*.25,
          (Math.random()-.5)*.3, Math.random()*.25]
  };
}

function mutate(g){
  var n=JSON.parse(JSON.stringify(g));
  for(var j=0;j<4;j++){
    if(Math.random()<.45) n.amp[j]=Math.max(0.05,n.amp[j]+(Math.random()-.5)*.35);
    if(Math.random()<.3)  n.freq[j]=Math.max(0.2,n.freq[j]+(Math.random()-.5)*.5);
    if(Math.random()<.5)  n.phase[j]+=(Math.random()-.5)*1.2;
    if(Math.random()<.3)  n.off[j]=clamp(n.off[j]+(Math.random()-.5)*.12,-0.5,0.5);
  }
  return n;
}

function cross(a,b){
  var n=JSON.parse(JSON.stringify(a));
  for(var j=0;j<4;j++) if(Math.random()<.5){
    n.amp[j]=b.amp[j];n.freq[j]=b.freq[j];n.phase[j]=b.phase[j];n.off[j]=b.off[j];
  }
  return n;
}

var pop=Array.from({length:POP},function(){return{gene:newGene(),fit:0};});
var genNum=0,ti=0,tt=0,bestFit=0,bestGene=null;

function evolve(){
  pop.sort(function(a,b){return b.fit-a.fit;});
  if(pop[0].fit>bestFit){bestFit=pop[0].fit;bestGene=JSON.parse(JSON.stringify(pop[0].gene));}
  genNum++;
  document.getElementById('status').textContent=
    genNum<=2?'Testing random motor patterns...':
    bestFit<0.2?'Still figuring out balance...':
    bestFit<0.8?'Found something — motors learning!':
    bestFit<2?'Walking attempt! Gen '+genNum:
    bestFit<5?'Walking! Best: '+bestFit.toFixed(1)+'m — Gen '+genNum:
    'Blue Fish walks! '+bestFit.toFixed(1)+'m in '+genNum+' gens';
  var next=[
    {gene:JSON.parse(JSON.stringify(pop[0].gene)),fit:0},
    {gene:JSON.parse(JSON.stringify(pop[1].gene)),fit:0}
  ];
  for(var i=2;i<POP;i++){
    var g=Math.random()<.5
      ?mutate(pop[Math.floor(Math.random()*3)].gene)
      :mutate(cross(pop[0].gene,pop[1+Math.floor(Math.random()*3)].gene));
    next.push({gene:g,fit:0});
  }
  pop=next;ti=0;tt=0;
  resetPhys(pop[0].gene);
}

// ============================================================
//  THREE.JS SCENE
// ============================================================
var scene=new THREE.Scene();
scene.background=new THREE.Color(0x030810);
scene.fog=new THREE.FogExp2(0x030810,0.020);
var cam=new THREE.PerspectiveCamera(55,innerWidth/innerHeight,0.1,300);
cam.position.set(-4,3,5);cam.lookAt(0,1.2,0);
var ren=new THREE.WebGLRenderer({canvas:document.getElementById('c'),antialias:true});
ren.setPixelRatio(devicePixelRatio);ren.setSize(innerWidth,innerHeight);
ren.shadowMap.enabled=true;ren.shadowMap.type=THREE.PCFSoftShadowMap;

scene.add(new THREE.AmbientLight(0x1a2a4a,2));
var sun=new THREE.DirectionalLight(0x9bc8f0,2.5);
sun.position.set(8,14,6);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);scene.add(sun);
var rim=new THREE.DirectionalLight(0x2b4f99,1.2);rim.position.set(-8,3,-6);scene.add(rim);

var fl=new THREE.Mesh(new THREE.PlaneGeometry(600,600),
  new THREE.MeshLambertMaterial({color:0x08111f}));
fl.rotation.x=-Math.PI/2;fl.receiveShadow=true;scene.add(fl);
scene.add(new THREE.GridHelper(600,200,0x112236,0x0a1a2e));
for(var mi=1;mi<=40;mi++){
  var mc=mi%5===0?0xfbbf24:0x1d4ed8;
  var mk=new THREE.Mesh(new THREE.CylinderGeometry(0.04,0.04,0.5,8),
    new THREE.MeshLambertMaterial({color:mc,emissive:mi%5===0?new THREE.Color(0x92400e):new THREE.Color(0)}));
  mk.position.set(mi*2,0.25,0);scene.add(mk);
}

// --- Robot materials ---
var bfM=new THREE.MeshLambertMaterial({color:0xdce8f8});
var jM =new THREE.MeshLambertMaterial({color:0x1a56db});
var eyM=new THREE.MeshLambertMaterial({color:0x60a5fa,emissive:new THREE.Color(0x1e3a8a)});
var srnM=new THREE.MeshLambertMaterial({color:0x020c18});
var ftM=new THREE.MeshLambertMaterial({color:0x1e40af});
var aballM=new THREE.MeshLambertMaterial({color:0x93c5fd,emissive:new THREE.Color(0x3b82f6)});

// --- Torso group (positioned at torso CM) ---
var robot=new THREE.Group();

var torsoV=new THREE.Mesh(new THREE.BoxGeometry(0.58,0.78,0.38),bfM);
torsoV.castShadow=true;robot.add(torsoV);
var srnV=new THREE.Mesh(new THREE.BoxGeometry(0.28,0.18,0.02),srnM);
srnV.position.set(0,0.12,0.2);torsoV.add(srnV);

var headV=new THREE.Mesh(new THREE.BoxGeometry(0.48,0.48,0.40),bfM);
headV.position.y=0.63;headV.castShadow=true;robot.add(headV);
var eyeV=new THREE.Mesh(new THREE.SphereGeometry(0.11,12,12),eyM);
eyeV.position.set(0.08,0,0.21);headV.add(eyeV);
var lnsV=new THREE.Mesh(new THREE.TorusGeometry(0.11,0.025,8,16),jM);
lnsV.position.set(0.08,0,0.21);lnsV.rotation.y=Math.PI/2;headV.add(lnsV);
var antV=new THREE.Mesh(new THREE.CylinderGeometry(0.02,0.02,0.38,8),jM);
antV.position.y=0.43;headV.add(antV);
var aballV=new THREE.Mesh(new THREE.SphereGeometry(0.055,8,8),aballM);
aballV.position.y=0.62;headV.add(aballV);
[-1,1].forEach(function(sx){
  var sd=new THREE.Mesh(new THREE.CylinderGeometry(0.09,0.09,0.06,12),jM);
  sd.rotation.z=Math.PI/2;sd.position.set(sx*0.37,0.1,0);robot.add(sd);
});

// --- Legs ---
var legs3=[];
[-1,1].forEach(function(sx,idx){
  var hip=new THREE.Group();hip.position.set(sx*0.21,HYL,0);
  var hd=new THREE.Mesh(new THREE.CylinderGeometry(0.09,0.09,0.06,12),jM);
  hd.rotation.z=Math.PI/2;hip.add(hd);
  var ul=new THREE.Mesh(new THREE.BoxGeometry(0.14,UL,0.14),bfM);
  ul.position.y=-UL/2;ul.castShadow=true;hip.add(ul);
  var kne=new THREE.Group();kne.position.y=-UL;
  var kd=new THREE.Mesh(new THREE.CylinderGeometry(0.08,0.08,0.06,12),jM);
  kd.rotation.z=Math.PI/2;kne.add(kd);
  var ll=new THREE.Mesh(new THREE.BoxGeometry(0.11,LLS-0.08,0.11),bfM);
  ll.position.y=-(LLS-0.08)/2;ll.castShadow=true;kne.add(ll);
  var ft=new THREE.Mesh(new THREE.BoxGeometry(0.17,0.075,0.28),ftM);
  ft.position.set(0,-LLS+0.04,0.05);ft.castShadow=true;kne.add(ft);
  // Contact indicator
  var ciM=new THREE.MeshLambertMaterial({color:0xef4444,emissive:new THREE.Color(0x7f1d1d)});
  var ci=new THREE.Mesh(new THREE.SphereGeometry(0.055,8,8),ciM);
  ci.position.set(0,-LLS+0.0,0.05);kne.add(ci);
  hip.add(kne);robot.add(hip);
  legs3.push({hip:hip,kne:kne,ciM:ciM});
});
scene.add(robot);

// Fall markers
var fallM=new THREE.MeshBasicMaterial({color:0xef4444});
var trail=[];
function addFallMark(x){
  var m=new THREE.Mesh(new THREE.SphereGeometry(0.07,6,6),fallM);
  m.position.set(x,0.07,0.6);scene.add(m);trail.push(m);
  if(trail.length>60)scene.remove(trail.shift());
}

// ============================================================
//  MAIN LOOP
// ============================================================
var SIM_SPEED=1;
function toggleSpd(){
  SIM_SPEED=SIM_SPEED===1?8:SIM_SPEED===8?20:1;
  document.getElementById('spdbtn').textContent=
    SIM_SPEED===1?'Speed Up':SIM_SPEED===8?'Max Speed':'Normal';
}

var camX=0;
var lastMs=performance.now();

function loop(){
  requestAnimationFrame(loop);
  var now=performance.now(),rawDt=Math.min((now-lastMs)/1000,0.05);
  lastMs=now;

  for(var step=0;step<SIM_SPEED;step++){
    var dt=rawDt/SIM_SPEED;
    tt+=dt;
    geneTargets(pop[ti].gene,tt);
    stepPhys(dt);

    if(tt>=TSEC||!ph.alive){
      var fit=Math.max(0, ph.alive?ph.x : ph.x*0.4);
      pop[ti].fit=fit;
      if(!ph.alive&&SIM_SPEED===1) addFallMark(ph.x);
      ti++;
      if(ti>=POP) evolve();
      else{tt=0;resetPhys(pop[ti].gene);}
    }
  }

  // --- Sync Three.js to physics ---
  robot.position.set(ph.x, ph.y, 0);
  robot.rotation.z = -ph.th;

  legs3[0].hip.rotation.x = sa[0];
  legs3[0].kne.rotation.x =-Math.max(0,sa[1]);
  legs3[1].hip.rotation.x = sa[2];
  legs3[1].kne.rotation.x =-Math.max(0,sa[3]);

  // Contact indicator colours
  for(var s=0;s<2;s++){
    var leg=fk(s);
    var ct=leg.fy<0.02;
    legs3[s].ciM.color.setHex(ct?0x22c55e:0xef4444);
    legs3[s].ciM.emissive.setHex(ct?0x166534:0x7f1d1d);
  }

  // --- HUD ---
  document.getElementById('dist').textContent=ph.x.toFixed(2);
  document.getElementById('trial').textContent=(ti+1)+'/'+POP;
  document.getElementById('gen').textContent=genNum;
  document.getElementById('best').textContent=bestFit.toFixed(2);
  document.getElementById('tilt').textContent=deg(ph.th);
  document.getElementById('upt').textContent=tt.toFixed(1);
  document.getElementById('fallst').textContent=ph.alive?'OK':'FALLEN';
  document.getElementById('fallst').style.color=ph.alive?'#22c55e':'#ef4444';

  // --- Joint panel ---
  var maxdeg=[75,100,75,100];
  for(var i=0;i<4;i++){
    var d=deg(sa[i]);
    document.getElementById('a'+i).textContent=d+'&#176;';
    var pct=i%2===0?(50+d/maxdeg[i]*50):(d/maxdeg[i]*100);
    document.getElementById('j'+i).style.width=clamp(pct,0,100)+'%';
    // Red if near limit
    var near=Math.abs(d)>maxdeg[i]*0.85;
    document.getElementById('j'+i).style.background=near?'#ef4444':'#3b82f6';
  }

  // Antenna blink
  aballM.emissive.lerpColors(
    new THREE.Color(0x1e3a8a),new THREE.Color(0x93c5fd),
    0.5+0.5*Math.sin(now*0.004));

  // Camera follow
  camX+=(ph.x-camX)*0.04;
  cam.position.x=camX-4;
  cam.position.y=2.5+ph.y*0.3;
  cam.lookAt(camX,ph.y+0.4,0);

  ren.render(scene,cam);
}

// Sync real hardware servos
function syncReal(){
  var angles=sa.map(function(a){return Math.round(a*57.3);});
  fetch('/servos',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({angles:angles})}).catch(function(){});
}

window.addEventListener('resize',function(){
  cam.aspect=innerWidth/innerHeight;
  cam.updateProjectionMatrix();
  ren.setSize(innerWidth,innerHeight);
});

resetPhys(pop[0].gene);
loop();
</script></body></html>""")

    def _chat_page(self):
        self._send_html("""<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8"><title>Blue Fish v3</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
*{box-sizing:border-box;margin:0;padding:0;}
body{background:#0d1117;color:#e6edf3;font-family:monospace;overflow:hidden;height:100dvh;}
.app{display:grid;grid-template-columns:1fr 420px;height:100dvh;}
.phdr{padding:12px 16px;border-bottom:1px solid #30363d;display:flex;
  align-items:center;gap:8px;font-size:14px;font-weight:700;letter-spacing:2px;}
/* ── Chat ── */
.chat{display:flex;flex-direction:column;}
.chat .phdr{color:#38bdf8;border-right:1px solid #30363d;}
.dot{width:8px;height:8px;border-radius:50%;background:#3fb950;flex-shrink:0;
  animation:pulse 2s ease-in-out infinite;}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.3}}
#log{flex:1;overflow-y:auto;padding:14px;display:flex;
  flex-direction:column;gap:8px;border-right:1px solid #30363d;}
.msg{max-width:85%;padding:9px 13px;border-radius:10px;
  line-height:1.5;font-size:13px;word-break:break-word;}
.user{background:#21262d;align-self:flex-end;border:1px solid #30363d;}
.bot{background:#0c2d4a;align-self:flex-start;border:1px solid #1f4e79;color:#7dd3fc;}
.typing{color:#484f58;font-style:italic;}
.cf{display:flex;gap:8px;padding:10px 14px;border-top:1px solid #30363d;border-right:1px solid #30363d;}
.cf input{flex:1;background:#161b22;color:#e6edf3;border:1px solid #30363d;
  border-radius:7px;padding:9px 13px;font-family:monospace;font-size:13px;outline:none;}
.cf input:focus{border-color:#38bdf8;}
.cf button{background:#38bdf8;color:#0d1117;border:none;border-radius:7px;
  padding:9px 16px;font-weight:700;cursor:pointer;font-family:monospace;font-size:13px;}
/* ── Profiles panel ── */
.profs{display:flex;flex-direction:column;overflow:hidden;}
.profs .phdr{color:#a5d6a7;justify-content:space-between;}
.hdr-l{display:flex;align-items:center;gap:8px;}
.new-btn{background:#1a3a2a;color:#3fb950;border:1px solid #3fb950;border-radius:6px;
  padding:4px 11px;font-family:monospace;font-size:12px;cursor:pointer;letter-spacing:1px;}
.new-btn:hover{background:#3fb950;color:#0d1117;}
#plist{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:10px;}
/* ── Card ── */
.card{background:#161b22;border:1px solid #30363d;border-radius:10px;overflow:hidden;}
.card-head{padding:10px 14px;display:flex;align-items:center;gap:8px;border-bottom:1px solid #21262d;}
.card-name{flex:1;font-size:14px;font-weight:700;cursor:pointer;user-select:none;}
.card-name:hover{color:#38bdf8;}
.card-sid{font-size:10px;color:#30363d;}
.del-btn,.enroll-btn{background:none;border:none;font-size:15px;cursor:pointer;
  padding:2px 6px;border-radius:4px;}
.del-btn{color:#484f58;}
.del-btn:hover{color:#f85149;background:#2d1515;}
.enroll-btn{color:#484f58;}
.enroll-btn:hover{color:#3fb950;background:#0d2a1a;}
.rank-sel{background:#21262d;border:1px solid #30363d;border-radius:5px;
  font-family:monospace;font-size:11px;padding:3px 6px;cursor:pointer;outline:none;color:#484f58;}
.rank-sel.r1{border-color:#d29922;color:#d29922;background:#1c1500;}
.rank-sel.r2{border-color:#38bdf8;color:#38bdf8;background:#001525;}
.rank-sel.r3{border-color:#30363d;color:#484f58;}
.card-body{padding:12px 14px;display:flex;flex-direction:column;gap:9px;}
/* IQ */
.iq-row{display:flex;align-items:center;gap:8px;}
.iq-lbl{font-size:10px;color:#484f58;width:16px;}
.iq-bar{flex:1;height:7px;background:#21262d;border-radius:4px;overflow:hidden;}
.iq-fill{height:100%;border-radius:4px;transition:width .4s,background .4s;}
.iq-val{font-size:13px;font-weight:700;cursor:pointer;min-width:28px;text-align:right;}
.iq-val:hover{text-decoration:underline;}
/* Stats */
.stats{font-size:11px;color:#484f58;line-height:1.7;}
/* Facts */
.facts-lbl{font-size:10px;color:#484f58;letter-spacing:1px;margin-bottom:5px;}
.fact-item{display:flex;align-items:flex-start;gap:5px;padding:2px 0;}
.fact-txt{flex:1;font-size:12px;color:#c9d1d9;line-height:1.4;}
.fact-x{background:none;border:none;color:#484f58;cursor:pointer;
  font-size:14px;line-height:1;padding:0 2px;flex-shrink:0;}
.fact-x:hover{color:#f85149;}
.fact-add{display:flex;gap:6px;margin-top:4px;}
.fact-add input{flex:1;background:#0d1117;color:#e6edf3;border:1px solid #30363d;
  border-radius:5px;padding:5px 9px;font-family:monospace;font-size:12px;outline:none;}
.fact-add input:focus{border-color:#38bdf8;}
.fact-add button{background:#0c2d4a;color:#38bdf8;border:1px solid #1f4e79;
  border-radius:5px;padding:5px 10px;font-family:monospace;font-size:12px;cursor:pointer;}
.fact-add button:hover{background:#1f4e79;}
.empty{color:#484f58;font-size:12px;text-align:center;padding:36px 12px;line-height:1.8;}
/* inline edit */
.e-inp{background:#0d1117!important;color:#e6edf3!important;border:1px solid #38bdf8!important;
  border-radius:5px;padding:3px 7px;font-family:monospace;font-size:13px;outline:none;width:100%;}
/* modal */
.mbg{display:none;position:fixed;inset:0;background:rgba(0,0,0,.78);
  z-index:100;align-items:center;justify-content:center;}
.mbg.show{display:flex;}
.modal{background:#161b22;border:1px solid #30363d;border-radius:12px;padding:24px;width:280px;}
.modal h3{color:#a5d6a7;letter-spacing:2px;font-size:13px;margin-bottom:14px;}
.mlbl{font-size:10px;color:#484f58;margin-top:12px;margin-bottom:4px;letter-spacing:1px;}
.modal input{width:100%;background:#0d1117;color:#e6edf3;border:1px solid #30363d;
  border-radius:6px;padding:8px 11px;font-family:monospace;font-size:13px;outline:none;}
.modal input:focus{border-color:#38bdf8;}
.mbtns{display:flex;gap:8px;margin-top:18px;}
.mbtns button{flex:1;padding:9px;border-radius:6px;border:none;
  font-family:monospace;font-size:13px;font-weight:700;cursor:pointer;}
.bok{background:#3fb950;color:#0d1117;}
.bok:hover{background:#4fc761;}
.bno{background:#21262d;color:#e6edf3;}
.bno:hover{background:#30363d;}
/* responsive */
@media(max-width:720px){
  .app{grid-template-columns:1fr;grid-template-rows:1fr 1fr;}
  .chat{border-right:none;}
  #log,.cf{border-right:none;}
}
/* ── Simulation tab ── */
.tab-bar{display:flex;border-bottom:1px solid #30363d;}
.tab-btn{flex:1;padding:8px 0;font-family:monospace;font-size:11px;font-weight:700;
  letter-spacing:1.5px;border:none;background:none;cursor:pointer;color:#484f58;
  border-bottom:2px solid transparent;margin-bottom:-1px;}
.tab-btn.active{color:#38bdf8;border-bottom-color:#38bdf8;}
.tab-pane{display:none;flex:1;min-height:0;flex-direction:column;}
.tab-pane.active{display:flex;}
#sim-wrap{flex:1;min-height:150px;position:relative;background:#050c18;overflow:hidden;}
#sim-canvas{display:block;}
.sim-bar{display:flex;gap:6px;padding:8px 10px;border-top:1px solid #30363d;flex-shrink:0;}
.sim-bar input{flex:1;background:#161b22;color:#e6edf3;border:1px solid #30363d;
  border-radius:7px;padding:7px 11px;font-family:monospace;font-size:12px;outline:none;}
.sim-bar input:focus{border-color:#38bdf8;}
.sim-bar button{background:#38bdf8;color:#0d1117;border:none;border-radius:7px;
  padding:7px 14px;font-weight:700;cursor:pointer;font-family:monospace;font-size:12px;}
.sim-presets{display:flex;flex-wrap:wrap;gap:4px;padding:0 10px 8px;flex-shrink:0;}
.sim-presets button{font-size:10px;padding:3px 8px;background:rgba(56,189,248,0.08);
  border:1px solid rgba(56,189,248,0.2);color:#38bdf8;border-radius:5px;cursor:pointer;
  font-family:monospace;}
</style>
</head>
<body>
<div class="app">
  <div class="chat">
    <div class="phdr"><div class="dot"></div>🐟 BLUE FISH v3.0
      <span id="stats-bar" style="margin-left:auto;display:flex;gap:12px;font-size:11px;color:#484f58;font-weight:normal;letter-spacing:0;"></span>
    </div>
    <div id="log"></div>
    <form class="cf" id="cf">
      <input id="ci" placeholder="Type a message..." autocomplete="off">
      <button type="submit">Send</button>
    </form>
  </div>
  <div class="profs">
    <div class="phdr">
      <div class="hdr-l">🐟 BLUE FISH <span id="pcnt" style="color:#484f58;font-size:11px;font-weight:normal;"></span></div>
      <button class="new-btn" id="new-btn">+ NEW</button>
    </div>
    <div class="tab-bar">
      <button class="tab-btn active" id="tbp" onclick="switchTab('profiles')">👤 PROFILES</button>
      <button class="tab-btn" id="tbs" onclick="switchTab('sim')">🤖 SIMULATION</button>
    </div>
    <div class="tab-pane active" id="tab-profiles">
      <div id="enroll-banner" style="display:none;background:#0d2a1a;border:1px solid #3fb950;border-radius:6px;padding:10px 14px;margin:8px 12px 0;font-size:12px;color:#8b949e;line-height:1.6;">
        🎤 <span id="enroll-msg">Voice enrollment in progress...</span>
        <button type="button" onclick="document.getElementById('enroll-banner').style.display='none';clearInterval(_enrollPoll);_enrollPoll=null;" style="float:right;background:none;border:none;color:#484f58;cursor:pointer;font-size:14px;line-height:1;">×</button>
      </div>
      <div id="plist"></div>
    </div>
    <div id="tab-sim" style="display:none;flex-direction:column;">
      <iframe id="sim-frame" src="/sim" style="width:100%;border:none;display:block;flex:1;" scrolling="no"></iframe>
    </div>
  </div>
</div>
<div class="mbg" id="modal">
  <div class="modal">
    <h3>NEW PROFILE</h3>
    <div class="mlbl">NAME</div>
    <input id="mn" placeholder="e.g. Eamonn">
    <div class="mlbl">INTELLIGENCE (1–100)</div>
    <input id="mi" type="number" min="1" max="100" value="50">
    <div class="mlbl">RANK</div>
    <select id="mr" style="width:100%;background:#0d1117;color:#e6edf3;border:1px solid #30363d;border-radius:6px;padding:8px 11px;font-family:monospace;font-size:13px;outline:none;">
      <option value="3">● Civilian</option>
      <option value="2">◆ Officer</option>
      <option value="1">★ Commander</option>
    </select>
    <div class="mbtns">
      <button type="button" class="bno" id="mcx">Cancel</button>
      <button type="button" class="bok" id="mok">Create</button>
    </div>
  </div>
</div>
<script>
var pending = false;

function esc(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function iqColor(v) {
  if (v < 34) return '#f85149';
  if (v < 67) return '#d29922';
  return '#3fb950';
}
function ago(str) {
  if (!str) return '—';
  var d = new Date(str.replace(' ','T'));
  if (isNaN(d)) return str;
  var s = Math.floor((Date.now() - d) / 1000);
  if (s < 60)    return 'just now';
  if (s < 3600)  return Math.floor(s/60) + 'm ago';
  if (s < 86400) return Math.floor(s/3600) + 'h ago';
  return Math.floor(s/86400) + 'd ago';
}
function post(url, data, cb) {
  var body = Object.keys(data).map(function(k){ return k+'='+encodeURIComponent(data[k]); }).join('&');
  fetch(url, {method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'}, body:body})
    .then(function(r){ return r.json(); })
    .then(cb || function(){})
    .catch(function(e) { console.error(url, e); if (cb) cb({ok: false, error: String(e)}); });
}

function renderProfiles(ps) {
  var el = document.getElementById('plist');
  var ids = Object.keys(ps);
  document.getElementById('pcnt').textContent = ids.length ? '(' + ids.length + ')' : '';
  if (!ids.length) {
    el.innerHTML = '<div class="empty">No voice profiles yet.<br>Blue Fish creates one automatically<br>the first time it hears a new voice.<br><br>Or tap <strong style="color:#3fb950">+ NEW</strong> to add one manually.</div>';
    return;
  }
  el.innerHTML = '';
  ids.forEach(function(sid) {
    var p = ps[sid];
    var iq   = parseInt(p.intelligence) || 50;
    var col  = iqColor(iq);
    var rnk  = parseInt(p.rank) || 3;
    var facts = p.facts || [];

    var factsHtml = '';
    if (facts.length) {
      factsHtml = '<div><div class="facts-lbl">FACTS</div>';
      facts.forEach(function(f, i) {
        factsHtml += '<div class="fact-item">'
          + '<span class="fact-txt">' + esc(f) + '</span>'
          + '<button class="fact-x" data-sid="' + esc(sid) + '" data-idx="' + i + '">×</button>'
          + '</div>';
      });
      factsHtml += '</div>';
    }

    var card = document.createElement('div');
    card.className = 'card';
    card.innerHTML =
      '<div class="card-head">'
      + '<span class="card-name" data-sid="' + esc(sid) + '">' + esc(p.name || sid) + '</span>'
      + '<select class="rank-sel r' + rnk + '" data-sid="' + esc(sid) + '">'
      + '<option value="1"' + (rnk===1?' selected':'') + '>★ Commander</option>'
      + '<option value="2"' + (rnk===2?' selected':'') + '>◆ Officer</option>'
      + '<option value="3"' + (rnk===3?' selected':'') + '>● Civilian</option>'
      + '</select>'
      + '<span class="card-sid">' + esc(sid) + '</span>'
      + '<button type="button" class="enroll-btn" data-sid="' + esc(sid) + '" title="Enroll voice">🎤</button>'
      + '<button type="button" class="del-btn" data-sid="' + esc(sid) + '" title="Delete">🗑</button>'
      + '</div>'
      + '<div class="card-body">'
      + '<div class="iq-row">'
      + '<span class="iq-lbl">IQ</span>'
      + '<div class="iq-bar"><div class="iq-fill" style="width:' + iq + '%;background:' + col + '"></div></div>'
      + '<span class="iq-val" data-sid="' + esc(sid) + '" data-iq="' + iq + '">' + iq + '</span>'
      + '</div>'
      + '<div class="stats">'
      + esc(p.interactions || 0) + ' interactions'
      + ' &nbsp;·&nbsp; joined ' + esc(p.first_seen || '—')
      + '<br>last seen: ' + ago(p.last_seen)
      + (p.fingerprint ? '' : ' &nbsp;<span style="color:#484f58;font-size:10px;">(manual)</span>')
      + '</div>'
      + factsHtml
      + '<div class="fact-add">'
      + '<input class="fa-inp" data-sid="' + esc(sid) + '" placeholder="Add a fact...">'
      + '<button class="fa-btn" data-sid="' + esc(sid) + '">+</button>'
      + '</div>'
      + '</div>';
    el.appendChild(card);
  });
}

function loadProfiles() {
  fetch('/profiles').then(function(r){ return r.json(); }).then(renderProfiles).catch(console.error);
}

// ── Event delegation for all profile interactions ──
document.getElementById('plist').addEventListener('click', function(e) {
  var t = e.target;
  var sid = t.dataset.sid;
  if (t.classList.contains('fact-x')) {
    post('/profile/fact/del', {id: sid, idx: t.dataset.idx}, loadProfiles);
  } else if (t.classList.contains('enroll-btn')) {
    var pname = t.closest('.card').querySelector('.card-name').textContent;
    if (confirm('Start voice enrollment for ' + pname + '?\n\nBlue Fish will ask them to say the alphabet.')) {
      post('/profile/enroll', {id: sid}, function(r) {
        if (r.ok) showEnrollBanner();
      });
    }
  } else if (t.classList.contains('del-btn')) {
    if (confirm('Delete ' + sid + ' permanently?'))
      post('/profile/delete', {id: sid}, loadProfiles);
  } else if (t.classList.contains('card-name')) {
    editName(sid, t.textContent, t);
  } else if (t.classList.contains('iq-val')) {
    editIQ(sid, t.dataset.iq, t);
  } else if (t.classList.contains('fa-btn')) {
    var inp = document.querySelector('.fa-inp[data-sid="' + sid + '"]');
    if (inp) submitFact(sid, inp);
  }
});
document.getElementById('plist').addEventListener('keydown', function(e) {
  if (e.key === 'Enter' && e.target.classList.contains('fa-inp')) {
    e.preventDefault();
    submitFact(e.target.dataset.sid, e.target);
  }
});
document.getElementById('plist').addEventListener('change', function(e) {
  if (e.target.classList.contains('rank-sel')) {
    var val = e.target.value;
    e.target.className = 'rank-sel r' + val;
    post('/profile/update', {id: e.target.dataset.sid, field: 'rank', value: val}, function(){});
  }
});
function submitFact(sid, inp) {
  var f = (inp.value || '').trim();
  if (!f) return;
  post('/profile/fact/add', {id: sid, fact: f}, function(){ inp.value = ''; loadProfiles(); });
}

// ── Inline edit: name ──
function editName(sid, cur, el) {
  var inp = document.createElement('input');
  inp.className = 'e-inp'; inp.value = cur;
  el.textContent = ''; el.appendChild(inp);
  inp.focus(); inp.select();
  inp.onblur = function() {
    var v = (inp.value || '').trim();
    if (!v) { loadProfiles(); return; }
    post('/profile/update', {id: sid, field: 'name', value: v}, loadProfiles);
  };
  inp.onkeydown = function(e) {
    if (e.key === 'Enter') inp.blur();
    if (e.key === 'Escape') { inp.value = cur; inp.blur(); }
  };
}

// ── Inline edit: IQ ──
function editIQ(sid, cur, el) {
  var inp = document.createElement('input');
  inp.className = 'e-inp'; inp.type = 'number'; inp.min = 1; inp.max = 100;
  inp.value = cur; inp.style.width = '52px'; inp.style.textAlign = 'center';
  el.textContent = ''; el.appendChild(inp);
  inp.focus(); inp.select();
  inp.onblur = function() {
    var v = Math.max(1, Math.min(100, parseInt(inp.value) || 50));
    post('/profile/update', {id: sid, field: 'intelligence', value: v}, loadProfiles);
  };
  inp.onkeydown = function(e) {
    if (e.key === 'Enter') inp.blur();
    if (e.key === 'Escape') { inp.value = cur; inp.blur(); }
  };
}

// ── Add profile modal ──
document.getElementById('new-btn').onclick = function() {
  document.getElementById('modal').classList.add('show');
  document.getElementById('mn').focus();
};
document.getElementById('mcx').onclick = closeModal;
document.getElementById('mok').onclick = createProfile;
document.getElementById('modal').addEventListener('click', function(e) { if (e.target === this) closeModal(); });
document.addEventListener('keydown', function(e) { if (e.key === 'Escape') closeModal(); });
document.getElementById('mn').onkeydown = function(e) { if (e.key === 'Enter') document.getElementById('mi').focus(); };
document.getElementById('mi').onkeydown = function(e) { if (e.key === 'Enter') createProfile(); };

function closeModal() { document.getElementById('modal').classList.remove('show'); }
function createProfile() {
  var name  = document.getElementById('mn').value.trim();
  var intel = Math.max(1, Math.min(100, parseInt(document.getElementById('mi').value) || 50));
  if (!name) { alert('Please enter a name first.'); return; }
  var rank  = parseInt(document.getElementById('mr').value) || 3;
  document.getElementById('mok').disabled = true;
  document.getElementById('mok').textContent = 'Creating...';
  post('/profile/add', {name: name, intel: intel, rank: rank}, function(r) {
    document.getElementById('mok').disabled = false;
    document.getElementById('mok').textContent = 'Create';
    if (r && r.ok) {
      closeModal();
      document.getElementById('mn').value = '';
      document.getElementById('mi').value = 50;
      loadProfiles();
      try { showEnrollBanner(); } catch(e) { console.error('Banner error:', e); }
    } else {
      alert('Could not create profile: ' + (r && r.error ? r.error : 'server did not respond'));
    }
  });
}

// ── Enrollment status banner ──
var _enrollPoll = null;
function showEnrollBanner() {
  var b = document.getElementById('enroll-banner');
  b.style.display = 'block';
  if (_enrollPoll) clearInterval(_enrollPoll);
  _enrollPoll = setInterval(function() {
    fetch('/enroll/status').then(function(r){ return r.json(); }).then(function(s) {
      if (!s.active) {
        document.getElementById('enroll-banner').style.display = 'none';
        clearInterval(_enrollPoll); _enrollPoll = null;
        loadProfiles();
      } else {
        var msg = 'Enrolling <b>' + esc(s.name) + '</b>';
        if (s.samples === 0) msg += ' — waiting for lowercase alphabet...';
        else if (s.round === 1) msg += ' — waiting for uppercase alphabet...';
        else msg += ' — ' + s.samples + ' sample' + (s.samples !== 1 ? 's' : '') + ' recorded. Say <i>done</i> to finish.';
        document.getElementById('enroll-msg').innerHTML = msg;
      }
    });
  }, 1500);
}

// ── Chat ──
function addMsg(text, cls) {
  var log = document.getElementById('log');
  var m = document.createElement('div');
  m.className = 'msg ' + cls; m.textContent = text;
  log.appendChild(m); log.scrollTop = log.scrollHeight;
  return m;
}
document.getElementById('cf').addEventListener('submit', function(e) {
  e.preventDefault();
  if (pending) return;
  var msg = document.getElementById('ci').value.trim();
  if (!msg) return;
  addMsg(msg, 'user');
  document.getElementById('ci').value = '';
  pending = true;
  var t = addMsg('thinking...', 'bot typing');
  fetch('/chat', {method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'}, body:'msg='+encodeURIComponent(msg)});
  var known = document.querySelectorAll('.bot:not(.typing)').length;
  (function poll() {
    fetch('/history').then(function(r){ return r.json(); }).then(function(h) {
      var bs = h.filter(function(m){ return m.role === 'assistant'; });
      if (bs.length > known) { t.remove(); addMsg(bs[bs.length-1].content, 'bot'); pending = false; }
      else setTimeout(poll, 500);
    });
  })();
});

// ── Stats bar ──
function loadStats() {
  fetch('/stats').then(function(r){ return r.json(); }).then(function(s) {
    var parts = [];
    if (s.battery !== null && s.battery !== undefined)
      parts.push('🔋 ' + s.battery + '%');
    if (s.cpu_temp !== null && s.cpu_temp !== undefined)
      parts.push('🌡 ' + s.cpu_temp + '°C');
    if (s.mem_pct !== null && s.mem_pct !== undefined)
      parts.push('💾 ' + s.mem_pct + '%');
    if (s.uptime)
      parts.push('⏱ ' + s.uptime);
    document.getElementById('stats-bar').textContent = parts.join('  ');
  }).catch(function(){});
}
loadStats();
setInterval(loadStats, 10000);

loadProfiles();
setInterval(loadProfiles, 20000);

// ── Tabs ──
function switchTab(tab) {
  var isSim = (tab === 'sim');
  document.getElementById('tbp').className = 'tab-btn' + (isSim ? '' : ' active');
  document.getElementById('tbs').className = 'tab-btn' + (isSim ? ' active' : '');
  document.getElementById('tab-profiles').style.display = isSim ? 'none' : 'flex';
  var simPane = document.getElementById('tab-sim');
  simPane.style.display = isSim ? 'flex' : 'none';
  if (isSim) {
    var profs = document.querySelector('.profs');
    var phdr = profs.querySelector('.phdr');
    var tabBar = profs.querySelector('.tab-bar');
    var h = (profs.offsetHeight || window.innerHeight) - phdr.offsetHeight - tabBar.offsetHeight;
    document.getElementById('sim-frame').style.height = Math.max(100, h) + 'px';
  }
}
/*
  function resize() {
    CW = wrap.clientWidth || wrap.offsetWidth || 400;
    CH = wrap.clientHeight || wrap.offsetHeight || 300;
    if (CW < 10 || CH < 10) return;
    simCanvas.width = CW * devicePixelRatio; simCanvas.height = CH * devicePixelRatio;
    simCanvas.style.width = CW+'px'; simCanvas.style.height = CH+'px';
    simCtx.setTransform(devicePixelRatio,0,0,devicePixelRatio,0,0);
    FLOOR_Y = CH - 50;
    if (SIM) { SIM.objects.glass.x=Math.round(CW*.62); SIM.objects.book.x=Math.round(CW*.45); SIM.objects.remote.x=Math.round(CW*.78); }
  }
  SIM = {
    frame:0,
    objects:{ glass:{color:'#60a5fa',found:false,pickedUp:false}, book:{color:'#f97316',found:false,pickedUp:false}, remote:{color:'#a78bfa',found:false,pickedUp:false} },
    fetched:[],
    bf:{ x:85, dir:1, walkPhase:0, state:'idle', target:null, held:null, leanT:0,
         thought:'', thoughtTimer:0, blinkT:160, blinkLen:0, ss:null }
  };
  resize();
  var ro = new ResizeObserver(function(){ simCtx.setTransform(1,0,0,1,0,0); resize(); });
  ro.observe(wrap);
  resize();
  document.getElementById('sim-in').addEventListener('keydown', function(e){ if(e.key==='Enter'){ simCmd(e.target.value); e.target.value=''; }});
  requestAnimationFrame(simLoop);
  // Poll chat history for real voice commands
  setInterval(simPollHistory, 2000);
}

var simColours = ['#60a5fa','#f97316','#a78bfa','#34d399','#fbbf24','#f87171','#e879f9'];
var simNextCol = 3;

function simPlace(name) {
  if (!SIM.objects[name]) {
    var idx = Object.keys(SIM.objects).length;
    SIM.objects[name] = { color: simColours[(simNextCol++)%simColours.length], found:false, pickedUp:false,
                          x: Math.round(180 + (idx*120)%(CW-280)) };
  } else if (!SIM.objects[name].x) {
    SIM.objects[name].x = Math.round(200 + Math.random()*(CW-350));
  }
}

function simCmd(text) {
  if (!simRunning) { switchTab('sim'); setTimeout(function(){ simCmd(text); }, 300); return; }
  text = (text||'').trim(); if (!text) return;
  var bf = SIM.bf;
  if (bf.state !== 'idle') return;
  var t = text.toLowerCase();
  var name = null;
  for (var k of Object.keys(SIM.objects)) { if (t.includes(k)) { name=k; break; } }
  if (!name) { var m=t.match(/(?:get|bring|fetch|grab|pick up)\s+(?:me\s+)?(?:my\s+)?(?:the\s+)?(.+)/); if(m) name=m[1].trim().replace(/[?.!\s]+$/,''); }
  if (!name) return;
  simPlace(name);
  bf.target = name;
  if (SIM.objects[name].found) {
    bf.state='walking_to'; bf.thought='On my way!'; bf.thoughtTimer=60;
  } else {
    bf.state='searching'; bf.ss={dir:1,timer:0,l:65,r:200};
    bf.thought='Searching\u2026'; bf.thoughtTimer=60;
  }
}

function simPollHistory() {
  if (!simRunning) return;
  fetch('/history').then(function(r){return r.json();}).then(function(hist){
    if (!hist||!hist.length) return;
    var last = hist[hist.length-1];
    if (last.role==='user' && last.content !== simLastCmd) {
      simLastCmd = last.content;
      simCmd(last.content);
    }
  }).catch(function(){});
}

function simLoop() {
  if (!simRunning) return;
  simUpdate(); simDraw();
  requestAnimationFrame(simLoop);
}

function simUpdate() {
  SIM.frame++; var bf=SIM.bf;
  bf.blinkT--; if(bf.blinkT<=0){if(bf.blinkLen>0){bf.blinkLen--;if(!bf.blinkLen)bf.blinkT=150+Math.random()*80;}else bf.blinkLen=5;}
  if(bf.thoughtTimer>0)bf.thoughtTimer--;
  var spd=2.6;
  switch(bf.state){
  case 'idle': bf.walkPhase+=0.02; break;
  case 'searching': {
    var ss=bf.ss; bf.x+=ss.dir*1.5; bf.dir=ss.dir; bf.walkPhase+=0.13;
    bf.thought='Looking for "'+bf.target+'"\u2026'; bf.thoughtTimer=25; ss.timer++;
    if(bf.x>=ss.r){ss.dir=-1;ss.r=Math.min(CW-45,ss.r+70);}
    if(bf.x<=ss.l){ss.dir=1;ss.l=Math.max(45,ss.l-70);}
    var o=SIM.objects[bf.target];
    if(o&&Math.abs(bf.x-o.x)<55){o.found=true;bf.thought='Found it!';bf.thoughtTimer=70;bf.state='walking_to';}
    else if(ss.timer>420){if(o)o.found=true;bf.thought='There it is!';bf.thoughtTimer=50;bf.state='walking_to';}
    break;
  }
  case 'walking_to': {
    var o=SIM.objects[bf.target]; if(!o){bf.state='idle';break;}
    var dx=o.x-bf.x;
    if(Math.abs(dx)<spd+1){bf.x=o.x;bf.state='picking_up';bf.leanT=0;}
    else{bf.dir=dx>0?1:-1;bf.x+=bf.dir*spd;bf.walkPhase+=0.19;}
    break;
  }
  case 'picking_up':
    bf.leanT=Math.min(1,bf.leanT+0.045);
    if(bf.leanT>=1){bf.held=bf.target;SIM.objects[bf.held].pickedUp=true;bf.thought='Got it!';bf.thoughtTimer=55;bf.state='returning';}
    break;
  case 'returning': {
    var dx=85-bf.x; bf.thought='Bringing the '+bf.held+'\u2026'; bf.thoughtTimer=25;
    if(Math.abs(dx)<spd+1){bf.x=85;bf.state='dropping';bf.leanT=0;bf.thought='Here you go!';bf.thoughtTimer=100;}
    else{bf.dir=dx>0?1:-1;bf.x+=bf.dir*spd;bf.walkPhase+=0.19;}
    break;
  }
  case 'dropping':
    bf.leanT=Math.min(1,bf.leanT+0.045);
    if(bf.leanT>=1){var nm=bf.held;bf.held=null;bf.leanT=0;SIM.objects[nm].pickedUp=false;SIM.objects[nm].x=100+SIM.fetched.length*40+60;SIM.fetched.push(nm);bf.state='idle';bf.target=null;bf.dir=-1;}
    break;
  }
}

function simRR(c,x,y,w,h,r){r=Math.min(r,w/2,h/2);c.beginPath();c.moveTo(x+r,y);c.lineTo(x+w-r,y);c.arcTo(x+w,y,x+w,y+r,r);c.lineTo(x+w,y+h-r);c.arcTo(x+w,y+h,x+w-r,y+h,r);c.lineTo(x+r,y+h);c.arcTo(x,y+h,x,y+h-r,r);c.lineTo(x,y+r);c.arcTo(x,y,x+r,y,r);c.closePath();}

function simDraw() {
  var c=simCtx,W=CW,H=CH,FY=FLOOR_Y,bf=SIM.bf;
  c.clearRect(0,0,W,H);
  // bg
  var bg=c.createLinearGradient(0,0,0,H);bg.addColorStop(0,'#040a14');bg.addColorStop(1,'#071020');c.fillStyle=bg;c.fillRect(0,0,W,H);
  // grid
  c.strokeStyle='rgba(255,255,255,0.025)';c.lineWidth=1;
  for(var gx=0;gx<W;gx+=55){c.beginPath();c.moveTo(gx,0);c.lineTo(gx,FY);c.stroke();}
  // floor
  var fg=c.createLinearGradient(0,FY,0,H);fg.addColorStop(0,'#162035');fg.addColorStop(1,'#09111f');c.fillStyle=fg;c.fillRect(0,FY,W,H-FY);
  c.strokeStyle='#1e3252';c.lineWidth=2;c.beginPath();c.moveTo(0,FY);c.lineTo(W,FY);c.stroke();
  // home circle
  c.strokeStyle='rgba(56,189,248,0.3)';c.lineWidth=1;c.setLineDash([3,3]);c.beginPath();c.arc(85,FY,18,0,Math.PI*2);c.stroke();c.setLineDash([]);
  c.fillStyle='rgba(56,189,248,0.07)';c.beginPath();c.arc(85,FY,18,0,Math.PI*2);c.fill();
  c.fillStyle='rgba(56,189,248,0.35)';c.font='7px monospace';c.textAlign='center';c.fillText('HOME',85,FY+11);c.textAlign='left';
  // objects
  for(var nm in SIM.objects){var o=SIM.objects[nm];if(o.pickedUp||!o.x)continue;
    var ox=o.x;c.fillStyle='rgba(0,0,0,0.25)';c.beginPath();c.ellipse(ox,FY,16,4,0,0,Math.PI*2);c.fill();
    c.shadowColor=o.color;c.shadowBlur=8;c.fillStyle=o.color;simRR(c,ox-15,FY-28,30,28,4);c.fill();c.shadowBlur=0;
    c.strokeStyle='rgba(255,255,255,0.2)';c.lineWidth=1;simRR(c,ox-15,FY-28,30,28,4);c.stroke();
    c.fillStyle='#fff';c.font='bold 8px monospace';c.textAlign='center';c.textBaseline='middle';
    c.fillText(nm.length>7?nm.slice(0,6)+'…':nm,ox,FY-14);c.textAlign='left';c.textBaseline='alphabetic';
    if(o.found){c.fillStyle='#34d399';c.beginPath();c.arc(ox+13,FY-26,3.5,0,Math.PI*2);c.fill();}
  }
  // blue fish character
  simDrawBF(c,bf,FY);
  // speech
  if(bf.thought&&bf.thoughtTimer>0)simBubble(c,bf.x,FY-145,bf.thought,Math.min(1,bf.thoughtTimer/20));
}

function simDrawBF(c,bf,FY) {
  var x=bf.x,y=FY,isWalk=bf.state==='walking_to'||bf.state==='returning';
  var walk=isWalk?Math.sin(bf.walkPhase)*0.25:Math.sin(bf.walkPhase)*0.03;
  var cr=(bf.state==='picking_up'||bf.state==='dropping')?bf.leanT*10:0;
  c.save();c.translate(x,y+cr);
  // shadow
  c.fillStyle='rgba(0,0,0,0.3)';c.beginPath();c.ellipse(0,0,20,4,0,0,Math.PI*2);c.fill();
  // legs
  for(var s=-1;s<=1;s+=2){
    c.save();c.translate(s*8,-12);c.rotate(-s*walk);
    c.fillStyle='#ddeeff';c.strokeStyle='#9ab8d8';c.lineWidth=1;simRR(c,-4,0,8,18,2);c.fill();c.stroke();
    c.fillStyle='#2563eb';c.beginPath();c.arc(0,18,5.5,0,Math.PI*2);c.fill();
    c.fillStyle='#7ec8f8';c.beginPath();c.arc(0,18,3,0,Math.PI*2);c.fill();
    c.fillStyle='#ddeeff';c.strokeStyle='#9ab8d8';simRR(c,-3,18,6,16,2);c.fill();c.stroke();
    c.restore();
  }
  // hip
  c.fillStyle='#1d4ed8';c.beginPath();c.ellipse(0,-12,16,5,0,0,Math.PI*2);c.fill();
  // torso
  c.fillStyle='#ddeeff';c.strokeStyle='#9ab8d8';c.lineWidth=1.5;simRR(c,-16,-64,32,50,4);c.fill();c.stroke();
  // screen
  c.fillStyle='#040e1e';simRR(c,-9,-57,18,16,2);c.fill();
  var bars=isWalk?[[.4,'#f87171'],[.65,'#fbbf24'],[.5,'#34d399']]:[[.9,'#34d399'],[.7,'#34d399'],[.55,'#34d399']];
  bars.forEach(function(b,i){c.fillStyle=b[1];c.fillRect(-7,-54+i*5,Math.round(14*b[0]),3);});
  // arms
  var aLift=(bf.state==='picking_up'||bf.state==='dropping')?bf.leanT*0.5:0;
  for(var s=-1;s<=1;s+=2){
    c.save();c.translate(s*16,-55);c.rotate(s*walk*0.4+s*(-aLift));
    c.fillStyle='#ddeeff';c.strokeStyle='#9ab8d8';c.lineWidth=1;simRR(c,-4,0,8,20,2);c.fill();c.stroke();
    c.fillStyle='#2563eb';c.beginPath();c.arc(0,20,5,0,Math.PI*2);c.fill();
    c.fillStyle='#ddeeff';c.strokeStyle='#9ab8d8';simRR(c,-3,20,6,15,2);c.fill();c.stroke();
    c.fillStyle='#2563eb';c.beginPath();c.arc(0,35,4,0,Math.PI*2);c.fill();
    if(s===1&&bf.held){var col=SIM.objects[bf.held]?SIM.objects[bf.held].color:'#fff';
      c.save();c.translate(0,42);c.fillStyle=col;c.strokeStyle='rgba(255,255,255,0.3)';simRR(c,-12,-8,24,16,3);c.fill();c.stroke();
      c.fillStyle='#fff';c.font='bold 7px monospace';c.textAlign='center';c.textBaseline='middle';
      c.fillText(bf.held.length>6?bf.held.slice(0,5)+'…':bf.held,0,0);c.restore();}
    c.restore();
  }
  // shoulder discs
  c.fillStyle='#1d4ed8';c.beginPath();c.arc(-16,-50,7,0,Math.PI*2);c.fill();c.beginPath();c.arc(16,-50,7,0,Math.PI*2);c.fill();
  c.fillStyle='#3b82f6';c.beginPath();c.arc(-16,-50,4,0,Math.PI*2);c.fill();c.beginPath();c.arc(16,-50,4,0,Math.PI*2);c.fill();
  // neck
  c.fillStyle='#1d4ed8';c.beginPath();c.ellipse(0,-64,10,4,0,0,Math.PI*2);c.fill();
  // head
  c.fillStyle='#ddeeff';c.strokeStyle='#9ab8d8';c.lineWidth=1.5;simRR(c,-15,-108,30,42,4);c.fill();c.stroke();
  // antenna
  c.strokeStyle='#607090';c.lineWidth=2;c.beginPath();c.moveTo(0,-108);c.lineTo(0,-122);c.stroke();
  c.fillStyle='#2563eb';c.beginPath();c.arc(0,-124,4,0,Math.PI*2);c.fill();
  c.shadowColor='#3b82f6';c.shadowBlur=8;c.fillStyle='#93c5fd';c.beginPath();c.arc(0,-124,2,0,Math.PI*2);c.fill();c.shadowBlur=0;
  // eye
  var ex=bf.dir>0?6:-6, blink=bf.blinkLen>0&&bf.blinkT<=0;
  c.shadowColor='#3b82f6';c.shadowBlur=10;c.strokeStyle='#60a5fa';c.lineWidth=1.5;c.beginPath();c.arc(ex,-88,13,0,Math.PI*2);c.stroke();c.shadowBlur=0;
  c.fillStyle='#071020';c.beginPath();c.arc(ex,-88,11,0,Math.PI*2);c.fill();
  if(!blink){
    c.fillStyle='#1565c0';c.beginPath();c.arc(ex,-88,9,0,Math.PI*2);c.fill();
    c.fillStyle='#1e40af';c.beginPath();c.arc(ex,-88,6,0,Math.PI*2);c.fill();
    c.fillStyle='#90caf9';c.beginPath();c.arc(ex,-88,3.5,0,Math.PI*2);c.fill();
    c.fillStyle='#fff';c.beginPath();c.arc(ex+2.5,-90,1.5,0,Math.PI*2);c.fill();
  } else {c.strokeStyle='#3b82f6';c.lineWidth=2;c.beginPath();c.moveTo(ex-9,-88);c.lineTo(ex+9,-88);c.stroke();}
  c.restore();
}

*/
</script>
</body>
</html>""")

class ThreadedHTTPServer(ThreadingMixIn, HTTPServer):
    daemon_threads = True

def _get_local_ip():
    try:
        import socket
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "localhost"

def start_web():
    server = ThreadedHTTPServer(("0.0.0.0", WEB_PORT), ChatHandler)
    print(f"[Web] Open http://{_get_local_ip()}:{WEB_PORT} in a browser")
    server.serve_forever()

# ── Main ──────────────────────────────────────────────────────────────────────
def main():
    _load_wiki_cache()
    threading.Thread(target=start_web, daemon=True).start()
    # Keep CPU busy so power bank doesn't cut off due to low current draw
    def _cpu_hold():
        end = time.time() + 20
        while time.time() < end:
            _ = sum(range(50000))
    for _ in range(4):
        threading.Thread(target=_cpu_hold, daemon=True).start()
    time.sleep(5)  # wait for USB devices
    _start_keepalive()  # keep USB speaker alive via PipeWire silence loop
    time.sleep(2)  # let keepalive establish the PipeWire stream
    # Generate startup speech first, then play warmup+speech with zero gap
    startup_text = "Blue Fish version 3 online. I am ready!"
    print(f"Blue Fish: {startup_text}")
    try:
        proc = subprocess.Popen(
            [PIPER, "--model", VOICE_MODEL, "--output_raw",
             "--noise_scale", "0.8", "--length_scale", "0.92", "--noise_w", "0.9"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL
        )
        raw, _ = proc.communicate(startup_text.encode())
        with wave.open(_TMP_WAV, "wb") as wf:
            wf.setnchannels(1); wf.setsampwidth(2); wf.setframerate(22050)
            wf.writeframes(raw)
        subprocess.run(["sox", _TMP_WAV, "-r", "48000", _TMP_SOX, "vol", "0.65"],
                       capture_output=True, timeout=30)
        _prime_and_speak_file(_TMP_SOX)  # tone+speech as one WAV file, no pipe
    except Exception as e:
        print(f"[Startup TTS error] {e}")
    if MIC_DEVICE is None or MIC_DEVICE == -1:
        print("[Listen] No microphone found — voice disabled. Use the web chat.")
        threading.Event().wait()  # keep running forever
    else:
        listen_loop()

if __name__ == "__main__":
    main()
