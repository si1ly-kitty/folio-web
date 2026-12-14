import React, { useState } from 'react';
import { KeyRound, Lock, RotateCcw, ShieldCheck } from 'lucide-react';
import { useWorkspace } from '../../store/WorkspaceContext';

export const VaultLockScreen: React.FC = () => {
  const { unlockVault, resetDemoWorkspace } = useWorkspace();
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passphrase) return;
    setBusy(true);
    setError(null);
    try {
      await unlockVault(passphrase);
      setPassphrase('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Incorrect passphrase.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-dvh w-full items-center justify-center bg-[var(--sidebar-bg)] px-4 text-[var(--foreground)]">
      <div className="w-full max-w-[400px] rounded-xl border border-[var(--border)] bg-[var(--popover-bg)] p-6 notion-popover">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--foreground)] text-[var(--background)]">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-[16px] font-semibold tracking-tight text-[var(--foreground)]">
              Folio Vault Locked
            </h1>
            <p className="text-xs text-[var(--muted-foreground)]">
              AES-256-GCM encrypted locally on this device
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3">
          <label className="block text-xs font-medium text-[var(--muted-foreground)]">
            Vault passphrase
            <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--background)] px-3 py-2 focus-within:border-[var(--accent)]">
              <KeyRound className="h-4 w-4 shrink-0 text-[var(--muted-foreground)]" />
              <input
                type="password"
                autoFocus
                autoComplete="current-password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Enter passphrase to unlock..."
                className="min-w-0 flex-1 bg-transparent text-sm text-[var(--foreground)] focus:outline-none"
              />
            </div>
          </label>

          {error && (
            <div
              role="alert"
              className="rounded-md border border-[#D44C47]/40 bg-[#FDEBEC] px-3 py-2 text-xs text-[#D44C47] dark:bg-[#3A2222] dark:text-[#FF7369]"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy || !passphrase}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4" />
            <span>{busy ? 'Decrypting...' : 'Unlock vault'}</span>
          </button>
        </form>

        <div className="mt-5 border-t border-[var(--border)] pt-3.5 text-center text-[11.5px] text-[var(--muted-foreground)]">
          <p>Zero-knowledge encryption: your passphrase never leaves memory.</p>
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="mt-2 inline-flex items-center gap-1 text-[11px] text-[var(--muted-foreground)] underline hover:text-[#D44C47]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Forgot passphrase? Reset local workspace</span>
            </button>
          ) : (
            <div className="mt-2 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  resetDemoWorkspace();
                  setConfirmReset(false);
                }}
                className="rounded bg-[#D44C47] px-2.5 py-1 text-xs font-medium text-white"
              >
                Wipe &amp; reset workspace
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded px-2 py-1 text-xs text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
