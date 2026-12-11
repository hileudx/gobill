<?php
// Helper PPPoE MikroTik: aktif/nonaktif secret & putuskan sesi aktif.
// Dipakai api/set_isolir.php, api/cron_auto_isolir.php (dan bisa dipakai modul lain).

/**
 * Set secret PPPoE menjadi disabled/enabled, opsional ubah profile.
 * Return null bila sukses, atau pesan error dari router.
 */
function mt_ppp_set_secret(RouterosAPI $api, string $username, bool $disabled, ?string $profile = null): ?string {
    $params = ['numbers' => $username, 'disabled' => $disabled ? 'yes' : 'no'];
    if ($profile !== null) $params['profile'] = $profile;
    try {
        foreach ($api->comm('/ppp/secret/set', $params) as $resp) {
            if (isset($resp['!trap']) || isset($resp['!fatal'])) {
                return $resp['message'] ?? 'ditolak router';
            }
        }
    } catch (Throwable $e) {
        return $e->getMessage();
    }
    return null;
}

/**
 * Putuskan sesi PPP aktif milik user (hapus dari /ppp/active).
 * Return true bila ada sesi yang diputus.
 */
function mt_ppp_kick_active(RouterosAPI $api, string $username): bool {
    $ids = [];
    try {
        $rows = $api->comm('/ppp/active/print', ['?name' => $username]);
        if (!$rows) $rows = $api->comm('/ppp/active/print');
        foreach ($rows as $row) {
            if (($row['name'] ?? '') === $username && !empty($row['.id'])) $ids[] = $row['.id'];
        }
        foreach ($ids as $id) {
            $api->comm('/ppp/active/remove', ['numbers' => $id]);
        }
    } catch (Throwable $e) {
        error_log('Billing mt_ppp_kick_active error: ' . $e->getMessage());
        return false;
    }
    return (bool)$ids;
}
