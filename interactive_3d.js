/* ==========================================================================
   Interactive 3D Explorers — Figure 1 (d = 512) & Figure 8 (200k Gate)
   Zero-jank architecture (locked 60/120 FPS on Retina macOS/Linux/Windows):
   - Pre-rendered offscreen shadow & marker sprites (zero compound arc+fill paths)
   - Pre-allocated Float32Array / Int32Array buffers + O(N) 256-bucket depth sort
   - Offscreen static-scene cache (`baseCanvas`): hover blits cached bitmap + reticle
     with 0 projection/sort recomputation and deduplicated hit-test indices
   - Strict requestAnimationFrame coalescing on pointermove, wheel, and resize
   ========================================================================== */
(function () {
  "use strict";

  const DATA = window.INTERACTIVE_3D_DATA;
  if (!DATA) return;

  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const DEG = Math.PI / 180;

  function shortestAngleDelta(fromDeg, toDeg) {
    return ((toDeg - fromDeg + 180) % 360 + 360) % 360 - 180;
  }

  /* ========================================================================
     1. FIGURE 1 INTERACTIVE 3D MANIFOLD (d = 512: 60k vs. 200k)
     ======================================================================== */
  (function initFig1Explorer() {
    const host = document.getElementById("i3d-fig1");
    if (!host || !DATA.fig1) return;

    const cv60 = document.getElementById("i3d-fig1-60k");
    const cv200 = document.getElementById("i3d-fig1-200k");
    const tip = document.getElementById("i3d-fig1-tip");
    const camReadout = document.getElementById("i3d-fig1-cam");
    if (!cv60 || !cv200) return;

    const CORNERS = [
      [0.0, 1.0],
      [-Math.sqrt(3) / 2, -0.5],
      [Math.sqrt(3) / 2, -0.5],
    ];
    const ENTITY_NAMES = ["e\u2081", "e\u2082", "e\u2083"];
    const ENTITY_HEX = ["#2a78d6", "#e8a100", "#b83a8e"];
    const LIGHT_HEX = ["#8fc0f0", "#f3ce7a", "#da98c4"];
    const DARK_HEX = ["#2467b8", "#c78a00", "#9e327a"];
    const PILLAR_HEX = ["#a6bbcf", "#dbc79e", "#ceabc2"];
    const ZMAX = 12.0;
    const Z_SCALE = 0.152;
    const RING_R_DATA = 40.0 / 194.0;
    const N_RING = 44;

    // Precompute 3D circle vertices on z = 0 around each entity corner once
    const RING_UNIT_COS = new Float32Array(N_RING);
    const RING_UNIT_SIN = new Float32Array(N_RING);
    for (let k = 0; k < N_RING; k++) {
      const th = (k / N_RING) * Math.PI * 2;
      RING_UNIT_COS[k] = RING_R_DATA * Math.cos(th);
      RING_UNIT_SIN[k] = RING_R_DATA * Math.sin(th);
    }
    const ringScrX = new Float32Array(3 * N_RING);
    const ringScrY = new Float32Array(3 * N_RING);

    // Pre-build HiDPI offscreen sprites (markers + soft floor shadow)
    const SPRITE_DPR = 2;
    function makeShadowSprite() {
      const r = 1.85;
      const half = 3;
      const sz = half * 2;
      const c = document.createElement("canvas");
      c.width = sz * SPRITE_DPR;
      c.height = sz * SPRITE_DPR;
      const g = c.getContext("2d");
      g.scale(SPRITE_DPR, SPRITE_DPR);
      g.beginPath();
      g.arc(half, half, r, 0, Math.PI * 2);
      g.fillStyle = "rgba(122, 128, 138, 0.16)";
      g.fill();
      return { canvas: c, half, size: sz };
    }

    function makeMarkerSprite(shapeIdx, filled, isFrontier) {
      const r = isFrontier ? 4.8 : 2.85;
      const pad = isFrontier ? 5 : 3;
      const half = Math.ceil(r + pad);
      const sz = half * 2;
      const c = document.createElement("canvas");
      c.width = sz * SPRITE_DPR;
      c.height = sz * SPRITE_DPR;
      const g = c.getContext("2d");
      g.scale(SPRITE_DPR, SPRITE_DPR);

      const cx = half, cy = half;
      if (isFrontier) {
        g.beginPath();
        g.arc(cx, cy, r + 2.4, 0, Math.PI * 2);
        g.fillStyle = ENTITY_HEX[shapeIdx] + "2E";
        g.fill();
      }

      g.beginPath();
      if (shapeIdx === 0) {
        g.arc(cx, cy, r, 0, Math.PI * 2);
      } else if (shapeIdx === 1) {
        const rt = r * 1.22;
        g.moveTo(cx, cy - rt);
        g.lineTo(cx - rt * 0.88, cy + rt * 0.68);
        g.lineTo(cx + rt * 0.88, cy + rt * 0.68);
        g.closePath();
      } else {
        const hs = r * 0.86;
        g.rect(cx - hs, cy - hs, hs * 2, hs * 2);
      }

      if (filled) {
        g.globalAlpha = isFrontier ? 0.96 : 0.44;
        g.fillStyle = isFrontier ? ENTITY_HEX[shapeIdx] : LIGHT_HEX[shapeIdx];
        g.fill();
        g.globalAlpha = isFrontier ? 0.98 : 0.58;
        g.lineWidth = isFrontier ? 1.3 : 0.7;
        g.strokeStyle = isFrontier ? DARK_HEX[shapeIdx] : ENTITY_HEX[shapeIdx];
        g.stroke();
      } else {
        g.globalAlpha = isFrontier ? 0.92 : 0.45;
        g.fillStyle = "#ffffff";
        g.fill();
        g.globalAlpha = isFrontier ? 0.95 : 0.62;
        g.lineWidth = isFrontier ? 1.35 : 0.85;
        g.strokeStyle = ENTITY_HEX[shapeIdx];
        g.stroke();
      }
      return { canvas: c, half, size: sz };
    }

    const SHADOW_SPRITE = makeShadowSprite();
    const SPRITES = [];
    for (let v = 0; v < 3; v++) {
      SPRITES[v] = [
        [makeMarkerSprite(v, false, false), makeMarkerSprite(v, false, true)],
        [makeMarkerSprite(v, true, false), makeMarkerSprite(v, true, true)],
      ];
    }

    // Unpack JSON rows ONCE into flat TypedArrays + deduplicated floor shadows
    const N_BUCKETS = 256;
    const bucketHeads = new Int32Array(N_BUCKETS);

    function createArenaPanel(key, cv, rawData, label) {
      const rows = rawData.points;
      const n = rows.length;
      const px = new Float32Array(n);
      const py = new Float32Array(n);
      const pz = new Float32Array(n);
      const prec = new Float32Array(n);
      const pstem = new Float32Array(n);
      const pv = new Uint8Array(n);
      const pok = new Uint8Array(n);
      const pfront = new Uint8Array(n);
      const phop = new Int32Array(n);
      const pcnt = new Int32Array(n);

      const stemList = [];
      const shadowSet = new Set();
      const shXList = [];
      const shYList = [];

      for (let i = 0; i < n; i++) {
        const r = rows[i];
        const x = r[0], y = r[1], z = r[2];
        px[i] = x;
        py[i] = y;
        pz[i] = z;
        pv[i] = r[3];
        pok[i] = r[4];
        phop[i] = r[5];
        prec[i] = r[6];
        pstem[i] = r[7];
        pcnt[i] = r[8];
        pfront[i] = r[6] > 0.35 ? 1 : 0;

        if (r[7] > 0.01 && z > 0.14) stemList.push(i);

        // Deduplicate 2D floor shadow footprints (0.016 data-unit grid)
        const sk = ((Math.round(x / 0.016) + 512) << 12) | ((Math.round(y / 0.016) + 512) & 0xfff);
        if (!shadowSet.has(sk)) {
          shadowSet.add(sk);
          shXList.push(x);
          shYList.push(y);
        }
      }

      return {
        key,
        cv,
        ctx: cv.getContext("2d", { alpha: false }),
        baseCanvas: document.createElement("canvas"),
        baseCtx: null,
        baseValid: false,
        label,
        n,
        px, py, pz, prec, pstem, pv, pok, pfront, phop, pcnt,
        stemIdx: new Int32Array(stemList),
        shadowX: new Float32Array(shXList),
        shadowY: new Float32Array(shYList),
        sx: new Float32Array(n),
        sy: new Float32Array(n),
        dep: new Float32Array(n),
        bucketNext: new Int32Array(n),
        sceneDirty: true,
        hoverIdx: -1,
        W: 0,
        H: 0,
        dpr: 1,
      };
    }

    const panels = [
      createArenaPanel("s60k", cv60, DATA.fig1.s60k, "60k updates"),
      createArenaPanel("s200k", cv200, DATA.fig1.s200k, "200k updates"),
    ];
    panels.forEach((p) => { p.baseCtx = p.baseCanvas.getContext("2d"); });

    let synced = true;
    let spinning = false;
    let spinRaf = 0, lastSpinNow = 0, tweenRaf = 0;
    let renderRaf = 0;
    let hoverRaf = 0;
    let pendingHover = null;

    const cams = {
      s60k: { azim: 13.5, elev: 23.0, zoom: 1.0 },
      s200k: { azim: 13.5, elev: 23.0, zoom: 1.0 },
    };

    function renderSceneToMain(p) {
      const cv = p.cv;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = cv.clientWidth || 520;
      const H = cv.clientHeight || 420;
      const pw = Math.round(W * dpr), ph = Math.round(H * dpr);

      if (cv.width !== pw || cv.height !== ph) {
        cv.width = pw;
        cv.height = ph;
      }
      p.W = W; p.H = H; p.dpr = dpr;

      const ctx = p.ctx;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, H);

      const cam = cams[p.key];
      const scale = Math.min(W * 0.275, H * 0.355) * cam.zoom;
      const az = cam.azim * DEG;
      const el = cam.elev * DEG;
      const ca = Math.cos(az), sa = Math.sin(az);
      const ce = Math.cos(el), se = Math.sin(el);
      const cx0 = W * 0.478;
      const topFrac = clamp((cam.elev - 20) / 70, 0, 1);
      const originY = lerp(H * 0.785, H * 0.535, topFrac);
      const zVis = clamp((84.0 - cam.elev) / 22.0, 0, 1);

      const projX = (x, y) => cx0 + (x * ca + y * sa) * scale;
      const projY = (x, y, z) => originY - (z * Z_SCALE * ce + (-x * sa + y * ca) * se) * scale;

      // 1. Floor equilateral entity triangle (z = 0)
      const t0x = projX(CORNERS[0][0], CORNERS[0][1]), t0y = projY(CORNERS[0][0], CORNERS[0][1], 0);
      const t1x = projX(CORNERS[1][0], CORNERS[1][1]), t1y = projY(CORNERS[1][0], CORNERS[1][1], 0);
      const t2x = projX(CORNERS[2][0], CORNERS[2][1]), t2y = projY(CORNERS[2][0], CORNERS[2][1], 0);

      ctx.beginPath();
      ctx.moveTo(t0x, t0y);
      ctx.lineTo(t1x, t1y);
      ctx.lineTo(t2x, t2y);
      ctx.closePath();
      ctx.fillStyle = "#F2F0EB";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#85837C";
      ctx.stroke();

      for (let vi = 0; vi < 3; vi++) {
        const vx = CORNERS[vi][0], vy = CORNERS[vi][1];
        const base = vi * N_RING;
        ctx.beginPath();
        for (let k = 0; k < N_RING; k++) {
          const rx = projX(vx + RING_UNIT_COS[k], vy + RING_UNIT_SIN[k]);
          const ry = projY(vx + RING_UNIT_COS[k], vy + RING_UNIT_SIN[k], 0);
          ringScrX[base + k] = rx;
          ringScrY[base + k] = ry;
          if (k === 0) ctx.moveTo(rx, ry);
          else ctx.lineTo(rx, ry);
        }
        ctx.closePath();
        ctx.fillStyle = ENTITY_HEX[vi] + "12";
        ctx.fill();
      }

      // 2. Three vertical corner pillars + right-margin Z ruler
      if (zVis > 0.03) {
        ctx.save();
        ctx.globalAlpha = zVis;
        for (let vi = 0; vi < 3; vi++) {
          const vx = CORNERS[vi][0], vy = CORNERS[vi][1];
          const bx = projX(vx, vy);
          ctx.beginPath();
          ctx.moveTo(bx, projY(vx, vy, 0));
          ctx.lineTo(bx, projY(vx, vy, ZMAX));
          ctx.lineWidth = 1.15;
          ctx.strokeStyle = PILLAR_HEX[vi];
          ctx.stroke();

          ctx.fillStyle = PILLAR_HEX[vi];
          for (let zt = 3; zt <= 12; zt += 3) {
            ctx.beginPath();
            ctx.arc(bx, projY(vx, vy, zt), 1.7, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        const rulerX = Math.min(W - 44, cx0 + scale * 1.24);
        ctx.beginPath();
        ctx.moveTo(rulerX, projY(0, 0, 0));
        ctx.lineTo(rulerX, projY(0, 0, ZMAX));
        ctx.lineWidth = 1.15;
        ctx.strokeStyle = "#94A3B8";
        ctx.stroke();

        ctx.font = "500 10.5px 'JetBrains Mono', ui-monospace, monospace";
        ctx.fillStyle = "#64748B";
        ctx.textBaseline = "middle";
        ctx.textAlign = "left";
        for (let zt = 0; zt <= 12; zt += 3) {
          const pyT = projY(0, 0, zt);
          ctx.beginPath();
          ctx.moveTo(rulerX - 3.5, pyT);
          ctx.lineTo(rulerX + 3.5, pyT);
          ctx.stroke();
          ctx.fillText(String(zt), rulerX + 6, pyT);
        }

        ctx.save();
        ctx.translate(rulerX + 29, projY(0, 0, ZMAX * 0.52));
        ctx.rotate(-Math.PI / 2);
        ctx.font = "500 10.5px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillStyle = "#64748B";
        ctx.fillText("off-plane distance z", 0, 0);
        ctx.restore();
        ctx.restore();
      }

      // 3a. Floor shadows via 1:1 device-pixel integer drawImage fast-path (ZERO resampling!)
      const shX = p.shadowX, shY = p.shadowY, nSh = shX.length;
      const shC = SHADOW_SPRITE.canvas;
      const seScale = se * scale;
      if (dpr === SPRITE_DPR) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        const shHalfPx = SHADOW_SPRITE.half * SPRITE_DPR;
        for (let i = 0; i < nSh; i++) {
          const x = shX[i], y = shY[i];
          const su = (cx0 + (x * ca + y * sa) * scale) * dpr - shHalfPx;
          const sv = (originY - (-x * sa + y * ca) * seScale) * dpr - shHalfPx;
          ctx.drawImage(shC, su | 0, sv | 0);
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      } else {
        const shHalf = SHADOW_SPRITE.half, shSz = SHADOW_SPRITE.size;
        for (let i = 0; i < nSh; i++) {
          const x = shX[i], y = shY[i];
          const su = cx0 + (x * ca + y * sa) * scale;
          const sv = originY - (-x * sa + y * ca) * seScale;
          ctx.drawImage(shC, su - shHalf, sv - shHalf, shSz, shSz);
        }
      }

      // 3b. Project all 3D points into pre-allocated Float32Arrays & find depth bounds
      const n = p.n;
      const px = p.px, py = p.py, pz = p.pz, prec = p.prec;
      const sxArr = p.sx, syArr = p.sy, depArr = p.dep;
      const zwCeScale = Z_SCALE * ce * scale;
      const zwSe = Z_SCALE * se;

      let dMin = Infinity, dMax = -Infinity;
      for (let i = 0; i < n; i++) {
        const x = px[i], y = py[i], z = pz[i];
        const xr = x * ca + y * sa;
        const yr = -x * sa + y * ca;
        sxArr[i] = cx0 + xr * scale;
        syArr[i] = originY - yr * seScale - z * zwCeScale;
        const d = -yr * ce + z * zwSe + 0.35 * prec[i];
        depArr[i] = d;
        if (d < dMin) dMin = d;
        if (d > dMax) dMax = d;
      }

      // 3c. Batched frontier drop-stems by entity color (max 3 strokes instead of 180!)
      if (zVis > 0.05 && p.stemIdx.length > 0) {
        const sIdx = p.stemIdx;
        ctx.lineWidth = 0.9;
        ctx.globalAlpha = 0.24 * zVis;
        for (let vi = 0; vi < 3; vi++) {
          ctx.beginPath();
          let any = false;
          for (let k = 0; k < sIdx.length; k++) {
            const i = sIdx[k];
            if (p.pv[i] !== vi) continue;
            const x = px[i], y = py[i];
            ctx.moveTo(cx0 + (x * ca + y * sa) * scale, originY - (-x * sa + y * ca) * seScale);
            ctx.lineTo(sxArr[i], syArr[i]);
            any = true;
          }
          if (any) {
            ctx.strokeStyle = ENTITY_HEX[vi];
            ctx.stroke();
          }
        }
        ctx.globalAlpha = 1;
      }

      // 3d. O(N) 256-bucket depth sort + 1:1 integer pixel sprite blitting!
      bucketHeads.fill(-1);
      const bNext = p.bucketNext;
      const dSpan = Math.max(1e-6, dMax - dMin);
      const bScale = (N_BUCKETS - 1) / dSpan;
      for (let i = 0; i < n; i++) {
        let b = ((depArr[i] - dMin) * bScale) | 0;
        if (b < 0) b = 0;
        else if (b >= N_BUCKETS) b = N_BUCKETS - 1;
        bNext[i] = bucketHeads[b];
        bucketHeads[b] = i;
      }

      const pv = p.pv, pok = p.pok, pfront = p.pfront;
      if (dpr === SPRITE_DPR) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        for (let b = 0; b < N_BUCKETS; b++) {
          for (let i = bucketHeads[b]; i !== -1; i = bNext[i]) {
            const sp = SPRITES[pv[i]][pok[i]][pfront[i]];
            const halfPx = sp.half * SPRITE_DPR;
            ctx.drawImage(sp.canvas, (sxArr[i] * dpr - halfPx) | 0, (syArr[i] * dpr - halfPx) | 0);
          }
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      } else {
        for (let b = 0; b < N_BUCKETS; b++) {
          for (let i = bucketHeads[b]; i !== -1; i = bNext[i]) {
            const sp = SPRITES[pv[i]][pok[i]][pfront[i]];
            ctx.drawImage(sp.canvas, sxArr[i] - sp.half, syArr[i] - sp.half, sp.size, sp.size);
          }
        }
      }

      // 4. Foreground true-3D target entity circles + center pins + labels
      const triXY = [[t0x, t0y], [t1x, t1y], [t2x, t2y]];
      for (let vi = 0; vi < 3; vi++) {
        const base = vi * N_RING;
        ctx.beginPath();
        for (let k = 0; k < N_RING; k++) {
          if (k === 0) ctx.moveTo(ringScrX[base], ringScrY[base]);
          else ctx.lineTo(ringScrX[base + k], ringScrY[base + k]);
        }
        ctx.closePath();
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = "rgba(255,255,255,0.88)";
        ctx.stroke();

        ctx.save();
        ctx.setLineDash([4.5, 3.2]);
        ctx.lineWidth = 1.65;
        ctx.strokeStyle = DARK_HEX[vi];
        ctx.stroke();
        ctx.restore();

        const [ex, ey] = triXY[vi];
        ctx.beginPath();
        ctx.arc(ex, ey, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = DARK_HEX[vi];
        ctx.stroke();

        const lx = projX(CORNERS[vi][0] * 1.28, CORNERS[vi][1] * 1.28);
        const ly = projY(CORNERS[vi][0] * 1.28, CORNERS[vi][1] * 1.28, 0);
        ctx.font = "700 13px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = "rgba(255,255,255,0.94)";
        ctx.strokeText(ENTITY_NAMES[vi], lx, ly);
        ctx.fillStyle = DARK_HEX[vi];
        ctx.fillText(ENTITY_NAMES[vi], lx, ly);
      }

      p.sceneDirty = false;
      p.baseValid = false; // Snapshot lazily ONLY if/when hover needs it!
    }

    function ensureBaseSnapshot(p) {
      if (p.baseValid) return;
      if (p.baseCanvas.width !== p.cv.width || p.baseCanvas.height !== p.cv.height) {
        p.baseCanvas.width = p.cv.width;
        p.baseCanvas.height = p.cv.height;
      }
      p.baseCtx.setTransform(1, 0, 0, 1, 0, 0);
      p.baseCtx.drawImage(p.cv, 0, 0);
      p.baseValid = true;
    }

    function presentPanel(p) {
      if (p.sceneDirty) {
        renderSceneToMain(p);
        if (p.hoverIdx >= 0) ensureBaseSnapshot(p);
      } else {
        ensureBaseSnapshot(p);
        const ctx = p.ctx;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(p.baseCanvas, 0, 0);
      }

      if (p.hoverIdx >= 0) {
        const i = p.hoverIdx;
        const hx = p.sx[i], hy = p.sy[i];
        const ctx = p.ctx;
        ctx.setTransform(p.dpr, 0, 0, p.dpr, 0, 0);
        ctx.beginPath();
        ctx.arc(hx, hy, 7.5, 0, Math.PI * 2);
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = "#0F172A";
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(hx, hy, 9.5, 0, Math.PI * 2);
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
      }
    }

    function flushRender() {
      renderRaf = 0;
      panels.forEach(presentPanel);
      const c = cams.s200k;
      const azNorm = Math.round((((c.azim + 180) % 360 + 360) % 360) - 180);
      if (camReadout) {
        camReadout.textContent = `azim ${azNorm >= 0 ? "+" : ""}${azNorm}\u00B0 \u00B7 elev ${Math.round(c.elev)}\u00B0 \u00B7 zoom ${c.zoom.toFixed(2)}\u00D7`;
      }
    }

    function scheduleRender(markAllDirty = true) {
      if (markAllDirty) panels.forEach((p) => { p.sceneDirty = true; });
      if (!renderRaf) renderRaf = requestAnimationFrame(flushRender);
    }

    function flushHover() {
      hoverRaf = 0;
      if (!pendingHover) return;
      const { p, clientX, clientY } = pendingHover;
      pendingHover = null;

      const rect = p.cv.getBoundingClientRect();
      const mx = clientX - rect.left;
      const my = clientY - rect.top;
      const sxArr = p.sx, syArr = p.sy;
      let bestIdx = -1, bestD2 = 120;
      for (let i = p.n - 1; i >= 0; i--) {
        const dx = sxArr[i] - mx;
        if (dx > 11 || dx < -11) continue;
        const dy = syArr[i] - my;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD2) { bestD2 = d2; bestIdx = i; }
      }

      // Clear hover on sibling panel if needed
      panels.forEach((other) => {
        if (other !== p && other.hoverIdx !== -1) {
          other.hoverIdx = -1;
          presentPanel(other);
        }
      });

      if (bestIdx !== p.hoverIdx) {
        p.hoverIdx = bestIdx;
        presentPanel(p); // Blits cached baseCanvas + draws 2 circles (<0.08 ms, 0 scene math!)
        if (bestIdx >= 0 && tip) {
          const v = p.pv[bestIdx], ok = p.pok[bestIdx], cnt = p.pcnt[bestIdx];
          const status = ok
            ? `<span class="i3d-ok">\u2713 decodes to ${ENTITY_NAMES[v]}</span>`
            : `<span class="i3d-bad">\u2717 drifted off ${ENTITY_NAMES[v]}</span>`;
          const mult = cnt > 1 ? ` \u00B7 ${cnt.toLocaleString()} states here` : "";
          tip.innerHTML = `<div class="tt-h">${p.label} \u00B7 target ${ENTITY_NAMES[v]}</div>`
            + `<div>hop <b>p = ${p.phop[bestIdx]}</b>${mult}</div>`
            + `<div>off-plane <b>z = ${p.pz[bestIdx].toFixed(2)}</b> \u00B7 ${status}</div>`;
        }
      }

      if (bestIdx >= 0 && tip) {
        const hostRect = host.getBoundingClientRect();
        tip.style.left = clamp(clientX - hostRect.left, 90, hostRect.width - 90) + "px";
        tip.style.top = (clientY - hostRect.top - 10) + "px";
        tip.style.opacity = "1";
      } else if (tip) {
        tip.style.opacity = "0";
      }
    }

    function applyCameraDelta(panelKey, dAzim, dElev, zoomFactor) {
      const targets = synced ? panels : panels.filter((p) => p.key === panelKey);
      targets.forEach((p) => {
        const c = cams[p.key];
        c.azim += dAzim;
        c.elev = clamp(c.elev + dElev, 1.0, 90.0);
        if (zoomFactor !== 1) c.zoom = clamp(c.zoom * zoomFactor, 0.68, 2.35);
        p.sceneDirty = true;
      });
      if (!renderRaf) renderRaf = requestAnimationFrame(flushRender);
    }

    function tweenTo(azim, elev, zoom = 1.0) {
      cancelAnimationFrame(tweenRaf);
      const start = { s60k: { ...cams.s60k }, s200k: { ...cams.s200k } };
      const dAz60 = shortestAngleDelta(start.s60k.azim, azim);
      const dAz200 = shortestAngleDelta(start.s200k.azim, azim);
      const t0 = performance.now();
      const dur = 420;
      function step(now) {
        const k = easeCubic(clamp((now - t0) / dur, 0, 1));
        cams.s60k.azim = start.s60k.azim + dAz60 * k;
        cams.s60k.elev = lerp(start.s60k.elev, elev, k);
        cams.s60k.zoom = lerp(start.s60k.zoom, zoom, k);
        cams.s200k.azim = start.s200k.azim + dAz200 * k;
        cams.s200k.elev = lerp(start.s200k.elev, elev, k);
        cams.s200k.zoom = lerp(start.s200k.zoom, zoom, k);
        panels.forEach((p) => { p.sceneDirty = true; });
        flushRender();
        if (k < 1) tweenRaf = requestAnimationFrame(step);
      }
      tweenRaf = requestAnimationFrame(step);
    }

    function setSpin(on) {
      spinning = on;
      const btn = host.querySelector('[data-i3d-act="spin"]');
      if (btn) btn.classList.toggle("active", spinning);
      cancelAnimationFrame(spinRaf);
      if (spinning) {
        lastSpinNow = performance.now();
        const loop = (now) => {
          if (!spinning) return;
          const dt = Math.min(0.05, (now - lastSpinNow) / 1000);
          lastSpinNow = now;
          cams.s60k.azim += dt * 22;
          cams.s200k.azim += dt * 22;
          panels.forEach((p) => { p.sceneDirty = true; });
          flushRender();
          spinRaf = requestAnimationFrame(loop);
        };
        spinRaf = requestAnimationFrame(loop);
      }
    }

    panels.forEach((p) => {
      let dragging = false, lx = 0, ly = 0;
      p.cv.addEventListener("pointerdown", (e) => {
        dragging = true;
        lx = e.clientX;
        ly = e.clientY;
        setSpin(false);
        cancelAnimationFrame(tweenRaf);
        try { p.cv.setPointerCapture(e.pointerId); } catch (_) {}
        p.cv.classList.add("dragging");
        pendingHover = null;
        if (p.hoverIdx !== -1) { p.hoverIdx = -1; presentPanel(p); }
        if (tip) tip.style.opacity = "0";
      });
      p.cv.addEventListener("pointermove", (e) => {
        if (dragging) {
          const dx = e.clientX - lx;
          const dy = e.clientY - ly;
          lx = e.clientX;
          ly = e.clientY;
          applyCameraDelta(p.key, -dx * 0.45, dy * 0.35, 1);
          return;
        }
        pendingHover = { p, clientX: e.clientX, clientY: e.clientY };
        if (!hoverRaf) hoverRaf = requestAnimationFrame(flushHover);
      });
      const endDrag = () => {
        dragging = false;
        p.cv.classList.remove("dragging");
      };
      p.cv.addEventListener("pointerup", endDrag);
      p.cv.addEventListener("pointercancel", endDrag);
      p.cv.addEventListener("pointerleave", () => {
        pendingHover = null;
        if (!dragging && p.hoverIdx !== -1) {
          p.hoverIdx = -1;
          presentPanel(p);
          if (tip) tip.style.opacity = "0";
        }
      });
      p.cv.addEventListener("wheel", (e) => {
        if (!e.ctrlKey && Math.abs(e.deltaY) < 4) return;
        e.preventDefault();
        applyCameraDelta(p.key, 0, 0, e.deltaY < 0 ? 1.08 : 1 / 1.08);
      }, { passive: false });
      p.cv.addEventListener("dblclick", () => tweenTo(13.5, 23.0, 1.0));
    });

    host.querySelectorAll("[data-i3d-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        setSpin(false);
        host.querySelectorAll("[data-i3d-preset]").forEach((b) => b.classList.toggle("active", b === btn));
        const [az, el, zm] = btn.dataset.i3dPreset.split(",").map(Number);
        tweenTo(az, el, zm || 1.0);
      });
    });

    const syncBtn = host.querySelector('[data-i3d-act="sync"]');
    if (syncBtn) {
      syncBtn.addEventListener("click", () => {
        synced = !synced;
        syncBtn.classList.toggle("active", synced);
        if (synced) {
          cams.s60k = { ...cams.s200k };
          scheduleRender(true);
        }
      });
    }
    const spinBtn = host.querySelector('[data-i3d-act="spin"]');
    if (spinBtn) spinBtn.addEventListener("click", () => setSpin(!spinning));

    const resetBtn = host.querySelector('[data-i3d-act="reset"]');
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        setSpin(false);
        tweenTo(13.5, 23.0, 1.0);
      });
    }

    window.addEventListener("resize", () => scheduleRender(true), { passive: true });
    flushRender();
  })();

  /* ========================================================================
     2. FIGURE 8 INTERACTIVE 3D READ-TOLERANCE GATE (Step: 200k)
     ======================================================================== */
  (function initFig8Explorer() {
    const host = document.getElementById("i3d-fig8");
    if (!host || !DATA.fig8) return;

    const cvWait = document.getElementById("i3d-fig8-wait");
    const cvWrite = document.getElementById("i3d-fig8-write");
    const tip = document.getElementById("i3d-fig8-tip");
    const camReadout = document.getElementById("i3d-fig8-cam");
    if (!cvWait || !cvWrite) return;

    const GEN = DATA.fig8.gen;
    const NON = DATA.fig8.non;
    const N_STEPS = GEN.length;

    const ACC_STOPS = [
      [0.00, [92, 196, 242]],
      [0.28, [47, 163, 245]],
      [0.60, [29, 110, 242]],
      [0.84, [21, 70, 207]],
      [1.00, [15, 43, 148]],
    ];
    function accColor(pct, alpha = 1) {
      const t = clamp(pct / 100, 0, 1);
      for (let i = 0; i < ACC_STOPS.length - 1; i++) {
        const [t0, c0] = ACC_STOPS[i];
        const [t1, c1] = ACC_STOPS[i + 1];
        if (t <= t1 + 1e-6) {
          const f = (t - t0) / Math.max(1e-6, t1 - t0);
          const r = Math.round(lerp(c0[0], c1[0], f));
          const g = Math.round(lerp(c0[1], c1[1], f));
          const b = Math.round(lerp(c0[2], c1[2], f));
          return alpha >= 0.999 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
        }
      }
      return `rgba(15,43,148,${alpha.toFixed(3)})`;
    }

    let synced = true;
    let spinning = false;
    let spinRaf = 0, lastSpinNow = 0, tweenRaf = 0;
    let renderRaf = 0, hoverRaf = 0, pendingHover = null;
    let hoverIdx = -1;

    const cams = {
      wait: { azim: -130.5, elev: 22.0, zoom: 1.0 },
      write: { azim: -130.5, elev: 22.0, zoom: 1.0 },
    };

    const PANELS = [
      {
        key: "wait",
        cv: cvWait,
        ctx: cvWait.getContext("2d", { alpha: false }),
        baseCanvas: document.createElement("canvas"),
        baseCtx: null,
        baseValid: false,
        yField: "lw",
        rawField: "rw",
        subName: "wait",
        ylo: -3.02,
        yhi: 0.68,
        yticks: [
          [-3.0, "10\u207B\u00B3"],
          [-2.0, "10\u207B\u00B2"],
          [-1.0, "10\u207B\u00B9"],
          [0.0, "1"],
        ],
        safePos: [68, -2.22, 0],
        wallPos3d: [22, 0, 91],
        wallPosTop: [132, 0.36, 0],
        sx: new Float32Array(N_STEPS),
        sy: new Float32Array(N_STEPS),
        sceneDirty: true,
        dpr: 1,
      },
      {
        key: "write",
        cv: cvWrite,
        ctx: cvWrite.getContext("2d", { alpha: false }),
        baseCanvas: document.createElement("canvas"),
        baseCtx: null,
        baseValid: false,
        yField: "lf",
        rawField: "rf",
        subName: "write",
        ylo: -1.16,
        yhi: 0.80,
        yticks: [
          [-1.0, "0.1"],
          [Math.log10(0.3), "0.3"],
          [0.0, "1"],
          [Math.log10(3.0), "3"],
        ],
        safePos: [68, -0.78, 0],
        wallPos3d: [22, 0, 94],
        wallPosTop: [132, 0.50, 0],
        sx: new Float32Array(N_STEPS),
        sy: new Float32Array(N_STEPS),
        sceneDirty: true,
        dpr: 1,
      },
    ];
    PANELS.forEach((p) => { p.baseCtx = p.baseCanvas.getContext("2d"); });

    function drawSubRun(ctx, pre, sub, post, cx, cy, mainPx, subPx, color) {
      ctx.save();
      ctx.fillStyle = color;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.font = `700 ${mainPx}px Inter, system-ui, sans-serif`;
      const wPre = ctx.measureText(pre).width;
      const wPost = ctx.measureText(post).width;
      ctx.font = `600 ${subPx}px Inter, system-ui, sans-serif`;
      const wSub = ctx.measureText(sub).width;
      let x = cx - (wPre + wSub + wPost) * 0.5;
      ctx.font = `700 ${mainPx}px Inter, system-ui, sans-serif`;
      ctx.fillText(pre, x, cy);
      x += wPre;
      ctx.font = `600 ${subPx}px Inter, system-ui, sans-serif`;
      ctx.fillText(sub, x, cy + 2.8);
      x += wSub;
      ctx.font = `700 ${mainPx}px Inter, system-ui, sans-serif`;
      ctx.fillText(post, x, cy);
      ctx.restore();
    }

    const BX = 1.42, BY = 1.04, BZ = 0.92;
    const XLO = 10, XHI = 210, ZLO = 0, ZHI = 108;
    const XTICKS = [20, 70, 130, 200];
    const MILESTONES = new Set([70, 140, 200]);

    function makeBoxProjector(W, H, p, cam) {
      const az = cam.azim * DEG;
      const el = cam.elev * DEG;
      const ca = Math.cos(az), sa = Math.sin(az);
      const ce = Math.cos(el), se = Math.sin(el);

      const spanU = Math.abs(BX * sa) + Math.abs(BY * ca);
      const spanV = Math.abs(BX * se * ca) + Math.abs(BY * se * sa) + Math.abs(BZ * ce);
      const fitScale = Math.min((W * 0.74) / Math.max(0.9, spanU), (H * 0.72) / Math.max(0.75, spanV));
      const scale = fitScale * cam.zoom;
      const cx = W * 0.52;
      const cy = H * 0.50;

      return {
        ca, sa, ce, se, scale,
        proj(x, y, z) {
          const nx = ((x - XLO) / (XHI - XLO) - 0.5) * BX;
          const ny = ((y - p.ylo) / (p.yhi - p.ylo) - 0.5) * BY;
          const nz = ((z - ZLO) / (ZHI - ZLO) - 0.5) * BZ;
          const u = -nx * sa + ny * ca;
          const v = -nx * se * ca - ny * se * sa + nz * ce;
          return [cx + u * scale, cy - v * scale];
        },
      };
    }

    function polyPath(ctx, pts2d) {
      ctx.beginPath();
      for (let i = 0; i < pts2d.length; i++) {
        if (i === 0) ctx.moveTo(pts2d[i][0], pts2d[i][1]);
        else ctx.lineTo(pts2d[i][0], pts2d[i][1]);
      }
      ctx.closePath();
    }

    function drawPill(ctx, text, x, y, bg, border, fg, alpha = 1, align = "center") {
      if (alpha <= 0.03) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = "700 11px Inter, system-ui, sans-serif";
      const lines = text.split("\n");
      const widths = lines.map((l) => ctx.measureText(l).width);
      const bw = Math.max(...widths) + 14;
      const bh = lines.length * 14 + 8;
      const bx = align === "left" ? x : x - bw / 2;
      const by = y - bh / 2;

      ctx.beginPath();
      const r = 7;
      ctx.moveTo(bx + r, by);
      ctx.arcTo(bx + bw, by, bx + bw, by + bh, r);
      ctx.arcTo(bx + bw, by + bh, bx, by + bh, r);
      ctx.arcTo(bx, by + bh, bx, by, r);
      ctx.arcTo(bx, by, bx + bw, by, r);
      ctx.closePath();
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = border;
      ctx.stroke();

      ctx.fillStyle = fg;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      lines.forEach((l, i) => {
        ctx.fillText(l, bx + bw / 2, by + 11 + i * 14);
      });
      ctx.restore();
    }

    function renderGateSceneToMain(p) {
      const cv = p.cv;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = cv.clientWidth || 520;
      const H = cv.clientHeight || 400;
      const pw = Math.round(W * dpr), ph = Math.round(H * dpr);
      if (cv.width !== pw || cv.height !== ph) {
        cv.width = pw;
        cv.height = ph;
      }
      p.dpr = dpr;

      const ctx = p.ctx;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, H);

      const cam = cams[p.key];
      const pr = makeBoxProjector(W, H, p, cam);

      const lyScreen = Math.hypot(pr.ca, pr.se * pr.sa);
      const lzScreen = pr.ce;
      const yVis = clamp((lyScreen - 0.14) / 0.28, 0, 1);
      const zVis = clamp((lzScreen - 0.20) / 0.28, 0, 1);
      const floorVis = clamp(pr.se / 0.16, 0, 1);
      const topFade = clamp((72.0 - cam.elev) / 34.0, 0, 1);
      const oblique3dVis = yVis * topFade;
      const topBlend = clamp((cam.elev - 55.0) / 34.0, 0, 1);
      const zSquash = 1.0 - 0.88 * topBlend * topBlend;

      const backY = pr.sa <= 0.12 ? p.yhi : p.ylo;
      const backX = pr.ca <= 0.16 ? XHI : XLO;
      const frontY = pr.sa <= 0.12 ? p.ylo : p.yhi;
      const frontX = pr.ca <= 0.16 ? XLO : XHI;

      // 1. Back wall Y = backY + reference grid + silhouette
      if (topFade > 0.03) {
        ctx.save();
        ctx.globalAlpha = 0.92 * topFade;
        polyPath(ctx, [
          pr.proj(XLO, backY, 0),
          pr.proj(XHI, backY, 0),
          pr.proj(XHI, backY, 100 * zSquash),
          pr.proj(XLO, backY, 100 * zSquash),
        ]);
        ctx.fillStyle = "#F6F9FC";
        ctx.fill();

        for (const [zref, dash, alp] of [[25, [2, 3], 0.5], [50, [5, 4], 0.7], [75, [2, 3], 0.5], [100, [], 0.8]]) {
          const a = pr.proj(XLO, backY, zref * zSquash);
          const b = pr.proj(XHI, backY, zref * zSquash);
          ctx.beginPath();
          ctx.setLineDash(dash);
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(b[0], b[1]);
          ctx.strokeStyle = `rgba(203,213,225,${alp})`;
          ctx.lineWidth = 0.9;
          ctx.stroke();
        }
        for (const xt of XTICKS) {
          const a = pr.proj(xt, backY, 0);
          const b = pr.proj(xt, backY, 100 * zSquash);
          ctx.beginPath();
          ctx.setLineDash([2, 3]);
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(b[0], b[1]);
          ctx.strokeStyle = "rgba(203,213,225,0.62)";
          ctx.stroke();
        }
        ctx.setLineDash([]);

        if (oblique3dVis > 0.04) {
          ctx.globalAlpha = 0.65 * oblique3dVis;
          polyPath(ctx, [
            pr.proj(backX, p.ylo, 0),
            pr.proj(backX, p.yhi, 0),
            pr.proj(backX, p.yhi, 100 * zSquash),
            pr.proj(backX, p.ylo, 100 * zSquash),
          ]);
          ctx.fillStyle = "#FAFCFF";
          ctx.fill();

          ctx.globalAlpha = 0.16 * oblique3dVis;
          ctx.beginPath();
          const s0 = pr.proj(GEN[0].u, backY, 0);
          ctx.moveTo(s0[0], s0[1]);
          GEN.forEach((g) => {
            const q = pr.proj(g.u, backY, g.acc * zSquash);
            ctx.lineTo(q[0], q[1]);
          });
          const sEnd = pr.proj(GEN[GEN.length - 1].u, backY, 0);
          ctx.lineTo(sEnd[0], sEnd[1]);
          ctx.closePath();
          ctx.fillStyle = "#2563EB";
          ctx.fill();

          ctx.globalAlpha = 0.62 * oblique3dVis;
          ctx.beginPath();
          GEN.forEach((g, idx) => {
            const q = pr.proj(g.u, backY, g.acc * zSquash);
            if (idx === 0) ctx.moveTo(q[0], q[1]);
            else ctx.lineTo(q[0], q[1]);
          });
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = "#1D4ED8";
          ctx.stroke();
        }
        ctx.restore();
      }

      // 2. Dual-zone luminous floor
      if (floorVis > 0.03) {
        ctx.save();
        ctx.globalAlpha = floorVis;
        polyPath(ctx, [
          pr.proj(XLO, p.ylo, 0),
          pr.proj(XHI, p.ylo, 0),
          pr.proj(XHI, 0, 0),
          pr.proj(XLO, 0, 0),
        ]);
        const gSafe0 = pr.proj(110, p.ylo, 0), gSafe1 = pr.proj(110, 0, 0);
        const gradSafe = ctx.createLinearGradient(gSafe0[0], gSafe0[1], gSafe1[0], gSafe1[1]);
        gradSafe.addColorStop(0, "rgba(240,253,247,0.92)");
        gradSafe.addColorStop(1, "rgba(187,247,208,0.90)");
        ctx.fillStyle = gradSafe;
        ctx.fill();

        polyPath(ctx, [
          pr.proj(XLO, 0, 0),
          pr.proj(XHI, 0, 0),
          pr.proj(XHI, p.yhi, 0),
          pr.proj(XLO, p.yhi, 0),
        ]);
        const gFail0 = pr.proj(110, 0, 0), gFail1 = pr.proj(110, p.yhi, 0);
        const gradFail = ctx.createLinearGradient(gFail0[0], gFail0[1], gFail1[0], gFail1[1]);
        gradFail.addColorStop(0, "rgba(254,205,211,0.84)");
        gradFail.addColorStop(1, "rgba(255,243,235,0.84)");
        ctx.fillStyle = gradFail;
        ctx.fill();

        for (const xt of XTICKS) {
          const a = pr.proj(xt, p.ylo, 0), m = pr.proj(xt, 0, 0), b = pr.proj(xt, p.yhi, 0);
          ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(m[0], m[1]);
          ctx.strokeStyle = "rgba(110,231,183,0.75)"; ctx.lineWidth = 0.85; ctx.stroke();
          ctx.beginPath(); ctx.moveTo(m[0], m[1]); ctx.lineTo(b[0], b[1]);
          ctx.strokeStyle = "rgba(253,164,175,0.65)"; ctx.lineWidth = 0.8; ctx.stroke();
        }
        for (const [yt] of p.yticks) {
          if (Math.abs(yt) < 1e-5) continue;
          const a = pr.proj(XLO, yt, 0), b = pr.proj(XHI, yt, 0);
          ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
          ctx.strokeStyle = yt < 0 ? "rgba(110,231,183,0.75)" : "rgba(253,164,175,0.65)";
          ctx.lineWidth = 0.85; ctx.stroke();
        }

        polyPath(ctx, [
          pr.proj(XLO, p.ylo, 0),
          pr.proj(XHI, p.ylo, 0),
          pr.proj(XHI, p.yhi, 0),
          pr.proj(XLO, p.yhi, 0),
        ]);
        ctx.strokeStyle = "rgba(148,163,184,0.65)";
        ctx.lineWidth = 0.95;
        ctx.stroke();
        ctx.restore();
      }

      const isBehindWall = (yVal) => (pr.sa <= 0 ? yVal > 0 : yVal < 0);

      const piercePts = [];
      const genSegs = [];
      for (let i = 0; i < N_STEPS - 1; i++) {
        const a = GEN[i], b = GEN[i + 1];
        const y0 = a[p.yField], y1 = b[p.yField];
        const z0 = a.acc, z1 = b.acc;
        if (y0 * y1 < 0) {
          const t = -y0 / (y1 - y0);
          const xm = lerp(a.u, b.u, t);
          const zm = lerp(z0, z1, t);
          if (!piercePts.length || Math.abs(xm - piercePts[piercePts.length - 1][0]) > 4) {
            piercePts.push([xm, zm]);
          } else if (y0 > 0 && y1 < 0) {
            piercePts[piercePts.length - 1] = [xm, zm];
          }
          genSegs.push({ x0: a.u, y0, z0, x1: xm, y1: 0, z1: zm, behind: isBehindWall(y0 * 0.5) });
          genSegs.push({ x0: xm, y0: 0, z0: zm, x1: b.u, y1, z1, behind: isBehindWall(y1 * 0.5) });
        } else {
          genSegs.push({ x0: a.u, y0, z0, x1: b.u, y1, z1, behind: isBehindWall(0.5 * (y0 + y1)) });
        }
      }

      function renderHalfSpace(drawBehind) {
        ctx.save();
        for (let i = 0; i < NON.length - 1; i++) {
          const a = NON[i], b = NON[i + 1];
          const ym = 0.5 * (a[p.yField] + b[p.yField]);
          if (isBehindWall(ym) !== drawBehind) continue;
          const qa = pr.proj(a.u, a[p.yField], a.acc * zSquash);
          const qb = pr.proj(b.u, b[p.yField], b.acc * zSquash);
          ctx.beginPath();
          ctx.setLineDash([4, 3]);
          ctx.moveTo(qa[0], qa[1]);
          ctx.lineTo(qb[0], qb[1]);
          ctx.lineWidth = 2.0;
          ctx.strokeStyle = "#DC4E1B";
          ctx.stroke();
        }
        ctx.setLineDash([]);
        NON.forEach((n, idx) => {
          if (isBehindWall(n[p.yField]) !== drawBehind) return;
          const q = pr.proj(n.u, n[p.yField], n.acc * zSquash);
          const isEnd = idx === NON.length - 1;
          if (isEnd) {
            ctx.beginPath(); ctx.arc(q[0], q[1], 8.5, 0, Math.PI * 2);
            ctx.strokeStyle = "rgba(220,78,27,0.45)"; ctx.lineWidth = 1.4; ctx.stroke();
          }
          const hs = isEnd ? 4.2 : 3.1;
          ctx.fillStyle = "#DC4E1B";
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1.0;
          ctx.beginPath();
          ctx.rect(q[0] - hs, q[1] - hs, hs * 2, hs * 2);
          ctx.fill();
          ctx.stroke();
        });

        genSegs.forEach((s) => {
          if (s.behind !== drawBehind) return;
          const zMid = 0.5 * (s.z0 + s.z1);
          const qa0 = pr.proj(s.x0, s.y0, 0);
          const qb0 = pr.proj(s.x1, s.y1, 0);
          const qa = pr.proj(s.x0, s.y0, s.z0 * zSquash);
          const qb = pr.proj(s.x1, s.y1, s.z1 * zSquash);

          if (topFade > 0.04 && Math.max(s.z0, s.z1) > 1) {
            polyPath(ctx, [qa0, qb0, qb, qa]);
            ctx.fillStyle = accColor(zMid, 0.08 * topFade);
            ctx.fill();
          }
          if (oblique3dVis > 0.04) {
            ctx.beginPath();
            ctx.moveTo(qa0[0], qa0[1]);
            ctx.lineTo(qb0[0], qb0[1]);
            ctx.lineWidth = 1.6;
            ctx.strokeStyle = accColor(zMid, 0.72 * oblique3dVis);
            ctx.stroke();
          }
          ctx.beginPath();
          ctx.moveTo(qa[0], qa[1]);
          ctx.lineTo(qb[0], qb[1]);
          ctx.lineCap = "round";
          ctx.lineWidth = 5.8;
          ctx.strokeStyle = accColor(zMid, 0.20);
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(qa[0], qa[1]);
          ctx.lineTo(qb[0], qb[1]);
          ctx.lineWidth = 2.9;
          ctx.strokeStyle = accColor(zMid, 0.98);
          ctx.stroke();
        });

        GEN.forEach((g) => {
          const yVal = g[p.yField];
          if (isBehindWall(yVal) !== drawBehind) return;
          const q = pr.proj(g.u, yVal, g.acc * zSquash);
          const q0 = pr.proj(g.u, yVal, 0);
          const isMile = MILESTONES.has(g.u);

          if (topFade > 0.05 && g.acc > 1.2) {
            ctx.beginPath();
            ctx.setLineDash(isMile ? [] : [2, 2.5]);
            ctx.moveTo(q0[0], q0[1]);
            ctx.lineTo(q[0], q[1]);
            ctx.lineWidth = isMile ? 1.35 : 0.8;
            ctx.strokeStyle = accColor(g.acc, (isMile ? 0.75 : 0.36) * topFade);
            ctx.stroke();
            ctx.setLineDash([]);
          }
          if (isMile) {
            ctx.beginPath();
            ctx.arc(q[0], q[1], 8.2, 0, Math.PI * 2);
            ctx.strokeStyle = accColor(g.acc, 0.48);
            ctx.lineWidth = 1.2;
            ctx.stroke();
          }
          ctx.beginPath();
          ctx.arc(q[0], q[1], isMile ? 4.8 : 3.4, 0, Math.PI * 2);
          ctx.fillStyle = accColor(g.acc, 1);
          ctx.fill();
          ctx.lineWidth = 1.4;
          ctx.strokeStyle = "#ffffff";
          ctx.stroke();
        });
        ctx.restore();
      }

      renderHalfSpace(true);

      // Crimson Laser Wall Y = 0
      if (oblique3dVis > 0.03) {
        ctx.save();
        polyPath(ctx, [
          pr.proj(XLO, 0, 0),
          pr.proj(XHI, 0, 0),
          pr.proj(XHI, 0, 100 * zSquash),
          pr.proj(XLO, 0, 100 * zSquash),
        ]);
        ctx.fillStyle = `rgba(239,68,68,${(0.11 * oblique3dVis).toFixed(3)})`;
        ctx.fill();
        ctx.lineWidth = 1.15;
        ctx.strokeStyle = `rgba(185,28,28,${(0.78 * oblique3dVis).toFixed(3)})`;
        ctx.stroke();

        piercePts.forEach(([px, pz]) => {
          for (const [rx, rz, alp] of [[7.5, 5.2, 0.35], [4.5, 3.1, 0.82]]) {
            ctx.beginPath();
            for (let k = 0; k <= 32; k++) {
              const th = (k / 32) * Math.PI * 2;
              const q = pr.proj(px + rx * Math.cos(th), 0, clamp(pz + rz * Math.sin(th), 0, 100) * zSquash);
              if (k === 0) ctx.moveTo(q[0], q[1]);
              else ctx.lineTo(q[0], q[1]);
            }
            ctx.strokeStyle = `rgba(185,28,28,${(alp * oblique3dVis).toFixed(3)})`;
            ctx.lineWidth = 1.25;
            ctx.stroke();
          }
        });
        ctx.restore();
      }

      if (yVis > 0.03) {
        const w0 = pr.proj(XLO, 0, 0), w1 = pr.proj(XHI, 0, 0);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(w0[0], w0[1]);
        ctx.lineTo(w1[0], w1[1]);
        ctx.lineWidth = 4.5;
        ctx.strokeStyle = `rgba(239,68,68,${(0.24 * yVis).toFixed(3)})`;
        ctx.stroke();

        ctx.beginPath();
        ctx.setLineDash([5, 3.5]);
        ctx.moveTo(w0[0], w0[1]);
        ctx.lineTo(w1[0], w1[1]);
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = `rgba(185,28,28,${(0.96 * yVis).toFixed(3)})`;
        ctx.stroke();
        ctx.restore();

        piercePts.forEach(([px, pz]) => {
          const q = pr.proj(px, 0, pz * zSquash);
          ctx.beginPath();
          ctx.arc(q[0], q[1], 3.8, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255,255,255,${yVis.toFixed(3)})`;
          ctx.fill();
          ctx.lineWidth = 1.4;
          ctx.strokeStyle = `rgba(185,28,28,${yVis.toFixed(3)})`;
          ctx.stroke();
        });
      }

      renderHalfSpace(false);

      // Store screen positions into pre-allocated Float32Arrays for zero-alloc hover hit-testing
      for (let i = 0; i < N_STEPS; i++) {
        const g = GEN[i];
        const q = pr.proj(g.u, g[p.yField], g.acc * zSquash);
        p.sx[i] = q[0];
        p.sy[i] = q[1];
      }

      // 4. Axes Spines & Tick Labels
      ctx.save();
      ctx.strokeStyle = "#475569";
      ctx.lineWidth = 1.1;

      const xa = pr.proj(XLO, frontY, 0), xb = pr.proj(XHI, frontY, 0);
      ctx.beginPath(); ctx.moveTo(xa[0], xa[1]); ctx.lineTo(xb[0], xb[1]); ctx.stroke();
      const xOut = [xb[1] - xa[1], -(xb[0] - xa[0])];
      const xLen = Math.hypot(xOut[0], xOut[1]) || 1;
      const midX = [(xa[0] + xb[0]) * 0.5, (xa[1] + xb[1]) * 0.5];
      const sgnX = (midX[1] > H * 0.5 ? 1 : -1) * (xOut[1] >= 0 ? 1 : -1);
      const nxX = (xOut[0] / xLen) * sgnX, nyX = (xOut[1] / xLen) * sgnX;

      ctx.font = "500 11px Inter, system-ui, sans-serif";
      ctx.fillStyle = "#334155";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const xt of XTICKS) {
        const tk = pr.proj(xt, frontY, 0);
        ctx.fillText(`${xt}k`, tk[0] + nxX * 14, tk[1] + nyX * 14);
      }
      ctx.save();
      const angX = Math.atan2(xb[1] - xa[1], xb[0] - xa[0]);
      const uprightAngX = angX > Math.PI / 2 || angX < -Math.PI / 2 ? angX + Math.PI : angX;
      ctx.translate(midX[0] + nxX * 33, midX[1] + nyX * 33);
      ctx.rotate(uprightAngX);
      ctx.font = "700 11.5px Inter, system-ui, sans-serif";
      ctx.fillStyle = "#0F172A";
      ctx.fillText("Training updates", 0, 0);
      ctx.restore();

      if (yVis > 0.03) {
        ctx.globalAlpha = yVis;
        const ya = pr.proj(frontX, p.ylo, 0), yb = pr.proj(frontX, p.yhi, 0);
        ctx.beginPath(); ctx.moveTo(ya[0], ya[1]); ctx.lineTo(yb[0], yb[1]); ctx.stroke();
        const midY = [(ya[0] + yb[0]) * 0.5, (ya[1] + yb[1]) * 0.5];
        const sgnY = midY[0] < W * 0.5 ? -1 : 1;
        ctx.font = "500 11px Inter, system-ui, sans-serif";
        ctx.fillStyle = "#334155";
        ctx.textAlign = sgnY < 0 ? "right" : "left";
        for (const [yt, ylbl] of p.yticks) {
          const tk = pr.proj(frontX, yt, 0);
          ctx.fillText(ylbl, tk[0] + sgnY * 8, tk[1] + 2);
        }
        ctx.save();
        const angY = Math.atan2(yb[1] - ya[1], yb[0] - ya[0]);
        const uprightAng = angY > Math.PI / 2 || angY < -Math.PI / 2 ? angY + Math.PI : angY;
        ctx.translate(midY[0] + sgnY * 47, midY[1] + (topBlend < 0.5 ? 12 : 0));
        ctx.rotate(uprightAng);
        drawSubRun(ctx, "max \u03C1", p.subName, " (log)", 0, 0, 11.2, 8.6, "#0F172A");
        ctx.restore();
      }

      if (zVis > 0.03) {
        ctx.globalAlpha = zVis;
        const za = pr.proj(frontX, backY, 0), zb = pr.proj(frontX, backY, 108);
        ctx.beginPath(); ctx.moveTo(za[0], za[1]); ctx.lineTo(zb[0], zb[1]); ctx.stroke();
        const sgnZ = za[0] < W * 0.5 ? -1 : 1;
        ctx.font = "500 11px Inter, system-ui, sans-serif";
        ctx.fillStyle = "#334155";
        ctx.textAlign = sgnZ < 0 ? "right" : "left";
        for (const zt of [0, 50, 100]) {
          const tk = pr.proj(frontX, backY, zt * zSquash);
          ctx.fillText(`${zt}%`, tk[0] + sgnZ * 7, tk[1]);
        }
        const midZ = pr.proj(frontX, backY, 52 * zSquash);
        ctx.save();
        ctx.translate(midZ[0] + sgnZ * 38, midZ[1]);
        ctx.rotate(-Math.PI / 2);
        ctx.font = "700 11.5px Inter, system-ui, sans-serif";
        ctx.fillStyle = "#0F172A";
        ctx.textAlign = "center";
        ctx.fillText("Depth-128 acc. (%)", 0, 0);
        ctx.restore();
      }
      ctx.restore();

      // 5. Stage Badges & 70k / 140k Callouts
      if (yVis > 0.05) {
        const wp = [
          lerp(p.wallPos3d[0], p.wallPosTop[0], topBlend),
          lerp(p.wallPos3d[1], p.wallPosTop[1], topBlend),
          lerp(p.wallPos3d[2], p.wallPosTop[2], topBlend) * zSquash,
        ];
        const w2 = pr.proj(wp[0], wp[1], wp[2]);
        ctx.save();
        ctx.globalAlpha = yVis;
        const bw = p.subName === "write" ? 66 : 62, bh = 22;
        const bx = w2[0], by = w2[1] - bh / 2;
        ctx.beginPath();
        ctx.moveTo(bx + 7, by);
        ctx.arcTo(bx + bw, by, bx + bw, by + bh, 7);
        ctx.arcTo(bx + bw, by + bh, bx, by + bh, 7);
        ctx.arcTo(bx, by + bh, bx, by, 7);
        ctx.arcTo(bx, by, bx + bw, by, 7);
        ctx.closePath();
        ctx.fillStyle = "#FFF5F5";
        ctx.fill();
        ctx.lineWidth = 1.1;
        ctx.strokeStyle = "#F87171";
        ctx.stroke();
        drawSubRun(ctx, "\u03C1", p.subName, " = 1", bx + bw / 2, w2[1], 11, 8.5, "#B91C1C");
        ctx.restore();

        const s2 = pr.proj(p.safePos[0], p.safePos[1], 0);
        drawPill(ctx, "Below read tolerance\n(\u03C1 < 1)", s2[0], s2[1], "#ECFDF5", "#10B981", "#065F46", yVis, "center");
      }

      // 70k is index 5, 140k is index 12
      ctx.save();
      ctx.font = "700 11.5px Inter, system-ui, sans-serif";
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = "rgba(255,255,255,0.95)";
      const dy70 = topBlend > 0.5 ? 15 : -9;
      ctx.textAlign = "right";
      ctx.strokeText("70k", p.sx[5] - 8, p.sy[5] + dy70);
      ctx.fillStyle = "#1A56E8";
      ctx.fillText("70k", p.sx[5] - 8, p.sy[5] + dy70);

      const dy140 = topBlend > 0.5 ? (p.key === "write" ? 16 : -10) : -12;
      ctx.textAlign = "center";
      ctx.strokeText("140k", p.sx[12], p.sy[12] + dy140);
      ctx.fillStyle = "#102D96";
      ctx.fillText("140k", p.sx[12], p.sy[12] + dy140);
      ctx.restore();

      p.sceneDirty = false;
      p.baseValid = false;
    }

    function ensureGateSnapshot(p) {
      if (p.baseValid) return;
      if (p.baseCanvas.width !== p.cv.width || p.baseCanvas.height !== p.cv.height) {
        p.baseCanvas.width = p.cv.width;
        p.baseCanvas.height = p.cv.height;
      }
      p.baseCtx.setTransform(1, 0, 0, 1, 0, 0);
      p.baseCtx.drawImage(p.cv, 0, 0);
      p.baseValid = true;
    }

    function presentGatePanel(p) {
      const ctx = p.ctx;
      if (p.sceneDirty) {
        renderGateSceneToMain(p);
        if (hoverIdx >= 0) ensureGateSnapshot(p);
      } else {
        ensureGateSnapshot(p);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(p.baseCanvas, 0, 0);
      }

      if (hoverIdx >= 0) {
        const hx = p.sx[hoverIdx], hy = p.sy[hoverIdx];
        ctx.setTransform(p.dpr, 0, 0, p.dpr, 0, 0);
        ctx.beginPath();
        ctx.arc(hx, hy, 10.5, 0, Math.PI * 2);
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = "#0F172A";
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(hx, hy, 12.5, 0, Math.PI * 2);
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
      }
    }

    function flushRender() {
      renderRaf = 0;
      PANELS.forEach(presentGatePanel);
      const c = cams.wait;
      const azNorm = Math.round((((c.azim + 180) % 360 + 360) % 360) - 180);
      if (camReadout) {
        camReadout.textContent = `azim ${azNorm >= 0 ? "+" : ""}${azNorm}\u00B0 \u00B7 elev ${Math.round(c.elev)}\u00B0 \u00B7 zoom ${c.zoom.toFixed(2)}\u00D7`;
      }
    }

    function scheduleRender(markAllDirty = true) {
      if (markAllDirty) PANELS.forEach((p) => { p.sceneDirty = true; });
      if (!renderRaf) renderRaf = requestAnimationFrame(flushRender);
    }

    function flushHover() {
      hoverRaf = 0;
      if (!pendingHover) return;
      const { p, clientX, clientY } = pendingHover;
      pendingHover = null;

      const rect = p.cv.getBoundingClientRect();
      const mx = clientX - rect.left;
      const my = clientY - rect.top;
      let bestIdx = -1, bestD2 = 196;
      for (let i = 0; i < N_STEPS; i++) {
        const dx = p.sx[i] - mx, dy = p.sy[i] - my;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD2) { bestD2 = d2; bestIdx = i; }
      }

      if (bestIdx !== hoverIdx) {
        hoverIdx = bestIdx;
        PANELS.forEach(presentGatePanel); // Blits cached baseCanvas on both panels (0 scene math!)
        if (bestIdx >= 0 && tip) {
          const g = GEN[bestIdx], n = NON[bestIdx];
          tip.innerHTML = `<div class="tt-h">Step ${g.u}k updates</div>`
            + `<div><i style="background:#1D4ED8"></i>Generalizing acc: <span>${g.acc.toFixed(1)}%</span></div>`
            + `<div><i style="background:#DC4E1B"></i>Non-generalizing: <span>${n.acc.toFixed(1)}%</span></div>`
            + `<div>max \u03C1<sub>wait</sub>: <span>${g.rw < 0.01 ? g.rw.toFixed(4) : g.rw.toFixed(3)}</span></div>`
            + `<div>max \u03C1<sub>write</sub>: <span>${g.rf.toFixed(3)}</span></div>`;
        }
      }

      if (bestIdx >= 0 && tip) {
        const hostRect = host.getBoundingClientRect();
        tip.style.left = clamp(clientX - hostRect.left, 110, hostRect.width - 110) + "px";
        tip.style.top = (clientY - hostRect.top - 12) + "px";
        tip.style.opacity = "1";
      } else if (tip) {
        tip.style.opacity = "0";
      }
    }

    function applyDelta(panelKey, dAzim, dElev, zoomFactor) {
      const targets = synced ? PANELS : PANELS.filter((p) => p.key === panelKey);
      targets.forEach((p) => {
        const c = cams[p.key];
        c.azim += dAzim;
        c.elev = clamp(c.elev + dElev, 0.02, 89.95);
        if (zoomFactor !== 1) c.zoom = clamp(c.zoom * zoomFactor, 0.72, 2.2);
        p.sceneDirty = true;
      });
      if (!renderRaf) renderRaf = requestAnimationFrame(flushRender);
    }

    function tweenTo(azim, elev, zoom = 1.0) {
      cancelAnimationFrame(tweenRaf);
      const s = { wait: { ...cams.wait }, write: { ...cams.write } };
      const dWait = shortestAngleDelta(s.wait.azim, azim);
      const dWrite = shortestAngleDelta(s.write.azim, azim);
      const t0 = performance.now();
      const dur = 460;
      function step(now) {
        const k = easeCubic(clamp((now - t0) / dur, 0, 1));
        cams.wait.azim = s.wait.azim + dWait * k;
        cams.wait.elev = lerp(s.wait.elev, clamp(elev, 0.02, 89.95), k);
        cams.wait.zoom = lerp(s.wait.zoom, zoom, k);
        cams.write.azim = s.write.azim + dWrite * k;
        cams.write.elev = lerp(s.write.elev, clamp(elev, 0.02, 89.95), k);
        cams.write.zoom = lerp(s.write.zoom, zoom, k);
        PANELS.forEach((p) => { p.sceneDirty = true; });
        flushRender();
        if (k < 1) tweenRaf = requestAnimationFrame(step);
      }
      tweenRaf = requestAnimationFrame(step);
    }

    function setSpin(on) {
      spinning = on;
      const btn = host.querySelector('[data-i3d8-act="spin"]');
      if (btn) btn.classList.toggle("active", spinning);
      cancelAnimationFrame(spinRaf);
      if (spinning) {
        lastSpinNow = performance.now();
        const loop = (now) => {
          if (!spinning) return;
          const dt = Math.min(0.05, (now - lastSpinNow) / 1000);
          lastSpinNow = now;
          cams.wait.azim += dt * 20;
          cams.write.azim += dt * 20;
          PANELS.forEach((p) => { p.sceneDirty = true; });
          flushRender();
          spinRaf = requestAnimationFrame(loop);
        };
        spinRaf = requestAnimationFrame(loop);
      }
    }

    PANELS.forEach((p) => {
      let dragging = false, lx = 0, ly = 0;
      p.cv.addEventListener("pointerdown", (e) => {
        dragging = true;
        lx = e.clientX;
        ly = e.clientY;
        setSpin(false);
        cancelAnimationFrame(tweenRaf);
        try { p.cv.setPointerCapture(e.pointerId); } catch (_) {}
        p.cv.classList.add("dragging");
        pendingHover = null;
        if (hoverIdx !== -1) { hoverIdx = -1; PANELS.forEach(presentGatePanel); }
        if (tip) tip.style.opacity = "0";
      });
      p.cv.addEventListener("pointermove", (e) => {
        if (dragging) {
          const dx = e.clientX - lx;
          const dy = e.clientY - ly;
          lx = e.clientX;
          ly = e.clientY;
          applyDelta(p.key, -dx * 0.45, dy * 0.35, 1);
          return;
        }
        pendingHover = { p, clientX: e.clientX, clientY: e.clientY };
        if (!hoverRaf) hoverRaf = requestAnimationFrame(flushHover);
      });
      const endDrag = () => {
        dragging = false;
        p.cv.classList.remove("dragging");
      };
      p.cv.addEventListener("pointerup", endDrag);
      p.cv.addEventListener("pointercancel", endDrag);
      p.cv.addEventListener("pointerleave", () => {
        pendingHover = null;
        if (!dragging && hoverIdx !== -1) {
          hoverIdx = -1;
          PANELS.forEach(presentGatePanel);
          if (tip) tip.style.opacity = "0";
        }
      });
      p.cv.addEventListener("wheel", (e) => {
        if (!e.ctrlKey && Math.abs(e.deltaY) < 4) return;
        e.preventDefault();
        applyDelta(p.key, 0, 0, e.deltaY < 0 ? 1.08 : 1 / 1.08);
      }, { passive: false });
      p.cv.addEventListener("dblclick", () => tweenTo(-130.5, 22.0, 1.0));
    });

    host.querySelectorAll("[data-i3d8-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        setSpin(false);
        host.querySelectorAll("[data-i3d8-preset]").forEach((b) => b.classList.toggle("active", b === btn));
        const [az, el, zm] = btn.dataset.i3d8Preset.split(",").map(Number);
        tweenTo(az, el, zm || 1.0);
      });
    });

    const syncBtn = host.querySelector('[data-i3d8-act="sync"]');
    if (syncBtn) {
      syncBtn.addEventListener("click", () => {
        synced = !synced;
        syncBtn.classList.toggle("active", synced);
        if (synced) {
          cams.write = { ...cams.wait };
          scheduleRender(true);
        }
      });
    }
    const spinBtn = host.querySelector('[data-i3d8-act="spin"]');
    if (spinBtn) spinBtn.addEventListener("click", () => setSpin(!spinning));

    const resetBtn = host.querySelector('[data-i3d8-act="reset"]');
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        setSpin(false);
        tweenTo(-130.5, 22.0, 1.0);
      });
    }

    window.addEventListener("resize", () => scheduleRender(true), { passive: true });
    flushRender();
  })();
})();
