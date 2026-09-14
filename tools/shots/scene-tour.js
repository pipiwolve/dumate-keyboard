// Scene A: the five-act guided tour. Crop = the whole .split (keyboard + DuMate).
// CDP Input.dispatchMouseEvent is dropped while a screencast is live, so the tour
// starts from a programmatic click instead (verified to reach the page).
//
// The window scroll position keeps settling for a moment after the initial
// scrollIntoView, so the crop rectangle is measured after the tour starts and
// sampled throughout the take.
const { open, evaluate, record, framesToMp4, sleep } = require('./rec');

const DURATION = 16200;

const geomExpr = `(() => {
  const gb = (sel) => { const e = document.querySelector(sel); const r = e.getBoundingClientRect();
    return {x:Math.round(r.left), y:Math.round(r.top), w:Math.round(r.width), h:Math.round(r.height)}; };
  return JSON.stringify({split: gb('.split'), status: gb('#statusText'), scroll: Math.round(window.scrollY)});
})()`;

(async () => {
  const cdp = await open(1440, 1200);

  await evaluate(cdp, `(() => {
    document.querySelector('.pane-kb').scrollIntoView({behavior:'instant', block:'start'});
    window.scrollBy(0, -110);
    return 1;
  })()`);
  await sleep(1200);
  console.log('pre-take', await evaluate(cdp, geomExpr));

  let polling = true;
  const seen = [];
  const geoms = [];
  const t0 = Date.now();
  const witness = (async () => {
    while (polling) {
      await sleep(700);
      try {
        const s = await evaluate(cdp, `document.getElementById('statusText').textContent`);
        const last = seen[seen.length - 1];
        if (!last || last.s !== s) seen.push({ t: Date.now() - t0, s });
        geoms.push(JSON.parse(await evaluate(cdp, geomExpr)));
      } catch (e) {}
    }
  })();

  const { frames } = await record(cdp, DURATION, {
    tag: 'tour',
    onStart: async () => {
      await evaluate(cdp, `document.getElementById('playBtn').click(), 1`);
      await sleep(400);
    },
  });
  polling = false;
  await witness;

  console.log('led timeline:');
  seen.forEach((r) => console.log(`  t+${String(r.t).padStart(5)}ms  ${r.s}`));
  const acts = seen.filter((r) => /幕|Record|ASR|键 |技能|已发送|空闲/.test(r.s));
  if (acts.length < 5) throw new Error(`tour did not run: only ${acts.length} state changes seen`);

  // The crop comes from re-encode.js, which measures the card in the frames.
  // Log the reported geometry as a witness that the viewport held still.
  const splits = new Set(geoms.map((g) => g.split).filter((s) => s.w > 0)
    .map((s) => `${s.x},${s.y},${s.w},${s.h}`));
  console.log('split geometry samples:', [...splits].join(' | '));

  framesToMp4(frames, 'tour');
  console.log('recorded. run ./run.sh encode to write shots/tour.gif');
  process.exit(0);
})();
