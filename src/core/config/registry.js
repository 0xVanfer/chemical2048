/**
 * Configuration registry.
 *
 * The registry is the single ordered list of everything a configuration can express.
 * Encoding walks the list from top to bottom and appends the ternary digits of each entry;
 * decoding walks the same list and consumes digits in the same order. That fixed order is
 * what makes a configuration hash reproducible and reversible.
 *
 * Three kinds of steps appear in the list:
 * - scalar steps (enum, integer, boolean) that occupy a fixed number of digits;
 * - section steps (substance states, rule states, user generated lists) whose digit count
 *   is derived from data decoded earlier in the same pass;
 * - derived steps that own no digits at all and only rebuild data, such as the substance
 *   library and the reaction table, so that later steps can refer to them.
 *
 * Two invariants keep the format sound and are asserted by the tests: a derived step never
 * consumes digits, and every step that produces digits produces exactly as many as the
 * decoder reads.
 */

import {
  DEFAULT_ELEMENTS,
  MAX_ELEMENTS,
  MAX_ELEMENT_COUNT,
  elementByCode,
  elementCode,
  validateElementSet,
} from '../elements.js';
import { formatFormula, tryParseFormula } from '../formula.js';
import { addSubstance, generateLibrary, refreshSubstance } from '../library.js';
import { addUgcRules, finalizeRules, generateRules } from '../reactions.js';
import { normalizeStatus } from '../status.js';
import { STATUS_POLICIES, WHITELIST_SCALES } from '../status-policy.js';
import { applySubstanceStates, exportRuleStates, ruleKeyOf } from './assets.js';
import {
  boolEntry,
  customEntry,
  digitsFor,
  enumEntry,
  fromTernary,
  getPath,
  intEntry,
  setPath,
  toTernary,
} from './entries.js';
import {
  ANIMATION_SPEEDS,
  ARCHIVE_MODES,
  CELL_SCALES,
  COLOR_MODES,
  CONSERVATION_LEVELS,
  COUNTDOWN_DISPLAYS,
  EXPIRED_ACTIONS,
  EXPORT_FORMATS,
  GOAL_FAMILY_MODES,
  IMPORT_CONFLICTS,
  LIBRARY_ORDER_MODE_TABLE,
  LOSE_CONDITIONS,
  MERGE_MODES,
  RATE_LEVELS,
  REACTION_MODE_TABLE,
  SAVE_MODES,
  SCAN_ORDERS,
  SPAWN_POOL_MODES,
  SPAWN_TIMINGS,
  UGC_GOAL_KINDS,
  UGC_SPAWN_CONDITIONS,
  UNSTABLE_MARKINGS,
} from './options.js';

/** Digits used by one substance state record: status, spawn, reactant, product, priority, colour. */
export const SUBSTANCE_STATE_DIGITS = 9;

/** Digits used by one rule state record: three flags packed together plus the priority. */
export const RULE_STATE_DIGITS = 4;

/** Digits used for one element atom count, aligned with MAX_ELEMENT_COUNT. */
const ELEMENT_DIGIT_COUNT = 3;

/** Maximum number of entries accepted by a user generated list section. */
const SECTION_LIMIT = 26;

/**
 * Append an integer as a fixed width ternary group.
 *
 * @param {number[]} target Digit accumulator.
 * @param {number} value Integer value.
 * @param {number} digits Digit count.
 * @returns {void}
 */
function pushInteger(target, value, digits) {
  target.push(...toTernary(value, digits));
}

/**
 * Build a section step whose item count and item payload are both stored.
 *
 * @param {object} input Section input.
 * @param {string} input.key Entry key.
 * @param {string} input.label Entry label.
 * @param {string} input.group Entry group.
 * @param {number} [input.countDigits] Digits used by the item count.
 * @param {(context: object) => Array<unknown>} input.collect Valid items for encoding.
 * @param {(context: object, item: unknown) => number[]} input.encodeItem Item encoder.
 * @param {(context: object, read: (count: number) => number[]) => unknown} input.decodeItem Item decoder.
 * @param {(context: object, items: unknown[]) => void} input.apply Applies decoded items.
 * @param {(context: object) => string} [input.summary] Debug summary.
 * @returns {object} Section step.
 */
function sectionStep(input) {
  const countDigits = input.countDigits ?? digitsFor(SECTION_LIMIT + 1);
  const itemCapacity = Math.min(SECTION_LIMIT, 3 ** countDigits - 1);
  return customEntry({
    key: input.key,
    label: input.label,
    group: input.group,
    kind: 'section',
    encode(context) {
      const items = input.collect(context) ?? [];
      const digits = [];
      pushInteger(digits, Math.min(items.length, itemCapacity), countDigits);
      for (const item of items.slice(0, itemCapacity)) {
        digits.push(...input.encodeItem(context, item));
      }
      // The apply hook also runs while encoding so that later steps, and the decoded
      // configuration, see exactly the same normalised section content. Implementations guard
      // their configuration writes by the codec direction.
      input.apply(context, items.slice(0, itemCapacity));
      return digits;
    },
    decode(context, read) {
      const count = fromTernary(read(countDigits));
      const items = [];
      for (let position = 0; position < count; position += 1) {
        items.push(input.decodeItem(context, read));
      }
      input.apply(context, items);
    },
    describe(context) {
      return input.summary ? input.summary(context) : '列表';
    },
  });
}

/**
 * Build a derived step that carries no digits.
 *
 * @param {object} input Step input.
 * @param {string} input.key Entry key.
 * @param {string} input.label Entry label.
 * @param {string} input.group Entry group.
 * @param {(context: object) => void} input.run Work performed for both directions.
 * @param {(context: object) => string} [input.describe] Debug text producer.
 * @returns {object} Derived step.
 */
function derivedStep(input) {
  return customEntry({
    key: input.key,
    label: input.label,
    group: input.group,
    kind: 'derived',
    digits: 0,
    encode(context) {
      input.run(context);
      return [];
    },
    decode(context) {
      input.run(context);
    },
    describe: input.describe,
  });
}

/**
 * Resolve the digit width of one substance index inside the current library.
 *
 * @param {object} context Codec context.
 * @returns {number} Digit count, at least one so that an empty library stays readable.
 */
function substanceIndexDigits(context) {
  const size = context.library?.substances?.length ?? 0;
  return Math.max(1, digitsFor(size));
}

/**
 * Resolve the digit width of one rule index inside the current reaction table.
 *
 * @param {object} context Codec context.
 * @returns {number} Digit count, at least one.
 */
function ruleIndexDigits(context) {
  const size = context.table?.rules?.length ?? 0;
  return Math.max(1, digitsFor(size));
}

/**
 * Pack the three rule flags into a single value stored in two ternary digits.
 *
 * @param {object} state Rule state.
 * @returns {number} Value inside 0 to 7.
 */
function packRuleFlags(state) {
  return (state.enabled === false ? 0 : 1) + (state.experimental ? 2 : 0) + (state.chainOnly ? 4 : 0);
}

/**
 * Unpack the three rule flags.
 *
 * @param {number} value Packed value.
 * @returns {{ enabled: boolean, experimental: boolean, chainOnly: boolean }} Flags.
 */
function unpackRuleFlags(value) {
  return {
    enabled: (value & 1) === 1,
    experimental: (value & 2) === 2,
    chainOnly: (value & 4) === 4,
  };
}

/**
 * Read one substance state record from the configuration.
 *
 * @param {object} substance Substance record.
 * @param {object} [stored] Stored state.
 * @returns {object} Effective state.
 */
function effectiveSubstanceState(substance, stored) {
  return {
    status: normalizeStatus(stored?.status ?? substance.status, substance.status),
    canSpawn: typeof stored?.canSpawn === 'boolean' ? stored.canSpawn : substance.canSpawn,
    canReact: typeof stored?.canReact === 'boolean' ? stored.canReact : substance.canReact,
    canBeProduct: typeof stored?.canBeProduct === 'boolean' ? stored.canBeProduct : substance.canBeProduct,
    priority: Number.isInteger(stored?.priority) ? stored.priority : substance.priority,
    color: Number.isInteger(stored?.color) ? stored.color : substance.color,
  };
}

/**
 * Read one rule state record from the configuration.
 *
 * @param {object} rule Reaction rule.
 * @param {object} [stored] Stored state.
 * @returns {object} Effective state.
 */
function effectiveRuleState(rule, stored) {
  return {
    enabled: typeof stored?.enabled === 'boolean' ? stored.enabled : rule.enabled,
    priority: Number.isInteger(stored?.priority) ? stored.priority : rule.priority,
    chainOnly: typeof stored?.chainOnly === 'boolean' ? stored.chainOnly : rule.chainOnly,
    experimental: typeof stored?.experimental === 'boolean' ? stored.experimental : rule.experimental,
  };
}

/** Ordered registry. The order is part of the hash format and must not change casually. */
export const REGISTRY = [
  intEntry({ key: 'version', label: '配置版本号', group: '元信息', path: 'version', min: 1, max: 8, fallback: 1 }),

  intEntry({ key: 'board.rows', label: '棋盘行数', group: '棋盘', path: 'board.rows', min: 3, max: 8, fallback: 4 }),
  intEntry({ key: 'board.cols', label: '棋盘列数', group: '棋盘', path: 'board.cols', min: 3, max: 8, fallback: 4 }),
  enumEntry({ key: 'board.cellScale', label: '格子缩放', group: '棋盘', path: 'board.cellScale', values: CELL_SCALES, fallback: 'medium' }),
  intEntry({ key: 'initial.tileCount', label: '初始块数', group: '棋盘', path: 'initial.tileCount', min: 1, max: 8, fallback: 2 }),

  intEntry({ key: 'library.elementCount', label: '元素种类数', group: '物质库', path: 'library.elements.length', min: 1, max: MAX_ELEMENTS, fallback: 3 }),
  customEntry({
    key: 'library.elements',
    label: '元素种类与顺序',
    group: '物质库',
    kind: 'section',
    digitsOf: (context) => ELEMENT_DIGIT_COUNT * (getPath(context.config, 'library.elements.length', 3) || 3),
    encode(context) {
      const elements = context.config.library.elements ?? DEFAULT_ELEMENTS;
      const digits = [];
      for (const symbol of elements) pushInteger(digits, Math.max(0, elementCode(symbol)), ELEMENT_DIGIT_COUNT);
      return digits;
    },
    decode(context, read) {
      const count = getPath(context.config, 'library.elements.length', DEFAULT_ELEMENTS.length);
      const digits = read(ELEMENT_DIGIT_COUNT * count);
      const symbols = [];
      const problems = [];
      for (let position = 0; position < count; position += 1) {
        const code = fromTernary(digits.slice(position * ELEMENT_DIGIT_COUNT, (position + 1) * ELEMENT_DIGIT_COUNT));
        const symbol = elementByCode(code);
        if (symbol === null) problems.push(`元素编码 ${code} 不存在`);
        else symbols.push(symbol);
      }
      const validation = validateElementSet(symbols);
      if (!validation.ok || problems.length > 0) {
        context.errors.push(...validation.errors, ...problems);
        context.config.library.elements = [...DEFAULT_ELEMENTS];
        return;
      }
      context.config.library.elements = symbols;
    },
    describe(context) {
      return (context.config.library?.elements ?? []).join(' ') || '未定义';
    },
  }),
  customEntry({
    key: 'library.limits',
    label: '各元素原子数上限',
    group: '物质库',
    kind: 'section',
    digitsOf: (context) => ELEMENT_DIGIT_COUNT * ((context.config.library?.elements?.length) || 3),
    encode(context) {
      const elements = context.config.library.elements ?? DEFAULT_ELEMENTS;
      const limits = context.config.library.limits ?? {};
      const digits = [];
      for (const symbol of elements) pushInteger(digits, limits[symbol] ?? 0, ELEMENT_DIGIT_COUNT);
      return digits;
    },
    decode(context, read) {
      const elements = context.config.library.elements ?? DEFAULT_ELEMENTS;
      const digits = read(ELEMENT_DIGIT_COUNT * elements.length);
      const limits = {};
      elements.forEach((symbol, position) => {
        limits[symbol] = fromTernary(digits.slice(position * ELEMENT_DIGIT_COUNT, (position + 1) * ELEMENT_DIGIT_COUNT));
      });
      context.config.library.limits = limits;
    },
    describe(context) {
      const limits = context.config.library?.limits ?? {};
      return Object.entries(limits).map(([symbol, value]) => `${symbol}≤${value}`).join(' ') || '未定义';
    },
  }),
  intEntry({ key: 'library.minAtoms', label: '物质最少原子数', group: '物质库', path: 'library.minAtoms', min: 1, max: MAX_ELEMENT_COUNT, fallback: 1 }),
  intEntry({ key: 'library.maxAtoms', label: '物质最多原子数', group: '物质库', path: 'library.maxAtoms', min: 1, max: MAX_ELEMENT_COUNT, fallback: 6 }),
  enumEntry({ key: 'library.order', label: '物质库排序', group: '物质库', path: 'library.order', values: LIBRARY_ORDER_MODE_TABLE, fallback: 'complexity' }),

  enumEntry({ key: 'statusPolicy.whitelistScale', label: '稳定白名单规模', group: '状态策略', path: 'statusPolicy.whitelistScale', values: WHITELIST_SCALES, fallback: 'medium' }),
  intEntry({ key: 'statusPolicy.stableAtomLimit', label: '稳定原子数阈值', group: '状态策略', path: 'statusPolicy.stableAtomLimit', min: 1, max: MAX_ELEMENT_COUNT, fallback: 6 }),
  intEntry({ key: 'statusPolicy.offRatioAtomLimit', label: '偏离态原子数范围', group: '状态策略', path: 'statusPolicy.offRatioAtomLimit', min: 1, max: MAX_ELEMENT_COUNT, fallback: 4 }),
  enumEntry({ key: 'statusPolicy.offRatioStatus', label: '偏离态默认状态', group: '状态策略', path: 'statusPolicy.offRatioStatus', values: STATUS_POLICIES, fallback: 'conditional3' }),
  enumEntry({ key: 'statusPolicy.largeAtomStatus', label: '大分子默认状态', group: '状态策略', path: 'statusPolicy.largeAtomStatus', values: STATUS_POLICIES, fallback: 'stable' }),
  enumEntry({ key: 'statusPolicy.targetFamilyStatus', label: '目标态默认状态', group: '状态策略', path: 'statusPolicy.targetFamilyStatus', values: STATUS_POLICIES, fallback: 'stable' }),
  enumEntry({ key: 'statusPolicy.singleAtomStatus', label: '单原子默认状态', group: '状态策略', path: 'statusPolicy.singleAtomStatus', values: STATUS_POLICIES, fallback: 'stable' }),

  derivedStep({
    key: 'library.build',
    label: '生成物质库',
    group: '物质库',
    run(context) {
      const libraryConfig = context.config.library ?? {};
      const elements = libraryConfig.elements?.length ? libraryConfig.elements : DEFAULT_ELEMENTS;
      context.elements = elements;
      context.library = generateLibrary({
        elements,
        limits: libraryConfig.limits,
        minAtoms: libraryConfig.minAtoms,
        maxAtoms: libraryConfig.maxAtoms,
        order: libraryConfig.order === 'target-first' ? 1 : 0,
        statusPolicy: context.config.statusPolicy,
      });
      if (context.mode === 'encode') {
        applySubstanceStates(context.library, context.config.substances);
      }
    },
    describe(context) {
      return `物质 ${context.library?.substances?.length ?? 0} 种`;
    },
  }),

  boolEntry({ key: 'ugc.enabled', label: '启用 UGC', group: 'UGC', path: 'ugc.enabled', fallback: true }),
  boolEntry({ key: 'ugc.allowSpecialSpawn', label: '允许 UGC 特殊生成', group: 'UGC', path: 'ugc.allowSpecialSpawn', fallback: false }),
  boolEntry({ key: 'ugc.allowExperimentalStatus', label: '允许实验保留状态', group: 'UGC', path: 'ugc.allowExperimentalStatus', fallback: false }),
  boolEntry({ key: 'ugc.allowExtendedElements', label: '允许扩展元素', group: 'UGC', path: 'ugc.allowExtendedElements', fallback: false }),

  sectionStep({
    key: 'ugc.substances',
    label: 'UGC 自定义物质',
    group: 'UGC',
    collect: (context) => (context.mode === 'encode' ? buildUgcSubstanceItems(context) : []),
    encodeItem(context, item) {
      const elements = context.elements ?? DEFAULT_ELEMENTS;
      const counts = (item.counts ?? []).slice(0, elements.length);
      const digits = [];
      elements.forEach((symbol, position) => pushInteger(digits, counts[position] ?? 0, ELEMENT_DIGIT_COUNT));
      return digits;
    },
    decodeItem(context, read) {
      const elements = context.elements ?? DEFAULT_ELEMENTS;
      const digits = read(ELEMENT_DIGIT_COUNT * elements.length);
      const counts = [];
      for (let position = 0; position < elements.length; position += 1) {
        counts.push(fromTernary(digits.slice(position * ELEMENT_DIGIT_COUNT, (position + 1) * ELEMENT_DIGIT_COUNT)));
      }
      return { counts };
    },
    apply(context, items) {
      context.ugcSubstanceDrafts = items;
    },
    summary: (context) => `${(context.config.ugc?.substances ?? []).length} 项`,
  }),

  derivedStep({
    key: 'ugc.substances.apply',
    label: '并入 UGC 物质',
    group: 'UGC',
    run(context) {
      const drafts = context.ugcSubstanceDrafts
        ?? (context.config.ugc?.substances ?? []).map((item) => ({ counts: item.counts ?? [] }));
      const elements = context.elements ?? DEFAULT_ELEMENTS;
      const declared = [];
      for (const draft of drafts) {
        const counts = draft.counts ?? [];
        if (counts.every((value) => value === 0)) continue;
        const formula = formatFormula(counts, elements);
        declared.push({ counts, formula });
        if (context.library.index.has(formula)) continue;
        context.library = addSubstance(context.library, counts, { source: 'ugc' }).library;
      }
      if (context.mode === 'decode') {
        context.config.ugc = context.config.ugc ?? {};
        context.config.ugc.substances = declared;
      }
      context.elements = context.library.elements;
    },
    describe(context) {
      const count = context.library?.substances?.filter((item) => item.source === 'ugc').length ?? 0;
      return `UGC 物质 ${count} 种`;
    },
  }),

  customEntry({
    key: 'substance.states',
    label: '每个物质的状态与标记',
    group: '物质库',
    kind: 'section',
    digitsOf: (context) => SUBSTANCE_STATE_DIGITS * (context.library?.substances?.length ?? 0),
    encode(context) {
      const stored = context.config.substances ?? {};
      const digits = [];
      for (const substance of context.library.substances) {
        const state = effectiveSubstanceState(substance, stored[substance.key]);
        pushInteger(digits, state.status, 2);
        pushInteger(digits, state.canSpawn ? 1 : 0, 1);
        pushInteger(digits, state.canReact ? 1 : 0, 1);
        pushInteger(digits, state.canBeProduct ? 1 : 0, 1);
        pushInteger(digits, state.priority, 2);
        pushInteger(digits, state.color, 2);
      }
      return digits;
    },
    decode(context, read) {
      const states = {};
      for (const substance of context.library.substances) {
        const status = fromTernary(read(2));
        const canSpawn = read(1)[0] === 1;
        const canReact = read(1)[0] === 1;
        const canBeProduct = read(1)[0] === 1;
        const priority = fromTernary(read(2));
        const color = fromTernary(read(2));
        const state = {
          status: normalizeStatus(status, substance.status),
          canSpawn,
          canReact,
          canBeProduct,
          priority,
          color,
          note: substance.note,
        };
        states[substance.key] = state;
        refreshSubstance(substance, state);
      }
      context.config.substances = states;
    },
    describe(context) {
      const count = Object.keys(context.config.substances ?? {}).length;
      return `${count} 个物质状态`;
    },
  }),

  enumEntry({ key: 'spawn.timing', label: '生成时机', group: '生成系统', path: 'spawn.timing', values: SPAWN_TIMINGS, fallback: 'afterMove' }),
  enumEntry({ key: 'spawn.poolMode', label: '生成池模式', group: '生成系统', path: 'spawn.poolMode', values: SPAWN_POOL_MODES, fallback: 'bag' }),
  intEntry({ key: 'spawn.bagCycleLength', label: '袋抽周期长度', group: '生成系统', path: 'spawn.bagCycleLength', min: 2, max: 9, fallback: 4 }),
  intEntry({ key: 'spawn.ratioC', label: '碳的长期比例', group: '生成系统', path: 'spawn.ratio.C', min: 0, max: 6, fallback: 1 }),
  intEntry({ key: 'spawn.ratioH', label: '氢的长期比例', group: '生成系统', path: 'spawn.ratio.H', min: 0, max: 6, fallback: 2 }),
  intEntry({ key: 'spawn.ratioO', label: '氧的长期比例', group: '生成系统', path: 'spawn.ratio.O', min: 0, max: 6, fallback: 1 }),
  intEntry({ key: 'spawn.variation', label: '局部随机波动', group: '生成系统', path: 'spawn.variation', min: 0, max: 3, fallback: 1 }),
  boolEntry({ key: 'spawn.allowUnstable', label: '允许生成不稳定态', group: '生成系统', path: 'spawn.allowUnstable', fallback: false }),
  boolEntry({ key: 'spawn.allowNonMonatomic', label: '允许生成非单原子', group: '生成系统', path: 'spawn.allowNonMonatomic', fallback: false }),
  enumEntry({ key: 'spawn.ch2Rate', label: 'CH2 类中间体生成概率', group: '生成系统', path: 'spawn.ch2Rate', values: RATE_LEVELS, fallback: 'none' }),
  enumEntry({ key: 'spawn.c2c3Rate', label: 'C2/C3 不稳定态生成概率', group: '生成系统', path: 'spawn.c2c3Rate', values: RATE_LEVELS, fallback: 'none' }),

  sectionStep({
    key: 'spawn.customPool',
    label: '自定义生成池',
    group: '生成系统',
    collect: (context) => (context.mode === 'encode' ? buildPoolItems(context) : []),
    encodeItem(context, item) {
      const digits = [];
      pushInteger(digits, item.index, substanceIndexDigits(context));
      pushInteger(digits, item.weight, 2);
      return digits;
    },
    decodeItem(context, read) {
      const index = fromTernary(read(substanceIndexDigits(context)));
      const weight = fromTernary(read(2));
      return { index, weight };
    },
    apply(context, items) {
      const pool = items
        .map((item) => ({
          formula: context.library.substances[item.index]?.key ?? '',
          weight: item.weight,
        }))
        .filter((item) => item.formula);
      if (context.mode === 'decode') {
        context.config.spawn.customPool = pool;
      }
      context.customPool = pool;
    },
    summary: (context) => `${(context.config.spawn?.customPool ?? []).length} 项`,
  }),
  sectionStep({
    key: 'spawn.bagSequence',
    label: '自定义袋序列',
    group: '生成系统',
    collect: (context) => (context.mode === 'encode' ? buildBagItems(context) : []),
    encodeItem(context, item) {
      return toTernary(item.index, substanceIndexDigits(context));
    },
    decodeItem(context, read) {
      return { index: fromTernary(read(substanceIndexDigits(context))) };
    },
    apply(context, items) {
      const sequence = items
        .map((item) => context.library.substances[item.index]?.key ?? '')
        .filter((formula) => formula);
      if (context.mode === 'decode') {
        context.config.spawn.bagSequence = sequence;
      }
      context.bagSequence = sequence;
    },
    summary: (context) => `${(context.config.spawn?.bagSequence ?? []).length} 项`,
  }),

  boolEntry({ key: 'reaction.tableEnabled', label: '启用反应表', group: '反应系统', path: 'reaction.tableEnabled', fallback: true }),
  enumEntry({ key: 'reaction.mode', label: '反应表生成模式', group: '反应系统', path: 'reaction.mode', values: (await import('./options.js')).REACTION_MODE_TABLE, fallback: 'all' }),
  intEntry({ key: 'reaction.maxProductAtoms', label: '产物原子数上限', group: '反应系统', path: 'reaction.maxProductAtoms', min: 2, max: MAX_ELEMENT_COUNT, fallback: 6 }),
  boolEntry({ key: 'reaction.allowSelfReaction', label: '允许同种物质反应', group: '反应系统', path: 'reaction.allowSelfReaction', fallback: true }),
  boolEntry({ key: 'reaction.chainOnlyDefault', label: '新规则默认仅限连续相邻', group: '反应系统', path: 'reaction.chainOnlyDefault', fallback: false }),
  boolEntry({ key: 'reaction.experimentalDefault', label: '新规则默认标记为实验性', group: '反应系统', path: 'reaction.experimentalDefault', fallback: false }),

  derivedStep({
    key: 'reactions.build',
    label: '生成反应表',
    group: '反应系统',
    run(context) {
      const modeKey = context.config.reaction?.mode ?? 'all';
      context.table = generateRules(context.library, {
        mode: REACTION_MODE_INDEX[modeKey] ?? 0,
        maxProductAtoms: context.config.reaction?.maxProductAtoms,
        allowSelfReaction: context.config.reaction?.allowSelfReaction,
        chainOnlyDefault: context.config.reaction?.chainOnlyDefault,
        experimentalDefault: context.config.reaction?.experimentalDefault,
      });
    },
    describe(context) {
      return `规则 ${context.table?.rules?.length ?? 0} 条`;
    },
  }),

  sectionStep({
    key: 'ugc.reactions',
    label: 'UGC 自定义反应',
    group: 'UGC',
    collect: (context) => (context.mode === 'encode' ? buildUgcReactionItems(context) : []),
    encodeItem(context, item) {
      const elements = context.elements ?? DEFAULT_ELEMENTS;
      const digits = [];
      for (const vector of [item.aCounts, item.bCounts]) {
        elements.forEach((symbol, position) => pushInteger(digits, vector[position] ?? 0, ELEMENT_DIGIT_COUNT));
      }
      return digits;
    },
    decodeItem(context, read) {
      const elements = context.elements ?? DEFAULT_ELEMENTS;
      const size = ELEMENT_DIGIT_COUNT * elements.length;
      const aDigits = read(size);
      const bDigits = read(size);
      const aCounts = [];
      const bCounts = [];
      for (let position = 0; position < elements.length; position += 1) {
        aCounts.push(fromTernary(aDigits.slice(position * ELEMENT_DIGIT_COUNT, (position + 1) * ELEMENT_DIGIT_COUNT)));
        bCounts.push(fromTernary(bDigits.slice(position * ELEMENT_DIGIT_COUNT, (position + 1) * ELEMENT_DIGIT_COUNT)));
      }
      return { aCounts, bCounts };
    },
    apply(context, items) {
      context.ugcReactionDrafts = items;
    },
    summary: (context) => `${(context.config.ugc?.reactions ?? []).length} 项`,
  }),
  derivedStep({
    key: 'ugc.reactions.apply',
    label: '并入 UGC 反应',
    group: 'UGC',
    run(context) {
      const elements = context.elements ?? DEFAULT_ELEMENTS;
      const drafts = context.ugcReactionDrafts
        ?? (context.config.ugc?.reactions ?? []).map((item) => ({
          aCounts: (item.aCounts ?? []).slice(),
          bCounts: (item.bCounts ?? []).slice(),
        }));
      const applied = [];
      if (drafts.length > 0) {
        const result = addUgcRules(context.library, context.table, drafts);
        context.table = result.table;
        for (const rejection of result.rejected) {
          context.errors.push(`UGC 反应被拒绝：${rejection.errors.join('；')}`);
        }
        for (const rule of context.table.rules) {
          if (rule.source !== 'ugc') continue;
          applied.push({
            a: context.library.substances[rule.a]?.key ?? '',
            b: context.library.substances[rule.b]?.key ?? '',
          });
        }
      }
      if (context.mode === 'decode') {
        context.config.ugc = context.config.ugc ?? {};
        context.config.ugc.reactions = applied;
      }
    },
    describe(context) {
      const count = context.table?.rules?.filter((rule) => rule.source === 'ugc').length ?? 0;
      return `UGC 反应 ${count} 条`;
    },
  }),

  customEntry({
    key: 'reaction.rules',
    label: '每条反应规则的状态',
    group: '反应系统',
    kind: 'section',
    digitsOf: (context) => RULE_STATE_DIGITS * (context.table?.rules?.length ?? 0),
    encode(context) {
      const stored = context.config.reactionRules ?? {};
      const digits = [];
      for (const rule of context.table.rules) {
        const state = effectiveRuleState(rule, stored[ruleKeyOf(rule, context.library)]);
        pushInteger(digits, packRuleFlags(state), 2);
        pushInteger(digits, state.priority, 2);
      }
      return digits;
    },
    decode(context, read) {
      const states = {};
      for (const rule of context.table.rules) {
        const flags = unpackRuleFlags(fromTernary(read(2)));
        const priority = fromTernary(read(2));
        const state = { ...flags, priority };
        rule.enabled = flags.enabled;
        rule.experimental = flags.experimental;
        rule.chainOnly = flags.chainOnly;
        rule.priority = priority;
        states[ruleKeyOf(rule, context.library)] = state;
      }
      context.config.reactionRules = states;
    },
    describe(context) {
      return `${Object.keys(context.config.reactionRules ?? {}).length} 条规则状态`;
    },
  }),
  derivedStep({
    key: 'reactions.finalize',
    label: '重建反应表索引',
    group: '反应系统',
    run(context) {
      context.table = finalizeRules(context.library, context.table.rules, context.table.stats);
      if (context.mode === 'encode') {
        context.config.reactionRules = exportRuleStates(context.table, context.library);
      }
    },
    describe(context) {
      return `可用规则 ${context.table?.stats?.enabled ?? 0} 条`;
    },
  }),

  enumEntry({ key: 'merge.mode', label: '连续合并模式', group: '合并规则', path: 'merge.mode', values: MERGE_MODES, fallback: 'chain' }),
  enumEntry({ key: 'merge.scanOrder', label: '扫描顺序', group: '合并规则', path: 'merge.scanOrder', values: SCAN_ORDERS, fallback: 'head' }),
  boolEntry({ key: 'merge.allowSkip', label: '允许跳位匹配', group: '合并规则', path: 'merge.allowSkip', fallback: false }),
  intEntry({ key: 'merge.maxChainDepth', label: '最大链式深度', group: '合并规则', path: 'merge.maxChainDepth', min: 1, max: 8, fallback: 8 }),
  boolEntry({ key: 'merge.chainOnlyRespectRuns', label: '仅限连续相邻规则按原始连续段判定', group: '合并规则', path: 'merge.chainOnlyRespectRuns', fallback: true }),

  boolEntry({ key: 'countdown.enabled', label: '启用倒计时', group: '倒计时', path: 'countdown.enabled', fallback: true }),
  intEntry({ key: 'countdown.decayPerStep', label: '每步衰减', group: '倒计时', path: 'countdown.decayPerStep', min: 1, max: 3, fallback: 1 }),
  boolEntry({ key: 'countdown.newTileImmune', label: '新块当步不倒计时', group: '倒计时', path: 'countdown.newTileImmune', fallback: true }),
  enumEntry({ key: 'countdown.expiredAction', label: '倒计时归零处理', group: '倒计时', path: 'countdown.expiredAction', values: EXPIRED_ACTIONS, fallback: 'lose' }),
  enumEntry({ key: 'countdown.marking', label: '稳定加不稳定的标记规则', group: '倒计时', path: 'countdown.marking', values: UNSTABLE_MARKINGS, fallback: 'inherit' }),

  enumEntry({ key: 'goal.familyMode', label: '胜利目标类型', group: '目标', path: 'goal.familyMode', values: GOAL_FAMILY_MODES, fallback: 'familyX' }),
  intEntry({ key: 'goal.targetX', label: '目标 x 阈值', group: '目标', path: 'goal.targetX', min: 1, max: MAX_ELEMENT_COUNT, fallback: 4 }),
  customEntry({
    key: 'goal.specificSubstance',
    label: '指定目标物质',
    group: '目标',
    kind: 'enum',
    digitsOf: (context) => substanceIndexDigits(context),
    encode(context) {
      const formula = context.config.goal?.specificSubstance ?? '';
      const index = formula ? context.library.index.get(formula) : undefined;
      return toTernary(index === undefined ? 0 : index + 1, substanceIndexDigits(context));
    },
    decode(context, read) {
      const raw = fromTernary(read(substanceIndexDigits(context)));
      context.config.goal = context.config.goal ?? {};
      context.config.goal.specificSubstance = raw === 0 ? '' : context.library.substances[raw - 1]?.key ?? '';
    },
    describe(context) {
      return context.config.goal?.specificSubstance || '未指定';
    },
  }),
  intEntry({ key: 'goal.requiredCount', label: '需要同时存在的目标数', group: '目标', path: 'goal.requiredCount', min: 1, max: 8, fallback: 1 }),
  boolEntry({ key: 'goal.winEnabled', label: '启用胜利判定', group: '目标', path: 'goal.winEnabled', fallback: true }),
  boolEntry({ key: 'goal.requireOnBoard', label: '目标必须留在棋盘上', group: '目标', path: 'goal.requireOnBoard', fallback: true }),

  customEntry({
    key: 'lose.conditions',
    label: '失败条件与判定顺序',
    group: '目标',
    kind: 'section',
    digits: LOSE_CONDITIONS.length * 3,
    encode(context) {
      const digits = [];
      for (const condition of LOSE_CONDITIONS) {
        const stored = context.config.lose?.[condition.key] ?? {};
        pushInteger(digits, stored.enabled === false ? 0 : 1, 1);
        pushInteger(digits, Number.isInteger(stored.rank) ? stored.rank : LOSE_CONDITIONS.indexOf(condition), 2);
      }
      return digits;
    },
    decode(context, read) {
      const conditions = {};
      for (const condition of LOSE_CONDITIONS) {
        const enabled = read(1)[0] === 1;
        const rank = fromTernary(read(2));
        conditions[condition.key] = { enabled, rank };
      }
      context.config.lose = conditions;
    },
    describe(context) {
      const lose = context.config.lose ?? {};
      return LOSE_CONDITIONS
        .filter((condition) => lose[condition.key]?.enabled !== false)
        .map((condition) => condition.label)
        .join('、') || '全部关闭';
    },
  }),

  intEntry({ key: 'system.undoLimit', label: '撤销次数上限', group: '系统', path: 'system.undoLimit', min: 0, max: 8, fallback: 5 }),
  enumEntry({ key: 'system.saveMode', label: '存档方式', group: '系统', path: 'system.saveMode', values: SAVE_MODES, fallback: 'local' }),
  enumEntry({ key: 'system.importConflict', label: '导入冲突处理', group: '系统', path: 'system.importConflict', values: IMPORT_CONFLICTS, fallback: 'ask' }),
  enumEntry({ key: 'system.conservationStrength', label: '原子守恒校验强度', group: '系统', path: 'system.conservationStrength', values: CONSERVATION_LEVELS, fallback: 'strict' }),
  boolEntry({ key: 'system.reachabilityAnalysis', label: '可达性分析', group: '系统', path: 'system.reachabilityAnalysis', fallback: true }),
  boolEntry({ key: 'system.hints', label: '提示系统', group: '系统', path: 'system.hints', fallback: true }),
  boolEntry({ key: 'system.debugPanel', label: '调试面板', group: '系统', path: 'system.debugPanel', fallback: false }),
  enumEntry({ key: 'system.exportFormat', label: '导出格式', group: '系统', path: 'system.exportFormat', values: EXPORT_FORMATS, fallback: 'full' }),
  enumEntry({ key: 'system.archiveMode', label: '附加数据块', group: '系统', path: 'system.archiveMode', values: ARCHIVE_MODES, fallback: 'ugc' }),

  enumEntry({ key: 'display.countdownDisplay', label: '倒计时显示', group: '显示', path: 'display.countdownDisplay', values: COUNTDOWN_DISPLAYS, fallback: 'numberColor' }),
  enumEntry({ key: 'display.animationSpeed', label: '动画速度', group: '显示', path: 'display.animationSpeed', values: ANIMATION_SPEEDS, fallback: 'normal' }),
  enumEntry({ key: 'display.colorMode', label: '配色方式', group: '显示', path: 'display.colorMode', values: COLOR_MODES, fallback: 'hybrid' }),
  boolEntry({ key: 'display.highlightTarget', label: '高亮目标态', group: '显示', path: 'display.highlightTarget', fallback: true }),
  boolEntry({ key: 'display.showNote', label: '显示物质备注', group: '显示', path: 'display.showNote', fallback: false }),
  boolEntry({ key: 'display.targetGlow', label: '目标态发光边框', group: '显示', path: 'display.targetGlow', fallback: true }),

  sectionStep({
    key: 'ugc.spawnRules',
    label: 'UGC 特殊生成规则',
    group: 'UGC',
    countDigits: 2,
    collect: (context) => (context.mode === 'encode' ? buildSpawnRuleItems(context) : []),
    encodeItem(context, item) {
      const digits = [];
      pushInteger(digits, item.index, substanceIndexDigits(context));
      pushInteger(digits, item.rate, 2);
      pushInteger(digits, item.condition, 1);
      return digits;
    },
    decodeItem(context, read) {
      const index = fromTernary(read(substanceIndexDigits(context)));
      const rate = fromTernary(read(2));
      const condition = fromTernary(read(1));
      return { index, rate, condition };
    },
    apply(context, items) {
      const rules = items
        .map((item) => ({
          formula: context.library.substances[item.index]?.key ?? '',
          rate: item.rate,
          condition: item.condition,
        }))
        .filter((item) => item.formula);
      if (context.mode === 'decode') {
        context.config.ugc.spawnRules = rules;
      }
      context.spawnRules = rules;
    },
    summary: (context) => `${(context.config.ugc?.spawnRules ?? []).length} 项`,
  }),
  sectionStep({
    key: 'ugc.goals',
    label: 'UGC 自定义目标',
    group: 'UGC',
    countDigits: 2,
    collect: (context) => (context.mode === 'encode' ? buildGoalItems(context) : []),
    encodeItem(context, item) {
      const digits = [];
      pushInteger(digits, item.kind, 1);
      pushInteger(digits, item.targetX, ELEMENT_DIGIT_COUNT);
      pushInteger(digits, item.requiredCount, 2);
      pushInteger(digits, item.enabled ? 1 : 0, 1);
      return digits;
    },
    decodeItem(context, read) {
      const kind = fromTernary(read(1));
      const targetX = fromTernary(read(ELEMENT_DIGIT_COUNT));
      const requiredCount = fromTernary(read(2));
      const enabled = read(1)[0] === 1;
      return { kind, targetX, requiredCount, enabled };
    },
    apply(context, items) {
      const goals = items.map((item) => ({
        kind: UGC_GOAL_KINDS[item.kind]?.key ?? 'reachX',
        targetX: item.targetX,
        requiredCount: item.requiredCount,
        enabled: item.enabled,
      }));
      if (context.mode === 'decode') {
        context.config.ugc.goals = goals;
      }
      context.ugcGoals = goals;
    },
    summary: (context) => `${(context.config.ugc?.goals ?? []).length} 项`,
  }),
];

/** Reaction mode key to index map, kept next to the registry so both stay in sync. */
const REACTION_MODE_INDEX = {
  all: 0,
  targetPriority: 1,
  blockedInterference: 2,
  custom: 3,
};

/**
 * Collect the custom generation pool entries in a form that can be encoded.
 *
 * @param {object} context Codec context.
 * @returns {Array<{index: number, weight: number}>} Pool items.
 */
function buildPoolItems(context) {
  const items = context.config.spawn?.customPool ?? [];
  const output = [];
  for (const item of items) {
    const index = context.library.index.get(item.formula);
    if (index === undefined) {
      context.warnings.push(`自定义生成池中的 ${item.formula} 不在物质库中，已忽略`);
      continue;
    }
    output.push({ index, weight: Math.min(Math.max(item.weight ?? 1, 0), 8) });
  }
  return output;
}

/**
 * Collect user generated substance declarations in a form that can be encoded.
 *
 * A declaration is stored as a canonical formula; the encoder resolves it back to element
 * counts because the hash stores counts, which keeps the format independent of the formula
 * text and of the library order.
 *
 * @param {object} context Codec context.
 * @returns {Array<{counts: number[]}>} Substance declarations.
 */
function buildUgcSubstanceItems(context) {
  const elements = context.elements ?? DEFAULT_ELEMENTS;
  const output = [];
  const seen = new Set();
  for (const draft of context.config.ugc?.substances ?? []) {
    const parsed = tryParseFormula(draft.formula ?? '', elements);
    if (!parsed.ok) {
      context.warnings.push(`UGC 物质 ${String(draft.formula)} 不是合法的元素计数式，已忽略`);
      continue;
    }
    const formula = formatFormula(parsed.counts, elements);
    if (seen.has(formula)) continue;
    seen.add(formula);
    output.push({ counts: parsed.counts });
  }
  return output;
}

/**
 * Collect the custom bag sequence in a form that can be encoded.
 *
 * @param {object} context Codec context.
 * @returns {Array<{index: number}>} Bag items.
 */
function buildBagItems(context) {
  const items = context.config.spawn?.bagSequence ?? [];
  const output = [];
  for (const formula of items) {
    const index = context.library.index.get(formula);
    if (index === undefined) {
      context.warnings.push(`自定义袋序列中的 ${formula} 不在物质库中，已忽略`);
      continue;
    }
    output.push({ index });
  }
  return output;
}

/**
 * Collect user generated reaction drafts in a form that can be encoded.
 *
 * @param {object} context Codec context.
 * @returns {Array<{aCounts: number[], bCounts: number[]}>} Reaction drafts.
 */
function buildUgcReactionItems(context) {
  const elements = context.elements ?? DEFAULT_ELEMENTS;
  const output = [];
  for (const draft of context.config.ugc?.reactions ?? []) {
    const a = context.library.index.get(draft.a);
    const b = context.library.index.get(draft.b);
    if (a === undefined || b === undefined) {
      context.warnings.push(`UGC 反应 ${String(draft.a)} + ${String(draft.b)} 的反应物不在物质库中，已忽略`);
      continue;
    }
    output.push({
      aCounts: context.library.substances[a].counts.slice(0, elements.length),
      bCounts: context.library.substances[b].counts.slice(0, elements.length),
    });
  }
  return output;
}

/**
 * Collect user generated spawn rules in a form that can be encoded.
 *
 * @param {object} context Codec context.
 * @returns {Array<{index: number, rate: number, condition: number}>} Spawn rule items.
 */
function buildSpawnRuleItems(context) {
  const output = [];
  for (const rule of context.config.ugc?.spawnRules ?? []) {
    const index = context.library.index.get(rule.formula);
    if (index === undefined) {
      context.warnings.push(`UGC 生成规则的 ${rule.formula} 不在物质库中，已忽略`);
      continue;
    }
    const rate = Math.min(Math.max(rule.rate ?? 0, 0), 3);
    const condition = Math.min(Math.max(rule.condition ?? 0, 0), 2);
    output.push({ index, rate, condition });
  }
  return output;
}

/**
 * Collect user generated goals in a form that can be encoded.
 *
 * @param {object} context Codec context.
 * @returns {Array<object>} Goal items.
 */
function buildGoalItems(context) {
  const kindIndex = (key) => {
    const found = UGC_GOAL_KINDS.findIndex((entry) => entry.key === key);
    return found >= 0 ? found : 0;
  };
  return (context.config.ugc?.goals ?? []).map((goal) => ({
    kind: kindIndex(goal.kind),
    targetX: Math.min(Math.max(goal.targetX ?? 1, 1), MAX_ELEMENT_COUNT),
    requiredCount: Math.min(Math.max(goal.requiredCount ?? 1, 1), 8),
    enabled: goal.enabled !== false,
  }));
}

/**
 * Create a codec context.
 *
 * @param {'encode'|'decode'} mode Codec direction.
 * @returns {object} Context object shared by all steps.
 */
export function createContext(mode) {
  return {
    mode,
    config: {},
    elements: DEFAULT_ELEMENTS,
    library: null,
    table: null,
    digits: [],
    cursor: 0,
    warnings: [],
    errors: [],
  };
}

/**
 * Run the registry in encoding direction.
 *
 * @param {object} config Configuration object, never mutated.
 * @returns {{ digits: number[], warnings: string[], errors: string[], context: object }} Result.
 */
export function runEncode(config) {
  const context = createContext('encode');
  context.config = structuredClone(config);
  for (const step of REGISTRY) {
    const produced = step.encode(context) ?? [];
    context.digits.push(...produced);
  }
  return {
    digits: context.digits,
    warnings: context.warnings,
    errors: context.errors,
    context,
  };
}

/**
 * Run the registry in decoding direction.
 *
 * @param {number[]} digits Ternary digits produced by runEncode.
 * @returns {{ config: object, warnings: string[], errors: string[], context: object }} Result.
 */
export function runDecode(digits) {
  const context = createContext('decode');
  const stream = Array.isArray(digits) ? digits : [];
  let cursor = 0;
  const read = (count) => {
    if (count <= 0) return [];
    if (cursor + count > stream.length) {
      context.errors.push(`配置数据不足：还需要 ${count} 位三进制位，但已到达末尾`);
      const missing = new Array(count).fill(0);
      cursor = stream.length;
      return missing;
    }
    const slice = stream.slice(cursor, cursor + count);
    cursor += count;
    return slice;
  };
  for (const step of REGISTRY) {
    step.decode(context, read);
  }
  if (cursor !== stream.length) {
    context.warnings.push(`配置尾部有 ${stream.length - cursor} 位未使用的三进制位，可能来自更高版本的配置`);
  }
  context.consumed = cursor;
  return {
    config: context.config,
    warnings: context.warnings,
    errors: context.errors,
    context,
  };
}

/**
 * Describe every registry entry with its current value, for the debug panel.
 *
 * Derived steps are executed as they are encountered so that the description of a later
 * section sees the same library and reaction table that an encode pass would see.
 *
 * @param {object} config Configuration object.
 * @returns {Array<{key: string, label: string, group: string, digits: number, value: string}>} Rows.
 */
export function describeConfig(config) {
  const context = createContext('encode');
  context.config = structuredClone(config);
  const rows = [];
  for (const step of REGISTRY) {
    let digits = step.digits ?? 0;
    if (typeof step.digitsOf === 'function') {
      try {
        digits = step.digitsOf(context);
      } catch {
        digits = 0;
      }
    }
    if (step.kind === 'derived') {
      try {
        step.encode(context);
      } catch (error) {
        context.warnings.push(`派生步骤 ${step.key} 执行失败：${error.message}`);
      }
    }
    let value = '';
    try {
      value = step.describe ? step.describe(context) : '';
    } catch (error) {
      value = `读取失败：${error.message}`;
    }
    rows.push({ key: step.key, label: step.label, group: step.group, digits, value });
  }
  return rows;
}

/**
 * Count how many ternary digits a configuration occupies, per entry.
 *
 * @param {object} config Configuration object.
 * @returns {{ total: number, sections: Array<{key: string, label: string, group: string, digits: number}> }} Statistics.
 */
export function measureConfig(config) {
  const context = createContext('encode');
  context.config = structuredClone(config);
  const sections = [];
  let total = 0;
  for (const step of REGISTRY) {
    const produced = step.encode(context) ?? [];
    sections.push({
      key: step.key,
      label: step.label,
      group: step.group,
      digits: produced.length,
    });
    total += produced.length;
  }
  return { total, sections };
}
