import { CareerSave, Club, FinancialTransaction, Mentality, PassingStyle, PressingStyle } from '../types';
import {
  FREE_AGENT_CLUB_ID,
  MAX_BENCH_SIZE,
  generateFreeAgents,
  selectBestBench,
} from './squadGenerator';
import {
  createInitialFinancialState,
  migrateCareerSalaryCaps,
  syncClubFinancialHealth,
} from './financeEngine';
import { deduplicateNewsFeed } from './newsFeed';
import { ensureCareerDevelopmentState } from './developmentEngine';
import { ensureCareerBoardState } from './boardEngine';
import { ensureCareerSupercups, migrateUnstartedLeagueSchedules } from './fixtureGenerator';

export const CAREER_STORAGE_KEY = 'brasileiro_manager_career_v1';

function normalizeMentality(raw: unknown): Mentality {
  if (raw === 'Retranca' || raw === 'Equilibrado' || raw === 'Ofensivo') return raw;
  if (raw === 'Defensiva') return 'Retranca';
  if (raw === 'Equilibrada') return 'Equilibrado';
  if (raw === 'Ofensiva' || raw === 'Pressão Alta') return 'Ofensivo';
  return 'Equilibrado';
}

function normalizePassingStyle(raw: unknown): PassingStyle {
  if (raw === 'Curto' || raw === 'Misto' || raw === 'Longo') return raw;
  return 'Misto';
}

function normalizePressingStyle(raw: unknown, legacyMentality: unknown): PressingStyle {
  if (raw === 'Leve' || raw === 'Normal' || raw === 'Pressão Alta') return raw;
  if (legacyMentality === 'Pressão Alta') return 'Pressão Alta';
  return 'Normal';
}

// Persistência de carreiras centralizada exclusivamente no banco de dados (Supabase).
// Helpers de localStorage mantidos como no-op apenas por compatibilidade interna.
export function saveCareerToStorage(_career: CareerSave): { ok: boolean; error?: string } {
  return { ok: true };
}

export function loadCareerFromStorage(): CareerSave | null {
  return null;
}

export function clearCareerFromStorage(): void {
  // no-op: sem persistência local
}

export function exportCareerToJson(career: CareerSave): string {
  const payload: CareerSave = {
    ...career,
    atualizadoEm: new Date().toISOString(),
  };
  return JSON.stringify(payload, null, 2);
}

export function parseCareerJson(rawJson: string): CareerSave {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Arquivo JSON inválido ou corrompido.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Estrutura de save inválida.');
  }

  const candidate = parsed as Partial<CareerSave>;

  if (
    !candidate.nomeTecnico ||
    !candidate.clubIdUsuario ||
    !Array.isArray(candidate.clubes) ||
    candidate.clubes.length === 0 ||
    !Array.isArray(candidate.jogadores) ||
    candidate.jogadores.length === 0 ||
    !candidate.temporada ||
    !Array.isArray(candidate.temporada.competicoes)
  ) {
    throw new Error(
      'Este arquivo não corresponde a um save válido do Brazuka Manager (faltam clubes, jogadores ou temporada).'
    );
  }

  const userClubExists = candidate.clubes.some((c) => c.id === candidate.clubIdUsuario);
  if (!userClubExists) {
    throw new Error('O clube do treinador especificado no save não foi encontrado na lista de clubes.');
  }

  // Migração transparente de saves antigos: garante tática completa, notícias, pool de livres e remove photoUrl legado
  const hasFreeAgents = candidate.jogadores.some((p) => p.clubId === FREE_AGENT_CLUB_ID);
  const rawPlayers = hasFreeAgents
    ? candidate.jogadores
    : [...candidate.jogadores, ...generateFreeAgents(candidate.temporada.ano || 2026)];

  const players = rawPlayers.map((p) => {
    const copy = { ...p } as typeof p & { photoUrl?: unknown; foto_url?: unknown };
    delete copy.photoUrl;
    delete copy.foto_url;
    return copy;
  });

  const normalizedClubs: Club[] = candidate.clubes.map((club) => {
    const rawTatica = (club.tatica ?? {}) as Partial<Club['tatica']> & { mentalidade?: unknown };
    const clubPlayers = players.filter((p) => p.clubId === club.id);
    const titularesIds = Array.isArray(rawTatica.titularesIds) ? rawTatica.titularesIds : [];
    const clubPlayerIds = new Set(clubPlayers.map((p) => p.id));
    const existingBench = Array.isArray(rawTatica.reservasIds)
      ? rawTatica.reservasIds.filter((id) => clubPlayerIds.has(id) && !titularesIds.includes(id))
      : [];
    const reservasIds =
      existingBench.length >= MAX_BENCH_SIZE
        ? existingBench.slice(0, MAX_BENCH_SIZE)
        : [
            ...existingBench,
            ...selectBestBench(clubPlayers, [...titularesIds, ...existingBench], MAX_BENCH_SIZE - existingBench.length),
          ];

    const resolvedCrest = club.escudoUrl || club.logoUrl;
    return {
      ...club,
      ...(resolvedCrest ? { logoUrl: resolvedCrest, escudoUrl: resolvedCrest } : {}),
      tatica: {
        formacao: rawTatica.formacao ?? '4-3-3',
        mentalidade: normalizeMentality(rawTatica.mentalidade),
        estiloPasse: normalizePassingStyle(rawTatica.estiloPasse),
        marcacao: normalizePressingStyle(rawTatica.marcacao, rawTatica.mentalidade),
        titularesIds,
        reservasIds,
        capitaoId: rawTatica.capitaoId,
        ...(Array.isArray(rawTatica.taticasSalvas)
          ? { taticasSalvas: rawTatica.taticasSalvas }
          : {}),
      },
    };
  });

  const rawLedger: FinancialTransaction[] = Array.isArray(candidate.financasHistorico)
    ? candidate.financasHistorico.map((tx) => {
        if (
          tx.categoria === 'PATROCINIO' &&
          typeof tx.descricao === 'string' &&
          tx.descricao.toLowerCase().startsWith('orçamento inicial')
        ) {
          return { ...tx, categoria: 'ORCAMENTO_INICIAL' };
        }
        return tx;
      })
    : [];

  const migratedUserClub = normalizedClubs.find((c) => c.id === String(candidate.clubIdUsuario));
  const currentDateISO = candidate.temporada.dataAtual || `${candidate.temporada.ano || 2026}-01-14`;
  const migratedFinancialState = syncClubFinancialHealth(
    migratedUserClub?.orcamentoAtual ?? 0,
    candidate.financasEstado ?? createInitialFinancialState(currentDateISO),
    currentDateISO
  );

  return migrateCareerSalaryCaps(
    ensureCareerBoardState(
      ensureCareerDevelopmentState(
        migrateUnstartedLeagueSchedules(
          ensureCareerSupercups({
      schemaVersion: Math.max(candidate.schemaVersion ?? 1, 3),
      id: candidate.id ?? `career-imported-${Date.now()}`,
      criadoEm: candidate.criadoEm ?? new Date().toISOString(),
      atualizadoEm: new Date().toISOString(),
      nomeTecnico: String(candidate.nomeTecnico),
      clubIdUsuario: String(candidate.clubIdUsuario),
      clubes: normalizedClubs,
      jogadores: players,
      temporada: {
        ...candidate.temporada,
        competicoes: candidate.temporada.competicoes.map((comp) => {
          const trophy = comp.trofeuUrl || comp.trophyUrl;
          return {
            ...comp,
            ...(trophy ? { trofeuUrl: trophy, trophyUrl: trophy } : {}),
          };
        }),
      },
      financasHistorico: rawLedger,
      elencosCustomizadosIds: Array.isArray(candidate.elencosCustomizadosIds)
        ? candidate.elencosCustomizadosIds
        : [],
      historicoTemporadas: Array.isArray(candidate.historicoTemporadas)
        ? candidate.historicoTemporadas
        : [],
      noticias: Array.isArray(candidate.noticias)
        ? deduplicateNewsFeed(candidate.noticias, 60)
        : [],
      dificuldade: candidate.dificuldade === 'DIFICIL' ? 'DIFICIL' : 'FACIL',
      propostasRecebidas: Array.isArray(candidate.propostasRecebidas)
        ? candidate.propostasRecebidas
        : [],
      patrocinioAtivo: candidate.patrocinioAtivo ?? null,
      ofertasPatrocinio: Array.isArray(candidate.ofertasPatrocinio)
        ? candidate.ofertasPatrocinio
        : [],
      pedidosTransferencia: Array.isArray(candidate.pedidosTransferencia)
        ? candidate.pedidosTransferencia
        : [],
      financasEstado: migratedFinancialState,
      treino: candidate.treino,
      baseJogadores: Array.isArray(candidate.baseJogadores) ? candidate.baseJogadores : undefined,
      ultimoAnoFornadaBase:
        typeof candidate.ultimoAnoFornadaBase === 'number'
          ? candidate.ultimoAnoFornadaBase
          : undefined,
      obrigacoesTransferencia: Array.isArray(candidate.obrigacoesTransferencia)
        ? candidate.obrigacoesTransferencia
        : [],
      emprestimosBancarios: Array.isArray(candidate.emprestimosBancarios)
        ? candidate.emprestimosBancarios
        : [],
      movimentacoesMercado: Array.isArray(candidate.movimentacoesMercado)
        ? candidate.movimentacoesMercado
        : [],
      diretoria: candidate.diretoria,
      reputacaoTecnico:
        typeof candidate.reputacaoTecnico === 'number' ? candidate.reputacaoTecnico : undefined,
      dataPackId: typeof candidate.dataPackId === 'string' ? candidate.dataPackId : undefined,
      dataPackName: typeof candidate.dataPackName === 'string' ? candidate.dataPackName : undefined,
      dataPackVersion:
        typeof candidate.dataPackVersion === 'string' ? candidate.dataPackVersion : undefined,
      clubesAuxiliares: Array.isArray(candidate.clubesAuxiliares)
        ? candidate.clubesAuxiliares
        : undefined,
          })
        )
      )
    )
  );
}

export function downloadJsonFile(filename: string, jsonContent: string): void {
  const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
