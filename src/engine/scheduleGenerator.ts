import { CareerSave, Club, FinancialTransaction, GameDifficulty, SeasonState } from '../types';
import { createInitialClubs } from '../data/clubs';
import { generateAllSquads, generateFreeAgents } from './squadGenerator';
import {
  buildSeasonState,
  createInitialStandings,
  generateRoundRobinFixtures,
} from './fixtureGenerator';
import { getTransferWindowStatus } from './transferWindow';

export { createInitialStandings, generateRoundRobinFixtures as generateDoubleRoundRobinFixtures };

export function createInitialSeasonState(clubs: Club[], seasonYear = 2026): SeasonState {
  return buildSeasonState(clubs, seasonYear);
}

export function createNewCareer(
  nomeTecnico: string,
  clubIdUsuario: string,
  seasonYear = 2026,
  dificuldade: GameDifficulty = 'FACIL'
): CareerSave {
  const baseClubs = createInitialClubs();
  const { clubs: generatedClubs, players } = generateAllSquads(baseClubs, seasonYear);
  const budgetMult = dificuldade === 'DIFICIL' ? 0.85 : 1.2;
  const clubs = generatedClubs.map((c) =>
    c.id === clubIdUsuario
      ? {
          ...c,
          orcamentoInicial: Math.round(c.orcamentoInicial * budgetMult),
          orcamentoAtual: Math.round(c.orcamentoAtual * budgetMult),
        }
      : c
  );

  const freeAgents = generateFreeAgents(seasonYear);
  const rawSeason = buildSeasonState(clubs, seasonYear);
  const temporada: SeasonState = {
    ...rawSeason,
    janelaTransferenciasAberta: getTransferWindowStatus(rawSeason.dataAtual).isInternationalOpen,
  };
  const userClub = clubs.find((c) => c.id === clubIdUsuario) ?? clubs[0];

  const now = new Date().toISOString();
  const initialLedger: FinancialTransaction[] = [
    {
      id: `tx-init-${Date.now()}-1`,
      data: temporada.dataAtual,
      descricao: `Orçamento inicial aprovado pela diretoria (${userClub.nome} · Nível ${
        dificuldade === 'DIFICIL' ? 'Difícil' : 'Fácil'
      })`,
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
    dificuldade,
    propostasRecebidas: [],
  };
}
