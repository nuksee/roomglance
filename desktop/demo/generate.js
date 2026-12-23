/**
 * Draws the made-up cameras of the demo: a photo and a 45 s video each.
 *
 * Its output, next to this script, is committed; run it only to change the
 * drawings. Needs ffmpeg and Playwright with Chromium, which are not
 * dependencies of the app:
 *
 *   node desktop/demo/generate.js
 */
const { spawn } = require('child_process');
const { once } = require('events');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const FPS = 12;
const SECONDS = 45;

const LIVING_ROOM = `
  <rect width="1280" height="500" fill="#e9dfce"/>
  <rect y="500" width="1280" height="220" fill="#b98d62"/>
  <path d="M0 560H1280M0 630H1280" stroke="#a87d54" stroke-width="3"/>
  <rect y="488" width="1280" height="14" fill="#f8f3ea"/>
  <g>
    <rect x="120" y="90" width="330" height="270" fill="#a9d3ec"/>
    <clipPath id="pane"><rect x="120" y="90" width="330" height="270"/></clipPath>
    <g clip-path="url(#pane)">
      <g id="cloud" fill="#fff"><circle cx="40" cy="160" r="28"/><circle cx="75" cy="145" r="36"/><circle cx="115" cy="162" r="26"/></g>
      <path d="M120 320q90-60 180-10t150-20v80H120z" fill="#7fae72"/>
    </g>
    <path d="M120 90h330v270H120zM285 90v270M120 225h330" fill="none" stroke="#fff" stroke-width="14"/>
    <path d="M92 74q34 150 6 312h54q26-160 6-312zM478 74q-34 150-6 312h-54q-26-160-6-312z" fill="#d98f6a"/>
  </g>
  <g>
    <circle cx="1040" cy="165" r="62" fill="#fff" stroke="#5b4636" stroke-width="10"/>
    <path id="minute" d="M1040 165V122" stroke="#333" stroke-width="6" stroke-linecap="round"/>
    <path id="second" d="M1040 165V116" stroke="#c0503e" stroke-width="3" stroke-linecap="round"/>
  </g>
  <rect x="640" y="110" width="220" height="150" fill="#fff" stroke="#5b4636" stroke-width="8"/>
  <path d="M652 248l60-74 42 46 34-30 60 58z" fill="#6f8fa8"/><circle cx="812" cy="152" r="15" fill="#e6b35a"/>
  <ellipse cx="660" cy="640" rx="470" ry="62" fill="#5f7f95"/><ellipse cx="660" cy="640" rx="420" ry="48" fill="none" stroke="#dfe8ee" stroke-width="5"/>
  <g fill="#4f7a78">
    <rect x="540" y="330" width="440" height="150" rx="34"/><rect x="560" y="420" width="400" height="110" rx="20" fill="#5f8f8c"/>
    <rect x="500" y="390" width="76" height="160" rx="30"/><rect x="944" y="390" width="76" height="160" rx="30"/>
    <path d="M530 550h20v24h-20zM970 550h20v24h-20z" fill="#5b4636"/>
  </g>
  <rect x="600" y="350" width="86" height="80" rx="16" fill="#e6b35a" transform="rotate(-8 643 390)"/>
  <g>
    <g id="plant" fill="#4e8a56"><path d="M1130 480q-90-60-80-170 74 50 80 170zM1130 480q90-70 76-190-76 60-76 190zM1130 480q-30-110 6-220 36 110-6 220z"/></g>
    <path d="M1080 470h100l-14 100h-72z" fill="#c9714e"/>
  </g>
  <g id="robot"><ellipse cx="0" cy="16" rx="66" ry="14" fill="#0003"/><rect x="-62" y="-20" width="124" height="32" rx="14" fill="#33383e"/><rect x="-40" y="-30" width="80" height="14" rx="7" fill="#4a5057"/><circle cx="44" cy="-5" r="5" fill="#8ec5ff"/></g>`;

const GARDEN = `
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fc3e6"/><stop offset="1" stop-color="#e4f1f7"/></linearGradient>
  <rect width="1280" height="400" fill="url(#sky)"/>
  <g id="clouds" fill="#fff" opacity=".9"><ellipse cx="200" cy="100" rx="110" ry="30"/><ellipse cx="250" cy="78" rx="60" ry="32"/><ellipse cx="760" cy="140" rx="130" ry="28"/><ellipse cx="720" cy="118" rx="62" ry="30"/></g>
  <g fill="#c9a68a"><path d="M690 210h230v170H690z"/><path d="M670 214l135-94 135 94z" fill="#8a4f44"/><path d="M730 250h50v50h-50zM830 250h50v50h-50z" fill="#eef6fa"/></g>
  <g fill="#b7bfc6"><path d="M980 180h250v200H980z"/><path d="M960 184l145-84 145 84z" fill="#58626c"/><path d="M1020 230h60v56h-60zM1130 230h60v56h-60z" fill="#eef6fa"/></g>
  <rect y="372" width="1280" height="26" fill="#c6c9cb"/><rect y="396" width="1280" height="84" fill="#5d6268"/>
  <path d="M0 438H1280" stroke="#e8e2c8" stroke-width="5" stroke-dasharray="46 40"/>
  <g id="car"><rect x="-120" y="-44" width="240" height="46" rx="16" fill="#c0503e"/><path d="M-70-42q18-46 50-46h54q34 0 56 46z" fill="#c0503e"/><path d="M-52-46q14-30 34-30h14v30zM8-46v-30h22q22 0 38 30z" fill="#d7ebf5"/><g fill="#22262a"><circle cx="-66" cy="4" r="22"/><circle cx="66" cy="4" r="22"/></g><g fill="#aab"><circle cx="-66" cy="4" r="9"/><circle cx="66" cy="4" r="9"/></g></g>
  <rect y="478" width="1280" height="242" fill="#7fae62"/><path d="M560 478h130l130 242H420z" fill="#d3c4ae"/>
  <path d="M0 500h420M860 500h420" stroke="#fff" stroke-width="12"/>
  <path d="${[20, 80, 140, 200, 260, 320, 380, 890, 950, 1010, 1070, 1130, 1190, 1250].map((x) => `M${x} 560v-86l12-14 12 14v86z`).join('')}" fill="#fff"/>
  <path d="M196 640l14-300h44l14 300z" fill="#7a5a40"/>
  <g id="tree" fill="#d58a3c"><circle cx="230" cy="210" r="120"/><circle cx="130" cy="280" r="86"/><circle cx="330" cy="280" r="90"/><circle cx="230" cy="310" r="96" fill="#c97a30"/></g>
  <g id="leaves" fill="#c97a30"></g>
  <g fill="#c0503e"><circle cx="980" cy="620" r="13"/><circle cx="1060" cy="650" r="13"/><circle cx="1140" cy="615" r="13"/></g>`;

/** Runs in the page: moves the drawing to time `t` in seconds. */
function draw(t) {
  const set = (id, value) => document.getElementById(id)?.setAttribute('transform', value);
  set('cloud', `translate(${100 + t * 6} 0)`);
  set('minute', `rotate(${60 + t / 10} 1040 165)`);
  set('second', `rotate(${Math.floor(t) * 6} 1040 165)`);
  set('plant', `rotate(${1.6 * Math.sin(t * 1.3)} 1130 480)`);
  // There and back across the rug every 24 s.
  const lap = (t % 24) / 24;
  const x = lap < 0.5 ? lap * 2 : 2 - lap * 2;
  set('robot', `translate(${280 + 760 * x} 655) scale(${lap < 0.5 ? 1 : -1} 1)`);

  set('clouds', `translate(${t * 5} 0)`);
  set('tree', `rotate(${0.9 * Math.sin(t * 1.1)} 230 460)`);
  // Drives past every 15 s.
  set('car', `translate(${-300 + ((t + 11) % 15) * 260} 456)`);
  const leaves = document.getElementById('leaves');
  if (leaves)
    leaves.innerHTML = [0, 1, 2, 3, 4, 5]
      .map((i) => {
        const fall = ((t + i * 1.7) % 10) / 10;
        const drift = 90 + i * 55 + 40 * Math.sin(t * 1.5 + i * 2);
        return `<ellipse rx="11" ry="6" transform="translate(${drift} ${330 + fall * 340}) rotate(${t * 70 + i * 60})"/>`;
      })
      .join('');
}

async function camera(browser, name, art, tone) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.setContent(`<body style="margin:0"><svg style="display:block" width="1280" height="720">${art}</svg>`);
  const frame = async (t) => {
    await page.evaluate(draw, t);
    return page.screenshot({ type: 'jpeg', quality: 92 });
  };
  await page.evaluate(draw, 8);
  fs.writeFileSync(path.join(__dirname, `${name}.jpg`), await page.screenshot({ type: 'jpeg', quality: 80 }));

  // The same formats as a real camera: H.264 and 16 kHz mono AAC in MPEG-TS.
  const ffmpeg = spawn(
    'ffmpeg',
    [
      ...['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', FPS, '-i', '-'],
      // A soft chime every 5 s, so there is something to hear.
      ...['-f', 'lavfi', '-i', `aevalsrc=0.15*sin(2*PI*${tone}*t)*exp(-3*mod(t\\,5)):s=16000`],
      ...['-t', SECONDS, '-c:v', 'libx264', '-preset', 'slow', '-crf', 25, '-pix_fmt', 'yuv420p', '-bf', 0, '-g', FPS * 2],
      ...['-c:a', 'aac', '-b:a', '24k', '-f', 'mpegts', path.join(__dirname, `${name}.ts`)],
    ].map(String),
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
  const closed = once(ffmpeg, 'close');
  for (let i = 0; i < FPS * SECONDS; i++) {
    if (!ffmpeg.stdin.write(await frame(i / FPS))) await once(ffmpeg.stdin, 'drain');
  }
  ffmpeg.stdin.end();
  const [code] = await closed;
  if (code) throw new Error(`ffmpeg failed for ${name}`);
}

(async () => {
  const browser = await chromium.launch();
  await Promise.all([
    camera(browser, 'living-room', LIVING_ROOM, 523),
    camera(browser, 'front-garden', GARDEN, 659),
  ]);
  await browser.close();
})();
