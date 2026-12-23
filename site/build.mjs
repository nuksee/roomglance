/**
 * Builds the app's web page into site/dist/ (plain files, no dependencies):
 *
 *   node site/build.mjs
 *
 * The app's name, web address, support address and store links are only in
 * config.json. An empty store link shows the
 * platform as "coming soon", without promising that store.
 */
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const read = (path) => readFileSync(at(path), 'utf8');
const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const config = JSON.parse(read('config.json'));
const store = (label, platform, url) =>
  url
    ? `<a class="store" href="${escape(url)}">Get it on ${label}</a>`
    : `<span class="store soon">${platform}<small>Coming soon</small></span>`;

const values = {
  ...Object.fromEntries(Object.entries(config).map(([key, value]) => [key, escape(value)])),
  stores: store('Google Play', 'Android', config.googlePlayUrl) + store('Microsoft Store', 'Windows', config.microsoftStoreUrl),
};
const fill = (html) =>
  html.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in values)) throw new Error(`Unknown placeholder {{${key}}}`);
    return values[key];
  });

const PAGES = {
  'index.html': {
    title: '{{name}}: your Blink cameras, live together',
    description: 'An independent Android and Windows app for watching your Blink cameras live.',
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

rmSync(at('dist'), { recursive: true, force: true });
mkdirSync(at('dist'));
const layout = read('src/layout.html');
for (const [file, { title, description }] of Object.entries(PAGES)) {
  const page = layout
    .replace('{{title}}', () => title)
    .replace('{{description}}', () => description)
    .replace('{{content}}', () => read(`src/${file}`))
    .replace(`href="${file}"`, `href="${file}" aria-current="page"`);
  writeFileSync(at(`dist/${file}`), fill(page));
}
for (const file of ['style.css', 'hanken-grotesk.woff2', 'hanken-grotesk-LICENSE.txt'])
  copyFileSync(at(`src/${file}`), at(`dist/${file}`));
for (const dir of ['photos', 'screenshots']) cpSync(at(`src/${dir}`), at(`dist/${dir}`), { recursive: true });
copyFileSync(at('../assets/icon/icon.png'), at('dist/icon.png'));
console.log(`Built site/dist for "${config.name}"`);
