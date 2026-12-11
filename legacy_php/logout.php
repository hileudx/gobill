<?php
// Script untuk menghancurkan session (session_destroy)
session_start();
$_SESSION = [];
session_destroy();
header('Location: login.php');
exit;
