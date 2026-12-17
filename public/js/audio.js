// Synthesised sound effects (no audio files needed).
let ctx = null, master = null, noiseBuf = null, reverb = null, reverbIn = null;
export let listenerReady = false;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain();
  master.gain.value = +(localStorage.getItem('vol') ?? 0.6);
  // bus: everything -> compressor -> speakers; plus a reverb send for a sense of space
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.knee.value = 8; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.18;
  master.connect(comp); comp.connect(ctx.destination);
  reverb = ctx.createConvolver();
  const len = ctx.sampleRate * 1.6, ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * (i < 400 ? i / 400 : 1); }
  reverb.buffer = ir;
  reverbIn = ctx.createGain(); reverbIn.gain.value = 0.28;
  reverbIn.connect(reverb); reverb.connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  listenerReady = true;
}
export function setVolume(v) { localStorage.setItem('vol', v); if (master) master.gain.value = v; }

export function updateListener(pos, fwd) {
  if (!ctx) return;
  const l = ctx.listener;
  if (l.positionX) {
    l.positionX.value = pos.x; l.positionY.value = pos.y; l.positionZ.value = pos.z;
    l.forwardX.value = fwd.x; l.forwardY.value = fwd.y; l.forwardZ.value = fwd.z;
    l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
  } else { l.setPosition(pos.x, pos.y, pos.z); l.setOrientation(fwd.x, fwd.y, fwd.z, 0, 1, 0); }
}

function out(pos) {
  if (!pos) return master;
  const p = ctx.createPanner();
  p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 4; p.maxDistance = 300; p.rolloffFactor = 1.1;
  if (p.positionX) { p.positionX.value = pos[0]; p.positionY.value = pos[1]; p.positionZ.value = pos[2]; }
  else p.setPosition(pos[0], pos[1], pos[2]);
  p.connect(master); p.connect(reverbIn);
  return p;
}

function noise(dest, t0, dur, { type = 'lowpass', freq = 2000, q = 0.7, gain = 1, attack = 0.002, freqEnd } = {}) {
  const src = ctx.createBufferSource(); src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t0); f.Q.value = q;
  if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f); f.connect(g); g.connect(dest);
  src.start(t0, Math.random() * 0.5); src.stop(t0 + dur + 0.05);
}
function tone(dest, t0, dur, { freq = 440, freqEnd, type = 'sine', gain = 0.3, attack = 0.005 } = {}) {
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + dur + 0.05);
}

const GUN = {
  pistol: { f: 2600, d: 0.18, g: 0.9, b: 160 },
  deagle: { f: 1500, d: 0.32, g: 1.2, b: 90 },
  smg: { f: 3000, d: 0.12, g: 0.7, b: 180 },
  shotgun: { f: 1100, d: 0.45, g: 1.4, b: 70 },
  rifle: { f: 2000, d: 0.22, g: 1.0, b: 110 },
  sniper: { f: 1300, d: 0.7, g: 1.4, b: 60 },
};

export function play(name, pos = null, opts = {}) {
  if (!ctx) return;
  const t = ctx.currentTime, o = out(pos);
  switch (name) {
    case 'shot': {
      const g = GUN[opts.w] || GUN.pistol;
      const dest = pos ? o : (() => { const d = ctx.createGain(); d.connect(master); d.connect(reverbIn); return d; })();
      noise(dest, t, 0.012, { type: 'highpass', freq: 3500, gain: g.g * 1.1, attack: 0.0005 });           // crack
      noise(dest, t, g.d, { freq: g.f, freqEnd: 260, gain: g.g, q: 0.6, attack: 0.001 });                    // body
      tone(dest, t, g.d * 0.7, { freq: g.b, freqEnd: 35, type: 'sine', gain: g.g * 0.9, attack: 0.001 });   // thump
      noise(dest, t + 0.02, g.d * 2.2, { type: 'bandpass', freq: 700, freqEnd: 180, q: 0.8, gain: g.g * 0.25 }); // tail
      if (!pos) noise(dest, t + 0.03, 0.05, { type: 'bandpass', freq: 4200, q: 4, gain: 0.12 });            // mechanism
      if (opts.w === 'sniper') noise(o, t + 0.05, 1.2, { freq: 600, freqEnd: 100, gain: 0.25 });
      break;
    }
    case 'knife': noise(o, t, 0.12, { type: 'bandpass', freq: 3000, freqEnd: 1200, q: 2, gain: 0.4 }); break;
    case 'step': { const g = opts.g ?? 0.35; noise(o, t, 0.05, { freq: 900 + Math.random() * 300, gain: g, q: 1.2 }); noise(o, t + 0.045, 0.07, { type: 'bandpass', freq: 380 + Math.random() * 120, gain: g * 0.9, q: 1.5 }); noise(o, t, 0.03, { type: 'highpass', freq: 4000, gain: g * 0.25 }); break; }
    case 'land': noise(o, t, 0.15, { freq: 300, gain: 0.5 }); break;
    case 'reload': // remote players
      noise(o, t + 0.3, 0.07, { type: 'bandpass', freq: 1700, q: 5, gain: 0.3 });
      noise(o, t + (opts.d || 1.8) * 0.6, 0.06, { type: 'bandpass', freq: 2400, q: 5, gain: 0.35 });
      noise(o, t + (opts.d || 1.8) - 0.2, 0.08, { type: 'bandpass', freq: 2200, q: 5, gain: 0.4 });
      break;
    case 'empty': tone(o, t, 0.05, { freq: 1800, type: 'square', gain: 0.08 }); break;
    case 'hit': tone(o, t, 0.06, { freq: opts.head ? 2400 : 1400, type: 'square', gain: 0.12 }); if (opts.head) noise(o, t, 0.12, { type: 'highpass', freq: 5000, gain: 0.25 }); break;
    case 'hurt': noise(o, t, 0.2, { freq: 400, gain: 0.5 }); tone(o, t, 0.15, { freq: 120, freqEnd: 60, gain: 0.3 }); break;
    case 'impact': noise(o, t, 0.05, { type: 'bandpass', freq: 3500, q: 3, gain: 0.25 }); break;
    case 'beep': tone(o, t, 0.12, { freq: 1900, type: 'square', gain: 0.18 }); break;
    case 'plant': for (let i = 0; i < 7; i++) tone(o, t + i * 0.12, 0.06, { freq: 900 + i * 120, type: 'square', gain: 0.08 }); break;
    case 'defuse': for (let i = 0; i < 4; i++) noise(o, t + i * 0.3, 0.07, { type: 'bandpass', freq: 2200, q: 6, gain: 0.25 }); break;
    case 'explode':
      noise(o, t, 2.8, { freq: 1800, freqEnd: 60, gain: 1.6, attack: 0.01 });
      tone(o, t, 2.0, { freq: 70, freqEnd: 25, type: 'sine', gain: 1.2, attack: 0.01 });
      break;
    case 'bounce': noise(o, t, 0.06, { type: 'bandpass', freq: 1500 + Math.random() * 800, q: 3, gain: 0.3 * (opts.g ?? 1) }); break;
    case 'pin': tone(o, t, 0.04, { freq: 3200, type: 'square', gain: 0.06 }); noise(o, t + 0.05, 0.05, { type: 'highpass', freq: 4000, gain: 0.15 }); break;
    case 'throw': noise(o, t, 0.18, { type: 'bandpass', freq: 900, freqEnd: 400, q: 1, gain: 0.25 }); break;
    case 'he':
      noise(o, t, 1.4, { freq: 2500, freqEnd: 80, gain: 1.4, attack: 0.005 });
      tone(o, t, 0.9, { freq: 90, freqEnd: 30, gain: 1.0, attack: 0.005 });
      break;
    case 'flashbang': noise(o, t, 0.5, { type: 'highpass', freq: 1200, gain: 1.2, attack: 0.002 }); tone(o, t, 0.3, { freq: 160, freqEnd: 50, gain: 0.6 }); break;
    case 'ring': tone(master, t, opts.d || 2.5, { freq: 3800, type: 'sine', gain: 0.12, attack: 0.05 }); break;
    case 'smoke': noise(o, t, 2.5, { type: 'bandpass', freq: 3000, freqEnd: 1200, q: 0.6, gain: 0.35, attack: 0.08 }); break;
    case 'magOut': noise(o, t, 0.07, { type: 'bandpass', freq: 1700, q: 5, gain: 0.35 }); break;
    case 'magIn': noise(o, t, 0.06, { type: 'bandpass', freq: 2400, q: 5, gain: 0.45 }); tone(o, t, 0.03, { freq: 900, type: 'square', gain: 0.05 }); break;
    case 'bolt': noise(o, t, 0.05, { type: 'bandpass', freq: 3000, q: 6, gain: 0.4 }); noise(o, t + 0.12, 0.06, { type: 'bandpass', freq: 2200, q: 6, gain: 0.45 }); break;
    case 'buy': tone(o, t, 0.08, { freq: 900, gain: 0.12 }); tone(o, t + 0.07, 0.1, { freq: 1300, gain: 0.12 }); break;
    case 'roundStart': tone(o, t, 0.25, { freq: 523, gain: 0.15 }); tone(o, t + 0.2, 0.35, { freq: 784, gain: 0.15 }); break;
    case 'win': [523, 659, 784, 1046].forEach((f, i) => tone(o, t + i * 0.13, 0.3, { freq: f, gain: 0.15, type: 'triangle' })); break;
    case 'lose': [392, 330, 262].forEach((f, i) => tone(o, t + i * 0.18, 0.35, { freq: f, gain: 0.15, type: 'triangle' })); break;
    case 'death': tone(o, t, 0.5, { freq: 300, freqEnd: 60, type: 'sawtooth', gain: 0.15 }); break;
  }
}
