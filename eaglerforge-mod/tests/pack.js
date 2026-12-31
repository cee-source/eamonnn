// The texture pack must be a valid Minecraft 1.8 resource pack: pack.mcmeta, 16x16 RGBA PNGs at the exact paths of the golden sword
// (items/gold_sword.png) and the Nether brick item (items/netherbrick.png), and the build must be byte-for-byte repeatable.
const assert = require('assert'), fs = require('fs'), path = require('path'), zlib = require('zlib'), cp = require('child_process'), os = require('os');
const ZIP = path.join(__dirname, '..', 'redsteel-pack.zip');
assert.ok(fs.existsSync(ZIP), 'redsteel-pack.zip is in the repo');
const list = cp.execFileSync('python3', ['-I', '-c', `
import zipfile, sys, json
z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
out = {n: z.read(n).hex() for n in z.namelist()}
print(json.dumps(out))`, ZIP], { maxBuffer: 1 << 24 }).toString();
const files = JSON.parse(list);
assert.deepStrictEqual(Object.keys(files).sort(), ['assets/minecraft/textures/items/gold_sword.png', 'assets/minecraft/textures/items/netherbrick.png', 'pack.mcmeta']);
const meta = JSON.parse(Buffer.from(files['pack.mcmeta'], 'hex').toString());
assert.strictEqual(meta.pack.pack_format, 1, '1.8 uses pack_format 1'); assert.ok(meta.pack.description.length > 0);
function decode(hex) {
  const b = Buffer.from(hex, 'hex');
  assert.strictEqual(b.slice(0, 8).toString('hex'), '89504e470d0a1a0a', 'PNG signature');
  let p = 8, ihdr = null, idat = [];
  while (p < b.length) { const len = b.readUInt32BE(p), type = b.slice(p + 4, p + 8).toString(), data = b.slice(p + 8, p + 8 + len);
    const crc = zlib.crc32 ? zlib.crc32(Buffer.concat([b.slice(p + 4, p + 8), data])) : null;
    if (crc !== null) assert.strictEqual(crc >>> 0, b.readUInt32BE(p + 8 + len), type + ' crc');
    if (type === 'IHDR') ihdr = { w: data.readUInt32BE(0), h: data.readUInt32BE(4), depth: data[8], color: data[9] };
    if (type === 'IDAT') idat.push(data); p += 12 + len; }
  assert.deepStrictEqual(ihdr, { w: 16, h: 16, depth: 8, color: 6 }, '16x16, 8-bit RGBA');
  const raw = zlib.inflateSync(Buffer.concat(idat)); assert.strictEqual(raw.length, 16 * (1 + 16 * 4));
  let opaque = 0, red = 0;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const o = y * 65 + 1 + x * 4, [r, g, bl, a] = [raw[o], raw[o + 1], raw[o + 2], raw[o + 3]]; if (a) { opaque++; if (r > g * 1.6 && r > bl * 1.6) red++; } }
  return { opaque, red };
}
const sword = decode(files['assets/minecraft/textures/items/gold_sword.png']), ingot = decode(files['assets/minecraft/textures/items/netherbrick.png']);
assert.ok(sword.opaque > 40 && sword.opaque < 200, 'sword has a sensible number of pixels: ' + sword.opaque);
assert.ok(sword.red / sword.opaque > 0.5, 'the sword is mostly red: ' + sword.red + '/' + sword.opaque);
assert.ok(ingot.red / ingot.opaque > 0.8, 'the ingot is red: ' + ingot.red + '/' + ingot.opaque);
// repeatable: building again gives the same zip contents
const tmp = path.join(os.tmpdir(), 'redsteel-pack-check-' + process.pid + '.zip');
cp.execFileSync('python3', ['-I', path.join(__dirname, '..', 'resource-pack', 'make_pack.py'), tmp]);
assert.ok(fs.readFileSync(tmp).equals(fs.readFileSync(ZIP)), 'the committed zip equals a fresh build'); fs.unlinkSync(tmp);
// the pack recolours exactly the item the mods use for the Redsteel Sword
const rs = fs.readFileSync(path.join(__dirname, '..', 'redsteel.js'), 'utf8'), wd = fs.readFileSync(path.join(__dirname, '..', 'warrior-diary.js'), 'utf8');
assert.ok(/base: "golden_sword", name: "Redsteel Sword"/.test(rs) && /newStack\("golden_sword"\)/.test(wd), 'both mods build the Redsteel Sword on the golden sword (texture gold_sword.png)');
console.log('pack: valid 1.8 resource pack (' + fs.statSync(ZIP).size + ' bytes), red sword ' + sword.red + '/' + sword.opaque + ' px, red ingot, repeatable build, matches the mods: ok');
console.log('TEXTURE PACK: PASSED');
