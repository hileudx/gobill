<?php
// Helper fungsi login / cek session & role (Super Admin / Teknisi)
if (session_status() === PHP_SESSION_NONE) {
    session_start();
}

function isLoggedIn(): bool {
    return isset($_SESSION['user_id']);
}

function currentUser(): ?array {
    return $_SESSION['user'] ?? null;
}

function currentRole(): ?string {
    return $_SESSION['user']['role'] ?? null; // 'super_admin' | 'teknisi'
}

function requireLogin(): void {
    if (!isLoggedIn()) {
        header('Location: login.php');
        exit;
    }
}

function requireRole(array $roles): void {
    requireLogin();
    if (!in_array(currentRole(), $roles, true)) {
        http_response_code(403);
        die('Akses ditolak: role tidak diizinkan.');
    }
}

function isSuperAdmin(): bool {
    return currentRole() === 'super_admin';
}

function isTeknisi(): bool {
    return currentRole() === 'teknisi';
}
