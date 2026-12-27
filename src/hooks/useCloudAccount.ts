import { useCallback, useEffect, useRef, useState } from 'react';
import { CareerSave } from '../types';
import { CustomDatabasePack } from '../engine/customDatabase';
import {
  CloudCareerSummary,
  CloudSession,
  CloudUser,
  apiClearGlobalDb,
  apiDeleteCloudCareer,
  apiListCloudCareers,
  apiLoadCloudCareer,
  apiLoadGlobalDb,
  apiRefreshSession,
  apiRestoreSession,
  apiSaveCloudCareer,
  apiSaveGlobalDb,
  apiSignIn,
  apiSignOut,
  apiSignUp,
} from '../services/cloudSync';

export interface CloudAccountState {
  user: CloudUser | null;
  isAdmin: boolean;
  hydrating: boolean;
  cloudCareers: CloudCareerSummary[];
  busy: boolean;
  syncing: boolean;
  lastSyncedAt: string | null;
  signIn: (email: string, password: string) => Promise<{ ok: boolean; error?: string; code?: string }>;
  signUp: (
    email: string,
    password: string,
    displayName: string
  ) => Promise<{
    ok: boolean;
    error?: string;
    code?: string;
    requiresEmailConfirmation?: boolean;
    message?: string;
  }>;
  signOut: () => void;
  refreshCloudCareers: () => Promise<CloudCareerSummary[]>;
  saveCareerToCloud: (
    career: CareerSave,
    options?: { silent?: boolean }
  ) => Promise<{ ok: boolean; error?: string }>;
  loadCareerFromCloud: (careerId: string) => Promise<{ ok: boolean; career?: CareerSave; error?: string }>;
  deleteCareerFromCloud: (careerId: string) => Promise<{ ok: boolean; error?: string }>;
  loadGlobalDbFromCloud: () => Promise<{
    ok: boolean;
    pack?: CustomDatabasePack | null;
    error?: string;
    code?: string;
    message?: string;
  }>;
  publishGlobalDbToCloud: (
    pack: CustomDatabasePack
  ) => Promise<{ ok: boolean; clubsCount?: number; trophiesCount?: number; error?: string }>;
  clearGlobalDbInCloud: () => Promise<{ ok: boolean; error?: string }>;
}

export function useCloudAccount(): CloudAccountState {
  // Tokens de sessão mantidos apenas em memória + cookie HttpOnly no servidor (sem localStorage)
  const sessionRef = useRef<CloudSession | null>(null);
  const [user, setUser] = useState<CloudUser | null>(null);
  const [hydrating, setHydrating] = useState(true);
  const [cloudCareers, setCloudCareers] = useState<CloudCareerSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void apiRestoreSession().then(async (res) => {
      if (!active) return;
      if (res.ok && res.data) {
        sessionRef.current = res.data.session;
        setUser(res.data.user);
        const listRes = await apiListCloudCareers(res.data.session.accessToken);
        if (active && listRes.ok && listRes.data) {
          setCloudCareers(listRes.data);
        }
      }
      if (active) {
        setHydrating(false);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const getValidAccessToken = useCallback(async (): Promise<string | null> => {
    const current = sessionRef.current;
    if (!current) return null;

    const nowSec = Math.floor(Date.now() / 1000);
    if (current.expiresAt && current.expiresAt - nowSec < 90 && current.refreshToken) {
      const refreshed = await apiRefreshSession(current.refreshToken);
      if (refreshed.ok && refreshed.data) {
        sessionRef.current = refreshed.data.session;
        setUser(refreshed.data.user);
        return refreshed.data.session.accessToken;
      }
      sessionRef.current = null;
      setUser(null);
      setCloudCareers([]);
      return null;
    }

    return current.accessToken;
  }, []);

  const refreshCloudCareers = useCallback(async (): Promise<CloudCareerSummary[]> => {
    const token = await getValidAccessToken();
    if (!token) return [];
    const res = await apiListCloudCareers(token);
    if (res.ok && res.data) {
      setCloudCareers(res.data);
      return res.data;
    }
    return [];
  }, [getValidAccessToken]);

  const signIn = useCallback(async (email: string, password: string) => {
    setBusy(true);
    try {
      const res = await apiSignIn(email, password);
      if (!res.ok || !res.data) {
        return { ok: false, error: res.error, code: res.code };
      }
      sessionRef.current = res.data.session;
      setUser(res.data.user);
      const listRes = await apiListCloudCareers(res.data.session.accessToken);
      if (listRes.ok && listRes.data) {
        setCloudCareers(listRes.data);
      }
      return { ok: true };
    } finally {
      setBusy(false);
    }
  }, []);

  const signUp = useCallback(async (email: string, password: string, displayName: string) => {
    setBusy(true);
    try {
      const res = await apiSignUp(email, password, displayName);
      if (!res.ok) {
        return { ok: false, error: res.error, code: res.code };
      }
      if (res.requiresEmailConfirmation) {
        return {
          ok: true,
          requiresEmailConfirmation: true,
          message: res.message,
        };
      }
      if (res.data) {
        sessionRef.current = res.data.session;
        setUser(res.data.user);
        setCloudCareers([]);
      }
      return { ok: true };
    } finally {
      setBusy(false);
    }
  }, []);

  const signOut = useCallback(() => {
    sessionRef.current = null;
    setUser(null);
    setCloudCareers([]);
    setLastSyncedAt(null);
    void apiSignOut();
  }, []);

  const forceRefreshAccessToken = useCallback(async (): Promise<string | null> => {
    const current = sessionRef.current;
    const refreshed = await apiRefreshSession(current?.refreshToken);
    if (refreshed.ok && refreshed.data) {
      sessionRef.current = refreshed.data.session;
      setUser(refreshed.data.user);
      return refreshed.data.session.accessToken;
    }
    return null;
  }, []);

  const saveCareerToCloud = useCallback(
    async (
      career: CareerSave,
      options?: { silent?: boolean }
    ): Promise<{ ok: boolean; error?: string }> => {
      let token = await getValidAccessToken();
      if (!token) {
        token = await forceRefreshAccessToken();
      }
      if (!token) {
        return { ok: false, error: 'Entre na sua conta para salvar sua evolução na nuvem.' };
      }
      if (options?.silent) {
        setSyncing(true);
      } else {
        setBusy(true);
      }
      try {
        let res = await apiSaveCloudCareer(token, career);
        if (!res.ok && res.status === 401) {
          const freshToken = await forceRefreshAccessToken();
          if (freshToken) {
            res = await apiSaveCloudCareer(freshToken, career);
          }
        }
        if (!res.ok) {
          return { ok: false, error: res.error };
        }
        setLastSyncedAt(res.data?.updatedAt ?? new Date().toISOString());
        await refreshCloudCareers();
        return { ok: true };
      } finally {
        if (options?.silent) {
          setSyncing(false);
        } else {
          setBusy(false);
        }
      }
    },
    [getValidAccessToken, forceRefreshAccessToken, refreshCloudCareers]
  );

  const loadCareerFromCloud = useCallback(
    async (careerId: string): Promise<{ ok: boolean; career?: CareerSave; error?: string }> => {
      let token = await getValidAccessToken();
      if (!token) {
        token = await forceRefreshAccessToken();
      }
      if (!token) {
        return { ok: false, error: 'Entre na sua conta para carregar da nuvem.' };
      }
      setBusy(true);
      try {
        let res = await apiLoadCloudCareer(token, careerId);
        if (!res.ok && res.status === 401) {
          const freshToken = await forceRefreshAccessToken();
          if (freshToken) {
            res = await apiLoadCloudCareer(freshToken, careerId);
          }
        }
        if (!res.ok || !res.data) {
          return { ok: false, error: res.error };
        }
        return { ok: true, career: res.data };
      } finally {
        setBusy(false);
      }
    },
    [getValidAccessToken, forceRefreshAccessToken]
  );

  const deleteCareerFromCloud = useCallback(
    async (careerId: string): Promise<{ ok: boolean; error?: string }> => {
      let token = await getValidAccessToken();
      if (!token) {
        token = await forceRefreshAccessToken();
      }
      if (!token) {
        return { ok: false, error: 'Sessão não autenticada.' };
      }
      setBusy(true);
      try {
        let res = await apiDeleteCloudCareer(token, careerId);
        if (!res.ok && res.status === 401) {
          const freshToken = await forceRefreshAccessToken();
          if (freshToken) {
            res = await apiDeleteCloudCareer(freshToken, careerId);
          }
        }
        if (!res.ok) {
          return { ok: false, error: res.error };
        }
        setCloudCareers((prev) => prev.filter((item) => item.careerId !== careerId));
        return { ok: true };
      } finally {
        setBusy(false);
      }
    },
    [getValidAccessToken, forceRefreshAccessToken]
  );

  const loadGlobalDbFromCloud = useCallback(async (): Promise<{
    ok: boolean;
    pack?: CustomDatabasePack | null;
    error?: string;
    code?: string;
    message?: string;
  }> => {
    const token = await getValidAccessToken();
    const res = await apiLoadGlobalDb(token ?? undefined);
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    return {
      ok: true,
      pack: res.data ?? null,
      code: res.code,
      message: res.message,
    };
  }, [getValidAccessToken]);

  const publishGlobalDbToCloud = useCallback(
    async (
      pack: CustomDatabasePack
    ): Promise<{ ok: boolean; clubsCount?: number; trophiesCount?: number; error?: string }> => {
      let token = await getValidAccessToken();
      if (!token) {
        token = await forceRefreshAccessToken();
      }
      if (!token || !user?.isAdmin) {
        return { ok: false, error: 'Apenas o administrador pode publicar a Base Oficial do jogo.' };
      }
      setBusy(true);
      try {
        let res = await apiSaveGlobalDb(token, pack);
        if (!res.ok && res.status === 401) {
          const freshToken = await forceRefreshAccessToken();
          if (freshToken) {
            res = await apiSaveGlobalDb(freshToken, pack);
          }
        }
        if (!res.ok) {
          return { ok: false, error: res.error };
        }
        setLastSyncedAt(res.data?.updatedAt ?? new Date().toISOString());
        return {
          ok: true,
          clubsCount: res.data?.clubsCount,
          trophiesCount: res.data?.trophiesCount,
        };
      } finally {
        setBusy(false);
      }
    },
    [getValidAccessToken, forceRefreshAccessToken, user?.isAdmin]
  );

  const clearGlobalDbInCloud = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    const token = await getValidAccessToken();
    if (!token || !user?.isAdmin) {
      return { ok: false, error: 'Apenas o administrador pode restaurar a Base Oficial.' };
    }
    const res = await apiClearGlobalDb(token);
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  }, [getValidAccessToken, user?.isAdmin]);

  return {
    user,
    isAdmin: Boolean(user?.isAdmin),
    hydrating,
    cloudCareers,
    busy,
    syncing,
    lastSyncedAt,
    signIn,
    signUp,
    signOut,
    refreshCloudCareers,
    saveCareerToCloud,
    loadCareerFromCloud,
    deleteCareerFromCloud,
    loadGlobalDbFromCloud,
    publishGlobalDbToCloud,
    clearGlobalDbInCloud,
  };
}
