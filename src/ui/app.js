/**
 * Application controller.
 *
 * Owns the current configuration, the assembled library, the running game and the two pages. Every
 * editable action goes through `commit`, which clones the configuration, applies a mutation,
 * rebuilds the assets, validates the result, re-encodes the hash and finally refreshes the board.
 * Configuration editing never restarts the round: tiles are remapped by their element-count formula
 * so a player can tune the configuration while playing.
 *
 * The controller also owns the route: the game page and the settings page are mutually exclusive
 * views of the same document, so no configuration surface can ever be drawn over the board.
 */

import { analyzeConfiguration } from '../core/analysis.js?v=a1a1395c09';
import { materializeSubstance } from '../core/library.js?v=d102da1212';
import {
  assetsOf,
  createConfig,
  decodeConfig,
  encodeConfig,
  mergeConfig,
  presetByConfigId,
  presetByKey,
  presetConfig,
  summarizeConfig,
  validateConfigAssets,
} from '../core/config/index.js?v=f46e7e8335';
import { exportSubstanceStates } from '../core/config/assets.js?v=dee1306e61';
import { CONFIG_FORMAT_VERSION } from '../core/config/codec.js?v=b33392ea8b';
import { encodeConfigId } from '../core/config/hash.js?v=29fc5dadfc';
import { statusTicks } from '../core/status.js?v=2c87e4a3bc';
import { createSpawner } from '../game/bag.js?v=3aca0b56c0';
import {
  boardText as renderBoardText,
  createGame,
  debugSpawn as placeSubstance,
  move as applyMove,
  relinkTiles,
  restoreState,
  snapshotState,
  undo as undoMove,
} from '../game/engine.js?v=c5239c6092';
import { clearReport } from './clear-report.js?v=8d95af6d34';
import { createClearBoard } from './clear-board.js?v=f9113c8757';
import { choiceDialog, closeDialogs, confirmDialog } from './dialog.js?v=f46bcb6a7b';
import { showHint } from './hints.js?v=d246e6401f';
import { boardOf } from '../core/leaderboard/index.js?v=397e164ad6';
import { copyText, el } from './dom.js?v=a514e99e58';
import { clearNotifications, notify, notifyError } from './notifications.js?v=c5407b3730';
import { buildExportPayload } from './panels/import-export.js?v=36c3d688a0';
import { createHomePage } from './pages/home.js?v=74a1e82d1e';
import { createLevelsPage } from './pages/levels.js?v=a1f3e9ad2b';
import { createPlayPage } from './pages/play.js?v=8ed07b158a';
import { createLeaderboardPage } from './pages/leaderboard.js?v=e77c5333d1';
import { createSettingsPage } from './pages/settings.js?v=1f5e6ef612';
import { createLeaderboardClient } from './leaderboard-client.js?v=c53eb69a41';
import { createRouter } from './router.js?v=e542f016cf';
import { createShell } from './shell.js?v=83b05d58c9';
import {
  clearSnapshot,
  loadConfig,
  loadSnapshot,
  saveConfig,
  saveSnapshot,
  writeEndlessRecord,
  writeLevelRecord,
} from './storage.js?v=40a6865ed7';

/** Mutable application state. */
const app = {
  config: null,
  assets: null,
  game: null,
  configId: '',
  presetKey: 'custom',
  // The surface the current one was entered from, which is what "back" means on a page that can be
  // reached both from the menu and from the board.
  hereFrom: null,
  shell: null,
  routeName: null,
  pages: {
    home: null,
    levels: null,
    play: null,
    leaderboard: null,
    settings: null,
  },
  router: null,
  client: null,
  // Whether this endless round has already had its window recorded. Endless has no end, so a round
  // gets one admission window and the rest of the round cannot improve it.
  endlessRecorded: false,
};

/** Whether the interaction hint has already been offered in this visit. */
let hintOffered = false;

/**
 * Create a seed that varies per round but stays printable.
 *
 * @returns {string} Seed text.
 */
function makeSeed() {
  return `cho-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}

/**
 * Read every atom the round has put into play.
 *
 * The denominator of the waste ratio, and the same one the level lab measures with: the supply still
 * in stock plus everything that was placed. A finite level adds the two because it starts from a
 * stock; an endless round has no stock, so there it is simply what the round has placed.
 *
 * @param {object} world World state of the round.
 * @returns {number} Atom count.
 */
function totalAtomsOf(world) {
  const sum = (list) => (list ?? []).reduce((total, amount) => total + amount, 0);
  return sum(world?.stock) + sum(world?.placed);
}

/**
 * Persist the configuration and the current board when the configuration asks for it.
 *
 * @returns {void}
 */
function persist() {
  const mode = app.config.system?.saveMode ?? 'local';
  if (mode === 'none') return;
  saveConfig(app.config, app.configId);
  if (mode === 'local' && app.game) {
    saveSnapshot({ configId: app.configId, state: snapshotState(app.game) });
  }
}

/**
 * Refresh the play page.
 *
 * The settings page renders itself; it only needs to be refreshed when the configuration that it
 * is editing changes, which the panels do on their own.
 *
 * @returns {void}
 */
function render() {
  app.pages.play?.render();
}

/**
 * Start a fresh round with the current configuration.
 *
 * @param {string} [seed] Seed for the generator.
 * @returns {void}
 */
function newGame(seed = makeSeed()) {
  app.game = createGame({ config: app.config, assets: app.assets, seed });
  // A fresh round has not reached anything yet, whatever the previous one did.
  app.endlessRecorded = false;
  // Only this configuration's round is replaced: the rounds of the other modes and levels are what
  // the player comes back to.
  clearSnapshot(app.configId);
  persist();
  render();
}

/**
 * Remap the running board onto a freshly assembled library.
 *
 * Configuration edits can change the library and the statuses. Rather than throwing the round away,
 * every tile is looked up again by its element-count formula, which keeps the board intact while
 * dropping substances the new configuration no longer defines.
 *
 * A freshly assembled library only holds the enumerated range, so a ladder member deeper than that
 * range would look undefined and its tile would be dropped on every edit. It is therefore brought
 * back into being first: the ladder is what the round is about, and editing a setting must not cost
 * the player the tile they spent the round building. Anything else that is no longer defined really
 * is gone.
 *
 * @returns {void}
 */
function retargetGame() {
  const library = app.assets.library;
  const game = app.game;
  const dropped = relinkTiles(game, (counts) => materializeSubstance(library, counts));
  game.library = library;
  game.elements = app.assets.elements;
  game.spawner = createSpawner({ config: app.config, library, rng: game.rng });
  game.pool = game.spawner.pool;
  game.analysis = analyzeConfiguration(app.config, library);
  if (dropped > 0) {
    notify('warn', '棋盘方块被移除', `${dropped} 个方块不再属于新的物质库`);
  }
}

/**
 * Apply a configuration mutation, then rebuild, validate and re-encode it.
 *
 * @param {(config: object) => void} mutate Mutation applied to a clone of the configuration.
 * @param {object} [options] Commit options.
 * @param {boolean} [options.quiet] Skip the success notification.
 * @param {boolean} [options.restart] Restart the round instead of remapping the board.
 * @returns {boolean} True when the change was applied.
 */
function commit(mutate, options = {}) {
  const next = structuredClone(app.config);
  try {
    mutate(next);
  } catch (error) {
    notifyError('修改配置失败', error);
    return false;
  }
  let nextAssets;
  let validation;
  try {
    nextAssets = assetsOf(next);
    validation = validateConfigAssets(next, nextAssets);
  } catch (error) {
    notifyError('配置无法装配', error);
    return false;
  }
  if (validation.errors.length > 0) {
    notifyError('配置不合法，修改未生效', validation.errors.join('；'));
    return false;
  }
  // The stored substance states are rewritten from the assembled library, so the configuration
  // always describes the statuses the game really plays (see the structure rule in status-policy).
  next.substances = exportSubstanceStates(nextAssets.library);
  const previousId = app.configId;
  app.config = next;
  app.assets = nextAssets;
  app.configId = encodeConfig(next).id;
  if (options.restart !== false) newGame();
  else retargetGame();
  persist();
  render();
  if (!options.quiet) {
    notify('success', '配置已更新', app.configId === previousId
      ? '哈希与修改前一致'
      : `新的配置 ID 共 ${app.configId.length} 字符`);
  }
  return true;
}

/**
 * Apply a complete configuration object.
 *
 * @param {object} nextConfig Configuration to apply.
 * @param {object} [options] Options forwarded to commit.
 * @returns {boolean} True when applied.
 */
function applyConfigObject(nextConfig, options = {}) {
  return commit((config) => {
    for (const key of Object.keys(config)) delete config[key];
    Object.assign(config, structuredClone(nextConfig));
  }, { restart: true, quiet: false, ...options });
}

/**
 * Load one of the built in presets.
 *
 * @param {string} key Preset key.
 * @returns {void}
 */
function loadPreset(key) {
  const info = presetByKey(key);
  // The preset name is set before the configuration is applied so that the header already shows
  // the preset that is being loaded when the page re-renders.
  app.presetKey = key;
  try {
    applyConfigObject(presetConfig(key));
    render();
    notify('info', `已载入预设「${info?.name ?? key}」`, `配置 ID 共 ${app.configId.length} 字符`);
  } catch (error) {
    notifyError('载入预设失败', error);
  }
}

/**
 * Decode a configuration ID without applying it.
 *
 * @param {string} text Configuration ID.
 * @returns {object} Decode result.
 */
function decodeConfigText(text) {
  return decodeConfig(text);
}

/**
 * Import a configuration ID and apply the chosen conflict strategy.
 *
 * @param {string} text Configuration ID.
 * @param {string} [strategy] Conflict strategy key.
 * @returns {Promise<boolean>|boolean} True when applied.
 */
function importConfigText(text, strategy = 'ask') {
  const decoded = decodeConfig(text);
  if (!decoded.ok) {
    notifyError('导入失败', decoded.error);
    return false;
  }
  /** Applies the decoded configuration with an explicit strategy. */
  const applyWith = (chosen) => {
    if (chosen === 'reject') {
      notify('info', '已拒绝导入', '保留当前配置');
      return false;
    }
    const result = mergeConfig(app.config, decoded.config, chosen);
    const ok = applyConfigObject(result.config);
    if (ok) {
      app.presetKey = 'custom';
      notify('success', '已导入配置', `${result.message}；共 ${app.configId.length} 字符`);
    }
    return ok;
  };

  if (strategy === 'ask') {
    return confirmDialog({
      title: '导入配置',
      message: `导入的配置包含 ${summarizeConfig(decoded.config).substanceTotal} 种物质。选择「合并」会用导入内容覆盖同名字段，`
        + '选择「覆盖」会整体替换当前配置。',
      confirmText: '合并到当前配置',
      cancelText: '整体覆盖',
    }).then((merge) => applyWith(merge ? 'merge' : 'overwrite'));
  }
  return applyWith(strategy);
}

/**
 * Export the current configuration with an optional extra data block.
 *
 * @param {object} [options] Export options.
 * @param {string} [options.archiveMode] Archive mode key.
 * @returns {{ id: string, digitsCount: number }} Export result.
 */
function exportConfigId(options = {}) {
  const archiveMode = options.archiveMode ?? app.config.system?.archiveMode ?? 'ugc';
  const payload = buildExportPayload(app.config, archiveMode);
  const result = encodeConfigId(app.config, { payload });
  return { id: result.id, digitsCount: result.digitsCount };
}

/**
 * Re-encode the current configuration to verify the hash is stable.
 *
 * @returns {string} Re-computed configuration ID.
 */
function recomputeHash() {
  return encodeConfig(structuredClone(app.config)).id;
}

/**
 * Apply a slide direction.
 *
 * A round never ends and nothing about a move is announced: the board itself is the only feedback,
 * so a slide only applies the move, saves the state and repaints.
 *
 * @param {'left'|'right'|'up'|'down'} direction Slide direction.
 * @returns {void}
 */
function slide(direction) {
  const result = applyMove(app.game, direction);
  if (!result.moved) return;
  persist();
  render();
  noteEndlessWindow(result);
  reportClear();
}

/**
 * Record the window of an endless round that reaches the board's admission depth.
 *
 * An endless round has no end, so no board can rank a whole one: the waste ratio of a round that keeps
 * going keeps falling, because the denominator grows with every atom that appears. The window is
 * therefore the part of the round up to the move that first builds a sugar at least as deep as the
 * board's threshold. It is recorded once per round, and playing on cannot improve it — the window it
 * would be measured over has already happened.
 *
 * @param {object} result Result of the move.
 * @returns {void}
 */
function noteEndlessWindow(result) {
  const board = boardOf('endless', app.presetKey);
  if (!board || app.endlessRecorded) return;
  const depth = (result.merges ?? []).reduce((best, merge) => {
    const familyX = app.assets.library.substances[merge.productIndex]?.familyX ?? 0;
    return Math.max(best, familyX);
  }, 0);
  if (depth < board.thresholdX) return;
  app.endlessRecorded = true;
  const world = app.game.world;
  const sum = (list) => (list ?? []).reduce((total, amount) => total + amount, 0);
  const outcome = writeEndlessRecord(app.presetKey, {
    familyX: depth,
    steps: app.game.step,
    wasted: sum(world.wasted),
    total: totalAtomsOf(world),
    configId: app.configId,
  });
  notify('success', '无尽榜达标', outcome.improved
    ? `做出了第 ${depth} 级糖，这一段的浪费已记在本机；离开对局时会传到榜单。`
    : `做出了第 ${depth} 级糖；本机已有一条更好的成绩，这条不覆盖它。`);
}

/**
 * Send the local results to the leaderboard.
 *
 * The game never waits for this and never fails because of it: an upload that cannot go through
 * leaves a marker behind, the marker is retried the next time the menu is drawn, and the local
 * records stay the authority either way. What the player needs to know about it is on the page that
 * shows the results, not in a notice that interrupts a round.
 *
 * @returns {Promise<void>} Resolves when the attempt is over.
 */
async function uploadResults() {
  if (!app.client) return;
  await app.client.uploadProgress();
}

/**
 * Undo the last move.
 *
 * @returns {void}
 */
function undo() {
  if (!undoMove(app.game)) return;
  persist();
  render();
}

/**
 * Start a brand new round.
 *
 * @returns {void}
 */
function newRound() {
  newGame();
}

/**
 * Place a substance on the board for debugging.
 *
 * @param {string} formula Substance formula.
 * @returns {{ tile: object|null, reason: string }} Placement result, including why nothing was placed.
 */
function debugSpawn(formula) {
  const result = placeSubstance(app.game, formula);
  if (result.tile) {
    // A placed tile is a board change like any other, so the round it belongs to is stored with it.
    persist();
    render();
  }
  return result;
}

/**
 * Render the current board as text.
 *
 * @returns {string} Board text.
 */
function boardText() {
  return renderBoardText(app.game);
}

/** Application API handed to the pages and the panels. */
const api = {
  get config() {
    return app.config;
  },
  get assets() {
    return app.assets;
  },
  get game() {
    return app.game;
  },
  get configId() {
    return app.configId;
  },
  get presetKey() {
    return app.presetKey;
  },
  get presetName() {
    return presetByKey(app.presetKey)?.name ?? '自定义配置';
  },
  commit,
  newGame,
  loadPreset,
  decodeConfigText,
  importConfigText,
  exportConfigId,
  recomputeHash,
  slide,
  undo,
  newRound,
  debugSpawn,
  boardText,
  render,
  applyConfigObject,
  /** Copy the full configuration ID to the clipboard. */
  async copyHash() {
    const ok = await copyText(app.configId);
    if (ok) notify('success', '已复制配置 ID', `${app.configId.length} 字符`);
    else notifyError('复制失败', '浏览器拒绝了剪贴板操作');
  },
};

/**
 * Show one of the four surfaces and hide the others.
 *
 * Only the surface being shown keeps its markup: the others are emptied, so a stale page can never
 * be brought back by a route change, and a section that was being edited cannot reappear with the
 * values it had before the configuration changed underneath it. The playing surface is the exception
 * — it owns the board, which is rebuilt by a round rather than by a route.
 *
 * The bar is emptied for a round, because the playing surface draws its own information area and
 * nothing that navigates may sit over the board.
 *
 * @param {{ name: string, section: string|null }} route Route to display.
 * @returns {void}
 */
function showRoute(route) {
  // Recorded before the surface renders, so a page that draws its own way back can name where the
  // player came from.
  app.hereFrom = app.routeName ?? null;
  app.routeName = route.name;
  const views = {
    home: document.getElementById('view-home'),
    levels: document.getElementById('view-levels'),
    leaderboard: document.getElementById('view-leaderboard'),
    settings: document.getElementById('settings-root'),
    play: document.getElementById('view-play'),
  };
  const pages = {
    home: app.pages.home,
    levels: app.pages.levels,
    leaderboard: app.pages.leaderboard,
    settings: app.pages.settings,
  };
  closeDialogs();

  // Leaving a round is one of the three moments results are sent: an endless round has no end, so
  // the moment the player walks away from it is the moment its recorded window can be uploaded.
  // `hereFrom` is the surface being left; `routeName` has already been moved to the new one above.
  if (app.hereFrom === 'play' && route.name !== 'play') void uploadResults();

  if (route.name === 'play') {
    for (const page of Object.values(pages)) page.clear();
    views.home.hidden = true;
    views.levels.hidden = true;
    views.leaderboard.hidden = true;
    views.settings.hidden = true;
    views.play.hidden = false;
    app.shell.clear();
    app.pages.play.activate();
    // What no part of the board can say about itself is that a double click opens a lesson, so the
    // first round of a visit offers to explain it. It is offered once per visit, and the notice lets
    // the player switch it off for good.
    if (!hintOffered) {
      hintOffered = true;
      showHint();
    }
    return;
  }

  // Leaving a round stops its pending gesture, so the first tap on a menu is never read as the
  // second half of a double tap that belonged to the board.
  app.pages.play.deactivate();
  views.play.hidden = true;

  const active = route.name;
  for (const [name, node] of Object.entries(views)) {
    if (name !== 'play') node.hidden = name !== active;
  }
  for (const [name, page] of Object.entries(pages)) {
    if (name !== active) page.clear();
  }
  if (active === 'home') {
    app.pages.home.render();
    // The menu is where a failed upload is retried: it is the surface a player passes through between
    // rounds, and retrying there costs nothing when there is nothing to retry.
    void app.client?.retryPending();
  } else if (active === 'levels') app.pages.levels.render();
  else if (active === 'leaderboard') app.pages.leaderboard.render();
  else app.pages.settings.render(route);
}

/**
 * Continue a stored round in the running game.
 *
 * A stored round is tied to the configuration it was played with, which is why it is stored under
 * that configuration's ID: continuing one therefore only ever happens once the configuration it
 * belongs to is the one loaded. A tile that stores the index of its substance is realigned on the way
 * in, which is what keeps a ladder member that is not enumerated.
 *
 * @param {object|null} snapshot Stored round.
 * @returns {boolean} True when a round was continued.
 */
function restoreRound(snapshot) {
  if (!Array.isArray(snapshot?.state?.cells)) return false;
  try {
    restoreState(app.game, snapshot.state);
    app.game.library = app.assets.library;
    relinkTiles(app.game, (counts) => materializeSubstance(app.assets.library, counts));
    // The round is written back straight away: the configuration may have just been loaded, and the
    // fresh round that came with it must not be what a reload continues.
    persist();
    render();
    return true;
  } catch (error) {
    notifyError('本地对局无法继续', error);
    clearSnapshot(app.configId);
    return false;
  }
}

/**
 * Continue the round stored for the configuration that is loaded.
 *
 * @returns {boolean} True when a stored round was continued.
 */
function restoreStoredRound() {
  return restoreRound(loadSnapshot(app.configId));
}

/**
 * Enter a mode or a level.
 *
 * Loading the configuration of a preset starts a round for it. When that configuration is already the
 * one being played, the round in progress is kept and its stored snapshot is continued instead, so
 * pressing the card of the current level resumes rather than restarts.
 *
 * @param {string} presetKey Preset key of the level.
 * @returns {void}
 */
function startLevel(presetKey) {
  // The current configuration can be a custom one, which has no preset to look up: entering it again
  // only means showing the round that belongs to it.
  const info = presetByKey(presetKey);
  const wanted = info ? encodeConfig(presetConfig(presetKey)).id : app.configId;
  // Loading a configuration starts a fresh round for it, so the round stored for the level being
  // entered is read before that happens: looking at another mode must not cost the player the level
  // they were in the middle of.
  const stored = loadSnapshot(wanted);
  if (wanted !== app.configId) {
    loadPreset(presetKey);
  } else if (info) {
    // This is the round of that level, so the level has to be named as such even though nothing about
    // the configuration changes: the key is what a cleared level is recorded under, and a level that
    // went unnamed would leave the player without a record and without a way onwards.
    app.presetKey = presetKey;
  }
  if (stored) restoreRound(stored);
  app.router.go({ name: 'play', section: null });
  // Entering a level is its own feedback: the board and the header already say which level is
  // running, so the notifications that loading the configuration produced are dropped before the
  // board is seen. A round never raises a message of its own.
  clearNotifications();
}

/**
 * Report a cleared finite level.
 *
 * The record is the fewest steps the level has been cleared in, kept on this machine. A dialog is
 * the one place a round states a result, because a finite level has one and the player has to decide
 * what to do next: staying on the board, playing the level again, or moving on to the next one. That
 * last choice is only offered when the catalogue still has a level after this one, so the dialog
 * never promises a step that does not exist.
 *
 * @returns {void}
 */
function reportClear() {
  const world = app.game.world;
  if (!world?.clearedStep || world.clearedStep !== app.game.step) return;
  const remaining = world.stock.reduce((sum, amount) => sum + amount, 0);
  const wasted = world.wasted.reduce((sum, amount) => sum + amount, 0);
  // The record keeps the whole result of the round, not just the step count: a board compares the
  // waste and the steps as a pair, and it has to know which version of the level it was played on.
  const record = presetByKey(app.presetKey)
    ? writeLevelRecord(app.presetKey, {
      steps: app.game.step,
      wasted,
      total: totalAtomsOf(world),
      configId: app.configId,
    })
    : null;
  const report = clearReport({
    presetKey: app.presetKey,
    steps: app.game.step,
    clearedKey: world.clearedKey || world.targetKey,
    targetKey: world.targetKey,
    remaining,
    wasted,
    best: record?.record?.steps ?? app.game.step,
  });
  // The board of this level is part of the result: a cleared level invites a comparison, and the
  // report is where the round says what it cost. It is read after the upload below, so that this
  // machine's own row is on it by the time it is drawn.
  const board = createClearBoard({ client: app.client, presetKey: app.presetKey });
  choiceDialog({
    title: report.title,
    width: 520,
    body: [
      el('p.hint', { text: report.message }),
      report.note ? el('p.hint', { text: report.note }) : null,
      board.element,
    ].filter(Boolean),
    choices: report.choices,
  }).then((choice) => {
    if (choice === 'next' && report.nextLevelKey) startLevel(report.nextLevelKey);
    else if (choice === 'again') newGame();
  });
  // A cleared level is the first of the three moments results are sent, and the board is read once it
  // has been: a board read before the upload answers with the rows of everybody else.
  void uploadResults().then(() => board.load());
}

/**
 * Wire the router and the global error reporting.
 *
 * @returns {void}
 */
function wire() {
  app.router = createRouter({ onRoute: (route) => showRoute(route) });
  window.addEventListener('error', (event) => {
    notifyError('运行时错误', event.error ?? event.message ?? '未知错误');
  });
  window.addEventListener('unhandledrejection', (event) => {
    notifyError('未处理的异步错误', event.reason ?? '未知原因');
  });
}

/**
 * Report a failed start on the page itself.
 *
 * When the module graph is broken, the only thing left on screen is the empty board shell, which
 * reads as a broken page without any explanation. The boot notice is therefore kept — or put back —
 * and filled with the reason, so the failure is visible instead of silent.
 *
 * @param {HTMLElement|null} note Boot notice element.
 * @param {unknown} error Failure.
 * @returns {void}
 */
function reportBootFailure(note, error) {
  if (note) {
    note.classList.add('failed');
    note.textContent = `界面启动失败：${error instanceof Error ? error.message : String(error)}。`
      + '刷新页面重试；若一直失败请把这句话反馈回来。';
    if (!note.isConnected) document.getElementById('stage')?.append(note);
  }
  notifyError('界面启动失败', error);
}

/**
 * Boot the application.
 *
 * @returns {void}
 */
function boot() {
  const note = document.getElementById('boot-note');
  try {
    let restored = false;
    const stored = loadConfig();
    if (stored?.config?.version === CONFIG_FORMAT_VERSION) {
      app.config = stored.config;
      restored = true;
    }
    if (!app.config) {
      app.config = createConfig('standard');
      app.presetKey = 'standard';
    }
    app.assets = assetsOf(app.config);
    app.configId = encodeConfig(app.config).id;
    // A stored configuration comes back without a key of its own, but a round that is one of the
    // built in levels still has to know which one: the key is what a cleared level is recorded
    // under and what the next level is looked up from, so the ID is resolved back to it here.
    if (restored) app.presetKey = presetByConfigId(app.configId)?.key ?? 'custom';
    app.game = createGame({ config: app.config, assets: app.assets, seed: makeSeed() });

    app.shell = createShell({ element: document.getElementById('app-bar') });
    app.pages.play = createPlayPage({
      api,
      onOpenSettings: () => app.router.go({ name: 'settings', section: null }),
      onOpenHome: () => app.router.go({ name: 'home', section: null }),
      // Choosing a level is reached from the board itself: a player who wants another level does not
      // have to pass through the menu to get there.
      onOpenLevels: () => app.router.go({ name: 'levels', section: null }),
    });
    app.client = createLeaderboardClient();
    app.pages.leaderboard = createLeaderboardPage({
      api,
      element: document.getElementById('view-leaderboard'),
      shell: app.shell,
      client: app.client,
      navigate: (route) => app.router.go(route),
      // The boards are reached from the menu and from the board, so the way back is decided by where
      // the player came from, the same way the level catalogue decides it.
      origin: () => app.hereFrom,
    });
    app.pages.settings = createSettingsPage({
      api,
      element: document.getElementById('settings-root'),
      shell: app.shell,
      navigate: (route) => app.router.go(route),
    });
    app.pages.levels = createLevelsPage({
      api,
      element: document.getElementById('view-levels'),
      shell: app.shell,
      startLevel,
      navigate: (route) => app.router.go(route),
      // The level list is reached from the menu and from the board, so it has to know which of the
      // two it came from to offer the way back that actually goes there.
      origin: () => app.hereFrom,
    });
    app.pages.home = createHomePage({
      api,
      element: document.getElementById('view-home'),
      shell: app.shell,
      startLevel,
      navigate: (route) => app.router.go(route),
    });

    wire();

    // A configuration from an older format describes a different game (its stability model and its
    // registry are not the same), so it is dropped together with the round that was stored with it.
    const staleConfig = Boolean(stored?.config) && !restored;
    if (staleConfig) clearSnapshot();

    // The round that was stored for this configuration is continued, so the board is already the one
    // the player left when the menu appears.
    if (!staleConfig) restoreStoredRound();

    // The notice is dropped before the first paint so it never takes vertical space away from the
    // board; a failure later in this block puts it back.
    note?.remove();
    clearNotifications();
    if (staleConfig) {
      notify('info', '本地配置已重置', `旧格式（v${stored.config.version}）的配置不再兼容，已载入标准预设`);
    }
    app.router.start();
  } catch (error) {
    reportBootFailure(note, error);
  }
}

boot();
