// Every mod's start box takes its own row (the same small helper in all seven files, one shared counter on the page), so that every mod's name and version can be read at once and a mod that
// is loaded twice shows up twice. Before this, all boxes sat in the same spot and only the last one could be seen ("the box still says v8" with v9 loaded behind it).
const assert = require('assert'), fs = require('fs'), path = require('path');
const files = ['book1', 'pigmen', 'probe', 'realm', 'redsteel', 'villagetown', 'warrior-diary'];
const helpers = files.map(f => {
  const src = fs.readFileSync(path.join(__dirname, '..', f + '.js'), 'utf8');
  const m = /  function bannerTop\(\) \{[^\n]*\}\n/.exec(src);
  assert.ok(m, f + ': has the bannerTop helper');
  assert.ok(src.includes('"position:fixed;top:" + bannerTop() + "px;'), f + ': its box uses the helper');
  assert.ok(!/position:fixed;top:\d+px/.test(src.replace(/position:fixed;top:46px;left:50%/g, '')), f + ': no box is left at a fixed row (the 46px progress lines are not boxes)');
  assert.strictEqual((src.match(/function bannerTop/g) || []).length, 1, f + ': one helper');
  return m[0];
});
helpers.forEach((h, i) => assert.strictEqual(h, helpers[0], files[i] + ': the same helper as the others'));
// they share one counter: seven mods, seven rows, whatever the order
const page = {}, run = (h, w) => new Function('window', h + ' return bannerTop();')(w);
const tops = helpers.map(h => run(h, page)); assert.deepStrictEqual(tops, [8, 46, 84, 122, 160, 198, 236], 'one row each, down the page');
assert.strictEqual(page.__eamBanners, 7);
// without a page window (or one that cannot be written to) it is the top row, and never an error
helpers.forEach(h => { assert.strictEqual(run(h, undefined), 8); assert.strictEqual(run(h, Object.freeze({})), 8); });
// a mod that is loaded twice: two rows
const page2 = {}; assert.deepStrictEqual([run(helpers[3], page2), run(helpers[3], page2)], [8, 46]);
console.log('BANNERS: seven mods, one helper, one counter: seven rows (8, 46, 84 ... 236 px); the top row without a page; a mod loaded twice takes two rows: PASSED');
