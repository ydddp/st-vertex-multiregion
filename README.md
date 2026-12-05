# Vertex AI 多地区

在 SillyTavern 的「API 连接 → 聊天补全 → Google Vertex AI → 地区」中增加自动切换 `auto`、美国 `us` 和欧盟 `eu`。支持完整模式（Full / Service Account）的流式和非流式聊天。

| 地区 | 请求目标 |
| --- | --- |
| `auto` | [遇到 HTTP 429 时自动切换地区](#自动切换地区) |
| `us` | 美国多地区端点 `aiplatform.us.rep.googleapis.com` |
| `eu` | 欧盟多地区端点 `aiplatform.eu.rep.googleapis.com` |

## 安装

同一个仓库包含前端扩展和服务端插件，两部分都需要安装。安装服务端插件需要有权修改 SillyTavern 的服务端配置。已在 SillyTavern 1.19.1 的 Node 版验证。

1. 在酒馆服务器的 SillyTavern 根目录运行：

   ```sh
   npm run plugins:install -- https://github.com/ydddp/st-vertex-multiregion
   ```

   在 `config.yaml` 中设置 `enableServerPlugins: true` 并重启 SillyTavern。

2. 打开酒馆的「扩展 → 安装扩展」，粘贴下面的仓库地址，安装后刷新页面。

   ```text
   https://github.com/ydddp/st-vertex-multiregion
   ```

### 更新

在酒馆扩展管理里更新前端扩展，再到 SillyTavern 根目录更新服务端插件。

```sh
git -C plugins/st-vertex-multiregion pull --ff-only
```

重启 SillyTavern 后刷新页面。

## 使用

1. 在 API 连接中选「聊天补全 → Google Vertex AI」。
2. 认证模式选「完整 / Full」，在酒馆原生界面保存服务账号 JSON。反向代理 URL 留空。
3. 在「地区」选择自动切换 `auto`，或选 `us`、`eu` 固定使用美国或欧盟多地区端点。`auto` 在 `global` 下方。
4. 选择该地区可用的模型，连接后发一条消息。各模型的地区覆盖见 [Google Cloud 多区域端点文档](https://docs.cloud.google.com/gemini-enterprise-agent-platform/resources/locations?hl=zh-cn#multi-region-endpoints)。

### 自动切换地区

首次请求从 `global` 开始，按 `global → us → eu` 尝试。插件按酒馆用户、服务账号和模型记住上次成功的地区。如果上次在 `us` 成功，下次的顺序就是 `us → eu → global`。重启服务端后，从 `global` 重新开始。

- 只有收到 HTTP `429` 才尝试下一地区。每次请求对每个地区最多尝试一次，三处都返回 `429` 时显示最后一处的错误。
- 切换后遇到 `400` 或 `404` 时，停止尝试并显示本次请求遇到的第一个 `429`。
- 流式响应一旦开始，就在当前地区继续。

可以在浏览器开发者工具的网络面板查看响应头 `X-ST-Vertex-Regions`，例如 `us>eu>global`。

## 支持范围

插件处理 Node 版 SillyTavern 中使用完整模式的 Vertex AI 聊天补全。前端沿用酒馆的请求体和流式解析器。服务端从酒馆的密钥存储读取当前用户的服务账号，并使用该账号 JSON 里的项目 ID。

其他地区和来源继续走酒馆原生聊天路由。独立的语音、图像、视频和向量扩展由酒馆各自处理。

## 许可证

本项目使用 [AGPL-3.0](LICENSE) 许可。部分 Gemini 请求转换逻辑源于 [SillyTavern](https://github.com/SillyTavern/SillyTavern/blob/1.19.1/src/endpoints/backends/chat-completions.js)。
