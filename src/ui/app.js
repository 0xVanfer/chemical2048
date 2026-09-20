/**
 * Application controller.
 *
 * Owns the current configuration, the assembled library and reaction table, the running game and
 * the two pages. Every editable action goes through `commit`, which clones the configuration,
 * applies a mutation, rebuilds the assets, validates the result, re-encodes the hash and finally
 * refreshes the board. Configuration editing never restarts the round: tiles are remapped by
 * their element-count formula so a player can tune the configuration while playing.
 *
 * The controller also owns the route: the game page and the settings page are mutually exclusive
 * views of the same document, so no configuration surface can ever be drawn over the board.
 */

import { analyzeConfiguration } from '../core/analysis.js';
import {
  assetsOf,
  createConfig,
  decodeConfig,
  encodeConfig,
  mergeConfig,
  presetByKey,
  presetConfig,
  summarizeConfig,
  validateConfigAssets,
} from '../core/config/index.js';
import { encodeConfigId } from '../core/config/hash.js';
import { statusTicks } from '../core/status.js';
import { createSpawner } from '../game/bag.js';
import {
  boardText as renderBoardText,
  createGame,
  debugSpawn as placeSubstance,
  evaluateEnd,
  forfeit as forfeitGame,
  gameSummary,
  move as applyMove,
  restart as restartGame,
  restoreState,
  snapshotState,
  undo as undoMove,
} from '../game/engine.js';
import { closeDialogs, confirmDialog } from './dialog.js';
import { copyText } from './dom.js';
import { clearNotifications, notify, notifyError } from './notifications.js?v=20260920-2';
import { buildExportPayload } from './panels/import-export.js';
import { createPlayPage } from './pages/play.js';
import { createSettingsPage } from './pages/settings.js';
import { createRouter } from './router.js';
import { clearSnapshot, loadConfig, loadSnapshot, saveConfig, saveSnapshot } from './storage.js';

/** Mutable application state. */
const app = {
  config: null,
  assets: null,
  game: null,
  configId: '',
  presetKey: 'custom',
  pages: {},
  router: null,
};

/**
 * Create a seed that varies per round but stays printable.
 *
 * @returns {string} Seed text.
 */
function makeSeed() {
  return `cho-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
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
  clearSnapshot();
  persist();
  render();
}

/**
 * Remap the running board onto a freshly assembled library.
 *
 * Configuration edits can change the library, the statuses and the reaction table. Rather than
 * throwing the round away, every tile is looked up again by its element-count formula, which
 * keeps the board intact while dropping substances the new configuration no longer defines.
 *
 * @returns {void}
 */
function retargetGame() {
  const library = app.assets.library;
  const game = app.game;
  let dropped = 0;
  for (let index = 0; index < game.board.cells.length; index += 1) {
    const tile = game.board.cells[index];
    if (!tile) continue;
    const next = library.index.get(tile.key);
    if (next === undefined) {
      game.board.cells[index] = null;
      dropped += 1;
      continue;
    }
    const substance = library.substances[next];
    tile.substance = next;
    tile.status = substance.status;
    tile.familyX = substance.familyX;
    tile.atoms = substance.atoms;
    tile.color = substance.color;
    const ticks = statusTicks(substance.status);
    if (ticks === 0) {
      tile.ticksLeft = null;
    } else if (tile.ticksLeft !== null) {
      tile.ticksLeft = Math.min(tile.ticksLeft, ticks);
    }
    tile.marked = tile.ticksLeft !== null;
  }
  game.library = library;
  game.table = app.assets.table;
  game.elements = app.assets.elements;
  game.spawner = createSpawner({ config: app.config, library, rng: game.rng });
  game.pool = game.spawner.pool;
  game.analysis = analyzeConfiguration(app.config, library, app.assets.table);
  if (dropped > 0) {
    notify('warn', '棋盘方块被移除', `${dropped} 个方块不再属于新的物质库`);
  }
  if (game.status === 'playing') evaluateEnd(game);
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
      message: `导入的配置包含 ${summarizeConfig(decoded.config).substanceTotal} 种物质与 `
        + `${summarizeConfig(decoded.config).ruleEnabled} 条启用规则。选择「合并」会用导入内容覆盖同名字段，`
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
 * Apply a slide direction and report the outcome.
 *
 * @param {'left'|'right'|'up'|'down'} direction Slide direction.
 * @returns {void}
 */
function slide(direction) {
  if (app.game.status !== 'playing') {
    notify('info', '本局已经结束', '可以撤销、重开，或者去设置里换一个配置');
    return;
  }
  const result = applyMove(app.game, direction);
  if (!result.moved) return;
  if (result.merges.length > 1) {
    const chain = result.merges.map((merge) => `${merge.a} + ${merge.b} → ${merge.product}`).join('；');
    notify('info', `链式反应 ${result.merges.length} 次`, chain.length > 160 ? `${chain.slice(0, 160)}…` : chain);
  }
  if (result.status !== 'playing') {
    const summary = gameSummary(app.game);
    if (result.status === 'won') notify('success', '达成目标', summary.reason);
    else notify('warn', '本局结束', summary.reason);
  }
  persist();
  render();
}

/**
 * Undo the last move.
 *
 * @returns {void}
 */
function undo() {
  const ok = undoMove(app.game);
  if (!ok) {
    notify('info', '没有可撤销的步骤', '撤销次数由配置里的「撤销次数上限」决定');
    return;
  }
  persist();
  render();
}

/**
 * Restart the round with a new seed.
 *
 * @returns {void}
 */
function restart() {
  restartGame(app.game, makeSeed());
  persist();
  render();
  notify('info', '已重开一局', '配置保持不变');
}

/**
 * Give up the current round.
 *
 * @returns {void}
 */
function forfeit() {
  forfeitGame(app.game);
  persist();
  render();
}

/**
 * Start a brand new round and tell the player which seed it uses.
 *
 * @returns {void}
 */
function newRound() {
  newGame();
  notify('info', '已开始新的一局', `种子 ${app.game.seed}`);
}

/**
 * Place a substance on the board for debugging.
 *
 * @param {string} formula Substance formula.
 * @returns {object|null} Placed tile.
 */
function debugSpawn(formula) {
  const tile = placeSubstance(app.game, formula);
  render();
  return tile;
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
  restart,
  forfeit,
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
 * Show one of the two pages and hide the other.
 *
 * @param {{ name: string, section: string|null }} route Route to display.
 * @returns {void}
 */
function showRoute(route) {
  const settingsRoot = document.getElementById('settings-root');
  const playView = document.getElementById('view-play');
  const showSettings = route.name === 'settings';
  closeDialogs();
  if (showSettings) {
    playView.hidden = true;
    settingsRoot.hidden = false;
    app.pages.settings.render(route);
    return;
  }
  app.pages.settings.clear();
  settingsRoot.hidden = true;
  playView.hidden = false;
  app.pages.play.activate();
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
    const stored = loadConfig();
    if (stored?.config) {
      try {
        app.config = stored.config;
        app.presetKey = 'custom';
      } catch (error) {
        notifyError('本地存档不可用，已载入默认配置', error);
      }
    }
    if (!app.config) {
      app.config = createConfig('standard');
      app.presetKey = 'standard';
    }
    app.assets = assetsOf(app.config);
    app.configId = encodeConfig(app.config).id;
    app.game = createGame({ config: app.config, assets: app.assets, seed: makeSeed() });

    app.pages.play = createPlayPage({
      api,
      onOpenSettings: () => app.router.go({ name: 'settings', section: null }),
    });
    app.pages.settings = createSettingsPage({
      api,
      element: document.getElementById('settings-root'),
      navigate: (route) => app.router.go(route),
    });

    wire();

    const snapshot = loadSnapshot();
    if (snapshot?.configId === app.configId && Array.isArray(snapshot.state?.cells)) {
      try {
        restoreState(app.game, snapshot.state);
        notify('info', '已继续上一局', `从第 ${app.game.step} 步继续`);
      } catch (error) {
        notifyError('本地对局无法继续', error);
        clearSnapshot();
      }
    }

    // The notice is dropped before the first paint so it never takes vertical space away from the
    // board; a failure later in this block puts it back.
    note?.remove();
    clearNotifications();
    app.router.start();
    if (app.config.system?.debugPanel) app.router.go({ name: 'settings', section: 'debug' });
  } catch (error) {
    reportBootFailure(note, error);
  }
}

boot();
