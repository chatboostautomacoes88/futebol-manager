import { Club, Player, PlayerPosition } from '../types';

export const EUR_TO_BRL_RATE = 6.0;

export function formatCurrencyBRL(value: number, compact = false): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';

  if (compact) {
    if (abs >= 1_000_000) {
      const m = abs / 1_000_000;
      return `${sign}R$ ${m.toLocaleString('pt-BR', {
        minimumFractionDigits: m >= 100 ? 0 : 1,
        maximumFractionDigits: 2,
      })}M`;
    }
    if (abs >= 1_000) {
      const k = abs / 1_000;
      return `${sign}R$ ${k.toLocaleString('pt-BR', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      })} mil`;
    }
  }

  return `${sign}${abs.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 0,
  })}`;
}

export function formatCurrencyEUR(valueEur: number, compact = false): string {
  const abs = Math.abs(valueEur);
  const sign = valueEur < 0 ? '-' : '';

  if (compact) {
    if (abs >= 1_000_000) {
      const m = abs / 1_000_000;
      return `${sign}€ ${m.toLocaleString('pt-BR', {
        minimumFractionDigits: m >= 100 ? 0 : 1,
        maximumFractionDigits: 2,
      })}M`;
    }
    if (abs >= 1_000) {
      const k = abs / 1_000;
      return `${sign}€ ${k.toLocaleString('pt-BR', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      })} mil`;
    }
  }

  return `${sign}€ ${abs.toLocaleString('pt-BR', {
    maximumFractionDigits: 0,
  })}`;
}

/**
 * Valida URL externa de imagem (apenas http/https), bloqueando strings base64 gigantes
 * para proteger a cota do localStorage.
 */
export function sanitizeImageUrl(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > 2048) return undefined;
  if (trimmed.toLowerCase().startsWith('data:')) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined;
    }
    return trimmed;
  } catch {
    return undefined;
  }
}

export function formatNumberBR(value: number): string {
  return value.toLocaleString('pt-BR');
}

export function formatDateBR(isoDate: string): string {
  if (!isoDate) return '—';
  const parts = isoDate.split('T')[0].split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatDateShortBR(isoDate: string): string {
  if (!isoDate) return '—';
  const parts = isoDate.split('T')[0].split('-');
  if (parts.length !== 3) return isoDate;
  const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  const mIndex = Math.max(0, Math.min(11, Number(parts[1]) - 1));
  return `${parts[2]} ${months[mIndex]}`;
}

export function formatDateTimeBR(isoDateTime: string): string {
  try {
    const date = new Date(isoDateTime);
    return date.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return isoDateTime;
  }
}

export function getOverallTextColor(overall: number): string {
  if (overall >= 80) return 'text-emerald-400';
  if (overall >= 74) return 'text-sky-400';
  if (overall >= 67) return 'text-amber-400';
  return 'text-slate-400';
}

export function getAttributeTextColor(val: number): string {
  if (val >= 80) return 'text-emerald-400';
  if (val >= 70) return 'text-slate-100';
  if (val >= 58) return 'text-slate-300';
  return 'text-slate-500';
}

export function getPositionTextColor(pos: PlayerPosition): string {
  switch (pos) {
    case 'GOL':
      return 'text-amber-400';
    case 'ZAG':
      return 'text-sky-400';
    case 'LAT':
      return 'text-cyan-400';
    case 'MEI':
      return 'text-emerald-400';
    case 'ATA':
      return 'text-rose-400';
  }
}

export function getPositionFullName(pos: PlayerPosition): string {
  switch (pos) {
    case 'GOL':
      return 'Goleiro';
    case 'ZAG':
      return 'Zagueiro';
    case 'LAT':
      return 'Lateral';
    case 'MEI':
      return 'Meio-campista';
    case 'ATA':
      return 'Atacante';
  }
}

export const POSITION_ORDER: Record<PlayerPosition, number> = {
  GOL: 0,
  ZAG: 1,
  LAT: 2,
  MEI: 3,
  ATA: 4,
};

export interface ClubSquadSummary {
  totalJogadores: number;
  mediaOverall: number;
  mediaTitulares: number;
  mediaIdade: number;
  mediaMoral: number;
  mediaEnergia: number;
  folhaMensal: number;
  valorElenco: number;
  contagemPorPosicao: Record<PlayerPosition, number>;
}

export function computeClubSquadSummary(club: Club, clubPlayers: Player[]): ClubSquadSummary {
  const count = clubPlayers.length;
  const contagemPorPosicao: Record<PlayerPosition, number> = {
    GOL: 0,
    ZAG: 0,
    LAT: 0,
    MEI: 0,
    ATA: 0,
  };

  if (count === 0) {
    return {
      totalJogadores: 0,
      mediaOverall: 0,
      mediaTitulares: 0,
      mediaIdade: 0,
      mediaMoral: 0,
      mediaEnergia: 0,
      folhaMensal: 0,
      valorElenco: 0,
      contagemPorPosicao,
    };
  }

  let sumOvr = 0;
  let sumAge = 0;
  let sumMorale = 0;
  let sumStamina = 0;
  let folhaMensal = 0;
  let valorElenco = 0;

  for (const p of clubPlayers) {
    sumOvr += p.overall;
    sumAge += p.idade;
    sumMorale += p.atributos.moral;
    sumStamina += p.atributos.energia;
    folhaMensal += p.salarioMensal;
    valorElenco += p.valorMercado;
    contagemPorPosicao[p.posicao]++;
  }

  const starters = clubPlayers.filter((p) => club.tatica.titularesIds.includes(p.id));
  const mediaTitulares =
    starters.length > 0
      ? Math.round((starters.reduce((acc, p) => acc + p.overall, 0) / starters.length) * 10) / 10
      : Math.round((sumOvr / count) * 10) / 10;

  return {
    totalJogadores: count,
    mediaOverall: Math.round((sumOvr / count) * 10) / 10,
    mediaTitulares,
    mediaIdade: Math.round((sumAge / count) * 10) / 10,
    mediaMoral: Math.round(sumMorale / count),
    mediaEnergia: Math.round(sumStamina / count),
    folhaMensal,
    valorElenco,
    contagemPorPosicao,
  };
}
