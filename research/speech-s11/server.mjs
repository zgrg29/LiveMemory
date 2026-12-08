import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const page = new URL('./probe.html', import.meta.url);
const server = createServer(async (request, response) => {
  if (request.headers.host !== `127.0.0.1:${server.address().port}`
      || request.method !== 'GET' || request.url !== '/') {
    response.writeHead(404).end();
    return;
  }
  try {
    const html = await readFile(page);
    response.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    }).end(html);
  } catch {
    response.writeHead(500).end();
  }
});
server.listen(Number(process.argv[2] ?? 0), '127.0.0.1', () => {
  console.log(`http://127.0.0.1:${server.address().port}/`);
});
