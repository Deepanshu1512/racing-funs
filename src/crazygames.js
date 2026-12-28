// Safe CrazyGames SDK v3 wrapper with graceful fallback for local/standalone play.
const SAVE_KEY = 'apex_drift_gp_save_v1';

class CrazyGamesBridge {
  constructor() {
    this.sdk = null;
    this.ready = false;
    this.activeGameplay = false;
  }

  async init() {
    try {
      if (window.CrazyGames && window.CrazyGames.SDK) {
        await window.CrazyGames.SDK.init();
        this.sdk = window.CrazyGames.SDK;
        this.ready = true;
      }
    } catch {
      this.sdk = null;
      this.ready = false;
    }
  }

  loadingStart() {
    try {
      this.sdk?.game?.loadingStart?.();
    } catch {}
  }

  loadingStop() {
    try {
      this.sdk?.game?.loadingStop?.();
    } catch {}
  }

  gameplayStart() {
    if (this.activeGameplay) return;
    this.activeGameplay = true;
    try {
      this.sdk?.game?.gameplayStart?.();
    } catch {}
  }

  gameplayStop() {
    if (!this.activeGameplay) return;
    this.activeGameplay = false;
    try {
      this.sdk?.game?.gameplayStop?.();
    } catch {}
  }

  happytime() {
    try {
      this.sdk?.game?.happytime?.();
    } catch {}
  }

  requestMidgameAd(onDone) {
    if (!this.ready || !this.sdk?.ad?.requestAd) {
      onDone?.();
      return;
    }
    try {
      this.sdk.ad.requestAd('midgame', {
        adFinished: () => onDone?.(),
        adError: () => onDone?.(),
        adStarted: () => {},
      });
    } catch {
      onDone?.();
    }
  }

  loadSave(defaultSave) {
    try {
      const raw = this.ready && this.sdk?.data?.getItem
        ? this.sdk.data.getItem(SAVE_KEY)
        : localStorage.getItem(SAVE_KEY);
      if (!raw) return { ...defaultSave, unlockedCars: [...defaultSave.unlockedCars], bestLaps: {} };
      const parsed = JSON.parse(raw);
      return {
        ...defaultSave,
        ...parsed,
        unlockedCars: Array.isArray(parsed.unlockedCars) && parsed.unlockedCars.length
          ? parsed.unlockedCars
          : [...defaultSave.unlockedCars],
        bestLaps: parsed.bestLaps && typeof parsed.bestLaps === 'object' ? parsed.bestLaps : {},
      };
    } catch {
      return { ...defaultSave, unlockedCars: [...defaultSave.unlockedCars], bestLaps: {} };
    }
  }

  writeSave(save) {
    try {
      const json = JSON.stringify(save);
      if (this.ready && this.sdk?.data?.setItem) {
        this.sdk.data.setItem(SAVE_KEY, json);
      }
      localStorage.setItem(SAVE_KEY, json);
    } catch {}
  }
}

export const cg = new CrazyGamesBridge();
