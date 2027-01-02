import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import express, { type Request, type Response, type NextFunction } from 'express';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCHEMA_SQL_CANDIDATES = [
  path.resolve(process.cwd(), 'supabase/schema.sql'),
  path.resolve(__dirname, '../../supabase/schema.sql'),
];

const CAREER_ID_REGEX = /^[a-zA-Z0-9_-]{1,120}$/;
const MAX_URL_LENGTH = 2048;
const MAX_GZIP_BASE64_CHARS = 8 * 1024 * 1024;
const SUPABASE_FETCH_TIMEOUT_MS = 18_000;
const DEFAULT_ADMIN_EMAIL = 'chatboostpro@gmail.com';

type UserRole = 'admin' | 'player';

interface AuthenticatedRequest extends Request {
  supabaseUser?: User;
  supabaseClient?: SupabaseClient;
  userRole?: UserRole;
  dbProfileRole?: UserRole | null;
  dbProfileExists?: boolean;
}

function getConfiguredAdminEmail(): string {
  return (process.env.ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL).trim().toLowerCase();
}

function isTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string; code?: string };
  const name = String(e.name || '').toLowerCase();
  const msg = String(e.message || '').toLowerCase();
  return (
    name === 'timeouterror' ||
    name === 'aborterror' ||
    e.code === '57014' ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('aborted')
  );
}

const fetchWithSupabaseTimeout: typeof fetch = (input, init) => {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    const timeoutSignal = AbortSignal.timeout(SUPABASE_FETCH_TIMEOUT_MS);
    const signal =
      init?.signal && typeof AbortSignal.any === 'function'
        ? AbortSignal.any([init.signal, timeoutSignal])
        : timeoutSignal;
    return fetch(input, { ...init, signal });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SUPABASE_FETCH_TIMEOUT_MS);
  return fetch(input, { ...init, signal: init?.signal ?? controller.signal }).finally(() =>
    clearTimeout(timer)
  );
};

function getSupabaseEnv(): { url: string; anonKey: string } | null {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const anonKey = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();

  if (!url || !anonKey) {
    return null;
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
  } catch {
    return null;
  }

  return { url, anonKey };
}

function createAnonSupabaseClient(): SupabaseClient | null {
  const env = getSupabaseEnv();
  if (!env) return null;
  return createClient(env.url, env.anonKey, {
    global: {
      fetch: fetchWithSupabaseTimeout,
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

function createServiceRoleSupabaseClient(): SupabaseClient | null {
  const env = getSupabaseEnv();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!env || !serviceKey) return null;
  return createClient(env.url, serviceKey, {
    global: {
      fetch: fetchWithSupabaseTimeout,
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

function createUserSupabaseClient(accessToken: string): SupabaseClient | null {
  const env = getSupabaseEnv();
  if (!env) return null;
  return createClient(env.url, env.anonKey, {
    global: {
      fetch: fetchWithSupabaseTimeout,
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

function sanitizeSafeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return null;
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 10 ? token : null;
}

const REFRESH_COOKIE_NAME = 'brazuka_rt';
const REFRESH_COOKIE_MAX_AGE_SEC = 60 * 60 * 24 * 90; // 90 dias

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const forwarded = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return forwarded.includes('https');
}

function setRefreshCookie(req: Request, res: Response, refreshToken: string): void {
  try {
    if (res.headersSent) return;
    const secure = isHttpsRequest(req);
    const expires = new Date(Date.now() + REFRESH_COOKIE_MAX_AGE_SEC * 1000).toUTCString();
    const attrs = [
      `${REFRESH_COOKIE_NAME}=${encodeURIComponent(refreshToken)}`,
      'Path=/api/supabase',
      `Max-Age=${REFRESH_COOKIE_MAX_AGE_SEC}`,
      `Expires=${expires}`,
      'HttpOnly',
      secure ? 'SameSite=None' : 'SameSite=Lax',
    ];
    if (secure) {
      attrs.push('Secure', 'Partitioned');
    }
    res.setHeader('Set-Cookie', attrs.join('; '));
  } catch (err) {
    console.warn('[supabase-auth] Falha ao gravar cookie de sessão:', err instanceof Error ? err.message : err);
  }
}

function clearRefreshCookie(req: Request, res: Response): void {
  try {
    if (res.headersSent) return;
    const secure = isHttpsRequest(req);
    const attrs = [
      `${REFRESH_COOKIE_NAME}=`,
      'Path=/api/supabase',
      'Max-Age=0',
      'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
      'HttpOnly',
      secure ? 'SameSite=None' : 'SameSite=Lax',
    ];
    if (secure) {
      attrs.push('Secure', 'Partitioned');
    }
    res.setHeader('Set-Cookie', attrs.join('; '));
  } catch {
    // ignore cookie clear error
  }
}

function shouldClearRefreshCookieOnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  if (isTimeoutError(err)) return false;
  const status = (err as { status?: number }).status;
  if (typeof status === 'number' && (status === 0 || status >= 500)) {
    return false;
  }
  return true;
}

function isMissingTableError(err: { message?: string; code?: string } | null | undefined): boolean {
  const msg = (err?.message || '').toLowerCase();
  const code = err?.code || '';
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (msg.includes('relation') && msg.includes('does not exist')) ||
    msg.includes('could not find the table')
  );
}

function formatSupabaseErrorMessage(
  err: { message?: string; code?: string } | null | undefined,
  fallback: string,
  context: 'default' | 'career' | 'global' = 'default'
): string {
  const msg = (err?.message || '').toLowerCase();
  const code = err?.code || '';

  if (isMissingTableError(err)) {
    return 'As tabelas do Supabase ainda não foram criadas ou atualizadas. Execute o arquivo supabase/schema.sql no SQL Editor do Supabase.';
  }
  if (code === '42703' || code === 'PGRST204' || code === '42P10') {
    return `A tabela do Supabase está desatualizada (código ${code}). Execute novamente o script supabase/schema.sql no SQL Editor do Supabase.`;
  }
  if (code === '42501' || msg.includes('row-level security')) {
    if (context === 'career') {
      return 'Permissão negada na tabela careers do Supabase (código 42501). Execute os comandos GRANT e policies do supabase/schema.sql no SQL Editor.';
    }
    return 'Permissão negada no Supabase (código 42501). Verifique os comandos GRANT e o perfil de administrador no schema.sql.';
  }
  if (code === '57014' || msg.includes('statement timeout')) {
    return 'O banco de dados demorou para responder (timeout). Tente salvar novamente.';
  }
  if (msg.includes('invalid login credentials')) {
    return 'E-mail ou senha inválidos.';
  }
  if (msg.includes('email not confirmed')) {
    return 'Confirme seu e-mail antes de entrar (ou desative a confirmação de e-mail em Authentication -> Providers -> Email no Supabase).';
  }
  if (msg.includes('user already registered')) {
    return 'Este e-mail já está cadastrado. Faça login com sua senha.';
  }
  if (msg.includes('password should be at least')) {
    return 'A senha deve ter pelo menos 6 caracteres.';
  }
  if (msg.includes('rate limit')) {
    return 'Muitas tentativas em sequência. Aguarde alguns instantes e tente novamente.';
  }
  if (code) {
    return `${fallback} (código ${code})`;
  }
  return fallback;
}

function sendCompressedJson(req: Request, res: Response, statusCode: number, payload: unknown): void {
  const jsonStr = JSON.stringify(payload);
  const rawBuf = Buffer.from(jsonStr, 'utf8');
  const acceptEncoding = String(req.headers['accept-encoding'] || '').toLowerCase();

  if (rawBuf.byteLength > 32 * 1024 && acceptEncoding.includes('gzip')) {
    try {
      const gzipped = zlib.gzipSync(rawBuf, { level: 6 });
      res.status(statusCode);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.send(gzipped);
      return;
    } catch {
      // fallback to uncompressed JSON
    }
  }

  res.status(statusCode);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.send(rawBuf);
}

interface CompressedSaveEnvelope {
  __bzm_gz: 1;
  encoding: 'gzip-base64';
  data: string;
}

function isCompressedSaveEnvelope(val: unknown): val is CompressedSaveEnvelope {
  if (!val || typeof val !== 'object') return false;
  const obj = val as Record<string, unknown>;
  return obj.__bzm_gz === 1 && obj.encoding === 'gzip-base64' && typeof obj.data === 'string';
}

/**
 * Compacta o JSON da carreira em um envelope plano (gzip+base64) dentro da coluna jsonb.
 * Reduz saves de ~3-6 MB (dezenas de milhares de chaves JSONB) para ~300 KB,
 * acelerando a escrita e leitura no PostgreSQL/Supabase em ~10-30x sem alterar o schema SQL.
 */
function packCareerForDatabase(saveData: unknown): CompressedSaveEnvelope | unknown {
  const jsonBuf = Buffer.from(JSON.stringify(saveData), 'utf8');
  if (jsonBuf.byteLength < 32 * 1024) {
    return saveData;
  }
  const gzipped = zlib.gzipSync(jsonBuf, { level: 6 });
  return {
    __bzm_gz: 1,
    encoding: 'gzip-base64',
    data: gzipped.toString('base64'),
  };
}

function unpackCareerFromDatabase(rawSaveData: unknown): unknown {
  if (!isCompressedSaveEnvelope(rawSaveData)) {
    return rawSaveData;
  }
  const compressed = Buffer.from(rawSaveData.data, 'base64');
  if (compressed.length < 2 || compressed[0] !== 0x1f || compressed[1] !== 0x8b) {
    throw new Error('Envelope compactado inválido.');
  }
  const decompressed = zlib.gunzipSync(compressed, {
    maxOutputLength: 20 * 1024 * 1024,
  });
  return JSON.parse(decompressed.toString('utf8'));
}

async function resolveUserProfileAndRole(
  client: SupabaseClient,
  user: User
): Promise<{
  displayName: string;
  favoriteClubId: string | null;
  role: UserRole;
  dbRole: UserRole | null;
  dbProfileExists: boolean;
}> {
  const userEmail = (user.email ?? '').trim().toLowerCase();
  const adminEmail = getConfiguredAdminEmail();

  let dbRole: UserRole | null = null;
  let dbProfileExists = false;
  let dbDisplayName: string | null = null;
  let dbFavoriteClubId: string | null = null;

  try {
    const { data: prof } = await client
      .from('profiles')
      .select('display_name, favorite_club_id, role')
      .eq('id', user.id)
      .maybeSingle();

    if (prof) {
      dbProfileExists = true;
      dbDisplayName = typeof prof.display_name === 'string' ? prof.display_name : null;
      dbFavoriteClubId = typeof prof.favorite_club_id === 'string' ? prof.favorite_club_id : null;
      if (prof.role === 'admin' || prof.role === 'player') {
        dbRole = prof.role;
      }
    }
  } catch {
    // Fallback if profiles table isn't created yet
  }

  const isDesignatedAdmin = Boolean(userEmail && userEmail === adminEmail);
  const role: UserRole = dbRole === 'admin' || isDesignatedAdmin ? 'admin' : 'player';

  const fallbackName =
    dbDisplayName?.trim() ||
    (typeof user.user_metadata?.display_name === 'string' && user.user_metadata.display_name.trim()) ||
    (role === 'admin' ? 'Administrador' : user.email ? user.email.split('@')[0] : 'Treinador');

  return {
    displayName: fallbackName,
    favoriteClubId: dbFavoriteClubId,
    role,
    dbRole,
    dbProfileExists,
  };
}

function buildPublicUserPayload(
  user: User,
  resolved: { displayName: string; favoriteClubId: string | null; role: UserRole }
) {
  return {
    id: user.id,
    email: user.email ?? '',
    displayName: resolved.displayName,
    favoriteClubId: resolved.favoriteClubId,
    role: resolved.role,
    isAdmin: resolved.role === 'admin',
  };
}

async function requireSupabaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const anonClient = createAnonSupabaseClient();
  if (!anonClient) {
    res.status(503).json({
      ok: false,
      code: 'SUPABASE_NOT_CONFIGURED',
      error:
        'Supabase ainda não configurado no servidor. Defina SUPABASE_URL e SUPABASE_ANON_KEY nas variáveis de ambiente.',
    });
    return;
  }

  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      ok: false,
      error: 'Sessão não autenticada. Faça login para acessar a nuvem.',
    });
    return;
  }

  try {
    const { data, error } = await anonClient.auth.getUser(token);
    if (error || !data.user) {
      res.status(401).json({
        ok: false,
        error: 'Sessão expirada ou inválida. Entre novamente.',
      });
      return;
    }

    const userClient = createUserSupabaseClient(token);
    if (!userClient) {
      res.status(503).json({
        ok: false,
        code: 'SUPABASE_NOT_CONFIGURED',
        error: 'Supabase indisponível no momento.',
      });
      return;
    }

    req.supabaseUser = data.user;
    req.supabaseClient = userClient;
    next();
  } catch (err) {
    if (isTimeoutError(err)) {
      res.status(504).json({
        ok: false,
        error: 'Tempo limite esgotado ao validar a sessão com o Supabase. Tente novamente.',
      });
      return;
    }
    res.status(401).json({
      ok: false,
      error: 'Não foi possível validar a autenticação.',
    });
  }
}

async function requireSupabaseAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.supabaseUser || !req.supabaseClient) {
      res.status(401).json({
        ok: false,
        error: 'Sessão não autenticada.',
      });
      return;
    }

    const resolved = await resolveUserProfileAndRole(req.supabaseClient, req.supabaseUser);
    req.userRole = resolved.role;
    req.dbProfileRole = resolved.dbRole;
    req.dbProfileExists = resolved.dbProfileExists;

    if (resolved.role !== 'admin') {
      res.status(403).json({
        ok: false,
        error: 'Ação restrita ao administrador do jogo.',
      });
      return;
    }
    next();
  } catch (err) {
    if (isTimeoutError(err)) {
      res.status(504).json({
        ok: false,
        error: 'Tempo limite esgotado ao verificar permissão de administrador.',
      });
      return;
    }
    res.status(500).json({
      ok: false,
      error: 'Não foi possível validar a permissão de administrador.',
    });
  }
}

function sanitizeCustomPackPayload(rawPack: Record<string, unknown>) {
  const sanitizedClubs: Record<string, Record<string, unknown>> = {};
  const clubRows: Array<Record<string, unknown>> = [];

  if (rawPack.clubs && typeof rawPack.clubs === 'object') {
    for (const [clubId, override] of Object.entries(
      rawPack.clubs as Record<string, Record<string, unknown>>
    )) {
      if (!CAREER_ID_REGEX.test(clubId) || !override || typeof override !== 'object') continue;

      const cleanLogo = sanitizeSafeHttpUrl(override.logoUrl);
      const cleanNome =
        typeof override.nome === 'string' && override.nome.trim()
          ? override.nome.trim().slice(0, 80)
          : undefined;
      const cleanNomeCompleto =
        typeof override.nomeCompleto === 'string' && override.nomeCompleto.trim()
          ? override.nomeCompleto.trim().slice(0, 120)
          : undefined;
      const cleanEstadio =
        typeof override.estadio === 'string' && override.estadio.trim()
          ? override.estadio.trim().slice(0, 100)
          : undefined;
      const cleanCapacidade =
        typeof override.capacidade === 'number' &&
        Number.isFinite(override.capacidade) &&
        override.capacidade > 0
          ? Math.round(override.capacidade)
          : undefined;
      const cleanReputacao =
        typeof override.reputacao === 'number' &&
        Number.isFinite(override.reputacao) &&
        override.reputacao >= 1 &&
        override.reputacao <= 100
          ? Math.round(override.reputacao)
          : undefined;

      const cleanSquad = Array.isArray(override.customSquad)
        ? override.customSquad.slice(0, 60).map((player: Record<string, unknown>) => {
            const copy = { ...player };
            delete copy.photoUrl;
            delete copy.foto_url;
            return copy;
          })
        : undefined;

      const entry: Record<string, unknown> = { clubId };
      if (cleanLogo) entry.logoUrl = cleanLogo;
      if (cleanNome) entry.nome = cleanNome;
      if (cleanNomeCompleto) entry.nomeCompleto = cleanNomeCompleto;
      if (cleanEstadio) entry.estadio = cleanEstadio;
      if (cleanCapacidade) entry.capacidade = cleanCapacidade;
      if (cleanReputacao) entry.reputacao = cleanReputacao;
      if (cleanSquad && cleanSquad.length >= 11) entry.customSquad = cleanSquad;

      sanitizedClubs[clubId] = entry;
      clubRows.push({
        club_id: clubId,
        logo_url: cleanLogo ?? null,
        nome: cleanNome ?? null,
        nome_completo: cleanNomeCompleto ?? null,
        estadio: cleanEstadio ?? null,
        capacidade: cleanCapacidade ?? null,
        reputacao: cleanReputacao ?? null,
        custom_squad: cleanSquad && cleanSquad.length >= 11 ? cleanSquad : null,
        player_photos: null,
      });
    }
  }

  const sanitizedTrophies: Record<string, string> = {};
  const trophyRows: Array<{ competition_key: string; trophy_url: string }> = [];
  if (rawPack.competitionTrophies && typeof rawPack.competitionTrophies === 'object') {
    for (const [key, val] of Object.entries(
      rawPack.competitionTrophies as Record<string, unknown>
    )) {
      const cleanKey = key.trim().toLowerCase().slice(0, 64);
      const safeUrl = sanitizeSafeHttpUrl(val);
      if (cleanKey && safeUrl && CAREER_ID_REGEX.test(cleanKey)) {
        sanitizedTrophies[cleanKey] = safeUrl;
        trophyRows.push({ competition_key: cleanKey, trophy_url: safeUrl });
      }
    }
  }

  const sanitizedLogos: Record<string, string> = {};
  if (rawPack.competitionLogos && typeof rawPack.competitionLogos === 'object') {
    for (const [key, val] of Object.entries(
      rawPack.competitionLogos as Record<string, unknown>
    )) {
      const cleanKey = key.trim().toLowerCase().slice(0, 64);
      const safeUrl = sanitizeSafeHttpUrl(val);
      if (cleanKey && safeUrl && CAREER_ID_REGEX.test(cleanKey)) {
        sanitizedLogos[cleanKey] = safeUrl;
      }
    }
  }

  // Sanitiza recursivamente o registro de seasonPacks (rejeita base64/data:/javascript:/blob: e remove foto_url/photoUrl)
  const sanitizeSeasonPacksValue = (value: unknown, depth = 0): unknown => {
    if (depth > 10 || value === null || value === undefined) return value;
    if (typeof value === 'string') {
      const lower = value.trim().toLowerCase();
      if (
        lower.startsWith('data:') ||
        lower.startsWith('javascript:') ||
        lower.startsWith('blob:')
      ) {
        return '';
      }
      return value;
    }
    if (Array.isArray(value)) {
      return value.map((item) => sanitizeSeasonPacksValue(item, depth + 1));
    }
    if (typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (k === 'photoUrl' || k === 'foto_url' || k === 'playerPhotoOverrides') continue;
        if (k === 'escudoUrl' || k === 'logoUrl' || k === 'trofeuUrl' || k === 'trophyUrl') {
          const safe = sanitizeSafeHttpUrl(v);
          if (safe) out[k] = safe;
          continue;
        }
        out[k] = sanitizeSeasonPacksValue(v, depth + 1);
      }
      return out;
    }
    return value;
  };

  const cleanSeasonPacks =
    rawPack.seasonPacks && typeof rawPack.seasonPacks === 'object'
      ? sanitizeSeasonPacksValue(rawPack.seasonPacks)
      : undefined;

  const cleanPack = {
    version: 1,
    updatedAt: new Date().toISOString(),
    clubs: sanitizedClubs,
    competitionTrophies: sanitizedTrophies,
    ...(Object.keys(sanitizedLogos).length > 0 ? { competitionLogos: sanitizedLogos } : {}),
    ...(cleanSeasonPacks ? { seasonPacks: cleanSeasonPacks } : {}),
  };

  return { cleanPack, clubRows, trophyRows };
}

export function createSupabaseRouter(): express.Router {
  const router = express.Router();

  // Parsing seguro compatível com Vercel Serverless Functions (evita travamento caso o runtime
  // já tenha lido/pré-parseado req.body) + suporte a envelope JSON { gzipBase64 } e gzip binário legado.
  const jsonParser = express.json({ limit: '15mb' });
  const rawParser = express.raw({ type: 'application/octet-stream', limit: '15mb' });

  router.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') {
      next();
      return;
    }

    if (req.body !== undefined) {
      if (typeof req.body === 'string') {
        try {
          req.body = req.body.trim() ? JSON.parse(req.body) : {};
        } catch {
          res.status(400).json({ ok: false, error: 'Formato JSON inválido.' });
          return;
        }
      } else if (Buffer.isBuffer(req.body)) {
        const payloadEnc = String(req.headers['x-payload-encoding'] || '').toLowerCase();
        if (payloadEnc === 'gzip') {
          try {
            const decompressed = zlib.gunzipSync(req.body, {
              maxOutputLength: 20 * 1024 * 1024,
            });
            req.body = JSON.parse(decompressed.toString('utf8'));
          } catch {
            res.status(400).json({
              ok: false,
              error: 'Não foi possível ler os dados compactados enviados ao servidor.',
            });
            return;
          }
        } else {
          const ct = String(req.headers['content-type'] || '').toLowerCase();
          if (ct.includes('application/json')) {
            try {
              const text = req.body.toString('utf8');
              req.body = text.trim() ? JSON.parse(text) : {};
            } catch {
              res.status(400).json({ ok: false, error: 'Formato JSON inválido.' });
              return;
            }
          }
        }
      }
      next();
      return;
    }

    const ct = String(req.headers['content-type'] || '').toLowerCase();
    if (ct.includes('application/octet-stream')) {
      rawParser(req, res, (err) => {
        if (err) {
          next(err);
          return;
        }
        const payloadEnc = String(req.headers['x-payload-encoding'] || '').toLowerCase();
        if (payloadEnc === 'gzip' && Buffer.isBuffer(req.body)) {
          try {
            const decompressed = zlib.gunzipSync(req.body, {
              maxOutputLength: 20 * 1024 * 1024,
            });
            req.body = JSON.parse(decompressed.toString('utf8'));
          } catch {
            res.status(400).json({
              ok: false,
              error: 'Não foi possível ler os dados compactados enviados ao servidor.',
            });
            return;
          }
        }
        next();
      });
      return;
    }

    jsonParser(req, res, next);
  });

  // Descompacta envelopes JSON padrão { gzipBase64: "..." } enviados pelo navegador
  router.use((req, res, next) => {
    if (
      req.body &&
      typeof req.body === 'object' &&
      !Buffer.isBuffer(req.body) &&
      typeof req.body.gzipBase64 === 'string'
    ) {
      const b64 = req.body.gzipBase64;
      if (b64.length > MAX_GZIP_BASE64_CHARS) {
        res.status(413).json({
          ok: false,
          error: 'O tamanho do save excedeu o limite suportado pelo servidor (HTTP 413).',
        });
        return;
      }
      try {
        const compressed = Buffer.from(b64, 'base64');
        if (compressed.length < 2 || compressed[0] !== 0x1f || compressed[1] !== 0x8b) {
          res.status(400).json({
            ok: false,
            error: 'Cabeçalho de dados compactados inválido.',
          });
          return;
        }
        const decompressed = zlib.gunzipSync(compressed, {
          maxOutputLength: 20 * 1024 * 1024,
        });
        req.body = JSON.parse(decompressed.toString('utf8'));
      } catch {
        res.status(400).json({
          ok: false,
          error: 'Não foi possível ler os dados compactados enviados ao servidor.',
        });
        return;
      }
    }
    next();
  });

  // Download do schema SQL pronto para colar no Supabase SQL Editor
  router.get('/schema.sql', async (_req, res) => {
    for (const candidate of SCHEMA_SQL_CANDIDATES) {
      try {
        const sql = await fs.readFile(candidate, 'utf8');
        res.setHeader('Content-Type', 'text/sql; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="brazuka-manager-supabase-schema.sql"'
        );
        res.status(200).send(sql);
        return;
      } catch {
        // try next candidate path
      }
    }
    res.status(404).json({ ok: false, error: 'Arquivo schema.sql não encontrado.' });
  });

  // --------------------------------------------------------------------------
  // AUTH: Cadastro (Sign Up)
  // --------------------------------------------------------------------------
  router.post('/auth/signup', async (req, res) => {
    const client = createAnonSupabaseClient();
    if (!client) {
      res.status(503).json({
        ok: false,
        code: 'SUPABASE_NOT_CONFIGURED',
        error:
          'Configure SUPABASE_URL e SUPABASE_ANON_KEY nos Secrets do projeto para ativar o cadastro na nuvem.',
      });
      return;
    }

    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const displayName =
      typeof req.body?.displayName === 'string' ? req.body.displayName.trim().slice(0, 60) : '';

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ ok: false, error: 'Informe um endereço de e-mail válido.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ ok: false, error: 'A senha deve ter entre 6 e 128 caracteres.' });
      return;
    }

    try {
      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: {
          data: {
            display_name: displayName || email.split('@')[0],
          },
        },
      });

      if (error) {
        res.status(400).json({
          ok: false,
          error: formatSupabaseErrorMessage(error, 'Não foi possível criar a conta.'),
        });
        return;
      }

      if (!data.user) {
        res.status(400).json({ ok: false, error: 'Não foi possível concluir o cadastro.' });
        return;
      }

      if (!data.session) {
        res.status(200).json({
          ok: true,
          requiresEmailConfirmation: true,
          message:
            'Conta criada! Verifique sua caixa de entrada para confirmar o e-mail e depois faça login.',
        });
        return;
      }

      const userClient = createUserSupabaseClient(data.session.access_token);
      const resolved = userClient
        ? await resolveUserProfileAndRole(userClient, data.user)
        : {
            displayName: displayName || email.split('@')[0],
            favoriteClubId: null,
            role: (email === getConfiguredAdminEmail() ? 'admin' : 'player') as UserRole,
          };

      setRefreshCookie(req, res, data.session.refresh_token);

      res.status(201).json({
        ok: true,
        requiresEmailConfirmation: false,
        session: {
          accessToken: data.session.access_token,
          refreshToken: data.session.refresh_token,
          expiresAt: data.session.expires_at ?? null,
        },
        user: buildPublicUserPayload(data.user, resolved),
      });
    } catch {
      res.status(500).json({ ok: false, error: 'Erro interno ao criar conta no Supabase.' });
    }
  });

  // --------------------------------------------------------------------------
  // AUTH: Login (Sign In)
  // --------------------------------------------------------------------------
  router.post('/auth/login', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    const client = createAnonSupabaseClient();
    if (!client) {
      res.status(503).json({
        ok: false,
        code: 'SUPABASE_NOT_CONFIGURED',
        error:
          'Configure SUPABASE_URL e SUPABASE_ANON_KEY nos Secrets do projeto para ativar o login na nuvem.',
      });
      return;
    }

    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ ok: false, error: 'Informe e-mail e senha para entrar.' });
      return;
    }

    try {
      const { data, error } = await client.auth.signInWithPassword({ email, password });

      if (error || !data.session || !data.user) {
        const authStatus = typeof (error as { status?: number } | null)?.status === 'number'
          ? (error as { status?: number }).status!
          : 0;
        console.error('[supabase-auth-login]', JSON.stringify({
          status: authStatus || null,
          code: (error as { code?: string } | null)?.code ?? null,
          message: error?.message ?? 'missing session or user',
          at: new Date().toISOString(),
        }));
        if (authStatus >= 500) {
          res.status(502).json({
            ok: false,
            code: 'AUTH_UPSTREAM_ERROR',
            error: `O serviço de autenticação do Supabase retornou erro (HTTP ${authStatus}). Tente novamente em instantes.`,
          });
          return;
        }
        const msgLower = String(error?.message || '').toLowerCase();
        if (msgLower.includes('fetch failed') || msgLower.includes('network') || msgLower.includes('timeout')) {
          res.status(504).json({
            ok: false,
            code: 'AUTH_NETWORK_ERROR',
            error: 'Não foi possível alcançar o servidor de login do Supabase. Tente novamente.',
          });
          return;
        }
        res.status(401).json({
          ok: false,
          error: formatSupabaseErrorMessage(error, 'E-mail ou senha inválidos.'),
        });
        return;
      }

      const userClient = createUserSupabaseClient(data.session.access_token);
      const resolved = userClient
        ? await resolveUserProfileAndRole(userClient, data.user)
        : {
            displayName: email.split('@')[0],
            favoriteClubId: null,
            role: (email === getConfiguredAdminEmail() ? 'admin' : 'player') as UserRole,
          };

      setRefreshCookie(req, res, data.session.refresh_token);

      res.status(200).json({
        ok: true,
        session: {
          accessToken: data.session.access_token,
          refreshToken: data.session.refresh_token,
          expiresAt: data.session.expires_at ?? null,
        },
        user: buildPublicUserPayload(data.user, resolved),
      });
    } catch (err) {
      console.error('[supabase-auth-login:exception]', err instanceof Error ? err.message : String(err));
      if (isTimeoutError(err)) {
        res.status(504).json({
          ok: false,
          error: 'Tempo limite esgotado ao autenticar no Supabase. Tente novamente.',
        });
        return;
      }
      res.status(500).json({ ok: false, error: 'Erro interno ao autenticar no Supabase.' });
    }
  });

  // --------------------------------------------------------------------------
  // AUTH: Refresh Session
  // --------------------------------------------------------------------------
  router.post('/auth/refresh', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    const client = createAnonSupabaseClient();
    if (!client) {
      res
        .status(503)
        .json({ ok: false, code: 'SUPABASE_NOT_CONFIGURED', error: 'Supabase não configurado.' });
      return;
    }

    const cookies = parseCookies(req);
    const refreshToken =
      (typeof req.body?.refreshToken === 'string' && req.body.refreshToken.trim()) ||
      cookies[REFRESH_COOKIE_NAME] ||
      '';
    if (!refreshToken) {
      res.status(401).json({ ok: false, error: 'Sessão ausente. Faça login novamente.' });
      return;
    }

    try {
      const { data, error } = await client.auth.refreshSession({ refresh_token: refreshToken });
      if (error || !data.session || !data.user) {
        if (shouldClearRefreshCookieOnError(error)) {
          clearRefreshCookie(req, res);
        }
        res.status(401).json({ ok: false, error: 'Sessão expirada. Faça login novamente.' });
        return;
      }

      setRefreshCookie(req, res, data.session.refresh_token);

      const userClient = createUserSupabaseClient(data.session.access_token);
      const resolved = userClient
        ? await resolveUserProfileAndRole(userClient, data.user)
        : {
            displayName: data.user.email?.split('@')[0] || 'Treinador',
            favoriteClubId: null,
            role: 'player' as UserRole,
          };

      res.status(200).json({
        ok: true,
        session: {
          accessToken: data.session.access_token,
          refreshToken: data.session.refresh_token,
          expiresAt: data.session.expires_at ?? null,
        },
        user: buildPublicUserPayload(data.user, resolved),
      });
    } catch {
      res.status(500).json({ ok: false, error: 'Não foi possível renovar a sessão.' });
    }
  });

  // --------------------------------------------------------------------------
  // AUTH: Restore Session from HttpOnly Cookie (sem localStorage)
  // --------------------------------------------------------------------------
  router.get('/auth/session', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    const client = createAnonSupabaseClient();
    if (!client) {
      res.status(200).json({
        ok: false,
        code: 'SUPABASE_NOT_CONFIGURED',
        error: 'Supabase não configurado.',
      });
      return;
    }

    const cookies = parseCookies(req);
    const refreshToken = cookies[REFRESH_COOKIE_NAME] || '';
    if (!refreshToken) {
      res.status(200).json({ ok: false, unauthenticated: true });
      return;
    }

    try {
      const { data, error } = await client.auth.refreshSession({ refresh_token: refreshToken });
      if (error || !data.session || !data.user) {
        if (shouldClearRefreshCookieOnError(error)) {
          clearRefreshCookie(req, res);
        }
        res.status(200).json({ ok: false, unauthenticated: true });
        return;
      }

      setRefreshCookie(req, res, data.session.refresh_token);

      const userClient = createUserSupabaseClient(data.session.access_token);
      const resolved = userClient
        ? await resolveUserProfileAndRole(userClient, data.user)
        : {
            displayName: data.user.email?.split('@')[0] || 'Treinador',
            favoriteClubId: null,
            role: (data.user.email?.toLowerCase() === getConfiguredAdminEmail()
              ? 'admin'
              : 'player') as UserRole,
          };

      res.status(200).json({
        ok: true,
        session: {
          accessToken: data.session.access_token,
          refreshToken: data.session.refresh_token,
          expiresAt: data.session.expires_at ?? null,
        },
        user: buildPublicUserPayload(data.user, resolved),
      });
    } catch {
      res.status(200).json({ ok: false, unauthenticated: true });
    }
  });

  // --------------------------------------------------------------------------
  // AUTH: Logout (limpa cookie de sessão)
  // --------------------------------------------------------------------------
  router.post('/auth/logout', (req, res) => {
    clearRefreshCookie(req, res);
    res.status(200).json({ ok: true });
  });

  // --------------------------------------------------------------------------
  // AUTH: Perfil Atual
  // --------------------------------------------------------------------------
  router.get('/auth/me', requireSupabaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const user = req.supabaseUser!;
      const client = req.supabaseClient!;
      const resolved = await resolveUserProfileAndRole(client, user);
      res.status(200).json({
        ok: true,
        user: buildPublicUserPayload(user, resolved),
      });
    } catch {
      res.status(500).json({ ok: false, error: 'Erro ao carregar dados do perfil.' });
    }
  });

  // --------------------------------------------------------------------------
  // GLOBAL GAME DATABASE (Público para leitura; SOMENTE ADMIN pode escrever)
  // --------------------------------------------------------------------------
  router.get('/global-db', async (req, res) => {
    const token = extractBearerToken(req);
    const anonClient = createAnonSupabaseClient();
    const userClient = token ? createUserSupabaseClient(token) : null;
    const serviceClient = createServiceRoleSupabaseClient();
    // Para leitura pública do catálogo oficial (escudos, troféus e overrides),
    // usa userClient quando autenticado; quando visitante anônimo, prefere serviceClient
    // (se configurado no servidor) ou anonClient.
    const primaryClient = userClient ?? serviceClient ?? anonClient;

    if (!primaryClient) {
      res.status(200).json({ ok: true, pack: null, updatedAt: null });
      return;
    }

    const queryGlobalTables = (c: SupabaseClient) =>
      Promise.all([
        c
          .from('global_game_database')
          .select('pack_data, clubs_count, trophies_count, updated_at')
          .eq('id', 'official')
          .maybeSingle(),
        c
          .from('global_club_overrides')
          .select(
            'club_id, logo_url, nome, nome_completo, estadio, capacidade, reputacao, custom_squad, player_photos, updated_at'
          ),
        c
          .from('global_competition_trophies')
          .select('competition_key, trophy_url, updated_at'),
      ]);

    try {
      let [mainRes, clubsRes, trophiesRes] = await queryGlobalTables(primaryClient);

      let anyErrored = Boolean(mainRes.error || clubsRes.error || trophiesRes.error);
      let hasAnyData = Boolean(
        mainRes.data ||
          (Array.isArray(clubsRes.data) && clubsRes.data.length > 0) ||
          (Array.isArray(trophiesRes.data) && trophiesRes.data.length > 0)
      );

      // Fallback seguro apenas para leitura do catálogo público quando SUPABASE_SERVICE_ROLE_KEY existir no servidor
      // (cobre tanto erro 42501 parcial quanto retorno vazio por RLS restrito ao role anon)
      if ((anyErrored || !hasAnyData) && serviceClient && primaryClient !== serviceClient) {
        const [sMain, sClubs, sTrophies] = await queryGlobalTables(serviceClient);
        const sHasData = Boolean(
          sMain.data ||
            (Array.isArray(sClubs.data) && sClubs.data.length > 0) ||
            (Array.isArray(sTrophies.data) && sTrophies.data.length > 0)
        );
        if (sHasData || (!sMain.error && !sClubs.error && !sTrophies.error)) {
          mainRes = sMain;
          clubsRes = sClubs;
          trophiesRes = sTrophies;
          anyErrored = Boolean(mainRes.error || clubsRes.error || trophiesRes.error);
          hasAnyData = sHasData;
        }
      }

      const allErrored = Boolean(mainRes.error && clubsRes.error && trophiesRes.error);
      const firstErr = mainRes.error ?? clubsRes.error ?? trophiesRes.error;

      if (allErrored) {
        const isPermDenied = firstErr?.code === '42501';
        res.status(200).json({
          ok: true,
          pack: null,
          updatedAt: null,
          schemaMissing: isMissingTableError(firstErr),
          permissionDenied: isPermDenied,
          errorCode: firstErr?.code ?? null,
          errorMessage: isPermDenied
            ? 'Sem permissão de leitura nas tabelas globais do Supabase. Execute o comando GRANT SELECT no SQL Editor do Supabase.'
            : formatSupabaseErrorMessage(
                firstErr,
                'Não foi possível ler a Base Oficial do Supabase.'
              ),
        });
        return;
      }

      // Base vinda de global_game_database.pack_data
      const basePack =
        mainRes.data?.pack_data && typeof mainRes.data.pack_data === 'object'
          ? (mainRes.data.pack_data as Record<string, unknown>)
          : {};

      const mergedClubs: Record<string, Record<string, unknown>> = {};
      if (basePack.clubs && typeof basePack.clubs === 'object') {
        for (const [clubId, rawOverride] of Object.entries(
          basePack.clubs as Record<string, Record<string, unknown>>
        )) {
          if (!rawOverride || typeof rawOverride !== 'object') continue;
          mergedClubs[clubId] = { ...rawOverride, clubId };
        }
      }

      // Mescla também as linhas normalizadas de global_club_overrides
      if (Array.isArray(clubsRes.data)) {
        for (const row of clubsRes.data as Array<Record<string, unknown>>) {
          const clubId = typeof row.club_id === 'string' ? row.club_id.trim() : '';
          if (!clubId) continue;
          const prev: Record<string, unknown> = mergedClubs[clubId]
            ? { ...mergedClubs[clubId] }
            : { clubId };

          const logo = sanitizeSafeHttpUrl(row.logo_url);
          if (logo) prev.logoUrl = logo;
          if (typeof row.nome === 'string' && row.nome.trim()) prev.nome = row.nome.trim();
          if (typeof row.nome_completo === 'string' && row.nome_completo.trim()) {
            prev.nomeCompleto = row.nome_completo.trim();
          }
          if (typeof row.estadio === 'string' && row.estadio.trim()) {
            prev.estadio = row.estadio.trim();
          }
          if (typeof row.capacidade === 'number' && row.capacidade > 0) {
            prev.capacidade = Math.round(row.capacidade);
          }
          if (typeof row.reputacao === 'number' && row.reputacao >= 1 && row.reputacao <= 100) {
            prev.reputacao = Math.round(row.reputacao);
          }
          if (Array.isArray(row.custom_squad) && row.custom_squad.length >= 11) {
            prev.customSquad = row.custom_squad;
          }

          mergedClubs[clubId] = prev;
        }
      }

      const mergedTrophies: Record<string, string> = {};
      if (basePack.competitionTrophies && typeof basePack.competitionTrophies === 'object') {
        for (const [k, v] of Object.entries(
          basePack.competitionTrophies as Record<string, unknown>
        )) {
          const safe = sanitizeSafeHttpUrl(v);
          if (safe && k.trim()) mergedTrophies[k.trim()] = safe;
        }
      }
      if (Array.isArray(trophiesRes.data)) {
        for (const row of trophiesRes.data as Array<Record<string, unknown>>) {
          const key = typeof row.competition_key === 'string' ? row.competition_key.trim() : '';
          const safe = sanitizeSafeHttpUrl(row.trophy_url);
          if (key && safe) {
            mergedTrophies[key] = safe;
          }
        }
      }

      const clubsCount = Object.keys(mergedClubs).length;
      const trophiesCount = Object.keys(mergedTrophies).length;
      const updatedAt = mainRes.data?.updated_at ?? null;

      if (clubsCount === 0 && trophiesCount === 0 && !mainRes.data) {
        res.status(200).json({
          ok: true,
          pack: null,
          clubsCount: 0,
          trophiesCount: 0,
          updatedAt: null,
          warningCode: firstErr?.code ?? null,
        });
        return;
      }

      const { cleanPack } = sanitizeCustomPackPayload({
        version: 1,
        updatedAt: updatedAt ?? new Date().toISOString(),
        clubs: mergedClubs,
        competitionTrophies: mergedTrophies,
        competitionLogos: basePack.competitionLogos,
        seasonPacks: basePack.seasonPacks,
      });

      sendCompressedJson(req, res, 200, {
        ok: true,
        pack: cleanPack,
        clubsCount,
        trophiesCount,
        updatedAt,
      });
    } catch (err) {
      console.warn('[Supabase global-db unexpected error]', err instanceof Error ? err.message : err);
      res.status(200).json({ ok: true, pack: null, updatedAt: null });
    }
  });

  const handleSaveGlobalDb = async (req: AuthenticatedRequest, res: Response) => {
      const rawPack = req.body?.pack;
      if (!rawPack || typeof rawPack !== 'object') {
        res.status(400).json({ ok: false, error: 'Pacote de base oficial inválido.' });
        return;
      }

      const { cleanPack, clubRows, trophyRows } = sanitizeCustomPackPayload(
        rawPack as Record<string, unknown>
      );

      try {
        const user = req.supabaseUser!;
        const client = req.supabaseClient!;

        const { error: mainErr } = await client.from('global_game_database').upsert(
          {
            id: 'official',
            version: 1,
            clubs_count: clubRows.length,
            trophies_count: trophyRows.length,
            pack_data: cleanPack,
            updated_by: user.id,
          },
          { onConflict: 'id' }
        );

        if (mainErr) {
          console.error('[supabase-save-global-db]', {
            stage: 'global_game_database',
            code: mainErr.code ?? null,
            message: mainErr.message ?? null,
            details: mainErr.details ?? null,
            hint: mainErr.hint ?? null,
            clubsCount: clubRows.length,
            trophiesCount: trophyRows.length,
          });
          const rlsHint =
            (mainErr.code === '42501' || (mainErr.message || '').toLowerCase().includes('row-level security')) &&
            req.dbProfileRole !== 'admin'
              ? req.dbProfileExists
                ? ` O perfil em public.profiles está como "${req.dbProfileRole ?? 'indefinido'}" em vez de "admin".`
                : ' O registro deste usuário ainda não existe em public.profiles.'
              : '';
          res.status(mainErr.code === '42501' ? 403 : 500).json({
            ok: false,
            code: mainErr.code,
            dbProfileExists: req.dbProfileExists ?? false,
            dbProfileRole: req.dbProfileRole ?? null,
            error: `${formatSupabaseErrorMessage(
              mainErr,
              'Não foi possível salvar a Base Oficial do jogo no Supabase.'
            )}${rlsHint}`,
          });
          return;
        }

        // Sincroniza tabela normalizada global_club_overrides via upsert seguro
        if (clubRows.length > 0) {
          const { error: clubUpsertErr } = await client
            .from('global_club_overrides')
            .upsert(
              clubRows.map((row) => ({ ...row, updated_by: user.id })),
              { onConflict: 'club_id' }
            );
          if (clubUpsertErr) {
            console.error('[supabase-save-global-db]', {
              stage: 'global_club_overrides',
              code: clubUpsertErr.code ?? null,
              message: clubUpsertErr.message ?? null,
              details: clubUpsertErr.details ?? null,
              hint: clubUpsertErr.hint ?? null,
              clubsCount: clubRows.length,
            });
            res.status(clubUpsertErr.code === '42501' ? 403 : 500).json({
              ok: false,
              code: clubUpsertErr.code,
              error: formatSupabaseErrorMessage(
                clubUpsertErr,
                'A Base Oficial foi salva, mas falhou ao sincronizar os clubes/escudos em global_club_overrides.'
              ),
            });
            return;
          }
        }
        const activeClubIds = new Set(clubRows.map((r) => String(r.club_id)));
        const { data: existingClubRows } = await client
          .from('global_club_overrides')
          .select('club_id');
        const obsoleteClubIds = (existingClubRows ?? [])
          .map((r) => String(r.club_id))
          .filter((id) => !activeClubIds.has(id));
        if (obsoleteClubIds.length > 0) {
          await client.from('global_club_overrides').delete().in('club_id', obsoleteClubIds);
        }

        // Sincroniza tabela normalizada global_competition_trophies via upsert seguro
        if (trophyRows.length > 0) {
          const { error: trophyUpsertErr } = await client
            .from('global_competition_trophies')
            .upsert(
              trophyRows.map((row) => ({ ...row, updated_by: user.id })),
              { onConflict: 'competition_key' }
            );
          if (trophyUpsertErr) {
            console.error('[supabase-save-global-db]', {
              stage: 'global_competition_trophies',
              code: trophyUpsertErr.code ?? null,
              message: trophyUpsertErr.message ?? null,
              details: trophyUpsertErr.details ?? null,
              hint: trophyUpsertErr.hint ?? null,
              trophiesCount: trophyRows.length,
            });
            res.status(trophyUpsertErr.code === '42501' ? 403 : 500).json({
              ok: false,
              code: trophyUpsertErr.code,
              error: formatSupabaseErrorMessage(
                trophyUpsertErr,
                'A Base Oficial foi salva, mas falhou ao sincronizar os troféus em global_competition_trophies.'
              ),
            });
            return;
          }
        }
        const activeTrophyKeys = new Set(trophyRows.map((r) => r.competition_key));
        const { data: existingTrophyRows } = await client
          .from('global_competition_trophies')
          .select('competition_key');
        const obsoleteTrophyKeys = (existingTrophyRows ?? [])
          .map((r) => String(r.competition_key))
          .filter((key) => !activeTrophyKeys.has(key));
        if (obsoleteTrophyKeys.length > 0) {
          await client
            .from('global_competition_trophies')
            .delete()
            .in('competition_key', obsoleteTrophyKeys);
        }

        res.status(200).json({
          ok: true,
          updatedAt: cleanPack.updatedAt,
          clubsCount: clubRows.length,
          trophiesCount: trophyRows.length,
        });
      } catch (err) {
        console.error('[supabase-save-global-db]', {
          stage: 'unexpected',
          message: err instanceof Error ? err.message : String(err),
        });
        res.status(500).json({ ok: false, error: 'Erro interno ao publicar Base Oficial.' });
      }
  };
  router.put('/global-db', requireSupabaseAuth, requireSupabaseAdmin, handleSaveGlobalDb);
  router.post('/global-db', requireSupabaseAuth, requireSupabaseAdmin, handleSaveGlobalDb);
  router.post('/global-db/save', requireSupabaseAuth, requireSupabaseAdmin, handleSaveGlobalDb);

  router.delete(
    '/global-db',
    requireSupabaseAuth,
    requireSupabaseAdmin,
    async (req: AuthenticatedRequest, res) => {
      try {
        const client = req.supabaseClient!;
        await client
          .from('global_competition_trophies')
          .delete()
          .neq('competition_key', '__never__');
        await client.from('global_club_overrides').delete().neq('club_id', '__never__');
        const { error } = await client
          .from('global_game_database')
          .delete()
          .eq('id', 'official');

        if (error) {
          res.status(500).json({
            ok: false,
            error: formatSupabaseErrorMessage(
              error,
              'Não foi possível restaurar a Base Oficial no Supabase.'
            ),
          });
          return;
        }

        res.status(200).json({ ok: true });
      } catch {
        res.status(500).json({ ok: false, error: 'Erro interno ao restaurar Base Oficial.' });
      }
    }
  );

  // --------------------------------------------------------------------------
  // CAREERS: Evolução individual de cada jogador (todos os usuários logados)
  // --------------------------------------------------------------------------
  router.get('/careers', requireSupabaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const user = req.supabaseUser!;
      const client = req.supabaseClient!;

      const runList = (db: SupabaseClient) =>
        db
          .from('careers')
          .select(
            'client_career_id, manager_name, club_id, club_name, division, season_year, current_date_str, budget_brl, schema_version, updated_at'
          )
          .eq('user_id', user.id)
          .order('updated_at', { ascending: false })
          .limit(20);

      let { data, error } = await runList(client);

      if (error && error.code === '42501') {
        const serviceClient = createServiceRoleSupabaseClient();
        if (serviceClient) {
          const retry = await runList(serviceClient);
          data = retry.data;
          error = retry.error;
        }
      }

      if (error) {
        res.status(error.code === '42501' ? 403 : 500).json({
          ok: false,
          code: error.code,
          error: formatSupabaseErrorMessage(
            error,
            'Não foi possível listar as carreiras na nuvem.',
            'career'
          ),
        });
        return;
      }

      const careers = (data ?? []).map((row) => ({
        careerId: row.client_career_id,
        managerName: row.manager_name,
        clubId: row.club_id,
        clubName: row.club_name,
        division: row.division,
        seasonYear: row.season_year,
        currentDate: row.current_date_str,
        budgetBRL: Number(row.budget_brl) || 0,
        schemaVersion: row.schema_version ?? 2,
        updatedAt: row.updated_at,
      }));

      res.status(200).json({ ok: true, careers });
    } catch {
      res.status(500).json({ ok: false, error: 'Erro interno ao consultar carreiras.' });
    }
  });

  router.get('/careers/:careerId', requireSupabaseAuth, async (req: AuthenticatedRequest, res) => {
    const careerId = String(req.params.careerId || '').trim();
    if (!CAREER_ID_REGEX.test(careerId)) {
      res.status(400).json({ ok: false, error: 'Identificador de carreira inválido.' });
      return;
    }

    try {
      const user = req.supabaseUser!;
      const client = req.supabaseClient!;

      const runLoad = (db: SupabaseClient) =>
        db
          .from('careers')
          .select('save_data, updated_at')
          .eq('user_id', user.id)
          .eq('client_career_id', careerId)
          .maybeSingle();

      let { data, error } = await runLoad(client);

      if (error && error.code === '42501') {
        const serviceClient = createServiceRoleSupabaseClient();
        if (serviceClient) {
          const retry = await runLoad(serviceClient);
          data = retry.data;
          error = retry.error;
        }
      }

      if (error) {
        res.status(error.code === '42501' ? 403 : 500).json({
          ok: false,
          code: error.code,
          error: formatSupabaseErrorMessage(error, 'Erro ao carregar carreira da nuvem.', 'career'),
        });
        return;
      }

      if (!data?.save_data) {
        res.status(404).json({ ok: false, error: 'Carreira não encontrada na nuvem.' });
        return;
      }

      const unpackedCareer = unpackCareerFromDatabase(data.save_data);

      sendCompressedJson(req, res, 200, {
        ok: true,
        career: unpackedCareer,
        updatedAt: data.updated_at,
      });
    } catch (err) {
      if (isTimeoutError(err)) {
        res.status(504).json({
          ok: false,
          error: 'Tempo limite esgotado ao carregar a carreira do banco de dados. Tente novamente.',
        });
        return;
      }
      res.status(500).json({ ok: false, error: 'Erro interno ao baixar carreira.' });
    }
  });

  const handleSaveCareer = async (req: AuthenticatedRequest, res: Response) => {
    const careerId = String(req.params.careerId || '').trim();
    if (!CAREER_ID_REGEX.test(careerId)) {
      res.status(400).json({ ok: false, error: 'Identificador de carreira inválido.' });
      return;
    }

    const saveData = req.body?.career;
    if (!saveData || typeof saveData !== 'object') {
      res.status(400).json({ ok: false, error: 'Dados da carreira ausentes.' });
      return;
    }

    const managerName =
      typeof saveData.nomeTecnico === 'string' ? saveData.nomeTecnico.trim().slice(0, 80) : '';
    const clubId =
      typeof saveData.clubIdUsuario === 'string' ? saveData.clubIdUsuario.trim().slice(0, 80) : '';
    const clubs = Array.isArray(saveData.clubes) ? saveData.clubes : [];
    const userClub = clubs.find((c: { id?: string }) => c && c.id === clubId);
    const rawSeasonYear = Number(saveData.temporada?.ano);
    const seasonYear = Number.isInteger(rawSeasonYear)
      ? Math.max(2000, Math.min(2200, rawSeasonYear))
      : NaN;
    const currentDateStr =
      typeof saveData.temporada?.dataAtual === 'string'
        ? saveData.temporada.dataAtual.slice(0, 32)
        : '';

    if (!managerName || !clubId || !userClub || !Number.isInteger(seasonYear) || !currentDateStr) {
      console.warn('[supabase-save-career]', {
        stage: 'validation_failed',
        careerId,
        hasManagerName: Boolean(managerName),
        hasClubId: Boolean(clubId),
        hasUserClub: Boolean(userClub),
        clubsCount: clubs.length,
        seasonYear: Number.isInteger(seasonYear) ? seasonYear : null,
        hasDate: Boolean(currentDateStr),
      });
      res.status(400).json({ ok: false, error: 'Estrutura de save da carreira inválida.' });
      return;
    }

    const division = userClub.divisao === 'B' ? 'B' : 'A';
    const clubName = typeof userClub.nome === 'string' ? userClub.nome.slice(0, 80) : clubId;
    const budgetBRL = Number.isFinite(Number(userClub.orcamentoAtual))
      ? Math.round(Number(userClub.orcamentoAtual))
      : 0;
    const rawSchemaVersion = Number(saveData.schemaVersion);
    const schemaVersion =
      Number.isInteger(rawSchemaVersion) && rawSchemaVersion > 0 ? rawSchemaVersion : 2;

    try {
      const user = req.supabaseUser!;
      const client = req.supabaseClient!;
      let storedSaveData: unknown;
      try {
        storedSaveData = packCareerForDatabase(saveData);
      } catch (packErr) {
        console.error('[supabase-save-career]', {
          stage: 'pack_failed',
          careerId,
          message: packErr instanceof Error ? packErr.message : String(packErr),
        });
        res.status(400).json({
          ok: false,
          code: 'SAVE_SERIALIZE_ERROR',
          error: 'Os dados da carreira contêm informações inválidas e não puderam ser compactados para envio.',
        });
        return;
      }
      const rowPayload = {
        user_id: user.id,
        client_career_id: careerId,
        manager_name: managerName,
        club_id: clubId,
        club_name: clubName,
        division,
        season_year: seasonYear,
        current_date_str: currentDateStr,
        budget_brl: budgetBRL,
        schema_version: schemaVersion,
        save_data: storedSaveData,
      };

      const saveWithClient = async (db: SupabaseClient) => {
        const upsertRes = await db
          .from('careers')
          .upsert(rowPayload, { onConflict: 'user_id,client_career_id' })
          .select('updated_at')
          .single();

        if (!upsertRes.error) return upsertRes;

        // Fallback seguro se a tabela existir sem a constraint unique (user_id, client_career_id)
        if (upsertRes.error.code === '42P10') {
          const existing = await db
            .from('careers')
            .select('id')
            .eq('user_id', user.id)
            .eq('client_career_id', careerId)
            .maybeSingle();

          if (existing.data?.id) {
            return db
              .from('careers')
              .update(rowPayload)
              .eq('id', existing.data.id)
              .eq('user_id', user.id)
              .select('updated_at')
              .single();
          }

          return db.from('careers').insert(rowPayload).select('updated_at').single();
        }

        return upsertRes;
      };

      let { data, error } = await saveWithClient(client);

      // Se a tabela careers estiver sem GRANT para authenticated (42501) e houver service role no servidor,
      // executa com escopo estritamente isolado ao user.id já validado por requireSupabaseAuth.
      if (error && error.code === '42501') {
        const serviceClient = createServiceRoleSupabaseClient();
        if (serviceClient) {
          const retry = await saveWithClient(serviceClient);
          data = retry.data;
          error = retry.error;
        }
      }

      if (error) {
        const isTimeout = isTimeoutError(error);
        console.error('[supabase-save-career]', {
          stage: 'db_error',
          careerId,
          userId: user.id,
          code: error.code ?? null,
          message: error.message ?? null,
          details: error.details ?? null,
          hint: error.hint ?? null,
          isTimeout,
        });
        res.status(isTimeout ? 504 : error.code === '42501' ? 403 : 500).json({
          ok: false,
          code: error.code,
          error: formatSupabaseErrorMessage(
            error,
            'Não foi possível salvar a carreira na nuvem.',
            'career'
          ),
        });
        return;
      }

      res.status(200).json({
        ok: true,
        careerId,
        updatedAt: data?.updated_at ?? new Date().toISOString(),
      });
    } catch (err) {
      console.error('[supabase-save-career]', {
        stage: 'unexpected',
        careerId,
        message: err instanceof Error ? err.message : String(err),
      });
      if (isTimeoutError(err)) {
        res.status(504).json({
          ok: false,
          error: 'Tempo limite esgotado ao gravar no banco de dados. Tente novamente.',
        });
        return;
      }
      res.status(500).json({ ok: false, error: 'Erro interno ao salvar carreira na nuvem.' });
    }
  };
  router.put('/careers/:careerId', requireSupabaseAuth, handleSaveCareer);
  router.post('/careers/:careerId', requireSupabaseAuth, handleSaveCareer);
  router.post('/careers/:careerId/save', requireSupabaseAuth, handleSaveCareer);

  const handleDeleteCareer = async (req: AuthenticatedRequest, res: Response) => {
      const careerId = String(req.params.careerId || '').trim();
      if (!CAREER_ID_REGEX.test(careerId)) {
        res.status(400).json({ ok: false, error: 'Identificador de carreira inválido.' });
        return;
      }

      try {
        const user = req.supabaseUser!;
        const client = req.supabaseClient!;

        const runDelete = (db: SupabaseClient) =>
          db
            .from('careers')
            .delete()
            .eq('user_id', user.id)
            .eq('client_career_id', careerId);

        let { error } = await runDelete(client);

        if (error && error.code === '42501') {
          const serviceClient = createServiceRoleSupabaseClient();
          if (serviceClient) {
            const retry = await runDelete(serviceClient);
            error = retry.error;
          }
        }

        if (error) {
          res.status(error.code === '42501' ? 403 : 500).json({
            ok: false,
            code: error.code,
            error: formatSupabaseErrorMessage(
              error,
              'Não foi possível remover a carreira da nuvem.',
              'career'
            ),
          });
          return;
        }

        res.status(200).json({ ok: true });
      } catch {
        res.status(500).json({ ok: false, error: 'Erro interno ao excluir carreira.' });
      }
  };
  router.delete('/careers/:careerId', requireSupabaseAuth, handleDeleteCareer);
  router.post('/careers/:careerId/delete', requireSupabaseAuth, handleDeleteCareer);

  return router;
}
