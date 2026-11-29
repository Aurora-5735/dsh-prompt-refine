# Prompt Strengthen · 提示词增强

给 DeepSeek Harness 的输入框加一个 ✨ 按钮：点一下，把**还没发送的草稿**交给当前 Session 选中的模型，改写成更清晰、更有结构的提示词，然后原地替换草稿，并在输入卡片上方留一条可撤回的提示行。

写提示词的麻烦往往不在"想做什么"，而在"怎么把它说清楚"。这个插件把口头化的草稿整理成「目标 / 背景与约束 / 具体要求 / 期望输出」这类有层次的表述，同时**不改变你的任何要求**——它只整理表达，不做需求脑补。

![Prompt Strengthen 功能示意](docs/preview.svg)

> English: adds a ✨ button to the DSH composer. It rewrites the unsent draft into a clearer, structured prompt using the model the current Session has selected, replaces the draft in place, and offers one-click Undo. The original intent is preserved and the rewrite is kept within 1.5× the original length.

## 特点

- **只整理，不改写**：保留专有名词、路径、代码片段、数值和格式要求；不新增需求、不删减要求、不替你做决定。
- **上下文即模型**：默认使用当前 Session 已选的模型，不需要额外配 key、也不会另起一个"小模型"；需要时可在设置里固定 provider/model。
- **零痕迹**：走插件自己的 HTTP 路由，不产生 slash 命令，不在会话里留命令卡片，也不会把草稿写进会话记录。
- **一步撤回**：结果行上的「撤回」把草稿换回增强前的原文；`×` 只收起文字，不会毁掉回滚路径。
- **超限只提示**：超过 `maxGrowthRatio`（默认 1.5×）照常应用，只在提示行标注实际倍数。
- **不抢你的编辑**：请求在途时你改了草稿，结果会被丢弃并提示，绝不覆盖你后来输入的内容。

## 环境要求

| 项 | 要求 |
| --- | --- |
| DeepSeek Harness | `>=0.2.0-rc.1 <0.3.0-0`（见 `package.json` 的 `engines.dsh`） |
| 运行形态 | Web 窗口或桌面壳均可（路由以 `document.baseURI` 为基准解析） |
| 模型 | 当前 Session 已选模型，或按设置固定一个 provider + model |

无需构建、无需 `node_modules`：插件是纯 ESM 的双半包，依赖由 Harness 运行时提供。

## 安装

把本包放到本机任意位置（克隆仓库或解压），然后从**本地目录**安装，两种方式任选其一：

1. **让 Agent 装**：用 `plugin_manager` 的 `install_bundle`，`target` 传入 `prompt-strengthen` 目录的绝对路径，例如：

   ```
   <你的路径>/prompt-strengthen
   ```

2. **在界面里装**：打开 **插件（Plugins）** 面板，用「添加插件」选择本地目录 `prompt-strengthen`（不同版本的入口文案可能略有差异，认「本地目录 / local directory」即可）。

安装后刷新页面（或新开一个会话），✨ 按钮出现在输入框工具行左侧。插件同时注册两块 UI：

| 位置 | 插槽 | 内容 |
| --- | --- | --- |
| 输入框工具行左侧 | `conversation.input.left` | ✨ 按钮（28×28 圆形，与宿主 `+` 同档；排在 `+`、权限、计划之后） |
| 输入卡片上方 | `conversation.input.dock` | 一行结果提示 +「撤回」+ `×` 关闭 |

结果行挂在 `conversation.input.dock` 而不是 `conversation.composer.dock`：后者只在 `composer` 形态渲染，新建会话的空白态（hero 形态）不渲染它，撤回入口会在「第一次写草稿」这个最常见场景里消失。

卸载：在插件页停用或用 `plugin_manager` 移除。停用后按钮与提示行消失，已增强的草稿保持原样。

## 用法

1. 在输入框里写草稿（**不需要发送**）。
2. 点工具行左侧的 ✨。按钮进入忙碌态（`aria-busy`，期间禁用），输入卡片上方出现 `正在增强提示词…`。
3. 成功：草稿被原地替换；输入卡片上方出现一行

   ```
   已增强 · 312 字 → 407 字（1.3×）        [撤回]  [×]
   ```

   超过 `maxGrowthRatio` 时同一行写成 `…（1.8×，超过 1.5× 上限）`，但**照样应用**。
4. 「撤回」= 把草稿换回这一次增强之前的原文，提示行变成 `已撤回为原草稿`。
5. `×` 只收起提示文字；只要这一轮还没撤回，「撤回」按钮会继续留在原地（此时整行收缩为右侧一个按钮）。点「撤回」后提示行变成 `已撤回为原草稿`，再点一次 `×` 才整行消失。

按钮不可用或直接给提示的情况：

| 情况 | 表现 |
| --- | --- |
| 草稿为空 | 按钮禁用，`title` 提示先写点内容 |
| 正在请求 | 按钮禁用并显示忙碌态 |
| 当前 Session 还没选模型 | 提示行：`当前会话还没有选择模型，无法增强` |
| 草稿超过 `maxInputChars` | 首次点击由服务端返回 413 并在提示行写明上限；之后按钮转为禁用，`title` 提示先精简 |
| 模型服务不可用 / 超时 | 提示行给出对应错误，草稿不动 |
| 等待期间你又改了草稿 | 结果被丢弃，提示 `草稿已变化，已放弃本次结果，可重新点击增强` |
| 插件路由不可达（Host 半未装载） | 提示行：`无法连接插件服务，请稍后重试` |

## 设置项

设置位置：**设置（Settings）→ 插件（Plugins）→ prompt-strengthen**，改完即时生效。

| 设置项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `provider` | string | `''` | 路由的 provider id。留空 = 跟随当前 Session 选中的模型 |
| `model` | string | `''` | 该 provider 下的模型 id。留空 = 跟随当前 Session 选中的模型 |
| `reasoningEffort` | string | `''` | 推理强度。留空 = 用 provider 自己的默认值 |
| `maxGrowthRatio` | number | `1.5` | 超过这个倍数只在提示行标注，**不拦截**替换 |
| `timeoutMs` | number | `60000` | 单次请求超时（毫秒，实际下限 1000） |
| `maxInputChars` | number | `20000` | 接受的最长草稿，按 Unicode 码点计（一个汉字 / emoji 记 1） |
| `temperature` | number | `0.3` | 改写温度；值越低越贴近原文措辞，`0` 表示确定性输出 |
| `systemPrompt` | string | `''` | 非空时整体替换内置的中文改写指令 |

补充说明：

- `provider` / `model` / `reasoningEffort` 是 **volatile** 字段：设置页写入后立即生效，不会为改配置重启插件。三项都留空时，插件按「Session 当前模型 → 默认模型」的顺序取路由，两者都取不到就返回 `NO_MODEL_SELECTED`。
- 其余字段在**下一次请求**时生效。
- 服务端另有 64 KiB 的请求体硬上限，超过直接 413，与 `maxInputChars` 无关。
- `maxGrowthRatio` 与内置指令里的「1.5 倍」是两件事：内置 `DEFAULT_SYSTEM_PROMPT` 把 1.5 写死在指令文本里，改 `maxGrowthRatio` 只改提示行的标注与 `overLimit` 标记，不会改变模型被要求写多长。想让模型按别的比例写，得用 `systemPrompt` 覆盖指令。

## 工作原理

插件是一个 bundle 里的两半，装一次、两半各自生效：

```
prompt-strengthen/
├── index.js     Host 半：POST /prompt-strengthen/strengthen
└── client.js    Client 半：按钮 + 提示行（浏览器，无需构建）
```

**Client 半**通过 `window.__ModuleLoader__.load()` 注册，只 `require('react')`，向两个插槽注入组件，并把草稿 `POST` 给 Host。路由地址以 `document.baseURI` 的目录形式为基准解析成相对路径，因此同一份代码在 Web 窗口（`http://…`）和桌面壳（`dsh-app://app/`）里都能用——宿主自己的插件路由不发 CORS 头，只有页面同源基址能同时满足两者。请求本身有 90 秒兜底（高于 Host 默认的 60 秒），只在 Host 完全不响应时触发。

**Host 半**只依赖 `webServer`：

1. 先问 `connection.requestRejection(req)`（与官方 `open-in-app` 同一道 Host/Origin 栅栏 + 浏览器认证）；服务缺失时一律 503，fail-closed。
2. 校验 `content-type: application/json`，限长读入请求体。
3. 校验草稿非空、不超过 `maxInputChars`。
4. 解析路由：`provider`+`model` 都在就用配置，否则取 `agent.model.current()`，再兜底 `agentDefaultModel.currentSelection()`。
5. 调用 `llm.prepareCall()` + `call.stream()`，用 `BlockAssembler` 取文本块；`maxTokens = min(4096, ceil(字符数 / 2) + 256)`；`purpose: 'prompt-strengthen'` 只作为适配器透传的元数据。
6. 剥掉模型可能自带的代码围栏与「重写结果：」之类前缀，按 Unicode 码点算长度和倍数，返回文本。

接口契约：

```
POST /prompt-strengthen/strengthen
  body: { sessionId: string, draft: string }

  200: { ok: true, text, ratio, originalLength, strengthenedLength,
         maxGrowthRatio, overLimit, model: { provider, model } }
  4xx/5xx: { ok: false, code, message, ... }
```

失败码：`NO_MODEL_SELECTED`(409)、`EMPTY_DRAFT`(400)、`INPUT_TOO_LONG`(413)、`PAYLOAD_TOO_LARGE`(413)、`INVALID_JSON`(400)、`UNSUPPORTED_MEDIA_TYPE`(415)、`PROMPT_STRENGTHEN_TIMEOUT`(504)、`LLM_UNAVAILABLE`(503)、`MODEL_ERROR`(502)、`CONNECTION_UNAVAILABLE`(503)。

**为什么走 HTTP 路由而不是 slash 命令**：DSH 的 `ctx.remote.*` 是编译期白名单，第三方插件加不了命名空间；而 slash 命令会在会话里留下 `command/run` 卡片，并把整段重写结果写进 JSONL。插件自己的路由零痕迹，是官方 `dsh-host-open-in-app` 用的同一套做法。

### 内置改写指令

`systemPrompt` 留空时使用 `index.js` 里的 `DEFAULT_SYSTEM_PROMPT`，要点是四条硬约束：

1. 完整保留原始意图与全部具体要求——不新增、不删减、不改语义、不替用户做决定。
2. 长度不超过原文的 1.5 倍。
3. 使用与原文相同的语言。
4. 只输出重写后的提示词本身，不要解释、前后缀或代码围栏。

改写手法按需取舍：把隐含目标说清楚、把散落要求归类成「目标 / 背景与约束 / 具体要求 / 期望输出」、保留专有名词与代码片段、原文已清晰时只做轻微整理而不硬套模板。

想换成自己的风格（例如公司内部提示词规范、英文输出、特定模板），把整套指令写进 `systemPrompt` 即可，它会**整体替换**内置指令；此时上面四条约束不再自动生效，需要自己在指令里保留。

### 两个值得记下的设计取舍

- **结果行挂 `conversation.input.dock`，不挂 `conversation.composer.dock`**：后者只在 `composer` 形态下渲染，而新建会话的空白态是 `hero` 形态——那恰恰是"第一次写草稿"最常发生的地方，撤回入口会直接消失。
- **`×` 不删撤回记录**：关闭只收起文字，`records` 里的快照保留，撤回按钮常驻。否则误点一下 `×` 就等于永久放弃回滚。

## 隐私

- 草稿从页面发到本机插件路由（同源 `POST`），再由 Host 转给你当前选中的 provider；如果那个 provider 是云端 API，草稿按该 provider 的原有条款被处理，插件不加任何额外的转发或留存。
- 插件自身不落盘、不打日志、不记录草稿内容，也不向任何其他端点发送数据。
- 这次请求**不写入会话记录**，不会出现在消息历史里。

## 已知限制

- **会丢掉引用 chip**：`setDraft` 是纯文本替换，草稿里原有的 `@文件`、引用消息等 chip 在增强（以及撤回）之后会丢失。这是 DSH 该 API 的既定语义，插件不改内核，也无法还原。
- **撤回只保留最近一次，且只在本页面内**：快照只存在浏览器内存里，刷新页面、切走或重开会话后就没了；连续增强多次时只能回滚到最后一次。
- **超过 `maxGrowthRatio` 只提示不拦截**：它只影响提示行的标注与 `overLimit` 标记（见上文「设置项」）。
- **草稿上限按码点算**，与界面里"字数"的直觉一致（一个汉字 / emoji 记 1），但与 UTF-8 字节数无关。
- **只处理文本**：草稿里的附件、图片、结构化引用不会进入改写，也不会被还原。
- **按钮只在会话里出现**：`conversation.input.left` 是 session 作用域，尚未进入会话的空白页不渲染它。

## 故障排查

| 现象 | 可能原因 / 处理 |
| --- | --- |
| 按钮不出现 | Host 或 Client 半未装载：确认插件已启用，然后刷新页面或新开会话 |
| 点按钮提示"无法连接插件服务" | Host 半没起来（插件被停用、装载失败）或路由被代理拦截；看 DSH 日志里 `prompt-strengthen` 的装载记录 |
| 一直提示"模型响应超时" | 模型服务慢或不可达；先确认该 Session 里能正常对话，再按需调大 `timeoutMs` |
| 提示"当前会话还没有选择模型" | 在该会话里先选一个模型，或在插件设置里固定 `provider` + `model` |
| 控制台报 `loaded without registering <id>` | Client bundle 的 `__ModuleLoader__.load({ id })` 与包名不一致，通常是改包名时漏改 |

## 开发与验证

插件本身不需要构建，改动后刷新页面（或重开会话）即可。提交前建议至少跑一次语法自检；本包**没有任何第三方依赖**，不需要 `npm install`：

```bash
# Host 半（CommonJS 语法检查即可）
node --check index.js

# Client 半是浏览器 bundle：按 ESM 复制一份再检查
#   Windows (PowerShell)
   copy client.js "$env:TEMP\client.mjs"; node --check "$env:TEMP\client.mjs"
#   macOS / Linux
   cp client.js /tmp/client.mjs && node --check /tmp/client.mjs
```

`test/smoke-client.mjs` 是一个零依赖的离线冒烟测试：它用只答 `react` 的 `require` 垫片加载 `client.js`，配假插槽表、假 locale、假 React，验证「注册 id 正确 → 装了两个插槽 → 按钮/提示行渲染不抛错 → 一次完整的增强与撤回」，并用假的 `fetch` 断言请求体与路由。不需要浏览器、不需要 DSH 在跑：

```bash
node test/smoke-client.mjs
# 或
npm test
# 期望输出：smoke: 2 slots, 18 locale keys, rewrite+undo OK
```

它覆盖的是纯逻辑与渲染路径，不覆盖真实 DOM 布局与视觉——按钮尺寸、间距、焦点环这类问题仍需在界面上目视确认。

改配置字段时注意：`.volatile()` 字段在插件里拿到的是「引用」而不是值，必须经 `config[field].get()` 读取——直接 `String(config.provider)` 会得到 `'[object Object]'`。`index.js` 里所有读取都走 `readField()` / `readText()` / `readNumber()` 三个辅助函数。

## 文件

| 路径 | 作用 |
| --- | --- |
| `index.js` | Host 半：路由、选路、拼指令、调模型、计长度 |
| `client.js` | Client 半：按钮、提示行、`fetch`、`setDraft`、撤回 |
| `cordis.patch.yml` | 安装时插入的插件条目 |
| `package.json` | 包元数据、`dsh.bundle` / `dsh.client` 声明、`engines.dsh` |
| `locale/en.json`、`locale/zh.json` | 英文 / 中文界面文案与插件详情描述 |
| `docs/DETAIL.md`、`docs/DETAIL.zh.md` | 插件详情页的功能图文档（一行图片引用） |
| `docs/preview.svg` | 功能图：左「原草稿」→ 右「结构化改写」+ 撤回提示行 |
| `icon.svg` | 插件图标（36×36，自绘） |
| `test/smoke-client.mjs` | 离线冒烟测试（见上节） |

## 许可

[MIT](LICENSE) © Aurora-5735

