// Mascot 3D ở màn mở đầu, dùng three.js (WebGL).
//  - Nếu có file model trong INVITE.mascot3d.model (.glb/.gltf) thì nạp model đó (tự căn cỡ, tự phát animation có sẵn).
//  - Không có file / tải lỗi: dùng "Mochi", nhân vật 3D gốc dựng bằng code (toon shading + viền kiểu anime).
//  - Máy không có WebGL hoặc không tải được three.js: giữ nguyên nhân vật 2D (SVG) như cũ.
// Chạm vào mascot: nhảy / xoay / vẫy tay / nhún + đổi biểu cảm + bong bóng thoại + tim/sao bay ra.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const host = document.querySelector('#intro-char');
const cfg = Object.assign({ model: '', scale: 1, offsetY: 0, rotateY: 0 }, window.INVITE && window.INVITE.mascot3d);
const Perf = window.Perf || { lite: false, low: false };
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

function hasWebGL() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}

if (host && hasWebGL()) {
  try { start(); } catch (err) { console.warn('[mascot3d] Không khởi tạo được, dùng nhân vật 2D', err); }
}

function start() {
  // ---------- renderer / scene ----------
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: !Perf.lite, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, Perf.low ? 1 : Perf.lite ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping; // toon shading giữ màu tươi, không bị bạc màu
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 5 / 6, 0.1, 50);
  camera.position.set(0, 1.25, 7.4);
  camera.lookAt(0, 1.08, 0);

  scene.add(new THREE.HemisphereLight(0xffe6f6, 0x4a2a9a, 0.9));
  const key = new THREE.DirectionalLight(0xffffff, 1.5); key.position.set(2.5, 4, 4); scene.add(key);
  const rimC = new THREE.DirectionalLight(0x7fe9ff, 1.8); rimC.position.set(-3.5, 2.5, -3); scene.add(rimC);
  const rimP = new THREE.DirectionalLight(0xff8ad8, 1.5); rimP.position.set(3.5, 1.5, -3); scene.add(rimP);

  // bóng mờ dưới chân
  const shadowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    r.addColorStop(0, 'rgba(10,4,32,.55)'); r.addColorStop(1, 'rgba(10,4,32,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.01;
  scene.add(shadow);

  const stage = new THREE.Group(); // nhận chuyển động phản ứng (nhảy, xoay…)
  scene.add(stage);

  // ---------- nhân vật dựng sẵn: "Pim" (chim cánh cụt, mặc định) hoặc "Mochi" ----------
  const builtinName = cfg.builtin === 'mochi' ? 'mochi' : 'pim';
  const mochi = builtinName === 'mochi' ? buildMochi() : buildPim();
  stage.add(mochi.root);
  let custom = null, mixer = null, clips = [], idleAction = null;

  // ---------- đưa canvas vào trang ----------
  host.innerHTML = '';
  host.appendChild(canvas);
  host.classList.add('is-3d');
  host.removeAttribute('data-mascot');           // mascot-fx.js (2D) không xử lý nữa
  host.setAttribute('data-mascot3d', '');
  host.setAttribute('role', 'button');
  host.setAttribute('tabindex', '0');
  host.setAttribute('aria-label', 'Chạm vào mascot để xem biểu cảm');

  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(host);
  resize();

  // ---------- model riêng (nếu có) ----------
  if (cfg.model) {
    new GLTFLoader().load(cfg.model, (gltf) => {
      custom = gltf.scene;
      const box = new THREE.Box3().setFromObject(custom), size = box.getSize(new THREE.Vector3());
      const s = (2.15 / Math.max(size.y, size.x * 0.9, 0.0001)) * (Number(cfg.scale) || 1);
      custom.scale.setScalar(s);
      box.setFromObject(custom);
      const center = box.getCenter(new THREE.Vector3());
      custom.position.set(-center.x, -box.min.y + (Number(cfg.offsetY) || 0), -center.z);
      const wrap = new THREE.Group(); wrap.add(custom); wrap.rotation.y = THREE.MathUtils.degToRad(Number(cfg.rotateY) || 0);
      custom = wrap;
      stage.remove(mochi.root); stage.add(custom);
      clips = gltf.animations || [];
      if (clips.length) {
        mixer = new THREE.AnimationMixer(gltf.scene);
        const idle = clips.find((c) => /idle|stand|breath/i.test(c.name)) || clips[0];
        idleAction = mixer.clipAction(idle); idleAction.play();
      }
      host.dataset.model = 'custom';
    }, undefined, () => { host.dataset.model = builtinName; /* không có file model riêng: giữ nhân vật dựng sẵn */ });
  } else host.dataset.model = builtinName;

  // ---------- tương tác ----------
  const REACT = [
    { move: 'jump', face: 'happy', fx: 'note', say: ['Hihi, nhột quá!', 'Chạm nữa đi!'] },
    { move: 'spin', face: 'star', fx: 'sparkle', say: ['Tốt nghiệp rồi nha ✨', 'Ngầu chưa?'] },
    { move: 'wave', face: 'happy', fx: 'heart', say: ['Nhớ đến dự nha!', 'Hẹn gặp bạn ở lễ tốt nghiệp!'] },
    { move: 'squish', face: 'love', fx: 'heart', say: ['Cảm ơn bạn đã đến! 💖', 'Thương bạn nhiều!'] },
    { move: 'shake', face: 'surprised', fx: 'star', say: ['Ơ! Bất ngờ chưa?', 'Hả? Gì đó?'] },
  ];
  const DIZZY = { move: 'wobble', face: 'dizzy', fx: 'star', say: ['Chóng mặt quá… 😵', 'Từ từ thôi mà!'] };
  const DUR = { jump: 0.8, spin: 0.9, wave: 1.3, squish: 0.7, shake: 0.6, wobble: 1.6 };
  let action = null, faceUntil = 0, taps = [], order = shuffle(REACT.slice()), oi = 0, dizzyUntil = 0;
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  function react(x, y) {
    const now = performance.now();
    taps = taps.filter((t) => now - t < 2500).concat(now);
    let r;
    if (taps.length >= 5 || now < dizzyUntil) { r = DIZZY; taps = []; dizzyUntil = now + 2400; }
    else { r = order[oi++ % order.length]; if (oi % order.length === 0) shuffle(order); }
    action = { move: reduce ? 'none' : r.move, t0: clock.getElapsedTime(), dur: DUR[r.move] || 0.8 };
    mochi.setFace(r.face); faceUntil = now + (r === DIZZY ? 2400 : 1700);
    if (mixer && clips.length > 1) playClip(r.move);
    if (!reduce) burst(r.fx, x, y);
    say(pick(r.say));
    if (navigator.vibrate) try { navigator.vibrate(12); } catch {}
    try { localStorage.setItem('cp_mascot_tapped', '1'); } catch {}
    document.querySelectorAll('.tap-hint').forEach((h) => h.classList.add('done'));
    wake();
  }

  function playClip(move) {
    const want = { jump: /jump|hop/i, spin: /spin|dance|twirl/i, wave: /wave|hello|greet/i, squish: /happy|cheer|celebr|emote/i, shake: /surpri|shock|hit/i, wobble: /dizz|stun|fall/i }[move];
    const clip = clips.find((c) => want && want.test(c.name)) || clips.find((c) => c !== idleAction?.getClip()) ;
    if (!clip) return;
    const a = mixer.clipAction(clip); a.reset(); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = false;
    a.crossFadeFrom(idleAction, 0.2, false).play();
    const back = (e) => { if (e.action === a) { mixer.removeEventListener('finished', back); idleAction.reset().play(); idleAction.crossFadeFrom(a, 0.3, false); } };
    mixer.addEventListener('finished', back);
  }

  let bubble = null;
  function say(text) {
    if (!bubble) { bubble = document.createElement('div'); bubble.className = 'mfx-bubble'; bubble.setAttribute('aria-live', 'polite'); host.appendChild(bubble); }
    bubble.textContent = text; bubble.classList.add('show');
    clearTimeout(bubble._t); bubble._t = setTimeout(() => bubble.classList.remove('show'), 1900);
  }
  const PARTS = { heart: ['♥', '❤'], note: ['♪', '♫', '♬'], star: ['★', '✦'], sparkle: ['✦', '✧', '★'] };
  const COLS = ['#ff4f8b', '#ff8ad8', '#7fe9ff', '#c9b6ff', '#ffd36b'];
  function burst(kind, x, y) {
    for (let k = 0; k < 9; k++) {
      const s = document.createElement('span');
      s.className = 'mfx-p'; s.textContent = pick(PARTS[kind]); s.style.color = pick(COLS);
      s.style.left = x + 'px'; s.style.top = y + 'px'; s.style.fontSize = (14 + Math.random() * 14) + 'px';
      host.appendChild(s);
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.3, d = 60 + Math.random() * 70;
      const dx = Math.cos(a) * d, dy = Math.sin(a) * d;
      s.animate([{ transform: 'translate(-50%,-50%) scale(.3)', opacity: 0 },
        { transform: `translate(calc(-50% + ${dx * 0.6}px), calc(-50% + ${dy * 0.6}px)) scale(1.15)`, opacity: 1, offset: 0.35 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy - 30}px)) scale(.8)`, opacity: 0 }],
      { duration: 1000 + Math.random() * 300, easing: 'cubic-bezier(.2,.7,.3,1)' }).onfinish = () => s.remove();
    }
  }

  host.addEventListener('click', (e) => {
    const r = host.getBoundingClientRect();
    react(e.clientX ? e.clientX - r.left : r.width / 2, e.clientY ? e.clientY - r.top : r.height * 0.4);
  });
  host.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault(); e.stopPropagation();
    react(host.clientWidth / 2, host.clientHeight * 0.4);
  });

  // nhìn theo chuột / chỗ vừa chạm
  let lookX = 0, lookY = 0, tx = 0, ty = 0, lastLook = 0;
  const aim = (cx, cy) => {
    const r = host.getBoundingClientRect();
    tx = THREE.MathUtils.clamp((cx - (r.left + r.width / 2)) / 320, -1, 1);
    ty = THREE.MathUtils.clamp((cy - (r.top + r.height * 0.35)) / 380, -1, 1);
    lastLook = performance.now(); wake();
  };
  addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') aim(e.clientX, e.clientY); }, { passive: true });
  addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') aim(e.clientX, e.clientY); }, { passive: true });

  // ---------- vòng lặp vẽ: chỉ chạy khi màn mở đầu đang hiện và tab đang mở ----------
  const clock = { t0: performance.now(), last: 0, getElapsedTime() { return (performance.now() - this.t0) / 1000; }, getDelta() { const n = performance.now(), d = this.last ? (n - this.last) / 1000 : 0; this.last = n; return d; } };
  let raf = 0, lastFrame = 0, nextBlink = 2, blinkT = -1;
  const visible = () => !document.hidden && host.offsetParent !== null;
  function wake() { if (!raf && visible()) { lastFrame = 0; raf = requestAnimationFrame(frame); } }
  document.addEventListener('visibilitychange', wake);
  new MutationObserver(wake).observe(document.querySelector('#s-intro'), { attributes: true, attributeFilter: ['class'] });

  function frame(now) {
    raf = 0;
    if (!visible()) return;
    raf = requestAnimationFrame(frame);
    if (Perf.lite && lastFrame && now - lastFrame < 31) return; // 30 khung hình/giây trên điện thoại
    lastFrame = now;
    const dt = Math.min(clock.getDelta(), 0.1), t = clock.getElapsedTime();
    const beat = (window.StageBeat && window.StageBeat.beat) || 0;

    // tự liếc xung quanh khi để yên
    if (performance.now() - lastLook > 4000 && Math.random() < 0.004) { tx = (Math.random() - 0.5) * 1.2; ty = (Math.random() - 0.5) * 0.6; lastLook = performance.now() - 2500; }
    lookX += (tx - lookX) * Math.min(1, dt * 6); lookY += (ty - lookY) * Math.min(1, dt * 6);

    // chuyển động phản ứng
    stage.position.set(0, 0, 0); stage.rotation.set(0, 0, 0); stage.scale.set(1, 1, 1);
    let wave = 0;
    if (action) {
      const p = (t - action.t0) / action.dur;
      if (p >= 1) action = null;
      else {
        const e = Math.sin(p * Math.PI);
        switch (action.move) {
          case 'jump': stage.position.y = Math.max(0, Math.sin(p * Math.PI)) * 0.75; stage.scale.set(1 + (p < .15 ? .12 : 0) - e * .05, 1 - (p < .15 ? .14 : 0) + e * .06, 1); break;
          case 'spin': stage.rotation.y = easeInOut(p) * Math.PI * 2; stage.position.y = e * 0.2; break;
          case 'wave': wave = Math.sin(p * Math.PI * 6) * (1 - p * 0.3); break;
          case 'squish': stage.scale.set(1 + Math.sin(p * Math.PI * 2) * .14, 1 - Math.sin(p * Math.PI * 2) * .14, 1 + Math.sin(p * Math.PI * 2) * .1); break;
          case 'shake': stage.position.x = Math.sin(p * Math.PI * 8) * .12 * (1 - p); stage.rotation.z = Math.sin(p * Math.PI * 8) * .08 * (1 - p); break;
          case 'wobble': stage.rotation.z = Math.sin(p * Math.PI * 5) * .22 * (1 - p * .6); stage.rotation.y = Math.sin(p * Math.PI * 3) * .4; break;
        }
      }
    }
    if (performance.now() > faceUntil && faceUntil) { mochi.setFace('normal'); faceUntil = 0; }

    // chớp mắt
    nextBlink -= dt;
    if (nextBlink <= 0) { blinkT = 0; nextBlink = 2.5 + Math.random() * 3; }
    let blink = 1;
    if (blinkT >= 0) { blinkT += dt; blink = blinkT < 0.07 ? 1 - blinkT / 0.07 * 0.9 : blinkT < 0.16 ? 0.1 + (blinkT - 0.07) / 0.09 * 0.9 : 1; if (blinkT >= 0.16) blinkT = -1; }

    if (custom) {
      custom.rotation.y = THREE.MathUtils.degToRad(Number(cfg.rotateY) || 0) + lookX * 0.35;
      if (!mixer) custom.position.y = Math.sin(t * 2.2) * 0.03 + beat * 0.04;
    } else mochi.update(t, dt, { lookX, lookY, blink, wave, beat });
    if (mixer) mixer.update(dt);
    shadow.scale.setScalar(1 - stage.position.y * 0.45);
    renderer.render(scene, camera);
  }
  const easeInOut = (p) => (p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
  wake();
}

// ======================================================================
// "Mochi": nhân vật gốc dạng mochi tai nhọn, mặc áo cử nhân, đội mũ tốt nghiệp, cầm bằng.
// Toàn bộ dựng bằng khối cơ bản + toon shading + viền ngược (inverted hull) cho nét anime.
// ======================================================================
function buildMochi() {
  const tones = new Uint8Array([110, 190, 255]);
  const grad = new THREE.DataTexture(tones, 3, 1, THREE.RedFormat);
  grad.minFilter = grad.magFilter = THREE.NearestFilter; grad.needsUpdate = true;
  const toon = (color, extra = {}) => new THREE.MeshToonMaterial({ color, gradientMap: grad, ...extra });
  const OUTLINE = new THREE.MeshBasicMaterial({ color: 0x1c1240, side: THREE.BackSide });
  const SKIN = toon(0xb08cff), SKIN_D = toon(0x8f6cf0), PINK = toon(0xff9ccb), GOWN = toon(0x2c2370), GOLD = toon(0xffcf5a),
    INK = new THREE.MeshBasicMaterial({ color: 0x1c1240 }), WHITE = new THREE.MeshBasicMaterial({ color: 0xffffff }),
    IRIS = new THREE.MeshBasicMaterial({ color: 0x6f7bff }), CYAN = new THREE.MeshBasicMaterial({ color: 0x7fe9ff }),
    BLUSH = new THREE.MeshBasicMaterial({ color: 0xff7aa8, transparent: true, opacity: 0.55, depthWrite: false }),
    PAPER = toon(0xfff4dc), RED = toon(0xe8445a);

  const mesh = (geo, mat, outline = 0.055, parent) => {
    const m = new THREE.Mesh(geo, mat);
    if (outline) { const o = new THREE.Mesh(geo, OUTLINE); o.scale.setScalar(1 + outline); m.add(o); }
    if (parent) parent.add(m);
    return m;
  };
  const root = new THREE.Group();
  const bodyG = new THREE.Group(); root.add(bodyG);

  // thân + áo cử nhân
  const gown = mesh(new THREE.CylinderGeometry(0.4, 0.66, 0.92, 40, 1), GOWN, 0.035, bodyG); gown.position.y = 0.5;
  const hem = mesh(new THREE.SphereGeometry(0.66, 40, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), GOWN, 0.03, bodyG); hem.position.y = 0.05; hem.scale.y = 0.18;
  for (const s of [-1, 1]) { // khăn vàng hai bên
    const st = mesh(new THREE.BoxGeometry(0.11, 0.86, 0.05), GOLD, 0.06, bodyG);
    st.position.set(0.17 * s, 0.52, 0.5); st.rotation.set(-0.42, 0, 0.3 * s);
  }
  const collar = mesh(new THREE.ConeGeometry(0.16, 0.2, 3), toon(0xf4f0ff), 0, bodyG); collar.position.set(0, 0.9, 0.36); collar.rotation.set(Math.PI + 0.5, 0, 0);
  for (const s of [-1, 1]) { const f = mesh(new THREE.SphereGeometry(0.17, 24, 16), toon(0x2b1d5c), 0.06, bodyG); f.position.set(0.22 * s, 0.05, 0.22); f.scale.set(1, 0.55, 1.35); }

  // tay (khớp vai để vẫy)
  const arms = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(0.44 * s, 0.82, 0.05); bodyG.add(pivot);
    const sleeve = mesh(new THREE.CapsuleGeometry(0.12, 0.26, 6, 16), GOWN, 0.05, pivot); sleeve.position.y = -0.2;
    const hand = mesh(new THREE.SphereGeometry(0.12, 24, 16), SKIN, 0.06, pivot); hand.position.y = -0.44;
    pivot.rotation.z = 0.35 * s; arms.push(pivot);
  }
  // bằng tốt nghiệp ở tay trái
  const dip = new THREE.Group(); arms[0].add(dip); dip.position.set(0.02, -0.46, 0.12); dip.rotation.set(0.2, 0, 1.1);
  mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.62, 20), PAPER, 0.08, dip);
  mesh(new THREE.CylinderGeometry(0.082, 0.082, 0.09, 20), RED, 0, dip);

  // đầu
  const head = new THREE.Group(); head.position.y = 1.42; root.add(head);
  const skull = mesh(new THREE.SphereGeometry(0.66, 48, 32), SKIN, 0.045, head); skull.scale.set(1.1, 0.94, 1);
  for (const s of [-1, 1]) {
    const ear = mesh(new THREE.ConeGeometry(0.22, 0.42, 32), SKIN, 0.06, head); ear.position.set(0.44 * s, 0.56, -0.02); ear.rotation.z = -0.42 * s;
    const inner = mesh(new THREE.ConeGeometry(0.12, 0.26, 24), PINK, 0, head); inner.position.set(0.43 * s, 0.53, 0.1); inner.rotation.set(0.15, 0, -0.42 * s);
  }
  const tuft = mesh(new THREE.TorusGeometry(0.1, 0.035, 8, 20, Math.PI * 1.3), SKIN_D, 0, head); tuft.position.set(0.05, 0.66, 0.05); tuft.rotation.z = 0.3;

  // mặt: nhiều bộ mắt/miệng, bật/tắt theo biểu cảm
  const face = new THREE.Group(); face.position.z = 0.6; head.add(face);
  const flat = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 0.35, p = face) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); p.add(m); return m; };
  const sph = (r) => new THREE.SphereGeometry(r, 24, 16);
  const eyes = { normal: new THREE.Group(), happy: new THREE.Group(), star: new THREE.Group(), love: new THREE.Group(), surprised: new THREE.Group(), dizzy: new THREE.Group() };
  const blinkers = [];
  for (const s of [-1, 1]) {
    const x = 0.24 * s, y = 0.02;
    const e = new THREE.Group(); e.position.set(x, y, 0); eyes.normal.add(e); blinkers.push(e);
    flat(sph(0.13), INK, 0, 0, 0, 0.82, 1.08, 0.35, e);
    flat(sph(0.085), IRIS, 0, -0.04, 0.03, 0.9, 0.75, 0.3, e);
    flat(sph(0.05), CYAN, 0, -0.07, 0.045, 1, 0.6, 0.25, e);
    flat(sph(0.04), WHITE, -0.04, 0.055, 0.06, 1, 1, 0.4, e);
    flat(sph(0.018), WHITE, 0.035, -0.05, 0.065, 1, 1, 0.4, e);
    const arc = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.022, 8, 20, Math.PI), INK); arc.position.set(x, y - 0.02, 0.02); eyes.happy.add(arc);
    const st = new THREE.Mesh(starGeo(0.11, 0.05), toon(0xffd36b)); st.position.set(x, y, 0.03); eyes.star.add(st);
    const ht = new THREE.Mesh(heartGeo(0.1), new THREE.MeshBasicMaterial({ color: 0xff4f8b })); ht.position.set(x, y - 0.03, 0.03); eyes.love.add(ht);
    const big = new THREE.Group(); big.position.set(x, y, 0); eyes.surprised.add(big);
    flat(sph(0.12), INK, 0, 0, 0, 1, 1, 0.35, big); flat(sph(0.045), WHITE, -0.035, 0.04, 0.05, 1, 1, 0.4, big);
    const sp = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.016, 6, 24, Math.PI * 3.2), INK); sp.position.set(x, y, 0.02); eyes.dizzy.add(sp);
  }
  Object.values(eyes).forEach((g) => face.add(g));
  for (const s of [-1, 1]) flat(sph(0.1), BLUSH, 0.4 * s, -0.16, -0.05, 1, 0.55, 0.3);
  const mouths = {
    smile: new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.016, 8, 20, Math.PI), INK),
    open: new THREE.Mesh(sph(0.07), INK),
  };
  mouths.smile.position.set(0, -0.14, 0.04); mouths.smile.rotation.z = Math.PI;
  mouths.open.position.set(0, -0.17, 0.02); mouths.open.scale.set(1, 1.2, 0.3);
  face.add(mouths.smile, mouths.open);

  // mũ tốt nghiệp + tua
  const cap = new THREE.Group(); cap.position.set(0, 0.5, 0); cap.rotation.set(-0.12, 0, -0.08); head.add(cap);
  mesh(new THREE.CylinderGeometry(0.4, 0.43, 0.2, 32), toon(0x1b1638), 0.04, cap);
  const board = mesh(new THREE.BoxGeometry(1.02, 0.06, 1.02), toon(0x241d4a), 0.03, cap); board.position.y = 0.13; board.rotation.y = Math.PI / 4;
  mesh(new THREE.SphereGeometry(0.05, 16, 12), GOLD, 0, cap).position.y = 0.17;
  const tassel = new THREE.Group(); tassel.position.set(0.02, 0.17, 0); cap.add(tassel);
  const cord = mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.5, 6), GOLD, 0, tassel); cord.position.set(0.25, 0, 0.25); cord.rotation.set(Math.PI / 2, 0, -Math.PI / 4); cord.scale.y = 1;
  const hang = new THREE.Group(); hang.position.set(0.5, 0, 0.5); tassel.add(hang);
  const strand = mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.36, 6), GOLD, 0, hang); strand.position.y = -0.18;
  mesh(new THREE.ConeGeometry(0.06, 0.16, 12), GOLD, 0, hang).position.y = -0.4;

  let current = '';
  function setFace(type) {
    if (type === current) return;
    current = type;
    const eye = { normal: 'normal', happy: 'happy', star: 'star', love: 'love', surprised: 'surprised', dizzy: 'dizzy' }[type] || 'normal';
    for (const [k, g] of Object.entries(eyes)) g.visible = k === eye;
    mouths.open.visible = type === 'surprised' || type === 'dizzy' || type === 'star';
    mouths.smile.visible = !mouths.open.visible;
  }
  setFace('normal');

  function update(t, dt, { lookX, lookY, blink, wave, beat }) {
    const breathe = Math.sin(t * 2.2);
    root.position.y = breathe * 0.025 + beat * 0.05;
    bodyG.scale.set(1 + breathe * 0.012, 1 - breathe * 0.012, 1 + breathe * 0.012);
    head.rotation.y = lookX * 0.45;
    head.rotation.x = lookY * 0.25 + Math.sin(t * 1.1) * 0.02;
    head.rotation.z = Math.sin(t * 1.4) * 0.04 - lookX * 0.06;
    for (const b of blinkers) b.scale.y = blink;
    hang.rotation.z = Math.sin(t * 2.6) * 0.25 + lookX * 0.2;
    hang.rotation.x = Math.cos(t * 2.1) * 0.15;
    arms[0].rotation.z = -0.35 - Math.sin(t * 2.2) * 0.03;
    arms[1].rotation.z = wave ? 2.5 + wave * 0.35 : 0.35 + Math.sin(t * 2.2) * 0.03;
    arms[1].rotation.x = wave ? -0.3 : 0;
    tuft.rotation.z = 0.3 + Math.sin(t * 3) * 0.12;
  }
  return { root, setFace, update };
}

function starGeo(R, r) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? r : R; i ? s.lineTo(Math.cos(a) * rad, -Math.sin(a) * rad) : s.moveTo(Math.cos(a) * rad, -Math.sin(a) * rad); }
  return new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: false });
}
function heartGeo(k) {
  const s = new THREE.Shape();
  s.moveTo(0, -k); s.bezierCurveTo(-k * 1.6, -k * 0.1, -k * 0.9, k * 1.1, 0, k * 0.45); s.bezierCurveTo(k * 0.9, k * 1.1, k * 1.6, -k * 0.1, 0, -k);
  return new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: false });
}

// ======================================================================
// "Pim": chim cánh cụt hologram, nhân vật gốc của thiệp.
// Lưng hồng-magenta, bụng kem, đầu cánh cyan, mỏ/chân vàng nhạt, viên pha lê lăng kính trên đỉnh mũ,
// đội mũ tốt nghiệp, khăn vàng + nơ cyan, cầm bằng ở cánh trái.
// ======================================================================
function buildPim() {
  const tones = new Uint8Array([105, 185, 255]);
  const grad = new THREE.DataTexture(tones, 3, 1, THREE.RedFormat);
  grad.minFilter = grad.magFilter = THREE.NearestFilter; grad.needsUpdate = true;
  const toon = (color, extra = {}) => new THREE.MeshToonMaterial({ color, gradientMap: grad, ...extra });
  const OUTLINE = new THREE.MeshBasicMaterial({ color: 0x1c1240, side: THREE.BackSide });
  const BACK = toon(0xe25bb8), BACK_D = toon(0xb83f98), BELLY = toon(0xfff1e6), TIP = toon(0x6fe3ff),
    BEAK = toon(0xffd27a), FEET = toon(0xffbf5e), GOLD = toon(0xffcf5a), PAPER = toon(0xfff4dc), RED = toon(0xe8445a),
    CAP = toon(0x1b1638), BOARD = toon(0x241d4a),
    CRYSTAL = new THREE.MeshToonMaterial({ color: 0xbff6ff, gradientMap: grad, emissive: 0x5a3cff, emissiveIntensity: 0.35, transparent: true, opacity: 0.92 }),
    INK = new THREE.MeshBasicMaterial({ color: 0x1c1240 }), WHITE = new THREE.MeshBasicMaterial({ color: 0xffffff }),
    IRIS = new THREE.MeshBasicMaterial({ color: 0x8a5cff }), CYAN = new THREE.MeshBasicMaterial({ color: 0x7fe9ff }),
    BLUSH = new THREE.MeshBasicMaterial({ color: 0xff7aa8, transparent: true, opacity: 0.6, depthWrite: false });

  const mesh = (geo, mat, outline = 0.05, parent) => {
    const m = new THREE.Mesh(geo, mat);
    if (outline) { const o = new THREE.Mesh(geo, OUTLINE); o.scale.setScalar(1 + outline); m.add(o); }
    if (parent) parent.add(m);
    return m;
  };
  const sph = (r, w = 32, h = 20) => new THREE.SphereGeometry(r, w, h);
  const root = new THREE.Group();
  const bodyG = new THREE.Group(); root.add(bodyG);

  // thân tròn như quả trứng + bụng kem
  const body = mesh(sph(0.72, 48, 32), BACK, 0.035, bodyG); body.position.y = 0.72; body.scale.set(1, 1.02, 0.92);
  const belly = mesh(sph(0.6, 40, 28), BELLY, 0, bodyG); belly.position.set(0, 0.66, 0.2); belly.scale.set(0.86, 0.92, 0.85);
  const tail = mesh(new THREE.ConeGeometry(0.16, 0.3, 16), BACK_D, 0.06, bodyG); tail.position.set(0, 0.22, -0.62); tail.rotation.x = -2.2;
  for (const s of [-1, 1]) { // chân
    const f = mesh(sph(0.16, 24, 16), FEET, 0.07, bodyG); f.position.set(0.24 * s, 0.05, 0.28); f.scale.set(1.15, 0.45, 1.5); f.rotation.y = 0.25 * s;
  }
  // khăn vàng + nơ cyan
  for (const s of [-1, 1]) {
    const st = mesh(new THREE.BoxGeometry(0.12, 0.78, 0.05), GOLD, 0.06, bodyG);
    st.position.set(0.2 * s, 0.78, 0.6); st.rotation.set(-0.35, 0, 0.28 * s);
  }
  const bow = new THREE.Group(); bow.position.set(0, 0.97, 0.66); bow.scale.setScalar(0.85); bodyG.add(bow);
  for (const s of [-1, 1]) { const w = mesh(new THREE.ConeGeometry(0.1, 0.18, 4), TIP, 0.06, bow); w.position.x = 0.09 * s; w.rotation.z = -Math.PI / 2 * s; }
  mesh(sph(0.05, 12, 10), TIP, 0.08, bow);

  // cánh (khớp vai để vẫy), đầu cánh màu cyan
  const arms = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(0.62 * s, 0.98, 0); bodyG.add(pivot);
    const fl = mesh(sph(0.2, 24, 16), BACK, 0.06, pivot); fl.position.y = -0.3; fl.scale.set(0.42, 1.25, 0.8);
    const tip = mesh(sph(0.11, 16, 12), TIP, 0, pivot); tip.position.set(0.01 * s, -0.52, 0); tip.scale.set(0.6, 0.9, 0.9);
    pivot.rotation.z = 0.28 * s; arms.push(pivot);
  }
  const dip = new THREE.Group(); arms[0].add(dip); dip.position.set(0.02, -0.5, 0.16); dip.rotation.set(0.25, 0, 1.15);
  mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.6, 20), PAPER, 0.08, dip);
  mesh(new THREE.CylinderGeometry(0.082, 0.082, 0.09, 20), RED, 0, dip);

  // đầu
  const head = new THREE.Group(); head.position.y = 1.52; root.add(head);
  mesh(sph(0.6, 48, 32), BACK, 0.04, head).scale.set(1.08, 0.96, 1);
  // mặt kem hình trái tim (2 khối tròn chồng nhau)
  for (const s of [-1, 1]) { const m = mesh(sph(0.34, 32, 20), BELLY, 0, head); m.position.set(0.17 * s, -0.04, 0.3); m.scale.set(1, 1.05, 0.7); }
  const chin = mesh(sph(0.3, 32, 20), BELLY, 0, head); chin.position.set(0, -0.2, 0.32); chin.scale.set(1.1, 0.7, 0.7);

  const face = new THREE.Group(); face.position.z = 0.56; head.add(face);
  const flat = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 0.35, p = face) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); p.add(m); return m; };
  const eyes = { normal: new THREE.Group(), happy: new THREE.Group(), star: new THREE.Group(), love: new THREE.Group(), surprised: new THREE.Group(), dizzy: new THREE.Group() };
  const blinkers = [];
  for (const s of [-1, 1]) {
    const x = 0.19 * s, y = 0.04;
    const e = new THREE.Group(); e.position.set(x, y, 0); eyes.normal.add(e); blinkers.push(e);
    flat(sph(0.12, 24, 16), INK, 0, 0, 0, 0.85, 1.1, 0.35, e);
    flat(sph(0.08, 24, 16), IRIS, 0, -0.035, 0.03, 0.9, 0.75, 0.3, e);
    flat(sph(0.045, 16, 12), CYAN, 0, -0.065, 0.045, 1, 0.6, 0.25, e);
    flat(sph(0.038, 16, 12), WHITE, -0.035, 0.05, 0.06, 1, 1, 0.4, e);
    flat(sph(0.017, 12, 10), WHITE, 0.03, -0.045, 0.065, 1, 1, 0.4, e);
    const arc = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.02, 8, 20, Math.PI), INK); arc.position.set(x, y - 0.02, 0.02); eyes.happy.add(arc);
    const st = new THREE.Mesh(starGeo(0.1, 0.045), toon(0xffd36b)); st.position.set(x, y, 0.03); eyes.star.add(st);
    const ht = new THREE.Mesh(heartGeo(0.09), new THREE.MeshBasicMaterial({ color: 0xff4f8b })); ht.position.set(x, y - 0.03, 0.03); eyes.love.add(ht);
    const big = new THREE.Group(); big.position.set(x, y, 0); eyes.surprised.add(big);
    flat(sph(0.11, 24, 16), INK, 0, 0, 0, 1, 1, 0.35, big); flat(sph(0.042, 16, 12), WHITE, -0.03, 0.035, 0.05, 1, 1, 0.4, big);
    const sp = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.015, 6, 24, Math.PI * 3.2), INK); sp.position.set(x, y, 0.02); eyes.dizzy.add(sp);
    flat(starGeo(0.07, 0.035), BLUSH, 0.36 * s, -0.13, -0.08, 1, 1, 1); // má hồng hình ngôi sao
  }
  Object.values(eyes).forEach((g) => face.add(g));
  // mỏ tròn nhỏ màu vàng nhạt (mở ra khi ngạc nhiên/cười lớn)
  const beakTop = mesh(new THREE.ConeGeometry(0.075, 0.13, 20), BEAK, 0.08, face); beakTop.position.set(0, -0.1, 0.06); beakTop.rotation.x = Math.PI / 2; beakTop.scale.set(1.3, 1, 0.7);
  const beakLow = mesh(new THREE.ConeGeometry(0.06, 0.09, 20), toon(0xf0a84a), 0.08, face); beakLow.position.set(0, -0.15, 0.04); beakLow.rotation.x = Math.PI / 2 + 0.5; beakLow.scale.set(1.2, 1, 0.6);

  // mũ tốt nghiệp + viên pha lê + tua
  const cap = new THREE.Group(); cap.position.set(0, 0.48, 0); cap.rotation.set(-0.12, 0, 0.08); head.add(cap);
  mesh(new THREE.CylinderGeometry(0.38, 0.41, 0.19, 32), CAP, 0.04, cap);
  const board = mesh(new THREE.BoxGeometry(0.98, 0.06, 0.98), BOARD, 0.03, cap); board.position.y = 0.12; board.rotation.y = Math.PI / 4;
  const crystal = mesh(new THREE.OctahedronGeometry(0.11, 0), CRYSTAL, 0.08, cap); crystal.position.y = 0.34; crystal.scale.set(0.8, 1.35, 0.8);
  mesh(sph(0.05, 16, 12), GOLD, 0, cap).position.y = 0.16;
  const hang = new THREE.Group(); hang.position.set(-0.48, 0.16, 0.48); cap.add(hang);
  const cord = mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.68, 6), GOLD, 0, cap); cord.position.set(-0.24, 0.16, 0.24); cord.rotation.set(Math.PI / 2, 0, Math.PI / 4);
  mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.34, 6), GOLD, 0, hang).position.y = -0.17;
  mesh(new THREE.ConeGeometry(0.06, 0.15, 12), GOLD, 0, hang).position.y = -0.38;

  let current = '';
  function setFace(type) {
    if (type === current) return;
    current = type;
    const eye = eyes[type] ? type : 'normal';
    for (const [k, g] of Object.entries(eyes)) g.visible = k === eye;
    const open = type === 'surprised' || type === 'dizzy' || type === 'star' || type === 'happy';
    beakLow.rotation.x = Math.PI / 2 + (open ? 0.95 : 0.5);
    beakLow.position.y = open ? -0.17 : -0.15;
  }
  setFace('normal');

  function update(t, dt, { lookX, lookY, blink, wave, beat }) {
    const breathe = Math.sin(t * 2.2);
    // lắc lư sang hai bên kiểu chim cánh cụt + nhún theo nhạc
    root.position.y = Math.abs(Math.sin(t * 2.2)) * 0.03 + beat * 0.05;
    root.rotation.z = Math.sin(t * 2.2) * 0.045;
    bodyG.scale.set(1 + breathe * 0.012, 1 - breathe * 0.012, 1 + breathe * 0.012);
    head.rotation.y = lookX * 0.45;
    head.rotation.x = lookY * 0.25 + Math.sin(t * 1.1) * 0.02;
    head.rotation.z = Math.sin(t * 1.4) * 0.05 - lookX * 0.06;
    for (const b of blinkers) b.scale.y = blink;
    hang.rotation.z = Math.sin(t * 2.6) * 0.25 - lookX * 0.2;
    hang.rotation.x = Math.cos(t * 2.1) * 0.15;
    crystal.rotation.y = t * 1.2;
    crystal.position.y = 0.34 + Math.sin(t * 2) * 0.03;
    arms[0].rotation.z = -0.28 - Math.sin(t * 2.2) * 0.05;
    arms[1].rotation.z = wave ? 2.3 + wave * 0.4 : 0.28 + Math.sin(t * 2.2 + 1) * 0.08;
    arms[1].rotation.x = wave ? -0.25 : 0;
  }
  return { root, setFace, update };
}
