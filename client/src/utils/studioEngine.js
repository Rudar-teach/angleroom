const analysisCache = new Map();

export function formatTime(t) {
  if (!t || !isFinite(t)) return '0:00';
  return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
}

export function computeAzimuth(x, y) {
  const dx = x - 50;
  const dy = 50 - y;
  return Math.round(((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360);
}

export function angularDiff(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

export function azimuthLabel(deg) {
  if (deg == null || !isFinite(deg)) return '';
  const d = ((deg % 360) + 360) % 360;
  if (d >= 135 && d <= 225) return 'Front';
  if (d > 225 && d < 315) return 'Left';
  if (d > 45 && d < 135) return 'Right';
  return 'Behind';
}

export async function analyzeAudioUrl(url) {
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

    const firstIdx = flux.findIndex((f) => f > fmax * 0.25);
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

export function drawWaveform(canvas, analysis, currentTime, duration, markSec, zoom) {
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = '#060814';
  ctx.fillRect(0, 0, w, h);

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
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, '#60a5fa');
    grad.addColorStop(0.5, '#a855f7');
    grad.addColorStop(1, '#ec4899');
    ctx.fillStyle = grad;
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

  if (markSec != null && markSec >= winStart && markSec <= winEnd) {
    const mx = ((markSec - winStart) / span) * w;
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(mx, 0);
    ctx.lineTo(mx, h);
    ctx.stroke();
  }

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

export async function detectVisualFlash(url) {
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
  const step = 0.12;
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

export function findAngleByCompass(angles, targetAzimuth) {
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

export function findAdjacentAngle(angles, activeAngleId, direction) {
  if (angles.length < 2) return null;
  const sorted = [...angles].sort((a, b) => (a.azimuth ?? 0) - (b.azimuth ?? 0));
  const idx = sorted.findIndex((a) => a.id === activeAngleId);
  if (idx < 0) return sorted[0];
  const step = direction === 'right' ? 1 : -1;
  return sorted[(idx + step + sorted.length) % sorted.length];
}
