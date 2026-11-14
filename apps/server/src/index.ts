import { createWorduelServer } from './server.js';

const { server } = createWorduelServer();
const port = Number(process.env.PORT ?? 3000);
server.listen(port, () => console.log(`Worduel server listening on port ${port}`));
