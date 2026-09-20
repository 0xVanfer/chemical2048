/**
 * Registry entries: the reaction system.
 *
 * The reaction table is derived twice on purpose. The first derived step builds it from the mode and
 * the atom limits, the section in between stores user generated rules, and the final derived step
 * folds them in and rebuilds the indexes. Rule states are stored last because they are addressed by
 * the canonical rule key the finished table produces.
 */

import { DEFAULT_ELEMENTS, MAX_ELEMENT_COUNT } from '../../../elements.js';
import { addUgcRules, finalizeRules, generateRules } from '../../../reactions.js';
import { exportRuleStates, ruleKeyOf } from '../../assets.js';
import { boolEntry, customEntry, enumEntry, fromTernary, intEntry } from '../../entries.js';
import { REACTION_MODE_TABLE } from '../../options.js';
import { buildUgcReactionItems } from '../collectors.js';
import {
  ELEMENT_DIGIT_COUNT,
  RULE_STATE_DIGITS,
  derivedStep,
  effectiveRuleState,
  packRuleFlags,
  pushInteger,
  sectionStep,
  unpackRuleFlags,
} from '../steps.js';

/** Reaction mode key to index map, kept next to the entries that use it so both stay in sync. */
const REACTION_MODE_INDEX = {
  all: 0,
  targetPriority: 1,
  blockedInterference: 2,
  custom: 3,
};

/** Ordered entries describing which reactions exist and which of them are enabled. */
export const REACTION_ENTRIES = [
  boolEntry({ key: 'reaction.tableEnabled', label: '启用反应表', group: '反应系统', path: 'reaction.tableEnabled', fallback: true }),
  enumEntry({ key: 'reaction.mode', label: '反应表生成模式', group: '反应系统', path: 'reaction.mode', values: REACTION_MODE_TABLE, fallback: 'all' }),
  intEntry({ key: 'reaction.maxProductAtoms', label: '非目标态产物原子数上限', group: '反应系统', path: 'reaction.maxProductAtoms', min: 2, max: MAX_ELEMENT_COUNT, fallback: 6 }),
  intEntry({ key: 'reaction.familyOnlyAtoms', label: '目标态阶梯产物原子数下限', group: '反应系统', path: 'reaction.familyOnlyAtoms', min: 2, max: MAX_ELEMENT_COUNT, fallback: 12 }),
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
];
