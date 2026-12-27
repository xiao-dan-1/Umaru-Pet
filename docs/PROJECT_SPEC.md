# Umaru Pet · 安装、构建与验证

## 安装与校验

安装使用预先构建好的 [Umaru Pet v1.0.0](https://github.com/xiao-dan-1/Umaru-Pet/releases/download/v1.0.0/umaru-pet.zip)。AI 助手可以直接完成以下步骤，无需克隆仓库、安装 Node.js 或编译程序。

1. 从上面的链接下载 `umaru-pet.zip` 到临时目录。若用户已提供同一版本的安装包，直接使用。GitHub 自动生成的源码压缩包不含桌宠文件。
2. 核对 ZIP 的 SHA-256 与下方值是否一致。不一致时停止安装，保留现有桌宠。
3. 检查 ZIP 仅包含 `umaru-smooth/pet.json` 和 `umaru-smooth/spritesheet.webp` 两个普通文件。确认清单的 `id` 为 `umaru-smooth`、`displayName` 为 `Umaru Pet`、`spritesheetPath` 为 `spritesheet.webp`。
4. 将两个文件放进 `CODEX_HOME` 下的 `pets/umaru-smooth/`，缺少目录时创建。未设置 `CODEX_HOME` 时默认使用 `~/.codex/pets/umaru-smooth/`，Windows 对应 `%USERPROFILE%\.codex\pets\umaru-smooth\`。跳过内容一致的文件，保留其他桌宠和用户设置。
5. 将安装后的两个文件与 ZIP 内的对应文件逐字节比较，报告安装位置和校验结果。提醒用户在 Codex 的 **设置 → 智能伙伴** 中选择 **Umaru Pet**。实际显示效果仍需在客户端中查看。

**v1.0.0 安装包 SHA-256**

```text
97826d061259b5d5ddcd902660982ff3457a985b566cd468cef103235949c8a8
```

如果列表中找不到小埋，检查文件夹是否多嵌套了一层，再刷新列表或重启客户端。移除时，切换到其他桌宠，将 `umaru-smooth` 移出 `pets` 即可。

## 本地构建

以下步骤供维护者重新生成安装包。构建需要六张本地原画，仓库不提供这些文件。

- `assets/strips/` 下的 `home.png`、`dash.png`、`cheer.png`、`flop.png`、`quiet.png`
- `assets/smooth/cels.png`

准备好 Node.js 和 `sharp` 0.35 或更高版本后，在项目根目录运行 `npm run build`。脚本生成 `dist/packages/umaru-pet.zip` 并更新 README 预览图。打包在 Windows 上使用系统的 `tar.exe`，其他平台使用 `zip`。

浏览器检查还需要 `playwright` 和 Chromium。项目会查找本地模块和 Codex 运行时中的副本，也可以通过 `CODEX_SHARP_PATH` 和 `CODEX_PLAYWRIGHT_PATH` 指定模块目录。`package.json` 未声明这两个依赖，单独运行 `npm install` 无法配齐构建环境。

| 命令 | 用途 |
| --- | --- |
| `npm run build` | 生成基础图集、合成动画、打包并更新预览 |
| `npm run preview:smooth` | 从已有图集导出 README 九宫格、单项 GIF、连播、待机与工作对照和本地对比页 |
| `npm run build:windows` | 在 Windows 上从成品图集提取工作动作，编译并自检本地助手 |
| `npm run verify` | 检查文件结构、动画与本机安装副本 |
| `npm run verify:self-test` | 检查图集与 README 预览，并验证五种错误输入都会被拒绝 |
| `npm run verify:browser` | 在 Chromium 中验证九宫格加载、动画、备用入口及本地对比页 |

构建只写入项目目录。如果安装副本与新构建不一致，自检会报告差异。

## 文件约定

- 桌宠名称取自 `package.json` 的 `displayName`。内部 ID 和文件夹名沿用已有安装，便于直接更新。
- ZIP 中只有一个桌宠文件夹，包含 `pet.json` 和 `spritesheet.webp`。目录名与清单 `id` 一致。精灵图路径必须是目录内的相对路径。
- WebP 共 34 页，每页都是 `1536 × 1872` 的 RGBA 图集。每格 `192 × 208`，每行从左到右使用的格数依次为 `6, 8, 8, 4, 5, 8, 6, 6, 6`。
- 每轮播放 1640 毫秒，无限循环。待机和工作由 WebP 自身的时间轴驱动，其余七种动作由列切换驱动，对应图格在各页保持一致。
- 未使用的图格完全透明，所有透明像素的 RGB 均为零。
- README 只加载 `docs/images/gallery.svg`。它内嵌各动作的 WebP 帧，按各自的时长循环播放。开启减少动态效果时，同一文件的 `#still` 视图显示首帧。
- `docs/images/states/` 下的九张 GIF 可通过「单独查看 GIF」按需打开。`docs/images/idle-work.gif` 并排展示待机和工作，`docs/images/actions.gif` 连播九种动作。

## Windows 长任务动画

补播助手可选。单独运行 `dist/windows/UmaruPet.exe`，保持小埋的活动提示可见。首条活动显示「正在运行」时，助手会接着播放吃薯片的动作。鼠标移到小埋身上时补播会暂停。右键单击托盘图标可以暂停或退出助手。

在 Windows 11 桌面客户端 `26.1218.6710.0` 中，工作状态使用第 7 行（从 0 计数）。默认播放 3 轮，每轮 820 毫秒，然后显示第 0 行。此时任务可能仍在运行。把吃薯片的动作直接放进第 0 行也会改变真正的待机画面。

运行 `npm run build` 后，再执行 `npm run build:windows`。构建使用 Windows 自带的 64 位 .NET Framework 编译器和 WPF。重新编译前，先从系统托盘退出已启动的助手。

独立程序 `dist/windows/UmaruPet.exe` 通过 Windows UI Automation 识别小埋的位置和首条活动的状态图标。它仅用鼠标位置判断是否正在互动，不读取对话正文，不录屏，不联网，不改客户端文件。它沿用当前图集中的 12 个动作姿势，只在脸和手部显示可穿透点击的透明动画。系统关闭动画、桌宠被隐藏、状态无法辨认或状态采样超过 500 毫秒时，助手停止显示。

运行 `UmaruPet.exe --self-test` 可离线检查帧时长、60 秒工作时序以及退出工作状态、提示消失、过期、移动、切换窗口、暂停和鼠标悬停七种切换。助手依赖桌宠可见的活动提示及其无障碍标签，客户端更新后需要重新检查。

## 验证范围

自检会检查图集尺寸、透明区、边距、动画时长、显示名和本机副本。反例覆盖单页图集误用动画、清单 ID 与目录不符、显示名偏离项目名称、README 额外加载 GIF 和预览未预留高度。

浏览器检查在本地延迟九宫格图片响应，核对安装区的位置、图片请求数和九个动作的变化。另行模拟 HTTP 503 和减少动态效果。该检查不依赖 GitHub，也无法保证其图片服务始终可用。

浏览器检查使用 `dist/previews/umaru-compare.html` 对照图集本身的动作效果。该页面单独循环各行，无法证明客户端会始终显示工作行。实际桌宠的触发时机与视觉体验仍需在桌面上验证。

## 使用范围

本项目是《干物妹！小埋》的非官方同人作品，仅供本地个人使用。未经权利人授权，请勿出售或分发角色素材及桌宠包。
