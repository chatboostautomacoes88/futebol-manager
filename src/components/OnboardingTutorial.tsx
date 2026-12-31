import { ArrowRight, X } from 'lucide-react';
import { Club, NavSection } from '../types';
import { TUTORIAL_STEPS, TutorialStepId } from '../hooks/useOnboardingTutorial';

interface CompactGuideBarProps {
  stepNumber: number;
  totalSteps: number;
  title: string;
  caption: string;
  action?: {
    label: string;
    onClick: () => void;
  };
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
  dismissLabel: string;
  onDismiss: () => void;
}

function CompactGuideBar({
  stepNumber,
  totalSteps,
  title,
  caption,
  action,
  secondaryAction,
  dismissLabel,
  onDismiss,
}: CompactGuideBarProps) {
  return (
    <section
      aria-label="Guia rápido da primeira carreira"
      className="mb-5 rounded-xl bg-[#121824] border border-slate-800 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div className="flex items-start sm:items-center gap-3 min-w-0">
        <span className="font-mono text-xs font-bold text-emerald-400 tabular-nums whitespace-nowrap shrink-0 pt-0.5 sm:pt-0">
          {stepNumber}/{totalSteps}
        </span>
        <div className="min-w-0">
          <div className="text-xs sm:text-sm font-semibold text-slate-100 leading-snug">
            {title}
          </div>
          <p className="text-xs text-slate-400 leading-snug mt-0.5">{caption}</p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {action && (
          <button
            type="button"
            onClick={action.onClick}
            className="min-h-[40px] sm:min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer"
          >
            {action.label}
            <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </button>
        )}
        {secondaryAction && (
          <button
            type="button"
            onClick={secondaryAction.onClick}
            className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium text-xs transition-colors whitespace-nowrap cursor-pointer"
          >
            {secondaryAction.label}
          </button>
        )}
        <button
          type="button"
          onClick={onDismiss}
          aria-label={dismissLabel}
          title={dismissLabel}
          className="min-w-[40px] min-h-[40px] sm:min-w-[34px] sm:min-h-[34px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}

interface PreGameTutorialBannerProps {
  selectedClub: Club;
  onDismiss: () => void;
}

export function PreGameTutorialBanner({
  selectedClub,
  onDismiss,
}: PreGameTutorialBannerProps) {
  return (
    <CompactGuideBar
      stepNumber={1}
      totalSteps={TUTORIAL_STEPS.length}
      title={`Escolha seu clube e inicie com o ${selectedClub.nome}`}
      caption="Defina nível, patrocínio master e nome do técnico no painel ao lado."
      dismissLabel="Pular guia"
      onDismiss={onDismiss}
    />
  );
}

interface InCareerTutorialBannerProps {
  step: TutorialStepId;
  activeSection: NavSection;
  club: Club;
  onNavigate: (section: NavSection) => void;
  onSimulateFirstRound: () => void;
  onAdvanceStep: (step: TutorialStepId) => void;
  onComplete: () => void;
  onDismiss: () => void;
}

export function InCareerTutorialBanner({
  step,
  activeSection,
  club,
  onNavigate,
  onSimulateFirstRound,
  onAdvanceStep,
  onComplete,
  onDismiss,
}: InCareerTutorialBannerProps) {
  const effectiveStep: TutorialStepId = step === 'choose_club' ? 'setup_xi' : step;

  if (effectiveStep === 'setup_xi') {
    const onSquad = activeSection === 'squad';
    return (
      <CompactGuideBar
        stepNumber={2}
        totalSteps={TUTORIAL_STEPS.length}
        title={`Monte os titulares do ${club.nome}`}
        caption={
          onSquad
            ? 'Toque em qualquer jogador para trocar e use a prancheta no topo para ajustar a tática.'
            : 'Ajuste titulares, formação e energia antes da estreia.'
        }
        action={
          onSquad
            ? {
                label: 'Ir para 1ª Rodada',
                onClick: () => {
                  onAdvanceStep('setup_xi');
                  onNavigate('matchday');
                },
              }
            : {
                label: 'Abrir Elenco',
                onClick: () => onNavigate('squad'),
              }
        }
        dismissLabel="Dispensar guia"
        onDismiss={onDismiss}
      />
    );
  }

  if (effectiveStep === 'play_round') {
    const onMatchday = activeSection === 'matchday';
    return (
      <CompactGuideBar
        stepNumber={3}
        totalSteps={TUTORIAL_STEPS.length}
        title="Dispute a 1ª rodada"
        caption={
          onMatchday
            ? 'Inicie ao vivo com 5 trocas ou simule a rodada agora.'
            : 'Entre em campo na estreia ou avance diretamente.'
        }
        action={
          onMatchday
            ? { label: 'Simular Rodada', onClick: onSimulateFirstRound }
            : { label: 'Dia de Jogo', onClick: () => onNavigate('matchday') }
        }
        secondaryAction={!onMatchday ? { label: 'Simular', onClick: onSimulateFirstRound } : undefined}
        dismissLabel="Dispensar guia"
        onDismiss={onDismiss}
      />
    );
  }

  const onMarket = activeSection === 'market';
  return (
    <CompactGuideBar
      stepNumber={4}
      totalSteps={TUTORIAL_STEPS.length}
      title="Explore o Mercado"
      caption={
        onMarket
          ? 'Busque reforços, negocie empréstimos ou liste atletas para receber propostas.'
          : 'Veja alvos disponíveis, empréstimos e renovações de contrato.'
      }
      action={
        onMarket
          ? { label: 'Concluir Guia', onClick: onComplete }
          : { label: 'Abrir Mercado', onClick: () => onNavigate('market') }
      }
      dismissLabel="Dispensar guia"
      onDismiss={onDismiss}
    />
  );
}
