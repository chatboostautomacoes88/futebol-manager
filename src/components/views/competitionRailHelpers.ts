import { CareerSave, Club, Competition, Fixture } from '../../types';

export type ClubCompStatusTone = 'active' | 'champion' | 'eliminated' | 'ended' | 'none';

export interface ClubCompStatus {
  label: string;
  tone: ClubCompStatusTone;
  /** 0 = disputando agora, 1 = encerrada / campeão / eliminado, 2 = não participa */
  sortGroup: 0 | 1 | 2;
  participates: boolean;
}

function shortenPhaseLabel(fase?: string): string | null {
  if (!fase) return null;
  const f = fase.trim();
  if (!f) return null;
  if (/fase de grupos/i.test(f)) return 'Grupos';
  if (/oitavas/i.test(f)) return 'Oitavas';
  if (/quartas/i.test(f)) return 'Quartas';
  if (/semi/i.test(f)) return 'Semifinal';
  if (/^final/i.test(f) || /decis/i.test(f)) return 'Final';
  if (/pré|preliminar/i.test(f)) return 'Preliminar';
  if (/1ª fase|primeira fase/i.test(f)) return '1ª Fase';
  if (/2ª fase|segunda fase/i.test(f)) return '2ª Fase';
  if (/3ª fase|terceira fase/i.test(f)) return '3ª Fase';
  if (/rodada/i.test(f)) return 'Em andamento';
  return f.length <= 16 ? f : 'Em andamento';
}

/**
 * Calcula o status real do clube do usuário em uma competição e sua prioridade de ordenação no trilho.
 */
export function getUserClubCompetitionStatus(
  comp: Competition,
  fixtures: Fixture[],
  userClub: Club
): ClubCompStatus {
  const compFixtures = fixtures.filter((f) => f.competitionId === comp.id);
  const userFixtures = compFixtures.filter(
    (f) => f.homeClubId === userClub.id || f.awayClubId === userClub.id
  );
  const participates = comp.clubIds.includes(userClub.id) || userFixtures.length > 0;

  if (!participates) {
    return {
      label: 'Não participa',
      tone: 'none',
      sortGroup: 2,
      participates: false,
    };
  }

  // Competição encerrada com campeão definido
  if (comp.campeaoClubId) {
    if (comp.campeaoClubId === userClub.id) {
      return {
        label: 'Campeão',
        tone: 'champion',
        sortGroup: 1,
        participates: true,
      };
    }
    if (comp.tipo === 'CUP') {
      return {
        label: 'Eliminado',
        tone: 'eliminated',
        sortGroup: 1,
        participates: true,
      };
    }
    return {
      label: 'Encerrada',
      tone: 'ended',
      sortGroup: 1,
      participates: true,
    };
  }

  const userScheduled = userFixtures
    .filter((f) => f.status === 'AGENDADO')
    .sort((a, b) => a.data.localeCompare(b.data));
  const userFinished = userFixtures.filter((f) => f.status === 'FINALIZADO');
  const anyCompScheduled = compFixtures.some((f) => f.status === 'AGENDADO');

  // Em copas/mata-mata, se já jogou, não tem mais jogos agendados e o torneio segue para outros -> Eliminado
  if (
    comp.tipo === 'CUP' &&
    userFinished.length > 0 &&
    userScheduled.length === 0 &&
    anyCompScheduled
  ) {
    return {
      label: 'Eliminado',
      tone: 'eliminated',
      sortGroup: 1,
      participates: true,
    };
  }

  // Todos os jogos da competição terminaram (mesmo sem campeaoClubId explícito)
  if (compFixtures.length > 0 && !anyCompScheduled) {
    return {
      label: 'Encerrada',
      tone: 'ended',
      sortGroup: 1,
      participates: true,
    };
  }

  // Disputando ativamente: mostra fase atual em copas ou "Em andamento" em ligas
  if (comp.tipo === 'CUP') {
    const nextUserMatch = userScheduled[0];
    const phaseLabel =
      shortenPhaseLabel(nextUserMatch?.fase) ??
      shortenPhaseLabel(comp.faseAtual) ??
      'Em andamento';
    return {
      label: phaseLabel,
      tone: 'active',
      sortGroup: 0,
      participates: true,
    };
  }

  return {
    label: 'Em andamento',
    tone: 'active',
    sortGroup: 0,
    participates: true,
  };
}

/**
 * Encontra o ID da competição do próximo jogo agendado do clube do usuário.
 */
export function getNextMatchCompetitionId(career: CareerSave, userClubId: string): string | null {
  const nextFixture = career.temporada.partidas
    .filter(
      (f) =>
        f.status === 'AGENDADO' &&
        (f.homeClubId === userClubId || f.awayClubId === userClubId)
    )
    .sort((a, b) => a.data.localeCompare(b.data) || a.horario.localeCompare(b.horario))[0];
  return nextFixture?.competitionId ?? null;
}

export interface CompetitionRailItem {
  comp: Competition;
  status: ClubCompStatus;
  isNextMatch: boolean;
  isUserEstadual: boolean;
}

/**
 * Ordena as competições do trilho horizontal:
 * 1) Competição do próximo jogo do clube
 * 2) Demais competições que o clube disputa ativamente
 * 3) Competições já encerradas / campeão / eliminado
 * 4) Competições que o clube não participa
 */
export function buildOrderedCompetitionRail(
  railComps: Competition[],
  career: CareerSave,
  userClub: Club,
  userEstadualId?: string
): CompetitionRailItem[] {
  const nextMatchCompId = getNextMatchCompetitionId(career, userClub.id);
  const fixtures = career.temporada.partidas;

  const categoryWeight = (comp: Competition): number => {
    if (comp.tipo === 'LEAGUE' && comp.divisao === userClub.divisao) return 0;
    if (comp.categoria === 'LIBERTADORES') return 1;
    if (comp.categoria === 'SUL_AMERICANA') return 2;
    if (comp.categoria === 'COPA_BRASIL') return 3;
    if (comp.categoria === 'ESTADUAL') return 4;
    if (comp.categoria === 'SUPERCOPA_BRASIL') return 5;
    if (comp.categoria === 'RECOPA_SULAMERICANA') return 6;
    if (comp.categoria === 'MUNDIAL') return 7;
    if (comp.tipo === 'LEAGUE') return 8;
    return 9;
  };

  const items: CompetitionRailItem[] = railComps.map((comp) => {
    const status = getUserClubCompetitionStatus(comp, fixtures, userClub);
    return {
      comp,
      status,
      isNextMatch: comp.id === nextMatchCompId,
      isUserEstadual: comp.id === userEstadualId,
    };
  });

  items.sort((a, b) => {
    // 1. Competição do próximo jogo sempre em primeiro
    if (a.isNextMatch !== b.isNextMatch) return a.isNextMatch ? -1 : 1;
    // 2. Grupo de status: disputando (0) -> encerradas/eliminado/campeão (1) -> não participa (2)
    if (a.status.sortGroup !== b.status.sortGroup) {
      return a.status.sortGroup - b.status.sortGroup;
    }
    // 3. Peso natural das competições
    return categoryWeight(a.comp) - categoryWeight(b.comp);
  });

  return items;
}
