# 词汇感官实验室 · Sites 版本

把英文词义先压缩成可感知的方向、力量、关系或变化，再用原创手绘场景帮助学习者形成视觉记忆。

当前线上版本提供：

- `pour`、`individual`、`transfer` 三词原创样图体验；
- `画面 → 感受 → 揭晓 → 例句` 四阶段学习流；
- 场景猜词、一词多境与浏览器英文朗读；
- 浏览器本地词包记录；
- 不依赖密钥、不把任何 API Key 发送到浏览器的演示模式。

## 本地运行

```bash
npm install
npm run dev
```

## 验证

```bash
npm run build
node --test tests/rendered-html.test.mjs
```
