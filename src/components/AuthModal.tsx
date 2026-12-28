import React, { useEffect, useState } from 'react';
import { Download, Loader2, Lock, Mail, User, X } from 'lucide-react';

interface AuthModalProps {
  open: boolean;
  busy: boolean;
  variant?: 'modal' | 'gate';
  initialMode?: 'login' | 'signup';
  onClose?: () => void;
  onSignIn: (
    email: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string; code?: string }>;
  onSignUp: (
    email: string,
    password: string,
    displayName: string
  ) => Promise<{
    ok: boolean;
    error?: string;
    code?: string;
    requiresEmailConfirmation?: boolean;
    message?: string;
  }>;
}

export function AuthModal({
  open,
  busy,
  variant = 'modal',
  initialMode = 'login',
  onClose,
  onSignIn,
  onSignUp,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success' | 'setup';
    text: string;
  } | null>(null);

  const isGate = variant === 'gate';

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setFeedback(null);
    }
  }, [open, initialMode]);

  useEffect(() => {
    if (isGate || !open || !onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isGate, open, onClose, busy]);

  if (!isGate && !open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (mode === 'login') {
      const res = await onSignIn(email, password);
      if (res.ok) {
        setPassword('');
        onClose?.();
        return;
      }
      setFeedback({
        type: res.code === 'SUPABASE_NOT_CONFIGURED' ? 'setup' : 'error',
        text: res.error ?? 'Não foi possível entrar.',
      });
      return;
    }

    const res = await onSignUp(email, password, displayName);
    if (res.ok) {
      if (res.requiresEmailConfirmation) {
        setFeedback({
          type: 'success',
          text:
            res.message ??
            'Conta criada! Verifique seu e-mail para confirmar o cadastro e depois faça login.',
        });
        setMode('login');
        setPassword('');
        return;
      }
      setPassword('');
      onClose?.();
      return;
    }

    setFeedback({
      type: res.code === 'SUPABASE_NOT_CONFIGURED' ? 'setup' : 'error',
      text: res.error ?? 'Não foi possível criar a conta.',
    });
  };

  return (
    <div
      className={
        isGate
          ? 'min-h-screen w-full bg-[#0B0F17] flex items-center justify-center p-4'
          : 'fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto'
      }
      role={isGate ? 'main' : 'dialog'}
      aria-modal={isGate ? undefined : 'true'}
      aria-labelledby="auth-modal-title"
      onClick={!isGate && onClose && !busy ? onClose : undefined}
    >
      <div
        className="bg-[#121824] border border-slate-700/90 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-800 bg-[#151D2C] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/assets/aistudio/Gemini_Generated_Image_11aa40e26efa6cf2_f3d5a001.png"
              alt=""
              aria-hidden="true"
              className="w-8 h-8 object-contain shrink-0"
            />
            <div className="min-w-0">
              <h2 id="auth-modal-title" className="text-sm font-bold text-slate-100 truncate">
                {mode === 'signup' ? 'Criar Conta no Brazuka Manager' : 'Entrar no Brazuka Manager'}
              </h2>
              <p className="text-xs text-slate-300 truncate">
                Salve e retome suas carreiras na nuvem
              </p>
            </div>
          </div>
          {!isGate && onClose && (
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              aria-label="Fechar janela de conta"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="p-5 space-y-4">
          {/* Brand Logo */}
          <div className="flex flex-col items-center justify-center pt-1 pb-0.5">
            <img
              src="/assets/aistudio/Gemini_Generated_Image_11aa40e26efa6cf2_f3d5a001.png"
              alt="Logotipo Brazuka Manager"
              className="w-24 h-24 object-contain drop-shadow-[0_6px_18px_rgba(16,185,129,0.2)]"
            />
          </div>

          {/* Mode Tabs */}
          <div
            role="tablist"
            aria-label="Tipo de acesso"
            className="grid grid-cols-2 gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-lg"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => {
                setMode('login');
                setFeedback(null);
              }}
              className={`min-h-[44px] sm:min-h-[38px] py-2 text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Entrar
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              onClick={() => {
                setMode('signup');
                setFeedback(null);
              }}
              className={`min-h-[44px] sm:min-h-[38px] py-2 text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer ${
                mode === 'signup'
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Criar Conta
            </button>
          </div>

          {feedback && (
            <div
              role="alert"
              aria-live="polite"
              className={`p-3 rounded-lg border text-xs leading-relaxed space-y-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-950/40 border-emerald-800/70 text-emerald-200'
                  : feedback.type === 'setup'
                    ? 'bg-amber-950/35 border-amber-700/60 text-amber-200'
                    : 'bg-rose-950/40 border-rose-800/70 text-rose-200'
              }`}
            >
              <p>{feedback.text}</p>
              {feedback.type === 'setup' && (
                <div className="pt-1 space-y-1.5 text-xs text-amber-100/90">
                  <p>
                    Adicione <code className="font-mono text-amber-300">SUPABASE_URL</code> e{' '}
                    <code className="font-mono text-amber-300">SUPABASE_ANON_KEY</code> em{' '}
                    <strong>Settings &rarr; Secrets</strong> e execute o script SQL no seu projeto Supabase:
                  </p>
                  <a
                    href="/api/supabase/schema.sql"
                    download="brazuka-manager-supabase-schema.sql"
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    Baixar supabase/schema.sql
                  </a>
                </div>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-display-name" className="block text-xs font-medium text-slate-200 mb-1.5">
                  Nome do Técnico
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <input
                    id="auth-display-name"
                    type="text"
                    required
                    maxLength={60}
                    autoComplete="name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Ex: Carlos Alberto"
                    className="min-h-[44px] w-full bg-[#0B0F17] border border-slate-700 rounded-lg pl-9 pr-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-slate-200 mb-1.5">
                E-mail
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="tecnico@exemplo.com"
                  className="min-h-[44px] w-full bg-[#0B0F17] border border-slate-700 rounded-lg pl-9 pr-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-slate-200 mb-1.5">
                Senha
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={6}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="min-h-[44px] w-full bg-[#0B0F17] border border-slate-700 rounded-lg pl-9 pr-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="min-h-[46px] w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-sm transition-colors cursor-pointer"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              {mode === 'login' ? 'Entrar na Conta' : 'Criar Conta e Começar'}
            </button>
          </form>

          <p className="text-xs text-slate-400 text-center leading-relaxed">
            Todo o progresso da sua carreira é salvo automaticamente na sua conta na nuvem.
          </p>
        </div>
      </div>
    </div>
  );
}
