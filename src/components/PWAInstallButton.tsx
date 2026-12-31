import { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'sidebar' | 'card';
  onAfterAction?: () => void;
}

export function PWAInstallButton({
  variant = 'compact',
  onAfterAction,
}: PWAInstallButtonProps) {
  const { canInstallNative, canShowIOSInstructions, isInstalled, promptInstall } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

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

  // Em navegadores desktop/móveis que ainda não dispararam beforeinstallprompt (nem iOS),
  // mostramos o card educativo na tela Salvar/Carregar, mas escondemos botões compactos vazios
  const canShowCompact = canInstallNative || canShowIOSInstructions;
  if (!canShowCompact && variant !== 'card') {
    return null;
  }

  const handleClick = async () => {
    if (canInstallNative) {
      await promptInstall();
      onAfterAction?.();
      return;
    }
    setShowGuideModal(true);
  };

  return (
    <>
      {variant === 'card' ? (
        <section className="bg-[#121824] border border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm sm:text-base font-bold text-slate-100">
              Instalar no Celular ou Computador
            </h2>
            <p className="text-xs text-slate-400 max-w-xl leading-relaxed">
              Instale o Brazuka Manager na tela inicial para jogar em tela cheia, com abertura instantânea e retomada direta da sua última tela.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClick}
            className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            {canInstallNative ? 'Instalar Aplicativo' : 'Como Instalar no Celular'}
          </button>
        </section>
      ) : variant === 'sidebar' ? (
        <button
          type="button"
          onClick={handleClick}
          className="min-h-[44px] lg:min-h-[38px] w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-500/35 text-xs font-semibold text-emerald-300 transition-colors whitespace-nowrap cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Instalar App
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          className="min-h-[42px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/12 hover:bg-emerald-500/22 border border-emerald-500/35 text-xs font-semibold text-emerald-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Instalar App</span>
        </button>
      )}

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="bg-[#121824] border border-slate-700 rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Smartphone className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                <h3
                  id="pwa-install-guide-title"
                  className="text-sm font-bold text-slate-100"
                >
                  Instalar Brazuka Manager
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label="Fechar instruções de instalação"
                className="min-w-[36px] min-h-[36px] -mr-1.5 -mt-1.5 flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {canShowIOSInstructions ? (
              <ol className="space-y-2.5 text-xs text-slate-300 leading-relaxed list-decimal pl-4">
                <li>
                  Toque no botão <strong className="text-white inline-flex items-center gap-1">Compartilhar <Share className="w-3 h-3 text-emerald-400 inline" aria-hidden="true" /></strong> na barra do Safari.
                </li>
                <li>
                  Role a lista e toque em <strong className="text-white">Adicionar à Tela de Início</strong>.
                </li>
                <li>
                  Confirme em <strong className="text-white">Adicionar</strong> para abrir o jogo em tela cheia.
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-xs text-slate-300 leading-relaxed list-decimal pl-4">
                <li>
                  No <strong className="text-white">Chrome (Android)</strong>, toque no menu <strong className="text-white">⋮</strong> no canto superior direito e escolha <strong className="text-white">Instalar aplicativo</strong> ou <strong className="text-white">Adicionar à tela inicial</strong>.
                </li>
                <li>
                  No <strong className="text-white">iPhone (Safari)</strong>, toque em <strong className="text-white">Compartilhar</strong> e depois em <strong className="text-white">Adicionar à Tela de Início</strong>.
                </li>
                <li>
                  No <strong className="text-white">Computador</strong>, clique no ícone de instalação na barra de endereços do navegador.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => {
                setShowGuideModal(false);
                onAfterAction?.();
              }}
              className="min-h-[42px] w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors cursor-pointer"
            >
              Entendi
            </button>
          </div>
        </div>
      )}
    </>
  );
}
