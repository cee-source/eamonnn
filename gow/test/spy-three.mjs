// spy-three.mjs - a recording fake of the parts of three.js r128 that the MC adapter fragments use, for Node tests.
//
//   import { makeSpyTHREE } from './spy-three.mjs';
//   const THREE = makeSpyTHREE();                       // strict by default
//   const MC = loadMC(files, { THREE });                // fragments see it as the global THREE (vm sandbox global)
//
// What it is: classes that mirror the r128 SHAPES (constructor defaults, property names, method names, argument handling that
// r128 itself checks) and record what the code under test does. It is NOT a renderer and does not do real maths for most things
// (Object3D.rotation and .quaternion are not kept in sync; Matrix4 supports compose/translation/multiply/invert only).
//
// Strictness (on by default, makeSpyTHREE({strict:false}) turns the throwing off but keeps the logs):
//  - THREE.<name> for a name that does not exist in r128 throws ("THREE.Geometry", "THREE.Math", a typo'd constant...). Real three.js
//    silently gives undefined there, which is the classic source of invisible bugs. Names that DO exist in r128 but are not
//    implemented here throw a different message so an author knows to extend this file.
//  - assigning a property that an r128 instance of that class does not have (material.vertexColor = true, texture.colorSpace = ...,
//    mesh.visble = false) throws. User code may still store custom data in userData, which is a plain object.
//  - Material.setValues() checks its parameter object like r128 (undefined value / unknown key => r128 only console.warns; here that is
//    recorded in THREE.warnings and thrown in strict mode).
//  - methods that were removed before r128 (addAttribute, Geometry...) are simply absent; methods r128 does have are present.
//
// Logs: THREE.calls is an array of {kind, cls, ...}:
//   {kind:'new',  cls, args}                    every constructor call made by the code under test (not internal sub-objects)
//   {kind:'set',  cls, prop, value}             every property assignment on an instance created by the code under test
//   {kind:'call', cls, method, args}            add, remove, dispose, setAttribute, setIndex, compute*, updateMatrix, setMatrixAt, ...
//   {kind:'access', name}                       THREE.<name> reads (also in THREE.__used, a Set)
// Helpers: THREE.callsOf(kind, cls?, method?) -> filtered array ; THREE.count(kind, cls?, method?) ; THREE.reset() ; THREE.warnings.

const R128_IMPLEMENTED = [];

// exports of three r128 that exist but are NOT implemented by this fake (only used to give a precise error message)
const R128_OTHER_EXPORTS = ('WebGLRenderer WebGLRenderTarget Raycaster Clock Audio AudioListener PositionalAudio AudioLoader AnimationMixer AnimationClip ' +
  'KeyframeTrack Loader TextureLoader FileLoader ImageLoader Cache LoadingManager AmbientLight DirectionalLight HemisphereLight PointLight SpotLight ' +
  'Light LightShadow Line LineLoop SkinnedMesh Bone Skeleton Sprite SpriteMaterial LOD ShaderMaterial RawShaderMaterial ShaderLib UniformsUtils ' +
  'MeshStandardMaterial MeshPhongMaterial MeshLambertMaterial MeshPhysicalMaterial MeshToonMaterial MeshNormalMaterial MeshDepthMaterial MeshMatcapMaterial ' +
  'LineDashedMaterial ShadowMaterial CircleGeometry ConeGeometry CylinderGeometry SphereGeometry TorusGeometry RingGeometry OctahedronGeometry ' +
  'IcosahedronGeometry TetrahedronGeometry DodecahedronGeometry ExtrudeGeometry ShapeGeometry LatheGeometry TubeGeometry WireframeGeometry ' +
  'CircleBufferGeometry ConeBufferGeometry CylinderBufferGeometry SphereBufferGeometry TorusBufferGeometry RingBufferGeometry ' +
  'InterleavedBuffer InterleavedBufferAttribute InstancedBufferGeometry InstancedBufferAttribute BufferGeometryLoader Cylindrical Spherical Plane Ray Frustum Line3 Triangle ' +
  'Matrix3 Euler Layers Object3D Curve CurvePath Path Shape ShapePath Font Color Uniform UniformsLib Quaternion QuaternionKeyframeTrack ' +
  'PlaneHelper ArrowHelper AxesHelper BoxHelper Box3Helper GridHelper PolarGridHelper CameraHelper SkeletonHelper DirectionalLightHelper ' +
  'OrthographicCamera CubeCamera StereoCamera ArrayCamera CubeTexture CompressedTexture DepthTexture VideoTexture DataTexture2DArray DataTexture3D ' +
  'WebGLCubeRenderTarget WebGLMultisampleRenderTarget WebGL1Renderer MathUtils MeshDistanceMaterial Vector4 Matrix3 ImageUtils ' +
  'CubeReflectionMapping CubeRefractionMapping EquirectangularReflectionMapping EquirectangularRefractionMapping CubeUVReflectionMapping ' +
  'MirroredRepeatWrapping NearestMipMapNearestFilter NearestMipMapLinearFilter LinearMipMapNearestFilter LinearMipMapLinearFilter ' +
  'NoBlending AdditiveBlending SubtractiveBlending MultiplyBlending CustomBlending ' +
  'AddEquation SubtractEquation ReverseSubtractEquation MinEquation MaxEquation ZeroFactor OneFactor SrcColorFactor OneMinusSrcColorFactor SrcAlphaFactor ' +
  'OneMinusSrcAlphaFactor DstAlphaFactor OneMinusDstAlphaFactor DstColorFactor OneMinusDstColorFactor SrcAlphaSaturateFactor ' +
  'NeverDepth AlwaysDepth LessDepth LessEqualDepth EqualDepth GreaterEqualDepth GreaterDepth NotEqualDepth MultiplyOperation MixOperation AddOperation ' +
  'NoToneMapping LinearToneMapping ReinhardToneMapping CineonToneMapping ACESFilmicToneMapping CustomToneMapping ' +
  'ByteType ShortType UnsignedShortType IntType UnsignedIntType FloatType HalfFloatType UnsignedShort4444Type UnsignedShort5551Type UnsignedShort565Type ' +
  'UnsignedInt248Type AlphaFormat RGBFormat RedFormat RedIntegerFormat RGFormat RGIntegerFormat RGBIntegerFormat RGBAIntegerFormat LuminanceFormat LuminanceAlphaFormat ' +
  'RGBEFormat DepthFormat DepthStencilFormat LinearEncoding sRGBEncoding GammaEncoding RGBEEncoding LogLuvEncoding RGBM7Encoding RGBM16Encoding RGBDEncoding ' +
  'BasicDepthPacking RGBADepthPacking CullFaceNone CullFaceBack CullFaceFront CullFaceFrontBack BasicShadowMap PCFShadowMap PCFSoftShadowMap VSMShadowMap ' +
  'FlatShading SmoothShading NoColors FaceColors VertexColors StaticReadUsage DynamicReadUsage StreamDrawUsage StreamReadUsage StaticCopyUsage ' +
  'DynamicCopyUsage StreamCopyUsage TrianglesDrawMode TriangleStripDrawMode TriangleFanDrawMode REVISION UVMapping RepeatWrapping ClampToEdgeWrapping ' +
  'NearestFilter LinearFilter NearestMipmapNearestFilter NearestMipmapLinearFilter LinearMipmapNearestFilter LinearMipmapLinearFilter ' +
  'FrontSide BackSide DoubleSide NormalBlending').split(/\s+/);

const COLOR_NAMES = { white: 0xffffff, black: 0x000000, red: 0xff0000, green: 0x008000, blue: 0x0000ff, yellow: 0xffff00, gray: 0x808080, grey: 0x808080 };

/** Create one independent spy THREE namespace. */
export function makeSpyTHREE(options) {
  const strict = !options || options.strict !== false;
  const calls = [];
  const warnings = [];
  const used = new Set();

  const log = (rec) => { calls.push(rec); };
  const warn = (msg) => {
    warnings.push(msg);
    if (strict) throw new Error('spy-three (r128 would only console.warn): ' + msg);
  };

  // ---------------------------------------------------------------------------------------------------------------- constants
  const C = {
    REVISION: '128',
    FrontSide: 0, BackSide: 1, DoubleSide: 2,
    NoBlending: 0, NormalBlending: 1, AdditiveBlending: 2, SubtractiveBlending: 3, MultiplyBlending: 4, CustomBlending: 5,
    UVMapping: 300,
    RepeatWrapping: 1000, ClampToEdgeWrapping: 1001, MirroredRepeatWrapping: 1002,
    NearestFilter: 1003, NearestMipmapNearestFilter: 1004, NearestMipmapLinearFilter: 1005,
    LinearFilter: 1006, LinearMipmapNearestFilter: 1007, LinearMipmapLinearFilter: 1008,
    UnsignedByteType: 1009, ByteType: 1010, ShortType: 1011, UnsignedShortType: 1012, IntType: 1013, UnsignedIntType: 1014, FloatType: 1015, HalfFloatType: 1016,
    AlphaFormat: 1021, RGBFormat: 1022, RGBAFormat: 1023, LuminanceFormat: 1024, LuminanceAlphaFormat: 1025,
    LinearEncoding: 3000, sRGBEncoding: 3001,
    LessEqualDepth: 3, MultiplyOperation: 0, NoToneMapping: 0,
    StaticDrawUsage: 35044, DynamicDrawUsage: 35048, StreamDrawUsage: 35040,
    TrianglesDrawMode: 0,
  };

  // ---------------------------------------------------------------------------------------------------------------- math
  class Vector2 {
    constructor(x = 0, y = 0) { this.x = x; this.y = y; }
    get width() { return this.x; } set width(v) { this.x = v; }
    get height() { return this.y; } set height(v) { this.y = v; }
    set(x, y) { this.x = x; this.y = y; return this; }
    setScalar(s) { this.x = s; this.y = s; return this; }
    copy(v) { this.x = v.x; this.y = v.y; return this; }
    clone() { return new this.constructor(this.x, this.y); }
    add(v) { this.x += v.x; this.y += v.y; return this; }
    sub(v) { this.x -= v.x; this.y -= v.y; return this; }
    multiplyScalar(s) { this.x *= s; this.y *= s; return this; }
    length() { return Math.hypot(this.x, this.y); }
    equals(v) { return v.x === this.x && v.y === this.y; }
  }
  Vector2.prototype.isVector2 = true;

  class Vector3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { if (z === undefined) z = this.z; this.x = x; this.y = y; this.z = z; return this; }
    setScalar(s) { this.x = s; this.y = s; this.z = s; return this; }
    setX(x) { this.x = x; return this; } setY(y) { this.y = y; return this; } setZ(z) { this.z = z; return this; }
    copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
    clone() { return new this.constructor(this.x, this.y, this.z); }
    add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
    addScalar(s) { this.x += s; this.y += s; this.z += s; return this; }
    addVectors(a, b) { this.x = a.x + b.x; this.y = a.y + b.y; this.z = a.z + b.z; return this; }
    addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
    sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
    subVectors(a, b) { this.x = a.x - b.x; this.y = a.y - b.y; this.z = a.z - b.z; return this; }
    multiply(v) { this.x *= v.x; this.y *= v.y; this.z *= v.z; return this; }
    multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
    divideScalar(s) { return this.multiplyScalar(1 / s); }
    min(v) { this.x = Math.min(this.x, v.x); this.y = Math.min(this.y, v.y); this.z = Math.min(this.z, v.z); return this; }
    max(v) { this.x = Math.max(this.x, v.x); this.y = Math.max(this.y, v.y); this.z = Math.max(this.z, v.z); return this; }
    dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
    cross(v) { const x = this.x, y = this.y, z = this.z; this.x = y * v.z - z * v.y; this.y = z * v.x - x * v.z; this.z = x * v.y - y * v.x; return this; }
    lengthSq() { return this.x * this.x + this.y * this.y + this.z * this.z; }
    length() { return Math.sqrt(this.lengthSq()); }
    normalize() { return this.divideScalar(this.length() || 1); }
    distanceToSquared(v) { const dx = this.x - v.x, dy = this.y - v.y, dz = this.z - v.z; return dx * dx + dy * dy + dz * dz; }
    distanceTo(v) { return Math.sqrt(this.distanceToSquared(v)); }
    lerp(v, a) { this.x += (v.x - this.x) * a; this.y += (v.y - this.y) * a; this.z += (v.z - this.z) * a; return this; }
    equals(v) { return v.x === this.x && v.y === this.y && v.z === this.z; }
    applyMatrix4(m) {
      const x = this.x, y = this.y, z = this.z, e = m.elements;
      const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
      this.x = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w;
      this.y = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w;
      this.z = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
      return this;
    }
    setFromMatrixPosition(m) { const e = m.elements; this.x = e[12]; this.y = e[13]; this.z = e[14]; return this; }
    fromBufferAttribute(a, i) { this.x = a.getX(i); this.y = a.getY(i); this.z = a.getZ(i); return this; }
    fromArray(arr, off = 0) { this.x = arr[off]; this.y = arr[off + 1]; this.z = arr[off + 2]; return this; }
    toArray(arr = [], off = 0) { arr[off] = this.x; arr[off + 1] = this.y; arr[off + 2] = this.z; return arr; }
  }
  Vector3.prototype.isVector3 = true;

  class Quaternion {
    constructor(x = 0, y = 0, z = 0, w = 1) { this._x = x; this._y = y; this._z = z; this._w = w; }
    get x() { return this._x; } set x(v) { this._x = v; }
    get y() { return this._y; } set y(v) { this._y = v; }
    get z() { return this._z; } set z(v) { this._z = v; }
    get w() { return this._w; } set w(v) { this._w = v; }
    set(x, y, z, w) { this._x = x; this._y = y; this._z = z; this._w = w; return this; }
    copy(q) { this._x = q.x; this._y = q.y; this._z = q.z; this._w = q.w; return this; }
    clone() { return new Quaternion(this._x, this._y, this._z, this._w); }
    setFromAxisAngle(axis, angle) { const h = angle / 2, s = Math.sin(h); this._x = axis.x * s; this._y = axis.y * s; this._z = axis.z * s; this._w = Math.cos(h); return this; }
    identity() { return this.set(0, 0, 0, 1); }
    setFromRotationMatrix(m) {
      const te = m.elements, m11 = te[0], m12 = te[4], m13 = te[8], m21 = te[1], m22 = te[5], m23 = te[9], m31 = te[2], m32 = te[6], m33 = te[10];
      const trace = m11 + m22 + m33;
      if (trace > 0) { const s = 0.5 / Math.sqrt(trace + 1.0); this._w = 0.25 / s; this._x = (m32 - m23) * s; this._y = (m13 - m31) * s; this._z = (m21 - m12) * s; }
      else if (m11 > m22 && m11 > m33) { const s = 2.0 * Math.sqrt(1.0 + m11 - m22 - m33); this._w = (m32 - m23) / s; this._x = 0.25 * s; this._y = (m12 + m21) / s; this._z = (m13 + m31) / s; }
      else if (m22 > m33) { const s = 2.0 * Math.sqrt(1.0 + m22 - m11 - m33); this._w = (m13 - m31) / s; this._x = (m12 + m21) / s; this._y = 0.25 * s; this._z = (m23 + m32) / s; }
      else { const s = 2.0 * Math.sqrt(1.0 + m33 - m11 - m22); this._w = (m21 - m12) / s; this._x = (m13 + m31) / s; this._y = (m23 + m32) / s; this._z = 0.25 * s; }
      return this;
    }
  }
  Quaternion.prototype.isQuaternion = true;

  class Euler {
    constructor(x = 0, y = 0, z = 0, order = 'XYZ') { this._x = x; this._y = y; this._z = z; this._order = order; }
    get x() { return this._x; } set x(v) { this._x = v; }
    get y() { return this._y; } set y(v) { this._y = v; }
    get z() { return this._z; } set z(v) { this._z = v; }
    get order() { return this._order; } set order(v) { this._order = v; }
    set(x, y, z, order) { this._x = x; this._y = y; this._z = z; this._order = order || this._order; return this; }
    copy(e) { this._x = e.x; this._y = e.y; this._z = e.z; this._order = e.order; return this; }
    clone() { return new Euler(this._x, this._y, this._z, this._order); }
  }
  Euler.prototype.isEuler = true;

  class Matrix3 {
    constructor() { this.elements = [1, 0, 0, 0, 1, 0, 0, 0, 1]; }
  }
  Matrix3.prototype.isMatrix3 = true;

  class Matrix4 {
    constructor() { this.elements = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }
    set(n11, n12, n13, n14, n21, n22, n23, n24, n31, n32, n33, n34, n41, n42, n43, n44) {
      const te = this.elements;
      te[0] = n11; te[4] = n12; te[8] = n13; te[12] = n14; te[1] = n21; te[5] = n22; te[9] = n23; te[13] = n24;
      te[2] = n31; te[6] = n32; te[10] = n33; te[14] = n34; te[3] = n41; te[7] = n42; te[11] = n43; te[15] = n44;
      return this;
    }
    identity() { return this.set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1); }
    copy(m) { for (let i = 0; i < 16; i++) this.elements[i] = m.elements[i]; return this; }
    clone() { return new Matrix4().copy(this); }
    setPosition(x, y, z) {
      const te = this.elements;
      if (x.isVector3) { te[12] = x.x; te[13] = x.y; te[14] = x.z; } else { te[12] = x; te[13] = y; te[14] = z; }
      return this;
    }
    makeTranslation(x, y, z) { return this.set(1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1); }
    makeScale(x, y, z) { return this.set(x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1); }
    makeRotationY(t) { const c = Math.cos(t), s = Math.sin(t); return this.set(c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1); }
    compose(position, q, scale) {
      const te = this.elements, x = q.x, y = q.y, z = q.z, w = q.w;
      const x2 = x + x, y2 = y + y, z2 = z + z, xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2;
      const wx = w * x2, wy = w * y2, wz = w * z2, sx = scale.x, sy = scale.y, sz = scale.z;
      te[0] = (1 - (yy + zz)) * sx; te[1] = (xy + wz) * sx; te[2] = (xz - wy) * sx; te[3] = 0;
      te[4] = (xy - wz) * sy; te[5] = (1 - (xx + zz)) * sy; te[6] = (yz + wx) * sy; te[7] = 0;
      te[8] = (xz + wy) * sz; te[9] = (yz - wx) * sz; te[10] = (1 - (xx + yy)) * sz; te[11] = 0;
      te[12] = position.x; te[13] = position.y; te[14] = position.z; te[15] = 1;
      return this;
    }
    decompose(position, quaternion, scale) {
      const te = this.elements;
      let sx = Math.hypot(te[0], te[1], te[2]);
      const sy = Math.hypot(te[4], te[5], te[6]), sz = Math.hypot(te[8], te[9], te[10]);
      const det = te[0] * (te[5] * te[10] - te[9] * te[6]) - te[4] * (te[1] * te[10] - te[9] * te[2]) + te[8] * (te[1] * te[6] - te[5] * te[2]);
      if (det < 0) sx = -sx;
      position.x = te[12]; position.y = te[13]; position.z = te[14];
      const m = new Matrix4().copy(this), isx = 1 / sx, isy = 1 / sy, isz = 1 / sz;
      m.elements[0] *= isx; m.elements[1] *= isx; m.elements[2] *= isx;
      m.elements[4] *= isy; m.elements[5] *= isy; m.elements[6] *= isy;
      m.elements[8] *= isz; m.elements[9] *= isz; m.elements[10] *= isz;
      quaternion.setFromRotationMatrix(m);
      scale.x = sx; scale.y = sy; scale.z = sz;
      return this;
    }
    multiplyMatrices(a, b) {
      const ae = a.elements, be = b.elements, te = this.elements, out = new Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += ae[k * 4 + r] * be[c * 4 + k];
        out[c * 4 + r] = s;
      }
      for (let i = 0; i < 16; i++) te[i] = out[i];
      return this;
    }
    multiply(m) { return this.multiplyMatrices(this, m); }
    invert() { // translation/scale/rotation-agnostic general inverse via Gauss-Jordan
      const n = 4, a = [], inv = [];
      for (let r = 0; r < n; r++) { a.push([]); inv.push([]); for (let c = 0; c < n; c++) { a[r].push(this.elements[c * 4 + r]); inv[r].push(r === c ? 1 : 0); } }
      for (let i = 0; i < n; i++) {
        let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r;
        [a[i], a[p]] = [a[p], a[i]]; [inv[i], inv[p]] = [inv[p], inv[i]];
        const d = a[i][i]; if (d === 0) { return this.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0); }
        for (let c = 0; c < n; c++) { a[i][c] /= d; inv[i][c] /= d; }
        for (let r = 0; r < n; r++) if (r !== i) { const f = a[r][i]; for (let c = 0; c < n; c++) { a[r][c] -= f * a[i][c]; inv[r][c] -= f * inv[i][c]; } }
      }
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) this.elements[c * 4 + r] = inv[r][c];
      return this;
    }
  }
  Matrix4.prototype.isMatrix4 = true;

  class Color {
    constructor(r, g, b) {
      this.r = 1; this.g = 1; this.b = 1;
      if (g === undefined && b === undefined) return this.set(r);
      return this.setRGB(r, g, b);
    }
    set(value) {
      if (value && value.isColor) this.copy(value);
      else if (typeof value === 'number') this.setHex(value);
      else if (typeof value === 'string') this.setStyle(value);
      return this;
    }
    setScalar(s) { this.r = s; this.g = s; this.b = s; return this; }
    setHex(hex) { hex = Math.floor(hex); this.r = (hex >> 16 & 255) / 255; this.g = (hex >> 8 & 255) / 255; this.b = (hex & 255) / 255; return this; }
    setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; return this; }
    setStyle(style) {
      let m;
      if ((m = /^#([0-9a-f]{6})$/i.exec(style))) return this.setHex(parseInt(m[1], 16));
      if ((m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(style))) return this.setHex(parseInt(m[1] + m[1] + m[2] + m[2] + m[3] + m[3], 16));
      if (style in COLOR_NAMES) return this.setHex(COLOR_NAMES[style]);
      throw new Error('spy-three: Color.setStyle(' + JSON.stringify(style) + ') not supported by the fake (use a number or #rrggbb)');
    }
    clone() { return new this.constructor(this.r, this.g, this.b); }
    copy(c) { this.r = c.r; this.g = c.g; this.b = c.b; return this; }
    lerp(color, alpha) { this.r += (color.r - this.r) * alpha; this.g += (color.g - this.g) * alpha; this.b += (color.b - this.b) * alpha; return this; }
    multiplyScalar(s) { this.r *= s; this.g *= s; this.b *= s; return this; }
    add(c) { this.r += c.r; this.g += c.g; this.b += c.b; return this; }
    getHex() { return (Math.round(this.r * 255) << 16) ^ (Math.round(this.g * 255) << 8) ^ Math.round(this.b * 255); }
    getHexString() { return ('000000' + this.getHex().toString(16)).slice(-6); }
    equals(c) { return c.r === this.r && c.g === this.g && c.b === this.b; }
  }
  Color.prototype.isColor = true;

  class Box3 {
    constructor(min = new Vector3(Infinity, Infinity, Infinity), max = new Vector3(-Infinity, -Infinity, -Infinity)) { this.min = min; this.max = max; }
    set(min, max) { this.min.copy(min); this.max.copy(max); return this; }
    setFromArray(array) {
      let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      for (let i = 0, l = array.length; i < l; i += 3) {
        const x = array[i], y = array[i + 1], z = array[i + 2];
        if (x < minX) minX = x; if (y < minY) minY = y; if (z < minZ) minZ = z;
        if (x > maxX) maxX = x; if (y > maxY) maxY = y; if (z > maxZ) maxZ = z;
      }
      this.min.set(minX, minY, minZ); this.max.set(maxX, maxY, maxZ); return this;
    }
    setFromBufferAttribute(attribute) {
      let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      for (let i = 0, l = attribute.count; i < l; i++) {
        const x = attribute.getX(i), y = attribute.getY(i), z = attribute.getZ(i);
        if (x < minX) minX = x; if (y < minY) minY = y; if (z < minZ) minZ = z;
        if (x > maxX) maxX = x; if (y > maxY) maxY = y; if (z > maxZ) maxZ = z;
      }
      this.min.set(minX, minY, minZ); this.max.set(maxX, maxY, maxZ); return this;
    }
    setFromPoints(points) { this.makeEmpty(); for (let i = 0; i < points.length; i++) this.expandByPoint(points[i]); return this; }
    makeEmpty() { this.min.x = this.min.y = this.min.z = Infinity; this.max.x = this.max.y = this.max.z = -Infinity; return this; }
    isEmpty() { return this.max.x < this.min.x || this.max.y < this.min.y || this.max.z < this.min.z; }
    expandByPoint(p) { this.min.min(p); this.max.max(p); return this; }
    getCenter(target) { return this.isEmpty() ? target.set(0, 0, 0) : target.addVectors(this.min, this.max).multiplyScalar(0.5); }
    getSize(target) { return this.isEmpty() ? target.set(0, 0, 0) : target.subVectors(this.max, this.min); }
    containsPoint(p) { return !(p.x < this.min.x || p.x > this.max.x || p.y < this.min.y || p.y > this.max.y || p.z < this.min.z || p.z > this.max.z); }
    intersectsBox(b) { return !(b.max.x < this.min.x || b.min.x > this.max.x || b.max.y < this.min.y || b.min.y > this.max.y || b.max.z < this.min.z || b.min.z > this.max.z); }
    clone() { return new Box3().copy(this); }
    copy(b) { this.min.copy(b.min); this.max.copy(b.max); return this; }
  }
  Box3.prototype.isBox3 = true;

  class Sphere {
    constructor(center = new Vector3(), radius = -1) { this.center = center; this.radius = radius; }
    set(center, radius) { this.center.copy(center); this.radius = radius; return this; }
    setFromPoints(points, optionalCenter) {
      const center = this.center;
      if (optionalCenter !== undefined) center.copy(optionalCenter);
      else new Box3().setFromPoints(points).getCenter(center);
      let max = 0;
      for (let i = 0; i < points.length; i++) max = Math.max(max, center.distanceToSquared(points[i]));
      this.radius = Math.sqrt(max);
      return this;
    }
    isEmpty() { return this.radius < 0; }
    containsPoint(p) { return p.distanceToSquared(this.center) <= this.radius * this.radius; }
    clone() { return new Sphere().copy(this); }
    copy(s) { this.center.copy(s.center); this.radius = s.radius; return this; }
  }
  Sphere.prototype.isSphere = true;

  // ---------------------------------------------------------------------------------------------------------------- events
  class EventDispatcher {
    addEventListener(type, listener) {
      if (this._listeners === undefined) this._listeners = {};
      const l = this._listeners;
      if (l[type] === undefined) l[type] = [];
      if (l[type].indexOf(listener) === -1) l[type].push(listener);
    }
    hasEventListener(type, listener) { return !!this._listeners && this._listeners[type] !== undefined && this._listeners[type].indexOf(listener) !== -1; }
    removeEventListener(type, listener) {
      const a = this._listeners && this._listeners[type];
      if (a) { const i = a.indexOf(listener); if (i !== -1) a.splice(i, 1); }
    }
    dispatchEvent(event) {
      const a = this._listeners && this._listeners[event.type];
      if (a) { event.target = this; const c = a.slice(0); for (let i = 0; i < c.length; i++) c[i].call(this, event); event.target = null; }
    }
  }

  let uuidCounter = 0;
  const nextUuid = () => 'spy-uuid-' + (++uuidCounter);

  // ---------------------------------------------------------------------------------------------------------------- textures
  class Texture extends EventDispatcher {
    constructor(image, mapping = C.UVMapping, wrapS = C.ClampToEdgeWrapping, wrapT = C.ClampToEdgeWrapping, magFilter = C.LinearFilter,
      minFilter = C.LinearMipmapLinearFilter, format = C.RGBAFormat, type = C.UnsignedByteType, anisotropy = 1, encoding = C.LinearEncoding) {
      super();
      this.uuid = nextUuid(); this.name = '';
      this.image = image; this.mipmaps = [];
      this.mapping = mapping; this.wrapS = wrapS; this.wrapT = wrapT; this.magFilter = magFilter; this.minFilter = minFilter;
      this.anisotropy = anisotropy; this.format = format; this.internalFormat = null; this.type = type;
      this.offset = new Vector2(0, 0); this.repeat = new Vector2(1, 1); this.center = new Vector2(0, 0); this.rotation = 0;
      this.matrixAutoUpdate = true; this.matrix = new Matrix3();
      this.generateMipmaps = true; this.premultiplyAlpha = false; this.flipY = true; this.unpackAlignment = 4;
      this.encoding = encoding; this.version = 0; this.onUpdate = null; this.userData = {};
    }
    set needsUpdate(v) { if (v === true) this.version++; }
    updateMatrix() { /* r128 composes offset/repeat/rotation into matrix; not needed by the fake */ }
    dispose() { log({ kind: 'call', cls: this.constructor.name, method: 'dispose', args: [], target: this }); this.dispatchEvent({ type: 'dispose' }); }
    clone() { return new this.constructor().copy(this); }
    copy(s) { this.image = s.image; this.wrapS = s.wrapS; this.wrapT = s.wrapT; this.magFilter = s.magFilter; this.minFilter = s.minFilter; return this; }
  }
  Texture.prototype.isTexture = true;

  class CanvasTexture extends Texture {
    constructor(canvas, mapping, wrapS, wrapT, magFilter, minFilter, format, type, anisotropy) {
      super(canvas, mapping, wrapS, wrapT, magFilter, minFilter, format, type, anisotropy);
      this.needsUpdate = true;
    }
  }
  CanvasTexture.prototype.isCanvasTexture = true;

  class DataTexture extends Texture {
    constructor(data = null, width = 1, height = 1, format, type, mapping, wrapS, wrapT, magFilter = C.NearestFilter, minFilter = C.NearestFilter, anisotropy, encoding) {
      super(null, mapping, wrapS, wrapT, magFilter, minFilter, format, type, anisotropy, encoding);
      this.image = { data: data, width: width, height: height };
      this.generateMipmaps = false; this.flipY = false; this.unpackAlignment = 1;
      this.needsUpdate = true;
    }
  }
  DataTexture.prototype.isDataTexture = true;

  // ---------------------------------------------------------------------------------------------------------------- materials
  class Material extends EventDispatcher {
    constructor() {
      super();
      this.uuid = nextUuid(); this.name = ''; this.type = 'Material';
      this.fog = true; this.blending = C.NormalBlending; this.side = C.FrontSide; this.vertexColors = false;
      this.opacity = 1; this.format = C.RGBAFormat; this.transparent = false;
      this.blendSrc = 204; this.blendDst = 205; this.blendEquation = 100; this.blendSrcAlpha = null; this.blendDstAlpha = null; this.blendEquationAlpha = null;
      this.depthFunc = C.LessEqualDepth; this.depthTest = true; this.depthWrite = true;
      this.stencilWriteMask = 0xff; this.stencilFunc = 519; this.stencilRef = 0; this.stencilFuncMask = 0xff;
      this.stencilFail = 7680; this.stencilZFail = 7680; this.stencilZPass = 7680; this.stencilWrite = false;
      this.clippingPlanes = null; this.clipIntersection = false; this.clipShadows = false; this.shadowSide = null;
      this.colorWrite = true; this.precision = null;
      this.polygonOffset = false; this.polygonOffsetFactor = 0; this.polygonOffsetUnits = 0;
      this.dithering = false; this.alphaTest = 0; this.premultipliedAlpha = false;
      this.visible = true; this.toneMapped = true; this.userData = {}; this.version = 0;
    }
    set needsUpdate(v) { if (v === true) this.version++; }
    onBeforeCompile() {}
    customProgramCacheKey() { return this.onBeforeCompile.toString(); }
    setValues(values) {
      if (values === undefined) return;
      for (const key in values) {
        const newValue = values[key];
        if (newValue === undefined) { warn("Material: '" + key + "' parameter is undefined (" + this.constructor.name + ')'); continue; }
        const currentValue = this[key];
        if (currentValue === undefined) { warn("Material: '" + key + "' is not a property of " + this.constructor.name + ' in r128'); continue; }
        if (key === 'vertexColors' && typeof newValue !== 'boolean') warn('Material.vertexColors must be a boolean in r128 (got ' + typeof newValue + ')');
        if (currentValue && currentValue.isColor) currentValue.set(newValue);
        else if (currentValue && currentValue.isVector3 && newValue && newValue.isVector3) currentValue.copy(newValue);
        else this[key] = newValue;
      }
    }
    clone() { const m = new this.constructor(); for (const k of Object.keys(this)) if (k !== 'uuid') m[k] = this[k] && this[k].isColor ? this[k].clone() : this[k]; return m; }
    dispose() { log({ kind: 'call', cls: this.constructor.name, method: 'dispose', args: [], target: this }); this.dispatchEvent({ type: 'dispose' }); }
  }
  Material.prototype.isMaterial = true;

  class MeshBasicMaterial extends Material {
    constructor(parameters) {
      super();
      this.type = 'MeshBasicMaterial';
      this.color = new Color(0xffffff);
      this.map = null; this.lightMap = null; this.lightMapIntensity = 1.0; this.aoMap = null; this.aoMapIntensity = 1.0;
      this.specularMap = null; this.alphaMap = null; this.envMap = null; this.combine = C.MultiplyOperation;
      this.reflectivity = 1; this.refractionRatio = 0.98;
      this.wireframe = false; this.wireframeLinewidth = 1; this.wireframeLinecap = 'round'; this.wireframeLinejoin = 'round';
      this.skinning = false; this.morphTargets = false;
      this.setValues(parameters);
    }
  }
  MeshBasicMaterial.prototype.isMeshBasicMaterial = true;

  class PointsMaterial extends Material {
    constructor(parameters) {
      super();
      this.type = 'PointsMaterial';
      this.color = new Color(0xffffff);
      this.map = null; this.alphaMap = null; this.size = 1; this.sizeAttenuation = true; this.morphTargets = false;
      this.setValues(parameters);
    }
  }
  PointsMaterial.prototype.isPointsMaterial = true;

  class LineBasicMaterial extends Material {
    constructor(parameters) {
      super();
      this.type = 'LineBasicMaterial';
      this.color = new Color(0xffffff);
      this.linewidth = 1; this.linecap = 'round'; this.linejoin = 'round'; this.morphTargets = false;
      this.setValues(parameters);
    }
  }
  LineBasicMaterial.prototype.isLineBasicMaterial = true;

  // ---------------------------------------------------------------------------------------------------------------- buffers
  class BufferAttribute {
    constructor(array, itemSize, normalized) {
      if (Array.isArray(array)) throw new TypeError('THREE.BufferAttribute: array should be a Typed Array.');
      this.name = '';
      this.array = array; this.itemSize = itemSize;
      this.count = array !== undefined ? array.length / itemSize : 0;
      this.normalized = normalized === true;
      this.usage = C.StaticDrawUsage;
      this.updateRange = { offset: 0, count: -1 };
      this.version = 0;
    }
    set needsUpdate(v) { if (v === true) this.version++; }
    setUsage(value) { this.usage = value; return this; }
    getX(i) { return this.array[i * this.itemSize]; }
    getY(i) { return this.array[i * this.itemSize + 1]; }
    getZ(i) { return this.array[i * this.itemSize + 2]; }
    setX(i, x) { this.array[i * this.itemSize] = x; return this; }
    setXYZ(i, x, y, z) { i *= this.itemSize; this.array[i] = x; this.array[i + 1] = y; this.array[i + 2] = z; return this; }
    set(value, offset = 0) { this.array.set(value, offset); return this; }
    clone() { return new this.constructor(this.array, this.itemSize).copy(this); }
    copy(s) { this.array = new s.array.constructor(s.array); this.itemSize = s.itemSize; this.count = s.count; this.normalized = s.normalized; this.usage = s.usage; return this; }
  }
  BufferAttribute.prototype.isBufferAttribute = true;
  const typedAttr = (name, TA) => ({ [name]: class extends BufferAttribute { constructor(array, itemSize, normalized) { super(new TA(array), itemSize, normalized); } } })[name];
  const Int8BufferAttribute = typedAttr('Int8BufferAttribute', Int8Array);
  const Uint8BufferAttribute = typedAttr('Uint8BufferAttribute', Uint8Array);
  const Uint8ClampedBufferAttribute = typedAttr('Uint8ClampedBufferAttribute', Uint8ClampedArray);
  const Int16BufferAttribute = typedAttr('Int16BufferAttribute', Int16Array);
  const Uint16BufferAttribute = typedAttr('Uint16BufferAttribute', Uint16Array);
  const Int32BufferAttribute = typedAttr('Int32BufferAttribute', Int32Array);
  const Uint32BufferAttribute = typedAttr('Uint32BufferAttribute', Uint32Array);
  const Float32BufferAttribute = typedAttr('Float32BufferAttribute', Float32Array);
  const Float64BufferAttribute = typedAttr('Float64BufferAttribute', Float64Array);

  const arrayMax = (a) => { let m = -Infinity; for (let i = 0; i < a.length; i++) if (a[i] > m) m = a[i]; return m; };

  class BufferGeometry extends EventDispatcher {
    constructor() {
      super();
      this.uuid = nextUuid(); this.name = ''; this.type = 'BufferGeometry';
      this.index = null; this.attributes = {}; this.morphAttributes = {}; this.morphTargetsRelative = false;
      this.groups = []; this.boundingBox = null; this.boundingSphere = null; this.drawRange = { start: 0, count: Infinity }; this.userData = {};
    }
    getIndex() { return this.index; }
    setIndex(index) {
      log({ kind: 'call', cls: 'BufferGeometry', method: 'setIndex', args: [index], target: this });
      if (Array.isArray(index)) this.index = new (arrayMax(index) > 65535 ? Uint32BufferAttribute : Uint16BufferAttribute)(index, 1);
      else this.index = index;
      return this;
    }
    getAttribute(name) { return this.attributes[name]; }
    setAttribute(name, attribute) {
      log({ kind: 'call', cls: 'BufferGeometry', method: 'setAttribute', args: [name, attribute], target: this });
      if (!(attribute && (attribute.isBufferAttribute || attribute.isInterleavedBufferAttribute))) {
        throw new Error('spy-three: BufferGeometry.setAttribute(name, attribute) needs a BufferAttribute in r128 (the (name, array, itemSize) form is deprecated)');
      }
      this.attributes[name] = attribute; return this;
    }
    hasAttribute(name) { return this.attributes[name] !== undefined; }
    deleteAttribute(name) { delete this.attributes[name]; return this; }
    addGroup(start, count, materialIndex = 0) { this.groups.push({ start, count, materialIndex }); }
    clearGroups() { this.groups = []; }
    setDrawRange(start, count) { this.drawRange.start = start; this.drawRange.count = count; }
    setFromPoints(points) {
      const position = [];
      for (const p of points) position.push(p.x, p.y, p.z || 0);
      this.setAttribute('position', new Float32BufferAttribute(position, 3)); return this;
    }
    translate(x, y, z) { const p = this.attributes.position; for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + x, p.getY(i) + y, p.getZ(i) + z); p.needsUpdate = true; return this; }
    computeBoundingBox() {
      log({ kind: 'call', cls: 'BufferGeometry', method: 'computeBoundingBox', args: [], target: this });
      if (this.boundingBox === null) this.boundingBox = new Box3();
      const position = this.attributes.position;
      if (position) this.boundingBox.setFromBufferAttribute(position);
      else this.boundingBox.makeEmpty();
    }
    computeBoundingSphere() {
      log({ kind: 'call', cls: 'BufferGeometry', method: 'computeBoundingSphere', args: [], target: this });
      if (this.boundingSphere === null) this.boundingSphere = new Sphere();
      const position = this.attributes.position;
      if (position) {
        const box = new Box3().setFromBufferAttribute(position), center = this.boundingSphere.center;
        box.getCenter(center);
        let maxRadiusSq = 0;
        for (let i = 0; i < position.count; i++) {
          const dx = position.getX(i) - center.x, dy = position.getY(i) - center.y, dz = position.getZ(i) - center.z;
          maxRadiusSq = Math.max(maxRadiusSq, dx * dx + dy * dy + dz * dz);
        }
        this.boundingSphere.radius = Math.sqrt(maxRadiusSq);
      }
    }
    dispose() { log({ kind: 'call', cls: this.constructor.name, method: 'dispose', args: [], target: this }); this.dispatchEvent({ type: 'dispose' }); }
  }
  BufferGeometry.prototype.isBufferGeometry = true;

  // ---------------------------------------------------------------------------------------------------------------- scene graph
  class Object3D extends EventDispatcher {
    constructor() {
      super();
      this.uuid = nextUuid(); this.name = ''; this.type = 'Object3D';
      this.parent = null; this.children = [];
      this.up = new Vector3(0, 1, 0);
      this.position = new Vector3(); this.rotation = new Euler(); this.quaternion = new Quaternion(); this.scale = new Vector3(1, 1, 1);
      this.matrix = new Matrix4(); this.matrixWorld = new Matrix4();
      this.matrixAutoUpdate = true; this.matrixWorldNeedsUpdate = false;
      this.layers = { mask: 1, set() {}, enable() {}, disable() {}, test(l) { return (this.mask & l.mask) !== 0; } };
      this.visible = true; this.castShadow = false; this.receiveShadow = false; this.frustumCulled = true; this.renderOrder = 0;
      this.userData = {};
      this.modelViewMatrix = new Matrix4(); this.normalMatrix = new Matrix3();
    }
    onBeforeRender() {}
    onAfterRender() {}
    add(object) {
      if (arguments.length > 1) { for (let i = 0; i < arguments.length; i++) this.add(arguments[i]); return this; }
      log({ kind: 'call', cls: this.constructor.name, method: 'add', args: [object], target: this });
      if (object === this) throw new Error("THREE.Object3D.add: object can't be added as a child of itself.");
      if (object && object.isObject3D) {
        if (object.parent !== null) object.parent.remove(object);
        object.parent = this; this.children.push(object);
      } else {
        throw new Error('spy-three (r128 only console.errors): THREE.Object3D.add: object not an instance of THREE.Object3D.');
      }
      return this;
    }
    remove(object) {
      if (arguments.length > 1) { for (let i = 0; i < arguments.length; i++) this.remove(arguments[i]); return this; }
      log({ kind: 'call', cls: this.constructor.name, method: 'remove', args: [object], target: this });
      const index = this.children.indexOf(object);
      if (index !== -1) { object.parent = null; this.children.splice(index, 1); }
      return this;
    }
    clear() { for (let i = 0; i < this.children.length; i++) this.children[i].parent = null; this.children.length = 0; return this; }
    lookAt(x, y, z) { log({ kind: 'call', cls: this.constructor.name, method: 'lookAt', args: [x, y, z], target: this }); }
    getObjectByName(name) {
      if (this.name === name) return this;
      for (const c of this.children) { const o = c.getObjectByName(name); if (o !== undefined) return o; }
      return undefined;
    }
    traverse(cb) { cb(this); for (let i = 0; i < this.children.length; i++) this.children[i].traverse(cb); }
    updateMatrix() {
      log({ kind: 'call', cls: this.constructor.name, method: 'updateMatrix', args: [], target: this });
      this.matrix.compose(this.position, this.quaternion, this.scale);
      this.matrixWorldNeedsUpdate = true;
    }
    updateMatrixWorld(force) {
      if (this.matrixAutoUpdate) this.updateMatrix();
      if (this.matrixWorldNeedsUpdate || force) {
        if (this.parent === null) this.matrixWorld.copy(this.matrix);
        else this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
        this.matrixWorldNeedsUpdate = false; force = true;
      }
      for (let i = 0; i < this.children.length; i++) this.children[i].updateMatrixWorld(force);
    }
    updateWorldMatrix(updateParents, updateChildren) {
      if (updateParents === true && this.parent !== null) this.parent.updateWorldMatrix(true, false);
      if (this.matrixAutoUpdate) this.updateMatrix();
      if (this.parent === null) this.matrixWorld.copy(this.matrix); else this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
      if (updateChildren === true) for (const c of this.children) c.updateWorldMatrix(false, true);
    }
    getWorldPosition(target) { this.updateWorldMatrix(true, false); return target.setFromMatrixPosition(this.matrixWorld); }
    getWorldQuaternion(target) { this.updateWorldMatrix(true, false); this.matrixWorld.decompose(new Vector3(), target, new Vector3()); return target; }
  }
  Object3D.prototype.isObject3D = true;

  class Group extends Object3D { constructor() { super(); this.type = 'Group'; } }
  Group.prototype.isGroup = true;

  class Scene extends Object3D {
    constructor() { super(); this.type = 'Scene'; this.background = null; this.environment = null; this.fog = null; this.overrideMaterial = null; this.autoUpdate = true; }
  }
  Scene.prototype.isScene = true;

  class Camera extends Object3D {
    constructor() { super(); this.type = 'Camera'; this.matrixWorldInverse = new Matrix4(); this.projectionMatrix = new Matrix4(); this.projectionMatrixInverse = new Matrix4(); }
  }
  Camera.prototype.isCamera = true;
  class PerspectiveCamera extends Camera {
    constructor(fov = 50, aspect = 1, near = 0.1, far = 2000) {
      super();
      this.type = 'PerspectiveCamera'; this.fov = fov; this.zoom = 1; this.near = near; this.far = far; this.focus = 10; this.aspect = aspect;
      this.view = null; this.filmGauge = 35; this.filmOffset = 0;
    }
    updateProjectionMatrix() {}
  }
  PerspectiveCamera.prototype.isPerspectiveCamera = true;

  class Fog { constructor(color, near = 1, far = 1000) { this.name = ''; this.color = new Color(color); this.near = near; this.far = far; } }
  Fog.prototype.isFog = true;
  class FogExp2 { constructor(color, density = 0.00025) { this.name = ''; this.color = new Color(color); this.density = density; } }
  FogExp2.prototype.isFogExp2 = true;

  class Mesh extends Object3D {
    constructor(geometry = new BufferGeometry(), material = new MeshBasicMaterial()) {
      super();
      this.type = 'Mesh'; this.geometry = geometry; this.material = material;
    }
    raycast() {}
    updateMorphTargets() {}
  }
  Mesh.prototype.isMesh = true;

  class InstancedMesh extends Mesh {
    constructor(geometry, material, count) {
      super(geometry, material);
      this.instanceMatrix = new BufferAttribute(new Float32Array(count * 16), 16);
      this.instanceColor = null;
      this.count = count;
      this.frustumCulled = false;
    }
    setMatrixAt(index, matrix) { log({ kind: 'call', cls: 'InstancedMesh', method: 'setMatrixAt', args: [index, matrix], target: this }); const a = this.instanceMatrix.array; for (let i = 0; i < 16; i++) a[index * 16 + i] = matrix.elements[i]; }
    getMatrixAt(index, matrix) { const a = this.instanceMatrix.array; for (let i = 0; i < 16; i++) matrix.elements[i] = a[index * 16 + i]; }
    setColorAt(index, color) {
      if (this.instanceColor === null) this.instanceColor = new BufferAttribute(new Float32Array(this.instanceMatrix.count * 3), 3);
      const a = this.instanceColor.array; a[index * 3] = color.r; a[index * 3 + 1] = color.g; a[index * 3 + 2] = color.b;
    }
    updateMorphTargets() {}
    dispose() { log({ kind: 'call', cls: 'InstancedMesh', method: 'dispose', args: [], target: this }); this.dispatchEvent({ type: 'dispose' }); }
  }
  InstancedMesh.prototype.isInstancedMesh = true;

  class Points extends Object3D {
    constructor(geometry = new BufferGeometry(), material = new PointsMaterial()) { super(); this.type = 'Points'; this.geometry = geometry; this.material = material; }
    raycast() {}
    updateMorphTargets() {}
  }
  Points.prototype.isPoints = true;

  class LineSegments extends Object3D {
    constructor(geometry = new BufferGeometry(), material = new LineBasicMaterial()) { super(); this.type = 'LineSegments'; this.geometry = geometry; this.material = material; }
    computeLineDistances() { return this; }
    raycast() {}
    updateMorphTargets() {}
  }
  LineSegments.prototype.isLine = true;
  LineSegments.prototype.isLineSegments = true;

  // ---------------------------------------------------------------------------------------------------------------- geometries
  class PlaneGeometry extends BufferGeometry {
    constructor(width = 1, height = 1, widthSegments = 1, heightSegments = 1) {
      super();
      this.type = 'PlaneGeometry';
      this.parameters = { width, height, widthSegments, heightSegments };
      const wh = width / 2, hh = height / 2;
      const gridX = Math.floor(widthSegments), gridY = Math.floor(heightSegments), gridX1 = gridX + 1, gridY1 = gridY + 1;
      const sw = width / gridX, sh = height / gridY;
      const indices = [], vertices = [], normals = [], uvs = [];
      for (let iy = 0; iy < gridY1; iy++) {
        const y = iy * sh - hh;
        for (let ix = 0; ix < gridX1; ix++) {
          const x = ix * sw - wh;
          vertices.push(x, -y, 0); normals.push(0, 0, 1); uvs.push(ix / gridX, 1 - (iy / gridY));
        }
      }
      for (let iy = 0; iy < gridY; iy++) for (let ix = 0; ix < gridX; ix++) {
        const a = ix + gridX1 * iy, b = ix + gridX1 * (iy + 1), c = (ix + 1) + gridX1 * (iy + 1), d = (ix + 1) + gridX1 * iy;
        indices.push(a, b, d); indices.push(b, c, d);
      }
      this.setIndex(indices);
      this.setAttribute('position', new Float32BufferAttribute(vertices, 3));
      this.setAttribute('normal', new Float32BufferAttribute(normals, 3));
      this.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
    }
  }
  class BoxGeometry extends BufferGeometry {
    constructor(width = 1, height = 1, depth = 1, widthSegments = 1, heightSegments = 1, depthSegments = 1) {
      super();
      this.type = 'BoxGeometry';
      this.parameters = { width, height, depth, widthSegments, heightSegments, depthSegments };
      widthSegments = Math.floor(widthSegments); heightSegments = Math.floor(heightSegments); depthSegments = Math.floor(depthSegments);
      const indices = [], vertices = [], normals = [], uvs = [];
      let numberOfVertices = 0;
      const buildPlane = (u, v, w, udir, vdir, width, height, depth, gridX, gridY) => {
        const sw = width / gridX, sh = height / gridY, wh = width / 2, hh = height / 2, dh = depth / 2;
        const gridX1 = gridX + 1, gridY1 = gridY + 1;
        let vertexCounter = 0;
        const vector = new Vector3();
        for (let iy = 0; iy < gridY1; iy++) {
          const y = iy * sh - hh;
          for (let ix = 0; ix < gridX1; ix++) {
            const x = ix * sw - wh;
            vector[u] = x * udir; vector[v] = y * vdir; vector[w] = dh;
            vertices.push(vector.x, vector.y, vector.z);
            vector[u] = 0; vector[v] = 0; vector[w] = depth > 0 ? 1 : -1;
            normals.push(vector.x, vector.y, vector.z);
            uvs.push(ix / gridX, 1 - (iy / gridY));
            vertexCounter += 1;
          }
        }
        for (let iy = 0; iy < gridY; iy++) for (let ix = 0; ix < gridX; ix++) {
          const a = numberOfVertices + ix + gridX1 * iy, b = numberOfVertices + ix + gridX1 * (iy + 1);
          const c = numberOfVertices + (ix + 1) + gridX1 * (iy + 1), d = numberOfVertices + (ix + 1) + gridX1 * iy;
          indices.push(a, b, d); indices.push(b, c, d);
        }
        numberOfVertices += vertexCounter;
      };
      buildPlane('z', 'y', 'x', -1, -1, depth, height, width, depthSegments, heightSegments);
      buildPlane('z', 'y', 'x', 1, -1, depth, height, -width, depthSegments, heightSegments);
      buildPlane('x', 'z', 'y', 1, 1, width, depth, height, widthSegments, depthSegments);
      buildPlane('x', 'z', 'y', 1, -1, width, depth, -height, widthSegments, depthSegments);
      buildPlane('x', 'y', 'z', 1, -1, width, height, depth, widthSegments, heightSegments);
      buildPlane('x', 'y', 'z', -1, -1, width, height, -depth, widthSegments, heightSegments);
      this.setIndex(indices);
      this.setAttribute('position', new Float32BufferAttribute(vertices, 3));
      this.setAttribute('normal', new Float32BufferAttribute(normals, 3));
      this.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
    }
  }
  class EdgesGeometry extends BufferGeometry {
    constructor(geometry, thresholdAngle = 1) {
      super();
      this.type = 'EdgesGeometry';
      this.parameters = { thresholdAngle };
      const thresholdDot = Math.cos((Math.PI / 180) * thresholdAngle);
      const pos = geometry.attributes.position, idx = geometry.index;
      const nTri = (idx ? idx.count : pos.count) / 3;
      const vtx = (t, k) => { const i = idx ? idx.array[t * 3 + k] : t * 3 + k; return [pos.getX(i), pos.getY(i), pos.getZ(i)]; };
      const key = (v) => v.map((n) => Math.round(n * 10000)).join(',');
      const edges = new Map();
      for (let t = 0; t < nTri; t++) {
        const v = [vtx(t, 0), vtx(t, 1), vtx(t, 2)];
        const e1 = v[1].map((n, i) => n - v[0][i]), e2 = v[2].map((n, i) => n - v[0][i]);
        const nrm = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        const l = Math.hypot(nrm[0], nrm[1], nrm[2]) || 1; nrm[0] /= l; nrm[1] /= l; nrm[2] /= l;
        for (let k = 0; k < 3; k++) {
          const a = v[k], b = v[(k + 1) % 3], ka = key(a), kb = key(b);
          const ek = ka < kb ? ka + '|' + kb : kb + '|' + ka;
          const e = edges.get(ek);
          if (!e) edges.set(ek, { a, b, n: [nrm], tris: 1 });
          else { e.n.push(nrm); e.tris++; }
        }
      }
      const out = [];
      edges.forEach((e) => {
        if (e.tris === 1 || (e.n[0][0] * e.n[1][0] + e.n[0][1] * e.n[1][1] + e.n[0][2] * e.n[1][2]) <= thresholdDot) out.push(e.a[0], e.a[1], e.a[2], e.b[0], e.b[1], e.b[2]);
      });
      this.setAttribute('position', new Float32BufferAttribute(out, 3));
    }
  }

  // ---------------------------------------------------------------------------------------------------------------- namespace
  const classes = {
    Vector2, Vector3, Quaternion, Euler, Matrix3, Matrix4, Color, Box3, Sphere, EventDispatcher,
    Texture, CanvasTexture, DataTexture,
    Material, MeshBasicMaterial, PointsMaterial, LineBasicMaterial,
    BufferAttribute, Int8BufferAttribute, Uint8BufferAttribute, Uint8ClampedBufferAttribute, Int16BufferAttribute, Uint16BufferAttribute,
    Int32BufferAttribute, Uint32BufferAttribute, Float32BufferAttribute, Float64BufferAttribute,
    BufferGeometry, Object3D, Group, Scene, Camera, PerspectiveCamera, Fog, FogExp2, Mesh, InstancedMesh, Points, LineSegments,
    PlaneGeometry, BoxGeometry, EdgesGeometry,
    PlaneBufferGeometry: PlaneGeometry, BoxBufferGeometry: BoxGeometry, // r128 still ships the *BufferGeometry aliases
  };
  // Aliases keep the same class object; name them for logs by export name
  const NOT_RECORDED_NEW = new Set(['EventDispatcher']);

  function wrapInstance(inst, cls) {
    return new Proxy(inst, {
      set(target, prop, value) {
        if (typeof prop === 'string' && !(prop in target)) {
          const msg = 'assigning ' + cls + '.' + prop + ' - r128 ' + cls + ' instances have no such property (typo or newer-three API?)';
          warnings.push(msg);
          if (strict) throw new Error('spy-three: ' + msg);
        }
        log({ kind: 'set', cls, prop: String(prop), value, target });
        target[prop] = value;
        return true;
      },
    });
  }

  const exported = {};
  for (const name of Object.keys(classes)) {
    const Cls = classes[name];
    R128_IMPLEMENTED.push(name);
    if (NOT_RECORDED_NEW.has(name)) { exported[name] = Cls; continue; }
    const P = new Proxy(Cls, {
      construct(t, args, nt) {
        const inst = Reflect.construct(t, args, nt === P ? t : nt);
        log({ kind: 'new', cls: name, args, target: inst });
        return wrapInstance(inst, name);
      },
    });
    exported[name] = P;
  }
  for (const k of Object.keys(C)) { exported[k] = C[k]; R128_IMPLEMENTED.push(k); }

  const helpers = {
    calls, warnings, __used: used,
    callsOf(kind, cls, method) { return calls.filter((c) => c.kind === kind && (cls === undefined || c.cls === cls) && (method === undefined || c.method === method)); },
    count(kind, cls, method) { return helpers.callsOf(kind, cls, method).length; },
    reset() { calls.length = 0; warnings.length = 0; used.clear(); },
    __implemented: R128_IMPLEMENTED,
  };
  const known = new Set(R128_OTHER_EXPORTS);
  const PASS = new Set(['then', 'toJSON', 'default', 'constructor', 'prototype', 'nodeType', 'tagName', 'asymmetricMatch', 'inspect', '$$typeof', 'length', 'name', 'toString', 'valueOf']);

  return new Proxy({}, {
    get(_t, prop) {
      if (typeof prop === 'symbol') return undefined;
      if (Object.prototype.hasOwnProperty.call(exported, prop)) { used.add(prop); log({ kind: 'access', name: prop }); return exported[prop]; }
      if (Object.prototype.hasOwnProperty.call(helpers, prop)) return helpers[prop];
      if (PASS.has(prop)) return undefined;
      if (strict) {
        if (known.has(prop)) throw new Error('spy-three: THREE.' + prop + ' exists in r128 but is not implemented by test/spy-three.mjs (extend the spy)');
        throw new Error('spy-three: THREE.' + prop + ' does not exist in three r128');
      }
      return undefined;
    },
    has(_t, prop) { return Object.prototype.hasOwnProperty.call(exported, prop) || Object.prototype.hasOwnProperty.call(helpers, prop); },
    set(_t, prop, value) { helpers[prop] = value; return true; },
    ownKeys() { return Object.keys(exported); },
    getOwnPropertyDescriptor(_t, prop) { return Object.prototype.hasOwnProperty.call(exported, prop) ? { enumerable: true, configurable: true, value: exported[prop] } : undefined; },
  });
}

export default makeSpyTHREE;
