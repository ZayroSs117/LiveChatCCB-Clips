import type { Release } from './github-updates';

export type UpdateState = {
  status: 'idle' | 'checking' | 'available' | 'current' | 'downloading' | 'installing' | 'error' | 'unsupported';
  version?: string;
  notes?: string;
  size?: number;
  message?: string;
};

interface UpdateActions {
  check: () => Promise<Release | null>;
  prepare: (release: Release) => Promise<void>;
  notify: (state: UpdateState) => void;
  quit: () => void;
}

// Keep the download URL, verification digest and destination out of the renderer.
export function createUpdateManager(supported: boolean, actions: UpdateActions) {
  let state: UpdateState = supported ? { status: 'idle' } : { status: 'unsupported' };
  let release: Release | null = null;
  function set(next: UpdateState) {
    state = next;
    actions.notify(next);
    return next;
  }
  return {
    get: () => state,
    async check() {
      if (!supported || ['checking', 'downloading', 'installing'].includes(state.status)) return state;
      release = null;
      set({ status: 'checking' });
      try {
        release = await actions.check();
        if (!release) return set({ status: 'current' });
        const { version, notes, size } = release;
        return set({ status: 'available', version, notes, size });
      } catch {
        return set({ status: 'error', message: 'Impossible de vérifier les mises à jour sur GitHub. Réessaie plus tard.' });
      }
    },
    async confirm(version: unknown) {
      if (state.status !== 'available' || !release || version !== release.version) return state;
      const selected = release;
      release = null;
      set({ ...state, status: 'downloading' });
      try {
        await actions.prepare(selected);
      } catch {
        return set({ status: 'error', message: 'Mise à jour impossible. Vérifie ta connexion et l’accès au dossier de Clips. Ta version est conservée.' });
      }
      set({ ...state, status: 'installing' });
      actions.quit();
      return state;
    },
  };
}
