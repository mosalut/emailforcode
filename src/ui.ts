export function getHtml(title: string = "Cloudflare Email Inbox", requiresAuth: boolean = false, defaultDomain: string = ""): string {
  const safeDomain = defaultDomain.replace(/[&<>"']/g, '');
  return `<!DOCTYPE html>
<html lang="zh-CN" class="h-full bg-slate-50">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css">
  <script>
    tailwind.config = {
      darkMode: 'class',
      theme: {
        extend: {
          colors: {
            brand: {
              50: '#f0f7ff',
              100: '#e0effe',
              500: '#0284c7',
              600: '#0369a1',
              700: '#075985',
            }
          }
        }
      }
    }
  </script>
  <style>
    /* 滚动条美化 */
    ::-webkit-scrollbar { width: 6px; height: 6px; }
    ::-webkit-scrollbar-track { background: transparent; }
    ::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 9999px; }
    ::-webkit-scrollbar-thumb:hover { background: #94a3b8; }
  </style>
</head>
<body class="h-full flex flex-col text-slate-800 antialiased overflow-hidden">

  <!-- 顶部导航栏 -->
  <header class="bg-white border-b border-slate-200 px-4 py-2.5 flex items-center justify-between shrink-0 shadow-sm z-10">
    <div class="flex items-center space-x-3">
      <div class="w-9 h-9 rounded-xl bg-gradient-to-tr from-sky-500 to-indigo-600 flex items-center justify-center text-white shadow-sm">
        <i class="fa-solid fa-envelope-open-text text-base"></i>
      </div>
      <div>
        <h1 class="text-base font-semibold leading-tight text-slate-900">${title}</h1>
        <p class="text-xs text-slate-500">Cloudflare Email 接收、渲染与发送服务</p>
      </div>
    </div>
    
    <!-- 右侧操作栏 -->
    <div class="flex items-center space-x-2">
      <!-- 写邮件按钮 -->
      <button onclick="openComposeModal()" class="inline-flex items-center space-x-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 active:bg-sky-800 rounded-lg transition-colors shadow-sm">
        <i class="fa-solid fa-paper-plane"></i>
        <span>写邮件</span>
      </button>

      <!-- 清空所有邮件 -->
      <button onclick="clearAllEmails()" class="inline-flex items-center space-x-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors border border-slate-200" title="清空收件箱中的全部邮件">
        <i class="fa-regular fa-trash-can"></i>
        <span class="hidden sm:inline">清空全部</span>
      </button>

      <!-- 刷新按钮 -->
      <button id="refreshBtn" onclick="loadEmails()" class="inline-flex items-center space-x-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors">
        <i class="fa-solid fa-rotate-right" id="refreshIcon"></i>
        <span>刷新</span>
      </button>

      <div id="authArea" class="hidden">
        <button onclick="logout()" class="inline-flex items-center space-x-1 px-2.5 py-1.5 text-xs text-red-600 hover:bg-red-50 rounded-lg transition-colors" title="退出登录">
          <i class="fa-solid fa-arrow-right-from-bracket"></i>
        </button>
      </div>
    </div>
  </header>

  <!-- 主体工作区 -->
  <main class="flex-1 flex min-h-0">
    
    <!-- 左侧列表 -->
    <aside class="w-full md:w-96 lg:w-[420px] bg-white border-r border-slate-200 flex flex-col shrink-0" id="sidebar">
      <!-- 搜索与筛选 -->
      <div class="p-3 border-b border-slate-100 space-y-2 bg-slate-50/50">
        <div class="relative">
          <i class="fa-solid fa-magnifying-glass absolute left-3 top-2.5 text-slate-400 text-xs"></i>
          <input type="text" id="searchInput" placeholder="搜索发件人、收件人或主题..." 
            class="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent transition"
            onkeydown="if(event.key === 'Enter') loadEmails(1)">
        </div>
        <div class="flex items-center justify-between text-xs text-slate-500 px-1">
          <span id="emailCountText">正在载入...</span>
          <span class="text-[11px] text-slate-400">自动同步 (30s)</span>
        </div>
      </div>

      <!-- 邮件列表容器 -->
      <div class="flex-1 overflow-y-auto divide-y divide-slate-100" id="emailList">
        <div class="p-8 text-center text-slate-400 text-xs">
          <i class="fa-solid fa-circle-notch fa-spin text-lg mb-2"></i>
          <p>加载邮件列表中...</p>
        </div>
      </div>

      <!-- 分页控制 -->
      <div class="p-2.5 border-t border-slate-200 bg-white flex items-center justify-between text-xs text-slate-600 shrink-0">
        <button id="prevPageBtn" onclick="changePage(-1)" disabled class="px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 disabled:opacity-40 disabled:cursor-not-allowed">
          <i class="fa-solid fa-chevron-left"></i> 上一页
        </button>
        <span id="pageIndicator" class="font-medium">1 / 1</span>
        <button id="nextPageBtn" onclick="changePage(1)" disabled class="px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 disabled:opacity-40 disabled:cursor-not-allowed">
          下一页 <i class="fa-solid fa-chevron-right"></i>
        </button>
      </div>
    </aside>

    <!-- 右侧邮件详情内容展示 -->
    <section class="flex-1 bg-white hidden md:flex flex-col min-w-0" id="detailPanel">
      <!-- 空白占位提示 -->
      <div id="emptyDetail" class="m-auto text-center py-20 px-4 text-slate-400">
        <div class="w-16 h-16 rounded-full bg-slate-100 flex items-center justify-center mx-auto mb-3 text-slate-400">
          <i class="fa-regular fa-envelope-open text-2xl"></i>
        </div>
        <h3 class="text-sm font-medium text-slate-700 mb-1">未选中邮件</h3>
        <p class="text-xs text-slate-400">请在左侧列表中点击一封邮件查看其详细渲染内容</p>
      </div>

      <!-- 邮件详情视图 -->
      <div id="emailContent" class="hidden flex-1 flex flex-col min-h-0">
        <!-- 邮件头信息 -->
        <div class="p-4 border-b border-slate-200 bg-white shrink-0">
          <div class="flex items-start justify-between gap-4 mb-2">
            <h2 id="viewSubject" class="text-lg font-bold text-slate-900 leading-snug break-words flex-1"></h2>
            <div class="flex items-center space-x-2 shrink-0">
              <button onclick="backToListOnMobile()" class="md:hidden px-2.5 py-1 text-xs bg-slate-100 rounded text-slate-600">
                <i class="fa-solid fa-arrow-left"></i> 返回
              </button>
              <button onclick="deleteCurrentEmail()" class="inline-flex items-center space-x-1 px-3 py-1.5 text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 active:bg-red-200 rounded-lg transition" title="删除此邮件">
                <i class="fa-regular fa-trash-can"></i>
                <span>删除此邮件</span>
              </button>
            </div>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-slate-600 mt-3 pt-3 border-t border-slate-100">
            <div class="space-y-1">
              <div><span class="font-medium text-slate-400">发件人：</span><span id="viewFrom" class="text-slate-800 font-medium"></span></div>
              <div><span class="font-medium text-slate-400">收件人：</span><span id="viewTo" class="text-slate-700"></span></div>
            </div>
            <div class="space-y-1 md:text-right">
              <div><span class="font-medium text-slate-400">接收时间：</span><span id="viewDate" class="text-slate-600"></span></div>
              <div><span class="font-medium text-slate-400">大小：</span><span id="viewSize" class="text-slate-500 font-mono text-[11px]"></span></div>
            </div>
          </div>

          <!-- 附件小标签栏 -->
          <div id="attachmentsBar" class="hidden mt-3 pt-2.5 border-t border-slate-100">
            <div class="flex items-center gap-2 flex-wrap" id="attachmentList"></div>
          </div>
        </div>

        <!-- 视图切换 Tab -->
        <div class="px-4 border-b border-slate-200 bg-slate-50 flex items-center space-x-1 shrink-0">
          <button id="tabHtmlBtn" onclick="switchTab('html')" class="px-3.5 py-2 text-xs font-medium text-sky-600 border-b-2 border-sky-600 transition">
            <i class="fa-brands fa-html5 mr-1"></i> HTML 视图
          </button>
          <button id="tabTextBtn" onclick="switchTab('text')" class="px-3.5 py-2 text-xs font-medium text-slate-500 hover:text-slate-800 border-b-2 border-transparent transition">
            <i class="fa-solid fa-align-left mr-1"></i> 纯文本
          </button>
        </div>

        <!-- 渲染容器 -->
        <div class="flex-1 min-h-0 relative bg-white">
          <!-- HTML 渲染 iframe 沙箱：禁止脚本运行，允许外链在新标签页安全打开 -->
          <iframe id="htmlFrame" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" class="w-full h-full border-0 bg-white"></iframe>
          
          <!-- 纯文本视图 -->
          <div id="textFrame" class="hidden w-full h-full p-6 overflow-y-auto font-sans text-sm text-slate-800 whitespace-pre-wrap leading-relaxed select-text"></div>
        </div>
      </div>
    </section>
  </main>

  <!-- 写邮件模态弹窗 (Compose Modal) -->
  <div id="composeModal" class="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 hidden">
    <div class="bg-white rounded-2xl shadow-2xl max-w-lg w-full flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200 max-h-[90vh]">
      <!-- 弹窗顶栏 -->
      <div class="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
        <div class="flex items-center space-x-2 text-slate-800 font-semibold text-sm">
          <i class="fa-solid fa-pen-to-square text-sky-600"></i>
          <span>新邮件</span>
        </div>
        <button onclick="closeComposeModal()" class="text-slate-400 hover:text-slate-600 text-sm p-1 rounded-lg hover:bg-slate-200 transition">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>

      <!-- 表单内容 -->
      <form onsubmit="handleSendEmail(event)" class="flex-1 overflow-y-auto p-5 space-y-3.5">
        <div>
          <label class="block text-xs font-medium text-slate-500 mb-1">发件人 (From)</label>
          <input type="text" id="sendFrom" placeholder="${defaultDomain ? `如 admin@${defaultDomain}` : '发件人邮箱，如 admin@yourdomain.com'}" 
            class="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 focus:bg-white transition" required>
          <p class="text-[11px] text-slate-400 mt-1">💡 提示：若未在 Resend 绑定自定义域名，发件人请填 <span class="text-sky-600 underline cursor-pointer" onclick="document.getElementById('sendFrom').value='onboarding@resend.dev'">onboarding@resend.dev</span>；绑定后可直接用自定义域名发件。</p>
        </div>

        <div>
          <label class="block text-xs font-medium text-slate-500 mb-1">收件人 (To)</label>
          <input type="email" id="sendTo" placeholder="目标邮箱地址，如 recipient@gmail.com" 
            class="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 transition" required>
        </div>

        <div>
          <label class="block text-xs font-medium text-slate-500 mb-1">主题 (Subject)</label>
          <input type="text" id="sendSubject" placeholder="邮件主题" 
            class="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 transition" required>
        </div>

        <div>
          <div class="flex items-center justify-between mb-1">
            <label class="block text-xs font-medium text-slate-500">正文内容 (支持纯文本或 HTML)</label>
            <span class="text-[11px] text-slate-400">支持 HTML 标签</span>
          </div>
          <textarea id="sendContent" rows="6" placeholder="在此输入要发送的邮件内容..." 
            class="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 transition resize-none"></textarea>
        </div>

        <!-- 附件上传区 -->
        <div>
          <div class="flex items-center justify-between mb-1.5">
            <label class="block text-xs font-medium text-slate-500">附件 (可选，总大小 ≤ 12 MB)</label>
            <span id="composeAttachmentSummary" class="text-[11px] text-slate-400">未选择附件</span>
          </div>
          <input type="file" id="sendAttachmentsInput" multiple class="hidden" onchange="handleComposeFiles(event)">
          <button type="button" onclick="document.getElementById('sendAttachmentsInput').click()"
            class="inline-flex items-center space-x-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg border border-slate-200 transition">
            <i class="fa-solid fa-paperclip text-slate-500"></i>
            <span>添加附件</span>
          </button>
          <div id="composeAttachmentList" class="mt-2 flex flex-wrap gap-1.5"></div>
        </div>

        <div id="sendFeedback" class="text-xs p-2.5 rounded-lg hidden"></div>

        <div class="pt-2 flex items-center justify-end space-x-2">
          <button type="button" onclick="closeComposeModal()" class="px-4 py-2 text-xs text-slate-600 hover:bg-slate-100 rounded-lg transition">取消</button>
          <button type="submit" id="sendBtnSubmit" class="inline-flex items-center space-x-1.5 px-5 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 active:bg-sky-800 rounded-lg shadow-sm transition">
            <i class="fa-solid fa-paper-plane" id="sendIcon"></i>
            <span id="sendBtnText">发送邮件</span>
          </button>
        </div>
      </form>
    </div>
  </div>

  <!-- 密码认证对话框 -->
  <div id="authModal" class="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 hidden">
    <div class="bg-white rounded-2xl shadow-xl max-w-sm w-full p-6 text-center space-y-4">
      <div class="w-12 h-12 bg-sky-100 text-sky-600 rounded-xl flex items-center justify-center mx-auto text-xl">
        <i class="fa-solid fa-lock"></i>
      </div>
      <div>
        <h3 class="text-base font-bold text-slate-900">访问认证</h3>
        <p class="text-xs text-slate-500 mt-1">此邮箱 Web 服务已设置访问密码，请输入密码查看</p>
      </div>
      <form onsubmit="handleAuthSubmit(event)" class="space-y-3">
        <input type="password" id="authPasswordInput" placeholder="输入访问密码" 
          class="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500 transition">
        <p id="authErrorMsg" class="text-xs text-red-500 hidden">密码错误，请重试</p>
        <button type="submit" class="w-full py-2 bg-sky-600 hover:bg-sky-700 text-white text-sm font-medium rounded-xl transition shadow">
          解锁并进入
        </button>
      </form>
    </div>
  </div>

  <script>
    const REQUIRES_AUTH = ${requiresAuth ? 'true' : 'false'};
    let currentPage = 1;
    let totalPages = 1;
    let currentEmailId = null;
    let currentEmailData = null;

    function getAuthToken() {
      return localStorage.getItem('cf_email_auth_token') || '';
    }

    function setAuthToken(token) {
      localStorage.setItem('cf_email_auth_token', token);
    }

    function logout() {
      localStorage.removeItem('cf_email_auth_token');
      location.reload();
    }

    async function fetchWithAuth(url, options = {}) {
      const headers = new Headers(options.headers || {});
      const token = getAuthToken();
      if (token) {
        headers.set('Authorization', 'Bearer ' + token);
      }
      options.headers = headers;
      const res = await fetch(url, options);
      if (res.status === 401 && REQUIRES_AUTH) {
        showAuthModal();
        throw new Error('Unauthorized');
      }
      return res;
    }

    function showAuthModal() {
      document.getElementById('authModal').classList.remove('hidden');
      setTimeout(() => document.getElementById('authPasswordInput').focus(), 100);
    }

    async function handleAuthSubmit(e) {
      e.preventDefault();
      const pwd = document.getElementById('authPasswordInput').value.trim();
      if (!pwd) return;
      setAuthToken(pwd);
      try {
        const res = await fetch('/api/auth-check', {
          headers: { 'Authorization': 'Bearer ' + pwd }
        });
        if (res.ok) {
          document.getElementById('authModal').classList.add('hidden');
          document.getElementById('authArea').classList.remove('hidden');
          loadEmails(1);
        } else {
          document.getElementById('authErrorMsg').classList.remove('hidden');
        }
      } catch (err) {
        document.getElementById('authErrorMsg').classList.remove('hidden');
      }
    }

    // 格式化时间
    function formatTime(timestamp) {
      if (!timestamp) return '';
      const date = new Date(timestamp);
      const now = new Date();
      const diffSec = Math.floor((now - date) / 1000);
      
      if (diffSec < 60) return '刚刚';
      if (diffSec < 3600) return Math.floor(diffSec / 60) + ' 分钟前';
      if (diffSec < 86400) return Math.floor(diffSec / 3600) + ' 小时前';
      if (diffSec < 86400 * 7) return Math.floor(diffSec / 86400) + ' 天前';
      
      return date.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    }

    function formatBytes(bytes) {
      if (!bytes || bytes === 0) return '0 B';
      const k = 1024;
      const sizes = ['B', 'KB', 'MB', 'GB'];
      const i = Math.floor(Math.log(bytes) / Math.log(k));
      return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
    }

    // 加载邮件列表
    async function loadEmails(page = currentPage) {
      currentPage = page;
      const icon = document.getElementById('refreshIcon');
      icon.classList.add('fa-spin');

      const search = document.getElementById('searchInput').value.trim();
      const url = \`/api/emails?page=\${page}&limit=20\${search ? '&q=' + encodeURIComponent(search) : ''}\`;

      try {
        const res = await fetchWithAuth(url);
        if (!res.ok) throw new Error('Failed to fetch');
        const data = await res.json();
        
        totalPages = data.totalPages || 1;
        document.getElementById('pageIndicator').innerText = \`\${currentPage} / \${totalPages}\`;
        document.getElementById('prevPageBtn').disabled = currentPage <= 1;
        document.getElementById('nextPageBtn').disabled = currentPage >= totalPages;
        document.getElementById('emailCountText').innerText = \`共 \${data.total} 封邮件\`;

        renderEmailList(data.emails);
      } catch (err) {
        if (err.message !== 'Unauthorized') {
          document.getElementById('emailList').innerHTML = \`
            <div class="p-8 text-center text-red-500 text-xs">
              <i class="fa-solid fa-triangle-exclamation text-lg mb-2"></i>
              <p>加载邮件失败，请检查网络或配置</p>
            </div>\`;
        }
      } finally {
        setTimeout(() => icon.classList.remove('fa-spin'), 300);
      }
    }

    function renderEmailList(emails) {
      const container = document.getElementById('emailList');
      if (!emails || emails.length === 0) {
        container.innerHTML = \`
          <div class="p-12 text-center text-slate-400 text-xs">
            <i class="fa-regular fa-folder-open text-2xl mb-2 text-slate-300"></i>
            <p>暂无收到的邮件</p>
            <p class="text-[11px] text-slate-400 mt-1">${safeDomain ? `发往 *@${safeDomain} 的邮件将实时出现在这里` : '发往你域名的邮件将实时出现在这里'}</p>
          </div>\`;
        return;
      }

      container.innerHTML = emails.map(email => {
        const isSelected = email.id === currentEmailId;
        const sender = email.from_name ? \`\${escapeHtml(email.from_name)} <span class="text-slate-400 font-normal text-[11px]"><\${escapeHtml(email.from_address)}></span>\` : escapeHtml(email.from_address);
        const subject = email.subject ? escapeHtml(email.subject) : '<无主题>';
        const timeStr = formatTime(email.created_at);

        return \`
          <div onclick="selectEmail('\${email.id}')" 
            class="group p-3.5 cursor-pointer transition select-none relative \${isSelected ? 'bg-sky-50 border-l-4 border-sky-600' : 'hover:bg-slate-50 border-l-4 border-transparent'}">
            <div class="flex items-center justify-between text-xs mb-1">
              <span class="font-semibold text-slate-900 truncate max-w-[210px]">\${sender}</span>
              <span class="text-[11px] text-slate-400 shrink-0">\${timeStr}</span>
            </div>
            <div class="text-xs font-medium text-slate-800 truncate mb-1">\${subject}</div>
            <div class="flex items-center justify-between text-[11px] text-slate-400">
              <span class="truncate max-w-[190px]">至: \${escapeHtml(email.to_address)}</span>
              <div class="flex items-center space-x-1 shrink-0">
                \${email.has_attachments ? '<span class="text-amber-500" title="含附件"><i class="fa-solid fa-paperclip"></i></span>' : ''}
                \${!email.is_read ? '<span class="w-2 h-2 rounded-full bg-sky-500 inline-block" title="未读"></span>' : ''}
                
                <!-- 悬停快捷删除图标 -->
                <button onclick="event.stopPropagation(); deleteEmailById('\${email.id}')" class="opacity-0 group-hover:opacity-100 hover:text-red-600 p-1 rounded transition text-slate-400" title="删除此邮件">
                  <i class="fa-regular fa-trash-can text-xs"></i>
                </button>
              </div>
            </div>
          </div>
        \`;
      }).join('');
    }

    async function selectEmail(id) {
      currentEmailId = id;
      document.getElementById('sidebar').classList.add('hidden', 'md:flex');
      document.getElementById('detailPanel').classList.remove('hidden');

      loadEmails();

      try {
        const res = await fetchWithAuth('/api/emails/' + id);
        if (!res.ok) throw new Error('Failed to load email');
        const email = await res.json();
        currentEmailData = email;
        displayEmailDetail(email);
      } catch (err) {
        alert('读取邮件失败：' + err.message);
      }
    }

    function displayEmailDetail(email) {
      document.getElementById('emptyDetail').classList.add('hidden');
      document.getElementById('emailContent').classList.remove('hidden');

      document.getElementById('viewSubject').innerText = email.subject || '<无主题>';
      document.getElementById('viewFrom').innerText = email.from_name ? \`\${email.from_name} <\${email.from_address}>\` : email.from_address;
      document.getElementById('viewTo').innerText = email.to_address;
      document.getElementById('viewDate').innerText = new Date(email.created_at).toLocaleString('zh-CN');
      document.getElementById('viewSize').innerText = formatBytes(email.raw_size);

      // 处理附件展示（支持直接下载、剩余天数提示、过期状态标识）
      renderAttachmentBar(email);

      if (email.html_content) {
        switchTab('html');
      } else {
        switchTab('text');
      }
    }

    function getNormalizedAttachments(email) {
      if (Array.isArray(email.attachments)) {
        return email.attachments;
      }
      if (email.attachments_json) {
        try {
          const parsed = JSON.parse(email.attachments_json);
          if (Array.isArray(parsed)) {
            return parsed.map((f, idx) => ({
              index: idx,
              filename: f.filename || '未命名附件',
              mimeType: f.mimeType || 'application/octet-stream',
              size: f.size || 0,
              provider: f.provider || 'none',
              contentId: f.contentId || null,
              disposition: f.disposition || 'attachment',
              downloadable: Boolean((f.provider === 'pixeldrain' && f.id) || (f.provider === 'imgbb' && f.url)),
              expired: Boolean(f.expired),
              remainingDays: typeof f.remainingDays === 'number' ? f.remainingDays : null,
              inlineUrl: null
            }));
          }
        } catch (e) {
          return [];
        }
      }
      return [];
    }

    function renderAttachmentBar(email) {
      const attachBar = document.getElementById('attachmentsBar');
      const attachList = document.getElementById('attachmentList');
      attachList.innerHTML = '';

      const allFiles = getNormalizedAttachments(email);
      const htmlStr = email.html_content || '';
      // 隐藏已在正文通过 cid: 正常嵌入渲染的内嵌图片，其余附件全部展示
      const visibleFiles = allFiles.filter(f => {
        if (f.disposition === 'inline' && f.contentId && !f.expired && htmlStr.includes('cid:' + f.contentId)) {
          return false;
        }
        return true;
      });

      if (visibleFiles.length === 0) {
        attachBar.classList.add('hidden');
        return;
      }

      attachBar.classList.remove('hidden');
      visibleFiles.forEach(f => {
        const isImage = (f.mimeType || '').startsWith('image/');
        const fileIcon = isImage ? 'fa-regular fa-image' : 'fa-solid fa-file-arrow-down';

        if (f.expired) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-400 text-xs border border-slate-200 cursor-not-allowed';
          btn.onclick = () => alert('附件「' + (f.filename || '未命名附件') + '」已过期并被清理，无法下载。');
          btn.innerHTML = '<i class="fa-regular fa-clock text-red-400"></i>' +
            '<span class="line-through">' + escapeHtml(f.filename || '未命名附件') + '</span>' +
            '<span class="text-[10px]">(' + formatBytes(f.size) + ')</span>' +
            '<span class="px-1.5 py-0.5 rounded bg-red-50 text-red-500 text-[10px] font-medium border border-red-100">已过期</span>';
          attachList.appendChild(btn);
          return;
        }

        if (f.downloadable) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-sky-50 text-slate-700 hover:text-sky-700 text-xs border border-slate-200 hover:border-sky-300 transition cursor-pointer';
          btn.title = '点击直接下载';
          btn.onclick = () => downloadAttachment(email.id, f.index, f.filename || 'attachment', btn, f);

          let retentionBadge = '';
          if (f.provider === 'pixeldrain' && typeof f.remainingDays === 'number') {
            const badgeColor = f.remainingDays <= 7
              ? 'bg-amber-50 text-amber-700 border-amber-200'
              : 'bg-slate-100 text-slate-500 border-slate-200';
            retentionBadge = '<span class="px-1.5 py-0.5 rounded text-[10px] border ' + badgeColor + '">剩 ' + f.remainingDays + ' 天</span>';
          } else if (f.provider === 'imgbb') {
            retentionBadge = '<span class="px-1.5 py-0.5 rounded text-[10px] bg-emerald-50 text-emerald-600 border border-emerald-200">永久</span>';
          }

          btn.innerHTML = '<i class="' + fileIcon + ' text-sky-500 att-icon"></i>' +
            '<span class="font-medium">' + escapeHtml(f.filename || '未命名附件') + '</span>' +
            '<span class="text-slate-400 text-[10px]">(' + formatBytes(f.size) + ')</span>' +
            retentionBadge;
          attachList.appendChild(btn);
          return;
        }

        // 历史旧邮件或未配置外部存储时的只读展示
        const span = document.createElement('span');
        span.className = 'inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-500 text-xs border border-slate-200';
        span.innerHTML = '<i class="fa-solid fa-file text-slate-400"></i>' +
          '<span>' + escapeHtml(f.filename || '未命名附件') + '</span>' +
          '<span class="text-slate-400 text-[10px]">(' + formatBytes(f.size) + ')</span>' +
          '<span class="text-slate-400 text-[10px]">· 未保存</span>';
        attachList.appendChild(span);
      });
    }

    async function downloadAttachment(emailId, index, filename, btnEl, attObj) {
      if (btnEl.dataset.downloading === '1') return;
      btnEl.dataset.downloading = '1';
      const iconEl = btnEl.querySelector('.att-icon');
      const prevIconClass = iconEl ? iconEl.className : '';
      if (iconEl) iconEl.className = 'fa-solid fa-circle-notch fa-spin text-sky-500 att-icon';

      try {
        const res = await fetchWithAuth('/api/attachments/' + encodeURIComponent(emailId) + '/' + index);
        if (res.status === 410) {
          attObj.expired = true;
          attObj.remainingDays = 0;
          if (currentEmailData) renderAttachmentBar(currentEmailData);
          alert('附件「' + filename + '」已过期并被清理，无法下载。');
          return;
        }
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          alert('下载失败：' + (errData.error || ('HTTP ' + res.status)));
          return;
        }

        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);
      } catch (err) {
        if (err.message !== 'Unauthorized') {
          alert('下载附件出错：' + err.message);
        }
      } finally {
        btnEl.dataset.downloading = '0';
        if (iconEl && prevIconClass) iconEl.className = prevIconClass;
      }
    }

    function prepareEmailHtml(rawHtml, email) {
      try {
        const parser = new DOMParser();
        const doc = parser.parseFromString(rawHtml, 'text/html');

        // 确保存在 <base target="_blank">，所有链接默认在新标签页打开，避免在 iframe 内跳转触发拦截
        const existingBases = doc.querySelectorAll('base');
        if (existingBases.length > 0) {
          existingBases.forEach(b => b.setAttribute('target', '_blank'));
        } else {
          const base = doc.createElement('base');
          base.setAttribute('target', '_blank');
          doc.head.prepend(base);
        }

        // 不向外部链接透传当前页面 Referer
        if (!doc.querySelector('meta[name="referrer"]')) {
          const meta = doc.createElement('meta');
          meta.setAttribute('name', 'referrer');
          meta.setAttribute('content', 'no-referrer');
          doc.head.prepend(meta);
        }

        // 解析并替换邮件正文中的 cid: 内嵌图片（ImgBB 直链或本服务代理，不跳转第三方页）
        const attachments = email ? getNormalizedAttachments(email) : [];
        if (attachments.length > 0) {
          const cidMap = new Map();
          attachments.forEach(att => {
            if (att.contentId) {
              cidMap.set(att.contentId.toLowerCase(), att);
            }
          });

          const token = getAuthToken();
          doc.querySelectorAll('img[src]').forEach(img => {
            const src = (img.getAttribute('src') || '').trim();
            if (!src.toLowerCase().startsWith('cid:')) return;
            const cid = src.slice(4).replace(/^<|>$/g, '').toLowerCase();
            const matched = cidMap.get(cid);
            if (!matched) return;

            if (matched.expired) {
              const badge = doc.createElement('span');
              badge.setAttribute('style', 'display:inline-block;padding:4px 8px;border-radius:6px;background:#fef2f2;color:#dc2626;border:1px solid #fecaca;font-size:12px;font-family:sans-serif;');
              badge.textContent = '[内嵌图片已过期: ' + (matched.filename || 'image') + ']';
              img.replaceWith(badge);
            } else if (matched.inlineUrl) {
              let finalUrl = matched.inlineUrl;
              if (finalUrl.startsWith('/api/') && REQUIRES_AUTH && token) {
                finalUrl += (finalUrl.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(token);
              }
              img.setAttribute('src', finalUrl);
            }
          });
        }

        // 强制所有外链在新标签页打开，完全脱离 iframe 沙箱与原页面上下文
        doc.querySelectorAll('a[href], area[href]').forEach(el => {
          const href = (el.getAttribute('href') || '').trim();
          if (!href || href.startsWith('#')) return;
          el.setAttribute('target', '_blank');
          el.setAttribute('rel', 'noopener noreferrer');
        });

        return '<!DOCTYPE html>\\n' + doc.documentElement.outerHTML;
      } catch (e) {
        return '<base target="_blank">' + rawHtml;
      }
    }

    function switchTab(type) {
      const htmlBtn = document.getElementById('tabHtmlBtn');
      const textBtn = document.getElementById('tabTextBtn');
      const htmlFrame = document.getElementById('htmlFrame');
      const textFrame = document.getElementById('textFrame');

      if (type === 'html') {
        htmlBtn.className = 'px-3.5 py-2 text-xs font-medium text-sky-600 border-b-2 border-sky-600 transition';
        textBtn.className = 'px-3.5 py-2 text-xs font-medium text-slate-500 hover:text-slate-800 border-b-2 border-transparent transition';
        htmlFrame.classList.remove('hidden');
        textFrame.classList.add('hidden');

        if (currentEmailData && currentEmailData.html_content) {
          htmlFrame.srcdoc = prepareEmailHtml(currentEmailData.html_content, currentEmailData);
        } else {
          htmlFrame.srcdoc = '<p style="font-family:sans-serif;color:#64748b;padding:24px;text-align:center;">此邮件无 HTML 格式内容，请切换至纯文本视图。</p>';
        }
      } else {
        textBtn.className = 'px-3.5 py-2 text-xs font-medium text-sky-600 border-b-2 border-sky-600 transition';
        htmlBtn.className = 'px-3.5 py-2 text-xs font-medium text-slate-500 hover:text-slate-800 border-b-2 border-transparent transition';
        textFrame.classList.remove('hidden');
        htmlFrame.classList.add('hidden');

        textFrame.innerText = currentEmailData ? (currentEmailData.text_content || '无纯文本内容') : '';
      }
    }

    // 删除当前选中的邮件
    async function deleteCurrentEmail() {
      if (!currentEmailId) return;
      await deleteEmailById(currentEmailId);
    }

    // 删除指定 ID 的邮件
    async function deleteEmailById(id) {
      if (!confirm('确定要删除这封邮件吗？')) return;

      try {
        const res = await fetchWithAuth('/api/emails/' + id, { method: 'DELETE' });
        if (res.ok) {
          if (currentEmailId === id) {
            currentEmailId = null;
            currentEmailData = null;
            document.getElementById('emailContent').classList.add('hidden');
            document.getElementById('emptyDetail').classList.remove('hidden');
          }
          await loadEmails();
        } else {
          alert('删除失败');
        }
      } catch (err) {
        alert('删除失败：' + err.message);
      }
    }

    // 清空收件箱中的全部邮件
    async function clearAllEmails() {
      if (!confirm('警告：确定要清空收件箱中的全部邮件吗？此操作无法撤销！')) return;

      try {
        const res = await fetchWithAuth('/api/emails/clear-all', { method: 'POST' });
        if (res.ok) {
          currentEmailId = null;
          currentEmailData = null;
          document.getElementById('emailContent').classList.add('hidden');
          document.getElementById('emptyDetail').classList.remove('hidden');
          await loadEmails(1);
          alert('收件箱已清空');
        } else {
          alert('清空失败');
        }
      } catch (err) {
        alert('清空失败：' + err.message);
      }
    }

    const DEFAULT_DOMAIN = "${defaultDomain}";
    const MAX_COMPOSE_ATTACHMENT_BYTES = 12 * 1024 * 1024;
    let composeFiles = [];

    // ================= 写邮件与发送功能 =================
    function openComposeModal() {
      document.getElementById('composeModal').classList.remove('hidden');
      const fromInput = document.getElementById('sendFrom');
      if (!fromInput.value && DEFAULT_DOMAIN) {
        fromInput.value = 'admin@' + DEFAULT_DOMAIN;
      }
      renderComposeAttachments();
      document.getElementById('sendTo').focus();
    }

    function closeComposeModal() {
      document.getElementById('composeModal').classList.add('hidden');
      document.getElementById('sendFeedback').className = 'text-xs p-2.5 rounded-lg hidden';
    }

    function handleComposeFiles(e) {
      const incoming = Array.from(e.target.files || []);
      e.target.value = '';
      if (incoming.length === 0) return;

      const currentTotal = composeFiles.reduce((sum, f) => sum + f.size, 0);
      let addedBytes = 0;
      for (const file of incoming) {
        if (currentTotal + addedBytes + file.size > MAX_COMPOSE_ATTACHMENT_BYTES) {
          alert('附件总大小不能超过 12 MB，已跳过：' + file.name);
          continue;
        }
        composeFiles.push(file);
        addedBytes += file.size;
      }
      renderComposeAttachments();
    }

    function removeComposeFile(idx) {
      composeFiles.splice(idx, 1);
      renderComposeAttachments();
    }

    function renderComposeAttachments() {
      const listEl = document.getElementById('composeAttachmentList');
      const summaryEl = document.getElementById('composeAttachmentSummary');
      if (!listEl || !summaryEl) return;

      listEl.innerHTML = '';
      if (composeFiles.length === 0) {
        summaryEl.innerText = '未选择附件';
        return;
      }

      const totalSize = composeFiles.reduce((sum, f) => sum + f.size, 0);
      summaryEl.innerText = '已选 ' + composeFiles.length + ' 个，共 ' + formatBytes(totalSize);

      composeFiles.forEach((f, idx) => {
        const chip = document.createElement('span');
        chip.className = 'inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-sky-50 text-sky-800 text-xs border border-sky-200';
        chip.innerHTML = '<i class="fa-solid fa-paperclip text-sky-500 text-[10px]"></i>' +
          '<span class="max-w-[160px] truncate">' + escapeHtml(f.name) + '</span>' +
          '<span class="text-sky-500 text-[10px]">(' + formatBytes(f.size) + ')</span>' +
          '<button type="button" onclick="removeComposeFile(' + idx + ')" class="text-sky-400 hover:text-red-500 ml-0.5" title="移除"><i class="fa-solid fa-xmark"></i></button>';
        listEl.appendChild(chip);
      });
    }

    async function handleSendEmail(e) {
      e.preventDefault();
      const from = document.getElementById('sendFrom').value.trim();
      const to = document.getElementById('sendTo').value.trim();
      const subject = document.getElementById('sendSubject').value.trim();
      const content = document.getElementById('sendContent').value.trim();

      const btn = document.getElementById('sendBtnSubmit');
      const btnText = document.getElementById('sendBtnText');
      const icon = document.getElementById('sendIcon');
      const feedback = document.getElementById('sendFeedback');

      if (!content && composeFiles.length === 0) {
        feedback.className = 'text-xs p-2.5 rounded-lg bg-red-50 text-red-700 border border-red-200 block';
        feedback.innerHTML = '<i class="fa-solid fa-circle-exclamation mr-1"></i> 正文内容和附件不能同时为空';
        return;
      }

      btn.disabled = true;
      icon.className = 'fa-solid fa-circle-notch fa-spin';
      btnText.innerText = composeFiles.length > 0 ? '正在上传并发送...' : '正在发送...';
      feedback.className = 'text-xs p-2.5 rounded-lg hidden';

      try {
        const formData = new FormData();
        formData.append('from', from);
        formData.append('to', to);
        formData.append('subject', subject);
        formData.append('content', content);
        composeFiles.forEach(file => formData.append('attachments', file, file.name));

        const res = await fetchWithAuth('/api/send', {
          method: 'POST',
          body: formData
        });

        const data = await res.json();
        if (res.ok && data.success) {
          feedback.className = 'text-xs p-2.5 rounded-lg bg-green-50 text-green-700 border border-green-200 block';
          feedback.innerHTML = '<i class="fa-solid fa-circle-check mr-1"></i> 邮件已成功发出！';
          setTimeout(() => {
            closeComposeModal();
            // 重置表单与附件
            document.getElementById('sendTo').value = '';
            document.getElementById('sendSubject').value = '';
            document.getElementById('sendContent').value = '';
            composeFiles = [];
            renderComposeAttachments();
            loadEmails(1);
          }, 1200);
        } else {
          feedback.className = 'text-xs p-2.5 rounded-lg bg-red-50 text-red-700 border border-red-200 block';
          feedback.innerHTML = '<i class="fa-solid fa-circle-exclamation mr-1"></i> 发送失败：' + (data.error || '未知错误');
        }
      } catch (err) {
        feedback.className = 'text-xs p-2.5 rounded-lg bg-red-50 text-red-700 border border-red-200 block';
        feedback.innerHTML = '<i class="fa-solid fa-circle-exclamation mr-1"></i> 网络或请求错误：' + err.message;
      } finally {
        btn.disabled = false;
        icon.className = 'fa-solid fa-paper-plane';
        btnText.innerText = '发送邮件';
      }
    }

    function backToListOnMobile() {
      document.getElementById('sidebar').classList.remove('hidden');
      document.getElementById('detailPanel').classList.add('hidden');
    }

    function changePage(delta) {
      loadEmails(currentPage + delta);
    }

    function escapeHtml(str) {
      if (!str) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
    }

    // 初始化检查
    window.addEventListener('DOMContentLoaded', () => {
      if (REQUIRES_AUTH) {
        const token = getAuthToken();
        if (!token) {
          showAuthModal();
        } else {
          document.getElementById('authArea').classList.remove('hidden');
          loadEmails(1);
        }
      } else {
        loadEmails(1);
      }

      // 每 30 秒自动静默轮询新邮件
      setInterval(() => {
        if (!REQUIRES_AUTH || getAuthToken()) {
          loadEmails(currentPage);
        }
      }, 30000);
    });
  </script>
</body>
</html>`;
}
