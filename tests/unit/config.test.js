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
  summarizeConfig,
  validateConfig,
  validateConfigAssets,
  verifyAllPresets,
} from '../../src/core/config/index.js';
import { REGISTRY } from '../../src/core/config/registry/index.js';
import { CONFIG_FORMAT_VERSION } from '../../src/core/config/codec.js';
import { diffConfigs } from '../../src/core/config/index.js';
import { combineProduct } from '../../src/core/combining.js';

test('注册表顺序是哈希格式的一部分', () => {
  const keys = REGISTRY.map((entry) => entry.key);
  assert.equal(new Set(keys).size, keys.length, '配置项键必须唯一');
  assert.deepEqual(keys, [
    'version',
    'board.rows',
    'board.cols',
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
    'ugc.allowExperimentalStatus',
    'ugc.allowExtendedElements',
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
    'system.conservationStrength',
    'system.reachabilityAnalysis',
    'system.hints',
    'system.debugPanel',
    'system.exportFormat',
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

  const changed = structuredClone(config);
  changed.board.rows = 5;
  assert.notEqual(encodeConfig(changed).id, base, '棋盘尺寸改变必须改变哈希');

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
  assert.ok(noCombinationValidation.errors.some((error) => error.includes('没有任何两种物质可以合成')));
});

test('基础配置本身合法且默认值符合文档', () => {
  const base = createBaseConfig();
  assert.equal(base.board.rows, 4);
  assert.equal(base.spawn.ratio.H, 2);
  assert.equal(base.version, CONFIG_FORMAT_VERSION);
  assert.equal(base.library.familyMaxX, 6);
  assert.equal(base.countdown.newTileImmune, true);
  assert.equal(base.countdown.decayPerStep, 1);
  const validation = validateConfig(base);
  assert.deepEqual(validation.errors, []);
});

test('导入冲突策略按文档处理', () => {
  const local = presetConfig('atom');
  const incoming = presetConfig('tutorial');
  assert.equal(mergeConfig(local, incoming, 'overwrite').config.board.rows, incoming.board.rows);
  assert.equal(mergeConfig(local, incoming, 'reject').config.board.rows, local.board.rows);
  assert.equal(mergeConfig(local, incoming, 'ask').pending, true);
  const merged = mergeConfig(local, incoming, 'merge').config;
  assert.equal(merged.board.cols, incoming.board.cols);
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
  // Two of the deepest substance in the library add up to a composition the library does not hold,
  // and there is nothing to fall back on: no rule list can invent a substance that does not exist.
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
