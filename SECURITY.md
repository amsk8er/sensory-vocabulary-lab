# Security

## API Key 安全

- AIGoCode API Key 只能配置在服务端或本机私有文件中，不能放进 `app.js`、HTML、浏览器
  `localStorage`、公开环境变量截图或 Git 提交。
- 推荐运行 `python3 scripts/configure_aigocode.py`。脚本会隐藏输入，并把 Key 保存到项目目录
  之外；在支持 POSIX 权限的系统上，文件权限会设为 `600`。
- `.env` 已被 Git 忽略。若使用 Docker 或其他托管平台，请通过平台的 Secret/Environment
  Variables 功能注入 `AIGOCODE_API_KEY`。
- 如果 Key 曾经出现在提交、日志或聊天中，请立即到 AIGoCode 控制台撤销并新建 Key。仅删除
  文件或提交不能让已经泄露的 Key 恢复安全。

## 报告漏洞

请通过 GitHub Security Advisory 私下报告可利用的安全问题，不要在公开 Issue 中附带真实
凭证、请求头、数据库内容或用户数据。
