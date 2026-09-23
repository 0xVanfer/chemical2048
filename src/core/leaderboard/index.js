/**
 * Leaderboard core API.
 *
 * The ranking rules, the board whitelist and the local identity are one module group because they
 * answer one question together — what a result is worth, on which board, under whose name. Both the
 * page and the service import this file rather than the individual modules, which is what keeps the
 * admission rule and the comparison rule from being re-implemented on the other side of the wire.
 *
 * Nothing here touches the DOM, the database or the network.
 */

export {
  BOARD_KINDS,
  REJECT_CODES,
  REPORT_RESULTS,
  WASTE_SCALE,
  buildResult,
  compareOverall,
  compareResults,
  depthOf,
  formatWasteRatio,
  inWindow,
  isBetterResult,
  normalizeRange,
  rankOfOverall,
  rankOfResult,
  rankOfRow,
  rankOverall,
  rankResults,
  rankRows,
  validateReport,
  wastePpm,
} from './rules.js';

export {
  ENDLESS_THRESHOLD_X,
  FIRST_BOARD_VERSION,
  boardByConfigId,
  boardOf,
  hasBoard,
  listBoards,
  listBoardsOfKind,
  thresholdOf,
  versionOf,
} from './boards.js';

export {
  NAME_LIMITS,
  TOKEN_BYTES,
  checkDisplayName,
  createToken,
  defaultDisplayName,
  isValidToken,
  normalizeName,
} from './token.js';
