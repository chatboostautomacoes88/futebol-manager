import { Club, Player } from '../types';
import { useResilientImage } from '../engine/imageResolver';

interface PlayerAvatarProps {
  player: Pick<Player, 'nome' | 'photoUrl' | 'posicao' | 'numeroCamisa'>;
  club?: Pick<Club, 'corPrimaria' | 'corSecundaria'> | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_STYLES = {
  xs: { px: 24, border: 1.5, textClass: 'text-[9px]' },
  sm: { px: 32, border: 2, textClass: 'text-[10px]' },
  md: { px: 44, border: 2, textClass: 'text-xs' },
  lg: { px: 64, border: 2.5, textClass: 'text-base' },
};

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'JG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.72;
}

export function PlayerAvatar({
  player,
  club,
  size = 'sm',
  className = '',
}: PlayerAvatarProps) {
  const { px, border, textClass } = SIZE_STYLES[size];
  const { src: imageSrc, stage, onImageError } = useResilientImage(player.photoUrl);

  const primary = club?.corPrimaria ?? '#10B981';
  const secondary = club?.corSecundaria ?? '#0F172A';
  const ringColor = isLightHex(primary) ? '#94A3B8' : primary;
  const initials = getInitials(player.nome);
  const jerseyTextColor = isLightHex(primary) ? '#0B0F17' : '#F8FAFC';

  if (imageSrc && (stage === 'direct' || stage === 'proxy')) {
    return (
      <div
        style={{
          width: px,
          height: px,
          borderColor: ringColor,
          borderWidth: border,
        }}
        className={`rounded-full overflow-hidden shrink-0 bg-slate-900 select-none ${className}`}
        title={player.nome}
      >
        <img
          src={imageSrc}
          alt={player.nome}
          onError={onImageError}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover object-top"
        />
      </div>
    );
  }

  return (
    <div
      style={{
        width: px,
        height: px,
        borderColor: ringColor,
        borderWidth: border,
      }}
      className={`relative rounded-full overflow-hidden shrink-0 bg-[#0D1320] flex items-center justify-center select-none ${className}`}
      title={player.nome}
      aria-label={`Avatar ${player.nome}`}
    >
      {/* Stylized kit silhouette background */}
      <svg
        viewBox="0 0 64 64"
        className="absolute inset-0 w-full h-full"
        aria-hidden="true"
      >
        {/* Subtle radial glow */}
        <circle cx="32" cy="22" r="11" fill={secondary} fillOpacity="0.32" />
        {/* Head silhouette */}
        <circle cx="32" cy="21" r="9.5" fill="#334155" />
        {/* Shoulders / Jersey in club colors */}
        <path
          d="M11 62 C12 45 20 37 32 37 C44 37 52 45 53 62 Z"
          fill={primary}
          fillOpacity="0.92"
        />
        {/* Collar accent */}
        <path
          d="M25 38 L32 45 L39 38"
          fill="none"
          stroke={secondary}
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {/* Crisp initials overlay */}
      <span
        style={{ color: jerseyTextColor }}
        className={`relative z-10 font-mono font-extrabold tracking-tight leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)] mt-2.5 ${textClass}`}
      >
        {initials}
      </span>
    </div>
  );
}
