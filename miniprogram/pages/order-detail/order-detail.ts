// **订单详情页** —— 一页看清一笔订单的状态、取件码、费用与每一笔支付（spec §7）。
//
// ## 六块，自上而下
//
//   ① 状态摘要：状态标签（与订单列表同一张表）+ 关键时间；
//   ② 取件码：有值时常驻、不折叠；
//   ③ 柜机信息：站点名 / 柜机码 / 档位 + `cellNo`；
//   ④ 费用：金额位同一时刻只有一种说法 —— 参考金额（未定价）/ 本次应收（已定价）/
//      待付（已交付未结清）/ 实付（结清之后，`TIMEOUT` 单用「已付」）；已支付才画明细；
//   ⑤ 时间轴：只读 `event` 码，后端 `title` 一律不上屏；
//   ⑥ 支付记录：`payments.length > 0` 才出现，只写「本次支付」+ 时间。
//
// ## 三条不可见的约束（它们决定这一页「能说什么」）
//
// 1. **不展示订单号 / 支付单号 / 渠道 / 手机号**（spec §14.5）。这些字段在 DTO 里
//    如实存在，但本页一个都不搬进 `data` —— 少搬一个字段，就少一条上屏的路。
// 2. **金额四词各归各位**：参考金额永远带「参考」；已定价说「本次应收」；已交付
//    未结清说「待付」；结清之后普通单写「实付」、`TIMEOUT` 单写「已付」；支付记录
//    写「本次支付」。页面**不写 `/100`**，只调 `formatMoney()`。
// 3. **每次 `onShow` 静默刷新**：从等待页 / 支付层回来后必须看到最新状态。
//    首屏用骨架屏，后续刷新**不切回骨架**（否则每次回前台整页闪一下）。
//
// ## 主行动：待存入 → 等待页；已存入 / 已超时 → 共享取件层；待付 → 结清
//
// 待存入 → `redirectTo` 等待页（`mode=drop`）。
// 已存入 / 已超时（`canPickup`）→ 打开共享的 `pickup-sheet`（#65）：
//   • 本页**不画支付界面**，也不自己调 `13.11`；取件请求与状态机都在组件里；
//   • 组件成功后发 `success`，本页才 `redirectTo` 等待页（`mode=pickup`）——
//     成功后的去向由宿主决定（列表入口将来用 `navigateTo`，组件不知道这件事）。
// 待付（`isArrearsOrder`，已交付 ∧ 未收 > 0，#84）→ 底栏主按钮变成「结清」：
//   • 走 `13.24`，**不开门、不跳等待页**（物已在用户手上）；
//   • 成功后原地重拉 `13.9`，底栏那条行动随之消失。
//   ⚠️ 这一支判的是**欠费读模型**（`utils/order-amounts.ts`），不是状态码 ——
//   待付是派生视图，`status 3` 与 `4` 都可能是待付单，也都可以不是。
//
// **取件死路**（未定价的超时单，`requiresManualHandling`）→ 底栏**不画按钮**：
// 这类单的 `/pickup` 恒 `3002`（应收未定价，唯一出口是管理端人工闭合），
// 给它一颗按钮就是给一条永远走不通的路。底栏保留一句「需人工处理，请联系客服」。
//
// ## 取消只在本页出现
//
// 待存入（`status === 2 && startAt === null`）可取消。弹窗文案与等待页**同一套**
// （`ORDER_CANCEL_COPY`）；`3002` 用契约逐字；成功后 toast + 回订单列表。
// ⚠️ 订单列表是 tab 页，它的 `onShow` 自己会刷新 —— 详情页不做跨页缓存 / 事件总线
// （业务数据不落 storage 是全站硬约束）。

import { cancelOrder, getOrderDetail } from '../../api/orders'
import {
  LOCKER_PAGE_COPY,
  ORDER_CANCEL_COPY,
  ORDER_COPY,
  ORDER_LIST_PATH,
  PAGE_TITLES,
  PICKUP_SHEET_COPY,
  SETTLE_COPY,
} from '../../startup/copy'
import { alert, confirm, showToast } from '../../utils/feedback'
import { formatFullTime, formatOrderTime } from '../../utils/datetime'
import { formatMoney } from '../../utils/money'
import { arrearsAmountOf, isArrearsOrder, settledAmountOf } from '../../utils/order-amounts'
import { amountViewOf, isPricedOrder, requiresManualHandling } from '../../utils/order-pricing'
import { settleOneOrder } from '../../utils/order-settle'
import { canPickupOrder, isEndedOrder, resolveOrderStatus } from '../../utils/order-status'
import { WAITING_PATH } from '../../utils/routes'
import { scanToLocker } from '../../utils/scan-locker'
import type {
  OrderDetailOrder,
  OrderDetailResponse,
  OrderTimelineEvent,
  PickupOrder,
} from '../../types/orders'

/** `13.9` 订单不存在（契约 §13.9 :1197）。 */
const ORDER_NOT_FOUND = 3001

/** `13.9` 非本人订单（契约 §13.9 :1197）。 */
const ORDER_FORBIDDEN = 8003

/** `13.10` 取消被拒：订单状态已变化 / 开门指令已回执（契约 §13.10 :1204）。 */
const ORDER_STATE_CHANGED = 3002

/** 页面态 —— 首屏骨架 / 正常 / 不存在 / 页内失败。 */
type DetailPhase = 'loading' | 'ready' | 'missing' | 'loadFailed'

/** 一次读取是首屏、静默刷新，还是失败后的页内重试。 */
type LoadSource = 'initial' | 'refresh' | 'retry'

interface FeeRow {
  label: string
  amount: string
}

interface TimelineRow {
  label: string
  time: string
}

interface PaymentRow {
  label: string
  amount: string
  time: string
}

interface OrderDetailPageData {
  title: string
  phase: DetailPhase

  /** ① 状态摘要。 */
  statusLabel: string
  statusTone: string
  statusTime: string

  /** ② 取件码。 */
  pickupCodeLabel: string
  pickupCode: string
  showPickupCode: boolean

  /** ③ 柜机信息。 */
  siteName: string
  lockerNoLabel: string
  lockerNo: string
  cellLabel: string
  cellText: string
  showCell: boolean

  /** ④ 费用。 */
  showFee: boolean
  showFeeDetail: boolean
  feeRows: FeeRow[]
  referenceLabel: string
  referenceAmount: string
  showReference: boolean
  referenceNote: string
  /** 已定价（未闭合超时单）：应收已定格，词是「本次应收」。 */
  receivableLabel: string
  receivableAmount: string
  showReceivable: boolean
  /** 已交付 ∧ 未收 > 0：金额位只说「待付」。 */
  unpaidLabel: string
  unpaidAmount: string
  showUnpaid: boolean
  paidLabel: string
  paidAmount: string
  showPaid: boolean

  /** ⑤ 时间轴。 */
  showTimeline: boolean
  timelineRows: TimelineRow[]

  /** ⑥ 支付记录。 */
  showPayments: boolean
  paymentRows: PaymentRow[]

  /** 主行动 / 取消 / 历史单扫码出口。 */
  showActionBar: boolean
  /**
   * 主行动的种类 —— 决定点击后是去等待页、打开取件层，还是结清这一笔
   * （不靠按钮文案判分支：文案会改，去向不能跟着改）。
   */
  primaryAction: 'waiting' | 'pickup' | 'settle' | ''
  /** 底栏主按钮是否渲染 —— 取件死路单为 `false`（底栏仍留着，只放一句提示）。 */
  showPrimaryAction: boolean
  primaryActionLabel: string
  /** 底栏的人工处理提示 —— 取件死路单的唯一内容（行动位的替代）。 */
  showActionHint: boolean
  actionHint: string
  showCancel: boolean
  cancelActionLabel: string
  cancelDisabled: boolean
  showScanEntry: boolean
  scanEntryLabel: string

  /** 失败出口。 */
  missingTitle: string
  backToOrdersLabel: string
  loadFailedDetail: string
  retryLabel: string

  /** #65 取件层 —— `canPickup` 是入口谓词；`pickupOrder` 有值即打开弹层。 */
  canPickup: boolean
  pickupOrder: PickupOrder | null
}

interface OrderDetailPageInstance {
  data: OrderDetailPageData
  setData(patch: Partial<OrderDetailPageData>): void
}

/** 一次页面会话的私有运行时 —— 不进 `data`。 */
interface DetailRuntime {
  orderId: number | null
  /** 是否已经收到过第一次 `onShow`（真实运行时 onLoad 后紧跟 onShow）。 */
  started: boolean
  cancelling: boolean
  /** 最近一次 `13.9` 的回显 —— 打开取件层时用它拼 `PickupOrder`（不落 storage）。 */
  detail: OrderDetailResponse | null
}

/** 页面实例 → 运行时。`WeakMap` 不缓存业务数据，只挂时序状态。 */
const runtimes = new WeakMap<OrderDetailPageInstance, DetailRuntime>()

function runtimeOf(page: OrderDetailPageInstance): DetailRuntime {
  let runtime = runtimes.get(page)
  if (runtime === undefined) {
    runtime = { orderId: null, started: false, cancelling: false, detail: null }
    runtimes.set(page, runtime)
  }
  return runtime
}

/**
 * 关键时间 —— 状态摘要里唯一的时间。
 *
 *   • 待存入 / 待支付：没有可展示的时刻（还没有发生任何事）；
 *   • 已存入 / 已超时未取件：存入时刻；
 *   • 历史单：取件时刻。
 *
 * ⚠️ 写法用**全站三档选择器**（spec §14.3：今天 / 当年 / 跨年），不是无条件的
 * `YYYY-MM-DD HH:mm` —— 后者会在「今天刚存的单」上凭空多出一个年份。
 * `now` 由调用方在渲染时传入，本页与格式化层都不读时钟（`utils/datetime.ts` 的纪律）。
 */
function keyTimeOf(order: OrderDetailOrder, now: Date): string {
  if (order.status === 1) return ''
  if (order.status === 2) {
    return order.startAt === null ? '' : formatOrderTime(order.startAt, now)
  }
  if (order.status === 4 && order.endAt === null) {
    return order.startAt === null ? '' : formatOrderTime(order.startAt, now)
  }
  return order.endAt === null ? '' : formatOrderTime(order.endAt, now)
}

/** ③ 柜机信息 —— 已取消订单不显示格口（格口已释放，spec §14.6）。 */
function lockerViewOf(detail: OrderDetailResponse): Partial<OrderDetailPageData> {
  const locker = detail.locker
  const cellTypeLabel = LOCKER_PAGE_COPY.cellTypeLabels[locker.cellType]
  // 已取消：格口已释放，连数据位都不留 —— 「不显示」比「渲染了但藏起来」更难被绕过。
  const showCell = detail.order.status !== 7
  return {
    siteName: locker.siteName,
    lockerNoLabel: ORDER_COPY.lockerNoLabel,
    lockerNo: locker.lockerNo,
    cellLabel: ORDER_COPY.cellLabel,
    cellText: showCell ? `${cellTypeLabel} · ${locker.cellNo}` : '',
    showCell,
  }
}

/**
 * ④ 费用 —— spec §7 的费用矩阵 + #86 的金额四口径。
 *
 * 金额位**同一时刻只有一种说法**，顺序就是优先级：
 *
 *   1. 已交付 ∧ 未收 > 0 → **待付**（`unpaid`）—— 它跨 `status 3` / `4`，
 *      必须排在「已支付」之前：欠费单上写「实付」是句假话，写「参考金额」是拿
 *      一个不作数的词去指一笔已经确定的债；
 *   2. 已支付（`payAmount` 有值）→ 明细 + **实付**（`TIMEOUT` 单用「已付」）；
 *   3. 已定价（未闭合超时单）→ **本次应收**（定格未收 `unpaid`；`estimatedAmount`
 *      对已超时单仍按 now() 涨，不得拿来当数）；
 *   4. 其余 → **参考金额**（`estimatedAmount`，永远带「参考」）。
 *
 * ⚠️ **实收为 0 不画「实付 ¥0.00」**：明细照常，总额那一行不渲染（#86 AC4）。
 * ⚠️ 已取消整块不渲染 —— 取消不产生费用，留一块空表只会让人以为有账没结。
 */
function feeViewOf(order: OrderDetailOrder): Partial<OrderDetailPageData> {
  // 每个分支都从「全部关掉」开始：金额位只允许一种说法，也避免上一次渲染的
  // 词与数留在 `data` 里被模板的另一条 `wx:if` 捡到。
  const cleared: Partial<OrderDetailPageData> = {
    showFee: true,
    showFeeDetail: false,
    feeRows: [],
    referenceLabel: '',
    referenceAmount: '',
    showReference: false,
    referenceNote: '',
    receivableLabel: '',
    receivableAmount: '',
    showReceivable: false,
    unpaidLabel: '',
    unpaidAmount: '',
    showUnpaid: false,
    paidLabel: '',
    paidAmount: '',
    showPaid: false,
  }

  if (order.status === 7) {
    return { ...cleared, showFee: false }
  }

  // 待付：已交付 ∧ 未收 > 0。金额只从 `unpaid` 取（`utils/order-amounts.ts` 判过），
  // 客户端不拿 `payAmount` 反推。
  const arrears = arrearsAmountOf(order)
  if (arrears !== null) {
    return {
      ...cleared,
      showUnpaid: true,
      unpaidLabel: ORDER_COPY.unpaidLabel,
      unpaidAmount: formatMoney(arrears),
    }
  }

  if (order.payAmount !== null) {
    const feeRows: FeeRow[] = []
    if (order.baseFee !== null) {
      feeRows.push({ label: ORDER_COPY.baseFeeLabel, amount: formatMoney(order.baseFee) })
    }
    if (order.overtimeFee !== null) {
      feeRows.push({ label: ORDER_COPY.overtimeFeeLabel, amount: formatMoney(order.overtimeFee) })
    }
    // 优惠为 0 不渲染 —— 没有减免时多一行「优惠 ¥0.00」是在暗示用户本该有优惠。
    if (order.discount !== null && order.discount > 0) {
      feeRows.push({ label: ORDER_COPY.discountLabel, amount: formatMoney(order.discount) })
    }
    const settled = settledAmountOf(order)
    return {
      ...cleared,
      showFeeDetail: true,
      feeRows,
      showPaid: settled !== null,
      paidLabel:
        settled === null
          ? ''
          : order.status === 4
            ? ORDER_COPY.timeoutPaidLabel
            : ORDER_COPY.paidLabel,
      paidAmount: settled === null ? '' : formatMoney(settled),
    }
  }

  // 已定价但还没支付（未闭合超时单）：应收已定格，词是「本次应收」。
  // ⚠️ `view.amount === null`（应收未定价）时整块不画，**不退回「参考金额」**：
  // 这类单的应收永远定不下来（出口是管理端人工闭合），而 AC1 的未定价分支
  // 不覆盖它（见 `utils/order-pricing.ts` 文件头的「AC1 不覆盖」一节）。
  if (isPricedOrder(order)) {
    const view = amountViewOf(order)
    return {
      ...cleared,
      showReceivable: view.amount !== null,
      receivableLabel: view.amount === null ? '' : ORDER_COPY.receivableLabel,
      receivableAmount: view.amount === null ? '' : formatMoney(view.amount),
    }
  }

  // 未定价的**正常**单：参考金额 + 一句说明。说明句只在**还没取件**时成立 ——
  // 取件之后金额已经定格，再谈「以取件时计算」就是又一句过期的话。
  // ⚠️ 应收未定价的超时单走不到这里（它在上面的 `isPricedOrder` 支就结束了）。
  return {
    ...cleared,
    showReference: order.estimatedAmount !== null,
    referenceLabel: order.estimatedAmount === null ? '' : ORDER_COPY.referenceLabel,
    referenceAmount:
      order.estimatedAmount === null ? '' : formatMoney(order.estimatedAmount),
    referenceNote: order.endAt === null ? ORDER_COPY.referenceNote : '',
  }
}

/** ⑤ 时间轴 —— 只认事件码；认不出的码整行丢弃，不回落成后端 `title`。 */
function timelineOf(events: OrderTimelineEvent[]): TimelineRow[] {
  const labels = ORDER_COPY.timeline as Record<string, string>
  const rows: TimelineRow[] = []
  for (const event of events) {
    const label = labels[event.event]
    if (label === undefined) continue
    rows.push({ label, time: formatFullTime(event.at) })
  }
  return rows
}

/** ⑥ 支付记录 —— 只有「本次支付」与时间；单号 / 渠道 / 状态一个都不上屏。 */
function paymentsOf(detail: OrderDetailResponse): PaymentRow[] {
  return detail.payments.map((payment) => ({
    label: ORDER_COPY.paymentLabel,
    amount: formatMoney(payment.amount),
    time: formatFullTime(payment.paidAt),
  }))
}

/**
 * 主行动的种类 → 那个词。**一张表**：`kind` 决定去向，`label` 是它唯一对应的说法。
 *
 * ⚠️ 从前这两件事各写一遍 `canPickup ? … : canCancel ? … : isArrears ? …` 级联，
 * 改一处漏一处就会让「按钮说什么」与「点下去去哪」分叉（写着结清、点下去开柜门）。
 */
const PRIMARY_ACTIONS = {
  pickup: PICKUP_SHEET_COPY.pickupAction,
  waiting: ORDER_COPY.continueWaiting,
  settle: SETTLE_COPY.action,
} as const

type PrimaryActionKind = keyof typeof PRIMARY_ACTIONS

/** 参与主行动派生的四个判定 —— 每个都由自己的唯一实现在我这边算好再传进来。 */
interface PrimaryActionFlags {
  /** 取件入口（与共享取件层同一条谓词）。 */
  canPickup: boolean
  /** 待存入：可取消（本页独有的出口）。 */
  canCancel: boolean
  /** 已交付 ∧ 未收 > 0：结清。 */
  isArrears: boolean
  /** 取件死路：**没有任何出口**（级联第一支直接落空）。 */
  blocked: boolean
}

/**
 * 唯一的派生顺序 —— 取件排第一，因为物还在柜里时拿回东西最要紧。
 *
 * 三个出口本该互斥（取件要 `endAt` 空、结清要 `endAt` 有值、取消要还没存入）；
 * 万一同时为真，这张表的顺序就是仲裁，不再有第二处 `?:`。
 */
const PRIMARY_ACTION_ORDER: readonly {
  kind: PrimaryActionKind
  when: (flags: PrimaryActionFlags) => boolean
}[] = [
  { kind: 'pickup', when: (flags) => flags.canPickup },
  { kind: 'waiting', when: (flags) => flags.canCancel },
  { kind: 'settle', when: (flags) => flags.isArrears },
]

/** 主行动的一次派生 —— `kind` 与 `label` 一起给出（同源，不可能各说各话）。 */
function primaryActionOf(flags: PrimaryActionFlags): {
  kind: PrimaryActionKind | ''
  label: string
} {
  if (flags.blocked) return { kind: '', label: '' }
  const match = PRIMARY_ACTION_ORDER.find((entry) => entry.when(flags))
  return match === undefined ? { kind: '', label: '' } : { kind: match.kind, label: PRIMARY_ACTIONS[match.kind] }
}

/** 主行动 / 取消 / 历史单出口 —— 每个判定只算一次，避免「按钮文案」与「点击去向」分叉。 */
function actionsOf(order: OrderDetailOrder): Partial<OrderDetailPageData> {
  // ⚠️ 四个判定各有唯一实现：取件入口与共享取件层同一条（`canPickupOrder`），
  // 「历史单」就是「不在进行中」（`isActiveOrder` 的补集），待付看欠费读模型
  // （`isArrearsOrder`）—— 本页不再抄状态码，也不自己拼 `unpaid > 0`。
  const canPickup = canPickupOrder(order)
  const canCancel = order.status === 2 && order.startAt === null
  const isHistory = isEndedOrder(order)
  // 待付 = 已交付 ∧ 未收 > 0：结清是**欠费**的出口，不是生命周期的下一格。
  const isArrears = isArrearsOrder(order)
  // 取件死路（未定价的超时单）：`/pickup` 恒 `3002`，唯一出口是管理端人工闭合。
  // ⇒ 底栏**不给行动位**，只说那一句人工处理（判词在 `utils/order-pricing.ts`）。
  const manualPickup = requiresManualHandling(order)

  const { kind: primaryAction, label: primaryActionLabel } = primaryActionOf({
    canPickup,
    canCancel,
    isArrears,
    blocked: manualPickup,
  })

  return {
    canPickup,
    showActionBar: manualPickup || canPickup || canCancel || isArrears,
    primaryAction,
    // 底栏而不是「没有底栏」：用户需要一个能读到原因的出口，只是那个出口不是按钮。
    showPrimaryAction: primaryAction !== '',
    primaryActionLabel,
    showActionHint: manualPickup,
    actionHint: manualPickup ? PICKUP_SHEET_COPY.manualRequired : '',
    showCancel: canCancel,
    cancelActionLabel: ORDER_CANCEL_COPY.action,
    showScanEntry: isHistory,
    scanEntryLabel: ORDER_COPY.scanEntry,
  }
}

/** `13.9` 的 `order` + `locker` → 取件层入参（共享组件不知道详情响应有两个块）。 */
function pickupOrderOf(detail: OrderDetailResponse): PickupOrder {
  const order = detail.order
  return {
    id: order.id,
    status: order.status,
    startAt: order.startAt,
    endAt: order.endAt,
    payAmount: order.payAmount,
    estimatedAmount: order.estimatedAmount,
    // 未闭合超时单上它就是定格应收（确认层拿它说「本次应收」）。
    unpaid: order.unpaid,
    siteName: detail.locker.siteName,
    lockerNo: detail.locker.lockerNo,
    cellNo: detail.locker.cellNo,
  }
}

/** 把 `13.9` 的回显落成页面态。 */
function renderDetail(page: OrderDetailPageInstance, detail: OrderDetailResponse): void {
  const order = detail.order
  const status = resolveOrderStatus(order.status, order.startAt, order.endAt)
  const timelineRows = timelineOf(detail.timeline)
  const paymentRows = paymentsOf(detail)

  // 取件层打开时要拼 `PickupOrder`；存下这次回显，避免再发一次 `13.9`。
  runtimeOf(page).detail = detail

  page.setData({
    phase: 'ready',
    statusLabel: status.label,
    statusTone: status.tone,
    statusTime: keyTimeOf(order, new Date()),
    pickupCodeLabel: ORDER_COPY.pickupCodeLabel,
    pickupCode: order.pickupCode ?? '',
    showPickupCode: order.pickupCode !== null,
    ...lockerViewOf(detail),
    ...feeViewOf(order),
    showTimeline: timelineRows.length > 0,
    timelineRows,
    showPayments: paymentRows.length > 0,
    paymentRows,
    ...actionsOf(order),
  })
}

/** 订单不存在 / 非本人 / 已删除 —— 统一一句话，没有第二种说法。 */
function enterMissing(page: OrderDetailPageInstance): void {
  page.setData({
    phase: 'missing',
    missingTitle: ORDER_COPY.missingTitle,
    backToOrdersLabel: ORDER_COPY.backToOrders,
  })
}

/** 其他失败 —— 页内重试块，不甩成全局失败出口。 */
function enterLoadFailed(page: OrderDetailPageInstance): void {
  page.setData({
    phase: 'loadFailed',
    loadFailedDetail: ORDER_COPY.loadFailed,
    retryLabel: ORDER_COPY.retry,
  })
}

/**
 * 读一次 `13.9`。
 *
 * ⚠️ 静默刷新失败**不改变已有内容**：用户从等待页回来时看到旧数据，
 * 比看到一整块「加载失败」要好；下一次 `onShow` / 重试会再取。
 */
async function load(page: OrderDetailPageInstance, source: LoadSource): Promise<void> {
  const runtime = runtimeOf(page)
  if (runtime.orderId === null) {
    enterMissing(page)
    return
  }

  const result = await getOrderDetail(runtime.orderId)
  if (!result.ok) {
    if (result.error.code === ORDER_NOT_FOUND || result.error.code === ORDER_FORBIDDEN) {
      enterMissing(page)
      return
    }
    if (source === 'refresh') return
    enterLoadFailed(page)
    return
  }

  renderDetail(page, result.data)
}

/** 待存入的主行动 —— `redirectTo` 等待页（详情页拿不到 `openTimeoutMinutes`，不传）。 */
function continueWaiting(page: OrderDetailPageInstance): void {
  const runtime = runtimeOf(page)
  if (runtime.orderId === null || page.data.primaryAction !== 'waiting') return
  wx.redirectTo({ url: `/${WAITING_PATH}?orderId=${runtime.orderId}&mode=drop` })
}

/**
 * 待付单的底栏结清 —— 成功**原地重拉 `13.9`**（底栏那条行动随之消失），不导航。
 *
 * ⚠️ 与列表页走的是同一份实现（`utils/order-settle.ts`）：`3002` 里「已结清」那一种
 * 按成功处理，其余按失败归因 —— 两处入口不许各有一套说法。
 * ⚠️ 结清**不开门**：这里没有等待页、没有开门指令、不打开取件层。
 */
async function settle(page: OrderDetailPageInstance): Promise<void> {
  const runtime = runtimeOf(page)
  if (runtime.orderId === null || page.data.primaryAction !== 'settle') return
  const outcome = await settleOneOrder(runtime.orderId)
  if (!outcome.settled) return
  await load(page, 'refresh')
}

/**
 * 已存入 / 已超时 —— 打开共享取件层。
 *
 * ⚠️ 页面只把 `PickupOrder` 塞进 `data`，弹层自己负责 `13.23` 与取件状态机。
 * 这里不画金额、不调取件接口、不判断「付没付过」。
 */
function openPickup(page: OrderDetailPageInstance): void {
  const runtime = runtimeOf(page)
  if (runtime.detail === null || !page.data.canPickup) return
  page.setData({ pickupOrder: pickupOrderOf(runtime.detail) })
}

/**
 * 取件层取件成功 —— 宿主的去向：详情入口 `redirectTo` 等待页（`mode=pickup`）。
 *
 * ⚠️ 不在详情页停留、不再 toast 一个成功态：取件文案已在弹层里逐字呈现
 * （「请取走物品并关门」+「本次 ¥X 已计入待付」），用户点「知道了」之后
 * 应当直接看到「已发出开门指令」的等待页。
 */
function pickupSuccess(page: OrderDetailPageInstance): void {
  const runtime = runtimeOf(page)
  page.setData({ pickupOrder: null })
  if (runtime.orderId === null) return
  wx.redirectTo({ url: `/${WAITING_PATH}?orderId=${runtime.orderId}&mode=pickup` })
}

/** 用户关掉空闲 / 失败态弹层 —— 只收起，不刷新、不跳转。 */
function pickupDismiss(page: OrderDetailPageInstance): void {
  page.setData({ pickupOrder: null })
}

/**
 * 取件层要求来源页刷新。
 *
 * `missing=true` 是 `3001` / `8003`：订单不存在或非本人，来源页直接回列表
 * （详情页的「不存在」页也好、列表也好，都不该让用户继续在弹层里重试）。
 * 其余（`3002` / 网络核对终局）静默刷新 `13.9`，把最新状态画回来。
 */
function pickupRefresh(
  page: OrderDetailPageInstance,
  event: { detail?: { missing?: boolean } },
): void {
  page.setData({ pickupOrder: null })
  if (event.detail?.missing === true) {
    wx.switchTab({ url: `/${ORDER_LIST_PATH}` })
    return
  }
  void load(page, 'refresh')
}

/** 取消 —— 只对待存入开放；成功后回订单列表（列表在 `onShow` 自己刷新）。 */
async function cancel(page: OrderDetailPageInstance): Promise<void> {
  const runtime = runtimeOf(page)
  if (runtime.orderId === null || !page.data.showCancel || runtime.cancelling) return

  const confirmed = await confirm({
    title: ORDER_CANCEL_COPY.title,
    message: ORDER_CANCEL_COPY.message,
    cancelText: ORDER_CANCEL_COPY.dismiss,
    confirmText: ORDER_CANCEL_COPY.action,
  })
  if (!confirmed) return

  const orderId = runtime.orderId
  runtime.cancelling = true
  page.setData({ cancelDisabled: true })

  const result = await cancelOrder(orderId)
  runtime.cancelling = false
  page.setData({ cancelDisabled: false })

  if (!result.ok) {
    if (result.error.code === ORDER_STATE_CHANGED) {
      // 服务端状态已变：契约逐字告知，再静默刷新一次把最新状态画回来。
      await alert({ title: ORDER_CANCEL_COPY.title, message: ORDER_CANCEL_COPY.rejected })
      await load(page, 'refresh')
      return
    }
    if (result.error.code === ORDER_NOT_FOUND || result.error.code === ORDER_FORBIDDEN) {
      enterMissing(page)
      return
    }
    showToast(ORDER_COPY.cancelFailed)
    return
  }

  showToast(ORDER_CANCEL_COPY.success)
  wx.switchTab({ url: `/${ORDER_LIST_PATH}` })
}

/** 历史单的次级出口 —— 与首页完全相同的扫码链路。 */
function scanEntry(): void {
  scanToLocker('navigate')
}

/** 固定的「返回订单列表」出口 —— 订单列表是 tab 页，只能 `switchTab`。 */
function backToOrders(): void {
  wx.switchTab({ url: `/${ORDER_LIST_PATH}` })
}

/** 进页 —— 参数只在 `onLoad` 里拿得到；首查由 `onShow` 驱动。 */
function enterPage(
  page: OrderDetailPageInstance,
  options: Record<string, string | undefined>,
): void {
  const runtime = runtimeOf(page)
  const rawId = options['id']
  const orderId = rawId === undefined ? Number.NaN : Number(rawId)
  if (!Number.isInteger(orderId) || orderId <= 0) {
    runtime.orderId = null
    enterMissing(page)
    return
  }
  runtime.orderId = orderId
}

/**
 * `onShow` —— 首屏首查，之后每次回前台静默刷新。
 *
 * ⚠️ 真实运行时 `onLoad` 后紧跟 `onShow`，所以把首查放在这里不会多打一次；
 * 而从等待页 / 支付层返回时，`onShow` 是唯一能保证「看到最新状态」的时机。
 */
function showPage(page: OrderDetailPageInstance): void {
  const runtime = runtimeOf(page)
  if (runtime.orderId === null) {
    enterMissing(page)
    return
  }
  const source: LoadSource = runtime.started ? 'refresh' : 'initial'
  runtime.started = true
  void load(page, source)
}

/** 页内重试 —— 重新发一次 `13.9`，成功后整页恢复。 */
function retry(page: OrderDetailPageInstance): void {
  if (page.data.phase !== 'loadFailed') return
  void load(page, 'retry')
}

interface OrderDetailPageMethods {
  [name: string]: (...args: never[]) => unknown
  onLoad(options: Record<string, string | undefined>): void
  onShow(): void
  onPrimaryAction(): void
  onCancel(): void
  onScanEntry(): void
  onBackToOrders(): void
  onRetry(): void
  onPickupSuccess(): void
  onPickupDismiss(): void
  onPickupRefresh(event: { detail?: { missing?: boolean } }): void
}

Component<OrderDetailPageData, Record<string, never>, OrderDetailPageMethods, [], Record<string, never>, true>({
  data: {
    title: PAGE_TITLES['pages/order-detail/order-detail'],
    phase: 'loading',

    statusLabel: '',
    statusTone: '',
    statusTime: '',

    pickupCodeLabel: ORDER_COPY.pickupCodeLabel,
    pickupCode: '',
    showPickupCode: false,

    siteName: '',
    lockerNoLabel: ORDER_COPY.lockerNoLabel,
    lockerNo: '',
    cellLabel: ORDER_COPY.cellLabel,
    cellText: '',
    showCell: true,

    showFee: false,
    showFeeDetail: false,
    feeRows: [],
    referenceLabel: ORDER_COPY.referenceLabel,
    referenceAmount: '',
    showReference: false,
    referenceNote: '',
    receivableLabel: ORDER_COPY.receivableLabel,
    receivableAmount: '',
    showReceivable: false,
    unpaidLabel: ORDER_COPY.unpaidLabel,
    unpaidAmount: '',
    showUnpaid: false,
    paidLabel: '',
    paidAmount: '',
    showPaid: false,

    showTimeline: false,
    timelineRows: [],

    showPayments: false,
    paymentRows: [],

    showActionBar: false,
    primaryAction: '',
    showPrimaryAction: false,
    primaryActionLabel: '',
    showActionHint: false,
    actionHint: '',
    showCancel: false,
    cancelActionLabel: ORDER_CANCEL_COPY.action,
    cancelDisabled: false,
    showScanEntry: false,
    scanEntryLabel: ORDER_COPY.scanEntry,

    missingTitle: ORDER_COPY.missingTitle,
    backToOrdersLabel: ORDER_COPY.backToOrders,
    loadFailedDetail: ORDER_COPY.loadFailed,
    retryLabel: ORDER_COPY.retry,

    canPickup: false,
    pickupOrder: null,
  } as OrderDetailPageData,

  methods: {
    onLoad(options: Record<string, string | undefined>): void {
      enterPage(this as unknown as OrderDetailPageInstance, options)
    },

    onShow(): void {
      showPage(this as unknown as OrderDetailPageInstance)
    },

    onPrimaryAction(): void {
      const page = this as unknown as OrderDetailPageInstance
      const kind = page.data.primaryAction
      if (kind === 'pickup') {
        openPickup(page)
        return
      }
      if (kind === 'settle') {
        void settle(page)
        return
      }
      // ⚠️ 只认三个已知出口：空串是**取件死路**（底栏没有按钮，正常点不到），
      // 兜底去等待页会把它变成一条「跳过去也办不成」的路。
      if (kind === 'waiting') continueWaiting(page)
    },

    onCancel(): void {
      void cancel(this as unknown as OrderDetailPageInstance)
    },

    onScanEntry(): void {
      scanEntry()
    },

    onBackToOrders(): void {
      backToOrders()
    },

    onRetry(): void {
      retry(this as unknown as OrderDetailPageInstance)
    },

    onPickupSuccess(): void {
      pickupSuccess(this as unknown as OrderDetailPageInstance)
    },

    onPickupDismiss(): void {
      pickupDismiss(this as unknown as OrderDetailPageInstance)
    },

    onPickupRefresh(event: { detail?: { missing?: boolean } }): void {
      pickupRefresh(this as unknown as OrderDetailPageInstance, event)
    },
  },
})
