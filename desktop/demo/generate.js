/**
 * Makes the made-up cameras of the demo from generated pictures: for each one
 * in `photos/`, a camera picture and a 45 s video that slowly pans across it.
 *
 * Its output, next to this script, is committed; run it only to change the
 * pictures. Needs ffmpeg. They should be about 1280 x 720 or larger, and show no
 * recognisable people, addresses or brands:
 *
 *   node desktop/demo/generate.js
 */
const { execFileSync } = require('child_process');
const path = require('path');

const FPS = 12;
const SECONDS = 45;

// Twice the size, so that the pan moves in half pixels and looks smooth.
const FILL = 'scale=2784:1566:force_original_aspect_ratio=increase:flags=lanczos,crop=2784:1566';
/** A 1280 x 720 view: `x` goes from 0 (left edge) to 1 (right edge). */
const view = (x) => `crop=2560:1440:x='224*(${x})':y=63,scale=1280:720:flags=area`;

const ffmpeg = (...args) =>
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...args.map(String)], { stdio: ['ignore', 'inherit', 'inherit'] });

function camera(name, tone) {
  const photo = path.join(__dirname, 'photos', `${name}.jpg`);
  ffmpeg('-i', photo, '-vf', `${FILL},${view('0.5')}`, '-frames:v', 1, '-q:v', 4, path.join(__dirname, `${name}.jpg`));

  // The same formats as a real camera: H.264 and 16 kHz mono AAC in MPEG-TS.
  ffmpeg(
    ...['-loop', 1, '-framerate', FPS, '-i', photo],
    // A soft chime every 5 s, so there is something to hear.
    ...['-f', 'lavfi', '-i', `aevalsrc=0.15*sin(2*PI*${tone}*t)*exp(-3*mod(t\\,5)):s=16000`],
    // Starts in the middle, like the picture, and goes right, left and back.
    ...['-vf', `${FILL},${view(`0.5+0.5*sin(2*PI*t/${SECONDS})`)}`],
    ...['-t', SECONDS, '-c:v', 'libx264', '-preset', 'slow', '-crf', 30, '-pix_fmt', 'yuv420p', '-bf', 0, '-g', FPS * 2],
    ...['-c:a', 'aac', '-b:a', '24k', '-f', 'mpegts', path.join(__dirname, `${name}.ts`)],
  );
}

camera('living-room', 523);
camera('front-garden', 659);
camera('kitchen', 587);
camera('back-garden', 784);
