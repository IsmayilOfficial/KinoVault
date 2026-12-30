import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { apiRateLimiter, attachAuthContext } from './server/context.ts';
import { registerAdminRoutes } from './server/routes/adminRoutes.ts';
import { registerAuthRoutes } from './server/routes/authRoutes.ts';
import { registerCatalogRoutes } from './server/routes/catalogRoutes.ts';
import { registerProfileRoutes } from './server/routes/profileRoutes.ts';
import { registerViewerRoutes } from './server/routes/viewerRoutes.ts';
import { registerWatchPartyRoutes } from './server/routes/watchPartyRoutes.ts';
import { attachWatchPartyWs } from './server/watchParty.ts';
import {
  getClientIpHash,
  securityHeadersMiddleware,
  stripDangerousKeys,
} from './server/security.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(securityHeadersMiddleware(IS_PROD));
  app.use(express.json({ limit: '32kb' }));

  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (req.body && typeof req.body === 'object') {
      req.body = stripDangerousKeys(req.body);
    }
    next();
  });

  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const ipHash = getClientIpHash(req);
    const limit = apiRateLimiter.check(`api:${ipHash}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({ error: 'Too many requests. Please slow down.' });
      return;
    }
    next();
  });

  app.use('/api', attachAuthContext);

  registerAuthRoutes(app);
  registerProfileRoutes(app);
  registerCatalogRoutes(app);
  registerViewerRoutes(app);
  registerWatchPartyRoutes(app);
  registerAdminRoutes(app);

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Endpoint not found.' });
  });

  const httpServer = http.createServer(app);
  attachWatchPartyWs(httpServer);

  if (!IS_PROD) {
    const vite = await createViteServer({
      plugins: [
        {
          name: 'kinovault-disable-hmr-ws',
          enforce: 'post',
          transform(code, id) {
            if (id.replace(/\\/g, '/').endsWith('/vite/dist/client/client.mjs')) {
              return {
                code: code.replace(
                  'transport.connect(createHMRHandler(handleMessage));',
                  '/* HMR WebSocket transport disabled in preview */'
                ),
                map: null,
              };
            }
          },
        },
      ],
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`KinoVault server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start KinoVault server:', err);
  process.exit(1);
});
