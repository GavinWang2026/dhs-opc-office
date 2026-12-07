# DHS OPC Office

> 一个把 AI 同事放进 3D 办公室的实验性项目。
>
> 基于 Three.js、原生 JavaScript 和 DeepSeek Bot 本地网关。

在办公室里走动、与同事私聊、组建团队、派发任务、查看会议纪要，并集中预览 AI 生成的文件。

本项目是独立的第三方界面，不是 DeepSeek 官方产品。

## 功能

- 可旋转、缩放和走动的 3D 办公室
- AI 同事、群聊和独立私聊
- 新建同事、编辑资料、调整群成员、删除同事或群聊
- 任务派发、状态跟踪、失败重试和回复确认
- 会议记录与任务数据的本地备份、导入和合并
- 产物文件浏览、预览、下载和定位
- 提示音开关、光线切换和移动端布局
- 弹窗焦点管理、键盘操作和基础离线缓存
- 本地网关请求超时、读请求重试和会话隔离

## 环境要求

- Node.js 20.19+ 或 22.12+
- npm
- 如需连接真实 AI 同事，需要自行运行 DeepSeek Bot / dsh-bots，并在 `127.0.0.1:7331` 提供本地网关

没有网关时，也可以进入演示办公室体验基础界面。

## 本地开发

```bash
npm ci
npm run dev
```

打开：

```text
http://127.0.0.1:5188
```

开发服务器会把 `/gw` 代理到：

```text
http://127.0.0.1:7331
```

如需修改网关地址：

```bash
DSH_GATEWAY_URL=http://127.0.0.1:7331 npm run dev
```

如果开发网关需要鉴权，可通过 `DSH_GATEWAY_TOKEN` 注入令牌。不要把真实令牌写进源码或提交到 GitHub。

## 生产构建与本地运行

```bash
npm run build
node server.mjs
```

打开：

```text
http://127.0.0.1:5189
```

可通过 `PORT` 修改端口：

```bash
PORT=8080 node server.mjs
```

本地服务默认只监听 `127.0.0.1`。请不要把它直接暴露到公网。

## 产物目录

默认读取：

```text
~/.dsh-bots/box-workspace
```

可以通过环境变量覆盖：

```bash
DSH_ARTIFACT_ROOT=/path/to/workspace node server.mjs
```

也可以使用 `SAND_DATA_ROOT` 修改默认数据根目录。产物接口限制在指定目录内，并支持文本、图片、音频、视频、PDF 和压缩包等常见类型。

## 测试

```bash
npm test
```

测试使用 Node.js 内置测试运行器，覆盖：

- 音频开关与异常处理
- 备份校验、合并和损坏记录隔离
- 团队资料、成员变更和删除清理
- 网关超时、重试与发送编号
- 任务回复归属和重试策略
- 产物路径安全、Range 请求和畸形 URL

## 数据与隐私

- 任务、会议纪要和界面设置保存在浏览器 `localStorage` 中。
- 清除浏览器数据可能删除本地任务和纪要，请定期使用任务看板的“导出”功能备份。
- 同事、群聊和聊天记录由你自己的 DeepSeek Bot 服务管理。
- 本项目没有账号系统、云同步或远程遥测。
- 公开截图或演示前，请先隐藏真实聊天、同事 ID、文件路径和其他私人信息。

## 使用限制

- 这是面向单机、单用户的本地项目，不提供多人协作和权限系统。
- 接入真实 AI 同事需要自行配置并运行 DeepSeek Bot。
- GitHub Pages 等静态托管只能展示界面和演示模式；真实聊天、任务派发和产物访问仍需要本地网关与文件服务。
- 无法可靠判断任务回复归属时，界面会保留“已收到回复”和“重新跟进”等人工确认入口，避免把无关聊天误判为交付。

## 技术栈

- Three.js
- Vite
- 原生 JavaScript / CSS
- Node.js 原生 HTTP 服务
- Node.js 内置测试运行器

## 项目结构

```text
src/
  core/       网关、音频、备份、团队和演示数据
  office/     3D 场景、角色、导航和交互
  main.js     界面、聊天、任务和团队管理
  styles.css  响应式界面样式
server/
  artifacts.mjs  产物校验、读取和 Range 支持
tests/        自动化测试
public/       图标、PWA 配置和 Service Worker
```

## 许可证

本项目使用 [MIT License](LICENSE)。

第三方依赖保留各自的许可证。DeepSeek、dsh-bots 等名称和相关权利归其各自权利人所有。
