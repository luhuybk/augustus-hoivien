/* Các màn hình. Mỗi hàm trả về chuỗi HTML, app.js gắn vào #view và lo
   phần bấm nút. Tách ra vậy để sửa giao diện không đụng vào luồng.     */

const esc = s => String(s == null ? '' : s)
  .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

const tien = n => Number(n || 0).toLocaleString('vi-VN') + 'đ';
/* 2.340.000 → "2,3tr" cho chỗ chật. */
const tienGon = n => {
  n = Number(n || 0);
  if (n >= 1e6) return (Math.round(n / 1e5) / 10).toLocaleString('vi-VN') + 'tr';
  if (n >= 1e3) return Math.round(n / 1e3) + 'k';
  return String(n);
};
/* 1000000 → "1.000.000" cho ô nhập tiền; 0 thì để trống cho hiện chữ gợi ý. */
const soTien = n => Number(n) ? Number(n).toLocaleString('vi-VN') : '';
/* Tên món kèm tên sản phẩm cụ thể: "Sản phẩm A – 12% · Wax Reuzel". */
const tenMon = i => i.name + (i.detail ? ' · ' + i.detail : '');
/* Phút trong ngày → "09:30". */
const hm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const THU = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const thuCua = d => THU[new Date(d + 'T00:00:00').getDay()];
/* Số người đi cùng tính chung hoá đơn. */
const soBan = v => Math.max(0, ...(v.items || []).map(i => i.guest || 0));
const ngay = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '';
const ngayNgan = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '';

/* Số lượng trà bánh: 2 · 0,5 · 1.200. docSo đọc ngược lại chữ người ta gõ (null = không phải số). */
const soLg = n => Number(n || 0).toLocaleString('vi-VN', {maximumFractionDigits: 2});
const soDv = x => soLg(x.qty) + (x.unit ? ' ' + x.unit : '');
const docSo = s => {
  s = String(s == null ? '' : s).replace(/\s/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '');
  s = s.replace(',', '.');
  return /^(\d+\.?\d*|\.\d+)$/.test(s) ? Math.round(Number(s) * 100) / 100 : null;
};
const khoThieu = x => x.state === 'het' || x.state === 'can';

/* Công tắc bật / tắt (khuyến mãi, chương trình quà). */
const congTac = (act, id, on) => `<button type="button" class="sw${on ? ' on' : ''}" data-act="${act}" data-id="${id}" data-on="${on ? 1 : 0}"
  role="switch" aria-checked="${on ? 'true' : 'false'}" title="${on ? 'Đang bật — bấm để tắt' : 'Đang tắt — bấm để bật'}"><i></i><span>${on ? 'Bật' : 'Tắt'}</span></button>`;

/* Cách lặp của một việc, đọc thành câu: "Hằng tuần: T3 · sáng". */
const lapNgan = r => ({daily: 'hằng ngày', weekly: 'hằng tuần', monthly: 'hằng tháng', every: 'định kỳ'})[r] || '';
const lapText = t => {
  let s = t.repeat === 'once' ? 'Một lần: ' + thuCua(t.start_date) + ' ' + ngay(t.start_date)
    : t.repeat === 'daily' ? 'Hằng ngày'
    : t.repeat === 'weekly' ? 'Hằng tuần: ' + t.days.slice().sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map(i => THU[i]).join(', ')
    : t.repeat === 'monthly' ? 'Hằng tháng: ngày ' + t.days.map(x => x >= 31 ? 'cuối tháng' : x).join(', ')
    : 'Mỗi ' + t.every_n + ' ngày (từ ' + ngayNgan(t.start_date) + ')';
  const buoi = {sang: 'sáng', chieu: 'chiều', toi: 'cuối ngày'}[t.part];
  if (buoi) s += ' · ' + buoi;
  if (t.repeat !== 'once' && t.end_date) s += ' · đến ' + ngay(t.end_date);
  return s;
};

/* Điều kiện khuyến mãi thành danh sách câu (HTML đã thoát) — cho bảng tin
   và màn bán hàng. ten: id dịch vụ → tên. */
const promoConds = (p, ten) => {
  const ra = [];
  ra.push(p.svc && p.svc.length ? 'Chỉ giảm: <b>' + p.svc.map(i => esc(ten[i] || '#' + i)).join(', ') + '</b>' : 'Áp cho mọi dịch vụ được giảm giá');
  if (p.wd && p.wd.length) ra.push('Chỉ ngày: <b>' + p.wd.slice().sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map(i => THU[i]).join(', ') + '</b>');
  if (p.time_from || p.time_to) ra.push('Khung giờ: <b>' + esc(p.time_from || '00:00') + '–' + esc(p.time_to || '24:00') + '</b>');
  if (p.min_total) ra.push('Hoá đơn từ <b>' + tien(p.min_total) + '</b>');
  if (p.new_only) ra.push('Chỉ <b>khách lần đầu</b> đến tiệm');
  if (p.once_per) ra.push('Mỗi khách dùng <b>1 lần</b>');
  String(p.cond_note || '').split('\n').map(x => x.trim()).filter(Boolean)
    .forEach(x => ra.push('⚠ ' + esc(x) + ' <span class="dim">(nhân viên tự kiểm)</span>'));
  ra.push('Không cộng dồn với giảm theo hạng — app tự lấy mức lợi hơn cho khách');
  return ra;
};

/* Chữ đen hay chữ trắng trên nền màu hạng — tuỳ nền sáng hay tối. */
function doSang(hex){
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return 0.5;
  const n = parseInt(m[1], 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}
/* Hạng Đen nền đen thì viền vàng — không thì chìm hẳn vào nền tối. */
const tierStyle = c => `background:${esc(c)};color:${doSang(c) > 0.6 ? '#1b1204' : '#fff'}`
  + (doSang(c) < 0.18 ? ';box-shadow:inset 0 0 0 1.5px var(--acc)' : '');
const tierBadge = (t, lg) => t
  ? `<span class="tier${lg ? ' lg' : ''}" style="${tierStyle(t.color)}">${esc(t.name)}</span>` : '';

const head = (title, back, extra) => `<div class="head">
  ${back ? `<button class="back" data-act="back" aria-label="Quay lại">‹</button>` : ''}
  <h2 class="grow">${title}</h2>${extra || ''}</div>`;

/* Khung báo khi một màn không tải được — nói lý do, có nút thử lại. */
const khungLoi = (msg, back) => `<div class="wrap" style="max-width:520px">
  <div class="card" style="text-align:center;padding:28px 18px;margin-top:8vh">
    <div style="font-size:34px;line-height:1">📡</div>
    <h3 style="margin:10px 0 6px">Chưa mở được màn này</h3>
    <p class="dim" style="margin:0 0 16px">${esc(msg)}</p>
    <button class="btn pri" data-act="reload">↻ Thử lại</button>
    ${back ? '<button class="btn" data-act="back" style="margin-top:8px">‹ Quay lại</button>' : ''}
  </div></div>`;

const kindName = k => k === 'any' ? 'Mọi lượt ghé' : ((App.kinds || {})[k] || k);

/* Đặc quyền lưu dạng chữ, mỗi dòng một điều — tách ra thành danh sách.
   % giảm của hạng là con số app tự trừ khi tính tiền — luôn đứng đầu. */
const perksOf = t => (t && t.disc_pct ? ['Giảm ' + t.disc_pct + '% mỗi lần làm dịch vụ' + (App.tierDisc === false ? ' (đang tạm tắt)' : '')] : [])
  .concat(String((t && t.perks) || '').split('\n')
  .map(x => x.replace(/^[\s\-•*✓]+/, '').trim()).filter(Boolean));

/* "Từ 5 lần cắt hoặc 1tr chi tiêu" — điều kiện lên hạng, đọc thành câu. */
const tierCond = t => {
  const dk = [];
  if (t.min_cuts > 0)  dk.push(t.min_cuts + ' lần cắt');
  if (t.min_spend > 0) dk.push(tienGon(t.min_spend) + ' chi tiêu');
  return dk.length ? 'Từ ' + dk.join(' hoặc ') : 'Hạng khởi điểm';
};

/* 'MM-DD' → '12/10' */
const ngaySinh = bd => bd ? bd.slice(3, 5) + '/' + bd.slice(0, 2) : '';

/* Ba ô chọn ngày / tháng / năm sinh. Năm để trống được — nhiều khách
   ngại nói tuổi, mà tặng quà thì chỉ cần ngày và tháng. */
function oNgaySinh(bd, nam, ten){
  ten = ten || '';
  const d = bd ? Number(bd.slice(3, 5)) : 0, m = bd ? Number(bd.slice(0, 2)) : 0;
  const opt = (n, cur, nhan) => `<option value="${n}"${n === cur ? ' selected' : ''}>${nhan}</option>`;
  let ngay = opt(0, d, 'Ngày'), thang = opt(0, m, 'Tháng');
  for (let i = 1; i <= 31; i++) ngay += opt(i, d, i);
  for (let i = 1; i <= 12; i++) thang += opt(i, m, 'Tháng ' + i);
  return `<div class="grid3 bdrow">
    <select class="inp" name="${ten}day" data-bd="day">${ngay}</select>
    <select class="inp" name="${ten}month" data-bd="month">${thang}</select>
    <input class="inp" name="${ten}year" data-bd="year" inputmode="numeric" maxlength="4" placeholder="Năm (không bắt buộc)" value="${nam || ''}">
  </div>`;
}

/* Xếp dịch vụ theo nhóm A, B, C… (giữ thứ tự trong nhóm). Dịch vụ mang mã
   nhóm đã bị xoá thì vào nhóm cuối "Khác". */
function theoNhom(ds, groups){
  groups = groups && groups.length ? groups : [{code: 'A', name: 'Dịch vụ'}];
  const ra = groups.map(g => [g, []]);
  const khac = [];
  ds.forEach(s => { const o = ra.find(([g]) => g.code === s.grp); (o ? o[1] : khac).push(s); });
  if (khac.length) ra.push([{code: '?', name: 'Khác'}, khac]);
  return ra.filter(([, x]) => x.length);
}

const perkList = (ds, cls) => ds.length
  ? `<ul class="perks${cls ? ' ' + cls : ''}">${ds.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';

/* Bảng các hạng và đặc quyền — dùng ở tab Khách (chủ) và mục Khác (quầy).
   Bấm một hạng thì lọc danh sách khách theo hạng đó. */
function tierPanel(tiers, counts, active, clickable){
  return `<div class="tiercards">${tiers.map(t => {
    const ds = perksOf(t);
    const tag = clickable ? 'button' : 'div';
    return `<${tag} class="tcard${active === t.id ? ' on' : ''}" ${clickable ? `data-act="cf" data-k="tier" data-v="${t.id}"` : ''}
        style="--tc:${esc(t.color)}">
      <div class="row">${tierBadge(t, true)}<span class="grow"></span>
        ${counts && counts[t.id] != null ? `<b class="num">${counts[t.id]}</b><span class="dim">khách</span>` : ''}</div>
      <div class="dim" style="margin:6px 0 2px">${tierCond(t)}</div>
      ${ds.length || t.bday_gift ? perkList(t.bday_gift ? ds.concat('🎂 ' + t.bday_gift + ' (trong tháng sinh nhật)') : ds)
                                 : '<div class="dim" style="font-style:italic">Chưa ghi đặc quyền</div>'}
    </${tag}>`;
  }).join('')}</div>`;
}

/* Khách chấm cảm nhận 1–5. */
const MAT = ['', '😞', '😕', '😐', '🙂', '😍'];
const diemTxt = n => n == null ? '—' : String(n).replace('.', ',');
/* Phút từ lúc mở phiếu: 12' · 1g05. */
const phutTu = t => { const p = Math.max(0, Math.floor((Date.now() / 1000 - t) / 60)); return p < 60 ? p + "'" : Math.floor(p / 60) + 'g' + String(p % 60).padStart(2, '0'); };

const Views = {

  loi(msg, back){ return khungLoi(msg, back); },

  login(shop){
    return `<div class="login">
      <div class="logo">✂︎</div>
      <h1>Hội viên</h1>
      <p class="muted">${esc(shop || '')}</p>
      <form id="loginForm">
        <div class="field"><label>Tên đăng nhập</label>
          <input name="username" autocapitalize="off" autocorrect="off" spellcheck="false"
                 autocomplete="username" required></div>
        <div class="field"><label>Mật khẩu</label>
          <input name="password" type="password" autocomplete="current-password" required></div>
        <button class="btn pri" type="submit">Đăng nhập</button>
      </form>
    </div>`;
  },

  /* ---------------- tra cứu ở quầy ---------------- */

  lookup(st){
    const theoTen = st.mode === 'text';
    return `<div class="wrap">
      ${head('Tra khách', false,
        `<button class="chip" data-act="mode">${theoTen ? 'Tìm theo số' : 'Tìm theo tên'}</button>`)}
      ${this.noticeBar()}
      <form id="searchForm" autocomplete="off">
        <input id="q" class="bigsearch${theoTen ? ' text' : ''}" name="q"
               inputmode="${theoTen ? 'text' : 'numeric'}" ${theoTen ? '' : 'maxlength="11"'}
               autocapitalize="off" autocorrect="off" spellcheck="false"
               placeholder="${theoTen ? 'Tên khách' : '4 số cuối'}" value="${esc(st.q || '')}"
               onfocus="this.select()">
      </form>
      <div id="results" style="margin-top:12px">${this.results(st)}</div>
      <button class="btn" data-act="newCus" style="margin-top:12px">+ Khách mới</button>
    </div>`;
  },

  results(st){
    if (st.err) return `<div class="empty">${esc(st.err)}</div>`;
    if (!st.rows) return `<p class="dim" style="text-align:center">
      Gõ 4 số cuối điện thoại của khách. Trùng đuôi số thì chọn đúng tên.</p>`;
    if (!st.rows.length) return `<div class="empty">Không có khách nào khớp “${esc(st.q)}”.<br>
      Khách lần đầu đến thì bấm <b>Khách mới</b> bên dưới.</div>`;
    return `<div class="list">${st.rows.map(r => `
      <button class="item${App.cur.name === 'card' && App.cur.id === r.id ? ' sel' : ''}" data-act="open" data-id="${r.id}">
        <div class="grow"><b>${esc(r.name || '(chưa có tên)')}</b>
          <div class="sub num">${esc(r.phone)} · ${r.cuts} lần cắt${r.last ? ' · ghé ' + ngayNgan(r.last) : ''}</div></div>
        ${r.pending ? `<span class="badge gift">🎁 ${r.pending}</span>` : ''}
        ${tierBadge(r.tier)}
      </button>`).join('')}</div>`;
  },

  newCus(pre){
    return `<div class="wrap">
      ${head('Khách mới', true)}
      <form id="newCusForm" class="card">
        <div class="field"><label>Tên khách</label>
          <input name="name" autocomplete="off" required value="${esc(pre.name || '')}"></div>
        <div class="field"><label>Số điện thoại (đủ 10 số)</label>
          <input name="phone" inputmode="tel" autocomplete="off" required value="${esc(pre.phone || '')}"></div>
        <p class="note">Nên dùng đúng số đã lưu bên KiotViet — đối soát cuối tuần khớp theo số điện thoại.</p>
        <button class="btn pri" type="submit">Tạo và mở thẻ khách</button>
      </form>
    </div>`;
  },

  /* ---------------- thẻ khách ---------------- */

  card(d, ui){
    const c = d.customer, s = d.stats, t = d.tier.tier, nx = d.tier.next;
    const owner = API.isOwner();
    const mau = t ? t.color : '#555';

    let hang = '';
    if (nx){
      const can = [];
      if (nx.need_cuts != null)  can.push(`<b>${nx.need_cuts}</b> lần cắt`);
      if (nx.need_spend != null) can.push(`<b>${tien(nx.need_spend)}</b>`);
      hang = `<div class="bar"><i style="width:${Math.round(nx.progress * 100)}%;background:${esc(nx.tier.color)}"></i></div>
        <div class="dim">Còn ${can.join(' hoặc ')} nữa lên ${tierBadge(nx.tier)}</div>`;
    } else if (t){
      hang = `<div class="dim" style="margin-top:8px">Hạng cao nhất 👑</div>`;
    }

    const pending = [];
    d.rewards.forEach(p => p.pending.forEach(e => pending.push(Object.assign({pid: p.program_id, pname: p.name}, e))));
    const moi = new Set((ui.justGot || []).map(e => e.program_id + '|' + e.seq));

    /* Đặc quyền hạng hiện tại, và hạng kế tiếp có THÊM gì — để quầy nói
       được với khách "cắt thêm 2 lần nữa là anh được giảm 10%". */
    const dqNay = perksOf(t).concat(t && t.bday_gift ? ['🎂 ' + t.bday_gift + ' (trong tháng sinh nhật)'] : []);
    const dqSau = nx ? perksOf(nx.tier).concat(nx.tier.bday_gift ? ['🎂 ' + nx.tier.bday_gift + ' (trong tháng sinh nhật)'] : [])
                         .filter(x => !dqNay.includes(x)) : [];
    const bd = d.bday || {};
    const dacQuyen = `<div class="card">
        <h3>Đặc quyền ${t ? 'hạng ' + esc(t.name) : ''}</h3>
        ${dqNay.length ? perkList(dqNay) : `<div class="dim">${t ? 'Hạng này chưa có đặc quyền nào.' : 'Khách chưa lên hạng — chưa được giảm giá.'}</div>`}
        ${dqSau.length ? `<div class="dim" style="margin-top:10px">Lên ${tierBadge(nx.tier)} có thêm:</div>${perkList(dqSau, 'next')}` : ''}
      </div>`;

    return `<div class="wrap cq">
      ${head('Thẻ khách', true)}
      <div class="cardgrid"><div>

      <div class="card">
        <div class="hero">
          <div class="ava" style="${tierStyle(mau)}">${esc((c.name || '?').trim().slice(0, 1).toUpperCase())}</div>
          <div class="grow">
            <div class="nm">${esc(c.name || '(chưa có tên)')}</div>
            <div class="dim num">${esc(c.phone)}${c.kv_code ? ' · ' + esc(c.kv_code) : ''}
              ${bd.birthday ? ` · <span class="${bd.this_month ? 'sn-nay' : ''}">🎂 ${ngaySinh(bd.birthday)}${bd.year ? '/' + bd.year : ''}${bd.days === 0 ? ' — hôm nay!' : bd.days <= 7 ? ' — còn ' + bd.days + ' ngày' : ''}</span>` : ''}</div>
          </div>
          ${t ? tierBadge(t, true) : '<span class="badge">Chưa có hạng</span>'}
        </div>
        <div class="dim" style="margin-top:10px">${s.cuts} lần cắt · ${s.visits} lượt ghé · đã chi ${tien(s.spend)}
          ${s.last ? ' · gần nhất ' + ngay(s.last) : ''}</div>
        ${this.thoQuen(d.barbers, s.visits)}
        ${hang}
        ${c.note && owner ? `<p class="note" style="margin:10px 0 0;white-space:pre-line">📝 ${esc(c.note)}</p>` : ''}
      </div>

      ${bd.eligible && !bd.birthday ? `<div class="card bdask" id="bdBox">
        <h3>🎂 Hỏi ngày sinh của khách</h3>
        <p class="dim" style="margin:0 0 10px">Hạng ${esc(t ? t.name : '')} có quà sinh nhật (${esc(bd.gift)}) — trao trong tháng sinh nhật.</p>
        ${oNgaySinh('', null)}
        <button class="btn pri" data-act="saveBday" style="margin-top:10px">Lưu ngày sinh</button>
      </div>` : ''}

      ${pending.length || bd.pending ? `<div class="giftbox${moi.size ? ' flash' : ''}">
        <h3>🎁 Quà chờ trao (${pending.length + (bd.pending ? 1 : 0)})</h3>
        ${bd.pending ? `<div class="item">
          <div class="grow"><b>🎂 ${esc(bd.gift)}</b>
            <div class="sub">Sinh nhật ${ngaySinh(bd.birthday)} — trao trong tháng ${Number(bd.birthday.slice(0, 2))}</div></div>
          <button class="btn sm pri" data-act="giveBday">Đã trao</button>
        </div>` : ''}
        ${pending.map(e => `<div class="item">
          <div class="grow"><b>${esc(e.gift)}</b>
            <div class="sub">${esc(e.pname)} · đạt ở lượt thứ ${e.total}${moi.has(e.pid + '|' + e.seq) ? ' · <b style="color:var(--gift)">vừa đạt</b>' : ''}</div></div>
          <button class="btn sm pri" data-act="give" data-p="${e.pid}" data-s="${e.seq}">Đã trao</button>
        </div>`).join('')}
      </div>` : ''}

      ${dacQuyen}

      ${d.rewards.length ? `<div class="card">${d.rewards.map(p => this.progress(p)).join('<div style="height:14px"></div>')}</div>` : ''}

      </div><div>

      <button class="btn pri" data-act="sellFor" style="margin-bottom:12px">💳 Tính tiền cho khách này</button>

      <div class="card">
        <h3>Hoá đơn ${owner ? '' : 'gần đây'}</h3>
        ${d.visits.length ? `<div class="list">${d.visits.map(v => this.visitRow(v, false)).join('')}</div>`
                          : '<div class="dim">Chưa có lượt nào.</div>'}
        ${owner ? '' : `<p class="dim" style="margin:8px 0 0">Tính tiền nhầm thì mở hoá đơn ở mục Báo cáo, bấm <b>📣 Báo sai</b> — chủ quán sẽ sửa.</p>`}
      </div>

      ${owner ? this.cardOwner(d) : ''}
      </div></div>
    </div>`;
  },

  progress(p){
    const hetHan = p.ended ? ' <span class="badge warn">đã kết thúc</span>' : '';
    /* "Mỗi lần uốn tặng tinh dầu" — một mốc, lặp lại: chấm tròn vô nghĩa. */
    if (p.len === 1){
      return `<b>${esc(p.name)}</b>${hetHan}
        <div class="dim">Mỗi lượt ${esc(kindName(p.kind).toLowerCase())} tặng: ${esc(p.steps[0].gift)} · đã tính ${p.n} lượt</div>`;
    }
    const moc = {};
    p.steps.forEach(s => moc[s.at] = s.gift);
    let dots = '';
    if (p.len <= 20){
      for (let i = 1; i <= p.len; i++)
        dots += `<i class="${i <= p.pos ? 'on' : ''}${moc[i] ? ' g' : ''}" title="${esc(moc[i] || '')}">${moc[i] ? '🎁' : i}</i>`;
    }
    const nx = p.next
      ? `Còn <b>${p.next.need}</b> lần nữa → ${esc(p.next.gift)}`
      : 'Đã nhận đủ các mốc.';
    return `<div class="row"><b class="grow">${esc(p.name)}</b>
        <span class="dim num">${p.cycle > 1 ? 'vòng ' + p.cycle + ' · ' : ''}${p.pos}/${p.len}</span></div>${hetHan}
      ${dots ? `<div class="dots">${dots}</div>` : ''}
      <div class="dim">${nx}</div>`;
  },

  /* "✂︎ Thợ quen: Lạc 12 lần (80%) · Phú 3" — quầy nhìn là biết khách hay
     ngồi ghế ai, để hỏi "hôm nay anh vẫn cắt với Lạc chứ?". */
  thoQuen(ds, tong){
    if (!ds || !ds.length) return '';
    const co = ds.reduce((a, b) => a + b.n, 0) || 1;
    return `<div class="thoquen">✂︎ Thợ quen: ${ds.slice(0, 3).map((b, i) =>
      `<span class="tq${i === 0 ? ' top' : ''}">${esc(b.name)} <b>${b.n}</b>${i === 0 && ds.length > 1 ? ` <i>${Math.round(b.n / co * 100)}%</i>` : ''}</span>`).join('')}
      ${co < tong ? `<span class="dim"> · ${tong - co} lượt chưa ghi thợ</span>` : ''}</div>`;
  },

  visitRow(v, showCustomer){
    const huy = v.void_at !== null && v.void_at !== undefined;
    const src = v.source === 'import' ? 'KiotViet' : '';
    const tra = v.pay_cash && v.pay_transfer ? 'TM + CK' : v.pay_cash ? 'Tiền mặt' : v.pay_transfer ? 'Chuyển khoản' : '';
    return `<div class="item${huy ? ' void' : ''}">
      <div class="grow">
        ${showCustomer ? (v.customer_id
          ? `<button class="link" data-act="open" data-id="${v.customer_id}" style="padding:0">${esc(v.customer_name || '(chưa tên)')}</button>
             <span class="dim num"> ${esc(v.customer_phone || '')}</span><br>`
          : '<span class="dim">Khách lẻ</span><br>') : ''}
        <b>${esc(v.items.map(i => tenMon(i) + (i.qty > 1 ? ' ×' + i.qty : '') + (i.guest ? ' (bạn đi cùng)' : '')).join(', ') || '—')}</b>
        <div class="sub num">${showCustomer ? '' : ngay(v.visit_date) + ' '}${esc(v.visit_time)} · <b>${tien(v.amount)}</b>
          ${v.discount ? ` <span class="dim">(giảm ${tienGon(v.discount)}${v.disc_note ? ' · ' + esc(v.disc_note) : ''})</span>` : ''}
          ${v.tip ? ' · tip ' + tienGon(v.tip) : ''}${tra ? ' · ' + tra : ''}
          ${v.barber_name ? ` · <b class="tho">✂︎ ${esc(v.barber_name)}</b>` : ''}
          ${v.by_name && v.source !== 'import' ? ' · ' + esc(v.by_name) : ''}${src ? ' · ' + src : ''}
          · <span class="dim">${esc(v.code || '')}</span></div>
        ${v.note ? `<div class="sub">📝 ${esc(v.note)}</div>` : ''}
        ${huy ? `<div class="sub" style="color:var(--bad)">Đã huỷ${v.void_by_name ? ' bởi ' + esc(v.void_by_name) : ''}: ${esc(v.void_reason || '')}</div>` : ''}
      </div>
      ${v.mdisc && !huy ? `<span class="badge warn" title="Giảm thêm tay: ${esc(v.mdisc_note || '')}">⚠ giảm tay</span>` : ''}
      ${(v.flags || []).includes('NO_INVOICE') && !huy ? '<span class="badge bad" title="Đối soát không thấy hoá đơn KiotViet nào cùng ngày">không có HĐ</span>' : ''}
      ${(v.flags || []).includes('OFFLINE') ? '<span class="badge" title="Quầy lưu lúc mất mạng, gửi lên sau">📴</span>' : ''}
      ${!huy && v.pay_cash + v.pay_transfer > 0 ? `<button class="link" data-act="printBill" data-id="${v.id}" title="In hoá đơn">🖨</button>` : ''}
      ${v.can_void && (App.barbers || []).length ? `<select class="vbsel" data-vb="${v.id}" title="Đổi thợ">
        <option value="0">— thợ —</option>
        ${App.barbers.map(b => `<option value="${b.id}"${b.id === v.barber_id ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}
      </select>` : ''}
      ${v.can_void ? `<button class="link bad" data-act="void" data-id="${v.id}">Huỷ</button>` : ''}
    </div>`;
  },

  cardOwner(d){
    const c = d.customer, bd = d.bday || {};
    return `${d.bday_given && d.bday_given.length ? `<div class="card"><h3>🎂 Quà sinh nhật đã trao</h3><div class="list">${d.bday_given.map(g => `
      <div class="item"><div class="grow"><b>${esc(g.gift)}</b> <span class="dim">· năm ${g.year}</span>
        <div class="sub">${new Date(g.given_at * 1000).toLocaleString('vi-VN')}${g.by ? ' · ' + esc(g.by) : ''}</div></div>
        <button class="link bad" data-act="ungiveBday" data-year="${g.year}">Hoàn</button></div>`).join('')}</div></div>` : ''}
    <div class="card">
      <h3>Quà đã trao</h3>
      ${d.given && d.given.length ? `<div class="list">${d.given.map(g => `<div class="item">
        <div class="grow"><b>${esc(g.gift)}</b>
          <div class="sub">${esc(g.program)} · lượt ${g.at_count} · ${new Date(g.given_at * 1000).toLocaleString('vi-VN')}${g.by ? ' · ' + esc(g.by) : ''}</div></div>
        <button class="link bad" data-act="ungive" data-id="${g.id}">Hoàn</button></div>`).join('')}</div>`
        : '<div class="dim">Chưa trao quà nào.</div>'}
    </div>
    ${d.aliases && d.aliases.length ? `<div class="card"><h3>Số điện thoại cũ</h3>
      <p class="dim" style="margin:0 0 8px">Hoá đơn KiotViet mang các số này vẫn tính cho khách này; quầy gõ 4 số cuối số cũ vẫn ra.</p>
      <div class="chips" style="flex-wrap:wrap">${d.aliases.map(p => `<span class="chip num">${esc(p)}
        <button class="link bad" data-act="aliasDel" data-phone="${esc(p)}" style="padding:0 0 0 6px">×</button></span>`).join('')}</div></div>` : ''}
    <details class="card" id="mergeBox"${App.ui.mergeOpen ? ' open' : ''}>
      <summary>Gộp khách trùng</summary>
      <p class="dim">Tìm khách kia (tên hoặc số). Mọi lượt ghé, quà đã trao của họ chuyển sang <b>${esc(c.name || 'khách này')}</b>,
        số của họ thành số phụ, rồi họ bị xoá khỏi danh sách.</p>
      <input id="mergeQ" class="inp" placeholder="Tên hoặc số điện thoại khách trùng" autocomplete="off" value="${esc(App.ui.mergeQ || '')}">
      <div id="mergeRes" style="margin-top:10px">${this.mergeResults(App.ui.mergeRows, c.id)}</div>
    </details>
    <details class="card">
      <summary>Sửa thông tin khách</summary>
      <form id="cusEditForm" style="margin-top:12px">
        <div class="field"><label>Tên</label><input name="name" value="${esc(c.name)}"></div>
        <div class="field"><label>Số điện thoại</label><input name="phone" inputmode="tel" value="${esc(c.phone)}"></div>
        <div class="field"><label>Ngày sinh</label>${oNgaySinh(bd.birthday, bd.year, 'bd_')}</div>
        <div class="field"><label>Ghi chú (chỉ chủ quán thấy)</label><textarea name="note">${esc(c.note)}</textarea></div>
        <button class="btn pri" type="submit">Lưu</button>
      </form>
    </details>`;
  },

  mergeResults(rows, selfId){
    if (!rows) return '';
    rows = rows.filter(r => r.id !== selfId);
    if (!rows.length) return '<div class="dim">Không có khách nào khác khớp.</div>';
    return `<div class="list">${rows.map(r => `<div class="item"><div class="grow"><b>${esc(r.name || '(chưa có tên)')}</b>
        <div class="sub num">${esc(r.phone)} · ${r.cuts} lần cắt${r.last ? ' · ghé ' + ngay(r.last) : ''}</div></div>
        ${tierBadge(r.tier)}
        <button class="btn sm" data-act="merge" data-id="${r.id}">Gộp vào đây</button></div>`).join('')}</div>`;
  },

  /* ---------------- bán hàng ---------------- */

  /* Một màn: khách → thợ → dịch vụ → trả tiền. Máy tính thì hai cột:
     trái chọn, phải là hoá đơn đang lập. */
  pos(st, data, q){
    const owner = API.isOwner();
    if (st.done) return this.posDone(st);
    const cfgQt = data.steps && data.steps.on && data.steps.steps.length ? data.steps : null;
    const sv = data.services || [];
    const coTho = (data.barbers || []).length > 0;
    const can = this.posMissing(st, data, q);

    const khach = st.cus && st.cus.offline
      ? `<div class="poscus"><div class="grow"><b>${esc(st.cus.name || '(chưa có tên)')}</b>
           <div class="sub num">${esc(st.cus.phone)}</div>
           <div class="sub" style="color:var(--warn)">📴 Mất mạng nên chưa tra được hạng — hoá đơn này chưa giảm theo hạng. Gửi lên sẽ tự khớp khách cũ.</div></div>
           <button class="chip" data-act="posCusClear">Đổi</button></div>`
      : st.cus ? (st.cus.walkin
      ? `<div class="poscus"><div class="grow"><b>Khách lẻ</b><div class="sub">Không tích hạng, không giảm theo hạng</div></div>
           <button class="chip" data-act="posCusClear">Đổi</button></div>`
      : `<div class="poscus"><div class="grow"><b>${esc(st.cus.name || '(chưa có tên)')}</b> ${tierBadge(st.cus.tier)}
           <div class="sub num">${esc(st.cus.phone)} · ${st.cus.cuts} lần cắt${st.cus.tier && st.cus.tier.disc_pct ? (App.tierDisc === false ? ' · <span style="color:var(--warn)">giảm theo hạng đang tắt</span>' : ` · <b style="color:var(--ok)">giảm ${st.cus.tier.disc_pct}%</b>`) : ''}</div></div>
           <button class="chip" data-act="open" data-id="${st.cus.id}">Thẻ</button>
           <button class="chip" data-act="posCusClear">Đổi</button></div>
         ${st.cus.gifts && st.cus.gifts.length ? `<div class="giftbox" style="margin:10px 0 0;padding:10px 12px">
           <b style="color:var(--gift)">🎁 Khách có quà chờ trao:</b> ${esc(st.cus.gifts.join(' · '))}
           <div class="dim">Trao xong bấm “Đã trao” ở thẻ khách.</div></div>` : ''}`)
      : st.newCus ? `<form id="posNewCus" class="grid2" autocomplete="off">
           <input class="inp" name="phone" inputmode="tel" placeholder="Số điện thoại (10 số)" value="${esc(st.newPhone || '')}" required>
           <input class="inp" name="name" placeholder="Tên khách" value="${esc(st.newName || '')}" required>
           <button class="btn sm pri" type="submit">Tạo khách</button>
           <button class="btn sm" type="button" data-act="posNewCus">Thôi</button></form>`
      : `<input id="posQ" class="inp posq" placeholder="4 số cuối điện thoại hoặc tên khách   ( / )" value="${esc(st.q || '')}"
               autocomplete="off" inputmode="${/[^\d\s]/.test(st.q || '') ? 'text' : 'numeric'}">
         <div id="posRes">${this.posResults(st)}</div>
         <div class="row" style="margin-top:8px;gap:8px">
           <button class="btn sm" data-act="posNewCus">+ Khách mới</button>
           <button class="btn sm" data-act="posWalkin">Khách lẻ (không lấy số)</button></div>`;

    const dongMon = (l, i) => {
      const s = sv.find(x => x.id === l.sid);
      if (!s) return '';
      const r = q.lines[i] || {};
      const sp = s.kind === 'product';
      const dsTen = ((data.product_names || {})[s.id] || []);
      return `<div class="pline${l.mdOpen ? ' md' : ''}">
        <div class="grow"><b>${esc(s.name)}</b>
          ${sp ? `<input class="inp pdetail" id="posDt${i}" data-pdetail="${i}" list="pn${s.id}" autocomplete="off"
                   placeholder="Tên sản phẩm (bắt buộc) — vd. Wax Reuzel" value="${esc(l.detail || '')}">
                 <datalist id="pn${s.id}">${dsTen.map(x => `<option value="${esc(x.name)}">${x.price ? tien(x.price) : ''}</option>`).join('')}</datalist>` : ''}
          <div class="sub num">${s.price ? tien(s.price) : `<input class="inp pprice" data-pprice="${i}" data-money inputmode="numeric" placeholder="Nhập giá" value="${soTien(l.price)}">`}
            <span id="pdisc${i}" style="color:var(--${l.mdOpen ? 'warn' : 'ok'})">${r.disc ? ' · −' + tienGon(r.disc) : ''}</span>
            ${l.mdOpen ? '' : `<button class="link mdbtn" data-act="posMd" data-i="${i}">+ giảm thêm</button>`}</div></div>
        <div class="qty"><button data-act="posQty" data-i="${i}" data-d="-1" aria-label="Bớt">−</button><b class="num">${l.qty}</b>
          <button data-act="posQty" data-i="${i}" data-d="1" aria-label="Thêm">+</button></div>
        <b class="num" id="pnet${i}" style="min-width:76px;text-align:right">${r.net != null ? tien(r.net) : ''}</b>
        ${l.mdOpen ? `<div class="mdrow"><span>⚠ Giảm thêm</span>
            <input class="inp mini" id="posMd${i}" data-pmd="${i}" data-money inputmode="numeric" placeholder="số tiền" value="${App.mdKhong(l) ? '0' : soTien(l.mdisc)}">
            <button class="link bad" data-act="posMd" data-i="${i}" title="Bỏ giảm thêm" aria-label="Bỏ giảm thêm">✕</button>
            <span class="dim" id="pmdh${i}">${this.mdHint(l)}</span></div>` : this.mdGoi(l, i, r, data)}
      </div>`;
    };
    /* Khách dẫn bạn đi cùng: mỗi người một nhóm món, bấm tên nhóm để chọn
       nhóm đang thêm món vào; bạn đi cùng chọn được thợ riêng. */
    const soNguoi = st.guests || 0;
    const tenChinh = st.cus ? (st.cus.walkin ? 'Khách lẻ' : st.cus.name || 'Khách') : 'Khách chính';
    const nhomMon = g => st.lines.map((l, i) => (l.guest || 0) === g ? dongMon(l, i) : '').join('');
    const lines = !soNguoi ? nhomMon(0) : [0].concat(Array.from({length: soNguoi}, (_, k) => k + 1)).map(g => `
      <div class="pgroup${st.target === g ? ' on' : ''}">
        <div class="pghead"><button class="pgname" data-act="posTarget" data-g="${g}">${g ? '👥 Bạn đi cùng ' + g : '👤 ' + esc(tenChinh)}
          ${st.target === g ? '<span class="dim">· đang thêm món vào đây</span>' : '<span class="dim">· bấm để thêm món</span>'}</button>
          ${g && (data.barbers || []).length ? `<select class="inp mini" data-gb="${g}" title="Thợ làm cho người này">
              <option value="0">✂︎ cùng thợ</option>${data.barbers.map(b => `<option value="${b.id}"${(st.gBarber || {})[g] === b.id ? ' selected' : ''}>✂︎ ${esc(b.name)}</option>`).join('')}</select>
            <button class="x" data-act="posGuestDel" data-g="${g}" aria-label="Bỏ người đi cùng">×</button>` : ''}</div>
        ${nhomMon(g) || '<div class="dim" style="padding:6px 0">Chưa có món — bấm dịch vụ bên ' + (window.innerWidth >= 900 ? 'trái' : 'trên') + '.</div>'}
      </div>`).join('');

    const tongTra = q.total + st.tipN;
    const tra = st.pay === 'cash' ? `<div class="grid2" style="margin-top:10px">
          <div class="field" style="margin:0"><label>Khách đưa</label>
            <input class="inp" id="posGiven" data-money inputmode="numeric" value="${soTien(st.given)}" placeholder="${soTien(tongTra)}"></div>
          <div class="field" style="margin:0"><label>Trả lại khách</label>
            <div class="change num" id="posChange">${this.posChange(st, tongTra)}</div></div></div>
          <div class="chips" style="margin:8px 0 0">${[tongTra, 200000, 500000, 1000000].filter((v, i, a) => v >= tongTra && a.indexOf(v) === i)
            .map(v => `<button class="chip" data-act="posGivenSet" data-v="${v}">${v === tongTra ? 'Vừa đủ' : tienGon(v)}</button>`).join('')}</div>`
      : st.pay === 'mix' ? `<div class="grid2" style="margin-top:10px">
          <div class="field" style="margin:0"><label>Phần tiền mặt</label>
            <input class="inp" id="posCashPart" data-money inputmode="numeric" value="${soTien(st.cashPart)}"></div>
          <div class="field" style="margin:0"><label>Phần chuyển khoản</label>
            <div class="change num" id="posCkPart">${tien(Math.max(0, tongTra - st.cashPartN))}</div></div></div>` : '';

    return `<div class="wrap poswrap">
      ${head('Bán hàng', false, owner ? `<input type="date" id="posDate" class="inp" style="width:auto;padding:8px" value="${esc(st.ngayBu || App.today)}" max="${esc(App.today)}" title="Chủ quán ghi bù ngày cũ được">` : '')}
      <div id="qbar">${this.queueBar(App.queue, App.qOpen)}</div>
      ${this.noticeBar()}
      <div id="ketbar">${this.ketBanner()}</div>
      <div id="tixbar">${this.posTix(App.tix, st)}</div>
      ${st.booking ? `<p class="note" style="margin-top:-4px">📅 Tính tiền cho lịch hẹn ${esc(st.bookingLabel || '')} — thanh toán xong lịch tự đánh dấu "đã tính tiền".</p>`
                   : this.posBookings(data.bookings, data.barbers || [])}
      <div class="posgrid"><div>
        <div class="card"><h3>1 · Khách</h3>${khach}</div>
        <div class="card"><h3>2 · Thợ${coTho && !owner ? '' : ' <span class="dim" style="font-weight:400">(không bắt buộc với chủ)</span>'}</h3>
          ${coTho ? `<div class="chips" style="flex-wrap:wrap;margin:0">${data.barbers.map(b => `
            <button class="chip big${st.barber === b.id ? ' on' : ''}" data-act="posBarber" data-id="${b.id}">✂︎ ${esc(b.name)}${st.cus && st.cus.last_barber_id === b.id ? ' <span style="opacity:.7">· lần trước</span>' : ''}</button>`).join('')}</div>`
            : '<div class="dim">Chưa khai thợ — chủ quán thêm ở Thiết lập → Thợ cắt.</div>'}</div>
        <div class="card"><h3>3 · Dịch vụ</h3>
          ${sv.length ? theoNhom(sv.filter(s => s.active), data.groups).map(([g, ds]) => `
            <div class="grphead"><b>${esc(g.code)}</b> ${esc(g.name)}</div>
            <div class="svcs">${ds.map(s => {
              const n = st.lines.filter(l => l.sid === s.id).reduce((a, l) => a + l.qty, 0);
              return `<button class="svc${n ? ' on' : ''}${s.kind === 'cut' ? ' cut' : ''}" data-act="posAdd" data-id="${s.id}"${s.note ? ` data-tip="${esc(s.note)}"` : ''}>
                <b>${esc(s.name)}${s.note ? ' <i class="ti">i</i>' : ''}</b><span>${s.price ? tien(s.price) : 'nhập giá'}${n ? ` · <b style="display:inline">×${n}</b>` : ''}</span></button>`;
            }).join('')}</div>`).join('') : '<div class="dim">Chưa có dịch vụ nào. Chủ quán thêm ở Thiết lập → Dịch vụ.</div>'}
        </div>
        ${cfgQt ? this.posSteps(st, cfgQt) : ''}
      </div><div class="posright">
        <div class="card bill">
          <h3>Hoá đơn</h3>
          ${st.lines.length || soNguoi ? lines : `<div class="dim" style="padding:8px 0">Bấm dịch vụ bên ${window.innerWidth >= 900 ? 'trái' : 'trên'} để thêm vào hoá đơn.</div>`}
          ${st.cus ? `<button class="link" data-act="posGuestAdd" style="padding:8px 0 0">+ Người đi cùng (bạn của khách, tính chung hoá đơn)</button>
            ${soNguoi ? '<div class="dim" style="font-size:12.5px">Món của bạn đi cùng không tính vào hạng / mốc quà của khách chính và không giảm theo hạng.</div>' : ''}` : ''}
          ${(data.promos || []).length ? this.posPromo(st, data) : ''}
          <div class="sum">
            <div class="row"><span class="grow">Tổng tiền hàng</span><span class="num" id="posSub">${tien(q.subtotal)}</span></div>
            <div class="row" id="posDiscRow" style="color:var(--ok)${q.discount - q.mdisc ? '' : ';display:none'}"><span class="grow" id="posDiscNote">Giảm · ${esc(q.note)}</span><span class="num" id="posDiscAmt">−${tien(q.discount - q.mdisc)}</span></div>
            ${st.lines.some(l => l.mdOpen && !App.mdKhong(l)) ? `<div class="row" style="color:var(--warn)"><span class="grow">⚠ Giảm thêm tay</span><span class="num" id="posMdAmt">−${tien(q.mdisc)}</span></div>
              <input class="inp mdreason" id="posMdReason" placeholder="Lý do giảm thêm (bắt buộc) — chủ xem lại lúc chốt ca" value="${esc(st.mdReason || '')}">` : ''}
            <div class="row"><span class="grow">Tip cho thợ <span class="dim">(trả thợ ngay trong ngày)</span></span>
              <input class="inp mini" id="posTip" data-money inputmode="numeric" value="${soTien(st.tip)}" placeholder="0"></div>
            <div class="row total"><span class="grow">Khách trả</span><b class="num" id="posTotal">${tien(tongTra)}</b></div>
          </div>
          <div class="paybtns">
            ${[['cash', '💵 Tiền mặt'], ['transfer', '🏦 Chuyển khoản'], ['mix', 'Cả hai']].map(([k, n]) =>
              `<button class="chip big${st.pay === k ? ' on' : ''}" data-act="posPay" data-k="${k}">${n}</button>`).join('')}
          </div>
          ${tra}
          <input class="inp" id="posNote" placeholder="Ghi chú (không bắt buộc)" value="${esc(st.note || '')}" style="margin-top:10px">
          <p class="dim" id="posWarn" style="margin:10px 0 0;color:var(--warn)${can ? '' : ';display:none'}">${esc(can)}</p>
          <button class="btn pri" data-act="posCheckout" style="margin-top:12px" ${can ? 'disabled' : ''}>Thanh toán ${tien(tongTra)}</button>
          ${App.tixHas(st) ? `<button class="btn" data-act="posNext" style="margin-top:8px">+ Khách khác vào — mở phiếu mới <span class="dim" style="font-weight:400">(phiếu này giữ nguyên)</span></button>` : ''}
          ${st.cancelAsk ? `<div class="cancelbox"><b>Huỷ phiếu này?</b> Phiếu đã có dịch vụ — ghi lý do, chủ quán xem lại trong Sổ ngày.
              <input class="inp" id="posCancelWhy" placeholder="vd. khách đổi ý về, mở nhầm phiếu" autocomplete="off">
              <div class="row" style="gap:8px;margin-top:8px"><button class="btn sm bad" data-act="posCancelGo">Huỷ phiếu</button>
                <button class="btn sm" data-act="posCancel">Thôi</button></div></div>`
            : App.tixHas(st) ? `<button class="link" data-act="posCancel" style="margin-top:8px">Huỷ phiếu này</button>` : ''}
        </div>
      </div></div>
    </div>`;
  },

  mdHint(l){ return App.mdKhong(l) ? 'giữ nguyên giá, không giảm gì' : 'không giảm theo hạng nữa'; },

  /* Nút giảm nhanh dưới một món: mức giảm + lý do quầy hay dùng nhất 30 ngày
     qua (máy chủ đếm), và "Không giảm" khi món đang được giảm theo hạng. */
  mdGoi(l, i, r, data){
    const goi = (data.mdisc_quick || []).filter(x => x.sid === l.sid);
    const nut = goi.map(x => `<button class="chip xs md" data-act="posMdQ" data-i="${i}" data-v="${x.amt * l.qty}" data-r="${esc(x.note)}"
        title="Giảm ${tien(x.amt * l.qty)} — ${esc(x.note)}"><b>−${tienGon(x.amt * l.qty)}</b> ${esc(x.note)}</button>`);
    if (r.disc) nut.push(`<button class="chip xs" data-act="posMdQ" data-i="${i}" data-v="0" title="Giữ nguyên giá món này, không giảm theo hạng / khuyến mãi">Không giảm</button>`);
    return nut.length ? `<div class="mdgoi">${nut.join('')}</div>` : '';
  },

  /* Còn thiếu gì thì nút Thanh toán mờ, và nói rõ thiếu gì. */
  posMissing(st, data, q){
    if (!st.cus) return 'Chọn khách (hoặc bấm Khách lẻ).';
    if (!st.lines.length) return 'Chọn dịch vụ.';
    if (!API.isOwner() && (data.barbers || []).length && !st.barber) return 'Chọn thợ.';
    const sv = data.services || [];
    for (const l of st.lines){
      const s = sv.find(x => x.id === l.sid);
      if (s && s.kind === 'product' && !String(l.detail || '').trim()) return 'Ghi tên sản phẩm cho dòng ' + s.name + '.';
      if (s && !s.price && !(l.price >= 1000)) return 'Nhập giá cho ' + s.name + '.';
    }
    if (q.mdisc > 0 && String(st.mdReason || '').trim().length < 3) return 'Ghi lý do giảm thêm.';
    const qt = this.posStepsLeft(st, data);
    if (qt) return qt;
    if (!st.pay) return 'Chọn cách khách trả tiền.';
    const tong = q.total + st.tipN;
    if (st.pay === 'mix' && !(st.cashPartN > 0 && st.cashPartN < tong)) return 'Nhập phần tiền mặt (nhỏ hơn tổng).';
    if (st.pay === 'cash' && st.givenN && st.givenN < tong) return 'Khách đưa chưa đủ.';
    return '';
  },

  posChange(st, tong){
    if (!st.givenN) return '—';
    return st.givenN >= tong ? tien(st.givenN - tong) : '<span style="color:var(--bad)">thiếu ' + tien(tong - st.givenN) + '</span>';
  },

  posResults(st){
    if (st.err) return `<div class="dim" style="margin-top:8px">${esc(st.err)}${navigator.onLine === false || /mạng/.test(st.err)
      ? '<br>📴 Mất mạng không tra được khách: bấm <b>+ Khách mới</b>, nhập đủ SĐT + tên — gửi lên sẽ tự khớp khách cũ.' : ''}</div>`;
    if (!st.rows) return '';
    if (!st.rows.length) return `<div class="dim" style="margin-top:8px">Không có khách nào khớp. Khách lần đầu thì bấm <b>Khách mới</b>.</div>`;
    return `<div class="list" style="margin-top:8px">${st.rows.map(r => `
      <button class="item" data-act="posPick" data-id="${r.id}">
        <div class="grow"><b>${esc(r.name || '(chưa có tên)')}</b>
          <div class="sub num">${esc(r.phone)} · ${r.cuts} lần cắt${r.last ? ' · ghé ' + ngayNgan(r.last) : ''}</div></div>
        ${r.pending ? `<span class="badge gift">🎁 ${r.pending}</span>` : ''}
        ${tierBadge(r.tier)}
      </button>`).join('')}</div>`;
  },

  posDone(st){
    const r = st.done, v = r.bill;
    if (r.offline) return `<div class="wrap" style="max-width:560px">
      <div id="tixbar">${this.posTix(App.tix, st)}</div>
      <div class="card done">
        <div class="tick" style="background:var(--warn)">⏳</div>
        <h2 style="text-align:center">Đã thu ${tien(r.total)}</h2>
        <p class="dim" style="text-align:center;margin:4px 0 14px">${esc(r.label)} · ${r.cash && r.transfer ? `Tiền mặt ${tien(r.cash)} + chuyển khoản ${tien(r.transfer)}` : r.cash ? 'Tiền mặt' : 'Chuyển khoản'}
          ${st.change ? `<br><b style="color:var(--acc);font-size:16px">Trả lại khách ${tien(st.change)}</b>` : ''}</p>
        <div class="note" style="color:var(--tx)">📴 <b>Đang mất mạng</b> — hoá đơn đã lưu trên máy này và sẽ tự gửi khi có mạng.
          Đừng đóng trình duyệt ở chế độ ẩn danh / đừng xoá dữ liệu trình duyệt. Quà và mốc của khách sẽ cập nhật sau khi gửi.</div>
        ${r.tip ? `<div class="note" style="font-size:14px;color:var(--tx)">💵 Lấy <b>${tien(r.tip)}</b> tiền mặt trong tủ đưa tip cho <b>${esc(r.barber_name || 'thợ')}</b>.</div>` : ''}
        <button class="btn pri" data-act="posNext" style="margin-top:10px">+ Hoá đơn mới</button>
      </div>
    </div>`;
    const tra = v.pay_cash && v.pay_transfer ? `Tiền mặt ${tien(v.pay_cash)} + chuyển khoản ${tien(v.pay_transfer)}`
      : v.pay_cash ? 'Tiền mặt' : 'Chuyển khoản';
    return `<div class="wrap" style="max-width:560px">
      <div id="tixbar">${this.posTix(App.tix, st)}</div>
      <div class="card done">
        <div class="tick">✓</div>
        <h2 style="text-align:center">Đã thanh toán ${tien(v.amount + v.tip)}</h2>
        <p class="dim" style="text-align:center;margin:4px 0 14px">${esc(v.code)} · ${esc(v.customer_name || 'Khách lẻ')} · ${tra}
          ${st.change ? `<br><b style="color:var(--acc);font-size:16px">Trả lại khách ${tien(st.change)}</b>` : ''}</p>
        ${v.tip ? `<div class="note" style="font-size:14px;color:var(--tx)">💵 Lấy <b>${tien(v.tip)}</b> tiền mặt trong tủ đưa tip cho
          <b>${esc(v.barber_name || 'thợ')}</b> — tip trả trong ngày, chốt ca đã tự trừ khoản này.</div>` : ''}
        ${r.new_rewards && r.new_rewards.length ? `<div class="giftbox flash"><h3>🎁 Khách vừa đạt quà</h3>
          ${r.new_rewards.map(e => `<div><b>${esc(e.gift)}</b> <span class="dim">· ${esc(e.program)}</span></div>`).join('')}
          <div class="dim" style="margin-top:6px">Trao quà rồi bấm “Đã trao” trong thẻ khách.</div></div>` : ''}
        ${!(r.new_rewards && r.new_rewards.length) && r.pending ? `<div class="giftbox"><b style="color:var(--gift)">🎁 Khách còn ${r.pending} phần quà chờ trao</b></div>` : ''}
        <div class="grid2">
          <button class="btn" data-act="printBill" data-id="${v.id}">🖨 In hoá đơn</button>
          ${v.customer_id ? `<button class="btn" data-act="open" data-id="${v.customer_id}">Mở thẻ khách</button>` : '<span></span>'}
        </div>
        <button class="btn pri" data-act="posNext" style="margin-top:10px">+ Hoá đơn mới</button>
      </div>
    </div>`;
  },

  /* Thanh phiếu: các khách đang trong tiệm, bấm để chuyển qua lại. */
  posTix(tix, cur){
    const ds = tix.filter(t => App.tixHas(t) && t !== cur);
    if (!ds.length && !(cur && !cur.done && App.tixHas(cur))) return '';
    const cfg = App.posData.steps && App.posData.steps.on ? App.posData.steps.steps : [];
    const thoTen = id => ((App.posData.barbers || []).find(b => b.id === id) || {}).name || '';
    const chip = t => {
      const xong = cfg.filter(s => (t.steps || {})[s.id]).length;
      const luc = t.ngayBu || App.iso(new Date(t.opened_at * 1000)), cu = luc < App.today;
      return `<button class="tix${t === cur ? ' on' : ''}" data-act="tixGo" data-ref="${esc(t.ref)}">
        <b>${esc(App.tixLabel(t))}</b>
        <span>${t.barber ? '✂︎ ' + esc(thoTen(t.barber)) + ' · ' : ''}<span class="num"${cu ? ' style="color:var(--warn)"' : ''}>${t.ngayBu ? 'ghi ngày ' + ngayNgan(luc) : cu ? 'từ ' + ngayNgan(luc) : '⏱ ' + phutTu(t.opened_at)}</span>${cfg.length ? ` · ${xong === cfg.length ? '✓' : '☐'} ${xong}/${cfg.length}` : ''}${t.total ? ' · ' + tienGon(t.total) : ''}</span>
      </button>`;
    };
    const all = (cur && !cur.done ? [cur] : []).concat(ds).filter(t => App.tixHas(t) || t === cur).sort((a, b) => a.opened_at - b.opened_at);
    const trong = cur && !cur.done && !App.tixHas(cur);
    return `<div class="tixbar"><span class="tixlbl">👥 Khách trong tiệm (${all.filter(t => App.tixHas(t)).length})</span>
      ${all.map(t => App.tixHas(t) ? chip(t) : `<button class="tix on new"><b>Phiếu mới</b><span>chọn khách bên dưới</span></button>`).join('')}
      ${trong ? '' : `<button class="tix add" data-act="posNext"><b>+ Khách mới vào</b><span>mở phiếu khác</span></button>`}</div>`;
  },

  /* Quy trình phục vụ: mỗi bước bấm đã làm (chọn món nếu có), hoặc Không + lý do. */
  posSteps(st, cfg){
    const xong = cfg.steps.filter(s => st.steps[s.id]).length;
    return `<div class="card stcard"><h3>4 · Phục vụ <span class="dim" style="font-weight:400">${xong}/${cfg.steps.length} — làm rồi bấm, không làm thì bấm ✗ Không + lý do</span></h3>
      ${cfg.steps.map(s => {
        const x = st.steps[s.id], skip = x && x.st === 'skip', done = x && x.st === 'done';
        const nut = (s.kind === 'rating'
            ? [1, 2, 3, 4, 5].map(n => `<button class="chip rate${done && st.rating === n ? ' on' : ''}" data-act="stRate" data-id="${s.id}" data-v="${n}" title="${n}/5">${MAT[n]} ${n}</button>`).join('')
            : s.opts.length ? s.opts.map(o => `<button class="chip${done && x.opt === o ? ' on' : ''}" data-act="stDo" data-id="${s.id}" data-v="${esc(o)}">${esc(o)}</button>`).join('')
            : `<button class="chip${done ? ' on' : ''}" data-act="stDo" data-id="${s.id}" data-v="">✓ Đã làm</button>`)
          + `<button class="chip no${skip ? ' on' : ''}" data-act="stSkip" data-id="${s.id}">✗ Không</button>`;
        return `<div class="stp${done ? ' ok' : skip ? ' skip' : ''}">
          <div class="stph"><span class="stpic">${done ? '✓' : skip ? '✗' : ''}</span><b>${esc(s.name)}</b>${s.hint ? ` <span class="dim">· ${esc(s.hint)}</span>` : ''}</div>
          <div class="chips">${nut}</div>
          ${skip ? `<div class="stwhy">${s.reasons.length ? `<div class="chips">${s.reasons.map(r => `<button class="chip${x.reason === r ? ' on' : ''}" data-act="stWhy" data-id="${s.id}" data-v="${esc(r)}">${esc(r)}</button>`).join('')}</div>` : ''}
            <input class="inp" id="posStw_${s.id}" data-streason="${s.id}" autocomplete="off" placeholder="${s.reasons.length ? 'Hoặc ghi lý do khác…' : 'Lý do không làm (bắt buộc)'}" value="${esc(s.reasons.includes(x.reason) ? '' : x.reason || '')}"></div>` : ''}
          ${done && s.kind === 'rating' ? `<input class="inp" id="posFb" autocomplete="off" style="margin-top:8px"
              placeholder="${st.rating <= 3 ? 'Khách chưa hài lòng điều gì? (bắt buộc)' : 'Khách khen / góp ý gì? (không bắt buộc)'}" value="${esc(st.fb || '')}">` : ''}
        </div>`;
      }).join('')}
    </div>`;
  },

  /* Còn bước nào chưa xong → câu nhắc; xong hết → ''. Hoá đơn chỉ bán sản
     phẩm thì không cần; chủ ghi bù ngày cũ cũng không. */
  posStepsLeft(st, data){
    const cfg = data.steps;
    if (!cfg || !cfg.on || !cfg.steps.length) return '';
    const sv = data.services || [];
    if (!st.lines.some(l => (sv.find(x => x.id === l.sid) || {}).kind !== 'product')) return '';
    if (API.isOwner() && st.ngayBu && st.ngayBu < App.today) return '';
    for (const s of cfg.steps){
      const x = (st.steps || {})[s.id];
      if (!x) return 'Phục vụ: chưa đánh dấu "' + s.name + '".';
      if (x.st === 'skip' && String(x.reason || '').trim().length < 3) return 'Phục vụ: ghi lý do không ' + s.name.toLowerCase() + '.';
      if (x.st === 'done' && s.kind === 'rating'){
        if (!(st.rating >= 1)) return 'Phục vụ: chọn khách chấm mấy điểm.';
        if (st.rating <= 3 && String(st.fb || '').trim().length < 3) return 'Khách chấm ' + st.rating + '/5 — ghi khách chưa hài lòng điều gì.';
      }
    }
    return '';
  },

  /* Hoá đơn in khổ 80mm (máy in nhiệt) — vừa cả khổ A5 nếu in giấy thường. */
  receipt(v, shop){
    const dong = v.items.map(i => `<tr><td>${esc(tenMon(i))}${i.qty > 1 ? ' ×' + i.qty : ''}${i.guest ? ' <span class="s">(bạn đi cùng)</span>' : ''}
        ${i.disc ? `<div class="s">${tien(i.list_price)} − ${tien(i.disc)}</div>` : ''}</td>
      <td class="r">${tien(i.price)}</td></tr>`).join('');
    return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(v.code)}</title><style>
      @page{size:80mm auto;margin:4mm}
      body{font:13px/1.45 -apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#000;margin:0;width:72mm}
      h1{font-size:17px;text-align:center;margin:0 0 2px}.c{text-align:center}.s{font-size:11px;color:#444}
      table{width:100%;border-collapse:collapse;margin:8px 0}td{padding:3px 0;vertical-align:top}.r{text-align:right;white-space:nowrap}
      .t td{border-top:1px dashed #000;padding-top:6px}.b{font-weight:700;font-size:15px}hr{border:0;border-top:1px dashed #000}
    </style></head><body>
      <h1>${esc(shop || '')}</h1>
      <div class="c s">Hoá đơn ${esc(v.code)} · ${ngay(v.visit_date)} ${esc(v.visit_time || '')}</div>
      <hr>
      ${v.customer_id ? `<div>Khách: <b>${esc(v.customer_name || '')}</b> ${esc(v.customer_phone || '')}</div>` : ''}
      ${v.barber_name ? `<div>Thợ: ${esc(v.barber_name)}</div>` : ''}
      <table>${dong}
        <tr class="t"><td>Tổng tiền hàng</td><td class="r">${tien(v.subtotal || v.amount + v.discount)}</td></tr>
        ${v.discount ? `<tr><td>Giảm giá${v.disc_note ? ' (' + esc(v.disc_note.replace(/Giảm thêm:.*$/, 'giảm thêm').replace(/^ · /, '')) + ')' : ''}</td><td class="r">−${tien(v.discount)}</td></tr>` : ''}
        ${v.tip ? `<tr><td>Tip</td><td class="r">${tien(v.tip)}</td></tr>` : ''}
        <tr class="b"><td>Thanh toán</td><td class="r">${tien(v.amount + v.tip)}</td></tr>
        ${v.pay_cash ? `<tr><td>Tiền mặt</td><td class="r">${tien(v.pay_cash)}</td></tr>` : ''}
        ${v.pay_transfer ? `<tr><td>Chuyển khoản</td><td class="r">${tien(v.pay_transfer)}</td></tr>` : ''}
      </table>
      <hr><div class="c">Cảm ơn anh, hẹn gặp lại!</div>
    </body></html>`;
  },

  /* ---------------- báo cáo cuối ngày ---------------- */

  /* Cả quầy lẫn chủ xem: tiền mặt phải có trong két, tiền chuyển khoản
     phải thấy trong tài khoản, mỗi thợ làm bao nhiêu. Số tính từ chính
     danh sách hoá đơn bên dưới — cộng tay lại cũng ra đúng vậy. */
  day(d){
    const owner = API.isOwner();
    const con = d.visits.filter(v => !v.void_at);
    const sum = (arr, k) => arr.reduce((a, v) => a + (v[k] || 0), 0);
    const dt = sum(con, 'amount'), tm = sum(con, 'pay_cash'), ck = sum(con, 'pay_transfer');
    const tip = sum(con, 'tip'), giam = sum(con, 'discount');
    const chuaGhi = con.filter(v => v.pay_cash + v.pay_transfer === 0);

    const tho = new Map();
    const lay = k => tho.get(k) || (tho.set(k, {bill: 0, cut: 0, dt: 0, tip: 0}), tho.get(k));
    con.forEach(v => {
      /* Món của bạn đi cùng do thợ khác làm thì tính cho thợ đó. */
      const chinh = v.barber_name || '— chưa ghi thợ';
      const coMat = new Set([chinh]);
      lay(chinh).bill++; lay(chinh).tip += v.tip;
      if (!v.items.length) lay(chinh).dt += v.amount;
      v.items.forEach(i => {
        const k = i.barber_name || chinh, t = lay(k);
        if (!coMat.has(k)){ coMat.add(k); t.bill++; }
        t.dt += i.price;
        if (i.kind === 'cut') t.cut += i.qty;
      });
    });
    const dv = new Map();
    con.forEach(v => v.items.forEach(i => {
      const t = dv.get(tenMon(i)) || {n: 0, dt: 0};
      t.n += i.qty; t.dt += i.price; dv.set(tenMon(i), t);
    }));
    const homNay = d.date === App.today;
    const giamTay = con.filter(v => v.mdisc > 0);

    return `<div class="wrap">
      ${head(owner ? 'Sổ ngày' : 'Báo cáo hôm nay', false, `${owner
        ? `<input type="date" id="dayPick" class="inp" style="width:auto;padding:8px" value="${esc(d.date)}" max="${esc(App.today)}">`
        : ''}<button class="chip" data-act="reload">↻</button>`)}
      ${!homNay ? `<p class="dim" style="margin-top:-6px">${ngay(d.date)}</p>` : ''}
      <div class="stats">
        <div class="stat"><div class="n">${tienGon(dt)}</div><div class="l">doanh thu · ${con.length} hoá đơn</div></div>
        <div class="stat cash"><div class="n">${tienGon(tm)}</div><div class="l">💵 tiền mặt thu</div></div>
        <div class="stat"><div class="n">${tienGon(ck)}</div><div class="l">🏦 chuyển khoản</div></div>
        <div class="stat"><div class="n">${tienGon(tip)}</div><div class="l">tip${giam ? ' · đã giảm ' + tienGon(giam) : ''}</div></div>
      </div>
      ${chuaGhi.length ? `<p class="note" style="color:var(--warn)">${chuaGhi.length} lượt ghi kiểu cũ chưa có cách trả tiền (${tien(sum(chuaGhi, 'amount'))}) — không tính vào két.</p>` : ''}
      ${this.mdWarn(giamTay)}
      ${App.queue.length ? `<div id="qbar">${this.queueBar(App.queue, App.qOpen)}</div>` : ''}
      ${d.tasks_left && d.tasks_left.length ? `<button class="note dashlink" data-act="tab" data-id="board" style="color:var(--warn);margin-top:14px">
        ✅ Còn ${d.tasks_left.length} việc hôm nay chưa xong: ${d.tasks_left.map(t => esc(t.title) + (t.late ? ' (trễ)' : '')).join(', ')} — làm rồi tick ở Bảng tin trước khi chốt ca ›</button>` : ''}
      ${d.tickets_open && d.tickets_open.length ? `<button class="note dashlink" data-act="tab" data-id="pos" style="color:var(--warn);margin-top:14px">
        👥 Còn ${d.tickets_open.length} phiếu khách chưa tính tiền: ${d.tickets_open.map(t => esc(t.label || 'Khách') + (t.date < App.today ? ' (từ ' + ngayNgan(t.date) + ')' : '')).join(', ')} — tính tiền hoặc huỷ trước khi chốt ca ›</button>` : ''}
      ${homNay && d.drawer ? `<button class="card ketlink" data-act="tab" data-id="ket"><div class="grow"><b>💵 Két & giao ca</b>
          <div class="dim">${d.drawer.received ? '🔓 ' + esc(d.drawer.received.shift_name) + ' · ' + esc(d.drawer.received.who) + ' đang giữ ca' : 'Chưa ai nhận ca'} · két phải có ${tien(d.drawer.expected_cash)}</div></div>
          <span class="go">›</span></button>` : ''}
      ${d.closes && d.closes.length ? `<div class="card"><h3>Biên bản chốt ca ${homNay ? 'hôm nay' : ngay(d.date)} (${d.closes.length})</h3>${this.ketList(d.closes)}
          ${d.opens.some(o => o.diff) ? `<p class="dim" style="margin:10px 0 0">Nhận ca có lệch: ${d.opens.filter(o => o.diff).map(o => esc(o.shift_name) + ' ' + esc(o.who) + ' ' + (o.diff > 0 ? '+' : '−') + tienGon(Math.abs(o.diff))).join(', ')}</p>` : ''}</div>`
        : d.close ? this.shift(d, con) : ''}
      ${d.tickets_cancelled && d.tickets_cancelled.length ? this.tixCancelled(d.tickets_cancelled, 'Phiếu bị huỷ hôm nay') : ''}
      <div class="cols">
        ${tho.size ? `<div class="card"><h3>Theo thợ</h3><div class="tblwrap" style="border:0"><table class="tbl" style="font-size:13.5px">
          <thead><tr><th>Thợ</th><th class="r">HĐ</th><th class="r">Lượt cắt</th><th class="r">Doanh thu</th><th class="r">Tip</th></tr></thead>
          <tbody>${[...tho].sort((a, b) => b[1].dt - a[1].dt).map(([k, t]) => `<tr style="cursor:default">
            <td><b>${esc(k)}</b></td><td class="r num">${t.bill}</td><td class="r num">${t.cut}</td>
            <td class="r num">${tien(t.dt)}</td><td class="r num">${t.tip ? tien(t.tip) : ''}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
        ${dv.size ? `<div class="card"><h3>Theo dịch vụ</h3><div class="tblwrap" style="border:0"><table class="tbl" style="font-size:13.5px">
          <thead><tr><th>Dịch vụ</th><th class="r">SL</th><th class="r">Thành tiền</th></tr></thead>
          <tbody>${[...dv].sort((a, b) => b[1].dt - a[1].dt).map(([k, t]) => `<tr style="cursor:default">
            <td>${esc(k)}</td><td class="r num">${t.n}</td><td class="r num">${tien(t.dt)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
      </div>
      ${d.gifts.length ? `<div class="card"><h3>Quà đã trao (${d.gifts.length})</h3><div class="list">${d.gifts.map(g => `
        <button class="item" data-act="open" data-id="${g.customer_id}"><div class="grow"><b>${esc(g.gift)}</b>
          <div class="sub">${esc(g.name)} · ${g.time}${g.by ? ' · ' + esc(g.by) : ''}</div></div></button>`).join('')}</div></div>` : ''}
      ${d.missing_reports && d.missing_reports.length ? `<div class="card mdwarn"><h3>📣 Báo thiếu hoá đơn (${d.missing_reports.length})</h3>
        ${this.reportList(d.missing_reports)}</div>` : ''}
      <div class="card"><h3>Hoá đơn (${con.length}${d.visits.length > con.length ? ' · ' + (d.visits.length - con.length) + ' đã huỷ' : ''})</h3>
        ${d.visits.length ? this.billList(d.visits) : '<div class="dim">Chưa có hoá đơn nào.</div>'}
        ${owner ? '' : `<p class="dim" style="margin:10px 0 0">Hoá đơn sai: bấm vào hoá đơn → <b>📣 Báo sai</b>. Quầy không tự huỷ hay sửa được.
          <button class="link" data-act="repOpen" data-k="miss" data-date="${esc(d.date)}" style="padding:0 4px">Báo thiếu hoá đơn</button></p>
          <div id="repmiss"></div>`}
      </div>
    </div>`;
  },

  /* Phiếu khách bị huỷ (khách bỏ về, mở nhầm) — chủ soát: phiếu đã có món
     mà huỷ thì xem lý do có hợp lý không. */
  tixCancelled(ds, tieuDe){
    return `<div class="card${ds.some(t => t.summary) ? ' mdwarn' : ''}"><h3>🗑 ${esc(tieuDe)} (${ds.length})</h3>
      <div class="list">${ds.map(t => `<div class="item"><div class="grow">
        <b>${esc(t.label || 'Phiếu')}</b> <span class="dim num">${ngayNgan(t.date)} · mở ${new Date(t.opened_at * 1000).toTimeString().slice(0, 5)} · huỷ ${t.closed_at ? new Date(t.closed_at * 1000).toTimeString().slice(0, 5) : ''}</span>
        <div class="sub">${t.summary ? esc(t.summary) : 'chưa có dịch vụ'}${t.barber_name ? ' · ✂︎ ' + esc(t.barber_name) : ''}${t.total ? ' · ' + tien(t.total) : ''}</div>
        <div class="sub">${t.cancel_note ? 'Lý do: <b>' + esc(t.cancel_note) + '</b>' : '<span class="dim">không ghi lý do</span>'}${t.closed_by ? ' · huỷ bởi ' + esc(t.closed_by) : ''}</div>
      </div></div>`).join('')}</div></div>`;
  },

  /* Hoá đơn có giảm thêm tay — gom lên đầu sổ ngày để chủ soát lúc chốt ca. */
  mdWarn(ds){
    if (!ds.length) return '';
    return `<div class="card mdwarn"><h3>⚠ ${ds.length} hoá đơn giảm thêm tay · −${tien(ds.reduce((a, v) => a + v.mdisc, 0))}</h3>
      <div class="list">${ds.map(v => `<div class="item"><div class="grow">
        <b>${esc(v.visit_time || '')} · ${esc(v.customer_name || 'Khách lẻ')}</b> <span class="dim num">${esc(v.code)}</span>
        <div class="sub">${v.items.filter(i => i.mdisc).map(i => `${esc(tenMon(i))}: <s class="dim">${tien(i.list_price * i.qty)}</s> → <b>${tien(i.price)}</b>`).join(' · ')}</div>
        <div class="sub">Lý do: <b>${esc(v.mdisc_note || '—')}</b>${v.by_name ? ' · lập bởi ' + esc(v.by_name) : ''}${v.barber_name ? ' · ✂︎ ' + esc(v.barber_name) : ''}</div>
      </div><b class="num" style="color:var(--warn)">−${tien(v.mdisc)}</b></div>`).join('')}</div>
      <p class="dim" style="margin:8px 0 0">Món giảm thêm không theo hạng hay khuyến mãi — quầy tự gõ số tiền giảm và lý do.</p></div>`;
  },

  /* Danh sách hoá đơn gọn: giờ · khách · SĐT · tiền · thợ. Bấm một dòng
     mới mở chi tiết món, giảm giá, cách trả, người lập. */
  billList(ds){
    return `<div class="blist"><div class="bhead"><span>Giờ</span><span>Khách</span><span>SĐT</span><span class="r">Tiền</span><span>Thợ</span></div>
      ${ds.map(v => this.billRow(v)).join('')}</div>`;
  },

  billRow(v){
    const huy = v.void_at != null;
    const tra = v.pay_cash && v.pay_transfer ? '💵🏦' : v.pay_cash ? '💵' : v.pay_transfer ? '🏦' : '';
    return `<details class="brow${huy ? ' void' : ''}${v.mdisc && !huy ? ' md' : ''}"><summary>
      <span class="bt num">${esc(v.visit_time || '—')}</span>
      <span class="bk">${v.customer_id ? esc(v.customer_name || '(chưa tên)') : '<i class="dim">Khách lẻ</i>'}${soBan(v) ? ` <b class="dim">+${soBan(v)}</b>` : ''}
        ${huy ? '<span class="badge bad">huỷ</span>' : ''}${v.mdisc && !huy ? '<span class="badge warn">⚠ giảm tay</span>' : ''}${(v.reports || []).some(r => r.status === 'open') ? '<span class="badge bad">📣 báo sai</span>' : ''}</span>
      <span class="bp num dim">${esc(v.customer_phone || '')}</span>
      <span class="ba num"><b>${tien(v.amount)}</b> <small title="${v.pay_cash && v.pay_transfer ? 'Tiền mặt + chuyển khoản' : v.pay_cash ? 'Tiền mặt' : 'Chuyển khoản'}">${tra}</small></span>
      <span class="bb">${v.barber_name ? '✂︎ ' + esc(v.barber_name) : '<span class="dim">—</span>'}</span>
    </summary>${this.billDetail(v)}</details>`;
  },

  billDetail(v){
    const huy = v.void_at != null;
    const dong = v.items.map(i => `<tr${i.mdisc ? ' class="md"' : ''}><td>${esc(i.name)}${i.detail ? `<div class="pdname">${esc(i.detail)}</div>` : ''}
      ${i.guest ? `<div class="pdname">👥 bạn đi cùng ${i.guest}${i.barber_name ? ' · ✂︎ ' + esc(i.barber_name) : ''}</div>` : ''}</td><td class="r num">${i.qty}</td>
      <td class="r num">${i.list_price ? tien(i.list_price) : ''}</td>
      <td class="r num">${i.disc ? (i.mdisc ? '⚠ ' : '') + '−' + tien(i.disc) : ''}</td><td class="r num"><b>${tien(i.price)}</b></td></tr>`).join('');
    const giamKhac = v.discount - (v.mdisc || 0);
    const noteKhac = (v.disc_note || '').replace(/\s*·?\s*Giảm thêm:.*$/, '');
    return `<div class="bdetail">
      <table class="tbl bitems"><thead><tr><th>Món</th><th class="r">SL</th><th class="r">Đơn giá</th><th class="r">Giảm</th><th class="r">Thành tiền</th></tr></thead>
        <tbody>${dong || '<tr><td colspan="5" class="dim">—</td></tr>'}</tbody></table>
      <div class="bsum">
        ${v.subtotal ? `<div><span>Tổng tiền hàng</span><b class="num">${tien(v.subtotal)}</b></div>` : ''}
        ${giamKhac > 0 ? `<div style="color:var(--ok)"><span>Giảm${noteKhac ? ' · ' + esc(noteKhac) : ''}</span><b class="num">−${tien(giamKhac)}</b></div>` : ''}
        ${v.mdisc ? `<div style="color:var(--warn)"><span>⚠ Giảm thêm tay · ${esc(v.mdisc_note || '')}</span><b class="num">−${tien(v.mdisc)}</b></div>` : ''}
        <div class="t"><span>Hoá đơn</span><b class="num">${tien(v.amount)}</b></div>
        ${v.tip ? `<div><span>Tip cho thợ (trả trong ngày)</span><b class="num">${tien(v.tip)}</b></div>` : ''}
        ${v.pay_cash ? `<div><span>💵 Tiền mặt</span><b class="num">${tien(v.pay_cash)}</b></div>` : ''}
        ${v.pay_transfer ? `<div><span>🏦 Chuyển khoản</span><b class="num">${tien(v.pay_transfer)}</b></div>` : ''}
      </div>
      <div class="sub dim">${esc(v.code || '')} · ${ngay(v.visit_date)} ${esc(v.visit_time || '')}
        ${v.by_name && v.source !== 'import' ? ' · lập bởi ' + esc(v.by_name) : ''}${v.source === 'import' ? ' · nhập từ KiotViet' : ''}</div>
      ${v.note ? `<div class="sub">📝 ${esc(v.note)}</div>` : ''}
      ${(v.steps || []).length ? `<div class="sub bsteps">${v.steps.map(x => x.st === 'done'
          ? `<span class="ok">✓ ${esc(x.name)}${x.opt ? ' (' + esc(x.opt) + ')' : ''}</span>`
          : `<span class="no">✗ ${esc(x.name)} — ${esc(x.reason)}</span>`).join(' · ')}</div>` : ''}
      ${v.rating ? `<div class="sub">Khách chấm <b>${MAT[v.rating]} ${v.rating}/5</b>${v.feedback ? ' — “' + esc(v.feedback) + '”' : ''}</div>` : ''}
      ${huy ? `<div class="sub" style="color:var(--bad)">Đã huỷ${v.void_by_name ? ' bởi ' + esc(v.void_by_name) : ''}: ${esc(v.void_reason || '')}</div>` : ''}
      ${this.reportList(v.reports || [])}
      <div class="row bact">
        ${!huy && v.pay_cash + v.pay_transfer > 0 && !API.isBarber() ? `<button class="chip" data-act="printBill" data-id="${v.id}">🖨 In</button>` : ''}
        ${v.customer_id && !API.isBarber() ? `<button class="chip" data-act="open" data-id="${v.customer_id}">Thẻ khách</button>` : ''}
        ${!API.isOwner() && !huy ? `<button class="chip warnchip" data-act="repOpen" data-id="${v.id}" data-k="${v.id}">📣 ${API.isBarber() && !v.barber_id ? 'Đây là hoá đơn của tôi' : 'Báo sai'}</button>` : ''}
        ${v.can_void && (App.barbers || []).length ? `<select class="vbsel" data-vb="${v.id}" title="Đổi thợ">
          <option value="0">— thợ —</option>
          ${App.barbers.map(b => `<option value="${b.id}"${b.id === v.barber_id ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}
        </select>` : ''}
        ${v.can_void ? `<button class="link bad" data-act="void" data-id="${v.id}">Huỷ hoá đơn</button>` : ''}
      </div><div id="rep${v.id}"></div></div>`;
  },

  /* Ô báo sai / báo thiếu — quầy và thợ gửi, chủ quán xử lý. */
  reportForm(vid, date){
    const thoNhan = API.isBarber() && vid && !((App.findBill(vid) || {}).barber_id);
    return `<form class="repForm" data-vid="${vid}" data-date="${esc(date)}">
      ${vid ? '' : `<label class="dim">Ngày</label><input type="date" class="inp" name="date" value="${esc(date || App.today)}" max="${esc(App.today)}" style="width:auto;margin-bottom:6px">`}
      <textarea class="inp" name="note" rows="2" placeholder="${vid ? 'Sai ở đâu? vd: không phải em cắt, thiếu ráy tai, nhầm giá…' : 'Thiếu hoá đơn nào? vd: 14h cắt + ráy tai cho anh Nam, chưa xuất'}">${thoNhan ? 'Hoá đơn này em cắt' : ''}</textarea>
      <button class="btn sm pri" type="submit" style="margin-top:6px">Gửi cho chủ quán</button></form>`;
  },

  reportList(ds){
    if (!ds.length) return '';
    const owner = API.isOwner();
    return `<div class="reps">${ds.map(r => `<div class="rep ${r.status}">
      <div>📣 <b>${esc(r.by || '')}</b> <span class="dim">${new Date(r.at * 1000).toLocaleString('vi-VN', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'})}</span>: ${esc(r.note)}</div>
      ${r.status === 'done'
        ? `<div class="ok">✓ Chủ đã xử lý${r.reply ? ': ' + esc(r.reply) : ''}${owner ? ` <button class="link" data-act="repReopen" data-id="${r.id}" style="padding:0 4px">mở lại</button>` : ''}</div>`
        : owner ? `<form class="resForm row" data-id="${r.id}"><input class="inp" name="reply" placeholder="Đã sửa gì? (không bắt buộc)">
                    <button class="btn sm pri" type="submit">✓ Đã xử lý</button></form>`
                : '<div class="dim">⏳ Chờ chủ quán xử lý</div>'}
    </div>`).join('')}</div>`;
  },

  /* Báo sai chờ chủ xử lý — đầu màn Hoá đơn. */
  reportsOpen(ds){
    if (!ds || !ds.length) return '';
    return `<div class="card mdwarn"><h3>📣 ${ds.length} báo sai chờ xử lý</h3>
      ${ds.map(r => r.bill ? `<div class="dim" style="margin-top:8px">${ngay(r.bill.visit_date)}</div><div class="blist">${this.billRow(r.bill)}</div>`
        : `<div class="dim" style="margin-top:8px">${ngay(r.date)} · báo thiếu hoá đơn</div>${this.reportList([r])}`).join('')}
      <p class="dim" style="margin:8px 0 0">Bấm hoá đơn để xem chi tiết, sửa thợ / huỷ nếu cần, rồi bấm "Đã xử lý".</p></div>`;
  },

  /* Hoá đơn chia theo ngày, mỗi ngày một dòng tổng. tong: {ngày: {n, amount}}
     (máy chủ cộng sẵn) — không có thì tự cộng từ danh sách. */
  billDays(rows, tong){
    const thu = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
    if (!tong){
      tong = {};
      rows.filter(v => !v.void_at).forEach(v => { const t = tong[v.visit_date] || (tong[v.visit_date] = {n: 0, amount: 0}); t.n++; t.amount += v.amount; });
    }
    let ngayTruoc = '', html = '';
    rows.forEach(v => {
      if (v.visit_date !== ngayTruoc){
        if (ngayTruoc) html += '</div>';
        ngayTruoc = v.visit_date;
        const n = tong[v.visit_date] || {n: 0, amount: 0};
        html += `<div class="dayhead"><b>${thu[new Date(v.visit_date + 'T00:00:00').getDay()]} · ${ngay(v.visit_date)}</b>
          <span class="num">${n.n} HĐ · ${tien(n.amount)}</span></div><div class="blist">
          <div class="bhead"><span>Giờ</span><span>Khách</span><span>SĐT</span><span class="r">Tiền</span><span>Thợ</span></div>`;
      }
      html += this.billRow(v);
    });
    if (ngayTruoc) html += '</div>';
    return html;
  },

  /* ---------------- lịch hẹn ---------------- */

  /* Sổ lịch một ngày: mỗi thợ một cột, trục dọc là giờ. Bấm chỗ trống là
     đặt lịch đúng thợ, đúng giờ đó; bấm một lịch là mở chi tiết. */
  sched(d, ui){
    const cfg = d.cfg, PX = 1.3, H = (cfg.close - cfg.open) * PX;
    const homNay = d.date === App.today;
    const nghiQuan = cfg.closed_days.includes(new Date(d.date + 'T00:00:00').getDay());
    const conHieuLuc = d.rows.filter(b => b.status !== 'cancel' && b.status !== 'noshow');
    const top = m => ((m - cfg.open) * PX).toFixed(1);
    const nhan = [];
    for (let m = Math.ceil(cfg.open / 60) * 60; m < cfg.close; m += 60) nhan.push(m);
    const cot = b => {
      const ds = conHieuLuc.filter(x => x.barber_id === b.id).sort((p, q) => p.start - q.start);
      /* Lịch trùng giờ (quầy bấm "vẫn đặt") thì xếp làn cạnh nhau, không đè lên nhau. */
      const lan = [], cuoi = [];
      ds.forEach(x => { let k = cuoi.findIndex(z => z <= x.start); if (k < 0){ k = cuoi.length; cuoi.push(0); } cuoi[k] = x.start + x.dur; lan.push(k); });
      const soLan = ds.map((x, i) => 1 + Math.max(...ds.map((y, j) => y.start < x.start + x.dur && x.start < y.start + y.dur ? lan[j] : 0)));
      const off = d.off.filter(o => o.barber_id === b.id);
      return `<div class="scol" data-act="schedAt" data-b="${b.id}" style="height:${H}px">
        ${nhan.map(m => `<i class="sline" style="top:${top(m)}px"></i>`).join('')}
        ${off.map(o => { const a = Math.max(o.start, cfg.open), z = Math.min(o.end, cfg.close);
          return z > a ? `<div class="soff" style="top:${top(a)}px;height:${((z - a) * PX).toFixed(1)}px">
            <span>Nghỉ${o.start > 0 || o.end < 1440 ? ' ' + hm(o.start) + '–' + hm(o.end) : ''}${o.note ? ' · ' + esc(o.note) : ''}</span>
            <button class="x" data-act="offDel" data-id="${o.id}" title="Bỏ giờ nghỉ">×</button></div>` : ''; }).join('')}
        ${ds.map((x, i) => `<div class="sbk st-${x.status}${x.confirmed ? '' : ' unconf'}${ui.sel === x.id ? ' sel' : ''}" data-act="schedSel" data-id="${x.id}"
            style="top:${top(Math.max(x.start, cfg.open))}px;height:${Math.max(20, x.dur * PX - 2).toFixed(1)}px;left:calc(${(lan[i] / soLan[i] * 100).toFixed(2)}% + 3px);width:calc(${(100 / soLan[i]).toFixed(2)}% - 6px);right:auto">
          <b>${hm(x.start)}</b> ${esc(x.name || 'Khách')}${x.confirmed ? '' : ' 🌐'}
          <small>${esc(x.services.map(v => v.name).join(', '))}</small></div>`).join('')}
        ${homNay && d.now >= cfg.open && d.now <= cfg.close ? `<i class="snow" style="top:${top(d.now)}px"></i>` : ''}
      </div>`;
    };
    const tt = {booked: '', arrived: 'đang làm', done: 'đã tính tiền', noshow: 'không đến', cancel: 'đã huỷ'};
    const sel = d.rows.find(x => x.id === ui.sel);
    return `<div class="wrap wide-wrap">
      ${this.schedNav(ui, d.date)}
      <p class="dim" style="margin-top:0">${thuCua(d.date)} · ${ngay(d.date)} · ${conHieuLuc.length} lịch hẹn
        ${nghiQuan ? ' · <b style="color:var(--warn)">ngày quán nghỉ</b>' : ''}</p>
      ${d.unconfirmed ? `<p class="note" style="color:var(--warn)">🌐 ${d.unconfirmed} lịch khách tự đặt chưa gọi xác nhận (đánh dấu 🌐 trên lịch).</p>` : ''}
      <div class="row" style="gap:8px;margin-bottom:12px;flex-wrap:wrap">
        <button class="btn sm pri" data-act="bookNew">+ Đặt lịch</button>
        <button class="btn sm" data-act="offNew">Thợ nghỉ</button>
      </div>
      <div id="schedPanel">${ui.form ? this.bookForm(ui.form, d) : ui.off ? this.offForm(ui.off, d) : sel ? this.bookDetail(sel, d) : ''}</div>
      ${d.barbers.length ? `<div class="sgrid" style="grid-template-columns:44px repeat(${d.barbers.length}, minmax(0,1fr))">
        <div></div>${d.barbers.map(b => `<div class="shead">✂︎ ${esc(b.name)} <small>${conHieuLuc.filter(x => x.barber_id === b.id).length}</small></div>`).join('')}
        <div class="stimes" style="height:${H}px">${nhan.map(m => `<span style="top:${top(m)}px">${hm(m)}</span>`).join('')}</div>
        ${d.barbers.map(cot).join('')}
      </div>` : '<div class="card dim">Chưa khai thợ — chủ quán thêm ở Thiết lập → Thợ cắt.</div>'}
      ${d.rows.length ? `<div class="card" style="margin-top:14px"><h3>Danh sách trong ngày</h3><div class="list">${d.rows.map(x => `
        <button class="item${x.status === 'cancel' || x.status === 'noshow' ? ' void' : ''}" data-act="schedSel" data-id="${x.id}">
          <b class="num" style="min-width:92px">${hm(x.start)}–${hm(x.start + x.dur)}</b>
          <div class="grow"><b>${esc(x.name || 'Khách')}</b> ${x.tier ? tierBadge(x.tier) : ''}${x.confirmed ? '' : ' <span class="badge warn">🌐 chưa xác nhận</span>'}
            <div class="sub">${esc(x.services.map(v => v.name).join(', ') || '—')} · ✂︎ ${esc((d.barbers.find(b => b.id === x.barber_id) || {}).name || '?')}${x.any ? ' (ai cũng được)' : ''}</div></div>
          ${tt[x.status] ? `<span class="badge${x.status === 'noshow' || x.status === 'cancel' ? ' bad' : ''}">${tt[x.status]}</span>` : ''}
        </button>`).join('')}</div></div>` : ''}
    </div>`;
  },

  /* Đầu màn Lịch hẹn: Ngày / Tuần / Tháng, lùi / tới, chọn ngày. */
  schedNav(ui, date){
    const nay = App.today;
    const coNay = ui.mode === 'month' ? date.slice(0, 7) === nay.slice(0, 7)
      : ui.mode === 'week' ? App.weekStart(date) === App.weekStart(nay) : date === nay;
    return `${head('Lịch hẹn', false, '<button class="chip" data-act="reload">↻</button>')}
      <div class="schednav">
        <div class="seg">${[['day', 'Ngày'], ['week', 'Tuần'], ['month', 'Tháng']].map(([k, n]) =>
          `<button class="chip${ui.mode === k ? ' on' : ''}" data-act="schedMode" data-k="${k}">${n}</button>`).join('')}</div>
        <button class="chip" data-act="schedDay" data-d="-1" aria-label="Trước">‹</button>
        <input type="date" id="schedDate" class="inp" value="${esc(date)}">
        <button class="chip" data-act="schedDay" data-d="1" aria-label="Sau">›</button>
        ${coNay ? '' : '<button class="chip" data-act="schedDay" data-d="0">Hôm nay</button>'}</div>`;
  },

  /* Lịch tuần / tháng — nhìn trước mấy ngày tới kín tới đâu. Bấm một ngày
     (hay một lịch) là mở lịch ngày đó. */
  schedRange(d, ui){
    const ten = id => (d.barbers.find(b => b.id === id) || {}).name || '?';
    const theoNgay = {};
    d.rows.forEach(b => (theoNgay[b.date] = theoNgay[b.date] || []).push(b));
    const offNgay = {};
    d.off.forEach(o => (offNgay[o.date] = offNgay[o.date] || []).push(o));
    const ngays = [];
    for (let x = new Date(d.from + 'T00:00:00'); App.iso(x) <= d.to; x.setDate(x.getDate() + 1)) ngays.push(App.iso(x));
    const nghi = n => d.cfg.closed_days.includes(new Date(n + 'T00:00:00').getDay());
    const chuaXN = d.rows.filter(b => !b.confirmed && b.status === 'booked').length;
    const tong = `<p class="dim" style="margin-top:0">${ngay(d.from)} → ${ngay(d.to)} · ${d.rows.length} lịch hẹn
      ${chuaXN ? ` · <b style="color:var(--warn)">🌐 ${chuaXN} chưa xác nhận</b>` : ''}</p>`;

    if (ui.mode === 'week'){
      return `<div class="wrap">${this.schedNav(ui, ui.date)}${tong}
        <div class="week">${ngays.map(n => {
          const ds = theoNgay[n] || [], os = offNgay[n] || [];
          const dem = d.barbers.map(b => [b, ds.filter(x => x.barber_id === b.id).length]);
          return `<div class="wday${n === App.today ? ' today' : ''}${nghi(n) ? ' closed' : ''}">
            <button class="whead" data-act="schedGo" data-d="${n}"><b>${thuCua(n)} ${ngayNgan(n)}</b>
              <span>${ds.length ? ds.length + ' lịch' : nghi(n) ? 'nghỉ' : 'trống'}</span></button>
            <div class="wcount">${dem.map(([b, k]) => `<span>✂︎ ${esc(b.name.split(' ').pop())} <b>${k}</b></span>`).join('')}</div>
            ${os.map(o => `<div class="woff">${esc(ten(o.barber_id).split(' ').pop())} nghỉ ${o.start > 0 || o.end < 1440 ? hm(o.start) + '–' + hm(o.end) : 'cả ngày'}</div>`).join('')}
            ${ds.map(b => `<button class="wbk${b.confirmed ? '' : ' unconf'}${b.status === 'done' ? ' done' : ''}" data-act="schedGo" data-d="${n}" data-id="${b.id}">
              <b>${hm(b.start)}</b> ${esc(b.name || 'Khách')}${b.confirmed ? '' : ' 🌐'}
              <small>✂︎ ${esc(ten(b.barber_id).split(' ').pop())} · ${esc(b.services.map(v => v.name).join(', ') || '—')}</small></button>`).join('')}
          </div>`; }).join('')}</div></div>`;
    }

    /* Tháng: lịch 7 cột, mỗi ô số lịch hẹn theo từng thợ. */
    const thang = ui.date.slice(0, 7);
    return `<div class="wrap">${this.schedNav(ui, ui.date)}
      <p class="dim" style="margin-top:0">Tháng ${thang.slice(5)}/${thang.slice(0, 4)} · ${d.rows.filter(b => b.date.slice(0, 7) === thang).length} lịch hẹn
        ${chuaXN ? ` · <b style="color:var(--warn)">🌐 ${chuaXN} chưa xác nhận</b>` : ''}</p>
      <div class="month">${['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map(t => `<div class="mhd">${t}</div>`).join('')}
        ${ngays.map(n => {
          const ds = theoNgay[n] || [], ngoai = n.slice(0, 7) !== thang;
          const cho = ds.filter(b => !b.confirmed && b.status === 'booked').length;
          return `<button class="mday${ngoai ? ' out' : ''}${n === App.today ? ' today' : ''}${nghi(n) ? ' closed' : ''}${n < App.today ? ' past' : ''}" data-act="schedGo" data-d="${n}">
            <span class="mn">${Number(n.slice(8))}</span>
            ${ds.length ? `<b class="mc">${ds.length}</b>` : ''}${cho ? '<i class="mu">🌐</i>' : ''}
            ${ds.length ? `<span class="mb">${d.barbers.map(b => { const k = ds.filter(x => x.barber_id === b.id).length;
              return k ? `<em>${esc(b.name.split(' ').pop().slice(0, 4))} ${k}</em>` : ''; }).join('')}</span>` : ''}
            ${(offNgay[n] || []).length ? '<span class="mo">có thợ nghỉ</span>' : ''}
          </button>`; }).join('')}</div></div>`;
  },

  bookDetail(b, d){
    const tho = (d.barbers.find(x => x.id === b.barber_id) || {}).name || '?';
    const goi = /^\d{10}$/.test(b.phone || '');
    const nut = (act, ten, cls) => `<button class="btn sm${cls ? ' ' + cls : ''}" data-act="${act}" data-id="${b.id}">${ten}</button>`;
    return `<div class="card bkdetail">
      <div class="row"><h3 class="grow" style="margin:0">${hm(b.start)}–${hm(b.start + b.dur)} · ✂︎ ${esc(tho)}${b.any ? ' <span class="dim">(khách không kén thợ)</span>' : ''}</h3>
        <button class="x" data-act="schedClose" aria-label="Đóng">×</button></div>
      <div style="margin-top:8px"><b style="font-size:16px">${esc(b.name || 'Khách')}</b> ${b.tier ? tierBadge(b.tier) : ''}
        ${b.phone ? (goi ? ` · <a href="tel:${esc(b.phone)}" class="num">${esc(b.phone)}</a>` : ` · <span class="num dim">${esc(b.phone)}</span>`) : ''}</div>
      <div class="sub" style="margin-top:4px">${esc(b.services.map(v => v.name).join(', ') || 'Chưa chọn dịch vụ')} · ${b.dur} phút</div>
      ${b.note ? `<div class="sub">📝 ${esc(b.note)}</div>` : ''}
      <div class="sub dim">${b.source === 'online' ? '🌐 Khách tự đặt online' : 'Quầy đặt' + (b.by ? ' · ' + esc(b.by) : '')}
        ${b.cancel_note ? ' · ' + esc(b.cancel_note) : ''}</div>
      ${b.confirmed ? '' : `<p class="note" style="color:var(--warn);margin:10px 0 0">🌐 Khách tự đặt — gọi số trên để xác nhận rồi bấm "Đã gọi xác nhận".</p>`}
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:12px">
        ${b.status === 'booked' ? (b.confirmed ? '' : nut('bookConfirm', '✓ Đã gọi xác nhận', 'pri'))
          + nut('bookToPos', '💳 Khách đến — tính tiền', b.confirmed ? 'pri' : '') + nut('bookEdit', 'Sửa giờ / thợ')
          + nut('bookNoshow', 'Không đến') + nut('bookCancel', 'Huỷ lịch', 'bad') : ''}
        ${b.status === 'arrived' ? nut('bookToPos', '💳 Tính tiền', 'pri') + nut('bookEdit', 'Sửa') + nut('bookBack', 'Chưa đến') : ''}
        ${b.status === 'noshow' || b.status === 'cancel' ? nut('bookBack', 'Đặt lại như cũ') : ''}
        ${b.status === 'done' ? '<span class="badge">✓ Đã tính tiền</span>' : ''}
      </div></div>`;
  },

  /* Form đặt / sửa lịch. f giữ mọi thứ đang chọn (App.sched.form). */
  bookForm(f, d){
    const khach = f.customer
      ? `<div class="poscus"><div class="grow"><b>${esc(f.customer.name || '(chưa tên)')}</b> ${tierBadge(f.customer.tier)}
           <div class="sub num">${esc(f.customer.phone || '')}</div></div>
           <button class="chip" data-act="bkCusClear">Đổi</button></div>`
      : f.keepCus ? `<div class="poscus"><div class="grow"><b>${esc(f.name)}</b><div class="sub num">${esc(f.phone || '')}</div></div>
           <button class="chip" data-act="bkCusClear">Đổi</button></div>`
      : `<input id="bkQ" class="inp" placeholder="Tra khách quen: 4 số cuối hoặc tên" value="${esc(f.q || '')}" autocomplete="off">
         <div id="bkRes">${this.bkResults(f)}</div>
         <div class="grid2" style="margin-top:8px">
           <input class="inp" id="bkName" placeholder="Hoặc khách mới: tên" value="${esc(f.name || '')}">
           <input class="inp" id="bkPhone" inputmode="tel" placeholder="Số điện thoại (không bắt buộc)" value="${esc(f.phone || '')}"></div>`;
    const chon = new Set(f.services);
    const durs = []; for (let m = 15; m <= 240; m += 15) durs.push(m);
    return `<div class="card bkform"><div class="row"><h3 class="grow" style="margin:0">${f.id ? 'Sửa lịch hẹn' : 'Đặt lịch mới'}</h3>
        <button class="x" data-act="schedClose" aria-label="Đóng">×</button></div>
      <label class="flabel">Khách</label>${khach}
      <label class="flabel">Dịch vụ</label>
      <div class="chips wrapchips">${d.services.map(v => `<button class="chip${chon.has(v.id) ? ' on' : ''}" data-act="bkSvc" data-id="${v.id}">${esc(v.name)} <span style="opacity:.7">${v.duration ? v.duration + "'" : ''}</span></button>`).join('')}</div>
      <div class="grid2">
        <div><label class="flabel">Thời gian làm</label><select class="inp" id="bkDur">${durs.map(m =>
          `<option value="${m}"${m === f.dur ? ' selected' : ''}>${m < 60 ? m + ' phút' : Math.floor(m / 60) + ' giờ' + (m % 60 ? ' ' + m % 60 + "'" : '')}</option>`).join('')}</select></div>
        <div><label class="flabel">Ngày</label><input type="date" class="inp" id="bkDate" value="${esc(f.date)}"></div>
      </div>
      <label class="flabel">Thợ</label>
      <div class="chips wrapchips">${[{id: 0, name: 'Ai cũng được'}].concat(d.barbers).map(b =>
        `<button class="chip${f.barber_id === b.id ? ' on' : ''}" data-act="bkBarber" data-id="${b.id}">${b.id ? '✂︎ ' : ''}${esc(b.name)}</button>`).join('')}</div>
      <label class="flabel">Giờ <span class="dim" style="font-weight:400">— giờ còn trống của ${f.barber_id ? 'thợ này' : 'ít nhất một thợ'}</span></label>
      <div id="bkSlots">${this.bkSlots(f)}</div>
      <input class="inp" id="bkNote" placeholder="Ghi chú (vd. uốn con sâu, khách đi 2 người)" value="${esc(f.note || '')}" style="margin-top:10px">
      ${f.busy ? `<p class="note" style="color:var(--warn);margin:10px 0 0">${esc(f.busy)}</p>` : ''}
      <div class="row" style="gap:8px;margin-top:12px">
        <button class="btn pri" data-act="bkSave">${f.id ? 'Lưu thay đổi' : 'Đặt lịch'} ${f.start != null ? hm(f.start) : ''}</button>
        ${f.busy ? '<button class="btn" data-act="bkSave" data-force="1">Vẫn đặt (trùng giờ)</button>' : ''}
      </div></div>`;
  },

  bkResults(f){
    if (f.err) return `<div class="dim" style="margin-top:6px">${esc(f.err)}</div>`;
    if (!f.rows) return '';
    if (!f.rows.length) return '<div class="dim" style="margin-top:6px">Không thấy — nhập tên / số khách mới ở dưới.</div>';
    return `<div class="list" style="margin-top:6px">${f.rows.slice(0, 8).map(r => `<button class="item" data-act="bkPick" data-id="${r.id}">
      <div class="grow"><b>${esc(r.name || '(chưa có tên)')}</b><div class="sub num">${esc(r.phone)} · ${r.cuts} lần cắt</div></div>${tierBadge(r.tier)}</button>`).join('')}</div>`;
  },

  bkSlots(f){
    if (!f.slots) return '<div class="dim">Đang tìm giờ trống…</div>';
    const ds = f.slots.map(x => x[0]);
    const ngoai = f.start != null && !ds.includes(f.start);
    return `<div class="chips wrapchips slotchips">${ds.map(t =>
      `<button class="chip${f.start === t ? ' on' : ''}" data-act="bkTime" data-t="${t}">${hm(t)}</button>`).join('')
      || '<span class="dim">Ngày này không còn giờ trống.</span>'}</div>
      <div class="row" style="gap:8px;margin-top:6px"><span class="dim">Giờ khác:</span>
        <input type="time" class="inp" id="bkTime" step="300" style="width:auto;padding:6px" value="${f.start != null ? hm(f.start) : ''}">
        ${ngoai ? '<span style="color:var(--warn);font-size:13px">giờ này đang kín</span>' : ''}</div>`;
  },

  offForm(o, d){
    return `<div class="card bkform"><div class="row"><h3 class="grow" style="margin:0">Thợ nghỉ</h3>
        <button class="x" data-act="schedClose" aria-label="Đóng">×</button></div>
      <form id="offForm" class="grid2" style="margin-top:10px">
        <div><label class="flabel">Thợ</label><select class="inp" name="barber_id">${d.barbers.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select></div>
        <div><label class="flabel">Ngày</label><input type="date" class="inp" name="date" value="${esc(o.date)}"></div>
        <div><label class="flabel">Từ (để trống = cả ngày)</label><input type="time" class="inp" name="start" step="900"></div>
        <div><label class="flabel">Đến</label><input type="time" class="inp" name="end" step="900"></div>
        <input class="inp" name="note" placeholder="Lý do (không bắt buộc)" style="grid-column:1/-1">
        <button class="btn pri" type="submit" style="grid-column:1/-1">Lưu giờ nghỉ</button>
      </form></div>`;
  },

  /* Đầu màn Bán hàng: lịch hẹn hôm nay chưa xong. */
  /* Ô chọn khuyến mãi: khuyến mãi khách không đủ điều kiện thì làm mờ kèm
     lý do; chọn rồi thì hiện điều kiện + câu giới thiệu để quầy nói với khách. */
  posPromo(st, data){
    const ten = {}; (data.services || []).forEach(s => { ten[s.id] = s.name; });
    const p = data.promos.find(x => x.id === st.promo);
    const chan = p ? App.promoBlock(p) : '';
    return `<div class="field" style="margin:12px 0 0"><label>Khuyến mãi</label>
      <select class="inp" id="posPromo"><option value="0">— Không —</option>
        ${data.promos.map(x => { const c = App.promoBlock(x); return `<option value="${x.id}"${st.promo === x.id ? ' selected' : ''}${c && st.promo !== x.id ? ' disabled' : ''}>${esc(x.name)} (−${x.kind === 'pct' ? x.value + '%' : tienGon(x.value)})${c ? ' — ' + esc(c) : ''}</option>`; }).join('')}
      </select>
      ${p ? (chan ? `<div class="pwarn">⚠ Không áp được: ${esc(chan)}</div>`
        : `<ul class="perks small">${promoConds(p, ten).slice(0, -1).map(x => `<li>${x}</li>`).join('')}</ul>${p.pitch ? `<div class="pitch">💬 ${esc(p.pitch)}</div>` : ''}`) : ''}
    </div>`;
  },

  posBookings(ds, barbers){
    if (!ds || !ds.length) return '';
    const ten = id => (barbers.find(b => b.id === id) || {}).name || '';
    return `<div class="card posbk"><h3>📅 Lịch hẹn hôm nay (${ds.length})</h3><div class="list">${ds.slice(0, 6).map(b => `
      <div class="item"><b class="num">${hm(b.start)}</b><div class="grow"><b>${esc(b.name || 'Khách')}</b>${b.confirmed ? '' : ' 🌐'}
        <div class="sub">${esc(b.services.map(v => v.name).join(', '))} · ✂︎ ${esc(ten(b.barber_id))}</div></div>
        ${b.status === 'arrived' ? '<span class="badge">đang làm</span>' : ''}
        <button class="chip" data-act="bookToPos" data-id="${b.id}">${b.status === 'arrived' ? 'Tính tiền' : 'Khách đến'}</button></div>`).join('')}</div></div>`;
  },

  /* Tài khoản thợ: lịch hẹn của mình 7 ngày tới. */
  bookMine(d){
    const ngayDs = [...new Set(d.rows.map(b => b.date).concat(d.off.map(o => o.date)))].sort();
    return `<div class="wrap">
      ${head('Lịch hẹn của tôi', false, '<button class="chip" data-act="reload">↻</button>')}
      ${this.noticeBar()}
      ${this.barberProg(d.progress, true)}
      ${ngayDs.length ? ngayDs.map(n => `<div class="card"><h3>${thuCua(n)} · ${ngay(n)}${n === App.today ? ' · hôm nay' : ''}</h3>
        ${d.off.filter(o => o.date === n).map(o => `<p class="note" style="margin:0 0 8px">Nghỉ ${o.start > 0 || o.end < 1440 ? hm(o.start) + '–' + hm(o.end) : 'cả ngày'}${o.note ? ' · ' + esc(o.note) : ''}</p>`).join('')}
        <div class="list">${d.rows.filter(b => b.date === n).map(b => `<div class="item${b.status === 'done' ? ' void' : ''}">
          <b class="num" style="min-width:92px">${hm(b.start)}–${hm(b.start + b.dur)}</b>
          <div class="grow"><b>${esc(b.name || 'Khách')}</b> <span class="dim num">${esc(b.phone || '')}</span>
            <div class="sub">${esc(b.services.map(v => v.name).join(', '))}${b.note ? ' · 📝 ' + esc(b.note) : ''}</div></div>
          ${b.status === 'done' ? '<span class="badge">xong</span>' : b.status === 'arrived' ? '<span class="badge">đang làm</span>' : ''}</div>`).join('')}</div></div>`).join('')
        : '<div class="card dim">7 ngày tới chưa có lịch hẹn nào.</div>'}
    </div>`;
  },

  /* Thiết lập → Đặt lịch. */
  bookSet(c){
    const link = location.origin + location.pathname.replace(/[^/]*$/, '') + 'datlich.html';
    return `<div class="wrap">
      ${head('Đặt lịch', true)}
      <div class="card"><h3>Link cho khách tự đặt</h3>
        <div class="row" style="gap:8px;flex-wrap:wrap"><code class="grow" id="bookLink" style="word-break:break-all">${esc(link)}</code>
          <button class="btn sm" data-act="copyLink">Chép link</button><a class="btn sm" href="${esc(link)}" target="_blank" rel="noopener">Mở thử</a></div>
        <p class="dim" style="margin:8px 0 0">Gắn vào trang Facebook, Zalo OA, Google Maps, bio Instagram. Khách tự đặt thì lịch hiện 🌐 —
          quầy gọi xác nhận rồi bấm "Đã gọi xác nhận".</p></div>
      <form id="bookSetForm" class="card"><h3>Giờ & luật đặt lịch</h3>
        <div class="grid2">
          <div><label class="flabel">Mở cửa</label><input type="time" class="inp" name="open" value="${hm(c.open)}"></div>
          <div><label class="flabel">Đóng cửa (lịch phải xong trước giờ này)</label><input type="time" class="inp" name="close" value="${hm(c.close)}"></div>
          <div><label class="flabel">Bước giờ</label><select class="inp" name="step">${[15, 30].map(x => `<option value="${x}"${c.step === x ? ' selected' : ''}>${x} phút</option>`).join('')}</select></div>
          <div><label class="flabel">Khách đặt trước tối đa</label><input class="inp" type="number" name="days" min="1" max="60" value="${c.days}"> </div>
          <div><label class="flabel">Khách phải đặt trước ít nhất (phút)</label><input class="inp" type="number" name="notice" min="0" max="1440" step="15" value="${c.notice}"></div>
          <div><label class="flabel">Không đến bao nhiêu lần thì chặn tự đặt</label><input class="inp" type="number" name="noshow_block" min="1" max="10" value="${c.noshow_block}"></div>
        </div>
        <label class="flabel">Ngày quán nghỉ trong tuần</label>
        <div class="chips wrapchips">${[1, 2, 3, 4, 5, 6, 0].map(k => `<label class="chip"><input type="checkbox" name="cd" value="${k}"${c.closed_days.includes(k) ? ' checked' : ''}> ${THU[k]}</label>`).join('')}</div>
        <label class="flabel">Lời nhắn trên trang đặt lịch</label>
        <textarea class="inp" name="msg" rows="2" placeholder="vd. Đến trễ quá 15 phút lịch sẽ tự huỷ. Uốn / nhuộm vui lòng gọi trước.">${esc(c.msg)}</textarea>
        <label class="check" style="margin-top:10px"><input type="checkbox" name="online"${c.online ? ' checked' : ''}> Cho khách tự đặt qua link</label>
        <button class="btn pri" type="submit" style="margin-top:12px">Lưu</button>
      </form>
      <p class="dim">Thời gian làm từng dịch vụ và dịch vụ nào cho khách tự đặt: sửa ở Thiết lập → Dịch vụ & giá.</p>
    </div>`;
  },

  /* Thiết lập → Sao lưu. */
  backup(d){
    const l = d.last;
    const kb = n => (n / 1024).toLocaleString('vi-VN', {maximumFractionDigits: 0}) + ' KB';
    return `<div class="wrap">
      ${head('Sao lưu dữ liệu', true)}
      <div class="card ${l && l.ok && !l.error ? '' : 'mdwarn'}"><h3>Lần sao lưu gần nhất</h3>
        ${l ? `<div><b>${new Date(l.at * 1000).toLocaleString('vi-VN')}</b> · ${l.ok ? esc(l.name) + ' · ' + kb(l.size) : 'không thành công'}
          ${l.mailed ? ' · <span style="color:var(--ok)">✓ đã gửi Gmail</span>' : ''}</div>
          ${l.error ? `<p style="color:var(--bad);margin:6px 0 0">${esc(l.error)}</p>` : ''}` : '<div style="color:var(--warn)">Chưa sao lưu lần nào.</div>'}
        <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:12px">
          <button class="btn sm pri" data-act="backupNow">Sao lưu ${d.mail_ready ? '& gửi Gmail ' : ''}ngay</button>
          ${d.files.length ? `<button class="btn sm" data-act="backupGet" data-name="${esc(d.files[0].name)}">⬇ Tải bản mới nhất</button>` : ''}
        </div></div>
      <div class="card"><h3>Cài đặt gửi Gmail ${d.mail_ready && d.locked ? '<span class="badge" style="color:var(--ok)">✓ đã cài</span>' : '<span class="badge warn">chưa xong</span>'}</h3>
        <ol class="steps">
          <li class="${d.locked ? 'ok' : ''}">Mật khẩu khoá tệp sao lưu (<code>MH_BACKUP_PASS</code>) ${d.locked ? '✓' : '— chưa đặt'}</li>
          <li class="${d.mail_ready ? 'ok' : ''}">Gmail gửi + Mật khẩu ứng dụng (<code>MH_SMTP_USER</code>, <code>MH_SMTP_PASS</code>), nơi nhận (<code>MH_BACKUP_TO</code>) ${d.mail_ready ? '✓ → ' + esc(d.to) : '— chưa đặt'}</li>
        </ol>
        <details><summary class="link" style="padding:0">Xem hướng dẫn từng bước</summary>
          <ol class="guide">
            <li>Vào <b>myaccount.google.com → Bảo mật</b>, bật <b>Xác minh 2 bước</b> (nếu chưa bật).</li>
            <li>Tìm <b>"Mật khẩu ứng dụng"</b> (App passwords), tạo một mật khẩu tên "Hoi vien" → Google cho 16 chữ cái. Chép lại.</li>
            <li>Trên Hostinger, mở <b>Trình quản lý tệp</b> → thư mục <code>memberhub-data</code> → sửa <code>config.php</code>, thêm:
              <pre>define('MH_BACKUP_TO',   'gmail-nhận@gmail.com');
define('MH_SMTP_USER',   'gmail-gửi@gmail.com');
define('MH_SMTP_PASS',   '16 chữ vừa tạo');
define('MH_BACKUP_PASS', 'mật khẩu mở tệp — ghi ra giấy');</pre></li>
            <li>Quay lại đây bấm <b>Sao lưu & gửi Gmail ngay</b> — vài giây sau kiểm hộp thư.</li>
            <li>Hostinger → <b>Nâng cao → Cron Jobs</b> → tạo lệnh chạy <b>mỗi ngày lúc 23:30</b>:
              <pre>${esc(d.cron)}</pre></li>
          </ol>
          <p class="dim">Mở tệp sao lưu: dùng 7-Zip (Windows) hoặc Keka (Mac), nhập mật khẩu khoá tệp. Khi cần khôi phục, gửi tệp cho người cài app.</p>
        </details></div>
      ${d.files.length ? `<div class="card"><h3>Các bản trên máy chủ (giữ 30 bản gần nhất)</h3><div class="list">${d.files.map(f => `
        <div class="item"><div class="grow"><b class="num">${esc(f.name)}</b><div class="sub">${new Date(f.at * 1000).toLocaleString('vi-VN')} · ${kb(f.size)}</div></div>
          <button class="chip" data-act="backupGet" data-name="${esc(f.name)}">⬇ Tải</button></div>`).join('')}</div></div>` : ''}
    </div>`;
  },

  /* ---------------- tài khoản thợ ---------------- */
  mine(d){
    const con = d.rows.filter(v => !v.void_at);
    const mon = new Map();
    con.forEach(v => v.items.filter(i => (i.barber_id || v.barber_id) === d.barber_id).forEach(i => {
      const t = mon.get(i.name) || {n: 0, dt: 0}; t.n += i.qty; t.dt += i.price; mon.set(i.name, t); }));
    const monToi = v => v.items.filter(i => (i.barber_id || v.barber_id) === d.barber_id);
    const nay = App.today.slice(0, 7);
    const truoc = (() => { const [y, m] = d.month.split('-').map(Number); return m === 1 ? (y - 1) + '-12' : y + '-' + String(m - 1).padStart(2, '0'); })();
    const sau = (() => { const [y, m] = d.month.split('-').map(Number); return m === 12 ? (y + 1) + '-01' : y + '-' + String(m + 1).padStart(2, '0'); })();
    return `<div class="wrap">
      ${head('Hoá đơn của tôi', false, `<button class="chip" data-act="mineMonth" data-m="${truoc}">‹</button>
        <input type="month" id="mineMonth" class="inp" style="width:auto;padding:8px" value="${esc(d.month)}" max="${esc(nay)}">
        ${d.month < nay ? `<button class="chip" data-act="mineMonth" data-m="${sau}">›</button>` : ''}`)}
      <p class="dim" style="margin-top:-6px">✂︎ ${esc(d.barber)} · tháng ${esc(d.month.slice(5))}/${esc(d.month.slice(0, 4))}.
        Soát lại từng hoá đơn — thiếu hay sai thì bấm <b>📣 Báo sai</b> trong hoá đơn, hoặc báo thiếu ở cuối trang.</p>
      ${this.barberProg(d.progress)}
      <div class="stats">
        <div class="stat"><div class="n">${con.length}</div><div class="l">hoá đơn</div></div>
        <div class="stat"><div class="n">${con.reduce((a, v) => a + monToi(v).filter(i => i.kind === 'cut').reduce((b, i) => b + i.qty, 0), 0)}</div><div class="l">lượt cắt</div></div>
        <div class="stat"><div class="n">${tienGon(con.reduce((a, v) => a + (v.items.length ? monToi(v).reduce((b, i) => b + i.price, 0) : v.amount), 0))}</div><div class="l">doanh thu</div></div>
        <div class="stat"><div class="n">${tienGon(con.reduce((a, v) => a + (v.barber_id === d.barber_id ? v.tip : 0), 0))}</div><div class="l">tip đã nhận</div></div>
      </div>
      ${mon.size ? `<div class="card"><h3>Đếm theo món</h3><div class="tblwrap" style="border:0"><table class="tbl" style="font-size:13.5px">
        <thead><tr><th>Món</th><th class="r">SL</th><th class="r">Thành tiền</th></tr></thead>
        <tbody>${[...mon].sort((a, b) => b[1].n - a[1].n).map(([k, t]) => `<tr style="cursor:default"><td>${esc(k)}</td>
          <td class="r num">${t.n}</td><td class="r num">${tien(t.dt)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
      <div class="card" style="padding-top:4px">${d.rows.length ? this.billDays(d.rows) : '<p class="dim">Tháng này chưa có hoá đơn nào ghi tên bạn.</p>'}</div>
      ${d.unassigned.length ? `<details class="card"><summary><b>Hoá đơn chưa ghi thợ (${d.unassigned.length})</b>
        <span class="dim"> — có hoá đơn của bạn thì mở ra, bấm "Đây là hoá đơn của tôi"</span></summary>
        ${this.billDays(d.unassigned)}</details>` : ''}
      <div class="card"><h3>📣 Báo thiếu hoá đơn</h3>
        <p class="dim" style="margin-top:0">Cắt cho khách mà không thấy hoá đơn ở trên (quầy quên xuất)? Ghi lại để chủ quán kiểm tra.</p>
        ${this.reportForm(0, App.today)}</div>
      ${d.reports.length ? `<div class="card"><h3>Những lần đã báo (${d.reports.length})</h3>
        ${d.reports.map(r => `<div class="dim" style="margin-top:6px">${ngay(r.date)}${r.visit_id ? ' · hoá đơn' : ' · thiếu hoá đơn'}</div>${this.reportList([r])}`).join('')}</div>` : ''}
    </div>`;
  },

  /* ---------------- sổ hoá đơn ---------------- */
  bills(st, d){
    const chon = (id, ds, val) => `<select class="inp" id="${id}">${ds.map(([k, n]) =>
      `<option value="${k}"${String(val) === String(k) ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
    return `<div class="wrap">
      ${head('Hoá đơn', false, '<button class="chip" data-act="reload">↻</button>')}
      <div class="card bfilt">
        <div class="chips" style="margin:0 0 10px">${[['today', 'Hôm nay'], ['yday', 'Hôm qua'], ['7d', '7 ngày'], ['month', 'Tháng này'], ['pmonth', 'Tháng trước']]
          .map(([k, n]) => `<button class="chip${st.preset === k ? ' on' : ''}" data-act="billsPreset" data-k="${k}">${n}</button>`).join('')}</div>
        <div class="bfrow">
          <label class="bdate"><input type="date" class="inp" id="bFrom" value="${esc(d.from)}" max="${esc(App.today)}"> →
            <input type="date" class="inp" id="bTo" value="${esc(d.to)}" max="${esc(App.today)}"></label>
          <input class="inp" id="bQ" placeholder="Mã HĐ, tên / SĐT khách, tên món…" value="${esc(st.q)}" autocomplete="off">
        </div>
        <div class="bfrow sel">
          ${chon('bBarber', [['', 'Mọi thợ'], ...d.barbers.map(b => [b.id, b.name + (b.active ? '' : ' (nghỉ)')]), ['none', 'Chưa ghi thợ']], st.barber)}
          ${chon('bOnly', [['', 'Mọi hoá đơn'], ['report', '📣 Có báo sai chưa xử lý'], ['mdisc', '⚠ Có giảm thêm tay'], ['disc', 'Có giảm giá'], ['tip', 'Có tip'], ['walkin', 'Khách lẻ'], ['void', 'Đã huỷ']], st.only)}
          ${chon('bPay', [['', 'Mọi cách trả'], ['cash', '💵 Tiền mặt'], ['transfer', '🏦 Chuyển khoản'], ['mix', 'Cả hai']], st.pay)}
          ${chon('bSrc', [['', 'App + KiotViet'], ['app', 'Lập trên app'], ['import', 'Nhập từ KiotViet']], st.src)}
        </div>
      </div>
      <div id="billsBody">${this.billsBody(d)}</div>
    </div>`;
  },

  billsBody(d){
    const t = d.totals, html = this.billDays(d.rows, d.days);
    return `${this.reportsOpen(d.reports_open)}
      <div class="stats">
        <div class="stat"><div class="n">${tien(t.amount)}</div><div class="l">doanh thu · ${t.n} hoá đơn</div></div>
        <div class="stat cash"><div class="n">${tien(t.cash)}</div><div class="l">💵 tiền mặt (gồm tip)</div></div>
        <div class="stat"><div class="n">${tien(t.transfer)}</div><div class="l">🏦 chuyển khoản (gồm tip)</div></div>
        <div class="stat"><div class="n">${tien(t.discount)}</div><div class="l">đã giảm${t.mdisc_n ? ` · <b style="color:var(--warn)">⚠ ${t.mdisc_n} HĐ giảm tay ${tienGon(t.mdisc)}</b>` : ''}${t.tip ? ' · tip ' + tienGon(t.tip) : ''}</div></div>
      </div>
      ${t.void_n ? `<p class="dim" style="margin:-4px 0 10px">${t.void_n} hoá đơn đã huỷ trong khoảng này (không cộng vào tiền).</p>` : ''}
      ${d.rows.length ? `<div class="card" style="padding-top:4px">${html}</div>` : '<div class="card dim">Không có hoá đơn nào khớp.</div>'}
      ${d.more ? `<button class="btn" data-act="billsMore" style="margin-top:10px">Xem thêm hoá đơn cũ hơn</button>` : ''}`;
  },

  /* ---------------- két & giao ca (như bên gym) ----------------
     Vòng một ngày: nhận ca (đếm két) → bán → chốt ca (đếm, để lại hết)
     → ca sau nhận… → tối chủ rút két, để lại tiền mặc định cho sáng mai. */

  /* Dòng nhắc ở Bán hàng khi chưa ai nhận ca (máy quầy). */
  ketBanner(){
    if (API.isOwner() || App.ketNhan === undefined) return '';
    const k = App.ketNhan;
    return k ? '' : `<button class="note dashlink ketnhac" data-act="ketMo" data-m="open">🔓 <b>Chưa ai nhận ca</b> — đếm két rồi bấm Nhận ca trước khi bán ›</button>`;
  },

  /* Các dòng cộng trừ ra "phải có" — dùng ở màn Két, màn chốt và biên bản. */
  ketDong(k, ghiDau){
    const dau = v => (v > 0 ? '+' : v < 0 ? '−' : '') + tien(Math.abs(v));
    const ln = (nhan, v, cls) => `<div class="kd${cls ? ' ' + cls : ''}"><span>${nhan}</span><b class="num">${v}</b></div>`;
    return `<div class="kdong">
      ${ln(ghiDau || 'Tiền đầu ca', tien(k.opening_cash))}
      ${k.adjust_cash ? ln('Chủ chỉnh tiền đầu ca', dau(k.adjust_cash)) : ''}
      ${k.open_adjust ? ln('Lệch lúc nhận ca', dau(k.open_adjust), 'warn') : ''}
      ${ln(`+ Tiền mặt thu <span class="dim">· ${k.bills} HĐ</span>`, '+' + tien(k.cash_sales))}
      ${k.tips_out ? ln('− Tip lấy trong két đưa thợ', '−' + tien(k.tips_out)) : ''}
      ${k.moves_cash ? ln('± Chi / thu ngoài hoá đơn', dau(k.moves_cash)) : ''}
      ${k.withdraw_cash ? ln('− Chủ rút giữa ca', '−' + tien(k.withdraw_cash)) : ''}
      ${ln('Phải có trong két', tien(k.expected_cash), 'tong')}
    </div>`;
  },

  ket(d, ui){
    const k = d.drawer, owner = API.isOwner(), nh = k.received;
    const gio = t => new Date(t * 1000).toTimeString().slice(0, 5);
    const lc = k.last_close;
    const ghiDau = lc ? (lc.kind === 'rut' ? `Đầu ca <span class="dim">· chủ rút két ${ngayNgan(lc.work_date)} ${gio(lc.closed_at)}, để lại</span>`
                                          : `Đầu ca <span class="dim">· ${esc(lc.shift_name)} ${esc(lc.who)} để lại ${gio(lc.closed_at)}</span>`)
                      : 'Tiền đầu ca <span class="dim">· lần chốt theo ngày gần nhất để lại</span>';
    const tip = new Map();
    if (k.tips_out) d.bills.filter(v => v.tip > 0).forEach(v => tip.set(v.barber_name || '— chưa ghi thợ', (tip.get(v.barber_name || '— chưa ghi thợ') || 0) + v.tip));
    const ck = d.bills.filter(v => v.pay_transfer > 0);
    const KIND = {move: '', rut: '💵 Chủ rút', dc: '✏️ Chỉnh đầu ca'};
    const loai = ui.mvKind || 'chi', mv = ui.mv || {};
    return `<div class="wrap ketwrap">
      ${head('Két & giao ca', false, `<button class="chip" data-act="reload">↻</button>`)}
      ${nh ? `<div class="ketca ok"><div class="grow"><b>🔓 ${esc(nh.shift_name)} · ${esc(nh.who)}</b>
            <div class="dim">nhận ca lúc ${gio(nh.at)} · ${nh.cash_diff ? `<b style="color:var(--warn)">két lúc nhận lệch ${nh.cash_diff > 0 ? '+' : '−'}${tien(Math.abs(nh.cash_diff))}</b>` : 'két khớp lúc nhận'}</div></div>
          <button class="btn pri sm" data-act="ketMo" data-m="close">🔒 Chốt ca</button></div>`
        : `<div class="ketca chua"><div class="grow"><b>Chưa ai nhận ca</b>
            <div class="dim">Người vào ca đếm két rồi bấm Nhận ca — lệch với ca trước sẽ ghi vào biên bản, không tính cho ca mình.</div></div>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <button class="btn pri sm" data-act="ketMo" data-m="open">🔓 Nhận ca</button>
            ${k.bills || k.moves_cash || k.withdraw_cash ? '<button class="btn sm" data-act="ketMo" data-m="close">🔒 Chốt ca</button>' : ''}
            ${owner ? '<button class="btn sm" data-act="ketMo" data-m="rut">💵 Rút két cuối ngày</button>' : ''}</div></div>`}

      <div class="cols ketcols">
        <div class="card ketso">
          <div class="dim">Tiền mặt phải có trong két</div>
          <div class="big num${k.expected_cash < 0 ? ' bad' : ''}">${tien(k.expected_cash)}</div>
          ${this.ketDong(k, ghiDau)}
          <div class="kd ck"><span>🏦 Chuyển khoản trong ca <span class="dim">· ${ck.length} HĐ — không vào két</span></span><b class="num">${tien(k.transfer)}</b></div>
          ${ck.length ? `<details class="ketck"><summary class="dim">Danh sách chuyển khoản — dò với sao kê</summary>
            ${ck.map(v => `<div class="kd"><span>${esc(v.visit_time)} · ${esc(v.customer_name || 'Khách lẻ')} <span class="dim">${esc(v.code)}</span></span><b class="num">${tien(v.pay_transfer)}</b></div>`).join('')}</details>` : ''}
          ${owner ? `<div class="row" style="gap:8px;margin-top:12px;flex-wrap:wrap">
              <button class="btn sm" data-act="ketDc">✏️ Chỉnh tiền đầu ca</button></div>
            ${ui.dc ? `<form id="ketDcForm" class="ketdc" autocomplete="off">
              <div class="dim">Gõ số tiền ĐÚNG đang có trong két lúc đầu ca (hiện máy ghi ${tien(k.opening_cash + k.adjust_cash)}). Biên bản cũ giữ nguyên, máy ghi phần chênh thành một khoản chỉnh.</div>
              <input class="inp" name="amount" data-money inputmode="numeric" placeholder="Số đúng" required>
              <input class="inp" name="note" placeholder="Lý do (vd: đếm lại thấy thiếu 20k)">
              <button class="btn sm pri" type="submit">Lưu</button></form>` : ''}` : ''}
        </div>

        <div>
          ${tip.size ? `<div class="card"><h3>💵 Tip lấy trong két đưa thợ</h3>
            ${[...tip].map(([t, n]) => `<div class="kd"><span>✂︎ ${esc(t)}</span><b class="num">${tien(n)}</b></div>`).join('')}
            <p class="dim" style="margin:8px 0 0">Đã trừ sẵn trong số phải có.</p></div>` : ''}
          <div class="card"><h3>± Tiền ra / vào két ngoài hoá đơn</h3>
            <div class="seg ketseg">
              <button data-act="ketMvKind" data-v="chi" class="${loai === 'chi' ? 'on' : ''}">− Chi ra</button>
              <button data-act="ketMvKind" data-v="thu" class="${loai === 'thu' ? 'on' : ''}">+ Thu vào</button>
              ${owner ? `<button data-act="ketMvKind" data-v="rut" class="${loai === 'rut' ? 'on' : ''}">💵 Chủ rút</button>` : ''}
            </div>
            ${loai !== 'rut' && (d.quick || []).length ? `<div class="mvgoi"><span class="dim">Hay ghi:</span>${d.quick.map(x =>
              `<button class="chip xs" data-act="ketMvQ" data-v="${x.amount}" data-n="${esc(x.note)}">${x.amount < 0 ? '−' : '+'}${tienGon(Math.abs(x.amount))} · ${esc(x.note)}</button>`).join('')}</div>` : ''}
            <form id="ketMvForm" class="moveform ketmv" autocomplete="off">
              <input class="inp" name="amount" data-money inputmode="numeric" placeholder="Số tiền" value="${soTien(String(mv.amount || '').replace(/\D/g, ''))}" required>
              <input class="inp" name="note" value="${esc(mv.note || '')}" placeholder="${loai === 'chi' ? 'Chi cho việc gì (mua đá, ship…)' : loai === 'thu' ? 'Tiền ở đâu ra (chủ bỏ tiền lẻ…)' : 'Ghi chú (không bắt buộc)'}" ${loai === 'rut' ? '' : 'required'}>
              <button class="btn sm${mv.amount && (mv.note || loai === 'rut') ? ' pri' : ''}" type="submit">${loai === 'rut' ? 'Rút' : 'Ghi'}</button></form>
            ${loai === 'rut' ? '<p class="dim" style="margin:6px 0 0">Rút bớt tiền giữa ca — két phải có giảm theo, người chốt ca không bị tính thiếu.</p>' : ''}
            ${d.moves.length ? `<div class="kdong" style="margin-top:10px">${d.moves.map(m => `<div class="kd"><span>${KIND[m.kind] ? '<b>' + KIND[m.kind] + '</b> · ' : ''}${esc(m.note)}
                <span class="dim">· ${esc(m.time)}${m.by ? ' · ' + esc(m.by) : ''}</span></span>
                <b class="num" style="color:${m.amount < 0 ? 'var(--bad)' : 'var(--ok)'}">${m.amount > 0 ? '+' : '−'}${tien(Math.abs(m.amount))}
                ${owner ? `<button class="link bad" data-act="moveDel" data-id="${m.id}" style="padding:0 0 0 6px">×</button>` : ''}</b></div>`).join('')}</div>`
              : '<div class="dim" style="margin-top:10px">Ca này chưa có khoản nào.</div>'}
          </div>
        </div>
      </div>

      ${d.closes && d.closes.length ? `<div class="card"><h3>Biên bản hôm nay (${d.closes.length})</h3>${this.ketList(d.closes)}</div>` : ''}
      <details class="card"><summary><b>Hoá đơn trong ca (${d.bills.length})</b></summary>
        <div style="margin-top:10px">${d.bills.length ? this.billList(d.bills) : '<div class="dim">Chưa có hoá đơn nào.</div>'}</div></details>
    </div>`;
  },

  /* Danh sách biên bản chốt ca / rút két — bấm vào để xem chi tiết. */
  ketList(ds){
    const gio = t => new Date(t * 1000).toTimeString().slice(0, 5);
    return `<div class="list">${ds.map(c => `<button class="item" data-act="ketBb" data-id="${c.id}">
      <div class="grow"><b>${c.kind === 'rut' ? '💵 Rút két' : '🔒 ' + esc(c.shift_name)} · ${esc(c.who)}</b>
        <div class="sub num">${gio(c.closed_at)} · phải có ${tien(c.expected_cash)} · đếm ${tien(c.counted_cash)}${c.kind === 'rut'
          ? ` · rút ${tien(c.counted_cash - c.handover_cash)}, để lại ${tien(c.handover_cash)}` : ` · ${c.bills} HĐ`}</div></div>
      <span class="badge ${c.diff ? 'lechb' : 'okb'}">${c.diff ? (c.diff > 0 ? 'dư ' : 'thiếu ') + tienGon(Math.abs(c.diff)) : 'khớp'}</span></button>`).join('')}</div>`;
  },

  /* Màn nhận ca / chốt ca / rút két. gc = {mode, who, ca, to, dem, de, note}. */
  ketGc(d, gc){
    const k = d.drawer, mo = gc.mode === 'open', rut = gc.mode === 'rut';
    const tieuDe = mo ? '🔓 Nhận ca' : rut ? '💵 Rút két cuối ngày' : '🔒 Chốt ca';
    const n = v => Number(String(v == null ? '' : v).replace(/\D/g, '')) || 0;
    if (rut && k.received) return `<div class="wrap" style="max-width:640px">${head(tieuDe, true)}
      <div class="card mdwarn"><b>${esc(k.received.shift_name)} đang do ${esc(k.received.who)} giữ</b>
        <p class="dim">Chốt ca xong (để lại hết trong két) rồi mới rút két.</p>
        <button class="btn pri" data-act="ketMo" data-m="close">🔒 Chốt ca ›</button></div></div>`;
    const MG = [500000, 200000, 100000, 50000, 20000, 10000, 5000, 2000, 1000];
    const caDaNhan = !mo && !rut && k.received;
    return `<div class="wrap ketgc" style="max-width:680px">
      ${head(tieuDe, true)}
      ${!mo && !rut && d.tickets_open ? `<button class="note dashlink" data-act="tab" data-id="pos" style="color:var(--warn)">👥 Còn ${d.tickets_open} phiếu khách chưa tính tiền — tính tiền hoặc huỷ trước khi chốt ›</button>` : ''}
      ${!mo && !rut && !k.received ? `<div class="note" style="color:var(--warn)">Ca này chưa ai nhận ca. Vẫn chốt được, nhưng mọi lệch giữa hai ca sẽ tính hết cho ca này.</div>` : ''}
      ${rut ? `<p class="dim" style="margin:-4px 0 12px">Đếm két, rút tiền mang về, để lại một khoản làm <b>tiền mặc định</b> — sáng mai người nhận ca đếm lại đúng khoản này.</p>` : ''}

      ${rut ? '' : `<div class="card"><h3>${mo ? 'Ai nhận ca?' : 'Ai chốt ca?'}</h3>
        <div class="chips">${d.people.map(p => `<button class="chip${gc.who === p.name ? ' on' : ''}" data-act="gcWho" data-v="${esc(p.name)}">${p.in_shift ? '<span style="color:var(--ok)">●</span> ' : ''}${esc(p.name)}</button>`).join('')}</div>
        ${d.people.some(p => p.in_shift) ? '<div class="dim" style="font-size:12.5px;margin-top:6px"><span style="color:var(--ok)">●</span> đang chấm công trong ca</div>' : ''}
        ${caDaNhan ? `<p class="dim" style="margin:10px 0 0">Chốt <b>${esc(k.received.shift_name)}</b> — ${esc(k.received.who)} nhận lúc ${new Date(k.received.at * 1000).toTimeString().slice(0, 5)}.</p>`
          : `<h3 style="margin-top:14px">Ca nào?</h3>
          <div class="chips">${d.shifts.map(c => `<button class="chip${gc.ca === c ? ' on' : ''}" data-act="gcCa" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div>`}
      </div>`}

      <div class="card ketso">
        <div class="dim">${mo ? 'Ca trước để lại — két phải có' : 'Két phải có'}</div>
        <div class="big num">${tien(k.expected_cash)}</div>
        ${mo ? '' : this.ketDong(k)}
      </div>

      <details class="card demto" open><summary><b>Đếm theo từng loại tờ</b> <span class="dim">— tự cộng vào ô bên dưới</span></summary>
        <div class="menh">${MG.map(v => `<label class="to1"><span class="mg">${tienGon(v)}</span>
          <input class="inp" data-to="${v}" inputmode="numeric" value="${esc((gc.to || {})[v] || '')}" placeholder="số tờ">
          <i class="tt" data-tt="${v}">${n((gc.to || {})[v]) ? '= ' + tienGon(n(gc.to[v]) * v) : ''}</i></label>`).join('')}</div>
      </details>

      <div class="card">
        <div class="field" style="margin:0"><label><b>Tiền mặt đếm được trong két</b></label>
          <input class="inp big" id="gcDem" data-money inputmode="numeric" value="${soTien(gc.dem)}" placeholder="đếm rồi nhập"></div>
        <div class="diffbox" id="gcLech"></div>
        ${rut ? `<div class="field" style="margin:12px 0 0"><label><b>Để lại làm tiền mặc định sáng mai</b></label>
          <div class="chips" style="margin-bottom:8px">
            ${k.float_cash ? `<button class="chip" data-act="gcDe" data-v="${k.float_cash}">Như lần trước · ${tienGon(k.float_cash)}</button>` : ''}
            ${[300000, 500000, 1000000].filter(v => v !== k.float_cash).map(v => `<button class="chip" data-act="gcDe" data-v="${v}">${tienGon(v)}</button>`).join('')}
            <button class="chip" data-act="gcDe" data-v="0">Rút hết</button></div>
          <input class="inp big" id="gcDe" data-money inputmode="numeric" value="${gc.de == null || gc.de === '' ? '' : Number(gc.de) ? soTien(gc.de) : '0'}" placeholder="0"></div>
          <div class="kd tong" style="margin-top:10px"><span>Rút mang về</span><b class="num" id="gcRa">—</b></div>`
        : mo ? '' : `<div class="kd tong" style="margin-top:10px"><span>Để lại hết trong két cho ${'ca sau / chủ rút cuối ngày'}</span><b class="num" id="gcDeLai">—</b></div>`}
      </div>

      <div class="card">
        <div class="field" style="margin:0"><label>Ghi chú <span class="dim" id="gcNoteHint">(không bắt buộc)</span></label>
          <input class="inp" id="gcNote" value="${esc(gc.note || '')}" autocomplete="off" placeholder="${mo ? 'vd: ca trước báo đã đưa chủ 50k' : 'vd: thối nhầm, khách nợ…'}"></div>
      </div>
      <p class="dim" style="margin:0 0 10px">${mo ? 'Nhận ca xong, số đếm được thành tiền đầu ca của bạn. Lệch (nếu có) ghi vào biên bản giao ca, không tính cho ca của bạn.'
        : rut ? 'Rút xong, các khoản chưa chốt (bán sau giờ) cũng gom vào biên bản rút két.'
        : 'Chốt xong, mọi hoá đơn và khoản chi trong ca khoá vào biên bản; ca sau bắt đầu từ số tiền để lại.'}</p>
      <button class="btn pri" data-act="gcLuu" id="gcBtn">${mo ? 'Xác nhận nhận ca' : rut ? 'Rút két' : 'Chốt ca'}</button>
    </div>`;
  },

  ketDone(r){
    const ten = r.kind === 'open' ? 'Đã nhận ' + esc(r.shift_name) : r.kind === 'rut' ? 'Đã rút két' : 'Đã chốt ' + esc(r.shift_name);
    return `<div class="wrap" style="max-width:560px">
      <div class="card done">
        <div class="tick"${r.diff ? ' style="background:var(--warn)"' : ''}>${r.diff ? '!' : '✓'}</div>
        <h2 style="text-align:center">${ten}</h2>
        <p class="dim" style="text-align:center;margin:4px 0 14px">${esc(r.who || '')}</p>
        <div class="diffbox ${r.diff ? 'bad' : 'ok'}" style="text-align:center">${!r.diff ? 'Khớp từng đồng ✓'
          : r.kind === 'open' ? 'Két ' + (r.diff > 0 ? 'dư ' : 'thiếu ') + tien(Math.abs(r.diff)) + ' so với ca trước để lại — đã ghi vào biên bản giao ca, không tính cho ca của bạn'
          : (r.diff > 0 ? 'Dư ' : 'Thiếu ') + tien(Math.abs(r.diff))}</div>
        <div class="kdong">
          <div class="kd"><span>Phải có</span><b class="num">${tien(r.expected_cash)}</b></div>
          <div class="kd"><span>Đếm được</span><b class="num">${tien(r.counted_cash)}</b></div>
          ${r.kind === 'rut' ? `<div class="kd tong"><span>Rút mang về</span><b class="num">${tien(r.counted_cash - r.handover_cash)}</b></div>
            <div class="kd"><span>Để lại làm tiền mặc định</span><b class="num">${tien(r.handover_cash)}</b></div>`
          : r.kind === 'close' ? `<div class="kd"><span>Để lại trong két</span><b class="num">${tien(r.handover_cash)}</b></div>
            <div class="kd ck"><span>🏦 Chuyển khoản trong ca</span><b class="num">${tien(r.transfer)}</b></div>` : ''}
        </div>
        <div class="row" style="gap:10px;margin-top:14px">
          ${r.id ? `<button class="btn" data-act="ketBb" data-id="${r.id}">Xem biên bản</button>` : ''}
          <button class="btn pri" data-act="tab" data-id="${r.kind === 'open' ? 'pos' : 'ket'}">${r.kind === 'open' ? 'Vào bán hàng ›' : 'Về Két'}</button>
        </div>
      </div></div>`;
  },

  /* Biên bản một lần chốt ca / rút két. */
  ketBb(g){
    const c = g.close, gio = t => t ? new Date(t * 1000).toTimeString().slice(0, 5) : '';
    const KIND = {move: '', rut: '💵 Chủ rút', dc: '✏️ Chỉnh đầu ca'};
    return `<div class="wrap" style="max-width:820px">
      ${head(c.kind === 'rut' ? '💵 Rút két' : '🔒 ' + esc(c.shift_name), true)}
      <p class="dim" style="margin:-6px 0 12px">${thuCua(c.work_date)} ${ngay(c.work_date)} · ${c.opened_at ? 'từ ' + gio(c.opened_at) + ' ' : ''}đến ${gio(c.closed_at)}
        · ${esc(c.who)}${c.by_name && c.by_name !== c.who ? ' (máy ' + esc(c.by_name) + ')' : ''}</p>
      <div class="cols">
        <div class="card ketso ${c.diff ? 'lech' : 'okc'}">
          <h3>Két</h3>
          ${this.ketDong(c)}
          <div class="kd"><span>Đếm được</span><b class="num">${tien(c.counted_cash)}</b></div>
          <div class="diffbox ${c.diff ? 'bad' : 'ok'}">${c.diff ? (c.diff > 0 ? 'Dư ' : 'Thiếu ') + tien(Math.abs(c.diff)) : 'Khớp từng đồng ✓'}</div>
          ${c.kind === 'rut' ? `<div class="kd tong"><span>Rút mang về</span><b class="num">${tien(c.counted_cash - c.handover_cash)}</b></div>
            <div class="kd"><span>Để lại làm tiền mặc định</span><b class="num">${tien(c.handover_cash)}</b></div>`
            : `<div class="kd"><span>Để lại trong két</span><b class="num">${tien(c.handover_cash)}</b></div>`}
          <div class="kd ck"><span>🏦 Chuyển khoản</span><b class="num">${tien(c.transfer)}</b></div>
          <div class="kd"><span>Doanh thu ${c.tips ? '(chưa gồm tip ' + tienGon(c.tips) + ')' : ''}</span><b class="num">${tien(c.revenue)}</b></div>
          ${c.note ? `<p style="margin:10px 0 0">📝 ${esc(c.note)}</p>` : ''}
        </div>
        <div>
          <div class="card"><h3>Nhận ca</h3>
            ${g.opens.length ? g.opens.map(o => `<div class="kd"><span><b>${esc(o.shift_name)} · ${esc(o.who)}</b> <span class="dim">${gio(o.at)} · phải có ${tien(o.cash_expected)}, đếm ${tien(o.cash_counted)}</span>
              ${o.note ? `<div class="dim">📝 ${esc(o.note)}</div>` : ''}</span>
              <span class="badge ${o.diff ? 'lechb' : 'okb'}">${o.diff ? (o.diff > 0 ? '+' : '−') + tienGon(Math.abs(o.diff)) : 'khớp'}</span></div>`).join('')
              : '<div class="dim">Không có lần nhận ca nào — lệch giữa hai ca tính hết cho ca này.</div>'}
          </div>
          <div class="card"><h3>Ngoài hoá đơn (${g.moves.length})</h3>
            ${g.moves.length ? g.moves.map(m => `<div class="kd"><span>${KIND[m.kind] ? '<b>' + KIND[m.kind] + '</b> · ' : ''}${esc(m.note)} <span class="dim">· ${esc(m.time)}${m.by ? ' · ' + esc(m.by) : ''}</span></span>
              <b class="num" style="color:${m.amount < 0 ? 'var(--bad)' : 'var(--ok)'}">${m.amount > 0 ? '+' : '−'}${tien(Math.abs(m.amount))}</b></div>`).join('')
              : '<div class="dim">Không có.</div>'}
          </div>
        </div>
      </div>
      <div class="card"><h3>Hoá đơn (${g.bills.filter(v => !v.void_at).length})</h3>
        ${g.bills.length ? this.billList(g.bills) : '<div class="dim">Không có hoá đơn.</div>'}</div>
    </div>`;
  },

  /* Chốt ca — 4 khung theo thứ tự quầy làm cuối ngày:
       ① tiền trong tủ lúc mở ca
       ② thu trong ngày (tiền mặt vào tủ, chuyển khoản vào tài khoản)
       ③ chi ra từ tủ: tip trả thợ, ngoài luồng (mua đá…)
       ④ đếm tủ, so với số phải có, chốt.
     Công thức y như file "Augustus - Chốt ca". */
  shift(d, con){
    const sh = d.shift, c = d.close, ui = App.shiftUi || {};
    const sua = false;                         // kiểu chốt theo ngày cũ: giờ chỉ còn để xem lại
    const so = (v) => `<b class="num">${tien(v)}</b>`;
    const tipBills = con.filter(v => v.tip > 0);
    const tipTho = new Map();
    tipBills.forEach(v => tipTho.set(v.barber_name || '— chưa ghi thợ', (tipTho.get(v.barber_name || '— chưa ghi thợ') || 0) + v.tip));
    const tm = con.filter(v => v.pay_cash > 0), ck = con.filter(v => v.pay_transfer > 0);
    const opening = sua ? (ui.opening != null ? ui.opening : sh.opening) : c.opening;
    const thuTM = sua ? sh.cash_sales : c.cash_sales;

    const m1 = `<div class="mod"><div class="mh"><i>1</i>Tiền trong tủ đầu ca</div>
      ${sua ? `<input class="inp big" id="shOpen" data-money inputmode="numeric" value="${soTien(opening)}" placeholder="0">
        ${d.prev_keep != null ? `<div class="dim">Lần chốt ${ngayNgan(d.prev_date)} để lại tủ ${tien(d.prev_keep)}</div>` : '<div class="dim">Đếm tiền lẻ có sẵn trong tủ lúc mở cửa.</div>'}`
        : `<div class="mv">${tien(c.opening)}</div>`}
    </div>`;

    const m2 = `<div class="mod"><div class="mh"><i>2</i>Thu trong ngày</div>
      <div class="ln"><span>💵 Tiền mặt vào tủ <span class="dim">· ${tm.length} HĐ</span></span>${so(sh.cash_sales)}</div>
      <div class="ln"><span>🏦 Chuyển khoản vào tài khoản <span class="dim">· ${ck.length} HĐ</span></span>${so(sh.transfer)}</div>
      <div class="ln sub"><span>Doanh thu dịch vụ (chưa gồm tip)</span><span class="num">${tien(sh.revenue)}</span></div>
      ${ck.length ? `<details style="margin-top:6px"><summary class="dim">Danh sách chuyển khoản — dò với sao kê</summary>
        <table class="tbl xl" style="margin-top:6px">${ck.map(v => `<tr style="cursor:default"><td class="num">${esc(v.visit_time)}</td>
          <td>${esc(v.code)}</td><td>${esc(v.customer_name || 'Khách lẻ')}</td><td class="r num">${tien(v.pay_transfer)}</td></tr>`).join('')}</table></details>` : ''}
    </div>`;

    const chiNgoai = d.moves.filter(m => m.amount < 0), thuNgoai = d.moves.filter(m => m.amount > 0);
    const tongM = ds => Math.abs(ds.reduce((x, m) => x + m.amount, 0));
    const moveRow = m => `<tr style="cursor:default"><td>${esc(m.note)} <span class="dim">· ${esc(m.time)}${m.by ? ' · ' + esc(m.by) : ''}</span></td>
      <td class="r num" style="color:${m.amount < 0 ? 'var(--bad)' : 'var(--ok)'}">${m.amount > 0 ? '+' : '−'}${tien(Math.abs(m.amount))}
      ${m.can_del && sua ? `<button class="link bad" data-act="moveDel" data-id="${m.id}" style="padding:0 0 0 6px">×</button>` : ''}</td></tr>`;
    const m3 = `<div class="mod wide"><div class="mh"><i>3</i>Tiền ra / vào tủ ngoài hoá đơn</div>
      <div class="mod3">
        <div>
          <div class="ln"><span><b>− Tip trả thợ</b> <span class="dim">· lấy tiền mặt trong tủ đưa thợ</span></span><b class="num bad">−${tien(sh.tips_out)}</b></div>
          ${tipBills.length ? `<table class="tbl xl">${tipBills.map(v => `<tr style="cursor:default">
              <td>✂︎ ${esc(v.barber_name || '—')}<div class="dim">${esc(v.code)} · bill ${tienGon(v.amount)}, khách ${v.pay_transfer ? 'chuyển' : 'đưa'} ${tienGon(v.amount + v.tip)}</div></td>
              <td class="r num">${tien(v.tip)}</td></tr>`).join('')}
            ${[...tipTho].map(([k, n]) => `<tr style="cursor:default" class="tot"><td>Đưa ${esc(k)}</td><td class="r num">${tien(n)}</td></tr>`).join('')}</table>`
            : '<div class="dim" style="padding:8px 0">Hôm nay không có tip.</div>'}
        </div>
        <div>
          <div class="ln"><span><b>± Ngoài luồng</b> <span class="dim">· mua đá, ship, thu hộ…</span></span>
            <b class="num">${sh.moves > 0 ? '+' : sh.moves < 0 ? '−' : ''}${tien(Math.abs(sh.moves))}</b></div>
          ${d.moves.length ? `<table class="tbl xl">${chiNgoai.map(moveRow).join('')}${thuNgoai.map(moveRow).join('')}
            ${chiNgoai.length && thuNgoai.length ? `<tr class="tot" style="cursor:default"><td>Chi ra ${tien(tongM(chiNgoai))} · Thu vào ${tien(tongM(thuNgoai))}</td><td></td></tr>` : ''}</table>`
            : '<div class="dim" style="padding:8px 0">Chưa có khoản nào.</div>'}
          ${sua ? `<form id="moveForm" class="moveform" autocomplete="off">
            <select class="inp" name="sign"><option value="-1">− Chi ra</option><option value="1">+ Thu vào</option></select>
            <input class="inp" name="note" placeholder="Nội dung (mua đá…)" required>
            <input class="inp" name="amount" data-money inputmode="numeric" placeholder="Số tiền" required>
            <button class="btn sm" type="submit">Thêm</button></form>` : ''}
        </div>
      </div>
    </div>`;

    const tipRa = sua ? sh.tips_out : c.tips_out, ngoai = sua ? sh.moves : c.moves;
    const cong = `<div class="formula num">
        <span id="shOpenF">${tien(Number(String(opening || 0).replace(/\D/g, '')))}<small>đầu ca</small></span><em>+</em>
        <span>${tien(thuTM)}<small>tiền mặt thu</small></span><em>−</em>
        <span>${tien(tipRa)}<small>tip trả thợ</small></span><em>${ngoai < 0 ? '−' : '+'}</em>
        <span>${tien(Math.abs(ngoai))}<small>ngoài luồng</small></span><em>=</em>
        <span class="eq" id="shExp">${tien(sua ? 0 : c.expected)}<small>phải có trong tủ</small></span></div>`;

    const m4 = sua ? `<div class="mod wide"><div class="mh"><i>4</i>Đếm tủ & chốt ca</div>
      ${cong}
      <div class="grid3" style="margin-top:12px">
        <div class="field" style="margin:0"><label><b>Tiền đếm được trong tủ</b></label>
          <input class="inp big" id="shCount" data-money inputmode="numeric" value="${soTien(ui.counted)}" placeholder="đếm rồi nhập"></div>
        <div class="field" style="margin:0"><label>Để lại tủ cho ca sau</label>
          <input class="inp big" id="shKeep" data-money inputmode="numeric" value="${soTien(ui.keep != null ? ui.keep : (c ? c.keep : ''))}" placeholder="0"></div>
        <div class="field" style="margin:0"><label>Nộp chủ / rút ra</label><div class="mv num" id="shOut">—</div></div>
      </div>
      <div class="diffbox" id="shDiff"></div>
      <input class="inp" id="shNote" placeholder="Ghi chú (bắt buộc nếu lệch)" value="${esc(ui.note != null ? ui.note : (c ? c.note : ''))}">
      <div class="row" style="margin-top:12px;gap:12px">
        <button class="btn pri" data-act="shiftClose" style="width:auto;padding:13px 28px">🔒 Chốt ca</button>
        ${c ? '<button class="link" data-act="shiftCancel">Thôi, giữ biên bản cũ</button>' : ''}</div>
    </div>` : `<div class="mod wide ${c.diff === 0 ? 'ok' : 'lech'}"><div class="mh"><i>4</i>Đã chốt ca 🔒
        <span class="grow"></span></div>
      <div class="dim" style="margin:-6px 0 10px">${new Date(c.closed_at * 1000).toLocaleString('vi-VN')}${c.by_name ? ' · ' + esc(c.by_name) : ''}</div>
      ${false ? `<div class="diffbox bad" style="margin-bottom:10px">⚠ Sổ đã thay đổi SAU khi chốt (thêm / huỷ hoá đơn, tip, ngoài luồng):
        tủ giờ phải có <b>${tien(sh.expected)}</b>, lúc chốt là ${tien(c.expected)}. ${API.isOwner() ? 'Bấm "Chốt lại" để đếm lại.' : 'Báo chủ quán chốt lại.'}</div>` : ''}
      ${cong}
      <div class="grid3" style="margin-top:12px">
        <div><div class="dim">Đếm được trong tủ</div><div class="mv">${tien(c.counted)}</div></div>
        <div><div class="dim">Để lại tủ</div><div class="mv">${tien(c.keep)}</div></div>
        <div><div class="dim">Nộp chủ / rút ra</div><div class="mv">${tien(c.counted - c.keep)}</div></div>
      </div>
      <div class="diffbox ${c.diff === 0 ? 'ok' : 'bad'}">${c.diff === 0 ? 'Chuẩn ✓ — khớp từng đồng' : (c.diff > 0 ? 'Dư ' : 'Thiếu ') + tien(Math.abs(c.diff))}</div>
      ${c.note ? `<div class="dim">📝 ${esc(c.note)}</div>` : ''}
    </div>`;

    return `<h3 style="margin:18px 0 10px">Chốt ca ${d.date === App.today ? 'hôm nay' : ngay(d.date)}</h3>
      <div class="mods">${m1}${m2}${m3}${m4}</div>`;
  },

  /* ---------------- lương thợ ---------------- */

  /* Mỗi thợ một tab (như mỗi thợ một trang trong file Excel), thêm tab
     Tổng hợp để nhìn cả quỹ lương. */
  payroll(d, ui){
    const dong = d.rows || [];
    const khoa = !!d.closed;
    const thangNay = d.month === (App.today || '').slice(0, 7);
    const t = dong.find(x => x.id === ui.open);
    const tong = k => dong.reduce((a, x) => a + this.payParts(x)[k], 0);
    /* Điện thoại không đủ chỗ cho 9 cột: gom I–V vào một dòng nhỏ dưới tên. */
    const dong5 = (p, hd) => [hd + ' HĐ', 'cứng ' + tienGon(p.base), 'công ' + tienGon(p.wage), p.comm ? 'hoa hồng ' + tienGon(p.comm) : '',
      p.plus ? 'thưởng +' + tienGon(p.plus) : '', p.minus ? 'trừ −' + tienGon(p.minus) : ''].filter(Boolean).join(' · ');
    return `<div class="wrap paywrap">
      ${head('Lương thợ', false, `<input type="month" id="payMonth" class="inp" style="width:auto;padding:8px" value="${esc(d.month)}" max="${esc((App.today || '').slice(0, 7))}">`)}
      ${khoa ? `<div class="card row" style="border-color:var(--ok);padding:12px 16px"><div class="grow">🔒 <b>Đã chốt</b> ${new Date(d.closed.at * 1000).toLocaleString('vi-VN')}${d.closed.by ? ' · ' + esc(d.closed.by) : ''}
          <div class="dim">Bảng giữ nguyên dù sau đó đổi tiền công hay huỷ hoá đơn cũ.</div></div>
        <button class="btn sm" data-act="payReopen">Mở lại</button></div>`
        : `<p class="note">Tạm tính theo mức tiền công đang đặt ở Thiết lập → Dịch vụ${thangNay ? ' · tháng chưa hết, số còn tăng' : ''}.
            Tip đã trả thợ trong ngày nên không cộng vào lương.</p>`}
      ${d.no_barber ? `<p class="note" style="color:var(--warn)">${d.no_barber} hoá đơn trong tháng chưa ghi thợ — không tính vào lương ai. Sửa ở Sổ ngày.</p>` : ''}
      ${!khoa && d.bao_sai ? `<button class="note dashlink" data-act="tab" data-id="bills" style="color:var(--warn)">📣 Tháng này còn ${d.bao_sai} báo sai hoá đơn chưa xử lý — nhầm thợ thì tiền công cũng sai. Bấm để xem ›</button>` : ''}
      ${!khoa && (d.chep || []).length ? `<div class="note paychep"><span class="grow">↻ Tháng này chưa có khoản hằng tháng: ${d.chep.map(x =>
          `<b>${esc(x.name)}</b> ${x.n} khoản`).join(' · ')} <span class="dim">(theo tháng ${[...new Set(d.chep.map(x => x.tu.slice(5) + '/' + x.tu.slice(0, 4)))].map(esc).join(', ')})</span></span>
        <button class="btn sm pri" data-act="payCopy" data-id="0">Chép ${d.chep.length > 1 ? 'cho tất cả' : 'sang tháng này'}</button></div>` : ''}
      <div class="ptabs">
        <button class="${!t ? 'on' : ''}" data-act="payOpen" data-id="0">📊 Tổng hợp</button>
        ${dong.map(x => `<button class="${t && t.id === x.id ? 'on' : ''}" data-act="payOpen" data-id="${x.id}">✂︎ ${esc(x.name)}<small>${tienGon(x.total)}</small></button>`).join('')}
      </div>
      ${t ? this.payBarber(t, khoa) : `<div class="tblwrap"><table class="tbl xl paysum">
        <thead><tr><th>Thợ</th><th class="r">Hoá đơn</th><th class="r">I. Lương cứng</th><th class="r">II. Tiền công</th>
          <th class="r">III. Hoa hồng</th><th class="r">IV. Phụ cấp · thưởng</th><th class="r">V. Trừ</th><th class="r">Thực nhận</th><th>KPI</th></tr></thead>
        <tbody>${dong.map(x => { const p = this.payParts(x); return `<tr data-act="payOpen" data-id="${x.id}">
          <td><b>${esc(x.name)}</b>${x.active ? '' : ' <span class="dim">(nghỉ)</span>'}<span class="mq">${dong5(p, x.bills)}</span></td><td class="r num">${x.bills}</td>
          <td class="r num">${tien(p.base)}</td><td class="r num">${tien(p.wage)}</td><td class="r num">${tien(p.comm)}</td>
          <td class="r num">${tien(p.plus)}</td><td class="r num bad">${p.minus ? '−' + tien(p.minus) : ''}</td>
          <td class="r num"><b>${tien(x.total)}</b></td><td>${this.kpiDots(x)}</td></tr>`; }).join('')}
          <tr class="tot"><td>Tổng quỹ lương<span class="mq">${dong5({base: tong('base'), wage: tong('wage'), comm: tong('comm'), plus: tong('plus'), minus: tong('minus')}, dong.reduce((a, x) => a + x.bills, 0))}</span></td><td class="r num">${dong.reduce((a, x) => a + x.bills, 0)}</td>
            <td class="r num">${tien(tong('base'))}</td><td class="r num">${tien(tong('wage'))}</td><td class="r num">${tien(tong('comm'))}</td>
            <td class="r num">${tien(tong('plus'))}</td><td class="r num bad">${tong('minus') ? '−' + tien(tong('minus')) : ''}</td>
            <td class="r num"><b>${tien(dong.reduce((a, x) => a + x.total, 0))}</b></td><td></td></tr></tbody></table></div>
        <p class="dim">Bấm tên thợ (hoặc tab phía trên) để xem bảng lương chi tiết, KPI, thêm phụ cấp / thưởng / nợ.</p>`}
      <div class="row" style="margin-top:14px;gap:8px">
        ${khoa ? '' : `<button class="btn sm pri" data-act="payClose">🔒 Chốt lương tháng ${esc(d.month.slice(5))}/${esc(d.month.slice(0, 4))}</button>`}
        <button class="btn sm" data-act="payPrint">🖨 In ${t ? 'phiếu lương ' + esc(t.name) : 'bảng tổng hợp'}</button>
        ${!t && dong.length ? '<button class="btn sm" data-act="payPrintAll">🖨 In phiếu từng thợ</button>' : ''}
      </div>
      ${khoa || !t ? '' : this.payLists(d)}
    </div>`;
  },

  /* Tách tổng lương thành 5 phần I–V. */
  payParts(t){
    const plus = t.adjust.filter(a => a.amount > 0).reduce((s, a) => s + a.amount, 0);
    const minus = -t.adjust.filter(a => a.amount < 0).reduce((s, a) => s + a.amount, 0);
    return {base: t.base, wage: t.wage, comm: t.comm, plus, minus};
  },

  /* Gợi ý khi gõ: nhóm hay dùng + nhóm đã có tháng này; nội dung đã từng ghi
     (chọn đúng tên cũ thì ô tiền tự điền theo lần gần nhất). */
  payLists(d){
    const co = new Set(['Phụ cấp', 'Thưởng', 'Bonus', 'Ứng lương', 'Nợ', 'Bảo hiểm']);
    (d.rows || []).forEach(t => (t.adjust || []).forEach(a => a.grp && co.add(a.grp)));
    return `<datalist id="payGrpList">${[...co].map(g => `<option value="${esc(g)}">`).join('')}</datalist>
      <datalist id="payLblList">${(d.goi_y || []).map(x => `<option value="${esc(x.label)}">${x.sign < 0 ? '−' : ''}${tien(x.qty * x.rate)}${x.grp ? ' · ' + esc(x.grp) : ''}</option>`).join('')}</datalist>`;
  },

  /* Khoản IV / V gom theo nhóm: nhóm xếp theo khoản đứng đầu của nhóm,
     khoản không nhóm vào "Khác" (chỉ hiện tên nhóm khi mục có ít nhất một nhóm). */
  payGroups(ds){
    const thu = [], map = {};
    ds.forEach(a => { const g = a.grp || ''; if (!map[g]){ map[g] = []; thu.push(g); } map[g].push(a); });
    const coNhom = thu.some(g => g);
    const ra = thu.filter(g => g).map(g => ({g, ds: map[g]}));
    if (map['']) ra.push({g: coNhom ? 'Khác' : '', ds: map['']});
    return ra;
  },

  /* Ô nhập của một khoản cộng / trừ — dùng chung cho Thêm và Sửa. Khoản mới
     thì giữ mục + nhóm của khoản vừa thêm (App.pay.moi). */
  payAdjFields(a){
    a = a || Object.assign({qty: 1, recurring: 0}, App.pay && App.pay.moi);
    const tru = a.amount < 0 || a.sign < 0;
    return `<select class="inp" name="sign"><option value="1"${tru ? '' : ' selected'}>IV · Cộng (phụ cấp, thưởng, bonus)</option><option value="-1"${tru ? ' selected' : ''}>V · Trừ (nợ, ứng, bảo hiểm)</option></select>
      <div class="grid2" style="gap:8px"><label class="flabel">Nhóm <span class="dim">(gom các khoản cùng loại)</span><input class="inp" name="grp" list="payGrpList" placeholder="vd. Phụ cấp" value="${esc(a.grp || '')}" maxlength="40"></label>
        <label class="flabel">Nội dung<input class="inp" name="label" list="payLblList" placeholder="vd. Tiền xăng, Giặt khăn" value="${esc(a.label || '')}" maxlength="120" required></label></div>
      <div class="grid2" style="gap:8px"><label class="flabel">Số lượng<input class="inp" name="qty" inputmode="numeric" value="${a.qty || 1}"></label>
        <label class="flabel">Đơn giá / số tiền<input class="inp" name="rate" data-money inputmode="numeric" placeholder="vd. 500.000" value="${a.rate || a.amount ? soTien(a.rate || Math.abs(a.amount)) : ''}" required></label></div>
      <select class="inp" name="recurring"><option value="0"${a.recurring ? '' : ' selected'}>Một lần — chỉ tháng này</option><option value="1"${a.recurring ? ' selected' : ''}>Hằng tháng — tháng sau chép lại được</option></select>
      <input class="inp" name="note" placeholder="Ghi chú (không bắt buộc) — vd. ứng ngày 05/12, trả dần 3 tháng" value="${esc(a.note || '')}" maxlength="300">`;
  },

  /* Bảng lương một thợ — dựng như trang Excel: mục I–V, mỗi mục có dòng cộng,
     mỗi dòng có số thứ tự. */
  paySheet(t, khoa){
    const p = this.payParts(t);
    const sua = !khoa && App.pay ? App.pay.edit : null;
    /* Mỗi mục cách mục trên một dòng trống — nhìn tách bạch như file Excel. */
    const gap = '<tr class="gap"><td colspan="6"></td></tr>';
    const themVao = (dau, g) => khoa ? '' : `<button class="link secadd" data-act="payAddIn" data-s="${dau}" data-g="${esc(g)}" title="Thêm khoản vào ${g ? 'nhóm ' + esc(g) : 'mục này'}">+ thêm</button>`;
    const sec = (so, ten, dau) => `${so === 'I' ? '' : gap}<tr class="sec"><td colspan="6">${so}. ${ten}${dau ? themVao(dau, '') : ''}</td></tr>`;
    const keo = !khoa && !sua;          // đang mở khung sửa thì không kéo: khoản đang sửa không nằm trong bảng
    const cong = (ten, v, am) => `<tr class="tot"><td colspan="4">${ten}</td><td class="r num">${am && v ? '−' : ''}${tien(v)}</td><td></td></tr>`;
    const trong = '<tr><td colspan="6" class="dim">Chưa có.</td></tr>';
    const congTien = t.rows.filter(r => !r.comm_pct), hh = t.rows.filter(r => r.comm_pct);
    /* Khoản IV / V: kéo ô # (⠿) để đổi chỗ trong cùng mục. */
    const adj = (all, am) => { let so = 0; return this.payGroups(all).map(({g, ds}) => {
      const tong = ds.reduce((x, a) => x + Math.abs(a.amount), 0);
      const nhieuNhom = this.payGroups(all).length > 1;
      const dau = g ? `<tr class="subgrp" data-sec="${am ? 'V' : 'IV'}" data-g="${esc(g)}"><td class="stt">${keo && nhieuNhom && ds[0].grp ? '<span class="dragh" title="Giữ và kéo để đổi chỗ cả nhóm">⠿</span>' : ''}</td><td colspan="3">${esc(g)} <span class="dim">· ${ds.length} khoản</span>${ds[0].grp ? themVao(am ? -1 : 1, ds[0].grp) : ''}</td><td class="r num${am ? ' bad' : ''}">${am ? '−' : ''}${tien(tong)}</td><td></td></tr>` : '';
      return dau + ds.map((a, k) => { const i = so++; return sua === a.id
      ? `<tr class="adjedit"><td colspan="6"><form class="payAdjEdit adjform" data-id="${a.id}" autocomplete="off">
          <b>Sửa khoản ${i + 1}</b>${this.payAdjFields(a)}
          <div class="row" style="gap:8px"><button type="button" class="btn sm bad" data-act="payAdjDel" data-id="${a.id}">× Xoá khoản</button>
            <button type="button" class="btn sm" data-act="payAdjEditOff">Thôi</button>
            <button class="btn sm pri grow" type="submit">Lưu</button></div></form></td></tr>`
      : `<tr class="adjrow${g ? ' ingrp' : ''}" data-sec="${am ? 'V' : 'IV'}" data-grp="${esc(a.grp || '')}" data-id="${a.id}">
      <td class="stt">${keo && ds.length > 1 ? '<span class="dragh" title="Giữ và kéo để đổi chỗ trong nhóm">⠿</span>' : ''}<span class="sttn">${i + 1}</span></td>
      <td>${!khoa ? `<span class="adjlbl" data-act="payAdjEdit" data-id="${a.id}" title="Bấm để sửa / xoá">${esc(a.label)}</span>` : esc(a.label)}
        <span class="badge${a.recurring ? '' : ' mot'}">${a.recurring ? 'hằng tháng' : '1 lần'}</span>
        ${!khoa ? `<button class="adjpen" data-act="payAdjEdit" data-id="${a.id}" title="Sửa / xoá" aria-label="Sửa ${esc(a.label)}">✎</button>` : ''}${(a.qty || 1) > 1 ? `<span class="mq">${a.qty} × ${tien(a.rate)}</span>` : ''}</td>
      <td class="r num">${a.qty || 1}</td><td class="r num">${tien(a.rate || Math.abs(a.amount))}</td>
      <td class="r num${am ? ' bad' : ''}">${am ? '−' : ''}${tien(Math.abs(a.amount))}</td>
      <td class="pnote">${esc(a.note || '')}</td></tr>`; }).join(''); }).join(''); };
    return `<table class="tbl xl sheet">
      <thead><tr><th class="stt">#</th><th>Khoản</th><th class="r">SL / Doanh số</th><th class="r">Đơn giá / %</th><th class="r">Thành tiền</th><th class="pnote">Ghi chú</th></tr></thead>
      <tbody>
        ${sec('I', 'Lương cứng')}
        <tr><td class="stt">1</td><td>Lương cứng tháng</td><td class="r num">1</td><td class="r num">${tien(t.base)}</td><td class="r num">${tien(t.base)}</td><td></td></tr>
        ${sec('II', 'Tiền công dịch vụ (theo lượt)')}
        ${congTien.map((r, i) => `<tr><td class="stt">${i + 1}</td><td>${esc(r.name)}<span class="mq">${r.qty} × ${r.rate ? tien(r.rate) : 'chưa đặt giá'}</span></td><td class="r num">${r.qty}</td>
          <td class="r num">${r.rate ? tien(r.rate) : '<span class="dim">chưa đặt</span>'}</td><td class="r num">${r.wage ? tien(r.wage) : ''}</td><td></td></tr>`).join('')
          || '<tr><td colspan="6" class="dim">Chưa có lượt nào.</td></tr>'}
        ${cong('Cộng II', p.wage)}
        ${sec('III', 'Hoa hồng hoá chất · sản phẩm (% doanh số)')}
        ${hh.map((r, i) => `<tr><td class="stt">${i + 1}</td><td>${esc(r.name)}<span class="mq">${r.comm_pct}% của ${tien(r.sales)}</span></td><td class="r num">${tien(r.sales)}</td>
          <td class="r num">${r.comm_pct}%</td><td class="r num">${tien(r.comm)}</td><td></td></tr>`).join('')
          || '<tr><td colspan="6" class="dim">Chưa bán hoá chất / sản phẩm nào.</td></tr>'}
        ${cong('Cộng III', p.comm)}
        ${sec('IV', 'Phụ cấp · thưởng · bonus', 1)}
        ${adj(t.adjust.filter(a => a.amount > 0), false) || trong}
        ${cong('Cộng IV', p.plus)}
        ${sec('V', 'Khoản trừ — nợ · ứng · bảo hiểm', -1)}
        ${adj(t.adjust.filter(a => a.amount < 0), true) || trong}
        ${cong('Cộng V', p.minus, true)}
        ${gap}<tr class="net"><td colspan="4">THỰC NHẬN = I + II + III + IV − V</td><td class="r num">${tien(t.total)}</td><td></td></tr>
      </tbody></table>
      <div class="dim" style="margin-top:6px">${t.bills} hoá đơn · doanh thu ${tien(t.revenue)}${t.tip ? ` · tip đã nhận trong ngày ${tien(t.tip)} (không tính lại)` : ''}</div>`;
  },

  payBarber(t, khoa){
    const kpi = this.kpiList(t);
    return `<div class="paygrid"><div class="card" style="padding:12px">
        <h3 style="margin:2px 2px 10px">Bảng lương ${esc(t.name)} — tháng ${esc(App.data.payroll.month.slice(5))}/${esc(App.data.payroll.month.slice(0, 4))}</h3>
        ${this.paySheet(t, khoa)}
      </div><div>
      ${khoa ? '' : `<div class="card"><h3>➕ Thêm khoản cộng / trừ</h3>
        <form id="payAdjForm" class="adjform" data-barber="${t.id}" autocomplete="off">
          ${this.payAdjFields(null)}
          <div class="dim" id="payGoiY" hidden></div>
          <button class="btn sm pri" type="submit">Thêm vào bảng</button>
        </form>
        <button class="btn sm" data-act="payCopy" data-id="${t.id}" style="margin-top:10px">↻ Chép các khoản hằng tháng từ tháng trước</button>
      </div>`}
      <div class="card"><h3>🎯 KPI ${t.kpi && t.kpi.from && t.kpi.from !== App.data.payroll.month ? `<span class="dim" style="font-weight:400">(KPI tháng ${esc(t.kpi.from.slice(5))}/${esc(t.kpi.from.slice(0, 4))})</span>` : ''}</h3>
        <form id="kpiForm" data-barber="${t.id}">
          ${kpi.map(x => {
            const pct = x.goal ? Math.min(100, Math.round(x.now / x.goal * 100)) : 0;
            return `<div class="kpi${x.goal && x.now >= x.goal ? ' hit' : ''}">
              <div class="row"><span class="grow">${esc(x.ten)}</span>
                <b class="num">${x.laTien ? tienGon(x.now) : x.now}</b><span class="dim">/</span>
                ${khoa ? `<span class="num">${x.laTien ? tienGon(x.goal) : x.goal}</span>`
                  : `<input class="inp mini" name="${x.key}" ${x.laTien ? 'data-money' : ''} inputmode="numeric" value="${x.goal ? (x.laTien ? soTien(x.goal) : x.goal) : ''}" placeholder="mục tiêu">`}</div>
              ${x.goal ? `<div class="bar"><i style="width:${pct}%;${x.now >= x.goal ? 'background:var(--ok)' : ''}"></i></div>
                <div class="dim">${x.now >= x.goal ? '✓ Đạt' : 'Còn ' + (x.laTien ? tien(x.goal - x.now) : (x.goal - x.now))}</div>` : ''}
            </div>`;
          }).join('')}
          ${khoa ? '' : '<button class="btn sm" type="submit" style="margin-top:8px">Lưu KPI</button>'}
        </form></div>
    </div></div>`;
  },

  /* KPI: 4 chỉ số giống cột "Tổng" ở bảng lương tay — đạt thì xanh. */
  kpiList(t){
    const k = t.kpi || {}, n = t.kpi_now || {};
    return [['cuts', 'Đầu cắt', false], ['combo', 'Combo', false], ['chem', 'Doanh thu hoá chất', true], ['prod', 'Doanh thu sản phẩm', true]]
      .map(([key, ten, laTien]) => ({key, ten, laTien, now: n[key] || 0, goal: k[key] || 0}));
  },
  kpiDots(t){
    return this.kpiList(t).filter(x => x.goal).map(x =>
      `<span class="kdot${x.now >= x.goal ? ' hit' : ''}" title="${esc(x.ten)}: ${x.laTien ? tien(x.now) : x.now} / ${x.laTien ? tien(x.goal) : x.goal}"></span>`).join('')
      || '<span class="dim">—</span>';
  },

  /* ---------------- bảng tin: thông báo · việc ở tiệm · khuyến mãi ---------------- */

  /* Mất mạng / hoá đơn chờ gửi — đầu màn Bán hàng và Sổ ngày. */
  queueBar(q, mo){
    const cho = q.filter(x => x.status === 'wait'), loi = q.filter(x => x.status === 'err');
    const mat = navigator.onLine === false;
    if (!q.length && !mat) return '';
    return `<div class="qbar${loi.length ? ' bad' : ''}">
      ${mat ? '<div><b>📴 Đang mất mạng</b> — vẫn tính tiền được: hoá đơn lưu trên máy này, có mạng sẽ tự gửi. Đừng xoá dữ liệu trình duyệt.</div>' : ''}
      ${q.length ? `<div class="row" style="gap:8px;flex-wrap:wrap">
        <span class="grow">${cho.length ? `⏳ <b>${cho.length}</b> hoá đơn chờ gửi` : ''}${cho.length && loi.length ? ' · ' : ''}${loi.length ? `⚠ <b>${loi.length}</b> hoá đơn gửi không được` : ''}</span>
        <button class="chip" data-act="qSend">Gửi ngay</button>
        <button class="chip" data-act="qToggle">${mo ? 'Ẩn' : 'Xem'}</button></div>
        ${mo ? `<div class="qlist">${q.map(x => `<div class="qrow">
          <div class="grow"><b>${esc(x.label)}</b> · ${tien(x.total)} <span class="dim">· ${new Date(x.at).toLocaleString('vi-VN', {hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit'})}</span>
            ${x.status === 'err' ? `<div style="color:var(--bad);font-size:12.5px">${esc(x.err)}</div>
              <div class="dim" style="font-size:12px">Nhập lại tay hoá đơn này (hoặc nhờ chủ ghi bù) rồi bấm Bỏ.</div>` : '<div class="dim" style="font-size:12px">chờ có mạng</div>'}</div>
          ${x.status === 'err' ? `<button class="link bad" data-act="qDrop" data-ref="${esc(x.ref)}">Bỏ</button>` : ''}</div>`).join('')}</div>` : ''}` : ''}
    </div>`;
  },

  /* Dải nhắc "có thông báo mới" đầu các màn chính. */
  noticeBar(){
    const n = (App.badge || {}).notices || 0;
    return n ? `<button class="note dashlink newnotice" data-act="tab" data-id="board">📢 Có ${n} thông báo mới của chủ tiệm — bấm để đọc ›</button>` : '';
  },

  board(d, ui){
    const owner = API.isOwner();
    const chuaDoc = d.notices.filter(n => !n.read).length;
    const viecCon = d.tasks.filter(t => !t.done).length;
    return `<div class="wrap">
      ${head('Bảng tin', false, `<button class="chip" data-act="reload">↻</button>`)}
      <div class="boardgrid"><div>
        <div class="card">
          <div class="row" style="margin-bottom:8px"><h3 class="grow" style="margin:0">📢 Thông báo${chuaDoc ? ` <span class="badge bad">${chuaDoc} chưa đọc</span>` : ''}</h3>
            ${owner ? `<button class="chip" data-act="ntNew">+ Thông báo</button>` : ''}</div>
          ${owner && ui.ntEdit === 0 ? this.noticeForm({id: 0, title: '', body: '', pinned: 0, start_date: '', end_date: ''}) : ''}
          ${d.notices.length ? d.notices.map(n => owner && ui.ntEdit === n.id ? this.noticeForm(n) : this.noticeCard(n, owner)).join('')
            : '<div class="dim">Chưa có thông báo nào.</div>'}
        </div>
        <div class="card">
          <div class="row" style="margin-bottom:8px"><h3 class="grow" style="margin:0">✅ Việc hôm nay
              <span class="dim" style="font-weight:400">${d.tasks.length - viecCon}/${d.tasks.length} xong</span></h3>
            <button class="chip" data-act="tkNew">+ Thêm việc</button>
            ${owner ? `<button class="chip" data-act="go:tasks">Quản lý ›</button>` : ''}</div>
          ${owner && d.week && d.week.total ? `<div class="dim" style="margin:-2px 0 8px">Tuần này: xong ${d.week.done}/${d.week.total}${d.week.missed.length
              ? ` · <span style="color:var(--bad)">bỏ lỡ ${d.week.missed.length}</span>` : ''}</div>` : ''}
          ${ui.tkNew ? this.taskForm({id: 0, title: '', steps: '', who: 'all', repeat: 'once', days: [], every_n: 7,
                                       start_date: App.today, end_date: '', part: '', need_photo: 0, active: 1}, d.barbers, owner) : ''}
          ${d.tasks.length ? d.tasks.map(t => this.taskItem(t, ui)).join('')
            : `<div class="dim">Hôm nay không có việc nào.${owner ? ' Bấm "+ Thêm việc" để đặt việc (vd. sáng thứ 3 vệ sinh tiệm).' : ''}</div>`}
        </div>
      </div><div>
        ${this.tierDiscCard(false, d.tiers)}
        ${this.promoBoard(d)}
        ${d.programs.length ? `<div class="card"><h3>🎁 Quà theo mốc</h3>${d.programs.map(p => `
          <div class="bitem"><b>${esc(p.name)}</b>
            <div class="dim">${esc(kindName(p.kind))}${p.repeat && p.steps.length > 1 ? ' · lặp lại sau mốc cuối' : ''}${p.end_date ? ' · đến ' + ngay(p.end_date) : ''}</div>
            <ul class="perks">${p.steps.map(s => `<li>Lần ${s.at}: ${esc(s.gift)}</li>`).join('')}</ul></div>`).join('')}</div>` : ''}
        ${d.tiers.length ? `<div class="card"><h3>🏅 Hạng thành viên</h3>${tierPanel(d.tiers, null, 0, false)}</div>` : ''}
      </div></div>
    </div>`;
  },

  noticeCard(n, owner){
    return `<div class="notice${n.read ? '' : ' unread'}${n.state !== 'on' ? ' void' : ''}">
      <div class="row"><b class="grow">${n.pinned ? '📌 ' : ''}${esc(n.title)}</b>
        ${n.state === 'soon' ? `<span class="badge">hiện từ ${ngayNgan(n.start_date)}</span>` : n.state === 'off' ? '<span class="badge">đã hết hiện</span>' : ''}</div>
      ${n.body ? `<div class="nbody">${esc(n.body)}</div>` : ''}
      <div class="dim" style="font-size:12px;margin-top:6px">${esc(n.by || 'Chủ tiệm')} · ${esc(n.at)}${n.end_date ? ' · hiện đến ' + ngay(n.end_date) : ''}</div>
      ${owner ? `<div class="dim" style="font-size:12.5px;margin-top:6px">
          ${n.readers.length ? '✓ Đã đọc: ' + n.readers.map(r => `${esc(r.name)} <span style="opacity:.7">(${esc(r.at)})</span>`).join(', ') : ''}
          ${n.unread.length ? `<div style="color:var(--warn)">Chưa đọc: ${n.unread.map(esc).join(', ')}</div>` : n.readers.length ? '' : 'Chưa có tài khoản nhân viên nào.'}</div>
        <div class="row" style="margin-top:6px"><button class="link" data-act="ntEdit" data-id="${n.id}">Sửa</button>
          <button class="link bad" data-act="ntDel" data-id="${n.id}">Xoá</button></div>`
      : n.read ? '<div class="dim" style="margin-top:6px;color:var(--ok)">✓ Bạn đã đọc</div>'
               : `<button class="btn sm pri" data-act="ntRead" data-id="${n.id}" style="margin-top:8px;width:auto">✓ Tôi đã đọc</button>`}
    </div>`;
  },

  noticeForm(n){
    return `<form class="erow" id="noticeForm" data-id="${n.id}">
      <label>Tiêu đề</label><input name="title" value="${esc(n.title)}" placeholder="vd. Từ 15/10 giá cắt lên 170k" maxlength="150" required>
      <label style="margin-top:8px">Nội dung</label><textarea name="body" rows="4" placeholder="Viết rõ để nhân viên đọc là hiểu, không phải hỏi lại">${esc(n.body)}</textarea>
      <div class="grid2">
        <div><label>Hiện từ ngày (trống = ngay)</label><input type="date" name="start_date" value="${esc(n.start_date)}"></div>
        <div><label>Hiện đến hết ngày (trống = luôn hiện)</label><input type="date" name="end_date" value="${esc(n.end_date)}"></div>
      </div>
      <label class="check" style="margin-top:10px;display:flex;gap:8px;align-items:center;font-size:13.5px;color:var(--tx)">
        <input type="checkbox" name="pinned" value="1"${n.pinned ? ' checked' : ''}> Ghim lên đầu</label>
      ${n.id ? `<label class="check" style="display:flex;gap:8px;align-items:center;font-size:13.5px;color:var(--tx)">
        <input type="checkbox" name="reread" value="1"> Nội dung đổi quan trọng — bắt mọi người bấm "đã đọc" lại</label>` : ''}
      <div class="row" style="margin-top:10px"><button class="btn sm pri" type="submit">${n.id ? 'Lưu' : 'Đăng thông báo'}</button>
        <button class="link" type="button" data-act="ntCancel">Huỷ</button></div>
    </form>`;
  },

  /* Một việc trong danh sách hôm nay. Bấm vào thì mở ra: các bước, ghi chú,
     ảnh, nút "Xong". */
  taskItem(t, ui){
    const key = t.id + '|' + t.due;
    const mo = ui.tkOpen === key;
    const buoi = {sang: 'Sáng', chieu: 'Chiều', toi: 'Cuối ngày'}[t.part];
    const buoc = String(t.steps || '').split('\n').filter(Boolean);
    const tick = (ui.tkSteps || {})[key] || {};
    const anh = (ui.tkPhoto || {})[key];
    const meta = [t.who_name, buoi, t.repeat !== 'once' ? lapNgan(t.repeat) : '', t.need_photo ? '📷 cần ảnh' : ''].filter(Boolean).join(' · ');
    if (t.done) return `<div class="task done">
      <div class="row"><span class="tbox on">✓</span><div class="grow"><b>${esc(t.title)}</b>
        <div class="dim">${esc(t.done.by || '?')} · ${esc(t.done.time)}${t.late ? ` · làm bù lượt ${thuCua(t.due)} ${ngayNgan(t.due)}` : ''}${t.done.note ? ' · ' + esc(t.done.note) : ''}</div></div>
        ${t.done.photo ? `<button class="chip" data-act="tkPhotoView" data-id="${t.done.id}">📷 Ảnh</button>` : ''}
        ${t.can_undo ? `<button class="link" data-act="tkUndo" data-id="${t.done.id}">Bỏ</button>` : ''}</div></div>`;
    return `<div class="task${t.mine ? ' mine' : ''}${t.late ? ' late' : ''}${mo ? ' open' : ''}">
      <button class="row trow" data-act="tkOpen" data-k="${esc(key)}"><span class="tbox"></span><div class="grow" style="text-align:left">
        <b>${esc(t.title)}</b>
        <div class="dim">${esc(meta)}${t.late ? ` · <span style="color:var(--bad)">⚠ trễ ${t.late} ngày (lượt ${thuCua(t.due)} ${ngayNgan(t.due)})</span>` : ''}</div></div>
        <span class="dim">${mo ? '▾' : '›'}</span></button>
      ${mo ? `<div class="tbody">
        ${buoc.length ? `<div class="tsteps">${buoc.map((b, i) => `<label class="check"><input type="checkbox" data-tkstep="${i}" data-k="${esc(key)}"${tick[i] ? ' checked' : ''}> ${esc(b)}</label>`).join('')}</div>` : ''}
        <input class="inp" id="tkNote" placeholder="Ghi chú (không bắt buộc) — vd. hết nước lau kính" maxlength="300" value="${esc((ui.tkNote || {})[key] || '')}" data-k="${esc(key)}">
        <div class="row" style="margin-top:8px;gap:8px;flex-wrap:wrap">
          <label class="chip" style="cursor:pointer">📷 ${anh ? 'Chụp lại' : t.need_photo ? 'Chụp ảnh (bắt buộc)' : 'Thêm ảnh'}
            <input type="file" accept="image/*" capture="environment" id="tkPhoto" data-k="${esc(key)}" hidden></label>
          ${anh ? `<img src="${anh}" class="tthumb" alt="ảnh">` : ''}
        </div>
        <div class="row" style="margin-top:10px">
          <button class="btn sm pri" data-act="tkDone" data-id="${t.id}" data-due="${t.due}" data-k="${esc(key)}"
            ${(buoc.length && buoc.some((b, i) => !tick[i])) || (t.need_photo && !anh) ? 'disabled' : ''}>✓ Xong</button>
          <span class="dim grow" style="font-size:12.5px">${buoc.length && buoc.some((b, i) => !tick[i]) ? 'Tick hết các bước rồi bấm Xong' : t.need_photo && !anh ? 'Chụp ảnh rồi bấm Xong' : ''}</span>
          ${t.can_del ? `<button class="link bad" data-act="tkDel" data-id="${t.id}">Xoá việc</button>` : ''}
        </div></div>` : ''}
    </div>`;
  },

  /* Form đặt việc. Chủ đặt được việc lặp; nhân viên chỉ việc làm một lần.
     Ô nào hiện tuỳ cách lặp — đổi bằng CSS (data-rep), không vẽ lại. */
  taskForm(t, barbers, owner){
    const sel = (v, cur) => v === cur ? ' selected' : '';
    const nguoi = [['all', 'Cả tiệm'], ['counter', 'Quầy'], ['owner', 'Chủ tiệm']].concat((barbers || []).map(b => ['b:' + b.id, '✂︎ ' + b.name]));
    return `<form class="erow taskform" id="taskForm" data-id="${t.id}" data-rep="${esc(t.repeat)}">
      <label>Việc gì</label><input name="title" value="${esc(t.title)}" maxlength="120" required
        placeholder="${owner ? 'vd. Vệ sinh tiệm' : 'vd. Hết sáp Reuzel, cần mua thêm'}">
      <div class="grid2">
        <div><label>Ai làm</label><select name="who">${nguoi.map(([v, n]) => `<option value="${v}"${sel(v, t.who)}>${esc(n)}</option>`).join('')}</select></div>
        <div><label>Buổi</label><select name="part">${[['', 'Trong ngày'], ['sang', 'Sáng (đầu ca)'], ['chieu', 'Chiều'], ['toi', 'Cuối ngày']]
          .map(([v, n]) => `<option value="${v}"${sel(v, t.part)}>${n}</option>`).join('')}</select></div>
        ${owner ? `<div><label>Lặp lại</label><select name="repeat" id="tkRepeat">${[['once', 'Một lần'], ['daily', 'Hằng ngày'], ['weekly', 'Hằng tuần'],
          ['monthly', 'Hằng tháng'], ['every', 'Mỗi N ngày']].map(([v, n]) => `<option value="${v}"${sel(v, t.repeat)}>${n}</option>`).join('')}</select></div>` : ''}
        <div><label class="r-once">Ngày làm</label><label class="r-rep">Bắt đầu từ</label>
          <input type="date" name="start_date" value="${esc(t.start_date)}"${owner ? '' : ` min="${esc(App.today)}"`}></div>
        <div class="r-every"><label>Mỗi bao nhiêu ngày</label><input name="every_n" inputmode="numeric" value="${esc(t.every_n || 7)}"></div>
        <div class="r-monthly"><label>Ngày trong tháng (vd. 1, 15)</label><input name="mdays" value="${t.repeat === 'monthly' ? esc(t.days.join(', ')) : '1'}"></div>
        ${owner ? `<div class="r-rep"><label>Đến ngày (trống = mãi)</label><input type="date" name="end_date" value="${esc(t.end_date)}"></div>` : ''}
      </div>
      <div class="r-weekly"><label style="margin-top:8px">Thứ</label><div class="wdpick">${[1, 2, 3, 4, 5, 6, 0].map(i =>
        `<label><input type="checkbox" name="wd" value="${i}"${t.repeat === 'weekly' && t.days.includes(i) ? ' checked' : ''}><span>${THU[i]}</span></label>`).join('')}</div></div>
      <label style="margin-top:8px">Các bước (mỗi dòng một bước — phải tick hết mới bấm Xong được; để trống nếu không cần)</label>
      <textarea name="steps" rows="3" placeholder="Lau gương&#10;Rửa bồn gội&#10;Quét tóc gầm ghế">${esc(t.steps)}</textarea>
      <label class="check" style="margin-top:10px;display:flex;gap:8px;align-items:center;font-size:13.5px;color:var(--tx)">
        <input type="checkbox" name="need_photo" value="1"${t.need_photo ? ' checked' : ''}> Bắt buộc chụp ảnh khi xong</label>
      ${owner && t.id ? `<label class="check" style="display:flex;gap:8px;align-items:center;font-size:13.5px;color:var(--tx)">
        <input type="checkbox" name="active" value="1"${t.active ? ' checked' : ''}> Đang dùng (bỏ tick = tạm tắt, vẫn giữ lịch sử)</label>` : ''}
      <div class="row" style="margin-top:10px"><button class="btn sm pri" type="submit">${t.id ? 'Lưu' : 'Thêm việc'}</button>
        <button class="link" type="button" data-act="tkCancel">Huỷ</button></div>
    </form>`;
  },

  /* Chủ: mọi việc + lịch sử 4 tuần. */
  tasks(d, ui){
    const theoNgay = {};
    d.history.forEach(h => { if (!h.future) (theoNgay[h.due] = theoNgay[h.due] || []).push(h); });
    const ngays = Object.keys(theoNgay).sort().reverse();
    const bo = d.history.filter(h => !h.done && !h.today && !h.future).length;
    const xong = d.history.filter(h => h.done).length;
    return `<div class="wrap">
      ${head('Việc ở tiệm', true, `<button class="chip" data-act="tkNewAll">+ Thêm việc</button>`)}
      <p class="note">Việc lặp lại (vd. sáng thứ 3 vệ sinh tiệm) tự hiện ở <b>Bảng tin</b> của mọi tài khoản đúng ngày.
        Ai làm xong thì tick — app ghi tên và giờ. Lượt chưa làm thì hiện <b style="color:var(--bad)">trễ</b> cho tới khi làm bù hoặc tới lượt kế.
        Ảnh giữ ${30} ngày rồi tự xoá.</p>
      ${ui.tkEdit === 0 ? this.taskForm({id: 0, title: '', steps: '', who: 'all', repeat: 'weekly', days: [], every_n: 7,
                                         start_date: d.today, end_date: '', part: 'sang', need_photo: 0, active: 1}, d.barbers, true) : ''}
      <div class="list" style="margin-bottom:16px">${d.rows.length ? d.rows.map(t => ui.tkEdit === t.id
        ? `<div style="padding:8px">${this.taskForm(t, d.barbers, true)}</div>`
        : `<div class="item${t.active ? '' : ' void'}"><div class="grow"><b>${esc(t.title)}</b>
            <div class="sub">${esc(lapText(t))} · ${esc(t.who_name)}${t.need_photo ? ' · 📷 cần ảnh' : ''}${t.active ? '' : ' · <b>đang tắt</b>'}</div>
            ${t.steps ? `<div class="sub" style="opacity:.8">${esc(t.steps.split('\n').join(' → '))}</div>` : ''}</div>
          <button class="link" data-act="tkEdit" data-id="${t.id}">Sửa</button>
          <button class="link bad" data-act="tkDel" data-id="${t.id}">Xoá</button></div>`).join('')
        : '<div class="item dim">Chưa có việc nào.</div>'}</div>
      <h3>Lịch sử 4 tuần <span class="dim" style="font-weight:400">· xong ${xong}${bo ? ` · <span style="color:var(--bad)">bỏ lỡ ${bo}</span>` : ''}</span></h3>
      ${ngays.length ? ngays.map(n => `<div class="hday"><div class="hdate">${thuCua(n)} ${ngay(n)}</div>
        ${theoNgay[n].map(h => `<div class="hrow">
          <span class="${h.done ? 'ok' : h.today ? 'dim' : 'bad'}">${h.done ? '✓' : h.today ? '…' : '✗'}</span>
          <span class="grow">${esc(h.title)} <span class="dim">· ${esc(h.who_name)}</span></span>
          <span class="dim">${h.done ? esc((h.done.by || '?') + ' · ' + h.done.time) + (h.done.note ? ' · ' + esc(h.done.note) : '') : h.today ? 'hôm nay chưa làm' : 'bỏ lỡ'}</span>
          ${h.done && h.done.photo ? `<button class="chip" data-act="tkPhotoView" data-id="${h.done.id}">📷</button>` : ''}</div>`).join('')}</div>`).join('')
        : '<div class="dim">Chưa có lượt việc nào.</div>'}
    </div>`;
  },

  /* Khuyến mãi trên bảng tin: đang chạy · sắp tới · vừa hết (7 ngày). */
  /* Công tắc chung "giảm giá theo hạng" — ở màn Hạng và trên Bảng tin.
     Nhân viên chỉ xem: đang giảm bao nhiêu, hay đang tạm tắt. */
  tierDiscCard(full, tiers){
    const on = App.tierDisc !== false, owner = API.isOwner();
    const muc = (tiers || []).filter(t => t.disc_pct > 0).map(t => esc(t.name) + ' −' + t.disc_pct + '%').join(' · ');
    return `<div class="card tdcard${on ? '' : ' off'}">
      <div class="row"><h3 class="grow" style="margin:0">🏅 Giảm giá theo hạng thành viên</h3>
        ${owner ? congTac('tierDiscToggle', 0, on) : `<span class="badge${on ? '' : ' warn'}"${on ? ' style="color:var(--ok)"' : ''}>${on ? 'đang áp dụng' : 'tạm tắt'}</span>`}</div>
      <div class="dim" style="margin-top:6px;font-size:13px">${on
        ? (muc ? muc + ' — app tự trừ khi tính tiền.' : 'App tự trừ % của hạng khi tính tiền.') + (full ? ' Tắt đi thì mọi khách trả giá gốc (vẫn giữ hạng, vẫn tích mốc quà).' : '')
        : '<b style="color:var(--warn)">Đang tạm tắt</b> — khách hạng nào cũng trả giá gốc. Hạng và mốc quà vẫn tính bình thường; khuyến mãi vẫn dùng được.'}</div>
    </div>`;
  },

  promoBoard(d){
    const owner = API.isOwner();
    const on = d.promos.filter(p => p.state === 'on'), soon = d.promos.filter(p => p.state === 'soon'),
          off = d.promos.filter(p => p.state === 'off'), paused = d.promos.filter(p => p.state === 'paused');
    const ten = {}; d.services.forEach(s => { ten[s.id] = s.name; });
    const conLai = p => {
      if (!p.end_date) return 'không giới hạn ngày';
      const n = Math.round((new Date(p.end_date + 'T00:00:00') - new Date(d.today + 'T00:00:00')) / 864e5);
      return 'đến hết ' + ngay(p.end_date) + (n === 0 ? ' · <b style="color:var(--warn)">hôm nay là ngày cuối</b>' : ` · còn ${n + 1} ngày`);
    };
    const the = (p, cls) => `<div class="promo ${cls}">
      <div class="row"><b class="grow">${esc(p.name)}</b><span class="pval">−${p.kind === 'pct' ? p.value + '%' : tienGon(p.value)}</span>
        ${owner && cls !== 'off' ? congTac('promoToggle', p.id, cls !== 'paused') : ''}</div>
      <div class="dim" style="font-size:12.5px">${cls === 'soon' ? 'Bắt đầu ' + ngay(p.start_date) + (p.end_date ? ' → ' + ngay(p.end_date) : '')
        : cls === 'off' ? 'Đã kết thúc ' + ngay(p.end_date) + ' — <b>không áp nữa</b>'
        : cls === 'paused' ? '<b>Đang tắt</b> — quầy không chọn được, nhân viên không thấy' : conLai(p)}</div>
      ${cls !== 'off' && cls !== 'paused' ? `<ul class="perks">${promoConds(p, ten).map(x => `<li>${x}</li>`).join('')}</ul>
        ${p.pitch ? `<div class="pitch">💬 ${esc(p.pitch)}</div>` : ''}` : ''}
    </div>`;
    return `<div class="card"><h3>🏷 Khuyến mãi</h3>
      ${on.length ? on.map(p => the(p, 'on')).join('') : '<div class="dim">Hiện không có khuyến mãi nào đang chạy.</div>'}
      ${soon.length ? `<div class="dim" style="margin:12px 0 6px;font-weight:600">Sắp diễn ra</div>${soon.map(p => the(p, 'soon')).join('')}` : ''}
      ${off.length ? `<div class="dim" style="margin:12px 0 6px;font-weight:600">Vừa kết thúc</div>${off.map(p => the(p, 'off')).join('')}` : ''}
      ${paused.length ? `<div class="dim" style="margin:12px 0 6px;font-weight:600">Đang tắt (chỉ chủ thấy)</div>${paused.map(p => the(p, 'paused')).join('')}` : ''}
    </div>`;
  },

  /* ---------------- khuyến mãi giảm giá ---------------- */

  promos(r){
    const rows = r.rows;
    return `<div class="wrap">
      ${head('Khuyến mãi giảm giá', true)}
      <p class="note">Quầy chọn khuyến mãi lúc tính tiền. <b>Điều kiện</b> nào đặt ở đây thì app tự kiểm — khách không đủ điều kiện
        thì khuyến mãi bị làm mờ, quầy không chọn được. Điều kiện app không kiểm được (follow fanpage, mang thẻ HSSV…) thì ghi vào
        "Điều kiện khác" để nhân viên tự kiểm. Mọi khuyến mãi đều hiện ở <b>Bảng tin</b> cho nhân viên đọc.
        <b>Không cộng dồn</b> với giảm theo hạng — app tự lấy mức có lợi hơn cho khách.</p>
      ${rows.map(p => this.promoRow(p, r)).join('')}
      ${this.promoRow({id: 0, name: '', kind: 'pct', value: '', start_date: '', end_date: '', active: 1, svc: [], wd: [],
                       time_from: '', time_to: '', min_total: 0, new_only: 0, once_per: 0, cond_note: '', pitch: ''}, r)}
    </div>`;
  },

  promoRow(p, r){
    const dung = (r.used || {})[p.id] || 0;
    const sv = (r.services || []).filter(s => s.active && s.discountable);
    const ck = (ten, on, nhan) => `<label class="check" style="display:flex;gap:8px;align-items:center;font-size:13.5px;color:var(--tx)">
      <input type="checkbox" name="${ten}" value="1"${on ? ' checked' : ''}> ${nhan}</label>`;
    const coDk = p.svc.length || p.wd.length || p.time_from || p.time_to || p.min_total || p.new_only || p.once_per || p.cond_note || p.pitch;
    const nay = App.today;
    const tt = !p.active ? '<span class="badge">đã tắt</span>'
      : p.running ? '<span class="badge" style="color:var(--ok)">đang chạy</span>'
      : p.start_date > nay ? `<span class="badge warn">chờ tới ${ngayNgan(p.start_date)}</span>` : '<span class="badge">đã hết hạn</span>';
    return `<form class="erow${p.id && !p.running ? ' void' : ''}" data-promo="${p.id}">
      <div class="row"><b class="grow">${p.id ? esc(p.name) : 'Thêm khuyến mãi'}</b>
        ${p.id ? `<span class="dim" style="font-size:12.5px">đã dùng ${dung} lần</span> ${tt} ${congTac('promoToggle', p.id, p.active)}` : ''}</div>
      <input type="hidden" name="active" value="${p.active ? 1 : 0}">
      <div class="grid3">
        <div><label>Tên</label><input name="name" value="${esc(p.name)}" placeholder="vd. HSSV"></div>
        <div><label>Kiểu</label><select name="kind"><option value="pct"${p.kind === 'pct' ? ' selected' : ''}>Giảm %</option>
          <option value="amt"${p.kind === 'amt' ? ' selected' : ''}>Giảm số tiền</option></select></div>
        <div><label>Mức giảm (% hoặc đ)</label><input name="value" inputmode="numeric" data-money value="${p.kind === 'amt' ? soTien(p.value) : esc(p.value)}" placeholder="20 hoặc 30.000"></div>
        <div><label>Từ ngày (trống = ngay)</label><input type="date" name="start_date" value="${esc(p.start_date)}"></div>
        <div><label>Đến ngày (trống = không hạn)</label><input type="date" name="end_date" value="${esc(p.end_date)}"></div>
      </div>
      <details class="pcond"${coDk || !p.id ? ' open' : ''}><summary>Điều kiện áp dụng${coDk ? '' : ' <span class="dim">(chưa đặt — áp cho mọi khách, mọi lúc)</span>'}</summary>
        <label style="margin-top:8px">Chỉ giảm các dịch vụ này <span class="dim">(không chọn = mọi dịch vụ được giảm)</span></label>
        <div class="wdpick svpick">${sv.map(s => `<label><input type="checkbox" name="svc" value="${s.id}"${p.svc.includes(s.id) ? ' checked' : ''}><span>${esc(s.name)}</span></label>`).join('')}</div>
        <label style="margin-top:8px">Chỉ các ngày <span class="dim">(không chọn = mọi ngày)</span></label>
        <div class="wdpick">${[1, 2, 3, 4, 5, 6, 0].map(i => `<label><input type="checkbox" name="wd" value="${i}"${p.wd.includes(i) ? ' checked' : ''}><span>${THU[i]}</span></label>`).join('')}</div>
        <div class="grid3">
          <div><label>Từ giờ</label><input type="time" name="time_from" value="${esc(p.time_from)}"></div>
          <div><label>Đến giờ</label><input type="time" name="time_to" value="${esc(p.time_to)}"></div>
          <div><label>Hoá đơn tối thiểu</label><input name="min_total" inputmode="numeric" data-money value="${soTien(p.min_total)}" placeholder="0 = không"></div>
        </div>
        <div style="margin-top:8px">${ck('new_only', p.new_only, 'Chỉ khách <b>lần đầu</b> đến tiệm')}${ck('once_per', p.once_per, 'Mỗi khách chỉ dùng <b>một lần</b>')}</div>
        <label style="margin-top:8px">Điều kiện khác — nhân viên tự kiểm (mỗi dòng một điều)</label>
        <textarea name="cond_note" rows="2" placeholder="vd. Phải xuất trình thẻ sinh viên">${esc(p.cond_note)}</textarea>
        <label style="margin-top:8px">Câu giới thiệu cho khách</label>
        <textarea name="pitch" rows="2" placeholder="vd. Tuần này tiệm giảm 20% uốn cho bạn nào cắt từ thứ 2 tới thứ 4 nha anh">${esc(p.pitch)}</textarea>
      </details>
      <div class="row" style="margin-top:10px">
        <button class="btn sm pri" type="submit">${p.id ? 'Lưu' : 'Thêm'}</button>
        ${p.id ? `<button class="link bad" type="button" data-act="promoDel" data-id="${p.id}">Xoá</button>` : ''}</div>
    </form>`;
  },

  /* ---------------- khác / thiết lập ---------------- */

  more(tiers){
    const owner = API.isOwner();
    const muc = (act, icon, ten, mo) => `<button class="item" data-act="${act}">
      <span style="font-size:20px">${icon}</span><div class="grow"><b>${ten}</b>
      ${mo ? `<div class="sub">${mo}</div>` : ''}</div><span class="dim">›</span></button>`;
    return `<div class="wrap">
      ${head(owner ? 'Thiết lập' : 'Khác')}
      <div class="card row"><div class="grow"><b>${esc(API.user ? API.user.name : '')}</b>
        <div class="dim">${owner ? 'Chủ quán' : API.isBarber() ? 'Tài khoản thợ' : API.isStaff() ? 'Nhân viên' : 'Tài khoản quầy'} · ${esc(App.shop || '')}</div></div></div>
      ${owner ? `<div class="list" style="margin-bottom:12px">
        ${muc('go:services', '✂︎', 'Dịch vụ & giá', 'Giá bán, tiền công thợ, hoa hồng sản phẩm')}
        ${muc('go:tiers', '🏅', 'Hạng thành viên', 'Ngưỡng lên hạng, % giảm, quyền lợi')}
        ${muc('go:promos', '🏷', 'Khuyến mãi giảm giá', 'Mức giảm, điều kiện áp dụng — nhân viên xem ở Bảng tin')}
        ${muc('go:tasks', '✅', 'Việc ở tiệm', 'Việc lặp lại (vệ sinh sáng thứ 3…), ai làm, lịch sử, ảnh')}
        ${muc('go:kho', '🍪', 'Trà bánh mời khách', 'Còn bao nhiêu, món nào cần đặt — quầy cùng cập nhật')}
        ${muc('go:steps', '🥤', 'Quy trình phục vụ', 'Mời nước, bánh, hỏi cảm nhận — bắt buộc trước khi thanh toán; báo cáo')}
        ${muc('go:programs', '🎁', 'Quà theo mốc', 'Mốc quà theo số lần cắt, uốn…')}
        ${muc('go:import', '📥', 'Nhập & đối soát KiotViet', 'Nạp lịch sử, tìm lượt quầy quên ghi hoặc ghi khống')}
        ${muc('go:barbers', '💈', 'Thợ cắt', 'Danh sách thợ, lương cứng, khách quen')}
        ${muc('go:bookset', '📅', 'Đặt lịch', 'Giờ mở cửa, link cho khách tự đặt')}
        ${muc('go:backup', '💾', 'Sao lưu dữ liệu', 'Mỗi đêm tự sao lưu, gửi vào Gmail')}
        ${muc('go:users', '👤', 'Tài khoản quầy, nhân viên & thợ', 'Tạo, đổi mật khẩu, tắt; nhân viên & thợ chấm công trên điện thoại')}
        ${muc('go:audit', '📜', 'Nhật ký', 'Ai đã ghi, huỷ, trao quà lúc nào')}
        ${muc('go:password', '🔑', 'Đổi mật khẩu chủ')}
      </div>` : ''}
      ${!owner && tiers && tiers.length ? `<h3>Hạng & đặc quyền</h3>${tierPanel(tiers, null, 0, false)}` : ''}
      <div class="list">
        ${muc('theme', '◐', 'Đổi sáng / tối')}
        ${muc('logout', '⎋', 'Đăng xuất')}
      </div>
    </div>`;
  },

  /* ---------------- trà bánh mời khách ---------------- */

  /* d = bảng tồn máy chủ trả về. ui = {mo: ô đang mở (mỗi lúc một ô), giu: những
     món đã nằm ở khung Cần đặt từ lúc mở màn, dong: {id thư mục: 1} đang gập, ls}.
     Món vừa bấm "Đã đặt" vẫn đứng yên chỗ cũ trong khung (giu): dòng biến mất là
     các dòng dưới nhảy lên, ngón tay đang bấm tiếp trúng nhầm món khác. */
  kho(d, ui){
    const tm = {}; d.groups.forEach(g => { tm[g.id] = g.name; });
    const can = d.items.filter(x => ui.giu.has(x.id)), con = can.filter(khoThieu);
    const cho = d.items.filter(x => x.state === 'dat' && !ui.giu.has(x.id));
    const mo = ui.mo || {}, dem = d.checked;
    return `<div class="wrap khopg">
      ${head('Trà bánh mời khách', App.stack.length > 1, `<button class="chip" data-act="reload" title="Tải lại">↻</button>`)}
      ${d.stale ? `<div class="ketca chua"><div class="grow"><b>Đã ${d.stale} ngày chưa ai đếm lại</b>
          <div class="dim">Nhìn qua kệ, món nào khác thì sửa số. Đúng hết rồi thì bấm nút này.</div></div>
          <button class="btn sm" data-act="khoKiem">✓ Số vẫn đúng</button></div>` : ''}
      ${can.length || cho.length ? `<div class="card">
        ${can.length ? `<div class="row" style="margin-bottom:10px"><h3 class="grow" style="margin:0">🛒 Cần đặt${con.length ? ` <span class="badge warn">${con.length} món</span>` : ''}</h3>
            ${con.length ? '<button class="chip" data-act="khoChep">📋 Chép danh sách</button>' : ''}</div>
          ${can.map(x => this.khoDatRow(x, tm, ui)).join('')}
          ${con.length > 1 ? `<button class="link" data-act="khoDatHet" style="margin-top:6px">✓ Đã đặt cả ${con.length} món</button>` : ''}` : ''}
        ${cho.length ? `<h3 style="margin:${can.length ? '18px' : '0'} 0 10px">🚚 Đã đặt, chờ hàng</h3>${cho.map(x => this.khoDatRow(x, tm, ui)).join('')}` : ''}
      </div>` : d.items.length ? '<p class="note khodu">✓ Chưa món nào cần đặt.</p>' : ''}
      ${d.groups.length ? `<div class="khogrid">${d.groups.map(g => this.khoThuMuc(g, d, ui)).join('')}</div>
        ${mo.loai === 'tm' ? this.khoTmForm(d) : '<button class="btn sm" data-act="khoTm">+ Thư mục mới</button>'}
        ${dem && !d.stale ? `<div class="row khokiem"><span class="grow dim">Cập nhật gần nhất: ${dem.days === 0 ? 'hôm nay' : dem.days === 1 ? 'hôm qua' : dem.days + ' ngày trước'}${dem.by ? ' · ' + esc(dem.by) : ''}</span>
          <button class="link" data-act="khoKiem">✓ Vừa đếm lại, số đúng hết</button></div>` : ''}`
      : `<div class="card khotrong"><div class="ic">🍪</div><h3>Chưa có món nào</h3>
          <p class="dim">Tạo thư mục trước, rồi thêm từng món với số đang còn.<br>Món nào sắp hết, app tự báo "Cần đặt".</p>
          ${this.khoTmForm(d)}</div>`}
      <datalist id="khoDv">${['thùng', 'hộp', 'gói', 'bịch', 'chai', 'lon', 'lốc', 'cây', 'hũ', 'kg'].map(x => `<option value="${x}">`).join('')}</datalist>
    </div>`;
  },

  /* Một dòng ở khung Cần đặt / Đã đặt, chờ hàng. */
  khoDatRow(x, tm, ui){
    const dat = x.state === 'dat', o = x.ordered, mo = ui.mo || {}, vua = dat && ui.giu.has(x.id);
    const nut = vua ? `<span class="khoxong"><b>✓ Đã đặt</b><button class="link" data-act="khoBoDat" data-id="${x.id}">Hoàn tác</button></span>`
      : dat ? `<button class="btn sm" data-act="khoHang" data-o="tren" data-id="${x.id}">📦 Hàng về</button>`
      : x.state === 'du' ? '<span class="badge okb">đủ rồi</span>'
      : `<button class="btn sm pri" data-act="khoDat" data-id="${x.id}">✓ Đã đặt</button>`;
    const luc = !dat || vua ? '' : o.days === 0 ? 'đặt hôm nay' : o.days === 1 ? 'đặt hôm qua'
      : `<span${o.late ? ' class="khotre"' : ''}>đặt ${ngayNgan(o.date)}, ${o.days} ngày rồi</span>`;
    return `<div class="khorow"><div class="grow"><b>${esc(x.name)}</b> <span class="dim">· ${esc(tm[x.group_id] || '')}</span>
        <div class="sub">${[x.qty > 0 ? 'còn ' + esc(soDv(x)) : '<b class="khohet">hết rồi</b>', luc, esc(x.note)].filter(Boolean).join(' · ')}</div></div>
        ${nut}</div>${mo.loai === 'hang' && mo.o === 'tren' && mo.id === x.id ? this.khoHangForm(x) : ''}`;
  },

  khoThuMuc(g, d, ui){
    const ds = d.items.filter(x => x.group_id === g.id), con = ds.filter(khoThieu).length;
    const mo = ui.mo || {}, gap = !!ui.dong[g.id];
    if (mo.loai === 'tmSua' && mo.id === g.id) return `<div class="card khotm">
      <form id="khoTmF" class="row" data-id="${g.id}" autocomplete="off"><input class="inp grow" name="name" value="${esc(g.name)}" maxlength="40" required>
        <button class="btn sm pri" type="submit">Lưu</button><button class="link" type="button" data-act="khoDong">Huỷ</button></form>
      <div style="margin-top:10px">${ds.length ? '<span class="dim">Muốn xoá thư mục thì chuyển hoặc xoá hết món bên trong trước.</span>'
        : `<button class="link bad" data-act="khoTmXoa" data-id="${g.id}">Xoá thư mục</button>`}</div></div>`;
    return `<div class="card khotm">
      <div class="row"><button class="grow khoten" data-act="khoGap" data-id="${g.id}" aria-expanded="${gap ? 'false' : 'true'}">
          <b class="khotmten"><i>${gap ? '▸' : '▾'}</i>${esc(g.name)}</b> <span class="dim">${ds.length} món</span>${con ? ` <span class="badge warn">${con} cần đặt</span>` : ''}</button>
        <button class="chip" data-act="khoTmSua" data-id="${g.id}" title="Đổi tên thư mục" aria-label="Đổi tên thư mục">✎</button></div>
      ${gap ? '' : `${ds.map(x => this.khoRow(x, d, ui)).join('')}
        ${mo.loai === 'them' && mo.id === g.id ? this.khoThemForm(g, mo)
          : `<button class="link khothem" data-act="khoThem" data-id="${g.id}">+ Thêm món</button>`}`}
    </div>`;
  },

  /* Một món: bấm tên để sửa, − / + hoặc gõ thẳng số còn lại. */
  khoRow(x, d, ui){
    const mo = ui.mo || {}, day = mo.id === x.id;
    const tt = x.state === 'het' ? '<span class="badge bad">Hết — cần đặt</span>' : x.state === 'can' ? '<span class="badge warn">Cần đặt</span>'
      : x.state === 'dat' ? `<span class="badge${x.ordered.late ? ' warn' : ''}">🚚 Đã đặt ${ngayNgan(x.ordered.date)}</span>`
      : `<span class="dim">${x.min > 0 ? `còn ${soLg(x.min)} là báo đặt` : 'hết mới báo đặt'}</span>`;
    return `<div class="khorow" data-id="${x.id}">
        <button class="grow khoten" data-act="khoSua" data-id="${x.id}" title="Sửa món này"><b>${esc(x.name)}</b><span class="tt">${tt}</span></button>
        <div class="stp"><button data-act="khoTru" data-id="${x.id}" aria-label="Bớt 1 ${esc(x.name)}"${x.qty > 0 ? '' : ' disabled'}>−</button>
          <label><input class="stq" data-id="${x.id}" inputmode="decimal" autocomplete="off" value="${soLg(x.qty)}" aria-label="Số còn lại của ${esc(x.name)}"><small>${esc(x.unit) || '&nbsp;'}</small></label>
          <button data-act="khoCong" data-id="${x.id}" aria-label="Thêm 1 ${esc(x.name)}">+</button></div>
      </div>${day && mo.loai === 'sua' ? this.khoSuaForm(x, d, ui) : day && mo.loai === 'hang' && mo.o !== 'tren' ? this.khoHangForm(x) : ''}`;
  },

  khoHangForm(x){
    return `<form class="erow khoform" id="khoHangF" data-id="${x.id}" data-from="${x.qty}" autocomplete="off">
      <label>${esc(x.name)}: vừa về thêm bao nhiêu${x.unit ? ' ' + esc(x.unit) : ''}?</label>
      <div class="row"><input class="grow" name="add" inputmode="decimal" value="${x.last_in > 0 ? soLg(x.last_in) : ''}" placeholder="vd. 3" required>
        <button class="btn sm pri" type="submit">Cộng vào tồn</button><button class="link" type="button" data-act="khoDong">Huỷ</button></div>
      <div class="dim" style="margin-top:6px">Đang ghi còn ${esc(soDv(x))} — app tự cộng thêm số vừa về.</div></form>`;
  },

  /* Thêm nhiều món liền nhau: xong một món ô vẫn mở, giữ đơn vị và mức báo vừa gõ. */
  khoThemForm(g, mo){
    return `<form class="erow khoform" id="khoThemF" data-id="${g.id}" autocomplete="off">
      <label>Tên món</label><input name="name" maxlength="80" placeholder="vd. Bánh quy bơ" required>
      <div class="grid2">
        <div><label>Đang còn</label><input name="qty" inputmode="decimal" placeholder="vd. 2" required></div>
        <div><label>Đơn vị</label><input name="unit" list="khoDv" value="${esc(mo.unit || '')}" maxlength="20" placeholder="thùng"></div>
        <div><label>Còn mấy là báo đặt</label><input name="min" inputmode="decimal" value="${esc(mo.min === undefined ? '1' : mo.min)}" required></div>
        <div><label>Đặt ở đâu (nếu có)</label><input name="note" maxlength="200" placeholder="vd. chị Hoa"></div>
      </div>
      <div class="row" style="margin-top:10px"><button class="btn sm pri" type="submit">Thêm món</button>
        <button class="link" type="button" data-act="khoDong">Xong</button></div></form>`;
  },

  khoSuaForm(x, d, ui){
    const nut = (act, chu, them) => `<button type="button" class="btn sm" data-act="${act}" data-id="${x.id}"${them || ''}>${chu}</button>`;
    return `<form class="erow khoform" id="khoSuaF" data-id="${x.id}" autocomplete="off">
      <div class="khonut">${x.state === 'dat' ? nut('khoHang', '📦 Hàng về') + nut('khoBoDat', 'Bỏ dấu đã đặt')
        : (x.want ? nut('khoCan', 'Bỏ báo cần đặt', ' data-on="0"') : x.state === 'du' ? nut('khoCan', '🛒 Báo cần đặt', ' data-on="1"') : '')
          + nut('khoDat', '✓ Đã đặt') + nut('khoHang', '📦 Hàng về')}</div>
      <label>Tên món</label><input name="name" value="${esc(x.name)}" maxlength="80" required>
      <div class="grid2">
        <div><label>Còn mấy là báo đặt</label><input name="min" inputmode="decimal" value="${soLg(x.min)}" required></div>
        <div><label>Đơn vị</label><input name="unit" list="khoDv" value="${esc(x.unit)}" maxlength="20" placeholder="thùng"></div>
        <div><label>Đặt ở đâu (nếu có)</label><input name="note" value="${esc(x.note)}" maxlength="200" placeholder="vd. chị Hoa"></div>
        <div><label>Thư mục</label><select name="group_id">${d.groups.map(g => `<option value="${g.id}"${g.id === x.group_id ? ' selected' : ''}>${esc(g.name)}</option>`).join('')}</select></div>
      </div>
      <div class="row" style="margin-top:10px"><button class="btn sm pri" type="submit">Lưu</button>
        <button class="link" type="button" data-act="khoDong">Đóng</button><span class="grow"></span>
        ${x.can_del ? `<button class="link bad" type="button" data-act="khoXoa" data-id="${x.id}">Xoá món</button>` : ''}</div>
      <div id="khoLs">${this.khoLichSu(x, ui.ls)}</div></form>`;
  },

  khoLichSu(x, ls){
    if (!ls || ls.id !== x.id) return '';
    const viec = l => ({them: 'Thêm món, đang còn ' + soLg(l.to), dem: 'Sửa số: ' + soLg(l.from) + ' → ' + soLg(l.to),
      ve: 'Hàng về +' + soLg(l.to - l.from) + ', còn ' + soLg(l.to), dat: 'Bấm đã đặt', bo_dat: 'Bỏ dấu đã đặt',
      can: 'Báo cần đặt', bo_can: 'Bỏ báo cần đặt'})[l.kind] || l.kind;
    return `<div class="khols">${ls.used > 0 && ls.days > 2 ? `<div class="khodung">${ls.days} ngày qua dùng khoảng <b>${esc(soDv({qty: ls.used, unit: x.unit}))}</b></div>` : ''}
      ${ls.rows.map(l => `<div class="kd"><span>${esc(viec(l))}</span><span class="dim num">${esc(l.time)}${l.by ? ' · ' + esc(l.by) : ''}</span></div>`).join('')}</div>`;
  },

  khoTmForm(d){
    const co = new Set(d.groups.map(g => App.fold(g.name)));
    const goi = ['Bánh mời', 'Trà', 'Nước', 'Cà phê', 'Kẹo'].filter(t => !co.has(App.fold(t)));
    return `<div class="khotmmoi">${goi.length ? `<div class="mvgoi">${goi.map(t => `<button class="chip big" data-act="khoGoiY" data-n="${t}">+ ${t}</button>`).join('')}</div>` : ''}
      <form id="khoTmF" class="row" autocomplete="off"><input class="inp grow" name="name" maxlength="40" placeholder="${goi.length ? 'hoặc gõ tên thư mục khác' : 'Tên thư mục'}" required>
        <button class="btn sm pri" type="submit">Tạo</button>${d.groups.length ? '<button class="link" type="button" data-act="khoDong">Huỷ</button>' : ''}</form></div>`;
  },

  /* ---------------- quy trình phục vụ (chủ) ---------------- */

  stepsEdit(cfg){
    return `<div class="wrap" style="max-width:760px">
      ${head('Quy trình phục vụ', true, '<button class="chip" data-act="go:svcrep">📊 Báo cáo</button>')}
      <p class="note">Với mỗi khách làm dịch vụ, quầy phải đánh dấu từng bước ở màn Bán hàng (thẻ <b>Phục vụ</b>) trước khi thanh toán:
        <b>đã làm</b> — chọn món nếu bước có lựa chọn — hoặc <b>✗ Không + lý do</b>. Hoá đơn chỉ mua sản phẩm thì không cần.
        Bước "hỏi khách chấm điểm": khách chấm từ 3 trở xuống thì bắt buộc ghi khách chưa hài lòng điều gì.</p>
      <form id="stepsForm" autocomplete="off">
        <label class="check" style="margin:4px 0 14px"><input type="checkbox" name="on"${cfg.on ? ' checked' : ''}> <b>Bật quy trình</b> — bắt buộc trước khi thanh toán</label>
        ${cfg.steps.map((s, i) => `<div class="card stedit">
          <div class="row" style="gap:6px;margin-bottom:8px"><b class="grow">Bước ${i + 1}</b>
            <button type="button" class="chip" data-act="stEdMove" data-i="${i}" data-d="-1"${i ? '' : ' disabled'} aria-label="Lên">↑</button>
            <button type="button" class="chip" data-act="stEdMove" data-i="${i}" data-d="1"${i < cfg.steps.length - 1 ? '' : ' disabled'} aria-label="Xuống">↓</button>
            <button type="button" class="x" data-act="stEdDel" data-i="${i}" aria-label="Bỏ bước này">×</button></div>
          <input type="hidden" name="sid" value="${esc(s.id)}">
          <div class="grid2">
            <div><label class="flabel">Tên bước</label><input class="inp" name="name" value="${esc(s.name)}" placeholder="vd. Mời nước" maxlength="60"></div>
            <div><label class="flabel">Kiểu</label><select class="inp" name="kind">
              <option value="check"${s.kind === 'check' ? ' selected' : ''}>Đánh dấu đã làm</option>
              <option value="rating"${s.kind === 'rating' ? ' selected' : ''}>Hỏi khách chấm 1–5 điểm</option></select></div>
          </div>
          <label class="flabel">Nhắc nhân viên <span class="dim">(hiện cạnh tên bước)</span></label>
          <input class="inp" name="hint" value="${esc(s.hint)}" placeholder="vd. Mời ngay khi khách ngồi xuống" maxlength="160">
          ${s.kind === 'check' ? `<label class="flabel">Lựa chọn — mỗi dòng một <span class="dim">(để trống = chỉ bấm "Đã làm")</span></label>
            <textarea class="inp" name="opts" rows="3" placeholder="Trà&#10;Nước suối&#10;Cà phê">${esc(s.opts.join('\n'))}</textarea>` : '<input type="hidden" name="opts" value="">'}
          <label class="flabel">Lý do hay gặp khi không làm — mỗi dòng một <span class="dim">(bấm chọn nhanh; vẫn ghi lý do khác được)</span></label>
          <textarea class="inp" name="reasons" rows="3" placeholder="Khách không uống&#10;Hết nước">${esc(s.reasons.join('\n'))}</textarea>
        </div>`).join('')}
        ${cfg.steps.length ? '' : '<div class="card dim">Chưa có bước nào.</div>'}
        <div class="row" style="gap:8px"><button type="button" class="btn" data-act="stEdAdd">+ Thêm bước</button>
          <button class="btn pri grow" type="submit">Lưu quy trình</button></div>
      </form>
    </div>`;
  },

  svcReport(d, month){
    const r = d.rating, tongB = d.steps.reduce((a, x) => a + x.done + x.skip, 0);
    const maxD = Math.max(1, ...r.dist);
    const top = (ds, n) => ds.slice(0, n).map(([k, c]) => `${esc(k)} <b class="num">${c}</b>`).join(' · ');
    return `<div class="wrap">
      ${head('Báo cáo phục vụ', true, `<input type="month" id="svcMonth" class="inp" style="width:auto;padding:8px" value="${esc(month)}" max="${esc(App.today.slice(0, 7))}">`)}
      <div class="stats">
        <div class="stat"><div class="n">${r.n ? MAT[Math.round(r.avg)] + ' ' + diemTxt(r.avg) : '—'}</div><div class="l">khách chấm trung bình · ${r.n} lượt</div></div>
        <div class="stat"><div class="n">${tongB ? Math.round(d.steps.reduce((a, x) => a + x.done, 0) / tongB * 100) + '%' : '—'}</div><div class="l">bước đã làm · ${d.bills} hoá đơn</div></div>
        <div class="stat"><div class="n">${r.dist[0] + r.dist[1] + r.dist[2]}</div><div class="l">khách chấm ≤ 3</div></div>
        <div class="stat"><div class="n">${d.cancelled.length}</div><div class="l">phiếu bị huỷ</div></div>
      </div>
      ${!d.bills ? '<div class="card dim">Tháng này chưa có hoá đơn nào ghi quy trình phục vụ.</div>' : `
      <div class="cols">
        <div class="card"><h3>Khách chấm</h3>
          ${[5, 4, 3, 2, 1].map(n => `<div class="tbar"><div class="t">${MAT[n]} ${n}</div>
            <div class="b"><i style="width:${(r.dist[n - 1] / maxD * 100).toFixed(1)}%;background:var(--${n <= 2 ? 'bad' : n === 3 ? 'warn' : 'acc'})"></i></div>
            <div class="c">${r.dist[n - 1]}</div></div>`).join('')}
          ${d.by_barber.length ? `<div class="tblwrap" style="border:0;margin-top:10px"><table class="tbl" style="font-size:13.5px">
            <thead><tr><th>Thợ</th><th class="r">Lượt chấm</th><th class="r">Trung bình</th><th class="r">Chấm ≤ 3</th></tr></thead>
            <tbody>${d.by_barber.map(b => `<tr style="cursor:default"><td><b>${esc(b.name)}</b></td><td class="r num">${b.n}</td>
              <td class="r num">${MAT[Math.round(b.avg)]} ${diemTxt(b.avg)}</td><td class="r num"${b.low ? ' style="color:var(--warn)"' : ''}>${b.low}</td></tr>`).join('')}</tbody></table></div>` : ''}
        </div>
        <div class="card"><h3>Từng bước</h3>
          <div class="tblwrap" style="border:0"><table class="tbl stepstbl" style="font-size:13.5px">
            <thead><tr><th>Bước</th><th class="r">Đã làm</th><th class="r">Không</th></tr></thead>
            <tbody>${d.steps.map(x => `<tr style="cursor:default"><td><b>${esc(x.name)}</b>
                ${x.opts.length ? `<div class="sub">${top(x.opts, 4)}</div>` : ''}
                ${x.reasons.length ? `<div class="sub" style="color:var(--warn)">Không vì: ${top(x.reasons, 3)}</div>` : ''}</td>
              <td class="r num">${x.done} <span class="dim">(${Math.round(x.done / Math.max(1, x.done + x.skip) * 100)}%)</span></td>
              <td class="r num">${x.skip}</td></tr>`).join('')}</tbody></table></div>
          ${d.by_user.length > 1 || (d.by_user[0] && d.by_user[0].skips) ? `<h3 style="margin-top:14px">Theo người lập hoá đơn</h3>
            ${d.by_user.map(u => `<div class="row" style="padding:3px 0"><span class="grow">${esc(u.name)}</span>
              <span class="dim">${u.bills} HĐ · bỏ</span>&nbsp;<b class="num">${u.skips}</b>&nbsp;<span class="dim">bước</span></div>`).join('')}` : ''}
        </div>
      </div>`}
      ${d.comments.length ? `<div class="card"><h3>Khách góp ý (${d.comments.length})</h3><div class="list">${d.comments.map(c => `
        <${c.customer_id ? `button class="item" data-act="open" data-id="${c.customer_id}"` : 'div class="item"'}>
          <span style="font-size:22px">${c.rating ? MAT[c.rating] : '💬'}</span>
          <div class="grow"><b${c.rating && c.rating <= 3 ? ' style="color:var(--warn)"' : ''}>${esc(c.feedback)}</b>
            <div class="sub">${ngayNgan(c.date)} ${esc(c.time || '')} · ${esc(c.customer || 'Khách lẻ')}${c.barber ? ' · ✂︎ ' + esc(c.barber) : ''}${c.rating ? ' · ' + c.rating + '/5' : ''}</div></div>
        </${c.customer_id ? 'button' : 'div'}>`).join('')}</div></div>` : ''}
      ${d.cancelled.length ? this.tixCancelled(d.cancelled, 'Phiếu bị huỷ trong tháng') : ''}
      <p class="dim"><button class="link" data-act="go:steps" style="padding:0">Sửa các bước quy trình ›</button></p>
    </div>`;
  },

  /* ---------------- biểu đồ tổng quan ---------------- */

  /* % thay đổi so với kỳ trước: "▲ 12%" xanh / "▼ 8%" đỏ. */
  thayDoi(nay, truoc){
    if (!truoc) return nay ? '<span class="dim">kỳ trước chưa có số</span>' : '';
    const p = Math.round((nay - truoc) / truoc * 100);
    return p === 0 ? '<span class="dim">ngang kỳ trước</span>'
      : `<span class="delta ${p > 0 ? 'up' : 'down'}">${p > 0 ? '▲' : '▼'} ${Math.abs(p)}%</span>`;
  },

  charts(c){
    const d30 = c.daily.slice(-30);
    const max = Math.max(1, ...d30.map(x => x.s));
    /* Vạch chia trục dọc: số tròn đẹp (500k, 1tr, 2tr…). */
    const buoc = [1e5, 2e5, 5e5, 1e6, 2e6, 5e6, 1e7].find(b => max / b <= 4) || 2e7;
    const dinh = Math.ceil(max / buoc) * buoc;
    const coNgay = d30.filter(x => x.s > 0);
    const tb = coNgay.length ? Math.round(coNgay.reduce((a, x) => a + x.s, 0) / coNgay.length) : 0;
    const cao = d30.reduce((a, x) => x.s > a.s ? x : a, d30[0]);
    const vach = []; for (let v = buoc; v <= dinh; v += buoc) vach.push(v);
    const mtd = c.mtd, pv = c.mtd_prev;
    const thangTruoc = pv.from.slice(5, 7) + '/' + pv.from.slice(0, 4);

    /* Giờ đông khách: hàng = thứ (T2 → CN), cột = giờ có khách. */
    const gio = c.heat.length ? [Math.min(...c.heat.map(x => x[1])), Math.max(...c.heat.map(x => x[1]))] : [9, 20];
    const cot = []; for (let h = Math.min(gio[0], 9); h <= Math.max(gio[1], 20); h++) cot.push(h);
    const o = {}; c.heat.forEach(([w, h, n]) => { o[w + '|' + h] = n; });
    const hmax = Math.max(1, ...c.heat.map(x => x[2]));
    const tongHeat = c.heat.reduce((a, x) => a + x[2], 0);
    const dongNhat = c.heat.slice().sort((a, b) => b[2] - a[2]).slice(0, 3);

    return `<div class="card">
        <div class="row" style="align-items:flex-start;flex-wrap:wrap;gap:10px 18px">
          <div class="grow" style="flex:1 1 260px"><h3 style="margin:0 0 4px">Doanh thu 30 ngày</h3>
            <div class="dim" style="font-size:13px">Trung bình ${tienGon(tb)}/ngày mở bán · cao nhất ${thuCua(cao.d)} ${ngayNgan(cao.d)}: ${tienGon(cao.s)}</div></div>
          <div class="mtd"><div class="dim">Tháng này (1–${Number(App.today.slice(8, 10))})</div>
            <b class="num">${tien(mtd.s)}</b> ${this.thayDoi(mtd.s, pv.s)}
            <div class="dim">cùng kỳ tháng ${thangTruoc}: ${tien(pv.s)} · ${mtd.n} / ${pv.n} HĐ</div></div>
        </div>
        <div class="vchart" role="img" aria-label="Doanh thu từng ngày, 30 ngày gần nhất">
          <div class="vgrid">${vach.map(v => `<div style="bottom:${v / dinh * 100}%"><span>${tienGon(v)}</span></div>`).join('')}</div>
          <div class="vbars">${d30.map((x, i) => `<div class="vb${x.d === App.today ? ' today' : ''}" tabindex="0"
              data-tip="${thuCua(x.d)} ${ngayNgan(x.d)} · ${x.s ? tien(x.s) + ' · ' + x.n + ' HĐ' : 'không có hoá đơn'}">
              <i style="height:${x.s ? Math.max(1.5, x.s / dinh * 100) : 0}%"></i>
              ${i % 7 === (d30.length - 1) % 7 ? `<span class="vx">${ngayNgan(x.d)}</span>` : ''}</div>`).join('')}</div>
        </div>
        <details class="tblview"><summary>Xem dạng bảng</summary>
          <div class="tblwrap" style="border:0;max-height:260px;overflow:auto"><table class="tbl" style="font-size:13px">
            <thead><tr><th>Ngày</th><th class="r">Hoá đơn</th><th class="r">Doanh thu</th></tr></thead>
            <tbody>${d30.slice().reverse().map(x => `<tr style="cursor:default"><td>${thuCua(x.d)} ${ngay(x.d)}</td><td class="r num">${x.n}</td><td class="r num">${tien(x.s)}</td></tr>`).join('')}</tbody>
          </table></div></details>
      </div>
      <div class="card">
        <h3 style="margin-bottom:2px">Giờ đông khách</h3>
        <div class="dim" style="font-size:13px;margin-bottom:10px">${tongHeat
          ? `12 tuần gần nhất · ${tongHeat} hoá đơn có giờ. Đông nhất: ${dongNhat.map(([w, h, n]) => `${THU[w]} ${h}h (${n})`).join(', ')}.
             Ô nhạt = giờ vắng — hợp để đặt khuyến mãi "giờ vàng".`
          : 'Chưa có hoá đơn nào ghi giờ (hoá đơn nhập từ KiotViet không có giờ). Bán hàng trong app vài tuần là bảng này hiện ra.'}</div>
        ${tongHeat ? `<div class="heat" style="grid-template-columns:30px repeat(${cot.length},minmax(0,1fr))">
          <span></span>${cot.map(h => `<span class="hx">${h % 2 === 0 ? h + 'h' : ''}</span>`).join('')}
          ${[1, 2, 3, 4, 5, 6, 0].map(w => `<span class="hy">${THU[w]}</span>${cot.map(h => {
            const n = o[w + '|' + h] || 0;
            return `<span class="hc" tabindex="0" data-tip="${THU[w]} · ${h}h–${h + 1}h: ${n} hoá đơn" style="--a:${n ? (0.12 + 0.88 * n / hmax).toFixed(2) : 0}"></span>`;
          }).join('')}`).join('')}
        </div>
        <div class="hleg"><span>ít</span><i></i><span>nhiều (${hmax} HĐ)</span></div>` : ''}
      </div>`;
  },

  /* Tiến độ tháng của thợ — ở "Lịch hẹn của tôi" và "Hoá đơn của tôi".
     Chỉ lượt, doanh thu, KPI; không có lương. */
  barberProg(p, gon){
    if (!p) return '';
    const dang = p.month === App.today.slice(0, 7);
    const nhip = p.day / p.days;
    const ten = {cuts: 'Đầu cắt', combo: 'Combo', chem: 'Doanh thu hoá chất', prod: 'Doanh thu sản phẩm'};
    const tienK = {chem: true, prod: true};
    const k = p.kpi || {};
    const ds = Object.keys(ten).filter(x => k[x]);
    const so = (x, v) => tienK[x] ? tienGon(v) : v;
    return `<div class="card prog">
      <div class="row"><h3 class="grow" style="margin:0">📈 Tháng ${Number(p.month.slice(5))} của bạn</h3>
        ${dang ? `<span class="dim" style="font-size:12.5px">ngày ${p.day}/${p.days}</span>` : ''}</div>
      <div class="pstat">
        <div><b class="num">${p.bills}</b><span class="pl">lượt khách</span>${this.thayDoi(p.bills, p.prev.bills)}</div>
        <div><b class="num">${tienGon(p.revenue)}</b><span class="pl">doanh thu dịch vụ</span>${this.thayDoi(p.revenue, p.prev.revenue)}</div>
      </div>
      ${p.rating && p.rating.n ? `<div class="kpi" style="margin-bottom:8px"><div class="row"><span class="grow">Khách chấm cảm nhận</span>
        <b class="num">${MAT[Math.round(p.rating.avg)]} ${diemTxt(p.rating.avg)}/5</b><span class="dim">· ${p.rating.n} lượt</span></div></div>` : ''}
      <div class="dim" style="font-size:12px;margin:-2px 0 8px">So với cùng kỳ tháng trước (đến ${ngayNgan(p.prev.to)}): ${p.prev.bills} lượt · ${p.prev.revenue ? tienGon(p.prev.revenue) : '0đ'}</div>
      ${ds.length ? ds.map(x => {
        const now = p.kpi_now[x] || 0, goal = k[x], pct = Math.min(100, now / goal * 100);
        const canCo = Math.ceil(goal * nhip);
        const xong = now >= goal;
        return `<div class="kpi${xong ? ' hit' : ''}">
          <div class="row"><span class="grow">${ten[x]}</span><b class="num">${so(x, now)}</b><span class="dim">/ ${so(x, goal)}</span></div>
          <div class="pbar"><i style="width:${pct.toFixed(1)}%"></i>${dang && !xong ? `<em style="left:${(nhip * 100).toFixed(1)}%" title="Nhịp cần có hôm nay"></em>` : ''}</div>
          <div class="dim" style="font-size:12px">${xong ? '🎉 Đạt mục tiêu!' : !dang ? `Thiếu ${so(x, goal - now)}`
            : now >= canCo ? `✓ Đúng nhịp — còn ${so(x, goal - now)} nữa là đạt` : `Chậm nhịp ${so(x, canCo - now)} — cần ~${so(x, Math.ceil((goal - now) / Math.max(1, p.days - p.day + 1)))}/ngày`}</div>
        </div>`;
      }).join('') : `<div class="dim" style="font-size:13px">${gon ? '' : `Đầu cắt ${p.kpi_now.cuts} · Combo ${p.kpi_now.combo} · Hoá chất ${tienGon(p.kpi_now.chem)} · Sản phẩm ${tienGon(p.kpi_now.prod)}. `}Chủ tiệm chưa đặt mục tiêu tháng này.</div>`}
    </div>`;
  },

  /* ---------------- tổng quan (chủ) ---------------- */

  dash(d){
    const tong = d.tiers.reduce((a, t) => a + t.count, 0) || 1;
    return `<div class="wrap dash">
      ${head('Tổng quan', false, `<button class="chip" data-act="reload">↻</button>`)}
      ${(() => {
        const a = [];
        if (!d.last_backup || !d.last_backup.ok || d.last_backup.error || Date.now() / 1000 - d.last_backup.at > 36 * 3600)
          a.push(['go:backup', '', '💾', `${!d.last_backup ? 'Chưa sao lưu dữ liệu lần nào' : d.last_backup.error ? 'Sao lưu gần nhất bị lỗi: ' + esc(d.last_backup.error) : 'Đã hơn 1 ngày chưa sao lưu'} — bấm để xem`, true]);
        if (d.reports_open) a.push(['tab', 'bills', '📣', `${d.reports_open} báo sai hoá đơn chờ xử lý`, true]);
        if (d.stock){
          const k = d.stock, tre = k.late.length ? `${k.late.length} món đặt đã lâu chưa về` : '';
          if (k.need.length) a.push(['go:kho', '', '🛒', `Cần đặt ${k.need.length} món trà bánh: ` + k.need.slice(0, 3).map(x => esc(x.name) + (x.qty > 0 ? ' còn ' + esc(soDv(x)) : ' hết')).join(', ')
            + (k.need.length > 3 ? '…' : '') + (tre ? ' · ' + tre : ''), true]);
          else if (tre) a.push(['go:kho', '', '🚚', `Trà bánh: ${tre} (${k.late.slice(0, 3).map(esc).join(', ')}${k.late.length > 3 ? '…' : ''})`, true]);
          else if (k.stale) a.push(['go:kho', '', '🍪', `Trà bánh: ${k.stale} ngày rồi chưa ai đếm lại`, true]);
          else a.push(['go:kho', '', '🍪', !k.items ? 'Trà bánh mời khách: thêm món vào đây, sắp hết app nhắc đặt'
            : 'Trà bánh: còn đủ' + (k.waiting ? ` · ${k.waiting} món đang chờ hàng` : '')]);
        }
        if (d.tasks_week && d.tasks_week.missed.length) a.push(['go:tasks', '', '✅', `Tuần này bỏ lỡ ${d.tasks_week.missed.length} việc: `
          + d.tasks_week.missed.slice(0, 4).map(m => esc(m.title) + ' ' + thuCua(m.due)).join(', ') + (d.tasks_week.missed.length > 4 ? '…' : ''), true]);
        else if (d.tasks_week && d.tasks_week.total) a.push(['go:tasks', '', '✅', `Việc tuần này: xong ${d.tasks_week.done}/${d.tasks_week.total}`]);
        if (d.ket_lech && d.ket_lech.length) a.push(['tab', 'ket', '💵', 'Két hôm nay lệch: ' + d.ket_lech.map(x => (x.kind === 'rut' ? 'rút két' : esc(x.shift_name) + ' ' + esc(x.who))
          + ' ' + (x.diff > 0 ? 'dư ' : 'thiếu ') + tienGon(Math.abs(x.diff))).join(', '), true]);
        if (d.bookings_today) a.push(['tab', 'sched', '📅', `Hôm nay có ${d.bookings_today} lịch hẹn${d.unconfirmed ? ` · <b style="color:var(--warn)">${d.unconfirmed} lịch khách tự đặt chưa xác nhận</b>` : ''}`]);
        return a.length ? `<div class="dashalerts">${a.map(([act, id, ic, txt, warn]) =>
          `<button class="note dashlink${warn ? ' warn' : ''}" data-act="${act}"${id ? ` data-id="${id}"` : ''}><span class="ic">${ic}</span><span class="grow">${txt}</span><span class="go">›</span></button>`).join('')}</div>` : '';
      })()}
      ${d.ket ? `<div class="ketca dashket${d.ket.received ? ' ok' : ''}"><button class="grow kx" data-act="tab" data-id="ket"><b>💵 Két phải có ${tien(d.ket.expected)}</b>
          <div class="dim">${d.ket.received ? `${esc(d.ket.received.shift_name)} đang do ${esc(d.ket.received.who)} giữ — chốt ca xong mới rút` : `chưa rút: ${d.ket.bills} hoá đơn${d.ket.transfer ? ' · chuyển khoản ' + tien(d.ket.transfer) : ''}`}</div></button>
        ${d.ket.received ? '<button class="btn sm" data-act="tab" data-id="ket">Mở Két ›</button>' : '<button class="btn pri sm" data-act="ketMo" data-m="rut">Rút két cuối ngày</button>'}</div>` : ''}
      <div class="stats">
        <div class="stat"><div class="n">${tienGon(d.today.amount)}</div><div class="l">doanh thu hôm nay · ${d.today.visits} HĐ</div></div>
        <div class="stat"><div class="n">${tienGon(d.month.amount)}</div><div class="l">doanh thu tháng này · ${d.month.visits} HĐ
          ${d.charts ? '<br>' + this.thayDoi(d.charts.mtd.s, d.charts.mtd_prev.s) + ' <span class="dim">cùng kỳ</span>' : ''}</div></div>
        <div class="stat hot"><div class="n">${d.pending_total}</div><div class="l">quà chờ trao</div></div>
        <div class="stat"><div class="n">${d.month.gifts_given}</div><div class="l">quà đã trao tháng này</div></div>
      </div>
      ${d.charts ? this.charts(d.charts) : ''}
      ${d.svc && (d.svc.bills || d.svc.cancelled) ? `<button class="card dashsvc" data-act="go:svcrep">
        <h3>🥤 Phục vụ tháng này <span class="dim" style="font-weight:400">· xem báo cáo ›</span></h3>
        <div class="pstat">
          <div><b class="num">${d.svc.rating.n ? MAT[Math.round(d.svc.rating.avg)] + ' ' + diemTxt(d.svc.rating.avg) : '—'}</b><span class="pl">khách chấm TB · ${d.svc.rating.n} lượt</span></div>
          <div><b class="num">${d.svc.done + d.svc.skip ? Math.round(d.svc.done / (d.svc.done + d.svc.skip) * 100) + '%' : '—'}</b><span class="pl">bước đã làm · bỏ ${d.svc.skip} lần</span></div>
          <div><b class="num"${d.svc.low ? ' style="color:var(--warn)"' : ''}>${d.svc.low}</b><span class="pl">khách chưa hài lòng (≤3)</span></div>
          <div><b class="num">${d.svc.cancelled}</b><span class="pl">phiếu bị huỷ</span></div>
        </div></button>` : ''}
      ${d.barbers.length || d.no_barber ? `<div class="card"><h3>Thợ cắt tháng này</h3>
          ${d.barbers.length ? `<div class="tblwrap dashbarbt" style="border:0"><table class="tbl dashbarb">
            <thead><tr><th>Thợ</th><th class="r">Lượt</th><th class="r">Khách</th><th class="r" title="Khách đã từng cắt với chính thợ này trước tháng này">Quay lại</th><th class="r">Tiền DV</th><th class="r" title="Trung bình mỗi hoá đơn">TB/HĐ</th></tr></thead>
            <tbody>${d.barbers.map(b => `<tr style="cursor:default"><td><b>${esc(b.name)}</b></td><td class="r num">${b.visits}</td>
              <td class="r num">${b.customers}</td>
              <td class="r num">${b.returning} <span class="dim">(${b.customers ? Math.round(b.returning / b.customers * 100) : 0}%)</span></td>
              <td class="r num">${tienGon(b.amount)}</td><td class="r num">${b.visits ? tienGon(Math.round(b.amount / b.visits)) : '—'}</td></tr>`).join('')}</tbody></table></div>
          <div class="dashbarbm">${d.barbers.map(b => `<div class="bm"><b>${esc(b.name)}</b>
            <div class="bmg">
              <div><span>Lượt</span><b class="num">${b.visits}</b></div>
              <div><span>Khách</span><b class="num">${b.customers}</b></div>
              <div><span>Quay lại</span><b class="num">${b.returning} <small class="dim">(${b.customers ? Math.round(b.returning / b.customers * 100) : 0}%)</small></b></div>
              <div><span>Tiền DV</span><b class="num">${tienGon(b.amount)}</b></div>
              <div><span>TB/HĐ</span><b class="num">${b.visits ? tienGon(Math.round(b.amount / b.visits)) : '—'}</b></div>
            </div></div>`).join('')}</div>` : ''}
          ${d.no_barber ? `<div class="dim" style="margin-top:6px;color:var(--warn)">${d.no_barber} lượt tháng này chưa ghi thợ.</div>` : ''}
      </div>` : ''}
      <div class="cols">
        <div class="card"><h3>Khách theo hạng</h3>
          ${d.tiers.map(t => `<div class="tbar"><div class="t">${tierBadge(t)}</div>
            <div class="b"><i style="width:${(t.count / tong * 100).toFixed(1)}%;${tierStyle(t.color)}"></i></div>
            <div class="c">${t.count}</div></div>`).join('')}
          ${d.no_tier ? `<div class="dim" style="margin-bottom:4px">Chưa lên hạng: <b>${d.no_tier}</b> khách</div>` : ''}
          <div class="dim">${d.customers} khách trong danh sách · ${d.month.new_customers} khách mới tháng này</div>
        </div>
        <div class="card"><h3>Quầy ghi tháng này</h3>
          ${d.by_user.length ? d.by_user.map(u => `<div class="row" style="padding:4px 0"><span class="grow">${esc(u.name)}</span>
            <b class="num">${u.n}</b></div>`).join('') : '<div class="dim">Chưa có lượt nào.</div>'}
          <div class="kvs">
            <div><span>Tiền mặt</span><b class="num">${tienGon(d.month.cash)}</b></div>
            <div><span>Chuyển khoản</span><b class="num">${tienGon(d.month.transfer)}</b></div>
            ${d.month.tip ? `<div><span>Gồm tip</span><b class="num">${tienGon(d.month.tip)}</b></div>` : ''}
            ${d.month.discount ? `<div><span>Đã giảm</span><b class="num">${tienGon(d.month.discount)}</b></div>` : ''}
            <div><span>Hoá đơn bị huỷ</span><b class="num"${d.month.voided ? ' style="color:var(--warn)"' : ''}>${d.month.voided}</b></div>
          </div>
          <div class="dim" style="margin-top:10px">Đối soát gần nhất: ${esc(d.last_import || 'chưa có')}</div>
        </div>
      </div>
      ${d.flagged.length ? `<div class="card"><h3 style="color:var(--bad)">Lượt quầy ghi mà không có hoá đơn KiotViet (${d.flagged.length})</h3>
        <p class="note">Khách có lượt trong app nhưng hôm đó KiotViet không có hoá đơn nào gắn số của khách.
          Có thể thu ngân quên gắn khách vào hoá đơn — hoặc là lượt ghi khống. Xem rồi huỷ nếu sai.</p>
        <div class="list">${d.flagged.map(v => this.visitRow(Object.assign({}, v, {can_void: false}), true)).join('')}</div></div>` : ''}
      ${d.birthdays.length || d.bday_missing ? `<div class="card"><h3>🎂 Sinh nhật tháng ${Number(App.today.slice(5, 7))} (${d.birthdays.length})</h3>
        ${d.birthdays.length ? `<div class="list">${d.birthdays.map(b => `
          <button class="item" data-act="open" data-id="${b.id}"><div class="grow"><b>${esc(b.name)}</b>
            <div class="sub num">🎂 ${ngaySinh(b.birthday)} · ${esc(b.phone)}</div></div>
            ${tierBadge(b.tier)}
            ${b.given ? '<span class="badge" style="color:var(--ok)">đã trao</span>' : '<span class="badge gift">chưa trao</span>'}</button>`).join('')}</div>`
          : '<div class="dim">Tháng này không có khách nào sinh nhật.</div>'}
        ${d.bday_missing ? `<p class="dim" style="margin:10px 0 0">${d.bday_missing} khách thuộc hạng có quà sinh nhật chưa có ngày sinh —
          <button class="link" data-act="goNoBday" style="padding:0">xem danh sách</button>. Quầy sẽ được nhắc hỏi khi khách ghé.</p>` : ''}
      </div>` : ''}
      <div class="card"><h3>Khách còn quà chưa nhận (${d.pending.length})</h3>
        ${d.pending.length ? `<div class="list">${d.pending.map(p => `
          <button class="item" data-act="open" data-id="${p.id}"><div class="grow"><b>${esc(p.name)}</b>
            <div class="sub">${esc(p.gifts.join(' · '))}</div></div>
            <span class="dim num">${ngayNgan(p.last)}</span></button>`).join('')}</div>`
          : '<div class="dim">Không còn ai chờ quà.</div>'}
      </div>
    </div>`;
  },

  /* ---------------- danh sách khách (chủ) ---------------- */

  /* opt.table: máy tính, không mở thẻ bên cạnh → hiện dạng bảng nhiều cột.
     opt.compact: đang nằm ở cột trái cạnh thẻ khách → bỏ khung hạng cho gọn. */
  customers(all, tiers, st, opt){
    opt = opt || {};
    const q = App.fold(st.q || '');
    const soQ = (st.q || '').replace(/\D/g, '');
    let rows = all.filter(c => (!st.tier || c.tier_id === st.tier) && (st.only !== 'notier' || (c.visits && c.tier_id == null))
      && (!q || App.fold(c.name).includes(q) || (soQ.length >= 3 && c.phone.includes(soQ))));
    if (st.only === 'gift') rows = rows.filter(c => c.pending.length);
    if (st.only === 'flag') rows = rows.filter(c => c.flagged);
    /* Tháng sinh nhật: xếp theo ngày trong tháng. Chưa có ngày sinh: chỉ
       khách thuộc hạng có quà — những người quầy cần hỏi. */
    const thangNay = (App.today || '').slice(5, 7);
    if (st.only === 'bday') rows = rows.filter(c => c.birthday && c.birthday.slice(0, 2) === thangNay);
    if (st.only === 'nobday') rows = rows.filter(c => c.bday_eligible && !c.birthday && c.visits);
    const so = {
      last:  (a, b) => String(b.last || '').localeCompare(String(a.last || '')),
      cuts:  (a, b) => b.cuts - a.cuts,
      spend: (a, b) => b.spend - a.spend,
      name:  (a, b) => a.name.localeCompare(b.name, 'vi'),
    }[st.sort || 'last'];
    rows.sort(st.only === 'bday' ? (a, b) => a.birthday.localeCompare(b.birthday) : so);
    if (st.barber) rows = rows.filter(c => c.barber_id === st.barber);
    const thoById = {};
    (App.data.barbersAll || []).forEach(b => thoById[b.id] = b);
    const tenTho = c => c.barber_id && thoById[c.barber_id] ? thoById[c.barber_id].name : '';
    const tierById = {}, dem = {};
    tiers.forEach(t => { tierById[t.id] = t; dem[t.id] = 0; });
    all.forEach(c => { if (c.visits && dem[c.tier_id] != null) dem[c.tier_id]++; });
    const hien = rows.slice(0, st.limit || 100);
    const dang = st.tier ? tierById[st.tier] : null;
    const cur = App.cur.name === 'card' ? App.cur.id : 0;

    const bang = `<div class="tblwrap"><table class="tbl">
      <thead><tr><th>Khách</th><th>Điện thoại</th><th>Hạng</th><th>Thợ quen</th><th class="r">Lần cắt</th>
        <th class="r">Đã chi</th><th>Ghé gần nhất</th><th>Quà chờ</th></tr></thead>
      <tbody>${hien.map(c => `<tr data-act="open" data-id="${c.id}">
        <td><b>${esc(c.name || '(chưa có tên)')}</b>${c.flagged ? ' <span class="badge bad">⚠︎</span>' : ''}</td>
        <td class="num">${esc(c.phone)}${c.birthday ? ` <span class="dim">🎂 ${ngaySinh(c.birthday)}</span>` : ''}</td>
        <td>${tierBadge(tierById[c.tier_id])}</td>
        <td>${esc(tenTho(c))}</td>
        <td class="r num">${c.cuts}</td>
        <td class="r num">${tien(c.spend)}</td>
        <td class="num">${c.last ? ngay(c.last) : '—'}</td>
        <td>${c.pending.length ? `<span class="badge gift">🎁 ${esc(c.pending.join(', '))}</span>` : ''}</td>
      </tr>`).join('')}</tbody></table></div>`;

    const danhSach = `<div class="list">${hien.map(c => `
        <button class="item${cur === c.id ? ' sel' : ''}" data-act="open" data-id="${c.id}"><div class="grow"><b>${esc(c.name || '(chưa có tên)')}</b>
          <div class="sub num">${esc(c.phone)} · ${c.cuts} lần cắt · ${tienGon(c.spend)}${c.last ? ' · ' + ngay(c.last) : ''}${tenTho(c) ? ' · ✂︎ ' + esc(tenTho(c)) : ''}</div></div>
          ${c.flagged ? '<span class="badge bad">⚠︎</span>' : ''}
          ${c.pending.length ? `<span class="badge gift">🎁 ${c.pending.length}</span>` : ''}
          ${tierBadge(tierById[c.tier_id])}</button>`).join('')}</div>`;

    return `<div class="wrap">
      ${head('Khách hàng', false, `<span class="dim">${rows.length} khách</span>`)}
      ${opt.compact ? '' : `<h3 style="margin-top:4px">Hạng & đặc quyền <span class="dim" style="font-weight:400">· bấm một hạng để lọc</span></h3>
        ${tierPanel(tiers, dem, st.tier, true)}`}
      ${opt.compact && dang ? `<div class="card" style="--tc:${esc(dang.color)}">${tierBadge(dang, true)}
        <span class="dim"> ${tierCond(dang)}</span>${perkList(perksOf(dang))}</div>` : ''}
      <input id="cusQ" class="inp" placeholder="Tìm tên hoặc số điện thoại   ( / )" value="${esc(st.q || '')}"
             autocomplete="off" style="margin:4px 0 10px">
      <div class="chips">
        <button class="chip${!st.tier && !st.only ? ' on' : ''}" data-act="cf" data-k="all">Tất cả</button>
        ${tiers.map(t => `<button class="chip${st.tier === t.id ? ' on' : ''}" data-act="cf" data-k="tier" data-v="${t.id}">${esc(t.name)}</button>`).join('')}
        ${all.some(c => c.visits && c.tier_id == null) ? `<button class="chip${st.only === 'notier' ? ' on' : ''}" data-act="cf" data-k="notier">Chưa lên hạng (${all.filter(c => c.visits && c.tier_id == null).length})</button>` : ''}
        <button class="chip${st.only === 'gift' ? ' on' : ''}" data-act="cf" data-k="gift">🎁 Chờ quà</button>
        <button class="chip${st.only === 'flag' ? ' on' : ''}" data-act="cf" data-k="flag">⚠︎ Có cờ</button>
        <button class="chip${st.only === 'bday' ? ' on' : ''}" data-act="cf" data-k="bday">🎂 Sinh nhật tháng này</button>
        <button class="chip${st.only === 'nobday' ? ' on' : ''}" data-act="cf" data-k="nobday">Chưa có ngày sinh</button>
      </div>
      <div class="chips">
        ${[['last', 'Ghé gần đây'], ['cuts', 'Cắt nhiều nhất'], ['spend', 'Chi nhiều nhất'], ['name', 'Tên A–Z']].map(([k, n]) =>
          `<button class="chip${(st.sort || 'last') === k ? ' on' : ''}" data-act="cs" data-k="${k}">${n}</button>`).join('')}
      </div>
      ${(App.data.barbersAll || []).length ? `<div class="chips">
        <button class="chip${!st.barber ? ' on' : ''}" data-act="cb" data-id="0">✂︎ Mọi thợ</button>
        ${App.data.barbersAll.map(b => `<button class="chip${st.barber === b.id ? ' on' : ''}" data-act="cb" data-id="${b.id}">${esc(b.name)}${b.active ? '' : ' (nghỉ)'}</button>`).join('')}
      </div>` : ''}
      ${hien.length ? (opt.table ? bang : danhSach) : '<div class="empty">Không có khách nào khớp.</div>'}
      ${rows.length > hien.length ? `<button class="btn" data-act="more" style="margin-top:12px">Hiện thêm (${rows.length - hien.length})</button>` : ''}
    </div>`;
  },

  /* ---------------- chương trình ---------------- */

  programs(rows){
    return `<div class="wrap">
      ${head('Quà theo mốc', true)}
      <p class="note">Mỗi chương trình đếm số lượt khách làm một loại dịch vụ, đủ mốc thì có quà.
        Chỉ lượt từ <b>ngày bắt đầu</b> trở đi mới được đếm — lịch sử cũ nhập từ KiotViet chỉ tính vào hạng.</p>
      ${rows.map(p => `<div class="card row progrow${p.active ? '' : ' off'}">
        <button class="grow" data-act="editProg" data-id="${p.id}" style="text-align:left;color:inherit;font:inherit;padding:0">
          <div class="row"><b class="grow">${esc(p.name)}</b>
            ${p.active ? '<span class="badge" style="color:var(--ok)">đang chạy</span>' : '<span class="badge">đã tắt</span>'}</div>
          <div class="sub">${esc(kindName(p.kind))} · ${p.steps.map(s => `lần ${s.at} → ${esc(s.gift)}`).join(' · ')}</div>
          <div class="dim">${p.repeat ? 'Lặp lại vòng mới' : 'Chỉ một vòng'} · từ ${ngay(p.start_date)}${p.end_date ? ' đến ' + ngay(p.end_date) : ''}</div>
        </button>
        ${congTac('progToggle', p.id, p.active)}
      </div>`).join('')}
      <button class="btn pri" data-act="editProg" data-id="0">+ Thêm chương trình</button>
    </div>`;
  },

  programEdit(p){
    const kinds = Object.assign({any: 'Mọi lượt ghé'}, App.kinds);
    return `<div class="wrap">
      ${head(p.id ? 'Sửa chương trình' : 'Chương trình mới', true)}
      <div class="card">
        <div class="field"><label>Tên</label><input data-pf="name" value="${esc(p.name)}"></div>
        <div class="grid2">
          <div class="field"><label>Đếm lượt</label><select data-pf="kind">
            ${Object.entries(kinds).map(([k, n]) => `<option value="${k}"${p.kind === k ? ' selected' : ''}>${esc(n)}</option>`).join('')}
          </select></div>
          <div class="field"><label>Trạng thái</label><select data-pf="active">
            <option value="1"${p.active ? ' selected' : ''}>Đang chạy</option>
            <option value="0"${p.active ? '' : ' selected'}>Tắt</option></select></div>
          <div class="field"><label>Bắt đầu đếm từ</label><input type="date" data-pf="start_date" value="${esc(p.start_date)}"></div>
          <div class="field"><label>Kết thúc (để trống = không hạn)</label><input type="date" data-pf="end_date" value="${esc(p.end_date || '')}"></div>
        </div>
        <label class="check"><input type="checkbox" data-pf="repeat"${p.repeat ? ' checked' : ''}>
          Đạt mốc cuối thì quay lại vòng mới (3-7-10 → 13-17-20 …)</label>
      </div>
      <div class="card">
        <h3>Mốc quà</h3>
        <div class="step dim" style="margin-bottom:4px"><span>Lần thứ</span><span>Quà tặng</span><span></span></div>
        ${p.steps.map((s, i) => `<div class="step">
          <input inputmode="numeric" data-step="${i}" data-f="at" value="${esc(s.at)}">
          <input data-step="${i}" data-f="gift" value="${esc(s.gift)}" placeholder="vd. Sáp vuốt tóc">
          <button class="x" data-act="stepDel" data-i="${i}" aria-label="Bỏ mốc">×</button></div>`).join('')}
        <button class="btn sm" data-act="stepAdd">+ Thêm mốc</button>
        <p class="dim" style="margin:10px 0 0">Muốn “mỗi lần uốn tặng tinh dầu”: đếm Uốn, một mốc lần thứ 1, bật lặp lại.</p>
      </div>
      ${p.id ? `<p class="note">Đổi mốc khi đã có khách nhận quà thì phần quà đã trao vẫn giữ nguyên, nhưng thứ tự mốc
        của những người đang giữa vòng sẽ tính theo mốc mới.</p>` : ''}
      <button class="btn pri" data-act="saveProg">Lưu chương trình</button>
      ${p.id ? `<button class="btn bad" data-act="delProg" style="margin-top:10px">Xoá chương trình</button>` : ''}
    </div>`;
  },

  /* ---------------- hạng ---------------- */

  /* Giá sau giảm của một món — cùng công thức mhQuote. */
  giaHang(u, p, round){
    const [buoc, kieu] = round || [1000, 'down'];
    if (!p) return u;
    let con = u - Math.round(u * p / 100000) * 1000;
    con = kieu === 'near' ? Math.round(con / buoc) * buoc : Math.floor(con / buoc) * buoc;
    return Math.max(0, Math.min(u, con));
  },

  tierPreview(rows, round, svc){
    const ds = (svc || []).slice(0, 6);
    if (!ds.length) return '';
    return `<div class="tblwrap"><table class="tbl xl">
      <thead><tr><th>Dịch vụ</th><th class="r">Giá gốc</th>${rows.map(t => `<th class="r">${esc(t.name)} −${Number(t.disc_pct) || 0}%</th>`).join('')}</tr></thead>
      <tbody>${ds.map(sv => `<tr style="cursor:default"><td>${esc(sv.name)}</td><td class="r num">${tien(sv.price)}</td>
        ${rows.map(t => { const g = this.giaHang(sv.price, Number(t.disc_pct) || 0, round);
          return `<td class="r num"><b>${tien(g)}</b>${g < sv.price ? `<div class="dim">giảm ${tienGon(sv.price - g)} · ${(Math.round((sv.price - g) / sv.price * 1000) / 10).toLocaleString('vi-VN')}%</div>` : ''}</td>`; }).join('')}</tr>`).join('')}
      </tbody></table></div>`;
  },

  tiers(rows, dem, round, svc){
    round = round || [1000, 'down'];
    return `<div class="wrap">
      ${head('Hạng thành viên', true)}
      ${this.tierDiscCard(true)}
      <div class="card"><h3>Làm tròn giá sau giảm</h3>
        <p class="dim" style="margin:0 0 10px">Giảm % cho ra giá lẻ (170k −5% = 161.500đ). Chọn cách làm tròn giá khách trả cho mỗi món:</p>
        <div class="grid2" style="max-width:520px">
          <select class="inp" id="roundStep">${[[1000, 'Tròn 1.000đ (gần như đúng %)'], [5000, 'Tròn 5.000đ'], [10000, 'Tròn 10.000đ']].map(([v, n]) =>
            `<option value="${v}"${round[0] === v ? ' selected' : ''}>${n}</option>`).join('')}</select>
          <select class="inp" id="roundMode"><option value="down"${round[1] === 'down' ? ' selected' : ''}>Làm tròn xuống (khách lợi)</option>
            <option value="near"${round[1] === 'near' ? ' selected' : ''}>Làm tròn gần nhất</option></select>
        </div>
        <h3 style="margin-top:14px">Giá khách trả theo hạng <span class="dim" style="font-weight:400">· đổi % bên dưới là bảng đổi theo</span></h3>
        <div id="tierPreview">${this.tierPreview(rows, round, svc)}</div>
      </div>
      <p class="note">Cộng dồn trọn đời, đạt <b>một trong hai</b> ngưỡng là lên hạng. Ngưỡng để 0 là không xét.
        Hạng đầu tiên để cả hai ngưỡng bằng 0 thì mọi khách có hạng ngay từ lần đầu; đặt ngưỡng (vd. từ 3 lần cắt)
        thì khách mới <b>chưa có hạng</b> — chưa được giảm giá — tới khi đạt.
        ${dem ? 'Số bên phải mỗi hạng là số khách sẽ nằm ở hạng đó <b>với ngưỡng đang gõ</b>.' : ''}</p>
      ${dem ? `<p class="dim" style="margin-top:-4px">Chưa lên hạng: <b id="tcNone">${dem.none || 0}</b> khách</p>` : ''}
      ${rows.map((t, i) => `<div class="erow">
        <div class="row"><b class="grow">${tierBadge(t, true)}</b>
          ${dem ? `<span class="badge" id="tc${i}">${dem[i]} khách</span>` : ''}
          ${i > 0 ? `<button class="x" data-act="tierDel" data-i="${i}" aria-label="Bỏ hạng">×</button>` : ''}</div>
        <div class="grid2">
          <div><label>Tên hạng</label><input data-tier="${i}" data-f="name" value="${esc(t.name)}"></div>
          <div><label>Màu</label><input type="color" data-tier="${i}" data-f="color" value="${esc(t.color)}"></div>
          <div><label>% giảm mỗi bill (dịch vụ được giảm)</label><input inputmode="numeric" data-tier="${i}" data-f="disc_pct" value="${t.disc_pct || ''}" placeholder="0 = không giảm"></div>
          <div></div>
          <div><label>Từ số lần cắt</label><input inputmode="numeric" data-tier="${i}" data-f="min_cuts" value="${t.min_cuts || ''}" placeholder="0 = không xét"></div>
          <div><label>Hoặc tổng chi từ (đ)</label><input inputmode="numeric" data-tier="${i}" data-f="min_spend" data-money value="${soTien(t.min_spend)}" placeholder="0 = không xét"></div>
        </div>
        <div style="margin-top:8px"><label>🎂 Quà sinh nhật (để trống = hạng này không có) — quầy sẽ hỏi ngày sinh khách từ hạng này</label>
          <input data-tier="${i}" data-f="bday_gift" value="${esc(t.bday_gift || '')}" placeholder="vd. Gội dưỡng miễn phí"></div>
        <div style="margin-top:8px"><label>Đặc quyền — mỗi dòng một điều (hiện trên thẻ khách và tab Khách)</label>
          <textarea data-tier="${i}" data-f="perks" rows="4" placeholder="Giảm 10% sản phẩm&#10;Ưu tiên đặt lịch">${esc(t.perks)}</textarea></div>
      </div>`).join('')}
      <button class="btn" data-act="tierAdd" style="margin-bottom:10px">+ Thêm hạng</button>
      <button class="btn pri" data-act="saveTiers">Lưu các hạng</button>
    </div>`;
  },

  /* ---------------- dịch vụ ---------------- */

  services(rows, groups){
    const o = (s, i) => `<div class="erow${s.active ? '' : ' void'}">
        <div class="grid2" style="margin-top:0">
          <div><label>Tên</label><input data-svc="${i}" data-f="name" value="${esc(s.name)}"></div>
          <div class="grid2" style="margin:0">
            <div><label>Nhóm</label><select data-svc="${i}" data-f="grp">
              ${groups.map(g => `<option value="${esc(g.code)}"${s.grp === g.code ? ' selected' : ''}>${esc(g.code)} · ${esc(g.name)}</option>`).join('')}
            </select></div>
            <div><label>Loại (tính mốc / hạng)</label><select data-svc="${i}" data-f="kind">
              ${Object.entries(App.kinds).map(([k, n]) => `<option value="${k}"${s.kind === k ? ' selected' : ''}>${esc(n)}</option>`).join('')}
            </select></div>
          </div>
          <div><label>Giá bán (đ)</label><input inputmode="numeric" data-svc="${i}" data-f="price" data-money value="${soTien(s.price)}" placeholder="0 = nhập tay"></div>
          <div><label>Mã KiotViet</label><input data-svc="${i}" data-f="kv_codes" value="${esc(s.kv_codes)}" autocapitalize="characters"></div>
          <div><label>Tiền công thợ / lượt (đ)</label><input inputmode="numeric" data-svc="${i}" data-f="wage" data-money value="${soTien(s.wage)}" placeholder="0"></div>
          <div><label>% hoa hồng cho thợ (trên tiền thực thu)</label><input inputmode="decimal" data-svc="${i}" data-f="comm_pct" value="${s.comm_pct || ''}" placeholder="vd. 15 (uốn), 12 (sản phẩm A)"></div>
          <div><label>Thời gian làm (phút) — để xếp lịch hẹn</label><input inputmode="numeric" data-svc="${i}" data-f="duration" value="${s.duration || ''}" placeholder="vd. 45"></div>
        </div>
        <div style="margin-top:8px"><label>Chú thích cho nhân viên — hiện khi rê chuột vào dịch vụ ở màn Bán hàng</label>
          <textarea data-svc="${i}" data-f="note" rows="2" placeholder="vd. Gồm cắt + gội + cạo mặt, khoảng 45 phút">${esc(s.note || '')}</textarea></div>
        <div class="row" style="margin-top:8px;flex-wrap:wrap">
          <label class="check grow"><input type="checkbox" data-svc="${i}" data-f="active"${s.active ? ' checked' : ''}> Hiện ở quầy</label>
          <label class="check grow"><input type="checkbox" data-svc="${i}" data-f="discountable"${s.discountable ? ' checked' : ''}> Được giảm theo hạng / khuyến mãi</label>
          <label class="check grow"><input type="checkbox" data-svc="${i}" data-f="bookable"${s.bookable ? ' checked' : ''}> Cho khách tự đặt online</label>
          <button class="link" data-act="svcUp" data-i="${i}">↑ Lên</button>
          <button class="link" data-act="svcAddIn" data-g="${esc(s.grp)}">+ Thêm vào nhóm này</button>
        </div>
      </div>`;
    const theoIdx = rows.map((s, i) => Object.assign({_i: i}, s));
    return `<div class="wrap">
      ${head('Dịch vụ & giá', true)}
      <p class="note"><b>Nhóm</b> để chia màn Bán hàng và tính KPI: thường A lẻ, B combo, C hoá chất, D sản phẩm.
        <b>Loại</b> quyết định mốc quà / số lần cắt lên hạng (combo cũng là "Cắt tóc"). Giá 0 = quầy tự nhập giá.
        Đổi giá chỉ áp cho hoá đơn từ giờ.<br><b>Tiền công / lượt</b> và <b>% hoa hồng</b> là phần của thợ, cộng vào lương tháng.</p>
      <div class="card"><h3>Các nhóm</h3>
        ${groups.map((g, k) => `<div class="row" style="margin-bottom:6px">
          <input class="inp" style="width:64px;text-align:center" data-grp="${k}" data-f="code" value="${esc(g.code)}">
          <input class="inp grow" data-grp="${k}" data-f="name" value="${esc(g.name)}">
          ${groups.length > 1 ? `<button class="x" data-act="grpDel" data-i="${k}" aria-label="Bỏ nhóm">×</button>` : ''}</div>`).join('')}
        <button class="btn sm" data-act="grpAdd">+ Thêm nhóm</button>
      </div>
      ${theoNhom(theoIdx, groups).map(([g, ds]) => `<h3 class="grphead" style="margin-top:16px"><b>${esc(g.code)}</b> ${esc(g.name)} <span class="dim" style="font-weight:400">· ${ds.length}</span></h3>
        ${ds.map(x => o(rows[x._i], x._i)).join('')}`).join('')}
      <button class="btn" data-act="svcAdd" style="margin:12px 0 10px">+ Thêm dịch vụ</button>
      <button class="btn pri" data-act="saveSvc">Lưu dịch vụ</button>
    </div>`;
  },

  /* ---------------- nhập KiotViet ---------------- */

  importView(st){
    const r = st.result;
    const s = r && r.stats;
    return `<div class="wrap">
      ${head('Nhập & đối soát KiotViet', true)}
      <div class="card">
        <p class="note" style="margin-top:0">Trong KiotViet: <b>Giao dịch → Hoá đơn → Xuất file → Hoá đơn chi tiết</b>. Chọn file .xlsx đó ở đây.<br>
          • <b>Lần đầu:</b> nhập file cả năm để khách cũ có ngay hạng (không sinh quà).<br>
          • <b>Hằng tuần:</b> nhập file tuần vừa rồi để khớp với lượt quầy đã ghi — lượt quầy quên ghi được thêm vào,
            lượt quầy ghi mà KiotViet không có hoá đơn thì bị gắn cờ.<br>
          Nhập trùng file không sao — hoá đơn đã nhập được bỏ qua.</p>
        <input type="file" id="kvFile" accept=".xlsx" class="inp" multiple>
        <p class="dim" style="margin:8px 0 0">Chọn được nhiều file một lúc (vd. 2023, 2024, 2026) — app gộp lại rồi nhập một lượt.</p>
        ${st.busy ? `<p class="dim">${esc(st.busy)}</p>` : ''}
        ${st.err ? `<p style="color:var(--bad)">${esc(st.err)}</p>` : ''}
      </div>
      ${st.file ? `<div class="card"><h3>${st.fileCount > 1 ? st.fileCount + ' file: ' : 'File: '}${esc(st.fileName)}</h3>
        <div class="dim">${st.file.invoices.length} hoá đơn (${st.file.lines} dòng hàng) từ ${ngay(st.file.from)} đến ${ngay(st.file.to)}
          · ${st.file.withPhone} hoá đơn có số điện thoại${st.file.cancelled ? ' · bỏ ' + st.file.cancelled + ' dòng đã huỷ' : ''}</div></div>` : ''}
      ${s ? `<div class="card">
        <h3>${r.committed ? '✓ Đã nhập' : 'Xem trước — chưa ghi gì'}</h3>
        <div class="stats">
          <div class="stat"><div class="n">${s.created}</div><div class="l">lượt ${r.committed ? 'đã' : 'sẽ'} thêm</div></div>
          <div class="stat"><div class="n">${s.linked}</div><div class="l">khớp lượt quầy đã ghi</div></div>
          <div class="stat"><div class="n">${s.new_customers}</div><div class="l">khách mới</div></div>
          <div class="stat"><div class="n">${s.dup}</div><div class="l">đã nhập trước đó</div></div>
        </div>
        <div class="dim">${s.walkin} hoá đơn khách lẻ (không số điện thoại) ${r.committed ? 'đã' : 'sẽ'} nhập thành hoá đơn không gắn khách —
          có trong sổ ngày và lương thợ, không vào hạng.</div>
        ${s.walkin_skipped ? `<div class="dim">${s.walkin_skipped} hoá đơn khách lẻ rơi vào những ngày quán đã bán bằng app — bỏ qua để khỏi đếm hai lần.</div>` : ''}
        ${s.pay_filled ? `<div class="dim">${s.pay_filled} hoá đơn đã nhập từ trước ${r.committed ? 'đã' : 'sẽ'} được điền tiền mặt / chuyển khoản / tip.</div>` : ''}
        ${r.barbers_new && r.barbers_new.length ? `<p class="note" style="margin-top:10px">Thợ lấy từ cột “Người bán”, ${r.committed ? 'đã' : 'sẽ'} thêm vào danh sách thợ:
          <b>${r.barbers_new.map(esc).join(', ')}</b>. Đổi tên hiển thị ở Thiết lập → Thợ cắt.</p>` : ''}
        ${s.barber_filled ? `<div class="dim">${s.barber_filled} lượt đã nhập từ trước ${r.committed ? 'đã' : 'sẽ'} được điền thợ.</div>` : ''}
        ${r.unmapped.length ? `<p class="note" style="margin-top:10px">Mã hàng chưa gắn vào dịch vụ nào (sẽ tính là “Khác”, không vào số lần cắt):
          ${r.unmapped.map(u => `<b>${esc(u.code)}</b> ${esc(u.name)} (${u.count})`).join(' · ')}.
          Thêm mã vào mục Dịch vụ rồi nhập lại cũng được — không sợ trùng.</p>` : ''}
        ${r.orphans.length ? `<h3 style="margin-top:14px;color:var(--bad)">${r.orphans.length} lượt quầy ghi không có hoá đơn cùng ngày</h3>
          <div class="list">${r.orphans.map(v => this.visitRow(Object.assign({}, v, {can_void: false}), true)).join('')}</div>
          <p class="dim">${r.committed ? 'Đã gắn cờ — xem ở Tổng quan.' : 'Áp dụng thì các lượt này sẽ bị gắn cờ để bạn xem lại.'}</p>` : ''}
        ${r.committed ? '' : `<button class="btn pri" data-act="importGo" style="margin-top:12px">Áp dụng</button>`}
      </div>` : ''}
    </div>`;
  },

  /* ---------------- thợ cắt ---------------- */

  barbers(rows){
    return `<div class="wrap">
      ${head('Thợ cắt', true)}
      <p class="note">Quầy chọn thợ mỗi lần ghi lượt. <b>Tên bên KiotViet</b> là tên ở cột “Người bán” trong file hoá đơn —
        để nhập file thì biết lượt nào của ai. Thợ nghỉ thì bỏ tick, đừng xoá: lịch sử khách quen vẫn giữ.
        <br><b>Khách quen</b> = khách có từ 3 lượt, và thợ này là người cắt cho họ nhiều nhất.</p>
      ${rows.map((b, i) => `<div class="erow${b.active ? '' : ' void'}">
        ${b.id ? `<div class="row"><b class="grow">${esc(b.name)}</b>
          <span class="dim num">${b.visits} lượt · ${b.customers} khách · <b style="color:var(--acc)">${b.loyal} khách quen</b>${b.last ? ' · gần nhất ' + ngay(b.last) : ''}</span></div>` : '<b>Thợ mới</b>'}
        <div class="grid2">
          <div><label>Tên hiển thị</label><input data-bb="${i}" data-f="name" value="${esc(b.name)}"></div>
          <div><label>Tên bên KiotViet (cột Người bán)</label><input data-bb="${i}" data-f="kv_name" value="${esc(b.kv_name)}"></div>
          <div><label>Lương cứng / tháng (đ)</label><input inputmode="numeric" data-bb="${i}" data-f="base_salary" data-money value="${soTien(b.base_salary)}" placeholder="0"></div>
        </div>
        <div class="row" style="margin-top:8px">
          <label class="check grow"><input type="checkbox" data-bb="${i}" data-f="active"${b.active ? ' checked' : ''}> Đang làm (hiện ở quầy)</label>
          ${b.id ? `<button class="link" data-act="thoKhach" data-id="${b.id}">Xem khách quen ›</button>` : ''}
        </div>
      </div>`).join('')}
      <button class="btn" data-act="barberAdd" style="margin-bottom:10px">+ Thêm thợ</button>
      <button class="btn pri" data-act="saveBarbers">Lưu</button>
    </div>`;
  },

  /* ---------------- chấm công ---------------- */

  /* Giờ dạng 7g05 — đọc nhanh hơn 7,08 giờ. */
  ccGio(h){ const m = Math.round((h || 0) * 60); return Math.floor(m / 60) + 'g' + String(m % 60).padStart(2, '0'); },

  ccCo(flags){
    const ten = {FAR_AWAY: 'xa tiệm', TOO_LONG: 'ca quá dài', EDITED: 'chủ đã sửa'};
    return (flags || []).map(f => `<span class="badge ${f === 'EDITED' ? '' : 'bad'}">${ten[f] || esc(f)}</span>`).join(' ');
  },

  /* Ô mã đang chạy — chủ và máy quầy. */
  ccMa(c){
    if (!c) return '<div class="card ccma dim">Đang lấy mã…</div>';
    return `<div class="card ccma"><div class="dim">Mã chấm công</div>
      <div class="cccode num" id="ccCode">${esc(c.code.slice(0, 3))} ${esc(c.code.slice(3))}</div>
      <div class="ccbar"><i id="ccBar" style="width:${Math.round(c.left / c.period * 100)}%"></i></div>
      <div class="dim" style="font-size:13px">Nhân viên & thợ mở app trên điện thoại → ⏱ Chấm công → gõ mã này. Mã đổi 30 giây một lần.</div></div>`;
  },

  ccHomNay(rows, now){
    if (!rows.length) return '<div class="card dim">Hôm nay chưa ai chấm công.</div>';
    return `<div class="list">${rows.map(r => `<div class="item"><div class="grow"><b>${esc(r.name)}</b>
        <div class="sub">${r.date !== App.today ? ngayNgan(r.date) + ' · ' : ''}vào ${r.in}${r.out ? ' · ra ' + r.out : ''} · ${this.ccGio(r.hours)} ${this.ccCo(r.flags)}</div></div>
        ${r.out ? '<span class="badge">đã về</span>' : '<span class="badge okb">● đang làm</span>'}</div>`).join('')}</div>`;
  },

  /* Màn máy quầy: mã to + ai đang trong ca. */
  ccQuay(c){
    return `<div class="wrap" style="max-width:640px">
      ${head('Chấm công')}
      ${this.ccMa(c)}
      <h3>Hôm nay</h3>
      ${c ? this.ccHomNay(c.rows) : ''}
    </div>`;
  },

  /* Điện thoại nhân viên / thợ. */
  ccToi(st, mine, ui){
    if (!st) return `<div class="wrap">${head('Chấm công')}<div class="card dim">Đang tải…</div></div>`;
    const dang = st.in_shift, gioNay = dang ? (Date.now() / 1000 - st.since) / 3600 : 0;
    return `<div class="wrap" style="max-width:560px">
      ${head('Chấm công')}
      <div class="card ccme ${dang ? 'on' : ''}">
        <div class="ccst">${dang ? `🟢 Đang trong ca từ <b>${esc(st.since_time)}</b> · ${this.ccGio(gioNay)}` : '⚪ Chưa vào ca'}</div>
        <form id="ccPunch" autocomplete="off">
          <label class="flabel">Mã 6 số trên máy quầy</label>
          <input class="bigsearch ccin" name="code" inputmode="numeric" pattern="[0-9 ]*" maxlength="7" placeholder="••• •••" autocomplete="one-time-code">
          <button class="btn pri" type="submit" style="width:100%;margin-top:10px;padding:14px;font-size:17px">${dang ? '⏹ Ra ca' : '▶︎ Vào ca'}</button>
        </form>
        <div class="dim" style="font-size:13px;margin-top:8px">Mã hiện ở máy tính quầy, mục ⏱ Chấm công. Giờ lấy theo máy chủ, không theo điện thoại.${st.shop_set ? ' Máy sẽ hỏi vị trí — cho phép để chủ thấy bạn chấm ở tiệm.' : ''}</div>
      </div>
      <div class="ccstat"><div><small>Tuần này</small><b class="num">${this.ccGio(st.week_hours)}</b></div>
        <div><small>Tháng này</small><b class="num">${this.ccGio(st.month_hours)}</b></div>
        ${mine ? `<div><small>Ngày công tháng</small><b class="num">${mine.days}</b></div>` : ''}</div>
      <h3>Các ca tháng này</h3>
      ${mine && mine.rows.length ? `<div class="list">${mine.rows.map(r => `<div class="item"><div class="grow">
          <b>${thuCua(r.date)} ${ngayNgan(r.date)}</b> <span class="dim">${r.in} – ${r.out || '…'}</span> ${this.ccCo(r.flags)}
          ${r.note ? `<div class="sub">${esc(r.note)}</div>` : ''}</div><b class="num">${this.ccGio(r.hours)}</b></div>`).join('')}</div>`
        : '<div class="card dim">Chưa có ca nào.</div>'}
    </div>`;
  },

  /* Chủ: mã, hôm nay, bảng công tháng, sửa ca, vị trí tiệm. */
  ccChu(d, c, ui){
    const m = d.month, [y, mo] = m.split('-').map(Number);
    const homNay = d.rows.filter(r => r.date === d.today || !r.out);
    const ai = ui.who ? d.people.find(p => p.user_id === ui.who) : null;
    const caCua = ai ? d.rows.filter(r => r.user_id === ai.user_id && r.date.slice(0, 7) === m).reverse() : [];
    const vai = r => ({barber: 'thợ', staff: 'nhân viên', owner: 'chủ'})[r] || r;
    const form = (r) => `<form class="ccEdit card" data-id="${r ? r.id : 0}" autocomplete="off">
        ${r ? '' : `<label class="flabel">Người</label><select class="inp" name="user_id">${d.people.filter(p => p.active).map(p => `<option value="${p.user_id}"${ai && ai.user_id === p.user_id ? ' selected' : ''}>${esc(p.name)} (${vai(p.role)})</option>`).join('')}</select>`}
        <div class="grid3"><div><label class="flabel">Ngày</label><input class="inp" type="date" name="date" value="${r ? r.date : d.today}"></div>
          <div><label class="flabel">Vào</label><input class="inp" name="in" value="${r ? r.in : ''}" placeholder="08:30" inputmode="numeric"></div>
          <div><label class="flabel">Ra <span class="dim">(trống = đang làm)</span></label><input class="inp" name="out" value="${r && r.out ? r.out : ''}" placeholder="17:30" inputmode="numeric"></div></div>
        <label class="flabel">Ghi chú</label><input class="inp" name="note" value="${r ? esc(r.note) : ''}" placeholder="vd. quên chấm ra" maxlength="200">
        <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn pri" type="submit" style="flex:1 1 100%">Lưu</button>
          <button type="button" class="btn" data-act="ccEditOff" style="flex:1">Thôi</button>
          ${r ? `<button type="button" class="btn" data-act="ccDel" data-id="${r.id}" style="flex:1">Xoá ca</button>` : ''}</div></form>`;
    return `<div class="wrap" style="max-width:820px">
      ${head('Chấm công', false, `<button class="chip" data-act="ccShowCode">${ui.code ? 'Ẩn mã' : '🔢 Hiện mã'}</button>`)}
      ${ui.code ? this.ccMa(c) : ''}
      <h3>Hôm nay</h3>
      ${this.ccHomNay(homNay)}

      <div class="row" style="margin:18px 0 8px;gap:8px"><h3 class="grow" style="margin:0">Bảng công tháng ${mo}/${y}</h3>
        <button class="chip" data-act="ccMonth" data-d="-1">‹</button><button class="chip" data-act="ccMonth" data-d="1">›</button></div>
      ${d.people.length ? `<div class="list">${d.people.map(p => `<button class="item${ai && ai.user_id === p.user_id ? ' on' : ''}" data-act="ccWho" data-id="${p.user_id}">
          <div class="grow"><b>${esc(p.name)}</b> <span class="dim">· ${vai(p.role)}${p.active ? '' : ' · đã tắt'}</span>
            ${p.open ? ' <span class="badge okb">● đang làm</span>' : ''}${p.flags ? ` <span class="badge bad">${p.flags} ca cần xem</span>` : ''}</div>
          <div style="text-align:right"><b class="num">${this.ccGio(p.hours)}</b><div class="sub">${p.days} ngày công</div></div></button>`).join('')}</div>`
        : `<div class="card dim">Chưa có ai chấm công. Tạo tài khoản <b>Nhân viên</b> (lễ tân) hoặc <b>Thợ</b> ở Thiết lập → Tài khoản — mỗi người đăng nhập trên điện thoại của mình để chấm công.</div>`}

      ${ai ? `<h3 style="margin-top:16px">${esc(ai.name)} — các ca tháng ${mo}/${y}</h3>
        ${caCua.length ? `<div class="list">${caCua.map(r => ui.edit === r.id ? form(r) : `<div class="item"><div class="grow">
            <b>${thuCua(r.date)} ${ngayNgan(r.date)}</b> <span class="dim">${r.in} – ${r.out || '…'}</span> ${this.ccCo(r.flags)}
            <div class="sub">${r.in_dist_m != null ? 'vào cách tiệm ' + r.in_dist_m + 'm' : 'vào: không có vị trí'}${r.out ? (r.out_dist_m != null ? ' · ra cách ' + r.out_dist_m + 'm' : '') : ''}${r.note ? ' · ' + esc(r.note) : ''}</div></div>
            <b class="num">${this.ccGio(r.hours)}</b><button class="chip" data-act="ccEdit" data-id="${r.id}">Sửa</button></div>`).join('')}</div>`
          : '<div class="card dim">Tháng này chưa có ca nào.</div>'}` : ''}
      ${ui.edit === 0 ? form(null) : `<button class="btn" data-act="ccEdit" data-id="0" style="margin-top:10px">+ Thêm ca (quên chấm)</button>`}

      <h3 style="margin-top:22px">Vị trí tiệm</h3>
      <div class="card"><p class="dim" style="margin-top:0">Lúc chấm công, điện thoại gửi kèm vị trí. Cách tiệm xa hơn bán kính thì ca đó gắn cờ <b>xa tiệm</b> để bạn xem lại — không chặn (GPS trong nhà hay lệch). Việc phải có mặt ở tiệm do mã 6 số ở quầy lo.</p>
        <div>${d.shop.lat ? `📍 Đã đặt · bán kính <b>${d.shop.radius}m</b>` : '<span style="color:var(--warn)">Chưa đặt vị trí tiệm</span>'}</div>
        <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap"><label class="dim">Bán kính <input class="inp" id="ccR" value="${d.shop.radius}" inputmode="numeric" style="width:80px;display:inline-block"> m</label>
          <button class="btn" data-act="ccPlace">📍 Đặt = chỗ tôi đang đứng</button>
          ${d.shop.lat ? '<button class="btn" data-act="ccPlaceClear">Bỏ</button>' : ''}</div></div>
    </div>`;
  },

  /* ---------------- tài khoản ---------------- */

  users(rows, barbers){
    const chonTho = (u) => `<select name="barber_id"><option value="0">— chọn thợ —</option>
      ${(barbers || []).map(b => `<option value="${b.id}"${u.barber_id === b.id ? ' selected' : ''}>${esc(b.name)}${b.active ? '' : ' (nghỉ)'}</option>`).join('')}</select>`;
    const chonVai = (u) => `<select name="role"><option value="counter"${u.role === 'counter' || !u.role ? ' selected' : ''}>Quầy chung — máy tính tiền</option>
      <option value="staff"${u.role === 'staff' ? ' selected' : ''}>Nhân viên — chấm công</option>
      <option value="barber"${u.role === 'barber' ? ' selected' : ''}>Thợ — hoá đơn của mình, chấm công</option></select>`;
    return `<div class="wrap">
      ${head('Tài khoản', true)}
      <p class="note"><b>Quầy</b>: tính tiền, tra khách, trao quà, xem báo cáo hôm nay, chốt ca. Không huỷ, không sửa được hoá đơn —
        nhầm thì bấm 📣 Báo sai, chủ quán sửa. Không xem được số điện thoại đầy đủ, giá vốn, lương.<br>
        <b>Nhân viên</b> (lễ tân…): tài khoản riêng của từng người, mở trên điện thoại của họ để <b>chấm công vào / ra ca</b> bằng mã 6 số ở máy quầy. Tên tài khoản là tên hiện ở "Ai nhận ca" trong Két.<br>
        <b>Thợ</b>: chỉ xem hoá đơn ghi tên mình theo tháng (đếm từng món), báo sai / báo thiếu hoá đơn, chấm công. Không tính tiền, không tra khách, không đứng quầy.</p>
      ${rows.map(u => `<form class="erow" data-user="${u.id}">
        <div class="row"><b class="grow">${esc(u.name)}</b>
          <span class="badge">${{owner: 'chủ', barber: 'thợ', staff: 'nhân viên'}[u.role] || 'quầy'}</span>
          ${u.active ? '' : '<span class="badge bad">đã tắt</span>'}</div>
        <div class="dim">${u.last_seen ? 'Dùng gần nhất ' + new Date(u.last_seen * 1000).toLocaleString('vi-VN') : 'Chưa đăng nhập'}</div>
        <div class="grid2">
          <div><label>Tên hiển thị</label><input name="name" value="${esc(u.name)}"></div>
          <div><label>Tên đăng nhập</label><input name="username" value="${esc(u.username)}" autocapitalize="off"></div>
          <div><label>Mật khẩu mới (để trống = giữ)</label><input name="password" autocapitalize="off" autocomplete="new-password"></div>
          <div><label>Trạng thái</label><select name="active"${u.role === 'owner' ? ' disabled' : ''}>
            <option value="1"${u.active ? ' selected' : ''}>Đang dùng</option><option value="0"${u.active ? '' : ' selected'}>Tắt</option></select></div>
          ${u.role === 'owner' ? '' : `<div><label>Loại tài khoản</label>${chonVai(u)}</div><div><label>Thợ (nếu là tài khoản thợ)</label>${chonTho(u)}</div>`}
        </div>
        <button class="btn sm pri" type="submit" style="margin-top:10px">Lưu</button>
      </form>`).join('')}
      <form class="erow" data-user="0">
        <b>Thêm tài khoản</b>
        <div class="grid2">
          <div><label>Tên hiển thị</label><input name="name" placeholder="vd. Phú"></div>
          <div><label>Tên đăng nhập</label><input name="username" placeholder="vd. phu" autocapitalize="off"></div>
          <div><label>Mật khẩu</label><input name="password" autocapitalize="off" autocomplete="new-password"></div>
          <div><label>Loại tài khoản</label>${chonVai({role: 'counter'})}</div>
          <div><label>Thợ (nếu là tài khoản thợ)</label>${chonTho({})}</div>
        </div>
        <button class="btn sm pri" type="submit" style="margin-top:10px">Tạo</button>
      </form>
    </div>`;
  },

  audit(rows){
    const ten = {login: 'Đăng nhập', visit_add: 'Ghi lượt', bill_create: 'Tính tiền', visit_void: 'Huỷ hoá đơn', reward_give: 'Trao quà',
      promo_save: 'Sửa khuyến mãi', promo_del: 'Xoá khuyến mãi', payroll_close: 'Chốt lương', payroll_reopen: 'Mở lại lương',
      payroll_adjust: 'Thưởng / trừ lương', payroll_adjust_del: 'Xoá thưởng / trừ', payroll_adjust_edit: 'Sửa thưởng / trừ', barbers_save: 'Sửa thợ',
      reward_ungive: 'Hoàn quà', customer_create: 'Thêm khách', customer_update: 'Sửa khách',
      services_save: 'Sửa dịch vụ', tiers_save: 'Sửa hạng', program_save: 'Sửa chương trình',
      program_del: 'Xoá chương trình', program_off: 'Tắt chương trình', promo_toggle: 'Bật/tắt khuyến mãi', ticket_cancel: 'Huỷ phiếu khách', steps_save: 'Sửa quy trình phục vụ', program_toggle: 'Bật/tắt chương trình quà', import: 'Nhập KiotViet',
      user_save: 'Sửa tài khoản', change_password: 'Đổi mật khẩu', report_add: '📣 Báo sai', report_resolve: 'Xử lý báo sai',
      shift_close: 'Chốt ca (theo ngày cũ)', drawer_open: 'Nhận ca', drawer_close: 'Chốt ca', drawer_rut: 'Rút két', cash_adjust: 'Chỉnh tiền đầu ca', cash_withdraw: 'Chủ rút tiền giữa ca', cash_move: 'Tiền ngoài luồng', cash_move_del: 'Xoá tiền ngoài luồng', visit_barber: 'Đổi thợ',
      task_save: 'Đặt việc', task_del: 'Xoá việc', task_done: '✅ Làm xong việc', task_undo: 'Bỏ đánh dấu việc',
      notice_save: '📢 Đăng thông báo', notice_del: 'Xoá thông báo',
      stock_add: '🍪 Thêm món trà bánh', stock_edit: 'Sửa món trà bánh', stock_del: 'Xoá món trà bánh', stock_group: 'Thư mục trà bánh',
      stock_order: '🛒 Đã đặt trà bánh', stock_unorder: 'Bỏ dấu đã đặt trà bánh', stock_in: '📦 Hàng trà bánh về',
      clock_in: '⏱ Vào ca', clock_out: '⏱ Ra ca', cc_edit: 'Sửa giờ công', cc_del: 'Xoá ca chấm công', cc_place: 'Đặt vị trí tiệm'};
    return `<div class="wrap">
      ${head('Nhật ký', true)}
      <div class="list">${rows.map(r => `<div class="item"><div class="grow">
        <b>${esc(ten[r.action] || r.action)}</b> <span class="dim">· ${esc(r.name || '?')}</span>
        ${r.detail ? `<div class="sub" style="word-break:break-word">${esc(r.detail)}</div>` : ''}</div>
        <span class="dim num">${esc(r.time)}</span></div>`).join('')}</div>
    </div>`;
  },

  password(){
    return `<div class="wrap">
      ${head('Đổi mật khẩu chủ', true)}
      <form id="pwForm" class="card">
        <div class="field"><label>Mật khẩu hiện tại</label><input name="old_password" type="password" autocomplete="current-password"></div>
        <div class="field"><label>Mật khẩu mới</label><input name="new_password" type="password" autocomplete="new-password"></div>
        <button class="btn pri" type="submit">Đổi</button>
      </form>
    </div>`;
  }
};
