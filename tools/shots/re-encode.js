// Re-encode every GIF from its recorded mp4 with a pixel-derived crop.
//
// The page's getBoundingClientRect reports one thing and the screencast frames
// come out offset from it (the scroll nudge in each scene's setup lands in the
// frames but not in the reported rect). So the crop is anchored on the dark
// studio card measured in an actual frame: the card and .split share their top
// edge and height, so the card's top gives the delta to shift the DOM crop by.
//
// Run after the scenes: node re-encode.js
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { mp4ToGif } = require('./rec');

const WORK = process.env.DK_WORK || path.join(__dirname, 'work');
const OUT = path.join(WORK, 'frames');
const CHECK = path.join(WORK, 'check');
const DOM_CARD_TOP = 76;   // .pane-kb top at 1440x1200, as the page reports it

// crop is the DOM-measured rect; width is authoritative, top gets corrected.
// dest is the file under shots/ this scene ends up as.
const SCENES = [
  { tag: 'tour', dest: 'tour.gif', domTop: DOM_CARD_TOP, crop: { x: 128, y: 76, w: 1184, h: 760 },
    gif: { width: 820, fps: 11, colors: 80, speed: 1.5 } },
  { tag: 'knob-skills', dest: 'knob-skills.gif', domTop: DOM_CARD_TOP, crop: { x: 128, y: 76, w: 513, h: 760 },
    gif: { width: 520, fps: 12, colors: 96, speed: 1.15 } },
  { tag: 'knob-scroll', dest: 'knob-scroll.gif', domTop: DOM_CARD_TOP, crop: { x: 659, y: 76, w: 653, h: 760 },
    gif: { width: 620, fps: 12, colors: 96, speed: 1.15 } },
  // blink's rect is probed by the scene (the round screen's visible extent) and
  // picked up from work/crop-blink.json; this is the fallback.
  { tag: 'blink', dest: 'blink.gif', domTop: DOM_CARD_TOP, crop: { x: 31, y: 166, w: 708, h: 708 },
    gif: { width: 520, fps: 15, colors: 96, speed: 1.0 } },
  { tag: 'eco', dest: 'eco-morph.gif', domTop: null, crop: { x: 128, y: 337, w: 726, h: 560 },
    gif: { width: 700, fps: 12, colors: 64, speed: 1.3 } },
];

const SHOTS = path.resolve(__dirname, '..', '..', 'shots');

// A scene can hand over its own crop (only blink does, from the disc probe).
function sceneCrop(s) {
  const f = path.join(WORK, `crop-${s.tag}.json`);
  if (!fs.existsSync(f)) return s.crop;
  const c = JSON.parse(fs.readFileSync(f, 'utf8'));
  console.log(`${s.tag}: using probed crop ${JSON.stringify(c)}`);
  return c;
}

function cardTop(tag) {
  const png = path.join(CHECK, `card-${tag}.png`);
  if (!fs.existsSync(png)) {
    fs.mkdirSync(CHECK, { recursive: true });
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', path.join(OUT, `${tag}.mp4`),
      '-vf', `select='eq(n\\,60)'`, '-frames:v', '1', png]);
  }
  const out = execFileSync('python3', [path.join(__dirname, 'cardbox.py'), png, '1184']).toString().trim();
  return Number(out.split(/\s+/)[2]);
}

SCENES.forEach((s) => {
  // The eco card sits far down the page and reads correctly already; its own top
  // is the crop top, so no DOM delta applies.
  const crop = sceneCrop(s);
  let y = crop.y;
  if (s.domTop !== null) {
    const measured = cardTop(s.tag);
    const delta = measured - s.domTop;
    y = crop.y + delta;
    console.log(`${s.tag}: card top ${measured}px vs dom ${s.domTop}px -> shift ${delta >= 0 ? '+' : ''}${delta}`);
  }
  if (y + crop.h > 1200) throw new Error(`${s.tag}: crop overflows the frame (y=${y} h=${crop.h})`);
  const gif = mp4ToGif(path.join(OUT, `${s.tag}.mp4`), s.tag, {
    crop: { x: crop.x, y, w: crop.w, h: crop.h },
    ...s.gif,
  });
  fs.copyFileSync(gif, path.join(SHOTS, s.dest));
  console.log(`  -> shots/${s.dest}`);
});
