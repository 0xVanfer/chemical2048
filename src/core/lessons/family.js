/**
 * Sugar ladder lessons.
 *
 * The ladder is the sequence of compositions (CH2O)x. Chemistry writes that series as CnH2nOn,
 * and the first few members are real molecules with their own names: formaldehyde, glycolaldehyde,
 * glyceraldehyde, erythrose, ribose, glucose. Each entry here describes that molecule as
 * chemistry knows it - isomers included, because a composition never identifies a single substance.
 *
 * The entries are keyed by the ladder index x, matching the family index the library computes from
 * the atom counts. Levels deeper than the authored ones still get a lesson, built by
 * `familyLessonFallback`: the series does not stop at six, it only stops being a sugar and becomes
 * an oligosaccharide or a polysaccharide.
 *
 * Formulas are written the way chemistry writes them, with subscripts and real state symbols.
 */

/**
 * Lessons for the first six levels of the ladder, keyed by family index.
 *
 * Level 1 keeps the honest classification: formaldehyde is an aldehyde, not a sugar. The (CH2O)x
 * series is a formal one, and calling every member a sugar would teach the wrong thing on the very
 * first entry.
 */
export const FAMILY_LESSONS = Object.freeze([
  {
    x: 1,
    name: '甲醛（HCHO）',
    category: '醛 / 一碳有机物',
    summary: '最简单的醛，也是 (CH₂O)ₙ 系列的第一个成员。',
    structure: '醛基碳上连着两个氢和一个双键氧，分子是平面三角形。碳氧双键使碳原子带部分正电荷，因此容易被氧化，也容易与含氮亲核试剂加成缩合。甲醛在化学上归为醛，不是糖：糖指多羟基醛或多羟基酮，甲醛没有羟基。',
    detail: '常温下是气体，沸点 −19.5 °C，易溶于水，质量分数 40% 的水溶液叫福尔马林。它容易被氧化成甲酸，也容易与蛋白质的氨基缩合，因此可以固定组织，同时对呼吸道和皮肤有刺激性。室内甲醛主要来自人造板材中脲醛树脂的缓慢释放。',
    pathways: [
      '工业银法：2CH₃OH + O₂ →(Ag, 600 °C) 2HCHO + 2H₂O',
      '工业铁钼法：CH₃OH + ½O₂ →(Fe₂O₃–MoO₃, 300 °C) HCHO + H₂O',
      '自然界：甲烷的光氧化，以及燃烧与生物代谢过程',
    ],
    facts: [
      '福尔马林是甲醛的质量分数 40% 水溶液，医院用来保存标本。',
      '甲醛与蛋白质的氨基缩合，是组织固定的原理。',
      '甲醛属一类致癌物，长期吸入与鼻咽癌风险相关。',
    ],
    hazard: '刺激性气体，属一类致癌物，接触需要通风与防护。',
    related: ['甲酸', '甲醇', '乙醛', '多聚甲醛'],
  },

  {
    x: 2,
    name: '乙醇醛（2-羟基乙醛）',
    category: '醛糖 / 二碳糖',
    summary: '最小的醛糖，比甲醛多一个羟甲基。',
    structure: '分子一端是醛基，另一端是羟甲基，两个碳上的取代基不同，因此它没有对称面。它是结构最简单的醛糖，也是糖类分子里唯一只有两个碳的成员。',
    detail: '乙醇醛是黏稠液体，易溶于水，能还原斐林试剂与托伦试剂，因此属于还原糖。它在地球化学与天体化学里都很受关注：星际云和彗星中被检出过，实验室里让甲醛在碱性条件下缩合（福尔莫斯反应）也能生成它，这被认为是生命前化学里生成糖的一条可能路径。',
    pathways: [
      '甲醛缩合（福尔莫斯反应）：2HCHO →(Ca(OH)₂, 加热) HOCH₂CHO',
      '生物体内：糖类的氧化断裂与过氧化物代谢会产生少量乙醇醛',
      '自然界：星际介质与彗星中已被观测到',
    ],
    facts: [
      '同一个 C₂H₄O₂ 组成还对应乙酸与甲酸甲酯，三者的性质完全不同。',
      '它是还原糖，能让斐林试剂生成砖红色沉淀。',
      '它比葡萄糖活泼得多，容易与蛋白质发生糖化反应。',
    ],
    hazard: null,
    related: ['乙酸', '甲酸甲酯', '甲醛', '甘油醛'],
  },

  {
    x: 3,
    name: '甘油醛（2,3-二羟基丙醛）',
    category: '醛糖 / 丙糖',
    summary: '最小的手性糖，D/L 命名法以它为基准。',
    structure: '三个碳上有两个羟基和一个醛基，中间的碳同时连着四个不同的基团，因此是手性中心，存在 D 型与 L 型两个镜像异构体。费歇尔投影式就是拿它作参照来定义 D/L 构型的。',
    detail: '甘油醛在溶液中主要以水合或二聚形式存在，甜度很低。它是糖代谢里的关键小分子：糖酵解把葡萄糖拆成两半时就要经过它，植物与动物体内都有它的磷酸酯。同一组成 C₃H₆O₃ 还对应乳酸与二羟基丙酮，三者是性质完全不同的分子。',
    pathways: [
      '生物体内：D-甘油醛-3-磷酸由果糖-1,6-二磷酸裂解产生',
      '异构化：CH₂OH—CO—CH₂OH ⇌(碱催化, 经烯二醇中间体) HOCH₂CHOHCHO',
      '实验室制取：由二羟基丙酮经还原，或由甘油的选择性氧化得到',
      '工业上不作为大宗产品生产，多以其磷酸酯参与代谢研究',
    ],
    facts: [
      '它是 D/L 构型命名的基准物质（右旋为 D-甘油醛，左旋为 L-甘油醛）。',
      '同组成的乳酸是 α-羟基酸，属于酸味来源而不是糖。',
      '同一组成的二羟基丙酮是酮糖，与它互为同分异构体。',
    ],
    hazard: null,
    related: ['乳酸', '二羟基丙酮', '乙醇醛', '赤藓糖'],
  },

  {
    x: 4,
    name: '赤藓糖（丁醛糖）',
    category: '醛糖 / 丁糖',
    summary: '四个碳的醛糖，戊糖磷酸途径里的中间体之一。',
    structure: '四个碳上有三个羟基和一个醛基，含两个手性中心，因此丁醛糖共有四种立体异构体，赤藓糖与苏糖各有一对对映体。',
    detail: '赤藓糖在自然界多以赤藓糖-4-磷酸的形式参与代谢，是戊糖磷酸途径中的一环。它的还原产物赤藓糖醇是常见的甜味剂，几乎不被人体代谢，因此热量很低，也不易引起龋齿。',
    pathways: [
      '生物体内：由景天庚酮糖-7-磷酸与甘油醛-3-磷酸在转酮酶作用下生成',
      '降解制取：D-阿拉伯糖 →(伍尔夫降解, 碳链缩短一个碳) D-赤藓糖',
      '实验室制取：由赤藓糖醇经选择性氧化，或由 D-葡萄糖的氧化降解制得',
      '自然界：藻类与部分微生物中可检出游离的赤藓糖',
    ],
    facts: [
      '丁醛糖有四种立体异构体，两个手性中心各给出两个构型。',
      '赤藓糖醇的甜度约为蔗糖的 70%，热量却接近于零。',
      '同一组成的丁酮糖叫赤藓酮糖，与它互为同分异构体。',
    ],
    hazard: null,
    related: ['苏糖', '赤藓糖醇', '甘油醛', '核糖'],
  },

  {
    x: 5,
    name: '核糖（戊醛糖）',
    category: '醛糖 / 戊糖',
    summary: '核酸骨架里的糖，也是 ATP 的组成部分。',
    structure: '五个碳上有四个羟基和一个醛基，在水溶液中主要以五元呋喃环（半缩醛）形式存在。环上的端基羟基朝向不同，得到 α 与 β 两种端基异构体，两者在溶液中可以互变。',
    detail: 'D-核糖是 RNA 的骨架糖，也是 ATP、NAD⁺ 等分子的组成部分；把它的 2 位羟基脱掉就是 2-脱氧核糖，那是 DNA 的骨架。核糖与相关戊糖也是许多风味物质（如核苷酸类鲜味剂）的骨架。',
    pathways: [
      '生物体内：葡萄糖-6-磷酸 + 2NADP⁺ + H₂O →(戊糖磷酸途径氧化阶段) 核酮糖-5-磷酸 + CO₂ + 2NADPH',
      '异构化：核酮糖-5-磷酸 ⇌(磷酸戊糖异构酶) 核糖-5-磷酸',
      '工业制取：以葡萄糖为原料经发酵或酶法转化，再分离得到 D-核糖',
      '自然来源：所有细胞内的 RNA、ATP 与多种辅酶',
    ],
    facts: [
      '同一个 C₅H₁₀O₅ 组成还对应阿拉伯糖、木糖、木酮糖、核酮糖等几种糖。',
      'RNA 用核糖、DNA 用 2-脱氧核糖，这一个氧原子的差别让 DNA 更稳定。',
      '核苷酸里的核糖与碱基通过糖苷键相连，这是核酸链的连接方式。',
    ],
    hazard: null,
    related: ['木糖', '阿拉伯糖', '脱氧核糖', '葡萄糖'],
  },

  {
    x: 6,
    name: '葡萄糖（己醛糖）',
    category: '醛糖 / 己糖 / 多羟基醛',
    summary: '最广为人知的单糖，也是细胞的主要供能物质。',
    structure: '分子里有一个醛基和五个羟基，在水中主要以六元环（半缩醛）形式存在，环上端基羟基朝向不同得到 α 与 β 两种端基异构体。它有四个手性中心，因此异构体数量比戊糖更多。',
    detail: '葡萄糖是还原糖，能让斐林试剂生成砖红色沉淀，也能发生银镜反应。人体把血糖维持在很窄的范围内，靠的是它的多羟基带来的强亲水性与胰岛素等激素的调节；无氧条件下它被分解为乳酸，酵母则把它变成乙醇与二氧化碳。',
    pathways: [
      '光合作用：6CO₂ + 6H₂O →(光 / 叶绿素) C₆H₁₂O₆ + 6O₂',
      '多糖水解：(C₆H₁₀O₅)ₙ + nH₂O →(酸或酶) nC₆H₁₂O₆',
      '工业制糖浆：以淀粉为原料经酶法或酸法糖化，得到葡萄糖浆',
    ],
    facts: [
      '同一个 C₆H₁₂O₆ 组成还对应果糖、半乳糖、甘露糖等，果糖是酮糖。',
      '葡萄糖的甜度约为蔗糖的 0.7 倍，是常见单糖里甜度较低的一种。',
      '它是四个手性中心的分子，理论上有 16 个立体异构体。',
    ],
    hazard: null,
    related: ['果糖', '半乳糖', '麦芽糖', '蔗糖', '淀粉', '纤维素'],
  },
]);

/**
 * Build the lesson of a ladder level deeper than the authored ones.
 *
 * Chemistry does not stop at six carbons: the series continues into heptoses, octoses and then
 * into oligosaccharides and polysaccharides, where the units are joined by glycosidic bonds
 * instead of being a single ring. The text is generic because the members genuinely are generic:
 * beyond seven carbons almost no free monosaccharide is isolated in nature, they appear as
 * phosphate esters inside enzyme catalysed pathways.
 *
 * @returns {object} Lesson shaped text for an unlisted ladder level.
 */
export function familyLessonFallback() {
  return {
    name: '更深的糖',
    category: '单糖 / 寡糖与多糖的边界',
    summary: '碳数继续升高时，(CH₂O)ₙ 这个通式仍然成立，但游离的单糖越来越罕见。',
    structure: '天然存在的单糖大多落在三到七个碳之间：丙糖（甘油醛）、丁糖（赤藓糖）、戊糖（核糖）、己糖（葡萄糖）、庚糖（景天庚酮糖）。碳数再升高，羟基数目随之增加，可成环的方式与立体异构体数量快速膨胀。',
    detail: '碳数越高的糖越倾向于以磷酸酯等衍生物的形式参与代谢，而不是作为游离分子积累。八个碳以上的糖在自然界极少能单独分离出来，多数只在酶催化过程中瞬时出现；再往上，糖就不再以单分子环的形式存在，而是通过糖苷键连成寡糖与多糖，例如蔗糖、麦芽糖、淀粉与纤维素。',
    pathways: [
      '磷酸戊糖途径中的转酮酶反应：景天庚酮糖-7-磷酸 + 甘油醛-3-磷酸 ⇌ 赤藓糖-4-磷酸 + 核糖-5-磷酸',
      '多糖水解：纤维素与淀粉水解都会生成葡萄糖，而不是更深的单糖',
      '实验室合成：以醛糖为原料经基利安尼–费歇尔增碳反应可以逐级延长碳链',
    ],
    facts: [
      '同分异构体数量随碳数迅速增长：己糖的异构体远多于戊糖。',
      '糖的甜度、还原性与成环倾向都由结构决定，通式给不出这些性质。',
      '天然多糖里的重复单元仍以己糖为主，碳数更高的单糖很少大量积累。',
    ],
    hazard: null,
    related: ['葡萄糖', '核糖', '果糖', '淀粉与纤维素'],
  };
}
