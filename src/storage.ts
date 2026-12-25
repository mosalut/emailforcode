export type AttachmentProvider = 'imgbb' | 'pixeldrain' | 'none';

export interface StoredAttachment {
  filename: string;
  mimeType: string;
  size: number;
  provider?: AttachmentProvider;
  /** Pixeldrain 文件 ID 或 ImgBB 图片 ID */
  id?: string;
  /** ImgBB 直链 URL */
  url?: string;
  /** 邮件内嵌图片 Content-ID (已去除尖括号) */
  contentId?: string;
  /** attachment | inline */
  disposition?: string;
  /** 上传时间戳 (ms) */
  uploadedAt?: number;
  /** 标记文件是否已过期/被清理 */
  expired?: boolean;
  /** 动态查询得到的剩余保留天数（不落库，仅详情接口返回） */
  remainingDays?: number | null;
}

export interface StorageEnv {
  IMGBB_API_KEY?: string;
  PIXELDRAIN_API_KEY?: string;
  PIXELDRAIN_RETENTION_DAYS?: string;
}

// ImgBB 官方单图上限 32 MB，这里留少量余量防止 multipart 开销触发上限
const IMGBB_MAX_BYTES = 31 * 1000 * 1000;

const IMGBB_SUPPORTED_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/bmp',
  'image/tiff',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'image/avif',
  'image/heic',
  'image/heif',
]);

/**
 * 将 postal-mime 或上传内容统一转为 Uint8Array
 */
export function toUint8Array(content: string | ArrayBuffer | ArrayBufferView | undefined): Uint8Array {
  if (!content) return new Uint8Array(0);
  if (typeof content === 'string') {
    return new TextEncoder().encode(content);
  }
  if (content instanceof ArrayBuffer) {
    return new Uint8Array(content);
  }
  return new Uint8Array(content.buffer, content.byteOffset, content.byteLength);
}

/**
 * 分块转 Base64，避免大文件触发 String.fromCharCode 栈溢出
 */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000; // 32 KiB
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...chunk));
  }
  return btoa(parts.join(''));
}

function getPixeldrainAuthHeader(apiKey?: string): Record<string, string> {
  if (!apiKey || apiKey.trim() === '') return {};
  return {
    Authorization: `Basic ${btoa(':' + apiKey.trim())}`,
  };
}

function normalizeMimeType(mimeType?: string): string {
  return (mimeType || 'application/octet-stream').split(';')[0].trim().toLowerCase();
}

function normalizeContentId(cid?: string): string | undefined {
  if (!cid) return undefined;
  const cleaned = cid.trim().replace(/^<|>$/g, '');
  return cleaned || undefined;
}

/**
 * 智能上传附件：
 * - 支持的图片格式且 <= 31MB 且配置了 IMGBB_API_KEY -> 优先传 ImgBB（永久保留、直链不防盗链）
 * - 超出限制 / 非图片 / ImgBB 失败 -> 自动降级传 Pixeldrain
 * - 均未配置或上传失败 -> 保留元数据 (provider: 'none')，不影响邮件本身入库
 */
export async function uploadAttachment(
  bytes: Uint8Array,
  meta: {
    filename: string;
    mimeType?: string;
    contentId?: string;
    disposition?: string;
  },
  env: StorageEnv
): Promise<StoredAttachment> {
  const filename = meta.filename || 'attachment';
  const mimeType = normalizeMimeType(meta.mimeType);
  const size = bytes.byteLength;
  const contentId = normalizeContentId(meta.contentId);
  const disposition = meta.disposition || 'attachment';

  const baseRecord: StoredAttachment = {
    filename,
    mimeType,
    size,
    contentId,
    disposition,
    uploadedAt: Date.now(),
  };

  if (size === 0) {
    return { ...baseRecord, provider: 'none' };
  }

  // 1. 图片优先走 ImgBB（未超大小限制且格式支持）
  const canUseImgbb =
    Boolean(env.IMGBB_API_KEY && env.IMGBB_API_KEY.trim() !== '') &&
    IMGBB_SUPPORTED_MIMES.has(mimeType) &&
    size <= IMGBB_MAX_BYTES;

  if (canUseImgbb) {
    try {
      const formData = new FormData();
      const blob = new Blob([bytes], { type: mimeType });
      formData.append('image', blob, filename);

      const res = await fetch(
        `https://api.imgbb.com/1/upload?key=${encodeURIComponent(env.IMGBB_API_KEY!.trim())}`,
        {
          method: 'POST',
          body: formData,
        }
      );

      if (res.ok) {
        const json = (await res.json()) as {
          success?: boolean;
          data?: { id?: string; url?: string; display_url?: string };
        };
        const imageUrl = json?.data?.url || json?.data?.display_url;
        if (json?.success && imageUrl) {
          return {
            ...baseRecord,
            provider: 'imgbb',
            id: json.data?.id || '',
            url: imageUrl,
            expired: false,
          };
        }
      } else {
        const errText = await res.text().catch(() => '');
        console.warn(`[ImgBB Upload Fallback] status=${res.status}, file=${filename}, err=${errText.slice(0, 200)}`);
      }
    } catch (err) {
      console.warn(`[ImgBB Upload Exception] file=${filename}`, err);
    }
  }

  // 2. 非图片 / 超出 ImgBB 限制 / ImgBB 失败 -> 走 Pixeldrain
  if (env.PIXELDRAIN_API_KEY && env.PIXELDRAIN_API_KEY.trim() !== '') {
    try {
      const uploadUrl = `https://pixeldrain.com/api/file/${encodeURIComponent(filename)}`;
      const res = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
          ...getPixeldrainAuthHeader(env.PIXELDRAIN_API_KEY),
          'Content-Type': mimeType,
        },
        body: bytes,
      });

      if (res.ok) {
        const json = (await res.json()) as { id?: string; success?: boolean };
        if (json?.id) {
          return {
            ...baseRecord,
            provider: 'pixeldrain',
            id: json.id,
            expired: false,
          };
        }
      } else {
        const errText = await res.text().catch(() => '');
        console.error(`[Pixeldrain Upload Error] status=${res.status}, file=${filename}, err=${errText.slice(0, 200)}`);
      }
    } catch (err) {
      console.error(`[Pixeldrain Upload Exception] file=${filename}`, err);
    }
  }

  return { ...baseRecord, provider: 'none' };
}

/**
 * 查询 Pixeldrain 文件状态和预计剩余保留天数
 * Pixeldrain 免费文件规则：连续 60 天无下载会被清理
 */
export async function inspectPixeldrainStatus(
  att: StoredAttachment,
  env: StorageEnv
): Promise<{ expired: boolean; remainingDays: number | null; statusChanged: boolean }> {
  if (att.provider !== 'pixeldrain' || !att.id) {
    return { expired: false, remainingDays: null, statusChanged: false };
  }

  if (att.expired) {
    return { expired: true, remainingDays: 0, statusChanged: false };
  }

  const retentionDays = Math.max(1, parseInt(env.PIXELDRAIN_RETENTION_DAYS || '60', 10) || 60);

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(`https://pixeldrain.com/api/file/${encodeURIComponent(att.id)}/info`, {
      method: 'GET',
      headers: getPixeldrainAuthHeader(env.PIXELDRAIN_API_KEY),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.status === 404 || res.status === 410) {
      return { expired: true, remainingDays: 0, statusChanged: true };
    }

    if (!res.ok) {
      return { expired: false, remainingDays: null, statusChanged: false };
    }

    const info = (await res.json()) as {
      success?: boolean;
      availability?: string;
      date_upload?: string;
      date_last_view?: string;
      delete_after_date?: string;
    };

    if (
      info.success === false ||
      info.availability === 'file_not_found' ||
      info.availability === 'deleted'
    ) {
      return { expired: true, remainingDays: 0, statusChanged: true };
    }

    let expiresAt: number | null = null;
    if (info.delete_after_date && !info.delete_after_date.startsWith('0001-01-01')) {
      const parsed = Date.parse(info.delete_after_date);
      if (!Number.isNaN(parsed)) {
        expiresAt = parsed;
      }
    }

    if (expiresAt === null) {
      const refStr = info.date_last_view || info.date_upload;
      const refTime = refStr ? Date.parse(refStr) : (att.uploadedAt || 0);
      if (refTime && !Number.isNaN(refTime)) {
        expiresAt = refTime + retentionDays * 24 * 60 * 60 * 1000;
      }
    }

    const remainingDays =
      expiresAt !== null
        ? Math.max(0, Math.ceil((expiresAt - Date.now()) / (24 * 60 * 60 * 1000)))
        : null;

    return { expired: false, remainingDays, statusChanged: false };
  } catch (err) {
    console.warn(`[Pixeldrain Info Timeout/Error] id=${att.id}`, err);
    return { expired: false, remainingDays: null, statusChanged: false };
  }
}

/**
 * 通过 Worker 代理拉取附件流（不暴露第三方域名或跳转到第三方页面）
 */
export async function fetchStoredAttachment(
  att: StoredAttachment,
  env: StorageEnv
): Promise<{ status: 'ok'; response: Response } | { status: 'expired' } | { status: 'error'; message: string }> {
  if (att.expired) {
    return { status: 'expired' };
  }

  if (att.provider === 'imgbb' && att.url) {
    const res = await fetch(att.url);
    if (res.status === 404 || res.status === 410) {
      return { status: 'expired' };
    }
    if (!res.ok) {
      return { status: 'error', message: `获取图片失败 (${res.status})` };
    }
    return { status: 'ok', response: res };
  }

  if (att.provider === 'pixeldrain' && att.id) {
    const res = await fetch(`https://pixeldrain.com/api/file/${encodeURIComponent(att.id)}`, {
      method: 'GET',
      headers: getPixeldrainAuthHeader(env.PIXELDRAIN_API_KEY),
    });
    if (res.status === 404 || res.status === 410) {
      return { status: 'expired' };
    }
    if (!res.ok) {
      return { status: 'error', message: `拉取附件失败 (${res.status})` };
    }
    return { status: 'ok', response: res };
  }

  return { status: 'error', message: '该附件未保存文件内容' };
}

/**
 * 清理 Pixeldrain 远端文件（删除邮件或清空收件箱时后台调用）
 */
export async function deleteRemoteAttachments(
  attachments: StoredAttachment[],
  env: StorageEnv
): Promise<void> {
  if (!env.PIXELDRAIN_API_KEY || env.PIXELDRAIN_API_KEY.trim() === '') return;

  const targets = attachments.filter(
    (att) => att.provider === 'pixeldrain' && att.id && !att.expired
  );
  if (targets.length === 0) return;

  await Promise.allSettled(
    targets.map((att) =>
      fetch(`https://pixeldrain.com/api/file/${encodeURIComponent(att.id!)}`, {
        method: 'DELETE',
        headers: getPixeldrainAuthHeader(env.PIXELDRAIN_API_KEY),
      })
    )
  );
}
