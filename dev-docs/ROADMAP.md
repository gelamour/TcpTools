# 里程碑与测试

## 里程碑

| 阶段 | 内容 | 状态 |
|---|---|---|
| M0 脚手架 | electron-vite + Vue3 + TS 骨架 | ✅ 已完成 |
| M1 IPC 骨架 | preload `window.tcpApi` + IPC handler | ✅ 已完成 |
| M2 Server 功能 | 监听/停止/多客户端/状态推送 | ✅ 已完成 |
| M3 Client 功能 | 连接/断开/错误处理 | ✅ 已完成 |
| M4 报文视图 | Hex/Text 发送、hex+ascii 双栏 | ✅ 已完成 |
| M5 日志 | 聚合/清空/导出/环形缓冲 | ✅ 已完成 |
| M6 配置持久化 | userData JSON + 重启恢复 UI 回填 | 🚧 部分（回填待接） |
| M7 打包 | electron-builder NSIS 安装包 | ⏳ 待依赖安装后 |
| M8 UDP 收发 | 多会话 UDP、单播+广播、最近来源回复、单测 | ✅ 已完成 |
| 二期 | 协议解析(DataParser)、自动重连、定时发送、GBK | ⏳ 规划 |

## 测试方案

### 单元测试（Vitest，`npm test`，用例在 `tests/`）
- Hex 解析/非法输入校验（payload.test.ts）
- `Buffer` 编解码结果
- UDP 会话 open/收包/send 目标解析/close 边界（udpManager.test.ts）
- bridge 事件推送与日志（bridge.test.ts）、状态合并（state.test.ts）
- sessionStore 最近来源与发送目标（sessionStore.test.ts）、UDP 表单解析（udpForm.test.ts）

### 集成测试
- 主进程本地回环：起 Server(127.0.0.1) + Client 互发，校验报文一致
- 双客户端同时连接互不干扰

### 手工验收清单
- [ ] 启动 Server，用系统命令 `Test-NetConnection -ComputerName 127.0.0.1 -Port <port>` 连通
- [ ] 两个客户端同时接入，互不干扰
- [ ] Hex 发送 `01 03 00 00 00 01` 正确到达
- [ ] 文本发送并展示 ASCII
- [ ] 非法 Hex（含非法字符 / 奇数长度）被拦截并提示
- [ ] 断开 Server 后端口释放，可重新监听
- [ ] 关闭应用无残留进程（任务管理器核对）
- [ ] 导出日志文件可正常打开

## 风险

| 风险 | 缓解 |
|---|---|
| 高流量下 UI 卡顿 | 环形缓冲 + 视图按需渲染 |
| GBK 中文乱码 | 二期 iconv-lite；当前 utf8 兜底 |
| 端口被占用 | Server error 事件回传并提示 |
| 依赖安装环境受限 | 工作区 npm 缓存 + escalation 运行系统 Node |