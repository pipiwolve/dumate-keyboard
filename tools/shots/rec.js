// Recording helpers: CDP screencast -> timestamped JPEG frames -> mp4 -> GIF.
//
// Run through run.sh, which serves the page and launches Chrome. Working files
// land in tools/shots/work/ (gitignored): frames/ holds the captures and the
// mp4s, check/ holds the frames pulled out for eyeballing.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { connect, sleep } = require('./cdp');

// Served by run.sh; override when the page or port differs.
const URL = process.env.DK_URL || 'http://localhost:8123/index.html';
const WORK = process.env.DK_WORK || path.join(__dirname, 'work');
const OUT = path.join(WORK, 'frames');

// Capture the keyboard scene's camera + pickables. The eco star map's render
// loop calls intersectObjects every frame, so a single shared slot gets
// clobbered; recognise the keyboard list by content and keep it separately.
const INSTRUMENT = `
(() => {
  if (window.__patched) return 'already';
  window.__patched = true;
  window.__hits = [];
  const R = THREE.Raycaster.prototype;
  const origSet = R.setFromCamera;
  R.setFromCamera = function (coords, camera) {
    window.__lastCam = camera;
    return origSet.call(this, coords, camera);
  };
  const origInt = R.intersectObjects;
  R.intersectObjects = function (objs, rec) {
    const isKb = Array.isArray(objs) && objs.some(o => o.userData && o.userData.id === 'knob');
    if (isKb) {
      window.__kbCam = window.__lastCam; window.__kbObjs = objs;
      if (window.__lastCam) window.__lastCam.userData.__kbCam = true;
    }
    const r = origInt.call(this, objs, rec);
    window.__hits.push({ kb: isKb, ids: r.map(h => (h.object.userData && h.object.userData.id) || '?') });
    if (window.__hits.length > 200) window.__hits.shift();
    return r;
  };
  // applyCam() finishes with camera.lookAt(target), so a pull factor here becomes
  // a dolly-in. The page's own "fit" clamp otherwise pushes the camera back and
  // cancels any wheel zoom, capping how close a close-up can get.
  const O = THREE.Object3D.prototype;
  const origLookAt = O.lookAt;
  O.lookAt = function (t) {
    const res = origLookAt.apply(this, arguments);
    if (window.__pull && this.userData && this.userData.__kbCam && t && t.isVector3) {
      this.position.lerp(t, 1 - window.__pull);
      origLookAt.call(this, t);
    }
    return res;
  };
  return 'patched';
})()`;

async function open(width = 1440, height = 900, { dpr = 1 } = {}) {
  const cdp = await connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: dpr, mobile: false,
  });
  await cdp.send('Page.navigate', { url: URL });
  await sleep(4500);
  await cdp.send('Runtime.evaluate', { expression: INSTRUMENT, returnByValue: true });
  return cdp;
}

async function evaluate(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('page eval failed: ' + JSON.stringify(r.exceptionDetails).slice(0, 400));
  return r.result.value;
}

// Real trusted input, so setPointerCapture inside the page works.
async function mouse(cdp, type, x, y, extra = {}) {
  await cdp.send('Input.dispatchMouseEvent', {
    type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1,
    clickCount: 1, pointerType: 'mouse', ...extra,
  });
}

async function drag(cdp, from, to, steps = 24) {
  await mouse(cdp, 'mousePressed', from.x, from.y, { buttons: 1 });
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await mouse(cdp, 'mouseMoved', from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t, { buttons: 1 });
    await sleep(16);
  }
  await mouse(cdp, 'mouseReleased', to.x, to.y, { buttons: 0 });
}

// ---- capture ----

async function record(cdp, durationMs, meta = {}) {
  const frames = [];
  const tag = meta.tag || 'clip';
  cdp.on('Page.screencastFrame', (p) => {
    frames.push({ data: p.data, ts: p.metadata.timestamp });
    cdp.send('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', {
    format: 'jpeg', quality: 90, everyNthFrame: 1,
    // Above the viewport, so screencast never rescales: frames stay 1:1 with CSS px.
    maxWidth: meta.maxWidth || 2560, maxHeight: meta.maxHeight || 1600,
  });
  const t0 = Date.now();
  if (meta.onStart) await meta.onStart();
  const remain = durationMs - (Date.now() - t0);
  if (remain > 0) await sleep(remain);
  await cdp.send('Page.stopScreencast');
  return { frames, tag };
}

// Timestamped frames -> mp4 (CFR 30) so playback timing matches wall clock.
function framesToMp4(frames, tag, { fps = 30 } = {}) {
  const dir = path.join(OUT, tag);
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  const list = [];
  const t0 = frames[0].ts;
  frames.forEach((f, i) => {
    const name = `f${String(i).padStart(5, '0')}.jpg`;
    fs.writeFileSync(path.join(dir, name), Buffer.from(f.data, 'base64'));
    const end = i + 1 < frames.length ? frames[i + 1].ts : f.ts + 0.033;
    const dur = Math.max(0.001, end - f.ts);
    list.push(`file '${name}'`, `duration ${dur.toFixed(4)}`);
  });
  // concat demuxer needs the final entry repeated to honor the last duration
  list.push(`file '${frames[frames.length - 1] && `f${String(frames.length - 1).padStart(5, '0')}.jpg`}'`);
  fs.writeFileSync(path.join(dir, 'list.txt'), list.join('\n') + '\n');

  const mp4 = path.join(OUT, `${tag}.mp4`);
  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-f', 'concat', '-safe', '0', '-i', path.join(dir, 'list.txt'),
    '-vsync', 'cfr', '-r', String(fps), '-pix_fmt', 'yuv420p',
    '-vf', `scale=trunc(iw/2)*2:trunc(ih/2)*2`,
    mp4,
  ]);
  const dur = (frames[frames.length - 1].ts - t0);
  console.log(`  ${tag}: ${frames.length} frames, ${dur.toFixed(2)}s -> ${mp4}`);
  return mp4;
}

// mp4 -> GIF. crop/scale/fps/colors are applied here.
function mp4ToGif(mp4, tag, {
  crop = null,       // {w,h,x,y}
  width = 900,       // output width; height auto
  fps = 12,
  colors = 160,
  speed = 1.0,
  start = 0,
  duration = null,
} = {}) {
  const filters = [];
  if (crop) filters.push(`crop=${crop.w}:${crop.h}:${crop.x}:${crop.y}`);
  filters.push(`setpts=PTS/${speed}`);
  filters.push(`fps=${fps}`);
  filters.push(`scale=${width}:-1:flags=lanczos`);
  const vf = filters.join(',');

  const paletteFilters = `${vf},split[s0][s1];[s0]palettegen=max_colors=${colors}[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3`;

  const args = ['-y', '-loglevel', 'error'];
  if (start) args.push('-ss', String(start));
  args.push('-i', mp4);
  if (duration) args.push('-t', String(duration));
  const gif = path.join(OUT, `${tag}.gif`);
  execFileSync('ffmpeg', [...args, '-vf', paletteFilters, '-loop', '0', gif]);
  const kb = Math.round(fs.statSync(gif).size / 1024);
  console.log(`  gif ${tag}: ${kb} KB -> ${gif}`);
  return gif;
}

// ---- 3D interaction helpers ----

// Synthetic pointer events on the stage canvas. Input.dispatchMouseEvent is
// dropped while a screencast is live, so scenes drive 3D by hand. The page sets
// draggingKnob before calling setPointerCapture, so the throw on a synthetic
// pointerId does not break the drag.
async function stagePointer(cdp, type, x, y, target = 'canvas') {
  const el = target === 'window' ? 'window' : `document.querySelector('#stage canvas')`;
  await evaluate(cdp, `(() => {
    const t = ${el};
    t.dispatchEvent(new PointerEvent('${type}', {
      clientX: ${Math.round(x)}, clientY: ${Math.round(y)},
      bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse',
      button: ${type === 'pointerup' ? 0 : 0}, buttons: ${type === 'pointerup' ? 0 : 1}, isPrimary: true,
    }));
    return 1;
  })()`);
}

// Project the knob's meshes into viewport pixels for the current camera.
async function knobCenter(cdp) {
  // Populate the captured camera/objects with one throwaway pointermove.
  await stagePointer(cdp, 'pointermove', 4, 4);
  const rows = JSON.parse(await evaluate(cdp, `(() => {
    const cam = window.__kbCam, objs = window.__kbObjs;
    if (!cam || !objs) return '[]';
    const cv = document.querySelector('#stage canvas');
    const rect = cv.getBoundingClientRect();
    const v = new THREE.Vector3();
    const out = [];
    objs.forEach(o => {
      o.getWorldPosition(v); v.project(cam);
      out.push({ id: o.userData.id,
        x: Math.round(rect.left + (v.x + 1) / 2 * rect.width),
        y: Math.round(rect.top + (-v.y + 1) / 2 * rect.height) });
    });
    return JSON.stringify(out);
  })()`));
  const k = rows.filter((r) => r.id === 'knob');
  if (!k.length) throw new Error('knob not found among pickables');
  return {
    x: Math.round(k.reduce((a, b) => a + b.x, 0) / k.length),
    y: Math.round(k.reduce((a, b) => a + b.y, 0) / k.length),
    parts: k,
  };
}

// Which pickable is actually under this pixel? Used to sanity-check knobCenter.
async function hitAt(cdp, x, y) {
  await stagePointer(cdp, 'pointermove', x, y);
  return evaluate(cdp, `(() => {
    const h = window.__hits.filter(e => e.kb);
    return h.length ? JSON.stringify(h[h.length - 1].ids) : '[]';
  })()`);
}

// Drag the knob horizontally by dx CSS px, in steps, over `ms`.
async function knobDrag(cdp, from, dx, { steps = 18, ms = 50, holdMs = 0 } = {}) {
  await stagePointer(cdp, 'pointerdown', from.x, from.y);
  if (holdMs) await sleep(holdMs);
  for (let i = 1; i <= steps; i++) {
    await stagePointer(cdp, 'pointermove', from.x + (dx * i) / steps, from.y);
    await sleep(ms);
  }
  await stagePointer(cdp, 'pointerup', from.x + dx, from.y, 'window');
}

// A pixel on the knob ring that is NOT over the round screen. Grabbing the
// screen also drags the knob, but in idle mode a screen press wakes the device.
async function knobGrip(cdp) {
  const k = await knobCenter(cdp);
  for (const [dx, dy] of [[-48, 0], [48, 0], [0, -48], [0, 48], [-56, 0], [56, 0]]) {
    const x = k.x + dx, y = k.y + dy;
    const ids = await hitAt(cdp, x, y);
    if (ids.includes('knob') && !ids.includes('screen')) return { x, y, ids };
  }
  return { x: k.x, y: k.y, ids: ['fallback'] };
}

// Projected centre and pixel radius of the round screen, for a tight crop.
async function screenBox(cdp) {
  await stagePointer(cdp, 'pointermove', 4, 4);
  return JSON.parse(await evaluate(cdp, `(() => {
    const cam = window.__kbCam, objs = window.__kbObjs;
    if (!cam || !objs) return 'null';
    const scr = objs.find(o => o.userData && o.userData.id === 'screen');
    if (!scr) return 'null';
    const cv = document.querySelector('#stage canvas');
    const rect = cv.getBoundingClientRect();
    const toPx = (v) => { const q = v.clone().project(cam);
      return [rect.left + (q.x + 1) / 2 * rect.width, rect.top + (-q.y + 1) / 2 * rect.height]; };
    const c = new THREE.Vector3(); scr.getWorldPosition(c);
    // Camera-local X in world space gives the screen's projected "right".
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0).normalize();
    const r = (scr.geometry.parameters && scr.geometry.parameters.radius) || 0.52;
    const [cx, cy] = toPx(c);
    const [ex, ey] = toPx(c.clone().add(right.multiplyScalar(r)));
    const rad = Math.hypot(ex - cx, ey - cy);
    return JSON.stringify({cx: Math.round(cx), cy: Math.round(cy), r: Math.round(rad)});
  })()`));
}

// Measure the round screen's actual visible extent by probing outward from its
// centre until the raycast stops hitting it. The mesh centre alone drifts from
// the visible disc centre once the view is oblique.
async function screenDisc(cdp) {
  const k = await screenBox(cdp);
  const limit = Math.max(80, k.r * 2.2);
  const onScreen = async (x, y) => (await hitAt(cdp, Math.round(x), Math.round(y))).includes('screen');
  const scan = async (dx, dy) => {
    let last = 0;
    for (let d = 4; d <= limit; d += 4) {
      if (!(await onScreen(k.cx + dx * d, k.cy + dy * d))) break;
      last = d;
    }
    return last;
  };
  const rl = await scan(-1, 0), rr = await scan(1, 0);
  const ru = await scan(0, -1), rd = await scan(0, 1);
  if (!rl || !rr || !ru || !rd) throw new Error(`screen probe failed l${rl} r${rr} u${ru} d${rd}`);
  return {
    cx: Math.round(k.cx + (rr - rl) / 2),
    cy: Math.round(k.cy + (rd - ru) / 2),
    rw: Math.round((rl + rr) / 2),
    rh: Math.round((ru + rd) / 2),
  };
}

module.exports = {
  open, evaluate, mouse, drag, record, framesToMp4, mp4ToGif, sleep, URL,
  stagePointer, knobCenter, knobGrip, hitAt, knobDrag, screenBox, screenDisc,
};
