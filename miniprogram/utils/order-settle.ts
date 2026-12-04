// **结清一笔** —— 待付组行内与订单详情底栏**共用**的一份实现（ticket #84）。
//
// ## 为什么必须共用
//
// 两处入口做的是同一件事：把一张**已交付**订单的未收收齐（`13.24`）。各写一遍的
// 后果不是重复十行，而是两条链路的**归因会分叉** —— 其中一处记得「`3002` 已结清
// 按成功处理」，另一处把它当错误弹给用户，于是同一件事在两个界面上有两种说法，
// 而「同一件事只有一个说法」正是这套界面里最贵的一条纪律（ADR-0004 §8）。
//
// ## `3002` 有两种成因，只有一种算成功
//
// 服务端「幂等的是资金，不是响应」：第二次结清返回 `3002`「已结清，无待付金额」，
// 钱一分没多扣。用户想做的事（不欠了）**已经达成** —— 此时给他错误提示等于说
// 他做错了什么，而他只是手快点了两次。⇒ 当成功处理：一句「已结清」+ 静默刷新，
// 不弹错误、不重试。
//
// 其余 `3002`（非交付型闭合 / 欠费不可计算）是真的没办成，按失败归因呈现。
// 判据只能是服务端那句话本身：**码相同、成因不同**，所以认字不认码。
//
// ## 结清不开门
//
// 物已经在用户手上。本模块**不碰**取件链路：零开门指令、零等待页、零
// `openCommandIssued`（那个字段在 `types/` 之外禁读）。响应体**一个字段都不读** ——
// 结清成功与否由请求结果决定，金额由服务端算、由下一次 `13.9` / `13.8` 回显。
//
// ## 重试口径
//
// 网络没回执 ⇒ 一句「没收到结果，请稍后重试」，**不自动重试**（结清不是资金幂等
// 响应，自动重发会把「不确定」变成两次真实扣款）。用户再点一次是安全的：
// 真已结清时重入走上面那条「已结清」，不会被当成失败。
//
// ⚠️ 本模块是**适配层**（`api/` + toast），与 `utils/scan-locker.ts` 同一分工：
// 判定在 `utils/order-amounts.ts`（谁在待付组），链路在这里（点下去发生什么）。

import { settleOrder } from '../api/orders'
import { SETTLE_COPY, SETTLE_MESSAGE_PROBE } from '../startup/copy'
import { showToast } from './feedback'
import { CODE_ORDER_STATE_CHANGED } from './order-codes'

/** 一次结清尝试的结果 —— 宿主只据此决定**要不要刷新**，别的都不需要。 */
export interface SettleOutcome {
  /** 钱有没有了掉 —— 真成功与「重入已结清」都算成功。 */
  settled: boolean
}

/**
 * 服务端那句话是不是「已结清」。
 *
 * ⚠️ 认字不认码的理由见文件头：`3002` 同时表示「已结清」「未闭合」「不可计算」，
 * 而只有第一种是「用户要的事已经发生」。
 *
 * ⚠️⚠️ 比的是**协议探针**（`SETTLE_MESSAGE_PROBE`），不是 toast 文案
 * （`SETTLE_COPY.success`）：判据一旦绑在界面上那句话上，改一句提示就会把
 * 「重复结清」重新归类成失败 —— 界面文案不该定义协议。
 */
function alreadySettled(message: string | null): boolean {
  return message !== null && message.includes(SETTLE_MESSAGE_PROBE)
}

/** 业务失败的那一句 —— 服务端给了就说服务端那句，没给才用兜底。 */
function failureTextOf(message: string | null): string {
  const text = message?.trim() ?? ''
  return text === '' ? SETTLE_COPY.fallback : text
}

/**
 * 结清**一笔**订单。
 *
 * 一次一笔、一次收足：入参只有一个订单 ID，没有金额、没有「结多少」——
 * 金额永远由服务端算（`13.24` 不读请求体）。批量结清**没有**对应函数：
 * 它会制造「3 笔成功、第 4 笔失败」的部分成功态，ADR-0004 §7 已否决。
 *
 * @param orderId 待付单的订单 ID（必须是 `isArrearsOrder` 为真的那一行）
 * @returns `settled: true` 表示这一笔已经没有未收了（含「重入已结清」）；
 *          `false` 表示没办成 —— 用户可再点一次，但**不会**自动重试
 *
 * ⚠️ 用户提示由本函数发出（成功与失败都是）：两处入口必须说同一句话，
 * 把「说哪句」留给宿主就是给分叉留口子。宿主只负责「成功后刷新自己那一屏」。
 */
export async function settleOneOrder(orderId: number): Promise<SettleOutcome> {
  const result = await settleOrder(orderId)

  if (result.ok) {
    showToast(SETTLE_COPY.success)
    return { settled: true }
  }

  if (result.error.code === CODE_ORDER_STATE_CHANGED && alreadySettled(result.error.message)) {
    showToast(SETTLE_COPY.success)
    return { settled: true }
  }

  showToast(
    result.error.kind === 'network' ? SETTLE_COPY.failed : failureTextOf(result.error.message),
  )
  return { settled: false }
}
