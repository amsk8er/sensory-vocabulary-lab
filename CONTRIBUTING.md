# Contributing

欢迎提交 Issue 和 Pull Request。

开始前请先创建独立分支，并运行：

```bash
node --check app.js
python3 -m unittest discover -s tests -v
```

请勿提交真实 API Key、生成词包、用户数据或托管平台的项目绑定。新增模型供应商时，应把凭证
留在服务端，并为默认模型、请求端点、请求头和错误处理补充测试。
