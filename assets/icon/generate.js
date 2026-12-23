/**
 * Draws the app icons (Android and Windows) from one vector design.
 *
 * The PNG and ICO files next to this script are its output and are committed;
 * so are the Microsoft Store tiles in desktop/build/appx/. Run it only to change the design. Needs Playwright with Chromium, which is
 * not a dependency of the app:
 *
 *   node assets/icon/generate.js
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const DEFS = `<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1f4a78"/><stop offset="1" stop-color="#0b2239"/></linearGradient>
  <linearGradient id="body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#d5dfea"/></linearGradient>
  <radialGradient id="iris"><stop offset=".35" stop-color="#2f7fd0"/><stop offset="1" stop-color="#8ec5ff"/></radialGradient>
</defs>`;

// On a 1024 canvas. The body stays inside the 66/108 circle that Android
// launchers never crop.
const CAMERA = `<rect x="262" y="262" width="500" height="500" rx="140" fill="url(#body)"/>
  <circle cx="512" cy="512" r="172" fill="#101a26"/>
  <circle cx="512" cy="512" r="118" fill="url(#iris)"/>
  <circle cx="512" cy="512" r="58" fill="#0b1622"/>
  <circle cx="556" cy="468" r="26" fill="#fff"/>`;

// 16-24 px: fewer, thicker shapes, or the rings blur together.
const CAMERA_SMALL = `<rect x="262" y="262" width="500" height="500" rx="130" fill="#fff"/>
  <circle cx="512" cy="512" r="180" fill="#101a26"/>
  <circle cx="512" cy="512" r="104" fill="#8ec5ff"/>`;

// Android 13+ themed icons use only the alpha channel, so the rings are holes.
const MONOCHROME = `<mask id="m"><rect x="262" y="262" width="500" height="500" rx="140" fill="#fff"/>
  <circle cx="512" cy="512" r="172" fill="#000"/><circle cx="512" cy="512" r="118" fill="#fff"/>
  <circle cx="556" cy="468" r="30" fill="#000"/></mask>
  <rect width="1024" height="1024" fill="#fff" mask="url(#m)"/>`;

const BACKGROUND = '<rect width="1024" height="1024" fill="url(#bg)"/>';
const zoom = (art, k) => `<g transform="translate(512 512) scale(${k}) translate(-512 -512)">${art}</g>`;
/** Windows does not mask icons, so the tile has its own rounded corners. */
const windowsTile = (art, k) =>
  `<rect x="32" y="32" width="960" height="960" rx="210" fill="url(#bg)"/>${zoom(art, k)}`;

/** The Windows icon at a pixel size. */
const windowsIcon = (size) => (size <= 24 ? windowsTile(CAMERA_SMALL, 1.5) : windowsTile(CAMERA, 1.36));

/**
 * Tiles for the Microsoft Store package: [name, width, height, icon size] at
 * 100%. electron-builder finds them by these names.
 */
const TILES = [
  ['StoreLogo', 50, 50, 50],
  ['Square44x44Logo', 44, 44, 44],
  ['SmallTile', 71, 71, 48],
  ['Square150x150Logo', 150, 150, 96],
  ['Wide310x150Logo', 310, 150, 96],
  ['LargeTile', 310, 310, 180],
];

/** ICO container holding PNG images (supported since Windows Vista). */
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, png }, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(size % 256, at); // 0 means 256
    head.writeUInt8(size % 256, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(png.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...images.map((image) => image.png)]);
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const render = async (art, size, width = size, height = size) => {
    await page.setViewportSize({ width, height });
    await page.setContent(
      `<body style="margin:0;height:100vh;display:grid;place-items:center"><svg style="display:block" width="${size}" height="${size}" viewBox="0 0 1024 1024">${DEFS}${art}</svg>`,
    );
    return page.screenshot({ omitBackground: true });
  };
  const write = (name, data) => fs.writeFileSync(path.join(__dirname, name), data);

  write('android-icon.png', await render(BACKGROUND + zoom(CAMERA, 1.2), 1024));
  write('android-foreground.png', await render(zoom(CAMERA, 0.88), 1024));
  write('android-background.png', await render(BACKGROUND, 1024));
  write('android-monochrome.png', await render(zoom(MONOCHROME, 0.88), 1024));

  write('icon.png', await render(windowsTile(CAMERA, 1.36), 1024));
  write('../../site/src/icon.png', await render(windowsTile(CAMERA, 1.36), 192)); // web page
  const images = [];
  for (const size of [16, 20, 24, 32, 40, 48, 64, 128, 256]) {
    images.push({ size, png: await render(windowsIcon(size), size) });
  }
  write('icon.ico', ico(images));

  const tiles = '../../desktop/build/appx';
  fs.mkdirSync(path.join(__dirname, tiles), { recursive: true });
  for (const [name, width, height, icon] of TILES) {
    for (const k of [1, 2]) {
      const png = await render(windowsIcon(icon * k), icon * k, width * k, height * k);
      write(`${tiles}/${name}.scale-${k}00.png`, png);
    }
  }
  // Taskbar and Start list. "unplated" stops Windows drawing a square behind it.
  for (const size of [16, 24, 32, 48, 256]) {
    const png = await render(windowsIcon(size), size);
    write(`${tiles}/Square44x44Logo.targetsize-${size}.png`, png);
    write(`${tiles}/Square44x44Logo.targetsize-${size}_altform-unplated.png`, png);
  }
  await browser.close();
})();
