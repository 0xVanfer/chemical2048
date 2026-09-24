/**
 * Leaderboard page.
 *
 * The fifth surface. It holds two views — the boards, and this machine's own results — because those
 * are the two questions a player arrives with: where do I stand, and what have I done. Both are shown
 * from the same screen so that a result that has not been uploaded yet is visible next to the board it
 * would appear on, which is the only way the player can tell the difference between "not uploaded"
 * and "not good enough to be on the board".
 *
 * The page is written to work with no service at all: a deployment without a database, or a browser
 * that cannot reach it, still gets the local results and a sentence saying what is missing. The game
 * is offline first, and this page is the one place where that has to be visible rather than assumed.
 *
 * Nothing here decides what a result is worth. The board's rules are read from the shared core (which
 * board exists, what the endless threshold is, how a ratio is written), and what comes back from the
 * service is drawn as it arrives.
 */

import { boardOf, listBoardsOfKind } from '../../core/leaderboard/index.js?v=397e164ad6';
import { el } from '../dom.js?v=a514e99e58';
import { localResultOf } from '../leaderboard-client.js?v=c53eb69a41';
import { readEndlessRecords, readLevelRecords } from '../storage.js?v=40a6865ed7';
import { boardNotes, boardTable, minePanel, ownStrip } from './leaderboard-panels.js?v=3f02be585a';

/** Query value of the whole-time window. */
const ALL_WINDOW = 'all';

/**
 * Create the leaderboard page.
 *
 * @param {object} input Page input.
 * @param {object} input.api Application controller.
 * @param {HTMLElement} input.element Mount point.
 * @param {object} input.shell Application shell.
 * @param {object} input.client Leaderboard client.
 * @param {() => (string|null)} [input.origin] Route name this page was entered from.
 * @param {(route: object) => void} input.navigate Router navigation.
 * @returns {{ render: () => void, clear: () => void }} Page.
 */
export function createLeaderboardPage(input) {
  const element = input.element;
  const shell = input.shell;
  const client = input.client;
  const levelBoards = listBoardsOfKind('level');
  const endlessBoards = listBoardsOfKind('endless');

  const state = {
    view: 'board',
    board: 'level',
    key: levelBoards[0]?.key ?? '',
    window: ALL_WINDOW,
    page: 1,
    loading: false,
    requested: false,
    data: null,
    error: '',
    mine: null,
    mineRequested: false,
    mineError: '',
    name: '',
    notice: '',
  };

  /**
   * Boards offered for one kind.
   *
   * @param {string} kind Board kind.
   * @returns {Array<object>} Board entries.
   */
  function boardsFor(kind) {
    if (kind === 'level') return levelBoards;
    if (kind === 'endless') return endlessBoards;
    return [];
  }

  /**
   * The whitelist entry of the board currently shown.
   *
   * @returns {object|null} Board entry.
   */
  function currentBoard() {
    return state.board === 'overall' ? null : boardOf(state.board, state.key);
  }

  /**
   * Read one page of the current board.
   *
   * @returns {Promise<void>} Resolves when drawn.
   */
  async function loadBoard() {
    state.loading = true;
    render();
    const response = await client.fetchBoard({
      board: state.board,
      key: state.board === 'overall' ? '' : state.key,
      window: state.window,
      page: state.page,
    });
    state.loading = false;
    if (response.ok) {
      state.data = response.data;
      state.error = '';
    } else {
      state.data = null;
      state.error = response.error ?? '榜单读取失败';
    }
    render();
  }

  /**
   * Read this machine's own uploaded results.
   *
   * @returns {Promise<void>} Resolves when drawn.
   */
  async function loadMine() {
    state.loading = true;
    render();
    const response = await client.fetchMine();
    state.loading = false;
    if (response.ok) {
      state.mine = response.data;
      state.mineError = '';
    } else {
      state.mine = null;
      state.mineError = response.error ?? '我的成绩读取失败';
    }
    render();
  }

  /**
   * Start a load when the current view has not asked for its data yet.
   *
   * The flag is what keeps a failing request from turning into a loop: the page redraws on every
   * answer, and a redraw that asked again would ask forever.
   *
   * @returns {void}
   */
  function maybeLoad() {
    if (state.view === 'board' && !state.requested) {
      state.requested = true;
      void loadBoard();
      return;
    }
    if (state.view === 'mine' && !state.mineRequested) {
      state.mineRequested = true;
      void loadMine();
    }
  }

  /**
   * Build a row of switch buttons.
   *
   * @param {Array<{key: string, label: string}>} options Options.
   * @param {string} active Active key.
   * @param {(key: string) => void} onPick Handler.
   * @param {string} group Group name, used as the data attribute in tests.
   * @returns {HTMLElement} Row.
   */
  function switchRow(options, active, onPick, group) {
    return el('div.lb-switch', {
      children: options.map((option) => el('button.lb-chip', {
        class: option.key === active ? 'active' : null,
        text: option.label,
        attrs: {
          type: 'button',
          'data-lb': group,
          'data-key': option.key,
          'aria-pressed': option.key === active ? 'true' : 'false',
        },
        on: option.key === active ? {} : { click: () => onPick(option.key) },
      })),
    });
  }

  /**
   * Build the board picker: which level or preset the board is about.
   *
   * @returns {HTMLElement} Picker row.
   */
  function boardPicker() {
    const boards = boardsFor(state.board);
    return el('div.lb-picker', {
      children: [
        el('span.label', { text: state.board === 'level' ? '关卡' : '预设' }),
        el('select', {
          attrs: { 'data-lb': 'board-key' },
          children: boards.map((board) => el('option', {
            text: `${board.name} · v${board.version}`,
            attrs: { value: board.key, ...(board.key === state.key ? { selected: 'selected' } : {}) },
          })),
          on: {
            change: (event) => {
              state.key = event.target.value;
              state.page = 1;
              state.data = null;
              state.requested = true;
              void loadBoard();
            },
          },
        }),
      ],
    });
  }

  /**
   * Build the window switch.
   *
   * @returns {HTMLElement} Switch row.
   */
  function windowSwitch() {
    const month = new Date().toISOString().slice(0, 7);
    return switchRow(
      [{ key: ALL_WINDOW, label: '全部时间' }, { key: month, label: '本月' }],
      state.window,
      (key) => {
        state.window = key;
        state.page = 1;
        state.data = null;
        state.requested = true;
        void loadBoard();
      },
      'window',
    );
  }

  /**
   * Build the pager of the current board.
   *
   * @returns {HTMLElement} Pager.
   */
  function pager() {
    const page = Number(state.data?.page ?? 1);
    const pageCount = Number(state.data?.pageCount ?? 1);
    return el('div.lb-pager', {
      children: [
        el('button', {
          text: '上一页',
          attrs: { type: 'button', 'data-lb': 'prev', disabled: page <= 1 ? 'disabled' : null },
          on: page <= 1 ? {} : {
            click: () => {
              state.page = page - 1;
              state.requested = true;
              void loadBoard();
            },
          },
        }),
        el('span.lb-pager-text', { text: `第 ${page} / ${pageCount} 页` }),
        el('button', {
          text: '下一页',
          attrs: { type: 'button', 'data-lb': 'next', disabled: page >= pageCount ? 'disabled' : null },
          on: page >= pageCount ? {} : {
            click: () => {
              state.page = page + 1;
              state.requested = true;
              void loadBoard();
            },
          },
        }),
      ],
    });
  }

  /**
   * Build the boards view.
   *
   * @returns {HTMLElement} Panel.
   */
  function boardSection() {
    const board = state.board;
    const local = board === 'overall' ? null : localResultOf(currentBoard());
    const children = [
      switchRow(
        [{ key: 'level', label: '关卡榜' }, { key: 'endless', label: '无尽榜' }, { key: 'overall', label: '总榜' }],
        board,
        (key) => {
          state.board = key;
          state.key = boardsFor(key)[0]?.key ?? '';
          state.page = 1;
          state.data = null;
          state.requested = true;
          void loadBoard();
        },
        'board',
      ),
    ];
    if (board !== 'overall') children.push(boardPicker(), windowSwitch());
    else children.push(windowSwitch());
    if (state.loading) children.push(el('div.lb-loading', { text: '正在读取榜单……' }));
    if (state.error) {
      children.push(el('div.lb-error', {
        children: [
          el('strong', { text: '读不到榜单' }),
          el('span', { text: state.error }),
          el('span.lb-error-note', {
            text: '游戏本身不受影响；本机成绩仍然在「我的成绩」里。',
          }),
        ],
      }));
    }
    if (state.data) {
      children.push(boardTable({ board, data: state.data }));
      children.push(ownStrip({ board, data: state.data, local }));
      children.push(pager());
    }
    children.push(boardNotes({ board, spec: currentBoard() }));
    return el('section.lb-panel', { children });
  }

  /**
   * Build the name field of the identity.
   *
   * @returns {HTMLElement} Name row.
   */
  function nameRow() {
    const identity = client.uploadState().identity;
    if (!state.name) state.name = identity.name;
    const field = el('input', {
      attrs: { type: 'text', 'data-lb': 'name', maxlength: '12' },
    });
    field.value = state.name;
    return el('div.lb-namerow', {
      children: [
        el('span.label', { text: '榜单上的名字' }),
        field,
        el('button', {
          text: '保存名字',
          attrs: { type: 'button', 'data-lb': 'save-name' },
          on: {
            click: async () => {
              const response = await client.setDisplayName(field.value);
              state.notice = response.ok
                ? (response.error ? `名字已存在本机；上传时会再试（${response.error}）` : '名字已更新。')
                : response.error;
              state.name = client.uploadState().identity.name;
              render();
            },
          },
        }),
      ],
    });
  }

  /**
   * Describe and drive the upload.
   *
   * @returns {HTMLElement} Upload row.
   */
  function uploadRow() {
    const upload = client.uploadState();
    const pending = upload.pending;
    const status = upload.hasResults
      ? (pending ? `还有成绩没传上去（${pending.reason || '上次失败'}）` : '本机成绩都已上传。')
      : '本机还没有可以上传的成绩。';
    return el('div.lb-uploadrow', {
      children: [
        el('span.label', { text: '上传' }),
        el('span.lb-upload-state', { text: status }),
        el('button', {
          text: '立即上传',
          attrs: { type: 'button', 'data-lb': 'upload' },
          on: {
            click: async () => {
              const response = await client.uploadProgress();
              const summary = response.data?.summary;
              state.notice = response.ok
                ? (summary
                  ? `已上传：接受 ${summary.accepted} 条，忽略 ${summary.ignored} 条，拒绝 ${summary.rejected} 条。`
                  : '没有需要上传的成绩。')
                : `上传失败：${response.error}`;
              state.mineRequested = false;
              state.requested = false;
              if (state.view === 'mine') {
                state.mineRequested = true;
                void loadMine();
              } else {
                render();
              }
            },
          },
        }),
      ],
    });
  }

  /**
   * Build the own-results view.
   *
   * @returns {HTMLElement} Panel.
   */
  function mineSection() {
    const children = [nameRow(), uploadRow()];
    if (state.notice) children.push(el('p.hint.lb-notice', { text: state.notice }));
    if (state.mineError) children.push(el('div.lb-error', { children: [el('span', { text: state.mineError })] }));
    if (state.loading && !state.mine) children.push(el('div.lb-loading', { text: '正在读取本机成绩……' }));
    children.push(...minePanel({
      levels: readLevelRecords(),
      endless: readEndlessRecords(),
      levelBoards,
      endlessBoards,
      mine: state.mine,
    }));
    children.push(el('p.hint', {
      text: '本机记录是权威：上传只是把它复制一份到榜单，上传失败或退出都不会影响这一台机器上的成绩。',
    }));
    return el('section.lb-panel', { children });
  }

  /**
   * Render the page.
   *
   * @returns {void}
   */
  function render() {
    shell.render({
      view: element,
      title: '排行榜',
      subtitle: state.view === 'board' ? '浪费越少越靠前' : '本机成绩与上传状态',
      back: input.origin?.() === 'play'
        ? { label: '对局', onClick: () => input.navigate({ name: 'play', section: null }) }
        : { label: '主页', onClick: () => input.navigate({ name: 'home', section: null }) },
      actions: [{
        label: '刷新',
        icon: 'refresh',
        attrs: { 'data-lb': 'refresh' },
        onClick: () => {
          state.requested = true;
          state.mineRequested = true;
          state.data = null;
          state.mine = null;
          if (state.view === 'board') void loadBoard();
          else void loadMine();
        },
      }],
    });
    element.replaceChildren(
      switchRow(
        [{ key: 'board', label: '排行榜' }, { key: 'mine', label: '我的成绩' }],
        state.view,
        (key) => {
          state.view = key;
          state.notice = '';
          render();
        },
        'view',
      ),
      state.view === 'board' ? boardSection() : mineSection(),
    );
    maybeLoad();
  }

  return {
    render,
    clear() {
      element.replaceChildren();
      state.data = null;
      state.error = '';
      state.requested = false;
      state.mine = null;
      state.mineError = '';
      state.mineRequested = false;
      state.loading = false;
    },
  };
}
