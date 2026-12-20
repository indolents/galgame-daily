# Galgame 日报作品介绍

运行环境为 Node.js 18 或更高版本。生成过程使用内置 fetch 读取 VNDB，标签使用本地中文词典，Q 版插画使用随程序保存的 PNG。

在项目根目录单独生成当期作品介绍：

```powershell
node scripts/galgame-guide/generate.cjs
```

默认读取 `.runtime/daily-data.json` 的 `date` 和 `cards[].vndb`，写入桌面 `galgame日报/YYYY-MM-DD galgame作品介绍.html`。日常运行 `.runtime/build-daily.cjs` 构建该输入时，也会调用此生成器。桌面日报文件夹中的 `生成作品介绍.cmd` 可用于单独重跑。

生成历史日报时，将那一期的日报 HTML 或 JSON 拖到 `生成作品介绍.cmd` 上。程序按文件内的日期和作品索引生成对应日期的介绍页。优先读取 HTML 中的 `<script type="application/json" id="work-index">`，其中包含 `date` 和 `works[].vndb`。已有旧日报的 W 索引也可读取。新生成的作品介绍页同样保存本期原始作品索引，可以拖入重跑。其他格式的 HTML 会提示使用 JSON。

指定其他输入及输出目录：

```powershell
node scripts/galgame-guide/generate.cjs "D:/日报/当天.json" "D:/日报/成品"
```

默认日报文件缺失时，在同目录读取 `works-meta.json` 的 `works[].id`。备用清单没有日期时取文件的本地修改日期。拖入的文件缺失会提示检查路径。重复编号按一部统计。编号无效、查询失败或图片下载失败时会以非零状态退出，已有介绍页保留，可重跑。

作品以当天清单为起点，按前传、续作、外传、相关系列等指定关系扩展两层，排除替代版本及仅共用角色。每部均按同一版式展示。角色取本作有图的女性主角和主要角色。同一角色出现在多作时共用一个本地图片文件。

仅采用 VNDB 标为无剧透的标签。通常每部取 12 至 16 个，资料稀少时按实际数量展示。选中标签先查本目录 tags.json 的种子词，再按 VNDB 标签编号查项目已有的中文词典。未知项保留原文，各期去重汇总在输出目录的 untranslated.log 中。

作品和角色资料缓存 24 小时，位于 `.runtime/galgame-guide-cache-v1`。首跑和缓存过期时需要联网。成品可以离线打开，复制到其他设备时将 HTML、covers 和 chars 一起复制。

可在项目根目录运行 `node --test scripts/galgame-guide/input.test.cjs`，检查不同日期、数量、HTML 索引格式及无效输入。
