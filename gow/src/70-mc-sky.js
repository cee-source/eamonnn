/* 70-mc-sky.js  (owner: ADAPTER)  Sky dome pieces: square sun and moon, stars, drifting pixel clouds, plus the sky colour table: MC.sky.
 * Depends on (call time only): THREE r128 (global THREE, or MC.env.THREE / init({THREE}) for tests); `document` is optional (without a DOM the
 * pixel textures are DataTextures).  Nothing here touches the terrain, the legacy scene background or the fog: the integrator reads
 * MC.sky.colors(daylight) and applies scene.background / scene.fog.color itself.
 *
 * API
 *   MC.sky.init({scene, camera, THREE?, cloudsVisible?=true})
 *   MC.sky.update(dt, daylight (0..1), sunDir ({x,y,z} unit vector pointing from the eye to the sun), eye ({x,y,z} world position of the viewer; default: camera world position))
 *   MC.sky.setCloudsVisible(b) ; MC.sky.dispose()
 *   MC.sky.colors(daylight, out?) -> {sky:[r,g,b], horizon:[r,g,b], fog:[r,g,b]} floats 0..1.  Pass a reused `out` ({sky,horizon,fog} arrays of 3)
 *                                    to avoid garbage per frame; without `out` a fresh object is returned.
 *   MC.sky.makePixels(kind) -> {w,h,data:Uint8ClampedArray RGBA, top row first} for kind 'sun' | 'moon' | 'clouds' (pure; used by tests/tools)
 *   MC.sky.group / sun / moon / stars / clouds : the THREE objects (null before init)
 *
 * Decisions where the contract is silent:
 *  - Everything lives in one Group that is moved to the eye each update; children are placed relative to it (sun/moon at +/-sunDir*140, stars on
 *    a radius-150 sphere, clouds on the plane y = CLOUD_Y in WORLD space), all frustumCulled=false, all fog:false, depthWrite:false.
 *  - Draw order: the sky materials are transparent, so they render after the opaque terrain and are depth-TESTED against it (mountains and
 *    chunk meshes hide the sun, which sits beyond the render distance).  renderOrder: stars -11, sun/moon -10, clouds -9.
 *  - Sun/moon quads copy the camera's WORLD quaternion every update (view-aligned billboards; works while the camera is re-parented).
 *  - Clouds: one 600x600 plane (scaled down so it fits inside camera.far, corners may still be clipped), 64x64 texture, one texture pixel = 12
 *    blocks (repeat = size/768), pattern is world-fixed (offset follows the eye) plus a wind drift of WIND blocks/s along +x.
 *    Camera.far should be >= 260 for a full-size layer; with the legacy far=200 the layer is simply smaller.
 *  - Stars rotate slowly with accumulated dt (not tied to the sun angle, which would flip arbitrarily for unknown orbit planes).
 *  - colors(): `fog` is the horizon colour with 15% of the sky colour mixed in (so far terrain fades into the sky band).
 */
(function () {
  'use strict';

  const SUN_DIST = 140, STAR_DIST = 150, CLOUD_Y = 70, CLOUD_PX = 12, CLOUD_TEX = 64, CLOUD_PERIOD = CLOUD_PX * CLOUD_TEX;
  const CLOUD_BASE = 600, WIND = 1.5, NSTARS = 450;

  // ---- colour table (daylight -> colours), piecewise linear; luma of sky and horizon is monotonic in daylight -----------------
  const STOPS = [
    [0.00, [0.012, 0.016, 0.062], [0.035, 0.045, 0.125]],   // night: deep navy
    [0.20, [0.100, 0.100, 0.260], [0.600, 0.270, 0.200]],   // dusk/dawn begins: orange rim
    [0.38, [0.280, 0.340, 0.620], [1.000, 0.550, 0.380]],   // peak orange-pink horizon
    [0.60, [0.400, 0.560, 0.920], [0.780, 0.820, 0.960]],
    [0.80, [0.450, 0.620, 0.970], [0.740, 0.850, 1.000]],
    [1.00, [0.470, 0.650, 1.000], [0.750, 0.860, 1.000]]    // vanilla blue day
  ];

  function colors(daylight, out) {
    let d = +daylight;
    d = d < 0 ? 0 : (d > 1 ? 1 : (d === d ? d : 1));
    let i = 1;
    while (i < STOPS.length - 1 && d > STOPS[i][0]) i++;
    const a = STOPS[i - 1], b = STOPS[i], t = (d - a[0]) / (b[0] - a[0]);
    if (!out) out = { sky: [0, 0, 0], horizon: [0, 0, 0], fog: [0, 0, 0] };
    const sky = out.sky, hor = out.horizon, fog = out.fog;
    for (let k = 0; k < 3; k++) {
      const s = a[1][k] + (b[1][k] - a[1][k]) * t, h = a[2][k] + (b[2][k] - a[2][k]) * t;
      sky[k] = s; hor[k] = h; fog[k] = h * 0.85 + s * 0.15;
    }
    return out;
  }

  // ---- pixel art (pure) --------------------------------------------------------------------------------------------------------------
  function put(data, w, x, y, r, g, b, a) { const o = (y * w + x) * 4; data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = a; }

  function sunPixels() {
    const w = 32, data = new Uint8ClampedArray(w * w * 4);
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
      const e = Math.min(x, y, w - 1 - x, w - 1 - y);
      if (e < 2) put(data, w, x, y, 255, 214, 96, 150);             // soft rim
      else if (e < 5) put(data, w, x, y, 255, 232, 120, 255);       // golden border
      else if (e < 10) put(data, w, x, y, 255, 246, 170, 255);      // body
      else put(data, w, x, y, 255, 255, 236, 255);                  // lighter core
    }
    return { w: w, h: w, data: data };
  }

  function moonPixels() {
    const w = 32, data = new Uint8ClampedArray(w * w * 4);
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
      const e = Math.min(x, y, w - 1 - x, w - 1 - y);
      if (e < 1) put(data, w, x, y, 196, 202, 220, 190);
      else put(data, w, x, y, 218, 222, 234, 255);
    }
    // craters: [x, y, w, h] rectangles, two tones
    const craters = [[6, 6, 6, 5], [20, 5, 5, 4], [11, 17, 8, 6], [24, 20, 5, 5], [5, 24, 4, 3], [15, 7, 3, 2], [26, 12, 3, 3]];
    for (let c = 0; c < craters.length; c++) {
      const cr = craters[c];
      for (let y = cr[1]; y < cr[1] + cr[3]; y++) for (let x = cr[0]; x < cr[0] + cr[2]; x++) {
        const edge = x === cr[0] || y === cr[1];
        put(data, w, x, y, edge ? 150 : 172, edge ? 156 : 178, edge ? 178 : 198, 255);
      }
    }
    return { w: w, h: w, data: data };
  }

  function hashCell(x, y, seed) {
    let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b9);
    h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  /** value noise that tiles with period `p` cells */
  function tileNoise(x, y, p, seed) {
    const gx = Math.floor(x), gy = Math.floor(y), fx = x - gx, fy = y - gy;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const x0 = ((gx % p) + p) % p, x1 = (x0 + 1) % p, y0 = ((gy % p) + p) % p, y1 = (y0 + 1) % p;
    const a = hashCell(x0, y0, seed), b = hashCell(x1, y0, seed), c = hashCell(x0, y1, seed), d = hashCell(x1, y1, seed);
    return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
  }

  function cloudPixels() {
    const w = CLOUD_TEX, data = new Uint8ClampedArray(w * w * 4);
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
      // quantise to 2x2 blocks so the clouds read as chunky shapes, two octaves; the periods divide the texture size => seamless tiling
      const qx = (x >> 1) * 2 + 1, qy = (y >> 1) * 2 + 1;
      const n = (tileNoise(qx / 10.6667, qy / 10.6667, 6, 11) + 0.5 * tileNoise(qx / 5.3333, qy / 5.3333, 12, 23)) / 1.5;
      if (n > 0.57) put(data, w, x, y, 255, 255, 255, 255); else put(data, w, x, y, 255, 255, 255, 0);
    }
    return { w: w, h: w, data: data };
  }

  function makePixels(kind) {
    if (kind === 'sun') return sunPixels();
    if (kind === 'moon') return moonPixels();
    if (kind === 'clouds') return cloudPixels();
    throw new Error('MC.sky.makePixels: unknown kind ' + kind);
  }

  // ---- THREE objects -------------------------------------------------------------------------------------------------------------------
  const S = {
    inited: false, T: null, scene: null, camera: null, group: null, sun: null, moon: null, stars: null, clouds: null,
    sunMat: null, moonMat: null, starMat: null, cloudMat: null, tex: [], geos: [], q: null, v: null,
    t: 0, lastDay: -1, lastFar: -1, cloudsOn: true, lastSunW: -1
  };

  function resolveTHREE(explicit) {
    if (explicit) return explicit;
    if (MC.env && MC.env.THREE) return MC.env.THREE;
    if (typeof THREE !== 'undefined') return THREE;
    throw new Error('MC.sky: THREE is not available');
  }

  function makeTexture(T, px, repeat) {
    const w = px.w, h = px.h;
    let tex;
    if (typeof document !== 'undefined' && document && document.createElement) {
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d'), img = ctx.createImageData(w, h);
      img.data.set(px.data);
      ctx.putImageData(img, 0, 0);
      tex = new T.CanvasTexture(cv);
    } else {
      // DataTexture rows run bottom-up (flipY false), canvas rows top-down: reverse the rows
      const flipped = new Uint8Array(w * h * 4);
      for (let y = 0; y < h; y++) flipped.set(px.data.subarray(y * w * 4, (y + 1) * w * 4), (h - 1 - y) * w * 4);
      tex = new T.DataTexture(flipped, w, h, T.RGBAFormat);
    }
    tex.magFilter = T.NearestFilter;
    if (repeat) {
      tex.wrapS = T.RepeatWrapping; tex.wrapT = T.RepeatWrapping;
      tex.minFilter = T.NearestMipmapLinearFilter; tex.generateMipmaps = true;
    } else {
      tex.minFilter = T.NearestFilter; tex.generateMipmaps = false;
    }
    tex.needsUpdate = true;
    S.tex.push(tex);
    return tex;
  }

  function skyMaterial(T, map, extra) {
    const p = { map: map, transparent: true, fog: false, depthWrite: false };
    if (extra) for (const k in extra) p[k] = extra[k];
    return new T.MeshBasicMaterial(p);
  }

  function makeStars(T) {
    const pos = new Float32Array(NSTARS * 3), col = new Float32Array(NSTARS * 3);
    for (let i = 0; i < NSTARS; i++) {
      // uniform on the sphere from a deterministic hash
      const u = hashCell(i, 1, 101) * 2 - 1, a = hashCell(i, 2, 101) * Math.PI * 2, r = Math.sqrt(1 - u * u);
      pos[i * 3] = Math.cos(a) * r * STAR_DIST; pos[i * 3 + 1] = u * STAR_DIST; pos[i * 3 + 2] = Math.sin(a) * r * STAR_DIST;
      const b = 0.55 + 0.45 * hashCell(i, 3, 101);
      col[i * 3] = b; col[i * 3 + 1] = b; col[i * 3 + 2] = Math.min(1, b * 1.08);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('color', new T.BufferAttribute(col, 3));
    S.geos.push(g);
    S.starMat = new T.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0, fog: false, depthWrite: false });
    const pts = new T.Points(g, S.starMat);
    pts.name = 'mc-stars'; pts.frustumCulled = false; pts.renderOrder = -11; pts.visible = false;
    return pts;
  }

  function makeQuad(T, size, mat, name, order) {
    const g = new T.PlaneGeometry(size, size);
    S.geos.push(g);
    const m = new T.Mesh(g, mat);
    m.name = name; m.frustumCulled = false; m.renderOrder = order;
    return m;
  }

  const sky = MC.sky = {
    group: null, sun: null, moon: null, stars: null, clouds: null,
    colors: colors, makePixels: makePixels,

    init: function (opts) {
      opts = opts || {};
      if (S.inited) sky.dispose();
      const T = S.T = resolveTHREE(opts.THREE);
      S.scene = opts.scene || null; S.camera = opts.camera || null;
      S.q = new T.Quaternion(); S.v = new T.Vector3();
      S.tex = []; S.geos = [];
      S.t = 0; S.lastDay = -1; S.lastFar = -1; S.lastSunW = -1;
      S.cloudsOn = opts.cloudsVisible !== false;

      const group = S.group = new T.Group();
      group.name = 'mc-sky';

      S.sunMat = skyMaterial(T, makeTexture(T, sunPixels(), false));
      S.moonMat = skyMaterial(T, makeTexture(T, moonPixels(), false));
      S.cloudMat = skyMaterial(T, makeTexture(T, cloudPixels(), true), { opacity: 0.85, side: T.DoubleSide });

      S.stars = makeStars(T);
      S.sun = makeQuad(T, 40, S.sunMat, 'mc-sun', -10);
      S.moon = makeQuad(T, 28, S.moonMat, 'mc-moon', -10);
      const cg = new T.PlaneGeometry(CLOUD_BASE, CLOUD_BASE);
      S.geos.push(cg);
      S.clouds = new T.Mesh(cg, S.cloudMat);
      S.clouds.name = 'mc-clouds'; S.clouds.frustumCulled = false; S.clouds.renderOrder = -9;
      S.clouds.rotation.x = -Math.PI / 2; // lies flat, front face up (DoubleSide anyway)
      S.clouds.visible = S.cloudsOn;

      group.add(S.stars); group.add(S.sun); group.add(S.moon); group.add(S.clouds);
      if (S.scene) S.scene.add(group);
      S.inited = true;
      sky.group = group; sky.sun = S.sun; sky.moon = S.moon; sky.stars = S.stars; sky.clouds = S.clouds;
      return sky;
    },

    update: function (dt, daylight, sunDir, eye) {
      if (!S.inited) return;
      const cam = S.camera, group = S.group;
      let d = +daylight; d = d < 0 ? 0 : (d > 1 ? 1 : (d === d ? d : 1));
      if (dt > 0) S.t += dt;
      if (!eye) {
        if (cam) { cam.getWorldPosition(S.v); eye = S.v; } else eye = { x: 0, y: 0, z: 0 };
      }
      group.position.set(eye.x, eye.y, eye.z);

      // direction (defensively normalised; default: straight up)
      let dx = 0, dy = 1, dz = 0;
      if (sunDir) {
        const l = Math.sqrt(sunDir.x * sunDir.x + sunDir.y * sunDir.y + sunDir.z * sunDir.z);
        if (l > 1e-6) { dx = sunDir.x / l; dy = sunDir.y / l; dz = sunDir.z / l; }
      }

      // sun / moon: view-aligned squares on opposite sides of the sky
      const sun = S.sun, moon = S.moon;
      sun.position.set(dx * SUN_DIST, dy * SUN_DIST, dz * SUN_DIST);
      moon.position.set(-dx * SUN_DIST, -dy * SUN_DIST, -dz * SUN_DIST);
      sun.visible = dy > -0.2;
      moon.visible = -dy > -0.2;
      if (cam) {
        cam.getWorldQuaternion(S.q);
        sun.quaternion.copy(S.q);
        moon.quaternion.copy(S.q);
      }
      const w = dy >= 0.35 ? 0 : (dy <= 0 ? 1 : 1 - dy / 0.35);
      if (w !== S.lastSunW) { S.lastSunW = w; S.sunMat.color.setRGB(1, 1 - 0.35 * w, 1 - 0.65 * w); }

      // stars fade in below daylight 0.35
      const so = (0.35 - d) / 0.25, op = so <= 0 ? 0 : (so >= 1 ? 1 : so);
      S.starMat.opacity = op;
      S.stars.visible = op > 0.01;
      if (S.stars.visible && dt > 0) S.stars.rotation.y += dt * 0.004;

      // clouds
      const cl = S.clouds;
      cl.visible = S.cloudsOn;
      if (S.cloudsOn) {
        const far = cam && cam.far > 0 ? cam.far : 200;
        if (far !== S.lastFar) {
          S.lastFar = far;
          const h = Math.max(0, CLOUD_Y - eye.y), reach = Math.sqrt(Math.max(0, far * far - h * h)) * 0.95;
          const size = Math.max(60, Math.min(CLOUD_BASE, reach * 2));
          cl.scale.set(size / CLOUD_BASE, size / CLOUD_BASE, 1);
          S.cloudMat.map.repeat.set(size / CLOUD_PERIOD, size / CLOUD_PERIOD);
        }
        cl.position.set(0, CLOUD_Y - eye.y, 0);
        const ox = (eye.x - WIND * S.t) / CLOUD_PERIOD, oy = -eye.z / CLOUD_PERIOD;
        S.cloudMat.map.offset.set(ox - Math.floor(ox), oy - Math.floor(oy));
        if (Math.abs(d - S.lastDay) > 0.002) {
          S.lastDay = d;
          const b = 0.2 + 0.8 * d, warm = Math.max(0, 1 - Math.abs(d - 0.35) / 0.25);
          S.cloudMat.color.setRGB(b, b * (1 - 0.2 * warm), b * (1 - 0.38 * warm));
        }
      }
    },

    setCloudsVisible: function (b) {
      S.cloudsOn = !!b;
      if (S.clouds) S.clouds.visible = S.cloudsOn;
    },

    dispose: function () {
      if (!S.inited) return;
      if (S.scene && S.group) S.scene.remove(S.group);
      for (let i = 0; i < S.geos.length; i++) S.geos[i].dispose();
      for (let i = 0; i < S.tex.length; i++) S.tex[i].dispose();
      S.sunMat.dispose(); S.moonMat.dispose(); S.starMat.dispose(); S.cloudMat.dispose();
      S.geos = []; S.tex = [];
      S.inited = false;
      sky.group = sky.sun = sky.moon = sky.stars = sky.clouds = null;
    }
  };
})();
