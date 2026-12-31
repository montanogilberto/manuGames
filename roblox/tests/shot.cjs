// Dibuja lo que guardó shot.luau con three.js: node tests/shot.cjs <entrada.json> <prefijo de salida>
// Es una aproximación: los materiales, la luz y las partículas de Roblox se ven distintos.
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const three = readFileSync(join(__dirname, '../../node_modules/three/build/three.module.js'), 'utf8');
const core = readFileSync(join(__dirname, '../../node_modules/three/build/three.core.js'), 'utf8');
const page_ = `<body style="margin:0;overflow:hidden;font-family:Montserrat,Arial,sans-serif"><canvas id=c width=1280 height=720></canvas><div id=g style="position:absolute;inset:0"></div>
<script type=module>
import * as T from '/three.module.js';
window.draw = (d) => {
  const r = new T.WebGLRenderer({ canvas: document.getElementById('c'), antialias: true }); r.setSize(1280, 720); r.shadowMap.enabled = true;
  const s = new T.Scene(); s.background = new T.Color('#a9cdea'); s.fog = new T.Fog('#c9dcea', 250, 1500);
  s.add(new T.HemisphereLight('#dfeaf7', '#8a8272', 1.9)); const eye = new T.Vector3(d.camera[0], d.camera[1], d.camera[2]);
  const sun = new T.DirectionalLight('#fff2dc', 2.6); sun.position.copy(eye).add(new T.Vector3(140, 220, 90)); sun.target.position.copy(eye); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -160, right: 160, top: 160, bottom: -160, near: 1, far: 700 }); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.05; s.add(sun, sun.target);
  const geo = { box: new T.BoxGeometry(1, 1, 1), ball: new T.SphereGeometry(.5, 20, 14), cylinder: new T.CylinderGeometry(.5, .5, 1, 18).rotateZ(Math.PI / 2) };
  const m4 = (c) => new T.Matrix4().set(c[3], c[4], c[5], c[0], c[6], c[7], c[8], c[1], c[9], c[10], c[11], c[2], 0, 0, 0, 1);
  for (const p of d.parts) {
    const neon = p.m === 'Neon'; const mat = neon ? new T.MeshBasicMaterial({ color: p.k }) : new T.MeshLambertMaterial({ color: p.k });
    if (p.t > 0) { mat.transparent = true; mat.opacity = 1 - p.t; }
    const o = new T.Mesh(geo[p.f], mat); o.matrixAutoUpdate = false; o.matrix.copy(m4(p.c)).scale(new T.Vector3(...p.s)); o.castShadow = !neon; o.receiveShadow = true; s.add(o);
    if (p.text) for (const side of [-1, 1]) { const c = document.createElement('canvas'); c.height = 100; c.width = 100 * p.s[0] / p.s[1]; const x = c.getContext('2d'); x.font = '900 70px Arial'; x.fillStyle = '#ffd24a'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(p.text, c.width / 2, 52);
      const l = new T.Mesh(new T.PlaneGeometry(p.s[0], p.s[1]), new T.MeshBasicMaterial({ map: new T.CanvasTexture(c), transparent: true })); l.matrixAutoUpdate = false; l.matrix.copy(m4(p.c)).multiply(new T.Matrix4().makeRotationY(side < 0 ? Math.PI : 0)).multiply(new T.Matrix4().makeTranslation(0, 0, p.s[2] / 2 + .05)); s.add(l); }
  }
  const cam = new T.PerspectiveCamera(d.fov, 1280 / 720, .5, 4000); cam.matrixAutoUpdate = false; cam.matrix.copy(m4(d.camera)); cam.matrixWorldNeedsUpdate = true;
  r.render(s, cam);
  const put = (n, to) => { const e = document.createElement('div'); const a = (v) => Math.round((1 - v) * 255).toString(16).padStart(2, '0');
    if (!n.visible) return; const css = (sc, of) => 'calc(' + sc * 100 + '% + ' + of + 'px)';
    Object.assign(e.style, { position: 'absolute', boxSizing: 'border-box', left: css(n.pos[0], n.pos[1]), top: css(n.pos[2], n.pos[3]), width: css(n.size[0], n.size[1]), height: css(n.size[2], n.size[3]), transform: 'translate(' + -n.anchor[0] * 100 + '%,' + -n.anchor[1] * 100 + '%)', background: n.bg + a(n.clear), borderRadius: (n.radius || 0) + 'px' });
    if (n.scale) { e.style.transformOrigin = '0 0'; e.style.transform = 'scale(' + n.scale + ')'; }
    if (n.text !== undefined) { const t = document.createElement('div'); t.textContent = n.text; Object.assign(t.style, { position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', whiteSpace: 'pre', justifyContent: { Left: 'flex-start', Right: 'flex-end', Center: 'center' }[n.align], font: '800 ' + n.px * .86 + 'px Montserrat,Arial', color: n.ink }); if (n.stroke) { t.style.webkitTextStroke = n.stroke[1] * 2 + 'px ' + n.stroke[0]; t.style.paintOrder = 'stroke fill'; } e.append(t); }
    else if (n.stroke) e.style.outline = n.stroke[1] + 'px solid ' + n.stroke[0];
    for (const k of Object.values(n.kids)) put(k, e); to.append(e); };
  put(d.gui, document.getElementById('g'));
};
window.ready = true;
</script>`;
(async () => {
  const shots = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  await Promise.all(shots.map(async (d, i) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('pageerror', (e) => console.log('error', e.message));
    await page.route('**/*', (route) => { const u = route.request().url(); const js = { contentType: 'text/javascript' }; return u.endsWith('three.module.js') ? route.fulfill({ ...js, body: three }) : u.endsWith('three.core.js') ? route.fulfill({ ...js, body: core }) : route.fulfill({ contentType: 'text/html', body: page_ }); });
    await page.goto('http://vista.local/'); await page.waitForFunction('window.ready');
    await page.evaluate((x) => window.draw(x), d);
    await page.screenshot({ path: `${process.argv[3]}-${i}.png` });
  }));
  await browser.close();
})();
