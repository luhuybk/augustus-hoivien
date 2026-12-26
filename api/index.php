<?php
/* ============================================================
   index.php — cửa duy nhất app gọi vào.

   Mọi lệnh đi bằng POST JSON: {"action":"visit_add", ...}
   và luôn trả {"ok":true, ...} hoặc {"ok":false,"error":"..."}.

   Tài khoản quầy dùng chung, nên phần lớn chỗ khó ở file này là giữ cho
   quầy làm đúng việc của quầy: tra khách, tạo hoá đơn HÔM NAY, trao quà,
   chốt ca — và không hơn thế. Quầy không sửa, không huỷ được hoá đơn; ghi
   nhầm thì bấm "Báo sai", chủ quán sửa. Tài khoản thợ chỉ xem hoá đơn của
   chính mình và báo sai (xem MH_BARBER_ACTIONS ở lib.php).
   ============================================================ */
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');

function out(array $data, int $code = 200) {
  if (class_exists('MhKho', false)) MhKho::dong(!empty($data['ok']));   // đang khoá sổ thì ghi vào / bỏ đi (lib.php)
  http_response_code($code);
  echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  exit;
}

/* Cảnh báo của PHP mà in ra giữa JSON là app không đọc được cả câu trả lời —
   chỉ ghi vào nhật ký lỗi. Lỗi thật thì cũng trả JSON kèm câu người đọc hiểu. */
ini_set('display_errors', '0');
set_exception_handler(function (Throwable $e) {
  error_log('memberhub · ' . ($GLOBALS['action'] ?? '?') . ' · ' . $e->getMessage() . ' @ ' . basename($e->getFile()) . ':' . $e->getLine());
  $ban = $e instanceof PDOException && strpos($e->getMessage(), 'locked') !== false;
  out(['ok' => false, 'code' => $ban ? 'db_busy' : 'server_error',
       'error' => $ban ? 'Máy chủ đang bận — đợi vài giây rồi bấm lại.' : 'Máy chủ gặp lỗi khi làm việc này. Bấm lại lần nữa; vẫn vậy thì báo chủ quán.'], 500);
});

require __DIR__ . '/lib.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST')
  out(['ok' => false, 'error' => 'Chỉ nhận POST.'], 405);

$raw = file_get_contents('php://input') ?: '';
if (strlen($raw) > 12 * 1024 * 1024)        // file KiotViet cả năm ~ 1MB sau khi rút gọn
  out(['ok' => false, 'error' => 'Dữ liệu gửi lên lớn quá. Chia file theo từng quý rồi nhập lần lượt.'], 413);

$req = json_decode($raw, true);
if (!is_array($req)) out(['ok' => false, 'error' => 'Dữ liệu gửi lên không đọc được.'], 400);

$action = (string)($req['action'] ?? '');
function inp(string $k, $default = null) { global $req; return $req[$k] ?? $default; }
function validDate($s): bool { return is_string($s) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $s) && strtotime($s) !== false; }

/* Ngày quầy được đụng tới: chỉ hôm nay. Chủ thì ngày nào cũng được. */
function shiftDate(array $u): string {
  $d = inp('date');
  if (mhIsOwner($u) && validDate($d) && $d <= mhToday()) return $d;
  return mhToday();
}

/* Việc tuần này (từ thứ Hai): bao nhiêu lượt đã xong, lượt nào bị bỏ. */
function taskWeek(): array {
  $nay = mhToday();
  $t2 = date('Y-m-d', strtotime($nay . ' 12:00') - (((int)date('w', strtotime($nay)) + 6) % 7) * 86400);
  $h = mhTaskHistory($t2, $nay);
  $bo = array_values(array_filter($h, function ($x) { return !$x['done'] && !$x['today']; }));
  return ['from' => $t2, 'total' => count($h), 'done' => count(array_filter($h, function ($x) { return (bool)$x['done']; })),
          'missed' => array_map(function ($x) { return ['title' => $x['title'], 'due' => $x['due'], 'who_name' => $x['who_name']]; }, $bo)];
}

/* Số liệu biểu đồ ở Tổng quan: doanh thu từng ngày 60 ngày gần nhất, tháng
   này so với cùng kỳ tháng trước, và giờ đông khách (12 tuần, chỉ hoá đơn có
   giờ — hoá đơn nhập từ KiotViet không có giờ). */
function dashCharts(string $nay): array {
  $ts = strtotime($nay . ' 12:00');
  $st = db()->prepare('SELECT visit_date d, COUNT(*) n, COALESCE(SUM(amount), 0) s FROM visits
                        WHERE void_at IS NULL AND visit_date BETWEEN ? AND ? GROUP BY visit_date');
  $st->execute([date('Y-m-d', $ts - 59 * 86400), $nay]);
  $co = [];
  foreach ($st->fetchAll() as $r) $co[$r['d']] = [(int)$r['n'], (int)$r['s']];
  $daily = [];
  for ($i = 59; $i >= 0; $i--) {
    $d = date('Y-m-d', $ts - $i * 86400);
    $daily[] = ['d' => $d, 'n' => $co[$d][0] ?? 0, 's' => $co[$d][1] ?? 0];
  }
  $tong = function (string $a, string $b): array {
    $st = db()->prepare('SELECT COUNT(*) n, COALESCE(SUM(amount), 0) s FROM visits WHERE void_at IS NULL AND visit_date BETWEEN ? AND ?');
    $st->execute([$a, $b]);
    $r = $st->fetch();
    return ['n' => (int)$r['n'], 's' => (int)$r['s'], 'from' => $a, 'to' => $b];
  };
  $dau = substr($nay, 0, 8) . '01';
  $dauTruoc = date('Y-m-01', strtotime($dau . ' -1 month'));
  $cuoiTruoc = date('Y-m-t', strtotime($dauTruoc));
  $cungNgay = min($cuoiTruoc, substr($dauTruoc, 0, 8) . substr($nay, 8, 2));
  $tuHeat = date('Y-m-d', $ts - 83 * 86400);
  $st = db()->prepare("SELECT CAST(strftime('%w', visit_date) AS INTEGER) w, CAST(substr(visit_time, 1, 2) AS INTEGER) h, COUNT(*) n
                         FROM visits WHERE void_at IS NULL AND visit_time <> '' AND visit_date BETWEEN ? AND ? GROUP BY w, h");
  $st->execute([$tuHeat, $nay]);
  return ['daily' => $daily, 'mtd' => $tong($dau, $nay), 'mtd_prev' => $tong($dauTruoc, $cungNgay),
          'prev_month' => $tong($dauTruoc, $cuoiTruoc),
          'heat' => array_map(function ($r) { return [(int)$r['w'], (int)$r['h'], (int)$r['n']]; }, $st->fetchAll()),
          'heat_from' => $tuHeat];
}

/* Tiến độ tháng của một thợ — cho tài khoản thợ tự xem. Chỉ lượt, doanh
   thu và KPI; KHÔNG có lương (chủ quán dặn). */
function barberProgress(int $bid, string $m): array {
  $p = null;
  foreach (mhPayroll($m)['rows'] as $r) if ($r['id'] === $bid) $p = $r;
  $nay = mhToday();
  $soNgay = (int)date('t', strtotime($m . '-01'));
  $ngay = $m === substr($nay, 0, 7) ? (int)substr($nay, 8, 2) : $soNgay;
  /* Cùng kỳ tháng trước (ngày 1 → cùng ngày) để thợ so với chính mình. */
  $dauTruoc = date('Y-m-01', strtotime($m . '-01 -1 month'));
  $cuoi = min(date('Y-m-t', strtotime($dauTruoc)), substr($dauTruoc, 0, 8) . sprintf('%02d', $ngay));
  $st = db()->prepare('SELECT COUNT(*) n, COALESCE(SUM(amount), 0) s FROM visits WHERE void_at IS NULL AND barber_id = ? AND visit_date BETWEEN ? AND ?');
  $st->execute([$bid, $dauTruoc, $cuoi]);
  $truoc = $st->fetch();
  $st = db()->prepare("SELECT COUNT(rating) n, AVG(rating) a FROM visits WHERE void_at IS NULL AND barber_id = ? AND visit_date LIKE ?");
  $st->execute([$bid, $m . '-%']);
  $diem = $st->fetch();
  return ['month' => $m, 'day' => $ngay, 'days' => $soNgay,
          'rating' => ['n' => (int)$diem['n'], 'avg' => $diem['n'] ? round((float)$diem['a'], 1) : null],
          'bills' => $p ? $p['bills'] : 0, 'revenue' => $p ? $p['revenue'] : 0,
          'kpi_now' => $p ? $p['kpi_now'] : ['cuts' => 0, 'combo' => 0, 'chem' => 0, 'prod' => 0],
          'kpi' => $p ? $p['kpi'] : null,
          'prev' => ['bills' => (int)$truoc['n'], 'revenue' => (int)$truoc['s'], 'to' => $cuoi]];
}

/* Quy trình phục vụ & cảm nhận khách trong khoảng ngày: mỗi bước làm /
   bỏ bao nhiêu lần (lý do gì, mời món gì), điểm trung bình theo thợ, ai
   hay bỏ bước, góp ý của khách, phiếu bị huỷ. */
function serviceReport(string $from, string $to): array {
  $st = db()->prepare("SELECT v.id, v.visit_date, v.visit_time, v.steps, v.rating, v.feedback, v.barber_id, v.customer_id,
                              c.name AS cname, b.name AS bname, u.name AS uname, v.created_by
                         FROM visits v LEFT JOIN customers c ON c.id = v.customer_id LEFT JOIN barbers b ON b.id = v.barber_id
                    LEFT JOIN users u ON u.id = v.created_by
                        WHERE v.void_at IS NULL AND v.visit_date BETWEEN ? AND ? AND v.steps <> ''
                        ORDER BY v.visit_date DESC, v.visit_time DESC, v.id DESC");
  $st->execute([$from, $to]);
  $buoc = []; $thu = []; $tho = []; $gopY = []; $dist = [0, 0, 0, 0, 0]; $n = 0; $tongDiem = 0; $soDiem = 0;
  foreach ($st->fetchAll() as $v) {
    $n++;
    $ds = json_decode($v['steps'], true) ?: [];
    $bo = 0;
    foreach ($ds as $x) {
      $k = $x['id'];
      if (!isset($buoc[$k])) $buoc[$k] = ['id' => $k, 'name' => $x['name'], 'done' => 0, 'skip' => 0, 'opts' => [], 'reasons' => []];
      if ($x['st'] === 'done') {
        $buoc[$k]['done']++;
        if ($x['opt'] !== '') $buoc[$k]['opts'][$x['opt']] = ($buoc[$k]['opts'][$x['opt']] ?? 0) + 1;
      } else {
        $buoc[$k]['skip']++; $bo++;
        $buoc[$k]['reasons'][$x['reason']] = ($buoc[$k]['reasons'][$x['reason']] ?? 0) + 1;
      }
    }
    $uk = $v['uname'] ?? '—';
    if (!isset($thu[$uk])) $thu[$uk] = ['name' => $uk, 'bills' => 0, 'skips' => 0];
    $thu[$uk]['bills']++; $thu[$uk]['skips'] += $bo;
    if ($v['rating'] !== null) {
      $d = (int)$v['rating'];
      $dist[$d - 1]++; $tongDiem += $d; $soDiem++;
      $bk = $v['bname'] ?? 'Chưa ghi thợ';
      if (!isset($tho[$bk])) $tho[$bk] = ['name' => $bk, 'n' => 0, 'sum' => 0, 'low' => 0];
      $tho[$bk]['n']++; $tho[$bk]['sum'] += $d; if ($d <= 3) $tho[$bk]['low']++;
    }
    if ($v['feedback'] !== '' && count($gopY) < 40)
      $gopY[] = ['id' => (int)$v['id'], 'date' => $v['visit_date'], 'time' => $v['visit_time'], 'rating' => $v['rating'] !== null ? (int)$v['rating'] : null,
                 'feedback' => $v['feedback'], 'customer' => $v['cname'], 'customer_id' => $v['customer_id'] !== null ? (int)$v['customer_id'] : null,
                 'barber' => $v['bname']];
  }
  $xep = function (array $a) { arsort($a); $ra = []; foreach ($a as $k => $c) $ra[] = [$k, $c]; return $ra; };
  foreach ($buoc as &$b) { $b['opts'] = $xep($b['opts']); $b['reasons'] = $xep($b['reasons']); }
  unset($b);
  $huy = array_map(function ($t) { return mhTicketRow($t, false); },
                   mhTickets("t.status = 'cancelled' AND t.open_date BETWEEN ? AND ?", [$from, $to]));
  return ['from' => $from, 'to' => $to, 'bills' => $n, 'steps' => array_values($buoc),
          'rating' => ['n' => $soDiem, 'avg' => $soDiem ? round($tongDiem / $soDiem, 2) : null, 'dist' => $dist],
          'by_barber' => array_values(array_map(function ($t) { return ['name' => $t['name'], 'n' => $t['n'], 'low' => $t['low'], 'avg' => round($t['sum'] / $t['n'], 2)]; }, $tho)),
          'by_user' => array_values($thu), 'comments' => $gopY, 'cancelled' => array_reverse($huy)];
}

/* Khuyến mãi gửi cho màn bán hàng / bảng tin — đủ để tự kiểm điều kiện. */
function promoPublic(array $p): array {
  return ['id' => $p['id'], 'name' => $p['name'], 'kind' => $p['kind'], 'value' => $p['value'],
          'start_date' => $p['start_date'], 'end_date' => $p['end_date'], 'active' => $p['active'], 'running' => $p['running'],
          'svc' => $p['svc'], 'wd' => $p['wd'], 'time_from' => $p['time_from'], 'time_to' => $p['time_to'],
          'min_total' => $p['min_total'], 'new_only' => $p['new_only'], 'once_per' => $p['once_per'],
          'cond_note' => $p['cond_note'], 'pitch' => $p['pitch']];
}

/* Khách đã dùng những khuyến mãi nào (hoá đơn chưa huỷ). */
function promosUsed(int $cid): array {
  $st = db()->prepare('SELECT DISTINCT promo_id FROM visits WHERE customer_id = ? AND promo_id IS NOT NULL AND void_at IS NULL');
  $st->execute([$cid]);
  return array_map('intval', $st->fetchAll(PDO::FETCH_COLUMN));
}

/* Thẻ khách đầy đủ — thứ quầy nhìn vào khi khách đứng trước mặt.
   Quầy thấy số đã che và 5 lượt gần nhất; chủ thấy hết. */
function customerCard(int $cid, array $u): array {
  $c = mhCustomerRow($cid);
  if (!$c) out(['ok' => false, 'error' => 'Không tìm thấy khách này.'], 404);
  $owner = mhIsOwner($u);
  $s     = mhStats($cid)[$cid];
  $tier  = mhTierOf($s['cuts'], $s['spend'], mhTiers());

  $visits = mhVisitList('v.customer_id = ?' . ($owner ? '' : ' AND v.void_at IS NULL'),
                        [$cid], $owner ? 500 : 5);
  foreach ($visits as &$v) {
    $v['can_void'] = $owner && $v['void_at'] === null;
    unset($v['customer_phone']);
  }
  unset($v);

  $ra = [
    'customer' => [
      'id' => $c['id'], 'name' => $c['name'],
      'phone' => $owner ? $c['phone'] : mhMask($c['phone']),
      'note' => $c['note'], 'kv_code' => $c['kv_code'], 'created_at' => (int)$c['created_at'],
    ],
    'bday'    => mhBdayState($c, $tier['tier'], isset(mhBdayGivenThisYear()[$cid])),
    'stats'   => $s,
    'tier'    => $tier,
    'rewards' => mhCustomerRewards($cid),
    'promo_used' => promosUsed($cid),
    'visits'  => $visits,
    /* Thợ quen, và thợ của lượt gần nhất — quầy chọn sẵn thợ đó khi ghi
       lượt mới, vì khách quen phần lớn cắt lại đúng người cũ. */
    'barbers' => mhCustomerBarbers($cid),
    'last_barber_id' => (function () use ($cid) {
      $st = db()->prepare('SELECT barber_id FROM visits WHERE customer_id = ? AND void_at IS NULL
                             AND barber_id IS NOT NULL ORDER BY visit_date DESC, id DESC LIMIT 1');
      $st->execute([$cid]);
      $b = $st->fetchColumn();
      return $b === false ? null : (int)$b;
    })(),
  ];
  if ($owner) {
    $st = db()->prepare('SELECT g.year, g.gift, g.given_at, u.name AS by_name FROM birthday_given g
                      LEFT JOIN users u ON u.id = g.given_by WHERE g.customer_id = ? ORDER BY g.year DESC');
    $st->execute([$cid]);
    $ra['bday_given'] = array_map(function ($g) {
      return ['year' => (int)$g['year'], 'gift' => $g['gift'], 'given_at' => (int)$g['given_at'], 'by' => $g['by_name']];
    }, $st->fetchAll());
    $st = db()->prepare('SELECT phone FROM customer_aliases WHERE customer_id = ? ORDER BY created_at');
    $st->execute([$cid]);
    $ra['aliases'] = $st->fetchAll(PDO::FETCH_COLUMN);
    $st = db()->prepare('SELECT g.*, p.name AS program, u.name AS by_name FROM rewards_given g
                           JOIN programs p ON p.id = g.program_id
                      LEFT JOIN users u ON u.id = g.given_by
                          WHERE g.customer_id = ? ORDER BY g.given_at DESC');
    $st->execute([$cid]);
    $ra['given'] = array_map(function ($g) {
      return ['id' => (int)$g['id'], 'program' => $g['program'], 'gift' => $g['gift'],
              'at_count' => (int)$g['at_count'], 'given_at' => (int)$g['given_at'], 'by' => $g['by_name']];
    }, $st->fetchAll());
  }
  return $ra;
}

/* Quà còn nợ của một khách, dạng khoá "program|seq" → phần quà. */
function pendingKeys(int $cid): array {
  $ra = [];
  foreach (mhCustomerRewards($cid) as $p)
    foreach ($p['pending'] as $e) $ra[$p['program_id'] . '|' . $e['seq']] = $e + ['program' => $p['name']];
  return $ra;
}

/* Tính cho TẤT CẢ khách một lượt: số lượt, hạng, số quà còn nợ.
   Vài nghìn khách vẫn chỉ là vài câu SQL gộp nhóm. */
function allCustomers(): array {
  $tiers = mhTiers();
  $stats = mhStats();
  $given = mhGiven();
  $progs = mhPrograms();
  $counts = [];
  foreach ($progs as $p) $counts[$p['id']] = mhProgramCounts($p);

  $flag = [];
  foreach (db()->query("SELECT customer_id, COUNT(*) n FROM visits
                         WHERE void_at IS NULL AND flags LIKE '%NO_INVOICE%' GROUP BY customer_id")->fetchAll() as $r)
    $flag[(int)$r['customer_id']] = (int)$r['n'];

  $tho = mhMainBarbers();
  $sn  = mhBdayGivenThisYear();
  $ra = [];
  foreach (db()->query('SELECT * FROM customers ORDER BY name')->fetchAll() as $c) {
    $cid = (int)$c['id'];
    $s = $stats[$cid] ?? ['visits' => 0, 'spend' => 0, 'cuts' => 0, 'last' => null];
    $t = mhTierOf($s['cuts'], $s['spend'], $tiers)['tier'];
    $pend = [];
    foreach ($progs as $p) {
      $st = mhRewardState($p, $counts[$p['id']][$cid] ?? 0, $given[$cid][$p['id']] ?? []);
      foreach ($st['pending'] as $e) $pend[] = $e['gift'];
    }
    $bd = mhBdayState($c, $t, isset($sn[$cid]));
    if ($bd['pending']) $pend[] = '🎂 ' . $bd['gift'];
    $ra[] = ['id' => $cid, 'name' => $c['name'], 'phone' => $c['phone'],
             'visits' => $s['visits'], 'cuts' => $s['cuts'], 'spend' => $s['spend'], 'last' => $s['last'],
             'tier_id' => $t ? $t['id'] : null, 'pending' => $pend, 'flagged' => $flag[$cid] ?? 0,
             'barber_id' => $tho[$cid] ?? null,
             'birthday' => $bd['birthday'], 'bday_eligible' => $bd['eligible'], 'bday_given' => $bd['given'],
             'created_at' => (int)$c['created_at']];
  }
  return $ra;
}

switch ($action) {

/* ===== đăng nhập ===== */

case 'login': {
  $user = mb_strtolower(trim((string)inp('username', '')));
  $pass = mhPass((string)inp('password', ''));
  if ($user === '' || $pass === '') out(['ok' => false, 'error' => 'Nhập tên đăng nhập và mật khẩu.'], 400);

  $left = mhXinThu($user);
  if ($left > 0) out(['ok' => false, 'error' => 'Sai nhiều lần quá. Thử lại sau ' . ceil($left / 60) . ' phút.'], 429);

  $st = db()->prepare('SELECT * FROM users WHERE username = ?');
  $st->execute([$user]);
  $u = $st->fetch();
  /* Nói rõ hỏng ở đâu. Quán vài người, tên đăng nhập ai cũng biết; còn
     chặn dò thì đã có khoá 5 phút lo. */
  if (!$u) out(['ok' => false, 'error' => 'Không có tài khoản "' . $user . '".'], 401);
  if ((int)$u['active'] !== 1) out(['ok' => false, 'error' => 'Tài khoản này đang bị tắt. Nhờ chủ quán bật lại.'], 401);
  if (!mhVerifyPass($pass, $u['pass_hash'])) out(['ok' => false, 'error' => 'Sai mật khẩu.'], 401);

  /* Đúng mật khẩu. Trong lúc dò, chủ có thể vừa đổi mật khẩu hay tắt tài khoản này và đã đá mọi
     máy đang mở: khoá sổ rồi xem lại lần cuối, không thì máy này lọt vào sau. */
  db()->beginTransaction();
  $st = db()->prepare('SELECT pass_hash, active FROM users WHERE id = ?');
  $st->execute([(int)$u['id']]);
  $nay = $st->fetch();
  if (!$nay || (int)$nay['active'] !== 1 || $nay['pass_hash'] !== $u['pass_hash'])
    out(['ok' => false, 'error' => 'Tài khoản này vừa được đổi. Đăng nhập lại nhé.'], 401);
  mhClearLoginFails($user);
  $token = mhNewSession((int)$u['id']);
  mhAudit((int)$u['id'], 'login');
  out(['ok' => true, 'token' => $token,
       'user' => ['id' => (int)$u['id'], 'name' => $u['name'], 'role' => $u['role']]]);
}

case 'logout': {
  $u = mhRequireUser();
  db()->prepare('DELETE FROM sessions WHERE token_hash = ?')->execute([$u['token_hash']]);
  out(['ok' => true]);
}

case 'me': {
  $u = mhRequireUser();
  out(['ok' => true, 'user' => ['id' => $u['id'], 'name' => $u['name'], 'role' => $u['role'], 'barber_id' => $u['barber_id']],
       'shop' => MH_SHOP_NAME, 'kinds' => MH_KINDS, 'undo_minutes' => MH_UNDO_MINUTES,
       'today' => mhToday(), 'tier_disc' => mhTierDiscOn()]);
}

case 'shop': {
  out(['ok' => true, 'shop' => MH_SHOP_NAME]);
}

/* Tài khoản quầy dùng chung nên không tự đổi mật khẩu — đổi xong những
   người khác cùng ca không vào được. Chủ quán đổi giúp ở mục Tài khoản. */
case 'change_password': {
  $u = mhRequireOwner();
  $cu  = mhPass((string)inp('old_password', ''));
  $moi = mhPass((string)inp('new_password', ''));
  /* Cùng trần với lúc đăng nhập: ai cầm được máy chủ quán đang mở sẵn cũng không dò tiếp được */
  $left = mhXinThu((string)$u['username']);
  if ($left > 0) out(['ok' => false, 'error' => 'Sai nhiều lần quá. Thử lại sau ' . ceil($left / 60) . ' phút.'], 429);
  if (!mhVerifyPass($cu, $u['pass_hash'])) out(['ok' => false, 'error' => 'Mật khẩu hiện tại không đúng.'], 401);
  mhClearLoginFails((string)$u['username']);
  if (mb_strlen($moi) < MH_MIN_PASSWORD) out(['ok' => false, 'error' => 'Mật khẩu mới phải từ ' . MH_MIN_PASSWORD . ' ký tự.'], 400);
  db()->prepare('UPDATE users SET pass_hash = ? WHERE id = ?')->execute([mhMakePass($moi), $u['id']]);
  db()->prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?')->execute([$u['id'], $u['token_hash']]);
  mhAudit($u['id'], 'change_password');
  out(['ok' => true]);
}

/* ===== tra cứu ở quầy ===== */

/* Gõ 4 số cuối → mọi khách có đuôi số đó (đã có sẵn 22 cặp trùng trong
   tệp khách 2025, nên luôn phải trả về danh sách để chọn). Gõ nhiều số
   hơn thì tìm theo đoạn số; gõ chữ thì tìm theo tên, không dấu. */
case 'search': {
  $u = mhRequireUser();
  $q = trim((string)inp('q', ''));
  $digits = preg_replace('/\D/', '', $q);

  if ($digits !== '' && $digits === preg_replace('/[\s.\-]/', '', $q)) {
    if (strlen($digits) < 4) out(['ok' => false, 'error' => 'Gõ ít nhất 4 số.'], 400);
    /* Quầy chỉ tra được bằng đúng 4 số cuối hoặc đủ cả số. Cho tìm đoạn số
       giữa thì thử vài lần là đoán ra được mấy số đang bị che (077***7489). */
    if (!mhIsOwner($u) && strlen($digits) !== 4) {
      $digits = mhPhone($digits);
      if (strlen($digits) < 10) out(['ok' => false, 'error' => 'Gõ 4 số cuối, hoặc đủ cả số điện thoại.'], 400);
      $st = db()->prepare('SELECT * FROM customers WHERE phone = ?
                            OR id IN (SELECT customer_id FROM customer_aliases WHERE phone = ?)');
      $st->execute([$digits, $digits]);
    } elseif (strlen($digits) === 4) {
      /* Cả khách có số CŨ mang đuôi này — khách đổi số hay đọc nhầm số cũ. */
      $st = db()->prepare('SELECT * FROM customers WHERE last4 = ?
                            OR id IN (SELECT customer_id FROM customer_aliases WHERE last4 = ?)
                          ORDER BY name LIMIT 30');
      $st->execute([$digits, $digits]);
    } else {
      $st = db()->prepare('SELECT * FROM customers WHERE phone LIKE ?
                            OR id IN (SELECT customer_id FROM customer_aliases WHERE phone LIKE ?)
                          ORDER BY name LIMIT 30');
      $st->execute(['%' . mhPhone($digits) . '%', '%' . mhPhone($digits) . '%']);
    }
    $rows = $st->fetchAll();
  } else {
    $f = mhFold($q);
    if (mb_strlen($f) < 2) out(['ok' => false, 'error' => 'Gõ 4 số cuối điện thoại, hoặc ít nhất 2 chữ của tên.'], 400);
    $rows = [];
    foreach (db()->query('SELECT * FROM customers ORDER BY name')->fetchAll() as $c)
      if (str_contains(mhFold((string)$c['name']), $f)) { $rows[] = $c; if (count($rows) >= 30) break; }
  }

  $tiers = mhTiers();
  $ra = [];
  foreach ($rows as $c) {
    $cid = (int)$c['id'];
    $s = mhStats($cid)[$cid];
    $t = mhTierOf($s['cuts'], $s['spend'], $tiers)['tier'];
    $pending = 0;
    foreach (mhCustomerRewards($cid) as $p) $pending += count($p['pending']);
    if (mhBdayState($c, $t, isset(mhBdayGivenThisYear()[$cid]))['pending']) $pending++;
    $ra[] = ['id' => $cid, 'name' => $c['name'],
             'phone' => mhIsOwner($u) ? $c['phone'] : mhMask($c['phone']),
             'cuts' => $s['cuts'], 'last' => $s['last'], 'tier' => $t, 'pending' => $pending];
  }
  out(['ok' => true, 'rows' => $ra]);
}

case 'customer_get': {
  $u = mhRequireUser();
  out(['ok' => true] + customerCard((int)inp('id', 0), $u));
}

case 'customer_create': {
  $u = mhRequireUser();
  $name  = trim((string)inp('name', ''));
  $phone = mhPhone((string)inp('phone', ''));
  if ($name === '') out(['ok' => false, 'error' => 'Nhập tên khách.'], 400);
  if (!preg_match('/^0\d{9}$/', $phone))
    out(['ok' => false, 'error' => 'Số điện thoại phải đủ 10 số, bắt đầu bằng 0.'], 400);

  db()->beginTransaction();
  if ($c = mhFindByPhone($phone))
    out(['ok' => false, 'code' => 'exists', 'id' => (int)$c['id'],
         'error' => 'Số này đã có trong danh sách: ' . ($c['name'] ?: 'chưa có tên') . '.'], 409);

  $c = mhEnsureCustomer($phone, $name, $u['id']);
  mhAudit($u['id'], 'customer_create', $name . ' · ' . mhMask($phone));
  out(['ok' => true, 'id' => $c['id']]);
}

case 'customer_update': {
  $u = mhRequireOwner();
  $id    = (int)inp('id', 0);
  $name  = trim((string)inp('name', ''));
  $phone = mhPhone((string)inp('phone', ''));
  $note  = trim((string)inp('note', ''));
  $pdo = db();
  $pdo->beginTransaction();
  $c = mhCustomerRow($id);
  if (!$c) out(['ok' => false, 'error' => 'Không tìm thấy khách.'], 404);
  if (strlen($phone) < 9) out(['ok' => false, 'error' => 'Số điện thoại chưa đúng.'], 400);
  $khac = mhFindByPhone($phone);
  if ($khac && $khac['id'] !== $id)
    out(['ok' => false, 'error' => 'Số này đang thuộc về khách "' . $khac['name']
         . '". Nếu là cùng một người thì dùng "Gộp khách trùng".'], 409);
  /* Đổi số: giữ số cũ làm số phụ — hoá đơn KiotViet cũ mang số cũ vẫn về
     đúng người, và khách đọc số cũ ở quầy vẫn tra ra. */
  if ($c['phone'] !== $phone) {
    mhAddAlias($c['phone'], $id);
    $pdo->prepare('DELETE FROM customer_aliases WHERE phone = ?')->execute([$phone]);
  }
  $pdo->prepare('UPDATE customers SET name = ?, phone = ?, last4 = ?, note = ? WHERE id = ?')
      ->execute([$name, $phone, substr($phone, -4), $note, $id]);
  if (inp('bd_day') !== null) {
    [$bd, $by] = mhParseBday(inp('bd_day'), inp('bd_month'), inp('bd_year'));
    $pdo->prepare('UPDATE customers SET birthday = ?, birth_year = ? WHERE id = ?')->execute([$bd, $by, $id]);
  }
  mhAudit($u['id'], 'customer_update', "#$id " . $c['name'] . ($c['phone'] !== $phone ? ' · đổi số' : ''));
  out(['ok' => true] + customerCard($id, $u));
}

/* ===== bán hàng ===== */

/* Những gì màn Bán hàng cần, gọi một lần: dịch vụ, thợ, khuyến mãi đang
   chạy. Quầy không cần biết tiền công của thợ. */
case 'pos_init': {
  $u = mhRequireUser();
  $owner = mhIsOwner($u);
  $svc = array_map(function ($s) use ($owner) {
    if (!$owner) unset($s['wage'], $s['comm_pct'], $s['kv_codes']);
    return $s;
  }, mhServices(!$owner));
  out(['ok' => true, 'services' => $svc,
       'barbers' => array_map(function ($b) { return ['id' => $b['id'], 'name' => $b['name']]; }, mhBarbers(true)),
       'promos' => array_map('promoPublic', mhPromos(true)),
       'groups' => mhGroups(), 'round' => mhRoundCfg(), 'today' => mhToday(), 'tier_disc' => mhTierDiscOn(),
       'product_names' => mhProductNames(), 'steps' => mhStepsCfg(), 'mdisc_quick' => mhMdiscQuick(),
       /* Lịch hẹn hôm nay chưa xong — hiện đầu màn bán hàng, bấm "Khách đến"
          là điền sẵn khách, thợ, dịch vụ. */
       'bookings' => (function () use ($owner) {
         $st = db()->prepare("SELECT * FROM bookings WHERE book_date = ? AND status IN ('booked', 'arrived') ORDER BY start_min");
         $st->execute([mhToday()]);
         return array_map(function ($b) use ($owner) { return mhBookRow($b, $owner || $b['source'] === 'online'); }, $st->fetchAll());
       })()]);
}

/* Tạo hoá đơn. Giá, giảm giá đều tính lại ở máy chủ từ bảng dịch vụ —
   quầy chỉ gửi "dịch vụ nào, mấy cái"; tiền gửi lên chỉ để đối chiếu. */
case 'bill_create': {
  $u = mhRequireUser();
  $owner = mhIsOwner($u);
  $ref = preg_match('/^[A-Za-z0-9_-]{8,40}$/', (string)inp('client_ref', '')) ? (string)inp('client_ref') : null;
  /* Khoá sổ từ đây tới lúc trả lời: hai máy cùng tính tiền một khách (hay một
     hoá đơn gửi hai lần sát nhau) thì cái sau đợi rồi thấy cái trước — không
     thì khách bị tính hai lần, khuyến mãi "mỗi khách một lần" dùng được hai. */
  $pdo = db();
  $pdo->beginTransaction();
  if ($ref !== null) mhBillLap($ref, $u);
  /* Hoá đơn quầy lưu trên máy lúc mất mạng, có mạng lại mới gửi: ngày giờ
     là lúc bấm thanh toán (offline_at), không phải lúc gửi — nhưng chỉ nhận
     trong 36 tiếng, quá nữa thì chủ ghi bù. Hoá đơn mang cờ OFFLINE. */
  $offAt = (int)inp('offline_at', 0);
  if ($offAt) {
    if ($ref === null) out(['ok' => false, 'error' => 'Hoá đơn lưu lúc mất mạng thiếu mã — nhập lại tay.'], 400);
    if ($offAt > time() + 300 || $offAt < time() - 36 * 3600)
      out(['ok' => false, 'error' => 'Hoá đơn lưu lúc mất mạng đã quá 36 tiếng (hoặc giờ máy quầy sai) — nhờ chủ quán ghi bù.'], 400);
  }
  $cid = (int)inp('customer_id', 0) ?: null;
  $c = null;
  if ($cid && !($c = mhCustomerRow($cid))) out(['ok' => false, 'error' => 'Không tìm thấy khách.'], 404);
  /* Mất mạng nên quầy không tra được khách — chỉ ghi SĐT + tên. Gửi lên thì
     tìm khách theo số (chưa có thì tạo). Lúc tính tiền chưa biết hạng nên
     hoá đơn này KHÔNG giảm theo hạng (đúng số tiền khách đã trả). */
  $traSau = false;
  if (!$cid && $offAt && trim((string)inp('customer_phone', '')) !== '') {
    $ph = mhPhone((string)inp('customer_phone', ''));
    if (!preg_match('/^0\d{9}$/', $ph)) out(['ok' => false, 'error' => 'Số điện thoại khách không đủ 10 số.'], 400);
    $c = mhCustomerRow(mhEnsureCustomer($ph, mb_substr(trim((string)inp('customer_name', '')), 0, 80), $u['id'])['id']);
    $cid = (int)$c['id'];
    $traSau = true;
  }

  $items = inp('items', []);
  if (!is_array($items) || !$items) out(['ok' => false, 'error' => 'Chọn ít nhất một dịch vụ.'], 400);
  if (count($items) > 30) out(['ok' => false, 'error' => 'Hoá đơn dài quá.'], 400);

  /* Ngày luôn là hôm nay theo máy chủ. Chỉ chủ được ghi bù ngày cũ. */
  $date = $offAt ? mhToday($offAt) : mhToday();
  if ($owner && validDate(inp('date')) && inp('date') <= mhToday()) $date = inp('date');

  $sv = [];
  foreach (mhServices(false) as $s) $sv[$s['id']] = $s;
  $lines = []; $coCat = false;
  foreach ($items as $it) {
    $s = $sv[(int)($it['service_id'] ?? 0)] ?? null;
    if (!$s || (!$s['active'] && !$owner)) out(['ok' => false, 'error' => 'Có dịch vụ không còn trong danh sách. Tải lại trang.'], 400);
    $qty = max(1, min(99, (int)($it['qty'] ?? 1)));
    $unit = $s['price'];
    /* Giá 0 = sản phẩm, giá theo món nên quầy tự nhập. Có trần để một lần
       gõ thừa ba số 0 không đẩy khách lên hạng Đen. */
    if ($unit === 0) {
      $unit = (int)($it['price'] ?? 0);
      if ($unit < 1000 || $unit > 10000000)
        out(['ok' => false, 'error' => 'Nhập giá cho "' . $s['name'] . '" (từ 1.000đ đến 10 triệu).'], 400);
    }
    /* Giảm thêm bằng tay trên cả dòng — ai cũng giảm được nhưng phải ghi lý
       do, và hoá đơn mang dấu ⚠ cho chủ soát lúc chốt ca. */
    $md = max(0, (int)($it['mdisc'] ?? 0));
    if ($md > $unit * $qty)
      out(['ok' => false, 'error' => 'Giảm thêm cho "' . $s['name'] . '" lớn hơn giá món.'], 400);
    /* Dòng sản phẩm ("Sản phẩm A – 12%") phải ghi tên món cụ thể — để biết
       đã bán gì, đối chiếu kho. */
    $dt = mb_substr(trim(preg_replace('/\s+/u', ' ', (string)($it['detail'] ?? ''))), 0, 80);
    if ($s['kind'] === 'product' && $dt === '')
      out(['ok' => false, 'error' => 'Ghi tên sản phẩm cho dòng "' . $s['name'] . '".'], 400);
    /* Bạn đi cùng: tính chung hoá đơn của khách chính, có thể thợ khác làm. */
    $guest = max(0, min(9, (int)($it['guest'] ?? 0)));
    $gb = $guest ? ((int)($it['barber_id'] ?? 0) ?: null) : null;
    if ($gb !== null && !in_array($gb, array_column(mhBarbers(), 'id'), true))
      out(['ok' => false, 'error' => 'Thợ của người đi cùng không còn trong danh sách. Tải lại trang.'], 400);
    /* "Không giảm": món này giữ nguyên giá, bỏ qua giảm theo hạng / khuyến mãi. */
    $lines[] = ['svc' => $s, 'qty' => $qty, 'unit' => $unit, 'mdisc' => $md, 'nodisc' => !$md && !empty($it['nodisc']),
                'detail' => $dt, 'guest' => $guest, 'barber_id' => $gb];
    if ($s['kind'] === 'cut' && !$guest) $coCat = true;
  }

  /* Quy trình phục vụ: hoá đơn có dịch vụ (không chỉ mua sản phẩm) phải
     đánh dấu đủ các bước — đã làm, hoặc không làm kèm lý do. Hoá đơn lưu
     lúc mất mạng và chủ ghi bù ngày cũ thì thiếu bước vẫn cho qua. */
  $buoc = [[], null, ''];
  $qt = mhStepsCfg();
  if ($qt['on'] && $qt['steps'] && array_filter($lines, function ($l) { return $l['svc']['kind'] !== 'product'; })) {
    $buoc = mhStepsCheck($qt, inp('steps'), inp('rating'), (string)inp('feedback', ''), !$offAt && !($owner && $date < mhToday()));
    if (is_string($buoc)) out(['ok' => false, 'code' => 'steps', 'error' => $buoc . ' (Không thấy mục "Phục vụ" thì tải lại trang.)'], 400);
  }

  /* Thợ: quầy bắt buộc chọn khi quán đã khai thợ — lương tính theo đây. */
  $bid = (int)inp('barber_id', 0) ?: null;
  if ($bid !== null && !in_array($bid, array_column(mhBarbers(), 'id'), true))
    out(['ok' => false, 'error' => 'Thợ này không còn trong danh sách. Tải lại trang.'], 400);
  if ($bid === null && mhBarbers(true) && !$owner)
    out(['ok' => false, 'error' => 'Chọn thợ cho hoá đơn này.'], 400);

  /* Giảm theo hạng: hạng TRƯỚC hoá đơn này. */
  $tierPct = 0; $tierName = '';
  if ($c && !$traSau) {
    $stt = mhStats($cid)[$cid];
    $t = mhTierOf($stt['cuts'], $stt['spend'], mhTiers())['tier'];
    if ($t && mhTierDiscOn()) { $tierPct = $t['disc_pct']; $tierName = $t['name']; }
  }
  $promo = null;
  if ($pid = (int)inp('promo_id', 0)) {
    foreach (mhPromos(true) as $p) if ($p['id'] === $pid) $promo = $p;
    if (!$promo) out(['ok' => false, 'error' => 'Khuyến mãi này đã hết hạn hoặc bị tắt. Tải lại trang.'], 400);
    $chan = mhPromoBlock($promo, [
      'date' => $date, 'min' => $offAt ? (int)date('G', $offAt) * 60 + (int)date('i', $offAt) : ($date === mhToday() ? mhNowMin() : null),
      'subtotal' => array_sum(array_map(function ($l) { return $l['unit'] * $l['qty']; }, $lines)),
      'cid' => $cid, 'visits' => $c ? mhStats($cid)[$cid]['visits'] : 0,
      'used' => $c && in_array($promo['id'], promosUsed($cid), true),
      'svc' => array_map(function ($l) { return (int)$l['svc']['id']; }, array_filter($lines, function ($l) { return !$l['mdisc'] && !$l['nodisc']; }))]);
    if ($chan !== '') out(['ok' => false, 'code' => 'price_changed', 'error' => 'Khuyến mãi "' . $promo['name'] . '" không áp được: ' . $chan . '.'], 409);
  }
  $q = mhQuote($lines, $tierPct, $tierName, $promo);
  $lyDo = mb_substr(trim((string)inp('mdisc_reason', '')), 0, 200);
  if ($q['mdisc'] > 0 && mb_strlen($lyDo) < 3)
    out(['ok' => false, 'error' => 'Ghi lý do giảm thêm (vd: "uốn khuyến mãi tháng 10", "khách quen chủ dặn").'], 400);
  if ($q['mdisc'] === 0) $lyDo = '';
  $ghiChuGiam = trim($q['note'] . ($q['mdisc'] ? ($q['note'] ? ' · ' : '') . 'Giảm thêm: ' . $lyDo : ''));

  $expect = inp('expect_total');
  if ($expect !== null && (int)$expect !== $q['total'])
    out(['ok' => false, 'code' => 'price_changed', 'quote' => $q,
         'error' => 'Tổng tiền máy chủ tính ra ' . number_format($q['total'], 0, ',', '.') . 'đ, khác số trên màn hình. '
                  . 'Có thể giá hoặc hạng khách vừa đổi — tải lại trang rồi làm lại.'], 409);

  $tip = max(0, min(5000000, (int)inp('tip', 0)));
  $cash = max(0, (int)inp('pay_cash', 0));
  $ck   = max(0, (int)inp('pay_transfer', 0));
  if ($cash + $ck !== $q['total'] + $tip)
    out(['ok' => false, 'error' => 'Tiền mặt + chuyển khoản phải bằng ' . number_format($q['total'] + $tip, 0, ',', '.') . 'đ.'], 400);

  /* Một người không cắt tóc hai lần một ngày — chặn bấm hai lần cho chắc,
     hay cộng thêm lượt cho khách quen sớm có quà. Thật sự có lần hai thì
     chủ ghi. */
  if ($c && $coCat && !$owner) {
    $st = db()->prepare("SELECT v.visit_time FROM visits v
                          WHERE v.customer_id = ? AND v.visit_date = ? AND v.void_at IS NULL AND v.client_ref IS NOT ?
                            AND EXISTS (SELECT 1 FROM visit_items i WHERE i.visit_id = v.id AND i.kind = 'cut' AND i.guest = 0)
                          LIMIT 1");
    $st->execute([$cid, $date, $ref ?? '']);
    $gio = $st->fetchColumn();
    if ($gio !== false)
      out(['ok' => false, 'error' => 'Khách này đã có hoá đơn cắt tóc hôm nay'
           . ($gio ? ' lúc ' . $gio : '') . '. Nếu thật sự cắt lần hai, nhờ chủ quán ghi thêm.'], 409);
  }

  $truoc = $c ? pendingKeys($cid) : [];
  $st = $pdo->prepare('INSERT INTO visits (customer_id, visit_date, visit_time, amount, subtotal, discount, disc_note, tip,
                                     pay_cash, pay_transfer, mdisc, mdisc_note, source, note, barber_id, created_at, created_by, client_ref, promo_id,
                                     steps, rating, feedback)
                 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  $st->execute([$cid, $date, $offAt ? date('H:i', $offAt) : ($date === mhToday() ? date('H:i') : ''), $q['total'], $q['subtotal'], $q['discount'],
                $ghiChuGiam, $tip, $cash, $ck, $q['mdisc'], $lyDo, $owner ? 'owner' : 'counter',
                mb_substr(trim((string)inp('note', '')), 0, 300), $bid, time(), $u['id'], $ref,
                $promo && $q['promo_used'] ? $promo['id'] : null,
                $buoc[0] ? json_encode($buoc[0], JSON_UNESCAPED_UNICODE) : '', $buoc[1], $buoc[2]]);
  $vid = (int)$pdo->lastInsertId();
  /* Chủ ghi bù hoá đơn ngày cũ: tiền đó không nằm trong két đang mở. */
  if ($date < mhToday() && !$offAt) $pdo->exec("UPDATE visits SET close_id = 0 WHERE id = $vid");
  $ins = $pdo->prepare('INSERT INTO visit_items (visit_id, service_id, name, kind, qty, price, list_price, disc, mdisc, detail, guest, barber_id)
                         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
  foreach ($lines as $i => $l)
    $ins->execute([$vid, $l['svc']['id'], $l['svc']['name'], $l['svc']['kind'], $l['qty'],
                   $q['lines'][$i]['net'], $l['unit'], $q['lines'][$i]['disc'], $q['lines'][$i]['mdisc'], $l['detail'],
                   $l['guest'], $l['barber_id'] !== null && $l['barber_id'] !== $bid ? $l['barber_id'] : null]);
  if ($ref !== null) mhTicketPaid($ref, $vid, $u['id']);
  if ($offAt) mhAddFlag($vid, 'OFFLINE');

  if ($bk = (int)inp('booking_id', 0))
    db()->prepare("UPDATE bookings SET status = 'done', visit_id = ?, updated_at = ? WHERE id = ? AND status IN ('booked', 'arrived')")
        ->execute([$vid, time(), $bk]);
  $moi = $c ? array_values(array_diff_key(pendingKeys($cid), $truoc)) : [];
  mhAudit($u['id'], 'bill_create', "#$vid " . ($c ? "khách #$cid" : 'khách lẻ') . ' · '
          . implode(', ', array_map(function ($l) { return ($l['guest'] ? '[bạn ' . $l['guest'] . '] ' : '') . $l['svc']['name'] . ($l['detail'] !== '' ? ' (' . $l['detail'] . ')' : '')
                                                         . ($l['qty'] > 1 ? ' x' . $l['qty'] : ''); }, $lines))
          . ' · ' . $q['total'] . ($tip ? " + tip $tip" : '') . ' · TM ' . $cash . ' / CK ' . $ck
          . ($q['mdisc'] ? ' · ⚠ giảm tay ' . $q['mdisc'] . ' (' . $lyDo . ')' : '')
          . ($offAt ? ' · 📴 lưu lúc mất mạng ' . date('d/m H:i', $offAt) . ($traSau ? ', khách ghi theo SĐT (chưa giảm hạng)' : '') : ''));
  $bill = mhVisitList('v.id = ?', [$vid], 1)[0];
  if (!$owner) $bill['customer_phone'] = mhMask((string)$bill['customer_phone']);
  $choQua = 0;
  if ($c) {
    $choQua = count(pendingKeys($cid));
    $stt = mhStats($cid)[$cid];
    if (mhBdayState($c, mhTierOf($stt['cuts'], $stt['spend'], mhTiers())['tier'], isset(mhBdayGivenThisYear()[$cid]))['pending']) $choQua++;
  }
  out(['ok' => true, 'bill' => $bill, 'new_rewards' => $moi, 'pending' => $choQua]);
}

/* ===== phiếu khách đang trong tiệm (nhiều hoá đơn cùng lúc) ===== */

/* Phiếu đang mở — mọi máy quầy / chủ cùng thấy. Phiếu mở từ hôm trước
   mà quên chưa tính tiền vẫn hiện (kèm ngày) để quầy xử lý. */
case 'tickets': {
  $u = mhRequireUser();
  $nh = db()->query('SELECT shift_name, who, at FROM drawer_opens WHERE close_id IS NULL ORDER BY at DESC LIMIT 1')->fetch();
  $rows = array_map('mhTicketRow', mhTickets("t.status = 'open'", []));
  /* Phiếu mở ở máy chủ quán mang số đầy đủ của khách — quầy lấy về thì che.
     Khách mới gõ lúc mất mạng thì để nguyên, còn dùng để tạo thẻ. */
  if (!mhIsOwner($u)) foreach ($rows as &$r)
    if (!empty($r['state']->cus->phone) && empty($r['state']->cus->offline))
      $r['state']->cus->phone = mhMask((string)$r['state']->cus->phone);
  unset($r);
  out(['ok' => true, 'rows' => $rows, 'now' => time(), 'today' => mhToday(),
       'ket' => $nh ? ['shift_name' => $nh['shift_name'], 'who' => $nh['who'], 'at' => (int)$nh['at']] : null]);
}

/* Lưu phiếu: máy quầy gửi nguyên trạng hoá đơn đang lập. Phiếu đã tính tiền
   / đã huỷ (ở máy khác) thì báo 'closed' để máy này bỏ phiếu đó đi. */
case 'ticket_save': {
  $u = mhRequireUser();
  $ref = (string)inp('ref', '');
  if (!preg_match('/^[A-Za-z0-9_-]{8,40}$/', $ref)) out(['ok' => false, 'error' => 'Mã phiếu không hợp lệ.'], 400);
  $state = inp('state', []);
  if (!is_array($state)) out(['ok' => false, 'error' => 'Phiếu không hợp lệ.'], 400);
  $json = json_encode(json_decode($raw)->state ?? new stdClass(), JSON_UNESCAPED_UNICODE);   // đọc lại từ bản gốc: {} rỗng phải giữ là {}, xem mhTicketRow
  if (strlen($json) > 40000) out(['ok' => false, 'error' => 'Phiếu dài quá.'], 400);
  $m = inp('meta', []); $m = is_array($m) ? $m : [];
  $cid = (int)($m['customer_id'] ?? 0) ?: null;
  db()->beginTransaction();
  if ($cid && !mhCustomerRow($cid)) $cid = null;
  $bid = (int)($m['barber_id'] ?? 0) ?: null;
  $nhan = mb_substr(trim((string)($m['label'] ?? '')), 0, 80);
  $tom = mb_substr(trim((string)($m['summary'] ?? '')), 0, 200);
  $tong = max(0, min(100000000, (int)($m['total'] ?? 0)));
  $st = db()->prepare('SELECT * FROM tickets WHERE ref = ?'); $st->execute([$ref]);
  $cu = $st->fetch();
  if ($cu && $cu['status'] !== 'open')
    out(['ok' => false, 'code' => 'closed', 'status' => $cu['status'],
         'error' => $cu['status'] === 'paid' ? 'Phiếu này đã tính tiền ở máy khác.' : 'Phiếu này đã bị huỷ ở máy khác.'], 409);
  $now = time();
  if ($cu) {
    db()->prepare('UPDATE tickets SET state = ?, rev = rev + 1, updated_at = ?, updated_by = ?, customer_id = ?, barber_id = ?,
                                      label = ?, summary = ?, total = ? WHERE id = ?')
        ->execute([$json, $now, $u['id'], $cid, $bid, $nhan, $tom, $tong, $cu['id']]);
    $rev = (int)$cu['rev'] + 1; $mo = (int)$cu['opened_at'];
  } else {
    /* Giờ mở phiếu lấy theo máy quầy (phiếu mở lúc mất mạng gửi lên sau)
       nhưng không cho lệch quá 12 tiếng. */
    $mo = (int)inp('opened_at', 0);
    if ($mo < $now - 12 * 3600 || $mo > $now + 300) $mo = $now;
    db()->prepare('INSERT INTO tickets (ref, open_date, opened_at, opened_by, updated_at, updated_by, customer_id, barber_id,
                                        label, summary, total, state) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
        ->execute([$ref, mhToday($mo), $mo, $u['id'], $now, $u['id'], $cid, $bid, $nhan, $tom, $tong, $json]);
    $rev = 1;
  }
  out(['ok' => true, 'rev' => $rev, 'opened_at' => $mo]);
}

/* Huỷ phiếu (khách bỏ về, mở nhầm). Phiếu đã có món thì phải ghi lý do —
   chủ xem lại trong Sổ ngày, tránh thu tiền rồi xoá phiếu. */
case 'ticket_cancel': {
  $u = mhRequireUser();
  $ref = (string)inp('ref', '');
  db()->beginTransaction();                 // máy khác đang tính tiền phiếu này thì đợi, đừng huỷ đè lên
  $st = db()->prepare('SELECT * FROM tickets WHERE ref = ?'); $st->execute([$ref]);
  $t = $st->fetch();
  if (!$t || $t['status'] !== 'open') out(['ok' => true]);
  $ly = mb_substr(trim(preg_replace('/\s+/u', ' ', (string)inp('reason', ''))), 0, 200);
  $state = json_decode($t['state'], true) ?: [];
  if (!empty($state['lines']) && mb_strlen($ly) < 3)
    out(['ok' => false, 'error' => 'Phiếu đã có dịch vụ — ghi lý do huỷ (vd. "khách đổi ý về", "mở nhầm").'], 400);
  db()->prepare("UPDATE tickets SET status = 'cancelled', closed_at = ?, closed_by = ?, cancel_note = ? WHERE id = ?")
      ->execute([time(), $u['id'], $ly, $t['id']]);
  mhAudit($u['id'], 'ticket_cancel', ($t['label'] ?: 'phiếu') . ($t['summary'] !== '' ? ' · ' . $t['summary'] : '')
          . ($t['total'] ? ' · ' . $t['total'] : '') . ($ly !== '' ? ' · lý do: ' . $ly : ''));
  out(['ok' => true]);
}

/* Thiết lập quy trình phục vụ. */
case 'steps_save': {
  $u = mhRequireOwner();
  $ds = inp('steps', []);
  if (!is_array($ds) || count($ds) > 12) out(['ok' => false, 'error' => 'Tối đa 12 bước.'], 400);
  $dong = function ($v, int $n) {
    $a = is_array($v) ? $v : preg_split('/\r?\n/', (string)$v);
    $a = array_values(array_unique(array_filter(array_map(function ($x) { return mb_substr(trim((string)$x), 0, 60); }, $a), 'strlen')));
    return array_slice($a, 0, $n);
  };
  $ra = []; $ids = []; $coDiem = false;
  foreach ($ds as $x) {
    $ten = mb_substr(trim((string)($x['name'] ?? '')), 0, 60);
    if ($ten === '') continue;
    $kind = in_array($x['kind'] ?? '', MH_STEP_KINDS, true) ? $x['kind'] : 'check';
    if ($kind === 'rating') { if ($coDiem) out(['ok' => false, 'error' => 'Chỉ một bước hỏi khách chấm điểm.'], 400); $coDiem = true; }
    $id = preg_match('/^[a-z0-9]{1,12}$/', (string)($x['id'] ?? '')) ? $x['id'] : '';
    while ($id === '' || isset($ids[$id])) $id = 's' . substr(bin2hex(random_bytes(4)), 0, 6);
    $ids[$id] = 1;
    $ra[] = ['id' => $id, 'name' => $ten, 'kind' => $kind, 'opts' => $kind === 'check' ? $dong($x['opts'] ?? [], 8) : [],
             'reasons' => $dong($x['reasons'] ?? [], 8), 'hint' => mb_substr(trim((string)($x['hint'] ?? '')), 0, 160)];
  }
  $cfg = ['on' => inp('on') ? 1 : 0, 'steps' => $ra];
  db()->prepare('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      ->execute(['svc_steps', json_encode($cfg, JSON_UNESCAPED_UNICODE)]);
  mhAudit($u['id'], 'steps_save', ($cfg['on'] ? 'bật' : 'tắt') . ' · ' . implode(', ', array_column($ra, 'name')));
  out(['ok' => true, 'cfg' => $cfg]);
}

/* Báo cáo quy trình & cảm nhận khách trong khoảng ngày. */
case 'steps_report': {
  mhRequireOwner();
  $m = preg_match('/^\d{4}-\d{2}$/', (string)inp('month', '')) ? inp('month') : substr(mhToday(), 0, 7);
  out(['ok' => true] + serviceReport($m . '-01', date('Y-m-t', strtotime($m . '-01'))) + ['month' => $m, 'cfg' => mhStepsCfg()]);
}

/* Huỷ lượt: quầy chỉ huỷ được lượt chính mình vừa ghi, trong vài phút.
   Không xoá — đánh dấu huỷ, ghi ai huỷ và vì sao. */
case 'visit_void': {
  $u = mhRequireOwner();
  $id = (int)inp('id', 0);
  $reason = trim((string)inp('reason', ''));
  db()->beginTransaction();
  $st = db()->prepare('SELECT * FROM visits WHERE id = ?');
  $st->execute([$id]);
  $v = $st->fetch();
  if (!$v) out(['ok' => false, 'error' => 'Không tìm thấy hoá đơn này.'], 404);
  if ($v['void_at'] !== null) out(['ok' => false, 'error' => 'Hoá đơn này đã huỷ rồi.'], 409);
  if ($reason === '') out(['ok' => false, 'error' => 'Ghi lý do huỷ.'], 400);
  db()->prepare('UPDATE visits SET void_at = ?, void_by = ?, void_reason = ? WHERE id = ?')
      ->execute([time(), $u['id'], $reason, $id]);
  mhAudit($u['id'], 'visit_void', "#$id khách #" . ($v['customer_id'] ?? 'lẻ') . ' · ' . $reason);
  out(['ok' => true] + ($v['customer_id'] !== null ? customerCard((int)$v['customer_id'], $u) : []));
}

/* Đổi thợ của một hoá đơn đã tạo (chọn nhầm) — chỉ chủ quán. */
case 'visit_barber': {
  $u = mhRequireOwner();
  $id  = (int)inp('id', 0);
  $bid = (int)inp('barber_id', 0) ?: null;
  db()->beginTransaction();
  $st = db()->prepare('SELECT * FROM visits WHERE id = ?');
  $st->execute([$id]);
  $v = $st->fetch();
  if (!$v || $v['void_at'] !== null) out(['ok' => false, 'error' => 'Không tìm thấy hoá đơn này.'], 404);
  if ($bid !== null && !in_array($bid, array_column(mhBarbers(), 'id'), true))
    out(['ok' => false, 'error' => 'Không có thợ này.'], 400);
  db()->prepare('UPDATE visits SET barber_id = ? WHERE id = ?')->execute([$bid, $id]);
  mhAudit($u['id'], 'visit_barber', "#$id → thợ #" . ($bid ?? 0));
  out(['ok' => true] + ($v['customer_id'] !== null ? customerCard((int)$v['customer_id'], $u) : []));
}

/* Báo sai một hoá đơn (nhầm thợ, nhầm món, giảm bậy…) hoặc báo thiếu hoá
   đơn (không có visit_id). Quầy và thợ dùng; chủ xử lý ở màn Hoá đơn. */
case 'report_add': {
  $u = mhRequireUser();
  $note = mb_substr(trim((string)inp('note', '')), 0, 300);
  if (mb_strlen($note) < 3) out(['ok' => false, 'error' => 'Ghi rõ sai ở đâu (vd: "không phải em cắt", "thiếu 1 hoá đơn cắt 14h").'], 400);
  $vid = (int)inp('visit_id', 0) ?: null;
  if ($vid) {
    $st = db()->prepare('SELECT * FROM visits WHERE id = ?'); $st->execute([$vid]);
    $v = $st->fetch();
    if (!$v) out(['ok' => false, 'error' => 'Không tìm thấy hoá đơn này.'], 404);
    /* Thợ chỉ báo được hoá đơn của mình, hoặc hoá đơn chưa ghi thợ (để nhận). */
    $co = db()->prepare('SELECT 1 FROM visit_items WHERE visit_id = ? AND barber_id = ?'); $co->execute([$vid, (int)$u['barber_id']]);
    if ($u['role'] === 'barber' && $v['barber_id'] !== null && (int)$v['barber_id'] !== $u['barber_id'] && !$co->fetchColumn())
      out(['ok' => false, 'error' => 'Hoá đơn này không phải của bạn.'], 403);
    $date = $v['visit_date'];
  } else {
    $date = validDate(inp('date')) ? inp('date') : mhToday();
    if ($date > mhToday() || $date < date('Y-m-d', strtotime('-45 days')))
      out(['ok' => false, 'error' => 'Chỉ báo được cho 45 ngày gần đây.'], 400);
  }
  $st = db()->prepare("SELECT COUNT(*) FROM bill_reports WHERE created_by = ? AND created_at > ?");
  $st->execute([$u['id'], time() - 3600]);
  if ((int)$st->fetchColumn() >= 30) out(['ok' => false, 'error' => 'Báo nhiều quá — đợi một lát.'], 429);
  db()->prepare('INSERT INTO bill_reports (visit_id, report_date, note, created_at, created_by) VALUES (?,?,?,?,?)')
      ->execute([$vid, $date, $note, time(), $u['id']]);
  mhAudit($u['id'], 'report_add', ($vid ? "HĐ #$vid" : "thiếu HĐ $date") . ' · ' . $note);
  out(['ok' => true]);
}

case 'report_resolve': {
  $u = mhRequireOwner();
  $id = (int)inp('id', 0);
  $reply = mb_substr(trim((string)inp('reply', '')), 0, 300);
  $mo = inp('reopen') ? 1 : 0;
  $st = db()->prepare('SELECT * FROM bill_reports WHERE id = ?'); $st->execute([$id]);
  if (!$st->fetch()) out(['ok' => false, 'error' => 'Không tìm thấy.'], 404);
  if ($mo) db()->prepare("UPDATE bill_reports SET status = 'open', resolved_at = NULL, resolved_by = NULL WHERE id = ?")->execute([$id]);
  else db()->prepare("UPDATE bill_reports SET status = 'done', reply = ?, resolved_at = ?, resolved_by = ? WHERE id = ?")
           ->execute([$reply, time(), $u['id'], $id]);
  mhAudit($u['id'], 'report_resolve', "#$id" . ($mo ? ' mở lại' : ' · ' . $reply));
  out(['ok' => true]);
}

/* Tài khoản thợ: hoá đơn của chính mình theo tháng, đếm theo món — để tự
   soát có bị xuất thiếu, nhầm thợ không. Kèm hoá đơn chưa ghi thợ trong
   tháng để nhận, và những lần mình đã báo. */
case 'my_bills': {
  $u = mhRequireUser();
  if ($u['role'] !== 'barber' || !$u['barber_id'])
    out(['ok' => false, 'error' => 'Tài khoản này chưa gắn với thợ nào — nhờ chủ quán gắn ở Thiết lập → Tài khoản.'], 403);
  $m = (string)inp('month', substr(mhToday(), 0, 7));
  if (!preg_match('/^\d{4}-\d{2}$/', $m) || $m > substr(mhToday(), 0, 7)) $m = substr(mhToday(), 0, 7);
  $tu = $m . '-01'; $den = date('Y-m-t', strtotime($tu));
  $che = function (array $ds) {
    foreach ($ds as &$v) {
      $v['customer_phone'] = mhMask((string)$v['customer_phone']);
      $v['can_void'] = false;
      unset($v['created_by'], $v['void_by']);
    }
    return $ds;
  };
  $rows = $che(mhVisitList('(v.barber_id = ? OR EXISTS (SELECT 1 FROM visit_items x WHERE x.visit_id = v.id AND x.barber_id = ?))
                            AND v.visit_date BETWEEN ? AND ?', [$u['barber_id'], $u['barber_id'], $tu, $den], 3000));
  $chua = $che(mhVisitList("v.barber_id IS NULL AND v.void_at IS NULL AND v.source <> 'import' AND v.visit_date BETWEEN ? AND ?",
                           [$tu, $den], 300));
  $st = db()->prepare('SELECT r.*, u.name AS by_name, ru.name AS res_name FROM bill_reports r
                         LEFT JOIN users u ON u.id = r.created_by LEFT JOIN users ru ON ru.id = r.resolved_by
                        WHERE r.created_by = ? AND r.report_date BETWEEN ? AND ? ORDER BY r.id DESC');
  $st->execute([$u['id'], $tu, $den]);
  $b = array_values(array_filter(mhBarbers(), function ($x) use ($u) { return $x['id'] === $u['barber_id']; }))[0] ?? null;
  out(['ok' => true, 'month' => $m, 'barber' => $b ? $b['name'] : '', 'barber_id' => $u['barber_id'], 'rows' => $rows, 'unassigned' => $chua,
       'progress' => barberProgress($u['barber_id'], $m),
       'reports' => array_map('mhReportRow', $st->fetchAll())]);
}

case 'customer_merge': {
  $u = mhRequireOwner();
  $into = (int)inp('into', 0);
  $from = (int)inp('from', 0);
  $pdo = db();
  $pdo->beginTransaction();
  $a = mhCustomerRow($into); $b = mhCustomerRow($from);
  if (!$a || !$b) out(['ok' => false, 'error' => 'Không tìm thấy khách.'], 404);
  if ($into === $from) out(['ok' => false, 'error' => 'Không gộp một khách với chính họ.'], 400);
  /* Thẻ sắp bỏ đang có phiếu ở quầy: gộp xong thì phiếu đó trỏ vào thẻ không
     còn, lúc tính tiền báo "Không tìm thấy khách". */
  $st = db()->prepare("SELECT 1 FROM tickets WHERE customer_id = ? AND status = 'open'"); $st->execute([$from]);
  if ($st->fetchColumn())
    out(['ok' => false, 'error' => 'Khách "' . ($b['name'] ?: $b['phone']) . '" đang có phiếu mở ở Bán hàng — tính tiền hoặc huỷ phiếu đó rồi gộp.'], 409);

  $pdo->prepare('UPDATE visits SET customer_id = ? WHERE customer_id = ?')->execute([$into, $from]);
  /* Lịch hẹn, phiếu cũ và quà sinh nhật đã trao cũng theo về thẻ giữ lại —
     thiếu cái cuối là một người nhận quà sinh nhật hai lần trong năm. */
  $pdo->prepare('UPDATE bookings SET customer_id = ? WHERE customer_id = ?')->execute([$into, $from]);
  $pdo->prepare('UPDATE tickets SET customer_id = ? WHERE customer_id = ?')->execute([$into, $from]);
  $pdo->prepare('INSERT OR IGNORE INTO birthday_given (customer_id, year, gift, given_at, given_by)
                 SELECT ?, year, gift, given_at, given_by FROM birthday_given WHERE customer_id = ?')->execute([$into, $from]);
  if ($a['birthday'] === '' && $b['birthday'] !== '')
    $pdo->prepare('UPDATE customers SET birthday = ?, birth_year = ? WHERE id = ?')->execute([$b['birthday'], $b['birth_year'], $into]);
  elseif ($a['birthday'] === $b['birthday'] && $a['birth_year'] === null && $b['birth_year'] !== null)
    $pdo->prepare('UPDATE customers SET birth_year = ? WHERE id = ?')->execute([$b['birth_year'], $into]);

  /* Quà đã trao: hai người cùng đã nhận quà mốc 3 thì sau khi gộp là hai
     phần quà — đánh số lại theo thứ tự thời gian đã trao, để không mất
     dòng nào và cũng không trao lại phần đã trao. */
  $st = $pdo->prepare('SELECT * FROM rewards_given WHERE customer_id IN (?,?) ORDER BY program_id, given_at, id');
  $st->execute([$into, $from]);
  $qua = $st->fetchAll();
  $pdo->prepare('DELETE FROM rewards_given WHERE customer_id IN (?,?)')->execute([$into, $from]);
  $ins = $pdo->prepare('INSERT INTO rewards_given (customer_id, program_id, seq, gift, at_count, given_at, given_by)
                        VALUES (?,?,?,?,?,?,?)');
  $dem = [];
  foreach ($qua as $g) {
    $p = (int)$g['program_id'];
    $dem[$p] = ($dem[$p] ?? -1) + 1;
    $ins->execute([$into, $p, $dem[$p], $g['gift'], $g['at_count'], $g['given_at'], $g['given_by']]);
  }

  $pdo->prepare('UPDATE customer_aliases SET customer_id = ? WHERE customer_id = ?')->execute([$into, $from]);
  $ghi = trim($a['note'] . ($b['note'] !== '' ? "\n" . $b['note'] : '') . "\nĐã gộp từ " . ($b['name'] ?: '(chưa tên)') . ' · ' . $b['phone'] . ' · ' . date('d/m/Y'));
  $pdo->prepare('UPDATE customers SET note = ?, kv_code = COALESCE(kv_code, ?),
                                      name = CASE WHEN name = \'\' THEN ? ELSE name END WHERE id = ?')
      ->execute([$ghi, $b['kv_code'], $b['name'], $into]);
  $pdo->prepare('DELETE FROM customers WHERE id = ?')->execute([$from]);
  mhAddAlias($b['phone'], $into);
  mhAudit($u['id'], 'customer_merge', '#' . $from . ' ' . $b['name'] . ' (' . $b['phone'] . ') → #' . $into . ' ' . $a['name']);
  out(['ok' => true] + customerCard($into, $u));
}

/* Bỏ một số phụ (lỡ gộp nhầm số của người khác vào). */
case 'alias_del': {
  $u = mhRequireOwner();
  $phone = mhPhone((string)inp('phone', ''));
  db()->beginTransaction();
  $st = db()->prepare('SELECT customer_id FROM customer_aliases WHERE phone = ?');
  $st->execute([$phone]);
  $cid = (int)$st->fetchColumn();
  if (!$cid) out(['ok' => false, 'error' => 'Không có số phụ này.'], 404);
  db()->prepare('DELETE FROM customer_aliases WHERE phone = ?')->execute([$phone]);
  mhAudit($u['id'], 'alias_del', "khách #$cid · " . $phone);
  out(['ok' => true] + customerCard($cid, $u));
}

/* ===== thợ cắt ===== */

case 'barbers': {
  $u = mhRequireUser();
  if (!mhIsOwner($u))
    out(['ok' => true, 'rows' => array_map(function ($b) { return ['id' => $b['id'], 'name' => $b['name'], 'active' => 1]; }, mhBarbers(true))]);
  /* Chủ xem kèm số liệu từng thợ: tổng lượt, số khách, và số khách coi
     thợ đó là thợ chính (khách quen — từ 3 lượt trở lên). */
  $rows = mhBarbers();
  $tk = [];
  foreach (db()->query('SELECT barber_id, COUNT(*) n, COUNT(DISTINCT customer_id) k, MAX(visit_date) last
                          FROM visits WHERE void_at IS NULL AND barber_id IS NOT NULL GROUP BY barber_id')->fetchAll() as $r)
    $tk[(int)$r['barber_id']] = $r;
  $quen = [];
  $st = mhStats();
  foreach (mhMainBarbers() as $cid => $bid)
    if (($st[$cid]['visits'] ?? 0) >= 3) $quen[$bid] = ($quen[$bid] ?? 0) + 1;
  foreach ($rows as &$b) {
    $b['visits'] = (int)($tk[$b['id']]['n'] ?? 0);
    $b['customers'] = (int)($tk[$b['id']]['k'] ?? 0);
    $b['last'] = $tk[$b['id']]['last'] ?? null;
    $b['loyal'] = $quen[$b['id']] ?? 0;
  }
  unset($b);
  out(['ok' => true, 'rows' => $rows]);
}

case 'barbers_save': {
  $u = mhRequireOwner();
  $rows = inp('rows', []);
  if (!is_array($rows)) out(['ok' => false, 'error' => 'Dữ liệu không đúng.'], 400);
  $pdo = db();
  $pdo->beginTransaction();
  $up  = $pdo->prepare('UPDATE barbers SET name = ?, kv_name = ?, active = ?, sort = ?, base_salary = ? WHERE id = ?');
  $ins = $pdo->prepare('INSERT INTO barbers (name, kv_name, active, sort, base_salary, created_at) VALUES (?,?,?,?,?,?)');
  foreach (array_values($rows) as $i => $r) {
    $ten = trim((string)($r['name'] ?? ''));
    if ($ten === '') out(['ok' => false, 'error' => 'Thợ thứ ' . ($i + 1) . ' chưa có tên.'], 400);
    $kv = mhCleanKvName((string)($r['kv_name'] ?? ''));
    $luong = max(0, (int)($r['base_salary'] ?? 0));
    if (!empty($r['id'])) $up->execute([$ten, $kv, !empty($r['active']) ? 1 : 0, $i + 1, $luong, (int)$r['id']]);
    else $ins->execute([$ten, $kv, !empty($r['active']) ? 1 : 0, $i + 1, $luong, time()]);
  }
  $pdo->commit();
  mhAudit($u['id'], 'barbers_save', count($rows) . ' thợ');
  out(['ok' => true]);
}

/* ===== sinh nhật ===== */

/* Quầy ghi ngày sinh khi khách chưa có — hỏi ngay tại quầy. Đã có rồi thì
   chỉ chủ sửa được: không thì đổi ngày sinh sang tháng này là "có quà". */
case 'customer_birthday': {
  $u = mhRequireUser();
  $id = (int)inp('id', 0);
  db()->beginTransaction();
  $c = mhCustomerRow($id);
  if (!$c) out(['ok' => false, 'error' => 'Không tìm thấy khách.'], 404);
  if (!mhIsOwner($u) && $c['birthday'] !== '')
    out(['ok' => false, 'error' => 'Khách đã có ngày sinh — muốn sửa thì nhờ chủ quán.'], 403);
  [$bd, $by] = mhParseBday(inp('day'), inp('month'), inp('year'));
  if ($bd === '' && !mhIsOwner($u)) out(['ok' => false, 'error' => 'Chọn ngày và tháng sinh.'], 400);
  db()->prepare('UPDATE customers SET birthday = ?, birth_year = ? WHERE id = ?')->execute([$bd, $by, $id]);
  mhAudit($u['id'], 'customer_birthday', "#$id " . $c['name'] . ' · ' . ($bd ?: 'xoá') . ($by ? "-$by" : ''));
  out(['ok' => true] + customerCard($id, $u));
}

case 'birthday_give': {
  $u = mhRequireUser();
  $cid = (int)inp('customer_id', 0);
  db()->beginTransaction();
  $c = mhCustomerRow($cid);
  if (!$c) out(['ok' => false, 'error' => 'Không tìm thấy khách.'], 404);
  $s = mhStats($cid)[$cid];
  $bd = mhBdayState($c, mhTierOf($s['cuts'], $s['spend'], mhTiers())['tier'], isset(mhBdayGivenThisYear()[$cid]));
  if (!$bd['pending']) out(['ok' => false, 'error' => 'Quà sinh nhật không còn chờ trao (đã trao năm nay, hoặc chưa tới tháng sinh nhật).'], 409);
  db()->prepare('INSERT OR IGNORE INTO birthday_given (customer_id, year, gift, given_at, given_by) VALUES (?,?,?,?,?)')
      ->execute([$cid, (int)date('Y'), $bd['gift'], time(), $u['id']]);
  mhAudit($u['id'], 'birthday_give', "khách #$cid · " . $bd['gift']);
  out(['ok' => true] + customerCard($cid, $u));
}

case 'birthday_ungive': {
  $u = mhRequireOwner();
  $cid = (int)inp('customer_id', 0);
  $nam = (int)inp('year', 0);
  db()->prepare('DELETE FROM birthday_given WHERE customer_id = ? AND year = ?')->execute([$cid, $nam]);
  mhAudit($u['id'], 'birthday_ungive', "khách #$cid · $nam");
  out(['ok' => true] + customerCard($cid, $u));
}

/* ===== trao quà ===== */

case 'reward_give': {
  $u = mhRequireUser();
  $cid = (int)inp('customer_id', 0);
  $pid = (int)inp('program_id', 0);
  $seq = (int)inp('seq', -1);
  db()->beginTransaction();
  $pending = pendingKeys($cid);
  $e = $pending["$pid|$seq"] ?? null;
  if (!$e) out(['ok' => false, 'error' => 'Phần quà này không còn chờ trao (có thể đã có người bấm rồi).'], 409);
  db()->prepare('INSERT OR IGNORE INTO rewards_given (customer_id, program_id, seq, gift, at_count, given_at, given_by)
                 VALUES (?,?,?,?,?,?,?)')
      ->execute([$cid, $pid, $seq, $e['gift'], $e['total'], time(), $u['id']]);
  mhAudit($u['id'], 'reward_give', "khách #$cid · " . $e['program'] . ' · ' . $e['gift']);
  out(['ok' => true] + customerCard($cid, $u));
}

case 'reward_ungive': {
  $u = mhRequireOwner();
  $id = (int)inp('id', 0);
  db()->beginTransaction();
  $st = db()->prepare('SELECT * FROM rewards_given WHERE id = ?');
  $st->execute([$id]);
  $g = $st->fetch();
  if (!$g) out(['ok' => false, 'error' => 'Không tìm thấy.'], 404);
  db()->prepare('DELETE FROM rewards_given WHERE id = ?')->execute([$id]);
  mhAudit($u['id'], 'reward_ungive', 'khách #' . $g['customer_id'] . ' · ' . $g['gift']);
  out(['ok' => true] + customerCard((int)$g['customer_id'], $u));
}

/* ===== trong ngày ===== */

/* Sổ hoá đơn: tra lại mọi hoá đơn theo khoảng ngày — tìm theo mã, tên /
   số điện thoại khách, tên món; lọc theo thợ, cách trả, có giảm tay… */
case 'bills': {
  mhRequireOwner();
  $from = validDate(inp('from')) ? inp('from') : mhToday();
  $to   = validDate(inp('to')) ? inp('to') : $from;
  if ($to < $from) [$from, $to] = [$to, $from];
  $w = ['v.visit_date BETWEEN ? AND ?']; $a = [$from, $to];

  $q = trim((string)inp('q', ''));
  $so = preg_replace('/\D/', '', $q);
  if ($q === '') {
  } elseif (preg_match('/^AG0*(\d+)$/i', $q, $m)) {
    $w[] = 'v.id = ?'; $a[] = (int)$m[1];
  } elseif (preg_match('/^HD[\w.]+$/i', $q)) {
    $w[] = 'v.kv_invoice LIKE ?'; $a[] = '%' . $q . '%';
  } elseif ($so !== '' && $so === preg_replace('/[\s.\-]/', '', $q)) {
    $w[] = '(c.phone LIKE ? OR v.customer_id IN (SELECT customer_id FROM customer_aliases WHERE phone LIKE ?))';
    $a[] = '%' . $so . '%'; $a[] = '%' . $so . '%';
  } else {
    /* Tên khách hoặc tên món, gõ không dấu cũng ra. */
    $f = mhFold($q);
    $ids = [0]; $mon = [];
    foreach (db()->query('SELECT id, name FROM customers')->fetchAll() as $c)
      if (str_contains(mhFold((string)$c['name']), $f)) $ids[] = (int)$c['id'];
    foreach (db()->query("SELECT DISTINCT name FROM visit_items UNION SELECT DISTINCT detail FROM visit_items WHERE detail <> ''")
               ->fetchAll(PDO::FETCH_COLUMN) as $n)
      if (str_contains(mhFold((string)$n), $f)) $mon[] = $n;
    $dau = implode(',', array_fill(0, count($mon), '?'));
    $w[] = '(v.customer_id IN (' . implode(',', $ids) . ')'
         . ($mon ? " OR EXISTS (SELECT 1 FROM visit_items i WHERE i.visit_id = v.id AND (i.name IN ($dau) OR i.detail IN ($dau)))" : '') . ')';
    array_push($a, ...$mon, ...$mon);
  }
  $bid = (string)inp('barber', '');
  if ($bid === 'none') $w[] = 'v.barber_id IS NULL';
  elseif ((int)$bid > 0) { $w[] = '(v.barber_id = ? OR EXISTS (SELECT 1 FROM visit_items x WHERE x.visit_id = v.id AND x.barber_id = ?))'; $a[] = (int)$bid; $a[] = (int)$bid; }
  $only = (string)inp('only', '');
  $loc = ['report' => "EXISTS (SELECT 1 FROM bill_reports r WHERE r.visit_id = v.id AND r.status = 'open')", 'mdisc' => 'v.mdisc > 0', 'disc' => 'v.discount > 0', 'tip' => 'v.tip > 0',
          'void' => 'v.void_at IS NOT NULL', 'walkin' => 'v.customer_id IS NULL'];
  if (isset($loc[$only])) $w[] = $loc[$only];
  $tra = ['cash' => 'v.pay_cash > 0 AND v.pay_transfer = 0', 'transfer' => 'v.pay_transfer > 0 AND v.pay_cash = 0',
          'mix' => 'v.pay_cash > 0 AND v.pay_transfer > 0'];
  if (isset($tra[(string)inp('pay', '')])) $w[] = $tra[(string)inp('pay', '')];
  if (inp('src') === 'app') $w[] = "v.source <> 'import'";
  if (inp('src') === 'import') $w[] = "v.source = 'import'";
  $where = implode(' AND ', $w);

  $limit = max(50, min(2000, (int)inp('limit', 200)));
  $rows = mhVisitList($where, $a, $limit + 1);
  $more = count($rows) > $limit;
  if ($more) array_pop($rows);
  foreach ($rows as &$v) $v['can_void'] = $v['void_at'] === null;
  unset($v);

  /* Cộng tiền chỉ tính hoá đơn còn hiệu lực (trừ khi đang lọc "đã huỷ"). */
  $con = $only === 'void' ? $where : "$where AND v.void_at IS NULL";
  $st = db()->prepare("SELECT COUNT(*) n, COALESCE(SUM(v.amount),0) amount, COALESCE(SUM(v.pay_cash),0) cash,
                              COALESCE(SUM(v.pay_transfer),0) transfer, COALESCE(SUM(v.tip),0) tip,
                              COALESCE(SUM(v.discount),0) discount, COALESCE(SUM(v.mdisc),0) mdisc,
                              COALESCE(SUM(v.mdisc > 0),0) mdisc_n
                         FROM visits v LEFT JOIN customers c ON c.id = v.customer_id WHERE $con");
  $st->execute($a);
  $tong = array_map('intval', $st->fetch());
  $st = db()->prepare("SELECT COUNT(*) FROM visits v LEFT JOIN customers c ON c.id = v.customer_id
                        WHERE $where AND v.void_at IS NOT NULL");
  $st->execute($a);
  $tong['void_n'] = (int)$st->fetchColumn();
  $st = db()->prepare("SELECT v.visit_date d, COUNT(*) n, SUM(v.amount) amount FROM visits v
                    LEFT JOIN customers c ON c.id = v.customer_id WHERE $con GROUP BY v.visit_date");
  $st->execute($a);
  $ngay = [];
  foreach ($st->fetchAll() as $r) $ngay[$r['d']] = ['n' => (int)$r['n'], 'amount' => (int)$r['amount']];

  /* Báo sai đang chờ (mọi ngày) — hiện đầu màn Hoá đơn cho chủ xử lý. */
  $st = db()->query("SELECT r.*, u.name AS by_name, NULL AS res_name FROM bill_reports r LEFT JOIN users u ON u.id = r.created_by
                      WHERE r.status = 'open' ORDER BY r.report_date DESC, r.id DESC LIMIT 100");
  $mo = array_map('mhReportRow', $st->fetchAll());
  $hd = [];
  $ids = array_values(array_filter(array_column($mo, 'visit_id')));
  if ($ids) foreach (mhVisitList('v.id IN (' . implode(',', array_map('intval', $ids)) . ')', [], 100) as $v) $hd[$v['id']] = $v + ['can_void' => $v['void_at'] === null];
  foreach ($mo as &$r) $r['bill'] = $r['visit_id'] ? ($hd[$r['visit_id']] ?? null) : null;
  unset($r);

  out(['ok' => true, 'from' => $from, 'to' => $to, 'rows' => $rows, 'more' => $more, 'totals' => $tong, 'days' => $ngay,
       'reports_open' => $mo,
       'barbers' => array_map(function ($b) { return ['id' => $b['id'], 'name' => $b['name'], 'active' => $b['active']]; }, mhBarbers())]);
}

/* ===== đặt lịch — quầy & chủ ===== */

/* Một ngày trên sổ lịch: lịch hẹn, thợ, giờ nghỉ, cấu hình. Quầy thấy số
   khách đầy đủ ở lịch khách TỰ ĐẶT (để gọi xác nhận); lịch quầy tạo từ khách
   có sẵn thì số vẫn che như mọi chỗ khác. */
case 'book_day': {
  $u = mhRequireUser();
  $owner = mhIsOwner($u);
  $date = validDate(inp('date')) ? inp('date') : mhToday();
  $st = db()->prepare('SELECT b.*, u.name AS by_name FROM bookings b LEFT JOIN users u ON u.id = b.created_by
                        WHERE b.book_date = ? ORDER BY b.start_min, b.id');
  $st->execute([$date]);
  $rows = array_map(function ($b) use ($owner) { return mhBookRow($b, $owner || $b['source'] === 'online'); }, $st->fetchAll());
  /* Hạng của khách quen — quầy nhìn là biết khách VIP. */
  $tiers = mhTiers();
  foreach ($rows as &$r) {
    $r['tier'] = null;
    if ($r['customer_id']) { $x = mhStats($r['customer_id'])[$r['customer_id']]; $r['tier'] = mhTierOf($x['cuts'], $x['spend'], $tiers)['tier']; }
  }
  unset($r);
  $st = db()->prepare('SELECT * FROM barber_off WHERE off_date = ? ORDER BY start_min');
  $st->execute([$date]);
  $off = array_map(function ($o) { return ['id' => (int)$o['id'], 'barber_id' => (int)$o['barber_id'], 'start' => (int)$o['start_min'],
                                          'end' => (int)$o['end_min'], 'note' => $o['note']]; }, $st->fetchAll());
  $cho = (int)db()->query("SELECT COUNT(*) FROM bookings WHERE confirmed = 0 AND status = 'booked' AND book_date >= '" . mhToday() . "'")->fetchColumn();
  $svc = array_values(array_map(function ($s) { return ['id' => $s['id'], 'name' => $s['name'], 'duration' => $s['duration'], 'grp' => $s['grp'],
                                                        'price' => $s['price'], 'bookable' => $s['bookable']]; },
                                array_filter(mhServices(true), function ($s) { return $s['kind'] !== 'product'; })));
  out(['ok' => true, 'date' => $date, 'rows' => $rows, 'off' => $off, 'cfg' => mhBookCfg(), 'now' => mhNowMin(),
       'barbers' => array_map(function ($b) { return ['id' => $b['id'], 'name' => $b['name']]; }, mhBarbers(true)),
       'services' => $svc, 'groups' => mhGroups(), 'unconfirmed' => $cho]);
}

/* Lịch theo tuần / tháng: mọi lịch hẹn còn hiệu lực trong khoảng ngày,
   gọn — để quầy nhìn trước mấy ngày tới đã kín chưa. */
case 'book_range': {
  $u = mhRequireUser();
  $owner = mhIsOwner($u);
  $tu = validDate(inp('from')) ? inp('from') : mhToday();
  $den = validDate(inp('to')) ? inp('to') : $tu;
  if ($den < $tu) [$tu, $den] = [$den, $tu];
  if ((strtotime($den) - strtotime($tu)) / 86400 > 45) out(['ok' => false, 'error' => 'Khoảng ngày dài quá.'], 400);
  $st = db()->prepare("SELECT * FROM bookings WHERE book_date BETWEEN ? AND ? AND status IN ('booked', 'arrived', 'done')
                        ORDER BY book_date, start_min");
  $st->execute([$tu, $den]);
  $rows = array_map(function ($b) use ($owner) { return mhBookRow($b, $owner || $b['source'] === 'online'); }, $st->fetchAll());
  $st = db()->prepare('SELECT * FROM barber_off WHERE off_date BETWEEN ? AND ? ORDER BY off_date, start_min');
  $st->execute([$tu, $den]);
  $off = array_map(function ($o) { return ['date' => $o['off_date'], 'barber_id' => (int)$o['barber_id'], 'start' => (int)$o['start_min'],
                                          'end' => (int)$o['end_min'], 'note' => $o['note']]; }, $st->fetchAll());
  out(['ok' => true, 'from' => $tu, 'to' => $den, 'rows' => $rows, 'off' => $off, 'cfg' => mhBookCfg(),
       'barbers' => array_map(function ($b) { return ['id' => $b['id'], 'name' => $b['name']]; }, mhBarbers(true))]);
}

/* Giờ còn trống cho quầy chọn (không áp luật đặt trước như khách tự đặt). */
case 'book_slots': {
  mhRequireUser();
  $date = validDate(inp('date')) ? inp('date') : mhToday();
  $ra = mhSlots($date, max(15, (int)inp('dur', 45)), (int)inp('barber_id', 0) ?: null, false, (int)inp('id', 0));
  out(['ok' => true, 'slots' => $ra]);
}

/* Tạo / sửa lịch hẹn. Trùng giờ với thợ đã chọn thì báo — quầy bấm "vẫn
   đặt" (force) khi biết chắc, vd. hai khách đi cùng nhau. */
case 'book_save': {
  $u = mhRequireUser();
  $id = (int)inp('id', 0);
  $cu = null;
  db()->beginTransaction();                 // từ lúc xem thợ trống tới lúc ghi: máy khác không chen vào cùng giờ được
  if ($id) {
    $st = db()->prepare('SELECT * FROM bookings WHERE id = ?'); $st->execute([$id]);
    if (!($cu = $st->fetch())) out(['ok' => false, 'error' => 'Không tìm thấy lịch hẹn.'], 404);
    if (!in_array($cu['status'], ['booked', 'arrived'], true)) out(['ok' => false, 'error' => 'Lịch này đã xong hoặc đã huỷ.'], 409);
  }
  $date = (string)inp('date', '');
  if (!validDate($date)) out(['ok' => false, 'error' => 'Chọn ngày.'], 400);
  if ($date < mhToday() && !mhIsOwner($u)) out(['ok' => false, 'error' => 'Không đặt lịch cho ngày đã qua.'], 400);
  $start = (int)inp('start', -1);
  if ($start < 0 || $start > 1425 || $start % 5) out(['ok' => false, 'error' => 'Chọn giờ.'], 400);
  [$ds, $durSv] = mhBookServices(inp('services', []), false);
  $dur = (int)inp('dur', 0) ?: $durSv;
  $dur = max(15, min(480, $dur));
  if ($start + $dur > 1440) out(['ok' => false, 'error' => 'Quá nửa đêm rồi.'], 400);

  /* Khách: khách có sẵn (customer_id) hoặc tên + số điện thoại. */
  $cid = (int)inp('customer_id', 0) ?: null;
  $name = mb_substr(trim((string)inp('name', '')), 0, 60);
  $phone = mhPhone((string)inp('phone', ''));
  if ($cid) {
    $c = mhCustomerRow($cid);
    if (!$c) out(['ok' => false, 'error' => 'Không tìm thấy khách.'], 404);
    $name = $c['name'] ?: $name; $phone = $c['phone'];
  } elseif ($cu && inp('phone') === null) {
    /* Sửa giờ / thợ, không đụng tới khách: giữ nguyên (quầy chỉ thấy số đã che). */
    $cid = $cu['customer_id'] !== null ? (int)$cu['customer_id'] : null;
    $name = $name !== '' ? $name : $cu['name']; $phone = $cu['phone'];
  } else {
    if ($name === '') out(['ok' => false, 'error' => 'Nhập tên khách.'], 400);
    if ($phone !== '' && !preg_match('/^0\d{9}$/', $phone)) out(['ok' => false, 'error' => 'Số điện thoại phải đủ 10 số.'], 400);
    if ($phone !== '' && ($c = mhFindByPhone($phone))) $cid = (int)$c['id'];
  }

  /* Thợ: 0 = ai cũng được → chọn thợ trống. */
  $busy = mhBusy($date, $id);
  $bid = (int)inp('barber_id', 0);
  $any = $bid ? 0 : 1;
  $tho = array_column(mhBarbers(true), 'id');
  if ($bid && !in_array($bid, $tho, true)) out(['ok' => false, 'error' => 'Thợ này không còn làm.'], 400);
  if (!$bid) {
    $trong = array_values(array_filter($tho, function ($b) use ($busy, $start, $dur) { return mhFreeAt($busy, $b, $start, $start + $dur); }));
    if (!$trong && !inp('force')) out(['ok' => false, 'code' => 'busy', 'error' => 'Giờ này không còn thợ nào trống.'], 409);
    $bid = $trong ? mhPickBarber($busy, $trong) : ($tho[0] ?? 0);
    if (!$bid) out(['ok' => false, 'error' => 'Chưa khai thợ nào.'], 400);
  } elseif (!mhFreeAt($busy, $bid, $start, $start + $dur) && !inp('force')) {
    out(['ok' => false, 'code' => 'busy', 'error' => 'Thợ này đã có lịch hoặc nghỉ trong khoảng giờ đó.'], 409);
  }
  $vals = [$date, $start, $dur, $bid, $any, $cid, $name, $phone, json_encode($ds, JSON_UNESCAPED_UNICODE),
           mb_substr(trim((string)inp('note', '')), 0, 300), time()];
  if ($cu) {
    db()->prepare('UPDATE bookings SET book_date=?, start_min=?, dur=?, barber_id=?, any_barber=?, customer_id=?, name=?, phone=?,
                     services=?, note=?, updated_at=?, confirmed=1 WHERE id=?')->execute(array_merge($vals, [$id]));
  } else {
    db()->prepare("INSERT INTO bookings (book_date, start_min, dur, barber_id, any_barber, customer_id, name, phone, services, note,
                     updated_at, created_at, created_by, source) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'staff')")
        ->execute(array_merge($vals, [time(), $u['id']]));
    $id = (int)db()->lastInsertId();
  }
  mhAudit($u['id'], 'book_save', "#$id $date " . sprintf('%02d:%02d', intdiv($start, 60), $start % 60) . " · $name · thợ #$bid");
  out(['ok' => true, 'id' => $id]);
}

/* Đổi trạng thái: xác nhận (lịch khách tự đặt), khách đến, không đến, huỷ,
   đặt lại như cũ. */
case 'book_status': {
  $u = mhRequireUser();
  $id = (int)inp('id', 0);
  db()->beginTransaction();
  $st = db()->prepare('SELECT * FROM bookings WHERE id = ?'); $st->execute([$id]);
  $b = $st->fetch();
  if (!$b) out(['ok' => false, 'error' => 'Không tìm thấy lịch hẹn.'], 404);
  $moi = (string)inp('status', '');
  if ($moi === 'confirm') {
    db()->prepare('UPDATE bookings SET confirmed = 1, updated_at = ? WHERE id = ?')->execute([time(), $id]);
  } else {
    if (!in_array($moi, ['booked', 'arrived', 'noshow', 'cancel'], true)) out(['ok' => false, 'error' => 'Trạng thái không đúng.'], 400);
    if ($b['status'] === 'done') out(['ok' => false, 'error' => 'Lịch này đã tính tiền xong.'], 409);
    if ($moi === 'booked' && in_array($b['status'], ['noshow', 'cancel'], true)) {
      $busy = mhBusy($b['book_date'], $id);
      if (!mhFreeAt($busy, (int)$b['barber_id'], (int)$b['start_min'], (int)$b['start_min'] + (int)$b['dur']))
        out(['ok' => false, 'error' => 'Giờ đó thợ đã có lịch khác — sửa giờ rồi đặt lại.'], 409);
    }
    db()->prepare('UPDATE bookings SET status = ?, cancel_note = ?, updated_at = ?, confirmed = CASE WHEN ? = \'arrived\' THEN 1 ELSE confirmed END WHERE id = ?')
        ->execute([$moi, mb_substr(trim((string)inp('note', '')), 0, 200), time(), $moi, $id]);
  }
  mhAudit($u['id'], 'book_status', "#$id → $moi");
  out(['ok' => true]);
}

case 'book_off_add': {
  $u = mhRequireUser();
  $bid = (int)inp('barber_id', 0);
  $date = (string)inp('date', '');
  if (!in_array($bid, array_column(mhBarbers(true), 'id'), true)) out(['ok' => false, 'error' => 'Chọn thợ.'], 400);
  if (!validDate($date)) out(['ok' => false, 'error' => 'Chọn ngày.'], 400);
  $a = max(0, min(1440, (int)inp('start', 0))); $b = max(0, min(1440, (int)inp('end', 1440)));
  if ($b <= $a) out(['ok' => false, 'error' => 'Giờ kết thúc phải sau giờ bắt đầu.'], 400);
  db()->prepare('INSERT INTO barber_off (barber_id, off_date, start_min, end_min, note, created_at, created_by) VALUES (?,?,?,?,?,?,?)')
      ->execute([$bid, $date, $a, $b, mb_substr(trim((string)inp('note', '')), 0, 100), time(), $u['id']]);
  /* Lịch đã đặt rơi vào giờ nghỉ — báo để quầy dời. */
  $st = db()->prepare("SELECT COUNT(*) FROM bookings WHERE barber_id = ? AND book_date = ? AND status IN ('booked','arrived')
                         AND start_min < ? AND start_min + dur > ?");
  $st->execute([$bid, $date, $b, $a]);
  $dung = (int)$st->fetchColumn();          // lấy số xong mới ghi nhật ký: câu đọc còn mở mà ghi là dễ bị báo khoá
  mhAudit($u['id'], 'book_off', "thợ #$bid nghỉ $date $a-$b");
  out(['ok' => true, 'clash' => $dung]);
}

case 'book_off_del': {
  $u = mhRequireUser();
  db()->prepare('DELETE FROM barber_off WHERE id = ?')->execute([(int)inp('id', 0)]);
  mhAudit($u['id'], 'book_off_del', '#' . (int)inp('id', 0));
  out(['ok' => true]);
}

/* Tài khoản thợ: lịch hẹn của mình từ hôm nay tới 7 ngày sau. */
case 'book_mine': {
  $u = mhRequireUser();
  if ($u['role'] !== 'barber' || !$u['barber_id']) out(['ok' => false, 'error' => 'Tài khoản này chưa gắn với thợ nào.'], 403);
  $st = db()->prepare("SELECT * FROM bookings WHERE barber_id = ? AND book_date BETWEEN ? AND ? AND status IN ('booked','arrived','done')
                        ORDER BY book_date, start_min");
  $st->execute([$u['barber_id'], mhToday(), date('Y-m-d', strtotime('+7 days'))]);
  $st2 = db()->prepare('SELECT * FROM barber_off WHERE barber_id = ? AND off_date BETWEEN ? AND ? ORDER BY off_date, start_min');
  $st2->execute([$u['barber_id'], mhToday(), date('Y-m-d', strtotime('+7 days'))]);
  out(['ok' => true, 'rows' => array_map(function ($b) { return mhBookRow($b, false); }, $st->fetchAll()),
       'progress' => barberProgress($u['barber_id'], substr(mhToday(), 0, 7)),
       'off' => array_map(function ($o) { return ['date' => $o['off_date'], 'start' => (int)$o['start_min'], 'end' => (int)$o['end_min'], 'note' => $o['note']]; }, $st2->fetchAll())]);
}

case 'book_settings_save': {
  $u = mhRequireOwner();
  $gio = function ($k) { $v = (string)inp($k, ''); if (!preg_match('/^([01]?\d|2[0-3]):([0-5]\d)$/', $v)) out(['ok' => false, 'error' => 'Giờ không đúng.'], 400); return $v; };
  $mo = $gio('open'); $dong = $gio('close');
  if (strcmp(str_pad($dong, 5, '0', STR_PAD_LEFT), str_pad($mo, 5, '0', STR_PAD_LEFT)) <= 0) out(['ok' => false, 'error' => 'Giờ đóng cửa phải sau giờ mở cửa.'], 400);
  $nghi = implode(',', array_values(array_unique(array_filter(array_map('intval', (array)inp('closed_days', [])), function ($d) { return $d >= 0 && $d <= 6; }))));
  $kv = ['book_open' => $mo, 'book_close' => $dong, 'book_step' => in_array((int)inp('step'), [15, 30], true) ? (string)(int)inp('step') : '15',
         'book_online' => inp('online') ? '1' : '0', 'book_days' => (string)max(1, min(60, (int)inp('days', 14))),
         'book_notice' => (string)max(0, min(1440, (int)inp('notice', 60))), 'book_closed_days' => $nghi,
         'book_msg' => mb_substr(trim((string)inp('msg', '')), 0, 300),
         'book_noshow_block' => (string)max(1, min(10, (int)inp('noshow_block', 2)))];
  $st = db()->prepare('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  foreach ($kv as $k => $v) $st->execute([$k, $v]);
  mhAudit($u['id'], 'book_settings', json_encode($kv, JSON_UNESCAPED_UNICODE));
  out(['ok' => true, 'cfg' => mhBookCfg()]);
}

/* ===== đặt lịch — trang khách tự đặt (không đăng nhập) =====
   Chỉ trả những gì trang công khai cần: tên dịch vụ, giá, thời gian, tên
   thợ, giờ trống. Không bao giờ trả thông tin khách nào khác. */
case 'pub_book_init': {
  $cfg = mhBookCfg();
  out(['ok' => true, 'shop' => MH_SHOP_NAME, 'today' => mhToday(), 'now' => mhNowMin(),
       'cfg' => ['open' => $cfg['open'], 'close' => $cfg['close'], 'days' => $cfg['days'], 'closed_days' => $cfg['closed_days'],
                 'online' => $cfg['online'], 'msg' => $cfg['msg']],
       'services' => array_values(array_map(function ($s) { return ['id' => $s['id'], 'name' => $s['name'], 'price' => $s['price'],
                                                                    'duration' => $s['duration'] ?: 30, 'grp' => $s['grp'], 'note' => $s['note']]; },
                      array_filter(mhServices(true), function ($s) { return $s['bookable'] && $s['kind'] !== 'product'; }))),
       'groups' => mhGroups(),
       'barbers' => array_map(function ($b) { return ['id' => $b['id'], 'name' => $b['name']]; }, mhBarbers(true))]);
}

case 'pub_slots': {
  if (!mhBookCfg()['online']) out(['ok' => false, 'error' => 'Quán tạm ngưng nhận đặt lịch online — gọi điện cho quán nhé.'], 403);
  $date = validDate(inp('date')) ? inp('date') : mhToday();
  [$ds, $dur] = mhBookServices(inp('services', []), true);
  if (!$ds) out(['ok' => false, 'error' => 'Chọn dịch vụ trước.'], 400);
  $ra = mhSlots($date, $dur, (int)inp('barber_id', 0) ?: null, true);
  out(['ok' => true, 'dur' => $dur, 'slots' => array_map(function ($x) { return $x[0]; }, $ra)]);
}

case 'pub_book': {
  $cfg = mhBookCfg();
  if (!$cfg['online']) out(['ok' => false, 'error' => 'Quán tạm ngưng nhận đặt lịch online — gọi điện cho quán nhé.'], 403);
  if (trim((string)inp('website', '')) !== '') out(['ok' => true, 'token' => '']);       // bẫy máy dò: ô ẩn mà có chữ
  $ip = mhClientIp();
  $st = db()->prepare("SELECT COUNT(*) FROM bookings WHERE source = 'online' AND ip = ? AND created_at > ?");
  $st->execute([$ip, time() - 3600]);
  if ((int)$st->fetchColumn() >= 5) out(['ok' => false, 'error' => 'Đặt nhiều quá — thử lại sau ít phút, hoặc gọi quán.'], 429);

  $name = mb_substr(trim(preg_replace('/\s+/u', ' ', (string)inp('name', ''))), 0, 40);
  $phone = mhPhone((string)inp('phone', ''));
  if (mb_strlen($name) < 2) out(['ok' => false, 'error' => 'Nhập tên của anh.'], 400);
  if (!preg_match('/^0\d{9}$/', $phone)) out(['ok' => false, 'error' => 'Số điện thoại phải đủ 10 số, bắt đầu bằng 0.'], 400);
  $date = (string)inp('date', ''); $start = (int)inp('start', -1);
  if (!validDate($date)) out(['ok' => false, 'error' => 'Chọn ngày.'], 400);
  [$ds, $dur] = mhBookServices(inp('services', []), true);
  if (!$ds) out(['ok' => false, 'error' => 'Chọn dịch vụ.'], 400);

  $pdo = db();
  $pdo->beginTransaction();                 // hai người bấm cùng một giờ: người sau thấy giờ đã kín
  /* Mỗi số chỉ giữ một lịch chưa tới; hay bỏ hẹn thì gọi quán. */
  $st = db()->prepare("SELECT book_date, start_min FROM bookings WHERE phone = ? AND status = 'booked'
                         AND (book_date > ? OR (book_date = ? AND start_min + dur > ?)) LIMIT 1");
  $st->execute([$phone, mhToday(), mhToday(), mhNowMin()]);
  if ($co = $st->fetch())
    out(['ok' => false, 'code' => 'has_booking', 'error' => 'Số này đã có lịch lúc ' . sprintf('%02d:%02d', intdiv((int)$co['start_min'], 60), (int)$co['start_min'] % 60)
         . ' ngày ' . date('d/m', strtotime($co['book_date'])) . '. Muốn đổi giờ thì huỷ lịch cũ (link lúc đặt) hoặc gọi quán.'], 409);
  $st = db()->prepare("SELECT COUNT(*) FROM bookings WHERE phone = ? AND status = 'noshow' AND book_date >= ?");
  $st->execute([$phone, date('Y-m-d', strtotime('-180 days'))]);
  if ((int)$st->fetchColumn() >= $cfg['noshow_block'])
    out(['ok' => false, 'error' => 'Số này cần gọi điện cho quán để đặt lịch.'], 403);

  $bid = (int)inp('barber_id', 0) ?: null;
  $gio = null;
  foreach (mhSlots($date, $dur, $bid, true) as [$t, $trong]) if ($t === $start) $gio = $trong;
  if (!$gio) out(['ok' => false, 'code' => 'taken', 'error' => 'Giờ này vừa có người đặt — chọn giờ khác nhé.'], 409);
  $tho = $bid ?: mhPickBarber(mhBusy($date), $gio);
  $c = mhFindByPhone($phone);
  $token = bin2hex(random_bytes(16));
  $pdo->prepare("INSERT INTO bookings (book_date, start_min, dur, barber_id, any_barber, customer_id, name, phone, services, note, status,
                   confirmed, source, token_hash, ip, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,'booked',0,'online',?,?,?,?)")
      ->execute([$date, $start, $dur, $tho, $bid ? 0 : 1, $c ? (int)$c['id'] : null, $name, $phone,
                 json_encode($ds, JSON_UNESCAPED_UNICODE), mb_substr(trim((string)inp('note', '')), 0, 200),
                 hash('sha256', $token), $ip, time(), time()]);
  $tenTho = array_column(mhBarbers(), 'name', 'id')[$tho] ?? '';
  out(['ok' => true, 'token' => $token, 'booking' => ['date' => $date, 'start' => $start, 'dur' => $dur, 'barber' => $tenTho,
                                                       'services' => array_column($ds, 'name'), 'name' => $name]]);
}

/* Khách xem / huỷ lịch của mình bằng mã nhận lúc đặt. */
case 'pub_booking': {
  $tk = (string)inp('token', '');
  if (!preg_match('/^[0-9a-f]{32}$/', $tk)) out(['ok' => false, 'error' => 'Link không đúng.'], 404);
  $st = db()->prepare('SELECT * FROM bookings WHERE token_hash = ?'); $st->execute([hash('sha256', $tk)]);
  $b = $st->fetch();
  if (!$b) out(['ok' => false, 'error' => 'Không tìm thấy lịch hẹn.'], 404);
  $huy = false;
  if (inp('cancel')) {
    /* Điều kiện nằm ngay trong câu ghi: quầy vừa bấm "Khách đến" thì không huỷ đè lên. */
    $st = db()->prepare("UPDATE bookings SET status = 'cancel', cancel_note = 'Khách tự huỷ', updated_at = ? WHERE id = ? AND status = 'booked'");
    $st->execute([time(), $b['id']]);
    if (!$st->rowCount()) out(['ok' => false, 'error' => 'Lịch này không huỷ được nữa.'], 409);
    $b['status'] = 'cancel'; $huy = true;
  }
  out(['ok' => true, 'cancelled' => $huy, 'booking' => ['date' => $b['book_date'], 'start' => (int)$b['start_min'], 'dur' => (int)$b['dur'],
       'barber' => array_column(mhBarbers(), 'name', 'id')[(int)$b['barber_id']] ?? '', 'status' => $b['status'],
       'services' => array_column(json_decode($b['services'], true) ?: [], 'name'), 'name' => $b['name']]]);
}

/* ===== sao lưu ===== */

case 'backup_info': {
  mhRequireOwner();
  out(['ok' => true, 'last' => json_decode(mhSetting('last_backup', 'null'), true), 'files' => array_slice(mhBackupFiles(), 0, 30),
       'mail_ready' => mhBackupMailReady(), 'locked' => defined('MH_BACKUP_PASS') && MH_BACKUP_PASS !== '',
       'to' => defined('MH_BACKUP_TO') ? (string)MH_BACKUP_TO : '', 'zip' => class_exists('ZipArchive'),
       'cron' => '/usr/bin/php ' . __DIR__ . '/backup.php']);
}

case 'backup_now': {
  $u = mhRequireOwner();
  $r = mhBackupRun((bool)inp('mail', 1));
  mhAudit($u['id'], 'backup', ($r['ok'] ? $r['name'] : 'lỗi') . ($r['mailed'] ? ' · đã gửi mail' : '') . ($r['error'] ? ' · ' . $r['error'] : ''));
  out(['ok' => true, 'result' => $r]);
}

/* Tải một bản sao lưu về máy — trả thẳng tệp, không phải JSON. */
case 'backup_download': {
  $u = mhRequireOwner();
  $ten = basename((string)inp('name', ''));
  $f = mhBackupDir() . '/' . $ten;
  if (!preg_match('/^memberhub-[\d_-]+\.(zip|sqlite\.gz)$/', $ten) || !is_file($f)) out(['ok' => false, 'error' => 'Không có bản sao lưu này.'], 404);
  mhAudit($u['id'], 'backup_download', $ten);
  header('Content-Type: application/octet-stream');
  header('Content-Disposition: attachment; filename="' . $ten . '"');
  header('Content-Length: ' . filesize($f));
  readfile($f);
  exit;
}

case 'day': {
  $u = mhRequireUser();
  $owner = mhIsOwner($u);
  $date = ($owner && validDate(inp('date'))) ? inp('date') : mhToday();
  $visits = mhVisitList('v.visit_date = ?', [$date], 500);
  foreach ($visits as &$v) {
    $v['can_void'] = $owner && $v['void_at'] === null;
    $v['customer_phone'] = $owner ? $v['customer_phone'] : mhMask((string)$v['customer_phone']);
  }
  unset($v);
  $st = db()->prepare("SELECT g.gift, g.given_at, c.id AS cid, c.name, u.name AS by_name
                         FROM rewards_given g JOIN customers c ON c.id = g.customer_id
                    LEFT JOIN users u ON u.id = g.given_by
                        WHERE g.given_at BETWEEN ? AND ? ORDER BY g.given_at DESC");
  $st->execute([strtotime($date . ' 00:00:00'), strtotime($date . ' 23:59:59')]);
  $gifts = array_map(function ($g) {
    return ['gift' => $g['gift'], 'time' => date('H:i', (int)$g['given_at']),
            'customer_id' => (int)$g['cid'], 'name' => $g['name'], 'by' => $g['by_name']];
  }, $st->fetchAll());
  $st = db()->prepare('SELECT m.*, u.name AS by_name FROM cash_moves m LEFT JOIN users u ON u.id = m.created_by
                        WHERE m.move_date = ? AND m.void_at IS NULL ORDER BY m.id');
  $st->execute([$date]);
  $moves = array_map(function ($m) use ($u, $owner) {
    return ['id' => (int)$m['id'], 'amount' => (int)$m['amount'], 'note' => $m['note'], 'by' => $m['by_name'],
            'time' => date('H:i', (int)$m['created_at']), 'can_del' => $owner];
  }, $st->fetchAll());
  $st = db()->prepare('SELECT s.*, u.name AS by_name FROM shift_close s LEFT JOIN users u ON u.id = s.closed_by WHERE close_date = ?');
  $st->execute([$date]);
  $close = $st->fetch() ?: null;
  if ($close) foreach ($close as $k => $v) if (is_numeric($v) && $k !== 'close_date') $close[$k] = (int)$v;
  /* Tiền đầu ca gợi ý = tiền để lại tủ của lần chốt gần nhất trước đó. */
  $st = db()->prepare('SELECT keep, close_date FROM shift_close WHERE close_date < ? ORDER BY close_date DESC LIMIT 1');
  $st->execute([$date]);
  $truoc = $st->fetch() ?: null;
  /* Báo thiếu hoá đơn trong ngày (báo sai từng hoá đơn đã đính kèm hoá đơn). */
  $st = db()->prepare('SELECT r.*, u.name AS by_name, ru.name AS res_name FROM bill_reports r
                         LEFT JOIN users u ON u.id = r.created_by LEFT JOIN users ru ON ru.id = r.resolved_by
                        WHERE r.visit_id IS NULL AND r.report_date = ? ORDER BY r.id');
  $st->execute([$date]);
  $baoThieu = array_map('mhReportRow', $st->fetchAll());      // đọc ngay: $st còn dùng lại bên dưới
  /* Phiếu bị huỷ trong ngày (chủ soát) và phiếu còn mở chưa tính tiền. */
  $phieuHuy = $owner ? array_map(function ($t) { return mhTicketRow($t, false); },
                                 mhTickets("t.status = 'cancelled' AND t.open_date = ?", [$date])) : [];
  $phieuMo = array_map(function ($t) { return mhTicketRow($t, false); }, mhTickets("t.status = 'open' AND t.open_date <= ?", [$date]));
  $st = db()->prepare('SELECT c.*, u.name AS by_name FROM drawer_closes c LEFT JOIN users u ON u.id = c.user_id
                        WHERE c.work_date = ? ORDER BY c.closed_at');
  $st->execute([$date]);
  $closes = array_map('mhCloseRow', $st->fetchAll());
  $st = db()->prepare('SELECT * FROM drawer_opens WHERE work_date = ? ORDER BY at');
  $st->execute([$date]);
  $opens = array_map(function ($o) { return mhOpenRow($o) + ['close_id' => $o['close_id'] !== null ? (int)$o['close_id'] : null]; }, $st->fetchAll());
  out(['ok' => true, 'date' => $date, 'visits' => $visits, 'gifts' => $gifts, 'moves' => $moves, 'close' => $close,
       'closes' => $closes, 'opens' => $opens, 'drawer' => $date === mhToday() ? mhDrawer() : null,
       'tickets_cancelled' => $phieuHuy, 'tickets_open' => $date === mhToday() ? $phieuMo : [],
       'missing_reports' => $baoThieu,
       'prev_keep' => $truoc ? (int)$truoc['keep'] : null, 'prev_date' => $truoc ? $truoc['close_date'] : null,
       'shift' => mhShiftCalc($date, $close ? (int)$close['opening'] : ($truoc ? (int)$truoc['keep'] : 0)),
       'shop' => MH_SHOP_NAME, 'tip_monthly' => mhTipMonthly(),
       /* Việc hôm nay chưa xong — nhắc trước khi chốt ca. */
       'tasks_left' => $date === mhToday() ? array_values(array_map(function ($t) { return ['title' => $t['title'], 'late' => $t['late'], 'who_name' => $t['who_name']]; },
                         array_filter(mhTasksToday($u), function ($t) { return !$t['done']; }))) : []]);
}

/* ===== danh mục ===== */

case 'services': {
  $u = mhRequireUser();
  $rows = mhServices(!mhIsOwner($u));
  if (!mhIsOwner($u)) foreach ($rows as &$s) unset($s['wage'], $s['comm_pct']);
  unset($s);
  out(['ok' => true, 'rows' => $rows, 'kinds' => MH_KINDS, 'groups' => mhGroups()]);
}

/* Lưu cả bảng dịch vụ một lần. Dòng bị bỏ khỏi bảng thì TẮT chứ không
   xoá — lượt cũ vẫn trỏ vào nó.

   Đổi loại của dịch vụ hay đổi mã KiotViet thì toàn bộ lượt cũ được xếp
   loại lại theo — đánh dấu "Combo Chill" là cắt tóc là các hoá đơn combo
   năm ngoái cũng thành lượt cắt, hạng của khách đổi theo ngay. */
case 'services_save': {
  $u = mhRequireOwner();
  $rows = inp('rows', []);
  if (!is_array($rows)) out(['ok' => false, 'error' => 'Dữ liệu không đúng.'], 400);

  /* Nhóm: mã A, B, C… và tên. Dịch vụ thuộc nhóm đã bị bỏ thì về nhóm đầu. */
  $nhom = [];
  foreach ((array)inp('groups', []) as $g) {
    $code = mb_strtoupper(trim((string)($g['code'] ?? '')));
    $ten = trim((string)($g['name'] ?? ''));
    if ($code === '' || $ten === '' || isset($nhom[$code])) continue;
    $nhom[$code] = ['code' => mb_substr($code, 0, 3), 'name' => mb_substr($ten, 0, 40)];
  }
  if (!$nhom) $nhom = array_column(mhGroups(), null, 'code');
  $dauTien = array_key_first($nhom);

  $seenCode = [];
  foreach ($rows as $i => $r) {
    if (trim((string)($r['name'] ?? '')) === '') out(['ok' => false, 'error' => 'Dòng ' . ($i + 1) . ' chưa có tên.'], 400);
    if (!isset(MH_KINDS[$r['kind'] ?? ''])) out(['ok' => false, 'error' => 'Dòng ' . ($i + 1) . ': loại không đúng.'], 400);
    foreach (explode(',', (string)($r['kv_codes'] ?? '')) as $code) {
      $code = mb_strtoupper(trim($code));
      if ($code === '') continue;
      if (isset($seenCode[$code]))
        out(['ok' => false, 'error' => "Mã KiotViet $code đang nằm ở hai dịch vụ: " . $seenCode[$code] . ' và ' . $r['name'] . '.'], 400);
      $seenCode[$code] = $r['name'];
    }
  }

  $pdo = db();
  $pdo->beginTransaction();
  $giu = [];
  $pdo->prepare("INSERT INTO settings (key, value) VALUES ('svc_groups', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      ->execute([json_encode(array_values($nhom), JSON_UNESCAPED_UNICODE)]);
  $up  = $pdo->prepare('UPDATE services SET name=?, kind=?, price=?, kv_codes=?, active=?, sort=?, wage=?, comm_pct=?, discountable=?, grp=?, note=?, duration=?, bookable=? WHERE id=?');
  $ins = $pdo->prepare('INSERT INTO services (name, kind, price, kv_codes, active, sort, wage, comm_pct, discountable, grp, note, duration, bookable) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
  foreach (array_values($rows) as $i => $r) {
    $codes = implode(',', array_filter(array_map(function ($c) { return trim($c); },
                                                 explode(',', (string)($r['kv_codes'] ?? '')))));
    $vals = [trim((string)$r['name']), $r['kind'], max(0, (int)($r['price'] ?? 0)), $codes,
             !empty($r['active']) ? 1 : 0, $i + 1, max(0, (int)($r['wage'] ?? 0)),
             max(0, min(100, round((float)($r['comm_pct'] ?? 0), 2))), !empty($r['discountable']) ? 1 : 0,
             isset($nhom[$r['grp'] ?? '']) ? $r['grp'] : $dauTien, mb_substr(trim((string)($r['note'] ?? '')), 0, 500),
             max(0, min(480, (int)($r['duration'] ?? 0))), !empty($r['bookable']) ? 1 : 0];
    if (!empty($r['id'])) { $up->execute(array_merge($vals, [(int)$r['id']])); $giu[] = (int)$r['id']; }
    else { $ins->execute($vals); $giu[] = (int)$pdo->lastInsertId(); }
  }
  $pdo->exec('UPDATE services SET active = 0 WHERE id NOT IN (' . implode(',', $giu ?: [0]) . ')');

  /* Xếp loại lại mọi lượt cũ theo bảng mới. */
  $pdo->exec('UPDATE visit_items SET kind = COALESCE((SELECT kind FROM services s WHERE s.id = visit_items.service_id), kind)
               WHERE kv_code IS NULL AND service_id IS NOT NULL');
  $pdo->exec("UPDATE visit_items SET kind = 'other', service_id = NULL WHERE kv_code IS NOT NULL");
  $set = $pdo->prepare('UPDATE visit_items SET kind = ?, service_id = ? WHERE kv_code = ?');
  foreach (mhKvMap() as $code => $m) $set->execute([$m['kind'], $m['id'], $code]);
  $pdo->commit();

  mhAudit($u['id'], 'services_save', count($rows) . ' dịch vụ');
  out(['ok' => true]);
}

case 'tiers': {
  mhRequireUser();
  out(['ok' => true, 'rows' => mhTiers(), 'round' => mhRoundCfg(), 'tier_disc' => mhTierDiscOn()]);
}

case 'tiers_save': {
  $u = mhRequireOwner();
  $rows = inp('rows', []);
  if (!is_array($rows) || !$rows) out(['ok' => false, 'error' => 'Phải có ít nhất một hạng.'], 400);
  foreach (array_values($rows) as $i => $r) {
    if (trim((string)($r['name'] ?? '')) === '') out(['ok' => false, 'error' => 'Hạng thứ ' . ($i + 1) . ' chưa có tên.'], 400);
  }
  $pdo = db();
  $pdo->beginTransaction();
  $giu = [];
  $up  = $pdo->prepare('UPDATE tiers SET name=?, color=?, min_cuts=?, min_spend=?, perks=?, sort=?, bday_gift=?, disc_pct=? WHERE id=?');
  $ins = $pdo->prepare('INSERT INTO tiers (name, color, min_cuts, min_spend, perks, sort, bday_gift, disc_pct) VALUES (?,?,?,?,?,?,?,?)');
  foreach (array_values($rows) as $i => $r) {
    $color = preg_match('/^#[0-9a-fA-F]{6}$/', (string)($r['color'] ?? '')) ? $r['color'] : '#888888';
    $vals = [trim((string)$r['name']), $color, max(0, (int)($r['min_cuts'] ?? 0)),
             max(0, (int)($r['min_spend'] ?? 0)), trim((string)($r['perks'] ?? '')), $i + 1,
             trim((string)($r['bday_gift'] ?? '')), max(0, min(100, (int)($r['disc_pct'] ?? 0)))];
    if (!empty($r['id'])) { $up->execute(array_merge($vals, [(int)$r['id']])); $giu[] = (int)$r['id']; }
    else { $ins->execute($vals); $giu[] = (int)$pdo->lastInsertId(); }
  }
  $pdo->exec('DELETE FROM tiers WHERE id NOT IN (' . implode(',', $giu) . ')');
  $pdo->commit();
  mhAudit($u['id'], 'tiers_save', implode(' / ', array_map(function ($r) { return $r['name']; }, $rows)));
  out(['ok' => true, 'rows' => mhTiers()]);
}

case 'programs': {
  $u = mhRequireUser();
  out(['ok' => true, 'rows' => mhPrograms(!mhIsOwner($u)), 'kinds' => MH_KINDS]);
}

case 'program_save': {
  $u = mhRequireOwner();
  $id    = (int)inp('id', 0);
  $name  = trim((string)inp('name', ''));
  $kind  = (string)inp('kind', 'cut');
  $start = (string)inp('start_date', '');
  $end   = (string)inp('end_date', '');
  $steps = inp('steps', []);
  if ($name === '') out(['ok' => false, 'error' => 'Đặt tên cho chương trình.'], 400);
  if ($kind !== 'any' && !isset(MH_KINDS[$kind])) out(['ok' => false, 'error' => 'Loại dịch vụ không đúng.'], 400);
  if (!validDate($start)) out(['ok' => false, 'error' => 'Chọn ngày bắt đầu.'], 400);
  if ($end !== '' && (!validDate($end) || $end < $start)) out(['ok' => false, 'error' => 'Ngày kết thúc phải sau ngày bắt đầu.'], 400);
  if (!is_array($steps) || !$steps) out(['ok' => false, 'error' => 'Thêm ít nhất một mốc quà.'], 400);
  $sach = []; $daCo = [];
  foreach ($steps as $s) {
    $at = (int)($s['at'] ?? 0); $gift = trim((string)($s['gift'] ?? ''));
    if ($at < 1 || $at > 500) out(['ok' => false, 'error' => 'Mốc phải là số lần từ 1 đến 500.'], 400);
    if ($gift === '') out(['ok' => false, 'error' => "Mốc $at chưa ghi quà gì."], 400);
    if (isset($daCo[$at])) out(['ok' => false, 'error' => "Mốc $at bị lặp."], 400);
    $daCo[$at] = true;
    $sach[] = ['at' => $at, 'gift' => $gift];
  }
  usort($sach, function ($a, $b) { return $a['at'] <=> $b['at']; });
  $vals = [$name, $kind, json_encode($sach, JSON_UNESCAPED_UNICODE), inp('repeat') ? 1 : 0,
           $start, $end, inp('active', 1) ? 1 : 0];
  if ($id) {
    db()->prepare('UPDATE programs SET name=?, kind=?, steps=?, repeat=?, start_date=?, end_date=?, active=? WHERE id=?')
        ->execute(array_merge($vals, [$id]));
  } else {
    $sort = (int)db()->query('SELECT COALESCE(MAX(sort),0)+1 FROM programs')->fetchColumn();
    db()->prepare('INSERT INTO programs (name, kind, steps, repeat, start_date, end_date, active, sort, created_at)
                   VALUES (?,?,?,?,?,?,?,?,?)')->execute(array_merge($vals, [$sort, time()]));
    $id = (int)db()->lastInsertId();
  }
  mhAudit($u['id'], 'program_save', "#$id $name");
  out(['ok' => true, 'id' => $id]);
}

/* Bật / tắt nhanh khuyến mãi hoặc chương trình quà — không phải mở form sửa.
   Tắt thì quầy không chọn được khuyến mãi đó / khách không tích thêm mốc quà
   nữa; bật lại là chạy tiếp (vẫn theo ngày bắt đầu – kết thúc đã đặt). */
case 'promo_toggle':
case 'program_toggle': {
  $u = mhRequireOwner();
  $bang = $action === 'promo_toggle' ? 'promos' : 'programs';
  $id = (int)inp('id', 0); $on = inp('active') ? 1 : 0;
  $st = db()->prepare("SELECT name FROM $bang WHERE id = ?"); $st->execute([$id]);
  $ten = $st->fetchColumn();
  if ($ten === false) out(['ok' => false, 'error' => 'Không tìm thấy — tải lại trang.'], 404);
  db()->prepare("UPDATE $bang SET active = ? WHERE id = ?")->execute([$on, $id]);
  mhAudit($u['id'], $action, "#$id $ten · " . ($on ? 'bật' : 'tắt'));
  out(['ok' => true, 'active' => $on]);
}

/* Chương trình đã trao quà thì chỉ tắt, không xoá — xoá là mất luôn lịch
   sử ai đã nhận gì. */
case 'program_del': {
  $u = mhRequireOwner();
  $id = (int)inp('id', 0);
  db()->beginTransaction();
  $st = db()->prepare('SELECT COUNT(*) FROM rewards_given WHERE program_id = ?');
  $st->execute([$id]);
  if ((int)$st->fetchColumn() > 0) {
    db()->prepare('UPDATE programs SET active = 0 WHERE id = ?')->execute([$id]);
    mhAudit($u['id'], 'program_off', "#$id");
    out(['ok' => true, 'kept' => true]);
  }
  db()->prepare('DELETE FROM programs WHERE id = ?')->execute([$id]);
  mhAudit($u['id'], 'program_del', "#$id");
  out(['ok' => true, 'kept' => false]);
}

/* ===== chủ quán: tổng quan & danh sách khách ===== */

case 'customers_all': {
  mhRequireOwner();
  out(['ok' => true, 'rows' => allCustomers(), 'tiers' => mhTiers(), 'barbers' => mhBarbers()]);
}

case 'dashboard': {
  mhRequireOwner();
  $today = mhToday();
  $month = date('Y-m');
  $all = allCustomers();

  $q = function (string $sql, array $a = []) { $st = db()->prepare($sql); $st->execute($a); return $st->fetch(); };
  $hom = $q('SELECT COUNT(*) n, COALESCE(SUM(amount),0) s FROM visits WHERE void_at IS NULL AND visit_date = ?', [$today]);
  $thg = $q('SELECT COUNT(*) n, COALESCE(SUM(amount),0) s, COALESCE(SUM(tip),0) t, COALESCE(SUM(discount),0) d,
                    COALESCE(SUM(pay_cash),0) cash, COALESCE(SUM(pay_transfer),0) ck
               FROM visits WHERE void_at IS NULL AND visit_date LIKE ?', [$month . '-%']);
  $huy = $q('SELECT COUNT(*) n FROM visits WHERE void_at >= ?', [strtotime($month . '-01')]);
  $moi = $q('SELECT COUNT(*) n FROM customers WHERE created_at >= ?', [strtotime($month . '-01')]);
  $qua = $q('SELECT COUNT(*) n FROM rewards_given WHERE given_at >= ?', [strtotime($month . '-01')]);

  $tierCount = []; $chuaHang = 0;
  foreach ($all as $c) if ($c['visits'] > 0) {
    if ($c['tier_id'] === null) { $chuaHang++; continue; }
    $tierCount[$c['tier_id']] = ($tierCount[$c['tier_id']] ?? 0) + 1;
  }

  $pending = [];
  foreach ($all as $c) if ($c['pending'])
    $pending[] = ['id' => $c['id'], 'name' => $c['name'], 'phone' => $c['phone'], 'gifts' => $c['pending'], 'last' => $c['last']];
  usort($pending, function ($a, $b) { return strcmp((string)$b['last'], (string)$a['last']); });

  /* Lượt quầy ghi mà đối soát không thấy hoá đơn KiotViet nào khớp. */
  $flagged = mhVisitList("v.void_at IS NULL AND v.flags LIKE '%NO_INVOICE%'", [], 50);

  /* Quầy ghi theo từng tài khoản trong tháng — thấy ngay nếu một tài
     khoản ghi nhiều bất thường. */
  $st = db()->prepare("SELECT u.name, COUNT(*) n FROM visits v JOIN users u ON u.id = v.created_by
                        WHERE v.void_at IS NULL AND v.visit_date LIKE ? AND v.source = 'counter'
                        GROUP BY u.id ORDER BY n DESC");
  $st->execute([$month . '-%']);
  $theoQuay = $st->fetchAll();                                // đọc ngay: $st còn dùng lại bên dưới

  /* Theo thợ, tháng này: lượt, khách, tiền dịch vụ, và bao nhiêu khách
     quay lại (đã từng cắt với chính thợ đó trước tháng này). */
  $st2 = db()->prepare("SELECT b.id, b.name, COUNT(v.id) n, COUNT(DISTINCT v.customer_id) k,
                               COALESCE(SUM(v.amount),0) s,
                               COUNT(DISTINCT CASE WHEN EXISTS (SELECT 1 FROM visits o
                                   WHERE o.customer_id = v.customer_id AND o.barber_id = v.barber_id
                                     AND o.void_at IS NULL AND o.visit_date < ?) THEN v.customer_id END) cu
                          FROM barbers b JOIN visits v ON v.barber_id = b.id
                         WHERE v.void_at IS NULL AND v.visit_date LIKE ?
                         GROUP BY b.id ORDER BY n DESC");
  $st2->execute([$month . '-01', $month . '-%']);
  $khongTho = $q("SELECT COUNT(*) n FROM visits WHERE void_at IS NULL AND barber_id IS NULL AND visit_date LIKE ?", [$month . '-%']);

  /* Sinh nhật tháng này của khách được quà, và khách được quà mà chưa
     có ngày sinh — để quầy nhớ hỏi. */
  $sinhNhat = []; $thieuNgay = 0;
  $hangById = [];
  foreach (mhTiers() as $t) $hangById[$t['id']] = $t;
  foreach ($all as $c) {
    if (!$c['bday_eligible']) continue;
    if ($c['birthday'] === '') { if ($c['visits']) $thieuNgay++; continue; }
    if (substr($c['birthday'], 0, 2) !== date('m')) continue;
    $sinhNhat[] = ['id' => $c['id'], 'name' => $c['name'], 'phone' => $c['phone'], 'birthday' => $c['birthday'],
                   'given' => $c['bday_given'], 'tier' => isset($hangById[$c['tier_id']]) ? mhTierPublic($hangById[$c['tier_id']]) : null];
  }
  usort($sinhNhat, function ($a, $b) { return strcmp($a['birthday'], $b['birthday']); });

  /* Két hôm nay: những lần chốt / rút bị lệch — chủ soát ngay ở Tổng quan. */
  $st = db()->prepare("SELECT kind, shift_name, who, diff FROM drawer_closes WHERE work_date = ? AND diff <> 0 ORDER BY closed_at");
  $st->execute([mhToday()]);
  $ketLech = array_map(function ($r) { return ['kind' => $r['kind'], 'shift_name' => $r['shift_name'], 'who' => $r['who'], 'diff' => (int)$r['diff']]; }, $st->fetchAll());

  $ket = mhDrawer();
  out(['ok' => true, 'ket_lech' => $ketLech,
       'ket' => ['expected' => $ket['expected_cash'], 'received' => $ket['received'], 'bills' => $ket['bills'], 'transfer' => $ket['transfer']],
       'birthdays' => $sinhNhat, 'bday_missing' => $thieuNgay,
       'barbers' => array_map(function ($r) {
         return ['id' => (int)$r['id'], 'name' => $r['name'], 'visits' => (int)$r['n'], 'customers' => (int)$r['k'],
                 'amount' => (int)$r['s'], 'returning' => (int)$r['cu']]; }, $st2->fetchAll()),
       'no_barber' => (int)$khongTho['n'],
       'today' => ['visits' => (int)$hom['n'], 'amount' => (int)$hom['s']],
       'month' => ['visits' => (int)$thg['n'], 'amount' => (int)$thg['s'], 'voided' => (int)$huy['n'],
                   'tip' => (int)$thg['t'], 'discount' => (int)$thg['d'], 'cash' => (int)$thg['cash'], 'transfer' => (int)$thg['ck'],
                   'new_customers' => (int)$moi['n'], 'gifts_given' => (int)$qua['n']],
       'customers' => count($all), 'no_tier' => $chuaHang,
       'tiers' => array_map(function ($t) use ($tierCount) {
         return mhTierPublic($t) + ['count' => $tierCount[$t['id']] ?? 0]; }, mhTiers()),
       'pending' => array_slice($pending, 0, 60), 'pending_total' => array_sum(array_map(function ($p) { return count($p['gifts']); }, $pending)),
       'flagged' => $flagged, 'by_user' => $theoQuay,
       'last_import' => mhSetting('last_import', ''),
       'last_backup' => json_decode(mhSetting('last_backup', 'null'), true),
       'reports_open' => (int)db()->query("SELECT COUNT(*) FROM bill_reports WHERE status = 'open'")->fetchColumn(),
       'bookings_today' => (int)$q("SELECT COUNT(*) n FROM bookings WHERE book_date = ? AND status IN ('booked','arrived','done')", [$today])['n'],
       'unconfirmed' => (int)$q("SELECT COUNT(*) n FROM bookings WHERE confirmed = 0 AND status = 'booked' AND book_date >= ?", [$today])['n'],
       'tasks_week' => taskWeek(), 'stock' => mhStockBrief(), 'charts' => dashCharts($today),
       'svc' => (function () use ($month) {
         $r = serviceReport($month . '-01', $month . '-31');
         $lam = array_sum(array_column($r['steps'], 'done')); $bo = array_sum(array_column($r['steps'], 'skip'));
         return ['bills' => $r['bills'], 'done' => $lam, 'skip' => $bo, 'rating' => $r['rating'],
                 'low' => count(array_filter($r['comments'], function ($c) { return $c['rating'] !== null && $c['rating'] <= 3; })),
                 'cancelled' => count($r['cancelled']), 'on' => mhStepsCfg()['on']];
       })()]);
}

/* ===== nhập file KiotViet =====

   Trình duyệt đã đọc file Excel và gom thành từng hoá đơn:
     {c: mã HĐ, t: 'YYYY-MM-DD HH:MM', p: SĐT, n: tên, k: mã KH, a: khách cần trả,
      x: thu khác (tip), m: tiền mặt, q: chuyển khoản + thẻ + ví,
      i: [[mã hàng, tên, SL, thành tiền, đơn giá, giảm giá dòng]]}

   Hoá đơn khách lẻ (không số) nhập thành hoá đơn không gắn khách — để sổ
   ngày và lương thợ của những ngày cũ đủ. Với mỗi hoá đơn có số điện thoại:
     – đã nhập hoá đơn này rồi              → bỏ qua (nhập lại file không đếm đôi)
     – khách có lượt quầy ghi CÙNG NGÀY     → khớp: gắn mã HĐ, lấy số tiền thật của KiotViet
     – không có                              → tạo lượt mới (quầy quên ghi, hoặc là lịch sử cũ)
   Sau đó, những lượt quầy ghi trong khoảng ngày của file mà không khớp
   hoá đơn nào → gắn cờ NO_INVOICE cho chủ xem.

   commit = false thì chạy y hệt rồi ROLLBACK — con số xem trước chính là
   con số sẽ ghi, không phải một phép tính riêng dễ lệch. */
case 'import': {
  $u = mhRequireOwner();
  $inv = inp('invoices', []);
  $commit = (bool)inp('commit', false);
  if (!is_array($inv) || !$inv) out(['ok' => false, 'error' => 'File không có hoá đơn nào.'], 400);

  $map = mhKvMap();
  $pdo = db();
  $pdo->exec('BEGIN IMMEDIATE');       // câu đầu tiên bên dưới là câu đọc: xin quyền ghi ngay, khỏi bị máy khác chen vào

  $n = ['invoices' => count($inv), 'walkin' => 0, 'dup' => 0, 'linked' => 0, 'created' => 0,
        'new_customers' => 0, 'amount_created' => 0];
  $unmapped = []; $dung = []; $min = null; $max = null;
  $thoCache = []; $thoMoi = []; $n['barber_filled'] = 0;
  $thoTruoc = (int)$pdo->query('SELECT COALESCE(MAX(id), 0) FROM barbers')->fetchColumn();
  $fillTho  = $pdo->prepare('UPDATE visits SET barber_id = ? WHERE kv_invoice = ? AND barber_id IS NULL');

  $findDup  = $pdo->prepare('SELECT 1 FROM visits WHERE kv_invoice = ?');
  $findSame = $pdo->prepare("SELECT id FROM visits WHERE customer_id = ? AND visit_date = ? AND kv_invoice IS NULL
                               AND void_at IS NULL AND source IN ('counter','owner') ORDER BY id");
  /* Lượt quầy ghi kiểu cũ (chưa có tiền trả) thì lấy số tiền của KiotViet;
     hoá đơn bán bằng app (đã có tiền trả) thì giữ số của app. */
  $link     = $pdo->prepare('UPDATE visits SET kv_invoice = ?,
                               amount = CASE WHEN pay_cash + pay_transfer = 0 THEN ? ELSE amount END,
                               tip = CASE WHEN pay_cash + pay_transfer = 0 THEN ? ELSE tip END,
                               pay_cash = CASE WHEN pay_cash + pay_transfer = 0 THEN ? ELSE pay_cash END,
                               pay_transfer = CASE WHEN pay_cash + pay_transfer = 0 THEN ? ELSE pay_transfer END,
                               close_id = CASE WHEN pay_cash + pay_transfer = 0 THEN 0 ELSE close_id END
                             WHERE id = ?');
  $insV     = $pdo->prepare("INSERT INTO visits (customer_id, visit_date, visit_time, amount, subtotal, discount, tip, pay_cash, pay_transfer,
                                                 source, kv_invoice, barber_id, created_at, created_by, close_id)
                             VALUES (?,?,?,?,?,?,?,?,?,'import',?,?,?,?,0)");
  $insI     = $pdo->prepare('INSERT INTO visit_items (visit_id, service_id, kv_code, name, kind, qty, price, list_price, disc) VALUES (?,?,?,?,?,?,?,?,?)');
  /* Hoá đơn đã nhập bằng bản app trước (chưa đọc cột tiền mặt / chuyển
     khoản / thu khác): nhập lại file là điền bù. */
  $fillPay  = $pdo->prepare('UPDATE visits SET amount = ?, tip = ?, pay_cash = ?, pay_transfer = ?,
                               subtotal = CASE WHEN subtotal = 0 THEN ? ELSE subtotal END,
                               discount = CASE WHEN subtotal = 0 THEN ? ELSE discount END
                             WHERE kv_invoice = ? AND source = \'import\' AND pay_cash + pay_transfer = 0 AND tip = 0');
  $n['pay_filled'] = 0;
  /* Từ ngày quán bắt đầu bán bằng app, hoá đơn khách lẻ của KiotViet (không
     số điện thoại, không khớp được với ai) mà nhập vào là trùng với hoá đơn
     khách lẻ quầy đã lập trên app — bỏ qua, không thì doanh thu và tiền tủ
     bị cộng hai lần. */
  $banApp = $pdo->query("SELECT MIN(visit_date) FROM visits WHERE source IN ('counter','owner') AND pay_cash + pay_transfer > 0")->fetchColumn() ?: null;
  $n['walkin_skipped'] = 0;

  foreach ($inv as $h) {
    $code  = trim((string)($h['c'] ?? ''));
    $phone = mhPhone((string)($h['p'] ?? ''));
    $t     = (string)($h['t'] ?? '');
    if ($code === '' || !preg_match('/^(\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}))?/', $t, $m)) continue;
    $date = $m[1]; $time = $m[2] ?? '';
    $khachLe = strlen($phone) < 9;

    $bid = mhBarberFromKv((string)($h['b'] ?? ''), $thoCache, $thoMoi);
    /* Tiền: "khách cần trả" của KiotViet gồm cả thu khác (tip) — tách ra. */
    $tip    = max(0, (int)round((float)($h['x'] ?? 0)));
    $amount = (int)round((float)($h['a'] ?? 0)) - $tip;
    $cash   = (int)round((float)($h['m'] ?? 0));
    $ck     = (int)round((float)($h['q'] ?? 0));
    $sub    = 0;
    foreach ((array)($h['i'] ?? []) as $it)
      $sub += isset($it[4]) ? (int)round((float)$it[4]) * max(1, (int)($it[2] ?? 1)) : (int)round((float)($it[3] ?? 0));
    if ($sub < $amount) $sub = $amount;

    $findDup->execute([$code]);
    if ($findDup->fetchColumn()) {
      $n['dup']++;
      /* Hoá đơn đã nhập từ trước khi app biết đọc cột thợ / cột tiền: nhập
         lại cùng file là điền bù cho các lượt cũ. */
      if ($bid) { $fillTho->execute([$bid, $code]); $n['barber_filled'] += $fillTho->rowCount(); }
      if ($cash + $ck > 0 || $tip > 0) {
        $fillPay->execute([$amount, $tip, $cash, $ck, $sub, $sub - $amount, $code]);
        $n['pay_filled'] += $fillPay->rowCount();
      }
      continue;
    }

    if ($khachLe && $banApp !== null && $date >= $banApp) { $n['walkin_skipped']++; continue; }
    if ($khachLe) {
      /* Khách lẻ: không đụng gì tới hạng hay đối soát, chỉ thêm doanh thu. */
      $n['walkin']++;
      $insV->execute([null, $date, $time, $amount, $sub, $sub - $amount, $tip, $cash, $ck, $code, $bid, time(), $u['id']]);
      $vid = (int)$pdo->lastInsertId();
      foreach ((array)($h['i'] ?? []) as $it) {
        $kv = mb_strtoupper(trim((string)($it[0] ?? '')));
        $mm = $map[$kv] ?? null;
        $insI->execute([$vid, $mm ? $mm['id'] : null, $kv ?: null, (string)($it[1] ?? ''), $mm ? $mm['kind'] : 'other',
                        max(1, (int)($it[2] ?? 1)), (int)round((float)($it[3] ?? 0)),
                        (int)round((float)($it[4] ?? 0)), (int)round((float)($it[5] ?? 0))]);
      }
      $n['amount_created'] += $amount;
      continue;
    }
    if ($min === null || $date < $min) $min = $date;
    if ($max === null || $date > $max) $max = $date;

    $c = mhEnsureCustomer($phone, trim((string)($h['n'] ?? '')), $u['id'], trim((string)($h['k'] ?? '')));
    if ($c['_new']) $n['new_customers']++;

    $findSame->execute([$c['id'], $date]);
    $vid = null;
    foreach ($findSame->fetchAll(PDO::FETCH_COLUMN) as $cand)
      if (!isset($dung[(int)$cand])) { $vid = (int)$cand; break; }

    if ($vid) {
      $dung[$vid] = true;
      $link->execute([$code, $amount, $tip, $cash, $ck, $vid]);
      if ($bid) $pdo->prepare('UPDATE visits SET barber_id = ? WHERE id = ? AND barber_id IS NULL')->execute([$bid, $vid]);
      mhDelFlag($vid, 'NO_INVOICE');
      $n['linked']++;
      continue;
    }

    $insV->execute([$c['id'], $date, $time, $amount, $sub, $sub - $amount, $tip, $cash, $ck, $code, $bid, time(), $u['id']]);
    $vid = (int)$pdo->lastInsertId();
    foreach ((array)($h['i'] ?? []) as $it) {
      $kv = mb_strtoupper(trim((string)($it[0] ?? '')));
      $mm = $map[$kv] ?? null;
      if (!$mm && $kv !== '') {
        $unmapped[$kv] = $unmapped[$kv] ?? ['code' => $kv, 'name' => (string)($it[1] ?? ''), 'count' => 0];
        $unmapped[$kv]['count']++;
      }
      $insI->execute([$vid, $mm ? $mm['id'] : null, $kv ?: null, (string)($it[1] ?? ''),
                      $mm ? $mm['kind'] : 'other', max(1, (int)($it[2] ?? 1)), (int)round((float)($it[3] ?? 0)),
                      (int)round((float)($it[4] ?? 0)), (int)round((float)($it[5] ?? 0))]);
    }
    $n['created']++;
    $n['amount_created'] += $amount;
  }

  /* Thợ mới lấy từ file: chỉ để "đang làm" (hiện ở quầy) nếu có hoá đơn
     trong 60 ngày gần đây — nhập file 2019 thì thợ đã nghỉ từ lâu không
     được hiện ra cho quầy chọn. */
  if ($thoMoi) {
    $pdo->prepare('UPDATE barbers SET active = CASE WHEN EXISTS (SELECT 1 FROM visits v WHERE v.barber_id = barbers.id
                     AND v.visit_date >= ?) THEN active ELSE 0 END WHERE id > ?')
        ->execute([date('Y-m-d', strtotime('-60 days')), $thoTruoc]);
    $st = $pdo->prepare('SELECT name, active FROM barbers WHERE id > ? ORDER BY active DESC, id');
    $st->execute([$thoTruoc]);
    $thoMoi = array_map(function ($b) { return $b['name'] . ($b['active'] ? '' : ' (đã nghỉ)'); }, $st->fetchAll());
  }

  /* Lượt quầy ghi trong khoảng ngày của file mà không khớp hoá đơn nào. */
  $orphans = [];
  if ($min !== null) {
    $orphans = mhVisitList("v.void_at IS NULL AND v.kv_invoice IS NULL AND v.source IN ('counter','owner')
                            AND v.visit_date BETWEEN ? AND ?", [$min, $max], 500);
    foreach ($orphans as $o) mhAddFlag($o['id'], 'NO_INVOICE');
  }

  /* Khách tạo từ file thì "ngày tham gia" là lần đầu ghé trong KiotViet,
     không phải hôm nay — không thì tổng quan báo 500 khách mới tháng này. */
  $pdo->exec("UPDATE customers SET created_at = MIN(created_at,
                COALESCE((SELECT CAST(strftime('%s', MIN(visit_date)) AS INTEGER) - 25200
                            FROM visits WHERE customer_id = customers.id), created_at))");

  $n['range'] = [$min, $max];
  if ($commit) {
    $pdo->exec('COMMIT');
    $pdo->prepare("INSERT INTO settings (key, value) VALUES ('last_import', ?)
                   ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        ->execute([date('d/m/Y H:i') . " · $min → $max"]);
    mhAudit($u['id'], 'import', json_encode($n, JSON_UNESCAPED_UNICODE));
  } else {
    $pdo->exec('ROLLBACK');
  }
  out(['ok' => true, 'committed' => $commit, 'stats' => $n, 'barbers_new' => $thoMoi,
       'unmapped' => array_values($unmapped), 'orphans' => $orphans]);
}

/* ===== khuyến mãi ===== */

case 'promos': {
  mhRequireOwner();
  $dung = [];
  foreach (db()->query('SELECT promo_id, COUNT(*) n FROM visits WHERE promo_id IS NOT NULL AND void_at IS NULL GROUP BY promo_id')->fetchAll() as $r)
    $dung[(int)$r['promo_id']] = (int)$r['n'];
  out(['ok' => true, 'rows' => mhPromos(false), 'used' => $dung,
       'services' => array_map(function ($s) { return ['id' => $s['id'], 'name' => $s['name'], 'grp' => $s['grp'], 'active' => $s['active'], 'discountable' => $s['discountable']]; }, mhServices(false)),
       'groups' => mhGroups()]);
}

case 'promo_save': {
  $u = mhRequireOwner();
  $id = (int)inp('id', 0);
  $name = trim((string)inp('name', ''));
  $kind = inp('kind') === 'amt' ? 'amt' : 'pct';
  $val  = (int)inp('value', 0);
  $start = (string)inp('start_date', ''); $end = (string)inp('end_date', '');
  if ($name === '') out(['ok' => false, 'error' => 'Đặt tên cho khuyến mãi.'], 400);
  if ($kind === 'pct' && ($val < 1 || $val > 100)) out(['ok' => false, 'error' => 'Giảm % phải từ 1 đến 100.'], 400);
  if ($kind === 'amt' && ($val < 1000 || $val > 10000000)) out(['ok' => false, 'error' => 'Số tiền giảm từ 1.000đ.'], 400);
  if ($start !== '' && !validDate($start)) out(['ok' => false, 'error' => 'Ngày bắt đầu không đúng.'], 400);
  if ($end !== '' && (!validDate($end) || ($start !== '' && $end < $start))) out(['ok' => false, 'error' => 'Ngày kết thúc phải sau ngày bắt đầu.'], 400);
  /* Điều kiện: dịch vụ, thứ, khung giờ, hoá đơn tối thiểu, khách mới, mỗi khách một lần. */
  $svIds = array_column(mhServices(false), 'id');
  $svc = array_values(array_intersect(array_map('intval', (array)inp('svc', [])), $svIds));
  $wd = array_values(array_unique(array_filter(array_map('intval', (array)inp('wd', [])), function ($d) { return $d >= 0 && $d <= 6; })));
  sort($wd);
  if (count($wd) === 7) $wd = [];
  $gio = function ($t) { $t = trim((string)$t); return preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $t) ? $t : ''; };
  $tf = $gio(inp('time_from', '')); $tt = $gio(inp('time_to', ''));
  if ($tf !== '' && $tt !== '' && $tt <= $tf) out(['ok' => false, 'error' => 'Giờ kết thúc phải sau giờ bắt đầu.'], 400);
  $minT = max(0, min(100000000, (int)inp('min_total', 0)));
  $vals = [$name, $kind, $val, $start, $end, inp('active', 1) ? 1 : 0,
           implode(',', $svc), implode(',', $wd), $tf, $tt, $minT, inp('new_only') ? 1 : 0, inp('once_per') ? 1 : 0,
           mb_substr(trim((string)inp('cond_note', '')), 0, 500), mb_substr(trim((string)inp('pitch', '')), 0, 500)];
  $cot = 'name=?, kind=?, value=?, start_date=?, end_date=?, active=?, svc_ids=?, weekdays=?, time_from=?, time_to=?, min_total=?, new_only=?, once_per=?, cond_note=?, pitch=?';
  if ($id) db()->prepare("UPDATE promos SET $cot WHERE id=?")->execute(array_merge($vals, [$id]));
  else {
    $sort = (int)db()->query('SELECT COALESCE(MAX(sort),0)+1 FROM promos')->fetchColumn();
    db()->prepare('INSERT INTO promos (name, kind, value, start_date, end_date, active, svc_ids, weekdays, time_from, time_to,
                                       min_total, new_only, once_per, cond_note, pitch, sort, created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        ->execute(array_merge($vals, [$sort, time()]));
  }
  mhAudit($u['id'], 'promo_save', $name . ' · ' . ($kind === 'pct' ? "$val%" : $val . 'đ'));
  out(['ok' => true, 'rows' => mhPromos(false)]);
}

case 'promo_del': {
  $u = mhRequireOwner();
  db()->prepare('DELETE FROM promos WHERE id = ?')->execute([(int)inp('id', 0)]);
  mhAudit($u['id'], 'promo_del', '#' . (int)inp('id', 0));
  out(['ok' => true, 'rows' => mhPromos(false)]);
}

/* ===== lương ===== */

/* Tháng đã chốt thì trả đúng bảng đã chốt; chưa chốt thì tính theo mức
   tiền công đang đặt. */
case 'payroll': {
  mhRequireOwner();
  $m = (string)inp('month', date('Y-m'));
  if (!preg_match('/^\d{4}-\d{2}$/', $m)) out(['ok' => false, 'error' => 'Tháng không đúng.'], 400);
  $st = db()->prepare('SELECT p.*, u.name AS by_name FROM payroll_closed p LEFT JOIN users u ON u.id = p.closed_by WHERE month = ?');
  $st->execute([$m]);
  if ($c = $st->fetch()) {
    $d = json_decode($c['data'], true) ?: [];
    out(['ok' => true, 'closed' => ['at' => (int)$c['closed_at'], 'by' => $c['by_name']]] + $d);
  }
  out(mhPayOut($m));
}

case 'payroll_adjust_add': {
  $u = mhRequireOwner();
  $m = (string)inp('month', ''); $bid = (int)inp('barber_id', 0);
  if (!preg_match('/^\d{4}-\d{2}$/', $m)) out(['ok' => false, 'error' => 'Tháng không đúng.'], 400);
  if (!in_array($bid, array_column(mhBarbers(), 'id'), true)) out(['ok' => false, 'error' => 'Không có thợ này.'], 400);
  $x = mhPayAdjInput();
  db()->beginTransaction();
  mhPayClosedOr409($m);
  /* Khoản mới xuống cuối mục. */
  $st = db()->prepare('SELECT COALESCE(MAX(sort), 0) FROM payroll_adjust WHERE month = ? AND barber_id = ?');
  $st->execute([$m, $bid]);
  db()->prepare('INSERT INTO payroll_adjust (month, barber_id, label, amount, qty, rate, recurring, note, grp, sort, created_at, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      ->execute([$m, $bid, $x['label'], $x['amount'], $x['qty'], $x['rate'], $x['recurring'], $x['note'], $x['grp'], (int)$st->fetchColumn() + 1, time(), $u['id']]);
  mhAudit($u['id'], 'payroll_adjust', "$m thợ #$bid · {$x['label']} · {$x['amount']}");
  out(mhPayOut($m));
}

/* Sửa một khoản: nội dung, số lượng, đơn giá, cộng/trừ, hằng tháng/1 lần, ghi chú. */
case 'payroll_adjust_save': {
  $u = mhRequireOwner();
  db()->beginTransaction();
  $st = db()->prepare('SELECT * FROM payroll_adjust WHERE id = ?'); $st->execute([(int)inp('id', 0)]);
  $a = $st->fetch();
  if (!$a) out(['ok' => false, 'error' => 'Không tìm thấy.'], 404);
  mhPayClosedOr409($a['month']);
  $x = mhPayAdjInput();
  db()->prepare('UPDATE payroll_adjust SET label = ?, amount = ?, qty = ?, rate = ?, recurring = ?, note = ?, grp = ? WHERE id = ?')
      ->execute([$x['label'], $x['amount'], $x['qty'], $x['rate'], $x['recurring'], $x['note'], $x['grp'], (int)$a['id']]);
  mhAudit($u['id'], 'payroll_adjust_edit', $a['month'] . " thợ #{$a['barber_id']} · {$a['label']} {$a['amount']} → {$x['label']} {$x['amount']}");
  out(mhPayOut($a['month']));
}

/* Đổi thứ tự (kéo thả): nhận danh sách id của MỘT mục theo thứ tự mới. Mọi
   id phải cùng tháng, cùng thợ, cùng mục (IV cộng / V trừ). */
case 'payroll_adjust_order': {
  mhRequireOwner();
  $ids = array_values(array_unique(array_map('intval', (array)inp('ids', []))));
  if (!$ids || count($ids) > 200) out(['ok' => false, 'error' => 'Không có khoản nào.'], 400);
  db()->beginTransaction();
  $st = db()->prepare('SELECT id, month, barber_id, amount FROM payroll_adjust WHERE id IN (' . implode(',', array_fill(0, count($ids), '?')) . ')');
  $st->execute($ids);
  $rows = $st->fetchAll();
  if (count($rows) !== count($ids)) out(['ok' => false, 'error' => 'Có khoản đã bị xoá — tải lại trang.'], 409);
  $k = fn($r) => $r['month'] . '|' . $r['barber_id'] . '|' . ((int)$r['amount'] > 0 ? '+' : '-');
  if (count(array_unique(array_map($k, $rows))) !== 1) out(['ok' => false, 'error' => 'Chỉ đổi chỗ trong cùng một mục.'], 400);
  $a = $rows[0];
  mhPayClosedOr409($a['month']);
  /* Các khoản còn lại của mục (nếu máy đang xem thiếu) xếp sau. */
  $st = db()->prepare('SELECT id FROM payroll_adjust WHERE month = ? AND barber_id = ? AND amount ' . ((int)$a['amount'] > 0 ? '> 0' : '< 0') . ' ORDER BY sort, id');
  $st->execute([$a['month'], $a['barber_id']]);
  $tat = array_map('intval', $st->fetchAll(PDO::FETCH_COLUMN));
  $thuTu = array_merge($ids, array_values(array_diff($tat, $ids)));
  $up = db()->prepare('UPDATE payroll_adjust SET sort = ? WHERE id = ?');
  foreach ($thuTu as $n => $id) $up->execute([$n + 1, $id]);
  out(mhPayOut($a['month']));
}

case 'payroll_adjust_del': {
  $u = mhRequireOwner();
  db()->beginTransaction();
  $st = db()->prepare('SELECT * FROM payroll_adjust WHERE id = ?'); $st->execute([(int)inp('id', 0)]);
  $a = $st->fetch();
  if (!$a) out(['ok' => false, 'error' => 'Không tìm thấy.'], 404);
  mhPayClosedOr409($a['month']);
  db()->prepare('DELETE FROM payroll_adjust WHERE id = ?')->execute([(int)$a['id']]);
  mhAudit($u['id'], 'payroll_adjust_del', $a['month'] . ' · ' . $a['label'] . ' · ' . $a['amount']);
  out(mhPayOut($a['month']));
}

/* Chép các khoản "hằng tháng" (tiền xăng, bảo hiểm, cafe…) từ tháng gần
   nhất có các khoản đó sang tháng này — một thợ, hoặc barber_id = 0 là mọi
   thợ đang làm. */
case 'payroll_adjust_copy': {
  $u = mhRequireOwner();
  $m = (string)inp('month', ''); $bid = (int)inp('barber_id', 0);
  if (!preg_match('/^\d{4}-\d{2}$/', $m)) out(['ok' => false, 'error' => 'Tháng không đúng.'], 400);
  db()->beginTransaction();
  mhPayClosedOr409($m);
  $n = 0; $coGoc = false;
  foreach ($bid ? [$bid] : array_column(mhBarbers(true), 'id') as $b) {
    [$tu, $ds] = mhPayRecurMissing($m, $b);
    if ($tu === null) continue;
    $coGoc = true;
    if (!$ds) continue;
    $mx = db()->prepare('SELECT COALESCE(MAX(sort), 0) FROM payroll_adjust WHERE month = ? AND barber_id = ?');
    $mx->execute([$m, $b]); $thu = (int)$mx->fetchColumn();
    $ins = db()->prepare('INSERT INTO payroll_adjust (month, barber_id, label, amount, qty, rate, recurring, note, grp, sort, created_at, created_by) VALUES (?,?,?,?,?,?,1,?,?,?,?,?)');
    foreach ($ds as $a)
      $ins->execute([$m, $b, $a['label'], $a['amount'], $a['qty'], $a['rate'], $a['note'], $a['grp'], ++$thu, time(), $u['id']]);
    $n += count($ds);
    mhAudit($u['id'], 'payroll_adjust', "$m thợ #$b · chép " . count($ds) . " khoản hằng tháng từ $tu");
  }
  if (!$coGoc) out(['ok' => false, 'error' => 'Chưa có khoản nào đánh dấu "hằng tháng" ở các tháng trước.'], 404);
  out(['copied' => $n] + mhPayOut($m));
}

case 'payroll_kpi_save': {
  $u = mhRequireOwner();
  $m = (string)inp('month', ''); $bid = (int)inp('barber_id', 0);
  if (!preg_match('/^\d{4}-\d{2}$/', $m)) out(['ok' => false, 'error' => 'Tháng không đúng.'], 400);
  if (!in_array($bid, array_column(mhBarbers(), 'id'), true)) out(['ok' => false, 'error' => 'Không có thợ này.'], 400);
  db()->beginTransaction();
  mhPayClosedOr409($m);
  $v = array_map(function ($k) { return max(0, (int)inp($k, 0)); }, ['cuts' => 'cuts', 'combo' => 'combo', 'chem' => 'chem', 'prod' => 'prod']);
  db()->prepare('INSERT OR REPLACE INTO payroll_kpi (month, barber_id, cuts, combo, chem, prod) VALUES (?,?,?,?,?,?)')
      ->execute([$m, $bid, $v['cuts'], $v['combo'], $v['chem'], $v['prod']]);
  mhAudit($u['id'], 'payroll_kpi', "$m thợ #$bid · " . json_encode($v));
  out(mhPayOut($m));
}

/* ===== két & giao ca ===== */

/* Khoản ngoài luồng: − chi ra (mua đá…), + thu vào; chủ rút tiền giữa ca
   (kind rut, ghi số âm). Vào két đang mở. */
case 'cash_move_add': {
  $u = mhRequireUser();
  $kind = inp('kind') === 'rut' ? 'rut' : 'move';
  if ($kind === 'rut' && !mhIsOwner($u)) out(['ok' => false, 'error' => 'Chỉ chủ quán rút tiền khỏi két.'], 403);
  $amt = (int)inp('amount', 0); $note = trim((string)inp('note', ''));
  if ($kind === 'rut') { $amt = -abs($amt); if ($note === '') $note = 'Chủ rút tiền'; }
  if ($amt === 0 || abs($amt) > 50000000) out(['ok' => false, 'error' => 'Nhập số tiền.'], 400);
  if ($note === '') out(['ok' => false, 'error' => 'Ghi nội dung (mua đá, thu hộ…).'], 400);
  db()->prepare('INSERT INTO cash_moves (move_date, amount, note, kind, created_at, created_by) VALUES (?,?,?,?,?,?)')
      ->execute([mhToday(), $amt, mb_substr($note, 0, 200), $kind, time(), $u['id']]);
  mhAudit($u['id'], $kind === 'rut' ? 'cash_withdraw' : 'cash_move', "$note · $amt");
  out(['ok' => true, 'drawer' => mhDrawer()]);
}

/* Chỉ bỏ được khoản còn trong két đang mở — khoản đã chốt nằm trong biên
   bản, bỏ đi là biên bản không còn khớp với thứ người đếm đã thấy. */
case 'cash_move_del': {
  $u = mhRequireOwner();
  db()->beginTransaction();             // quầy đang chốt ca thì đợi — khoản đã vào biên bản là không bỏ được nữa
  $st = db()->prepare('SELECT * FROM cash_moves WHERE id = ?'); $st->execute([(int)inp('id', 0)]);
  $m = $st->fetch();
  if (!$m || $m['void_at'] !== null) out(['ok' => false, 'error' => 'Không tìm thấy.'], 404);
  if ($m['close_id'] !== null) out(['ok' => false, 'error' => 'Khoản này đã chốt vào biên bản ca — không bỏ được nữa.'], 409);
  db()->prepare('UPDATE cash_moves SET void_at = ?, void_by = ? WHERE id = ?')->execute([time(), $u['id'], $m['id']]);
  mhAudit($u['id'], 'cash_move_del', $m['move_date'] . ' · ' . $m['note'] . ' · ' . $m['amount']);
  out(['ok' => true, 'drawer' => mhDrawer()]);
}

/* Chủ chỉnh tiền đầu ca: gõ số ĐÚNG đang nằm trong két lúc đầu ca, máy ghi
   phần chênh thành một khoản "chỉnh" — biên bản cũ giữ nguyên. */
case 'cash_adjust': {
  $u = mhRequireOwner();
  $moi = (int)inp('amount', -1);
  if ($moi < 0 || $moi > 100000000) out(['ok' => false, 'error' => 'Số tiền đầu ca không hợp lệ.'], 400);
  $pdo = db();
  $pdo->exec('BEGIN IMMEDIATE');
  try {
    $d = mhDrawer();
    $cu = $d['opening_cash'] + $d['adjust_cash'];
    if (inp('from') !== null && (int)inp('from') !== $cu) {
      $pdo->exec('ROLLBACK');
      out(['ok' => false, 'code' => 'changed', 'error' => 'Tiền đầu ca vừa đổi thành ' . number_format($cu, 0, ',', '.') . 'đ — xem lại rồi chỉnh.'], 409);
    }
    if ($moi === $cu) { $pdo->exec('ROLLBACK'); out(['ok' => false, 'error' => 'Số này đúng bằng tiền đầu ca hiện tại rồi.'], 400); }
    $ghi = trim((string)inp('note', ''));
    $ly = 'Chỉnh đầu ca ' . number_format($cu, 0, ',', '.') . 'đ → ' . number_format($moi, 0, ',', '.') . 'đ' . ($ghi !== '' ? ' · ' . mb_substr($ghi, 0, 150) : '');
    $pdo->prepare("INSERT INTO cash_moves (move_date, amount, note, kind, created_at, created_by) VALUES (?,?,?,'dc',?,?)")
        ->execute([mhToday(), $moi - $cu, $ly, time(), $u['id']]);
    $pdo->exec('COMMIT');
  } catch (Throwable $e) { try { $pdo->exec('ROLLBACK'); } catch (Throwable $e2) {} throw $e; }
  mhAudit($u['id'], 'cash_adjust', $ly);
  out(['ok' => true, 'drawer' => mhDrawer()]);
}

case 'drawer': {
  $u = mhRequireUser();
  $phieu = mhTickets("t.status = 'open'", []);
  out(['ok' => true, 'drawer' => mhDrawer(), 'moves' => mhDrawerMoves(null),
       'bills' => mhCheSdt(mhVisitList('v.close_id IS NULL AND v.void_at IS NULL', [], 300), $u),
       'people' => mhDrawerPeople(), 'shifts' => MH_CA, 'shift_now' => mhCaTheoGio(), 'me' => $u['name'],
       'tip_monthly' => mhTipMonthly(), 'tickets_open' => count($phieu), 'now' => time(), 'quick' => mhMoveQuick(),
       'closes' => array_map('mhCloseRow', (function () {
         $st = db()->prepare('SELECT * FROM drawer_closes WHERE work_date = ? ORDER BY closed_at DESC'); $st->execute([mhToday()]); return $st->fetchAll(); })())]);
}

/* Nhận ca: người vào ca đếm két, đối chiếu với số ca trước để lại. */
case 'drawer_open': {
  $u = mhRequireUser();
  $ai = ketNguoi($u); $ca = ketCa(); $dem = ketDem();
  $pdo = db();
  $pdo->exec('BEGIN IMMEDIATE');
  try {
    $d = mhDrawer();
    if ($d['received']) {
      $pdo->exec('ROLLBACK');
      $r = $d['received'];
      out(['ok' => false, 'code' => 'received', 'error' => $r['shift_name'] . ' (' . $r['who'] . ' nhận lúc ' . date('H:i', $r['at'])
           . ') chưa chốt — chốt ca đó trước rồi mới nhận ca mới.'], 409);
    }
    ketKhop($d, 'nhận ca');
    $ghi = ketGhiChu($dem - $d['expected_cash']);
    $now = time();
    $pdo->prepare('INSERT INTO drawer_opens (work_date, shift_name, who, user_id, at, cash_expected, cash_counted, note) VALUES (?,?,?,?,?,?,?,?)')
        ->execute([mhToday($now), $ca, $ai, $u['id'], $now, $d['expected_cash'], $dem, $ghi]);
    $pdo->exec('COMMIT');
  } catch (Throwable $e) { try { $pdo->exec('ROLLBACK'); } catch (Throwable $e2) {} throw $e; }
  mhAudit($u['id'], 'drawer_open', "$ca · $ai · két {$d['expected_cash']} đếm $dem");
  out(['ok' => true, 'kind' => 'open', 'shift_name' => $ca, 'who' => $ai, 'expected_cash' => $d['expected_cash'],
       'counted_cash' => $dem, 'diff' => $dem - $d['expected_cash']]);
}

case 'drawer_close': {
  $u = mhRequireUser();
  $r = ketChot($u, 'close', ketNguoi($u), ketCa(), ketDem(), 0, 'chốt ca');
  mhAudit($u['id'], 'drawer_close', "#{$r['id']} {$r['shift_name']} · {$r['who']} · phải có {$r['expected_cash']} đếm {$r['counted_cash']}");
  out($r);
}

/* Rút két cuối ngày (chủ): đếm, mang tiền về, để lại tiền mặc định cho sáng mai. */
case 'drawer_rut': {
  $u = mhRequireOwner();
  $dem = ketDem();
  $de = (int)inp('keep_cash', -1);
  if ($de < 0 || $de > $dem) out(['ok' => false, 'error' => 'Tiền để lại phải từ 0 tới số đếm được.'], 400);
  $r = ketChot($u, 'rut', $u['name'], '', $dem, $de, 'rút két');
  mhAudit($u['id'], 'drawer_rut', "#{$r['id']} phải có {$r['expected_cash']} đếm $dem để lại $de");
  out($r);
}

/* Một biên bản: con số chụp lúc chốt + hoá đơn, khoản ngoài luồng, lần nhận ca. */
case 'drawer_get': {
  $u = mhRequireUser();
  $st = db()->prepare('SELECT c.*, u.name AS by_name FROM drawer_closes c LEFT JOIN users u ON u.id = c.user_id WHERE c.id = ?');
  $st->execute([(int)inp('id', 0)]);
  $c = $st->fetch();
  if (!$c) out(['ok' => false, 'error' => 'Không tìm thấy biên bản.'], 404);
  if (!mhIsOwner($u) && $c['work_date'] !== mhToday()) out(['ok' => false, 'error' => 'Quầy chỉ xem biên bản hôm nay.'], 403);
  $st = db()->prepare('SELECT * FROM drawer_opens WHERE close_id = ? ORDER BY at');
  $st->execute([(int)$c['id']]);
  $bills = mhCheSdt(mhVisitList('v.close_id = ?', [(int)$c['id']], 500), $u);
  out(['ok' => true, 'close' => mhCloseRow($c), 'opens' => array_map('mhOpenRow', $st->fetchAll()),
       'moves' => mhDrawerMoves((int)$c['id']), 'bills' => $bills]);
}

/* ===== chấm công ===== */

/* Mã 6 số cho màn hình ở quầy. Chỉ chủ và tài khoản quầy xem được — ai cũng
   gọi được thì ngồi nhà cũng lấy được mã. Kèm danh sách hôm nay ai đang làm. */
case 'cc_code': {
  $u = mhRequireUser();
  if (!in_array($u['role'], ['owner', 'counter'], true)) mhFail('Mã chấm công chỉ hiện ở máy quầy.', 403);
  $now = time(); $w = mhCcWindow($now);
  $st = db()->prepare('SELECT a.*, u.name, u.role FROM attendance a JOIN users u ON u.id = a.user_id
                        WHERE a.work_date = ? OR a.clock_out_at IS NULL ORDER BY a.clock_in_at');
  $st->execute([mhToday($now)]);
  out(['ok' => true, 'code' => mhCcCode($w), 'expires_in' => MH_CODE_PERIOD - ($now % MH_CODE_PERIOD),
       'period' => MH_CODE_PERIOD, 'rows' => array_map(fn($r) => mhCcRow($r, $now), $st->fetchAll())]);
}

/* Điện thoại nhân viên / thợ mở lên: đang trong ca chưa, từ mấy giờ, tuần
   này / tháng này bao nhiêu giờ, và các ca trong tháng. */
case 'cc_status': {
  $u = mhRequireUser(); $now = time();
  $st = db()->prepare('SELECT * FROM attendance WHERE user_id = ? AND clock_out_at IS NULL');
  $st->execute([$u['id']]); $open = $st->fetch();
  $gio = function (string $tu) use ($u, $now) {
    $st = db()->prepare('SELECT * FROM attendance WHERE user_id = ? AND work_date >= ?');
    $st->execute([$u['id'], $tu]); $t = 0.0;
    foreach ($st->fetchAll() as $r) $t += mhCcHours($r, $now);
    return round($t, 2);
  };
  out(['ok' => true, 'can_punch' => $u['role'] !== 'counter',
       'in_shift' => (bool)$open, 'since' => $open ? (int)$open['clock_in_at'] : null,
       'since_time' => $open ? date('H:i', (int)$open['clock_in_at']) : null,
       'week_hours' => $gio(date('Y-m-d', strtotime('monday this week', $now))),
       'month_hours' => $gio(date('Y-m-01', $now)),
       'shop_set' => mhSetting('shop_lat', '') !== '']);
}

case 'clock_in': {
  $u = mhRequireUser(); $now = time();
  if ($u['role'] === 'counter')
    out(['ok' => false, 'error' => 'Đây là tài khoản quầy chung — mỗi người chấm công trên điện thoại của mình.'], 403);
  [$w, $lat, $lng, $dist, $far] = mhCcGuard($u['id']);
  $st = db()->prepare('SELECT clock_in_at FROM attendance WHERE user_id = ? AND clock_out_at IS NULL');
  $st->execute([$u['id']]);
  if (($vao = $st->fetchColumn()) !== false)
    out(['ok' => false, 'error' => 'Bạn đang trong ca từ ' . date('H:i', (int)$vao) . '. Bấm "Ra ca" trước đã.'], 409);
  try {
    db()->prepare('INSERT INTO attendance (user_id, work_date, clock_in_at, in_method, in_code_window, in_lat, in_lng, in_dist_m, in_ip, flags, created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        ->execute([$u['id'], mhToday($now), $now, 'code', $w, $lat, $lng, $dist, mhClientIp(), $far ? 'FAR_AWAY' : '', $now]);
  } catch (PDOException $e) {
    /* Bấm hai lần sát nhau: cái đầu đã vào ca rồi (chỉ mục idx_att_open). */
    if ((string)$e->getCode() === '23000') out(['ok' => false, 'error' => 'Bạn đã vào ca rồi.'], 409);
    throw $e;
  }
  mhAudit($u['id'], 'clock_in', $dist !== null ? "cách tiệm {$dist}m" : '');
  out(['ok' => true, 'time' => date('H:i', $now), 'far' => $far, 'dist' => $dist]);
}

case 'clock_out': {
  $u = mhRequireUser(); $now = time();
  if ($u['role'] === 'counter')
    out(['ok' => false, 'error' => 'Đây là tài khoản quầy chung — mỗi người chấm công trên điện thoại của mình.'], 403);
  [$w, $lat, $lng, $dist, $far] = mhCcGuard($u['id']);
  db()->beginTransaction();
  $st = db()->prepare('SELECT * FROM attendance WHERE user_id = ? AND clock_out_at IS NULL');
  $st->execute([$u['id']]); $a = $st->fetch();
  if (!$a) out(['ok' => false, 'error' => 'Bạn chưa vào ca nên chưa ra được.'], 409);
  /* Như bên gym: đang giữ két (đã nhận ca mà chưa chốt) thì chốt ca trước
     rồi mới về — về mất là két ca đó không ai đếm. Chủ thì không chặn. */
  if ($u['role'] !== 'owner') {
    $nh = db()->query('SELECT who, shift_name FROM drawer_opens WHERE close_id IS NULL ORDER BY at DESC, id DESC LIMIT 1')->fetch();
    if ($nh && $nh['who'] === $u['name'])
      out(['ok' => false, 'code' => 'need_close',
           'error' => 'Bạn đang giữ két ' . $nh['shift_name'] . ' — chốt ca ở máy quầy (mục 💵 Két) rồi mới chấm công ra.'], 409);
  }
  db()->prepare('UPDATE attendance SET clock_out_at = ?, out_method = ?, out_code_window = ?, out_lat = ?, out_lng = ?, out_dist_m = ?, out_ip = ? WHERE id = ?')
      ->execute([$now, 'code', $w, $lat, $lng, $dist, mhClientIp(), (int)$a['id']]);
  if ($far) mhCcAddFlag((int)$a['id'], 'FAR_AWAY');
  $h = ($now - (int)$a['clock_in_at']) / 3600;
  if ($h > MH_MAX_SHIFT_HOURS) mhCcAddFlag((int)$a['id'], 'TOO_LONG');
  mhAudit($u['id'], 'clock_out', sprintf('%.2f giờ', $h));
  out(['ok' => true, 'time' => date('H:i', $now), 'hours' => round($h, 2), 'far' => $far, 'dist' => $dist]);
}

/* Bảng công của chính mình trong tháng. */
case 'cc_mine': {
  $u = mhRequireUser();
  $m = preg_match('/^\d{4}-\d{2}$/', (string)inp('month', '')) ? (string)inp('month') : date('Y-m');
  $st = db()->prepare('SELECT * FROM attendance WHERE user_id = ? AND work_date LIKE ? ORDER BY clock_in_at DESC');
  $st->execute([$u['id'], $m . '-%']);
  $rows = array_map(fn($r) => mhCcRow($r), $st->fetchAll());
  out(['ok' => true, 'month' => $m, 'rows' => $rows, 'total_hours' => round(array_sum(array_column($rows, 'hours')), 2),
       'days' => count(array_unique(array_column($rows, 'date')))]);
}

/* Bảng công cả tiệm (chủ): hôm nay ai đang làm + tháng gom theo người. */
case 'cc_sheet': {
  mhRequireOwner(); $now = time();
  $m = preg_match('/^\d{4}-\d{2}$/', (string)inp('month', '')) ? (string)inp('month') : date('Y-m');
  $st = db()->prepare('SELECT a.*, u.name, u.role FROM attendance a JOIN users u ON u.id = a.user_id
                        WHERE a.work_date LIKE ? OR a.clock_out_at IS NULL ORDER BY a.clock_in_at');
  $st->execute([$m . '-%']);
  $rows = array_map(fn($r) => mhCcRow($r, $now), $st->fetchAll());
  $nguoi = [];
  foreach (db()->query("SELECT id, name, role, active FROM users WHERE role IN ('staff','barber') OR id IN (SELECT user_id FROM attendance) ORDER BY role DESC, name")->fetchAll() as $p)
    $nguoi[(int)$p['id']] = ['user_id' => (int)$p['id'], 'name' => $p['name'], 'role' => $p['role'], 'active' => (int)$p['active'],
                             'days' => [], 'hours' => 0.0, 'flags' => 0, 'open' => false];
  foreach ($rows as $r) {
    if (!isset($nguoi[$r['user_id']]) || substr($r['date'], 0, 7) !== $m) continue;
    $p = &$nguoi[$r['user_id']];
    $p['days'][$r['date']] = 1; $p['hours'] += $r['hours'];
    if (array_diff($r['flags'], ['EDITED'])) $p['flags']++;
    if ($r['out_at'] === null) $p['open'] = true;
    unset($p);
  }
  $tong = [];
  foreach ($nguoi as $p) {
    if (!$p['active'] && !$p['days']) continue;
    $p['days'] = count($p['days']); $p['hours'] = round($p['hours'], 2);
    $tong[] = $p;
  }
  out(['ok' => true, 'month' => $m, 'today' => mhToday($now), 'people' => $tong, 'rows' => $rows,
       'shop' => ['lat' => mhSetting('shop_lat', ''), 'lng' => mhSetting('shop_lng', ''), 'radius' => (int)mhSetting('shop_radius_m', '150')]]);
}

/* Chủ thêm / sửa một ca (quên chấm, chấm nhầm). Gắn cờ EDITED. */
case 'cc_save': {
  $u = mhRequireOwner();
  $id = (int)inp('id', 0);
  $date = (string)inp('date', '');
  if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) out(['ok' => false, 'error' => 'Chọn ngày.'], 400);
  $gio = function (string $k) use ($date): ?int {
    $v = trim((string)inp($k, ''));
    if ($v === '') return null;
    if (!preg_match('/^([01]?\d|2[0-3])[:h.]([0-5]\d)$/', $v, $mm)) out(['ok' => false, 'error' => 'Giờ phải dạng 08:30.'], 400);
    return strtotime($date . sprintf(' %02d:%02d:00', $mm[1], $mm[2]));
  };
  $vao = $gio('in'); $ra = $gio('out');
  if ($vao === null) out(['ok' => false, 'error' => 'Nhập giờ vào.'], 400);
  if ($vao > time() + 300) out(['ok' => false, 'error' => 'Giờ vào chưa tới — xem lại ngày.'], 400);
  if ($ra !== null && $ra <= $vao) $ra += 86400;   // ra sau nửa đêm
  if ($ra !== null && $ra > time() + 300) out(['ok' => false, 'error' => 'Giờ ra chưa tới.'], 400);
  $note = mb_substr(trim((string)inp('note', '')), 0, 200);
  db()->beginTransaction();             // bấm hai lần sát nhau: lần sau phải thấy ca lần trước vừa ghi, không thì công nhân đôi
  if ($id) {
    $st = db()->prepare('SELECT * FROM attendance WHERE id = ?'); $st->execute([$id]); $a = $st->fetch();
    if (!$a) out(['ok' => false, 'error' => 'Không tìm thấy ca này.'], 404);
    $uid = (int)$a['user_id'];
  } else {
    $uid = (int)inp('user_id', 0);
    $st = db()->prepare("SELECT 1 FROM users WHERE id = ? AND role <> 'counter'"); $st->execute([$uid]);
    if (!$st->fetchColumn()) out(['ok' => false, 'error' => 'Chọn người.'], 400);
  }
  if ($ra === null) {
    $st = db()->prepare('SELECT 1 FROM attendance WHERE user_id = ? AND clock_out_at IS NULL AND id <> ?');
    $st->execute([$uid, $id]);
    if ($st->fetchColumn()) out(['ok' => false, 'error' => 'Người này đang có một ca chưa ra — nhập giờ ra.'], 409);
  }
  /* Hai ca đè giờ lên nhau là cộng đôi giờ công. */
  $st = db()->prepare('SELECT clock_in_at, clock_out_at FROM attendance
                        WHERE user_id = ? AND id <> ? AND clock_in_at < ? AND COALESCE(clock_out_at, ?) > ? ORDER BY clock_in_at LIMIT 1');
  $st->bindValue(1, $uid, PDO::PARAM_INT); $st->bindValue(2, $id, PDO::PARAM_INT);
  $st->bindValue(3, $ra ?? time(), PDO::PARAM_INT); $st->bindValue(4, time(), PDO::PARAM_INT); $st->bindValue(5, $vao, PDO::PARAM_INT);
  $st->execute();
  if ($tr = $st->fetch())
    out(['ok' => false, 'error' => 'Trùng giờ với ca ' . date('d/m H:i', (int)$tr['clock_in_at']) . '–'
         . ($tr['clock_out_at'] !== null ? date('H:i', (int)$tr['clock_out_at']) : 'đang làm') . ' của người này.'], 409);
  $co = $id ? array_filter(explode(',', (string)$a['flags']), fn($f) => $f !== 'TOO_LONG') : [];
  if ($ra !== null && ($ra - $vao) / 3600 > MH_MAX_SHIFT_HOURS) $co[] = 'TOO_LONG';
  if (!in_array('EDITED', $co, true)) $co[] = 'EDITED';
  if ($id) {
    db()->prepare('UPDATE attendance SET work_date = ?, clock_in_at = ?, clock_out_at = ?, flags = ?, note = ? WHERE id = ?')
        ->execute([$date, $vao, $ra, implode(',', $co), $note, $id]);
    mhAudit($u['id'], 'cc_edit', "#$id " . date('d/m H:i', $vao) . ($ra ? '–' . date('H:i', $ra) : '') . ($note !== '' ? " · $note" : ''));
  } else {
    db()->prepare('INSERT INTO attendance (user_id, work_date, clock_in_at, clock_out_at, in_method, out_method, flags, note, created_at)
                   VALUES (?,?,?,?,?,?,?,?,?)')
        ->execute([$uid, $date, $vao, $ra, 'manual', $ra ? 'manual' : null, implode(',', $co), $note, time()]);
    mhAudit($u['id'], 'cc_edit', 'thêm ca ' . date('d/m H:i', $vao) . ($ra ? '–' . date('H:i', $ra) : '') . ($note !== '' ? " · $note" : ''));
  }
  out(['ok' => true]);
}

case 'cc_del': {
  $u = mhRequireOwner();
  db()->beginTransaction();
  $st = db()->prepare('SELECT a.*, u.name FROM attendance a JOIN users u ON u.id = a.user_id WHERE a.id = ?');
  $st->execute([(int)inp('id', 0)]); $a = $st->fetch();
  if (!$a) out(['ok' => false, 'error' => 'Không tìm thấy ca này.'], 404);
  db()->prepare('DELETE FROM attendance WHERE id = ?')->execute([(int)$a['id']]);
  mhAudit($u['id'], 'cc_del', $a['name'] . ' ' . date('d/m H:i', (int)$a['clock_in_at']) . ($a['clock_out_at'] ? '–' . date('H:i', (int)$a['clock_out_at']) : ''));
  out(['ok' => true]);
}

/* Vị trí tiệm để so GPS lúc chấm công (chỉ gắn cờ, không chặn). */
case 'cc_place': {
  $u = mhRequireOwner();
  if (inp('clear')) { foreach (['shop_lat', 'shop_lng'] as $k) mhSetSetting($k, ''); out(['ok' => true]); }
  $lat = inp('lat'); $lng = inp('lng');
  if (!is_numeric($lat) || !is_numeric($lng) || abs((float)$lat) > 90 || abs((float)$lng) > 180)
    out(['ok' => false, 'error' => 'Chưa lấy được vị trí.'], 400);
  $r = max(30, min(2000, (int)inp('radius', 150)));
  mhSetSetting('shop_lat', (string)(float)$lat); mhSetSetting('shop_lng', (string)(float)$lng); mhSetSetting('shop_radius_m', (string)$r);
  mhAudit($u['id'], 'cc_place', "bán kính {$r}m");
  out(['ok' => true]);
}

/* Kiểu chốt theo ngày cũ — đã thay bằng két theo ca. */
case 'shift_close':
  out(['ok' => false, 'error' => 'Chốt ca giờ làm ở mục 💵 Két — tải lại trang.'], 410);

/* Chốt: chụp lại bảng lương. Sau đó đổi tiền công dịch vụ, huỷ hoá đơn
   cũ… cũng không làm lệch tháng đã trả. */
case 'payroll_close': {
  $u = mhRequireOwner();
  $m = (string)inp('month', '');
  if (!preg_match('/^\d{4}-\d{2}$/', $m)) out(['ok' => false, 'error' => 'Tháng không đúng.'], 400);
  if ($m >= date('Y-m') && !inp('force')) out(['ok' => false, 'error' => 'Tháng này chưa hết — chỉ chốt tháng đã qua.'], 400);
  db()->beginTransaction();             // không ai sửa lương, hoá đơn giữa lúc cộng và lúc chụp
  mhPayClosedOr409($m);                 // máy khác vừa chốt rồi: đừng chụp đè lên bảng đã trả
  $d = mhPayroll($m);
  db()->prepare('INSERT OR REPLACE INTO payroll_closed (month, data, closed_at, closed_by) VALUES (?,?,?,?)')
      ->execute([$m, json_encode($d, JSON_UNESCAPED_UNICODE), time(), $u['id']]);
  mhAudit($u['id'], 'payroll_close', $m . ' · ' . array_sum(array_column($d['rows'], 'total')));
  out(['ok' => true, 'closed' => ['at' => time(), 'by' => $u['name']]] + $d);
}

case 'payroll_reopen': {
  $u = mhRequireOwner();
  $m = (string)inp('month', '');
  db()->prepare('DELETE FROM payroll_closed WHERE month = ?')->execute([$m]);
  mhAudit($u['id'], 'payroll_reopen', $m);
  out(mhPayOut($m));
}

case 'setting_save': {
  $u = mhRequireOwner();
  $k = (string)inp('key', '');
  $hop = ['disc_round' => ['1000', '5000', '10000'], 'disc_round_mode' => ['down', 'near'], 'tier_disc' => ['0', '1']];
  if (!isset($hop[$k])) out(['ok' => false, 'error' => 'Không có mục này.'], 400);
  $v = (string)inp('value', '');
  if (!in_array($v, $hop[$k], true)) out(['ok' => false, 'error' => 'Giá trị không hợp lệ.'], 400);
  db()->prepare('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')->execute([$k, $v]);
  mhAudit($u['id'], 'setting_save', "$k = $v");
  out(['ok' => true]);
}

/* ===== tài khoản ===== */

case 'users': {
  mhRequireOwner();
  $rows = db()->query("SELECT u.id, u.name, u.username, u.role, u.active, u.created_at, u.barber_id,
                              (SELECT MAX(last_seen) FROM sessions s WHERE s.user_id = u.id) AS last_seen
                         FROM users u ORDER BY u.role DESC, u.name")->fetchAll();
  foreach ($rows as &$r) { $r['id'] = (int)$r['id']; $r['active'] = (int)$r['active'];
                           $r['barber_id'] = $r['barber_id'] !== null ? (int)$r['barber_id'] : null;
                           $r['last_seen'] = $r['last_seen'] ? (int)$r['last_seen'] : null; }
  unset($r);
  out(['ok' => true, 'rows' => $rows, 'barbers' => mhBarbers()]);
}

case 'user_save': {
  $u = mhRequireOwner();
  $id   = (int)inp('id', 0);
  $name = trim((string)inp('name', ''));
  $user = mb_strtolower(trim((string)inp('username', '')));
  $pass = mhPass((string)inp('password', ''));
  $active = inp('active', 1) ? 1 : 0;
  /* Quầy hoặc thợ; tài khoản thợ phải gắn với một thợ trong danh sách. */
  $role = in_array(inp('role'), ['barber', 'staff'], true) ? (string)inp('role') : 'counter';
  $bid = $role === 'barber' ? (int)inp('barber_id', 0) : 0;
  if ($role === 'barber' && !in_array($bid, array_column(mhBarbers(), 'id'), true))
    out(['ok' => false, 'error' => 'Chọn thợ cho tài khoản thợ.'], 400);
  if ($name === '') out(['ok' => false, 'error' => 'Đặt tên cho tài khoản.'], 400);
  if (!preg_match('/^[a-z0-9._-]{3,30}$/', $user))
    out(['ok' => false, 'error' => 'Tên đăng nhập 3–30 ký tự, chỉ chữ thường không dấu, số và . _ -'], 400);
  if ($pass !== '' && mb_strlen($pass) < MH_MIN_PASSWORD)
    out(['ok' => false, 'error' => 'Mật khẩu phải từ ' . MH_MIN_PASSWORD . ' ký tự.'], 400);
  $bam = $pass !== '' ? mhMakePass($pass) : '';      // băm hơi lâu: làm trước khi khoá sổ
  db()->beginTransaction();
  $st = db()->prepare('SELECT id FROM users WHERE username = ? AND id <> ?');
  $st->execute([$user, $id]);
  if ($st->fetch()) out(['ok' => false, 'error' => 'Tên đăng nhập này đã có người dùng.'], 409);

  if ($id) {
    if ($id === $u['id'] && !$active) out(['ok' => false, 'error' => 'Không tự tắt tài khoản chủ được.'], 400);
    $st = db()->prepare('SELECT role, barber_id FROM users WHERE id = ?'); $st->execute([$id]);
    $cu = $st->fetch();
    if (!$cu) out(['ok' => false, 'error' => 'Không tìm thấy tài khoản.'], 404);
    db()->prepare('UPDATE users SET name = ?, username = ?, active = ? WHERE id = ?')->execute([$name, $user, $active, $id]);
    if ($cu['role'] !== 'owner') {
      db()->prepare('UPDATE users SET role = ?, barber_id = ? WHERE id = ?')->execute([$role, $bid ?: null, $id]);
      /* Đổi quyền thì đăng nhập lại — phiên cũ đang mở màn của quyền cũ. */
      if ($cu['role'] !== $role || (int)$cu['barber_id'] !== $bid) db()->prepare('DELETE FROM sessions WHERE user_id = ?')->execute([$id]);
    }
    if ($pass !== '') {
      db()->prepare('UPDATE users SET pass_hash = ? WHERE id = ?')->execute([$bam, $id]);
      /* Đổi mật khẩu quầy thường là vì người cũ nghỉ — đá mọi máy đang
         đăng nhập ra luôn. */
      db()->prepare('DELETE FROM sessions WHERE user_id = ?' . ($id === $u['id'] ? ' AND token_hash <> ?' : ''))
          ->execute($id === $u['id'] ? [$id, $u['token_hash']] : [$id]);
    }
    if (!$active) db()->prepare('DELETE FROM sessions WHERE user_id = ?')->execute([$id]);
  } else {
    if ($pass === '') out(['ok' => false, 'error' => 'Đặt mật khẩu cho tài khoản mới.'], 400);
    db()->prepare('INSERT INTO users (name, username, pass_hash, role, barber_id, active, created_at) VALUES (?,?,?,?,?,?,?)')
        ->execute([$name, $user, $bam, $role, $bid ?: null, $active, time()]);
    $id = (int)db()->lastInsertId();
  }
  mhAudit($u['id'], 'user_save', "#$id $user · $role" . ($bid ? " thợ #$bid" : '') . ($pass !== '' ? ' · đặt mật khẩu' : ''));
  out(['ok' => true, 'id' => $id]);
}

/* ===== trà bánh mời khách =====

   Chủ và quầy cùng thêm món, sửa số còn lại, đánh dấu đã đặt / hàng về. Lệnh
   nào cũng trả lại cả bảng tồn, màn hình khỏi phải hỏi thêm lần nữa. */

case 'stock': {
  $u = mhRequireUser();
  out(['ok' => true, 'stock' => mhStock($u)]);
}

case 'stock_group_save': {
  $u = mhRequireUser();
  $id = (int)inp('id', 0);
  $ten = mb_substr(trim(preg_replace('/\s+/u', ' ', (string)inp('name', ''))), 0, 40);
  if ($ten === '') out(['ok' => false, 'error' => 'Ghi tên thư mục (Bánh mời, Trà…).'], 400);
  db()->beginTransaction();
  $cu = null;
  foreach (db()->query('SELECT id, name FROM stock_groups')->fetchAll() as $g) {
    if ((int)$g['id'] === $id) { $cu = $g['name']; continue; }
    if (mb_strtolower($g['name']) === mb_strtolower($ten)) mhStockNo($u, "Đã có thư mục \"{$g['name']}\" rồi.");
  }
  if ($id) {
    if ($cu === null) mhStockNo($u, 'Thư mục này không còn nữa.', 404);
    db()->prepare('UPDATE stock_groups SET name = ? WHERE id = ?')->execute([$ten, $id]);
    if ($cu !== $ten) mhAudit($u['id'], 'stock_group', "$cu → $ten");
  } else {
    db()->prepare('INSERT INTO stock_groups (name, created_at, created_by) VALUES (?,?,?)')->execute([$ten, time(), $u['id']]);
    $id = (int)db()->lastInsertId();
    mhAudit($u['id'], 'stock_group', "Thêm $ten");
  }
  out(['ok' => true, 'id' => $id, 'stock' => mhStock($u)]);
}

case 'stock_group_del': {
  $u = mhRequireUser();
  db()->beginTransaction();
  $st = db()->prepare('SELECT g.name, (SELECT COUNT(*) FROM stock_items i WHERE i.group_id = g.id) AS n FROM stock_groups g WHERE g.id = ?');
  $st->execute([(int)inp('id', 0)]);
  $g = $st->fetch();
  if (!$g) mhStockNo($u, 'Thư mục này không còn nữa.', 404);
  if ((int)$g['n']) mhStockNo($u, "Thư mục \"{$g['name']}\" còn {$g['n']} món — chuyển món sang thư mục khác hoặc xoá món trước đã.");
  db()->prepare('DELETE FROM stock_groups WHERE id = ?')->execute([(int)inp('id', 0)]);
  mhAudit($u['id'], 'stock_group', "Xoá {$g['name']}");
  out(['ok' => true, 'stock' => mhStock($u)]);
}

/* Thêm món (kèm số đang còn) hoặc sửa thông tin món. Số tồn của món đã có thì
   sửa bằng stock_qty — để ở đây là bấm Lưu trên màn hình cũ đè mất số mới. */
case 'stock_save': {
  $u = mhRequireUser();
  $id = (int)inp('id', 0); $tm = (int)inp('group_id', 0);
  $chu = function (string $k, int $dai): string { return mb_substr(trim(preg_replace('/\s+/u', ' ', (string)inp($k, ''))), 0, $dai); };
  $ten = $chu('name', 80); $dv = $chu('unit', 20); $ghi = $chu('note', 200);
  if ($ten === '') out(['ok' => false, 'error' => 'Ghi tên món.'], 400);
  $min = mhStockNum(inp('min', 1));
  if ($min === null) out(['ok' => false, 'error' => 'Ô "Còn mấy là báo đặt" phải là số, vd. 2 hoặc 0,5.'], 400);
  $so = $id ? 0.0 : mhStockNum(inp('qty'));
  if ($so === null) out(['ok' => false, 'error' => 'Gõ số đang còn (hết rồi thì gõ 0).'], 400);
  db()->beginTransaction();
  $st = db()->prepare('SELECT 1 FROM stock_groups WHERE id = ?'); $st->execute([$tm]);
  if (!$st->fetchColumn()) mhStockNo($u, 'Thư mục này không còn nữa — chọn thư mục khác.', 404);
  $st = db()->prepare('SELECT name FROM stock_items WHERE group_id = ? AND id <> ?'); $st->execute([$tm, $id]);
  foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $x)
    if (mb_strtolower($x) === mb_strtolower($ten)) mhStockNo($u, "Trong thư mục này đã có \"$x\" rồi.");
  if ($id) {
    $m = mhStockItem($u, $id);
    db()->prepare('UPDATE stock_items SET group_id = ?, name = ?, unit = ?, min_qty = ?, note = ? WHERE id = ?')->execute([$tm, $ten, $dv, $min, $ghi, $id]);
    mhAudit($u['id'], 'stock_edit', ($m['name'] === $ten ? $ten : "{$m['name']} → $ten") . ' · còn ' . mhStockText($min, $dv) . ' là báo đặt');
  } else {
    db()->prepare('INSERT INTO stock_items (group_id, name, unit, qty, min_qty, note, counted_at, counted_by, created_at, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)')
        ->execute([$tm, $ten, $dv, $so, $min, $ghi, time(), $u['id'], time(), $u['id']]);
    $id = (int)db()->lastInsertId();
    mhStockLog($id, $u['id'], 'them', 0, $so);
    mhAudit($u['id'], 'stock_add', "$ten · còn " . mhStockText($so, $dv));
  }
  out(['ok' => true, 'id' => $id, 'stock' => mhStock($u)]);
}

case 'stock_del': {
  $u = mhRequireUser();
  db()->beginTransaction();
  $m = mhStockItem($u, (int)inp('id', 0));
  if (!mhIsOwner($u) && ($m['created_by'] !== $u['id'] || $m['created_at'] < strtotime(mhToday())))
    out(['ok' => false, 'error' => 'Quầy chỉ xoá được món vừa thêm nhầm trong ngày. Món cũ thì nhờ chủ quán xoá.'], 403);
  db()->prepare('DELETE FROM stock_items WHERE id = ?')->execute([$m['id']]);      // lịch sử của món đi theo
  mhAudit($u['id'], 'stock_del', $m['name'] . ' · lúc xoá còn ' . mhStockText($m['qty'], $m['unit']));
  out(['ok' => true, 'stock' => mhStock($u)]);
}

/* Sửa số còn lại: delta cho nút − / + (hai máy cùng bấm thì cộng dồn đúng),
   qty khi gõ thẳng con số vừa đếm. */
case 'stock_qty': {
  $u = mhRequireUser();
  db()->beginTransaction();
  $m = mhStockItem($u, (int)inp('id', 0));
  if (inp('qty') !== null) $moi = mhStockNum(inp('qty'));
  else {
    $d = inp('delta');
    $moi = (is_int($d) || is_float($d)) && abs($d) <= 99999 ? mhStockNum(max(0, $m['qty'] + $d)) : null;
  }
  if ($moi === null) out(['ok' => false, 'error' => 'Số lượng không hợp lệ — gõ số từ 0 trở lên, vd. 2 hoặc 0,5.'], 400);
  $ve = mhStockSet($m, $moi, $u['id']);
  out(['ok' => true, 'arrived' => $ve, 'stock' => mhStock($u)]);
}

/* Hàng về: cộng thêm vào tồn. from = số tồn màn hình đang hiện — khác với sổ
   tức là máy kia vừa ghi rồi, đừng cộng lần nữa. */
case 'stock_in': {
  $u = mhRequireUser();
  $them = mhStockNum(inp('add'));
  if (!$them) out(['ok' => false, 'error' => 'Gõ số vừa về, vd. 3 hoặc 0,5.'], 400);
  db()->beginTransaction();
  $m = mhStockItem($u, (int)inp('id', 0));
  $tu = mhStockNum(inp('from'));
  if ($tu === null || abs($tu - $m['qty']) > 0.001)
    mhStockNo($u, "Số tồn của \"{$m['name']}\" vừa đổi thành " . mhStockText($m['qty'], $m['unit']) . ' — có thể máy kia ghi rồi. Xem lại, đúng là chưa cộng thì bấm lần nữa.');
  $moi = mhStockNum($m['qty'] + $them);
  if ($moi === null) out(['ok' => false, 'error' => 'Số lượng lớn quá — xem lại số vừa gõ.'], 400);
  mhStockSet($m, $moi, $u['id'], true);
  mhAudit($u['id'], 'stock_in', "{$m['name']} · +" . mhStockText($them, $m['unit']) . ' → còn ' . mhStockText($moi, $m['unit']));
  out(['ok' => true, 'stock' => mhStock($u)]);
}

/* Đánh dấu đã đặt (một hay nhiều món) / gỡ dấu. Có người bấm trước rồi thì
   báo lại chứ không im lặng ghi đè — kẻo hai người cùng gọi đặt một món. */
case 'stock_order': {
  $u = mhRequireUser();
  $ids = array_slice(array_values(array_unique(array_map('intval', array_filter((array)inp('ids', []), 'is_scalar')))), 0, 500);
  if (!$ids) out(['ok' => false, 'error' => 'Chưa chọn món nào.'], 400);
  $dat = (bool)inp('on', 1);
  db()->beginTransaction();
  $ds = array_map(function ($id) use ($u) { return mhStockItem($u, $id); }, $ids);
  if ($dat) foreach ($ds as $m) if ($m['ordered_at'] !== null) {
    $st = db()->prepare('SELECT name FROM users WHERE id = ?'); $st->execute([(int)$m['ordered_by']]);
    mhStockNo($u, "\"{$m['name']}\" đã được " . ($st->fetchColumn() ?: 'người khác') . ' bấm Đã đặt lúc ' . date('H:i d/m', $m['ordered_at']) . ' — coi chừng đặt hai lần.');
  }
  $ten = [];
  foreach ($ds as $m) {
    if (!$dat && $m['ordered_at'] === null) continue;            // hàng vừa về, dấu đã gỡ rồi
    db()->prepare('UPDATE stock_items SET ordered_at = ?, ordered_by = ?, mark_qty = ? WHERE id = ?')
        ->execute([$dat ? time() : null, $dat ? $u['id'] : null, $m['qty'], $m['id']]);
    mhStockLog($m['id'], $u['id'], $dat ? 'dat' : 'bo_dat', $m['qty'], $m['qty']);
    $ten[] = $m['name'];
  }
  if ($ten) mhAudit($u['id'], $dat ? 'stock_order' : 'stock_unorder', implode(', ', $ten));
  out(['ok' => true, 'stock' => mhStock($u)]);
}

/* Tự báo "cần đặt" dù số chưa xuống mức (sắp đông khách…), hoặc rút lại. */
case 'stock_want': {
  $u = mhRequireUser();
  $on = inp('on') ? 1 : 0;
  db()->beginTransaction();
  $m = mhStockItem($u, (int)inp('id', 0));
  if ($m['want'] !== $on) {
    db()->prepare('UPDATE stock_items SET want = ?, mark_qty = CASE WHEN ordered_at IS NULL THEN qty ELSE mark_qty END WHERE id = ?')->execute([$on, $m['id']]);
    mhStockLog($m['id'], $u['id'], $on ? 'can' : 'bo_can', $m['qty'], $m['qty']);
  }
  out(['ok' => true, 'stock' => mhStock($u)]);
}

/* Đếm lại hết, số nào cũng đúng. Mốc "hàng về" hạ theo số vừa xác nhận. */
case 'stock_checked': {
  $u = mhRequireUser();
  db()->prepare('UPDATE stock_items SET mark_qty = MIN(mark_qty, qty), counted_at = ?, counted_by = ?')->execute([time(), $u['id']]);
  out(['ok' => true, 'stock' => mhStock($u)]);
}

/* Lịch sử một món + 30 ngày qua dùng bao nhiêu (tổng những lần số giảm). */
case 'stock_log': {
  $u = mhRequireUser();
  $m = mhStockItem($u, (int)inp('id', 0));
  $st = db()->prepare('SELECT l.*, u.name AS by_name FROM stock_log l LEFT JOIN users u ON u.id = l.user_id WHERE l.item_id = ? ORDER BY l.id DESC LIMIT 12');
  $st->execute([$m['id']]);
  $dong = array_map(function ($l) {
    return ['time' => date('d/m H:i', (int)$l['at']), 'by' => (string)$l['by_name'], 'kind' => $l['kind'],
            'from' => round((float)$l['before_qty'], 2), 'to' => round((float)$l['after_qty'], 2)];
  }, $st->fetchAll());
  $st = db()->prepare("SELECT COALESCE(SUM(before_qty - after_qty), 0) FROM stock_log WHERE item_id = ? AND kind = 'dem' AND after_qty < before_qty AND at >= ?");
  $st->execute([$m['id'], time() - 30 * 86400]);
  out(['ok' => true, 'id' => $m['id'], 'rows' => $dong, 'used' => round((float)$st->fetchColumn(), 2),
       'days' => max(1, min(30, mhStockDays($m['created_at'])))]);
}

/* ===== bảng tin: việc ở tiệm, thông báo, khuyến mãi =====

   Mọi tài khoản (cả thợ) đều xem được. Nhân viên tick việc, thêm việc làm
   một lần (vd. "hết sáp, cần mua"), bấm "đã đọc" thông báo. Việc lặp lại
   và thông báo là của chủ. */

case 'board': {
  $u = mhRequireUser();
  mhPhotoCleanup();
  $owner = mhIsOwner($u);
  $nay = mhToday();
  $tuanTruoc = date('Y-m-d', strtotime($nay) - 7 * 86400);
  $km = [];
  foreach (mhPromos(false) as $p) {
    /* Khuyến mãi đang tắt: chỉ chủ thấy (để bật lại ngay trên bảng tin). */
    if (!$p['active']) {
      if (!$owner || ($p['end_date'] !== '' && $p['end_date'] < $tuanTruoc)) continue;
      $p['state'] = 'paused';
    }
    elseif ($p['running']) $p['state'] = 'on';
    elseif ($p['start_date'] > $nay) $p['state'] = 'soon';
    elseif ($p['end_date'] !== '' && $p['end_date'] >= $tuanTruoc) $p['state'] = 'off';
    else continue;
    $km[] = promoPublic($p) + ['state' => $p['state']];
  }
  out(['ok' => true, 'today' => $nay,
       'tasks' => mhTasksToday($u),
       'notices' => mhNotices($u),
       'promos' => $km,
       'programs' => array_map(function ($p) {
         return ['id' => $p['id'], 'name' => $p['name'], 'kind' => $p['kind'], 'steps' => $p['steps'], 'repeat' => $p['repeat'],
                 'start_date' => $p['start_date'], 'end_date' => $p['end_date']];
       }, array_values(array_filter(mhPrograms(true), function ($p) use ($nay) { return $p['end_date'] === '' || $p['end_date'] >= $nay; }))),
       'tiers' => mhTiers(), 'tier_disc' => mhTierDiscOn(),
       'services' => array_map(function ($s) { return ['id' => $s['id'], 'name' => $s['name']]; }, mhServices(false)),
       'barbers' => array_map(function ($b) { return ['id' => $b['id'], 'name' => $b['name']]; }, mhBarbers(true)),
       'week' => $owner ? taskWeek() : null]);
}

/* Chấm nhắc trên thanh mục: thông báo chưa đọc, việc của tôi còn lại, trà bánh cần đặt. */
case 'board_count': {
  $u = mhRequireUser();
  /* Trà bánh: số món cần đặt; đủ hết mà lâu quá chưa ai đếm lại thì nhắc đếm. Thợ không dùng mục này. */
  $kho = $u['role'] === 'barber' ? null : mhStockBrief();
  out(['ok' => true, 'today' => mhToday(), 'notices' => mhNoticeUnread($u),
       'tasks' => count(array_filter(mhTasksToday($u), function ($t) { return !$t['done'] && $t['mine']; })),
       'stock' => $kho ? count($kho['need']) : 0, 'stock_stale' => $kho ? $kho['stale'] : 0]);
}

case 'task_save': {
  $u = mhRequireUser();
  $owner = mhIsOwner($u);
  $id = (int)inp('id', 0);
  if ($id && !$owner) out(['ok' => false, 'error' => 'Chỉ chủ tiệm sửa được việc. Việc bạn thêm nhầm thì xoá đi thêm lại.'], 403);
  $title = mb_substr(trim(preg_replace('/\s+/u', ' ', (string)inp('title', ''))), 0, 120);
  if ($title === '') out(['ok' => false, 'error' => 'Ghi tên việc.'], 400);
  $buoc = array_slice(array_values(array_filter(array_map(function ($x) { return mb_substr(trim($x), 0, 150); },
                      preg_split('/\r?\n/', (string)inp('steps', ''))), 'strlen')), 0, 20);
  $who = (string)inp('who', 'all');
  if (!in_array($who, ['all', 'counter', 'owner'], true)
      && !(preg_match('/^b:(\d+)$/', $who, $m) && in_array((int)$m[1], array_column(mhBarbers(), 'id'), true))) $who = 'all';
  $rep = (string)inp('repeat', 'once');
  if (!in_array($rep, ['once', 'daily', 'weekly', 'monthly', 'every'], true)) $rep = 'once';
  if (!$owner && $rep !== 'once') out(['ok' => false, 'error' => 'Việc lặp lại do chủ tiệm đặt. Bạn thêm được việc làm một lần.'], 403);
  $days = array_values(array_unique(array_map('intval', (array)inp('days', []))));
  sort($days);
  if ($rep === 'weekly') {
    $days = array_values(array_filter($days, function ($d) { return $d >= 0 && $d <= 6; }));
    if (!$days) out(['ok' => false, 'error' => 'Chọn thứ trong tuần cho việc này.'], 400);
  } elseif ($rep === 'monthly') {
    $days = array_values(array_filter($days, function ($d) { return $d >= 1 && $d <= 31; }));
    if (!$days) out(['ok' => false, 'error' => 'Chọn ngày trong tháng cho việc này.'], 400);
  } else $days = [];
  $every = $rep === 'every' ? (int)inp('every_n', 0) : 0;
  if ($rep === 'every' && ($every < 2 || $every > 365)) out(['ok' => false, 'error' => 'Lặp mỗi bao nhiêu ngày: từ 2 đến 365.'], 400);
  $start = validDate(inp('start_date')) ? (string)inp('start_date') : mhToday();
  if (!$owner && $start < mhToday()) $start = mhToday();
  $end = $rep !== 'once' && validDate(inp('end_date')) ? (string)inp('end_date') : '';
  if ($end !== '' && $end < $start) out(['ok' => false, 'error' => 'Ngày kết thúc phải sau ngày bắt đầu.'], 400);
  $part = in_array(inp('part'), ['sang', 'chieu', 'toi'], true) ? (string)inp('part') : '';
  $vals = [$title, implode("\n", $buoc), $who, $rep, implode(',', $days), $every, $start, $end, $part,
           inp('need_photo') ? 1 : 0, $owner ? (inp('active', 1) ? 1 : 0) : 1];
  if ($id) {
    $st = db()->prepare('UPDATE tasks SET title=?, steps=?, who=?, repeat=?, days=?, every_n=?, start_date=?, end_date=?, part=?, need_photo=?, active=? WHERE id=?');
    $st->execute(array_merge($vals, [$id]));
    if (!$st->rowCount()) out(['ok' => false, 'error' => 'Không tìm thấy việc này.'], 404);
  } else {
    db()->prepare('INSERT INTO tasks (title, steps, who, repeat, days, every_n, start_date, end_date, part, need_photo, active, created_by, created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')->execute(array_merge($vals, [$u['id'], time()]));
    $id = (int)db()->lastInsertId();
  }
  mhAudit($u['id'], 'task_save', "#$id $title · $rep" . ($days ? ' ' . implode(',', $days) : '') . ($every ? " mỗi $every ngày" : ''));
  out(['ok' => true, 'id' => $id, 'tasks' => mhTasksToday($u)]);
}

case 'task_del': {
  $u = mhRequireUser();
  db()->beginTransaction();
  $st = db()->prepare('SELECT * FROM tasks WHERE id = ?'); $st->execute([(int)inp('id', 0)]);
  $t = $st->fetch();
  if (!$t) out(['ok' => false, 'error' => 'Không tìm thấy việc này.'], 404);
  $t = mhTaskRow($t);
  $st = db()->prepare('SELECT photo FROM task_done WHERE task_id = ?'); $st->execute([$t['id']]);
  $anh = $st->fetchAll(PDO::FETCH_COLUMN);
  if (!mhIsOwner($u) && ($t['created_by'] !== $u['id'] || $t['repeat'] !== 'once' || $anh))
    out(['ok' => false, 'error' => 'Bạn chỉ xoá được việc mình thêm và chưa ai làm.'], 403);
  db()->prepare('DELETE FROM task_done WHERE task_id = ?')->execute([$t['id']]);
  db()->prepare('DELETE FROM tasks WHERE id = ?')->execute([$t['id']]);
  mhAudit($u['id'], 'task_del', '#' . $t['id'] . ' ' . $t['title']);
  db()->commit();
  foreach ($anh as $a) if ($a !== '' && ($f = mhPhotoPath($a))) @unlink($f);   // xoá ảnh sau khi sổ đã ghi xong
  out(['ok' => true, 'tasks' => mhTasksToday($u)]);
}

case 'task_done': {
  $u = mhRequireUser();
  $st = db()->prepare('SELECT * FROM tasks WHERE id = ? AND active = 1'); $st->execute([(int)inp('id', 0)]);
  $t = $st->fetch();
  if (!$t) out(['ok' => false, 'error' => 'Việc này không còn — tải lại trang.'], 404);
  $t = mhTaskRow($t);
  $due = (string)inp('due', '');
  $nay = mhToday();
  if (!validDate($due) || $due > $nay || $due < date('Y-m-d', strtotime($nay) - MH_TASK_LOOKBACK * 86400) || !mhTaskOn($t, $due))
    out(['ok' => false, 'error' => 'Lượt việc này không đúng — tải lại trang.'], 400);
  $st = db()->prepare('SELECT 1 FROM task_done WHERE task_id = ? AND due_date = ?'); $st->execute([$t['id'], $due]);
  if ($st->fetchColumn()) out(['ok' => false, 'error' => 'Việc này vừa có người đánh dấu xong rồi.', 'tasks' => mhTasksToday($u)], 409);
  $photo = (string)inp('photo', '');
  if ($t['need_photo'] && $photo === '') out(['ok' => false, 'error' => 'Việc này cần chụp ảnh khi làm xong.'], 400);
  $ten = $photo !== '' ? mhSavePhoto($photo) : '';
  try {
    db()->prepare('INSERT INTO task_done (task_id, due_date, user_id, done_at, note, photo) VALUES (?,?,?,?,?,?)')
        ->execute([$t['id'], $due, $u['id'], time(), mb_substr(trim((string)inp('note', '')), 0, 300), $ten]);
  } catch (PDOException $e) {
    if ($ten !== '' && ($f = mhPhotoPath($ten))) @unlink($f);
    out(['ok' => false, 'error' => 'Việc này vừa có người đánh dấu xong rồi.', 'tasks' => mhTasksToday($u)], 409);
  }
  mhAudit($u['id'], 'task_done', '#' . $t['id'] . ' ' . $t['title'] . ($due !== $nay ? " (lượt $due)" : '') . ($ten !== '' ? ' · có ảnh' : ''));
  out(['ok' => true, 'tasks' => mhTasksToday($u)]);
}

/* Bỏ đánh dấu: người đã tick (trong ngày) hoặc chủ. */
case 'task_undo': {
  $u = mhRequireUser();
  $st = db()->prepare('SELECT d.*, t.title FROM task_done d JOIN tasks t ON t.id = d.task_id WHERE d.id = ?');
  $st->execute([(int)inp('id', 0)]);
  $d = $st->fetch();
  if (!$d) out(['ok' => false, 'error' => 'Không tìm thấy.'], 404);
  if (!mhIsOwner($u) && ((int)$d['user_id'] !== $u['id'] || date('Y-m-d', (int)$d['done_at']) !== mhToday()))
    out(['ok' => false, 'error' => 'Chỉ người đã đánh dấu (trong ngày) hoặc chủ tiệm mới bỏ được.'], 403);
  if ($d['photo'] !== '' && ($f = mhPhotoPath($d['photo']))) @unlink($f);
  db()->prepare('DELETE FROM task_done WHERE id = ?')->execute([(int)$d['id']]);
  mhAudit($u['id'], 'task_undo', '#' . $d['task_id'] . ' ' . $d['title'] . ' · lượt ' . $d['due_date']);
  out(['ok' => true, 'tasks' => mhTasksToday($u)]);
}

case 'task_photo': {
  mhRequireUser();
  $st = db()->prepare('SELECT photo FROM task_done WHERE id = ?'); $st->execute([(int)inp('id', 0)]);
  $f = mhPhotoPath((string)$st->fetchColumn());
  if (!$f) out(['ok' => false, 'error' => 'Ảnh đã quá ' . MH_PHOTO_DAYS . ' ngày nên được xoá, hoặc không còn.'], 404);
  out(['ok' => true, 'data' => 'data:image/jpeg;base64,' . base64_encode((string)file_get_contents($f))]);
}

/* Chủ: mọi việc (cả việc đã tắt) và lịch sử 4 tuần — ai làm, lúc nào, bỏ lỡ lượt nào. */
case 'tasks_all': {
  mhRequireOwner();
  $nay = mhToday();
  $tenTho = array_column(mhBarbers(), 'name', 'id');
  $tid = (int)inp('task_id', 0) ?: null;
  $tu = date('Y-m-d', strtotime($nay) - ($tid ? 90 : 27) * 86400);
  out(['ok' => true, 'today' => $nay,
       'rows' => array_map(function ($t) use ($tenTho) { return $t + ['who_name' => mhTaskWho($t['who'], $tenTho)]; }, mhTasks(false)),
       'history' => mhTaskHistory($tu, $nay, $tid), 'from' => $tu,
       'barbers' => array_map(function ($b) { return ['id' => $b['id'], 'name' => $b['name']]; }, mhBarbers(true))]);
}

case 'notice_save': {
  $u = mhRequireOwner();
  $id = (int)inp('id', 0);
  $title = mb_substr(trim(preg_replace('/\s+/u', ' ', (string)inp('title', ''))), 0, 150);
  if ($title === '') out(['ok' => false, 'error' => 'Ghi tiêu đề thông báo.'], 400);
  $body = mb_substr(trim((string)inp('body', '')), 0, 3000);
  $start = validDate(inp('start_date')) ? (string)inp('start_date') : '';
  $end = validDate(inp('end_date')) ? (string)inp('end_date') : '';
  if ($start !== '' && $end !== '' && $end < $start) out(['ok' => false, 'error' => 'Ngày hết hiện phải sau ngày bắt đầu.'], 400);
  $vals = [$title, $body, inp('pinned') ? 1 : 0, $start, $end, time()];
  if ($id) {
    $st = db()->prepare('UPDATE notices SET title=?, body=?, pinned=?, start_date=?, end_date=?, updated_at=? WHERE id=?');
    $st->execute(array_merge($vals, [$id]));
    if (!$st->rowCount()) out(['ok' => false, 'error' => 'Không tìm thấy thông báo.'], 404);
    /* Sửa nội dung quan trọng thì bắt mọi người đọc lại. */
    if (inp('reread')) db()->prepare('DELETE FROM notice_reads WHERE notice_id = ?')->execute([$id]);
  } else {
    db()->prepare('INSERT INTO notices (title, body, pinned, start_date, end_date, updated_at, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)')
        ->execute(array_merge($vals, [$u['id'], time()]));
    $id = (int)db()->lastInsertId();
  }
  mhAudit($u['id'], 'notice_save', "#$id $title" . (inp('reread') ? ' · bắt đọc lại' : ''));
  out(['ok' => true, 'id' => $id, 'notices' => mhNotices($u)]);
}

case 'notice_del': {
  $u = mhRequireOwner();
  $id = (int)inp('id', 0);
  db()->prepare('DELETE FROM notice_reads WHERE notice_id = ?')->execute([$id]);
  db()->prepare('DELETE FROM notices WHERE id = ?')->execute([$id]);
  mhAudit($u['id'], 'notice_del', "#$id");
  out(['ok' => true, 'notices' => mhNotices($u)]);
}

case 'notice_read': {
  $u = mhRequireUser();
  $id = (int)inp('id', 0);
  db()->beginTransaction();
  $st = db()->prepare('SELECT id FROM notices WHERE id = ?'); $st->execute([$id]);
  if (!$st->fetchColumn()) out(['ok' => false, 'error' => 'Thông báo này không còn.'], 404);
  db()->prepare('INSERT OR IGNORE INTO notice_reads (notice_id, user_id, read_at) VALUES (?,?,?)')->execute([$id, $u['id'], time()]);
  out(['ok' => true, 'notices' => mhNotices($u), 'unread' => mhNoticeUnread($u)]);
}

case 'audit': {
  mhRequireOwner();
  $rows = db()->query('SELECT a.*, u.name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
                        ORDER BY a.id DESC LIMIT 400')->fetchAll();
  out(['ok' => true, 'rows' => array_map(function ($r) {
    return ['time' => date('d/m H:i', (int)$r['created_at']), 'name' => $r['name'],
            'action' => $r['action'], 'detail' => $r['detail']];
  }, $rows)]);
}

default:
  out(['ok' => false, 'error' => 'Lệnh không hợp lệ: ' . $action], 400);
}
