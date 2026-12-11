<?php
// Samakan timezone PHP dengan server & MySQL (WIB), agar periode tagihan,
// jatuh tempo, dan jam kirim WhatsApp tidak bergeser 7 jam.
date_default_timezone_set('Asia/Jakarta');

// Koneksi PDO ke MySQL
$DB_HOST = 'localhost';
$DB_NAME = 'semut_irf';
$DB_USER = 'semut_irf';
$DB_PASS = 'U+=5^+^/*U;2t-T?';
$DB_PORT = '3306';

try {
    $pdo = new PDO(
        "mysql:host={$DB_HOST};port={$DB_PORT};dbname={$DB_NAME};charset=utf8mb4",
        $DB_USER,
        $DB_PASS,
        [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]
    );
} catch (PDOException $e) {
    http_response_code(500);
    die('Koneksi database gagal: ' . $e->getMessage());
}
