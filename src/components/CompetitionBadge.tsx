import { Competition } from '../types';
import { useResilientImage } from '../engine/imageResolver';

export type CompetitionBadgeTarget = Pick<
  Competition,
  | 'id'
  | 'nome'
  | 'nomeCurto'
  | 'sigla'
  | 'corDestaque'
  | 'categoria'
  | 'divisao'
  | 'trophyUrl'
  | 'trofeuUrl'
  | 'logoUrl'
>;

interface CompetitionTrophyIconProps {
  competition?: CompetitionBadgeTarget | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  showFallbackLabel?: boolean;
  className?: string;
}

interface CompetitionLogoProps {
  competition?: CompetitionBadgeTarget | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

interface CompetitionBadgeProps {
  competition?: CompetitionBadgeTarget | null;
  size?: 'xs' | 'sm' | 'md';
  showName?: boolean;
}

const TROPHY_SIZE_MAP = {
  xs: { boxPx: 18, imgPad: 1, rounded: 'rounded-md' },
  sm: { boxPx: 24, imgPad: 1.5, rounded: 'rounded-md' },
  md: { boxPx: 36, imgPad: 2, rounded: 'rounded-lg' },
  lg: { boxPx: 54, imgPad: 3, rounded: 'rounded-xl' },
  xl: { boxPx: 72, imgPad: 4, rounded: 'rounded-xl' },
};

export function getCompetitionVisual(comp?: CompetitionBadgeTarget | null): {
  sigla: string;
  accent: string;
  bgTint: string;
  shape: 'shield' | 'cup' | 'star' | 'globe';
} {
  if (!comp) {
    return { sigla: 'CMP', accent: '#94A3B8', bgTint: 'rgba(148,163,184,0.12)', shape: 'shield' };
  }

  const sigla =
    comp.sigla ??
    (comp.divisao === 'A'
      ? 'BSA'
      : comp.divisao === 'B'
        ? 'BSB'
        : comp.nomeCurto.slice(0, 3).toUpperCase());

  if (comp.categoria === 'LIBERTADORES') {
    return { sigla, accent: '#F59E0B', bgTint: 'rgba(245,158,11,0.14)', shape: 'cup' };
  }
  if (comp.categoria === 'SUL_AMERICANA') {
    return { sigla, accent: '#818CF8', bgTint: 'rgba(129,140,248,0.15)', shape: 'cup' };
  }
  if (comp.categoria === 'MUNDIAL') {
    return { sigla, accent: '#F472B6', bgTint: 'rgba(244,114,182,0.15)', shape: 'globe' };
  }
  if (comp.categoria === 'SUPERCOPA_BRASIL' || comp.id.startsWith('supercopa-brasil')) {
    return { sigla, accent: '#FACC15', bgTint: 'rgba(250,204,21,0.15)', shape: 'cup' };
  }
  if (comp.categoria === 'RECOPA_SULAMERICANA' || comp.id.startsWith('recopa-sulamericana')) {
    return { sigla, accent: '#2DD4BF', bgTint: 'rgba(45,212,191,0.15)', shape: 'cup' };
  }
  if (comp.categoria === 'COPA_BRASIL' || comp.id.startsWith('copa-brasil')) {
    return { sigla, accent: '#22C55E', bgTint: 'rgba(34,197,94,0.14)', shape: 'cup' };
  }
  if (comp.categoria === 'ESTADUAL') {
    const accent = comp.corDestaque ?? '#38BDF8';
    return { sigla, accent, bgTint: `${accent}22`, shape: 'star' };
  }
  if (comp.divisao === 'B') {
    return { sigla, accent: '#38BDF8', bgTint: 'rgba(56,189,248,0.14)', shape: 'shield' };
  }
  return { sigla, accent: '#10B981', bgTint: 'rgba(16,185,129,0.15)', shape: 'shield' };
}

/**
 * Renderiza o logo oficial da competição via URL externa ou um selo SVG vetorial com a sigla.
 * Nunca exibe ícone quebrado.
 */
export function CompetitionLogo({
  competition,
  size = 'md',
  className = '',
}: CompetitionLogoProps) {
  const { sigla, accent, bgTint } = getCompetitionVisual(competition);
  const { boxPx, imgPad, rounded } = TROPHY_SIZE_MAP[size];
  const { src: imageSrc, stage, onImageError } = useResilientImage(competition?.logoUrl);

  if (imageSrc && (stage === 'direct' || stage === 'proxy')) {
    return (
      <span
        className={`inline-flex items-center justify-center border shrink-0 overflow-hidden select-none ${rounded} ${className}`}
        style={{
          width: boxPx,
          height: boxPx,
          padding: imgPad,
          backgroundColor: bgTint,
          borderColor: `${accent}55`,
        }}
        title={`Logo ${competition?.nome ?? sigla}`}
      >
        <img
          src={imageSrc}
          alt={`Logo ${competition?.nome ?? sigla}`}
          onError={onImageError}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="w-full h-full object-contain drop-shadow-xs"
        />
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 select-none ${className}`}
      style={{ width: boxPx, height: boxPx }}
      title={`Selo ${competition?.nome ?? sigla}`}
      aria-label={`Selo ${competition?.nome ?? sigla}`}
    >
      <svg width={boxPx} height={boxPx} viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
        <rect
          x="3"
          y="3"
          width="58"
          height="58"
          rx="14"
          fill="#0E1525"
          stroke={accent}
          strokeWidth="3"
        />
        <rect
          x="8"
          y="8"
          width="48"
          height="48"
          rx="10"
          fill={bgTint}
          stroke={accent}
          strokeOpacity="0.35"
          strokeWidth="1.5"
        />
        <text
          x="32"
          y="37"
          textAnchor="middle"
          fill={accent}
          fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
          fontWeight="800"
          fontSize={sigla.length > 3 ? '14' : '17'}
          letterSpacing="0.06em"
        >
          {sigla}
        </text>
      </svg>
    </span>
  );
}

/**
 * Renderiza a foto do troféu oficial da competição via URL (trofeuUrl / trophyUrl)
 * ou um troféu SVG desenhado pelo jogo com a taça e a identificação do campeonato.
 */
export function CompetitionTrophyIcon({
  competition,
  size = 'md',
  showFallbackLabel = false,
  className = '',
}: CompetitionTrophyIconProps) {
  const { sigla, accent, bgTint } = getCompetitionVisual(competition);
  const { boxPx, imgPad, rounded } = TROPHY_SIZE_MAP[size];
  const resolvedTrophyUrl = competition?.trofeuUrl ?? competition?.trophyUrl;
  const { src: imageSrc, stage, onImageError } = useResilientImage(resolvedTrophyUrl);

  if (imageSrc && (stage === 'direct' || stage === 'proxy')) {
    return (
      <span
        className={`inline-flex items-center justify-center border shrink-0 overflow-hidden select-none ${rounded} ${className}`}
        style={{
          width: boxPx,
          height: boxPx,
          padding: imgPad,
          backgroundColor: bgTint,
          borderColor: `${accent}55`,
        }}
        title={`Troféu ${competition?.nome ?? sigla}`}
      >
        <img
          src={imageSrc}
          alt={`Troféu ${competition?.nome ?? sigla}`}
          onError={onImageError}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="w-full h-full object-contain drop-shadow-xs"
        />
      </span>
    );
  }

  const labelText = (competition?.sigla ?? sigla).slice(0, 4).toUpperCase();
  const displayName = competition?.nomeCurto ?? competition?.nome ?? sigla;

  return (
    <span
      className={`inline-flex flex-col items-center justify-center border shrink-0 select-none ${rounded} ${className}`}
      style={{
        width: showFallbackLabel && (size === 'lg' || size === 'xl') ? Math.max(boxPx, 86) : boxPx,
        minHeight: boxPx,
        padding: showFallbackLabel ? 6 : 2,
        backgroundColor: bgTint,
        borderColor: `${accent}55`,
      }}
      title={`Troféu ${competition?.nome ?? sigla}`}
      aria-label={`Troféu ${competition?.nome ?? sigla}`}
    >
      <svg
        width={Math.round(boxPx * 0.68)}
        height={Math.round(boxPx * 0.68)}
        viewBox="0 0 36 36"
        fill="none"
        aria-hidden="true"
      >
        {/* Alças da taça */}
        <path
          d="M9 8H5.5C5.5 14 7.5 17 11.5 18"
          stroke={accent}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <path
          d="M27 8H30.5C30.5 14 28.5 17 24.5 18"
          stroke={accent}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        {/* Corpo da taça */}
        <path
          d="M10 6H26V14C26 18.8 22.4 22.5 18 22.5C13.6 22.5 10 18.8 10 14V6Z"
          fill={accent}
        />
        {/* Brilho */}
        <path d="M13 8.5V14C13 16.2 14.3 18.2 16 19.2" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="1.6" strokeLinecap="round" />
        {/* Haste e pedestal */}
        <rect x="16" y="22" width="4" height="5" fill={accent} />
        <path d="M11 29.5C11 27.8 12.3 26.8 14 26.8H22C23.7 26.8 25 27.8 25 29.5V31H11V29.5Z" fill={accent} />
        {size === 'lg' || size === 'xl' ? (
          <text
            x="18"
            y="16"
            textAnchor="middle"
            fill="#0B0F17"
            fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
            fontWeight="800"
            fontSize="6.5"
          >
            {labelText}
          </text>
        ) : null}
      </svg>
      {showFallbackLabel && (size === 'lg' || size === 'xl') && (
        <span className="mt-1 text-[9px] font-semibold text-slate-200 leading-tight text-center line-clamp-1 max-w-full">
          {displayName}
        </span>
      )}
    </span>
  );
}

export function CompetitionBadge({
  competition,
  size = 'sm',
  showName = false,
}: CompetitionBadgeProps) {
  const { sigla, accent } = getCompetitionVisual(competition);
  const fullName = competition?.nome ?? competition?.nomeCurto ?? sigla;
  const hasLogo = Boolean(competition?.logoUrl);

  return (
    <span className="inline-flex items-center gap-1.5 shrink-0" title={fullName}>
      {hasLogo ? (
        <CompetitionLogo competition={competition} size={size} />
      ) : (
        <CompetitionTrophyIcon competition={competition} size={size} />
      )}
      <abbr
        title={fullName}
        aria-label={`${sigla}: ${fullName}`}
        className={`font-mono font-bold tracking-wide whitespace-nowrap no-underline cursor-help border-b border-dotted border-current/40 ${
          size === 'xs' ? 'text-[10px]' : size === 'md' ? 'text-xs' : 'text-[11px]'
        }`}
        style={{ color: accent }}
      >
        {sigla}
      </abbr>
      {showName && competition && (
        <span className="text-xs text-slate-300 font-medium truncate">
          {competition.nomeCurto}
        </span>
      )}
    </span>
  );
}
