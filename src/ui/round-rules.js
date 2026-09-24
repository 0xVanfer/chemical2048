/**
 * Rules of the running round.
 *
 * The playing surface offers one entry that explains the round it is playing, because a round is
 * played rather than read: the board shows nothing about the stock it spends, the target it asks for
 * or what happens to a tile that runs out of steps, and a player who wants to know has to be given a
 * place to look. That entry opens a read only panel, which is why it may sit over the board while the
 * settings page may not — it never changes the configuration.
 *
 * The panel is built from the configuration rather than written per level. A round *is* a
 * configuration, so the same facts that make the game decide a move also describe it; a built in
 * level, an imported configuration ID and a hand written one are all described correctly, and adding
 * a level adds no text here. A row is only emitted when the configuration really has something to say
 * about it, so a panel never claims a rule the round does not play.
 */

import { targetAtoms } from '../core/config/index.js?v=f46e7e8335';
import { describeLevelPolicy, levelPolicy, levelPolicyKeyOf } from '../core/reaction-policy.js?v=78377becc8';
import { UNSTABLE_STATUS_POLICIES } from '../core/status-policy.js?v=8b83b16e8a';
import { createWorld, isFiniteWorld } from '../core/world.js?v=ebc0ea5e62';
import { el } from './dom.js?v=a514e99e58';
import { supplyText } from './level-catalog.js?v=a9c8109c5f';

/** Label of the policy that narrows nothing, used to decide whether a restriction is worth a row. */
const UNRESTRICTED_POLICY = 'all';

/**
 * Build the group that explains what the round is played for.
 *
 * @param {object} config Configuration object.
 * @param {object} world World state of the configuration.
 * @returns {{ name: string, rows: Array<{label: string, text: string}> }} Group.
 */
function goalGroup(config, world) {
  if (isFiniteWorld(world)) {
    const need = targetAtoms(world.targetX);
    const total = world.stock.reduce((sum, amount) => sum + amount, 0);
    const rows = [
      { label: '目标', text: `做出 ${world.targetKey} 就是通关；做出比它更深的糖也一样算过关` },
      // The header counts what is left of the supply while this row is the supply the level opens
      // with, so the two are named apart. The figures are counts rather than a multiple, because how
      // much may be lost is the difference between the two numbers and nothing a reader has to work
      // out from a ratio. A hand written configuration can hand out less than the goal costs, in
      // which case saying so is more use than a negative allowance.
      {
        label: '原料总量',
        text: `${supplyText(config)}，共 ${total} 个原子。` + (total - need > 0
          ? `做出目标要用 ${need} 个，多出来的 ${total - need} 个可以浪费。`
          : `做出目标要用 ${need} 个原子，这份原料还差 ${need - total} 个。`),
      },
      { label: '发放', text: '每出现一个方块就扣掉它的原子，扣完不再补' },
      { label: '浪费', text: '方块到点消失，原子跟着一起没了；原子不够做出目标就只能重开' },
    ];
    if (config.spawn?.timing === 'manual') {
      rows.push({ label: '生成', text: '这一局不会自动生成新方块，只能手动放' });
    }
    return { name: '目标与原料', rows };
  }
  return {
    // An endless round is handed its atoms rather than given a supply of them, so the group is named
    // after what it actually holds in each mode.
    name: '目标与生成',
    rows: [
      { label: '目标', text: '做出糖（(CH2O)x 这一串）里的成员，越深越好，没有上限' },
      { label: '生成', text: supplyRule(config, world.elements) },
      // The endless round has no ending at all, which is a rule rather than an omission and is
      // therefore stated where the goal is stated.
      { label: '终点', text: '棋盘占满、或者再也动不了，这一局也不会结束' },
    ],
  };
}

/**
 * Describe where an endless round gets its atoms from.
 *
 * The three cases are the three ways the generation pool can be declared, and only one of them is a
 * ratio; reading a custom sequence as a ratio would describe a round that is not being played.
 *
 * @param {object} config Configuration object.
 * @param {string[]} elements Active element set.
 * @returns {string} One sentence.
 */
function supplyRule(config, elements) {
  if (config.spawn?.timing === 'manual') return '这一局不会自动生成新方块，只能手动放';
  if (config.spawn?.poolMode === 'custom') {
    const size = (config.spawn?.bagSequence ?? []).length;
    return `按这一局自己定的顺序出现，一轮 ${size} 个方块`;
  }
  const ratio = elements
    .map((symbol) => `${symbol} ${config.spawn?.ratio?.[symbol] ?? 0}`)
    .join(' · ');
  return `单原子按 ${ratio} 的比例不断出现，取之不尽`;
}

/**
 * Describe how far back a round can be taken.
 *
 * A finite level keeps no history at all: undoing would hand back the atoms of a tile that ran out of
 * steps, and that loss is the whole difficulty of the mode.
 *
 * @param {object} config Configuration object.
 * @param {object} world World state of the configuration.
 * @returns {string} One sentence.
 */
function undoRule(config, world) {
  if (isFiniteWorld(world)) return '这一局不留撤销历史，撤销按钮不可用';
  const limit = Number(config.system?.undoLimit) || 0;
  return limit > 0 ? `最多可以撤销最近 ${limit} 步` : '这一局不保留撤销历史';
}

/**
 * Build the group that explains how a group of tiles becomes one.
 *
 * The rule is stated as the move resolves it: a run of adjacent cells is summed and judged once, so
 * a player who sees three tiles in a row knows they are one molecule's worth of atoms rather than a
 * chain the game has to walk. Saying it two at a time would describe a round that is not being played.
 *
 * @param {object} config Configuration object.
 * @param {object} world World state of the configuration.
 * @param {object} library Assembled library of the configuration.
 * @returns {{ name: string, rows: Array<{label: string, text: string}> }} Group.
 */
function combineGroup(config, world, library) {
  const rows = [
    { label: '滑动', text: '滑动时所有方块一起往一个方向压实，方向由你选' },
    { label: '合成', text: '压到一起的几块会一次合成一格，出来的东西就是这几块的原子之和' },
    { label: '合成条件', text: '只看这几块加起来能不能成为棋盘上的一种物质，不用管半路怎么走；加起来正好是糖就一定成立' },
    { label: '撤销', text: undoRule(config, world) },
  ];
  const policy = levelPolicyKeyOf(library);
  if (policy === null) {
    // A configuration whose permissions match none of the named policies still restricted something,
    // and saying how much is the only honest answer left.
    rows.push({ label: '合成限制', text: describeLevelPolicy(library) });
  } else if (policy !== UNRESTRICTED_POLICY) {
    const entry = levelPolicy(policy);
    rows.push({ label: '合成限制', text: `${entry.label}：${entry.summary}` });
  }
  return { name: '合成', rows };
}

/**
 * Build the group that explains which substances stay and which expire.
 *
 * A substance the board cannot hold is unstable, and a level may go further and refuse to bring one
 * into being at all — in which case there is no countdown to describe, and saying one would describe
 * a rule that never runs.
 *
 * @param {object} config Configuration object.
 * @param {object} world World state of the configuration.
 * @param {object} library Assembled library of the configuration.
 * @returns {{ name: string, rows: Array<{label: string, text: string}> }} Group.
 */
function stabilityGroup(config, world, library) {
  const key = config.statusPolicy?.otherStatus ?? 'unstable3';
  const tier = UNSTABLE_STATUS_POLICIES.find((entry) => entry.key === key)?.label ?? key;
  const decay = Number(config.countdown?.decayPerStep) || 1;
  // The tier is spelled out as the number of steps it survives rather than as the name of a
  // status: "survives five steps" is what a player watches happen, while the status key is the
  // vocabulary of the configuration. A configuration may hold a raw status code instead of a
  // policy key, in which case there is no number to quote and the countdown is described alone.
  const survives = Number((String(tier).match(/\d+/) ?? [])[0]);
  const countdown = Number.isFinite(survives)
    ? `凑不成分子的方块出现后开始倒计时，能留 ${survives} 步，每走一步少 ${decay}，数到 0 就从棋盘上消失`
    : `凑不成分子的方块出现后开始倒计时，每走一步少 ${decay}，数到 0 就从棋盘上消失`;
  let spill;
  if (levelPolicyKeyOf(library) === 'spillOverUnproducible') {
    spill = '凑不成分子的组合根本合不出来，棋盘上只有真实存在的分子；这一关不会倒计时';
  } else if (key === 'disabled') {
    spill = '凑不成分子的组合不会出现';
  } else {
    spill = countdown;
  }
  return {
    name: '物质与稳定',
    rows: [
      { label: '凑不成分子', text: spill },
      // Every substance the board can hold is stable, not only the elements and the sugar family:
      // naming two of the three groups would describe a rule the round does not play.
      { label: '稳定物质', text: '单原子、糖，以及水、氧气、二氧化碳、甲烷这类真实分子不带倒计时，不会自己消失' },
      {
        label: '可用物质',
        text: `这一局用到 ${world.elements.join(' · ')}，一共 ${library.substances.length} 种物质`,
      },
    ],
  };
}

/**
 * Describe the round that is currently being played.
 *
 * @param {object} config Configuration object of the running round.
 * @param {object} library Assembled library of that configuration.
 * @returns {{ groups: Array<{name: string, rows: Array<object>}> }} Rule groups.
 */
export function roundRules(config, library) {
  const world = createWorld(config, config.library?.elements ?? []);
  return {
    groups: [
      goalGroup(config, world),
      combineGroup(config, world, library),
      stabilityGroup(config, world, library),
    ],
  };
}

/**
 * Render the rules of a round as a definition list per group.
 *
 * @param {{ groups: Array<{name: string, rows: Array<{label: string, text: string}>}> }} rules Rules
 *   from roundRules.
 * @returns {HTMLElement} Block element.
 */
export function rulesBlock(rules) {
  return el('div.rules', {
    children: rules.groups.map((group) => el('section.rules-group', {
      children: [
        el('h3.name', { text: group.name }),
        el('dl.rules-rows', {
          children: group.rows.flatMap((row) => [
            el('dt', { text: row.label }),
            el('dd', { text: row.text }),
          ]),
        }),
      ],
    })),
  });
}
