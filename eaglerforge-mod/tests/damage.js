// Damage arithmetic for Minecraft 1.8 (this game): the player's base attack damage is 1; an item's attribute modifier REPLACES the
// item's own weapon damage; a golden sword's own weapon damage is 4; Sharpness gives 1.25 per level (the 0.5 x level + 0.5 formula is 1.9+).
const assert = require('assert'), fs = require('fs'), path = require('path');
const rs = require('../redsteel.js');
const wd = fs.readFileSync(path.join(__dirname, '..', 'warrior-diary.js'), 'utf8');
const rsSrc = fs.readFileSync(path.join(__dirname, '..', 'redsteel.js'), 'utf8');
const BASE = 1, GOLD_SWORD = 4, SHARP = 1.25, TARGET = 50;
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' vs ' + b);

// 1. the crafted sword (attribute modifier, no enchantments)
const rec = rs.findRecipe('sword');
assert.strictEqual(rec.out.base, 'golden_sword'); assert.ok(!rec.out.ench, 'no enchantments'); close(BASE + rec.out.atk, TARGET);
// 2. its /give fallback (Sharpness instead of the modifier)
const give = rs.giveCommand(rec, 1).cmd, lvl = Number(/id:16,lvl:(\d+)/.exec(give)[1]);
close(BASE + GOLD_SWORD + SHARP * lvl, TARGET);
// 3. warrior-diary.js: /redsteel sword, Over Blade (+90%), and its own /give fallback
const amt = (name) => Number(new RegExp(name + ': \\{ name: [^}]*?amount: ([0-9.]+)').exec(wd)[1]);
close(BASE + amt('redsteel'), TARGET);
close(BASE + amt('over'), TARGET * 1.9);
const lvl2 = Number(/redsteel: \{ label: "Redsteel Sword", item: "golden_sword", ench: \[\[16, (\d+)\]\] \}/.exec(wd)[1]);
close(BASE + GOLD_SWORD + SHARP * lvl2, TARGET);
// 4. no text in either mod still promises the old number
[['redsteel.js', rsSrc], ['warrior-diary.js', wd]].forEach(([n, src]) => assert.ok(!/\b15 damage\b|1 \+ 14\b/.test(src), n + ' still says 15 damage'));
console.log('damage: sword 1 + ' + rec.out.atk + ' = ' + (BASE + rec.out.atk) + ', fallback 5 + ' + lvl + ' x 1.25 = ' + (BASE + GOLD_SWORD + SHARP * lvl) +
  ', Over Blade 1 + ' + amt('over') + ' = ' + (BASE + amt('over')) + ' (= 50 x 1.9): ok');
console.log('DAMAGE MATH: PASSED');
