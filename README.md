# Vertex AI 多地区

在 SillyTavern 的「API 连接 → 聊天补全 → Google Vertex AI → 地区」中增加美国 `us` 和欧盟 `eu`。支持完整模式（Full / Service Account）的流式和非流式聊天。

| 选项 | Vertex AI 主机 |
| --- | --- |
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

## 使用

1. 在 API 连接中选「聊天补全 → Google Vertex AI」。
2. 认证模式选「完整 / Full」，在酒馆原生界面保存服务账号 JSON。反向代理 URL 留空。
3. 在「地区」选 `us` 或 `eu`，选择该地区可用的模型，连接后发一条消息。

浏览器沿用酒馆原生请求体和流式解析器，只把这两个地区的聊天请求交给同源插件。服务端从酒馆的密钥存储读取当前用户的服务账号，使用该账号 JSON 里的项目 ID。其他地区和来源继续走原生聊天路由。

本扩展面向 Node 版 SillyTavern 的聊天补全。安装要求有权启用 Node 服务端插件。多地区的 Express/API Key 模式、独立的语音、图像、视频和向量扩展不在支持范围内。

模型可用地区以 [Google Cloud 多区域端点文档](https://docs.cloud.google.com/gemini-enterprise-agent-platform/resources/locations?hl=zh-cn#multi-region-endpoints)为准。

部分 Gemini 请求转换逻辑源于 [SillyTavern](https://github.com/SillyTavern/SillyTavern/blob/1.19.1/src/endpoints/backends/chat-completions.js)。本项目使用 AGPL-3.0 许可。
