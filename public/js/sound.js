// Small wooden sounds, made on the spot so there are no audio files.
let ctx;
export const sound = { on: true };
addEventListener('pointerdown', () => { ctx ??= new AudioContext(); ctx.resume?.(); }, { once: true, capture: true });

function knock(at, pitch, loud, decay = 0.07) {
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'triangle'; o.frequency.setValueAtTime(pitch * 1.8, t); o.frequency.exponentialRampToValueAtTime(pitch, t + 0.03);
  g.gain.setValueAtTime(loud, t); g.gain.exponentialRampToValueAtTime(0.0008, t + decay); o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + decay + 0.02);
  const n = ctx.createBufferSource(), b = ctx.createBuffer(1, 1200, ctx.sampleRate), d = b.getChannelData(0), f = ctx.createBiquadFilter(), h = ctx.createGain();
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
  n.buffer = b; f.type = 'bandpass'; f.frequency.value = pitch * 6; f.Q.value = 0.8; h.gain.value = loud * 0.9; n.connect(f).connect(h).connect(ctx.destination); n.start(t);
}
function tone(at, hz, loud, len) {
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = hz;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(loud, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0008, t + len); o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + len);
}
export function play(kind) {
  if (!sound.on || !ctx || ctx.state !== 'running') return;
  if (kind === 'move') knock(0.16, 210, 0.32);
  else if (kind === 'capture') { knock(0.13, 170, 0.42); knock(0.19, 320, 0.26); }
  else if (kind === 'castle') { knock(0.14, 210, 0.3); knock(0.26, 230, 0.3); }
  else if (kind === 'check') { knock(0.16, 210, 0.32); tone(0.2, 660, 0.09, 0.28); }
  else if (kind === 'lift') knock(0, 420, 0.1, 0.04);
  else if (kind === 'win') [523, 659, 784].forEach((f, i) => tone(0.35 + i * 0.12, f, 0.1, 0.5));
  else if (kind === 'end') [392, 330].forEach((f, i) => tone(0.35 + i * 0.16, f, 0.1, 0.5));
}
