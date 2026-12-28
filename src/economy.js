// Position-based coin payouts, difficulty multipliers, and best-lap bonuses.
export const DEFAULT_SAVE = {
  coins: 120,
  unlockedCars: ['apex-gt', 'vortex-rs'],
  selectedCar: 'apex-gt',
  selectedTrack: 'sunlit-coast',
  bestLaps: {},
  highwayBest: 0,
  upgrades: { engine: 0, tires: 0, nitro: 0, brakes: 0 },
};

export const UPGRADE_DEFS = [
  { key: 'engine', label: 'ENGINE', baseCost: 120, max: 5 },
  { key: 'tires', label: 'TIRES', baseCost: 110, max: 5 },
  { key: 'nitro', label: 'NITRO', baseCost: 130, max: 5 },
  { key: 'brakes', label: 'BRAKES', baseCost: 100, max: 5 },
];

export function getUpgradeCost(key, level) {
  const def = UPGRADE_DEFS.find((u) => u.key === key) || UPGRADE_DEFS[0];
  return Math.round(def.baseCost * (1 + level * 0.75));
}

export function applyUpgradesToSpec(spec, upgrades = {}) {
  const eng = upgrades.engine || 0;
  const tir = upgrades.tires || 0;
  const nit = upgrades.nitro || 0;
  const brk = upgrades.brakes || 0;
  return {
    ...spec,
    maxSpeed: spec.maxSpeed + eng * 1.8,
    accel: spec.accel + eng * 1.6 + brk * 0.5,
    grip: spec.grip + tir * 0.35,
    turnRate: spec.turnRate + tir * 0.06,
    nitroPower: spec.nitroPower + nit * 1.5,
    nitroCap: spec.nitroCap + nit * 8,
  };
}

export const ORDINAL = ['st', 'nd', 'rd', 'th'];
export const POSITION_REWARDS = [200, 120, 70, 30];
export const DIFFICULTY_MULT = { EASY: 1.0, MEDIUM: 1.25, HARD: 1.5 };
export const BEST_LAP_BONUS = 40;

export function getTrackPositionPayouts(trackDef) {
  const mult = DIFFICULTY_MULT[trackDef.difficulty] || 1.0;
  return POSITION_REWARDS.map((base) => Math.round(base * mult));
}

export function calculateRaceReward(rank, trackDef, isNewBestLap, driftScore = 0) {
  const baseReward = POSITION_REWARDS[Math.min(POSITION_REWARDS.length - 1, Math.max(0, rank - 1))];
  const diffName = trackDef.difficulty || 'EASY';
  const mult = DIFFICULTY_MULT[diffName] || 1.0;
  const diffBonus = Math.round(baseReward * (mult - 1));
  const lapBonus = isNewBestLap ? BEST_LAP_BONUS : 0;
  const driftBonus = Math.min(80, Math.floor(driftScore / 150) * 5);
  return {
    baseReward,
    diffName,
    diffBonus,
    lapBonus,
    driftBonus,
    totalReward: baseReward + diffBonus + lapBonus + driftBonus,
  };
}
