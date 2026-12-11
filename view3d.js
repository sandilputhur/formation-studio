// 3D stage view: every dancer as a standing figure with a name card above the head.
import * as THREE from 'three';
const { TOUCH, MOUSE } = THREE;
import { OrbitControls } from './vendor/OrbitControls.js';

const SW = 12, D = 0.8, DEPTH = SW * D;      // stage 12 m wide, 9.6 m deep (same model as the 2D editor)
let CARD_H = 0.036;
const toWorld =d => [(d.x - 0.5) * SW, d.y * SW - DEPTH / 2]; // y = 0.8 (front edge) -> z = +4.8 (audience side)

let R, cam, ctl, scene, raf = 0, canvas, pickables = [], cards = [], onPick = null, onFree = null, tween = null, namesOn = true;

// shared geometry for all figures (never disposed)
const G = {
  leg: new THREE.CapsuleGeometry(0.075, 0.66, 4, 10),
  shoe: new THREE.BoxGeometry(0.12, 0.07, 0.24),
  hip: new THREE.CapsuleGeometry(0.15, 0.08, 4, 12),
  torso: new THREE.CapsuleGeometry(0.165, 0.36, 6, 14),
  arm: new THREE.CapsuleGeometry(0.048, 0.52, 4, 8),
  hand: new THREE.SphereGeometry(0.05, 10, 8),
  neck: new THREE.CylinderGeometry(0.05, 0.06, 0.09, 10),
  head: new THREE.SphereGeometry(0.115, 20, 16),
  hair: new THREE.SphereGeometry(0.122, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
  ring: new THREE.RingGeometry(0.3, 0.38, 40),
  disc: new THREE.CircleGeometry(0.3, 40),
};
const SHARED = new Set(Object.values(G));
const SKIN = ['#c68a64', '#a8714f', '#8d5a3b', '#d9a07a', '#b97d5a', '#7a4a30'];
const HAIR = ['#1a1412', '#2b1d16', '#0f0d0c', '#3b2a20'];
const PANTS = '#1c2033';

function mat(color, o = {}) { return new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.02, ...o }); }

function figure(d, i, hidden) {
  const g = new THREE.Group();
  const top = mat(d.color, { roughness: 0.55 }), pants = mat(PANTS, { roughness: 0.8 }), skin = mat(SKIN[(d.no * 7) % SKIN.length], { roughness: 0.6 });
  const hair = mat(HAIR[(d.no * 3) % HAIR.length], { roughness: 0.9 }), shoe = mat('#f2f2f2', { roughness: 0.5 });
  const add = (geo, m, x, y, z, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); mesh.rotation.z = rz; mesh.scale.set(sx, sy, sz);
    mesh.castShadow = true; mesh.userData.i = i; g.add(mesh); pickables.push(mesh); return mesh;
  };
  for (const s of [-1, 1]) {
    add(G.leg, pants, s * 0.095, 0.44, 0);
    add(G.shoe, shoe, s * 0.095, 0.035, 0.04);
    add(G.arm, top, s * 0.235, 1.1, 0, s * 0.13);
    add(G.hand, skin, s * 0.275, 0.79, 0.01);
  }
  add(G.hip, pants, 0, 0.86, 0, 0, 1, 1, 0.75).rotation.z = Math.PI / 2;
  add(G.torso, top, 0, 1.12, 0, 0, 1, 1, 0.68);
  add(G.neck, skin, 0, 1.42, 0);
  add(G.head, skin, 0, 1.56, 0, 0, 0.92, 1.05, 0.98);
  const h = add(G.hair, hair, 0, 1.575, -0.012); h.rotation.x = -0.25;
  // floor marker in the dancer's colour (orange ring when someone blocks them)
  const disc = new THREE.Mesh(G.disc, new THREE.MeshBasicMaterial({ color: d.color, transparent: true, opacity: 0.22 }));
  disc.rotation.x = -Math.PI / 2; disc.position.y = 0.006; g.add(disc);
  const ring = new THREE.Mesh(G.ring, new THREE.MeshBasicMaterial({ color: hidden ? '#ffb020' : d.color, transparent: true, opacity: hidden ? 1 : 0.8 }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.008; g.add(ring);
  const [x, z] = toWorld(d); g.position.set(x, 0, z);
  return g;
}

// Name card drawn at 2x resolution, cropped to the card, so text stays sharp when you zoom right in.
const CARD_TOP = 1.74; // just above the head (head top is at about 1.69 m)
function card(d, hidden) {
  const S = 2, name = d.name || ('Dancer ' + d.no), F = '800 58px system-ui,"Segoe UI",Roboto,sans-serif';
  const m = document.createElement('canvas').getContext('2d'); m.font = F;
  let t = name; while (m.measureText(t).width > 330 && t.length > 2) t = t.slice(0, -1);
  if (t !== name) t = t.slice(0, -1) + '…';
  const w = Math.max(200, 150 + m.measureText(t).width), W = w + 16, H = 168;
  const c = document.createElement('canvas'); c.width = W * S; c.height = H * S;
  const x = c.getContext('2d'); x.scale(S, S); const L = 8, cx = W / 2;
  x.shadowColor = 'rgba(0,0,0,.35)'; x.shadowBlur = 6; x.shadowOffsetY = 2;
  x.fillStyle = hidden ? '#fff1d6' : '#ffffff';
  x.beginPath(); x.roundRect(L, 6, w, 124, 34); x.fill();
  x.beginPath(); x.moveTo(cx - 18, 128); x.lineTo(cx + 18, 128); x.lineTo(cx, 158); x.closePath(); x.fill();
  x.shadowColor = 'transparent';
  if (hidden) { x.strokeStyle = '#ffb020'; x.lineWidth = 8; x.beginPath(); x.roundRect(L, 6, w, 124, 34); x.stroke(); }
  x.fillStyle = d.color; x.beginPath(); x.arc(L + 66, 68, 42, 0, Math.PI * 2); x.fill();
  const n = parseInt(d.color.slice(1), 16), lum = (n >> 16) * 0.299 + (n >> 8 & 255) * 0.587 + (n & 255) * 0.114;
  x.fillStyle = lum > 150 ? '#141419' : '#fff'; x.font = '800 40px system-ui,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(String(d.no), L + 66, 70);
  x.fillStyle = '#141419'; x.font = F; x.textAlign = 'left'; x.fillText(t, L + 124, 72);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sp.userData.aspect = W / H; sp.renderOrder = 10; sp.center.set(0.5, 10 / H); // card tip touches the head
  const [wx, wz] = toWorld(d); sp.position.set(wx, CARD_TOP, wz);
  return sp;
}
// Cards are a real size near the dancer (grow when you zoom in) but never shrink below a readable size when far away.
const _v = new THREE.Vector3();
function sizeCards() {
  const k = 2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
  for (const c of cards) { const dist = cam.position.distanceTo(c.getWorldPosition(_v)); const h = Math.max(0.3, CARD_H * k * dist); c.scale.set(h * c.userData.aspect, h, 1); }
}

function floorTexture() {
  const c = document.createElement('canvas'); c.width = 1200; c.height = 960; const x = c.getContext('2d');
  const grd = x.createLinearGradient(0, 0, 0, 960); grd.addColorStop(0, '#16141c'); grd.addColorStop(1, '#221e2a');
  x.fillStyle = grd; x.fillRect(0, 0, 1200, 960);
  for (let i = 1; i < 20; i++) { x.strokeStyle = i % 2 ? 'rgba(255,255,255,.05)' : 'rgba(255,255,255,.1)'; x.lineWidth = 2; x.beginPath(); x.moveTo(i * 60, 0); x.lineTo(i * 60, 960); x.stroke(); }
  for (let j = 1; j < 16; j++) { x.strokeStyle = j % 2 ? 'rgba(255,255,255,.05)' : 'rgba(255,255,255,.1)'; x.beginPath(); x.moveTo(0, j * 60); x.lineTo(1200, j * 60); x.stroke(); }
  x.setLineDash([22, 16]); x.strokeStyle = 'rgba(160,160,220,.45)'; x.lineWidth = 4;
  x.beginPath(); x.moveTo(600, 0); x.lineTo(600, 960); x.moveTo(0, 480); x.lineTo(1200, 480); x.stroke(); x.setLineDash([]);
  x.fillStyle = 'rgba(200,200,230,.55)'; x.font = '700 30px system-ui,sans-serif'; x.textAlign = 'center';
  for (let k = -4; k <= 4; k++) x.fillText(String(Math.abs(k)), 600 + k * 120, 940);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

function buildScene(dancers, hidden) {
  dispose();
  scene = new THREE.Scene(); scene.background = new THREE.Color('#0b0b12'); scene.fog = new THREE.Fog('#0b0b12', 28, 70);
  pickables = []; cards = [];
  scene.add(new THREE.HemisphereLight('#c9ceff', '#2b1b26', 1.0));
  const key = new THREE.DirectionalLight('#ffffff', 2.2); key.position.set(5, 13, 10); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 45 }); key.shadow.bias = -0.0005;
  scene.add(key);
  const pink = new THREE.DirectionalLight('#ff7aa8', 0.6); pink.position.set(-9, 6, 8); scene.add(pink);
  const blue = new THREE.DirectionalLight('#7aa8ff', 0.5); blue.position.set(9, 6, 8); scene.add(blue);

  const base = new THREE.Mesh(new THREE.BoxGeometry(SW + 0.8, 0.9, DEPTH + 0.8), mat('#121118', { roughness: 0.9 }));
  base.position.y = -0.45; base.receiveShadow = true; scene.add(base);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(SW, DEPTH), new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.75 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = 0.002; floor.receiveShadow = true; scene.add(floor);
  const edge = new THREE.Mesh(new THREE.BoxGeometry(SW + 0.8, 0.06, 0.08), new THREE.MeshBasicMaterial({ color: '#ff4f8b' }));
  edge.position.set(0, 0.02, DEPTH / 2 + 0.4); scene.add(edge);
  // backdrop and side curtains
  const back = new THREE.Mesh(new THREE.PlaneGeometry(SW + 6, 7), mat('#1a1426', { roughness: 1 }));
  back.position.set(0, 3.05, -DEPTH / 2 - 0.5); back.receiveShadow = true; scene.add(back);
  for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
    const cur = new THREE.Mesh(new THREE.BoxGeometry(0.15, 6.5, 1.4), mat('#3a1022', { roughness: 1 }));
    cur.position.set(s * (SW / 2 + 0.6), 3.2, -DEPTH / 2 + 1 + k * 3); cur.receiveShadow = true; scene.add(cur);
  }
  // audience seats (for orientation)
  const seat = new THREE.BoxGeometry(0.5, 0.45, 0.5), sm = mat('#24202e', { roughness: 1 });
  const seats = new THREE.InstancedMesh(seat, sm, 6 * 22), m4 = new THREE.Matrix4(); let k = 0;
  for (let r = 0; r < 6; r++) for (let c = 0; c < 22; c++) { m4.makeTranslation((c - 10.5) * 0.62, -0.68 + r * 0.25, DEPTH / 2 + 2.2 + r * 0.9); seats.setMatrixAt(k++, m4); }
  scene.add(seats);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), mat('#09090e', { roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.9; scene.add(ground);

  dancers.forEach((d, i) => { const hid = hidden.has(i); scene.add(figure(d, i, hid)); const c = card(d, hid); c.visible = namesOn; cards.push(c); scene.add(c); });
}

function dispose() {
  if (!scene) return;
  scene.traverse(o => {
    if (o.geometry && !SHARED.has(o.geometry)) o.geometry.dispose();
    if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(m => { if (m.map) m.map.dispose(); m.dispose(); }); }
  });
  scene = null;
}

const VIEWS = {
  angle: [[0, 10, DEPTH / 2 + 9], [0, 0.4, 0.4]],
  aud: [[0, 3.4, DEPTH / 2 + 10.5], [0, 1.4, 0]],
  top: [[0, 19, 0.8], [0, 0, 0]],
  side: [[-14, 4.5, 4], [0, 0.8, 0]],
};
let curView = 'angle';
export function setView(name, instant) {
  curView = name;
  const [p0, t] = VIEWS[name];
  // on a narrow (portrait) phone screen, pull the camera back so the full stage width fits
  const dist = Math.hypot(p0[0] - t[0], p0[1] - t[1], p0[2] - t[2]);
  const halfH = Math.atan(Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.aspect);
  const need = (name === 'side' ? DEPTH / 2 + 1.2 : SW / 2 + 0.7) / Math.tan(halfH) * (name === 'aud' ? 1.15 : 1);
  const f = Math.max(1, need / dist);
  const p = p0.map((v, i) => t[i] + (v - t[i]) * f);
  if (instant) { cam.position.set(...p); ctl.target.set(...t); ctl.update(); return; }
  tween = { p0: cam.position.clone(), t0: ctl.target.clone(), p1: new THREE.Vector3(...p), t1: new THREE.Vector3(...t), s: performance.now() };
}
export function setNames(on) { namesOn = on; cards.forEach(c => (c.visible = on)); }

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
  R.setSize(w, h, false); cam.aspect = w / h; cam.fov = w / h < 0.8 ? 68 : w / h < 1.3 ? 52 : 40; cam.updateProjectionMatrix();
  CARD_H = w / h < 0.8 ? 0.032 : w / h < 1.3 ? 0.045 : 0.062;
  if (scene && curView) setView(curView, true); // phone rotated: re-fit the stage (unless the user moved freely)
}
/* ---------- free camera ---------- */
let held = null, curDancers = [];
const UP = new THREE.Vector3(0, 1, 0);
const clampTarget = () => { const t = ctl.target; t.x = THREE.MathUtils.clamp(t.x, -SW, SW); t.z = THREE.MathUtils.clamp(t.z, -DEPTH, DEPTH + 10); t.y = THREE.MathUtils.clamp(t.y, 0, 4); };
// one small camera step; called every frame while a control button is held
function step(a, k = 1) {
  const off = cam.position.clone().sub(ctl.target), dist = off.length();
  if (a === 'in' || a === 'out') { const s = a === 'in' ? 1 - 0.025 * k : 1 + 0.025 * k; const nd = THREE.MathUtils.clamp(dist * s, ctl.minDistance, ctl.maxDistance); off.setLength(nd); cam.position.copy(ctl.target).add(off); return; }
  if (a === 'rotL' || a === 'rotR') { off.applyAxisAngle(UP, (a === 'rotL' ? -1 : 1) * 0.022 * k); cam.position.copy(ctl.target).add(off); return; }
  if (a === 'tiltUp' || a === 'tiltDown') {
    const sp = new THREE.Spherical().setFromVector3(off); sp.phi = THREE.MathUtils.clamp(sp.phi + (a === 'tiltUp' ? -1 : 1) * 0.02 * k, 0.05, ctl.maxPolarAngle);
    off.setFromSpherical(sp); cam.position.copy(ctl.target).add(off); return;
  }
  // move along the floor, relative to where the camera is looking
  const fwd = ctl.target.clone().sub(cam.position); fwd.y = 0; if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1); fwd.normalize();
  const right = new THREE.Vector3().crossVectors(fwd, UP).normalize(), sz = Math.max(0.03, dist * 0.012) * k, mv = new THREE.Vector3();
  if (a === 'fwd') mv.copy(fwd).multiplyScalar(sz); if (a === 'back') mv.copy(fwd).multiplyScalar(-sz);
  if (a === 'left') mv.copy(right).multiplyScalar(-sz); if (a === 'right') mv.copy(right).multiplyScalar(sz);
  if (a === 'rise') mv.set(0, sz * 0.6, 0); if (a === 'sink') mv.set(0, -sz * 0.6, 0);
  ctl.target.add(mv); clampTarget(); cam.position.copy(ctl.target).add(off); if (cam.position.y < 0.3) cam.position.y = 0.3;
}
const goFree = () => { curView = null; onFree && onFree(); };
export function hold(a) { held = a; if (a) { tween = null; goFree(); } }
export function tap(a) { tween = null; goFree(); for (let i = 0; i < 6; i++) step(a, 1.5); }
// fly the camera in close to one dancer, keeping the current viewing direction
export function focusDancer(i) {
  const d = curDancers[i]; if (!d) return; goFree();
  const [x, z] = toWorld(d), t = new THREE.Vector3(x, 1.45, z);
  const dir = cam.position.clone().sub(ctl.target); dir.y = 0; if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1); dir.normalize();
  const p = t.clone().add(dir.multiplyScalar(4.6)); p.y = 2.5;
  tween = { p0: cam.position.clone(), t0: ctl.target.clone(), p1: p, t1: t, s: performance.now() };
}

function loop() {
  raf = requestAnimationFrame(loop);
  if (held) step(held);
  if (tween) {
    const k = Math.min(1, (performance.now() - tween.s) / 700), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    cam.position.lerpVectors(tween.p0, tween.p1, e); ctl.target.lerpVectors(tween.t0, tween.t1, e); if (k === 1) tween = null;
  }
  ctl.update(); sizeCards(); R.render(scene, cam);
}

export function open3D(opts) {
  canvas = opts.canvas; onPick = opts.onPick; onFree = opts.onFree;
  if (!R) {
    R = new THREE.WebGLRenderer({ canvas, antialias: true });
    R.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
    R.outputColorSpace = THREE.SRGBColorSpace; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.05;
    cam = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
    ctl = new OrbitControls(cam, canvas);
    Object.assign(ctl, { enableDamping: true, dampingFactor: 0.08, maxPolarAngle: Math.PI * 0.495, minDistance: 0.8, maxDistance: 55,
      zoomToCursor: true, screenSpacePanning: false, panSpeed: 1.1, zoomSpeed: 0.9, rotateSpeed: 0.9 });
    // fingers: one = rotate, two = pinch-zoom + move; mouse: left = rotate, right = move, wheel = zoom
    ctl.touches = { ONE: TOUCH.ROTATE, TWO: TOUCH.DOLLY_PAN };
    ctl.mouseButtons = { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN };
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    ctl.addEventListener('change', clampTarget);
    ctl.addEventListener('start', () => { tween = null; curView = null; onFree && onFree(); });
    window.addEventListener('resize', resize);
    // tap a figure to see who it is
    let down = null;
    canvas.addEventListener('pointerdown', e => (down = [e.clientX, e.clientY]));
    canvas.addEventListener('pointerup', e => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
      const r = canvas.getBoundingClientRect(), ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), cam);
      const hit = ray.intersectObjects(pickables, false)[0]; if (hit && onPick) onPick(hit.object.userData.i);
    });
  }
  namesOn = opts.names !== false; curDancers = opts.dancers; held = null;
  buildScene(opts.dancers, opts.hidden);
  resize(); setView(opts.view || 'angle', true);
  cancelAnimationFrame(raf); loop();
}
// picture of exactly what the 3D camera sees right now (for sharing)
export function snapshot() { sizeCards(); R.render(scene, cam); return R.domElement.toDataURL('image/jpeg', 0.92); }
export const cameraState =() => ({ pos: cam.position.toArray().map(v => +v.toFixed(2)), target: ctl.target.toArray().map(v => +v.toFixed(2)) });
export function close3D() { cancelAnimationFrame(raf); raf = 0; dispose(); }
