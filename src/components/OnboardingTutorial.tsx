import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  Compass,
  FastForward,
  Play,
  Users,
  X,
} from 'lucide-react';
import { NavSection } from '../types';
import { TUTORIAL_STEPS, TutorialStepId } from '../hooks/useOnboardingTutorial';

interface PreGameTutorialBannerProps {
  selectedClubName: string;
  onDismiss: () => void;
}

/**
 * Passo 1 do tutorial curto: exibido no topo da tela de escolha de clube.
 * Dispensável a qualquer momento sem bloquear nenhum controle da página.
 */
export function PreGameTutorialBanner({
  selectedClubName,
  onDismiss,
}: PreGameTutorialBannerProps) {
  return (
    <section
      aria-label="Guia rápido da primeira carreira"
      className="mb-6 bg-[#121824] border border-emerald-500/40 rounded-2xl p-4 sm:p-5 space-y-3.5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0 mt-0.5">
            <Compass className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-400 font-semibold">
              <span>Guia da 1ª Carreira</span>
              <span aria-hidden="true" className="text-slate-500">
                ·
              </span>
              <span className="font-mono tabular-nums text-slate-300">Passo 1 de 4</span>
            </div>
            <h2 className="text-sm sm:text-base font-bold text-slate-100">
              Escolha seu clube e assuma o comando
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-3xl">
              Selecione qualquer equipe da Série A ou B na lista abaixo, ajuste o nível de
              dificuldade e o patrocinador master à direita, e clique em{' '}
              <strong className="text-emerald-300">&quot;Assumir o {selectedClubName}&quot;</strong>.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dispensar tutorial inicial"
          className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>Pular guia</span>
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* 4-Step Progress Strip */}
      <ol
        aria-label="Etapas do tutorial"
        className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-800/80 text-xs"
      >
        {TUTORIAL_STEPS.map((s) => {
          const isCurrent = s.id === 'choose_club';
          return (
            <li
              key={s.id}
              className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg ${
                isCurrent
                  ? 'bg-emerald-500/12 border border-emerald-500/35 text-emerald-300 font-semibold'
                  : 'text-slate-400'
              }`}
            >
              <span className="font-mono text-[11px] tabular-nums">{s.index}.</span>
              <span className="truncate">{s.shortLabel}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

interface InCareerTutorialBannerProps {
  step: TutorialStepId;
  activeSection: NavSection;
  clubName: string;
  onNavigate: (section: NavSection) => void;
  onSimulateFirstRound: () => void;
  onAdvanceStep: (step: TutorialStepId) => void;
  onComplete: () => void;
  onDismiss: () => void;
}

/**
 * Passos 2, 3 e 4 do tutorial curto dentro da primeira carreira:
 * Montar XI -> Avançar/Simular 1ª rodada -> Explorar Mercado.
 * Fica inline no topo do conteúdo principal (não ocupa espaço sticky no mobile) e é 100% dispensável.
 */
export function InCareerTutorialBanner({
  step,
  activeSection,
  clubName,
  onNavigate,
  onSimulateFirstRound,
  onAdvanceStep,
  onComplete,
  onDismiss,
}: InCareerTutorialBannerProps) {
  const effectiveStep: TutorialStepId = step === 'choose_club' ? 'setup_xi' : step;
  const stepMeta = TUTORIAL_STEPS.find((s) => s.id === effectiveStep) ?? TUTORIAL_STEPS[1];

  const content = (() => {
    if (effectiveStep === 'setup_xi') {
      const onSquad = activeSection === 'squad';
      return {
        title: onSquad
          ? `Revise o XI titular e a tática do ${clubName}`
          : 'Monte seu XI titular e defina a tática',
        description: onSquad
          ? 'Toque em dois jogadores para trocar posições, teste formações ou clique em "Salvar Tática". Quando estiver pronto, avance para a 1ª rodada.'
          : 'Antes de entrar em campo, confira sua escalação inicial, formação e energia do elenco na tela de Elenco & Tática.',
        primaryAction: onSquad
          ? {
              label: 'XI pronto — Ir para 1ª Rodada',
              icon: ArrowRight,
              onClick: () => {
                onAdvanceStep('setup_xi');
                onNavigate('matchday');
              },
            }
          : {
              label: 'Abrir Elenco & Tática',
              icon: Users,
              onClick: () => onNavigate('squad'),
            },
        secondaryAction: onSquad
          ? null
          : {
              label: 'Pular para 1ª Rodada',
              onClick: () => onAdvanceStep('setup_xi'),
            },
      };
    }

    if (effectiveStep === 'play_round') {
      const onMatchday = activeSection === 'matchday';
      return {
        title: onMatchday
          ? 'Inicie sua estreia ao vivo ou simule a partida'
          : 'Avance e dispute sua primeira rodada',
        description: onMatchday
          ? 'Use "Iniciar Partida" para acompanhar minuto a minuto com substituições e ajustes táticos, ou clique em "Simular Instantâneo" para avançar rápido.'
          : 'Você pode comandar a estreia ao vivo em Dia de Jogo ou simular a 1ª rodada agora para ver a tabela, notícias e evolução em ação.',
        primaryAction: onMatchday
          ? {
              label: 'Simular 1ª Rodada Agora',
              icon: FastForward,
              onClick: onSimulateFirstRound,
            }
          : {
              label: 'Ir para Dia de Jogo',
              icon: Play,
              onClick: () => onNavigate('matchday'),
            },
        secondaryAction: onMatchday
          ? {
              label: 'Avançar guia para Mercado',
              onClick: () => onAdvanceStep('play_round'),
            }
          : {
              label: 'Simular 1ª Rodada',
              onClick: onSimulateFirstRound,
            },
      };
    }

    const onMarket = activeSection === 'market';
    return {
      title: onMarket
        ? 'Explore o Mercado, contratos e propostas'
        : 'Conheça o Mercado de Transferências',
      description: onMarket
        ? 'Aqui você busca reforços de outros clubes, contrata livres, renova contratos e responde a propostas. Liste atletas em "Elenco & Contratos" para atrair ofertas.'
        : 'Por fim, visite o Mercado para ver jogadores disponíveis, renovar vínculos e entender como receber propostas da IA.',
      primaryAction: onMarket
        ? {
            label: 'Concluir Guia Inicial',
            icon: Check,
            onClick: onComplete,
          }
        : {
            label: 'Explorar Mercado',
            icon: ArrowLeftRight,
            onClick: () => onNavigate('market'),
          },
      secondaryAction: onMarket
        ? null
        : {
            label: 'Concluir agora',
            onClick: onComplete,
          },
    };
  })();

  const PrimaryIcon = content.primaryAction.icon;

  return (
    <section
      aria-label="Tutorial rápido da primeira carreira"
      className="mb-5 bg-[#121824] border border-emerald-500/40 rounded-2xl p-4 sm:p-5 space-y-3.5"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0 mt-0.5">
            <Compass className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-400 font-semibold">
              <span>Guia da 1ª Carreira</span>
              <span aria-hidden="true" className="text-slate-500">
                ·
              </span>
              <span className="font-mono tabular-nums text-slate-300">
                Passo {stepMeta.index} de 4
              </span>
            </div>
            <h2 className="text-sm sm:text-base font-bold text-slate-100">{content.title}</h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-2xl">
              {content.description}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={content.primaryAction.onClick}
            className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer"
          >
            <PrimaryIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            {content.primaryAction.label}
          </button>

          {content.secondaryAction && (
            <button
              type="button"
              onClick={content.secondaryAction.onClick}
              className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer"
            >
              {content.secondaryAction.label}
            </button>
          )}

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dispensar tutorial"
            className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl text-slate-300 hover:text-white hover:bg-slate-800/80 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
          >
            <span>Dispensar</span>
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Step progress bar */}
      <ol
        aria-label="Progresso do tutorial"
        className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2.5 border-t border-slate-800/80 text-xs"
      >
        {TUTORIAL_STEPS.map((s) => {
          const done = s.index < stepMeta.index;
          const active = s.index === stepMeta.index;
          return (
            <li
              key={s.id}
              className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg ${
                active
                  ? 'bg-emerald-500/12 border border-emerald-500/35 text-emerald-300 font-semibold'
                  : done
                    ? 'text-emerald-400/90'
                    : 'text-slate-400'
              }`}
            >
              {done ? (
                <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <span className="font-mono text-[11px] tabular-nums">{s.index}.</span>
              )}
              <span className="truncate">{s.shortLabel}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
