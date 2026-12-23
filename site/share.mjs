/**
 * Draws src/share.jpg, the 1200x630 picture shown when someone shares a link to
 * the page. It is the top of the built page, rearranged, so build the page first.
 * Needs Playwright with Chromium, like assets/icon/generate.js.
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const at = (path) => fileURLToPath(new URL(path, import.meta.url));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: 'reduce' });
await page.goto(new URL('dist/index.html', import.meta.url).href);
await page.addStyleTag({
  content: `
    .pitch p,.pitch .stores,main>:not(.hero),footer,nav{display:none!important}
    .top{position:absolute;z-index:1;top:16px;left:60px;padding:0;background:none}
    .top .brand{font-size:28px}.brand img{width:44px;height:44px}
    .hero{height:630px}
    .hero .band{display:grid;grid-template-columns:400px 640px;gap:50px;align-items:center;height:630px;padding:0 0 0 60px}
    .pitch{justify-items:start;text-align:left}.pitch h1{font-size:54px}
    .devices{margin:0;width:640px}`,
});
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: at('src/share.jpg'), type: 'jpeg', quality: 86 });
await browser.close();
