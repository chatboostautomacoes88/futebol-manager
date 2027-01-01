import type {
  ClubTactics,
  Division,
  FormationId,
  JerseyPattern,
  Mentality,
  PassingStyle,
  Player,
  PlayerPosition,
  PressingStyle,
} from '../../types/game.ts';
import {
  ONLINE_REACTIONS,
  type OnlineClubSnapshot,
  type OnlineKitColors,
  type OnlineReactionId,
  type OnlineSpeedPreset,
  type OnlineTeamSnapshot,
} from '../../types/online.ts';

const VALID_FORMATIONS = new Set<FormationId>([
  '4-3-3',
  '4-4-2',
  '4-2-3-1',
  '3-5-2',
  '4-1-4-1',
  '5-3-2',
]);
const VALID_MENTALITIES = new Set<Mentality>(['Retranca', 'Equilibrado', 'Ofensivo']);
const VALID_PASSING = new Set<PassingStyle>(['Curto', 'Misto', 'Longo']);
const VALID_PRESSING = new Set<PressingStyle>(['Leve', 'Normal', 'Pressão Alta']);
const VALID_POSITIONS = new Set<PlayerPosition>(['GOL', 'ZAG', 'LAT', 'MEI', 'ATA']);
const VALID_SPEEDS = new Set<OnlineSpeedPreset>(['rapido', 'normal', 'classico']);
const VALID_REACTIONS = new Set<OnlineReactionId>(ONLINE_REACTIONS.map((r) => r.id));
const VALID_PATTERNS = new Set<JerseyPattern>([
  'lisa',
  'listrada-vertical',
  'listrada-horizontal',
  'faixa-diagonal',
  'faixa-horizontal',
]);
const VALID_CREST_PATTERNS = new Set([
  'vertical-stripes',
  'horizontal-hoops',
  'diagonal-sash',
  'halves',
  'solid-border',
  'tricolor',
]);

const FORBIDDEN_CLIENT_KEYS = [
  'homeGols',
  'awayGols',
  'homeGoals',
  'awayGoals',
  'score',
  'placar',
  'winner',
  'winnerSide',
  'winnerUserId',
  'minuto',
  'minute',
  'finalizado',
  'stats',
  'ratings',
  'eventos',
  'outcomeType',
  'seed',
  'result',
  'resultado',
];

const SAFE_ID_REGEX = /^[a-zA-Z0-9_.:-]{1,120}$/;
const ROOM_CODE_REGEX = /^[A-Z0-9]{4,12}$/;
const HEX_COLOR_REGEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export interface ValidationResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export function sanitizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!ROOM_CODE_REGEX.test(clean)) return null;
  return clean;
}

export function sanitizeSpeedPreset(raw: unknown): OnlineSpeedPreset {
  if (typeof raw === 'string' && VALID_SPEEDS.has(raw as OnlineSpeedPreset)) {
    return raw as OnlineSpeedPreset;
  }
  return 'normal';
}

export function validateReactionId(raw: unknown): OnlineReactionId | null {
  if (typeof raw !== 'string') return null;
  return VALID_REACTIONS.has(raw as OnlineReactionId) ? (raw as OnlineReactionId) : null;
}

/**
 * Anti-trapaça: bloqueia imediatamente qualquer payload do cliente que tente injetar
 * placar, resultado, gols, minuto ou estatísticas — somente o servidor apita o jogo.
 */
export function detectForbiddenMatchFields(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;
  for (const key of FORBIDDEN_CLIENT_KEYS) {
    if (Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined) {
      return `Campo não permitido enviado pelo cliente (${key}). Somente o servidor decide placar, minuto e resultado.`;
    }
  }
  return null;
}

function sanitizeSafeHttpUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1024) return undefined;
  if (/^(javascript|data|vbscript|blob):/i.test(trimmed)) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw === 'string' && HEX_COLOR_REGEX.test(raw.trim())) {
    return raw.trim();
  }
  return fallback;
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function assertFiniteRange(
  val: unknown,
  min: number,
  max: number,
  label: string
): ValidationResult<number> {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    return { ok: false, error: `${label} inválido na escalação.` };
  }
  if (val < min || val > max) {
    return {
      ok: false,
      error: `${label} fora dos limites permitidos (${min}–${max}).`,
    };
  }
  return { ok: true, data: Math.round(val) };
}

export function validateTacticsPatch(
  raw: unknown
): ValidationResult<Partial<{ formacao: FormationId; mentalidade: Mentality; estiloPasse: PassingStyle; marcacao: PressingStyle }>> {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Ajuste tático inválido.' };
  }
  const forbidden = detectForbiddenMatchFields(raw);
  if (forbidden) {
    return { ok: false, error: forbidden };
  }
  const obj = raw as Record<string, unknown>;
  const patch: Partial<{
    formacao: FormationId;
    mentalidade: Mentality;
    estiloPasse: PassingStyle;
    marcacao: PressingStyle;
  }> = {};

  if (obj.formacao !== undefined) {
    if (typeof obj.formacao !== 'string' || !VALID_FORMATIONS.has(obj.formacao as FormationId)) {
      return { ok: false, error: 'Formação tática inválida.' };
    }
    patch.formacao = obj.formacao as FormationId;
  }
  if (obj.mentalidade !== undefined) {
    if (typeof obj.mentalidade !== 'string' || !VALID_MENTALITIES.has(obj.mentalidade as Mentality)) {
      return { ok: false, error: 'Mentalidade tática inválida.' };
    }
    patch.mentalidade = obj.mentalidade as Mentality;
  }
  if (obj.estiloPasse !== undefined) {
    if (typeof obj.estiloPasse !== 'string' || !VALID_PASSING.has(obj.estiloPasse as PassingStyle)) {
      return { ok: false, error: 'Estilo de passe inválido.' };
    }
    patch.estiloPasse = obj.estiloPasse as PassingStyle;
  }
  if (obj.marcacao !== undefined) {
    if (typeof obj.marcacao !== 'string' || !VALID_PRESSING.has(obj.marcacao as PressingStyle)) {
      return { ok: false, error: 'Estilo de marcação inválido.' };
    }
    patch.marcacao = obj.marcacao as PressingStyle;
  }

  if (Object.keys(patch).length === 0) {
    return { ok: false, error: 'Nenhuma alteração tática informada.' };
  }
  return { ok: true, data: patch };
}

/**
 * Valida rigorosamente a foto congelada (snapshot) do time enviada ao marcar "Pronto":
 * - Rejeita campos proibidos de placar/resultado
 * - Exige exatamente 11 titulares únicos presentes no elenco
 * - Exige banco com até 12 jogadores únicos, sem sobrepor titulares
 * - Exige ao menos 1 goleiro entre os titulares ou alerta/valida posições válidas
 * - Valida limites de atributos (1–99), energia (15–100) e moral (0–100)
 */
export function validateAndFreezeTeamSnapshot(
  raw: unknown,
  fallbackManagerName: string
): ValidationResult<OnlineTeamSnapshot> {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Dados do time da carreira ausentes.' };
  }
  const forbidden = detectForbiddenMatchFields(raw);
  if (forbidden) {
    return { ok: false, error: forbidden };
  }

  const obj = raw as Record<string, unknown>;
  const careerId =
    typeof obj.careerId === 'string' && SAFE_ID_REGEX.test(obj.careerId.trim())
      ? obj.careerId.trim()
      : '';
  if (!careerId) {
    return { ok: false, error: 'Identificador da carreira inválido.' };
  }

  const careerSeasonYear = clampInt(obj.careerSeasonYear, 2000, 2200, 2026);
  const managerName =
    typeof obj.managerName === 'string' && obj.managerName.trim()
      ? obj.managerName.trim().slice(0, 60)
      : fallbackManagerName.trim().slice(0, 60) || 'Treinador';

  // Valida clube
  const rawClub = obj.club as Record<string, unknown> | undefined;
  if (!rawClub || typeof rawClub !== 'object') {
    return { ok: false, error: 'Clube da carreira inválido.' };
  }
  const clubId =
    typeof rawClub.id === 'string' && SAFE_ID_REGEX.test(rawClub.id.trim())
      ? rawClub.id.trim()
      : '';
  const clubNome =
    typeof rawClub.nome === 'string' && rawClub.nome.trim()
      ? rawClub.nome.trim().slice(0, 80)
      : '';
  const clubSigla =
    typeof rawClub.sigla === 'string' && rawClub.sigla.trim()
      ? rawClub.sigla.trim().toUpperCase().slice(0, 5)
      : '';
  if (!clubId || !clubNome || !clubSigla) {
    return { ok: false, error: 'Clube precisa ter ID, nome e sigla válidos.' };
  }

  const repCheck = assertFiniteRange(rawClub.reputacao ?? 70, 1, 100, 'Reputação do clube');
  if (!repCheck.ok) return { ok: false, error: repCheck.error };

  const divisao: Division = rawClub.divisao === 'B' ? 'B' : 'A';
  const club: OnlineClubSnapshot = {
    id: clubId,
    nome: clubNome,
    nomeCompleto:
      typeof rawClub.nomeCompleto === 'string' && rawClub.nomeCompleto.trim()
        ? rawClub.nomeCompleto.trim().slice(0, 120)
        : clubNome,
    sigla: clubSigla,
    divisao,
    reputacao: repCheck.data!,
    estadio:
      typeof rawClub.estadio === 'string' && rawClub.estadio.trim()
        ? rawClub.estadio.trim().slice(0, 100)
        : 'Arena Brazuka',
    capacidadeEstadio: clampInt(rawClub.capacidadeEstadio, 5000, 120000, 35000),
    corPrimaria: sanitizeHexColor(rawClub.corPrimaria, '#10B981'),
    corSecundaria: sanitizeHexColor(rawClub.corSecundaria, '#FFFFFF'),
    corTerciaria: rawClub.corTerciaria
      ? sanitizeHexColor(rawClub.corTerciaria, '#0F172A')
      : undefined,
    padraoEscudo:
      typeof rawClub.padraoEscudo === 'string' && VALID_CREST_PATTERNS.has(rawClub.padraoEscudo)
        ? (rawClub.padraoEscudo as OnlineClubSnapshot['padraoEscudo'])
        : 'solid-border',
    padraoCamisa:
      typeof rawClub.padraoCamisa === 'string' &&
      VALID_PATTERNS.has(rawClub.padraoCamisa as JerseyPattern)
        ? (rawClub.padraoCamisa as JerseyPattern)
        : undefined,
    logoUrl: sanitizeSafeHttpUrl(rawClub.logoUrl),
  };

  // Valida tática
  const rawTatica = obj.tatica as Record<string, unknown> | undefined;
  if (!rawTatica || typeof rawTatica !== 'object') {
    return { ok: false, error: 'Tática do clube ausente.' };
  }
  if (
    typeof rawTatica.formacao !== 'string' ||
    !VALID_FORMATIONS.has(rawTatica.formacao as FormationId)
  ) {
    return { ok: false, error: 'Formação tática inválida.' };
  }
  if (
    typeof rawTatica.mentalidade !== 'string' ||
    !VALID_MENTALITIES.has(rawTatica.mentalidade as Mentality)
  ) {
    return { ok: false, error: 'Mentalidade tática inválida.' };
  }
  const estiloPasse: PassingStyle =
    typeof rawTatica.estiloPasse === 'string' &&
    VALID_PASSING.has(rawTatica.estiloPasse as PassingStyle)
      ? (rawTatica.estiloPasse as PassingStyle)
      : 'Misto';
  const marcacao: PressingStyle =
    typeof rawTatica.marcacao === 'string' &&
    VALID_PRESSING.has(rawTatica.marcacao as PressingStyle)
      ? (rawTatica.marcacao as PressingStyle)
      : 'Normal';

  // Valida jogadores do elenco
  if (!Array.isArray(obj.players) || obj.players.length < 11 || obj.players.length > 45) {
    return {
      ok: false,
      error: 'O elenco do amistoso precisa ter entre 11 e 45 jogadores válidos.',
    };
  }

  const players: Player[] = [];
  const playerIds = new Set<string>();

  for (const rawP of obj.players) {
    if (!rawP || typeof rawP !== 'object') {
      return { ok: false, error: 'Jogador inválido no elenco.' };
    }
    const p = rawP as Record<string, unknown>;
    const pid = typeof p.id === 'string' && SAFE_ID_REGEX.test(p.id.trim()) ? p.id.trim() : '';
    const nome = typeof p.nome === 'string' && p.nome.trim() ? p.nome.trim().slice(0, 80) : '';
    if (!pid || !nome) {
      return { ok: false, error: 'Todos os jogadores precisam de ID e nome válidos.' };
    }
    if (playerIds.has(pid)) {
      return { ok: false, error: `Jogador duplicado no elenco (${nome}).` };
    }
    if (typeof p.posicao !== 'string' || !VALID_POSITIONS.has(p.posicao as PlayerPosition)) {
      return { ok: false, error: `Posição inválida para ${nome}.` };
    }

    const attrs = p.atributos as Record<string, unknown> | undefined;
    if (!attrs || typeof attrs !== 'object') {
      return { ok: false, error: `Atributos ausentes para ${nome}.` };
    }

    const ataque = assertFiniteRange(attrs.ataque, 1, 99, `Ataque de ${nome}`);
    const defesa = assertFiniteRange(attrs.defesa, 1, 99, `Defesa de ${nome}`);
    const passe = assertFiniteRange(attrs.passe, 1, 99, `Passe de ${nome}`);
    const fisico = assertFiniteRange(attrs.fisico, 1, 99, `Físico de ${nome}`);
    const goleiro = assertFiniteRange(attrs.goleiro, 1, 99, `Goleiro de ${nome}`);
    const moral = assertFiniteRange(attrs.moral ?? 75, 0, 100, `Moral de ${nome}`);
    const energia = assertFiniteRange(attrs.energia ?? 90, 15, 100, `Energia de ${nome}`);
    const overall = assertFiniteRange(p.overall, 1, 99, `Overall de ${nome}`);

    for (const check of [ataque, defesa, passe, fisico, goleiro, moral, energia, overall]) {
      if (!check.ok) return { ok: false, error: check.error };
    }

    const secPos = Array.isArray(p.posicoesSecundarias)
      ? (p.posicoesSecundarias.filter(
          (sp): sp is PlayerPosition =>
            typeof sp === 'string' && VALID_POSITIONS.has(sp as PlayerPosition)
        ) as PlayerPosition[])
      : [];

    playerIds.add(pid);
    players.push({
      id: pid,
      clubId: club.id,
      nome,
      idade: clampInt(p.idade, 15, 48, 24),
      nacionalidade:
        typeof p.nacionalidade === 'string' && p.nacionalidade.trim()
          ? p.nacionalidade.trim().slice(0, 40)
          : 'Brasil',
      pePreferido:
        p.pePreferido === 'Esquerdo' || p.pePreferido === 'Ambidestro' ? p.pePreferido : 'Direito',
      posicao: p.posicao as PlayerPosition,
      posicoesSecundarias: secPos,
      papelElenco: 'TITULAR',
      ehBaseOuCoringa: Boolean(p.ehBaseOuCoringa),
      numeroCamisa: clampInt(p.numeroCamisa, 1, 99, players.length + 1),
      overall: overall.data!,
      potencial: clampInt(p.potencial, overall.data!, 99, overall.data!),
      valorMercado: clampInt(p.valorMercado, 0, 1_000_000_000, 1_000_000),
      salarioMensal: clampInt(p.salarioMensal, 0, 50_000_000, 50_000),
      contratoAteAno: clampInt(p.contratoAteAno, 2024, 2100, careerSeasonYear + 2),
      listadoTransferencia: false,
      atributos: {
        ataque: ataque.data!,
        defesa: defesa.data!,
        passe: passe.data!,
        fisico: fisico.data!,
        goleiro: goleiro.data!,
        moral: moral.data!,
        energia: energia.data!,
      },
      lesionadoRodadas: 0,
      suspensoRodadas: 0,
      estatisticas: {
        jogos: 0,
        gols: 0,
        assistencias: 0,
        cartoesAmarelos: 0,
        cartoesVermelhos: 0,
        notaMedia: 6.3,
      },
    });
  }

  // Valida titularesIds: EXATAMENTE 11 únicos pertencentes ao elenco
  if (!Array.isArray(rawTatica.titularesIds) || rawTatica.titularesIds.length !== 11) {
    return {
      ok: false,
      error: 'A escalação titular precisa ter exatamente 11 jogadores.',
    };
  }
  const titularesIds: string[] = [];
  const titularesSet = new Set<string>();
  for (const rawId of rawTatica.titularesIds) {
    if (typeof rawId !== 'string' || !playerIds.has(rawId)) {
      return {
        ok: false,
        error: 'A escalação contém jogador fora do elenco da carreira.',
      };
    }
    if (titularesSet.has(rawId)) {
      return {
        ok: false,
        error: 'Jogadores duplicados não são permitidos entre os 11 titulares.',
      };
    }
    titularesSet.add(rawId);
    titularesIds.push(rawId);
  }

  // Garante pelo menos 1 goleiro entre os titulares se houver goleiro no elenco
  const hasGkInSquad = players.some((p) => p.posicao === 'GOL');
  const hasGkInStarters = titularesIds.some((id) => {
    const found = players.find((p) => p.id === id);
    return found?.posicao === 'GOL';
  });
  if (hasGkInSquad && !hasGkInStarters) {
    return {
      ok: false,
      error: 'Escale pelo menos 1 goleiro (GOL) entre os 11 titulares.',
    };
  }

  // Valida reservasIds: até 12 únicos, sem sobrepor titulares
  const rawReservas = Array.isArray(rawTatica.reservasIds) ? rawTatica.reservasIds : [];
  if (rawReservas.length > 12) {
    return {
      ok: false,
      error: 'O banco de reservas aceita no máximo 12 jogadores.',
    };
  }
  const reservasIds: string[] = [];
  const reservasSet = new Set<string>();
  for (const rawId of rawReservas) {
    if (typeof rawId !== 'string' || !playerIds.has(rawId)) {
      return {
        ok: false,
        error: 'O banco de reservas contém jogador fora do elenco da carreira.',
      };
    }
    if (titularesSet.has(rawId) || reservasSet.has(rawId)) {
      return {
        ok: false,
        error: 'Um jogador não pode estar duplicado entre titulares e banco.',
      };
    }
    reservasSet.add(rawId);
    reservasIds.push(rawId);
  }

  const tatica: ClubTactics = {
    formacao: rawTatica.formacao as FormationId,
    mentalidade: rawTatica.mentalidade as Mentality,
    estiloPasse,
    marcacao,
    titularesIds,
    reservasIds,
  };

  return {
    ok: true,
    data: {
      careerId,
      careerSeasonYear,
      managerName,
      club,
      tatica,
      players,
      frozenAt: new Date().toISOString(),
    },
  };
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = (hex || '').replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0,
    ];
  }
  if (clean.length !== 6) return [30, 41, 59];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

function colorDistance(hexA: string, hexB: string): number {
  const [r1, g1, b1] = parseHexRgb(hexA);
  const [r2, g2, b2] = parseHexRgb(hexB);
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}

/**
 * Resolve conflito visual de uniformes (incluindo confrontos com o MESMO clube):
 * mantém os escudos originais, mas aplica cores de camisa de alto contraste para o visitante.
 */
export function resolveAwayKitConflict(
  hostClub: OnlineClubSnapshot,
  guestClub: OnlineClubSnapshot
): OnlineKitColors | null {
  const sameClub = hostClub.id === guestClub.id;
  const dist = colorDistance(hostClub.corPrimaria, guestClub.corPrimaria);
  if (!sameClub && dist >= 115) {
    return null;
  }

  // Escolhe kit visitante de alto contraste contra o primário do mandante
  const candidates: OnlineKitColors[] = [
    {
      corPrimaria: '#F8FAFC',
      corSecundaria: guestClub.corPrimaria,
      corTerciaria: '#0F172A',
      padraoCamisa: 'lisa',
    },
    {
      corPrimaria: '#0F172A',
      corSecundaria: '#38BDF8',
      corTerciaria: '#F8FAFC',
      padraoCamisa: 'lisa',
    },
    {
      corPrimaria: '#FACC15',
      corSecundaria: '#0F172A',
      corTerciaria: '#1E293B',
      padraoCamisa: 'lisa',
    },
  ];

  let best = candidates[0];
  let bestDist = -1;
  for (const cand of candidates) {
    const d = colorDistance(hostClub.corPrimaria, cand.corPrimaria);
    if (d > bestDist) {
      bestDist = d;
      best = cand;
    }
  }
  return best;
}

export function computeOverallXI(snapshot: OnlineTeamSnapshot): number {
  const playerMap = new Map(snapshot.players.map((p) => [p.id, p]));
  const starters = snapshot.tatica.titularesIds
    .map((id) => playerMap.get(id))
    .filter((p): p is Player => Boolean(p));
  if (starters.length === 0) return 0;
  const avg = starters.reduce((acc, p) => acc + p.overall, 0) / starters.length;
  return Math.round(avg * 10) / 10;
}
