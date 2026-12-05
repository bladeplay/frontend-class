/* =========================================================================
   MODULE 3: CINEMATIC 2D/3D SPECTRUM & SPACETIME ENGINE (js/audio/visualizer.js)
   ========================================================================= */

const vizThemes = {
  gilbert:  { primary: '#b8860b', secondary: '#8b0000', accent: '#ffd700', bgGlow: 'rgba(184, 134, 11, 0.22)' },
  chimera:  { primary: '#ff1a1a', secondary: '#5a5552', accent: '#ff4d4d', bgGlow: 'rgba(255, 26, 26, 0.25)' },
  sin:      { primary: '#00e5ff', secondary: '#3b4a37', accent: '#80f2ff', bgGlow: 'rgba(0, 229, 255, 0.25)' },
  'd-zero': { primary: '#ff6600', secondary: '#384252', accent: '#ff9933', bgGlow: 'rgba(255, 102, 0, 0.25)' }
};
const vizModesList = ['wave', 'bars', 'tunnel', 'golden', 'circle', 'spokes', 'helix', 'cube', 'gravity', 'spacetime'];
const vizState = { isListening: false, theme: 'gilbert', mode: localStorage.getItem('vizMode') || 'wave', fftSize: 2048 };
const CAMERA = { fov: 240, pitch: 0.35, yaw: 0, zOffset: 280 };
const audioMetrics = { bass: 0, mids: 0, treble: 0, rms: 0 };

let vizAudioCtx = null, vizAnalyserNode = null, vizMicStream = null, vizAnimationFrameId = null, timeData = null, freqData = null;

const vizCanvas = document.getElementById('vizCanvas'), vizCtx = vizCanvas ? vizCanvas.getContext('2d') : null;
const vizCanvasBox = document.getElementById('vizSquareWrapper') || document.querySelector('.viz-rectangle-wrapper');

const NUM_BARS = 40, barPeaks = new Float32Array(NUM_BARS), barVel = new Float32Array(NUM_BARS);
let tunnelGates = [], goldenSeeds = [], goldenAngle = 0, seedCount = 0, globalTime = 0;

// Sacred Geometry & High-Fidelity Envelope State
const PHI = (1 + Math.sqrt(5)) / 2;
const GOLDEN_ANGLE = Math.PI * 2 * (1 - 1 / PHI);
const LOG_PHI = Math.log(PHI) / (Math.PI / 2);

// Smooth Interpolation Buffers to Prevent Motion Jitter
let sBass = 0, sMid = 0, sHigh = 0, sRms = 0;
let phiPhase = 0, phiSmoothBass = 0, phiSmoothMid = 0, phiSmoothHigh = 0, phiGate = 0, phiNodesCount = 210;

// Bounded 3D Gravity Accretion Disk Particle Buffer
const gravityParticles = Array.from({ length: 90 }, (_, i) => {
  const theta = (i / 90) * Math.PI * 2, r = 16 + (i % 6) * 8;
  return { x: Math.cos(theta) * r, y: ((i % 5) - 2) * 2, z: Math.sin(theta) * r, vx: -Math.sin(theta) * 1.0, vy: 0, vz: Math.cos(theta) * 1.0 };
});

const CUBE_UNIT = Array.from({ length: 8 }, (_, i) => [i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1]);
const CUBE_EDGES = [[0,1],[1,3],[3,2],[2,0],[4,5],[5,7],[7,6],[6,4],[0,4],[1,5],[2,6],[3,7]];

const toHex = (n) => Math.round(Math.min(1, Math.max(0, n)) * 255).toString(16).padStart(2, '0');

function drawLine(x1, y1, x2, y2, color, width = 1, alpha = 1) {
  vizCtx.globalAlpha = alpha; vizCtx.strokeStyle = color; vizCtx.lineWidth = width;
  vizCtx.beginPath(); vizCtx.moveTo(x1, y1); vizCtx.lineTo(x2, y2); vizCtx.stroke();
}

function drawDot(x, y, r, color, alpha = 1) {
  vizCtx.globalAlpha = alpha; vizCtx.fillStyle = color;
  vizCtx.beginPath(); vizCtx.arc(x, y, Math.max(0.5, r), 0, Math.PI * 2); vizCtx.fill();
}

function analyzeAudioSpectra(len) {
  const avg = (s, e) => {
    let sum = 0; for (let i = s; i < e; i++) sum += freqData[i]; return (sum / (e - s)) / 255;
  };
  audioMetrics.bass = avg(0, 12); audioMetrics.mids = avg(12, 90); audioMetrics.treble = avg(90, 260);
  let rmsSum = 0; for (let i = 0; i < len; i++) { const v = (timeData[i] - 128) / 128; rmsSum += v * v; }
  audioMetrics.rms = Math.sqrt(rmsSum / len);

  // Smooth out envelopes across all visualizers
  sBass += (audioMetrics.bass - sBass) * (audioMetrics.bass > sBass ? 0.35 : 0.1);
  sMid += (audioMetrics.mids - sMid) * 0.15;
  sHigh += (audioMetrics.treble - sHigh) * 0.22;
  sRms += (audioMetrics.rms - sRms) * 0.25;
}

function project3D(x, y, z, cx, cy) {
  const cyaw = Math.cos(CAMERA.yaw), syaw = Math.sin(CAMERA.yaw);
  const cpitch = Math.cos(CAMERA.pitch), spitch = Math.sin(CAMERA.pitch);
  const x1 = x * cyaw + z * syaw, z1 = -x * syaw + z * cyaw;
  const y2 = y * cpitch - z1 * spitch, z2 = y * spitch + z1 * cpitch + CAMERA.zOffset;
  if (z2 <= 15) return null;
  const scale = CAMERA.fov / z2;
  return { x: cx + x1 * scale * 1.35, y: cy + y2 * scale, scale, z: z2, alpha: Math.min(1, Math.max(0.1, 1 - (z2 - 90) / 540)) };
}

function switchVizMode(mode) {
  if (!vizModesList.includes(mode)) mode = 'wave';
  vizState.mode = mode; localStorage.setItem('vizMode', mode);
  const select = document.getElementById('vizModeSelect'), badge = document.getElementById('vizModeBadge');
  if (select) select.value = mode;
  const is3D = ['circle', 'spokes', 'helix', 'cube', 'gravity', 'spacetime'].includes(mode);
  if (badge) badge.textContent = `SCOPE: ${mode.toUpperCase()} ${is3D ? '(3D)' : '(2D)'}`;
}

function resizeVizCanvas() {
  if (!vizCanvasBox || !vizCanvas || !vizCtx) return;
  const { width, height } = vizCanvasBox.getBoundingClientRect();
  if (!width || !height) return;
  const dpr = window.devicePixelRatio || 1;
  vizCanvas.width = width * dpr; vizCanvas.height = height * dpr;
  vizCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

window.addEventListener('resize', resizeVizCanvas);

// Automatic Startup Function
async function startVisualizerEngine() {
  if (vizState.isListening) return;
  try {
    vizAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
    vizMicStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false } });
    const source = vizAudioCtx.createMediaStreamSource(vizMicStream), gain = vizAudioCtx.createGain();
    vizAnalyserNode = vizAudioCtx.createAnalyser(); vizAnalyserNode.fftSize = vizState.fftSize;
    gain.gain.value = 5.0; source.connect(gain); gain.connect(vizAnalyserNode);
    const len = vizAnalyserNode.frequencyBinCount; timeData = new Uint8Array(len); freqData = new Uint8Array(len);
    vizState.isListening = true; 
    document.getElementById('vizPlaceholder')?.classList.add('hidden');
    if (document.getElementById('vizPlaceholder')) {
      document.getElementById('vizPlaceholder').style.display = 'none';
    }
    resizeVizCanvas(); 
    drawIntegratedVisualizer();
  } catch (err) { 
    console.error("Visualizer Error or Mic Access Denied:", err); 
    stopVisualizerEngine(); 
  }
}

function stopVisualizerEngine() {
  vizMicStream?.getTracks().forEach(t => t.stop()); vizAudioCtx?.close().catch(() => {});
  vizMicStream = vizAudioCtx = null; vizState.isListening = false;
  if (document.getElementById('vizPlaceholder')) {
    document.getElementById('vizPlaceholder').style.display = 'flex';
  }
  if (vizAnimationFrameId) cancelAnimationFrame(vizAnimationFrameId);
  if (vizCanvas && vizCtx) vizCtx.clearRect(0, 0, vizCanvas.width, vizCanvas.height);
}

function renderTacticalGraticule(w, h, theme) {
  const cx = w / 2, cy = h / 2;
  vizCtx.strokeStyle = 'rgba(255, 255, 255, 0.035)'; vizCtx.lineWidth = 1; vizCtx.beginPath();
  for (let x = cx % 24; x < w; x += 24) { vizCtx.moveTo(x, 0); vizCtx.lineTo(x, h); }
  for (let y = cy % 24; y < h; y += 24) { vizCtx.moveTo(0, y); vizCtx.lineTo(w, y); }
  vizCtx.stroke();
  drawLine(cx - 8, cy, cx + 8, cy, `${theme.primary}55`); drawLine(cx, cy - 8, cx, cy + 8, `${theme.primary}55`);
  vizCtx.font = "6px monospace"; vizCtx.fillStyle = `${theme.primary}aa`;
  vizCtx.fillText(`SIG ${Math.round(20 * Math.log10(Math.max(0.0001, sRms)))}dB`, 8, 12);
}

const RENDERERS = {
  wave(w, h, len, theme) {
    const slice = w / len; vizCtx.setLineDash([4, 4]); drawLine(0, h / 2, w, h / 2, 'rgba(255,255,255,0.07)'); vizCtx.setLineDash([]);
    vizCtx.beginPath();
    for (let i = 0; i < len; i += 2) {
      const x = i * slice, y = (timeData[i] / 128.0) * (h / 2);
      i === 0 ? vizCtx.moveTo(x, y) : vizCtx.lineTo(x, y);
    }
    vizCtx.lineTo(w, h); vizCtx.lineTo(0, h); vizCtx.closePath();
    const grad = vizCtx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, theme.bgGlow); grad.addColorStop(1, 'transparent');
    vizCtx.fillStyle = grad; vizCtx.globalAlpha = 0.5; vizCtx.fill();

    vizCtx.beginPath();
    for (let i = 0; i < len; i++) {
      const x = i * slice, y = (timeData[i] / 128.0) * (h / 2);
      i === 0 ? vizCtx.moveTo(x, y) : vizCtx.lineTo(x, y);
    }
    vizCtx.lineWidth = 2.0 + sBass * 2.0; vizCtx.strokeStyle = theme.primary;
    vizCtx.shadowBlur = 14 + sMid * 12; vizCtx.shadowColor = theme.primary;
    vizCtx.stroke();
    vizCtx.shadowBlur = 0;
  },
  bars(w, h, len, theme) {
    const half = NUM_BARS / 2, midX = w / 2, gap = 2.5, bw = Math.max(2, (midX - (half - 1) * gap - 6) / half), step = Math.max(1, Math.floor((len * 0.6) / half));
    for (let i = 0; i < half; i++) {
      const bh = Math.max(4, (freqData[i * step] / 255) * (h * 0.88));
      barVel[i] = bh >= barPeaks[i] ? 0 : barVel[i] + 0.55; barPeaks[i] = bh >= barPeaks[i] ? bh : Math.max(4, barPeaks[i] - barVel[i]);
      const rx = midX + i * (bw + gap) + 2, lx = midX - i * (bw + gap) - bw - 2, segs = Math.floor(bh / 4.5);
      
      vizCtx.shadowBlur = sBass > 0.4 ? 6 : 0; vizCtx.shadowColor = theme.accent;
      for (let s = 0; s < segs; s++) {
        const sy = h - s * 4.5 - 5, ratio = s / (h / 4.5);
        vizCtx.fillStyle = ratio > 0.65 ? theme.accent : ratio > 0.35 ? theme.primary : theme.secondary;
        vizCtx.fillRect(rx, sy, bw, 3); vizCtx.fillRect(lx, sy, bw, 3);
      }
      vizCtx.fillStyle = '#ffffff'; 
      vizCtx.fillRect(rx, h - barPeaks[i] - 4, bw, 1.5); vizCtx.fillRect(lx, h - barPeaks[i] - 4, bw, 1.5);
      vizCtx.shadowBlur = 0;
    }
  },
  tunnel(w, h, len, theme) {
    const cx = w / 2, cy = h / 2;
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) drawLine(cx, cy, cx + Math.cos(a) * w, cy + Math.sin(a) * h, 'rgba(255,255,255,0.035)');
    if (tunnelGates.length < 28 && Math.random() < 0.42 + sBass * 0.5) tunnelGates.push({ z: 1, rot: globalTime * 0.35 });
    for (let i = tunnelGates.length - 1; i >= 0; i--) {
      const g = tunnelGates[i]; if ((g.z -= 0.012 * (1 + sBass * 2.5)) <= 0) { tunnelGates.splice(i, 1); continue; }
      const s = 1 / g.z, gw = w * 0.72 * s, gh = h * 0.72 * s;
      vizCtx.save(); vizCtx.translate(cx, cy); vizCtx.rotate(g.rot);
      vizCtx.strokeStyle = `${theme.primary}${toHex(Math.sin(g.z * Math.PI))}`; vizCtx.lineWidth = Math.min(3, s);
      vizCtx.shadowBlur = sBass > 0.5 ? 8 : 0; vizCtx.shadowColor = theme.primary;
      vizCtx.strokeRect(-gw / 2, -gh / 2, gw, gh); vizCtx.restore();
    }
  },
  golden(w, h, len, theme) {
    const cx = w / 2, cy = h / 2, maxR = Math.min(w, h) * 0.46, aspectX = 1.25;
    const instantSig = Math.min(1, (audioMetrics.bass * 1.6 + audioMetrics.mids * 1.4 + audioMetrics.treble) * 1.5);
    phiGate += (instantSig - phiGate) * (instantSig > phiGate ? 0.35 : 0.08);

    const targetN = Math.round(160 + sMid * 70 + sHigh * 40);
    phiNodesCount = Math.round(phiNodesCount + (targetN - phiNodesCount) * 0.08);
    const tension = 0.52 + sBass * 0.42;
    const curAngle = GOLDEN_ANGLE + (sBass * 0.0008) * sMid * tension;
    phiPhase += (0.0045 + sBass * 0.015) * (0.7 + tension * 0.5);

    vizCtx.save(); vizCtx.translate(cx, cy); vizCtx.globalCompositeOperation = 'lighter';

    const grad = vizCtx.createRadialGradient(0, 0, 1, 0, 0, maxR * (0.45 + sBass * 0.35));
    grad.addColorStop(0, `${theme.primary}${toHex(0.16 + sBass * 0.22)}`);
    grad.addColorStop(0.6, `${theme.secondary}${toHex(0.05 + sMid * 0.08)}`);
    grad.addColorStop(1, 'transparent');
    vizCtx.fillStyle = grad; vizCtx.beginPath(); vizCtx.arc(0, 0, maxR * 1.2, 0, Math.PI * 2); vizCtx.fill();

    vizCtx.beginPath();
    for (let i = 0; i <= 180; i++) {
      const pct = i / 180, th = pct * Math.PI * 7.5 - phiPhase * 1.5;
      const baseR = 1.8 * Math.exp(LOG_PHI * (pct * Math.PI * 7.5));
      if (baseR > maxR * 1.18) break;
      const wave = (timeData[Math.floor(pct * 128)] - 128) / 128;
      const r = baseR + wave * 10 * tension * (0.5 + sBass * 0.5);
      const x = r * Math.cos(th) * aspectX, y = r * Math.sin(th);
      i === 0 ? vizCtx.moveTo(x, y) : vizCtx.lineTo(x, y);
    }
    vizCtx.strokeStyle = `${theme.primary}${toHex(0.35 + sMid * 0.35)}`; vizCtx.lineWidth = 1.0 + sBass * 1.2; vizCtx.stroke();

    const N = phiNodesCount, nodes = new Array(N);
    for (let i = 0; i < N; i++) {
      const norm = i / N, bin = Math.floor(norm * 160), prime = i % 13 === 0;
      const e = freqData[bin] / 255;
      const r = Math.sqrt(norm) * maxR + e * 14 * tension;
      const th = i * curAngle - phiPhase * 0.5;
      nodes[i] = { x: r * Math.cos(th) * aspectX, y: r * Math.sin(th), r, th, e, norm, prime };
    }

    if (phiGate > 0.02) {
      const gate = Math.max(0.08, 0.22 - tension * 0.14), lw = 0.65 + sBass * 0.5;
      for (let i = 0; i < N; i++) {
        const n1 = nodes[i]; if (n1.e <= gate) continue;
        if (i + 13 < N) {
          const a = Math.min(0.68, (n1.e - gate) * 1.35 * phiGate);
          if (a > 0.02) drawLine(n1.x, n1.y, nodes[i + 13].x, nodes[i + 13].y, theme.primary, lw, a);
        }
        if (i + 21 < N && n1.e > gate + 0.1) {
          const a = Math.min(0.48, (n1.e - gate) * 0.95 * phiGate);
          if (a > 0.02) drawLine(n1.x, n1.y, nodes[i + 21].x, nodes[i + 21].y, theme.secondary, lw, a);
        }
        if (i + 8 < N && n1.norm < 0.45 && sBass > 0.2) {
          const a = Math.min(0.42, sBass * 0.65 * (1 - n1.norm) * phiGate);
          if (a > 0.02) drawLine(n1.x, n1.y, nodes[i + 8].x, nodes[i + 8].y, theme.accent, lw, a * 0.6);
        }
      }
    }

    for (let i = 0; i < N; i++) {
      const n = nodes[i], sz = 0.8 + n.e * 2.2 + (n.prime ? 0.5 : 0);
      const alpha = Math.min(1, 0.16 + (n.prime ? 0.45 : 0.14) + n.e * 0.38);
      if (n.prime && n.e > 0.18) {
        const tailLen = (0.06 + sMid * 0.14) * (1 - n.norm * 0.4);
        vizCtx.globalAlpha = alpha * 0.45; vizCtx.strokeStyle = theme.primary; vizCtx.lineWidth = sz * 0.6;
        vizCtx.beginPath(); vizCtx.ellipse(0, 0, n.r * aspectX, n.r, 0, n.th, n.th + tailLen); vizCtx.stroke();
      }
      drawDot(n.x, n.y, sz, n.e > 0.6 ? '#ffffff' : n.prime ? theme.accent : theme.primary, alpha);
    }
    vizCtx.restore();
  },
  circle(w, h, len, theme) {
    const cx = w / 2, cy = h / 2, baseR = 52 + sBass * 14, segs = 56;
    vizCtx.save();
    vizCtx.translate(cx, cy);
    vizCtx.rotate(globalTime * 0.4);
    vizCtx.strokeStyle = `${theme.secondary}44`; vizCtx.lineWidth = 1;
    vizCtx.beginPath(); vizCtx.arc(0, 0, baseR + 24, 0, Math.PI * 2); vizCtx.stroke();
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 6) {
      drawLine(Math.cos(a) * (baseR + 21), Math.sin(a) * (baseR + 21), Math.cos(a) * (baseR + 27), Math.sin(a) * (baseR + 27), `${theme.secondary}66`, 1);
    }
    vizCtx.restore();

    vizCtx.beginPath();
    for (let i = 0; i <= segs; i++) {
      const t = (i / segs) * Math.PI * 2, mag = freqData[(i * 6) % len] / 255, r = baseR + mag * 36;
      const p = project3D(Math.cos(t) * r, Math.sin(t * 3 + globalTime) * mag * 12, Math.sin(t) * r, cx, cy);
      if (p) i === 0 ? vizCtx.moveTo(p.x, p.y) : vizCtx.lineTo(p.x, p.y);
    }
    vizCtx.lineWidth = 2.2 + sBass * 1.5; vizCtx.strokeStyle = theme.primary;
    vizCtx.shadowBlur = 10 + sMid * 12; vizCtx.shadowColor = theme.primary;
    vizCtx.stroke();
    vizCtx.shadowBlur = 0;

    for (let a = 0; a < Math.PI * 2; a += Math.PI / 2) {
      const rot = a - globalTime * 0.8;
      const bp = project3D(Math.cos(rot) * (baseR + 24), 0, Math.sin(rot) * (baseR + 24), cx, cy);
      if (bp) drawDot(bp.x, bp.y, 2.5 * bp.scale, sHigh > 0.4 ? '#ffffff' : theme.accent, bp.alpha);
    }
  },
  spokes(w, h, len, theme) {
    const cx = w / 2, cy = h / 2, num = 56;
    const spikes = [];
    for (let i = 0; i < num; i++) {
      const mag = freqData[(i * 8) % len] / 255, y = 1 - (i / (num - 1)) * 2;
      const rY = Math.sqrt(1 - y * y), t = i * 2.39996 + globalTime * 0.2;
      const x = Math.cos(t) * rY, z = Math.sin(t) * rY;
      const peakR = 14 + mag * 78 * (1 + sBass * 0.85);
      
      const p1 = project3D(x * 12, y * 12, z * 12, cx, cy);
      const p2 = project3D(x * peakR, y * peakR, z * peakR, cx, cy);
      if (p1 && p2) spikes.push({ p1, p2, mag, z: p2.z });
    }
    spikes.sort((a, b) => b.z - a.z);
    for (const s of spikes) {
      const strokeCol = s.mag > 0.4 ? theme.primary : theme.secondary;
      drawLine(s.p1.x, s.p1.y, s.p2.x, s.p2.y, strokeCol, Math.max(0.8, 3.2 * s.p2.scale), s.p2.alpha);
      if (s.mag > 0.35) {
        vizCtx.shadowBlur = 6 + s.mag * 8; vizCtx.shadowColor = theme.accent;
        drawDot(s.p2.x, s.p2.y, (1.6 + s.mag * 2.2) * s.p2.scale, '#ffffff', s.p2.alpha);
        vizCtx.shadowBlur = 0;
      }
    }
  },
  helix(w, h, len, theme) {
    const cx = w / 2, cy = h / 2, nodes = 38, r = 38 + sBass * 20;
    const ptsA = [], ptsB = [];
    for (let i = 0; i < nodes; i++) {
      const norm = i / (nodes - 1), y = (norm - 0.5) * 160;
      const t = norm * Math.PI * 4.6 + globalTime * 2.4, mag = freqData[(i * 10) % len] / 255;
      const pA = project3D(Math.cos(t) * r, y, Math.sin(t) * r, cx, cy);
      const pB = project3D(Math.cos(t + Math.PI) * r, y, Math.sin(t + Math.PI) * r, cx, cy);
      if (pA && pB) {
        ptsA.push({ p: pA, mag }); ptsB.push({ p: pB, mag });
        if (i % 2 === 0) {
          drawLine(pA.x, pA.y, pB.x, pB.y, theme.accent, 1 + sHigh * 1.5, pA.alpha * (0.35 + mag * 0.55));
        }
      }
    }
    vizCtx.shadowBlur = sMid * 8; vizCtx.shadowColor = theme.primary;
    for (let i = 0; i < ptsA.length - 1; i++) {
      drawLine(ptsA[i].p.x, ptsA[i].p.y, ptsA[i+1].p.x, ptsA[i+1].p.y, theme.primary, 2.2 + sBass * 1.2, ptsA[i].p.alpha);
      drawLine(ptsB[i].p.x, ptsB[i].p.y, ptsB[i+1].p.x, ptsB[i+1].p.y, theme.secondary, 2.2 + sBass * 1.2, ptsB[i].p.alpha);
    }
    vizCtx.shadowBlur = 0;
    for (let i = 0; i < ptsA.length; i++) {
      const nA = ptsA[i], nB = ptsB[i];
      drawDot(nA.p.x, nA.p.y, (1.8 + nA.mag * 3.5) * nA.p.scale, nA.mag > 0.4 ? '#ffffff' : theme.primary, nA.p.alpha);
      drawDot(nB.p.x, nB.p.y, (1.8 + nB.mag * 3.5) * nB.p.scale, nB.mag > 0.4 ? '#ffffff' : theme.secondary, nB.p.alpha);
    }
  },
  cube(w, h, len, theme) {
    const cx = w / 2, cy = h / 2;
    const outS = 46 + sBass * 32, inS = outS * (0.50 + sMid * 0.10);
    const cosI = Math.cos(globalTime * 1.2), sinI = Math.sin(globalTime * 1.2);
    const outPts = CUBE_UNIT.map(([x, y, z]) => project3D(x * outS, y * outS, z * outS, cx, cy));
    const inPts = CUBE_UNIT.map(([x, y, z]) => project3D((x * cosI - z * sinI) * inS, y * inS, (x * sinI + z * cosI) * inS, cx, cy));

    vizCtx.shadowBlur = sBass * 14; vizCtx.shadowColor = theme.primary;
    for (const [s, e] of CUBE_EDGES) {
      if (outPts[s] && outPts[e]) drawLine(outPts[s].x, outPts[s].y, outPts[e].x, outPts[e].y, theme.primary, 1.8 + sBass * 1.2, outPts[s].alpha);
      if (inPts[s] && inPts[e]) drawLine(inPts[s].x, inPts[s].y, inPts[e].x, inPts[e].y, theme.accent, 1.2 + sHigh * 1.0, inPts[s].alpha);
    }
    vizCtx.shadowBlur = 0;
    for (let i = 0; i < 8; i++) {
      if (outPts[i] && inPts[i]) drawLine(outPts[i].x, outPts[i].y, inPts[i].x, inPts[i].y, `${theme.secondary}88`, 0.8 + sRms * 1.5);
    }
  },
  gravity(w, h, len, theme) {
    const cx = w / 2, cy = h / 2, MAX_ORBIT_R = 64, MIN_ORBIT_R = 14;
    const coreP = project3D(0, 0, 0, cx, cy);
    if (coreP) {
      vizCtx.shadowBlur = 15 + sBass * 24; vizCtx.shadowColor = theme.primary;
      drawDot(coreP.x, coreP.y, (8 + sBass * 18) * coreP.scale, theme.primary, 0.85);
      drawDot(coreP.x, coreP.y, (3.5 + sMid * 8) * coreP.scale, '#ffffff', 0.95);
      vizCtx.shadowBlur = 0;
    }
    for (let i = 0; i < gravityParticles.length; i++) {
      const p = gravityParticles[i], mag = freqData[(i * 6) % len] / 255, dist = Math.hypot(p.x, p.y, p.z) || 1;
      const targetR = 22 + (i % 5) * 7 + sBass * 14, radialError = dist - targetR, springPull = -radialError * 0.035;
      p.vx += (p.x / dist) * springPull; 
      p.vy += (p.y / dist) * springPull - p.y * 0.04;
      p.vz += (p.z / dist) * springPull;
      const swirlSpeed = 0.08 + sMid * 0.14; p.vx += (-p.z / dist) * swirlSpeed; p.vz += (p.x / dist) * swirlSpeed;
      p.vx *= 0.92; p.vy *= 0.90; p.vz *= 0.92; p.x += p.vx; p.y += p.vy; p.z += p.vz;
      const newDist = Math.hypot(p.x, p.y, p.z) || 1;
      if (newDist > MAX_ORBIT_R) {
        const scale = MAX_ORBIT_R / newDist; p.x *= scale; p.y *= scale; p.z *= scale; p.vx *= -0.5; p.vz *= -0.5;
      } else if (newDist < MIN_ORBIT_R) {
        const scale = MIN_ORBIT_R / newDist; p.x *= scale; p.y *= scale; p.z *= scale;
      }
      p.y = Math.max(-28, Math.min(28, p.y));
      const proj = project3D(p.x, p.y, p.z, cx, cy);
      if (proj) {
        const sx = Math.max(6, Math.min(w - 6, proj.x)), sy = Math.max(6, Math.min(h - 6, proj.y));
        const r = (1.3 + mag * 3.2) * proj.scale;
        drawDot(sx, sy, r, mag > 0.45 ? '#ffffff' : (i % 2 ? theme.primary : theme.accent), proj.alpha);
      }
    }
  },
  spacetime(w, h, len, theme) {
    const cx = w / 2, cy = h / 2, N = 11, spacing = 20, half = (N - 1) / 2, pts = new Array(N * N);
    const wellDepth = 16 + sBass * 78 + sRms * 38;
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const x = (c - half) * spacing, z = (r - half) * spacing, dist = Math.hypot(x, z);
        const funnel = wellDepth / (1 + (dist * dist) / 1400);
        const ripple = Math.sin(dist * 0.085 - globalTime * 4.2) * (sMid * 12);
        pts[r * N + c] = { proj: project3D(x, -18 + funnel + ripple, z, cx, cy), funnel };
      }
    }
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const idx = r * N + c, cur = pts[idx]; if (!cur.proj) continue;
        const strokeCol = (Math.min(1, cur.funnel / 50) > 0.55) ? theme.accent : theme.primary;
        if (c < N - 1 && pts[idx + 1].proj) {
          drawLine(cur.proj.x, cur.proj.y, pts[idx + 1].proj.x, pts[idx + 1].proj.y, strokeCol, 0.9 + sBass * 0.6, cur.proj.alpha * 0.85);
        }
        if (r < N - 1 && pts[idx + N].proj) {
          drawLine(cur.proj.x, cur.proj.y, pts[idx + N].proj.x, pts[idx + N].proj.y, strokeCol, 0.9 + sBass * 0.6, cur.proj.alpha * 0.85);
        }
      }
    }
    const centerWell = pts[Math.floor(half) * N + Math.floor(half)];
    if (centerWell?.proj) {
      vizCtx.shadowBlur = 12 + sBass * 18; vizCtx.shadowColor = theme.accent;
      drawDot(centerWell.proj.x, centerWell.proj.y - 4 * centerWell.proj.scale, (3.2 + sBass * 4.2) * centerWell.proj.scale, '#ffffff', 0.95);
      vizCtx.shadowBlur = 0;
    }
  }
};

function drawIntegratedVisualizer() {
  if (!vizState.isListening || !vizCanvas || !vizCtx) return;
  vizAnimationFrameId = requestAnimationFrame(drawIntegratedVisualizer); globalTime += 0.016;
  const dpr = window.devicePixelRatio || 1, w = vizCanvas.width / dpr, h = vizCanvas.height / dpr, len = vizAnalyserNode.frequencyBinCount;
  vizAnalyserNode.getByteTimeDomainData(timeData); vizAnalyserNode.getByteFrequencyData(freqData); analyzeAudioSpectra(len);
  
  CAMERA.yaw += 0.008 + sBass * 0.038; CAMERA.pitch = 0.35 + Math.sin(globalTime * 0.55) * 0.12;
  vizCtx.fillStyle = 'rgba(7, 8, 10, 0.40)'; vizCtx.fillRect(0, 0, w, h);
  
  const theme = vizThemes[vizState.theme] || vizThemes.gilbert; renderTacticalGraticule(w, h, theme);
  vizCtx.save(); (RENDERERS[vizState.mode] || RENDERERS.wave)(w, h, len, theme); vizCtx.restore();
}

// ----------------- AUTO-START INTEGRATION -----------------
// Automatically kick off mic stream & audio visual rendering on DOM Content Load.
document.addEventListener("DOMContentLoaded", () => {
  // Try to start visualizer automatically on load
  startVisualizerEngine();

  // Safeguard: click anywhere inside the app layout to unlock context if browser policy blocks autoplay audio
  document.querySelector('.app-layout')?.addEventListener('click', () => {
    if (vizAudioCtx && vizAudioCtx.state === 'suspended') {
      vizAudioCtx.resume();
    }
  }, { once: true });
});

/* =========================================================================
   DECOUPLED SPEECH RECOGNITION TRANSCRIBER & WRITER ENGINE (js/audio/speech.js replacement)
   ========================================================================= */

let dictationActive = false;
let recognition = null;

// Initializing Web Speech API recognition interface
if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  recognition = new SpeechRecognition();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = 'en-US';

  recognition.onstart = () => {
    document.getElementById('dictationStatus').style.display = 'flex';
    document.getElementById('micText').textContent = 'Stop Dictating';
    document.getElementById('btnMic').classList.add('recording');
  };

  recognition.onresult = (event) => {
    let finalTranscript = '';
    let interimTranscript = '';

    for (let i = event.resultIndex; i < event.results.length; ++i) {
      if (event.results[i].isFinal) {
        finalTranscript += event.results[i][0].transcript;
      } else {
        interimTranscript += event.results[i][0].transcript;
      }
    }

    if (finalTranscript) {
      insertTextAtCursor(finalTranscript + ' ');
    }
    
    const confidenceText = event.results[event.results.length - 1][0].confidence;
    document.getElementById('dictationConfidence').textContent = `Confidence: ${(confidenceText * 100).toFixed(0)}%`;
  };

  recognition.onend = () => {
    dictationActive = false;
    document.getElementById('dictationStatus').style.display = 'none';
    document.getElementById('micText').textContent = 'Dictate';
    document.getElementById('btnMic').classList.remove('recording');

    // FORCE-KEEP VISUALIZER ALIVE:
    // If the Web Speech API releases the mic and suspends our background visuals, force them to resume.
    if (vizAudioCtx && vizAudioCtx.state === 'suspended') {
        vizAudioCtx.resume();
    } 
    if (!vizState.isListening) {
        startVisualizerEngine();
    }
  };

  recognition.onerror = (event) => {
    console.error('Speech Recognition Error: ', event.error);
    stopDictation();
  };
}

function toggleDictation() {
  if (!recognition) {
    alert("Your browser does not support Speech Recognition. Please use Google Chrome or Safari.");
    return;
  }
  if (!dictationActive) {
    startDictation();
  } else {
    stopDictation();
  }
}

function startDictation() {
  if (recognition && !dictationActive) {
    dictationActive = true;
    recognition.start();
  }
}

function stopDictation() {
  if (recognition && dictationActive) {
    recognition.stop();
  }
}

function insertTextAtCursor(text) {
  const editor = document.getElementById('editor');
  if(editor) {
    editor.focus();
    document.execCommand('insertText', false, text);
  }
}
