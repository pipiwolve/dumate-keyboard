// Scene B2: outside skills mode the knob acts as an up/down key over the chat.
const { open, evaluate, record, framesToMp4, sleep, knobGrip, knobDrag } = require('./rec');

(async () => {
  const cdp = await open(1440, 1200);

  await evaluate(cdp, `(() => {
    document.querySelector('.pane-kb').scrollIntoView({behavior:'instant', block:'start'});
    window.scrollBy(0, -110);
    return 1;
  })()`);
  await sleep(900);

  const geom = JSON.parse(await evaluate(cdp, `(() => {
    const gb = (sel) => { const e = document.querySelector(sel); const r = e.getBoundingClientRect();
      return {x:Math.round(r.left), y:Math.round(r.top), w:Math.round(r.width), h:Math.round(r.height)}; };
    return JSON.stringify({app: gb('.pane-app'), mid: gb('.r-mid'), stream: gb('#appStream')});
  })()`));
  console.log('GEOM', JSON.stringify(geom));

  const scrollState = () => evaluate(cdp, `(() => {
    const s = document.getElementById('appStream');
    return JSON.stringify({top: Math.round(s.scrollTop), max: Math.round(s.scrollHeight - s.clientHeight),
      target: document.querySelector('.r-mid').classList.contains('scroll-target')});
  })()`);
  console.log('initial:', await scrollState());

  // The conversation opens pinned to the bottom; the knob sweeps head -> tail,
  // so start at the top.
  await evaluate(cdp, `(() => {
    const s = document.getElementById('appStream');
    s.style.scrollBehavior = 'auto'; s.scrollTop = 0;
    return s.scrollTop;
  })()`);
  await sleep(400);
  console.log('after reset:', await scrollState());

  const grip = await knobGrip(cdp);
  console.log('grip pixel', JSON.stringify(grip));

  let witness = [];
  let polling = true;
  const watch = (async () => {
    while (polling) {
      await sleep(400);
      try { witness.push(await scrollState()); } catch (e) {}
    }
  })();

  const { frames } = await record(cdp, 6800, {
    tag: 'knob-scroll',
    onStart: async () => {
      await sleep(500);
      // ~1.4 turns of the knob in two strokes, so the sweep reads as stepped.
      await knobDrag(cdp, grip, 170, { steps: 14, ms: 64 });
      await sleep(220);
      await knobDrag(cdp, grip, 160, { steps: 14, ms: 64 });
      await sleep(500);
      await knobDrag(cdp, grip, -80, { steps: 10, ms: 64 });
    },
  });
  polling = false;
  await watch;

  console.log('scroll samples:', witness.filter((_, i) => i % 3 === 0).join(' '));
  const sawTarget = witness.some((w) => JSON.parse(w).target);
  console.log('hint (scroll-target) appeared:', sawTarget);

  framesToMp4(frames, 'knob-scroll');
  console.log('recorded. run ./run.sh encode to write shots/knob-scroll.gif');
  process.exit(0);
})();
