// **订单列表页** —— 订单的家：进行中置顶、待付居中、已结束在下（spec #57 §6 / #83）。
//
// ## 三条数据流（零后端改动）
//
// 1. **进行中**：`GET /orders?status=2&pageSize=20` + `GET /orders?status=4&pageSize=20`
//    各取一页 → 丢掉 `status=4 && endAt != null` → 合并、按 `id` 去重、按
//    「已超时 → 待存入 → 已存入」+ 同档 `id` 倒序排序。任一查询 `total > 20`
//    时底部出现「还有更多进行中订单」，点击翻有更多的那些状态的下一页。
// 2. **已结束**：`GET /orders?pageSize=10&page=N`（不带 `status`）→ 只留终局单、
//    丢掉已出现在进行中的 `id` → 渲染。第一页若因重叠凑不够 10 条，会继续翻页；
//    触底加载同样连续跳过，直到凑够 10 条或服务端已无更多。
//    ⚠️ 上面这条是**历史流**；待付组有自己的第三条流，见下。
//
// 3. **待付**（#83）：**先**取 `GET /arrears` 汇总（`{orderCount, totalUnpaid}`）；
//    `orderCount === 0`（契约的「无欠费」是 `0 / 0`）⇒ 那条分页循环**一条都不发**。
//    有欠费才跑**它自己的**分页循环 `GET /orders?pageSize=10&page=N`（不带 `status`）——
//    逐页筛「已交付 ∧ 未收 > 0」的行，一页凑不满就继续翻，直到凑满一页或 `total` 耗尽。
//    ⚠️ 它**不复用历史组的游标**：列表端点没有 `unpaid` 之类筛选参数（ADR-0004 §4），
//    靠过滤已经加载的两组数据筛不出第 3 页之后的欠费单。
//    ⚠️ **汇总失败时退回无条件扫描**：拿不到 N 不等于没有欠费。
//
// ## 待付是**派生视图**，不是生命周期阶段
//
// 口径 = 已交付（`endAt` 有值）∧ 未收 > 0，跨 `status 3` 与 `status 4`；后端没有这个
// 状态码。判定与金额的唯一家在 `utils/order-amounts.ts`。三个分组**互斥**：
// 待付单不进进行中、也不进已结束 —— 两边都会撒谎。
//
// ⚠️ **`total` 不是用户可见数量**：两条流都不显示条数；`total` 只用来判断
// 「还能不能翻页」。待付组的 N 来自 `13.25` 的 `orderCount`（服务端事实），不自己数行。
//
// ## 五类状态互不混淆
//
//   • 首屏 `loading`：列表形状骨架；
//   • 首屏失败：页内「订单加载失败 / 重试」，**不是**整页失败出口；
//   • 下拉刷新失败：toast 一句，**保留旧数据**；
//   • 加载更多失败：列表底部「加载失败，点击重试」，**保留已加载项**；
//   • 两组都空：`EMPTY_STATES.orders` 空态，主行动跑与首页相同的扫码链路。
//
// ## 卡片接线
//
// 整卡 → 订单详情（`navigateTo`）；待存入 → 等待页（`navigateTo`，`mode=drop`）；
// 已存入 / 已超时 → 打开共享 `pickup-sheet`。本页**不画支付界面**、不调 `13.11`；
// 取件成功后由本页 `navigateTo` 等待页（列表是 tab 页，`redirectTo` 会把它拆掉）。
// 待付 → 行内「结清」（#84）：**不开门、不导航**，成功后静默刷新，那一单掉回已结束组。
//
// ## 待付卡的主行动由**本页**给词（#84）
//
// 卡片不从 `status` 推断「这行该显示结清」—— 待付是派生视图（已交付 ∧ 未收 > 0），
// 后端没有这个状态码。本页用 `utils/order-amounts.ts` 判过、把词（`SETTLE_COPY.action`）
// 作为 `primary-action` 传下去，卡片只负责画 + 发 `action` 事件。
//
// ## 跨页「去待付组」
//
// `switchTab` 不能带参数 ⇒ 首页提示条与 #85 弹窗先写内存意图
// （`utils/order-list-intent.ts`）再切 tab；本页在 `onShow` 里**读后即清**，
// 并在待付组渲染出来后滚过去。
//
// ⚠️ 列表非空时**没有**常驻扫码入口：空态自带，非空时用户回首页 tab（spec §6）。
// ⚠️ 不缓存业务数据：每次 `onShow` / 下拉刷新都重置两条流，从 `api/` 重新取。

import { getArrears, getOrders } from '../../api/orders'
import { EMPTY_STATES, ORDER_LIST_COPY, PAGE_TITLES, SETTLE_COPY } from '../../startup/copy'
import { showToast } from '../../utils/feedback'
import { mergeActiveOrders } from '../../utils/order-active'
import { arrearsSummaryOf, isArrearsOrder } from '../../utils/order-amounts'
import { cardOrderOf } from '../../utils/order-card'
import { requiresManualHandling } from '../../utils/order-pricing'
import { takeOrderListTab } from '../../utils/order-list-intent'
import { settleOneOrder } from '../../utils/order-settle'
import { isEndedOrder, resolveOrderStatus } from '../../utils/order-status'
import { ORDER_DETAIL_PATH, WAITING_PATH } from '../../utils/routes'
import { scanToLocker } from '../../utils/scan-locker'
import { pageUntil } from '../../utils/pagination'
import type { PageOf, PageUntilOptions } from '../../utils/pagination'
import type {
  ArrearsResponse,
  OrderCardOrder,
  OrderSummary,
  PickupOrder,
} from '../../types/orders'

/** 进行中两条查询的页大小 —— 契约要求的固定值。 */
const ACTIVE_PAGE_SIZE = 20

/** 历史流的页大小 —— 契约要求的固定值。 */
const HISTORY_PAGE_SIZE = 10

/** 历史流一次最多补齐的条数 —— 「凑够 10 条」的 10。 */
const HISTORY_FILL = 10

/**
 * 待付查询的页大小 —— 与历史流同一个值（`13.8` 的契约缺省；不发明参数）。
 *
 * ⚠️ 这是待付组**自己的**页码与页大小，与历史组各走各的。
 */
const ARREARS_PAGE_SIZE = 10

/** 待付流一次最多补齐的条数 —— 与页大小相同：翻到凑够一页待付单为止。 */
const ARREARS_FILL = 10

/**
 * 待付组的 DOM 选择器 —— 「去待付组」时滚到它。
 *
 * ⚠️ 它必须与 `order-list.wxml` 里那个 `id` 逐字一致，否则 `wx.pageScrollTo` 静默无效
 * （与「路径写错」同一类症状）。写在常量里，改的时候只有一个地方要看。
 */
const ARREARS_GROUP_SELECTOR = '#order-list-arrears'

/** 页面态 —— 首屏骨架 / 正常 / 页内失败。 */
type ListPhase = 'loading' | 'ready' | 'loadFailed'

/** 一次读取是首屏、静默刷新、下拉刷新，还是失败后的页内重试。 */
type LoadSource = 'initial' | 'refresh' | 'pull' | 'retry'

/** 一条进行中状态流 —— 页码是**已请求到第几页**，不是条数推算出来的。 */
interface ActiveStream {
  items: OrderSummary[]
  total: number
  page: number
}

/** 历史流 —— 同样显式记住页码（末页不满是常态）。 */
interface HistoryStream {
  items: OrderSummary[]
  total: number
  page: number
}

/**
 * 待付流 —— **自己的**页码与行（#83 裁定 ①）。
 *
 * ⚠️ 它不从历史流的游标推导：两条流各自的「凑够多少条」与起点都不同，
 * 混用一个页码会让「待付翻到第 4 页」变成「历史也翻到第 4 页」。
 */
interface ArrearsStream {
  items: OrderSummary[]
  total: number
  page: number
}

interface OrderListRuntime {
  /** 真实运行时 `onShow` 在首次进入后立刻触发；用它区分首屏与静默刷新。 */
  started: boolean
  active2: ActiveStream
  active4: ActiveStream
  history: HistoryStream
  /** 待付组自己的分页状态（#83）。 */
  arrears: ArrearsStream
  /** `13.25` 的最近一次**成功**汇总 —— 拿不到就没有汇总条，不拿旧值假装。 */
  arrearsSummary: ArrearsResponse | null
  /** 有没有一个「滚到待付组」的待消费意图（`onShow` 消费一次即清）。 */
  focusArrears: boolean
  /** 刷新是否在飞 —— 挡住 onShow / 下拉刷新的重入。 */
  inFlight: boolean
  /** 加载更多是否在飞 —— 与刷新分开，触底与底部按钮共用一个门。 */
  loadingMore: boolean
  /** 最近一次加载更多失败的是哪条流 —— 底部重试据此选目标。 */
  lastLoadMore: 'active' | 'history' | 'arrears' | null
  /** 加载更多失败是否仍在屏上（成功一次即清掉）。 */
  loadMoreFailed: boolean
}

interface OrderListPageData {
  title: string
  phase: ListPhase

  /** 三组卡片 —— 页面只传卡片需要的子集（不含 orderNo）。 */
  activeOrders: OrderCardOrder[]
  arrearsOrders: OrderCardOrder[]
  historyOrders: OrderCardOrder[]

  /** 组标题只在组非空时出现；三组都空才整页空态。 */
  showActiveGroup: boolean
  showArrearsGroup: boolean
  showHistoryGroup: boolean
  isEmpty: boolean
  activeGroupTitle: string
  arrearsGroupTitle: string
  historyGroupTitle: string

  /** 待付组顶部的汇总条 —— 「待付 N 笔 · ¥X」；拿不到汇总就没有这一条。 */
  showArrearsSummary: boolean
  arrearsSummaryText: string

  /** 空态文案与主行动。 */
  emptyTitle: string
  emptyHint: string
  emptyActionLabel: string
  showEmptyAction: boolean

  /** 进行中流「还有更多」入口。 */
  showMoreActive: boolean
  moreActiveLabel: string

  /** 待付流「还有更多」入口。 */
  showMoreArrears: boolean
  moreArrearsLabel: string

  /** 加载更多失败。 */
  showLoadMoreFailed: boolean
  loadMoreFailedLabel: string

  /** 首屏失败。 */
  loadFailedTitle: string
  retryLabel: string

  /**
   * 待付行的主行动词 —— 由本页传给卡片（`primary-action`），卡片不自己造词。
   *
   * ⚠️ 它只是**待付组**那一行的按钮：进行中的「开门取件」仍由卡片按状态派生。
   */
  settleActionLabel: string

  /** 取件层 —— 有值即打开；宿主只负责装配订单视图。 */
  pickupOrder: PickupOrder | null
}

interface OrderListPageInstance {
  data: OrderListPageData
  setData(patch: Partial<OrderListPageData>): void
}

/** 页面实例 → 运行时。WeakMap 不缓存业务数据，只挂两条流与飞行态。 */
const runtimes = new WeakMap<OrderListPageInstance, OrderListRuntime>()

function runtimeOf(page: OrderListPageInstance): OrderListRuntime {
  let runtime = runtimes.get(page)
  if (runtime === undefined) {
    runtime = {
      started: false,
      active2: { items: [], total: 0, page: 0 },
      active4: { items: [], total: 0, page: 0 },
      history: { items: [], total: 0, page: 0 },
      arrears: { items: [], total: 0, page: 0 },
      arrearsSummary: null,
      focusArrears: false,
      inFlight: false,
      loadingMore: false,
      lastLoadMore: null,
      loadMoreFailed: false,
    }
    runtimes.set(page, runtime)
  }
  return runtime
}

/**
 * 终局判定 —— 与首页进行中组是同一件事的两面。
 *
 * ⚠️ 实现**不在这里**：`isEndedOrder` 就是 `isActiveOrder` 的补集，唯一家在
 * `utils/order-status.ts`。本页只消费它，不再抄一遍 `3 / 5 / 6 / 7 /（4 且 endAt 有值）`。
 */

/** 同一组内按 `id` 去重，保留首个。 */
function dedupe(orders: readonly OrderSummary[]): OrderSummary[] {
  const byId = new Map<number, OrderSummary>()
  for (const order of orders) {
    if (!byId.has(order.id)) byId.set(order.id, order)
  }
  return [...byId.values()]
}

/**
 * 合并两条进行中流 —— 过滤、去重、排序；同档按 id 倒序。
 *
 * ⚠️ **判定与排序不在本页**：首页进行中区用的是同一段 `mergeActiveOrders()`
 * （`utils/order-active.ts`）。两处各写一遍的后果是同一张单在两个页面上分组不同。
 */
function mergedActive(runtime: OrderListRuntime): OrderSummary[] {
  return mergeActiveOrders(runtime.active2.items, runtime.active4.items)
}

/**
 * 服务端的一页 → 某条进行中流的一页（过滤掉不属于该流的状态）。
 *
 * ⚠️ 待付单**不进进行中**（GLOSSARY「进行中订单」：不含待付订单）。
 * 取件关门之后 `endAt` 就有值，而 `status` 可能仍是 `2` / `4` —— 那种单的物已在
 * 用户手上，把它留在「进行中」会让界面继续给一个「取件」入口（只会 `3002`）。
 */
function activeStreamOf(page: PageOf<OrderSummary>, status: 2 | 4): ActiveStream {
  const items = page.records.filter((order) => {
    if (isArrearsOrder(order)) return false
    return status === 2
      ? // `status=1` 一期不产生；若服务端意外回显，按进行中兜底（spec §6）。
        order.status === 1 || order.status === 2
      : order.status === 4 && order.endAt === null
  })
  return { items: dedupe(items), total: page.total, page: 1 }
}

/** 取件层入参 —— 列表行天然满足 `PickupOrder`，只做子集裁剪（不含取件码）。 */
function pickupOrderOf(order: OrderCardOrder): PickupOrder {
  return {
    id: order.id,
    status: order.status,
    startAt: order.startAt,
    endAt: order.endAt,
    payAmount: order.payAmount,
    estimatedAmount: order.estimatedAmount,
    // 未闭合超时单上它就是定格应收（确认层拿它说「本次应收」）。
    unpaid: order.unpaid,
    siteName: order.siteName,
    lockerNo: order.lockerNo,
    cellNo: order.cellNo,
  }
}

/**
 * 把三条流画到界面上 —— 进行中 / 待付 / 已结束，顺序就是 wxml 的顺序。
 *
 * ⚠️ 组标题与空态都由**渲染后的条数**决定，不看 `total`：
 * 一条进行中单被过滤后，`total` 仍可能大于 0 —— 拿它画标题会画出空组。
 * 待付组同理：`13.25` 的 `orderCount` 只说「欠几笔」，不决定这一屏画不画得出组。
 */
function render(page: OrderListPageInstance, runtime: OrderListRuntime): void {
  const activeOrders = mergedActive(runtime).map(cardOrderOf)
  // 历史组按 id 倒序 —— 服务端契约如此，但组内排序是本页的职责，不能靠响应顺序。
  const historyOrders = [...runtime.history.items]
    .sort((left, right) => right.id - left.id)
    .map(cardOrderOf)
  // 待付组也按 id 倒序 —— 与已结束组同一个口径（服务端默认如此，但排序是本页的职责）。
  const arrearsOrders = [...runtime.arrears.items]
    .sort((left, right) => right.id - left.id)
    .map(cardOrderOf)
  const isEmpty =
    activeOrders.length === 0 && arrearsOrders.length === 0 && historyOrders.length === 0
  const activeHasMore =
    runtime.active2.page * ACTIVE_PAGE_SIZE < runtime.active2.total ||
    runtime.active4.page * ACTIVE_PAGE_SIZE < runtime.active4.total
  // 待付组自己的「还有没有下一页」—— 只看它自己的页码与 total。
  const arrearsHasMore = runtime.arrears.page * ARREARS_PAGE_SIZE < runtime.arrears.total
  // 汇总条只在「组真的画出来」且「拿得到一句汇总」时出现：0 笔时整组与汇总条都不渲染。
  // ⚠️ 判据取**成品句子**而不是 `orderCount`：拿不到汇总、或服务端回 0 笔时都不能
  // 画出一条空条（一条没有数字的汇总条比没有更糟）。
  const arrearsSummaryText =
    runtime.arrearsSummary === null ? '' : arrearsSummaryOf(runtime.arrearsSummary)
  const showArrearsSummary = arrearsOrders.length > 0 && arrearsSummaryText !== ''

  page.setData({
    phase: 'ready',
    activeOrders,
    arrearsOrders,
    historyOrders,
    showActiveGroup: activeOrders.length > 0,
    showArrearsGroup: arrearsOrders.length > 0,
    showHistoryGroup: historyOrders.length > 0,
    showArrearsSummary,
    arrearsSummaryText: showArrearsSummary ? arrearsSummaryText : '',
    isEmpty,
    showEmptyAction: isEmpty,
    showMoreActive: activeHasMore && !runtime.loadMoreFailed,
    showMoreArrears: arrearsOrders.length > 0 && arrearsHasMore && !runtime.loadMoreFailed,
    showLoadMoreFailed: runtime.loadMoreFailed,
  })
}

/** 页内失败 —— 首屏 / 重试走整块重试，下拉刷新只 toast，静默刷新什么都不说。 */
function handleLoadFailure(page: OrderListPageInstance, source: LoadSource): void {
  if (source === 'initial' || source === 'retry') {
    page.setData({
      phase: 'loadFailed',
      loadFailedTitle: ORDER_LIST_COPY.loadFailed,
      retryLabel: ORDER_LIST_COPY.retry,
    })
    return
  }
  if (source === 'pull') showToast(ORDER_LIST_COPY.refreshFailed)
}

/**
 * 两条「筛出来再翻」的流共用的一次推进 —— 骨架在 `utils/pagination.ts` 的 `pageUntil()`。
 *
 * ⚠️ 这里只绑本条流自己的三件事：页大小、`accept` 谓词、去重集。
 * 终止条件（`(page - 1) * pageSize >= total`）与 `page - 1` 回传都在那一个实现里 ——
 * 两条流各写一遍时它们是两份一模一样的循环，任何一处改错都表现为「到底了还在重复末页」。
 */
async function scanOrders(
  options: Omit<PageUntilOptions<OrderSummary>, 'fetchPage'>,
): Promise<{ ok: true; items: OrderSummary[]; total: number; page: number } | { ok: false }> {
  const scanned = await pageUntil<OrderSummary>({
    ...options,
    fetchPage: async (page) => {
      const result = await getOrders({ pageSize: options.pageSize, page })
      return result.ok ? result.data : null
    },
  })
  return scanned === null ? { ok: false } : { ok: true, ...scanned }
}

/**
 * 历史流的一批 —— 从 `startPage` 起连续翻页，直到凑够 `minimum` 条新记录
 * 或服务端已无更多。
 *
 * ⚠️ **跳过的是「已出现过」的 id**（进行中 + 本批之前已收的历史）；被筛掉的行
 * （不属于终局 / 是待付单）**不**记入 `shownIds` —— 那张单每次刷新都会重新出现，
 * 记进去没有意义。
 */
async function fetchHistoryBatch(
  shownIds: Set<number>,
  startPage: number,
  minimum: number,
): Promise<{ ok: true; items: OrderSummary[]; total: number; page: number } | { ok: false }> {
  return scanOrders({
    pageSize: HISTORY_PAGE_SIZE,
    startPage,
    minRows: minimum,
    seen: shownIds,
    // 只留终局单，且**丢掉待付单**：它还欠钱，属于「待付」组（GLOSSARY「已结束订单」）。
    accept: (order) => isEndedOrder(order) && !isArrearsOrder(order),
    keyOf: (order) => order.id,
  })
}

/**
 * 待付流的一批 —— **自己的**分页循环（#83 裁定 ①），走同一个推进器。
 *
 * 从 `startPage` 起逐页拉 `pageSize=10&page=N`（**不带 `status`**，即历史流那种形态），
 * 在客户端筛「已交付 ∧ 未收 > 0」的行；**一页凑不满就继续拉下一页**，
 * 直到凑满 `minimum` 条待付行或 `total` 耗尽。
 *
 * ⚠️ 这就是「能翻到第 3 页之后的欠费单」的落地方式：靠过滤已加载的两组数据做不到
 * （它们各自只装了一页）；换页可以。
 * ⚠️ 去重集是**本批私有**的（`seen` 缺省）：待付组每次刷新都重取第 1 页，
 * 跨批去重只会让翻到后面的欠费单被上一次的页码挡住。
 */
async function fetchArrearsBatch(
  startPage: number,
  minimum: number,
): Promise<{ ok: true; items: OrderSummary[]; total: number; page: number } | { ok: false }> {
  return scanOrders({
    pageSize: ARREARS_PAGE_SIZE,
    startPage,
    minRows: minimum,
    accept: isArrearsOrder,
    keyOf: (order) => order.id,
  })
}

/**
 * 重置并重取三条流。
 *
 * ⚠️ **事务式替换**：新数据全部拿到之前不动运行时与界面 —— 刷新失败时
 * 用户看到的仍是上一份成功数据（spec §6「刷新失败保留旧数据」）。
 *
 * ⚠️ **待付流失败不拖垮整页**（本页的裁决）：进行中与已结束是订单列表的本职，
 * 缺一条新增的汇总不该让用户看到「订单加载失败 / 重试」。所以
 *   • 两条进行中流或历史流失败   → 整页失败（既有口径，一个字没改）；
 *   • 待付查询 / 汇总失败        → 保留上一份待付数据（首屏时就是「没有待付组」）。
 */
async function refreshAll(page: OrderListPageInstance, source: LoadSource): Promise<void> {
  const runtime = runtimeOf(page)
  if (runtime.inFlight) return
  runtime.inFlight = true

  if (source === 'initial' || source === 'retry') page.setData({ phase: 'loading' })

  const [status2, status4] = await Promise.all([
    getOrders({ status: 2, pageSize: ACTIVE_PAGE_SIZE }),
    getOrders({ status: 4, pageSize: ACTIVE_PAGE_SIZE }),
  ])

  if (!status2.ok || !status4.ok) {
    runtime.inFlight = false
    handleLoadFailure(page, source)
    return
  }

  const active2 = activeStreamOf(status2.data, 2)
  const active4 = activeStreamOf(status4.data, 4)
  const shownIds = new Set<number>([...active2.items, ...active4.items].map((order) => order.id))
  const history = await fetchHistoryBatch(shownIds, 1, HISTORY_FILL)
  // 历史流失败就停在这里：待付流是**额外**的两条请求，整页已经要失败了，不必再发。
  if (!history.ok) {
    runtime.inFlight = false
    handleLoadFailure(page, source)
    return
  }

  // **先取汇总**（`13.25`）—— 它回答「有没有欠费」这个**前置问题**，而不是与
  // 待付查询并行的另一条事实：无欠费时契约逐字回 `0 / 0`，此时那条逐页串行的
  // 待付扫描一条请求都不该发（不欠钱的用户不该在每次 onShow / 下拉时全量扫历史：
  // 200 单 ≈ 20 条串行请求）。
  //
  // ⚠️ 汇总失败 **≠** 没有欠费：失败时退回按页扫描（拿不到 N 只是少一个数字，
  // 不能让待付组因为汇总挂了而隐身）。
  const summary = await getArrears()
  const hasArrears = !summary.ok || summary.data.orderCount > 0
  const arrears = hasArrears
    ? await fetchArrearsBatch(1, ARREARS_FILL)
    : // `page: 0` = 一页都没翻过（不是「翻到第 0 页」）——`0 * pageSize >= 0` 自然没有下一页。
      { ok: true as const, items: [], total: 0, page: 0 }
  runtime.inFlight = false

  runtime.active2 = active2
  runtime.active4 = active4
  runtime.history = { items: history.items, total: history.total, page: history.page }
  if (summary.ok) runtime.arrearsSummary = summary.data
  if (arrears.ok) {
    runtime.arrears = { items: arrears.items, total: arrears.total, page: arrears.page }
  }
  runtime.lastLoadMore = null
  runtime.loadMoreFailed = false
  render(page, runtime)
  focusArrearsIfRequested(page, runtime)
}

/**
 * 消费「滚到待付组」的意图 —— **待付组真的画出来之后**才滚。
 *
 * ⚠️ 意图由 `onShow` 从 `utils/order-list-intent.ts` 取走（读后即清）；
 * 这里只负责在渲染完成的那一刻执行，否则 `wx.pageScrollTo` 找不到那个节点。
 */
function focusArrearsIfRequested(page: OrderListPageInstance, runtime: OrderListRuntime): void {
  if (!runtime.focusArrears) return
  runtime.focusArrears = false
  if (!page.data.showArrearsGroup) return
  wx.pageScrollTo({ selector: ARREARS_GROUP_SELECTOR, duration: 0 })
}

/** 进行中流还有下一页的状态 —— 逐个状态翻，不把两条流的页码混在一起。 */
function activeStreamsWithMore(runtime: OrderListRuntime): Array<{ stream: ActiveStream; status: 2 | 4 }> {
  const result: Array<{ stream: ActiveStream; status: 2 | 4 }> = []
  if (runtime.active2.page * ACTIVE_PAGE_SIZE < runtime.active2.total) {
    result.push({ stream: runtime.active2, status: 2 })
  }
  if (runtime.active4.page * ACTIVE_PAGE_SIZE < runtime.active4.total) {
    result.push({ stream: runtime.active4, status: 4 })
  }
  return result
}

/** 加载更多 —— 进行中按「有更多的那些状态」各翻一页；历史 / 待付连续补齐。 */
async function loadMore(
  page: OrderListPageInstance,
  target: 'active' | 'history' | 'arrears',
): Promise<void> {
  const runtime = runtimeOf(page)
  if (runtime.inFlight || runtime.loadingMore) return
  runtime.loadingMore = true
  runtime.lastLoadMore = target
  runtime.loadMoreFailed = false
  page.setData({ showLoadMoreFailed: false })

  if (target === 'active') {
    const targets = activeStreamsWithMore(runtime)
    if (targets.length === 0) {
      runtime.loadingMore = false
      render(page, runtime)
      return
    }

    const results = await Promise.all(
      targets.map(async (item) => ({
        status: item.status,
        result: await getOrders({
          status: item.status,
          pageSize: ACTIVE_PAGE_SIZE,
          page: item.stream.page + 1,
        }),
      })),
    )

    if (results.some((item) => !item.result.ok)) {
      runtime.loadingMore = false
      runtime.loadMoreFailed = true
      render(page, runtime)
      return
    }

    for (const item of results) {
      if (!item.result.ok) continue
      const next = activeStreamOf(item.result.data, item.status)
      const current = item.status === 2 ? runtime.active2 : runtime.active4
      current.items = dedupe([...current.items, ...next.items])
      current.total = next.total
      current.page += 1
    }
    runtime.loadingMore = false
    render(page, runtime)
    return
  }

  if (target === 'arrears') {
    const batch = await fetchArrearsBatch(runtime.arrears.page + 1, ARREARS_FILL)
    if (!batch.ok) {
      runtime.loadingMore = false
      runtime.loadMoreFailed = true
      render(page, runtime)
      return
    }

    runtime.arrears.items = dedupe([...runtime.arrears.items, ...batch.items])
    runtime.arrears.total = batch.total
    runtime.arrears.page = batch.page
    runtime.loadingMore = false
    render(page, runtime)
    return
  }

  const shownIds = new Set<number>(
    [...mergedActive(runtime), ...runtime.history.items].map((order) => order.id),
  )
  const batch = await fetchHistoryBatch(shownIds, runtime.history.page + 1, HISTORY_FILL)
  if (!batch.ok) {
    runtime.loadingMore = false
    runtime.loadMoreFailed = true
    render(page, runtime)
    return
  }

  runtime.history.items = dedupe([...runtime.history.items, ...batch.items])
  runtime.history.total = batch.total
  runtime.history.page = batch.page
  runtime.loadingMore = false
  render(page, runtime)
}

/**
 * 待付行结清 —— 成功静默刷新（这一单会掉回已结束组），**不导航、不开门**。
 *
 * ⚠️ 刷新走 `refreshAll('refresh')`：三组一起重取，界面上「待付组少一笔、已结束组
 * 多一笔」是同一次渲染出来的，不会出现半秒里两边都有的中间态。
 */
async function settleArrearsRow(page: OrderListPageInstance, orderId: number): Promise<void> {
  const outcome = await settleOneOrder(orderId)
  if (!outcome.settled) return
  await refreshAll(page, 'refresh')
}

/**
 * 卡片主行动 —— 待付结清，待存入去等待页，已存入 / 已超时打开共享取件层。
 *
 * ⚠️ 待付行**先**判：物已交付，它在进行中 / 已结束里都找不到，也绝不能落到
 * 取件层（`/pickup` 只会返 3002）。
 */
function onCardAction(page: OrderListPageInstance, event: { detail?: { id?: number } }): void {
  const id = event.detail?.id
  if (typeof id !== 'number') return

  const arrears = page.data.arrearsOrders.find((item) => item.id === id)
  if (arrears !== undefined) {
    void settleArrearsRow(page, arrears.id)
    return
  }

  const order = [...page.data.activeOrders, ...page.data.historyOrders].find((item) => item.id === id)
  if (order === undefined) return

  const status = resolveOrderStatus(order.status, order.startAt, order.endAt)
  if (status.key === 'waitingDrop') {
    wx.navigateTo({ url: `/${WAITING_PATH}?orderId=${order.id}&mode=drop` })
    return
  }
  if (status.key === 'stored' || status.key === 'timeout') {
    // ⚠️ 取件死路（未定价的超时单）：卡片已不画行动位（见 `order-card` 的 `showHint`），
    // 宿主这里再挡一次 —— 页面不该成为那条死路的第二个入口，那一层只会拿到 `3002`。
    // 判词仍只有 `utils/order-pricing.ts` 一处，本行不重写条件。
    if (requiresManualHandling(order)) return
    page.setData({ pickupOrder: pickupOrderOf(order) })
  }
}

/** 空态主行动 —— 与首页完全相同的扫码链路。 */
function scanEntry(): void {
  scanToLocker('navigate')
}

interface OrderListPageMethods {
  [name: string]: (...args: never[]) => unknown
  onShow(): void
  onPullDownRefresh(): void
  onReachBottom(): void
  onRetry(): void
  onMoreActive(): void
  onMoreArrears(): void
  onLoadMoreRetry(): void
  onEmptyAction(): void
  onCardTap(event: { detail?: { id?: number } }): void
  onCardAction(event: { detail?: { id?: number } }): void
  onPickupSuccess(event: { detail?: { orderId?: number | null } }): void
  onPickupDismiss(): void
  onPickupRefresh(event: { detail?: { missing?: boolean } }): void
}

Component<OrderListPageData, Record<string, never>, OrderListPageMethods, [], Record<string, never>, true>({
  data: {
    title: PAGE_TITLES['pages/order-list/order-list'],
    phase: 'loading',

    activeOrders: [],
    arrearsOrders: [],
    historyOrders: [],
    showActiveGroup: false,
    showArrearsGroup: false,
    showHistoryGroup: false,
    isEmpty: false,
    activeGroupTitle: ORDER_LIST_COPY.activeGroup,
    arrearsGroupTitle: ORDER_LIST_COPY.arrearsGroup,
    historyGroupTitle: ORDER_LIST_COPY.historyGroup,

    showArrearsSummary: false,
    arrearsSummaryText: '',

    emptyTitle: EMPTY_STATES.orders.title,
    emptyHint: EMPTY_STATES.orders.hint,
    emptyActionLabel: EMPTY_STATES.orders.actionLabel,
    showEmptyAction: false,

    showMoreActive: false,
    moreActiveLabel: ORDER_LIST_COPY.moreActive,

    showMoreArrears: false,
    moreArrearsLabel: ORDER_LIST_COPY.moreArrears,

    showLoadMoreFailed: false,
    loadMoreFailedLabel: ORDER_LIST_COPY.loadMoreFailed,

    loadFailedTitle: ORDER_LIST_COPY.loadFailed,
    retryLabel: ORDER_LIST_COPY.retry,

    settleActionLabel: SETTLE_COPY.action,

    pickupOrder: null,
  } as OrderListPageData,

  methods: {
    /**
     * 首屏首查 + 之后每次回前台静默刷新。
     *
     * ⚠️ 首查放在 `onShow`：真实运行时 `onLoad` 后紧跟 `onShow`，之后从详情 /
     * 等待页 / 取件层返回时也走这里 —— 这是「看到最新状态」的唯一时机。
     */
    onShow(): void {
      const page = this as unknown as OrderListPageInstance
      const runtime = runtimeOf(page)
      // 跨页「去待付组」：意图**读后即清**（`switchTab` 带不了参数，见 `utils/order-list-intent.ts`）。
      // 真正的滚动发生在待付组渲染之后（`focusArrearsIfRequested`）。
      if (takeOrderListTab() === 'arrears') runtime.focusArrears = true
      const source: LoadSource = runtime.started ? 'refresh' : 'initial'
      runtime.started = true
      void refreshAll(page, source)
    },

    /** 下拉刷新 —— 与 onShow 一样重置两条流；失败只 toast，旧数据保留。 */
    onPullDownRefresh(): void {
      const page = this as unknown as OrderListPageInstance
      void refreshAll(page, 'pull').finally(() => {
        wx.stopPullDownRefresh()
      })
    },

    /** 触底只翻历史流（spec §6）；进行中有独立的「还有更多」入口。 */
    onReachBottom(): void {
      const page = this as unknown as OrderListPageInstance
      const runtime = runtimeOf(page)
      if (page.data.phase !== 'ready' || runtime.inFlight || runtime.loadingMore) return
      if (runtime.history.page * HISTORY_PAGE_SIZE >= runtime.history.total) return
      void loadMore(page, 'history')
    },

    /** 首屏失败的页内重试。 */
    onRetry(): void {
      const page = this as unknown as OrderListPageInstance
      if (page.data.phase !== 'loadFailed') return
      void refreshAll(page, 'retry')
    },

    /** 「还有更多进行中订单」—— 翻有更多的状态下一页。 */
    onMoreActive(): void {
      const page = this as unknown as OrderListPageInstance
      if (page.data.phase !== 'ready') return
      void loadMore(page, 'active')
    },

    /**
     * 「还有更多待付订单」—— 从待付组自己的下一页继续翻。
     *
     * ⚠️ 与「还有更多进行中」各走各的：待付组的页码是**它自己的**（#83 裁定 ①），
     * 复用一个游标会让两组互相把对方的页数推着走。
     */
    onMoreArrears(): void {
      const page = this as unknown as OrderListPageInstance
      if (page.data.phase !== 'ready') return
      void loadMore(page, 'arrears')
    },

    /** 加载更多失败后的重试 —— 按上次失败的那条流继续。 */
    onLoadMoreRetry(): void {
      const page = this as unknown as OrderListPageInstance
      const runtime = runtimeOf(page)
      if (!runtime.loadMoreFailed || runtime.lastLoadMore === null) return
      void loadMore(page, runtime.lastLoadMore)
    },

    /** 空态主行动 —— 扫码存件。 */
    onEmptyAction(): void {
      if (!(this as unknown as OrderListPageInstance).data.isEmpty) return
      scanEntry()
    },

    /** 整卡点击 → 订单详情（navigateTo，带 id）。 */
    onCardTap(event: { detail?: { id?: number } }): void {
      const id = event.detail?.id
      if (typeof id !== 'number') return
      wx.navigateTo({ url: `/${ORDER_DETAIL_PATH}?id=${id}` })
    },

    /** 卡内主行动 —— 待付 → 结清；待存入 → 等待页；已存入 / 已超时 → 共享取件层。 */
    onCardAction(event: { detail?: { id?: number } }): void {
      onCardAction(this as unknown as OrderListPageInstance, event)
    },

    /** 取件成功 —— 列表是 tab 页，只能 `navigateTo` 等待页。 */
    onPickupSuccess(event: { detail?: { orderId?: number | null } }): void {
      const page = this as unknown as OrderListPageInstance
      const fallback = page.data.pickupOrder?.id
      const orderId = event.detail?.orderId ?? fallback
      page.setData({ pickupOrder: null })
      if (typeof orderId !== 'number') return
      wx.navigateTo({ url: `/${WAITING_PATH}?orderId=${orderId}&mode=pickup` })
    },

    /** 用户关掉空闲 / 失败态弹层 —— 只收起。 */
    onPickupDismiss(): void {
      ;(this as unknown as OrderListPageInstance).setData({ pickupOrder: null })
    },

    /**
     * 取件层要求来源页刷新。
     *
     * 列表本身就是订单的家：`missing`（3001 / 8003）也只需收起并重取 ——
     * 组件已把「订单不存在或已删除」告诉用户，这里不做第二次跳转。
     */
    onPickupRefresh(): void {
      const page = this as unknown as OrderListPageInstance
      page.setData({ pickupOrder: null })
      void refreshAll(page, 'refresh')
    },
  },
})
