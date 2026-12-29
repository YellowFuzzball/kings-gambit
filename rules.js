// Game rules. Edit these numbers to tune the game; no rebuild needed.
const RULES = {
  positionsPerDay: 5,    // how many positions each day's puzzle has
  secondsPerMove: 30,    // time to lock in a move
  pointsPerWinPercent: 4, // points lost for each 1% of winning chances given up
  // Only the exact best move earns 100. Each 1% lost costs 4 points, so 25% or more = 0.
};
