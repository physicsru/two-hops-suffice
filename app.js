/* ==========================================================================
   When Do Two Hops Suffice? — project page interactions
   Vanilla JS, no dependencies. KaTeX is used opportunistically if loaded.
   ========================================================================== */
(function () {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeInOut = (t) => (t = clamp(t, 0, 1), t * t * (3 - 2 * t));
  const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fmt = (v, dec) => v.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });

  /* ----------------------------------------------------------------------
     Data (exact values from the manuscript)
     ---------------------------------------------------------------------- */
  const DEPTHS = [2, 3, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048];
  const SERIES = [
    { key: "ours", label: "Denoising Wait-CS (ours)", short: "Denoising Wait-CS", color: "#0F172A", kind: "ours",
      v: [100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 99.92] },
    { key: "clean", label: "Clean Wait-CS (ours)", short: "Clean Wait-CS", color: "#64748B", kind: "clean",
      v: [100, 100, 100, 100, 100, 99.98, 100, 100, 100, 100, 100, 99] },
    { key: "gemini", label: "Gemini 3.8 Flash", color: "#D55E00", kind: "api",
      v: [100, 100, 100, 97.5, 100, 97.5, 100, 92.5, 77.5, 60, 52.5, 25] },
    { key: "claude", label: "Claude Opus 5.5", color: "#0072B2", kind: "api",
      v: [100, 100, 100, 100, 100, 100, 100, 95, 70, 22.5, 5, 5] },
    { key: "gpt", label: "GPT-6 Sol", color: "#7B3FA1", kind: "api",
      v: [100, 97.5, 100, 97.5, 100, 100, 97.5, 80, 67.5, 27.5, 5, 0] },
    { key: "deepseek", label: "DeepSeek-V4.1-Flash", color: "#009E73", kind: "api",
      v: [97.5, 100, 100, 100, 97.5, 100, 92.5, 80, 45, 2.5, 0, 0] },
    { key: "muse", label: "Muse Spark 1.3", color: "#CC79A7", kind: "api",
      v: [97.5, 100, 100, 100, 100, 97.5, 92.5, 82.5, 32.5, 0, 0, 0] },
  ];
  // Full-trace CoT: 100% at d = 2 and 0% for every tested d >= 3 (tested through d = 128).
  const COT = { key: "cot", label: "Full-trace CoT", color: "#A8A29E", kind: "cot",
    d: [2, 3, 4, 8, 16, 32, 64, 128], v: [100, 0, 0, 0, 0, 0, 0, 0] };

  /* ----------------------------------------------------------------------
     Links
     ---------------------------------------------------------------------- */
  const links = window.PAGE_LINKS || {};
  $$("[data-link]").forEach((a) => {
    const url = links[a.dataset.link];
    if (url) { a.href = url; }
    else {
      a.classList.add("is-pending");
      a.removeAttribute("target");
      a.addEventListener("click", (e) => e.preventDefault());
      a.title = "Link coming soon — edit window.PAGE_LINKS at the top of index.html";
    }
  });

  /* ----------------------------------------------------------------------
     Nav: scrolled state + active section
     ---------------------------------------------------------------------- */
  const nav = $("#nav");
  const onScroll = () => nav.classList.toggle("scrolled", window.scrollY > window.innerHeight * 0.6);
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
  const navMap = new Map($$(".nav-links a").map((a) => [a.getAttribute("href").slice(1), a]));
  const secObs = new IntersectionObserver((ents) => {
    ents.forEach((e) => {
      const a = navMap.get(e.target.id);
      if (a && e.isIntersecting) { navMap.forEach((x) => x.classList.remove("active")); a.classList.add("active"); }
    });
  }, { rootMargin: "-45% 0px -50% 0px" });
  navMap.forEach((_, id) => { const el = document.getElementById(id); if (el) secObs.observe(el); });

  /* ----------------------------------------------------------------------
     Reveal-on-scroll + counters
     ---------------------------------------------------------------------- */
  function onVisible(el, cb, opts = { threshold: 0.25 }) {
    const o = new IntersectionObserver((ents) => {
      ents.forEach((e) => { if (e.isIntersecting) { cb(e.target); o.unobserve(e.target); } });
    }, opts);
    o.observe(el);
  }
  $$(".reveal").forEach((el, i) => {
    el.style.transitionDelay = (el.closest(".xp-cards, .evidence, .tk-grid") ? (i % 5) * 70 : 0) + "ms";
    onVisible(el, (t) => t.classList.add("in"), { threshold: 0.12 });
  });

  function animateCounter(el) {
    const to = parseFloat(el.dataset.to);
    const dec = parseInt(el.dataset.dec || "0", 10);
    if (reduceMotion || to === 0) { el.textContent = fmt(to, dec); return; }
    const dur = 1700, t0 = performance.now();
    const step = (now) => {
      const k = easeOut((now - t0) / dur);
      el.textContent = fmt(to * k, dec);
      if (k < 1) requestAnimationFrame(step); else el.textContent = fmt(to, dec);
    };
    el.textContent = fmt(0, dec);
    requestAnimationFrame(step);
  }
  $$(".counter").forEach((el) => onVisible(el, animateCounter, { threshold: 0.6 }));

  /* ----------------------------------------------------------------------
     KaTeX (optional). Hand-set HTML fallbacks stay in place when offline.
     ---------------------------------------------------------------------- */
  function renderMath() {
    if (!window.katex) return;
    $$(".math[data-tex]").forEach((el) => {
      try { window.katex.render(el.dataset.tex, el, { throwOnError: false, displayMode: false }); }
      catch (e) { /* keep fallback */ }
    });
  }
  if (window.katex) renderMath(); else window.addEventListener("load", renderMath);

  /* ----------------------------------------------------------------------
     Hero canvas: an endless chain executed one hop per loop
     ---------------------------------------------------------------------- */
  (function hero() {
    const cv = $("#hero-canvas");
    if (!cv) return;
    const ctx = cv.getContext("2d");
    let W = 0, H = 0, dpr = 1, stars = [];
    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = cv.clientWidth; H = cv.clientHeight;
      cv.width = W * dpr; cv.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      stars = Array.from({ length: Math.round(W * H / 9000) }, () => ({
        x: Math.random() * W, y: Math.random() * H, r: Math.random() * 1.2 + 0.2, p: Math.random() * 6.28,
      }));
    }
    resize();
    window.addEventListener("resize", resize);
    let visible = true;
    new IntersectionObserver((e) => { visible = e[0].isIntersecting; if (visible) req(); }).observe(cv);

    const HOP = 1.05; // seconds per hop
    const t0 = performance.now();
    let raf = 0;
    function req() { if (!raf) raf = requestAnimationFrame(draw); }
    function chainY(x, t, amp, base) { return base + Math.sin(x / 160 + t * 0.25) * amp + Math.sin(x / 61 + t * 0.4) * amp * 0.25; }

    function draw(now) {
      raf = 0;
      const t = (now - t0) / 1000;
      ctx.clearRect(0, 0, W, H);
      // stars
      for (const s of stars) {
        const a = 0.25 + 0.25 * Math.sin(t * 0.8 + s.p);
        ctx.fillStyle = `rgba(199,203,255,${a})`;
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.283); ctx.fill();
      }
      const gap = clamp(W / 26, 38, 64);
      const base = H - 78, amp = Math.min(H * 0.03, 26);
      const hopF = t / HOP;
      const hop = Math.floor(hopF);
      const ph = hopF - hop;
      const glide = easeInOut((ph - 0.55) / 0.45);  // chain scrolls during the second half
      const xF = W * 0.62;                           // frontier anchor
      const n = Math.ceil(W / gap) + 4;
      const fIdx = Math.floor(n * 0.62);
      // links
      const pts = [];
      for (let i = 0; i < n; i++) {
        const x = xF + (i - fIdx - glide) * gap;
        pts.push([x, chainY(x, t, amp, base)]);
      }
      ctx.lineWidth = 1.2;
      for (let i = 0; i < n - 1; i++) {
        const isPast = i < fIdx;
        ctx.strokeStyle = isPast ? "rgba(129,140,248,0.55)" : "rgba(34,211,238,0.22)";
        ctx.setLineDash(isPast ? [] : [3, 5]);
        ctx.beginPath(); ctx.moveTo(pts[i][0], pts[i][1]); ctx.lineTo(pts[i + 1][0], pts[i + 1][1]); ctx.stroke();
      }
      ctx.setLineDash([]);
      // pulse from frontier-1 to frontier during first half
      const pk = easeInOut(ph / 0.55);
      if (ph < 0.6) {
        const a = pts[fIdx - 1], b = pts[fIdx];
        const px = lerp(a[0], b[0], pk), py = lerp(a[1], b[1], pk);
        const g = ctx.createRadialGradient(px, py, 0, px, py, 26);
        g.addColorStop(0, "rgba(251,191,36,0.9)"); g.addColorStop(1, "rgba(251,191,36,0)");
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py, 26, 0, 6.283); ctx.fill();
      }
      // nodes
      for (let i = 0; i < n; i++) {
        const [x, y] = pts[i];
        if (x < -40 || x > W + 40) continue;
        if (i < fIdx) {           // hold
          const g = ctx.createRadialGradient(x, y, 0, x, y, 16);
          g.addColorStop(0, "rgba(129,140,248,0.55)"); g.addColorStop(1, "rgba(129,140,248,0)");
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 16, 0, 6.283); ctx.fill();
          ctx.fillStyle = "#A5B4FC"; ctx.beginPath(); ctx.arc(x, y, 4.2, 0, 6.283); ctx.fill();
        } else if (i === fIdx) {  // execute
          const lit = ph < 0.55 ? pk : 1;
          const r = 6 + 3 * lit;
          const g = ctx.createRadialGradient(x, y, 0, x, y, 34);
          g.addColorStop(0, `rgba(251,191,36,${0.25 + 0.5 * lit})`); g.addColorStop(1, "rgba(251,191,36,0)");
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 34, 0, 6.283); ctx.fill();
          ctx.fillStyle = lit > 0.95 ? "#FDE68A" : "#FBBF24";
          ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
        } else {                  // wait
          const br = 1 + 0.12 * Math.sin(t * 2 + i);
          ctx.strokeStyle = "rgba(34,211,238,0.6)"; ctx.lineWidth = 1.4;
          ctx.beginPath(); ctx.arc(x, y, 4.6 * br, 0, 6.283); ctx.stroke();
        }
      }
      // labels near frontier
      const fx = pts[fIdx][0], fy = pts[fIdx][1];
      ctx.font = "600 11px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(253,230,138,0.9)"; ctx.fillText("EXECUTE", fx, fy - 26);
      ctx.fillStyle = "rgba(165,180,252,0.75)"; ctx.fillText("HOLD", pts[fIdx - 3][0], pts[fIdx - 3][1] - 20);
      ctx.fillStyle = "rgba(103,232,249,0.7)"; ctx.fillText("WAIT", pts[fIdx + 3][0], pts[fIdx + 3][1] - 20);
      // hop counter
      const k = (hop % 2048) + 1;
      ctx.textAlign = "right";
      ctx.font = "500 12px 'JetBrains Mono', ui-monospace, monospace";
      ctx.fillStyle = "rgba(199,203,255,0.55)";
      ctx.fillText(`loop ${String(k).padStart(4, "0")} / 2048 · same weights every hop`, W - 28, H - 18);
      if (visible && !reduceMotion) req();
    }
    req();
  })();

  /* ----------------------------------------------------------------------
     Explainer: wait / execute / hold (schematic)
     ---------------------------------------------------------------------- */
  (function explainer() {
    const strip = $("#ex-strip");
    if (!strip) return;
    const N = 12;
    const toks = [];
    for (let i = 0; i < N; i++) {
      const el = document.createElement("div");
      el.className = "tok";
      el.innerHTML = `<span class="tok-l"></span><span class="rho-tag"></span><span class="tok-out"></span>`;
      strip.appendChild(el);
      toks.push({ el, l: el.querySelector(".tok-l"), rho: el.querySelector(".rho-tag"), out: el.querySelector(".tok-out"),
        jx: Math.random() * 2 - 1, jy: Math.random() * 2 - 1, jr: Math.random() * 2 - 1 });
    }
    const slider = $("#ex-loop"), tOut = $("#ex-t"), cap = $("#ex-caption"), play = $("#ex-play");
    const exFill = $("#exm-fill"), exVal = $("#exm-val");
    let mode = "cs", t = 0, playing = false, timer = 0;
    const DRIFT = 0.16; // schematic per-loop waiting drift in the plain loop
    const rhoAt = (waited) => mode === "cs" ? 0.002 + 0.0001 * waited : DRIFT * waited;

    function render() {
      tOut.textContent = t;
      slider.value = t;
      slider.style.setProperty("--p", (t / 11 * 100) + "%");
      // in the plain loop, find the first hop whose relation drifted past tolerance before being executed
      let failAt = Infinity;
      if (mode === "ce") for (let i = 1; i < N; i++) if (rhoAt(i - 1) > 1) { failAt = i; break; }
      toks.forEach((k, i) => {
        const el = k.el;
        el.className = "tok";
        el.style.transform = ""; el.style.filter = ""; el.style.opacity = "";
        k.out.className = "tok-out";
        k.rho.className = "rho-tag";
        if (i === 0) { el.classList.add("hold"); k.l.innerHTML = "x"; return; }
        if (i <= t) {
          const bad = i >= failAt;
          el.classList.add(bad ? "fail" : "hold");
          k.l.innerHTML = bad ? "✗" : `v<sub>${i}</sub>`;
        } else if (i === t + 1) {
          el.classList.add("exec");
          k.l.innerHTML = `r<sub>${i}</sub>`;
        } else {
          el.classList.add("wait");
          k.l.innerHTML = `r<sub>${i}</sub>`;
          const rho = rhoAt(t);
          if (mode === "ce") {
            const d = Math.min(rho, 1.6);
            el.style.transform = `translate(${k.jx * d * 5}px, ${k.jy * d * 7}px) rotate(${k.jr * d * 9}deg)`;
            el.style.filter = `blur(${(d * 0.9).toFixed(2)}px)`;
            el.style.opacity = String(1 - d * 0.32);
          }
        }
        if (i === N - 1 && t === N - 1) {
          k.out.classList.add("show", failAt < Infinity ? "no" : "ok");
          k.out.textContent = failAt < Infinity ? "✗" : "✓";
        }
      });
      cap.classList.toggle("bad", mode === "ce" && t >= failAt);
      const waiting = t < N - 2;
      const rhoNow = waiting ? rhoAt(t) : 0;
      exFill.style.width = Math.min(rhoNow / 1.6 * 100, 100) + "%";
      exFill.classList.toggle("over", rhoNow > 1);
      exVal.textContent = waiting ? (rhoNow < 0.01 ? rhoNow.toFixed(3) : rhoNow.toFixed(2)) : "—";
      exVal.classList.toggle("over", rhoNow > 1);
      if (mode === "cs") {
        cap.innerHTML = t === N - 1
          ? "All 11 hops executed by the <b>same</b> shared update. Waiting relations stayed at their clean embeddings until the frontier reached them."
          : `Loop ${t + 1} executes <i>r</i><sub>${t + 1}</sub> on the held entity. With Wait-CS, every waiting relation stays readable (ρ<sub>wait</sub> ≪ 1).`;
      } else if (t < failAt) {
        cap.innerHTML = "Plain loop: each local step is correct, but every relation that is still <b>waiting</b> drifts a little more with each loop it sits through…";
      } else {
        cap.innerHTML = `<i>r</i><sub>${failAt}</sub> drifted past the next-loop read tolerance (ρ<sub>wait</sub> &gt; 1) <b>before it was ever executed</b>. The shared update can no longer read it, and the chain breaks.`;
      }
    }
    function setPlaying(p) {
      playing = p; play.classList.toggle("playing", p);
      clearInterval(timer);
      if (p) timer = setInterval(() => {
        if (t >= N - 1) { t = 0; } else { t++; }
        render();
        if (t === N - 1) { clearInterval(timer); setTimeout(() => { if (playing) setPlaying(true); }, 2200); }
      }, 900);
    }
    slider.addEventListener("input", () => { t = +slider.value; setPlaying(false); render(); });
    play.addEventListener("click", () => setPlaying(!playing));
    $$(".seg-btn").forEach((b) => b.addEventListener("click", () => {
      $$(".seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      mode = b.dataset.mode; render();
    }));
    render();
    onVisible($("#explainer"), () => { if (!reduceMotion) setPlaying(true); }, { threshold: 0.5 });
  })();

  /* ----------------------------------------------------------------------
     Depth chart (Figure 3, left panel) — canvas + live scoreboard
     ---------------------------------------------------------------------- */
  (function depthChart() {
    const cv = $("#dc-canvas");
    if (!cv) return;
    const ctx = cv.getContext("2d");
    const wrap = cv.parentElement, tip = $("#dc-tip");
    const scrub = $("#dc-scrub"), playBtn = $("#dc-play"), replayBtn = $("#dc-replay");
    const depthOut = $("#dc-depth"), sbD = $("#sb-d"), sbList = $("#sb-list"), sbGap = $("#sb-gap");
    const hidden = new Set();
    const LU = DEPTHS.map(Math.log2);
    let W = 0, H = 0, dpr = 1;
    let p = 0;                  // continuous position in DEPTHS index space
    let playing = false, lastNow = 0, clock = 0, hoverIdx = -1, visible = false, raf = 0;
    const SEG = 0.95;           // seconds per depth step
    const GLIDE = 0.55;         // fraction of a step spent gliding

    const M = { l: 52, r: 26, t: 22, b: 44 };
    const UMIN = Math.log2(1.85), UMAX = Math.log2(2200);
    const X = (u) => M.l + (u - UMIN) / (UMAX - UMIN) * (W - M.l - M.r);
    const Y = (v) => M.t + (104 - v) / 107 * (H - M.t - M.b);
    const uOf = (pp) => { const i = Math.min(Math.floor(pp), 10); return lerp(LU[i], LU[i + 1], pp - i); };
    function valAt(lu, vals, u) {
      if (u <= lu[0]) return vals[0];
      for (let i = 1; i < lu.length; i++) if (u <= lu[i]) return lerp(vals[i - 1], vals[i], (u - lu[i - 1]) / (lu[i] - lu[i - 1]));
      return vals[vals.length - 1];
    }

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      W = wrap.clientWidth; H = wrap.clientHeight;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      M.l = W < 520 ? 38 : 52;
      draw();
    }

    // legend
    const legend = $("#dc-legend");
    [...SERIES, COT].forEach((s) => {
      const c = document.createElement("button");
      c.className = "lg-chip";
      const dash = s.kind === "clean" ? `background: repeating-linear-gradient(90deg, ${s.color} 0 5px, transparent 5px 8px)` :
        s.kind === "cot" ? `background: repeating-linear-gradient(90deg, ${s.color} 0 2px, transparent 2px 5px)` : `background:${s.color}`;
      c.innerHTML = `<i style="${dash}; ${s.kind === "ours" ? "height:4px" : ""}"></i>${s.label}`;
      c.addEventListener("click", () => {
        if (hidden.has(s.key)) hidden.delete(s.key); else hidden.add(s.key);
        c.classList.toggle("off", hidden.has(s.key));
        draw(); updateBoard(true);
      });
      legend.appendChild(c);
    });

    // scrub ticks
    const ticks = $("#dc-ticks");
    DEPTHS.forEach((d, i) => {
      if (d === 3) return;
      const s = document.createElement("span");
      s.textContent = d >= 1024 ? (d / 1024) + "k" : d;
      s.style.left = (i / 11 * 100) + "%";
      s.dataset.i = i;
      s.addEventListener("click", () => { setPlaying(false); p = i; sync(); });
      ticks.appendChild(s);
    });

    // scoreboard
    const items = new Map();
    SERIES.forEach((s) => {
      const li = document.createElement("li");
      li.className = "sb-item" + (s.kind !== "api" ? " ours" : "");
      li.innerHTML = `<div class="sb-row"><i style="background:${s.kind === "ours" ? "#4F46E5" : s.color}"></i><span class="sb-name">${s.label}</span><span class="sb-val">—</span></div><div class="sb-bar"><b style="background:${s.kind === "ours" ? "linear-gradient(90deg,#6366F1,#C026D3)" : s.color}"></b></div>`;
      sbList.appendChild(li);
      items.set(s.key, { li, val: li.querySelector(".sb-val"), bar: li.querySelector(".sb-bar b"), shown: 0, target: 0, s });
    });
    let lastIdx = -1;
    function updateBoard(force) {
      const idx = Math.round(p);
      const d = DEPTHS[idx];
      depthOut.textContent = d.toLocaleString("en-US");
      sbD.textContent = d.toLocaleString("en-US");
      $$("span", ticks).forEach((s) => s.classList.toggle("on", +s.dataset.i <= idx));
      if (idx === lastIdx && !force) return;
      lastIdx = idx;
      const vis = SERIES.filter((s) => !hidden.has(s.key));
      const order = { ours: 0, clean: 1, api: 2 };
      const sorted = [...vis].sort((a, b) => (b.v[idx] - a.v[idx]) || (order[a.kind] - order[b.kind]));
      SERIES.forEach((s) => { const it = items.get(s.key); it.li.style.display = hidden.has(s.key) ? "none" : ""; it.target = s.v[idx]; });
      sorted.forEach((s, r) => {
        const it = items.get(s.key);
        it.li.style.transform = `translateY(${r * 58}px)`;
        it.li.classList.toggle("top", r === 0);
        it.bar.style.width = s.v[idx] + "%";
      });
      sbList.style.height = (sorted.length * 58) + "px";
      // gap readout
      const apis = vis.filter((s) => s.kind === "api");
      const ours = SERIES[0];
      if (apis.length && !hidden.has("ours")) {
        const best = apis.reduce((a, b) => (b.v[idx] > a.v[idx] ? b : a));
        const gap = ours.v[idx] - best.v[idx];
        if (gap > 0.5) sbGap.innerHTML = `<b>+${fmt(gap, 2)} pts</b>over the best frontier API here (${best.label}, ${fmt(best.v[idx], 1)}%)`;
        else sbGap.innerHTML = `<b>Everyone is near-perfect</b>on shallow chains. Keep going deeper →`;
        if (idx === 11) sbGap.innerHTML += `<div style="margin-top:6px">d = 2,048 is <b style="display:inline;font-size:1em;font-family:inherit">1,024×</b> the deepest labeled chain.</div>`;
      } else sbGap.innerHTML = "";
    }
    function tickNumbers() {
      let moving = false;
      items.forEach((it) => {
        const diff = it.target - it.shown;
        if (Math.abs(diff) > 0.005 && !reduceMotion) { it.shown += diff * 0.22; moving = true; } else it.shown = it.target;
        const dec = it.s.kind === "api" ? 1 : 2;
        it.val.textContent = fmt(it.shown, dec) + "%";
      });
      return moving;
    }

    function drawSeries(lu, vals, uMax, color, width, opts = {}) {
      if (uMax < lu[0]) return;
      ctx.save();
      ctx.beginPath(); ctx.rect(M.l, 0, W - M.l - M.r + 10, H - M.b + 6); ctx.clip();
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = "round"; ctx.lineCap = "round";
      ctx.globalAlpha = opts.alpha == null ? 1 : opts.alpha;
      if (opts.dash) ctx.setLineDash(opts.dash);
      ctx.beginPath();
      ctx.moveTo(X(lu[0]), Y(vals[0]));
      for (let i = 1; i < lu.length; i++) {
        if (lu[i] <= uMax) ctx.lineTo(X(lu[i]), Y(vals[i]));
        else { ctx.lineTo(X(uMax), Y(valAt(lu, vals, uMax))); break; }
      }
      ctx.stroke();
      ctx.setLineDash([]);
      if (opts.marker) {
        ctx.fillStyle = color;
        for (let i = 0; i < lu.length && lu[i] <= uMax + 1e-9; i++) { ctx.beginPath(); ctx.arc(X(lu[i]), Y(vals[i]), opts.marker, 0, 6.283); ctx.fill(); }
      }
      ctx.restore();
    }

    function draw() {
      if (!W) return;
      ctx.clearRect(0, 0, W, H);
      const u = uOf(p);
      const small = W < 560;
      ctx.font = `${small ? 10 : 12}px Inter, system-ui, sans-serif`;
      // grid
      ctx.lineWidth = 1;
      ctx.textAlign = "right"; ctx.textBaseline = "middle";
      [0, 25, 50, 75, 100].forEach((v) => {
        ctx.strokeStyle = "#EDEFF5"; ctx.beginPath(); ctx.moveTo(M.l, Y(v)); ctx.lineTo(W - M.r, Y(v)); ctx.stroke();
        ctx.fillStyle = "#94A3B8"; ctx.fillText(v, M.l - 10, Y(v));
      });
      ctx.textAlign = "center"; ctx.textBaseline = "top";
      [2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048].forEach((d) => {
        const x = X(Math.log2(d));
        ctx.strokeStyle = "#F4F5F9"; ctx.beginPath(); ctx.moveTo(x, M.t); ctx.lineTo(x, H - M.b); ctx.stroke();
        const on = Math.log2(d) <= u + 1e-6;
        ctx.fillStyle = on ? "#0F172A" : "#B4BACB";
        ctx.font = `${on ? "600 " : ""}${small ? 9.5 : 12}px Inter, system-ui, sans-serif`;
        if (!small || [2, 8, 32, 128, 512, 2048].includes(d)) ctx.fillText(d, x, H - M.b + 10);
      });
      ctx.font = `${small ? 10 : 12}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = "#64748B";
      ctx.fillText("composition depth d (log scale)", (M.l + W - M.r) / 2, H - M.b + 27);
      ctx.save(); ctx.translate(13, (M.t + H - M.b) / 2); ctx.rotate(-Math.PI / 2); ctx.textBaseline = "middle"; ctx.fillText("accuracy (%)", 0, 0); ctx.restore();
      // labeled-depth region
      const x2 = X(1);
      ctx.fillStyle = "rgba(99,102,241,0.08)"; ctx.fillRect(M.l, M.t, x2 - M.l, H - M.t - M.b);
      ctx.strokeStyle = "rgba(79,70,229,0.6)"; ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(x2, M.t); ctx.lineTo(x2, H - M.b); ctx.stroke(); ctx.setLineDash([]);
      ctx.textAlign = "left"; ctx.textBaseline = "middle";
      ctx.font = `600 ${small ? 10 : 12}px Inter, system-ui, sans-serif`;
      const lab = "◂ answer labels stop at d ≤ 2";
      const lw = ctx.measureText(lab).width;
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      roundRect(x2 + 8, Y(86) - 11, lw + 16, 22, 11); ctx.fill();
      ctx.strokeStyle = "rgba(99,102,241,0.35)"; ctx.stroke();
      ctx.fillStyle = "#4F46E5"; ctx.fillText(lab, x2 + 16, Y(86));
      // chance
      ctx.strokeStyle = "#B4BACB"; ctx.setLineDash([2, 4]);
      ctx.beginPath(); ctx.moveTo(M.l, Y(0.2)); ctx.lineTo(W - M.r, Y(0.2)); ctx.stroke(); ctx.setLineDash([]);
      if (!small) {
        ctx.font = "11px Inter, system-ui, sans-serif"; ctx.fillStyle = "#94A3B8"; ctx.textAlign = "right"; ctx.textBaseline = "bottom";
        ctx.fillText("uniform guess 1/500 = 0.2%", X(Math.log2(420)), Y(0.2) - 4);
      }

      // cursor band
      const xc = X(u);
      const g = ctx.createLinearGradient(xc - 50, 0, xc, 0);
      g.addColorStop(0, "rgba(99,102,241,0)"); g.addColorStop(1, "rgba(99,102,241,0.10)");
      ctx.fillStyle = g; ctx.fillRect(xc - 50, M.t, 50, H - M.t - M.b);
      ctx.strokeStyle = "rgba(99,102,241,0.45)"; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(xc, M.t); ctx.lineTo(xc, H - M.b); ctx.stroke();

      // CoT
      if (!hidden.has("cot")) {
        drawSeries(COT.d.map(Math.log2), COT.v, Math.min(u, 7), COT.color, 1.8, { dash: [2, 4] });
        if (u > 2.1 && !small) {
          ctx.globalAlpha = easeOut((u - 2.1) / 0.8);
          ctx.font = "italic 11.5px Inter, system-ui, sans-serif"; ctx.fillStyle = "#78716C"; ctx.textAlign = "left"; ctx.textBaseline = "bottom";
          ctx.fillText("full-trace CoT: 0% for every d ≥ 3", X(1.7) + 4, Y(0.2) - 4);
          ctx.globalAlpha = 1;
        }
      }
      const lw0 = small ? 0.75 : 1;
      SERIES.filter((s) => s.kind === "api" && !hidden.has(s.key)).forEach((s) => drawSeries(LU, s.v, u, s.color, 2.4 * lw0, { marker: 3.2 * lw0 }));
      if (!hidden.has("clean")) drawSeries(LU, SERIES[1].v, u, SERIES[1].color, 2.2 * lw0, { dash: [8, 5] });
      if (!hidden.has("ours")) {
        drawSeries(LU, SERIES[0].v, u, "#6366F1", 12 * lw0, { alpha: 0.10 });
        drawSeries(LU, SERIES[0].v, u, SERIES[0].color, 3.6 * lw0, { marker: 4 * lw0 });
      }
      // end dots
      [...SERIES].reverse().forEach((s) => {
        if (hidden.has(s.key)) return;
        const y = Y(valAt(LU, s.v, u));
        const r = (s.kind === "ours" ? 7 : 5) * lw0;
        ctx.fillStyle = hexA(s.color, 0.16); ctx.beginPath(); ctx.arc(xc, y, r * 2, 0, 6.283); ctx.fill();
        ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(xc, y, r, 0, 6.283); ctx.fill();
        ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(xc, y, r - 2, 0, 6.283); ctx.fill();
      });

      // final callout
      if (p >= 10.999 && !hidden.has("ours") && !small) {
        const bx = X(Math.log2(4.6)), by = Y(68), bw = 300, bh = 86;
        ctx.fillStyle = "rgba(255,255,255,0.95)"; roundRect(bx, by, bw, bh, 14); ctx.fill();
        ctx.strokeStyle = "rgba(99,102,241,0.45)"; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
        ctx.fillStyle = "#0F172A"; ctx.font = "700 21px Inter, system-ui, sans-serif"; ctx.fillText("99.92% at d = 2,048", bx + 16, by + 32);
        ctx.fillStyle = "#4F46E5"; ctx.font = "600 13.5px Inter, system-ui, sans-serif"; ctx.fillText("1,024× the deepest labeled chain", bx + 16, by + 55);
        ctx.fillStyle = "#64748B"; ctx.font = "12px Inter, system-ui, sans-serif"; ctx.fillText("1,199 / 1,200 chains across three seeds", bx + 16, by + 74);
      }

      // hover guide
      if (hoverIdx >= 0) {
        const hx = X(LU[hoverIdx]);
        ctx.strokeStyle = "rgba(15,23,42,0.35)"; ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(hx, M.t); ctx.lineTo(hx, H - M.b); ctx.stroke(); ctx.setLineDash([]);
      }
    }
    function roundRect(x, y, w, h, r) {
      ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
    }
    function hexA(h, a) { const n = parseInt(h.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }

    function sync() {
      scrub.value = p;
      scrub.style.setProperty("--p", (p / 11 * 100) + "%");
      updateBoard();
      draw();
      kick();
    }
    function setPlaying(v) {
      playing = v; playBtn.classList.toggle("playing", v);
      if (v) { if (p >= 10.999) { p = 0; clock = 0; } else clock = p * SEG; lastNow = 0; kick(); }
    }
    function kick() { if (!raf) raf = requestAnimationFrame(loop); }
    function loop(now) {
      raf = 0;
      let again = false;
      if (playing && visible) {
        if (lastNow) clock += Math.min((now - lastNow) / 1000, 0.1);
        lastNow = now;
        const total = 11 * SEG;
        if (clock >= total) { p = 11; setPlaying(false); }
        else {
          const seg = Math.floor(clock / SEG), local = (clock - seg * SEG) / SEG;
          p = seg + (local < GLIDE ? easeInOut(local / GLIDE) : 1);
        }
        scrub.value = p; scrub.style.setProperty("--p", (p / 11 * 100) + "%");
        updateBoard(); draw();
        again = playing;
      } else lastNow = 0;
      if (tickNumbers()) again = true;
      if (again) kick();
    }

    scrub.addEventListener("input", () => { setPlaying(false); p = +scrub.value; sync(); });
    scrub.addEventListener("change", () => { p = Math.round(+scrub.value); sync(); });
    playBtn.addEventListener("click", () => setPlaying(!playing));
    replayBtn.addEventListener("click", () => { p = 0; clock = 0; sync(); setPlaying(true); });

    // hover tooltip
    cv.addEventListener("mousemove", (e) => {
      const r = cv.getBoundingClientRect();
      const mx = e.clientX - r.left;
      let best = -1, bd = 1e9;
      LU.forEach((l, i) => { const dd = Math.abs(X(l) - mx); if (dd < bd) { bd = dd; best = i; } });
      if (bd > 40 || LU[best] > uOf(p) + 1e-6) { hoverIdx = -1; tip.style.opacity = 0; draw(); return; }
      hoverIdx = best;
      const rows = SERIES.filter((s) => !hidden.has(s.key)).map((s) => ({ s, v: s.v[best] })).sort((a, b) => b.v - a.v);
      let html = `<div class="tt-h">d = ${DEPTHS[best].toLocaleString("en-US")}</div>`;
      rows.forEach(({ s, v }) => { html += `<div><i style="background:${s.kind === "ours" ? "#818CF8" : s.color}"></i>${s.short || s.label}<span>${fmt(v, s.kind === "api" ? 1 : 2)}%</span></div>`; });
      if (!hidden.has("cot") && DEPTHS[best] <= 128) html += `<div><i style="background:${COT.color}"></i>Full-trace CoT<span>${DEPTHS[best] === 2 ? "100.00" : "0.00"}%</span></div>`;
      tip.innerHTML = html;
      const tx = clamp(X(LU[best]), 110, W - 110);
      tip.style.left = tx + "px"; tip.style.top = Y(100) + "px"; tip.style.opacity = 1;
      draw();
    });
    cv.addEventListener("mouseleave", () => { hoverIdx = -1; tip.style.opacity = 0; draw(); });

    new ResizeObserver(resize).observe(wrap);
    resize(); updateBoard(true);
    new IntersectionObserver((e) => { visible = e[0].isIntersecting; if (visible) kick(); }, { threshold: 0.2 }).observe(cv);
    onVisible($("#depth-chart"), () => {
      if (reduceMotion) { p = 11; sync(); } else setPlaying(true);
    }, { threshold: 0.45 });
  })();

  /* ----------------------------------------------------------------------
     Depth-wall heatmap (main depth table)
     ---------------------------------------------------------------------- */
  (function heatmap() {
    const host = $("#heat");
    if (!host) return;
    const N = null;
    const rows = [
      ["Vanilla-4 (non-looped) + CE", "", [99.91, 0.30, 0.20, 0.20, 0.22, 0.19, 0.19, 0.17, 0.33, 0.00, N, N]],
      ["Full-trace CoT", "", [100, 0, 0, 0, 0, 0, 0, 0, N, N, N, N]],
      ["Loop + CE", "", [100, 0.20, 0.17, 0.17, 0.12, 0.21, 0.21, 0.18, 0.15, 0.30, N, N]],
      ["Loop + CE + anchor + prefix", "", [100, 100, 100, 78.35, 53.54, 19.07, 0.25, 0.09, 0.00, 0.00, N, N]],
      ["Loop + CE", "d ≤ 32 labels", [100, 99.99, 99.95, 99.88, 99.92, 99.74, 0.25, 0.25, 0.23, 0.00, N, N]],
      ["Loop + CE/RL", "d ≤ 8", [90.13, 92.30, 93.84, 96.00, 85.78, 0.15, 0.19, 0.15, 0.08, 0.33, N, N]],
      ["Loop + SFT→RL", "d ≤ 8", [89.89, 91.99, 94.03, 96.66, 84.28, 0, 0, 0, 0, 0, N, N]],
      ["Dynamic recurrence", "ported", [81.43, 0.21, 0.19, 0.25, 0.19, 0.22, 0.18, 0.21, 0.08, 0.17, N, N]],
      ["FPR mixing", "ported", [89.92, 76.65, 62.35, 31.43, 8.79, 1.06, 0.03, 0.03, 0.00, 0.25, N, N]],
      "sep",
      ["Loop + Clean Wait-CS", "ours", [100, 100, 100, 100, 100, 99.98, 100, 100, 100, 100, 100, 99]],
      ["Loop + Denoising Wait-CS", "ours", [100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 99.92]],
    ];
    const stops = [[0, [255, 241, 242]], [2, [255, 228, 230]], [40, [253, 230, 138]], [85, [167, 243, 208]], [97, [129, 140, 248]], [100, [79, 70, 229]]];
    function color(v) {
      for (let i = 1; i < stops.length; i++) if (v <= stops[i][0]) {
        const [a, ca] = stops[i - 1], [b, cb] = stops[i], t = (v - a) / (b - a);
        return `rgb(${ca.map((c, k) => Math.round(lerp(c, cb[k], t))).join(",")})`;
      }
      return "rgb(79,70,229)";
    }
    const short = (v) => v >= 99.995 ? "100" : v === 0 ? "0" : v < 1 ? "<1" : (v >= 99 ? (Math.floor(v * 10) / 10).toFixed(1) : v.toFixed(0));
    let html = `<div></div>` + DEPTHS.map((d) => `<div class="hh">${d >= 1024 ? d / 1024 + "k" : d}</div>`).join("");
    let col = 0;
    rows.forEach((r) => {
      if (r === "sep") { html += `<div class="sep"></div>`; return; }
      const [name, sub, vals] = r, ours = sub === "ours";
      html += `<div class="hn${ours ? " ours" : ""}">${name}${sub && !ours ? `<small>(${sub})</small>` : ""}</div>`;
      vals.forEach((v, j) => {
        const delay = j * 70 + (ours ? 200 : 0);
        if (v === null) html += `<div class="hc na" style="transition-delay:${delay}ms" title="${name} · d = ${DEPTHS[j]}: not evaluated">·</div>`;
        else html += `<div class="hc" style="background:${color(v)};color:${v > 96 ? "#fff" : v < 2 ? "#BE123C" : "#1E293B"};transition-delay:${delay}ms" title="${name}${sub ? " (" + sub + ")" : ""} · d = ${DEPTHS[j]}: ${v.toFixed(2)}%">${short(v)}</div>`;
      });
      col++;
    });
    host.innerHTML = html;
    onVisible(host, () => host.classList.add("in"), { threshold: 0.25 });
  })();

  /* ----------------------------------------------------------------------
     Studio media frames: MP4 → GIF → poster → pending placeholder
     ---------------------------------------------------------------------- */
  const ICON = {
    play: '<svg class="i-play" viewBox="0 0 24 24"><path d="M7 5v14l12-7z"/></svg><svg class="i-pause" viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>',
    replay: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v5h5" fill="none"/></svg>',
    loop: '<svg viewBox="0 0 24 24"><path d="M17 2l3 3-3 3M3 11V9a4 4 0 0 1 4-4h13M7 22l-3-3 3-3M21 13v2a4 4 0 0 1-4 4H4" fill="none"/></svg>',
  };
  $$(".studio[data-media]").forEach((fig) => {
    const base = fig.dataset.media;
    const stage = $(".studio-stage", fig);
    const fitAspect = (w, h) => { if (w && h) stage.style.aspectRatio = `${w} / ${h}`; };

    function pending() {
      stage.innerHTML = `<div class="media-pending"><div><div class="spin"></div>Animation rendering…<br><small>expects <code>${base}_anim.mp4</code> / <code>.gif</code> / <code>${base.split("/").pop()}_poster.png</code></small></div></div>`;
    }
    function image(srcs) {
      if (!srcs.length) return pending();
      const img = new Image();
      img.alt = fig.querySelector(".studio-title").textContent;
      img.decoding = "async";
      img.onload = () => fitAspect(img.naturalWidth, img.naturalHeight);
      img.onerror = () => image(srcs.slice(1));
      img.src = srcs[0];
      stage.innerHTML = ""; stage.appendChild(img);
    }
    const ctrl = document.createElement("div");
    const v = document.createElement("video");
    v.muted = true; v.loop = true; v.playsInline = true; v.preload = "metadata";
    v.setAttribute("muted", ""); v.setAttribute("playsinline", "");
    v.poster = base + "_poster.png";
    let failed = false;
    v.addEventListener("error", () => { if (failed) return; failed = true; ctrl.classList.add("hidden"); image([base + "_anim.gif", base + "_poster.png"]); });
    v.addEventListener("loadedmetadata", () => fitAspect(v.videoWidth, v.videoHeight));
    v.src = base + "_anim.mp4";
    stage.appendChild(v);

    ctrl.className = "studio-ctrl";
    ctrl.innerHTML = `<button class="icon-btn" data-a="play" aria-label="Play / pause">${ICON.play}</button>
      <button class="icon-btn" data-a="replay" aria-label="Replay">${ICON.replay}</button>
      <div class="vprog" aria-label="Seek"><b></b></div>
      <span class="vtime">0:00 / 0:00</span>
      <button class="icon-btn loop-on" data-a="loop" aria-label="Toggle loop">${ICON.loop}</button>
      <a class="vbadge" href="${base}_anim.gif" target="_blank" rel="noopener">GIF</a>`;
    fig.appendChild(ctrl);
    const bPlay = $('[data-a="play"]', ctrl), bLoop = $('[data-a="loop"]', ctrl), prog = $(".vprog b", ctrl), time = $(".vtime", ctrl);
    const mmss = (s) => isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00";
    let userPaused = false;
    const syncUI = () => { bPlay.classList.toggle("playing", !v.paused); fig.classList.toggle("paused", v.paused); };
    v.addEventListener("play", syncUI); v.addEventListener("pause", syncUI);
    v.addEventListener("timeupdate", () => {
      prog.style.width = (v.currentTime / (v.duration || 1) * 100) + "%";
      time.textContent = `${mmss(v.currentTime)} / ${mmss(v.duration)}`;
    });
    bPlay.addEventListener("click", () => { if (v.paused) { userPaused = false; v.play().catch(() => {}); } else { userPaused = true; v.pause(); } });
    $('[data-a="replay"]', ctrl).addEventListener("click", () => { v.currentTime = 0; userPaused = false; v.play().catch(() => {}); });
    bLoop.addEventListener("click", () => { v.loop = !v.loop; bLoop.classList.toggle("loop-on", v.loop); });
    $(".vprog", ctrl).addEventListener("click", (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      if (v.duration) v.currentTime = (e.clientX - r.left) / r.width * v.duration;
    });
    new IntersectionObserver((ents) => {
      ents.forEach((e) => {
        if (failed) return;
        if (e.isIntersecting && !userPaused && !reduceMotion) { v.preload = "auto"; v.play().catch(() => {}); }
        else if (!e.isIntersecting) v.pause();
      });
    }, { threshold: 0.35 }).observe(fig);
    syncUI();
  });

  /* ----------------------------------------------------------------------
     Mini bars (pillar 2)
     ---------------------------------------------------------------------- */
  $$(".mini-bars").forEach((host) => {
    const vals = host.dataset.vals.split(",").map(Number);
    const good = host.closest(".good");
    const labs = ["d = 2", "d = 512"];
    host.innerHTML = vals.map((v, i) => `<b data-l="${labs[i]}" style="background:${good ? "#10B981" : (v > 50 ? "#94A3B8" : "#E11D48")}"></b>`).join("");
    onVisible(host, () => $$("b", host).forEach((b, i) => setTimeout(() => (b.style.height = vals[i] / 100 * 34 + "px"), reduceMotion ? 0 : i * 250)), { threshold: 0.6 });
  });

  /* ----------------------------------------------------------------------
     Read-tolerance gate (pillar 3): endpoints only, log scale 1e-3 … 1e1
     ---------------------------------------------------------------------- */
  (function gate() {
    const host = $("#gate-viz");
    if (!host) return;
    const pos = (v) => (Math.log10(v) + 3) / 4 * 100;
    const rows = $$(".gv-row", host).map((r) => ({
      from: +r.dataset.from, to: +r.dataset.to, dot: $(".gv-dot", r), lab: $(".gv-dot b", r), ghost: $(".gv-ghost", r),
    }));
    const tl = $$(".timeline li", host);
    let raf = 0;
    function run() {
      cancelAnimationFrame(raf);
      const t0 = performance.now(), dur = reduceMotion ? 1 : 2600;
      tl.forEach((li) => (li.style.opacity = 0.35));
      const step = (now) => {
        const k = easeInOut((now - t0) / dur);
        rows.forEach((r) => {
          const lv = lerp(Math.log10(r.from), Math.log10(r.to), k);
          const x = (lv + 3) / 4 * 100;
          r.dot.style.left = x + "%";
          r.dot.classList.toggle("safe", lv < 0);
          r.ghost.style.left = x + "%";
          r.ghost.style.width = (pos(r.from) - x) + "%";
          r.lab.textContent = k >= 1 ? String(r.to) : (k <= 0 ? String(r.from) : "");
        });
        tl.forEach((li, i) => { if (k > 0.45 + i * 0.22) li.style.opacity = 1; });
        if (k < 1) raf = requestAnimationFrame(step); else tl.forEach((li) => (li.style.opacity = 1));
      };
      raf = requestAnimationFrame(step);
    }
    rows.forEach((r) => { r.dot.style.left = pos(r.from) + "%"; r.lab.textContent = String(r.from); });
    tl.forEach((li) => { li.style.transition = "opacity .5s"; li.style.opacity = 0.35; });
    onVisible(host, () => setTimeout(run, 400), { threshold: 0.5 });
    $("#gv-replay").addEventListener("click", run);
  })();

  /* ----------------------------------------------------------------------
     Contraction schematic (pillar 3)
     ---------------------------------------------------------------------- */
  (function contraction() {
    const svg = $("#ct-svg");
    if (!svg) return;
    const NS = "http://www.w3.org/2000/svg";
    const mk = (tag, attrs, parent = svg) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); parent.appendChild(e); return e; };
    // left: denoising basin
    const cx1 = 105, cy = 96, R = 58;
    mk("circle", { cx: cx1, cy, r: R, fill: "rgba(16,185,129,0.08)", stroke: "#FB7185", "stroke-dasharray": "4 4", "stroke-width": 1.3 });
    mk("text", { x: cx1 + R * 0.74, y: cy - R * 0.74, "text-anchor": "start", fill: "#FDA4AF", "font-size": 10, "font-family": "JetBrains Mono, monospace" }).textContent = "ρ = 1";
    mk("circle", { cx: cx1, cy, r: 5, fill: "#6EE7B7" });
    mk("text", { x: cx1, y: cy + 20, "text-anchor": "middle", fill: "#A7F3D0", "font-size": 10.5, "font-family": "Inter, sans-serif" }).textContent = "E(rᵢ)";
    const trail1 = mk("path", { d: "", fill: "none", stroke: "#6EE7B7", "stroke-width": 1.6, "stroke-dasharray": "3 3" });
    const dot1 = mk("circle", { r: 6, fill: "#fff", stroke: "#34D399", "stroke-width": 2.5 });
    const lab1 = mk("text", { x: cx1, y: 172, "text-anchor": "middle", fill: "#C7CBFF", "font-size": 11, "font-family": "Inter, sans-serif" });
    // right: CE-only drift
    const cx2 = 315;
    mk("circle", { cx: cx2, cy, r: R, fill: "rgba(225,29,72,0.05)", stroke: "#FB7185", "stroke-dasharray": "4 4", "stroke-width": 1.3 });
    mk("text", { x: cx2 + R * 0.74, y: cy - R * 0.74, "text-anchor": "start", fill: "#FDA4AF", "font-size": 10, "font-family": "JetBrains Mono, monospace" }).textContent = "ρ = 1";
    mk("circle", { cx: cx2, cy, r: 5, fill: "#A5B4FC" });
    const trail2 = mk("path", { d: "", fill: "none", stroke: "#FB7185", "stroke-width": 1.6, "stroke-dasharray": "3 3" });
    const dot2 = mk("circle", { r: 6, fill: "#fff", stroke: "#FB7185", "stroke-width": 2.5 });
    const lab2 = mk("text", { x: cx2, y: 172, "text-anchor": "middle", fill: "#C7CBFF", "font-size": 11, "font-family": "Inter, sans-serif" });
    mk("text", { x: cx1, y: 14, "text-anchor": "middle", fill: "#6EE7B7", "font-size": 11, "font-weight": 700, "font-family": "Inter, sans-serif" }).textContent = "DENOISING WAIT-CS";
    mk("text", { x: cx2, y: 14, "text-anchor": "middle", fill: "#FDA4AF", "font-size": 11, "font-weight": 700, "font-family": "Inter, sans-serif" }).textContent = "CE-ONLY";

    // schematic trajectories (only the endpoints are measured: λ ≤ 0.8 → 0.006 in 4 loops; CE-only > 1.05 by loop 16)
    const ang = -0.6;
    const p1 = []; for (let k = 0; k <= 4; k++) { const r = k === 4 ? 0.006 : 0.8 * Math.pow(0.2, k); const a = ang + k * 1.25; p1.push([cx1 + Math.cos(a) * r * R, cy + Math.sin(a) * r * R]); }
    const p2 = []; for (let k = 0; k <= 16; k++) { const r = 1.12 * Math.pow(k / 16, 0.8) + 0.02; const a = 2.3 + k * 0.28; p2.push([cx2 + Math.cos(a) * r * R, cy + Math.sin(a) * r * R]); }
    const T = 6.5;
    let visible = false;
    new IntersectionObserver((e) => { visible = e[0].isIntersecting; if (visible) requestAnimationFrame(frame); }).observe(svg);
    const t0 = performance.now();
    function along(pts, f) {
      const n = pts.length - 1, x = clamp(f, 0, 1) * n, i = Math.min(Math.floor(x), n - 1), t = easeInOut(x - i);
      return { pt: [lerp(pts[i][0], pts[i + 1][0], t), lerp(pts[i][1], pts[i + 1][1], t)], i: Math.min(Math.round(x), n), done: pts.slice(0, i + 1) };
    }
    function frame(now) {
      const t = ((now - t0) / 1000) % T;
      const f = clamp((t - 0.4) / (T - 2), 0, 1);
      const a1 = along(p1, f), a2 = along(p2, f);
      const path = (pts, pt) => "M" + pts.map((q) => q.join(",")).join(" L") + " L" + pt.join(",");
      trail1.setAttribute("d", path(a1.done, a1.pt)); dot1.setAttribute("cx", a1.pt[0]); dot1.setAttribute("cy", a1.pt[1]);
      trail2.setAttribute("d", path(a2.done, a2.pt)); dot2.setAttribute("cx", a2.pt[0]); dot2.setAttribute("cy", a2.pt[1]);
      lab1.textContent = f <= 0 ? "perturb by λ ≤ 0.8" : f >= 1 ? "4 loops → distance ratio 0.006" : `loop ${Math.min(Math.ceil(f * 4), 4)} / 4`;
      lab2.textContent = f >= 1 ? "drifts past 1.05 within 16 loops" : `loop ${Math.min(Math.ceil(f * 16), 16)} / 16`;
      if (visible && !reduceMotion) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  })();

  /* ----------------------------------------------------------------------
     Cross-problem transfer (Denoising Wait-CS only, minimal visual summary)
     ---------------------------------------------------------------------- */
  (function crossProblem() {
    const host = $("#xp-grid");
    if (!host) return;
    const cards = [
      {
        kicker: "Graph, world & sparsity shifts",
        big: "100%",
        sub: "Accuracy at d = 128 across every fixed-world variant",
        rows: [
          ["New supervision graph", 100.0],
          ["New relation world", 100.0],
          ["Sparse 2-hop pairs (k = 4)", 100.0],
        ],
      },
      {
        kicker: "Non-bijective 2D grid navigation",
        big: "0 errors",
        sub: "24 × 25 grid with blocked moves · 360,000 chains",
        rows: [
          ["Depth d = 32", 100.0],
          ["Depth d = 64", 100.0],
          ["Depth d = 128", 100.0],
        ],
      },
      {
        kicker: "Dynamic in-context tables",
        big: "98.5–99.4%",
        sub: "Fresh key–value tables in prompt at d = 128",
        rows: [
          ["8-row table", 98.5],
          ["12-row table", 99.2],
          ["16-row table", 99.4],
        ],
      },
    ];
    host.innerHTML = cards.map((c) => `
      <article class="xp-card">
        <div>
          <div class="xp-card-k">${c.kicker}</div>
          <div class="xp-card-big">${c.big}</div>
          <div class="xp-card-sub">${c.sub}</div>
        </div>
        <div class="xp-list">
          ${c.rows.map(([label, val]) => `
            <div class="xp-row">
              <div class="xp-row-top"><span>${label}</span><span class="xp-v">${val.toFixed(1)}%</span></div>
              <div class="xp-track"><b data-w="${val}"></b></div>
            </div>`).join("")}
        </div>
      </article>`).join("");
    onVisible(host, () => $$(".xp-track b", host).forEach((b, i) => setTimeout(() => (b.style.width = b.dataset.w + "%"), reduceMotion ? 0 : i * 70)), { threshold: 0.25 });
  })();

  /* ----------------------------------------------------------------------
     Copy BibTeX
     ---------------------------------------------------------------------- */
  (function copyBib() {
    const btn = $("#copy-bib"), pre = $("#bibtex");
    if (!btn) return;
    btn.addEventListener("click", async () => {
      const text = pre.textContent;
      let ok = false;
      try { await navigator.clipboard.writeText(text); ok = true; }
      catch (e) {
        const ta = document.createElement("textarea");
        ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select();
        try { ok = document.execCommand("copy"); } catch (e2) { ok = false; }
        ta.remove();
      }
      btn.classList.toggle("done", ok);
      $("span", btn).textContent = ok ? "Copied!" : "Select & copy";
      setTimeout(() => { btn.classList.remove("done"); $("span", btn).textContent = "Copy"; }, 1800);
    });
  })();
})();
