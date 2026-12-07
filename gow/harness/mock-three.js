// Offline stand-in for three.js r128, for SMOKE tests only (no network here, so the real library cannot be loaded).
// Real: Vector2/3, Euler, Quaternion, Object3D scene graph basics, Clock, AudioListener (real AudioContext), WebGLRenderer.domElement.
// Everything else is an auto-mock: any THREE.Xxx is a constructible/callable object whose properties and methods are again auto-mocks
// (numbers coerce to 0). It catches ReferenceError/TDZ/typo/undefined-property bugs in the game's own code; it does NOT validate real
// three.js semantics (rendering, raycasting, matrices).
(function (root) {
  'use strict';

  const missing = new Set();

  function autoMock(name) {
    const target = function () {};
    const handler = {
      get(t, p) {
        if (p === 'then') return undefined;
        if (p === Symbol.toPrimitive) return () => 0;
        if (p === 'valueOf') return () => 0;
        if (p === 'toString') return () => '[mock ' + name + ']';
        if (p === Symbol.iterator) return function* () {};
        if (p === Symbol.hasInstance) return () => false;
        if (p === 'length') return 0;
        if (p === 'isMesh' || p === 'isGroup' || p === 'isObject3D' || p === 'isLight') return false;
        if (typeof p === 'symbol') return undefined;
        if (!(p in t)) t[p] = autoMock(name + '.' + String(p));
        return t[p];
      },
      set(t, p, v) { try { t[p] = v; } catch (e) { Object.defineProperty(t, p, { value: v, writable: true, configurable: true, enumerable: true }); } return true; }, // function-valued mocks have a read-only `name`/`length`
      apply() { return proxy; },
      construct() { return proxy; },
      has() { return true; },
    };
    const proxy = new Proxy(target, handler);
    return proxy;
  }

  class Vector2 {
    constructor(x = 0, y = 0) { this.x = x; this.y = y; }
    set(x, y) { this.x = x; this.y = y; return this; }
    copy(v) { this.x = v.x; this.y = v.y; return this; }
    clone() { return new Vector2(this.x, this.y); }
    add(v) { this.x += v.x; this.y += v.y; return this; }
    sub(v) { this.x -= v.x; this.y -= v.y; return this; }
    multiplyScalar(s) { this.x *= s; this.y *= s; return this; }
    length() { return Math.hypot(this.x, this.y); }
    lengthSq() { return this.x * this.x + this.y * this.y; }
    distanceTo(v) { return Math.hypot(this.x - v.x, this.y - v.y); }
    setX(x) { this.x = x; return this; } setY(y) { this.y = y; return this; }
    addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; return this; }
    normalize() { const l = this.length() || 1; this.x /= l; this.y /= l; return this; }
    dot(v) { return this.x * v.x + this.y * v.y; }
    lerp(v, t) { this.x += (v.x - this.x) * t; this.y += (v.y - this.y) * t; return this; }
  }

  class Vector3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    setScalar(s) { this.x = this.y = this.z = s; return this; }
    copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
    clone() { return new Vector3(this.x, this.y, this.z); }
    add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
    addScalar(s) { this.x += s; this.y += s; this.z += s; return this; }
    addVectors(a, b) { this.x = a.x + b.x; this.y = a.y + b.y; this.z = a.z + b.z; return this; }
    addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
    sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
    subVectors(a, b) { this.x = a.x - b.x; this.y = a.y - b.y; this.z = a.z - b.z; return this; }
    multiply(v) { this.x *= v.x; this.y *= v.y; this.z *= v.z; return this; }
    multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
    divideScalar(s) { return this.multiplyScalar(1 / s); }
    negate() { this.x = -this.x; this.y = -this.y; this.z = -this.z; return this; }
    dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
    lengthSq() { return this.x * this.x + this.y * this.y + this.z * this.z; }
    length() { return Math.sqrt(this.lengthSq()); }
    normalize() { return this.divideScalar(this.length() || 1); }
    setLength(l) { return this.normalize().multiplyScalar(l); }
    distanceTo(v) { return Math.sqrt(this.distanceToSquared(v)); }
    distanceToSquared(v) { const dx = this.x - v.x, dy = this.y - v.y, dz = this.z - v.z; return dx * dx + dy * dy + dz * dz; }
    cross(v) { return this.crossVectors(this, v); }
    crossVectors(a, b) {
      const ax = a.x, ay = a.y, az = a.z, bx = b.x, by = b.y, bz = b.z;
      this.x = ay * bz - az * by; this.y = az * bx - ax * bz; this.z = ax * by - ay * bx; return this;
    }
    lerp(v, t) { this.x += (v.x - this.x) * t; this.y += (v.y - this.y) * t; this.z += (v.z - this.z) * t; return this; }
    lerpVectors(a, b, t) { return this.copy(a).lerp(b, t); }
    equals(v) { return this.x === v.x && this.y === v.y && this.z === v.z; }
    applyQuaternion(q) {
      const x = this.x, y = this.y, z = this.z, qx = q.x, qy = q.y, qz = q.z, qw = q.w;
      const ix = qw * x + qy * z - qz * y, iy = qw * y + qz * x - qx * z, iz = qw * z + qx * y - qy * x, iw = -qx * x - qy * y - qz * z;
      this.x = ix * qw + iw * -qx + iy * -qz - iz * -qy;
      this.y = iy * qw + iw * -qy + iz * -qx - ix * -qz;
      this.z = iz * qw + iw * -qz + ix * -qy - iy * -qx;
      return this;
    }
    applyEuler(e) { return this.applyQuaternion(new Quaternion().setFromEuler(e)); }
    applyAxisAngle(axis, angle) { return this.applyQuaternion(new Quaternion().setFromAxisAngle(axis, angle)); }
    applyMatrix4() { return this; }
    project() { return this; }
    unproject() { return this; }
    toArray(a = [], o = 0) { a[o] = this.x; a[o + 1] = this.y; a[o + 2] = this.z; return a; }
    fromArray(a, o = 0) { this.x = a[o]; this.y = a[o + 1]; this.z = a[o + 2]; return this; }
    setFromMatrixPosition() { return this; }
    setX(x) { this.x = x; return this; } setY(y) { this.y = y; return this; } setZ(z) { this.z = z; return this; }
    setComponent(i, v) { if (i === 0) this.x = v; else if (i === 1) this.y = v; else this.z = v; return this; }
    getComponent(i) { return i === 0 ? this.x : i === 1 ? this.y : this.z; }
    subScalar(s) { this.x -= s; this.y -= s; this.z -= s; return this; }
    multiplyVectors(a, b) { this.x = a.x * b.x; this.y = a.y * b.y; this.z = a.z * b.z; return this; }
    divide(v) { this.x /= v.x; this.y /= v.y; this.z /= v.z; return this; }
    min(v) { this.x = Math.min(this.x, v.x); this.y = Math.min(this.y, v.y); this.z = Math.min(this.z, v.z); return this; }
    max(v) { this.x = Math.max(this.x, v.x); this.y = Math.max(this.y, v.y); this.z = Math.max(this.z, v.z); return this; }
    clamp(lo, hi) { this.x = Math.max(lo.x, Math.min(hi.x, this.x)); this.y = Math.max(lo.y, Math.min(hi.y, this.y)); this.z = Math.max(lo.z, Math.min(hi.z, this.z)); return this; }
    clampScalar(lo, hi) { this.x = Math.max(lo, Math.min(hi, this.x)); this.y = Math.max(lo, Math.min(hi, this.y)); this.z = Math.max(lo, Math.min(hi, this.z)); return this; }
    clampLength(lo, hi) { const l = this.length() || 1; return this.multiplyScalar(Math.max(lo, Math.min(hi, l)) / l); }
    floor() { this.x = Math.floor(this.x); this.y = Math.floor(this.y); this.z = Math.floor(this.z); return this; }
    ceil() { this.x = Math.ceil(this.x); this.y = Math.ceil(this.y); this.z = Math.ceil(this.z); return this; }
    round() { this.x = Math.round(this.x); this.y = Math.round(this.y); this.z = Math.round(this.z); return this; }
    manhattanLength() { return Math.abs(this.x) + Math.abs(this.y) + Math.abs(this.z); }
    projectOnVector(v) { const d = v.lengthSq(); return d === 0 ? this.set(0, 0, 0) : this.copy(v).multiplyScalar(this.dot(v) / d); }
    angleTo(v) { const d = Math.sqrt(this.lengthSq() * v.lengthSq()); return d === 0 ? Math.PI / 2 : Math.acos(Math.max(-1, Math.min(1, this.dot(v) / d))); }
    reflect(n) { return this.sub(n.clone().multiplyScalar(2 * this.dot(n))); }
    transformDirection() { return this; } applyMatrix3() { return this; } applyNormalMatrix() { return this; }
    setFromMatrixColumn() { return this; } setFromMatrixScale() { return this; } setFromSpherical() { return this; } setFromSphericalCoords() { return this; }
    random() { this.x = Math.random(); this.y = Math.random(); this.z = Math.random(); return this; }
  }

  class Quaternion {
    constructor(x = 0, y = 0, z = 0, w = 1) { this._x = x; this._y = y; this._z = z; this._w = w; this._onChange = null; }
    get x() { return this._x; } set x(v) { this._x = v; this._cb(); }
    get y() { return this._y; } set y(v) { this._y = v; this._cb(); }
    get z() { return this._z; } set z(v) { this._z = v; this._cb(); }
    get w() { return this._w; } set w(v) { this._w = v; this._cb(); }
    _cb() { if (this._onChange) this._onChange(); }
    set(x, y, z, w) { this._x = x; this._y = y; this._z = z; this._w = w; this._cb(); return this; }
    copy(q) { return this.set(q.x, q.y, q.z, q.w); }
    clone() { return new Quaternion(this._x, this._y, this._z, this._w); }
    setFromEuler(e, update) {
      const x = e.x, y = e.y, z = e.z, c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2), s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
      switch (e.order) {
        case 'YXZ':
          this._x = s1 * c2 * c3 + c1 * s2 * s3; this._y = c1 * s2 * c3 - s1 * c2 * s3; this._z = c1 * c2 * s3 - s1 * s2 * c3; this._w = c1 * c2 * c3 + s1 * s2 * s3; break;
        default: // XYZ
          this._x = s1 * c2 * c3 + c1 * s2 * s3; this._y = c1 * s2 * c3 - s1 * c2 * s3; this._z = c1 * c2 * s3 + s1 * s2 * c3; this._w = c1 * c2 * c3 - s1 * s2 * s3;
      }
      if (update !== false) this._cb(); return this;
    }
    setFromUnitVectors(a, b) {
      let r = a.x * b.x + a.y * b.y + a.z * b.z + 1;
      if (r < 1e-6) { r = 0; if (Math.abs(a.x) > Math.abs(a.z)) { this._x = -a.y; this._y = a.x; this._z = 0; } else { this._x = 0; this._y = -a.z; this._z = a.y; } }
      else { this._x = a.y * b.z - a.z * b.y; this._y = a.z * b.x - a.x * b.z; this._z = a.x * b.y - a.y * b.x; }
      this._w = r; const l = Math.hypot(this._x, this._y, this._z, this._w) || 1; this._x /= l; this._y /= l; this._z /= l; this._w /= l; this._cb(); return this;
    }
    setFromAxisAngle(axis, angle) {
      const h = angle / 2, s = Math.sin(h);
      this._x = axis.x * s; this._y = axis.y * s; this._z = axis.z * s; this._w = Math.cos(h); this._cb(); return this;
    }
    multiply(q) {
      const ax = this._x, ay = this._y, az = this._z, aw = this._w, bx = q.x, by = q.y, bz = q.z, bw = q.w;
      this._x = ax * bw + aw * bx + ay * bz - az * by; this._y = ay * bw + aw * by + az * bx - ax * bz;
      this._z = az * bw + aw * bz + ax * by - ay * bx; this._w = aw * bw - ax * bx - ay * by - az * bz; this._cb(); return this;
    }
    slerp() { return this; }
    normalize() { return this; }
    invert() { this._x = -this._x; this._y = -this._y; this._z = -this._z; this._cb(); return this; }
  }

  class Euler {
    constructor(x = 0, y = 0, z = 0, order = 'XYZ') { this._x = x; this._y = y; this._z = z; this.order = order; this._onChange = null; }
    get x() { return this._x; } set x(v) { this._x = v; this._cb(); }
    get y() { return this._y; } set y(v) { this._y = v; this._cb(); }
    get z() { return this._z; } set z(v) { this._z = v; this._cb(); }
    _cb() { if (this._onChange) this._onChange(); }
    set(x, y, z, order) { this._x = x; this._y = y; this._z = z; if (order) this.order = order; this._cb(); return this; }
    copy(e) { return this.set(e.x, e.y, e.z, e.order); }
    clone() { return new Euler(this._x, this._y, this._z, this.order); }
    setFromQuaternion(q, order, update) {
      const x = q.x, y = q.y, z = q.z, w = q.w;
      const ord = order || this.order;
      if (ord === 'YXZ') {
        const m23 = 2 * (y * z - x * w);
        this._x = Math.asin(-Math.max(-1, Math.min(1, m23)));
        if (Math.abs(m23) < 0.9999999) {
          this._y = Math.atan2(2 * (x * z + y * w), 1 - 2 * (x * x + y * y));
          this._z = Math.atan2(2 * (x * y + z * w), 1 - 2 * (x * x + z * z));
        } else { this._y = Math.atan2(-2 * (x * z - y * w), 1 - 2 * (y * y + z * z)); this._z = 0; }
      } else {
        this._x = Math.atan2(2 * (x * w - y * z), 1 - 2 * (x * x + y * y));
        this._y = Math.asin(Math.max(-1, Math.min(1, 2 * (y * w + x * z))));
        this._z = Math.atan2(2 * (z * w - x * y), 1 - 2 * (y * y + z * z));
      }
      this.order = ord; if (update !== false) this._cb(); return this;
    }
  }

  class Object3D {
    constructor() {
      this.isObject3D = true;
      this.uuid = Math.random().toString(36).slice(2);
      this.name = ''; this.type = 'Object3D';
      this.parent = null; this.children = [];
      this.up = new Vector3(0, 1, 0);
      this.position = new Vector3();
      this.rotation = new Euler();
      this.quaternion = new Quaternion();
      this.scale = new Vector3(1, 1, 1);
      this.rotation._onChange = () => { this.quaternion.setFromEuler(this.rotation, false); };
      this.quaternion._onChange = () => { this.rotation.setFromQuaternion(this.quaternion, undefined, false); };
      this.matrix = autoMock('Matrix4'); this.matrixWorld = autoMock('Matrix4');
      this.matrixAutoUpdate = true; this.visible = true; this.castShadow = false; this.receiveShadow = false;
      this.frustumCulled = true; this.renderOrder = 0; this.userData = {}; this.layers = autoMock('Layers');
    }
    add(...objs) { for (const o of objs) { if (o === this) continue; if (o.parent) o.parent.remove(o); o.parent = this; this.children.push(o); } return this; }
    remove(...objs) { for (const o of objs) { const i = this.children.indexOf(o); if (i >= 0) { this.children.splice(i, 1); o.parent = null; } } return this; }
    clear() { this.children.length = 0; return this; }
    attach(o) { if (o.parent) o.parent.remove(o); this.add(o); return this; }
    traverse(fn) { fn(this); for (const c of this.children.slice()) c.traverse(fn); }
    traverseVisible(fn) { if (!this.visible) return; fn(this); for (const c of this.children.slice()) c.traverseVisible(fn); }
    getObjectByName(n) { let r; this.traverse((o) => { if (!r && o.name === n) r = o; }); return r; }
    updateMatrix() {} updateMatrixWorld() {} updateWorldMatrix() {} applyMatrix4() {}
    getWorldPosition(t = new Vector3()) { t.copy(this.position); for (let p = this.parent; p; p = p.parent) t.add(p.position); return t; }
    getWorldQuaternion(t = new Quaternion()) { return t.copy(this.quaternion); }
    getWorldScale(t = new Vector3()) { return t.copy(this.scale); }
    getWorldDirection(t = new Vector3()) { return t.set(0, 0, 1).applyQuaternion(this.quaternion); }
    lookAt(x, y, z) {
      const v = typeof x === 'object' ? x : { x, y, z };
      const dx = v.x - this.position.x, dz = v.z - this.position.z;
      this.rotation.y = Math.atan2(dx, dz);
    }
    translateX(d) { this.position.x += Math.cos(this.rotation.y) * d; this.position.z -= Math.sin(this.rotation.y) * d; return this; }
    translateY(d) { this.position.y += d; return this; }
    translateZ(d) { this.position.x += Math.sin(this.rotation.y) * d; this.position.z += Math.cos(this.rotation.y) * d; return this; }
    rotateX(a) { this.rotation.x += a; return this; } rotateY(a) { this.rotation.y += a; return this; } rotateZ(a) { this.rotation.z += a; return this; }
    localToWorld(v) { return v; } worldToLocal(v) { return v; }
    clone() { const c = new this.constructor(); c.position.copy(this.position); c.rotation.copy(this.rotation); c.scale.copy(this.scale); return c; }
    raycast() {} dispose() {}
  }
  class Group extends Object3D { constructor() { super(); this.isGroup = true; this.type = 'Group'; } }
  class Scene extends Object3D { constructor() { super(); this.type = 'Scene'; this.background = null; this.fog = null; this.environment = null; } }
  class Mesh extends Object3D {
    constructor(geometry, material) { super(); this.isMesh = true; this.type = 'Mesh'; this.geometry = geometry || autoMock('BufferGeometry'); this.material = material || autoMock('Material'); }
  }
  class InstancedMesh extends Mesh {
    constructor(g, m, count) { super(g, m); this.count = count; this.instanceMatrix = { needsUpdate: false, array: new Float32Array(count * 16) }; this.instanceColor = null; }
    setColorAt(i, c) { if (!this.instanceColor) this.instanceColor = { needsUpdate: false, array: new Float32Array(this.count * 3) }; }
    setMatrixAt() {} getMatrixAt() {}
  }
  class Camera extends Object3D {
    constructor() { super(); this.type = 'Camera'; this.projectionMatrix = autoMock('Matrix4'); this.matrixWorldInverse = autoMock('Matrix4'); }
    getWorldDirection(t = new Vector3()) { return t.set(0, 0, -1).applyQuaternion(this.quaternion); }
  }
  class PerspectiveCamera extends Camera {
    constructor(fov = 50, aspect = 1, near = 0.1, far = 2000) { super(); this.isPerspectiveCamera = true; this.fov = fov; this.aspect = aspect; this.near = near; this.far = far; this.zoom = 1; }
    updateProjectionMatrix() {}
  }
  class Light extends Object3D { constructor(color, intensity) { super(); this.isLight = true; this.color = autoMock('Color'); this.intensity = intensity === undefined ? 1 : intensity; this.shadow = autoMock('LightShadow'); this.target = new Object3D(); } }

  class Clock {
    constructor() { this.start = performance.now(); this.old = this.start; this.elapsed = 0; this.running = true; }
    getDelta() { const n = performance.now(); const d = (n - this.old) / 1000; this.old = n; this.elapsed += d; return d; }
    getElapsedTime() { this.getDelta(); return this.elapsed; }
  }

  class AudioListener extends Object3D {
    constructor() { super(); this.context = new (root.AudioContext || root.webkitAudioContext)(); this.gain = this.context.createGain(); }
    getInput() { return this.gain; } setMasterVolume(v) { this.gain.gain.value = v; }
  }

  class WebGLRenderer {
    constructor() {
      this.domElement = root.document.createElement('canvas');
      this.shadowMap = { enabled: false, type: 0 };
      this.info = { render: { calls: 0, triangles: 0, frame: 0 }, memory: { geometries: 0, textures: 0 } };
      this.capabilities = { getMaxAnisotropy() { return 1; }, isWebGL2: true };
      this.extensions = { get() { return null; } };
      this.toneMapping = 0; this.toneMappingExposure = 1; this.outputEncoding = 3000;
      this._w = 1; this._h = 1;
    }
    setPixelRatio() {} getPixelRatio() { return 1; }
    setSize(w, h) { this._w = w; this._h = h; this.domElement.width = w; this.domElement.height = h; }
    getSize(t) { return (t || new Vector2()).set(this._w, this._h); }
    setClearColor() {} clear() {} dispose() {} setRenderTarget() {} getContext() { return null; }
    render(scene, camera) { this.info.render.frame++; if (root.__mockRenderHook) root.__mockRenderHook(scene, camera); }
  }

  const real = { Vector2, Vector3, Quaternion, Euler, Object3D, Group, Scene, Mesh, InstancedMesh, Camera, PerspectiveCamera, Clock, AudioListener, WebGLRenderer,
    AmbientLight: Light, DirectionalLight: Light, HemisphereLight: Light, PointLight: Light, SpotLight: Light };
  const cache = Object.create(null);
  const THREE = new Proxy(real, {
    get(t, p) {
      if (typeof p === 'symbol') return undefined;
      if (p in t) return t[p];
      if (p === 'Geometry' || p === 'Math') return undefined;
      if (/^[A-Z]/.test(p) || /Encoding$|Filter$|Wrapping$|Side$|Mapping$/.test(p)) {
        if (!(p in cache)) { cache[p] = autoMock(p); missing.add(p); }
        return cache[p];
      }
      return undefined;
    },
  });
  root.THREE = THREE;
  root.__mockThreeUsed = () => Array.from(missing).sort();
})(typeof window !== 'undefined' ? window : globalThis);
