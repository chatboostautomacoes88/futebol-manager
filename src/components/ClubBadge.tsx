import { useId } from 'react';
import { Club } from '../types';
import { useResilientImage } from '../engine/imageResolver';

interface ClubBadgeProps {
  club: Pick<
    Club,
    'id' | 'sigla' | 'corPrimaria' | 'corSecundaria' | 'corTerciaria' | 'padraoEscudo' | 'logoUrl' | 'escudoUrl'
  > & { nome?: string };
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_MAP = {
  xs: { px: 20, fontSize: 7 },
  sm: { px: 28, fontSize: 9 },
  md: { px: 38, fontSize: 11 },
  lg: { px: 56, fontSize: 15 },
  xl: { px: 76, fontSize: 20 },
};

function isLightColor(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.72;
}

export function ClubBadge({ club, size = 'md', className = '' }: ClubBadgeProps) {
  const uid = useId().replace(/:/g, '');
  const clipId = `shield-clip-${club.id}-${uid}`;
  const { px, fontSize } = SIZE_MAP[size];

  const { src: imageSrc, stage, onImageError } = useResilientImage(club.escudoUrl ?? club.logoUrl);

  if (imageSrc && (stage === 'direct' || stage === 'proxy')) {
    return (
      <div
        style={{ width: px, height: px }}
        className={`shrink-0 select-none flex items-center justify-center overflow-hidden ${className}`}
        aria-label={`Escudo ${club.nome ?? club.sigla}`}
      >
        <img
          src={imageSrc}
          alt={`Escudo ${club.nome ?? club.sigla}`}
          onError={onImageError}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="w-full h-full object-contain drop-shadow-xs"
        />
      </div>
    );
  }

  const primary = club.corPrimaria;
  const secondary = club.corSecundaria;
  const tertiary = club.corTerciaria ?? secondary;

  // Texto de contraste sobre o banner central
  const bannerBg = primary;
  const textColor = isLightColor(bannerBg) ? '#0B0F17' : '#FFFFFF';
  const strokeColor = isLightColor(primary) && isLightColor(secondary) ? '#475569' : '#E2E8F0';

  const shieldPath = 'M50 4 L90 16 V50 C90 74 71 90 50 96 C29 90 10 74 10 50 V16 Z';

  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 select-none ${className}`}
      aria-label={`Escudo ${club.sigla}`}
    >
      <defs>
        <clipPath id={clipId}>
          <path d={shieldPath} />
        </clipPath>
      </defs>

      <g clipPath={`url(#${clipId})`}>
        {/* Base fill */}
        <rect x="0" y="0" width="100" height="100" fill={primary} />

        {/* Pattern variations */}
        {club.padraoEscudo === 'vertical-stripes' && (
          <>
            <rect x="22" y="0" width="14" height="100" fill={secondary} />
            <rect x="50" y="0" width="14" height="100" fill={secondary} />
            <rect x="78" y="0" width="14" height="100" fill={secondary} />
          </>
        )}

        {club.padraoEscudo === 'horizontal-hoops' && (
          <>
            <rect x="0" y="20" width="100" height="16" fill={secondary} />
            <rect x="0" y="52" width="100" height="16" fill={secondary} />
            <rect x="0" y="82" width="100" height="16" fill={secondary} />
          </>
        )}

        {club.padraoEscudo === 'diagonal-sash' && (
          <polygon points="-10,18 22,-10 112,82 80,110" fill={secondary} />
        )}

        {club.padraoEscudo === 'halves' && (
          <rect x="50" y="0" width="50" height="100" fill={secondary} />
        )}

        {club.padraoEscudo === 'tricolor' && (
          <>
            <rect x="0" y="0" width="100" height="34" fill={primary} />
            <rect x="0" y="34" width="100" height="32" fill={tertiary} />
            <rect x="0" y="66" width="100" height="34" fill={secondary} />
          </>
        )}

        {club.padraoEscudo === 'solid-border' && (
          <path
            d="M50 11 L83 21 V50 C83 70 67 83 50 88 C33 83 17 70 17 50 V21 Z"
            fill="none"
            stroke={secondary}
            strokeWidth="4"
            opacity="0.85"
          />
        )}

        {/* Clean central nameplate band for sigla */}
        {size !== 'xs' && (
          <>
            <rect x="8" y="37" width="84" height="27" fill={bannerBg} fillOpacity="0.92" />
            <line x1="8" y1="37" x2="92" y2="37" stroke={secondary} strokeWidth="2" strokeOpacity="0.85" />
            <line x1="8" y1="64" x2="92" y2="64" stroke={secondary} strokeWidth="2" strokeOpacity="0.85" />
          </>
        )}
      </g>

      {/* Outer shield border */}
      <path d={shieldPath} stroke={strokeColor} strokeOpacity="0.55" strokeWidth="3.5" fill="none" />

      {/* Sigla text */}
      {size !== 'xs' && (
        <text
          x="50"
          y="55"
          textAnchor="middle"
          fill={textColor}
          fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
          fontWeight="800"
          fontSize={fontSize * (100 / px) * 0.92}
          letterSpacing="0.04em"
        >
          {club.sigla}
        </text>
      )}
    </svg>
  );
}
