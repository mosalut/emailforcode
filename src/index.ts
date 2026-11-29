import PostalMime from 'postal-mime';
import { EmailMessage } from 'cloudflare:email';
import { getHtml } from './ui';

export interface SendEmailBinding {
  send(message: EmailMessage): Promise<void>;
}

export interface Env {
  DB: D1Database;
  SEND_EMAIL?: SendEmailBinding;
  RESEND_API_KEY?: string;
  ACCESS_PASSWORD?: string;
  SITE_TITLE?: string;
  DEFAULT_FROM_DOMAIN?: string;
}

export interface AttachmentMeta {
  filename: string;
  mimeType: string;
  size: number;
}

export default {
  /**
   * Cloudflare Email Routing 接收处理器
   * 收到邮件时，解析后直接持久化写入 D1 数据库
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

      console.log(`[Email Received & Saved to D1] id=${id}, from=${fromAddress}, to=${toAddress}, subject=${subject}`);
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
      const defaultDomain = env.DEFAULT_FROM_DOMAIN || '';
      const defaultTitle = defaultDomain ? `${defaultDomain} 邮箱收件箱` : 'Cloudflare Email Inbox';
      const html = getHtml(env.SITE_TITLE || defaultTitle, Boolean(env.ACCESS_PASSWORD), defaultDomain);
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

    // 后续 API 统一鉴权
    if (!checkAuth()) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    // 3. API: 邮件列表 (从 D1 查询)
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

    // 5. API: 删除单封邮件 (DELETE /api/emails/:id)
    if (emailDetailMatch && request.method === 'DELETE') {
      const emailId = emailDetailMatch[1];
      await env.DB.prepare('DELETE FROM emails WHERE id = ?').bind(emailId).run();
      return jsonResponse({ success: true, deletedId: emailId });
    }

    // 6. API: 清空全部邮件 (POST /api/emails/clear-all)
    if (pathname === '/api/emails/clear-all' && request.method === 'POST') {
      await env.DB.prepare('DELETE FROM emails').run();
      return jsonResponse({ success: true, message: 'All emails cleared' });
    }

    // 7. API: 发送邮件 (POST /api/send)
    if (pathname === '/api/send' && request.method === 'POST') {
      try {
        const body = (await request.json()) as {
          from?: string;
          to?: string;
          subject?: string;
          content?: string;
        };

        const defaultDomain = env.DEFAULT_FROM_DOMAIN || '';
        const defaultFrom = defaultDomain ? `admin@${defaultDomain}` : 'admin@mosalut.asia';
        const from = (body.from || defaultFrom).trim();
        const to = (body.to || '').trim();
        const subject = (body.subject || '(无主题)').trim();
        const content = (body.content || '').trim();

        if (!to) {
          return jsonResponse({ error: '收件人地址不能为空' }, 400);
        }
        if (!content) {
          return jsonResponse({ error: '邮件正文内容不能为空' }, 400);
        }

        let sendSuccess = false;
        let lastError = '';

        // 优先策略 1：如果配置了 RESEND_API_KEY，使用 Resend 发件（支持全网任意邮箱，无白名单限制）
        if (env.RESEND_API_KEY && env.RESEND_API_KEY.trim() !== '') {
          try {
            const isHtml = /<[a-z][\s\S]*>/i.test(content);
            const fromDisplayName = from.includes('@') ? from.split('@')[0] : 'Admin';
            const resendRes = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${env.RESEND_API_KEY.trim()}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                from: `${fromDisplayName} <${from}>`,
                to: [to],
                subject,
                [isHtml ? 'html' : 'text']: content,
              }),
            });

            if (resendRes.ok) {
              sendSuccess = true;
            } else {
              const resendData = (await resendRes.json().catch(() => null)) as any;
              console.error('[Resend Error]', resendData);
              const errMsg = resendData?.message || (typeof resendData === 'string' ? resendData : JSON.stringify(resendData));
              lastError = 'Resend 发信失败: ' + errMsg;
            }
          } catch (err: any) {
            console.error('[Resend Exception]', err);
            lastError = err.message || 'Resend 请求异常';
          }
        }

        // 策略 2：如果未配置 Resend，尝试使用 Cloudflare 原生 Send Email 绑定
        if (!sendSuccess && env.SEND_EMAIL) {
          try {
            const rawMime = buildMimeMessage(from, to, subject, content);
            const emailMsg = new EmailMessage(from, to, rawMime);
            await env.SEND_EMAIL.send(emailMsg);
            sendSuccess = true;
          } catch (err: any) {
            console.error('[Cloudflare Send Email Error]', err);
            if (err.message && err.message.includes('not a verified address')) {
              lastError = 'Cloudflare 原生发件限制：目标地址未在 Cloudflare Email Routing 中验证。请在 Cloudflare Worker 的 Variables 中添加 RESEND_API_KEY 解锁全网任意邮箱发信。';
            } else {
              lastError = err.message || 'Cloudflare Send Email 报错';
            }
          }
        }

        // 途径 C：如果均未成功
        if (!sendSuccess) {
          const reason = lastError
            ? `发信失败: ${lastError}`
            : '未检测到可用发信通道。请在 Cloudflare 为该 Worker 绑定 Send Email (send_email) 或配置 RESEND_API_KEY。';
          return jsonResponse({ error: reason }, 500);
        }

        // 发信成功后，同时存入 D1 数据库以便查看已发记录
        const outId = crypto.randomUUID();
        const now = Date.now();
        const isHtml = /<[a-z][\s\S]*>/i.test(content);
        const outDomain = from.includes('@') ? from.split('@')[1] : (defaultDomain || 'local');
        await env.DB.prepare(`
          INSERT INTO emails (
            id, message_id, from_address, from_name, to_address,
            subject, text_content, html_content, raw_size,
            has_attachments, attachments_json, is_read, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '[]', 1, ?)
        `).bind(
          outId,
          `<out-${now}@${outDomain}>`,
          from,
          '发件存根',
          to,
          `[已发送] ${subject}`,
          isHtml ? '' : content,
          isHtml ? content : `<pre style="white-space:pre-wrap;font-family:sans-serif;">${escapeHtml(content)}</pre>`,
          content.length,
          now
        ).run();

        return jsonResponse({ success: true, messageId: outId });
      } catch (err: any) {
        return jsonResponse({ error: err.message || '发送邮件处理失败' }, 500);
      }
    }

    // 404
    return jsonResponse({ error: 'Not Found' }, 404);
  },
};

/**
 * 组装基础 MIME 邮件文本 (兼容 RFC 2822 / UTF-8)
 */
function buildMimeMessage(from: string, to: string, subject: string, content: string): string {
  // UTF-8 Base64 编码主题避免中文乱码
  const encodedSubject = `=?UTF-8?B?${btoa(unescape(encodeURIComponent(subject)))}?=`;
  const isHtml = /<[a-z][\s\S]*>/i.test(content);
  const contentType = isHtml ? 'text/html; charset=UTF-8' : 'text/plain; charset=UTF-8';
  const dateStr = new Date().toUTCString();
  const domain = from.includes('@') ? from.split('@')[1] : 'mosalut.asia';
  const messageId = `<${crypto.randomUUID()}@${domain}>`;

  return [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${encodedSubject}`,
    `Date: ${dateStr}`,
    `Message-ID: ${messageId}`,
    `MIME-Version: 1.0`,
    `Content-Type: ${contentType}`,
    `Content-Transfer-Encoding: 8bit`,
    ``,
    content,
  ].join('\r\n');
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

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
