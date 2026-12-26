import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { Request, Response, NextFunction } from 'express';
import { createClient, SupabaseClient, User } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCHEMA_SQL_PATH = path.resolve(__dirname, '../../supabase/schema.sql');

const CAREER_ID_REGEX = /^[a-zA-Z0-9_-]{1,120}$/;
const MAX_URL_LENGTH = 2048;
const DEFAULT_ADMIN_EMAIL = 'chatboostpro@gmail.com';

type UserRole = 'admin' | 'player';

interface AuthenticatedRequest extends Request {
  supabaseUser?: User;
  supabaseClient?: SupabaseClient;
  userRole?: UserRole;
}

function getConfiguredAdminEmail(): string {
  return (process.env.ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL).trim().toLowerCase();
}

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
  fallback: string
): string {
  const msg = (err?.message || '').toLowerCase();
  const code = err?.code || '';

  if (isMissingTableError(err)) {
    return 'As tabelas do Supabase ainda não foram criadas ou atualizadas. Execute o arquivo supabase/schema.sql no SQL Editor do Supabase.';
  }
  if (code === '42501' || msg.includes('row-level security')) {
    return 'Permissão negada no Supabase. Verifique se o usuário possui perfil de administrador no schema.sql.';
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
  return fallback;
}

async function resolveUserProfileAndRole(
  client: SupabaseClient,
  user: User
): Promise<{
  displayName: string;
  favoriteClubId: string | null;
  role: UserRole;
}> {
  const userEmail = (user.email ?? '').trim().toLowerCase();
  const adminEmail = getConfiguredAdminEmail();

  let dbRole: UserRole | null = null;
  let dbDisplayName: string | null = null;
  let dbFavoriteClubId: string | null = null;

  try {
    const { data: prof } = await client
      .from('profiles')
      .select('display_name, favorite_club_id, role')
      .eq('id', user.id)
      .maybeSingle();

    if (prof) {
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

    const resolved = await resolveUserProfileAndRole(userClient, data.user);
    req.supabaseUser = data.user;
    req.supabaseClient = userClient;
    req.userRole = resolved.role;
    next();
  } catch {
    res.status(401).json({
      ok: false,
      error: 'Não foi possível validar a autenticação.',
    });
  }
}

function requireSupabaseAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (req.userRole !== 'admin') {
    res.status(403).json({
      ok: false,
      error: 'Ação restrita ao administrador do jogo.',
    });
    return;
  }
  next();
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

      const cleanPhotoMap: Record<string, string> = {};
      if (override.playerPhotoOverrides && typeof override.playerPhotoOverrides === 'object') {
        for (const [k, v] of Object.entries(
          override.playerPhotoOverrides as Record<string, unknown>
        )) {
          const safePhoto = sanitizeSafeHttpUrl(v);
          if (safePhoto && k.trim()) {
            cleanPhotoMap[k.trim().slice(0, 120)] = safePhoto;
          }
        }
      }

      const cleanSquad = Array.isArray(override.customSquad)
        ? override.customSquad.slice(0, 60).map((player: Record<string, unknown>) => ({
            ...player,
            photoUrl: sanitizeSafeHttpUrl(player?.photoUrl) ?? undefined,
          }))
        : undefined;

      const entry: Record<string, unknown> = { clubId };
      if (cleanLogo) entry.logoUrl = cleanLogo;
      if (cleanNome) entry.nome = cleanNome;
      if (cleanNomeCompleto) entry.nomeCompleto = cleanNomeCompleto;
      if (cleanEstadio) entry.estadio = cleanEstadio;
      if (cleanCapacidade) entry.capacidade = cleanCapacidade;
      if (cleanReputacao) entry.reputacao = cleanReputacao;
      if (cleanSquad && cleanSquad.length >= 11) entry.customSquad = cleanSquad;
      if (Object.keys(cleanPhotoMap).length > 0) entry.playerPhotoOverrides = cleanPhotoMap;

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
        player_photos: Object.keys(cleanPhotoMap).length > 0 ? cleanPhotoMap : null,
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

  const cleanPack = {
    version: 1,
    updatedAt: new Date().toISOString(),
    clubs: sanitizedClubs,
    competitionTrophies: sanitizedTrophies,
  };

  return { cleanPack, clubRows, trophyRows };
}

export function createSupabaseRouter(): express.Router {
  const router = express.Router();

  // Limite dedicado para saves completos em JSON (~1-4 MB)
  router.use(express.json({ limit: '15mb' }));

  // Download do schema SQL pronto para colar no Supabase SQL Editor
  router.get('/schema.sql', async (_req, res) => {
    try {
      const sql = await fs.readFile(SCHEMA_SQL_PATH, 'utf8');
      res.setHeader('Content-Type', 'text/sql; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="brasileiro-manager-supabase-schema.sql"'
      );
      res.status(200).send(sql);
    } catch {
      res.status(404).json({ ok: false, error: 'Arquivo schema.sql não encontrado.' });
    }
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
      res.status(500).json({ ok: false, error: 'Erro interno ao autenticar no Supabase.' });
    }
  });

  // --------------------------------------------------------------------------
  // AUTH: Refresh Session
  // --------------------------------------------------------------------------
  router.post('/auth/refresh', async (req, res) => {
    const client = createAnonSupabaseClient();
    if (!client) {
      res
        .status(503)
        .json({ ok: false, code: 'SUPABASE_NOT_CONFIGURED', error: 'Supabase não configurado.' });
      return;
    }

    const refreshToken =
      typeof req.body?.refreshToken === 'string' ? req.body.refreshToken.trim() : '';
    if (!refreshToken) {
      res.status(400).json({ ok: false, error: 'Token de renovação ausente.' });
      return;
    }

    try {
      const { data, error } = await client.auth.refreshSession({ refresh_token: refreshToken });
      if (error || !data.session || !data.user) {
        res.status(401).json({ ok: false, error: 'Sessão expirada. Faça login novamente.' });
        return;
      }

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
  router.get('/global-db', async (_req, res) => {
    const client = createAnonSupabaseClient();
    if (!client) {
      res.status(200).json({ ok: true, pack: null, updatedAt: null });
      return;
    }

    try {
      const { data, error } = await client
        .from('global_game_database')
        .select('pack_data, clubs_count, trophies_count, updated_at')
        .eq('id', 'official')
        .maybeSingle();

      if (error) {
        // Se a tabela ainda não foi criada, retorna vazio sem quebrar o jogo
        res.status(200).json({
          ok: true,
          pack: null,
          updatedAt: null,
          schemaMissing: isMissingTableError(error),
        });
        return;
      }

      res.status(200).json({
        ok: true,
        pack: data?.pack_data ?? null,
        clubsCount: data?.clubs_count ?? 0,
        trophiesCount: data?.trophies_count ?? 0,
        updatedAt: data?.updated_at ?? null,
      });
    } catch {
      res.status(200).json({ ok: true, pack: null, updatedAt: null });
    }
  });

  router.put(
    '/global-db',
    requireSupabaseAuth,
    requireSupabaseAdmin,
    async (req: AuthenticatedRequest, res) => {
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
          res.status(500).json({
            ok: false,
            error: formatSupabaseErrorMessage(
              mainErr,
              'Não foi possível salvar a Base Oficial do jogo no Supabase.'
            ),
          });
          return;
        }

        // Sincroniza tabela normalizada global_club_overrides
        await client.from('global_club_overrides').delete().neq('club_id', '__never__');
        if (clubRows.length > 0) {
          await client.from('global_club_overrides').insert(
            clubRows.map((row) => ({ ...row, updated_by: user.id }))
          );
        }

        // Sincroniza tabela normalizada global_competition_trophies
        await client
          .from('global_competition_trophies')
          .delete()
          .neq('competition_key', '__never__');
        if (trophyRows.length > 0) {
          await client.from('global_competition_trophies').insert(
            trophyRows.map((row) => ({ ...row, updated_by: user.id }))
          );
        }

        res.status(200).json({
          ok: true,
          updatedAt: cleanPack.updatedAt,
          clubsCount: clubRows.length,
          trophiesCount: trophyRows.length,
        });
      } catch {
        res.status(500).json({ ok: false, error: 'Erro interno ao publicar Base Oficial.' });
      }
    }
  );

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

      const { data, error } = await client
        .from('careers')
        .select(
          'client_career_id, manager_name, club_id, club_name, division, season_year, current_date_str, budget_brl, schema_version, updated_at'
        )
        .eq('user_id', user.id)
        .order('updated_at', { ascending: false })
        .limit(20);

      if (error) {
        res.status(500).json({
          ok: false,
          error: formatSupabaseErrorMessage(error, 'Não foi possível listar as carreiras na nuvem.'),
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

      const { data, error } = await client
        .from('careers')
        .select('save_data, updated_at')
        .eq('user_id', user.id)
        .eq('client_career_id', careerId)
        .maybeSingle();

      if (error) {
        res.status(500).json({
          ok: false,
          error: formatSupabaseErrorMessage(error, 'Erro ao carregar carreira da nuvem.'),
        });
        return;
      }

      if (!data?.save_data) {
        res.status(404).json({ ok: false, error: 'Carreira não encontrada na nuvem.' });
        return;
      }

      res.status(200).json({
        ok: true,
        career: data.save_data,
        updatedAt: data.updated_at,
      });
    } catch {
      res.status(500).json({ ok: false, error: 'Erro interno ao baixar carreira.' });
    }
  });

  router.put('/careers/:careerId', requireSupabaseAuth, async (req: AuthenticatedRequest, res) => {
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
    const seasonYear = Number(saveData.temporada?.ano);
    const currentDateStr =
      typeof saveData.temporada?.dataAtual === 'string'
        ? saveData.temporada.dataAtual.slice(0, 32)
        : '';

    if (!managerName || !clubId || !userClub || !Number.isInteger(seasonYear) || !currentDateStr) {
      res.status(400).json({ ok: false, error: 'Estrutura de save da carreira inválida.' });
      return;
    }

    const division = userClub.divisao === 'B' ? 'B' : 'A';
    const clubName = typeof userClub.nome === 'string' ? userClub.nome.slice(0, 80) : clubId;
    const budgetBRL = Number.isFinite(Number(userClub.orcamentoAtual))
      ? Number(userClub.orcamentoAtual)
      : 0;

    try {
      const user = req.supabaseUser!;
      const client = req.supabaseClient!;

      const { data, error } = await client
        .from('careers')
        .upsert(
          {
            user_id: user.id,
            client_career_id: careerId,
            manager_name: managerName,
            club_id: clubId,
            club_name: clubName,
            division,
            season_year: seasonYear,
            current_date_str: currentDateStr,
            budget_brl: budgetBRL,
            schema_version: Number(saveData.schemaVersion) || 2,
            save_data: saveData,
          },
          { onConflict: 'user_id,client_career_id' }
        )
        .select('updated_at')
        .single();

      if (error) {
        res.status(500).json({
          ok: false,
          error: formatSupabaseErrorMessage(error, 'Não foi possível salvar a carreira na nuvem.'),
        });
        return;
      }

      res.status(200).json({
        ok: true,
        careerId,
        updatedAt: data?.updated_at ?? new Date().toISOString(),
      });
    } catch {
      res.status(500).json({ ok: false, error: 'Erro interno ao salvar carreira na nuvem.' });
    }
  });

  router.delete(
    '/careers/:careerId',
    requireSupabaseAuth,
    async (req: AuthenticatedRequest, res) => {
      const careerId = String(req.params.careerId || '').trim();
      if (!CAREER_ID_REGEX.test(careerId)) {
        res.status(400).json({ ok: false, error: 'Identificador de carreira inválido.' });
        return;
      }

      try {
        const user = req.supabaseUser!;
        const client = req.supabaseClient!;

        const { error } = await client
          .from('careers')
          .delete()
          .eq('user_id', user.id)
          .eq('client_career_id', careerId);

        if (error) {
          res.status(500).json({
            ok: false,
            error: formatSupabaseErrorMessage(
              error,
              'Não foi possível remover a carreira da nuvem.'
            ),
          });
          return;
        }

        res.status(200).json({ ok: true });
      } catch {
        res.status(500).json({ ok: false, error: 'Erro interno ao excluir carreira.' });
      }
    }
  );

  return router;
}
