// Scene D: the eco star map morphing between layouts.
//   能力总线  — nodes sit on a ring around the core
//   秒哒实战  — the seven Skill nodes come off the ring and line up as a rising chain
// Records the morph out and back. Tab clicks go through the delegated listener on
// .eco-tabs, so a programmatic .click() works (CDP input is dropped mid-screencast).
//
// The window keeps settling for a moment after the initial scrollIntoView, so the
// crop rectangle is measured after the take starts and sampled throughout.
const { open, evaluate, record, framesToMp4, sleep } = require('./rec');

const DURATION = 7200;

const geomExpr = `(() => {
  const gb = (sel) => { const e = document.querySelector(sel); const r = e.getBoundingClientRect();
    return {x:Math.round(r.left), y:Math.round(r.top), w:Math.round(r.width), h:Math.round(r.height)}; };
  return JSON.stringify({eco: gb('.pane-eco'), scroll: Math.round(window.scrollY)});
})()`;

(async () => {
  const cdp = await open(1440, 1200);

  await evaluate(cdp, `(() => {
    document.getElementById('eco').scrollIntoView({behavior:'instant', block:'start'});
    return 1;
  })()`);
  await sleep(1600);   // the eco stage fades in on first intersection
  console.log('pre-take', await evaluate(cdp, geomExpr));

  let polling = true;
  const seen = [];
  const geoms = [];
  const t0 = Date.now();
  const witness = (async () => {
    while (polling) {
      await sleep(500);
      try {
        const s = await evaluate(cdp,
          `(document.querySelector('.eco-tabs button.on') || {}).textContent || '?'`);
        const last = seen[seen.length - 1];
        if (!last || last.s !== s) seen.push({ t: Date.now() - t0, s });
        geoms.push(JSON.parse(await evaluate(cdp, geomExpr)));
      } catch (e) {}
    }
  })();

  const { frames } = await record(cdp, DURATION, {
    tag: 'eco',
    onStart: async () => {
      await sleep(900);                                        // hold the ring layout
      await evaluate(cdp, `document.querySelector('.eco-tabs button[data-mode="miaoda"]').click(), 1`);
      await sleep(3400);                                       // morph out, let the bead travel
      await evaluate(cdp, `document.querySelector('.eco-tabs button[data-mode="bus"]').click(), 1`);
    },
  });
  polling = false;
  await witness;

  console.log('tab timeline:');
  seen.forEach((r) => console.log(`  t+${String(r.t).padStart(5)}ms  ${r.s}`));
  if (seen.length < 3) throw new Error(`morph did not fire: only ${seen.length} tab states`);

  const panes = new Set(geoms.map((g) => g.eco).filter((e) => e.w > 0)
    .map((e) => `${e.x},${e.y},${e.w},${e.h}`));
  console.log('pane geometry samples:', [...panes].join(' | '));

  framesToMp4(frames, 'eco');
  console.log('recorded. run ./run.sh encode to write shots/eco-morph.gif');
  process.exit(0);
})();
