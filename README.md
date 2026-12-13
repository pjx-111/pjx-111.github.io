# 松风棋馆 · 五子棋

一个带「深夜中式棋馆」大厅与 3D 云岛外景的五子棋小站。保留原来的本地双人与人机对弈，并新增：

- 在蓝调暮色中的 3D 云岛「栖云坪」漫游，沿松竹、荷池与石灯走到暖光门厅。
- 第三人称漫游，走到棋馆门口即可入馆；棋室固定镜头，棋盘浮在暖光木案前
- 六张固定棋桌：松风、竹影、听雨、揽月、临溪、忘忧
- 实时显示每桌黑白座位、观战人数与对局状态
- 选桌入座、快速配对、观战、开新桌（最多 12 桌）
- 服务端裁定落子、轮次、胜负；坐满两人 3 秒倒计时开局
- 快捷表情、观战徽标、掉线 60 秒座位保留、再来一局自动交换黑白
- 本桌公开桌聊：棋手与观战者都能发言，支持未读角标、只看棋手与本地屏蔽
- 昵称与首字印章头像、背景音乐开关

前端是原生 HTML/CSS/JavaScript，3D 部分使用本地打包的 Three.js；后端是 Node.js + Express + `ws`，对局数据只存在内存里，不需要数据库。3D 只是场景外壳，棋盘、规则、AI 和联机逻辑仍是原来的 2D 实现。

---

## 一、本机运行

需要 Node.js 18 或更高版本（开发时使用 Node.js LTS）。

```bash
cd server
npm install
node server.js
```

然后打开：

```text
http://localhost:3000
```

健康检查：

```text
http://localhost:3000/healthz
```

返回类似 `{"ok":true,"online":0,"rooms":6,...}` 就说明服务正常。

> Windows 提示：如果 PowerShell 提示“禁止运行脚本”，把 `npm` 换成 `npm.cmd`，例如：
>
> ```powershell
> & 'C:\Program Files\nodejs\npm.cmd' install
> ```

### 单机模式

大厅右侧「独自手谈」里可以选择：

- **双人同屏**：两个人轮流用同一台设备落子
- **人机对弈**：玩家执黑，AI 执白，可选简单 / 普通 / 困难

原来的本地规则、悔棋、音效和背景音乐都保留。

### 云岛漫游与棋馆

打开首页默认落在 3D 云岛「栖云坪」。沿石径走到棋馆门口，出现「步入棋馆」提示后按 `E` 或 `Enter`，画面淡入棋室，原来的 2D 棋盘会浮在木案前；下完棋从顶栏、`Esc` 或终局弹层点「离开棋馆」，确认后回到云岛。

| 操作 | 桌面 | 手机 |
|---|---|---|
| 移动 | `WASD` / 方向键 | 左下虚拟摇杆 |
| 快走 | `Shift` | — |
| 跳跃 | `Space` | 右侧「跳跃」按钮 |
| 转动视角 | 单击庭院画面后移动鼠标 | 单指拖动画面 |
| 释放鼠标 | `Esc` | — |
| 拉近拉远 | 滚轮 | 双指缩放 |
| 入馆 / 互动 | `E` / `Enter` | 右下「入馆」按钮 |

- 本地棋局离开后会留在案上并暂停 AI，下次进馆继续；如果本局已经结束，下次进馆会重新摆棋。
- 「联机大厅」仍使用原来的 2D 大厅覆盖层，WebSocket、房间、座位、观战和桌聊逻辑都没有改动；从棋桌回到大厅后再点「回到云岛」即可继续漫游。
- 联机对局中不显示「离开棋馆」，避免把联机棋局误当成单机棋局暂停。
- 想跳过 3D，可在加载页点「进入经典大厅」，或在地址后加 `?classic=1`；进入云岛后也可以点右上角「操作」→「离开云岛 · 经典大厅」。
- 3D 场景完全由 Three.js 程序化生成，不依赖外部模型或贴图；没有 WebGL 时会自动回退到经典大厅。
- 在云岛右上角点「角色」，可以旋转查看引路人、阿榫、青岚和砚秋，试播待机、行走、奔跑与跳跃。点「使用此角色」后立即换装，选择会在当前浏览器里保存。也可单独打开 [角色预览](character-gallery-anime.html)。
- 出生点左侧和荷池边有可以跳上去的苔石。走近后边移动边跳，落在石面上即可站稳。

---

## 二、目录结构

```text
.
├─ index.html          云岛 HUD + 大厅 + 棋局视图
├─ style.css           原来的棋盘与本地棋局样式
├─ lobby.css           大厅、联机面板、弹窗、表情与响应式样式
├─ scene.css           3D 画布、探索 HUD、加载、进出场与覆盖层层级
├─ game.js             棋盘绘制、本地双人/人机、联机受控棋盘
├─ chat.js             本桌聊天：消息渲染、未读、筛选、屏蔽与输入
├─ lobby.js            大厅渲染、WebSocket 客户端、昵称与联机交互
├─ audio.js            原创背景音乐与音效
├─ music/              背景音乐文件
├─ scene/
│  ├─ main.js          云岛漫游、第三人称镜头、进出馆状态机与大厅桥接
│  ├─ movement.js      跳跃、落地和碰撞
│  └─ world/
│     ├─ exterior.js   浮岛、棋馆外观、云海、草木、灯火与碰撞体
│     ├─ garden.js     荷池、石板、苔石和庭院植被
│     ├─ interior.js   棋室、棋案、坐垫、纸灯与固定镜头
│     ├─ character.js  云岛引路人模型和共享角色动作
│     ├─ roster.js     角色阵容、模型和选择偏好
│     └─ props.js      程序化树木、灯笼、纹理与天空
├─ vendor/three/
│  └─ three.module.js  Three.js v0.170.0（本地依赖，MIT）
├─ server/
│  ├─ server.js        HTTP 静态服务 + WebSocket 入口
│  ├─ rooms.js         房间、座位、对局、聊天、判胜与重连
│  └─ package.json     Node 依赖
├─ LICENSES.md         素材与音乐授权说明
└─ README.md           本文件
```

---

## 三、棋桌聊天

进入棋桌后，座位玩家和观战者都可以在「桌聊」标签里发言。聊天是**本桌公开频道**：同一房间的棋手和观战者都能看到，不会广播到大厅或其他棋桌，也不写入数据库或日志正文。

### 基本规则

| 角色 | 发言限制 | 最短间隔 |
|---|---|---|
| 黑方 / 白方 | 5 条 / 10 秒 | 500ms |
| 观战者 | 3 条 / 10 秒 | 800ms |

- 单条最多 200 字，服务端会去掉控制字符、零宽字符和多余空白。
- 5 秒内连续发送完全相同的内容会被忽略。
- 全房间超过 30 条 / 10 秒时，观战者进入 5 秒慢速期；棋手不受影响。
- 新进房或刷新重连后，会收到最近 100 条聊天记录。
- 房间没有座位玩家、也没有观战者后，聊天记录立即清空；对局结束、再来一局不清空。
- 服务重启后聊天记录自然丢失。

### 界面操作

- 「全部 / 只看棋手」只在本机筛选，不改变服务端记录。
- 点消息旁的「屏蔽」只在本机隐藏此人的消息，记录在 `localStorage` 的 `wuziqi.chat.blocked`；「清除屏蔽」可恢复。
- 未读角标、滚动到底、新消息跳转都不会打断正在查看的旧消息。
- 中文输入法选词时按 Enter 不会误发；发送失败会保留原文。
- 正文和昵称都按纯文本渲染，不识别链接，也不会执行 HTML。

### WebSocket 协议

客户端发送：

```json
{ "type": "chatSend", "text": "好棋", "clientId": "c_xxx" }
```

服务端广播给同房间成员：

```json
{
  "type": "chat",
  "roomId": "songfeng",
  "message": {
    "seq": 12,
    "role": "player",
    "seat": "black",
    "text": "好棋",
    "at": 1712345678000
  }
}
```

进房或重连时补历史：

```json
{ "type": "chatHistory", "roomId": "songfeng", "messages": [] }
```

限流或校验失败：

```json
{
  "type": "chatError",
  "code": "rate_limited",
  "message": "慢一点，稍后再发",
  "retryAfter": 500,
  "clientId": "c_xxx"
}
```

聊天只使用普通 WebSocket 文本消息，**不需要域名、HTTPS 或 TURN**。HTTP 页面用 `ws://`，HTTPS 页面用 `wss://`，与棋局共用同一个连接。

---

## 四、部署到阿里云 ECS（新手版）

下面以 **Ubuntu 22.04 / 24.04** 为例。99 元 e 实例通常带宽较小（常见 3M），和朋友下棋够用，但首屏和音乐同时下载会占带宽。

### 0. 先确认两件事

1. ECS 安全组放行端口：**22（远程连接）、80（HTTP）、443（HTTPS）**。
2. 中国大陆地域的服务器，**绑定域名需要 ICP 备案**。备案通常要 7–20 个工作日；备案通过前可以先用 `http://公网IP` 访问。

> 不要把 3000 端口直接暴露到公网。Node 服务只监听本机，由 Nginx 对外提供 80/443。

### 1. 连接服务器

在 Windows 终端（PowerShell 或 Windows Terminal）里：

```bash
ssh root@你的公网IP
```

第一次连接输入 `yes`，再输入实例密码。

### 2. 安装 Node.js、Nginx、Git

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get update
sudo apt-get install -y nodejs nginx git
node -v
nginx -v
```

`node -v` 应显示 `v24`（Node.js 24 LTS）或更高。

> 如果实例是 Alibaba Cloud Linux / CentOS，可改用：
>
> ```bash
> sudo dnf install -y nodejs nginx git
> node -v
> ```
>
> 系统软件源里的 Node 可能偏旧，建议确认版本不低于 18。

### 3. 把代码放到服务器

建议放在 `/opt/wuziqi`：

```bash
sudo mkdir -p /opt
cd /opt
sudo git clone 你的仓库地址 wuziqi
```

如果仓库是私有的，可以在服务器上配置部署密钥，或者先在本地打包再上传：

```powershell
# 在 Windows 本地项目目录执行，把整个项目传到服务器
scp -r D:\code\wuziqi root@你的公网IP:/opt/wuziqi
```

如果使用 `scp`，注意不要上传本机的 `server/node_modules`（体积大且平台不一致）。

### 4. 安装依赖并常驻运行

```bash
cd /opt/wuziqi/server
sudo npm ci --omit=dev
```

（如果没有 `package-lock.json`，改成 `sudo npm install --omit=dev`。）

先手动试运行一次：

```bash
node server.js
```

看到「松风棋馆已开门」后，按 `Ctrl+C` 停止，再配置 systemd 常驻。

创建服务文件：

```bash
sudo nano /etc/systemd/system/wuziqi.service
```

写入：

```ini
[Unit]
Description=Songfeng Wuziqi Lobby
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/wuziqi/server
ExecStart=/usr/bin/node server.js
Environment=PORT=3000
Restart=always
RestartSec=3
User=www-data
Group=www-data

[Install]
WantedBy=multi-user.target
```

给静态文件读权限：

```bash
sudo chown -R www-data:www-data /opt/wuziqi
```

启动并设为开机自启：

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now wuziqi
sudo systemctl status wuziqi
```

检查本机接口：

```bash
curl http://127.0.0.1:3000/healthz
```

看到 `"ok":true` 即可。

### 5. 配置 Nginx

创建站点配置：

```bash
sudo nano /etc/nginx/sites-available/wuziqi
```

写入：

```nginx
server {
    listen 80;
    server_name _;

    root /opt/wuziqi;
    index index.html;

    # 健康检查
    location = /healthz {
        proxy_pass http://127.0.0.1:3000;
        access_log off;
    }

    # WebSocket 反向代理
    location /ws {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 75s;
    }

    # 静态资源
    location / {
        try_files $uri $uri/ /index.html;
    }

    location ~* \.(?:js|css|mp3|wav|ogg|png|jpg|jpeg|webp|svg|ico)$ {
        expires 1h;
        add_header Cache-Control "public";
    }
}
```

启用站点：

```bash
sudo ln -s /etc/nginx/sites-available/wuziqi /etc/nginx/sites-enabled/wuziqi
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx
```

现在用浏览器访问：

```text
http://你的公网IP
```

如果页面能打开、状态条显示「棋馆已掌灯」，说明静态资源和 WebSocket 都通了。

### 6. 绑定域名与 HTTPS（备案通过后）

1. 在域名解析里添加 **A 记录**，指向 ECS 公网 IP。
2. 等待解析生效。
3. 把 Nginx 配置里的 `server_name _;` 改成 `server_name 你的域名;`，保存后执行 `sudo nginx -t && sudo systemctl reload nginx`。
4. 安装证书工具并申请免费证书：

```bash
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d 你的域名
```

Certbot 会自动修改 Nginx 配置并启用 HTTPS。

前端会根据当前页面地址自动选择 `ws://` 或 `wss://`：

- `http://` 页面 → `ws://域名/ws`
- `https://` 页面 → `wss://域名/ws`

因此 HTTPS 配好后联机不需要再改代码。

> 注意：GitHub Pages 是 HTTPS。如果页面放在 GitHub Pages，而 WebSocket 指向 `ws://`，浏览器会按“混合内容”拦截。联机版请把页面和 `/ws` 放在同一个 HTTPS 域名下。

### 7. 以后更新代码

```bash
cd /opt/wuziqi
sudo git pull
cd server
sudo npm ci --omit=dev
sudo systemctl restart wuziqi
sudo systemctl reload nginx
```

如果只改了 `index.html`、`lobby.js`、`lobby.css` 等静态文件，`git pull` 后刷新浏览器即可。项目里用 `?v=数字` 做缓存刷新，改动前端文件时记得同步修改 `index.html` 里的版本号。

---

## 五、常见问题

### 页面能打开，但一直显示「正在掌灯」

按顺序排查：

```bash
sudo systemctl status wuziqi
curl http://127.0.0.1:3000/healthz
sudo nginx -t
sudo tail -n 50 /var/log/nginx/error.log
```

再检查：

- 安全组是否放行 80/443
- Nginx 是否配置了 `/ws` 的 `Upgrade` / `Connection` 头
- 浏览器控制台是否有 WebSocket 报错
- 是否把页面放在 HTTPS 下却连接 `ws://`

### 3D 云岛打不开，或者画面很卡怎么办？

云岛需要浏览器支持 WebGL。若初始化失败，页面会自动回退到经典大厅；也可以在加载页点「进入经典大厅」，或直接访问：

```text
http://localhost:3000/?classic=1
```

如果只是性能吃紧，可以缩小窗口、关闭其他占用显卡的页面。渲染器会把设备像素比上限限制在 2，并遵循系统的「减少动态效果」设置。

### 离开棋馆后，本地棋局还在吗？

在。未结束的本地棋局会留在案上并暂停 AI，下次入馆继续；已经结束的对局（黑胜、白胜或平局）不会保留，下次入馆会重新摆棋。联机对局不适用这套暂停逻辑，仍按原来的离开房间规则处理。

### 联机模式为什么没有 3D 棋室？

联机对局继续使用原来的 2D 大厅与棋局覆盖层，以保证 WebSocket、座位、观战和桌聊行为不变。云岛只负责本地入馆、出馆和场景氛围；从云岛点「联机大厅」进入棋桌后，再点「回到云岛」即可返回外景。

### 对局中刷新页面会怎样？

座位会保留 60 秒。刷新后使用本地保存的身份令牌自动重连，会回到原来的棋桌和座位。

### 同一浏览器开两个标签，为什么只能有一个玩家？

同一地址（同源）的标签页共用 `localStorage` 里的身份令牌。后打开的标签会接管前一个标签的身份，前一个标签显示「已在另一窗口继续」并停止联机同步，所以同一浏览器只算一个玩家。想测试双人对战或桌聊，请使用无痕窗口、另一个浏览器或另一台设备。

首次同时打开多个标签时，页面会先短暂协商出同一个令牌再连接服务器，避免各自生成一个玩家。注意：`localhost` 与 `127.0.0.1` 属于不同来源，身份不会互通，请统一使用同一个地址。

### 服务重启后房间数据还在吗？

不在。所有房间、棋局、聊天记录、昵称会话都在内存里，重启 Node 或服务器会清空。对朋友局来说足够；如果要长期保存棋谱，需要再接数据库。

### 聊天记录会被保存吗？

不会。聊天只存在对应房间的内存里，最多 100 条；房间空了立即清空，服务重启也会丢失。服务端不打印聊天正文。

### 聊天需要 HTTPS 吗？

文字聊天不需要。它和棋局共用同一个 WebSocket 连接，HTTP 页面用 `ws://`，HTTPS 页面用 `wss://`。只有当你把页面本身放到 HTTPS 域名下时，才需要一并配置 `wss://` 反向代理。

### 3M 带宽够吗？

小型朋友局够用。静态资源都放在 ECS 时，首次打开页面会同时下载脚本、样式和音乐，可能短时间占满带宽。后续可以把 `music/` 和静态资源迁到 OSS + CDN，ECS 只保留 `/ws` 和接口。

### 为什么大厅最多 12 张桌子？

服务端限制 `MAX_ROOMS = 12`，观战上限每桌 20 人。人数更多时建议拆多个房间或升级配置。

---

## 六、开发提示

- 修改 `game.js` / `chat.js` / `lobby.js` / `lobby.css` / `style.css` 后，记得在 `index.html` 中提升对应的 `?v=` 版本号，避免浏览器继续用旧缓存。
- 修改 3D 场景时，除了提升 `index.html` 里 `scene/main.js` 和 `scene.css` 的版本号，`scene/main.js` 内引用 `scene/world/*.js` 的查询参数也要一起提升。
- `scene/main.js` 是场景状态机（探索 → 进馆 → 下棋 → 出馆），`scene/world/` 下分别放外景、内景和程序化道具；所有模型、纹理、灯光都是代码生成，没有外部美术资源。
- 服务端入口是 `server/server.js`，房间、对局与聊天规则在 `server/rooms.js`；聊天限流参数集中在文件顶部的 `CHAT_*` 常量。
- 本地调试可以直接开两个浏览器窗口，都访问 `http://localhost:3000`，分别入座同一张桌子。
- 同一个浏览器窗口的多个标签页会共享 `localStorage` 里的昵称和令牌，测试时可能看起来像“同一个人”。真实多设备不会这样。
- 调试 3D 时可以在地址后加 `?classic=1` 直接进入经典大厅，或使用浏览器性能面板观察 WebGL 帧率；正式页面不需要构建步骤，`vendor/three/` 会随项目一起部署。

---

## 七、素材说明

背景音乐与音效均为项目内原创或已注明授权的素材，详见 [LICENSES.md](LICENSES.md)。
