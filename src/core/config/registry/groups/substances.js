/**
 * Registry entries: status policy, the library build step, UGC substances and substance states.
 *
 * The build step sits in the middle of this group on purpose. Everything before it decides what the
 * substances are, everything after it decides how they behave, and the library it produces is what
 * the later steps address by index. The two UGC steps follow the same split: a section stores the
 * declarations as count vectors, and the derived step next to it folds them into the library.
 */

import { DEFAULT_ELEMENTS } from '../../../elements.js';
import { formatFormula } from '../../../formula.js';
import { addSubstance, generateLibrary, refreshSubstance } from '../../../library.js';
import { STATUS_POLICIES, UNSTABLE_STATUS_POLICIES } from '../../../status-policy.js';
import { applySubstanceStates } from '../../assets.js';
import { boolEntry, customEntry, enumEntry, fromTernary } from '../../entries.js';
import { buildUgcSubstanceItems } from '../collectors.js';
import {
  ELEMENT_DIGIT_COUNT,
  derivedStep,
  effectiveSubstanceState,
  pushInteger,
  sectionStep,
  SUBSTANCE_STATE_DIGITS,
} from '../steps.js';

/** Ordered entries describing status policy, the library itself and user generated substances. */
export const SUBSTANCE_ENTRIES = [
  enumEntry({ key: 'statusPolicy.singleAtomStatus', label: '单原子默认状态', group: '状态策略', path: 'statusPolicy.singleAtomStatus', values: STATUS_POLICIES, fallback: 'stable' }),
  enumEntry({ key: 'statusPolicy.targetFamilyStatus', label: '目标态默认状态', group: '状态策略', path: 'statusPolicy.targetFamilyStatus', values: STATUS_POLICIES, fallback: 'stable' }),
  enumEntry({ key: 'statusPolicy.knownStructureStatus', label: '已知稳定结构默认状态', group: '状态策略', path: 'statusPolicy.knownStructureStatus', values: STATUS_POLICIES, fallback: 'stable' }),
  enumEntry({ key: 'statusPolicy.otherStatus', label: '无结构物质默认状态', group: '状态策略', path: 'statusPolicy.otherStatus', values: UNSTABLE_STATUS_POLICIES, fallback: 'unstable3' }),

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
        familyMaxX: libraryConfig.familyMaxX,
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
      const elements = context.library?.elements ?? DEFAULT_ELEMENTS;
      const policy = context.config.statusPolicy;
      const digits = [];
      for (const substance of context.library.substances) {
        const state = effectiveSubstanceState(substance, stored[substance.key], policy, elements);
        pushInteger(digits, state.status, 2);
        pushInteger(digits, state.canSpawn ? 1 : 0, 1);
        pushInteger(digits, state.canReact ? 1 : 0, 1);
        pushInteger(digits, state.canBeProduct ? 1 : 0, 1);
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
        refreshSubstance(substance, { status, canSpawn, canReact, canBeProduct }, context.library);
        // The state that is written back is the clamped one, so the stored configuration never
        // claims a status the game does not actually play.
        states[substance.key] = {
          status: substance.status,
          canSpawn,
          canReact,
          canBeProduct,
        };
      }
      context.config.substances = states;
    },
    describe(context) {
      const count = Object.keys(context.config.substances ?? {}).length;
      return `${count} 个物质状态`;
    },
  }),
];
