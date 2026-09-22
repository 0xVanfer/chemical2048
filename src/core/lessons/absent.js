/**
 * Lessons for compositions that do not exist as molecules.
 *
 * The library enumerates every composition the element limits allow, so most of its entries are
 * combinatorial spill-over: HO3, H8O4, C2H8O2 and hundreds like them. Chemistry has something
 * precise to say about those compositions - why a valence count rules them out, or why the same
 * atoms actually sit there as a loose aggregate of smaller molecules - and that is what this table
 * carries.
 *
 * Only the compositions worth a paragraph of their own are listed here. Everything else gets the
 * generic text built by `absentLesson`, which states the rule instead of repeating it per formula.
 * The "worth a paragraph" set is small on purpose: writing one entry per spill-over composition
 * would be a list, not a lesson.
 *
 * Formulas are written the way chemistry writes them, with subscripts.
 */

/**
 * Authored lessons for the notable non-existent compositions, keyed by element count notation.
 */
export const ABSENT_LESSONS = Object.freeze({
  HO3: {
    name: 'HO₃（无对应稳定分子）',
    category: '不成立的组成 / 过氧物种',
    summary: '把原子凑成一个式子容易，让每个原子都成键合理很难。',
    structure: '氧只形成两个共价键，氢只形成一个。要让一个氢与三个氧都满足价态，就必须出现 O—O—O 的过氧链，而这类链上的中间氧要同时承担两端的键，剩下的未成对电子只能靠极低温或气相条件短暂维持。',
    detail: '过氧物种确实存在，但形式不是 HO₃：氢的两个常见过氧化物是 H₂O₂（过氧化氢）与 H₂O₃（三氧化二氢，极不稳定的瞬时中间体），此外还有 HO₂ 自由基。它们都带着 O—O 单键，因此氧化性远强于水。HO₃ 本身只在气相反应或低温基质里瞬时出现，无法分离出来。',
    pathways: [
      'HO₂ 的来源：H₂ + O₂ →(燃烧或光解) HO₂· + H·',
      'H₂O₃ 的来源：H₂O₂ + O →(低温或紫外光解) H₂O₃，随即分解为 H₂O + O₂',
      'HO₃ 只在气相反应动力学研究与低温基质中被观测到，没有可分离的样品',
    ],
    facts: [
      '价键规则是最先要过的关：碳四价、氧二价、氢一价，凑不出配对电子的式子通常意味着它是自由基而不是分子。',
      '奇电子数的组成一般不是分子，而是自由基，寿命极短。',
      '氧的过氧链 O—O 键能较低（约 140 kJ/mol），因此过氧化物容易分解放出氧气。',
    ],
    hazard: '过氧物种氧化性强，高浓度过氧化物分解放热剧烈，操作需避光避热。',
    related: ['过氧化氢', '臭氧', '氧气', '水'],
  },

  H4O2: {
    name: '水二聚体（H₄O₂）',
    category: '不成立的组成 / 氢键缔合体',
    summary: '四个氢两个氧，正好是两个水分子靠氢键连在一起。',
    structure: '水分子里氧上还有两对孤对电子，可以接受另一个水分子的氢。这样连起来就是 (H₂O)₂，两个水分子之间只有氢键，没有新的共价键，因此不存在一个"真正的" H₄O₂ 分子。',
    detail: '水的许多反常性质都来自氢键网络：沸点比同族氢化物高得多、冰的密度小于水、表面张力大。(H₂O)₂ 这个二聚体是研究氢键强度的经典模型体系，气相中确实能观测到它，但它的两个水分子随时在交换伙伴，不是一个可以装瓶的化合物。',
    pathways: [
      '气相二聚：H₂O + H₂O ⇌(氢键, 约 20 kJ/mol) (H₂O)₂',
      '液态水中同样存在瞬时的二聚体与更大的簇团，寿命只有皮秒量级',
      '反过来写出分子式是没有意义的：2H₂O 只表示两个水分子',
    ],
    facts: [
      '氢键的能量约为共价键的十分之一，因此缔合体在常温下不断生成又断开。',
      '水的摩尔质量是 18 g/mol，而不是 36 g/mol：H₄O₂ 不是它的分子式。',
      '冰里的每个水分子与另外四个水分子形成氢键，因此固体反而比液体疏松。',
    ],
    hazard: null,
    related: ['水', '氢键', '冰'],
  },

  H8O4: {
    name: '水四聚体（H₈O₄）',
    category: '不成立的组成 / 氢键缔合体',
    summary: '与水的二聚体同理：四个水分子连成一个环状簇团，仍然不是分子。',
    structure: '四个水分子可以首尾相接形成近似的四元环，每个水分子既是氢键的给体也是受体。环上的氢可以朝不同方向，因此 (H₂O)₄ 有若干构象，但没有一种能算作独立的化合物。',
    detail: '水簇团 (H₂O)ₙ 的大小和构型是计算化学与大气化学的研究对象：大气中水分子常常三五成群地参与成核。它们的存在说明一件事——看起来越来越多的原子，可能只是在重复同一个结构单元，而不是在形成一个更大的分子。',
    pathways: [
      '气相成簇：4H₂O ⇌(氢键) (H₂O)₄',
      '实验观测：分子束质谱中可以区分 (H₂O)ₙ 的不同尺寸簇团',
      '等效写法：H₈O₄ 与 4H₂O 描述同一堆原子',
    ],
    facts: [
      '(H₂O)ₙ 的簇团在大气成核与云的形成中起作用。',
      '写组成式时应当先约分，再看剩下的部分是否对应一个真实物种：H₈O₄ 约分就是 H₂O。',
      '判断一个组成是否成立，先看它能不能拆成若干个已经有名字的分子。',
    ],
    hazard: null,
    related: ['水', '氢键', '水的二聚体'],
  },

  CH6O: {
    name: 'CH₆O（价键超限）',
    category: '不成立的组成 / 价键超限',
    summary: '甲醇 CH₄O 已经是一个碳能连的最多氢，多出的两个氢无处可放。',
    structure: '碳只有四个价键。CH₄O 里四个键分别是三个 C—H 和一个 C—O，氧上还留着一个氢，已经排满；再加两个氢，碳和氧都没有位置了。',
    detail: '这类组成最容易在凑数时出现，因为只看元素的原子个数、不看它们怎么成键。它的现实对应物是一种加合物：水与甲烷在高压低温下可以形成甲烷水合物（可燃冰），那是甲烷分子被关在水分子构成的笼子里，属于笼形包合物，而不是一个新的分子。',
    pathways: [
      '真正的加合物：CH₄ + nH₂O →(高压低温) 甲烷水合物 CH₄·nH₂O（n 约 5.75）',
      '组成上把 CH₄·H₂O 的原子相加会得到 CH₆O，但写成分子式是错的',
      '自然界：海底与冻土带的可燃冰即甲烷水合物',
    ],
    facts: [
      '碳是四价、氧是二价、氢是一价，成键总数必须刚好用完且不带未成对电子。',
      '加合物与化合物不同：前者靠分子间作用力结合，可以被拆开而不需断键。',
      '可燃冰一立方米可释放约 160 立方米的甲烷气体，是潜在的能源与气候风险。',
    ],
    hazard: null,
    related: ['甲醇', '甲烷', '甲烷水合物'],
  },

  C2H8O2: {
    name: 'C₂H₈O₂（价键超限）',
    category: '不成立的组成 / 价键超限',
    summary: '乙二醇 C₂H₆O₂ 已经是这个骨架能带的氢的上限。',
    structure: '两个碳、两个氧、六个氢正好把价键用完：每个碳连两个氢和一个氧，每个氧再连一个氢，碳氧骨架上的键位已满。再加两个氢，任何原子都没有空位承接。',
    detail: '同一组成的另一个写法是乙二醇的水合物 C₂H₆O₂·H₂O，它属于加合物而不是新分子：乙二醇的两个羟基很容易与水形成氢键，因此吸水性强，敞口放置会不断吸收空气中的水分而变稀。',
    pathways: [
      '真实的加合物：C₂H₆O₂ + H₂O → C₂H₆O₂·H₂O（以氢键结合）',
      '所以"更多氢"在化学里通常意味着带了水，而不是生成了更大的分子',
      '对照：乙二醇的饱和结构已经是 C₂H₆O₂，不存在 C₂H₈O₂',
    ],
    facts: [
      '乙二醇吸水性强，敞口放置会吸收空气中的水分而浓度下降。',
      '把组成式减去水分子的部分，往往就能认出它真正是什么。',
      '同组成不同结构才有意义：C₂H₆O₂ 对应的分子是乙二醇，不是别的骨架。',
    ],
    hazard: null,
    related: ['乙二醇', '水', '乙醇'],
  },
});

/**
 * Build the generic lesson for a composition with no real molecule behind it.
 *
 * The text states the rule instead of listing formulas: valence must add up, an odd electron count
 * usually means a radical, and a composition that decomposes into smaller named molecules is an
 * aggregate rather than a compound. It also names the transient species that do exist in this
 * region, so the entry stays chemistry rather than becoming a game note.
 *
 * @returns {object} Lesson shaped text explaining why the composition is not a substance.
 */
export function absentLesson() {
  return {
    name: '没有稳定对应物的组成',
    category: '价键超限或高度活泼的组成',
    summary: '把原子数量凑成一个式子，不等于化学上有这样一个可以存放的物质。',
    structure: '判断一个组成是否成立，先看价键是否排得满：碳四价、氧二价、氢一价，出现未成对电子说明这不是分子而是自由基。再看这个组成能不能拆成若干已经有名字的小分子。',
    detail: '这类组成通常有三种出路。第一是价键排不满，根本不存在对应的分子。第二是等价于若干简单分子的加和，例如 H₄O₂ 就是两个水分子靠氢键连成的缔合体。第三是化学上确有其物，但它属于反应性极强的物种：自由基（CH₃·、HO₂·）、卡宾（CH₂）、烯酮（CH₂=C=O）这类分子在气相或低温基质中可以检出，工业上也能制取，但它们会迅速与空气、水或彼此反应，通常现制现用，不能像乙醇、乙酸那样盛在瓶里长期存放。',
    pathways: [
      '先约分：把组成写成若干个相同单元的倍数，看剩下的部分是否对应一个已知分子',
      '再数价键：检查每个原子的成键数是否刚好排满，是否留下未成对电子',
      '反应性物种的制取：多在高温、低压的气相中瞬时生成，随即用光谱或质谱当场鉴定，而不是分离提纯后存放',
    ],
    facts: [
      '判断组成的顺序是：先约分，再看价键，最后对照已知物种。',
      '奇电子数的组成通常是自由基，寿命以微秒到秒计。',
      '把水、氢气这类小分子从组成里减掉，剩下的部分往往才是真正的结构骨架。',
    ],
    hazard: '许多反应性物种对空气或水极为敏感，部分有自燃、聚合或爆炸风险，只能在专用装置中处理。',
    related: ['甲基自由基', '卡宾', '烯酮', '过氧化氢'],
  };
}
