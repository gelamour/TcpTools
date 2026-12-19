# TCP 调试工具 (TcpDebugTools)

一个面向本地测试工程师的**桌面版 TCP 服务调试工具**。支持：

- 作为 **TCP Server** 监听端口，接受多个客户端连接
- 作为 **TCP Client** 连接远程地址
- **Hex / 文本**两种模式收发报文
- 接收数据以**十六进制 + ASCII** 双栏对照展示
- 实时运行日志，支持导出与清空
- 多会话 **UDP** 收发：绑定本地端口、默认目标/最近来源回复、单播 + 广播（仅 IPv4）

## 技术栈

| 层 | 技术 |
|---|---|
| 桌面外壳 | Electron ^31 |
| UI 框架 | Vue 3 + TypeScript |
| 构建 | electron-vite + Vite |
| 组件库 | Element Plus |
| 状态管理 | Pinia |
| 网络 | Node.js 内置 `net` 模块 |

## 目录结构

```
src/
├─ main/       主进程（网络管理与 IPC）
│  ├─ core/    NetworkManager、共享类型
│  └─ store/   ConfigStore 配置持久化
├─ preload/    contextBridge 类型安全通道 (window.tcpApi)
└─ renderer/   Vue3 UI
   └─ src/
      ├─ stores/    Pinia store
      └─ components/  Server/Client/ConnectionList/DataView/LogPanel
```

## 常用命令

```bash
# 开发（热更新）
npm run dev

# 类型检查
npm run typecheck

# 构建产物（out/）
npm run build

# 打包 Windows 安装包
npm run build:win
```

## 文档

- [开发文档](dev-docs/DEVELOPMENT.md) —— 架构、模块设计、IPC 通道
- [技术方案](dev-docs/TECH_STACK.md) —— 选型与对比
- [里程碑与测试](dev-docs/ROADMAP.md) —— 实施计划与验收清单