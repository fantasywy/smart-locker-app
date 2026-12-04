// **订单金额口径** —— 「这单**定价了没有**」的唯一实现（ticket #82；#86 复用）。
//
// 词表（`GLOSSARY.md`「金额」一节）：
//
//   • 尚未定价（仍随用时增长）→ **参考金额** `estimatedAmount`，永远带「参考」二字；
//   • 已定价、取件前后        → **本次应收**；
//   • 已交付 ∧ 未收 > 0       → **待付** `unpaid`；
//   • 结清之后                → **实付** `payAmount`。
//
// ## 为什么超时单的「本次应收」取 `unpaid` 而不是 `estimatedAmount`
//
// `13.8` / `13.9` 的 `estimatedAmount` 对**任何**「已存入未结算」的单都按 `now()` 现算 ——
// 包括已超时的单（超时部分的 `overtimeFee` 会继续长）。而超时单的应收在超时置位那一刻
// 就定格了：契约把那一笔放在行上的 `unpaid`（支 A 口径
// `max(0, 定格应收 − 净实收 − 已核销)`），它也正是取件之后要进「待付」的那个数。
//
// ⇒ 拿 `estimatedAmount` 当「本次应收」会让同一屏先后出现两个数
//   （确认层一个还在涨的数、成功态一个定格数）—— ADR-0004 背景 §6 早就点名了这个坑。
//
// ⚠️ 客户端**从不自算金额**：这里只做口径选择，数字一律来自服务端字段。
// ⚠️ 本模块是纯函数：不碰 `wx.*`、不读时钟、不写 storage。

import { isTimeoutAwaitingPickup } from './order-status'
import type { OrderStatus } from '../types/orders'

/** 参与金额口径判定的服务端字段 —— `PickupOrder` / `13.8` 行 / `13.9` 的 `order` 块都满足。 */
export interface OrderAmountFields {
  status: OrderStatus
  startAt: string | null
  endAt: string | null
  /** 累计实收（分）；未支付为 `null`。 */
  payAmount: number | null
  /** 当前时长预估（分）；已结算 / 未存入为 `null`。**已超时的单它还在涨**。 */
  estimatedAmount: number | null
  /** 未收（分）；未闭合超时单 = 定格应收 − 净实收 − 已核销，其余口径见契约 §13.8。 */
  unpaid: number | null
}

/** 金额位的口径与取值 —— 页面只管把 `amount` 格式化上屏。 */
export interface OrderAmountView {
  /** `true` ⇒ 金额位说「本次应收」；`false` ⇒ 只能说「参考金额」（带「参考」二字）。 */
  priced: boolean
  /** 要显示的数（分）；`null` ⇒ 整行不渲染（不是 0，也不是「暂不可用」）。 */
  amount: number | null
}

/**
 * **这单定价了没有** —— 金额口径的唯一判据。
 *
 *   • 未闭合的超时单：应收已在超时置位那一刻定格；
 *   • 已支付定格的正常单（`payAmount` 有值）：`13.8` / `13.9` 回读定格值。
 *
 * 其余（还没到定价时刻）的金额仍随用时增长 ⇒ 只能说「参考金额」。
 */
export function isPricedOrder(order: OrderAmountFields): boolean {
  if (isTimeoutAwaitingPickup(order)) return true
  return order.payAmount !== null
}

/**
 * 取件确认层的金额位 —— 口径 + 那个数。
 *
 * ⚠️ 超时单的 `unpaid` 为 `null`（应收未定价）或 `0`（旧客端已通过 `13.11` 付清）时，
 * `amount` 为 `null`：前者是「未知 ≠ 零」，后者是「这次不用再付」—— 两种都不该画一个数。
 */
export function amountViewOf(order: OrderAmountFields): OrderAmountView {
  if (isTimeoutAwaitingPickup(order)) {
    const unpaid = order.unpaid
    return { priced: true, amount: unpaid !== null && unpaid > 0 ? unpaid : null }
  }
  return { priced: isPricedOrder(order), amount: order.estimatedAmount }
}

/**
 * **取件死路** —— 已超时未取件，而这一单的应收**定不下来**（`amountViewOf().amount === null`）。
 *
 * 服务端对这类单是 fail-closed：`13.23` 与 `13.11` 同口径拒绝（`3002`），
 * 唯一出口是管理端人工闭合（`markTimeout` 是超时单唯一的定价事件）。
 * ⇒ 取件入口**在任何屏上都不得出现**：每点一次都是一条永远不会成功的路。
 *
 * ## 谁来消费
 *
 * 卡片（`components/order-card`）与详情底栏（`pages/order-detail`）都问本谓词，
 * 拿到 `true` 就**不画行动位**，改说 `PICKUP_SHEET_COPY.manualRequired` 那一句
 * （按引用取值，不另写）。判据只有这一处 —— 页面里不再拼
 * `isTimeoutAwaitingPickup && !isPriced` 之类的第二份写法。
 *
 * ⚠️ `amount === null` 覆盖两种「没有数」：`unpaid` 为 `null`（应收未定价 —— 未知 ≠ 零）
 * 与 `unpaid <= 0`（旧客端已通过 `13.11` 付清）。两者都定不出「这一单还差多少」，
 * 因此都不该给一个会失败的行动位。
 */
export function requiresManualHandling(order: OrderAmountFields): boolean {
  return isTimeoutAwaitingPickup(order) && amountViewOf(order).amount === null
}
