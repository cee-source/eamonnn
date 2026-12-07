// Tests for 70-mc-sky.js (MC.sky).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMC } from './load.mjs';
import { makeSpyTHREE } from './spy-three.mjs';

const FILES = ['00-mc-core.js', '70-mc-sky.js'];
const luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

function fakeDocument() {
  const canvases = [];
  return {
    canvases,
    createElement(tag) {
      assert.equal(tag, 'canvas');
      const cv = {
        width: 0, height: 0, put: null,
        getContext(kind) {
          assert.equal(kind, '2d');
          return { createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }), putImageData(img) { cv.put = img; } };
        }
      };
      canvases.push(cv);
      return cv;
    }
  };
}

function boot(withDoc = true) {
  const THREE = makeSpyTHREE();
  const document = withDoc ? fakeDocument() : undefined;
  const MC = loadMC(FILES, withDoc ? { THREE, document } : { THREE });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, 1.6, 0.1, 200);
  MC.sky.init({ scene, camera, THREE });
  return { MC, THREE, scene, camera, sky: MC.sky, document };
}

const worldPos = (T, o) => o.getWorldPosition(new T.Vector3());

// ------------------------------------------------------------------------------------------------------------------ colours
test('colors(): shape, 0..1 range, vanilla blue day, navy night', () => {
  const MC = loadMC(FILES);
  for (let d = -0.5; d <= 1.5; d += 0.05) {
    const c = MC.sky.colors(d);
    for (const k of ['sky', 'horizon', 'fog']) {
      assert.equal(c[k].length, 3);
      for (const v of c[k]) assert.ok(v >= 0 && v <= 1 && Number.isFinite(v), `${k} ${v} at ${d}`);
    }
  }
  const day = MC.sky.colors(1), night = MC.sky.colors(0);
  assert.ok(Math.abs(day.sky[0] - 0.47) < 0.05 && Math.abs(day.sky[1] - 0.65) < 0.05 && day.sky[2] > 0.95, 'vibrant vanilla blue');
  assert.ok(luma(day.horizon) > luma(day.sky), 'lighter horizon by day');
  assert.ok(day.sky[2] > day.sky[1] && day.sky[1] > day.sky[0]);
  assert.ok(night.sky.every((v) => v < 0.1) && night.sky[2] > night.sky[0], 'deep navy');
  assert.ok(night.fog.every((v) => v < 0.15));
  assert.deepEqual(MC.sky.colors(NaN).sky, day.sky, 'NaN behaves like full day');
  assert.deepEqual(MC.sky.colors(7).sky, day.sky, 'clamped');
});

test('colors(): luma of sky, horizon and fog is monotonic in daylight, continuous, orange at dusk', () => {
  const MC = loadMC(FILES);
  let prev = null, maxStep = 0;
  for (let i = 0; i <= 1000; i++) {
    const c = MC.sky.colors(i / 1000);
    const cur = [luma(c.sky), luma(c.horizon), luma(c.fog)];
    if (prev) cur.forEach((v, k) => { assert.ok(v >= prev[k] - 1e-9, `non-monotonic ${['sky', 'horizon', 'fog'][k]} at ${i / 1000}`); maxStep = Math.max(maxStep, v - prev[k]); });
    prev = cur;
  }
  assert.ok(maxStep < 0.01, 'no jumps (max luma step ' + maxStep + ')');
  const dusk = MC.sky.colors(0.38);
  assert.ok(dusk.horizon[0] > dusk.horizon[2] + 0.4, 'orange-pink horizon at dawn/dusk');
  assert.ok(dusk.horizon[0] > dusk.sky[0] + 0.3);
  const noon = MC.sky.colors(1);
  assert.ok(noon.horizon[2] >= noon.horizon[0], 'no orange at noon');
});

test('colors(daylight, out) fills the given object without allocating', () => {
  const MC = loadMC(FILES);
  const out = { sky: [0, 0, 0], horizon: [0, 0, 0], fog: [0, 0, 0] };
  const r = MC.sky.colors(0.5, out);
  assert.equal(r, out);
  const ref = MC.sky.colors(0.5);
  assert.deepEqual(Array.from(out.sky), Array.from(ref.sky));
  assert.deepEqual(Array.from(out.fog), Array.from(ref.fog));
  const a = MC.sky.colors(0.2, out).sky[0], b = MC.sky.colors(0.9, out).sky[0];
  assert.notEqual(a, b);
});

// ------------------------------------------------------------------------------------------------------------------ pixel art
test('sun pixels: 32x32 yellow-white with a lighter core', () => {
  const MC = loadMC(FILES);
  const p = MC.sky.makePixels('sun');
  assert.equal(p.w, 32); assert.equal(p.h, 32); assert.equal(p.data.length, 32 * 32 * 4);
  const px = (x, y) => Array.from(p.data.subarray((y * 32 + x) * 4, (y * 32 + x) * 4 + 4));
  const core = px(16, 16), body = px(8, 8), rim = px(0, 16);
  assert.ok(core[0] >= 250 && core[1] >= 250 && core[2] >= 220 && core[3] === 255, 'core near white');
  assert.ok(body[0] > 240 && body[1] > 220 && body[2] < core[2], 'body yellower than core');
  assert.ok(luma(core) > luma(body));
  assert.ok(rim[3] < 255 && rim[3] > 0, 'soft rim');
  assert.ok(core[2] > body[2] && body[0] >= body[1] && body[1] >= body[2], 'yellow-white ordering');
});

test('moon pixels: pale grey with crater pixels', () => {
  const MC = loadMC(FILES);
  const p = MC.sky.makePixels('moon');
  assert.equal(p.w, 32);
  let light = 0, dark = 0;
  for (let i = 0; i < p.data.length; i += 4) {
    const r = p.data[i], g = p.data[i + 1], b = p.data[i + 2], a = p.data[i + 3];
    assert.ok(Math.abs(r - g) < 25 && Math.abs(g - b) < 30, 'greyish');
    if (a === 255) { if (r > 205) light++; else if (r < 185) dark++; }
  }
  assert.ok(light > 400, 'mostly pale (' + light + ')');
  assert.ok(dark > 40 && dark < 300, 'craters (' + dark + ')');
});

test('cloud pixels: 64x64, binary alpha, sensible coverage, tiles seamlessly', () => {
  const MC = loadMC(FILES);
  const p = MC.sky.makePixels('clouds');
  assert.equal(p.w, 64); assert.equal(p.h, 64);
  let on = 0;
  const a = (x, y) => p.data[((y & 63) * 64 + (x & 63)) * 4 + 3];
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const v = a(x, y);
    assert.ok(v === 0 || v === 255);
    if (v) { on++; const o = (y * 64 + x) * 4; assert.deepEqual(Array.from(p.data.subarray(o, o + 3)), [255, 255, 255]); }
  }
  const cov = on / 4096;
  assert.ok(cov > 0.2 && cov < 0.6, 'coverage ' + cov);
  // seam: the rate of change across the wrap edges must be like the rate inside
  let inside = 0, seam = 0;
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 63; x++) if (a(x, y) !== a(x + 1, y)) inside++;
    if (a(63, y) !== a(0, y)) seam++;
  }
  assert.ok(seam <= inside / 63 * 3 + 3, `seam differences ${seam} vs ${(inside / 63).toFixed(1)} per column`);
  seam = 0; inside = 0;
  for (let x = 0; x < 64; x++) {
    for (let y = 0; y < 63; y++) if (a(x, y) !== a(x, y + 1)) inside++;
    if (a(x, 63) !== a(x, 0)) seam++;
  }
  assert.ok(seam <= inside / 63 * 3 + 3, 'vertical seam');
  assert.throws(() => MC.sky.makePixels('nope'));
});

// ------------------------------------------------------------------------------------------------------------------ THREE objects
test('init builds sun, moon, stars and clouds with the contract materials', () => {
  const { THREE, sky, scene, document } = boot();
  assert.ok(scene.children.includes(sky.group));
  assert.equal(sky.group.name, 'mc-sky');
  assert.deepEqual(sky.group.children.map((c) => c.name).sort(), ['mc-clouds', 'mc-moon', 'mc-stars', 'mc-sun']);
  for (const o of [sky.sun, sky.moon, sky.stars, sky.clouds]) assert.equal(o.frustumCulled, false, o.name + ' never culled');

  for (const o of [sky.sun, sky.moon]) {
    const m = o.material;
    assert.equal(o.geometry.type, 'PlaneGeometry');
    assert.equal(m.transparent, true); assert.equal(m.fog, false); assert.equal(m.depthWrite, false);
    assert.equal(m.depthTest, true, 'depth-tested: terrain in front hides the sun');
    assert.equal(o.renderOrder, -10);
    assert.equal(m.map.magFilter, THREE.NearestFilter); assert.equal(m.map.minFilter, THREE.NearestFilter);
    assert.ok(m.map.isCanvasTexture);
    assert.equal(m.map.image.width, 32);
  }
  const pm = sky.stars.material;
  assert.ok(sky.stars.isPoints);
  assert.equal(pm.sizeAttenuation, false); assert.equal(pm.transparent, true); assert.equal(pm.fog, false); assert.equal(pm.depthWrite, false);
  assert.ok(pm.size >= 1 && pm.size <= 4);
  assert.equal(sky.stars.renderOrder, -11);

  const cm = sky.clouds.material;
  assert.equal(cm.transparent, true); assert.equal(cm.opacity, 0.85); assert.equal(cm.side, THREE.DoubleSide);
  assert.equal(cm.fog, false); assert.equal(cm.depthWrite, false);
  assert.equal(cm.map.wrapS, THREE.RepeatWrapping); assert.equal(cm.map.wrapT, THREE.RepeatWrapping);
  assert.equal(cm.map.magFilter, THREE.NearestFilter);
  assert.equal(sky.clouds.geometry.parameters.width, 600);
  assert.equal(sky.clouds.geometry.parameters.height, 600);
  assert.ok(Math.abs(sky.clouds.rotation.x + Math.PI / 2) < 1e-12, 'lies flat');
  assert.equal(sky.clouds.renderOrder, -9);
  // the pixel data was pushed through a 2D canvas
  assert.equal(document.canvases.length, 3);
  assert.ok(document.canvases.every((c) => c.put && c.put.data.length === c.width * c.height * 4));
});

test('without a DOM the textures are DataTextures with rows reversed for flipY=false', () => {
  const { MC, sky, THREE } = boot(false);
  const tex = sky.clouds.material.map;
  assert.ok(tex.isDataTexture);
  assert.equal(THREE.count('new', 'DataTexture'), 3);
  const px = MC.sky.makePixels('clouds');
  assert.equal(tex.image.width, 64);
  assert.deepEqual(Array.from(tex.image.data.subarray(0, 64 * 4)), Array.from(px.data.subarray(63 * 64 * 4, 64 * 64 * 4)));
  assert.deepEqual(Array.from(tex.image.data.subarray(63 * 64 * 4)), Array.from(px.data.subarray(0, 64 * 4)));
});

test('stars: on a radius-150 sphere, fade in below daylight 0.35', () => {
  const { sky } = boot();
  const pos = sky.stars.geometry.attributes.position, col = sky.stars.geometry.attributes.color;
  assert.equal(pos.itemSize, 3); assert.equal(col.itemSize, 3);
  assert.ok(pos.count >= 200);
  let up = 0, down = 0;
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i));
    assert.ok(Math.abs(r - 150) < 1e-3);
    if (pos.getY(i) > 0) up++; else down++;
  }
  assert.ok(up > pos.count * 0.35 && down > pos.count * 0.35, 'both hemispheres');
  const eye = { x: 0, y: 2, z: 0 }, dir = { x: 0, y: 1, z: 0 };
  sky.update(0.016, 1, dir, eye);
  assert.equal(sky.stars.visible, false); assert.equal(sky.stars.material.opacity, 0);
  sky.update(0.016, 0.35, dir, eye);
  assert.equal(sky.stars.material.opacity, 0);
  sky.update(0.016, 0.2, dir, eye);
  assert.ok(sky.stars.material.opacity > 0 && sky.stars.material.opacity < 1);
  let prev = -1;
  for (const d of [0.35, 0.3, 0.25, 0.2, 0.15, 0.1, 0.05, 0]) {
    sky.update(0.016, d, dir, eye);
    assert.ok(sky.stars.material.opacity >= prev); prev = sky.stars.material.opacity;
  }
  assert.equal(prev, 1);
  assert.equal(sky.stars.visible, true);
});

test('sun and moon sit at +/- sunDir * 140 from the eye, billboarded, with visibility by height', () => {
  const { THREE, sky, scene, camera } = boot();
  const eye = { x: 100, y: 30, z: -50 };
  const dir = { x: 0.6, y: 0.64, z: 0.48 };
  sky.update(0.016, 1, dir, eye);
  scene.updateMatrixWorld(true);
  const s = worldPos(THREE, sky.sun), m = worldPos(THREE, sky.moon);
  assert.ok(Math.abs(s.x - (eye.x + dir.x * 140)) < 1e-9 && Math.abs(s.y - (eye.y + dir.y * 140)) < 1e-9 && Math.abs(s.z - (eye.z + dir.z * 140)) < 1e-9);
  assert.ok(Math.abs(m.x - (eye.x - dir.x * 140)) < 1e-9 && Math.abs(m.y - (eye.y - dir.y * 140)) < 1e-9);
  assert.equal(sky.sun.visible, true); assert.equal(sky.moon.visible, false);
  sky.update(0.016, 0, { x: 0.6, y: -0.64, z: 0.48 }, eye);
  assert.equal(sky.sun.visible, false); assert.equal(sky.moon.visible, true);
  sky.update(0.016, 0.4, { x: 1, y: 0, z: 0 }, eye);
  assert.equal(sky.sun.visible, true); assert.equal(sky.moon.visible, true, 'both near the horizon');
  // a non-unit direction is normalised
  sky.update(0.016, 1, { x: 0, y: 3, z: 0 }, eye);
  scene.updateMatrixWorld(true);
  assert.ok(Math.abs(worldPos(THREE, sky.sun).y - (eye.y + 140)) < 1e-9);
  // sunset tint: orange at the horizon, white high up
  sky.update(0.016, 0.4, { x: 1, y: 0, z: 0 }, eye);
  const low = [sky.sun.material.color.r, sky.sun.material.color.g, sky.sun.material.color.b];
  sky.update(0.016, 1, { x: 0, y: 1, z: 0 }, eye);
  const high = [sky.sun.material.color.r, sky.sun.material.color.g, sky.sun.material.color.b];
  assert.deepEqual(high, [1, 1, 1]);
  assert.ok(low[0] > low[1] && low[1] > low[2]);

  // billboard: copies the camera WORLD quaternion, also when the camera is re-parented under a rotated unit
  const unit = new THREE.Group();
  unit.quaternion.set(0, Math.sin(0.5), 0, Math.cos(0.5));
  scene.add(unit);
  unit.add(camera);
  camera.quaternion.set(Math.sin(0.2), 0, 0, Math.cos(0.2));
  sky.update(0.016, 1, dir, eye);
  const wq = camera.getWorldQuaternion(new THREE.Quaternion());
  for (const k of ['x', 'y', 'z', 'w']) assert.ok(Math.abs(sky.sun.quaternion[k] - wq[k]) < 1e-12 && Math.abs(sky.moon.quaternion[k] - wq[k]) < 1e-12, k);
  assert.ok(Math.abs(sky.sun.quaternion.y - camera.quaternion.y) > 0.1, 'world, not local');
});

test('everything follows the eye; default eye is the camera world position', () => {
  const { THREE, sky, scene, camera } = boot();
  for (const eye of [{ x: 0, y: 2, z: 0 }, { x: 1234.5, y: 40, z: -987.25 }]) {
    sky.update(0.016, 1, { x: 0, y: 1, z: 0 }, eye);
    scene.updateMatrixWorld(true);
    const g = worldPos(THREE, sky.group);
    assert.deepEqual([g.x, g.y, g.z], [eye.x, eye.y, eye.z]);
    const c = worldPos(THREE, sky.clouds);
    assert.ok(Math.abs(c.x - eye.x) < 1e-9 && Math.abs(c.z - eye.z) < 1e-9, 'cloud plane centred on the eye in x/z');
    assert.ok(Math.abs(c.y - 70) < 1e-9, 'cloud plane at world y 70 regardless of the eye height');
    const st = worldPos(THREE, sky.stars);
    assert.deepEqual([st.x, st.y, st.z], [eye.x, eye.y, eye.z]);
  }
  camera.position.set(5, 6, 7);
  sky.update(0.016, 1, { x: 0, y: 1, z: 0 });
  assert.deepEqual([sky.group.position.x, sky.group.position.y, sky.group.position.z], [5, 6, 7]);
});

test('clouds: world-fixed pattern with a slow drift, 12 blocks per cloud pixel, tint by daylight, visibility switch', () => {
  const { sky, camera } = boot();
  const map = sky.clouds.material.map;
  const eye = { x: 0, y: 2, z: 0 };
  sky.update(0, 1, { x: 0, y: 1, z: 0 }, eye);
  // far = 200 -> the plane is scaled to fit; repeat * 64 px * 12 blocks == blocks covered by the plane
  const size = sky.clouds.scale.x * 600;
  assert.ok(size <= 600 && size > 200);
  assert.ok(Math.abs(map.repeat.x * 768 - size) < 1e-9, 'one texture pixel = 12 blocks');
  assert.ok(Math.abs(map.repeat.y * 768 - size) < 1e-9);
  camera.far = 1000;
  sky.update(0, 1, { x: 0, y: 1, z: 0 }, eye);
  assert.equal(sky.clouds.scale.x, 1);
  assert.ok(Math.abs(map.repeat.x * 768 - 600) < 1e-9);

  // moving the eye by dx moves the offset so the pattern stays put in the world: offset.x - eye.x/768 is invariant (mod 1)
  const frac = (v) => v - Math.floor(v);
  sky.update(0, 1, { x: 0, y: 2, z: 0 }, { x: 0, y: 2, z: 0 });
  const base = frac(map.offset.x - 0 / 768);
  sky.update(0, 1, { x: 0, y: 1, z: 0 }, { x: 321, y: 2, z: 0 });
  assert.ok(Math.abs(frac(map.offset.x - 321 / 768) - base) < 1e-9 || Math.abs(Math.abs(frac(map.offset.x - 321 / 768) - base) - 1) < 1e-9);
  // z: v grows toward -z
  sky.update(0, 1, { x: 0, y: 1, z: 0 }, { x: 0, y: 2, z: 100 });
  assert.ok(Math.abs(map.offset.y - frac(-100 / 768)) < 1e-9);
  // drift: time passing at a fixed eye shifts the offset slowly (< 1 texture period per 5 minutes... but non-zero)
  sky.update(0, 1, { x: 0, y: 1, z: 0 }, eye);
  const o0 = map.offset.x;
  for (let i = 0; i < 60; i++) sky.update(1, 1, { x: 0, y: 1, z: 0 }, eye);
  const moved = frac(o0 - map.offset.x + 1) * 768; // blocks drifted in 60 s
  assert.ok(moved > 30 && moved < 300, 'drifted ' + moved.toFixed(1) + ' blocks in a minute');
  assert.ok(map.offset.x >= 0 && map.offset.x < 1, 'offset kept in [0,1) for float precision');

  // tint
  const c = sky.clouds.material.color;
  sky.update(0, 1, { x: 0, y: 1, z: 0 }, eye);
  assert.deepEqual([c.r, c.g, c.b], [1, 1, 1]);
  sky.update(0, 0, { x: 0, y: -1, z: 0 }, eye);
  assert.ok(c.r < 0.35 && c.b >= c.r, 'dark at night');
  let prev = 0;
  for (let d = 0; d <= 1.001; d += 0.1) { sky.update(0, d, { x: 0, y: 1, z: 0 }, eye); assert.ok(c.r >= prev - 1e-12); prev = c.r; }
  sky.update(0, 0.35, { x: 0, y: 1, z: 0 }, eye);
  assert.ok(c.r > c.g && c.g > c.b, 'warm tint at dusk');

  sky.setCloudsVisible(false);
  assert.equal(sky.clouds.visible, false);
  sky.update(0.016, 1, { x: 0, y: 1, z: 0 }, eye);
  assert.equal(sky.clouds.visible, false, 'stays hidden across updates');
  sky.setCloudsVisible(true);
  assert.equal(sky.clouds.visible, true);
  sky.update(0.016, 1, { x: 0, y: 1, z: 0 }, eye);
  assert.equal(sky.clouds.visible, true);
});

test('steady-state update constructs no objects', () => {
  const { THREE, sky } = boot();
  const eye = { x: 1, y: 2, z: 3 }, dir = { x: 0.3, y: 0.9, z: 0.3 };
  sky.update(0.016, 0.8, dir, eye);
  const news = THREE.count('new');
  for (let i = 0; i < 2000; i++) { eye.x += 0.1; sky.update(0.016, 0.5 + 0.4 * Math.sin(i / 100), dir, eye); }
  assert.equal(THREE.count('new'), news);
  if (global.gc) {
    global.gc(); const h0 = process.memoryUsage().heapUsed;
    for (let i = 0; i < 20000; i++) sky.update(0.016, 0.6, dir, eye);
    global.gc(); assert.ok(process.memoryUsage().heapUsed - h0 < 1e6);
  }
});

test('dispose removes the group and disposes geometries, materials and textures; update after dispose is a no-op', () => {
  const { THREE, sky, scene } = boot();
  const g = sky.group;
  THREE.reset();
  sky.dispose();
  assert.equal(scene.children.includes(g), false);
  assert.equal(THREE.count('call', 'PlaneGeometry', 'dispose') + THREE.count('call', 'BufferGeometry', 'dispose'), 4);
  assert.equal(THREE.count('call', 'MeshBasicMaterial', 'dispose'), 3);
  assert.equal(THREE.count('call', 'PointsMaterial', 'dispose'), 1);
  assert.equal(THREE.count('call', 'CanvasTexture', 'dispose'), 3);
  assert.equal(sky.group, null);
  sky.update(0.016, 1, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 0 });
  sky.dispose(); // idempotent
});

test('init twice replaces the previous sky; init does not touch scene.background/fog', () => {
  const { THREE, sky, scene, camera } = boot();
  const first = sky.group;
  scene.background = new THREE.Color(0x123456);
  scene.fog = new THREE.FogExp2(0xabcdef, 0.02);
  sky.init({ scene, camera, THREE });
  assert.equal(scene.children.includes(first), false);
  assert.equal(scene.children.filter((c) => c.name === 'mc-sky').length, 1);
  assert.equal(scene.background.getHex(), 0x123456);
  assert.equal(scene.fog.density, 0.02);
  sky.init({ scene, camera, THREE, cloudsVisible: false });
  assert.equal(sky.clouds.visible, false);
});

test('every THREE name and property the sky uses exists in r128 (strict spy saw no violations)', () => {
  const { THREE, sky } = boot();
  sky.update(0.016, 0.3, { x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 0 });
  sky.setCloudsVisible(false);
  sky.dispose();
  for (const name of THREE.__used) assert.ok(THREE.__implemented.includes(name), name);
  assert.equal(THREE.warnings.length, 0);
  const allowed = new Set(['Scene', 'PerspectiveCamera', 'Group', 'Mesh', 'Points', 'PlaneGeometry', 'BufferGeometry', 'BufferAttribute', 'MeshBasicMaterial',
    'PointsMaterial', 'CanvasTexture', 'DataTexture', 'Quaternion', 'Vector3', 'NearestFilter', 'NearestMipmapLinearFilter', 'RepeatWrapping', 'DoubleSide', 'RGBAFormat']);
  for (const name of THREE.__used) assert.ok(allowed.has(name), 'unexpected THREE.' + name);
});
