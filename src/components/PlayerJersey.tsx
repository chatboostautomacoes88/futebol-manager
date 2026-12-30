import { useId } from 'react';
import { Club, CrestPattern, JerseyPattern, Player } from '../types';

export interface PlayerJerseyProps {
  player?: Pick<Player, 'nome' | 'posicao' | 'numeroCamisa'> & { clubId?: string };
  club?: Pick<Club, 'corPrimaria' | 'corSecundaria' | 'corTerciaria' | 'padraoEscudo' | 'padraoCamisa'> | null;
  shirtNumber?: number;
  position?: Player['posicao'];
  playerName?: string;
  isFreeAgent?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

export interface ResolvedJerseyVisual {
  primary: string;
  secondary: string;
  tertiary: string;
  pattern: JerseyPattern;
  label: string;
  isGoalkeeper: boolean;
  isFreeAgent: boolean;
  textColor: string;
  textStroke: string;
  needsNumberPlate: boolean;
}

const SIZE_MAP = {
  xs: { px: 28, fontSize: 22 },
  sm: { px: 36, fontSize: 21 },
  md: { px: 46, fontSize: 20 },
  lg: { px: 64, fontSize: 20 },
  xl: { px: 84, fontSize: 20 },
};

const GOALKEEPER_PALETTES: Array<{ body: string; trim: string }> = [
  { body: '#84CC16', trim: '#1E293B' }, // Verde-limão goleiro
  { body: '#F59E0B', trim: '#1E293B' }, // Amarelo-ouro goleiro
  { body: '#06B6D4', trim: '#0F172A' }, // Azul-ciano goleiro
  { body: '#7C3AED', trim: '#F8FAFC' }, // Roxo goleiro
  { body: '#F97316', trim: '#0F172A' }, // Laranja goleiro
];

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

function getLuminance(hex: string): number {
  const [r, g, b] = parseHexRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function colorDistance(hexA: string, hexB: string): number {
  const [r1, g1, b1] = parseHexRgb(hexA);
  const [r2, g2, b2] = parseHexRgb(hexB);
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}

export function inferJerseyPatternFromCrest(
  padraoCamisa?: JerseyPattern,
  padraoEscudo?: CrestPattern
): JerseyPattern {
  if (padraoCamisa) return padraoCamisa;
  switch (padraoEscudo) {
    case 'vertical-stripes':
    case 'halves':
      return 'listrada-vertical';
    case 'horizontal-hoops':
      return 'listrada-horizontal';
    case 'diagonal-sash':
      return 'faixa-diagonal';
    case 'tricolor':
      return 'faixa-horizontal';
    default:
      return 'lisa';
  }
}

export function resolveJerseyPattern(
  club?: Pick<Club, 'padraoCamisa' | 'padraoEscudo'> | { padraoCamisa?: JerseyPattern; padraoEscudo?: CrestPattern } | null
): JerseyPattern {
  return inferJerseyPatternFromCrest(club?.padraoCamisa, club?.padraoEscudo);
}

export function getPlayerInitials(name: string): string {
  const parts = (name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'JG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function pickGoalkeeperPalette(clubPrimary: string): { body: string; trim: string } {
  let best = GOALKEEPER_PALETTES[0];
  let bestDist = -1;
  for (const candidate of GOALKEEPER_PALETTES) {
    const dist = colorDistance(candidate.body, clubPrimary);
    if (dist > bestDist) {
      bestDist = dist;
      best = candidate;
    }
  }
  return best;
}

/**
 * Resolve cores, padrão, número/iniciais e contraste da camiseta SVG do jogador.
 * - Jogador de linha: usa cores e padrão do clube atual.
 * - Goleiro (GOL): usa cor distinta e contrastante com o clube (como no futebol real).
 * - Agente livre (FREE_AGENT ou sem clube): camiseta neutra cinza.
 * - Sem número definido: exibe iniciais do jogador.
 */
export function resolveJerseyVisual(
  player: Pick<Player, 'nome' | 'posicao' | 'numeroCamisa'> & { clubId?: string },
  club?: Pick<Club, 'corPrimaria' | 'corSecundaria' | 'corTerciaria' | 'padraoEscudo' | 'padraoCamisa'> | null
): ResolvedJerseyVisual {
  const isFreeAgent = !club || player.clubId === 'FREE_AGENT';
  const isGoalkeeper = player.posicao === 'GOL';

  const hasValidNumber =
    typeof player.numeroCamisa === 'number' &&
    Number.isFinite(player.numeroCamisa) &&
    player.numeroCamisa >= 1 &&
    player.numeroCamisa <= 99;
  const label = hasValidNumber ? String(Math.round(player.numeroCamisa)) : getPlayerInitials(player.nome);

  if (isFreeAgent) {
    return {
      primary: isGoalkeeper ? '#64748B' : '#475569',
      secondary: isGoalkeeper ? '#CBD5E1' : '#94A3B8',
      tertiary: '#334155',
      pattern: 'lisa',
      label,
      isGoalkeeper,
      isFreeAgent: true,
      textColor: '#F8FAFC',
      textStroke: '#0F172A',
      needsNumberPlate: false,
    };
  }

  if (isGoalkeeper) {
    const gk = pickGoalkeeperPalette(club.corPrimaria);
    const light = getLuminance(gk.body) > 0.62;
    return {
      primary: gk.body,
      secondary: gk.trim,
      tertiary: gk.trim,
      pattern: 'lisa',
      label,
      isGoalkeeper: true,
      isFreeAgent: false,
      textColor: light ? '#0B0F17' : '#FFFFFF',
      textStroke: light ? '#F8FAFC' : '#0B0F17',
      needsNumberPlate: false,
    };
  }

  const primary = club.corPrimaria || '#10B981';
  const secondary = club.corSecundaria || '#FFFFFF';
  const tertiary = club.corTerciaria || secondary;
  const pattern = inferJerseyPatternFromCrest(club.padraoCamisa, club.padraoEscudo);
  const needsNumberPlate = pattern !== 'lisa';
  const centerLuminance =
    pattern === 'faixa-horizontal' ? getLuminance(secondary) : getLuminance(primary);
  const lightCenter = centerLuminance > 0.62;

  return {
    primary,
    secondary,
    tertiary,
    pattern,
    label,
    isGoalkeeper: false,
    isFreeAgent: false,
    textColor: needsNumberPlate ? '#FFFFFF' : lightCenter ? '#0B0F17' : '#FFFFFF',
    textStroke: needsNumberPlate ? '#0B0F17' : lightCenter ? '#FFFFFF' : '#0B0F17',
    needsNumberPlate,
  };
}

const JERSEY_BODY_PATH =
  'M24 14 L34 10 C37 15 43 15 46 10 L56 14 L74 26 L67 42 L58 37 L58 72 C58 74.5 56 76 53.5 76 L26.5 76 C24 76 22 74.5 22 72 L22 37 L13 42 L6 26 Z';

export function PlayerJersey({
  player,
  club,
  shirtNumber,
  position,
  playerName,
  isFreeAgent,
  size = 'sm',
  className = '',
}: PlayerJerseyProps) {
  const uid = useId().replace(/:/g, '');
  const clipId = `jersey-clip-${uid}`;
  const { px, fontSize } = SIZE_MAP[size];
  const resolvedPlayer: Pick<Player, 'nome' | 'posicao' | 'numeroCamisa'> & { clubId?: string } =
    player ?? {
      nome: playerName ?? 'Jogador',
      posicao: position ?? 'MEI',
      numeroCamisa: shirtNumber ?? 0,
      clubId: isFreeAgent ? 'FREE_AGENT' : undefined,
    };
  const visual = resolveJerseyVisual(resolvedPlayer, isFreeAgent ? null : club);
  const isInitials = Number.isNaN(Number(visual.label));
  const computedFontSize = isInitials
    ? fontSize * 0.86
    : visual.label.length >= 2
      ? fontSize * 0.94
      : fontSize * 1.06;

  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 80 80"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 select-none ${className}`}
      role="img"
      aria-label={`Camisa ${visual.label} de ${resolvedPlayer.nome}${visual.isGoalkeeper ? ' (Goleiro)' : visual.isFreeAgent ? ' (Agente Livre)' : ''}`}
    >
      <title>
        {resolvedPlayer.nome} · {resolvedPlayer.posicao}
        {resolvedPlayer.numeroCamisa ? ` #${resolvedPlayer.numeroCamisa}` : ''}
      </title>
      <defs>
        <clipPath id={clipId}>
          <path d={JERSEY_BODY_PATH} />
        </clipPath>
      </defs>

      <g clipPath={`url(#${clipId})`}>
        {/* Base body fill */}
        <rect x="0" y="0" width="80" height="80" fill={visual.primary} />

        {/* Pattern overlays */}
        {visual.pattern === 'listrada-vertical' && (
          <>
            <rect x="14" y="0" width="8.5" height="80" fill={visual.secondary} />
            <rect x="30.5" y="0" width="8.5" height="80" fill={visual.secondary} />
            <rect x="47" y="0" width="8.5" height="80" fill={visual.secondary} />
            <rect x="63.5" y="0" width="8.5" height="80" fill={visual.secondary} />
          </>
        )}

        {visual.pattern === 'listrada-horizontal' && (
          <>
            <rect x="0" y="18" width="80" height="10" fill={visual.secondary} />
            <rect x="0" y="38" width="80" height="10" fill={visual.secondary} />
            <rect x="0" y="58" width="80" height="10" fill={visual.secondary} />
          </>
        )}

        {visual.pattern === 'faixa-diagonal' && (
          <polygon points="4,10 22,4 78,66 60,78" fill={visual.secondary} />
        )}

        {visual.pattern === 'faixa-horizontal' && (
          <>
            <rect x="0" y="30" width="80" height="18" fill={visual.secondary} />
            {visual.tertiary !== visual.secondary && (
              <>
                <rect x="0" y="27" width="80" height="3.5" fill={visual.tertiary} />
                <rect x="0" y="48" width="80" height="3.5" fill={visual.tertiary} />
              </>
            )}
          </>
        )}

        {/* Sleeve cuffs */}
        <path d="M5 24 L15 43" stroke={visual.secondary} strokeWidth="4.5" strokeLinecap="square" />
        <path d="M75 24 L65 43" stroke={visual.secondary} strokeWidth="4.5" strokeLinecap="square" />

        {/* Collar trim */}
        <path
          d="M32 10 C35 18 45 18 48 10"
          fill="none"
          stroke={visual.secondary}
          strokeWidth="4.5"
          strokeLinecap="round"
        />

        {/* Subtle shoulder/torso depth shading */}
        <rect x="20" y="32" width="3.5" height="45" fill="#000000" fillOpacity="0.14" />
        <rect x="56.5" y="32" width="3.5" height="45" fill="#000000" fillOpacity="0.14" />

        {/* Subtle high-contrast badge plate behind number on busy/striped kits */}
        {visual.needsNumberPlate && (
          <rect
            x="25"
            y="31"
            width="30"
            height="24"
            rx="5"
            fill="#0B0F17"
            fillOpacity="0.68"
          />
        )}
      </g>

      {/* Crisp jersey outline */}
      <path
        d={JERSEY_BODY_PATH}
        fill="none"
        stroke="#E2E8F0"
        strokeOpacity={visual.isFreeAgent ? '0.45' : '0.6'}
        strokeWidth="2.2"
        strokeLinejoin="round"
      />

      {/* Goalkeeper gloves / collar badge indicator */}
      {visual.isGoalkeeper && (
        <circle
          cx="52"
          cy="24"
          r="3.2"
          fill={visual.secondary}
          stroke="#FFFFFF"
          strokeWidth="1"
        />
      )}

      {/* Shirt Number or Initials */}
      <text
        x="40"
        y="49"
        textAnchor="middle"
        fill={visual.textColor}
        stroke={visual.textStroke}
        strokeWidth={visual.needsNumberPlate ? '1.8' : '2.4'}
        style={{ paintOrder: 'stroke' }}
        fontFamily="JetBrains Mono, ui-monospace, monospace"
        fontWeight="800"
        fontSize={computedFontSize}
        letterSpacing="-0.03em"
      >
        {visual.label}
      </text>
    </svg>
  );
}
