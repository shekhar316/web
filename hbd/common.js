/* Shared helpers for the cosmic reveal animations.
   Usage in a page:  <script src="common.js"></script>
                     <script>CB.run({ duration, init(S){}, frame(S, dt){} })</script>
   URL options:  ?text=Hello%20World   (use \n for a new line)   &loop=0  (play once)
*/
(function () {
  const params = new URLSearchParams(location.search);
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => t * t * (3 - 2 * t);
  const TEXT = (params.get('text') || 'Happy Birthday Anjali').replace(/\\n/g, '\n');
  const LOOP = params.get('loop') !== '0';

  const style = document.createElement('style');
  style.textContent = `
    html,body{margin:0;height:100%;background:#000;overflow:hidden}
    canvas{display:block;width:100vw;height:100vh;cursor:pointer}
    .cb-ui{position:fixed;font:12px/1 system-ui,sans-serif;letter-spacing:.12em;color:rgba(200,190,255,.4);user-select:none}
    .cb-back{top:14px;left:16px;text-decoration:none;padding:8px 12px;border:1px solid rgba(200,190,255,.2);border-radius:20px;background:rgba(10,8,25,.4)}
    .cb-back:hover{color:#fff;border-color:rgba(200,190,255,.6)}
    .cb-hint{left:0;right:0;bottom:14px;text-align:center;pointer-events:none}
  `;
  document.head.appendChild(style);

  function run(scene) {
    const canvas = document.createElement('canvas');
    document.body.appendChild(canvas);
    const back = document.createElement('a');
    back.className = 'cb-ui cb-back'; back.href = 'index.html'; back.textContent = '\u2190 GALLERY';
    const hint = document.createElement('div');
    hint.className = 'cb-ui cb-hint'; hint.textContent = 'CLICK TO REPLAY';
    document.body.append(back, hint);

    const ctx = canvas.getContext('2d');
    const S = { ctx, canvas, rand, clamp, lerp, ease, TEXT, LOOP, T: 0, W: 0, H: 0, CX: 0, CY: 0, R: 0, DPR: 1 };
    let nebula = null, spiral = [], dust = [], maskCache = null, last = 0;
    const sprites = {};

    // coloured glow sprite (draw with 'lighter' composite)
    S.sprite = (hue, sat = 90, light = 65) => {
      // quantize so callers passing continuously-changing values reuse a small, bounded set of sprites
      hue = Math.round(hue / 8) * 8; sat = Math.round(sat / 10) * 10; light = Math.round(light / 5) * 5;
      const key = `${hue}|${sat}|${light}`;
      if (sprites[key]) return sprites[key];
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const g = c.getContext('2d');
      const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grd.addColorStop(0, `hsla(${hue},${sat}%,${light}%,1)`);
      grd.addColorStop(0.25, `hsla(${hue},${sat}%,${light}%,.35)`);
      grd.addColorStop(1, `hsla(${hue},${sat}%,${light}%,0)`);
      g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
      return (sprites[key] = c);
    };
    S.glow = (x, y, size, alpha, hue, sat, light) => {
      ctx.globalAlpha = alpha;
      ctx.drawImage(S.sprite(hue, sat, light), x - size / 2, y - size / 2, size, size);
    };

    // ── galaxy background ──
    function buildBackground() {
      const { W, H } = S;
      nebula = document.createElement('canvas'); nebula.width = W; nebula.height = H;
      const n = nebula.getContext('2d');
      n.globalCompositeOperation = 'lighter';
      const blobs = [
        [0.25, 0.30, 0.55, '110,60,255', .20], [0.78, 0.25, 0.45, '255,60,170', .14],
        [0.70, 0.78, 0.60, '40,120,255', .17], [0.18, 0.80, 0.40, '150,40,220', .14],
        [0.50, 0.50, 0.50, '70,40,160', .15],
      ];
      for (const [x, y, r, rgb, a] of blobs) {
        const rad = r * Math.max(W, H);
        const g = n.createRadialGradient(x * W, y * H, 0, x * W, y * H, rad);
        g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`);
        n.fillStyle = g; n.fillRect(0, 0, W, H);
      }
      spiral = [];
      const arms = 3, count = 2200, maxR = Math.max(W, H) * 0.75;
      for (let i = 0; i < count; i++) {
        const r = Math.pow(Math.random(), 1.6) * maxR;
        const arm = (i % arms) * (Math.PI * 2 / arms);
        const a = arm + r / maxR * 5.5 + rand(-0.35, 0.35) * (1.2 - r / maxR);
        spiral.push({ r, a, s: rand(0.4, 1.6), h: rand(200, 320), tw: rand(0, 6.28) });
      }
      dust = [];
      for (let i = 0; i < 240; i++) dust.push({ x: Math.random(), y: Math.random(), s: rand(0.3, 1.3), tw: rand(0, 6.28), sp: rand(0.5, 2.5) });
    }

    function drawBackground(t) {
      const { W, H, CX, CY } = S;
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
      if (scene.bg === false) return;
      const dim = scene.bgDim == null ? 1 : scene.bgDim;
      ctx.save();
      ctx.globalAlpha = 0.9 * dim;
      const sc = 1.15 + Math.sin(t * 0.07) * 0.03;
      ctx.translate(CX, CY); ctx.rotate(Math.sin(t * 0.03) * 0.05); ctx.scale(sc, sc);
      ctx.drawImage(nebula, -CX, -CY, W, H);
      ctx.restore();
      ctx.globalCompositeOperation = 'lighter';
      for (const d of dust) {
        ctx.globalAlpha = (0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t * d.sp + d.tw))) * dim;
        ctx.fillStyle = '#cfd8ff';
        ctx.fillRect(d.x * W, d.y * H, d.s, d.s);
      }
      const rot = t * 0.035, tilt = -0.45, ct = Math.cos(tilt), st = Math.sin(tilt), mx = Math.max(W, H) * 0.75;
      for (const s of spiral) {
        const a = s.a + rot * (1.4 - s.r / mx);
        const x = Math.cos(a) * s.r, y = Math.sin(a) * s.r * 0.5;
        ctx.globalAlpha = (0.25 + 0.5 * (0.5 + 0.5 * Math.sin(t * 1.3 + s.tw))) * dim;
        ctx.fillStyle = `hsl(${s.h},80%,75%)`;
        ctx.fillRect(CX + x * ct - y * st, CY + x * st + y * ct, s.s, s.s);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    // ── text helpers ──
    function layoutText() {
      const { W, H, CX, CY } = S;
      const lines = TEXT.split('\n');
      const o = document.createElement('canvas').getContext('2d');
      const family = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';
      o.font = `800 100px ${family}`;
      const widest = Math.max(...lines.map(l => o.measureText(l).width), 1);
      const size = Math.min(W * 0.86 / widest * 100, H * 0.22, 190);
      const lh = size * 1.18;
      S.text = { lines, size, lh, y0: CY - (lines.length - 1) * lh / 2, family };
      maskCache = null;
    }
    function textImage() {
      if (maskCache) return maskCache;
      const { W, H, CX } = S, { lines, size, lh, y0, family } = S.text;
      const off = document.createElement('canvas'); off.width = W; off.height = H;
      const o = off.getContext('2d');
      o.font = `800 ${size}px ${family}`;
      o.textAlign = 'center'; o.textBaseline = 'middle'; o.fillStyle = '#fff';
      lines.forEach((l, i) => o.fillText(l, CX, y0 + i * lh));
      return (maskCache = o.getImageData(0, 0, W, H).data);
    }
    // shuffled [x,y] points filling the text; at most `max` of them
    S.textPoints = (max = 1000, density = 38) => {
      const { W, H } = S, data = textImage();
      const step = Math.max(2, Math.round(S.text.size / density));
      let pts = [];
      for (let y = 0; y < H; y += step)
        for (let x = 0; x < W; x += step)
          if (data[(y * W + x) * 4 + 3] > 128) pts.push([x + rand(-1, 1), y + rand(-1, 1)]);
      for (let i = pts.length - 1; i > 0; i--) {
        const j = (Math.random() * (i + 1)) | 0;
        [pts[i], pts[j]] = [pts[j], pts[i]];
      }
      if (pts.length > max) pts = pts.slice(0, max);
      return pts;
    };
    // boolean grid of the text shape, cell size `step`
    S.textGrid = step => {
      const { W, H } = S, data = textImage();
      const gw = Math.ceil(W / step), gh = Math.ceil(H / step);
      const mask = new Uint8Array(gw * gh);
      for (let gy = 0; gy < gh; gy++)
        for (let gx = 0; gx < gw; gx++) {
          const x = Math.min(W - 1, gx * step + (step >> 1)), y = Math.min(H - 1, gy * step + (step >> 1));
          if (data[(y * W + x) * 4 + 3] > 128) mask[gy * gw + gx] = 1;
        }
      return { gw, gh, mask, step };
    };
    // soft, subdued gradient text
    S.drawText = (alpha, colors = ['#5fb6d6', '#a994d8', '#d776b8']) => {
      if (alpha <= 0) return;
      const { W, CX } = S, { lines, size, lh, y0, family } = S.text;
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${size}px ${family}`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const g = ctx.createLinearGradient(CX - W * 0.4, 0, CX + W * 0.4, 0);
      g.addColorStop(0, colors[0]); g.addColorStop(0.5, colors[1]); g.addColorStop(1, colors[2]);
      ctx.fillStyle = g;
      ctx.shadowColor = 'rgba(150,110,230,.5)'; ctx.shadowBlur = 8;
      lines.forEach((l, i) => ctx.fillText(l, CX, y0 + i * lh));
      ctx.restore();
    };
    S.heartPoint = () => {
      const outline = Math.random() < 0.55, t = rand(0, Math.PI * 2);
      let x = 16 * Math.pow(Math.sin(t), 3);
      let y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
      const k = outline ? rand(0.9, 1.0) : Math.sqrt(Math.random()) * 0.88;
      return [x * k / 17 * 1.15, (y + 2.5) * k / 17 * 1.15];
    };

    // ── lifecycle ──
    function reset() { S.T = 0; scene.init(S); }
    function resize() {
      S.DPR = Math.min(window.devicePixelRatio || 1, 2);
      S.W = window.innerWidth; S.H = window.innerHeight;
      canvas.width = S.W * S.DPR; canvas.height = S.H * S.DPR;
      ctx.setTransform(S.DPR, 0, 0, S.DPR, 0, 0);
      S.CX = S.W / 2; S.CY = S.H / 2; S.R = Math.min(S.W, S.H) * 0.19;
      buildBackground(); layoutText(); reset();
    }
    function frame(now) {
      const dt = Math.min(0.033, (now - last) / 1000 || 0.016);
      last = now; S.T += dt;
      drawBackground(S.T + 100);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      scene.frame(S, dt);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      const m = clamp(S.T / 0.8 + 0.2) * (LOOP ? clamp((scene.duration - S.T) / 1.2) : 1);
      if (m < 1) { ctx.fillStyle = `rgba(0,0,0,${1 - m})`; ctx.fillRect(0, 0, S.W, S.H); }
      if (LOOP && S.T > scene.duration) reset();
      requestAnimationFrame(frame);
    }
    window.addEventListener('resize', resize);
    canvas.addEventListener('click', reset);
    resize();
    requestAnimationFrame(t => { last = t; frame(t); });
    return S;
  }

  window.CB = { run, rand, clamp, lerp, ease };
})();
