// 启动闸门的**文案** —— 全局失败出口的三要素与骨架屏的口径。
//
// ⚠️ **文案集中在常量里，不散在 wxml 字面量中。** 理由与本仓库既有的两条纪律一致：
// 文案有唯一事实源，类型层与页面层都不该自己造词。
// 更实际的一条：失败出口的说明句是**定稿逐字**，把它拆进 `<view>` 标签里之后，
// 「有没有照抄」这件事就只能靠眼睛看 —— 而它恰恰是本票验收标准里的一条。

/**
 * 全局失败出口的**说明句** —— 两行，定稿逐字。
 *
 * 定稿形态：
 *
 * > **暂时连不上**<br>请检查网络后重试
 *
 * ⚠️ **四类成因共用这一句话**（网络不通 / `wx.login` 失败 / `8001` / 5xx）。
 * 不写「微信登录失败」这类按成因分叉的措辞 —— 用户对成因无能为力，四句话只是把
 * 同一个死胡同说了四遍。也**不出现错误码**（`8001`、`500` 之类）与「鉴权失败」
 * 这类术语（本票 Acceptance criteria、禁用词表）。
 */
export const FAILURE_TITLE = '暂时连不上'

/** 失败出口说明句的第二行 —— 定稿逐字。 */
export const FAILURE_DETAIL = '请检查网络后重试'

/** 重试按钮 —— 定稿逐字。动作 = 重跑启动链。 */
export const RETRY_LABEL = '重试'

/**
 * 页内业务请求失败的统一说明句 —— **定稿逐字**。
 *
 * ⚠️ spec §1 明确要求「页内失败统一一句『加载失败，请重试』（从柜机页提升为共用常量）」。
 * 柜机页、内容页（计费 / 常见问题）的 GET 失败都用这一句；它只描述「重新试一次」这个
 * 唯一可行动信息，不按成因分叉（网络失败 / 5xx / 未知 key 对用户是同一件事）。
 *
 * ⚠️ 它是**界面文案**，不是内容正文；内容正文只从内容端点来，不进本文件。
 */
export const LOAD_FAILED_DETAIL = '加载失败，请重试'

/**
 * **扫码 → 柜机页**这条链路的两句反馈 —— `utils/scan-locker.ts` 的文案来源。
 *
 * ⚠️ 它们**不在任何一张页面表里**：首页、订单列表、订单详情、等待页四处走的是
 * **同一条链路**（`wx.scanCode` → `resolveLockerCode` → 柜机页），
 * 而「非柜机码」与「扫码失败」是**两句不同的话**（一个说「你扫错了」，
 * 一个说「这次没扫成」）。散在四张表里时，复制粘贴最容易让两条失败路径共用一句 ——
 * 那正是要区分的两件事。⇒ 两句各一个家，四个页面与 `utils/scan-locker.ts` 都引这里。
 *
 * ⚠️ 逐字依据（spec §2）：
 *   • `notLockerCode` —— 「这不是柜机码，请扫柜机上的二维码」；
 *   • `scanFailed` —— 「扫码没成功，请重试」。
 *
 * ⚠️ **相机权限不在这张表里，也不在任何界面里**：`wx.scanCode` 不写 `authSetting`，
 * `wx.getSetting()` 无法区分「未请求」与「被拒绝」，所以任何「请开启相机权限」
 * 都是假归因（spec §2 末段）。将来若真需要，唯一可靠的路是自绘 `<camera>` 扫码页。
 */
export const SCAN_COPY = {
  /** 扫到非柜机码时的提示 —— 逐字；留在原地、可立刻重扫。 */
  notLockerCode: '这不是柜机码，请扫柜机上的二维码',
  /** 扫码失败（取消之外）的提示 —— 逐字；不按成因分叉。 */
  scanFailed: '扫码没成功，请重试',
} as const

/**
 * **确认弹窗的默认按钮** —— 反馈适配层（`utils/feedback.ts`）的兜底文案。
 *
 * ⚠️ 页面有更具体的动作词时（「确认存件」「取消订单」「开始使用」），必须由页面
 * 从 `copy.ts` 传入；这里只兜底最中性的两个词，避免 Vant 默认值成为第二文案源。
 * 确认弹窗的标题 / 说明句永远由调用方传入（不同动作的后果不同，不能有默认值）。
 *
 * ⚠️ 定义位置在**各页面表之前**：`cancel` 是好几张表都要引用的词
 * （资料弹层 / 取件确认弹层 / 重新开门弹窗），它必须先存在。
 */
export const CONFIRM_COPY = {
  confirm: '确认',
  cancel: '取消',
} as const

/**
 * 静态出口三件套 —— 定稿逐字。
 *
 * ⚠️ **「两条路一份内容」**：这里的三个出口与「我的」页的静态出口
 * 是**同一份内容**，不是两份长得像的。将来「我的」页实现时**必须**复用这三个条目，
 * 不得另写一份字面量 —— 否则「计费说明」在两个地方各有一份文案，
 * 改一处漏一处的那天就是两条路分叉的那天。
 *
 * ⚠️ **每一项带一个 `id`，而不是靠 `label` 认人。**
 * 这三条路的**载体不同**：「联系客服」是 `open-type="contact"` 的原生按钮，
 * 另两条是本地内容页。模板若写成 `wx:if="{{ item === '联系客服' }}"`，
 * 就是**拿文案当行为选择器** —— 于是本文件的「文案只有一个家」在这句话上自己破了例，
 * 且一旦有人改了那个词（哪怕只是措辞），客服按钮会**静默退化成**一个点了没反应的
 * `<view>`（既定的做法是不做降级，所以这个退化没有任何兜底）。
 * `id` 让「行为」与「措辞」解耦：改词不动行为，改行为不动词。
 */
export const STATIC_EXITS = [
  { id: 'billing', label: '计费说明' },
  { id: 'faq', label: '常见问题' },
  { id: 'contact', label: '联系客服' },
] as const

/** 静态出口里那一件的形状。 */
export type StaticExit = (typeof STATIC_EXITS)[number]

/** 静态出口的标识 —— 行为选择器用它，**不得**用 `label`（见 `STATIC_EXITS` 的说明）。 */
export type StaticExitId = StaticExit['id']

/**
 * 客服那一件的 id —— 模板据此决定渲染 `open-type="contact"` 的按钮。
 *
 * ⚠️ 它是「只做 `open-type="contact"` 一个按钮」这条裁决在模板里的挂点。
 * 写成常量而不是在 wxml 里比对文字，理由见 `STATIC_EXITS`。
 */
export const CONTACT_EXIT_ID: StaticExitId = 'contact'

/**
 * 骨架屏的形状口径 —— 定稿逐字：
 *
 * > **纯图形占位，无文字。** 形状对照真实版式：列表行 = 色条 + 两行短块 + 状态标签位
 *
 * ⚠️ **不得放「加载中」文字盖住骨架**。所以这里**没有**任何
 * 「加载中」常量 —— 不是漏了，是那一句的正确用法就不该落在骨架屏上。
 *
 * 本常量只登记「骨架屏由几行组成」这一件可判定的事，供页面 `wx:for` 出占位块；
 * 形状与配色归页面 scss（token 走设计变量）。
 */
export const SKELETON_ROW_COUNT = 3

/**
 * **三个列表页的空态** —— 三行**逐字**，`components/empty-state/` 的内容来源。
 *
 * ⚠️ 它们为什么在**这一张表**里、而不是分散在三个页面目录里：三个空态共用一个组件
 * （「空态」是 `components/` 的成员），而组件的 `properties` **不带默认文案**
 * （见 `empty-state.ts` 的裁决 1）—— 于是三组文案必须有**一个共同的来源**交给它。
 * 分散在三个页面里也能跑，但那意味着「空态文案有哪些」这件事在代码里查不到全貌，
 * 而这里恰恰是一张**完整的表**（三行，不多不少）。
 *
 * ⚠️ **`hint` / `actionLabel` 缺省是空串，不是缺失。** 信用分明细的空态
 * 在这张表里**只有标题** —— 别为了「凑齐两行」给它编一句说明或一个按钮。
 * 一句查不到出处的文案就是缺口，该登记而不是自编（文案纪律）。
 *
 * ⚠️ **两个主行动都是「扫码存件」，这是同一个动作，不是两个恰好同名的动作**
 * （同一个动作在全局只能有一个名字）。预约空态**不是**「新建预约」——
 * 已有裁决：创建入口**只在柜机页**（`lockerId` 的唯一来源是扫码），
 * 所以空态的出口**只能是扫码**。两者共用下面同一个常量，正是为了让那条裁决写不出来错。
 */
export const EMPTY_STATES = {
  /** 订单列表空态 —— 逐字（一个空态，不区分「从没下过单」与「清空之后」）。 */
  orders: {
    title: '还没有订单',
    hint: '扫码存件，把东西放进柜子',
    actionLabel: '扫码存件',
  },
  /** 预约列表空态 —— 逐字（出口只能是扫码）。 */
  reservations: {
    title: '还没有预约',
    hint: '到柜机前扫码后可以预约使用时段',
    actionLabel: '扫码存件',
  },
  /** 信用分明细空态 —— 逐字（文案未定，本条是提案）。**只有标题。** */
  scoreLogs: {
    title: '还没有分数变动',
    hint: '',
    actionLabel: '',
  },
} as const satisfies Record<string, { title: string; hint: string; actionLabel: string }>

/**
 * **待付**这一组的文案 —— 订单列表的待付组与首页的提示条共用（#83 / ADR-0004 §4-5）。
 *
 * ⚠️ 词表先行（`GLOSSARY.md`「待付」）：C 端对「已交付、未收 > 0」只有一个说法 ——
 * **待付**。「欠费 / 未付款订单 / 逾期订单」是后端与管理端的词，C 端一句都不用。
 * ⚠️ 「未收」是一个**金额**（`unpaid`），不是一个状态 —— 不得把它当状态渲染出来。
 *
 * ⚠️ 待付是**派生视图，不是生命周期阶段**（后端没有这个状态码）。所以这里没有状态标签、
 * 也没有「待付中」一类的进行时说法：它只是一组订单 + 一个总额。
 */
export const ARREARS_COPY = {
  /**
   * 这一组与金额位上的词 —— 组标题与卡片的金额词**是同一个词**
   * （同一个东西只有一个名字；`ORDER_COPY.unpaidLabel` 按引用取值）。
   */
  term: '待付',

  /**
   * 汇总条 —— 逐字模板「待付 N 笔 · ¥X」。
   *
   * ⚠️ `{count}` 来自 `13.25` 的 `orderCount`、`{amount}` 来自 `formatMoney(totalUnpaid)`；
   * 两个数都是**服务端的事实**，不按已加载的行自己数（待付查询是分页的）。
   * ⚠️ 首页提示条用的是同一句（`HOME_PAGE_COPY.arrearsHint` 按引用取值），
   * 不另写一遍 —— 否则列表与首页会对同一笔债给出两种写法。
   */
  summary: '待付 {count} 笔 · {amount}',

  /** 待付组还有下一页时的底部入口 —— 与进行中那一句同一个句式，**不带数量**。 */
  more: '还有更多待付订单',
} as const

/**
 * **有欠费被服务端拦下**（`5005`）时的文案 —— 下单 / 建预约 / 开始使用三处共用（#85）。
 *
 * ⚠️ 与「受限」（`PROFILE_COPY.restrictedBody`，`5004`）**不是一回事**，两个句子不得混用：
 *   • 受限 = **账号级**状态，暂时什么都不行（存件 / 预约 / 开始使用全部拒绝）；
 *   • 本表 = **单笔校验被拒** —— 只是这一下没通过，去把待付结清就能继续，
 *     而且取件永不被它拦（ADR-0004 §6：钱不挡物，物只挡新单）。
 *
 * ⚠️ 笔数 `{count}` 来自 `13.25` 的 `orderCount`，**只在收到 `5005` 之后**才去取：
 * 前端预查汇总再置灰会让「能不能下单」出现两个真值（过期缓存 ⇒「明明没欠费却点不动」）。
 * ⇒ 汇总取不到时用 `bodyWithoutCount`，**仍然弹窗** —— 拦截已经发生了。
 */
export const ARREARS_GATE_COPY = {
  /**
   * 弹窗正文（带笔数）—— 逐字取自 #85：「你有 N 笔待付，请先结清」。
   *
   * ⚠️ 是 `{count}` 模板：`orderCount` 只由 `13.25` 提供，格式化动作在
   * `utils/arrears-gate.ts` 里做一次（wxml / 页面都不拼这个串）。
   */
  body: '你有 {count} 笔待付，请先结清',

  /**
   * 汇总端点失败 / 笔数不可用（`orderCount <= 0`）时的降级句 —— **不带笔数**。
   *
   * ⚠️ 降级的是**数字**，不是这一步：服务端已经拦下了，不弹窗等于把拒绝藏起来。
   */
  bodyWithoutCount: '你有待付订单，请先结清',

  /**
   * 弹窗主按钮 —— 逐字「去结清」。
   *
   * 去向是订单列表的**待付组**（`utils/order-list-intent.ts` 的内存意图 + `switchTab`）。
   * ⚠️ 不叫「去支付」：C 端对这笔钱的唯一说法是「结清」（`GLOSSARY.md`）。
   */
  settleAction: '去结清',
} as const

/**
 * **信用分明细页**的全部界面文案 —— spec #57 §10。
 *
 * ⚠️ 本表只有失败 / 重试两句：每行的原因来自服务端，变动值与时间由页面格式化；
 * 空态标题在 `EMPTY_STATES.scoreLogs`（且**只有标题**，本表不补说明或按钮）。
 * 不在这里造「暂无更多」之类的尾巴 —— spec 没有这句。
 */
export const SCORE_LOGS_COPY = {
  /** 页内失败句 —— 全站共用（`LOAD_FAILED_DETAIL`）。 */
  loadFailed: LOAD_FAILED_DETAIL,
  /** 页内重试按钮 —— 全站共用（`RETRY_LABEL`）。 */
  retry: RETRY_LABEL,
} as const

/**
 * **首页**的全部用户可见文案 —— spec #57 §2「逐字文案」表里属于首页的那几行。
 *
 * ⚠️ 为什么首页的文案要单独成表：首页是**唯一主行动**的承载页，品牌区、主按钮与
 * 两条扫码反馈都挤在第一屏。把它们散在页面 `data` 与 wxml 里，改一句就要翻三处。
 *
 * ⚠️ **两条扫码反馈不在这张表里**（`notLockerCode` / `scanFailed`）：它们是
 * 「扫码 → 柜机页」这条链路的反馈，首页、订单列表、订单详情、等待页四处共用，
 * 唯一家在 `SCAN_COPY`（链路本身在 `utils/scan-locker.ts`）。
 *
 * ⚠️ 逐字依据（spec §2）：
 *   • `wordmark` / `tagline` / `scanButton` —— 品牌区与主按钮定稿；
 *   • `nearbyEntry` —— 附近入口条「附近柜机」；
 *   • `ordersTitle` —— 分组标题「进行中」；
 *   • `viewAll` —— 「查看全部 N 个」的模板（N 是过滤后的条数）；
 *   • `ordersLoadFailed` / `ordersRetry` —— 订单区页内失败块；
 *   • `refreshFailed` —— 下拉刷新失败 toast。
 */
export const HOME_PAGE_COPY = {
  /** 品牌 wordmark —— 逐字。24px / 600，收敛到 `$font-size-hero`。 */
  wordmark: '智能储物柜',
  /** 品牌 tagline —— 逐字。12px / `$color-text-sub`。 */
  tagline: '扫码存件，随时取走',
  /** 扫码主按钮 —— 逐字；同时是整颗圆形按钮的 `aria-label`。 */
  scanButton: '扫码存件',

  /**
   * 首页附近入口条的唯一一句 —— 逐字「附近柜机」。
   *
   * ⚠️ 入口条**不带距离 / 余位 / 任何动态数据**：它只是一条指路，数据在附近 tab 里。
   * 点击走 `switchTab`，目标取 `NEARBY_PATH`。
   * ⚠️ 它同时是附近页的**页面标题**（`PAGE_TITLES`）—— 一个页面一个名字，不写两遍。
   */
  nearbyEntry: '附近柜机',

  /**
   * 进行中订单区的分组标题 —— 逐字「进行中」。
   *
   * ⚠️ 它也是订单列表那一组的标题（`ORDER_LIST_COPY.activeGroup` 按引用取值）：
   * 同一个分组在首页与列表上不能有两种叫法，所以那个词只有这一个家。
   */
  ordersTitle: '进行中',

  /**
   * 「查看全部」入口 —— 逐字模板「查看全部 {count} 个」。
   *
   * ⚠️ `{count}` 是**过滤后的条数**，不是两次查询 `total` 的合计；模板只在
   * `N > 2` 时渲染。把数字拼进字符串的动作在页面里做，wxml 不写字面量。
   */
  viewAll: '查看全部 {count} 个',

  /**
   * 待付提示条 —— 与订单列表待付组的汇总条**同一句**（按引用取值）。
   *
   * ⚠️ **没有欠费时整条不存在**（ADR-0004 §5）：没有债务的提醒会在第三次被无视，
   * 然后连有债务的那一次也一起被无视。点击进订单列表的待付组。
   */
  arrearsHint: ARREARS_COPY.summary,

  /** 订单区首屏失败标题 —— 逐字「订单加载失败」。 */
  ordersLoadFailed: '订单加载失败',

  /** 订单区首屏失败的重试按钮 —— 与全站失败出口同一个词。 */
  ordersRetry: RETRY_LABEL,

  /** 下拉刷新失败 toast —— 逐字；保留旧卡，不清空。 */
  refreshFailed: '刷新失败，请稍后重试',
} as const

/**
 * **「我的」页的全部用户可见文案** —— spec #57 §9 的逐字表 + 资料编辑弹层。
 *
 * ⚠️ 为什么单列一张表：本页有**四组**互不相干的文案（身份 / 受限 / 信用分 / 两组入口），
 * 外加一个弹层的校验与失败提示。散在页面 `data`、wxml 与提交处理里，改一句要翻三处；
 * 而受限卡的四行是**逐字定稿**（标题 / 正文 / 原因 / 起始时间），
 * 抄错一个标点就是用户拿着它对客服。
 *
 * ⚠️ **手机号、退出登录、账号注销、发票、优惠券都不在这里**，因为它们**不出现**在页面上
 * （spec §9「明确不做」）。一张没有对应界面的文案表，比缺一行更容易骗过 review。
 *
 * ⚠️ 两个模板串（`restrictedReason` / `restrictedSince`）带 `{占位符}`：格式化动作在页面里做。
 * 占位符是**行为记号**，不是用户可见的字；渲染前必须被替换掉。
 */
export const PROFILE_COPY = {
  /** 身份区右侧入口 / 弹层标题 —— 逐字「编辑资料」（同一个动作、同一个词）。 */
  editProfile: '编辑资料',

  /**
   * 昵称为空时的显示名 —— 逐字「微信用户」。
   *
   * ⚠️ 它只是**显示回退**，不是「把昵称写成微信用户」：编辑弹层预填的仍是服务端的
   * 空值，用户不填就保存会被「昵称不能为空」拦住（`13.5` 拒收空串）。
   */
  nicknameFallback: '微信用户',

  /** 受限卡标题 —— 逐字「账号受限」。 */
  restrictedTitle: '账号受限',

  /** 受限卡正文 —— 逐字，**不按成因分叉**（自动 / 人工共用同一段）。 */
  restrictedBody: '暂时不能存件、创建预约或开始使用预约；已有订单仍可正常取件。',

  /** 受限卡原因行 —— 逐字模板「原因：{reason}」；`reason` 为空时整行省略。 */
  restrictedReason: '原因：{reason}',

  /** 受限卡时间行 —— 逐字模板「自 {time} 起」；`time` 用 `formatRestrictionSince` 给出。 */
  restrictedSince: '自 {time} 起',

  /** 受限卡底部客服出口 —— 逐字「如有疑问，请联系客服」；原生 `open-type="contact"`。 */
  restrictedContact: '如有疑问，请联系客服',

  /** 信用分卡标题 —— 逐字「信用分」。 */
  creditTitle: '信用分',

  /** 信用分卡右侧入口 —— 逐字「明细」。 */
  creditDetail: '明细',

  /** 分组标题一 —— 逐字「我的服务」。 */
  servicesTitle: '我的服务',

  /** 分组标题二 —— 逐字「帮助与支持」。 */
  helpTitle: '帮助与支持',

  /** 「我的服务」里唯一一行 —— 逐字「我的预约」。 */
  reservations: '我的预约',

  /** 弹层里的字段标签 —— 逐字「昵称」。 */
  nicknameLabel: '昵称',

  /** 弹层主按钮 —— 逐字「保存」。 */
  save: '保存',

  /** 弹层次按钮 —— 引用共享的取消词（同一个「取消」不写第二遍）。 */
  cancel: CONFIRM_COPY.cancel,

  /** 昵称校验：trim 后为空 —— 逐字「昵称不能为空」。 */
  nicknameEmpty: '昵称不能为空',

  /** 昵称校验：trim 后超过 64 字符 —— 逐字「昵称最多 64 个字符」。 */
  nicknameTooLong: '昵称最多 64 个字符',

  /** 保存失败 —— 逐字「保存失败，请重试」，留在弹层内一行。 */
  saveFailed: '保存失败，请重试',

  /** 头像上传失败 —— 逐字「图片上传失败，请重试」；pending 保留，再点保存即重传。 */
  avatarUploadFailed: '图片上传失败，请重试',

  /** 压缩三轮仍超限 —— 逐字「图片过大，请换一张」；原头像不变、零上传。 */
  avatarTooLarge: '图片过大，请换一张',

  /** 上传限流（`8008`）—— 逐字「操作太频繁，请稍后再试」；不自动重试。 */
  avatarRateLimited: '操作太频繁，请稍后再试',

  /**
   * 块内读取失败 —— 全站共用句（`LOAD_FAILED_DETAIL`），不在这里另造一句。
   *
   * ⚠️ 身份区与信用分**各自**显示这一行：同一次请求失败，但两块各自表述自己的失败，
   * 不让整页塌成一张失败页。
   */
  blockLoadFailed: LOAD_FAILED_DETAIL,
} as const

/**
 * **导航栏**的固定出口文案 —— `navigation-bar` 组件内部使用。
 *
 * ⚠️ 这三句与页面标题不同：它们是**动作 / 出口**的名字，不是页面名。
 * `home` 是栈深 1 时的「首页」出口；`orders` 是「我的订单」出口；`back` 只给
 * 读屏软件（视觉上是返回箭头，没有文字）。三个词都归文案层 —— 组件里不写字面量。
 *
 * ⚠️ `orders` 与 `LOCKER_PAGE_COPY.myOrders` 是**同一句逐字文案**（同一个动作，
 * 全局只有一个名字）。这里单列一份是因为 `navigation-bar` 是**全站**组件，
 * 不该反向依赖柜机页的文案表；两处取值相等由本文件自己保证。
 */
export const NAVIGATION_COPY = {
  home: '首页',
  orders: '我的订单',
  back: '返回',
} as const

/** 空态文案的形状 —— 键见 `EMPTY_STATES`。 */
export type EmptyStateCopy = (typeof EMPTY_STATES)[keyof typeof EMPTY_STATES]

/**
 * 各页自绘导航栏的**标题** —— 一个页面一个，键 = `app.json` 里注册的 `pages` 路径。
 *
 * ⚠️ **为什么标题也要进文案层**（而不是在 wxml 里写 `title="计费说明"`）：
 * 它是**用户可见的字**，而用户可见的每一个字都归文案层。
 * `test/startup/conventions.test.ts` 有一条守卫从本文件**反推**用户可见文案，
 * 任何一句以字面量出现在别处都会被判违规 —— 它在本票的第一版**确实抓到了**
 * 空壳页里写死的「计费说明」/「常见问题」（那两句恰好也是 `STATIC_EXITS` 的 label）。
 * 守卫是对的：这两个词在「静态出口」与「页面标题」两处出现，
 * 若不并到一处，改一处漏一处的那天就是两条路分叉的那天（与 `STATIC_EXITS` 同一理由）。
 *
 * ⚠️ 本表的取值**多数尚未定稿** —— 它们随各页面票一起收敛：
 *   • `pages/index/index` → 「首页」（逐字；#61 起首页不再承载订单列表，
 *     导航栏本身标题留空，见 spec §2）
 *   • `pages/order-list/order-list` → 「订单」（逐字；#66 起订单有独立 tab）
 *   • `pages/profile/profile` → 「我的」（tabBar 逐字）
 *   • `pages/billing-info/billing-info` / `pages/faq/faq` → 复用 `STATIC_EXITS` 的措辞（同一份内容）
 *   • 其余为**页面清单里的归属名**，属过渡措辞 —— 页面票拿到定稿后，改这里一处即可。
 * 把这些**集中**在本表，正是为了让那次修正只发生在一个地方。
 */
export const PAGE_TITLES = {
  'pages/index/index': '首页',
  'pages/order-list/order-list': '订单',
  // ⚠️ 与首页入口条是**同一个名字**（同一个目的地只有一个叫法），按引用取值。
  'pages/nearby/nearby': HOME_PAGE_COPY.nearbyEntry,
  'pages/profile/profile': '我的',
  'pages/locker/locker': '储物柜',
  'pages/order-detail/order-detail': '订单详情',
  'pages/waiting/waiting': '等待关门',
  // ⚠️ 与「我的」页那一行是**同一个名字**，按引用取值。
  'pages/reservation-list/reservation-list': PROFILE_COPY.reservations,
  'pages/reservation-create/reservation-create': '预约存件',
  'pages/score-logs/score-logs': '信用分明细',
  'pages/billing-info/billing-info': '计费说明',
  'pages/faq/faq': '常见问题',
} as const satisfies Record<string, string>

/** `app.json` 里注册的页面路径 —— `PAGE_TITLES` 的键。 */
export type PagePath = keyof typeof PAGE_TITLES

/**
 * 订单列表的页面路径 —— **`wx.switchTab` 的目标**。
 *
 * 设计要求：订单有独立 tab（首页 / 订单 / 我的），柜机页顶部的「我的订单」出口
 * 与等待页 / 详情的回列表出口都**走 `wx.switchTab` 到这个 tab**。
 * 而柜机页是**冷启动、栈深 1 的非 tab 页**（通道 A：系统返回 = 直接退回微信、
 * 底部 tabBar 不显示）⇒ 这是屏幕上**唯一**通往订单列表的可见路径。
 *
 * ⚠️ **为什么不就地在 `navigation-bar` 里写 `'/pages/order-list/order-list'` 字面量**：
 * `wx.switchTab` 的 url **必须**是 `app.json` 的 `tabBar.list[].pagePath` 之一，
 * 差一个字符就是**静默失败**（不跳转、不报错、按钮继续点不动 —— 与它要修的那个死按钮
 * 是同一个症状）。那个路径在 `app.json`（原生配置，引不到 TS）、`PAGE_TITLES` 的键
 * 与调用点三处各有一份。集中到这里，`test/startup/conventions.test.ts` 有一条守卫
 * 读 `app.json` 断言本常量**确实是 tabBar 的一项** —— 那次比对是唯一的兜底。
 */
export const ORDER_LIST_PATH: PagePath = 'pages/order-list/order-list'

/**
 * **附近柜机 tab 的页面路径** —— 首页入口条与附近页自身的 `switchTab` 目标。
 *
 * ⚠️ 与 `ORDER_LIST_PATH` 同理：`wx.switchTab` 的 url 必须是 `app.json` 的
 * `tabBar.list[].pagePath` 之一，写错一个字符就是静默失败。`NEARBY_PATH`
 * 与 `PAGE_TITLES` 的键、`app.json` 的注册表由守卫扣在一起。
 */
export const NEARBY_PATH: PagePath = 'pages/nearby/nearby'

/**
 * **附近柜机页**的全部用户可见文案 —— spec #57 §8 的逐字表 + 数据质量口径。
 *
 * ⚠️ 搜索提示带 `{city}` 占位符、列表头带 `{count}`、无结果标题带 `{keyword}`、
 * 柜机折叠带 `{count}`：这些是**模板**，页面替换后才上屏。
 *
 * ⚠️ 本表**没有** `lockerId` / 柜机码 / 下单 / 预约 / 查看柜机等任何写动作的字。
 * 站点卡唯一动作是「导航」，导航目标由经纬度决定，不需要任何柜机标识。
 *
 * ⚠️ 四档余位只写档名与数量：`cellLabels` 是「小 / 中 / 大 / 特大」，
 * 不写尺寸、不写示例物品（后端没有尺寸字段）。
 */
export const NEARBY_COPY = {
  /** 页内失败句 / 重试按钮 —— 与全站共用。 */
  loadFailed: LOAD_FAILED_DETAIL,
  retry: RETRY_LABEL,
  networkTitle: FAILURE_TITLE,
  networkDetail: FAILURE_DETAIL,

  /** 搜索框占位符 —— 逐字。 */
  searchPlaceholder: '搜索站点名称或地址',
  /** 搜索提示 —— 模板；城市取自当前选择。 */
  searchHint: '在{city}搜索「嘉里」',
  /** 搜索提交按钮 —— 只描述动作。 */
  searchAction: '搜索',
  /** 搜索清除按钮的读屏文案（视觉上是一个 × 图标）。 */
  clearSearch: '清除搜索',

  /** 未定位横幅 —— 逐字两行。 */
  locationBanner: '未定位 · 按站点名排序',
  enableLocation: '开启定位',

  /**
   * 地图失败提示行 —— 逐字（spec §8「地图失败」）。
   *
   * ⚠️ 只说明「列表仍可用」，不出现错误码 / 网络归因：地图瓦片加载失败与同层渲染
   * 失败在客户端看起来是同一件事，用户能做的动作也只有「重试」。
   */
  mapFailTitle: '地图没加载出来',
  mapFailHint: '站点列表仍可用',

  /** 全屏地图的入口 / 退出 —— 同一屏的次级状态，不是新页面。 */
  mapFullscreen: '全屏地图',
  mapExit: '收起',

  /** 列表头 —— 模板；N 只在这里出现。 */
  listHeader: '附近 {count} 个站点 · 按可用状态、距离排序',

  /** 附近为空（3 km 无站点）—— 逐字。 */
  emptyTitle: '附近 3 公里内没有柜机',
  emptyHint: '可以扩大范围，或换个城市看看',
  expandRadius: '扩大到 10 公里',
  switchCity: '切换城市',

  /** 搜索无结果 —— 标题带关键词，说明句逐字。 */
  noResultTitle: '没有找到「{keyword}」',
  noResultHint: '换个关键词，或切换到其他城市试试',

  /** 城市选择器 —— 逐字；取消复用全局按钮词。 */
  cityPickerTitle: '选择城市',
  cityPickerCancel: CONFIRM_COPY.cancel,

  /** 站点卡可用状态标签 —— 1 / 2 / 3 的固定映射。 */
  statusAvailable: '可存件',
  statusFull: '已满',
  statusUnavailable: '暂不可用',

  /** 四档档名 —— 只写档名，不写尺寸。 */
  cellLabels: {
    small: '小',
    medium: '中',
    large: '大',
    extraLarge: '特大',
  },

  /** 卡内柜机位置区 —— 标签 / 折叠句（模板）/ 唯一动作 / 只读说明。 */
  lockerPositionLabel: '柜机位置',
  lockerMore: '共 {count} 台',
  navigate: '导航',
  footer: '只读信息 · 存件请扫柜机码',

  /** 距离格式 —— 服务端只给整数米，单位与小数位是文案层的事。 */
  distanceMeters: '{value} m',
  distanceKilometers: '{value} km',
} as const

/**
 * **订单状态标签** —— 订单列表与订单详情共用的一张表（spec §6「状态标签」）。
 *
 * ⚠️ **九个标签逐字定稿，一个都不能改**：列表卡与详情页的状态摘要必须说同一句话。
 * 后端枚举名不上屏（「强制结束」只存在于管理端）；`4` 闭单不写「已超时」。
 *
 * ⚠️ 键是**状态语义**，不是后端数字码。数字码 → 语义的判定（`startAt` / `endAt`
 * 参与）只有一处：`utils/order-status.ts`。这样列表与详情不会各写一遍
 * 「`4` 且 `endAt` 有值算超时结束」这种分叉。
 *
 * ⚠️ 色档不在这张表里 —— 它是样式决策，与文案同住在 `utils/order-status.ts`
 * （`ok` / `warn` / `muted` 直接对应 `tone-chip` 的三个档）。
 */
export const ORDER_STATUS_LABELS = {
  pendingPayment: '待支付',
  waitingDrop: '待存入',
  stored: '已存入',
  timeout: '已超时',
  timeoutEnd: '超时结束',
  completed: '已完成',
  ended: '已结束',
  refunded: '已退款',
  cancelled: '已取消',
} as const

/** 状态语义键 —— `ORDER_STATUS_LABELS` 的键。 */
export type OrderStatusKey = keyof typeof ORDER_STATUS_LABELS

/**
 * 订单时间行的「存入」前缀 —— 列表在途行与详情时间轴的 `OPENED` 是**同一个词**。
 *
 * ⚠️ 它不是新文案，而是那个词唯一的家：`utils/datetime.ts` 的
 * `formatOrderTimeInProgress()` 与 `ORDER_COPY.timeline.OPENED` 都从这里取。
 * 两处各写一个「存入」时，文案守卫会把 `datetime.ts` 里的字面量判成违规 ——
 * 那不是误报，它正是「同一个词有两个家」的证据。
 */
export const STORED_TIME_PREFIX = '存入'

/**
 * 相对今天的日期前缀 —— 逐字「今天」。
 *
 * ⚠️ 首页进行中卡的存入时间按「今天 HH:mm / MM-DD HH:mm / YYYY-MM-DD HH:mm」三档
 * 显示（spec §2 / §14.3）；预约创建页的日期上下文也用同一个词。两处各写一个
 * 「今天」时，文案守卫会把 `datetime.ts` 里的字面量判成违规 —— 它不是误报，
 * 而是「同一个词有两个家」的证据。
 */
export const TODAY_LABEL = '今天'

/**
 * 订单列表「未存入」行的时间位文案 —— 逐字「关好柜门才算存入」。
 *
 * ⚠️ 它原本写在 `utils/datetime.ts` 的 `formatNotYetStored()` 里。`#64` 把
 * 「存入」收进文案层（时间轴 `OPENED` 与列表前缀共用）之后，这条守卫第一次
 * 照到了它：那句话里含「存入」，却不在 `copy.ts` —— 正是「同一个词两个家」。
 * ⇒ 它从此归文案层，`datetime.ts` 只负责按状态选函数。
 */
export const NOT_YET_STORED_HINT = '关好柜门才算存入'

/**
 * **取消未开门订单**的文案 —— 等待页与订单详情页**同一套**（spec §4 / §7）。
 *
 * ⚠️ 同一个动作在全局只能有一个名字：两页各自写一份「取消这单？」「再想想」
 * 就是两套文案的开始，而这两页取消的是**同一件事**（`13.10`）。
 * 等待页的取消字段直接引用本表，详情页也引用本表 —— 改一处两页一起变。
 *
 * ⚠️ `rejected` 是契约逐字（`13.10` 的 `3002`）：
 * 「柜门已开启，请放入物品后关门，或联系客服」。
 */
export const ORDER_CANCEL_COPY = {
  title: '取消这单？',
  message: '取消后格口会释放，不会产生费用。',
  dismiss: '再想想',
  action: '取消订单',
  success: '订单已取消',
  rejected: '柜门已开启，请放入物品后关门，或联系客服',
} as const

/**
 * 通用的「没收到结果」提示 —— 取消订单（详情页）与重新开门（等待页）失败共用。
 *
 * ⚠️ 两处说的都是同一件事：**请求发出去了，但没拿到结果**，所以既不能承诺动作发生、
 * 也不能说成「失败」。同一句话不各写一份，改一处两处一起变。
 */
export const NO_RESULT_COPY = '没收到结果，请稍后重试'

/**
 * 四档全满那一句 —— 底栏第一行与预约入口的置灰原因**说的都是它**。
 *
 * ⚠️ 同一个事实在两处出现时，第二处必须按引用取值：各写一遍的后果是
 * 改了一处漏了另一处，界面上出现两种说法（「暂无可存格口」/「没有空位」）。
 */
const ALL_SOLD_OUT_HINT = '暂无可存格口'

/**
 * **柜机页**的全部文案 —— 动作词表、失败与重试表，以及柜机页专有文案。
 *
 * ⚠️ **本表没有任何自编字符串**：票面验收逐字要求「文案逐条有据可查，
 * **无自编字符串**」。因此每一项的注释里都写明了依据，
 * **改这里的任何一个字都必须先确认定稿口径**。
 *
 * ⚠️ 为什么集中成一张表而不是散在页面与 wxml 里：与 `FAILURE_*` / `EMPTY_STATES`
 * 同一条纪律（用户可见的每一个字都归文案层）。页面上有
 * **四种非正常进入**、每种都有标题 + 说明 + 出口，散着写必然出现同一句话的两个版本。
 */
export const LOCKER_PAGE_COPY = {
  /**
   * 四档中文档名 —— **数字码 ↔ 中文名的唯一取值来源**。
   *
   * ⚠️⚠️ 键是后端的**数字码**（`13.7` 请求体 `cellType: 1|2|3|4`），不是字符串枚举。
   * 旧三档的 `SMALL` / `MEDIUM` / `LARGE` 已按 spec §3 删除：后端契约里
   * 格口类型就是数字码，`13.6` 的 `cellAvailability` 阶名只是另一套小写键。
   * 三者的对应关系收在柜机页的 `CELL_TYPES` 一张表里 —— 本表只负责
   * 「数字码 → 用户看到的字」，不承担余位键映射。
   *
   * 定稿原文：小格口 / 中格口 / 大格口 / 特大格口。
   */
  cellTypeLabels: {
    1: '小格口',
    2: '中格口',
    3: '大格口',
    4: '特大格口',
  },

  /**
   * 余位文案 —— **逐字**「余 N 个」。
   *
   * ⚠️ 这里是 `{count}` 模板而不是拼好的字符串：格口卡与底栏两处都要显示余位，
   * 各写一遍 `'余 ' + n + ' 个'` 就会在两处产生两种空格 / 标点。
   * 模板只有一个家，格式化动作在页面 / 组件里做。
   */
  remaining: '余 {count} 个',

  /** 售罄卡内的状态字 —— **逐字**「已满」。 */
  soldOut: '已满',

  /** 柜机离线时卡内的状态字 —— **逐字**「不可用」。 */
  unavailable: '不可用',

  /** 站点信息区的离线 pill —— **逐字**「离线」。 */
  offlinePill: '离线',

  /** 未选中底栏第一行 —— **逐字**「请选择格口」。 */
  chooseCell: '请选择格口',

  /** 未选中底栏第二行 —— **逐字**「四档均可存」。 */
  allCellsAvailable: '四档均可存',

  /** 选中底栏第一行 —— 逐字形态「已选 {档名}」。 */
  selectedCell: '已选 {label}',

  /** 主 CTA —— **逐字**「立即存件」。 */
  cta: '立即存件',

  /** 确认弹层标题 —— **逐字**「确认存件」。 */
  confirmTitle: '确认存件',

  /** 确认弹层里站点一行的标签（弹层要展示站点 / 档位 / 余位）。 */
  confirmSiteLabel: '站点',

  /** 确认弹层里档位一行的标签。 */
  confirmCellLabel: '档位',

  /** 确认弹层里余位一行的标签。 */
  confirmRemainingLabel: '余位',

  /** 确认按钮 —— **逐字**「确认存件」。 */
  confirmAction: '确认存件',

  /** 取消按钮 —— **逐字**「取消」，引用共享词。 */
  cancel: CONFIRM_COPY.cancel,

  /** 提交中 —— **逐字**「正在下单…」。 */
  submitting: '正在下单…',

  /** 提交失败 —— **逐字**「下单失败，请重试」。 */
  submitFailed: '下单失败，请重试',

  /** 加载中底栏第一行 —— **逐字**「正在获取柜机信息」。 */
  loadingBarTitle: '正在获取柜机信息',

  /** 加载中底栏第二行 —— **逐字**「请稍候」。 */
  loadingBarHint: '请稍候',

  /** 加载失败底栏第一行 —— **逐字**「柜机信息未加载」。 */
  loadFailedBarTitle: '柜机信息未加载',

  /** 加载失败底栏第二行 —— **逐字**「重试后再选择格口」。 */
  loadFailedBarHint: '重试后再选择格口',

  /**
   * `13.6` **加载失败**（非 `1002`）的页内说明 —— 与全站共用同一句
   * （`LOAD_FAILED_DETAIL`），柜机页与内容页不各写一份。
   */
  loadFailedDetail: LOAD_FAILED_DETAIL,

  /** 四档全满时的底栏第一行 —— **逐字**「暂无可存格口」。 */
  allSoldOutBarTitle: ALL_SOLD_OUT_HINT,

  /** 四档全满时的底栏第二行 —— **逐字**「可以换一台柜机」。 */
  allSoldOutBarHint: '可以换一台柜机',

  /** 预约入口在四档全满时的置灰原因 —— 与底栏第一行**同一句**（同一个事实两处出现），按引用取值。 */
  allSoldOutReserveReason: ALL_SOLD_OUT_HINT,

  /** 柜机离线时的底栏第一行 —— **逐字**「柜机暂不可用」。 */
  offlineBarTitle: '柜机暂不可用',

  /** 柜机离线时的底栏第二行 —— **逐字**「可以换一台或稍后再试」。 */
  offlineBarHint: '可以换一台或稍后再试',

  /**
   * 柜机不可用的置灰原因 —— **逐字**，同时是 `13.7` → `4004` 的就地解释。
   *
   * ⚠️⚠️ **它是「正常响应」的呈现，不是错误**：`online = false` 是服务端
   * 明确回显的正常数据。⇒ 它**必须是页面内的一行说明**，不得做成弹窗 / toast。
   */
  lockerUnavailableReason: '这台柜机暂时不可用，可以换一台或稍后再试',

  /**
   * 某档余位为 0 的原因 —— **逐字**「该规格已满」。
   *
   * 同时是 `13.7` → `8002` 的就地解释（服务端的准入失败与页面上的置灰原因
   * 说的是同一件事，两处措辞必须一致）。
   */
  cellTypeFullReason: '该规格已满',

  /** 事实行一 —— **逐字**「具体格口由柜机分配」。 */
  factCellAssigned: '具体格口由柜机分配',

  /** 事实行二 —— **逐字**「费用在取件时结算，现在不用付款」。 */
  factPaymentLater: '费用在取件时结算，现在不用付款',

  /**
   * 预约入口 —— **逐字**「预约」。
   *
   * 它是**预约创建的唯一切入点**：`lockerId` 的唯一来源是本页的 `13.6`。
   */
  reserve: '预约',

  /** 入口失效页的「我的订单」出口 —— 与导航栏同一句（同一个动作）。 */
  myOrders: '我的订单',

  /** 入口失效页的「重新扫码」出口 —— **逐字**。 */
  rescan: '重新扫码',

  /** 入口失效页标题 —— **逐字**「这个码没用」。 */
  unusableCodeTitle: '这个码没用',

  /** 入口失效页说明 —— 提案，明确用户的动作而不是机制。 */
  unusableCodeDetail: '请用微信扫柜机上的二维码',

  /** `13.6` → `1002` 的标题 —— **逐字**「这个码可能来自旧贴纸」。 */
  staleStickerTitle: '这个码可能来自旧贴纸',

  /** `13.6` → `1002` 的说明 —— **逐字**。 */
  staleStickerDetail: '柜机码已经找不到了，可以扫柜机上现在的码，或联系客服',
} as const

// ⚠️ 这里原来还有一个 `cellAvailabilitySeparator: ''` —— 一个**从未被引用过的空串**，
// 带 10 行解释它「为什么是空的」。review 按「找不到契约依据的字段不写」这条纪律
// （「宁可缺，不可编」）判它违规，已删。
//
// 这条值得记一笔，因为它是一种**很会伪装的** Speculative Generality：那段注释读起来
// 像是在**遵守**同一条纪律（「不写一个字面量」），实际做的却是它的**反面** ——
// 为一个契约根本没提的位置造了一个字段，并给它编了一套理由。
// ⇒ 「查不到出处就不写」的正确落地是**不写**，不是**写一个空的并解释它为什么空**。
// 版面分隔符本来就不需要是个常量：需要时在 wxml 里排就是了。

/**
 * **预约状态标签** —— 预约列表的五种显示态（spec #57 §10）。
 *
 * ⚠️ **五个标签逐字定稿，一个都不能改**：`PENDING` 待使用 / `USED` 已使用 /
 * `CANCELLED` 已取消 / `NOSHOW` 已爽约 / `EXPIRED` 已失效。
 *
 * ⚠️ 键是**状态语义**，不是后端数字码 —— 数字码 → 语义的唯一判定在
 * `utils/reservation-status.ts`。这样列表与将来的任何消费方不会各写一遍
 * 「`1` 是待使用」这种映射。
 *
 * ⚠️ 色档不在这张表里：`PENDING` 正常（ok）/ `NOSHOW` 危险（danger）/
 * 其余中性（muted），与标签同住在 `utils/reservation-status.ts`。
 */
export const RESERVATION_STATUS_LABELS = {
  pending: '待使用',
  used: '已使用',
  cancelled: '已取消',
  noshow: '已爽约',
  expired: '已失效',
} as const

/** 预约状态语义键 —— `RESERVATION_STATUS_LABELS` 的键。 */
export type ReservationStatusKey = keyof typeof RESERVATION_STATUS_LABELS

/**
 * **我的预约页**的全部用户可见文案 —— spec #57 §10。
 *
 * ⚠️ 两个二次确认是**逐字定稿**：标题 / 说明 / 两个按钮都必须与 spec 一致。
 * 说明句里「预约不可恢复」是事实（`13.15` 转单不可逆、`13.14` 释放格口后不可回退），
 * 不是吓唬话术。
 *
 * ⚠️ `windowRejected` 是 `6202`（窗口外 / 状态已变）在**动作点**的唯一说法：
 * **不写分钟数、不置灰、不倒计时**。使用窗口的两个端点（`holdMinutes` /
 * `noShowMinutes`）不在 C 端契约里，客户端算不出来 —— 任何「还有 N 分钟」都是编的。
 *
 * ⚠️ 爽约与失效**分开讲**：`NOSHOW` 是用户没去（已扣信用分），`EXPIRED` 是柜机故障
 * （不扣信用分）。两者混用会让用户去查一个根本没被扣过的信用分，或者以为自己爽约了。
 *
 * ⚠️ 本表**没有预约单号 / 订单 ID / 分钟数 / 扣分数**：这些要么对用户无意义，
 * 要么 C 端根本拿不到。
 */
export const RESERVATION_LIST_COPY = {
  /** 分组标题一 —— 逐字「待使用」（与状态标签同一个词，引用它）。 */
  groupPending: RESERVATION_STATUS_LABELS.pending,
  /** 分组标题二 —— 逐字「已结束」。 */
  groupEnded: '已结束',
  /** 五种状态标签 —— 与全局表同一份。 */
  statusLabels: RESERVATION_STATUS_LABELS,

  /** 待使用行的主行动 —— 逐字「开始使用」。 */
  startAction: '开始使用',
  /** 待使用行的次行动 —— 逐字「取消预约」。 */
  cancelAction: '取消预约',
  /** 已使用且有订单时的入口 —— 逐字「查看订单」。 */
  viewOrderAction: '查看订单',

  /** 开始使用二次确认 · 标题 —— 逐字。 */
  startTitle: '开始使用？',
  /** 开始使用二次确认 · 说明 —— 逐字。 */
  startMessage: '开始使用后会生成存件订单，柜门将打开；预约不可恢复。',
  /** 开始使用二次确认 · 取消按钮 —— 逐字「取消」。 */
  startDismiss: CONFIRM_COPY.cancel,
  /** 开始使用二次确认 · 确认按钮 —— 逐字「开始使用」。 */
  startConfirm: '开始使用',

  /** 取消预约二次确认 · 标题 —— 逐字。 */
  cancelTitle: '取消预约？',
  /** 取消预约二次确认 · 说明 —— 逐字。 */
  cancelMessage: '取消后格口会被释放，预约不可恢复。',
  /** 取消预约二次确认 · 取消按钮 —— 逐字「再想想」。 */
  cancelDismiss: '再想想',
  /** 取消预约二次确认 · 确认按钮 —— 逐字「取消预约」。 */
  cancelConfirm: '取消预约',

  /**
   * `6202` 的动作点提示 —— 逐字。
   *
   * ⚠️ 只陈述「现在不行、时段前后再试」，不猜窗口端点、不给倒计时。
   */
  windowRejected: '现在还不能开始使用，请在预约时段前后再试',

  /** `NOSHOW` 卡内说明 —— 逐字；用户责任，已扣分。 */
  noshowNote: '爽约，已扣信用分',
  /** `EXPIRED` 卡内说明 —— 逐字；柜机责任，不扣分。 */
  expiredNote: '柜机故障，预约已失效，不扣信用分',

  /** 转单 `4004` —— 格口已分配给这个预约，换不了，只能联系客服。 */
  lockerUnavailable: '预约的柜机暂时不可用，请联系客服',

  /** 页内失败句 —— 全站共用（`LOAD_FAILED_DETAIL`）。 */
  loadFailed: LOAD_FAILED_DETAIL,
  /** 页内重试按钮 —— 全站共用（`RETRY_LABEL`）。 */
  retry: RETRY_LABEL,
  /** 其他动作失败的兜底（服务端没给 message 时）—— 不承诺动作发生过。 */
  actionFailed: NO_RESULT_COPY,
} as const

/**
 * **预约创建页**的全部用户可见文案 —— spec #57 §10（结构级）+ 契约 `13.12`。
 *
 * ⚠️ 本页只让用户回答两个他能答的问题：**什么时候开始** + **什么时候结束** ——
 * 这正是 `13.12` 的两个字段（`planStartAt` / `planEndAt`）。早先那版让用户选
 * 「30 分钟档位 + 1/2/4/8 小时时长」，两个形态都不在契约里，是**编出来的业务选择**，
 * 已按 spec §10「表单字段与校验严格按 `13.12` 契约」改成原生时间选择器。
 *
 * ⚠️ **下单前不显示金额**：契约 `13.12` 没有价格字段，本表也**没有**
 * 「参考金额 / 预计价格」之类的任何一个字。预订不是下单，费用在取件时结算。
 *
 * ⚠️ 本页的校验句（`selectRequired` / `endBeforeStart` / `startInPast`）**不是 spec 逐字**：
 * spec §10 明确「本 spec 只定结构，不编逐字文案与字段级视觉；详细文案 / 校验留实现票」，
 * 所以这三句归实现票。它们只描述用户刚做的动作，不猜服务端事实。
 *
 * ⚠️ `8007` / `8002` 的句子按既有定稿引用；`8006` 是竞态兜底，按服务端
 * `message` 直出（正常路径上「结束晚于开始、开始晚于现在」两条本地校验让三条规则都不可触发）。
 */
export const RESERVATION_CREATE_COPY = {
  /** 档位分组标题。 */
  cellTypeSection: '格口档位',
  /** 开始时间分组标题。 */
  startSection: '开始时间',
  /** 结束时间分组标题 —— 与开始时间是同一次选择的两个端点，不是「时长」。 */
  endSection: '结束时间',

  /** 日期上下文一 —— 逐字「今天」（与首页卡的时间前缀同一个词）。 */
  today: TODAY_LABEL,
  /** 日期上下文二 —— 逐字「明天」。 */
  tomorrow: '明天',

  /** 原生时间选择器尚未选值时的占位 —— 只说明「还没选」，不编一个默认时刻。 */
  pickTime: '请选择',

  /** 提交按钮 —— 逐字「确定预约」。 */
  submit: '确定预约',
  /** 提交中 —— 逐字「正在预约…」。 */
  submitting: '正在预约…',

  /** 本地校验：三个必选项（格口 / 开始时间 / 结束时间）没选齐。 */
  selectRequired: '请选择格口、开始时间和结束时间',

  /** 本地校验：结束不晚于开始 —— 契约要求 `end > start`。 */
  endBeforeStart: '结束时间要晚于开始时间',

  /** 本地校验：今天的开始时刻已经过去 —— 改选明天，或把开始时间往后挪。 */
  startInPast: '开始时间要晚于现在，或改选明天',

  /** 入口参数缺失 —— 预约只能从柜机页扫码进入。 */
  invalidEntry: '请从柜机页扫码进入',

  /** 提交失败兜底（网络 / 未知业务码且无 message）。 */
  submitFailed: '预约失败，请重试',

  /** `8002` 无空闲格口 —— 定稿口径：换类型或换柜机。 */
  cellTypeFull: '该类型格口已满，换一种类型或换一台柜机',

  /** `8007` 同时段已有 `PENDING` 预约 —— 逐字定稿。 */
  duplicate: '你在这个时段已经有一个预约了',

  /** `4004` 柜机不可用 —— 与柜机页同一句（同一种处境只有一个名字）。 */
  lockerUnavailable: LOCKER_PAGE_COPY.lockerUnavailableReason,
} as const

/**
 * **等待关门页**的全部用户可见文案 —— spec #57 §4「逐字文案」表。
 *
 * ⚠️ 这张表是**契约逐字**的落点：主陈述、停滞说明、手动核对、取消弹窗、
 * 重新开门、九种终局与金额四词，都只在这里各有一份。页面 `data` 只做转手，
 * wxml 不写任何字面量 —— 这样「同一个动作只有一个名字」在等待页上也成立。
 *
 * ⚠️ **唯一可以说出口的事实是「已发出开门指令」**：`mainStatement` 陈述的是
 * 「我们刚请服务端生成了一条开门指令」，不是「门开了」。任何可达状态都不得出现
 * 「门已开 / 开门成功 / 取件成功 / 已付清」—— 源码守卫会扫描全仓。
 *
 * ⚠️ **终局金额只用两个词**：普通单 `实付`，`TIMEOUT` 单 `已付`。
 * 非终局一律不渲染金额；`estimatedAmount` 在本页没有出场机会。
 * ⚠️ 本表**没有倒计时 / 分钟数 / 指令状态 / 进度条**的任何一个字 —— 不是漏了，
 * 是这些信息在 C 端不可观测，`openTimeoutMinutes` 只接收、不消费。
 */
export const WAITING_PAGE_COPY = {
  /** 主陈述 —— 逐字。等待期唯一能说的事实。 */
  mainStatement: '已发出开门指令',

  /** 存入路径的下一步 —— 逐字。 */
  dropNext: '请放入物品，然后关好柜门',

  /** 取件路径的下一步 —— 逐字。 */
  pickupNext: '请取出物品，然后关好柜门',

  /** 自动更新的说明 —— 逐字（仅轮询仍在进行时出现）。 */
  autoUpdate: '柜门关闭后，页面会自动更新',

  /** 60 秒未终局的停滞说明 —— 逐字。 */
  stalledHint: '如果柜门已经关好，这里可能不会立刻变化；可以稍后在订单里查看',

  /** 手动核对按钮 —— 逐字。 */
  manualCheck: '我关好门了，再核对一次',

  /** 核对进行中 —— 逐字；手动按钮禁用时显示。 */
  checking: '正在核对…',

  /** 手动核对仍无变化 —— 逐字；3 秒后消失，页面保持停滞。 */
  noUpdate: '暂时没有更新，可以稍后在订单里查看',

  /** 连续两次核对失败 —— 逐字；不改主陈述，轮询继续。 */
  networkHint: '网络不太顺，正在重试',

  /** 页面的固定出口 —— 逐字。 */
  backToOrders: '回订单列表',

  /** 存入终局 —— 逐字。 */
  storedTitle: '已存入',

  /** 取件码块的标签 —— 逐字。 */
  pickupCodeLabel: '取件码',

  /** 存入终局的说明 —— 逐字。 */
  storedHint: '取件码已生成，可在订单里随时查看',

  /** 取件终局 —— 逐字。 */
  pickedTitle: '已完成取件',

  /** `TIMEOUT` 单补缴取件后的状态 chip —— 逐字。 */
  timeoutChip: '超时结束',

  /** 普通单终局金额词 —— **实付**（累计实收，已定格）。 */
  paidLabel: '实付',

  /** `TIMEOUT` 单终局金额词 —— **已付**（不得写「已付清」）。 */
  timeoutPaidLabel: '已付',

  /** 取消终局 —— 逐字。 */
  cancelledTitle: '订单已取消',

  /** 取消终局说明 —— 逐字。 */
  cancelledHint: '没有产生费用',

  /** 取消终局的额外出口 —— 逐字（扫到柜机码后替换本页进柜机页）。 */
  rescan: '重新扫码',

  /** 强制结束终局 —— 逐字。 */
  endedTitle: '已结束',

  /** 退款终局 —— 逐字。 */
  refundedTitle: '已退款',

  /** 结束 / 退款终局的说明 —— 逐字。 */
  endedHint: '如有疑问请联系客服',

  /** 订单不存在 / 非本人 / 已删除 —— 统一一句，逐字。 */
  missingTitle: '订单不存在或已删除',

  /** 取消二次确认的标题 —— 引用共享的取消文案（与订单详情页同一套）。 */
  cancelTitle: ORDER_CANCEL_COPY.title,

  /** 取消二次确认的说明 —— 引用共享的取消文案。 */
  cancelMessage: ORDER_CANCEL_COPY.message,

  /** 取消二次确认的取消按钮 —— 引用共享的取消文案（「再想想」，不是中性的「取消」）。 */
  cancelDismiss: ORDER_CANCEL_COPY.dismiss,

  /** 取消二次确认的确认按钮 —— 引用共享的取消文案。 */
  cancelAction: ORDER_CANCEL_COPY.action,

  /** 取消成功轻提示 —— 引用共享的取消文案。 */
  cancelSuccess: ORDER_CANCEL_COPY.success,

  /** 服务端 `3002`（开门指令已回执）—— 契约逐字，引用共享的取消文案。 */
  cancelRejected: ORDER_CANCEL_COPY.rejected,

  /** 取件停滞的重新开门入口 —— 逐字。 */
  reopenLink: '柜门没有反应？重新开门',

  /** 重新开门二次确认的标题 —— 逐字。 */
  reopenTitle: '重新开门？',

  /** 重新开门二次确认的说明 —— 逐字。 */
  reopenMessage: '将再次向柜机发出开门指令，请确认您仍在柜机前。',

  /** 重新开门二次确认的取消按钮 —— 逐字，引用共享词。 */
  reopenCancel: CONFIRM_COPY.cancel,

  /** 重新开门二次确认的确认按钮 —— 逐字。 */
  reopenAction: '重新开门',

  /** 重新开门成功轻提示 —— 逐字。 */
  reopenSuccess: '已重新发出开门指令',

  /** 重新开门失败轻提示 —— 逐字（没有收到结果，不承诺门开了）。 */
  reopenFailed: NO_RESULT_COPY,

  /**
   * 重新开门收到 `3002` 且这单**已超时未取件** —— 逐字，取件确认层共用同一句。
   *
   * ⚠️ 未定价的超时单在服务端是 fail-closed 的死路（唯一出口是管理端人工闭合），
   * 所以这一屏既不再说「没收到结果」，也不留「重新开门」—— 再点一次必然再失败。
   */
  reopenManualRequired: '该订单需人工处理，请联系客服',
} as const

/**
 * **订单详情页**的全部用户可见文案 —— spec §7「六块」+ §14 金额 / 时间口径。
 *
 * ⚠️ 这里只放**详情页专属**的字：状态标签在 `ORDER_STATUS_LABELS`，取件码标签与
 * 金额四词在 `WAITING_PAGE_COPY`（同一个东西只有一个名字），取消文案在
 * `ORDER_CANCEL_COPY`。本表引用它们，而不是各抄一份。
 *
 * ⚠️ **金额四词**：`referenceLabel` 永远带「参考」；`paidLabel` 是普通单的「实付」；
 * `timeoutPaidLabel` 是 `TIMEOUT` 单的「已付」；`paymentLabel` 只用于支付记录。
 * 详情页不写「应付 / 预估价 / 锁定价 / 已付清 / 还需支付」。
 *
 * ⚠️ **时间轴只消费事件码**：`timeline` 把 `13.9` 的六个 `event` 值翻成本地文案，
 * 后端下发的 `title` 一律不上屏（那是第二文案源）。`FINISHED` 与 `FORCE_ENDED`
 * 在这里都是「结束」—— 后端枚举的差别对用户没有意义。
 */
export const ORDER_COPY = {
  /** 取件码标签 —— 与等待页同一个词（同一个东西只有一个名字）。 */
  pickupCodeLabel: WAITING_PAGE_COPY.pickupCodeLabel,

  /** 未支付 / `TIMEOUT` 未取件时的金额词 —— **永远带「参考」**。 */
  referenceLabel: '参考金额',

  /**
   * 服务端**已定格**的那一笔应收（后端字段 `receivable`）—— 取件确认层与取件后的一切金额位。
   *
   * ⚠️ 与「参考金额」互斥：已定价的单（超时单、取件之后的任何单）**不得**再用「参考」二字，
   * 那笔钱的数已经定下来了。金额一律服务端算，客户端不得自算、也不得从参考金额反推
   * （参考金额是向上量化的快照，边界上必然误报）。
   */
  receivableLabel: '本次应收',

  /**
   * 未定价时唯一的一句说明 —— 不必自己算，也不必说「还需支付」。
   *
   * ⚠️ 不说「支付」：取件链路已经不再经过支付（#82），这句话只解释**那个数**会在
   * 取件时由服务端算出来，与钱什么时候走无关。
   */
  referenceNote: '以取件时服务端计算为准',

  /**
   * 已交付未结清时的金额词 —— **待付**（引用待付组同一个词）。
   *
   * ⚠️ 欠费单上**没有「实付」可言**（`payAmount` 为空或 0），金额位只能说「待付」
   * （`GLOSSARY.md`「实付」）。也不写「应付 / 已付清」—— 两者都在全局禁用词表里。
   */
  unpaidLabel: ARREARS_COPY.term,

  /** 已支付明细的三行标签。 */
  baseFeeLabel: '基础费',
  overtimeFeeLabel: '超时费',
  discountLabel: '优惠',

  /** 普通单的累计实收词。 */
  paidLabel: WAITING_PAGE_COPY.paidLabel,

  /** `TIMEOUT` 单的累计实收词（不得写「已付清」）。 */
  timeoutPaidLabel: WAITING_PAGE_COPY.timeoutPaidLabel,

  /** 支付记录每行的金额词 —— 只出现在详情页（首次支付成功态用同一个词）。 */
  paymentLabel: '本次支付',

  /** 柜机信息的两行标签。 */
  lockerNoLabel: '柜机码',
  cellLabel: '格口',

  /** 待存入的主行动 —— 回等待页继续等关门。 */
  continueWaiting: '继续等待关门',

  /** 历史单底部的次级出口 —— 与首页同一个动作，沿用首页的叫法。 */
  scanEntry: HOME_PAGE_COPY.scanButton,

  /** 订单不存在 / 非本人 / 已删除 —— 与等待页统一一句，不区分成因。 */
  missingTitle: WAITING_PAGE_COPY.missingTitle,

  /** 缺失 / 失败出口的动作词。 */
  backToOrders: WAITING_PAGE_COPY.backToOrders,
  loadFailed: LOAD_FAILED_DETAIL,
  retry: RETRY_LABEL,

  /** 取消的通用失败（非 `3002`）—— 「没收到结果」不承诺动作发生过。 */
  cancelFailed: NO_RESULT_COPY,

  /** 时间轴事件码 → 本地文案（六码，逐字）。 */
  timeline: {
    CREATED: '下单',
    OPENED: STORED_TIME_PREFIX,
    FINISHED: '结束',
    CANCELLED: '取消',
    FORCE_ENDED: '结束',
    REFUNDED: '退款',
  },
} as const

/**
 * **取件确认层**（共享 `pickup-sheet`）的全部用户可见文案 —— ticket #82 / spec #81。
 *
 * ⚠️ 取件**不再经过支付**：这里没有「支付」「补缴」「实付」一类的字，也没有任何
 * 支付端点相关的句子。它只回答两件事 —— 门开之前这一下要承担多少钱（并说明钱去哪），
 * 以及门开之后该干什么。
 *
 * ⚠️ 金额口径按「这单**定价了没有**」二选一（词表见 `GLOSSARY.md` 的「金额」一节）：
 *   • 已定价 → `receivableLabel`（本次应收），**不得**再说「参考」；
 *   • 未定价 → `referenceLabel`（参考金额），永远带「参考」二字。
 * 旧的三档分支（首次 / 补缴 / 重开）建立在 `13.11` 的语义上，已整段作废。
 *
 * ⚠️ **成功态不提开门**：系统能证明的只有「指令已下发」，`门已开` / `开门成功` /
 * `取件成功` 是全站禁用说法（`test/startup/conventions.test.ts` 硬扫）。成功态说的是
 * 「现在该干什么」与「这一下换来了什么」。
 *
 * ⚠️ 本表**没有订单号 / 支付单号 / 渠道 / 手机号**。
 */
export const PICKUP_SHEET_COPY = {
  /** 未定价的单 —— 带「参考」的预估，引用详情页同一个词。 */
  referenceLabel: ORDER_COPY.referenceLabel,

  /** 已定价的单 —— 服务端已定格的那一笔，引用详情页同一个词（不得再写「参考」）。 */
  receivableLabel: ORDER_COPY.receivableLabel,

  /**
   * 确认态的说明句 —— 逐字：说清门开之后钱去哪（进待付，不是当场收走）。
   *
   * ⚠️ 它替代了旧的「首笔 / 补缴 / 重开」三句说明 —— 三种说法都在解释「这笔钱怎么付」，
   * 而现在取件**不收钱**，唯一需要解释的是「钱记在了哪里」。
   */
  confirmNote: '开门后本次费用计入待付',

  /**
   * 主按钮 —— 逐字。
   *
   * ⚠️ 确认层保留的理由已经从「收钱前确认」换成「别误触开柜」：开门是物理不可逆动作，
   * 而且首次开门就定格费用。这一点不随支付链路一起消失。
   */
  pickupAction: '开门取件',

  /** 请求在飞 —— 逐字；主按钮不可再点，遮罩不可关。 */
  opening: '开门中…',

  /** 成功态标题 —— 逐字：只说下一步该干什么，**不**断言门的状态。 */
  successTitle: '请取走物品并关门',

  /**
   * 成功态副行 —— 逐字**模板**，`{amount}` 是响应里的**未收**（服务端算），
   * 不是客户端把应收加起来，也不是 `13.11` 的支付额。
   *
   * ⚠️ 未收为 0（已被 13.11 付过）时整行不渲染 —— 「本次 ¥0.00 已计入待付」是假话。
   */
  successUnpaidNote: '本次 {amount} 已计入待付',

  /** 成功态统一步骤说明 —— 逐字。 */
  successHint: '柜门关闭后，订单才会结束',

  /** 成功态唯一出口 —— 逐字；必须由用户点，不自动跳转。 */
  know: '知道了',

  /** `3002`（阶段不允许 / 存在保管记录）—— 逐字；关闭并刷新来源页。 */
  stateChanged: '订单状态已变化，请返回订单刷新',

  /** `6001`（费率未配置，本次需定价时）—— 逐字；停留，可重试。 */
  feeUnavailable: '暂时无法计算费用，请联系客服',

  /**
   * `3002` 且**这单已超时未取件** —— 逐字。
   *
   * ⚠️ 未定价的超时单在服务端是 fail-closed 的死路（唯一出口是管理端人工闭合），
   * 所以这里既不说「状态已变化」，也不给重试按钮：含糊会换来用户站在柜前反复点一个
   * 永远不会成功的按钮。
   */
  manualRequired: WAITING_PAGE_COPY.reopenManualRequired,

  /** `3001` / `8003` —— 与订单页统一一句，逐字；关闭且来源页回列表。 */
  missing: ORDER_COPY.missingTitle,

  /** 其他业务码且服务端没给 message 时的兜底 —— 逐字；停留，可重试。 */
  fallback: '请稍后重试',

  /**
   * 没收到结果（网络失败）—— 逐字；停留，可重试。
   *
   * ⚠️ 这里**不再去核对 `13.9`**：`13.23` 幂等且一分钱都不收，重试最坏只是门再开一次；
   * 而取件成功在 `13.9` 里没有任何可回读的痕迹（`receivable` / `settled_at` 都不在
   * 订单读面里），核对只会把一个不确定说成另一个不确定。
   */
  noResult: NO_RESULT_COPY,
} as const

/**
 * **结清**（ticket #84）—— 待付组行内与订单详情底栏**共用**的两句话。
 *
 * ⚠️ 为什么两张表都要引用它：两处入口走的是同一个动作（`13.24` 收齐一笔已交付订单的
 * 未收），用户在哪一处点的都是同一件事 —— 所以词与反馈必须逐字相同。两页各写一份
 * 的后果是「列表说『结清』、详情说『去付款』」，而后者正是 ADR-0004 §7 明确否掉的词。
 *
 * ⚠️ **本表没有「支付方式 / 收银台 / 补缴 / 还款」**：结清不是一次收银台流程，
 * 它只是把这一笔已经交付的账了掉（`GLOSSARY.md`「结清」）。
 */
export const SETTLE_COPY = {
  /**
   * 主行动词 —— 词表词（`GLOSSARY.md`「结清」：一次一笔、一次收足）。
   *
   * ⚠️ 两处入口（待付组行内 / 详情底栏）用的是**同一个词**：它们是同一个动作，
   * 只是入口不同。
   */
  action: '结清',

  /**
   * 成功轻提示 —— 逐字；**真成功与「重入已结清」是同一句**。
   *
   * ⚠️ 用户想做的事（不欠了）已经达成，此时给他错误提示等于说他做错了什么 ——
   * 他只是手快点了两次（ADR-0004 §8）。
   *
   * ⚠️ 它**只是给人看的那句话**（toast）。识别服务端 `3002` 的探针是另一条常量
   * （`SETTLE_MESSAGE_PROBE`）—— 两者此前共用一个值，于是「给 toast 润个色」
   * 会把重复结清重新归类成失败。`test/pages/order-list.test.ts` 有两条用例分别钉住。
   */
  success: '已结清',

  /** 没收到结果（网络失败）—— 逐字；不自动重试，用户再点一次即可。 */
  failed: NO_RESULT_COPY,

  /** 其它业务失败且服务端没给 message 时的兜底 —— 与取件层同一句（引用，不重抄）。 */
  fallback: PICKUP_SHEET_COPY.fallback,
} as const

/**
 * `13.24` **重复提交**时服务端逐字回的那句话 —— **协议探针，不是文案**。
 *
 * ⚠️⚠️ 不要把它当成一个可以润色的句子：它唯一的用途是**识别**「欠费已经是 0 了」。
 * 重入的 `3002` 与真没办成的 `3002` 只有 `message` 不同（码相同、成因不同），
 * 所以判据只能是服务端那句话本身。改它 = 改协议识别，必须同步核对后端文案
 * （后端口径见 `docs/API设计文档.md` §13.24 的幂等段）。
 *
 * ⚠️ 展示给用户的那句在 `SETTLE_COPY.success`。**两个常量各管一件事**：
 * 一个认服务端，一个给人看 —— 别再合并回一个值。
 */
export const SETTLE_MESSAGE_PROBE = '已结清，无待付金额'

/**
 * **订单列表页**的全部用户可见文案 —— spec #57 §6。
 *
 * ⚠️ 这里只有**列表页独有**的字：状态标签在 `ORDER_STATUS_LABELS`，金额词在
 * `ORDER_COPY`，取件码标签与主行动词在 `ORDER_COPY` / `PICKUP_SHEET_COPY`。
 * 本表引用 / 转手它们，不另写一份。
 *
 * ⚠️ **两条流都不显示条数**：`total` 不是用户可见数量（spec §6）。
 * 所以这里没有「共 N 单」「N 个进行中」一类的模板。
 */
export const ORDER_LIST_COPY = {
  /** 进行中分组标题 —— 与首页那一组**同一个词**，按引用取值（不写第二遍）。 */
  activeGroup: HOME_PAGE_COPY.ordersTitle,

  /**
   * 待付分组标题 —— 引用待付的那张表（组标题与卡片金额词是同一个词）。
   *
   * ⚠️ 组顺序是「进行中 / 待付 / 已结束」（ADR-0004 §4）：待付**既不进进行中也不进已结束**，
   * 因为两边都会撒谎 —— 一边说它还办着，一边说它结束了，而它只是还欠钱。
   */
  arrearsGroup: ARREARS_COPY.term,

  /** 已结束分组标题 —— 逐字。 */
  historyGroup: '已结束',

  /**
   * 进行中流还有下一页时的底部入口 —— 逐字。
   *
   * ⚠️ 它只说「还有更多」，不带数量：`total` 不进入任何用户可见数量。
   */
  moreActive: '还有更多进行中订单',

  /** 待付组还有下一页时的底部入口 —— 引用待付表（同一个句式只写一次）。 */
  moreArrears: ARREARS_COPY.more,

  /**
   * 待付组顶部的汇总条 —— 「待付 N 笔 · ¥X」，与首页提示条同一句（按引用取值）。
   *
   * ⚠️ 它是**唯一**说出总额的地方；卡片只说单笔（「待付 ¥X」）。
   */
  arrearsSummary: ARREARS_COPY.summary,

  /** 首屏失败标题 —— 与首页订单区**同一句**（同一个失败只有一种说法），按引用取值。 */
  loadFailed: HOME_PAGE_COPY.ordersLoadFailed,
  /** 首屏失败的重试按钮 —— 与全局失败出口同一个词。 */
  retry: RETRY_LABEL,
  /** 加载更多失败 —— 逐字；点击重试，已加载项保留。 */
  loadMoreFailed: '加载失败，点击重试',
  /** 下拉刷新失败轻提示 —— 与页内失败同一句。 */
  refreshFailed: LOAD_FAILED_DETAIL,
} as const
