import { randomBytes } from 'node:crypto';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { accountHandler, memoryStore } from './server/accounts.ts';
import { platform } from './server/platform.ts';
import { sessionHandler } from './server/sessions.ts';

/** In development the social server runs inside Vite, so `npm run dev` is all it takes. */
const social = (): Plugin => ({
  name: 'social',
  configureServer({ middlewares, httpServer, config }) {
    // Without COINS_SECRET in .env.local, the GMUs won here last until this server restarts.
    const { COINS_SECRET = randomBytes(32).toString('hex') } = loadEnv(config.mode, config.root, 'COINS_');
    const { handle, upgrade, close } = platform({ env: { ...process.env, COINS_SECRET } });
    // Vite keeps the rest of the connections for itself.
    httpServer?.on('upgrade', upgrade);
    httpServer?.on('close', close);
    const env = loadEnv(config.mode, config.root, 'GAME_MENU_');
    const sessions = sessionHandler({ env });
    // Without a backend, the accounts made here last until this server restarts.
    const accounts = accountHandler({ env, store: memoryStore() });
    middlewares.use((req, res, next) => { if (req.url?.startsWith('/api/account/')) void accounts(req, res); else next(); });
    middlewares.use('/api/session', (req, res) => void sessions.handle(req, res));
    middlewares.use((req, res, next) => { if (req.url?.startsWith('/api/')) void handle(req, res); else next(); });
  },
});

// 5174 is superGMO, 5180 is Quinto Asalto and 5184 is fightGMO, so all four can run together.
export default defineConfig({
  plugins: [react(), social()],
  // npm sets it from package.json.
  define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '') },
  // The menu, and the page of the games that live here.
  build: { rolldownOptions: { input: ['index.html', 'jugar/index.html'] } },
  server: { host: true, port: 5194, strictPort: true },
});
