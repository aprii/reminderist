import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLocalD1 } from './d1-local.js';
import worker from './worker.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const MIGRATION_FILE = path.join(ROOT_DIR, 'migrations', '0001_init.sql');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function loadDevVars() {
  const devVarsPath = path.join(ROOT_DIR, '.dev.vars');
  if (!fs.existsSync(devVarsPath)) return {};
  const vars = {};
  const content = fs.readFileSync(devVarsPath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    vars[key] = val;
  }
  return vars;
}

function createStaticAssetsBinding(publicDir) {
  return {
    async fetch(request) {
      const url = new URL(request.url);
      let reqPath = decodeURIComponent(url.pathname);
      if (reqPath === '/') reqPath = '/index.html';

      const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
      let fullPath = path.join(publicDir, safePath);

      if (!fullPath.startsWith(publicDir)) {
        return new Response('Forbidden', { status: 403 });
      }
      if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        fullPath = path.join(publicDir, 'index.html');
      }
      if (!fs.existsSync(fullPath)) {
        return new Response('Not Found', { status: 404 });
      }

      const ext = path.extname(fullPath).toLowerCase();
      const body = fs.readFileSync(fullPath);
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        },
      });
    },
  };
}

export async function startLocalServer({
  port = Number(process.env.PORT || 3000),
  host = process.env.HOST || '127.0.0.1',
  dbPath = process.env.DB_PATH || path.join(ROOT_DIR, 'data', 'reminderist.db'),
  inviteCode,
} = {}) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = createLocalD1(dbPath);
  const schemaSql = fs.readFileSync(MIGRATION_FILE, 'utf8');
  await db.exec(schemaSql);

  const devVars = loadDevVars();
  const resolvedInviteCode =
    inviteCode !== undefined
      ? inviteCode
      : process.env.INVITE_CODE ?? devVars.INVITE_CODE ?? '';

  const env = {
    DB: db,
    ASSETS: createStaticAssetsBinding(PUBLIC_DIR),
    INVITE_CODE: resolvedInviteCode,
  };

  const server = http.createServer(async (req, res) => {
    try {
      const origin = `http://${req.headers.host || `${host}:${port}`}`;
      const url = new URL(req.url || '/', origin);

      const chunks = [];
      for await (const chunk of req) {
        chunks.push(chunk);
      }
      const rawBody = chunks.length > 0 ? Buffer.concat(chunks) : undefined;

      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v === undefined) continue;
        if (Array.isArray(v)) {
          for (const item of v) headers.append(k, item);
        } else {
          headers.set(k, v);
        }
      }

      const method = (req.method || 'GET').toUpperCase();
      const requestInit = {
        method,
        headers,
      };
      if (method !== 'GET' && method !== 'HEAD' && rawBody && rawBody.length > 0) {
        requestInit.body = rawBody;
      }

      const webRequest = new Request(url.toString(), requestInit);
      const webResponse = await worker.fetch(webRequest, env);

      const setCookies =
        typeof webResponse.headers.getSetCookie === 'function'
          ? webResponse.headers.getSetCookie()
          : [];

      const outHeaders = {};
      for (const [k, v] of webResponse.headers.entries()) {
        if (k.toLowerCase() === 'set-cookie') continue;
        outHeaders[k] = v;
      }
      if (setCookies.length > 0) {
        outHeaders['set-cookie'] = setCookies;
      }

      res.writeHead(webResponse.status, outHeaders);
      const arrayBuf = await webResponse.arrayBuffer();
      res.end(Buffer.from(arrayBuf));
    } catch (err) {
      console.error('Local server error:', err);
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Internal server error.' }));
    }
  });

  await new Promise((resolve) => server.listen(port, host, resolve));
  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;

  return {
    server,
    db,
    port: actualPort,
    url: `http://${host}:${actualPort}`,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      db.close();
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  startLocalServer().then(({ url }) => {
    console.log(`Reminderist dev server listening on ${url}`);
    if (!process.env.INVITE_CODE && !loadDevVars().INVITE_CODE) {
      console.log(
        'Note: INVITE_CODE is not set — registration is disabled (kill switch). Set INVITE_CODE in .dev.vars or env to enable registration.'
      );
    }
  });
}
