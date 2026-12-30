<?php
declare(strict_types=1);

require_once __DIR__ . '/../src/Database.php';
require_once __DIR__ . '/../src/Security.php';
require_once __DIR__ . '/../src/AuthController.php';
require_once __DIR__ . '/../src/ProfileController.php';
require_once __DIR__ . '/../src/CatalogController.php';
require_once __DIR__ . '/../src/StreamController.php';

use KinoVault\AuthController;
use KinoVault\CatalogController;
use KinoVault\ProfileController;
use KinoVault\Security;
use KinoVault\StreamController;

Security::startHardenedSession();
Security::sendSecurityHeaders();

$mediaRoot = dirname(__DIR__) . '/media';
$action = (string)($_GET['action'] ?? 'home');
$userId = $_SESSION['user_id'] ?? null;
$profileId = $_SESSION['active_profile_id'] ?? null;

$wantsJson = static function (): bool {
    $accept = $_SERVER['HTTP_ACCEPT'] ?? '';
    return str_contains($accept, 'application/json');
};

// Backend health probe for Navbar connection monitor
if ($action === 'health' && $_SERVER['REQUEST_METHOD'] === 'GET') {
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode(['ok' => true]);
    exit;
}

// Protected video streaming endpoint
if ($action === 'stream') {
    if (!$userId || !$profileId) {
        http_response_code(401);
        exit('Authentication required');
    }
    StreamController::streamMedia(
        $userId,
        $profileId,
        (string)($_GET['id'] ?? ''),
        (string)($_GET['ticket'] ?? ''),
        $mediaRoot
    );
    exit;
}

// Protected AES-128 HLS key endpoint (basic DRM key delivery pattern)
if ($action === 'drm_key') {
    if (!$userId || !$profileId) {
        http_response_code(401);
        exit('Authentication required');
    }
    StreamController::serveDrmKey(
        $userId,
        $profileId,
        (string)($_GET['id'] ?? ''),
        (string)($_GET['ticket'] ?? '')
    );
    exit;
}

// JSON endpoint for upcoming releases filtered by active profile parental rules
if ($action === 'upcoming' && $_SERVER['REQUEST_METHOD'] === 'GET') {
    header('Content-Type: application/json; charset=utf-8');
    $active = ($userId && $profileId) ? ProfileController::getActiveProfile($userId, $profileId) : null;
    if (!$active) {
        http_response_code(401);
        echo json_encode(['error' => 'Active profile required.']);
        exit;
    }
    $items = CatalogController::getUpcoming($active, $profileId);
    echo json_encode([
        'items' => $items,
        'total_allowed_count' => count($items),
    ]);
    exit;
}

// JSON endpoint for popular titles filtered by active profile parental rules
if ($action === 'popular' && $_SERVER['REQUEST_METHOD'] === 'GET') {
    header('Content-Type: application/json; charset=utf-8');
    $active = ($userId && $profileId) ? ProfileController::getActiveProfile($userId, $profileId) : null;
    if (!$active) {
        http_response_code(401);
        echo json_encode(['error' => 'Active profile required.']);
        exit;
    }
    $items = CatalogController::getPopular($active, $profileId);
    echo json_encode([
        'items' => $items,
        'total_allowed_count' => count($items),
    ]);
    exit;
}

// JSON endpoint for paginated multi-facet catalog browse
if ($action === 'catalog' && $_SERVER['REQUEST_METHOD'] === 'GET') {
    header('Content-Type: application/json; charset=utf-8');
    $active = ($userId && $profileId) ? ProfileController::getActiveProfile($userId, $profileId) : null;
    if (!$active) {
        http_response_code(401);
        echo json_encode(['error' => 'Active profile required.']);
        exit;
    }
    $result = CatalogController::browseWithPagination(
        $active,
        [
            'genre' => (string)($_GET['genre'] ?? 'All Titles'),
            'type' => (string)($_GET['type'] ?? 'all'),
            'country' => (string)($_GET['country'] ?? 'all'),
            'year' => (string)($_GET['year'] ?? 'all'),
            'status' => (string)($_GET['status'] ?? 'all'),
            'sort' => (string)($_GET['sort'] ?? 'featured'),
            'q' => (string)($_GET['q'] ?? ''),
            'page' => (int)($_GET['page'] ?? 1),
            'limit' => (int)($_GET['limit'] ?? 6),
        ],
        $profileId
    );
    $facets = CatalogController::getFacetOptions($active);
    echo json_encode([
        'genres' => array_merge(['All Titles'], $facets['genres']),
        'countries' => $facets['countries'],
        'years' => $facets['years'],
        'items' => $result['items'],
        'total_count' => $result['total_count'],
        'page' => $result['page'],
        'page_size' => $result['page_size'],
        'has_more' => $result['has_more'],
    ]);
    exit;
}

$flashError = '';
$flashSuccess = '';
if (($_GET['published'] ?? '') === '1') {
    $flashSuccess = 'Title and video explanation published to KinoVault catalog.';
} elseif (($_GET['deleted'] ?? '') === '1') {
    $flashSuccess = 'Custom title removed from KinoVault catalog.';
} elseif (($_GET['issue_submitted'] ?? '') === '1') {
    $flashSuccess = 'Issue report submitted to your household admin.';
} elseif (($_GET['issue_updated'] ?? '') === '1') {
    $flashSuccess = 'Issue ticket reply and status updated.';
} elseif (($_GET['parental_updated'] ?? '') === '1') {
    $flashSuccess = 'Parental controls, genre blocks, and daily limits saved.';
} elseif (($_GET['subtitle_saved'] ?? '') === '1') {
    $flashSuccess = 'WebVTT subtitle track saved for playback.';
} elseif (($_GET['subtitle_deleted'] ?? '') === '1') {
    $flashSuccess = 'Custom subtitle track removed; studio default cues restored.';
}

// Serve WebVTT or JSON cues for player <track>
if ($action === 'subtitle_vtt' && $_SERVER['REQUEST_METHOD'] === 'GET') {
    if (!$userId || !$profileId) {
        http_response_code(401);
        exit('Authentication required');
    }
    $active = ProfileController::getActiveProfile($userId, $profileId);
    if (!$active) {
        http_response_code(401);
        exit('Active profile required');
    }
    $mediaId = trim((string)($_GET['id'] ?? ''));
    $code = trim((string)($_GET['code'] ?? 'en-cc'));
    $epId = isset($_GET['episode_id']) && trim((string)$_GET['episode_id']) !== '' ? trim((string)$_GET['episode_id']) : null;
    $res = CatalogController::getSubtitleTrack($userId, $active, $mediaId, $code, $epId);
    if (!$res['ok']) {
        http_response_code((int)$res['status']);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['error' => $res['error'] ?? 'Subtitle error.']);
        exit;
    }
    if ((($_GET['format'] ?? '') === 'json') || $wantsJson()) {
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode($res);
        exit;
    }
    header('Content-Type: text/vtt; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    echo (string)$res['vtt'];
    exit;
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!Security::verifyCsrf($_POST['csrf_token'] ?? null)) {
        http_response_code(403);
        exit('Invalid CSRF token');
    }

    if ($action === 'login') {
        $res = AuthController::login((string)($_POST['email'] ?? ''), (string)($_POST['password'] ?? ''));
        if ($res['ok']) {
            header('Location: /?action=profiles');
            exit;
        }
        $flashError = $res['error'] ?? 'Login failed';
    } elseif ($action === 'register') {
        $res = AuthController::register(
            (string)($_POST['email'] ?? ''),
            (string)($_POST['display_name'] ?? ''),
            (string)($_POST['password'] ?? '')
        );
        if ($res['ok']) {
            header('Location: /?action=home');
            exit;
        }
        $flashError = $res['error'] ?? 'Registration failed';
    } elseif ($action === 'logout') {
        AuthController::logout();
        header('Location: /?action=login');
        exit;
    } elseif ($action === 'select_profile' && $userId) {
        $res = ProfileController::selectProfile(
            $userId,
            (string)($_POST['profile_id'] ?? ''),
            $_POST['pin'] ?? null,
            $_POST['kids_exit_pin'] ?? null
        );
        if ($res['ok']) {
            header('Location: /?action=home');
            exit;
        }
        $flashError = $res['error'] ?? 'Profile lock error';
    } elseif ($action === 'lock_profile' && $userId) {
        $res = ProfileController::lockActiveProfile(
            $userId,
            is_string($profileId) ? $profileId : null,
            $_POST['kids_exit_pin'] ?? ($_POST['pin'] ?? null)
        );
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
        if ($res['ok']) {
            header('Location: /?action=profiles');
            exit;
        }
        $flashError = $res['error'] ?? 'Unable to switch out of Kids profile.';
    } elseif ($action === 'update_profile' && $userId && $profileId) {
        $hasSubPref = array_key_exists('default_subtitle_code', $_POST);
        $autoSkipIntro = array_key_exists('auto_skip_intro', $_POST) ? !empty($_POST['auto_skip_intro']) : null;
        $autoPlayTrailers = array_key_exists('auto_play_trailers', $_POST) ? !empty($_POST['auto_play_trailers']) : null;
        $res = ProfileController::updateBasicInfo(
            $userId,
            $profileId,
            (string)($_POST['name'] ?? ''),
            (string)($_POST['avatar_key'] ?? 'crimson'),
            $_POST['display_name'] ?? null,
            $hasSubPref ? (string)$_POST['default_subtitle_code'] : null,
            $hasSubPref,
            $autoSkipIntro,
            $autoPlayTrailers
        );
        $flashSuccess = $res['ok'] ? 'Profile preferences updated.' : '';
        $flashError = $res['error'] ?? '';
    } elseif ($action === 'update_parental_controls' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $res = ProfileController::updateParentalControls(
            $userId,
            $active,
            trim((string)($_POST['target_profile_id'] ?? '')),
            $_POST
        );
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
        if ($res['ok']) {
            header('Location: /?action=home&parental_updated=1#admin-parental');
            exit;
        }
        $flashError = $res['error'] ?? 'Unable to save parental controls.';
    } elseif ($action === 'record_progress' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $mediaId = trim((string)($_POST['media_id'] ?? ''));
        $epId = isset($_POST['episode_id']) && trim((string)$_POST['episode_id']) !== '' ? trim((string)$_POST['episode_id']) : null;
        $res = ProfileController::recordWatchProgress(
            $userId,
            $active,
            $mediaId,
            (int)($_POST['position_seconds'] ?? 0),
            (int)($_POST['duration_seconds'] ?? 24),
            (int)($_POST['watched_delta_sec'] ?? 0),
            $epId
        );
        header('Content-Type: application/json; charset=utf-8');
        http_response_code((int)$res['status']);
        echo json_encode($res);
        exit;
    } elseif ($action === 'toggle_favorite' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $res = CatalogController::toggleFavorite($active, (string)($_POST['media_id'] ?? ''));
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
        if ($res['ok']) {
            header('Location: /?action=home');
            exit;
        }
        $flashError = $res['error'] ?? 'Unable to update favorite.';
    } elseif ($action === 'toggle_watchlist' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $res = CatalogController::toggleWatchlist($active, (string)($_POST['media_id'] ?? ''));
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
        if ($res['ok']) {
            header('Location: /?action=home');
            exit;
        }
        $flashError = $res['error'] ?? 'Unable to update My List.';
    } elseif ($action === 'admin_create_media' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $res = CatalogController::createMedia(
            $userId,
            $active,
            $_POST,
            is_array($_FILES['video_file'] ?? null) ? $_FILES['video_file'] : [],
            $mediaRoot
        );
        if ($res['ok']) {
            header('Location: /?action=home&published=1');
            exit;
        }
        $flashError = $res['error'] ?? 'Unable to publish title.';
    } elseif ($action === 'admin_update_media' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $res = CatalogController::updateCustomMedia(
            $userId,
            $active,
            (string)($_POST['media_id'] ?? ''),
            $_POST
        );
        if ($res['ok']) {
            header('Location: /?action=home&updated=1#admin-activity');
            exit;
        }
        $flashError = $res['error'] ?? 'Unable to update custom title.';
    } elseif ($action === 'admin_delete_media' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $res = CatalogController::deleteCustomMedia(
            $userId,
            $active,
            (string)($_POST['media_id'] ?? ''),
            $mediaRoot
        );
        if ($res['ok']) {
            header('Location: /?action=home&deleted=1');
            exit;
        }
        $flashError = $res['error'] ?? 'Unable to delete custom title.';
    } elseif ($action === 'submit_issue' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $res = CatalogController::submitUserIssue($userId, $active, $_POST);
        if ($res['ok']) {
            header('Location: /?action=home&issue_submitted=1#support-issues');
            exit;
        }
        $flashError = $res['error'] ?? 'Unable to submit issue report.';
    } elseif ($action === 'admin_resolve_issue' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $res = CatalogController::resolveUserIssue($userId, $active, $_POST);
        if ($res['ok']) {
            header('Location: /?action=home&issue_updated=1#admin-issues');
            exit;
        }
        $flashError = $res['error'] ?? 'Unable to update issue ticket.';
    } elseif ($action === 'create_comment' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $mediaId = trim((string)($_POST['media_id'] ?? ''));
        $res = CatalogController::createComment($userId, $active, $mediaId, (string)($_POST['body'] ?? ''));
        if ($res['ok']) {
            header('Location: /?action=detail&id=' . urlencode($mediaId) . '#title-comments');
            exit;
        }
        $flashError = $res['error'] ?? 'Unable to post comment.';
    } elseif ($action === 'rate_media' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $mediaId = trim((string)($_POST['media_id'] ?? ''));
        $res = CatalogController::setMediaRating($userId, $active, $mediaId, $_POST['rating'] ?? null);
        if ($res['ok']) {
            header('Location: /?action=detail&id=' . urlencode($mediaId) . '#title-comments');
            exit;
        }
        $flashError = $res['error'] ?? 'Unable to save rating.';
    } elseif ($action === 'flag_comment' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $commentId = trim((string)($_POST['comment_id'] ?? ''));
        $mediaId = trim((string)($_POST['media_id'] ?? ''));
        $res = CatalogController::toggleCommentFlag($userId, $active, $commentId);
        if ($res['ok']) {
            header('Location: /?action=detail&id=' . urlencode($mediaId) . '#title-comments');
            exit;
        }
        $flashError = $res['error'] ?? 'Unable to flag comment.';
    } elseif (($action === 'delete_comment' || $action === 'admin_delete_comment') && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $commentId = trim((string)($_POST['comment_id'] ?? ''));
        $res = CatalogController::deleteComment($userId, $active, $commentId, $action === 'admin_delete_comment');
        if ($res['ok']) {
            $redirect = $action === 'admin_delete_comment'
                ? '/?action=home&comment_deleted=1#admin-moderation'
                : '/?action=detail&id=' . urlencode(trim((string)($_POST['media_id'] ?? ''))) . '#title-comments';
            header('Location: ' . $redirect);
            exit;
        }
        $flashError = $res['error'] ?? 'Unable to delete comment.';
    } elseif ($action === 'admin_create_episode' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $mediaId = trim((string)($_POST['media_id'] ?? ''));
        $res = CatalogController::createEpisode($userId, $active, $mediaId, $_POST, $mediaRoot);
        if ($res['ok']) {
            header('Location: /?action=detail&id=' . urlencode($mediaId) . '#episodes');
            exit;
        }
        $flashError = $res['error'] ?? 'Unable to add episode.';
    } elseif ($action === 'admin_delete_episode' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $mediaId = trim((string)($_POST['media_id'] ?? ''));
        $episodeId = trim((string)($_POST['episode_id'] ?? ''));
        $res = CatalogController::deleteEpisode($userId, $active, $mediaId, $episodeId);
        if ($res['ok']) {
            header('Location: /?action=detail&id=' . urlencode($mediaId) . '#episodes');
            exit;
        }
        $flashError = $res['error'] ?? 'Unable to delete episode.';
    } elseif ($action === 'toggle_reminder' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $mediaId = trim((string)($_POST['media_id'] ?? ''));
        $res = CatalogController::toggleReminder($active, $mediaId);
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
        if ($res['ok']) {
            header('Location: /?action=detail&id=' . urlencode($mediaId));
            exit;
        }
        $flashError = $res['error'] ?? 'Unable to update release reminder.';
    } elseif ($action === 'create_collection' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $res = CatalogController::createCollection($userId, $active, $_POST);
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
        $flashError = $res['error'] ?? '';
    } elseif ($action === 'update_collection' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $res = CatalogController::updateCollection($userId, $active, trim((string)($_POST['collection_id'] ?? '')), $_POST);
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
        $flashError = $res['error'] ?? '';
    } elseif ($action === 'toggle_collection_item' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $res = CatalogController::toggleCollectionItem(
            $userId,
            $active,
            trim((string)($_POST['collection_id'] ?? '')),
            trim((string)($_POST['media_id'] ?? ''))
        );
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
        $flashError = $res['error'] ?? '';
    } elseif ($action === 'delete_collection' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $res = CatalogController::deleteCollection($userId, $active, trim((string)($_POST['collection_id'] ?? '')));
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
        $flashError = $res['error'] ?? '';
    } elseif ($action === 'mark_notifications_read' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $res = CatalogController::markNotificationsRead($userId, $active);
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
    } elseif ($action === 'admin_save_chapters' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $mediaId = trim((string)($_POST['media_id'] ?? ''));
        $episodeId = isset($_POST['episode_id']) && trim((string)$_POST['episode_id']) !== '' ? trim((string)$_POST['episode_id']) : null;
        $rawChapters = $_POST['chapters_json'] ?? ($_POST['chapters'] ?? '[]');
        $chapters = is_array($rawChapters) ? $rawChapters : (json_decode((string)$rawChapters, true) ?: []);
        $res = CatalogController::saveChapters($userId, $active, $mediaId, $episodeId, is_array($chapters) ? $chapters : []);
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
        $flashError = $res['error'] ?? '';
    } elseif ($action === 'admin_save_markers' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $mediaId = trim((string)($_POST['media_id'] ?? ''));
        $episodeId = isset($_POST['episode_id']) && trim((string)$_POST['episode_id']) !== '' ? trim((string)$_POST['episode_id']) : null;
        $res = CatalogController::saveMarkers($userId, $active, $mediaId, $episodeId, $_POST);
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
        $flashError = $res['error'] ?? '';
    } elseif ($action === 'admin_bulk_update_media' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $rawIds = $_POST['media_ids_json'] ?? ($_POST['media_ids'] ?? '[]');
        $mediaIds = is_array($rawIds) ? $rawIds : (json_decode((string)$rawIds, true) ?: []);
        $res = CatalogController::bulkUpdateMedia($userId, $active, is_array($mediaIds) ? $mediaIds : [], $_POST);
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
        $flashError = $res['error'] ?? '';
    } elseif ($action === 'create_bookmark' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $epRaw = isset($_POST['episode_id']) && trim((string)$_POST['episode_id']) !== '' ? trim((string)$_POST['episode_id']) : null;
        $res = CatalogController::createBookmark(
            $userId,
            $active,
            trim((string)($_POST['media_id'] ?? '')),
            $epRaw,
            (int)($_POST['position_sec'] ?? 0),
            (string)($_POST['note'] ?? '')
        );
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
        $flashError = $res['error'] ?? '';
    } elseif ($action === 'delete_bookmark' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $res = CatalogController::deleteBookmark($userId, $active, trim((string)($_POST['bookmark_id'] ?? '')));
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
        $flashError = $res['error'] ?? '';
    } elseif ($action === 'clear_history' && $userId && $profileId) {
        ProfileController::clearWatchHistory($profileId, null);
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            echo json_encode(['ok' => true]);
            exit;
        }
        $flashSuccess = 'Watch history cleared.';
    } elseif ($action === 'admin_save_subtitle' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $rawText = (string)($_POST['content'] ?? '');
        if (!empty($_FILES['subtitle_file']['tmp_name']) && is_uploaded_file((string)$_FILES['subtitle_file']['tmp_name'])) {
            $rawText = (string)file_get_contents((string)$_FILES['subtitle_file']['tmp_name']);
        }
        $res = CatalogController::saveSubtitleTrack(
            $userId,
            $active,
            trim((string)($_POST['media_id'] ?? '')),
            trim((string)($_POST['code'] ?? 'en-cc')),
            [
                'label' => $_POST['label'] ?? '',
                'episode_id' => $_POST['episode_id'] ?? null,
                'content' => $rawText,
            ]
        );
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
        if ($res['ok']) {
            header('Location: /?action=home&subtitle_saved=1#admin-subtitles');
            exit;
        }
        $flashError = $res['error'] ?? 'Unable to save subtitle track.';
    } elseif ($action === 'admin_delete_subtitle' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $epRaw = isset($_POST['episode_id']) && trim((string)$_POST['episode_id']) !== '' ? trim((string)$_POST['episode_id']) : null;
        $res = CatalogController::deleteSubtitleTrack(
            $userId,
            $active,
            trim((string)($_POST['media_id'] ?? '')),
            trim((string)($_POST['code'] ?? '')),
            $epRaw
        );
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
        if ($res['ok']) {
            header('Location: /?action=home&subtitle_deleted=1#admin-subtitles');
            exit;
        }
        $flashError = $res['error'] ?? 'Unable to delete subtitle track.';
    } elseif ($action === 'batch_watchlist' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $mediaIds = is_array($_POST['media_ids'] ?? null) ? $_POST['media_ids'] : [];
        $batchAct = (string)($_POST['batch_action'] ?? 'add');
        $res = CatalogController::batchWatchlist($active, $mediaIds, $batchAct);
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
        if ($res['ok']) {
            $flashSuccess = 'Updated My List for selected titles (' . (int)$res['count'] . ' changed).';
        } else {
            $flashError = $res['error'] ?? 'Batch watchlist update failed.';
        }
    } elseif ($action === 'batch_collection' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $mediaIds = is_array($_POST['media_ids'] ?? null) ? $_POST['media_ids'] : [];
        $colId = trim((string)($_POST['collection_id'] ?? ''));
        $res = CatalogController::batchCollectionItems($userId, $active, $colId, $mediaIds, (string)($_POST['batch_action'] ?? 'add'));
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
        if ($res['ok']) {
            $flashSuccess = 'Added selected titles to collection.';
        } else {
            $flashError = $res['error'] ?? 'Batch collection update failed.';
        }
    } elseif ($action === 'watch_party_create' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $res = CatalogController::createWatchParty(
            $userId,
            $active,
            trim((string)($_POST['media_id'] ?? '')),
            isset($_POST['episode_id']) && trim((string)$_POST['episode_id']) !== '' ? trim((string)$_POST['episode_id']) : null,
            (float)($_POST['position_sec'] ?? 0),
            !empty($_POST['host_only_control'])
        );
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
        if ($res['ok']) {
            header('Location: /?action=watch&id=' . urlencode((string)$res['room']['media_id']) . '&party=' . urlencode((string)$res['room']['code']));
            exit;
        }
        $flashError = $res['error'] ?? 'Unable to create Watch Party.';
    } elseif ($action === 'watch_party_sync' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $res = CatalogController::syncWatchPartyRoom($userId, $active, trim((string)($_POST['code'] ?? '')), $_POST);
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
        $flashError = $res['error'] ?? '';
    } elseif ($action === 'watch_party_react' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $res = CatalogController::sendWatchPartyReaction(
            $userId,
            $active,
            trim((string)($_POST['code'] ?? '')),
            (string)($_POST['emoji'] ?? '🍿'),
            (string)($_POST['message'] ?? '')
        );
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
        $flashError = $res['error'] ?? '';
    } elseif ($action === 'watch_party_end' && $userId && $profileId) {
        $active = ProfileController::getActiveProfile($userId, $profileId);
        if (!$active) {
            http_response_code(401);
            exit('Active profile required');
        }
        $res = CatalogController::endWatchPartyRoom($userId, $active, trim((string)($_POST['code'] ?? '')));
        if ($wantsJson()) {
            header('Content-Type: application/json; charset=utf-8');
            http_response_code((int)$res['status']);
            echo json_encode($res);
            exit;
        }
        if ($res['ok']) {
            header('Location: /?action=home#watch-party');
            exit;
        }
        $flashError = $res['error'] ?? 'Unable to end Watch Party.';
    }
}

$activeProfile = ($userId && $profileId) ? ProfileController::getActiveProfile($userId, $profileId) : null;
$genre = (string)($_GET['genre'] ?? 'All Titles');
$mediaType = (string)($_GET['type'] ?? 'all');
$countryFilter = (string)($_GET['country'] ?? 'all');
$yearFilter = (string)($_GET['year'] ?? 'all');
$statusFilter = (string)($_GET['status'] ?? 'all');
$sortFilter = (string)($_GET['sort'] ?? 'featured');
$searchQuery = (string)($_GET['q'] ?? '');
$browsePage = max(1, (int)($_GET['page'] ?? 1));
$browseLimit = max(6, min(48, (int)($_GET['limit'] ?? 6)));

$isBrowseMode = $action === 'browse'
    || trim($searchQuery) !== ''
    || $mediaType !== 'all'
    || ($genre !== '' && $genre !== 'All Titles')
    || ($countryFilter !== '' && $countryFilter !== 'all')
    || ($yearFilter !== '' && $yearFilter !== 'all')
    || ($statusFilter !== '' && $statusFilter !== 'all')
    || ($sortFilter !== '' && $sortFilter !== 'featured');

$facets = $activeProfile ? CatalogController::getFacetOptions($activeProfile) : ['countries' => [], 'years' => [], 'genres' => []];
$browseResult = $activeProfile
    ? ($isBrowseMode
        ? CatalogController::browseWithPagination(
            $activeProfile,
            [
                'genre' => $genre,
                'type' => $mediaType,
                'country' => $countryFilter,
                'year' => $yearFilter,
                'status' => $statusFilter,
                'sort' => $sortFilter,
                'q' => $searchQuery,
                'page' => $browsePage,
                'limit' => $browseLimit,
            ],
            $profileId
        )
        : [
            'items' => CatalogController::searchAndBrowse($activeProfile, 'All Titles', 'all', '', $profileId),
            'total_count' => 0,
            'page' => 1,
            'page_size' => 60,
            'has_more' => false,
        ])
    : ['items' => [], 'total_count' => 0, 'page' => 1, 'page_size' => 6, 'has_more' => false];

$catalog = $browseResult['items'];
$popular = ($activeProfile && !$isBrowseMode)
    ? CatalogController::getPopular($activeProfile, $profileId)
    : [];
$trending = ($activeProfile && !$isBrowseMode)
    ? CatalogController::getTrending($activeProfile, $profileId)
    : [];
$recentlyAdded = ($activeProfile && !$isBrowseMode)
    ? CatalogController::getRecentlyAdded($activeProfile, $profileId)
    : [];
$spotlight4k = ($activeProfile && !$isBrowseMode)
    ? CatalogController::get4kHdrSpotlight($activeProfile, $profileId)
    : [];
$upcoming = ($activeProfile && !$isBrowseMode)
    ? CatalogController::getUpcoming($activeProfile, $profileId)
    : [];
$watchParties = ($userId && $activeProfile)
    ? CatalogController::listWatchParties($userId, $activeProfile)
    : [];
$partyCodeParam = preg_replace('/[^A-Z0-9]/', '', strtoupper(trim((string)($_GET['party'] ?? '')))) ?: '';
$activeWatchParty = null;
if ($userId && $activeProfile && $partyCodeParam !== '') {
    $wpLookup = CatalogController::getWatchPartyRoom($userId, $activeProfile, $partyCodeParam);
    if ($wpLookup['ok']) {
        $activeWatchParty = $wpLookup['room'];
        if ($action === 'home') {
            $action = 'watch';
            $_GET['id'] = $activeWatchParty['media_id'];
        }
    } else {
        $flashError = $wpLookup['error'] ?? 'Watch Party room unavailable.';
    }
}

$detailItem = null;
if ($activeProfile && $action === 'detail' && !empty($_GET['id'])) {
    $candidate = CatalogController::findById((string)$_GET['id'], $profileId);
    if ($candidate && !ProfileController::isMediaBlockedForProfile($activeProfile, $candidate)) {
        $detailItem = $candidate;
    } else {
        $flashError = 'Title unavailable or restricted for this profile.';
    }
}

$watchItem = null;
$streamTicket = null;
$watchTracks = ['audio_tracks' => [], 'subtitle_tracks' => []];
$selectedAudio = (string)($_GET['audio'] ?? '');
$selectedSubtitle = (string)($_GET['sub'] ?? 'off');
if ($activeProfile && $action === 'watch' && !empty($_GET['id'])) {
    $ticketRes = StreamController::issueTicket($userId, $profileId, (string)$_GET['id']);
    if ($ticketRes['ok']) {
        $streamTicket = $ticketRes;
        $watchItem = CatalogController::findById((string)$_GET['id'], $profileId);
        if ($watchItem) {
            $watchTracks = CatalogController::resolveMediaTracks($watchItem);
            $validAudioCodes = array_column($watchTracks['audio_tracks'], 'code');
            if ($selectedAudio === '' || !in_array($selectedAudio, $validAudioCodes, true)) {
                $selectedAudio = (string)($validAudioCodes[0] ?? 'en');
            }
            $validSubCodes = array_column($watchTracks['subtitle_tracks'], 'code');
            if ($selectedSubtitle !== 'off' && !in_array($selectedSubtitle, $validSubCodes, true)) {
                $selectedSubtitle = 'off';
            }
        }
    } else {
        $flashError = $ticketRes['error'] ?? 'Unable to play title.';
    }
}

$isPrimaryAdminProfile = $userId && $activeProfile
    && (int)$activeProfile['is_primary'] === 1
    && (int)$activeProfile['is_kids'] === 0;
$issueStatusFilter = (string)($_GET['issue_status'] ?? 'all');
$userIssues = ($userId && $activeProfile)
    ? CatalogController::listUserIssues($userId, $activeProfile, $issueStatusFilter)
    : [];
$openIssuesCount = 0;
$inProgressIssuesCount = 0;
$totalIssuesCount = 0;
if ($isPrimaryAdminProfile) {
    $allAdminIssues = ($issueStatusFilter === 'all')
        ? $userIssues
        : CatalogController::listUserIssues($userId, $activeProfile, 'all');
    $totalIssuesCount = count($allAdminIssues);
    foreach ($allAdminIssues as $adminIssueRow) {
        $st = (string)($adminIssueRow['status'] ?? '');
        if ($st === 'open') {
            $openIssuesCount++;
        } elseif ($st === 'in_progress') {
            $inProgressIssuesCount++;
        }
    }
}

if ($action === 'issues' && $_SERVER['REQUEST_METHOD'] === 'GET' && $wantsJson()) {
    header('Content-Type: application/json; charset=utf-8');
    if (!$userId || !$activeProfile) {
        http_response_code(401);
        echo json_encode(['error' => 'Active profile required.']);
        exit;
    }
    echo json_encode([
        'issues' => $userIssues,
        'counts' => $isPrimaryAdminProfile ? [
            'open' => $openIssuesCount,
            'in_progress' => $inProgressIssuesCount,
            'total' => $totalIssuesCount,
        ] : null,
    ]);
    exit;
}

$activityActionFilter = (string)($_GET['activity_action'] ?? 'all');
$activitySearch = trim((string)($_GET['activity_q'] ?? ''));
$mediaActivityResult = $isPrimaryAdminProfile
    ? CatalogController::listMediaActivity($userId, $activeProfile, $activityActionFilter, $activitySearch)
    : [
        'ok' => false,
        'entries' => [],
        'counts' => ['all' => 0, 'added' => 0, 'updated' => 0, 'deleted' => 0, 'image_changed' => 0, 'video_uploaded' => 0, 'comment_deleted' => 0],
    ];

$moderationFilter = (string)($_GET['mod_filter'] ?? 'all');
$moderationSearch = trim((string)($_GET['mod_q'] ?? ''));
$adminCommentsResult = $isPrimaryAdminProfile
    ? CatalogController::listAdminComments($userId, $activeProfile, $moderationFilter, $moderationSearch)
    : ['ok' => false, 'comments' => [], 'counts' => ['all' => 0, 'flagged' => 0]];

if ($action === 'activity' && $_SERVER['REQUEST_METHOD'] === 'GET' && $wantsJson()) {
    header('Content-Type: application/json; charset=utf-8');
    if (!$userId || !$activeProfile) {
        http_response_code(401);
        echo json_encode(['error' => 'Active profile required.']);
        exit;
    }
    if (!$isPrimaryAdminProfile) {
        http_response_code(403);
        echo json_encode(['error' => 'Primary household admin profile required.']);
        exit;
    }
    echo json_encode([
        'entries' => $mediaActivityResult['entries'],
        'counts' => $mediaActivityResult['counts'],
    ]);
    exit;
}

if ($action === 'admin_comments' && $_SERVER['REQUEST_METHOD'] === 'GET' && $wantsJson()) {
    header('Content-Type: application/json; charset=utf-8');
    if (!$userId || !$activeProfile) {
        http_response_code(401);
        echo json_encode(['error' => 'Active profile required.']);
        exit;
    }
    if (!$isPrimaryAdminProfile) {
        http_response_code(403);
        echo json_encode(['error' => 'Primary household admin profile required.']);
        exit;
    }
    echo json_encode([
        'comments' => $adminCommentsResult['comments'],
        'counts' => $adminCommentsResult['counts'],
    ]);
    exit;
}

if ($action === 'comments' && $_SERVER['REQUEST_METHOD'] === 'GET' && $wantsJson()) {
    header('Content-Type: application/json; charset=utf-8');
    if (!$userId || !$activeProfile) {
        http_response_code(401);
        echo json_encode(['error' => 'Active profile required.']);
        exit;
    }
    $mediaId = trim((string)($_GET['id'] ?? ''));
    $res = CatalogController::listCommentsForMedia($userId, $activeProfile, $mediaId);
    http_response_code((int)$res['status']);
    echo json_encode($res);
    exit;
}

if ($action === 'episodes' && $_SERVER['REQUEST_METHOD'] === 'GET' && $wantsJson()) {
    header('Content-Type: application/json; charset=utf-8');
    if (!$userId || !$activeProfile) {
        http_response_code(401);
        echo json_encode(['error' => 'Active profile required.']);
        exit;
    }
    $mediaId = trim((string)($_GET['id'] ?? ''));
    $res = CatalogController::listEpisodesForMedia($activeProfile, $mediaId);
    http_response_code((int)$res['status']);
    echo json_encode($res);
    exit;
}

if ($action === 'admin_analytics' && $_SERVER['REQUEST_METHOD'] === 'GET' && $wantsJson()) {
    header('Content-Type: application/json; charset=utf-8');
    if (!$userId || !$activeProfile) {
        http_response_code(401);
        echo json_encode(['error' => 'Active profile required.']);
        exit;
    }
    $res = CatalogController::getAdminAnalytics($userId, $activeProfile);
    http_response_code((int)$res['status']);
    echo json_encode($res);
    exit;
}

if ($action === 'chapters' && $_SERVER['REQUEST_METHOD'] === 'GET' && $wantsJson()) {
    header('Content-Type: application/json; charset=utf-8');
    if (!$userId || !$activeProfile) {
        http_response_code(401);
        echo json_encode(['error' => 'Active profile required.']);
        exit;
    }
    $mediaId = trim((string)($_GET['id'] ?? ''));
    $episodeId = isset($_GET['episode_id']) && trim((string)$_GET['episode_id']) !== ''
        ? trim((string)$_GET['episode_id'])
        : null;
    $res = CatalogController::getChaptersForMedia($activeProfile, $mediaId, $episodeId);
    http_response_code((int)$res['status']);
    echo json_encode($res);
    exit;
}

if ($action === 'admin_chapters' && $_SERVER['REQUEST_METHOD'] === 'GET' && $wantsJson()) {
    header('Content-Type: application/json; charset=utf-8');
    if (!$userId || !$activeProfile) {
        http_response_code(401);
        echo json_encode(['error' => 'Active profile required.']);
        exit;
    }
    $mediaId = trim((string)($_GET['id'] ?? ''));
    $episodeId = isset($_GET['episode_id']) && trim((string)$_GET['episode_id']) !== ''
        ? trim((string)$_GET['episode_id'])
        : null;
    $res = CatalogController::getAdminChapters($activeProfile, $mediaId, $episodeId);
    http_response_code((int)$res['status']);
    echo json_encode($res);
    exit;
}

if ($action === 'recommendations' && $_SERVER['REQUEST_METHOD'] === 'GET' && $wantsJson()) {
    header('Content-Type: application/json; charset=utf-8');
    if (!$userId || !$activeProfile) {
        http_response_code(401);
        echo json_encode(['error' => 'Active profile required.']);
        exit;
    }
    $res = CatalogController::getRecommendations($userId, $activeProfile);
    http_response_code((int)$res['status']);
    echo json_encode($res);
    exit;
}

if ($action === 'reminders' && $_SERVER['REQUEST_METHOD'] === 'GET' && $wantsJson()) {
    header('Content-Type: application/json; charset=utf-8');
    if (!$userId || !$activeProfile) {
        http_response_code(401);
        echo json_encode(['error' => 'Active profile required.']);
        exit;
    }
    echo json_encode(['media_ids' => CatalogController::listReminders($activeProfile)]);
    exit;
}

if ($action === 'collections' && $_SERVER['REQUEST_METHOD'] === 'GET' && $wantsJson()) {
    header('Content-Type: application/json; charset=utf-8');
    if (!$userId || !$activeProfile) {
        http_response_code(401);
        echo json_encode(['error' => 'Active profile required.']);
        exit;
    }
    echo json_encode(['collections' => CatalogController::listCollections($userId, $activeProfile)]);
    exit;
}

if ($action === 'watch_parties' && $_SERVER['REQUEST_METHOD'] === 'GET' && $wantsJson()) {
    header('Content-Type: application/json; charset=utf-8');
    if (!$userId || !$activeProfile) {
        http_response_code(401);
        echo json_encode(['error' => 'Active profile required.']);
        exit;
    }
    echo json_encode(['rooms' => CatalogController::listWatchParties($userId, $activeProfile)]);
    exit;
}

if ($action === 'watch_party' && $_SERVER['REQUEST_METHOD'] === 'GET' && $wantsJson()) {
    header('Content-Type: application/json; charset=utf-8');
    if (!$userId || !$activeProfile) {
        http_response_code(401);
        echo json_encode(['error' => 'Active profile required.']);
        exit;
    }
    $res = CatalogController::getWatchPartyRoom($userId, $activeProfile, (string)($_GET['code'] ?? ''));
    http_response_code((int)$res['status']);
    echo json_encode($res);
    exit;
}

if ($action === 'notifications' && $_SERVER['REQUEST_METHOD'] === 'GET' && $wantsJson()) {
    header('Content-Type: application/json; charset=utf-8');
    if (!$userId || !$activeProfile) {
        http_response_code(401);
        echo json_encode(['error' => 'Active profile required.']);
        exit;
    }
    echo json_encode(CatalogController::listNotifications($userId, $activeProfile));
    exit;
}

if ($action === 'bookmarks' && $_SERVER['REQUEST_METHOD'] === 'GET' && $wantsJson()) {
    header('Content-Type: application/json; charset=utf-8');
    if (!$userId || !$activeProfile) {
        http_response_code(401);
        echo json_encode(['error' => 'Active profile required.']);
        exit;
    }
    $bmMediaId = isset($_GET['media_id']) && trim((string)$_GET['media_id']) !== '' ? trim((string)$_GET['media_id']) : null;
    $bmEpisodeId = array_key_exists('episode_id', $_GET) ? trim((string)$_GET['episode_id']) : null;
    echo json_encode(['bookmarks' => CatalogController::listBookmarks($userId, $activeProfile, $bmMediaId, $bmEpisodeId)]);
    exit;
}

if ($action === 'profile_stats' && $_SERVER['REQUEST_METHOD'] === 'GET' && $wantsJson()) {
    header('Content-Type: application/json; charset=utf-8');
    if (!$userId || !$activeProfile) {
        http_response_code(401);
        echo json_encode(['error' => 'Active profile required.']);
        exit;
    }
    echo json_encode(ProfileController::getProfileStats($userId, $activeProfile));
    exit;
}

if ($action === 'movie_night' && $_SERVER['REQUEST_METHOD'] === 'GET' && $wantsJson()) {
    header('Content-Type: application/json; charset=utf-8');
    if (!$userId || !$activeProfile) {
        http_response_code(401);
        echo json_encode(['error' => 'Active profile required.']);
        exit;
    }
    $rawPids = (string)($_GET['profile_ids'] ?? '');
    $pids = array_values(array_filter(array_map('trim', explode(',', $rawPids))));
    $res = CatalogController::findMovieNightMatches($userId, $activeProfile, $pids);
    http_response_code((int)$res['status']);
    echo json_encode($res);
    exit;
}

if ($action === 'admin_subtitles' && $_SERVER['REQUEST_METHOD'] === 'GET' && $wantsJson()) {
    header('Content-Type: application/json; charset=utf-8');
    if (!$userId || !$activeProfile) {
        http_response_code(401);
        echo json_encode(['error' => 'Active profile required.']);
        exit;
    }
    $epId = isset($_GET['episode_id']) && trim((string)$_GET['episode_id']) !== '' ? trim((string)$_GET['episode_id']) : null;
    $res = CatalogController::listAdminSubtitles($userId, $activeProfile, trim((string)($_GET['id'] ?? '')), $epId);
    http_response_code((int)$res['status']);
    echo json_encode($res);
    exit;
}

if ($action === 'admin_export' && $_SERVER['REQUEST_METHOD'] === 'GET') {
    if (!$userId || !$activeProfile) {
        http_response_code(401);
        exit('Active profile required.');
    }
    $res = CatalogController::exportAdminDataset(
        $userId,
        $activeProfile,
        (string)($_GET['dataset'] ?? 'catalog'),
        (string)($_GET['format'] ?? 'csv')
    );
    if (!$res['ok']) {
        http_response_code((int)$res['status']);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['error' => $res['error'] ?? 'Export failed.']);
        exit;
    }
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: no-store');
    header('Content-Type: ' . $res['content_type']);
    header('Content-Disposition: attachment; filename="' . $res['filename'] . '"');
    echo $res['body'];
    exit;
}

$csrf = Security::e(Security::csrfToken());

$buildBrowseUrl = static function (array $overrides = []) use (
    $genre,
    $mediaType,
    $countryFilter,
    $yearFilter,
    $statusFilter,
    $sortFilter,
    $searchQuery,
    $browsePage,
    $browseLimit
): string {
    $params = array_merge([
        'action' => 'browse',
        'type' => $mediaType,
        'genre' => $genre,
        'country' => $countryFilter,
        'year' => $yearFilter,
        'status' => $statusFilter,
        'sort' => $sortFilter,
        'q' => $searchQuery,
        'page' => $browsePage,
        'limit' => $browseLimit,
    ], $overrides);
    $clean = array_filter(
        $params,
        static fn($v, $k): bool => $v !== '' && $v !== null && !($k === 'type' && $v === 'all') && !($k === 'genre' && $v === 'All Titles') && !($k === 'country' && $v === 'all') && !($k === 'year' && $v === 'all') && !($k === 'status' && $v === 'all') && !($k === 'sort' && $v === 'featured'),
        ARRAY_FILTER_USE_BOTH
    );
    return '/?' . http_build_query($clean);
};

$renderCard = static function (array $item, array $profile, string $csrfToken, bool $browseCard = false): void {
    if (ProfileController::isMediaBlockedForProfile($profile, $item)) {
        return;
    }
    $displayRating = Security::displayAgeRating((string)$item['maturity_rating'], (string)$item['media_type']);
    $ratingClass = match ((string)$item['maturity_rating']) {
        'G' => 'rating-g',
        'PG' => 'rating-pg',
        'PG-13' => 'rating-pg13',
        default => 'rating-r',
    };
    $isUpcoming = !empty($item['is_upcoming']);
    $isFavorite = !empty($item['is_favorite']);
    $inWatchlist = !empty($item['in_watchlist']);
    $isCustom = !empty($item['is_custom']);
    $isAdmin = (int)($profile['is_primary'] ?? 0) === 1 && (int)($profile['is_kids'] ?? 0) === 0;
    $releaseLabel = !empty($item['release_date_label']) ? (string)$item['release_date_label'] : 'Soon';
    $explanation = trim((string)($item['explanation'] ?? ''));
    $rawStatus = (string)($item['release_status'] ?? '');
    $statusLabel = match ($rawStatus) {
        'new_season' => 'New Season',
        'new_episode' => 'New Episode',
        'announcement' => 'Announcement',
        'live' => 'Live',
        default => '',
    };
    ?>
    <article
      class="card"
      data-media-id="<?= Security::e((string)$item['id']) ?>"
      data-upcoming="<?= $isUpcoming ? '1' : '0' ?>"
      data-watch-url="/?action=watch&amp;id=<?= urlencode((string)$item['id']) ?>"
      data-detail-url="/?action=detail&amp;id=<?= urlencode((string)$item['id']) ?>"
    >
      <div class="card-media">
        <?php if (!empty($item['backdrop_url'])): ?>
          <img src="<?= Security::e((string)$item['backdrop_url']) ?>" alt="<?= Security::e((string)$item['title']) ?>" loading="lazy" />
        <?php endif; ?>
        <?php if (!$isUpcoming): ?>
          <a class="card-center-play" href="/?action=watch&amp;id=<?= urlencode((string)$item['id']) ?>" aria-label="Play <?= Security::e((string)$item['title']) ?>">&#9654;</a>
        <?php else: ?>
          <a class="card-center-play" href="/?action=detail&amp;id=<?= urlencode((string)$item['id']) ?>" aria-label="Details for <?= Security::e((string)$item['title']) ?>">i</a>
        <?php endif; ?>
        <div class="card-overlay-top">
          <div style="display:flex;gap:6px;align-items:center;">
            <?php if ($browseCard): ?>
              <label style="display:inline-flex;align-items:center;gap:4px;background:rgba(11,13,18,0.82);padding:3px 6px;border-radius:6px;font-size:11px;color:#F5F5F7;cursor:pointer;" title="Select for batch action">
                <input type="checkbox" class="kv-batch-check" value="<?= Security::e((string)$item['id']) ?>" style="margin:0;" />
              </label>
            <?php endif; ?>
            <?php if ($isUpcoming): ?>
              <span class="badge-upcoming">Coming <?= Security::e($releaseLabel) ?></span>
            <?php elseif (!empty($item['trending_rank'])): ?>
              <span class="badge-rank">#<?= (int)$item['trending_rank'] ?></span>
            <?php endif; ?>
            <?php if ($isCustom): ?>
              <span class="badge-custom">Studio</span>
            <?php endif; ?>
          </div>
          <div style="display:flex;gap:6px;align-items:center;">
            <a class="info-btn" href="/?action=detail&amp;id=<?= urlencode((string)$item['id']) ?>" title="Title details &amp; video explanation" aria-label="Details for <?= Security::e((string)$item['title']) ?>">i</a>
            <span class="badge-rating <?= $ratingClass ?>"><?= Security::e($displayRating) ?></span>
            <form method="post" action="/?action=toggle_favorite" style="margin:0;">
              <input type="hidden" name="csrf_token" value="<?= $csrfToken ?>" />
              <input type="hidden" name="media_id" value="<?= Security::e((string)$item['id']) ?>" />
              <button
                type="submit"
                class="fav-btn <?= $isFavorite ? 'is-fav' : '' ?>"
                aria-label="<?= $isFavorite ? 'Remove from Favorites' : 'Add to Favorites' ?>"
                title="<?= $isFavorite ? 'Remove from Favorites' : 'Favorite' ?>"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="<?= $isFavorite ? 'currentColor' : 'none' ?>" stroke="currentColor" stroke-width="2" aria-hidden="true">
                  <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path>
                </svg>
              </button>
            </form>
          </div>
        </div>
        <?php if ($statusLabel !== ''): ?>
          <span class="badge-status"><?= Security::e($statusLabel) ?></span>
        <?php endif; ?>
      </div>
      <div class="card-body">
        <h3><a href="/?action=detail&amp;id=<?= urlencode((string)$item['id']) ?>" style="color:inherit;text-decoration:none;"><?= Security::e((string)$item['title']) ?></a></h3>
        <p class="card-meta">
          <?= Security::e((string)$item['release_year']) ?>
          <?php if (!empty($item['country'])): ?>
            &middot; <?= Security::e((string)$item['country']) ?>
          <?php endif; ?>
          &middot; <?= Security::e($item['media_type'] === 'show' ? 'Series' : 'Film') ?>
          &middot; <?= Security::e((string)$item['duration_label']) ?>
        </p>
        <p class="card-tagline"><?= Security::e((string)$item['tagline']) ?></p>
        <?php if ($explanation !== ''): ?>
          <p class="card-explanation">
            <strong>Notes:</strong> <?= Security::e(mb_strlen($explanation) > 110 ? mb_substr($explanation, 0, 107) . '...' : $explanation) ?>
          </p>
        <?php endif; ?>
        <div class="card-actions">
          <?php if ($isUpcoming): ?>
            <a class="btn btn-muted" href="/?action=detail&amp;id=<?= urlencode((string)$item['id']) ?>">Coming <?= Security::e($releaseLabel) ?></a>
          <?php else: ?>
            <a class="btn" href="/?action=watch&amp;id=<?= urlencode((string)$item['id']) ?>">Watch Now</a>
          <?php endif; ?>
          <form method="post" action="/?action=toggle_watchlist" style="margin:0;">
            <input type="hidden" name="csrf_token" value="<?= $csrfToken ?>" />
            <input type="hidden" name="media_id" value="<?= Security::e((string)$item['id']) ?>" />
            <button type="submit" class="btn btn-secondary watchlist-btn">
              <?php if ($isUpcoming): ?>
                <?= $inWatchlist ? 'Reminder Set' : 'Remind Me' ?>
              <?php else: ?>
                <?= $inWatchlist ? 'In My List' : '+ My List' ?>
              <?php endif; ?>
            </button>
          </form>
          <?php if ($isAdmin && $isCustom): ?>
            <details style="width:100%;margin-top:4px;">
              <summary class="btn btn-secondary" style="display:inline-flex;list-style:none;cursor:pointer;">Edit Metadata &amp; Cover</summary>
              <form method="post" action="/?action=admin_update_media" style="display:flex;flex-direction:column;gap:8px;margin-top:8px;padding:10px;border-radius:8px;background:#0B0D12;border:1px solid rgba(255,255,255,0.1);">
                <input type="hidden" name="csrf_token" value="<?= $csrfToken ?>" />
                <input type="hidden" name="media_id" value="<?= Security::e((string)$item['id']) ?>" />
                <input type="text" name="title" required minlength="2" maxlength="180" value="<?= Security::e((string)$item['title']) ?>" aria-label="Title" placeholder="Title" />
                <input type="text" name="director" maxlength="120" value="<?= Security::e((string)($item['director'] ?? 'In-House Studio')) ?>" aria-label="Director" placeholder="Director" />
                <select name="maturity_rating" aria-label="Maturity rating">
                  <?php foreach (['G', 'PG', 'PG-13', 'R'] as $rOpt): ?>
                    <option value="<?= $rOpt ?>" <?= ((string)$item['maturity_rating']) === $rOpt ? 'selected' : '' ?>><?= $rOpt ?></option>
                  <?php endforeach; ?>
                </select>
                <input type="text" name="backdrop_url" maxlength="512" value="<?= Security::e((string)$item['backdrop_url']) ?>" aria-label="Cover Image URL" placeholder="https://... or /assets/..." />
                <button type="submit" class="btn">Save Changes</button>
              </form>
            </details>
            <form method="post" action="/?action=admin_delete_media" style="margin:0;">
              <input type="hidden" name="csrf_token" value="<?= $csrfToken ?>" />
              <input type="hidden" name="media_id" value="<?= Security::e((string)$item['id']) ?>" />
              <button type="submit" class="btn btn-danger">Delete</button>
            </form>
          <?php endif; ?>
        </div>
      </div>
    </article>
    <?php
};
?>
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>KinoVault — PHP Home Cinema</title>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #08090B; color: #F5F5F7; }
    .container { max-width: 1320px; margin: 0 auto; padding: 24px; }
    .nav { display: flex; align-items: center; justify-content: space-between; gap: 16px; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 16px; margin-bottom: 24px; flex-wrap: wrap; }
    .nav-links { display: flex; align-items: center; gap: 18px; }
    .mega-item { position: relative; }
    .mega-trigger { color: #D1D5DB; text-decoration: none; font-size: 14px; font-weight: 600; padding: 6px 2px; display: inline-flex; align-items: center; gap: 4px; border-bottom: 2px solid transparent; }
    .mega-trigger:hover, .mega-trigger.is-active { color: #FFFFFF; border-bottom-color: #E50914; }
    .mega-panel { display: none; position: absolute; top: 100%; left: 0; min-width: 420px; background: #12141A; border: 1px solid rgba(255,255,255,0.14); border-radius: 12px; padding: 16px; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; z-index: 50; box-shadow: 0 18px 40px rgba(0,0,0,0.65); }
    .mega-item:hover .mega-panel, .mega-item:focus-within .mega-panel { display: grid; }
    .mega-col h4 { margin: 0 0 8px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #9CA3AF; }
    .mega-col a { display: block; padding: 5px 8px; border-radius: 6px; color: #E5E7EB; text-decoration: none; font-size: 13px; }
    .mega-col a:hover { background: rgba(255,255,255,0.06); color: #fff; }
    .section-title { font-size: 20px; font-weight: 700; margin: 28px 0 14px; display: flex; align-items: center; gap: 10px; }
    .section-pill { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; padding: 2px 8px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.16); color: #9CA3AF; }
    .filter-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 14px; background: #12141A; border: 1px solid rgba(255,255,255,0.1); border-radius: 12px; margin-bottom: 24px; }
    .btn { background: #E50914; color: #fff; border: 0; padding: 8px 14px; border-radius: 8px; cursor: pointer; font-weight: 600; font-size: 13px; text-decoration: none; display: inline-flex; align-items: center; gap: 6px; }
    .btn-secondary { background: #1D2029; color: #F5F5F7; border: 1px solid rgba(255,255,255,0.14); }
    .btn-muted { background: #161820; color: #D8B4FE; border: 1px solid rgba(168,85,247,0.35); }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 20px; }
    .grid-browse { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 24px; }
    @media (max-width: 960px) { .grid-browse { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    @media (max-width: 640px) { .grid-browse { grid-template-columns: 1fr; } }
    .card { background: #12141A; border: 1px solid rgba(255,255,255,0.1); border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; transition: transform 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease; }
    .card.is-kbd-selected { border-color: #E50914; box-shadow: 0 0 0 2px #08090B, 0 0 0 4px #FFFFFF, 0 18px 36px rgba(0,0,0,0.72); transform: scale(1.02); }
    .card.is-kbd-selected .card-body h3 { color: #FFFFFF; font-weight: 700; text-decoration: underline; text-decoration-color: #E50914; text-decoration-thickness: 2px; text-underline-offset: 4px; }
    .card.is-kbd-selected .card-meta { color: #D1D5DB; }
    @media (forced-colors: active) { .card.is-kbd-selected { outline: 3px solid Highlight; outline-offset: 2px; } }
    .card-media { position: relative; aspect-ratio: 16 / 9; background: #1A1D24; overflow: hidden; }
    .card-media img { width: 100%; height: 100%; object-fit: cover; display: block; transition: opacity 0.2s; }
    .card:hover .card-media img, .card.is-kbd-selected .card-media img { opacity: 0.78; }
    .card-center-play { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: 44px; height: 44px; border-radius: 999px; background: #E50914; color: #fff; display: flex; align-items: center; justify-content: center; text-decoration: none; font-weight: 700; opacity: 0; transition: opacity 0.15s; box-shadow: 0 8px 24px rgba(0,0,0,0.5); }
    .card:hover .card-center-play, .card.is-kbd-selected .card-center-play, .card-center-play:focus { opacity: 1; }
    .shortcut-hint-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 12px; margin-bottom: 18px; border-radius: 10px; background: #12141A; border: 1px solid rgba(255,255,255,0.08); font-size: 12px; color: #9CA3AF; }
    .shortcut-hint-bar kbd { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 11px; color: #F5F5F7; background: #08090B; border: 1px solid rgba(255,255,255,0.16); border-radius: 4px; padding: 1px 6px; margin-right: 4px; }
    .card-overlay-top { position: absolute; inset: 10px 10px auto 10px; display: flex; justify-content: space-between; align-items: center; pointer-events: none; }
    .card-overlay-top > * { pointer-events: auto; }
    .badge-status { position: absolute; bottom: 10px; right: 10px; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; padding: 3px 8px; border-radius: 4px; background: rgba(8,9,11,0.9); border: 1px solid rgba(255,255,255,0.22); color: #F5F5F7; }
    .info-btn { width: 26px; height: 26px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.25); background: rgba(0,0,0,0.72); color: #fff; font-weight: 700; font-size: 12px; display: inline-flex; align-items: center; justify-content: center; text-decoration: none; }
    .card-body { padding: 14px; display: flex; flex-direction: column; flex: 1; }
    .card-body h3 { margin: 0 0 6px; font-size: 16px; }
    .card-meta { margin: 0 0 8px; font-size: 12px; color: #9CA3AF; }
    .card-tagline { margin: 0 0 14px; font-size: 13px; color: #D1D5DB; flex: 1; }
    .card-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .badge-rating { font-size: 10px; font-weight: 700; letter-spacing: 0.04em; padding: 3px 7px; border-radius: 4px; background: rgba(0,0,0,0.8); border: 1px solid rgba(255,255,255,0.2); }
    .rating-g { color: #6EE7B7; border-color: rgba(52,211,153,0.45); }
    .rating-pg { color: #BAE6FD; border-color: rgba(56,189,248,0.45); }
    .rating-pg13 { color: #FDE68A; border-color: rgba(251,191,36,0.45); }
    .rating-r { color: #FCA5A5; border-color: rgba(229,9,20,0.6); }
    .badge-upcoming { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; padding: 3px 8px; border-radius: 4px; background: rgba(88,28,135,0.85); color: #F3E8FF; border: 1px solid rgba(192,132,252,0.4); }
    .badge-rank { font-size: 11px; font-weight: 800; padding: 2px 7px; border-radius: 4px; background: rgba(0,0,0,0.82); border: 1px solid rgba(255,255,255,0.22); }
    .fav-btn { width: 28px; height: 28px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.25); background: rgba(0,0,0,0.72); color: #E5E7EB; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; padding: 0; }
    .fav-btn.is-fav { background: rgba(229,9,20,0.9); border-color: #E50914; color: #FFFFFF; }
    .pagination-bar { margin-top: 28px; padding-top: 18px; border-top: 1px solid rgba(255,255,255,0.1); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px; }
    .page-links { display: inline-flex; gap: 6px; align-items: center; }
    .page-num { min-width: 32px; height: 32px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.15); background: #12141A; color: #D1D5DB; font-size: 12px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; text-decoration: none; }
    .page-num.is-current { background: #fff; color: #08090B; border-color: #fff; }
    .detail-panel { background: #12141A; border: 1px solid rgba(255,255,255,0.14); border-radius: 14px; padding: 22px; margin-bottom: 26px; display: grid; grid-template-columns: 1.2fr 1.8fr; gap: 22px; }
    @media (max-width: 768px) { .detail-panel { grid-template-columns: 1fr; } }
    .player-wrap { position: relative; background: #000; border-radius: 12px; overflow: hidden; margin-bottom: 24px; }
    .watermark { position: absolute; top: 14px; right: 18px; color: rgba(255,255,255,0.22); font-family: monospace; font-size: 12px; pointer-events: none; }
    .conn-badge { display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; border-radius: 8px; font-size: 12px; font-weight: 600; cursor: pointer; border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.05); color: #9CA3AF; }
    .conn-badge.conn-ok .conn-dot { background: #34D399; }
    .conn-badge.conn-warn { background: rgba(245,158,11,0.15); border-color: rgba(251,191,36,0.45); color: #FDE68A; }
    .conn-badge.conn-warn .conn-dot { background: #FBBF24; }
    .conn-badge.conn-err { background: rgba(229,9,20,0.22); border-color: rgba(229,9,20,0.65); color: #FCA5A5; }
    .conn-badge.conn-err .conn-dot { background: #EF4444; }
    .conn-dot { width: 8px; height: 8px; border-radius: 999px; display: inline-block; }
    .conn-banner { display: flex; align-items: center; justify-content: space-between; gap: 12px; background: rgba(229,9,20,0.9); color: #fff; padding: 10px 16px; border-radius: 8px; font-size: 13px; margin-bottom: 16px; }
    .conn-banner[hidden] { display: none; }
    .badge-custom { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; padding: 3px 7px; border-radius: 4px; background: rgba(229,9,20,0.85); color: #fff; }
    .btn-danger { background: rgba(229,9,20,0.16); color: #FCA5A5; border: 1px solid rgba(229,9,20,0.45); }
    .card-explanation { margin: 0 0 12px; font-size: 12px; line-height: 1.45; color: #A1A7B3; border-left: 2px solid #E50914; padding-left: 8px; }
    .explanation-box { padding: 14px 16px; background: #101218; border-top: 1px solid rgba(255,255,255,0.08); font-size: 13px; line-height: 1.55; color: #D1D5DB; }
    .explanation-box h4 { margin: 0 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; color: #F87171; }
    .admin-panel { margin-top: 36px; padding: 20px; background: #12141A; border: 1px solid rgba(255,255,255,0.12); border-radius: 12px; }
    .admin-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
    .field { display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: #9CA3AF; }
    .nav-notif-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 18px; padding: 0 6px; border-radius: 999px; background: #E50914; color: #FFFFFF; font-size: 10px; font-weight: 800; line-height: 1; font-variant-numeric: tabular-nums; }
    .nav-notif-badge.is-amber { background: #D97706; color: #08090B; }
    .cover-preview-card { background: #0C0E13; border: 1px solid rgba(255,255,255,0.12); border-radius: 10px; padding: 10px; display: flex; flex-direction: column; gap: 8px; }
    .cover-preview-frame { position: relative; aspect-ratio: 16 / 9; border-radius: 8px; overflow: hidden; background: #161820; border: 1px solid rgba(255,255,255,0.1); display: flex; align-items: center; justify-content: center; }
    .cover-preview-frame img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .cover-preview-frame img[hidden] { display: none; }
    .cover-preview-empty { padding: 12px; text-align: center; font-size: 11px; color: #9CA3AF; }
    .cover-preview-status { font-size: 11px; color: #9CA3AF; font-variant-numeric: tabular-nums; }
    .cover-preview-status.ok { color: #6EE7B7; }
    .cover-preview-status.warn { color: #FDE68A; }
    .cover-preview-status.err { color: #FCA5A5; }
    .activity-list { border: 1px solid rgba(255,255,255,0.1); border-radius: 10px; background: #0B0D12; overflow: hidden; }
    .activity-row { padding: 14px 16px; border-bottom: 1px solid rgba(255,255,255,0.08); }
    .activity-row:last-child { border-bottom: 0; }
    .activity-badge { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 700; border: 1px solid rgba(255,255,255,0.2); }
    .activity-badge.act-added { color: #6EE7B7; border-color: rgba(52,211,153,0.45); background: rgba(16,185,129,0.12); }
    .activity-badge.act-updated { color: #BAE6FD; border-color: rgba(56,189,248,0.45); background: rgba(14,165,233,0.12); }
    .activity-badge.act-image_changed, .activity-badge.act-video_uploaded { color: #FDE68A; border-color: rgba(251,191,36,0.45); background: rgba(245,158,11,0.12); }
    .activity-badge.act-deleted, .activity-badge.act-comment_deleted { color: #FCA5A5; border-color: rgba(229,9,20,0.5); background: rgba(229,9,20,0.14); }
    .activity-diff-table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 12px; }
    .activity-diff-table th { text-align: left; color: #9CA3AF; font-weight: 600; padding: 6px 10px 6px 0; border-bottom: 1px solid rgba(255,255,255,0.1); }
    .activity-diff-table td { padding: 6px 10px 6px 0; border-bottom: 1px solid rgba(255,255,255,0.05); vertical-align: top; word-break: break-word; }
    .activity-thumb { width: 104px; aspect-ratio: 16 / 9; border-radius: 6px; object-fit: cover; border: 1px solid rgba(255,255,255,0.14); background: #161820; }
    input, select, textarea { background: #0C0E13; color: #fff; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; padding: 8px 12px; font-family: inherit; font-size: 13px; }
  </style>
  <script src="/connection.js" defer></script>
  <script src="/browse-shortcuts.js" defer></script>
  <script src="/admin-cover-preview.js" defer></script>
</head>
<body>
<div class="container">
  <header class="nav">
    <div style="display:flex;align-items:center;gap:14px;">
      <a href="/?action=home" style="color:#fff;text-decoration:none;font-weight:800;font-size:18px;">KinoVault</a>
      <button type="button" id="kv-conn-status" class="conn-badge conn-ok" role="status" aria-live="polite" title="KinoVault backend connected (click to verify)">
        <span id="kv-conn-dot" class="conn-dot" aria-hidden="true"></span>
        <span id="kv-conn-label">Online</span>
      </button>
    </div>

    <?php if ($userId): ?>
      <nav class="nav-links" aria-label="Primary categories">
        <a class="mega-trigger <?= !$isBrowseMode ? 'is-active' : '' ?>" href="/?action=home">Home</a>

        <div class="mega-item">
          <a class="mega-trigger <?= $mediaType === 'movie' ? 'is-active' : '' ?>" href="/?action=browse&amp;type=movie">Movies &#9662;</a>
          <div class="mega-panel">
            <div class="mega-col">
              <h4>Collections</h4>
              <a href="/?action=browse&amp;type=movie">All Feature Films</a>
              <a href="/?action=browse&amp;type=movie&amp;sort=popular">Most Popular</a>
              <a href="/?action=browse&amp;type=movie&amp;sort=newest">Newest Releases</a>
              <a href="/?action=browse&amp;type=movie&amp;status=upcoming">Coming Soon</a>
            </div>
            <div class="mega-col">
              <h4>Genres</h4>
              <a href="/?action=browse&amp;type=movie&amp;genre=Sci-Fi">Sci-Fi</a>
              <a href="/?action=browse&amp;type=movie&amp;genre=Thriller+%26+Noir">Thriller &amp; Noir</a>
              <a href="/?action=browse&amp;type=movie&amp;genre=Drama">Drama</a>
              <a href="/?action=browse&amp;type=movie&amp;genre=Family">Family</a>
            </div>
            <div class="mega-col">
              <h4>Years &amp; Countries</h4>
              <a href="/?action=browse&amp;type=movie&amp;year=2025">2025 Films</a>
              <a href="/?action=browse&amp;type=movie&amp;year=2024">2024 Films</a>
              <a href="/?action=browse&amp;type=movie&amp;country=Japan">Japan</a>
              <a href="/?action=browse&amp;type=movie&amp;country=France">France</a>
            </div>
          </div>
        </div>

        <div class="mega-item">
          <a class="mega-trigger <?= $mediaType === 'show' ? 'is-active' : '' ?>" href="/?action=browse&amp;type=show">Series &#9662;</a>
          <div class="mega-panel">
            <div class="mega-col">
              <h4>Collections</h4>
              <a href="/?action=browse&amp;type=show">All Series</a>
              <a href="/?action=browse&amp;type=show&amp;sort=popular">Most Popular</a>
              <a href="/?action=browse&amp;type=show&amp;status=new_season">New Season Drops</a>
              <a href="/?action=browse&amp;type=show&amp;status=new_episode">New Episodes</a>
            </div>
            <div class="mega-col">
              <h4>Genres</h4>
              <a href="/?action=browse&amp;type=show&amp;genre=Thriller+%26+Noir">Thriller &amp; Noir</a>
              <a href="/?action=browse&amp;type=show&amp;genre=Sci-Fi">Sci-Fi</a>
              <a href="/?action=browse&amp;type=show&amp;genre=Documentary">Docuseries</a>
            </div>
            <div class="mega-col">
              <h4>Countries</h4>
              <a href="/?action=browse&amp;type=show&amp;country=Norway">Norway</a>
              <a href="/?action=browse&amp;type=show&amp;country=Chile">Chile</a>
              <a href="/?action=browse&amp;type=show&amp;status=upcoming">Upcoming Series</a>
            </div>
          </div>
        </div>

        <div class="mega-item">
          <a class="mega-trigger <?= $genre === 'Animation' ? 'is-active' : '' ?>" href="/?action=browse&amp;genre=Animation">Animation &#9662;</a>
          <div class="mega-panel">
            <div class="mega-col">
              <h4>Collections</h4>
              <a href="/?action=browse&amp;genre=Animation">All Animation</a>
              <a href="/?action=browse&amp;genre=Animation&amp;sort=popular">Popular Animation</a>
              <a href="/?action=browse&amp;genre=Animation&amp;status=upcoming">Coming Soon</a>
            </div>
            <div class="mega-col">
              <h4>Sub-Genres</h4>
              <a href="/?action=browse&amp;genre=Family">Family Cinema</a>
              <a href="/?action=browse&amp;type=movie&amp;genre=Animation">Animated Films</a>
            </div>
            <div class="mega-col">
              <h4>Regions</h4>
              <a href="/?action=browse&amp;genre=Animation&amp;country=Japan">Japan</a>
              <a href="/?action=browse&amp;genre=Animation&amp;country=Sweden">Sweden</a>
            </div>
          </div>
        </div>
      </nav>

      <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;">
        <?php if ($activeProfile): ?>
          <a href="#support-issues" class="btn btn-secondary">Support &amp; Issues</a>
          <?php if ($isPrimaryAdminProfile): ?>
            <a href="#admin-studio" class="btn btn-secondary">Admin Studio</a>
            <a href="#admin-parental" class="btn btn-secondary">Parental Controls</a>
            <a href="#admin-activity" class="btn btn-secondary">
              Activity Log (<?= (int)$mediaActivityResult['counts']['all'] ?>)
            </a>
            <a href="#admin-issues" class="btn btn-secondary" aria-label="Resolve Issues (<?= (int)$openIssuesCount ?> open)">
              Resolve Issues
              <?php if ($openIssuesCount > 0): ?>
                <span class="nav-notif-badge"><?= $openIssuesCount > 99 ? '99+' : (int)$openIssuesCount ?></span>
              <?php elseif ($inProgressIssuesCount > 0): ?>
                <span class="nav-notif-badge is-amber"><?= $inProgressIssuesCount > 99 ? '99+' : (int)$inProgressIssuesCount ?></span>
              <?php endif; ?>
            </a>
          <?php endif; ?>
          <a href="#watch-party" class="btn btn-secondary">Watch Party (<?= count($watchParties) ?>)</a>
          <a href="#movie-night" class="btn btn-secondary">Movie Night</a>
          <a href="#profile-stats" class="btn btn-secondary">
            <?= Security::e((string)$activeProfile['name']) ?> &middot; Max <?= Security::e((string)$activeProfile['max_rating']) ?>
            <?php if (!empty($activeProfile['daily_limit_minutes'])): ?>
              <?php $remMin = max(0, (int)ceil(((int)$activeProfile['daily_limit_minutes'] * 60 - (int)$activeProfile['daily_watch_seconds']) / 60)); ?>
              &middot; <?= $remMin === 0 ? 'Limit Reached' : "{$remMin}m left" ?>
            <?php endif; ?>
          </a>
        <?php endif; ?>
        <?php if ($activeProfile): ?>
          <?php $quickProfiles = ProfileController::listHouseholdProfiles($userId); ?>
          <details style="position:relative;">
            <summary class="btn btn-secondary" style="list-style:none;">Quick Switch &#9662;</summary>
            <div style="position:absolute;right:0;top:calc(100% + 6px);min-width:230px;background:#12141A;border:1px solid rgba(255,255,255,0.16);border-radius:10px;padding:8px;z-index:60;box-shadow:0 16px 32px rgba(0,0,0,0.65);display:flex;flex-direction:column;gap:6px;">
              <?php foreach ($quickProfiles as $qp): ?>
                <?php $isCurrent = (string)$qp['id'] === (string)$activeProfile['id']; ?>
                <form method="post" action="/?action=select_profile" style="margin:0;display:flex;flex-direction:column;gap:4px;">
                  <input type="hidden" name="csrf_token" value="<?= $csrf ?>" />
                  <input type="hidden" name="profile_id" value="<?= Security::e((string)$qp['id']) ?>" />
                  <?php if (!$isCurrent && !empty($activeProfile['is_kids']) && !empty($activeProfile['kids_exit_pin_required'])): ?>
                    <input type="password" name="kids_exit_pin" inputmode="numeric" maxlength="6" placeholder="Kids Exit PIN" required style="padding:4px 8px;font-size:11px;" />
                  <?php endif; ?>
                  <?php if (!$isCurrent && !empty($qp['has_pin'])): ?>
                    <input type="password" name="pin" inputmode="numeric" maxlength="6" placeholder="Profile PIN" required style="padding:4px 8px;font-size:11px;" />
                  <?php endif; ?>
                  <button type="submit" class="btn <?= $isCurrent ? '' : 'btn-secondary' ?>" style="width:100%;justify-content:space-between;" <?= $isCurrent ? 'disabled' : '' ?>>
                    <span><?= Security::e((string)$qp['name']) ?></span>
                    <span style="font-size:11px;opacity:0.75;"><?= Security::e((string)$qp['max_rating']) ?></span>
                  </button>
                </form>
              <?php endforeach; ?>
            </div>
          </details>
          <form method="post" action="/?action=lock_profile" style="margin:0;display:flex;gap:6px;align-items:center;">
            <input type="hidden" name="csrf_token" value="<?= $csrf ?>" />
            <?php if (!empty($activeProfile['is_kids']) && !empty($activeProfile['kids_exit_pin_required'])): ?>
              <input type="password" name="kids_exit_pin" inputmode="numeric" maxlength="6" placeholder="Kids Exit PIN" style="width:110px;" required />
            <?php endif; ?>
            <button type="submit" class="btn btn-secondary">All Profiles</button>
          </form>
        <?php endif; ?>
        <form method="post" action="/?action=logout" style="margin:0;">
          <input type="hidden" name="csrf_token" value="<?= $csrf ?>" />
          <button type="submit" class="btn btn-secondary">Sign Out</button>
        </form>
      </div>
    <?php endif; ?>
  </header>

  <div id="kv-conn-banner" class="conn-banner" role="alert" hidden>
    <span>Connection to the KinoVault backend was lost. Playback and library updates may be unavailable.</span>
    <button type="button" id="kv-conn-retry" class="btn btn-secondary">Retry Now</button>
  </div>

  <?php if ($flashError !== ''): ?>
    <p style="color:#FCA5A5;"><?= Security::e($flashError) ?></p>
  <?php endif; ?>
  <?php if ($flashSuccess !== ''): ?>
    <p style="color:#6EE7B7;"><?= Security::e($flashSuccess) ?></p>
  <?php endif; ?>

  <?php if ($detailItem): ?>
    <div class="detail-panel">
      <div>
        <img src="<?= Security::e((string)$detailItem['backdrop_url']) ?>" alt="<?= Security::e((string)$detailItem['title']) ?>" style="width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:10px;" />
      </div>
      <div>
        <div style="font-size:12px;color:#9CA3AF;margin-bottom:6px;">
          <?= Security::e((string)$detailItem['release_year']) ?>
          &middot; <?= Security::e((string)($detailItem['country'] ?? 'United States')) ?>
          &middot; <?= Security::e((string)$detailItem['duration_label']) ?>
          &middot; <?= Security::e((string)$detailItem['maturity_rating']) ?>
        </div>
        <h2 style="margin:0 0 8px;font-size:26px;"><?= Security::e((string)$detailItem['title']) ?></h2>
        <p style="margin:0 0 10px;color:#E5E7EB;font-weight:500;"><?= Security::e((string)$detailItem['tagline']) ?></p>
        <p style="margin:0 0 12px;font-size:14px;color:#D1D5DB;line-height:1.55;"><?= Security::e((string)$detailItem['synopsis']) ?></p>
        <?php if (!empty($detailItem['explanation'])): ?>
          <div class="explanation-box" style="border-radius:8px;margin-bottom:14px;">
            <h4>Video Explanation &amp; Production Notes</h4>
            <p style="margin:0;"><?= nl2br(Security::e((string)$detailItem['explanation'])) ?></p>
          </div>
        <?php endif; ?>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <?php if (empty($detailItem['is_upcoming'])): ?>
            <a class="btn" href="/?action=watch&amp;id=<?= urlencode((string)$detailItem['id']) ?>">Watch Now</a>
          <?php endif; ?>
          <a class="btn btn-secondary" href="/?action=detail&amp;id=<?= urlencode((string)$detailItem['id']) ?>#support-issues">Report Issue</a>
          <a class="btn btn-secondary" href="/?action=browse">Back to Catalog</a>
        </div>
      </div>
    </div>
  <?php endif; ?>

  <?php if ($watchItem && $streamTicket): ?>
    <div class="player-wrap">
      <video
        id="kv-php-video"
        controls
        autoplay
        playsinline
        disablepictureinpicture
        controlslist="nodownload"
        src="/?action=stream&amp;id=<?= urlencode((string)$watchItem['id']) ?>&amp;ticket=<?= urlencode((string)$streamTicket['ticket']) ?>"
        style="width:100%;max-height:75vh;display:block;"
      >
        <?php if ($selectedSubtitle !== 'off'): ?>
          <track
            kind="subtitles"
            srclang="<?= Security::e(explode('-', $selectedSubtitle)[0] ?: 'en') ?>"
            label="<?= Security::e($selectedSubtitle) ?>"
            src="/?action=subtitle_vtt&amp;id=<?= urlencode((string)$watchItem['id']) ?>&amp;code=<?= urlencode($selectedSubtitle) ?>"
            default
          />
        <?php endif; ?>
      </video>
      <div class="watermark"><?= Security::e((string)$streamTicket['watermark']) ?></div>
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;background:#12141A;border-top:1px solid rgba(255,255,255,0.1);">
        <div style="font-size:13px;color:#D1D5DB;display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
          <strong><?= Security::e((string)$watchItem['title']) ?></strong>
          &middot; <?= Security::e((string)$watchItem['quality']) ?>
          <span style="display:inline-flex;gap:6px;align-items:center;border-left:1px solid rgba(255,255,255,0.15);padding-left:10px;">
            <button type="button" id="kv-ab-a" class="btn btn-secondary" style="padding:4px 8px;font-size:11px;">Set A</button>
            <button type="button" id="kv-ab-b" class="btn btn-secondary" style="padding:4px 8px;font-size:11px;">Set B</button>
            <button type="button" id="kv-ab-clear" class="btn btn-secondary" style="padding:4px 8px;font-size:11px;" hidden>Clear A-B</button>
            <span id="kv-ab-label" style="font-size:11px;color:#9CA3AF;"></span>
          </span>
          <span style="display:inline-flex;gap:4px;align-items:center;border-left:1px solid rgba(255,255,255,0.15);padding-left:10px;">
            <span style="font-size:11px;color:#9CA3AF;">Sub Delay:</span>
            <button type="button" id="kv-sub-minus" class="btn btn-secondary" style="padding:3px 7px;font-size:11px;">-0.5s</button>
            <span id="kv-sub-offset" style="font-size:11px;color:#F5F5F7;min-width:38px;text-align:center;">0.0s</span>
            <button type="button" id="kv-sub-plus" class="btn btn-secondary" style="padding:3px 7px;font-size:11px;">+0.5s</button>
          </span>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
          <form method="get" action="/" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0;">
            <input type="hidden" name="action" value="watch" />
            <input type="hidden" name="id" value="<?= Security::e((string)$watchItem['id']) ?>" />
            <?php if ($activeWatchParty): ?>
              <input type="hidden" name="party" value="<?= Security::e((string)$activeWatchParty['code']) ?>" />
            <?php endif; ?>
            <label style="font-size:12px;color:#9CA3AF;">
              Audio
              <select name="audio" style="margin-left:4px;">
                <?php foreach ($watchTracks['audio_tracks'] as $track): ?>
                  <option value="<?= Security::e((string)$track['code']) ?>" <?= $selectedAudio === (string)$track['code'] ? 'selected' : '' ?>>
                    <?= Security::e((string)$track['label']) ?><?= !empty($track['channel_format']) ? ' (' . Security::e((string)$track['channel_format']) . ')' : '' ?>
                  </option>
                <?php endforeach; ?>
              </select>
            </label>
            <label style="font-size:12px;color:#9CA3AF;">
              Subtitles
              <select name="sub" style="margin-left:4px;">
                <option value="off" <?= $selectedSubtitle === 'off' ? 'selected' : '' ?>>Off</option>
                <?php foreach ($watchTracks['subtitle_tracks'] as $track): ?>
                  <option value="<?= Security::e((string)$track['code']) ?>" <?= $selectedSubtitle === (string)$track['code'] ? 'selected' : '' ?>>
                    <?= Security::e((string)$track['label']) ?>
                  </option>
                <?php endforeach; ?>
              </select>
            </label>
            <button type="submit" class="btn btn-secondary">Apply Tracks</button>
          </form>
          <?php if (!$activeWatchParty): ?>
            <form method="post" action="/?action=watch_party_create" style="margin:0;">
              <input type="hidden" name="csrf_token" value="<?= $csrf ?>" />
              <input type="hidden" name="media_id" value="<?= Security::e((string)$watchItem['id']) ?>" />
              <button type="submit" class="btn">Start Watch Party</button>
            </form>
          <?php endif; ?>
        </div>
      </div>

      <?php if ($activeWatchParty): ?>
        <div style="padding:12px 16px;background:#0F1117;border-top:1px solid rgba(255,255,255,0.1);display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;">
          <div style="font-size:13px;color:#F5F5F7;">
            <strong>Watch Party Room: <?= Security::e((string)$activeWatchParty['code']) ?></strong>
            &middot; Host: <?= Security::e((string)$activeWatchParty['host_profile_name']) ?>
            &middot; Share: <code>/?action=watch&amp;id=<?= Security::e((string)$activeWatchParty['media_id']) ?>&amp;party=<?= Security::e((string)$activeWatchParty['code']) ?></code>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
            <?php foreach (['🍿', '🔥', '❤️', '😂', '😮', '👏'] as $emo): ?>
              <button type="button" class="btn btn-secondary kv-wp-react-btn" data-emoji="<?= Security::e($emo) ?>" style="padding:4px 8px;font-size:14px;"><?= Security::e($emo) ?></button>
            <?php endforeach; ?>
            <?php if ($activeWatchParty['host_profile_id'] === (string)$activeProfile['id'] || $isPrimaryAdminProfile): ?>
              <form method="post" action="/?action=watch_party_end" style="margin:0;">
                <input type="hidden" name="csrf_token" value="<?= $csrf ?>" />
                <input type="hidden" name="code" value="<?= Security::e((string)$activeWatchParty['code']) ?>" />
                <button type="submit" class="btn btn-danger" style="padding:5px 10px;font-size:12px;">End Party</button>
              </form>
            <?php endif; ?>
          </div>
          <div id="kv-wp-feed" style="width:100%;display:flex;flex-wrap:wrap;gap:8px;font-size:12px;color:#D1D5DB;">
            <?php foreach (array_slice($activeWatchParty['reactions'] ?? [], -6) as $rx): ?>
              <span class="section-pill"><?= Security::e((string)$rx['emoji']) ?> <?= Security::e((string)$rx['profile_name']) ?><?= !empty($rx['message']) ? ': ' . Security::e((string)$rx['message']) : '' ?></span>
            <?php endforeach; ?>
          </div>
        </div>
      <?php endif; ?>

      <script>
        (() => {
          const vid = document.getElementById('kv-php-video');
          if (!vid) return;
          const btnA = document.getElementById('kv-ab-a');
          const btnB = document.getElementById('kv-ab-b');
          const btnClr = document.getElementById('kv-ab-clear');
          const lblAb = document.getElementById('kv-ab-label');
          let loopA = null, loopB = null;
          function renderAb() {
            btnClr.hidden = loopA === null && loopB === null;
            lblAb.textContent = loopA !== null ? ('A: ' + loopA.toFixed(1) + 's' + (loopB !== null ? ' → B: ' + loopB.toFixed(1) + 's' : '')) : '';
          }
          btnA?.addEventListener('click', () => { loopA = vid.currentTime; if (loopB !== null && loopB <= loopA) loopB = null; renderAb(); });
          btnB?.addEventListener('click', () => { if (loopA === null) loopA = 0; loopB = Math.max(loopA + 1, vid.currentTime); renderAb(); });
          btnClr?.addEventListener('click', () => { loopA = null; loopB = null; renderAb(); });

          const introStart = <?= isset($watchItem['intro_start_sec']) && $watchItem['intro_start_sec'] !== null ? (int)$watchItem['intro_start_sec'] : 'null' ?>;
          const introEnd = <?= isset($watchItem['intro_end_sec']) && $watchItem['intro_end_sec'] !== null ? (int)$watchItem['intro_end_sec'] : 'null' ?>;
          const autoSkip = <?= !empty($activeProfile['auto_skip_intro']) ? 'true' : 'false' ?>;
          let autoSkipped = false;

          vid.addEventListener('timeupdate', () => {
            if (loopA !== null && loopB !== null && vid.currentTime >= loopB) {
              vid.currentTime = loopA;
            }
            if (autoSkip && !autoSkipped && introStart !== null && introEnd !== null && vid.currentTime >= introStart && vid.currentTime < introEnd - 0.5) {
              autoSkipped = true;
              vid.currentTime = introEnd;
            }
          });

          let subOffset = 0;
          const subLabel = document.getElementById('kv-sub-offset');
          function shiftSubCues(delta) {
            const next = Math.max(-5, Math.min(5, Math.round((subOffset + delta) * 2) / 2));
            const diff = next - subOffset;
            if (diff === 0) return;
            subOffset = next;
            if (subLabel) subLabel.textContent = (subOffset > 0 ? '+' : '') + subOffset.toFixed(1) + 's';
            for (const track of Array.from(vid.textTracks || [])) {
              for (const cue of Array.from(track.cues || [])) {
                cue.startTime = Math.max(0, cue.startTime - diff);
                cue.endTime = Math.max(cue.startTime + 0.2, cue.endTime - diff);
              }
            }
          }
          document.getElementById('kv-sub-minus')?.addEventListener('click', () => shiftSubCues(-0.5));
          document.getElementById('kv-sub-plus')?.addEventListener('click', () => shiftSubCues(0.5));

          const partyCode = <?= $activeWatchParty ? json_encode((string)$activeWatchParty['code']) : 'null' ?>;
          if (partyCode) {
            const csrf = <?= json_encode($csrf) ?>;
            let remoteApplying = false;
            async function postSync(extra) {
              if (remoteApplying) return;
              const body = new URLSearchParams({
                csrf_token: csrf,
                code: partyCode,
                playing: vid.paused ? '0' : '1',
                position_sec: String(vid.currentTime.toFixed(2)),
                playback_rate: String(vid.playbackRate),
                ...extra
              });
              await fetch('/?action=watch_party_sync', {
                method: 'POST',
                headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
                credentials: 'same-origin',
                body: body.toString()
              }).catch(() => {});
            }
            vid.addEventListener('play', () => postSync({ playing: '1' }));
            vid.addEventListener('pause', () => postSync({ playing: '0' }));
            vid.addEventListener('seeked', () => postSync({}));
            document.querySelectorAll('.kv-wp-react-btn').forEach((btn) => {
              btn.addEventListener('click', async () => {
                const emoji = btn.getAttribute('data-emoji') || '🍿';
                await fetch('/?action=watch_party_react', {
                  method: 'POST',
                  headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
                  credentials: 'same-origin',
                  body: new URLSearchParams({ csrf_token: csrf, code: partyCode, emoji }).toString()
                }).catch(() => {});
              });
            });
            setInterval(async () => {
              try {
                const r = await fetch('/?action=watch_party&code=' + encodeURIComponent(partyCode), {
                  headers: { Accept: 'application/json' },
                  credentials: 'same-origin'
                });
                const d = await r.json();
                if (d && d.ok && d.room) {
                  remoteApplying = true;
                  if (Math.abs(vid.currentTime - Number(d.room.position_sec || 0)) > 1.8) {
                    vid.currentTime = Number(d.room.position_sec || 0);
                  }
                  if (d.room.playing && vid.paused) void vid.play().catch(() => {});
                  if (!d.room.playing && !vid.paused) vid.pause();
                  setTimeout(() => { remoteApplying = false; }, 200);
                }
              } catch {}
            }, 2500);
          }
        })();
      </script>

      <?php if (!empty($watchItem['explanation']) || !empty($watchItem['synopsis'])): ?>
        <div class="explanation-box">
          <?php if (!empty($watchItem['explanation'])): ?>
            <h4>Video Explanation &amp; Production Notes</h4>
            <p style="margin:0 0 8px;"><?= nl2br(Security::e((string)$watchItem['explanation'])) ?></p>
          <?php endif; ?>
          <?php if (!empty($watchItem['synopsis'])): ?>
            <p style="margin:0;color:#9CA3AF;"><?= Security::e((string)$watchItem['synopsis']) ?></p>
          <?php endif; ?>
        </div>
      <?php endif; ?>
    </div>
  <?php endif; ?>

  <?php if ($activeProfile): ?>
    <!-- Multi-Facet Browse Filter Bar -->
    <form method="get" action="/" class="filter-bar">
      <input type="hidden" name="action" value="browse" />
      <input id="kv-browse-search" type="text" name="q" value="<?= Security::e($searchQuery) ?>" placeholder="Search title, director, country..." />
      <select name="type" aria-label="Format">
        <option value="all" <?= $mediaType === 'all' ? 'selected' : '' ?>>Format: All</option>
        <option value="movie" <?= $mediaType === 'movie' ? 'selected' : '' ?>>Movies</option>
        <option value="show" <?= $mediaType === 'show' ? 'selected' : '' ?>>Series</option>
      </select>
      <select name="sort" aria-label="Sort titles">
        <option value="featured" <?= $sortFilter === 'featured' ? 'selected' : '' ?>>Sort: Featured</option>
        <option value="popular" <?= $sortFilter === 'popular' ? 'selected' : '' ?>>Sort: Most Popular</option>
        <option value="newest" <?= $sortFilter === 'newest' ? 'selected' : '' ?>>Sort: Newest Year</option>
        <option value="title" <?= $sortFilter === 'title' ? 'selected' : '' ?>>Sort: Title A-Z</option>
      </select>
      <select name="country" aria-label="Country">
        <option value="all" <?= $countryFilter === 'all' ? 'selected' : '' ?>>Country: All</option>
        <?php foreach ($facets['countries'] as $c): ?>
          <option value="<?= Security::e((string)$c) ?>" <?= $countryFilter === (string)$c ? 'selected' : '' ?>><?= Security::e((string)$c) ?></option>
        <?php endforeach; ?>
      </select>
      <select name="genre" aria-label="Genre">
        <option value="All Titles" <?= $genre === 'All Titles' ? 'selected' : '' ?>>Genre: All Titles</option>
        <?php foreach ($facets['genres'] as $g): ?>
          <option value="<?= Security::e((string)$g) ?>" <?= $genre === (string)$g ? 'selected' : '' ?>><?= Security::e((string)$g) ?></option>
        <?php endforeach; ?>
      </select>
      <select name="year" aria-label="Release Year">
        <option value="all" <?= $yearFilter === 'all' ? 'selected' : '' ?>>Year: All</option>
        <?php foreach ($facets['years'] as $y): ?>
          <option value="<?= (int)$y ?>" <?= $yearFilter === (string)$y ? 'selected' : '' ?>><?= (int)$y ?></option>
        <?php endforeach; ?>
        <option value="older" <?= $yearFilter === 'older' ? 'selected' : '' ?>>2023 &amp; Older</option>
      </select>
      <select name="status" aria-label="Release Status">
        <option value="all" <?= $statusFilter === 'all' ? 'selected' : '' ?>>Release: Released Only</option>
        <option value="new_season" <?= $statusFilter === 'new_season' ? 'selected' : '' ?>>New Season</option>
        <option value="new_episode" <?= $statusFilter === 'new_episode' ? 'selected' : '' ?>>New Episode</option>
        <option value="upcoming" <?= $statusFilter === 'upcoming' ? 'selected' : '' ?>>Coming Soon</option>
      </select>
      <button class="btn" type="submit">Apply Filters</button>
      <?php if ($isBrowseMode): ?>
        <a class="btn btn-secondary" href="/?action=home">Reset Filters</a>
      <?php endif; ?>
    </form>

    <?php if ($isBrowseMode): ?>
      <div style="margin-bottom:18px;">
        <h1 class="section-title" style="margin:0 0 6px;font-size:26px;">
          <?= $mediaType === 'movie' ? 'Feature Films Catalog' : ($mediaType === 'show' ? 'Series &amp; Shows Catalog' : ($genre === 'Animation' ? 'Animation &amp; Family Cinema' : 'Browse Cinema Library')) ?>
        </h1>
        <p style="margin:0;font-size:13px;color:#9CA3AF;max-width:68ch;">
          Explore titles approved for <?= Security::e((string)$activeProfile['name']) ?> (up to <?= Security::e((string)$activeProfile['max_rating']) ?>) across sort order, country, genre, and release year.
        </p>
      </div>

      <div class="shortcut-hint-bar" aria-label="Browse keyboard shortcuts">
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;">
          <span><kbd>&larr;&uarr;&darr;&rarr;</kbd>Navigate</span>
          <span aria-hidden="true">&middot;</span>
          <span><kbd>Enter</kbd>Play</span>
          <span aria-hidden="true">&middot;</span>
          <span><kbd>I</kbd>Details</span>
          <span aria-hidden="true">&middot;</span>
          <span><kbd>L</kbd>My List</span>
          <span aria-hidden="true">&middot;</span>
          <span><kbd>F</kbd>Favorite</span>
          <span aria-hidden="true">&middot;</span>
          <span><kbd>/</kbd>Search</span>
          <span aria-hidden="true">&middot;</span>
          <span><kbd>Esc</kbd>Clear</span>
        </div>
        <span id="kv-kbd-status" style="font-family:ui-monospace,monospace;font-size:11px;color:#E5E7EB;"></span>
      </div>

      <div id="kv-batch-bar" style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;background:#12141A;border:1px solid rgba(255,255,255,0.12);border-radius:10px;padding:10px 14px;margin-bottom:14px;">
        <span style="font-size:12px;color:#D1D5DB;">
          Batch Select: <strong id="kv-batch-count">0</strong> selected
        </span>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
          <button type="button" id="kv-batch-select-all" class="btn btn-secondary">Select Visible</button>
          <button type="button" id="kv-batch-clear" class="btn btn-secondary">Clear</button>
          <form method="post" action="/?action=batch_watchlist" id="kv-batch-wl-form" style="display:inline-flex;gap:6px;margin:0;">
            <input type="hidden" name="csrf_token" value="<?= $csrf ?>" />
            <input type="hidden" name="batch_action" value="add" />
            <div class="kv-batch-inputs"></div>
            <button type="submit" class="btn">+ Add Selected to My List</button>
          </form>
          <form method="post" action="/?action=batch_watchlist" id="kv-batch-wl-rem-form" style="display:inline-flex;gap:6px;margin:0;">
            <input type="hidden" name="csrf_token" value="<?= $csrf ?>" />
            <input type="hidden" name="batch_action" value="remove" />
            <div class="kv-batch-inputs"></div>
            <button type="submit" class="btn btn-secondary">Remove from My List</button>
          </form>
          <?php $phpCollections = CatalogController::listCollections($userId, $activeProfile); ?>
          <?php if (!empty($phpCollections)): ?>
            <form method="post" action="/?action=batch_collection" id="kv-batch-col-form" style="display:inline-flex;gap:6px;margin:0;align-items:center;">
              <input type="hidden" name="csrf_token" value="<?= $csrf ?>" />
              <input type="hidden" name="batch_action" value="add" />
              <div class="kv-batch-inputs"></div>
              <select name="collection_id" style="padding:6px 8px;font-size:12px;">
                <?php foreach ($phpCollections as $colOpt): ?>
                  <?php if (!empty($colOpt['can_edit'])): ?>
                    <option value="<?= Security::e((string)$colOpt['id']) ?>"><?= Security::e((string)$colOpt['title']) ?></option>
                  <?php endif; ?>
                <?php endforeach; ?>
              </select>
              <button type="submit" class="btn btn-secondary">Add to Collection</button>
            </form>
          <?php endif; ?>
        </div>
      </div>

      <div class="grid-browse" data-csrf="<?= $csrf ?>">
        <?php foreach ($catalog as $item): ?>
          <?php $renderCard($item, $activeProfile, $csrf, true); ?>
        <?php endforeach; ?>
      </div>
      <script>
        (() => {
          const checks = () => Array.from(document.querySelectorAll('.kv-batch-check'));
          const countEl = document.getElementById('kv-batch-count');
          function syncBatchForms() {
            const ids = checks().filter((c) => c.checked).map((c) => c.value);
            if (countEl) countEl.textContent = String(ids.length);
            document.querySelectorAll('.kv-batch-inputs').forEach((box) => {
              box.innerHTML = '';
              ids.forEach((id) => {
                const inp = document.createElement('input');
                inp.type = 'hidden';
                inp.name = 'media_ids[]';
                inp.value = id;
                box.appendChild(inp);
              });
            });
          }
          document.addEventListener('change', (e) => {
            if (e.target && e.target.classList && e.target.classList.contains('kv-batch-check')) syncBatchForms();
          });
          document.getElementById('kv-batch-select-all')?.addEventListener('click', () => {
            checks().forEach((c) => { c.checked = true; });
            syncBatchForms();
          });
          document.getElementById('kv-batch-clear')?.addEventListener('click', () => {
            checks().forEach((c) => { c.checked = false; });
            syncBatchForms();
          });
        })();
      </script>

      <?php if ((int)$browseResult['total_count'] > 0): ?>
        <?php $totalPages = max(1, (int)ceil((int)$browseResult['total_count'] / max(1, (int)$browseResult['page_size']))); ?>
        <div class="pagination-bar">
          <span style="font-size:12px;color:#9CA3AF;">
            Showing <?= count($catalog) ?> of <?= (int)$browseResult['total_count'] ?> matching titles
          </span>
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
            <?php if (!empty($browseResult['has_more'])): ?>
              <a class="btn" href="<?= Security::e($buildBrowseUrl(['limit' => $browseLimit + 6, 'page' => 1])) ?>">Load More Titles</a>
            <?php endif; ?>
            <nav class="page-links" aria-label="Catalog pages">
              <?php for ($p = 1; $p <= $totalPages; $p++): ?>
                <a class="page-num <?= $p === (int)$browseResult['page'] ? 'is-current' : '' ?>" href="<?= Security::e($buildBrowseUrl(['page' => $p, 'limit' => 6])) ?>">
                  <?= $p ?>
                </a>
              <?php endfor; ?>
            </nav>
          </div>
        </div>
      <?php endif; ?>
    <?php else: ?>
      <?php if (!empty($popular)): ?>
        <h2 class="section-title">Popular</h2>
        <div class="grid">
          <?php foreach ($popular as $item): ?>
            <?php $renderCard($item, $activeProfile, $csrf); ?>
          <?php endforeach; ?>
        </div>
      <?php endif; ?>

      <?php if (!empty($trending)): ?>
        <h2 class="section-title">Trending in Your Household</h2>
        <div class="grid">
          <?php foreach ($trending as $item): ?>
            <?php $renderCard($item, $activeProfile, $csrf); ?>
          <?php endforeach; ?>
        </div>
      <?php endif; ?>

      <?php if (!empty($recentlyAdded)): ?>
        <h2 class="section-title">
          Recently Added
          <span class="section-pill">New Arrivals</span>
        </h2>
        <div class="grid">
          <?php foreach ($recentlyAdded as $item): ?>
            <?php $renderCard($item, $activeProfile, $csrf); ?>
          <?php endforeach; ?>
        </div>
      <?php endif; ?>

      <?php if (!empty($spotlight4k)): ?>
        <h2 class="section-title">
          4K HDR Spotlight
          <span class="section-pill">Ultra HD</span>
        </h2>
        <div class="grid">
          <?php foreach ($spotlight4k as $item): ?>
            <?php $renderCard($item, $activeProfile, $csrf); ?>
          <?php endforeach; ?>
        </div>
      <?php endif; ?>

      <h2 class="section-title">Full Library</h2>
      <div class="grid">
        <?php foreach ($catalog as $item): ?>
          <?php $renderCard($item, $activeProfile, $csrf); ?>
        <?php endforeach; ?>
      </div>

      <?php if (!empty($upcoming)): ?>
        <h2 class="section-title">
          Coming Soon
          <span class="section-pill">Upcoming</span>
        </h2>
        <div class="grid">
          <?php foreach ($upcoming as $item): ?>
            <?php $renderCard($item, $activeProfile, $csrf); ?>
          <?php endforeach; ?>
        </div>
      <?php endif; ?>
    <?php endif; ?>

    <?php if ((int)$activeProfile['is_primary'] === 1 && (int)$activeProfile['is_kids'] === 0): ?>
      <?php
      $existingMediaFiles = [];
      if (is_dir($mediaRoot)) {
          foreach (scandir($mediaRoot) ?: [] as $entry) {
              if ($entry !== '.' && $entry !== '..' && preg_match('/\.(mp4|webm)$/i', $entry)) {
                  $existingMediaFiles[] = $entry;
              }
          }
      }
      ?>
      <section class="admin-panel" id="admin-studio">
        <h2 class="section-title" style="margin-top:0;">
          Admin Studio &mdash; Add Video, Explanation &amp; Metadata
          <span class="section-pill">Primary Admin</span>
        </h2>
        <form method="post" action="/?action=admin_create_media" enctype="multipart/form-data" style="display:flex;flex-direction:column;gap:14px;">
          <input type="hidden" name="csrf_token" value="<?= $csrf ?>" />
          <div class="admin-grid">
            <label class="field">
              <span>Title *</span>
              <input type="text" name="title" required minlength="2" maxlength="180" placeholder="e.g., Signal Beyond the Ridge" />
            </label>
            <label class="field">
              <span>Tagline</span>
              <input type="text" name="tagline" maxlength="255" placeholder="Short editorial hook" />
            </label>
            <label class="field">
              <span>Media Type</span>
              <select name="media_type">
                <option value="movie">Feature Film</option>
                <option value="show">Series / Show</option>
              </select>
            </label>
            <label class="field">
              <span>Seasons Label (if Series)</span>
              <input type="text" name="seasons_label" maxlength="64" placeholder="1 Season" />
            </label>
            <label class="field">
              <span>Director / Creator</span>
              <input type="text" name="director" maxlength="120" value="In-House Studio" />
            </label>
            <label class="field">
              <span>Cast List</span>
              <input type="text" name="cast_list" maxlength="512" value="Studio Ensemble" />
            </label>
            <label class="field">
              <span>Release Year</span>
              <input type="number" name="release_year" min="1920" max="2035" value="<?= date('Y') ?>" />
            </label>
            <label class="field">
              <span>Country of Origin</span>
              <input type="text" name="country" maxlength="64" value="United States" />
            </label>
            <label class="field">
              <span>Release Status Badge</span>
              <select name="release_status">
                <option value="">None (Standard Card)</option>
                <option value="new_season">New Season</option>
                <option value="new_episode">New Episode</option>
                <option value="announcement">Announcement</option>
                <option value="live">Live</option>
              </select>
            </label>
            <label class="field">
              <span>Duration Label</span>
              <input type="text" name="duration_label" maxlength="32" value="24s" />
            </label>
            <label class="field">
              <span>Duration (Seconds)</span>
              <input type="number" name="duration_seconds" min="5" max="36000" value="24" />
            </label>
            <label class="field">
              <span>Maturity Rating</span>
              <select name="maturity_rating">
                <option value="G">G / TV-G</option>
                <option value="PG">PG / TV-PG</option>
                <option value="PG-13" selected>PG-13 / TV-14</option>
                <option value="R">R / TV-MA</option>
              </select>
            </label>
            <label class="field">
              <span>Primary Genre</span>
              <select name="genre">
                <option value="Sci-Fi">Sci-Fi</option>
                <option value="Thriller &amp; Noir">Thriller &amp; Noir</option>
                <option value="Drama">Drama</option>
                <option value="Documentary">Documentary</option>
                <option value="Animation">Animation</option>
                <option value="Family">Family</option>
              </select>
            </label>
            <label class="field">
              <span>Video Quality</span>
              <select name="quality">
                <option value="4K HDR">4K HDR</option>
                <option value="1080p HD">1080p HD</option>
              </select>
            </label>
            <label class="field">
              <span>Audio Format</span>
              <select name="audio_format">
                <option value="Dolby Atmos">Dolby Atmos</option>
                <option value="5.1 Surround">5.1 Surround</option>
              </select>
            </label>
            <label class="field">
              <span>Cover Image URL (https:// or /assets/)</span>
              <input id="php-cover-url-input" type="text" name="backdrop_url" maxlength="512" placeholder="https://images.example.com/poster.jpg or /assets/default-cinema.jpg" />
            </label>
            <div class="cover-preview-card">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11px;color:#D1D5DB;">
                <strong>Cover Image Preview</strong>
                <span id="php-cover-preview-status" class="cover-preview-status"></span>
              </div>
              <div class="cover-preview-frame">
                <img id="php-cover-preview-img" alt="Cover image preview" referrerpolicy="no-referrer" hidden />
                <div id="php-cover-preview-empty" class="cover-preview-empty">Paste a valid cover URL to preview artwork</div>
              </div>
            </div>
            <label class="field">
              <span>Upload MP4 / WebM Video (max 50MB)</span>
              <input type="file" name="video_file" accept="video/mp4,video/webm" />
            </label>
            <label class="field">
              <span>Or Select Existing Media File</span>
              <select name="media_filename">
                <option value="">-- Use uploaded file --</option>
                <?php foreach ($existingMediaFiles as $mf): ?>
                  <option value="<?= Security::e($mf) ?>"><?= Security::e($mf) ?></option>
                <?php endforeach; ?>
              </select>
            </label>
          </div>

          <label class="field">
            <span>Synopsis * (min 10 characters)</span>
            <textarea name="synopsis" rows="2" required minlength="10" placeholder="Story summary shown on title details..."></textarea>
          </label>

          <label class="field">
            <span>Video Explanation &amp; Production Notes * (min 10 characters)</span>
            <textarea name="explanation" rows="3" required minlength="10" placeholder="Director notes, context, key timestamps, or technical breakdown shown in player &amp; details..."></textarea>
          </label>

          <div class="admin-grid">
            <label style="display:flex;align-items:center;gap:8px;font-size:13px;color:#D1D5DB;">
              <input type="checkbox" name="is_featured" value="1" />
              Feature in Hero Showcase
            </label>
            <label style="display:flex;align-items:center;gap:8px;font-size:13px;color:#D1D5DB;">
              <input type="checkbox" name="high_popularity" value="1" />
              Mark High Popularity
            </label>
            <label style="display:flex;align-items:center;gap:8px;font-size:13px;color:#D1D5DB;">
              <input type="checkbox" name="is_upcoming" value="1" />
              Coming Soon (Unreleased)
            </label>
            <label class="field">
              <span>Release Date Label (if Coming Soon)</span>
              <input type="text" name="release_date_label" maxlength="32" placeholder="Oct 2026" />
            </label>
          </div>

          <div>
            <button type="submit" class="btn">Publish Title to KinoVault</button>
          </div>
        </form>
      </section>

      <section class="admin-panel" id="admin-issues">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px;">
          <h2 class="section-title" style="margin:0;">
            Admin Issue &amp; Feedback Resolution
            <span class="section-pill">Primary Admin</span>
            <?php if ($openIssuesCount > 0): ?>
              <span class="nav-notif-badge"><?= (int)$openIssuesCount ?> New</span>
            <?php elseif ($inProgressIssuesCount > 0): ?>
              <span class="nav-notif-badge is-amber"><?= (int)$inProgressIssuesCount ?> Active</span>
            <?php endif; ?>
          </h2>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <?php foreach (['all' => 'All', 'open' => 'Open', 'in_progress' => 'In Progress', 'resolved' => 'Resolved'] as $stKey => $stLabel): ?>
              <a class="btn <?= $issueStatusFilter === $stKey ? '' : 'btn-secondary' ?>" href="/?action=home&amp;issue_status=<?= urlencode($stKey) ?>#admin-issues">
                <?= Security::e($stLabel) ?>
                <?php if ($stKey === 'open' && $openIssuesCount > 0): ?>
                  <span class="nav-notif-badge"><?= (int)$openIssuesCount ?></span>
                <?php elseif ($stKey === 'in_progress' && $inProgressIssuesCount > 0): ?>
                  <span class="nav-notif-badge is-amber"><?= (int)$inProgressIssuesCount ?></span>
                <?php elseif ($stKey === 'all' && $totalIssuesCount > 0): ?>
                  <span>(<?= (int)$totalIssuesCount ?>)</span>
                <?php endif; ?>
              </a>
            <?php endforeach; ?>
          </div>
        </div>

        <?php if (empty($userIssues)): ?>
          <p style="font-size:13px;color:#9CA3AF;margin:0;">No user issue reports or feedback matching this filter.</p>
        <?php else: ?>
          <div style="display:flex;flex-direction:column;gap:14px;">
            <?php foreach ($userIssues as $issue): ?>
              <div style="background:#0B0D12;border:1px solid rgba(255,255,255,0.1);border-radius:10px;padding:14px;">
                <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;margin-bottom:8px;">
                  <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                    <span class="badge-rating"><?= Security::e(ucwords(str_replace('_', ' ', (string)$issue['status']))) ?></span>
                    <strong style="font-size:14px;"><?= Security::e((string)$issue['subject']) ?></strong>
                    <?php if (!empty($issue['media_title'])): ?>
                      <span class="section-pill"><?= Security::e((string)$issue['media_title']) ?></span>
                    <?php endif; ?>
                  </div>
                  <span style="font-size:12px;color:#9CA3AF;">
                    <?= Security::e((string)$issue['profile_name']) ?> &middot; <?= Security::e((string)$issue['created_at']) ?>
                  </span>
                </div>
                <p style="margin:0 0 12px;font-size:13px;color:#D1D5DB;line-height:1.5;"><?= nl2br(Security::e((string)$issue['message'])) ?></p>
                <form method="post" action="/?action=admin_resolve_issue" style="display:flex;flex-direction:column;gap:10px;margin:0;">
                  <input type="hidden" name="csrf_token" value="<?= $csrf ?>" />
                  <input type="hidden" name="issue_id" value="<?= Security::e((string)$issue['id']) ?>" />
                  <label class="field">
                    <span>Official Admin Reply</span>
                    <textarea name="admin_reply" rows="2" maxlength="1500" placeholder="Write a response visible to the viewer..."><?= Security::e((string)($issue['admin_reply'] ?? '')) ?></textarea>
                  </label>
                  <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
                    <select name="status" aria-label="Issue status">
                      <option value="open" <?= ($issue['status'] ?? '') === 'open' ? 'selected' : '' ?>>Open</option>
                      <option value="in_progress" <?= ($issue['status'] ?? '') === 'in_progress' ? 'selected' : '' ?>>In Progress</option>
                      <option value="resolved" <?= ($issue['status'] ?? '') === 'resolved' ? 'selected' : '' ?>>Resolved</option>
                    </select>
                    <button type="submit" class="btn">Save Reply &amp; Status</button>
                  </div>
                </form>
              </div>
            <?php endforeach; ?>
          </div>
        <?php endif; ?>
      </section>

      <section class="admin-panel" id="admin-activity">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px;">
          <h2 class="section-title" style="margin:0;">
            Library Activity Log
            <span class="section-pill">Primary Admin</span>
            <span style="font-size:13px;font-weight:500;color:#9CA3AF;font-variant-numeric:tabular-nums;">
              (<?= (int)$mediaActivityResult['counts']['all'] ?>)
            </span>
          </h2>
          <form method="get" action="/" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0;">
            <input type="hidden" name="action" value="home" />
            <input type="hidden" name="activity_action" value="<?= Security::e($activityActionFilter) ?>" />
            <input type="search" name="activity_q" value="<?= Security::e($activitySearch) ?>" placeholder="Search title, field, account ID..." aria-label="Search activity log" style="min-width:220px;" />
            <button type="submit" class="btn btn-secondary">Search</button>
            <?php if ($activityActionFilter !== 'all' || $activitySearch !== ''): ?>
              <a class="btn btn-secondary" href="/?action=home#admin-activity">Reset</a>
            <?php endif; ?>
          </form>
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px;">
          <?php
          $activityTabs = [
              'all' => 'All',
              'added' => 'Added',
              'updated' => 'Updated',
              'image_changed' => 'Image Changed',
              'video_uploaded' => 'Video Uploaded',
              'comment_deleted' => 'Comment Moderated',
              'deleted' => 'Deleted',
          ];
          foreach ($activityTabs as $actKey => $actLabel):
              $href = '/?action=home&activity_action=' . urlencode($actKey)
                  . ($activitySearch !== '' ? '&activity_q=' . urlencode($activitySearch) : '')
                  . '#admin-activity';
          ?>
            <a class="btn <?= $activityActionFilter === $actKey ? '' : 'btn-secondary' ?>" href="<?= Security::e($href) ?>">
              <?= Security::e($actLabel) ?>
              <span style="opacity:0.75;font-variant-numeric:tabular-nums;">(<?= (int)($mediaActivityResult['counts'][$actKey] ?? 0) ?>)</span>
            </a>
          <?php endforeach; ?>
        </div>

        <?php if (empty($mediaActivityResult['entries'])): ?>
          <p style="font-size:13px;color:#9CA3AF;margin:0;">
            <?= (int)$mediaActivityResult['counts']['all'] === 0
                ? 'No library modifications recorded yet. Publish, update, or remove a title to populate this log.'
                : 'No activity entries match your active filters.' ?>
          </p>
        <?php else: ?>
          <div class="activity-list">
            <?php foreach ($mediaActivityResult['entries'] as $entry): ?>
              <?php
              $actType = (string)($entry['action_type'] ?? 'updated');
              $actDisplay = $activityTabs[$actType] ?? ucwords(str_replace('_', ' ', $actType));
              $diffs = is_array($entry['changed_fields'] ?? null) ? $entry['changed_fields'] : [];
              $prevImg = !empty($entry['previous_image_url']) ? Security::validateCoverBackdropUrl((string)$entry['previous_image_url']) : null;
              $nextImg = !empty($entry['next_image_url']) ? Security::validateCoverBackdropUrl((string)$entry['next_image_url']) : null;
              ?>
              <div class="activity-row">
                <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;margin-bottom:6px;">
                  <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                    <span class="activity-badge act-<?= Security::e($actType) ?>"><?= Security::e($actDisplay) ?></span>
                    <strong style="font-size:14px;color:#fff;"><?= Security::e((string)$entry['media_title']) ?></strong>
                  </div>
                  <div style="font-size:12px;color:#9CA3AF;font-variant-numeric:tabular-nums;">
                    <?= Security::e((string)$entry['created_at']) ?>
                    &middot; <?= Security::e((string)$entry['admin_profile_name']) ?>
                    &middot; Account ID: <code style="color:#F5F5F7;font-family:monospace;"><?= Security::e((string)$entry['admin_account_id']) ?></code>
                  </div>
                </div>
                <p style="margin:0;font-size:13px;color:#D1D5DB;line-height:1.45;"><?= Security::e((string)$entry['summary']) ?></p>

                <?php if (!empty($entry['image_changed']) && ($prevImg !== null || $nextImg !== null)): ?>
                  <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:10px;">
                    <?php if ($prevImg !== null): ?>
                      <img class="activity-thumb" src="<?= Security::e($prevImg) ?>" alt="Previous cover" referrerpolicy="no-referrer" />
                    <?php endif; ?>
                    <?php if ($prevImg !== null && $nextImg !== null): ?>
                      <span style="color:#6B7280;font-size:14px;" aria-hidden="true">&rarr;</span>
                    <?php endif; ?>
                    <?php if ($nextImg !== null): ?>
                      <img class="activity-thumb" src="<?= Security::e($nextImg) ?>" alt="Updated cover" referrerpolicy="no-referrer" />
                    <?php endif; ?>
                  </div>
                <?php endif; ?>

                <?php if (!empty($diffs)): ?>
                  <div style="overflow-x:auto;">
                    <table class="activity-diff-table">
                      <thead>
                        <tr>
                          <th style="width:150px;">Field</th>
                          <th>Previous</th>
                          <th>New</th>
                        </tr>
                      </thead>
                      <tbody>
                        <?php foreach ($diffs as $diff): ?>
                          <tr>
                            <td style="color:#E5E7EB;font-weight:600;"><?= Security::e((string)($diff['label'] ?? $diff['field'] ?? 'Field')) ?></td>
                            <td style="color:#9CA3AF;font-family:monospace;"><?= Security::e((string)($diff['previousValue'] ?? '—')) ?></td>
                            <td style="color:#FFFFFF;font-family:monospace;"><?= Security::e((string)($diff['nextValue'] ?? '—')) ?></td>
                          </tr>
                        <?php endforeach; ?>
                      </tbody>
                    </table>
                  </div>
                <?php endif; ?>
              </div>
            <?php endforeach; ?>
          </div>
        <?php endif; ?>
      </section>

      <!-- Admin Comment Moderation Panel -->
      <section class="admin-panel" id="admin-moderation">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
          <h2 class="section-title" style="margin:0;">
            Comment Moderation
            <span class="section-pill"><?= (int)($adminCommentsResult['counts']['flagged'] ?? 0) ?> flagged</span>
          </h2>
          <form method="get" action="/" style="display:flex;gap:8px;align-items:center;">
            <input type="hidden" name="action" value="home" />
            <input type="hidden" name="mod_filter" value="<?= Security::e($moderationFilter) ?>" />
            <input type="text" name="mod_q" value="<?= Security::e($moderationSearch) ?>" placeholder="Search comments, titles, authors..." style="width:240px;" />
            <button type="submit" class="btn btn-secondary">Search</button>
          </form>
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px;">
          <a class="btn <?= $moderationFilter === 'all' ? '' : 'btn-secondary' ?>" href="/?action=home&amp;mod_filter=all<?= $moderationSearch !== '' ? '&amp;mod_q=' . urlencode($moderationSearch) : '' ?>#admin-moderation">
            All (<?= (int)($adminCommentsResult['counts']['all'] ?? 0) ?>)
          </a>
          <a class="btn <?= $moderationFilter === 'flagged' ? '' : 'btn-secondary' ?>" href="/?action=home&amp;mod_filter=flagged<?= $moderationSearch !== '' ? '&amp;mod_q=' . urlencode($moderationSearch) : '' ?>#admin-moderation">
            Flagged (<?= (int)($adminCommentsResult['counts']['flagged'] ?? 0) ?>)
          </a>
        </div>

        <?php if (empty($adminCommentsResult['comments'])): ?>
          <p style="font-size:13px;color:#9CA3AF;margin:0;">No household comments match the current moderation filter.</p>
        <?php else: ?>
          <div class="activity-list">
            <?php foreach ($adminCommentsResult['comments'] as $commentRow): ?>
              <div class="activity-row" style="display:flex;justify-content:space-between;gap:14px;align-items:flex-start;flex-wrap:wrap;">
                <div style="flex:1;min-width:240px;">
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                    <strong><?= Security::e((string)$commentRow['profile_name']) ?></strong>
                    <span style="color:#6B7280;font-size:12px;">on <?= Security::e((string)$commentRow['media_title']) ?></span>
                    <?php if ((int)($commentRow['flagged_count'] ?? 0) > 0): ?>
                      <span class="activity-badge act-deleted"><?= (int)$commentRow['flagged_count'] ?> flagged</span>
                    <?php endif; ?>
                    <span style="color:#9CA3AF;font-size:12px;font-variant-numeric:tabular-nums;"><?= Security::e((string)$commentRow['created_at']) ?></span>
                  </div>
                  <p style="margin:0;font-size:13px;color:#E5E7EB;line-height:1.5;"><?= Security::e((string)$commentRow['body']) ?></p>
                </div>
                <form method="post" action="/?action=admin_delete_comment" style="margin:0;">
                  <input type="hidden" name="csrf_token" value="<?= $csrf ?>" />
                  <input type="hidden" name="comment_id" value="<?= Security::e((string)$commentRow['id']) ?>" />
                  <button type="submit" class="btn btn-secondary" style="color:#FCA5A5;border-color:rgba(229,9,20,0.45);">Delete</button>
                </form>
              </div>
            <?php endforeach; ?>
          </div>
        <?php endif; ?>
      </section>

      <!-- Admin View & Rating Analytics Summary -->
      <?php $analyticsData = CatalogController::getAdminAnalytics($userId, $activeProfile); ?>
      <?php if (!empty($analyticsData['ok'])): ?>
        <?php $asum = $analyticsData['summary']; ?>
        <section class="admin-panel" id="admin-analytics">
          <h2 class="section-title" style="margin-top:0;">
            Library Analytics
            <span class="section-pill"><?= (int)$asum['total_titles'] ?> titles · <?= (int)$asum['total_episodes'] ?> episodes</span>
          </h2>
          <div class="admin-grid" style="margin-bottom:16px;">
            <div class="activity-row">
              <div style="font-size:11px;color:#9CA3AF;text-transform:uppercase;letter-spacing:0.06em;">Total Views</div>
              <div style="font-size:22px;font-weight:700;color:#fff;font-variant-numeric:tabular-nums;"><?= number_format((int)$asum['total_views']) ?></div>
            </div>
            <div class="activity-row">
              <div style="font-size:11px;color:#9CA3AF;text-transform:uppercase;letter-spacing:0.06em;">Completion Rate</div>
              <div style="font-size:22px;font-weight:700;color:#fff;font-variant-numeric:tabular-nums;"><?= (int)$asum['completion_rate'] ?>%</div>
            </div>
            <div class="activity-row">
              <div style="font-size:11px;color:#9CA3AF;text-transform:uppercase;letter-spacing:0.06em;">Avg Household Rating</div>
              <div style="font-size:22px;font-weight:700;color:#FBBF24;font-variant-numeric:tabular-nums;"><?= $asum['average_rating'] !== null ? number_format((float)$asum['average_rating'], 1) . ' / 5' : '—' ?></div>
            </div>
          </div>
          <?php if (!empty($analyticsData['top_watched'])): ?>
            <div class="activity-list">
              <?php foreach ($analyticsData['top_watched'] as $tw): ?>
                <div class="activity-row" style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
                  <strong><?= Security::e((string)$tw['title']) ?></strong>
                  <span style="color:#9CA3AF;font-size:12px;font-variant-numeric:tabular-nums;"><?= number_format((int)$tw['view_count']) ?> views</span>
                </div>
              <?php endforeach; ?>
            </div>
          <?php endif; ?>
        </section>
      <?php endif; ?>

      <!-- Admin Parental Controls, Genre Blocks, Daily Limits & Kids Lock -->
      <?php $householdProfiles = ProfileController::listHouseholdProfiles($userId); ?>
      <section class="admin-panel" id="admin-parental">
        <h2 class="section-title" style="margin-top:0;">
          Parental Controls, Genre Blocks &amp; Daily Screen-Time
          <span class="section-pill">Primary Admin</span>
        </h2>
        <div style="display:flex;flex-direction:column;gap:16px;">
          <?php foreach ($householdProfiles as $hp): ?>
            <?php
            $hpGenres = is_array($hp['blocked_genres'] ?? null) ? $hp['blocked_genres'] : [];
            $hpMediaIds = is_array($hp['blocked_media_ids'] ?? null) ? $hp['blocked_media_ids'] : [];
            $hpUsedMin = (int)floor(((int)($hp['daily_watch_seconds'] ?? 0)) / 60);
            ?>
            <form method="post" action="/?action=update_parental_controls" style="background:#0B0D12;border:1px solid rgba(255,255,255,0.1);border-radius:10px;padding:16px;display:flex;flex-direction:column;gap:12px;">
              <input type="hidden" name="csrf_token" value="<?= $csrf ?>" />
              <input type="hidden" name="target_profile_id" value="<?= Security::e((string)$hp['id']) ?>" />
              <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                  <strong style="font-size:15px;"><?= Security::e((string)$hp['name']) ?></strong>
                  <?php if ((int)$hp['is_kids'] === 1): ?><span class="section-pill">Kids Profile</span><?php endif; ?>
                  <?php if ((int)$hp['is_primary'] === 1): ?><span class="section-pill">Primary Admin</span><?php endif; ?>
                </div>
                <span style="font-size:12px;color:#9CA3AF;font-variant-numeric:tabular-nums;">
                  Today: <?= $hpUsedMin ?>m<?= !empty($hp['daily_limit_minutes']) ? ' / ' . (int)$hp['daily_limit_minutes'] . 'm limit' : ' (Unlimited)' ?>
                </span>
              </div>

              <div class="admin-grid">
                <label class="field">
                  <span>Max Maturity Rating</span>
                  <select name="max_rating" <?= (int)$hp['is_kids'] === 1 ? 'disabled' : '' ?>>
                    <?php foreach (['G', 'PG', 'PG-13', 'R'] as $rOpt): ?>
                      <option value="<?= $rOpt ?>" <?= ((string)$hp['max_rating']) === $rOpt ? 'selected' : '' ?>><?= $rOpt ?></option>
                    <?php endforeach; ?>
                  </select>
                </label>
                <label class="field">
                  <span>Daily Watch Limit</span>
                  <select name="daily_limit_minutes">
                    <option value="" <?= empty($hp['daily_limit_minutes']) ? 'selected' : '' ?>>Unlimited</option>
                    <?php foreach ([15, 30, 45, 60, 90, 120, 180] as $mins): ?>
                      <option value="<?= $mins ?>" <?= ((int)($hp['daily_limit_minutes'] ?? 0)) === $mins ? 'selected' : '' ?>><?= $mins ?> min / day</option>
                    <?php endforeach; ?>
                  </select>
                </label>
                <?php if ((int)$hp['is_kids'] === 1): ?>
                  <label class="field">
                    <span>Kids Exit PIN (4–6 digits)</span>
                    <input type="password" name="kids_exit_pin" inputmode="numeric" maxlength="6" placeholder="<?= !empty($hp['has_kids_exit_pin']) ? 'PIN configured (leave blank to keep)' : 'Set 4–6 digit PIN' ?>" />
                  </label>
                <?php endif; ?>
              </div>

              <div>
                <div style="font-size:12px;color:#9CA3AF;margin-bottom:6px;">Blocked Genres</div>
                <div style="display:flex;flex-wrap:wrap;gap:10px;">
                  <?php foreach (['Sci-Fi', 'Thriller & Noir', 'Drama', 'Documentary', 'Animation', 'Family'] as $gOpt): ?>
                    <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:#E5E7EB;">
                      <input type="checkbox" name="blocked_genres[]" value="<?= Security::e($gOpt) ?>" <?= in_array($gOpt, $hpGenres, true) ? 'checked' : '' ?> />
                      <?= Security::e($gOpt) ?>
                    </label>
                  <?php endforeach; ?>
                </div>
              </div>

              <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:center;">
                <?php if ((int)$hp['is_kids'] === 1): ?>
                  <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:#E5E7EB;">
                    <input type="checkbox" name="kids_exit_pin_required" value="1" <?= !empty($hp['kids_exit_pin_required']) ? 'checked' : '' ?> />
                    Require PIN to exit Kids profile
                  </label>
                <?php endif; ?>
                <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:#E5E7EB;">
                  <input type="checkbox" name="reset_daily_watch" value="1" />
                  Reset today&apos;s watch timer
                </label>
                <button type="submit" class="btn" style="margin-left:auto;">Save Rules for <?= Security::e((string)$hp['name']) ?></button>
              </div>
            </form>
          <?php endforeach; ?>
        </div>
      </section>

      <!-- Admin WebVTT / SRT Subtitle Track Manager -->
      <section class="admin-panel" id="admin-subtitles">
        <h2 class="section-title" style="margin-top:0;">
          WebVTT / SRT Subtitle Track Manager
          <span class="section-pill">Primary Admin</span>
        </h2>
        <form method="post" action="/?action=admin_save_subtitle" enctype="multipart/form-data" style="display:flex;flex-direction:column;gap:12px;">
          <input type="hidden" name="csrf_token" value="<?= $csrf ?>" />
          <div class="admin-grid">
            <label class="field">
              <span>Title *</span>
              <select name="media_id" required>
                <?php foreach ($catalog as $subMedia): ?>
                  <option value="<?= Security::e((string)$subMedia['id']) ?>"><?= Security::e((string)$subMedia['title']) ?></option>
                <?php endforeach; ?>
              </select>
            </label>
            <label class="field">
              <span>Track Code *</span>
              <select name="code">
                <option value="en-cc">en-cc (English [CC])</option>
                <option value="es">es (Español)</option>
                <option value="fr">fr (Français)</option>
              </select>
            </label>
            <label class="field">
              <span>Track Label</span>
              <input type="text" name="label" maxlength="48" placeholder="English [CC]" />
            </label>
            <label class="field">
              <span>Upload .vtt or .srt File</span>
              <input type="file" name="subtitle_file" accept=".vtt,.srt,text/vtt" />
            </label>
          </div>
          <label class="field">
            <span>Or Paste WebVTT / SRT Cues</span>
            <textarea name="content" rows="4" placeholder="WEBVTT&#10;&#10;00:00:01.000 --> 00:00:04.500&#10;Atmospheric synth swells across the tundra."></textarea>
          </label>
          <div>
            <button type="submit" class="btn">Save Subtitle Track</button>
          </div>
        </form>
      </section>
    <?php endif; ?>

    <!-- Household Movie Night Overlap Finder -->
    <?php
    $nightAllProfiles = ProfileController::listHouseholdProfiles($userId);
    $nightSelectedIds = is_array($_GET['mn_profiles'] ?? null)
        ? array_values(array_filter(array_map('strval', $_GET['mn_profiles'])))
        : [];
    $movieNightData = CatalogController::findMovieNightMatches($userId, $activeProfile, $nightSelectedIds);
    ?>
    <section class="admin-panel" id="movie-night">
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px;">
        <h2 class="section-title" style="margin:0;">
          Household Movie Night Overlap Finder
          <span class="section-pill">Ceiling <?= Security::e((string)$movieNightData['strictest_max_rating']) ?></span>
        </h2>
      </div>
      <form method="get" action="/" style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin-bottom:16px;">
        <input type="hidden" name="action" value="home" />
        <?php $checkedIds = array_column($movieNightData['selected_profiles'], 'id'); ?>
        <?php foreach ($nightAllProfiles as $np): ?>
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:#E5E7EB;">
            <input type="checkbox" name="mn_profiles[]" value="<?= Security::e((string)$np['id']) ?>" <?= in_array((string)$np['id'], $checkedIds, true) ? 'checked' : '' ?> />
            <?= Security::e((string)$np['name']) ?> (<?= Security::e((string)$np['max_rating']) ?>)
          </label>
        <?php endforeach; ?>
        <button type="submit" class="btn btn-secondary">Find Shared Picks</button>
      </form>
      <?php if (empty($movieNightData['matches'])): ?>
        <p style="font-size:13px;color:#9CA3AF;margin:0;">No titles satisfy all selected profiles&apos; rating and block settings.</p>
      <?php else: ?>
        <div class="grid">
          <?php foreach (array_slice($movieNightData['matches'], 0, 6) as $mn): ?>
            <?php $mnMedia = $mn['media']; ?>
            <article class="card">
              <div class="card-media">
                <img src="<?= Security::e((string)$mnMedia['backdrop_url']) ?>" alt="<?= Security::e((string)$mnMedia['title']) ?>" loading="lazy" />
              </div>
              <div class="card-body">
                <h3><?= Security::e((string)$mnMedia['title']) ?></h3>
                <p class="card-meta"><?= (int)$mn['matched_profile_count'] ?> profile overlap(s) &middot; <?= Security::e((string)$mnMedia['maturity_rating']) ?></p>
                <div class="card-actions">
                  <a class="btn" href="/?action=watch&amp;id=<?= urlencode((string)$mnMedia['id']) ?>">Watch Together</a>
                  <a class="btn btn-secondary" href="/?action=detail&amp;id=<?= urlencode((string)$mnMedia['id']) ?>">Details</a>
                </div>
              </div>
            </article>
          <?php endforeach; ?>
        </div>
      <?php endif; ?>
    </section>

    <!-- Profile Watch Stats & Top Genres Summary -->
    <?php $profileStatsPayload = ProfileController::getProfileStats($userId, $activeProfile); ?>
    <?php $pStats = $profileStatsPayload['stats']; ?>
    <section class="admin-panel" id="profile-stats">
      <h2 class="section-title" style="margin-top:0;">
        <?= Security::e((string)$activeProfile['name']) ?> &mdash; Viewing Stats &amp; Top Genres
        <span class="section-pill">Profile Insights</span>
      </h2>
      <div class="admin-grid" style="margin-bottom:14px;">
        <div class="activity-row">
          <div style="font-size:11px;color:#9CA3AF;text-transform:uppercase;letter-spacing:0.06em;">Total Watch Time</div>
          <div style="font-size:20px;font-weight:700;color:#fff;font-variant-numeric:tabular-nums;"><?= (int)floor(((int)$pStats['total_watch_seconds']) / 60) ?>m</div>
        </div>
        <div class="activity-row">
          <div style="font-size:11px;color:#9CA3AF;text-transform:uppercase;letter-spacing:0.06em;">Titles Watched</div>
          <div style="font-size:20px;font-weight:700;color:#fff;font-variant-numeric:tabular-nums;"><?= (int)$pStats['titles_watched'] ?> (<?= (int)$pStats['completed_count'] ?> completed)</div>
        </div>
        <div class="activity-row">
          <div style="font-size:11px;color:#9CA3AF;text-transform:uppercase;letter-spacing:0.06em;">Bookmarks &amp; Ratings</div>
          <div style="font-size:20px;font-weight:700;color:#fff;font-variant-numeric:tabular-nums;"><?= (int)$pStats['bookmarks_count'] ?> bookmarks &middot; <?= (int)$pStats['ratings_count'] ?> ratings</div>
        </div>
        <?php if (!empty($pStats['daily_limit_minutes'])): ?>
          <div class="activity-row">
            <div style="font-size:11px;color:#9CA3AF;text-transform:uppercase;letter-spacing:0.06em;">Daily Screen-Time</div>
            <div style="font-size:20px;font-weight:700;color:<?= !empty($pStats['daily_limit_reached']) ? '#FCA5A5' : '#6EE7B7' ?>;font-variant-numeric:tabular-nums;">
              <?= (int)floor(((int)$pStats['daily_watch_seconds']) / 60) ?>m / <?= (int)$pStats['daily_limit_minutes'] ?>m
            </div>
          </div>
        <?php endif; ?>
      </div>
      <?php if (!empty($pStats['top_genres'])): ?>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:16px;">
          <span style="font-size:12px;color:#9CA3AF;">Top Genres:</span>
          <?php foreach ($pStats['top_genres'] as $tg): ?>
            <span class="section-pill" style="color:#F5F5F7;"><?= Security::e((string)$tg['genre']) ?> &middot; <?= (int)$tg['count'] ?></span>
          <?php endforeach; ?>
        </div>
      <?php endif; ?>

      <form method="post" action="/?action=update_profile" style="display:flex;flex-wrap:wrap;gap:14px;align-items:center;padding-top:12px;border-top:1px solid rgba(255,255,255,0.1);">
        <input type="hidden" name="csrf_token" value="<?= $csrf ?>" />
        <input type="hidden" name="name" value="<?= Security::e((string)$activeProfile['name']) ?>" />
        <input type="hidden" name="avatar_key" value="<?= Security::e((string)$activeProfile['avatar_key']) ?>" />
        <input type="hidden" name="auto_skip_intro" value="0" />
        <input type="hidden" name="auto_play_trailers" value="0" />
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;color:#E5E7EB;">
          <input type="checkbox" name="auto_skip_intro" value="1" <?= !empty($activeProfile['auto_skip_intro']) ? 'checked' : '' ?> />
          Auto-Skip Intro during playback
        </label>
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;color:#E5E7EB;">
          <input type="checkbox" name="auto_play_trailers" value="1" <?= !empty($activeProfile['auto_play_trailers']) ? 'checked' : '' ?> />
          Auto-Play Trailers in Hero &amp; Details
        </label>
        <button type="submit" class="btn btn-secondary">Save Automation Preferences</button>
      </form>
    </section>

    <!-- Household Watch Party Rooms -->
    <section class="admin-panel" id="watch-party">
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px;">
        <h2 class="section-title" style="margin:0;">
          Household Watch Party Rooms
          <span class="section-pill"><?= count($watchParties) ?> Active</span>
        </h2>
        <form method="get" action="/" style="display:flex;gap:8px;align-items:center;margin:0;">
          <input type="hidden" name="action" value="home" />
          <input type="text" name="party" maxlength="8" placeholder="Enter 6-char room code" style="width:180px;text-transform:uppercase;" required />
          <button type="submit" class="btn">Join Room</button>
        </form>
      </div>
      <form method="post" action="/?action=watch_party_create" style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:14px;">
        <input type="hidden" name="csrf_token" value="<?= $csrf ?>" />
        <select name="media_id" required style="min-width:220px;">
          <?php foreach ($catalog as $wpOpt): ?>
            <option value="<?= Security::e((string)$wpOpt['id']) ?>"><?= Security::e((string)$wpOpt['title']) ?></option>
          <?php endforeach; ?>
        </select>
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:#D1D5DB;">
          <input type="checkbox" name="host_only_control" value="1" />
          Host-only playback control
        </label>
        <button type="submit" class="btn">Host New Watch Party</button>
      </form>
      <?php if (empty($watchParties)): ?>
        <p style="font-size:13px;color:#9CA3AF;margin:0;">No active household Watch Parties yet. Host one above to share a 6-character code.</p>
      <?php else: ?>
        <div class="grid">
          <?php foreach ($watchParties as $wpRoom): ?>
            <article class="card">
              <div class="card-body">
                <h3><?= Security::e((string)$wpRoom['media_title']) ?></h3>
                <p class="card-meta">Code: <strong><?= Security::e((string)$wpRoom['code']) ?></strong> &middot; Host: <?= Security::e((string)$wpRoom['host_profile_name']) ?></p>
                <div class="card-actions">
                  <a class="btn" href="/?action=watch&amp;id=<?= urlencode((string)$wpRoom['media_id']) ?>&amp;party=<?= urlencode((string)$wpRoom['code']) ?>">Join Synced Stream</a>
                </div>
              </div>
            </article>
          <?php endforeach; ?>
        </div>
      <?php endif; ?>
    </section>

    <!-- Viewer Support & Issue Reporting Section (All Active Profiles) -->
    <section class="admin-panel" id="support-issues">
      <h2 class="section-title" style="margin-top:0;">
        Viewer Support &amp; Issue Reporting
        <span class="section-pill"><?= Security::e((string)$activeProfile['name']) ?></span>
      </h2>
      <form method="post" action="/?action=submit_issue" style="display:flex;flex-direction:column;gap:12px;margin-bottom:20px;">
        <input type="hidden" name="csrf_token" value="<?= $csrf ?>" />
        <div class="admin-grid">
          <label class="field">
            <span>Category</span>
            <select name="category">
              <option value="playback" <?= $detailItem ? 'selected' : '' ?>>Playback &amp; Video</option>
              <option value="subtitles_audio">Subtitles &amp; Audio</option>
              <option value="catalog">Catalog &amp; Artwork</option>
              <option value="account">Profile &amp; Account</option>
              <option value="feedback" <?= !$detailItem ? 'selected' : '' ?>>General Feedback</option>
            </select>
          </label>
          <label class="field">
            <span>Related Title (Optional)</span>
            <select name="media_id">
              <option value="">General / No specific title</option>
              <?php foreach ($catalog as $cItem): ?>
                <?php if (Security::isRatingAllowed((string)$cItem['maturity_rating'], (string)$activeProfile['max_rating'])): ?>
                  <option value="<?= Security::e((string)$cItem['id']) ?>" <?= ($detailItem && (string)$detailItem['id'] === (string)$cItem['id']) ? 'selected' : '' ?>>
                    <?= Security::e((string)$cItem['title']) ?> (<?= (int)$cItem['release_year'] ?>)
                  </option>
                <?php endif; ?>
              <?php endforeach; ?>
            </select>
          </label>
          <label class="field">
            <span>Subject *</span>
            <input type="text" name="subject" required minlength="3" maxlength="120" value="<?= $detailItem ? Security::e('Issue with "' . (string)$detailItem['title'] . '"') : '' ?>" placeholder="Short summary of your issue" />
          </label>
        </div>
        <label class="field">
          <span>Details *</span>
          <textarea name="message" rows="3" required minlength="8" maxlength="1500" placeholder="Describe the problem or suggestion..."></textarea>
        </label>
        <div>
          <button type="submit" class="btn">Submit Report</button>
        </div>
      </form>

      <?php if (!empty($userIssues)): ?>
        <div style="display:flex;flex-direction:column;gap:12px;">
          <?php foreach ($userIssues as $vIssue): ?>
            <div style="background:#0B0D12;border:1px solid rgba(255,255,255,0.1);border-radius:10px;padding:12px;">
              <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;margin-bottom:6px;">
                <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                  <span class="badge-rating"><?= Security::e(ucwords(str_replace('_', ' ', (string)$vIssue['status']))) ?></span>
                  <strong style="font-size:13px;"><?= Security::e((string)$vIssue['subject']) ?></strong>
                </div>
                <span style="font-size:11px;color:#9CA3AF;"><?= Security::e((string)$vIssue['created_at']) ?></span>
              </div>
              <p style="margin:0;font-size:12px;color:#D1D5DB;line-height:1.45;"><?= nl2br(Security::e((string)$vIssue['message'])) ?></p>
              <?php if (!empty($vIssue['admin_reply'])): ?>
                <div class="explanation-box" style="margin-top:10px;border-radius:6px;">
                  <h4>Official Reply<?= !empty($vIssue['resolved_by_name']) ? ' from ' . Security::e((string)$vIssue['resolved_by_name']) : '' ?></h4>
                  <p style="margin:0;"><?= nl2br(Security::e((string)$vIssue['admin_reply'])) ?></p>
                </div>
              <?php endif; ?>
            </div>
          <?php endforeach; ?>
        </div>
      <?php endif; ?>
    </section>
  <?php endif; ?>
</div>
</body>
</html>
