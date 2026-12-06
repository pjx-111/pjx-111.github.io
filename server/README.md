# 松风棋馆服务端

Node.js + Express + `ws` 实现的联机大厅与对局服务。默认端口 `3000`，同时提供：

- `/` 静态页面（项目根目录）
- `/ws` WebSocket 入口
- `/healthz` 健康检查

## 启动

```bash
npm install
node server.js
```

本机访问 `http://localhost:3000`。

## 文件

| 文件 | 作用 |
| --- | --- |
| `server.js` | HTTP 静态服务、WebSocket 连接、心跳、消息路由 |
| `rooms.js` | 房间、座位、倒计时、落子校验、判胜、观战、重连宽限 |

## 关键规则

- 15×15 棋盘，黑先，连续五子获胜，棋盘下满判平局。
- 六张固定桌；空桌不足时最多可再开六张临时桌，总数上限 12。
- 坐满两人后 3 秒倒计时开局；再来一局双方同意后交换黑白。
- 落子、轮次、胜负全部由服务端判定。
- 每桌观战上限 20 人。
- 对局中掉线保留座位 60 秒；中途主动离局判负。
- 同一令牌可重连原座位；在线状态下的同一令牌会分配新身份，避免顶号。

## WebSocket 消息（客户端 → 服务端）

| `type` | 说明 |
| --- | --- |
| `hello` | 报到：`{ name, token }`，连接后 10 秒内必须发送 |
| `setName` | 修改昵称 |
| `lobby` | 请求大厅快照 |
| `enterRoom` | 进入棋桌：`{ roomId }` |
| `leaveRoom` | 离开棋桌 |
| `sit` | 入座：`{ seat?: "black" \| "white" }` |
| `stand` | 起身（对局中不允许） |
| `spectate` | 转为观战 |
| `quickSit` | 快速入座 / 配对 |
| `quickWatch` | 随便找一桌观战 |
| `createRoom` | 开新桌：`{ sit?: boolean }` |
| `move` | 落子：`{ x, y }` |
| `rematch` | 约下一局 |
| `emote` | 快捷表情：`{ emoji }` |
| `ping` | 心跳 |

## 消息（服务端 → 客户端）

| `type` | 说明 |
| --- | --- |
| `welcome` | 身份、令牌、在线人数 |
| `lobby` | 所有棋桌摘要与在线人数 |
| `joined` | 进入棋桌后的完整房间状态与自己的身份 |
| `room` | 房间状态更新（可带 `notice`） |
| `left` | 已离开棋桌 |
| `created` | 新桌已创建 |
| `toast` | 提示消息 |
| `emote` | 表情广播 |
| `error` | 操作失败原因 |
| `pong` | 心跳回应 |

## 部署

完整的 ECS + Nginx + HTTPS 部署步骤见项目根目录的 [README.md](../README.md)。

要点：

- Node 只监听 `127.0.0.1:3000` 或通过安全组限制，公网只开放 80/443。
- Nginx 需要为 `/ws` 配置 `Upgrade` 与 `Connection` 请求头。
- HTTPS 页面必须连接 `wss://`，否则会被浏览器按混合内容拦截。
- 房间数据只存在内存，重启服务会清空。
