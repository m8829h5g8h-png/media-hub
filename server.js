// Media Hub: tiny dependency-free proxy + UI for Sonarr & Radarr.
// API keys stay on the server; the browser only talks to /api/*.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = +process.env.PORT || 8080;
const APP_PASSWORD = process.env.APP_PASSWORD || ''; // optional basic-auth password (user: any)
const SERVICES = {
  tv: { name: 'Sonarr', url: (process.env.SONARR_URL || '').replace(/\/+$/, ''), key: process.env.SONARR_API_KEY || '' },
  movie: { name: 'Radarr', url: (process.env.RADARR_URL || '').replace(/\/+$/, ''), key: process.env.RADARR_API_KEY || '' },
};
const PUB = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

async function arr(type, p, opts = {}) {
  const s = SERVICES[type];
  if (!s || !s.url || !s.key) throw Object.assign(new Error(`${s ? s.name : type} is not configured`), { status: 503 });
  const r = await fetch(`${s.url}/api/v3${p}`, {
    method: opts.method || 'GET',
    headers: { 'X-Api-Key': s.key, 'Content-Type': 'application/json' },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const text = await r.text();
  let data; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!r.ok) {
    const msg = Array.isArray(data) ? data.map(e => e.errorMessage).join('; ') : (data && data.message) || `${s.name} returned ${r.status}`;
    throw Object.assign(new Error(msg), { status: r.status });
  }
  return data;
}

const poster = it => ((it.images || []).find(i => i.coverType === 'poster') || {});
const slim = (type, it) => ({
  type, title: it.title, year: it.year, overview: it.overview, id: it.id || null,
  tmdbId: it.tmdbId, tvdbId: it.tvdbId,
  poster: poster(it).remoteUrl || poster(it).url || '',
  added: !!it.id, hasFile: type === 'movie' ? !!it.hasFile : undefined,
  stats: type === 'tv' && it.statistics ? `${it.statistics.episodeFileCount}/${it.statistics.episodeCount} eps` : undefined,
  raw: it,
});

async function safe(fn, fallback) { try { return await fn(); } catch (e) { return fallback(e); } }

const routes = {
  'GET /api/status': async () => {
    const out = {};
    for (const type of ['tv', 'movie']) {
      out[type] = await safe(async () => {
        const [st, roots, profiles] = await Promise.all([arr(type, '/system/status'), arr(type, '/rootfolder'), arr(type, '/qualityprofile')]);
        return { ok: true, name: SERVICES[type].name, version: st.version,
          rootFolders: roots.map(r => ({ path: r.path, freeSpace: r.freeSpace })),
          profiles: profiles.map(p => ({ id: p.id, name: p.name })) };
      }, e => ({ ok: false, name: SERVICES[type].name, error: e.message }));
    }
    return out;
  },
  'GET /api/search': async (q) => {
    const type = q.get('type'), term = (q.get('term') || '').trim();
    if (!term) return [];
    const list = await arr(type, `/${type === 'tv' ? 'series' : 'movie'}/lookup?term=${encodeURIComponent(term)}`);
    return list.slice(0, 30).map(i => slim(type, i));
  },
  'GET /api/library': async (q) => {
    const type = q.get('type');
    const list = await arr(type, `/${type === 'tv' ? 'series' : 'movie'}`);
    return list.sort((a, b) => new Date(b.added) - new Date(a.added)).slice(0, 200).map(i => { const s = slim(type, i); delete s.raw; return s; });
  },
  'GET /api/queue': async () => {
    const res = [];
    for (const type of ['tv', 'movie']) {
      const q = await safe(() => arr(type, '/queue?pageSize=50&includeMovie=true&includeSeries=true&includeEpisode=true'), () => ({ records: [] }));
      for (const r of q.records || []) {
        const title = type === 'movie' ? (r.movie && r.movie.title) : `${r.series ? r.series.title : r.title}${r.episode ? ` S${String(r.episode.seasonNumber).padStart(2, '0')}E${String(r.episode.episodeNumber).padStart(2, '0')}` : ''}`;
        res.push({ type, id: r.id, title: title || r.title, status: r.trackedDownloadState || r.status, size: r.size, left: r.sizeleft, timeleft: r.timeleft, client: r.downloadClient });
      }
    }
    return res;
  },
  'POST /api/add': async (_q, b) => {
    const { type, item, qualityProfileId, rootFolderPath } = b;
    if (!['tv', 'movie'].includes(type) || !item || !qualityProfileId || !rootFolderPath) throw Object.assign(new Error('Missing fields'), { status: 400 });
    let payload;
    if (type === 'movie') {
      payload = { ...item, qualityProfileId: +qualityProfileId, rootFolderPath, monitored: true, minimumAvailability: 'released', addOptions: { searchForMovie: true } };
    } else {
      payload = { ...item, qualityProfileId: +qualityProfileId, rootFolderPath, monitored: true, seasonFolder: true, addOptions: { searchForMissingEpisodes: true, monitor: 'all' } };
      // Sonarr v3 needs a language profile; v4 has none (endpoint 404s).
      const lp = await safe(() => arr('tv', '/languageprofile'), () => null);
      if (Array.isArray(lp) && lp.length) payload.languageProfileId = lp[0].id;
    }
    const r = await arr(type, type === 'tv' ? '/series' : '/movie', { method: 'POST', body: payload });
    return { ok: true, id: r.id, title: r.title };
  },
  'POST /api/queue/remove': async (_q, b) => {
    await arr(b.type, `/queue/${+b.id}?removeFromClient=true&blocklist=false`, { method: 'DELETE' });
    return { ok: true };
  },
};

function authorized(req) {
  if (!APP_PASSWORD) return true;
  const h = req.headers.authorization || '';
  if (!h.startsWith('Basic ')) return false;
  const pw = Buffer.from(h.slice(6), 'base64').toString().split(':').slice(1).join(':');
  return pw === APP_PASSWORD;
}

http.createServer(async (req, res) => {
  const send = (code, body, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
  if (!authorized(req)) { res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Media Hub"' }); return res.end('Auth required'); }
  const u = new URL(req.url, 'http://x');
  const handler = routes[`${req.method} ${u.pathname}`];
  if (handler) {
    try {
      let body = {};
      if (req.method === 'POST') { let s = ''; for await (const c of req) { s += c; if (s.length > 1e6) throw new Error('Too large'); } body = s ? JSON.parse(s) : {}; }
      return send(200, await handler(u.searchParams, body));
    } catch (e) { return send(e.status && e.status < 600 ? e.status : 500, { error: e.message }); }
  }
  if (u.pathname.startsWith('/api/')) return send(404, { error: 'Not found' });
  const file = path.join(PUB, u.pathname === '/' ? 'index.html' : path.normalize(u.pathname));
  if (!file.startsWith(PUB)) return send(403, 'Forbidden', 'text/plain');
  fs.readFile(file, (err, data) => err ? send(404, 'Not found', 'text/plain') : send(200, data, MIME[path.extname(file)] || 'application/octet-stream'));
}).listen(PORT, () => console.log(`Media Hub on :${PORT} (Sonarr ${SERVICES.tv.url || 'unset'}, Radarr ${SERVICES.movie.url || 'unset'})`));
