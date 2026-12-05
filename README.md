# Vertex AI 多地区

在 SillyTavern 的「API 连接 → 聊天补全 → Google Vertex AI → 地区」中增加自动切换 `auto`、美国 `us` 和欧盟 `eu`。支持完整模式（Full / Service Account）的流式和非流式聊天。

| 选项 | Vertex AI 主机 |
| --- | --- |
| `auto` | 首次从 `global` 开始，之后优先尝试上次成功的地区，遇到 HTTP 429 按 `global → us → eu → global` 循环 |
| `us` | `aiplatform.us.rep.googleapis.com` |
| `eu` | `aiplatform.eu.rep.googleapis.com` |

## 安装

同一个仓库包含前端扩展和服务端插件，需要分别安装。需要能管理 SillyTavern 服务端。已在 SillyTavern 1.19.1 的 Node 版验证。

1. 在酒馆服务器的 SillyTavern 根目录运行：

   ```sh
   npm run plugins:install -- https://github.com/ydddp/st-vertex-multiregion
   ```

   在 `config.yaml` 中设置 `enableServerPlugins: true` 并重启 SillyTavern。

2. 打开酒馆的「扩展 → 安装扩展」，粘贴下面的仓库地址，安装后刷新页面。

   ```text
   https://github.com/ydddp/st-vertex-multiregion
   ```

已装过旧版时，在酒馆里更新前端扩展。在服务端运行 `git -C plugins/st-vertex-multiregion pull --ff-only`，重启服务端后刷新页面。

## 使用

1. 在 API 连接中选「聊天补全 → Google Vertex AI」。
2. 认证模式选「完整 / Full」，在酒馆原生界面保存服务账号 JSON。反向代理 URL 留空。
3. 在「地区」选 `auto`、`us` 或 `eu`，选择可用的模型，连接后发一条消息。`auto` 在 `global` 下方。

选 `auto` 时，服务端按酒馆用户、服务账号和模型记住最近成功的地区。例如上次在 `us` 成功，下次按 `us → eu → global` 尝试。这个记录保存在内存中，重启后从 `global` 开始。

收到 HTTP 429 才切到下一地区，每个地区在一次请求中最多尝试一次。三处都返回 429 时，显示最后一个地区的错误。切换后若收到 400 或 404，则停止并显示本次请求遇到的第一个 429。流式响应开始后在当前地区继续。响应头 `X-ST-Vertex-Regions` 记录实际尝试顺序，例如 `us>eu>global`。

浏览器沿用酒馆原生请求体和流式解析器，将这三个选项的聊天请求交给同源插件。服务端从酒馆的密钥存储读取当前用户的服务账号，使用该账号 JSON 里的项目 ID。其他地区和来源继续走原生聊天路由。如果需要固定在美国或欧盟处理，请选对应的固定地区。

本扩展面向 Node 版 SillyTavern 的聊天补全。安装要求有权启用 Node 服务端插件。新增地区选项适用于完整模式。独立的语音、图像、视频和向量扩展不在支持范围内。

模型可用地区以 [Google Cloud 多区域端点文档](https://docs.cloud.google.com/gemini-enterprise-agent-platform/resources/locations?hl=zh-cn#multi-region-endpoints)为准。

部分 Gemini 请求转换逻辑源于 [SillyTavern](https://github.com/SillyTavern/SillyTavern/blob/1.19.1/src/endpoints/backends/chat-completions.js)。本项目使用 AGPL-3.0 许可。
