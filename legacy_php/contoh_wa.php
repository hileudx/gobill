<?php
$gowaUrl  = 'http://127.0.0.1:3000';
$gowaUser = 'admin';
$gowaPass = 'rahasia123';

function gowaRequest(string $endpoint, bool $rawBinary = false)
{
    global $gowaUrl, $gowaUser, $gowaPass;

    // Jika $endpoint sudah berupa URL penuh (seperti qr_link), pakai langsung
    $url = str_starts_with($endpoint, 'http') ? $endpoint : $gowaUrl . $endpoint;

    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_USERPWD        => "$gowaUser:$gowaPass",
        CURLOPT_TIMEOUT        => 15,
    ]);

    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($rawBinary) {
        return $httpCode === 200 ? $response : null;
    }

    return json_decode($response, true);
}

// 1. Proses Logout jika tombol diklik
if (isset($_GET['action']) && $_GET['action'] === 'logout') {
    gowaRequest('/app/logout');
    header('Location: wa_connect.php');
    exit;
}

// 2. Cek apakah sudah ada perangkat yang login
$devicesRes  = gowaRequest('/app/devices');
$isConnected = !empty($devicesRes['results']);
$deviceInfo  = $isConnected ? $devicesRes['results'][0] : null;

$qrBase64 = null;
$pairCode = null;
$errorMsg = null;

// 3. Jika belum terhubung, ambil QR Code atau Pairing Code
if (!$isConnected) {
    if (!empty($_POST['phone'])) {
        // Mode Pairing Code (tanpa kamera)
        $phone = preg_replace('/[^0-9]/', '', $_POST['phone']);
        if (str_starts_with($phone, '0')) {
            $phone = '62' . substr($phone, 1);
        }
        $pairRes  = gowaRequest('/app/login-with-code?phone=' . $phone);
        $pairCode = $pairRes['results']['pair_code'] ?? null;
        $errorMsg = $pairCode ? null : ($pairRes['message'] ?? 'Gagal membuat pairing code.');
    } else {
        // Mode Scan QR Code
        $loginRes = gowaRequest('/app/login');
        $qrLink   = $loginRes['results']['qr_link'] ?? null;

        if ($qrLink) {
            $imgBinary = gowaRequest($qrLink, true);
            if ($imgBinary) {
                $qrBase64 = 'data:image/png;base64,' . base64_encode($imgBinary);
            }
        } else {
            $errorMsg = $loginRes['message'] ?? 'Gagal mengambil QR Code dari GOWA.';
        }
    }
}
?>
<!DOCTYPE html>
<html lang="id">
<head>
    <meta charset="UTF-8">
    <title>Koneksi WhatsApp Gateway</title>
    <?php if (!$isConnected && !$pairCode): ?>
        <!-- Auto-refresh halaman tiap 25 detik karena QR Code GOWA kedaluwarsa tiap ~30 detik -->
        <meta http-equiv="refresh" content="25">
    <?php endif; ?>
</head>
<body style="font-family: sans-serif; max-width: 450px; margin: 40px auto; text-align: center;">

    <h2>Status WhatsApp Gateway</h2>

    <?php if ($isConnected): ?>
        <div style="padding: 16px; background: #e6f4ea; border: 1px solid #34a853; border-radius: 8px;">
            <strong>Terhubung</strong><br>
            Nama: <?= htmlspecialchars($deviceInfo['name'] ?? '-') ?><br>
            Nomor/JID: <?= htmlspecialchars($deviceInfo['device'] ?? '-') ?><br><br>
            <a href="?action=logout" onclick="return confirm('Putuskan koneksi WhatsApp?')"
               style="padding: 8px 14px; background: #d93025; color: #fff; text-decoration: none; border-radius: 4px;">
               Putuskan Perangkat (Logout)
            </a>
        </div>

    <?php else: ?>
        <?php if ($errorMsg): ?>
            <p style="color: #d93025;"><?= htmlspecialchars($errorMsg) ?></p>
        <?php endif; ?>

        <?php if ($pairCode): ?>
            <div style="padding: 16px; background: #f1f3f4; border-radius: 8px;">
                <p>Buka WhatsApp di HP &rarr; <strong>Perangkat Tertaut</strong> &rarr; <strong>Tautkan dengan nomor telepon</strong>, lalu masukkan kode:</p>
                <h1 style="letter-spacing: 4px;"><?= htmlspecialchars($pairCode) ?></h1>
                <a href="wa_connect.php">Kembali ke Mode QR</a>
            </div>
        <?php elseif ($qrBase64): ?>
            <p>Scan QR Code ini dari menu <strong>Perangkat Tertaut</strong> di WhatsApp:</p>
            <img src="<?= $qrBase64 ?>" alt="QR WhatsApp" style="width: 260px; height: 260px; border: 1px solid #ccc;">
            <p style="font-size: 12px; color: #666;">Halaman otomatis memuat ulang QR setiap 25 detik.</p>
        <?php endif; ?>

        <hr style="margin: 24px 0;">

        <form method="POST">
            <label>Atau tautkan pakai nomor HP (tanpa scan QR):</label><br><br>
            <input type="text" name="phone" placeholder="Contoh: 08123456789" required style="padding: 8px;">
            <button type="submit" style="padding: 8px 12px;">Minta Kode</button>
        </form>
    <?php endif; ?>

</body>
</html>
