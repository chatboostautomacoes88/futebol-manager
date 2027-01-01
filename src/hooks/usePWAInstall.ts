import { useCallback, useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

declare global {
  interface WindowEventMap {
    beforeinstallprompt: BeforeInstallPromptEvent;
  }
  interface Window {
    __brazukaDeferredInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

export type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

interface PWAStoreState {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isInstalled: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  isInIframe: boolean;
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true
    );
  } catch {
    return false;
  }
}

function detectIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isClassicIOS = /iPad|iPhone|iPod/.test(ua) && !('MSStream' in window);
  const isIPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return isClassicIOS || isIPadOS;
}

function detectAndroid(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent || '');
}

function detectInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

const listeners = new Set<() => void>();
let initialized = false;

let storeState: PWAStoreState = {
  deferredPrompt:
    typeof window !== 'undefined' ? (window.__brazukaDeferredInstallPrompt ?? null) : null,
  isInstalled: detectStandalone(),
  isIOS: detectIOS(),
  isAndroid: detectAndroid(),
  isInIframe: detectInIframe(),
};

function emitStoreChange() {
  for (const listener of listeners) {
    listener();
  }
}

function updateStore(patch: Partial<PWAStoreState>) {
  storeState = { ...storeState, ...patch };
  emitStoreChange();
}

/**
 * Inicializa os listeners globais de instalação PWA uma única vez no boot do app,
 * evitando perder o evento beforeinstallprompt enquanto a sessão ou carreira carregam.
 */
export function initPWAInstallListener(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  // Absorve qualquer evento capturado antes do bundle carregar (script inline em index.html)
  if (window.__brazukaDeferredInstallPrompt && !storeState.deferredPrompt) {
    storeState = {
      ...storeState,
      deferredPrompt: window.__brazukaDeferredInstallPrompt,
    };
  }

  const standaloneMedia = window.matchMedia('(display-mode: standalone)');
  const fullscreenMedia = window.matchMedia('(display-mode: fullscreen)');
  const updateStandalone = () => {
    const installed = detectStandalone();
    if (installed !== storeState.isInstalled) {
      updateStore({ isInstalled: installed });
    }
  };

  const handleBeforeInstallPrompt = (e: BeforeInstallPromptEvent) => {
    e.preventDefault();
    window.__brazukaDeferredInstallPrompt = e;
    updateStore({ deferredPrompt: e });
  };

  const handleAppInstalled = () => {
    window.__brazukaDeferredInstallPrompt = null;
    updateStore({ isInstalled: true, deferredPrompt: null });
  };

  window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  window.addEventListener('appinstalled', handleAppInstalled);
  standaloneMedia.addEventListener?.('change', updateStandalone);
  fullscreenMedia.addEventListener?.('change', updateStandalone);
}

// Garante inicialização imediata assim que o módulo for importado
initPWAInstallListener();

export function usePWAInstall() {
  const [state, setState] = useState<PWAStoreState>(() => {
    initPWAInstallListener();
    return storeState;
  });

  useEffect(() => {
    initPWAInstallListener();
    const sync = () => setState(storeState);
    listeners.add(sync);
    sync();
    return () => {
      listeners.delete(sync);
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<InstallOutcome> => {
    const activePrompt = storeState.deferredPrompt ?? window.__brazukaDeferredInstallPrompt ?? null;
    if (!activePrompt) return 'unavailable';
    try {
      await activePrompt.prompt();
      const { outcome } = await activePrompt.userChoice;
      window.__brazukaDeferredInstallPrompt = null;
      if (outcome === 'accepted') {
        updateStore({ deferredPrompt: null, isInstalled: true });
        return 'accepted';
      }
      updateStore({ deferredPrompt: null });
      return 'dismissed';
    } catch {
      return 'unavailable';
    }
  }, []);

  return {
    /** Navegadores Chromium/Android/Desktop com prompt nativo pronto para 1 clique */
    canInstallNative: Boolean(state.deferredPrompt) && !state.isInstalled,
    /** iPhone / iPad Safari (instrução Compartilhar -> Adicionar à Tela de Início) */
    canShowIOSInstructions: state.isIOS && !state.isInstalled,
    /** Android sem prompt nativo capturado (ex.: Firefox ou prompt dispensado) */
    isAndroid: state.isAndroid,
    /** Aplicativo aberto dentro de um iframe (ex.: preview) onde o browser bloqueia instalação direta */
    isInIframe: state.isInIframe,
    /** Qualquer opção de instalação disponível (sempre verdadeiro fora do modo standalone) */
    canInstall: !state.isInstalled,
    isInstalled: state.isInstalled,
    isIOS: state.isIOS,
    promptInstall,
  };
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);

    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  return isOnline;
}
