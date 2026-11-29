import PostalMime from 'postal-mime';
import { getHtml } from './ui';

export interface Env {
  DB: D1Database;
  ACCESS_PASSWORD?: string;
  SITE_TITLE?: string;
}

export interface AttachmentMeta {
  filename: string;
  mimeType: string;
  size: number;
}

export default {
  /**
   * Cloudflare Email Routing 接收处理器
   * 当绑定的域名邮箱收到邮件时，Cloudflare 会触发此方法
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

      // 4. 持久化存入 Cloudflare D1 数据库
      await env.DB.prepare(`
        INSERT INTO emails (
          id, message_id, from_address, from_name, to_address,
          subject, text_content, html_content, raw_size,
          has_attachments, attachments_json, is_read, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
      `).bind(
        id,
        messageId,
        fromAddress,
        fromName,
        toAddress,
        subject,
        textContent,
        htmlContent,
        rawSize,
        hasAttachments,
        attachmentsJson,
        createdAt
      ).run();

      console.log(`[Email Received] id=${id}, from=${fromAddress}, to=${toAddress}, subject=${subject}`);
    } catch (err) {
      console.error('[Email Processing Error]', err);
      // 不中断流程，防止 Cloudflare 重复重试弹回邮件，若有需要可抛出异常拒信
    }
  },

  /**
   * HTTP Web 服务与 API 处理器
   * 用于向用户展示邮件阅读器 UI，以及查询/管理已收邮件
   */
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    // 鉴权检查函数
    const checkAuth = (): boolean => {
      if (!env.ACCESS_PASSWORD || env.ACCESS_PASSWORD.trim() === '') {
        return true; // 未设置密码，默认开放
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

    // 所有后续 API 路由需要校验访问权限
    if (!checkAuth()) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    // 3. API: 邮件列表 (分页 + 搜索)
    if (pathname === '/api/emails' && request.method === 'GET') {
      const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
      const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get('limit') || '20', 10)));
      const offset = (page - 1) * limit;
      const search = (url.searchParams.get('q') || '').trim();

      let countSql = 'SELECT COUNT(*) as total FROM emails';
      let selectSql = `
        SELECT id, message_id, from_address, from_name, to_address,
               subject, raw_size, has_attachments, is_read, created_at
        FROM emails
      `;
      const params: any[] = [];

      if (search) {
        const whereClause = ' WHERE subject LIKE ? OR from_address LIKE ? OR to_address LIKE ?';
        const likeStr = `%${search}%`;
        countSql += whereClause;
        selectSql += whereClause;
        params.push(likeStr, likeStr, likeStr);
      }

      selectSql += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';

      const totalResult = await env.DB.prepare(countSql).bind(...params).first<{ total: number }>();
      const total = totalResult?.total || 0;

      const listParams = [...params, limit, offset];
      const emailsResult = await env.DB.prepare(selectSql).bind(...listParams).all();

      return jsonResponse({
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
        emails: emailsResult.results,
      });
    }

    // 4. API: 邮件详情查询 (GET /api/emails/:id)
    const emailDetailMatch = pathname.match(/^\/api\/emails\/([a-zA-Z0-9_-]+)$/);
    if (emailDetailMatch && request.method === 'GET') {
      const emailId = emailDetailMatch[1];
      const email = await env.DB.prepare(`
        SELECT * FROM emails WHERE id = ?
      `).bind(emailId).first();

      if (!email) {
        return jsonResponse({ error: 'Email not found' }, 404);
      }

      // 将邮件标记为已读
      ctx.waitUntil(
        env.DB.prepare('UPDATE emails SET is_read = 1 WHERE id = ?').bind(emailId).run()
      );

      return jsonResponse(email);
    }

    // 5. API: 删除邮件 (DELETE /api/emails/:id)
    if (emailDetailMatch && request.method === 'DELETE') {
      const emailId = emailDetailMatch[1];
      await env.DB.prepare('DELETE FROM emails WHERE id = ?').bind(emailId).run();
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
