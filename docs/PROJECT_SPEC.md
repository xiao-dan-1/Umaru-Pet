# Umaru Pet · 安装、构建与验证

## 安装与校验

1. 优先使用用户提供的 **`umaru-pet.zip`**，也可使用项目中的 `dist/packages/umaru-pet.zip`。若两处都没有，按[本地构建](#本地构建)生成安装包。缺少原画时，请用户提供安装包或其本地路径。
2. 检查包内的 **`umaru-smooth/`** 文件夹。里面应有 `pet.json` 和 `spritesheet.webp`。确认清单的 `id` 为 `umaru-smooth`、`displayName` 为 `Umaru Pet`、`spritesheetPath` 为 `spritesheet.webp`。
3. 在 `CODEX_HOME` 下找到或创建 **`pets/umaru-smooth/`**。若未设置 `CODEX_HOME`，Windows 默认路径为 `%USERPROFILE%\.codex\pets\umaru-smooth\`。只复制上一步的两个文件，跳过内容相同的文件，保留其他桌宠和用户设置。
4. 将已安装的两个文件与 ZIP 内的对应文件**逐字节比较**，报告安装位置和比对结果。实际显示效果仍需在 Codex 中查看。

如果列表中找不到小埋，检查文件夹是否多嵌套了一层，再刷新列表或重启客户端。移除时，切换到其他桌宠，将 `umaru-smooth` 移出 `pets` 即可。

## 本地构建

已有安装包可以跳过构建。只有源码时，还需准备以下六张原画，仓库不提供这些文件。

- `assets/strips/` 下的 `home.png`、`dash.png`、`cheer.png`、`flop.png`、`quiet.png`
- `assets/smooth/cels.png`

准备好 Node.js 和 `sharp` 0.35 或更高版本后，在项目根目录运行 `npm run build`。脚本生成 `dist/packages/umaru-pet.zip` 并更新 README 预览图。打包在 Windows 上使用系统的 `tar.exe`，其他平台使用 `zip`。

浏览器检查还需要 `playwright` 和 Chromium。项目会查找本地模块和 Codex 运行时中的副本，也可以通过 `CODEX_SHARP_PATH` 和 `CODEX_PLAYWRIGHT_PATH` 指定模块目录。`package.json` 未声明这两个依赖，单独运行 `npm install` 无法配齐构建环境。

| 命令 | 用途 |
| --- | --- |
| `npm run build` | 生成基础图集、合成动画、打包并更新预览 |
| `npm run preview:smooth` | 从已有图集重新导出九个状态的 GIF、连播、待机与工作对照和本地对比页 |
| `npm run build:windows` | 在 Windows 上从成品图集提取工作动作，编译并自检本地助手 |
| `npm run verify` | 检查文件结构、动画与本机安装副本 |
| `npm run verify:self-test` | 运行上述检查，并确认三种错误输入都会被拒绝 |
| `npm run verify:browser` | 在 Chromium 中验证待机和工作动画、窄屏布局和控制按钮 |

构建只写入项目目录。如果安装副本与新构建不一致，自检会报告差异。

## 文件约定

- 桌宠名称取自 `package.json` 的 `displayName`。内部 ID 和文件夹名沿用已有安装，便于直接更新。
- ZIP 中只有一个桌宠文件夹，包含 `pet.json` 和 `spritesheet.webp`。目录名与清单 `id` 一致。精灵图路径必须是目录内的相对路径。
- WebP 共 34 页，每页都是 `1536 × 1872` 的 RGBA 图集。每格 `192 × 208`，每行从左到右使用的格数依次为 `6, 8, 8, 4, 5, 8, 6, 6, 6`。
- 每轮播放 1640 毫秒，无限循环。待机和工作由 WebP 自身的时间轴驱动，其余七种动作由列切换驱动，对应图格在各页保持一致。
- 未使用的图格完全透明，所有透明像素的 RGB 均为零。
- `docs/images/states/` 下的九张 GIF 按 Codex 状态名保存。`docs/images/idle-work.gif` 并排展示待机和工作，`docs/images/actions.gif` 连播九种动作。GIF 仅用于预览。

## Windows 长任务动画

补播助手可选。单独运行 `dist/windows/UmaruPet.exe`，保持小埋的活动提示可见。首条活动显示「正在运行」时，助手会接着播放吃薯片的动作。鼠标移到小埋身上时补播会暂停。右键单击托盘图标可以暂停或退出助手。

在 Windows 11 桌面客户端 `26.1218.6710.0` 中，工作状态使用第 7 行（从 0 计数）。默认播放 3 轮，每轮 820 毫秒，然后显示第 0 行。此时任务可能仍在运行。把吃薯片的动作直接放进第 0 行也会改变真正的待机画面。

运行 `npm run build` 后，再执行 `npm run build:windows`。构建使用 Windows 自带的 64 位 .NET Framework 编译器和 WPF。重新编译前，先从系统托盘退出已启动的助手。

独立程序 `dist/windows/UmaruPet.exe` 通过 Windows UI Automation 识别小埋的位置和首条活动的状态图标。它仅用鼠标位置判断是否正在互动，不读取对话正文，不录屏，不联网，不改客户端文件。它沿用当前图集中的 12 个动作姿势，只在脸和手部显示可穿透点击的透明动画。系统关闭动画、桌宠被隐藏、状态无法辨认或状态采样超过 500 毫秒时，助手停止显示。

运行 `UmaruPet.exe --self-test` 可离线检查帧时长、60 秒工作时序以及退出工作状态、提示消失、过期、移动、切换窗口、暂停和鼠标悬停七种切换。助手依赖桌宠可见的活动提示及其无障碍标签，客户端更新后需要重新检查。

## 验证范围

自检会检查图集尺寸、透明区、边距、动画时长、显示名和本机副本。三个反例分别验证单页图集误用动画、清单 ID 与目录不符、桌宠显示名偏离项目名称。

浏览器检查使用 `dist/previews/umaru-compare.html` 对照图集本身的动作效果。该页面单独循环各行，无法证明客户端会始终显示工作行。实际桌宠的触发时机与视觉体验仍需在桌面上验证。

## 使用范围

本项目是《干物妹！小埋》的非官方同人作品，仅供本地个人使用。未经权利人授权，请勿出售或分发角色素材及桌宠包。
