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
  'save',
]);

export interface PersistedUIState {
  lastCareerId: string | null;
  activeSection: NavSection;
  preGameEditorOpen: boolean;
}

export function isValidNavSection(value: unknown): value is NavSection {
  return typeof value === 'string' && VALID_SECTIONS.has(value as NavSection);
}

export function readPersistedUIState(): PersistedUIState {
  try {
    const raw = window.localStorage.getItem(UI_STATE_STORAGE_KEY);
    if (!raw) {
      return { lastCareerId: null, activeSection: 'overview', preGameEditorOpen: false };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedUIState>;
    return {
      lastCareerId:
        typeof parsed.lastCareerId === 'string' && parsed.lastCareerId.trim().length > 0
          ? parsed.lastCareerId.trim()
          : null,
      activeSection: isValidNavSection(parsed.activeSection) ? parsed.activeSection : 'overview',
      preGameEditorOpen: Boolean(parsed.preGameEditorOpen),
    };
  } catch {
    return { lastCareerId: null, activeSection: 'overview', preGameEditorOpen: false };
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

export function syncNavigationUrl(careerId: string | null, section: NavSection | null): void {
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
    window.history.replaceState({}, '', url.toString());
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
