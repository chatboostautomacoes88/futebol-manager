import React from 'react';

const SYSTEM_LOGO_SRC = '/assets/aistudio/Gemini_Generated_Image_11aa40e26efa6cf2_f3d5a001.png';

interface AppLoaderProps {
  message?: string;
  sublabel?: string;
  variant?: 'fullscreen' | 'overlay' | 'inline';
}

export function AppLoader({
  message = 'Carregando...',
  sublabel = 'Brazuka Manager',
  variant = 'fullscreen',
}: AppLoaderProps) {
  const isInline = variant === 'inline';

  const core = (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center justify-center text-center ${
        isInline ? 'gap-3 py-8 px-4' : 'gap-4 p-6'
      }`}
    >
      <div
        className={`relative flex items-center justify-center ${
          isInline ? 'w-16 h-16' : 'w-24 h-24 sm:w-28 sm:h-28'
        }`}
      >
        {/* Subtle outer static halo */}
        <div
          aria-hidden="true"
          className="absolute inset-0 rounded-full border border-slate-800/90 bg-[#121824]/80"
        />
        {/* Smooth rotating emerald progress arc */}
        <div
          aria-hidden="true"
          className="absolute inset-0 rounded-full border-2 border-transparent border-t-emerald-400 border-r-emerald-500/40 animate-spin"
          style={{ animationDuration: '1.15s' }}
        />
        {/* System Logo */}
        <img
          src={SYSTEM_LOGO_SRC}
          alt="Brazuka Manager"
          className={`relative z-10 object-contain select-none drop-shadow-[0_4px_14px_rgba(16,185,129,0.22)] ${
            isInline ? 'w-10 h-10' : 'w-14 h-14 sm:w-16 sm:h-16'
          }`}
        />
      </div>

      <div className="space-y-1 max-w-xs">
        <p className="text-xs sm:text-sm font-semibold text-slate-100 tracking-tight">
          {message}
        </p>
        {sublabel && (
          <p className="text-[11px] text-slate-400 font-medium">{sublabel}</p>
        )}
      </div>
    </div>
  );

  if (variant === 'overlay') {
    return (
      <div className="fixed inset-0 z-50 bg-[#0B0F17]/82 backdrop-blur-sm flex items-center justify-center p-4">
        <div className="bg-[#121824] border border-slate-800 rounded-2xl px-8 py-6 shadow-2xl">
          {core}
        </div>
      </div>
    );
  }

  if (variant === 'inline') {
    return core;
  }

  return (
    <div className="min-h-screen bg-[#0B0F17] flex items-center justify-center p-6">
      {core}
    </div>
  );
}
