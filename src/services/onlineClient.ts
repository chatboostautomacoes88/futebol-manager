import {
  CareerSave,
  ClubTactics,
  FormationId,
  Mentality,
  PassingStyle,
  Player,
  PressingStyle,
} from '../types';
import {
  OnlineActiveRoomSummary,
  OnlineClientWsMessage,
  OnlineClubSnapshot,
  OnlineDirectInvite,
  OnlineInvitePrivacy,
  OnlineMatchHistoryEntry,
  OnlineOpenRoomEntry,
  OnlinePrivacySettings,
  OnlineProfileStats,
  OnlineQueueStatus,
  OnlineReactionBroadcast,
  OnlineReactionId,
  OnlineRoomErrorCode,
  OnlineRoomView,
  OnlineRoomVisibility,
  OnlineServerWsMessage,
  OnlineSpeedPreset,
  OnlineTeamSnapshot,
  OnlineUserDirectoryEntry,
} from '../types/online';
import {
  MAX_BENCH_SIZE,
  selectBestBench,
  selectBestStartingXI,
} from '../engine/squadGenerator';

export interface OnlineApiResult<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
  errorCode?: OnlineRoomErrorCode;
  status?: number;
}

/**
 * Monta uma foto isolada (cópia profunda) do time de uma carreira para envio ao servidor.
 * Nunca modifica o objeto CareerSave original.
 */
export function buildTeamSnapshotFromCareer(
  career: CareerSave,
  tacticsOverride?: Partial<Pick<ClubTactics, 'formacao' | 'mentalidade' | 'estiloPasse' | 'marcacao'>>
): OnlineTeamSnapshot | null {
  const club = career.clubes.find((c) => c.id === career.clubIdUsuario) ?? career.clubes[0];
  if (!club) return null;

  const clubPlayers = career.jogadores.filter(
    (p) => p.clubId === club.id && (!p.emprestimo || p.emprestimo.clubeDestinoId === club.id)
  );
  if (clubPlayers.length < 11) return null;

  const formacao: FormationId = tacticsOverride?.formacao ?? club.tatica.formacao;
  const mentalidade: Mentality = tacticsOverride?.mentalidade ?? club.tatica.mentalidade;
  const estiloPasse: PassingStyle = tacticsOverride?.estiloPasse ?? club.tatica.estiloPasse ?? 'Misto';
  const marcacao: PressingStyle = tacticsOverride?.marcacao ?? club.tatica.marcacao ?? 'Normal';

  const playerMap = new Map(clubPlayers.map((p) => [p.id, p]));
  let titularesIds = club.tatica.titularesIds.filter((id) => playerMap.has(id)).slice(0, 11);

  if (titularesIds.length < 11) {
    const autoXI = selectBestStartingXI(clubPlayers, formacao);
    for (const id of autoXI) {
      if (titularesIds.length >= 11) break;
      if (!titularesIds.includes(id) && playerMap.has(id)) {
        titularesIds.push(id);
      }
    }
    for (const p of clubPlayers) {
      if (titularesIds.length >= 11) break;
      if (!titularesIds.includes(p.id)) titularesIds.push(p.id);
    }
  }

  // Garante 1 goleiro entre os titulares se houver goleiro no elenco
  const hasGk = titularesIds.some((id) => playerMap.get(id)?.posicao === 'GOL');
  if (!hasGk) {
    const bestGk = clubPlayers
      .filter((p) => p.posicao === 'GOL')
      .sort((a, b) => b.overall - a.overall)[0];
    if (bestGk) {
      titularesIds = [bestGk.id, ...titularesIds.filter((id) => id !== bestGk.id).slice(0, 10)];
    }
  }

  const starterSet = new Set(titularesIds);
  let reservasIds = (club.tatica.reservasIds ?? [])
    .filter((id) => playerMap.has(id) && !starterSet.has(id))
    .slice(0, MAX_BENCH_SIZE);

  if (reservasIds.length < Math.min(MAX_BENCH_SIZE, clubPlayers.length - 11)) {
    const autoBench = selectBestBench(clubPlayers, titularesIds, MAX_BENCH_SIZE);
    for (const id of autoBench) {
      if (reservasIds.length >= MAX_BENCH_SIZE) break;
      if (!starterSet.has(id) && !reservasIds.includes(id)) {
        reservasIds.push(id);
      }
    }
  }

  // Cópia profunda apenas dos atletas usados (titulares + banco) para payload leve e seguro
  const includedIds = new Set([...titularesIds, ...reservasIds]);
  const frozenPlayers: Player[] = clubPlayers
    .filter((p) => includedIds.has(p.id))
    .map((p) => ({
      ...p,
      posicoesSecundarias: [...(p.posicoesSecundarias ?? [])],
      atributos: {
        ...p.atributos,
        energia: Math.max(15, Math.min(100, Math.round(p.atributos.energia))),
        moral: Math.max(0, Math.min(100, Math.round(p.atributos.moral))),
      },
      lesionadoRodadas: 0,
      suspensoRodadas: 0,
      suspensoPorCompeticao: {},
      estatisticas: {
        jogos: 0,
        gols: 0,
        assistencias: 0,
        cartoesAmarelos: 0,
        cartoesVermelhos: 0,
        notaMedia: 6.3,
      },
    }));

  return {
    careerId: career.id,
    careerSeasonYear: career.temporada.ano,
    managerName: career.nomeTecnico || 'Treinador',
    club: {
      id: club.id,
      nome: club.nome,
      nomeCompleto: club.nomeCompleto,
      sigla: club.sigla,
      divisao: club.divisao,
      reputacao: club.reputacao,
      estadio: club.estadio,
      capacidadeEstadio: club.capacidade,
      corPrimaria: club.corPrimaria,
      corSecundaria: club.corSecundaria,
      corTerciaria: club.corTerciaria,
      padraoEscudo: club.padraoEscudo,
      padraoCamisa: club.padraoCamisa,
      logoUrl: club.logoUrl,
    },
    tatica: {
      formacao,
      mentalidade,
      estiloPasse,
      marcacao,
      titularesIds,
      reservasIds,
    },
    players: frozenPlayers,
    frozenAt: new Date().toISOString(),
  };
}

async function onlineFetch<T>(
  path: string,
  token: string,
  init?: { method?: string; body?: unknown }
): Promise<OnlineApiResult<T>> {
  try {
    const res = await fetch(`/api/online${path}`, {
      method: init?.method ?? 'GET',
      credentials: 'include',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    let json: Record<string, unknown> = {};
    try {
      json = (await res.json()) as Record<string, unknown>;
    } catch {
      json = {};
    }
    if (!res.ok || !json.ok) {
      const serverErrorCode =
        typeof json.errorCode === 'string'
          ? (json.errorCode as OnlineRoomErrorCode)
          : res.status >= 500
            ? 'DB_ERROR'
            : undefined;
      return {
        ok: false,
        status: res.status,
        errorCode: serverErrorCode,
        error:
          typeof json.error === 'string'
            ? json.error
            : `Erro na comunicação online (HTTP ${res.status}).`,
      };
    }
    return { ok: true, status: res.status, data: json as unknown as T };
  } catch {
    return {
      ok: false,
      errorCode: 'CONNECTION_ERROR',
      error: 'Falha de conexão com o servidor online. Reconectando...',
    };
  }
}

export async function apiGetOnlineOverview(token: string): Promise<
  OnlineApiResult<{
    profile: OnlineProfileStats;
    history: OnlineMatchHistoryEntry[];
    activeRooms: OnlineActiveRoomSummary[];
  }>
> {
  return onlineFetch('/me', token);
}

export function computeSnapshotOverallXI(snapshot: OnlineTeamSnapshot | null): number | null {
  if (!snapshot) return null;
  const starters = snapshot.tatica.titularesIds
    .map((id) => snapshot.players.find((p) => p.id === id))
    .filter((p): p is Player => Boolean(p));
  if (starters.length === 0) return null;
  const avg = starters.reduce((sum, p) => sum + p.overall, 0) / starters.length;
  return Number(avg.toFixed(1));
}

export function buildPresencePayloadFromCareer(career: CareerSave): {
  managerName: string;
  club: OnlineClubSnapshot | null;
  overallXI: number | null;
} {
  const snap = buildTeamSnapshotFromCareer(career);
  if (snap) {
    return {
      managerName: snap.managerName,
      club: snap.club,
      overallXI: computeSnapshotOverallXI(snap),
    };
  }
  const club = career.clubes.find((c) => c.id === career.clubIdUsuario) ?? career.clubes[0];
  return {
    managerName: career.nomeTecnico || 'Treinador',
    club: club
      ? {
          id: club.id,
          nome: club.nome,
          nomeCompleto: club.nomeCompleto,
          sigla: club.sigla,
          divisao: club.divisao,
          reputacao: club.reputacao,
          estadio: club.estadio,
          capacidadeEstadio: club.capacidade,
          corPrimaria: club.corPrimaria,
          corSecundaria: club.corSecundaria,
          corTerciaria: club.corTerciaria,
          padraoEscudo: club.padraoEscudo,
          padraoCamisa: club.padraoCamisa,
          logoUrl: club.logoUrl,
        }
      : null,
    overallXI: null,
  };
}

export async function apiCreateOnlineChallenge(
  token: string,
  speedPreset: OnlineSpeedPreset,
  teamSnapshot: OnlineTeamSnapshot | null,
  visibility: OnlineRoomVisibility = 'private'
): Promise<OnlineApiResult<{ room: OnlineRoomView }>> {
  return onlineFetch('/challenges', token, {
    method: 'POST',
    body: { speedPreset, teamSnapshot, visibility },
  });
}

export async function apiJoinOnlineChallenge(
  token: string,
  code: string,
  teamSnapshot: OnlineTeamSnapshot | null
): Promise<OnlineApiResult<{ room: OnlineRoomView }>> {
  return onlineFetch(`/challenges/${encodeURIComponent(code)}/join`, token, {
    method: 'POST',
    body: { teamSnapshot },
  });
}

export async function apiGetOnlineRoom(
  token: string,
  code: string
): Promise<OnlineApiResult<{ room: OnlineRoomView }>> {
  return onlineFetch(`/challenges/${encodeURIComponent(code)}`, token);
}

export async function apiSelectOnlineTeam(
  token: string,
  code: string,
  teamSnapshot: OnlineTeamSnapshot
): Promise<OnlineApiResult<{ room: OnlineRoomView }>> {
  return onlineFetch(`/challenges/${encodeURIComponent(code)}/team`, token, {
    method: 'PUT',
    body: { teamSnapshot },
  });
}

export async function apiSetOnlineReady(
  token: string,
  code: string,
  ready: boolean,
  teamSnapshot?: OnlineTeamSnapshot | null
): Promise<OnlineApiResult<{ room: OnlineRoomView }>> {
  return onlineFetch(`/challenges/${encodeURIComponent(code)}/ready`, token, {
    method: 'POST',
    body: { ready, teamSnapshot: ready ? teamSnapshot : undefined },
  });
}

export async function apiSendOnlineTactics(
  token: string,
  code: string,
  patch: Partial<{
    formacao: FormationId;
    mentalidade: Mentality;
    estiloPasse: PassingStyle;
    marcacao: PressingStyle;
  }>
): Promise<OnlineApiResult<{ room: OnlineRoomView }>> {
  return onlineFetch(`/challenges/${encodeURIComponent(code)}/intents/tactics`, token, {
    method: 'POST',
    body: patch,
  });
}

export async function apiSendOnlineSub(
  token: string,
  code: string,
  outPlayerId: string,
  inPlayerId: string
): Promise<OnlineApiResult<{ room: OnlineRoomView }>> {
  return onlineFetch(`/challenges/${encodeURIComponent(code)}/intents/sub`, token, {
    method: 'POST',
    body: { outPlayerId, inPlayerId },
  });
}

export async function apiMarkHalftimeReady(
  token: string,
  code: string
): Promise<OnlineApiResult<{ room: OnlineRoomView }>> {
  return onlineFetch(`/challenges/${encodeURIComponent(code)}/intents/halftime-ready`, token, {
    method: 'POST',
    body: {},
  });
}

export async function apiSendOnlineReaction(
  token: string,
  code: string,
  reactionId: OnlineReactionId
): Promise<OnlineApiResult<{ reaction: OnlineReactionBroadcast }>> {
  return onlineFetch(`/challenges/${encodeURIComponent(code)}/intents/reaction`, token, {
    method: 'POST',
    body: { reactionId },
  });
}

export async function apiRequestRematch(
  token: string,
  code: string
): Promise<OnlineApiResult<{ room: OnlineRoomView }>> {
  return onlineFetch(`/challenges/${encodeURIComponent(code)}/rematch`, token, {
    method: 'POST',
    body: {},
  });
}

export async function apiCancelOrLeaveRoom(
  token: string,
  code: string
): Promise<OnlineApiResult<{ closed: boolean }>> {
  return onlineFetch(`/challenges/${encodeURIComponent(code)}`, token, {
    method: 'DELETE',
  });
}

export async function apiSendPresenceHeartbeat(
  token: string,
  presence: {
    managerName: string;
    club: OnlineClubSnapshot | null;
    overallXI: number | null;
  }
): Promise<OnlineApiResult<{ ok: boolean; onlineCount: number }>> {
  return onlineFetch('/presence', token, {
    method: 'POST',
    body: presence,
  });
}

export async function apiGetOpenRooms(
  token: string
): Promise<OnlineApiResult<{ rooms: OnlineOpenRoomEntry[]; onlineCount: number }>> {
  return onlineFetch('/rooms/open', token);
}

export async function apiJoinMatchmakingQueue(
  token: string,
  speedPreset: OnlineSpeedPreset,
  teamSnapshot: OnlineTeamSnapshot
): Promise<OnlineApiResult<{ queue: OnlineQueueStatus; matchedRoom: OnlineRoomView | null }>> {
  return onlineFetch('/queue/join', token, {
    method: 'POST',
    body: { speedPreset, teamSnapshot },
  });
}

export async function apiLeaveMatchmakingQueue(
  token: string
): Promise<OnlineApiResult<{ queue: OnlineQueueStatus }>> {
  return onlineFetch('/queue/leave', token, {
    method: 'POST',
    body: {},
  });
}

export async function apiSearchOnlineUsers(
  token: string,
  query: string
): Promise<OnlineApiResult<{ users: OnlineUserDirectoryEntry[] }>> {
  const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
  return onlineFetch(`/users/search${qs}`, token);
}

export async function apiGetDirectInvites(
  token: string
): Promise<OnlineApiResult<{ received: OnlineDirectInvite[]; sent: OnlineDirectInvite[] }>> {
  return onlineFetch('/invites', token);
}

export async function apiSendDirectInvite(
  token: string,
  targetUserId: string,
  speedPreset: OnlineSpeedPreset,
  teamSnapshot: OnlineTeamSnapshot | null
): Promise<OnlineApiResult<{ invite: OnlineDirectInvite }>> {
  return onlineFetch('/invites', token, {
    method: 'POST',
    body: { targetUserId, speedPreset, teamSnapshot },
  });
}

export async function apiAcceptDirectInvite(
  token: string,
  inviteId: string,
  teamSnapshot: OnlineTeamSnapshot | null
): Promise<OnlineApiResult<{ invite: OnlineDirectInvite; room: OnlineRoomView }>> {
  return onlineFetch(`/invites/${encodeURIComponent(inviteId)}/accept`, token, {
    method: 'POST',
    body: { teamSnapshot },
  });
}

export async function apiDeclineDirectInvite(
  token: string,
  inviteId: string
): Promise<OnlineApiResult<{ invite: OnlineDirectInvite }>> {
  return onlineFetch(`/invites/${encodeURIComponent(inviteId)}/decline`, token, {
    method: 'POST',
    body: {},
  });
}

export async function apiCancelDirectInvite(
  token: string,
  inviteId: string
): Promise<OnlineApiResult<{ invite: OnlineDirectInvite }>> {
  return onlineFetch(`/invites/${encodeURIComponent(inviteId)}/cancel`, token, {
    method: 'POST',
    body: {},
  });
}

export async function apiGetPrivacySettings(
  token: string
): Promise<OnlineApiResult<{ settings: OnlinePrivacySettings }>> {
  return onlineFetch('/privacy', token);
}

export async function apiUpdatePrivacySettings(
  token: string,
  invitePrivacy: OnlineInvitePrivacy
): Promise<OnlineApiResult<{ settings: OnlinePrivacySettings }>> {
  return onlineFetch('/privacy', token, {
    method: 'PUT',
    body: { invitePrivacy },
  });
}

export async function apiAddFriend(
  token: string,
  targetUserId: string
): Promise<OnlineApiResult<{ settings: OnlinePrivacySettings }>> {
  return onlineFetch(`/friends/${encodeURIComponent(targetUserId)}`, token, {
    method: 'POST',
    body: {},
  });
}

export async function apiRemoveFriend(
  token: string,
  targetUserId: string
): Promise<OnlineApiResult<{ settings: OnlinePrivacySettings }>> {
  return onlineFetch(`/friends/${encodeURIComponent(targetUserId)}`, token, {
    method: 'DELETE',
  });
}

export async function apiBlockUser(
  token: string,
  targetUserId: string
): Promise<OnlineApiResult<{ settings: OnlinePrivacySettings }>> {
  return onlineFetch(`/blocks/${encodeURIComponent(targetUserId)}`, token, {
    method: 'POST',
    body: {},
  });
}

export async function apiUnblockUser(
  token: string,
  targetUserId: string
): Promise<OnlineApiResult<{ settings: OnlinePrivacySettings }>> {
  return onlineFetch(`/blocks/${encodeURIComponent(targetUserId)}`, token, {
    method: 'DELETE',
  });
}

export function buildChallengeShareUrl(code: string): string {
  if (typeof window === 'undefined') return `/?challenge=${code}`;
  const url = new URL(window.location.origin);
  url.searchParams.set('challenge', code);
  return url.toString();
}

export interface OnlineSocketCallbacks {
  getAccessToken: () => Promise<string | null>;
  onRoomState: (room: OnlineRoomView, serverOffsetMs: number) => void;
  onReaction: (reaction: OnlineReactionBroadcast) => void;
  onNotice: (message: string, tone: 'info' | 'warning' | 'success') => void;
  onRejected: (action: string, error: string) => void;
  onConnectionChange: (status: 'connecting' | 'connected' | 'reconnecting' | 'disconnected') => void;
}

/**
 * Cliente WebSocket dedicado para a sala online (/ws/online) com reconexão automática,
 * sincronização de relógio com o servidor e envio autenticado sem token na URL.
 */
export class OnlineRoomSocket {
  private roomCode: string;
  private callbacks: OnlineSocketCallbacks;
  private ws: WebSocket | null = null;
  private closedManually = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private serverOffsetMs = 0;

  constructor(roomCode: string, callbacks: OnlineSocketCallbacks) {
    this.roomCode = roomCode;
    this.callbacks = callbacks;
  }

  public connect(): void {
    this.closedManually = false;
    void this.openSocket();
  }

  public close(): void {
    this.closedManually = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client closed');
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.callbacks.onConnectionChange('disconnected');
  }

  public sendIntent(msg: OnlineClientWsMessage): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      this.ws.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }

  private async openSocket(): Promise<void> {
    if (this.closedManually || typeof window === 'undefined') return;
    const token = await this.callbacks.getAccessToken();
    if (!token || this.closedManually) {
      this.callbacks.onConnectionChange('disconnected');
      return;
    }

    this.callbacks.onConnectionChange(this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting');

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/online`;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      if (this.closedManually) {
        ws.close();
        return;
      }
      const authMsg: OnlineClientWsMessage = {
        type: 'auth',
        accessToken: token,
        roomCode: this.roomCode,
      };
      ws.send(JSON.stringify(authMsg));
    };

    ws.onmessage = (event) => {
      let msg: OnlineServerWsMessage;
      try {
        msg = JSON.parse(String(event.data)) as OnlineServerWsMessage;
      } catch {
        return;
      }

      if (msg.type === 'auth:ok') {
        this.reconnectAttempts = 0;
        this.serverOffsetMs = msg.room.serverTimeMs - Date.now();
        this.callbacks.onConnectionChange('connected');
        this.callbacks.onRoomState(msg.room, this.serverOffsetMs);
        this.startPing();
      } else if (msg.type === 'auth:error') {
        this.callbacks.onRejected('auth', msg.error);
        const permanentCodes = new Set([
          'FORBIDDEN',
          'ROOM_NOT_FOUND',
          'ROOM_EXPIRED',
          'ROOM_CANCELLED',
          'INVALID_CODE',
        ]);
        if (msg.code && permanentCodes.has(msg.code)) {
          this.closedManually = true;
          if (this.pingTimer) {
            clearInterval(this.pingTimer);
            this.pingTimer = null;
          }
          try {
            ws.close(1000, 'Auth rejected');
          } catch {
            // ignore
          }
        }
        this.callbacks.onConnectionChange('disconnected');
      } else if (msg.type === 'pong') {
        const rtt = Math.max(0, Date.now() - msg.clientTimeMs);
        this.serverOffsetMs = msg.serverTimeMs - (Date.now() - Math.round(rtt / 2));
      } else if (msg.type === 'room:state') {
        this.serverOffsetMs = msg.room.serverTimeMs - Date.now();
        this.callbacks.onRoomState(msg.room, this.serverOffsetMs);
      } else if (msg.type === 'match:reaction') {
        this.callbacks.onReaction(msg.reaction);
      } else if (msg.type === 'notice') {
        this.callbacks.onNotice(msg.message, msg.tone ?? 'info');
      } else if (msg.type === 'intent:rejected') {
        this.callbacks.onRejected(msg.action, msg.error);
      }
    };

    ws.onclose = () => {
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (this.closedManually) return;
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      // onclose handles reconnect
    };
  }

  private startPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'ping', clientTimeMs: Date.now() }));
      }
    }, 15_000);
  }

  private scheduleReconnect(): void {
    this.reconnectAttempts += 1;
    const delayMs = Math.min(10_000, 1000 * Math.pow(1.6, Math.min(this.reconnectAttempts, 6)));
    this.callbacks.onConnectionChange('reconnecting');
    this.reconnectTimer = setTimeout(() => {
      void this.openSocket();
    }, delayMs);
  }
}

export interface OnlinePresenceSocketCallbacks {
  getAccessToken: () => Promise<string | null>;
  getPresence: () => {
    managerName: string;
    club: OnlineClubSnapshot | null;
    overallXI: number | null;
  };
  onReady: (payload: {
    openRooms: OnlineOpenRoomEntry[];
    receivedInvites: OnlineDirectInvite[];
    sentInvites: OnlineDirectInvite[];
    queue: OnlineQueueStatus;
    onlineCount: number;
  }) => void;
  onOpenRooms: (rooms: OnlineOpenRoomEntry[], onlineCount: number) => void;
  onQueueStatus: (queue: OnlineQueueStatus) => void;
  onQueueMatched: (room: OnlineRoomView) => void;
  onQueueTimeout: (queue: OnlineQueueStatus, message: string) => void;
  onInviteReceived: (invite: OnlineDirectInvite) => void;
  onInviteUpdated: (
    invite: OnlineDirectInvite,
    room?: OnlineRoomView | null,
    message?: string
  ) => void;
  onConnectionChange: (status: 'connecting' | 'connected' | 'reconnecting' | 'disconnected') => void;
}

/**
 * Canal WebSocket global (/ws/online sem roomCode) para presença em tempo real,
 * fila honesta de matchmaking, lista de salas abertas e convites instantâneos dentro do jogo.
 */
export class OnlinePresenceSocket {
  private callbacks: OnlinePresenceSocketCallbacks;
  private ws: WebSocket | null = null;
  private closedManually = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  constructor(callbacks: OnlinePresenceSocketCallbacks) {
    this.callbacks = callbacks;
  }

  public connect(): void {
    this.closedManually = false;
    void this.openSocket();
  }

  public close(): void {
    this.closedManually = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'Presence closed');
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.callbacks.onConnectionChange('disconnected');
  }

  public updatePresence(presence: {
    managerName: string;
    club: OnlineClubSnapshot | null;
    overallXI: number | null;
  }): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      const msg: OnlineClientWsMessage = {
        type: 'presence:update',
        managerName: presence.managerName,
        club: presence.club,
        overallXI: presence.overallXI,
      };
      this.ws.send(JSON.stringify(msg));
    } catch {
      // ignore
    }
  }

  private async openSocket(): Promise<void> {
    if (this.closedManually || typeof window === 'undefined') return;
    const token = await this.callbacks.getAccessToken();
    if (!token || this.closedManually) {
      this.callbacks.onConnectionChange('disconnected');
      return;
    }

    this.callbacks.onConnectionChange(this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting');

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/online`;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      if (this.closedManually) {
        ws.close();
        return;
      }
      const authMsg: OnlineClientWsMessage = {
        type: 'auth',
        accessToken: token,
        presence: this.callbacks.getPresence(),
      };
      ws.send(JSON.stringify(authMsg));
    };

    ws.onmessage = (event) => {
      let msg: OnlineServerWsMessage;
      try {
        msg = JSON.parse(String(event.data)) as OnlineServerWsMessage;
      } catch {
        return;
      }

      if (msg.type === 'presence:ready') {
        this.reconnectAttempts = 0;
        this.callbacks.onConnectionChange('connected');
        this.callbacks.onReady({
          openRooms: msg.openRooms,
          receivedInvites: msg.receivedInvites,
          sentInvites: msg.sentInvites,
          queue: msg.queue,
          onlineCount: msg.onlineCount,
        });
        this.startPing();
      } else if (msg.type === 'auth:error') {
        this.callbacks.onConnectionChange('disconnected');
      } else if (msg.type === 'rooms:open') {
        this.callbacks.onOpenRooms(msg.rooms, msg.onlineCount);
      } else if (msg.type === 'queue:status') {
        this.callbacks.onQueueStatus(msg.queue);
      } else if (msg.type === 'queue:matched') {
        this.callbacks.onQueueMatched(msg.room);
      } else if (msg.type === 'queue:timeout') {
        this.callbacks.onQueueTimeout(msg.queue, msg.message);
      } else if (msg.type === 'invite:received') {
        this.callbacks.onInviteReceived(msg.invite);
      } else if (msg.type === 'invite:updated') {
        this.callbacks.onInviteUpdated(msg.invite, msg.room ?? null, msg.message);
      }
    };

    ws.onclose = () => {
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (this.closedManually) return;
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      // onclose handles reconnect
    };
  }

  private startPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'ping', clientTimeMs: Date.now() }));
      }
    }, 20_000);
  }

  private scheduleReconnect(): void {
    this.reconnectAttempts += 1;
    const delayMs = Math.min(12_000, 1200 * Math.pow(1.6, Math.min(this.reconnectAttempts, 6)));
    this.callbacks.onConnectionChange('reconnecting');
    this.reconnectTimer = setTimeout(() => {
      void this.openSocket();
    }, delayMs);
  }
}
