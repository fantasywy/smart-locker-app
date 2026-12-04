# 本地构建

小程序依赖 `@vant/weapp`，它的组件代码不在源码树里，而由微信开发者工具的「构建 npm」生成到 `miniprogram/miniprogram_npm/`。该目录被 gitignore，所以**每次干净检出都要重建**。

## 步骤

```bash
pnpm install
# 微信开发者工具 → 工具 → 构建 npm
pnpm verify:npm   # 退出码 0 再打开模拟器
```

构建前跑 `pnpm verify:npm` 也安全：它会直接指出构建产物目录不存在。

## 不构建会怎样

模拟器启动失败，报 `miniprogram/pages/index/index.json: ["usingComponents"]["van-toast"]: "@vant/weapp/toast/index" … 路径下未找到组件`。这条报错只列候选路径、不指向根因，容易误判成路径写错。`pnpm verify:npm` 把同一事实提前成一条断言，并检查构建产物内部的相对 `require`（如 `transition/index.js` → `../mixins/transition`），能抓到「构建跑完了但产物不全」这种静默失败。

## 上传与 ES 语法：`setting.es6` / `setting.enhance` 必须同开

`project.config.json` 里 `setting.es6` 与 `setting.enhance` 一旦关掉，模拟器仍然一切正常，但**上传体验版会失败**：

```text
Error: invalid file: components/cell-card/cell-card.js, 48:38
SyntaxError: Unexpected token ?
  return PACKAGE_ICON_SIZES[numeric] ?? PACKAGE_ICON_SIZES[1] ?? 20;
```

上传服务端的编译器不认 `??` / `?.` 这类 ES2020 语法；`??` 在它那里直接是语法错误。`cell-card` 只是上传扫描到的第一个文件 —— 源码里共有 20 个 `.ts` 模块带 `?.` / `??`（`icon` / `request` / `nearby` …），会接着报。删源码里的 `??` 不是修法。

也不是 `tsconfig` 的事：开发者工具的 typescript 编译插件**不读** `compilerOptions.target`（实测把它改成 ES5，产物里仍是 `const` + `??`），语法级别只能在开发者工具的编译开关这一层降。

`es6` 与 `enhance` 同开时，编译产物会经 Babel 转成 ES5（`a ?? b` 变成 `a !== null && a !== void 0 ? a : b` 这类判空三元），上传才通过。`test/build/project-config.test.ts` 有一条配置守卫钉住这两个字段；`project.private.config.json` 是本机覆盖（gitignore），如果它在 `setting` 里把这两个字段改回 `false`，同样会失效。

## `@vant/weapp` 的废弃 API patch

`@vant/weapp@1.11.7` 的 `common/version.js` 直接调用 `wx.getSystemInfoSync()` —— 该 API 自基础库 2.20.1 起废弃，开发者工具每次启动都会打印 `wx.getSystemInfoSync is deprecated...`。当前锁定的 1.11.7 仍直接调用它，所以仓库用 pnpm patch 把这一处改成 `getWindowInfo` / `getDeviceInfo` / `getAppBaseInfo` 合成。新接口自基础库 2.20.1 起提供；本项目的调试基线是 `project.config.json` 的 `libVersion: 2.32.3`，patch 不保留旧接口兜底（低于 2.20.1 的客户端不受支持）：

- patch 文件：`patches/@vant__weapp@1.11.7.patch`（只改 `lib/common/version.js` —— `@vant/weapp` 的 `miniprogram` 字段指向 `lib`，`dist` 不参与构建）
- 接线：`pnpm-workspace.yaml` 的 `patchedDependencies`
- 守卫：`test/build/vant-system-info.test.ts`

`pnpm install` 会自动应用 patch；如果 `node_modules/@vant/weapp/lib/common/version.js` 里没有 `wx.getWindowInfo`，说明 install 没走 patch 配置。改完依赖**必须重跑「构建 npm」**：`miniprogram_npm/` 是构建产物，不会自动跟随 `node_modules` 更新。`pnpm verify:npm` 也会检查构建产物里的 `common/version.js` 是否带 patch。

## nodeLinker

微信开发者工具只按 npm 的扁平目录跟随依赖，所以 pnpm 必须用 hoisted 布局。**pnpm 12 不再读取 `.npmrc` 的 `node-linker`**，配置写在 `pnpm-workspace.yaml` 的 `nodeLinker: hoisted`。

改完 `pnpm install` 后自检：

```bash
pnpm config get node-linker            # hoisted
ls -ld node_modules/@vant/weapp        # 真实目录，不是符号链接
```

2026-10-24 在 hoisted 布局下重跑「构建 npm」：466 个文件与 `@vant/weapp/dist` 逐一对齐，`pnpm verify:npm` 262 项全过。
