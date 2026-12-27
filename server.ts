import 'dotenv/config';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createSupabaseRouter } from './src/server/supabase.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const MAX_URL_LENGTH = 2048;
const MAX_REDIRECTS = 5;
const FETCH_TIMEOUT_MS = 6500;
const MAX_HTML_BYTES = 512 * 1024; // 512 KB
const MAX_IMAGE_BYTES = 6 * 1024 * 1024; // 6 MB

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const ALLOWED_IMAGE_MIME_PREFIXES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/bmp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'image/svg+xml',
];

interface ResolveCacheEntry {
  imageUrl: string;
  contentType?: string;
  resolved: boolean;
  expiresAt: number;
}

const resolveCache = new Map<string, ResolveCacheEntry>();
const RESOLVE_CACHE_TTL_MS = 15 * 60 * 1000;
const RESOLVE_CACHE_MAX_SIZE = 250;

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local & cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase();
  const ipVersion = net.isIP(ip);
  if (ipVersion === 4) {
    return isPrivateOrReservedIpv4(ip);
  }
  if (ipVersion === 6) {
    if (ip === '::' || ip === '::1') return true;
    // IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
    if (ip.startsWith('::ffff:')) {
      const rest = ip.slice(7);
      if (net.isIP(rest) === 4) {
        return isPrivateOrReservedIpv4(rest);
      }
      const hexParts = rest.split(':');
      if (hexParts.length === 2) {
        const hi = parseInt(hexParts[0], 16);
        const lo = parseInt(hexParts[1], 16);
        if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
          const v4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
          return isPrivateOrReservedIpv4(v4);
        }
      }
      return true;
    }
    // Unique local (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
    if (
      ip.startsWith('fc') ||
      ip.startsWith('fd') ||
      ip.startsWith('fe8') ||
      ip.startsWith('fe9') ||
      ip.startsWith('fea') ||
      ip.startsWith('feb') ||
      ip.startsWith('ff')
    ) {
      return true;
    }
    return false;
  }
  return true;
}

async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.length > MAX_URL_LENGTH) {
    throw new Error('URL inválida ou muito longa.');
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Formato de URL inválido.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Apenas links http:// ou https:// são permitidos.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs com credenciais embutidas não são permitidas.');
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw new Error('Porta não permitida na URL.');
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === 'metadata'
  ) {
    throw new Error('Endereço de destino não permitido.');
  }

  if (net.isIP(host) !== 0) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Endereço IP privado ou reservado não permitido.');
    }
    return parsed;
  }

  let records: { address: string }[];
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new Error('Não foi possível resolver o domínio informado.');
  }
  if (!records || records.length === 0) {
    throw new Error('Domínio sem endereço válido.');
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('Destino resolve para endereço privado não permitido.');
    }
  }
  return parsed;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&#38;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#34;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/\\u003d/gi, '=')
    .replace(/\\u0026/gi, '&')
    .replace(/\\u002f/gi, '/')
    .trim();
}

function extractKnownDirectUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();

    // Google Images direct link wrapper: https://www.google.com/imgres?imgurl=...
    if (host.includes('google.') && parsed.pathname.includes('/imgres')) {
      const imgurl = parsed.searchParams.get('imgurl');
      if (imgurl && /^https?:\/\//i.test(imgurl)) {
        return imgurl;
      }
    }

    // Google redirect wrapper: https://www.google.com/url?...&url=...
    if (host.includes('google.') && parsed.pathname === '/url') {
      const target = parsed.searchParams.get('url') || parsed.searchParams.get('q');
      if (target && /^https?:\/\//i.test(target)) {
        return target;
      }
    }

    // Google Drive file share links -> direct thumbnail endpoint
    if (host === 'drive.google.com') {
      const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
      const idParam = fileMatch?.[1] || parsed.searchParams.get('id');
      if (idParam) {
        return `https://drive.google.com/thumbnail?id=${encodeURIComponent(idParam)}&sz=w800`;
      }
    }
  } catch {
    // fallback to original URL
  }
  return rawUrl;
}

function parseTagAttributes(tagHtml: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(tagHtml)) !== null) {
    const key = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[key] = decodeHtmlEntities(val);
  }
  return attrs;
}

function extractImageFromHtml(html: string, baseUrl: string): string | null {
  const candidates: { priority: number; url: string }[] = [];

  const metaRegex = /<meta\b[^>]*>/gi;
  let metaMatch: RegExpExecArray | null;
  while ((metaMatch = metaRegex.exec(html)) !== null) {
    const attrs = parseTagAttributes(metaMatch[0]);
    const content = attrs.content;
    if (!content) continue;
    const prop = (attrs.property || '').toLowerCase();
    const name = (attrs.name || '').toLowerCase();
    const itemprop = (attrs.itemprop || '').toLowerCase();

    if (prop === 'og:image:secure_url' || prop === 'og:image') {
      candidates.push({ priority: 1, url: content });
    } else if (name === 'twitter:image' || name === 'twitter:image:src') {
      candidates.push({ priority: 2, url: content });
    } else if (itemprop === 'image') {
      candidates.push({ priority: 3, url: content });
    }
  }

  const linkRegex = /<link\b[^>]*>/gi;
  let linkMatch: RegExpExecArray | null;
  while ((linkMatch = linkRegex.exec(html)) !== null) {
    const attrs = parseTagAttributes(linkMatch[0]);
    const rel = (attrs.rel || '').toLowerCase();
    if (rel === 'image_src' && attrs.href) {
      candidates.push({ priority: 4, url: attrs.href });
    }
  }

  // Fallback for Google Images pages containing imgurl=...
  const imgUrlParamMatch = html.match(/[?&]imgurl=(https?%3A%2F%2F[^&"'<>\\\s]+)/i);
  if (imgUrlParamMatch?.[1]) {
    try {
      candidates.push({ priority: 5, url: decodeURIComponent(imgUrlParamMatch[1]) });
    } catch {
      // ignore malformed uri
    }
  }

  // Fallback for Google encrypted thumbnails embedded in share pages
  const gstaticMatch = html.match(/https:\/\/encrypted-tbn\d\.gstatic\.com\/images\?q=tbn:[^"'<>\\\s]+/i);
  if (gstaticMatch?.[0]) {
    candidates.push({ priority: 6, url: decodeHtmlEntities(gstaticMatch[0]) });
  }

  candidates.sort((a, b) => a.priority - b.priority);

  for (const item of candidates) {
    const raw = item.url.trim();
    if (!raw || raw.toLowerCase().startsWith('data:')) continue;
    try {
      const resolved = new URL(raw, baseUrl);
      if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
        return resolved.toString();
      }
    } catch {
      continue;
    }
  }

  return null;
}

async function readResponseBytesWithLimit(
  response: Response,
  maxBytes: number
): Promise<Buffer> {
  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredSize = Number(contentLengthHeader);
    if (Number.isFinite(declaredSize) && declaredSize > maxBytes) {
      throw new Error('Arquivo de imagem excede o limite permitido.');
    }
  }

  if (!response.body) {
    return Buffer.alloc(0);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
        throw new Error('Conteúdo excede o tamanho máximo suportado.');
      }
      chunks.push(value);
    }
  }

  return Buffer.concat(chunks.map((c) => Buffer.from(c)));
}

async function safeFetchWithRedirects(
  initialUrl: string,
  acceptHeader: string
): Promise<{ response: Response; finalUrl: string }> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const validatedUrl = await assertSafeExternalUrl(currentUrl);
    const response = await fetch(validatedUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        Accept: acceptHeader,
        'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
      },
    });

    if (
      response.status >= 300 &&
      response.status < 400 &&
      response.headers.get('location')
    ) {
      const location = response.headers.get('location')!;
      try {
        await response.body?.cancel();
      } catch {
        // ignore
      }
      const nextUrl = new URL(location, validatedUrl).toString();
      // If a redirect lands on Google imgres, short-circuit to its imgurl parameter
      currentUrl = extractKnownDirectUrl(nextUrl);
      continue;
    }

    return { response, finalUrl: validatedUrl.toString() };
  }

  throw new Error('Muitos redirecionamentos ao abrir o link da imagem.');
}

function getAllowedImageMime(contentTypeHeader: string | null): string | null {
  if (!contentTypeHeader) return null;
  const normalized = contentTypeHeader.split(';')[0].trim().toLowerCase();
  if (ALLOWED_IMAGE_MIME_PREFIXES.includes(normalized)) {
    return normalized;
  }
  return null;
}

function setResolveCache(key: string, entry: Omit<ResolveCacheEntry, 'expiresAt'>): void {
  if (resolveCache.size >= RESOLVE_CACHE_MAX_SIZE) {
    const firstKey = resolveCache.keys().next().value;
    if (firstKey) resolveCache.delete(firstKey);
  }
  resolveCache.set(key, {
    ...entry,
    expiresAt: Date.now() + RESOLVE_CACHE_TTL_MS,
  });
}

async function resolveExternalImageUrl(rawUrl: string): Promise<{
  imageUrl: string;
  contentType?: string;
  resolved: boolean;
}> {
  const trimmed = rawUrl.trim();
  const cached = resolveCache.get(trimmed);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      imageUrl: cached.imageUrl,
      contentType: cached.contentType,
      resolved: cached.resolved,
    };
  }

  const normalizedInitial = extractKnownDirectUrl(trimmed);
  const { response, finalUrl } = await safeFetchWithRedirects(
    normalizedInitial,
    'image/avif,image/webp,image/apng,image/svg+xml,image/*,text/html;q=0.8,*/*;q=0.5'
  );

  if (!response.ok) {
    try {
      await response.body?.cancel();
    } catch {
      // ignore
    }
    throw new Error(`O link retornou erro HTTP ${response.status}.`);
  }

  const contentType = response.headers.get('content-type') || '';
  const imageMime = getAllowedImageMime(contentType);

  if (imageMime) {
    try {
      await response.body?.cancel();
    } catch {
      // ignore
    }
    const result = {
      imageUrl: finalUrl,
      contentType: imageMime,
      resolved: finalUrl !== trimmed,
    };
    setResolveCache(trimmed, result);
    return result;
  }

  if (
    contentType.toLowerCase().includes('text/html') ||
    contentType.toLowerCase().includes('application/xhtml')
  ) {
    const htmlBuffer = await readResponseBytesWithLimit(response, MAX_HTML_BYTES);
    const html = htmlBuffer.toString('utf8');
    const extracted = extractImageFromHtml(html, finalUrl);
    if (!extracted) {
      throw new Error(
        'O link abre uma página sem imagem identificável. Tente copiar o link direto da imagem.'
      );
    }

    // Validate the extracted image URL against SSRF rules as well
    await assertSafeExternalUrl(extracted);

    const result = {
      imageUrl: extracted,
      resolved: true,
    };
    setResolveCache(trimmed, result);
    return result;
  }

  try {
    await response.body?.cancel();
  } catch {
    // ignore
  }
  throw new Error('O link não aponta para uma imagem suportada.');
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use('/api/supabase', createSupabaseRouter());

  app.get('/api/resolve-image', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    if (!rawUrl.trim()) {
      res.status(400).json({ ok: false, error: 'Informe uma URL válida.' });
      return;
    }

    try {
      const result = await resolveExternalImageUrl(rawUrl);
      res.setHeader('Cache-Control', 'public, max-age=600');
      res.json({
        ok: true,
        imageUrl: result.imageUrl,
        contentType: result.contentType ?? null,
        resolved: result.resolved,
      });
    } catch (err) {
      res.status(422).json({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Não foi possível extrair a imagem desse link.',
      });
    }
  });

  app.get('/api/image-proxy', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    if (!rawUrl.trim()) {
      res.status(400).send('URL inválida.');
      return;
    }

    try {
      let targetUrl = extractKnownDirectUrl(rawUrl.trim());
      let { response, finalUrl } = await safeFetchWithRedirects(
        targetUrl,
        'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.5'
      );

      if (!response.ok) {
        try {
          await response.body?.cancel();
        } catch {
          // ignore
        }
        res.status(502).send('Imagem indisponível.');
        return;
      }

      let imageMime = getAllowedImageMime(response.headers.get('content-type'));

      // If someone passed a share page directly to proxy, resolve once to its og:image
      if (!imageMime) {
        const ct = (response.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('text/html') || ct.includes('application/xhtml')) {
          const htmlBuf = await readResponseBytesWithLimit(response, MAX_HTML_BYTES);
          const extracted = extractImageFromHtml(htmlBuf.toString('utf8'), finalUrl);
          if (!extracted) {
            res.status(415).send('Nenhuma imagem encontrada no link.');
            return;
          }
          const retry = await safeFetchWithRedirects(
            extracted,
            'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.5'
          );
          response = retry.response;
          if (!response.ok) {
            try {
              await response.body?.cancel();
            } catch {
              // ignore
            }
            res.status(502).send('Imagem indisponível.');
            return;
          }
          imageMime = getAllowedImageMime(response.headers.get('content-type'));
        }
      }

      if (!imageMime) {
        try {
          await response.body?.cancel();
        } catch {
          // ignore
        }
        res.status(415).send('Tipo de arquivo não suportado como imagem.');
        return;
      }

      const imageBuffer = await readResponseBytesWithLimit(response, MAX_IMAGE_BYTES);
      res.setHeader('Content-Type', imageMime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      if (imageMime === 'image/svg+xml') {
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      }
      res.status(200).send(imageBuffer);
    } catch {
      res.status(502).send('Erro ao carregar imagem externa.');
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Brazuka Manager server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
