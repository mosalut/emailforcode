-- 邮件主表
CREATE TABLE IF NOT EXISTS emails (
    id TEXT PRIMARY KEY,
    message_id TEXT,
    from_address TEXT NOT NULL,
    from_name TEXT,
    to_address TEXT NOT NULL,
    subject TEXT,
    text_content TEXT,
    html_content TEXT,
    raw_size INTEGER DEFAULT 0,
    has_attachments INTEGER DEFAULT 0,
    attachments_json TEXT DEFAULT '[]',
    is_read INTEGER DEFAULT 0,
    created_at INTEGER NOT NULL
);

-- 索引提升查询与排序性能
CREATE INDEX IF NOT EXISTS idx_emails_created_at ON emails (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_emails_to_address ON emails (to_address);
CREATE INDEX IF NOT EXISTS idx_emails_from_address ON emails (from_address);
