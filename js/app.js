/* Luồng app: đang ở màn hình nào, bấm nút thì làm gì.

   Không dùng khung nào cả — viết tay còn ngắn hơn đi cài thư viện, và
   máy tính bảng cũ ở quầy mở vẫn nhanh.

   Điều hướng là một chồng màn hình: thanh tab dưới đặt lại chồng, mở thẻ
   khách hay mục thiết lập thì đẩy thêm, nút ‹ thì rút ra.             */

const $ = s => document.querySelector(s);

function toast(msg, kind){
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast' + (kind ? ' ' + kind : '');
  t.hidden = false;
  clearTimeout(toast._h);
  toast._h = setTimeout(() => { t.hidden = true; }, kind === 'bad' ? 5000 : 2600);
}

const App = {
  stack: [{name: 'lookup'}],
  kinds: {}, shop: '', today: '', undoMinutes: 15,
  services: null,
  barbers: null,          /* thợ đang làm — để chọn khi ghi lượt */
  look: {q: '', mode: 'num', rows: null, err: ''},
  cus: {q: '', tier: null, only: '', sort: 'last', limit: 100, barber: null},
  ui: {justGot: []},
  data: {},
  posData: {},
  pos: null,              /* phiếu đang mở trên màn — giữ nguyên khi chuyển tab qua lại */
  /* Các phiếu khách đang trong tiệm (nhiều hoá đơn cùng lúc) — xem tixSync. */
  tix: [], _paid: [],
  pay: {open: 0},
  mine: {month: ''},
  sched: {date: '', sel: 0, form: null, off: null, mode: 'day'},
  /* Bảng tin: thông báo đang sửa, việc đang mở / bước đã tick / ảnh vừa chụp. */
  boardUi: {ntEdit: null, tkNew: false, tkOpen: '', tkSteps: {}, tkPhoto: {}, tkNote: {}},
  taskUi: {tkEdit: null},
  badge: {notices: 0, tasks: 0, stock: 0, stale: 0},
  tierDisc: true,
  /* Hoá đơn lưu trên máy lúc mất mạng, chờ gửi — xem queueFlush. */
  queue: [],
  qOpen: false,         /* công tắc chung "giảm giá theo hạng" (settings.tier_disc) */

  iso(x){ return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); },
  addDays(d, n){ const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + n); return this.iso(x); },
  /* Thứ Hai của tuần chứa ngày d. */
  weekStart(d){ const x = new Date(d + 'T00:00:00'); return this.addDays(d, -((x.getDay() + 6) % 7)); },
  bills: {preset: 'today', from: '', to: '', q: '', barber: '', only: '', pay: '', src: '', limit: 200},

  get cur(){ return this.stack[this.stack.length - 1]; },

  /* Màn hình đủ rộng để đặt danh sách và thẻ khách cạnh nhau. */
  wide(){ return window.innerWidth >= 1200; },

  /* Đang mở thẻ khách từ Tra cứu / Khách hàng trên màn rộng → chia đôi. */
  splitFrom(){
    const prev = this.stack[this.stack.length - 2];
    return this.cur.name === 'card' && prev && (prev.name === 'lookup' || prev.name === 'customers') && this.wide()
      ? prev.name : null;
  },

  fold(s){
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
  },

  async start(){
    API.load();
    document.addEventListener('click',  e => this.onClick(e));
    document.addEventListener('submit', e => this.onSubmit(e));
    document.addEventListener('input',  e => this.onInput(e));
    document.addEventListener('change', e => this.onChange(e));
    document.addEventListener('keydown', e => this.onKey(e));
    /* Ô tiền vừa được điền sẵn theo khoản cũ: bấm vào là bôi đen, gõ số mới đè lên chứ không nối đuôi. */
    document.addEventListener('focusin', e => { const t = e.target; if ((t.name === 'rate' && t.form && t.form.dataset.goi) || t.classList.contains('stq')) t.select(); });
    document.addEventListener('focusout', e => { if (e.target.classList.contains('stq')) this.khoGo(e.target); });
    document.addEventListener('pointerdown', e => { const h = e.target.closest && e.target.closest('.dragh'); if (h) this.payDrag(e, h); this._dangNhan = Date.now(); });
    ['pointerup', 'pointercancel'].forEach(k => document.addEventListener(k, () => setTimeout(() => { this._dangNhan = 0; }, 0)));
    /* Kéo cửa sổ hẹp lại / rộng ra thì đổi giữa chia đôi và một cột. */
    let rz;
    window.addEventListener('resize', () => {
      clearTimeout(rz);
      const w = this.wide();
      /* Chỉ vẽ lại màn có chia đôi. Vẽ lại màn Dịch vụ / Hạng là tải lại từ
         máy chủ — mất sạch chỗ đang sửa dở chỉ vì kéo cửa sổ. */
      rz = setTimeout(() => {
        if (w === this._wasWide) return;
        this._wasWide = w;
        if (['card', 'lookup', 'customers'].includes(this.cur.name)) this.render();
        else if (this.cur.name === 'pos') this.drawPos();
      }, 200);
    });
    this._wasWide = this.wide();
    if (API.token){
      try{ this.applyMe(await API.call('me')); this.badgeRefresh(true); }
      catch(e){ /* hết phiên thì API.call đã dọn token; lỗi mạng thì vẫn thử vẽ */ }
    }
    this.queueLoad();
    this.tixLoad();
    window.addEventListener('online',  () => { this.drawQbar(); this.queueFlush(); this.tixSync(); });
    window.addEventListener('offline', () => this.drawQbar());
    setInterval(() => { if (this.queue.some(x => x.status === 'wait')) this.queueFlush(); }, 20000);
    /* Màn bán hàng đang mở: 20 giây hỏi một lần phiếu ở máy khác (chủ mở
       phiếu trên điện thoại, quầy thấy ngay). */
    setInterval(() => { if (!document.hidden && this.cur.name === 'pos' && this.today) this.tixPull(true); }, 20000);
    /* Màn Trà bánh để mở ở quầy: chủ vừa đánh dấu đã đặt thì quầy cũng thấy. */
    setInterval(() => { if (!document.hidden) this.khoLai(); }, 30000);
    /* Service worker giữ sẵn trang + css/js trên máy: mất mạng mà lỡ tải lại
       trang thì app vẫn mở được để tính tiền. Chỉ bật trên máy chủ thật. */
    if ('serviceWorker' in navigator && location.protocol === 'https:')
      navigator.serviceWorker.register('sw.js').catch(() => {});
    this.queueFlush();
    /* Máy quầy mở cả ngày: vài phút hỏi một lần có thông báo / việc mới không.
       Mở lại app sau một lúc cất đi cũng hỏi — sang ngày mới thì biết ngay. */
    setInterval(() => { if (!document.hidden) this.badgeRefresh(true); }, 3 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden){ this.badgeRefresh(); this.khoLai(); } });
    this.go(this.homeTab());
  },

  homeTab(){ return API.isOwner() ? 'dash' : API.isBarber() ? 'bsched' : API.isStaff() ? 'cc' : 'pos'; },

  applyMe(r){
    this.kinds = r.kinds; this.shop = r.shop; this.undoMinutes = r.undo_minutes;
    this.setToday(r.today); this._coMe = true;
    if (r.tier_disc !== undefined) this.tierDisc = r.tier_disc;
    API.save(API.token, r.user);
  },

  /* Ngày hôm nay theo máy chủ. Máy quầy để mở qua đêm không ai tải lại
     trang, nên câu trả lời nào có ngày cũng đi qua đây: sang ngày mới thì các
     màn đang đứng ở "hôm nay" dời theo, không ghi nhầm vào hôm qua. */
  setToday(d){
    const cu = this.today;
    if (!d || d === cu) return;
    this.today = d;
    if (!cu) return;
    if (this.sched.date === cu && !this.sched.form) Object.assign(this.sched, {date: d, sel: 0});
    if (this.bills.preset && this.bills.from) this.billsPreset(this.bills.preset);
    if (this.ccUi.month === cu.slice(0, 7)) this.ccUi.month = d.slice(0, 7);
    if (this.svcMonth === cu.slice(0, 7)) this.svcMonth = d.slice(0, 7);
    const o = document.activeElement, dangGo = o && /^(INPUT|TEXTAREA|SELECT)$/.test(o.tagName);
    if (dangGo) return;
    if (this.cur.name === 'pos'){ if (this.pos && !this.pos.done) this.drawPos(); }
    else if (['dash', 'day', 'bills', 'sched', 'bsched', 'ket', 'cc'].includes(this.cur.name)) this.render();
  },

  /* ---------------- điều hướng ---------------- */

  tabs(){
    if (API.isBarber()) return [['bsched', '📅', 'Lịch hẹn'], ['cc', '⏱', 'Chấm công'], ['mine', '🧾', 'Hoá đơn'], ['board', '📢', 'Bảng tin'], ['more', '☰', 'Khác']];
    if (API.isStaff()) return [['cc', '⏱', 'Chấm công'], ['more', '☰', 'Khác']];
    return API.isOwner()
      ? [['pos', '💳', 'Bán hàng'], ['sched', '📅', 'Lịch hẹn'], ['customers', '👥', 'Khách'], ['day', '📋', 'Sổ ngày'], ['ket', '💵', 'Két'], ['cc', '⏱', 'Chấm công'], ['bills', '🧾', 'Hoá đơn'],
         ['board', '📢', 'Bảng tin'], ['kho', '🍪', 'Trà bánh', 'tpc'], ['dash', '📊', 'Tổng quan'], ['payroll', '💰', 'Lương'], ['more', '⚙︎', 'Thiết lập']]
      : [['pos', '💳', 'Bán hàng'], ['ket', '💵', 'Két'], ['cc', '⏱', 'Chấm công'], ['sched', '📅', 'Lịch hẹn'], ['board', '📢', 'Bảng tin'], ['kho', '🍪', 'Trà bánh'], ['lookup', '🔎', 'Tra khách'], ['day', '📋', 'Báo cáo'], ['more', '☰', 'Khác']];
  },

  /* Tên quán và gợi ý phím tắt chỉ hiện khi thanh tab thành thanh bên
     trái trên máy tính (CSS ẩn đi trên điện thoại). Tab Bảng tin có chấm:
     đỏ = thông báo chưa đọc, vàng = việc của mình hôm nay còn lại. Trà bánh:
     số món cần đặt, "!" = lâu rồi chưa ai đếm lại. Thanh dưới trên điện thoại
     của chủ đã kín nên mục Trà bánh chỉ có trên máy tính (tpc); điện thoại vào
     từ Tổng quan, và chấm nhắc cũng nằm ở đó (tmob). */
  tabNgan: {pos: 'Bán', sched: 'Lịch', customers: 'Khách', day: 'Sổ', ket: 'Két', cc: 'Công', bills: 'HĐ', board: 'Tin', kho: 'Bánh', dash: 'Tổng', payroll: 'Lương', more: 'Cài', lookup: 'Tra'},
  tabNganQuay: {day: 'B.cáo', more: 'Khác'},          // quầy gọi hai mục này bằng tên khác

  drawTabs(){
    const tabs = $('#tabs');
    if (!tabs || tabs.hidden) return;
    const root = this.stack[0].name, b = this.badge;
    const kho = b.stock || (b.stale ? '!' : '');
    const cham = id => id === 'board' ? (b.notices ? `<i class="tdot">${b.notices}</i>` : b.tasks ? `<i class="tdot warn">${b.tasks}</i>` : '')
      : kho && (id === 'kho' || id === 'dash') ? `<i class="tdot warn${id === 'dash' ? ' tmob' : ''}">${kho}</i>` : '';
    const ds = this.tabs();
    tabs.classList.toggle('many', ds.length > 8);
    tabs.innerHTML = `<div class="brand"><b>✂︎ Hội viên</b><small>${esc(this.shop)}</small></div>`
      /* Nhiều tab trên điện thoại: hiện tên ngắn (CSS chọn), máy tính vẫn tên đủ. */
      + ds.map(([id, ic, ten, chi]) => { const ngan = (!API.isOwner() && this.tabNganQuay[id]) || this.tabNgan[id] || ten;
      return `<button data-act="tab" data-id="${id}" class="${root === id ? 'on' : ''}${chi ? ' ' + chi : ''}" title="${esc(ten)}"><span>${ic}${cham(id)}</span><em class="tfull">${ten}</em><em class="tshort">${ngan}</em></button>`; }).join('')
      + `<div class="hint"><kbd>/</kbd> tìm khách<br><kbd>Esc</kbd> đóng thẻ</div>`;
  },

  async badgeRefresh(force){
    if (!API.token || API.isStaff()) return;
    if (!force && Date.now() - (this._bAt || 0) < 60000) return;
    this._bAt = Date.now();
    let r;
    try{ r = await API.call('board_count'); }catch(e){ return; }
    this.setToday(r.today);
    const cu = this.badge.notices;
    this.badge = {notices: r.notices, tasks: r.tasks, stock: r.stock, stale: r.stock_stale};
    this.drawTabs();
    if (cu !== r.notices) this.noticeBarSync();
  },

  /* Cập nhật dải "có thông báo mới" trên màn đang mở mà không vẽ lại cả màn. */
  noticeBarSync(){
    const cu = document.querySelector('.newnotice');
    const html = Views.noticeBar();
    if (cu){ if (html) cu.outerHTML = html; else cu.remove(); return; }
    if (html && ['pos', 'bsched', 'lookup'].includes(this.cur.name)){
      const h = document.querySelector('#view .head');
      if (h) h.insertAdjacentHTML('afterend', html);
    }
  },

  go(tab){ this.stack = [{name: tab}]; window.scrollTo(0, 0); return this.render(); },
  push(screen){ this.stack.push(screen); window.scrollTo(0, 0); return this.render(); },
  back(){
    if (this.stack.length > 1) this.stack.pop();
    return this.render();
  },

  /* Các lượt vẽ nối đuôi nhau: bấm nhanh hai mục mà để chạy song song thì
     lượt nào hỏi máy chủ lâu hơn sẽ đè lên lượt mới hơn. */
  render(){
    this._hang = (this._hang || Promise.resolve()).then(async () => {
      /* Mạng chậm: nửa giây chưa có gì thì hiện vạch chạy ở đầu trang, khỏi
         tưởng bấm hụt rồi bấm thêm lần nữa. */
      const vach = $('#busy'), t = setTimeout(() => { if (vach) vach.hidden = false; }, 400);
      try{ await this._render(); this._veRoi = this.cur; }
      catch(e){ this.veLoi(e); }
      finally{ clearTimeout(t); if (vach) vach.hidden = true; }
    });
    return this._hang;
  },

  /* Không tải được màn vừa mở. Màn đang xem mà chỉ tải lại thì giữ nguyên,
     báo một câu; chuyển sang màn khác thì phải thay nội dung — để màn cũ nằm
     dưới tên màn mới là người xem đọc nhầm số. */
  veLoi(e){
    if (!API.token || this._veRoi === this.cur) return toast(e.message, 'bad');
    $('#view').innerHTML = Views.loi(e.message, this.stack.length > 1);
  },

  async _render(){
    const view = $('#view'), tabs = $('#tabs');
    if (!API.token){
      tabs.hidden = true;
      if (!this.shop) try{ this.shop = (await API.call('shop')).shop; }catch(e){}
      view.innerHTML = Views.login(this.shop);
      return;
    }
    if (!this._coMe || !this.today){
      try{ this.applyMe(await API.call('me')); }catch(e){ if (!API.token) return this._render(); }
      /* Mất mạng ngay lúc mở app: tạm lấy ngày của máy, có mạng máy chủ sửa lại. */
      if (!this.today) this.today = this.iso(new Date());
    }

    tabs.hidden = false;
    this.drawTabs();
    this.badgeRefresh();

    const s = this.cur;
    switch (s.name){
      case 'lookup': {
        view.innerHTML = Views.lookup(this.look);
        const q = $('#q');
        /* Máy ở quầy: mở màn hình là gõ được ngay. Điện thoại thì thôi,
           bàn phím bật lên che nửa màn hình. */
        if (q && window.innerWidth >= 700) q.focus();
        if (this.look.rows && this.look.q) this.search(true);
        break;
      }
      case 'pos': {
        /* Mỗi lần vào lại tải dịch vụ / khuyến mãi — chủ vừa đổi giá ở máy
           khác thì quầy thấy ngay, khỏi lệch tiền lúc thanh toán. */
        try{
          this.posData = await API.call('pos_init');
          try{ localStorage.setItem('memberhub.posinit', JSON.stringify(this.posData)); }catch(e){}
        }catch(err){
          /* Mất mạng: dùng bảng giá lần trước đã lưu trên máy. */
          let cu = null;
          try{ cu = JSON.parse(localStorage.getItem('memberhub.posinit') || 'null'); }catch(e){}
          if (err.code !== 'offline' || !cu) throw err;
          this.posData = cu;
        }
        this.tierDisc = this.posData.tier_disc;
        await this.tixPull();
        if (!this.pos) this.posReset();
        this.drawPos();
        const q = $('#posQ');
        if (q && window.innerWidth >= 700 && !this.pos.cus) q.focus();
        break;
      }
      case 'payroll': {
        this.data.payroll = await API.call('payroll', {month: s.month || (this.today || '').slice(0, 7)});
        view.innerHTML = Views.payroll(this.data.payroll, this.pay);
        break;
      }
      case 'bills': {
        if (!this.barbers) this.barbers = (await API.call('barbers')).rows.filter(b => b.active);
        if (!this.bills.from) this.billsPreset('today');
        this.data.bills = await this.billsFetch();
        view.innerHTML = Views.bills(this.bills, this.data.bills);
        break;
      }
      case 'sched': {
        const ui = this.sched;
        if (!ui.date) ui.date = this.today;
        if (ui.mode === 'week' || ui.mode === 'month'){
          /* Tuần: T2 → CN. Tháng: đủ các tuần chứa tháng đó (6 hàng tối đa). */
          let tu, den;
          if (ui.mode === 'week'){ tu = this.weekStart(ui.date); den = this.addDays(tu, 6); }
          else {
            const dau = ui.date.slice(0, 8) + '01';
            const cuoi = this.iso(new Date(Number(dau.slice(0, 4)), Number(dau.slice(5, 7)), 0));
            tu = this.weekStart(dau); den = this.addDays(this.weekStart(cuoi), 6);
          }
          this.data.schedRange = await API.call('book_range', {from: tu, to: den});
          view.innerHTML = Views.schedRange(this.data.schedRange, ui);
          break;
        }
        this.data.sched = await API.call('book_day', {date: ui.date});
        this.drawSched();
        break;
      }
      case 'bsched':
        view.innerHTML = Views.bookMine(await API.call('book_mine'));
        break;
      case 'bookset':
        view.innerHTML = Views.bookSet((await API.call('book_day', {date: this.today})).cfg);
        break;
      case 'backup':
        view.innerHTML = Views.backup(await API.call('backup_info'));
        break;
      case 'steps':
        if (!s.ed) s.ed = (await API.call('pos_init')).steps;
        view.innerHTML = Views.stepsEdit(s.ed);
        break;
      case 'svcrep': {
        this.svcMonth = this.svcMonth || this.today.slice(0, 7);
        view.innerHTML = Views.svcReport(await API.call('steps_report', {month: this.svcMonth}), this.svcMonth);
        break;
      }
      case 'mine': {
        this.data.mine = await API.call('my_bills', this.mine.month ? {month: this.mine.month} : {});
        this.mine.month = this.data.mine.month;
        view.innerHTML = Views.mine(this.data.mine);
        break;
      }
      case 'promos':
        view.innerHTML = Views.promos(await API.call('promos'));
        break;
      case 'board':
        this.data.board = await API.call('board');
        this.tierDisc = this.data.board.tier_disc;
        this.drawBoard();
        this.badgeRefresh(true);
        break;
      case 'tasks':
        this.data.tasksAll = await API.call('tasks_all');
        this.drawTasks();
        break;
      case 'card': {
        if (!this.barbers) this.barbers = (await API.call('barbers')).rows.filter(b => b.active);
        if (!this.data.card || this.data.card.customer.id !== s.id){
          this.data.card = await API.call('customer_get', {id: s.id});
          this.ui = {justGot: []};
        }
        const tu = this.splitFrom();
        if (tu){
          /* Cột trái vẽ lại từ dữ liệu đang có, không hỏi máy chủ lần nữa. */
          view.innerHTML = `<div class="split"><div class="pane-l">${this.leftHtml(tu)}</div>
            <div class="pane-r" id="cardPane"></div></div>`;
          if (tu === 'lookup' && this.look.rows && this.look.q) this.search(true);
        }
        this.drawCard();
        break;
      }
      case 'newCus':    view.innerHTML = Views.newCus(s.pre || {}); break;
      case 'day':
        /* Danh sách thợ để sửa thợ ngay trên dòng lượt vừa ghi nhầm. */
        if (!this.barbers) this.barbers = (await API.call('barbers')).rows.filter(b => b.active);
        this.data.day = await API.call('day', s.date ? {date: s.date} : {});
        if (!this.shiftUi || this.shiftUi.date !== this.data.day.date) this.shiftUi = {date: this.data.day.date};
        view.innerHTML = Views.day(this.data.day);
        this.shiftLive();
        break;
      case 'ket':
        this.data.ket = await API.call('drawer');
        this.ketNhan = this.data.ket.drawer.received;
        this.ketUi = this.ketUi || {};
        view.innerHTML = Views.ket(this.data.ket, this.ketUi);
        break;
      case 'ketGc':
        if (!this.data.ket || this.gc.fresh){ this.data.ket = await API.call('drawer'); this.gc.fresh = false; this.gcMacDinh(); }
        view.innerHTML = Views.ketGc(this.data.ket, this.gc);
        this.gcLive();
        break;
      case 'ketDone': view.innerHTML = Views.ketDone(this.gcRes); break;
      case 'cc': await this.ccLoad(); break;
      case 'kho':
        await this.khoGoi('stock', {});
        /* Mới vào màn: chưa ô nào mở. Bấm ↻ thì giữ ô đang gõ dở, chỉ xếp lại khung Cần đặt. */
        if (!this.khoUi || this.khoUi.s !== s) this.khoUi = {s, mo: null, ls: null, dong: this.khoDaGap()};
        Object.assign(this.khoUi, {giu: new Set(), neo: 0});
        this.khoVe();
        break;
      case 'ketBb':
        view.innerHTML = Views.ketBb(await API.call('drawer_get', {id: s.id}));
        break;
      case 'more': {
        let ts = null;
        if (!API.isOwner() && !API.isPersonal()) try{ ts = (await API.call('tiers')).rows; }catch(e){}
        view.innerHTML = Views.more(ts);
        break;
      }
      case 'dash':
        view.innerHTML = Views.dash(await API.call('dashboard'));
        break;
      case 'customers': {
        const r = await API.call('customers_all');
        this.data.all = r.rows; this.data.tiers = r.tiers; this.data.barbersAll = r.barbers;
        this.drawCustomers();
        break;
      }
      case 'programs':
        this.data.programs = (await API.call('programs')).rows;
        view.innerHTML = Views.programs(this.data.programs);
        break;
      case 'programEdit': view.innerHTML = Views.programEdit(this.data.prog); break;
      case 'tiers': {
        const [t, all, sv] = await Promise.all([API.call('tiers'), API.call('customers_all'), API.call('services')]);
        this.data.tierEdit = t.rows.map(x => Object.assign({}, x));
        this.data.all = all.rows;
        this.data.round = t.round;
        this.tierDisc = t.tier_disc;
        this.data.svcRef = sv.rows.filter(x => x.active && x.price > 0 && x.discountable);
        this.drawTiers();
        break;
      }
      case 'services': {
        const r = await API.call('services');
        this.data.svcEdit = r.rows.map(x => Object.assign({}, x));
        this.data.svcGroups = r.groups.map(x => Object.assign({}, x));
        this.drawSvc();
        break;
      }
      case 'import':    view.innerHTML = Views.importView(this.data.imp || (this.data.imp = {})); break;
      case 'barbers': {
        this.data.barberEdit = (await API.call('barbers')).rows.map(x => Object.assign({}, x));
        view.innerHTML = Views.barbers(this.data.barberEdit);
        break;
      }
      case 'users': {
        const r = await API.call('users');
        view.innerHTML = Views.users(r.rows, r.barbers);
        break;
      }
      case 'audit':     view.innerHTML = Views.audit((await API.call('audit')).rows); break;
      case 'password':  view.innerHTML = Views.password(); break;
      default:          this.stack = [{name: 'lookup'}]; return this._render();
    }
  },

  drawBoard(){
    const y = window.scrollY;
    $('#view').innerHTML = Views.board(this.data.board, this.boardUi);
    window.scrollTo(0, y);
  },

  drawTasks(){
    const y = window.scrollY;
    $('#view').innerHTML = Views.tasks(this.data.tasksAll, this.taskUi);
    window.scrollTo(0, y);
  },

  /* Ảnh chụp từ điện thoại 3–5MB → JPEG cạnh dài 1280px (~150–250KB). */
  async photoShrink(file){
    const url = URL.createObjectURL(file);
    try{
      const img = await new Promise((ok, no) => {
        const i = new Image();
        i.onload = () => ok(i); i.onerror = () => no(new Error('Không đọc được ảnh này — chụp lại thử.'));
        i.src = url;
      });
      const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.72);
    }finally{ URL.revokeObjectURL(url); }
  },

  async photoView(id){
    const r = await API.call('task_photo', {id});
    const o = document.createElement('div');
    o.className = 'photoview'; o.dataset.act = 'photoClose';
    o.innerHTML = `<img src="${r.data}" alt="ảnh việc đã làm"><span>Bấm để đóng</span>`;
    document.body.appendChild(o);
  },

  drawSvc(){
    const y = window.scrollY;
    $('#view').innerHTML = Views.services(this.data.svcEdit, this.data.svcGroups);
    window.scrollTo(0, y);
  },

  /* ----- chấm công ----- */
  ccUi: {month: '', who: null, edit: null, code: false},

  async ccLoad(){
    const ui = this.ccUi, view = $('#view');
    if (!ui.month) ui.month = (this.today || new Date().toISOString().slice(0, 10)).slice(0, 7);
    if (API.isPersonal()){
      const [st, mine] = await Promise.all([API.call('cc_status'), API.call('cc_mine')]);
      this.data.ccSt = st; this.data.ccMine = mine;
    } else if (API.isOwner()){
      this.data.cc = await API.call('cc_sheet', {month: ui.month});
      if (ui.code) await this.ccMaLay();
    } else await this.ccMaLay();
    this.ccVe();
    this.ccDongHo();
  },

  ccVe(){
    const y = window.scrollY, view = $('#view');
    if (API.isPersonal()) view.innerHTML = Views.ccToi(this.data.ccSt, this.data.ccMine, this.ccUi);
    else if (API.isOwner()) view.innerHTML = Views.ccChu(this.data.cc, this.ccCode, this.ccUi);
    else view.innerHTML = Views.ccQuay(this.ccCode);
    window.scrollTo(0, y);
  },

  async ccMaLay(){
    const r = await API.call('cc_code');
    this.ccCode = {code: r.code, period: r.period, until: Date.now() + r.expires_in * 1000, left: r.expires_in, rows: r.rows};
  },

  /* Mỗi giây: thanh đếm ngược; hết hạn thì lấy mã mới (và danh sách hôm nay). */
  ccDongHo(){
    if (this._ccT) return;
    this._ccT = setInterval(async () => {
      const dangXem = this.cur.name === 'cc' && API.token && !API.isPersonal() && (!API.isOwner() || this.ccUi.code);
      if (!dangXem){ if (this.cur.name !== 'cc'){ clearInterval(this._ccT); this._ccT = null; } return; }
      const c = this.ccCode; if (!c || this._ccBusy || Date.now() < (this._ccCho || 0)) return;
      const left = Math.max(0, Math.round((c.until - Date.now()) / 1000));
      const bar = $('#ccBar'); if (bar) bar.style.width = Math.round(left / c.period * 100) + '%';
      if (left > 0 || document.hidden) return;
      this._ccBusy = true;
      try{
        await this.ccMaLay();
        if (API.isOwner()){ const el = $('#ccCode'); if (el) el.textContent = this.ccCode.code.slice(0, 3) + ' ' + this.ccCode.code.slice(3); }
        else this.ccVe();
      }catch(e){ this._ccCho = Date.now() + 5000; }      // mất mạng: 5 giây thử lại, không hỏi dồn mỗi giây
      finally{ this._ccBusy = false; }
    }, 1000);
  },

  /* Vị trí điện thoại; không cho / không lấy được thì null (không chặn). */
  viTri(ms){
    if (!navigator.geolocation) return Promise.resolve(null);
    return new Promise(ok => {
      const t = setTimeout(() => ok(null), ms + 500);
      navigator.geolocation.getCurrentPosition(p => { clearTimeout(t); ok({lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy}); },
        () => { clearTimeout(t); ok(null); }, {enableHighAccuracy: true, timeout: ms, maximumAge: 30000});
    });
  },

  async ccPunch(code){
    const ma = String(code || '').replace(/\D/g, '');
    if (ma.length !== 6) return toast('Gõ đủ 6 số trên máy quầy', 'bad');
    const st = this.data.ccSt, ra = st && st.in_shift;
    if (st && st.shop_set) toast('Đang lấy vị trí…', '');
    const p = st && st.shop_set ? await this.viTri(6000) : null;
    const r = await API.call(ra ? 'clock_out' : 'clock_in', {code: ma, ...(p ? {lat: p.lat, lng: p.lng} : {})});
    toast((ra ? 'Đã ra ca lúc ' + r.time + ' · ' + Views.ccGio(r.hours) : 'Đã vào ca lúc ' + r.time) + (r.far ? ' — bạn đang cách tiệm ' + r.dist + 'm, chủ sẽ thấy' : ''), r.far ? 'bad' : 'ok');
    return this.render();
  },

  /* ----- két & giao ca ----- */
  gcMacDinh(){
    const d = this.data.ket, k = d.drawer, gc = this.gc;
    const coTen = n => d.people.some(p => p.name === n);
    if (gc.mode === 'close' && k.received){ gc.ca = k.received.shift_name; if (!gc.who && coTen(k.received.who)) gc.who = k.received.who; }
    if (!gc.ca) gc.ca = d.shift_now;
    /* Đúng một người đang chấm công trong ca → chọn sẵn người đó. */
    const dangLam = d.people.filter(p => p.in_shift && p.ghi !== 'chủ');
    if (!gc.who && gc.mode === 'open' && dangLam.length === 1) gc.who = dangLam[0].name;
    if (!gc.who && coTen(d.me) && API.isOwner()) gc.who = d.me;
  },

  ketVe(){ const y = window.scrollY; $('#view').innerHTML = Views.ket(this.data.ket, this.ketUi); window.scrollTo(0, y); },
  gcVe(){ const y = window.scrollY; $('#view').innerHTML = Views.ketGc(this.data.ket, this.gc); window.scrollTo(0, y); this.gcLive(); },

  /* Gõ số đếm → cập nhật lệch / rút mang về ngay, không vẽ lại cả màn. */
  gcLive(){
    const d = this.data.ket, gc = this.gc;
    if (!d || !$('#gcDem')) return;
    const n = v => Number(String(v == null ? '' : v).replace(/\D/g, '')) || 0;
    const exp = d.drawer.expected_cash, box = $('#gcLech');
    const coSo = gc.dem != null && gc.dem !== '';
    const lech = n(gc.dem) - exp;
    if (!coSo){ box.className = 'diffbox'; box.textContent = 'Đếm két rồi nhập số vào ô trên.'; }
    else {
      box.className = 'diffbox ' + (lech === 0 ? 'ok' : 'bad');
      box.textContent = lech === 0 ? 'Khớp từng đồng ✓' : (lech > 0 ? 'Dư ' : 'Thiếu ') + tien(Math.abs(lech)) + ' — đếm lại, hoặc ghi lý do bên dưới';
    }
    const h = $('#gcNoteHint');
    if (h){ h.textContent = coSo && lech ? '— có lệch, bắt buộc ghi lý do' : '(không bắt buộc)'; h.style.color = coSo && lech ? 'var(--warn)' : ''; }
    if ($('#gcDeLai')) $('#gcDeLai').textContent = coSo ? tien(n(gc.dem)) : '—';
    if ($('#gcRa')) $('#gcRa').textContent = coSo ? tien(n(gc.dem) - n(gc.de)) : '—';
  },

  async gcLuu(el){
    const gc = this.gc, d = this.data.ket, k = d.drawer;
    const n = v => Number(String(v == null ? '' : v).replace(/\D/g, '')) || 0;
    if (gc.mode !== 'rut' && !gc.who) return toast(gc.mode === 'open' ? 'Chọn người nhận ca.' : 'Chọn người chốt ca.', 'bad');
    if (gc.dem == null || gc.dem === '') return toast('Đếm két rồi nhập số tiền đếm được.', 'bad');
    const lech = n(gc.dem) - k.expected_cash;
    if (lech && (gc.note || '').trim().length < 3) { $('#gcNote') && $('#gcNote').focus(); return toast('Két ' + (lech > 0 ? 'dư ' : 'thiếu ') + tien(Math.abs(lech)) + ' — ghi lý do vào ô ghi chú.', 'bad'); }
    if (gc.mode === 'rut' && (gc.de == null || gc.de === '')) return toast('Nhập số tiền để lại (0 nếu rút hết).', 'bad');
    if (gc.mode === 'rut' && n(gc.de) > n(gc.dem)) return toast('Để lại không thể nhiều hơn số đếm được.', 'bad');
    const nut = {open: 'Xác nhận nhận ca', close: 'Chốt ca', rut: 'Rút két'}[gc.mode];
    if (!this.hoiLai(el, 'Chắc chắn? Bấm lần nữa')) return;
    el.disabled = true;
    try{
      const r = await API.call({open: 'drawer_open', close: 'drawer_close', rut: 'drawer_rut'}[gc.mode],
        {who: gc.who, shift_name: gc.ca, counted_cash: n(gc.dem), keep_cash: n(gc.de), expected_cash: k.expected_cash, note: gc.note || ''});
      this.gcRes = r;
      this.ketNhan = gc.mode === 'open' ? {shift_name: r.shift_name, who: r.who} : null;
      this.data.ket = null;
      toast(r.diff ? 'Đã lưu — két ' + (r.diff > 0 ? 'dư ' : 'thiếu ') + tien(Math.abs(r.diff)) : 'Đã lưu ✓', r.diff ? '' : 'ok');
      this.stack = [{name: 'ket'}, {name: 'ketDone'}];
      window.scrollTo(0, 0);
      return this.render();
    }catch(e){
      if (e.code === 'changed' && e.data && e.data.drawer){
        d.drawer = e.data.drawer;
        $('#view').innerHTML = Views.ketGc(d, gc);
        this.gcLive();
      } else if (el.isConnected){ el.disabled = false; el.textContent = nut; el.dataset.sure = ''; el.classList.remove('hoi'); }
      throw e;
    }
  },

  /* Chốt ca: gõ tiền đầu ca / tiền đếm được → cập nhật "phải có" và
     chênh lệch ngay, không vẽ lại (bàn phím điện thoại khỏi sập). */
  shiftLive(){
    const d = this.data.day, ui = this.shiftUi;
    if (!d || !$('#shCount')) return;          // đã chốt: chỉ xem, không tính lại
    const n = v => Number(String(v == null ? '' : v).replace(/\D/g, '')) || 0;
    const mo = ui.opening != null ? n(ui.opening) : d.shift.opening;
    const exp = mo + d.shift.cash_sales + d.shift.moves - d.shift.tips_out;
    $('#shExp').innerHTML = tien(exp) + '<small>phải có trong tủ</small>';
    $('#shOpenF').innerHTML = tien(mo) + '<small>đầu ca</small>';
    $('#shOut').textContent = ui.counted ? tien(n(ui.counted) - n(ui.keep)) : '—';
    const box = $('#shDiff');
    if (ui.counted == null || ui.counted === ''){ box.className = 'diffbox'; box.textContent = 'Đếm tiền trong tủ rồi nhập vào ô trên.'; return; }
    const lech = n(ui.counted) - exp;
    box.className = 'diffbox ' + (lech === 0 ? 'ok' : 'bad');
    box.textContent = lech === 0 ? 'Chuẩn ✓ — khớp từng đồng' : (lech > 0 ? 'Dư ' : 'Thiếu ') + tien(Math.abs(lech)) + ' — kiểm lại, hoặc ghi lý do';
  },

  /* Vẽ lại thẻ khách tại chỗ mà không nhảy trang. */
  drawCard(){
    const y = window.scrollY;
    ($('#cardPane') || $('#view')).innerHTML = Views.card(this.data.card, this.ui);
    window.scrollTo(0, y);
  },

  /* ---------------- bán hàng ---------------- */

  posBlank(){
    return {cus: null, q: '', rows: null, err: '', newCus: false, newPhone: '',
            barber: null, lines: [], promo: 0, tip: '', mdReason: '', pay: '', given: '', cashPart: '',
            guests: 0, target: 0, gBarber: {},
            note: '', ngayBu: '', done: null,      /* ngayBu: chỉ có khi chủ chọn ghi bù ngày cũ */
            /* Quy trình phục vụ: {id bước: {st: 'done'|'skip', opt, reason}}, điểm khách chấm, góp ý. */
            steps: {}, rating: 0, fb: '',
            opened_at: Math.floor(Date.now() / 1000), rev: 0, sig: '',
            /* Mã riêng của phiếu = mã hoá đơn khi thanh toán — mất mạng giữa
               chừng bấm lại thì máy chủ trả hoá đơn cũ, không tạo hai lần. */
            ref: Date.now().toString(36) + Math.random().toString(36).slice(2, 10)};
  },

  /* Phiếu mới cho khách vừa vào — phiếu đang làm dở vẫn nằm trên thanh
     phiếu, bấm vào là quay lại. Có sẵn một phiếu trống thì dùng luôn. */
  posReset(){
    this.tixPrune(null);
    let t = this.tix.find(x => !this.tixHas(x));
    if (!t){ t = this.posBlank(); this.tix.push(t); }
    this.pos = t;
    this.tixStore();
    return t;
  },

  posSwitch(ref){
    const t = this.tix.find(x => x.ref === ref);
    if (!t) return;
    this.tixPrune(t);
    this.pos = t;
    this.tixStore();
    window.scrollTo(0, 0);
    this.drawPos();
  },

  /* ---------------- phiếu khách trong tiệm ----------------

     Mỗi phiếu = một hoá đơn đang lập. Lưu ở máy (localStorage, mất mạng
     vẫn còn) và đẩy lên máy chủ sau mỗi thay đổi (chờ 1 giây cho gom) —
     máy khác cùng thấy, tải lại trang không mất. Hai máy sửa cùng một
     phiếu thì máy lưu sau thắng (hiếm: mỗi phiếu thường chỉ một người làm). */

  tixHas(t){ return !!(t.cus || t.lines.length || t.booking || Object.keys(t.steps || {}).length); },

  tixPick(t){
    const o = {};
    ['cus', 'barber', 'lines', 'promo', 'tip', 'mdReason', 'pay', 'given', 'cashPart', 'guests', 'target', 'gBarber',
     'note', 'ngayBu', 'booking', 'bookingLabel', 'steps', 'rating', 'fb', 'opened_at'].forEach(k => { if (t[k] !== undefined) o[k] = t[k]; });
    return o;
  },
  tixSig(t){ return JSON.stringify(this.tixPick(t)); },
  /* steps / gBarber phải là {}: bản cũ trả {} rỗng thành [], tick vào [] thì
     JSON.stringify bỏ sạch — phiếu làm đủ mà lúc tính tiền báo "chưa đánh
     dấu". */
  tixNorm(t){
    ['steps', 'gBarber'].forEach(k => { if (!t[k] || Array.isArray(t[k])) t[k] = Object.assign({}, t[k]); });
    return t;
  },

  tixLabel(t){
    return t.cus ? (t.cus.walkin ? 'Khách lẻ' : t.cus.name || t.cus.phone || 'Khách')
      : t.bookingLabel ? t.bookingLabel.replace(/^\S+ · /, '') || 'Khách hẹn' : 'Phiếu mới';
  },

  /* Bỏ các phiếu trống (trừ phiếu keep). Phiếu trống đã lên máy chủ thì
     huỷ luôn ở máy chủ, không thì lần tải sau nó lại hiện. */
  tixPrune(keep){
    this.tix = this.tix.filter(t => {
      if (t === keep || this.tixHas(t)) return true;
      if (t.rev > 0) API.call('ticket_cancel', {ref: t.ref, reason: ''}).catch(() => {});
      return false;
    });
  },

  tixStore(){
    try{
      localStorage.setItem('memberhub.tix', JSON.stringify(this.tix.filter(t => this.tixHas(t))
        .map(t => Object.assign(this.tixPick(t), {ref: t.ref, rev: t.rev, sig: t.sig}))));
      localStorage.setItem('memberhub.tixcur', this.pos && !this.pos.done ? this.pos.ref : '');
    }catch(e){}
  },
  tixLoad(){
    let ds = [];
    try{ ds = JSON.parse(localStorage.getItem('memberhub.tix') || '[]'); }catch(e){}
    this.tix = ds.map(x => this.tixNorm(Object.assign(this.posBlank(), x)));
    let cur = '';
    try{ cur = localStorage.getItem('memberhub.tixcur') || ''; }catch(e){}
    this.pos = this.tix.find(t => t.ref === cur) || null;
  },

  /* Có thay đổi: lưu máy ngay, máy chủ thì gom 1 giây. */
  tixTouch(){
    if (!this.pos || this.pos.done) return;
    if (!this.tix.includes(this.pos)) return;
    this.tixStore();
    clearTimeout(this._tixT);
    this._tixT = setTimeout(() => this.tixSync(), 1000);
  },

  async tixSync(){
    if (this._tixBusy){ this._tixAgain = true; return; }
    if (!API.token || API.isPersonal()) return;
    this._tixBusy = true;
    try{
      for (const t of this.tix.slice()){
        if (!this.tixHas(t) && !t.rev) continue;
        const sig = this.tixSig(t);
        if (sig === t.sig) continue;
        const sv = this.posData.services || [];
        try{
          const r = await API.call('ticket_save', {ref: t.ref, rev: t.rev, opened_at: t.opened_at, state: this.tixPick(t),
            meta: {customer_id: t.cus && !t.cus.walkin && !t.cus.offline ? t.cus.id : 0, barber_id: t.barber || 0,
                   label: this.tixLabel(t), total: t.total || 0,
                   summary: t.lines.map(l => ((sv.find(x => x.id === l.sid) || {}).name || '') + (l.qty > 1 ? ' ×' + l.qty : '')).join(', ')}});
          t.rev = r.rev; t.sig = sig; t.opened_at = r.opened_at;
        }catch(e){
          if (e.code === 'offline') break;
          if (e.code === 'closed') this.tixGone(t, e.message);
        }
      }
      this.tixStore();
    }finally{
      this._tixBusy = false;
      if (this._tixAgain){ this._tixAgain = false; setTimeout(() => this.tixSync(), 300); }
    }
  },

  /* Phiếu đã được tính tiền / huỷ ở máy khác. */
  tixGone(t, msg){
    this.tix = this.tix.filter(x => x !== t);
    if (this.pos === t){
      this.pos = null;
      toast((this.tixLabel(t) + ': ' + (msg || 'phiếu đã đóng ở máy khác')), 'bad');
      if (this.cur.name === 'pos'){ this.posReset(); this.drawPos(); }
    }
    this.tixStore();
  },

  /* Lấy phiếu đang mở trên máy chủ, ghép với phiếu trên máy này. */
  async tixPull(quiet){
    if (!API.token || API.isPersonal()) return;
    let r;
    /* Lỗi thì thôi — bán hàng vẫn chạy với phiếu đang có trên máy. */
    try{ r = await API.call('tickets'); }catch(e){ return; }
    this.setToday(r.today);
    this.ketNhan = r.ket || null;
    const kb = $('#ketbar'); if (kb) kb.innerHTML = Views.ketBanner();
    const thay = this.tixMerge(r.rows);
    if (quiet && this.cur.name === 'pos'){
      this.drawTixBar();
      const dangGo = document.activeElement && document.activeElement.closest && document.activeElement.closest('.poswrap');
      if (thay && !dangGo) this.drawPos();
    }
    this.tixSync();
  },

  /* Trả true nếu phiếu đang mở trên màn bị thay bằng bản mới từ máy khác. */
  tixMerge(rows){
    const thayCur = {v: false};
    const daTra = new Set(this._paid.concat(this.queue.map(x => x.ref)));
    const co = new Set();
    rows.forEach(r => {
      co.add(r.ref);
      if (daTra.has(r.ref)) return;
      let t = this.tix.find(x => x.ref === r.ref);
      if (!t){
        t = this.tixNorm(Object.assign(this.posBlank(), r.state, {ref: r.ref, rev: r.rev, opened_at: r.opened_at, total: r.total}));
        t.sig = this.tixSig(t);
        this.tix.push(t);
        return;
      }
      /* Bản máy chủ mới hơn và máy này không sửa gì dở → lấy bản máy chủ. */
      if (r.rev > t.rev && this.tixSig(t) === t.sig){
        this.tixNorm(Object.assign(t, r.state, {rev: r.rev, total: r.total}));
        t.sig = this.tixSig(t);
        if (t === this.pos) thayCur.v = true;
      }
    });
    /* Phiếu đã lên máy chủ mà giờ không còn mở → đã tính tiền / huỷ ở máy khác. */
    this.tix.filter(t => t.rev > 0 && !co.has(t.ref)).forEach(t => this.tixGone(t, 'phiếu đã tính tiền hoặc bị huỷ ở máy khác'));
    this.tix.sort((a, b) => a.opened_at - b.opened_at);
    this.tixStore();
    return thayCur.v;
  },

  drawTixBar(){ const b = $('#tixbar'); if (b) b.innerHTML = Views.posTix(this.tix, this.pos); },

  /* Ô "Giảm thêm" của một dòng. Gõ đúng số 0 nghĩa là món này KHÔNG giảm gì
     hết, kể cả theo hạng (mdKhong) — trước đây quầy phải gõ 1đ để né. */
  mdSo(l){ return l.mdOpen ? Number(String(l.mdisc || '').replace(/\D/g, '')) || 0 : 0; },
  mdKhong(l){ return !!l.mdOpen && /^0+$/.test(String(l.mdisc == null ? '' : l.mdisc).trim()); },

  /* Cùng công thức với mhQuote (api/lib.php) — đây chỉ để hiện trước;
     máy chủ tính lại và từ chối nếu lệch. */
  quote(){
    const st = this.pos, sv = this.posData.services || [];
    const lines = st.lines.map(l => {
      const s = sv.find(x => x.id === l.sid) || {price: 0, discountable: 0};
      return {svc: s, qty: l.qty, unit: s.price || Number(l.price) || 0, guest: l.guest || 0,
              mdisc: this.mdSo(l), nodisc: this.mdKhong(l)};
    });
    const gross = lines.map(l => l.unit * l.qty);
    /* Món giảm thêm tay, hay quầy bấm "Không giảm", thì bỏ qua hạng / khuyến mãi. */
    const elig = lines.map((l, i) => l.svc.discountable && !l.mdisc && !l.nodisc ? i : -1).filter(i => i >= 0);
    /* Giảm theo hạng chỉ cho khách chính, không cho bạn đi cùng. */
    const hangIdx = elig.filter(i => !lines[i].guest);
    const chia = (tong, chon) => {
      const ra = {};
      const sum = chon.reduce((a, i) => a + gross[i], 0);
      if (sum <= 0 || tong <= 0) return ra;
      tong = Math.min(tong, sum);
      let co = 0;
      chon.forEach((i, k) => { const d = k === chon.length - 1 ? tong - co : Math.floor(tong * gross[i] / sum); ra[i] = d; co += d; });
      return ra;
    };
    /* Giảm % → làm tròn giá sau giảm của từng món (xuống 5k / 10k…). */
    const [buoc, kieu] = this.posData.round || [1000, 'down'];
    const pct = (p, chon) => {
      const ra = {};
      chon.forEach(i => {
        const u = lines[i].unit;
        let con = u - Math.round(u * p / 100000) * 1000;
        con = kieu === 'near' ? Math.round(con / buoc) * buoc : Math.floor(con / buoc) * buoc;
        ra[i] = (u - Math.max(0, Math.min(u, con))) * lines[i].qty;
      });
      return ra;
    };
    const tong = o => Object.values(o).reduce((a, b) => a + b, 0);
    const t = st.cus && !st.cus.walkin && st.cus.tier ? st.cus.tier : null;
    const tierPct = t && this.posData.tier_disc !== false ? t.disc_pct || 0 : 0;
    const tier = tierPct > 0 ? pct(tierPct, hangIdx) : {};
    let promo = (this.posData.promos || []).find(p => p.id === st.promo) || null;
    if (promo && this.promoBlock(promo)) promo = null;
    /* Khuyến mãi chỉ cho vài dịch vụ thì chỉ giảm các dòng đó. */
    const kmIdx = promo && promo.svc.length ? elig.filter(i => promo.svc.includes(lines[i].svc.id)) : elig;
    const pro = promo ? (promo.kind === 'pct' ? pct(promo.value, kmIdx) : chia(promo.value, kmIdx)) : {};
    const laKm = tong(pro) > tong(tier);
    const dung = laKm ? pro : tier;
    let note = tong(dung) > 0 ? (laKm ? 'KM: ' + promo.name : 'Hạng ' + t.name + ' −' + tierPct + '%') : '';
    const disc = lines.map((l, i) => Math.min(gross[i], dung[i] || 0));
    const tay = lines.map((l, i) => Math.min(gross[i], l.mdisc));
    tay.forEach((d, i) => { if (d > 0) disc[i] = d; });
    const ra = {lines: lines.map((l, i) => ({net: gross[i] - disc[i], disc: disc[i], mdisc: tay[i]})), note,
                mdisc: tay.reduce((a, b) => a + b, 0),
                subtotal: gross.reduce((a, b) => a + b, 0), discount: disc.reduce((a, b) => a + b, 0)};
    ra.total = ra.subtotal - ra.discount;
    return ra;
  },

  /* Cùng điều kiện với mhPromoBlock (api/lib.php): '' = áp được, còn lại là
     lý do cho quầy đọc. Máy chủ kiểm lại lúc thanh toán. */
  promoBlock(p){
    const st = this.pos, sv = this.posData.services || [];
    const date = st.ngayBu || this.today;
    if (p.wd.length && !p.wd.includes(new Date(date + 'T00:00:00').getDay()))
      return 'Chỉ áp dụng ' + p.wd.map(i => THU[i]).join(', ');
    if (date === this.today && (p.time_from || p.time_to)){
      const d = new Date(), m = d.getHours() * 60 + d.getMinutes();
      const ph = (t, mac) => t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : mac;
      if (m < ph(p.time_from, 0) || m >= ph(p.time_to, 1440)) return 'Chỉ áp dụng ' + (p.time_from || '00:00') + '–' + (p.time_to || '24:00');
    }
    const gia = l => (sv.find(x => x.id === l.sid) || {}).price || Number(l.price) || 0;
    const sub = st.lines.reduce((a, l) => a + gia(l) * l.qty, 0);
    if (p.min_total > 0 && sub < p.min_total) return 'Hoá đơn từ ' + tien(p.min_total);
    const cus = st.cus && !st.cus.walkin ? st.cus : null;
    if ((p.new_only || p.once_per) && !cus) return 'Nhập SĐT khách để kiểm tra';
    if ((p.new_only || p.once_per) && cus.offline) return 'Mất mạng — không kiểm tra được khách';
    if (p.new_only && cus.visits > 0) return 'Chỉ cho khách lần đầu đến';
    if (p.once_per && (cus.promo_used || []).includes(p.id)) return 'Khách đã dùng khuyến mãi này rồi';
    if (p.svc.length && !st.lines.some(l => !this.mdSo(l) && !this.mdKhong(l) && p.svc.includes(l.sid))) return 'Hoá đơn chưa có dịch vụ được giảm';
    return '';
  },

  /* Số đã gõ trong các ô tiền (có dấu chấm) → số nguyên. */
  posNums(){
    const n = v => Number(String(v || '').replace(/\D/g, '')) || 0;
    const st = this.pos;
    st.tipN = n(st.tip); st.givenN = n(st.given); st.cashPartN = n(st.cashPart);
  },

  drawPos(){
    this.posNums();
    const y = window.scrollY;
    const f = document.activeElement && document.activeElement.id;
    const q = this.quote();
    if (!this.pos.done) this.pos.total = q.total + this.pos.tipN;
    $('#view').innerHTML = Views.pos(this.pos, this.posData, q);
    window.scrollTo(0, y);
    this.tixTouch();
    if (f && /^pos/.test(f)){ const i = document.getElementById(f); if (i){ i.focus(); try{ i.setSelectionRange(i.value.length, i.value.length); }catch(e){} } }
  },

  /* Gõ tip / tiền khách đưa: chỉ cập nhật mấy con số, không vẽ lại cả
     màn — vẽ lại là bàn phím điện thoại sập xuống sau mỗi chữ số. */
  posLive(){
    this.posNums();
    const st = this.pos, q = this.quote(), tong = q.total + st.tipN;
    st.total = tong;
    this.tixTouch();
    const set = (sel, html) => { const e = $(sel); if (e) e.innerHTML = html; };
    set('#posTotal', tien(tong));
    set('#posSub', tien(q.subtotal));
    q.lines.forEach((l, i) => { set('#pnet' + i, tien(l.net)); set('#pdisc' + i, l.disc ? ' · −' + tienGon(l.disc) : '');
                                set('#pmdh' + i, Views.mdHint(st.lines[i])); });
    const dr = $('#posDiscRow');
    if (dr) dr.style.display = q.discount - q.mdisc ? '' : 'none';
    set('#posDiscNote', 'Giảm · ' + esc(q.note));
    set('#posDiscAmt', '−' + tien(q.discount - q.mdisc));
    set('#posMdAmt', '−' + tien(q.mdisc));
    set('#posChange', Views.posChange(st, tong));
    set('#posCkPart', tien(Math.max(0, tong - st.cashPartN)));
    const nut = document.querySelector('[data-act="posCheckout"]');
    const thieu = Views.posMissing(st, this.posData, q);
    if (nut){ nut.disabled = !!thieu; nut.textContent = 'Thanh toán ' + tien(tong); }
    const w = $('#posWarn');
    if (w){ w.textContent = thieu; w.style.display = thieu ? '' : 'none'; }
  },

  /* Thẻ khách từ máy chủ → phần khách trên phiếu. Đủ cả số hoá đơn cũ và
     khuyến mãi đã dùng, thiếu là khách quen được "khuyến mãi lần đầu". */
  cusOf(c){
    const gifts = [];
    c.rewards.forEach(p => p.pending.forEach(e => gifts.push(e.gift)));
    if (c.bday && c.bday.pending) gifts.push('🎂 ' + c.bday.gift);
    return {id: c.customer.id, name: c.customer.name, phone: c.customer.phone, tier: c.tier.tier, cuts: c.stats.cuts,
            visits: c.stats.visits, promo_used: c.promo_used || [], last_barber_id: c.last_barber_id, gifts};
  },

  async posPick(id){
    /* Khách này đã có phiếu đang mở (vd. ngồi chờ từ nãy) → mở phiếu đó,
       không tạo phiếu thứ hai. */
    const co = this.tix.find(t => t !== this.pos && t.cus && t.cus.id === id && !t.cus.walkin);
    if (co){
      toast('Khách này đang có phiếu — đã mở phiếu đó', 'ok');
      return this.posSwitch(co.ref);
    }
    const c = await API.call('customer_get', {id});
    this.pos.cus = this.cusOf(c);
    /* Chọn sẵn thợ lượt trước — khách quen phần lớn ngồi lại ghế cũ. */
    if (!this.pos.barber && (this.posData.barbers || []).some(b => b.id === c.last_barber_id)) this.pos.barber = c.last_barber_id;
    this.drawPos();
  },

  async posSearch(){
    const st = this.pos, q = st.q.trim(), so = q.replace(/\D/g, '');
    if (!q){ st.rows = null; st.err = ''; return this.drawPosRes(); }
    const chu = /[^\d\s.\-]/.test(q);
    if (!chu && so.length < 4) return;
    if (!chu && so.length > 4 && so.length < 10) return;
    const luot = this._lp = (this._lp || 0) + 1;
    try{
      const r = await API.call('search', {q});
      if (luot !== this._lp) return;
      st.rows = r.rows; st.err = '';
    }catch(e){ if (luot !== this._lp) return; st.rows = null; st.err = e.message; }
    this.drawPosRes();
  },

  drawPosRes(){ const b = $('#posRes'); if (b) b.innerHTML = Views.posResults(this.pos); },

  async posCheckout(el){
    const st = this.pos;
    this.posNums();
    const q = this.quote();
    const tong = q.total + st.tipN;
    const cash = st.pay === 'cash' ? tong : st.pay === 'mix' ? st.cashPartN : 0;
    el.disabled = true;
    let r;
    const off = st.cus && st.cus.offline;
    const payload = {
      customer_id: st.cus && !st.cus.walkin && !off ? st.cus.id : 0,
      customer_phone: off ? st.cus.phone : undefined, customer_name: off ? st.cus.name : undefined,
      offline_at: off ? Math.floor(Date.now() / 1000) : undefined,
      barber_id: st.barber || 0,
      items: st.lines.map((l, i) => ({service_id: l.sid, qty: l.qty, price: Number(l.price) || undefined, mdisc: q.lines[i].mdisc, nodisc: this.mdKhong(l) ? 1 : undefined,
                                      detail: (l.detail || '').trim(), guest: l.guest || 0,
                                      barber_id: l.guest ? (st.gBarber || {})[l.guest] || 0 : 0})),
      promo_id: st.promo && !this.promoBlock((this.posData.promos || []).find(p => p.id === st.promo) || {wd: [], svc: []}) ? st.promo : 0,
      mdisc_reason: st.mdReason,
      tip: st.tipN, pay_cash: cash, pay_transfer: tong - cash, note: st.note,
      expect_total: q.total, date: API.isOwner() && st.ngayBu ? st.ngayBu : undefined, client_ref: st.ref, booking_id: st.booking || 0,
      steps: st.steps || {}, rating: st.rating || 0, feedback: st.fb || ''};
    try{ r = await API.call('bill_create', payload); }
    catch(err){
      /* Mất mạng: lưu hoá đơn trên máy, có mạng tự gửi. Khách đã trả tiền
         rồi — không bắt khách đứng chờ wifi. */
      if (err.code === 'offline') return this.posOffline(payload, tong, cash);
      /* Giá / hạng / khuyến mãi vừa đổi ở máy khác: tải lại rồi vẽ lại để
         quầy thấy số mới, bấm thanh toán lần nữa. */
      if (err.code === 'price_changed'){
        this.posData = await API.call('pos_init');
        if (this.posData.tier_disc !== undefined) this.tierDisc = this.posData.tier_disc;
        if (st.cus && st.cus.id) st.cus = this.cusOf(await API.call('customer_get', {id: st.cus.id}));
        this.drawPos();
      }
      throw err;
    }
    st.done = r;
    this.tixClosed(st);
    st.change = st.pay === 'cash' && st.givenN > tong ? st.givenN - tong : 0;
    if (r.new_rewards && r.new_rewards.length) toast('🎁 Khách vừa đạt quà: ' + r.new_rewards.map(x => x.gift).join(', '), 'ok');
    else toast('Đã thanh toán', 'ok');
    this.data.card = null;
    window.scrollTo(0, 0);
    this.drawPos();
  },

  stepsRead(){
    const f = $('#stepsForm');
    const dong = v => String(v || '').split('\n').map(x => x.trim()).filter(Boolean);
    return {on: f.on.checked ? 1 : 0, steps: [...f.querySelectorAll('.stedit')].map(b => ({
      id: b.querySelector('[name=sid]').value, name: b.querySelector('[name=name]').value, kind: b.querySelector('[name=kind]').value,
      hint: b.querySelector('[name=hint]').value, opts: dong(b.querySelector('[name=opts]').value), reasons: dong(b.querySelector('[name=reasons]').value)}))};
  },

  async posCancel(st, ly){
    if (st.rev > 0 || st.lines.length){
      try{ await API.call('ticket_cancel', {ref: st.ref, reason: ly}); }
      catch(e){
        if (e.code === 'offline' && !st.rev){ /* chưa từng lên máy chủ — bỏ ở máy là đủ */ }
        else throw e.code === 'offline' ? new Error('Mất mạng — có mạng lại rồi huỷ phiếu.') : e;
      }
    }
    this.tix = this.tix.filter(t => t !== st);
    this._paid.push(st.ref);
    const con = this.tix.filter(t => this.tixHas(t));
    if (con.length) this.pos = con[con.length - 1]; else this.posReset();
    this.tixStore();
    toast('Đã huỷ phiếu', 'ok');
    return this.drawPos();
  },

  /* Phiếu vừa thanh toán: bỏ khỏi thanh phiếu (màn "Đã thanh toán" vẫn hiện). */
  tixClosed(st){
    this._paid.push(st.ref);
    this.tix = this.tix.filter(t => t !== st);
    this.tixStore();
  },

  posOffline(payload, tong, cash){
    const st = this.pos;
    payload.offline_at = payload.offline_at || Math.floor(Date.now() / 1000);
    const tho = (this.posData.barbers || []).find(b => b.id === payload.barber_id);
    this.queue.push({ref: payload.client_ref, payload, at: Date.now(), status: 'wait', err: '', total: tong,
                     label: st.cus && !st.cus.walkin ? (st.cus.name || st.cus.phone) : 'Khách lẻ'});
    this.queueSave();
    this.tixClosed(st);
    st.done = {offline: true, total: tong, tip: st.tipN, cash, transfer: tong - cash, label: this.queue[this.queue.length - 1].label,
               barber_name: tho ? tho.name : ''};
    st.change = st.pay === 'cash' && st.givenN > tong ? st.givenN - tong : 0;
    toast('Mất mạng — đã lưu hoá đơn trên máy, có mạng sẽ tự gửi', 'ok');
    window.scrollTo(0, 0);
    this.drawPos();
  },

  /* ---------------- hàng chờ gửi (mất mạng) ---------------- */

  queueLoad(){
    try{ this.queue = JSON.parse(localStorage.getItem('memberhub.queue') || '[]'); }catch(e){ this.queue = []; }
  },
  queueSave(){
    try{ localStorage.setItem('memberhub.queue', JSON.stringify(this.queue)); }catch(e){}
    this.drawQbar();
  },

  /* Gửi lần lượt. Máy chủ nhận ra hoá đơn đã gửi rồi nhờ client_ref, nên
     gửi lặp không sinh hoá đơn đôi. Lỗi mạng thì dừng chờ lượt sau; lỗi
     khác (vd. khách đã có hoá đơn cắt hôm nay) thì để lại cho quầy xem. */
  async queueFlush(all){
    if (this._qBusy || !API.token) return;
    const ds = this.queue.filter(x => x.status === 'wait' || (all && x.status === 'err'));
    if (!ds.length) return;
    this._qBusy = true;
    let xong = 0;
    try{
      for (const x of ds){
        try{
          await API.call('bill_create', x.payload);
          this.queue = this.queue.filter(y => y.ref !== x.ref);
          xong++;
        }catch(err){
          if (err.code === 'offline' || err.code === 'session_expired') break;
          x.status = 'err'; x.err = err.message;
        }
        this.queueSave();
      }
    }finally{ this._qBusy = false; }
    if (xong) toast(`Đã gửi ${xong} hoá đơn lưu lúc mất mạng ✓`, 'ok');
    if (this.queue.some(x => x.status === 'err')) this.qOpen = true;
    this.drawQbar();
  },

  drawQbar(){
    const b = $('#qbar');
    if (b) b.innerHTML = Views.queueBar(this.queue, this.qOpen);
  },

  /* In qua khung ẩn — app thêm ra màn hình chính thì cửa sổ bật lên bị chặn. */
  printHtml(html){
    let f = $('#printFrame');
    if (f) f.remove();
    f = document.createElement('iframe');
    f.id = 'printFrame';
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(f);
    f.contentDocument.open(); f.contentDocument.write(html); f.contentDocument.close();
    setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); }, 250);
  },

  /* ---------------- lịch hẹn ---------------- */

  drawSched(){
    const y = window.scrollY;
    $('#view').innerHTML = Views.sched(this.data.sched, this.sched);
    window.scrollTo(0, y);
  },

  /* Chỉ vẽ lại khung form / chi tiết phía trên lưới — ô đang gõ giữ nguyên. */
  drawSchedPanel(){
    const p = $('#schedPanel'), d = this.data.sched, ui = this.sched;
    if (!p) return;
    const sel = d.rows.find(x => x.id === ui.sel);
    p.innerHTML = ui.form ? Views.bookForm(ui.form, d) : ui.off ? Views.offForm(ui.off, d) : sel ? Views.bookDetail(sel, d) : '';
  },

  bookOpen(f){
    this.sched.form = Object.assign({id: 0, date: this.sched.date || this.today, start: null, dur: 45, barber_id: 0,
                                     customer: null, name: '', phone: '', services: [], note: '', q: '', rows: null, slots: null, busy: ''}, f);
    this.sched.off = null;
    this.drawSchedPanel();
    const p = $('#schedPanel'); if (p) p.scrollIntoView({block: 'start', behavior: 'smooth'});
    this.bookSlots();
  },

  /* Giờ trống theo ngày / thợ / thời gian đang chọn. */
  async bookSlots(){
    const f = this.sched.form;
    if (!f) return;
    const luot = this._bs = (this._bs || 0) + 1;
    try{
      const r = await API.call('book_slots', {date: f.date, dur: f.dur, barber_id: f.barber_id, id: f.id});
      if (luot !== this._bs || this.sched.form !== f) return;
      f.slots = r.slots;
    }catch(e){ f.slots = []; }
    const b = $('#bkSlots'); if (b) b.innerHTML = Views.bkSlots(f);
  },

  bookDurAuto(){
    const f = this.sched.form, sv = this.data.sched.services;
    const tong = f.services.reduce((a, id) => a + ((sv.find(x => x.id === id) || {}).duration || 30), 0);
    f.dur = Math.max(15, Math.min(240, Math.ceil((tong || 45) / 15) * 15));
  },

  async bookSave(force){
    const f = this.sched.form;
    if (f.start == null) return toast('Chọn giờ.', 'bad');
    const data = {id: f.id, date: f.date, start: f.start, dur: f.dur, barber_id: f.barber_id, services: f.services,
                  note: f.note, force: force ? 1 : 0};
    if (f.customer) data.customer_id = f.customer.id;
    else if (!f.keepCus){ data.name = f.name.trim(); data.phone = f.phone.trim(); }
    else data.name = f.name;
    try{
      await API.call('book_save', data);
    }catch(e){
      if (e.code === 'busy'){ f.busy = e.message + ' Chọn giờ / thợ khác, hoặc bấm "Vẫn đặt".'; return this.drawSchedPanel(); }
      throw e;
    }
    toast(f.id ? 'Đã sửa lịch hẹn' : 'Đã đặt lịch ' + hm(f.start), 'ok');
    this.sched.date = f.date;
    this.sched.form = null;
    return this.render();
  },

  /* Khách đến → màn Bán hàng điền sẵn khách, thợ, dịch vụ của lịch. */
  async bookToPos(b){
    if (b.status === 'booked') await API.call('book_status', {id: b.id, status: 'arrived'});
    const co = this.tix.find(t => t.booking === b.id);
    if (co){ this.pos = co; return this.go('pos'); }
    this.posReset();
    Object.assign(this.pos, {barber: b.barber_id, booking: b.id, bookingLabel: hm(b.start) + ' · ' + (b.name || ''),
                             lines: b.services.map(v => ({sid: v.id, qty: 1, price: 0}))});
    await this.go('pos');
    this.pos.lines = this.pos.lines.filter(l => (this.posData.services || []).some(x => x.id === l.sid));
    if (b.customer_id) return this.posPick(b.customer_id);
    Object.assign(this.pos, {newCus: true, newPhone: /^\d{10}$/.test(b.phone || '') ? b.phone : '', newName: b.name || ''});
    this.drawPos();
  },

  /* Tải bản sao lưu: máy chủ trả thẳng tệp, không phải JSON. */
  async backupGet(name){
    const res = await fetch(API.url, {method: 'POST', headers: {'Content-Type': 'application/json', 'Authorization': 'Bearer ' + API.token},
                                      body: JSON.stringify({action: 'backup_download', name, _t: API.token})});
    if (!res.ok || (res.headers.get('Content-Type') || '').includes('json')){
      let m = 'Không tải được.'; try{ m = (await res.json()).error || m; }catch(e){}
      throw new Error(m);
    }
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  },

  /* Sổ hoá đơn: khoảng ngày nhanh, và hỏi máy chủ theo bộ lọc đang chọn. */
  billsPreset(k){
    const d = new Date(this.today + 'T00:00:00');
    const iso = x => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
    const lui = n => { const x = new Date(d); x.setDate(x.getDate() - n); return iso(x); };
    const b = this.bills;
    b.preset = k; b.limit = 200;
    if (k === 'today'){ b.from = b.to = this.today; }
    else if (k === 'yday'){ b.from = b.to = lui(1); }
    else if (k === '7d'){ b.from = lui(6); b.to = this.today; }
    else if (k === 'month'){ b.from = this.today.slice(0, 8) + '01'; b.to = this.today; }
    else if (k === 'pmonth'){
      const x = new Date(d.getFullYear(), d.getMonth(), 0);
      b.from = iso(x).slice(0, 8) + '01'; b.to = iso(x);
    }
  },

  billsFetch(){
    const b = this.bills;
    return API.call('bills', {from: b.from, to: b.to, q: b.q, barber: b.barber, only: b.only, pay: b.pay, src: b.src, limit: b.limit});
  },

  /* Đổi bộ lọc: chỉ vẽ lại phần danh sách — ô tìm đang gõ giữ nguyên. */
  async billsReload(full){
    const luot = this._lb = (this._lb || 0) + 1;
    try{
      const d = await this.billsFetch();
      if (luot !== this._lb || this.cur.name !== 'bills') return;
      this.data.bills = d;
      if (full) $('#view').innerHTML = Views.bills(this.bills, d);
      else { const b = $('#billsBody'); if (b) b.innerHTML = Views.billsBody(d); }
    }catch(e){ toast(e.message, 'bad'); }
  },

  findBill(id){
    const ds = [].concat(this.pos && this.pos.done ? [this.pos.done.bill] : [], (this.data.bills || {}).rows || [],
                         ((this.data.bills || {}).reports_open || []).map(r => r.bill).filter(Boolean),
                         (this.data.mine || {}).rows || [], (this.data.mine || {}).unassigned || [],
                         (this.data.day || {}).visits || [], (this.data.card || {}).visits || []);
    return ds.find(v => v.id === id);
  },

  /* Kéo thả khoản cộng / trừ: giữ ô ⠿ rồi kéo lên / xuống trong cùng mục.
     Dùng pointer events nên chạy cả chuột lẫn ngón tay. Thả ra là lưu. */
  payDrag(e, h){
    if (h.closest('tr.subgrp')) return this.payDragGrp(e, h);
    const row = h.closest('tr.adjrow');
    if (!row) return;
    e.preventDefault();
    const sec = row.dataset.sec, grp = row.dataset.grp, body = row.parentNode;
    /* Chỉ kéo trong cùng nhóm; lưu thì gửi cả mục theo thứ tự trên màn. */
    const caMuc = () => [...body.querySelectorAll(`tr.adjrow[data-sec="${sec}"]`)];
    const cung = () => caMuc().filter(r => r.dataset.grp === grp);
    const truoc = caMuc().map(r => r.dataset.id).join(',');
    row.classList.add('dragging');
    const move = ev => {
      ev.preventDefault();
      const ds = cung();
      for (const r of ds){
        if (r === row) continue;
        const b = r.getBoundingClientRect();
        if (ev.clientY > b.top && ev.clientY < b.bottom){
          const sau = ev.clientY > b.top + b.height / 2;
          if (sau && r.nextElementSibling !== row) r.after(row);
          else if (!sau && r.previousElementSibling !== row) r.before(row);
          break;
        }
      }
      caMuc().forEach((r, i) => { const n = r.querySelector('.sttn'); if (n) n.textContent = i + 1; });
    };
    const up = async () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      row.classList.remove('dragging');
      const ids = caMuc().map(r => Number(r.dataset.id));
      if (ids.join(',') === truoc) return;
      try{
        this.data.payroll = await API.call('payroll_adjust_order', {ids});
        toast('Đã đổi thứ tự', 'ok');
      }catch(err){ toast(err.message, 'bad'); }
      this.payVe();
    };
    /* Nghe trên window: dời dòng trong bảng làm mất pointer capture của ô ⠿. */
    window.addEventListener('pointermove', move, {passive: false}); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  },

  /* Kéo cả nhóm (dòng tên nhóm): dời khối tên nhóm + các khoản của nó lên /
     xuống giữa các nhóm khác trong cùng mục. */
  payDragGrp(e, h){
    const head = h.closest('tr.subgrp'), sec = head.dataset.sec, body = head.parentNode;
    e.preventDefault();
    const caMuc = () => [...body.querySelectorAll(`tr.adjrow[data-sec="${sec}"]`)];
    const heads = () => [...body.querySelectorAll(`tr.subgrp[data-sec="${sec}"]`)];
    const khoi = hd => { const ra = [hd]; let r = hd.nextElementSibling;
      while (r && r.classList.contains('adjrow')){ ra.push(r); r = r.nextElementSibling; } return ra; };
    const truoc = caMuc().map(r => r.dataset.id).join(',');
    const minh = khoi(head);
    minh.forEach(r => r.classList.add('dragging'));
    const move = ev => {
      ev.preventDefault();
      for (const hd of heads()){
        if (hd === head) continue;
        const kb = khoi(hd), top = kb[0].getBoundingClientRect().top, bot = kb[kb.length - 1].getBoundingClientRect().bottom;
        if (ev.clientY < top || ev.clientY > bot) continue;
        if (ev.clientY < (top + bot) / 2){ if (minh[minh.length - 1].nextElementSibling !== hd) minh.forEach(r => hd.before(r)); }
        else { let sau = kb[kb.length - 1]; if (sau.nextElementSibling !== head) minh.forEach(r => { sau.after(r); sau = r; }); }
        break;
      }
      caMuc().forEach((r, i) => { const n = r.querySelector('.sttn'); if (n) n.textContent = i + 1; });
    };
    const up = async () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      minh.forEach(r => r.classList.remove('dragging'));
      const ids = caMuc().map(r => Number(r.dataset.id));
      if (ids.join(',') === truoc) return;
      try{
        this.data.payroll = await API.call('payroll_adjust_order', {ids});
        toast('Đã đổi thứ tự nhóm', 'ok');
      }catch(err){ toast(err.message, 'bad'); }
      this.payVe();
    };
    window.addEventListener('pointermove', move, {passive: false}); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  },

  /* Số lượng một khoản lương: số nguyên. Gõ "1,5" mà lặng lẽ thành 1 là sai tiền. */
  paySl(v){
    const s = String(v == null ? '' : v).trim();
    if (s === '') return 1;
    if (!/^\d{1,5}$/.test(s) || !Number(s)) throw new Error('Số lượng là số nguyên (vd. 3). Lẻ thì để số lượng 1 rồi ghi thẳng số tiền.');
    return Number(s);
  },

  /* Gõ / chọn đúng tên một khoản đã từng ghi: điền tiền, nhóm, cộng–trừ,
     hằng tháng theo lần gần nhất — chỉ khi ô tiền còn trống. */
  payGoiY(f){
    const o = $('#payGoiY'), ten = this.fold(f.label.value);
    const x = ten && (this.data.payroll.goi_y || []).find(g => this.fold(g.label) === ten);
    if (!x){
      /* Gõ "Thưởng" rồi gõ tiếp " lễ": không còn là khoản cũ — trả ô tiền về trống. */
      if (f.dataset.goi){ delete f.dataset.goi; f.rate.value = ''; f.qty.value = '1'; f.recurring.value = '0'; if (o) o.hidden = true; }
      return;
    }
    if (f.rate.value && !f.dataset.goi) return;
    f.sign.value = String(x.sign); f.qty.value = x.qty; f.rate.value = soTien(x.rate); f.recurring.value = String(x.recurring);
    if (!f.grp.value.trim() || f.dataset.goi) f.grp.value = x.grp;
    f.dataset.goi = '1';
    if (o){ o.hidden = false; o.textContent = '↳ Đã điền theo lần gần nhất: ' + (x.sign < 0 ? 'trừ ' : 'cộng ') + tien(x.qty * x.rate) + (x.recurring ? ', hằng tháng' : ', 1 lần') + ' — sửa lại được.'; }
  },

  payVe(){ const y = window.scrollY; $('#view').innerHTML = Views.payroll(this.data.payroll, this.pay); window.scrollTo(0, y); },

  /* In lương. Đang mở tab một thợ → phiếu của thợ đó. Ở tab Tổng hợp → bảng cả
     quỹ, hoặc (tatCa) phiếu từng thợ, mỗi người một trang. */
  printPayroll(tatCa){
    const d = this.data.payroll;
    const t = d.rows.find(x => x.id === this.pay.open);
    const thang = esc(d.month.slice(5)) + '/' + esc(d.month.slice(0, 4));
    const chot = d.closed ? 'Đã chốt ' + new Date(d.closed.at * 1000).toLocaleString('vi-VN') : 'Tạm tính — chưa chốt';
    const css = `body{font:13px/1.5 -apple-system,Segoe UI,Roboto,Arial,sans-serif;margin:16px;color:#000}
      table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:5px 8px;text-align:left;vertical-align:top}.r{text-align:right;white-space:nowrap}
      th.r{white-space:normal;vertical-align:bottom}
      .sec td{background:#eee;font-weight:700}.tot td{font-weight:700}.net td{font-weight:800;font-size:15px;background:#f6f0e0}.gap td{border:0;height:14px;padding:0}
      .subgrp td{font-weight:700;background:#f8f6f1;border-top:2px solid #b9a26a}.ingrp td:nth-child(2){padding-left:20px}
      .stt{width:26px;text-align:center;color:#555}.pnote{font-size:12px;color:#333;max-width:220px}.gc{font-size:12px;color:#444}
      tr{break-inside:avoid}.trang{break-after:page}.trang:last-child{break-after:auto}
      .badge,button,.mq{display:none}.dim{color:#555}h1{font-size:18px;margin:0 0 4px}`;
    const trang = (ten, than) => this.printHtml(`<!doctype html><html><head><meta charset="utf-8"><title>${ten}</title><style>${css}</style></head><body>${than}</body></html>`);
    const phieu = x => `<div class="trang"><h1>${esc(this.shop)} — Phiếu lương ${esc(x.name)} · tháng ${thang}</h1><p>${chot}</p>
      ${Views.paySheet(x, true)}
      <p style="margin-top:30px;display:flex;justify-content:space-around"><span>Người nhận</span><span>Chủ quán</span></p></div>`;
    if (t) return trang('Phiếu lương ' + esc(t.name), phieu(t));
    if (tatCa) return trang('Phiếu lương ' + esc(d.month), d.rows.map(phieu).join(''));
    const tong = k => d.rows.reduce((a, x) => a + Views.payParts(x)[k], 0);
    const o = (v, tru) => `<td class="r">${v ? (tru ? '−' : '') + tien(v) : ''}</td>`;
    const khoan = (x, am) => Views.payGroups(x.adjust.filter(a => am ? a.amount < 0 : a.amount > 0)).map(({g, ds}) =>
      (g ? `<b>${esc(g)}:</b> ` : '') + ds.map(a => esc(a.label) + (a.qty > 1 ? ' ' + a.qty + ' × ' + tien(a.rate) : '') + ' ' + (am ? '−' : '+') + tien(Math.abs(a.amount))
        + (a.note ? ` <i>(${esc(a.note)})</i>` : '')).join(' · ')).join('<br>');
    trang('Bảng lương ' + esc(d.month), `<h1>${esc(this.shop)} — Bảng lương tháng ${thang}</h1><p>${chot}</p>
      <table><tr><th>Thợ</th><th class="r">Hoá đơn</th><th class="r">I. Lương cứng</th><th class="r">II. Tiền công</th><th class="r">III. Hoa hồng</th>
        <th class="r">IV. Phụ cấp · thưởng</th><th class="r">V. Trừ</th><th class="r">Thực nhận</th></tr>
      ${d.rows.map(x => { const p = Views.payParts(x), kc = khoan(x, false), kt = khoan(x, true);
        return `<tr><td><b>${esc(x.name)}</b></td><td class="r">${x.bills}</td>${o(p.base)}${o(p.wage)}${o(p.comm)}${o(p.plus)}${o(p.minus, true)}<td class="r"><b>${tien(x.total)}</b></td></tr>`
          + (kc || kt ? `<tr><td></td><td colspan="7" class="gc">${[kc, kt].filter(Boolean).join('<br>')}</td></tr>` : ''); }).join('')}
      <tr class="tot"><td>Tổng</td><td class="r">${d.rows.reduce((a, x) => a + x.bills, 0)}</td>${o(tong('base'))}${o(tong('wage'))}${o(tong('comm'))}${o(tong('plus'))}${o(tong('minus'), true)}
        <td class="r">${tien(d.rows.reduce((a, x) => a + x.total, 0))}</td></tr></table>`);
  },

  leftHtml(tu){
    return tu === 'lookup' ? Views.lookup(this.look)
      : Views.customers(this.data.all || [], this.data.tiers || [], this.cus, {compact: true});
  },

  drawCustomers(){
    const focus = document.activeElement && document.activeElement.id === 'cusQ';
    const trai = $('.split > .pane-l');
    if (trai && this.splitFrom() === 'customers') trai.innerHTML = this.leftHtml('customers');
    else $('#view').innerHTML = Views.customers(this.data.all, this.data.tiers, this.cus,
                                                {table: window.innerWidth >= 1024});
    if (focus){ const i = $('#cusQ'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  },

  /* Đếm thử: với ngưỡng đang gõ, mỗi hạng có bao nhiêu khách. Cùng luật
     với mhTierOf bên máy chủ — đạt một trong hai, ngưỡng 0 là không xét. */
  tierCounts(){
    const ts = this.data.tierEdit, dem = ts.map(() => 0);
    const dat = (t, c) => {
      const mc = Number(t.min_cuts) || 0, ms = Number(t.min_spend) || 0;
      if (mc <= 0 && ms <= 0) return true;
      return (mc > 0 && c.cuts >= mc) || (ms > 0 && c.spend >= ms);
    };
    dem.none = 0;
    (this.data.all || []).forEach(c => {
      if (!c.visits) return;
      let k = -1;
      ts.forEach((t, i) => { if (dat(t, c)) k = i; });
      if (k < 0) dem.none++; else dem[k]++;
    });
    return dem;
  },

  drawTiers(){
    const y = window.scrollY;
    $('#view').innerHTML = Views.tiers(this.data.tierEdit, this.tierCounts(), this.data.round, this.data.svcRef);
    window.scrollTo(0, y);
  },

  /* ---------------- tra cứu ---------------- */

  async search(quiet){
    const q = this.look.q.trim();
    const so = q.replace(/\D/g, '');
    if (!q){ this.look.rows = null; this.look.err = ''; return this.drawResults(); }
    if (this.look.mode === 'num' && so.length < 4) return;
    const luot = this._luot = (this._luot || 0) + 1;
    try{
      const r = await API.call('search', {q});
      if (luot !== this._luot) return;      // đã gõ tiếp, bỏ kết quả cũ
      this.look.rows = r.rows; this.look.err = '';
    }catch(e){
      if (luot !== this._luot) return;
      this.look.rows = null; this.look.err = e.message;
    }
    this.drawResults();
    /* Đúng một người khớp 4 số cuối thì vẫn để quầy bấm chọn — tự mở
       thẳng thì lỡ khách mới trùng đuôi số với khách cũ là ghi nhầm người. */
  },

  drawResults(){
    const box = $('#results');
    if (box && (this.cur.name === 'lookup' || this.splitFrom() === 'lookup')) box.innerHTML = Views.results(this.look);
  },

  /* Nút hai nhịp thay cho hộp confirm() — hộp thoại bị chặn khi app được
     thêm ra màn hình chính. Bấm lần đầu nút đổi chữ, bấm lần nữa mới làm. */
  hoiLai(el, hoi){
    if (el.dataset.sure === '1') return true;
    const cu = el.innerHTML;
    el.dataset.sure = '1';
    el.textContent = hoi;
    el.classList.add('hoi');
    setTimeout(() => {
      if (el.isConnected){ el.dataset.sure = ''; el.innerHTML = cu; el.classList.remove('hoi'); }
    }, 4000);
    return false;
  },

  /* ---------------- bấm ---------------- */

  async onClick(e){
    /* Đang gõ số tồn. Bấm vào chính ô đó: bôi đen để gõ đè. Bấm chỗ khác: iPhone, iPad
       không tự rời ô, nên cho rời luôn để số vừa gõ được lưu trước rồi mới làm việc kia. */
    const go = document.activeElement;
    if (go && go.classList.contains('stq')){
      if (e.target === go) go.setSelectionRange(0, 99);
      else if (!go.closest('label').contains(e.target)) go.blur();
    }
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    const id = Number(el.dataset.id);
    this._bamLuc = Date.now();

    if (act === 'tab')    return this.go(el.dataset.id);
    if (act === 'back')   return this.back();
    if (act === 'reload') return this.render();
    if (act.startsWith('go:')){
      /* Vào lại màn Nhập thì bắt đầu sạch — để nguyên kết quả lần trước là
         có nút "Áp dụng" của một file cũ nằm chờ. */
      if (act === 'go:import') this.data.imp = {};
      return this.push({name: act.slice(3)});
    }

    try{
      switch (act){
        case 'mode':
          this.look = {q: '', mode: this.look.mode === 'num' ? 'text' : 'num', rows: null, err: ''};
          await this.render();
          $('#q').focus();
          return;
        case 'open':
          this.data.card = null;
          /* Đang chia đôi mà bấm khách khác ở cột trái: thay thẻ bên phải,
             không chồng thêm — không thì phải bấm ‹ mười lần mới về. */
          if (this.splitFrom()){
            this.stack[this.stack.length - 1] = {name: 'card', id};
            return this.render();
          }
          return this.push({name: 'card', id});
        case 'newCus': {
          /* Đang chia đôi thì bỏ thẻ bên phải trước — tạo xong khách mới là
             thẻ mới mở đúng chỗ đó, không chồng lên thẻ cũ. */
          if (this.splitFrom()) this.stack.pop();
          const so = this.look.q.replace(/\D/g, '');
          return this.push({name: 'newCus', pre: {phone: so.length >= 10 ? so : ''}});
        }
        /* ----- bán hàng ----- */
        case 'sellFor': {
          const c = this.data.card;
          const co = this.tix.find(t => t.cus && t.cus.id === c.customer.id && !t.cus.walkin);
          if (co){ this.pos = co; toast('Khách này đang có phiếu — đã mở phiếu đó', 'ok'); return this.go('pos'); }
          this.posReset();
          this.pos.cus = this.cusOf(c);
          this.pos.barber = c.last_barber_id;
          await this.go('pos');
          /* Thợ lượt trước đã nghỉ thì bỏ chọn. */
          if (!(this.posData.barbers || []).some(b => b.id === this.pos.barber)){ this.pos.barber = null; this.drawPos(); }
          return;
        }
        case 'posPick':     return await this.posPick(id);
        case 'posWalkin':   this.pos.cus = {walkin: true}; return this.drawPos();
        case 'posCusClear': Object.assign(this.pos, {cus: null, q: '', rows: null, err: ''}); return this.drawPos();
        case 'posNewCus': {
          const so = this.pos.q.replace(/\D/g, '');
          Object.assign(this.pos, {newCus: !this.pos.newCus, newPhone: so.length >= 10 ? so : ''});
          this.drawPos();
          const i = document.querySelector('#posNewCus [name=' + (this.pos.newPhone ? 'name' : 'phone') + ']');
          if (i) i.focus();
          return;
        }
        case 'posBarber':   this.pos.barber = this.pos.barber === id ? null : id; return this.drawPos();
        case 'posAdd': {
          const s = (this.posData.services || []).find(x => x.id === id);
          /* Dịch vụ giá cố định bấm lại là thêm số lượng; sản phẩm nhập giá
             thì mỗi lần bấm một dòng — hai món giá khác nhau. */
          const g = this.pos.target || 0;
          const l2 = this.pos.lines.find(x => x.sid === id && (x.guest || 0) === g);
          if (l2 && s && s.price) l2.qty++;
          else this.pos.lines.push({sid: id, qty: 1, price: 0, guest: g});
          this.drawPos();
          /* Sản phẩm: gõ tên trước (chọn tên cũ là giá tự điền), rồi tới giá. */
          const o = s && s.kind === 'product' ? document.querySelectorAll('[data-pdetail]')
                  : s && !s.price ? document.querySelectorAll('[data-pprice]') : [];
          if (o.length) o[o.length - 1].focus();
          return;
        }
        /* ----- lịch hẹn ----- */
        case 'schedDay': {
          const k = Number(el.dataset.d), ui = this.sched;
          if (!k) ui.date = this.today;
          else if (ui.mode === 'week') ui.date = this.addDays(ui.date, 7 * k);
          else if (ui.mode === 'month'){ const x = new Date(ui.date.slice(0, 8) + '01T00:00:00'); x.setMonth(x.getMonth() + k); ui.date = this.iso(x); }
          else ui.date = this.addDays(ui.date, k);
          Object.assign(ui, {sel: 0, form: null, off: null});
          return this.render();
        }
        case 'schedMode':
          Object.assign(this.sched, {mode: el.dataset.k, sel: 0, form: null, off: null});
          return this.render();
        /* Từ tuần / tháng bấm một ngày (hay một lịch) → mở lịch ngày đó. */
        case 'schedGo':
          Object.assign(this.sched, {mode: 'day', date: el.dataset.d, sel: id || 0, form: null, off: null});
          await this.render();
          if (id){ const p = $('#schedPanel'); if (p) p.scrollIntoView({block: 'start'}); }
          return;
        case 'schedAt': {
          /* Bấm chỗ trống trên cột thợ → đặt lịch đúng thợ, đúng giờ (làm tròn theo bước). */
          if (e.target !== el && !e.target.classList.contains('sline')) return;
          const c = this.data.sched.cfg, r = el.getBoundingClientRect();
          const t = c.open + Math.floor((e.clientY - r.top) / 1.3 / c.step) * c.step;
          return this.bookOpen({barber_id: Number(el.dataset.b), start: Math.max(c.open, Math.min(c.close - 15, t))});
        }
        case 'schedSel':
          Object.assign(this.sched, {sel: id, form: null, off: null});
          this.drawSched();
          $('#schedPanel').scrollIntoView({block: 'start', behavior: 'smooth'});
          return;
        case 'schedClose': Object.assign(this.sched, {sel: 0, form: null, off: null}); return this.drawSched();
        case 'bookNew':  return this.bookOpen({});
        case 'offNew':   Object.assign(this.sched, {off: {date: this.sched.date}, form: null}); return this.drawSchedPanel();
        case 'offDel':
          if (!this.hoiLai(el, 'Bỏ?')) return;
          await API.call('book_off_del', {id});
          return this.render();
        case 'bookEdit': {
          const b = this.data.sched.rows.find(x => x.id === id);
          return this.bookOpen({id: b.id, date: b.date, start: b.start, dur: b.dur, barber_id: b.any ? 0 : b.barber_id,
                                services: b.services.map(v => v.id), note: b.note, keepCus: true, name: b.name, phone: b.phone});
        }
        case 'bookConfirm': case 'bookNoshow': case 'bookCancel': case 'bookBack': {
          const st = {bookConfirm: 'confirm', bookNoshow: 'noshow', bookCancel: 'cancel', bookBack: 'booked'}[act];
          if ((st === 'cancel' || st === 'noshow') && !this.hoiLai(el, 'Chắc chưa?')) return;
          await API.call('book_status', {id, status: st});
          toast({confirm: 'Đã xác nhận', noshow: 'Đã ghi không đến', cancel: 'Đã huỷ lịch', booked: 'Đã đặt lại'}[st], 'ok');
          return this.render();
        }
        case 'bookToPos': {
          const b = ((this.data.sched || {}).rows || []).concat(this.posData.bookings || []).find(x => x.id === id);
          if (b) return await this.bookToPos(b);
          return;
        }
        case 'bkSvc': {
          const f = this.sched.form, k = f.services.indexOf(id);
          if (k >= 0) f.services.splice(k, 1); else f.services.push(id);
          this.bookDurAuto(); f.busy = '';
          this.drawSchedPanel();
          return this.bookSlots();
        }
        case 'bkBarber': this.sched.form.barber_id = id; this.sched.form.busy = ''; this.drawSchedPanel(); return this.bookSlots();
        case 'bkTime':   this.sched.form.start = Number(el.dataset.t); this.sched.form.busy = ''; return this.drawSchedPanel();
        case 'bkPick': {
          const f = this.sched.form, r = (f.rows || []).find(x => x.id === id);
          f.customer = r; f.rows = null; f.q = '';
          return this.drawSchedPanel();
        }
        case 'bkCusClear': Object.assign(this.sched.form, {customer: null, keepCus: false, name: '', phone: ''}); return this.drawSchedPanel();
        case 'bkSave':
          el.disabled = true;
          return await this.bookSave(!!el.dataset.force);
        case 'copyLink':
          try{ await navigator.clipboard.writeText($('#bookLink').textContent); toast('Đã chép link', 'ok'); }
          catch(err){ toast('Không chép được — bôi đen link rồi chép tay.', 'bad'); }
          return;
        case 'backupNow': {
          el.disabled = true; el.textContent = 'Đang sao lưu…';
          let r;
          try{ r = (await API.call('backup_now', {mail: 1})).result; }
          catch(err){ toast(err.message, 'bad'); return this.render(); }
          toast(r.ok && !r.error ? 'Đã sao lưu' + (r.mailed ? ' & gửi Gmail' : '') : 'Sao lưu lỗi: ' + r.error, r.ok && !r.error ? 'ok' : 'bad');
          return this.render();
        }
        case 'backupGet':
          el.disabled = true;
          await this.backupGet(el.dataset.name);
          el.disabled = false;
          return;
        /* Báo sai: mở ô ghi chú ngay trong chi tiết hoá đơn. */
        case 'repOpen': {
          const box = document.getElementById('rep' + el.dataset.k);
          if (box) box.innerHTML = Views.reportForm(id || 0, el.dataset.date || '');
          const ta = box && box.querySelector('textarea');
          if (ta) ta.focus();
          return;
        }
        case 'repReopen':
          await API.call('report_resolve', {id, reopen: 1});
          return this.render();
        case 'mineMonth':
          this.mine.month = el.dataset.m;
          return this.render();
        case 'billsPreset':
          this.billsPreset(el.dataset.k);
          return this.billsReload(true);
        case 'billsMore': {
          this.bills.limit += 300;
          const y = window.scrollY;
          await this.billsReload(false);
          window.scrollTo(0, y);
          return;
        }
        /* Giảm thêm tay một món: mở ô nhập số tiền giảm; bấm × là bỏ. */
        case 'posMd': {
          const i = Number(el.dataset.i), l = this.pos.lines[i];
          Object.assign(l, {mdOpen: !l.mdOpen, mdisc: '', mdU: 0});
          this.drawPos();
          if (l.mdOpen){ const o = document.getElementById('posMd' + i); if (o) o.focus(); }
          return;
        }
        /* Nút giảm nhanh: số tiền + lý do hay dùng, hoặc "Không giảm" (0đ).
           Lý do quầy đã tự gõ cho hoá đơn này thì giữ nguyên. */
        case 'posMdQ': {
          const l = this.pos.lines[Number(el.dataset.i)], r = el.dataset.r || '';
          const mau = (this.posData.mdisc_quick || []).map(x => x.note);
          Object.assign(l, {mdOpen: true, mdisc: el.dataset.v, mdU: Math.round(Number(el.dataset.v) / l.qty)});
          if (r && (!this.pos.mdReason.trim() || mau.includes(this.pos.mdReason))) this.pos.mdReason = r;
          return this.drawPos();
        }
        /* Người đi cùng: thêm một nhóm món, bấm tên nhóm để chọn nhóm đang thêm. */
        case 'posGuestAdd':
          this.pos.guests = (this.pos.guests || 0) + 1;
          this.pos.target = this.pos.guests;
          return this.drawPos();
        case 'posTarget': this.pos.target = Number(el.dataset.g); return this.drawPos();
        case 'posGuestDel': {
          const g = Number(el.dataset.g), st = this.pos, gb = {};
          st.lines = st.lines.filter(l => (l.guest || 0) !== g);
          st.lines.forEach(l => { if (l.guest > g) l.guest--; });
          Object.keys(st.gBarber || {}).forEach(k => { const n = Number(k); if (n < g) gb[n] = st.gBarber[k]; if (n > g) gb[n - 1] = st.gBarber[k]; });
          st.gBarber = gb; st.guests--; st.target = Math.min(st.target, st.guests);
          return this.drawPos();
        }
        case 'posQty': {
          const i = Number(el.dataset.i), l = this.pos.lines[i];
          l.qty += Number(el.dataset.d);
          /* Giảm bằng nút nhanh là giảm cho từng cái — thêm / bớt số lượng thì theo. */
          if (l.mdOpen && l.mdU) l.mdisc = String(l.mdU * l.qty);
          if (l.qty <= 0) this.pos.lines.splice(i, 1);
          return this.drawPos();
        }
        case 'posPay':
          this.pos.pay = el.dataset.k;
          this.drawPos();
          if (this.pos.pay === 'cash' && $('#posGiven') && window.innerWidth >= 700) $('#posGiven').focus();
          if (this.pos.pay === 'mix' && $('#posCashPart')) $('#posCashPart').focus();
          return;
        case 'posGivenSet': this.pos.given = el.dataset.v; return this.drawPos();
        /* await: trả thẳng promise thì lỗi máy chủ lọt khỏi try, quầy không
           thấy báo gì, nút kẹt ở mờ. */
        case 'posCheckout': return await this.posCheckout(el);
        /* Sửa quy trình phục vụ: đọc ô đang gõ vào trước rồi mới thêm / bớt / đổi chỗ. */
        case 'stEdAdd': case 'stEdDel': case 'stEdMove': {
          const ed = this.stepsRead();
          const i = Number(el.dataset.i);
          if (act === 'stEdAdd') ed.steps.push({id: '', name: '', kind: 'check', opts: [], reasons: [], hint: ''});
          if (act === 'stEdDel') ed.steps.splice(i, 1);
          if (act === 'stEdMove'){ const j = i + Number(el.dataset.d); [ed.steps[i], ed.steps[j]] = [ed.steps[j], ed.steps[i]]; }
          this.cur.ed = ed;
          return this.render();
        }
        /* Khách tiếp theo vào: mở phiếu mới, phiếu đang làm nằm lại trên thanh phiếu. */
        case 'posNext':
          this.posReset();
          window.scrollTo(0, 0);
          return this.drawPos();
        case 'tixGo': return this.posSwitch(el.dataset.ref);
        /* Huỷ phiếu: đã có món thì phải ghi lý do (chủ xem trong Sổ ngày). */
        case 'posCancel': {
          const st = this.pos;
          if (st.lines.length){ st.cancelAsk = !st.cancelAsk; return this.drawPos(); }
          if (!this.hoiLai(el, 'Huỷ phiếu?')) return;
          return await this.posCancel(st, '');
        }
        case 'posCancelGo': {
          const ly = (($('#posCancelWhy') || {}).value || '').trim();
          if (ly.length < 3) return toast('Ghi lý do huỷ phiếu (vd. khách đổi ý về, mở nhầm).', 'bad');
          return await this.posCancel(this.pos, ly);
        }
        /* Quy trình phục vụ. */
        case 'stDo': case 'stSkip': case 'stWhy': case 'stRate': {
          const st = this.pos, k = el.dataset.id, v = el.dataset.v || '', cu = st.steps[k];
          if (act === 'stDo') st.steps[k] = cu && cu.st === 'done' && (cu.opt || '') === v ? undefined : {st: 'done', opt: v};
          if (act === 'stSkip') st.steps[k] = cu && cu.st === 'skip' ? undefined : {st: 'skip', reason: ''};
          if (act === 'stWhy') st.steps[k] = {st: 'skip', reason: cu && cu.reason === v ? '' : v};
          if (act === 'stRate'){
            const n = Number(v);
            if (cu && cu.st === 'done' && st.rating === n){ st.steps[k] = undefined; st.rating = 0; }
            else { st.steps[k] = {st: 'done'}; st.rating = n; }
          }
          if (!st.steps[k]) delete st.steps[k];
          if (act === 'stSkip' && st.steps[k] && (this.posData.steps.steps.find(x => x.id === k) || {}).kind === 'rating') st.rating = 0;
          this.drawPos();
          if (act === 'stRate' && st.rating && st.rating <= 3){ const i = $('#posFb'); if (i) i.focus(); }
          return;
        }
        case 'printBill': {
          const v = this.findBill(id);
          if (v) this.printHtml(Views.receipt(v, this.shop));
          return;
        }

        /* ----- lương ----- */
        case 'payOpen':
          Object.assign(this.pay, {open: id, edit: null});
          $('#view').innerHTML = Views.payroll(this.data.payroll, this.pay);
          return;
        case 'payAdjEdit': this.pay.edit = id; return this.payVe();
        case 'payAdjEditOff': this.pay.edit = null; return this.payVe();
        case 'payAdjDel': {
          if (!this.hoiLai(el, 'Xoá?')) return;
          this.data.payroll = await API.call('payroll_adjust_del', {id});
          this.pay.edit = null;
          return this.payVe();
        }
        case 'payClose': {
          if (!this.hoiLai(el, 'Chốt thật? Bấm lần nữa')) return;
          const m = this.data.payroll.month;
          this.data.payroll = await API.call('payroll_close', {month: m, force: m >= this.today.slice(0, 7) ? 1 : 0});
          toast('Đã chốt lương tháng ' + m.slice(5), 'ok');
          $('#view').innerHTML = Views.payroll(this.data.payroll, this.pay);
          return;
        }
        case 'payReopen': {
          if (!this.hoiLai(el, 'Mở lại?')) return;
          this.data.payroll = await API.call('payroll_reopen', {month: this.data.payroll.month});
          $('#view').innerHTML = Views.payroll(this.data.payroll, this.pay);
          return;
        }
        case 'payPrint': return this.printPayroll();
        case 'payPrintAll': return this.printPayroll(true);
        /* "+ thêm" ở tên mục / tên nhóm: form Thêm chọn sẵn mục và nhóm đó. */
        case 'payAddIn': {
          this.pay.moi = {sign: Number(el.dataset.s), grp: el.dataset.g || ''};
          this.pay.edit = null;
          this.payVe();
          const f = $('#payAdjForm');
          if (f){ f.scrollIntoView({block: 'center', behavior: 'smooth'}); f.querySelector('[name=label]').focus({preventScroll: true}); }
          return;
        }
        case 'payCopy': {
          el.disabled = true;
          const r = await API.call('payroll_adjust_copy', {month: this.data.payroll.month, barber_id: id});
          this.data.payroll = r;
          toast(r.copied ? 'Đã chép ' + r.copied + ' khoản' : 'Các khoản hằng tháng đã có đủ', 'ok');
          return this.payVe();
        }

        /* ----- chấm công ----- */
        case 'ccShowCode': this.ccUi.code = !this.ccUi.code; return this.render();
        case 'ccMonth': {
          const [y, m] = this.ccUi.month.split('-').map(Number), x = new Date(y, m - 1 + Number(el.dataset.d), 1);
          this.ccUi.month = x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0');
          this.ccUi.edit = null;
          return this.render();
        }
        case 'ccWho': { const id = Number(el.dataset.id); this.ccUi.who = this.ccUi.who === id ? null : id; this.ccUi.edit = null; return this.ccVe(); }
        case 'ccEdit': this.ccUi.edit = Number(el.dataset.id); return this.ccVe();
        case 'ccEditOff': this.ccUi.edit = null; return this.ccVe();
        case 'ccDel':
          if (!this.hoiLai(el, 'Xoá hẳn ca này?')) return;
          await API.call('cc_del', {id: Number(el.dataset.id)});
          this.ccUi.edit = null; toast('Đã xoá ca', 'ok');
          return this.render();
        case 'ccPlace': {
          const p = await this.viTri(10000);
          if (!p) return toast('Chưa lấy được vị trí — bật Định vị cho trình duyệt rồi thử lại', 'bad');
          await API.call('cc_place', {lat: p.lat, lng: p.lng, radius: Number(($('#ccR') || {}).value) || 150});
          toast('Đã đặt vị trí tiệm' + (p.acc ? ' (sai số ~' + Math.round(p.acc) + 'm)' : ''), 'ok');
          return this.render();
        }
        case 'ccPlaceClear':
          if (!this.hoiLai(el, 'Bỏ vị trí?')) return;
          await API.call('cc_place', {clear: 1});
          return this.render();

        /* ----- chốt ca ----- */
        case 'ketMo':
          this.gc = {mode: el.dataset.m, who: '', ca: '', to: {}, dem: '', de: null, note: '', fresh: true};
          return this.push({name: 'ketGc'});
        case 'gcWho': this.gc.who = el.dataset.v; return this.gcVe();
        case 'gcCa':  this.gc.ca = el.dataset.v; return this.gcVe();
        case 'gcDe':  this.gc.de = el.dataset.v; return this.gcVe();
        case 'gcLuu': return await this.gcLuu(el);      // await: thiếu nó thì máy chủ từ chối mà màn hình im re
        case 'ketBb': return this.push({name: 'ketBb', id});
        case 'ketDc': this.ketUi.dc = !this.ketUi.dc; return this.ketVe();
        case 'ketMvKind': this.ketUi.mvKind = el.dataset.v; return this.ketVe();
        /* Khoản hay ghi: điền sẵn số tiền + nội dung, sửa được, bấm Ghi mới lưu. */
        case 'ketMvQ': {
          const so = Number(el.dataset.v);
          Object.assign(this.ketUi, {mvKind: so < 0 ? 'chi' : 'thu', mv: {amount: String(Math.abs(so)), note: el.dataset.n}});
          this.ketVe();
          const b = document.querySelector('#ketMvForm [type=submit]'); if (b) b.focus();
          return;
        }
        case 'shiftEdit':   this.shiftUi = {date: this.data.day.date, edit: true}; return this.render();
        case 'shiftCancel': this.shiftUi = {date: this.data.day.date}; return this.render();
        case 'shiftClose': {
          const ui = this.shiftUi, n = v => Number(String(v == null ? '' : v).replace(/\D/g, '')) || 0;
          if (ui.counted == null || ui.counted === '') return toast('Đếm tiền trong tủ rồi nhập vào ô "Tiền đếm được".', 'bad');
          el.disabled = true;
          const r = await API.call('shift_close', {date: this.data.day.date,
            opening: ui.opening != null ? n(ui.opening) : this.data.day.shift.opening,
            counted: n(ui.counted), keep: n(ui.keep), note: ui.note || ''});
          toast(r.diff === 0 ? 'Đã chốt ca — chuẩn ✓' : 'Đã chốt ca, lệch ' + tien(r.diff), r.diff === 0 ? 'ok' : '');
          this.shiftUi = {date: this.data.day.date};
          return this.render();
        }
        case 'moveDel': {
          if (!this.hoiLai(el, 'Bỏ?')) return;
          await API.call('cash_move_del', {id});
          return this.render();
        }
        case 'promoDel': {
          if (!this.hoiLai(el, 'Xoá?')) return;
          await API.call('promo_del', {id});
          return this.render();
        }
        case 'merge': {
          if (!this.hoiLai(el, 'Chắc chưa? Bấm lần nữa')) return;
          el.disabled = true;
          this.data.card = await API.call('customer_merge', {into: this.data.card.customer.id, from: id});
          Object.assign(this.ui, {mergeQ: '', mergeRows: null, mergeOpen: false});
          toast('Đã gộp khách', 'ok');
          this.drawCard();
          return this.refreshLeft();
        }
        case 'saveBday': {
          const box = $('#bdBox'), v = k => box.querySelector(`[data-bd="${k}"]`).value;
          if (!Number(v('day')) || !Number(v('month'))) return toast('Chọn ngày và tháng sinh.', 'bad');
          el.disabled = true;
          this.data.card = await API.call('customer_birthday', {id: this.data.card.customer.id,
                                                              day: v('day'), month: v('month'), year: v('year')});
          toast('Đã lưu ngày sinh', 'ok');
          this.drawCard();
          return this.refreshLeft();
        }
        case 'giveBday': {
          if (!this.hoiLai(el, 'Chắc chưa?')) return;
          el.disabled = true;
          this.data.card = await API.call('birthday_give', {customer_id: this.data.card.customer.id});
          toast('Đã ghi nhận trao quà sinh nhật', 'ok');
          this.drawCard();
          return this.refreshLeft();
        }
        case 'ungiveBday': {
          if (!this.hoiLai(el, 'Hoàn thật?')) return;
          this.data.card = await API.call('birthday_ungive', {customer_id: this.data.card.customer.id,
                                                            year: Number(el.dataset.year)});
          toast('Đã hoàn quà sinh nhật', 'ok');
          return this.drawCard();
        }
        case 'goNoBday':
          Object.assign(this.cus, {only: 'nobday', tier: null, barber: null, q: '', sort: 'last', limit: 100});
          return this.go('customers');
        case 'aliasDel': {
          if (!this.hoiLai(el, 'Bỏ?')) return;
          this.data.card = await API.call('alias_del', {phone: el.dataset.phone});
          toast('Đã bỏ số phụ', 'ok');
          return this.drawCard();
        }
        case 'give': {
          if (!this.hoiLai(el, 'Chắc chưa?')) return;
          el.disabled = true;
          this.data.card = await API.call('reward_give', {customer_id: this.data.card.customer.id,
                                                          program_id: Number(el.dataset.p), seq: Number(el.dataset.s)});
          this.ui.justGot = [];
          toast('Đã ghi nhận trao quà', 'ok');
          this.drawCard();
          return this.refreshLeft();
        }
        case 'ungive': {
          if (!this.hoiLai(el, 'Hoàn thật?')) return;
          this.data.card = await API.call('reward_ungive', {id});
          toast('Đã hoàn — quà hiện lại là chờ trao', 'ok');
          this.drawCard();
          return this.refreshLeft();
        }
        case 'void': {
          if (!this.hoiLai(el, 'Huỷ thật?')) return;
          el.disabled = true;
          const r = await API.call('visit_void', {id, reason: API.isOwner() ? 'Chủ quán huỷ' : ''});
          toast('Đã huỷ lượt', 'ok');
          if (this.cur.name === 'card'){ this.data.card = r; this.drawCard(); return this.refreshLeft(); }
          return this.render();
        }
        case 'theme': {
          const t = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
          document.documentElement.dataset.theme = t;
          $('#tc').content = t === 'light' ? '#f6f3ee' : '#0f0e0c';
          try{ localStorage.setItem('memberhub.theme', t); }catch(err){}
          return;
        }
        case 'logout':
          if (this.queue.length) return toast(`Còn ${this.queue.length} hoá đơn lưu lúc mất mạng chưa gửi — gửi xong mới đăng xuất.`, 'bad');
          if (this.tix.some(t => this.tixHas(t) && this.tixSig(t) !== t.sig)) {
            this.tixSync();
            return toast('Còn phiếu khách chưa lưu lên máy chủ (mất mạng?) — đợi có mạng rồi đăng xuất.', 'bad');
          }
          try{ await API.call('logout'); }catch(err){}
          API.clear();
          /* Máy quầy dùng chung: chủ đăng xuất xong thì danh sách khách (có
             số điện thoại đầy đủ) không được nằm lại trong bộ nhớ trang. */
          this.today = ''; this._coMe = false; this.data = {}; this.services = null; this.barbers = null; this.pos = null; this.posData = {};
          this.tix = []; this._paid = [];
          try{ localStorage.removeItem('memberhub.tix'); localStorage.removeItem('memberhub.tixcur'); }catch(e){}
          this.look = {q: '', mode: 'num', rows: null, err: ''};
          return this.go('pos');

        /* danh sách khách */
        case 'cf': {
          const k = el.dataset.k;
          if (k === 'all'){ this.cus.tier = null; this.cus.only = ''; }
          else if (k === 'tier'){ this.cus.tier = Number(el.dataset.v); this.cus.only = ''; }
          else { this.cus.only = this.cus.only === k ? '' : k; this.cus.tier = null; }
          this.cus.limit = 100;
          return this.drawCustomers();
        }
        case 'cs':   this.cus.sort = el.dataset.k; return this.drawCustomers();
        case 'cb':   this.cus.barber = id || null; this.cus.limit = 100; return this.drawCustomers();
        case 'more': this.cus.limit += 200; return this.drawCustomers();

        /* chương trình */
        case 'editProg': {
          const p = (this.data.programs || []).find(x => x.id === id);
          this.data.prog = p ? JSON.parse(JSON.stringify(p))
            : {id: 0, name: '', kind: 'cut', steps: [{at: 3, gift: ''}], repeat: 1, start_date: this.today, end_date: '', active: 1};
          return this.push({name: 'programEdit'});
        }
        case 'stepAdd': {
          const st = this.data.prog.steps;
          st.push({at: (st.length ? Number(st[st.length - 1].at) || 0 : 0) + 1, gift: ''});
          return this.render();
        }
        case 'stepDel': this.data.prog.steps.splice(Number(el.dataset.i), 1); return this.render();
        case 'saveProg': {
          el.disabled = true;
          const p = this.data.prog;
          await API.call('program_save', Object.assign({}, p, {steps: p.steps.map(s => ({at: Number(s.at), gift: s.gift}))}));
          toast('Đã lưu chương trình', 'ok');
          return this.back();
        }
        case 'delProg': {
          if (!this.hoiLai(el, 'Bấm lần nữa để xoá')) return;
          const r = await API.call('program_del', {id: this.data.prog.id});
          toast(r.kept ? 'Đã có khách nhận quà nên chỉ tắt chương trình, lịch sử giữ nguyên' : 'Đã xoá', 'ok');
          return this.back();
        }

        /* hạng */
        case 'tierAdd': {
          const ts = this.data.tierEdit, cuoi = ts[ts.length - 1] || {};
          ts.push({id: 0, name: 'Hạng mới', color: '#7a5cff', min_cuts: (Number(cuoi.min_cuts) || 0) + 10,
                   min_spend: (Number(cuoi.min_spend) || 0) + 2000000, perks: '', disc_pct: (Number(cuoi.disc_pct) || 0) + 5});
          return this.drawTiers();
        }
        case 'tierDel': this.data.tierEdit.splice(Number(el.dataset.i), 1); return this.drawTiers();
        case 'saveTiers': {
          el.disabled = true;
          await API.call('tiers_save', {rows: this.data.tierEdit});
          toast('Đã lưu hạng', 'ok');
          return this.back();
        }

        /* dịch vụ */
        case 'svcAdd': case 'svcAddIn': {
          const g = el.dataset.g || (this.data.svcGroups[0] || {}).code || 'A';
          this.data.svcEdit.push({id: 0, name: '', kind: g === 'D' ? 'product' : g === 'C' ? 'perm' : 'cut', price: 0, kv_codes: '',
                                  active: 1, wage: 0, comm_pct: 0, discountable: g === 'D' ? 0 : 1, grp: g, note: '',
                                  duration: g === 'D' ? 0 : g === 'B' ? 60 : g === 'C' ? 90 : 45, bookable: g === 'D' ? 0 : 1});
          return this.drawSvc();
        }
        case 'svcUp': {
          /* Đổi chỗ với dịch vụ đứng trước trong CÙNG nhóm. */
          const i = Number(el.dataset.i), a = this.data.svcEdit;
          let j = i - 1;
          while (j >= 0 && a[j].grp !== a[i].grp) j--;
          if (j >= 0) [a[j], a[i]] = [a[i], a[j]];
          return this.drawSvc();
        }
        case 'grpAdd': {
          const g = this.data.svcGroups, dung = new Set(g.map(x => x.code));
          let c = 'A'; while (dung.has(c)) c = String.fromCharCode(c.charCodeAt(0) + 1);
          g.push({code: c, name: 'Nhóm mới'});
          return this.drawSvc();
        }
        case 'grpDel': {
          const g = this.data.svcGroups, k = Number(el.dataset.i);
          if (this.data.svcEdit.some(x => x.grp === g[k].code)) return toast('Nhóm còn dịch vụ — chuyển dịch vụ sang nhóm khác trước.', 'bad');
          g.splice(k, 1);
          return this.drawSvc();
        }
        case 'saveSvc': {
          el.disabled = true;
          await API.call('services_save', {rows: this.data.svcEdit, groups: this.data.svcGroups});
          this.services = null;
          toast('Đã lưu dịch vụ — lượt cũ đã được xếp loại lại', 'ok');
          return this.back();
        }

        /* thợ cắt */
        case 'barberAdd':
          this.data.barberEdit.push({id: 0, name: '', kv_name: '', active: 1, base_salary: 0});
          return $('#view').innerHTML = Views.barbers(this.data.barberEdit);
        case 'saveBarbers': {
          el.disabled = true;
          await API.call('barbers_save', {rows: this.data.barberEdit});
          this.barbers = null;
          toast('Đã lưu thợ cắt', 'ok');
          return this.back();
        }
        case 'thoKhach':
          Object.assign(this.cus, {barber: id, tier: null, only: '', sort: 'cuts', q: '', limit: 100});
          return this.go('customers');

        case 'importGo':
          el.disabled = true;               // bấm hai lần là gửi hai lượt ghi
          return await this.importRun(true);

        case 'qToggle': this.qOpen = !this.qOpen; return this.drawQbar();
        case 'qSend':   return await this.queueFlush(true);
        case 'qDrop': {
          if (!this.hoiLai(el, 'Bỏ thật?')) return;
          this.queue = this.queue.filter(x => x.ref !== el.dataset.ref);
          this.queueSave();
          return toast('Đã bỏ hoá đơn này khỏi hàng chờ', 'ok');
        }

        /* Công tắc bật / tắt khuyến mãi, chương trình quà — lưu ngay. */
        case 'tierDiscToggle': {
          const bat = !this.tierDisc;
          if (!bat && !this.hoiLai(el, 'Tắt giảm theo hạng?')) return;
          el.disabled = true;
          await API.call('setting_save', {key: 'tier_disc', value: bat ? '1' : '0'});
          this.tierDisc = bat;
          toast(bat ? 'Đã bật lại giảm giá theo hạng' : 'Đã tắt giảm giá theo hạng — khách trả giá gốc', 'ok');
          return this.render();
        }
        case 'promoToggle':
        case 'progToggle': {
          const bat = el.dataset.on !== '1';
          el.disabled = true;
          await API.call(act === 'promoToggle' ? 'promo_toggle' : 'program_toggle', {id, active: bat ? 1 : 0});
          toast((act === 'promoToggle' ? 'Khuyến mãi' : 'Chương trình quà') + (bat ? ' đã bật' : ' đã tắt'), 'ok');
          return this.render();
        }

        /* ----- bảng tin ----- */
        case 'photoClose': return el.remove();
        case 'tkPhotoView': return await this.photoView(id);
        case 'ntNew':    this.boardUi.ntEdit = 0; return this.drawBoard();
        case 'ntEdit':   this.boardUi.ntEdit = id; return this.drawBoard();
        case 'ntCancel': this.boardUi.ntEdit = null; return this.drawBoard();
        /* ----- trà bánh mời khách ----- */
        case 'khoTru':  return this.khoBam(id, -1);
        case 'khoCong': return this.khoBam(id, 1);
        case 'khoSua': {
          const mo = this.khoUi.mo;
          if (mo && mo.loai === 'sua' && mo.id === id) return this.khoMo(null);
          this.khoMo({loai: 'sua', id});
          return this.khoLichSu(id);
        }
        case 'khoHang':  return this.khoMo({loai: 'hang', id, o: el.dataset.o});
        case 'khoThem':  return this.khoMo({loai: 'them', id});
        case 'khoTm':    return this.khoMo({loai: 'tm'});
        case 'khoTmSua': return this.khoMo({loai: 'tmSua', id});
        case 'khoDong':  return this.khoMo(null);
        case 'khoGap': {
          const g = this.khoUi.dong;
          if (g[id]) delete g[id]; else g[id] = 1;
          try{ localStorage.setItem('memberhub.khogap', JSON.stringify(g)); }catch(err){}
          return this.khoMo(null);
        }
        case 'khoDat': case 'khoBoDat':
          el.disabled = true;
          return await this.khoDat([id], act === 'khoDat' ? 1 : 0);
        case 'khoDatHet': {
          const ids = this.data.kho.items.filter(khoThieu).map(x => x.id);
          if (!this.hoiLai(el, `Chắc đã đặt đủ ${ids.length} món? Bấm lần nữa`)) return;
          el.disabled = true;
          return await this.khoDat(ids, 1);
        }
        case 'khoCan':
          el.disabled = true;
          await this.khoGoi('stock_want', {id, on: Number(el.dataset.on)});
          return this.khoMo(null);
        case 'khoKiem':
          el.disabled = true;
          await this.khoGoi('stock_checked', {});
          toast('Đã ghi: vừa đếm lại hết', 'ok');
          return this.khoVe();
        case 'khoGoiY': {
          el.disabled = true;
          const r = await this.khoGoi('stock_group_save', {name: el.dataset.n});
          return this.khoMo({loai: 'them', id: r.id});
        }
        case 'khoXoa': {
          if (!this.hoiLai(el, 'Xoá hẳn món này?')) return;
          el.disabled = true;
          await this.khoGoi('stock_del', {id});
          toast('Đã xoá món', 'ok');
          return this.khoMo(null);
        }
        case 'khoTmXoa': {
          if (!this.hoiLai(el, 'Xoá thư mục này?')) return;
          el.disabled = true;
          await this.khoGoi('stock_group_del', {id});
          toast('Đã xoá thư mục', 'ok');
          return this.khoMo(null);
        }
        case 'khoChep': {
          const ds = this.data.kho.items.filter(khoThieu);
          const chu = `Trà bánh cần đặt (${ngayNgan(this.today)}):\n`
            + ds.map(x => `- ${x.name}: ${x.qty > 0 ? 'còn ' + soDv(x) : 'hết'}${x.note ? ' (' + x.note + ')' : ''}`).join('\n');
          try{ await navigator.clipboard.writeText(chu); }catch(err){ return toast('Máy này không cho chép — chụp màn hình giúp nhé.', 'bad'); }
          return toast('Đã chép, dán vào Zalo là gửi được', 'ok');
        }
        case 'ntDel': {
          if (!this.hoiLai(el, 'Xoá thật?')) return;
          this.data.board.notices = (await API.call('notice_del', {id})).notices;
          return this.drawBoard();
        }
        case 'ntRead': {
          el.disabled = true;
          const r = await API.call('notice_read', {id});
          this.data.board.notices = r.notices;
          this.badge.notices = r.unread;
          this.drawTabs();
          return this.drawBoard();
        }
        case 'tkNew':    this.boardUi.tkNew = !this.boardUi.tkNew; return this.drawBoard();
        case 'tkNewAll': this.taskUi.tkEdit = 0; return this.drawTasks();
        case 'tkEdit':   this.taskUi.tkEdit = id; return this.drawTasks();
        case 'tkCancel':
          if (this.cur.name === 'tasks'){ this.taskUi.tkEdit = null; return this.drawTasks(); }
          this.boardUi.tkNew = false; return this.drawBoard();
        case 'tkOpen': {
          const k = el.dataset.k;
          this.boardUi.tkOpen = this.boardUi.tkOpen === k ? '' : k;
          return this.drawBoard();
        }
        case 'tkDone': {
          const k = el.dataset.k, ui = this.boardUi;
          el.disabled = true; el.textContent = 'Đang lưu…';
          try{
            this.data.board.tasks = (await API.call('task_done', {id, due: el.dataset.due,
              note: (ui.tkNote[k] || '').trim(), photo: ui.tkPhoto[k] || ''})).tasks;
          }catch(err){
            if (err.data && err.data.tasks) this.data.board.tasks = err.data.tasks;
            this.drawBoard();                 // vẽ lại để nút trở về chữ cũ
            throw err;
          }
          delete ui.tkSteps[k]; delete ui.tkPhoto[k]; delete ui.tkNote[k]; ui.tkOpen = '';
          toast('Đã ghi: xong việc ✓', 'ok');
          this.drawBoard();
          return this.badgeRefresh(true);
        }
        case 'tkUndo': {
          if (!this.hoiLai(el, 'Bỏ đánh dấu?')) return;
          this.data.board.tasks = (await API.call('task_undo', {id})).tasks;
          this.drawBoard();
          return this.badgeRefresh(true);
        }
        case 'tkDel': {
          if (!this.hoiLai(el, 'Xoá cả lịch sử?')) return;
          const r = await API.call('task_del', {id});
          toast('Đã xoá việc', 'ok');
          this.badgeRefresh(true);
          if (this.cur.name === 'tasks') return this.render();
          this.data.board.tasks = r.tasks; this.boardUi.tkOpen = '';
          return this.drawBoard();
        }
      }
    }catch(err){
      toast(err.message, 'bad');
      if (el.isConnected) el.disabled = false;
    }
  },

  async changeBarber(vid, bid){
    try{
      const r = await API.call('visit_barber', {id: vid, barber_id: bid});
      toast('Đã đổi thợ', 'ok');
      if (this.cur.name === 'card'){ this.data.card = r; this.drawCard(); }
      else this.render();
    }catch(e){ toast(e.message, 'bad'); this.render(); }
  },

  /* Cột trái (khi chia đôi) cập nhật theo: số lần cắt, huy hiệu 🎁… */
  async refreshLeft(){
    const tu = this.splitFrom();
    if (tu === 'lookup') return this.search(true);
    if (tu === 'customers'){
      try{ this.data.all = (await API.call('customers_all')).rows; this.drawCustomers(); }catch(e){}
    }
  },

  /* ---------------- nhập KiotViet ---------------- */

  /* Nhiều file (mỗi năm một file) gộp thành một lượt nhập. Hoá đơn trùng
     mã giữa các file chỉ giữ một. */
  async importFiles(files){
    files = [...files];
    const st = this.data.imp = {fileName: files.map(f => f.name).join(', '), fileCount: files.length,
                                busy: 'Đang đọc file…'};
    $('#view').innerHTML = Views.importView(st);
    try{
      const gop = {invoices: [], lines: 0, cancelled: 0, from: null, to: null, withPhone: 0};
      const daCo = new Set();
      for (const f of files){
        let r;
        try{ r = await KiotViet.parse(await f.arrayBuffer()); }
        catch(e){ throw new Error(f.name + ': ' + e.message); }
        r.invoices.forEach(h => { if (!daCo.has(h.c)){ daCo.add(h.c); gop.invoices.push(h); } });
        gop.lines += r.lines; gop.cancelled += r.cancelled;
        if (r.from && (!gop.from || r.from < gop.from)) gop.from = r.from;
        if (r.to && (!gop.to || r.to > gop.to)) gop.to = r.to;
      }
      gop.withPhone = gop.invoices.filter(h => h.p.length >= 9).length;
      st.file = gop;
      st.busy = 'Đang so với dữ liệu trong app…';
      $('#view').innerHTML = Views.importView(st);
      await this.importRun(false);
    }catch(e){
      st.busy = ''; st.err = e.message;
      $('#view').innerHTML = Views.importView(st);
    }
  },

  async importRun(commit){
    const st = this.data.imp;
    if (commit){ st.busy = 'Đang ghi…'; $('#view').innerHTML = Views.importView(st); }
    try{
      st.result = await API.call('import', {invoices: st.file.invoices, commit});
      st.busy = ''; st.err = '';
      if (commit){ toast('Đã nhập xong', 'ok'); this.services = null; this.barbers = null; }
    }catch(e){ st.busy = ''; st.err = e.message; }
    $('#view').innerHTML = Views.importView(st);
  },

  /* ---------------- trà bánh mời khách ---------------- */

  khoQ: {},          /* theo món: {bay: đang gửi, cho: chờ gửi, chay} */
  khoUi: null,

  khoMon(id){ return this.data.kho.items.find(x => x.id === id); },
  khoTron: n => Math.round(n * 100) / 100,

  /* Mọi lệnh của màn này đi nối đuôi nhau. Câu trả lời nào cũng mang cả bảng
     tồn, để chạy song song thì câu về sau có khi lại là bảng cũ hơn. */
  khoGoi(act, lay){
    const p = (this._khoHang || Promise.resolve()).then(() => API.call(act, typeof lay === 'function' ? lay() : lay));
    this._khoHang = p.catch(() => {});
    return p.then(r => { if (r.stock) this.khoNhan(r.stock); return r; }, e => {
      if (e.data && e.data.stock){ this.khoNhan(e.data.stock); if (this.cur.name === 'kho') this.khoVe(); }
      throw e;
    });
  },

  khoNhan(d){
    this.data.kho = d;
    Object.assign(this.badge, {stock: d.items.filter(khoThieu).length, stale: d.stale});
    this.drawTabs();
  },

  /* Số đang hiện = số trong sổ + thao tác đang gửi + thao tác chờ gửi. */
  khoSo(x){
    const q = this.khoQ[x.id];
    const cong = (so, t) => !t ? so : t.qty !== undefined ? t.qty : Math.max(0, this.khoTron(so + t.delta));
    return q ? cong(cong(x.qty, q.bay), q.cho) : x.qty;
  },

  khoBam(id, d){
    const x = this.khoMon(id);
    if (!x) return this.khoVe();               // máy khác vừa xoá món này
    const so = this.khoSo(x), moi = Math.max(0, this.khoTron(so + d));
    /* Món đang chờ hàng mà bấm + vượt mức lúc đặt thì thường là hàng về: hỏi về
       bao nhiêu để cộng một lần, lỡ tay cũng không mất dấu "đã đặt". */
    if (d > 0 && x.ordered && moi > x.ordered.mark) return this.khoMo({loai: 'hang', id});
    if (moi !== so) this.khoXep(id, {delta: this.khoTron(moi - so)});
  },

  /* Gõ thẳng con số vừa đếm, rời ô là lưu. Không dùng sự kiện "change": màn hình
     tự vẽ lại giữa lúc đang gõ thì ô mới không còn được tính là "có sửa". */
  khoGo(o){
    if (this._khoDangVe) return;
    const id = Number(o.dataset.id), x = this.khoMon(id), so = docSo(o.value);
    if (!x) return this.khoVeSau();
    if (so !== null && so <= 99999) return so === this.khoSo(x) ? this.khoHienSo(id) : this.khoXep(id, {qty: so});
    toast('Gõ số còn lại, vd. 2 hoặc 0,5.', 'bad');
    this.khoHienSo(id);
  },

  /* Con số đổi ngay trên màn hình; lần bấm đầu gửi luôn, bấm tiếp thì gom lại gửi sau. */
  khoXep(id, viec){
    const q = this.khoQ[id] || (this.khoQ[id] = {bay: null, cho: null, chay: false}), c = q.cho;
    q.cho = viec.qty !== undefined || !c ? viec
      : c.qty !== undefined ? {qty: Math.max(0, this.khoTron(c.qty + viec.delta))} : {delta: this.khoTron(c.delta + viec.delta)};
    this.khoUi.neo = id;
    this.khoHienSo(id);
    if (!q.chay) this.khoGui(id);
  },

  async khoGui(id){
    const q = this.khoQ[id];
    q.chay = true;
    try{
      while (q.cho && q.cho.delta !== 0){
        const r = await this.khoGoi('stock_qty', () => { q.bay = q.cho; q.cho = null; return Object.assign({id}, q.bay); });
        q.bay = null;
        if (r.arrived) toast('Số tồn tăng lên: app hiểu là hàng đã về, gỡ dấu nhắc', 'ok');
      }
    }catch(e){
      /* Không chắc đã ghi hay chưa: bỏ phần đang chờ, hỏi lại con số thật. */
      q.bay = null;
      toast(e.message, 'bad');
      setTimeout(() => this.khoLai(true), 0);
    }
    q.cho = null; q.chay = false;
    this.khoVeSau();
  },

  khoHienSo(id){
    const so = this.khoSo(this.khoMon(id));
    document.querySelectorAll(`.stq[data-id="${id}"]`).forEach(o => { o.value = soLg(so); o.closest('.stp').querySelector('[data-act=khoTru]').disabled = so <= 0; });
  },

  /* Vẽ lại khi tay đã ngơi: đang bấm − liên tục mà thay nút là mất một nhịp bấm. */
  khoVeSau(){
    clearTimeout(this._khoT);
    this._khoT = setTimeout(() => {
      if (this.cur.name !== 'kho' || !API.token) return;
      if (this._dangNhan && Date.now() - this._dangNhan < 2000) return this.khoVeSau();
      this.khoVe();
    }, 450);
  },

  /* boGo: vừa lưu xong nên bỏ chữ trong ô; bình thường thì giữ nguyên chữ đang gõ dở. */
  khoVe(boGo){
    clearTimeout(this._khoT);
    const v = $('#view'), ui = this.khoUi, y = window.scrollY, o = document.activeElement;
    const d = Object.assign({}, this.data.kho, {items: this.data.kho.items.map(x => this.khoQ[x.id] ? Object.assign({}, x, {qty: this.khoSo(x)}) : x)});
    d.items.filter(khoThieu).forEach(x => ui.giu.add(x.id));

    const ten = x => x.classList.contains('stq') ? `.stq[data-id="${x.dataset.id}"]`
      : x.form && x.form.id && x.name ? `#${x.form.id}${x.form.dataset.id ? `[data-id="${x.form.dataset.id}"]` : ''} [name="${x.name}"]` : '';
    const giu = boGo ? [] : [...v.querySelectorAll('form [name]')].map(x => [ten(x), x.value]);
    const dang = !boGo && o && v.contains(o) && o.tagName === 'INPUT' && ten(o) ? [ten(o), o.value, o.selectionStart, o.selectionEnd] : null;
    /* Món vừa bấm nằm yên dưới ngón tay dù khung Cần đặt ở trên dài ra. */
    const neo = () => ui.neo ? v.querySelector(`.khorow[data-id="${ui.neo}"]`) : null;
    const top = b => b ? b.getBoundingClientRect().top : null, y0 = top(neo());

    this._khoDangVe = true;                    // gỡ ô đang gõ ra khỏi trang cũng bắn "rời ô" — bỏ qua
    v.innerHTML = Views.kho(d, ui);
    this._khoDangVe = false;
    /* Ô đang mở không còn chỗ hiện (máy khác xoá món, hoặc vừa ghi hàng về rồi) thì coi như đã đóng. */
    if (ui.mo && !v.querySelector('.khoform, #khoTmF')) ui.mo = null;
    giu.forEach(([k, chu]) => { const x = v.querySelector(k); if (x) x.value = chu; });
    const x = dang && v.querySelector(dang[0]);
    if (x){ x.focus({preventScroll: true}); x.value = dang[1]; try{ x.setSelectionRange(dang[2], dang[3]); }catch(e){} }
    window.scrollTo(0, y);
    const y1 = top(neo());
    if (y0 !== null && y1 !== null && y0 < window.innerHeight) window.scrollBy(0, y1 - y0);
  },

  /* Mỗi lúc chỉ mở một ô. go: tên ô để con trỏ nhảy vào. */
  khoMo(mo, go){
    this.khoUi.mo = mo;
    this.khoUi.neo = mo && /^(sua|hang)$/.test(mo.loai) && mo.o !== 'tren' ? mo.id : 0;
    this.khoVe(true);
    const f = mo && document.querySelector('#view .khoform, #view #khoTmF');
    if (!f) return;
    const o = f.querySelector(`[name="${go || (mo.loai === 'hang' ? 'add' : 'name')}"]`);
    /* Mở ô sửa trên điện thoại thì đừng bật bàn phím: thường chỉ để bấm nút hay xem lịch sử. */
    if (o && (mo.loai !== 'sua' || go)){ o.focus({preventScroll: true}); if (o.value) o.select(); }
    f.scrollIntoView({block: 'nearest'});
  },

  /* Máy khác sửa thì máy này thấy sau tối đa 30 giây. Đang gõ hay đang mở ô nào thì
     thôi; bỏ yên hơn một phút thì vẫn tải (chữ gõ dở còn nguyên) và xếp lại khung Cần
     đặt cho gọn. Riêng ô Hàng về không tải: "đang ghi còn 2" phải là số người bấm đã
     thấy, máy kia vừa ghi chuyến hàng đó rồi thì máy chủ mới chặn được cộng hai lần. */
  async khoLai(ep){
    if (this.cur.name !== 'kho' || !this.data.kho || !this.khoUi || !API.token) return;
    const o = document.activeElement, mo = this.khoUi.mo, yen = Date.now() - (this._bamLuc || 0) > 60000;
    const ban = mo || (o && /^(INPUT|TEXTAREA|SELECT)$/.test(o.tagName));
    if (!ep && ((ban && !yen) || (mo && mo.loai === 'hang') || Object.values(this.khoQ).some(q => q.chay))) return;
    const cu = JSON.stringify(this.data.kho);
    try{ await this.khoGoi('stock', {}); }catch(e){ return this.khoVeSau(); }
    if (this.cur.name !== 'kho') return;
    const nghi = yen && this.khoUi.giu.size > this.data.kho.items.filter(khoThieu).length;
    if (nghi) this.khoUi.giu = new Set();
    if (ep || nghi || JSON.stringify(this.data.kho) !== cu) this.khoVeSau();
  },

  async khoLichSu(id){
    let r;
    try{ r = await API.call('stock_log', {id}); }catch(e){ return; }
    if (!this.khoUi) return;
    this.khoUi.ls = r;
    const o = $('#khoLs'), mo = this.khoUi.mo;
    if (o && mo && mo.loai === 'sua' && mo.id === id) o.innerHTML = Views.khoLichSu(this.khoMon(id), r);
  },

  async khoDat(ids, on){
    await this.khoGoi('stock_order', {ids, on});
    if (this.khoUi.mo && ids.includes(this.khoUi.mo.id)) this.khoUi.mo = null;
    this.khoUi.neo = 0;
    this.khoVe();
  },

  /* Thư mục nào đang gập thì nhớ trên máy này. */
  khoDaGap(){ try{ return JSON.parse(localStorage.getItem('memberhub.khogap')) || {}; }catch(e){ return {}; } },

  /* ---------------- phím tắt (máy tính) ---------------- */

  onKey(e){
    const dangGo = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName || '');
    if (e.key === '/' && !dangGo){
      const o = $('#q') || $('#cusQ') || $('#posQ');
      if (o){ e.preventDefault(); o.focus(); o.select(); }
      return;
    }
    if (e.key === 'Enter' && dangGo && e.target.classList.contains('stq')){ e.preventDefault(); return e.target.blur(); }
    if (e.key === 'Escape' && this.cur.name === 'card' && API.token){
      e.preventDefault();
      if (document.activeElement) document.activeElement.blur();
      this.back();
    }
  },

  /* ---------------- gõ ---------------- */

  onInput(e){
    const t = e.target;
    this._bamLuc = Date.now();
    if (t.id === 'tkNote'){ this.boardUi.tkNote[t.dataset.k] = t.value; return; }
    if (t.id === 'q'){
      this.look.q = t.value;
      const so = t.value.replace(/\D/g, '');
      clearTimeout(this._tq);
      /* Đủ 4 số là tìm luôn, không bắt bấm Enter — khách đứng chờ. */
      if (this.look.mode === 'num'){
        if (so.length === 4 || so.length >= 10) this.search();
        else if (!so){ this.look.rows = null; this.look.err = ''; this.drawResults(); }
      } else {
        this._tq = setTimeout(() => this.search(), 300);
      }
      return;
    }
    if (t.id === 'mergeQ'){
      this.ui.mergeQ = t.value; this.ui.mergeOpen = true;
      clearTimeout(this._tm);
      this._tm = setTimeout(async () => {
        const q = t.value.trim();
        let rows = null;
        if (q.replace(/\D/g, '').length >= 4 || (q.length >= 2 && /\D/.test(q))){
          try{ rows = (await API.call('search', {q})).rows; }catch(err){ rows = []; }
        }
        this.ui.mergeRows = rows;
        const box = $('#mergeRes');
        if (box) box.innerHTML = Views.mergeResults(rows, this.data.card.customer.id);
      }, 300);
      return;
    }
    if (t.id === 'bkQ'){
      const f = this.sched.form; f.q = t.value;
      clearTimeout(this._tk);
      const q = t.value.trim(), so = q.replace(/\D/g, '');
      const go = so.length === 4 || so.length >= 10 || (/[^\d\s.\-]/.test(q) && q.length >= 2);
      if (!q){ f.rows = null; f.err = ''; }
      if (!go){ const b = $('#bkRes'); if (b) b.innerHTML = Views.bkResults(f); return; }
      this._tk = setTimeout(async () => {
        try{ f.rows = (await API.call('search', {q})).rows; f.err = ''; }catch(err){ f.rows = null; f.err = err.message; }
        const b = $('#bkRes'); if (b) b.innerHTML = Views.bkResults(f);
      }, 300);
      return;
    }
    if (t.id === 'bkName' || t.id === 'bkPhone' || t.id === 'bkNote'){
      this.sched.form[{bkName: 'name', bkPhone: 'phone', bkNote: 'note'}[t.id]] = t.value;
      return;
    }
    if (t.id === 'bQ'){
      this.bills.q = t.value; this.bills.limit = 200;
      clearTimeout(this._tb);
      this._tb = setTimeout(() => this.billsReload(false), 350);
      return;
    }
    if (t.id === 'cusQ'){
      this.cus.q = t.value; this.cus.limit = 100;
      clearTimeout(this._tc);
      this._tc = setTimeout(() => this.drawCustomers(), 200);
      return;
    }
    if (t.id === 'posQ'){
      this.pos.q = t.value;
      clearTimeout(this._tp);
      const so = t.value.replace(/\D/g, '');
      if (/[^\d\s.\-]/.test(t.value)) this._tp = setTimeout(() => this.posSearch(), 300);
      else if (so.length === 4 || so.length >= 10 || !so) this.posSearch();
      return;
    }
    if (this.gc && t.closest && t.closest('.ketgc')){
      if (t.dataset.money !== undefined) this.dinhDangTien(t);
      if (t.dataset.to !== undefined){
        this.gc.to[t.dataset.to] = t.value.replace(/\D/g, '');
        const tong = Object.entries(this.gc.to).reduce((a, [v, sl]) => a + Number(v) * (Number(sl) || 0), 0);
        const tt = $(`[data-tt="${t.dataset.to}"]`);
        if (tt) tt.textContent = Number(this.gc.to[t.dataset.to]) ? '= ' + tienGon(Number(this.gc.to[t.dataset.to]) * Number(t.dataset.to)) : '';
        this.gc.dem = tong ? String(tong) : '';
        const o = $('#gcDem'); if (o) o.value = soTien(tong);
      }
      if (t.id === 'gcDem') this.gc.dem = t.value.replace(/\D/g, '');
      if (t.id === 'gcDe') this.gc.de = t.value.replace(/\D/g, '');
      if (t.id === 'gcNote') this.gc.note = t.value;
      return this.gcLive();
    }
    if (t.closest && t.closest('#ketMvForm, #ketDcForm')){
      if (t.dataset.money !== undefined) this.dinhDangTien(t);
      if (t.closest('#ketMvForm')) (this.ketUi.mv = this.ketUi.mv || {})[t.name] = t.value;
      return;
    }
    if (/^sh(Open|Count|Keep|Note)$/.test(t.id)){
      if (t.dataset.money !== undefined) this.dinhDangTien(t);
      this.shiftUi[{shOpen: 'opening', shCount: 'counted', shKeep: 'keep', shNote: 'note'}[t.id]] = t.value;
      return this.shiftLive();
    }
    if (t.closest && t.closest('#moveForm, #payAdjForm, #kpiForm, .payAdjEdit')){
      if (t.dataset.money !== undefined) this.dinhDangTien(t);
      const f = t.form;
      if (f && f.id === 'payAdjForm'){
        if (t.name === 'label') this.payGoiY(f);
        if (t.name === 'rate' || t.name === 'qty'){ delete f.dataset.goi; const o = $('#payGoiY'); if (o) o.hidden = true; }
      }
      return;
    }
    if (this.pos && t.closest && t.closest('.poswrap')){
      if (t.dataset.money !== undefined) this.dinhDangTien(t);
      if (t.dataset.pprice !== undefined){
        this.pos.lines[Number(t.dataset.pprice)].price = Number(t.value.replace(/\D/g, '')) || 0;
        /* Giá đổi thì giảm giá và thành tiền từng dòng đổi theo — vẽ lại khi
           rời ô (change), lúc đang gõ chỉ cập nhật tổng. */
      }
      if (t.dataset.pmd !== undefined) Object.assign(this.pos.lines[Number(t.dataset.pmd)], {mdisc: t.value, mdU: 0});
      if (t.dataset.pdetail !== undefined){
        /* Chọn đúng tên đã bán trước đây → điền giá lần bán gần nhất nếu ô giá còn trống. */
        const i = Number(t.dataset.pdetail), l = this.pos.lines[i];
        l.detail = t.value;
        const ds = (this.posData.product_names || {})[l.sid] || [];
        const cu = ds.find(x => x.name.toLowerCase() === t.value.trim().toLowerCase());
        if (cu && cu.price && !l.price){
          l.price = cu.price;
          const o = document.querySelector(`[data-pprice="${i}"]`);
          if (o) o.value = soTien(cu.price);
        }
      }
      if (t.dataset.streason !== undefined){
        const x = this.pos.steps[t.dataset.streason];
        if (x && x.st === 'skip') x.reason = t.value;
        document.querySelectorAll(`[data-act="stWhy"][data-id="${t.dataset.streason}"]`).forEach(b => b.classList.toggle('on', b.dataset.v === t.value));
      }
      if (t.id === 'posFb') this.pos.fb = t.value;
      const k = {posTip: 'tip', posGiven: 'given', posCashPart: 'cashPart', posMdReason: 'mdReason', posNote: 'note'}[t.id];
      if (k) this.pos[k] = t.value;
      return this.posLive();
    }
    this.bindField(t);
  },

  onChange(e){
    const t = e.target;
    if (t.id === 'kvFile' && t.files.length) return this.importFiles(t.files);
    if (t.id === 'dayPick'){ this.cur.date = t.value; return this.render(); }
    if (t.id === 'svcMonth' && t.value){ this.svcMonth = t.value; return this.render(); }
    if (t.name === 'kind' && t.closest('#stepsForm')){ this.cur.ed = this.stepsRead(); return this.render(); }
    if (t.id === 'schedDate' && t.value){ Object.assign(this.sched, {date: t.value, sel: 0, form: null, off: null}); return this.render(); }
    if (/^bk(Dur|Date|Time)$/.test(t.id) && this.sched.form){
      const f = this.sched.form;
      if (t.id === 'bkDur') f.dur = Number(t.value);
      if (t.id === 'bkDate' && t.value) f.date = t.value;
      if (t.id === 'bkTime' && t.value){ const [h, m] = t.value.split(':').map(Number); f.start = h * 60 + m; }
      f.busy = '';
      this.drawSchedPanel();
      if (t.id !== 'bkTime') this.bookSlots();
      return;
    }
    if (t.id === 'mineMonth' && t.value){ this.mine.month = t.value; return this.render(); }
    /* Đổi tháng thì vẫn đứng ở tab thợ đang xem — thường là để so hai tháng. */
    if (t.id === 'payMonth' && t.value){ this.cur.month = t.value; Object.assign(this.pay, {edit: null}); return this.render(); }
    if (t.id === 'roundStep' || t.id === 'roundMode'){
      return API.call('setting_save', {key: t.id === 'roundStep' ? 'disc_round' : 'disc_round_mode', value: t.value})
        .then(r => { this.data.round = [t.id === 'roundStep' ? Number(t.value) : this.data.round[0],
                                        t.id === 'roundMode' ? t.value : this.data.round[1]];
                     toast('Đã lưu cách làm tròn', 'ok'); this.drawTiers(); })
        .catch(e => toast(e.message, 'bad'));
    }
    if (/^b(From|To|Barber|Only|Pay|Src)$/.test(t.id)){
      const k = t.id.slice(1).toLowerCase(), b = this.bills;
      b[k] = t.value; b.limit = 200;
      if (k === 'from' || k === 'to'){ b.preset = ''; if (!t.value) return; }
      return this.billsReload(k === 'from' || k === 'to');
    }
    if (t.id === 'posPromo'){ this.pos.promo = Number(t.value); return this.drawPos(); }
    if (t.id === 'tkRepeat'){ t.form.dataset.rep = t.value; return; }
    if (t.dataset.tkstep !== undefined){
      const k = t.dataset.k, ui = this.boardUi;
      (ui.tkSteps[k] = ui.tkSteps[k] || {})[Number(t.dataset.tkstep)] = t.checked;
      return this.drawBoard();
    }
    if (t.id === 'tkPhoto' && t.files.length){
      const k = t.dataset.k;
      return this.photoShrink(t.files[0])
        .then(url => { this.boardUi.tkPhoto[k] = url; this.drawBoard(); })
        .catch(e => toast(e.message, 'bad'));
    }
    /* Đổi ngày thì khuyến mãi theo thứ và phần "Phục vụ" cũng đổi theo → vẽ lại. */
    if (t.id === 'posDate'){ this.pos.ngayBu = t.value && t.value !== this.today ? t.value : ''; return this.drawPos(); }
    if (t.dataset.gb){ this.pos.gBarber[Number(t.dataset.gb)] = Number(t.value) || 0; return this.tixTouch(); }

    if (t.dataset.vb) return this.changeBarber(Number(t.dataset.vb), Number(t.value));
    this.bindField(t);
  },

  /* Ô trong các bảng sửa nhiều dòng ghi thẳng vào mảng đang sửa — vẽ lại
     (thêm/bớt dòng) không làm mất chữ vừa gõ ở dòng khác. */
  bindField(t){
    if (t.dataset.money !== undefined) this.dinhDangTien(t);
    const val = t.type === 'checkbox' ? (t.checked ? 1 : 0) : t.value;
    if (t.dataset.pf){
      this.data.prog[t.dataset.pf] = t.dataset.pf === 'active' ? Number(val) : val;
    } else if (t.dataset.step){
      this.data.prog.steps[Number(t.dataset.step)][t.dataset.f] = val;
    } else if (t.dataset.tier){
      const row = this.data.tierEdit[Number(t.dataset.tier)];
      row[t.dataset.f] = /^min_|^disc_pct$/.test(t.dataset.f) ? Number(String(val).replace(/\D/g, '')) || 0 : val;
      if (t.dataset.f === 'disc_pct'){ const b = $('#tierPreview'); if (b) b.innerHTML = Views.tierPreview(this.data.tierEdit, this.data.round, this.data.svcRef); }
      if (/^min_/.test(t.dataset.f)){
        const dem = this.tierCounts();
        dem.forEach((n, i) => { const b = document.getElementById('tc' + i); if (b) b.textContent = n + ' khách'; });
        const kh = document.getElementById('tcNone'); if (kh) kh.textContent = dem.none;
      }
    } else if (t.dataset.bb){
      this.data.barberEdit[Number(t.dataset.bb)][t.dataset.f] = t.dataset.f === 'base_salary' ? Number(String(val).replace(/\D/g, '')) || 0 : val;
    } else if (t.dataset.grp){
      const g = this.data.svcGroups[Number(t.dataset.grp)], cu = g.code;
      g[t.dataset.f] = t.dataset.f === 'code' ? t.value.trim().toUpperCase() : t.value;
      /* Đổi mã nhóm thì dịch vụ trong nhóm đi theo. */
      if (t.dataset.f === 'code') this.data.svcEdit.forEach(x => { if (x.grp === cu) x.grp = g.code; });
    } else if (t.dataset.svc){
      const row = this.data.svcEdit[Number(t.dataset.svc)];
      row[t.dataset.f] = t.dataset.f === 'price' || t.dataset.f === 'wage' || t.dataset.f === 'duration' ? Number(String(val).replace(/\D/g, '')) || 0
        : t.dataset.f === 'comm_pct' ? Number(String(val).replace(',', '.')) || 0 : val;
    }
  },

  /* Gõ tiền thì tự chèn dấu chấm ngăn cách ngay trong ô: "2000000" thành
     "2.000.000". Con trỏ giữ đúng chỗ theo số chữ số đứng sau nó — không
     thì mỗi lần chèn dấu con trỏ nhảy về cuối, sửa số ở giữa rất khó. */
  dinhDangTien(t){
    const cu = t.value, vt = t.selectionStart == null ? cu.length : t.selectionStart;
    const sauConTro = cu.slice(vt).replace(/\D/g, '').length;
    const so = cu.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
    const moi = so ? Number(so).toLocaleString('vi-VN') : '';
    if (moi === cu) return;
    t.value = moi;
    let p = moi.length, dem = 0;
    while (p > 0 && dem < sauConTro){ p--; if (/\d/.test(moi[p])) dem++; }
    try{ t.setSelectionRange(p, p); }catch(e){}
  },

  /* ---------------- biểu mẫu ---------------- */

  async onSubmit(e){
    const f = e.target;
    e.preventDefault();
    const v = Object.fromEntries(new FormData(f).entries());
    const nut = f.querySelector('[type=submit]');
    try{
      if (f.id === 'searchForm') return this.search();
      if (nut) nut.disabled = true;

      if (f.id === 'loginForm'){
        const r = await API.call('login', {username: v.username.trim(), password: v.password.trim()});
        API.save(r.token, r.user);
        this.today = ''; this._coMe = false;
        return this.go(this.homeTab());
      }
      if (f.id === 'newCusForm'){
        try{
          const r = await API.call('customer_create', {name: v.name, phone: v.phone});
          toast('Đã thêm khách', 'ok');
          this.stack.pop();
          this.data.card = null;
          return this.push({name: 'card', id: r.id});
        }catch(err){
          if (err.code === 'exists'){
            toast(err.message + ' Mở thẻ khách đó.', '');
            this.stack.pop();
            this.data.card = null;
            return this.push({name: 'card', id: err.data.id});
          }
          throw err;
        }
      }
      if (f.id === 'posNewCus'){
        let id;
        try{ id = (await API.call('customer_create', {name: v.name, phone: v.phone})).id; toast('Đã thêm khách', 'ok'); }
        catch(err){
          if (err.code === 'offline'){
            /* Mất mạng: ghi SĐT + tên, gửi lên máy chủ tự khớp khách cũ / tạo khách mới. */
            const ph = String(v.phone || '').replace(/\D/g, '');
            if (!/^0\d{9}$/.test(ph)) throw new Error('Mất mạng nên phải nhập đủ 10 số điện thoại để khớp khách sau.');
            this.pos.newCus = false;
            this.pos.cus = {offline: true, phone: ph, name: (v.name || '').trim(), cuts: 0, tier: null, gifts: [], visits: 0, promo_used: []};
            return this.drawPos();
          }
          if (err.code !== 'exists') throw err;
          id = err.data.id; toast(err.message, '');
        }
        this.pos.newCus = false;
        return await this.posPick(id);
      }
      if (f.classList.contains('payAdjEdit')){
        this.data.payroll = await API.call('payroll_adjust_save', {id: Number(f.dataset.id), label: v.label, sign: Number(v.sign),
                                           qty: this.paySl(v.qty), rate: Number(String(v.rate).replace(/\D/g, '')),
                                           recurring: Number(v.recurring) ? 1 : 0, note: v.note || '', grp: v.grp || ''});
        this.pay.edit = null;
        toast('Đã lưu', 'ok');
        return this.payVe();
      }
      if (f.id === 'payAdjForm'){
        this.data.payroll = await API.call('payroll_adjust_add', {month: this.data.payroll.month,
                                           barber_id: Number(f.dataset.barber), label: v.label, sign: Number(v.sign),
                                           qty: this.paySl(v.qty), rate: Number(String(v.rate).replace(/\D/g, '')),
                                           recurring: Number(v.recurring) ? 1 : 0, note: v.note || '', grp: v.grp || ''});
        toast('Đã thêm ' + v.label, 'ok');
        /* Thêm mấy khoản cùng loại liền nhau: giữ mục + nhóm, con trỏ về lại Nội dung. */
        this.pay.moi = {sign: Number(v.sign), grp: v.grp || ''};
        this.payVe();
        if (window.innerWidth >= 900){ const o = document.querySelector('#payAdjForm [name=label]'); if (o) o.focus({preventScroll: true}); }
        return;
      }
      if (f.id === 'kpiForm'){
        const n = k => Number(String(v[k] || '').replace(/\D/g, '')) || 0;
        await API.call('payroll_kpi_save', {month: this.data.payroll.month, barber_id: Number(f.dataset.barber),
                                            cuts: n('cuts'), combo: n('combo'), chem: n('chem'), prod: n('prod')});
        toast('Đã lưu KPI', 'ok');
        return this.render();
      }
      if (f.id === 'offForm'){
        const p = x => { if (!x) return null; const [h, m] = x.split(':').map(Number); return h * 60 + m; };
        const r = await API.call('book_off_add', {barber_id: Number(v.barber_id), date: v.date,
                                                  start: p(v.start) ?? 0, end: p(v.end) ?? 1440, note: v.note});
        toast(r.clash ? `Đã lưu — ${r.clash} lịch hẹn rơi vào giờ nghỉ, nhớ dời / báo khách` : 'Đã lưu giờ nghỉ', r.clash ? 'bad' : 'ok');
        this.sched.off = null; this.sched.date = v.date;
        return this.render();
      }
      if (f.id === 'stepsForm'){
        const ed = this.stepsRead();
        if (ed.steps.some(x => !x.name.trim())) return toast('Bước nào cũng phải có tên (bước thừa thì bấm × để bỏ).', 'bad');
        const r = await API.call('steps_save', ed);
        this.cur.ed = r.cfg;
        if (this.posData) this.posData.steps = r.cfg;
        toast(r.cfg.on ? 'Đã lưu — quầy tải lại màn Bán hàng là thấy' : 'Đã lưu — quy trình đang TẮT', 'ok');
        return this.render();
      }
      if (f.id === 'bookSetForm'){
        await API.call('book_settings_save', {open: v.open, close: v.close, step: Number(v.step), days: Number(v.days),
          notice: Number(v.notice), noshow_block: Number(v.noshow_block), msg: v.msg, online: f.online.checked ? 1 : 0,
          closed_days: [...f.querySelectorAll('[name=cd]:checked')].map(x => Number(x.value))});
        toast('Đã lưu cài đặt đặt lịch', 'ok');
        return;
      }
      if (f.classList.contains('repForm')){
        await API.call('report_add', {visit_id: Number(f.dataset.vid) || 0, date: v.date || f.dataset.date || undefined, note: v.note});
        toast('Đã gửi báo cho chủ quán', 'ok');
        return this.render();
      }
      if (f.classList.contains('resForm')){
        await API.call('report_resolve', {id: Number(f.dataset.id), reply: v.reply});
        toast('Đã đánh dấu xử lý xong', 'ok');
        return this.render();
      }
      if (f.id === 'ccPunch') return await this.ccPunch(v.code);
      if (f.classList.contains('ccEdit')){
        await API.call('cc_save', {id: Number(f.dataset.id), user_id: Number(v.user_id || 0), date: v.date, in: v.in, out: v.out, note: v.note});
        this.ccUi.edit = null;
        toast('Đã lưu ca', 'ok');
        return this.render();
      }
      if (f.id === 'ketMvForm'){
        const loai = (this.ketUi && this.ketUi.mvKind) || 'chi', so = Number(String(v.amount).replace(/\D/g, '')) || 0;
        await API.call('cash_move_add', {kind: loai === 'rut' ? 'rut' : 'move', note: v.note || '',
                                         amount: loai === 'chi' ? -so : so});
        this.ketUi.mv = null;
        toast(loai === 'rut' ? 'Đã ghi chủ rút ' + tien(so) : 'Đã ghi', 'ok');
        return this.render();
      }
      if (f.id === 'ketDcForm'){
        const k = this.data.ket.drawer;
        await API.call('cash_adjust', {amount: Number(String(v.amount).replace(/\D/g, '')) || 0,
                                       from: k.opening_cash + k.adjust_cash, note: v.note || ''});
        this.ketUi.dc = false;
        toast('Đã chỉnh tiền đầu ca', 'ok');
        return this.render();
      }
      if (f.id === 'moveForm'){
        await API.call('cash_move_add', {date: this.data.day.date, note: v.note,
                                         amount: Number(v.sign) * (Number(String(v.amount).replace(/\D/g, '')) || 0)});
        return this.render();
      }
      if (f.dataset.promo !== undefined){
        const fd = new FormData(f);
        await API.call('promo_save', Object.assign({}, v, {id: Number(f.dataset.promo),
                                  value: Number(String(v.value).replace(/\D/g, '')), active: Number(v.active),
                                  min_total: Number(String(v.min_total || '').replace(/\D/g, '')) || 0,
                                  svc: fd.getAll('svc').map(Number), wd: fd.getAll('wd').map(Number),
                                  new_only: v.new_only ? 1 : 0, once_per: v.once_per ? 1 : 0}));
        toast('Đã lưu khuyến mãi', 'ok');
        return this.render();
      }
      if (f.id === 'khoTmF'){
        const id = Number(f.dataset.id) || 0, r = await this.khoGoi('stock_group_save', {id, name: v.name});
        return this.khoMo(id ? null : {loai: 'them', id: r.id});
      }
      if (f.id === 'khoThemF' || f.id === 'khoSuaF'){
        const id = Number(f.dataset.id), them = f.id === 'khoThemF', min = docSo(v.min), qty = them ? docSo(v.qty) : 0;
        if (qty === null) return toast('Gõ số đang còn, vd. 2 hoặc 0,5. Hết rồi thì gõ 0.', 'bad');
        if (min === null) return toast('Ô "Còn mấy là báo đặt" phải là số, vd. 2 hoặc 0,5.', 'bad');
        await this.khoGoi('stock_save', them ? {group_id: id, name: v.name, unit: v.unit, note: v.note, qty, min}
                                             : {id, group_id: Number(v.group_id), name: v.name, unit: v.unit, note: v.note, min});
        if (!them) toast('Đã lưu', 'ok');            // thêm món thì món hiện ngay phía trên, câu báo chỉ che mất nút
        return this.khoMo(them ? {loai: 'them', id, unit: v.unit, min: v.min} : null);
      }
      if (f.id === 'khoHangF'){
        const add = docSo(v.add);
        if (!add) return toast('Gõ số vừa về, vd. 3 hoặc 0,5.', 'bad');
        await this.khoGoi('stock_in', {id: Number(f.dataset.id), add, from: Number(f.dataset.from)});
        toast('Đã cộng vào tồn', 'ok');
        return this.khoMo(null);
      }
      if (f.id === 'noticeForm'){
        const r = await API.call('notice_save', Object.assign({}, v, {id: Number(f.dataset.id),
                                  pinned: v.pinned ? 1 : 0, reread: v.reread ? 1 : 0}));
        this.data.board.notices = r.notices; this.boardUi.ntEdit = null;
        toast('Đã đăng thông báo', 'ok');
        return this.drawBoard();
      }
      if (f.id === 'taskForm'){
        const fd = new FormData(f), rep = v.repeat || 'once';
        const days = rep === 'weekly' ? fd.getAll('wd').map(Number)
                   : rep === 'monthly' ? String(v.mdays || '').split(/[^\d]+/).filter(Boolean).map(Number) : [];
        await API.call('task_save', {id: Number(f.dataset.id), title: v.title, steps: v.steps, who: v.who, part: v.part,
                                     repeat: rep, days, every_n: Number(v.every_n) || 0, start_date: v.start_date, end_date: v.end_date || '',
                                     need_photo: v.need_photo ? 1 : 0, active: Number(f.dataset.id) ? (v.active ? 1 : 0) : 1});
        toast('Đã lưu việc', 'ok');
        this.badgeRefresh(true);
        if (this.cur.name === 'tasks'){ this.taskUi.tkEdit = null; return this.render(); }
        this.boardUi.tkNew = false;
        return this.render();
      }
      if (f.id === 'cusEditForm'){
        this.data.card = await API.call('customer_update', Object.assign({id: this.data.card.customer.id}, v));
        toast('Đã lưu', 'ok');
        return this.drawCard();
      }
      if (f.id === 'pwForm'){
        await API.call('change_password', v);
        toast('Đã đổi mật khẩu', 'ok');
        return this.back();
      }
      if (f.dataset.user !== undefined){
        await API.call('user_save', Object.assign({id: Number(f.dataset.user)}, v,
                                                  {active: v.active === undefined ? 1 : Number(v.active)}));
        toast('Đã lưu tài khoản', 'ok');
        return this.render();
      }
    }catch(err){
      toast(err.message, 'bad');
    }finally{
      if (nut && nut.isConnected) nut.disabled = false;
    }
  }
};

App.start();
