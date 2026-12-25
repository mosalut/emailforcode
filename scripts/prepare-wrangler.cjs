/**
 * Cloudflare Workers Builds 多账号动态 D1 绑定注入脚本
 *
 * 用法（在两个 Cloudflare 账号各自的 Worker -> Settings -> Build 中配置）：
 *   Build command:  node scripts/prepare-wrangler.cjs
 *   Deploy command: npx wrangler deploy
 *   Build variable: D1_DATABASE_ID = <当前账号的 D1 Database ID>
 *                   D1_DATABASE_NAME = email-db (可选，默认 email-db)
 *
 * 效果：在构建容器内临时将当前账号的 d1_databases 注入 wrangler.jsonc，
 *       避免每次 git push 冲掉控制台绑定的 DB，同时 Git 仓库不硬编码任何账号 ID。
 */
const fs = require('fs');
const path = require('path');

const configPath = path.resolve(__dirname, '..', 'wrangler.jsonc');
const d1Id = (process.env.D1_DATABASE_ID || '').trim();
const d1Name = (process.env.D1_DATABASE_NAME || 'email-db').trim();
const enableSendEmail = (process.env.ENABLE_SEND_EMAIL || '').trim().toLowerCase() === 'true';

if (!d1Id && !enableSendEmail) {
  console.log('[prepare-wrangler] D1_DATABASE_ID 未设置，保持 wrangler.jsonc 原样。');
  process.exit(0);
}

const raw = fs.readFileSync(configPath, 'utf8');
// 去除 JSONC 注释（仅保留纯 JSON）
const stripped = raw
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '');

const config = JSON.parse(stripped);

if (d1Id) {
  config.d1_databases = [
    {
      binding: 'DB',
      database_name: d1Name,
      database_id: d1Id,
    },
  ];
  console.log(`[prepare-wrangler] 已注入 D1 绑定: DB -> ${d1Name} (${d1Id})`);
}

if (enableSendEmail) {
  config.send_email = [{ name: 'SEND_EMAIL' }];
  console.log('[prepare-wrangler] 已注入 Send Email 绑定: SEND_EMAIL');
}

fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n', 'utf8');
