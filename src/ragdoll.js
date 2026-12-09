// IBRA ZOMBIE — جثث بفيزياء Jolt حقيقية (JoltPhysics.js، رخصة MIT).
// الزومبي لما يموت يطير ويه اتجاه الضربة، يتدحرج، يصطدم بالحيطان وبالجثث الثانية، والسيارة تدفعه.
// الحاسبة فقط؛ إذا Jolt ما اشتغل، اللعبة تكمل مثل قبل بدون أي خلل.
window.Ragdoll = (() => {
  let J = null, jolt, bi, ps, ready = false, failed = false, loading = false;
  let v3, rv3, q;
  const L_STATIC = 0, L_MOVING = 1;
  const tiles = new Map();   // tile index -> body id (حيطان قريبة من الجثث)
  const list = [];           // { g, id, body, life, hh, sink }
  let car = null, carKey = '';
  const MAX = 40, LIFE = 25;

  function init() {
    if (ready || failed || loading || typeof window.initJolt !== 'function') return;
    loading = true;
    window.initJolt().then(M => {
      J = M;
      const s = new J.JoltSettings();
      const pair = new J.ObjectLayerPairFilterTable(2);
      pair.EnableCollision(L_STATIC, L_MOVING); pair.EnableCollision(L_MOVING, L_MOVING);
      const bp = new J.BroadPhaseLayerInterfaceTable(2, 2);
      bp.MapObjectToBroadPhaseLayer(L_STATIC, new J.BroadPhaseLayer(0));
      bp.MapObjectToBroadPhaseLayer(L_MOVING, new J.BroadPhaseLayer(1));
      s.mObjectLayerPairFilter = pair; s.mBroadPhaseLayerInterface = bp;
      s.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable(bp, 2, pair, 2);
      jolt = new J.JoltInterface(s); J.destroy(s);
      ps = jolt.GetPhysicsSystem(); ps.SetGravity(new J.Vec3(0, -14, 0)); bi = ps.GetBodyInterface();
      v3 = new J.Vec3(0, 0, 0); rv3 = new J.RVec3(0, 0, 0); q = new J.Quat(0, 0, 0, 1);
      // الأرض: لوح كبير مسطح (عالم اللعبة مسطح)
      addStatic(new J.BoxShape(new J.Vec3(2000, 1, 2000), 0.05, null), 1000, -1, 1000);
      ready = true;
    }).catch(e => { failed = true; console.warn('Jolt off:', e); });
  }

  function addStatic(shape, x, y, z) {
    const cs = new J.BodyCreationSettings(shape, new J.RVec3(x, y, z), new J.Quat(0, 0, 0, 1), J.EMotionType_Static, L_STATIC);
    cs.mFriction = 0.9; cs.mRestitution = 0.1;
    const b = bi.CreateBody(cs); J.destroy(cs); bi.AddBody(b.GetID(), J.EActivation_DontActivate); return b.GetID();
  }
  let tileShape = null;
  /** يضيف الحيطان (البلاطات الصلبة) حول نقطة حتى الجثة تصطدم بيها */
  function wallsAround(tx, ty, r) {
    if (!tileShape) tileShape = new J.BoxShape(new J.Vec3(0.5, 1.5, 0.5), 0.02, null);
    for (let y = ty - r; y <= ty + r; y++) for (let x = tx - r; x <= tx + r; x++) {
      if (x < 0 || y < 0 || x >= World.W || y >= World.H) continue;
      const k = World.I(x, y); if (tiles.has(k) || !World.solid(x, y)) continue;
      tiles.set(k, addStatic(tileShape, x + 0.5, 1.5, y + 0.5));
    }
  }

  /** جثة جديدة: g = مجسم الشخصية (Group)، x/z بوحدات البلاط، vx/vz سرعة الضربة */
  function spawn(g, x, z, vx, vz, scale) {
    if (!ready) return false;
    while (list.length >= MAX) kill(list[0]);
    const s = scale || 1, hh = 0.55 * s;
    const shape = new J.BoxShape(new J.Vec3(0.2 * s, hh, 0.13 * s), 0.03, null);
    const ang = g.rotation.y;
    const cs = new J.BodyCreationSettings(shape, new J.RVec3(x, hh + 0.02, z), new J.Quat(0, Math.sin(ang / 2), 0, Math.cos(ang / 2)), J.EMotionType_Dynamic, L_MOVING);
    cs.mFriction = 0.8; cs.mRestitution = 0.15; cs.mAngularDamping = 0.4; cs.mLinearDamping = 0.1;
    cs.mOverrideMassProperties = J.EOverrideMassProperties_CalculateInertia; cs.mMassPropertiesOverride.mMass = 70 * s * s;
    const body = bi.CreateBody(cs); J.destroy(cs);
    const id = body.GetID(); bi.AddBody(id, J.EActivation_Activate);
    const sp = Math.hypot(vx, vz), up = Math.min(5, 1.2 + sp * 0.18);
    v3.Set(vx * 0.9, up, vz * 0.9); bi.SetLinearVelocity(id, v3);
    // يطيح لورا عكس الضربة: دوران حول المحور العمودي على اتجاه الطيران
    const k = Math.max(2.5, Math.min(9, sp * 0.6)) / Math.max(sp, 0.01);
    v3.Set(vz * k + (Math.random() - .5), (Math.random() - .5) * 3, -vx * k + (Math.random() - .5)); bi.SetAngularVelocity(id, v3);
    wallsAround(Math.floor(x), Math.floor(z), 6);
    list.push({ g, id, body, life: LIFE, hh, base: g.position.y });
    return true;
  }

  function kill(r) {
    const i = list.indexOf(r); if (i >= 0) list.splice(i, 1);
    bi.RemoveBody(r.id); bi.DestroyBody(r.id);
    if (r.g.parent) r.g.parent.remove(r.g);
  }

  /** جسم السيارة اللي يسوقها اللاعب يدفع الجثث */
  function syncCar(v, len) {
    if (!v) { if (car) { bi.RemoveBody(car); bi.DestroyBody(car); car = null; carKey = ''; } return; }
    const key = v.t + len;
    if (key !== carKey) {
      if (car) { bi.RemoveBody(car); bi.DestroyBody(car); }
      const cs = new J.BodyCreationSettings(new J.BoxShape(new J.Vec3(len / 2, 0.6, 0.55), 0.05, null), new J.RVec3(v.x / 16, 0.6, v.y / 16), new J.Quat(0, 0, 0, 1), J.EMotionType_Kinematic, L_MOVING);
      const b = bi.CreateBody(cs); J.destroy(cs); car = b.GetID(); bi.AddBody(car, J.EActivation_Activate); carKey = key;
    }
    rv3.Set(v.x / 16, 0.6, v.y / 16); const a = -v.a; q.Set(0, Math.sin(a / 2), 0, Math.cos(a / 2));
    return true;
  }

  const tmpQ = new THREE.Quaternion(), off = new THREE.Vector3();
  let lastScene = null;
  /** أداة فحص: يقدّم المحاكاة بسرعة */
  function advance(sec) { for (let i = 0; i < sec * 60; i++) step(1 / 60, lastScene, null, 0); }
  function step(dt, scene, carV, carLen) {
    if (!ready) return; lastScene = scene;
    const h = Math.min(dt, 1 / 20);
    if (list.length && syncCar(carV, carLen)) bi.MoveKinematic(car, rv3, q, h);
    else if (!list.length) syncCar(null);
    if (!list.length) return;
    jolt.Step(h, h > 1 / 55 ? 2 : 1);
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i]; r.life -= dt;
      const p = r.body.GetPosition(), o = r.body.GetRotation();
      tmpQ.set(o.GetX(), o.GetY(), o.GetZ(), o.GetW());
      // نقطة أصل المجسم عند الرجلين: مركز الجسم ناقص نص الطول باتجاه الجسم
      off.set(0, -r.hh, 0).applyQuaternion(tmpQ);
      r.g.position.set(p.GetX() + off.x, p.GetY() + off.y - (r.life < 2 ? (2 - r.life) * 0.35 : 0), p.GetZ() + off.z);
      r.g.quaternion.copy(tmpQ);
      if (!r.g.parent) scene.add(r.g);
      if (r.life <= 0) kill(r);
    }
  }

  /** عند تبديل الخريطة: نمسح كلشي */
  function reset() {
    if (!ready) return;
    while (list.length) kill(list[0]);
    for (const id of tiles.values()) { bi.RemoveBody(id); bi.DestroyBody(id); }
    tiles.clear(); syncCar(null);
  }

  function debug() { return JSON.stringify(list.map(r => { const p = r.body.GetPosition(), o = r.body.GetRotation(); return [+p.GetX().toFixed(2), +p.GetY().toFixed(2), +p.GetZ().toFixed(2), +o.GetX().toFixed(2), +o.GetZ().toFixed(2), r.body.IsActive()]; })); }
  return { advance, debug, init, spawn, step, reset, get ready() { return ready; }, get count() { return list.length; } };
})();
