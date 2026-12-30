import { PlayerJersey, PlayerJerseyProps } from './PlayerJersey';

export type PlayerAvatarProps = PlayerJerseyProps;

/**
 * Identidade visual única de jogadores em todo o Brazuka Manager:
 * camiseta SVG gerada das cores/padrão do clube atual + número da camisa (sem fotos externas).
 */
export function PlayerAvatar(props: PlayerAvatarProps) {
  return <PlayerJersey {...props} />;
}
