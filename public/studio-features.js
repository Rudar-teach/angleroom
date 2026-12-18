/**
 * AngleRoom Studio Features:
 * - Multi-peak audio analysis + cached waveform envelope for zoomed dual-waveform alignment
 * - Visual flash-frame alignment fallback for muted/noisy clips
 * - Interactive 2D/3D stage floorplan, frustum cones, compass ring, and spatial click helpers
 * - Audio + visual Clap-Slate generator
 */
(function (global) {
  const analysisCache = new Map();

  function computeAzimuth(x, y) {
    const dx = x - 50;
    const dy = 50 - y;
    return Math.round(((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360);
  }

  function angularDiff(a, b) {
    const d = Math.abs(a - b) % 360;
    return d > 180 ? 360 - d : d;
  }

  function azimuthLabel(deg) {
    if (deg == null || !isFinite(deg)) return '';
    const d = ((deg % 360) + 360) % 360;
    if (d >= 135 && d <= 225) return 'Front';
    if (d > 225 && d < 315) return 'Left';
    if (d > 45 && d < 135) return 'Right';
    return 'Behind';
  }

  async function analyzeAudioUrl(url) {
    if (analysisCache.has(url)) return analysisCache.get(url);
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) throw new Error('Web Audio API not supported');
    const ctx = new Ctx();
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('Fetch failed: ' + res.status);
      const buf = await ctx.decodeAudioData(await res.arrayBuffer());
      const ch = buf.getChannelData(0);
      const frame = 1024;
      const hop = 256;
      const energies = [];
      for (let i = 0; i + frame <= ch.length; i += hop) {
        let s = 0;
        for (let j = 0; j < frame; j++) s += ch[i + j] * ch[i + j];
        energies.push(Math.sqrt(s / frame));
      }
      const maxE = Math.max(...energies, 0);
      if (maxE < 0.01) return null;

      const flux = energies.slice(1).map((e, idx) => Math.max(0, e / maxE - energies[idx] / maxE));
      const fmax = Math.max(...flux, 0);
      if (!fmax) return null;

      // First strong onset (matches single-clap precision)
      const firstIdx = flux.findIndex((f) => f > fmax * 0.25);

      // Extract top 3 distinct transient peaks separated by >= 600ms
      const minGapFrames = Math.ceil((0.6 * buf.sampleRate) / hop);
      const ranked = flux
        .map((val, idx) => ({ val, idx }))
        .filter((p) => p.val > fmax * 0.22)
        .sort((a, b) => b.val - a.val);

      const anchors = [];
      for (const cand of ranked) {
        if (anchors.every((a) => Math.abs(a.idx - cand.idx) >= minGapFrames)) {
          anchors.push({
            idx: cand.idx,
            onsetMs: ((cand.idx + 1) * hop) / buf.sampleRate * 1000,
            confidence: Math.round(Math.min(1, cand.val / 0.5) * 100),
          });
        }
        if (anchors.length >= 3) break;
      }

      // Downsample envelope to 600 buckets for fast zoomed waveform drawing
      const buckets = 600;
      const peaks = new Float32Array(buckets);
      const step = Math.max(1, Math.floor(ch.length / buckets));
      for (let b = 0; b < buckets; b++) {
        let peak = 0;
        const start = b * step;
        const end = Math.min(ch.length, start + step);
        for (let k = start; k < end; k += 4) {
          const abs = Math.abs(ch[k]);
          if (abs > peak) peak = abs;
        }
        peaks[b] = peak;
      }

      const result = {
        onsetMs: ((firstIdx + 1) * hop) / buf.sampleRate * 1000,
        confidence: Math.round(Math.min(1, fmax / 0.5) * 100),
        anchors,
        peaks,
        durationSec: buf.duration,
      };
      analysisCache.set(url, result);
      return result;
    } finally {
      await ctx.close();
    }
  }

  function drawWaveform(canvas, analysis, currentTime, duration, markSec, zoom) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = '#070a14';
    ctx.fillRect(0, 0, w, h);

    // Center baseline
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    const dur = duration || (analysis && analysis.durationSec) || 1;
    const z = Math.max(1, Number(zoom) || 1);
    const span = dur / z;
    let winStart = Math.max(0, (currentTime || 0) - span / 2);
    if (winStart + span > dur) winStart = Math.max(0, dur - span);
    const winEnd = winStart + span;

    if (analysis && analysis.peaks) {
      const peaks = analysis.peaks;
      const n = peaks.length;
      ctx.fillStyle = '#60a5fa';
      for (let px = 0; px < w; px++) {
        const t = winStart + (px / w) * span;
        const bIdx = Math.min(n - 1, Math.max(0, Math.floor((t / dur) * n)));
        const amp = Math.max(0.03, peaks[bIdx]);
        const barH = amp * (h - 10);
        ctx.fillRect(px, (h - barH) / 2, 1, barH);
      }
    } else {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '12px sans-serif';
      ctx.fillText('Decoding waveform…', 12, h / 2 + 4);
    }

    // Marked moment flag
    if (markSec != null && markSec >= winStart && markSec <= winEnd) {
      const mx = ((markSec - winStart) / span) * w;
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(mx, 0);
      ctx.lineTo(mx, h);
      ctx.stroke();
    }

    // Current playhead
    if (currentTime != null && currentTime >= winStart && currentTime <= winEnd) {
      const cx = ((currentTime - winStart) / span) * w;
      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, h);
      ctx.stroke();
    }

    return { winStart, span };
  }

  async function detectVisualFlash(url) {
    const v = document.createElement('video');
    v.src = url;
    v.muted = true;
    v.preload = 'auto';
    await new Promise((res, rej) => {
      v.onloadedmetadata = () => res();
      v.onerror = () => rej(new Error('Could not load video for flash detection'));
    });
    const dur = Math.min(v.duration || 0, 60);
    if (!dur) return null;

    const c = document.createElement('canvas');
    c.width = 48;
    c.height = 28;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    const step = 0.12; // ~8.3 fps scan
    const lums = [];

    for (let t = 0.1; t < dur; t += step) {
      await new Promise((res) => {
        const timer = setTimeout(res, 250);
        v.addEventListener('seeked', () => { clearTimeout(timer); res(); }, { once: true });
        v.currentTime = t;
      });
      ctx.drawImage(v, 0, 0, c.width, c.height);
      const data = ctx.getImageData(0, 0, c.width, c.height).data;
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) {
        sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      }
      lums.push({ t, l: sum / (c.width * c.height * 255) });
    }
    if (lums.length < 3) return null;
    let bestJump = 0;
    let bestT = null;
    for (let i = 1; i < lums.length; i++) {
      const jump = lums[i].l - lums[i - 1].l;
      if (jump > bestJump) {
        bestJump = jump;
        bestT = lums[i].t;
      }
    }
    if (bestT == null || bestJump < 0.08) return null;
    return {
      onsetMs: bestT * 1000,
      confidence: Math.round(Math.min(1, bestJump / 0.35) * 100),
    };
  }

  function renderStageFloorplan({ floorplanEl, frustumSvg, pinsEl, angles, activeAngleId, hostAngleId, onSelect, onMove }) {
    if (!floorplanEl || !pinsEl || !frustumSvg) return;
    pinsEl.replaceChildren();
    frustumSvg.replaceChildren();

    const ns = 'http://www.w3.org/2000/svg';
    angles.forEach((a, i) => {
      const x = typeof a.x === 'number' ? a.x : 50;
      const y = typeof a.y === 'number' ? a.y : 85;
      const isActive = a.id === activeAngleId;
      const isHostCam = a.id === hostAngleId;

      // Frustum cone pointing toward stage center (50, 50)
      const dx = 50 - x;
      const dy = 50 - y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const px = -uy;
      const py = ux;
      const coneLen = Math.min(34, len * 0.72);
      const spread = 12;
      const tip1x = x + ux * coneLen + px * spread;
      const tip1y = y + uy * coneLen + py * spread;
      const tip2x = x + ux * coneLen - px * spread;
      const tip2y = y + uy * coneLen - py * spread;

      const poly = document.createElementNS(ns, 'polygon');
      poly.setAttribute('points', `${x},${y} ${tip1x.toFixed(1)},${tip1y.toFixed(1)} ${tip2x.toFixed(1)},${tip2y.toFixed(1)}`);
      poly.setAttribute('fill', isActive ? 'rgba(236, 72, 153, 0.28)' : 'rgba(59, 130, 246, 0.14)');
      poly.setAttribute('stroke', isActive ? 'rgba(236, 72, 153, 0.7)' : 'rgba(148, 163, 184, 0.25)');
      poly.setAttribute('stroke-width', '0.7');
      frustumSvg.appendChild(poly);

      // Draggable camera pin
      const pin = document.createElement('button');
      pin.type = 'button';
      pin.className = 'stage-pin' + (isActive ? ' active' : '') + (isHostCam ? ' host-cam' : '');
      pin.style.left = x + '%';
      pin.style.top = y + '%';
      pin.textContent = String(i + 1);
      pin.title = `${a.name} (${azimuthLabel(a.azimuth)} · ${a.azimuth ?? computeAzimuth(x, y)}°)`;
      pin.setAttribute('aria-label', `Camera ${i + 1}: ${a.name}`);

      let dragged = false;
      pin.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        pin.setPointerCapture(e.pointerId);
        dragged = false;
        const rect = floorplanEl.getBoundingClientRect();
        const startX = e.clientX;
        const startY = e.clientY;
        const move = (mv) => {
          if (Math.hypot(mv.clientX - startX, mv.clientY - startY) > 4) dragged = true;
          const nx = Math.max(6, Math.min(94, ((mv.clientX - rect.left) / rect.width) * 100));
          const ny = Math.max(6, Math.min(94, ((mv.clientY - rect.top) / rect.height) * 100));
          pin.style.left = nx + '%';
          pin.style.top = ny + '%';
        };
        const up = (upEv) => {
          pin.removeEventListener('pointermove', move);
          pin.removeEventListener('pointerup', up);
          if (dragged && onMove) {
            const nx = Math.max(6, Math.min(94, ((upEv.clientX - rect.left) / rect.width) * 100));
            const ny = Math.max(6, Math.min(94, ((upEv.clientY - rect.top) / rect.height) * 100));
            onMove(a.id, nx, ny);
          } else if (onSelect) {
            onSelect(a.id);
          }
        };
        pin.addEventListener('pointermove', move);
        pin.addEventListener('pointerup', up);
      });

      pinsEl.appendChild(pin);
    });
  }

  function findAngleByCompass(angles, targetAzimuth) {
    if (!angles.length) return null;
    let best = angles[0];
    let bestDiff = Infinity;
    angles.forEach((a) => {
      const az = typeof a.azimuth === 'number' ? a.azimuth : computeAzimuth(a.x ?? 50, a.y ?? 85);
      const d = angularDiff(az, targetAzimuth);
      if (d < bestDiff) {
        bestDiff = d;
        best = a;
      }
    });
    return best;
  }

  function findAdjacentAngle(angles, activeAngleId, direction) {
    if (angles.length < 2) return null;
    const sorted = [...angles].sort((a, b) => (a.azimuth ?? 0) - (b.azimuth ?? 0));
    const idx = sorted.findIndex((a) => a.id === activeAngleId);
    if (idx < 0) return sorted[0];
    const step = direction === 'right' ? 1 : -1;
    return sorted[(idx + step + sorted.length) % sorted.length];
  }

  async function triggerClapSlate(countEl, innerEl, triggerBtn) {
    if (triggerBtn) triggerBtn.disabled = true;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = Ctx ? new Ctx() : null;
    try {
      for (const label of ['3', '2', '1']) {
        countEl.textContent = label;
        if (ctx) {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.frequency.value = 520;
          g.gain.setValueAtTime(0.18, ctx.currentTime);
          g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.09);
          osc.connect(g).connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + 0.1);
        }
        await new Promise((r) => setTimeout(r, 700));
      }

      // Visual flash + loud 1 kHz sync chirp + percussive clap
      countEl.textContent = 'CLAP!';
      innerEl.classList.add('slate-flash');
      if (ctx) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.frequency.value = 1000;
        g.gain.setValueAtTime(0.7, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
        osc.connect(g).connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.17);
      }
      await new Promise((r) => setTimeout(r, 320));
      innerEl.classList.remove('slate-flash');
      countEl.textContent = 'Synced!';
    } finally {
      if (ctx) await ctx.close().catch(() => {});
      if (triggerBtn) triggerBtn.disabled = false;
    }
  }

  global.AngleStudio = {
    computeAzimuth,
    azimuthLabel,
    analyzeAudioUrl,
    drawWaveform,
    detectVisualFlash,
    renderStageFloorplan,
    findAngleByCompass,
    findAdjacentAngle,
    triggerClapSlate,
  };
})(window);
