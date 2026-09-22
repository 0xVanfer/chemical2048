/**
 * Lessons for the known structures without carbon: hydrogen, oxygen, ozone, water and hydrogen
 * peroxide.
 *
 * These five compositions are the smallest entries of `known-structures.js`, and the only group
 * whose molecules are not built on a carbon skeleton. Their chemistry is bond polarity, hydrogen
 * bonding and oxygen's two common allotropes, which is also the reason they behave so differently
 * from each other despite having almost no atoms.
 *
 * Formulas are written the way chemistry writes them, with subscripts and state symbols.
 */

/** Lessons for the inorganic known structures, keyed by element count notation. */
export const INORGANIC_LESSONS = Object.freeze({
  H2: {
    name: '氢气（H₂）',
    category: '非金属单质 / 双原子分子',
    summary: '最轻的分子，燃烧只生成水。',
    structure: '两个氢原子共用一对电子形成非极性单键，键长 74 pm。分子没有极性，因此分子间只有很弱的色散力，这也是它沸点极低的原因。',
    detail: '氢气无色无味，密度约为空气的十四分之一，扩散极快。它既是燃料也是化工原料：合成氨、甲醇与油脂加氢都要用氢。工业上主要靠天然气重整制取，电解水制"绿氢"的成本取决于电价。',
    pathways: [
      '天然气重整：CH₄ + H₂O →(Ni, 700–1000 °C) CO + 3H₂',
      '水煤气变换：CO + H₂O →(Fe₃O₄–Cr₂O₃, 350–500 °C) CO₂ + H₂',
      '电解水：2H₂O →(通电) 2H₂↑ + O₂↑',
      '实验室制法：Zn + H₂SO₄ → ZnSO₄ + H₂↑',
    ],
    facts: [
      '沸点 −252.9 °C，仅高于氦。',
      '在空气中的爆炸极限是体积分数 4% 至 75%，范围极宽。',
      '燃烧热约为 286 kJ/mol，产物只有水，不产生二氧化碳。',
    ],
    hazard: '极易燃，与空气混合可爆；液氢温度极低，需按压力容器规范操作。',
    related: ['水', '甲醇', '氨', '氘'],
  },

  O2: {
    name: '氧气（O₂）',
    category: '非金属单质 / 双原子分子',
    summary: '空气中的助燃气体，也是需氧生物呼吸链的末端电子受体。',
    structure: '氧分子有两个未成对电子，分布在反键轨道上，因此它表现为双自由基，能被磁场吸引。分子没有极性，沸点很低。',
    detail: '氧占空气体积的约 21%，是空气里唯一支持燃烧的成分。它本身不燃烧，只助燃。生物靠它把有机物完全氧化成二氧化碳和水，把能量交给 ATP；工业上大量用氧的是炼钢与气焊。',
    pathways: [
      '实验室制法：2KClO₃ →(MnO₂, Δ) 2KCl + 3O₂↑；2H₂O₂ →(MnO₂) 2H₂O + O₂↑',
      '工业制法：液化空气分馏，在 −183 °C 附近收集氧',
      '生物来源：光合作用 6CO₂ + 6H₂O →(光 / 叶绿素) C₆H₁₂O₆ + 6O₂',
    ],
    facts: [
      '沸点 −183 °C，比氮气高约 13 °C，工业上就靠这个差值做空分。',
      '氧分子有两个未成对电子，因此液氧能被磁铁吸住。',
      '火星大气中氧气体积分数不足 0.2%，而地球约 21%。',
    ],
    hazard: '富氧环境会大幅加快燃烧速度，油脂与高压氧接触有起火风险。',
    related: ['臭氧', '水', '二氧化碳', '过氧化氢'],
  },

  O3: {
    name: '臭氧（O₃）',
    category: '非金属单质 / 氧的同素异形体',
    summary: '三个氧弯成折线，既是平流层的保护层，也是近地面的污染物。',
    structure: '臭氧分子的三个氧呈折线排列，键角约 117°。中间的氧提供电子形成离域的三中心键，两个 O—O 键长相等，介于单键与双键之间，因此臭氧是极性分子而氧气不是。',
    detail: '臭氧是淡蓝色气体，有刺激性气味，氧化性远强于氧气，能把碘化钾氧化、让有色物质退色。平流层里的臭氧层吸收紫外线，保护地表生物；近地面的臭氧由氮氧化物与挥发性有机物在阳光下反应生成，是光化学烟雾的主要成分。',
    pathways: [
      '平流层生成：O₂ →(紫外线 < 242 nm) 2O，O₂ + O → O₃',
      '臭氧层循环：O₃ →(紫外线 200–310 nm) O₂ + O，吸收的正是这部分紫外线',
      '人工制取：3O₂ →(高压放电) 2O₃，臭氧发生器即此原理',
    ],
    facts: [
      '臭氧用于饮用水消毒，因为它氧化力强且分解后只留下氧气。',
      '氟氯烃在平流层被紫外线分解出氯原子，一个氯原子可以破坏上万个臭氧分子。',
      '近地面臭氧体积分数在夏季晴天午后常升至较高水平，会刺激呼吸道。',
    ],
    hazard: '强氧化剂，吸入刺激呼吸道与眼睛；高浓度下不得长时间暴露。',
    related: ['氧气', '过氧化氢', '氮氧化物'],
  },

  H2O: {
    name: '水（H₂O）',
    category: '化合物 / 极性分子',
    summary: '最常见的化合物，也是唯一能在自然界同时以固液气三态大量存在的物质。',
    structure: '氧原子带两对孤对电子，两个 O—H 键呈约 104.5° 的折线形，因此水是极性分子。每个水分子能提供两个氢键并接受两个氢键，于是可以连成三维氢键网络。',
    detail: '氢键使水的沸点远高于同族氢化物：常温下是液体，而 H₂S 同条件下是气体。氢键还带来几件反常的事：冰的密度比液态水小因此浮在水面，水在 4 °C 时密度最大，表面张力大到能托起昆虫。水是最常用的溶剂，也是无数反应的产物或反应物。',
    pathways: [
      '中和反应：HCl + NaOH → NaCl + H₂O',
      '燃烧：2H₂ + O₂ →(点燃) 2H₂O',
      '生物代谢：呼吸作用与有氧氧化不断生成水',
    ],
    facts: [
      '标准大气压下沸点 100 °C，凝固点 0 °C。',
      '氢键的能量约为 20 kJ/mol，只有共价键的十分之一，因此水在常温下不断重组网络。',
      '水的比热容约 4.18 J/(g·K)，是常见液体里最高的之一，因此海洋能调节气候。',
    ],
    hazard: null,
    related: ['过氧化氢', '冰', '氢键', '水蒸气'],
  },

  H2O2: {
    name: '过氧化氢（H₂O₂）',
    category: '过氧化物 / 氧化剂',
    summary: '比水多一个氧，容易分解放出氧气，是常见的消毒剂成分。',
    structure: '分子里有一个 O—O 单键，两个 O—H 键像一本打开的书一样不在同一平面内。O—O 键能低（约 140 kJ/mol），因此它容易断裂并放出氧气，同时把氧原子交给别的物质。',
    detail: '纯过氧化氢是淡蓝色黏稠液体，能与水互溶。质量分数 3% 的水溶液是医用消毒剂，工业上用于漂白纸浆与纺织物，也用作绿色氧化剂，因为它的还原产物只有水。人体细胞内的过氧化氢酶会把它迅速分解，伤口上冒的白沫就是氧气。',
    pathways: [
      '工业蒽醌法：2-乙基蒽醌 →(催化加氢) 氢蒽醌 →(空气氧化) 生成 H₂O₂ 并回收蒽醌',
      '实验室制法：BaO₂ + H₂SO₄ → BaSO₄↓ + H₂O₂',
      '分解反应：2H₂O₂ →(MnO₂ 或过氧化氢酶) 2H₂O + O₂↑',
    ],
    facts: [
      '医用消毒浓度为质量分数 3%，工业品常为 27.5% 或 35%。',
      '质量分数超过 30% 的溶液与有机物接触可剧烈分解甚至爆炸。',
      '过氧化氢在水溶液中微弱电离，酸性比水略强（pKa 约 11.6）。',
    ],
    hazard: '强氧化性，高浓度溶液灼伤皮肤与眼睛；需避光、低温、用带排气孔的容器保存。',
    related: ['水', '氧气', '臭氧', '蒽醌'],
  },
});
