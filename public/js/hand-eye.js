// Google's hand model: one camera picture in, 21 points of a hand out. Used by hands.js on the page and by hand-worker.js.
const WASM = new URL('../vendor/mediapipe/wasm', import.meta.url).href;

export async function openEye(bytes, gentle = false, runningMode = 'VIDEO') {
  const { FilesetResolver, HandLandmarker } = await import('../vendor/mediapipe/vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks(WASM);
  const make = (delegate) => HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetBuffer: bytes.slice(), delegate }, runningMode, numHands: 1,
    minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.4, minTrackingConfidence: 0.4,
  });
  if (gentle) return make('CPU');
  try { return await make('GPU'); } catch { return make('CPU'); }
}
