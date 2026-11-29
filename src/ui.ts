export function getHtml(title: string = "Cloudflare Email Inbox", requiresAuth: boolean = false): string {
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
        <p class="text-xs text-slate-500">Cloudflare Email Worker 接收与渲染服务</p>
      </div>
    </div>
    <div class="flex items-center space-x-2">
      <button onclick="sendMockEmail()" class="inline-flex items-center space-x-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-lg transition-colors border border-sky-200" title="无需真实发信即可测试 Web 渲染">
        <i class="fa-solid fa-flask"></i>
        <span>生成测试邮件</span>
      </button>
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
          <span class="text-[11px] text-slate-400">自动同步</span>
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
              <button onclick="deleteCurrentEmail()" class="inline-flex items-center space-x-1 px-3 py-1.5 text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 rounded-lg transition">
                <i class="fa-regular fa-trash-can"></i>
                <span>删除</span>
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
          <!-- HTML 渲染 iframe 沙箱：禁止脚本运行，完全保证安全性 -->
          <iframe id="htmlFrame" sandbox="allow-popups allow-popups-to-escape-sandbox" class="w-full h-full border-0 bg-white"></iframe>
          
          <!-- 纯文本视图 -->
          <div id="textFrame" class="hidden w-full h-full p-6 overflow-y-auto font-sans text-sm text-slate-800 whitespace-pre-wrap leading-relaxed select-text"></div>
        </div>
      </div>
    </section>
  </main>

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

    async function sendMockEmail() {
      try {
        const res = await fetchWithAuth('/api/mock-test', { method: 'POST' });
        if (res.ok) {
          const data = await res.json();
          await loadEmails(1);
          if (data.email && data.email.id) {
            selectEmail(data.email.id);
          }
        }
      } catch (err) {
        alert('生成测试邮件失败：' + err.message);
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
            <p class="text-[11px] text-slate-400 mt-1">发往绑定的域名邮箱即可在此实时查看</p>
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
            class="p-3.5 cursor-pointer transition select-none \${isSelected ? 'bg-sky-50 border-l-4 border-sky-600' : 'hover:bg-slate-50 border-l-4 border-transparent'}">
            <div class="flex items-center justify-between text-xs mb-1">
              <span class="font-semibold text-slate-900 truncate max-w-[220px]">\${sender}</span>
              <span class="text-[11px] text-slate-400 shrink-0">\${timeStr}</span>
            </div>
            <div class="text-xs font-medium text-slate-800 truncate mb-1">\${subject}</div>
            <div class="flex items-center justify-between text-[11px] text-slate-400">
              <span class="truncate max-w-[200px]">至: \${escapeHtml(email.to_address)}</span>
              <div class="flex items-center space-x-1 shrink-0">
                \${email.has_attachments ? '<span class="text-amber-500" title="含附件"><i class="fa-solid fa-paperclip"></i></span>' : ''}
                \${!email.is_read ? '<span class="w-2 h-2 rounded-full bg-sky-500 inline-block" title="未读"></span>' : ''}
              </div>
            </div>
          </div>
        \`;
      }).join('');
    }

    async function selectEmail(id) {
      currentEmailId = id;
      // 移动端切换界面
      document.getElementById('sidebar').classList.add('hidden', 'md:flex');
      document.getElementById('detailPanel').classList.remove('hidden');

      // 更新列表选中样式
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

      // 处理附件展示
      const attachBar = document.getElementById('attachmentsBar');
      const attachList = document.getElementById('attachmentList');
      attachList.innerHTML = '';
      if (email.attachments_json) {
        try {
          const files = JSON.parse(email.attachments_json);
          if (files && files.length > 0) {
            attachBar.classList.remove('hidden');
            files.forEach(f => {
              const el = document.createElement('span');
              el.className = 'inline-flex items-center space-x-1 px-2.5 py-1 rounded bg-slate-100 text-slate-700 text-xs border border-slate-200';
              el.innerHTML = \`<i class="fa-solid fa-file text-slate-400"></i><span>\${escapeHtml(f.filename || '未命名附件')}</span><span class="text-slate-400 text-[10px]">(\${formatBytes(f.size)})</span>\`;
              attachList.appendChild(el);
            });
          } else {
            attachBar.classList.add('hidden');
          }
        } catch(e) {
          attachBar.classList.add('hidden');
        }
      } else {
        attachBar.classList.add('hidden');
      }

      // 默认展示 HTML 视图（若有），否则纯文本
      if (email.html_content) {
        switchTab('html');
      } else {
        switchTab('text');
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
          htmlFrame.srcdoc = currentEmailData.html_content;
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

    async function deleteCurrentEmail() {
      if (!currentEmailId) return;
      if (!confirm('确定要删除此邮件吗？')) return;

      try {
        const res = await fetchWithAuth('/api/emails/' + currentEmailId, { method: 'DELETE' });
        if (res.ok) {
          currentEmailId = null;
          currentEmailData = null;
          document.getElementById('emailContent').classList.add('hidden');
          document.getElementById('emptyDetail').classList.remove('hidden');
          loadEmails();
        } else {
          alert('删除失败');
        }
      } catch (err) {
        alert('删除失败：' + err.message);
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
