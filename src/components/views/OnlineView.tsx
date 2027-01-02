import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Bot,
  Check,
  Clock,
  Copy,
  Download,
  Globe,
  History,
  Inbox,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Swords,
  UserCheck,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  CareerSave,
  Club,
  FormationId,
  Mentality,
  PassingStyle,
  PressingStyle,
} from '../../types';
import {
  ONLINE_SPEED_CONFIG,
  OnlineActiveRoomSummary,
  OnlineClubSnapshot,
  OnlineDirectInvite,
  OnlineInvitePrivacy,
  OnlineMatchHistoryEntry,
  OnlinePrivacySettings,
  OnlineProfileStats,
  OnlineReactionBroadcast,
  OnlineReactionId,
  OnlineRoomView,
  OnlineRoomVisibility,
  OnlineSpeedPreset,
  OnlineTeamSnapshot,
  OnlineUserDirectoryEntry,
  OnlineUserPresenceStatus,
} from '../../types/online';
import { CloudCareerSummary, CloudUser } from '../../services/cloudSync';
import {
  OnlineRoomSocket,
  apiAddFriend,
  apiBlockUser,
  apiCancelOrLeaveRoom,
  apiCreateOnlineChallenge,
  apiGetOnlineOverview,
  apiGetOnlineRoom,
  apiGetPrivacySettings,
  apiJoinOnlineChallenge,
  apiMarkHalftimeReady,
  apiRemoveFriend,
  apiRequestRematch,
  apiSearchOnlineUsers,
  apiSelectOnlineTeam,
  apiSendDirectInvite,
  apiSendOnlineReaction,
  apiSendOnlineSub,
  apiSendOnlineTactics,
  apiSetOnlineReady,
  apiUnblockUser,
  apiUpdatePrivacySettings,
  buildTeamSnapshotFromCareer,
  computeSnapshotOverallXI,
} from '../../services/onlineClient';
import { OnlinePresenceState } from '../../hooks/useOnlinePresence';
import { ClubBadge } from '../ClubBadge';
import { OnlineLobbyPanel } from './online/OnlineLobbyPanel';
import { OnlineLiveMatchPanel } from './online/OnlineLiveMatchPanel';
import { OnlineMatchResultPanel } from './online/OnlineMatchResultPanel';
import { OnlineAiFriendlyPanel } from './online/OnlineAiFriendlyPanel';

interface OnlineViewProps {
  career: CareerSave;
  cloudUser: CloudUser | null;
  cloudCareers: CloudCareerSummary[];
  getAccessToken: () => Promise<string | null>;
  loadCareerFromCloud: (careerId: string) => Promise<CareerSave | null>;
  initialChallengeCode: string | null;
  onClearInitialChallengeCode: () => void;
  externalRoom: OnlineRoomView | null;
  onConsumeExternalRoom: () => void;
  presence: OnlinePresenceState;
  onOpenAuth: () => void;
  onShowToast: (
    message: string,
    tone?: 'success' | 'info' | 'warning' | 'error'
  ) => void;
}

const SPEED_OPTIONS: OnlineSpeedPreset[] = ['rapido', 'normal', 'classico'];

const PRIVACY_OPTIONS: { value: OnlineInvitePrivacy; label: string; hint: string }[] = [
  { value: 'everyone', label: 'Qualquer um', hint: 'Qualquer técnico pode desafiar você' },
  { value: 'friends', label: 'Só amigos', hint: 'Apenas técnicos marcados como amigos' },
  { value: 'nobody', label: 'Ninguém', hint: 'Bloqueia convites diretos por enquanto' },
];

function syncChallengeUrlParam(code: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (code) {
      url.searchParams.set('challenge', code);
    } else {
      url.searchParams.delete('challenge');
    }
    window.history.replaceState({}, '', url.toString());
  } catch {
    // ignore history errors in sandboxed iframes
  }
}

function clubSnapshotToBadgeClub(snap: OnlineClubSnapshot | null): Club | null {
  if (!snap) return null;
  return {
    id: snap.id,
    nome: snap.nome,
    nomeCompleto: snap.nomeCompleto ?? snap.nome,
    sigla: snap.sigla,
    cidade: '',
    estado: '',
    divisao: snap.divisao,
    estadio: snap.estadio,
    capacidade: snap.capacidadeEstadio,
    reputacao: snap.reputacao,
    orcamentoInicial: 0,
    orcamentoAtual: 0,
    expectativaDiretoria: '',
    corPrimaria: snap.corPrimaria,
    corSecundaria: snap.corSecundaria,
    corTerciaria: snap.corTerciaria,
    padraoEscudo: snap.padraoEscudo,
    padraoCamisa: snap.padraoCamisa,
    logoUrl: snap.logoUrl,
    tatica: {
      formacao: '4-3-3',
      mentalidade: 'Equilibrado',
      estiloPasse: 'Misto',
      marcacao: 'Normal',
      titularesIds: [],
      reservasIds: [],
    },
  };
}

function formatPresenceLabel(status: OnlineUserPresenceStatus): {
  label: string;
  dot: string;
  text: string;
} {
  if (status === 'online') {
    return { label: 'Online agora', dot: 'bg-emerald-400', text: 'text-emerald-300' };
  }
  if (status === 'in_room') {
    return { label: 'Em sala', dot: 'bg-amber-400', text: 'text-amber-300' };
  }
  if (status === 'in_match') {
    return { label: 'Em jogo', dot: 'bg-sky-400', text: 'text-sky-300' };
  }
  return { label: 'Offline', dot: 'bg-slate-600', text: 'text-slate-400' };
}

function formatWaitDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function formatElapsedShort(isoDate: string, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(isoDate).getTime()) / 1000));
  if (diffSec < 60) return 'agora';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `há ${min}m`;
  const h = Math.floor(min / 60);
  return `há ${h}h`;
}

function formatInviteStatus(status: OnlineDirectInvite['status']): { label: string; cls: string } {
  switch (status) {
    case 'pending':
      return { label: 'Pendente', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' };
    case 'accepted':
      return { label: 'Aceito', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' };
    case 'declined':
      return { label: 'Indisponível', cls: 'bg-slate-800 text-slate-400 border-slate-700' };
    case 'expired':
      return { label: 'Expirado', cls: 'bg-slate-800 text-slate-500 border-slate-700' };
    case 'cancelled':
      return { label: 'Cancelado', cls: 'bg-slate-800 text-slate-500 border-slate-700' };
  }
}

export function OnlineView({
  career,
  cloudUser,
  cloudCareers,
  getAccessToken,
  loadCareerFromCloud,
  initialChallengeCode,
  onClearInitialChallengeCode,
  externalRoom,
  onConsumeExternalRoom,
  presence,
  onOpenAuth,
  onShowToast,
}: OnlineViewProps) {
  const [profile, setProfile] = useState<OnlineProfileStats | null>(null);
  const [history, setHistory] = useState<OnlineMatchHistoryEntry[]>([]);
  const [activeRooms, setActiveRooms] = useState<OnlineActiveRoomSummary[]>([]);
  const [loadingOverview, setLoadingOverview] = useState(false);

  const [speedPreset, setSpeedPreset] = useState<OnlineSpeedPreset>('normal');
  const [roomVisibility, setRoomVisibility] = useState<OnlineRoomVisibility>('public');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [aiFriendlyMode, setAiFriendlyMode] = useState(false);
  const [schemaMissingError, setSchemaMissingError] = useState<string | null>(null);
  const [copyingSchema, setCopyingSchema] = useState(false);

  // Painéis auxiliares (Caixa de Convites e Privacidade)
  const [activeDrawer, setActiveDrawer] = useState<'none' | 'invites' | 'privacy'>('none');
  const [inviteTab, setInviteTab] = useState<'received' | 'sent'>('received');
  const [privacySettings, setPrivacySettings] = useState<OnlinePrivacySettings | null>(null);
  const [privacyBusy, setPrivacyBusy] = useState(false);

  // Busca de técnicos
  const [searchQuery, setSearchQuery] = useState('');
  const [directoryUsers, setDirectoryUsers] = useState<OnlineUserDirectoryEntry[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [sendingInviteToId, setSendingInviteToId] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Relógio local para contagem de espera da fila e tempo das salas abertas
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Sala ativa
  const [room, setRoom] = useState<OnlineRoomView | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [connectionStatus, setConnectionStatus] = useState<
    'connecting' | 'connected' | 'reconnecting' | 'disconnected'
  >('disconnected');
  const [pollReconnecting, setPollReconnecting] = useState(false);
  const [pollHealthy, setPollHealthy] = useState(false);
  const notFoundStreakRef = useRef(0);
  const [lastReaction, setLastReaction] = useState<OnlineReactionBroadcast | null>(null);
  const reactionClearRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const getAccessTokenRef = useRef(getAccessToken);
  getAccessTokenRef.current = getAccessToken;
  const onShowToastRef = useRef(onShowToast);
  onShowToastRef.current = onShowToast;

  // Carreira selecionada exclusivamente para o amistoso (nunca altera a carreira principal)
  const [selectedCareerId, setSelectedCareerId] = useState<string>(career.id);
  const [loadingCareer, setLoadingCareer] = useState(false);
  const careerCacheRef = useRef<Map<string, CareerSave>>(new Map());
  const [draftSnapshot, setDraftSnapshot] = useState<OnlineTeamSnapshot | null>(() =>
    buildTeamSnapshotFromCareer(career)
  );

  const socketRef = useRef<OnlineRoomSocket | null>(null);
  const autoJoinedCodeRef = useRef<string | null>(null);

  // Absorve sala entregue via matchmaking ou aceitação de convite global
  useEffect(() => {
    if (!externalRoom) return;
    setAiFriendlyMode(false);
    setRoom(externalRoom);
    setServerOffsetMs(externalRoom.serverTimeMs - Date.now());
    onConsumeExternalRoom();
  }, [externalRoom, onConsumeExternalRoom]);

  // Mantém a carreira ativa em cache (somente leitura)
  useEffect(() => {
    careerCacheRef.current.set(career.id, career);
    if (selectedCareerId === career.id && !room) {
      setDraftSnapshot(buildTeamSnapshotFromCareer(career));
    }
  }, [career, selectedCareerId, room]);

  // Lista unificada de carreiras disponíveis
  const availableCareers = useMemo<CloudCareerSummary[]>(() => {
    const activeClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
    const activeEntry: CloudCareerSummary = {
      careerId: career.id,
      clubId: career.clubIdUsuario,
      clubName: activeClub?.nome ?? 'Meu Clube',
      managerName: career.nomeTecnico || 'Treinador',
      division: activeClub?.divisao ?? 'A',
      seasonYear: career.temporada.ano,
      currentDate: career.temporada.dataAtual,
      budgetBRL: activeClub?.orcamentoAtual ?? 0,
      schemaVersion: career.schemaVersion,
      updatedAt: career.atualizadoEm,
    };
    const seen = new Set<string>([activeEntry.careerId]);
    const list: CloudCareerSummary[] = [activeEntry];
    for (const c of cloudCareers) {
      if (!seen.has(c.careerId)) {
        seen.add(c.careerId);
        list.push(c);
      }
    }
    return list;
  }, [career, cloudCareers]);

  const activeClub = useMemo(
    () => career.clubes.find((c) => c.id === career.clubIdUsuario) ?? career.clubes[0],
    [career]
  );

  const myOverallXI = useMemo(
    () => computeSnapshotOverallXI(draftSnapshot),
    [draftSnapshot]
  );

  const loadOverview = useCallback(async () => {
    if (!cloudUser) return;
    setLoadingOverview(true);
    try {
      const token = await getAccessToken();
      if (!token) return;
      const [overviewRes, privacyRes] = await Promise.all([
        apiGetOnlineOverview(token),
        apiGetPrivacySettings(token),
      ]);
      if (overviewRes.ok && overviewRes.data) {
        setProfile(overviewRes.data.profile);
        setHistory(overviewRes.data.history);
        setActiveRooms(overviewRes.data.activeRooms);
      }
      if (privacyRes.ok && privacyRes.data) {
        setPrivacySettings(privacyRes.data.settings);
      }
    } finally {
      setLoadingOverview(false);
    }
  }, [cloudUser, getAccessToken]);

  const loadDirectory = useCallback(
    async (q: string) => {
      if (!cloudUser) return;
      setSearchingUsers(true);
      try {
        const token = await getAccessToken();
        if (!token) return;
        const res = await apiSearchOnlineUsers(token, q);
        if (res.ok && res.data) {
          setDirectoryUsers(res.data.users);
        }
      } finally {
        setSearchingUsers(false);
      }
    },
    [cloudUser, getAccessToken]
  );

  const cloudUserId = cloudUser?.id ?? null;
  const hadCloudUserRef = useRef(false);

  useEffect(() => {
    if (cloudUserId) {
      hadCloudUserRef.current = true;
      void loadOverview();
      void presence.refreshOpenRoomsAndInvites();
    } else if (hadCloudUserRef.current) {
      hadCloudUserRef.current = false;
      setRoom(null);
      setProfile(null);
      setHistory([]);
      setActiveRooms([]);
      setDirectoryUsers([]);
      setPrivacySettings(null);
    }
  }, [cloudUserId, loadOverview, presence.refreshOpenRoomsAndInvites]);

  // Busca com debounce para "Desafiar usuário"
  useEffect(() => {
    if (!cloudUserId || room) return;
    const t = setTimeout(() => {
      void loadDirectory(searchQuery);
    }, 220);
    return () => clearTimeout(t);
  }, [cloudUserId, room, searchQuery, loadDirectory, presence.onlineCount]);

  // Recarrega perfil e histórico automaticamente quando a partida terminar
  const prevRoomStatusRef = useRef<string | null>(null);
  useEffect(() => {
    const status = room?.status ?? null;
    if (
      status &&
      (status === 'finished' || status === 'abandoned') &&
      prevRoomStatusRef.current !== status
    ) {
      void loadOverview();
    }
    prevRoomStatusRef.current = status;
  }, [room?.status, loadOverview]);

  // Gerencia conexão WebSocket da sala ativa e sincroniza ?challenge=CODE na URL
  const activeRoomCode = room?.code ?? null;
  useEffect(() => {
    syncChallengeUrlParam(activeRoomCode);
    notFoundStreakRef.current = 0;
    setPollReconnecting(false);
    setPollHealthy(false);

    if (socketRef.current) {
      socketRef.current.close();
      socketRef.current = null;
    }

    if (!activeRoomCode || !cloudUserId) {
      setConnectionStatus((prev) => (prev === 'disconnected' ? prev : 'disconnected'));
      return;
    }

    const sock = new OnlineRoomSocket(activeRoomCode, {
      getAccessToken: () => getAccessTokenRef.current(),
      onRoomState: (nextRoom, offsetMs) => {
        setRoom(nextRoom);
        setServerOffsetMs(offsetMs);
      },
      onReaction: (reaction) => {
        setLastReaction(reaction);
        if (reactionClearRef.current) clearTimeout(reactionClearRef.current);
        reactionClearRef.current = setTimeout(() => setLastReaction(null), 3200);
      },
      onNotice: (message, tone) => {
        onShowToastRef.current(message, tone);
      },
      onRejected: (_action, error) => {
        onShowToastRef.current(error, 'warning');
      },
      onConnectionChange: (status) => {
        setConnectionStatus(status);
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
  }, [activeRoomCode, cloudUserId]);

  // Fallback HTTP para sincronizar a sala e a partida ao vivo quando o WebSocket não conectar (ex.: Vercel Serverless)
  const activeRoomStatus = room?.status ?? null;
  useEffect(() => {
    if (!activeRoomCode || !cloudUserId || connectionStatus === 'connected') return;
    if (
      activeRoomStatus !== 'waiting' &&
      activeRoomStatus !== 'ready_check' &&
      activeRoomStatus !== 'live' &&
      activeRoomStatus !== 'halftime'
    ) {
      return;
    }

    let cancelled = false;
    let inFlight = false;
    const intervalMs =
      activeRoomStatus === 'live' || activeRoomStatus === 'halftime' ? 1600 : 2500;

    const pollRoom = async () => {
      if (cancelled || inFlight) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      inFlight = true;
      try {
        const token = await getAccessToken();
        if (!token || cancelled) return;
        const res = await apiGetOnlineRoom(token, activeRoomCode);
        if (cancelled) return;
        if (res.ok && res.data?.room && res.data.room.code === activeRoomCode) {
          notFoundStreakRef.current = 0;
          setPollReconnecting(false);
          setPollHealthy(true);
          setRoom(res.data.room);
          setServerOffsetMs(res.data.room.serverTimeMs - Date.now());
          return;
        }

        const errCode = res.errorCode;
        if (errCode === 'ROOM_EXPIRED' || errCode === 'ROOM_CANCELLED') {
          notFoundStreakRef.current = 0;
          setPollReconnecting(false);
          setPollHealthy(false);
          const nextStatus = errCode === 'ROOM_EXPIRED' ? 'expired' : 'cancelled';
          setRoom((prev) =>
            prev && prev.code === activeRoomCode ? { ...prev, status: nextStatus } : prev
          );
          onShowToastRef.current(
            res.error ??
              (nextStatus === 'expired'
                ? 'Esta sala expirou após o prazo de 30 minutos.'
                : 'Esta sala foi cancelada pelo mandante.'),
            'warning'
          );
          void loadOverview();
          void presence.refreshOpenRoomsAndInvites();
          return;
        }

        const status = res.status ?? 0;
        if (
          errCode === 'CONNECTION_ERROR' ||
          errCode === 'DB_ERROR' ||
          status >= 500 ||
          status === 0 ||
          status === 429 ||
          status === 401 ||
          status === 403
        ) {
          notFoundStreakRef.current = 0;
          setPollHealthy(false);
          setPollReconnecting(true);
          return;
        }

        if (errCode === 'ROOM_NOT_FOUND' || status === 404) {
          notFoundStreakRef.current += 1;
          setPollHealthy(false);
          setPollReconnecting(true);
          if (notFoundStreakRef.current >= 2) {
            notFoundStreakRef.current = 0;
            setPollReconnecting(false);
            onShowToastRef.current(res.error ?? 'Sala não encontrada (código inexistente).', 'warning');
            setRoom(null);
            void loadOverview();
            void presence.refreshOpenRoomsAndInvites();
          }
          return;
        }

        setPollHealthy(false);
        setPollReconnecting(true);
      } finally {
        inFlight = false;
      }
    };

    const kickTimer = setTimeout(() => {
      void pollRoom();
    }, 1000);
    const timer = setInterval(() => {
      void pollRoom();
    }, intervalMs);

    return () => {
      cancelled = true;
      clearTimeout(kickTimer);
      clearInterval(timer);
    };
  }, [
    activeRoomCode,
    activeRoomStatus,
    cloudUserId,
    connectionStatus,
    getAccessToken,
    loadOverview,
    onShowToast,
    presence.refreshOpenRoomsAndInvites,
  ]);

  const enterRoomByCode = useCallback(
    async (rawCode: string) => {
      const code = rawCode.trim().toUpperCase();
      if (!code || code.length < 4) {
        onShowToast('Informe um código de sala válido.', 'warning');
        return;
      }
      const token = await getAccessToken();
      if (!token) {
        onShowToast('Faça login para entrar na sala online.', 'warning');
        return;
      }

      setActionBusy(true);
      try {
        const existing = await apiGetOnlineRoom(token, code);
        if (existing.ok && existing.data?.room) {
          setRoom(existing.data.room);
          setServerOffsetMs(existing.data.room.serverTimeMs - Date.now());
          setJoinCodeInput('');
          return;
        }

        const existingErrCode = existing.errorCode;
        if (
          !existing.ok &&
          existingErrCode &&
          existingErrCode !== 'FORBIDDEN'
        ) {
          onShowToast(
            existing.error ?? 'Não foi possível abrir esta sala agora.',
            existingErrCode === 'DB_ERROR' || existingErrCode === 'CONNECTION_ERROR'
              ? 'warning'
              : 'error'
          );
          if (existing.error?.includes('supabase/schema.sql')) {
            setSchemaMissingError(existing.error);
          }
          return;
        }

        if (!existing.ok && existing.status !== 403) {
          onShowToast(existing.error ?? 'Não foi possível abrir esta sala agora.', 'error');
          if (existing.error?.includes('supabase/schema.sql')) {
            setSchemaMissingError(existing.error);
          }
          return;
        }

        const snap = draftSnapshot ?? buildTeamSnapshotFromCareer(career);
        const joined = await apiJoinOnlineChallenge(token, code, snap);
        if (joined.ok && joined.data?.room) {
          setSchemaMissingError(null);
          setRoom(joined.data.room);
          setServerOffsetMs(joined.data.room.serverTimeMs - Date.now());
          setJoinCodeInput('');
          onShowToast(`Você entrou na sala ${joined.data.room.code}!`, 'success');
        } else {
          if (joined.error?.includes('supabase/schema.sql')) {
            setSchemaMissingError(joined.error);
          }
          onShowToast(joined.error ?? 'Não foi possível entrar na sala.', 'error');
        }
      } finally {
        setActionBusy(false);
      }
    },
    [career, draftSnapshot, getAccessToken, onShowToast]
  );

  // Auto-entrada ao abrir link compartilhado (?challenge=CODE)
  useEffect(() => {
    if (!cloudUser || !initialChallengeCode) return;
    const normalized = initialChallengeCode.trim().toUpperCase();
    if (!normalized || autoJoinedCodeRef.current === normalized) return;
    autoJoinedCodeRef.current = normalized;
    onClearInitialChallengeCode();
    void enterRoomByCode(normalized);
  }, [cloudUser, initialChallengeCode, onClearInitialChallengeCode, enterRoomByCode]);

  const handlePlayNow = async () => {
    setActionBusy(true);
    try {
      const snap = draftSnapshot ?? buildTeamSnapshotFromCareer(career);
      const res = await presence.joinQueue(speedPreset, snap);
      if (!res.ok) {
        onShowToast(res.error ?? 'Não foi possível entrar na fila.', 'warning');
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleCreateRoom = async (visibilityOverride?: OnlineRoomVisibility) => {
    const token = await getAccessToken();
    if (!token) {
      onShowToast('Faça login para criar uma sala.', 'warning');
      return;
    }
    const vis = visibilityOverride ?? roomVisibility;
    setActionBusy(true);
    try {
      if (presence.queue.inQueue) {
        await presence.leaveQueue();
      }
      const snap = draftSnapshot ?? buildTeamSnapshotFromCareer(career);
      const res = await apiCreateOnlineChallenge(token, speedPreset, snap, vis);
      if (res.ok && res.data?.room) {
        setSchemaMissingError(null);
        setRoom(res.data.room);
        setServerOffsetMs(res.data.room.serverTimeMs - Date.now());
        onShowToast(
          vis === 'public'
            ? `Sala pública ${res.data.room.code} aberta! Já aparece para outros técnicos.`
            : `Sala privada ${res.data.room.code} criada!`,
          'success'
        );
      } else {
        if (res.error?.includes('supabase/schema.sql')) {
          setSchemaMissingError(res.error);
        }
        onShowToast(res.error ?? 'Não foi possível criar a sala.', 'error');
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleCopySchemaSql = async () => {
    setCopyingSchema(true);
    try {
      const resp = await fetch('/api/supabase/schema.sql');
      if (!resp.ok) {
        throw new Error('Não foi possível carregar o schema.sql.');
      }
      const sql = await resp.text();
      await navigator.clipboard.writeText(sql);
      onShowToast(
        'SQL copiado! Cole no SQL Editor do Supabase e clique em Run.',
        'success'
      );
    } catch {
      onShowToast('Use o botão "Baixar schema.sql" para abrir o script.', 'warning');
    } finally {
      setCopyingSchema(false);
    }
  };

  const handleSendInvite = async (target: OnlineUserDirectoryEntry) => {
    const token = await getAccessToken();
    if (!token) return;
    setSendingInviteToId(target.userId);
    try {
      const snap = draftSnapshot ?? buildTeamSnapshotFromCareer(career);
      const res = await apiSendDirectInvite(token, target.userId, speedPreset, snap);
      if (res.ok && res.data) {
        onShowToast(
          target.presenceStatus === 'offline'
            ? `Convite enviado para ${target.managerName} (ficará na caixa por 24h).`
            : `Convite enviado para ${target.managerName}!`,
          'success'
        );
        void presence.refreshOpenRoomsAndInvites();
      } else {
        if (res.error?.includes('supabase/schema.sql')) {
          setSchemaMissingError(res.error);
        }
        onShowToast(res.error ?? 'Não foi possível enviar o convite.', 'warning');
      }
    } finally {
      setSendingInviteToId(null);
    }
  };

  const handleToggleFriend = async (target: OnlineUserDirectoryEntry) => {
    const token = await getAccessToken();
    if (!token) return;
    const res = target.isFriend
      ? await apiRemoveFriend(token, target.userId)
      : await apiAddFriend(token, target.userId);
    if (res.ok && res.data) {
      setPrivacySettings(res.data.settings);
      setDirectoryUsers((prev) =>
        prev.map((u) => (u.userId === target.userId ? { ...u, isFriend: !target.isFriend } : u))
      );
      onShowToast(
        target.isFriend
          ? `${target.managerName} removido dos amigos.`
          : `${target.managerName} adicionado aos amigos!`,
        'info'
      );
    }
  };

  const handleBlockUser = async (target: OnlineUserDirectoryEntry) => {
    const token = await getAccessToken();
    if (!token) return;
    const res = await apiBlockUser(token, target.userId);
    if (res.ok && res.data) {
      setPrivacySettings(res.data.settings);
      setDirectoryUsers((prev) => prev.filter((u) => u.userId !== target.userId));
      void presence.refreshOpenRoomsAndInvites();
      onShowToast(`${target.managerName} bloqueado.`, 'info');
    }
  };

  const handleUnblockUser = async (userId: string) => {
    const token = await getAccessToken();
    if (!token) return;
    setPrivacyBusy(true);
    try {
      const res = await apiUnblockUser(token, userId);
      if (res.ok && res.data) {
        setPrivacySettings(res.data.settings);
        void loadDirectory(searchQuery);
        void presence.refreshOpenRoomsAndInvites();
        onShowToast('Usuário desbloqueado.', 'info');
      }
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handleChangePrivacy = async (value: OnlineInvitePrivacy) => {
    const token = await getAccessToken();
    if (!token) return;
    setPrivacyBusy(true);
    try {
      const res = await apiUpdatePrivacySettings(token, value);
      if (res.ok && res.data) {
        setPrivacySettings(res.data.settings);
        onShowToast('Privacidade de convites atualizada.', 'success');
      } else {
        onShowToast(res.error ?? 'Erro ao atualizar privacidade.', 'warning');
      }
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handleSelectCareer = async (careerId: string) => {
    setSelectedCareerId(careerId);
    setLoadingCareer(true);
    try {
      let targetCareer = careerCacheRef.current.get(careerId) ?? null;
      if (!targetCareer) {
        targetCareer = await loadCareerFromCloud(careerId);
        if (targetCareer) {
          careerCacheRef.current.set(careerId, targetCareer);
        }
      }
      if (!targetCareer) {
        onShowToast('Não foi possível carregar essa carreira da nuvem.', 'error');
        return;
      }
      const nextSnap = buildTeamSnapshotFromCareer(targetCareer);
      if (!nextSnap) {
        onShowToast('Essa carreira não tem 11 jogadores disponíveis.', 'warning');
        return;
      }
      setDraftSnapshot(nextSnap);

      if (room) {
        const token = await getAccessToken();
        if (token) {
          const res = await apiSelectOnlineTeam(token, room.code, nextSnap);
          if (res.ok && res.data?.room) {
            setRoom(res.data.room);
          } else if (res.error) {
            onShowToast(res.error, 'warning');
          }
        }
      }
    } finally {
      setLoadingCareer(false);
    }
  };

  const handleChangeDraftTactics = (
    patch: Partial<{
      formacao: FormationId;
      mentalidade: Mentality;
      estiloPasse: PassingStyle;
      marcacao: PressingStyle;
    }>
  ) => {
    const sourceCareer = careerCacheRef.current.get(selectedCareerId) ?? career;
    const currentTactics = draftSnapshot?.tatica;
    const merged = {
      formacao: patch.formacao ?? currentTactics?.formacao,
      mentalidade: patch.mentalidade ?? currentTactics?.mentalidade,
      estiloPasse: patch.estiloPasse ?? currentTactics?.estiloPasse,
      marcacao: patch.marcacao ?? currentTactics?.marcacao,
    };
    const nextSnap = buildTeamSnapshotFromCareer(sourceCareer, merged);
    if (!nextSnap) return;
    setDraftSnapshot(nextSnap);

    if (room && (room.status === 'waiting' || room.status === 'ready_check')) {
      void (async () => {
        const token = await getAccessToken();
        if (!token) return;
        const res = await apiSelectOnlineTeam(token, room.code, nextSnap);
        if (res.ok && res.data?.room) {
          setRoom(res.data.room);
        }
      })();
    }
  };

  const handleToggleReady = async (ready: boolean) => {
    if (!room) return;
    const token = await getAccessToken();
    if (!token) return;
    setActionBusy(true);
    try {
      const snapToFreeze = ready ? draftSnapshot ?? buildTeamSnapshotFromCareer(career) : undefined;
      const res = await apiSetOnlineReady(token, room.code, ready, snapToFreeze);
      if (res.ok && res.data?.room) {
        setRoom(res.data.room);
      } else {
        onShowToast(res.error ?? 'Erro ao confirmar prontidão.', 'warning');
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancelOrLeave = async () => {
    if (!room) return;
    const token = await getAccessToken();
    if (token && (room.status === 'waiting' || room.status === 'ready_check')) {
      await apiCancelOrLeaveRoom(token, room.code);
    }
    setRoom(null);
    void loadOverview();
    void presence.refreshOpenRoomsAndInvites();
  };

  const handleSendTactics = async (
    patch: Partial<{
      formacao: FormationId;
      mentalidade: Mentality;
      estiloPasse: PassingStyle;
      marcacao: PressingStyle;
    }>
  ) => {
    if (!room) return;
    const sentViaWs = socketRef.current?.sendIntent({ type: 'intent:tactics', patch });
    if (sentViaWs) return;

    const token = await getAccessToken();
    if (!token) return;
    const res = await apiSendOnlineTactics(token, room.code, patch);
    if (res.ok && res.data?.room) {
      setRoom(res.data.room);
    } else if (res.error) {
      onShowToast(res.error, 'warning');
    }
  };

  const handleSendSub = async (outPlayerId: string, inPlayerId: string) => {
    if (!room) return;
    const sentViaWs = socketRef.current?.sendIntent({
      type: 'intent:sub',
      outPlayerId,
      inPlayerId,
    });
    if (sentViaWs) return;

    const token = await getAccessToken();
    if (!token) return;
    const res = await apiSendOnlineSub(token, room.code, outPlayerId, inPlayerId);
    if (res.ok && res.data?.room) {
      setRoom(res.data.room);
    } else if (res.error) {
      onShowToast(res.error, 'warning');
    }
  };

  const handleHalftimeReady = async () => {
    if (!room) return;
    const sentViaWs = socketRef.current?.sendIntent({ type: 'intent:halftime_ready' });
    if (sentViaWs) return;

    const token = await getAccessToken();
    if (!token) return;
    const res = await apiMarkHalftimeReady(token, room.code);
    if (res.ok && res.data?.room) {
      setRoom(res.data.room);
    }
  };

  const handleSendReaction = async (reactionId: OnlineReactionId) => {
    if (!room) return;
    const sentViaWs = socketRef.current?.sendIntent({ type: 'intent:reaction', reactionId });
    if (sentViaWs) return;

    const token = await getAccessToken();
    if (!token) return;
    await apiSendOnlineReaction(token, room.code, reactionId);
  };

  const handleRequestRematch = async () => {
    if (!room) return;
    const token = await getAccessToken();
    if (!token) return;
    setActionBusy(true);
    try {
      const res = await apiRequestRematch(token, room.code);
      if (res.ok && res.data?.room) {
        setRoom(res.data.room);
        setServerOffsetMs(res.data.room.serverTimeMs - Date.now());
        onShowToast('Convite de revanche enviado! Você já está na nova sala.', 'success');
      } else {
        onShowToast(res.error ?? 'Não foi possível criar revanche.', 'warning');
      }
    } finally {
      setActionBusy(false);
    }
  };

  // Tela para usuário deslogado
  if (!cloudUser) {
    return (
      <div className="mx-auto max-w-xl space-y-4 pb-16 sm:pb-8">
        <div className="rounded-2xl border border-emerald-500/30 bg-gradient-to-b from-slate-900 to-slate-950 p-5 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
            <Globe className="h-6 w-6" />
          </div>
          <h2 className="mt-3 text-lg font-extrabold text-white">Amistoso Online Ao Vivo</h2>
          <p className="mt-1.5 text-sm text-slate-300">
            Encontre técnicos online, envie desafios dentro do jogo ou entre em salas abertas
            usando seu elenco sem alterar a carreira.
          </p>
          {initialChallengeCode && (
            <div className="mt-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
              Convite recebido para a sala{' '}
              <strong className="font-mono text-white">{initialChallengeCode}</strong>. Entre na sua
              conta para cair direto na sala.
            </div>
          )}
          <button
            type="button"
            onClick={onOpenAuth}
            className="mt-4 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 cursor-pointer"
          >
            <LogIn className="h-4 w-4" />
            Entrar ou Criar Conta
          </button>
        </div>
      </div>
    );
  }

  // Modo alternativo honesto: Amistoso contra a IA (isolado da carreira)
  if (aiFriendlyMode && !room) {
    return (
      <OnlineAiFriendlyPanel
        career={career}
        userSnapshot={draftSnapshot}
        onExit={() => setAiFriendlyMode(false)}
      />
    );
  }

  // Sala ativa -> Lobby, Partida Ao Vivo ou Resultado
  if (room) {
    if (room.status === 'finished' || room.status === 'abandoned') {
      return (
        <div className="mx-auto max-w-2xl pb-16 sm:pb-8">
          <OnlineMatchResultPanel
            room={room}
            actionBusy={actionBusy}
            onRequestRematch={handleRequestRematch}
            onReturnToHub={() => {
              setRoom(null);
              void loadOverview();
              void presence.refreshOpenRoomsAndInvites();
            }}
          />
        </div>
      );
    }

    if ((room.status === 'live' || room.status === 'halftime') && room.match) {
      return (
        <div className="mx-auto max-w-2xl pb-16 sm:pb-8">
          <OnlineLiveMatchPanel
            room={room}
            serverOffsetMs={serverOffsetMs}
            connectionStatus={
              pollReconnecting
                ? 'reconnecting'
                : connectionStatus === 'connected' || pollHealthy
                  ? 'connected'
                  : connectionStatus
            }
            lastReaction={lastReaction}
            onSendTactics={handleSendTactics}
            onSendSub={handleSendSub}
            onHalftimeReady={handleHalftimeReady}
            onSendReaction={handleSendReaction}
          />
        </div>
      );
    }

    if (room.status === 'expired' || room.status === 'cancelled') {
      return (
        <div className="mx-auto max-w-md space-y-4 rounded-2xl border border-slate-800 bg-slate-900/90 p-5 text-center">
          <p className="text-base font-bold text-white">
            {room.status === 'expired' ? 'Sala expirada' : 'Sala encerrada'}
          </p>
          <p className="text-xs text-slate-400">
            Esta sala foi encerrada antes do apito inicial. Nenhum dado da sua carreira foi alterado.
          </p>
          <button
            type="button"
            onClick={() => {
              setRoom(null);
              void loadOverview();
              void presence.refreshOpenRoomsAndInvites();
            }}
            className="w-full rounded-xl bg-emerald-500 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 cursor-pointer"
          >
            Voltar ao Modo Online
          </button>
        </div>
      );
    }

    return (
      <div className="mx-auto max-w-2xl">
        <OnlineLobbyPanel
          room={room}
          serverOffsetMs={serverOffsetMs}
          connectionStatus={
            pollReconnecting
              ? 'reconnecting'
              : connectionStatus === 'connected' || pollHealthy
                ? 'connected'
                : connectionStatus
          }
          selectedSnapshot={draftSnapshot}
          availableCareers={availableCareers}
          selectedCareerId={selectedCareerId}
          loadingCareer={loadingCareer}
          actionBusy={actionBusy}
          onSelectCareer={handleSelectCareer}
          onChangeDraftTactics={handleChangeDraftTactics}
          onToggleReady={handleToggleReady}
          onCancelOrLeave={handleCancelOrLeave}
        />
      </div>
    );
  }

  // HUB ONLINE: 3 caminhos internos na ordem solicitada + Convites/Privacidade + Plano B discreto
  const wins = profile?.wins ?? 0;
  const draws = profile?.draws ?? 0;
  const losses = profile?.losses ?? 0;
  const pendingSentTargetIds = new Set(
    presence.sentInvites.filter((inv) => inv.status === 'pending').map((inv) => inv.toUserId)
  );

  const liveQueueSeconds =
    presence.queue.inQueue && presence.queue.joinedAtMs
      ? Math.max(presence.queue.waitingSeconds, Math.floor((nowMs - presence.queue.joinedAtMs) / 1000))
      : presence.queue.waitingSeconds;

  const isQueueTimedOut = Boolean(presence.queue.timedOut || presence.queueTimeoutMessage);

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-16 sm:pb-10">
      {schemaMissingError && (
        <section className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-2.5">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle className="h-4 w-4 text-amber-300 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-amber-200">
                  Configuração pendente no Supabase
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-amber-100/85">
                  As tabelas do modo Online ainda não existem no seu banco Supabase. Abra o{' '}
                  <strong>SQL Editor</strong> no painel do Supabase, cole o script completo e
                  clique em <strong>Run</strong> (ele cria tabelas, regras e recarrega o cache).
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSchemaMissingError(null)}
              aria-label="Fechar aviso"
              className="rounded-lg p-1 text-amber-200/70 hover:bg-amber-500/15 hover:text-amber-100 cursor-pointer shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopySchemaSql}
              disabled={copyingSchema}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-amber-300 disabled:opacity-60 cursor-pointer"
            >
              {copyingSchema ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              Copiar SQL
            </button>
            <a
              href="/api/supabase/schema.sql"
              download="brazuka-manager-supabase-schema.sql"
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-slate-950/60 px-3 py-1.5 text-xs font-bold text-amber-100 transition hover:bg-slate-950"
            >
              <Download className="h-3.5 w-3.5" />
              Baixar schema.sql
            </a>
          </div>
        </section>
      )}

      {/* Cabeçalho Compacto do Técnico + Atalhos de Convites e Privacidade */}
      <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 to-slate-950 p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {activeClub && <ClubBadge club={activeClub} size="sm" />}
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-white leading-tight break-words">
                {profile?.managerName || career.nomeTecnico || 'Treinador'}
              </p>
              <p className="text-[11px] text-slate-400 leading-snug">
                {activeClub?.nome ?? 'Meu Clube'}
                {myOverallXI ? ` · OVR ${myOverallXI.toFixed(1)}` : ''} · {wins}V {draws}E {losses}D
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setActiveDrawer((d) => (d === 'invites' ? 'none' : 'invites'))}
              className={`relative min-h-[36px] px-2.5 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition ${
                activeDrawer === 'invites'
                  ? 'border-emerald-500 bg-emerald-500/15 text-emerald-200'
                  : presence.pendingReceivedCount > 0
                  ? 'border-amber-500/50 bg-amber-500/10 text-amber-200'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600'
              }`}
            >
              <Inbox className="h-3.5 w-3.5" />
              <span>Convites</span>
              {presence.pendingReceivedCount > 0 && (
                <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] font-black text-slate-950">
                  {presence.pendingReceivedCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveDrawer((d) => (d === 'privacy' ? 'none' : 'privacy'))}
              aria-label="Privacidade e bloqueios"
              title="Privacidade e bloqueios"
              className={`min-h-[36px] px-2.5 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition ${
                activeDrawer === 'privacy'
                  ? 'border-emerald-500 bg-emerald-500/15 text-emerald-200'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600'
              }`}
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Privacidade</span>
            </button>
          </div>
        </div>

        {/* Painel Expansível: Caixa de Convites (Recebidos / Enviados) */}
        {activeDrawer === 'invites' && (
          <div className="pt-3 border-t border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex rounded-lg bg-slate-950 p-0.5 border border-slate-800">
                <button
                  type="button"
                  onClick={() => setInviteTab('received')}
                  className={`px-3 py-1 rounded-md text-xs font-bold cursor-pointer ${
                    inviteTab === 'received'
                      ? 'bg-emerald-500/20 text-emerald-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Recebidos ({presence.receivedInvites.length})
                </button>
                <button
                  type="button"
                  onClick={() => setInviteTab('sent')}
                  className={`px-3 py-1 rounded-md text-xs font-bold cursor-pointer ${
                    inviteTab === 'sent'
                      ? 'bg-emerald-500/20 text-emerald-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Enviados ({presence.sentInvites.length})
                </button>
              </div>
              <button
                type="button"
                onClick={() => setActiveDrawer('none')}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
                aria-label="Fechar convites"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {inviteTab === 'received' ? (
              presence.receivedInvites.length === 0 ? (
                <p className="py-3 text-center text-xs text-slate-400">
                  Nenhum convite recebido ainda.
                </p>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {presence.receivedInvites.map((inv) => {
                    const badgeClub = clubSnapshotToBadgeClub(inv.fromClub);
                    const statusBadge = formatInviteStatus(inv.status);
                    const busy = presence.inviteActionBusyId === inv.id;
                    return (
                      <div
                        key={inv.id}
                        className="rounded-xl border border-slate-800 bg-slate-950/80 p-2.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {badgeClub ? (
                              <ClubBadge club={badgeClub} size="sm" />
                            ) : (
                              <div className="h-7 w-7 rounded-full bg-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                                <Swords className="h-3.5 w-3.5" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-white leading-tight break-words">
                                {inv.fromManagerName}
                                {inv.isRematch ? ' · Revanche' : ''}
                              </p>
                              <p className="text-[11px] text-slate-400 leading-tight">
                                {inv.fromClub?.nome ?? 'Clube da carreira'}
                                {inv.fromOverallXI ? ` · OVR ${inv.fromOverallXI.toFixed(1)}` : ''} ·{' '}
                                {ONLINE_SPEED_CONFIG[inv.speedPreset].label}
                              </p>
                            </div>
                          </div>
                          {inv.status !== 'pending' && (
                            <span
                              className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-bold ${statusBadge.cls}`}
                            >
                              {statusBadge.label}
                            </span>
                          )}
                        </div>
                        {inv.status === 'pending' && (
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void presence.acceptInvite(inv.id, draftSnapshot)}
                              className="min-h-[36px] rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-60"
                            >
                              {busy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Check className="h-3.5 w-3.5" />
                              )}
                              Aceitar
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void presence.declineInvite(inv.id)}
                              className="min-h-[36px] rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-60"
                            >
                              <X className="h-3.5 w-3.5" />
                              Recusar
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )
            ) : presence.sentInvites.length === 0 ? (
              <p className="py-3 text-center text-xs text-slate-400">
                Você ainda não enviou nenhum desafio direto.
              </p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {presence.sentInvites.map((inv) => {
                  const statusBadge = formatInviteStatus(inv.status);
                  const busy = presence.inviteActionBusyId === inv.id;
                  return (
                    <div
                      key={inv.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white leading-tight break-words">
                          Para {inv.toManagerName}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {inv.toClub?.nome ?? 'Clube'} · {formatElapsedShort(inv.createdAt, nowMs)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${statusBadge.cls}`}
                        >
                          {statusBadge.label}
                        </span>
                        {inv.status === 'pending' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void presence.cancelInvite(inv.id)}
                            className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-semibold text-slate-300 hover:text-rose-200 cursor-pointer"
                          >
                            Cancelar
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Painel Expansível: Privacidade e Bloqueios */}
        {activeDrawer === 'privacy' && (
          <div className="pt-3 border-t border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-extrabold text-white">Quem pode desafiar você</p>
              <button
                type="button"
                onClick={() => setActiveDrawer('none')}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
                aria-label="Fechar privacidade"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {PRIVACY_OPTIONS.map((opt) => {
                const active = (privacySettings?.invitePrivacy ?? 'everyone') === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={privacyBusy}
                    onClick={() => void handleChangePrivacy(opt.value)}
                    className={`rounded-xl border px-2 py-2 text-center transition cursor-pointer ${
                      active
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-200'
                        : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <p className="text-xs font-bold">{opt.label}</p>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-400">
              {
                PRIVACY_OPTIONS.find(
                  (o) => o.value === (privacySettings?.invitePrivacy ?? 'everyone')
                )?.hint
              }
              . Apenas seu nome de técnico e clube são exibidos — nunca seu e-mail.
            </p>

            {privacySettings && privacySettings.blockedUsers.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-slate-800/80">
                <p className="text-[11px] font-bold text-slate-300">
                  Usuários bloqueados ({privacySettings.blockedUsers.length})
                </p>
                {privacySettings.blockedUsers.map((b) => (
                  <div
                    key={b.userId}
                    className="flex items-center justify-between gap-2 rounded-lg bg-slate-950/80 border border-slate-800 px-2.5 py-1.5"
                  >
                    <span className="text-xs text-slate-200 truncate">
                      {b.managerName}
                      {b.clubName ? ` · ${b.clubName}` : ''}
                    </span>
                    <button
                      type="button"
                      disabled={privacyBusy}
                      onClick={() => void handleUnblockUser(b.userId)}
                      className="shrink-0 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
                    >
                      Desbloquear
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Salas Ativas para Retomar (se houver alguma em andamento) */}
      {activeRooms.length > 0 && (
        <section className="rounded-2xl border border-amber-500/35 bg-amber-500/5 p-3.5 space-y-2">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-amber-300 shrink-0" />
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-amber-200">
              Retomar sala ativa
            </h3>
          </div>
          <div className="space-y-1.5">
            {activeRooms.map((item) => (
              <button
                key={item.code}
                type="button"
                onClick={() => void enterRoomByCode(item.code)}
                className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 text-left transition hover:border-amber-400/50 cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white">
                    Sala <span className="font-mono text-amber-300">{item.code}</span> ·{' '}
                    {item.status === 'live' || item.status === 'halftime'
                      ? 'Em andamento'
                      : 'Aguardando'}
                  </p>
                  <p className="text-[11px] text-slate-400 truncate">
                    {item.hostClubName ?? item.hostManagerName} ×{' '}
                    {item.guestClubName ?? item.guestManagerName ?? 'Aguardando oponente'}
                  </p>
                </div>
                <span className="shrink-0 rounded-lg bg-amber-400/20 px-2.5 py-1 text-[11px] font-bold text-amber-200">
                  Abrir
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* CAMINHO 1 (PRIMÁRIO): JOGAR AGORA — Fila honesta por força parecida */}
      <section className="rounded-2xl border border-emerald-500/35 bg-slate-900/95 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Zap className="h-4 w-4 text-emerald-400 shrink-0" />
            <h2 className="text-sm font-extrabold text-white">Jogar agora</h2>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-300 shrink-0">
            <span
              className={`h-2 w-2 rounded-full ${
                presence.connected ? 'bg-emerald-400' : 'bg-slate-600'
              }`}
            />
            {presence.onlineCount > 1
              ? `${presence.onlineCount} técnicos online`
              : 'Online pronto'}
          </span>
        </div>

        {/* Ritmo da partida */}
        <div className="grid grid-cols-3 gap-1.5">
          {SPEED_OPTIONS.map((preset) => {
            const cfg = ONLINE_SPEED_CONFIG[preset];
            const active = speedPreset === preset;
            return (
              <button
                key={preset}
                type="button"
                disabled={presence.queue.inQueue}
                onClick={() => setSpeedPreset(preset)}
                className={`rounded-xl border px-2 py-2 text-center transition cursor-pointer disabled:opacity-60 ${
                  active
                    ? 'border-emerald-500 bg-emerald-500/15 text-white'
                    : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700'
                }`}
              >
                <p className="text-xs font-bold">{cfg.label}</p>
                <p className="text-[10px] text-slate-400">{cfg.durationLabel}</p>
              </button>
            );
          })}
        </div>

        {!presence.queue.inQueue ? (
          <button
            type="button"
            disabled={actionBusy}
            onClick={() => void handlePlayNow()}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-sm font-extrabold text-slate-950 transition hover:bg-emerald-400 cursor-pointer disabled:opacity-60"
          >
            {actionBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Swords className="h-4 w-4" />
            )}
            <span>Jogar agora · Buscar oponente</span>
          </button>
        ) : (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Loader2 className="h-4 w-4 animate-spin text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-white">Procurando oponente...</p>
                  <p className="text-[11px] text-emerald-200/80">
                    Faixa OVR ±{presence.queue.currentRange} · somente técnicos reais
                  </p>
                </div>
              </div>
              <span className="font-mono text-sm font-bold text-emerald-300 tabular-nums shrink-0">
                {formatWaitDuration(liveQueueSeconds)}
              </span>
            </div>

            {isQueueTimedOut && (
              <div className="rounded-xl border border-slate-700 bg-slate-950/90 p-3 space-y-2.5">
                <p className="text-xs text-slate-200 leading-relaxed">
                  {presence.queueTimeoutMessage ??
                    'Nenhum oponente online encontrado nessa faixa agora. Escolha uma alternativa real:'}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCreateRoom('public')}
                    className="min-h-[38px] rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1.5 text-xs font-bold text-sky-200 hover:bg-sky-500/25 cursor-pointer"
                  >
                    Criar sala pública
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void presence.leaveQueue();
                      searchInputRef.current?.focus();
                    }}
                    className="min-h-[38px] rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
                  >
                    Desafiar técnico
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void presence.leaveQueue();
                      setAiFriendlyMode(true);
                    }}
                    className="min-h-[38px] rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-700 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Bot className="h-3.5 w-3.5 text-sky-300" />
                    Amistoso contra IA
                  </button>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => void presence.leaveQueue()}
              className="w-full min-h-[38px] rounded-lg border border-slate-700 bg-slate-900/90 hover:bg-rose-500/20 hover:border-rose-500/40 text-xs font-bold text-slate-200 hover:text-rose-200 cursor-pointer"
            >
              Cancelar busca
            </button>
          </div>
        )}

        <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          <span>Partidas isoladas: não alteram energia, lesões nem tabela da sua carreira.</span>
        </p>
      </section>

      {/* CAMINHO 2: DESAFIAR USUÁRIO — Busca interna, amigos e oponentes recentes primeiro */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-sky-400 shrink-0" />
            <h2 className="text-sm font-extrabold text-white">Desafiar usuário</h2>
          </div>
          {searchingUsers && <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />}
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar técnico ou clube..."
            className="w-full min-h-[42px] rounded-xl border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        {directoryUsers.length === 0 ? (
          <p className="py-3 text-center text-xs text-slate-400">
            {searchQuery.trim()
              ? 'Nenhum técnico encontrado com esse nome ou clube.'
              : 'Nenhum outro técnico listado agora. Assim que amigos entrarem ou jogarem, eles aparecem aqui.'}
          </p>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
            {directoryUsers.map((user) => {
              const badgeClub = clubSnapshotToBadgeClub(user.club);
              const presenceMeta = formatPresenceLabel(user.presenceStatus);
              const alreadyInvited = pendingSentTargetIds.has(user.userId);
              const sending = sendingInviteToId === user.userId;

              return (
                <div
                  key={user.userId}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/75 px-3 py-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {badgeClub ? (
                      <ClubBadge club={badgeClub} size="sm" />
                    ) : (
                      <div className="h-8 w-8 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-400 shrink-0">
                        <Users className="h-4 w-4" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-white leading-tight break-words">
                          {user.managerName}
                        </span>
                        {user.isFriend && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                            Amigo
                          </span>
                        )}
                        {!user.isFriend && user.isRecentOpponent && (
                          <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                            Recente
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-slate-400 mt-0.5">
                        <span>{user.club?.nome ?? 'Clube da carreira'}</span>
                        {user.overallXI !== null && (
                          <span className="font-mono text-slate-300">
                            · OVR {user.overallXI.toFixed(1)}
                          </span>
                        )}
                        <span className={`inline-flex items-center gap-1 ${presenceMeta.text}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${presenceMeta.dot}`} />
                          {presenceMeta.label}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={sending || alreadyInvited}
                      onClick={() => void handleSendInvite(user)}
                      className={`min-h-[34px] px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition disabled:opacity-60 ${
                        alreadyInvited
                          ? 'border border-amber-500/40 bg-amber-500/10 text-amber-200'
                          : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                      }`}
                    >
                      {sending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : alreadyInvited ? (
                        'Enviado'
                      ) : (
                        'Desafiar'
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleFriend(user)}
                      title={user.isFriend ? 'Remover amigo' : 'Adicionar amigo'}
                      aria-label={user.isFriend ? 'Remover amigo' : 'Adicionar amigo'}
                      className={`min-h-[34px] min-w-[32px] rounded-lg border flex items-center justify-center cursor-pointer ${
                        user.isFriend
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-white'
                      }`}
                    >
                      {user.isFriend ? (
                        <UserCheck className="h-3.5 w-3.5" />
                      ) : (
                        <UserPlus className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleBlockUser(user)}
                      title="Bloquear técnico"
                      aria-label="Bloquear técnico"
                      className="min-h-[34px] min-w-[32px] rounded-lg border border-slate-800 bg-slate-900 text-slate-500 hover:border-rose-500/40 hover:text-rose-300 flex items-center justify-center cursor-pointer"
                    >
                      <Ban className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* CAMINHO 3: SALAS ABERTAS — Lista pública em tempo real + Criar sala Pública/Privada */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-emerald-400 shrink-0" />
            <h2 className="text-sm font-extrabold text-white">
              Salas abertas ({presence.openRooms.length})
            </h2>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setRoomVisibility('public')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-bold cursor-pointer ${
                  roomVisibility === 'public'
                    ? 'bg-sky-500/20 text-sky-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Globe className="h-3 w-3" />
                Pública
              </button>
              <button
                type="button"
                onClick={() => setRoomVisibility('private')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-bold cursor-pointer ${
                  roomVisibility === 'private'
                    ? 'bg-slate-700 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Lock className="h-3 w-3" />
                Privada
              </button>
            </div>

            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleCreateRoom()}
              className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-sky-500 hover:bg-sky-400 px-2.5 py-1.5 text-xs font-extrabold text-slate-950 cursor-pointer disabled:opacity-60"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Criar sala</span>
            </button>
          </div>
        </div>

        {presence.openRooms.length === 0 ? (
          <p className="py-3 text-center text-xs text-slate-400">
            Nenhuma sala pública aguardando no momento. Crie uma sala pública para outros técnicos
            entrarem direto.
          </p>
        ) : (
          <div className="space-y-2">
            {presence.openRooms.map((openRoom) => {
              const badgeClub = clubSnapshotToBadgeClub(openRoom.hostClub);
              return (
                <div
                  key={openRoom.code}
                  className="flex items-center justify-between gap-2.5 rounded-xl border border-slate-800 bg-slate-950/75 px-3 py-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {badgeClub ? (
                      <ClubBadge club={badgeClub} size="sm" />
                    ) : (
                      <div className="h-8 w-8 rounded-full bg-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                        <Swords className="h-4 w-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white leading-tight break-words">
                        {openRoom.hostClub?.nome ?? 'Clube da carreira'} · Téc.{' '}
                        {openRoom.hostManagerName}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {openRoom.hostOverallXI !== null
                          ? `OVR ${openRoom.hostOverallXI.toFixed(1)} · `
                          : ''}
                        {ONLINE_SPEED_CONFIG[openRoom.speedPreset].label} · esperando{' '}
                        {formatElapsedShort(openRoom.createdAt, nowMs)}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void enterRoomByCode(openRoom.code)}
                    className="min-h-[36px] shrink-0 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-3 py-1.5 text-xs font-extrabold text-slate-950 cursor-pointer disabled:opacity-60"
                  >
                    Entrar
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Histórico Recente Compacto */}
      {history.length > 0 && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-slate-400 shrink-0" />
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-300">
                Amistosos recentes
              </h3>
            </div>
            {loadingOverview && <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />}
          </div>
          <div className="space-y-1.5">
            {history.slice(0, 6).map((entry) => {
              const userWon = entry.winnerUserId === cloudUser.id;
              const isDraw = entry.winnerUserId === null;
              const badge = isDraw
                ? { text: 'E', cls: 'bg-amber-500/20 text-amber-300' }
                : userWon
                ? { text: 'V', cls: 'bg-emerald-500/20 text-emerald-300' }
                : { text: 'D', cls: 'bg-rose-500/20 text-rose-300' };

              return (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-slate-950/60 px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-white leading-snug">
                      {entry.hostClubName}{' '}
                      <span className="font-mono text-emerald-300">
                        {entry.homeGoals} × {entry.awayGoals}
                      </span>{' '}
                      {entry.guestClubName}
                    </p>
                    <p className="text-[10px] text-slate-400">
                      {entry.hostManagerName} vs {entry.guestManagerName}
                      {entry.outcomeType === 'abandonment' ? ' · Abandono' : ''}
                    </p>
                  </div>
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-xs font-black ${badge.cls}`}
                  >
                    {badge.text}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Plano B Discreto no Rodapé: Entrar com código */}
      <section className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-3 space-y-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
          <KeyRound className="h-3.5 w-3.5 shrink-0" />
          <span>Tem um código de sala privada?</span>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void enterRoomByCode(joinCodeInput);
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={joinCodeInput}
            onChange={(e) =>
              setJoinCodeInput(
                e.target.value
                  .toUpperCase()
                  .replace(/[^A-Z0-9]/g, '')
                  .slice(0, 8)
              )
            }
            placeholder="Código (ex: K7P4M2)"
            maxLength={8}
            className="min-w-0 flex-1 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 font-mono text-xs font-bold tracking-widest text-white placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={actionBusy || joinCodeInput.trim().length < 4}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-100 hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
          >
            <span>Entrar</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </form>
      </section>
    </div>
  );
}
