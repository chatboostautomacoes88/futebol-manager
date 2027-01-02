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

async function parseResponseSafe(res: Response): Promise<{
  body: Record<string, unknown>;
  contentType: string;
  textSnippet: string;
}> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  let rawText = '';
  try {
    rawText = await res.text();
  } catch {
    return { body: {}, contentType, textSnippet: '' };
  }
  if (!rawText) {
    return { body: {}, contentType, textSnippet: '' };
  }
  try {
    const parsed = JSON.parse(rawText);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { body: parsed as Record<string, unknown>, contentType, textSnippet: '' };
    }
  } catch {
    // non-JSON response (e.g. proxy/WAF HTML or plain text)
  }
  const stripped = contentType.includes('html')
    ? ''
    : rawText.replace(/\s+/g, ' ').trim().slice(0, 100);
  return { body: {}, contentType, textSnippet: stripped };
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  const { body } = await parseResponseSafe(res);
  return body;
}

function buildHttpFallbackError(
  res: Response,
  defaultMessage: string,
  meta?: { method?: string; contentType?: string; textSnippet?: string; action?: string }
): string {
  const suffixParts: string[] = [`HTTP ${res.status}`];
  if (meta?.method) suffixParts.push(meta.method);
  if (meta?.contentType) {
    suffixParts.push(meta.contentType.split(';')[0].trim());
  }
  const tag = suffixParts.join(' · ');
  const action = meta?.action || 'salvar os dados';

  if (res.status === 413) {
    return `O arquivo da carreira excedeu o limite de envio do servidor (${tag}). Tente novamente após atualizar a página.`;
  }
  if (res.status === 401) {
    return `Sua sessão expirou. Faça login novamente (${tag}).`;
  }
  if (res.status === 403) {
    const extra = meta?.textSnippet ? ` Detalhe: ${meta.textSnippet}` : '';
    return `Acesso bloqueado pelo servidor/firewall antes da API ao ${action} (${tag}). Atualize a página e tente novamente.${extra}`;
  }
  if (res.status === 404 || res.status === 405) {
    return `Rota indisponível no servidor ao ${action} (${tag}). Verifique o deploy da API na Vercel.`;
  }
  if (res.status === 504 || res.status === 502 || res.status === 503) {
    return `Tempo limite esgotado ao conectar com o servidor (${tag}). Tente novamente.`;
  }
  if (res.status >= 500) {
    return `Erro interno temporário no servidor (${tag}). Tente novamente em instantes.`;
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
    const { body, contentType, textSnippet } = await parseResponseSafe(res);
    if (!res.ok || !body.ok) {
      return {
        ok: false,
        status: res.status,
        code: typeof body.code === 'string' ? body.code : undefined,
        error:
          typeof body.error === 'string'
            ? body.error
            : buildHttpFallbackError(res, 'Não foi possível criar a conta.', {
                method: 'POST',
                contentType,
                textSnippet,
                action: 'criar a conta',
              }),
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
    const { body, contentType, textSnippet } = await parseResponseSafe(res);
    if (!res.ok || !body.ok) {
      return {
        ok: false,
        status: res.status,
        code: typeof body.code === 'string' ? body.code : undefined,
        error:
          typeof body.error === 'string'
            ? body.error
            : buildHttpFallbackError(res, 'E-mail ou senha inválidos.', {
                method: 'POST',
                contentType,
                textSnippet,
                action: 'fazer login',
              }),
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
    const { body, contentType, textSnippet } = await parseResponseSafe(res);
    if (!res.ok || !body.ok) {
      return {
        ok: false,
        status: res.status,
        error:
          typeof body.error === 'string'
            ? body.error
            : buildHttpFallbackError(res, 'Sessão expirada.', {
                method: 'POST',
                contentType,
                textSnippet,
                action: 'renovar a sessão',
              }),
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
    const compressedPayload = await buildCompressedJsonRequest({ pack });
    const plainBody = JSON.stringify({ pack });
    const strategies: Array<{ url: string; method: 'POST' | 'PUT'; body: string; headers: Record<string, string> }> = [
      {
        url: '/api/supabase/global-db/save',
        method: 'POST',
        body: compressedPayload.body,
        headers: compressedPayload.headers,
      },
      ...(compressedPayload.body !== plainBody
        ? [
            {
              url: '/api/supabase/global-db/save',
              method: 'POST' as const,
              body: plainBody,
              headers: { 'Content-Type': 'application/json' },
            },
          ]
        : []),
      {
        url: '/api/supabase/global-db',
        method: 'PUT',
        body: compressedPayload.body,
        headers: compressedPayload.headers,
      },
    ];

    let lastFailure: CloudApiResult<{ clubsCount: number; trophiesCount: number; updatedAt: string }> = {
      ok: false,
      error: 'Erro ao publicar Base Oficial.',
    };

    for (const strategy of strategies) {
      const res = await fetch(strategy.url, {
        method: strategy.method,
        credentials: 'include',
        headers: {
          ...strategy.headers,
          Authorization: `Bearer ${accessToken}`,
        },
        body: strategy.body,
      });
      const { body, contentType, textSnippet } = await parseResponseSafe(res);
      if (res.ok && body.ok) {
        return {
          ok: true,
          data: {
            clubsCount: Number(body.clubsCount) || 0,
            trophiesCount: Number(body.trophiesCount) || 0,
            updatedAt: String(body.updatedAt ?? new Date().toISOString()),
          },
        };
      }
      const hasJsonError = typeof body.error === 'string';
      lastFailure = {
        ok: false,
        status: res.status,
        code: typeof body.code === 'string' ? body.code : undefined,
        error: hasJsonError
          ? (body.error as string)
          : buildHttpFallbackError(res, 'Erro ao publicar Base Oficial.', {
              method: strategy.method,
              contentType,
              textSnippet,
            }),
      };
      // Só tenta próxima estratégia se o bloqueio veio de fora da API (sem body.error) ou rota ausente (404/405)
      if (!hasJsonError && (res.status === 403 || res.status === 404 || res.status === 405)) {
        continue;
      }
      return lastFailure;
    }

    return lastFailure;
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
  const compressedPayload = await buildCompressedJsonRequest({ career: compacted });
  const plainBody = JSON.stringify({ career: compacted });
  const encodedId = encodeURIComponent(career.id);
  const postEndpoint = `/api/supabase/careers/${encodedId}/save`;
  const putEndpoint = `/api/supabase/careers/${encodedId}`;

  const strategies: Array<{
    url: string;
    method: 'POST' | 'PUT';
    body: string;
    headers: Record<string, string>;
    kind: 'post-gz' | 'post-plain' | 'put-gz';
  }> = [
    {
      url: postEndpoint,
      method: 'POST',
      body: compressedPayload.body,
      headers: compressedPayload.headers,
      kind: 'post-gz',
    },
    ...(compressedPayload.body !== plainBody
      ? [
          {
            url: postEndpoint,
            method: 'POST' as const,
            body: plainBody,
            headers: { 'Content-Type': 'application/json' },
            kind: 'post-plain' as const,
          },
        ]
      : []),
    {
      url: putEndpoint,
      method: 'PUT',
      body: compressedPayload.body,
      headers: compressedPayload.headers,
      kind: 'put-gz',
    },
  ];

  let lastFailure: CloudApiResult<{ updatedAt: string }> = {
    ok: false,
    error: 'Não foi possível salvar na nuvem. Tente novamente.',
  };

  for (const strategy of strategies) {
    const maxAttempts = strategy.kind === 'post-gz' ? 2 : 1;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const signal =
          typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
            ? AbortSignal.timeout(25_000)
            : undefined;

        const res = await fetch(strategy.url, {
          method: strategy.method,
          credentials: 'include',
          signal,
          headers: {
            ...strategy.headers,
            Authorization: `Bearer ${accessToken}`,
          },
          body: strategy.body,
        });
        const { body, contentType, textSnippet } = await parseResponseSafe(res);
        if (res.ok && body.ok) {
          return {
            ok: true,
            data: { updatedAt: String(body.updatedAt ?? new Date().toISOString()) },
          };
        }

        const isTransientGateway = res.status === 502 || res.status === 503 || res.status === 504;
        if (isTransientGateway && attempt < maxAttempts) {
          await waitMs(700);
          continue;
        }

        const hasJsonError = typeof body.error === 'string';
        lastFailure = {
          ok: false,
          status: res.status,
          code: typeof body.code === 'string' ? body.code : undefined,
          error: hasJsonError
            ? (body.error as string)
            : buildHttpFallbackError(res, 'Não foi possível salvar na nuvem.', {
                method: strategy.method,
                contentType,
                textSnippet,
              }),
        };

        // Se o bloqueio 403 veio de proxy/WAF externo (sem JSON body.error) ou a rota POST ainda não existe
        // em um deploy antigo (404/405), tenta automaticamente a próxima estratégia (JSON puro / PUT).
        if (!hasJsonError && (res.status === 403 || res.status === 404 || res.status === 405)) {
          console.warn('[cloud-save-fallback]', {
            from: `${strategy.method} ${strategy.url}`,
            kind: strategy.kind,
            status: res.status,
            contentType,
          });
          break;
        }

        return lastFailure;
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
  }

  return lastFailure;
}

export async function apiDeleteCloudCareer(
  accessToken: string,
  careerId: string
): Promise<CloudApiResult<void>> {
  try {
    const encodedId = encodeURIComponent(careerId);
    let res = await fetch(`/api/supabase/careers/${encodedId}/delete`, {
      method: 'POST',
      credentials: 'include',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (res.status === 404 || res.status === 405) {
      res = await fetch(`/api/supabase/careers/${encodedId}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
    }
    const { body, contentType, textSnippet } = await parseResponseSafe(res);
    if (!res.ok || !body.ok) {
      return {
        ok: false,
        status: res.status,
        error:
          typeof body.error === 'string'
            ? body.error
            : buildHttpFallbackError(res, 'Erro ao excluir carreira na nuvem.', {
                method: res.status === 403 ? 'POST/DELETE' : undefined,
                contentType,
                textSnippet,
              }),
      };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Erro de conexão ao excluir carreira.' };
  }
}
