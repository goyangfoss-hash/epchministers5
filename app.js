// ════════════════════════════════════════════════════
//  ⚙️  Supabase 설정 — 여기만 수정하세요
// ════════════════════════════════════════════════════
const SUPABASE_URL      = 'https://여기에-프로젝트URL.supabase.co';
const SUPABASE_ANON_KEY = '여기에-anon-key';
// ════════════════════════════════════════════════════

const OFFLINE = SUPABASE_URL.includes('여기에');
const sb = OFFLINE ? null : window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ── 전역 상태 ─────────────────────────────────────
let cu = null;
let curY = new Date().getFullYear();
let curM = new Date().getMonth();
let calView = 'mine';       // 'mine' | 'all'
let notifOn = true;
let allMembers = [];
let scheduleData = {};      // { 이름: { days:[], types:{} } }
let notices = [];
let feedPosts = [];
let shiftComments = {};     // { 'Y-M-D': [comments] }
let commentLikes = {};      // { commentId: Set(userId) }
let modalDate = null;
let parsedSchedule = null;

// 실시간 채널
let channels = [];

const SHIFT_COLORS = {
  '주간': { bg:'#EAF3DE', text:'#1a5c2a', dot:'#1a5c2a' },
  '야간': { bg:'#1e2a4a', text:'#89b4fa', dot:'#185FA5' },
  '당직': { bg:'#FAEEDA', text:'#633806', dot:'#854F0B' },
  '비번': { bg:'#f0f0ea', text:'#888',    dot:'#bbb'    },
  '근무': { bg:'#E6F1FB', text:'#185FA5', dot:'#185FA5' },
};
const MEMBER_COLORS = ['#185FA5','#1a5c2a','#854F0B','#7c3aed','#be185d','#0e7490','#b45309','#991b1b'];

// ══════════════════════════════════════════════════
//  초기화
// ══════════════════════════════════════════════════
window.addEventListener('DOMContentLoaded', async () => {
  // 세션 복원 시도
  const raw = localStorage.getItem('ws_session');
  if (raw) {
    try {
      const s = JSON.parse(raw);
      const ok = await attemptLogin(s.name, s.phone, s.birth, true);
      if (ok) return;
    } catch { /* fallthrough */ }
    localStorage.removeItem('ws_session');
  }
  hide('loading');
  showScreen('login-screen');
});

// ══════════════════════════════════════════════════
//  인증
// ══════════════════════════════════════════════════
async function attemptLogin(name, phone, birth, silent = false) {
  try {
    let user;
    if (OFFLINE) {
      if (!allMembers.length) initOfflineData();
      user = allMembers.find(u => u.name === name && u.phone === phone && u.birth === birth);
    } else {
      const { data } = await sb.from('app_users').select('*')
        .eq('name', name).eq('phone', phone).eq('birth', birth).maybeSingle();
      user = data;
    }
    if (!user || user.status !== 'approved') {
      if (!silent && user?.status === 'pending') showErr($('l-err'), '관리자 승인 대기 중입니다.');
      else if (!silent && user?.status === 'rejected') showErr($('l-err'), '가입이 거절되었습니다. 관리자에게 문의하세요.');
      else if (!silent) showErr($('l-err'), '이름, 연락처, 생년월일을 다시 확인해주세요.');
      return false;
    }
    cu = user;
    if (!OFFLINE) await loadAll();
    else if (!allMembers.length) initOfflineData();
    localStorage.setItem('ws_session', JSON.stringify({ name, phone, birth }));
    hide('loading');
    enterApp();
    return true;
  } catch (e) {
    console.error(e);
    return false;
  }
}

async function doLogin() {
  const name = val('l-name'), phone = val('l-phone'), birth = val('l-pw');
  $('l-err').style.display = 'none';
  if (!name || !phone || !birth) return showErr($('l-err'), '모든 항목을 입력해주세요.');
  $('login-btn').textContent = '로그인 중...';
  $('login-btn').disabled = true;
  await attemptLogin(name, phone, birth);
  $('login-btn').textContent = '로그인';
  $('login-btn').disabled = false;
}

async function doRegister() {
  const name = val('r-name'), phone = val('r-phone'), birth = val('r-pw');
  const errEl = $('r-err'), okEl = $('r-ok');
  errEl.style.display = 'none'; okEl.style.display = 'none';
  if (!name || !phone || !birth)     return showErr(errEl, '모든 항목을 입력해주세요.');
  if (!/^\d{4}$/.test(phone))        return showErr(errEl, '연락처는 숫자 4자리로 입력해주세요.');
  if (!/^\d{6}$/.test(birth))        return showErr(errEl, '생년월일은 숫자 6자리로 입력해주세요.');

  if (OFFLINE) {
    if (allMembers.find(u => u.name === name && u.phone === phone))
      return showErr(errEl, '이미 가입된 계정입니다.');
    allMembers.push({ id: Date.now(), name, phone, birth, role: 'employee', status: 'pending', memo: '', created_at: new Date().toISOString() });
  } else {
    const { data: ex } = await sb.from('app_users').select('id').eq('name', name).eq('phone', phone).maybeSingle();
    if (ex) return showErr(errEl, '이미 가입된 계정입니다.');
    const { error } = await sb.from('app_users').insert({ name, phone, birth, role: 'employee', status: 'pending' });
    if (error) return showErr(errEl, '오류가 발생했습니다. 다시 시도해주세요.');
  }
  okEl.textContent = `'${name}'님의 가입 신청이 완료되었습니다. 관리자 승인 후 로그인 가능합니다.`;
  okEl.style.display = 'block';
  ['r-name', 'r-phone', 'r-pw'].forEach(id => $(id).value = '');
}

function doLogout() {
  cu = null;
  localStorage.removeItem('ws_session');
  channels.forEach(c => sb?.removeChannel(c));
  channels = [];
  showScreen('login-screen');
  showLoginCard();
  ['l-name', 'l-phone', 'l-pw'].forEach(id => $(id).value = '');
  $('l-err').style.display = 'none';
  switchTab('cal', $('btn-cal'));
}

function showLoginCard() { $('reg-card').style.display = 'none'; $('login-card').style.display = 'block'; }
function showRegCard()   { $('login-card').style.display = 'none'; $('reg-card').style.display = 'block'; }

// ══════════════════════════════════════════════════
//  앱 진입
// ══════════════════════════════════════════════════
function enterApp() {
  showScreen('main-screen');
  $('hdr-name').textContent = cu.name;
  $('hdr-avatar').textContent = cu.name[0];
  const isAdmin = isAdminUser(cu);
  $('btn-admin').style.display = isAdmin ? 'flex' : 'none';

  renderCalendar();
  renderNotices();
  if (isAdmin) renderAdmin();
  subscribeRealtime();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js')
      .then(reg => { window._swReg = reg; })
      .catch(() => {});
  }
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
  }
}

function isAdminUser(u) { return u.role === 'admin' || u.role === 'superadmin'; }

// ══════════════════════════════════════════════════
//  실시간 구독 (수정사항 즉각 반영)
// ══════════════════════════════════════════════════
function subscribeRealtime() {
  if (OFFLINE) return;
  channels.forEach(c => sb.removeChannel(c));
  channels = [];

  // 1) 회원 변경 → 관리자에게 가입 신청 즉시 반영
  const userCh = sb.channel('rt_users')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'app_users' }, async () => {
      const { data } = await sb.from('app_users').select('*');
      if (data) allMembers = data;
      if (isAdminUser(cu)) { renderAdmin(); updatePendingBadge(); }
    })
    .subscribe();

  // 2) 근무표 변경 → 모든 유저에게 즉시 반영
  const schedCh = sb.channel('rt_schedules')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'schedules' }, async () => {
      await reloadSchedules();
      renderCalendar();
      if (isAdminUser(cu)) buildSchedForm();
    })
    .subscribe();

  // 3) 댓글 추가 → 즉시 반영 + 푸시 알림
  const commentCh = sb.channel('rt_comments')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'shift_comments' }, async payload => {
      const row = payload.new;
      const key = `${row.year}-${row.month}-${row.day}`;
      // 작성자 이름 조회
      const author = allMembers.find(u => u.id === row.user_id);
      const newComment = { ...row, author_name: author?.name || '알 수 없음' };
      if (!shiftComments[key]) shiftComments[key] = [];
      // 중복 방지
      if (!shiftComments[key].find(c => c.id === row.id)) {
        shiftComments[key].push(newComment);
        if (!commentLikes[row.id]) commentLikes[row.id] = new Set();
      }
      renderCalendar();
      // 모달이 해당 날짜에 열려 있으면 업데이트
      if (modalDate && modalDate.year === row.year && modalDate.month === row.month && modalDate.day === row.day) {
        renderDayModal();
      }
      // 내가 작성한 댓글이 아니면 푸시 알림
      if (row.user_id !== cu.id) {
        pushNotify(`${author?.name || '누군가'}이(가) ${row.month}월 ${row.day}일에 댓글을 남겼습니다.`, row.content);
      }
    })
    .subscribe();

  // 4) 공지 추가 → 즉시 반영 + 푸시 알림
  const noticeCh = sb.channel('rt_notices')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notices' }, payload => {
      const n = { ...payload.new, is_unread: true };
      if (!notices.find(x => x.id === n.id)) {
        notices.unshift(n);
        renderNotices();
        updateNoticeBadge();
        pushNotify(`새 공지: ${n.title}`, n.body);
      }
    })
    .subscribe();

  // 5) 피드 답변 → 직원에게 즉시 반영
  const feedCh = sb.channel('rt_feeds')
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'feed_posts' }, payload => {
      const idx = feedPosts.findIndex(p => p.id === payload.new.id);
      if (idx >= 0) feedPosts[idx] = { ...feedPosts[idx], ...payload.new };
      if ($('tab-feed').style.display !== 'none') renderMyFeed();
      if (isAdminUser(cu) && $('tab-admin').style.display !== 'none') renderAdminFeed();
      if (payload.new.admin_reply && payload.new.user_id === cu.id) {
        pushNotify('관리자 답변이 도착했습니다.', payload.new.admin_reply);
      }
    })
    .subscribe();

  channels = [userCh, schedCh, commentCh, noticeCh, feedCh];
}

function pushNotify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try { new Notification(title, { body, icon: 'icon-192.png' }); } catch {}
}

// ══════════════════════════════════════════════════
//  탭 전환
// ══════════════════════════════════════════════════
function switchTab(tab, btn) {
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  ['cal', 'notice', 'feed', 'admin'].forEach(t => $(`tab-${t}`).style.display = t === tab ? 'block' : 'none');
  const titles = { cal: '근무표', notice: '공지사항', feed: '소통 피드', admin: '관리자' };
  $('hdr-title').textContent = titles[tab];
  if (tab === 'notice') { clearNoticeBadge(); }
  if (tab === 'feed')   { renderMyFeed(); }
  if (tab === 'admin')  { renderAdmin(); }
}

// ══════════════════════════════════════════════════
//  캘린더
// ══════════════════════════════════════════════════
function setView(v) {
  calView = v;
  $('view-mine').classList.toggle('active', v === 'mine');
  $('view-all').classList.toggle('active', v === 'all');
  renderCalendar();
}

function changeMonth(d) {
  curM += d;
  if (curM > 11) { curM = 0; curY++; }
  if (curM < 0)  { curM = 11; curY--; }
  if (!OFFLINE) reloadSchedules().then(() => renderCalendar());
  else renderCalendar();
}

async function reloadSchedules() {
  const { data } = await sb.from('schedules').select('*,app_users(name)').eq('year', curY).eq('month', curM + 1);
  scheduleData = {};
  (data || []).forEach(row => {
    if (row.app_users?.name) scheduleData[row.app_users.name] = {
      days: JSON.parse(row.work_days || '[]'),
      types: JSON.parse(row.shift_types || '{}')
    };
  });
}

function renderCalendar() {
  const DN = ['일', '월', '화', '수', '목', '금', '토'];
  const MN = ['1월','2월','3월','4월','5월','6월','7월','8월','9월','10월','11월','12월'];
  const fd  = new Date(curY, curM, 1).getDay();
  const dim = new Date(curY, curM + 1, 0).getDate();
  const now = new Date();
  const isAdmin = isAdminUser(cu);
  const myDays  = isAdmin ? [] : (scheduleData[cu.name]?.days || []);
  const myTypes = isAdmin ? {} : (scheduleData[cu.name]?.types || {});
  $('month-label').textContent = `${curY}년 ${MN[curM]}`;

  // 전체 근무자 맵
  const allMap = {};
  if (calView === 'all' || isAdmin) {
    allMembers.filter(u => u.status === 'approved' && u.role === 'employee').forEach((u, idx) => {
      const d = scheduleData[u.name];
      if (!d) return;
      d.days.forEach(day => {
        if (!allMap[day]) allMap[day] = [];
        allMap[day].push({ name: u.name, type: d.types[day] || '근무', color: MEMBER_COLORS[idx % MEMBER_COLORS.length] });
      });
    });
  }

  let html = DN.map(d => `<div class="cal-head">${d}</div>`).join('');
  for (let i = 0; i < fd; i++) html += `<div class="cal-cell empty"></div>`;
  for (let d = 1; d <= dim; d++) {
    const isMy   = myDays.includes(d);
    const isToday = now.getFullYear() === curY && now.getMonth() === curM && now.getDate() === d;
    const dow    = new Date(curY, curM, d).getDay();
    const key    = `${curY}-${curM+1}-${d}`;
    const cmtCnt = (shiftComments[key] || []).length;
    const workers = allMap[d] || [];

    let cls = 'cal-cell';
    if (dow === 0) cls += ' sun';
    if (dow === 6) cls += ' sat';
    if (calView === 'mine' && isMy && !isAdmin) cls += ' my-shift';
    if (isToday) cls += ' today';

    // 점 표시
    let dots = '';
    if ((calView === 'all' || isAdmin) && workers.length) {
      dots = `<div class="shift-dots">${workers.slice(0,5).map(w =>
        `<div class="shift-dot" style="background:${w.color}" title="${w.name}:${w.type}"></div>`
      ).join('')}${workers.length > 5 ? `<span class="more-dot">+${workers.length-5}</span>` : ''}</div>`;
    }

    // 댓글 표시
    const cmt = cmtCnt ? `<div class="cmt-indicator">${cmtCnt}</div>` : '';

    // 내 근무 유형 배지
    const myType = isMy && !isAdmin ? (myTypes[d] || '근무') : '';
    const sc = myType ? SHIFT_COLORS[myType] || SHIFT_COLORS['근무'] : null;
    const typePip = sc ? `<div class="type-pip" style="background:${sc.dot}"></div>` : '';

    html += `<div class="${cls}" onclick="openDayModal(${d})">
      <div class="day-num-wrap">
        <span class="day-num">${d}</span>${typePip}
      </div>
      ${dots}${cmt}
    </div>`;
  }
  $('cal-grid').innerHTML = html;
  renderShiftList(dim, MN, DN, myDays, myTypes, allMap, isAdmin);
}

function renderShiftList(dim, MN, DN, myDays, myTypes, allMap, isAdmin) {
  const el = $('shift-list');
  if (isAdmin) {
    // 관리자: 이번 달 전체 일정 요약
    let html = `<div class="list-section-title">이번 달 근무 일정</div>`;
    let any = false;
    for (let d = 1; d <= dim; d++) {
      if (!allMap[d]?.length) continue;
      any = true;
      const dow = new Date(curY, curM, d).getDay();
      const key = `${curY}-${curM+1}-${d}`;
      const cmtCnt = (shiftComments[key] || []).length;
      html += `<div class="list-card" onclick="openDayModal(${d})">
        <div class="list-card-header">
          <span class="list-date">${MN[curM]} ${d}일 <span class="list-dow">${DN[dow]}</span></span>
          <div style="display:flex;align-items:center;gap:6px">
            ${cmtCnt ? `<span class="cmt-cnt">${cmtCnt}개 댓글</span>` : ''}
            <span class="worker-cnt">${allMap[d].length}명</span>
          </div>
        </div>
        <div class="worker-chips">${allMap[d].map(w => {
          const sc = SHIFT_COLORS[w.type] || SHIFT_COLORS['근무'];
          return `<span class="worker-chip" style="background:${w.color}18;color:${w.color};border:1px solid ${w.color}44">${w.name}<span class="chip-type">${w.type}</span></span>`;
        }).join('')}</div>
      </div>`;
    }
    if (!any) html += `<p class="empty-state">이번 달 등록된 근무 일정이 없습니다.</p>`;
    el.innerHTML = html;
    return;
  }

  if (calView === 'all') {
    // 전체 보기
    let html = `<div class="list-section-title">이번 달 전체 근무 일정</div>`;
    let any = false;
    const now = new Date();
    for (let d = 1; d <= dim; d++) {
      if (!allMap[d]?.length) continue;
      any = true;
      const dow = new Date(curY, curM, d).getDay();
      const key = `${curY}-${curM+1}-${d}`;
      const cmtCnt = (shiftComments[key] || []).length;
      const isPast = curY < now.getFullYear() || (curY === now.getFullYear() && curM < now.getMonth()) || (curY === now.getFullYear() && curM === now.getMonth() && d < now.getDate());
      html += `<div class="list-card${isPast ? ' past' : ''}" onclick="openDayModal(${d})">
        <div class="list-card-header">
          <span class="list-date">${MN[curM]} ${d}일 <span class="list-dow">${DN[dow]}</span></span>
          <div style="display:flex;align-items:center;gap:6px">
            ${cmtCnt ? `<span class="cmt-cnt">${cmtCnt}개 댓글</span>` : ''}
          </div>
        </div>
        <div class="worker-chips">${allMap[d].map(w => {
          const sc = SHIFT_COLORS[w.type] || SHIFT_COLORS['근무'];
          return `<span class="worker-chip" style="background:${w.color}18;color:${w.color};border:1px solid ${w.color}44">${w.name}<span class="chip-type">${w.type}</span></span>`;
        }).join('')}</div>
      </div>`;
    }
    if (!any) html += `<p class="empty-state">이번 달 등록된 근무 일정이 없습니다.</p>`;
    el.innerHTML = html;
    return;
  }

  // 내 근무만
  if (!myDays.length) {
    el.innerHTML = '<p class="empty-state">이번 달 등록된 근무일이 없습니다.</p>';
    return;
  }
  let html = `<div class="list-section-title">내 근무일 (${myDays.length}일)</div>`;
  html += myDays.map(d => {
    const dow  = new Date(curY, curM, d).getDay();
    const type = myTypes[d] || '근무';
    const sc   = SHIFT_COLORS[type] || SHIFT_COLORS['근무'];
    const key  = `${curY}-${curM+1}-${d}`;
    const cmtCnt = (shiftComments[key] || []).length;
    return `<div class="list-card" onclick="openDayModal(${d})">
      <div class="list-card-header">
        <span class="list-date">${MN[curM]} ${d}일 <span class="list-dow">${DN[dow]}</span></span>
        <div style="display:flex;align-items:center;gap:6px">
          ${cmtCnt ? `<span class="cmt-cnt">${cmtCnt}개 댓글</span>` : ''}
          <span class="shift-badge" style="background:${sc.bg};color:${sc.text}">${type}</span>
        </div>
      </div>
    </div>`;
  }).join('');
  html += `<div class="notif-row" onclick="toggleNotif()">
    <div class="toggle ${notifOn ? 'on' : ''}"></div>
    <span>근무일 전날 오전 9시 알림 <b>${notifOn ? '켜짐' : '꺼짐'}</b></span>
  </div>`;
  el.innerHTML = html;
}

function toggleNotif() { notifOn = !notifOn; renderCalendar(); }

// ══════════════════════════════════════════════════
//  날짜 모달 (근무자 + 댓글)
// ══════════════════════════════════════════════════
function openDayModal(day) {
  const DN = ['일','월','화','수','목','금','토'];
  const MN = ['1월','2월','3월','4월','5월','6월','7월','8월','9월','10월','11월','12월'];
  modalDate = { year: curY, month: curM + 1, day };
  $('modal-title').textContent = `${MN[curM]} ${day}일 (${DN[new Date(curY, curM, day).getDay()]})`;
  $('comment-modal').style.display = 'flex';
  renderDayModal();
}

function renderDayModal() {
  if (!modalDate) return;
  const { year, month, day } = modalDate;
  const key = `${year}-${month}-${day}`;
  const isAdmin = isAdminUser(cu);

  // 근무자 목록
  const workers = allMembers
    .filter(u => u.status === 'approved' && u.role === 'employee')
    .filter(u => scheduleData[u.name]?.days?.includes(day))
    .map(u => ({ name: u.name, type: scheduleData[u.name]?.types?.[day] || '근무' }));

  let workerHtml = '';
  if (workers.length) {
    workerHtml = `<div class="modal-section">
      <div class="modal-section-title">이 날 근무자</div>
      ${workers.map(w => {
        const sc = SHIFT_COLORS[w.type] || SHIFT_COLORS['근무'];
        return `<div class="day-worker-row">
          <div style="display:flex;align-items:center;gap:8px">
            <div class="worker-avatar" style="background:${sc.bg};color:${sc.text}">${w.name[0]}</div>
            <span class="worker-name">${w.name}</span>
          </div>
          <span class="shift-badge" style="background:${sc.bg};color:${sc.text}">${w.type}</span>
        </div>`;
      }).join('')}
    </div>`;
  } else {
    workerHtml = `<div class="modal-section"><p class="empty-state" style="padding:12px 0">이 날 근무자가 없습니다</p></div>`;
  }

  // 댓글
  const cmts = shiftComments[key] || [];
  let cmtHtml = `<div class="modal-section">
    <div class="modal-section-title">댓글 (${cmts.length})</div>`;
  if (cmts.length) {
    cmtHtml += cmts.map(c => {
      const likes = commentLikes[c.id] || new Set();
      const liked = likes.has(cu.id);
      return `<div class="comment-item">
        <div class="comment-header">
          <span class="comment-author">${c.author_name}</span>
          <span class="comment-time">${fmtDate(c.created_at)}</span>
        </div>
        <div class="comment-text">${escHtml(c.content)}</div>
        <div class="comment-actions">
          <button class="like-btn ${liked ? 'liked' : ''}" onclick="toggleLike(${c.id})">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="${liked ? '#e74c3c' : 'none'}">
              <path d="M6 10.5C6 10.5 1 7.5 1 4a2.5 2.5 0 015 0 2.5 2.5 0 015 0c0 3.5-5 6.5-5 6.5z" stroke="${liked ? '#e74c3c' : '#bbb'}" stroke-width="1.2"/>
            </svg>
            ${likes.size > 0 ? likes.size : ''}
          </button>
          ${isAdmin || c.user_id === cu.id ? `<button class="del-btn" onclick="deleteComment('${key}',${c.id})">삭제</button>` : ''}
        </div>
      </div>`;
    }).join('');
  } else {
    cmtHtml += `<p class="empty-state" style="padding:12px 0">첫 댓글을 남겨보세요</p>`;
  }
  cmtHtml += '</div>';

  $('modal-body').innerHTML = workerHtml + cmtHtml;
}

function closeDayModal() { $('comment-modal').style.display = 'none'; modalDate = null; }

async function submitComment() {
  const txt = $('comment-input').value.trim();
  if (!txt || !modalDate) return;
  const key = `${modalDate.year}-${modalDate.month}-${modalDate.day}`;
  const cmt = {
    id: Date.now(), author_name: cu.name, user_id: cu.id,
    content: txt, created_at: new Date().toISOString(), ...modalDate
  };
  if (!OFFLINE) {
    const { data } = await sb.from('shift_comments')
      .insert({ user_id: cu.id, ...modalDate, content: txt })
      .select('*').single();
    if (data) { cmt.id = data.id; cmt.created_at = data.created_at; }
    // 실시간 채널이 받아서 처리하므로 로컬 중복 추가 방지
  } else {
    if (!shiftComments[key]) shiftComments[key] = [];
    shiftComments[key].push(cmt);
    if (!commentLikes[cmt.id]) commentLikes[cmt.id] = new Set();
    renderDayModal();
    renderCalendar();
  }
  $('comment-input').value = '';
}

function toggleLike(commentId) {
  if (!commentLikes[commentId]) commentLikes[commentId] = new Set();
  const s = commentLikes[commentId];
  s.has(cu.id) ? s.delete(cu.id) : s.add(cu.id);
  if (!OFFLINE) {
    s.has(cu.id)
      ? sb.from('comment_likes').upsert({ comment_id: commentId, user_id: cu.id })
      : sb.from('comment_likes').delete().eq('comment_id', commentId).eq('user_id', cu.id);
  }
  renderDayModal();
}

function deleteComment(key, commentId) {
  if (!confirm('댓글을 삭제하시겠습니까?')) return;
  shiftComments[key] = (shiftComments[key] || []).filter(c => c.id !== commentId);
  delete commentLikes[commentId];
  if (!OFFLINE) sb.from('shift_comments').delete().eq('id', commentId);
  renderDayModal(); renderCalendar();
}

function closeBgModal(e, id) { if (e.target === $(id)) closeModalById(id); }
function closeModalById(id) {
  $(id).style.display = 'none';
  if (id === 'comment-modal') { modalDate = null; }
  if (id === 'member-modal')  { $('member-modal-body').innerHTML = ''; }
}

// ══════════════════════════════════════════════════
//  공지
// ══════════════════════════════════════════════════
function renderNotices() {
  const el = $('notice-list');
  if (!notices.length) { el.innerHTML = '<p class="empty-state">등록된 공지가 없습니다.</p>'; return; }
  el.innerHTML = notices.map(n => `
    <div class="notice-card ${n.is_unread ? 'unread' : ''}" onclick="toggleNotice(${n.id}, this)">
      ${n.is_unread ? `<span class="new-badge">NEW</span>` : ''}
      <div class="n-title">${escHtml(n.title)}</div>
      <div class="n-meta">${fmtDate(n.created_at)}</div>
      <div class="n-body">${escHtml(n.body)}</div>
    </div>`).join('');
  updateNoticeBadge();
}
function toggleNotice(id, el) {
  el.classList.toggle('open');
  const n = notices.find(x => x.id === id); if (n) n.is_unread = false;
  el.classList.remove('unread'); el.querySelector('.new-badge')?.remove();
  el.querySelector('.n-title').style.fontWeight = '';
  updateNoticeBadge();
  if (!OFFLINE) sb.from('notice_reads').upsert({ notice_id: id, user_id: cu.id });
}
function updateNoticeBadge() {
  const cnt = notices.filter(n => n.is_unread).length;
  let b = $('btn-notice').querySelector('.nav-badge');
  if (cnt > 0) {
    if (!b) { b = document.createElement('div'); b.className = 'nav-badge'; $('btn-notice').appendChild(b); }
    b.textContent = cnt;
  } else { b?.remove(); }
}
function clearNoticeBadge() {
  notices.forEach(n => n.is_unread = false);
  $('btn-notice').querySelector('.nav-badge')?.remove();
}

// ══════════════════════════════════════════════════
//  피드
// ══════════════════════════════════════════════════
async function submitFeed() {
  const txt = $('feed-input').value.trim();
  const errEl = $('feed-err'), okEl = $('feed-ok');
  errEl.style.display = 'none'; okEl.style.display = 'none';
  if (!txt) return showErr(errEl, '내용을 입력해주세요.');
  const post = { id: Date.now(), user_id: cu.id, author_name: cu.name, content: txt, is_private: true, admin_reply: null, created_at: new Date().toISOString() };
  if (!OFFLINE) {
    const { data } = await sb.from('feed_posts').insert({ user_id: cu.id, content: txt, is_private: true }).select('*').single();
    if (data) { post.id = data.id; post.created_at = data.created_at; }
  }
  feedPosts.unshift(post);
  $('feed-input').value = '';
  okEl.textContent = '전송되었습니다. 관리자가 확인 후 답변드립니다.'; okEl.style.display = 'block';
  setTimeout(() => okEl.style.display = 'none', 3000);
  renderMyFeed();
}

function renderMyFeed() {
  const myPosts = feedPosts.filter(p => p.user_id === cu.id);
  const el = $('feed-list');
  if (!myPosts.length) { el.innerHTML = '<p class="empty-state">전송된 피드가 없습니다.</p>'; return; }
  el.innerHTML = myPosts.map(p => `
    <div class="feed-card">
      <div class="feed-content">${escHtml(p.content)}</div>
      <div class="feed-time">${fmtDate(p.created_at)}</div>
      ${p.admin_reply
        ? `<div class="feed-reply"><div class="feed-reply-label">관리자 답변</div><div>${escHtml(p.admin_reply)}</div></div>`
        : `<div class="feed-pending">답변 대기 중</div>`}
    </div>`).join('');
}

// ══════════════════════════════════════════════════
//  관리자
// ══════════════════════════════════════════════════
function renderAdmin() {
  renderPending();
  renderMembers();
  buildSchedForm();
  renderAdminFeed();
  updatePendingBadge();
}

function updatePendingBadge() {
  const cnt = allMembers.filter(u => u.status === 'pending').length;
  let b = $('btn-admin').querySelector('.nav-badge');
  if (cnt > 0) {
    if (!b) { b = document.createElement('div'); b.className = 'nav-badge'; $('btn-admin').appendChild(b); }
    b.textContent = cnt;
  } else { b?.remove(); }
}

function renderPending() {
  const pending = allMembers.filter(u => u.status === 'pending');
  $('pending-badge').innerHTML = pending.length ? `<span class="cnt-badge">${pending.length}</span>` : '';
  const el = $('pending-list');
  if (!pending.length) { el.innerHTML = '<p class="empty-state">대기 중인 신청이 없습니다.</p>'; return; }
  el.innerHTML = pending.map(u => `
    <div class="member-row" onclick="openMemberModal(${u.id})">
      <div class="member-avatar">${u.name[0]}</div>
      <div class="member-info">
        <div class="m-name">${u.name}</div>
        <div class="m-sub">연락처: ${u.phone} · 생년월일: ${u.birth}</div>
      </div>
      <div class="m-actions" onclick="event.stopPropagation()">
        <button class="act-btn approve" onclick="approveUser(${u.id})">승인</button>
        <button class="act-btn reject"  onclick="rejectUser(${u.id})">거절</button>
      </div>
    </div>`).join('');
}

function renderMembers() {
  const approved = allMembers.filter(u => u.status === 'approved');
  const el = $('member-list');
  if (!approved.length) { el.innerHTML = '<p class="empty-state">승인된 회원이 없습니다.</p>'; return; }
  el.innerHTML = approved.map((u, idx) => {
    const roleLabel = u.role === 'superadmin' ? '최고관리자' : u.role === 'admin' ? '관리자' : '직원';
    const roleColor = u.role === 'employee' ? '#185FA5' : '#1a5c2a';
    const cnt = scheduleData[u.name]?.days?.length || 0;
    return `<div class="member-row" onclick="openMemberModal(${u.id})">
      <div class="member-avatar" style="background:${MEMBER_COLORS[idx % MEMBER_COLORS.length]}22;color:${MEMBER_COLORS[idx % MEMBER_COLORS.length]}">${u.name[0]}</div>
      <div class="member-info">
        <div class="m-name">${u.name} <span class="role-tag" style="color:${roleColor}">${roleLabel}</span></div>
        <div class="m-sub">연락처: ${u.phone} · 이번 달 ${cnt}일</div>
      </div>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style="color:#ddd;flex-shrink:0"><path d="M6 4l4 4-4 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
    </div>`;
  }).join('');
}

function openMemberModal(id) {
  const u = allMembers.find(x => x.id === id); if (!u) return;
  const isAdmin = isAdminUser(cu);
  const roleLabel = u.role === 'superadmin' ? '최고관리자' : u.role === 'admin' ? '관리자' : '직원';
  const statusLabel = u.status === 'approved' ? '승인됨' : u.status === 'pending' ? '가입 대기' : '거절됨';
  const days = scheduleData[u.name]?.days || [];
  const MN = ['1월','2월','3월','4월','5월','6월','7월','8월','9월','10월','11월','12월'];

  let actHtml = '';
  if (isAdmin && u.id !== cu.id) {
    if (u.status === 'pending') {
      actHtml = `<button class="detail-btn promote" onclick="approveUser(${u.id});closeModalById('member-modal')">승인</button>
                 <button class="detail-btn reject-btn" onclick="rejectUser(${u.id});closeModalById('member-modal')">거절</button>`;
    } else if (u.status === 'approved') {
      if (u.role === 'employee') actHtml += `<button class="detail-btn promote" onclick="changeRole(${u.id},'admin');openMemberModal(${u.id})">관리자 지정</button>`;
      if (u.role === 'admin')    actHtml += `<button class="detail-btn demote"  onclick="changeRole(${u.id},'employee');openMemberModal(${u.id})">직원으로 변경</button>`;
      if (u.role !== 'superadmin') actHtml += `<button class="detail-btn reject-btn" onclick="if(confirm('삭제하시겠습니까?')){removeUser(${u.id});closeModalById('member-modal')}">삭제</button>`;
    }
  }

  $('member-modal-body').innerHTML = `
    <div class="member-detail-top">
      <div class="member-avatar-lg">${u.name[0]}</div>
      <div>
        <div style="font-size:19px;font-weight:700">${u.name}</div>
        <div style="font-size:13px;color:#888;margin-top:2px">${roleLabel} · ${statusLabel}</div>
      </div>
    </div>
    <div class="detail-table">
      <div class="detail-row"><span>연락처 뒷자리</span><span>${u.phone}</span></div>
      <div class="detail-row"><span>생년월일</span><span>${u.birth}</span></div>
      <div class="detail-row"><span>가입일</span><span>${fmtDate(u.created_at)}</span></div>
      <div class="detail-row"><span>이번 달 근무</span><span>${days.length > 0 ? days.join(', ') + '일' : '없음'}</span></div>
    </div>
    ${isAdmin ? `
    <div style="margin-top:14px">
      <div style="font-size:12px;font-weight:600;color:#888;margin-bottom:6px">관리자 메모</div>
      <textarea class="memo-area" id="memo-${u.id}" placeholder="회원에 대한 메모를 입력하세요">${u.memo || ''}</textarea>
      <button class="save-memo-btn" onclick="saveMemo(${u.id})">메모 저장</button>
    </div>
    <div class="detail-actions">${actHtml}</div>` : ''}
  `;
  $('member-modal').style.display = 'flex';
}

async function saveMemo(userId) {
  const memo = $(`memo-${userId}`)?.value || '';
  const u = allMembers.find(x => x.id === userId); if (!u) return;
  u.memo = memo;
  if (!OFFLINE) await sb.from('app_users').update({ memo }).eq('id', userId);
  showToastMsg('메모가 저장되었습니다.');
}

async function approveUser(id) { updateMember(id, { status: 'approved' }); if (!OFFLINE) await sb.from('app_users').update({ status: 'approved' }).eq('id', id); }
async function rejectUser(id)  { updateMember(id, { status: 'rejected' }); if (!OFFLINE) await sb.from('app_users').update({ status: 'rejected' }).eq('id', id); }
async function changeRole(id, role) { updateMember(id, { role }); if (!OFFLINE) await sb.from('app_users').update({ role }).eq('id', id); }
async function removeUser(id) {
  const u = allMembers.find(x => x.id === id); if (u) delete scheduleData[u.name];
  allMembers = allMembers.filter(x => x.id !== id);
  if (!OFFLINE) await sb.from('app_users').delete().eq('id', id);
  renderAdmin();
}
function updateMember(id, patch) {
  const u = allMembers.find(x => x.id === id); if (!u) return;
  Object.assign(u, patch);
  if (patch.status === 'approved' && !scheduleData[u.name]) scheduleData[u.name] = { days: [], types: {} };
  renderAdmin();
}

function renderAdminFeed() {
  const el = $('admin-feed-list');
  if (!feedPosts.length) { el.innerHTML = '<p class="empty-state">전송된 피드가 없습니다.</p>'; return; }
  el.innerHTML = feedPosts.map(p => `
    <div class="feed-card">
      <div class="feed-author">${p.author_name || '직원'}</div>
      <div class="feed-content">${escHtml(p.content)}</div>
      <div class="feed-time">${fmtDate(p.created_at)}</div>
      ${p.admin_reply
        ? `<div class="feed-reply"><div class="feed-reply-label">답변 완료</div><div>${escHtml(p.admin_reply)}</div></div>`
        : `<div class="reply-wrap">
             <input id="ar-${p.id}" class="reply-input" placeholder="답변을 입력하세요...">
             <button class="reply-btn" onclick="sendReply(${p.id})">답변 전송</button>
           </div>`}
    </div>`).join('');
}

async function sendReply(postId) {
  const input = $(`ar-${postId}`);
  const txt = input?.value.trim();
  if (!txt) { showToastMsg('답변 내용을 입력해주세요.'); return; }
  const p = feedPosts.find(x => x.id === postId); if (!p) return;
  p.admin_reply = txt;
  if (!OFFLINE) await sb.from('feed_posts').update({ admin_reply: txt, replied_at: new Date().toISOString() }).eq('id', postId);
  renderAdminFeed();
}

// ══════════════════════════════════════════════════
//  엑셀 업로드
// ══════════════════════════════════════════════════
function dragOver(e)  { e.preventDefault(); $('upload-zone').classList.add('drag'); }
function dragLeave()  { $('upload-zone').classList.remove('drag'); }
function dropFile(e)  { e.preventDefault(); $('upload-zone').classList.remove('drag'); parseExcelFile(e.dataTransfer.files[0]); }
function handleExcelFile(inp) { const f = inp.files[0]; if (f) parseExcelFile(f); inp.value = ''; }

function parseExcelFile(file) {
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const wb = XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      processExcelRows(XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' }), file.name);
    } catch(err) { showExcelErr('파일 읽기 오류: ' + err.message); }
  };
  reader.readAsArrayBuffer(file);
}

function processExcelRows(rows, fileName) {
  if (!rows || rows.length < 2) { showExcelErr('데이터가 없거나 형식이 맞지 않습니다.'); return; }
  const empNames = allMembers.filter(u => u.status === 'approved' && u.role === 'employee').map(u => u.name);
  let result = {}, year = curY, month = curM + 1;

  const ymM = fileName.match(/(\d{4})[^\d]?(\d{1,2})/);
  if (ymM) { year = parseInt(ymM[1]); month = parseInt(ymM[2]); }
  rows.slice(0, 3).forEach(row => row.forEach(cell => {
    const m = String(cell).match(/(\d{4})년?\s*(\d{1,2})월/);
    if (m) { year = parseInt(m[1]); month = parseInt(m[2]); }
  }));

  const header = rows[0].map(c => String(c).trim());
  const numDateCols = header.filter(h => /^\d{1,2}$/.test(h) && +h >= 1 && +h <= 31).length;

  if (numDateCols >= 5) {
    const dateCols = header.map((h, i) => /^\d{1,2}$/.test(h) && +h >= 1 && +h <= 31 ? { col: i, day: +h } : null).filter(Boolean);
    const nameCol  = Math.max(0, header.findIndex(h => ['이름','성명','직원','name'].includes(h.toLowerCase())));
    rows.slice(1).forEach(row => {
      const name = String(row[nameCol] || '').trim();
      if (!name || !empNames.includes(name)) return;
      const days = [], types = {};
      dateCols.forEach(({ col, day }) => {
        const v = String(row[col] || '').trim();
        if (v && v !== '0' && v.toLowerCase() !== 'x' && v !== '') {
          days.push(day);
          if (SHIFT_COLORS[v]) types[day] = v;
        }
      });
      result[name] = { days, types };
    });
  } else {
    const nameCols = header.map((h, i) => empNames.includes(h.trim()) ? { col: i, name: h.trim() } : null).filter(Boolean);
    const dateCol  = Math.max(0, header.findIndex(h => ['날짜','일','date'].includes(h.toLowerCase())));
    nameCols.forEach(({ name }) => result[name] = { days: [], types: {} });
    rows.slice(1).forEach(row => {
      const day = parseInt(String(row[dateCol] || '').trim());
      if (isNaN(day) || day < 1 || day > 31) return;
      nameCols.forEach(({ col, name }) => {
        const v = String(row[col] || '').trim();
        if (v && v !== '0' && v.toLowerCase() !== 'x') {
          result[name].days.push(day);
          if (SHIFT_COLORS[v]) result[name].types[day] = v;
        }
      });
    });
  }

  const matched = Object.keys(result).filter(n => empNames.includes(n));
  if (!matched.length) { showExcelErr('등록된 직원 이름과 일치하는 데이터가 없습니다.'); return; }
  parsedSchedule = { year, month, data: result };

  const dim = new Date(year, month, 0).getDate();
  let thead = '<tr><th>이름</th>';
  for (let d = 1; d <= dim; d++) thead += `<th>${d}</th>`;
  thead += '</tr>';
  const tbody = matched.map(name => {
    const days = new Set(result[name].days);
    const types = result[name].types;
    let row = `<tr><td style="font-weight:600;text-align:left;padding-left:8px;white-space:nowrap">${name}</td>`;
    for (let d = 1; d <= dim; d++) {
      const t = types[d] || '';
      const sc = t ? (SHIFT_COLORS[t] || SHIFT_COLORS['근무']) : null;
      row += `<td class="${days.has(d) ? 'hl' : ''}" ${sc ? `style="background:${sc.bg};color:${sc.text}"` : ''}>${days.has(d) ? (t || '●') : ''}</td>`;
    }
    return row + '</tr>';
  }).join('');
  $('preview-table').innerHTML = `<thead>${thead}</thead><tbody>${tbody}</tbody>`;
  $('excel-info').textContent = `${year}년 ${month}월 · 매칭 직원: ${matched.length}명`;
  $('parse-summary').innerHTML = matched.map(n => `<b>${n}</b>: ${(result[n].days || []).join(', ') || '없음'}`).join(' | ');
  $('upload-zone').style.display = 'none';
  $('excel-preview').style.display = 'block';
}

function showExcelErr(msg) {
  clearExcel();
  const t = $('excel-err-toast'); t.textContent = msg; t.style.display = 'block';
  setTimeout(() => t.style.display = 'none', 5000);
}
function clearExcel() {
  parsedSchedule = null;
  $('upload-zone').style.display = 'block';
  $('excel-preview').style.display = 'none';
  $('excel-err-toast').style.display = 'none';
}

async function applyExcelSchedule() {
  if (!parsedSchedule) return;
  const { year, month, data } = parsedSchedule;
  Object.assign(scheduleData, data);
  if (!OFFLINE) {
    const emps = allMembers.filter(u => u.status === 'approved' && u.role === 'employee' && data[u.name]);
    for (const u of emps) {
      await sb.from('schedules').upsert(
        { user_id: u.id, year, month, work_days: JSON.stringify(data[u.name].days || []), shift_types: JSON.stringify(data[u.name].types || {}) },
        { onConflict: 'user_id,year,month' }
      );
    }
    // 실시간 채널이 모든 유저에게 자동 반영
  }
  curY = year; curM = month - 1;
  clearExcel(); renderCalendar(); buildSchedForm();
  toast('excel-toast');
}

function buildSchedForm() {
  const emps = allMembers.filter(u => u.status === 'approved' && u.role === 'employee');
  const el = $('sched-form');
  if (!emps.length) { el.innerHTML = '<p class="empty-state">등록된 직원이 없습니다.</p>'; return; }
  el.innerHTML = emps.map(u => `
    <div class="sched-row">
      <span class="sched-name">${u.name}</span>
      <input class="a-input" id="sc-${u.id}" value="${(scheduleData[u.name]?.days || []).join(', ')}" placeholder="예: 1, 5, 10" style="margin-bottom:0">
    </div>`).join('');
}

async function saveScheduleManual() {
  const emps = allMembers.filter(u => u.status === 'approved' && u.role === 'employee');
  emps.forEach(u => {
    const inp = $('sc-' + u.id); if (!inp) return;
    const days = inp.value.split(',').map(s => parseInt(s.trim())).filter(n => !isNaN(n));
    if (!scheduleData[u.name]) scheduleData[u.name] = { days: [], types: {} };
    scheduleData[u.name].days = days;
  });
  if (!OFFLINE) {
    for (const u of emps) {
      await sb.from('schedules').upsert(
        { user_id: u.id, year: curY, month: curM + 1, work_days: JSON.stringify(scheduleData[u.name]?.days || []), shift_types: JSON.stringify(scheduleData[u.name]?.types || {}) },
        { onConflict: 'user_id,year,month' }
      );
    }
    // 실시간 채널이 모든 유저에게 자동 반영
  }
  toast('sched-toast'); renderCalendar();
}

async function postNotice() {
  const title = val('n-title'), body = val('n-body'); if (!title || !body) return;
  const n = { id: Date.now(), title, body, created_at: new Date().toISOString(), is_unread: true };
  if (!OFFLINE) {
    const { data } = await sb.from('notices').insert({ title, body, created_by: cu.id }).select('*').single();
    if (data) { n.id = data.id; n.created_at = data.created_at; }
    // 실시간 채널이 자동 반영
  } else {
    notices.unshift(n); renderNotices();
  }
  $('n-title').value = ''; $('n-body').value = '';
  toast('notice-toast');
}

// ══════════════════════════════════════════════════
//  Supabase 전체 로드
// ══════════════════════════════════════════════════
async function loadAll() {
  const [uRes, sRes, nRes, fRes, cRes] = await Promise.all([
    sb.from('app_users').select('*'),
    sb.from('schedules').select('*,app_users(name)').eq('year', curY).eq('month', curM + 1),
    sb.from('notices').select('*').order('created_at', { ascending: false }),
    sb.from('feed_posts').select('*,app_users(name)').order('created_at', { ascending: false }),
    sb.from('shift_comments').select('*,app_users(name)').eq('year', curY).eq('month', curM + 1),
  ]);
  allMembers = uRes.data || [];
  scheduleData = {};
  (sRes.data || []).forEach(row => {
    if (row.app_users?.name) scheduleData[row.app_users.name] = {
      days:  JSON.parse(row.work_days   || '[]'),
      types: JSON.parse(row.shift_types || '{}')
    };
  });
  notices   = (nRes.data || []).map(n => ({ ...n, is_unread: true }));
  feedPosts = (fRes.data || []).map(p => ({ ...p, author_name: p.app_users?.name }));
  shiftComments = {};
  (cRes.data || []).forEach(c => {
    const key = `${c.year}-${c.month}-${c.day}`;
    if (!shiftComments[key]) shiftComments[key] = [];
    if (!shiftComments[key].find(x => x.id === c.id)) {
      shiftComments[key].push({ ...c, author_name: c.app_users?.name });
    }
    if (!commentLikes[c.id]) commentLikes[c.id] = new Set();
  });
}

// ══════════════════════════════════════════════════
//  오프라인 테스트 데이터
// ══════════════════════════════════════════════════
function initOfflineData() {
  allMembers = [
    { id:1, name:'김동권', phone:'0932', birth:'890726', role:'admin',    status:'approved', memo:'', created_at:'2025-01-01' },
    { id:2, name:'이미영', phone:'1234', birth:'920314', role:'employee', status:'approved', memo:'', created_at:'2025-01-01' },
    { id:3, name:'박지훈', phone:'5678', birth:'881120', role:'employee', status:'approved', memo:'', created_at:'2025-01-01' },
    { id:4, name:'최수연', phone:'9012', birth:'950808', role:'employee', status:'approved', memo:'', created_at:'2025-01-01' },
    { id:5, name:'홍길동', phone:'0000', birth:'260101', role:'employee', status:'pending',  memo:'', created_at:'2025-04-20' },
  ];
  scheduleData = {
    '이미영': { days:[2,6,10,14,18,22,26], types:{2:'주간',6:'야간',10:'당직'} },
    '박지훈': { days:[1,5,9,13,17,21,25], types:{} },
    '최수연': { days:[4,8,12,16,20,24,28], types:{4:'주간'} },
  };
  notices = [
    { id:1, title:'5월 근무표 등록 완료', body:'5월 근무표가 등록되었습니다. 앱 캘린더에서 확인하세요.', created_at:'2025-04-15', is_unread:true },
    { id:2, title:'4월 워크샵 안내', body:'4월 25일(금) 오후 2시 전체 워크샵이 진행됩니다.', created_at:'2025-04-10', is_unread:false },
  ];
  feedPosts = [];
  shiftComments = {};
  commentLikes  = {};
}

// ══════════════════════════════════════════════════
//  유틸
// ══════════════════════════════════════════════════
function $(id)  { return document.getElementById(id); }
function val(id){ return ($(id)?.value || '').trim(); }
function showErr(el, msg) { el.textContent = msg; el.style.display = 'block'; }
function hide(id) { $(id).style.display = 'none'; }
function showScreen(id) { document.querySelectorAll('.screen').forEach(s => s.classList.remove('active')); $(id).classList.add('active'); }
function toast(id) { const e = $(id); if (!e) return; e.style.display = 'block'; setTimeout(() => e.style.display = 'none', 3000); }
function showToastMsg(msg) {
  let el = $('global-toast');
  if (!el) { el = document.createElement('div'); el.id = 'global-toast'; el.style.cssText = 'position:fixed;bottom:100px;left:50%;transform:translateX(-50%);background:#1a1a18;color:#fff;padding:10px 20px;border-radius:20px;font-size:13px;z-index:999;opacity:0;transition:opacity .2s'; document.body.appendChild(el); }
  el.textContent = msg; el.style.opacity = '1';
  setTimeout(() => el.style.opacity = '0', 2000);
}
function escHtml(s) { return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function fmtDate(s) { if (!s) return ''; try { const d = new Date(s); return `${d.getFullYear()}.${String(d.getMonth()+1).padStart(2,'0')}.${String(d.getDate()).padStart(2,'0')}`; } catch { return ''; } }
