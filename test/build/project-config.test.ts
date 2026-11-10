// **开发者工具编译开关**的守卫 —— 上传链路唯一的 ES 语法降级开关。
//
// 2026-11-10 上传体验版失败：
//
//   Error: invalid file: components/cell-card/cell-card.js, 48:38
//   SyntaxError: Unexpected token ?
//     return PACKAGE_ICON_SIZES[numeric] ?? PACKAGE_ICON_SIZES[1] ?? 20;
//
// 根因、实测过程与修法见 `docs/agents/build.md` 的「上传与 ES 语法」。
//
// ⚠️ 这里只钉配置，不测编译产物：开发者工具的编译缓存不进仓库，CI 也跑不了
// 「上传」这一步；而这两个字段一旦被关掉，模拟器完全正常、只有上传才炸 ——
// 所以只能用配置断言把它钉住。

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))

interface ProjectConfig {
  setting?: {
    es6?: boolean
    enhance?: boolean
  }
}

const projectConfig = JSON.parse(
  readFileSync(join(repoRoot, 'project.config.json'), 'utf8'),
) as ProjectConfig

describe('开发者工具的 ES5 降级开关', () => {
  it('⚠️ setting.es6 与 setting.enhance 必须同开 —— 否则上传时报 SyntaxError', () => {
    // 两个字段的语义不同（ES6 转 ES5 / 增强编译），但开发者工具要求同开同关。
    // 关掉后 `??` / `?.` 会原样进入上传包，服务端编译器直接报
    // `invalid file ... Unexpected token ?`。
    expect(projectConfig.setting?.es6).toBe(true)
    expect(projectConfig.setting?.enhance).toBe(true)
  })
})
