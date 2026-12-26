// IBRA ZOMBIE - visual effects layer on top of View3D:
// GPU particle system (dust, smoke, embers, vehicle trails, blowing sand), height-fog slices (volumetric look),
// lamp light shafts, and a speed-based motion blur post pass with ACES tone mapping.
window.VFX = (() => {
  let scene, renderer, cam, mob = false, on = false, t = 0;
  // shared GLSL value noise / fbm
  const NOISE = `
    float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
    float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }`;
  const OUT = `\n#include <tonemapping_fragment>\n#include <encodings_fragment>\n`;

  // ------------------------------------------------------------------ particles
  const KIND = { dust: 0, smoke: 1, trail: 2, sand: 3, ember: 4, fire: 5 };
  function mkSys(n, additive) {
    const g = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), col = new Float32Array(n * 4), size = new Float32Array(n);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aCol', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uScale: { value: 100 } },
      vertexShader: `attribute vec4 aCol; attribute float aSize; uniform float uScale; varying vec4 vC;
        void main(){ vC = aCol; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aSize * uScale; }`,
      fragmentShader: `varying vec4 vC; void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d, d) * 4.0; if (r > 1.0) discard; float a = (1.0 - r); a *= a;
        gl_FragColor = vec4(vC.rgb, vC.a * a); ${OUT} }` });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 3;
    return { n, pts, g, pos, col, size, live: 0, x: new Float32Array(n * 3), v: new Float32Array(n * 3), life: new Float32Array(n), max: new Float32Array(n), k: new Uint8Array(n), s0: new Float32Array(n), s1: new Float32Array(n), c: new Float32Array(n * 4), idx: 0 };
  }
  let soft, glow;
  function emit(sys, k, x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a) {
    const i = sys.idx; sys.idx = (sys.idx + 1) % sys.n;
    sys.x[i * 3] = x; sys.x[i * 3 + 1] = y; sys.x[i * 3 + 2] = z; sys.v[i * 3] = vx; sys.v[i * 3 + 1] = vy; sys.v[i * 3 + 2] = vz;
    sys.life[i] = life; sys.max[i] = life; sys.k[i] = k; sys.s0[i] = s0; sys.s1[i] = s1; sys.c[i * 4] = r; sys.c[i * 4 + 1] = g; sys.c[i * 4 + 2] = b; sys.c[i * 4 + 3] = a;
  }
  const R = (a, b) => a + Math.random() * (b - a);
  function simulate(sys, dt, wind) {
    let n = 0;
    for (let i = 0; i < sys.n; i++) {
      if (sys.life[i] <= 0) continue; sys.life[i] -= dt; if (sys.life[i] <= 0) continue;
      const k = sys.k[i], j = i * 3, u = 1 - sys.life[i] / sys.max[i];
      // forces per kind: smoke/fire rise and spread with the wind, sand is driven hard by it, trails settle
      if (k === KIND.smoke || k === KIND.fire || k === KIND.ember) { sys.v[j] += wind.x * dt * .35; sys.v[j + 2] += wind.y * dt * .35; }
      else if (k === KIND.sand) { sys.v[j] += (wind.x * 1.4 - sys.v[j]) * dt * 2; sys.v[j + 2] += (wind.y * 1.4 - sys.v[j + 2]) * dt * 2; sys.v[j + 1] += (Math.sin(t * 7 + i) * .25 - sys.v[j + 1]) * dt * 3; }
      else if (k === KIND.trail) { sys.v[j] *= 1 - dt * 1.8; sys.v[j + 2] *= 1 - dt * 1.8; sys.v[j + 1] = Math.max(sys.v[j + 1] - dt * .6, -.05); }
      else if (k === KIND.dust) { sys.v[j] += (wind.x * .15 - sys.v[j]) * dt * .5 + Math.sin(t * .9 + i) * dt * .05; sys.v[j + 2] += (wind.y * .15 - sys.v[j + 2]) * dt * .5 + Math.cos(t * .8 + i) * dt * .05; }
      sys.x[j] += sys.v[j] * dt; sys.x[j + 1] += sys.v[j + 1] * dt; sys.x[j + 2] += sys.v[j + 2] * dt;
      const o = n * 3, oc = n * 4; sys.pos[o] = sys.x[j]; sys.pos[o + 1] = sys.x[j + 1]; sys.pos[o + 2] = sys.x[j + 2];
      const fade = k === KIND.dust ? Math.sin(u * Math.PI) : k === KIND.ember || k === KIND.fire ? (1 - u) : Math.min(1, u * 6) * (1 - u);
      let r = sys.c[i * 4], g = sys.c[i * 4 + 1], b = sys.c[i * 4 + 2];
      if (k === KIND.fire) { r = 1; g = .55 - u * .35; b = .12 * (1 - u); }
      if (k === KIND.ember) { g = sys.c[i * 4 + 1] * (1 - u * .6); }
      sys.col[oc] = r; sys.col[oc + 1] = g; sys.col[oc + 2] = b; sys.col[oc + 3] = sys.c[i * 4 + 3] * fade;
      sys.size[n] = sys.s0[i] + (sys.s1[i] - sys.s0[i]) * u; n++;
    }
    sys.live = n; sys.g.setDrawRange(0, n);
    for (const a of ['position', 'aCol', 'aSize']) { const at = sys.g.attributes[a]; at.needsUpdate = true; at.updateRange.offset = 0; at.updateRange.count = n * at.itemSize; }
  }

  // ------------------------------------------------------------------ height fog slices (volumetric look)
  let slices = [], fogU;
  function mkSlices() {
    fogU = { uTime: { value: 0 }, uCol: { value: new THREE.Color('#c8b796') }, uDens: { value: .1 }, uWind: { value: new THREE.Vector2(.4, .15) } };
    const ys = mob ? [.55] : [.25, .85, 1.7];
    ys.forEach((y, li) => {
      const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: Object.assign({ uLayer: { value: li / Math.max(1, ys.length - 1) } }, fogU),
        vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: `uniform float uTime; uniform vec3 uCol; uniform float uDens; uniform vec2 uWind; uniform float uLayer; varying vec3 vW; ${NOISE}
          void main(){ vec2 p = vW.xz * 0.075 + uWind * uTime * (0.6 + uLayer * 0.5) + uLayer * 13.7; float n = fbm(p); n = smoothstep(0.32, 0.85, n + vnoise(p * 2.7 - uWind * uTime * 0.4) * 0.3);
            float a = n * uDens * (1.15 - uLayer * 0.55); gl_FragColor = vec4(uCol, clamp(a, 0.0, 0.85)); ${OUT} }` });
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m); pl.rotation.x = -Math.PI / 2; pl.position.y = y; pl.renderOrder = 4; pl.frustumCulled = false; scene.add(pl); slices.push(pl);
    });
  }

  // ------------------------------------------------------------------ lamp light shafts
  let cones = [], coneMat;
  function mkCones(n) {
    coneMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uK: { value: 0 }, uTime: { value: 0 } },
      vertexShader: `varying float vY; varying vec3 vN; varying vec3 vW; void main(){ vY = uv.y; vN = normalize(normalMatrix * normal); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform float uK; uniform float uTime; varying float vY; varying vec3 vN; varying vec3 vW; ${NOISE}
        void main(){ float edge = pow(1.0 - abs(vN.z), 1.5); float a = vY * vY * (0.35 + 0.65 * (1.0 - edge)) * uK; a *= 0.75 + 0.5 * fbm(vW.xz * 0.9 + vec2(uTime * 0.15, 0.0) + vW.y * 0.6);
          gl_FragColor = vec4(vec3(1.0, 0.82, 0.55) * a * 0.2, 1.0); ${OUT} }` });
    const geo = new THREE.ConeGeometry(2.3, 4.0, 24, 1, true); geo.translate(0, -2, 0);
    for (let i = 0; i < n; i++) { const c = new THREE.Mesh(geo, coneMat); c.visible = false; c.renderOrder = 5; scene.add(c); cones.push(c); }
  }

  // ------------------------------------------------------------------ motion blur post pass (ACES applied in the quad)
  let rt = null, qScene, qCam, qMat;
  function mkPost() {
    const sz = renderer.getDrawingBufferSize(new THREE.Vector2());
    rt = new THREE.WebGLRenderTarget(sz.x, sz.y, { type: THREE.HalfFloatType, samples: renderer.capabilities.isWebGL2 ? 4 : 0 });
    qMat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { tDiffuse: { value: rt.texture }, uVel: { value: new THREE.Vector2() }, uK: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 uVel; uniform float uK; varying vec2 vUv;
        void main(){ vec2 c = vUv - 0.5; float edge = smoothstep(0.08, 0.55, length(c * vec2(1.6, 1.0)));
          vec2 v = (uVel + c * 0.035 * uK) * edge; vec4 s = vec4(0.0); float w = 0.0;
          for (int i = 0; i < 10; i++) { float f = float(i) / 9.0 - 0.5; float k = 1.0 - abs(f) * 0.8; s += texture2D(tDiffuse, vUv + v * f) * k; w += k; }
          gl_FragColor = vec4((s / w).rgb, 1.0); ${OUT} }` });
    qScene = new THREE.Scene(); qCam = new THREE.Camera(); qScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), qMat));
  }

  // ------------------------------------------------------------------ public api
  const wind = new THREE.Vector2(.9, .35), lastTgt = new THREE.Vector3(), pv = new THREE.Vector3(), pv2 = new THREE.Vector3(), szv = new THREE.Vector2();
  let fireL, burning = [], emitAcc = 0, storm = 0, night = 0, blurK = 0, haveLast = false;
  function init(sc, rd, cm, isMob) {
    scene = sc; renderer = rd; cam = cm; mob = isMob; slices = []; cones = [];
    soft = mkSys(mob ? 700 : 2200, false); glow = mkSys(mob ? 250 : 700, true); scene.add(soft.pts, glow.pts);
    mkSlices(); mkCones(5); if (!mob && !rt) mkPost(); fireL = new THREE.PointLight(0xff8a3a, 0, 10, 1.6); scene.add(fireL); on = true;
  }
  function setBurning(list) { burning = list.slice(0, 6); }
  // ctx: { dt, tgt, view, day, edge, night, fogCol, storm, lamps:[{x,z,on}], veh:{x,z,a,sp,sand} | null, playing }
  function update(c) {
    if (!on) return; const dt = Math.min(c.dt, .05); t += dt; storm += ((c.storm || 0) - storm) * Math.min(1, c.dt * .6); night = c.night ? 1 : 0;
    wind.set(.9 + storm * 5, .35 + storm * 2.2);
    const tg = c.tgt, v = c.view, asp = innerWidth / innerHeight;
    // emitters
    const area = v * 1.7 * Math.max(1, asp);
    emitAcc += dt; const steps = Math.min(4, Math.floor(emitAcc / (1 / 60))); emitAcc -= steps / 60;
    for (let s = 0; s < steps; s++) {
      // floating dust motes (sunlit specks by day, cold motes at night)
      if (Math.random() < (mob ? .5 : 1.2)) { const dc = night ? [.55, .62, .85] : [1, .9, .7]; emit(soft, KIND.dust, tg.x + R(-area, area), R(.3, 3.2), tg.z + R(-area, area), 0, R(-.02, .05), 0, R(3, 6), .05, .07, dc[0], dc[1], dc[2], night ? .25 : .32); }
      // dust storm: dense blowing sand close to the ground
      if (storm > .05) for (let q = 0; q < (mob ? 2 : 6) * storm; q++) emit(soft, KIND.sand, tg.x - wind.x * 2 + R(-area, area), R(.05, 1.6), tg.z - wind.y * 2 + R(-area, area), wind.x * 1.2, 0, wind.y * 1.2, R(1, 2.2), R(.06, .12), R(.12, .3), .78, .6, .4, .5 * storm);
      // burning wrecks: fire core + embers + rising smoke
      for (const b of burning) { if (Math.abs(b.x - tg.x) > area + 6 || Math.abs(b.z - tg.z) > area + 6) continue;
        if (Math.random() < .7) emit(glow, KIND.fire, b.x + R(-.5, .5), R(.7, 1.1), b.z + R(-.5, .5), R(-.1, .1), R(.8, 1.5), R(-.1, .1), R(.35, .75), R(.8, 1.4), .2, 1, .5, .1, .75);
        if (Math.random() < .3) emit(glow, KIND.ember, b.x + R(-.4, .4), 1, b.z + R(-.4, .4), R(-.4, .4), R(1.2, 2.6), R(-.4, .4), R(.9, 1.8), .05, .03, 1, .62, .2, 1);
        if (Math.random() < .14) emit(soft, KIND.smoke, b.x + R(-.3, .3), R(.8, 1.3), b.z + R(-.3, .3), R(-.1, .1), R(.6, 1), R(-.1, .1), R(3, 4.5), R(.5, .7), R(1.4, 2.2), .1, .095, .09, .55); }
      // vehicle dust trail (much heavier on sand than on asphalt)
      if (c.veh && c.veh.sp > 40) { const vh = c.veh, k = Math.min(1, (vh.sp - 40) / 120), bx = vh.x - Math.cos(vh.a) * 1.1, bz = vh.z - Math.sin(vh.a) * 1.1;
        if (Math.random() < (vh.sand ? 1 : .35) * k) { const sc = vh.sand ? [.72, .62, .46] : [.55, .53, .5]; for (const sd of [-.45, .45]) emit(soft, KIND.trail, bx - Math.sin(vh.a) * sd, .12, bz + Math.cos(vh.a) * sd, -Math.cos(vh.a) * R(.5, 1.5) + R(-.3, .3), R(.2, .5), -Math.sin(vh.a) * R(.5, 1.5) + R(-.3, .3), R(.9, 1.6), .25, vh.sand ? 1.6 : 1, sc[0], sc[1], sc[2], vh.sand ? .45 : .2); } }
    }
    simulate(soft, dt, wind); simulate(glow, dt, wind);
    // one flickering fire light at the nearest burning wreck (a single fixed light keeps shader cost constant)
    let nb = null, nd = 1e9; for (const b of burning) { const d = Math.hypot(b.x - tg.x, b.z - tg.z); if (d < nd) { nd = d; nb = b; } }
    if (nb && nd < area + 4) { fireL.position.set(nb.x, 1.4, nb.z); fireL.intensity = (night ? 2.4 : .8) * (.75 + .25 * Math.sin(t * 17) * Math.sin(t * 7.3 + 1)); } else fireL.intensity = 0;
    // points scale: pixels per world unit (orthographic)
    const sc = renderer.getDrawingBufferSize(szv).y / (2 * v); soft.pts.material.uniforms.uScale.value = sc; glow.pts.material.uniforms.uScale.value = sc;
    // fog slices follow the camera target; density: light dust haze by day, ground mist at dawn/night, thick in storms
    fogU.uTime.value = t; fogU.uWind.value.set(wind.x * .05, wind.y * .05);
    const base = c.day ? (1 - c.edge) * .18 : .14; fogU.uDens.value = Math.min(.95, base + storm * .75);
    for (const s of slices) s.visible = fogU.uDens.value > .025; // no fill cost at clear midday
    fogU.uCol.value.copy(c.fogCol); if (night) fogU.uCol.value.lerp(new THREE.Color('#1c2238'), .5);
    for (const s of slices) { s.position.x = tg.x; s.position.z = tg.z; s.scale.set(v * 5 * Math.max(1, asp), v * 5 * Math.max(1, asp), 1); }
    // light shafts under the lit street lamps
    coneMat.uniforms.uK.value = night ? 1 - storm * .4 : 0; coneMat.uniforms.uTime.value = t;
    cones.forEach((cn, i) => { const l = c.lamps[i]; cn.visible = !!(l && l.on && night); if (cn.visible) cn.position.set(l.x, 4.1, l.z); });
    // motion blur: screen-space velocity of the world under the camera while driving fast
    let target = 0;
    if (c.veh && c.veh.sp > 140 && !mob && rt) target = Math.min(1, (c.veh.sp - 140) / 120);
    blurK += (target - blurK) * Math.min(1, dt * 4);
    if (haveLast) { pv.copy(lastTgt).project(cam); pv2.copy(tg).project(cam); qMat && qMat.uniforms.uVel.value.set((pv.x - pv2.x) * .5, (pv.y - pv2.y) * .5).multiplyScalar(6 * blurK); }
    lastTgt.copy(tg); haveLast = true; if (qMat) qMat.uniforms.uK.value = blurK;
  }
  function render() {
    if (on && rt && blurK > .03) {
      const sz = renderer.getDrawingBufferSize(szv); if (rt.width !== sz.x || rt.height !== sz.y) rt.setSize(sz.x, sz.y);
      renderer.setRenderTarget(rt); renderer.render(scene, cam); renderer.setRenderTarget(null); renderer.render(qScene, qCam);
    } else renderer.render(scene, cam);
  }
  return { init, update, render, setBurning, NOISE, blur: () => blurK, stats: () => ({ soft: soft && soft.live, glow: glow && glow.live, burning: burning.length }) };
})();
