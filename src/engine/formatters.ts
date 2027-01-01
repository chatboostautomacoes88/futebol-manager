import type { Club, Player, PlayerPosition } from '../types/index.ts';
import { computeClubMonthlyPayroll } from './financeEngine.ts';
import { computeClubStrength } from './teamStrength.ts';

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

export interface ImageUrlValidationResult {
  valid: boolean;
  empty: boolean;
  normalizedUrl: string;
  protocol?: 'https' | 'http';
  isMixedContent: boolean;
  warning?: string;
  error?: string;
}

const FORBIDDEN_URL_SCHEMES = [
  'data:',
  'javascript:',
  'vbscript:',
  'blob:',
  'file:',
  'ftp:',
];

/**
 * Valida URL externa de imagem (apenas links de texto; sem upload e sem base64):
 * - Aceita https:// (recomendado).
 * - Aceita http:// apenas com aviso explícito de conteúdo misto (mixed content).
 * - Rejeita data:, javascript:, blob:, file: e qualquer formato inválido.
 */
export function validateImageUrl(raw?: string | null): ImageUrlValidationResult {
  if (!raw || typeof raw !== 'string') {
    return { valid: true, empty: true, normalizedUrl: '', isMixedContent: false };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: true, empty: true, normalizedUrl: '', isMixedContent: false };
  }
  if (trimmed.length > 2048) {
    return {
      valid: false,
      empty: false,
      normalizedUrl: '',
      isMixedContent: false,
      error: 'URL muito longa (máximo de 2048 caracteres).',
    };
  }
  const lower = trimmed.toLowerCase();
  if (FORBIDDEN_URL_SCHEMES.some((prefix) => lower.startsWith(prefix))) {
    return {
      valid: false,
      empty: false,
      normalizedUrl: '',
      isMixedContent: false,
      error:
        'Esquema proibido (data:, javascript:, blob: ou arquivo local). Informe apenas um link https:// (ou http://).',
    };
  }
  if (/;base64,/i.test(trimmed)) {
    return {
      valid: false,
      empty: false,
      normalizedUrl: '',
      isMixedContent: false,
      error: 'Imagens em base64 não são permitidas. Informe apenas um link externo https://.',
    };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return {
        valid: false,
        empty: false,
        normalizedUrl: '',
        isMixedContent: false,
        error: 'Apenas links https:// (preferido) ou http:// são aceitos.',
      };
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return {
        valid: false,
        empty: false,
        normalizedUrl: '',
        isMixedContent: false,
        error: 'Domínio inválido na URL informada.',
      };
    }
    const isHttp = parsed.protocol === 'http:';
    return {
      valid: true,
      empty: false,
      normalizedUrl: trimmed,
      protocol: isHttp ? 'http' : 'https',
      isMixedContent: isHttp,
      warning: isHttp
        ? 'Link HTTP inseguro (conteúdo misto): navegadores HTTPS podem bloquear esta imagem. Prefira https://.'
        : undefined,
    };
  } catch {
    return {
      valid: false,
      empty: false,
      normalizedUrl: '',
      isMixedContent: false,
      error: 'Formato de URL inválido. Exemplo: https://exemplo.com/escudo.png',
    };
  }
}

/**
 * Sanitiza URL externa de imagem (apenas http/https), bloqueando data:/javascript:/blob:/base64.
 */
export function sanitizeImageUrl(raw?: string | null): string | undefined {
  const res = validateImageUrl(raw);
  if (!res.valid || res.empty) return undefined;
  return res.normalizedUrl;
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
  folhaJogadores: number;
  comissaoTecnica: number;
  /** Folha mensal total debitada no fechamento (jogadores + comissão técnica) — fonte única de verdade */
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
      folhaJogadores: 0,
      comissaoTecnica: 0,
      folhaMensal: 0,
      valorElenco: 0,
      contagemPorPosicao,
    };
  }

  let sumOvr = 0;
  let sumAge = 0;
  let sumMorale = 0;
  let sumStamina = 0;
  let valorElenco = 0;

  for (const p of clubPlayers) {
    sumOvr += p.overall;
    sumAge += p.idade;
    sumMorale += p.atributos.moral;
    sumStamina += p.atributos.energia;
    valorElenco += p.valorMercado;
    contagemPorPosicao[p.posicao]++;
  }

  const payroll = computeClubMonthlyPayroll(club, clubPlayers);
  const strength = computeClubStrength(club, clubPlayers);

  return {
    totalJogadores: count,
    mediaOverall: strength.forcaElenco,
    mediaTitulares: strength.forcaTitular,
    mediaIdade: Math.round((sumAge / count) * 10) / 10,
    mediaMoral: Math.round(sumMorale / count),
    mediaEnergia: Math.round(sumStamina / count),
    folhaJogadores: payroll.folhaJogadores,
    comissaoTecnica: payroll.comissaoTecnica,
    folhaMensal: payroll.folhaTotalMensal,
    valorElenco,
    contagemPorPosicao,
  };
}
