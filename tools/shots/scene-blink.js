// Scene C: the idle round screen blinking. Six-frame sprite sheet, 1510ms a cycle.
// The page's camera "fit" clamp cancels wheel zoom, so dolly in via the lookAt
// hook instead (see INSTRUMENT in rec.js) to get a real close-up.
const fs = require('fs');
const path = require('path');
const { open, evaluate, record, framesToMp4, sleep, screenBox, screenDisc, stagePointer } = require('./rec');

const WORK = process.env.DK_WORK || path.join(__dirname, 'work');

const PULL = 0.30;   // final distance = 30% of the fitted distance

(async () => {
  const cdp = await open(1440, 1200);

  await evaluate(cdp, `(() => {
    document.querySelector('.pane-kb').scrollIntoView({behavior:'instant', block:'start'});
    window.scrollBy(0, -110);
    return 1;
  })()`);
  await sleep(700);

  // Top view: the deck is only ~11 degrees off horizontal, so looking straight
  // down puts the screen nearly face-on instead of a squashed ellipse.
  await evaluate(cdp, `document.querySelector('.views button[data-view="top"]').click(), 1`);
  await sleep(1600);   // 850ms tween + settle

  // Tag the keyboard camera (needs one raycast), then arm the dolly-in and make
  // applyCam run once more via a wheel notch.
  await stagePointer(cdp, 'pointermove', 4, 4);
  console.log('camera tagged:', await evaluate(cdp, `String(!!(window.__kbCam && window.__kbCam.userData.__kbCam))`));
  await evaluate(cdp, `window.__pull = ${PULL}, 1`);
  await evaluate(cdp, `(() => {
    const cv = document.querySelector('#stage canvas');
    cv.dispatchEvent(new WheelEvent('wheel', {deltaY: -1, bubbles: true, cancelable: true}));
    return 1;
  })()`);
  await sleep(600);

  const box = await screenDisc(cdp);
  console.log('screen disc (css px)', JSON.stringify(box));
  console.log('status:', await evaluate(cdp, `document.getElementById('statusText').textContent`));
  if (box.rw < 110) throw new Error('close-up failed, screen half-width only ' + box.rw);

  // Square crop around the measured disc, with margin for the knob ring.
  // Written to work/ so re-encode.js picks up the real disc position instead of
  // guessing; the probe is what makes this scene's framing independent of the
  // dolly distance.
  const side = Math.round(Math.max(box.rw, box.rh) * 2 * 1.5);
  const crop = {
    w: side, h: side,
    x: Math.max(0, Math.round(box.cx - side / 2)),
    y: Math.max(0, Math.round(box.cy - side / 2)),
  };
  fs.mkdirSync(WORK, { recursive: true });
  fs.writeFileSync(path.join(WORK, 'crop-blink.json'), JSON.stringify(crop));
  console.log('crop', JSON.stringify(crop));

  const { frames } = await record(cdp, 4600, { tag: 'blink' });
  framesToMp4(frames, 'blink');
  console.log('recorded. run ./run.sh encode to write shots/blink.gif');
  process.exit(0);
})();
