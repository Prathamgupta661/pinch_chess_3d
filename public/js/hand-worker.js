// Looks for the hand in the background, so that the board stays smooth on a phone. A classic worker, because the model's own loader needs one.
let eye;
onmessage = async ({ data: d }) => {
  if (d.bytes) {
    try { eye = await (await import('./hand-eye.js')).openEye(d.bytes, d.gentle); postMessage({ ready: true }); } catch (e) { postMessage({ failed: String(e?.message ?? e) }); }
    return;
  }
  const from = performance.now(); let hand = null, failed;
  try { hand = eye.detectForVideo(d.picture, d.at).landmarks[0] ?? null; } catch (e) { failed = String(e?.message ?? e); }
  d.picture.close(); postMessage({ seen: true, hand, at: d.at, ms: performance.now() - from, failed });
};
