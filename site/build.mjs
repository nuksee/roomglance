/**
 * Builds the app's web page into site/dist/ (plain files, no dependencies):
 *
 *   node site/build.mjs
 *
 * The app's name, web address, support address and download links are only in
 * config.json. An empty link shows the platform as "coming soon", without
 * promising a store. The Android app and the Windows installer are files from our
 * own GitHub releases, so their version, size and SHA-256 must be filled in with
 * their links.
 * Text between <!--if key--> and <!--end--> is left out while that key is empty.
 */
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const read = (path) => readFileSync(at(path), 'utf8');
const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const config = JSON.parse(read('config.json'));
for (const [link, os] of [['androidApkUrl', 'android'], ['windowsInstallerUrl', 'windows']])
  if (config[link] && !(config[`${os}Version`] && config[`${os}Size`] && /^[0-9a-f]{64}$/i.test(config[`${os}Sha256`])))
    throw new Error(`config.json: fill in ${os}Version, ${os}Size and ${os}Sha256 together with ${link}`);
if (config.microsoftStoreUrl && !config.microsoftStoreVersion)
  throw new Error('config.json: fill in microsoftStoreVersion together with microsoftStoreUrl');
const button = (label, platform, url, detail = '') =>
  url
    ? `<a class="store" href="${escape(url)}">${label}${detail && `<small>${escape(detail)}</small>`}</a>`
    : `<span class="store soon">${platform}<small>Coming soon</small></span>`;

const android = button('Download for Android', 'Android', config.androidApkUrl, `Version ${config.androidVersion}, ${config.androidSize}`);
const windows =
  (config.windowsInstallerUrl
    ? button('Download Windows installer', '', config.windowsInstallerUrl, `Version ${config.windowsVersion}, ${config.windowsSize}`)
    : '') +
  button('Get it on Microsoft Store', config.windowsInstallerUrl ? 'Microsoft Store' : 'Windows', config.microsoftStoreUrl, `Version ${config.microsoftStoreVersion}`);

const values = {
  ...Object.fromEntries(Object.entries(config).map(([key, value]) => [key, escape(value)])),
  androidStores: android,
  windowsStores: windows,
  stores: android + windows,
};
const fill = (html) =>
  html.replace(/<!--if (\w+)-->\n?([^]*?)<!--end-->\n?/g, (_, key, text) => (config[key] ? text : '')).replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in values)) throw new Error(`Unknown placeholder {{${key}}}`);
    return values[key];
  });

const PAGES = {
  'index.html': {
    title: 'Watch Blink cameras on a Windows PC or Android | {{name}}',
    description: 'See all your Blink cameras live on one screen, on your Windows PC or Android phone. {{name}} is an unofficial app that uses your own Blink account.',
  },
  'privacy.html': {
    title: 'Privacy policy for {{name}}',
    description: 'What {{name}} stores on your device, what it sends to Blink, and how to delete it.',
  },
  'support.html': {
    title: 'Support for {{name}}',
    description: 'Fixes for common problems with {{name}}, and how to get in touch.',
  },
};

// What search engines read about the app. Only facts that are on the page too.
const appDetails = JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: config.name,
  description: PAGES['index.html'].description.replace('{{name}}', config.name),
  url: `https://${config.domain}/`,
  image: `https://${config.domain}/share.jpg`,
  applicationCategory: 'MultimediaApplication',
  operatingSystem: 'Windows, Android',
}).replace(/</g, '\\u003c');
const address = (file) => `https://${config.domain}/${file === 'index.html' ? '' : file.replace('.html', '')}`;

rmSync(at('dist'), { recursive: true, force: true });
mkdirSync(at('dist'));
const layout = read('src/layout.html');
for (const [file, { title, description }] of Object.entries(PAGES)) {
  const page = layout
    .replaceAll('{{title}}', () => title)
    .replaceAll('{{description}}', () => description)
    .replaceAll('{{url}}', () => address(file))
    .replace('{{appDetails}}', () =>
      file === 'index.html' ? `\n<script type="application/ld+json">${appDetails}</script>` : '')
    .replace('{{content}}', () => read(`src/${file}`))
    .replace(`href="${file}"`, `href="${file}" aria-current="page"`)
    .replaceAll(`href="${file}#`, 'href="#');
  writeFileSync(at(`dist/${file}`), fill(page));
}
const addresses = Object.keys(PAGES).map((file) => `  <url><loc>${address(file)}</loc></url>\n`).join('');
writeFileSync(at('dist/sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${addresses}</urlset>\n`);
writeFileSync(at('dist/robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: https://${config.domain}/sitemap.xml\n`);
for (const file of ['style.css', 'icon.png', 'share.jpg', 'hanken-grotesk.woff2', 'hanken-grotesk-LICENSE.txt'])
  copyFileSync(at(`src/${file}`), at(`dist/${file}`));
for (const dir of ['photos', 'screenshots']) cpSync(at(`src/${dir}`), at(`dist/${dir}`), { recursive: true });
console.log(`Built site/dist for "${config.name}"`);
