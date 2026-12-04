// **待付（欠费）读模型** —— 订单行上 `unpaid` / `paid` 的**唯一**消费点（#83 裁定 ②）。
//
// ## 口径（ADR-0004 §10 / GLOSSARY「待付」）
//
// 待付 = **已交付 ∧ 未收 > 0**，是一个**派生视图**，不是生命周期阶段：
// 它跨 `status 3`（已完成）与 `status 4`（超时结束），后端没有对应状态码。
// 交付的证据只有一个 —— `endAt` 有值（`GLOSSARY` 「关门落定」：取件关门才交付）。
// ⇒ **未取件的超时单不进待付组**，它还在「进行中」里。
//
// ## 为什么 `paid` 只允许出现在本文件里
//
// 契约里 `paid` 有**两种含义**，长得一模一样但语义完全不同：
//
//   • `13.11` / `13.24` 响应里的 `AppPayVO.paid` —— **支付回执**（「这一笔付过了」）；
//   • `13.8` / `13.9` 订单行里的 `paid` —— **欠费读模型**，后端按
//     `paid = unpaid == null ? null : unpaid == 0` 算好下发（ADR-0004 背景 4）。
//
// 既有守卫（`test/startup/conventions.test.ts` 的「`paid` / `openCommandIssued` 零引用」）
// 禁的是**第一种**用法被页面拿去判「门开没开 / 订单终局」——那条禁令必须继续成立：
// 支付回执证明不了物理世界发生了什么。但**第二种**是订单行上的一个金额口径，
// 得有人读。⇒ 守卫的允许清单里收窄到 `miniprogram/types/` **加上本文件**，
// 页面 / 组件 / `api/` 一律不直接碰 `paid`，它们问本模块「这张单在待付组吗」；
// 需要在金额位上画那个数的地方（卡片）再问 `deliveredUnpaidAmountOf()` 取数 ——
// 「判」与「取数」都在本文件，只是拆成两步（见那个函数的说明）。
//
// ## 判据
//
//   已交付（`endAt` 非空）∧ `paid === false` ∧ `unpaid > 0`
//
// ⚠️ `paid !== false`（`null` / `true`）⇒ **不在待付**：`null` 是「还没有欠费信息」，
// 而「说用户欠钱」这件事必须由服务端说两遍（`unpaid > 0` 且 `paid === false`）——
// 客户端不猜、不按 `payAmount` 反推，金额永远服务端算（plan.md 契约要点）。
//
// ⚠️ 本模块是纯函数：不碰 `wx.*`、不读时钟、不写 storage。

import { ARREARS_COPY } from '../startup/copy'
import { formatMoney } from './money'

/**
 * 待付判定的入参形状 —— 只有这三个字段参与（`OrderSummary` 天然满足）。
 *
 * ⚠️ 刻意不要求 `id` / `status`：待付是**派生视图**，不看状态码。
 * 让判定层依赖 `status` 就等于把「后端状态机」和「欠费」两件事重新绑在一起。
 */
export interface ArrearsFields {
  /** 交付时刻 —— 取件关门后才有值；为空表示物还在柜里。 */
  endAt: string | null
  /** 未收金额（分）—— 已交付未结清时 > 0；没有欠费信息为 `null`。 */
  unpaid: number | null
  /** 欠费读模型 —— `unpaid == null ? null : unpaid == 0`（见文件头）。 */
  paid: boolean | null
}

/** 这张单**在待付组**吗（已交付 ∧ 未收 > 0）。 */
export function isArrearsOrder(order: ArrearsFields): boolean {
  if (order.endAt === null) return false
  if (order.paid !== false) return false
  return (order.unpaid ?? 0) > 0
}

/**
 * **金额位上的待付数**（分）—— 已交付（`endAt` 有值）∧ 未收 > 0，否则 `null`。
 *
 * ## 为什么把「取数」与「判」分开
 *
 * `arrearsAmountOf()` 必须自己判，因此需要 `paid`；而 `paid` 的守卫只放行
 * `miniprogram/types/` **加本文件**（见文件头）—— 卡片拿不到它，也**不许**
 * 为了它放宽守卫。⇒ 判据仍只有一条、仍住在本文件，但拆成两步：
 *
 *   • 宿主先判「这一行在待付组吗」（`isArrearsOrder`，它读 `paid`）；
 *   • 需要那个数的地方（组里的卡片）只问本函数取 —— 它只回答
 *     「已交付 ∧ 未收 > 0 时是多少」，**不回答「欠不欠」**。
 *
 * ⚠️ 卡片因此不是判据的第二个家：它没有 `paid`，也不可能自己拼出 `isArrearsOrder`。
 */
export function deliveredUnpaidAmountOf(order: {
  endAt: string | null
  unpaid: number | null
}): number | null {
  if (order.endAt === null) return null
  const unpaid = order.unpaid
  return unpaid !== null && unpaid > 0 ? unpaid : null
}

/**
 * 待付金额（分）—— 不在待付组时为 `null`。
 *
 * ⚠️ 只从 `unpaid` 取，不从 `payAmount` 反推：欠费单的 `payAmount` 是空或 0，
 * 「本次应收 − 实收」的减法由服务端做（GLOSSARY「待付」）。
 */
export function arrearsAmountOf(order: ArrearsFields): number | null {
  if (!isArrearsOrder(order)) return null
  return deliveredUnpaidAmountOf(order)
}

/**
 * **结清之后的实付额**（分）—— `payAmount` 为空或 **0** 时返回 `null`。
 *
 * ⚠️ 0 不画成「实付 ¥0.00」：`GLOSSARY.md`「实付」明确欠费单上没有实付可言，
 * 把 0 写成一个已收金额是句假话（#86 AC4：「实付 ¥0」在全站不再出现）。
 * 金额位该说「待付」的时候由 `arrearsAmountOf` 负责，这里只回答「收过钱没有」。
 */
export function settledAmountOf(order: { payAmount: number | null }): number | null {
  const payAmount = order.payAmount
  return payAmount !== null && payAmount > 0 ? payAmount : null
}

/**
 * 待付汇总条的一句话 —— 「待付 N 笔 · ¥X」。
 *
 * `13.25` 只回 `{orderCount, totalUnpaid}`：**N 与总额都是服务端的事实**，
 * 比「已加载的行」更全（待付查询是分页的），所以不按渲染条数自己数。
 *
 * @returns 汇总句；`orderCount <= 0` 时返回空串（没有欠费就没有这一条）
 */
export function arrearsSummaryOf(summary: { orderCount: number; totalUnpaid: number }): string {
  if (summary.orderCount <= 0) return ''
  return ARREARS_COPY.summary
    .replace('{count}', () => String(summary.orderCount))
    .replace('{amount}', () => formatMoney(summary.totalUnpaid))
}
