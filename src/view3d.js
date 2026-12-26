// IBRA ZOMBIE - isometric 3D view (Three.js): sun shadows by time of day, street lamps at night.
// World units: 1 unit = 1 tile (16 game px). X = east, Z = south, Y = up.
const View3D = (() => {
  let YAW = 0.62; const PITCH = 0.9, W = World.W, H = World.H, I = World.I, T = World.tiles;
  let MOB = false, DPR_MAX = 2, DPR_MIN = 1, ENV = null, envK = '', fill, ring, fog, lastNow = 0, emaMs = 16, dprT = 0, dprHold = 0;
  let renderer, scene, cam, sun, hemi, flash, mallL, homeL, wreckG, beam, bridgeG, pads = [], view = 11, rnd, t = 0; const xcars = new Map();
  const tgt = new THREE.Vector3(), lampLights = [], lamps = [], bld = [], gates = {}, picks = [], figs = new Map(), vehs = [];
  const rr = (a, b) => a + rnd() * (b - a);
  const mats = {}; const M = (color, o) => { const k = color + (o ? JSON.stringify(o) : ''); return mats[k] || (mats[k] = new THREE.MeshStandardMaterial(Object.assign({ color, roughness: .92, metalness: 0 }, o))); };
  function box(w, h, d, mat, x, y, z, parent, noCast) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = !noCast; m.receiveShadow = true; (parent || scene).add(m); return m; }
  function cyl(r1, r2, h, seg, mat, x, y, z, parent) { const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; (parent || scene).add(m); return m; }

  // ------------------------------------------------------------ textures
  let NZ;
  function noiseCanvas(n, a) { const c = Art.mk(n, n), g = c.getContext('2d'), id = g.createImageData(n, n); for (let i = 0; i < n * n; i++) { const v = 128 + (rnd() - .5) * a * 255; id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255; } g.putImageData(id, 0, 0); return c; }
  function blotches(g, w, h, n, cols, rmin, rmax, alpha) { for (let i = 0; i < n; i++) { const x = rnd() * w, y = rnd() * h, r = rr(rmin, rmax), gr = g.createRadialGradient(x, y, 0, x, y, r), c = cols[(rnd() * cols.length) | 0]; gr.addColorStop(0, c.replace('A', alpha * rr(.4, 1))); gr.addColorStop(1, c.replace('A', 0)); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); } }
  // PBR: tangent-space normal map derived from the albedo canvas (Sobel on luminance, toroidal wrap) - see game-textures
  const NRM = new WeakMap();
  function normalFrom(c, k) {
    const w = c.width, h = c.height, src = c.getContext('2d').getImageData(0, 0, w, h).data, L = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) L[i] = (src[i * 4] * .3 + src[i * 4 + 1] * .59 + src[i * 4 + 2] * .11) / 255;
    const o = Art.mk(w, h), g = o.getContext('2d'), id = g.createImageData(w, h), d = id.data, at = (x, y) => L[((y + h) % h) * w + ((x + w) % w)];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const gx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
      const gy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
      let nx = -gx * k, ny = gy * k, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      const i = (y * w + x) * 4; d[i] = (nx * .5 + .5) * 255; d[i + 1] = (ny * .5 + .5) * 255; d[i + 2] = (nz * .5 + .5) * 255; d[i + 3] = 255;
    }
    g.putImageData(id, 0, 0); const t = new THREE.CanvasTexture(o); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
  }
  const LITE = () => MOB || !!window.__lite;
  function PBR(tx, rough, o) { let n = NRM.get(tx.image); if (n === undefined) { n = !LITE() && tx.wrapS === THREE.RepeatWrapping && tx.image.width <= 512 ? normalFrom(tx.image, 2.2) : null; NRM.set(tx.image, n); }
    return new THREE.MeshStandardMaterial(Object.assign({ map: tx, roughness: rough, normalMap: n || null, normalScale: new THREE.Vector2(.5, .5) }, o)); }
  // ground detail: a small seamless normal tile repeated 2x per world tile (sampled at vUv * uDetail), plus per-tile roughness
  function groundMat(map) {
    const n = 256, c = Art.mk(n, n), g = c.getContext('2d'); g.drawImage(NZ, 0, 0); g.globalAlpha = .55;
    for (let i = 0; i < 40; i++) { const x = rnd() * n, y = rnd() * n, r = rr(4, 22), gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, rnd() < .5 ? '#000' : '#fff'); gr.addColorStop(1, 'rgba(128,128,128,0)'); g.fillStyle = gr; for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) g.fillRect(x - r + ox, y - r + oy, r * 2, r * 2); }
    g.globalAlpha = .8; g.strokeStyle = '#222'; for (let i = 0; i < 6; i++) { g.beginPath(); let px = rnd() * n, py = rnd() * n; g.moveTo(px, py); for (let k = 0; k < 6; k++) { px += rr(-18, 18); py += rr(-18, 18); g.lineTo(px, py); } g.stroke(); }
    const nm = normalFrom(c, 3), rc = Art.mk(W, H), rg = rc.getContext('2d'), ri = rg.createImageData(W, H);
    const RO = { 1: 205, 11: 205, 6: 200, 2: 228, 3: 232, 9: 215, 5: 45, 7: 215 };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = RO[T[I(x, y)]] || 250, i = (y * W + x) * 4; ri.data[i] = ri.data[i + 1] = ri.data[i + 2] = v; ri.data[i + 3] = 255; }
    rg.putImageData(ri, 0, 0); const rt = new THREE.CanvasTexture(rc);
    // displacement: low dunes and drifts on empty sand lots only (blurred mask so roads/kerbs stay flat)
    const dc = Art.mk(W * 2, H * 2), dg = dc.getContext('2d'), di = dg.createImageData(W * 2, H * 2);
    for (let y = 0; y < H * 2; y++) for (let x = 0; x < W * 2; x++) { const tt = T[I(x >> 1, y >> 1)], sand = tt === 0 || tt === 10, i = (y * W * 2 + x) * 4;
      const n = sand ? (.5 + .5 * Math.sin(x * .21 + Math.sin(y * .13) * 2.1) * Math.cos(y * .17 + x * .05)) * (.55 + .45 * Math.sin(x * .047 + y * .061)) : 0; di.data[i] = di.data[i + 1] = di.data[i + 2] = n * 255; di.data[i + 3] = 255; }
    dg.putImageData(di, 0, 0); const dc2 = Art.mk(W * 2, H * 2), dg2 = dc2.getContext('2d'); dg2.filter = 'blur(3px)'; dg2.drawImage(dc, 0, 0); const dt2 = new THREE.CanvasTexture(dc2);
    const m = new THREE.MeshStandardMaterial({ map, roughness: 1, roughnessMap: rt, normalMap: LITE() ? null : nm, normalScale: new THREE.Vector2(.35, .35), color: '#cfc7b6', displacementMap: dt2, displacementScale: LITE() ? 0 : .24, displacementBias: -.05 });
    const uD = { value: new THREE.Vector2(W * 2, H * 2) }, uWH = { value: new THREE.Vector2(W, H) };
    m.onBeforeCompile = sh => { sh.uniforms.uDetail = uD; sh.uniforms.uWH = uWH; sh.uniforms.uWet = WET;
      sh.fragmentShader = 'uniform vec2 uDetail; uniform vec2 uWH; uniform float uWet;\n' + VFX.NOISE + '\n' + sh.fragmentShader.replace('texture2D( normalMap, vUv )', 'texture2D( normalMap, vUv * uDetail )')
        // procedural noise: large dirt/sun-bleach patches + fine grit, breaks up tile repetition
        .replace('#include <map_fragment>', '#include <map_fragment>\n  vec2 gp = vUv * uWH; float gn = fbm(gp * 0.09); float gn2 = fbm(gp * 0.55 + 31.0); diffuseColor.rgb *= mix(0.8, 1.14, gn) * mix(0.93, 1.05, gn2); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.06, 0.98, 0.9), smoothstep(0.55, 0.75, gn));')
        // roughness: puddles on asphalt (low roughness + darker, reflect the sky/env)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  float road = 1.0 - smoothstep(0.82, 0.86, roughnessFactor); float wet = smoothstep(0.53, 0.6, fbm(gp * 0.16 + 7.3)) * road * uWet; roughnessFactor = mix(roughnessFactor, 0.06, wet); diffuseColor.rgb *= 1.0 - 0.55 * wet;'); };
    m.customProgramCacheKey = () => 'izground'; return m;
  }
  // characters: fresnel rim (keeps heroes and zombies readable against the ground, day and night) + per-actor hit flash
  const RIM = { value: new THREE.Color('#ffe2b8') }, RIMK = { value: .25 }, WET = { value: .8 }, SUNV = { value: new THREE.Vector3(0, 1, 0) }, SSSC = { value: new THREE.Color(0, 0, 0) };
  function charMat(base) {
    const m = base.clone(), fl = { value: 0 }; m.userData.flash = fl;
    m.onBeforeCompile = sh => { sh.uniforms.uRim = RIM; sh.uniforms.uRimK = RIMK; sh.uniforms.uFlash = fl;
      sh.uniforms.uSunV = SUNV; sh.uniforms.uSss = SSSC;
      sh.fragmentShader = 'uniform vec3 uRim; uniform float uRimK; uniform float uFlash; uniform vec3 uSunV; uniform vec3 uSss;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  { vec3 vd = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition); float fr = pow(clamp(1.0 - abs(dot(normal, vd)), 0.0, 1.0), 2.5); totalEmissiveRadiance += uRim * fr * uRimK + vec3(1.0, 0.92, 0.85) * uFlash * 0.4;\n    float ndl = dot(normal, uSunV); float wrap = max(0.0, (ndl + 0.5) / 1.5) - max(0.0, ndl); float back = pow(clamp(dot(vd, -uSunV), 0.0, 1.0), 3.0) * fr; totalEmissiveRadiance += diffuseColor.rgb * uSss * (wrap * 0.55 + back * 1.2) * vec3(1.0, 0.45, 0.35); }'); };
    m.customProgramCacheKey = () => 'izchar'; return m;
  }
  function asTex(c, rep) { const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 8; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }
  function groundTex() {
    const S = 24, c = Art.mk(W * S, H * S), g = c.getContext('2d');
    const col = { 0: '#a8946c', 8: '#7d8455', 1: '#3d3e42', 2: '#8f8a80', 3: '#b8aa90', 12: '#8a7a60', 13: '#8a7a60', 9: '#9aa1a6', 5: '#3f6f73', 6: '#5d5e62', 7: '#77766f', 10: '#a8946c', 11: '#3d3e42', 4: '#8a7b60' };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { g.fillStyle = col[T[I(x, y)]] || '#a8946c'; g.fillRect(x * S, y * S, S, S); }
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const tt = T[I(x, y)];
      if (tt === 2) { g.fillStyle = 'rgba(0,0,0,.14)'; g.fillRect(x * S, y * S, S, 1); g.fillRect(x * S, y * S, 1, S); g.fillRect(x * S + S / 2, y * S, 1, S); g.fillRect(x * S, y * S + S / 2, S, 1);
        g.fillStyle = 'rgba(235,230,215,.5)'; if (T[I(x, y + 1)] === 1) g.fillRect(x * S, y * S + S - 3, S, 3); if (T[I(x, y - 1)] === 1) g.fillRect(x * S, y * S, S, 3); if (T[I(x + 1, y)] === 1) g.fillRect(x * S + S - 3, y * S, 3, S); if (T[I(x - 1, y)] === 1) g.fillRect(x * S, y * S, 3, S); }
      if (tt === 3 || tt === 9) { g.fillStyle = 'rgba(0,0,0,.1)'; g.fillRect(x * S, y * S, S, 1); g.fillRect(x * S, y * S, 1, S); g.fillRect(x * S + S / 2, y * S, 1, S); g.fillRect(x * S, y * S + S / 2, S, 1); }
      if ((tt === 1 || tt === 6 || tt === 11) && y === 56 && x % 2 === 0) { g.fillStyle = 'rgba(225,220,200,.8)'; g.fillRect(x * S + 4, y * S - 2, S + 6, 3); }
      if (tt === 1 && (y === 54 || y === 57)) { g.fillStyle = 'rgba(225,220,200,.45)'; g.fillRect(x * S, y * S + (y === 54 ? 5 : S - 7), S, 2); }
      if (tt === 1 && (y === 21 || y === 91) && x % 3 === 0) { g.fillStyle = 'rgba(210,205,190,.5)'; g.fillRect(x * S + 4, y * S - 1, S, 2); } }
    blotches(g, c.width, c.height, 5200, ['rgba(40,34,26,A)', 'rgba(70,60,44,A)', 'rgba(200,185,150,A)', 'rgba(25,25,28,A)'], 14, 80, .22);
    blotches(g, c.width, c.height, 900, ['rgba(160,140,100,A)'], 60, 200, .16);
    g.globalCompositeOperation = 'overlay'; g.globalAlpha = .5; g.fillStyle = g.createPattern(NZ, 'repeat'); g.fillRect(0, 0, c.width, c.height); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    for (let i = 0; i < 2600; i++) { const x = (rnd() * W) | 0, y = (rnd() * H) | 0; if (T[I(x, y)] !== 1) continue; g.strokeStyle = 'rgba(15,15,18,' + rr(.25, .6) + ')'; g.lineWidth = 1; g.beginPath(); let px = x * S + rnd() * S, py = y * S + rnd() * S; g.moveTo(px, py); for (let k = 0; k < 5; k++) { px += rr(-9, 9); py += rr(-9, 9); g.lineTo(px, py); } g.stroke(); }
    return asTex(c);
  }
  const WALLC = [['#c2a56c', '#a8884f'], ['#cfc3a6', '#b3a585'], ['#a9a69c', '#8c897f'], ['#9a7450', '#7b5a3c'], ['#7f99a6', '#5f7c8c'], ['#75805a', '#5a6644'], ['#8d9197', '#6c7076'], ['#c49c84', '#a47c66']];
  function wallTex(st, kind) {
    const c = Art.mk(256, 256), g = c.getContext('2d'), [b, d] = WALLC[st] || WALLC[0]; g.fillStyle = b; g.fillRect(0, 0, 256, 256);
    if (st === 0 || st === 3) { g.fillStyle = 'rgba(0,0,0,.11)'; for (let y = 0; y < 256; y += 10) { g.fillRect(0, y, 256, 1); for (let x = (y / 10 % 2) * 12; x < 256; x += 24) g.fillRect(x, y, 1, 10); } }
    blotches(g, 256, 256, 26, ['rgba(40,30,20,A)', 'rgba(255,245,220,A)'], 20, 90, .2);
    const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, 'rgba(30,24,18,.28)'); gr.addColorStop(.18, 'rgba(0,0,0,0)'); gr.addColorStop(.8, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(50,40,28,.4)'); g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9; i++) { const x = rnd() * 256, s = g.createLinearGradient(0, 0, 0, rr(80, 200)); s.addColorStop(0, 'rgba(30,25,20,.3)'); s.addColorStop(1, 'rgba(30,25,20,0)'); g.fillStyle = s; g.fillRect(x, 0, rr(3, 9), 220); }
    if (kind === 'win') { g.fillStyle = d; g.fillRect(74, 62, 108, 124); g.fillStyle = '#1c232b'; g.fillRect(82, 70, 92, 108); g.fillStyle = 'rgba(140,170,190,.35)'; g.fillRect(82, 70, 92, 40); g.fillStyle = d; g.fillRect(126, 70, 4, 108); g.fillRect(82, 122, 92, 4); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(70, 186, 116, 6);
      if (rnd() < .6) { g.fillStyle = '#d5d5cf'; g.fillRect(190, 150, 46, 30); g.fillStyle = '#8b8b85'; g.fillRect(195, 155, 36, 20); }
      g.strokeStyle = 'rgba(20,20,22,.7)'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, 40); g.bezierCurveTo(80, 58, 170, 30, 256, 46); g.stroke(); }
    else if (kind === 'shop') { g.fillStyle = '#5c6268'; g.fillRect(24, 50, 208, 206); g.fillStyle = 'rgba(0,0,0,.25)'; for (let y = 56; y < 256; y += 9) g.fillRect(24, y, 208, 2); g.fillStyle = ['#a8362a', '#1f5f96', '#1d7a50', '#b88b14'][(rnd() * 4) | 0]; g.fillRect(8, 6, 240, 40); g.fillStyle = 'rgba(255,255,255,.85)'; for (let x = 26; x < 226; x += rr(10, 22)) g.fillRect(x, 20, rr(5, 12), 10); }
    g.globalCompositeOperation = 'overlay'; g.globalAlpha = .45; g.drawImage(NZ, 0, 0); return asTex(c, true);
  }
  function roofTex(base) { const c = Art.mk(256, 256), g = c.getContext('2d'); g.fillStyle = base; g.fillRect(0, 0, 256, 256); blotches(g, 256, 256, 40, ['rgba(40,34,26,A)', 'rgba(230,220,195,A)', 'rgba(90,70,45,A)'], 14, 70, .26); g.globalCompositeOperation = 'overlay'; g.globalAlpha = .5; g.drawImage(NZ, 0, 0); return asTex(c, true); }

  // ------------------------------------------------------------ init
  function init(canvas) {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    MOB = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches); if (!MOB && window.Ragdoll) Ragdoll.init(); DPR_MAX = Math.min(devicePixelRatio || 1, MOB ? 1.6 : 2); DPR_MIN = Math.min(DPR_MAX, 1);
    renderer.setPixelRatio(Math.min(DPR_MAX, MOB ? 1.35 : 2)); renderer.setSize(innerWidth, innerHeight, false);
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.outputEncoding = THREE.sRGBEncoding; renderer.toneMapping = THREE.ACESFilmicToneMapping;
    cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 420);
    // image-based lighting: small gradient-sky environments (day / dusk / night) pre-filtered once with PMREM
    const pm = new THREE.PMREMGenerator(renderer), mkEnv = (top, mid, bot, sunC) => { const es = new THREE.Scene(), geo = new THREE.SphereGeometry(10, 24, 12), col = [], pos = geo.attributes.position, a = new THREE.Color(top), b = new THREE.Color(mid), c = new THREE.Color(bot), k = new THREE.Color();
      for (let i = 0; i < pos.count; i++) { const y = pos.getY(i) / 10; if (y > 0) k.copy(b).lerp(a, Math.pow(y, .6)); else k.copy(b).lerp(c, Math.min(1, -y * 3)); col.push(k.r, k.g, k.b); }
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); es.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
      if (sunC) { const sd = new THREE.Mesh(new THREE.SphereGeometry(1.2, 8, 6), new THREE.MeshBasicMaterial({ color: sunC })); sd.position.set(-5, 6, -4); es.add(sd); }
      const rt = pm.fromScene(es, .02); geo.dispose(); return rt.texture; };
    const mkSky = (top, mid, bot, sunC, sunY, cloud) => { const w = 512, h = 256, c = Art.mk(w, h), g = c.getContext('2d'), id = g.createImageData(w, h), d = id.data, A = new THREE.Color(top), B = new THREE.Color(mid), C = new THREE.Color(bot), S = new THREE.Color(sunC || '#000'), k = new THREE.Color();
      const hsh = (x, y) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); }, vn = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), X = (q) => ((q % 64) + 64) % 64;
        return (hsh(X(xi), yi) * (1 - u) + hsh(X(xi + 1), yi) * u) * (1 - v) + (hsh(X(xi), yi + 1) * (1 - u) + hsh(X(xi + 1), yi + 1) * u) * v; };
      const sx = w * .18, sy = h * (.5 - sunY * .5);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const e = 1 - y / h * 2; // elevation -1..1
        if (e > 0) k.copy(B).lerp(A, Math.pow(e, .55)); else k.copy(B).lerp(C, Math.min(1, -e * 3));
        if (e > .02 && cloud) { let n = 0, a = .5, fx = x / w * 64 * .25, fy = y / h * 32 * .5; for (let o = 0; o < 4; o++) { n += a * vn(fx, fy); fx *= 2; fy *= 2; a *= .5; } const cl = Math.max(0, (n - .52) * 3) * cloud * Math.min(1, e * 6); k.lerp(B, Math.min(.85, cl)); }
        if (sunC) { const dx = Math.min(Math.abs(x - sx), w - Math.abs(x - sx)), dd = Math.hypot(dx, (y - sy) * 1.6); k.r += S.r * (Math.exp(-dd * dd / 30) * 6 + Math.exp(-dd / 40) * .5); k.g += S.g * (Math.exp(-dd * dd / 30) * 6 + Math.exp(-dd / 40) * .5); k.b += S.b * (Math.exp(-dd * dd / 30) * 6 + Math.exp(-dd / 40) * .5); }
        const i = (y * w + x) * 4; d[i] = Math.min(255, k.r * 255); d[i + 1] = Math.min(255, k.g * 255); d[i + 2] = Math.min(255, k.b * 255); d[i + 3] = 255; }
      g.putImageData(id, 0, 0); const tx = new THREE.CanvasTexture(c); tx.mapping = THREE.EquirectangularReflectionMapping; tx.encoding = THREE.sRGBEncoding; const r = pm.fromEquirectangular(tx).texture; tx.dispose(); return r; };
    if (!MOB) { pm.compileEquirectangularShader(); ENV = { day: mkSky('#5d7fa8', '#b4ab96', '#4a4236', '#fff1d6', .75, .9), dusk: mkSky('#3f4775', '#d9905e', '#3a2c24', '#ffa860', .12, .7), night: mkSky('#060a1a', '#0f1528', '#040508', null, 0, .3) }; }
    else ENV = null;
    if (false) ENV = MOB ? null : { day: mkEnv('#5f7898', '#a89f8c', '#4a4236', '#fff3dc'), dusk: mkEnv('#4a4f78', '#d08a5a', '#3a2c24', '#ffb070'), night: mkEnv('#070c1e', '#0e1326', '#040508', null) }; pm.dispose();
  }
  function resize() { if (renderer) renderer.setSize(innerWidth, innerHeight, false); }

  // ------------------------------------------------------------ static world
  function build() {
    if (window.Ragdoll) Ragdoll.reset(); deadFigs.length = 0; rnd = Art.R(77); scene = new THREE.Scene(); lamps.length = bld.length = picks.length = vehs.length = lampLights.length = 0; figs.clear(); for (const k in gates) delete gates[k];
    renderer.renderLists.dispose(); NZ = NZ || noiseCanvas(256, .5);
    const TEX = {}, tex = (st, k) => TEX[st + k] || (TEX[st + k] = wallTex(st, k)), ROOFS = ['#b9ab8c', '#a89d85', '#b3a184', '#9c9482'].map(roofTex);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(W, H, LITE() ? 1 : W / 2, LITE() ? 1 : H / 2), groundMat(groundTex())); ground.rotation.x = -Math.PI / 2; ground.position.set(W / 2, 0, H / 2); ground.receiveShadow = true; scene.add(ground);
    // buildings: outer shell (walls + roof) and cut-away inside view
    for (const b of World.buildings) {
      const big = b.type === 'mall' || b.type === 'warehouse', shop = ['shop', 'butcher', 'pharmacy', 'bookshop'].includes(b.type);
      const floors = b.type === 'landmark' ? (b.lm === 'tower' || b.lm === 'stadium' || b.lm === 'arch' || b.lm === 'frieze' || b.lm === 'bluedome' ? 1 : 2) : b.type === 'colony' ? 2 : b.type === 'mall' || b.type === 'hospital' ? 3 : b.type === 'camp' ? 1 : b.type === 'warehouse' ? 2 : (b.type === 'booth' || b.type === 'armory' || b.type === 'home') ? 1 : (rnd() < .45 ? 2 : 1) + (World.zoneOf(b.x) === 2 && rnd() < .5 ? 1 : 0), fh = 1.7, h = floors * fh;
      const cx = b.x + b.w / 2, cz = b.y + b.h / 2, shell = new THREE.Group(), inside = new THREE.Group(); scene.add(shell, inside); inside.visible = false; bld.push({ shell, inside });
      const mk = (len, kind) => { const tx = tex(b.st, kind).clone(); tx.needsUpdate = true; tx.repeat.set(Math.max(1, Math.round(len / 2.4)), kind === 'shop' ? 1 : floors); return PBR(tx, .95); };
      const front = b.door === 'S' ? 4 : 5, ms = []; for (let i = 0; i < 6; i++) ms.push(i === 2 || i === 3 ? PBR(ROOFS[(rnd() * ROOFS.length) | 0], 1) : mk(i < 2 ? b.h : b.w, 'win'));
      if (shop && floors === 1) ms[front] = mk(b.w, 'shop');
      const body = new THREE.Mesh(new THREE.BoxGeometry(b.w, h, b.h), ms); body.position.set(cx, h / 2, cz); body.castShadow = body.receiveShadow = true; shell.add(body);
      const dz = b.door === 'S' ? b.y + b.h + .03 : b.y - .03;
      if (shop && floors > 1) { const tx = tex(b.st, 'shop').clone(); tx.needsUpdate = true; tx.repeat.set(Math.max(1, Math.round(b.w / 2.6)), 1); box(b.w + .02, fh, .06, PBR(tx, .8), cx, fh / 2, dz, shell, true); }
      box(b.dw * .8, 1.25, .08, M(b.type === 'home' ? '#3f6b3a' : '#4a3a28'), b.dx + b.dw / 2, .62, dz, shell, true);                                          // door
      if (b.type === 'home' || b.type === 'mall') box(.5, .12, .12, new THREE.MeshStandardMaterial({ color: '#7fc24b', emissive: '#7fc24b', emissiveIntensity: 1.5 }), b.dx + b.dw / 2, 1.45, dz, shell, true);
      const pm = M(WALLC[b.st][1]), ph = .45, pt = .22;
      box(b.w, ph, pt, pm, cx, h + ph / 2, b.y + pt / 2, shell); box(b.w, ph, pt, pm, cx, h + ph / 2, b.y + b.h - pt / 2, shell); box(pt, ph, b.h, pm, b.x + pt / 2, h + ph / 2, cz, shell); box(pt, ph, b.h, pm, b.x + b.w - pt / 2, h + ph / 2, cz, shell);
      if (b.type === 'hospital') { const cm = new THREE.MeshStandardMaterial({ color: '#d0312d', emissive: '#d0312d', emissiveIntensity: .5 }); box(2.6, .08, .75, cm, cx, h + .5, cz, shell, true); box(.75, .08, 2.6, cm, cx, h + .5, cz, shell, true); }
      if (b.type === 'landmark') { const gm = M('#d9a630', { metalness: .8, roughness: .3, emissive: '#5a3a00', emissiveIntensity: .3 }), tq = M('#2a8a9a', { metalness: .3, roughness: .4 }), wh = M('#e8e2d0');
        if (b.lm === 'dome' || b.lm === 'clockdome' || b.lm === 'bluedome') { const dm = b.lm === 'dome' ? gm : b.lm === 'bluedome' ? M('#1f6fb0', { metalness: .4, roughness: .3 }) : tq, sph = new THREE.Mesh(new THREE.SphereGeometry(3.2, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), dm); sph.position.set(cx, h, cz); sph.castShadow = true; shell.add(sph); if (b.lm === 'bluedome') sph.position.x -= 1.4;
          if (b.lm === 'bluedome') { const s2 = new THREE.Mesh(new THREE.SphereGeometry(3.2, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), dm); s2.position.set(cx + 1.4, h, cz); s2.rotation.y = Math.PI; shell.add(s2); }
          if (b.lm === 'dome') for (const [mx, mz] of [[b.x + 1, b.y + 1], [b.x + b.w - 1, b.y + 1], [b.x + 1, b.y + b.h - 1], [b.x + b.w - 1, b.y + b.h - 1]]) { cyl(.35, .4, h + 6, 10, gm, mx, (h + 6) / 2, mz, shell); cyl(.5, .5, .4, 10, gm, mx, h + 5, mz, shell); }
          if (b.lm === 'clockdome') { box(1.8, 9, 1.8, wh, b.x + b.w - 2, 4.5 + h * 0, b.y + 2, shell); box(1.3, 1.3, .1, M('#f4f0e0', { emissive: '#f4f0e0', emissiveIntensity: .4 }), b.x + b.w - 2, 7.6, b.y + 1.05, shell); } }
        if (b.lm === 'tower') { const pg = new THREE.Group(); shell.add(pg); cyl(.9, 1.3, 22, 16, wh, cx, 11, cz, pg); cyl(2.4, 2.2, 1.6, 20, M('#8aa0b0', { metalness: .5 }), cx, 21, cz, pg); cyl(.15, .15, 5, 6, M('#c33'), cx, 24.5, cz, pg); prop('P01', cx, cz, 27, { by: 'h', parent: shell, onload: () => { pg.visible = false; } }); }
        if (b.lm === 'stadium') { const ring = new THREE.Mesh(new THREE.TorusGeometry(6, 1.2, 8, 32), M('#c9c3b2')); ring.rotation.x = Math.PI / 2; ring.scale.set(1.15, .8, 1); ring.position.set(cx, h + .6, cz); shell.add(ring); box(9, .05, 6, M('#3f8a3a'), cx, h + .05, cz, shell); }
        if (b.lm === 'arch') { const ar = new THREE.Mesh(new THREE.TorusGeometry(5.5, .6, 10, 32, Math.PI), M('#d8d0bc')); ar.position.set(cx, h, cz); ar.castShadow = true; shell.add(ar); }
        if (b.lm === 'frieze') { const pg = new THREE.Group(); shell.add(pg); box(b.w - 2, 3.4, .8, M('#e3dccb'), cx, h + 2.6, cz, pg); for (let k = 0; k < 9; k++) box(.6, 1.6 + (k % 3) * .4, .3, M('#2c2c30', { metalness: .6 }), b.x + 2 + k * 1.4, h + 2.8, cz + .5, pg); prop('P02', cx, cz, b.w - 1, { y: h, parent: shell, onload: () => { pg.visible = false; } }); }
        if (b.lm === 'refinery') { for (const [dx2, dz2] of [[-4, -3], [4, -3]]) prop('P03', cx + dx2, cz + dz2, 4.2, { y: h, parent: shell, rot: dx2 * .3 }); prop('P04', cx, cz - 2.5, 3.6, { y: h, parent: shell }); for (const dx2 of [-3, 3]) cyl(.35, .45, 12, 8, M('#5a5550'), cx + dx2, h + 6, cz + 3, shell); }
        if (b.lm === 'university') { box(2.2, 12, 2.2, wh, cx, 6, cz, shell); box(1.6, 1.6, .1, M('#f4f0e0', { emissive: '#f4f0e0', emissiveIntensity: .4 }), cx, 10.5, cz - 1.15, shell); }
        if (b.lm === 'shanasheel') { for (let k = 0; k < 6; k++) box(1.8, 1.2, .6, M('#6b4a2a'), b.x + 1.5 + k * 2.4, h - 1.2, b.y + b.h + .2, shell); }
        if (b.lm === 'hospital2') { const cm = new THREE.MeshStandardMaterial({ color: '#d0312d', emissive: '#d0312d', emissiveIntensity: .5 }); box(3.6, .08, 1, cm, cx, h + .5, cz, shell, true); box(1, .08, 3.6, cm, cx, h + .5, cz, shell, true); }
        if (b.lm === 'market') { for (let k = 0; k < 5; k++) box(2.4, .1, 2.4, M(['#8a3a2e', '#35587a', '#3d6b4c', '#8f7a3a'][k % 4]), b.x + 2 + k * 3, h + .8, cz, shell); }
      }
      if (b.type === 'waterplant') { for (const sx of [-1.4, 0, 1.4]) cyl(.55, .55, 1.1, 14, M('#2f6fa8', { metalness: .3 }), cx + sx, h + .55, cz, shell); box(b.w * .7, .08, .08, M('#9aa'), cx, h + 1.2, cz, shell); }
      if (b.type === 'refinery') { cyl(1, 1, 1.6, 16, M('#c9c3b2', { metalness: .4 }), cx - 1, h + .8, cz, shell); cyl(.18, .22, 3.4, 8, M('#5a5550'), cx + 1.6, h + 1.7, cz - .6, shell); box(.9, .5, .9, M('#b03a2e'), cx + .6, h + .25, cz + .8, shell); }
      if (b.type === 'hospital') { const dzF = b.door === 'S' ? b.y + b.h : b.y, sgn = b.door === 'S' ? 1 : -1, ex = b.dx + 1;
        box(5.2, .18, 2.2, M('#e8ecef'), ex, 2.35, dzF + sgn * 1.05, shell); for (const px of [-2.3, 2.3]) cyl(.12, .12, 2.3, 8, M('#c9ced2'), ex + px, 1.15, dzF + sgn * 2, shell);
        { const cvs = document.createElement('canvas'); cvs.width = 512; cvs.height = 96; const c2 = cvs.getContext('2d'); c2.fillStyle = '#f7f7f4'; c2.fillRect(0, 0, 512, 96); c2.fillStyle = '#c8202a'; c2.fillRect(14, 30, 64, 20); c2.fillRect(36, 8, 20, 64); c2.font = '700 54px Tahoma'; c2.textAlign = 'center'; c2.textBaseline = 'middle'; c2.direction = 'rtl'; c2.fillText('مستشفى الكرادة', 300, 50); const tx = new THREE.CanvasTexture(cvs); const sgM = new THREE.MeshStandardMaterial({ map: tx, emissive: '#ffffff', emissiveMap: tx, emissiveIntensity: .35 }); const sg = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.05, .08), sgM); sg.position.set(ex, 3.2, dzF + sgn * .05); if (sgn < 0) sg.rotation.y = Math.PI; shell.add(sg); }
        const am = M('#f2f2ee', { roughness: .5 }), ax = b.x + b.w - 2.2, az = dzF + sgn * 2.6; box(2.3, 1, 1, am, ax, .7, az, shell); box(.8, .6, .95, am, ax + .9, .5, az, shell); box(2.3, .12, 1.02, M('#c8202a'), ax, .75, az, shell); box(.3, .12, .3, M('#2a6ad0', { emissive: '#2a6ad0', emissiveIntensity: 1 }), ax - .2, 1.26, az, shell);
        for (const [wx, wz] of [[b.x + .3, b.y + 3], [b.x + .3, b.y + b.h - 5]]) box(.1, .9, 2.2, M('#d8e6f0', { emissive: '#bcd', emissiveIntensity: .15 }), wx, 1.4, wz, shell); }
      if (b.fort) { const cw = new THREE.TorusGeometry(.24, .016, 4, 12), cm2 = M('#8b8f94', { metalness: .8, roughness: .35 }), pts = []; for (let x = b.x - .3; x <= b.x + b.w + .3; x += .42) { pts.push([x, b.y - .45, 0]); if (Math.abs(x - (b.dx + b.dw / 2)) > b.dw / 2 + .9) pts.push([x, b.y + b.h + .45, 0]); } for (let z = b.y - .3; z <= b.y + b.h + .3; z += .42) { pts.push([b.x - .45, z, 1]); pts.push([b.x + b.w + .45, z, 1]); } const im = new THREE.InstancedMesh(cw, cm2, pts.length), dm = new THREE.Object3D(); pts.forEach(([x, z, r], i) => { dm.position.set(x, 1.38, z); dm.rotation.set(0, r ? 0 : Math.PI / 2, 0); dm.updateMatrix(); im.setMatrixAt(i, dm.matrix); }); shell.add(im); const sm = M('#9a8a62'), fz = b.door === 'S' ? b.y + b.h + .7 : b.y - .7; for (const sx of [-1, 1]) { box(1.7, .55, .55, sm, b.dx + .5 + sx * 1.9, .27, fz, shell); box(1.2, .4, .5, sm, b.dx + .5 + sx * 1.9, .72, fz, shell); } for (let x = b.x + .5; x < b.x + b.w; x += 1.1) { box(.06, 1.3, .06, M('#555'), x, .65, b.y - .35, shell); box(.06, 1.3, .06, M('#555'), x, .65, b.y + b.h + .35, shell); } box(b.w, .04, .04, M('#777'), cx, 1.15, b.y - .35, shell); box(b.w, .04, .04, M('#777'), cx, 1.15, b.y + b.h + .35, shell); for (let z = b.y + .5; z < b.y + b.h; z += 1.1) { box(.06, 1.3, .06, M('#555'), b.x - .35, .65, z, shell); box(.06, 1.3, .06, M('#555'), b.x + b.w + .35, .65, z, shell); } box(.04, .04, b.h, M('#777'), b.x - .35, 1.15, cz, shell); box(.04, .04, b.h, M('#777'), b.x + b.w + .35, 1.15, cz, shell); }
      if (b.type === 'camp') { box(.07, 3.2, .07, M('#3a3a3a'), b.x + 1.2, h + 1.6, b.y + 1.2, shell); box(1, .55, .03, M('#5a6b3a'), b.x + 1.72, h + 2.9, b.y + 1.2, shell); for (const sx of [-1, 1]) box(1.6, .5, .5, M('#9a8a62'), b.dx + .5 + sx * 1.6, .25, b.door === 'S' ? b.y + b.h + .6 : b.y - .6, shell); }
      if (shop || big) box(b.w + .5, .1, 1.3, M(['#8a3a2e', '#35587a', '#3d6b4c', '#8f7a3a'][(rnd() * 4) | 0]), cx, fh + .05, b.door === 'S' ? b.y + b.h + .6 : b.y - .6, shell);
      const n = big ? 8 : 2 + ((rnd() * 3) | 0);
      for (let i = 0; i < n; i++) { const x = rr(b.x + 1, b.x + b.w - 1), z = rr(b.y + 1, b.y + b.h - 1), k = rnd();
        if (k < .4) { cyl(.42, .42, .8, 12, M('#1b1b1d', { roughness: .6 }), x, h + .55, z, shell); box(.9, .15, .9, M('#6b6558'), x, h + .08, z, shell); }
        else if (k < .65) { const d = new THREE.Mesh(new THREE.SphereGeometry(.4, 12, 6, 0, 6.3, 0, 1.1), M('#c9c9c4', { side: THREE.DoubleSide })); d.position.set(x, h + .5, z); d.rotation.set(2.2, rr(0, 6), 0); d.castShadow = true; shell.add(d); box(.05, .5, .05, M('#555'), x, h + .25, z, shell); }
        else if (k < .85) box(.8, .5, .5, M('#cfcfc8'), x, h + .25, z, shell); else box(1.6, 1.3, 1.4, M(WALLC[b.st][0]), x, h + .65, z, shell); }
      if (!shop && !big && rnd() < .6) { const z = rr(b.y + .8, b.y + b.h - .8); box(.04, 1, .04, M('#444'), b.x + .7, h + .5, z, shell); box(.04, 1, .04, M('#444'), b.x + b.w - .7, h + .5, z, shell); for (let x = b.x + 1; x < b.x + b.w - 1; x += rr(.5, .9)) box(.4, rr(.4, .7), .03, M(['#b33333', '#3355aa', '#dddddd', '#22aa77', '#dd99bb'][(rnd() * 5) | 0]), x, h + .65, z, shell); }
      // inside: low cut-away walls
      const wm = M(WALLC[b.st][0]);
      for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) { const tt = T[I(x, y)]; if (tt === 4) box(1, .7, 1, wm, x + .5, .35, y + .5, inside); else if (tt === 13) box(1, .9, .3, M('#5a626e'), x + .5, .45, y + .5, inside); }
    }
    const P = { stairs: [[.9, .25, .9, '#7a7468', 0, .12, .3], [.9, .5, .6, '#6f695e', 0, .25, .1], [.9, .8, .3, '#645e54', 0, .4, -.2]], fridge: [[.5, 1.15, .5, '#e3e7e9', 0, .58, 0]], cupboard: [[.75, 1, .45, '#7a5230', 0, .5, 0]], shelf: [[.9, .9, .35, '#6d7379', 0, .45, 0], [.8, .12, .3, '#c0392b', 0, .62, 0], [.8, .12, .3, '#e3b62f', 0, .32, 0]], med: [[.8, .95, .35, '#f0f0f0', 0, .48, 0], [.3, .1, .37, '#d0312d', 0, .7, 0]], locker: [[.6, 1.2, .45, '#5a6470', 0, .6, 0]], desk: [[.95, .5, .55, '#6b4a2a', 0, .25, 0], [.3, .2, .25, '#222222', .15, .6, 0]], crate: [[.65, .55, .65, '#9a7442', 0, .28, 0]],
      bed: [[.8, .3, 1.5, '#6b4a2a', 0, .15, 0], [.72, .12, .9, '#a8423a', 0, .36, .25], [.6, .1, .35, '#f4f4f4', 0, .36, -.5]], bench: [[1.1, .55, .6, '#5a4630', 0, .28, 0], [.3, .15, .2, '#888888', -.2, .62, 0]], radio: [[.8, .45, .5, '#5a4630', 0, .22, 0], [.4, .25, .2, '#2a2a2a', 0, .58, 0]], bigen: [[1.6, .9, .8, '#d9a51f', -.3, .45, 0], [.5, .5, .5, '#333333', -.6, 1.1, 0]], pepsi: [[1.1, .5, .8, '#9a7442', 0, .25, 0], [.9, .3, .6, '#1b4fa3', 0, .65, 0], [.9, .08, .6, '#d0312d', 0, .7, 0]] };
    const putProp = (kind, x, z, parent) => { for (const p of P[kind] || P.crate) box(p[0], p[1], p[2], M(p[3]), x + p[4], p[5], z + p[6], parent); };
    const MI = World.spots._mall, me = MI && bld[MI.b - 1]; if (me) me.fl = [0, 1, 2].map(() => { const g = new THREE.Group(); me.inside.add(g); return g; }); if (me) MI.floors.forEach((F, i) => F.forEach(o => putProp(o.k, o.tx + .5, o.ty + .5 - (o.k === 'bed' ? .2 : 0), me.fl[i + 1])));
    const par = (b, all) => { const e = bld[b - 1]; return e.fl && !all ? e.fl[0] : e.inside; };
    for (const c of World.containers) if (c.b) putProp(c.kind, c.x / 16, c.y / 16, par(c.b));
    for (const o of World.inner) putProp(o.k, o.x / 16, o.y / 16 - (o.k === 'bed' ? .2 : 0), par(o.b, o.all));
    // barriers (instanced), gates, fences
    { let n = 0, nf = 0; for (let i = 0; i < W * H; i++) { if (T[i] === 7) n++; if (T[i] === 10) nf++; }
      const im = new THREE.InstancedMesh(new THREE.BoxGeometry(.96, 1.9, .55), M('#8d8c84'), n), fm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1.5, .06), M('#6f757b', { transparent: true, opacity: .75 }), nf), o = new THREE.Object3D(); let k = 0, kf = 0;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const tt = T[I(x, y)]; if (tt !== 7 && tt !== 10) continue; const vert = (T[I(x, y - 1)] === tt || T[I(x, y + 1)] === tt) && T[I(x - 1, y)] !== tt; o.position.set(x + .5, tt === 7 ? .95 : .75, y + .5); o.rotation.y = vert ? Math.PI / 2 : 0; o.updateMatrix(); if (tt === 7) im.setMatrixAt(k++, o.matrix); else fm.setMatrixAt(kf++, o.matrix); }
      im.castShadow = im.receiveShadow = true; fm.castShadow = true; scene.add(im, fm); }
    for (const k in World.gates) { const g = new THREE.Group(), gx = World.gates[k].x; for (let y = 54; y <= 57; y++) { const m = box(.6, 1.6, .96, M('#8d8c84'), gx + .5, .8, y + .5, g); box(.62, .3, .98, M(y % 2 ? '#e3b62f' : '#222222'), gx + .5, 1.1, y + .5, g, true); } scene.add(g); gates[k] = g; }
    // props
    let pc = 0, wN = 0; wreckG = new THREE.Group(); scene.add(wreckG); xcars.clear();
    for (const p of World.props) { const x = p.x / 16, z = p.y / 16;
      if (p.k === 'palm') palm(x, z - .1); else if (p.k === 'tree') tree(x, z - .1); else if (p.k === 'wreck') { if ((wN++ % 4) === 3) { prop('P07', p.cx / 16, p.cy / 16, 3.6, { rot: -p.a, parent: wreckG, tag: 'tankwreck' }); continue; } const c = car(p.t, 0, true); c.position.set(p.cx / 16, 0, p.cy / 16); c.rotation.y = -p.a; wreckG.add(c); }
      else if (p.k === 'pole') pole(x, z - .7, (pc++ % 2) === 0);
      else if (p.k === 'gen') prop('P05', x, z - .4, 1.3, { rot: Math.PI / 2 });
      else if (p.k === 'trash') box(.7, .55, .5, M('#2f5f41'), x, .28, z - .3).rotation.z = rr(-.3, .3);
      else if (p.k === 'barrel') cyl(.22, .22, .6, 10, M('#2c5a82', { roughness: .5 }), x, .3, z - .3);
      else if (p.k === 'tires') { cyl(.3, .3, .18, 12, M('#151515'), x, .09, z - .3); cyl(.3, .3, .18, 12, M('#151515'), x + .05, .27, z - .32); }
      else if (p.k === 'stall') { box(1.1, .5, .7, M('#7a5a36'), x, .4, z - .5); box(1.5, .06, 1.1, M(['#b3392b', '#2a66a3', '#2c8a57'][p.v % 3]), x, 1.5, z - .5); box(.05, 1.5, .05, M('#444'), x - .6, .75, z - .9); box(.05, 1.5, .05, M('#444'), x + .6, .75, z - .1); box(.4, .15, .3, M('#c0392b'), x - .2, .72, z - .5); box(.4, .15, .3, M('#7fb23a'), x + .25, .72, z - .5); }
      else if (p.k === 'tent') { const m = cyl(1, 1, 2.1, 3, M('#5f6b3c'), x - .5, .5, z - .5); m.rotation.z = Math.PI / 2; } }
    { let nb = 0, lastX = -99; for (let x = 4; x < W - 4 && nb < 4; x++) for (let y = 3; y < H - 3; y++) { if (T[I(x, y)] !== 5 || T[I(x, y - 1)] !== 5 || T[I(x, y + 1)] !== 5 || T[I(x + 1, y)] !== 5) continue; const nearLand = T[I(x - 1, y)] !== 5 || T[I(x + 2, y)] !== 5; if (!nearLand || Math.abs(y - lastX) < 18) continue; if (rnd() < .5) { prop('P08', x + .5, y + .5, 3.2, { rot: Math.PI / 2 + rr(-.3, .3), y: -.05 }); nb++; lastX = y; } } }
    if (World.spots.armoryDoor) prop('P06', 205.5, 44, 6.5, { rot: .7 });
    { const pts = []; for (const w of World.wires) { const a = new THREE.Vector3(w[0] / 16, 3.9, w[1] / 16 + .6), b = new THREE.Vector3(w[2] / 16, 3.4, w[3] / 16), m = a.clone().lerp(b, .5); m.y -= w[4] / 14; let prev = a; for (let i = 1; i <= 8; i++) { const tt = i / 8, p = a.clone().multiplyScalar((1 - tt) * (1 - tt)).add(m.clone().multiplyScalar(2 * (1 - tt) * tt)).add(b.clone().multiplyScalar(tt * tt)); pts.push(prev, p); prev = p; } } scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x111111, transparent: true, opacity: .8 }))); }
    for (const p of World.pickups) { const g = new THREE.Group(); if (p.page != null) box(.3, .02, .4, new THREE.MeshStandardMaterial({ color: '#f3ecd2', emissive: '#f3ecd2', emissiveIntensity: .4 }), 0, 0, 0, g); else box(.75, .08, .1, new THREE.MeshStandardMaterial({ color: p.w === 'pipe' ? '#aab0b6' : p.w === 'cleaver' ? '#d0d5da' : '#8a6a40', metalness: .6, roughness: .4, emissive: '#554400', emissiveIntensity: .5 }), 0, 0, 0, g); g.position.set(p.x / 16, .4, p.y / 16); scene.add(g); picks.push({ p, g }); }
    // lights
    sun = new THREE.DirectionalLight(0xffffff, 1); sun.castShadow = true; { const mob = window.matchMedia && matchMedia('(pointer: coarse)').matches; sun.shadow.mapSize.set(mob ? 2048 : 4096, mob ? 2048 : 4096); } sun.shadow.bias = -.0006; sun.shadow.normalBias = .03; hemi = new THREE.HemisphereLight(0xbcd0e6, 0x8a7a5a, .3); scene.add(sun, sun.target, hemi);
    fog = scene.fog = new THREE.Fog(0xc9b99a, 150, 200); envK = ''; fill = new THREE.DirectionalLight(0x9fb4ff, 0); scene.add(fill, fill.target);
    ring = new THREE.Mesh(new THREE.RingGeometry(.34, .42, 32), new THREE.MeshBasicMaterial({ color: 0xffd34a, transparent: true, opacity: .55, depthWrite: false, fog: false })); ring.rotation.x = -Math.PI / 2; ring.renderOrder = 2; scene.add(ring);
    for (let i = 0; i < 5; i++) { const l = new THREE.SpotLight(0xffd9a0, 0, 15, .9, .95, 1.3); l.castShadow = i < 2; l.shadow.mapSize.set(1024, 1024); scene.add(l, l.target); lampLights.push(l); }
    // skybridge mall <-> pharmacy, and glowing pads at passage entrances
    bridgeG = new THREE.Group(); { const m = M('#6f7480', { metalness: .4, roughness: .6 }), x = 123.5; box(1.1, .12, 6.6, m, x, 1.95, 56, bridgeG); for (const sx of [-.55, .55]) { box(.06, .55, 6.6, m, x + sx, 2.25, 56, bridgeG); } for (const z of [53.4, 58.6]) for (const sx of [-.45, .45]) box(.12, 1.9, .12, m, x + sx, .95, z, bridgeG); for (let z = 53.2; z < 59; z += .8) box(1.1, .02, .06, M('#e3b62f'), x, 2.02, z, bridgeG, true); } bridgeG.visible = false; scene.add(bridgeG);
    pads = []; for (const [k, sp, col] of (window.IZ_PADS || [['hm', 'tunHome', '#7fc24b'], ['hm', 'tunMall', '#7fc24b'], ['mp', 'brMall', '#6cc4ff'], ['mp', 'brPharm', '#6cc4ff'], ['ma', 'tunMall2', '#e3b62f'], ['ma', 'tunArm', '#e3b62f']])) { const e = World.spots[sp]; if (!e) continue; const g = new THREE.Group(); box(.86, .05, .86, M('#1c1c20'), 0, .03, 0, g, true); box(.6, .04, .6, new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.4 }), 0, .07, 0, g, true); g.position.set(e.x / 16, 0, e.y / 16); g.visible = false; scene.add(g); pads.push({ k, g, b: World.bAt(e.x >> 4, e.y >> 4) }); }
    beam = new THREE.Mesh(new THREE.CylinderGeometry(.32, .32, 16, 10, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd966, transparent: true, opacity: .3, depthWrite: false, side: THREE.DoubleSide })); beam.visible = false; scene.add(beam);
    flash = new THREE.PointLight(0xfff0d0, 0, 11, 1.4); mallL = new THREE.PointLight(0xfff2d8, 0, 18, 1.2); homeL = new THREE.PointLight(0xffe2b0, 0, 12, 1.2); scene.add(flash, mallL, homeL);
    if (World.spots.mall) mallL.position.set(World.spots.mall.x / 16, 3, World.spots.mall.y / 16); if (World.spots.home) homeL.position.set(World.spots.home.x / 16, 2.4, World.spots.home.y / 16);
    if (window.VFX) { VFX.init(scene, renderer, cam, LITE()); const ws = World.props.filter(p => p.k === 'wreck'); VFX.setBurning(ws.filter((p, i) => i % 5 === 1).map(p => ({ x: p.cx / 16, z: p.cy / 16 }))); }
  }
  function palm(x, z) { const g = new THREE.Group(), th = rr(3.2, 4.6); cyl(.13, .2, th, 7, M('#6e5334'), 0, th / 2, 0, g);
    const fm = M('#4c6b34', { side: THREE.DoubleSide }); for (let i = 0; i < 11; i++) { const f = new THREE.Mesh(new THREE.PlaneGeometry(.42, 2.1, 1, 4), fm), pos = f.geometry.attributes.position; for (let v = 0; v < pos.count; v++) { const yy = pos.getY(v) + 1.05; pos.setZ(v, -yy * yy * .22); pos.setX(v, pos.getX(v) * (1 - yy / 2.6)); } f.geometry.computeVertexNormals(); const p = new THREE.Group(); f.position.y = 1.05; f.rotation.x = rr(.9, 1.35); p.add(f); p.rotation.y = i * 6.283 / 11 + rr(-.2, .2); p.position.y = th; f.castShadow = true; g.add(p); }
    g.position.set(x, 0, z); g.rotation.z = rr(-.06, .06); scene.add(g); }
  function tree(x, z) { const g = new THREE.Group(); cyl(.1, .16, 1.8, 6, M('#5a4630'), 0, .9, 0, g); for (let i = 0; i < 5; i++) { const s = new THREE.Mesh(new THREE.IcosahedronGeometry(rr(.6, 1), 1), M(['#5b7340', '#6c8249', '#4d6436'][i % 3])); s.position.set(rr(-.6, .6), rr(1.9, 2.8), rr(-.6, .6)); s.castShadow = true; g.add(s); } g.position.set(x, 0, z); scene.add(g); }
  function pole(x, z, lamp) { const g = new THREE.Group(), m = M('#4f4f4c'); box(.1, 4.2, .1, m, 0, 2.1, 0, g); if (lamp) { box(.9, .06, .08, m, .45, 4.2, 0, g); const l = box(.34, .07, .16, new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffe9c0', emissiveIntensity: 0 }), .85, 4.15, 0, g, true); lamps.push({ mesh: l, x: x + .85, z }); } else box(1, .08, .08, M('#5a4630'), 0, 3.9, 0, g); g.position.set(x, 0, z); scene.add(g); }
  function wheel(g, x, z, r = .2) { const w = cyl(r, r, .14, 10, M('#151515'), x, r, z, g); w.rotation.x = Math.PI / 2; }
  const VMODEL = { bike: 'V01', stuta: 'V02', kia: 'V03', saipa: 'V04', truck: 'V05', wreck: 'V06', wreck2: 'V07', jeep: 'A01', saipa2: 'A02', sedan: 'A03', ecar: 'A04', silver: 'A05', oldblue: 'A06', suv: 'V08', kiabus: 'V09', miltruck: 'V10', apc: 'V11', tank: 'V12', taxi2: 'V13' }, VLEN = { suv: 2.55, kiabus: 3.3, miltruck: 3.6, apc: 3.5, tank: 3.9, taxi2: 2.3, ecar: 2.35, silver: 2.35, oldblue: 2.25, jeep: 2.45, saipa2: 2.15, sedan: 2.35, wreck: 2.15, wreck2: 2.5, bike: 1.35, stuta: 2.1, kia: 2.5, saipa: 2.1, truck: 3.0 }, VFLIP = {}, VM = {};
  async function loadVModel(t) {
    const key = VMODEL[t]; if (!key || VM[t] !== undefined || !THREE.GLTFLoader) return; VM[t] = null;
    try { let buf = null;
      if (window.ibra && window.ibra.model) { const b = await window.ibra.model(key); if (b) buf = b.buffer ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) : b; }
      else { const r = await fetch('models/' + key + '.glb'); if (r.ok) buf = await r.arrayBuffer(); }
      if (!buf) return; const gltf = await new Promise((res, rej) => new THREE.GLTFLoader().parse(buf, '', res, rej));
      let mesh = null; gltf.scene.updateMatrixWorld(true); gltf.scene.traverse(o => { if (o.isMesh && !mesh) mesh = o; }); if (!mesh) return;
      const geo = mesh.geometry.clone(); geo.applyMatrix4(mesh.matrixWorld); geo.computeBoundingBox(); let bb = geo.boundingBox;
      if (bb.max.z - bb.min.z > bb.max.x - bb.min.x) geo.rotateY(Math.PI / 2); if (VFLIP[t]) geo.rotateY(Math.PI);
      geo.computeBoundingBox(); bb = geo.boundingBox; const k = VLEN[t] / (bb.max.x - bb.min.x); geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2); geo.scale(k, k, k); geo.computeVertexNormals();
      const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material; mat.roughness = .7; VM[t] = { geo, mat };
      for (const o of vehs) if (o && o.key && o.key.startsWith(t)) o.key = '';
      if (t.startsWith('wreck') && wreckG) { while (wreckG.children.length) wreckG.remove(wreckG.children[0]); let wn = 0; for (const p of World.props) if (p.k === 'wreck') { if ((wn++ % 4) === 3) { prop('P07', p.cx / 16, p.cy / 16, 3.6, { rot: -p.a, parent: wreckG }); continue; } const c = car(p.t, 0, true); c.position.set(p.cx / 16, 0, p.cy / 16); c.rotation.y = -p.a; wreckG.add(c); } }
    } catch (e) { console.error('vmodel', t, e); }
  }
  function car(type, armor, wreck) {
    if (wreck && type !== 'stuta') { const wk = type === 'kia' ? 'wreck2' : 'wreck', V = VM[wk]; if (V) { const g = new THREE.Group(), m = new THREE.Mesh(V.geo, V.mat); m.castShadow = true; m.receiveShadow = true; g.add(m); return g; } loadVModel(wk); }
    if (!wreck && VMODEL[type]) { const V = VM[type]; if (V) { const g = new THREE.Group(), m = new THREE.Mesh(V.geo, V.mat); m.castShadow = true; m.receiveShadow = true; g.add(m); if (armor) { const am = M('#3d4232', { metalness: .5 }); box(VLEN[type] * .7, .35, .04, am, 0, .55, .5, g); box(VLEN[type] * .7, .35, .04, am, 0, .55, -.5, g); } return g; } loadVModel(type); }
    const g = new THREE.Group(), cols = { silver: '#9a9ea4', oldblue: '#2a3a6a', ecar: '#243a6a', sedan: '#e8b830', jeep: '#e0b020', saipa2: '#e8c030', kia: '#d9d8d2', saipa: '#c9a02a', stuta: '#2d5f8f', truck: '#55683a', bike: '#a8322a' }, c = new THREE.Color(cols[type] || '#999999'); if (wreck) c.lerp(new THREE.Color('#6b4a30'), .55);
    const bm = new THREE.MeshStandardMaterial({ color: c, roughness: wreck ? 1 : .5, metalness: wreck ? 0 : .3 }), glass = wreck ? bm : M('#27333b', { roughness: .25 });
    if (type === 'bike') { wheel(g, -.42, 0, .24); wheel(g, .42, 0, .24); box(.8, .05, .05, bm, 0, .42, 0, g); box(.05, .4, .05, bm, .38, .55, 0, g); box(.05, .05, .4, M('#333333'), .38, .75, 0, g); box(.22, .05, .12, M('#222222'), -.2, .6, 0, g); return g; }
    if (type === 'stuta') { wheel(g, .75, 0, .22); wheel(g, -.55, -.42, .2); wheel(g, -.55, .42, .2); box(1.1, .1, .85, bm, -.45, .42, 0, g); for (const s of [-.42, .42]) box(1.1, .3, .05, bm, -.45, .6, s, g); box(.05, .3, .85, bm, -1, .6, 0, g); box(.05, .5, .85, bm, .1, .7, 0, g); box(.5, .25, .25, M('#2a4a8a'), .45, .55, 0, g); box(.3, .08, .2, M('#222222'), .25, .68, 0, g); box(.05, .4, .5, M('#444444'), .7, .7, 0, g); return g; }
    const L = type === 'truck' ? 2.9 : type === 'kia' ? 2.3 : 1.95, Wd = type === 'truck' ? 1.1 : .95, hh = type === 'truck' ? .75 : .38;
    box(L, hh, Wd, bm, 0, .22 + hh / 2, 0, g);
    if (type === 'kia') { box(.75, .5, Wd * .96, bm, L / 2 - .5, .85, 0, g); box(.5, .3, Wd * .9, glass, L / 2 - .3, .9, 0, g); box(L - .95, .22, Wd * .9, M('#6d7175'), -.42, .68, 0, g); }
    else if (type === 'truck') { box(.7, .3, Wd * .9, glass, L / 2 - .5, 1.05, 0, g); box(.6, .3, .6, bm, -.2, 1.25, 0, g); box(.6, .06, .06, M('#222222'), .2, 1.3, 0, g); wheel(g, 0, -Wd / 2, .26); wheel(g, 0, Wd / 2, .26); }
    else { box(L * .5, .34, Wd * .9, glass, -.05, .76, 0, g); if (type === 'saipa' && !wreck) box(.3, .1, .14, M('#e3b62f', { emissive: '#e3b62f', emissiveIntensity: .3 }), -.05, .98, 0, g); }
    const r = type === 'truck' ? .26 : .2; for (const sx of [-L / 2 + .4, L / 2 - .4]) for (const sz of [-Wd / 2, Wd / 2]) wheel(g, sx, sz, r);
    if (armor) { box(.12, hh + .2, Wd + .1, M('#6f7480', { metalness: .5, roughness: .5 }), L / 2 + .04, .3 + hh / 2, 0, g); for (const s of [-1, 1]) box(L * .7, .2, .05, M('#6f7480', { metalness: .5, roughness: .5 }), 0, .55, s * (Wd / 2 + .03), g); }
    return g;
  }

  // ------------------------------------------------------------ characters (procedural; replaced by GLB models when supplied)
  // ------------------------------------------------------------ GLB characters (auto-rigged in code)
  const MODELS = {}, MODEL_H = 1.15;
  async function glbOf(key) {
    let buf = null;
    if (window.ibra && window.ibra.model) { const b = await window.ibra.model(key); if (b) buf = b.buffer ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) : b; }
    else { const r = await fetch('models/' + key + '.glb'); if (r.ok) buf = await r.arrayBuffer(); }
    return buf ? new Promise((res, rej) => new THREE.GLTFLoader().parse(buf, '', res, rej)) : null;
  }
  // static GLB props (IBRA TANK library): loaded once, cloned per placement (shared geometry + material)
  const PM = {}, PV = new THREE.Vector3();
  function propLoad(key) { return PM[key] || (PM[key] = glbOf(key).then(g => { if (!g) return null; const sc = g.scene; sc.updateMatrixWorld(true); sc.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); return { sc, bb: new THREE.Box3().setFromObject(sc) }; }).catch(() => null)); }
  function prop(key, x, z, size, o = {}) { // size = height (o.by 'h') or longest horizontal side
    const hold = new THREE.Group(); hold.position.set(x, o.y || 0, z); hold.rotation.y = o.rot || 0; (o.parent || scene).add(hold);
    propLoad(key).then(P => { if (!P) return; const c = P.sc.clone(), sz = P.bb.getSize(PV), k = size / (o.by === 'h' ? sz.y : Math.max(sz.x, sz.z)); c.scale.setScalar(k);
      c.position.set(-(P.bb.min.x + P.bb.max.x) / 2 * k, o.center ? -(P.bb.min.y + P.bb.max.y) / 2 * k : -P.bb.min.y * k, -(P.bb.min.z + P.bb.max.z) / 2 * k); hold.add(c); if (o.onload) o.onload(c); });
    return hold;
  }
  // shared animation source (CC0 KayKit rig: idle/walk/run/attack/hit/death) retargeted onto rigged characters that ship without clips
  let ANIM = null; const animP = () => ANIM || (ANIM = glbOf('ANIM').catch(() => null));
  async function loadModel(key) {
    if (MODELS[key] !== undefined || !THREE.GLTFLoader) return; MODELS[key] = null;
    try {
      const gltf = await glbOf(key); if (!gltf) return;
      // rigged GLB (bones + skin): drive it with HumanoidRigController - real clips, cross-fades, hand-bone weapon socket
      let skinned = false; gltf.scene.traverse(o => { if (o.isSkinnedMesh) skinned = true; });
      if (skinned && window.HumanoidRig) { if (!gltf.animations.length) { const a = await animP(); if (a) gltf.animSrc = a; } MODELS[key] = { rig: true, gltf }; for (const [k2, f] of figs) if (f.o && f.o.model === key) { scene.remove(f.g); figs.delete(k2); } return; }
      let mesh = null; gltf.scene.updateMatrixWorld(true); gltf.scene.traverse(o => { if (o.isMesh && !mesh) mesh = o; }); if (!mesh) return;
      const geo = mesh.geometry.clone(); geo.applyMatrix4(mesh.matrixWorld); geo.computeBoundingBox();
      const bb = geo.boundingBox, h = bb.max.y - bb.min.y, k = MODEL_H / h; geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2); geo.scale(k, k, k);
      if (MODEL_FLIP[key]) geo.rotateY(Math.PI);
      const MP = MODEL_P[key] || {}, H = MODEL_H, hipY = .52 * H, shY = .80 * H, shX = (MP.shX || .115) * H, armTop = .86 * H, armBot = .40 * H, pos = geo.attributes.position, n = pos.count;
      const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
      // bones: 0 root, 1 hips, 2 legL(+x), 3 legR(-x), 4 spine, 5 armL(+x), 6 armR(-x)
      for (let i = 0; i < n; i++) {
        const x = pos.getX(i), y = pos.getY(i), w = new Float32Array(7);
        const arm = ss(shX * .82, shX * 1.12, Math.abs(x)) * (y > armBot && y < armTop ? 1 : 0), leg = 1 - ss(hipY - .08 * H, hipY + .02 * H, y), side = x >= 0;
        if (arm > 0) { w[side ? 5 : 6] = arm; w[4] = 1 - arm; }
        else if (leg > 0) { const c = ss(0, .035 * H, Math.abs(x)); w[side ? 2 : 3] = leg * (.5 + .5 * c); w[side ? 3 : 2] = leg * (.5 - .5 * c); w[1] = 1 - leg; }
        else { const sp = ss(hipY, hipY + .1 * H, y); w[4] = sp; w[1] = 1 - sp; }
        const idx = [...w.keys()].sort((a, b) => w[b] - w[a]).slice(0, 4); let tot = 0; for (const j of idx) tot += w[j];
        idx.forEach((j, q) => { si[i * 4 + q] = j; sw[i * 4 + q] = tot ? w[j] / tot : (q ? 0 : 1); });
      }
      geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
      const mat = mesh.material; mat.side = THREE.FrontSide;
      MODELS[key] = { geo, mat, legAmp: MP.legAmp || 1, joints: [[0, 0, 0, -1], [0, hipY, 0, 0], [shX * .55, hipY - .02 * H, 0, 1], [-shX * .55, hipY - .02 * H, 0, 1], [0, hipY + .12 * H, 0, 1], [shX, shY, 0, 4], [-shX, shY, 0, 4]], hand: [.2 * H, .44 * H] };
      for (const [k2, f] of figs) if (f.o && f.o.model === key) { scene.remove(f.g); figs.delete(k2); }
    } catch (e) { console.error('model ' + key, e); }
  }
  const MODEL_FLIP = {}, MODEL_P = { C02: { shX: .17, legAmp: .45 }, C03: { shX: .13, legAmp: .6 }, C04: { shX: .15 }, C05: { shX: .14 }, C06: { shX: .15 }, Z01: { shX: .14 }, Z02: { shX: .16, legAmp: .5 }, Z05: { shX: .2, legAmp: .6 }, Z04: { shX: .18, legAmp: .7 }, Z06: { shX: .15 }, Z07: { shX: .19, legAmp: .45 }, Z08: { shX: .18 }, Z10: { shX: .17, legAmp: .45 }, Z09: { shX: .19 } };
  function mkModelFig(o) {
    const T = MODELS[o.model], g = new THREE.Group(), body = new THREE.Group(); g.add(body);
    const bones = T.joints.map(() => new THREE.Bone());
    T.joints.forEach((j, i) => { const p = j[3]; if (p < 0) bones[i].position.set(j[0], j[1], j[2]); else { const q = T.joints[p]; bones[i].position.set(j[0] - q[0], j[1] - q[1], j[2] - q[2]); bones[p].add(bones[i]); } });
    const sm = new THREE.SkinnedMesh(T.geo, charMat(T.mat)); sm.add(bones[0]); bones[0].updateMatrixWorld(true); sm.bind(new THREE.Skeleton(bones)); bones[5].rotation.z = -.24; bones[6].rotation.z = .24; sm.castShadow = true; sm.receiveShadow = true; sm.frustumCulled = false; body.add(sm);
    const wep = new THREE.Group(); wep.position.set(T.hand[0] - T.joints[5][0], T.hand[1] - T.joints[5][1], .05); bones[5].add(wep);
    return { g, body, legs: [bones[2], bones[3]], arms: [bones[6], bones[5]], wep, ph: rnd() * 6, ang: 0, lx: null, lz: null, o, model: true, legAmp: T.legAmp, mats: [sm.material] };
  }
  const CLIPQ = { idle: ['idle'], walk: ['walk'], run: ['run', 'walk'], attack: ['attack', 'slash', 'melee', 'punch', 'chop', 'swing'], hurt: ['hurt', 'hit_', 'hit', 'damage'], die: ['death', 'die', 'dying', 'fall'] };
  function mkRigFig(o) {
    const T = MODELS[o.model], rig = HumanoidRig.createHumanoidRig(T.gltf, { height: MODEL_H, name: o.model });
    if (T.gltf.animations.length) rig.addClips(T.gltf.animations); else if (T.gltf.animSrc) rig.retargetClipsFrom(T.gltf.animSrc);
    const g = new THREE.Group(), body = new THREE.Group(), mats = []; g.add(body); body.add(rig.root);
    rig.root.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; m.material = Array.isArray(m.material) ? m.material.map(charMat) : charMat(m.material); mats.push(...[].concat(m.material)); } });
    const wep = new THREE.Group(); if (!rig.attachToBone('RightHand', wep, { rotation: [-Math.PI / 2, 0, 0] })) { wep.position.set(.2, .5, .1); body.add(wep); }
    const clip = {}; for (const k in CLIPQ) { const n = rig.clipNames.find(c => CLIPQ[k].some(q => c.toLowerCase().includes(q))); if (n) clip[k] = n; }
    const dummy = () => [new THREE.Object3D(), new THREE.Object3D()];
    return { g, body, legs: dummy(), arms: dummy(), wep, ph: 0, ang: 0, lx: null, lz: null, o, rig, clip, mats, once: 0 };
  }
  function mkFig(o) {
    if (o.model && MODELS[o.model]) return MODELS[o.model].rig ? mkRigFig(o) : mkModelFig(o);
    if (o.model) loadModel(o.model);
    const g = new THREE.Group(), body = new THREE.Group(); g.add(body); const s = o.fat ? 1.3 : 1, sm = M(o.skin || '#c99870'), cm = M(o.robe || o.shirt || '#3b6ea5'), pm = M(o.pants || '#2c2f36'), hm = M(o.hair || '#1b1410');
    const legs = [], arms = []; for (const sx of [-.085, .085]) { const p = new THREE.Group(); p.position.set(sx * s, .44, 0); box(.14 * s, .44, .16, o.robe ? cm : pm, 0, -.22, 0, p); box(.15 * s, .07, .22, M('#1c1c1c'), 0, -.42, .03, p); legs.push(p); body.add(p); }
    if (o.robe) box(.4 * s, .72, .26 * s, cm, 0, .5, 0, body); else box(.38 * s, .44, .22 * s, cm, 0, .65, 0, body);
    if (o.vest) box(.4 * s, .3, .24 * s, M(o.vest), 0, .68, 0, body);
    for (const sx of [-1, 1]) { const p = new THREE.Group(); p.position.set(sx * .25 * s, .85, 0); box(.1, .3, .12, cm, 0, -.15, 0, p); box(.09, .14, .1, sm, 0, -.36, 0, p); arms.push(p); body.add(p); }
    const hd = new THREE.Mesh(new THREE.SphereGeometry(.135, 12, 9), sm); hd.position.y = 1.0; hd.castShadow = true; body.add(hd);
    if (o.hat === 'hijab' || o.hat === 'shemagh') { const c = new THREE.Mesh(new THREE.SphereGeometry(.165, 12, 9), M(o.hatc)); c.position.set(0, 1.01, -.035); c.castShadow = true; body.add(c); box(.3, .2, .12, M(o.hatc), 0, .84, -.1, body); if (o.hat === 'shemagh') { const a = cyl(.15, .15, .03, 12, M('#111111'), 0, 1.1, -.01, body); a.castShadow = false; } }
    else if (o.hat === 'cap') { cyl(.14, .14, .08, 12, M(o.hatc), 0, 1.11, 0, body); box(.2, .02, .14, M(o.hatc), 0, 1.08, .15, body); }
    else if (o.hat === 'helmet') { const c = new THREE.Mesh(new THREE.SphereGeometry(.16, 12, 6, 0, 6.3, 0, 1.6), M(o.hatc)); c.position.y = 1.03; c.castShadow = true; body.add(c); }
    else if (!o.bald) { const c = new THREE.Mesh(new THREE.SphereGeometry(.142, 12, 6, 0, 6.3, 0, 1.5), hm); c.position.set(0, 1.01, -.012); body.add(c); }
    if (o.beard) box(.16, .09, .06, hm, 0, .92, .1, body, true); if (o.stache) box(.12, .03, .04, hm, 0, .96, .125, body, true);
    if (o.bag) box(.16, .22, .1, M('#f1f1f1'), .3 * s, .45, .25, body);
    const wep = new THREE.Group(); wep.position.set(.26, .62, .12); body.add(wep);
    if (o.z) { for (const a of arms) a.rotation.x = -1.35; g.scale.set(o.fat ? .82 : .95, .97, o.fat ? .82 : .95); }
    return { g, body, legs, arms, wep, ph: rnd() * 6, ang: 0, lx: null, lz: null, o };
  }
  function mkCat() { const g = new THREE.Group(), body = new THREE.Group(); g.add(body); const m = M('#e39a3b'); box(.14, .13, .34, m, 0, .17, 0, body); box(.13, .12, .12, m, 0, .27, .2, body); box(.03, .05, .03, m, -.04, .35, .2, body); box(.03, .05, .03, m, .04, .35, .2, body); const tl = box(.03, .22, .03, m, 0, .3, -.2, body); const legs = []; for (const [x, z] of [[-.05, .12], [.05, .12], [-.05, -.12], [.05, -.12]]) { const p = new THREE.Group(); p.position.set(x, .12, z); box(.04, .12, .04, m, 0, -.06, 0, p); body.add(p); legs.push(p); } return { g, body, legs, arms: [], wep: new THREE.Group(), ph: 0, ang: 0, lx: null, lz: null, o: {}, tail: tl }; }
  const WEP = { pipe: [.6, '#aab0b6'], wrench: [.6, '#7c2d2d'], cleaver: [.35, '#d0d5da'], bat: [.7, '#7a5a36'], pistol: [.22, '#222222'], rifle: [.7, '#3a2c1c'] };
  const WGLB = { rifle: ['W01', .78] };
  function setWep(f, id) { if (f.wepId === id) return; f.wepId = id; while (f.wep.children.length) f.wep.remove(f.wep.children[0]); const w = WEP[id]; if (!w) return;
    if (WGLB[id]) { const [k, len] = WGLB[id], hold = prop(k, 0, 0, len, { parent: f.wep, rot: -Math.PI / 2, center: true }); hold.position.set(0, -.04, len * .32); return; } box(.06, .06, w[0], new THREE.MeshStandardMaterial({ color: w[1], metalness: .5, roughness: .5 }), 0, 0, w[0] / 2, f.wep); if (id === 'cleaver') box(.02, .16, .2, M('#d0d5da', { metalness: .6 }), 0, .05, .3, f.wep); if (id === 'bat') box(.2, .03, .24, M('#8a9096', { metalness: .5 }), 0, 0, .75, f.wep); }
  const CARRYC = { water: '#3d8fd6', samoon: '#d9a35a', veg: '#4f9a3a', dates: '#7a4a22', fuel: '#c0392b', bandage: '#f2f2f2', medkit: '#e74c3c', ammo9: '#5a5a3a', ammo7: '#5a5a3a', scrap: '#8a8f96', parts: '#6a6f76', can: '#b0b6bc', body: '#6a7a5a' };
  function carry(f, it) { if (!f || !f.body) return; if (!f.cbox) { f.cbox = new THREE.Mesh(new THREE.BoxGeometry(.32, .24, .26), M('#aaa')); f.cbox.position.set(0, .62, .3); f.cbox.castShadow = true; f.body.add(f.cbox); } f.cbox.visible = !!it; if (it && f.cit !== it) { f.cit = it; f.cbox.material = M(CARRYC[it] || '#b08a5a'); } if (it) { f.arms[0].rotation.x = -1.2; f.arms[1].rotation.x = -1.2; } }
  let stG = null;
  function stations(list) {
    if (stG) scene.remove(stG); stG = new THREE.Group(); scene.add(stG);
    for (const o of list || []) { const x = o.x / 16, z = o.y / 16, g = new THREE.Group(); g.position.set(x, 0, z); stG.add(g);
      if (o.k === 'stove') { box(.9, .8, .6, M('#3a3a3e', { metalness: .5 }), 0, .4, 0, g); box(.7, .06, .5, M('#e86a2a', { emissive: '#e86a2a', emissiveIntensity: .8 }), 0, .83, 0, g, true); cyl(.16, .14, .22, 10, M('#9aa0a6', { metalness: .6 }), .18, .97, 0, g); }
      else if (o.k === 'tank') { cyl(.42, .42, 1.1, 14, M('#2f6fa8', { metalness: .3 }), 0, .55, 0, g); cyl(.06, .06, .5, 6, M('#999'), .5, .3, 0, g); for (let i = 0; i < (o.n || 0); i++) cyl(.1, .1, .3, 8, M('#6cb4ff'), -.6 + (i % 4) * .22, .15, .55 + ((i / 4) | 0) * .22, g); }
      else if (o.k === 'still') { cyl(.5, .5, .9, 14, M('#c9c3b2', { metalness: .4 }), 0, .45, 0, g); cyl(.07, .07, 1.6, 6, M('#555'), .45, .8, 0, g); for (let i = 0; i < (o.n || 0); i++) box(.2, .28, .14, M('#c0392b'), -.6 + (i % 4) * .24, .14, .6 + ((i / 4) | 0) * .2, g); }
      else if (o.k === 'bench') { box(1.2, .75, .55, M('#d8d8d8'), 0, .38, 0, g); box(.14, .2, .14, M('#3a9a6a'), -.3, .85, 0, g); box(.1, .25, .1, M('#c84a4a'), .1, .87, 0, g); box(.2, .12, .2, M('#e8e8e8'), .38, .81, 0, g); }
      else if (o.k === 'anvil') { box(1.1, .75, .6, M('#5a4a3a'), 0, .38, 0, g); box(.35, .2, .2, M('#333', { metalness: .7 }), -.2, .85, 0, g); for (let i = 0; i < (o.n || 0); i++) box(.22, .14, .16, M('#5a5a3a'), .55 + (i % 3) * .24, .07, .5 + ((i / 3) | 0) * .2, g); }
      else if (o.k === 'bed') { box(.7, .35, 1.5, M('#e8e8e8'), 0, .18, 0, g); box(.6, .1, .3, M('#fff'), 0, .4, -.55, g); }
      else if (o.k === 'dummy') { cyl(.05, .05, 1.2, 6, M('#6a4a2a'), 0, .6, 0, g); box(.36, .5, .2, M('#c9b27a'), 0, 1, 0, g); cyl(.14, .14, .2, 8, M('#c9b27a'), 0, 1.38, 0, g); }
      else if (o.k === 'crop') { const st = o.n || 0; box(1, .06, 1, M('#5a4026'), 0, .03, 0, g, true); if (st > 0) for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) { const hh = .12 + st * .14; box(.12, hh, .12, M(st >= 3 ? '#7aa83a' : '#4f8a3a'), -.36 + i * .24, hh / 2 + .05, -.3 + j * .3, g); if (st >= 3) box(.08, .08, .08, M('#d0402a'), -.36 + i * .24, hh + .07, -.3 + j * .3, g); } }
      else if (o.k === 'pile') { for (let i = 0; i < Math.min(12, o.n || 0); i++) box(.3, .22, .26, M(CARRYC[o.it] || '#b08a5a'), (i % 4) * .32 - .48, .11 + ((i / 8) | 0) * .23, (((i / 4) | 0) % 2) * .3, g); }
    } }
  const dmp = (c, g, r, dt) => c + (g - c) * (1 - Math.exp(-r * dt));
  function upd(key, mk, x, y, dt, st) {
    let f = figs.get(key); if (!f) { f = mk(); figs.set(key, f); scene.add(f.g); f.walk = 0; f.spd = 0; f.fallK = st.fall ? 1 : 0; f.hitT = 0; f.swPrev = 0; }
    f.used = true; const X = x / 16, Z = y / 16; let moving = false, v = 0;
    if (f.lx != null) { const dx = X - f.lx, dz = Z - f.lz, d = Math.hypot(dx, dz); if (d > .0015 && d < 2) { moving = true; if (st.face == null) f.tAng = Math.atan2(dx, dz); v = d / Math.max(dt, .001); } }
    if (st.face != null) f.tAng = st.face; f.lx = X; f.lz = Z;
    if (f.tAng != null) { let da = f.tAng - f.ang; da = Math.atan2(Math.sin(da), Math.cos(da)); f.ang += da * Math.min(1, dt * 12); }
    f.g.position.set(X, 0, Z); f.g.rotation.y = f.ang; if (st.scale) f.g.scale.setScalar(st.scale);
    // hit reaction: per-actor freeze (~60 ms) + recoil + flash; the rest of the world keeps moving
    if (st.hit && !f.wasHit) f.hitT = .24; f.wasHit = !!st.hit; if (f.hitT > 0) f.hitT -= dt;
    const frozen = f.hitT > .18, hk = f.hitT > 0 ? Math.sin(f.hitT / .24 * Math.PI) : 0;
    if (f.mats) for (const m of f.mats) m.userData.flash.value = st.hit ? 1 : f.hitT > 0 ? f.hitT * 2 : 0;
    // continuous gait weight (never a per-frame on/off square wave)
    f.walk = dmp(f.walk, moving ? 1 : 0, moving ? 9 : 5, dt); f.spd = dmp(f.spd, v, 6, dt);
    f.fallK = dmp(f.fallK, st.fall ? 1 : 0, st.fall ? 7 : 4, dt);
    if (f.rig) return updRig(f, st, dt, moving);
    if (!frozen) f.ph += dt * f.walk * (st.z ? 5 : 10);
    const sw = Math.sin(f.ph) * (st.z ? .45 : .7) * f.walk, J = st.swing ? 34 : 16, L = f.legs, A = f.arms;
    if (L.length === 4) { L[0].rotation.x = sw; L[3].rotation.x = sw; L[1].rotation.x = -sw; L[2].rotation.x = -sw; if (f.tail) f.tail.rotation.z = Math.sin(t * 3) * .3; }
    else { const la = f.legAmp || 1; L[0].rotation.x = dmp(L[0].rotation.x, sw * la, J, dt); L[1].rotation.x = dmp(L[1].rotation.x, -sw * la, J, dt);
      let a0, a1, rz = 0;
      if (st.z) { a0 = -1.35 + Math.sin(f.ph * .7 + t * .8) * .14; a1 = -1.35 - Math.sin(f.ph * .7 + t * .8) * .14; rz = Math.sin(f.ph * .5 + t * .6) * .14; }
      else if (st.work && !moving) { a0 = -1.1 + Math.sin(t * 7 + f.ph) * .45; a1 = -1.1 - Math.sin(t * 7 + f.ph) * .45; rz = Math.sin(t * 3.5) * .05; }
      else { a0 = -sw * .7 + Math.sin(t * 1.7 + f.ph) * .04 * (1 - f.walk); a1 = st.swing ? -1.6 + st.swing * 9 : sw * .7 - Math.sin(t * 1.7 + f.ph) * .04 * (1 - f.walk); }
      A[0].rotation.x = dmp(A[0].rotation.x, a0, J, dt); A[1].rotation.x = dmp(A[1].rotation.x, a1, st.swing ? 40 : J, dt); f.body.rotation.z = dmp(f.body.rotation.z, rz, 8, dt); }
    const bob = Math.abs(Math.sin(f.ph)) * .035 * f.walk + Math.sin(t * 2 + f.ph) * .006 * (1 - f.walk);
    f.body.rotation.x = -1.5 * f.fallK - .42 * hk; f.body.position.set(0, .16 * f.fallK + (1 - f.fallK) * bob, .5 * f.fallK - .05 * hk);
    f.g.visible = !st.hide; return f;
  }
  function updRig(f, st, dt, moving) {
    const r = f.rig, c = f.clip; r.syncTransform(0, 0, 0, 0, dt, { speed01: f.walk * (st.z ? .55 : 1) });
    if (f.once > 0) f.once -= dt;
    const swingUp = st.swing && !f.swPrev; f.swPrev = st.swing;
    if (st.fall && c.die) { if (!f.dead) { f.dead = 1; r.playOnce(c.die, { holdEnd: true, fade: .12 }); } }
    else { if (f.dead) { f.dead = 0; f.once = 0; }
      if (st.hit && f.hitT > .2 && c.hurt) { r.playOnce(c.hurt, { fade: .08 }); f.once = .35; }
      else if (swingUp && c.attack) { r.playOnce(c.attack, { fade: .06, timeScale: 1.6 }); f.once = .45; }
      if (f.once <= 0) { const k = f.walk > .45 ? (f.spd > 3.2 && !st.z && c.run ? 'run' : 'walk') : 'idle'; if (c[k]) r.playClip(c[k], { fade: .2, timeScale: k === 'walk' && st.z ? .7 : 1 }); else if (c.idle) r.playClip(c.idle, { fade: .2 }); } }
    if (st.fall && !c.die) { f.body.rotation.x = -1.5 * f.fallK; f.body.position.set(0, .16 * f.fallK, .5 * f.fallK); } else { f.body.rotation.x = 0; f.body.position.set(0, 0, 0); }
    r.update(Math.min(dt, 1 / 30)); f.g.visible = !st.hide; return f;
  }

  // ------------------------------------------------------------ lighting by time of day
  const cA = new THREE.Color(), cB = new THREE.Color(), lerpC = (a, b, k) => cA.set(a).lerp(cB.set(b), k).clone();
  function setTime(h, st) {
    const day = h >= 5.5 && h <= 18.5, ph = day ? (h - 5.5) / 13 : ((h < 5.5 ? h + 24 : h) - 18.5) / 11, el = Math.sin(ph * Math.PI) * (day ? 1.15 : .7) + .06, az = -1.9 + ph * 2.6, low = Math.max(0, 1 - el / .55);
    const edge = Math.min(1, Math.min(Math.abs(h - 5.5), Math.abs(h - 18.5)) / 1.1);
    sun.color.copy(day ? lerpC('#fff4e0', '#ff9a4a', low * low) : new THREE.Color('#7d93c8')); sun.intensity = (day ? 2.6 - low * .9 : .22) * (day ? Math.max(.12, edge) : 1);
    const d = 90; sun.position.set(tgt.x + Math.cos(az) * Math.cos(el) * d, Math.sin(el) * d, tgt.z + Math.sin(az) * Math.cos(el) * d - 20 * Math.cos(el)); sun.target.position.copy(tgt);
    const s = view * 2.6 + 12, c = sun.shadow.camera; c.left = -s; c.right = s; c.top = s; c.bottom = -s; c.near = 1; c.far = 260; c.updateProjectionMatrix();
    hemi.intensity = day ? .32 + .3 * edge : .17; hemi.color.copy(day ? lerpC('#c4d6ea', '#e6a67a', low * low) : new THREE.Color('#33427a')); hemi.groundColor.set(day ? '#8a7a5a' : '#0c0e1a');
    const useEnv = !MOB && !window.__noEnv; if (useEnv) hemi.intensity *= .62; const ek = !day ? 'night' : low > .55 || edge < .6 ? 'dusk' : 'day'; if (ek !== envK) { envK = ek; scene.environment = useEnv && ENV ? ENV[ek] : null; }
    fog.color.copy(day ? lerpC('#c8b796', '#a8704c', low) : new THREE.Color('#090c16')); if (!day && edge < 1) fog.color.lerp(cB.set('#3a2a30'), 1 - edge); scene.background = fog.color;
    renderer.toneMappingExposure = day ? .8 + low * .12 : .95; st.edge = edge;
    const sk = STORM.k; if (sk > .01) { fog.color.lerp(cB.set(day ? '#c08a52' : '#2a2018'), sk * .85); scene.background = fog.color; sun.intensity *= 1 - sk * .55; hemi.color.lerp(cB.set('#d9a06a'), sk * .5); }
    RIM.value.set(day ? '#ffe7c4' : '#8fa8ff'); RIMK.value = day ? .2 : .4;
    fill.intensity = day ? .08 * (1 - edge) : .14; fill.position.copy(cam.position); fill.target.position.copy(tgt);
    const on = !day || edge < .35, near = on ? lamps.slice().sort((a, b) => Math.hypot(a.x - tgt.x, a.z - tgt.z) - Math.hypot(b.x - tgt.x, b.z - tgt.z)) : [];
    if (st.lampsOn !== on) { st.lampsOn = on; lamps.forEach(l => l.mesh.material.emissiveIntensity = on ? 3 : 0); }
    lampLights.forEach((l, i) => { const p = near[i]; if (!p) { l.intensity = 0; return; } l.intensity = 17; l.position.set(p.x, 4.1, p.z); l.target.position.set(p.x + .2, 0, p.z + .3); });
    return on;
  }
  const lst = {}, STORM = { k: 0 };
  // جثث فيزيائية (Jolt): مجسم الزومبي يطير ويتدحرج بدل ما يختفي
  const deadFigs = [];
  function corpses(G, R, play, dt) {
    if (!window.Ragdoll) return;
    const q = R.corpseQ; if (q && q.length) {
      for (const d of q.splice(0)) {
        if (!Ragdoll.ready) continue;
        const f = mkFig(d.look); f.g.rotation.y = Math.atan2(-d.kx, -d.ky);
        if (d.scale) f.g.scale.setScalar(d.scale);
        if (f.rig) { const c = f.clip; if (c && c.die) f.rig.playOnce(c.die, { holdEnd: true, fade: .1 }); }
        else if (f.arms && f.arms.length === 2) { f.arms[0].rotation.x = -1.35; f.arms[1].rotation.x = -1.2; }
        scene.add(f.g);
        if (Ragdoll.spawn(f.g, d.x / 16, d.y / 16, d.kx / 16, d.ky / 16, d.scale || 1)) deadFigs.push({ f, t: 2.5 }); else scene.remove(f.g);
      }
    }
    for (let i = deadFigs.length - 1; i >= 0; i--) { const e = deadFigs[i]; e.t -= dt; if (e.f.rig && e.t > 0) e.f.rig.update(Math.min(dt, 1 / 30)); if (!e.f.g.parent || e.t <= 0) deadFigs.splice(i, 1); }
    const v = play && G.inVeh >= 0 ? G.veh[G.inVeh] : null;
    Ragdoll.step(dt, scene, v, v ? (VLEN[v.t] || 2.3) : 0);
  }

  // ------------------------------------------------------------ per-frame
  function frame(G, R, play, LOOK, zlookOf, dt) {
    t += dt; view = 33 / R.cam.z; tgt.set(R.cam.x / 16 + (R.shake > 0 ? (Math.random() - .5) * .15 : 0), 0, R.cam.y / 16);
    const a = innerWidth / innerHeight; cam.left = -view * a; cam.right = view * a; cam.top = view; cam.bottom = -view; cam.updateProjectionMatrix();
    cam.position.set(tgt.x + Math.sin(YAW) * Math.cos(PITCH) * 160, Math.sin(PITCH) * 160, tgt.z + Math.cos(YAW) * Math.cos(PITCH) * 160); cam.lookAt(tgt); cam.updateMatrixWorld();
    const pb = play ? (R.pb || 0) : 0, see = e => { const b = World.bAt(e.x >> 4, e.y >> 4); return b === 0 || b === pb; };
    const fl = play ? (G.floor || 0) : 0;
    for (let i = 0; i < bld.length; i++) { const ins = i + 1 === pb, e = bld[i]; e.shell.visible = !ins; e.inside.visible = ins; if (e.fl) for (let f = 0; f < 3; f++) e.fl[f].visible = f === fl; }
    bridgeG.visible = play && !!G.links.mp && (G.map || 'home') === 'home'; for (const p of pads) p.g.visible = play && !!G.links[p.k] && fl === 0 && (p.b === 0 || p.b === pb);
    for (const k in gates) gates[k].visible = !World.gates[k].open;
    for (const f of figs.values()) f.used = false;
    for (const z of R.act) upd(z, () => mkFig(z.look), z.x, z.y, dt, { z: 1, hit: z.flash > 0, fall: z.fall > 0, hide: !see(z), scale: z.type === 'boss' ? 2 : z.type === 'giant' ? 1.6 : z.type === 'ali' ? 1 : 0 });
    if (play) {
      for (const b of (R.bodies || [])) upd(b, () => mkFig(b.look), b.x, b.y, dt, { z: 1, fall: true, hide: !see(b) || fl > 0 });
      for (const d of (R.defs || [])) { const f = upd(d, () => mkFig(d.look), d.x, d.y, dt, { hide: !see(d) || fl > 0, face: d.face }); setWep(f, d.kind === 'soldier' ? 'rifle' : 'pipe'); }
      for (const n of R.npcs) { const f = upd(n, () => n.id === 'cat' ? mkCat() : mkFig(LOOK[n.id] || LOOK.sv0), n.x, n.y, dt, { hide: n.hidden || !see(n) || fl > 0, work: n.work, fall: n.lie, face: n.face }); carry(f, n.carry && n.carry[0]); setWep(f, n.gun || ''); }
      for (const p of (R.patients || [])) upd(p, () => mkFig(p.look), p.x, p.y, dt, { fall: true, hide: !see(p) || fl > 0 });
      const pf = upd(G, () => mkFig(LOOK.player), G.x, G.y, dt, { hide: G.inVeh >= 0 || (R.inv > 0 && Math.floor(t * 20) % 2 === 1), face: (R.atk > 0 || R.mouse.t > 0) ? Math.PI / 2 - R.aim : null, swing: R.swing > 0 ? R.swing : 0, hit: R.inv > .38 && R.inv <= .5 }); setWep(pf, G.cur); ring.visible = pf.g.visible && !R.lapse; ring.position.set(pf.g.position.x, .03, pf.g.position.z); ring.material.opacity = .4 + Math.sin(t * 3) * .12;
      G.veh.forEach((v, i) => { const key = v.t + (v.up.armor ? 1 : 0); let o = vehs[i]; if (!o || o.key !== key) { if (o) scene.remove(o.g); o = vehs[i] = { key, g: car(v.t, v.up.armor) }; scene.add(o.g); } o.g.visible = !v.gone && (v.map || 'home') === (G.map || 'home'); o.g.position.set(v.x / 16, 0, v.y / 16); o.g.rotation.y = -v.a; });
      for (const p of picks) { p.g.visible = !G.taken[p.p.id] && (!p.p.b || p.p.b === pb); p.g.position.y = .45 + Math.sin(t * 3 + p.p.x) * .08; p.g.rotation.y = t * 1.5; }
    } else { for (const v of vehs) if (v) v.g.visible = false; for (const p of picks) p.g.visible = false; }
    // cinematic extras (intro time-lapse): civilians and moving cars
    wreckG.visible = !R.lapse;
    for (const o of xcars.values()) o.used = false;
    if (R.lapse) { for (const e of R.lapse.civ) upd(e, () => mkFig(e.look), e.x, e.y, dt, { z: e.z, fall: e.fall > 0, hide: e.hide });
      for (const c of R.lapse.cars) { let o = xcars.get(c); if (!o) { o = { g: car(c.t, 0, false) }; if (c.col) o.g.children[0].material = new THREE.MeshStandardMaterial({ color: c.col, roughness: .5, metalness: .3 }); xcars.set(c, o); scene.add(o.g); } o.used = true; o.g.visible = !c.hide; o.g.position.set(c.x / 16, 0, c.y / 16); o.g.rotation.y = -c.a; } }
    for (const [k, o] of xcars) if (!o.used) { scene.remove(o.g); xcars.delete(k); }
    for (const [k, f] of figs) if (!f.used) { scene.remove(f.g); figs.delete(k); }
    corpses(G, R, play, dt);
    beam.visible = play && !!R.objT && Math.hypot(R.objT.x - G.x, R.objT.y - G.y) > 40; if (beam.visible) { beam.position.set(R.objT.x / 16, 8, R.objT.y / 16); beam.material.opacity = .22 + Math.sin(t * 4) * .1; }
    const night = setTime(G.time % 24, lst);
    flash.intensity = play && night ? (G.inVeh >= 0 ? 2.2 : 1.5) : 0; flash.distance = G.inVeh >= 0 ? 15 : 10; flash.position.set(G.x / 16, 1.6, G.y / 16);
    mallL.intensity = play && night && G.flags.gen ? 1.6 : 0; homeL.intensity = play && night && G.shel.gen ? 1.3 : 0;
    if (!play) ring.visible = false;
    STORM.k += ((play && G.storm ? 1 : 0) - STORM.k) * Math.min(1, dt * .5);
    fog.near = 160 - view * (.4 + STORM.k * 1.2); fog.far = 160 + view * (6 - STORM.k * 4.6);
    // adaptive resolution: sharper on capable GPUs, steps down when frames run long (hysteresis avoids flapping)
    const now = performance.now(); if (lastNow && now - lastNow < 250) emaMs = emaMs * .94 + (now - lastNow) * .06; lastNow = now;
    if (!window.__noRender && !window.__fixedDpr && now - dprT > 2000) { dprT = now; let p = renderer.getPixelRatio(); const p0 = p;
      if (emaMs > 26 && p > DPR_MIN) { p = Math.max(DPR_MIN, p - .25); dprHold = now + 20000; } else if (emaMs < 18.5 && p < DPR_MAX && now > dprHold) p = Math.min(DPR_MAX, p + .25);
      if (p !== p0) { renderer.setPixelRatio(p); renderer.setSize(innerWidth, innerHeight, false); } }
    // sun direction in view space for the skin scattering term; strength follows sunlight
    SUNV.value.copy(sun.position).sub(sun.target.position).normalize().transformDirection(cam.matrixWorldInverse); SSSC.value.copy(sun.color).multiplyScalar(night ? .05 : Math.min(1, sun.intensity / 2.6) * .32);
    if (window.VFX) { const vv = play && G.inVeh >= 0 ? G.veh[G.inVeh] : null, tl = vv ? T[I(vv.x >> 4, vv.y >> 4)] : 0;
      VFX.update({ dt, tgt, view, day: !night, edge: lst.edge == null ? 1 : lst.edge, night, fogCol: fog.color, storm: play ? (G.storm ? Math.min(1, G.storm.k || 1) : 0) : 0,
        lamps: lampLights.map(l => ({ x: l.position.x, z: l.position.z, on: l.intensity > 0 })), veh: vv && !window.__noBlur ? { x: vv.x / 16, z: vv.y / 16, a: vv.a, sp: vv.sp, sand: tl === 0 || tl === 10 || tl === 8 } : null }); }
    if (!window.__noRender) { if (window.VFX) VFX.render(); else renderer.render(scene, cam); }
  }
  const v3 = new THREE.Vector3();
  function project(x, y, h) { v3.set(x / 16, h || 0, y / 16).project(cam); return { x: (v3.x + 1) / 2 * innerWidth, y: (1 - v3.y) / 2 * innerHeight }; }
  function pick(mx, my) { // screen px -> point on the ground plane, in game px
    v3.set(mx / innerWidth * 2 - 1, 1 - my / innerHeight * 2, -1).unproject(cam); const d = cam.getWorldDirection(new THREE.Vector3()), k = -v3.y / d.y; return { x: (v3.x + d.x * k) * 16, y: (v3.z + d.z * k) * 16 };
  }
  // screen-space input (right, down) -> world direction
  // camera turns to stay behind the heading (h = atan2(dx, dz)); walking toward the camera does not flip it
  function follow(h, dt, rate) { let d = h + Math.PI - YAW; d = Math.atan2(Math.sin(d), Math.cos(d)); if (Math.abs(d) > 2.2) return; const m = rate * dt; YAW += Math.max(-m, Math.min(m, d * Math.min(1, dt * 3) * 1.4)); }
  const resetYaw = () => { YAW = 0.62; };
  const toWorld = (ix, iy) => window.__flat ? [ix, iy] : [ix * Math.cos(YAW) + iy * Math.sin(YAW), -ix * Math.sin(YAW) + iy * Math.cos(YAW)];
  return { renderer: () => renderer, scene: () => scene, init, build, resize, frame, project, pick, toWorld, follow, resetYaw, stations, yaw: () => window.__flat ? 0 : YAW };
})();
