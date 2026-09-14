// Scene B: the knob's two modes.
//   B1 skills  — 键2 opens the skill panel, knob steps through it, press confirms
//   B2 scroll  — outside skills mode the knob is an up/down key over the chat
const { open, evaluate, record, framesToMp4, sleep, knobGrip, knobDrag, stagePointer } = require('./rec');

async function setup(cdp) {
  await evaluate(cdp, `(() => {
    document.querySelector('.pane-kb').scrollIntoView({behavior:'instant', block:'start'});
    window.scrollBy(0, -110);
    return 1;
  })()`);
  await sleep(900);
  const geom = JSON.parse(await evaluate(cdp, `(() => {
    const gb = (sel) => { const e = document.querySelector(sel); const r = e.getBoundingClientRect();
      return {x:Math.round(r.left), y:Math.round(r.top), w:Math.round(r.width), h:Math.round(r.height)}; };
    return JSON.stringify({kb: gb('.pane-kb'), app: gb('.pane-app'), mid: gb('.r-mid'), stream: gb('#appStream')});
  })()`));
  return geom;
}

const selected = (cdp) =>
  evaluate(cdp, `(() => { const s = document.querySelector('#options .opt.sel span'); return s ? s.textContent : '(none)'; })()`);

(async () => {
  const cdp = await open(1440, 1200);
  const geom = await setup(cdp);
  console.log('GEOM', JSON.stringify(geom));

  // ---- B1: skills mode ----
  const grip = await knobGrip(cdp);
  console.log('grip pixel', JSON.stringify(grip));

  let witness = [];
  let polling = true;
  const watch = (async () => {
    while (polling) {
      await sleep(500);
      try { witness.push(await evaluate(cdp, `document.getElementById('statusText').textContent`)); } catch (e) {}
    }
  })();

  const { frames } = await record(cdp, 6200, {
    tag: 'knob-skills',
    onStart: async () => {
      await sleep(300);
      await evaluate(cdp, `document.querySelector('.key-btn[data-id="k2"]').click(), 1`);
      await sleep(1100);
      await knobDrag(cdp, grip, 26, { steps: 10, ms: 60 });   // detent 1
      await sleep(250);
      await knobDrag(cdp, grip, 26, { steps: 10, ms: 60 });   // detent 2 -> 如流
      await sleep(500);
      await stagePointer(cdp, 'pointerdown', grip.x, grip.y);
      await sleep(120);
      await stagePointer(cdp, 'pointerup', grip.x, grip.y, 'window');  // no move = confirm
    },
  });
  polling = false;
  await watch;
  console.log('  statuses:', [...new Set(witness)].join(' | '));

  framesToMp4(frames, 'knob-skills');
  console.log('recorded. run ./run.sh encode to write shots/knob-skills.gif');
  process.exit(0);
})();
