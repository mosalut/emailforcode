# Cloudflare Email Web Receiver

基于 Cloudflare Email Routing、Cloudflare Worker 与 D1 数据库构建的现代化邮件接收与 Web 渲染服务。

**特性：**
- **一体化架构 (All-in-One)**：一个 Worker 同时承载 Email Routing 接收解析与 Web 界面渲染，无需额外服务器。
- **邮件完整解析**：集成 `postal-mime`，支持解析邮件发件人、收件人、主题、正文、附件元信息及原始 HTML。
- **安全渲染沙箱**：HTML 视图采用受限沙箱 `iframe`，杜绝 XSS 风险；支持一键切换纯文本和 HTML 视图。
- **Cloudflare D1 存储**：结构化存储邮件，具备毫秒级响应、分页与快速模糊搜索。
- **权限安全访问**：支持通过 `ACCESS_PASSWORD` 配置访问密码，未认证者无法查看邮件内容。
- **GitHub 自动部署 (CI/CD)**：支持将代码推送至 GitHub `master` 分支通过 GitHub Actions 或 Cloudflare Git 整合自动部署。

---

## 目录结构

```text
├── .github/workflows/
│   └── deploy.yml          # GitHub Actions 自动构建与部署工作流 (master 分支)
├── src/
│   ├── index.ts            # Worker 主入口 (email 接收钩子 + fetch Web/API 服务)
│   └── ui.ts               # 内置现代化 Web 邮箱界面 (Tailwind CSS 响应式)
├── schema.sql              # D1 数据库建表语句与索引
├── wrangler.jsonc          # Cloudflare Worker 配置文件
├── package.json
└── tsconfig.json
```

---

## 部署与配置步骤

### 第一步：创建 Cloudflare D1 数据库

在项目根目录下通过 Wrangler 命令行（或在 Cloudflare 控制台 > Storage & Databases > D1）创建数据库：

```bash
npx wrangler d1 create email-db
```

执行后终端会输出类似如下信息：
```text
database_name = "email-db"
database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
```

将获得的 `database_id` 填入 `wrangler.jsonc`：
```jsonc
"d1_databases": [
  {
    "binding": "DB",
    "database_name": "email-db",
    "database_id": "填入你的database_id"
  }
]
```

并在远程 Cloudflare D1 中初始化数据表：
```bash
npx wrangler d1 execute email-db --remote --file=./schema.sql
```

---

### 第二步：推送代码至 GitHub 仓库（master 分支）

1. 在 GitHub 上新建一个空仓库（例如 `cf-email-web-receiver`）。
2. 在本地执行推送：
```bash
git add .
git commit -m "feat: initial commit for email receiver and web ui"
git remote add origin https://github.com/你的用户名/你的仓库名.git
git push -u origin master
```

---

### 第三步：配置 GitHub Actions 自动部署

若使用 GitHub Actions 自动构建与部署，需在 GitHub 仓库中设置两个 Secret：

1. 打开 GitHub 仓库页面，进入 **Settings** -> **Secrets and variables** -> **Actions** -> **New repository secret**。
2. 添加以下两个密钥：
   - `CLOUDFLARE_API_TOKEN`：在 Cloudflare 控制台右上角 **My Profile -> API Tokens** 中生成，选择模板 **Edit Cloudflare Workers**。
   - `CLOUDFLARE_ACCOUNT_ID`：在 Cloudflare 控制台 Workers 概览页右侧获取你的 Account ID。

配置完成后，之后每次向 `master` 分支执行 `git push`，GitHub Actions 就会自动将最新版本部署至 Cloudflare Workers。

> **备选方式（Cloudflare 官方 Git 绑定）：**
> 也可以在 Cloudflare Dashboard 中进入 **Workers & Pages** -> **Create application** -> **Workers** -> **Connect to Git**，直接授权并选择你的 GitHub 仓库与 `master` 分支，Cloudflare 将原生自动监听 master 分支变动并自动构建。

---

### 第四步：在 Cloudflare 配置 Email Routing 路由到该 Worker

由于你的域名 Email 服务已开启：
1. 登录 Cloudflare Dashboard，进入对应域名的 **Email** -> **Email Routing** -> **Routing Rules（路由规则）**。
2. 在 **Custom addresses（自定义地址）** 中点击 **Create address**（或直接配置 **Catch-all address** 接收全部前缀）：
   - **Action（操作）**：选择 **Send to a Worker**（发送到 Worker）。
   - **Destination（目标）**：选择刚才部署的 Worker（`cf-email-web-receiver`）。
3. 保存并启用规则。

---

### 第五步：访问 Web 界面

部署完成后，在 Cloudflare Worker 页面会看到分配的访问域名（例如 `https://cf-email-web-receiver.<你的子域>.workers.dev`），也可以在 Worker 设置中绑定你自己的自定义二级域名。

直接在浏览器中打开该 URL，即可看到邮件收件箱 Web 界面：
- 实时查收发往你域名的邮件。
- 点击邮件查看发件人、收件人、时间、附件状态。
- 在 **HTML 视图** 与 **纯文本视图** 间无缝切换。
- 支持实时搜索与一键删除。

---

## 环境变量说明 (可选安全设置)

在 `wrangler.jsonc` 的 `vars` 中可根据需要配置：

```jsonc
"vars": {
  // 可选：设置访问密码。留空为免密公开访问；若配置密码，打开网页和请求 API 时需输入该密码解锁
  "ACCESS_PASSWORD": "your-secure-password",
  // 网页顶部显示的标题
  "SITE_TITLE": "我的域名邮箱收件箱"
}
```
修改后提交推送至 `master` 分支即可自动生效。
