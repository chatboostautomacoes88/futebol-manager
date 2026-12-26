import { CareerSave, Club, FinancialTransaction, SeasonState } from '../types';
import { createInitialClubs } from '../data/clubs';
import { generateAllSquads, generateFreeAgents } from './squadGenerator';
import {
  buildSeasonState,
  createInitialStandings,
  generateRoundRobinFixtures,
} from './fixtureGenerator';

export { createInitialStandings, generateRoundRobinFixtures as generateDoubleRoundRobinFixtures };

export function createInitialSeasonState(clubs: Club[], seasonYear = 2026): SeasonState {
  return buildSeasonState(clubs, seasonYear);
}

export function createNewCareer(
  nomeTecnico: string,
  clubIdUsuario: string,
  seasonYear = 2026
): CareerSave {
  const baseClubs = createInitialClubs();
  const { clubs, players } = generateAllSquads(baseClubs, seasonYear);
  const freeAgents = generateFreeAgents(seasonYear);
  const temporada = buildSeasonState(clubs, seasonYear);
  const userClub = clubs.find((c) => c.id === clubIdUsuario) ?? clubs[0];

  const now = new Date().toISOString();
  const initialLedger: FinancialTransaction[] = [
    {
      id: `tx-init-${Date.now()}-1`,
      data: temporada.dataAtual,
      descricao: `Orçamento inicial aprovado pela diretoria (${userClub.nome})`,
      categoria: 'PATROCINIO',
      valor: userClub.orcamentoInicial,
    },
  ];

  return {
    schemaVersion: 2,
    id: `career-${Date.now()}`,
    criadoEm: now,
    atualizadoEm: now,
    nomeTecnico: nomeTecnico.trim() || 'Treinador',
    clubIdUsuario: userClub.id,
    clubes: clubs,
    jogadores: [...players, ...freeAgents],
    temporada,
    financasHistorico: initialLedger,
    elencosCustomizadosIds: [],
    historicoTemporadas: [],
    noticias: [],
  };
}
