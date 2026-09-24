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
} from './rules.js?v=7c43712631';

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
} from './boards.js?v=8ffb0b1ad1';

export {
  NAME_LIMITS,
  TOKEN_BYTES,
  checkDisplayName,
  createToken,
  defaultDisplayName,
  isValidToken,
  normalizeName,
} from './token.js?v=2e03c05e3f';

export { MAX_ITEMS_PER_UPLOAD } from './limits.js?v=a6997c099a';
