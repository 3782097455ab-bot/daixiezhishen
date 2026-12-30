import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { assetTypes } from './serve.mjs';
import { VERSION } from './web/world.js';

const destination = new URL(`./release/DMF-${VERSION}/`, import.meta.url);
await mkdir(destination, { recursive: true });
await Promise.all(Object.keys(assetTypes).map(name => copyFile(
  new URL(`./web/${name}`, import.meta.url), new URL(name, destination),
)));
await writeFile(new URL('.nojekyll', destination), '');
console.log(fileURLToPath(destination));

// Keep modules isolated in the optional single-file build. Data URLs need bare import names.
const read = name => readFile(new URL(name, destination), 'utf8');
const png = async name => 'data:image/png;base64,' + await readFile(new URL(name, destination), 'base64');
const imports = {};
for (const name of Object.keys(assetTypes).filter(name => name.endsWith('.js'))) {
  const source = (await read(name)).replaceAll("from './", "from '");
  imports[name] = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
}
const css = (await read('style.css')).replaceAll('url(island.png)', 'var(--island)');
const html = (await read('index.html'))
  .replace('<link rel="stylesheet" href="./style.css">', `<style>:root{--island:url(${await png('island.png')})}${css}</style>`)
  .replace('./scenes.png', await png('scenes.png'))
  .replace('<script type="module" src="./app.js"></script>',
    `<script type="importmap">${JSON.stringify({imports})}</script><script type="module">import 'app.js'</script>`);
await writeFile(new URL(`../DMF-${VERSION}.html`, destination), html);
