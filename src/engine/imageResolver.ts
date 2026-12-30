import { useEffect, useState } from 'react';
import { sanitizeImageUrl, validateImageUrl } from './formatters';

interface ClientResolveResult {
  ok: boolean;
  imageUrl?: string;
  resolved?: boolean;
  error?: string;
}

const resolvedUrlCache = new Map<string, string | null>();
const inflightResolutions = new Map<string, Promise<ClientResolveResult>>();

const DIRECT_IMAGE_EXTENSION_RE =
  /\.(png|jpe?g|webp|avif|gif|svg|bmp|ico)(\?.*)?$/i;

const KNOWN_DIRECT_IMAGE_HOSTS = [
  'img.a.transfermarkt.technology',
  'tmssl.akamaized.net',
  'upload.wikimedia.org',
  'i.imgur.com',
  'i.ibb.co',
  'lh3.googleusercontent.com',
  'encrypted-tbn0.gstatic.com',
  'encrypted-tbn1.gstatic.com',
  'encrypted-tbn2.gstatic.com',
  'encrypted-tbn3.gstatic.com',
  'pbs.twimg.com',
  'raw.githubusercontent.com',
  'images.unsplash.com',
  's2-ge.glbimg.com',
  's.glbimg.com',
  'a.espncdn.com',
  'img.sofascore.com',
  'api.sofascore.app',
  'cdn.sofifa.net',
];

/**
 * Converte instantaneamente links de compartilhamento conhecidos (Google imgres / Google Drive)
 * sem precisar de requisição ao servidor.
 */
export function quickNormalizeImageUrl(raw?: string | null): string | undefined {
  const clean = sanitizeImageUrl(raw);
  if (!clean) return undefined;

  try {
    const parsed = new URL(clean);
    const host = parsed.hostname.toLowerCase();

    if (host.includes('google.') && parsed.pathname.includes('/imgres')) {
      const imgurl = parsed.searchParams.get('imgurl');
      const validImg = sanitizeImageUrl(imgurl);
      if (validImg) return validImg;
    }

    if (host.includes('google.') && parsed.pathname === '/url') {
      const target = parsed.searchParams.get('url') || parsed.searchParams.get('q');
      const validTarget = sanitizeImageUrl(target);
      if (validTarget) return validTarget;
    }

    if (host === 'drive.google.com') {
      const match = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
      const id = match?.[1] || parsed.searchParams.get('id');
      if (id) {
        return `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w800`;
      }
    }
  } catch {
    return clean;
  }

  return clean;
}

/**
 * Detecta se a URL é um link de compartilhamento ou página web (ex.: share.google,
 * images.app.goo.gl, páginas do Transfermarkt/Imgur/ImgBB/Wikipedia) que precisa
 * ser resolvido no backend para extrair a URL real da imagem.
 */
export function needsServerImageResolution(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();

    if (
      host === 'share.google' ||
      host.endsWith('.share.google') ||
      (host.includes('google.') && path.includes('share.google')) ||
      host === 'images.app.goo.gl' ||
      host === 'goo.gl' ||
      host === 'g.co' ||
      host === 'bit.ly' ||
      host === 'tinyurl.com' ||
      host === 't.co' ||
      host === 'ibb.co' ||
      host === 'imgur.com' ||
      host === 'www.imgur.com' ||
      host.includes('pinterest.')
    ) {
      return true;
    }

    if (KNOWN_DIRECT_IMAGE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
      return false;
    }

    if (host === 'drive.google.com' && path.startsWith('/thumbnail')) {
      return false;
    }

    if (DIRECT_IMAGE_EXTENSION_RE.test(parsed.pathname)) {
      return false;
    }

    // Páginas HTML conhecidas (Transfermarkt, Wikipedia, etc.)
    if (
      host.includes('transfermarkt.') ||
      host.includes('wikipedia.org') ||
      host.includes('wikimedia.org') ||
      path.endsWith('.html') ||
      path.endsWith('.htm')
    ) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

export function getProxiedImageUrl(imageUrl: string): string {
  return `/api/image-proxy?url=${encodeURIComponent(imageUrl)}`;
}

/**
 * Resolve uma URL externa (inclusive links share.google e páginas com og:image)
 * via backend seguro (/api/resolve-image), com cache e deduplicação de requisições.
 */
export async function resolveExternalImageUrl(rawUrl: string): Promise<ClientResolveResult> {
  const normalized = quickNormalizeImageUrl(rawUrl);
  if (!normalized) {
    return {
      ok: false,
      error: 'Informe uma URL válida iniciada por http:// ou https:// (sem base64).',
    };
  }

  if (resolvedUrlCache.has(normalized)) {
    const cached = resolvedUrlCache.get(normalized);
    if (cached) {
      return { ok: true, imageUrl: cached, resolved: cached !== normalized };
    }
    return {
      ok: false,
      error: 'Não foi possível extrair uma imagem válida desse link.',
    };
  }

  const existing = inflightResolutions.get(normalized);
  if (existing) {
    return existing;
  }

  const promise = (async (): Promise<ClientResolveResult> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 7500);
    try {
      const response = await fetch(
        `/api/resolve-image?url=${encodeURIComponent(normalized)}`,
        { signal: controller.signal }
      );
      const data = (await response.json().catch(() => null)) as {
        ok?: boolean;
        imageUrl?: string;
        resolved?: boolean;
        error?: string;
      } | null;

      if (response.ok && data?.ok && data.imageUrl) {
        const safeResolved = sanitizeImageUrl(data.imageUrl);
        if (safeResolved) {
          resolvedUrlCache.set(normalized, safeResolved);
          return {
            ok: true,
            imageUrl: safeResolved,
            resolved: Boolean(data.resolved || safeResolved !== rawUrl.trim()),
          };
        }
      }

      resolvedUrlCache.set(normalized, null);
      return {
        ok: false,
        error:
          data?.error ||
          'Não foi possível obter a imagem desse link. Tente outro link ou o link direto da imagem.',
      };
    } catch (err) {
      // Se for erro de rede/timeout e o link já parecer uma imagem direta, permite uso direto
      if (!needsServerImageResolution(normalized)) {
        return { ok: true, imageUrl: normalized, resolved: normalized !== rawUrl.trim() };
      }
      return {
        ok: false,
        error:
          err instanceof DOMException && err.name === 'AbortError'
            ? 'Tempo esgotado ao abrir o link. Tente novamente ou use o link direto da imagem.'
            : 'Falha ao consultar o link da imagem. Verifique a conexão e tente novamente.',
      };
    } finally {
      window.clearTimeout(timer);
      inflightResolutions.delete(normalized);
    }
  })();

  inflightResolutions.set(normalized, promise);
  return promise;
}

/**
 * Helper para os formulários de edição de URL (Clube/Jogador):
 * - Se vazio, limpa a URL (restaura escudo/avatar padrão).
 * - Se for link de compartilhamento (ex.: share.google), resolve para a URL direta real antes de salvar.
 * - Nunca trava a interface graças ao timeout curto e validação prévia.
 */
export async function prepareImageUrlForSave(rawInput: string): Promise<{
  ok: boolean;
  url: string;
  wasResolved?: boolean;
  isMixedContent?: boolean;
  warning?: string;
  error?: string;
}> {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: true, url: '' };
  }

  const validation = validateImageUrl(trimmed);
  if (!validation.valid) {
    return {
      ok: false,
      url: '',
      error:
        validation.error ??
        'Use uma URL válida iniciada por https:// (ou http://). Links base64/data:/javascript: são bloqueados.',
    };
  }

  const normalized = quickNormalizeImageUrl(trimmed);
  if (!normalized) {
    return {
      ok: false,
      url: '',
      error: 'Use uma URL válida iniciada por https:// (ou http://).',
    };
  }

  if (needsServerImageResolution(normalized)) {
    const resolved = await resolveExternalImageUrl(normalized);
    if (resolved.ok && resolved.imageUrl) {
      const resolvedVal = validateImageUrl(resolved.imageUrl);
      return {
        ok: true,
        url: resolved.imageUrl,
        wasResolved: true,
        isMixedContent: resolvedVal.isMixedContent,
        warning: resolvedVal.warning,
      };
    }
    return {
      ok: false,
      url: '',
      error:
        resolved.error ||
        'Não foi possível extrair a imagem desse link de compartilhamento.',
    };
  }

  return {
    ok: true,
    url: normalized,
    wasResolved: normalized !== trimmed,
    isMixedContent: validation.isMixedContent,
    warning: validation.warning,
  };
}

export type ImageLinkHealthStatus =
  | 'ok'
  | 'mixed_http'
  | 'hotlink_blocked'
  | 'broken'
  | 'invalid';

export interface ImageLinkProbeResult {
  url: string;
  status: ImageLinkHealthStatus;
  httpStatus?: number | null;
  contentType?: string | null;
  reason: string;
  checkedAt: string;
}

/**
 * Testa uma URL de imagem via backend (/api/check-image-url) ou fetch direto em ambiente Node/CLI.
 * Distingue: carregou (ok), HTTP misto (mixed_http), bloqueou hotlink (hotlink_blocked), quebrado (broken), inválido (invalid).
 */
export async function probeImageUrl(
  rawUrl: string,
  options?: { useApiEndpoint?: boolean; timeoutMs?: number }
): Promise<ImageLinkProbeResult> {
  const checkedAt = new Date().toISOString();
  const validation = validateImageUrl(rawUrl);

  if (validation.empty) {
    return {
      url: '',
      status: 'invalid',
      reason: 'Nenhuma URL informada.',
      checkedAt,
    };
  }

  if (!validation.valid) {
    return {
      url: rawUrl.trim(),
      status: 'invalid',
      reason: validation.error ?? 'URL inválida.',
      checkedAt,
    };
  }

  const normalized = quickNormalizeImageUrl(validation.normalizedUrl) ?? validation.normalizedUrl;
  const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
  const useApi = options?.useApiEndpoint ?? isBrowser;
  const timeoutMs = options?.timeoutMs ?? 7000;

  if (useApi && isBrowser) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(`/api/check-image-url?url=${encodeURIComponent(normalized)}`, {
        signal: controller.signal,
      });
      const data = (await resp.json().catch(() => null)) as {
        status?: ImageLinkHealthStatus;
        httpStatus?: number | null;
        contentType?: string | null;
        reason?: string;
        checkedAt?: string;
      } | null;
      if (resp.ok && data?.status) {
        return {
          url: normalized,
          status: data.status,
          httpStatus: data.httpStatus ?? null,
          contentType: data.contentType ?? null,
          reason: data.reason ?? 'Verificado.',
          checkedAt: data.checkedAt ?? checkedAt,
        };
      }
    } catch {
      // fallback abaixo
    } finally {
      window.clearTimeout(timer);
    }

    // Fallback leve no browser via <img> caso o endpoint não responda
    return new Promise<ImageLinkProbeResult>((resolve) => {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      const timer = window.setTimeout(() => {
        resolve({
          url: normalized,
          status: 'broken',
          reason: 'Tempo esgotado ao carregar a imagem.',
          checkedAt: new Date().toISOString(),
        });
      }, timeoutMs);
      img.onload = () => {
        window.clearTimeout(timer);
        resolve({
          url: normalized,
          status: validation.isMixedContent ? 'mixed_http' : 'ok',
          reason: validation.isMixedContent
            ? 'Carregou via HTTP (conteúdo misto — prefira HTTPS).'
            : 'Imagem carregada com sucesso.',
          checkedAt: new Date().toISOString(),
        });
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        resolve({
          url: normalized,
          status: 'broken',
          reason: 'Falha ao carregar imagem (link quebrado ou bloqueio de hotlink).',
          checkedAt: new Date().toISOString(),
        });
      };
      img.src = normalized;
    });
  }

  // Modo direto (CLI / Node.js / validação automatizada)
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(normalized, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.5',
        Referer: 'https://brazuka-manager.app/',
      },
    });
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    const corp = (resp.headers.get('cross-origin-resource-policy') || '').toLowerCase();
    try {
      await resp.body?.cancel();
    } catch {
      // ignore
    }
    if (resp.status === 401 || resp.status === 403 || resp.status === 451) {
      return {
        url: normalized,
        status: 'hotlink_blocked',
        httpStatus: resp.status,
        contentType: ct || null,
        reason: `Site bloqueou exibição externa / hotlink (HTTP ${resp.status}).`,
        checkedAt,
      };
    }
    if (!resp.ok) {
      return {
        url: normalized,
        status: 'broken',
        httpStatus: resp.status,
        contentType: ct || null,
        reason: `Link quebrado (HTTP ${resp.status}).`,
        checkedAt,
      };
    }
    if (!ct.startsWith('image/')) {
      return {
        url: normalized,
        status: 'broken',
        httpStatus: resp.status,
        contentType: ct || null,
        reason: `Conteúdo não é imagem (${ct.split(';')[0] || 'desconhecido'}).`,
        checkedAt,
      };
    }
    if (corp === 'same-origin' || corp === 'same-site') {
      return {
        url: normalized,
        status: 'hotlink_blocked',
        httpStatus: resp.status,
        contentType: ct,
        reason: `Servidor bloqueia incorporação externa (CORP: ${corp}).`,
        checkedAt,
      };
    }
    return {
      url: normalized,
      status: validation.isMixedContent ? 'mixed_http' : 'ok',
      httpStatus: resp.status,
      contentType: ct,
      reason: validation.isMixedContent
        ? 'Carregou via HTTP (conteúdo misto — prefira HTTPS).'
        : 'Imagem carregada com sucesso.',
      checkedAt,
    };
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    return {
      url: normalized,
      status: 'broken',
      httpStatus: null,
      contentType: null,
      reason: isTimeout
        ? 'Tempo esgotado ao carregar a imagem.'
        : 'Falha de rede/DNS ao acessar a URL.',
      checkedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Executa verificação em lote de links com limite rigoroso de concorrência (padrão: 5 requisições simultâneas).
 */
export async function runConcurrentLinkAudit<T extends { url: string }>(
  items: T[],
  options?: {
    concurrency?: number;
    probeFn?: (url: string) => Promise<ImageLinkProbeResult>;
    onProgress?: (completed: number, total: number, current: T & { result: ImageLinkProbeResult }) => void;
  }
): Promise<Array<T & { result: ImageLinkProbeResult }>> {
  const concurrency = Math.max(1, Math.min(10, options?.concurrency ?? 5));
  const probeFn = options?.probeFn ?? ((url: string) => probeImageUrl(url));
  const results = new Array<T & { result: ImageLinkProbeResult }>(items.length);
  let cursor = 0;
  let completed = 0;

  const worker = async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      const item = items[idx];
      const result = await probeFn(item.url);
      const merged = { ...item, result };
      results[idx] = merged;
      completed++;
      options?.onProgress?.(completed, items.length, merged);
    }
  };

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

export type ImageLoadStage = 'idle' | 'resolving' | 'direct' | 'proxy' | 'failed';

/**
 * Hook resiliente para <ClubBadge /> e <PlayerAvatar />:
 * 1) Resolve automaticamente links de compartilhamento (ex.: share.google) já salvos ou digitados.
 * 2) Carrega direto da CDN para máxima performance.
 * 3) Se o carregamento direto falhar (hotlink/CORP/formato/página), tenta 1 vez via proxy seguro.
 * 4) Se ainda falhar, exibe imediatamente o fallback vetorial (sem loops nem travamentos).
 */
export function useResilientImage(rawUrl?: string | null): {
  src: string | null;
  stage: ImageLoadStage;
  onImageError: () => void;
} {
  const normalized = quickNormalizeImageUrl(rawUrl);
  const isImmediateDirect = Boolean(normalized && !needsServerImageResolution(normalized));
  const [resolvedDirectUrl, setResolvedDirectUrl] = useState<string | null>(() =>
    isImmediateDirect ? (normalized ?? null) : null
  );
  const [stage, setStage] = useState<ImageLoadStage>(() =>
    isImmediateDirect ? 'direct' : 'idle'
  );

  useEffect(() => {
    if (!normalized) {
      setResolvedDirectUrl(null);
      setStage('idle');
      return;
    }

    if (!needsServerImageResolution(normalized)) {
      setResolvedDirectUrl(normalized);
      setStage('direct');
      return;
    }

    // Se já estiver no cache em memória, aplica sem delay
    if (resolvedUrlCache.has(normalized)) {
      const cached = resolvedUrlCache.get(normalized);
      if (cached) {
        setResolvedDirectUrl(cached);
        setStage('direct');
      } else {
        setResolvedDirectUrl(null);
        setStage('failed');
      }
      return;
    }

    let cancelled = false;
    setResolvedDirectUrl(null);
    setStage('resolving');

    resolveExternalImageUrl(normalized).then((res) => {
      if (cancelled) return;
      if (res.ok && res.imageUrl) {
        setResolvedDirectUrl(res.imageUrl);
        setStage('direct');
      } else {
        setResolvedDirectUrl(null);
        setStage('failed');
      }
    });

    return () => {
      cancelled = true;
    };
  }, [normalized]);

  const onImageError = () => {
    if (stage === 'direct' && resolvedDirectUrl) {
      setStage('proxy');
    } else {
      setStage('failed');
    }
  };

  let src: string | null = null;
  if (stage === 'direct' && resolvedDirectUrl) {
    src = resolvedDirectUrl;
  } else if (stage === 'proxy' && resolvedDirectUrl) {
    src = getProxiedImageUrl(resolvedDirectUrl);
  }

  return { src, stage, onImageError };
}

/**
 * Evita disparar requisições de resolução/prévia a cada tecla digitada em inputs de URL.
 */
export function useDebouncedImagePreview(rawUrl: string, delayMs = 400): string {
  const [debounced, setDebounced] = useState(rawUrl);

  useEffect(() => {
    const trimmed = rawUrl.trim();
    if (!trimmed) {
      setDebounced('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebounced(trimmed);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [rawUrl, delayMs]);

  return debounced;
}

