# 词汇感官实验室

一款 AI 驱动的视觉词汇学习原型：输入英文单词，先把词义压缩成一个可感知的方向、力量、关系或变化，再生成原创单幅手绘场景。准确优先，荒诞只在能缩短理解路径时出现。学习者先看画、说感受，最后才揭开释义和例句。

## 现在可以体验什么

- 首页与词包创建入口。
- `画面 → 感受 → 揭晓 → 例句` 四阶段学习流。
- 浏览器英文朗读。
- “场景猜词”和“一词多境”两种复习游戏。
- 无密钥演示模式：内置 `pour`、`individual`、`transfer` 和四张原创样图。
- 实时模式：语义策划、两场景设计、按需生图、本地缓存、重新构图和结构化错误提示。
- Builder Space 共享词库：固定访问密钥、词包与图片持久保存、按“单词 + 学习级别”跨词包复用。

## 启动

最简单的方式是双击 `start.command`，或在当前目录运行：

```bash
python3 server.py
```

然后打开终端显示的 `http://127.0.0.1:8779`。服务只监听本机，不依赖第三方 Python 包。

### Docker / AI Builder Space

项目根目录包含可直接构建的 `Dockerfile`。容器会监听平台注入的 `PORT`，并通过
`GET /api/health` 提供健康检查。在 AI Builder Space 部署时，平台自动注入
`AI_BUILDER_TOKEN`，服务会自动使用 `https://space.ai-builders.com/backend/v1`：
文字解析默认 `gpt-5`，图片默认 `gpt-image-1.5`，无需把平台 Token 写进仓库。

模型接口保持可切换：`VOCAB_PROVIDER` 可设为 `ai_builder`、`openrouter`、
`openai` 或 `openai_compatible`；`VOCAB_API_BASE`、`VOCAB_API_KEY`、
`VOCAB_TEXT_MODEL`、`VOCAB_IMAGE_MODEL` 可分别覆盖地址、凭证和模型。
`VOCAB_PROVIDER` 未设置而运行环境存在 `AI_BUILDER_TOKEN` 时，会自动选择
AI Builder；显式设置其他提供商时不会误用平台 Token。

组合部署在 Cindy Builder Space 时，浏览器不会直接使用模型凭证。站长另行生成一个
至少 24 位的随机访问密钥，只把其 SHA-256 摘要配置为
`SENSORY_VOCAB_ACCESS_KEY_SHA256`。验证成功后服务端签发 7 天有效的 HttpOnly
Cookie；明文访问密钥不会进入仓库、数据库、日志或浏览器存储。

该部署复用 Portal 的 PostgreSQL，新建隔离的 `vocab_*` 表保存共享词包、词条与
压缩 WebP 图片。同一个规范化单词在相同学习级别只生成一次；模型或 Prompt 升级
不会自动覆盖旧内容，只有用户明确选择“重新构图”或“重做整个词条”才会原子替换，
并同步更新所有引用该词的词包。

### 启用实时生成（OpenRouter）

默认使用 OpenRouter：语义策划为 `qwen/qwen3.7-plus`，图片为 `openai/gpt-image-2`。配置放在 macOS 当前用户的私有目录，不写入项目和 Git：

```text
~/Library/Application Support/词汇感官实验室/
├── config.json
└── openrouter.key    # 权限必须为 600
```

双击 `start.command` 时服务会自动读取这两个文件。也可用环境变量临时覆盖模型，但不要把 Key 放进命令历史：

```bash
export VOCAB_TEXT_MODEL="qwen/qwen3.7-plus"
export VOCAB_IMAGE_MODEL="openai/gpt-image-2"
```

同一条 `pouring rain` 提示词实测中，GPT Image 2 的语义中心更单一、缩略图更有力，且本次实际费用低于 Nano Banana 2，因此作为默认模型；Nano Banana 2 仍可作为速度优先的切换项。切换时服务会把 Banana 固定到已验证的 Google Vertex 端点，规避默认路由偶发的错误凭证提示。`GET /api/health` 会显示当前供应商、模型和凭证来源，但绝不返回 Key。

### 公开分享保护

ChatGPT Sites 公开版使用服务端分享口令与 D1 持久化额度。口令验证成功后写入
HttpOnly 会话 Cookie；原始 IP 不落库，只保存加盐摘要。默认每个 IP 每天最多生成
5 张、全站每天最多生成 30 张，均在北京时间零点重置。生成服务失败时会自动退还
本次预占额度。线上口令、会话密钥和摘要盐只配置为 Sites 私有环境变量。

## 图片生成不是一步 Prompt

生成链路被拆成两层：

1. `prompts/scene-director.txt` 负责选词性与高频用法，寻找物理内核，发明两个表面不同但语义一致的场景，并输出 `SCENE / IMAGE_PROMPT / USAGE_HOOK`。
2. `prompts/visual-style.txt` 负责线条、构图、颜色和图片硬约束；服务端把它与当前场景合成最终图片提示词。

其中最重要的门槛是“最低充分画面”：每个元素都必须承担核心语义或必要语境。删掉某个笑点、接收者或尺度反差后，如果词义反而更直接，就必须删掉。`pour` 的演示图因此使用 `pouring rain`：画面只保留翻扣的天空巨盆和整股向下的雨。

本轮所说的 “The Far Side 风格” 在实现中不是一个具名画风标签，而被拆成一套原创单格报刊漫画的选景逻辑：只设一个异常前提，用冷面、内部一致的视觉因果把高频用法字面化；先寻找最好笑、最戏剧化且最快命中词义的视觉转译，再经过“是否缩短理解路径”的语义闸门。人物、表情和夸张都不是默认配置，只有承担词义时才保留。最终图片 Prompt 不引用具体艺术家、角色或既有漫画。

当前视觉规则版本为 `embodied-deadpan-v2`。版本号会参与图片缓存摘要，因此新规则不会误命中旧风格图片；已有图片仍保留，只有用户主动重新生成时才替换。

## 服务接口

| 接口 | 用途 |
|---|---|
| `GET /api/health` | 返回演示/实时模式和模型名，不返回密钥 |
| `GET/POST /api/access` | 查询访问状态或用分享口令换取安全会话 |
| `GET /api/demo` | 返回内置词包 |
| `POST /api/plan` | 用严格 JSON Schema 生成词义与两个视觉场景 |
| `POST /api/generate-image` | 生成或命中本地图像缓存 |
| `GET/POST /api/packs` | 分页读取共享词包，或优先读取缓存后创建词包 |
| `POST /api/scenes/:id/regenerate` | 替换一幅场景图并同步所有词包 |
| `POST /api/entries/:id/regenerate` | 原子重做文字、两个场景与图片 |
| `GET /api/images/:id` | 鉴权后读取持久化图片 |
| `POST /api/import/legacy` | 幂等导入浏览器旧词包 |

实时语义策划通过 OpenRouter 的 OpenAI 兼容 Chat Completions API 使用 JSON Schema；图片通过 OpenRouter Image API 生成。图片生成会对暂时性 `429/5xx` 做一次重试，对安全拦截和输入错误不盲目重试。

## 测试

```bash
npm test
```

## 设计参考与原创边界

视觉工作流参考了 [Ian Xiaohei Illustrations](https://github.com/helloianneo/ian-xiaohei-illustrations) 的方法：先提炼一个认知锚点、重新发明物理隐喻、每图只表达一件事，并在生成后做视觉 QA。该项目采用 MIT License，并要求衍生文档保留名称或作者归属。

本项目没有复制其“小黑”角色、示例图片、构图或源代码；演示图片由本项目单独生成，场景提示词也要求不得模仿具体艺术家、角色或既有作品。详见 `THIRD_PARTY_NOTICES.md`。

用户提出的 The Far Side 参考同样只用于提炼高层方法：单格构图、冷面荒诞、一个不可能前提、粗粝手绘线条和宽阔留白。项目不会在图片生成 Prompt 中要求复刻其作者、角色、笑话、画面或构图。

## 主要文件

```text
词汇感官实验室/
├── index.html
├── styles.css
├── app.js
├── server.py
├── start.command
├── data/demo-wordpack.json
├── prompts/
│   ├── scene-director.txt
│   └── visual-style.txt
├── assets/
│   ├── illustrations/
│   └── generated/
└── tests/test_server.py
```
