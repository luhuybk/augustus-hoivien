/* Nói chuyện với api/index.php.

   Mọi lệnh đều là POST JSON kèm token trong header. Token cất ở
   localStorage — máy tính bảng ở quầy mở app lên là vào thẳng, không
   bắt đăng nhập lại mỗi sáng.                                          */

const API = {
  url: 'api/index.php',
  token: null,
  user: null,

  load(){
    try{
      this.token = localStorage.getItem('memberhub.token');
      this.user  = JSON.parse(localStorage.getItem('memberhub.user') || 'null');
    }catch(e){}
    return this.token;
  },

  save(token, user){
    this.token = token; this.user = user;
    try{
      localStorage.setItem('memberhub.token', token);
      localStorage.setItem('memberhub.user', JSON.stringify(user));
    }catch(e){}
  },

  clear(){
    this.token = null; this.user = null;
    try{
      localStorage.removeItem('memberhub.token');
      localStorage.removeItem('memberhub.user');
    }catch(e){}
  },

  isOwner(){ return !!this.user && this.user.role === 'owner'; },
  isBarber(){ return !!this.user && this.user.role === 'barber'; },
  isStaff(){ return !!this.user && this.user.role === 'staff'; },
  /* Thợ & nhân viên: tài khoản riêng, không đứng quầy (không phiếu khách, không bán). */
  isPersonal(){ return this.isBarber() || this.isStaff(); },

  /* Chờ máy chủ tối đa bao lâu (ms). Wifi còn sóng mà mất internet thì yêu
     cầu treo cả phút; tính tiền chỉ đợi 15 giây rồi lưu tạm trên máy — gửi
     lại có mã phiếu nên không sinh hai hoá đơn. */
  cho: {bill_create: 15000, import: 300000, backup_now: 120000, task_done: 90000},

  /* Ném lỗi kèm câu tiếng Việt của máy chủ — chỗ gọi chỉ việc hiện ra.
     err.code / err.data giữ lại để chỗ gọi xử lý riêng vài trường hợp
     (vd. "số này đã có" thì mở luôn khách đó). */
  async call(action, data = {}){
    let res, txt, qua = false;
    const bo = new AbortController();
    const han = setTimeout(() => { qua = true; bo.abort(); }, this.cho[action] || 30000);
    try{
      res = await fetch(this.url, {
        method: 'POST', signal: bo.signal,
        headers: Object.assign({'Content-Type': 'application/json'},
          this.token ? {'Authorization': 'Bearer ' + this.token} : {}),
        /* Token gửi thêm trong thân yêu cầu, phòng máy chủ nuốt header
           Authorization (Apache + FastCGI hay bị). */
        body: JSON.stringify(Object.assign({action}, this.token ? {_t: this.token} : {}, data))
      });
      txt = await res.text();
    }catch(e){
      /* code 'offline' để màn bán hàng biết mà lưu hoá đơn lại trên máy. */
      const err = new Error(qua ? 'Mạng chậm quá, máy chủ chưa trả lời. Kiểm tra wifi, xem lại đã ghi chưa rồi hãy bấm lần nữa.'
                                : 'Không có mạng. Kiểm tra wifi rồi thử lại.');
      err.code = 'offline';
      throw err;
    }finally{ clearTimeout(han); }
    let j;
    try{ j = JSON.parse(txt); }
    catch(e){
      /* 502–504: máy chủ web đang tạm nghỉ / đang lên bản mới — như mất mạng. */
      const nghi = res.status >= 502 && res.status <= 504;
      const err = new Error(nghi ? 'Máy chủ đang tạm nghỉ (' + res.status + ') — đợi một chút rồi thử lại.' : 'Máy chủ trả về dữ liệu lạ (' + res.status + ').');
      if (nghi) err.code = 'offline';
      throw err;
    }

    /* Chỉ đăng xuất khi máy chủ nói đúng là hết phiên — 401 còn dùng cho
       "sai mật khẩu". */
    if (res.status === 401 && this.token && j.code === 'session_expired'){
      this.clear();
      if (typeof App !== 'undefined') App.render();      // về màn đăng nhập (App là const nên không nằm trong window)
    }
    if (!j.ok){
      const err = new Error(j.error || 'Có lỗi xảy ra.');
      err.code = j.code; err.data = j;
      throw err;
    }
    return j;
  }
};
