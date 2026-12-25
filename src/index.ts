import PostalMime from 'postal-mime';
import { EmailMessage } from 'cloudflare:email';
import { getHtml } from './ui';
import {
  StoredAttachment,
  deleteRemoteAttachments,
  fetchStoredAttachment,
  inspectPixeldrainStatus,
  toUint8Array,
  uint8ArrayToBase64,
  uploadAttachment,
} from './storage';

export interface SendEmailBinding {
  send(message: EmailMessage): Promise<void>;
}

export interface Env {
  DB: D1Database;
  SEND_EMAIL?: SendEmailBinding;
  RESEND_API_KEY?: string;
  IMGBB_API_KEY?: string;
  PIXELDRAIN_API_KEY?: string;
  PIXELDRAIN_RETENTION_DAYS?: string;
  ACCESS_PASSWORD?: string;
  SITE_TITLE?: string;
  DEFAULT_FROM_DOMAIN?: string;
}

interface OutgoingFile {
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
}

const MAX_OUTGOING_ATTACHMENTS_BYTES = 12 * 1024 * 1024; // 12 MB

export default {
  /**
   * Cloudflare Email Routing 接收处理器
   * 收到邮件时，解析附件（图片优先 ImgBB，超限或非图片走 Pixeldrain）后写入 D1 数据库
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

      // 4. 并行上传附件到 ImgBB / Pixeldrain
      const rawAttachments = parsed.attachments || [];
      const attachments: StoredAttachment[] = await Promise.all(
        rawAttachments.map(async (att, idx) => {
          const bytes = toUint8Array(att.content);
          const fallbackExt = (att.mimeType || '').split('/')[1]?.split(';')[0] || 'bin';
          const filename = att.filename || `attachment-${idx + 1}.${fallbackExt}`;
          return uploadAttachment(
            bytes,
            {
              filename,
              mimeType: att.mimeType,
              contentId: att.contentId,
              disposition: att.disposition || 'attachment',
            },
            env
          );
        })
      );

      const hasAttachments = attachments.length > 0 ? 1 : 0;
      const attachmentsJson = JSON.stringify(attachments);
      const createdAt = parsed.date ? new Date(parsed.date).getTime() : Date.now();

      // 5. 持久化存入 Cloudflare D1 数据库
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

      console.log(
        `[Email Received & Saved to D1] id=${id}, from=${fromAddress}, to=${toAddress}, subject=${subject}, attachments=${attachments.length}`
      );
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

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(),
      });
    }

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
      const params: unknown[] = [];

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

    // 4. API: 邮件详情查询 (GET /api/emails/:id) — 动态检查 Pixeldrain 剩余天数与过期状态
    const emailDetailMatch = pathname.match(/^\/api\/emails\/([a-zA-Z0-9_-]+)$/);
    if (emailDetailMatch && request.method === 'GET') {
      const emailId = emailDetailMatch[1];
      const email = await env.DB.prepare(`
        SELECT * FROM emails WHERE id = ?
      `).bind(emailId).first<Record<string, unknown>>();

      if (!email) {
        return jsonResponse({ error: 'Email not found' }, 404);
      }

      const rawList = parseAttachmentsJson(email.attachments_json as string | undefined);
      let dbNeedsUpdate = false;

      const enriched = await Promise.all(
        rawList.map(async (att, index) => {
          let expired = Boolean(att.expired);
          let remainingDays: number | null = null;

          if (att.provider === 'pixeldrain' && att.id) {
            const status = await inspectPixeldrainStatus(att, env);
            expired = status.expired;
            remainingDays = status.remainingDays;
            if (status.statusChanged && !att.expired) {
              att.expired = true;
              dbNeedsUpdate = true;
            }
          }

          const downloadable =
            (att.provider === 'pixeldrain' && Boolean(att.id)) ||
            (att.provider === 'imgbb' && Boolean(att.url));

          // 内嵌图渲染地址：ImgBB 走直链，Pixeldrain 走本服务代理（避免暴露 Pixeldrain 且避免防盗链 403）
          let inlineUrl: string | null = null;
          if (downloadable && !expired) {
            if (att.provider === 'imgbb' && att.url) {
              inlineUrl = att.url;
            } else if (att.provider === 'pixeldrain' && att.id) {
              inlineUrl = `/api/attachments/${encodeURIComponent(emailId)}/${index}?inline=1`;
            }
          }

          return {
            index,
            filename: att.filename,
            mimeType: att.mimeType,
            size: att.size,
            provider: att.provider || 'none',
            contentId: att.contentId || null,
            disposition: att.disposition || 'attachment',
            downloadable,
            expired,
            remainingDays,
            inlineUrl,
          };
        })
      );

      // 标记已读 + 若有附件刚刚被检测到过期，回写 D1 缓存状态
      ctx.waitUntil(
        (async () => {
          if (dbNeedsUpdate) {
            await env.DB.prepare('UPDATE emails SET is_read = 1, attachments_json = ? WHERE id = ?')
              .bind(JSON.stringify(rawList), emailId)
              .run();
          } else {
            await env.DB.prepare('UPDATE emails SET is_read = 1 WHERE id = ?').bind(emailId).run();
          }
        })()
      );

      return jsonResponse({
        ...email,
        attachments: enriched,
      });
    }

    // 5. API: 附件下载 / 内嵌图代理 (GET /api/attachments/:emailId/:index)
    const attachmentMatch = pathname.match(/^\/api\/attachments\/([a-zA-Z0-9_-]+)\/(\d+)$/);
    if (attachmentMatch && request.method === 'GET') {
      const emailId = attachmentMatch[1];
      const attIndex = parseInt(attachmentMatch[2], 10);
      const isInline = url.searchParams.get('inline') === '1';

      const email = await env.DB.prepare('SELECT attachments_json FROM emails WHERE id = ?')
        .bind(emailId)
        .first<{ attachments_json?: string }>();

      if (!email) {
        return jsonResponse({ error: '邮件不存在' }, 404);
      }

      const list = parseAttachmentsJson(email.attachments_json);
      const att = list[attIndex];
      if (!att) {
        return jsonResponse({ error: '附件不存在' }, 404);
      }

      const fetched = await fetchStoredAttachment(att, env);

      if (fetched.status === 'expired') {
        if (!att.expired) {
          att.expired = true;
          ctx.waitUntil(
            env.DB.prepare('UPDATE emails SET attachments_json = ? WHERE id = ?')
              .bind(JSON.stringify(list), emailId)
              .run()
          );
        }
        return jsonResponse({ error: '该附件已过期或已被清理', expired: true }, 410);
      }

      if (fetched.status === 'error') {
        return jsonResponse({ error: fetched.message }, 502);
      }

      const safeFilename = (att.filename || 'attachment').replace(/[\r\n"]/g, '_');
      const asciiFallback = safeFilename.replace(/[^\x20-\x7E]/g, '_') || 'attachment';
      const contentDisposition = isInline
        ? `inline; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`
        : `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`;

      return new Response(fetched.response.body, {
        status: 200,
        headers: {
          ...corsHeaders(),
          'Content-Type': att.mimeType || fetched.response.headers.get('Content-Type') || 'application/octet-stream',
          'Content-Disposition': contentDisposition,
          'Cache-Control': isInline ? 'private, max-age=3600' : 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    // 6. API: 删除单封邮件 (DELETE /api/emails/:id) — 同步清理 Pixeldrain 文件
    if (emailDetailMatch && request.method === 'DELETE') {
      const emailId = emailDetailMatch[1];
      const existing = await env.DB.prepare('SELECT attachments_json FROM emails WHERE id = ?')
        .bind(emailId)
        .first<{ attachments_json?: string }>();

      await env.DB.prepare('DELETE FROM emails WHERE id = ?').bind(emailId).run();

      if (existing?.attachments_json) {
        const list = parseAttachmentsJson(existing.attachments_json);
        ctx.waitUntil(deleteRemoteAttachments(list, env));
      }

      return jsonResponse({ success: true, deletedId: emailId });
    }

    // 7. API: 清空全部邮件 (POST /api/emails/clear-all) — 同步清理 Pixeldrain 文件
    if (pathname === '/api/emails/clear-all' && request.method === 'POST') {
      const rows = await env.DB.prepare(
        'SELECT attachments_json FROM emails WHERE has_attachments = 1'
      ).all<{ attachments_json?: string }>();

      await env.DB.prepare('DELETE FROM emails').run();

      const allAttachments: StoredAttachment[] = [];
      for (const row of rows.results || []) {
        allAttachments.push(...parseAttachmentsJson(row.attachments_json));
      }
      if (allAttachments.length > 0) {
        ctx.waitUntil(deleteRemoteAttachments(allAttachments, env));
      }

      return jsonResponse({ success: true, message: 'All emails cleared' });
    }

    // 8. API: 发送邮件 (POST /api/send) — 支持 multipart/form-data 带附件及 JSON
    if (pathname === '/api/send' && request.method === 'POST') {
      try {
        const reqContentType = (request.headers.get('Content-Type') || '').toLowerCase();
        const defaultDomain = env.DEFAULT_FROM_DOMAIN || '';
        const defaultFrom = defaultDomain ? `admin@${defaultDomain}` : 'admin@mosalut.asia';

        let from = defaultFrom;
        let to = '';
        let subject = '(无主题)';
        let content = '';
        const outgoingFiles: OutgoingFile[] = [];

        if (reqContentType.includes('multipart/form-data')) {
          const formData = await request.formData();
          from = String(formData.get('from') || defaultFrom).trim();
          to = String(formData.get('to') || '').trim();
          subject = String(formData.get('subject') || '(无主题)').trim();
          content = String(formData.get('content') || '').trim();

          let totalBytes = 0;
          const rawFiles = formData.getAll('attachments');
          for (const entry of rawFiles) {
            if (entry && typeof entry !== 'string' && 'arrayBuffer' in entry) {
              const file = entry as File;
              if (file.size === 0) continue;
              totalBytes += file.size;
              if (totalBytes > MAX_OUTGOING_ATTACHMENTS_BYTES) {
                return jsonResponse({ error: '附件总大小不能超过 12 MB' }, 400);
              }
              const bytes = new Uint8Array(await file.arrayBuffer());
              outgoingFiles.push({
                filename: file.name || 'attachment',
                mimeType: file.type || 'application/octet-stream',
                bytes,
              });
            }
          }
        } else {
          const body = (await request.json()) as {
            from?: string;
            to?: string;
            subject?: string;
            content?: string;
          };
          from = (body.from || defaultFrom).trim();
          to = (body.to || '').trim();
          subject = (body.subject || '(无主题)').trim();
          content = (body.content || '').trim();
        }

        if (!to) {
          return jsonResponse({ error: '收件人地址不能为空' }, 400);
        }
        if (!content && outgoingFiles.length === 0) {
          return jsonResponse({ error: '邮件正文内容和附件不能同时为空' }, 400);
        }

        const safeBodyContent = content || '(见附件)';
        let sendSuccess = false;

        // 途径 A：如果配置了 RESEND_API_KEY，专走 Resend 发件
        if (env.RESEND_API_KEY && env.RESEND_API_KEY.trim() !== '') {
          try {
            const isHtml = /<[a-z][\s\S]*>/i.test(safeBodyContent);
            const fromDisplayName = from.includes('@') ? from.split('@')[0] : 'Admin';
            const payload: Record<string, unknown> = {
              from: `${fromDisplayName} <${from}>`,
              to: [to],
              subject,
              [isHtml ? 'html' : 'text']: safeBodyContent,
            };

            if (outgoingFiles.length > 0) {
              payload.attachments = outgoingFiles.map((f) => ({
                filename: f.filename,
                content: uint8ArrayToBase64(f.bytes),
                content_type: f.mimeType,
              }));
            }

            const resendRes = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${env.RESEND_API_KEY.trim()}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(payload),
            });

            if (resendRes.ok) {
              sendSuccess = true;
            } else {
              const resendData = (await resendRes.json().catch(() => null)) as { message?: string } | null;
              console.error('[Resend Error]', resendData);
              const errMsg =
                resendData?.message ||
                (typeof resendData === 'string' ? resendData : JSON.stringify(resendData));
              return jsonResponse({ error: `Resend 发信失败: ${errMsg}` }, 400);
            }
          } catch (err: unknown) {
            console.error('[Resend Exception]', err);
            const msg = err instanceof Error ? err.message : '未知错误';
            return jsonResponse({ error: `Resend 请求异常: ${msg}` }, 500);
          }
        } else if (env.SEND_EMAIL) {
          // 途径 B：仅在未配置 Resend 时，使用 Cloudflare 原生 Send Email 绑定
          try {
            const rawMime = buildMimeMessage(from, to, subject, safeBodyContent, outgoingFiles);
            const emailMsg = new EmailMessage(from, to, rawMime);
            await env.SEND_EMAIL.send(emailMsg);
            sendSuccess = true;
          } catch (err: unknown) {
            console.error('[Cloudflare Send Email Error]', err);
            const msg = err instanceof Error ? err.message : '未知错误';
            if (msg.includes('not a verified address')) {
              return jsonResponse(
                {
                  error:
                    'Cloudflare 原生发件限制：目标收件人未在 Cloudflare Email Routing 中验证。建议在 Worker 的 Variables 中添加 RESEND_API_KEY 解锁全网任意邮箱发信。',
                },
                400
              );
            }
            return jsonResponse({ error: `Cloudflare Send Email 报错: ${msg}` }, 400);
          }
        } else {
          return jsonResponse(
            { error: '未检测到可用发信通道。请在 Cloudflare 为该 Worker 添加 RESEND_API_KEY 或绑定 Send Email。' },
            400
          );
        }

        if (!sendSuccess) {
          return jsonResponse({ error: '发信失败，未知错误' }, 500);
        }

        // 发信成功后，同步将发出的附件备份到 ImgBB / Pixeldrain，并存入 D1 存根
        const storedSentAttachments: StoredAttachment[] =
          outgoingFiles.length > 0
            ? await Promise.all(
                outgoingFiles.map((f) =>
                  uploadAttachment(
                    f.bytes,
                    { filename: f.filename, mimeType: f.mimeType, disposition: 'attachment' },
                    env
                  )
                )
              )
            : [];

        const outId = crypto.randomUUID();
        const now = Date.now();
        const isHtml = /<[a-z][\s\S]*>/i.test(safeBodyContent);
        const outDomain = from.includes('@') ? from.split('@')[1] : defaultDomain || 'local';
        const totalSize =
          safeBodyContent.length + outgoingFiles.reduce((sum, f) => sum + f.bytes.byteLength, 0);

        await env.DB.prepare(`
          INSERT INTO emails (
            id, message_id, from_address, from_name, to_address,
            subject, text_content, html_content, raw_size,
            has_attachments, attachments_json, is_read, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
        `).bind(
          outId,
          `<out-${now}@${outDomain}>`,
          from,
          '发件存根',
          to,
          `[已发送] ${subject}`,
          isHtml ? '' : safeBodyContent,
          isHtml
            ? safeBodyContent
            : `<pre style="white-space:pre-wrap;font-family:sans-serif;">${escapeHtml(safeBodyContent)}</pre>`,
          totalSize,
          storedSentAttachments.length > 0 ? 1 : 0,
          JSON.stringify(storedSentAttachments),
          now
        ).run();

        return jsonResponse({ success: true, messageId: outId });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '发送邮件处理失败';
        return jsonResponse({ error: msg }, 500);
      }
    }

    // 404
    return jsonResponse({ error: 'Not Found' }, 404);
  },
};

function parseAttachmentsJson(raw?: string | null): StoredAttachment[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function encodeRfc2047Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return `=?UTF-8?B?${uint8ArrayToBase64(bytes)}?=`;
}

function wrapBase64(b64: string): string {
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 76) {
    lines.push(b64.slice(i, i + 76));
  }
  return lines.join('\r\n');
}

/**
 * 组装 RFC 2822 / MIME 邮件文本（支持带附件 multipart/mixed）
 */
function buildMimeMessage(
  from: string,
  to: string,
  subject: string,
  content: string,
  attachments: OutgoingFile[] = []
): string {
  const encodedSubject = encodeRfc2047Utf8(subject);
  const isHtml = /<[a-z][\s\S]*>/i.test(content);
  const contentType = isHtml ? 'text/html; charset=UTF-8' : 'text/plain; charset=UTF-8';
  const dateStr = new Date().toUTCString();
  const domain = from.includes('@') ? from.split('@')[1] : 'mosalut.asia';
  const messageId = `<${crypto.randomUUID()}@${domain}>`;

  if (attachments.length === 0) {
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

  const boundary = `----=_Part_${crypto.randomUUID().replace(/-/g, '')}`;
  const parts: string[] = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${encodedSubject}`,
    `Date: ${dateStr}`,
    `Message-ID: ${messageId}`,
    `MIME-Version: 1.0`,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    ``,
    `--${boundary}`,
    `Content-Type: ${contentType}`,
    `Content-Transfer-Encoding: 8bit`,
    ``,
    content,
  ];

  for (const file of attachments) {
    const encodedName = encodeRfc2047Utf8(file.filename);
    const b64 = wrapBase64(uint8ArrayToBase64(file.bytes));
    parts.push(
      `--${boundary}`,
      `Content-Type: ${file.mimeType || 'application/octet-stream'}; name="${encodedName}"`,
      `Content-Disposition: attachment; filename="${encodedName}"`,
      `Content-Transfer-Encoding: base64`,
      ``,
      b64
    );
  }

  parts.push(`--${boundary}--`, ``);
  return parts.join('\r\n');
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function corsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
}

function jsonResponse(data: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(),
    },
  });
}
