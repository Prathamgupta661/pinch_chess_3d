// Makes public/data/look-*.webp (see public/js/look.js). Run it in the browser console with the game open as /?lite=0; it answers { name: base64 }.
(async () => {
  const THREE = await import('three'), { CELL, FACE, KINDS, SEATS, SHEET, TILT, faceAt, seatAt } = await import('/js/look.js'), { HEIGHT } = await import('/js/pieces.js'), { SETS } = await import('/js/scene.js');
  const stage = pinchChess.stage, r = stage.renderer, before = stage.set, out = {}, big = 3; r.setAnimationLoop(null); stage.cold = true;
  const sheet = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  // Drawn three times as large, then scaled down, for clean edges.
  const shoot = (sc, cam, w, h) => { r.setPixelRatio(1); r.setSize(w * big, h * big, false); r.setViewport(0, 0, w * big, h * big); r.shadowMap.needsUpdate = true; r.render(sc, cam); const c = sheet(w, h), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(r.domElement, 0, 0, w, h); return c; };
  for (const name of Object.keys(SETS)) {
    stage.useSet(name); const all = sheet(SHEET.w, SHEET.h), g = all.getContext('2d');
    const world = () => { const sc = new THREE.Scene(); sc.environment = stage.scene.environment; return sc; }, sun = (color, power, x, y, z) => { const l = new THREE.DirectionalLight(color, power); l.position.set(x, y, z); return l; };
    const piece = (key) => { const m = new THREE.Mesh(stage.geo[key[1]], stage.mats[key[0]]); m.castShadow = m.receiveShadow = true; return m; };
    for (const key of KINDS) { // from the front, with a thin outline that keeps a piece visible on a square of its own colour
      const sc = world(), m = piece(key), h = HEIGHT[key[1]], cam = new THREE.PerspectiveCamera(23, 1, 0.1, 20); sc.environmentIntensity = 0.7; sc.add(sun('#fff0dc', 3, -3, 5, 4), m); if (key[1] === 'n') m.rotation.y = 0.35;
      cam.position.set(0, h * 0.75, 4.6); cam.lookAt(0, h * 0.49, 0); const c = shoot(sc, cam, FACE, FACE), [x, y] = faceAt(key);
      g.save(); g.shadowColor = key[0] === 'w' ? 'rgba(25,10,5,.9)' : 'rgba(255,240,215,.75)'; g.shadowBlur = 5; g.beginPath(); g.rect(x, y, FACE, FACE); g.clip(); g.drawImage(c, x, y); g.drawImage(c, x, y); g.restore();
    }
    for (const key of SEATS) { // from the player's seat, under the lights of the board. Far away with a long lens, so nothing is distorted.
      const sc = world(), m = piece(key), D = 200, k = CELL.unit, cam = new THREE.PerspectiveCamera((2 * Math.atan(CELL.h / k / 2 / D) * 180) / Math.PI, CELL.w / CELL.h, 100, 300);
      const lamp = sun('#fff0dc', 3.1, -6.5, 12, 5.5); lamp.castShadow = true; lamp.shadow.mapSize.setScalar(1024); lamp.shadow.radius = 4; lamp.shadow.bias = -0.0004; lamp.shadow.normalBias = 0.02; Object.assign(lamp.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: 2, far: 30 });
      sc.environmentIntensity = 0.5; sc.add(lamp, sun('#9fd6da', 1.1, 7, 6, -9), m);
      m.rotation.y = key[1] === 'n' ? (key[0] === 'w' ? Math.PI / 2 - 0.95 : -Math.PI / 2 - 0.95) + (key[2] ? Math.PI : 0) : 0;
      const up = (CELL.y - CELL.h / 2) / k, aim = new THREE.Vector3(0, up * Math.sin(TILT), -up * Math.cos(TILT)); cam.position.setFromSphericalCoords(D, TILT, 0).add(aim); cam.lookAt(aim);
      g.drawImage(shoot(sc, cam, CELL.w, CELL.h), ...seatAt(key).slice(0, 2));
    }
    out[name] = all.toDataURL('image/webp', 0.9).split(',')[1];
  }
  stage.useSet(Object.keys(SETS).find((n) => SETS[n] === before)); return out;
})()
