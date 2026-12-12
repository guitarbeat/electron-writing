import type { IncomingMessage, ServerResponse } from 'http';
import { randomUUID } from 'node:crypto';
import type { Plugin } from 'vite';

/**
 * In-memory mock of the /api routes for `npm run dev` (the real handlers in /api run on Vercel).
 * Data resets whenever the dev server restarts.
 */

// Simple in-memory session store for development
const devSessions = new Map<string, { authorized: boolean; bypass?: boolean }>();
const DEV_PASSCODE = '5947';

// Mock data stores for development
let devEntries: any[] = [];
let devSettings: any = {
  id: 'global',
  dailyGoal: 500,
  weeklyGoal: 3500,
  passcode: DEV_PASSCODE,
  isSetupComplete: true,
  defaultChartView: 'daily',
  lastVisitIp: null,
  lastVisitTime: null,
  lastVisitDevice: null
};

export function devApiPlugin(): Plugin {
  return {
    name: 'dev-api',
    configureServer(server) {
      // Parse JSON body helper
      const parseBody = (req: IncomingMessage): Promise<any> => {
        return new Promise((resolve) => {
          let body = '';
          req.on('data', chunk => body += chunk);
          req.on('end', () => {
            try { resolve(JSON.parse(body)); } 
            catch { resolve({}); }
          });
        });
      };

      // Get session from cookie
      const getSession = (req: IncomingMessage) => {
        const cookies = req.headers.cookie?.split(';').reduce((acc, c) => {
          const [k, v] = c.trim().split('=');
          acc[k] = v;
          return acc;
        }, {} as Record<string, string>) || {};
        return cookies['smeemo_session'] ? devSessions.get(cookies['smeemo_session']) : null;
      };

      // Set session cookie
      const setSession = (res: ServerResponse, authorized: boolean, bypass = false) => {
        const id = randomUUID();
        devSessions.set(id, { authorized, bypass });
        res.setHeader('Set-Cookie', `smeemo_session=${id}; Path=/; HttpOnly; Secure; SameSite=Lax`);
        return id;
      };

      server.middlewares.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
        const url = req.url || '';
        
        // POST /api/session - Login
        if (url === '/api/session' && req.method === 'POST') {
          parseBody(req).then(body => {
            const passcode = String(body.passcode || '').trim();
            const envPasscode = process.env.PASSCODE || DEV_PASSCODE;
            if (passcode === envPasscode || passcode === DEV_PASSCODE) {
              setSession(res, true);
              
              const lastVisitIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1';
              const lastVisitDevice = req.headers['user-agent'] || 'Mock Browser';
              const lastVisitTime = new Date().toISOString();
              
              devSettings.lastVisitIp = lastVisitIp;
              devSettings.lastVisitTime = lastVisitTime;
              devSettings.lastVisitDevice = lastVisitDevice;

              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ status: 'ok' }));
            } else {
              res.writeHead(401, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: 'Invalid passcode' }));
            }
          });
          return;
        }

        // GET /api/session/recent
        if (url === '/api/session/recent' && req.method === 'GET') {
          const authorized = getSession(req)?.authorized === true;
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(authorized ? {
            lastVisitIp: devSettings.lastVisitIp,
            lastVisitTime: devSettings.lastVisitTime,
            lastVisitDevice: devSettings.lastVisitDevice
          } : { lastVisitTime: devSettings.lastVisitTime }));
          return;
        }

        // GET /api/session/check
        if (url === '/api/session/check' && req.method === 'GET') {
          const session = getSession(req);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ authorized: session?.authorized || false }));
          return;
        }

        // POST /api/session/bypass
        if (url === '/api/session/bypass' && req.method === 'POST') {
          parseBody(req).then(body => {
            if ((body.attempts || 0) >= 3) {
              setSession(res, true, true);
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ status: 'ok', bypass: true }));
            } else {
              res.writeHead(403, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: 'Not yet' }));
            }
          });
          return;
        }

        // DELETE /api/session - Logout
        if (url === '/api/session' && req.method === 'DELETE') {
          res.setHeader('Set-Cookie', 'smeemo_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ status: 'ok' }));
          return;
        }

        // GET /api/passcode/helper
        if (url === '/api/passcode/helper' && req.method === 'GET') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          const envPasscode = process.env.PASSCODE || DEV_PASSCODE;
          res.end(JSON.stringify({ hint: envPasscode }));
          return;
        }

        // Mock API endpoints for development
        if (url.startsWith('/api/entries')) {
          if (req.method === 'GET') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(devEntries.sort((a, b) => b.date.localeCompare(a.date))));
            return;
          }
          if (req.method === 'POST') {
            parseBody(req).then(body => {
              const existingIndex = devEntries.findIndex(e => e.date === body.date);
              const newEntry = { 
                id: body.date, 
                date: body.date,
                aaronWords: parseInt(body.aaronWords) || 0,
                electraWords: parseInt(body.electraWords) || 0,
                aaronTime: parseInt(body.aaronTime) || 0,
                electraTime: parseInt(body.electraTime) || 0,
                note: body.note || ''
              };
              if (existingIndex >= 0) {
                devEntries[existingIndex] = { ...devEntries[existingIndex], ...newEntry };
              } else {
                devEntries.push(newEntry);
              }
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify(newEntry));
            });
            return;
          }
          if (req.method === 'DELETE' && url.match(/\/api\/entries\/([^/]+)/)) {
            const dateId = url.split('/').pop();
            devEntries = devEntries.filter(e => e.date !== dateId);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ status: 'deleted' }));
            return;
          }
        }

        if (url.startsWith('/api/settings')) {
          if (req.method === 'GET') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(devSettings));
            return;
          }
          if (req.method === 'PATCH') {
            parseBody(req).then(body => {
              devSettings = { ...devSettings, ...body };
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify(devSettings));
            });
            return;
          }
        }

        if (url.startsWith('/api/')) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ status: 'mock' }));
          return;
        }

        next();
      });
    }
  };
}
