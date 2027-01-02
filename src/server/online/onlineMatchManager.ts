import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { WebSocket } from 'ws';
import {
  canMakeLiveSubstitution,
  createOnlineFriendlyLiveMatchState,
  type LiveMatchState,
  makeLiveSubstitution,
  simulateNextMinute,
  updateLiveTactics,
} from '../../engine/matchEngine.ts';
import { createSeededRng } from '../../engine/deterministicRng.ts';
import {
  ONLINE_REACTIONS,
  ONLINE_SPEED_CONFIG,
  type OnlineActiveRoomSummary,
  type OnlineBlockedUserSummary,
  type OnlineChallengeStatus,
  type OnlineClubSnapshot,
  type OnlineDirectInvite,
  type OnlineInvitePrivacy,
  type OnlineKitColors,
  type OnlineLiveMatchView,
  type OnlineMatchHistoryEntry,
  type OnlineOpenRoomEntry,
  type OnlineParticipantPresence,
  type OnlineParticipantView,
  type OnlinePrivacySettings,
  type OnlineProfileStats,
  type OnlineQueueStatus,
  type OnlineReactionBroadcast,
  type OnlineReactionId,
  type OnlineRoomErrorCode,
  type OnlineRoomView,
  type OnlineRoomVisibility,
  type OnlineServerWsMessage,
  type OnlineSide,
  type OnlineSpeedPreset,
  type OnlineTeamSnapshot,
  type OnlineUserDirectoryEntry,
  type OnlineUserPresenceStatus,
} from '../../types/online.ts';
import {
  type DbLoadResult,
  type DbWriteResult,
  OnlinePersistenceStore,
  type PersistedChallengeRecord,
  type PersistedDirectInvite,
  type PersistedMatchRecord,
  type PersistedOnlineProfileRecord,
} from './supabaseOnlineStore.ts';
import {
  computeOverallXI,
  detectForbiddenMatchFields,
  resolveAwayKitConflict,
  sanitizeRoomCode,
  sanitizeSpeedPreset,
  validateAndFreezeTeamSnapshot,
  validateReactionId,
  validateTacticsPatch,
} from './validation.ts';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_ACTIVE_CHALLENGES_PER_USER = 3;
const CHALLENGE_TTL_MS = 30 * 60 * 1000; // 30 minutos
const FINISHED_ROOM_RETENTION_MS = 2 * 60 * 60 * 1000; // 2 horas
const REACTION_COOLDOWN_MS = 1400;
const HTTP_CONNECTED_WINDOW_MS = 20_000;

export interface OnlineAuthUser {
  id: string;
  displayName: string;
  email?: string;
  supabaseClient?: SupabaseClient | null;
}

export interface ManagerTimingConfig {
  msPerMinuteOverride?: number;
  halftimeMsOverride?: number;
  disconnectGraceMs?: number;
  challengeTtlMs?: number;
}

interface InternalParticipant {
  userId: string;
  managerName: string;
  side: OnlineSide;
  draftSnapshot: OnlineTeamSnapshot | null;
  frozenSnapshot: OnlineTeamSnapshot | null;
  ready: boolean;
  halftimeReady: boolean;
  connected: boolean;
  aiTakeover: boolean;
  disconnectedAtMs: number | null;
  abandonDeadlineAtMs: number | null;
  abandonTimer: ReturnType<typeof setTimeout> | null;
  lastReactionAtMs: number;
  lastSeenAtMs: number;
  sockets: Set<WebSocket>;
  supabaseClient?: SupabaseClient | null;
}

interface InternalMatchRuntime {
  matchId: string;
  seed: string;
  rng: () => number;
  status: 'live' | 'halftime' | 'finished' | 'abandoned';
  liveState: LiveMatchState;
  homeClubSnapshot: OnlineTeamSnapshot['club'];
  awayClubSnapshot: OnlineTeamSnapshot['club'];
  awayKitOverride: OnlineKitColors | null;
  startedAt: string;
  finishedAt: string | null;
  halftimeEndsAtMs: number | null;
  lastTickAtMs: number;
  winnerSide: OnlineSide | 'draw' | null;
  winnerUserId: string | null;
  abandonedBySide: OnlineSide | null;
  outcomeType: 'normal' | 'abandonment' | null;
  tickTimer: ReturnType<typeof setInterval> | null;
  halftimeTimer: ReturnType<typeof setTimeout> | null;
  persistedEventCount: number;
}

const MAX_PENDING_SENT_INVITES = 5;
const DEFAULT_INVITE_COOLDOWN_MS = 60_000;
const DEFAULT_INVITE_ONLINE_TTL_MS = 10 * 60 * 1000; // 10 minutos quando online (evita expiração antes do aceite)
const DEFAULT_INVITE_OFFLINE_TTL_MS = 24 * 60 * 60 * 1000; // 24 horas quando offline
const DEFAULT_QUEUE_WIDEN_MS = 30_000; // amplia faixa após ~30s
const DEFAULT_QUEUE_TIMEOUT_MS = 45_000; // aviso honesto após ~45s
const PRESENCE_HEARTBEAT_TTL_MS = 45_000;

interface InternalUserDirectoryRecord {
  userId: string;
  managerName: string;
  club: OnlineClubSnapshot | null;
  overallXI: number | null;
  lastSnapshot: OnlineTeamSnapshot | null;
  globalSockets: Set<WebSocket>;
  lastSeenAtMs: number;
  lastProfileSyncAtMs: number;
  invitePrivacy: OnlineInvitePrivacy;
  friends: Set<string>;
  blocked: Map<string, OnlineBlockedUserSummary>;
}

interface InternalQueueEntry {
  userId: string;
  managerName: string;
  teamSnapshot: OnlineTeamSnapshot;
  overallXI: number;
  speedPreset: OnlineSpeedPreset;
  joinedAtMs: number;
  timedOutNotified: boolean;
  supabaseClient?: SupabaseClient | null;
}

interface InternalDirectInvite {
  id: string;
  fromUserId: string;
  fromManagerName: string;
  fromClub: OnlineClubSnapshot | null;
  fromOverallXI: number | null;
  fromSnapshot: OnlineTeamSnapshot | null;
  toUserId: string;
  toManagerName: string;
  toClub: OnlineClubSnapshot | null;
  toOverallXI: number | null;
  speedPreset: OnlineSpeedPreset;
  isRematch: boolean;
  roomCode: string | null;
  status: 'pending' | 'accepted' | 'declined' | 'expired' | 'cancelled';
  createdAtMs: number;
  expiresAtMs: number;
  respondedAtMs: number | null;
}

interface InternalRoom {
  roomId: string;
  code: string;
  visibility: OnlineRoomVisibility;
  status: OnlineChallengeStatus;
  speedPreset: OnlineSpeedPreset;
  createdAtMs: number;
  expiresAtMs: number;
  finishedAtMs: number | null;
  dbNowIso?: string;
  host: InternalParticipant;
  guest: InternalParticipant | null;
  match: InternalMatchRuntime | null;
  rematchOfMatchId: string | null;
  rematchRoomCode: string | null;
  rematchRequestedBy: Set<OnlineSide>;
}

export interface ActionResult<T = OnlineRoomView> {
  ok: boolean;
  statusCode?: number;
  errorCode?: OnlineRoomErrorCode;
  error?: string;
  data?: T;
}

function logRoomLifecycle(
  event: string,
  details: {
    code?: string;
    status?: string;
    visibility?: string;
    createdAt?: string;
    expiresAt?: string;
    serverNow?: string;
    errorCode?: string;
    reason?: string;
    hostReady?: boolean;
    guestReady?: boolean;
  }
): void {
  console.log(
    '[online-room]',
    JSON.stringify({
      event,
      ...details,
      loggedAt: new Date().toISOString(),
    })
  );
}

function describeRoomError(
  errorCode: OnlineRoomErrorCode,
  fallback?: string
): { statusCode: number; errorCode: OnlineRoomErrorCode; error: string } {
  switch (errorCode) {
    case 'INVALID_CODE':
      return {
        statusCode: 400,
        errorCode,
        error: fallback || 'Código de sala inválido. Confira os caracteres digitados.',
      };
    case 'ROOM_NOT_FOUND':
      return {
        statusCode: 404,
        errorCode,
        error: fallback || 'Sala não encontrada. Confira se o código existe.',
      };
    case 'ROOM_EXPIRED':
      return {
        statusCode: 410,
        errorCode,
        error: fallback || 'Esta sala expirou após o prazo de 30 minutos.',
      };
    case 'ROOM_CANCELLED':
      return {
        statusCode: 410,
        errorCode,
        error: fallback || 'Esta sala foi cancelada pelo mandante.',
      };
    case 'ROOM_FULL':
      return {
        statusCode: 409,
        errorCode,
        error: fallback || 'Esta sala já está cheia com dois técnicos.',
      };
    case 'ROOM_STARTED':
      return {
        statusCode: 409,
        errorCode,
        error: fallback || 'Esta partida já foi iniciada ou encerrada.',
      };
    case 'FORBIDDEN':
      return {
        statusCode: 403,
        errorCode,
        error: fallback || 'Acesso não permitido para esta sala.',
      };
    case 'DB_ERROR':
      return {
        statusCode: 503,
        errorCode,
        error:
          fallback ||
          'Erro temporário ao acessar o banco de dados online. Tente novamente em instantes.',
      };
    case 'CONNECTION_ERROR':
      return {
        statusCode: 503,
        errorCode,
        error:
          fallback ||
          'Falha temporária de conexão com o servidor online. Reconectando...',
      };
    case 'INVITE_NOT_FOUND':
      return {
        statusCode: 404,
        errorCode,
        error: fallback || 'Convite não encontrado.',
      };
    case 'INVITE_EXPIRED':
      return {
        statusCode: 410,
        errorCode,
        error: fallback || 'Este convite expirou. Peça um novo desafio ao adversário.',
      };
    case 'RATE_LIMITED':
      return {
        statusCode: 429,
        errorCode,
        error: fallback || 'Muitas tentativas em sequência. Aguarde um instante.',
      };
    case 'VALIDATION_ERROR':
      return {
        statusCode: 400,
        errorCode,
        error: fallback || 'Dados inválidos.',
      };
  }
}

export class OnlineMatchManager {
  private roomsByCode = new Map<string, InternalRoom>();
  private usersDirectory = new Map<string, InternalUserDirectoryRecord>();
  private queueEntries = new Map<string, InternalQueueEntry>();
  private invitesById = new Map<string, InternalDirectInvite>();
  private lastInviteByPair = new Map<string, number>();
  private store: OnlinePersistenceStore;
  private timing: ManagerTimingConfig;
  private cleanupInterval: ReturnType<typeof setInterval>;
  private queueInterval: ReturnType<typeof setInterval>;

  constructor(store?: OnlinePersistenceStore, timing?: ManagerTimingConfig) {
    this.store = store ?? new OnlinePersistenceStore();
    this.timing = timing ?? {};
    this.cleanupInterval = setInterval(() => {
      this.sweepExpiredRooms();
      this.sweepExpiredInvites();
    }, 15_000);
    this.cleanupInterval.unref?.();

    const queueTickMs =
      Number(process.env.ONLINE_QUEUE_TICK_MS) >= 50
        ? Number(process.env.ONLINE_QUEUE_TICK_MS)
        : 1000;
    this.queueInterval = setInterval(() => {
      if (this.queueEntries.size > 0) {
        this.processMatchmakingQueue();
      }
    }, queueTickMs);
    this.queueInterval.unref?.();
  }

  public dispose(): void {
    clearInterval(this.cleanupInterval);
    clearInterval(this.queueInterval);
    for (const room of this.roomsByCode.values()) {
      this.clearRoomTimers(room);
    }
    this.roomsByCode.clear();
    this.queueEntries.clear();
  }

  private getDisconnectGraceMs(): number {
    if (typeof this.timing.disconnectGraceMs === 'number' && this.timing.disconnectGraceMs > 0) {
      return this.timing.disconnectGraceMs;
    }
    const envVal = Number(process.env.ONLINE_DISCONNECT_GRACE_MS);
    if (Number.isFinite(envVal) && envVal >= 200) {
      return envVal;
    }
    return 120_000; // 2 minutos padrão
  }

  private getTickMs(speedPreset: OnlineSpeedPreset): number {
    if (typeof this.timing.msPerMinuteOverride === 'number' && this.timing.msPerMinuteOverride > 0) {
      return this.timing.msPerMinuteOverride;
    }
    const envVal = Number(process.env.ONLINE_TICK_MS);
    if (Number.isFinite(envVal) && envVal >= 25) {
      return envVal;
    }
    return ONLINE_SPEED_CONFIG[speedPreset].msPerMinute;
  }

  private getHalftimeMs(speedPreset: OnlineSpeedPreset): number {
    if (typeof this.timing.halftimeMsOverride === 'number' && this.timing.halftimeMsOverride > 0) {
      return this.timing.halftimeMsOverride;
    }
    const envVal = Number(process.env.ONLINE_HALFTIME_MS);
    if (Number.isFinite(envVal) && envVal >= 100) {
      return envVal;
    }
    return ONLINE_SPEED_CONFIG[speedPreset].halftimeMs;
  }

  private generateUniqueCode(): string {
    for (let attempt = 0; attempt < 40; attempt++) {
      const bytes = crypto.randomBytes(6);
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
      }
      if (!this.roomsByCode.has(code)) {
        return code;
      }
    }
    return crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 8);
  }

  private createParticipant(user: OnlineAuthUser, side: OnlineSide): InternalParticipant {
    return {
      userId: user.id,
      managerName: user.displayName || 'Treinador',
      side,
      draftSnapshot: null,
      frozenSnapshot: null,
      ready: false,
      halftimeReady: false,
      connected: false,
      aiTakeover: false,
      disconnectedAtMs: null,
      abandonDeadlineAtMs: null,
      abandonTimer: null,
      lastReactionAtMs: 0,
      lastSeenAtMs: Date.now(),
      sockets: new Set<WebSocket>(),
      supabaseClient: user.supabaseClient ?? null,
    };
  }

  private getParticipantByUserId(room: InternalRoom, userId: string): InternalParticipant | null {
    if (room.host.userId === userId) return room.host;
    if (room.guest && room.guest.userId === userId) return room.guest;
    return null;
  }

  private getOpponent(room: InternalRoom, side: OnlineSide): InternalParticipant | null {
    return side === 'home' ? room.guest : room.host;
  }

  private countUserActiveRooms(userId: string): number {
    let count = 0;
    const now = Date.now();
    for (const room of this.roomsByCode.values()) {
      const isActiveStatus =
        room.status === 'waiting' ||
        room.status === 'ready_check' ||
        room.status === 'live' ||
        room.status === 'halftime';
      if (!isActiveStatus) continue;
      if ((room.status === 'waiting' || room.status === 'ready_check') && room.expiresAtMs <= now) {
        continue;
      }
      if (room.host.userId === userId || room.guest?.userId === userId) {
        count += 1;
      }
    }
    return count;
  }

  private clearRoomTimers(room: InternalRoom): void {
    if (room.match?.tickTimer) {
      clearInterval(room.match.tickTimer);
      room.match.tickTimer = null;
    }
    if (room.match?.halftimeTimer) {
      clearTimeout(room.match.halftimeTimer);
      room.match.halftimeTimer = null;
    }
    if (room.host.abandonTimer) {
      clearTimeout(room.host.abandonTimer);
      room.host.abandonTimer = null;
    }
    if (room.guest?.abandonTimer) {
      clearTimeout(room.guest.abandonTimer);
      room.guest.abandonTimer = null;
    }
  }

  private sweepExpiredRooms(): void {
    const now = Date.now();
    let openRoomsChanged = false;
    for (const [code, room] of this.roomsByCode.entries()) {
      // Regra estrita: sala em espera só expira quando expires_at <= now(). Presença nunca expira sala.
      if ((room.status === 'waiting' || room.status === 'ready_check') && room.expiresAtMs <= now) {
        if (room.visibility === 'public' && room.status === 'waiting') {
          openRoomsChanged = true;
        }
        room.status = 'expired';
        room.finishedAtMs = now;
        logRoomLifecycle('room:expired', {
          code: room.code,
          status: room.status,
          visibility: room.visibility,
          createdAt: new Date(room.createdAtMs).toISOString(),
          expiresAt: new Date(room.expiresAtMs).toISOString(),
          serverNow: new Date(now).toISOString(),
          reason: 'TTL_EXPIRED',
        });
        this.clearRoomTimers(room);
        this.broadcastRoomState(room);
        this.broadcastNotice(room, 'O desafio expirou sem iniciar a partida.', 'warning');
        void this.persistChallenge(room, 'update');
      } else if (
        room.finishedAtMs &&
        now - room.finishedAtMs > FINISHED_ROOM_RETENTION_MS &&
        room.host.sockets.size === 0 &&
        (!room.guest || room.guest.sockets.size === 0)
      ) {
        this.clearRoomTimers(room);
        this.roomsByCode.delete(code);
      }
    }
    if (openRoomsChanged) {
      this.broadcastOpenRooms();
    }
  }

  private isParticipantConnected(p: InternalParticipant, now = Date.now()): boolean {
    if (p.sockets.size > 0) return true;
    return p.lastSeenAtMs > 0 && now - p.lastSeenAtMs <= HTTP_CONNECTED_WINDOW_MS;
  }

  private touchParticipantSeen(p: InternalParticipant): void {
    p.lastSeenAtMs = Date.now();
    p.connected = true;
    if (p.abandonTimer) {
      clearTimeout(p.abandonTimer);
      p.abandonTimer = null;
    }
    p.aiTakeover = false;
    p.disconnectedAtMs = null;
    p.abandonDeadlineAtMs = null;
  }

  private buildParticipantView(
    p: InternalParticipant,
    roomStatus: OnlineChallengeStatus
  ): OnlineParticipantView {
    const snap = p.frozenSnapshot ?? p.draftSnapshot;
    const isConnected = this.isParticipantConnected(p);
    let status: OnlineParticipantPresence = 'waiting';
    if (roomStatus === 'live' || roomStatus === 'halftime') {
      status = isConnected ? 'playing' : 'disconnected';
    } else if (p.ready && p.frozenSnapshot) {
      status = 'ready';
    } else if (snap) {
      status = 'selecting';
    }
    return {
      userId: p.userId,
      managerName: snap?.managerName || p.managerName,
      side: p.side,
      careerId: snap?.careerId ?? null,
      club: snap?.club ?? null,
      formation: snap?.tatica.formacao ?? null,
      overallXI: snap ? computeOverallXI(snap) : null,
      ready: p.ready,
      halftimeReady: p.halftimeReady,
      connected: isConnected,
      aiTakeover: isConnected ? false : p.aiTakeover,
      disconnectedAt: p.disconnectedAtMs ? new Date(p.disconnectedAtMs).toISOString() : null,
      abandonDeadlineAt: p.abandonDeadlineAtMs
        ? new Date(p.abandonDeadlineAtMs).toISOString()
        : null,
      status,
    };
  }

  private buildLiveMatchView(room: InternalRoom): OnlineLiveMatchView | null {
    const m = room.match;
    if (!m) return null;
    const s = m.liveState;
    return {
      matchId: m.matchId,
      seed: m.seed,
      estadio: s.estadio,
      status: m.status,
      minuto: s.minuto,
      serverTimeMs: Date.now(),
      halftimeEndsAtMs: m.halftimeEndsAtMs,
      homeGols: s.homeGols,
      awayGols: s.awayGols,
      home: {
        side: 'home',
        clubId: s.home.clubId,
        displayClubId: m.homeClubSnapshot.id,
        clubNome: s.home.clubNome,
        clubSigla: s.home.clubSigla,
        club: m.homeClubSnapshot,
        kitOverride: null,
        tatica: { ...s.home.tatica },
        onPitchIds: [...s.home.onPitchIds],
        benchIds: [...s.home.benchIds],
        subbedOutIds: [...s.home.subbedOutIds],
        sentOffIds: [...s.home.sentOffIds],
        injuredIds: { ...s.home.injuredIds },
        yellowCards: { ...s.home.yellowCards },
        substitutionsUsed: s.home.substitutionsUsed,
        subWindowsUsed: s.home.subWindowsUsed,
        lastSubWindowMinute: s.home.lastSubWindowMinute,
      },
      away: {
        side: 'away',
        clubId: s.away.clubId,
        displayClubId: m.awayClubSnapshot.id,
        clubNome: s.away.clubNome,
        clubSigla: s.away.clubSigla,
        club: m.awayClubSnapshot,
        kitOverride: m.awayKitOverride,
        tatica: { ...s.away.tatica },
        onPitchIds: [...s.away.onPitchIds],
        benchIds: [...s.away.benchIds],
        subbedOutIds: [...s.away.subbedOutIds],
        sentOffIds: [...s.away.sentOffIds],
        injuredIds: { ...s.away.injuredIds },
        yellowCards: { ...s.away.yellowCards },
        substitutionsUsed: s.away.substitutionsUsed,
        subWindowsUsed: s.away.subWindowsUsed,
        lastSubWindowMinute: s.away.lastSubWindowMinute,
      },
      playersById: s.playersById,
      liveEnergy: s.liveEnergy,
      ratings: s.ratings,
      stats: { ...s.stats },
      eventos: s.eventos,
      lastEventSeq: s.eventos.length,
      winnerSide: m.winnerSide,
      winnerUserId: m.winnerUserId,
      abandonedBySide: m.abandonedBySide,
      outcomeType: m.outcomeType,
      startedAt: m.startedAt,
      finishedAt: m.finishedAt,
    };
  }

  public buildRoomView(room: InternalRoom, viewerUserId: string): OnlineRoomView {
    const yourSide: OnlineSide | null =
      room.host.userId === viewerUserId
        ? 'home'
        : room.guest?.userId === viewerUserId
          ? 'away'
          : null;

    return {
      roomId: room.roomId,
      code: room.code,
      mode: 'friendly',
      visibility: room.visibility,
      status: room.status,
      speedPreset: room.speedPreset,
      expiresAt: new Date(room.expiresAtMs).toISOString(),
      createdAt: new Date(room.createdAtMs).toISOString(),
      serverTimeMs: Date.now(),
      ...(room.dbNowIso ? { dbNow: room.dbNowIso } : {}),
      host: this.buildParticipantView(room.host, room.status),
      guest: room.guest ? this.buildParticipantView(room.guest, room.status) : null,
      yourSide,
      match: this.buildLiveMatchView(room),
      rematchRoomCode: room.rematchRoomCode,
      rematchRequestedBy: Array.from(room.rematchRequestedBy),
    };
  }

  private sendToParticipant(participant: InternalParticipant | null, msg: OnlineServerWsMessage): void {
    if (!participant || participant.sockets.size === 0) return;
    const serialized = JSON.stringify(msg);
    for (const sock of participant.sockets) {
      if (sock.readyState === sock.OPEN) {
        try {
          sock.send(serialized);
        } catch {
          // ignore broken pipe; close event handles cleanup
        }
      }
    }
  }

  private broadcastRoomState(room: InternalRoom): void {
    this.sendToParticipant(room.host, {
      type: 'room:state',
      room: this.buildRoomView(room, room.host.userId),
    });
    if (room.guest) {
      this.sendToParticipant(room.guest, {
        type: 'room:state',
        room: this.buildRoomView(room, room.guest.userId),
      });
    }
  }

  private broadcastNotice(
    room: InternalRoom,
    message: string,
    tone: 'info' | 'warning' | 'success' = 'info',
    onlySide?: OnlineSide
  ): void {
    const payload: OnlineServerWsMessage = { type: 'notice', message, tone };
    if (!onlySide || onlySide === 'home') {
      this.sendToParticipant(room.host, payload);
    }
    if ((!onlySide || onlySide === 'away') && room.guest) {
      this.sendToParticipant(room.guest, payload);
    }
  }

  private isServerlessRuntime(): boolean {
    return Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
  }

  private applyDbTimestampsToRoom(
    room: InternalRoom,
    record?: PersistedChallengeRecord,
    dbNow?: string
  ): void {
    if (record) {
      const createdMs = Date.parse(record.createdAt);
      const expiresMs = Date.parse(record.expiresAt);
      if (Number.isFinite(createdMs)) room.createdAtMs = createdMs;
      if (Number.isFinite(expiresMs)) room.expiresAtMs = expiresMs;
    }
    if (dbNow) {
      room.dbNowIso = dbNow;
    }
  }

  private async persistChallenge(
    room: InternalRoom,
    mode: 'upsert' | 'update' = 'upsert',
    preferredClient?: SupabaseClient | null
  ): Promise<DbWriteResult> {
    const client =
      preferredClient ?? room.host.supabaseClient ?? room.guest?.supabaseClient ?? null;
    const patch = {
      id: room.roomId,
      code: room.code,
      visibility: room.visibility,
      hostUserId: room.host.userId,
      guestUserId: room.guest?.userId ?? null,
      status: room.status,
      speedPreset: room.speedPreset,
      hostSnapshot: room.host.frozenSnapshot ?? room.host.draftSnapshot,
      guestSnapshot: room.guest?.frozenSnapshot ?? room.guest?.draftSnapshot ?? null,
      hostReady: room.host.ready,
      guestReady: room.guest?.ready ?? false,
      expiresAt: new Date(room.expiresAtMs).toISOString(),
      matchId: room.match?.matchId ?? null,
      rematchOfMatchId: room.rematchOfMatchId,
    };

    const res =
      mode === 'update'
        ? await this.store.upsertChallenge(patch, client, 'update')
        : await this.store.createChallengeInDb(patch, client);

    if (res.ok && res.record) {
      this.applyDbTimestampsToRoom(room, res.record, res.dbNow);
    }
    return res;
  }

  private async persistMatchSnapshot(
    room: InternalRoom,
    preferredClient?: SupabaseClient | null
  ): Promise<boolean> {
    if (!room.match || !room.guest) return false;
    const m = room.match;
    const client =
      preferredClient ?? room.host.supabaseClient ?? room.guest.supabaseClient ?? null;
    const saved = await this.store.upsertMatch(
      {
        id: m.matchId,
        challengeId: room.roomId,
        seed: m.seed,
        hostUserId: room.host.userId,
        guestUserId: room.guest.userId,
        hostClubId: m.homeClubSnapshot.id,
        hostClubName: m.homeClubSnapshot.nome,
        guestClubId: m.awayClubSnapshot.id,
        guestClubName: m.awayClubSnapshot.nome,
        status: m.status,
        currentMinute: m.liveState.minuto,
        homeGoals: m.liveState.homeGols,
        awayGoals: m.liveState.awayGols,
        winnerUserId: m.winnerUserId,
        abandonedByUserId:
          m.abandonedBySide === 'home'
            ? room.host.userId
            : m.abandonedBySide === 'away'
              ? room.guest.userId
              : null,
        outcomeType: m.outcomeType,
        stateJson: {
          version: 2,
          lastTickAtMs: m.lastTickAtMs,
          halftimeEndsAtMs: m.halftimeEndsAtMs,
          hostHalftimeReady: room.host.halftimeReady,
          guestHalftimeReady: room.guest.halftimeReady,
          hostLastSeenAtMs: room.host.lastSeenAtMs,
          guestLastSeenAtMs: room.guest.lastSeenAtMs,
          homeClubSnapshot: m.homeClubSnapshot,
          awayClubSnapshot: m.awayClubSnapshot,
          awayKitOverride: m.awayKitOverride,
          persistedEventCount: m.persistedEventCount,
          liveState: m.liveState,
        },
        statsJson: m.liveState.stats,
        startedAt: m.startedAt,
        finishedAt: m.finishedAt,
      },
      client
    );

    if (saved) {
      const newEvents = m.liveState.eventos.slice(m.persistedEventCount);
      if (newEvents.length > 0) {
        const startSeq = m.persistedEventCount;
        m.persistedEventCount = m.liveState.eventos.length;
        await this.store.appendMatchEvents(
          m.matchId,
          newEvents.map((ev, idx) => ({ seq: startSeq + idx, event: ev })),
          client
        );
      }
    }
    return saved;
  }

  private hydrateProfileRecordIntoDirectory(rec: PersistedOnlineProfileRecord): InternalUserDirectoryRecord {
    const dir = this.ensureUserDirectoryRecord(rec.userId, rec.managerName);
    if (rec.managerName && rec.managerName !== 'Treinador') {
      dir.managerName = rec.managerName;
    }
    if (rec.activeClubSnapshot && !dir.club) {
      dir.club = rec.activeClubSnapshot;
    }
    if (rec.overallXI !== null && dir.overallXI === null) {
      dir.overallXI = rec.overallXI;
    }
    dir.invitePrivacy = rec.invitePrivacy;
    const updatedMs = Date.parse(rec.updatedAt);
    if (Number.isFinite(updatedMs) && updatedMs > dir.lastSeenAtMs) {
      dir.lastSeenAtMs = updatedMs;
    }
    return dir;
  }

  private async hydrateUserProfileFromDb(
    userId: string,
    userClient?: SupabaseClient | null
  ): Promise<InternalUserDirectoryRecord | null> {
    const existing = this.usersDirectory.get(userId);
    if (existing && (existing.club || existing.globalSockets.size > 0)) {
      return existing;
    }
    const rec = await this.store.loadOnlineProfile(userId, userClient);
    if (!rec) return existing ?? null;
    return this.hydrateProfileRecordIntoDirectory(rec);
  }

  private async hydrateSocialForUser(
    userId: string,
    userClient?: SupabaseClient | null
  ): Promise<void> {
    if (!this.store.hasDatabaseConfigured()) return;
    const social = await this.store.loadUserSocialState(userId, userClient);
    const rec = this.ensureUserDirectoryRecord(userId);
    for (const fid of social.friendIds) {
      rec.friends.add(fid);
    }
    for (const bid of social.blockedIds) {
      if (!rec.blocked.has(bid)) {
        const targetDir = this.usersDirectory.get(bid);
        rec.blocked.set(bid, {
          userId: bid,
          managerName: targetDir?.managerName || 'Técnico',
          clubName: targetDir?.club?.nome ?? null,
          blockedAt: new Date().toISOString(),
        });
      }
    }
    if (social.invitePrivacy) {
      rec.invitePrivacy = social.invitePrivacy;
    }
  }

  private hydrateInviteFromRecord(rec: PersistedDirectInvite): InternalDirectInvite {
    const existing = this.invitesById.get(rec.id);
    const createdAtMs = Date.parse(rec.createdAt) || Date.now();
    const expiresAtMs = Date.parse(rec.expiresAt) || createdAtMs + DEFAULT_INVITE_ONLINE_TTL_MS;
    const respondedAtMs = rec.respondedAt ? Date.parse(rec.respondedAt) || null : null;
    const merged: InternalDirectInvite = {
      id: rec.id,
      fromUserId: rec.fromUserId,
      fromManagerName: rec.fromManagerName,
      fromClub: rec.fromClub ?? existing?.fromClub ?? null,
      fromOverallXI: rec.fromOverallXI ?? existing?.fromOverallXI ?? null,
      fromSnapshot: existing?.fromSnapshot ?? this.usersDirectory.get(rec.fromUserId)?.lastSnapshot ?? null,
      toUserId: rec.toUserId,
      toManagerName: rec.toManagerName,
      toClub: rec.toClub ?? existing?.toClub ?? null,
      toOverallXI: rec.toOverallXI ?? existing?.toOverallXI ?? null,
      speedPreset: rec.speedPreset,
      isRematch: rec.isRematch,
      roomCode: rec.roomCode ?? existing?.roomCode ?? null,
      status: rec.status,
      createdAtMs,
      expiresAtMs,
      respondedAtMs,
    };
    this.invitesById.set(merged.id, merged);
    return merged;
  }

  private async hydrateInviteById(
    inviteId: string,
    userClient?: SupabaseClient | null
  ): Promise<InternalDirectInvite | null> {
    const cleanId = inviteId.trim();
    if (!cleanId) return null;
    const inMem = this.invitesById.get(cleanId);
    if (inMem && !this.isServerlessRuntime()) {
      return inMem;
    }
    const dbRec = await this.store.getDirectInviteById(cleanId, userClient);
    if (dbRec) {
      return this.hydrateInviteFromRecord(dbRec);
    }
    return inMem ?? null;
  }

  private hydrateRoomFromRecord(
    rec: PersistedChallengeRecord,
    matchRec?: PersistedMatchRecord | null
  ): InternalRoom {
    const existing = this.roomsByCode.get(rec.code);
    const createdAtMs = Date.parse(rec.createdAt) || Date.now();
    const expiresAtMs = Date.parse(rec.expiresAt) || createdAtMs + CHALLENGE_TTL_MS;

    const hostDir = this.usersDirectory.get(rec.hostUserId);
    const hostName =
      rec.hostSnapshot?.managerName ||
      existing?.host.managerName ||
      hostDir?.managerName ||
      'Mandante';

    const host: InternalParticipant =
      existing && existing.host.userId === rec.hostUserId
        ? existing.host
        : this.createParticipant({ id: rec.hostUserId, displayName: hostName }, 'home');
    host.managerName = hostName;
    if (rec.hostSnapshot) {
      host.draftSnapshot = rec.hostSnapshot;
      if (rec.hostReady || rec.status === 'live' || rec.status === 'halftime' || rec.status === 'finished' || rec.status === 'abandoned') {
        host.frozenSnapshot = rec.hostSnapshot;
      }
    }
    host.ready = rec.hostReady;

    let guest: InternalParticipant | null = null;
    if (rec.guestUserId) {
      const guestDir = this.usersDirectory.get(rec.guestUserId);
      const guestName =
        rec.guestSnapshot?.managerName ||
        existing?.guest?.managerName ||
        guestDir?.managerName ||
        'Visitante';
      guest =
        existing && existing.guest && existing.guest.userId === rec.guestUserId
          ? existing.guest
          : this.createParticipant({ id: rec.guestUserId, displayName: guestName }, 'away');
      guest.managerName = guestName;
      if (rec.guestSnapshot) {
        guest.draftSnapshot = rec.guestSnapshot;
        if (rec.guestReady || rec.status === 'live' || rec.status === 'halftime' || rec.status === 'finished' || rec.status === 'abandoned') {
          guest.frozenSnapshot = rec.guestSnapshot;
        }
      }
      guest.ready = rec.guestReady;
    }

    let match: InternalMatchRuntime | null = existing?.match ?? null;
    if (matchRec && matchRec.stateJson && typeof matchRec.stateJson === 'object') {
      const st = matchRec.stateJson as Record<string, unknown>;
      const liveState = st.liveState as LiveMatchState | undefined;
      if (liveState && liveState.home && liveState.away) {
        const homeClubSnap =
          (st.homeClubSnapshot as OnlineTeamSnapshot['club'] | undefined) ??
          host.frozenSnapshot?.club ??
          host.draftSnapshot?.club;
        const awayClubSnap =
          (st.awayClubSnapshot as OnlineTeamSnapshot['club'] | undefined) ??
          guest?.frozenSnapshot?.club ??
          guest?.draftSnapshot?.club;
        if (homeClubSnap && awayClubSnap) {
          const dbMinute = liveState.minuto ?? matchRec.currentMinute;
          const localMinute = match?.liveState.minuto ?? -1;
          const dbEvents = liveState.eventos?.length ?? 0;
          const localEvents = match?.liveState.eventos.length ?? -1;
          const shouldAdoptDbMatch =
            !match ||
            match.matchId !== matchRec.id ||
            dbMinute > localMinute ||
            (dbMinute === localMinute && dbEvents >= localEvents) ||
            matchRec.status === 'finished' ||
            matchRec.status === 'abandoned';

          if (shouldAdoptDbMatch) {
            const existingTickTimer = match?.tickTimer ?? null;
            const existingHalftimeTimer = match?.halftimeTimer ?? null;
            if (typeof st.hostHalftimeReady === 'boolean') host.halftimeReady = st.hostHalftimeReady;
            if (guest && typeof st.guestHalftimeReady === 'boolean') {
              guest.halftimeReady = st.guestHalftimeReady;
            }
            if (typeof st.hostLastSeenAtMs === 'number' && Number.isFinite(st.hostLastSeenAtMs)) {
              host.lastSeenAtMs = Math.max(host.lastSeenAtMs, st.hostLastSeenAtMs);
            }
            if (guest && typeof st.guestLastSeenAtMs === 'number' && Number.isFinite(st.guestLastSeenAtMs)) {
              guest.lastSeenAtMs = Math.max(guest.lastSeenAtMs, st.guestLastSeenAtMs);
            }
            host.connected = this.isParticipantConnected(host);
            if (guest) {
              guest.connected = this.isParticipantConnected(guest);
            }
            const winnerSide: OnlineSide | 'draw' | null =
              matchRec.status === 'finished' || matchRec.status === 'abandoned'
                ? matchRec.winnerUserId === rec.hostUserId
                  ? 'home'
                  : matchRec.winnerUserId === rec.guestUserId
                    ? 'away'
                    : 'draw'
                : null;
            const abandonedBySide: OnlineSide | null =
              matchRec.abandonedByUserId === rec.hostUserId
                ? 'home'
                : matchRec.abandonedByUserId === rec.guestUserId
                  ? 'away'
                  : null;
            match = {
              matchId: matchRec.id,
              seed: matchRec.seed,
              rng: createSeededRng(`${matchRec.seed}:m:${dbMinute + 1}`),
              status: matchRec.status,
              liveState,
              homeClubSnapshot: homeClubSnap,
              awayClubSnapshot: awayClubSnap,
              awayKitOverride: (st.awayKitOverride as OnlineKitColors | null) ?? null,
              startedAt: matchRec.startedAt,
              finishedAt: matchRec.finishedAt,
              halftimeEndsAtMs:
                typeof st.halftimeEndsAtMs === 'number' ? st.halftimeEndsAtMs : null,
              lastTickAtMs:
                typeof st.lastTickAtMs === 'number'
                  ? st.lastTickAtMs
                  : Date.parse(matchRec.updatedAt) || Date.now(),
              winnerSide,
              winnerUserId: matchRec.winnerUserId,
              abandonedBySide,
              outcomeType: matchRec.outcomeType,
              tickTimer: existingTickTimer,
              halftimeTimer: existingHalftimeTimer,
              persistedEventCount:
                typeof st.persistedEventCount === 'number'
                  ? st.persistedEventCount
                  : liveState.eventos.length,
            };
          }
        }
      }
    }

    const room: InternalRoom = {
      roomId: rec.id,
      code: rec.code,
      visibility: rec.visibility,
      status: match ? match.status : rec.status,
      speedPreset: rec.speedPreset,
      createdAtMs,
      expiresAtMs,
      finishedAtMs:
        match?.finishedAt
          ? Date.parse(match.finishedAt) || Date.now()
          : existing?.finishedAtMs ?? null,
      host,
      guest,
      match,
      rematchOfMatchId: rec.rematchOfMatchId,
      rematchRoomCode: existing?.rematchRoomCode ?? null,
      rematchRequestedBy: existing?.rematchRequestedBy ?? new Set<OnlineSide>(),
    };

    this.roomsByCode.set(room.code, room);
    return room;
  }

  private async hydrateRoomStateByCode(
    code: string,
    userClient?: SupabaseClient | null,
    forceRefresh = false
  ): Promise<{
    room: InternalRoom | null;
    dbError?: boolean;
    errorCode?: OnlineRoomErrorCode;
    error?: string;
    dbNow?: string;
    meta?: DbLoadResult<PersistedChallengeRecord>['meta'];
  }> {
    const existing = this.roomsByCode.get(code);
    const hasLiveSockets = Boolean(
      existing && (existing.host.sockets.size > 0 || (existing.guest?.sockets.size ?? 0) > 0)
    );
    const shouldQueryDb =
      this.store.hasDatabaseConfigured() &&
      (!existing || (forceRefresh && (this.isServerlessRuntime() || !hasLiveSockets)));

    if (!shouldQueryDb) {
      return { room: existing ?? null };
    }

    const res = await this.store.loadChallengeStateByCode(code, userClient);
    if (res.dbError) {
      // Erro transitório de banco/rede: nunca trata como 404/expirada!
      return {
        room: existing ?? null,
        dbError: true,
        errorCode: res.errorCode ?? 'DB_ERROR',
        error: res.error,
        dbNow: res.dbNow,
      };
    }

    if (!res.data) {
      if (existing && (res.errorCode === 'ROOM_NOT_FOUND' || !res.errorCode)) {
        // Banco confirmou que a sala não existe mais lá; remove cache stale
        return {
          room: null,
          errorCode: res.errorCode ?? 'ROOM_NOT_FOUND',
          error: res.error,
          dbNow: res.dbNow,
          meta: res.meta,
        };
      }
      return {
        room: existing ?? null,
        errorCode: res.errorCode,
        error: res.error,
        dbNow: res.dbNow,
        meta: res.meta,
      };
    }

    const rec = res.data;
    let matchRec: PersistedMatchRecord | null = null;
    if (
      rec.matchId ||
      rec.status === 'live' ||
      rec.status === 'halftime' ||
      rec.status === 'finished' ||
      rec.status === 'abandoned'
    ) {
      matchRec = rec.matchId
        ? await this.store.loadMatchById(rec.matchId, userClient)
        : await this.store.loadMatchByChallengeId(rec.id, userClient);
    }

    const hydrated = this.hydrateRoomFromRecord(rec, matchRec);
    if (res.dbNow) {
      hydrated.dbNowIso = res.dbNow;
    }
    return { room: hydrated, dbNow: res.dbNow };
  }

  private async hydrateRoomByCode(
    code: string,
    userClient?: SupabaseClient | null,
    forceRefresh = false
  ): Promise<InternalRoom | null> {
    const res = await this.hydrateRoomStateByCode(code, userClient, forceRefresh);
    return res.room;
  }

  /**
   * Em ambientes serverless (ex.: Vercel) onde timers em memória encerram entre requisições,
   * avança determinísticamente os minutos decorridos no servidor ao consultar a sala.
   */
  private async advanceMatchIfStale(
    room: InternalRoom,
    userClient?: SupabaseClient | null
  ): Promise<void> {
    const m = room.match;
    if (!m || !room.guest) return;
    // Se um servidor stateful com tickTimer ativo já está rodando a partida, não interfere
    if (m.tickTimer && !this.isServerlessRuntime()) return;

    const now = Date.now();
    let changed = false;

    if (m.status === 'halftime') {
      const bothReady =
        (room.host.halftimeReady || room.host.aiTakeover) &&
        (room.guest.halftimeReady || room.guest.aiTakeover);
      if (bothReady || (m.halftimeEndsAtMs !== null && now >= m.halftimeEndsAtMs)) {
        m.status = 'live';
        room.status = 'live';
        m.halftimeEndsAtMs = null;
        room.host.halftimeReady = false;
        room.guest.halftimeReady = false;
        m.lastTickAtMs = now;
        changed = true;
      }
    }

    if (m.status === 'live') {
      const tickMs = this.getTickMs(room.speedPreset);
      const elapsed = now - m.lastTickAtMs;
      const stepsDue = Math.min(12, Math.floor(elapsed / tickMs));
      if (stepsDue > 0) {
        for (let i = 0; i < stepsDue; i++) {
          if (m.status !== 'live') break;
          this.stepMatchMinuteCore(room, false);
          changed = true;
        }
      }
    }

    if (changed) {
      if (
        m.status === 'halftime' ||
        m.status === 'finished' ||
        m.status === 'abandoned' ||
        room.status === 'live'
      ) {
        await this.persistChallenge(room, 'update', userClient);
      }
      await this.persistMatchSnapshot(room, userClient);
    }
  }

  private async cancelDanglingWaitingRoomsForUser(
    userId: string,
    userClient?: SupabaseClient | null,
    exceptCode?: string
  ): Promise<void> {
    if (this.store.hasDatabaseConfigured()) {
      const dbActive = await this.store.listActiveChallengesForUser(userId, userClient);
      for (const rec of dbActive) {
        if (
          rec.code !== exceptCode &&
          rec.hostUserId === userId &&
          rec.status === 'waiting' &&
          !rec.guestUserId
        ) {
          this.hydrateRoomFromRecord(rec, null);
        }
      }
    }

    let changedPublic = false;
    for (const room of this.roomsByCode.values()) {
      if (room.code === exceptCode) continue;
      if (room.host.userId === userId && room.status === 'waiting' && room.guest === null) {
        room.status = 'cancelled';
        room.finishedAtMs = Date.now();
        this.clearRoomTimers(room);
        logRoomLifecycle('room:cancelled', {
          code: room.code,
          status: room.status,
          visibility: room.visibility,
          createdAt: new Date(room.createdAtMs).toISOString(),
          expiresAt: new Date(room.expiresAtMs).toISOString(),
          reason: 'REPLACED_BY_INVITE_ACCEPT',
        });
        await this.persistChallenge(room, 'update', userClient);
        if (room.visibility === 'public') changedPublic = true;
      }
    }
    if (changedPublic) {
      this.broadcastOpenRooms();
    }
  }

  public async getProfileAndOverview(user: OnlineAuthUser): Promise<{
    profile: OnlineProfileStats;
    history: OnlineMatchHistoryEntry[];
    activeRooms: OnlineActiveRoomSummary[];
  }> {
    this.sweepExpiredRooms();
    const [{ profile, history }, dbActiveRooms] = await Promise.all([
      this.store.getProfileAndHistory(user.id, user.displayName, user.supabaseClient),
      this.store.listActiveChallengesForUser(user.id, user.supabaseClient),
    ]);

    const now = Date.now();
    const dbActiveCodes = new Set<string>();
    for (const rec of dbActiveRooms) {
      dbActiveCodes.add(rec.code);
      this.hydrateRoomFromRecord(rec, null);
    }

    const activeRooms: OnlineActiveRoomSummary[] = [];
    for (const room of this.roomsByCode.values()) {
      const isParticipant = room.host.userId === user.id || room.guest?.userId === user.id;
      if (!isParticipant) continue;

      const isActiveStatus =
        room.status === 'waiting' ||
        room.status === 'ready_check' ||
        room.status === 'live' ||
        room.status === 'halftime';
      if (!isActiveStatus) continue;

      // Exclui imediatamente salas expiradas do banner "Retomar sala ativa"
      if ((room.status === 'waiting' || room.status === 'ready_check') && room.expiresAtMs <= now) {
        room.status = 'expired';
        room.finishedAtMs = now;
        void this.persistChallenge(room, 'update', user.supabaseClient);
        continue;
      }

      // Se o banco está configurado e não retornou mais a sala em status ativo, não exibe sala fantasma no banner
      if (this.store.hasDatabaseConfigured() && !dbActiveCodes.has(room.code)) {
        continue;
      }

      activeRooms.push({
        code: room.code,
        visibility: room.visibility,
        status: room.status,
        speedPreset: room.speedPreset,
        hostManagerName:
          room.host.frozenSnapshot?.managerName ??
          room.host.draftSnapshot?.managerName ??
          room.host.managerName,
        hostClubName:
          room.host.frozenSnapshot?.club.nome ?? room.host.draftSnapshot?.club.nome ?? null,
        guestManagerName: room.guest
          ? room.guest.frozenSnapshot?.managerName ??
            room.guest.draftSnapshot?.managerName ??
            room.guest.managerName
          : null,
        guestClubName: room.guest
          ? room.guest.frozenSnapshot?.club.nome ?? room.guest.draftSnapshot?.club.nome ?? null
          : null,
        expiresAt: new Date(room.expiresAtMs).toISOString(),
        createdAt: new Date(room.createdAtMs).toISOString(),
      });
    }
    activeRooms.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const dir = this.ensureUserDirectoryRecord(user.id, user.displayName);
    profile.invitePrivacy = dir.invitePrivacy;

    return { profile, history, activeRooms };
  }

  public async createChallenge(
    user: OnlineAuthUser,
    body: unknown
  ): Promise<ActionResult<OnlineRoomView>> {
    this.sweepExpiredRooms();
    const forbidden = detectForbiddenMatchFields(body);
    if (forbidden) {
      return { ok: false, statusCode: 400, error: forbidden };
    }

    if (this.countUserActiveRooms(user.id) >= MAX_ACTIVE_CHALLENGES_PER_USER) {
      return {
        ok: false,
        statusCode: 429,
        error: `Você já tem ${MAX_ACTIVE_CHALLENGES_PER_USER} desafios ativos. Cancele ou conclua uma sala antes de criar outra.`,
      };
    }

    const payload = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const speedPreset = sanitizeSpeedPreset(payload.speedPreset);
    const visibility: OnlineRoomVisibility =
      payload.visibility === 'public' ? 'public' : 'private';

    let initialSnapshot: OnlineTeamSnapshot | null = null;
    if (payload.teamSnapshot !== undefined && payload.teamSnapshot !== null) {
      const checked = validateAndFreezeTeamSnapshot(payload.teamSnapshot, user.displayName);
      if (!checked.ok) {
        return { ok: false, statusCode: 400, error: checked.error };
      }
      initialSnapshot = checked.data!;
    }

    // Remove da fila de pareamento caso o usuário abra uma sala manualmente
    this.queueEntries.delete(user.id);

    const now = Date.now();
    const ttlMs = this.timing.challengeTtlMs ?? CHALLENGE_TTL_MS;
    const roomId = crypto.randomUUID();
    const code = this.generateUniqueCode();
    const host = this.createParticipant(user, 'home');
    host.draftSnapshot = initialSnapshot;

    const room: InternalRoom = {
      roomId,
      code,
      visibility,
      status: 'waiting',
      speedPreset,
      createdAtMs: now,
      expiresAtMs: now + ttlMs,
      finishedAtMs: null,
      host,
      guest: null,
      match: null,
      rematchOfMatchId: null,
      rematchRoomCode: null,
      rematchRequestedBy: new Set<OnlineSide>(),
    };

    this.roomsByCode.set(code, room);
    this.updateUserDirectoryFromSnapshot(user.id, user.displayName, initialSnapshot);
    const [, persistRes] = await Promise.all([
      this.store.syncProfileIdentity(
        user.id,
        initialSnapshot?.managerName || user.displayName,
        initialSnapshot?.club.id ?? null,
        initialSnapshot?.club.nome ?? null,
        user.supabaseClient,
        initialSnapshot
          ? {
              clubSnapshot: initialSnapshot.club,
              overallXI: computeOverallXI(initialSnapshot),
            }
          : undefined
      ),
      this.persistChallenge(room, 'upsert', user.supabaseClient),
    ]);

    // Nunca retorna 201 OK para sala fantasma que não foi persistida no banco!
    if (this.store.hasDatabaseConfigured() && !persistRes.ok) {
      this.roomsByCode.delete(code);
      const errInfo = describeRoomError(
        persistRes.errorCode ?? 'DB_ERROR',
        persistRes.error && persistRes.error.includes('supabase/schema.sql')
          ? persistRes.error
          : 'Não foi possível salvar a sala no servidor online. Verifique sua conexão e tente novamente.'
      );
      logRoomLifecycle('room:create_failed', {
        code,
        visibility,
        errorCode: errInfo.errorCode,
        reason: persistRes.error,
      });
      return { ok: false, ...errInfo };
    }

    this.roomsByCode.set(code, room);
    logRoomLifecycle('room:created', {
      code: room.code,
      status: room.status,
      visibility: room.visibility,
      createdAt: new Date(room.createdAtMs).toISOString(),
      expiresAt: new Date(room.expiresAtMs).toISOString(),
      serverNow: room.dbNowIso ?? new Date().toISOString(),
    });
    if (visibility === 'public') {
      this.broadcastOpenRooms();
    }

    return { ok: true, statusCode: 201, data: this.buildRoomView(room, user.id) };
  }

  public async joinChallenge(
    user: OnlineAuthUser,
    rawCode: unknown,
    body?: unknown
  ): Promise<ActionResult<OnlineRoomView>> {
    this.sweepExpiredRooms();
    const forbidden = detectForbiddenMatchFields(body);
    if (forbidden) {
      return { ok: false, statusCode: 400, errorCode: 'VALIDATION_ERROR', error: forbidden };
    }

    const code = sanitizeRoomCode(rawCode);
    if (!code) {
      return { ok: false, ...describeRoomError('INVALID_CODE') };
    }

    const payload = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    let initialSnapshot: OnlineTeamSnapshot | null = null;
    if (payload.teamSnapshot !== undefined && payload.teamSnapshot !== null) {
      const checked = validateAndFreezeTeamSnapshot(payload.teamSnapshot, user.displayName);
      if (!checked.ok) {
        return { ok: false, statusCode: 400, errorCode: 'VALIDATION_ERROR', error: checked.error };
      }
      initialSnapshot = checked.data!;
    }

    // Caminho autoritativo atômico no PostgreSQL (resolve salas privadas + concorrência + relógio do banco)
    if (this.store.hasDatabaseConfigured()) {
      const joinRes = await this.store.joinChallengeAtomicInDb(
        code,
        user.id,
        initialSnapshot,
        user.supabaseClient
      );

      if (!joinRes.ok) {
        const errInfo = describeRoomError(joinRes.errorCode ?? 'DB_ERROR', joinRes.error);
        logRoomLifecycle('room:join_rejected', {
          code,
          errorCode: errInfo.errorCode,
          reason: joinRes.error,
          serverNow: joinRes.dbNow ?? new Date().toISOString(),
        });
        return { ok: false, ...errInfo };
      }

      if (joinRes.record) {
        let matchRec: PersistedMatchRecord | null = null;
        if (
          joinRes.record.matchId ||
          joinRes.record.status === 'live' ||
          joinRes.record.status === 'halftime' ||
          joinRes.record.status === 'finished' ||
          joinRes.record.status === 'abandoned'
        ) {
          matchRec = joinRes.record.matchId
            ? await this.store.loadMatchById(joinRes.record.matchId, user.supabaseClient)
            : await this.store.loadMatchByChallengeId(joinRes.record.id, user.supabaseClient);
        }

        const room = this.hydrateRoomFromRecord(joinRes.record, matchRec);
        if (joinRes.dbNow) room.dbNowIso = joinRes.dbNow;
        const participant = this.getParticipantByUserId(room, user.id);
        if (participant) {
          participant.supabaseClient = user.supabaseClient ?? participant.supabaseClient;
        }
        this.queueEntries.delete(user.id);
        this.updateUserDirectoryFromSnapshot(user.id, user.displayName, initialSnapshot);

        if (!joinRes.alreadyParticipant) {
          await this.store.syncProfileIdentity(
            user.id,
            initialSnapshot?.managerName || user.displayName,
            initialSnapshot?.club.id ?? null,
            initialSnapshot?.club.nome ?? null,
            user.supabaseClient,
            initialSnapshot
              ? {
                  clubSnapshot: initialSnapshot.club,
                  overallXI: computeOverallXI(initialSnapshot),
                }
              : undefined
          );
          this.broadcastRoomState(room);
          this.broadcastNotice(room, `${user.displayName} entrou na sala do amistoso!`, 'success');
          if (room.visibility === 'public') {
            this.broadcastOpenRooms();
          }
          logRoomLifecycle('room:guest_joined', {
            code: room.code,
            status: room.status,
            visibility: room.visibility,
            createdAt: new Date(room.createdAtMs).toISOString(),
            expiresAt: new Date(room.expiresAtMs).toISOString(),
            serverNow: room.dbNowIso ?? new Date().toISOString(),
          });
        }

        return { ok: true, statusCode: 200, data: this.buildRoomView(room, user.id) };
      }
    }

    // Modo memória local (sem Supabase configurado)
    const state = await this.hydrateRoomStateByCode(code, user.supabaseClient, true);
    if (state.dbError) {
      return { ok: false, ...describeRoomError(state.errorCode ?? 'DB_ERROR', state.error) };
    }
    const room = state.room;
    if (!room) {
      return { ok: false, ...describeRoomError(state.errorCode ?? 'ROOM_NOT_FOUND') };
    }

    if (room.status === 'expired' || ((room.status === 'waiting' || room.status === 'ready_check') && room.expiresAtMs <= Date.now())) {
      room.status = 'expired';
      return { ok: false, ...describeRoomError('ROOM_EXPIRED') };
    }
    if (room.status === 'cancelled') {
      return { ok: false, ...describeRoomError('ROOM_CANCELLED') };
    }

    const existingParticipant = this.getParticipantByUserId(room, user.id);
    if (existingParticipant) {
      existingParticipant.supabaseClient = user.supabaseClient ?? existingParticipant.supabaseClient;
      return { ok: true, statusCode: 200, data: this.buildRoomView(room, user.id) };
    }

    if (room.guest) {
      return { ok: false, ...describeRoomError('ROOM_FULL') };
    }

    if (room.status !== 'waiting' && room.status !== 'ready_check') {
      return { ok: false, ...describeRoomError('ROOM_STARTED') };
    }

    if (this.countUserActiveRooms(user.id) >= MAX_ACTIVE_CHALLENGES_PER_USER) {
      return {
        ok: false,
        statusCode: 429,
        errorCode: 'RATE_LIMITED',
        error: `Você já tem ${MAX_ACTIVE_CHALLENGES_PER_USER} salas ativas. Encerre uma antes de aceitar outro desafio.`,
      };
    }

    if (this.isBlockedBetween(room.host.userId, user.id)) {
      return { ok: false, ...describeRoomError('FORBIDDEN', 'Esta sala não está disponível para sua conta.') };
    }

    this.queueEntries.delete(user.id);
    const guest = this.createParticipant(user, 'away');
    guest.draftSnapshot = initialSnapshot;
    room.guest = guest;
    room.status = 'ready_check';

    this.updateUserDirectoryFromSnapshot(user.id, user.displayName, initialSnapshot);
    this.broadcastRoomState(room);
    this.broadcastNotice(room, `${guest.managerName} entrou na sala do amistoso!`, 'success');
    if (room.visibility === 'public') {
      this.broadcastOpenRooms();
    }

    return { ok: true, statusCode: 200, data: this.buildRoomView(room, user.id) };
  }

  public async getRoomForUser(
    user: OnlineAuthUser,
    rawCode: unknown
  ): Promise<ActionResult<OnlineRoomView>> {
    this.sweepExpiredRooms();
    const code = sanitizeRoomCode(rawCode);
    if (!code) {
      return { ok: false, ...describeRoomError('INVALID_CODE') };
    }
    const state = await this.hydrateRoomStateByCode(code, user.supabaseClient, true);
    if (state.dbError) {
      // Erro transitório de banco/conexão -> 503 (cliente mostra "reconectando", NÃO expulsa o mandante!)
      return {
        ok: false,
        ...describeRoomError(state.errorCode ?? 'DB_ERROR', state.error),
      };
    }
    const room = state.room;
    if (!room) {
      const codeToReturn: OnlineRoomErrorCode = state.errorCode ?? 'ROOM_NOT_FOUND';
      return { ok: false, ...describeRoomError(codeToReturn, state.error) };
    }
    const participant = this.getParticipantByUserId(room, user.id);
    if (!participant) {
      if (room.status === 'expired') return { ok: false, ...describeRoomError('ROOM_EXPIRED') };
      if (room.status === 'cancelled') return { ok: false, ...describeRoomError('ROOM_CANCELLED') };
      if (room.guest) return { ok: false, ...describeRoomError('ROOM_FULL') };
      if (room.status !== 'waiting' && room.status !== 'ready_check') {
        return { ok: false, ...describeRoomError('ROOM_STARTED') };
      }
      return {
        ok: false,
        statusCode: 403,
        errorCode: 'FORBIDDEN',
        error: 'Você não participa desta sala. Entre pelo convite para participar.',
      };
    }
    participant.supabaseClient = user.supabaseClient ?? participant.supabaseClient;
    this.touchParticipantSeen(participant);
    await this.advanceMatchIfStale(room, user.supabaseClient);
    return { ok: true, statusCode: 200, data: this.buildRoomView(room, user.id) };
  }

  /**
   * Seleciona/atualiza o time escolhido da carreira antes de marcar "Pronto".
   */
  public async selectTeamSnapshot(
    user: OnlineAuthUser,
    rawCode: unknown,
    body: unknown
  ): Promise<ActionResult<OnlineRoomView>> {
    const forbidden = detectForbiddenMatchFields(body);
    if (forbidden) {
      return { ok: false, statusCode: 400, error: forbidden };
    }
    const code = sanitizeRoomCode(rawCode);
    if (!code) return { ok: false, statusCode: 400, error: 'Código de sala inválido.' };
    const room = await this.hydrateRoomByCode(code, user.supabaseClient, true);
    if (!room) return { ok: false, statusCode: 404, error: 'Sala não encontrada.' };

    const participant = this.getParticipantByUserId(room, user.id);
    if (!participant) {
      return { ok: false, statusCode: 403, error: 'Apenas participantes podem escolher time nesta sala.' };
    }
    if (room.status !== 'waiting' && room.status !== 'ready_check') {
      return {
        ok: false,
        statusCode: 409,
        error: 'A foto do time já foi congelada para a partida.',
      };
    }

    const payload = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const validated = validateAndFreezeTeamSnapshot(
      payload.teamSnapshot ?? payload,
      user.displayName
    );
    if (!validated.ok || !validated.data) {
      return { ok: false, statusCode: 400, error: validated.error };
    }

    // Se a carreira existir no Supabase, confirma integridade básica dos IDs do clube/jogadores
    const authoritativeCareer = await this.store.loadAuthoritativeCareerSave(
      user.id,
      validated.data.careerId,
      user.supabaseClient
    );
    if (authoritativeCareer) {
      const integrityError = this.verifySnapshotAgainstCloudCareer(
        validated.data,
        authoritativeCareer
      );
      if (integrityError) {
        return { ok: false, statusCode: 400, error: integrityError };
      }
    }

    participant.draftSnapshot = validated.data;
    participant.managerName = validated.data.managerName;
    this.touchParticipantSeen(participant);
    // Ao alterar time/escalação, desmarca pronto para o adversário ver a atualização
    participant.ready = false;
    participant.frozenSnapshot = null;

    const [, persistRes] = await Promise.all([
      this.store.syncProfileIdentity(
        user.id,
        validated.data.managerName,
        validated.data.club.id,
        validated.data.club.nome,
        user.supabaseClient,
        {
          clubSnapshot: validated.data.club,
          overallXI: computeOverallXI(validated.data),
        }
      ),
      this.persistChallenge(room, 'update', user.supabaseClient),
    ]);
    if (this.store.hasDatabaseConfigured() && !persistRes.ok) {
      return {
        ok: false,
        ...describeRoomError(
          persistRes.errorCode ?? 'DB_ERROR',
          'Não foi possível salvar sua tática no servidor. Tente novamente.'
        ),
      };
    }
    this.broadcastRoomState(room);

    return { ok: true, statusCode: 200, data: this.buildRoomView(room, user.id) };
  }

  /**
   * Anti-trapaça contra manipulação do snapshot: quando a carreira existe salva no Supabase,
   * valida que o clube e os jogadores realmente pertencem ao elenco da carreira salva do usuário.
   */
  private verifySnapshotAgainstCloudCareer(
    snapshot: OnlineTeamSnapshot,
    careerSave: Record<string, unknown>
  ): string | null {
    const clubIdUsuario = careerSave.clubIdUsuario;
    if (typeof clubIdUsuario === 'string' && clubIdUsuario !== snapshot.club.id) {
      return 'O clube enviado não corresponde ao clube comandado na carreira selecionada.';
    }
    const jogadores = careerSave.jogadores;
    if (Array.isArray(jogadores) && jogadores.length >= 11) {
      const validClubPlayers = new Map<string, number>();
      for (const raw of jogadores) {
        if (!raw || typeof raw !== 'object') continue;
        const p = raw as Record<string, unknown>;
        if (p.clubId === snapshot.club.id && typeof p.id === 'string') {
          validClubPlayers.set(p.id, Number(p.overall) || 70);
        }
      }
      if (validClubPlayers.size >= 11) {
        for (const player of snapshot.players) {
          const officialOvr = validClubPlayers.get(player.id);
          if (officialOvr === undefined) {
            return `Jogador inválido detectado (${player.nome}): não pertence ao elenco da carreira salva.`;
          }
          // Bloqueia inflação artificial de atributos (tolerância de 3 pts por treino recente não salvo)
          if (player.overall > officialOvr + 3) {
            return `Overall adulterado detectado para ${player.nome}. Salve sua carreira antes de iniciar o amistoso.`;
          }
        }
      }
    }
    return null;
  }

  /**
   * Marca ou desmarca "Pronto". Ao marcar Pronto, congela uma foto imutável do time no servidor.
   * Quando os dois técnicos estiverem Prontos, o servidor inicia o jogo imediatamente!
   */
  public async setReady(
    user: OnlineAuthUser,
    rawCode: unknown,
    body: unknown
  ): Promise<ActionResult<OnlineRoomView>> {
    const forbidden = detectForbiddenMatchFields(body);
    if (forbidden) {
      return { ok: false, statusCode: 400, error: forbidden };
    }
    const code = sanitizeRoomCode(rawCode);
    if (!code) return { ok: false, statusCode: 400, error: 'Código de sala inválido.' };
    const room = await this.hydrateRoomByCode(code, user.supabaseClient, true);
    if (!room) return { ok: false, statusCode: 404, error: 'Sala não encontrada.' };

    const participant = this.getParticipantByUserId(room, user.id);
    if (!participant) {
      return { ok: false, statusCode: 403, error: 'Você não participa desta sala.' };
    }
    participant.supabaseClient = user.supabaseClient ?? participant.supabaseClient;
    this.touchParticipantSeen(participant);
    if (room.status !== 'waiting' && room.status !== 'ready_check') {
      return { ok: false, statusCode: 409, error: 'A partida já foi iniciada.' };
    }

    const payload = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const wantReady = Boolean(payload.ready);

    if (!wantReady) {
      participant.ready = false;
      participant.frozenSnapshot = null;
      await this.persistChallenge(room, 'update', user.supabaseClient);
      this.broadcastRoomState(room);
      return { ok: true, statusCode: 200, data: this.buildRoomView(room, user.id) };
    }

    // Se enviou teamSnapshot junto com ready=true, valida e congela agora
    let snapshotToFreeze = participant.draftSnapshot;
    if (payload.teamSnapshot !== undefined && payload.teamSnapshot !== null) {
      const checked = validateAndFreezeTeamSnapshot(payload.teamSnapshot, user.displayName);
      if (!checked.ok || !checked.data) {
        return { ok: false, statusCode: 400, error: checked.error };
      }
      const authoritativeCareer = await this.store.loadAuthoritativeCareerSave(
        user.id,
        checked.data.careerId,
        user.supabaseClient
      );
      if (authoritativeCareer) {
        const integrityError = this.verifySnapshotAgainstCloudCareer(
          checked.data,
          authoritativeCareer
        );
        if (integrityError) {
          return { ok: false, statusCode: 400, error: integrityError };
        }
      }
      snapshotToFreeze = checked.data;
      participant.draftSnapshot = checked.data;
    }

    if (!snapshotToFreeze) {
      return {
        ok: false,
        statusCode: 400,
        error: 'Selecione o time da sua carreira antes de marcar Pronto.',
      };
    }

    // Congela cópia profunda imutável no servidor
    participant.frozenSnapshot = structuredClone({
      ...snapshotToFreeze,
      frozenAt: new Date().toISOString(),
    });
    participant.managerName = participant.frozenSnapshot.managerName;
    participant.ready = true;

    // Se os dois técnicos estiverem prontos, apita o início da partida!
    if (
      room.guest &&
      room.host.ready &&
      room.host.frozenSnapshot &&
      room.guest.ready &&
      room.guest.frozenSnapshot
    ) {
      const started = await this.startAuthoritativeMatch(room, user.supabaseClient);
      if (!started) {
        participant.ready = false;
        participant.frozenSnapshot = null;
        return {
          ok: false,
          ...describeRoomError(
            'DB_ERROR',
            'Não foi possível iniciar a partida no servidor. Tente novamente.'
          ),
        };
      }
    } else {
      const persistRes = await this.persistChallenge(room, 'update', user.supabaseClient);
      if (this.store.hasDatabaseConfigured() && !persistRes.ok) {
        participant.ready = false;
        participant.frozenSnapshot = null;
        return {
          ok: false,
          ...describeRoomError(
            persistRes.errorCode ?? 'DB_ERROR',
            'Não foi possível confirmar Pronto no servidor agora. Tente novamente.'
          ),
        };
      }
      logRoomLifecycle('room:participant_ready', {
        code: room.code,
        status: room.status,
        visibility: room.visibility,
        createdAt: new Date(room.createdAtMs).toISOString(),
        expiresAt: new Date(room.expiresAtMs).toISOString(),
        serverNow: room.dbNowIso ?? new Date().toISOString(),
        hostReady: room.host.ready,
        guestReady: room.guest?.ready ?? false,
      });
      this.broadcastRoomState(room);
      this.broadcastNotice(
        room,
        `${participant.frozenSnapshot.club.nome} está pronto!`,
        'info'
      );
    }

    return { ok: true, statusCode: 200, data: this.buildRoomView(room, user.id) };
  }

  private async startAuthoritativeMatch(
    room: InternalRoom,
    preferredClient?: SupabaseClient | null
  ): Promise<boolean> {
    if (!room.guest || !room.host.frozenSnapshot || !room.guest.frozenSnapshot) return false;
    if (room.match) return true;

    const matchId = crypto.randomUUID();
    const seed = `${matchId}:${crypto.randomBytes(8).toString('hex')}`;
    const rng = createSeededRng(`${seed}:m:1`);
    const liveState = createOnlineFriendlyLiveMatchState(
      matchId,
      room.host.frozenSnapshot,
      room.guest.frozenSnapshot
    );
    const awayKitOverride = resolveAwayKitConflict(
      room.host.frozenSnapshot.club,
      room.guest.frozenSnapshot.club
    );

    const nowMs = Date.now();
    const isServerless = this.isServerlessRuntime();
    room.host.halftimeReady = false;
    room.guest.halftimeReady = false;
    // Garante que nenhum técnico começa com IA assumindo no minuto 0 (mesmo usando HTTP polling sem WebSocket)
    this.touchParticipantSeen(room.host);
    this.touchParticipantSeen(room.guest);
    room.host.lastSeenAtMs = nowMs;
    room.guest.lastSeenAtMs = nowMs;

    room.match = {
      matchId,
      seed,
      rng,
      status: 'live',
      liveState,
      homeClubSnapshot: room.host.frozenSnapshot.club,
      awayClubSnapshot: room.guest.frozenSnapshot.club,
      awayKitOverride,
      startedAt: new Date(nowMs).toISOString(),
      finishedAt: null,
      halftimeEndsAtMs: null,
      lastTickAtMs: nowMs,
      winnerSide: null,
      winnerUserId: null,
      abandonedBySide: null,
      outcomeType: null,
      tickTimer: null,
      halftimeTimer: null,
      persistedEventCount: 0,
    };
    room.status = 'live';

    // Persiste online_matches ANTES de marcar online_challenges como 'live'
    // para evitar que o polling leia status='live' com match=null.
    const matchSaved = await this.persistMatchSnapshot(room, preferredClient);
    if (this.store.hasDatabaseConfigured() && !matchSaved) {
      room.match = null;
      room.status = 'ready_check';
      return false;
    }

    const challengeRes = await this.persistChallenge(room, 'update', preferredClient);
    if (this.store.hasDatabaseConfigured() && !challengeRes.ok) {
      room.match = null;
      room.status = 'ready_check';
      return false;
    }

    this.broadcastRoomState(room);
    this.broadcastNotice(
      room,
      `Bola rolando! ${liveState.home.clubNome} x ${liveState.away.clubNome}`,
      'success'
    );

    if (!isServerless) {
      this.startMatchTicker(room);
    }
    return true;
  }

  private startMatchTicker(room: InternalRoom): void {
    const m = room.match;
    if (!m || m.status !== 'live') return;
    if (m.tickTimer) {
      clearInterval(m.tickTimer);
      m.tickTimer = null;
    }

    const tickMs = this.getTickMs(room.speedPreset);
    m.tickTimer = setInterval(() => {
      this.runServerMatchTick(room);
    }, tickMs);
    m.tickTimer.unref?.();
  }

  private stepMatchMinuteCore(room: InternalRoom, scheduleTimersAndPersist: boolean): void {
    const m = room.match;
    if (!m || m.status !== 'live' || !room.guest) return;

    const homeRep = m.homeClubSnapshot.reputacao;
    const awayRep = m.awayClubSnapshot.reputacao;
    const nextMinute = m.liveState.minuto + 1;
    const minuteRng = createSeededRng(`${m.seed}:m:${nextMinute}`);

    m.liveState = simulateNextMinute(m.liveState, homeRep, awayRep, undefined, {
      rng: minuteRng,
      aiControlledSides: {
        home: room.host.aiTakeover,
        away: room.guest.aiTakeover,
      },
      isOnlineFriendly: true,
    });
    m.lastTickAtMs = Date.now();

    // Intervalo aos 45' com pausa curta configurável
    if (m.liveState.minuto === 45 && !m.liveState.finalizado) {
      if (m.tickTimer) {
        clearInterval(m.tickTimer);
        m.tickTimer = null;
      }
      const halftimeMs = this.getHalftimeMs(room.speedPreset);
      m.status = 'halftime';
      room.status = 'halftime';
      room.host.halftimeReady = false;
      room.guest.halftimeReady = false;
      m.halftimeEndsAtMs = Date.now() + halftimeMs;

      if (scheduleTimersAndPersist) {
        m.halftimeTimer = setTimeout(() => {
          this.resumeSecondHalf(room, 'Intervalo encerrado — bola rolando no 2º tempo!');
        }, halftimeMs);
        m.halftimeTimer.unref?.();

        void this.persistMatchSnapshot(room);
        this.broadcastRoomState(room);
      }
      return;
    }

    // Fim de jogo aos 90'
    if (m.liveState.finalizado || m.liveState.minuto >= 90) {
      this.finalizeMatch(room, 'normal', null);
      return;
    }

    if (scheduleTimersAndPersist) {
      // Persiste a cada 5 minutos ou quando houve novo evento importante
      if (m.liveState.eventos.length > m.persistedEventCount || m.liveState.minuto % 5 === 0) {
        void this.persistMatchSnapshot(room);
      }
      this.broadcastRoomState(room);
    }
  }

  private runServerMatchTick(room: InternalRoom): void {
    this.stepMatchMinuteCore(room, true);
  }

  private resumeSecondHalf(room: InternalRoom, noticeText: string): void {
    const m = room.match;
    if (!m || m.status !== 'halftime') return;
    if (m.halftimeTimer) {
      clearTimeout(m.halftimeTimer);
      m.halftimeTimer = null;
    }
    m.status = 'live';
    room.status = 'live';
    m.halftimeEndsAtMs = null;
    m.lastTickAtMs = Date.now();
    room.host.halftimeReady = false;
    room.guest && (room.guest.halftimeReady = false);

    void this.persistMatchSnapshot(room);
    this.broadcastRoomState(room);
    this.broadcastNotice(room, noticeText, 'info');
    if (!this.isServerlessRuntime()) {
      this.startMatchTicker(room);
    }
  }

  private finalizeMatch(
    room: InternalRoom,
    outcomeType: 'normal' | 'abandonment',
    abandonedBySide: OnlineSide | null
  ): void {
    const m = room.match;
    if (!m || !room.guest) return;
    if (m.status === 'finished' || m.status === 'abandoned') return;

    this.clearRoomTimers(room);
    m.liveState.finalizado = true;
    m.finishedAt = new Date().toISOString();
    m.halftimeEndsAtMs = null;
    m.outcomeType = outcomeType;
    m.abandonedBySide = abandonedBySide;

    if (outcomeType === 'abandonment' && abandonedBySide) {
      m.status = 'abandoned';
      room.status = 'abandoned';
      const winnerSide: OnlineSide = abandonedBySide === 'home' ? 'away' : 'home';
      m.winnerSide = winnerSide;
      m.winnerUserId = winnerSide === 'home' ? room.host.userId : room.guest.userId;
      const abandonedTeam = abandonedBySide === 'home' ? m.liveState.home : m.liveState.away;
      const winnerTeam = winnerSide === 'home' ? m.liveState.home : m.liveState.away;

      m.liveState.eventos = [
        ...m.liveState.eventos,
        {
          id: `ev-abandon-${m.liveState.minuto}-${m.liveState.eventos.length}`,
          minuto: Math.max(1, m.liveState.minuto),
          tipo: 'MARCO',
          clubId: winnerTeam.clubId,
          playerId: winnerTeam.clubId,
          playerNome: winnerTeam.clubNome,
          descricao: `Partida encerrada por abandono: ${abandonedTeam.clubNome} não reconectou dentro do prazo. Vitória declarada para ${winnerTeam.clubNome}!`,
        },
      ];
    } else {
      m.status = 'finished';
      room.status = 'finished';
      if (m.liveState.homeGols > m.liveState.awayGols) {
        m.winnerSide = 'home';
        m.winnerUserId = room.host.userId;
      } else if (m.liveState.awayGols > m.liveState.homeGols) {
        m.winnerSide = 'away';
        m.winnerUserId = room.guest.userId;
      } else {
        m.winnerSide = 'draw';
        m.winnerUserId = null;
      }
    }

    room.finishedAtMs = Date.now();

    const historyEntry: OnlineMatchHistoryEntry = {
      id: crypto.randomUUID(),
      matchId: m.matchId,
      hostUserId: room.host.userId,
      guestUserId: room.guest.userId,
      hostManagerName: room.host.frozenSnapshot?.managerName || room.host.managerName,
      guestManagerName: room.guest.frozenSnapshot?.managerName || room.guest.managerName,
      hostClubId: m.homeClubSnapshot.id,
      hostClubName: m.homeClubSnapshot.nome,
      guestClubId: m.awayClubSnapshot.id,
      guestClubName: m.awayClubSnapshot.nome,
      homeGoals: m.liveState.homeGols,
      awayGoals: m.liveState.awayGols,
      winnerUserId: m.winnerUserId,
      outcomeType,
      playedAt: m.finishedAt,
    };

    void this.persistChallenge(room, 'update');
    void this.persistMatchSnapshot(room);
    void this.store.recordMatchResultOnce(
      historyEntry,
      room.host.supabaseClient ?? room.guest.supabaseClient ?? null
    );

    this.broadcastRoomState(room);
  }

  /**
   * Intenção do cliente: ajuste tático (formação, mentalidade, passe, marcação).
   * Validado no servidor e aplicado imediatamente para o próximo lance.
   */
  public async applyTacticsIntent(
    user: OnlineAuthUser,
    rawCode: unknown,
    rawPatch: unknown
  ): Promise<ActionResult<OnlineRoomView>> {
    const code = sanitizeRoomCode(rawCode);
    if (!code) return { ok: false, statusCode: 400, error: 'Código de sala inválido.' };
    const room = await this.hydrateRoomByCode(code, user.supabaseClient, true);
    if (!room) return { ok: false, statusCode: 404, error: 'Sala não encontrada.' };

    const participant = this.getParticipantByUserId(room, user.id);
    if (!participant) {
      return { ok: false, statusCode: 403, error: 'Apenas participantes podem alterar a tática.' };
    }
    this.touchParticipantSeen(participant);

    await this.advanceMatchIfStale(room, user.supabaseClient);

    const m = room.match;
    if (!m || (m.status !== 'live' && m.status !== 'halftime')) {
      return { ok: false, statusCode: 409, error: 'A partida não está em andamento.' };
    }

    const validated = validateTacticsPatch(rawPatch);
    if (!validated.ok || !validated.data) {
      return { ok: false, statusCode: 400, error: validated.error };
    }

    const prevEventsLen = m.liveState.eventos.length;
    m.liveState = updateLiveTactics(m.liveState, participant.side, validated.data);

    await this.persistMatchSnapshot(room, user.supabaseClient);
    if (m.liveState.eventos.length > prevEventsLen || m.liveState.minuto === 0) {
      this.broadcastRoomState(room);
      const teamName = m.liveState[participant.side].clubNome;
      const t = m.liveState[participant.side].tatica;
      this.broadcastNotice(
        room,
        `${teamName} mudou a tática: ${t.formacao} · ${t.mentalidade}`,
        'info'
      );
    }

    return { ok: true, statusCode: 200, data: this.buildRoomView(room, user.id) };
  }

  /**
   * Intenção do cliente: substituição durante a partida.
   * Valida jogador em campo, reserva disponível, limite de 5 trocas e 3 janelas (intervalo livre).
   */
  public async applySubstitutionIntent(
    user: OnlineAuthUser,
    rawCode: unknown,
    body: unknown
  ): Promise<ActionResult<OnlineRoomView>> {
    const forbidden = detectForbiddenMatchFields(body);
    if (forbidden) {
      return { ok: false, statusCode: 400, error: forbidden };
    }
    const code = sanitizeRoomCode(rawCode);
    if (!code) return { ok: false, statusCode: 400, error: 'Código de sala inválido.' };
    const room = await this.hydrateRoomByCode(code, user.supabaseClient, true);
    if (!room) return { ok: false, statusCode: 404, error: 'Sala não encontrada.' };

    const participant = this.getParticipantByUserId(room, user.id);
    if (!participant) {
      return { ok: false, statusCode: 403, error: 'Apenas participantes podem substituir.' };
    }
    this.touchParticipantSeen(participant);

    await this.advanceMatchIfStale(room, user.supabaseClient);

    const m = room.match;
    if (!m || (m.status !== 'live' && m.status !== 'halftime')) {
      return { ok: false, statusCode: 409, error: 'A partida não está em andamento.' };
    }

    const payload = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const outPlayerId = typeof payload.outPlayerId === 'string' ? payload.outPlayerId.trim() : '';
    const inPlayerId = typeof payload.inPlayerId === 'string' ? payload.inPlayerId.trim() : '';
    if (!outPlayerId || !inPlayerId) {
      return { ok: false, statusCode: 400, error: 'Selecione quem sai e quem entra.' };
    }

    const availability = canMakeLiveSubstitution(m.liveState, participant.side);
    if (!availability.allowed) {
      return {
        ok: false,
        statusCode: 400,
        error: availability.reason || 'Substituição não permitida.',
      };
    }

    const team = m.liveState[participant.side];
    if (!team.onPitchIds.includes(outPlayerId)) {
      return {
        ok: false,
        statusCode: 400,
        error: 'O jogador escolhido para sair não está em campo no seu time.',
      };
    }
    if (!team.benchIds.includes(inPlayerId)) {
      return {
        ok: false,
        statusCode: 400,
        error: 'O jogador escolhido para entrar não está disponível no seu banco.',
      };
    }

    const outName = m.liveState.playersById[outPlayerId]?.nome ?? 'Jogador';
    const inName = m.liveState.playersById[inPlayerId]?.nome ?? 'Reserva';

    m.liveState = makeLiveSubstitution(m.liveState, participant.side, outPlayerId, inPlayerId);
    await this.persistMatchSnapshot(room, user.supabaseClient);
    this.broadcastRoomState(room);
    this.broadcastNotice(
      room,
      `${team.clubNome} substitui: sai ${outName}, entra ${inName}.`,
      'info'
    );

    return { ok: true, statusCode: 200, data: this.buildRoomView(room, user.id) };
  }

  /**
   * Intenção do cliente: marcar "Pronto" no intervalo para retomar o 2º tempo antes do fim da pausa.
   */
  public async markHalftimeReady(
    user: OnlineAuthUser,
    rawCode: unknown
  ): Promise<ActionResult<OnlineRoomView>> {
    const code = sanitizeRoomCode(rawCode);
    if (!code) return { ok: false, statusCode: 400, error: 'Código de sala inválido.' };
    const room = await this.hydrateRoomByCode(code, user.supabaseClient, true);
    if (!room) return { ok: false, statusCode: 404, error: 'Sala não encontrada.' };

    const participant = this.getParticipantByUserId(room, user.id);
    if (!participant) {
      return { ok: false, statusCode: 403, error: 'Você não participa desta sala.' };
    }
    this.touchParticipantSeen(participant);

    await this.advanceMatchIfStale(room, user.supabaseClient);

    const m = room.match;
    if (!m || m.status !== 'halftime') {
      return { ok: false, statusCode: 409, error: 'A partida não está no intervalo.' };
    }

    participant.halftimeReady = true;
    const hostReady = room.host.halftimeReady || room.host.aiTakeover;
    const guestReady = Boolean(room.guest && (room.guest.halftimeReady || room.guest.aiTakeover));

    if (hostReady && guestReady) {
      this.resumeSecondHalf(room, 'Os dois técnicos confirmaram — bola rolando no 2º tempo!');
      await Promise.all([
        this.persistChallenge(room, 'update', user.supabaseClient),
        this.persistMatchSnapshot(room, user.supabaseClient),
      ]);
    } else {
      await this.persistMatchSnapshot(room, user.supabaseClient);
      this.broadcastRoomState(room);
    }

    return { ok: true, statusCode: 200, data: this.buildRoomView(room, user.id) };
  }

  /**
   * Reações rápidas pré-definidas (sem chat livre nesta versão).
   */
  public async sendReaction(
    user: OnlineAuthUser,
    rawCode: unknown,
    rawReactionId: unknown
  ): Promise<ActionResult<OnlineReactionBroadcast>> {
    const code = sanitizeRoomCode(rawCode);
    if (!code) return { ok: false, statusCode: 400, error: 'Código de sala inválido.' };
    const room = await this.hydrateRoomByCode(code, user.supabaseClient, false);
    if (!room) return { ok: false, statusCode: 404, error: 'Sala não encontrada.' };

    const participant = this.getParticipantByUserId(room, user.id);
    if (!participant) {
      return { ok: false, statusCode: 403, error: 'Você não participa desta sala.' };
    }
    this.touchParticipantSeen(participant);

    const reactionId = validateReactionId(rawReactionId);
    if (!reactionId) {
      return { ok: false, statusCode: 400, error: 'Reação inválida.' };
    }

    const now = Date.now();
    if (now - participant.lastReactionAtMs < REACTION_COOLDOWN_MS) {
      return { ok: false, statusCode: 429, error: 'Aguarde um instante antes de reagir novamente.' };
    }
    participant.lastReactionAtMs = now;

    const meta = ONLINE_REACTIONS.find((r) => r.id === reactionId)!;
    const broadcast: OnlineReactionBroadcast = {
      id: `react-${now}-${participant.side}`,
      roomCode: room.code,
      side: participant.side,
      userId: participant.userId,
      managerName: participant.frozenSnapshot?.managerName || participant.managerName,
      reactionId,
      emoji: meta.emoji,
      label: meta.label,
      sentAt: new Date(now).toISOString(),
    };

    const msg: OnlineServerWsMessage = { type: 'match:reaction', reaction: broadcast };
    this.sendToParticipant(room.host, msg);
    this.sendToParticipant(room.guest, msg);

    return { ok: true, statusCode: 200, data: broadcast };
  }

  /**
   * Cria ou acessa uma sala de Revanche vinculada aos mesmos dois jogadores.
   */
  public async requestRematch(
    user: OnlineAuthUser,
    rawCode: unknown
  ): Promise<ActionResult<OnlineRoomView>> {
    const code = sanitizeRoomCode(rawCode);
    if (!code) return { ok: false, statusCode: 400, error: 'Código de sala inválido.' };
    const room = await this.hydrateRoomByCode(code, user.supabaseClient, false);
    if (!room || !room.guest) return { ok: false, statusCode: 404, error: 'Sala não encontrada.' };

    const participant = this.getParticipantByUserId(room, user.id);
    if (!participant) {
      return { ok: false, statusCode: 403, error: 'Apenas participantes podem pedir revanche.' };
    }
    if (room.status !== 'finished' && room.status !== 'abandoned') {
      return { ok: false, statusCode: 409, error: 'A revanche só fica disponível ao fim do jogo.' };
    }

    room.rematchRequestedBy.add(participant.side);

    // Se já existe sala de revanche ativa, retorna ela diretamente
    if (room.rematchRoomCode) {
      const existingRematch = await this.hydrateRoomByCode(
        room.rematchRoomCode,
        user.supabaseClient,
        false
      );
      if (
        existingRematch &&
        existingRematch.status !== 'expired' &&
        existingRematch.status !== 'cancelled'
      ) {
        this.broadcastRoomState(room);
        return { ok: true, statusCode: 200, data: this.buildRoomView(existingRematch, user.id) };
      }
    }

    const now = Date.now();
    const ttlMs = this.timing.challengeTtlMs ?? CHALLENGE_TTL_MS;
    const newCode = this.generateUniqueCode();
    const opponent = participant.side === 'home' ? room.guest : room.host;

    // Quando não há service role key, quem solicita a revanche entra como host para satisfazer RLS INSERT (auth.uid() = host_user_id)
    const shouldInvertHome = this.store.hasServiceRoleKey();
    const nextHostSource = shouldInvertHome ? room.guest : participant;
    const nextGuestSource = shouldInvertHome ? room.host : opponent;

    const newHost = this.createParticipant(
      {
        id: nextHostSource.userId,
        displayName: nextHostSource.managerName,
        supabaseClient:
          nextHostSource.userId === user.id ? user.supabaseClient : nextHostSource.supabaseClient,
      },
      'home'
    );
    newHost.draftSnapshot = nextHostSource.frozenSnapshot
      ? structuredClone(nextHostSource.frozenSnapshot)
      : nextHostSource.draftSnapshot;

    const newGuest = this.createParticipant(
      {
        id: nextGuestSource.userId,
        displayName: nextGuestSource.managerName,
        supabaseClient:
          nextGuestSource.userId === user.id ? user.supabaseClient : nextGuestSource.supabaseClient,
      },
      'away'
    );
    newGuest.draftSnapshot = nextGuestSource.frozenSnapshot
      ? structuredClone(nextGuestSource.frozenSnapshot)
      : nextGuestSource.draftSnapshot;

    const rematchRoom: InternalRoom = {
      roomId: crypto.randomUUID(),
      code: newCode,
      visibility: 'private',
      status: 'ready_check',
      speedPreset: room.speedPreset,
      createdAtMs: now,
      expiresAtMs: now + ttlMs,
      finishedAtMs: null,
      host: newHost,
      guest: newGuest,
      match: null,
      rematchOfMatchId: room.match?.matchId ?? null,
      rematchRoomCode: null,
      rematchRequestedBy: new Set<OnlineSide>(),
    };

    this.roomsByCode.set(newCode, rematchRoom);
    room.rematchRoomCode = newCode;

    await this.persistChallenge(rematchRoom, 'upsert', user.supabaseClient);

    // Também entrega a revanche como convite interno dentro do jogo para o adversário!
    if (!this.isBlockedBetween(participant.userId, opponent.userId)) {
      const oppOnline = this.getUserPresenceStatus(opponent.userId) === 'online';
      const inviteTtl = oppOnline
        ? this.getInviteOnlineTtlMs()
        : DEFAULT_INVITE_OFFLINE_TTL_MS;
      const fromSnap = participant.frozenSnapshot ?? participant.draftSnapshot;
      const oppSnap = opponent.frozenSnapshot ?? opponent.draftSnapshot;
      const rematchInvite: InternalDirectInvite = {
        id: crypto.randomUUID(),
        fromUserId: participant.userId,
        fromManagerName: fromSnap?.managerName || participant.managerName,
        fromClub: fromSnap?.club ?? null,
        fromOverallXI: fromSnap ? computeOverallXI(fromSnap) : null,
        fromSnapshot: fromSnap ? structuredClone(fromSnap) : null,
        toUserId: opponent.userId,
        toManagerName: oppSnap?.managerName || opponent.managerName,
        toClub: oppSnap?.club ?? null,
        toOverallXI: oppSnap ? computeOverallXI(oppSnap) : null,
        speedPreset: room.speedPreset,
        isRematch: true,
        roomCode: newCode,
        status: 'pending',
        createdAtMs: now,
        expiresAtMs: now + inviteTtl,
        respondedAtMs: null,
      };
      this.invitesById.set(rematchInvite.id, rematchInvite);
      const pubRematchInvite = this.toPublicInvite(rematchInvite);
      await this.store.insertDirectInvite(pubRematchInvite, user.supabaseClient);
      this.sendToUserGlobal(opponent.userId, {
        type: 'invite:received',
        invite: pubRematchInvite,
      });
    }

    this.broadcastRoomState(room);
    this.broadcastNotice(
      room,
      `${participant.managerName} enviou um convite de revanche (#${newCode})!`,
      'success'
    );

    return { ok: true, statusCode: 201, data: this.buildRoomView(rematchRoom, user.id) };
  }

  public async cancelOrLeaveRoom(
    user: OnlineAuthUser,
    rawCode: unknown
  ): Promise<ActionResult<{ closed: boolean }>> {
    const code = sanitizeRoomCode(rawCode);
    if (!code) return { ok: false, ...describeRoomError('INVALID_CODE') };
    const state = await this.hydrateRoomStateByCode(code, user.supabaseClient, false);
    if (state.dbError) {
      return {
        ok: false,
        ...describeRoomError(
          state.errorCode ?? 'DB_ERROR',
          state.error ?? 'Erro temporário ao acessar a sala no banco.'
        ),
      };
    }
    const room = state.room;
    if (!room) return { ok: true, statusCode: 200, data: { closed: true } };

    const participant = this.getParticipantByUserId(room, user.id);
    if (!participant) {
      return { ok: false, ...describeRoomError('FORBIDDEN', 'Você não participa desta sala.') };
    }

    if (room.status === 'waiting' || room.status === 'ready_check') {
      if (participant.side === 'home') {
        const prevStatus = room.status;
        const prevFinished = room.finishedAtMs;
        room.status = 'cancelled';
        room.finishedAtMs = Date.now();
        this.clearRoomTimers(room);
        const persistRes = await this.persistChallenge(room, 'update', user.supabaseClient);
        if (this.store.hasDatabaseConfigured() && !persistRes.ok) {
          room.status = prevStatus;
          room.finishedAtMs = prevFinished;
          return {
            ok: false,
            ...describeRoomError(
              persistRes.errorCode ?? 'DB_ERROR',
              'Não foi possível cancelar a sala agora. Tente novamente.'
            ),
          };
        }
        logRoomLifecycle('room:cancelled', {
          code: room.code,
          status: room.status,
          visibility: room.visibility,
          createdAt: new Date(room.createdAtMs).toISOString(),
          expiresAt: new Date(room.expiresAtMs).toISOString(),
          reason: 'HOST_CANCELLED',
        });
        this.broadcastRoomState(room);
        this.broadcastNotice(room, 'O anfitrião cancelou a sala do desafio.', 'warning');
      } else {
        const prevGuest = room.guest;
        const prevStatus = room.status;
        const prevHostReady = room.host.ready;
        const prevHostFrozen = room.host.frozenSnapshot;
        room.guest = null;
        room.status = 'waiting';
        room.host.ready = false;
        room.host.frozenSnapshot = null;
        const persistRes = await this.persistChallenge(room, 'update', user.supabaseClient);
        if (this.store.hasDatabaseConfigured() && !persistRes.ok) {
          room.guest = prevGuest;
          room.status = prevStatus;
          room.host.ready = prevHostReady;
          room.host.frozenSnapshot = prevHostFrozen;
          return {
            ok: false,
            ...describeRoomError(
              persistRes.errorCode ?? 'DB_ERROR',
              'Não foi possível sair da sala agora. Tente novamente.'
            ),
          };
        }
        logRoomLifecycle('room:guest_left', {
          code: room.code,
          status: room.status,
          visibility: room.visibility,
          createdAt: new Date(room.createdAtMs).toISOString(),
          expiresAt: new Date(room.expiresAtMs).toISOString(),
          reason: 'GUEST_LEFT',
        });
        this.broadcastRoomState(room);
        this.broadcastNotice(room, `${participant.managerName} saiu da sala de espera.`, 'info');
      }
      if (room.visibility === 'public') {
        this.broadcastOpenRooms();
      }
      return { ok: true, statusCode: 200, data: { closed: true } };
    }

    return { ok: true, statusCode: 200, data: { closed: false } };
  }

  // --------------------------------------------------------------------------
  // Gerenciamento de WebSocket, Presença, Queda de Conexão, IA e Abandono
  // --------------------------------------------------------------------------

  public async handleSocketAttach(
    user: OnlineAuthUser,
    rawCode: unknown,
    ws: WebSocket
  ): Promise<ActionResult<OnlineRoomView>> {
    this.sweepExpiredRooms();
    const code = sanitizeRoomCode(rawCode);
    if (!code) return { ok: false, ...describeRoomError('INVALID_CODE') };
    const state = await this.hydrateRoomStateByCode(code, user.supabaseClient, false);
    if (state.dbError) {
      return {
        ok: false,
        ...describeRoomError(
          state.errorCode ?? 'DB_ERROR',
          state.error ?? 'Erro temporário ao acessar a sala no banco.'
        ),
      };
    }
    const room = state.room;
    if (!room) {
      const codeToReturn =
        state.errorCode && state.errorCode !== 'DB_ERROR'
          ? state.errorCode
          : 'ROOM_NOT_FOUND';
      return { ok: false, ...describeRoomError(codeToReturn, state.error) };
    }

    const participant = this.getParticipantByUserId(room, user.id);
    if (!participant) {
      return { ok: false, ...describeRoomError('FORBIDDEN', 'Você não é participante desta sala.') };
    }

    await this.advanceMatchIfStale(room, user.supabaseClient);

    const wasDisconnectedDuringMatch =
      !participant.connected &&
      participant.aiTakeover &&
      (room.status === 'live' || room.status === 'halftime');

    participant.sockets.add(ws);
    participant.supabaseClient = user.supabaseClient ?? participant.supabaseClient;
    this.touchParticipantSeen(participant);

    this.broadcastRoomState(room);

    if (wasDisconnectedDuringMatch) {
      const oppSide: OnlineSide = participant.side === 'home' ? 'away' : 'home';
      const clubName =
        participant.frozenSnapshot?.club.nome || participant.managerName;
      this.broadcastNotice(
        room,
        `${clubName} reconectou e reassumiu o comando do time!`,
        'success',
        oppSide
      );
      this.broadcastNotice(
        room,
        'Conexão restabelecida! Você retomou o comando do seu time.',
        'success',
        participant.side
      );
    }

    return { ok: true, statusCode: 200, data: this.buildRoomView(room, user.id) };
  }

  public handleSocketDetach(userId: string, rawCode: string, ws: WebSocket): void {
    const code = sanitizeRoomCode(rawCode);
    if (!code) return;
    const room = this.roomsByCode.get(code);
    if (!room) return;

    const participant = this.getParticipantByUserId(room, userId);
    if (!participant) return;

    participant.sockets.delete(ws);
    if (participant.sockets.size > 0) {
      // Ainda existe outra aba conectada do mesmo usuário nesta sala
      return;
    }

    const stillActiveViaHttp = this.isParticipantConnected(participant);
    participant.connected = stillActiveViaHttp;

    // Em serverless ou enquanto o participante segue ativo via HTTP polling,
    // queda transitória de WebSocket não ativa IA nem inicia contagem de abandono.
    if (this.isServerlessRuntime() || stillActiveViaHttp) {
      this.broadcastRoomState(room);
      return;
    }

    // Se a partida estiver rolando (ou no intervalo), IA assume imediatamente e inicia prazo de reconexão!
    if (room.match && (room.status === 'live' || room.status === 'halftime')) {
      const now = Date.now();
      const graceMs = this.getDisconnectGraceMs();
      participant.aiTakeover = true;
      participant.disconnectedAtMs = now;
      participant.abandonDeadlineAtMs = now + graceMs;

      if (participant.abandonTimer) {
        clearTimeout(participant.abandonTimer);
      }

      const clubName = participant.frozenSnapshot?.club.nome || participant.managerName;
      const oppSide: OnlineSide = participant.side === 'home' ? 'away' : 'home';

      participant.abandonTimer = setTimeout(() => {
        participant.abandonTimer = null;
        if (!participant.connected && room.match && (room.status === 'live' || room.status === 'halftime')) {
          this.finalizeMatch(room, 'abandonment', participant.side);
          this.broadcastNotice(
            room,
            `${clubName} abandonou a partida após o prazo de reconexão. Vitória registrada no seu histórico online!`,
            'warning',
            oppSide
          );
        }
      }, graceMs);
      participant.abandonTimer.unref?.();

      this.broadcastRoomState(room);
      this.broadcastNotice(
        room,
        `Oponente desconectado (${clubName}) — IA assumiu o comando temporariamente.`,
        'warning',
        oppSide
      );
      return;
    }

    this.broadcastRoomState(room);
  }

  public getRoomViewSync(userId: string, rawCode: string): OnlineRoomView | null {
    const code = sanitizeRoomCode(rawCode);
    if (!code) return null;
    const room = this.roomsByCode.get(code);
    if (!room) return null;
    if (!this.getParticipantByUserId(room, userId)) return null;
    return this.buildRoomView(room, userId);
  }

  // --------------------------------------------------------------------------
  // Presença Real, Salas Públicas, Fila Honesta (Matchmaking), Busca, Convites e Privacidade
  // --------------------------------------------------------------------------

  private getQueueWidenMs(): number {
    const envVal = Number(process.env.ONLINE_QUEUE_WIDEN_MS);
    if (Number.isFinite(envVal) && envVal >= 200) return envVal;
    return DEFAULT_QUEUE_WIDEN_MS;
  }

  private getQueueTimeoutMs(): number {
    const envVal = Number(process.env.ONLINE_QUEUE_TIMEOUT_MS);
    if (Number.isFinite(envVal) && envVal >= 300) return envVal;
    return DEFAULT_QUEUE_TIMEOUT_MS;
  }

  private getInviteOnlineTtlMs(): number {
    const envVal = Number(process.env.ONLINE_INVITE_ONLINE_TTL_MS);
    if (Number.isFinite(envVal) && envVal >= 500) return envVal;
    return DEFAULT_INVITE_ONLINE_TTL_MS;
  }

  private getInviteCooldownMs(): number {
    const envVal = Number(process.env.ONLINE_INVITE_COOLDOWN_MS);
    if (Number.isFinite(envVal) && envVal >= 0) return envVal;
    return DEFAULT_INVITE_COOLDOWN_MS;
  }

  private ensureUserDirectoryRecord(
    userId: string,
    fallbackManagerName = 'Treinador'
  ): InternalUserDirectoryRecord {
    let record = this.usersDirectory.get(userId);
    if (!record) {
      record = {
        userId,
        managerName: fallbackManagerName.trim().slice(0, 40) || 'Treinador',
        club: null,
        overallXI: null,
        lastSnapshot: null,
        globalSockets: new Set<WebSocket>(),
        lastSeenAtMs: Date.now(),
        lastProfileSyncAtMs: 0,
        invitePrivacy: 'everyone',
        friends: new Set<string>(),
        blocked: new Map<string, OnlineBlockedUserSummary>(),
      };
      this.usersDirectory.set(userId, record);
    } else if (
      fallbackManagerName.trim() &&
      (record.managerName === 'Treinador' || !record.managerName)
    ) {
      record.managerName = fallbackManagerName.trim().slice(0, 40);
    }
    return record;
  }

  private updateUserDirectoryFromSnapshot(
    userId: string,
    fallbackManagerName: string,
    snapshot: OnlineTeamSnapshot | null
  ): void {
    const rec = this.ensureUserDirectoryRecord(userId, fallbackManagerName);
    rec.lastSeenAtMs = Date.now();
    if (snapshot) {
      rec.managerName = (snapshot.managerName || fallbackManagerName).trim().slice(0, 40) || 'Treinador';
      rec.club = snapshot.club;
      rec.overallXI = computeOverallXI(snapshot);
      rec.lastSnapshot = snapshot;
    }
  }

  private isBlockedBetween(userA: string, userB: string): boolean {
    const recA = this.usersDirectory.get(userA);
    const recB = this.usersDirectory.get(userB);
    return Boolean(recA?.blocked.has(userB) || recB?.blocked.has(userA));
  }

  private isUserInLiveMatch(userId: string): boolean {
    for (const room of this.roomsByCode.values()) {
      if (room.status !== 'live' && room.status !== 'halftime') continue;
      if (room.host.userId === userId || room.guest?.userId === userId) return true;
    }
    return false;
  }

  private isUserInActiveWaitingRoom(userId: string): boolean {
    const now = Date.now();
    for (const room of this.roomsByCode.values()) {
      if (room.status !== 'waiting' && room.status !== 'ready_check') continue;
      if (room.expiresAtMs <= now) continue;
      if (room.host.userId === userId || room.guest?.userId === userId) return true;
    }
    return false;
  }

  public getUserPresenceStatus(userId: string): OnlineUserPresenceStatus {
    if (this.isUserInLiveMatch(userId)) return 'in_match';
    if (this.isUserInActiveWaitingRoom(userId)) return 'in_room';
    const rec = this.usersDirectory.get(userId);
    if (!rec) return 'offline';
    if (rec.globalSockets.size > 0) return 'online';
    if (Date.now() - rec.lastSeenAtMs <= PRESENCE_HEARTBEAT_TTL_MS) return 'online';
    return 'offline';
  }

  public countOnlineUsers(): number {
    let count = 0;
    for (const userId of this.usersDirectory.keys()) {
      if (this.getUserPresenceStatus(userId) !== 'offline') {
        count += 1;
      }
    }
    return count;
  }

  private sendToUserGlobal(userId: string, msg: OnlineServerWsMessage): void {
    const rec = this.usersDirectory.get(userId);
    if (!rec || rec.globalSockets.size === 0) return;
    const serialized = JSON.stringify(msg);
    for (const sock of rec.globalSockets) {
      if (sock.readyState === sock.OPEN) {
        try {
          sock.send(serialized);
        } catch {
          // ignore
        }
      }
    }
  }

  private sanitizePresenceClub(rawClub: unknown): OnlineClubSnapshot | null {
    if (!rawClub || typeof rawClub !== 'object') return null;
    const c = rawClub as Record<string, unknown>;
    const id = typeof c.id === 'string' ? c.id.trim().slice(0, 64) : '';
    const nome = typeof c.nome === 'string' ? c.nome.trim().slice(0, 64) : '';
    const sigla = typeof c.sigla === 'string' ? c.sigla.trim().slice(0, 6) : '';
    if (!id || !nome || !sigla) return null;
    return {
      id,
      nome,
      nomeCompleto: typeof c.nomeCompleto === 'string' ? c.nomeCompleto.trim().slice(0, 96) : nome,
      sigla,
      divisao: c.divisao === 'B' ? 'B' : 'A',
      reputacao: typeof c.reputacao === 'number' && Number.isFinite(c.reputacao) ? Math.max(1, Math.min(100, Math.round(c.reputacao))) : 60,
      estadio: typeof c.estadio === 'string' ? c.estadio.trim().slice(0, 80) : 'Estádio',
      capacidadeEstadio:
        typeof c.capacidadeEstadio === 'number' && Number.isFinite(c.capacidadeEstadio)
          ? Math.max(1000, Math.min(200_000, Math.round(c.capacidadeEstadio)))
          : 25_000,
      corPrimaria: typeof c.corPrimaria === 'string' && /^#[0-9A-Fa-f]{3,6}$/.test(c.corPrimaria) ? c.corPrimaria : '#10B981',
      corSecundaria: typeof c.corSecundaria === 'string' && /^#[0-9A-Fa-f]{3,6}$/.test(c.corSecundaria) ? c.corSecundaria : '#FFFFFF',
      corTerciaria: typeof c.corTerciaria === 'string' && /^#[0-9A-Fa-f]{3,6}$/.test(c.corTerciaria) ? c.corTerciaria : undefined,
      padraoEscudo:
        c.padraoEscudo === 'vertical-stripes' ||
        c.padraoEscudo === 'horizontal-hoops' ||
        c.padraoEscudo === 'diagonal-sash' ||
        c.padraoEscudo === 'halves' ||
        c.padraoEscudo === 'tricolor'
          ? c.padraoEscudo
          : 'solid-border',
      padraoCamisa:
        c.padraoCamisa === 'listrada-vertical' ||
        c.padraoCamisa === 'listrada-horizontal' ||
        c.padraoCamisa === 'faixa-diagonal' ||
        c.padraoCamisa === 'faixa-horizontal'
          ? c.padraoCamisa
          : 'lisa',
      logoUrl:
        typeof c.logoUrl === 'string' && /^https?:\/\//i.test(c.logoUrl.trim())
          ? c.logoUrl.trim().slice(0, 500)
          : undefined,
    };
  }

  public async updatePresenceHeartbeat(
    user: OnlineAuthUser,
    body: unknown
  ): Promise<{ ok: true; onlineCount: number }> {
    const rec = this.ensureUserDirectoryRecord(user.id, user.displayName);
    const now = Date.now();
    rec.lastSeenAtMs = now;
    let changed = false;
    if (body && typeof body === 'object') {
      const b = body as Record<string, unknown>;
      if (typeof b.managerName === 'string' && b.managerName.trim()) {
        const nextName = b.managerName.trim().slice(0, 40);
        if (nextName !== rec.managerName) {
          rec.managerName = nextName;
          changed = true;
        }
      }
      const club = this.sanitizePresenceClub(b.club);
      if (club) {
        if (rec.club?.id !== club.id || rec.club?.nome !== club.nome) {
          changed = true;
        }
        rec.club = club;
      }
      if (typeof b.overallXI === 'number' && Number.isFinite(b.overallXI)) {
        const nextOvr = Math.max(40, Math.min(99, Math.round(b.overallXI * 10) / 10));
        if (rec.overallXI !== nextOvr) {
          rec.overallXI = nextOvr;
          changed = true;
        }
      }
    }

    if (
      this.store.hasDatabaseConfigured() &&
      (this.isServerlessRuntime() || changed || now - rec.lastProfileSyncAtMs >= 15_000)
    ) {
      rec.lastProfileSyncAtMs = now;
      await this.store.syncProfileIdentity(
        user.id,
        rec.managerName,
        rec.club?.id ?? null,
        rec.club?.nome ?? null,
        user.supabaseClient,
        {
          clubSnapshot: rec.club,
          overallXI: rec.overallXI,
          invitePrivacy: rec.invitePrivacy,
        }
      );
    }

    return { ok: true, onlineCount: this.countOnlineUsers() };
  }

  public async handleGlobalSocketAttach(
    user: OnlineAuthUser,
    ws: WebSocket,
    presence?: { managerName?: string; club?: unknown; overallXI?: unknown }
  ): Promise<{
    openRooms: OnlineOpenRoomEntry[];
    receivedInvites: OnlineDirectInvite[];
    sentInvites: OnlineDirectInvite[];
    queue: OnlineQueueStatus;
    onlineCount: number;
  }> {
    this.sweepExpiredRooms();
    this.sweepExpiredInvites();
    const rec = this.ensureUserDirectoryRecord(user.id, user.displayName);
    rec.globalSockets.add(ws);
    const now = Date.now();
    rec.lastSeenAtMs = now;

    if (presence) {
      if (typeof presence.managerName === 'string' && presence.managerName.trim()) {
        rec.managerName = presence.managerName.trim().slice(0, 40);
      }
      const club = this.sanitizePresenceClub(presence.club);
      if (club) rec.club = club;
      if (typeof presence.overallXI === 'number' && Number.isFinite(presence.overallXI)) {
        rec.overallXI = Math.max(40, Math.min(99, Math.round(presence.overallXI * 10) / 10));
      }
    }

    if (this.store.hasDatabaseConfigured()) {
      rec.lastProfileSyncAtMs = now;
      await Promise.all([
        this.store.syncProfileIdentity(
          user.id,
          rec.managerName,
          rec.club?.id ?? null,
          rec.club?.nome ?? null,
          user.supabaseClient,
          {
            clubSnapshot: rec.club,
            overallXI: rec.overallXI,
            invitePrivacy: rec.invitePrivacy,
          }
        ),
        this.hydrateSocialForUser(user.id, user.supabaseClient),
      ]);
    }

    const [invites, openRooms] = await Promise.all([
      this.listInvitesForUserAsync(user),
      this.getOpenRoomsForUserAsync(user),
    ]);
    const queue = this.getQueueStatusForUser(user.id);
    const onlineCount = this.countOnlineUsers();

    // Atualiza contagem de usuários online para todos os demais conectados
    this.broadcastOpenRooms();

    return {
      openRooms,
      receivedInvites: invites.received,
      sentInvites: invites.sent,
      queue,
      onlineCount,
    };
  }

  public handleGlobalSocketDetach(userId: string, ws: WebSocket): void {
    const rec = this.usersDirectory.get(userId);
    if (!rec) return;
    rec.globalSockets.delete(ws);
    if (rec.globalSockets.size === 0) {
      // Usuário desconectado não fica na fila de pareamento!
      rec.lastSeenAtMs = 0;
      this.queueEntries.delete(userId);
      this.broadcastOpenRooms();
    }
  }

  public getOpenRoomsForUser(viewerUserId: string): OnlineOpenRoomEntry[] {
    this.sweepExpiredRooms();
    const now = Date.now();
    const list: OnlineOpenRoomEntry[] = [];
    for (const room of this.roomsByCode.values()) {
      if (room.visibility !== 'public') continue;
      if (room.status !== 'waiting' || room.guest !== null) continue;
      if (room.expiresAtMs <= now) continue;
      if (room.host.userId === viewerUserId) continue;
      if (this.isBlockedBetween(viewerUserId, room.host.userId)) continue;

      const snap = room.host.frozenSnapshot ?? room.host.draftSnapshot;
      const dir = this.usersDirectory.get(room.host.userId);
      list.push({
        code: room.code,
        visibility: 'public',
        speedPreset: room.speedPreset,
        hostUserId: room.host.userId,
        hostManagerName: snap?.managerName || dir?.managerName || room.host.managerName,
        hostClub: snap?.club ?? dir?.club ?? null,
        hostOverallXI: snap ? computeOverallXI(snap) : dir?.overallXI ?? null,
        hostFormation: snap?.tatica.formacao ?? null,
        createdAt: new Date(room.createdAtMs).toISOString(),
        expiresAt: new Date(room.expiresAtMs).toISOString(),
      });
    }
    list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return list;
  }

  public async getOpenRoomsForUserAsync(user: OnlineAuthUser): Promise<OnlineOpenRoomEntry[]> {
    if (this.store.hasDatabaseConfigured()) {
      const [, dbRooms, dbProfiles] = await Promise.all([
        this.hydrateSocialForUser(user.id, user.supabaseClient),
        this.store.listPublicWaitingChallenges(user.supabaseClient),
        this.store.listRecentOnlineProfiles(40, user.supabaseClient),
      ]);
      for (const p of dbProfiles) {
        this.hydrateProfileRecordIntoDirectory(p);
      }
      for (const rec of dbRooms) {
        this.hydrateRoomFromRecord(rec, null);
      }
    }
    return this.getOpenRoomsForUser(user.id);
  }

  private broadcastOpenRooms(): void {
    const onlineCount = this.countOnlineUsers();
    for (const rec of this.usersDirectory.values()) {
      if (rec.globalSockets.size === 0) continue;
      const rooms = this.getOpenRoomsForUser(rec.userId);
      this.sendToUserGlobal(rec.userId, {
        type: 'rooms:open',
        rooms,
        onlineCount,
      });
    }
  }

  private computeQueueRangeForEntry(entry: InternalQueueEntry, now: number): number {
    const waitMs = Math.max(0, now - entry.joinedAtMs);
    const widenMs = this.getQueueWidenMs();
    if (waitMs < widenMs) return 4;
    const stepMs = Math.max(300, Math.round(widenMs / 2));
    const steps = 1 + Math.floor((waitMs - widenMs) / stepMs);
    return Math.min(16, 4 + steps * 3);
  }

  public getQueueStatusForUser(userId: string): OnlineQueueStatus {
    const entry = this.queueEntries.get(userId);
    if (!entry) {
      return {
        inQueue: false,
        joinedAtMs: null,
        overallXI: null,
        currentRange: 4,
        waitingSeconds: 0,
        speedPreset: 'normal',
        timedOut: false,
      };
    }
    const now = Date.now();
    return {
      inQueue: true,
      joinedAtMs: entry.joinedAtMs,
      overallXI: entry.overallXI,
      currentRange: this.computeQueueRangeForEntry(entry, now),
      waitingSeconds: Math.max(0, Math.floor((now - entry.joinedAtMs) / 1000)),
      speedPreset: entry.speedPreset,
      timedOut: entry.timedOutNotified,
    };
  }

  public async joinMatchmakingQueue(
    user: OnlineAuthUser,
    body: unknown
  ): Promise<ActionResult<{ queue: OnlineQueueStatus; matchedRoom: OnlineRoomView | null }>> {
    this.sweepExpiredRooms();
    const forbidden = detectForbiddenMatchFields(body);
    if (forbidden) return { ok: false, statusCode: 400, error: forbidden };

    if (this.isUserInLiveMatch(user.id) || this.isUserInActiveWaitingRoom(user.id)) {
      return {
        ok: false,
        statusCode: 409,
        error: 'Você já está em uma sala ou partida ativa. Conclua ou saia antes de entrar na fila.',
      };
    }

    const payload = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const speedPreset = sanitizeSpeedPreset(payload.speedPreset);
    const checked = validateAndFreezeTeamSnapshot(payload.teamSnapshot, user.displayName);
    if (!checked.ok || !checked.data) {
      return {
        ok: false,
        statusCode: 400,
        error: checked.error || 'Selecione uma carreira válida com 11 titulares para jogar agora.',
      };
    }

    const snap = checked.data;
    const overallXI = computeOverallXI(snap);
    this.updateUserDirectoryFromSnapshot(user.id, user.displayName, snap);

    const entry: InternalQueueEntry = {
      userId: user.id,
      managerName: snap.managerName || user.displayName,
      teamSnapshot: snap,
      overallXI,
      speedPreset,
      joinedAtMs: Date.now(),
      timedOutNotified: false,
      supabaseClient: user.supabaseClient,
    };
    this.queueEntries.set(user.id, entry);

    const matched = this.processMatchmakingQueue(user.id);
    if (matched) {
      return {
        ok: true,
        statusCode: 200,
        data: {
          queue: this.getQueueStatusForUser(user.id),
          matchedRoom: this.buildRoomView(matched, user.id),
        },
      };
    }

    const queueStatus = this.getQueueStatusForUser(user.id);
    this.sendToUserGlobal(user.id, { type: 'queue:status', queue: queueStatus });

    return {
      ok: true,
      statusCode: 200,
      data: {
        queue: queueStatus,
        matchedRoom: null,
      },
    };
  }

  public leaveMatchmakingQueue(userId: string): OnlineQueueStatus {
    this.queueEntries.delete(userId);
    const status = this.getQueueStatusForUser(userId);
    this.sendToUserGlobal(userId, { type: 'queue:status', queue: status });
    return status;
  }

  private processMatchmakingQueue(focusUserId?: string): InternalRoom | null {
    const now = Date.now();
    // 1. Remove quem ficou offline ou entrou em sala/jogo (nunca pareia usuário indisponível)
    for (const [uid] of this.queueEntries.entries()) {
      const presence = this.getUserPresenceStatus(uid);
      if (presence !== 'online') {
        this.queueEntries.delete(uid);
      }
    }

    const entries = Array.from(this.queueEntries.values()).sort(
      (a, b) => a.joinedAtMs - b.joinedAtMs
    );
    const matchedIds = new Set<string>();
    let matchedFocusRoom: InternalRoom | null = null;

    // 2. Pareamento honesto apenas entre usuários REAIS online por força próxima
    for (let i = 0; i < entries.length; i++) {
      const a = entries[i];
      if (matchedIds.has(a.userId)) continue;
      const rangeA = this.computeQueueRangeForEntry(a, now);

      let bestCandidate: InternalQueueEntry | null = null;
      let bestDelta = Infinity;

      for (let j = i + 1; j < entries.length; j++) {
        const b = entries[j];
        if (matchedIds.has(b.userId)) continue;
        if (a.userId === b.userId) continue;
        if (this.isBlockedBetween(a.userId, b.userId)) continue;

        const rangeB = this.computeQueueRangeForEntry(b, now);
        const allowedRange = Math.max(rangeA, rangeB);
        const delta = Math.abs(a.overallXI - b.overallXI);
        if (delta <= allowedRange && delta < bestDelta) {
          bestDelta = delta;
          bestCandidate = b;
        }
      }

      if (bestCandidate) {
        matchedIds.add(a.userId);
        matchedIds.add(bestCandidate.userId);
        this.queueEntries.delete(a.userId);
        this.queueEntries.delete(bestCandidate.userId);

        const room = this.createMatchedRoom(a, bestCandidate);
        if (focusUserId && (a.userId === focusUserId || bestCandidate.userId === focusUserId)) {
          matchedFocusRoom = room;
        }
      }
    }

    // 3. Aviso honesto de fila sem oponente (NUNCA injeta robô disfarçado)
    const timeoutMs = this.getQueueTimeoutMs();
    for (const entry of this.queueEntries.values()) {
      const status = this.getQueueStatusForUser(entry.userId);
      if (now - entry.joinedAtMs >= timeoutMs && !entry.timedOutNotified) {
        entry.timedOutNotified = true;
        const timedOutStatus = this.getQueueStatusForUser(entry.userId);
        this.sendToUserGlobal(entry.userId, {
          type: 'queue:timeout',
          queue: timedOutStatus,
          message:
            'Nenhum oponente online na sua faixa no momento. Você pode criar uma sala pública, desafiar um técnico ou jogar um amistoso contra a IA enquanto espera.',
        });
      } else {
        this.sendToUserGlobal(entry.userId, {
          type: 'queue:status',
          queue: status,
        });
      }
    }

    return matchedFocusRoom;
  }

  private createMatchedRoom(a: InternalQueueEntry, b: InternalQueueEntry): InternalRoom {
    const now = Date.now();
    const ttlMs = this.timing.challengeTtlMs ?? CHALLENGE_TTL_MS;
    const code = this.generateUniqueCode();

    const host = this.createParticipant(
      { id: a.userId, displayName: a.managerName, supabaseClient: a.supabaseClient },
      'home'
    );
    host.draftSnapshot = structuredClone(a.teamSnapshot);

    const guest = this.createParticipant(
      { id: b.userId, displayName: b.managerName, supabaseClient: b.supabaseClient },
      'away'
    );
    guest.draftSnapshot = structuredClone(b.teamSnapshot);

    const room: InternalRoom = {
      roomId: crypto.randomUUID(),
      code,
      visibility: 'private',
      status: 'ready_check',
      speedPreset: a.speedPreset,
      createdAtMs: now,
      expiresAtMs: now + ttlMs,
      finishedAtMs: null,
      host,
      guest,
      match: null,
      rematchOfMatchId: null,
      rematchRoomCode: null,
      rematchRequestedBy: new Set<OnlineSide>(),
    };

    this.roomsByCode.set(code, room);
    void this.persistChallenge(room);

    this.sendToUserGlobal(a.userId, {
      type: 'queue:matched',
      room: this.buildRoomView(room, a.userId),
    });
    this.sendToUserGlobal(b.userId, {
      type: 'queue:matched',
      room: this.buildRoomView(room, b.userId),
    });
    this.broadcastOpenRooms();
    return room;
  }

  public async searchUsers(
    viewer: OnlineAuthUser,
    rawQuery: unknown
  ): Promise<OnlineUserDirectoryEntry[]> {
    const query =
      typeof rawQuery === 'string'
        ? rawQuery
            .trim()
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
        : '';

    const viewerRec = this.ensureUserDirectoryRecord(viewer.id, viewer.displayName);
    const [{ history }, dbProfiles] = await Promise.all([
      this.store.getProfileAndHistory(viewer.id, viewer.displayName, viewer.supabaseClient),
      this.store.hasDatabaseConfigured()
        ? this.store.listRecentOnlineProfiles(60, viewer.supabaseClient)
        : Promise.resolve([]),
      this.hydrateSocialForUser(viewer.id, viewer.supabaseClient),
    ]);
    for (const p of dbProfiles) {
      this.hydrateProfileRecordIntoDirectory(p);
    }

    const recentOpponents = new Map<
      string,
      { managerName: string; clubName: string; clubId: string; playedAt: string }
    >();
    for (const h of history) {
      const isHost = h.hostUserId === viewer.id;
      const oppId = isHost ? h.guestUserId : h.hostUserId;
      if (!oppId || oppId === viewer.id) continue;
      if (!recentOpponents.has(oppId)) {
        recentOpponents.set(oppId, {
          managerName: isHost ? h.guestManagerName : h.hostManagerName,
          clubName: isHost ? h.guestClubName : h.hostClubName,
          clubId: isHost ? h.guestClubId : h.hostClubId,
          playedAt: h.playedAt,
        });
      }
    }

    const candidateIds = new Set<string>();
    for (const uid of this.usersDirectory.keys()) candidateIds.add(uid);
    for (const uid of viewerRec.friends) candidateIds.add(uid);
    for (const uid of recentOpponents.keys()) candidateIds.add(uid);
    candidateIds.delete(viewer.id);

    const results: OnlineUserDirectoryEntry[] = [];
    for (const uid of candidateIds) {
      if (this.isBlockedBetween(viewer.id, uid)) continue;
      const rec = this.usersDirectory.get(uid);
      const recent = recentOpponents.get(uid);
      const managerName = rec?.managerName || recent?.managerName || 'Treinador';
      const club = rec?.club ?? null;
      const clubName = club?.nome || recent?.clubName || '';
      const clubSigla = club?.sigla || '';

      if (query.length > 0) {
        const hay = `${managerName} ${clubName} ${clubSigla}`
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        if (!hay.includes(query)) continue;
      }

      results.push({
        userId: uid,
        managerName,
        club,
        overallXI: rec?.overallXI ?? null,
        presenceStatus: this.getUserPresenceStatus(uid),
        isFriend: viewerRec.friends.has(uid),
        isRecentOpponent: Boolean(recent),
        lastPlayedAt: recent?.playedAt ?? null,
      });
    }

    const presenceWeight = (s: OnlineUserPresenceStatus): number =>
      s === 'online' ? 0 : s === 'in_room' ? 1 : s === 'in_match' ? 2 : 3;

    results.sort((a, b) => {
      if (a.isFriend !== b.isFriend) return a.isFriend ? -1 : 1;
      if (a.isRecentOpponent !== b.isRecentOpponent) return a.isRecentOpponent ? -1 : 1;
      const pw = presenceWeight(a.presenceStatus) - presenceWeight(b.presenceStatus);
      if (pw !== 0) return pw;
      return a.managerName.localeCompare(b.managerName, 'pt-BR');
    });

    return results.slice(0, 40);
  }

  private toPublicInvite(inv: InternalDirectInvite): OnlineDirectInvite {
    return {
      id: inv.id,
      fromUserId: inv.fromUserId,
      fromManagerName: inv.fromManagerName,
      fromClub: inv.fromClub,
      fromOverallXI: inv.fromOverallXI,
      toUserId: inv.toUserId,
      toManagerName: inv.toManagerName,
      toClub: inv.toClub,
      toOverallXI: inv.toOverallXI,
      speedPreset: inv.speedPreset,
      isRematch: inv.isRematch,
      roomCode: inv.roomCode,
      status: inv.status,
      createdAt: new Date(inv.createdAtMs).toISOString(),
      expiresAt: new Date(inv.expiresAtMs).toISOString(),
      respondedAt: inv.respondedAtMs ? new Date(inv.respondedAtMs).toISOString() : null,
    };
  }

  private sweepExpiredInvites(): void {
    const now = Date.now();
    for (const inv of this.invitesById.values()) {
      if (inv.status !== 'pending') continue;
      // Se o convite já aponta para uma sala válida ainda dentro do prazo, não expira antes da sala!
      if (inv.roomCode) {
        const linkedRoom = this.roomsByCode.get(inv.roomCode);
        if (
          linkedRoom &&
          (linkedRoom.status === 'waiting' || linkedRoom.status === 'ready_check') &&
          linkedRoom.expiresAtMs > now
        ) {
          continue;
        }
      }
      if (inv.expiresAtMs <= now) {
        inv.status = 'expired';
        inv.respondedAtMs = now;
        const pub = this.toPublicInvite(inv);
        void this.store.updateDirectInviteStatus(inv.id, {
          status: 'expired',
          respondedAt: new Date(now).toISOString(),
        });
        this.sendToUserGlobal(inv.fromUserId, {
          type: 'invite:updated',
          invite: pub,
          message: `Convite para ${inv.toManagerName} expirou.`,
        });
        this.sendToUserGlobal(inv.toUserId, {
          type: 'invite:updated',
          invite: pub,
        });
      }
    }
  }

  public listInvitesForUser(userId: string): {
    received: OnlineDirectInvite[];
    sent: OnlineDirectInvite[];
  } {
    this.sweepExpiredInvites();
    const received: OnlineDirectInvite[] = [];
    const sent: OnlineDirectInvite[] = [];
    for (const inv of this.invitesById.values()) {
      if (inv.toUserId === userId) {
        if (!this.isBlockedBetween(userId, inv.fromUserId)) {
          received.push(this.toPublicInvite(inv));
        }
      } else if (inv.fromUserId === userId) {
        sent.push(this.toPublicInvite(inv));
      }
    }
    received.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    sent.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return {
      received: received.slice(0, 25),
      sent: sent.slice(0, 25),
    };
  }

  public async listInvitesForUserAsync(user: OnlineAuthUser): Promise<{
    received: OnlineDirectInvite[];
    sent: OnlineDirectInvite[];
  }> {
    if (this.store.hasDatabaseConfigured()) {
      const [, dbInvites] = await Promise.all([
        this.hydrateSocialForUser(user.id, user.supabaseClient),
        this.store.listDirectInvitesForUser(user.id, user.supabaseClient),
      ]);
      for (const rec of dbInvites) {
        this.hydrateInviteFromRecord(rec);
      }
    }
    return this.listInvitesForUser(user.id);
  }

  public async sendDirectInvite(
    user: OnlineAuthUser,
    body: unknown
  ): Promise<ActionResult<OnlineDirectInvite>> {
    this.sweepExpiredInvites();
    const forbidden = detectForbiddenMatchFields(body);
    if (forbidden) return { ok: false, statusCode: 400, error: forbidden };

    const payload = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const targetUserId =
      typeof payload.targetUserId === 'string' ? payload.targetUserId.trim().slice(0, 80) : '';
    if (!targetUserId) {
      return { ok: false, statusCode: 400, error: 'Selecione o técnico que deseja desafiar.' };
    }
    if (targetUserId === user.id) {
      return { ok: false, statusCode: 400, error: 'Você não pode desafiar a si mesmo.' };
    }

    if (this.store.hasDatabaseConfigured()) {
      const [, dbInvites] = await Promise.all([
        this.hydrateSocialForUser(user.id, user.supabaseClient),
        this.store.listDirectInvitesForUser(user.id, user.supabaseClient),
      ]);
      for (const rec of dbInvites) {
        this.hydrateInviteFromRecord(rec);
      }
      this.sweepExpiredInvites();
    }

    let targetRec = this.usersDirectory.get(targetUserId);
    if (!targetRec && this.store.hasDatabaseConfigured()) {
      targetRec = (await this.hydrateUserProfileFromDb(targetUserId, user.supabaseClient)) ?? undefined;
    }
    if (!targetRec) {
      return { ok: false, statusCode: 404, error: 'Técnico não encontrado.' };
    }

    if (this.store.hasDatabaseConfigured() && this.store.hasServiceRoleKey()) {
      await this.hydrateSocialForUser(targetUserId, user.supabaseClient);
    }

    // Privacidade e bloqueio (sempre validados no servidor!)
    if (this.isBlockedBetween(user.id, targetUserId)) {
      return { ok: false, statusCode: 403, error: 'Oponente indisponível agora.' };
    }
    if (targetRec.invitePrivacy === 'nobody') {
      return {
        ok: false,
        statusCode: 403,
        error: 'Este técnico não está aceitando desafios no momento.',
      };
    }
    if (targetRec.invitePrivacy === 'friends' && !targetRec.friends.has(user.id)) {
      return {
        ok: false,
        statusCode: 403,
        error: 'Este técnico aceita desafios apenas de amigos.',
      };
    }

    // Anti-spam: limite de convites pendentes por remetente e repetição para o mesmo destinatário
    let pendingFromSender = 0;
    for (const inv of this.invitesById.values()) {
      if (inv.fromUserId === user.id && inv.status === 'pending') {
        pendingFromSender += 1;
        if (inv.toUserId === targetUserId) {
          return {
            ok: false,
            statusCode: 409,
            error: 'Já existe um convite pendente para este técnico.',
          };
        }
      }
    }
    if (pendingFromSender >= MAX_PENDING_SENT_INVITES) {
      return {
        ok: false,
        statusCode: 429,
        error: `Limite de ${MAX_PENDING_SENT_INVITES} convites pendentes atingido. Aguarde ou cancele algum antes de enviar outro.`,
      };
    }

    const pairKey = `${user.id}::${targetUserId}`;
    const lastSentAt = this.lastInviteByPair.get(pairKey) ?? 0;
    const cooldownMs = this.getInviteCooldownMs();
    if (cooldownMs > 0 && Date.now() - lastSentAt < cooldownMs) {
      return {
        ok: false,
        statusCode: 429,
        error: 'Aguarde alguns instantes antes de desafiar este mesmo técnico novamente.',
      };
    }

    let senderSnap: OnlineTeamSnapshot | null = null;
    if (payload.teamSnapshot !== undefined && payload.teamSnapshot !== null) {
      const checked = validateAndFreezeTeamSnapshot(payload.teamSnapshot, user.displayName);
      if (!checked.ok) {
        return { ok: false, statusCode: 400, error: checked.error };
      }
      senderSnap = checked.data!;
      this.updateUserDirectoryFromSnapshot(user.id, user.displayName, senderSnap);
    }

    const senderRec = this.ensureUserDirectoryRecord(user.id, user.displayName);
    const speedPreset = sanitizeSpeedPreset(payload.speedPreset);
    const now = Date.now();
    const targetPresence = this.getUserPresenceStatus(targetUserId);
    const ttlMs =
      targetPresence === 'online'
        ? this.getInviteOnlineTtlMs()
        : DEFAULT_INVITE_OFFLINE_TTL_MS;

    const invite: InternalDirectInvite = {
      id: crypto.randomUUID(),
      fromUserId: user.id,
      fromManagerName: senderSnap?.managerName || senderRec.managerName || user.displayName,
      fromClub: senderSnap?.club ?? senderRec.club,
      fromOverallXI: senderSnap ? computeOverallXI(senderSnap) : senderRec.overallXI,
      fromSnapshot: senderSnap
        ? structuredClone(senderSnap)
        : senderRec.lastSnapshot
          ? structuredClone(senderRec.lastSnapshot)
          : null,
      toUserId: targetUserId,
      toManagerName: targetRec.managerName,
      toClub: targetRec.club,
      toOverallXI: targetRec.overallXI,
      speedPreset,
      isRematch: false,
      roomCode: null,
      status: 'pending',
      createdAtMs: now,
      expiresAtMs: now + ttlMs,
      respondedAtMs: null,
    };

    this.invitesById.set(invite.id, invite);
    this.lastInviteByPair.set(pairKey, now);

    const pub = this.toPublicInvite(invite);
    const insRes = await this.store.insertDirectInvite(pub, user.supabaseClient);
    if (this.store.hasDatabaseConfigured() && !insRes.ok) {
      this.invitesById.delete(invite.id);
      return {
        ok: false,
        ...describeRoomError(
          'DB_ERROR',
          'Não foi possível salvar o convite online agora. Tente novamente.'
        ),
      };
    }
    this.sendToUserGlobal(targetUserId, { type: 'invite:received', invite: pub });

    return { ok: true, statusCode: 201, data: pub };
  }

  public async acceptDirectInvite(
    user: OnlineAuthUser,
    inviteId: string,
    body?: unknown
  ): Promise<ActionResult<{ invite: OnlineDirectInvite; room: OnlineRoomView }>> {
    this.sweepExpiredInvites();
    const forbidden = detectForbiddenMatchFields(body);
    if (forbidden) return { ok: false, statusCode: 400, error: forbidden };

    const inv = await this.hydrateInviteById(inviteId, user.supabaseClient);
    if (!inv) {
      return { ok: false, ...describeRoomError('INVITE_NOT_FOUND') };
    }
    if (inv.toUserId !== user.id) {
      return {
        ok: false,
        ...describeRoomError('FORBIDDEN', 'Apenas o técnico desafiado pode aceitar este convite.'),
      };
    }

    // Idempotência: se o usuário tocou duas vezes em Aceitar e a sala já existe, entra nela direto
    if (inv.status === 'accepted' && inv.roomCode) {
      const existingRoom = await this.hydrateRoomByCode(inv.roomCode, user.supabaseClient, true);
      if (
        existingRoom &&
        existingRoom.status !== 'expired' &&
        existingRoom.status !== 'cancelled'
      ) {
        return {
          ok: true,
          statusCode: 200,
          data: {
            invite: this.toPublicInvite(inv),
            room: this.buildRoomView(existingRoom, user.id),
          },
        };
      }
    }

    if (inv.status === 'expired') {
      return { ok: false, ...describeRoomError('INVITE_EXPIRED') };
    }
    if (inv.status === 'pending' && inv.expiresAtMs <= Date.now()) {
      const linkedRoom = inv.roomCode
        ? await this.hydrateRoomByCode(inv.roomCode, user.supabaseClient, true)
        : null;
      const roomStillActive =
        linkedRoom &&
        linkedRoom.status !== 'expired' &&
        linkedRoom.status !== 'cancelled' &&
        linkedRoom.expiresAtMs > Date.now();
      if (!roomStillActive) {
        inv.status = 'expired';
        await this.store.updateDirectInviteStatus(
          inv.id,
          { status: 'expired', respondedAt: new Date().toISOString() },
          user.supabaseClient
        );
        return { ok: false, ...describeRoomError('INVITE_EXPIRED') };
      }
    }
    if (inv.status !== 'pending') {
      return { ok: false, statusCode: 409, error: 'Este convite não está mais disponível.' };
    }

    await this.hydrateSocialForUser(user.id, user.supabaseClient);
    if (this.isBlockedBetween(inv.fromUserId, inv.toUserId)) {
      return { ok: false, statusCode: 403, error: 'Não foi possível aceitar este convite.' };
    }

    const payload = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    let acceptorSnap: OnlineTeamSnapshot | null = null;
    if (payload.teamSnapshot !== undefined && payload.teamSnapshot !== null) {
      const checked = validateAndFreezeTeamSnapshot(payload.teamSnapshot, user.displayName);
      if (!checked.ok) {
        return { ok: false, statusCode: 400, error: checked.error };
      }
      acceptorSnap = checked.data!;
      this.updateUserDirectoryFromSnapshot(user.id, user.displayName, acceptorSnap);
    }

    // Cancela sala de espera vazia anterior do próprio técnico (ex.: sala pública aberta antes de aceitar o convite)
    await this.cancelDanglingWaitingRoomsForUser(user.id, user.supabaseClient);

    this.queueEntries.delete(inv.fromUserId);
    this.queueEntries.delete(inv.toUserId);

    // Se já tem sala (ex.: revanche), hidrata e reutiliza essa sala
    let targetRoom: InternalRoom | null = inv.roomCode
      ? await this.hydrateRoomByCode(inv.roomCode, user.supabaseClient, true)
      : null;

    if (!targetRoom || targetRoom.status === 'expired' || targetRoom.status === 'cancelled') {
      const now = Date.now();
      const ttlMs = this.timing.challengeTtlMs ?? CHALLENGE_TTL_MS;
      const code = this.generateUniqueCode();
      const senderRec =
        this.usersDirectory.get(inv.fromUserId) ??
        (this.store.hasDatabaseConfigured()
          ? (await this.hydrateUserProfileFromDb(inv.fromUserId, user.supabaseClient)) ?? undefined
          : undefined);
      const acceptorRec = this.usersDirectory.get(inv.toUserId);

      // Quem aceita entra como host (mandante) para que o INSERT em online_challenges passe sempre no RLS (auth.uid() = host_user_id)
      const host = this.createParticipant(
        { id: user.id, displayName: user.displayName, supabaseClient: user.supabaseClient },
        'home'
      );
      host.draftSnapshot =
        acceptorSnap ?? (acceptorRec?.lastSnapshot ? structuredClone(acceptorRec.lastSnapshot) : null);

      const guest = this.createParticipant(
        { id: inv.fromUserId, displayName: inv.fromManagerName },
        'away'
      );
      guest.draftSnapshot = inv.fromSnapshot
        ? structuredClone(inv.fromSnapshot)
        : senderRec?.lastSnapshot
          ? structuredClone(senderRec.lastSnapshot)
          : null;

      targetRoom = {
        roomId: crypto.randomUUID(),
        code,
        visibility: 'private',
        status: 'ready_check',
        speedPreset: inv.speedPreset,
        createdAtMs: now,
        expiresAtMs: now + ttlMs,
        finishedAtMs: null,
        host,
        guest,
        match: null,
        rematchOfMatchId: null,
        rematchRoomCode: null,
        rematchRequestedBy: new Set<OnlineSide>(),
      };

      this.roomsByCode.set(code, targetRoom);
      const persistRes = await this.persistChallenge(targetRoom, 'upsert', user.supabaseClient);
      if (this.store.hasDatabaseConfigured() && !persistRes.ok) {
        this.roomsByCode.delete(code);
        return {
          ok: false,
          ...describeRoomError(
            persistRes.errorCode ?? 'DB_ERROR',
            'Não foi possível criar a sala do convite no servidor. Tente novamente.'
          ),
        };
      }
    }

    inv.status = 'accepted';
    inv.roomCode = targetRoom.code;
    inv.respondedAtMs = Date.now();

    await this.store.updateDirectInviteStatus(
      inv.id,
      {
        status: 'accepted',
        roomCode: targetRoom.code,
        respondedAt: new Date(inv.respondedAtMs).toISOString(),
      },
      user.supabaseClient
    );

    const pub = this.toPublicInvite(inv);
    const challengerRoomView = this.buildRoomView(targetRoom, inv.fromUserId);
    const acceptorRoomView = this.buildRoomView(targetRoom, user.id);

    this.sendToUserGlobal(inv.fromUserId, {
      type: 'invite:updated',
      invite: pub,
      room: challengerRoomView,
      message: `${inv.toManagerName} aceitou seu desafio! Entrando na sala #${targetRoom.code}.`,
    });
    this.sendToUserGlobal(user.id, {
      type: 'invite:updated',
      invite: pub,
      room: acceptorRoomView,
    });

    return {
      ok: true,
      statusCode: 200,
      data: { invite: pub, room: acceptorRoomView },
    };
  }

  public async declineDirectInvite(
    user: OnlineAuthUser,
    inviteId: string
  ): Promise<ActionResult<OnlineDirectInvite>> {
    this.sweepExpiredInvites();
    const inv = await this.hydrateInviteById(inviteId, user.supabaseClient);
    if (!inv) {
      return { ok: false, ...describeRoomError('INVITE_NOT_FOUND') };
    }
    if (inv.toUserId !== user.id) {
      return {
        ok: false,
        ...describeRoomError('FORBIDDEN', 'Apenas o técnico desafiado pode recusar este convite.'),
      };
    }
    if (inv.status === 'declined') {
      return { ok: true, statusCode: 200, data: this.toPublicInvite(inv) };
    }
    if (inv.status === 'expired') {
      return { ok: false, ...describeRoomError('INVITE_EXPIRED') };
    }
    if (inv.status !== 'pending') {
      return { ok: false, statusCode: 409, error: 'Este convite já foi encerrado.' };
    }

    inv.status = 'declined';
    inv.respondedAtMs = Date.now();
    await this.store.updateDirectInviteStatus(
      inv.id,
      {
        status: 'declined',
        respondedAt: new Date(inv.respondedAtMs).toISOString(),
      },
      user.supabaseClient
    );
    const pub = this.toPublicInvite(inv);

    // Mensagem gentil e sem constrangimento para quem desafiou
    this.sendToUserGlobal(inv.fromUserId, {
      type: 'invite:updated',
      invite: pub,
      message: `${inv.toManagerName}: oponente indisponível agora.`,
    });
    this.sendToUserGlobal(user.id, {
      type: 'invite:updated',
      invite: pub,
    });

    return { ok: true, statusCode: 200, data: pub };
  }

  public async cancelDirectInvite(
    user: OnlineAuthUser,
    inviteId: string
  ): Promise<ActionResult<OnlineDirectInvite>> {
    const inv = await this.hydrateInviteById(inviteId, user.supabaseClient);
    if (!inv) {
      return { ok: false, statusCode: 404, error: 'Convite não encontrado.' };
    }
    if (inv.fromUserId !== user.id) {
      return { ok: false, statusCode: 403, error: 'Apenas quem enviou pode cancelar o convite.' };
    }
    if (inv.status !== 'pending') {
      return { ok: true, statusCode: 200, data: this.toPublicInvite(inv) };
    }

    inv.status = 'cancelled';
    inv.respondedAtMs = Date.now();
    await this.store.updateDirectInviteStatus(
      inv.id,
      {
        status: 'cancelled',
        respondedAt: new Date(inv.respondedAtMs).toISOString(),
      },
      user.supabaseClient
    );
    const pub = this.toPublicInvite(inv);

    this.sendToUserGlobal(inv.toUserId, { type: 'invite:updated', invite: pub });
    this.sendToUserGlobal(user.id, { type: 'invite:updated', invite: pub });

    return { ok: true, statusCode: 200, data: pub };
  }

  public async getPrivacySettings(user: OnlineAuthUser): Promise<OnlinePrivacySettings> {
    await this.hydrateSocialForUser(user.id, user.supabaseClient);
    const rec = this.ensureUserDirectoryRecord(user.id, user.displayName);
    return {
      invitePrivacy: rec.invitePrivacy,
      blockedUsers: Array.from(rec.blocked.values()),
      friendIds: Array.from(rec.friends),
    };
  }

  public async updatePrivacySettings(
    user: OnlineAuthUser,
    body: unknown
  ): Promise<ActionResult<OnlinePrivacySettings>> {
    const payload = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const nextPrivacy = payload.invitePrivacy;
    if (nextPrivacy !== 'everyone' && nextPrivacy !== 'friends' && nextPrivacy !== 'nobody') {
      return {
        ok: false,
        statusCode: 400,
        error: 'Opção de privacidade inválida (use everyone, friends ou nobody).',
      };
    }
    const rec = this.ensureUserDirectoryRecord(user.id, user.displayName);
    rec.invitePrivacy = nextPrivacy;
    if (this.store.hasDatabaseConfigured()) {
      rec.lastProfileSyncAtMs = Date.now();
      await this.store.syncProfileIdentity(
        user.id,
        rec.managerName,
        rec.club?.id ?? null,
        rec.club?.nome ?? null,
        user.supabaseClient,
        {
          clubSnapshot: rec.club,
          overallXI: rec.overallXI,
          invitePrivacy: nextPrivacy,
        }
      );
    }
    return { ok: true, statusCode: 200, data: await this.getPrivacySettings(user) };
  }

  public async setFriendStatus(
    user: OnlineAuthUser,
    targetUserId: string,
    add: boolean
  ): Promise<ActionResult<OnlinePrivacySettings>> {
    const targetId = targetUserId.trim().slice(0, 80);
    if (!targetId || targetId === user.id) {
      return { ok: false, statusCode: 400, error: 'Usuário inválido.' };
    }
    await this.hydrateSocialForUser(user.id, user.supabaseClient);
    const rec = this.ensureUserDirectoryRecord(user.id, user.displayName);
    if (add) {
      if (this.isBlockedBetween(user.id, targetId)) {
        return { ok: false, statusCode: 403, error: 'Desbloqueie este técnico antes de adicioná-lo.' };
      }
      rec.friends.add(targetId);
    } else {
      rec.friends.delete(targetId);
    }
    await this.store.setFriendRelation(user.id, targetId, add, user.supabaseClient);
    return { ok: true, statusCode: 200, data: await this.getPrivacySettings(user) };
  }

  public async setBlockStatus(
    user: OnlineAuthUser,
    targetUserId: string,
    block: boolean
  ): Promise<ActionResult<OnlinePrivacySettings>> {
    const targetId = targetUserId.trim().slice(0, 80);
    if (!targetId || targetId === user.id) {
      return { ok: false, statusCode: 400, error: 'Usuário inválido.' };
    }
    await this.hydrateSocialForUser(user.id, user.supabaseClient);
    const rec = this.ensureUserDirectoryRecord(user.id, user.displayName);
    const targetRec = this.usersDirectory.get(targetId);

    if (block) {
      rec.friends.delete(targetId);
      targetRec?.friends.delete(user.id);
      rec.blocked.set(targetId, {
        userId: targetId,
        managerName: targetRec?.managerName || 'Técnico',
        clubName: targetRec?.club?.nome ?? null,
        blockedAt: new Date().toISOString(),
      });

      await Promise.all([
        this.store.setFriendRelation(user.id, targetId, false, user.supabaseClient),
        this.store.setBlockRelation(user.id, targetId, true, user.supabaseClient),
      ]);

      // Cancela convites pendentes entre os dois usuários
      for (const inv of this.invitesById.values()) {
        if (
          inv.status === 'pending' &&
          ((inv.fromUserId === user.id && inv.toUserId === targetId) ||
            (inv.fromUserId === targetId && inv.toUserId === user.id))
        ) {
          inv.status = 'cancelled';
          inv.respondedAtMs = Date.now();
          await this.store.updateDirectInviteStatus(
            inv.id,
            {
              status: 'cancelled',
              respondedAt: new Date(inv.respondedAtMs).toISOString(),
            },
            user.supabaseClient
          );
          this.sendToUserGlobal(inv.fromUserId, {
            type: 'invite:updated',
            invite: this.toPublicInvite(inv),
          });
          this.sendToUserGlobal(inv.toUserId, {
            type: 'invite:updated',
            invite: this.toPublicInvite(inv),
          });
        }
      }
      this.broadcastOpenRooms();
    } else {
      rec.blocked.delete(targetId);
      await this.store.setBlockRelation(user.id, targetId, false, user.supabaseClient);
      this.broadcastOpenRooms();
    }

    return { ok: true, statusCode: 200, data: await this.getPrivacySettings(user) };
  }
}

export const sharedOnlineMatchManager = new OnlineMatchManager();
