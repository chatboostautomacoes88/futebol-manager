import { CareerSave, Division, MatchEventType } from '../types';
import { CustomDatabasePack } from '../engine/customDatabase';
import { parseCareerJson } from '../engine/storage';

export type CloudUserRole = 'admin' | 'player';

export interface CloudUser {
  id: string;
  email: string;
  displayName: string;
  favoriteClubId: string | null;
  role: CloudUserRole;
  isAdmin: boolean;
}

export interface CloudSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number | null;
}

export interface CloudCareerSummary {
  careerId: string;
  managerName: string;
  clubId: string;
  clubName: string;
  division: Division;
  seasonYear: number;
  currentDate: string;
  budgetBRL: number;
  schemaVersion: number;
  updatedAt: string;
}

export interface CloudApiResult<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
  code?: string;
  status?: number;
  requiresEmailConfirmation?: boolean;
  message?: string;
}

const KEY_BACKGROUND_EVENT_TYPES = new Set<MatchEventType>([
  'GOL',
  'GOL_PENALTI',
  'GOL_CONTRA',
  'CARTAO_AMARELO',
  'CARTAO_VERMELHO',
  'PENALTI_DISPUTA',
]);

/**
 * Reduz o tamanho do save antes de enviar à nuvem sem perder nenhum dado jogável:
 * mantém TODOS os eventos das partidas do usuário e preserva apenas gols/cartões/pênaltis
 * nas partidas já finalizadas entre clubes controlados pela IA.
 */
export function compactCareerForCloud(career: CareerSave): CareerSave {
  const userClubId = career.clubIdUsuario;
  const compactPartidas = career.temporada.partidas.map((fixture) => {
    if (
      fixture.status !== 'FINALIZADO' ||
      fixture.homeClubId === userClubId ||
      fixture.awayClubId === userClubId ||
      !Array.isArray(fixture.eventos) ||
      fixture.eventos.length === 0
    ) {
      return fixture;
    }

    const filteredEvents = fixture.eventos
      .filter((ev) => KEY_BACKGROUND_EVENT_TYPES.has(ev.tipo))
      .map((ev) => ({
        ...ev,
        descricao: '',
      }));

    return {
      ...fixture,
      eventos: filteredEvents,
    };
  });

  return {
    ...career,
    temporada: {
      ...career.temporada,
      partidas: compactPartidas,
    },
  };
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode.apply(null, Array.from(slice)));
  }
  return btoa(parts.join(''));
}

/**
 * Comprime payloads JSON grandes com gzip nativo do navegador (CompressionStream)
 * e envia como JSON padrão { gzipBase64 } para máxima compatibilidade com proxies e Vercel
 * mantendo o payload ~10x menor (bem abaixo do limite de 4.5 MB).
 */
async function buildCompressedJsonRequest(payload: unknown): Promise<{
  body: string;
  headers: Record<string, string>;
}> {
  const jsonText = JSON.stringify(payload);

  if (typeof CompressionStream === 'function' && jsonText.length > 24 * 1024) {
    try {
      const encoded = new TextEncoder().encode(jsonText);
      const cs = new CompressionStream('gzip');
      const writer = cs.writable.getWriter();
      const writePromise = writer.write(encoded).then(() => writer.close());
      const compressedBuf = await new Response(cs.readable).arrayBuffer();
      await writePromise;

      if (compressedBuf.byteLength > 0) {
        const b64 = uint8ArrayToBase64(new Uint8Array(compressedBuf));
        const wrapped = JSON.stringify({ gzipBase64: b64 });
        if (wrapped.length < jsonText.length) {
          return {
            body: wrapped,
            headers: {
              'Content-Type': 'application/json',
            },
          };
        }
      }
    } catch {
      // Fallback silencioso para JSON puro se o navegador não concluir a compressão
    }
  }

  return {
    body: jsonText,
    headers: {
      'Content-Type': 'application/json',
    },
  };
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function buildHttpFallbackError(res: Response, defaultMessage: string): string {
  if (res.status === 413) {
    return 'O arquivo da carreira excedeu o limite de envio do servidor (HTTP 413). Tente novamente após atualizar a página.';
  }
  if (res.status === 401) {
    return 'Sua sessão expirou. Faça login novamente para salvar na nuvem.';
  }
  if (res.status === 403) {
    return 'Permissão negada no servidor ao salvar os dados (HTTP 403).';
  }
  if (res.status === 404 || res.status === 405) {
    return `Rota de salvamento indisponível no servidor (HTTP ${res.status}). Verifique o deploy da API na Vercel.`;
  }
  if (res.status === 504 || res.status === 502 || res.status === 503) {
    return `Tempo limite esgotado ao conectar com o servidor (HTTP ${res.status}). Tente novamente.`;
  }
  if (res.status >= 500) {
    return `Erro interno temporário no servidor (HTTP ${res.status}). Tente novamente em instantes.`;
  }
  return defaultMessage;
}

export async function apiSignUp(
  email: string,
  password: string,
  displayName: string
): Promise<CloudApiResult<{ user: CloudUser; session: CloudSession }>> {
  try {
    const res = await fetch('/api/supabase/auth/signup', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, displayName }),
    });
    const body = await parseJsonSafe(res);
    if (!res.ok || !body.ok) {
      return {
        ok: false,
        status: res.status,
        code: typeof body.code === 'string' ? body.code : undefined,
        error:
          typeof body.error === 'string'
            ? body.error
            : buildHttpFallbackError(res, 'Não foi possível criar a conta.'),
      };
    }
    if (body.requiresEmailConfirmation) {
      return {
        ok: true,
        requiresEmailConfirmation: true,
        message:
          typeof body.message === 'string'
            ? body.message
            : 'Conta criada! Confirme seu e-mail para entrar.',
      };
    }
    return {
      ok: true,
      data: {
        user: body.user as CloudUser,
        session: body.session as CloudSession,
      },
    };
  } catch {
    return { ok: false, error: 'Erro de conexão ao criar conta.' };
  }
}

export async function apiSignIn(
  email: string,
  password: string
): Promise<CloudApiResult<{ user: CloudUser; session: CloudSession }>> {
  try {
    const res = await fetch('/api/supabase/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const body = await parseJsonSafe(res);
    if (!res.ok || !body.ok) {
      return {
        ok: false,
        status: res.status,
        code: typeof body.code === 'string' ? body.code : undefined,
        error:
          typeof body.error === 'string'
            ? body.error
            : buildHttpFallbackError(res, 'E-mail ou senha inválidos.'),
      };
    }
    return {
      ok: true,
      data: {
        user: body.user as CloudUser,
        session: body.session as CloudSession,
      },
    };
  } catch {
    return { ok: false, error: 'Erro de conexão ao fazer login.' };
  }
}

export async function apiRefreshSession(
  refreshToken?: string
): Promise<CloudApiResult<{ user: CloudUser; session: CloudSession }>> {
  try {
    const res = await fetch('/api/supabase/auth/refresh', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(refreshToken ? { refreshToken } : {}),
    });
    const body = await parseJsonSafe(res);
    if (!res.ok || !body.ok) {
      return {
        ok: false,
        status: res.status,
        error:
          typeof body.error === 'string'
            ? body.error
            : buildHttpFallbackError(res, 'Sessão expirada.'),
      };
    }
    return {
      ok: true,
      data: {
        user: body.user as CloudUser,
        session: body.session as CloudSession,
      },
    };
  } catch {
    return { ok: false, error: 'Erro de conexão ao renovar sessão.' };
  }
}

export async function apiRestoreSession(): Promise<
  CloudApiResult<{ user: CloudUser; session: CloudSession }>
> {
  try {
    const res = await fetch('/api/supabase/auth/session', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
    });
    const body = await parseJsonSafe(res);
    if (!res.ok || !body.ok || !body.user || !body.session) {
      return {
        ok: false,
        status: res.status,
        code: typeof body.code === 'string' ? body.code : undefined,
      };
    }
    return {
      ok: true,
      data: {
        user: body.user as CloudUser,
        session: body.session as CloudSession,
      },
    };
  } catch {
    return { ok: false };
  }
}

export async function apiSignOut(): Promise<void> {
  try {
    await fetch('/api/supabase/auth/logout', {
      method: 'POST',
      credentials: 'include',
    });
  } catch {
    // ignore network error on logout
  }
}

export async function apiLoadGlobalDb(
  accessToken?: string
): Promise<CloudApiResult<CustomDatabasePack | null>> {
  try {
    const res = await fetch('/api/supabase/global-db', {
      method: 'GET',
      credentials: 'include',
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
    });
    const body = await parseJsonSafe(res);
    if (!res.ok || !body.ok) {
      return {
        ok: false,
        status: res.status,
        error:
          typeof body.error === 'string'
            ? body.error
            : buildHttpFallbackError(res, 'Erro ao carregar Base Oficial.'),
      };
    }
    return {
      ok: true,
      data: (body.pack as CustomDatabasePack | null) ?? null,
      code: typeof body.errorCode === 'string' ? body.errorCode : undefined,
      message: typeof body.errorMessage === 'string' ? body.errorMessage : undefined,
    };
  } catch {
    return { ok: false, error: 'Erro de rede ao carregar Base Oficial.' };
  }
}

export async function apiSaveGlobalDb(
  accessToken: string,
  pack: CustomDatabasePack
): Promise<CloudApiResult<{ clubsCount: number; trophiesCount: number; updatedAt: string }>> {
  try {
    const reqPayload = await buildCompressedJsonRequest({ pack });
    const res = await fetch('/api/supabase/global-db', {
      method: 'PUT',
      credentials: 'include',
      headers: {
        ...reqPayload.headers,
        Authorization: `Bearer ${accessToken}`,
      },
      body: reqPayload.body,
    });
    const body = await parseJsonSafe(res);
    if (!res.ok || !body.ok) {
      return {
        ok: false,
        status: res.status,
        code: typeof body.code === 'string' ? body.code : undefined,
        error:
          typeof body.error === 'string'
            ? body.error
            : buildHttpFallbackError(res, 'Erro ao publicar Base Oficial.'),
      };
    }
    return {
      ok: true,
      data: {
        clubsCount: Number(body.clubsCount) || 0,
        trophiesCount: Number(body.trophiesCount) || 0,
        updatedAt: String(body.updatedAt ?? new Date().toISOString()),
      },
    };
  } catch {
    return { ok: false, error: 'Erro de conexão ao publicar Base Oficial.' };
  }
}

export async function apiClearGlobalDb(accessToken: string): Promise<CloudApiResult<void>> {
  try {
    const res = await fetch('/api/supabase/global-db', {
      method: 'DELETE',
      credentials: 'include',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const body = await parseJsonSafe(res);
    if (!res.ok || !body.ok) {
      return {
        ok: false,
        status: res.status,
        error:
          typeof body.error === 'string'
            ? body.error
            : buildHttpFallbackError(res, 'Erro ao restaurar Base Oficial.'),
      };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Erro de conexão ao restaurar Base Oficial.' };
  }
}

export async function apiListCloudCareers(
  accessToken: string
): Promise<CloudApiResult<CloudCareerSummary[]>> {
  try {
    const res = await fetch('/api/supabase/careers', {
      method: 'GET',
      credentials: 'include',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const body = await parseJsonSafe(res);
    if (!res.ok || !body.ok) {
      return {
        ok: false,
        status: res.status,
        code: typeof body.code === 'string' ? body.code : undefined,
        error:
          typeof body.error === 'string'
            ? body.error
            : buildHttpFallbackError(res, 'Erro ao listar carreiras na nuvem.'),
      };
    }
    return {
      ok: true,
      data: Array.isArray(body.careers) ? (body.careers as CloudCareerSummary[]) : [],
    };
  } catch {
    return { ok: false, error: 'Erro de conexão ao listar carreiras.' };
  }
}

export async function apiLoadCloudCareer(
  accessToken: string,
  careerId: string
): Promise<CloudApiResult<CareerSave>> {
  try {
    const res = await fetch(`/api/supabase/careers/${encodeURIComponent(careerId)}`, {
      method: 'GET',
      credentials: 'include',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const body = await parseJsonSafe(res);
    if (!res.ok || !body.ok || !body.career) {
      return {
        ok: false,
        status: res.status,
        code: typeof body.code === 'string' ? body.code : undefined,
        error:
          typeof body.error === 'string'
            ? body.error
            : buildHttpFallbackError(res, 'Não foi possível carregar a carreira.'),
      };
    }
    try {
      const validated = parseCareerJson(JSON.stringify(body.career));
      return { ok: true, data: validated };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Save na nuvem inválido.',
      };
    }
  } catch {
    return { ok: false, error: 'Erro de conexão ao carregar a carreira.' };
  }
}

export async function apiSaveCloudCareer(
  accessToken: string,
  career: CareerSave
): Promise<CloudApiResult<{ updatedAt: string }>> {
  const compacted = compactCareerForCloud(career);
  const reqPayload = await buildCompressedJsonRequest({ career: compacted });
  const endpoint = `/api/supabase/careers/${encodeURIComponent(career.id)}`;

  const maxAttempts = 2;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const signal =
        typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(25_000)
          : undefined;

      const res = await fetch(endpoint, {
        method: 'PUT',
        credentials: 'include',
        signal,
        headers: {
          ...reqPayload.headers,
          Authorization: `Bearer ${accessToken}`,
        },
        body: reqPayload.body,
      });
      const body = await parseJsonSafe(res);
      if (!res.ok || !body.ok) {
        const isTransientGateway = res.status === 502 || res.status === 503 || res.status === 504;
        if (isTransientGateway && attempt < maxAttempts) {
          await waitMs(700);
          continue;
        }
        return {
          ok: false,
          status: res.status,
          code: typeof body.code === 'string' ? body.code : undefined,
          error:
            typeof body.error === 'string'
              ? body.error
              : buildHttpFallbackError(res, 'Não foi possível salvar na nuvem.'),
        };
      }
      return {
        ok: true,
        data: { updatedAt: String(body.updatedAt ?? new Date().toISOString()) },
      };
    } catch {
      if (attempt < maxAttempts) {
        await waitMs(700);
        continue;
      }
      return {
        ok: false,
        error: 'Tempo limite ou erro de conexão ao salvar na nuvem. Verifique sua internet e tente novamente.',
      };
    }
  }

  return {
    ok: false,
    error: 'Não foi possível salvar na nuvem. Tente novamente.',
  };
}

export async function apiDeleteCloudCareer(
  accessToken: string,
  careerId: string
): Promise<CloudApiResult<void>> {
  try {
    const res = await fetch(`/api/supabase/careers/${encodeURIComponent(careerId)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const body = await parseJsonSafe(res);
    if (!res.ok || !body.ok) {
      return {
        ok: false,
        status: res.status,
        error:
          typeof body.error === 'string'
            ? body.error
            : buildHttpFallbackError(res, 'Erro ao excluir carreira na nuvem.'),
      };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Erro de conexão ao excluir carreira.' };
  }
}
