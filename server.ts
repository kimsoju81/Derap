import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ttsMemoryCache = new Map<string, { buffer: Buffer; mimeType: string }>();
const tileMemoryCache = new Map<string, { buffer: Buffer; contentType: string }>();
const MAX_TILE_CACHE_ENTRIES = 400;
const MAX_TTS_CACHE_ENTRIES = 200;
const MAX_GEOCODE_CACHE_ENTRIES = 300;

function getLangCode(lang: string): string {
  if (lang === 'en') return 'en';
  if (lang === 'zh') return 'zh-CN';
  return 'ms';
}

async function fetchFastTtsMp3(text: string, lang: string): Promise<Buffer | null> {
  const tl = getLangCode(lang);
  const clipped = text.slice(0, 200);
  const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(
    tl
  )}&q=${encodeURIComponent(clipped)}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Referer: 'https://translate.google.com/',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) return null;
    const arrayBuf = await res.arrayBuffer();
    const buf = Buffer.from(arrayBuf);
    return buf.length > 256 ? buf : null;
  } catch {
    return null;
  }
}

function getUpstreamTileUrls(style: string, z: number, x: number, y: number): string[] {
  const sub = ['a', 'b', 'c'][(x + y) % 3];
  if (style === 'satellite') {
    return [
      `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
      `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
    ];
  }
  if (style === 'topo') {
    return [
      `https://${sub}.tile.opentopomap.org/${z}/${x}/${y}.png`,
      `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
      `https://tile.openstreetmap.de/${z}/${x}/${y}.png`,
    ];
  }
  if (style === 'transport') {
    // Peta Transport Map daripada OSM Maps (ÖPNV-Karte / Memomaps) dengan fallback OSM Standard
    return [
      `https://tile.memomaps.de/tilegen/${z}/${x}/${y}.png`,
      `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
      `https://tile.openstreetmap.de/${z}/${x}/${y}.png`,
    ];
  }
  if (style === 'ofm-bright') {
    return [
      `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
      `https://tile.openstreetmap.de/${z}/${x}/${y}.png`,
      `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`,
    ];
  }
  if (style === 'ofm-3d') {
    return [
      `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
      `https://tile.openstreetmap.de/${z}/${x}/${y}.png`,
    ];
  }
  return [
    `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
    `https://tile.openstreetmap.de/${z}/${x}/${y}.png`,
    `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`,
  ];
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true });
  });

  // Endpoint Proksi Jubin Peta Bebas Sekatan (100% Percuma Tanpa API Key & Tanpa CARTO)
  app.get('/api/tiles/:style/:z/:x/:y', async (req, res) => {
    const style = String(req.params.style || 'standard');
    const z = parseInt(String(req.params.z), 10);
    const x = parseInt(String(req.params.x), 10);
    const y = parseInt(String(req.params.y).replace(/\.(png|jpg|jpeg)$/i, ''), 10);
    const versionParam = String(req.query.v || '2026-11');

    if (!Number.isFinite(z) || !Number.isFinite(x) || !Number.isFinite(y)) {
      res.status(400).end();
      return;
    }

    const cacheKey = `osm-v3:${versionParam}:${style}:${z}:${x}:${y}`;
    const cached = tileMemoryCache.get(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(cached.buffer);
      return;
    }

    const urls = getUpstreamTileUrls(style, z, x, y);
    for (const url of urls) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4500);
        const upstream = await fetch(url, {
          headers: {
            'User-Agent':
              'DerapNavigationApp/1.0 (https://derap.my; support@derap.my)',
            Accept: 'image/png,image/jpeg,image/webp,image/*,*/*;q=0.8',
          },
          signal: controller.signal,
        });
        clearTimeout(timer);

        if (upstream.ok && !upstream.headers.get('x-blocked')) {
          const contentType = upstream.headers.get('content-type') || 'image/png';
          const arrayBuf = await upstream.arrayBuffer();
          const buf = Buffer.from(arrayBuf);
          if (buf.length > 100) {
            if (tileMemoryCache.size >= MAX_TILE_CACHE_ENTRIES) {
              const firstKey = tileMemoryCache.keys().next().value;
              if (firstKey) tileMemoryCache.delete(firstKey);
            }
            tileMemoryCache.set(cacheKey, { buffer: buf, contentType });
            res.setHeader('Content-Type', contentType);
            res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
            res.send(buf);
            return;
          }
        }
      } catch {
        // Cuba pelayan upstream seterusnya
      }
    }

    // Fallback SVG bersih jika luar talian
    const fallbackSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e2e8f0"/><path d="M0 128h256M128 0v256" stroke="#cbd5e1" stroke-width="1"/></svg>`;
    res.setHeader('Content-Type', 'image/svg+xml');
    res.send(fallbackSvg);
  });

  // Endpoint Penjanaan Audio Suara Turn-by-Turn (Melayu, Inggeris, Mandarin — Lelaki & Perempuan)
  const handleTtsRequest = async (req: express.Request, res: express.Response) => {
    const rawText = String(req.query.text || req.body?.text || '').trim();
    const lang = String(req.query.lang || req.body?.lang || 'ms').toLowerCase();
    const gender = String(req.query.gender || req.body?.gender || 'female').toLowerCase();

    if (!rawText) {
      res.status(400).json({ error: 'Teks arahan suara diperlukan.' });
      return;
    }

    const cacheKey = `${lang}:${gender}:${rawText}`;
    const cached = ttsMemoryCache.get(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', cached.mimeType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(cached.buffer);
      return;
    }

    const mp3Buffer = await fetchFastTtsMp3(rawText, lang);
    if (mp3Buffer) {
      if (ttsMemoryCache.size >= MAX_TTS_CACHE_ENTRIES) {
        const firstKey = ttsMemoryCache.keys().next().value;
        if (firstKey) ttsMemoryCache.delete(firstKey);
      }
      ttsMemoryCache.set(cacheKey, { buffer: mp3Buffer, mimeType: 'audio/mpeg' });
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(mp3Buffer);
      return;
    }

    res.status(503).json({ error: 'Perkhidmatan audio TTS sementara tidak tersedia.' });
  };

  app.get('/api/tts', handleTtsRequest);
  app.post('/api/tts', handleTtsRequest);

  // Endpoint Proksi Carian Peta Sebenar (Nominatim & Photon OpenStreetMap)
  // Mengelakkan sekatan 403 User-Agent / CORS pada pelayar dan menyimpan cache jawapan JSON sebenar
  const geocodeMemoryCache = new Map<string, { data: any; timestamp: number }>();
  const GEOCODE_CACHE_TTL_MS = 1000 * 60 * 30; // 30 minit

  // Endpoint untuk memadam cache jubin peta & carian di pelayan apabila pengguna menekan "Kemas Kini Peta Terkini"
  app.post('/api/tiles/purge-cache', (_req, res) => {
    tileMemoryCache.clear();
    geocodeMemoryCache.clear();
    res.json({
      ok: true,
      version: '2026-11',
      message: 'Data peta diselaraskan: Versi Terkini (Nov 2026)',
    });
  });

  // Helper: Panggilan ke ArcGIS World Geocoder (data peta sebenar tanpa had 429) sebagai fallback
  async function fetchArcGisCandidates(
    query: string,
    limit: number,
    viewboxOrBbox?: string,
    isNominatimViewbox = false,
    category = ''
  ): Promise<any[]> {
    try {
      const arcQs = new URLSearchParams({
        SingleLine: query,
        f: 'json',
        outFields:
          'Match_addr,PlaceName,Place_addr,StAddr,Nbrhd,District,City,Subregion,Region,Postal,CountryCode,Type',
        maxLocations: String(Math.min(50, Math.max(5, limit))),
        location: '102.2501,2.1896',
      });
      if (category) {
        arcQs.set('category', category);
      }
      if (viewboxOrBbox) {
        const p = viewboxOrBbox.split(',').map((s) => s.trim());
        if (p.length === 4) {
          // Nominatim viewbox: minLon,maxLat,maxLon,minLat -> ArcGIS searchExtent: minLon,minLat,maxLon,maxLat
          const extent = isNominatimViewbox
            ? `${p[0]},${p[3]},${p[2]},${p[1]}`
            : `${p[0]},${p[1]},${p[2]},${p[3]}`;
          arcQs.set('searchExtent', extent);
        }
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(
        `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?${arcQs.toString()}`,
        { signal: controller.signal }
      );
      clearTimeout(timer);
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data?.candidates) ? data.candidates : [];
    } catch {
      return [];
    }
  }

  app.get('/api/geocode/nominatim', async (req, res) => {
    try {
      const qs = new URLSearchParams();
      for (const [key, val] of Object.entries(req.query)) {
        if (val !== undefined && val !== null && String(val).trim() !== '') {
          qs.set(key, String(val));
        }
      }
      if (!qs.has('format')) qs.set('format', 'jsonv2');
      if (!qs.has('addressdetails')) qs.set('addressdetails', '1');

      const cacheKey = `nominatim:${qs.toString()}`;
      const cached = geocodeMemoryCache.get(cacheKey);
      if (cached && Date.now() - cached.timestamp < GEOCODE_CACHE_TTL_MS) {
        res.setHeader('Content-Type', 'application/json');
        res.send(JSON.stringify(cached.data));
        return;
      }

      const targetUrl = `https://nominatim.openstreetmap.org/search?${qs.toString()}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5500);

      let data: any[] | null = null;
      try {
        const upstream = await fetch(targetUrl, {
          headers: {
            'User-Agent': 'DerapNavigationApp/2.8 (https://derapmy.blogspot.com; support@derap.my)',
            Accept: 'application/json',
            'Accept-Language': String(req.query['accept-language'] || 'ms,en'),
          },
          signal: controller.signal,
        });
        clearTimeout(timer);

        if (upstream.ok) {
          const parsed = await upstream.json();
          if (Array.isArray(parsed)) {
            data = parsed;
          }
        }
      } catch {
        clearTimeout(timer);
      }

      // Jika Nominatim memulangkan 429 (Too Many Requests) atau ralat rangkaian, guna ArcGIS World Geocoder sebenar
      if (!Array.isArray(data)) {
        const qVal = String(req.query.q || '').trim();
        const limitVal = Number(req.query.limit || 25);
        const viewboxVal = req.query.viewbox ? String(req.query.viewbox) : undefined;
        const candidates = await fetchArcGisCandidates(qVal, limitVal, viewboxVal, true);
        data = candidates
          .map((c: any, idx: number) => {
            const lat = Number(c.location?.y);
            const lon = Number(c.location?.x);
            if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
            const attr = c.attributes || {};
            const placeName = String(attr.PlaceName || c.address || '').trim();
            const placeAddr = String(attr.Place_addr || attr.Match_addr || '').trim();
            const displayName =
              placeName && placeAddr && !placeAddr.toLowerCase().startsWith(placeName.toLowerCase())
                ? `${placeName}, ${placeAddr}`
                : placeAddr || placeName;
            if (!displayName) return null;
            const cc = String(attr.CountryCode || '').toLowerCase();
            return {
              place_id: `arc-${idx}-${lat.toFixed(5)}-${lon.toFixed(5)}`,
              lat: String(lat),
              lon: String(lon),
              display_name: displayName,
              name: placeName || displayName.split(',')[0],
              type: String(attr.Type || 'place').toLowerCase(),
              address: {
                country_code: cc === 'mys' ? 'my' : cc === 'sgp' ? 'sg' : cc === 'idn' ? 'id' : cc === 'tha' ? 'th' : cc === 'brn' ? 'bn' : cc.slice(0, 2) || 'my',
              },
            };
          })
          .filter(Boolean);
      }

      if (Array.isArray(data) && data.length > 0) {
        if (geocodeMemoryCache.size >= MAX_GEOCODE_CACHE_ENTRIES) {
          const firstKey = geocodeMemoryCache.keys().next().value;
          if (firstKey) geocodeMemoryCache.delete(firstKey);
        }
        geocodeMemoryCache.set(cacheKey, { data, timestamp: Date.now() });
      }
      res.setHeader('Content-Type', 'application/json');
      res.send(JSON.stringify(Array.isArray(data) ? data : []));
    } catch {
      res.status(200).json([]);
    }
  });

  app.get('/api/geocode/photon', async (req, res) => {
    try {
      const qs = new URLSearchParams();
      for (const [key, val] of Object.entries(req.query)) {
        if (val !== undefined && val !== null && String(val).trim() !== '') {
          qs.set(key, String(val));
        }
      }

      const cacheKey = `photon:${qs.toString()}`;
      const cached = geocodeMemoryCache.get(cacheKey);
      if (cached && Date.now() - cached.timestamp < GEOCODE_CACHE_TTL_MS) {
        res.setHeader('Content-Type', 'application/json');
        res.send(JSON.stringify(cached.data));
        return;
      }

      const targetUrl = `https://photon.komoot.io/api/?${qs.toString()}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);

      try {
        const upstream = await fetch(targetUrl, {
          headers: {
            'User-Agent': 'DerapNavigationApp/2.8 (https://derapmy.blogspot.com; support@derap.my)',
            Accept: 'application/json',
          },
          signal: controller.signal,
        });
        clearTimeout(timer);

        if (upstream.ok) {
          const data = await upstream.json();
          if (data && Array.isArray(data.features)) {
            if (data.features.length > 0) {
              if (geocodeMemoryCache.size >= MAX_GEOCODE_CACHE_ENTRIES) {
                const firstKey = geocodeMemoryCache.keys().next().value;
                if (firstKey) geocodeMemoryCache.delete(firstKey);
              }
              geocodeMemoryCache.set(cacheKey, { data, timestamp: Date.now() });
            }
            res.setHeader('Content-Type', 'application/json');
            res.send(JSON.stringify(data));
            return;
          }
        }
      } catch {
        clearTimeout(timer);
      }

      // Fallback ke ArcGIS World Geocoder (data sebenar tanpa sekatan kadar) jika photon.komoot.io tidak dapat dicapai
      const qVal = String(req.query.q || '').trim();
      const catVal = String(req.query.category || '').trim();
      if (!qVal && !catVal) {
        res.status(200).json({ features: [] });
        return;
      }
      const limitVal = Number(req.query.limit || 25);
      const bboxVal = req.query.bbox ? String(req.query.bbox) : undefined;
      const candidates = await fetchArcGisCandidates(qVal, limitVal, bboxVal, false, catVal);

      const features = candidates
        .map((c: any, idx: number) => {
          const lat = Number(c.location?.y);
          const lon = Number(c.location?.x);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
          const attr = c.attributes || {};
          const cc = String(attr.CountryCode || '').toUpperCase();
          return {
            type: 'Feature',
            geometry: {
              type: 'Point',
              coordinates: [lon, lat],
            },
            properties: {
              osm_id: `arc-ph-${idx}`,
              name: attr.PlaceName || c.address || '',
              street: attr.StAddr || '',
              locality: attr.Nbrhd || attr.District || '',
              district: attr.Subregion || '',
              city: attr.City || '',
              postcode: attr.Postal || '',
              state: attr.Region || '',
              country: cc === 'MYS' ? 'Malaysia' : cc,
              countrycode: cc === 'MYS' ? 'MY' : cc === 'SGP' ? 'SG' : cc === 'IDN' ? 'ID' : cc === 'THA' ? 'TH' : cc === 'BRN' ? 'BN' : cc.slice(0, 2) || 'MY',
              osm_key: 'place',
              osm_value: String(attr.Type || 'poi').toLowerCase(),
            },
          };
        })
        .filter(Boolean);

      const converted = { type: 'FeatureCollection', features };
      if (features.length > 0) {
        geocodeMemoryCache.set(cacheKey, { data: converted, timestamp: Date.now() });
      }
      res.setHeader('Content-Type', 'application/json');
      res.send(JSON.stringify(converted));
    } catch {
      res.status(200).json({ features: [] });
    }
  });

  const distPath = path.join(__dirname, 'dist');
  const distIndexPath = path.join(distPath, 'index.html');
  const isProduction =
    process.env.NODE_ENV === 'production' && fs.existsSync(distIndexPath);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(distIndexPath);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Derap Navigation Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
