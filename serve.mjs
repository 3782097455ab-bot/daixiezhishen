import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const assetTypes = {
  'island.png': 'image/png',
  'scenes.png': 'image/png',
  'index.html': 'text/html; charset=utf-8',
  'style.css': 'text/css; charset=utf-8',
  'app.js': 'text/javascript; charset=utf-8',
  'engine.js': 'text/javascript; charset=utf-8',
  'save.js': 'text/javascript; charset=utf-8',
  'world.js': 'text/javascript; charset=utf-8',
};

export function startServer(port = 4180) {
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://127.0.0.1').pathname;
    const name = path === '/' ? 'index.html' : path.slice(1);
    if (!Object.hasOwn(assetTypes, name)) {
      response.writeHead(404).end();
      return;
    }
    try {
      const file = await readFile(new URL(`./web/${name}`, import.meta.url));
      response.writeHead(200, { 'Content-Type': assetTypes[name] }).end(file);
    } catch {
      response.writeHead(500).end();
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await startServer(Number(process.env.PORT ?? 4180));
  console.log(`DMF · http://127.0.0.1:${server.address().port}/`);
}
