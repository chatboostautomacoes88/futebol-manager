import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CareerSave } from '../types';
import {
  OnlineDirectInvite,
  OnlineOpenRoomEntry,
  OnlineQueueStatus,
  OnlineRoomView,
  OnlineSpeedPreset,
  OnlineTeamSnapshot,
} from '../types/online';
import { CloudUser } from '../services/cloudSync';
import {
  OnlinePresenceSocket,
  apiAcceptDirectInvite,
  apiCancelDirectInvite,
  apiDeclineDirectInvite,
  apiGetDirectInvites,
  apiGetOnlineRoom,
  apiGetOpenRooms,
  apiJoinMatchmakingQueue,
  apiLeaveMatchmakingQueue,
  apiSendPresenceHeartbeat,
  buildPresencePayloadFromCareer,
  buildTeamSnapshotFromCareer,
} from '../services/onlineClient';

const EMPTY_QUEUE: OnlineQueueStatus = {
  inQueue: false,
  joinedAtMs: null,
  overallXI: null,
  currentRange: 4,
  waitingSeconds: 0,
  speedPreset: 'normal',
  timedOut: false,
};

export interface UseOnlinePresenceOptions {
  cloudUser: CloudUser | null;
  career: CareerSave | null;
  getAccessToken: () => Promise<string | null>;
  onRoomMatchedOrAccepted?: (room: OnlineRoomView) => void;
  onShowToast?: (
    message: string,
    tone?: 'success' | 'info' | 'warning' | 'error'
  ) => void;
}

export interface OnlinePresenceState {
  connected: boolean;
  onlineCount: number;
  openRooms: OnlineOpenRoomEntry[];
  receivedInvites: OnlineDirectInvite[];
  sentInvites: OnlineDirectInvite[];
  pendingReceivedInvites: OnlineDirectInvite[];
  pendingReceivedCount: number;
  queue: OnlineQueueStatus;
  queueTimeoutMessage: string | null;
  incomingBannerInvite: OnlineDirectInvite | null;
  inviteActionBusyId: string | null;
  dismissIncomingBanner: () => void;
  clearQueueTimeoutMessage: () => void;
  refreshOpenRoomsAndInvites: () => Promise<void>;
  joinQueue: (
    speedPreset: OnlineSpeedPreset,
    teamSnapshot?: OnlineTeamSnapshot | null
  ) => Promise<{ ok: boolean; error?: string; matchedRoom?: OnlineRoomView | null }>;
  leaveQueue: () => Promise<void>;
  acceptInvite: (
    inviteId: string,
    teamSnapshot?: OnlineTeamSnapshot | null
  ) => Promise<{ ok: boolean; room?: OnlineRoomView; error?: string }>;
  declineInvite: (inviteId: string) => Promise<{ ok: boolean; error?: string }>;
  cancelInvite: (inviteId: string) => Promise<{ ok: boolean; error?: string }>;
}

function upsertInvite(list: OnlineDirectInvite[], next: OnlineDirectInvite): OnlineDirectInvite[] {
  const idx = list.findIndex((item) => item.id === next.id);
  if (idx === -1) {
    return [next, ...list].slice(0, 25);
  }
  const clone = [...list];
  clone[idx] = next;
  return clone;
}

export function useOnlinePresence({
  cloudUser,
  career,
  getAccessToken,
  onRoomMatchedOrAccepted,
  onShowToast,
}: UseOnlinePresenceOptions): OnlinePresenceState {
  const [connected, setConnected] = useState(false);
  const [onlineCount, setOnlineCount] = useState(0);
  const [openRooms, setOpenRooms] = useState<OnlineOpenRoomEntry[]>([]);
  const [receivedInvites, setReceivedInvites] = useState<OnlineDirectInvite[]>([]);
  const [sentInvites, setSentInvites] = useState<OnlineDirectInvite[]>([]);
  const [queue, setQueue] = useState<OnlineQueueStatus>(EMPTY_QUEUE);
  const [queueTimeoutMessage, setQueueTimeoutMessage] = useState<string | null>(null);
  const [dismissedBannerIds, setDismissedBannerIds] = useState<Set<string>>(() => new Set());
  const [inviteActionBusyId, setInviteActionBusyId] = useState<string | null>(null);

  const socketRef = useRef<OnlinePresenceSocket | null>(null);
  const careerRef = useRef(career);
  careerRef.current = career;
  const getAccessTokenRef = useRef(getAccessToken);
  getAccessTokenRef.current = getAccessToken;
  const onMatchedRef = useRef(onRoomMatchedOrAccepted);
  onMatchedRef.current = onRoomMatchedOrAccepted;
  const onToastRef = useRef(onShowToast);
  onToastRef.current = onShowToast;
  const cloudUserId = cloudUser?.id ?? null;
  const hadUserRef = useRef(false);
  const autoOpenedInviteIdsRef = useRef<Set<string>>(new Set());
  const sentStatusByIdRef = useRef<Map<string, string>>(new Map());
  const hasSeededInvitesRef = useRef(false);
  const lastHttpHeartbeatAtRef = useRef(0);

  const presencePayload = useMemo(
    () =>
      career
        ? buildPresencePayloadFromCareer(career)
        : {
            managerName: cloudUser?.displayName || 'Treinador',
            club: null,
            overallXI: null,
          },
    [career, cloudUser?.displayName]
  );
  const presencePayloadRef = useRef(presencePayload);
  presencePayloadRef.current = presencePayload;

  // Conecta canal WebSocket global de presença/convites/fila/salas abertas enquanto logado
  useEffect(() => {
    if (!cloudUserId) {
      if (socketRef.current) {
        socketRef.current.close();
        socketRef.current = null;
      }
      if (hadUserRef.current) {
        hadUserRef.current = false;
        hasSeededInvitesRef.current = false;
        autoOpenedInviteIdsRef.current.clear();
        sentStatusByIdRef.current.clear();
        setConnected(false);
        setOnlineCount(0);
        setOpenRooms([]);
        setReceivedInvites([]);
        setSentInvites([]);
        setQueue(EMPTY_QUEUE);
        setQueueTimeoutMessage(null);
      }
      return;
    }

    hadUserRef.current = true;
    const sock = new OnlinePresenceSocket({
      getAccessToken: () => getAccessTokenRef.current(),
      getPresence: () => presencePayloadRef.current,
      onReady: (payload) => {
        setConnected(true);
        setOpenRooms(payload.openRooms);
        setReceivedInvites(payload.receivedInvites);
        setSentInvites(payload.sentInvites);
        setQueue(payload.queue);
        setOnlineCount(payload.onlineCount);
      },
      onOpenRooms: (rooms, count) => {
        setOpenRooms(rooms);
        setOnlineCount(count);
      },
      onQueueStatus: (nextQueue) => {
        setQueue(nextQueue);
        if (!nextQueue.inQueue) {
          setQueueTimeoutMessage(null);
        }
      },
      onQueueMatched: (room) => {
        setQueue(EMPTY_QUEUE);
        setQueueTimeoutMessage(null);
        onToastRef.current?.('Oponente encontrado! Entrando na sala...', 'success');
        onMatchedRef.current?.(room);
      },
      onQueueTimeout: (nextQueue, message) => {
        setQueue(nextQueue);
        setQueueTimeoutMessage(message);
      },
      onInviteReceived: (invite) => {
        setReceivedInvites((prev) => upsertInvite(prev, invite));
        setDismissedBannerIds((prev) => {
          if (!prev.has(invite.id)) return prev;
          const next = new Set(prev);
          next.delete(invite.id);
          return next;
        });
      },
      onInviteUpdated: (invite, room, message) => {
        if (invite.toUserId === cloudUserId) {
          setReceivedInvites((prev) => upsertInvite(prev, invite));
        }
        if (invite.fromUserId === cloudUserId) {
          setSentInvites((prev) => upsertInvite(prev, invite));
        }
        if (message) {
          const tone =
            invite.status === 'accepted'
              ? 'success'
              : invite.status === 'declined' || invite.status === 'expired'
              ? 'info'
              : 'info';
          onToastRef.current?.(message, tone);
        }
        if (room && invite.status === 'accepted') {
          autoOpenedInviteIdsRef.current.add(invite.id);
          onMatchedRef.current?.(room);
        }
      },
      onConnectionChange: (status) => {
        setConnected(status === 'connected');
      },
    });

    socketRef.current = sock;
    sock.connect();

    return () => {
      sock.close();
      if (socketRef.current === sock) {
        socketRef.current = null;
      }
    };
  }, [cloudUserId]);

  const applyPolledSentInvites = useCallback(
    async (nextSent: OnlineDirectInvite[], token: string) => {
      setSentInvites(nextSent);
      const prevStatuses = sentStatusByIdRef.current;

      if (!hasSeededInvitesRef.current) {
        hasSeededInvitesRef.current = true;
        for (const inv of nextSent) {
          prevStatuses.set(inv.id, inv.status);
          if (inv.status === 'accepted') {
            autoOpenedInviteIdsRef.current.add(inv.id);
          }
        }
        return;
      }

      for (const inv of nextSent) {
        const prevStatus = prevStatuses.get(inv.id);
        prevStatuses.set(inv.id, inv.status);
        if (
          inv.status === 'accepted' &&
          inv.roomCode &&
          !autoOpenedInviteIdsRef.current.has(inv.id) &&
          (prevStatus === 'pending' ||
            (inv.respondedAt && Date.now() - Date.parse(inv.respondedAt) < 120_000))
        ) {
          autoOpenedInviteIdsRef.current.add(inv.id);
          const roomRes = await apiGetOnlineRoom(token, inv.roomCode);
          if (roomRes.ok && roomRes.data?.room) {
            onToastRef.current?.(
              `${inv.toManagerName} aceitou seu desafio! Entrando na sala #${inv.roomCode}.`,
              'success'
            );
            onMatchedRef.current?.(roomRes.data.room);
          }
        }
      }
    },
    []
  );

  const refreshOpenRoomsAndInvites = useCallback(async () => {
    if (!cloudUserId) return;
    const token = await getAccessTokenRef.current();
    if (!token) return;
    const [roomsRes, invitesRes] = await Promise.all([
      apiGetOpenRooms(token),
      apiGetDirectInvites(token),
    ]);
    if (roomsRes.ok && roomsRes.data) {
      setOpenRooms(roomsRes.data.rooms);
      setOnlineCount(roomsRes.data.onlineCount);
    }
    if (invitesRes.ok && invitesRes.data) {
      setReceivedInvites(invitesRes.data.received);
      await applyPolledSentInvites(invitesRes.data.sent, token);
    }
  }, [cloudUserId, applyPolledSentInvites]);

  // Atualiza presença quando o técnico muda de clube, escalação ou carreira ativa
  useEffect(() => {
    if (!cloudUserId) return;
    if (connected) {
      socketRef.current?.updatePresence(presencePayload);
      return;
    }
    // Sem WebSocket (ex.: deploy serverless), sincroniza presença via HTTP
    let cancelled = false;
    void (async () => {
      const token = await getAccessTokenRef.current();
      if (!token || cancelled) return;
      lastHttpHeartbeatAtRef.current = Date.now();
      await apiSendPresenceHeartbeat(token, presencePayload);
    })();
    return () => {
      cancelled = true;
    };
  }, [
    cloudUserId,
    connected,
    presencePayload.managerName,
    presencePayload.club?.id,
    presencePayload.club?.nome,
    presencePayload.overallXI,
  ]);

  // Fallback HTTP automático quando o WebSocket não está conectado (serverless/multi-instância)
  useEffect(() => {
    if (!cloudUserId || connected) return;
    let cancelled = false;

    const pollOnce = async () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const token = await getAccessTokenRef.current();
      if (!token || cancelled) return;

      const now = Date.now();
      if (now - lastHttpHeartbeatAtRef.current >= 12_000) {
        lastHttpHeartbeatAtRef.current = now;
        await apiSendPresenceHeartbeat(token, presencePayloadRef.current);
      }
      if (cancelled) return;
      await refreshOpenRoomsAndInvites();
    };

    void pollOnce();
    const timer = setInterval(() => {
      void pollOnce();
    }, 4000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [cloudUserId, connected, refreshOpenRoomsAndInvites]);

  const joinQueue = useCallback(
    async (
      speedPreset: OnlineSpeedPreset,
      teamSnapshot?: OnlineTeamSnapshot | null
    ): Promise<{ ok: boolean; error?: string; matchedRoom?: OnlineRoomView | null }> => {
      const token = await getAccessToken();
      if (!token) return { ok: false, error: 'Faça login para entrar na fila online.' };
      const snap =
        teamSnapshot ??
        (careerRef.current ? buildTeamSnapshotFromCareer(careerRef.current) : null);
      if (!snap) {
        return {
          ok: false,
          error: 'Abra uma carreira com pelo menos 11 jogadores para entrar na fila.',
        };
      }
      setQueueTimeoutMessage(null);
      const res = await apiJoinMatchmakingQueue(token, speedPreset, snap);
      if (!res.ok || !res.data) {
        return { ok: false, error: res.error ?? 'Não foi possível entrar na fila.' };
      }
      setQueue(res.data.queue);
      if (res.data.matchedRoom) {
        onMatchedRef.current?.(res.data.matchedRoom);
      }
      return { ok: true, matchedRoom: res.data.matchedRoom };
    },
    [getAccessToken]
  );

  const leaveQueue = useCallback(async () => {
    const token = await getAccessToken();
    setQueueTimeoutMessage(null);
    setQueue(EMPTY_QUEUE);
    if (!token) return;
    await apiLeaveMatchmakingQueue(token);
  }, [getAccessToken]);

  const acceptInvite = useCallback(
    async (
      inviteId: string,
      teamSnapshot?: OnlineTeamSnapshot | null
    ): Promise<{ ok: boolean; room?: OnlineRoomView; error?: string }> => {
      const token = await getAccessToken();
      if (!token) return { ok: false, error: 'Faça login para aceitar o desafio.' };
      setInviteActionBusyId(inviteId);
      try {
        const snap =
          teamSnapshot ??
          (careerRef.current ? buildTeamSnapshotFromCareer(careerRef.current) : null);
        const res = await apiAcceptDirectInvite(token, inviteId, snap);
        if (!res.ok || !res.data) {
          if (res.status === 404 || res.status === 409) {
            setReceivedInvites((prev) => prev.filter((item) => item.id !== inviteId));
            void refreshOpenRoomsAndInvites();
          }
          onToastRef.current?.(res.error ?? 'Não foi possível aceitar o convite.', 'warning');
          return { ok: false, error: res.error };
        }
        autoOpenedInviteIdsRef.current.add(inviteId);
        setReceivedInvites((prev) => upsertInvite(prev, res.data!.invite));
        onMatchedRef.current?.(res.data.room);
        return { ok: true, room: res.data.room };
      } finally {
        setInviteActionBusyId(null);
      }
    },
    [getAccessToken, refreshOpenRoomsAndInvites]
  );

  const declineInvite = useCallback(
    async (inviteId: string): Promise<{ ok: boolean; error?: string }> => {
      const token = await getAccessToken();
      if (!token) return { ok: false, error: 'Sessão expirada.' };
      setInviteActionBusyId(inviteId);
      try {
        const res = await apiDeclineDirectInvite(token, inviteId);
        if (!res.ok || !res.data) {
          if (res.status === 404 || res.status === 409) {
            setReceivedInvites((prev) => prev.filter((item) => item.id !== inviteId));
            void refreshOpenRoomsAndInvites();
          }
          onToastRef.current?.(res.error ?? 'Não foi possível recusar o convite.', 'warning');
          return { ok: false, error: res.error };
        }
        setReceivedInvites((prev) => upsertInvite(prev, res.data!.invite));
        return { ok: true };
      } finally {
        setInviteActionBusyId(null);
      }
    },
    [getAccessToken, refreshOpenRoomsAndInvites]
  );

  const cancelInvite = useCallback(
    async (inviteId: string): Promise<{ ok: boolean; error?: string }> => {
      const token = await getAccessToken();
      if (!token) return { ok: false, error: 'Sessão expirada.' };
      setInviteActionBusyId(inviteId);
      try {
        const res = await apiCancelDirectInvite(token, inviteId);
        if (!res.ok || !res.data) {
          if (res.status === 404 || res.status === 409) {
            setSentInvites((prev) => prev.filter((item) => item.id !== inviteId));
            void refreshOpenRoomsAndInvites();
          }
          onToastRef.current?.(res.error ?? 'Não foi possível cancelar o convite.', 'warning');
          return { ok: false, error: res.error };
        }
        setSentInvites((prev) => upsertInvite(prev, res.data!.invite));
        return { ok: true };
      } finally {
        setInviteActionBusyId(null);
      }
    },
    [getAccessToken, refreshOpenRoomsAndInvites]
  );

  const pendingReceivedInvites = useMemo(
    () => receivedInvites.filter((inv) => inv.status === 'pending'),
    [receivedInvites]
  );

  const incomingBannerInvite = useMemo(
    () => pendingReceivedInvites.find((inv) => !dismissedBannerIds.has(inv.id)) ?? null,
    [pendingReceivedInvites, dismissedBannerIds]
  );

  const dismissIncomingBanner = useCallback(() => {
    if (!incomingBannerInvite) return;
    setDismissedBannerIds((prev) => {
      const next = new Set(prev);
      next.add(incomingBannerInvite.id);
      return next;
    });
  }, [incomingBannerInvite]);

  const clearQueueTimeoutMessage = useCallback(() => {
    setQueueTimeoutMessage(null);
  }, []);

  return {
    connected,
    onlineCount,
    openRooms,
    receivedInvites,
    sentInvites,
    pendingReceivedInvites,
    pendingReceivedCount: pendingReceivedInvites.length,
    queue,
    queueTimeoutMessage,
    incomingBannerInvite,
    inviteActionBusyId,
    dismissIncomingBanner,
    clearQueueTimeoutMessage,
    refreshOpenRoomsAndInvites,
    joinQueue,
    leaveQueue,
    acceptInvite,
    declineInvite,
    cancelInvite,
  };
}
