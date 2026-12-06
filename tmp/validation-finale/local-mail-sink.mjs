import { createServer } from 'node:http';
import { appendFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const mailbox = fileURLToPath(new URL('./local-mailbox.jsonl', import.meta.url));
const server = createServer(async (request, response) => {
  if (request.method !== 'POST' || request.url !== '/') {
    response.writeHead(404).end();
    return;
  }
  try {
    let body = '';
    for await (const chunk of request) {
      body += chunk;
      if (body.length > 10_000) throw new Error('Message too large');
    }
    const message = JSON.parse(body);
    if (typeof message.to !== 'string' || typeof message.text !== 'string') {
      throw new Error('Invalid message');
    }
    await appendFile(mailbox, `${JSON.stringify({ at: new Date().toISOString(), ...message })}\n`);
    response.writeHead(204).end();
  } catch {
    response.writeHead(400).end();
  }
});
server.listen(3020, '127.0.0.1');
