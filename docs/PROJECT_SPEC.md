# umaru

## 安装、构建与验证

> 这份说明面向维护者和本地安装者。当前版本使用 Codex v1 单页静态图集，安装包不会修改 Codex 客户端。

## 先做什么

| 目标 | 入口 |
| --- | --- |
| 安装桌宠 | `dist/packages/umaru-pet.zip` |
| 重新生成 | `npm run build` |
| 检查生成结果 | `npm run verify:self-test` |
| 检查浏览器预览 | `npm run verify:browser` |

## 安装与校验

安装包只包含两个文件。

```text
umaru-smooth/
├── pet.json
└── spritesheet.webp
```

解压后，将整个 `umaru-smooth` 文件夹放进 Codex 的 `pets` 目录。最终路径应为

```text
CODEX_HOME/pets/umaru-smooth/
```

未设置 `CODEX_HOME` 时，Windows 默认位置是 `%USERPROFILE%\.codex\pets\umaru-smooth\`，其他系统默认位置是 `~/.codex/pets/umaru-smooth/`。

**校验**　确认安装目录中的两个文件与 ZIP 内的对应文件逐字节一致。有本地构建产物时，也可以在项目根目录运行 `npm run verify`，核对安装包、构建结果和已安装的副本。

**启用**　在 Codex 的 **设置 → 智能伙伴** 中选择 **umaru**。如果列表没有更新，请检查文件夹是否多嵌套了一层，再刷新列表或重启客户端。

**移除**　先切换到其他桌宠，再将 `umaru-smooth` 移出 `pets` 目录。

## 本地构建

构建只使用本地原画。原画没有纳入 Git 版本管理，请单独备份。

| 文件 | 用途 |
| --- | --- |
| `assets/smooth/cels.png` | 待机和工作动作 |
| `assets/strips/dash.png` | 向右跑和向左跑 |
| `assets/strips/cheer.png` | 挥手和跳跃 |
| `assets/strips/flop.png` | 任务失败 |
| `assets/strips/quiet.png` | 等待回复和查看结果 |

需要 Node.js、`sharp` 0.35 或更高版本。浏览器检查还需要 Playwright 和 Chromium。项目会查找 Codex 运行时中的模块，也可以使用 `CODEX_SHARP_PATH` 和 `CODEX_PLAYWRIGHT_PATH` 指定模块目录。

```powershell
npm run build
npm run verify:self-test
npm run verify:browser
```

| 命令 | 作用 |
| --- | --- |
| `npm run build` | 从原画生成桌宠、安装包、动画预览和 README 图像 |
| `npm run build:smooth` | 在内存中合成九种动作，生成静态安装包和 34 页预览 |
| `npm run preview:smooth` | 从生成的图集导出 GIF、九宫格和本地对比页 |
| `npm run verify` | 检查文件结构、图集和本机安装副本 |
| `npm run verify:self-test` | 执行静态检查和错误输入测试 |
| `npm run verify:browser` | 在 Chromium 中检查动画、九宫格和紧凑视口 |

构建器会拒绝旧版目录、多余的输出和缺失的安装包。它不会删除原有文件。发现旧的 `dist/` 时，先把它移出项目，再重新运行构建。

## 文件与动画规格

### 清单

`pet.json` 必须与目录身份一致。

```json
{
  "id": "umaru-smooth",
  "displayName": "umaru",
  "description": "你写代码，小埋吃薯片。等你回复时打个盹，任务一完成就翻开漫画。",
  "spritesheetPath": "spritesheet.webp"
}
```

### 图集

- 安装包是单页 `1536 × 1872` 的 RGBA WebP。
- 每格是 `192 × 208` 像素。
- 九行的有效格数依次为 `6, 8, 8, 4, 5, 8, 6, 6, 6`。
- 未使用的格子完全透明，透明像素的 RGB 必须为零。
- 待机和工作行各有六个独立姿势，左右跑动行互为镜像。
- `dist/previews/umaru-smooth.webp` 是 34 页动画，只用于视觉预览和比较页。

Codex 按状态选择一行，再按列切帧。安装图集中的待机和工作动作由 Codex 原生播放。预览文件每 `1640` 毫秒循环一次，其中包含两个各 `820` 毫秒的工作循环。

## 验证边界

| 层级 | 已验证内容 | 仍需人工确认 |
| --- | --- | --- |
| 静态检查 | 文件结构、单页图集、透明区、边距、57 个不同姿势、左右镜像、安装副本字节一致 | 无 |
| 浏览器检查 | 九宫格加载、待机和工作变化、503 备用入口、减少动态效果、紧凑视口 | 无 |
| Codex 客户端 | 未自动打开真实客户端 | 实际显示效果、工作动画持续时间和选中的桌宠 |

## Windows 长任务动画

在 Windows 桌面客户端 `26.1218.6710.0` 中，工作状态曾观察到连续播放 3 轮、每轮 `820` 毫秒，随后回到第 0 行待机动作。活动卡片可以继续报告同一个任务的进度。这个行为由客户端控制，项目不提供额外的后台补播程序。

## 使用范围

本项目是《干物妹！小埋》的非官方同人作品，仅供本地个人使用。未经权利人授权，请勿出售、分发角色素材或发布桌宠包。
