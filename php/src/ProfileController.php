<?php
declare(strict_types=1);

namespace KinoVault;

final class ProfileController
{
    private const ALLOWED_AVATARS = ['crimson', 'obsidian', 'cobalt', 'amber', 'emerald', 'silver'];

    private static function hydrateProfileRow(array $row): array
    {
        $blockedGenres = json_decode((string)($row['blocked_genres_json'] ?? '[]'), true);
        $blockedMediaIds = json_decode((string)($row['blocked_media_ids_json'] ?? '[]'), true);
        $today = gmdate('Y-m-d');
        $watchDate = isset($row['daily_watch_date']) && $row['daily_watch_date'] !== null ? (string)$row['daily_watch_date'] : '';
        $watchSec = ($watchDate === $today) ? max(0, (int)($row['daily_watch_seconds'] ?? 0)) : 0;

        $row['blocked_genres'] = is_array($blockedGenres) ? array_values(array_filter($blockedGenres, 'is_string')) : [];
        $row['blocked_media_ids'] = is_array($blockedMediaIds) ? array_values(array_filter($blockedMediaIds, 'is_string')) : [];
        $row['daily_limit_minutes'] = $row['daily_limit_minutes'] !== null ? (int)$row['daily_limit_minutes'] : null;
        $row['daily_watch_seconds'] = $watchSec;
        $row['daily_watch_date'] = $today;
        $row['kids_exit_pin_required'] = (int)($row['kids_exit_pin_required'] ?? 0) === 1;
        $row['has_kids_exit_pin'] = (int)($row['has_kids_exit_pin'] ?? 0) === 1;
        $row['has_pin'] = (int)($row['has_pin'] ?? 0) === 1;
        $row['auto_skip_intro'] = (int)($row['auto_skip_intro'] ?? 0) === 1;
        $row['auto_play_trailers'] = (int)($row['auto_play_trailers'] ?? 0) === 1;
        unset($row['blocked_genres_json'], $row['blocked_media_ids_json']);
        return $row;
    }

    public static function getActiveProfile(string $userId, string $profileId): ?array
    {
        $pdo = Database::connection();
        $stmt = $pdo->prepare(
            'SELECT id, user_id, name, avatar_key, is_kids, max_rating, (pin_hash IS NOT NULL) AS has_pin,
                    is_primary, default_subtitle_code, auto_skip_intro, auto_play_trailers,
                    blocked_genres_json, blocked_media_ids_json,
                    daily_limit_minutes, daily_watch_seconds, daily_watch_date,
                    kids_exit_pin_required, (kids_exit_pin_hash IS NOT NULL) AS has_kids_exit_pin
             FROM user_profiles
             WHERE id = :pid AND user_id = :uid
             LIMIT 1'
        );
        $stmt->execute([':pid' => $profileId, ':uid' => $userId]);
        $row = $stmt->fetch();
        return $row ? self::hydrateProfileRow($row) : null;
    }

    public static function listHouseholdProfiles(string $userId): array
    {
        $pdo = Database::connection();
        $stmt = $pdo->prepare(
            'SELECT id, user_id, name, avatar_key, is_kids, max_rating, (pin_hash IS NOT NULL) AS has_pin,
                    is_primary, default_subtitle_code, auto_skip_intro, auto_play_trailers,
                    blocked_genres_json, blocked_media_ids_json,
                    daily_limit_minutes, daily_watch_seconds, daily_watch_date,
                    kids_exit_pin_required, (kids_exit_pin_hash IS NOT NULL) AS has_kids_exit_pin
             FROM user_profiles
             WHERE user_id = :uid
             ORDER BY is_primary DESC, created_at ASC'
        );
        $stmt->execute([':uid' => $userId]);
        $rows = $stmt->fetchAll() ?: [];
        return array_map([self::class, 'hydrateProfileRow'], $rows);
    }

    public static function isDailyLimitReached(array $profile): bool
    {
        $limitMin = $profile['daily_limit_minutes'] ?? null;
        if ($limitMin === null || (int)$limitMin <= 0) {
            return false;
        }
        $today = gmdate('Y-m-d');
        $watchDate = (string)($profile['daily_watch_date'] ?? '');
        $watchSec = ($watchDate === $today) ? max(0, (int)($profile['daily_watch_seconds'] ?? 0)) : 0;
        return $watchSec >= ((int)$limitMin * 60);
    }

    public static function getMediaGenres(string $mediaId): array
    {
        $pdo = Database::connection();
        $stmt = $pdo->prepare(
            'SELECT g.name
             FROM media_genres mg
             INNER JOIN genres g ON g.id = mg.genre_id
             WHERE mg.media_id = ?'
        );
        $stmt->execute([$mediaId]);
        return $stmt->fetchAll(\PDO::FETCH_COLUMN) ?: [];
    }

    public static function isMediaBlockedForProfile(array $profile, array $media, ?array $mediaGenres = null): bool
    {
        if (!Security::isRatingAllowed((string)$media['maturity_rating'], (string)$profile['max_rating'])) {
            return true;
        }
        $blockedIds = is_array($profile['blocked_media_ids'] ?? null) ? $profile['blocked_media_ids'] : [];
        if (in_array((string)$media['id'], $blockedIds, true)) {
            return true;
        }
        $blockedGenres = is_array($profile['blocked_genres'] ?? null) ? $profile['blocked_genres'] : [];
        if (!empty($blockedGenres)) {
            $genres = $mediaGenres ?? self::getMediaGenres((string)$media['id']);
            foreach ($genres as $g) {
                if (in_array($g, $blockedGenres, true)) {
                    return true;
                }
            }
        }
        return false;
    }

    public static function verifyKidsExitPin(string $userId, string $kidsProfileId, ?string $pin): array
    {
        $pdo = Database::connection();
        $stmt = $pdo->prepare(
            'SELECT id, name, is_kids, kids_exit_pin_required, kids_exit_pin_hash,
                    failed_kids_exit_pin_attempts, kids_exit_pin_locked_until
             FROM user_profiles
             WHERE id = :pid AND user_id = :uid
             LIMIT 1'
        );
        $stmt->execute([':pid' => $kidsProfileId, ':uid' => $userId]);
        $kids = $stmt->fetch();

        if (!$kids || (int)$kids['is_kids'] !== 1 || (int)$kids['kids_exit_pin_required'] !== 1) {
            return ['ok' => true, 'status' => 200];
        }

        if ($kids['kids_exit_pin_locked_until'] !== null && strtotime((string)$kids['kids_exit_pin_locked_until']) > time()) {
            return ['ok' => false, 'status' => 429, 'error' => 'Kids exit PIN locked due to repeated failed attempts. Try again later.', 'kids_exit_pin_required' => true];
        }

        $targetHash = $kids['kids_exit_pin_hash'];
        if ($targetHash === null) {
            $pStmt = $pdo->prepare('SELECT pin_hash FROM user_profiles WHERE user_id = :uid AND is_primary = 1 LIMIT 1');
            $pStmt->execute([':uid' => $userId]);
            $targetHash = $pStmt->fetchColumn() ?: null;
        }

        if ($targetHash === null) {
            return ['ok' => false, 'status' => 403, 'error' => 'No parent exit PIN is configured for Kids Lock.', 'kids_exit_pin_required' => true];
        }

        if (!is_string($pin) || !preg_match('/^\d{4,6}$/', trim($pin))) {
            return ['ok' => false, 'status' => 403, 'error' => 'Parent 4–6 digit PIN required to exit Kids profile.', 'kids_exit_pin_required' => true];
        }

        if (!Security::verifyPassword(trim($pin), (string)$targetHash)) {
            $attempts = (int)$kids['failed_kids_exit_pin_attempts'] + 1;
            if ($attempts >= 5) {
                $pdo->prepare(
                    'UPDATE user_profiles SET failed_kids_exit_pin_attempts = 0, kids_exit_pin_locked_until = DATE_ADD(UTC_TIMESTAMP(), INTERVAL 5 MINUTE) WHERE id = :pid'
                )->execute([':pid' => $kidsProfileId]);
                return ['ok' => false, 'status' => 429, 'error' => 'Too many failed Kids exit PIN attempts. Locked for 5 minutes.', 'kids_exit_pin_required' => true];
            }
            $pdo->prepare('UPDATE user_profiles SET failed_kids_exit_pin_attempts = :a WHERE id = :pid')
                ->execute([':a' => $attempts, ':pid' => $kidsProfileId]);
            return ['ok' => false, 'status' => 403, 'error' => 'Incorrect parent PIN to exit Kids profile.', 'kids_exit_pin_required' => true];
        }

        $pdo->prepare('UPDATE user_profiles SET failed_kids_exit_pin_attempts = 0, kids_exit_pin_locked_until = NULL WHERE id = :pid')
            ->execute([':pid' => $kidsProfileId]);
        return ['ok' => true, 'status' => 200];
    }

    public static function lockActiveProfile(string $userId, ?string $activeProfileId, ?string $kidsExitPin = null): array
    {
        if ($activeProfileId !== null && $activeProfileId !== '') {
            $check = self::verifyKidsExitPin($userId, $activeProfileId, $kidsExitPin);
            if (!$check['ok']) {
                return $check;
            }
        }
        $_SESSION['active_profile_id'] = null;
        $_SESSION['unlocked_profiles'] = [];
        return ['ok' => true, 'status' => 200];
    }

    public static function selectProfile(string $userId, string $profileId, ?string $pin = null, ?string $kidsExitPin = null): array
    {
        $pdo = Database::connection();

        $currentActiveId = $_SESSION['active_profile_id'] ?? null;
        if (is_string($currentActiveId) && $currentActiveId !== '' && $currentActiveId !== $profileId) {
            $kidsCheck = self::verifyKidsExitPin($userId, $currentActiveId, $kidsExitPin ?? $pin);
            if (!$kidsCheck['ok']) {
                return $kidsCheck;
            }
        }

        $stmt = $pdo->prepare(
            'SELECT id, name, pin_hash, failed_pin_attempts, pin_locked_until
             FROM user_profiles
             WHERE id = :pid AND user_id = :uid
             LIMIT 1'
        );
        $stmt->execute([':pid' => $profileId, ':uid' => $userId]);
        $profile = $stmt->fetch();

        if (!$profile) {
            return ['ok' => false, 'status' => 404, 'error' => 'Profile not found.'];
        }

        $unlocked = $_SESSION['unlocked_profiles'] ?? [];
        if ($profile['pin_hash'] !== null && !in_array($profileId, $unlocked, true)) {
            if ($profile['pin_locked_until'] !== null && strtotime($profile['pin_locked_until']) > time()) {
                return ['ok' => false, 'status' => 429, 'error' => 'PIN locked due to failed attempts. Try again later.'];
            }
            if (!is_string($pin) || !preg_match('/^\d{4,6}$/', $pin)) {
                return ['ok' => false, 'status' => 403, 'error' => '4–6 digit profile PIN required.', 'pin_required' => true];
            }
            if (!Security::verifyPassword($pin, $profile['pin_hash'])) {
                $attempts = (int)$profile['failed_pin_attempts'] + 1;
                if ($attempts >= 5) {
                    $pdo->prepare(
                        'UPDATE user_profiles SET failed_pin_attempts = 0, pin_locked_until = DATE_ADD(UTC_TIMESTAMP(), INTERVAL 5 MINUTE) WHERE id = :pid'
                    )->execute([':pid' => $profileId]);
                    return ['ok' => false, 'status' => 429, 'error' => 'Too many failed PIN attempts. Locked for 5 minutes.'];
                }
                $pdo->prepare('UPDATE user_profiles SET failed_pin_attempts = :a WHERE id = :pid')
                    ->execute([':a' => $attempts, ':pid' => $profileId]);
                return ['ok' => false, 'status' => 403, 'error' => 'Incorrect PIN.', 'pin_required' => true];
            }

            $pdo->prepare('UPDATE user_profiles SET failed_pin_attempts = 0, pin_locked_until = NULL WHERE id = :pid')
                ->execute([':pid' => $profileId]);
            $_SESSION['unlocked_profiles'][] = $profileId;
        }

        $_SESSION['active_profile_id'] = $profileId;
        return ['ok' => true, 'status' => 200];
    }

    public static function updateBasicInfo(
        string $userId,
        string $profileId,
        string $name,
        string $avatarKey,
        ?string $displayName = null,
        ?string $defaultSubtitleCode = null,
        bool $updateSubtitlePref = false,
        ?bool $autoSkipIntro = null,
        ?bool $autoPlayTrailers = null
    ): array {
        $cleanName = trim(strip_tags($name));
        if (mb_strlen($cleanName) < 1 || mb_strlen($cleanName) > 24) {
            return ['ok' => false, 'status' => 400, 'error' => 'Profile name must be 1–24 characters.'];
        }
        if (!in_array($avatarKey, self::ALLOWED_AVATARS, true)) {
            $avatarKey = 'silver';
        }

        $pdo = Database::connection();
        $profile = self::getActiveProfile($userId, $profileId);
        if (!$profile) {
            return ['ok' => false, 'status' => 404, 'error' => 'Profile not found.'];
        }

        $sets = ['name = :name', 'avatar_key = :avatar'];
        $params = [
            ':name' => $cleanName,
            ':avatar' => $avatarKey,
            ':pid' => $profileId,
            ':uid' => $userId,
        ];

        if ($updateSubtitlePref) {
            $subVal = null;
            if ($defaultSubtitleCode !== null && trim($defaultSubtitleCode) !== '') {
                $candidate = strtolower(trim($defaultSubtitleCode));
                if ($candidate === 'off') {
                    $subVal = 'off';
                } elseif (preg_match('/^[a-z]{2,3}(-[a-z]{2})?$/', $candidate)) {
                    $subVal = $candidate;
                } else {
                    return ['ok' => false, 'status' => 400, 'error' => 'Invalid subtitle language code.'];
                }
            }
            $sets[] = 'default_subtitle_code = :sub';
            $params[':sub'] = $subVal;
        }

        if ($autoSkipIntro !== null) {
            $sets[] = 'auto_skip_intro = :asi';
            $params[':asi'] = $autoSkipIntro ? 1 : 0;
        }
        if ($autoPlayTrailers !== null) {
            $sets[] = 'auto_play_trailers = :apt';
            $params[':apt'] = $autoPlayTrailers ? 1 : 0;
        }

        $pdo->prepare(
            'UPDATE user_profiles SET ' . implode(', ', $sets) . ' WHERE id = :pid AND user_id = :uid'
        )->execute($params);

        if ($displayName !== null && (int)$profile['is_primary'] === 1) {
            $cleanHousehold = trim(strip_tags($displayName));
            if (mb_strlen($cleanHousehold) >= 2 && mb_strlen($cleanHousehold) <= 40) {
                $pdo->prepare('UPDATE users SET display_name = :dn WHERE id = :uid')
                    ->execute([':dn' => $cleanHousehold, ':uid' => $userId]);
            }
        }

        return ['ok' => true, 'status' => 200];
    }

    public static function updateParentalControls(
        string $userId,
        array $adminProfile,
        string $targetProfileId,
        array $input
    ): array {
        if ((int)($adminProfile['is_primary'] ?? 0) !== 1 || (int)($adminProfile['is_kids'] ?? 0) === 1) {
            return ['ok' => false, 'status' => 403, 'error' => 'Primary household admin profile required.'];
        }

        $pdo = Database::connection();
        $stmt = $pdo->prepare('SELECT * FROM user_profiles WHERE id = :pid AND user_id = :uid LIMIT 1');
        $stmt->execute([':pid' => $targetProfileId, ':uid' => $userId]);
        $target = $stmt->fetch();
        if (!$target) {
            return ['ok' => false, 'status' => 404, 'error' => 'Target profile not found.'];
        }

        $isKids = (int)$target['is_kids'] === 1;
        $maxRating = (string)$target['max_rating'];
        if (array_key_exists('max_rating', $input) && is_string($input['max_rating'])) {
            $cand = (string)$input['max_rating'];
            if (!array_key_exists($cand, Security::MATURITY_ORDER)) {
                return ['ok' => false, 'status' => 400, 'error' => 'Invalid maturity rating limit.'];
            }
            $maxRating = $cand;
        }
        if ($isKids && (Security::MATURITY_ORDER[$maxRating] ?? 99) > Security::MATURITY_ORDER['PG']) {
            $maxRating = 'PG';
        }

        $blockedGenres = json_decode((string)($target['blocked_genres_json'] ?? '[]'), true);
        if (!is_array($blockedGenres)) {
            $blockedGenres = [];
        }
        if (array_key_exists('blocked_genres', $input)) {
            $rawGenres = is_array($input['blocked_genres']) ? $input['blocked_genres'] : [];
            $seen = [];
            $blockedGenres = [];
            foreach (array_slice($rawGenres, 0, 24) as $g) {
                if (is_string($g)) {
                    $clean = mb_substr(trim(strip_tags($g)), 0, 48);
                    if ($clean !== '' && !isset($seen[$clean])) {
                        $seen[$clean] = true;
                        $blockedGenres[] = $clean;
                    }
                }
            }
        }

        $blockedMediaIds = json_decode((string)($target['blocked_media_ids_json'] ?? '[]'), true);
        if (!is_array($blockedMediaIds)) {
            $blockedMediaIds = [];
        }
        if (array_key_exists('blocked_media_ids', $input)) {
            $rawIds = is_array($input['blocked_media_ids']) ? $input['blocked_media_ids'] : [];
            $seenIds = [];
            $blockedMediaIds = [];
            foreach (array_slice($rawIds, 0, 100) as $id) {
                if (is_string($id)) {
                    $clean = mb_substr(trim($id), 0, 64);
                    if ($clean !== '' && !isset($seenIds[$clean])) {
                        $seenIds[$clean] = true;
                        $blockedMediaIds[] = $clean;
                    }
                }
            }
        }

        $dailyLimit = $target['daily_limit_minutes'] !== null ? (int)$target['daily_limit_minutes'] : null;
        if (array_key_exists('daily_limit_minutes', $input)) {
            $val = $input['daily_limit_minutes'];
            if ($val === null || $val === '' || $val === '0' || (int)$val === 0) {
                $dailyLimit = null;
            } else {
                $mins = (int)$val;
                if ($mins < 5 || $mins > 720) {
                    return ['ok' => false, 'status' => 400, 'error' => 'Daily limit must be between 5 and 720 minutes, or Unlimited.'];
                }
                $dailyLimit = $mins;
            }
        }

        $today = gmdate('Y-m-d');
        $watchSeconds = ((string)($target['daily_watch_date'] ?? '') === $today) ? (int)($target['daily_watch_seconds'] ?? 0) : 0;
        $watchDate = $today;
        if (!empty($input['reset_daily_watch'])) {
            $watchSeconds = 0;
        }

        $kidsExitPinRequired = (int)($target['kids_exit_pin_required'] ?? 0);
        $kidsExitPinHash = $target['kids_exit_pin_hash'];
        if (array_key_exists('kids_exit_pin_required', $input)) {
            if (!$isKids && !empty($input['kids_exit_pin_required'])) {
                return ['ok' => false, 'status' => 400, 'error' => 'Kids exit lock is only available on Kids profiles.'];
            }
            $kidsExitPinRequired = ($isKids && !empty($input['kids_exit_pin_required'])) ? 1 : 0;
        }

        $rawPin = trim((string)($input['kids_exit_pin'] ?? ''));
        if ($rawPin !== '') {
            if (!$isKids) {
                return ['ok' => false, 'status' => 400, 'error' => 'Kids exit PIN applies only to Kids profiles.'];
            }
            if (!preg_match('/^\d{4,6}$/', $rawPin)) {
                return ['ok' => false, 'status' => 400, 'error' => 'Kids exit PIN must be 4–6 numeric digits.'];
            }
            $kidsExitPinHash = Security::hashPassword($rawPin);
            $kidsExitPinRequired = 1;
        }

        if ($isKids && $kidsExitPinRequired === 1 && $kidsExitPinHash === null && $adminProfile['has_pin'] === false) {
            return ['ok' => false, 'status' => 400, 'error' => 'Set a 4–6 digit Kids exit PIN before enabling Kids Lock.'];
        }

        $pdo->prepare(
            'UPDATE user_profiles
             SET max_rating = :mr,
                 blocked_genres_json = :bg,
                 blocked_media_ids_json = :bm,
                 daily_limit_minutes = :dl,
                 daily_watch_seconds = :dws,
                 daily_watch_date = :dwd,
                 kids_exit_pin_required = :kepr,
                 kids_exit_pin_hash = :keph,
                 failed_kids_exit_pin_attempts = 0,
                 kids_exit_pin_locked_until = NULL
             WHERE id = :pid AND user_id = :uid'
        )->execute([
            ':mr' => $maxRating,
            ':bg' => json_encode($blockedGenres, JSON_UNESCAPED_SLASHES) ?: '[]',
            ':bm' => json_encode($blockedMediaIds, JSON_UNESCAPED_SLASHES) ?: '[]',
            ':dl' => $dailyLimit,
            ':dws' => $watchSeconds,
            ':dwd' => $watchDate,
            ':kepr' => $kidsExitPinRequired,
            ':keph' => $kidsExitPinHash,
            ':pid' => $targetProfileId,
            ':uid' => $userId,
        ]);

        $limitLabel = $dailyLimit !== null ? "{$dailyLimit}m/day" : 'Unlimited';
        $pdo->prepare(
            'INSERT INTO security_audit_log (id, user_id, event_name, detail, ip_hash)
             VALUES (:id, :uid, :ev, :detail, :ip)'
        )->execute([
            ':id' => Database::uuidV4(),
            ':uid' => $userId,
            ':ev' => 'PARENTAL_CONTROLS_UPDATED',
            ':detail' => mb_substr("Updated parental rules for \"{$target['name']}\" (Max {$maxRating}, Daily: {$limitLabel}).", 0, 255),
            ':ip' => Security::clientIpHash(),
        ]);

        return ['ok' => true, 'status' => 200, 'profiles' => self::listHouseholdProfiles($userId)];
    }

    public static function recordWatchProgress(
        string $userId,
        array $profile,
        string $mediaId,
        int $positionSeconds,
        int $durationSeconds,
        int $watchedDeltaSec = 0,
        ?string $episodeId = null
    ): array {
        $pdo = Database::connection();
        $profileId = (string)$profile['id'];
        $clampedDelta = max(0, min(15, $watchedDeltaSec));
        $today = gmdate('Y-m-d');

        $currentDate = (string)($profile['daily_watch_date'] ?? '');
        $currentSec = ($currentDate === $today) ? max(0, (int)($profile['daily_watch_seconds'] ?? 0)) : 0;
        $nextSec = $currentSec + $clampedDelta;

        if ($clampedDelta > 0 || $currentDate !== $today) {
            $pdo->prepare(
                'UPDATE user_profiles SET daily_watch_seconds = :dws, daily_watch_date = :dwd WHERE id = :pid AND user_id = :uid'
            )->execute([':dws' => $nextSec, ':dwd' => $today, ':pid' => $profileId, ':uid' => $userId]);
        }

        $safeDuration = max(1, $durationSeconds);
        $safePos = max(0, min($safeDuration, $positionSeconds));
        $completed = ($safeDuration > 0 && ($safePos / $safeDuration) >= 0.92) ? 1 : 0;

        $pdo->prepare(
            'INSERT INTO watch_history (profile_id, media_id, last_position_seconds, duration_seconds, completed)
             VALUES (:pid, :mid, :pos, :dur, :comp)
             ON DUPLICATE KEY UPDATE last_position_seconds = VALUES(last_position_seconds), duration_seconds = VALUES(duration_seconds), completed = VALUES(completed), watched_at = CURRENT_TIMESTAMP'
        )->execute([
            ':pid' => $profileId,
            ':mid' => $mediaId,
            ':pos' => $safePos,
            ':dur' => $safeDuration,
            ':comp' => $completed,
        ]);

        if ($episodeId !== null && $episodeId !== '') {
            $pdo->prepare(
                'INSERT INTO episode_progress (profile_id, media_id, episode_id, position_seconds, duration_seconds, completed)
                 VALUES (:pid, :mid, :eid, :pos, :dur, :comp)
                 ON DUPLICATE KEY UPDATE position_seconds = VALUES(position_seconds), duration_seconds = VALUES(duration_seconds), completed = VALUES(completed), updated_at = CURRENT_TIMESTAMP'
            )->execute([
                ':pid' => $profileId,
                ':mid' => $mediaId,
                ':eid' => $episodeId,
                ':pos' => $safePos,
                ':dur' => $safeDuration,
                ':comp' => $completed,
            ]);
        }

        $limitMin = $profile['daily_limit_minutes'] ?? null;
        return [
            'ok' => true,
            'status' => 200,
            'media_id' => $mediaId,
            'episode_id' => $episodeId,
            'position_seconds' => $safePos,
            'completed' => $completed === 1,
            'daily_watch_seconds' => $nextSec,
            'daily_limit_minutes' => $limitMin,
            'daily_limit_reached' => $limitMin !== null && $nextSec >= ((int)$limitMin * 60),
        ];
    }

    public static function getProfileStats(string $userId, array $profile): array
    {
        $pdo = Database::connection();
        $profileId = (string)$profile['id'];

        $histStmt = $pdo->prepare(
            'SELECT h.media_id, h.last_position_seconds, h.duration_seconds, h.completed
             FROM watch_history h
             WHERE h.profile_id = ?'
        );
        $histStmt->execute([$profileId]);
        $histRows = $histStmt->fetchAll() ?: [];

        $totalWatchSeconds = 0;
        $completedCount = 0;
        $genreAgg = [];
        $genreStmt = $pdo->prepare(
            'SELECT g.name FROM media_genres mg INNER JOIN genres g ON g.id = mg.genre_id WHERE mg.media_id = ?'
        );

        foreach ($histRows as $h) {
            $dur = max(0, (int)($h['duration_seconds'] ?? 0));
            $pos = max(0, (int)($h['last_position_seconds'] ?? 0));
            $done = (int)($h['completed'] ?? 0) === 1;
            $watched = $done ? max($dur, $pos) : $pos;
            $totalWatchSeconds += $watched;
            if ($done) {
                $completedCount++;
            }
            $genreStmt->execute([(string)$h['media_id']]);
            $genres = $genreStmt->fetchAll(\PDO::FETCH_COLUMN) ?: [];
            foreach ($genres as $g) {
                if (!isset($genreAgg[$g])) {
                    $genreAgg[$g] = ['genre' => $g, 'seconds' => 0, 'count' => 0];
                }
                $genreAgg[$g]['seconds'] += max(1, $watched);
                $genreAgg[$g]['count'] += 1;
            }
        }

        usort($genreAgg, static function (array $a, array $b): int {
            return $b['seconds'] <=> $a['seconds'] ?: $b['count'] <=> $a['count'];
        });
        $topGenres = array_slice(array_values($genreAgg), 0, 5);

        $countQuery = static function (string $sql, array $params) use ($pdo): int {
            $st = $pdo->prepare($sql);
            $st->execute($params);
            return (int)$st->fetchColumn();
        };

        $bookmarksCount = $countQuery('SELECT COUNT(*) FROM media_bookmarks WHERE profile_id = ? AND user_id = ?', [$profileId, $userId]);
        $ratingsCount = $countQuery('SELECT COUNT(*) FROM media_ratings WHERE profile_id = ? AND user_id = ?', [$profileId, $userId]);
        $watchlistCount = $countQuery('SELECT COUNT(*) FROM watchlist WHERE profile_id = ?', [$profileId]);
        $favoritesCount = $countQuery('SELECT COUNT(*) FROM favorites WHERE profile_id = ?', [$profileId]);

        return [
            'ok' => true,
            'status' => 200,
            'stats' => [
                'total_watch_seconds' => $totalWatchSeconds,
                'titles_watched' => count($histRows),
                'completed_count' => $completedCount,
                'bookmarks_count' => $bookmarksCount,
                'ratings_count' => $ratingsCount,
                'watchlist_count' => $watchlistCount,
                'favorites_count' => $favoritesCount,
                'daily_watch_seconds' => (int)($profile['daily_watch_seconds'] ?? 0),
                'daily_limit_minutes' => $profile['daily_limit_minutes'] ?? null,
                'daily_limit_reached' => self::isDailyLimitReached($profile),
                'top_genres' => $topGenres,
            ],
            'parental' => [
                'max_rating' => (string)$profile['max_rating'],
                'blocked_genres' => $profile['blocked_genres'] ?? [],
                'blocked_titles_count' => count($profile['blocked_media_ids'] ?? []),
                'daily_limit_minutes' => $profile['daily_limit_minutes'] ?? null,
                'kids_exit_pin_required' => !empty($profile['kids_exit_pin_required']),
            ],
        ];
    }

    public static function getWatchHistory(array|string $profileOrRating, ?string $legacyProfileId = null): array
    {
        $profile = is_array($profileOrRating)
            ? $profileOrRating
            : ['id' => (string)$legacyProfileId, 'max_rating' => $profileOrRating, 'blocked_genres' => [], 'blocked_media_ids' => []];
        $profileId = (string)$profile['id'];
        $maxRating = (string)$profile['max_rating'];

        $pdo = Database::connection();
        $allowedRatings = array_keys(array_filter(
            Security::MATURITY_ORDER,
            static fn(int $lvl): bool => $lvl <= (Security::MATURITY_ORDER[$maxRating] ?? 0)
        ));
        $placeholders = implode(',', array_fill(0, count($allowedRatings), '?'));

        $sql = "SELECT m.id, m.title, m.media_type, m.release_year, m.maturity_rating, m.backdrop_url,
                       h.last_position_seconds, h.duration_seconds, h.completed, h.watched_at
                FROM watch_history h
                INNER JOIN media_items m ON m.id = h.media_id
                WHERE h.profile_id = ? AND m.maturity_rating IN ({$placeholders})
                ORDER BY h.watched_at DESC
                LIMIT 50";

        $stmt = $pdo->prepare($sql);
        $stmt->execute(array_merge([$profileId], $allowedRatings));
        $rows = $stmt->fetchAll() ?: [];

        if (!empty($profile['blocked_genres']) || !empty($profile['blocked_media_ids'])) {
            $rows = array_values(array_filter(
                $rows,
                static fn(array $r): bool => !self::isMediaBlockedForProfile($profile, $r)
            ));
        }
        return $rows;
    }

    public static function clearWatchHistory(string $profileId, ?string $mediaId = null): void
    {
        $pdo = Database::connection();
        if ($mediaId !== null) {
            $pdo->prepare('DELETE FROM watch_history WHERE profile_id = :pid AND media_id = :mid')
                ->execute([':pid' => $profileId, ':mid' => $mediaId]);
            return;
        }
        $pdo->prepare('DELETE FROM watch_history WHERE profile_id = :pid')
            ->execute([':pid' => $profileId]);
    }
}
