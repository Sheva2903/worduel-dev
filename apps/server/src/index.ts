import { createServer } from 'node:http';
import { Server } from 'socket.io';

const server = createServer((request, response) => {
  if (request.method === 'GET' && request.url === '/health') {
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ status: 'ok' }));
    return;
  }

  response.writeHead(404);
  response.end();
});

new Server(server);

const port = Number(process.env.PORT ?? 3000);
server.listen(port, () => console.log(`Worduel server listening on port ${port}`));
