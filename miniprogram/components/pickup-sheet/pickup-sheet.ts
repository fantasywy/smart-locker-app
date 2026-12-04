// **取件确认层** —— 详情底栏与订单列表卡共享的底部弹层（#65 / #82 / spec #81）。
//
// ## 它是什么，不是什么
//
// 它只做「确认取件」，**不是支付页**：取件**不再经过任何资金动作**。本组件调
// `13.23`（`POST /orders/{id}/pickup`）—— 服务端当场**定格本次应收**并下发开门指令，
// 一分钱都不收；钱此后留在订单上成为「待付」，结清是另一条路（`13.24`）。
//
// ## 确认层为什么还在
//
// 理由已经从「收钱前确认」换成「**别误触开柜**」：开门是物理不可逆动作，而且首次开门
// 就定格费用。所以它仍然要求一次点击，只是那一下不再与支付绑定。
//
// ## 金额只有两种口径：这单**定价了没有**
//
//   • **已定价**（超时单的应收在超时置位那一刻定格；已付过款的单同理）→ 「本次应收」；
//   • **未定价**（还没到定价时刻的单，金额仍随用时增长）→ 「参考金额」，永远带「参考」。
//
// 旧的三档分支（首次 / 补缴 / 重开）建立在 `13.11` 的语义上（谁付、付多少、要不要补差额），
// 而取件不收钱，那三问全部消失了。
//
// ⚠️ 两个分支的**取值**都来自 `13.8` / `13.9` 的 `estimatedAmount`：契约没有把
// `receivable` 放进订单读面（它只在 `13.23` 的响应里），所以门开之前客户端拿不到
// 「那一笔定格值」的独立副本 —— 只有标签按定价与否分开。真正的定格金额由 `13.23`
// 的响应回显（成功态用它），**客户端从不自算金额**。
//
// ## 状态机
//
//     idle → opening → success / failed
//
// 成功态只说两件事：「请取走物品并关门」（现在该干什么）与「本次 ¥X 已计入待付」
// （这一下换来了什么）。**不提开门** —— 系统能证明的只有「指令已下发」。
//
// ## 重试是安全的
//
// `13.23` 幂等（已定价不重定价，重复调用只重发开门指令）且不收钱，所以网络没回执时
// 让用户再点一次最坏只是门再开一次。**不再去核对 `13.9`**：取件成功在那份读面里没有
// 任何可回读的痕迹（`receivable` / `settled_at` 都不在），核对只能把不确定说成另一个不确定。
//
// ## 宿主边界
//
// 组件**不导航**：成功后只 `triggerEvent('success')`，由宿主决定 `redirectTo` /
// `navigateTo`。`dismiss` 只表示用户用遮罩关掉了可关的状态；`refresh` 表示来源页应刷新
// （`detail.missing=true` 时来源页应回列表，例如 `3001` / `8003`）。
//
// `paid` / `openCommandIssued` 在本文件零引用 —— 它们证明不了门开没开、也证明不了订单已结束。

import { pickupOrder } from '../../api/orders'
import { PICKUP_SHEET_COPY } from '../../startup/copy'
import { showToast } from '../../utils/feedback'
import { formatMoney } from '../../utils/money'
import { canPickupOrder } from '../../utils/order-status'
import type { PickupOrder, PickupOrderResponse } from '../../types/orders'

/** `13.23` 失败：阶段不允许（未存入 / 已闭合）、存在保管记录、超时单应收未定价（契约 §13.23）。 */
const ORDER_STATE_CHANGED = 3002

/** `13.23` 失败：费率未配置，本次需定价时（契约 §13.23）。 */
const FEES_UNAVAILABLE = 6001

/** `13.23` 失败：订单不存在（契约 §13.9 / §13.23）。 */
const ORDER_NOT_FOUND = 3001

/** `13.23` 失败：非本人订单（契约 §13.9 / §13.23）。 */
const ORDER_FORBIDDEN = 8003

/** 取件层状态机 —— 四个节点：空闲 / 请求在飞 / 成功 / 失败。 */
type PickupPhase = 'idle' | 'opening' | 'success' | 'failed'

interface PickupSheetData {
  /** `order` 有值即打开；宿主清空 `order` 即关闭。 */
  visible: boolean
  phase: PickupPhase

  /** 顶行：站点名 · 柜机码 · 格口（无订单号）。 */
  locationLine: string

  /** 金额块 —— 标签按「定价了没有」二选一，值是服务端下发的那一个数。 */
  showAmount: boolean
  amountLabel: string
  amountValue: string
  note: string

  /** 主按钮 —— `showAction === false` 时整个不渲染（死路不给重试）。 */
  actionLabel: string
  actionDisabled: boolean
  showAction: boolean

  /** 失败态。 */
  showFailure: boolean
  failureMessage: string

  /** 成功态：必须由用户点「知道了」离开。 */
  showSuccess: boolean
  successTitle: string
  showSuccessNote: boolean
  successNote: string
  successHint: string
  knowLabel: string

  /** Vant popup 的 `close-on-click-overlay` —— 请求在飞 / 成功态不可关。 */
  overlayClosable: boolean
}

interface PickupSheetInstance {
  data: PickupSheetData & { order?: unknown }
  setData(patch: Partial<PickupSheetData>): void
  triggerEvent(name: string, detail?: Record<string, unknown>): void
}

/** 一次弹层的私有运行时 —— 不进 `data`。 */
interface PickupRuntime {
  order: PickupOrder | null
}

/** 实例 → 运行时。WeakMap 不缓存业务数据，只挂当前这一单的引用。 */
const runtimes = new WeakMap<PickupSheetInstance, PickupRuntime>()

function runtimeOf(instance: PickupSheetInstance): PickupRuntime {
  let runtime = runtimes.get(instance)
  if (runtime === undefined) {
    runtime = { order: null }
    runtimes.set(instance, runtime)
  }
  return runtime
}

/**
 * 入口谓词 —— 与详情页主行动**同一条实现**（`utils/order-status.ts` 的 `canPickupOrder`）。
 *
 * ⚠️ 两处各写一遍的后果：详情页给得出主行动、弹层却打不开（或反过来）——
 * 而它们说的是同一件事：这单已经存入、还没取走。
 */
function isPickupEligible(order: PickupOrder): boolean {
  return canPickupOrder(order)
}

/**
 * **这单定价了没有** —— 金额口径的唯一判据（不再按旧的三档分支）。
 *
 *   • `payAmount` 有值：已支付定格（`13.11` 回读定格值）；
 *   • `status === 4`：超时单的应收在超时置位那一刻已定格。
 *
 * 其余（还没到定价时刻）仍会随用时增长 ⇒ 只能说「参考金额」，且永远带「参考」二字。
 * 谓词只看服务端字段，不猜金额、不比较数字。
 */
function isPricedOrder(order: PickupOrder): boolean {
  return order.payAmount !== null || order.status === 4
}

/**
 * **这单已经超时、还没取走** —— `3002` 的死路判据。
 *
 * `13.23` 对已超时未取件的单只有两种 `3002`：应收未定价（超时置位时费率未配置）与
 * 存在保管记录（物品已离柜）。两者都没有自助出口，重试必然再失败，所以这里既不给
 * 「状态已变化」那句（它暗示刷新一下就能继续），也不给重试按钮。
 */
function isTimeoutAwaitingPickup(order: PickupOrder): boolean {
  return order.status === 4 && order.endAt === null
}

/** 顶行三段之间的分隔符 —— 标点不是文案，且详情页的格口行已使用同一形态。 */
const LOCATION_SEPARATOR = ' · '

/** 顶行三段 —— 站点名 · 柜机码 · 格口；不拼订单号。 */
function locationLineOf(order: PickupOrder): string {
  return `${order.siteName}${LOCATION_SEPARATOR}${order.lockerNo}${LOCATION_SEPARATOR}${order.cellNo}`
}

/** `order` 属性是不是一份可用的取件订单视图（运行时防御，不信任外部形状）。 */
function isPickupOrder(value: unknown): value is PickupOrder {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Record<string, unknown>
  return typeof candidate['id'] === 'number' && typeof candidate['status'] === 'number'
}

/** 把 `order` 属性落成空闲态渲染模型；同时清掉上一次弹层的成功 / 失败残留。 */
function idleViewOf(order: PickupOrder): Partial<PickupSheetData> {
  const showAmount = order.estimatedAmount !== null

  return {
    visible: true,
    phase: 'idle',
    locationLine: locationLineOf(order),
    showAmount,
    amountLabel: isPricedOrder(order)
      ? PICKUP_SHEET_COPY.receivableLabel
      : PICKUP_SHEET_COPY.referenceLabel,
    amountValue: order.estimatedAmount === null ? '' : formatMoney(order.estimatedAmount),
    note: PICKUP_SHEET_COPY.confirmNote,
    actionLabel: PICKUP_SHEET_COPY.pickupAction,
    actionDisabled: false,
    showAction: true,
    showFailure: false,
    failureMessage: '',
    showSuccess: false,
    successTitle: '',
    showSuccessNote: false,
    successNote: '',
    successHint: '',
    knowLabel: PICKUP_SHEET_COPY.know,
    overlayClosable: true,
  }
}

/** `13.23` 的未收（分）→ 成功态副行；`null` / `0` 时那行整个不渲染。 */
function unpaidNoteOf(unpaid: number | null): string {
  if (unpaid === null || unpaid <= 0) return ''
  return PICKUP_SHEET_COPY.successUnpaidNote.replace('{amount}', () => formatMoney(unpaid))
}

/**
 * 成功态渲染模型。
 *
 * @param data `13.23` 的响应 —— **四个字段**，没有支付回执。
 *             副行用 `unpaid`（这次进待付的钱），不用 `receivable`：已付过的单两者不同。
 */
function successViewOf(
  order: PickupOrder,
  data: PickupOrderResponse,
): Partial<PickupSheetData> {
  const successNote = unpaidNoteOf(data.unpaid)
  return {
    visible: true,
    phase: 'success',
    locationLine: locationLineOf(order),
    showSuccess: true,
    successTitle: PICKUP_SHEET_COPY.successTitle,
    showSuccessNote: successNote !== '',
    successNote,
    successHint: PICKUP_SHEET_COPY.successHint,
    knowLabel: PICKUP_SHEET_COPY.know,
    showFailure: false,
    failureMessage: '',
    showAction: false,
    actionDisabled: true,
    overlayClosable: false,
  }
}

/** 失败态渲染模型 —— 停留、保留金额块、允许用原主按钮重试。 */
function failedViewOf(order: PickupOrder, message: string): Partial<PickupSheetData> {
  return {
    ...idleViewOf(order),
    phase: 'failed',
    showFailure: true,
    failureMessage: message,
    actionDisabled: false,
    showAction: true,
    overlayClosable: true,
  }
}

/**
 * 死路渲染模型 —— 说清「需人工处理」，**不给重试**（主按钮整个不渲染）。
 *
 * ⚠️ 遮罩仍然可关：用户必须有一个出口，只是那个出口不是「再点一次」。
 */
function blockedViewOf(order: PickupOrder): Partial<PickupSheetData> {
  return {
    ...idleViewOf(order),
    phase: 'failed',
    showFailure: true,
    failureMessage: PICKUP_SHEET_COPY.manualRequired,
    showAction: false,
    actionDisabled: true,
    overlayClosable: true,
  }
}

/** 来源页需要刷新；`missing=true` 时宿主应回列表（`3001` / `8003`）。 */
function closeAndRefresh(instance: PickupSheetInstance, missing: boolean): void {
  instance.setData({ visible: false, phase: 'idle' })
  instance.triggerEvent('refresh', { missing })
}

/** 取件失败归因 —— 每类各自决定「关不关、刷新不刷新、给不给重试」。 */
function applyFailure(
  instance: PickupSheetInstance,
  order: PickupOrder,
  error: { kind: string; code: number | null; message: string | null },
): void {
  // 没收到结果：幂等且不收款 ⇒ 让用户再点一次（不去查 13.9，那里没有取件的痕迹）。
  if (error.kind === 'network') {
    instance.setData(failedViewOf(order, PICKUP_SHEET_COPY.noResult))
    return
  }

  if (error.code === ORDER_STATE_CHANGED) {
    // 已超时未取件的单：3002 是死路（应收未定价 / 物品已离柜），如实说、不提供重试。
    if (isTimeoutAwaitingPickup(order)) {
      instance.setData(blockedViewOf(order))
      return
    }
    showToast(PICKUP_SHEET_COPY.stateChanged)
    closeAndRefresh(instance, false)
    return
  }

  if (error.code === FEES_UNAVAILABLE) {
    instance.setData(failedViewOf(order, PICKUP_SHEET_COPY.feeUnavailable))
    return
  }

  if (error.code === ORDER_NOT_FOUND || error.code === ORDER_FORBIDDEN) {
    showToast(PICKUP_SHEET_COPY.missing)
    closeAndRefresh(instance, true)
    return
  }

  // 其他业务码：服务端 message 直出；没有 message 才用兜底句。
  const message =
    error.message !== null && error.message !== '' ? error.message : PICKUP_SHEET_COPY.fallback
  instance.setData(failedViewOf(order, message))
}

/**
 * 提交取件。
 *
 * ⚠️ 防连点只保护**同一次请求在飞**：`opening` / `success` 两个态一律拒绝再次进入。
 * 失败态允许重试（`failed → opening`）—— `13.23` 幂等，重试不会重复计费。
 */
async function submit(instance: PickupSheetInstance): Promise<void> {
  const runtime = runtimeOf(instance)
  const order = runtime.order
  if (order === null) return
  if (instance.data.phase === 'opening' || instance.data.phase === 'success') {
    return
  }

  instance.setData({
    phase: 'opening',
    actionLabel: PICKUP_SHEET_COPY.opening,
    actionDisabled: true,
    showFailure: false,
    failureMessage: '',
    overlayClosable: false,
  })

  const result = await pickupOrder(order.id)
  if (!result.ok) {
    applyFailure(instance, order, result.error)
    return
  }

  instance.setData(successViewOf(order, result.data))
}

Component({
  properties: {
    /**
     * 取件订单视图 —— **有值即打开弹层**，宿主清空即关闭。
     *
     * 详情页由 `13.9` 的 `order` + `locker` 拼成，列表页直接用 `13.8` 的行。
     */
    order: {
      type: Object,
      value: {},
    },
  },

  data: {
    visible: false,
    phase: 'idle',
    locationLine: '',
    showAmount: false,
    amountLabel: '',
    amountValue: '',
    note: '',
    actionLabel: '',
    actionDisabled: false,
    showAction: false,
    showFailure: false,
    failureMessage: '',
    showSuccess: false,
    successTitle: '',
    showSuccessNote: false,
    successNote: '',
    successHint: '',
    knowLabel: '',
    overlayClosable: false,
  } as PickupSheetData,

  observers: {
    order(value: unknown) {
      const instance = this as unknown as PickupSheetInstance
      const runtime = runtimeOf(instance)

      if (!isPickupOrder(value) || !isPickupEligible(value)) {
        runtime.order = null
        instance.setData({ visible: false, phase: 'idle' })
        return
      }

      runtime.order = value
      instance.setData(idleViewOf(value))
    },
  },

  lifetimes: {
    attached() {
      // 属性默认值不触发 observer 的兜底：挂载时把当前 `order` 补落一次。
      const instance = this as unknown as PickupSheetInstance
      const current = instance.data.order
      const runtime = runtimeOf(instance)
      if (!isPickupOrder(current) || !isPickupEligible(current)) return
      runtime.order = current
      instance.setData(idleViewOf(current))
    },
  },

  methods: {
    /** 主按钮 —— 空闲 / 失败态都从这里提交取件（失败态即「重试」）。 */
    onSubmit(): void {
      void submit(this as unknown as PickupSheetInstance)
    },

    /** 成功态的唯一出口 —— 只发事件，跳转归宿主。 */
    onKnow(): void {
      const instance = this as unknown as PickupSheetInstance
      if (instance.data.phase !== 'success') return
      const order = runtimeOf(instance).order
      instance.setData({ visible: false, phase: 'idle' })
      instance.triggerEvent('success', { orderId: order?.id ?? null })
    },

    /** 遮罩点击 —— 只允许空闲 / 失败态关闭；请求在飞 / 成功态不可关。 */
    onDismiss(): void {
      const instance = this as unknown as PickupSheetInstance
      if (!instance.data.overlayClosable) return
      instance.setData({ visible: false, phase: 'idle' })
      instance.triggerEvent('dismiss')
    },
  },
})

// 显式标记为模块：本文件没有 export，但测试用动态 import 读取 Component() 定义。
export {}
