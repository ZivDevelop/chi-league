/**
 * Ends the current ranked season and starts the next: `npm run season:new`.
 * On Fly.io: `fly ssh console -C "npm run season:new"` (from /app/server).
 */
import { CONFIG } from './config';
import { Store } from './db';

const store = new Store(CONFIG.dbPath);
const was = store.season;
const now = store.newSeason();
console.log(`Season ${was} archived. Season ${now} has begun: ranks reset, everyone plays ${5} placement games again.`);
store.close();
