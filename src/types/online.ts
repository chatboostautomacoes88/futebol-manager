import type {
  Club,
  ClubTactics,
  Division,
  FormationId,
  JerseyPattern,
  MatchEvent,
  MatchStats,
  Mentality,
  PassingStyle,
  Player,
  PressingStyle,
} from './game.ts';

export type OnlineModeKind = 'friendly' | 'matchmaking' | 'league';

export type OnlineSpeedPreset = 'rapido' | 'normal' | 'classico';

export const ONLINE_SPEED_CONFIG: Record<
  OnlineSpeedPreset,
  {
    label: string;
    durationLabel: string;
    msPerMinute: number;
    halftimeMs: number;
  }
> = {
  rapido: {
    label: 'Rápido',
    durationLabel: '~2 min',
    msPerMinute: 1200,
    halftimeMs: 15_000,
  },
  normal: {
    label: 'Padrão',
    durationLabel: '~3,5 min',
    msPerMinute: 2200,
    halftimeMs: 20_000,
  },
  classico: {
    label: 'Clássico',
    durationLabel: '~4,5 min',
    msPerMinute: 2900,
    halftimeMs: 25_000,
  },
};

export type OnlineReactionId = 'boa' | 'quase' | 'fogo' | 'defesa' | 'golaco';

export const ONLINE_REACTIONS: ReadonlyArray<{
  id: OnlineReactionId;
  emoji: string;
  label: string;
}> = [
  { id: 'boa', emoji: '👏', label: 'Boa!' },
  { id: 'quase', emoji: '😱', label: 'Quase!' },
  { id: 'fogo', emoji: '🔥', label: 'Jogaço!' },
  { id: 'defesa', emoji: '🧤', label: 'Defesaça!' },
  { id: 'golaco', emoji: '⚽', label: 'Golaço!' },
];

export type OnlineChallengeStatus =
  | 'waiting'
  | 'ready_check'
  | 'live'
  | 'halftime'
  | 'finished'
  | 'abandoned'
  | 'expired'
  | 'cancelled';

export type OnlineParticipantPresence = 'waiting' | 'selecting' | 'ready' | 'playing' | 'disconnected';

export type OnlineSide = 'home' | 'away';

export interface OnlineKitColors {
  corPrimaria: string;
  corSecundaria: string;
  corTerciaria?: string;
  padraoCamisa?: JerseyPattern;
}

export interface OnlineClubSnapshot {
  id: string;
  nome: string;
  nomeCompleto?: string;
  sigla: string;
  divisao: Division;
  reputacao: number;
  estadio: string;
  capacidadeEstadio: number;
  corPrimaria: string;
  corSecundaria: string;
  corTerciaria?: string;
  padraoEscudo: Club['padraoEscudo'];
  padraoCamisa?: JerseyPattern;
  logoUrl?: string;
}

/**
 * Foto imutável (congelada) do time da carreira de um jogador no momento em que marca "Pronto".
 * Editar a carreira depois não altera este snapshot, e o amistoso nunca altera a carreira original.
 */
export interface OnlineTeamSnapshot {
  careerId: string;
  careerSeasonYear: number;
  managerName: string;
  club: OnlineClubSnapshot;
  tatica: ClubTactics;
  players: Player[];
  frozenAt: string;
}

export interface OnlineParticipantView {
  userId: string;
  managerName: string;
  side: OnlineSide;
  careerId: string | null;
  club: OnlineClubSnapshot | null;
  formation: FormationId | null;
  overallXI: number | null;
  ready: boolean;
  halftimeReady: boolean;
  connected: boolean;
  aiTakeover: boolean;
  disconnectedAt: string | null;
  abandonDeadlineAt: string | null;
  status: OnlineParticipantPresence;
}

export interface OnlineLiveTeamView {
  side: OnlineSide;
  clubId: string;
  displayClubId: string;
  clubNome: string;
  clubSigla: string;
  club: OnlineClubSnapshot;
  kitOverride: OnlineKitColors | null;
  tatica: {
    formacao: FormationId;
    mentalidade: Mentality;
    estiloPasse: PassingStyle;
    marcacao: PressingStyle;
  };
  onPitchIds: string[];
  benchIds: string[];
  subbedOutIds: string[];
  sentOffIds: string[];
  injuredIds: Record<string, 'LEVE' | 'GRAVE'>;
  yellowCards: Record<string, number>;
  substitutionsUsed: number;
  subWindowsUsed: number;
  lastSubWindowMinute: number | null;
}

export interface OnlineLiveMatchView {
  matchId: string;
  seed: string;
  estadio: string;
  status: 'live' | 'halftime' | 'finished' | 'abandoned';
  minuto: number;
  serverTimeMs: number;
  halftimeEndsAtMs: number | null;
  homeGols: number;
  awayGols: number;
  home: OnlineLiveTeamView;
  away: OnlineLiveTeamView;
  playersById: Record<string, Player>;
  liveEnergy: Record<string, number>;
  ratings: Record<string, number>;
  stats: MatchStats;
  eventos: MatchEvent[];
  lastEventSeq: number;
  winnerSide: OnlineSide | 'draw' | null;
  winnerUserId: string | null;
  abandonedBySide: OnlineSide | null;
  outcomeType: 'normal' | 'abandonment' | null;
  startedAt: string;
  finishedAt: string | null;
}

export type OnlineRoomVisibility = 'public' | 'private';

export type OnlineInvitePrivacy = 'everyone' | 'friends' | 'nobody';

export type OnlineUserPresenceStatus = 'online' | 'in_room' | 'in_match' | 'offline';

export type OnlineInviteStatus = 'pending' | 'accepted' | 'declined' | 'expired' | 'cancelled';

export type OnlineRoomErrorCode =
  | 'INVALID_CODE'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_EXPIRED'
  | 'ROOM_CANCELLED'
  | 'ROOM_FULL'
  | 'ROOM_STARTED'
  | 'FORBIDDEN'
  | 'CONNECTION_ERROR'
  | 'DB_ERROR'
  | 'INVITE_NOT_FOUND'
  | 'INVITE_EXPIRED'
  | 'RATE_LIMITED'
  | 'VALIDATION_ERROR';

export interface OnlineRoomView {
  roomId: string;
  code: string;
  mode: OnlineModeKind;
  visibility: OnlineRoomVisibility;
  status: OnlineChallengeStatus;
  speedPreset: OnlineSpeedPreset;
  expiresAt: string;
  createdAt: string;
  serverTimeMs: number;
  dbNow?: string;
  host: OnlineParticipantView;
  guest: OnlineParticipantView | null;
  yourSide: OnlineSide | null;
  match: OnlineLiveMatchView | null;
  rematchRoomCode: string | null;
  rematchRequestedBy: OnlineSide[];
}

export interface OnlineReactionBroadcast {
  id: string;
  roomCode: string;
  side: OnlineSide;
  userId: string;
  managerName: string;
  reactionId: OnlineReactionId;
  emoji: string;
  label: string;
  sentAt: string;
}

export interface OnlineProfileStats {
  userId: string;
  managerName: string;
  activeClubId: string | null;
  activeClubName: string | null;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  matchesPlayed: number;
  invitePrivacy?: OnlineInvitePrivacy;
  /** Reservado para futuras fases (ranking / matchmaking) */
  ratingElo: number | null;
  divisionTier: string | null;
}

export interface OnlineMatchHistoryEntry {
  id: string;
  matchId: string;
  hostUserId: string;
  guestUserId: string;
  hostManagerName: string;
  guestManagerName: string;
  hostClubId: string;
  hostClubName: string;
  guestClubId: string;
  guestClubName: string;
  homeGoals: number;
  awayGoals: number;
  winnerUserId: string | null;
  outcomeType: 'normal' | 'abandonment';
  playedAt: string;
}

export interface OnlineActiveRoomSummary {
  code: string;
  visibility: OnlineRoomVisibility;
  status: OnlineChallengeStatus;
  speedPreset: OnlineSpeedPreset;
  hostManagerName: string;
  hostClubName: string | null;
  guestManagerName: string | null;
  guestClubName: string | null;
  expiresAt: string;
  createdAt: string;
}

/**
 * Entrada pública de diretório (NUNCA expõe e-mail nem dados pessoais da conta).
 */
export interface OnlineUserDirectoryEntry {
  userId: string;
  managerName: string;
  club: OnlineClubSnapshot | null;
  overallXI: number | null;
  presenceStatus: OnlineUserPresenceStatus;
  isFriend: boolean;
  isRecentOpponent: boolean;
  lastPlayedAt: string | null;
}

export interface OnlineOpenRoomEntry {
  code: string;
  visibility: 'public';
  speedPreset: OnlineSpeedPreset;
  hostUserId: string;
  hostManagerName: string;
  hostClub: OnlineClubSnapshot | null;
  hostOverallXI: number | null;
  hostFormation: FormationId | null;
  createdAt: string;
  expiresAt: string;
}

export interface OnlineDirectInvite {
  id: string;
  fromUserId: string;
  fromManagerName: string;
  fromClub: OnlineClubSnapshot | null;
  fromOverallXI: number | null;
  toUserId: string;
  toManagerName: string;
  toClub: OnlineClubSnapshot | null;
  toOverallXI: number | null;
  speedPreset: OnlineSpeedPreset;
  isRematch: boolean;
  roomCode: string | null;
  status: OnlineInviteStatus;
  createdAt: string;
  expiresAt: string;
  respondedAt: string | null;
}

export interface OnlineQueueStatus {
  inQueue: boolean;
  joinedAtMs: number | null;
  overallXI: number | null;
  currentRange: number;
  waitingSeconds: number;
  speedPreset: OnlineSpeedPreset;
  timedOut: boolean;
}

export interface OnlineBlockedUserSummary {
  userId: string;
  managerName: string;
  clubName: string | null;
  blockedAt: string;
}

export interface OnlinePrivacySettings {
  invitePrivacy: OnlineInvitePrivacy;
  blockedUsers: OnlineBlockedUserSummary[];
  friendIds: string[];
}

/** Mensagens enviadas do cliente para o servidor via WebSocket (/ws/online) */
export type OnlineClientWsMessage =
  | {
      type: 'auth';
      accessToken: string;
      roomCode?: string;
      presence?: {
        managerName: string;
        club: OnlineClubSnapshot | null;
        overallXI: number | null;
      };
    }
  | {
      type: 'presence:update';
      managerName: string;
      club: OnlineClubSnapshot | null;
      overallXI: number | null;
    }
  | { type: 'ping'; clientTimeMs: number }
  | { type: 'intent:tactics'; patch: Partial<{ formacao: FormationId; mentalidade: Mentality; estiloPasse: PassingStyle; marcacao: PressingStyle }> }
  | { type: 'intent:sub'; outPlayerId: string; inPlayerId: string }
  | { type: 'intent:halftime_ready' }
  | { type: 'intent:reaction'; reactionId: OnlineReactionId }
  | { type: 'room:sync_request' };

/** Mensagens transmitidas pelo servidor autoritativo para os clientes via WebSocket */
export type OnlineServerWsMessage =
  | { type: 'auth:ok'; userId: string; room: OnlineRoomView }
  | {
      type: 'presence:ready';
      userId: string;
      serverTimeMs: number;
      openRooms: OnlineOpenRoomEntry[];
      receivedInvites: OnlineDirectInvite[];
      sentInvites: OnlineDirectInvite[];
      queue: OnlineQueueStatus;
      onlineCount: number;
    }
  | { type: 'auth:error'; error: string; code?: string }
  | { type: 'pong'; serverTimeMs: number; clientTimeMs: number }
  | { type: 'room:state'; room: OnlineRoomView }
  | { type: 'rooms:open'; rooms: OnlineOpenRoomEntry[]; onlineCount: number }
  | { type: 'queue:status'; queue: OnlineQueueStatus }
  | { type: 'queue:matched'; room: OnlineRoomView }
  | { type: 'queue:timeout'; queue: OnlineQueueStatus; message: string }
  | { type: 'invite:received'; invite: OnlineDirectInvite }
  | { type: 'invite:updated'; invite: OnlineDirectInvite; room?: OnlineRoomView | null; message?: string }
  | { type: 'match:reaction'; reaction: OnlineReactionBroadcast }
  | { type: 'intent:rejected'; action: string; error: string }
  | { type: 'notice'; message: string; tone?: 'info' | 'warning' | 'success' };
