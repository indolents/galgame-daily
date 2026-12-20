# Galgame 日报 · GitHub Actions 云端版（免费，无需电脑/手机常开）

每 2 天由 GitHub Actions 在云端跑一轮（cron 每天 10:00 UTC = 北京时间 18:00 触发，脚本内部 44 小时门槛控制实际频率），用你的 DeepSeek API 做判断/翻译，结果自动发布到 **GitHub Pages**，手机打开链接看日报，还能"添加到主屏幕"当 App 图标。

## 一次性配置（约 10 分钟）

1. **创建仓库**：GitHub 上 New repository → 名字随便（如 `galgame-daily`）→ 选 **Public** → Create。
   （Public 才能免费开 Pages；SMTP 密码/Key 都不进仓库，只放 Secrets。）
2. **上传文件**：把本目录（`galgame-actions` 里的**全部内容**，包括隐藏的 `.github` 文件夹）传到仓库根目录。
   - 如果网页上传时 `.github` 不见了：在仓库页面 Add file → Create new file，文件名填 `.github/workflows/daily.yml`，把本目录 `.github/workflows/daily.yml` 的内容原样粘贴进去提交即可。
3. **加两个 Secret**：仓库 Settings → Secrets and variables → Actions → New repository secret：
   - `DEEPSEEK_API_KEY`：你的 DeepSeek key（要余额充足）
   - `MAIL_CONFIG_JSON`（可选）：把电脑上 `galgame-mobile/app/.runtime/mail-config.json` 的完整内容粘进去，用于发邮件；不加班也不影响 Pages 看日报
4. **开启 Pages**：Settings → Pages → Build and deployment → Source 选 **GitHub Actions**。
5. **手动试跑**：仓库 Actions 标签 → 左侧 `galgame-daily` → 右侧 **Run workflow** → Run。
   等几分钟看日志：
   - `[scan] 成功；窗口 ... 候选 N 条` → 贴吧抓取通了
   - `[works] 解析完成`、`[build] 已生成 ...`、`──── 完成 ────` → 成功
   - 日志里如果出现 DeepSeek 402 / 贴吧失败，把报错截图发我
6. 成功后打开 `https://<你的用户名>.github.io/<仓库名>/` 就是最新日报；手机浏览器里"添加到主屏幕"当图标用。

## 状态怎么保存

- 每次运行结束（无论成败）workflow 会把状态文件 commit 回仓库：`app/.runtime/schedule/`（checkpoint、recommended、未完成窗口缓存）、`schedule-hub/`（hub.json、documents、inbox、outbox、results）、`daily/dlsite-pool.json`、`daily-data.json` 等，使用 `github-actions[bot]` 提交。
- 状态只在整轮成功后推进 checkpoint，中途失败下次可原窗重跑；每次 commit 也让仓库保持"有活动"，避免 GitHub 的 60 天无活动停用 schedule。
- 日报 HTML、封面/立绘图片只进 Pages 部署产物，不提交仓库；Pages 每次只保留最新一期。

## 注意事项

- **网络**：GitHub 美国机器访问 bugbug.news / dlsite.com / vndb.org 直连没问题；**百度贴吧从境外 IP 能否稳定抓取是唯一不确定点**，第一次 Run workflow 日志里的 `[scan] 成功` 很关键——如果贴吧报错/被安全验证，告诉我，再想别的办法（例如代理走你的订阅）。
- **免费额度**：Public 仓库 Actions 不限分钟；单轮通常 10–30 分钟，远低于限制。
- **定时不准时**：GitHub 的 schedule 高峰可能延迟 5–20 分钟才开跑，属正常；44 小时门槛会自动适配。
- **DeepSeek 费用**：按量计费，一轮约几毛到两三块，两个月大约 ¥15–60（取决于文章长度与帖量）。
- 想立刻手动跑：Actions → `galgame-daily` → Run workflow；想暂停：Actions 页面右上角 `...` → Disable workflow。
