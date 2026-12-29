// Makes public/data/light.bin, the ready-made reflections that phones use. It needs a graphics card, so it runs in a browser:
// open the game on a computer, paste this whole file into the console, and save the download into public/data.
(async () => {
  const T = await import('three'), r = new T.WebGLRenderer(), rt = new T.PMREMGenerator(r).fromScene(new T.RoomEnvironment(), 0.04), g = r.getContext(), out = [];
  if (rt.width !== 256 || rt.texture.mipmaps.length !== 6) throw new Error('Three.js now lays this out differently, so loadLight() in public/js/pieces.js needs a change');
  const pack = (c) => { // three colours that share one exponent, in 32 bits
    const top = Math.max(...c); let e = Math.max(-16, Math.floor(Math.log2(top || 1e-9))) + 16; if (Math.round(top / 2 ** (e - 24)) === 512) e++;
    const [R, G, B] = c.map((v) => Math.round(v / 2 ** (e - 24))); return ((e << 27) | (B << 18) | (G << 9) | R) >>> 0;
  };
  g.bindFramebuffer(g.FRAMEBUFFER, g.createFramebuffer());
  // Sizes 64, 32, 16 and 8. The two sharper ones only matter for mirrors. A loaded cube is read mirrored left to right, so store it that way.
  for (let level = 2; level < 6; level++) for (let face = 0; face < 6; face++) {
    const n = 256 >> level, px = new Float32Array(n * n * 4);
    g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_CUBE_MAP_POSITIVE_X + (face < 2 ? 1 - face : face), r.properties.get(rt.texture).__webglTexture, level);
    g.readPixels(0, 0, n, n, g.RGBA, g.FLOAT, px); if (g.getError()) throw new Error('Could not read the picture back');
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = (y * n + n - 1 - x) * 4; out.push(pack([px[i], px[i + 1], px[i + 2]].map((v) => Math.min(65408, Math.max(0, v))))); }
  }
  const file = await new Response(new Blob([new Uint32Array(out)]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
  if (globalThis.bakeOnly) return btoa(Array.from(new Uint8Array(await file.arrayBuffer()), (b) => String.fromCharCode(b)).join(''));
  Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: 'light.bin' }).click();
})()
