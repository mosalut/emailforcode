import PostalMime from 'postal-mime';
import { getHtml } from './ui';

export interface Env {
  // 数据库已按需暂时注释，后续需要时解开注释并配置 wrangler.jsonc 即可
  DB?: D1Database;
  ACCESS_PASSWORD?: string;
  SITE_TITLE?: string;
}

export interface AttachmentMeta {
  filename: string;
  mimeType: string;
  size: number;
}

export interface EmailRecord {
  id: string;
  message_id: string;
  from_address: string;
  from_name: string;
  to_address: string;
  subject: string;
  text_content: string;
  html_content: string;
  raw_size: number;
  has_attachments: number;
  attachments_json: string;
  is_read: number;
  created_at: number;
}

/**
 * 内存暂存区（无需数据库，开着页面即收即显）
 * 保存最近 50 封接收到的邮件
 */
const inMemoryEmails: EmailRecord[] = [];

export default {
  /**
   * Cloudflare Email Routing 接收处理器
   */
  async email(message: ForwardableEmailMessage, env: Env, ctx: ExecutionContext): Promise<void> {
    try {
      // 1. 读取邮件原始流
      const rawResponse = new Response(message.raw);
      const rawBuffer = await rawResponse.arrayBuffer();

      // 2. 使用 postal-mime 解析 RFC 822 邮件内容
      const parser = new PostalMime();
      const parsed = await parser.parse(rawBuffer);

      // 3. 提取核心元数据
      const id = crypto.randomUUID();
      const messageId = parsed.messageId || '';
      const fromAddress = parsed.from?.address || message.from;
      const fromName = parsed.from?.name || '';
      const toAddress = message.to;
      const subject = parsed.subject || '(无主题)';
      const textContent = parsed.text || '';
      const htmlContent = parsed.html || '';
      const rawSize = message.rawSize || rawBuffer.byteLength;

      const attachments: AttachmentMeta[] = (parsed.attachments || []).map((att) => {
        let size = 0;
        if (att.content) {
          if (typeof att.content === 'string') {
            size = att.content.length;
          } else if (att.content instanceof ArrayBuffer || ArrayBuffer.isView(att.content)) {
            size = att.content.byteLength;
          }
        }
        return {
          filename: att.filename || 'attachment',
          mimeType: att.mimeType || 'application/octet-stream',
          size,
        };
      });

      const hasAttachments = attachments.length > 0 ? 1 : 0;
      const attachmentsJson = JSON.stringify(attachments);
      const createdAt = parsed.date ? new Date(parsed.date).getTime() : Date.now();

      const newRecord: EmailRecord = {
        id,
        message_id: messageId,
        from_address: fromAddress,
        from_name: fromName,
        to_address: toAddress,
        subject,
        text_content: textContent,
        html_content: htmlContent,
        raw_size: rawSize,
        has_attachments: hasAttachments,
        attachments_json: attachmentsJson,
        is_read: 0,
        created_at: createdAt,
      };

      // 存入内存列表头部
      inMemoryEmails.unshift(newRecord);
      if (inMemoryEmails.length > 50) {
        inMemoryEmails.pop();
      }

      /*
      // ================== 数据库持久化代码（已按需暂时注释） ==================
      if (env.DB) {
        await env.DB.prepare(`
          INSERT INTO emails (
            id, message_id, from_address, from_name, to_address,
            subject, text_content, html_content, raw_size,
            has_attachments, attachments_json, is_read, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
        `).bind(
          id, messageId, fromAddress, fromName, toAddress,
          subject, textContent, htmlContent, rawSize,
          hasAttachments, attachmentsJson, createdAt
        ).run();
      }
      // ====================================================================
      */

      console.log(`[Email Received] id=${id}, from=${fromAddress}, to=${toAddress}, subject=${subject}`);
    } catch (err) {
      console.error('[Email Processing Error]', err);
    }
  },

  /**
   * HTTP Web 服务与 API 处理器
   */
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    // 鉴权检查函数
    const checkAuth = (): boolean => {
      if (!env.ACCESS_PASSWORD || env.ACCESS_PASSWORD.trim() === '') {
        return true;
      }
      const authHeader = request.headers.get('Authorization') || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      const queryToken = url.searchParams.get('token') || '';
      return token === env.ACCESS_PASSWORD || queryToken === env.ACCESS_PASSWORD;
    };

    // 1. Web 页面
    if (pathname === '/' || pathname === '/index.html') {
      const html = getHtml(env.SITE_TITLE || 'Cloudflare Email Inbox', Boolean(env.ACCESS_PASSWORD));
      return new Response(html, {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache',
        },
      });
    }

    // 2. 鉴权探针
    if (pathname === '/api/auth-check') {
      if (!checkAuth()) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      return jsonResponse({ status: 'ok' });
    }

    // 3. 模拟测试邮件 API (方便无需实际发信即可在 Web 预览渲染)
    if (pathname === '/api/mock-test' && request.method === 'POST') {
      if (!checkAuth()) return jsonResponse({ error: 'Unauthorized' }, 401);

      const testEmail: EmailRecord = {
        id: crypto.randomUUID(),
        message_id: '<test-' + Date.now() + '@mock.local>',
        from_address: 'support@service.com',
        from_name: 'Customer Support',
        to_address: 'test@mosalut.asia',
        subject: '欢迎使用 Cloudflare 邮件渲染服务 (测试邮件)',
        text_content: '您好！\n\n这是一封测试邮件，用于检验 Web 页面的渲染效果。\n\n当前无需数据库，直接常驻内存查看。',
        html_content: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
            <div style="text-align: center; margin-bottom: 24px;">
              <span style="display: inline-block; padding: 8px 16px; background: #0284c7; color: white; border-radius: 9999px; font-size: 14px; font-weight: 600;">Cloudflare Email Receiver</span>
            </div>
            <h2 style="color: #0f172a; margin-top: 0;">🎉 邮件渲染测试成功！</h2>
            <p style="color: #475569; line-height: 1.6;">
              你好！当 Cloudflare Email Routing 收到发往你域名的邮件时，会直接触发 Worker 并将内容推送到此页面。
            </p>
            <div style="background: #f8fafc; border-left: 4px solid #0284c7; padding: 12px 16px; margin: 20px 0; border-radius: 4px;">
              <p style="margin: 0; color: #334155; font-size: 14px;">
                💡 <strong>提示：</strong> 目前数据库代码已全部注释，免去配置 D1 的步骤。邮件将临时保存在 Worker 内存中，开着页面即可随时查看与渲染！
              </p>
            </div>
            <p style="color: #94a3b8; font-size: 12px; margin-top: 32px; border-top: 1px solid #f1f5f9; padding-top: 16px;">
              来自 Cloudflare Worker 接收器 · 时间：${new Date().toLocaleString('zh-CN')}
            </p>
          </div>
        `,
        raw_size: 1420,
        has_attachments: 0,
        attachments_json: '[]',
        is_read: 0,
        created_at: Date.now(),
      };

      inMemoryEmails.unshift(testEmail);
      return jsonResponse({ success: true, email: testEmail });
    }

    // 后续 API 鉴权
    if (!checkAuth()) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    // 4. API: 邮件列表 (从内存读取)
    if (pathname === '/api/emails' && request.method === 'GET') {
      const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
      const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get('limit') || '20', 10)));
      const search = (url.searchParams.get('q') || '').trim().toLowerCase();

      /*
      // ================== 数据库查询代码（已按需暂时注释） ==================
      if (env.DB) {
        ...
      }
      // ====================================================================
      */

      // 从内存中检索并过滤
      let filtered = inMemoryEmails;
      if (search) {
        filtered = inMemoryEmails.filter(
          (m) =>
            m.subject.toLowerCase().includes(search) ||
            m.from_address.toLowerCase().includes(search) ||
            m.to_address.toLowerCase().includes(search)
        );
      }

      const total = filtered.length;
      const offset = (page - 1) * limit;
      const paged = filtered.slice(offset, offset + limit).map((m) => ({
        id: m.id,
        message_id: m.message_id,
        from_address: m.from_address,
        from_name: m.from_name,
        to_address: m.to_address,
        subject: m.subject,
        raw_size: m.raw_size,
        has_attachments: m.has_attachments,
        is_read: m.is_read,
        created_at: m.created_at,
      }));

      return jsonResponse({
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
        emails: paged,
      });
    }

    // 5. API: 邮件详情查询 (GET /api/emails/:id)
    const emailDetailMatch = pathname.match(/^\/api\/emails\/([a-zA-Z0-9_-]+)$/);
    if (emailDetailMatch && request.method === 'GET') {
      const emailId = emailDetailMatch[1];

      /*
      // ================== 数据库查询代码（已按需暂时注释） ==================
      if (env.DB) {
        const email = await env.DB.prepare('SELECT * FROM emails WHERE id = ?').bind(emailId).first();
        ...
      }
      // ====================================================================
      */

      const email = inMemoryEmails.find((m) => m.id === emailId);
      if (!email) {
        return jsonResponse({ error: 'Email not found' }, 404);
      }

      email.is_read = 1;
      return jsonResponse(email);
    }

    // 6. API: 删除邮件 (DELETE /api/emails/:id)
    if (emailDetailMatch && request.method === 'DELETE') {
      const emailId = emailDetailMatch[1];

      /*
      // ================== 数据库删除代码（已按需暂时注释） ==================
      if (env.DB) {
        await env.DB.prepare('DELETE FROM emails WHERE id = ?').bind(emailId).run();
      }
      // ====================================================================
      */

      const index = inMemoryEmails.findIndex((m) => m.id === emailId);
      if (index !== -1) {
        inMemoryEmails.splice(index, 1);
      }
      return jsonResponse({ success: true, deletedId: emailId });
    }

    // 404
    return jsonResponse({ error: 'Not Found' }, 404);
  },
};

function jsonResponse(data: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}
