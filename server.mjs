import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { OrderStore } from './lib/store.mjs';
import { createApp } from './lib/app.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const PORT = process.env.PORT || 3100;
const store = new OrderStore(join(__dirname, 'data', 'db.json'));
const app = createApp(store);

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Pager server running at http://localhost:${PORT}`);
  console.log(`Staff POS Simulator: http://localhost:${PORT}/sim`);
});
