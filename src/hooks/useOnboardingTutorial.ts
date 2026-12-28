import { useCallback, useEffect, useState } from 'react';

export type TutorialStepId = 'choose_club' | 'setup_xi' | 'play_round' | 'explore_market';

export const TUTORIAL_STEPS: Array<{
  id: TutorialStepId;
  index: number;
  shortLabel: string;
}> = [
  { id: 'choose_club', index: 1, shortLabel: 'Escolher clube' },
  { id: 'setup_xi', index: 2, shortLabel: 'Montar XI' },
  { id: 'play_round', index: 3, shortLabel: '1ª rodada' },
  { id: 'explore_market', index: 4, shortLabel: 'Mercado' },
];

interface PersistedTutorialState {
  status: 'active' | 'dismissed' | 'completed';
  step: TutorialStepId;
}

const STORAGE_PREFIX = 'brazuka_onboarding_v1:';

function readPersistedState(userId: string): PersistedTutorialState | null {
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedTutorialState>;
    if (
      (parsed.status === 'active' ||
        parsed.status === 'dismissed' ||
        parsed.status === 'completed') &&
      (parsed.step === 'choose_club' ||
        parsed.step === 'setup_xi' ||
        parsed.step === 'play_round' ||
        parsed.step === 'explore_market')
    ) {
      return { status: parsed.status, step: parsed.step };
    }
    return null;
  } catch {
    return null;
  }
}

function writePersistedState(userId: string, state: PersistedTutorialState): void {
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify(state));
  } catch {
    // ignore storage quota/privacy mode errors
  }
}

export interface OnboardingTutorialController {
  visible: boolean;
  status: 'active' | 'dismissed' | 'completed';
  step: TutorialStepId;
  advanceFromStep: (completedStep: TutorialStepId) => void;
  goToStep: (step: TutorialStepId) => void;
  dismiss: () => void;
  complete: () => void;
  restart: (inCareer: boolean) => void;
}

export function useOnboardingTutorial(
  userId: string | null,
  cloudCareersCount: number,
  hasActiveCareer: boolean
): OnboardingTutorialController {
  const [state, setState] = useState<PersistedTutorialState>({
    status: 'dismissed',
    step: 'choose_club',
  });

  // Inicializa o estado do tutorial conforme o usuário autenticado
  useEffect(() => {
    if (!userId) {
      setState({ status: 'dismissed', step: 'choose_club' });
      return;
    }

    const saved = readPersistedState(userId);
    if (saved) {
      setState(saved);
      return;
    }

    // Novo usuário (sem carreiras salvas ainda): inicia o tutorial automaticamente no passo 1
    if (cloudCareersCount === 0) {
      const initial: PersistedTutorialState = {
        status: 'active',
        step: hasActiveCareer ? 'setup_xi' : 'choose_club',
      };
      writePersistedState(userId, initial);
      setState(initial);
    } else {
      setState({ status: 'completed', step: 'explore_market' });
    }
  }, [userId, cloudCareersCount, hasActiveCareer]);

  const updateAndPersist = useCallback(
    (next: PersistedTutorialState) => {
      setState(next);
      if (userId) {
        writePersistedState(userId, next);
      }
    },
    [userId]
  );

  const advanceFromStep = useCallback(
    (completedStep: TutorialStepId) => {
      setState((prev) => {
        if (prev.status !== 'active' || prev.step !== completedStep) return prev;
        let next: PersistedTutorialState;
        if (completedStep === 'choose_club') {
          next = { status: 'active', step: 'setup_xi' };
        } else if (completedStep === 'setup_xi') {
          next = { status: 'active', step: 'play_round' };
        } else if (completedStep === 'play_round') {
          next = { status: 'active', step: 'explore_market' };
        } else {
          next = { status: 'completed', step: 'explore_market' };
        }
        if (userId) writePersistedState(userId, next);
        return next;
      });
    },
    [userId]
  );

  const goToStep = useCallback(
    (step: TutorialStepId) => {
      updateAndPersist({ status: 'active', step });
    },
    [updateAndPersist]
  );

  const dismiss = useCallback(() => {
    setState((prev) => {
      const next: PersistedTutorialState = { ...prev, status: 'dismissed' };
      if (userId) writePersistedState(userId, next);
      return next;
    });
  }, [userId]);

  const complete = useCallback(() => {
    updateAndPersist({ status: 'completed', step: 'explore_market' });
  }, [updateAndPersist]);

  const restart = useCallback(
    (inCareer: boolean) => {
      updateAndPersist({
        status: 'active',
        step: inCareer ? 'setup_xi' : 'choose_club',
      });
    },
    [updateAndPersist]
  );

  return {
    visible: Boolean(userId) && state.status === 'active',
    status: state.status,
    step: state.step,
    advanceFromStep,
    goToStep,
    dismiss,
    complete,
    restart,
  };
}
