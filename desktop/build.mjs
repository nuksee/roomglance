import { build } from 'esbuild';
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';

// The app's name is `productName` in package.json and nowhere else.
const { version, productName } = JSON.parse(await readFile('package.json', 'utf8'));
await rm('dist', { recursive: true, force: true });
await mkdir('dist/ui', { recursive: true });

// Bundled into the window, so their licences must ship with the app.
// (Electron's and Chromium's are files next to the .exe.)
const libraries = ['react', 'react-dom', 'scheduler', 'mpegts.js', 'es6-promise'];
const licenses = await Promise.all(
  libraries.map(async (name) => `${name}\n\n${(await readFile(`node_modules/${name}/LICENSE`, 'utf8')).trim()}`),
);

// Sound for push to talk (see src/main/aac.ts). Copied as its own file, so its
// LGPL part, FFmpeg's libavcodec, can be replaced.
const ENCODER = 'node_modules/@mediabunny/aac-encoder';
for (const file of ['LICENSE', ...(await readdir(`${ENCODER}/licenses`, { recursive: true }))]) {
  const path = file === 'LICENSE' ? `${ENCODER}/LICENSE` : `${ENCODER}/licenses/${file}`;
  if ((await stat(path)).isFile()) licenses.push(`@mediabunny/aac-encoder (${file})\n\n${(await readFile(path, 'utf8')).trim()}`);
}

const shared = {
  bundle: true,
  minify: true,
  logLevel: 'warning',
  // Its `paths` swap the Expo modules used by ../src/api/blink.ts for src/main/shims.
  tsconfig: 'tsconfig.json',
  define: {
    __APP_NAME__: JSON.stringify(productName),
    __APP_VERSION__: JSON.stringify(version),
    __LICENSES__: JSON.stringify(licenses.join('\n\n\n')),
    'process.env.NODE_ENV': '"production"',
  },
};
const node = { ...shared, platform: 'node', format: 'cjs', target: 'node22', external: ['electron'] };

await build({
  ...node,
  entryPoints: ['src/main/main.ts'],
  outfile: 'dist/main.js',
});
await build({ ...node, entryPoints: ['src/preload.ts'], outfile: 'dist/preload.js' });
await build({
  ...shared,
  platform: 'browser',
  format: 'iife',
  target: 'chrome140',
  jsx: 'automatic',
  entryPoints: ['src/renderer/index.tsx'],
  outfile: 'dist/ui/app.js',
});
const html = await readFile('src/renderer/index.html', 'utf8');
await writeFile('dist/ui/index.html', html.replace('__APP_NAME__', productName));
for (const name of ['living-room', 'front-garden', 'kitchen', 'back-garden']) {
  for (const type of ['jpg', 'ts']) await cp(`demo/${name}.${type}`, `dist/demo/${name}.${type}`);
}
await cp('src/renderer/style.css', 'dist/ui/style.css');
await cp('src/renderer/mic-worklet.js', 'dist/ui/mic-worklet.js');
await cp(`${ENCODER}/dist/bundles/mediabunny-aac-encoder.worker.js`, 'dist/aac-worker.js');
