"""Builds redsteel-pack.zip: a tiny Minecraft 1.8 resource pack (original pixel art, drawn by this script) that makes the
golden sword RED and the Nether brick item look like a red ingot. Run:  python3 make_pack.py   (standard library only)
The Redsteel Sword in redsteel.js / warrior-diary.js is a golden sword, so only golden swords change colour."""
import json, struct, sys, zipfile, zlib

PAL = {
    '.': None,
    'K': (38, 6, 8, 255),        # outline
    'd': (110, 14, 18, 255),     # dark red
    'R': (196, 28, 32, 255),     # red
    'L': (236, 68, 60, 255),     # light red
    'H': (255, 168, 150, 255),   # shine
    'g': (92, 62, 66, 255),      # guard, dark steel
    'G': (150, 112, 116, 255),   # guard, light steel
    'b': (86, 52, 24, 255),      # handle dark
    'B': (128, 82, 40, 255),     # handle light
    'p': (176, 40, 44, 255),     # pommel
}

def _sword():
    """A 16x16 sword, tip at the top right, drawn from the diagonal x + y = 15 so every row has exactly 16 cells."""
    g = [['.'] * 16 for _ in range(16)]
    def put(x, y, ch, over=True):
        if 0 <= x < 16 and 0 <= y < 16 and (over or g[y][x] == '.'): g[y][x] = ch
    # blade: outline K, shine H, light L, red R, dark d  (layers of x + y)
    for i in range(0, 9):                    # i = row, the blade runs from (15,0) down-left to (7,8)
        put(17 - i, i, 'K', False); put(16 - i, i, 'd'); put(15 - i, i, 'R'); put(14 - i, i, 'L'); put(13 - i, i, 'H'); put(12 - i, i, 'K')
    put(15, 0, 'K'); put(14, 0, 'K'); put(15, 1, 'K')           # a pointed tip
    # cross guard: a bar along the diagonal (1,1) through (5,10), two pixels thick, with an outline
    for t in range(-2, 3):
        x, y = 5 + t, 10 + t
        put(x - 1, y, 'K', False); put(x, y - 1, 'K', False); put(x + 1, y, 'K', False); put(x, y + 1, 'K', False)
    for t in range(-2, 3):
        x, y = 5 + t, 10 + t
        put(x, y, 'G'); put(x + 1, y, 'g') if abs(t) < 2 else None
    # handle and pommel continue the blade's centre line down-left
    for k, (x, y) in enumerate([(4, 11), (3, 12), (2, 13)]):
        put(x - 1, y, 'K', False); put(x, y - 1, 'K', False); put(x + 1, y, 'K', False); put(x, y + 1, 'K', False)
    for x, y in [(4, 11), (3, 12), (2, 13)]:
        put(x, y, 'B'); put(x + 1, y, 'b') if (x, y) != (2, 13) else None
    put(1, 14, 'K'); put(0, 15, 'K'); put(1, 15, 'K'); put(0, 14, 'K'); put(1, 14, 'p'); put(2, 14, 'K'); put(1, 13, 'K')
    return [''.join(r) for r in g]

SWORD = _sword()

INGOT = [
    "................",
    "................",
    "................",
    "................",
    "....KKKKKKKKK...",
    "...KHHLLLLLRRK..",
    "..KHLLLLLLRRdK..",
    ".KLLLLLLRRRddK..",
    ".KKKKKKKKKKKKK..",
    ".KRRRRRRRRRdK...",
    ".KRRRRRRRRddK...",
    ".KRRRRRRRdddK...",
    ".KKKKKKKKKKK....",
    "................",
    "................",
    "................",
]

def render(rows):
    """16x16 grid of (r,g,b,a) tuples from a character map."""
    px = [[(0, 0, 0, 0)] * 16 for _ in range(16)]
    for y, row in enumerate(rows):
        assert len(row) <= 16, (y, row)
        for x, ch in enumerate(row.ljust(16, '.')):
            c = PAL[ch]
            if c: px[y][x] = c
    return px

def png_bytes(px):
    """A plain 8-bit RGBA PNG (no Pillow needed, same bytes every run)."""
    h, w = len(px), len(px[0])
    raw = b''.join(b'\x00' + b''.join(bytes(px[y][x]) for x in range(w)) for y in range(h))
    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')

def preview(grids, scale=20, bg=(70, 70, 80, 255)):
    """The grids side by side on a grey background, enlarged, for a quick look."""
    n = len(grids); W = (16 * n + (n - 1) * 4) * scale; H = 16 * scale
    px = [[bg] * W for _ in range(H)]
    for gi, g in enumerate(grids):
        ox = gi * 20 * scale
        for y in range(16):
            for x in range(16):
                c = g[y][x]
                if c[3] == 0: continue
                for dy in range(scale):
                    for dx in range(scale): px[y * scale + dy][ox + x * scale + dx] = c
    return px

def build(path):
    files = {
        'pack.mcmeta': json.dumps({"pack": {"pack_format": 1, "description": "Redsteel: red golden sword + red ingot"}}, indent=2).encode(),
        'assets/minecraft/textures/items/gold_sword.png': png_bytes(render(SWORD)),
        'assets/minecraft/textures/items/netherbrick.png': png_bytes(render(INGOT)),
    }
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        for name in sorted(files):
            zi = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0)); zi.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(zi, files[name])
    return files

if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else 'redsteel-pack.zip'
    f = build(out)
    for n in sorted(f): print(n, len(f[n]), 'bytes')
    print('wrote', out)
