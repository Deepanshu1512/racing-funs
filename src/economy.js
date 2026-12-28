// Position-based coin payouts, difficulty multipliers, and best-lap bonuses.
export const DEFAULT_SAVE = {
  coins: 120,
  unlockedCars: ['apex-gt', 'vortex-rs'],
  selectedCar: 'apex-gt',
  selectedTrack: 'sunlit-coast',
  bestLaps: {},
};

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
