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
// The armour is built on the IRON armour items and has NO enchantments (so no shimmer and no enchantment list). Damage taken = armour factor:
// (25 - armour points) / 25, and the wearer's health divided by that is the "effective health". Plain diamond: 20 points, 20 health.
const IRON_POINTS = { iron_helmet: 2, iron_chestplate: 6, iron_leggings: 5, iron_boots: 2 };
const pieces = ['helmet', 'chestplate', 'leggings', 'boots'].map(k => rs.findRecipe(k).out);
pieces.forEach(o => { assert.ok(IRON_POINTS[o.base] > 0, o.name + ' is built on an iron armour item: ' + o.base); assert.ok(!o.ench && !o.dye && !o.hide, o.name + ' has no enchantments, dye or hidden flags'); });
const points = pieces.reduce((a, o) => a + IRON_POINTS[o.base], 0);
const bonusHealth = pieces.reduce((a, o) => a + o.attrs.filter(x => x.attr === 'generic.maxHealth' && x.op === 0).reduce((b, x) => b + x.amount, 0), 0);
const redsteelEhp = (20 + bonusHealth) / ((25 - points) / 25);
const diamondPlainEhp = 20 / ((25 - 20) / 25);                                                       // 100
assert.strictEqual(points, 15, 'iron armour: 15 points'); assert.strictEqual(20 + bonusHealth, 420, 'the full set gives 420 health');
assert.ok(redsteelEhp / diamondPlainEhp >= 10, 'about 10 times a plain full diamond set: ' + (redsteelEhp / diamondPlainEhp).toFixed(2));
// the set bonus: Resistance V (amplifier 4) takes (25 - 5 x 5) / 25 = 0 of the damage
assert.strictEqual((25 - (4 + 1) * 5) / 25, 0, 'Resistance V = no damage');
const src = fs.readFileSync(path.join(__dirname, '..', 'redsteel.js'), 'utf8');
assert.ok(/\/effect @p 11 1000000 4 true/.test(src), 'the bonus applies Resistance with amplifier 4');
console.log('armour: iron model, ' + points + ' armour points, ' + (20 + bonusHealth) + ' health, effective health ' + Math.round(redsteelEhp) + ' = ' + (redsteelEhp / diamondPlainEhp).toFixed(1) +
  'x a plain diamond set (100), no enchantments at all; Resistance V on top: no damage: ok');

// ---- the pickaxe: iron (speed 6) + Haste while held, no enchantments ----
const hasteAmp = Number(/const HASTE_ON|var HASTE_ON = "\/effect @p 3 1000000 (\d+) true"/.exec(src)[1]);
const pickaxe = rs.findRecipe('pickaxe').out;
assert.strictEqual(pickaxe.base, 'iron_pickaxe'); assert.ok(!pickaxe.ench, 'no enchantments, no shimmer');
const IRON_SPEED = 6, hasteFactor = 1 + (hasteAmp + 1) * 0.2, pickSpeed = IRON_SPEED * hasteFactor;
const diamondEff5 = 8 + (5 * 5 + 1);                                                                  // a diamond pickaxe with Efficiency V
assert.ok(pickSpeed > diamondEff5, 'faster than diamond with Efficiency V: ' + pickSpeed + ' vs ' + diamondEff5);
assert.ok(pickSpeed >= 30 * 1.5, 'stone (hardness 1.5) breaks in one tick: it needs speed >= 45, this is ' + pickSpeed);
// the other digging tools are built the same way; the bow has no enchantment either
['axe', 'shovel', 'hoe'].forEach(k => { const o = rs.findRecipe(k).out; assert.strictEqual(o.base, 'iron_' + k, k + ' is an iron item (grey: the red paint works)'); assert.ok(!o.ench && !o.hide, k + ' has no enchantments'); });
assert.ok(!rs.findRecipe('bow').out.ench, 'the bow has no enchantment (no shimmer)'); assert.strictEqual(rs.findRecipe('bow').out.base, 'bow');
assert.strictEqual(1 + rs.findRecipe('axe').out.atk, 10, 'the axe still hits for 10');
console.log('pickaxe: iron speed ' + IRON_SPEED + ' x Haste ' + (hasteAmp + 1) + ' (x' + hasteFactor + ') = ' + pickSpeed + '; diamond with Efficiency V = ' + diamondEff5 + '; stone in ' + Math.ceil(30 * 1.5 / pickSpeed) + ' tick, diamond ore in ' + Math.ceil(30 * 3 / pickSpeed) + ' ticks: ok');
console.log('DAMAGE MATH: PASSED');
