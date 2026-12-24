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

// ---- armour: how many times tougher than a plain full diamond set (Minecraft 1.8 rules) ----
// damage taken = armour factor x enchantment factor; armour: (25 - points) / 25; enchantments: the protection sum is capped at 25, the game then rolls
// (sum + 1) >> 1 plus a random 0..(sum >> 1) and caps THAT at 20, damage x (25 - roll) / 25.   Effective health = health / damage factor.
const roll = []; for (let v = 13; v <= 25; v++) roll.push(Math.min(v, 20));                       // sum 25 -> rolls 13..25, capped at 20
const enchFactor = roll.reduce((a, v) => a + (25 - v) / 25, 0) / roll.length;                     // about 0.286
const protPerPiece = Math.floor((6 + 10 * 10) / 3);                                                 // Protection 10 = 35 per piece
assert.ok(protPerPiece >= 25, 'one piece with Protection 10 already reaches the cap of 25');
const pieces = ['helmet', 'chestplate', 'leggings', 'boots'].map(k => rs.findRecipe(k).out);
pieces.forEach(o => assert.ok(o.ench.some(e => e[0] === 'protection' && e[1] >= 10), o.name + ' has Protection 10'));
const bonusHealth = pieces.reduce((a, o) => a + o.attrs.filter(x => x.attr === 'generic.maxHealth' && x.op === 0).reduce((b, x) => b + x.amount, 0), 0);
const leatherPoints = 1 + 3 + 2 + 1;                                                                 // helmet, chestplate, leggings, boots
const redsteelEhp = (20 + bonusHealth) / (((25 - leatherPoints) / 25) * enchFactor);
const diamondPlainEhp = 20 / ((25 - 20) / 25);                                                       // 20 points, no enchantments: 100
const diamondProt4Ehp = 20 / (((25 - 20) / 25) * enchFactor);                                        // with Protection IV on every piece: about 350
assert.strictEqual(20 + bonusHealth, 220, 'the full set gives 220 health');
assert.ok(redsteelEhp / diamondPlainEhp >= 10, 'about 10 times a plain full diamond set: ' + (redsteelEhp / diamondPlainEhp).toFixed(2));
assert.ok(redsteelEhp / diamondProt4Ehp >= 3, 'and about 3 times diamond with Protection IV: ' + (redsteelEhp / diamondProt4Ehp).toFixed(2));
// the set bonus: Resistance V (amplifier 4) takes (25 - 5 x 5) / 25 = 0 of the damage
assert.strictEqual((25 - (4 + 1) * 5) / 25, 0, 'Resistance V = no damage');
assert.ok(/\/effect @p 11 1000000 4 true/.test(fs.readFileSync(path.join(__dirname, '..', 'redsteel.js'), 'utf8')), 'the bonus applies Resistance with amplifier 4');
console.log('armour: ' + (20 + bonusHealth) + ' health, effective health ' + Math.round(redsteelEhp) + ' = ' + (redsteelEhp / diamondPlainEhp).toFixed(1) + 'x a plain diamond set (100), ' +
  (redsteelEhp / diamondProt4Ehp).toFixed(1) + 'x diamond with Protection IV (' + Math.round(diamondProt4Ehp) + '); Resistance V on top: no damage: ok');
console.log('DAMAGE MATH: PASSED');
