/**
 * Element lessons.
 *
 * Chemistry only: every sentence here has to stay true after the board, the configuration and
 * the win condition are deleted. That rule is what separates a lesson from a game manual, and it
 * is why the text never mentions tiles, ratios or countdowns.
 *
 * The entries are keyed by element symbol. C, H and O are the elements the default configurations
 * define; the rest cover elements a configuration or UGC may add later, so the double click never
 * has to fall back to an empty paragraph.
 *
 * Formulas are written the way chemistry writes them - real subscripts, real state symbols - while
 * the tile shows the element count notation. The two notations describe the same composition, and
 * the correspondence is explained once in the panel introduction rather than in every entry.
 *
 * Fields:
 * - name: real chemical name, common aliases included;
 * - category: chemical classification, never a game classification;
 * - summary: one sentence of identity;
 * - structure: bonding and geometry, the reason the substance behaves as it does;
 * - detail: properties, occurrence and use;
 * - pathways: real routes, each with its own conditions;
 * - facts: two to four numbers or rules worth remembering;
 * - hazard: safety and toxicity, null when there is nothing to warn about;
 * - related: real chemical relatives, homologues and isomers.
 */

/** Element lessons, keyed by element symbol. */
export const ELEMENT_LESSONS = Object.freeze({
  C: {
    name: '碳（碳元素 / 碳单质）',
    category: '非金属元素 / 碳单质',
    summary: '能形成四个共价键，因此是有机分子的骨架元素。',
    structure: '碳原子最外层有四个电子，可以形成四个共价键，既能连成无限长的链，也能闭合成环或长出支链，还能形成双键与三键。单质碳有金刚石、石墨、石墨烯、富勒烯等同素异形体。',
    detail: '金刚石中每个碳与四个碳按正四面体排列成键，因此极硬且不导电；石墨中碳按六元环铺成平面层，层间作用力弱，因此柔软、能导电。组成完全相同而性质相反，差别只在成键方式与空间排列。单个游离碳原子在常温下并不单独存在，它要么与其他原子成键，要么聚集成单质。',
    pathways: [
      '烃类不完全燃烧：CH₄ + O₂ →(氧气不足) C + 2H₂O',
      '石墨转变为金刚石：C（石墨） →(约 1500 °C、5 GPa 以上，含催化剂) C（金刚石）',
      '自然来源：石墨矿、金刚石矿，以及煤、石油与生物体中的有机碳',
    ],
    facts: [
      '同素异形体的组成相同，结构与性质可以完全相反。',
      '碳链长度几乎没有上限，这是有机化合物数量远多于无机化合物的原因。',
      '碳的常见氧化态从 −4（甲烷）到 +4（二氧化碳），因此碳既能作还原剂也能作氧化剂。',
    ],
    hazard: null,
    related: ['金刚石与石墨', '一氧化碳', '二氧化碳', '甲烷'],
  },

  H: {
    name: '氢（氢元素 / 氢原子）',
    category: '非金属元素 / 氢单质',
    summary: '最小的元素，通常连在碳或氧上。',
    structure: '氢原子只有一个电子，因此只能形成一个共价键，在分子里总是位于外围。两个氢原子结合成氢分子 H₂，共用一对电子。',
    detail: '氢是宇宙中最丰富的元素，在地球上主要以化合物的形式存在，水、烃类与生物分子里都有它。游离氢原子在常温下会立刻配对或夺取其他原子成键，所以自然界中的氢单质几乎全部是 H₂。',
    pathways: [
      '电解水：2H₂O →(通电) 2H₂↑ + O₂↑',
      '实验室制法：Zn + H₂SO₄ → ZnSO₄ + H₂↑',
      '工业制法：CH₄ + H₂O →(Ni, 700–1000 °C) CO + 3H₂',
    ],
    facts: [
      '氢分子是最轻的分子，密度约为空气的十四分之一。',
      '氢与空气的体积分数在 4% 至 75% 之间混合时遇火会爆炸。',
      '氢燃烧只生成水：2H₂ + O₂ →(点燃) 2H₂O，因此常被称为清洁燃料。',
    ],
    hazard: '极易燃，与空气混合可爆，储存运输需防泄漏与静电。',
    related: ['水', '甲醇', '过氧化氢', '乙烷'],
  },

  O: {
    name: '氧（氧元素 / 氧原子）',
    category: '非金属元素 / 氧单质',
    summary: '地壳中最丰富的元素，也是呼吸作用里接受电子的那一端。',
    structure: '氧原子最外层有六个电子，通常形成两个共价键，也能通过获得两个电子变成氧离子。两个氧原子结合成氧分子 O₂，三个氧原子结合成臭氧 O₃。',
    detail: '氧是地壳中含量最高的元素，也是人体中质量占比最高的元素。它既能与其他元素成键（水、二氧化碳、氧化物），也有 O₂ 与 O₃ 两种单质形式。游离氧原子极不稳定，会立刻与附近的原子或分子结合。',
    pathways: [
      '光合作用：6CO₂ + 6H₂O →(光 / 叶绿素) C₆H₁₂O₆ + 6O₂',
      '实验室制法：2KClO₃ →(MnO₂, Δ) 2KCl + 3O₂↑',
      '工业制法：液化空气分馏（利用 O₂ 与 N₂ 沸点差，约 −183 °C 收 O₂）',
    ],
    facts: [
      'O₂ 占空气体积的约 21%，是空气里唯一支持燃烧的成分。',
      '氧气本身不燃烧，只助燃；铁、镁等金属在纯氧中燃烧比在空气里剧烈得多。',
      '地壳中氧的质量分数约 46%，硅约 28%，两者合计占了大部分岩石。',
    ],
    hazard: '高浓度氧会加速燃烧，油脂与高压氧接触有起火风险。',
    related: ['臭氧', '水', '二氧化碳', '过氧化氢'],
  },

  N: {
    name: '氮（氮元素 / 氮单质）',
    category: '非金属元素 / 氮单质',
    summary: '空气中含量最高的成分，分子里有一个很强的三键。',
    structure: '氮原子最外层有五个电子，通常形成三个共价键。两个氮原子之间形成 N≡N 三键，键能高达 946 kJ/mol，因此氮分子极难发生反应。',
    detail: '氮气占空气体积的约 78%，化学性质很稳定。把它变成可被生物利用的氨需要很高的能量，工业上靠哈伯法合成氨，自然界靠固氮菌与闪电。氮也是蛋白质与核酸的组成元素。',
    pathways: [
      '工业合成氨：N₂ + 3H₂ ⇌(Fe 催化剂, 400–500 °C, 10–30 MPa) 2NH₃',
      '生物固氮：N₂ →(固氮酶, ATP 供能) NH₃',
      '实验室制法：NH₄Cl + NaNO₂ →(Δ) N₂↑ + NaCl + 2H₂O',
    ],
    facts: [
      '空气中氮气约占体积的 78%，氧气约 21%。',
      'N≡N 三键是常见双原子分子里最牢固的键之一。',
      '氨的工业合成使大气中的氮进入化肥，是二十世纪粮食增产的关键。',
    ],
    hazard: '液氮温度极低（−196 °C），直接接触会造成低温灼伤；高压下氮气有窒息风险。',
    related: ['氨', '硝酸', '一氧化氮', '蛋白质'],
  },

  S: {
    name: '硫（硫元素 / 硫单质）',
    category: '非金属元素 / 硫单质',
    summary: '淡黄色固体，能形成多种氧化态与同素异形体。',
    structure: '硫原子最外层有六个电子，常见两个共价键，也有 −2、+4、+6 多种氧化态。斜方硫以 S₈ 环状分子存在，每个硫各连两个硫，环首尾相接。',
    detail: '硫难溶于水，易溶于二硫化碳。加热时它的粘度先降后升，因为 S₈ 环被打开并连成长链。硫是硫酸的原料，也是橡胶硫化、火柴与火药的历史原料。',
    pathways: [
      '工业制硫酸：S + O₂ →(点燃) SO₂，2SO₂ + O₂ ⇌(V₂O₅, 400–500 °C) 2SO₃，SO₃ + H₂O → H₂SO₄',
      '从天然气中回收：2H₂S + SO₂ →(克劳斯法, 催化剂) 3S + 2H₂O',
      '自然来源：火山喷气、黄铁矿 FeS₂',
    ],
    facts: [
      '硫有斜方硫与单斜硫等同素异形体，转变温度约 95.6 °C。',
      '二氧化硫有漂白性与还原性，是酸雨的主要前体之一。',
      '橡胶硫化是用硫把高分子链交联起来，使弹性体不再发粘并提高强度。',
    ],
    hazard: '硫燃烧生成的 SO₂ 刺激呼吸道；硫化氢 H₂S 剧毒且有臭鸡蛋味，高浓度会嗅觉麻痹。',
    related: ['硫化氢', '二氧化硫', '硫酸', '硫单质'],
  },

  P: {
    name: '磷（磷元素 / 磷单质）',
    category: '非金属元素 / 磷单质',
    summary: '生命必需元素，单质有白磷与红磷两种常见形式。',
    structure: '磷原子最外层有五个电子，常形成三个共价键，也能形成 +5 氧化态。白磷由 P₄ 四面体分子构成，键角只有 60°，因此张力极大；红磷是 P₄ 连接成的链状聚合物。',
    detail: '白磷在空气中会自燃，必须保存在水里；红磷稳定得多，用作火柴盒侧面的摩擦层。磷是骨骼、牙齿（羟基磷酸钙）与核酸骨架的必需元素。',
    pathways: [
      '工业制法：2Ca₃(PO₄)₂ + 6SiO₂ + 10C →(电炉, 1400–1500 °C) 6CaSiO₃ + P₄ + 10CO↑',
      '白磷转化为红磷：P₄ →(约 400 °C, 隔绝空气) 红磷',
      '自然来源：磷灰石 Ca₅(PO₄)₃(F, OH)',
    ],
    facts: [
      '白磷的着火点只有约 40 °C，红磷约为 240 °C。',
      '磷在生物体内主要以磷酸酯形式存在，是 ATP 与核酸骨架上的连接点。',
      '磷肥来自磷灰石，与氮、钾并列为三大肥料元素。',
    ],
    hazard: '白磷剧毒且能自燃，皮肤接触会造成深度烧伤。',
    related: ['磷酸', '五氧化二磷', '羟基磷酸钙'],
  },

  Cl: {
    name: '氯（氯元素 / 氯单质）',
    category: '卤族元素 / 氯单质',
    summary: '黄绿色气体，强氧化性，是自来水消毒的主力。',
    structure: '氯原子最外层有七个电子，容易获得一个电子成为氯离子 Cl⁻，也能形成一个共价键。氯分子 Cl₂ 由两个氯原子共用一对电子构成。',
    detail: '氯气是强氧化剂，能与多数金属直接化合，也能与水反应生成次氯酸。它溶于水后的溶液曾长期用于自来水消毒，现在更多使用次氯酸钠或二氧化氯。氯离子则几乎没有氧化性，是海水与体液中的主要阴离子。',
    pathways: [
      '实验室制法：MnO₂ + 4HCl(浓) →(Δ) MnCl₂ + Cl₂↑ + 2H₂O',
      '工业制法（氯碱工业）：2NaCl + 2H₂O →(电解) 2NaOH + H₂↑ + Cl₂↑',
      '自来水消毒：Cl₂ + H₂O ⇌ HCl + HClO',
    ],
    facts: [
      '氯气在常温常压下是黄绿色气体，因此得名（希腊语意为淡绿色）。',
      '次氯酸 HClO 是消毒的活性物种，光照会分解：2HClO →(光照) 2HCl + O₂↑。',
      '人体胃液中的盐酸来自氯离子，浓度约为 0.1 mol/L。',
    ],
    hazard: '氯气剧毒，吸入损伤呼吸道；与有机物混合有生成氯代烃的风险。',
    related: ['盐酸', '次氯酸钠', '氯化钠', '氯化氢'],
  },

  Na: {
    name: '钠（钠元素 / 钠单质）',
    category: '碱金属元素 / 钠单质',
    summary: '极活泼的碱金属，遇水剧烈反应放出氢气。',
    structure: '钠原子最外层只有一个电子，极易失去它成为 Na⁺。金属钠靠金属键结合，因为只有一个价电子，键很弱，所以质地软、熔点低。',
    detail: '钠在空气中很快失去光泽并与氧、水反应，通常保存在煤油中。钠离子在水中是主要的阳离子，与氯离子一起维持体液的渗透压；食盐、纯碱、烧碱都以它为核心。',
    pathways: [
      '工业制法：2NaCl →(熔融电解) 2Na + Cl₂↑',
      '与水反应：2Na + 2H₂O → 2NaOH + H₂↑',
      '与氧反应：4Na + O₂ → 2Na₂O（常温）；点燃时生成 Na₂O₂',
    ],
    facts: [
      '钠的密度约 0.97 g/cm³，比水轻，会浮在水面上反应。',
      '火焰呈黄色是钠的特征光谱，路灯光就是钠灯。',
      '钠与水的反应放热足以熔化钠并点燃放出的氢气。',
    ],
    hazard: '金属钠遇水剧烈燃烧甚至爆炸，须避水避湿保存；严禁直接用手接触。',
    related: ['氯化钠', '氢氧化钠', '碳酸钠', '钠离子'],
  },
});
