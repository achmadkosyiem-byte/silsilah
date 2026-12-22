<?php
declare(strict_types=1);

/**
 * Sanak — Silsilah Keluarga Interaktif
 * Backend API PHP 8 + SQLite (PDO) — siap deploy di aaPanel (tanpa Node.js & tanpa Firebase).
 *
 * File database otomatis dibuat di: __DIR__/data/sanak.db
 * (atau sesuaikan lewat environment variable SANAK_DB_PATH).
 */

@ini_set('display_errors', '0');
error_reporting(E_ALL);

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 hari
const VALID_ROLES = ['super_admin', 'admin', 'koordinator', 'anggota'];
const VALID_CHANNELS = ['umum', 'acara', 'pengurus'];
const VALID_EVENTS_CAT = ['arisan', 'reuni', 'rapat', 'syukuran', 'lainnya'];
const VALID_RSVP = ['hadir', 'mungkin', 'tidak'];

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: strict-origin-when-cross-origin');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');

// Tangani fatal/exception agar selalu merespons JSON bersih
set_exception_handler(static function (Throwable $e): void {
    error_log('[Sanak API Error] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    if (!headers_sent()) {
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
    }
    echo json_encode(['error' => 'Terjadi kesalahan pada server PHP. Periksa error log aaPanel.'], JSON_UNESCAPED_UNICODE);
    exit;
});

if (!extension_loaded('pdo_sqlite')) {
    http_response_code(500);
    echo json_encode([
        'error' => 'Ekstensi PHP pdo_sqlite belum aktif. Aktifkan pdo_sqlite pada pengaturan PHP di aaPanel.',
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// ============================================================================
// Utilitas Dasar
// ============================================================================

function sendJson(array $payload, int $status = 200): void
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function nowMs(): int
{
    return (int) floor(microtime(true) * 1000);
}

function clip(mixed $val, int $max): string
{
    if (!is_string($val) && !is_numeric($val)) {
        return '';
    }
    $s = trim((string) $val);
    if (function_exists('mb_substr')) {
        return mb_substr($s, 0, $max, 'UTF-8');
    }
    return substr($s, 0, $max);
}

function isSafeMediaUrl(string $url): bool
{
    $trimmed = trim($url);
    if ($trimmed === '') {
        return true;
    }
    if (str_starts_with($trimmed, '/')) {
        return true;
    }
    if (preg_match('/^data:image\/(jpeg|jpg|png|webp|gif);base64,/i', $trimmed) === 1) {
        return true;
    }
    $parsed = parse_url($trimmed);
    if ($parsed === false || !isset($parsed['scheme'])) {
        return false;
    }
    $scheme = strtolower((string) $parsed['scheme']);
    return $scheme === 'https' || $scheme === 'http';
}

function makeId(string $prefix): string
{
    $clean = preg_replace('/[^a-zA-Z0-9_-]/', '', $prefix) ?? 'id';
    return $clean . '_' . base_convert((string) nowMs(), 10, 36) . '_' . bin2hex(random_bytes(4));
}

function readJsonBody(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        sendJson(['error' => 'Format JSON permintaan tidak valid.'], 400);
    }
    return $decoded;
}

function getBearerToken(): ?string
{
    $header = '';
    if (!empty($_SERVER['HTTP_AUTHORIZATION'])) {
        $header = (string) $_SERVER['HTTP_AUTHORIZATION'];
    } elseif (!empty($_SERVER['REDIRECT_HTTP_AUTHORIZATION'])) {
        $header = (string) $_SERVER['REDIRECT_HTTP_AUTHORIZATION'];
    } elseif (function_exists('apache_request_headers')) {
        $headers = apache_request_headers();
        if (is_array($headers)) {
            foreach ($headers as $k => $v) {
                if (strtolower((string) $k) === 'authorization') {
                    $header = (string) $v;
                    break;
                }
            }
        }
    } elseif (function_exists('getallheaders')) {
        $headers = getallheaders();
        if (is_array($headers)) {
            foreach ($headers as $k => $v) {
                if (strtolower((string) $k) === 'authorization') {
                    $header = (string) $v;
                    break;
                }
            }
        }
    }

    if (!str_starts_with($header, 'Bearer ')) {
        return null;
    }
    $token = trim(substr($header, 7));
    return strlen($token) >= 32 ? $token : null;
}

function hashSessionToken(string $token): string
{
    return hash('sha256', $token);
}

function resolveRoute(): string
{
    $route = '';
    if (isset($_GET['route']) && is_string($_GET['route']) && $_GET['route'] !== '') {
        $route = $_GET['route'];
    } elseif (!empty($_SERVER['PATH_INFO'])) {
        $route = (string) $_SERVER['PATH_INFO'];
    } else {
        $uriPath = (string) (parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH) ?? '/');
        if (preg_match('#/api(?:/index\.php)?(/.*)?$#i', $uriPath, $m) === 1) {
            $route = $m[1] ?? '/';
        } else {
            $route = $uriPath;
        }
    }
    $route = '/' . ltrim($route, '/');
    if (strlen($route) > 1) {
        $route = rtrim($route, '/');
    }
    return $route;
}

// ============================================================================
// Koneksi & Skema SQLite
// ============================================================================

function openDatabase(): PDO
{
    $envPath = getenv('SANAK_DB_PATH');
    $dbPath = (is_string($envPath) && trim($envPath) !== '')
        ? trim($envPath)
        : __DIR__ . '/data/sanak.db';

    $dir = dirname($dbPath);
    if (!is_dir($dir)) {
        mkdir($dir, 0750, true);
    }

    // Proteksi tambahan agar file database tidak pernah dapat diunduh langsung
    $htaccessPath = $dir . '/.htaccess';
    if (!file_exists($htaccessPath)) {
        @file_put_contents(
            $htaccessPath,
            "<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n  Deny from all\n</IfModule>\n"
        );
    }
    $guardPath = $dir . '/index.php';
    if (!file_exists($guardPath)) {
        @file_put_contents($guardPath, "<?php http_response_code(403); exit('Forbidden');\n");
    }

    $pdo = new PDO('sqlite:' . $dbPath, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);

    $pdo->exec('PRAGMA journal_mode = WAL;');
    $pdo->exec('PRAGMA foreign_keys = ON;');
    $pdo->exec('PRAGMA busy_timeout = 5000;');

    initSchema($pdo);
    return $pdo;
}

function initSchema(PDO $pdo): void
{
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS roles (
            code TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            level INTEGER NOT NULL,
            description TEXT NOT NULL,
            can_manage_roles INTEGER NOT NULL DEFAULT 0,
            can_manage_all_members INTEGER NOT NULL DEFAULT 0,
            can_approve_requests INTEGER NOT NULL DEFAULT 0,
            can_manage_settings INTEGER NOT NULL DEFAULT 0,
            can_moderate_content INTEGER NOT NULL DEFAULT 0,
            sort_order INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS users (
            uid TEXT PRIMARY KEY,
            email TEXT NOT NULL UNIQUE,
            display_name TEXT NOT NULL,
            nickname TEXT NOT NULL DEFAULT '',
            photo_url TEXT NOT NULL DEFAULT '',
            password_salt TEXT NOT NULL DEFAULT '',
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'anggota' REFERENCES roles(code),
            board_role_title TEXT NOT NULL DEFAULT '',
            managed_branch TEXT NOT NULL DEFAULT '',
            member_id TEXT NOT NULL DEFAULT '',
            city TEXT NOT NULL DEFAULT '',
            occupation TEXT NOT NULL DEFAULT '',
            bio TEXT NOT NULL DEFAULT '',
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at_ms INTEGER NOT NULL,
            updated_at_ms INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sessions (
            token_hash TEXT PRIMARY KEY,
            uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
            created_at_ms INTEGER NOT NULL,
            expires_at_ms INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS user_private_contacts (
            uid TEXT PRIMARY KEY REFERENCES users(uid) ON DELETE CASCADE,
            email TEXT NOT NULL DEFAULT '',
            phone TEXT NOT NULL DEFAULT '',
            whatsapp TEXT NOT NULL DEFAULT '',
            address TEXT NOT NULL DEFAULT '',
            emergency_contact TEXT NOT NULL DEFAULT '',
            updated_at_ms INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS family_members (
            id TEXT PRIMARY KEY,
            full_name TEXT NOT NULL,
            nickname TEXT NOT NULL DEFAULT '',
            gender TEXT NOT NULL CHECK(gender IN ('L','P')),
            generation INTEGER NOT NULL DEFAULT 1,
            branch TEXT NOT NULL DEFAULT '',
            birth_date TEXT NOT NULL DEFAULT '',
            death_date TEXT NOT NULL DEFAULT '',
            birth_place TEXT NOT NULL DEFAULT '',
            city TEXT NOT NULL DEFAULT '',
            occupation TEXT NOT NULL DEFAULT '',
            bio TEXT NOT NULL DEFAULT '',
            photo_url TEXT NOT NULL DEFAULT '',
            anniversary_date TEXT NOT NULL DEFAULT '',
            parent_id TEXT NOT NULL DEFAULT '',
            spouse_id TEXT NOT NULL DEFAULT '',
            relation_label TEXT NOT NULL DEFAULT '',
            linked_uid TEXT NOT NULL DEFAULT '',
            is_alive INTEGER NOT NULL DEFAULT 1,
            board_role TEXT NOT NULL DEFAULT '',
            created_by TEXT NOT NULL DEFAULT '',
            created_at_ms INTEGER NOT NULL,
            updated_at_ms INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS member_requests (
            id TEXT PRIMARY KEY,
            submitted_by TEXT NOT NULL,
            submitted_by_name TEXT NOT NULL DEFAULT '',
            full_name TEXT NOT NULL,
            nickname TEXT NOT NULL DEFAULT '',
            gender TEXT NOT NULL CHECK(gender IN ('L','P')),
            generation INTEGER NOT NULL DEFAULT 1,
            branch TEXT NOT NULL DEFAULT '',
            birth_date TEXT NOT NULL DEFAULT '',
            death_date TEXT NOT NULL DEFAULT '',
            is_alive INTEGER NOT NULL DEFAULT 1,
            birth_place TEXT NOT NULL DEFAULT '',
            city TEXT NOT NULL DEFAULT '',
            occupation TEXT NOT NULL DEFAULT '',
            bio TEXT NOT NULL DEFAULT '',
            anniversary_date TEXT NOT NULL DEFAULT '',
            target_member_id TEXT NOT NULL DEFAULT '',
            target_member_name TEXT NOT NULL DEFAULT '',
            relation_type TEXT NOT NULL DEFAULT 'child',
            verification_code_hash TEXT NOT NULL DEFAULT '',
            security_answer TEXT NOT NULL DEFAULT '',
            verification_note TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
            reviewed_by TEXT NOT NULL DEFAULT '',
            review_note TEXT NOT NULL DEFAULT '',
            created_at_ms INTEGER NOT NULL,
            updated_at_ms INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS board_contacts (
            id TEXT PRIMARY KEY,
            member_id TEXT NOT NULL DEFAULT '',
            name TEXT NOT NULL,
            role_title TEXT NOT NULL,
            division TEXT NOT NULL DEFAULT '',
            period TEXT NOT NULL DEFAULT '',
            work_phone TEXT NOT NULL DEFAULT '',
            work_email TEXT NOT NULL DEFAULT '',
            region TEXT NOT NULL DEFAULT '',
            order_index INTEGER NOT NULL DEFAULT 10,
            visibility TEXT NOT NULL DEFAULT 'family',
            created_by TEXT NOT NULL DEFAULT '',
            created_at_ms INTEGER NOT NULL,
            updated_at_ms INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS albums (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            cover_url TEXT NOT NULL DEFAULT '',
            year INTEGER NOT NULL DEFAULT 2026,
            visibility TEXT NOT NULL DEFAULT 'family',
            created_by TEXT NOT NULL DEFAULT '',
            created_by_name TEXT NOT NULL DEFAULT '',
            created_at_ms INTEGER NOT NULL,
            updated_at_ms INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS photos (
            id TEXT PRIMARY KEY,
            album_id TEXT NOT NULL,
            title TEXT NOT NULL,
            caption TEXT NOT NULL DEFAULT '',
            image_url TEXT NOT NULL,
            taken_date TEXT NOT NULL DEFAULT '',
            uploader_id TEXT NOT NULL DEFAULT '',
            uploader_name TEXT NOT NULL DEFAULT '',
            visibility TEXT NOT NULL DEFAULT 'family',
            created_at_ms INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS events (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT 'lainnya',
            date TEXT NOT NULL,
            time TEXT NOT NULL DEFAULT '',
            location TEXT NOT NULL DEFAULT '',
            description TEXT NOT NULL DEFAULT '',
            organizer_name TEXT NOT NULL DEFAULT '',
            created_by TEXT NOT NULL DEFAULT '',
            created_at_ms INTEGER NOT NULL,
            updated_at_ms INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS event_rsvps (
            event_id TEXT NOT NULL,
            uid TEXT NOT NULL,
            user_name TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL CHECK(status IN ('hadir','mungkin','tidak')),
            guest_count INTEGER NOT NULL DEFAULT 1,
            note TEXT NOT NULL DEFAULT '',
            updated_at_ms INTEGER NOT NULL,
            PRIMARY KEY (event_id, uid)
        );

        CREATE TABLE IF NOT EXISTS chat_messages (
            id TEXT PRIMARY KEY,
            channel TEXT NOT NULL CHECK(channel IN ('umum','acara','pengurus')),
            ciphertext TEXT NOT NULL,
            iv TEXT NOT NULL,
            key_hint TEXT NOT NULL DEFAULT '',
            sender_id TEXT NOT NULL DEFAULT '',
            sender_name TEXT NOT NULL DEFAULT '',
            sender_is_admin INTEGER NOT NULL DEFAULT 0,
            created_at_ms INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS notifications (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            type TEXT NOT NULL DEFAULT 'announcement',
            target_scope TEXT NOT NULL DEFAULT 'all',
            target_uid TEXT NOT NULL DEFAULT '',
            related_tab TEXT NOT NULL DEFAULT 'tree',
            created_by TEXT NOT NULL DEFAULT '',
            created_at_ms INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS security_settings (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            code_hash TEXT NOT NULL DEFAULT '',
            security_question TEXT NOT NULL DEFAULT '',
            chat_key_hint TEXT NOT NULL DEFAULT '',
            family_name TEXT NOT NULL DEFAULT 'Silsilah Keluarga',
            origin_city TEXT NOT NULL DEFAULT '',
            updated_by TEXT NOT NULL DEFAULT '',
            updated_at_ms INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_family_members_parent ON family_members(parent_id);
        CREATE INDEX IF NOT EXISTS idx_family_members_branch ON family_members(branch);
        CREATE INDEX IF NOT EXISTS idx_sessions_uid ON sessions(uid);
        CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(expires_at_ms);
        CREATE INDEX IF NOT EXISTS idx_chat_channel ON chat_messages(channel);
        CREATE INDEX IF NOT EXISTS idx_rsvps_event ON event_rsvps(event_id);
        CREATE INDEX IF NOT EXISTS idx_requests_status ON member_requests(status);
        CREATE INDEX IF NOT EXISTS idx_notifications_scope ON notifications(target_scope, target_uid);
    ");

    $roles = [
        [
            'super_admin',
            'Super Admin',
            100,
            'Otoritas tertinggi: atur semua role & hirarki, reset kata sandi, cadangan database, dan seluruh data keluarga.',
            1, 1, 1, 1, 1, 1,
        ],
        [
            'admin',
            'Pengurus Inti',
            80,
            'Kelola pohon silsilah, setujui pengajuan anggota, atur kontak pengurus, moderasi galeri, acara, dan obrolan.',
            1, 1, 1, 0, 1, 2,
        ],
        [
            'koordinator',
            'Koordinator Cabang',
            50,
            'Tambah & sunting anggota serta verifikasi pengajuan pada cabang yang dikelola, plus kelola acara dan album.',
            0, 0, 1, 0, 0, 3,
        ],
        [
            'anggota',
            'Anggota Keluarga',
            10,
            'Lihat silsilah, kelola profil pribadi, ajukan anggota baru untuk diverifikasi, unggah foto, RSVP, dan obrolan.',
            0, 0, 0, 0, 0, 4,
        ],
    ];

    $roleStmt = $pdo->prepare("
        INSERT INTO roles (
            code, name, level, description,
            can_manage_roles, can_manage_all_members, can_approve_requests,
            can_manage_settings, can_moderate_content, sort_order
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(code) DO UPDATE SET
            name = excluded.name,
            level = excluded.level,
            description = excluded.description,
            can_manage_roles = excluded.can_manage_roles,
            can_manage_all_members = excluded.can_manage_all_members,
            can_approve_requests = excluded.can_approve_requests,
            can_manage_settings = excluded.can_manage_settings,
            can_moderate_content = excluded.can_moderate_content,
            sort_order = excluded.sort_order
    ");

    foreach ($roles as $r) {
        $roleStmt->execute($r);
    }

    $pdo->exec("INSERT OR IGNORE INTO meta (key, value) VALUES ('data_version', '1')");

    $secExists = $pdo->query('SELECT id FROM security_settings WHERE id = 1')->fetch();
    if (!$secExists) {
        $defaultHash = hash('sha256', '194508');
        $stmt = $pdo->prepare("
            INSERT INTO security_settings (
                id, code_hash, security_question, chat_key_hint, family_name, origin_city, updated_by, updated_at_ms
            ) VALUES (1, ?, ?, ?, ?, ?, '', ?)
        ");
        $stmt->execute([
            $defaultHash,
            'Di kota mana rumah joglo leluhur keluarga besar berada?',
            'joglo + tahun kemerdekaan (segera ubah di Pengaturan)',
            'Keluarga Besar Wiryosudarmo',
            'Yogyakarta',
            nowMs(),
        ]);
    }
}

function getDataVersion(PDO $pdo): int
{
    $stmt = $pdo->prepare("SELECT value FROM meta WHERE key = 'data_version'");
    $stmt->execute();
    $row = $stmt->fetch();
    return $row ? max(1, (int) $row['value']) : 1;
}

function bumpDataVersion(PDO $pdo): int
{
    $next = getDataVersion($pdo) + 1;
    $stmt = $pdo->prepare("
        INSERT INTO meta (key, value) VALUES ('data_version', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
    ");
    $stmt->execute([(string) $next]);
    return $next;
}

function getRoleLevel(PDO $pdo, string $code): int
{
    $stmt = $pdo->prepare('SELECT level FROM roles WHERE code = ?');
    $stmt->execute([$code]);
    $row = $stmt->fetch();
    return $row ? (int) $row['level'] : 10;
}

// ============================================================================
// Mapper Data -> JSON (Format camelCase sesuai frontend React)
// ============================================================================

function mapRole(array $row): array
{
    return [
        'code' => (string) $row['code'],
        'name' => (string) ($row['name'] ?? ''),
        'level' => (int) ($row['level'] ?? 10),
        'description' => (string) ($row['description'] ?? ''),
        'canManageRoles' => (bool) ($row['can_manage_roles'] ?? false),
        'canManageAllMembers' => (bool) ($row['can_manage_all_members'] ?? false),
        'canApproveRequests' => (bool) ($row['can_approve_requests'] ?? false),
        'canManageSettings' => (bool) ($row['can_manage_settings'] ?? false),
        'canModerateContent' => (bool) ($row['can_moderate_content'] ?? false),
        'sortOrder' => (int) ($row['sort_order'] ?? 0),
    ];
}

function mapUserProfile(PDO $pdo, array $row): array
{
    $role = in_array($row['role'] ?? '', VALID_ROLES, true) ? (string) $row['role'] : 'anggota';
    return [
        'uid' => (string) $row['uid'],
        'displayName' => (string) ($row['display_name'] ?? ''),
        'nickname' => (string) ($row['nickname'] ?? ''),
        'photoUrl' => (string) ($row['photo_url'] ?? ''),
        'memberId' => (string) ($row['member_id'] ?? ''),
        'city' => (string) ($row['city'] ?? ''),
        'occupation' => (string) ($row['occupation'] ?? ''),
        'bio' => (string) ($row['bio'] ?? ''),
        'role' => $role,
        'roleLevel' => isset($row['role_level']) ? (int) $row['role_level'] : getRoleLevel($pdo, $role),
        'boardRoleTitle' => (string) ($row['board_role_title'] ?? ''),
        'managedBranch' => (string) ($row['managed_branch'] ?? ''),
        'isActive' => isset($row['is_active']) ? (bool) $row['is_active'] : true,
        'createdAt' => (int) ($row['created_at_ms'] ?? nowMs()),
        'updatedAt' => (int) ($row['updated_at_ms'] ?? nowMs()),
    ];
}

function mapMember(array $row): array
{
    return [
        'id' => (string) $row['id'],
        'fullName' => (string) ($row['full_name'] ?? ''),
        'nickname' => (string) ($row['nickname'] ?? ''),
        'gender' => ($row['gender'] ?? 'L') === 'P' ? 'P' : 'L',
        'generation' => (int) ($row['generation'] ?? 1),
        'branch' => (string) ($row['branch'] ?? ''),
        'birthDate' => (string) ($row['birth_date'] ?? ''),
        'deathDate' => (string) ($row['death_date'] ?? ''),
        'birthPlace' => (string) ($row['birth_place'] ?? ''),
        'city' => (string) ($row['city'] ?? ''),
        'occupation' => (string) ($row['occupation'] ?? ''),
        'bio' => (string) ($row['bio'] ?? ''),
        'photoUrl' => (string) ($row['photo_url'] ?? ''),
        'anniversaryDate' => (string) ($row['anniversary_date'] ?? ''),
        'parentId' => (string) ($row['parent_id'] ?? ''),
        'spouseId' => (string) ($row['spouse_id'] ?? ''),
        'relationLabel' => (string) ($row['relation_label'] ?? ''),
        'linkedUid' => (string) ($row['linked_uid'] ?? ''),
        'isAlive' => (bool) ($row['is_alive'] ?? true),
        'boardRole' => (string) ($row['board_role'] ?? ''),
        'createdBy' => (string) ($row['created_by'] ?? ''),
        'createdAt' => (int) ($row['created_at_ms'] ?? nowMs()),
        'updatedAt' => (int) ($row['updated_at_ms'] ?? nowMs()),
    ];
}

function mapRequest(array $row): array
{
    return [
        'id' => (string) $row['id'],
        'submittedBy' => (string) ($row['submitted_by'] ?? ''),
        'submittedByName' => (string) ($row['submitted_by_name'] ?? ''),
        'fullName' => (string) ($row['full_name'] ?? ''),
        'nickname' => (string) ($row['nickname'] ?? ''),
        'gender' => ($row['gender'] ?? 'L') === 'P' ? 'P' : 'L',
        'generation' => (int) ($row['generation'] ?? 1),
        'branch' => (string) ($row['branch'] ?? ''),
        'birthDate' => (string) ($row['birth_date'] ?? ''),
        'deathDate' => (string) ($row['death_date'] ?? ''),
        'isAlive' => (bool) ($row['is_alive'] ?? true),
        'birthPlace' => (string) ($row['birth_place'] ?? ''),
        'city' => (string) ($row['city'] ?? ''),
        'occupation' => (string) ($row['occupation'] ?? ''),
        'bio' => (string) ($row['bio'] ?? ''),
        'anniversaryDate' => (string) ($row['anniversary_date'] ?? ''),
        'targetMemberId' => (string) ($row['target_member_id'] ?? ''),
        'targetMemberName' => (string) ($row['target_member_name'] ?? ''),
        'relationType' => (string) ($row['relation_type'] ?? 'child'),
        'verificationCodeHash' => (string) ($row['verification_code_hash'] ?? ''),
        'securityAnswer' => (string) ($row['security_answer'] ?? ''),
        'verificationNote' => (string) ($row['verification_note'] ?? ''),
        'status' => (string) ($row['status'] ?? 'pending'),
        'reviewedBy' => (string) ($row['reviewed_by'] ?? ''),
        'reviewNote' => (string) ($row['review_note'] ?? ''),
        'createdAt' => (int) ($row['created_at_ms'] ?? nowMs()),
        'updatedAt' => (int) ($row['updated_at_ms'] ?? nowMs()),
    ];
}

function mapBoardContact(array $row): array
{
    return [
        'id' => (string) $row['id'],
        'memberId' => (string) ($row['member_id'] ?? ''),
        'name' => (string) ($row['name'] ?? ''),
        'roleTitle' => (string) ($row['role_title'] ?? ''),
        'division' => (string) ($row['division'] ?? ''),
        'period' => (string) ($row['period'] ?? ''),
        'workPhone' => (string) ($row['work_phone'] ?? ''),
        'workEmail' => (string) ($row['work_email'] ?? ''),
        'region' => (string) ($row['region'] ?? ''),
        'orderIndex' => (int) ($row['order_index'] ?? 10),
        'visibility' => 'family',
        'createdBy' => (string) ($row['created_by'] ?? ''),
        'createdAt' => (int) ($row['created_at_ms'] ?? nowMs()),
        'updatedAt' => (int) ($row['updated_at_ms'] ?? nowMs()),
    ];
}

function mapAlbum(array $row): array
{
    return [
        'id' => (string) $row['id'],
        'title' => (string) ($row['title'] ?? ''),
        'description' => (string) ($row['description'] ?? ''),
        'coverUrl' => (string) ($row['cover_url'] ?? ''),
        'year' => (int) ($row['year'] ?? (int) date('Y')),
        'visibility' => 'family',
        'createdBy' => (string) ($row['created_by'] ?? ''),
        'createdByName' => (string) ($row['created_by_name'] ?? ''),
        'createdAt' => (int) ($row['created_at_ms'] ?? nowMs()),
        'updatedAt' => (int) ($row['updated_at_ms'] ?? nowMs()),
    ];
}

function mapPhoto(array $row): array
{
    return [
        'id' => (string) $row['id'],
        'albumId' => (string) ($row['album_id'] ?? ''),
        'title' => (string) ($row['title'] ?? ''),
        'caption' => (string) ($row['caption'] ?? ''),
        'imageUrl' => (string) ($row['image_url'] ?? ''),
        'takenDate' => (string) ($row['taken_date'] ?? ''),
        'uploaderId' => (string) ($row['uploader_id'] ?? ''),
        'uploaderName' => (string) ($row['uploader_name'] ?? ''),
        'visibility' => 'family',
        'createdAt' => (int) ($row['created_at_ms'] ?? nowMs()),
    ];
}

function mapEvent(array $row): array
{
    return [
        'id' => (string) $row['id'],
        'title' => (string) ($row['title'] ?? ''),
        'category' => (string) ($row['category'] ?? 'lainnya'),
        'date' => (string) ($row['date'] ?? ''),
        'time' => (string) ($row['time'] ?? ''),
        'location' => (string) ($row['location'] ?? ''),
        'description' => (string) ($row['description'] ?? ''),
        'organizerName' => (string) ($row['organizer_name'] ?? ''),
        'createdBy' => (string) ($row['created_by'] ?? ''),
        'createdAt' => (int) ($row['created_at_ms'] ?? nowMs()),
        'updatedAt' => (int) ($row['updated_at_ms'] ?? nowMs()),
    ];
}

function mapRsvp(array $row): array
{
    return [
        'uid' => (string) ($row['uid'] ?? ''),
        'eventId' => (string) ($row['event_id'] ?? ''),
        'userName' => (string) ($row['user_name'] ?? ''),
        'status' => (string) ($row['status'] ?? 'hadir'),
        'guestCount' => (int) ($row['guest_count'] ?? 1),
        'note' => (string) ($row['note'] ?? ''),
        'updatedAt' => (int) ($row['updated_at_ms'] ?? nowMs()),
    ];
}

function mapChat(array $row): array
{
    return [
        'id' => (string) $row['id'],
        'channel' => (string) ($row['channel'] ?? 'umum'),
        'ciphertext' => (string) ($row['ciphertext'] ?? ''),
        'iv' => (string) ($row['iv'] ?? ''),
        'keyHint' => (string) ($row['key_hint'] ?? ''),
        'senderId' => (string) ($row['sender_id'] ?? ''),
        'senderName' => (string) ($row['sender_name'] ?? ''),
        'senderIsAdmin' => (bool) ($row['sender_is_admin'] ?? false),
        'createdAt' => (int) ($row['created_at_ms'] ?? nowMs()),
    ];
}

function mapNotification(array $row): array
{
    return [
        'id' => (string) $row['id'],
        'title' => (string) ($row['title'] ?? ''),
        'body' => (string) ($row['body'] ?? ''),
        'type' => (string) ($row['type'] ?? 'announcement'),
        'targetScope' => (string) ($row['target_scope'] ?? 'all'),
        'targetUid' => (string) ($row['target_uid'] ?? ''),
        'relatedTab' => (string) ($row['related_tab'] ?? 'tree'),
        'createdBy' => (string) ($row['created_by'] ?? ''),
        'createdAt' => (int) ($row['created_at_ms'] ?? nowMs()),
    ];
}

function createNotification(
    PDO $pdo,
    string $title,
    string $body,
    string $type,
    string $targetScope,
    string $relatedTab,
    string $createdBy,
    string $targetUid = ''
): void {
    $stmt = $pdo->prepare("
        INSERT INTO notifications (id, title, body, type, target_scope, target_uid, related_tab, created_by, created_at_ms)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ");
    $stmt->execute([
        makeId('notif'),
        clip($title, 120),
        clip($body, 300),
        clip($type, 30),
        clip($targetScope, 20),
        $targetScope === 'user' ? clip($targetUid, 128) : '',
        clip($relatedTab, 30),
        $createdBy,
        nowMs(),
    ]);
}

function issueSession(PDO $pdo, string $uid): string
{
    $now = nowMs();
    $cleanup = $pdo->prepare('DELETE FROM sessions WHERE expires_at_ms < ?');
    $cleanup->execute([$now]);

    $rawToken = bin2hex(random_bytes(32));
    $tokenHash = hashSessionToken($rawToken);

    $stmt = $pdo->prepare('INSERT INTO sessions (token_hash, uid, created_at_ms, expires_at_ms) VALUES (?, ?, ?, ?)');
    $stmt->execute([$tokenHash, $uid, $now, $now + SESSION_TTL_MS]);
    return $rawToken;
}

function requireAuth(PDO $pdo): array
{
    $token = getBearerToken();
    if ($token === null) {
        sendJson(['error' => 'Sesi masuk diperlukan. Silakan masuk terlebih dahulu.'], 401);
    }

    $tokenHash = hashSessionToken($token);
    $stmt = $pdo->prepare("
        SELECT u.uid, u.email, u.display_name, u.photo_url, u.role, u.board_role_title, u.managed_branch, u.is_active,
               r.level AS role_level, s.expires_at_ms
        FROM sessions s
        JOIN users u ON u.uid = s.uid
        JOIN roles r ON r.code = u.role
        WHERE s.token_hash = ?
    ");
    $stmt->execute([$tokenHash]);
    $row = $stmt->fetch();

    if (!$row || (int) $row['expires_at_ms'] < nowMs() || empty($row['is_active'])) {
        if ($row) {
            $del = $pdo->prepare('DELETE FROM sessions WHERE token_hash = ?');
            $del->execute([$tokenHash]);
        }
        sendJson(['error' => 'Sesi Anda sudah berakhir. Silakan masuk kembali.'], 401);
    }

    return [
        'tokenHash' => $tokenHash,
        'user' => [
            'uid' => (string) $row['uid'],
            'email' => (string) $row['email'],
            'displayName' => (string) $row['display_name'],
            'photoURL' => (string) ($row['photo_url'] ?? ''),
            'role' => (string) $row['role'],
            'roleLevel' => (int) ($row['role_level'] ?? 10),
            'boardRoleTitle' => (string) ($row['board_role_title'] ?? ''),
            'managedBranch' => (string) ($row['managed_branch'] ?? ''),
        ],
    ];
}

function requireMinLevel(array $actor, int $minLevel): void
{
    if ((int) ($actor['roleLevel'] ?? 0) < $minLevel) {
        sendJson(['error' => 'Akses ditolak: peran akun Anda tidak memiliki izin untuk tindakan ini.'], 403);
    }
}

function shiftGenerationDown(PDO $pdo, string $targetId, int $now): void
{
    $allRows = $pdo->query('SELECT id, parent_id, spouse_id, generation FROM family_members')->fetchAll();
    $byId = [];
    $childrenByParent = [];

    foreach ($allRows as $m) {
        $id = (string) $m['id'];
        $byId[$id] = $m;
        $pid = (string) ($m['parent_id'] ?? '');
        if ($pid !== '') {
            $childrenByParent[$pid][] = $m;
        }
    }

    if (!isset($byId[$targetId]) || (int) $byId[$targetId]['generation'] !== 1) {
        return;
    }

    $queue = [$targetId];
    $visited = [];
    $upd = $pdo->prepare('UPDATE family_members SET generation = ?, updated_at_ms = ? WHERE id = ?');

    while (!empty($queue)) {
        $curId = array_shift($queue);
        if (isset($visited[$curId]) || !isset($byId[$curId])) {
            continue;
        }
        $visited[$curId] = true;
        $node = $byId[$curId];
        $curGen = (int) $node['generation'];
        $nextGen = min(12, $curGen + 1);
        if ($nextGen !== $curGen) {
            $upd->execute([$nextGen, $now, $curId]);
        }

        $spId = (string) ($node['spouse_id'] ?? '');
        if ($spId !== '' && !isset($visited[$spId]) && isset($byId[$spId]) && (int) $byId[$spId]['generation'] === $curGen) {
            $queue[] = $spId;
        }
        foreach ($childrenByParent[$curId] ?? [] as $kid) {
            $kidId = (string) $kid['id'];
            if (!isset($visited[$kidId])) {
                $queue[] = $kidId;
            }
        }
    }
}

// ============================================================================
// Router Utama
// ============================================================================

$pdo = openDatabase();
$method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
$route = resolveRoute();

if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

// 1. Health & Public Auth Status
if ($method === 'GET' && ($route === '/health' || $route === '/')) {
    sendJson([
        'ok' => true,
        'database' => 'SQLite (PHP PDO)',
        'phpVersion' => PHP_VERSION,
        'version' => getDataVersion($pdo),
    ]);
}

if ($method === 'GET' && $route === '/auth/status') {
    $row = $pdo->query('SELECT COUNT(*) AS cnt FROM users')->fetch();
    sendJson([
        'hasUsers' => ((int) ($row['cnt'] ?? 0)) > 0,
        'dbEngine' => 'SQLite (PHP)',
    ]);
}

// 2. Register (akun pertama otomatis Super Admin)
if ($method === 'POST' && $route === '/auth/register') {
    $body = readJsonBody();
    $displayName = clip($body['displayName'] ?? '', 100);
    $email = strtolower(clip($body['email'] ?? '', 160));
    $password = is_string($body['password'] ?? null) ? $body['password'] : '';

    if ($displayName === '') {
        sendJson(['error' => 'Nama lengkap wajib diisi.'], 400);
    }
    if ($email === '' || filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
        sendJson(['error' => 'Masukkan alamat email yang valid.'], 400);
    }
    if (strlen($password) < 6) {
        sendJson(['error' => 'Kata sandi minimal 6 karakter.'], 400);
    }

    $check = $pdo->prepare('SELECT uid FROM users WHERE email = ?');
    $check->execute([$email]);
    if ($check->fetch()) {
        sendJson(['error' => 'Email ini sudah terdaftar. Silakan masuk menggunakan kata sandi Anda.'], 409);
    }

    $uid = makeId('u');
    $now = nowMs();
    $pwHash = password_hash($password, PASSWORD_DEFAULT);
    $assignedRole = 'anggota';
    $boardRoleTitle = '';

    $pdo->beginTransaction();
    try {
        $cntRow = $pdo->query('SELECT COUNT(*) AS cnt FROM users')->fetch();
        if (((int) ($cntRow['cnt'] ?? 0)) === 0) {
            $assignedRole = 'super_admin';
            $boardRoleTitle = 'Super Admin / Tetua Utama';
        }

        $insUser = $pdo->prepare("
            INSERT INTO users (
                uid, email, display_name, password_salt, password_hash,
                role, board_role_title, created_at_ms, updated_at_ms
            ) VALUES (?, ?, ?, '', ?, ?, ?, ?, ?)
        ");
        $insUser->execute([$uid, $email, $displayName, $pwHash, $assignedRole, $boardRoleTitle, $now, $now]);

        $insPriv = $pdo->prepare('INSERT INTO user_private_contacts (uid, email, updated_at_ms) VALUES (?, ?, ?)');
        $insPriv->execute([$uid, $email, $now]);

        bumpDataVersion($pdo);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        sendJson(['error' => 'Email sudah digunakan atau gagal membuat akun.'], 409);
    }

    $token = issueSession($pdo, $uid);
    sendJson([
        'token' => $token,
        'user' => [
            'uid' => $uid,
            'email' => $email,
            'displayName' => $displayName,
            'photoURL' => '',
            'role' => $assignedRole,
            'roleLevel' => getRoleLevel($pdo, $assignedRole),
            'boardRoleTitle' => $boardRoleTitle,
            'managedBranch' => '',
        ],
    ], 201);
}

// 3. Login
if ($method === 'POST' && $route === '/auth/login') {
    $body = readJsonBody();
    $email = strtolower(clip($body['email'] ?? '', 160));
    $password = is_string($body['password'] ?? null) ? $body['password'] : '';

    if ($email === '' || $password === '') {
        sendJson(['error' => 'Email dan kata sandi wajib diisi.'], 400);
    }

    $stmt = $pdo->prepare("
        SELECT u.*, r.level AS role_level
        FROM users u
        JOIN roles r ON r.code = u.role
        WHERE u.email = ?
    ");
    $stmt->execute([$email]);
    $row = $stmt->fetch();

    if (!$row || !password_verify($password, (string) $row['password_hash'])) {
        sendJson(['error' => 'Email atau kata sandi tidak sesuai.'], 401);
    }
    if (empty($row['is_active'])) {
        sendJson(['error' => 'Akun ini sedang dinonaktifkan oleh pengurus.'], 403);
    }

    $uid = (string) $row['uid'];
    $token = issueSession($pdo, $uid);
    sendJson([
        'token' => $token,
        'user' => [
            'uid' => $uid,
            'email' => (string) $row['email'],
            'displayName' => (string) $row['display_name'],
            'photoURL' => (string) ($row['photo_url'] ?? ''),
            'role' => (string) $row['role'],
            'roleLevel' => (int) ($row['role_level'] ?? 10),
            'boardRoleTitle' => (string) ($row['board_role_title'] ?? ''),
            'managedBranch' => (string) ($row['managed_branch'] ?? ''),
        ],
    ]);
}

// 4. Logout & Me
if ($method === 'POST' && $route === '/auth/logout') {
    $auth = requireAuth($pdo);
    $del = $pdo->prepare('DELETE FROM sessions WHERE token_hash = ?');
    $del->execute([$auth['tokenHash']]);
    sendJson(['ok' => true]);
}

if ($method === 'GET' && $route === '/auth/me') {
    $auth = requireAuth($pdo);
    sendJson(['user' => $auth['user']]);
}

// 5. Sync Version
if ($method === 'GET' && $route === '/version') {
    requireAuth($pdo);
    sendJson(['version' => getDataVersion($pdo)]);
}

// 6. Full Hydrated State (role-scoped)
if ($method === 'GET' && $route === '/state') {
    $auth = requireAuth($pdo);
    $user = $auth['user'];
    $uid = $user['uid'];
    $level = (int) $user['roleLevel'];
    $isCoordOrAbove = $level >= 50;
    $isAdminOrAbove = $level >= 80;

    $rolesRows = $pdo->query('SELECT * FROM roles ORDER BY sort_order ASC')->fetchAll();
    $roles = array_map('mapRole', $rolesRows);

    $pStmt = $pdo->prepare('SELECT u.*, r.level AS role_level FROM users u JOIN roles r ON r.code = u.role WHERE u.uid = ?');
    $pStmt->execute([$uid]);
    $profileRow = $pStmt->fetch();

    $privStmt = $pdo->prepare('SELECT * FROM user_private_contacts WHERE uid = ?');
    $privStmt->execute([$uid]);
    $privRow = $privStmt->fetch();

    if ($isCoordOrAbove) {
        $usersRows = $pdo->query("
            SELECT u.uid, u.display_name, u.nickname, u.photo_url, u.member_id, u.city, u.occupation, u.bio,
                   u.role, u.board_role_title, u.managed_branch, u.is_active, u.created_at_ms, u.updated_at_ms,
                   r.level AS role_level
            FROM users u
            JOIN roles r ON r.code = u.role
            ORDER BY r.level DESC, u.display_name ASC
        ")->fetchAll();
    } else {
        $usersRows = $profileRow ? [$profileRow] : [];
    }

    $users = array_map(static fn (array $r): array => mapUserProfile($pdo, $r), $usersRows);
    $members = array_map('mapMember', $pdo->query('SELECT * FROM family_members ORDER BY generation ASC, full_name ASC')->fetchAll());
    $boardContacts = array_map('mapBoardContact', $pdo->query('SELECT * FROM board_contacts ORDER BY order_index ASC')->fetchAll());
    $albums = array_map('mapAlbum', $pdo->query('SELECT * FROM albums ORDER BY year DESC')->fetchAll());
    $photos = array_map('mapPhoto', $pdo->query('SELECT * FROM photos ORDER BY created_at_ms DESC')->fetchAll());
    $events = array_map('mapEvent', $pdo->query('SELECT * FROM events ORDER BY date ASC')->fetchAll());
    $eventRsvps = array_map('mapRsvp', $pdo->query('SELECT * FROM event_rsvps')->fetchAll());

    if ($isAdminOrAbove) {
        $reqRows = $pdo->query('SELECT * FROM member_requests ORDER BY created_at_ms DESC LIMIT 100')->fetchAll();
    } elseif ($isCoordOrAbove && $user['managedBranch'] !== '') {
        $rStmt = $pdo->prepare('SELECT * FROM member_requests WHERE submitted_by = ? OR LOWER(branch) = LOWER(?) ORDER BY created_at_ms DESC LIMIT 100');
        $rStmt->execute([$uid, $user['managedBranch']]);
        $reqRows = $rStmt->fetchAll();
    } else {
        $rStmt = $pdo->prepare('SELECT * FROM member_requests WHERE submitted_by = ? ORDER BY created_at_ms DESC LIMIT 60');
        $rStmt->execute([$uid]);
        $reqRows = $rStmt->fetchAll();
    }

    if ($isCoordOrAbove) {
        $nStmt = $pdo->prepare("SELECT * FROM notifications WHERE target_scope IN ('all','admins') OR (target_scope = 'user' AND target_uid = ?) ORDER BY created_at_ms DESC LIMIT 80");
        $nStmt->execute([$uid]);
        $notifRows = $nStmt->fetchAll();
    } else {
        $nStmt = $pdo->prepare("SELECT * FROM notifications WHERE target_scope = 'all' OR (target_scope = 'user' AND target_uid = ?) ORDER BY created_at_ms DESC LIMIT 60");
        $nStmt->execute([$uid]);
        $notifRows = $nStmt->fetchAll();
    }

    if ($isCoordOrAbove) {
        $chatRows = $pdo->query('SELECT * FROM chat_messages ORDER BY created_at_ms ASC LIMIT 300')->fetchAll();
    } else {
        $chatRows = $pdo->query("SELECT * FROM chat_messages WHERE channel IN ('umum','acara') ORDER BY created_at_ms ASC LIMIT 250")->fetchAll();
    }

    $secRow = $pdo->query('SELECT * FROM security_settings WHERE id = 1')->fetch();

    sendJson([
        'version' => getDataVersion($pdo),
        'roles' => $roles,
        'user' => $user,
        'userProfile' => $profileRow ? mapUserProfile($pdo, $profileRow) : null,
        'privateContact' => $privRow ? [
            'uid' => (string) $privRow['uid'],
            'email' => (string) ($privRow['email'] ?? ''),
            'phone' => (string) ($privRow['phone'] ?? ''),
            'whatsapp' => (string) ($privRow['whatsapp'] ?? ''),
            'address' => (string) ($privRow['address'] ?? ''),
            'emergencyContact' => (string) ($privRow['emergency_contact'] ?? ''),
            'updatedAt' => (int) ($privRow['updated_at_ms'] ?? nowMs()),
        ] : null,
        'users' => $users,
        'members' => $members,
        'requests' => array_map('mapRequest', $reqRows),
        'boardContacts' => $boardContacts,
        'albums' => $albums,
        'photos' => $photos,
        'events' => $events,
        'eventRsvps' => $eventRsvps,
        'chatMessages' => array_map('mapChat', $chatRows),
        'notifications' => array_map('mapNotification', $notifRows),
        'securitySettings' => $secRow ? [
            'codeHash' => (string) ($secRow['code_hash'] ?? ''),
            'securityQuestion' => (string) ($secRow['security_question'] ?? ''),
            'chatKeyHint' => (string) ($secRow['chat_key_hint'] ?? ''),
            'familyName' => (string) ($secRow['family_name'] ?? 'Silsilah Keluarga'),
            'originCity' => (string) ($secRow['origin_city'] ?? ''),
            'updatedBy' => (string) ($secRow['updated_by'] ?? ''),
            'updatedAt' => (int) ($secRow['updated_at_ms'] ?? nowMs()),
        ] : null,
    ]);
}

// 7. Role & Hirarki Pengguna
if ($method === 'PATCH' && preg_match('#^/users/([^/]+)/role$#', $route, $m) === 1) {
    $auth = requireAuth($pdo);
    $actor = $auth['user'];
    requireMinLevel($actor, 80);

    $targetUid = clip(urldecode($m[1]), 128);
    $body = readJsonBody();
    $nextRole = clip($body['role'] ?? '', 30);
    $boardRoleTitle = clip($body['boardRoleTitle'] ?? '', 80);
    $managedBranch = clip($body['managedBranch'] ?? '', 80);
    $hasIsActive = array_key_exists('isActive', $body);
    $isActive = $hasIsActive ? ($body['isActive'] ? 1 : 0) : null;

    if (!in_array($nextRole, VALID_ROLES, true)) {
        sendJson(['error' => 'Kode role tidak dikenali.'], 400);
    }

    $tStmt = $pdo->prepare('SELECT u.uid, u.display_name, u.role, u.is_active, r.level AS role_level FROM users u JOIN roles r ON r.code = u.role WHERE u.uid = ?');
    $tStmt->execute([$targetUid]);
    $targetRow = $tStmt->fetch();
    if (!$targetRow) {
        sendJson(['error' => 'Akun pengguna tidak ditemukan.'], 404);
    }

    $targetCurLevel = (int) ($targetRow['role_level'] ?? 10);
    $targetNextLevel = getRoleLevel($pdo, $nextRole);

    if ($actor['role'] !== 'super_admin') {
        if ($targetCurLevel >= (int) $actor['roleLevel']) {
            sendJson(['error' => 'Pengurus Inti tidak dapat mengubah akun setingkat atau lebih tinggi.'], 403);
        }
        if ($targetNextLevel >= (int) $actor['roleLevel']) {
            sendJson(['error' => 'Hanya Super Admin yang dapat mengangkat Pengurus Inti atau Super Admin.'], 403);
        }
    }

    $demotingSuper = $targetRow['role'] === 'super_admin' && ($nextRole !== 'super_admin' || $isActive === 0);
    if ($demotingSuper) {
        $cnt = $pdo->query("SELECT COUNT(*) AS cnt FROM users WHERE role = 'super_admin' AND is_active = 1")->fetch();
        if (((int) ($cnt['cnt'] ?? 0)) <= 1) {
            sendJson(['error' => 'Tidak dapat menurunkan atau menonaktifkan Super Admin terakhir.'], 400);
        }
    }

    $upd = $pdo->prepare("
        UPDATE users
        SET role = ?, board_role_title = ?, managed_branch = ?,
            is_active = COALESCE(?, is_active), updated_at_ms = ?
        WHERE uid = ?
    ");
    $upd->execute([$nextRole, $boardRoleTitle, $managedBranch, $isActive, nowMs(), $targetUid]);

    if ($isActive === 0) {
        $del = $pdo->prepare('DELETE FROM sessions WHERE uid = ?');
        $del->execute([$targetUid]);
    }

    bumpDataVersion($pdo);
    sendJson(['ok' => true]);
}

if ($method === 'POST' && preg_match('#^/users/([^/]+)/reset-password$#', $route, $m) === 1) {
    $auth = requireAuth($pdo);
    requireMinLevel($auth['user'], 100);

    $targetUid = clip(urldecode($m[1]), 128);
    $body = readJsonBody();
    $newPassword = is_string($body['newPassword'] ?? null) ? $body['newPassword'] : '';
    if (strlen($newPassword) < 6) {
        sendJson(['error' => 'Kata sandi baru minimal 6 karakter.'], 400);
    }

    $chk = $pdo->prepare('SELECT uid FROM users WHERE uid = ?');
    $chk->execute([$targetUid]);
    if (!$chk->fetch()) {
        sendJson(['error' => 'Akun tidak ditemukan.'], 404);
    }

    $pwHash = password_hash($newPassword, PASSWORD_DEFAULT);
    $upd = $pdo->prepare("UPDATE users SET password_salt = '', password_hash = ?, updated_at_ms = ? WHERE uid = ?");
    $upd->execute([$pwHash, nowMs(), $targetUid]);

    $del = $pdo->prepare('DELETE FROM sessions WHERE uid = ?');
    $del->execute([$targetUid]);
    sendJson(['ok' => true]);
}

if ($method === 'GET' && preg_match('#^/users/([^/]+)/private-contact$#', $route, $m) === 1) {
    $auth = requireAuth($pdo);
    $actor = $auth['user'];
    $targetUid = clip(urldecode($m[1]), 128);

    if ($actor['uid'] !== $targetUid && (int) $actor['roleLevel'] < 80) {
        sendJson(['error' => 'Tidak memiliki izin melihat kontak privat anggota ini.'], 403);
    }

    $stmt = $pdo->prepare('SELECT * FROM user_private_contacts WHERE uid = ?');
    $stmt->execute([$targetUid]);
    $row = $stmt->fetch();

    sendJson([
        'email' => $row ? (string) ($row['email'] ?? '') : '',
        'phone' => $row ? (string) ($row['phone'] ?? '') : '',
        'whatsapp' => $row ? (string) ($row['whatsapp'] ?? '') : '',
        'address' => $row ? (string) ($row['address'] ?? '') : '',
        'emergencyContact' => $row ? (string) ($row['emergency_contact'] ?? '') : '',
    ]);
}

// 8. Profil Saya
if ($method === 'PUT' && $route === '/profile') {
    $auth = requireAuth($pdo);
    $actor = $auth['user'];
    $body = readJsonBody();
    $profile = is_array($body['profile'] ?? null) ? $body['profile'] : [];
    $contact = is_array($body['contact'] ?? null) ? $body['contact'] : [];
    $now = nowMs();

    $photoUrl = clip($profile['photoUrl'] ?? '', 300000);
    if (!isSafeMediaUrl($photoUrl)) {
        sendJson(['error' => 'URL foto profil tidak valid.'], 400);
    }

    $pdo->beginTransaction();
    try {
        $uStmt = $pdo->prepare("
            UPDATE users
            SET display_name = ?, nickname = ?, photo_url = ?, member_id = ?, city = ?, occupation = ?, bio = ?, updated_at_ms = ?
            WHERE uid = ?
        ");
        $uStmt->execute([
            clip($profile['displayName'] ?? $actor['displayName'], 100),
            clip($profile['nickname'] ?? '', 40),
            $photoUrl,
            clip($profile['memberId'] ?? '', 128),
            clip($profile['city'] ?? '', 80),
            clip($profile['occupation'] ?? '', 100),
            clip($profile['bio'] ?? '', 500),
            $now,
            $actor['uid'],
        ]);

        $cStmt = $pdo->prepare("
            INSERT INTO user_private_contacts (uid, email, phone, whatsapp, address, emergency_contact, updated_at_ms)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(uid) DO UPDATE SET
                email = excluded.email,
                phone = excluded.phone,
                whatsapp = excluded.whatsapp,
                address = excluded.address,
                emergency_contact = excluded.emergency_contact,
                updated_at_ms = excluded.updated_at_ms
        ");
        $cStmt->execute([
            $actor['uid'],
            clip($contact['email'] ?? $actor['email'], 160),
            clip($contact['phone'] ?? '', 32),
            clip($contact['whatsapp'] ?? '', 32),
            clip($contact['address'] ?? '', 250),
            clip($contact['emergencyContact'] ?? '', 160),
            $now,
        ]);

        bumpDataVersion($pdo);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }

    sendJson(['ok' => true]);
}

// 9. Anggota Silsilah CRUD
if ($method === 'POST' && $route === '/members') {
    $auth = requireAuth($pdo);
    $actor = $auth['user'];
    requireMinLevel($actor, 50);

    $p = readJsonBody();
    $fullName = clip($p['fullName'] ?? '', 100);
    if ($fullName === '') {
        sendJson(['error' => 'Nama lengkap anggota wajib diisi.'], 400);
    }

    $branch = clip($p['branch'] ?? '', 80);
    if ($branch === '') {
        $branch = $actor['managedBranch'] !== '' ? $actor['managedBranch'] : 'Keluarga';
    }
    if ((int) $actor['roleLevel'] < 80 && $actor['managedBranch'] !== '' && strtolower($branch) !== strtolower($actor['managedBranch'])) {
        sendJson(['error' => 'Koordinator cabang hanya dapat menambah anggota di cabang ' . $actor['managedBranch'] . '.'], 403);
    }

    $id = makeId('m');
    $now = nowMs();
    $relType = (string) ($p['relationType'] ?? 'child');
    $targetMemberId = clip($p['targetMemberId'] ?? '', 128);
    $parentId = $relType === 'child' ? clip(($p['parentId'] ?? '') !== '' ? $p['parentId'] : $targetMemberId, 128) : '';
    $spouseId = $relType === 'spouse' ? $targetMemberId : '';
    $isAlive = ($p['isAlive'] ?? true) !== false;
    $relLabel = match ($relType) {
        'root' => 'Leluhur',
        'spouse' => 'Pasangan',
        'parent' => 'Orang Tua',
        default => 'Anak',
    };

    $pdo->beginTransaction();
    try {
        $ins = $pdo->prepare("
            INSERT INTO family_members (
                id, full_name, nickname, gender, generation, branch,
                birth_date, death_date, birth_place, city, occupation, bio, photo_url,
                anniversary_date, parent_id, spouse_id, relation_label, linked_uid,
                is_alive, board_role, created_by, created_at_ms, updated_at_ms
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, '', ?, ?, ?, ?, ?)
        ");
        $ins->execute([
            $id,
            $fullName,
            clip($p['nickname'] ?? '', 40),
            ($p['gender'] ?? 'L') === 'P' ? 'P' : 'L',
            max(1, min(12, (int) ($p['generation'] ?? 1))),
            $branch,
            clip($p['birthDate'] ?? '', 20),
            $isAlive ? '' : clip($p['deathDate'] ?? '', 20),
            clip($p['birthPlace'] ?? '', 80),
            clip($p['city'] ?? '', 80),
            clip($p['occupation'] ?? '', 100),
            clip($p['bio'] ?? '', 600),
            clip($p['anniversaryDate'] ?? '', 20),
            $parentId,
            $spouseId,
            $relLabel,
            $isAlive ? 1 : 0,
            clip($p['boardRole'] ?? '', 60),
            $actor['uid'],
            $now,
            $now,
        ]);

        if ($relType === 'spouse' && $targetMemberId !== '') {
            $updSp = $pdo->prepare('UPDATE family_members SET spouse_id = ?, updated_at_ms = ? WHERE id = ?');
            $updSp->execute([$id, $now, $targetMemberId]);
        }
        if ($relType === 'parent' && $targetMemberId !== '') {
            shiftGenerationDown($pdo, $targetMemberId, $now);
            $updPr = $pdo->prepare('UPDATE family_members SET parent_id = ?, updated_at_ms = ? WHERE id = ?');
            $updPr->execute([$id, $now, $targetMemberId]);
        }

        createNotification(
            $pdo,
            'Anggota Baru Ditambahkan',
            $fullName . ' telah ditambahkan oleh ' . $actor['displayName'] . ' ke pohon silsilah keluarga.',
            'approved',
            'all',
            'tree',
            $actor['uid']
        );
        bumpDataVersion($pdo);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }

    sendJson(['id' => $id], 201);
}

if ($method === 'PATCH' && preg_match('#^/members/([^/]+)$#', $route, $m) === 1) {
    $auth = requireAuth($pdo);
    $actor = $auth['user'];
    $id = clip(urldecode($m[1]), 128);

    $stmt = $pdo->prepare('SELECT * FROM family_members WHERE id = ?');
    $stmt->execute([$id]);
    $existing = $stmt->fetch();
    if (!$existing) {
        sendJson(['error' => 'Anggota tidak ditemukan.'], 404);
    }

    $level = (int) $actor['roleLevel'];
    $isSelfLinked = ((string) ($existing['linked_uid'] ?? '')) !== '' && $existing['linked_uid'] === $actor['uid'];
    $isBranchCoord = $level >= 50 && $level < 80 && ($actor['managedBranch'] === '' || strtolower((string) ($existing['branch'] ?? '')) === strtolower($actor['managedBranch']));
    $isAdmin = $level >= 80;

    if (!$isAdmin && !$isBranchCoord && !$isSelfLinked) {
        sendJson(['error' => 'Anda hanya dapat menyunting profil silsilah yang tertaut dengan akun Anda.'], 403);
    }

    $patch = readJsonBody();
    $now = nowMs();
    $nextPhoto = array_key_exists('photoUrl', $patch) ? clip($patch['photoUrl'], 300000) : (string) ($existing['photo_url'] ?? '');
    if (!isSafeMediaUrl($nextPhoto)) {
        sendJson(['error' => 'URL foto anggota tidak valid.'], 400);
    }

    $pdo->beginTransaction();
    try {
        $nextFullName = (array_key_exists('fullName', $patch) && ($isAdmin || $isBranchCoord)) ? clip($patch['fullName'], 100) : (string) $existing['full_name'];
        $nextNickname = array_key_exists('nickname', $patch) ? clip($patch['nickname'], 40) : (string) $existing['nickname'];
        $nextGender = (array_key_exists('gender', $patch) && ($isAdmin || $isBranchCoord)) ? ($patch['gender'] === 'P' ? 'P' : 'L') : (string) $existing['gender'];
        $nextGen = (array_key_exists('generation', $patch) && $isAdmin) ? max(1, min(12, (int) $patch['generation'])) : (int) $existing['generation'];
        $nextBranch = (array_key_exists('branch', $patch) && $isAdmin) ? clip($patch['branch'], 80) : (string) $existing['branch'];
        $nextBirthDate = array_key_exists('birthDate', $patch) ? clip($patch['birthDate'], 20) : (string) $existing['birth_date'];
        $nextIsAlive = (array_key_exists('isAlive', $patch) && ($isAdmin || $isBranchCoord)) ? ($patch['isAlive'] ? 1 : 0) : (int) $existing['is_alive'];
        $nextDeathDate = $nextIsAlive ? '' : ((array_key_exists('deathDate', $patch) && ($isAdmin || $isBranchCoord)) ? clip($patch['deathDate'], 20) : (string) $existing['death_date']);
        $nextBirthPlace = array_key_exists('birthPlace', $patch) ? clip($patch['birthPlace'], 80) : (string) $existing['birth_place'];
        $nextCity = array_key_exists('city', $patch) ? clip($patch['city'], 80) : (string) $existing['city'];
        $nextOcc = array_key_exists('occupation', $patch) ? clip($patch['occupation'], 100) : (string) $existing['occupation'];
        $nextBio = array_key_exists('bio', $patch) ? clip($patch['bio'], 600) : (string) $existing['bio'];
        $nextAnniv = array_key_exists('anniversaryDate', $patch) ? clip($patch['anniversaryDate'], 20) : (string) $existing['anniversary_date'];
        $nextParentId = (array_key_exists('parentId', $patch) && $isAdmin) ? clip($patch['parentId'], 128) : (string) $existing['parent_id'];
        $nextSpouseId = (array_key_exists('spouseId', $patch) && $isAdmin) ? clip($patch['spouseId'], 128) : (string) $existing['spouse_id'];
        $nextBoardRole = (array_key_exists('boardRole', $patch) && $isAdmin) ? clip($patch['boardRole'], 60) : (string) $existing['board_role'];
        $nextRelLabel = (array_key_exists('relationLabel', $patch) && ($isAdmin || $isBranchCoord)) ? clip($patch['relationLabel'], 60) : (string) $existing['relation_label'];

        $upd = $pdo->prepare("
            UPDATE family_members
            SET full_name = ?, nickname = ?, gender = ?, generation = ?, branch = ?,
                birth_date = ?, death_date = ?, birth_place = ?, city = ?, occupation = ?,
                bio = ?, photo_url = ?, anniversary_date = ?, parent_id = ?, spouse_id = ?,
                relation_label = ?, is_alive = ?, board_role = ?, updated_at_ms = ?
            WHERE id = ?
        ");
        $upd->execute([
            $nextFullName, $nextNickname, $nextGender, $nextGen, $nextBranch,
            $nextBirthDate, $nextDeathDate, $nextBirthPlace, $nextCity, $nextOcc,
            $nextBio, $nextPhoto, $nextAnniv, $nextParentId, $nextSpouseId,
            $nextRelLabel, $nextIsAlive, $nextBoardRole, $now, $id,
        ]);

        // Sinkronisasi relasi pasangan dua arah
        $oldSpouseId = (string) ($existing['spouse_id'] ?? '');
        if ($isAdmin && array_key_exists('spouseId', $patch) && $nextSpouseId !== $oldSpouseId) {
            if ($oldSpouseId !== '') {
                $clr = $pdo->prepare("UPDATE family_members SET spouse_id = '', updated_at_ms = ? WHERE id = ?");
                $clr->execute([$now, $oldSpouseId]);
            }
            if ($nextSpouseId !== '') {
                $spStmt = $pdo->prepare('SELECT spouse_id FROM family_members WHERE id = ?');
                $spStmt->execute([$nextSpouseId]);
                $sp = $spStmt->fetch();
                if ($sp && !empty($sp['spouse_id']) && $sp['spouse_id'] !== $id) {
                    $clr2 = $pdo->prepare("UPDATE family_members SET spouse_id = '', updated_at_ms = ? WHERE id = ?");
                    $clr2->execute([$now, (string) $sp['spouse_id']]);
                }
                $lnk = $pdo->prepare('UPDATE family_members SET spouse_id = ?, updated_at_ms = ? WHERE id = ?');
                $lnk->execute([$id, $now, $nextSpouseId]);
            }
        }

        bumpDataVersion($pdo);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }

    sendJson(['ok' => true]);
}

if ($method === 'DELETE' && preg_match('#^/members/([^/]+)$#', $route, $m) === 1) {
    $auth = requireAuth($pdo);
    requireMinLevel($auth['user'], 80);
    $id = clip(urldecode($m[1]), 128);

    $chk = $pdo->prepare('SELECT linked_uid FROM family_members WHERE id = ?');
    $chk->execute([$id]);
    $target = $chk->fetch();
    if (!$target) {
        sendJson(['error' => 'Anggota tidak ditemukan.'], 404);
    }

    $now = nowMs();
    $pdo->beginTransaction();
    try {
        $pdo->prepare('DELETE FROM family_members WHERE id = ?')->execute([$id]);
        $pdo->prepare("UPDATE family_members SET spouse_id = '', updated_at_ms = ? WHERE spouse_id = ?")->execute([$now, $id]);
        $pdo->prepare("UPDATE family_members SET parent_id = '', updated_at_ms = ? WHERE parent_id = ?")->execute([$now, $id]);
        if (!empty($target['linked_uid'])) {
            $pdo->prepare("UPDATE users SET member_id = '', updated_at_ms = ? WHERE uid = ?")->execute([$now, (string) $target['linked_uid']]);
        }
        bumpDataVersion($pdo);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }

    sendJson(['ok' => true]);
}

if ($method === 'POST' && preg_match('#^/members/([^/]+)/reset-login$#', $route, $m) === 1) {
    $auth = requireAuth($pdo);
    $actor = $auth['user'];
    requireMinLevel($actor, 80);

    $memberId = clip(urldecode($m[1]), 128);
    $body = readJsonBody();
    $revokeRole = !empty($body['revokeAdmin']);

    $stmt = $pdo->prepare('SELECT id, full_name, linked_uid FROM family_members WHERE id = ?');
    $stmt->execute([$memberId]);
    $member = $stmt->fetch();
    if (!$member || empty($member['linked_uid'])) {
        sendJson(['error' => 'Tautan akun anggota tidak ditemukan.'], 404);
    }

    $now = nowMs();
    $pdo->beginTransaction();
    try {
        $pdo->prepare("UPDATE family_members SET linked_uid = '', updated_at_ms = ? WHERE id = ?")->execute([$now, $memberId]);
        $pdo->prepare("UPDATE users SET member_id = '', updated_at_ms = ? WHERE uid = ?")->execute([$now, (string) $member['linked_uid']]);
        if ($revokeRole && $actor['role'] === 'super_admin') {
            $pdo->prepare("UPDATE users SET role = 'anggota', board_role_title = '', updated_at_ms = ? WHERE uid = ? AND role != 'super_admin'")->execute([$now, (string) $member['linked_uid']]);
        }
        createNotification(
            $pdo,
            'Reset Login Anggota',
            'Tautan login lama untuk ' . $member['full_name'] . ' telah dilepas oleh pengurus.',
            'announcement',
            'admins',
            'board',
            $actor['uid']
        );
        bumpDataVersion($pdo);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }

    sendJson(['ok' => true]);
}

if ($method === 'POST' && preg_match('#^/members/([^/]+)/relink-login$#', $route, $m) === 1) {
    $auth = requireAuth($pdo);
    $actor = $auth['user'];
    requireMinLevel($actor, 80);

    $memberId = clip(urldecode($m[1]), 128);
    $body = readJsonBody();
    $newUid = clip($body['newUid'] ?? '', 128);

    $mStmt = $pdo->prepare('SELECT id, full_name, linked_uid FROM family_members WHERE id = ?');
    $mStmt->execute([$memberId]);
    $member = $mStmt->fetch();

    $uStmt = $pdo->prepare('SELECT uid FROM users WHERE uid = ?');
    $uStmt->execute([$newUid]);
    if (!$member || !$uStmt->fetch()) {
        sendJson(['error' => 'Anggota atau akun tujuan tidak ditemukan.'], 404);
    }

    $now = nowMs();
    $pdo->beginTransaction();
    try {
        if (!empty($member['linked_uid']) && $member['linked_uid'] !== $newUid) {
            $pdo->prepare("UPDATE users SET member_id = '', updated_at_ms = ? WHERE uid = ?")->execute([$now, (string) $member['linked_uid']]);
        }
        $pdo->prepare('UPDATE family_members SET linked_uid = ?, updated_at_ms = ? WHERE id = ?')->execute([$newUid, $now, $memberId]);
        $pdo->prepare('UPDATE users SET member_id = ?, updated_at_ms = ? WHERE uid = ?')->execute([$memberId, $now, $newUid]);
        createNotification(
            $pdo,
            'Tautan Login Diperbarui',
            'Profil ' . $member['full_name'] . ' telah ditautkan ke akun baru.',
            'announcement',
            'admins',
            'board',
            $actor['uid']
        );
        bumpDataVersion($pdo);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }

    sendJson(['ok' => true]);
}

// 10. Pengajuan Anggota Baru & Antrean Verifikasi
if ($method === 'POST' && $route === '/requests') {
    $auth = requireAuth($pdo);
    $actor = $auth['user'];
    $p = readJsonBody();
    $fullName = clip($p['fullName'] ?? '', 100);
    if ($fullName === '') {
        sendJson(['error' => 'Nama lengkap anggota wajib diisi.'], 400);
    }

    $id = makeId('req');
    $now = nowMs();
    $isAlive = ($p['isAlive'] ?? true) !== false;

    $ins = $pdo->prepare("
        INSERT INTO member_requests (
            id, submitted_by, submitted_by_name, full_name, nickname, gender, generation, branch,
            birth_date, death_date, is_alive, birth_place, city, occupation, bio, anniversary_date,
            target_member_id, target_member_name, relation_type, verification_code_hash,
            security_answer, verification_note, status, reviewed_by, review_note, created_at_ms, updated_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', '', ?, ?)
    ");
    $ins->execute([
        $id,
        $actor['uid'],
        $actor['displayName'],
        $fullName,
        clip($p['nickname'] ?? '', 40),
        ($p['gender'] ?? 'L') === 'P' ? 'P' : 'L',
        max(1, min(12, (int) ($p['generation'] ?? 1))),
        clip($p['branch'] ?? '', 80),
        clip($p['birthDate'] ?? '', 20),
        $isAlive ? '' : clip($p['deathDate'] ?? '', 20),
        $isAlive ? 1 : 0,
        clip($p['birthPlace'] ?? '', 80),
        clip($p['city'] ?? '', 80),
        clip($p['occupation'] ?? '', 100),
        clip($p['bio'] ?? '', 400),
        clip($p['anniversaryDate'] ?? '', 20),
        clip($p['targetMemberId'] ?? '', 128),
        clip($p['targetMemberName'] ?? '', 100),
        clip($p['relationType'] ?? 'child', 20),
        clip($p['verificationCodeHash'] ?? '', 128),
        clip($p['securityAnswer'] ?? '', 120),
        clip($p['verificationNote'] ?? '', 300),
        $now,
        $now,
    ]);

    createNotification(
        $pdo,
        'Pengajuan Anggota Baru',
        $actor['displayName'] . ' mengajukan ' . $fullName . ' untuk diverifikasi pengurus.',
        'request',
        'admins',
        'board',
        $actor['uid']
    );
    bumpDataVersion($pdo);
    sendJson(['id' => $id], 201);
}

if ($method === 'POST' && preg_match('#^/requests/([^/]+)/review$#', $route, $m) === 1) {
    $auth = requireAuth($pdo);
    $actor = $auth['user'];
    requireMinLevel($actor, 50);

    $id = clip(urldecode($m[1]), 128);
    $body = readJsonBody();
    $decision = ($body['decision'] ?? '') === 'approved' ? 'approved' : (($body['decision'] ?? '') === 'rejected' ? 'rejected' : '');
    $note = clip($body['note'] ?? '', 300);

    if ($decision === '') {
        sendJson(['error' => 'Keputusan harus approved atau rejected.'], 400);
    }

    $stmt = $pdo->prepare('SELECT * FROM member_requests WHERE id = ?');
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) {
        sendJson(['error' => 'Pengajuan tidak ditemukan.'], 404);
    }

    if ((int) $actor['roleLevel'] < 80 && $actor['managedBranch'] !== '' && strtolower((string) ($row['branch'] ?? '')) !== strtolower($actor['managedBranch'])) {
        sendJson(['error' => 'Koordinator cabang hanya dapat memverifikasi cabang ' . $actor['managedBranch'] . '.'], 403);
    }

    $now = nowMs();
    $pdo->beginTransaction();
    try {
        $pdo->prepare('UPDATE member_requests SET status = ?, reviewed_by = ?, review_note = ?, updated_at_ms = ? WHERE id = ?')
            ->execute([$decision, $actor['uid'], $note, $now, $id]);

        if ($decision === 'approved') {
            $newMemberId = makeId('m');
            $relType = (string) ($row['relation_type'] ?? 'child');
            $targetId = (string) ($row['target_member_id'] ?? '');
            $parentId = $relType === 'child' ? $targetId : '';
            $spouseId = $relType === 'spouse' ? $targetId : '';
            $isAlive = !empty($row['is_alive']);
            $relLabel = match ($relType) {
                'root' => 'Leluhur',
                'spouse' => 'Pasangan',
                'parent' => 'Orang Tua',
                default => 'Anak',
            };

            $pdo->prepare("
                INSERT INTO family_members (
                    id, full_name, nickname, gender, generation, branch,
                    birth_date, death_date, birth_place, city, occupation, bio, photo_url,
                    anniversary_date, parent_id, spouse_id, relation_label, linked_uid,
                    is_alive, board_role, created_by, created_at_ms, updated_at_ms
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, '', ?, '', ?, ?, ?)
            ")->execute([
                $newMemberId,
                (string) $row['full_name'],
                (string) $row['nickname'],
                (string) $row['gender'],
                (int) ($row['generation'] ?? 1),
                (string) $row['branch'],
                (string) $row['birth_date'],
                $isAlive ? '' : (string) ($row['death_date'] ?? ''),
                (string) $row['birth_place'],
                (string) $row['city'],
                (string) $row['occupation'],
                (string) $row['bio'],
                (string) $row['anniversary_date'],
                $parentId,
                $spouseId,
                $relLabel,
                $isAlive ? 1 : 0,
                $actor['uid'],
                $now,
                $now,
            ]);

            if ($relType === 'spouse' && $targetId !== '') {
                $pdo->prepare('UPDATE family_members SET spouse_id = ?, updated_at_ms = ? WHERE id = ?')->execute([$newMemberId, $now, $targetId]);
            }
            if ($relType === 'parent' && $targetId !== '') {
                shiftGenerationDown($pdo, $targetId, $now);
                $pdo->prepare('UPDATE family_members SET parent_id = ?, updated_at_ms = ? WHERE id = ?')->execute([$newMemberId, $now, $targetId]);
            }
        }

        createNotification(
            $pdo,
            $decision === 'approved' ? 'Pengajuan Anggota Disetujui' : 'Pengajuan Anggota Ditolak',
            $decision === 'approved'
                ? $row['full_name'] . ' telah resmi ditambahkan ke pohon silsilah keluarga.'
                : 'Pengajuan untuk ' . $row['full_name'] . ' ditolak. ' . ($note !== '' ? $note : 'Hubungi pengurus untuk info lanjut.'),
            $decision,
            'user',
            $decision === 'approved' ? 'tree' : 'board',
            $actor['uid'],
            (string) $row['submitted_by']
        );

        bumpDataVersion($pdo);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }

    sendJson(['ok' => true]);
}

// 11. Kontak Pengurus
if ($method === 'POST' && $route === '/board-contacts') {
    $auth = requireAuth($pdo);
    $actor = $auth['user'];
    requireMinLevel($actor, 80);

    $p = readJsonBody();
    $name = clip($p['name'] ?? '', 100);
    $roleTitle = clip($p['roleTitle'] ?? '', 80);
    if ($name === '' || $roleTitle === '') {
        sendJson(['error' => 'Nama dan jabatan pengurus wajib diisi.'], 400);
    }
    $id = makeId('bc');
    $now = nowMs();

    $pdo->prepare("
        INSERT INTO board_contacts (
            id, member_id, name, role_title, division, period, work_phone, work_email,
            region, order_index, visibility, created_by, created_at_ms, updated_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'family', ?, ?, ?)
    ")->execute([
        $id,
        clip($p['memberId'] ?? '', 128),
        $name,
        $roleTitle,
        clip($p['division'] ?? '', 80),
        clip($p['period'] ?? '', 40),
        clip($p['workPhone'] ?? '', 32),
        clip($p['workEmail'] ?? '', 160),
        clip($p['region'] ?? '', 80),
        (int) ($p['orderIndex'] ?? 10),
        $actor['uid'],
        $now,
        $now,
    ]);
    bumpDataVersion($pdo);
    sendJson(['id' => $id], 201);
}

if ($method === 'DELETE' && preg_match('#^/board-contacts/([^/]+)$#', $route, $m) === 1) {
    $auth = requireAuth($pdo);
    requireMinLevel($auth['user'], 80);
    $pdo->prepare('DELETE FROM board_contacts WHERE id = ?')->execute([clip(urldecode($m[1]), 128)]);
    bumpDataVersion($pdo);
    sendJson(['ok' => true]);
}

// 12. Album & Galeri Foto
if ($method === 'POST' && $route === '/albums') {
    $auth = requireAuth($pdo);
    $actor = $auth['user'];
    $p = readJsonBody();
    $title = clip($p['title'] ?? '', 100);
    if ($title === '') {
        sendJson(['error' => 'Judul album wajib diisi.'], 400);
    }
    $coverUrl = clip($p['coverUrl'] ?? '', 500);
    if (!isSafeMediaUrl($coverUrl)) {
        sendJson(['error' => 'URL sampul album tidak valid.'], 400);
    }
    $id = makeId('alb');
    $now = nowMs();

    $pdo->prepare("
        INSERT INTO albums (
            id, title, description, cover_url, year, visibility, created_by, created_by_name, created_at_ms, updated_at_ms
        ) VALUES (?, ?, ?, ?, ?, 'family', ?, ?, ?, ?)
    ")->execute([
        $id,
        $title,
        clip($p['description'] ?? '', 400),
        $coverUrl,
        min(2100, max(1900, (int) ($p['year'] ?? (int) date('Y')))),
        $actor['uid'],
        $actor['displayName'],
        $now,
        $now,
    ]);
    bumpDataVersion($pdo);
    sendJson(['id' => $id], 201);
}

if ($method === 'POST' && $route === '/photos') {
    $auth = requireAuth($pdo);
    $actor = $auth['user'];
    $p = readJsonBody();
    $title = clip($p['title'] ?? '', 120);
    $imageUrl = clip($p['imageUrl'] ?? '', 2000000);
    if ($title === '' || $imageUrl === '' || !isSafeMediaUrl($imageUrl)) {
        sendJson(['error' => 'Judul dan berkas/URL foto yang valid wajib diisi.'], 400);
    }
    $id = makeId('ph');

    $pdo->prepare("
        INSERT INTO photos (
            id, album_id, title, caption, image_url, taken_date, uploader_id, uploader_name, visibility, created_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'family', ?)
    ")->execute([
        $id,
        clip($p['albumId'] ?? '', 128),
        $title,
        clip($p['caption'] ?? '', 400),
        $imageUrl,
        clip($p['takenDate'] ?? '', 20),
        $actor['uid'],
        $actor['displayName'],
        nowMs(),
    ]);

    createNotification(
        $pdo,
        'Foto Kenangan Baru',
        $actor['displayName'] . ' mengunggah foto "' . $title . '" ke galeri keluarga.',
        'photo',
        'all',
        'gallery',
        $actor['uid']
    );
    bumpDataVersion($pdo);
    sendJson(['id' => $id], 201);
}

if ($method === 'DELETE' && preg_match('#^/photos/([^/]+)$#', $route, $m) === 1) {
    $auth = requireAuth($pdo);
    $actor = $auth['user'];
    $id = clip(urldecode($m[1]), 128);

    $stmt = $pdo->prepare('SELECT uploader_id FROM photos WHERE id = ?');
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) {
        sendJson(['error' => 'Foto tidak ditemukan.'], 404);
    }
    if ((int) $actor['roleLevel'] < 80 && $row['uploader_id'] !== $actor['uid']) {
        sendJson(['error' => 'Anda hanya dapat menghapus foto yang Anda unggah sendiri.'], 403);
    }
    $pdo->prepare('DELETE FROM photos WHERE id = ?')->execute([$id]);
    bumpDataVersion($pdo);
    sendJson(['ok' => true]);
}

// 13. Kalender Acara & RSVP
if ($method === 'POST' && $route === '/events') {
    $auth = requireAuth($pdo);
    $actor = $auth['user'];
    $p = readJsonBody();
    $title = clip($p['title'] ?? '', 120);
    $date = clip($p['date'] ?? '', 20);
    if ($title === '' || $date === '') {
        sendJson(['error' => 'Nama acara dan tanggal wajib diisi.'], 400);
    }
    $cat = (string) ($p['category'] ?? 'lainnya');
    $category = in_array($cat, VALID_EVENTS_CAT, true) ? $cat : 'lainnya';
    $id = makeId('ev');
    $now = nowMs();

    $pdo->prepare("
        INSERT INTO events (
            id, title, category, date, time, location, description, organizer_name, created_by, created_at_ms, updated_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ")->execute([
        $id,
        $title,
        $category,
        $date,
        clip($p['time'] ?? '', 10),
        clip($p['location'] ?? '', 180),
        clip($p['description'] ?? '', 600),
        clip($p['organizerName'] ?? '', 100),
        $actor['uid'],
        $now,
        $now,
    ]);

    $loc = clip($p['location'] ?? '', 80);
    createNotification(
        $pdo,
        'Acara Baru: ' . $title,
        'Dijadwalkan pada ' . $date . ($loc !== '' ? ' di ' . $loc : '') . '.',
        'event',
        'all',
        'calendar',
        $actor['uid']
    );
    bumpDataVersion($pdo);
    sendJson(['id' => $id], 201);
}

if ($method === 'DELETE' && preg_match('#^/events/([^/]+)$#', $route, $m) === 1) {
    $auth = requireAuth($pdo);
    $actor = $auth['user'];
    $id = clip(urldecode($m[1]), 128);

    $stmt = $pdo->prepare('SELECT created_by FROM events WHERE id = ?');
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) {
        sendJson(['error' => 'Acara tidak ditemukan.'], 404);
    }
    if ((int) $actor['roleLevel'] < 80 && $row['created_by'] !== $actor['uid']) {
        sendJson(['error' => 'Anda hanya dapat menghapus acara yang Anda buat sendiri.'], 403);
    }

    $pdo->beginTransaction();
    try {
        $pdo->prepare('DELETE FROM events WHERE id = ?')->execute([$id]);
        $pdo->prepare('DELETE FROM event_rsvps WHERE event_id = ?')->execute([$id]);
        bumpDataVersion($pdo);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }
    sendJson(['ok' => true]);
}

if ($method === 'PUT' && preg_match('#^/events/([^/]+)/rsvp$#', $route, $m) === 1) {
    $auth = requireAuth($pdo);
    $actor = $auth['user'];
    $eventId = clip(urldecode($m[1]), 128);
    $body = readJsonBody();
    $st = (string) ($body['status'] ?? 'hadir');
    $status = in_array($st, VALID_RSVP, true) ? $st : 'hadir';
    $guestCount = min(10, max(1, (int) ($body['guestCount'] ?? 1)));
    $note = clip($body['note'] ?? '', 200);

    $pdo->prepare("
        INSERT INTO event_rsvps (event_id, uid, user_name, status, guest_count, note, updated_at_ms)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(event_id, uid) DO UPDATE SET
            user_name = excluded.user_name,
            status = excluded.status,
            guest_count = excluded.guest_count,
            note = excluded.note,
            updated_at_ms = excluded.updated_at_ms
    ")->execute([$eventId, $actor['uid'], $actor['displayName'], $status, $guestCount, $note, nowMs()]);
    bumpDataVersion($pdo);
    sendJson(['ok' => true]);
}

// 14. Obrolan Terenkripsi
if ($method === 'POST' && $route === '/chat') {
    $auth = requireAuth($pdo);
    $actor = $auth['user'];
    $body = readJsonBody();
    $channel = clip($body['channel'] ?? '', 20);
    if (!in_array($channel, VALID_CHANNELS, true)) {
        sendJson(['error' => 'Kanal obrolan tidak valid.'], 400);
    }
    if ($channel === 'pengurus' && (int) $actor['roleLevel'] < 50) {
        sendJson(['error' => 'Kanal Ruang Pengurus khusus Koordinator dan Pengurus.'], 403);
    }
    $ciphertext = clip($body['ciphertext'] ?? '', 4000);
    $iv = clip($body['iv'] ?? '', 64);
    if ($ciphertext === '' || $iv === '') {
        sendJson(['error' => 'Payload pesan terenkripsi tidak lengkap.'], 400);
    }
    $id = makeId('msg');

    $pdo->prepare("
        INSERT INTO chat_messages (
            id, channel, ciphertext, iv, key_hint, sender_id, sender_name, sender_is_admin, created_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ")->execute([
        $id,
        $channel,
        $ciphertext,
        $iv,
        clip($body['keyHint'] ?? '', 40),
        $actor['uid'],
        $actor['displayName'],
        (int) $actor['roleLevel'] >= 50 ? 1 : 0,
        nowMs(),
    ]);
    bumpDataVersion($pdo);
    sendJson(['id' => $id], 201);
}

if ($method === 'DELETE' && preg_match('#^/chat/([^/]+)$#', $route, $m) === 1) {
    $auth = requireAuth($pdo);
    $actor = $auth['user'];
    $id = clip(urldecode($m[1]), 128);

    $stmt = $pdo->prepare('SELECT sender_id FROM chat_messages WHERE id = ?');
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) {
        sendJson(['error' => 'Pesan tidak ditemukan.'], 404);
    }
    if ((int) $actor['roleLevel'] < 80 && $row['sender_id'] !== $actor['uid']) {
        sendJson(['error' => 'Anda hanya dapat menghapus pesan Anda sendiri.'], 403);
    }
    $pdo->prepare('DELETE FROM chat_messages WHERE id = ?')->execute([$id]);
    bumpDataVersion($pdo);
    sendJson(['ok' => true]);
}

// 15. Notifikasi & Pengaturan Keamanan
if ($method === 'POST' && $route === '/notifications') {
    $auth = requireAuth($pdo);
    $actor = $auth['user'];
    requireMinLevel($actor, 50);
    $body = readJsonBody();

    createNotification(
        $pdo,
        clip($body['title'] ?? '', 120),
        clip($body['body'] ?? '', 300),
        clip($body['type'] ?? 'announcement', 30),
        clip($body['targetScope'] ?? 'all', 20),
        clip($body['relatedTab'] ?? 'board', 30),
        $actor['uid'],
        clip($body['targetUid'] ?? '', 128)
    );
    bumpDataVersion($pdo);
    sendJson(['ok' => true], 201);
}

if ($method === 'PUT' && $route === '/settings/security') {
    $auth = requireAuth($pdo);
    $actor = $auth['user'];
    requireMinLevel($actor, 100);
    $p = readJsonBody();

    $existing = $pdo->query('SELECT code_hash FROM security_settings WHERE id = 1')->fetch();
    $newPin = is_string($p['newVerificationCode'] ?? null) ? trim($p['newVerificationCode']) : '';
    $codeHash = $newPin !== ''
        ? hash('sha256', $newPin)
        : (($existing && !empty($existing['code_hash'])) ? (string) $existing['code_hash'] : hash('sha256', '194508'));

    $pdo->prepare("
        INSERT INTO security_settings (id, code_hash, security_question, chat_key_hint, family_name, origin_city, updated_by, updated_at_ms)
        VALUES (1, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            code_hash = excluded.code_hash,
            security_question = excluded.security_question,
            chat_key_hint = excluded.chat_key_hint,
            family_name = excluded.family_name,
            origin_city = excluded.origin_city,
            updated_by = excluded.updated_by,
            updated_at_ms = excluded.updated_at_ms
    ")->execute([
        $codeHash,
        clip($p['securityQuestion'] ?? '', 200),
        clip($p['chatKeyHint'] ?? '', 80),
        clip(($p['familyName'] ?? '') !== '' ? $p['familyName'] : 'Silsilah Keluarga', 100),
        clip($p['originCity'] ?? '', 80),
        $actor['uid'],
        nowMs(),
    ]);
    bumpDataVersion($pdo);
    sendJson(['ok' => true]);
}

// 16. Data Contoh (Seed)
if ($method === 'POST' && $route === '/seed') {
    $auth = requireAuth($pdo);
    $actor = $auth['user'];
    requireMinLevel($actor, 80);
    $payload = readJsonBody();
    $now = nowMs();

    $pdo->beginTransaction();
    try {
        if (is_array($payload['members'] ?? null)) {
            $stmt = $pdo->prepare("
                INSERT OR REPLACE INTO family_members (
                    id, full_name, nickname, gender, generation, branch,
                    birth_date, death_date, birth_place, city, occupation, bio, photo_url,
                    anniversary_date, parent_id, spouse_id, relation_label, linked_uid,
                    is_alive, board_role, created_by, created_at_ms, updated_at_ms
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");
            foreach ($payload['members'] as $m) {
                if (!is_array($m) || empty($m['id']) || empty($m['fullName'])) {
                    continue;
                }
                $photoUrl = (string) ($m['photoUrl'] ?? '');
                $stmt->execute([
                    clip($m['id'], 128), clip($m['fullName'], 100), clip($m['nickname'] ?? '', 40),
                    ($m['gender'] ?? 'L') === 'P' ? 'P' : 'L', max(1, (int) ($m['generation'] ?? 1)),
                    clip($m['branch'] ?? '', 80), clip($m['birthDate'] ?? '', 20), clip($m['deathDate'] ?? '', 20),
                    clip($m['birthPlace'] ?? '', 80), clip($m['city'] ?? '', 80), clip($m['occupation'] ?? '', 100),
                    clip($m['bio'] ?? '', 600), isSafeMediaUrl($photoUrl) ? $photoUrl : '',
                    clip($m['anniversaryDate'] ?? '', 20), clip($m['parentId'] ?? '', 128), clip($m['spouseId'] ?? '', 128),
                    clip($m['relationLabel'] ?? '', 60), clip($m['linkedUid'] ?? '', 128),
                    ($m['isAlive'] ?? true) === false ? 0 : 1, clip($m['boardRole'] ?? '', 60),
                    $actor['uid'], $now, $now,
                ]);
            }
        }

        if (is_array($payload['boardContacts'] ?? null)) {
            $stmt = $pdo->prepare("
                INSERT OR REPLACE INTO board_contacts (
                    id, member_id, name, role_title, division, period, work_phone, work_email,
                    region, order_index, visibility, created_by, created_at_ms, updated_at_ms
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'family', ?, ?, ?)
            ");
            foreach ($payload['boardContacts'] as $b) {
                if (!is_array($b) || empty($b['id']) || empty($b['name'])) {
                    continue;
                }
                $stmt->execute([
                    clip($b['id'], 128), clip($b['memberId'] ?? '', 128), clip($b['name'], 100),
                    clip($b['roleTitle'] ?? '', 80), clip($b['division'] ?? '', 80), clip($b['period'] ?? '', 40),
                    clip($b['workPhone'] ?? '', 32), clip($b['workEmail'] ?? '', 160), clip($b['region'] ?? '', 80),
                    (int) ($b['orderIndex'] ?? 10), $actor['uid'], $now, $now,
                ]);
            }
        }

        if (is_array($payload['albums'] ?? null)) {
            $stmt = $pdo->prepare("
                INSERT OR REPLACE INTO albums (
                    id, title, description, cover_url, year, visibility, created_by, created_by_name, created_at_ms, updated_at_ms
                ) VALUES (?, ?, ?, ?, ?, 'family', ?, ?, ?, ?)
            ");
            foreach ($payload['albums'] as $a) {
                if (!is_array($a) || empty($a['id']) || empty($a['title'])) {
                    continue;
                }
                $coverUrl = (string) ($a['coverUrl'] ?? '');
                $stmt->execute([
                    clip($a['id'], 128), clip($a['title'], 100), clip($a['description'] ?? '', 400),
                    isSafeMediaUrl($coverUrl) ? clip($coverUrl, 500) : '', (int) ($a['year'] ?? 2026),
                    $actor['uid'], $actor['displayName'], $now, $now,
                ]);
            }
        }

        if (is_array($payload['photos'] ?? null)) {
            $stmt = $pdo->prepare("
                INSERT OR REPLACE INTO photos (
                    id, album_id, title, caption, image_url, taken_date, uploader_id, uploader_name, visibility, created_at_ms
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'family', ?)
            ");
            foreach ($payload['photos'] as $p) {
                if (!is_array($p) || empty($p['id']) || empty($p['title'])) {
                    continue;
                }
                $imgUrl = (string) ($p['imageUrl'] ?? '');
                $stmt->execute([
                    clip($p['id'], 128), clip($p['albumId'] ?? '', 128), clip($p['title'], 120),
                    clip($p['caption'] ?? '', 400), isSafeMediaUrl($imgUrl) ? $imgUrl : '',
                    clip($p['takenDate'] ?? '', 20), $actor['uid'], $actor['displayName'], $now,
                ]);
            }
        }

        if (is_array($payload['events'] ?? null)) {
            $stmt = $pdo->prepare("
                INSERT OR REPLACE INTO events (
                    id, title, category, date, time, location, description, organizer_name, created_by, created_at_ms, updated_at_ms
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");
            foreach ($payload['events'] as $ev) {
                if (!is_array($ev) || empty($ev['id']) || empty($ev['title'])) {
                    continue;
                }
                $cat = (string) ($ev['category'] ?? 'lainnya');
                $stmt->execute([
                    clip($ev['id'], 128), clip($ev['title'], 120),
                    in_array($cat, VALID_EVENTS_CAT, true) ? $cat : 'lainnya',
                    clip($ev['date'] ?? '', 20), clip($ev['time'] ?? '', 10),
                    clip($ev['location'] ?? '', 180), clip($ev['description'] ?? '', 600),
                    clip($ev['organizerName'] ?? '', 100), $actor['uid'], $now, $now,
                ]);
            }
        }

        createNotification(
            $pdo,
            'Arsip Silsilah Keluarga Telah Siap',
            'Data contoh keluarga berhasil dimuat ke database SQLite (PHP) server.',
            'announcement',
            'all',
            'tree',
            $actor['uid']
        );
        bumpDataVersion($pdo);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }

    sendJson(['ok' => true]);
}

// 17. Ekspor & Impor Cadangan JSON
if ($method === 'GET' && $route === '/backup/export') {
    $auth = requireAuth($pdo);
    requireMinLevel($auth['user'], 80);

    $members = array_map('mapMember', $pdo->query('SELECT * FROM family_members')->fetchAll());
    $boardContacts = array_map('mapBoardContact', $pdo->query('SELECT * FROM board_contacts')->fetchAll());
    $albums = array_map('mapAlbum', $pdo->query('SELECT * FROM albums')->fetchAll());
    $photos = array_map('mapPhoto', $pdo->query('SELECT * FROM photos')->fetchAll());
    $events = array_map('mapEvent', $pdo->query('SELECT * FROM events')->fetchAll());
    $eventRsvps = array_map('mapRsvp', $pdo->query('SELECT * FROM event_rsvps')->fetchAll());
    $sec = $pdo->query('SELECT * FROM security_settings WHERE id = 1')->fetch();

    $indexBy = static function (array $items, string $key): array {
        $map = [];
        foreach ($items as $it) {
            $map[(string) $it[$key]] = $it;
        }
        return $map;
    };

    $rsvpMap = [];
    foreach ($eventRsvps as $r) {
        $rsvpMap[$r['eventId'] . '__' . $r['uid']] = $r;
    }

    $dateStr = gmdate('Y-m-d');
    sendJson([
        'filename' => "cadangan-sanak-db-{$dateStr}.json",
        'payload' => [
            'app' => 'sanak-silsilah-keluarga',
            'version' => 2,
            'engine' => 'sqlite-php',
            'exportedAt' => gmdate('c'),
            'data' => [
                'familyMembers' => $indexBy($members, 'id'),
                'boardContacts' => $indexBy($boardContacts, 'id'),
                'albums' => $indexBy($albums, 'id'),
                'photos' => $indexBy($photos, 'id'),
                'events' => $indexBy($events, 'id'),
                'eventRsvps' => $rsvpMap,
                'settings' => [
                    'security' => $sec ? [
                        'familyName' => (string) ($sec['family_name'] ?? ''),
                        'originCity' => (string) ($sec['origin_city'] ?? ''),
                        'securityQuestion' => (string) ($sec['security_question'] ?? ''),
                        'chatKeyHint' => (string) ($sec['chat_key_hint'] ?? ''),
                        'codeHash' => (string) ($sec['code_hash'] ?? ''),
                    ] : null,
                ],
            ],
        ],
    ]);
}

if ($method === 'POST' && $route === '/backup/import') {
    $auth = requireAuth($pdo);
    $actor = $auth['user'];
    requireMinLevel($actor, 100);

    $body = readJsonBody();
    $mode = ($body['mode'] ?? '') === 'replace' ? 'replace' : 'merge';
    $raw = $body['data'] ?? null;
    if (!is_array($raw)) {
        sendJson(['error' => 'Format file cadangan JSON tidak valid.'], 400);
    }
    $data = (isset($raw['data']) && is_array($raw['data'])) ? $raw['data'] : $raw;
    $now = nowMs();

    $pdo->beginTransaction();
    try {
        if ($mode === 'replace') {
            $pdo->exec('DELETE FROM family_members; DELETE FROM board_contacts; DELETE FROM albums; DELETE FROM photos; DELETE FROM events; DELETE FROM event_rsvps;');
        }

        $memberStmt = $pdo->prepare("
            INSERT OR REPLACE INTO family_members (
                id, full_name, nickname, gender, generation, branch,
                birth_date, death_date, birth_place, city, occupation, bio, photo_url,
                anniversary_date, parent_id, spouse_id, relation_label, linked_uid,
                is_alive, board_role, created_by, created_at_ms, updated_at_ms
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        foreach (is_array($data['familyMembers'] ?? null) ? $data['familyMembers'] : [] as $m) {
            if (!is_array($m) || empty($m['id']) || empty($m['fullName'])) {
                continue;
            }
            $photoUrl = (string) ($m['photoUrl'] ?? '');
            $memberStmt->execute([
                clip($m['id'], 128), clip($m['fullName'], 100), clip($m['nickname'] ?? '', 40),
                ($m['gender'] ?? 'L') === 'P' ? 'P' : 'L', max(1, (int) ($m['generation'] ?? 1)),
                clip($m['branch'] ?? '', 80), clip($m['birthDate'] ?? '', 20), clip($m['deathDate'] ?? '', 20),
                clip($m['birthPlace'] ?? '', 80), clip($m['city'] ?? '', 80), clip($m['occupation'] ?? '', 100),
                clip($m['bio'] ?? '', 600), isSafeMediaUrl($photoUrl) ? $photoUrl : '',
                clip($m['anniversaryDate'] ?? '', 20), clip($m['parentId'] ?? '', 128), clip($m['spouseId'] ?? '', 128),
                clip($m['relationLabel'] ?? '', 60), clip($m['linkedUid'] ?? '', 128),
                ($m['isAlive'] ?? true) === false ? 0 : 1, clip($m['boardRole'] ?? '', 60),
                $actor['uid'], $now, $now,
            ]);
        }

        $bcStmt = $pdo->prepare("
            INSERT OR REPLACE INTO board_contacts (
                id, member_id, name, role_title, division, period, work_phone, work_email,
                region, order_index, visibility, created_by, created_at_ms, updated_at_ms
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'family', ?, ?, ?)
        ");
        foreach (is_array($data['boardContacts'] ?? null) ? $data['boardContacts'] : [] as $b) {
            if (!is_array($b) || empty($b['id']) || empty($b['name'])) {
                continue;
            }
            $bcStmt->execute([
                clip($b['id'], 128), clip($b['memberId'] ?? '', 128), clip($b['name'], 100),
                clip($b['roleTitle'] ?? '', 80), clip($b['division'] ?? '', 80), clip($b['period'] ?? '', 40),
                clip($b['workPhone'] ?? '', 32), clip($b['workEmail'] ?? '', 160), clip($b['region'] ?? '', 80),
                (int) ($b['orderIndex'] ?? 10), $actor['uid'], $now, $now,
            ]);
        }

        $albStmt = $pdo->prepare("
            INSERT OR REPLACE INTO albums (
                id, title, description, cover_url, year, visibility, created_by, created_by_name, created_at_ms, updated_at_ms
            ) VALUES (?, ?, ?, ?, ?, 'family', ?, ?, ?, ?)
        ");
        foreach (is_array($data['albums'] ?? null) ? $data['albums'] : [] as $a) {
            if (!is_array($a) || empty($a['id']) || empty($a['title'])) {
                continue;
            }
            $coverUrl = (string) ($a['coverUrl'] ?? '');
            $albStmt->execute([
                clip($a['id'], 128), clip($a['title'], 100), clip($a['description'] ?? '', 400),
                isSafeMediaUrl($coverUrl) ? clip($coverUrl, 500) : '', (int) ($a['year'] ?? 2026),
                $actor['uid'], $actor['displayName'], $now, $now,
            ]);
        }

        $phStmt = $pdo->prepare("
            INSERT OR REPLACE INTO photos (
                id, album_id, title, caption, image_url, taken_date, uploader_id, uploader_name, visibility, created_at_ms
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'family', ?)
        ");
        foreach (is_array($data['photos'] ?? null) ? $data['photos'] : [] as $p) {
            if (!is_array($p) || empty($p['id']) || empty($p['title'])) {
                continue;
            }
            $imgUrl = (string) ($p['imageUrl'] ?? '');
            $phStmt->execute([
                clip($p['id'], 128), clip($p['albumId'] ?? '', 128), clip($p['title'], 120),
                clip($p['caption'] ?? '', 400), isSafeMediaUrl($imgUrl) ? $imgUrl : '',
                clip($p['takenDate'] ?? '', 20), $actor['uid'], $actor['displayName'], $now,
            ]);
        }

        $evStmt = $pdo->prepare("
            INSERT OR REPLACE INTO events (
                id, title, category, date, time, location, description, organizer_name, created_by, created_at_ms, updated_at_ms
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        foreach (is_array($data['events'] ?? null) ? $data['events'] : [] as $ev) {
            if (!is_array($ev) || empty($ev['id']) || empty($ev['title'])) {
                continue;
            }
            $cat = (string) ($ev['category'] ?? 'lainnya');
            $evStmt->execute([
                clip($ev['id'], 128), clip($ev['title'], 120),
                in_array($cat, VALID_EVENTS_CAT, true) ? $cat : 'lainnya',
                clip($ev['date'] ?? '', 20), clip($ev['time'] ?? '', 10),
                clip($ev['location'] ?? '', 180), clip($ev['description'] ?? '', 600),
                clip($ev['organizerName'] ?? '', 100), $actor['uid'], $now, $now,
            ]);
        }

        bumpDataVersion($pdo);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }

    $counts = [
        'members' => (int) ($pdo->query('SELECT COUNT(*) AS cnt FROM family_members')->fetch()['cnt'] ?? 0),
        'albums' => (int) ($pdo->query('SELECT COUNT(*) AS cnt FROM albums')->fetch()['cnt'] ?? 0),
        'photos' => (int) ($pdo->query('SELECT COUNT(*) AS cnt FROM photos')->fetch()['cnt'] ?? 0),
        'events' => (int) ($pdo->query('SELECT COUNT(*) AS cnt FROM events')->fetch()['cnt'] ?? 0),
    ];

    sendJson(['ok' => true, 'counts' => $counts]);
}

sendJson(['error' => 'Endpoint API tidak ditemukan: ' . $method . ' ' . $route], 404);
