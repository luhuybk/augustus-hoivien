<?php
/* ============================================================
   lib.php — phần dùng chung của index.php.

   Hai nguyên tắc xuyên suốt:
   1. Mọi mốc thời gian do máy chủ sinh bằng time(). Quầy không gửi
      được ngày giờ lên — không có chuyện ghi lùi ngày cho khách quen.
   2. Hạng và quà KHÔNG lưu sẵn, luôn tính lại từ các lượt ghé.
   Giữ mã ở mức PHP 8.0: gói hosting có thể chưa lên 8.1, và lỗi cú pháp
   trên đó là trang trắng không một lời báo.
   ============================================================ */
declare(strict_types=1);

function mhFail(string $msg, int $code = 500) {
  if (function_exists('out')) out(['ok' => false, 'error' => $msg], $code);
  http_response_code($code);
  header('Content-Type: text/plain; charset=utf-8');
  echo $msg;
  exit;
}

/* ---------------- cấu hình ----------------
   Tìm config.php ở hai nơi:
     1. <cha của public_html>/memberhub-data/config.php — nên dùng
     2. api/config.php — ngay cạnh mã nguồn
   Chỗ 1 nằm ngoài thư mục web: trình duyệt không với tới, và upload đè
   app không đụng tới.                                                  */
$MH_DATA_DIR = dirname(__DIR__, 2) . '/memberhub-data';

$cfg = null;
foreach ([$MH_DATA_DIR . '/config.php', __DIR__ . '/config.php'] as $p)
  if (is_file($p)) { $cfg = $p; break; }
if (!$cfg)
  mhFail('Chưa có config.php — chép api/config.example.php thành config.php rồi dán mã mật khẩu vào. '
       . 'Muốn để ngoài public_html thì đặt ở: ' . $MH_DATA_DIR . '/config.php', 503);
require $cfg;

if (!defined('MH_OWNER_USER') || MH_OWNER_USER === '')
  mhFail('Chưa đặt MH_OWNER_USER trong config.php.', 503);
if (!defined('MH_OWNER_PASS') || MH_OWNER_PASS === '')
  mhFail('Chưa đặt mật khẩu chủ trong config.php. Chạy "node tools/hash-password.js" để tạo mã rồi dán vào.', 503);
/* Kiểm đúng DẠNG mã, không chỉ dò chữ mẫu. Trước đây chỉ chặn đúng chữ
   "DAN_MA_VAO_DAY", nên dòng mẫu có dấu, mật khẩu thật dán thẳng vào, hay
   mã bị PHP nuốt mất đoạn "$abc" vì để trong nháy kép… đều lọt qua — tài
   khoản chủ được tạo với mã hỏng và gõ mật khẩu nào cũng "Sai mật khẩu". */
if (!preg_match('~^pbkdf2_sha256\$\d+\$[A-Za-z0-9+/]+=*\$[A-Za-z0-9+/]+=*$~', MH_OWNER_PASS))
  mhFail('Dòng MH_OWNER_PASS trong config.php chưa đúng. Nó phải là mã dài bắt đầu bằng "pbkdf2_sha256$210000$…" '
       . '(không phải mật khẩu thật), đặt trong dấu nháy ĐƠN: define(\'MH_OWNER_PASS\', \'pbkdf2_sha256$…\'); '
       . '— chạy "node tools/hash-password.js" rồi chép nguyên dòng nó in ra.', 503);

if (!defined('MH_TZ'))           define('MH_TZ', 'Asia/Ho_Chi_Minh');
if (!defined('MH_SHOP_NAME'))    define('MH_SHOP_NAME', 'Barbershop');
if (!defined('MH_UNDO_MINUTES')) define('MH_UNDO_MINUTES', 15);
if (!defined('MH_MIN_PASSWORD')) define('MH_MIN_PASSWORD', 6);
date_default_timezone_set(MH_TZ);

/* Chỗ cất cơ sở dữ liệu, theo thứ tự:
     1. MH_DB_FILE trong config.php
     2. memberhub-data/ cạnh public_html, nếu thư mục đó có
     3. api/data/                                                        */
if (defined('MH_DB_FILE'))      $DB_FILE = MH_DB_FILE;
elseif (is_dir($MH_DATA_DIR))   $DB_FILE = $MH_DATA_DIR . '/memberhub.sqlite';
else                            $DB_FILE = __DIR__ . '/data/memberhub.sqlite';

/* Loại dịch vụ. Chỗ duy nhất định nghĩa — giao diện hỏi máy chủ để lấy. */
const MH_KINDS = [
  'cut'     => 'Cắt tóc',
  'perm'    => 'Uốn / ép',
  'color'   => 'Nhuộm / tẩy',
  'care'    => 'Cạo, ráy tai, chăm sóc',
  'product' => 'Sản phẩm',
  'other'   => 'Khác',
];

/* ---------------- kết nối ---------------- */

/* Lấy xong một dòng thì đóng câu đọc ngay. Để ngỏ là SQLite vẫn giữ "ảnh
   chụp" cũ của CSDL; máy khác ghi xen vào một cái thì câu ghi kế tiếp của
   mình bị từ chối "database is locked" tức thì, chờ bao lâu cũng không qua
   (đo thử: hai máy bấm cùng lúc hỏng 6–8% số lệnh). Vì vậy KHÔNG đọc nhiều
   dòng bằng while (fetch()) — dùng fetchAll(). */
class MhStmt extends PDOStatement {
  #[\ReturnTypeWillChange]
  public function fetch(...$a) { $r = parent::fetch(...$a); $this->closeCursor(); return $r; }
  #[\ReturnTypeWillChange]
  public function fetchColumn(...$a) { $r = parent::fetchColumn(...$a); $this->closeCursor(); return $r; }
}

/* Khoá sổ. Lệnh nào ĐỌC để quyết định rồi mới GHI (khoản này chốt chưa, giờ
   này còn trống không, khách đã dùng khuyến mãi chưa…) thì gọi
   db()->beginTransaction() TRƯỚC câu đọc đầu tiên. Không khoá thì máy khác
   chen được vào giữa lúc đọc và lúc ghi: không báo lỗi gì mà sổ sai — chép
   lương hằng tháng bị đôi, một giờ hai khách, bỏ khoản chi đúng lúc chốt két
   làm biên bản lệch với sổ.

   - Xin quyền ghi ngay từ đầu (BEGIN IMMEDIATE); máy tới sau đợi, tối đa 5 giây.
   - Không cần tự đóng: out() trả "ok" là ghi vào sổ, trả lỗi là bỏ hết phần
     đang ghi dở. Vì vậy đừng làm việc chậm (băm mật khẩu, gửi thư, ghi ảnh)
     sau khi đã khoá. */
class MhKho extends PDO {
  private static $mo = null;                     // kho đang khoá sổ
  public function beginTransaction(): bool { $this->exec('BEGIN IMMEDIATE'); self::$mo = $this; return true; }
  public function commit(): bool   { $this->exec('COMMIT'); self::$mo = null; return true; }
  public function rollBack(): bool { self::$mo = null; $this->exec('ROLLBACK'); return true; }
  public static function dong(bool $ghi): void {
    if (!self::$mo) return;
    if ($ghi) { self::$mo->commit(); return; }
    try { self::$mo->rollBack(); } catch (Throwable $e) {}
  }
}

function db(): PDO {
  static $pdo = null;
  if ($pdo) return $pdo;
  global $DB_FILE;

  if (!in_array('sqlite', PDO::getAvailableDrivers(), true))
    mhFail('Hosting này không bật pdo_sqlite.', 503);

  $dir = dirname($DB_FILE);
  if (!is_dir($dir)) @mkdir($dir, 0700, true);
  /* Phòng khi thư mục dữ liệu lỡ nằm trong public_html: chặn tải về. Trong
     đó có số điện thoại của cả tệp khách. */
  if (is_dir($dir) && !is_file($dir . '/.htaccess'))
    @file_put_contents($dir . '/.htaccess', "Require all denied\nOrder allow,deny\nDeny from all\n");

  try {
    $pdo = new MhKho('sqlite:' . $DB_FILE, null, null, [
      PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
      PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
      PDO::ATTR_STATEMENT_CLASS    => [MhStmt::class],
    ]);
  } catch (Throwable $e) {
    mhFail('Không mở được cơ sở dữ liệu ở ' . $dir . ': ' . $e->getMessage(), 503);
  }
  $pdo->exec('PRAGMA foreign_keys = ON');
  $pdo->exec('PRAGMA busy_timeout = 5000');
  mhMigrate($pdo);
  return $pdo;
}

function mhMigrate(PDO $pdo): void {
  $sql = @file_get_contents(__DIR__ . '/schema.sql');
  if ($sql === false) mhFail('Thiếu file api/schema.sql.', 500);
  $pdo->exec($sql);

  /* "CREATE TABLE IF NOT EXISTS" không thêm cột vào bảng đã có — máy đang
     chạy bản cũ phải tự vá. Chỉ mục trên cột mới cũng phải đặt SAU khi vá,
     không thì schema.sql chạy trên CSDL cũ báo "no such column". */
  mhAddColumn($pdo, 'visits', 'barber_id', 'INTEGER');
  mhAddColumn($pdo, 'customers', 'birthday', "TEXT NOT NULL DEFAULT ''");
  mhAddColumn($pdo, 'customers', 'birth_year', 'INTEGER');
  /* Máy đang chạy: lần đầu có cột quà sinh nhật thì bật sẵn cho Vàng và
     Đen — đúng như chủ quán yêu cầu; hạng khác chủ tự bật trong Thiết lập. */
  if (mhAddColumn($pdo, 'tiers', 'bday_gift', "TEXT NOT NULL DEFAULT ''"))
  {
    $pdo->exec("UPDATE tiers SET bday_gift = 'Quà sinh nhật' WHERE name IN ('Vàng', 'Đen')");
    /* Bản trước ghi "Quà sinh nhật" như một dòng đặc quyền của hạng Đen —
       giờ nó là mục riêng, bỏ dòng cũ đi cho khỏi hiện hai lần. */
    $pdo->exec("UPDATE tiers SET perks = TRIM(REPLACE(perks, char(10) || 'Quà sinh nhật', ''))");
  }
  $pdo->exec('CREATE INDEX IF NOT EXISTS idx_visit_barber ON visits(barber_id, visit_date)');

  /* Bán hàng thay KiotViet: hoá đơn có giảm giá, tip, cách trả tiền; dịch
     vụ có phần của thợ; hạng có % giảm. */
  foreach (['subtotal' => 'INTEGER NOT NULL DEFAULT 0', 'discount' => 'INTEGER NOT NULL DEFAULT 0',
            'disc_note' => "TEXT NOT NULL DEFAULT ''", 'tip' => 'INTEGER NOT NULL DEFAULT 0',
            'pay_cash' => 'INTEGER NOT NULL DEFAULT 0', 'pay_transfer' => 'INTEGER NOT NULL DEFAULT 0'] as $cot => $kieu)
    mhAddColumn($pdo, 'visits', $cot, $kieu);
  mhAddColumn($pdo, 'visit_items', 'list_price', 'INTEGER NOT NULL DEFAULT 0');
  mhAddColumn($pdo, 'visit_items', 'disc', 'INTEGER NOT NULL DEFAULT 0');
  mhAddColumn($pdo, 'barbers', 'base_salary', 'INTEGER NOT NULL DEFAULT 0');
  mhAddColumn($pdo, 'services', 'wage', 'INTEGER NOT NULL DEFAULT 0');
  mhAddColumn($pdo, 'services', 'comm_pct', 'REAL NOT NULL DEFAULT 0');
  /* Sản phẩm bán lẻ mặc định không giảm theo hạng — chủ bật lại được. */
  if (mhAddColumn($pdo, 'services', 'discountable', 'INTEGER NOT NULL DEFAULT 1'))
    $pdo->exec("UPDATE services SET discountable = 0 WHERE kind = 'product'");
  /* Mức giảm chủ quán đưa ra: Đồng 5% · Bạc 10% · Vàng 15% · Đen 20%. Dòng
     đặc quyền "Giảm …% sản phẩm" gợi ý từ bản đầu thì bỏ — giờ giảm giá là
     con số thật app tự trừ, hiện riêng. */
  if (mhAddColumn($pdo, 'tiers', 'disc_pct', 'INTEGER NOT NULL DEFAULT 0')) {
    $pdo->exec("UPDATE tiers SET disc_pct = CASE name WHEN 'Đồng' THEN 5 WHEN 'Bạc' THEN 10
                  WHEN 'Vàng' THEN 15 WHEN 'Đen' THEN 20 ELSE 0 END");
    foreach (['Giảm 5% sản phẩm', 'Giảm 10% sản phẩm', 'Giảm 12% sản phẩm'] as $cu)
      $pdo->prepare("UPDATE tiers SET perks = TRIM(REPLACE(REPLACE(perks, ? || char(10), ''), ?, ''), char(10))")
          ->execute([$cu, $cu]);
  }
  mhVisitsNullableCustomer($pdo, $sql);
  mhAddColumn($pdo, 'services', 'note', "TEXT NOT NULL DEFAULT ''");
  mhAddColumn($pdo, 'payroll_adjust', 'qty', 'INTEGER NOT NULL DEFAULT 1');
  mhAddColumn($pdo, 'payroll_adjust', 'rate', 'INTEGER NOT NULL DEFAULT 0');
  mhAddColumn($pdo, 'payroll_adjust', 'recurring', 'INTEGER NOT NULL DEFAULT 0');
  mhAddColumn($pdo, 'payroll_adjust', 'note', "TEXT NOT NULL DEFAULT ''");
  mhAddColumn($pdo, 'payroll_adjust', 'sort', 'INTEGER NOT NULL DEFAULT 0');
  mhAddColumn($pdo, 'payroll_adjust', 'grp', "TEXT NOT NULL DEFAULT ''");
  if (mhAddColumn($pdo, 'services', 'grp', "TEXT NOT NULL DEFAULT 'A'")) mhSeedGroups($pdo);
  /* Giảm thêm bằng tay trên từng món (uốn giảm thẳng 100k…), không theo
     hạng — bắt buộc ghi lý do, hiện ⚠ trong sổ ngày cho chủ soát. */
  mhAddColumn($pdo, 'visits', 'mdisc', 'INTEGER NOT NULL DEFAULT 0');
  mhAddColumn($pdo, 'visits', 'mdisc_note', "TEXT NOT NULL DEFAULT ''");
  mhAddColumn($pdo, 'visit_items', 'mdisc', 'INTEGER NOT NULL DEFAULT 0');
  /* Tên sản phẩm cụ thể trên dòng "Sản phẩm A – 12%"; tài khoản thợ. */
  mhAddColumn($pdo, 'visit_items', 'detail', "TEXT NOT NULL DEFAULT ''");
  mhAddColumn($pdo, 'users', 'barber_id', 'INTEGER');
  /* Khách dẫn bạn đi cùng, tính chung một hoá đơn (không tạo khách mới cho
     người bạn): dòng của bạn đi cùng có guest > 0 và có thể có thợ riêng. */
  mhAddColumn($pdo, 'visit_items', 'guest', 'INTEGER NOT NULL DEFAULT 0');
  mhAddColumn($pdo, 'visit_items', 'barber_id', 'INTEGER');

  /* Mạng chập chờn: máy chủ đã ghi hoá đơn nhưng quầy không nhận được trả
     lời, bấm lại → nhận lại đúng hoá đơn cũ thay vì tạo hoá đơn thứ hai. */
  mhAddColumn($pdo, 'visits', 'client_ref', 'TEXT');
  $pdo->exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_visit_ref ON visits(client_ref) WHERE client_ref IS NOT NULL');
  /* Đặt lịch: mỗi dịch vụ mất bao lâu (phút) và có cho khách tự đặt không.
     Đặt sẵn theo lời chủ quán: cắt 45', combo 60', uốn / nhuộm 90' (sửa
     được — uốn tuỳ tóc 1–2 tiếng thì quầy chỉnh lúc đặt). */
  if (mhAddColumn($pdo, 'services', 'duration', 'INTEGER NOT NULL DEFAULT 0'))
    $pdo->exec("UPDATE services SET duration = CASE
                  WHEN kind = 'product' THEN 0 WHEN grp = 'B' THEN 60 WHEN grp = 'C' THEN 90 WHEN kind = 'cut' THEN 45
                  WHEN kind IN ('perm', 'color') THEN 90 WHEN kind = 'care' THEN 15 ELSE 30 END");
  if (mhAddColumn($pdo, 'services', 'bookable', 'INTEGER NOT NULL DEFAULT 1'))
    $pdo->exec("UPDATE services SET bookable = 0 WHERE kind = 'product'");

  /* Khuyến mãi có điều kiện app tự kiểm (dịch vụ, thứ, giờ, hoá đơn tối
     thiểu, khách mới, mỗi khách một lần) + điều kiện ghi chữ cho nhân viên. */
  foreach (['svc_ids' => "TEXT NOT NULL DEFAULT ''", 'weekdays' => "TEXT NOT NULL DEFAULT ''",
            'time_from' => "TEXT NOT NULL DEFAULT ''", 'time_to' => "TEXT NOT NULL DEFAULT ''",
            'min_total' => 'INTEGER NOT NULL DEFAULT 0', 'new_only' => 'INTEGER NOT NULL DEFAULT 0',
            'once_per' => 'INTEGER NOT NULL DEFAULT 0', 'cond_note' => "TEXT NOT NULL DEFAULT ''",
            'pitch' => "TEXT NOT NULL DEFAULT ''"] as $cot => $kieu)
    mhAddColumn($pdo, 'promos', $cot, $kieu);
  mhAddColumn($pdo, 'visits', 'promo_id', 'INTEGER');
  $pdo->exec('CREATE INDEX IF NOT EXISTS idx_visit_promo ON visits(promo_id, customer_id) WHERE promo_id IS NOT NULL');
  /* Quy trình phục vụ (mời nước, bánh, hỏi cảm nhận) ghi theo hoá đơn. */
  mhAddColumn($pdo, 'visits', 'steps', "TEXT NOT NULL DEFAULT ''");
  mhAddColumn($pdo, 'visits', 'rating', 'INTEGER');
  mhAddColumn($pdo, 'visits', 'feedback', "TEXT NOT NULL DEFAULT ''");
  /* Két theo ca: hoá đơn / khoản ngoài luồng cũ (ngày trước, hoặc hôm nay
     đã chốt kiểu theo ngày) không vào két — chỉ phần hôm nay chưa chốt. */
  $nay = mhToday();
  if (mhAddColumn($pdo, 'visits', 'close_id', 'INTEGER'))
    $pdo->prepare("UPDATE visits SET close_id = 0 WHERE visit_date < ? OR source = 'import'
                     OR visit_date IN (SELECT close_date FROM shift_close)")->execute([$nay]);
  if (mhAddColumn($pdo, 'cash_moves', 'close_id', 'INTEGER'))
    $pdo->prepare('UPDATE cash_moves SET close_id = 0 WHERE move_date < ? OR move_date IN (SELECT close_date FROM shift_close)')->execute([$nay]);
  mhAddColumn($pdo, 'cash_moves', 'kind', "TEXT NOT NULL DEFAULT 'move'");   // move | rut (chủ rút giữa ca) | dc (chỉnh đầu ca)
  $pdo->exec('CREATE INDEX IF NOT EXISTS idx_visit_close ON visits(close_id)');
  $pdo->exec('CREATE INDEX IF NOT EXISTS idx_move_close ON cash_moves(close_id)');

  if ((int)$pdo->query('SELECT COUNT(*) FROM users')->fetchColumn() > 0) {
    mhSyncOwnerFromConfig($pdo);
    return;
  }

  /* Lần đầu chạy: dựng sẵn tài khoản chủ, dịch vụ theo đúng mã hàng trong
     file KiotViet của quán, bốn hạng và hai chương trình — mở app lên là
     dùng được ngay, chủ chỉ việc sửa lại cho hợp. */
  $now = time();
  $pdo->prepare('INSERT INTO users (name, username, pass_hash, role, created_at) VALUES (?,?,?,?,?)')
      ->execute(['Chủ quán', mb_strtolower(MH_OWNER_USER), MH_OWNER_PASS, 'owner', $now]);
  $pdo->prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('owner_pass_config', ?)")
      ->execute([hash('sha256', MH_OWNER_PASS . '|' . mb_strtolower(MH_OWNER_USER))]);

  $sv = $pdo->prepare("INSERT INTO services (name, kind, price, kv_codes, sort, discountable)
                       VALUES (?,?,?,?,?, CASE WHEN ? = 'product' THEN 0 ELSE 1 END)");
  $i = 0;
  foreach ([
    ['Premium Haircut',          'cut',     120000, 'HC'],
    ['Premium Haircut – HSSV',   'cut',     120000, 'SP000094'],
    ['Combo Chill',              'cut',     200000, 'SP000098'],
    ['Combo Shine',              'cut',     220000, 'SP000099'],
    ['Combo Chill & Shine',      'cut',     300000, 'SP000100'],
    ['Baby Haircut',             'other',    30000, 'BHC'],
    ['Uốn – Premium Hair Curl',  'perm',    700000, 'HCu'],
    ['Ép side',                  'perm',    250000, 'SP000088'],
    ['Nhuộm – Premium Hair Color','color',  700000, 'HCl'],
    ['Tẩy tóc',                  'color',   250000, 'SP000086'],
    ['Phục hồi tóc',             'care',    300000, 'SP000087'],
    ['Cạo râu',                  'care',     90000, 'SP000097'],
    ['Cạo râu & mặt',            'care',    120000, 'BS'],
    ['Cạo mặt',                  'care',     70000, 'SP000096'],
    ['Lấy ráy tai',              'care',     90000, 'SP000095,SP000101'],
    ['Sản phẩm',                 'product',      0, 'SP000084,SP000085,SP000089'],
  ] as $s) $sv->execute([$s[0], $s[1], $s[2], $s[3], ++$i, $s[1]]);
  mhSeedGroups($pdo);

  $t = $pdo->prepare("INSERT INTO tiers (name, color, min_cuts, min_spend, perks, sort, disc_pct, bday_gift)
                      VALUES (?,?,?,?,?,?,?, CASE WHEN ? IN ('Vàng','Đen') THEN 'Quà sinh nhật' ELSE '' END)");
  /* Đặc quyền chỉ là gợi ý để quầy có cái mà nói với khách — chủ sửa ở
     Thiết lập → Hạng. Mỗi dòng một điều. */
  $t->execute(['Đồng', '#b87333', 0,  0,       "Tích lượt nhận quà mốc 3 – 7 – 10\nTặng tinh dầu mỗi lần uốn", 1, 5, 'Đồng']);
  $t->execute(['Bạc',  '#aab4c3', 5,  1000000, '', 2, 10, 'Bạc']);
  $t->execute(['Vàng', '#e2b33c', 10, 2000000, "Ưu tiên đặt lịch giờ cao điểm", 3, 15, 'Vàng']);
  $t->execute(['Đen',  '#1b1b1f', 15, 3500000, "Ưu tiên đặt lịch giờ cao điểm", 4, 20, 'Đen']);

  $p = $pdo->prepare('INSERT INTO programs (name, kind, steps, repeat, start_date, sort, created_at)
                      VALUES (?,?,?,?,?,?,?)');
  $p->execute(['Cắt tóc 3 - 7 - 10', 'cut', json_encode([
      ['at' => 3,  'gift' => 'Quà mốc 3 (sửa ở Thiết lập)'],
      ['at' => 7,  'gift' => 'Quà mốc 7 (sửa ở Thiết lập)'],
      ['at' => 10, 'gift' => 'Quà mốc 10 (sửa ở Thiết lập)'],
    ], JSON_UNESCAPED_UNICODE), 1, mhToday(), 1, $now]);
  $p->execute(['Uốn tặng tinh dầu', 'perm', json_encode([
      ['at' => 1, 'gift' => 'Tinh dầu dưỡng tóc'],
    ], JSON_UNESCAPED_UNICODE), 1, mhToday(), 2, $now]);
}

/* config.php là chỗ quyết định mật khẩu chủ: sửa dòng MH_OWNER_PASS (hoặc
   MH_OWNER_USER) là lần mở trang kế tiếp tài khoản chủ đổi theo. Trước đây
   mã chỉ được đọc ĐÚNG MỘT LẦN lúc tạo tài khoản — lỡ lần đầu mã hỏng thì
   sửa config bao nhiêu cũng vô ích, chủ bị khoá ngoài app vĩnh viễn.

   Đổi mật khẩu trong app vẫn giữ được: chỉ khi dòng trong config KHÁC lần
   áp gần nhất (so bằng mã băm lưu ở settings) mới ghi đè. Ai sửa được
   config.php thì đã có quyền cả máy chủ, nên đây không mở thêm cửa nào. */
function mhSyncOwnerFromConfig(PDO $pdo): void {
  $dau = hash('sha256', MH_OWNER_PASS . '|' . mb_strtolower(MH_OWNER_USER));
  $st = $pdo->query("SELECT value FROM settings WHERE key = 'owner_pass_config'");
  if ($st->fetchColumn() === $dau) return;
  $id = $pdo->query("SELECT id FROM users WHERE role = 'owner' ORDER BY id LIMIT 1")->fetchColumn();
  if (!$id) return;
  $ten = mb_strtolower(MH_OWNER_USER);
  /* Tên đăng nhập mới trùng một tài khoản quầy thì giữ tên cũ, chỉ đổi mật khẩu. */
  $trung = $pdo->prepare('SELECT 1 FROM users WHERE username = ? AND id <> ?');
  $trung->execute([$ten, $id]);
  if ($trung->fetchColumn())
    $pdo->prepare('UPDATE users SET pass_hash = ?, active = 1 WHERE id = ?')->execute([MH_OWNER_PASS, $id]);
  else
    $pdo->prepare('UPDATE users SET pass_hash = ?, username = ?, active = 1 WHERE id = ?')->execute([MH_OWNER_PASS, $ten, $id]);
  $pdo->prepare('DELETE FROM sessions WHERE user_id = ?')->execute([$id]);
  $pdo->exec('DELETE FROM login_attempts');       // gỡ luôn khoá 5 phút vì gõ sai nhiều lần
  $pdo->prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('owner_pass_config', ?)")->execute([$dau]);
  $pdo->prepare('INSERT INTO audit_log (user_id, action, detail, ip, created_at) VALUES (?,?,?,?,?)')
      ->execute([$id, 'owner_reset', 'Mật khẩu chủ đặt lại từ config.php', (string)($_SERVER['REMOTE_ADDR'] ?? ''), time()]);
}

/* Xếp dịch vụ vào nhóm, và — nếu chủ chưa đặt tiền công nào — đặt sẵn
   theo bảng lương quán đang tính tay (tháng 8/2026): đầu cắt 50k, Combo
   Shine 90k, Combo Chill 85k, Chill & Shine 125k, ráy tai 35k, em bé 30k,
   uốn 15% doanh thu; sản phẩm tách A 12% · B 20% · C 25% · S 50% theo đúng
   mã hàng KiotViet. Chỉ chạy một lần, lúc thêm cột nhóm. */
function mhSeedGroups(PDO $pdo): void {
  $rows = $pdo->query('SELECT * FROM services ORDER BY sort, id')->fetchAll();
  $up = $pdo->prepare('UPDATE services SET grp = ? WHERE id = ?');
  foreach ($rows as $r) {
    $f = mhFold((string)$r['name']);
    $g = $r['kind'] === 'product' ? 'D'
       : (in_array($r['kind'], ['perm', 'color'], true) || preg_match('/phuc hoi|tay toc|ep side|uon|nhuom/', $f) ? 'C'
       : (str_contains($f, 'combo') ? 'B' : 'A'));
    $up->execute([$g, $r['id']]);
  }
  if ((int)$pdo->query('SELECT COUNT(*) FROM services WHERE wage > 0 OR comm_pct > 0')->fetchColumn() > 0) return;
  $set = $pdo->prepare('UPDATE services SET wage = ?, comm_pct = ? WHERE id = ?');
  foreach ($rows as $r) {
    $f = mhFold((string)$r['name']);
    $w = 0; $c = 0;
    if (str_contains($f, 'chill & shine') || str_contains($f, 'chill and shine')) $w = 125000;
    elseif (str_contains($f, 'combo shine')) $w = 90000;
    elseif (str_contains($f, 'combo chill')) $w = 85000;
    elseif (str_contains($f, 'baby') || str_contains($f, 'em be')) $w = 30000;
    elseif (str_contains($f, 'ray tai')) $w = 35000;
    elseif ($r['kind'] === 'cut') $w = 50000;
    elseif (str_contains($f, 'uon') || str_contains($f, 'curl')) $c = 15;
    if ($w || $c) $set->execute([$w, $c, $r['id']]);
  }
  /* "Sản phẩm" chung một dòng (mã KiotViet A, B, C gộp lại) → mỗi mức
     hoa hồng một dòng. */
  $sp = null;
  foreach ($rows as $r) if ($r['kind'] === 'product' && str_contains(strtoupper((string)$r['kv_codes']), 'SP000084')) $sp = $r;
  if ($sp) {
    $pdo->prepare("UPDATE services SET name = 'Sản phẩm A – 12%', kv_codes = 'SP000084', comm_pct = 12, grp = 'D' WHERE id = ?")
        ->execute([$sp['id']]);
    $ins = $pdo->prepare("INSERT INTO services (name, kind, price, kv_codes, active, sort, wage, comm_pct, discountable, grp)
                          VALUES (?, 'product', 0, ?, 1, ?, 0, ?, 0, 'D')");
    $sort = (int)$sp['sort'];
    foreach ([['Sản phẩm B – 20%', 'SP000085', 20], ['Sản phẩm C – 25%', 'SP000089', 25], ['Sản phẩm S – 50%', '', 50]] as $k)
      $ins->execute([$k[0], $k[1], $sort, $k[2]]);
    /* Dòng hàng đã nhập theo mã B, C chuyển sang dịch vụ mới. */
    $re = $pdo->prepare('UPDATE visit_items SET service_id = (SELECT id FROM services WHERE kv_codes = ? LIMIT 1) WHERE kv_code = ?');
    foreach (['SP000085', 'SP000089'] as $code) $re->execute([$code, $code]);
  }
}

/* Nhóm dịch vụ — chủ đổi tên, thêm nhóm ở Thiết lập → Dịch vụ. */
function mhGroups(): array {
  $g = json_decode((string)mhSetting('svc_groups', ''), true);
  if (!is_array($g) || !$g)
    $g = [['code' => 'A', 'name' => 'Dịch vụ lẻ'], ['code' => 'B', 'name' => 'Combo'],
          ['code' => 'C', 'name' => 'Hoá chất'], ['code' => 'D', 'name' => 'Sản phẩm']];
  return $g;
}

/* Bản đầu bắt mọi lượt phải có khách (customer_id NOT NULL). Bán hàng thì
   có khách lẻ không để số — SQLite không sửa được ràng buộc cột, phải dựng
   lại bảng: tạo bảng mới theo schema.sql, chép dữ liệu, đổi tên. Tắt khoá
   ngoại trong lúc làm để xoá bảng cũ không kéo theo visit_items. */
function mhVisitsNullableCustomer(PDO $pdo, string $schema): void {
  $cols = $pdo->query('PRAGMA table_info(visits)')->fetchAll();
  $can = false;
  foreach ($cols as $c) if ($c['name'] === 'customer_id' && (int)$c['notnull'] === 1) $can = true;
  if (!$can) return;
  if (!preg_match('/CREATE TABLE IF NOT EXISTS visits \((.*?)\n\);/s', $schema, $m))
    mhFail('schema.sql thiếu bảng visits.', 500);
  $ten = implode(', ', array_map(function ($c) { return $c['name']; }, $cols));
  $pdo->exec('PRAGMA foreign_keys = OFF');
  $pdo->beginTransaction();
  try {
    $pdo->exec('DROP TABLE IF EXISTS visits_new');
    $pdo->exec("CREATE TABLE visits_new ({$m[1]}\n)");
    $pdo->exec("INSERT INTO visits_new ($ten) SELECT $ten FROM visits");
    $pdo->exec('DROP TABLE visits');
    $pdo->exec('ALTER TABLE visits_new RENAME TO visits');
    $pdo->exec($schema);                       // dựng lại chỉ mục
    $pdo->exec('CREATE INDEX IF NOT EXISTS idx_visit_barber ON visits(barber_id, visit_date)');
    $pdo->commit();
  } catch (Throwable $e) {
    $pdo->rollBack();
    $pdo->exec('PRAGMA foreign_keys = ON');
    mhFail('Nâng cấp bảng hoá đơn không được: ' . $e->getMessage(), 500);
  }
  $pdo->exec('PRAGMA foreign_keys = ON');
}

/* Trả về true nếu vừa thêm cột (để bên gọi điền giá trị ban đầu). */
function mhAddColumn(PDO $pdo, string $bang, string $cot, string $kieu): bool {
  foreach ($pdo->query("PRAGMA table_info($bang)")->fetchAll() as $c) if ($c['name'] === $cot) return false;
  $pdo->exec("ALTER TABLE $bang ADD COLUMN $cot $kieu");
  return true;
}

/* ---------------- tiện ích ---------------- */

function mhToday(?int $at = null): string { return date('Y-m-d', $at ?? time()); }

/* +84 912… và 0912… là cùng một số. */
function mhPhone(string $s): string {
  $s = preg_replace('/\D/', '', $s);
  if (strncmp($s, '84', 2) === 0 && strlen($s) >= 11) $s = '0' . substr($s, 2);
  return $s;
}

/* Số che bớt cho tài khoản quầy: 077***7489. Đủ để khách nhận ra số của
   mình, không đủ để chép cả tệp khách đem đi. */
function mhMask(string $phone): string {
  if (strlen($phone) < 7) return $phone;
  return substr($phone, 0, 3) . '***' . substr($phone, -4);
}

/* Quầy (tài khoản dùng chung) chỉ thấy số điện thoại đã che giữa. */
function mhCheSdt(array $bills, array $u): array {
  if (!mhIsOwner($u)) foreach ($bills as &$b) $b['customer_phone'] = mhMask((string)$b['customer_phone']);
  return $bills;
}

/* Bỏ dấu để tìm tên — SQLite LIKE không hiểu "Đức" với "duc". */
function mhFold(string $s): string {
  $s = mb_strtolower(trim($s));
  $s = str_replace('đ', 'd', $s);
  if (class_exists('Normalizer')) {
    $s = Normalizer::normalize($s, Normalizer::FORM_D);
    $s = preg_replace('/\p{Mn}/u', '', $s);
  } else {
    $s = iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $s) ?: $s;
  }
  return $s;
}

function mhSetting(string $key, ?string $default = null): ?string {
  $st = db()->prepare('SELECT value FROM settings WHERE key = ?');
  $st->execute([$key]);
  $v = $st->fetchColumn();
  return $v === false ? $default : (string)$v;
}

function mhClientIp(): string { return (string)($_SERVER['REMOTE_ADDR'] ?? ''); }

function mhAudit(?int $uid, string $action, string $detail = ''): void {
  db()->prepare('INSERT INTO audit_log (user_id, action, detail, ip, created_at) VALUES (?,?,?,?,?)')
      ->execute([$uid, $action, $detail, mhClientIp(), time()]);
}

/* ---------------- mật khẩu & phiên ---------------- */

/* Cùng định dạng với tools/hash-password.js (Node) — tạo bằng Node, PHP
   kiểm được: pbkdf2_sha256$vòng$muối$băm. */
function mhVerifyPass(string $pass, string $stored): bool {
  $parts = explode('$', $stored);
  if (count($parts) !== 4 || $parts[0] !== 'pbkdf2_sha256') return false;
  [, $iter, $salt, $hash] = $parts;
  $calc = hash_pbkdf2('sha256', $pass, base64_decode($salt), (int)$iter, 32, true);
  return hash_equals(base64_decode($hash), $calc);
}

function mhMakePass(string $pass): string {
  $iter = 210000;
  $salt = random_bytes(16);
  $hash = hash_pbkdf2('sha256', $pass, $salt, $iter, 32, true);
  return 'pbkdf2_sha256$' . $iter . '$' . base64_encode($salt) . '$' . base64_encode($hash);
}

/* Bàn phím điện thoại tự chèn dấu cách sau gợi ý từ, không nhìn thấy
   được — cắt hai đầu ở cả chỗ đặt lẫn chỗ đăng nhập. */
function mhPass(string $s): string { return trim($s); }

function mhNewSession(int $uid): string {
  $token = bin2hex(random_bytes(32));
  $now   = time();
  /* Dọn phiên bỏ hoang: máy nào nửa năm không mở app thì phải đăng nhập
     lại. Máy quầy mở hằng ngày nên không bao giờ bị đá ra. */
  db()->prepare('DELETE FROM sessions WHERE last_seen < ?')->execute([$now - 180 * 86400]);
  db()->prepare('INSERT INTO sessions (token_hash, user_id, created_at, last_seen, user_agent) VALUES (?,?,?,?,?)')
      ->execute([hash('sha256', $token), $uid, $now, $now,
                 substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 200)]);
  return $token;
}

function mhCurrentUser(): ?array {
  $auth = (string)($_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '');
  /* Một số cấu hình Apache chạy PHP qua FastCGI nuốt mất header
     Authorization — lúc đó đọc token app gửi kèm trong thân yêu cầu. */
  if (!preg_match('/Bearer\s+([0-9a-f]{64})/i', $auth, $m)
      && !preg_match('/^([0-9a-f]{64})$/i', (string)($GLOBALS['req']['_t'] ?? ''), $m)) return null;
  $st = db()->prepare('SELECT u.*, s.token_hash, s.last_seen AS phien_luc FROM sessions s JOIN users u ON u.id = s.user_id
                        WHERE s.token_hash = ? AND u.active = 1');
  $st->execute([hash('sha256', $m[1])]);
  $row = $st->fetch();
  if (!$row) return null;
  /* "Dùng lần cuối" chính xác tới phút là đủ — ghi ở MỌI lệnh thì chỉ mở một
     màn hình thôi cũng phải xếp hàng chờ quyền ghi. */
  if (time() - (int)$row['phien_luc'] >= 60)
    db()->prepare('UPDATE sessions SET last_seen = ? WHERE token_hash = ?')->execute([time(), $row['token_hash']]);
  unset($row['phien_luc']);
  $row['id'] = (int)$row['id'];
  $row['barber_id'] = $row['barber_id'] !== null ? (int)$row['barber_id'] : null;
  return $row;
}

/* Tài khoản thợ chỉ được xem hoá đơn của chính mình, báo sai, xem bảng tin
   và tick việc — mọi lệnh khác (tính tiền, tra khách, chốt ca…) chặn ngay
   ở cửa. */
const MH_CC_ACTIONS = ['cc_status', 'clock_in', 'clock_out', 'cc_mine'];
const MH_BARBER_ACTIONS = ['me', 'logout', 'my_bills', 'report_add', 'book_mine',
                           'board', 'board_count', 'task_save', 'task_del', 'task_done', 'task_undo', 'task_photo', 'notice_read',
                           ...MH_CC_ACTIONS];
/* Nhân viên (lễ tân…) có tài khoản riêng chỉ để chấm công trên điện thoại
   của mình — bán hàng vẫn làm trên tài khoản quầy chung. */
const MH_STAFF_ACTIONS = ['me', 'logout', ...MH_CC_ACTIONS];

function mhRequireUser(): array {
  $u = mhCurrentUser();
  if ($u && $u['role'] === 'barber' && !in_array($GLOBALS['action'] ?? '', MH_BARBER_ACTIONS, true))
    mhFail('Tài khoản thợ không dùng được mục này.', 403);
  if ($u && $u['role'] === 'staff' && !in_array($GLOBALS['action'] ?? '', MH_STAFF_ACTIONS, true))
    mhFail('Tài khoản nhân viên chỉ dùng để chấm công.', 403);
  if (!$u) {
    /* Mã riêng cho "hết phiên": 401 còn dùng cho "sai mật khẩu", mà gõ
       nhầm một lần rồi bị văng ra ngoài thì vô lý. */
    if (function_exists('out'))
      out(['ok' => false, 'code' => 'session_expired',
           'error' => 'Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.'], 401);
    mhFail('Phiên đăng nhập đã hết.', 401);
  }
  return $u;
}

function mhRequireOwner(): array {
  $u = mhRequireUser();
  if ($u['role'] !== 'owner') mhFail('Mục này chỉ chủ quán mới dùng được.', 403);
  return $u;
}

function mhIsOwner(array $u): bool { return $u['role'] === 'owner'; }

/* Xin một lượt thử mật khẩu. Trả 0 là được thử, và ĐÃ ghi sẵn một lần sai: đúng mật khẩu thì
   gọi mhClearLoginFails() để xoá, sai thì thôi, khỏi ghi nữa. Đang bị khoá thì trả số giây
   phải chờ.

   Ghi trước chứ không đợi dò xong: dò mật khẩu cố ý chậm, nên cả chùm yêu cầu bắn cùng lúc
   đều kịp thấy "chưa sai lần nào" và đều được dò (đo 23/12/2026: bắn 60 lần thì dò thật 21,
   trong khi trần là 5). Dò thì làm sau khi đã nhả sổ, không thì cả app đứng đợi. */
function mhXinThu(string $user): int {
  db()->beginTransaction();
  $left = mhLockLeft($user);
  if ($left === 0) mhNoteLoginFail($user);
  db()->commit();
  return $left;
}

/* Sai 5 lần thì khoá 5 phút — kể cả khi mật khẩu ngắn, dò cũng không bõ. */
function mhLockLeft(string $user): int {
  $st = db()->prepare('SELECT locked_until FROM login_attempts WHERE username = ? AND ip = ?');
  $st->execute([$user, mhClientIp()]);
  return max(0, (int)$st->fetchColumn() - time());
}

function mhNoteLoginFail(string $user): void {
  $now = time(); $ip = mhClientIp();
  db()->prepare('INSERT INTO login_attempts (username, ip, failed, last_try) VALUES (?,?,1,?)
                 ON CONFLICT(username, ip) DO UPDATE SET failed = failed + 1, last_try = excluded.last_try')
      ->execute([$user, $ip, $now]);
  $st = db()->prepare('SELECT failed FROM login_attempts WHERE username = ? AND ip = ?');
  $st->execute([$user, $ip]);
  if ((int)$st->fetchColumn() >= 5)
    db()->prepare('UPDATE login_attempts SET locked_until = ?, failed = 0 WHERE username = ? AND ip = ?')
        ->execute([$now + 300, $user, $ip]);
}

function mhClearLoginFails(string $user): void {
  db()->prepare('DELETE FROM login_attempts WHERE username = ? AND ip = ?')->execute([$user, mhClientIp()]);
}

/* ============================================================
   Hạng thành viên
   ============================================================ */

function mhTiers(): array {
  $rows = db()->query('SELECT * FROM tiers ORDER BY sort, id')->fetchAll();
  foreach ($rows as &$t) {
    $t['id'] = (int)$t['id']; $t['min_cuts'] = (int)$t['min_cuts'];
    $t['min_spend'] = (int)$t['min_spend']; $t['sort'] = (int)$t['sort']; $t['disc_pct'] = (int)$t['disc_pct'];
  }
  unset($t);
  return $rows;
}

/* Đạt MỘT trong hai là đủ. Ngưỡng 0 = không xét điều kiện đó. */
function mhTierReached(array $t, int $cuts, int $spend): bool {
  $c = $t['min_cuts']; $s = $t['min_spend'];
  if ($c <= 0 && $s <= 0) return true;
  return ($c > 0 && $cuts >= $c) || ($s > 0 && $spend >= $s);
}

/* Hạng hiện tại + còn thiếu bao nhiêu để lên hạng kế. Hạng cộng dồn trọn
   đời: chỉ lên, không bao giờ xuống (trừ khi chủ huỷ lượt ghi nhầm). */
function mhTierOf(int $cuts, int $spend, array $tiers): array {
  $idx = -1;
  foreach ($tiers as $i => $t) if (mhTierReached($t, $cuts, $spend)) $idx = $i;
  $cur  = $idx >= 0 ? $tiers[$idx] : null;
  $next = $tiers[$idx + 1] ?? null;
  $ra = ['tier' => $cur ? mhTierPublic($cur) : null, 'next' => null];
  if ($next) {
    $ra['next'] = [
      'tier'       => mhTierPublic($next),
      'need_cuts'  => $next['min_cuts']  > 0 ? max(0, $next['min_cuts']  - $cuts)  : null,
      'need_spend' => $next['min_spend'] > 0 ? max(0, $next['min_spend'] - $spend) : null,
      /* Tiến độ 0..1 theo điều kiện đang gần hơn — để vẽ thanh. */
      'progress'   => round(max(
        $next['min_cuts']  > 0 ? min(1, $cuts  / $next['min_cuts'])  : 0,
        $next['min_spend'] > 0 ? min(1, $spend / $next['min_spend']) : 0), 3),
    ];
  }
  return $ra;
}

function mhTierPublic(array $t): array {
  return ['id' => $t['id'], 'name' => $t['name'], 'color' => $t['color'], 'perks' => $t['perks'],
          'min_cuts' => $t['min_cuts'], 'min_spend' => $t['min_spend'], 'bday_gift' => $t['bday_gift'] ?? '',
          'disc_pct' => (int)($t['disc_pct'] ?? 0)];
}

/* ============================================================
   Sinh nhật
   ============================================================ */

/* Ngày/tháng/năm gửi lên → ['MM-DD', năm|null]. Ngày 0 = xoá ngày sinh.
   Kiểm bằng năm nhuận 2000 để 29/02 vẫn hợp lệ khi khách không nói năm. */
function mhParseBday($d, $m, $y): ?array {
  $d = (int)$d; $m = (int)$m; $y = (int)$y;
  if ($d === 0 && $m === 0) return ['', null];
  if ($y && ($y < 1920 || $y > (int)date('Y'))) mhFail('Năm sinh không hợp lệ.', 400);
  if (!checkdate($m, $d, $y ?: 2000)) mhFail('Ngày sinh không hợp lệ.', 400);
  return [sprintf('%02d-%02d', $m, $d), $y ?: null];
}

/* Các khách đã nhận quà sinh nhật NĂM NAY: [customer_id => true]. */
function mhBdayGivenThisYear(): array {
  $st = db()->prepare('SELECT customer_id FROM birthday_given WHERE year = ?');
  $st->execute([(int)date('Y')]);
  return array_fill_keys(array_map('intval', $st->fetchAll(PDO::FETCH_COLUMN)), true);
}

/* Trạng thái sinh nhật của một khách theo hạng hiện tại.
   Quà trao trong cả THÁNG sinh nhật — dễ nói với khách ("tháng sinh nhật
   anh ghé là có quà"), và khách không phải canh đúng ngày mới đến. */
function mhBdayState(array $c, ?array $tier, bool $daNhan): array {
  $gift = $tier ? trim((string)($tier['bday_gift'] ?? '')) : '';
  $bd = (string)($c['birthday'] ?? '');
  $ra = ['birthday' => $bd, 'year' => $c['birth_year'] !== null ? (int)$c['birth_year'] : null,
         'eligible' => $gift !== '', 'gift' => $gift, 'this_month' => false, 'given' => $daNhan,
         'pending' => false, 'days' => null];
  if ($bd === '') return $ra;
  $ra['this_month'] = substr($bd, 0, 2) === date('m');
  $ra['pending'] = $ra['eligible'] && $ra['this_month'] && !$daNhan;
  /* Còn bao nhiêu ngày tới sinh nhật (0 = hôm nay). 29/02 năm thường tính 01/03. */
  $nam = (int)date('Y');
  $t = strtotime("$nam-$bd") ?: strtotime("$nam-03-01");
  if ($t < strtotime('today')) $t = strtotime(($nam + 1) . "-$bd") ?: strtotime(($nam + 1) . '-03-01');
  $ra['days'] = (int)round(($t - strtotime('today')) / 86400);
  return $ra;
}

/* Số lượt cắt, tổng chi, lượt gần nhất — của một khách, hoặc của tất cả
   (trả về mảng theo customer_id). Lượt đã huỷ không tính. */
function mhStats(?int $cid = null): array {
  /* Dòng của bạn đi cùng (guest > 0) không tính vào lần cắt / tổng chi của
     khách chính — dẫn bạn đi không làm mình lên hạng nhanh hơn. */
  $sql = "SELECT v.customer_id AS cid,
                 COUNT(*) AS visits,
                 COALESCE(SUM(v.amount - COALESCE((SELECT SUM(g.price) FROM visit_items g
                                                    WHERE g.visit_id = v.id AND g.guest > 0), 0)), 0) AS spend,
                 SUM(CASE WHEN EXISTS (SELECT 1 FROM visit_items i
                                        WHERE i.visit_id = v.id AND i.kind = 'cut' AND i.guest = 0)
                          THEN 1 ELSE 0 END) AS cuts,
                 MAX(v.visit_date) AS last
            FROM visits v
           WHERE v.void_at IS NULL AND v.customer_id IS NOT NULL" . ($cid ? ' AND v.customer_id = ?' : '') . "
           GROUP BY v.customer_id";
  $st = db()->prepare($sql);
  $st->execute($cid ? [$cid] : []);
  $ra = [];
  foreach ($st->fetchAll() as $r)
    $ra[(int)$r['cid']] = ['visits' => (int)$r['visits'], 'spend' => (int)$r['spend'],
                           'cuts' => (int)$r['cuts'], 'last' => $r['last']];
  if ($cid && !isset($ra[$cid])) $ra[$cid] = ['visits' => 0, 'spend' => 0, 'cuts' => 0, 'last' => null];
  return $ra;
}

/* ============================================================
   Chương trình quà theo mốc
   ============================================================ */

function mhPrograms(bool $activeOnly = true): array {
  $rows = db()->query('SELECT * FROM programs' . ($activeOnly ? ' WHERE active = 1' : '')
                    . ' ORDER BY sort, id')->fetchAll();
  foreach ($rows as &$p) {
    $p['id'] = (int)$p['id']; $p['repeat'] = (int)$p['repeat']; $p['active'] = (int)$p['active'];
    $p['sort'] = (int)$p['sort'];
    $steps = json_decode((string)$p['steps'], true);
    $steps = is_array($steps) ? $steps : [];
    $steps = array_values(array_filter(array_map(function ($s) {
      return ['at' => (int)($s['at'] ?? 0), 'gift' => trim((string)($s['gift'] ?? ''))];
    }, $steps), function ($s) { return $s['at'] > 0; }));
    usort($steps, function ($a, $b) { return $a['at'] <=> $b['at']; });
    $p['steps'] = $steps;
  }
  unset($p);
  return $rows;
}

/* Đếm lượt được tính cho một chương trình: đúng loại dịch vụ, trong
   khoảng ngày của chương trình, chưa huỷ. Trả về [customer_id => số lượt]. */
function mhProgramCounts(array $p, ?int $cid = null): array {
  $sql = 'SELECT v.customer_id AS cid, COUNT(*) AS n FROM visits v
           WHERE v.void_at IS NULL AND v.customer_id IS NOT NULL AND v.visit_date >= ?';
  $args = [$p['start_date']];
  if ($p['end_date'] !== '') { $sql .= ' AND v.visit_date <= ?'; $args[] = $p['end_date']; }
  if ($p['kind'] !== 'any') {
    $sql .= ' AND EXISTS (SELECT 1 FROM visit_items i WHERE i.visit_id = v.id AND i.kind = ? AND i.guest = 0)';
    $args[] = $p['kind'];
  }
  if ($cid) { $sql .= ' AND v.customer_id = ?'; $args[] = $cid; }
  $sql .= ' GROUP BY v.customer_id';
  $st = db()->prepare($sql);
  $st->execute($args);
  $ra = [];
  foreach ($st->fetchAll() as $r) $ra[(int)$r['cid']] = (int)$r['n'];
  return $ra;
}

/* Các seq đã trao, theo [customer_id][program_id] => [seq => true]. */
function mhGiven(?int $cid = null): array {
  $st = db()->prepare('SELECT customer_id, program_id, seq FROM rewards_given'
                    . ($cid ? ' WHERE customer_id = ?' : ''));
  $st->execute($cid ? [$cid] : []);
  $ra = [];
  foreach ($st->fetchAll() as $r) $ra[(int)$r['customer_id']][(int)$r['program_id']][(int)$r['seq']] = true;
  return $ra;
}

/* Từ số lượt n suy ra: quà đã đạt, quà còn nợ, mốc kế tiếp.

   Mốc 3-7-10 lặp vòng: vòng 1 đạt ở lượt 3, 7, 10; vòng 2 ở 13, 17, 20…
   seq đánh số phần quà theo thứ tự đó (0, 1, 2, 3, 4, 5…), nên một phần
   quà đã trao thì không bao giờ hiện lại là "còn nợ". */
function mhRewardState(array $p, int $n, array $givenSeqs): array {
  $steps = $p['steps'];
  $k = count($steps);
  $ra = ['program_id' => $p['id'], 'name' => $p['name'], 'kind' => $p['kind'],
         'n' => $n, 'len' => 0, 'pos' => $n, 'cycle' => 1,
         'steps' => $steps, 'pending' => [], 'next' => null, 'earned' => 0];
  if (!$k) return $ra;

  $L = $steps[$k - 1]['at'];
  $ra['len'] = $L;
  $earned = [];
  $cycles = $p['repeat'] ? intdiv($n, $L) : 0;
  for ($c = 0; $c <= $cycles; $c++) {
    foreach ($steps as $i => $s) {
      $tot = $c * $L + $s['at'];
      if ($tot > $n) break;
      $earned[] = ['seq' => $c * $k + $i, 'at' => $s['at'], 'total' => $tot,
                   'gift' => $s['gift'], 'cycle' => $c + 1];
    }
  }
  $ra['earned']  = count($earned);
  $ra['pending'] = array_values(array_filter($earned, function ($e) use ($givenSeqs) {
    return !isset($givenSeqs[$e['seq']]);
  }));

  if ($p['repeat']) {
    $ra['pos']   = $n % $L;
    $ra['cycle'] = intdiv($n, $L) + 1;
  }
  if ($p['repeat'] || $n < $L) {
    foreach ($steps as $s) if ($s['at'] > $ra['pos']) {
      $ra['next'] = ['at' => $s['at'], 'gift' => $s['gift'], 'need' => $s['at'] - $ra['pos']];
      break;
    }
  }
  return $ra;
}

/* Mọi chương trình của một khách. Chương trình đã hết hạn thì chỉ hiện
   khi khách còn quà chưa nhận — hết hạn rồi vẫn phải trao nốt. */
function mhCustomerRewards(int $cid): array {
  $given = mhGiven($cid)[$cid] ?? [];
  $ra = [];
  foreach (mhPrograms() as $p) {
    $n  = mhProgramCounts($p, $cid)[$cid] ?? 0;
    $st = mhRewardState($p, $n, $given[$p['id']] ?? []);
    if ($p['end_date'] !== '' && $p['end_date'] < mhToday() && !$st['pending']) continue;
    $st['ended'] = $p['end_date'] !== '' && $p['end_date'] < mhToday();
    $ra[] = $st;
  }
  return $ra;
}

/* ============================================================
   Khách
   ============================================================ */

function mhCustomerRow(int $cid): ?array {
  $st = db()->prepare('SELECT * FROM customers WHERE id = ?');
  $st->execute([$cid]);
  $c = $st->fetch();
  if (!$c) return null;
  $c['id'] = (int)$c['id'];
  return $c;
}

/* Tạo khách, hoặc trả về khách đã có số đó. */
function mhEnsureCustomer(string $phone, string $name, ?int $uid, string $kvCode = ''): array {
  $c = mhFindByPhone($phone);
  if ($c) {
    /* Bổ sung chỗ còn trống, không ghi đè tên chủ đã sửa tay. */
    if (($c['name'] === '' && $name !== '') || ($kvCode !== '' && !$c['kv_code'])) {
      db()->prepare("UPDATE customers SET name = CASE WHEN name = '' THEN ? ELSE name END,
                                          kv_code = COALESCE(kv_code, ?) WHERE id = ?")
          ->execute([$name, $kvCode ?: null, $c['id']]);
    }
    $c['_new'] = false;
    return $c;
  }
  db()->prepare('INSERT INTO customers (phone, last4, name, kv_code, created_at, created_by) VALUES (?,?,?,?,?,?)')
      ->execute([$phone, substr($phone, -4), $name, $kvCode ?: null, time(), $uid]);
  return ['id' => (int)db()->lastInsertId(), 'phone' => $phone, 'name' => $name, '_new' => true];
}

/* Tìm khách theo số điện thoại — số đang dùng hoặc số cũ (đã đổi / đã gộp). */
function mhFindByPhone(string $phone): ?array {
  $st = db()->prepare('SELECT * FROM customers WHERE phone = ?
                       UNION ALL
                       SELECT c.* FROM customer_aliases a JOIN customers c ON c.id = a.customer_id WHERE a.phone = ?
                       LIMIT 1');
  $st->execute([$phone, $phone]);
  $c = $st->fetch();
  if (!$c) return null;
  $c['id'] = (int)$c['id'];
  return $c;
}

function mhAddAlias(string $phone, int $cid): void {
  if (strlen($phone) < 9) return;
  db()->prepare('INSERT INTO customer_aliases (phone, last4, customer_id, created_at) VALUES (?,?,?,?)
                 ON CONFLICT(phone) DO UPDATE SET customer_id = excluded.customer_id')
      ->execute([$phone, substr($phone, -4), $cid, time()]);
}

/* ============================================================
   Thợ cắt
   ============================================================ */

function mhBarbers(bool $activeOnly = false): array {
  $rows = db()->query('SELECT * FROM barbers' . ($activeOnly ? ' WHERE active = 1' : '')
                    . ' ORDER BY active DESC, sort, id')->fetchAll();
  foreach ($rows as &$b) { $b['id'] = (int)$b['id']; $b['active'] = (int)$b['active']; $b['sort'] = (int)$b['sort']; }
  unset($b);
  return $rows;
}

/* KiotViet đánh dấu tài khoản đã xoá bằng đuôi "{DEL}". */
function mhCleanKvName(string $s): string {
  return trim((string)preg_replace('/\{DEL\}\s*$/i', '', trim($s)));
}

/* Tên ở cột "Người bán" → id thợ. Chưa có thì tạo luôn (thợ đã bị xoá
   bên KiotViet thì tạo ở trạng thái tắt) — nhập file lịch sử cả năm mà
   bắt chủ khai trước từng thợ cũ thì không ai làm. */
function mhBarberFromKv(string $raw, array &$cache, array &$moi): ?int {
  $ten = mhCleanKvName($raw);
  if ($ten === '') return null;
  $k = mhFold($ten);
  /* Hoá đơn tài khoản quầy tự đứng tên "người bán" (tên quán) — không phải thợ. */
  if ($k === mhFold(MH_SHOP_NAME)) return null;
  if (!$cache) foreach (mhBarbers() as $b) {
    $cache[mhFold($b['kv_name'] !== '' ? $b['kv_name'] : $b['name'])] = $b['id'];
    $cache += [mhFold($b['name']) => $b['id']];
  }
  if (isset($cache[$k])) return $cache[$k];
  $tat = preg_match('/\{DEL\}/i', $raw) ? 0 : 1;
  $sort = (int)db()->query('SELECT COALESCE(MAX(sort),0)+1 FROM barbers')->fetchColumn();
  db()->prepare('INSERT INTO barbers (name, kv_name, active, sort, created_at) VALUES (?,?,?,?,?)')
      ->execute([$ten, $ten, $tat, $sort, time()]);
  $cache[$k] = (int)db()->lastInsertId();
  $moi[] = $ten . ($tat ? '' : ' (đã nghỉ)');
  return $cache[$k];
}

/* Thợ quen của một khách: đếm lượt theo từng thợ, nhiều nhất lên đầu. */
function mhCustomerBarbers(int $cid): array {
  $st = db()->prepare('SELECT v.barber_id AS id, b.name, b.active, COUNT(*) AS n, MAX(v.visit_date) AS last
                         FROM visits v JOIN barbers b ON b.id = v.barber_id
                        WHERE v.customer_id = ? AND v.void_at IS NULL
                        GROUP BY v.barber_id ORDER BY n DESC, last DESC');
  $st->execute([$cid]);
  return array_map(function ($r) {
    return ['id' => (int)$r['id'], 'name' => $r['name'], 'active' => (int)$r['active'],
            'n' => (int)$r['n'], 'last' => $r['last']];
  }, $st->fetchAll());
}

/* Thợ chính của mọi khách (thợ có nhiều lượt nhất) — [customer_id => barber_id]. */
function mhMainBarbers(): array {
  $ra = [];
  foreach (db()->query('SELECT customer_id, barber_id, COUNT(*) n, MAX(visit_date) last FROM visits
                         WHERE void_at IS NULL AND barber_id IS NOT NULL AND customer_id IS NOT NULL
                         GROUP BY customer_id, barber_id ORDER BY n, last')->fetchAll() as $r)
    $ra[(int)$r['customer_id']] = (int)$r['barber_id'];     // sắp tăng dần → dòng cuối thắng
  return $ra;
}

/* Bảng tra mã hàng KiotViet → dịch vụ. */
function mhKvMap(): array {
  $map = [];
  foreach (db()->query('SELECT id, name, kind, kv_codes FROM services')->fetchAll() as $s)
    foreach (explode(',', (string)$s['kv_codes']) as $code) {
      $code = mb_strtoupper(trim($code));
      if ($code !== '') $map[$code] = ['id' => (int)$s['id'], 'kind' => $s['kind']];
    }
  return $map;
}

function mhAddFlag(int $visitId, string $flag): void {
  $st = db()->prepare('SELECT flags FROM visits WHERE id = ?');
  $st->execute([$visitId]);
  $cur = array_filter(explode(',', (string)$st->fetchColumn()));
  if (in_array($flag, $cur, true)) return;
  $cur[] = $flag;
  db()->prepare('UPDATE visits SET flags = ? WHERE id = ?')->execute([implode(',', $cur), $visitId]);
}

function mhDelFlag(int $visitId, string $flag): void {
  $st = db()->prepare('SELECT flags FROM visits WHERE id = ?');
  $st->execute([$visitId]);
  $cur = array_filter(explode(',', (string)$st->fetchColumn()));
  $moi = array_values(array_filter($cur, function ($f) use ($flag) { return $f !== $flag; }));
  if (count($moi) !== count($cur))
    db()->prepare('UPDATE visits SET flags = ? WHERE id = ?')->execute([implode(',', $moi), $visitId]);
}

/* Danh sách lượt, kèm dịch vụ và tên người ghi. */
function mhVisitList(string $where, array $args, int $limit = 200): array {
  $st = db()->prepare("SELECT v.*, u.name AS by_name, vu.name AS void_by_name,
                              c.name AS customer_name, c.phone AS customer_phone, b.name AS barber_name
                         FROM visits v
                    LEFT JOIN customers c ON c.id = v.customer_id
                    LEFT JOIN barbers b ON b.id = v.barber_id
                    LEFT JOIN users u  ON u.id  = v.created_by
                    LEFT JOIN users vu ON vu.id = v.void_by
                        WHERE $where
                        ORDER BY v.visit_date DESC, v.visit_time DESC, v.id DESC
                        LIMIT $limit");
  $st->execute($args);
  $rows = $st->fetchAll();
  if (!$rows) return [];
  $ids = array_map(function ($r) { return (int)$r['id']; }, $rows);
  $items = [];
  $q = db()->query('SELECT i.visit_id, i.service_id, i.name, i.kind, i.qty, i.price, i.list_price, i.disc, i.mdisc, i.detail,
                           i.guest, i.barber_id, b.name AS barber_name
                      FROM visit_items i LEFT JOIN barbers b ON b.id = i.barber_id WHERE i.visit_id IN ('
                   . implode(',', $ids) . ') ORDER BY i.id');
  foreach ($q->fetchAll() as $i)
    $items[(int)$i['visit_id']][] = ['name' => $i['name'], 'kind' => $i['kind'], 'service_id' => $i['service_id'] !== null ? (int)$i['service_id'] : null,
                                     'qty' => (int)$i['qty'], 'price' => (int)$i['price'],
                                     'list_price' => (int)$i['list_price'], 'disc' => (int)$i['disc'], 'mdisc' => (int)$i['mdisc'],
                                     'detail' => (string)$i['detail'], 'guest' => (int)$i['guest'],
                                     'barber_id' => $i['barber_id'] !== null ? (int)$i['barber_id'] : null, 'barber_name' => $i['barber_name']];
  /* Báo sai đính kèm từng hoá đơn. */
  $bao = [];
  $q = db()->query('SELECT r.*, u.name AS by_name, ru.name AS res_name FROM bill_reports r
                      LEFT JOIN users u ON u.id = r.created_by LEFT JOIN users ru ON ru.id = r.resolved_by
                     WHERE r.visit_id IN (' . implode(',', $ids) . ') ORDER BY r.id');
  foreach ($q->fetchAll() as $b) $bao[(int)$b['visit_id']][] = mhReportRow($b);
  foreach ($rows as &$r) {
    $r['id'] = (int)$r['id']; $r['customer_id'] = $r['customer_id'] !== null ? (int)$r['customer_id'] : null;
    $r['code'] = mhBillCode($r);
    foreach (['amount', 'subtotal', 'discount', 'tip', 'pay_cash', 'pay_transfer', 'mdisc'] as $k) $r[$k] = (int)$r[$k];
    $r['created_at'] = (int)$r['created_at'];
    $r['created_by'] = $r['created_by'] !== null ? (int)$r['created_by'] : null;
    $r['barber_id'] = $r['barber_id'] !== null ? (int)$r['barber_id'] : null;
    $r['void_at'] = $r['void_at'] !== null ? (int)$r['void_at'] : null;
    $r['items'] = $items[$r['id']] ?? [];
    $r['reports'] = $bao[$r['id']] ?? [];
    $r['flags'] = array_values(array_filter(explode(',', (string)$r['flags'])));
    $r['steps'] = ($r['steps'] ?? '') !== '' ? (json_decode($r['steps'], true) ?: []) : [];
    $r['rating'] = isset($r['rating']) && $r['rating'] !== null ? (int)$r['rating'] : null;
  }
  unset($r);
  return $rows;
}

/* Tên sản phẩm cụ thể đã bán theo từng dòng sản phẩm, hay bán nhất trước,
   kèm giá lần bán gần nhất — quầy chọn lại cho nhanh, giá tự điền. */
function mhProductNames(): array {
  $st = db()->prepare("SELECT i.service_id sid, i.detail d, COUNT(*) n, MAX(i.id) last FROM visit_items i
                         JOIN visits v ON v.id = i.visit_id
                        WHERE i.detail <> '' AND i.service_id IS NOT NULL AND v.void_at IS NULL AND v.visit_date >= ?
                        GROUP BY i.service_id, i.detail ORDER BY n DESC");
  $st->execute([date('Y-m-d', strtotime('-365 days'))]);
  $rows = $st->fetchAll();
  $gia = [];
  if ($rows) foreach (db()->query('SELECT id, list_price FROM visit_items WHERE id IN ('
                                  . implode(',', array_map(function ($r) { return (int)$r['last']; }, $rows)) . ')')->fetchAll() as $r)
    $gia[(int)$r['id']] = (int)$r['list_price'];
  $ra = [];
  foreach ($rows as $r) {
    $sid = (int)$r['sid'];
    if (count($ra[$sid] ?? []) >= 40) continue;
    $ra[$sid][] = ['name' => $r['d'], 'price' => $gia[(int)$r['last']] ?? 0];
  }
  return $ra;
}

function mhReportRow(array $b): array {
  return ['id' => (int)$b['id'], 'visit_id' => $b['visit_id'] !== null ? (int)$b['visit_id'] : null,
          'date' => $b['report_date'], 'note' => $b['note'], 'status' => $b['status'], 'reply' => $b['reply'],
          'by' => $b['by_name'] ?? null, 'at' => (int)$b['created_at'], 'created_by' => $b['created_by'] !== null ? (int)$b['created_by'] : null,
          'res_by' => $b['res_name'] ?? null, 'res_at' => $b['resolved_at'] !== null ? (int)$b['resolved_at'] : null];
}

/* Mã hoá đơn để hiện và in: hoá đơn nhập từ KiotViet giữ mã bên đó
   (HD012586), hoá đơn app tạo là "AG" + số thứ tự. */
function mhBillCode(array $v): string {
  if (!empty($v['kv_invoice'])) return (string)$v['kv_invoice'];
  return 'AG' . str_pad((string)$v['id'], 6, '0', STR_PAD_LEFT);
}

/* ============================================================
   Tính tiền một hoá đơn
   ============================================================

   Một chỗ duy nhất tính giảm giá — app.js tính y hệt để hiện trước, nhưng
   số ghi vào sổ luôn là số máy chủ tính ở đây.

   $lines: [['svc' => dòng services, 'qty' => n, 'unit' => đơn giá, 'mdisc' => giảm tay]]
   Giảm theo hạng và khuyến mãi KHÔNG cộng dồn — lấy mức lớn hơn. Cả hai
   chỉ áp lên dòng được giảm (services.discountable). Món có giảm thêm
   bằng tay (mdisc, tính trên cả dòng) thì bỏ qua hạng/KM — giảm đúng số
   quầy gõ, không phụ thuộc hạng.

   Giảm theo % thì làm tròn GIÁ SAU GIẢM của từng món theo bước chủ chọn
   ($round = 5000 / 10000, $mode 'down' = xuống, có lợi cho khách; 'near'
   = gần nhất): cắt 170k hạng Đồng −5% = 161.500 → 160.000. */
/* Công tắc chung "giảm giá theo hạng": tắt thì khách hạng nào cũng trả giá
   gốc (vẫn giữ hạng, vẫn tích mốc quà) — dùng khi quán chạy chương trình
   riêng hay tạm ngưng ưu đãi. Mặc định bật. */
function mhTierDiscOn(): bool { return mhSetting('tier_disc', '1') !== '0'; }

function mhRoundCfg(): array {
  $b = (int)mhSetting('disc_round', '5000');
  return [in_array($b, [1000, 5000, 10000], true) ? $b : 1000, mhSetting('disc_round_mode', 'down') === 'near' ? 'near' : 'down'];
}

function mhQuote(array $lines, int $tierPct, string $tierName, ?array $promo, ?array $round = null): array {
  [$buoc, $kieu] = $round ?? mhRoundCfg();
  $gross = []; $elig = 0;
  foreach ($lines as $i => $l) {
    $gross[$i] = $l['unit'] * $l['qty'];
    if ((int)$l['svc']['discountable']) $elig += $gross[$i];
  }
  $chia = function (int $tong, array $chon) use ($gross) {
    /* Chia $tong theo tỉ lệ thành tiền các dòng $chon; dòng cuối nhận phần dư. */
    $ra = []; $co = 0; $sum = 0;
    foreach ($chon as $i) $sum += $gross[$i];
    if ($sum <= 0 || $tong <= 0) return $ra;
    $tong = min($tong, $sum);
    $cuoi = end($chon);
    foreach ($chon as $i) {
      $d = $i === $cuoi ? $tong - $co : intdiv($tong * $gross[$i], $sum);
      $ra[$i] = $d; $co += $d;
    }
    return $ra;
  };
  $eligIdx = array_keys(array_filter($lines, function ($l) {
    return (int)$l['svc']['discountable'] === 1 && empty($l['mdisc']) && empty($l['nodisc']);
  }));
  /* Giảm theo hạng là quyền của khách chính — bạn đi cùng không được. */
  $hangIdx = array_values(array_filter($eligIdx, function ($i) use ($lines) { return empty($lines[$i]['guest']); }));

  $pct = function (int $p, array $chon) use ($lines, $buoc, $kieu) {
    $ra = [];
    foreach ($chon as $i) {
      $u = $lines[$i]['unit'];
      $con = $u - (int)round($u * $p / 100000) * 1000;
      $con = $kieu === 'near' ? (int)round($con / $buoc) * $buoc : intdiv($con, $buoc) * $buoc;
      $ra[$i] = ($u - max(0, min($u, $con))) * $lines[$i]['qty'];
    }
    return $ra;
  };
  $tier = $tierPct > 0 ? $pct($tierPct, $hangIdx) : [];
  $pro  = [];
  if ($promo) {
    /* Khuyến mãi chỉ cho vài dịch vụ (vd. chỉ uốn) thì chỉ giảm các dòng đó. */
    $kmIdx = $promo['svc'] ? array_values(array_filter($eligIdx, function ($i) use ($lines, $promo) {
      return in_array((int)$lines[$i]['svc']['id'], $promo['svc'], true); })) : $eligIdx;
    $pro = $promo['kind'] === 'pct' ? $pct((int)$promo['value'], $kmIdx) : $chia((int)$promo['value'], $kmIdx);
  }
  $laKm = array_sum($pro) > array_sum($tier);
  $dung = $laKm ? $pro : $tier;
  $note = '';
  if (array_sum($dung) > 0)
    $note = $laKm ? 'KM: ' . $promo['name'] : 'Hạng ' . $tierName . ' −' . $tierPct . '%';

  $disc = [];
  foreach ($lines as $i => $l) $disc[$i] = min($gross[$i], $dung[$i] ?? 0);
  $tay = [];
  foreach ($lines as $i => $l) {
    $tay[$i] = min($gross[$i], max(0, (int)($l['mdisc'] ?? 0)));
    if ($tay[$i] > 0) $disc[$i] = $tay[$i];
  }
  $ra = ['lines' => [], 'subtotal' => 0, 'discount' => 0, 'total' => 0, 'note' => $note, 'mdisc' => array_sum($tay),
         'promo_used' => $laKm && array_sum($pro) > 0];
  foreach ($lines as $i => $l) {
    $ra['lines'][] = ['net' => $gross[$i] - $disc[$i], 'disc' => $disc[$i], 'gross' => $gross[$i], 'mdisc' => $tay[$i]];
    $ra['subtotal'] += $gross[$i];
    $ra['discount'] += $disc[$i];
  }
  $ra['total'] = $ra['subtotal'] - $ra['discount'];
  return $ra;
}

/* Mức giảm tay quầy bấm đi bấm lại trong 30 ngày qua (cùng món, cùng số tiền,
   cùng lý do) — màn Bán hàng hiện thành nút, khỏi gõ lại một câu cho từng
   khách. Chỉ đếm hoá đơn còn đúng giá niêm yết: chủ đổi giá thì mức cũ biến
   mất ngay, không ai lỡ tay giảm chồng lên giá mới. */
function mhMdiscQuick(): array {
  $st = db()->prepare("SELECT i.service_id AS sid, i.mdisc AS amt, v.mdisc_note AS note, COUNT(*) AS n, MAX(v.id) AS moi
                         FROM visit_items i JOIN visits v ON v.id = i.visit_id JOIN services s ON s.id = i.service_id
                        WHERE i.mdisc >= 1000 AND i.qty = 1 AND i.list_price = s.price AND v.mdisc_note <> ''
                          AND v.void_at IS NULL AND v.visit_date >= ?
                        GROUP BY i.service_id, i.mdisc, lower(trim(v.mdisc_note))
                       HAVING n >= 3 ORDER BY n DESC LIMIT 40");
  $st->execute([date('Y-m-d', strtotime('-30 days'))]);
  $ra = []; $dem = [];
  foreach ($st->fetchAll() as $r) {
    $sid = (int)$r['sid'];
    if (($dem[$sid] = ($dem[$sid] ?? 0) + 1) > 3) continue;
    $ra[] = ['sid' => $sid, 'amt' => (int)$r['amt'], 'note' => trim((string)$r['note'])];
  }
  return $ra;
}

/* Khoản ngoài luồng hay ghi nhất 30 ngày qua (mua nước đá…) — nút bấm điền sẵn ở màn Két. */
function mhMoveQuick(): array {
  $st = db()->prepare("SELECT amount, note, COUNT(*) AS n, MAX(id) AS moi FROM cash_moves
                        WHERE void_at IS NULL AND kind = 'move' AND move_date >= ?
                        GROUP BY amount, lower(trim(note)) HAVING n >= 3 ORDER BY n DESC LIMIT 5");
  $st->execute([date('Y-m-d', strtotime('-30 days'))]);
  return array_map(function ($r) { return ['amount' => (int)$r['amount'], 'note' => trim((string)$r['note'])]; }, $st->fetchAll());
}

/* Khuyến mãi đang chạy hôm nay. */
function mhPromos(bool $todayOnly): array {
  $rows = db()->query('SELECT * FROM promos ORDER BY active DESC, sort, id')->fetchAll();
  $nay = mhToday();
  $ra = [];
  foreach ($rows as $p) {
    $p['id'] = (int)$p['id']; $p['value'] = (int)$p['value']; $p['active'] = (int)$p['active'];
    $p['running'] = $p['active'] && ($p['start_date'] === '' || $p['start_date'] <= $nay)
                    && ($p['end_date'] === '' || $p['end_date'] >= $nay);
    if ($todayOnly && !$p['running']) continue;
    $p['svc'] = mhIntList((string)$p['svc_ids']);
    $p['wd'] = mhIntList((string)$p['weekdays']);
    $p['min_total'] = (int)$p['min_total']; $p['new_only'] = (int)$p['new_only']; $p['once_per'] = (int)$p['once_per'];
    unset($p['svc_ids'], $p['weekdays']);
    $ra[] = $p;
  }
  return $ra;
}

function mhIntList(string $s): array {
  return array_values(array_unique(array_map('intval', array_filter(explode(',', $s), function ($x) { return trim($x) !== ''; }))));
}

/* Khuyến mãi có áp được cho hoá đơn này không: '' = được, còn lại là câu
   giải thích cho quầy. Màn bán hàng (App.promoBlock) kiểm y như vậy để làm
   mờ khuyến mãi không đủ điều kiện; máy chủ kiểm lại lúc thanh toán.
   $ctx: date, min (phút trong ngày; null = không xét giờ — chủ ghi bù ngày
   cũ), subtotal, cid (null = khách lẻ), visits (số hoá đơn trước đây của
   khách), used (khách đã dùng khuyến mãi này chưa), svc (id dịch vụ trên
   hoá đơn, trừ món giảm tay). */
function mhPromoBlock(array $p, array $ctx): string {
  if ($p['wd'] && !in_array((int)date('w', strtotime($ctx['date'])), $p['wd'], true))
    return 'Chỉ áp dụng ' . implode(', ', array_map(function ($d) { return ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][$d] ?? '?'; }, $p['wd']));
  if ($ctx['min'] !== null && ($p['time_from'] !== '' || $p['time_to'] !== '')) {
    $hm = function ($t, $mac) { return $t === '' ? $mac : (int)substr($t, 0, 2) * 60 + (int)substr($t, 3, 2); };
    if ($ctx['min'] < $hm($p['time_from'], 0) || $ctx['min'] >= $hm($p['time_to'], 1440))
      return 'Chỉ áp dụng ' . ($p['time_from'] ?: '00:00') . '–' . ($p['time_to'] ?: '24:00');
  }
  if ($p['min_total'] > 0 && $ctx['subtotal'] < $p['min_total'])
    return 'Hoá đơn từ ' . number_format($p['min_total'], 0, ',', '.') . 'đ';
  if (($p['new_only'] || $p['once_per']) && !$ctx['cid'])
    return 'Nhập SĐT khách để kiểm tra';
  if ($p['new_only'] && $ctx['visits'] > 0) return 'Chỉ cho khách lần đầu đến';
  if ($p['once_per'] && $ctx['used']) return 'Khách đã dùng khuyến mãi này rồi';
  if ($p['svc'] && !array_intersect($p['svc'], $ctx['svc'])) return 'Hoá đơn chưa có dịch vụ được giảm';
  return '';
}

function mhServices(bool $activeOnly): array {
  $rows = db()->query('SELECT * FROM services' . ($activeOnly ? ' WHERE active = 1' : '') . ' ORDER BY sort, id')->fetchAll();
  foreach ($rows as &$s) {
    foreach (['id', 'price', 'active', 'sort', 'wage', 'discountable', 'duration', 'bookable'] as $k) $s[$k] = (int)$s[$k];
    $s['grp'] = (string)$s['grp']; $s['note'] = (string)$s['note'];
    $s['comm_pct'] = (float)$s['comm_pct'];
  }
  unset($s);
  return $rows;
}

/* ============================================================
   Lương thợ
   ============================================================

   Lương = lương cứng + Σ(tiền thợ mỗi lượt × số lượt) + Σ(% hoa hồng ×
   tiền thực thu của dòng) + tip (nếu tip trả cuối tháng) + thưởng/trừ.
   Thợ của cả hoá đơn nhận phần của mọi dòng trong hoá đơn đó.

   Tip: mặc định trả thợ CUỐI NGÀY từ két (đúng như file chốt ca của quán)
   — khi đó chốt ca trừ tip ra, lương tháng không cộng nữa. */
function mhTipMonthly(): bool { return false; }     // quán trả tip trong ngày từ két — lương tháng không cộng

/* KPI của tháng; chưa đặt thì lấy tháng gần nhất trước đó. */
function mhKpi(string $month): array {
  $ra = [];
  $st = db()->prepare('SELECT k.* FROM payroll_kpi k WHERE k.month = (SELECT MAX(month) FROM payroll_kpi
                         WHERE barber_id = k.barber_id AND month <= ?)');
  $st->execute([$month]);
  foreach ($st->fetchAll() as $k)
    $ra[(int)$k['barber_id']] = ['cuts' => (int)$k['cuts'], 'combo' => (int)$k['combo'], 'chem' => (int)$k['chem'],
                                 'prod' => (int)$k['prod'], 'from' => $k['month']];
  return $ra;
}

function mhPayroll(string $month): array {
  $svc = [];
  foreach (mhServices(false) as $s) $svc[$s['id']] = $s;
  $coTip = mhTipMonthly();
  $kpi = mhKpi($month);

  $tho = [];
  foreach (mhBarbers() as $b)
    $tho[$b['id']] = ['id' => $b['id'], 'name' => $b['name'], 'active' => $b['active'],
                      'base' => (int)$b['base_salary'], 'bills' => 0, 'revenue' => 0, 'tip' => 0,
                      'wage' => 0, 'sales' => 0, 'comm' => 0, 'adj' => 0, 'rows' => [], 'adjust' => [],
                      /* Số cho KPI: đầu cắt (dịch vụ cắt không phải combo), số combo,
                         doanh thu hoá chất, doanh thu sản phẩm — đúng 4 cột "Tổng" ở
                         bảng lương tay của quán. */
                      'kpi_now' => ['cuts' => 0, 'combo' => 0, 'chem' => 0, 'prod' => 0],
                      'kpi' => $kpi[$b['id']] ?? null, 'groups' => []];

  $st = db()->prepare("SELECT v.id, v.barber_id, v.amount, v.tip FROM visits v
                        WHERE v.void_at IS NULL AND v.barber_id IS NOT NULL AND v.visit_date LIKE ?");
  $st->execute([$month . '-%']);
  $bills = $st->fetchAll();
  foreach ($bills as $v) {
    $b = (int)$v['barber_id'];
    if (!isset($tho[$b])) continue;
    $tho[$b]['bills']++;
    $tho[$b]['revenue'] += (int)$v['amount'];
    $tho[$b]['tip'] += (int)$v['tip'];
  }
  /* Dòng của bạn đi cùng do thợ khác làm thì về thợ đó: chuyển doanh thu
     và tính thêm một hoá đơn cho thợ đó. */
  $st = db()->prepare("SELECT v.barber_id vb, i.barber_id ib, SUM(i.price) p FROM visit_items i JOIN visits v ON v.id = i.visit_id
                        WHERE v.void_at IS NULL AND v.visit_date LIKE ? AND i.barber_id IS NOT NULL
                          AND (v.barber_id IS NULL OR i.barber_id <> v.barber_id)
                        GROUP BY v.id, i.barber_id");
  $st->execute([$month . '-%']);
  foreach ($st->fetchAll() as $r) {
    $ib = (int)$r['ib']; $vb = $r['vb'] !== null ? (int)$r['vb'] : null;
    if ($vb !== null && isset($tho[$vb])) $tho[$vb]['revenue'] -= (int)$r['p'];
    if (isset($tho[$ib])) { $tho[$ib]['revenue'] += (int)$r['p']; $tho[$ib]['bills']++; }
  }
  $st = db()->prepare("SELECT COALESCE(i.barber_id, v.barber_id) AS barber_id, i.service_id, i.name, SUM(i.qty) q, SUM(i.price) p
                         FROM visit_items i JOIN visits v ON v.id = i.visit_id
                        WHERE v.void_at IS NULL AND COALESCE(i.barber_id, v.barber_id) IS NOT NULL AND v.visit_date LIKE ?
                        GROUP BY COALESCE(i.barber_id, v.barber_id), COALESCE(i.service_id, -1), CASE WHEN i.service_id IS NULL THEN i.name END");
  $st->execute([$month . '-%']);
  foreach ($st->fetchAll() as $r) {
    $b = (int)$r['barber_id'];
    if (!isset($tho[$b])) continue;
    $s = $r['service_id'] !== null ? ($svc[(int)$r['service_id']] ?? null) : null;
    $q = (int)$r['q']; $p = (int)$r['p'];
    $wage = $s ? $s['wage'] * $q : 0;
    $comm = $s && $s['comm_pct'] > 0 ? (int)round($p * $s['comm_pct'] / 100) : 0;
    $tho[$b]['rows'][] = ['name' => $s ? $s['name'] : $r['name'], 'qty' => $q, 'sales' => $p,
                          'rate' => $s ? $s['wage'] : 0, 'wage' => $wage,
                          'comm_pct' => $s ? $s['comm_pct'] : 0, 'comm' => $comm];
    $tho[$b]['wage'] += $wage;
    $tho[$b]['comm'] += $comm;
    if ($s && $s['comm_pct'] > 0) $tho[$b]['sales'] += $p;
    $g = $s ? $s['grp'] : '?';
    $tho[$b]['groups'][$g]['qty'] = ($tho[$b]['groups'][$g]['qty'] ?? 0) + $q;
    $tho[$b]['groups'][$g]['sales'] = ($tho[$b]['groups'][$g]['sales'] ?? 0) + $p;
    $k = &$tho[$b]['kpi_now'];
    if ($s && $s['grp'] === 'B') $k['combo'] += $q;
    elseif ($s && $s['kind'] === 'cut') $k['cuts'] += $q;
    if ($s && $s['grp'] === 'C') $k['chem'] += $p;
    if ($s && ($s['grp'] === 'D' || $s['kind'] === 'product')) $k['prod'] += $p;
    unset($k);
  }
  $st = db()->prepare('SELECT * FROM payroll_adjust WHERE month = ? ORDER BY sort, id');
  $st->execute([$month]);
  foreach ($st->fetchAll() as $a) {
    $b = (int)$a['barber_id'];
    if (!isset($tho[$b])) continue;
    $tho[$b]['adjust'][] = ['id' => (int)$a['id'], 'label' => $a['label'], 'amount' => (int)$a['amount'],
                            'qty' => (int)$a['qty'], 'rate' => (int)$a['rate'], 'recurring' => (int)$a['recurring'],
                            'note' => (string)$a['note'], 'grp' => (string)$a['grp']];
    $tho[$b]['adj'] += (int)$a['amount'];
  }
  $ra = [];
  foreach ($tho as $t) {
    if (!$t['active'] && !$t['bills'] && !$t['adjust']) continue;     // thợ đã nghỉ, tháng này không làm
    usort($t['rows'], function ($a, $b) { return $b['qty'] <=> $a['qty']; });
    $t['total'] = $t['base'] + $t['wage'] + $t['comm'] + ($coTip ? $t['tip'] : 0) + $t['adj'];
    $ra[] = $t;
  }
  $st = db()->prepare('SELECT COUNT(*) FROM visits WHERE void_at IS NULL AND barber_id IS NULL AND visit_date LIKE ?');
  $st->execute([$month . '-%']);
  return ['month' => $month, 'rows' => $ra, 'tip_included' => $coTip, 'no_barber' => (int)$st->fetchColumn(),
          'groups' => mhGroups()];
}

/* ============================================================
   Chốt ca
   ============================================================

   Tiền phải có trong két = tiền đầu ca + tiền mặt thu từ hoá đơn
   ± ngoài luồng − tip trả thợ từ két (nếu tip trả hằng ngày).
   Giống hệt công thức file "Augustus - Chốt ca": đầu ca + doanh thu −
   chuyển khoản − tip ± ngoài luồng. */
function mhShiftCalc(string $date, int $opening): array {
  $st = db()->prepare('SELECT COALESCE(SUM(pay_cash),0) c, COALESCE(SUM(pay_transfer),0) t, COALESCE(SUM(tip),0) tip,
                              COALESCE(SUM(amount),0) a, COUNT(*) n
                         FROM visits WHERE void_at IS NULL AND visit_date = ?');
  $st->execute([$date]);
  $v = $st->fetch();
  $st = db()->prepare('SELECT COALESCE(SUM(amount),0) FROM cash_moves WHERE void_at IS NULL AND move_date = ?');
  $st->execute([$date]);
  $moves = (int)$st->fetchColumn();
  $tipsOut = mhTipMonthly() ? 0 : (int)$v['tip'];
  return ['opening' => $opening, 'cash_sales' => (int)$v['c'], 'transfer' => (int)$v['t'], 'revenue' => (int)$v['a'],
          'tips' => (int)$v['tip'], 'tips_out' => $tipsOut, 'moves' => $moves, 'bills' => (int)$v['n'],
          'expected' => $opening + (int)$v['c'] + $moves - $tipsOut];
}


/* ============================================================
   Két & giao ca — như bên gym
   ============================================================ */

const MH_CA = ['Ca sáng', 'Ca chiều', 'Ca tối', 'Cả ngày'];

/* Két đang mở: mọi thứ close_id NULL. Phải có = để lại của lần chốt trước
   + chủ chỉnh + lệch lúc nhận ca + tiền mặt hoá đơn ± ngoài luồng
   − chủ rút giữa ca − tip trả thợ. */
function mhDrawer(): array {
  $pdo  = db();
  $so   = function (string $sql) use ($pdo): int { return (int)$pdo->query($sql)->fetchColumn(); };
  $last = $pdo->query('SELECT * FROM drawer_closes ORDER BY closed_at DESC, id DESC LIMIT 1')->fetch();
  /* Lần đầu dùng két theo ca: tiền đầu = tiền để lại tủ của lần chốt theo ngày gần nhất. */
  $dau = $last ? (int)$last['handover_cash']
               : $so('SELECT COALESCE((SELECT keep FROM shift_close ORDER BY close_date DESC LIMIT 1), 0)');
  $v = $pdo->query('SELECT COALESCE(SUM(pay_cash),0) c, COALESCE(SUM(pay_transfer),0) t, COALESCE(SUM(tip),0) tip,
                           COALESCE(SUM(amount),0) a, COUNT(*) n
                      FROM visits WHERE close_id IS NULL AND void_at IS NULL')->fetch();
  $m = function (string $k) use ($so) {
    return $so("SELECT COALESCE(SUM(amount),0) FROM cash_moves WHERE close_id IS NULL AND void_at IS NULL AND kind = '$k'");
  };
  $d = [
    'opening_cash'  => $dau,
    'adjust_cash'   => $m('dc'),
    'open_adjust'   => $so('SELECT COALESCE(SUM(cash_counted - cash_expected),0) FROM drawer_opens WHERE close_id IS NULL'),
    'cash_sales'    => (int)$v['c'], 'transfer' => (int)$v['t'], 'tips' => (int)$v['tip'],
    'revenue'       => (int)$v['a'], 'bills' => (int)$v['n'],
    'moves_cash'    => $m('move'),
    'withdraw_cash' => -$m('rut'),
  ];
  $d['tips_out'] = mhTipMonthly() ? 0 : $d['tips'];
  $d['expected_cash'] = $d['opening_cash'] + $d['adjust_cash'] + $d['open_adjust'] + $d['cash_sales']
                      + $d['moves_cash'] - $d['withdraw_cash'] - $d['tips_out'];
  $d['last_close'] = $last ? ['id' => (int)$last['id'], 'kind' => $last['kind'], 'shift_name' => $last['shift_name'],
                              'who' => $last['who'], 'closed_at' => (int)$last['closed_at'], 'work_date' => $last['work_date']] : null;
  $d['opened_at'] = $last ? (int)$last['closed_at'] : null;
  /* Tiền mặc định: lần chủ rút két gần nhất để lại bao nhiêu — gợi ý sẵn. */
  $d['float_cash'] = $so("SELECT COALESCE((SELECT handover_cash FROM drawer_closes WHERE kind = 'rut'
                                           ORDER BY closed_at DESC, id DESC LIMIT 1), 0)");
  $nh = $pdo->query('SELECT * FROM drawer_opens WHERE close_id IS NULL ORDER BY at DESC, id DESC LIMIT 1')->fetch();
  $d['received'] = $nh ? ['id' => (int)$nh['id'], 'shift_name' => $nh['shift_name'], 'who' => $nh['who'], 'at' => (int)$nh['at'],
                          'cash_diff' => (int)$nh['cash_counted'] - (int)$nh['cash_expected']] : null;
  return $d;
}

/* Những người có thể nhận / chốt ca: chủ và nhân viên quầy (tài khoản nhân
   viên riêng). Thợ không đứng quầy. Ai đang chấm công trong ca thì lên đầu.
   Chưa tạo tài khoản nhân viên nào thì còn tên tài khoản quầy chung. */
function mhDrawerPeople(): array {
  $rows = db()->query("SELECT u.name, u.role,
                              (SELECT a.clock_in_at FROM attendance a WHERE a.user_id = u.id AND a.clock_out_at IS NULL) AS vao
                         FROM users u WHERE u.active = 1 AND u.role IN ('owner','staff','counter')
                        ORDER BY (vao IS NULL), CASE u.role WHEN 'staff' THEN 0 WHEN 'owner' THEN 1 ELSE 2 END, u.name")->fetchAll();
  $coNv = false;
  foreach ($rows as $r) if ($r['role'] === 'staff') $coNv = true;
  $ten = [];
  foreach ($rows as $r) {
    if ($r['role'] === 'counter' && $coNv) continue;
    if (isset($ten[$r['name']])) continue;
    $ten[$r['name']] = ['name' => $r['name'], 'ghi' => $r['role'] === 'owner' ? 'chủ' : 'quầy',
                        'in_shift' => $r['vao'] !== null];
  }
  return array_values($ten);
}

/* Khoản cộng / trừ lương: đọc và kiểm ô nhập (dùng chung cho thêm và sửa). */
function mhPayAdjInput(): array {
  $label = trim((string)inp('label', ''));
  $qty = max(1, min(10000, (int)inp('qty', 1)));
  $rate = abs((int)inp('rate', 0));
  $amt = (inp('sign', 1) < 0 ? -1 : 1) * $qty * $rate;
  if ($label === '') out(['ok' => false, 'error' => 'Ghi nội dung (thưởng, ứng lương…).'], 400);
  if ($amt === 0) out(['ok' => false, 'error' => 'Nhập số tiền.'], 400);
  return ['label' => mb_substr($label, 0, 120), 'qty' => $qty, 'rate' => $rate, 'amount' => $amt,
          'recurring' => inp('recurring') ? 1 : 0, 'note' => mb_substr(trim((string)inp('note', '')), 0, 300),
          'grp' => mb_substr(trim(preg_replace('/\s+/u', ' ', (string)inp('grp', ''))), 0, 40)];
}

function mhPayClosedOr409(string $m): void {
  $st = db()->prepare('SELECT 1 FROM payroll_closed WHERE month = ?'); $st->execute([$m]);
  if ($st->fetchColumn()) out(['ok' => false, 'error' => 'Tháng này đã chốt lương — mở lại rồi mới sửa.'], 409);
}

/* Khoản "hằng tháng" của tháng gần nhất trước đó mà tháng $m chưa có.
   Trả [tháng gốc | null, các khoản còn thiếu]. So từng khoản một: cùng tên +
   cùng nhóm trước, rồi mới tới cùng tên (chủ vừa đổi nhóm ở tháng này), và
   mỗi khoản đang có chỉ khớp một lần — hai khoản trùng tên khác nhóm thì chép
   đủ cả hai, bấm chép hai lần cũng không nhân đôi. */
function mhPayRecurMissing(string $m, int $bid): array {
  $st = db()->prepare('SELECT MAX(month) FROM payroll_adjust WHERE barber_id = ? AND recurring = 1 AND month < ?');
  $st->execute([$bid, $m]);
  $tu = $st->fetchColumn();
  if (!$tu) return [null, []];
  $lay = function (string $dk, array $args): array {
    $st = db()->prepare("SELECT * FROM payroll_adjust WHERE $dk ORDER BY sort, id"); $st->execute($args); return $st->fetchAll();
  };
  $goc = $lay('barber_id = ? AND recurring = 1 AND month = ?', [$bid, $tu]);
  $co  = $lay('barber_id = ? AND month = ?', [$bid, $m]);
  $ten = fn($a) => ((int)$a['amount'] > 0 ? '+' : '-') . mb_strtolower(trim($a['label']));
  foreach ([fn($a) => $ten($a) . '|' . mb_strtolower(trim($a['grp'])), $ten] as $khoa)
    foreach ($goc as $i => $g)
      foreach ($co as $k => $c)
        if ($khoa($g) === $khoa($c)) { unset($goc[$i], $co[$k]); break; }
  return [(string)$tu, array_values($goc)];
}

/* Bảng lương đang mở, kèm những gì màn Lương cần để đỡ gõ và đỡ sót:
   - chep: thợ nào tháng này CHƯA có khoản hằng tháng nào (chép rồi mà chủ cố ý
     xoá bớt một khoản thì thôi, không nhắc lại);
   - bao_sai: báo sai hoá đơn của tháng chưa xử lý — nhầm thợ là sai tiền công;
   - goi_y: các khoản đã từng ghi, khoản mới nhất trước — chọn tên là điền số. */
function mhPayOut(string $m): array {
  $co = db()->prepare('SELECT DISTINCT barber_id FROM payroll_adjust WHERE month = ? AND recurring = 1');
  $co->execute([$m]);
  $co = array_map('intval', $co->fetchAll(PDO::FETCH_COLUMN));
  $chep = [];
  foreach (mhBarbers(true) as $b) {
    if (in_array($b['id'], $co, true)) continue;
    [$tu, $ds] = mhPayRecurMissing($m, $b['id']);
    if ($ds) $chep[] = ['id' => $b['id'], 'name' => $b['name'], 'tu' => $tu, 'n' => count($ds)];
  }
  $bs = db()->prepare("SELECT COUNT(*) FROM bill_reports WHERE status = 'open' AND report_date LIKE ?");
  $bs->execute([$m . '-%']);
  $goi = db()->query("SELECT label, grp, amount, qty, rate, recurring, MAX(id) AS moi FROM payroll_adjust
                       GROUP BY lower(trim(label)), amount > 0 ORDER BY moi DESC LIMIT 60")->fetchAll();
  return ['ok' => true, 'closed' => null] + mhPayroll($m)
       + ['chep' => $chep, 'bao_sai' => (int)$bs->fetchColumn(),
          'goi_y' => array_map(function ($a) {
            return ['label' => trim((string)$a['label']), 'grp' => (string)$a['grp'], 'sign' => (int)$a['amount'] > 0 ? 1 : -1,
                    'qty' => (int)$a['qty'], 'rate' => (int)$a['rate'] ?: abs((int)$a['amount']), 'recurring' => (int)$a['recurring']];
          }, $goi)];
}

/* ---------------- chấm công (mã 6 số như bên gym) ---------------- */

const MH_CODE_PERIOD = 30;      // giây — mã trên máy quầy đổi mỗi 30 giây
const MH_MAX_SHIFT_HOURS = 14;  // ca dài hơn thì gắn cờ TOO_LONG

function mhSetSetting(string $key, string $value): void {
  db()->prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      ->execute([$key, $value]);
}

function mhCcSecret(): string {
  $s = mhSetting('cc_secret', '');
  if ($s === '') { $s = bin2hex(random_bytes(32)); mhSetSetting('cc_secret', $s); }
  return $s;
}

function mhCcWindow(?int $at = null): int { return intdiv($at ?? time(), MH_CODE_PERIOD); }

/* Rút 6 số từ HMAC theo kiểu TOTP: cùng cửa sổ thì máy quầy và máy chủ ra
   cùng một mã, không cần lưu mã nào. */
function mhCcCode(int $w): string {
  $h   = hash_hmac('sha256', (string)$w, mhCcSecret(), true);
  $off = ord($h[strlen($h) - 1]) & 0x0f;
  $num = ((ord($h[$off]) & 0x7f) << 24) | (ord($h[$off + 1]) << 16) | (ord($h[$off + 2]) << 8) | ord($h[$off + 3]);
  return str_pad((string)($num % 1000000), 6, '0', STR_PAD_LEFT);
}

/* Nhận cả cửa sổ trước / sau để bù người gõ đúng lúc mã đang đổi. */
function mhCcVerify(string $input): ?int {
  $input = preg_replace('/\D/', '', $input);
  if (strlen($input) !== 6) return null;
  $now = mhCcWindow();
  foreach ([$now, $now - 1, $now + 1] as $w) if (hash_equals(mhCcCode($w), $input)) return $w;
  return null;
}

/* Một mã chỉ dùng một lần cho mỗi người (mã sống 30 giây — đủ để chấm vào
   rồi chấm ra luôn nếu không chặn). */
function mhCcUsed(int $uid, int $w): bool {
  $st = db()->prepare('SELECT 1 FROM attendance WHERE user_id = ? AND (in_code_window = ? OR out_code_window = ?) LIMIT 1');
  $st->execute([$uid, $w, $w]);
  return (bool)$st->fetchColumn();
}

function mhDistance(float $lat1, float $lng1, float $lat2, float $lng2): int {
  $R = 6371000.0;
  $dLat = deg2rad($lat2 - $lat1); $dLng = deg2rad($lng2 - $lng1);
  $a = sin($dLat / 2) ** 2 + cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * sin($dLng / 2) ** 2;
  return (int)round($R * 2 * atan2(sqrt($a), sqrt(1 - $a)));
}

/* Kiểm mã + đọc vị trí. Trả [cửa sổ, lat, lng, mét, xa?]. Sai mã thì dừng
   luôn. GPS không chặn (giả được, mà máy bắt sóng kém thì khổ người thật) —
   chỉ ghi lại và gắn cờ cho chủ nhìn. */
function mhCcGuard(int $uid): array {
  $w = mhCcVerify((string)inp('code', ''));
  if ($w === null) out(['ok' => false, 'error' => 'Mã không đúng hoặc đã hết hạn. Nhìn lại màn hình ở quầy.'], 400);
  if (mhCcUsed($uid, $w)) out(['ok' => false, 'error' => 'Mã này bạn vừa dùng rồi. Đợi mã mới hiện lên.'], 400);
  $lat = inp('lat'); $lng = inp('lng');
  if ($lat === null || $lng === null || !is_numeric($lat) || !is_numeric($lng)) return [$w, null, null, null, false];
  $lat = (float)$lat; $lng = (float)$lng;
  $sLat = mhSetting('shop_lat'); $sLng = mhSetting('shop_lng');
  if ($sLat === null || $sLng === null || $sLat === '') return [$w, $lat, $lng, null, false];
  $d = mhDistance($lat, $lng, (float)$sLat, (float)$sLng);
  return [$w, $lat, $lng, $d, $d > (int)mhSetting('shop_radius_m', '150')];
}

function mhCcAddFlag(int $id, string $flag): void {
  $st = db()->prepare('SELECT flags FROM attendance WHERE id = ?'); $st->execute([$id]);
  $cur = array_filter(explode(',', (string)$st->fetchColumn()));
  if (in_array($flag, $cur, true)) return;
  $cur[] = $flag;
  db()->prepare('UPDATE attendance SET flags = ? WHERE id = ?')->execute([implode(',', $cur), $id]);
}

function mhCcHours(array $a, ?int $now = null): float {
  $end = $a['clock_out_at'] !== null ? (int)$a['clock_out_at'] : ($now ?? time());
  return round(max(0, $end - (int)$a['clock_in_at']) / 3600, 2);
}

function mhCcRow(array $r, ?int $now = null): array {
  return [
    'id' => (int)$r['id'], 'user_id' => (int)$r['user_id'], 'name' => $r['name'] ?? '', 'role' => $r['role'] ?? '',
    'date' => $r['work_date'],
    'in_at' => (int)$r['clock_in_at'], 'out_at' => $r['clock_out_at'] !== null ? (int)$r['clock_out_at'] : null,
    'in' => date('H:i', (int)$r['clock_in_at']), 'out' => $r['clock_out_at'] !== null ? date('H:i', (int)$r['clock_out_at']) : null,
    'hours' => mhCcHours($r, $now),
    'in_dist_m' => $r['in_dist_m'] !== null ? (int)$r['in_dist_m'] : null,
    'out_dist_m' => $r['out_dist_m'] !== null ? (int)$r['out_dist_m'] : null,
    'flags' => array_values(array_filter(explode(',', (string)$r['flags']))),
    'note' => (string)$r['note'],
  ];
}

/* Ca mặc định theo giờ: trước 12h ca sáng, trước 17h ca chiều, còn lại ca tối. */
function mhCaTheoGio(?int $at = null): string {
  $h = (int)date('G', $at ?? time());
  return $h < 12 ? 'Ca sáng' : ($h < 17 ? 'Ca chiều' : 'Ca tối');
}

function mhCloseRow(array $c): array {
  $r = ['id' => (int)$c['id'], 'work_date' => $c['work_date'], 'kind' => $c['kind'], 'shift_name' => $c['shift_name'],
        'who' => $c['who'], 'by_name' => $c['by_name'] ?? null, 'note' => $c['note'],
        'opened_at' => $c['opened_at'] !== null ? (int)$c['opened_at'] : null];
  foreach (['closed_at', 'opening_cash', 'adjust_cash', 'open_adjust', 'cash_sales', 'transfer', 'tips', 'tips_out', 'moves_cash',
            'withdraw_cash', 'revenue', 'bills', 'expected_cash', 'counted_cash', 'diff', 'handover_cash'] as $k) $r[$k] = (int)$c[$k];
  return $r;
}

function mhOpenRow(array $o): array {
  return ['id' => (int)$o['id'], 'shift_name' => $o['shift_name'], 'who' => $o['who'], 'at' => (int)$o['at'],
          'cash_expected' => (int)$o['cash_expected'], 'cash_counted' => (int)$o['cash_counted'],
          'diff' => (int)$o['cash_counted'] - (int)$o['cash_expected'], 'note' => $o['note']];
}

/* Khoản ngoài luồng / chủ rút / chỉnh đầu ca của một biên bản (hoặc két đang mở). */
function mhDrawerMoves(?int $closeId): array {
  $st = db()->prepare('SELECT m.*, u.name AS by_name FROM cash_moves m LEFT JOIN users u ON u.id = m.created_by
                        WHERE m.void_at IS NULL AND ' . ($closeId === null ? 'm.close_id IS NULL' : 'm.close_id = ?') . ' ORDER BY m.id');
  $st->execute($closeId === null ? [] : [$closeId]);
  return array_map(function ($m) {
    return ['id' => (int)$m['id'], 'kind' => $m['kind'], 'amount' => (int)$m['amount'], 'note' => $m['note'],
            'by' => $m['by_name'], 'time' => date('H:i', (int)$m['created_at']), 'date' => $m['move_date']];
  }, $st->fetchAll());
}

/* Các bước dùng chung của nhận ca / chốt ca / rút két (gọi từ index.php). */
/* Người nhận / chốt ca: chọn ở máy quầy (máy quầy dùng chung một tài khoản). */
function ketNguoi(array $u): string {
  $ai = mb_substr(trim((string)inp('who', '')), 0, 60);
  if ($ai === '') out(['ok' => false, 'error' => 'Chọn người nhận / chốt ca.'], 400);
  return $ai;
}
function ketCa(): string {
  $ca = trim((string)inp('shift_name', ''));
  return in_array($ca, MH_CA, true) ? $ca : mhCaTheoGio();
}
function ketDem(): int {
  $n = (int)inp('counted_cash', -1);
  if ($n < 0 || $n > 500000000) out(['ok' => false, 'error' => 'Chưa nhập số tiền đếm được trong két.'], 400);
  return $n;
}
/* Người đếm theo con số họ thấy trên màn. Có người bán thêm trong lúc đếm
   thì số đó cũ rồi — bắt nhìn lại, đừng chốt một khoản lệch không có thật. */
function ketKhop(array $d, string $viec): void {
  if (inp('expected_cash') !== null && (int)inp('expected_cash') !== $d['expected_cash']) {
    db()->exec('ROLLBACK');
    out(['ok' => false, 'code' => 'changed', 'drawer' => $d,
         'error' => 'Vừa có giao dịch mới trong lúc đếm — két giờ phải có ' . number_format($d['expected_cash'], 0, ',', '.')
                  . 'đ. Kiểm lại rồi ' . $viec . '.'], 409);
  }
}
function ketGhiChu(int $lech): string {
  $ghi = mb_substr(trim((string)inp('note', '')), 0, 300);
  if ($lech !== 0 && mb_strlen($ghi) < 3)
    out(['ok' => false, 'code' => 'need_note', 'error' => 'Két ' . ($lech > 0 ? 'dư ' : 'thiếu ')
         . number_format(abs($lech), 0, ',', '.') . 'đ — ghi lý do rồi bấm lại.'], 400);
  return $ghi;
}

/* Chốt ca: đếm két, để lại HẾT trong két cho ca sau / cho chủ rút cuối
   ngày, gom mọi khoản chưa chốt vào biên bản. BEGIN IMMEDIATE: khoá ghi
   trong lúc chốt, không có hoá đơn nào lọt giữa lúc cộng và lúc gắn số. */
function ketChot(array $u, string $loai, string $ai, string $ca, int $dem, int $deLai, string $viec): array {
  $pdo = db();
  $pdo->exec('BEGIN IMMEDIATE');
  try {
    $d = mhDrawer();
    if ($loai === 'rut' && $d['received']) {
      $pdo->exec('ROLLBACK');
      out(['ok' => false, 'code' => 'received', 'error' => $d['received']['shift_name'] . ' đang do ' . $d['received']['who']
           . ' giữ — chốt ca xong rồi mới rút két.'], 409);
    }
    if ($loai === 'close' && $d['received']) $ca = $d['received']['shift_name'];   // chốt đúng ca đã nhận
    ketKhop($d, $viec);
    $lech = $dem - $d['expected_cash'];
    $ghi = ketGhiChu($lech);
    if ($loai === 'close') $deLai = $dem;
    $now = time();
    $pdo->prepare('INSERT INTO drawer_closes (work_date, kind, shift_name, who, user_id, opened_at, closed_at, opening_cash, adjust_cash,
                     open_adjust, cash_sales, transfer, tips, tips_out, moves_cash, withdraw_cash, revenue, bills, expected_cash,
                     counted_cash, diff, handover_cash, note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        ->execute([mhToday($now), $loai, $loai === 'rut' ? '' : $ca, $ai, $u['id'], $d['opened_at'], $now, $d['opening_cash'],
                   $d['adjust_cash'], $d['open_adjust'], $d['cash_sales'], $d['transfer'], $d['tips'], $d['tips_out'],
                   $d['moves_cash'], $d['withdraw_cash'], $d['revenue'], $d['bills'], $d['expected_cash'], $dem, $lech, $deLai, $ghi]);
    $cid = (int)$pdo->lastInsertId();
    foreach (['visits', 'cash_moves', 'drawer_opens'] as $b) $pdo->exec("UPDATE $b SET close_id = $cid WHERE close_id IS NULL");
    $pdo->exec('COMMIT');
  } catch (Throwable $e) { try { $pdo->exec('ROLLBACK'); } catch (Throwable $e2) {} throw $e; }
  return ['ok' => true, 'id' => $cid, 'kind' => $loai, 'shift_name' => $loai === 'rut' ? '' : $ca, 'who' => $ai,
          'expected_cash' => $d['expected_cash'], 'counted_cash' => $dem, 'diff' => $lech, 'handover_cash' => $deLai,
          'transfer' => $d['transfer'], 'tips_out' => $d['tips_out'], 'bills' => $d['bills']];
}

/* ============================================================
   Đặt lịch
   ============================================================ */

/* Cấu hình đặt lịch (settings): giờ mở / đóng cửa, bước giờ, khách được tự
   đặt không, đặt trước tối đa mấy ngày, phải đặt trước ít nhất mấy phút,
   những thứ trong tuần quán nghỉ (0 = CN), lời nhắn trên trang đặt lịch. */
function mhBookCfg(): array {
  $hm = function (string $s, int $mac) { return preg_match('/^(\d{1,2}):(\d{2})$/', $s, $m) ? (int)$m[1] * 60 + (int)$m[2] : $mac; };
  $nghi = array_values(array_map('intval', array_filter(explode(',', mhSetting('book_closed_days', '')),
                                                       function ($d) { return preg_match('/^[0-6]$/', trim($d)); })));
  return ['open' => $hm(mhSetting('book_open', '09:00'), 540), 'close' => $hm(mhSetting('book_close', '20:00'), 1200),
          'step' => in_array((int)mhSetting('book_step', '15'), [15, 30], true) ? (int)mhSetting('book_step', '15') : 15,
          'online' => mhSetting('book_online', '1') === '1', 'days' => max(1, min(60, (int)mhSetting('book_days', '14'))),
          'notice' => max(0, min(1440, (int)mhSetting('book_notice', '60'))), 'closed_days' => $nghi,
          'msg' => mhSetting('book_msg', ''),
          /* Khách bỏ hẹn từng này lần (180 ngày gần đây) thì không tự đặt online được nữa. */
          'noshow_block' => max(1, (int)mhSetting('book_noshow_block', '2'))];
}

function mhNowMin(): int { return (int)date('G') * 60 + (int)date('i'); }

/* Lịch bận của từng thợ trong ngày: lịch hẹn còn hiệu lực + giờ nghỉ.
   [barber_id => [[từ, đến, booking_id|0], …]] */
function mhBusy(string $date, int $boQua = 0): array {
  $ra = [];
  $st = db()->prepare("SELECT id, barber_id, start_min, dur FROM bookings
                        WHERE book_date = ? AND status IN ('booked', 'arrived') AND barber_id IS NOT NULL AND id <> ?");
  $st->execute([$date, $boQua]);
  foreach ($st->fetchAll() as $b) $ra[(int)$b['barber_id']][] = [(int)$b['start_min'], (int)$b['start_min'] + (int)$b['dur'], (int)$b['id']];
  $st = db()->prepare('SELECT barber_id, start_min, end_min FROM barber_off WHERE off_date = ?');
  $st->execute([$date]);
  foreach ($st->fetchAll() as $o) $ra[(int)$o['barber_id']][] = [(int)$o['start_min'], (int)$o['end_min'], 0];
  return $ra;
}

function mhFreeAt(array $busy, int $bid, int $tu, int $den): bool {
  foreach ($busy[$bid] ?? [] as [$a, $b]) if ($tu < $b && $a < $den) return false;
  return true;
}

/* Giờ còn trống trong ngày cho một lần làm dài $dur phút: [[phút, [thợ trống…]], …].
   $online: theo luật khách tự đặt (đặt trước tối thiểu, tối đa mấy ngày). */
function mhSlots(string $date, int $dur, ?int $bid, bool $online, int $boQua = 0): array {
  $cfg = mhBookCfg();
  $nay = mhToday();
  if ($date < $nay) return [];
  if (in_array((int)date('w', strtotime($date)), $cfg['closed_days'], true)) return [];
  if ($online && $date > date('Y-m-d', strtotime("+{$cfg['days']} days"))) return [];
  $tho = array_column(mhBarbers(true), 'id');
  if ($bid) $tho = in_array($bid, $tho, true) ? [$bid] : [];
  if (!$tho) return [];
  $busy = mhBusy($date, $boQua);
  $tuGio = $cfg['open'];
  if ($date === $nay) $tuGio = max($tuGio, mhNowMin() + ($online ? $cfg['notice'] : 0));
  $ra = [];
  $dur = max(15, $dur);
  for ($t = $cfg['open']; $t + $dur <= $cfg['close']; $t += $cfg['step']) {
    if ($t < $tuGio) continue;
    $trong = array_values(array_filter($tho, function ($b) use ($busy, $t, $dur) { return mhFreeAt($busy, $b, $t, $t + $dur); }));
    if ($trong) $ra[] = [$t, $trong];
  }
  return $ra;
}

/* Khách không kén thợ: chọn thợ trống, ít lịch trong ngày hơn thì ưu tiên. */
function mhPickBarber(array $busy, array $trong): int {
  usort($trong, function ($a, $b) use ($busy) { return count($busy[$a] ?? []) <=> count($busy[$b] ?? []); });
  return $trong[0];
}

function mhBookRow(array $b, bool $hienSo): array {
  return ['id' => (int)$b['id'], 'date' => $b['book_date'], 'start' => (int)$b['start_min'], 'dur' => (int)$b['dur'],
          'barber_id' => $b['barber_id'] !== null ? (int)$b['barber_id'] : null, 'any' => (int)$b['any_barber'],
          'customer_id' => $b['customer_id'] !== null ? (int)$b['customer_id'] : null,
          'name' => $b['name'], 'phone' => $hienSo ? $b['phone'] : mhMask($b['phone']),
          'services' => json_decode($b['services'], true) ?: [], 'note' => $b['note'], 'status' => $b['status'],
          'confirmed' => (int)$b['confirmed'], 'source' => $b['source'],
          'visit_id' => $b['visit_id'] !== null ? (int)$b['visit_id'] : null,
          'cancel_note' => $b['cancel_note'], 'by' => $b['by_name'] ?? null, 'created_at' => (int)$b['created_at']];
}

/* Dịch vụ khách chọn → [[{id, name}], tổng phút]. Bỏ qua món không đặt được. */
function mhBookServices($ids, bool $online): array {
  $sv = [];
  foreach (mhServices(true) as $s) $sv[$s['id']] = $s;
  $ds = []; $dur = 0;
  foreach (array_unique(array_map('intval', (array)$ids)) as $id) {
    $s = $sv[$id] ?? null;
    if (!$s || $s['kind'] === 'product' || ($online && !$s['bookable'])) continue;
    $ds[] = ['id' => $s['id'], 'name' => $s['name']];
    $dur += $s['duration'] ?: 30;
  }
  return [$ds, $dur];
}

/* ============================================================
   Sao lưu
   ============================================================

   Mỗi đêm Cron Jobs của Hostinger chạy api/backup.php:
     1. chép cơ sở dữ liệu ra một bản ổn định (VACUUM INTO — app vẫn chạy
        bình thường trong lúc chép),
     2. nén zip, khoá bằng mật khẩu MH_BACKUP_PASS (AES-256) — trong đó có
        số điện thoại của cả tệp khách,
     3. giữ 30 bản gần nhất trong memberhub-data/backups (ngoài thư mục web),
     4. gửi vào Gmail qua SMTP bằng "Mật khẩu ứng dụng" của Google.        */

const MH_BACKUP_KEEP = 30;

function mhBackupDir(): string {
  global $DB_FILE;
  $d = dirname($DB_FILE) . '/backups';
  if (!is_dir($d)) @mkdir($d, 0700, true);
  if (!is_file($d . '/.htaccess')) @file_put_contents($d . '/.htaccess', "Require all denied\nOrder allow,deny\nDeny from all\n");
  return $d;
}

function mhBackupFiles(): array {
  $ra = [];
  foreach (glob(mhBackupDir() . '/memberhub-*.{zip,gz}', GLOB_BRACE) ?: [] as $f)
    $ra[] = ['name' => basename($f), 'size' => filesize($f), 'at' => filemtime($f)];
  usort($ra, function ($a, $b) { return strcmp($b['name'], $a['name']); });
  return $ra;
}

function mhBackupMake(): array {
  $dir = mhBackupDir();
  $ts = date('Y-m-d_His');
  $tho = "$dir/memberhub-$ts.sqlite";
  @unlink($tho);
  db()->exec('VACUUM INTO ' . db()->quote($tho));
  $pass = defined('MH_BACKUP_PASS') ? (string)MH_BACKUP_PASS : '';
  if (class_exists('ZipArchive')) {
    $f = "$dir/memberhub-$ts.zip";
    $z = new ZipArchive();
    if ($z->open($f, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) throw new RuntimeException('Không tạo được tệp zip.');
    $z->addFile($tho, "memberhub-$ts.sqlite");
    if ($pass !== '') {
      $z->setPassword($pass);
      if (!$z->setEncryptionName("memberhub-$ts.sqlite", ZipArchive::EM_AES_256)) throw new RuntimeException('Máy chủ không khoá được tệp zip.');
    }
    $z->close();
  } else {
    if ($pass !== '') throw new RuntimeException('Máy chủ thiếu ZipArchive — không khoá được tệp sao lưu.');
    $f = "$dir/memberhub-$ts.sqlite.gz";
    file_put_contents($f, gzencode((string)file_get_contents($tho), 9));
  }
  @unlink($tho);
  $ds = mhBackupFiles();
  foreach (array_slice($ds, MH_BACKUP_KEEP) as $cu) @unlink($dir . '/' . $cu['name']);
  return ['path' => $f, 'name' => basename($f), 'size' => filesize($f), 'locked' => $pass !== ''];
}

function mhBackupMailReady(): bool {
  return defined('MH_BACKUP_TO') && MH_BACKUP_TO !== '' && defined('MH_SMTP_USER') && MH_SMTP_USER !== ''
      && defined('MH_SMTP_PASS') && MH_SMTP_PASS !== '';
}

/* Sao lưu + gửi mail. Ghi kết quả vào settings.last_backup để màn Thiết
   lập và Tổng quan báo cho chủ biết đêm qua có chạy không. */
function mhBackupRun(bool $mail): array {
  $kq = ['at' => time(), 'ok' => false, 'name' => '', 'size' => 0, 'mailed' => false, 'error' => ''];
  try {
    $b = mhBackupMake();
    $kq = array_merge($kq, ['ok' => true, 'name' => $b['name'], 'size' => $b['size'], 'locked' => $b['locked']]);
    if ($mail && mhBackupMailReady()) {
      if (!$b['locked']) throw new RuntimeException('Chưa đặt MH_BACKUP_PASS — không gửi tệp chưa khoá ra ngoài.');
      if ($b['size'] > 20 * 1024 * 1024) throw new RuntimeException('Tệp sao lưu lớn quá 20MB, Gmail không nhận.');
      $shop = defined('MH_SHOP_NAME') ? MH_SHOP_NAME : 'Hội viên';
      mhSmtpSend((string)MH_BACKUP_TO, "[$shop] Sao lưu dữ liệu " . date('d/m/Y'),
        "Bản sao lưu tự động của app $shop lúc " . date('H:i d/m/Y') . ".\n\n"
        . "Tệp: {$b['name']} (" . number_format($b['size'] / 1024, 0, ',', '.') . " KB), khoá bằng mật khẩu sao lưu.\n"
        . "Giữ thư này — khi cần khôi phục, gửi tệp cho người cài app.\n", $b['path']);
      $kq['mailed'] = true;
    }
  } catch (Throwable $e) {
    $kq['error'] = $e->getMessage();
  }
  db()->prepare("INSERT INTO settings (key, value) VALUES ('last_backup', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      ->execute([json_encode($kq, JSON_UNESCAPED_UNICODE)]);
  return $kq;
}

/* Gửi mail qua SMTP (Gmail: smtp.gmail.com cổng 465, đăng nhập bằng Mật
   khẩu ứng dụng 16 chữ). Viết tay cho khỏi kéo thư viện về hosting. */
function mhSmtpSend(string $to, string $subject, string $text, ?string $file = null): void {
  $host = defined('MH_SMTP_HOST') ? MH_SMTP_HOST : 'smtp.gmail.com';
  $port = defined('MH_SMTP_PORT') ? (int)MH_SMTP_PORT : 465;
  $user = (string)MH_SMTP_USER;
  $pass = str_replace(' ', '', (string)MH_SMTP_PASS);
  $nhan = array_values(array_filter(array_map('trim', explode(',', $to))));
  if (!$nhan) throw new RuntimeException('Chưa có địa chỉ nhận.');

  /* ssl = cổng 465 (Gmail), tls = STARTTLS cổng 587, none = chỉ để thử trên máy. */
  $kieu = defined('MH_SMTP_SECURE') ? MH_SMTP_SECURE : ($port === 465 ? 'ssl' : 'tls');
  $fp = @stream_socket_client(($kieu === 'ssl' ? 'ssl://' : 'tcp://') . "$host:$port", $eno, $estr, 20);
  if (!$fp) throw new RuntimeException("Không nối được tới $host:$port ($estr).");
  stream_set_timeout($fp, 30);
  $doc = function () use ($fp) {
    $s = '';
    while (($l = fgets($fp, 1024)) !== false) { $s .= $l; if (strlen($l) < 4 || $l[3] === ' ') break; }
    return $s;
  };
  $lenh = function (?string $c, array $mong) use ($fp, $doc) {
    if ($c !== null) fwrite($fp, $c . "\r\n");
    $r = $doc();
    if (!in_array((int)substr($r, 0, 3), $mong, true))
      throw new RuntimeException('Máy chủ thư trả lời: ' . trim(preg_replace('/\s+/', ' ', $r)));
    return $r;
  };
  try {
    $lenh(null, [220]);
    $lenh('EHLO memberhub', [250]);
    if ($kieu === 'tls') {
      $lenh('STARTTLS', [220]);
      if (!stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) throw new RuntimeException('Không bật được TLS.');
      $lenh('EHLO memberhub', [250]);
    }
    $lenh('AUTH LOGIN', [334]);
    $lenh(base64_encode($user), [334]);
    try { $lenh(base64_encode($pass), [235]); }
    catch (RuntimeException $e) {
      throw new RuntimeException('Gmail không nhận mật khẩu — phải dùng "Mật khẩu ứng dụng" 16 chữ, không phải mật khẩu Gmail. ' . $e->getMessage());
    }
    $lenh("MAIL FROM:<$user>", [250]);
    foreach ($nhan as $n) $lenh("RCPT TO:<$n>", [250, 251]);
    $lenh('DATA', [354]);
    $ranh = 'mh' . bin2hex(random_bytes(8));
    $h = 'From: ' . '=?UTF-8?B?' . base64_encode(defined('MH_SHOP_NAME') ? MH_SHOP_NAME : 'Hoi vien') . "?= <$user>\r\n"
       . 'To: ' . implode(', ', $nhan) . "\r\n"
       . 'Subject: =?UTF-8?B?' . base64_encode($subject) . "?=\r\n"
       . 'Date: ' . date('r') . "\r\n"
       . 'Message-ID: <' . bin2hex(random_bytes(12)) . '@memberhub>' . "\r\n"
       . "MIME-Version: 1.0\r\n"
       . "Content-Type: multipart/mixed; boundary=\"$ranh\"\r\n\r\n"
       . "--$ranh\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
       . chunk_split(base64_encode($text)) . "\r\n";
    if ($file !== null) {
      $ten = basename($file);
      $h .= "--$ranh\r\nContent-Type: application/octet-stream; name=\"$ten\"\r\nContent-Transfer-Encoding: base64\r\n"
          . "Content-Disposition: attachment; filename=\"$ten\"\r\n\r\n"
          . chunk_split(base64_encode((string)file_get_contents($file)));
    }
    $h .= "--$ranh--\r\n";
    /* base64 không bao giờ có dòng bắt đầu bằng dấu chấm — khỏi phải độn. */
    fwrite($fp, $h . "\r\n.\r\n");
    $lenh(null, [250]);
    @fwrite($fp, "QUIT\r\n");
  } finally {
    fclose($fp);
  }
}

/* ============================================================
   Việc ở tiệm
   ============================================================

   Không sinh sẵn "lượt việc" vào CSDL: lượt nào rơi vào ngày nào tính ra
   từ cách lặp (mhTaskOn). Chỉ lần làm xong mới ghi (task_done). Nhờ vậy
   sửa lịch lặp là các ngày sau đổi theo, không phải dọn gì.

   Việc trễ: việc một lần chưa làm thì ngày nào cũng hiện cho đến khi xong.
   Việc lặp (tuần / tháng / mỗi N ngày) bị bỏ thì hiện "trễ" cho đến khi
   làm bù hoặc tới lượt kế — tới lượt kế thì lượt cũ thành "bỏ lỡ". Việc
   hằng ngày không mang sang hôm sau. */

const MH_PHOTO_DAYS = 30;
const MH_TASK_LOOKBACK = 62;      // tìm lượt trễ lùi tối đa bao nhiêu ngày

function mhTaskRow(array $t): array {
  foreach (['id', 'every_n', 'need_photo', 'active', 'created_at'] as $k) $t[$k] = (int)$t[$k];
  $t['created_by'] = $t['created_by'] !== null ? (int)$t['created_by'] : null;
  $t['days'] = mhIntList((string)$t['days']);
  return $t;
}

function mhTasks(bool $activeOnly): array {
  return array_map('mhTaskRow', db()->query('SELECT * FROM tasks' . ($activeOnly ? ' WHERE active = 1' : '')
                                           . ' ORDER BY active DESC, id')->fetchAll());
}

/* Việc này có lượt vào ngày $d không. */
function mhTaskOn(array $t, string $d): bool {
  if ($d < $t['start_date']) return false;
  if ($t['repeat'] === 'once') return $d === $t['start_date'];
  if ($t['end_date'] !== '' && $d > $t['end_date']) return false;
  $ts = strtotime($d . ' 12:00');
  switch ($t['repeat']) {
    case 'daily':  return true;
    case 'weekly': return in_array((int)date('w', $ts), $t['days'], true);
    case 'monthly': {
      /* Ngày 31 (hay 30, 29) ở tháng ngắn hơn thì rơi vào ngày cuối tháng. */
      $n = (int)date('j', $ts); $cuoi = (int)date('t', $ts);
      foreach ($t['days'] as $x) if ($x === $n || ($x > $cuoi && $n === $cuoi)) return true;
      return false;
    }
    case 'every': {
      if ($t['every_n'] < 1) return false;
      $k = (int)round(($ts - strtotime($t['start_date'] . ' 12:00')) / 86400);
      return $k % $t['every_n'] === 0;
    }
  }
  return false;
}

/* Lượt gần nhất TRƯỚC ngày $d (không tính $d). */
function mhTaskPrev(array $t, string $d): ?string {
  $ts = strtotime($d . ' 12:00');
  for ($i = 1; $i <= MH_TASK_LOOKBACK; $i++) {
    $x = date('Y-m-d', $ts - $i * 86400);
    if ($x < $t['start_date']) return null;
    if (mhTaskOn($t, $x)) return $x;
  }
  return null;
}

/* Việc giao cho ai — hiện trên thẻ việc. */
function mhTaskWho(string $who, array $tenTho): string {
  if ($who === 'counter') return 'Quầy';
  if ($who === 'owner') return 'Chủ tiệm';
  if (strncmp($who, 'b:', 2) === 0) return $tenTho[(int)substr($who, 2)] ?? 'Thợ';
  return 'Cả tiệm';
}

/* Việc này có phải của người đang đăng nhập không — để xếp lên đầu và đếm
   số "việc của tôi còn lại". Ai cũng THẤY và tick được mọi việc của tiệm. */
function mhTaskMine(string $who, array $u): bool {
  if ($who === 'all') return true;
  if ($u['role'] === 'owner') return $who === 'owner';
  if ($u['role'] === 'counter') return $who === 'counter';
  return $u['barber_id'] !== null && $who === 'b:' . $u['barber_id'];
}

function mhTaskDoneMap(string $from, string $to): array {
  $st = db()->prepare('SELECT d.*, u.name AS by_name FROM task_done d LEFT JOIN users u ON u.id = d.user_id
                        WHERE d.due_date BETWEEN ? AND ?');
  $st->execute([$from, $to]);
  $ra = [];
  foreach ($st->fetchAll() as $r)
    $ra[(int)$r['task_id'] . '|' . $r['due_date']] = ['id' => (int)$r['id'], 'by' => $r['by_name'], 'user_id' => $r['user_id'] !== null ? (int)$r['user_id'] : null,
      'at' => (int)$r['done_at'], 'time' => date('d/m H:i', (int)$r['done_at']), 'note' => $r['note'], 'photo' => $r['photo'] !== ''];
  return $ra;
}

/* Danh sách việc hôm nay cho một tài khoản: lượt hôm nay + lượt còn trễ. */
function mhTasksToday(array $u): array {
  $nay = mhToday();
  $tasks = mhTasks(true);
  $tenTho = array_column(mhBarbers(), 'name', 'id');
  $xong = mhTaskDoneMap(date('Y-m-d', strtotime($nay) - MH_TASK_LOOKBACK * 86400), $nay);
  $ra = [];
  foreach ($tasks as $t) {
    $due = null;
    if (mhTaskOn($t, $nay)) $due = $nay;
    elseif ($t['repeat'] === 'once') {
      if ($t['start_date'] < $nay && !isset($xong[$t['id'] . '|' . $t['start_date']])) $due = $t['start_date'];
    } elseif ($t['repeat'] !== 'daily') {
      $p = mhTaskPrev($t, $nay);
      /* Lượt trước ngày tạo việc thì không tính là trễ. */
      if ($p !== null && $p >= date('Y-m-d', $t['created_at']) && !isset($xong[$t['id'] . '|' . $p])) $due = $p;
    }
    if ($due === null) continue;
    $d = $xong[$t['id'] . '|' . $due] ?? null;
    $ra[] = ['id' => $t['id'], 'title' => $t['title'], 'steps' => $t['steps'], 'who' => $t['who'],
             'who_name' => mhTaskWho($t['who'], $tenTho), 'mine' => mhTaskMine($t['who'], $u),
             'repeat' => $t['repeat'], 'part' => $t['part'], 'need_photo' => $t['need_photo'],
             'due' => $due, 'late' => (int)round((strtotime($nay) - strtotime($due)) / 86400),
             'done' => $d, 'can_undo' => $d && ($u['role'] === 'owner' || ($d['user_id'] === $u['id'] && date('Y-m-d', $d['at']) === $nay)),
             'can_del' => $u['role'] === 'owner' || ($t['created_by'] === $u['id'] && $t['repeat'] === 'once' && !$d),
             'created_by' => $t['created_by']];
  }
  $buoi = ['sang' => 0, 'chieu' => 1, 'toi' => 2, '' => 3];
  usort($ra, function ($a, $b) use ($buoi) {
    return [(bool)$a['done'], !$a['mine'], -$a['late'], $buoi[$a['part']] ?? 3, $a['id']]
       <=> [(bool)$b['done'], !$b['mine'], -$b['late'], $buoi[$b['part']] ?? 3, $b['id']];
  });
  return $ra;
}

/* Lượt việc trong khoảng ngày, kèm đã làm chưa — cho chủ xem lịch sử và
   tổng kết tuần. Không tính lượt trước ngày tạo việc. */
function mhTaskHistory(string $from, string $to, ?int $taskId = null): array {
  $tenTho = array_column(mhBarbers(), 'name', 'id');
  $xong = mhTaskDoneMap($from, $to);
  $nay = mhToday();
  $ra = [];
  foreach (mhTasks(false) as $t) {
    if ($taskId !== null && $t['id'] !== $taskId) continue;
    if (!$t['active'] && $taskId === null) continue;
    $tao = date('Y-m-d', $t['created_at']);
    for ($ts = strtotime($from . ' 12:00'); ($d = date('Y-m-d', $ts)) <= $to; $ts += 86400) {
      if ($d < $tao && $t['repeat'] !== 'once') continue;
      if (!mhTaskOn($t, $d)) continue;
      $ra[] = ['task_id' => $t['id'], 'title' => $t['title'], 'who_name' => mhTaskWho($t['who'], $tenTho),
               'due' => $d, 'done' => $xong[$t['id'] . '|' . $d] ?? null, 'future' => $d > $nay, 'today' => $d === $nay];
    }
  }
  usort($ra, function ($a, $b) { return [$b['due'], $a['task_id']] <=> [$a['due'], $b['task_id']]; });
  return $ra;
}

function mhUploadDir(string $sub): string {
  global $DB_FILE;
  $goc = dirname($DB_FILE) . '/uploads';
  if (!is_dir($goc)) @mkdir($goc, 0700, true);
  if (!is_file($goc . '/.htaccess')) @file_put_contents($goc . '/.htaccess', "Require all denied\nOrder allow,deny\nDeny from all\n");
  $d = $goc . '/' . $sub;
  if (!is_dir($d)) @mkdir($d, 0700, true);
  return $d;
}

/* Ảnh việc đã làm: máy gửi lên JPEG đã thu nhỏ (base64). Giữ 30 ngày. */
function mhSavePhoto(string $dataUrl): string {
  if (!preg_match('#^data:image/jpeg;base64,([A-Za-z0-9+/=]+)$#', $dataUrl, $m)) mhFail('Ảnh không đọc được — chụp lại thử.', 400);
  $bin = base64_decode($m[1], true);
  if ($bin === false || strlen($bin) < 1000 || strlen($bin) > 3 * 1024 * 1024 || substr($bin, 0, 2) !== "\xFF\xD8")
    mhFail('Ảnh không hợp lệ hoặc lớn quá.', 400);
  $thang = date('Ym');
  $ten = $thang . '/' . date('d-His') . '-' . bin2hex(random_bytes(6)) . '.jpg';
  mhUploadDir($thang);
  if (@file_put_contents(mhUploadDir('') . '/' . $ten, $bin) === false) mhFail('Không lưu được ảnh trên máy chủ.', 500);
  return $ten;
}

function mhPhotoPath(string $ten): ?string {
  if (!preg_match('#^\d{6}/[0-9A-Za-z-]+\.jpg$#', $ten)) return null;
  $f = mhUploadDir('') . '/' . $ten;
  return is_file($f) ? $f : null;
}

/* Xoá ảnh quá 30 ngày — chạy mỗi ngày một lần (lần đầu ai đó mở bảng tin). */
function mhPhotoCleanup(): void {
  if (mhSetting('photo_clean', '') === mhToday()) return;
  db()->prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('photo_clean', ?)")->execute([mhToday()]);
  $st = db()->prepare("SELECT id, photo FROM task_done WHERE photo <> '' AND done_at < ?");
  $st->execute([time() - MH_PHOTO_DAYS * 86400]);
  foreach ($st->fetchAll() as $r) {
    if ($f = mhPhotoPath($r['photo'])) @unlink($f);
    db()->prepare("UPDATE task_done SET photo = '' WHERE id = ?")->execute([(int)$r['id']]);
  }
  foreach (glob(mhUploadDir('') . '/*', GLOB_ONLYDIR) ?: [] as $d) @rmdir($d);   // thư mục tháng rỗng
}

/* ============================================================
   Bảng tin: thông báo của chủ
   ============================================================ */

/* Thông báo đang hiện với nhân viên hôm nay. Chủ thấy thêm thông báo sắp
   hiện và đã hết hạn trong 30 ngày, kèm ai đã đọc / chưa đọc. */
function mhNotices(array $u): array {
  $nay = mhToday();
  $owner = $u['role'] === 'owner';
  $rows = db()->query('SELECT n.*, u.name AS by_name FROM notices n LEFT JOIN users u ON u.id = n.created_by
                        ORDER BY n.pinned DESC, n.updated_at DESC')->fetchAll();
  $docRoi = [];
  foreach (db()->query('SELECT r.notice_id, r.user_id, r.read_at, u.name FROM notice_reads r JOIN users u ON u.id = r.user_id')->fetchAll() as $r)
    $docRoi[(int)$r['notice_id']][(int)$r['user_id']] = ['name' => $r['name'], 'at' => date('d/m H:i', (int)$r['read_at'])];
  /* Tài khoản nhân viên chỉ để chấm công, không mở được bảng tin — đừng kể là "chưa đọc". */
  $nv = $owner ? db()->query("SELECT id, name FROM users WHERE active = 1 AND role IN ('counter', 'barber') ORDER BY name")->fetchAll() : [];
  $ra = [];
  foreach ($rows as $n) {
    $id = (int)$n['id'];
    $dangHien = ($n['start_date'] === '' || $n['start_date'] <= $nay) && ($n['end_date'] === '' || $n['end_date'] >= $nay);
    $trangThai = $dangHien ? 'on' : ($n['start_date'] > $nay ? 'soon' : 'off');
    if (!$owner && !$dangHien) continue;
    if ($owner && $trangThai === 'off' && $n['end_date'] < date('Y-m-d', strtotime($nay) - 30 * 86400)) continue;
    $doc = $docRoi[$id] ?? [];
    $x = ['id' => $id, 'title' => $n['title'], 'body' => $n['body'], 'pinned' => (int)$n['pinned'],
          'start_date' => $n['start_date'], 'end_date' => $n['end_date'], 'state' => $trangThai,
          'by' => $n['by_name'], 'at' => date('d/m/Y H:i', (int)$n['updated_at']),
          'read' => isset($doc[$u['id']]) || $owner];
    if ($owner) {
      $x['readers'] = array_values($doc);
      $x['unread'] = array_values(array_map(function ($r) { return $r['name']; },
                                  array_filter($nv, function ($r) use ($doc) { return !isset($doc[(int)$r['id']]); })));
    }
    $ra[] = $x;
  }
  return $ra;
}

function mhNoticeUnread(array $u): int {
  if ($u['role'] === 'owner') return 0;
  $nay = mhToday();
  $st = db()->prepare("SELECT COUNT(*) FROM notices n
                        WHERE (n.start_date = '' OR n.start_date <= ?) AND (n.end_date = '' OR n.end_date >= ?)
                          AND NOT EXISTS (SELECT 1 FROM notice_reads r WHERE r.notice_id = n.id AND r.user_id = ?)");
  $st->execute([$nay, $nay, $u['id']]);
  return (int)$st->fetchColumn();
}

/* ---------------- trà bánh mời khách ----------------

   Quầy sửa số còn lại; món nào còn từ min_qty trở xuống (hoặc có người bấm
   "Báo cần đặt") là món cần đặt — chủ thấy ở Tổng quan. Bấm "Đã đặt" thì thôi
   nhắc, chờ hàng về.

   Dấu "đã đặt" tự gỡ khi tồn tăng vượt mức lúc đặt: hàng về mà người ta sửa
   thẳng con số chứ không bấm nút Hàng về thì vẫn hiểu. Không tự gỡ thì quên bấm
   một lần là dấu treo mãi, lần sau hết hàng không ai được nhắc nữa. */
const MH_KHO_CHO = 7;       // ngày: đặt lâu chừng này chưa về, hoặc lâu chừng này chưa ai đếm lại, thì nhắc
const MH_KHO_LO  = 600;     // giây: trong 10 phút coi như còn đang sửa dở (bấm nhầm − rồi + lại)

function mhStockRow(array $r): array {
  foreach (['id', 'group_id', 'want', 'counted_at', 'created_at', 'created_by'] as $k) $r[$k] = (int)$r[$k];
  foreach (['qty', 'min_qty', 'mark_qty'] as $k) $r[$k] = round((float)$r[$k], 2);
  $r['ordered_at'] = $r['ordered_at'] === null ? null : (int)$r['ordered_at'];
  return $r;
}

function mhStockRows(): array {
  return array_map('mhStockRow', db()->query('SELECT i.*, a.name AS ordered_name, b.name AS counted_name FROM stock_items i
                                                LEFT JOIN users a ON a.id = i.ordered_by LEFT JOIN users b ON b.id = i.counted_by
                                               ORDER BY i.id')->fetchAll());
}

/* dat = đã đặt, chờ hàng · het = hết · can = cần đặt · du = còn đủ. */
function mhStockState(array $m): string {
  if ($m['ordered_at'] !== null) return 'dat';
  if ($m['qty'] <= 0) return 'het';
  return $m['want'] || $m['qty'] <= $m['min_qty'] ? 'can' : 'du';
}

/* Tồn phải vượt mức này mới tính là hàng đã về. Số đứng yên quá 10 phút là số
   thật (đặt lúc còn 2, nay còn 0, nhập 2 là hàng về); vừa đổi xong thì giữ mốc
   cũ, để bấm nhầm − rồi + lại không làm mất dấu "đã đặt". */
function mhStockMark(array $m): float {
  return time() - $m['counted_at'] > MH_KHO_LO ? min($m['mark_qty'], $m['qty']) : $m['mark_qty'];
}

function mhStockDays(int $at): int { return (int)round((strtotime(mhToday()) - strtotime(mhToday($at))) / 86400); }

/* Cả màn Trà bánh: thư mục, món, trạng thái từng món. */
function mhStock(array $u): array {
  $chu = mhIsOwner($u); $dauNgay = strtotime(mhToday());
  /* Lần hàng về gần nhất được bao nhiêu — điền sẵn cho lần sau. */
  $ve = [];
  foreach (db()->query("SELECT item_id, after_qty - before_qty AS n FROM stock_log
                         WHERE id IN (SELECT MAX(id) FROM stock_log WHERE kind = 've' GROUP BY item_id)")->fetchAll() as $r)
    $ve[(int)$r['item_id']] = round((float)$r['n'], 2);
  $dem = null;
  $mon = array_map(function ($m) use ($chu, $u, $dauNgay, $ve, &$dem) {
    if (!$dem || $m['counted_at'] > $dem['at'])
      $dem = ['at' => $m['counted_at'], 'by' => (string)$m['counted_name'], 'days' => mhStockDays($m['counted_at'])];
    $ngay = $m['ordered_at'] === null ? 0 : mhStockDays($m['ordered_at']);
    return ['id' => $m['id'], 'group_id' => $m['group_id'], 'name' => $m['name'], 'unit' => $m['unit'], 'note' => $m['note'],
            'qty' => $m['qty'], 'min' => $m['min_qty'], 'state' => mhStockState($m), 'want' => $m['want'],
            'ordered' => $m['ordered_at'] === null ? null
              : ['at' => $m['ordered_at'], 'date' => mhToday($m['ordered_at']), 'days' => $ngay, 'by' => (string)$m['ordered_name'],
                 'late' => $ngay >= MH_KHO_CHO, 'mark' => mhStockMark($m)],
            'last_in' => $ve[$m['id']] ?? null,
            /* Quầy chỉ xoá được món vừa thêm nhầm trong ngày; món cũ thì chủ xoá. */
            'can_del' => $chu || ($m['created_by'] === $u['id'] && $m['created_at'] >= $dauNgay)];
  }, mhStockRows());
  return ['groups' => array_map(function ($g) { return ['id' => (int)$g['id'], 'name' => $g['name']]; },
                                db()->query('SELECT id, name FROM stock_groups ORDER BY id')->fetchAll()),
          'items' => $mon, 'checked' => $dem, 'stale' => $dem && $dem['days'] >= MH_KHO_CHO ? $dem['days'] : 0];
}

/* Tóm tắt cho Tổng quan và chấm nhắc trên thanh mục. */
function mhStockBrief(): array {
  $can = $tre = []; $cho = $dem = 0;
  $ds = mhStockRows();
  foreach ($ds as $m) {
    $dem = max($dem, $m['counted_at']);
    $s = mhStockState($m);
    if ($s === 'dat') { $cho++; if (mhStockDays($m['ordered_at']) >= MH_KHO_CHO) $tre[] = $m['name']; }
    elseif ($s !== 'du') $can[] = ['name' => $m['name'], 'qty' => $m['qty'], 'unit' => $m['unit']];
  }
  $lau = $ds ? mhStockDays($dem) : 0;
  return ['items' => count($ds), 'need' => $can, 'waiting' => $cho, 'late' => $tre, 'stale' => $lau >= MH_KHO_CHO ? $lau : 0];
}

/* Từ chối kèm bảng tồn mới nhất, để màn hình cũ tự cập nhật theo. */
function mhStockNo(array $u, string $loi, int $ma = 409): void {
  out(['ok' => false, 'code' => 'changed', 'error' => $loi, 'stock' => mhStock($u)], $ma);
}

function mhStockItem(array $u, int $id): array {
  $st = db()->prepare('SELECT * FROM stock_items WHERE id = ?'); $st->execute([$id]);
  $r = $st->fetch();
  if (!$r) mhStockNo($u, 'Món này không còn trong danh sách nữa.', 404);
  return mhStockRow($r);
}

/* Số lượng app gửi lên: 0 đến 99.999, tối đa hai số lẻ. null = không đọc được. */
function mhStockNum($v): ?float {
  if (!is_int($v) && !is_float($v) && !(is_string($v) && is_numeric($v))) return null;
  $n = round((float)$v, 2);
  return is_finite($n) && $n >= 0 && $n <= 99999 ? $n : null;
}

/* 2 thùng · 0,5 hộp — cho câu báo và nhật ký. */
function mhStockText(float $n, string $dv): string {
  $s = number_format($n, 2, ',', '.');
  return rtrim(rtrim($s, '0'), ',') . ($dv !== '' ? ' ' . $dv : '');
}

function mhStockLog(int $mon, int $uid, string $kind, float $cu = 0, float $moi = 0): void {
  /* Bấm − ba cái liền là một lần đếm, không phải ba dòng lịch sử. */
  if ($kind === 'dem') {
    $st = db()->prepare('SELECT * FROM stock_log WHERE item_id = ? ORDER BY id DESC LIMIT 1'); $st->execute([$mon]);
    $l = $st->fetch();
    if ($l && $l['kind'] === 'dem' && (int)$l['user_id'] === $uid && time() - (int)$l['at'] < 180) {
      if (abs((float)$l['before_qty'] - $moi) < 0.001) db()->prepare('DELETE FROM stock_log WHERE id = ?')->execute([(int)$l['id']]);
      else db()->prepare('UPDATE stock_log SET after_qty = ?, at = ? WHERE id = ?')->execute([$moi, time(), (int)$l['id']]);
      return;
    }
  }
  db()->prepare('INSERT INTO stock_log (item_id, at, user_id, kind, before_qty, after_qty) VALUES (?,?,?,?,?,?)')
      ->execute([$mon, time(), $uid, $kind, $cu, $moi]);
}

/* Ghi số tồn mới. Trả true khi vì vậy mà gỡ dấu "đã đặt" / "báo cần đặt" (hàng đã về). */
function mhStockSet(array $m, float $moi, int $uid, bool $hangVe = false): bool {
  $moc = mhStockMark($m);
  $dau = $m['ordered_at'] !== null || $m['want'];
  $ve = $hangVe || ($dau && $moi > $moc);
  db()->prepare('UPDATE stock_items SET qty = ?, mark_qty = ?, want = ?, ordered_at = ?, ordered_by = ?, counted_at = ?, counted_by = ? WHERE id = ?')
      ->execute([$moi, $moc, $ve ? 0 : $m['want'], $ve ? null : $m['ordered_at'], $ve ? null : $m['ordered_by'], time(), $uid, $m['id']]);
  if ($moi !== $m['qty']) mhStockLog($m['id'], $uid, $hangVe || ($ve && $m['ordered_at'] !== null) ? 've' : 'dem', $m['qty'], $moi);
  return $ve && $dau;
}

/* ---------------- quy trình phục vụ ----------------

   Chủ đặt các bước phải làm với mỗi khách (mời nước, mời bánh, hỏi cảm
   nhận cuối buổi…). Hoá đơn có dịch vụ thì quầy phải đánh dấu từng bước:
   ĐÃ LÀM (chọn món nếu có lựa chọn, vd. Trà / Cà phê) hoặc KHÔNG + lý do
   rõ ràng. Bước kiểu 'rating' là hỏi khách chấm 1–5, chấm ≤ 3 thì phải
   ghi khách chưa hài lòng điều gì.

   Lưu ở settings.svc_steps: {"on":1,"steps":[{id,name,kind,opts,reasons,hint}]}.
   Chưa lưu lần nào thì dùng bộ mặc định dưới đây. */
const MH_STEP_KINDS = ['check', 'rating'];

function mhStepsDefault(): array {
  return ['on' => 1, 'steps' => [
    ['id' => 'nuoc', 'name' => 'Mời nước', 'kind' => 'check', 'opts' => ['Trà', 'Nước suối', 'Cà phê'],
     'reasons' => ['Khách không uống', 'Khách mang nước theo', 'Hết nước'], 'hint' => 'Mời ngay khi khách ngồi xuống.'],
    ['id' => 'banh', 'name' => 'Mời bánh kẹo', 'kind' => 'check', 'opts' => [],
     'reasons' => ['Khách không ăn', 'Hết bánh kẹo'], 'hint' => ''],
    ['id' => 'fb', 'name' => 'Hỏi cảm nhận của khách', 'kind' => 'rating', 'opts' => [],
     'reasons' => ['Khách vội về', 'Khách không muốn góp ý'],
     'hint' => 'Cuối buổi, trước khi tính tiền: "Anh thấy tóc hôm nay ổn không ạ?"'],
  ]];
}

function mhStepsCfg(): array {
  $v = json_decode((string)mhSetting('svc_steps', ''), true);
  if (!is_array($v) || !isset($v['steps']) || !is_array($v['steps'])) return mhStepsDefault();
  return ['on' => !empty($v['on']) ? 1 : 0, 'steps' => array_values($v['steps'])];
}

/* Kiểm phần quy trình quầy gửi lên lúc thanh toán. $in = {id: {st, opt, reason}}.
   Trả [steps để lưu, rating, feedback] hoặc chuỗi lỗi. $nghiem = false (hoá
   đơn lưu lúc mất mạng, chủ ghi bù ngày cũ) thì bước thiếu cho qua. */
function mhStepsCheck(array $cfg, $in, $rating, string $fb, bool $nghiem) {
  $in = is_array($in) ? $in : [];
  $ra = []; $diem = null;
  foreach ($cfg['steps'] as $s) {
    $x = $in[$s['id']] ?? null;
    if (!is_array($x) || !in_array($x['st'] ?? '', ['done', 'skip'], true)) {
      if ($nghiem) return 'Chưa xong quy trình: "' . $s['name'] . '" — đánh dấu đã làm, hoặc bấm Không và ghi lý do.';
      continue;
    }
    $dong = ['id' => $s['id'], 'name' => $s['name'], 'st' => $x['st'], 'opt' => '', 'reason' => ''];
    if ($x['st'] === 'skip') {
      $ly = mb_substr(trim(preg_replace('/\s+/u', ' ', (string)($x['reason'] ?? ''))), 0, 120);
      if (mb_strlen($ly) < 3) return 'Ghi lý do không ' . mb_strtolower($s['name']) . ' (vd. "' . ($s['reasons'][0] ?? 'khách từ chối') . '").';
      $dong['reason'] = $ly;
    } elseif ($s['kind'] === 'rating') {
      $d = (int)$rating;
      if ($d < 1 || $d > 5) return 'Chọn khách chấm mấy sao ở bước "' . $s['name'] . '".';
      if ($d <= 3 && mb_strlen(trim($fb)) < 3) return 'Khách chấm ' . $d . '/5 — ghi khách chưa hài lòng điều gì.';
      $diem = $d;
    } else {
      $dong['opt'] = mb_substr(trim((string)($x['opt'] ?? '')), 0, 40);
    }
    $ra[] = $dong;
  }
  return [$ra, $diem, $diem !== null ? mb_substr(trim($fb), 0, 500) : ''];
}

/* Hoá đơn này đã lưu rồi — mạng chậm nên máy quầy gửi lại: trả về chính nó,
   không tạo cái thứ hai. Chưa có thì trả về để lưu mới. */
function mhBillLap(string $ref, array $u): void {
  $st = db()->prepare('SELECT id FROM visits WHERE client_ref = ?'); $st->execute([$ref]);
  if (!($vid = (int)$st->fetchColumn())) return;
  mhTicketPaid($ref, $vid, $u['id']);
  $bill = mhVisitList('v.id = ?', [$vid], 1)[0];
  if (!mhIsOwner($u)) $bill['customer_phone'] = mhMask((string)$bill['customer_phone']);
  out(['ok' => true, 'bill' => $bill, 'new_rewards' => [], 'pending' => 0, 'repeat' => true]);
}

/* ---------------- phiếu khách đang trong tiệm ---------------- */

function mhTicketPaid(string $ref, int $vid, int $uid): void {
  db()->prepare("UPDATE tickets SET status = 'paid', visit_id = ?, closed_at = ?, closed_by = ? WHERE ref = ? AND status <> 'paid'")
      ->execute([$vid, time(), $uid, $ref]);
}

function mhTicketRow(array $t, bool $state = true): array {
  $ra = ['ref' => $t['ref'], 'rev' => (int)$t['rev'], 'status' => $t['status'], 'date' => $t['open_date'],
         'opened_at' => (int)$t['opened_at'], 'updated_at' => (int)$t['updated_at'],
         'opened_by' => $t['opened_name'] ?? null, 'updated_by' => $t['updated_name'] ?? null,
         'customer_id' => $t['customer_id'] !== null ? (int)$t['customer_id'] : null,
         'barber_id' => $t['barber_id'] !== null ? (int)$t['barber_id'] : null, 'barber_name' => $t['barber_name'] ?? null,
         'label' => $t['label'], 'summary' => $t['summary'], 'total' => (int)$t['total'],
         'closed_at' => $t['closed_at'] !== null ? (int)$t['closed_at'] : null, 'closed_by' => $t['closed_name'] ?? null,
         'cancel_note' => $t['cancel_note']];
  /* Giữ {} là {}: đọc thành mảng PHP thì {} rỗng trả về máy quầy thành [], và
     mọi bước phục vụ tick vào một cái [] đều mất lúc gửi — phiếu làm đủ mà
     vẫn báo "chưa đánh dấu". Phiếu lưu từ bản cũ thì sửa luôn ở đây. */
  if ($state) {
    $x = json_decode($t['state']);
    if (!$x instanceof stdClass) $x = new stdClass();
    foreach (['steps', 'gBarber'] as $k) if (isset($x->$k) && is_array($x->$k)) $x->$k = (object)$x->$k;
    $ra['state'] = $x;
  }
  return $ra;
}

function mhTickets(string $where, array $args): array {
  $st = db()->prepare("SELECT t.*, ou.name AS opened_name, uu.name AS updated_name, cu.name AS closed_name, b.name AS barber_name
                         FROM tickets t LEFT JOIN users ou ON ou.id = t.opened_by LEFT JOIN users uu ON uu.id = t.updated_by
                    LEFT JOIN users cu ON cu.id = t.closed_by LEFT JOIN barbers b ON b.id = t.barber_id
                        WHERE $where ORDER BY t.opened_at");
  $st->execute($args);
  return $st->fetchAll();
}
