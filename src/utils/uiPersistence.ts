import { useEffect, useState } from 'react';
import { NavSection } from '../types';

const UI_STATE_STORAGE_KEY = 'brazuka_manager_ui_state_v1';
const SUB_STATE_PREFIX = 'brazuka_manager_sub_v1:';

const VALID_SECTIONS: ReadonlySet<NavSection> = new Set<NavSection>([
  'overview',
  'matchday',
  'squad',
  'training',
  'calendar',
  'competitions',
  'market',
  'finances',
  'board',
  'editor',
  'online',
  'save',
]);

export function getChallengeCodeFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('challenge')?.trim().toUpperCase();
    if (fromQuery && /^[A-Z0-9]{4,10}$/.test(fromQuery)) {
      return fromQuery;
    }
    const pathMatch = window.location.pathname.match(/^\/online\/([A-Za-z0-9]{4,10})\/?$/);
    if (pathMatch?.[1]) {
      return pathMatch[1].toUpperCase();
    }
    return null;
  } catch {
    return null;
  }
}

export interface PersistedUIState {
  lastCareerId: string | null;
  activeSection: NavSection;
  preGameEditorOpen: boolean;
  preferNewGameMenu: boolean;
}

export function isValidNavSection(value: unknown): value is NavSection {
  return typeof value === 'string' && VALID_SECTIONS.has(value as NavSection);
}

/**
 * Detecta se a aplicação foi aberta pelo PWA instalado (standalone/fullscreen)
 * ou pela rota direta do app (/app, /login, ?source=pwa), pulando a landing page.
 */
export function isPwaOrDirectAuthLaunch(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const pathname = window.location.pathname.replace(/\/+$/, '') || '/';
    if (pathname === '/app' || pathname === '/login') {
      return true;
    }
    const params = new URLSearchParams(window.location.search);
    if (params.get('source') === 'pwa') {
      return true;
    }
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true
    );
  } catch {
    return false;
  }
}

export function readPersistedUIState(): PersistedUIState {
  try {
    const raw = window.localStorage.getItem(UI_STATE_STORAGE_KEY);
    if (!raw) {
      return {
        lastCareerId: null,
        activeSection: 'overview',
        preGameEditorOpen: false,
        preferNewGameMenu: false,
      };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedUIState>;
    return {
      lastCareerId:
        typeof parsed.lastCareerId === 'string' && parsed.lastCareerId.trim().length > 0
          ? parsed.lastCareerId.trim()
          : null,
      activeSection: isValidNavSection(parsed.activeSection) ? parsed.activeSection : 'overview',
      preGameEditorOpen: Boolean(parsed.preGameEditorOpen),
      preferNewGameMenu: Boolean(parsed.preferNewGameMenu),
    };
  } catch {
    return {
      lastCareerId: null,
      activeSection: 'overview',
      preGameEditorOpen: false,
      preferNewGameMenu: false,
    };
  }
}

export function writePersistedUIState(patch: Partial<PersistedUIState>): void {
  try {
    const current = readPersistedUIState();
    const next: PersistedUIState = { ...current, ...patch };
    window.localStorage.setItem(UI_STATE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors (e.g. private browsing quota)
  }
}

export function getSectionFromUrl(): NavSection | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('section')?.trim();
    if (isValidNavSection(fromQuery)) return fromQuery;
    const hash = window.location.hash.replace(/^#/, '').trim();
    if (isValidNavSection(hash)) return hash;
    return null;
  } catch {
    return null;
  }
}

export function getInitialNavSection(): NavSection {
  return getSectionFromUrl() ?? readPersistedUIState().activeSection;
}

export function syncNavigationUrl(
  careerId: string | null,
  section: NavSection | null,
  mode: 'push' | 'replace' = 'replace'
): void {
  try {
    const url = new URL(window.location.href);
    if (careerId) {
      url.searchParams.set('career', careerId);
      if (section && isValidNavSection(section)) {
        url.searchParams.set('section', section);
      } else {
        url.searchParams.delete('section');
      }
    } else {
      url.searchParams.delete('career');
      url.searchParams.delete('section');
    }
    const nextUrl = `${url.pathname}${url.search}${url.hash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl === currentUrl) return;

    if (mode === 'push') {
      window.history.pushState({ careerId, section }, '', nextUrl);
    } else {
      window.history.replaceState({ careerId, section }, '', nextUrl);
    }
  } catch {
    // ignore history errors
  }
}

/**
 * Persiste estado de sub-abas ou filtros de tela no localStorage para sobreviver ao F5 / reabertura do PWA.
 */
export function usePersistedState<T extends string>(
  key: string,
  defaultValue: T,
  allowedValues?: readonly T[]
): [T, (value: T) => void] {
  const storageKey = `${SUB_STATE_PREFIX}${key}`;

  const [value, setValue] = useState<T>(() => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved !== null) {
        if (!allowedValues || allowedValues.includes(saved as T)) {
          return saved as T;
        }
      }
    } catch {
      // ignore storage errors
    }
    return defaultValue;
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, value);
    } catch {
      // ignore storage errors
    }
  }, [storageKey, value]);

  return [value, setValue];
}
