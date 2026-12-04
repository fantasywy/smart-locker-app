// **有欠费拦新单**（契约码 `5005`）的**唯一**判定点与唯一处置（#85 / ADR-0004 §6）。
//
// ## 为什么判定与处置都只有这一份
//
// `5005` 会在**三处**返回：新建订单（`13.7` 柜机页）、创建预约（`13.12`）、
// 开始使用预约（`13.15`）。三处的失败形态各不相同（页内红字 / toast），但
// 「这是不是有欠费」与「接下来弹什么、跳到哪」必须只有一种答案 —— 否则
// 「你有 N 笔待付」这句人话会长出三个版本，而它们会随着后续改动各自漂移。
//
// ⚠️ 请求层**不**把 `5005` 归一成特殊 `kind`（`request/normalize.ts` 只有 `5004`
// 一个特判）：它到页面就是普通 `kind: 'business'` + 服务端 message。
// ⇒ 判定只能显式比 `code`，而且只允许在**这里**比一次（页面调 `isArrearsBlocked()`，
// 不各自写 `error.code === 5005`）。
//
// ## 为什么按钮不提前置灰、也不预查汇总
//
// 「能不能下单」只有服务端能裁决。前端先查 `13.25` 再置灰会让同一件事出现**两个真值**：
// 汇总可能是过期的（用户刚在别处结清），于是「明明没欠费却点不动」。
// ⇒ 本模块**只在收到 `5005` 之后**被调用（它是拦截的**结果**，不是前置条件）。
//
// ## 为什么取件链路上没有它
//
// 拿用户的物品当抵押催收，法律与舆情风险都远大于那几十块钱（#81 问题陈述）。
// `5005` 也**不会**由 `/pickup` / `/settle` / 支付端点返回 ⇒
// `components/pickup-sheet`、`pages/waiting`、`api/orders.ts` 的取件路径
// 一律不 import 本模块（`test/startup/conventions.test.ts` 有源码守卫）。

import { getArrears } from '../api/orders'
import { ARREARS_GATE_COPY, CONFIRM_COPY, ORDER_LIST_PATH } from '../startup/copy'
import { confirm } from './feedback'
import { requestOrderListTab } from './order-list-intent'

/** `13.7` / `13.12` / `13.15` 的「存在未结清费用」 —— 有欠费拦新单（契约 `5005`）。 */
const CODE_ARREARS_BLOCKED = 5005

/**
 * 判定只读 `code` 一个字段 —— 同一个形状被三页的本地 `ActionFailure` 满足
 * （页面**不**认识请求层类型；见各页 `interface ActionFailure`）。
 */
interface ArrearsFailure {
  code: number | null
}

/**
 * 这一次失败是「有欠费被拦下」吗。
 *
 * ⚠️ 只看 `code`，**不看 message**：服务端文案是 `5005` 的一个 symptom，
 * 同一句话在别的码上也可能出现（`3002` 就有两种 message）。
 */
export function isArrearsBlocked(error: ArrearsFailure): boolean {
  return error.code === CODE_ARREARS_BLOCKED
}

/** 一次拦截的处置结果 —— 页面按自己的形态留痕（页内红字 / toast）。 */
export interface ArrearsGateResult {
  /**
   * 实际显示的那句话 —— 带笔数，或汇总取不到时的降级句。
   *
   * 页面拿它写页内红字 / 发 toast：**同一句**在弹窗与页内出现，
   * 不能让用户在两处读到对同一件事的两种说法。
   */
  message: string
  /** 用户是否选了「去结清」（已由本模块完成跳转）。 */
  settleRequested: boolean
}

/**
 * 弹窗说清「为什么被拦 + 去哪」——**唯一的处置**。
 *
 * 流程：取笔数（`13.25`）→ 弹窗「你有 N 笔待付，请先结清」+「去结清」/「取消」
 * → 选了「去结清」就先把意图写进内存、再 `switchTab` 到订单 tab
 * （待付组由目标页 `onShow` 切过去；`switchTab` 带不了参数）。
 *
 * @returns 实际显示的句子 + 用户的选择，供页面按各自形态留痕
 *
 * ⚠️ **汇总失败也弹窗**：拦截已经发生了，拿不到 N 只是少一个数字
 * （ADR-0004 §6 / plan.md 裁定 ⑦）。
 * ⚠️ `orderCount <= 0` 同样降级成不带笔数：服务端刚说「有未结清费用」，
 * 汇总却说 0 笔 —— 此时念「你有 0 笔待付」是在拿一个自相矛盾的数当人话。
 */
export async function presentArrearsGate(): Promise<ArrearsGateResult> {
  const arrears = await getArrears()
  const message =
    arrears.ok && arrears.data.orderCount > 0
      ? ARREARS_GATE_COPY.body.replace('{count}', () => String(arrears.data.orderCount))
      : ARREARS_GATE_COPY.bodyWithoutCount

  const settleRequested = await confirm({
    message,
    confirmText: ARREARS_GATE_COPY.settleAction,
    cancelText: CONFIRM_COPY.cancel,
  })

  if (settleRequested) {
    // ⚠️ 顺序：**先**设意图、**再**切 tab —— 反过来目标页 `onShow` 已经跑完，
    // 意图会留到下一次进入列表时才生效（见 `utils/order-list-intent.ts`）。
    requestOrderListTab('arrears')
    wx.switchTab({ url: `/${ORDER_LIST_PATH}` })
  }

  return { message, settleRequested }
}
