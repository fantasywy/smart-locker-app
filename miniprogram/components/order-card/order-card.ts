// **订单卡** —— 订单列表的 `active` / `arrears` / `history` 变体与首页的 `home` 变体
// （#66 / spec §6，#83 起待付组用 `arrears`）。
//
// ## 一张卡，四种变体
//
// | 变体 | 用在哪 | 不画什么 |
// |---|---|---|
// | `home` | 首页进行中订单区（#67） | 金额、主行动 |
// | `active` | 订单列表「进行中」组 | —— |
// | `arrears` | 订单列表「待付」组（#83 / #84） | 取件码、**自己派生的**主行动 |
// | `history` | 订单列表「已结束」组 | 主行动 |
//
// 状态标签与色档**只从 `utils/order-status.ts` 取**（九行判定 + 三档色）。
// 卡片自己的职责只剩「按状态决定画哪些字段」——那张矩阵是 spec §6 的逐行契约：
//
//   • 待存入：`cellNo`（无时间）、无取件码、无金额、主行动「继续等待关门」；
//   • 已存入未支付：`cellNo · 存入时间`、取件码、参考金额、主行动「开门取件」；
//   • 已存入已支付：同上，金额词改成「实付」；
//   • 已超时：`cellNo · 存入时间`、取件码、**本次应收**（定格未收 `unpaid`；
//     `estimatedAmount` 对已超时单还在按 now() 涨，不得拿来当数）、主行动「开门取件」；
//   • 已超时且**应收未定价**（`unpaid` 为空）：无金额位、**无行动位** —— `/pickup`
//     对这一类恒 `3002`（唯一出口是管理端人工闭合），改说「需人工处理，请联系客服」；
//   • 已完成 / 超时结束 / 已结束：`cellNo · 取件时间`、无取件码、实付（超时结束用「已付」）、无行动；
//   • 已退款：不显示金额（13.9 不下发退款额，把 `payAmount` 写成「实付」等于说钱没退）；
//   • 已取消：不显示 `cellNo` 与时间（格口已释放，写了会指向一扇不属于他的门）。
//   • 待付组（`arrears`）：金额只说「待付 ¥X」（取自 `unpaid`），行动位**由宿主给词**
//     （`primaryAction`）—— 欠费单的物已经交付了，「取件」只会 `3002`；而「该不该结清」
//     是宿主用 `utils/order-amounts.ts` 判过的派生视图，卡片拿不到那个判定，也不该拿。
//
// ⚠️ **实收为 0 不画「实付 ¥0.00」**（#86）：`payAmount` 为 0 时金额位整块不渲染，
// 而不是把 0 说成一次已收的钱（`GLOSSARY.md`「实付」）。
//
// ## 四条边界
//
// 1. **组件不导航**：整卡点击只发 `tap`，卡内主行动只发 `action`。去向由宿主决定
//    （列表卡进详情 / 等待页 / 打开共享取件层），组件不知道当前页面栈。
// 2. **主行动 `catchtap`**：不冒泡到整卡，否则点「开门取件」会先跳详情。
// 3. **不搬 `orderNo` / `payNo` / `channel`**：这些字段在 DTO 里如实存在，
//    但卡片 `data` 一个都不接 —— 少搬一个字段就少一条上屏的路。
// 4. **待付行的主行动由宿主给词**（`primaryAction`）：卡片不从 `status` 推断「这行该
//    显示结清」—— 待付是**派生视图**（已交付 ∧ 未收 > 0），后端没有这个状态码，
//    拿状态码去猜只会让一张「已完成」的单长出它不该有的按钮。宿主判过之后把词传进来，
//    卡片只负责画 + 发事件。
//
// ⚠️ 本组件是纯展示 + 两个事件：不读 storage、不发请求、不碰 `wx.*`。

import { ORDER_COPY, PICKUP_SHEET_COPY } from '../../startup/copy'
import { formatOrderTimeInProgress, formatOrderTime } from '../../utils/datetime'
import { formatMoney } from '../../utils/money'
import { deliveredUnpaidAmountOf, settledAmountOf } from '../../utils/order-amounts'
import { amountViewOf, isPricedOrder, requiresManualHandling } from '../../utils/order-pricing'
import { resolveOrderStatus } from '../../utils/order-status'
import type { OrderStatusBadge } from '../../utils/order-status'
import type { OrderCardOrder } from '../../types/orders'

/** 四种版式 —— 只描述用途，不携带数据。 */
type OrderCardVariant = 'home' | 'active' | 'arrears' | 'history'

/** 格口行里 `cellNo` 与时刻之间的分隔符 —— 标点不是文案。 */
const CELL_SEPARATOR = ' · '

interface OrderCardData {
  /** 站点名 —— 三种变体的首行都显示它。 */
  siteName: string
  statusLabel: string
  statusTone: string

  /** 第二行：`cellNo` / `cellNo · 时间`；已取消为空串。 */
  cellLine: string

  /** 取件码块。 */
  showPickupCode: boolean
  pickupCodeLabel: string
  pickupCode: string

  /** 金额块。 */
  showAmount: boolean
  amountLabel: string
  amount: string

  /** 主行动 —— 只有 `active` 变体、且状态有 CTA 时出现。 */
  showAction: boolean
  actionLabel: string

  /**
   * 人工处理提示 —— 只给「取件死路」那一类单（未定价的超时单）。
   *
   * ⚠️ 它不是金额的补充说明，而是**行动位的替代**：那种单不给按钮，只说这一句
   * （见 `utils/order-pricing.ts` 的 `requiresManualHandling`）。
   */
  showHint: boolean
  hint: string
}

interface OrderCardInstance {
  data: OrderCardData & { order?: unknown; variant?: string; primaryAction?: unknown }
  setData(patch: Partial<OrderCardData>): void
  triggerEvent(name: string, detail?: Record<string, unknown>): void
}

/** 实例 → 当前订单。属性观察者落一次，事件就不依赖 `data.order` 的副本。 */
const currentOrders = new WeakMap<OrderCardInstance, OrderCardOrder>()

/** 运行时守卫：属性来自外部，形状不可信。 */
function isOrderCardOrder(value: unknown): value is OrderCardOrder {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Record<string, unknown>
  return typeof candidate['id'] === 'number' && typeof candidate['status'] === 'number'
}

/** 变体收敛 —— 未知值按 `active` 处理（列表语境下最保守）。 */
function variantOf(value: unknown): OrderCardVariant {
  if (value === 'home') return 'home'
  if (value === 'arrears') return 'arrears'
  return value === 'history' ? 'history' : 'active'
}

/**
 * 第二行 —— 只有时间与格口都确定时才拼接，避免渲染出一个悬空的「·」。
 *
 * ⚠️ **时间写法全站只有一套**（spec §14.3）：`今天 HH:mm / MM-DD HH:mm / YYYY-MM-DD HH:mm`，
 * 由 `formatOrderTime()` 唯一负责，三个变体都用它（`now` 由组件在渲染时传入）。
 * 在途行多一个「存入」前缀，那由 `formatOrderTimeInProgress()` 负责 —— 它不是第二种格式。
 *
 * ⚠️ 已取消不显示格口：格口已释放，写了会把人指向一扇不属于他的门。
 */
function cellLineOf(
  order: OrderCardOrder,
  status: OrderStatusBadge,
  variant: OrderCardVariant,
): string {
  if (status.key === 'cancelled') return ''

  const cellNo = order.cellNo

  if (variant === 'home') {
    if (order.startAt === null) return cellNo
    const time = formatOrderTime(order.startAt, new Date())
    return time === '' ? cellNo : `${cellNo}${CELL_SEPARATOR}${time}`
  }

  if (status.key === 'waitingDrop' || status.key === 'pendingPayment') return cellNo

  if (status.key === 'stored' || status.key === 'timeout') {
    if (order.startAt === null) return cellNo
    const time = formatOrderTimeInProgress(order.startAt, new Date())
    return time === '' ? cellNo : `${cellNo}${CELL_SEPARATOR}${time}`
  }

  if (order.endAt === null) return cellNo
  const time = formatOrderTime(order.endAt, new Date())
  return time === '' ? cellNo : `${cellNo}${CELL_SEPARATOR}${time}`
}

/** 取件码块 —— 只出现在「已存入未取件」；首页变体只要响应里有值就画。 */
function showPickupCodeOf(
  order: OrderCardOrder,
  status: OrderStatusBadge,
  variant: OrderCardVariant,
): boolean {
  // 待付组的单**已经交付**：物在用户手上，格口早已释放，取件码没有用处。
  if (variant === 'arrears') return false
  if (order.pickupCode === null || order.pickupCode === '') return false
  if (variant === 'home') return true
  return status.key === 'stored' || status.key === 'timeout'
}

/** 金额块 —— 逐状态矩阵；`home` 变体永远不画金额。 */
function amountOf(
  order: OrderCardOrder,
  status: OrderStatusBadge,
  variant: OrderCardVariant,
): { showAmount: boolean; amountLabel: string; amount: string } {
  const none = { showAmount: false, amountLabel: '', amount: '' }
  if (variant === 'home') return none

  // **待付的数只有一处取数**（`utils/order-amounts.ts` 的 `deliveredUnpaidAmountOf`）。
  //
  // ⚠️ 卡片拿不到 `paid`（守卫只放行 `types/` + 那个 helper），也**不许**为了它
  // 放宽守卫 ⇒ 「这一行在不在待付组」由**宿主**判（`isArrearsOrder`），
  // 卡片只问取数的那一半。两处分支（待付组 / 交错的瞬间）因此共用同一个数，
  // 不再各自内联一遍「已交付 ∧ 未收 > 0」。
  const arrears = deliveredUnpaidAmountOf(order)

  // 待付组：金额只有一个说法 —— 待付 ¥X。
  // ⚠️ 它跨 `status 3` 与 `status 4` 两种终态，所以必须排在逐状态矩阵**之前**：
  // 走下面的分支，超时结束单会说「已付」、已完成单会说「实付」，两句都是假话。
  if (variant === 'arrears') {
    if (arrears === null) return none
    return {
      showAmount: true,
      amountLabel: ORDER_COPY.unpaidLabel,
      amount: formatMoney(arrears),
    }
  }

  // 已交付 ∧ 未收 > 0 —— 不论宿主把它放在哪一组，金额位都只能说「待付」。
  // （待付组有自己的查询，交错的瞬间也可能出现在历史组；画成空白或「实付」都是假话。）
  if (arrears !== null) {
    return {
      showAmount: true,
      amountLabel: ORDER_COPY.unpaidLabel,
      amount: formatMoney(arrears),
    }
  }

  if (status.key === 'stored') {
    if (isPricedOrder(order)) {
      const settled = settledAmountOf(order)
      if (settled === null) return none
      return {
        showAmount: true,
        amountLabel: ORDER_COPY.paidLabel,
        amount: formatMoney(settled),
      }
    }
    if (order.estimatedAmount !== null) {
      return {
        showAmount: true,
        amountLabel: ORDER_COPY.referenceLabel,
        amount: formatMoney(order.estimatedAmount),
      }
    }
    return none
  }

  if (status.key === 'timeout') {
    // 已超时未取件的单**已经定价**：应收在超时置位那一刻定格，就是行上的 `unpaid`。
    // 服务端对这类单的 `estimatedAmount` 仍按 now() 现算（known bias，客户端不修），
    // 拿它当金额就是「同一屏先后两个数」。
    const view = amountViewOf(order)
    if (view.amount !== null) {
      return {
        showAmount: true,
        amountLabel: view.priced ? ORDER_COPY.receivableLabel : ORDER_COPY.referenceLabel,
        amount: formatMoney(view.amount),
      }
    }
    // `unpaid` 为 0（旧客端已通过 13.11 付清）时确认层不再画「这次要付多少」，
    // 但卡片仍可如实说「已付」而不是退回「参考」。
    // ⚠️ `view.amount === null` 时**一个数都不画**，尤其**不退回「参考金额」**：
    // 应收未定价的超时单永远定不出应收（出口是管理端人工闭合），
    // 塞一个还在涨的数就是第二种假话（#86 AC1 的例外，见 `utils/order-pricing.ts`）。
    const settled = settledAmountOf(order)
    if (settled !== null) {
      return {
        showAmount: true,
        amountLabel: ORDER_COPY.timeoutPaidLabel,
        amount: formatMoney(settled),
      }
    }
    return none
  }

  const settled = settledAmountOf(order)
  if (settled === null) return none
  if (status.key === 'timeoutEnd') {
    return {
      showAmount: true,
      amountLabel: ORDER_COPY.timeoutPaidLabel,
      amount: formatMoney(settled),
    }
  }
  if (status.key === 'completed' || status.key === 'ended') {
    return {
      showAmount: true,
      amountLabel: ORDER_COPY.paidLabel,
      amount: formatMoney(settled),
    }
  }
  return none
}

/**
 * 主行动 —— 两种来源，**宿主优先**。
 *
 * 1. **宿主给的词**（`primaryAction`，非空时生效）：待付行的「结清」是宿主判过的
 *    派生视图（`utils/order-amounts.ts`），卡片拿不到那个判定、也不该拿；
 * 2. **本组件按状态派生**：只有 `active` 变体、且状态真的有 CTA 时出现。
 *
 * ⚠️ `home` 变体**永远不画主行动**，宿主传了词也不画 —— 首页卡只是一条指路
 * （点整卡进详情），在它上面再放一颗动作按钮会让「点哪儿」变成一道选择题。
 */
function actionOf(
  status: OrderStatusBadge,
  variant: OrderCardVariant,
  hostAction: string,
): { showAction: boolean; actionLabel: string } {
  if (variant === 'home') return { showAction: false, actionLabel: '' }
  if (hostAction !== '') return { showAction: true, actionLabel: hostAction }
  if (variant !== 'active') return { showAction: false, actionLabel: '' }
  if (status.key === 'waitingDrop') {
    return { showAction: true, actionLabel: ORDER_COPY.continueWaiting }
  }
  if (status.key === 'stored' || status.key === 'timeout') {
    return { showAction: true, actionLabel: PICKUP_SHEET_COPY.pickupAction }
  }
  return { showAction: false, actionLabel: '' }
}

/** 把一行 `13.8` 订单落成渲染模型。 */
function viewOf(
  order: OrderCardOrder,
  variant: OrderCardVariant,
  hostAction: string,
): Partial<OrderCardData> {
  const status = resolveOrderStatus(order.status, order.startAt, order.endAt)
  const amount = amountOf(order, status, variant)
  // 取件死路（未定价的超时单）：**没有任何行动位**，只说一句人工处理。
  // ⚠️ `home` 变体本来就永不画主行动 —— 它没有那条死路要关，所以也不加这句话。
  const manualPickup = variant !== 'home' && requiresManualHandling(order)
  const action = manualPickup
    ? { showAction: false, actionLabel: '' }
    : actionOf(status, variant, hostAction)

  return {
    siteName: order.siteName,
    statusLabel: status.label,
    statusTone: status.tone,
    cellLine: cellLineOf(order, status, variant),
    showPickupCode: showPickupCodeOf(order, status, variant),
    pickupCodeLabel: ORDER_COPY.pickupCodeLabel,
    pickupCode: order.pickupCode ?? '',
    ...amount,
    ...action,
    showHint: manualPickup,
    hint: manualPickup ? PICKUP_SHEET_COPY.manualRequired : '',
  }
}

/** 宿主给的行动词 —— 属性来自外部，形状不可信；非字符串一律当「没有」。 */
function hostActionOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** 观察者共用：`order` / `variant` / `primaryAction` 任一变化都重画一次。 */
function refresh(
  instance: OrderCardInstance,
  order: unknown,
  variant: unknown,
  hostAction: unknown,
): void {
  const currentOrder = order === undefined ? instance.data.order : order
  const currentVariant = variant === undefined ? instance.data.variant : variant
  const currentAction =
    hostAction === undefined ? hostActionOf(instance.data.primaryAction) : hostActionOf(hostAction)
  if (!isOrderCardOrder(currentOrder)) {
    currentOrders.delete(instance)
    instance.setData({
      siteName: '',
      statusLabel: '',
      statusTone: '',
      cellLine: '',
      showPickupCode: false,
      pickupCode: '',
      showAmount: false,
      amountLabel: '',
      amount: '',
      showAction: false,
      actionLabel: '',
      showHint: false,
      hint: '',
    })
    return
  }
  currentOrders.set(instance, currentOrder)
  instance.setData(viewOf(currentOrder, variantOf(currentVariant), currentAction))
}

/** 两个事件共用：只带订单 id，不带任何业务内容。 */
function emit(instance: OrderCardInstance, name: 'tap' | 'action'): void {
  const order = currentOrders.get(instance) ?? instance.data.order
  if (!isOrderCardOrder(order)) return
  instance.triggerEvent(name, { id: order.id })
}

Component({
  properties: {
    /** `13.8` 的一行（首页卡也用它）—— 唯一的数据来源。 */
    order: {
      type: Object,
      value: {},
    },
    /** 版式：`home` / `active` / `history` / `arrears`。 */
    variant: {
      type: String,
      value: 'active',
    },
    /**
     * 宿主给的行动词 —— 非空即渲染那颗按钮（`home` 变体除外）。
     *
     * ⚠️ 待付行的「结清」只能从**这里**进来：卡片不从 `status` 推断（见文件头边界 4）。
     * 空串是缺省值，含义是「这一行没有主行动」—— 不是「用默认词」。
     */
    primaryAction: {
      type: String,
      value: '',
    },
  },

  data: {
    siteName: '',
    statusLabel: '',
    statusTone: '',
    cellLine: '',
    showPickupCode: false,
    pickupCodeLabel: ORDER_COPY.pickupCodeLabel,
    pickupCode: '',
    showAmount: false,
    amountLabel: '',
    amount: '',
    showAction: false,
    actionLabel: '',
    showHint: false,
    hint: '',
  } as OrderCardData,

  observers: {
    order(order: unknown): void {
      refresh(this as unknown as OrderCardInstance, order, undefined, undefined)
    },
    variant(variant: unknown): void {
      refresh(this as unknown as OrderCardInstance, undefined, variant, undefined)
    },
    primaryAction(action: unknown): void {
      refresh(this as unknown as OrderCardInstance, undefined, undefined, action)
    },
  },

  lifetimes: {
    attached(): void {
      // 属性默认值不触发 observer 的兜底：挂载时把当前 `order` 补落一次。
      const instance = this as unknown as OrderCardInstance
      const current = instance.data.order
      if (!isOrderCardOrder(current)) return
      currentOrders.set(instance, current)
      instance.setData(
        viewOf(
          current,
          variantOf(instance.data.variant),
          hostActionOf(instance.data.primaryAction),
        ),
      )
    },
  },

  methods: {
    /** 整卡点击 —— 只发事件；宿主决定进详情。 */
    onCardTap(): void {
      emit(this as unknown as OrderCardInstance, 'tap')
    },

    /** 卡内主行动 —— `catchtap` 已挡住冒泡；只发事件，宿主决定去等待页还是开取件层。 */
    onCardAction(): void {
      emit(this as unknown as OrderCardInstance, 'action')
    },
  },
})

// 显式标记为模块：测试用动态 import 读取 `Component()` 定义。
export {}
