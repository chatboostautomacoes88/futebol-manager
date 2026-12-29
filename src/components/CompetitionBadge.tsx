import { Competition } from '../types';
import { useResilientImage } from '../engine/imageResolver';

export type CompetitionBadgeTarget = Pick<
  Competition,
  'id' | 'nome' | 'nomeCurto' | 'sigla' | 'corDestaque' | 'categoria' | 'divisao' | 'trophyUrl'
>;

interface CompetitionTrophyIconProps {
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
  lg: { boxPx: 52, imgPad: 3, rounded: 'rounded-xl' },
  xl: { boxPx: 68, imgPad: 4, rounded: 'rounded-xl' },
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
 * Renderiza o troféu oficial do campeonato via URL (com resolução share.google e proxy fallback)
 * ou um ícone vetorial estilizado na cor do torneio caso não haja foto configurada.
 */
export function CompetitionTrophyIcon({
  competition,
  size = 'md',
  className = '',
}: CompetitionTrophyIconProps) {
  const { sigla, accent, bgTint, shape } = getCompetitionVisual(competition);
  const { boxPx, imgPad, rounded } = TROPHY_SIZE_MAP[size];
  const { src: imageSrc, stage, onImageError } = useResilientImage(competition?.trophyUrl);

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
        title={competition?.nome ?? sigla}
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

  return (
    <span
      className={`inline-flex items-center justify-center border shrink-0 select-none ${rounded} ${className}`}
      style={{
        width: boxPx,
        height: boxPx,
        backgroundColor: bgTint,
        borderColor: `${accent}55`,
      }}
      title={competition?.nome ?? sigla}
    >
      <svg
        width={Math.round(boxPx * 0.62)}
        height={Math.round(boxPx * 0.62)}
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden="true"
      >
        {shape === 'cup' && (
          <path
            d="M6 3h8v4a4 4 0 0 1-8 0V3Zm-2 1h2v3a2 2 0 0 1-2-2V4Zm10 0h2v1a2 2 0 0 1-2 2V4ZM9 11h2v3h3v2H6v-2h3v-3Z"
            fill={accent}
          />
        )}
        {shape === 'globe' && (
          <>
            <circle cx="10" cy="10" r="7" stroke={accent} strokeWidth="1.8" />
            <ellipse cx="10" cy="10" rx="3.4" ry="7" stroke={accent} strokeWidth="1.4" />
            <path d="M3.2 10h13.6" stroke={accent} strokeWidth="1.4" />
          </>
        )}
        {shape === 'star' && (
          <path
            d="M10 2.5l2.2 4.6 5.1.7-3.7 3.5.9 5-4.5-2.4-4.5 2.4.9-5-3.7-3.5 5.1-.7L10 2.5Z"
            fill={accent}
          />
        )}
        {shape === 'shield' && (
          <path
            d="M10 2.5L16.5 5v4.8c0 3.7-2.6 6.4-6.5 7.7-3.9-1.3-6.5-4-6.5-7.7V5L10 2.5Z"
            fill={accent}
          />
        )}
      </svg>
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

  return (
    <span className="inline-flex items-center gap-1.5 shrink-0" title={fullName}>
      <CompetitionTrophyIcon competition={competition} size={size} />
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
