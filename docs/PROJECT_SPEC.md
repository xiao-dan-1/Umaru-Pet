# Umaru Pet · 安装、构建与验证

## 安装与校验

当前本地构建使用 Codex v1 单页图集。安装包位于 `dist/packages/umaru-pet.zip`。已有该 ZIP 时可直接安装。

1. 打开本地构建的 ZIP，或使用用户提供的静态版安装包。
2. 有项目构建目录时，对比 ZIP 内两个文件与 `dist/pets/umaru-smooth/` 对应文件的字节。单独收到 ZIP 和配套校验值时，可用 `Get-FileHash -Algorithm SHA256` 核对该 ZIP。
3. 检查 ZIP 仅包含 `umaru-smooth/pet.json` 和 `umaru-smooth/spritesheet.webp` 两个普通文件。确认清单的 `id` 为 `umaru-smooth`、`displayName` 为 `umaru`、`spritesheetPath` 为 `spritesheet.webp`。
4. 将两个文件放进 `CODEX_HOME` 下的 `pets/umaru-smooth/`，缺少目录时创建。未设置 `CODEX_HOME` 时默认使用 `~/.codex/pets/umaru-smooth/`，Windows 对应 `%USERPROFILE%\.codex\pets\umaru-smooth\`。跳过内容一致的文件，保留其他桌宠和用户设置。
5. 将安装后的两个文件与 ZIP 内的对应文件逐字节比较，报告安装位置和校验结果。提醒用户在 Codex 的 **设置 → 智能伙伴** 中选择 **umaru**。实际显示效果仍需在客户端中查看。

如果列表中找不到小埋，检查文件夹是否多嵌套了一层，再刷新列表或重启客户端。移除时，切换到其他桌宠，将 `umaru-smooth` 移出 `pets` 即可。

## 本地构建

构建只需五张本地原画。原画未纳入 Git 版本管理，请单独备份。

- `assets/smooth/cels.png` 提供待机和工作动作。
- `assets/strips/` 下的 `dash.png`、`cheer.png`、`flop.png`、`quiet.png` 提供其余七种动作。

准备好 Node.js 和 `sharp` 0.35 或更高版本后，在项目根目录运行 `npm run build`。脚本生成 `dist/packages/umaru-pet.zip` 并更新 README 预览图。Windows 使用系统的 `tar.exe` 打包与校验，其他平台使用 `zip` 打包、`unzip` 校验。

浏览器检查还需要 `playwright` 和 Chromium。项目会查找本地模块和 Codex 运行时中的副本，也可以通过 `CODEX_SHARP_PATH` 和 `CODEX_PLAYWRIGHT_PATH` 指定模块目录。`package.json` 未声明这两个依赖，单独运行 `npm install` 无法配齐构建环境。

| 命令 | 用途 |
| --- | --- |
| `npm run build` | 从原画生成桌宠和安装包，并更新 README 图像、GIF 与本地对比页 |
| `npm run build:smooth` | 在内存中合成九种动作，生成静态安装包与 34 页预览，可从空目录 `dist/` 开始 |
| `npm run preview:smooth` | 从安装图集导出九种动作，另从动画预览导出待机与工作对照 |
| `npm run verify` | 检查文件结构、动画与本机安装副本 |
| `npm run verify:self-test` | 校验图集、安装副本与 README 预览，并执行错误输入测试 |
| `npm run verify:browser` | 在 Chromium 中验证九宫格加载、动画、备用入口及本地对比页 |

构建只写入项目目录。如果安装副本与新构建不一致，自检会报告差异。若旧工作目录里有历史成品，先将旧 `dist/` 移出项目，再运行 `npm run build`。构建器会报告多余的文件并停止，保留原文件。

## 文件约定

- 桌宠名称取自 `package.json` 的 `displayName`。内部 ID 和文件夹名沿用已有安装，便于直接更新。
- ZIP 中只有一个桌宠文件夹，包含 `pet.json` 和 `spritesheet.webp`。目录名与清单 `id` 一致。精灵图路径必须是目录内的相对路径。
- 安装包中的 WebP 是单页 `1536 × 1872` 的 RGBA 图集。每格 `192 × 208`，每行从左到右使用的格数依次为 `6, 8, 8, 4, 5, 8, 6, 6, 6`。`dist/previews/umaru-smooth.webp` 另存 34 页动画，仅用于视觉预览和比较页。
- Codex 按状态选择一行，再按列切帧。安装版的待机行和工作行各有六个独立姿势。流畅预览每 1640 毫秒循环一次，其中包含两个各 820 毫秒的十二姿势工作循环。
- 未使用的图格完全透明，所有透明像素的 RGB 均为零。
- README 九宫格、`docs/images/states/` 下的九张 GIF 和 `docs/images/actions.gif` 都从静态安装图集的列生成。开启减少动态效果时，九宫格的 `#still` 视图显示首帧。`docs/images/idle-work.gif` 并排展示流畅预览的待机和工作动作。

## Windows 长任务动画

安装后由 Codex 原生播放。在 Windows 桌面客户端 `26.1218.6710.0` 中，工作状态默认从第 7 行（从 0 计数）连续播放 3 轮，每轮 820 毫秒，随后循环第 0 行待机动作。活动卡片可以继续报告同一个任务的进度。

## 验证范围

自检确认 `dist/pets/` 只有 `umaru-smooth/`，`dist/packages/` 只有 `umaru-pet.zip`，并对照安装包、项目文件和本机安装副本。图集检查覆盖单页格式、透明区、边距、57 个不同姿势和左右跑动的镜像关系。流畅预览另查页数与时长。反例包括旧版目录混入、安装包缺失或重复、误装动画 WebP、姿势重复和跑动方向错误。

浏览器检查在本地延迟九宫格图片响应，核对安装区的位置、图片请求数和九个动作的变化。另行模拟 HTTP 503 和减少动态效果。该检查不依赖 GitHub，也无法保证其图片服务始终可用。

浏览器检查使用 `dist/previews/umaru-compare.html` 对照静态安装图集与动画预览的动作效果。该页面单独循环各行，无法证明客户端会始终显示工作行。实际桌宠的触发时机与视觉体验仍需在桌面上验证。

## 使用范围

本项目是《干物妹！小埋》的非官方同人作品，仅供本地个人使用。未经权利人授权，请勿出售或分发角色素材及桌宠包。
