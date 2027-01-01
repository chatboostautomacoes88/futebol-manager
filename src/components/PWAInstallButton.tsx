import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'sidebar' | 'card' | 'banner';
  onAfterAction?: () => void;
}

export function PWAInstallButton({
  variant = 'compact',
  onAfterAction,
}: PWAInstallButtonProps) {
  const {
    canInstallNative,
    canShowIOSInstructions,
    isAndroid,
    isInIframe,
    isInstalled,
    promptInstall,
  } = usePWAInstall();
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installFeedback, setInstallFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!showInstallModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowInstallModal(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showInstallModal]);

  // Já instalado em modo standalone: não exibe CTA redundante
  if (isInstalled) {
    if (variant === 'card') {
      return (
        <div className="bg-[#121824] border border-slate-800 rounded-xl p-5 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-100">Aplicativo Instalado</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              O Brazuka Manager já está rodando em modo aplicativo neste dispositivo.
            </p>
          </div>
          <span className="text-xs font-mono font-semibold text-emerald-400 shrink-0">Ativo</span>
        </div>
      );
    }
    return null;
  }

  const handleOpenModal = () => {
    setInstallFeedback(null);
    setShowInstallModal(true);
  };

  const handleNativeInstall = async () => {
    if (!canInstallNative || installing) return;
    setInstalling(true);
    setInstallFeedback(null);
    try {
      const outcome = await promptInstall();
      if (outcome === 'accepted') {
        setShowInstallModal(false);
        onAfterAction?.();
      } else if (outcome === 'dismissed') {
        setInstallFeedback(
          'Instalação cancelada. Você pode instalar novamente usando os passos abaixo.'
        );
      } else {
        setInstallFeedback(
          'Seu navegador não abriu o instalador automático. Siga os passos rápidos abaixo.'
        );
      }
    } finally {
      setInstalling(false);
    }
  };

  const directAppUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/app` : '/app';

  const modalContent =
    showInstallModal && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-install-modal-title"
            onClick={() => setShowInstallModal(false)}
          >
            <div
              className="bg-[#121824] border-t sm:border border-slate-700/90 rounded-t-2xl sm:rounded-2xl max-w-md w-full p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-6 space-y-4 shadow-2xl max-h-[90dvh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-xl bg-[#080C14] border border-emerald-500/30 p-1.5 flex items-center justify-center shrink-0">
                    <img
                      src="/pwa-192x192.png"
                      alt="Ícone Brazuka Manager"
                      className="w-full h-full object-contain rounded-lg"
                    />
                  </div>
                  <div className="min-w-0">
                    <h3
                      id="pwa-install-modal-title"
                      className="text-base font-bold text-slate-100 leading-tight"
                    >
                      Baixar Brazuka Manager
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Aplicativo leve para celular e computador
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowInstallModal(false)}
                  aria-label="Fechar modal de instalação"
                  className="min-w-[38px] min-h-[38px] -mr-1.5 -mt-1 flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              {/* Benefícios */}
              <ul className="rounded-xl bg-[#0B101A] border border-slate-800/90 p-3.5 space-y-2 text-xs text-slate-300">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>Abre em tela cheia direto na sua conta e carreira</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>Ícone na tela inicial com carregamento instantâneo</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>Grátis, seguro e sem precisar baixar na loja</span>
                </li>
              </ul>

              {installFeedback && (
                <div
                  role="status"
                  className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs text-amber-200 leading-relaxed"
                >
                  {installFeedback}
                </div>
              )}

              {/* Ação principal: Instalação Nativa (Chrome / Edge / Android) */}
              {canInstallNative ? (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={installing}
                    onClick={handleNativeInstall}
                    className="min-h-[46px] w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-bold text-sm transition-colors cursor-pointer shadow-lg shadow-emerald-950/40"
                  >
                    <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{installing ? 'Abrindo instalador...' : 'Baixar e Instalar Agora'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowInstallModal(false)}
                    className="min-h-[40px] w-full rounded-xl bg-slate-800/80 hover:bg-slate-800 text-slate-300 font-medium text-xs transition-colors cursor-pointer"
                  >
                    Agora não
                  </button>
                </div>
              ) : (
                <div className="space-y-3.5">
                  {isInIframe && (
                    <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 space-y-2.5">
                      <p className="text-xs text-emerald-100 leading-relaxed">
                        Você está vendo o jogo dentro de uma janela incorporada. Abra o link direto
                        no navegador para liberar o botão de instalação em 1 toque.
                      </p>
                      <a
                        href={directAppUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[42px] w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        Abrir no navegador para instalar
                      </a>
                    </div>
                  )}

                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <Smartphone className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                      <span>
                        {canShowIOSInstructions
                          ? 'Como instalar no iPhone / iPad'
                          : isAndroid
                            ? 'Como instalar no Android'
                            : 'Como instalar neste dispositivo'}
                      </span>
                    </div>

                    {canShowIOSInstructions ? (
                      <ol className="space-y-2 text-xs text-slate-300 leading-relaxed list-decimal pl-4">
                        <li>
                          No <strong className="text-white">Safari</strong>, toque no botão{' '}
                          <strong className="text-white inline-flex items-center gap-1">
                            Compartilhar{' '}
                            <Share className="w-3 h-3 text-emerald-400 inline" aria-hidden="true" />
                          </strong>{' '}
                          na barra inferior.
                        </li>
                        <li>
                          Role as opções e toque em{' '}
                          <strong className="text-white">Adicionar à Tela de Início</strong>.
                        </li>
                        <li>
                          Toque em <strong className="text-white">Adicionar</strong> para instalar o
                          ícone do Brazuka Manager.
                        </li>
                      </ol>
                    ) : isAndroid ? (
                      <ol className="space-y-2 text-xs text-slate-300 leading-relaxed list-decimal pl-4">
                        <li>
                          No <strong className="text-white">Chrome</strong>, toque no menu{' '}
                          <strong className="text-white">⋮</strong> no canto superior direito.
                        </li>
                        <li>
                          Escolha <strong className="text-white">Instalar aplicativo</strong> ou{' '}
                          <strong className="text-white">Adicionar à tela inicial</strong>.
                        </li>
                        <li>
                          Confirme em <strong className="text-white">Instalar</strong> e abra pelo
                          ícone na tela inicial.
                        </li>
                      </ol>
                    ) : (
                      <ol className="space-y-2 text-xs text-slate-300 leading-relaxed list-decimal pl-4">
                        <li>
                          No <strong className="text-white">Chrome ou Edge (PC)</strong>, clique no
                          ícone de <strong className="text-white">Instalar</strong> na barra de
                          endereços ou abra o menu <strong className="text-white">⋮ → Instalar</strong>.
                        </li>
                        <li>
                          No <strong className="text-white">Android (Chrome)</strong>, toque em{' '}
                          <strong className="text-white">⋮ → Instalar aplicativo</strong>.
                        </li>
                        <li>
                          No <strong className="text-white">iPhone / iPad (Safari)</strong>, toque em{' '}
                          <strong className="text-white">Compartilhar → Adicionar à Tela de Início</strong>.
                        </li>
                      </ol>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setShowInstallModal(false);
                      onAfterAction?.();
                    }}
                    className="min-h-[42px] w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition-colors cursor-pointer"
                  >
                    Entendi
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      {variant === 'banner' ? (
        <section
          aria-labelledby="pwa-banner-heading"
          className="max-w-[1200px] mx-auto px-4 sm:px-6 pt-10 sm:pt-12"
        >
          <div className="relative overflow-hidden rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-[#0F261E] via-[#0E1624] to-[#0B101A] p-6 sm:p-8 lg:px-10 lg:py-9 shadow-xl">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-emerald-500/15 blur-3xl"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-[0.07] bg-[repeating-linear-gradient(90deg,rgba(16,185,129,0.5)_0px,rgba(16,185,129,0.5)_24px,transparent_24px,transparent_48px)]"
            />

            <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="flex items-start gap-4 sm:gap-5 min-w-0">
                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-[#080C14]/90 border border-emerald-400/25 p-2 flex items-center justify-center shadow-lg shrink-0">
                  <img
                    src="/pwa-192x192.png"
                    alt=""
                    aria-hidden="true"
                    className="w-full h-full object-contain rounded-xl"
                  />
                </div>

                <div className="space-y-1.5 min-w-0">
                  <div className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-emerald-400">
                    Aplicativo para Celular e PC
                  </div>
                  <h2
                    id="pwa-banner-heading"
                    className="font-display text-lg sm:text-2xl font-bold tracking-tight text-white leading-snug"
                  >
                    Leve o Brazuka Manager na tela inicial.
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-xl">
                    Jogue em tela cheia, abra direto na sua carreira sem passar pelo navegador e
                    continue cada rodada de onde parou.
                  </p>
                  <div className="pt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] sm:text-xs text-slate-400">
                    <span className="text-slate-200 font-medium">Android</span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span className="text-slate-200 font-medium">iPhone</span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span className="text-slate-200 font-medium">Computador</span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span className="text-emerald-400 font-medium">Instalação Grátis</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-col items-stretch md:items-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleOpenModal}
                  className="min-h-[48px] inline-flex items-center justify-center gap-2.5 px-6 sm:px-7 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm transition-colors whitespace-nowrap cursor-pointer shadow-lg shadow-emerald-950/50"
                >
                  <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                  {canInstallNative ? 'Instalar Aplicativo' : 'Baixar Aplicativo'}
                </button>
                <span className="text-[11px] text-slate-400 text-center md:text-right">
                  Leve, rápido e sem ocupar espaço
                </span>
              </div>
            </div>
          </div>
        </section>
      ) : variant === 'card' ? (
        <section className="bg-[#121824] border border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm sm:text-base font-bold text-slate-100">
              Instalar no Celular ou Computador
            </h2>
            <p className="text-xs text-slate-400 max-w-xl leading-relaxed">
              Instale o Brazuka Manager na tela inicial para jogar em tela cheia, com abertura
              instantânea e retomada direta da sua última tela.
            </p>
          </div>
          <button
            type="button"
            onClick={handleOpenModal}
            className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            {canInstallNative ? 'Instalar Aplicativo' : 'Baixar Aplicativo'}
          </button>
        </section>
      ) : variant === 'sidebar' ? (
        <button
          type="button"
          onClick={handleOpenModal}
          className="min-h-[44px] lg:min-h-[38px] w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-500/35 text-xs font-semibold text-emerald-300 transition-colors whitespace-nowrap cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Baixar App</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleOpenModal}
          className="min-h-[42px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/12 hover:bg-emerald-500/22 border border-emerald-500/35 text-xs font-semibold text-emerald-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="sm:hidden">App</span>
          <span className="hidden sm:inline">Baixar App</span>
        </button>
      )}

      {modalContent}
    </>
  );
}
