# 词汇感官实验室

一款 AI 驱动的视觉词汇学习原型：输入英文单词，先把词义压缩成一个可感知的方向、力量、关系或变化，再生成原创单幅手绘场景。准确优先，荒诞只在能缩短理解路径时出现。学习者先看画、说感受，最后才揭开释义和例句。

## 现在可以体验什么

- 首页与词包创建入口。
- `画面 → 感受 → 揭晓 → 例句` 四阶段学习流。
- 浏览器英文朗读。
- “场景猜词”和“一词多境”两种复习游戏。
- 无密钥演示模式：内置 `pour`、`individual`、`transfer` 和四张原创样图。
- 实时模式：语义策划、两场景设计、按需生图、本地缓存、重新构图和结构化错误提示。

## 三步启动（AIGoCode）

需要 Python 3.10 或更高版本，不依赖第三方 Python 包。

```bash
git clone https://github.com/amsk8er/sensory-vocabulary-lab.git
cd sensory-vocabulary-lab
```

1. 在 [AIGoCode 控制台](https://www.aigocode.com/dashboard/console) 新建自己的 API Key。
   Key 所在模型分组需要同时包含 `gpt-5.4` 和 `gpt-image-2`。
2. 在项目目录运行安全配置向导。输入过程不会回显，脚本还会验证这两个模型是否可用：

```bash
python3 scripts/configure_aigocode.py
```

3. 启动本地服务器：

```bash
python3 server.py
```

然后打开终端显示的 `http://127.0.0.1:8779`。macOS 也可以直接双击
`start.command`。服务默认只监听本机，浏览器永远拿不到模型 Key。

配置向导把模型设置和 Key 写到项目目录之外：

```text
macOS:   ~/Library/Application Support/sensory-vocabulary-lab/
Linux:   ~/.config/sensory-vocabulary-lab/
Windows: %APPDATA%\sensory-vocabulary-lab\
```

其中 `config.json` 只含模型名和地址，`aigocode.key` 才是凭证；在 macOS/Linux 上
两者权限会设为 `600`。一个 AIGoCode Key 同时供文本策划和图片生成使用，不需要把
Key 分别配置两遍。

### 环境变量与其他兼容供应商

Docker 或托管环境可把 `.env.example` 复制成未跟踪的 `.env`，再通过运行器的
Secret 功能设置 `AIGOCODE_API_KEY`。本地直接运行时推荐使用上面的配置向导。

服务仍支持 `ai_builder`、`openrouter`、`openai` 和 `openai_compatible`。可通过
`VOCAB_PROVIDER`、`VOCAB_API_BASE`、`VOCAB_API_KEY`、`VOCAB_TEXT_MODEL`、
`VOCAB_IMAGE_MODEL` 覆盖默认值。AIGoCode 的兼容地址为
`https://api.aigocode.com/v1`，默认文本模型为 `gpt-5.4`，图片模型为
`gpt-image-2`。

## 开源版与生产环境的边界

这个仓库只发布可独立运行的通用源码、原创演示资源和脱敏配置模板，不包含：

- 任何 AIGoCode、OpenRouter、AI Builder 或站点访问密钥；
- 生产数据库、用户词包、缓存图片、访问日志或额度记录；
- ChatGPT Sites / Builder Space 的项目 ID、部署变量和线上回滚状态。

`assets/generated/` 和所有 `.env`、`*.key` 均被 Git 忽略。若要公开部署，请让模型
Key 只存在于服务端 Secret 中，并自行增加登录、限额、滥用防护和持久化存储；不要把
本机版本直接暴露到公网。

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
| `GET /api/demo` | 返回内置词包 |
| `POST /api/plan` | 用严格 JSON Schema 生成词义与两个视觉场景 |
| `POST /api/generate-image` | 生成或命中本地图像缓存 |

实时语义策划通过 OpenAI 兼容的 Chat Completions API 使用 JSON Schema；图片通过
`images/generations` 生成。图片生成会对暂时性 `429/5xx` 做一次重试，对安全拦截和
输入错误不盲目重试。

## 测试

```bash
node --check app.js
python3 -m unittest discover -s tests -v
```

完整的站点适配器另有 Node 构建测试，可运行 `npm ci && npm test`。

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
├── scripts/configure_aigocode.py
├── data/demo-wordpack.json
├── prompts/
│   ├── scene-director.txt
│   └── visual-style.txt
├── assets/
│   ├── illustrations/
│   └── generated/
├── tests/test_server.py
├── SECURITY.md
└── LICENSE
```
