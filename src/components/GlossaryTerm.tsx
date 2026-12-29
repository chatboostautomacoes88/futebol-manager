import { ReactNode } from 'react';

export const ACRONYM_GLOSSARY: Record<string, string> = {
  OVR: 'Overall — nota geral de qualidade do jogador (0 a 99)',
  POT: 'Potencial máximo estimado de evolução do jogador',
  REP: 'Reputação do clube (0 a 100)',
  Pos: 'Posição principal em campo',
  Id: 'Idade do jogador (em anos)',
  P: 'Pontos conquistados',
  PTS: 'Pontos conquistados',
  J: 'Jogos disputados',
  V: 'Vitórias',
  E: 'Empates',
  D: 'Derrotas',
  GP: 'Gols Pró (marcados)',
  GC: 'Gols Contra (sofridos)',
  SG: 'Saldo de Gols (Gols Pró menos Gols Contra)',
  '%': 'Aproveitamento de pontos conquistados (%)',
  ATA: 'Ataque — finalização e presença ofensiva',
  DEF: 'Defesa — marcação, desarme e cobertura',
  PAS: 'Passe — visão de jogo e precisão na distribuição',
  FIS: 'Físico — velocidade, força e resistência',
  MOR: 'Moral — confiança e satisfação do atleta (%)',
  ENE: 'Energia — condição física atual para jogar (%)',
  GOL: 'Goleiro',
  ZAG: 'Zagueiro',
  LAT: 'Lateral',
  MEI: 'Meio-campista',
  DM: 'Departamento Médico (jogador lesionado)',
  LES: 'Lesionado — indisponível para a partida',
  SUS: 'Suspenso — cumpre suspensão automática',
  CA: 'Cartão Amarelo recebido na partida',
  CV: 'Cartão Vermelho (expulsão)',
  XI: 'Titular entre os 11 iniciais',
  RES: 'Relacionado no banco de reservas',
  xG: 'Gols Esperados (Expected Goals) — qualidade acumulada das chances criadas',
  BSA: 'Brasileirão Série A',
  BSB: 'Brasileirão Série B',
  CDB: 'Copa do Brasil',
  SCB: 'Supercopa do Brasil',
  LIB: 'Copa Libertadores da América',
  SUL: 'Copa Sul-Americana',
  REC: 'Recopa Sul-Americana',
  MUN: 'Mundial de Clubes',
  PAU: 'Campeonato Paulista',
  CAR: 'Campeonato Carioca',
  MIN: 'Campeonato Mineiro',
  GAU: 'Campeonato Gaúcho',
};

interface GlossaryTermProps {
  term: string;
  description?: string;
  children?: ReactNode;
  className?: string;
  /** Exibe linha pontilhada sutil indicando legenda ao passar o mouse/tocar */
  dotted?: boolean;
}

/**
 * Renderiza uma sigla com legenda acessível via `<abbr title=... aria-label=...>`
 * sem poluir o layout em tabelas compactas.
 */
export function GlossaryTerm({
  term,
  description,
  children,
  className = '',
  dotted = true,
}: GlossaryTermProps) {
  const meaning = description ?? ACRONYM_GLOSSARY[term] ?? term;
  return (
    <abbr
      title={meaning}
      aria-label={`${term}: ${meaning}`}
      className={`no-underline cursor-help ${
        dotted ? 'border-b border-dotted border-slate-500/70' : ''
      } ${className}`}
    >
      {children ?? term}
    </abbr>
  );
}

interface AcronymLegendProps {
  items: Array<{ term: string; meaning: string }>;
  className?: string;
}

/**
 * Faixa discreta de legenda abaixo/acima de tabelas para garantir clareza
 * também em dispositivos touch (onde não há hover de tooltip).
 */
export function AcronymLegend({ items, className = '' }: AcronymLegendProps) {
  return (
    <div
      className={`px-4 sm:px-5 py-2.5 border-t border-slate-800/70 bg-[#0D121C] flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400 ${className}`}
    >
      <span className="font-semibold text-slate-300">Legenda:</span>
      {items.map((item) => (
        <span key={item.term} className="whitespace-nowrap">
          <strong className="font-mono text-slate-200">{item.term}</strong> = {item.meaning}
        </span>
      ))}
    </div>
  );
}
