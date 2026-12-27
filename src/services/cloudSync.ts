import { CareerSave, Division } from '../types';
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
  requiresEmailConfirmation?: boolean;
  message?: string;
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export async function apiSignUp(
  email: string,
  password: string,
  displayName: string
): Promise<CloudApiResult<{ user: CloudUser; session: CloudSession }>> {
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
      code: typeof body.code === 'string' ? body.code : undefined,
      error: typeof body.error === 'string' ? body.error : 'Não foi possível criar a conta.',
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
}

export async function apiSignIn(
  email: string,
  password: string
): Promise<CloudApiResult<{ user: CloudUser; session: CloudSession }>> {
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
      code: typeof body.code === 'string' ? body.code : undefined,
      error: typeof body.error === 'string' ? body.error : 'E-mail ou senha inválidos.',
    };
  }
  return {
    ok: true,
    data: {
      user: body.user as CloudUser,
      session: body.session as CloudSession,
    },
  };
}

export async function apiRefreshSession(
  refreshToken?: string
): Promise<CloudApiResult<{ user: CloudUser; session: CloudSession }>> {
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
      error: typeof body.error === 'string' ? body.error : 'Sessão expirada.',
    };
  }
  return {
    ok: true,
    data: {
      user: body.user as CloudUser,
      session: body.session as CloudSession,
    },
  };
}

export async function apiRestoreSession(): Promise<
  CloudApiResult<{ user: CloudUser; session: CloudSession }>
> {
  try {
    const res = await fetch('/api/supabase/auth/session', {
      method: 'GET',
      credentials: 'include',
    });
    const body = await parseJsonSafe(res);
    if (!res.ok || !body.ok || !body.user || !body.session) {
      return {
        ok: false,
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
        error: typeof body.error === 'string' ? body.error : 'Erro ao carregar Base Oficial.',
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
  const res = await fetch('/api/supabase/global-db', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ pack }),
  });
  const body = await parseJsonSafe(res);
  if (!res.ok || !body.ok) {
    return {
      ok: false,
      error: typeof body.error === 'string' ? body.error : 'Erro ao publicar Base Oficial.',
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
}

export async function apiClearGlobalDb(accessToken: string): Promise<CloudApiResult<void>> {
  const res = await fetch('/api/supabase/global-db', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const body = await parseJsonSafe(res);
  if (!res.ok || !body.ok) {
    return {
      ok: false,
      error: typeof body.error === 'string' ? body.error : 'Erro ao restaurar Base Oficial.',
    };
  }
  return { ok: true };
}

export async function apiListCloudCareers(
  accessToken: string
): Promise<CloudApiResult<CloudCareerSummary[]>> {
  const res = await fetch('/api/supabase/careers', {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const body = await parseJsonSafe(res);
  if (!res.ok || !body.ok) {
    return {
      ok: false,
      code: typeof body.code === 'string' ? body.code : undefined,
      error: typeof body.error === 'string' ? body.error : 'Erro ao listar carreiras na nuvem.',
    };
  }
  return {
    ok: true,
    data: Array.isArray(body.careers) ? (body.careers as CloudCareerSummary[]) : [],
  };
}

export async function apiLoadCloudCareer(
  accessToken: string,
  careerId: string
): Promise<CloudApiResult<CareerSave>> {
  const res = await fetch(`/api/supabase/careers/${encodeURIComponent(careerId)}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const body = await parseJsonSafe(res);
  if (!res.ok || !body.ok || !body.career) {
    return {
      ok: false,
      error: typeof body.error === 'string' ? body.error : 'Não foi possível carregar a carreira.',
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
}

export async function apiSaveCloudCareer(
  accessToken: string,
  career: CareerSave
): Promise<CloudApiResult<{ updatedAt: string }>> {
  const res = await fetch(`/api/supabase/careers/${encodeURIComponent(career.id)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ career }),
  });
  const body = await parseJsonSafe(res);
  if (!res.ok || !body.ok) {
    return {
      ok: false,
      error: typeof body.error === 'string' ? body.error : 'Não foi possível salvar na nuvem.',
    };
  }
  return {
    ok: true,
    data: { updatedAt: String(body.updatedAt ?? new Date().toISOString()) },
  };
}

export async function apiDeleteCloudCareer(
  accessToken: string,
  careerId: string
): Promise<CloudApiResult<void>> {
  const res = await fetch(`/api/supabase/careers/${encodeURIComponent(careerId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const body = await parseJsonSafe(res);
  if (!res.ok || !body.ok) {
    return {
      ok: false,
      error: typeof body.error === 'string' ? body.error : 'Erro ao excluir carreira na nuvem.',
    };
  }
  return { ok: true };
}
