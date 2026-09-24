/**
 * Configuration registry, preset and validation tests.
 *
 * The registry order *is* the hash format, so the first test pins the exact entry sequence: any
 * reordering or removal breaks every previously shared configuration ID and must therefore be a
 * deliberate change. The remaining tests cover the round trip of every preset, the extra data
 * block, user generated content and the validation rules.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  assetsOf,
  createBaseConfig,
  decodeConfig,
  describeConfig,
  encodeConfig,
  encodeConfigId,
  listPresets,
  measureConfig,
  mergeConfig,
  presetConfig,
  presetDefinition,
  PRESET_INFO,
  PRESET_KEYS,
  summarizeConfig,
  validateConfig,
  validateConfigAssets,
  verifyAllPresets,
} from '../../src/core/config/index.js';
import { boardSize } from '../../src/core/board-shape.js';
import { REGISTRY } from '../../src/core/config/registry/index.js';
import { CONFIG_FORMAT_VERSION } from '../../src/core/config/codec.js';
import { diffConfigs } from '../../src/core/config/index.js';
import { combineProduct, combineRun } from '../../src/core/combining.js';
import { createGame, legalMoves, makeTile, move } from '../../src/game/engine.js';
import { familyCounts, materializeSubstance } from '../../src/core/library.js';
import { describeLevelPolicy } from '../../src/core/reaction-policy.js';
import { UNSTABLE_STATUS_POLICIES } from '../../src/core/status-policy.js';

test('注册表顺序是哈希格式的一部分', () => {
  const keys = REGISTRY.map((entry) => entry.key);
  assert.equal(new Set(keys).size, keys.length, '配置项键必须唯一');
  assert.deepEqual(keys, [
    'version',
    'board.cellScale',
    'initial.tileCount',
    'library.elementCount',
    'library.elements',
    'library.limits',
    'library.minAtoms',
    'library.maxAtoms',
    'library.familyMaxX',
    'library.order',
    'statusPolicy.singleAtomStatus',
    'statusPolicy.targetFamilyStatus',
    'statusPolicy.knownStructureStatus',
    'statusPolicy.otherStatus',
    'library.build',
    'ugc.enabled',
    'ugc.allowSpecialSpawn',
    'ugc.substances',
    'ugc.substances.apply',
    'substance.states',
    'spawn.timing',
    'spawn.poolMode',
    'spawn.bagCycleLength',
    'spawn.ratioC',
    'spawn.ratioH',
    'spawn.ratioO',
    'spawn.variation',
    'spawn.allowUnstable',
    'spawn.allowNonMonatomic',
    'spawn.ch2Rate',
    'spawn.c2c3Rate',
    'spawn.customPool',
    'spawn.bagSequence',
    'countdown.decayPerStep',
    'countdown.newTileImmune',
    'countdown.marking',
    'system.undoLimit',
    'system.saveMode',
    'system.importConflict',
    'system.archiveMode',
    'display.animationSpeed',
    'display.colorMode',
    'display.highlightTarget',
    'display.targetGlow',
    'ugc.spawnRules',
    'world.mode',
    'world.stocks',
    'world.targetX',
  ]);
});

test('内置预设全部可编码、可解码、可往返', () => {
  const reports = verifyAllPresets();
  assert.equal(reports.length, listPresets().length);
  for (const report of reports) {
    assert.equal(report.stable, true, `${report.key} 的哈希必须可复现`);
    assert.equal(report.roundTrip, true, `${report.key} 解码后必须得到同一个哈希`);
    assert.ok(report.substances > 0);
  }
});

test('预设的哈希长度符合“超长哈希”的预期', () => {
  const lengths = listPresets().map((preset) => preset.id.length);
  // The hash carries one state record per substance, so its length follows the library: the largest
  // preset holds a few hundred substances, the smallest a handful. Both ends stay far longer than
  // any ordinary identifier used at the same time.
  assert.ok(Math.max(...lengths) > 500, '最大的预设哈希应当有数百字符量级');
  assert.ok(Math.min(...lengths) > 64, '即使最小的预设也应有可观的位数');
  for (const preset of listPresets()) {
    const digits = encodeConfig(presetConfig(preset.key)).digitsCount;
    assert.ok(digits > 0);
    assert.equal(measureConfig(presetConfig(preset.key)).total, digits);
  }
});

test('配置改动会改变哈希，未改动则保持稳定', () => {
  const config = presetConfig('atom');
  const base = encodeConfig(config).id;
  assert.equal(encodeConfig(presetConfig('atom')).id, base, '同样参数必须得到同样的哈希');

  // The board shape is not a configuration dimension any more, so the board related change that can
  // still move the hash is how the cells are drawn.
  const changed = structuredClone(config);
  changed.board.cellScale = 'small';
  assert.notEqual(encodeConfig(changed).id, base, '棋盘显示改动必须改变哈希');

  const statusChanged = structuredClone(config);
  statusChanged.substances.C.status = 0;
  assert.notEqual(encodeConfig(statusChanged).id, base, '物质状态改变必须改变哈希');

  const countdownChanged = structuredClone(config);
  countdownChanged.countdown.decayPerStep = 3;
  assert.notEqual(encodeConfig(countdownChanged).id, base, '倒计时配置改变必须改变哈希');
});

test('解码结果保留了全部配置维度', () => {
  const config = presetConfig('standard');
  const id = encodeConfig(config).id;
  const decoded = decodeConfig(id);
  assert.equal(decoded.ok, true);
  assert.equal(decoded.version, CONFIG_FORMAT_VERSION);
  assert.equal(decoded.checksumOk, true);
  assert.equal(decoded.roundTripOk, true);
  assert.deepEqual(diffConfigs(config, decoded.config), [], '解码结果应与原配置逐项一致');
  assert.equal(summarizeConfig(decoded.config).board, summarizeConfig(config).board);
});

test('配置 ID 可携带附加数据块', () => {
  const config = presetConfig('atom');
  const result = encodeConfigId(config, { payload: { ugc: config.ugc, note: '附加数据' } });
  assert.ok(result.id.length > encodeConfig(config).id.length);
  const decoded = decodeConfig(result.id);
  assert.equal(decoded.ok, true);
  assert.equal(decoded.payload.note, '附加数据');
  assert.deepEqual(decoded.config.board, config.board);
});

test('损坏与更高版本的配置被拒绝', () => {
  const config = presetConfig('atom');
  const id = encodeConfig(config).id;
  const broken = `${id.slice(0, -1)}${id.endsWith('a') ? 'b' : 'a'}`;
  const brokenResult = decodeConfig(broken);
  assert.equal(brokenResult.ok, false);
  assert.match(brokenResult.error, /校验码/);

  const future = id.replace(`CHO-${CONFIG_FORMAT_VERSION}-`, `CHO-${CONFIG_FORMAT_VERSION + 1}-`);
  const futureResult = decodeConfig(future);
  assert.equal(futureResult.ok, false);
  assert.match(futureResult.error, /更高版本/);
});

test('调试描述覆盖注册表全部条目', () => {
  const config = presetConfig('atom');
  const rows = describeConfig(config);
  assert.equal(rows.length, REGISTRY.length);
  for (const row of rows) {
    assert.ok(row.group);
    assert.ok(row.label);
    assert.ok(typeof row.value === 'string');
  }
});

test('UGC 物质参与哈希并可还原', () => {
  const config = presetConfig('atom');
  const enriched = structuredClone(config);
  enriched.ugc.substances = [{ formula: 'C2H5O' }];
  enriched.substances['C2H5O'] = {
    status: 1,
    canSpawn: false,
    canReact: true,
    canBeProduct: true,
  };
  const encoded = encodeConfig(enriched);
  const decoded = decodeConfig(encoded.id);
  assert.equal(decoded.ok, true);
  const library = assetsOf(decoded.config).library;
  assert.ok(library.index.has('C2H5O'), 'UGC 物质必须出现在物质库中');
  assert.equal(decoded.config.ugc.substances.length, 1);
  assert.equal(decoded.config.substances.C2H5O.canBeProduct, true);
  assert.equal(encodeConfig(decoded.config).id, encoded.id);
});

test('校验器报告目标态不可达与无合成路径', () => {
  const config = presetConfig('atom');
  // The target ladder itself is not bound by the element limits, so the only way to make the family
  // truly unreachable is to disable the substances it is built from.
  const impossible = structuredClone(config);
  impossible.substances.CH2O.status = 0;
  const validation = validateConfigAssets(impossible);
  assert.ok(validation.warnings.some((warning) => warning.includes('目标态不可达')));

  const noSpawn = structuredClone(config);
  noSpawn.spawn.ratio = { C: 0, H: 0, O: 0 };
  const noSpawnValidation = validateConfigAssets(noSpawn);
  assert.ok(noSpawnValidation.errors.length > 0, '没有可生成物质时必须报错');

  // A combination needs both reactants to be usable, so forbidding every substance from reacting
  // leaves the board with nothing it can do.
  const noCombination = structuredClone(config);
  for (const key of Object.keys(noCombination.substances)) {
    noCombination.substances[key] = { ...noCombination.substances[key], canReact: false };
  }
  const noCombinationValidation = validateConfigAssets(noCombination);
  assert.ok(noCombinationValidation.errors.some((error) => error.includes('棋盘无法推进')));
});

test('只有四格一段能合成的配置照样可玩', () => {
  // The reported failure this replaces: a configuration whose only opening move is a run of four
  // cells was rejected as unplayable, because the validator asked whether any *pair* of the library
  // combines. A move folds a run of two to four cells and judges it once, so the pair question is
  // not the question the board answers.
  const config = presetConfig('atom');
  for (const key of Object.keys(config.substances)) {
    config.substances[key] = { ...config.substances[key], canReact: false, canBeProduct: false };
  }
  // Only the raw material may react, and the only composition that may be produced is the goal.
  for (const key of ['C', 'H', 'O']) {
    config.substances[key] = { ...config.substances[key], canReact: true };
  }
  config.substances.CH2O = { ...config.substances.CH2O, canBeProduct: true };

  const validation = validateConfigAssets(config);
  assert.deepEqual(validation.errors, [], '这一关可以玩，不应当被拒绝');
  assert.equal(validation.analysis.reachability.pairs, 0, '物质库里没有任何一对物质可以合成');
  assert.equal(validation.analysis.reachability.advanceable, true, '开局那四个方块仍然能合成');
  assert.equal(validation.analysis.family.reachable, true, '目标糖必须可达');
  const witness = validation.analysis.family.witness;
  assert.ok(
    witness.some((step) => step.split('+').length === 4),
    `合成链里应当出现一段四格：${witness.join('；')}`,
  );

  // The engine has to agree, otherwise the analysis is describing a different game: a board holding
  // exactly those four cells must have a legal move.
  const assets = assetsOf(config);
  const game = createGame({ config, assets, seed: 'four-cell-run' });
  game.board.cells.fill(null);
  ['O', 'H', 'H', 'C'].forEach((key, col) => {
    game.board.cells[col] = makeTile(game, assets.library.index.get(key));
  });
  assert.equal(legalMoves(game).includes('left'), true, '四个方块必须能一次合成出目标糖');
  const result = move(game, 'left');
  assert.equal(result.moved, true);
  assert.equal(result.merges.length, 1);
  assert.equal(result.merges[0].cells, 4, '一次折叠必须吃掉全部四个方块');
  assert.equal(result.merges[0].product, 'CH2O');
});

test('基础配置本身合法且默认值符合文档', () => {
  const base = createBaseConfig();
  // The board is the same grid in every configuration, so the shape is asserted here as a constant
  // rather than as a default value a configuration could override.
  assert.deepEqual(boardSize(), { rows: 4, cols: 4 });
  assert.equal('rows' in base.board, false, '棋盘行数不再是配置项');
  assert.equal('cols' in base.board, false, '棋盘列数不再是配置项');
  assert.equal(base.board.cellScale, 'medium');
  assert.equal(base.spawn.ratio.H, 2);
  assert.equal(base.version, CONFIG_FORMAT_VERSION);
  assert.equal(base.library.familyMaxX, 6);
  assert.equal(base.countdown.newTileImmune, true);
  assert.equal(base.countdown.decayPerStep, 1);
  const validation = validateConfig(base);
  assert.deepEqual(validation.errors, []);
});

test('每个预设只有一条定义，参数与元信息不会走散', () => {
  // A preset used to be described by two tables keyed by the same strings, so a level could be added
  // to one of them and never appear in the menu. The list below is the only source of truth.
  assert.deepEqual(PRESET_INFO.map((info) => info.key), [...PRESET_KEYS]);
  for (const info of PRESET_INFO) {
    assert.ok(info.name, `${info.key} 必须有名称`);
    assert.ok(info.summary, `${info.key} 必须有说明`);
    assert.ok(presetDefinition(info.key)?.patch, `${info.key} 必须带参数定义`);
  }
  assert.equal(presetDefinition('不存在的预设'), null);
  assert.throws(() => presetConfig('不存在的预设'), /未知的默认配置/);
  assert.equal(new Set(PRESET_KEYS).size, PRESET_KEYS.length, '预设键必须唯一');
});

test('有限关卡之间只有配置不同，没有单独实现', () => {
  const levels = PRESET_KEYS
    .map((key) => ({ key, config: presetConfig(key) }))
    .filter(({ config }) => config.world?.mode === 'finite');
  assert.ok(levels.length >= 3, '至少要有三个有限关卡');
  for (const { key, config } of levels) {
    assert.ok(config.world.targetX >= 1, `${key} 必须给出目标糖`);
    assert.ok(Object.values(config.world.stocks).some((amount) => amount > 0), `${key} 必须给出原料`);
    assert.equal(config.system.undoLimit, 0, `${key} 不留撤销历史，否则浪费不成代价`);
  }
  // A level is four parameters: the goal, the supply multiple, the countdown tier and what it can
  // make. Twenty levels cannot all differ in one of them, so what is asserted here is that each of
  // the four is actually used to tell levels apart — a catalogue that varied a single knob would
  // otherwise pass.
  const tiers = new Set(levels.map(({ config }) => config.statusPolicy.otherStatus));
  assert.ok(tiers.size >= 2, '关卡之间必须用到不止一个不稳定档位');
  for (const tier of tiers) {
    assert.ok(
      UNSTABLE_STATUS_POLICIES.some((entry) => entry.key === tier),
      `无结构物质的状态 ${tier} 必须是不稳定档位`,
    );
  }
  const depths = new Set(levels.map(({ config }) => config.world.targetX));
  assert.ok(depths.size >= 3, '关卡之间必须用到不止两个目标糖');
  const supplies = new Set(levels.map(({ config }) => config.world.stocks.C / config.world.targetX));
  assert.ok(supplies.size >= 3, '关卡之间必须用到不止两档原料倍数');
  const policies = new Set(
    levels.map(({ config }) => describeLevelPolicy(assetsOf(config).library)),
  );
  assert.ok(policies.size >= 2, '关卡之间必须用到不止一种可合成性');
  // Every level is its own configuration, so no two of them share a hash.
  const ids = levels.map(({ config }) => encodeConfig(config).id);
  assert.equal(new Set(ids).size, ids.length, '每个有限关卡都必须是不同的配置');
});

test('导入冲突策略按文档处理', () => {
  const local = presetConfig('atom');
  const incoming = presetConfig('tutorial');
  assert.equal(mergeConfig(local, incoming, 'overwrite').config.board.cellScale, incoming.board.cellScale);
  assert.equal(mergeConfig(local, incoming, 'reject').config.board.cellScale, local.board.cellScale);
  assert.equal(mergeConfig(local, incoming, 'ask').pending, true);
  const merged = mergeConfig(local, incoming, 'merge').config;
  assert.equal(merged.board.cellScale, incoming.board.cellScale);
  assert.equal(merged.spawn.ratio.H, incoming.spawn.ratio.H);
});

test('每份内置预设的目标态阶梯都完整可合成', () => {
  for (const preset of listPresets()) {
    const config = presetConfig(preset.key);
    const assets = assetsOf(config);
    const library = assets.library;
    const family = library.substances
      .filter((substance) => substance.familyX > 0)
      .sort((left, right) => left.familyX - right.familyX);
    assert.ok(family.length >= 1, `${preset.key} 至少要定义一级目标态`);
    assert.equal(family[0].familyX, 1, `${preset.key} 的阶梯必须从 x=1 开始`);
    for (const substance of family) {
      assert.equal(substance.status, 1, `${preset.key}：阶梯成员 ${substance.key} 必须是稳定态`);
    }
    // Two ladder members always add up to a later member, and the combination must be possible.
    // Nothing has to be declared for it: the product of a pair is the sum of its reactants.
    for (const left of family) {
      for (const right of family) {
        const total = left.familyX + right.familyX;
        const product = family.find((substance) => substance.familyX === total);
        if (!product) continue;
        assert.equal(
          combineProduct(library, library.index.get(left.key), library.index.get(right.key)),
          library.index.get(product.key),
          `${preset.key}：${left.key} + ${right.key} → ${product.key} 必须可以合成`,
        );
      }
    }
  }
});

test('任意两个 x 都能合成，包括物质库未列出的更深一级', () => {
  // The ladder has no depth limit, so a pair whose sum is deeper than the enumerated range still
  // combines: the product comes into being at that moment. This is checked from the deepest member the
  // library lists, where a rule list built from the library's contents could not have helped.
  const config = presetConfig('standard');
  const library = assetsOf(config).library;
  assert.equal(library.familyMaxX, 6, '标准预设把阶梯枚举到 x=6');
  assert.ok(!library.index.has('C12H24O12'), 'x=12 不在枚举范围内');

  const pairs = [[1, 1], [2, 2], [4, 2], [6, 6], [8, 4], [12, 12]];
  for (const [leftX, rightX] of pairs) {
    const left = materializeSubstance(library, familyCounts(library.elements, leftX).at(-1));
    const right = materializeSubstance(library, familyCounts(library.elements, rightX).at(-1));
    const expected = materializeSubstance(library, familyCounts(library.elements, leftX + rightX).at(-1));
    const product = combineRun(library, [left, right]);
    assert.equal(
      product,
      expected,
      `x=${leftX} + x=${rightX} 必须得到 x=${leftX + rightX}（${library.substances[expected].key}）`,
    );
    assert.equal(library.substances[product].status, 1, '阶梯成员一律稳定');
  }
});

test('元素计数式相加就决定产物，不需要任何规则表', () => {
  const assets = assetsOf(presetConfig('standard'));
  const library = assets.library;
  const index = (key) => library.index.get(key);
  // The reported failure this replaces: propanoic acid plus a single oxygen atom is lactic acid's
  // composition, and it has to be possible. It was not, because the acid was never enumerated into
  // the library and a derived rule list refused the pair on top of that.
  assert.ok(library.index.has('C3H6O2'), '丙酸必须出现在物质库中');
  assert.equal(
    combineProduct(library, index('C3H6O2'), index('O')),
    index('C3H6O3'),
    'C3H6O2 + O 必须能合成 C3H6O3',
  );
  // A product is computed, so a pair combines exactly when the sum exists and may be produced.
  assert.equal(combineProduct(library, index('C'), index('H2O')), index('CH2O'));
  // Two of the deepest listed substance add up to a composition the library does not hold. The reading
  // here is only about the library: `combineProduct` speaks about substances that already exist, so it
  // reports nothing. The pair does combine during play, which the ladder test above covers, because a
  // deeper ladder member comes into being at that moment.
  assert.equal(combineProduct(library, index('C6H12O6'), index('C6H12O6')), null);
});

test('旧格式的配置 ID 会被拒绝而不是按错误布局解读', () => {
  const encoded = encodeConfig(presetConfig('standard'));
  const decoded = decodeConfig(encoded.id);
  assert.equal(decoded.ok, true);
  assert.equal(decoded.version, CONFIG_FORMAT_VERSION);
  assert.equal(encodeConfig(decoded.config).id, encoded.id, '当前格式必须可以往返');

  const staleId = encoded.id.replace(
    `CHO-${CONFIG_FORMAT_VERSION}-`,
    `CHO-${CONFIG_FORMAT_VERSION - 1}-`,
  );
  const stale = decodeConfig(staleId);
  assert.equal(stale.ok, false, '旧格式必须被拒绝');
  assert.match(stale.error, /旧格式/);
  assert.equal(stale.config, null, '被拒绝的配置不得交给调用方使用');
});
