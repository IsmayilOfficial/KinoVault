<?php
declare(strict_types=1);

namespace KinoVault;

final class CatalogController
{
    private const ALLOWED_RELEASE_STATUSES = ['new_season', 'new_episode', 'announcement', 'live'];
    private const ALLOWED_ISSUE_CATEGORIES = ['playback', 'subtitles_audio', 'catalog', 'account', 'feedback'];
    private const ALLOWED_ISSUE_STATUSES = ['open', 'in_progress', 'resolved'];
    private const ALLOWED_ACTIVITY_ACTIONS = ['added', 'updated', 'deleted', 'image_changed', 'video_uploaded', 'comment_deleted'];

    private static function allowedRatings(string $maxRating): array
    {
        return array_keys(array_filter(
            Security::MATURITY_ORDER,
            static fn(int $lvl): bool => $lvl <= (Security::MATURITY_ORDER[$maxRating] ?? 0)
        ));
    }

    private static function resolveProfileContext(array|string $profileOrRating, ?string $profileId = null): array
    {
        if (is_array($profileOrRating)) {
            return $profileOrRating;
        }
        return [
            'id' => $profileId,
            'max_rating' => $profileOrRating,
            'blocked_genres' => [],
            'blocked_media_ids' => [],
        ];
    }

    private static function appendProfileBlockClauses(array $profile, array &$where, array &$params, string $alias = 'm'): void
    {
        $blockedIds = array_values(array_filter($profile['blocked_media_ids'] ?? [], 'is_string'));
        if (!empty($blockedIds)) {
            $ph = implode(',', array_fill(0, count($blockedIds), '?'));
            $where[] = "{$alias}.id NOT IN ({$ph})";
            array_push($params, ...$blockedIds);
        }
        $blockedGenres = array_values(array_filter($profile['blocked_genres'] ?? [], 'is_string'));
        if (!empty($blockedGenres)) {
            $ph = implode(',', array_fill(0, count($blockedGenres), '?'));
            $where[] = "NOT EXISTS (SELECT 1 FROM media_genres mg_blk INNER JOIN genres g_blk ON g_blk.id = mg_blk.genre_id WHERE mg_blk.media_id = {$alias}.id AND g_blk.name IN ({$ph}))";
            array_push($params, ...$blockedGenres);
        }
    }

    public static function getFacetOptions(array|string $profileOrRating): array
    {
        $profile = self::resolveProfileContext($profileOrRating);
        $pdo = Database::connection();
        $allowedRatings = self::allowedRatings((string)$profile['max_rating']);
        $ratingPlaceholders = implode(',', array_fill(0, count($allowedRatings), '?'));

        $where = ["m.maturity_rating IN ({$ratingPlaceholders})"];
        $params = $allowedRatings;
        self::appendProfileBlockClauses($profile, $where, $params, 'm');
        $whereSql = implode(' AND ', $where);

        $countryStmt = $pdo->prepare(
            "SELECT DISTINCT m.country FROM media_items m WHERE {$whereSql} AND m.country <> '' ORDER BY m.country ASC"
        );
        $countryStmt->execute($params);
        $countries = $countryStmt->fetchAll(\PDO::FETCH_COLUMN) ?: [];

        $yearStmt = $pdo->prepare(
            "SELECT DISTINCT m.release_year FROM media_items m WHERE {$whereSql} ORDER BY m.release_year DESC"
        );
        $yearStmt->execute($params);
        $years = array_map('intval', $yearStmt->fetchAll(\PDO::FETCH_COLUMN) ?: []);

        $genreStmt = $pdo->query('SELECT name FROM genres ORDER BY name ASC');
        $allGenres = $genreStmt ? ($genreStmt->fetchAll(\PDO::FETCH_COLUMN) ?: []) : [];
        $blockedGenres = is_array($profile['blocked_genres'] ?? null) ? $profile['blocked_genres'] : [];
        $genres = array_values(array_filter(
            $allGenres,
            static fn(string $g): bool => !in_array($g, $blockedGenres, true)
        ));

        return [
            'countries' => $countries,
            'years' => $years,
            'genres' => $genres,
        ];
    }

    public static function browseWithPagination(
        array|string $profileOrRating,
        array $filters = [],
        ?string $profileId = null
    ): array {
        $profile = self::resolveProfileContext($profileOrRating, $profileId);
        $maxRating = (string)$profile['max_rating'];
        $profileId = $profile['id'] ?? $profileId;

        $pdo = Database::connection();
        $allowedRatings = self::allowedRatings($maxRating);
        $ratingPlaceholders = implode(',', array_fill(0, count($allowedRatings), '?'));

        $genre = trim((string)($filters['genre'] ?? 'All Titles'));
        $mediaType = trim((string)($filters['type'] ?? 'all'));
        $country = trim((string)($filters['country'] ?? 'all'));
        $year = trim((string)($filters['year'] ?? 'all'));
        $status = trim((string)($filters['status'] ?? 'all'));
        $sort = trim((string)($filters['sort'] ?? 'featured'));
        $query = (string)($filters['q'] ?? '');
        $page = max(1, (int)($filters['page'] ?? 1));
        $limit = max(1, min(60, (int)($filters['limit'] ?? 6)));
        $offset = ($page - 1) * $limit;

        $selectParams = [];
        $joinParams = [];
        $whereParams = $allowedRatings;

        $includeUpcoming = ($status === 'upcoming' || $status === 'announcement');
        $where = $includeUpcoming
            ? ["m.maturity_rating IN ({$ratingPlaceholders})"]
            : ['m.is_upcoming = 0', "m.maturity_rating IN ({$ratingPlaceholders})"];
        self::appendProfileBlockClauses($profile, $where, $whereParams, 'm');
        $joins = [];
        $selectScore = 'm.is_featured AS relevance_score';

        $watchlistSelect = '0 AS in_watchlist';
        $favoriteSelect = '0 AS is_favorite';
        if ($profileId !== null && $profileId !== '') {
            $watchlistSelect = 'CASE WHEN w.media_id IS NOT NULL THEN 1 ELSE 0 END AS in_watchlist';
            $favoriteSelect = 'CASE WHEN f.media_id IS NOT NULL THEN 1 ELSE 0 END AS is_favorite';
            $joins[] = 'LEFT JOIN watchlist w ON w.media_id = m.id AND w.profile_id = ?';
            $joinParams[] = $profileId;
            $joins[] = 'LEFT JOIN favorites f ON f.media_id = m.id AND f.profile_id = ?';
            $joinParams[] = $profileId;
        }

        if ($mediaType === 'movie' || $mediaType === 'show') {
            $where[] = 'm.media_type = ?';
            $whereParams[] = $mediaType;
        }

        if ($country !== '' && $country !== 'all') {
            $where[] = 'm.country = ?';
            $whereParams[] = mb_substr($country, 0, 64);
        }

        if ($year === 'older') {
            $where[] = 'm.release_year <= 2023';
        } elseif ($year !== '' && $year !== 'all' && ctype_digit($year)) {
            $where[] = 'm.release_year = ?';
            $whereParams[] = (int)$year;
        }

        if ($status === 'upcoming') {
            $where[] = 'm.is_upcoming = 1';
        } elseif (in_array($status, self::ALLOWED_RELEASE_STATUSES, true)) {
            $where[] = 'm.release_status = ?';
            $whereParams[] = $status;
        }

        if ($genre !== '' && $genre !== 'All Titles') {
            $joins[] = 'INNER JOIN media_genres mg ON mg.media_id = m.id INNER JOIN genres g ON g.id = mg.genre_id';
            $where[] = 'g.name = ?';
            $whereParams[] = $genre;
        }

        $hasSearch = false;
        $cleanQuery = trim($query);
        if ($cleanQuery !== '') {
            $cleanTokens = [];
            foreach (preg_split('/\s+/', mb_substr($cleanQuery, 0, 80)) ?: [] as $t) {
                $sanitized = trim((string)preg_replace('/[^\p{L}\p{N}_-]/u', '', $t), '+-');
                if ($sanitized !== '') {
                    $cleanTokens[] = '+' . $sanitized . '*';
                }
            }
            $booleanTerms = implode(' ', $cleanTokens);

            if ($booleanTerms !== '') {
                $hasSearch = true;
                $selectScore = 'MATCH(m.title, m.director, m.cast_list, m.country, m.synopsis) AGAINST(? IN BOOLEAN MODE) AS relevance_score';
                $selectParams[] = $booleanTerms;
                $where[] = 'MATCH(m.title, m.director, m.cast_list, m.country, m.synopsis) AGAINST(? IN BOOLEAN MODE)';
                $whereParams[] = $booleanTerms;
            }
        }

        // Strict allowlisted ORDER BY clauses to avoid any dynamic SQL injection
        $orderBy = match ($sort) {
            'popular' => 'm.popularity_score DESC, m.view_count DESC, m.release_year DESC',
            'newest' => 'm.release_year DESC, m.popularity_score DESC',
            'title' => 'm.title ASC',
            default => $hasSearch
                ? 'relevance_score DESC, m.popularity_score DESC, m.release_year DESC'
                : 'm.is_featured DESC, m.popularity_score DESC, m.release_year DESC',
        };
        if ($hasSearch && $sort !== 'featured') {
            $orderBy = 'relevance_score DESC, ' . $orderBy;
        }

        $joinSql = implode(' ', $joins);
        $whereSql = implode(' AND ', $where);

        $countSql = "SELECT COUNT(DISTINCT m.id) FROM media_items m {$joinSql} WHERE {$whereSql}";
        $countStmt = $pdo->prepare($countSql);
        $countStmt->execute(array_merge($joinParams, $whereParams));
        $totalCount = (int)$countStmt->fetchColumn();

        $sql = "SELECT DISTINCT m.id, m.media_type, m.seasons_label, m.title, m.tagline, m.synopsis, m.explanation,
                       m.director, m.cast_list, m.release_year, m.country, m.duration_label, m.duration_seconds,
                       m.maturity_rating, m.quality, m.audio_format, m.audio_tracks_json, m.subtitle_tracks_json,
                       m.backdrop_url, m.is_featured, m.is_custom, m.trending_rank, m.view_count, m.popularity_score,
                       m.is_upcoming, m.release_date_label, m.release_status,
                       {$watchlistSelect}, {$favoriteSelect}, {$selectScore}
                FROM media_items m
                {$joinSql}
                WHERE {$whereSql}
                ORDER BY {$orderBy}
                LIMIT ? OFFSET ?";

        $params = array_merge($selectParams, $joinParams, $whereParams, [$limit, $offset]);
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $items = $stmt->fetchAll();

        return [
            'items' => $items,
            'total_count' => $totalCount,
            'page' => $page,
            'page_size' => $limit,
            'has_more' => ($offset + count($items)) < $totalCount,
        ];
    }

    public static function searchAndBrowse(
        array|string $profileOrRating,
        string $genre = 'All Titles',
        string $mediaType = 'all',
        string $query = '',
        ?string $profileId = null
    ): array {
        $result = self::browseWithPagination(
            $profileOrRating,
            [
                'genre' => $genre,
                'type' => $mediaType,
                'q' => $query,
                'page' => 1,
                'limit' => 60,
            ],
            $profileId
        );
        return $result['items'];
    }

    public static function getPopular(array|string $profileOrRating, ?string $profileId = null): array
    {
        $profile = self::resolveProfileContext($profileOrRating, $profileId);
        $maxRating = (string)$profile['max_rating'];
        $profileId = $profile['id'] ?? $profileId;

        $pdo = Database::connection();
        $allowedRatings = self::allowedRatings($maxRating);
        $ratingPlaceholders = implode(',', array_fill(0, count($allowedRatings), '?'));

        $joins = '';
        $params = [];
        $watchlistSelect = '0 AS in_watchlist';
        $favoriteSelect = '0 AS is_favorite';

        if ($profileId !== null && $profileId !== '') {
            $watchlistSelect = 'CASE WHEN w.media_id IS NOT NULL THEN 1 ELSE 0 END AS in_watchlist';
            $favoriteSelect = 'CASE WHEN f.media_id IS NOT NULL THEN 1 ELSE 0 END AS is_favorite';
            $joins = 'LEFT JOIN watchlist w ON w.media_id = m.id AND w.profile_id = ?
                      LEFT JOIN favorites f ON f.media_id = m.id AND f.profile_id = ?';
            $params[] = $profileId;
            $params[] = $profileId;
        }

        $where = [
            'm.is_upcoming = 0',
            "m.maturity_rating IN ({$ratingPlaceholders})",
            '(m.popularity_score >= 85 OR m.view_count >= 100000)',
        ];
        $whereParams = $allowedRatings;
        self::appendProfileBlockClauses($profile, $where, $whereParams, 'm');
        $params = array_merge($params, $whereParams);
        $whereSql = implode(' AND ', $where);

        $sql = "SELECT m.id, m.media_type, m.seasons_label, m.title, m.tagline, m.synopsis, m.explanation,
                       m.director, m.cast_list, m.release_year, m.country, m.duration_label, m.duration_seconds,
                       m.maturity_rating, m.quality, m.audio_format, m.audio_tracks_json, m.subtitle_tracks_json,
                       m.backdrop_url, m.is_featured, m.is_custom, m.trending_rank, m.view_count, m.popularity_score,
                       m.is_upcoming, m.release_date_label, m.release_status,
                       {$watchlistSelect}, {$favoriteSelect}
                FROM media_items m
                {$joins}
                WHERE {$whereSql}
                ORDER BY m.popularity_score DESC, m.view_count DESC
                LIMIT 20";

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll();
    }

    public static function getRecentlyAdded(array|string $profileOrRating, ?string $profileId = null): array
    {
        $profile = self::resolveProfileContext($profileOrRating, $profileId);
        $maxRating = (string)$profile['max_rating'];
        $profileId = $profile['id'] ?? $profileId;

        $pdo = Database::connection();
        $allowedRatings = self::allowedRatings($maxRating);
        $ratingPlaceholders = implode(',', array_fill(0, count($allowedRatings), '?'));

        $joins = '';
        $params = [];
        $watchlistSelect = '0 AS in_watchlist';
        $favoriteSelect = '0 AS is_favorite';

        if ($profileId !== null && $profileId !== '') {
            $watchlistSelect = 'CASE WHEN w.media_id IS NOT NULL THEN 1 ELSE 0 END AS in_watchlist';
            $favoriteSelect = 'CASE WHEN f.media_id IS NOT NULL THEN 1 ELSE 0 END AS is_favorite';
            $joins = 'LEFT JOIN watchlist w ON w.media_id = m.id AND w.profile_id = ?
                      LEFT JOIN favorites f ON f.media_id = m.id AND f.profile_id = ?';
            $params[] = $profileId;
            $params[] = $profileId;
        }

        $where = ['m.is_upcoming = 0', "m.maturity_rating IN ({$ratingPlaceholders})"];
        $whereParams = $allowedRatings;
        self::appendProfileBlockClauses($profile, $where, $whereParams, 'm');
        $params = array_merge($params, $whereParams);
        $whereSql = implode(' AND ', $where);

        $sql = "SELECT m.id, m.media_type, m.seasons_label, m.title, m.tagline, m.synopsis, m.explanation,
                       m.director, m.cast_list, m.release_year, m.country, m.duration_label, m.duration_seconds,
                       m.maturity_rating, m.quality, m.audio_format, m.audio_tracks_json, m.subtitle_tracks_json,
                       m.backdrop_url, m.is_featured, m.is_custom, m.trending_rank, m.view_count, m.popularity_score,
                       m.is_upcoming, m.release_date_label, m.release_status,
                       {$watchlistSelect}, {$favoriteSelect}
                FROM media_items m
                {$joins}
                WHERE {$whereSql}
                ORDER BY m.is_custom DESC, m.created_at DESC, m.release_year DESC
                LIMIT 12";

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll();
    }

    public static function get4kHdrSpotlight(array|string $profileOrRating, ?string $profileId = null): array
    {
        $profile = self::resolveProfileContext($profileOrRating, $profileId);
        $maxRating = (string)$profile['max_rating'];
        $profileId = $profile['id'] ?? $profileId;

        $pdo = Database::connection();
        $allowedRatings = self::allowedRatings($maxRating);
        $ratingPlaceholders = implode(',', array_fill(0, count($allowedRatings), '?'));

        $joins = '';
        $params = [];
        $watchlistSelect = '0 AS in_watchlist';
        $favoriteSelect = '0 AS is_favorite';

        if ($profileId !== null && $profileId !== '') {
            $watchlistSelect = 'CASE WHEN w.media_id IS NOT NULL THEN 1 ELSE 0 END AS in_watchlist';
            $favoriteSelect = 'CASE WHEN f.media_id IS NOT NULL THEN 1 ELSE 0 END AS is_favorite';
            $joins = 'LEFT JOIN watchlist w ON w.media_id = m.id AND w.profile_id = ?
                      LEFT JOIN favorites f ON f.media_id = m.id AND f.profile_id = ?';
            $params[] = $profileId;
            $params[] = $profileId;
        }

        $where = ['m.is_upcoming = 0', "m.quality = '4K HDR'", "m.maturity_rating IN ({$ratingPlaceholders})"];
        $whereParams = $allowedRatings;
        self::appendProfileBlockClauses($profile, $where, $whereParams, 'm');
        $params = array_merge($params, $whereParams);
        $whereSql = implode(' AND ', $where);

        $sql = "SELECT m.id, m.media_type, m.seasons_label, m.title, m.tagline, m.synopsis, m.explanation,
                       m.director, m.cast_list, m.release_year, m.country, m.duration_label, m.duration_seconds,
                       m.maturity_rating, m.quality, m.audio_format, m.audio_tracks_json, m.subtitle_tracks_json,
                       m.backdrop_url, m.is_featured, m.is_custom, m.trending_rank, m.view_count, m.popularity_score,
                       m.is_upcoming, m.release_date_label, m.release_status,
                       {$watchlistSelect}, {$favoriteSelect}
                FROM media_items m
                {$joins}
                WHERE {$whereSql}
                ORDER BY m.popularity_score DESC, m.view_count DESC
                LIMIT 12";

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll();
    }

    public static function getTrending(array|string $profileOrRating, ?string $profileId = null): array
    {
        $profile = self::resolveProfileContext($profileOrRating, $profileId);
        $maxRating = (string)$profile['max_rating'];
        $profileId = $profile['id'] ?? $profileId;

        $pdo = Database::connection();
        $allowedRatings = self::allowedRatings($maxRating);
        $ratingPlaceholders = implode(',', array_fill(0, count($allowedRatings), '?'));

        $joins = '';
        $params = [];
        $watchlistSelect = '0 AS in_watchlist';
        $favoriteSelect = '0 AS is_favorite';

        if ($profileId !== null && $profileId !== '') {
            $watchlistSelect = 'CASE WHEN w.media_id IS NOT NULL THEN 1 ELSE 0 END AS in_watchlist';
            $favoriteSelect = 'CASE WHEN f.media_id IS NOT NULL THEN 1 ELSE 0 END AS is_favorite';
            $joins = 'LEFT JOIN watchlist w ON w.media_id = m.id AND w.profile_id = ?
                      LEFT JOIN favorites f ON f.media_id = m.id AND f.profile_id = ?';
            $params[] = $profileId;
            $params[] = $profileId;
        }

        $where = [
            'm.is_upcoming = 0',
            'm.trending_rank IS NOT NULL',
            "m.maturity_rating IN ({$ratingPlaceholders})",
        ];
        $whereParams = $allowedRatings;
        self::appendProfileBlockClauses($profile, $where, $whereParams, 'm');
        $params = array_merge($params, $whereParams);
        $whereSql = implode(' AND ', $where);

        $sql = "SELECT m.id, m.media_type, m.seasons_label, m.title, m.tagline, m.synopsis, m.explanation,
                       m.director, m.cast_list, m.release_year, m.country, m.duration_label, m.duration_seconds,
                       m.maturity_rating, m.quality, m.audio_format, m.audio_tracks_json, m.subtitle_tracks_json,
                       m.backdrop_url, m.is_featured, m.is_custom, m.trending_rank, m.view_count, m.popularity_score,
                       m.is_upcoming, m.release_date_label, m.release_status,
                       {$watchlistSelect}, {$favoriteSelect}
                FROM media_items m
                {$joins}
                WHERE {$whereSql}
                ORDER BY m.trending_rank ASC
                LIMIT 20";

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll();
    }

    public static function getUpcoming(array|string $profileOrRating, ?string $profileId = null): array
    {
        $profile = self::resolveProfileContext($profileOrRating, $profileId);
        $maxRating = (string)$profile['max_rating'];
        $profileId = $profile['id'] ?? $profileId;

        $pdo = Database::connection();
        $allowedRatings = self::allowedRatings($maxRating);
        $ratingPlaceholders = implode(',', array_fill(0, count($allowedRatings), '?'));

        $joins = '';
        $params = [];
        $watchlistSelect = '0 AS in_watchlist';
        $favoriteSelect = '0 AS is_favorite';

        if ($profileId !== null && $profileId !== '') {
            $watchlistSelect = 'CASE WHEN w.media_id IS NOT NULL THEN 1 ELSE 0 END AS in_watchlist';
            $favoriteSelect = 'CASE WHEN f.media_id IS NOT NULL THEN 1 ELSE 0 END AS is_favorite';
            $joins = 'LEFT JOIN watchlist w ON w.media_id = m.id AND w.profile_id = ?
                      LEFT JOIN favorites f ON f.media_id = m.id AND f.profile_id = ?';
            $params[] = $profileId;
            $params[] = $profileId;
        }

        $where = [
            'm.is_upcoming = 1',
            "m.maturity_rating IN ({$ratingPlaceholders})",
        ];
        $whereParams = $allowedRatings;
        self::appendProfileBlockClauses($profile, $where, $whereParams, 'm');
        $params = array_merge($params, $whereParams);
        $whereSql = implode(' AND ', $where);

        $sql = "SELECT m.id, m.media_type, m.seasons_label, m.title, m.tagline, m.synopsis, m.explanation,
                       m.director, m.cast_list, m.release_year, m.country, m.duration_label, m.duration_seconds,
                       m.maturity_rating, m.quality, m.audio_format, m.audio_tracks_json, m.subtitle_tracks_json,
                       m.backdrop_url, m.is_featured, m.is_custom, m.trending_rank, m.view_count, m.popularity_score,
                       m.is_upcoming, m.release_date_label, m.release_status,
                       {$watchlistSelect}, {$favoriteSelect}
                FROM media_items m
                {$joins}
                WHERE {$whereSql}
                ORDER BY m.popularity_score DESC, m.release_year DESC
                LIMIT 30";

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll();
    }

    public static function findById(string $mediaId, ?string $profileId = null): ?array
    {
        $pdo = Database::connection();
        if ($profileId !== null && $profileId !== '') {
            $stmt = $pdo->prepare(
                'SELECT m.*,
                        CASE WHEN w.media_id IS NOT NULL THEN 1 ELSE 0 END AS in_watchlist,
                        CASE WHEN f.media_id IS NOT NULL THEN 1 ELSE 0 END AS is_favorite
                 FROM media_items m
                 LEFT JOIN watchlist w ON w.media_id = m.id AND w.profile_id = ?
                 LEFT JOIN favorites f ON f.media_id = m.id AND f.profile_id = ?
                 WHERE m.id = ?
                 LIMIT 1'
            );
            $stmt->execute([$profileId, $profileId, $mediaId]);
        } else {
            $stmt = $pdo->prepare('SELECT *, 0 AS in_watchlist, 0 AS is_favorite FROM media_items WHERE id = ? LIMIT 1');
            $stmt->execute([$mediaId]);
        }
        $row = $stmt->fetch();
        return $row ?: null;
    }

    public static function toggleFavorite(array|string $profileOrId, string $ratingOrMediaId, ?string $mediaId = null): array
    {
        if (is_array($profileOrId)) {
            $profile = $profileOrId;
            $profileId = (string)$profile['id'];
            $targetMediaId = $ratingOrMediaId;
        } else {
            $profileId = $profileOrId;
            $profile = ['id' => $profileId, 'max_rating' => $ratingOrMediaId, 'blocked_genres' => [], 'blocked_media_ids' => []];
            $targetMediaId = (string)$mediaId;
        }

        $media = self::findById($targetMediaId);
        if (!$media) {
            return ['ok' => false, 'status' => 404, 'error' => 'Title not found.'];
        }
        if (ProfileController::isMediaBlockedForProfile($profile, $media)) {
            return ['ok' => false, 'status' => 403, 'error' => 'Title restricted for this profile.'];
        }

        $pdo = Database::connection();
        $exists = $pdo->prepare('SELECT 1 FROM favorites WHERE profile_id = :pid AND media_id = :mid LIMIT 1');
        $exists->execute([':pid' => $profileId, ':mid' => $targetMediaId]);

        if ($exists->fetchColumn()) {
            $pdo->prepare('DELETE FROM favorites WHERE profile_id = :pid AND media_id = :mid')
                ->execute([':pid' => $profileId, ':mid' => $targetMediaId]);
            return ['ok' => true, 'status' => 200, 'media_id' => $targetMediaId, 'is_favorite' => false];
        }

        $pdo->prepare('INSERT INTO favorites (profile_id, media_id) VALUES (:pid, :mid)')
            ->execute([':pid' => $profileId, ':mid' => $targetMediaId]);
        return ['ok' => true, 'status' => 200, 'media_id' => $targetMediaId, 'is_favorite' => true];
    }

    public static function toggleWatchlist(array|string $profileOrId, string $ratingOrMediaId, ?string $mediaId = null): array
    {
        if (is_array($profileOrId)) {
            $profile = $profileOrId;
            $profileId = (string)$profile['id'];
            $targetMediaId = $ratingOrMediaId;
        } else {
            $profileId = $profileOrId;
            $profile = ['id' => $profileId, 'max_rating' => $ratingOrMediaId, 'blocked_genres' => [], 'blocked_media_ids' => []];
            $targetMediaId = (string)$mediaId;
        }

        $media = self::findById($targetMediaId);
        if (!$media) {
            return ['ok' => false, 'status' => 404, 'error' => 'Title not found.'];
        }
        if (ProfileController::isMediaBlockedForProfile($profile, $media)) {
            return ['ok' => false, 'status' => 403, 'error' => 'Title restricted for this profile.'];
        }

        $pdo = Database::connection();
        $exists = $pdo->prepare('SELECT 1 FROM watchlist WHERE profile_id = :pid AND media_id = :mid LIMIT 1');
        $exists->execute([':pid' => $profileId, ':mid' => $targetMediaId]);

        if ($exists->fetchColumn()) {
            $pdo->prepare('DELETE FROM watchlist WHERE profile_id = :pid AND media_id = :mid')
                ->execute([':pid' => $profileId, ':mid' => $targetMediaId]);
            return ['ok' => true, 'status' => 200, 'media_id' => $targetMediaId, 'in_watchlist' => false];
        }

        $pdo->prepare('INSERT INTO watchlist (profile_id, media_id) VALUES (:pid, :mid)')
            ->execute([':pid' => $profileId, ':mid' => $targetMediaId]);
        return ['ok' => true, 'status' => 200, 'media_id' => $targetMediaId, 'in_watchlist' => true];
    }

    public static function resolveMediaTracks(array $media): array
    {
        $defaultAudioFormat = (string)($media['audio_format'] ?? 'Dolby Atmos');
        $audioTracks = [];
        if (!empty($media['audio_tracks_json']) && is_string($media['audio_tracks_json'])) {
            $decoded = json_decode($media['audio_tracks_json'], true);
            if (is_array($decoded)) {
                $audioTracks = $decoded;
            }
        }
        if ($audioTracks === []) {
            $audioTracks = [
                ['code' => 'en', 'label' => 'English [Original]', 'channel_format' => $defaultAudioFormat],
                ['code' => 'es', 'label' => 'Español', 'channel_format' => '5.1 Surround'],
                ['code' => 'fr', 'label' => 'Français', 'channel_format' => '5.1 Surround'],
            ];
        }

        $subtitleTracks = [];
        if (!empty($media['subtitle_tracks_json']) && is_string($media['subtitle_tracks_json'])) {
            $decoded = json_decode($media['subtitle_tracks_json'], true);
            if (is_array($decoded)) {
                $subtitleTracks = $decoded;
            }
        }
        if ($subtitleTracks === []) {
            $subtitleTracks = [
                ['code' => 'en-cc', 'label' => 'English [CC]'],
                ['code' => 'es', 'label' => 'Español'],
                ['code' => 'fr', 'label' => 'Français'],
            ];
        }

        return [
            'audio_tracks' => $audioTracks,
            'subtitle_tracks' => $subtitleTracks,
        ];
    }

    public static function createMedia(
        string $userId,
        array $profile,
        array $input,
        array $uploadedVideo = [],
        string $mediaRoot = ''
    ): array {
        if ((int)($profile['is_primary'] ?? 0) !== 1 || (int)($profile['is_kids'] ?? 0) === 1) {
            return ['ok' => false, 'status' => 403, 'error' => 'Primary household admin profile required.'];
        }

        $title = trim(strip_tags((string)($input['title'] ?? '')));
        $tagline = trim(strip_tags((string)($input['tagline'] ?? '')));
        $synopsis = trim(strip_tags((string)($input['synopsis'] ?? '')));
        $explanation = trim(strip_tags((string)($input['explanation'] ?? '')));
        $director = trim(strip_tags((string)($input['director'] ?? 'In-House Studio'))) ?: 'In-House Studio';
        $castList = trim(strip_tags((string)($input['cast_list'] ?? 'Studio Ensemble'))) ?: 'Studio Ensemble';

        if (mb_strlen($title) < 2 || mb_strlen($synopsis) < 10 || mb_strlen($explanation) < 10) {
            return [
                'ok' => false,
                'status' => 400,
                'error' => 'Title, synopsis (10+ chars), and video explanation (10+ chars) are required.',
            ];
        }

        $mediaType = ($input['media_type'] ?? 'movie') === 'show' ? 'show' : 'movie';
        $seasonsLabel = $mediaType === 'show'
            ? (trim(strip_tags((string)($input['seasons_label'] ?? '1 Season'))) ?: '1 Season')
            : null;
        $year = max(1920, min(2035, (int)($input['release_year'] ?? date('Y'))));
        $country = trim(strip_tags((string)($input['country'] ?? 'United States'))) ?: 'United States';
        $isUpcoming = !empty($input['is_upcoming']) ? 1 : 0;
        $releaseDateLabel = $isUpcoming === 1
            ? (trim(strip_tags((string)($input['release_date_label'] ?? 'Coming Soon'))) ?: 'Coming Soon')
            : null;
        $rawStatus = trim((string)($input['release_status'] ?? ''));
        $releaseStatus = $isUpcoming === 1
            ? 'announcement'
            : (in_array($rawStatus, self::ALLOWED_RELEASE_STATUSES, true) ? $rawStatus : null);

        $durationSeconds = $isUpcoming === 1 ? 0 : max(5, min(36000, (int)($input['duration_seconds'] ?? 24)));
        $durationLabel = trim(strip_tags((string)($input['duration_label'] ?? ($isUpcoming === 1 ? 'TBA' : "{$durationSeconds}s"))));

        $maturityRating = (string)($input['maturity_rating'] ?? 'PG-13');
        if (!array_key_exists($maturityRating, Security::MATURITY_ORDER)) {
            $maturityRating = 'PG-13';
        }
        $quality = ($input['quality'] ?? '4K HDR') === '1080p HD' ? '1080p HD' : '4K HDR';
        $audioFormat = ($input['audio_format'] ?? 'Dolby Atmos') === '5.1 Surround' ? '5.1 Surround' : 'Dolby Atmos';
        $rawBackdrop = trim((string)($input['backdrop_url'] ?? ''));
        $backdropUrl = '/assets/default-cinema.jpg';
        if ($rawBackdrop !== '') {
            $checkedBackdrop = Security::validateCoverBackdropUrl($rawBackdrop);
            if ($checkedBackdrop === null) {
                return ['ok' => false, 'status' => 400, 'error' => 'Cover image URL must be a valid https:// link or /assets/ path.'];
            }
            $backdropUrl = $checkedBackdrop;
        }

        $mediaFilename = null;
        if ($isUpcoming === 0) {
            if (!empty($uploadedVideo['tmp_name']) && is_uploaded_file((string)$uploadedVideo['tmp_name'])) {
                if ((int)($uploadedVideo['size'] ?? 0) > 50 * 1024 * 1024) {
                    return ['ok' => false, 'status' => 400, 'error' => 'Uploaded video exceeds 50MB limit.'];
                }
                $finfo = new \finfo(FILEINFO_MIME_TYPE);
                $mime = $finfo->file((string)$uploadedVideo['tmp_name']);
                if (!in_array($mime, ['video/mp4', 'video/webm'], true)) {
                    return ['ok' => false, 'status' => 400, 'error' => 'Only MP4 or WebM videos are allowed.'];
                }
                if ($mediaRoot === '' || (!is_dir($mediaRoot) && !mkdir($mediaRoot, 0755, true))) {
                    return ['ok' => false, 'status' => 500, 'error' => 'Media storage directory unavailable.'];
                }
                $realRoot = realpath($mediaRoot);
                if ($realRoot === false) {
                    return ['ok' => false, 'status' => 500, 'error' => 'Media root path invalid.'];
                }
                $ext = $mime === 'video/webm' ? '.webm' : '.mp4';
                $mediaFilename = 'custom-' . bin2hex(random_bytes(8)) . $ext;
                if (!move_uploaded_file((string)$uploadedVideo['tmp_name'], $realRoot . DIRECTORY_SEPARATOR . $mediaFilename)) {
                    return ['ok' => false, 'status' => 500, 'error' => 'Failed to store uploaded video file.'];
                }
            } else {
                $candidate = basename(trim((string)($input['media_filename'] ?? '')));
                if (
                    $candidate === '' ||
                    !preg_match('/\.(mp4|webm)$/i', $candidate) ||
                    Security::resolveSafeMediaPath($mediaRoot, $candidate) === null
                ) {
                    return ['ok' => false, 'status' => 400, 'error' => 'Upload an MP4/WebM file or select an existing video filename.'];
                }
                $mediaFilename = $candidate;
            }
        }

        $audioTracksJson = json_encode([
            ['code' => 'en', 'label' => 'English [Original]', 'channel_format' => $audioFormat],
            ['code' => 'es', 'label' => 'Español', 'channel_format' => '5.1 Surround'],
        ]);
        $subtitleTracksJson = json_encode([
            ['code' => 'en-cc', 'label' => 'English [CC]'],
            ['code' => 'es', 'label' => 'Español'],
        ]);

        $isFeatured = (!empty($input['is_featured']) && $isUpcoming === 0) ? 1 : 0;
        $popularityScore = !empty($input['high_popularity']) ? 92 : 76;
        $viewCount = $popularityScore >= 85 ? 115000 : 25000;
        $mediaId = 'custom-' . bin2hex(random_bytes(6));

        $pdo = Database::connection();
        $pdo->beginTransaction();
        try {
            $pdo->prepare(
                'INSERT INTO media_items
                 (id, media_type, seasons_label, title, tagline, synopsis, explanation, director, cast_list,
                  release_year, country, duration_label, duration_seconds, maturity_rating, quality, audio_format,
                  audio_tracks_json, subtitle_tracks_json, backdrop_url, media_filename, is_featured,
                  is_custom, view_count, popularity_score, is_upcoming, release_date_label, release_status)
                 VALUES
                 (:id, :type, :seasons, :title, :tagline, :synopsis, :explanation, :director, :cast,
                  :year, :country, :dur_label, :dur_sec, :rating, :quality, :audio_fmt,
                  :audio_json, :sub_json, :backdrop, :filename, :featured,
                  1, :views, :pop, :upcoming, :rel_label, :rel_status)'
            )->execute([
                ':id' => $mediaId,
                ':type' => $mediaType,
                ':seasons' => $seasonsLabel,
                ':title' => mb_substr($title, 0, 180),
                ':tagline' => mb_substr($tagline ?: $title, 0, 255),
                ':synopsis' => $synopsis,
                ':explanation' => $explanation,
                ':director' => mb_substr($director, 0, 120),
                ':cast' => mb_substr($castList, 0, 512),
                ':year' => $year,
                ':country' => mb_substr($country, 0, 64),
                ':dur_label' => mb_substr($durationLabel, 0, 32),
                ':dur_sec' => $durationSeconds,
                ':rating' => $maturityRating,
                ':quality' => $quality,
                ':audio_fmt' => $audioFormat,
                ':audio_json' => $audioTracksJson,
                ':sub_json' => $subtitleTracksJson,
                ':backdrop' => mb_substr($backdropUrl, 0, 512),
                ':filename' => $mediaFilename,
                ':featured' => $isFeatured,
                ':views' => $viewCount,
                ':pop' => $popularityScore,
                ':upcoming' => $isUpcoming,
                ':rel_label' => $releaseDateLabel,
                ':rel_status' => $releaseStatus,
            ]);

            $genreName = trim(strip_tags((string)($input['genre'] ?? 'Drama'))) ?: 'Drama';
            $pdo->prepare('INSERT IGNORE INTO genres (name) VALUES (:g)')->execute([':g' => mb_substr($genreName, 0, 48)]);
            $genreStmt = $pdo->prepare('SELECT id FROM genres WHERE name = :g LIMIT 1');
            $genreStmt->execute([':g' => mb_substr($genreName, 0, 48)]);
            $genreId = $genreStmt->fetchColumn();
            if ($genreId !== false) {
                $pdo->prepare('INSERT IGNORE INTO media_genres (media_id, genre_id) VALUES (:mid, :gid)')
                    ->execute([':mid' => $mediaId, ':gid' => (int)$genreId]);
            }

            $pdo->prepare(
                'INSERT INTO security_audit_log (id, user_id, event_name, detail, ip_hash)
                 VALUES (:id, :uid, :ev, :detail, :ip)'
            )->execute([
                ':id' => bin2hex(random_bytes(16)),
                ':uid' => $userId,
                ':ev' => 'MEDIA_ADDED',
                ':detail' => mb_substr("Published \"{$title}\" ({$maturityRating}).", 0, 255),
                ':ip' => Security::clientIpHash(),
            ]);

            if (!empty($uploadedVideo['tmp_name']) && $mediaFilename !== null) {
                self::recordMediaActivity(
                    $pdo,
                    $userId,
                    (string)($profile['name'] ?? 'Admin'),
                    'video_uploaded',
                    $mediaId,
                    $mediaFilename,
                    "Uploaded studio video stream {$mediaFilename}.",
                    [
                        [
                            'field' => 'media_filename',
                            'label' => 'Video File',
                            'previousValue' => 'None',
                            'nextValue' => $mediaFilename,
                        ],
                    ],
                    false,
                    null,
                    null
                );
            }

            self::recordMediaActivity(
                $pdo,
                $userId,
                (string)($profile['name'] ?? 'Admin'),
                'added',
                $mediaId,
                $title,
                "Published \"{$title}\" ({$year}, {$maturityRating}" . ($isUpcoming === 1 ? ', Coming Soon' : '') . ').',
                [
                    ['field' => 'title', 'label' => 'Title', 'previousValue' => '—', 'nextValue' => $title],
                    ['field' => 'genre', 'label' => 'Genre', 'previousValue' => '—', 'nextValue' => $genreName],
                    ['field' => 'maturity_rating', 'label' => 'Maturity Rating', 'previousValue' => '—', 'nextValue' => $maturityRating],
                    ['field' => 'backdrop_url', 'label' => 'Cover Image', 'previousValue' => '—', 'nextValue' => $backdropUrl],
                ],
                true,
                null,
                $backdropUrl
            );

            $pdo->commit();
            return ['ok' => true, 'status' => 201, 'media_id' => $mediaId];
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            return ['ok' => false, 'status' => 500, 'error' => 'Failed to save media entry.'];
        }
    }

    public static function deleteCustomMedia(string $userId, array $profile, string $mediaId, string $mediaRoot = ''): array
    {
        if ((int)($profile['is_primary'] ?? 0) !== 1 || (int)($profile['is_kids'] ?? 0) === 1) {
            return ['ok' => false, 'status' => 403, 'error' => 'Primary household admin profile required.'];
        }
        $media = self::findById($mediaId);
        if (!$media || empty($media['is_custom'])) {
            return ['ok' => false, 'status' => 404, 'error' => 'Custom media item not found.'];
        }

        $pdo = Database::connection();
        $pdo->prepare('DELETE FROM media_items WHERE id = :id AND is_custom = 1')->execute([':id' => $mediaId]);

        if (!empty($media['media_filename']) && str_starts_with((string)$media['media_filename'], 'custom-') && $mediaRoot !== '') {
            $safePath = Security::resolveSafeMediaPath($mediaRoot, (string)$media['media_filename']);
            if ($safePath !== null && is_file($safePath)) {
                @unlink($safePath);
            }
        }

        $pdo->prepare(
            'INSERT INTO security_audit_log (id, user_id, event_name, detail, ip_hash)
             VALUES (:id, :uid, :ev, :detail, :ip)'
        )->execute([
            ':id' => bin2hex(random_bytes(16)),
            ':uid' => $userId,
            ':ev' => 'MEDIA_DELETED',
            ':detail' => mb_substr("Deleted custom title \"{$media['title']}\".", 0, 255),
            ':ip' => Security::clientIpHash(),
        ]);

        $prevBackdrop = !empty($media['backdrop_url']) ? (string)$media['backdrop_url'] : null;
        self::recordMediaActivity(
            $pdo,
            $userId,
            (string)($profile['name'] ?? 'Admin'),
            'deleted',
            $mediaId,
            (string)$media['title'],
            "Deleted \"{$media['title']}\" ({$media['release_year']}, {$media['maturity_rating']}) from the library.",
            [
                ['field' => 'title', 'label' => 'Title', 'previousValue' => (string)$media['title'], 'nextValue' => 'Deleted'],
                ['field' => 'media_type', 'label' => 'Format', 'previousValue' => ($media['media_type'] ?? 'movie') === 'show' ? 'Series' : 'Film', 'nextValue' => 'Removed'],
                ['field' => 'backdrop_url', 'label' => 'Cover Image', 'previousValue' => $prevBackdrop ?? 'None', 'nextValue' => 'Removed'],
            ],
            false,
            $prevBackdrop,
            null
        );

        return ['ok' => true, 'status' => 200];
    }

    public static function listUserIssues(string $userId, array $profile, string $statusFilter = 'all'): array
    {
        $pdo = Database::connection();
        $isAdmin = (int)($profile['is_primary'] ?? 0) === 1 && (int)($profile['is_kids'] ?? 0) === 0;
        $where = ['user_id = ?'];
        $params = [$userId];

        if (!$isAdmin) {
            $where[] = 'profile_id = ?';
            $params[] = (string)$profile['id'];
        }
        if ($statusFilter !== 'all' && in_array($statusFilter, self::ALLOWED_ISSUE_STATUSES, true)) {
            $where[] = 'status = ?';
            $params[] = $statusFilter;
        }

        $sql = 'SELECT * FROM user_issues WHERE ' . implode(' AND ', $where)
            . " ORDER BY FIELD(status, 'open', 'in_progress', 'resolved'), updated_at DESC, created_at DESC LIMIT 100";
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll();
    }

    public static function submitUserIssue(string $userId, array $profile, array $input): array
    {
        $category = (string)($input['category'] ?? 'feedback');
        if (!in_array($category, self::ALLOWED_ISSUE_CATEGORIES, true)) {
            $category = 'feedback';
        }
        $subject = trim(strip_tags((string)($input['subject'] ?? '')));
        $message = trim(strip_tags((string)($input['message'] ?? '')));

        if (mb_strlen($subject) < 3 || mb_strlen($subject) > 120) {
            return ['ok' => false, 'status' => 400, 'error' => 'Subject must be between 3 and 120 characters.'];
        }
        if (mb_strlen($message) < 8 || mb_strlen($message) > 1500) {
            return ['ok' => false, 'status' => 400, 'error' => 'Please describe the issue or feedback (8-1500 characters).'];
        }

        $mediaId = null;
        $mediaTitle = null;
        $candidateMedia = trim((string)($input['media_id'] ?? ''));
        if ($candidateMedia !== '') {
            $media = self::findById($candidateMedia);
            if ($media && !ProfileController::isMediaBlockedForProfile($profile, $media)) {
                $mediaId = (string)$media['id'];
                $mediaTitle = (string)$media['title'];
            }
        }

        $pdo = Database::connection();
        $issueId = bin2hex(random_bytes(16));
        $pdo->prepare(
            'INSERT INTO user_issues
             (id, user_id, profile_id, profile_name, media_id, media_title, category, subject, message, status)
             VALUES (:id, :uid, :pid, :pname, :mid, :mtitle, :cat, :subj, :msg, \'open\')'
        )->execute([
            ':id' => $issueId,
            ':uid' => $userId,
            ':pid' => (string)$profile['id'],
            ':pname' => mb_substr((string)$profile['name'], 0, 32),
            ':mid' => $mediaId,
            ':mtitle' => $mediaTitle !== null ? mb_substr($mediaTitle, 0, 180) : null,
            ':cat' => $category,
            ':subj' => $subject,
            ':msg' => $message,
        ]);

        $pdo->prepare(
            'INSERT INTO security_audit_log (id, user_id, event_name, detail, ip_hash)
             VALUES (:id, :uid, :ev, :detail, :ip)'
        )->execute([
            ':id' => bin2hex(random_bytes(16)),
            ':uid' => $userId,
            ':ev' => 'ISSUE_REPORTED',
            ':detail' => mb_substr("Profile \"{$profile['name']}\" submitted issue \"{$subject}\".", 0, 255),
            ':ip' => Security::clientIpHash(),
        ]);

        return ['ok' => true, 'status' => 201, 'issue_id' => $issueId];
    }

    public static function resolveUserIssue(string $userId, array $profile, array $input): array
    {
        if ((int)($profile['is_primary'] ?? 0) !== 1 || (int)($profile['is_kids'] ?? 0) === 1) {
            return ['ok' => false, 'status' => 403, 'error' => 'Primary household admin profile required.'];
        }
        $issueId = trim((string)($input['issue_id'] ?? ''));
        $status = trim((string)($input['status'] ?? 'resolved'));
        if ($issueId === '' || !in_array($status, self::ALLOWED_ISSUE_STATUSES, true)) {
            return ['ok' => false, 'status' => 400, 'error' => 'Valid issue ID and status are required.'];
        }
        $adminReply = mb_substr(trim(strip_tags((string)($input['admin_reply'] ?? ''))), 0, 1500);

        $pdo = Database::connection();
        $stmt = $pdo->prepare('SELECT id, subject FROM user_issues WHERE id = ? AND user_id = ? LIMIT 1');
        $stmt->execute([$issueId, $userId]);
        $existing = $stmt->fetch();
        if (!$existing) {
            return ['ok' => false, 'status' => 404, 'error' => 'Issue report not found.'];
        }

        $resolvedAt = $status === 'resolved' ? date('Y-m-d H:i:s') : null;
        $resolver = ($status === 'resolved' || $adminReply !== '') ? (string)$profile['name'] : null;

        $pdo->prepare(
            'UPDATE user_issues
             SET status = :status, admin_reply = :reply, resolved_by_name = :resolver, resolved_at = :res_at
             WHERE id = :id AND user_id = :uid'
        )->execute([
            ':status' => $status,
            ':reply' => $adminReply,
            ':resolver' => $resolver,
            ':res_at' => $resolvedAt,
            ':id' => $issueId,
            ':uid' => $userId,
        ]);

        $pdo->prepare(
            'INSERT INTO security_audit_log (id, user_id, event_name, detail, ip_hash)
             VALUES (:id, :uid, :ev, :detail, :ip)'
        )->execute([
            ':id' => bin2hex(random_bytes(16)),
            ':uid' => $userId,
            ':ev' => 'ISSUE_UPDATED',
            ':detail' => mb_substr("Admin \"{$profile['name']}\" marked issue \"{$existing['subject']}\" as {$status}.", 0, 255),
            ':ip' => Security::clientIpHash(),
        ]);

        return ['ok' => true, 'status' => 200];
    }

    private static function recordMediaActivity(
        \PDO $pdo,
        string $userId,
        string $adminProfileName,
        string $actionType,
        ?string $mediaId,
        string $mediaTitle,
        string $summary,
        array $changedFields,
        bool $imageChanged,
        ?string $previousImageUrl,
        ?string $nextImageUrl
    ): void {
        if (!in_array($actionType, self::ALLOWED_ACTIVITY_ACTIONS, true)) {
            return;
        }
        $pdo->prepare(
            'INSERT INTO media_activity_log
             (id, user_id, admin_account_id, admin_profile_name, action_type, media_id, media_title,
              summary, changed_fields_json, image_changed, previous_image_url, next_image_url)
             VALUES
             (:id, :uid, :aid, :pname, :action, :mid, :mtitle,
              :summary, :diffs, :img_changed, :prev_img, :next_img)'
        )->execute([
            ':id' => bin2hex(random_bytes(16)),
            ':uid' => $userId,
            ':aid' => $userId,
            ':pname' => mb_substr(trim($adminProfileName) ?: 'Admin', 0, 32),
            ':action' => $actionType,
            ':mid' => $mediaId,
            ':mtitle' => mb_substr(trim($mediaTitle), 0, 180),
            ':summary' => mb_substr(trim($summary), 0, 255),
            ':diffs' => json_encode(array_values($changedFields), JSON_UNESCAPED_SLASHES) ?: '[]',
            ':img_changed' => $imageChanged ? 1 : 0,
            ':prev_img' => $previousImageUrl !== null ? mb_substr($previousImageUrl, 0, 512) : null,
            ':next_img' => $nextImageUrl !== null ? mb_substr($nextImageUrl, 0, 512) : null,
        ]);
    }

    public static function updateCustomMedia(string $userId, array $profile, string $mediaId, array $input): array
    {
        if ((int)($profile['is_primary'] ?? 0) !== 1 || (int)($profile['is_kids'] ?? 0) === 1) {
            return ['ok' => false, 'status' => 403, 'error' => 'Primary household admin profile required.'];
        }
        $existing = self::findById($mediaId);
        if (!$existing || empty($existing['is_custom'])) {
            return ['ok' => false, 'status' => 404, 'error' => 'Custom media item not found.'];
        }

        $nextTitle = trim(strip_tags((string)($input['title'] ?? $existing['title'])));
        if (mb_strlen($nextTitle) < 2) {
            return ['ok' => false, 'status' => 400, 'error' => 'Title must be at least 2 characters.'];
        }
        $nextRating = (string)($input['maturity_rating'] ?? $existing['maturity_rating']);
        if (!array_key_exists($nextRating, Security::MATURITY_ORDER)) {
            $nextRating = (string)$existing['maturity_rating'];
        }
        $nextDirector = trim(strip_tags((string)($input['director'] ?? $existing['director']))) ?: (string)$existing['director'];
        $rawBackdrop = trim((string)($input['backdrop_url'] ?? ''));
        $nextBackdrop = (string)$existing['backdrop_url'];
        if ($rawBackdrop !== '') {
            $checked = Security::validateCoverBackdropUrl($rawBackdrop);
            if ($checked === null) {
                return ['ok' => false, 'status' => 400, 'error' => 'Cover image URL must be a valid https:// link or /assets/ path.'];
            }
            $nextBackdrop = $checked;
        }

        $diffs = [];
        $push = static function (string $field, string $label, string $prev, string $next) use (&$diffs): void {
            if ($prev !== $next) {
                $diffs[] = [
                    'field' => $field,
                    'label' => $label,
                    'previousValue' => mb_strlen($prev) > 96 ? mb_substr($prev, 0, 95) . '…' : $prev,
                    'nextValue' => mb_strlen($next) > 96 ? mb_substr($next, 0, 95) . '…' : $next,
                ];
            }
        };
        $push('title', 'Title', (string)$existing['title'], $nextTitle);
        $push('director', 'Director', (string)$existing['director'], $nextDirector);
        $push('maturity_rating', 'Maturity Rating', (string)$existing['maturity_rating'], $nextRating);
        $imageChanged = (string)$existing['backdrop_url'] !== $nextBackdrop;
        if ($imageChanged) {
            $push('backdrop_url', 'Cover Image', (string)$existing['backdrop_url'], $nextBackdrop);
        }

        $onlyImage = $imageChanged && count($diffs) === 1;
        $actionType = $onlyImage ? 'image_changed' : 'updated';
        $summary = count($diffs) === 0
            ? "Saved \"{$nextTitle}\" with no field changes."
            : ($onlyImage
                ? "Replaced cover image for \"{$nextTitle}\"."
                : 'Updated ' . implode(', ', array_column($diffs, 'label')) . " on \"{$nextTitle}\".");

        $pdo = Database::connection();
        $pdo->beginTransaction();
        try {
            $pdo->prepare(
                'UPDATE media_items
                 SET title = :title, director = :director, maturity_rating = :rating, backdrop_url = :backdrop
                 WHERE id = :id AND is_custom = 1'
            )->execute([
                ':title' => mb_substr($nextTitle, 0, 180),
                ':director' => mb_substr($nextDirector, 0, 120),
                ':rating' => $nextRating,
                ':backdrop' => mb_substr($nextBackdrop, 0, 512),
                ':id' => $mediaId,
            ]);

            self::recordMediaActivity(
                $pdo,
                $userId,
                (string)($profile['name'] ?? 'Admin'),
                $actionType,
                $mediaId,
                $nextTitle,
                $summary,
                $diffs,
                $imageChanged,
                $imageChanged ? (string)$existing['backdrop_url'] : null,
                $imageChanged ? $nextBackdrop : null
            );

            $pdo->prepare(
                'INSERT INTO security_audit_log (id, user_id, event_name, detail, ip_hash)
                 VALUES (:id, :uid, :ev, :detail, :ip)'
            )->execute([
                ':id' => bin2hex(random_bytes(16)),
                ':uid' => $userId,
                ':ev' => $onlyImage ? 'MEDIA_IMAGE_CHANGED' : 'MEDIA_UPDATED',
                ':detail' => mb_substr($summary, 0, 255),
                ':ip' => Security::clientIpHash(),
            ]);

            $pdo->commit();
            return ['ok' => true, 'status' => 200];
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            return ['ok' => false, 'status' => 500, 'error' => 'Failed to update media entry.'];
        }
    }

    public static function listMediaActivity(
        string $userId,
        array $profile,
        string $actionFilter = 'all',
        string $search = ''
    ): array {
        if ((int)($profile['is_primary'] ?? 0) !== 1 || (int)($profile['is_kids'] ?? 0) === 1) {
            return [
                'ok' => false,
                'status' => 403,
                'entries' => [],
                'counts' => [
                    'all' => 0,
                    'added' => 0,
                    'updated' => 0,
                    'deleted' => 0,
                    'image_changed' => 0,
                    'video_uploaded' => 0,
                    'comment_deleted' => 0,
                ],
            ];
        }

        $pdo = Database::connection();
        $stmt = $pdo->prepare(
            'SELECT * FROM media_activity_log
             WHERE user_id = ?
             ORDER BY created_at DESC
             LIMIT 200'
        );
        $stmt->execute([$userId]);
        $rows = $stmt->fetchAll();

        $counts = [
            'all' => count($rows),
            'added' => 0,
            'updated' => 0,
            'deleted' => 0,
            'image_changed' => 0,
            'video_uploaded' => 0,
            'comment_deleted' => 0,
        ];

        $normalizedFilter = in_array($actionFilter, self::ALLOWED_ACTIVITY_ACTIONS, true) ? $actionFilter : 'all';
        $q = mb_strtolower(trim(strip_tags($search)));
        $entries = [];

        foreach ($rows as $row) {
            $type = (string)($row['action_type'] ?? 'updated');
            if (array_key_exists($type, $counts)) {
                $counts[$type]++;
            }
            if ($normalizedFilter !== 'all' && $type !== $normalizedFilter) {
                continue;
            }
            $decodedDiffs = json_decode((string)($row['changed_fields_json'] ?? '[]'), true);
            $diffs = is_array($decodedDiffs) ? $decodedDiffs : [];
            if ($q !== '') {
                $diffText = implode(' ', array_map(
                    static fn($d): string => is_array($d)
                        ? (($d['label'] ?? '') . ' ' . ($d['previousValue'] ?? '') . ' ' . ($d['nextValue'] ?? ''))
                        : '',
                    $diffs
                ));
                $haystack = mb_strtolower(
                    (string)($row['media_title'] ?? '') . ' '
                    . (string)($row['summary'] ?? '') . ' '
                    . (string)($row['admin_profile_name'] ?? '') . ' '
                    . (string)($row['admin_account_id'] ?? '') . ' '
                    . $type . ' '
                    . $diffText
                );
                if (mb_strpos($haystack, $q) === false) {
                    continue;
                }
            }
            $row['changed_fields'] = $diffs;
            $entries[] = $row;
        }

        return [
            'ok' => true,
            'status' => 200,
            'entries' => $entries,
            'counts' => $counts,
        ];
    }

    public static function getRatingSummary(string $userId, string $mediaId, ?string $profileId = null): array
    {
        $pdo = Database::connection();
        $stmt = $pdo->prepare(
            'SELECT COUNT(*) AS rating_count, ROUND(AVG(rating), 1) AS average_rating
             FROM media_ratings
             WHERE user_id = ? AND media_id = ?'
        );
        $stmt->execute([$userId, $mediaId]);
        $row = $stmt->fetch() ?: ['rating_count' => 0, 'average_rating' => null];
        $userRating = null;
        if ($profileId !== null && $profileId !== '') {
            $mine = $pdo->prepare(
                'SELECT rating FROM media_ratings WHERE user_id = ? AND profile_id = ? AND media_id = ? LIMIT 1'
            );
            $mine->execute([$userId, $profileId, $mediaId]);
            $val = $mine->fetchColumn();
            if ($val !== false) {
                $userRating = (int)$val;
            }
        }
        return [
            'average_rating' => $row['average_rating'] !== null ? (float)$row['average_rating'] : null,
            'rating_count' => (int)$row['rating_count'],
            'user_rating' => $userRating,
        ];
    }

    public static function setMediaRating(string $userId, array $profile, string $mediaId, $rawRating): array
    {
        $media = self::findById($mediaId);
        if (!$media) {
            return ['ok' => false, 'status' => 404, 'error' => 'Title not found.'];
        }
        if (ProfileController::isMediaBlockedForProfile($profile, $media)) {
            return ['ok' => false, 'status' => 403, 'error' => 'Title restricted for this profile.'];
        }
        $pdo = Database::connection();
        if ($rawRating === null || $rawRating === '' || (int)$rawRating === 0) {
            $pdo->prepare('DELETE FROM media_ratings WHERE user_id = ? AND profile_id = ? AND media_id = ?')
                ->execute([$userId, (string)$profile['id'], $mediaId]);
            return ['ok' => true, 'status' => 200, 'rating' => self::getRatingSummary($userId, $mediaId, (string)$profile['id'])];
        }
        $rating = (int)$rawRating;
        if ($rating < 1 || $rating > 5) {
            return ['ok' => false, 'status' => 400, 'error' => 'Rating must be between 1 and 5.'];
        }
        $pdo->prepare(
            'INSERT INTO media_ratings (user_id, profile_id, media_id, rating)
             VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE rating = VALUES(rating), updated_at = CURRENT_TIMESTAMP'
        )->execute([$userId, (string)$profile['id'], $mediaId, $rating]);

        return ['ok' => true, 'status' => 200, 'rating' => self::getRatingSummary($userId, $mediaId, (string)$profile['id'])];
    }

    public static function listCommentsForMedia(string $userId, array $profile, string $mediaId): array
    {
        $media = self::findById($mediaId);
        if (!$media) {
            return ['ok' => false, 'status' => 404, 'error' => 'Title not found.', 'comments' => []];
        }
        if (ProfileController::isMediaBlockedForProfile($profile, $media)) {
            return ['ok' => false, 'status' => 403, 'error' => 'Title restricted for this profile.', 'comments' => []];
        }
        $pdo = Database::connection();
        $stmt = $pdo->prepare(
            'SELECT c.*,
                    (SELECT COUNT(*) FROM media_comment_flags cf WHERE cf.comment_id = c.id) AS flagged_count,
                    (SELECT COUNT(*) FROM media_comment_flags cf WHERE cf.comment_id = c.id AND cf.profile_id = ?) AS has_flagged
             FROM media_comments c
             WHERE c.user_id = ? AND c.media_id = ?
             ORDER BY c.created_at DESC
             LIMIT 100'
        );
        $stmt->execute([(string)$profile['id'], $userId, $mediaId]);
        $comments = $stmt->fetchAll();
        return [
            'ok' => true,
            'status' => 200,
            'comments' => $comments,
            'rating' => self::getRatingSummary($userId, $mediaId, (string)$profile['id']),
        ];
    }

    public static function createComment(string $userId, array $profile, string $mediaId, string $rawBody): array
    {
        $media = self::findById($mediaId);
        if (!$media) {
            return ['ok' => false, 'status' => 404, 'error' => 'Title not found.'];
        }
        if (ProfileController::isMediaBlockedForProfile($profile, $media)) {
            return ['ok' => false, 'status' => 403, 'error' => 'Title restricted for this profile.'];
        }
        $body = mb_substr(trim(strip_tags($rawBody)), 0, 600);
        if (mb_strlen($body) < 2) {
            return ['ok' => false, 'status' => 400, 'error' => 'Please write at least 2 characters for your comment.'];
        }
        $pdo = Database::connection();
        $id = bin2hex(random_bytes(16));
        $pdo->prepare(
            'INSERT INTO media_comments (id, user_id, profile_id, profile_name, avatar_key, media_id, media_title, body)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $id,
            $userId,
            (string)$profile['id'],
            mb_substr((string)$profile['name'], 0, 32),
            (string)($profile['avatar_key'] ?? 'crimson'),
            $mediaId,
            mb_substr((string)$media['title'], 0, 180),
            $body,
        ]);
        return ['ok' => true, 'status' => 201, 'comment_id' => $id];
    }

    public static function toggleCommentFlag(string $userId, array $profile, string $commentId): array
    {
        $pdo = Database::connection();
        $stmt = $pdo->prepare('SELECT id, media_id FROM media_comments WHERE id = ? AND user_id = ? LIMIT 1');
        $stmt->execute([$commentId, $userId]);
        $comment = $stmt->fetch();
        if (!$comment) {
            return ['ok' => false, 'status' => 404, 'error' => 'Comment not found.'];
        }
        $media = self::findById((string)$comment['media_id']);
        if (!$media || ProfileController::isMediaBlockedForProfile($profile, $media)) {
            return ['ok' => false, 'status' => 403, 'error' => 'Not authorized to interact with this title.'];
        }
        $exists = $pdo->prepare('SELECT 1 FROM media_comment_flags WHERE comment_id = ? AND profile_id = ? LIMIT 1');
        $exists->execute([$commentId, (string)$profile['id']]);
        if ($exists->fetchColumn()) {
            $pdo->prepare('DELETE FROM media_comment_flags WHERE comment_id = ? AND profile_id = ?')
                ->execute([$commentId, (string)$profile['id']]);
            return ['ok' => true, 'status' => 200, 'has_flagged' => false];
        }
        $pdo->prepare('INSERT INTO media_comment_flags (comment_id, profile_id) VALUES (?, ?)')
            ->execute([$commentId, (string)$profile['id']]);
        return ['ok' => true, 'status' => 200, 'has_flagged' => true];
    }

    public static function listAdminComments(string $userId, array $profile, string $filter = 'all', string $search = ''): array
    {
        if ((int)($profile['is_primary'] ?? 0) !== 1 || (int)($profile['is_kids'] ?? 0) === 1) {
            return ['ok' => false, 'status' => 403, 'comments' => [], 'counts' => ['all' => 0, 'flagged' => 0]];
        }
        $pdo = Database::connection();
        $stmt = $pdo->prepare(
            'SELECT c.*,
                    (SELECT COUNT(*) FROM media_comment_flags cf WHERE cf.comment_id = c.id) AS flagged_count
             FROM media_comments c
             WHERE c.user_id = ?
             ORDER BY c.created_at DESC
             LIMIT 200'
        );
        $stmt->execute([$userId]);
        $rows = $stmt->fetchAll();

        $q = mb_strtolower(trim(strip_tags($search)));
        $flaggedCount = 0;
        $filtered = [];
        foreach ($rows as $row) {
            $fc = (int)($row['flagged_count'] ?? 0);
            if ($fc > 0) {
                $flaggedCount++;
            }
            if ($filter === 'flagged' && $fc === 0) {
                continue;
            }
            if ($q !== '') {
                $hay = mb_strtolower(
                    (string)($row['media_title'] ?? '') . ' ' . (string)($row['profile_name'] ?? '') . ' ' . (string)($row['body'] ?? '')
                );
                if (mb_strpos($hay, $q) === false) {
                    continue;
                }
            }
            $filtered[] = $row;
        }
        return [
            'ok' => true,
            'status' => 200,
            'comments' => $filtered,
            'counts' => ['all' => count($rows), 'flagged' => $flaggedCount],
        ];
    }

    public static function deleteComment(string $userId, array $profile, string $commentId, bool $adminOnly = false): array
    {
        $isAdmin = (int)($profile['is_primary'] ?? 0) === 1 && (int)($profile['is_kids'] ?? 0) === 0;
        if ($adminOnly && !$isAdmin) {
            return ['ok' => false, 'status' => 403, 'error' => 'Primary household admin profile required.'];
        }
        $pdo = Database::connection();
        $stmt = $pdo->prepare('SELECT * FROM media_comments WHERE id = ? AND user_id = ? LIMIT 1');
        $stmt->execute([$commentId, $userId]);
        $target = $stmt->fetch();
        if (!$target) {
            return ['ok' => false, 'status' => 404, 'error' => 'Comment not found.'];
        }
        if ((string)$target['profile_id'] !== (string)$profile['id'] && !$isAdmin) {
            return ['ok' => false, 'status' => 403, 'error' => 'You can only delete your own comments.'];
        }

        $pdo->beginTransaction();
        try {
            $pdo->prepare('DELETE FROM media_comments WHERE id = ? AND user_id = ?')->execute([$commentId, $userId]);
            if ($isAdmin) {
                $snippet = mb_strlen((string)$target['body']) > 96
                    ? mb_substr((string)$target['body'], 0, 95) . '…'
                    : (string)$target['body'];
                $pdo->prepare(
                    'INSERT INTO security_audit_log (id, user_id, event_name, detail, ip_hash)
                     VALUES (:id, :uid, :ev, :detail, :ip)'
                )->execute([
                    ':id' => bin2hex(random_bytes(16)),
                    ':uid' => $userId,
                    ':ev' => 'COMMENT_DELETED',
                    ':detail' => mb_substr("Admin \"{$profile['name']}\" deleted comment by \"{$target['profile_name']}\" on \"{$target['media_title']}\".", 0, 255),
                    ':ip' => Security::clientIpHash(),
                ]);

                self::recordMediaActivity(
                    $pdo,
                    $userId,
                    (string)($profile['name'] ?? 'Admin'),
                    'comment_deleted',
                    (string)$target['media_id'],
                    (string)$target['media_title'],
                    "Moderated and removed comment by \"{$target['profile_name']}\" on \"{$target['media_title']}\".",
                    [
                        ['field' => 'author', 'label' => 'Author', 'previousValue' => (string)$target['profile_name'], 'nextValue' => 'Removed'],
                        ['field' => 'comment', 'label' => 'Comment', 'previousValue' => $snippet, 'nextValue' => 'Deleted'],
                    ],
                    false,
                    null,
                    null
                );
            }
            $pdo->commit();
            return ['ok' => true, 'status' => 200];
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            return ['ok' => false, 'status' => 500, 'error' => 'Failed to delete comment.'];
        }
    }

    public static function listEpisodesForMedia(array $profile, string $mediaId): array
    {
        $media = self::findById($mediaId);
        if (!$media) {
            return ['ok' => false, 'status' => 404, 'error' => 'Title not found.', 'episodes' => [], 'seasons' => [], 'next_episode' => null];
        }
        if (ProfileController::isMediaBlockedForProfile($profile, $media)) {
            return ['ok' => false, 'status' => 403, 'error' => 'Title restricted for this profile.', 'episodes' => [], 'seasons' => [], 'next_episode' => null];
        }

        $pdo = Database::connection();
        $stmt = $pdo->prepare(
            'SELECT e.*,
                    COALESCE(ep.position_seconds, 0) AS progress_seconds,
                    COALESCE(ep.completed, 0) AS completed
             FROM media_episodes e
             LEFT JOIN episode_progress ep
               ON ep.episode_id = e.id AND ep.profile_id = ?
             WHERE e.media_id = ?
             ORDER BY e.season_number ASC, e.episode_number ASC'
        );
        $stmt->execute([(string)$profile['id'], $mediaId]);
        $episodes = $stmt->fetchAll() ?: [];

        $seasons = [];
        $inProgress = null;
        $firstUnwatched = null;
        foreach ($episodes as $ep) {
            $s = (int)$ep['season_number'];
            if (!in_array($s, $seasons, true)) {
                $seasons[] = $s;
            }
            $done = (int)($ep['completed'] ?? 0) === 1;
            $pos = (int)($ep['progress_seconds'] ?? 0);
            if ($inProgress === null && $pos > 0 && !$done) {
                $inProgress = $ep;
            }
            if ($firstUnwatched === null && !$done) {
                $firstUnwatched = $ep;
            }
        }
        sort($seasons);

        return [
            'ok' => true,
            'status' => 200,
            'media_id' => $mediaId,
            'seasons' => $seasons,
            'episodes' => $episodes,
            'next_episode' => $inProgress ?? $firstUnwatched ?? ($episodes[0] ?? null),
        ];
    }

    public static function createEpisode(string $userId, array $profile, string $mediaId, array $input, string $mediaRoot = ''): array
    {
        if ((int)($profile['is_primary'] ?? 0) !== 1 || (int)($profile['is_kids'] ?? 0) === 1) {
            return ['ok' => false, 'status' => 403, 'error' => 'Primary household admin profile required.'];
        }
        $media = self::findById($mediaId);
        if (!$media || ($media['media_type'] ?? '') !== 'show') {
            return ['ok' => false, 'status' => 404, 'error' => 'Series not found.'];
        }

        $seasonNumber = max(1, min(50, (int)($input['season_number'] ?? 1)));
        $episodeNumber = max(1, min(200, (int)($input['episode_number'] ?? 1)));
        $title = mb_substr(trim(strip_tags((string)($input['title'] ?? ''))), 0, 120);
        if (mb_strlen($title) < 2) {
            return ['ok' => false, 'status' => 400, 'error' => 'Episode title must be at least 2 characters.'];
        }
        $synopsis = mb_substr(trim(strip_tags((string)($input['synopsis'] ?? ''))), 0, 600);
        if ($synopsis === '') {
            $synopsis = "Season {$seasonNumber}, Episode {$episodeNumber} of {$media['title']}.";
        }
        $durationLabel = mb_substr(trim(strip_tags((string)($input['duration_label'] ?? '48m'))) ?: '48m', 0, 24);
        $durationSeconds = max(5, min(36000, (int)($input['duration_seconds'] ?? 24)));
        $introStart = isset($input['intro_start_sec']) && $input['intro_start_sec'] !== ''
            ? max(0, min($durationSeconds, (int)$input['intro_start_sec']))
            : 2;
        $introEnd = isset($input['intro_end_sec']) && $input['intro_end_sec'] !== ''
            ? max($introStart, min($durationSeconds, (int)$input['intro_end_sec']))
            : min($durationSeconds, 7);
        $recapEnd = isset($input['recap_end_sec']) && (int)$input['recap_end_sec'] > 0
            ? min($durationSeconds, (int)$input['recap_end_sec'])
            : null;

        $thumbnailUrl = (string)$media['backdrop_url'];
        $rawThumb = trim((string)($input['thumbnail_url'] ?? ''));
        if ($rawThumb !== '') {
            $checked = Security::validateCoverBackdropUrl($rawThumb);
            if ($checked === null) {
                return ['ok' => false, 'status' => 400, 'error' => 'Thumbnail URL must be a valid https:// link or studio path.'];
            }
            $thumbnailUrl = $checked;
        }

        $mediaFilename = !empty($media['media_filename']) ? (string)$media['media_filename'] : null;
        $candidate = basename(trim((string)($input['media_filename'] ?? '')));
        if ($candidate !== '' && preg_match('/\.(mp4|webm)$/i', $candidate)) {
            if ($mediaRoot === '' || Security::resolveSafeMediaPath($mediaRoot, $candidate) !== null) {
                $mediaFilename = $candidate;
            }
        }

        $epId = 'ep-' . bin2hex(random_bytes(6));
        $pdo = Database::connection();
        $pdo->beginTransaction();
        try {
            $pdo->prepare(
                'INSERT INTO media_episodes
                 (id, media_id, season_number, episode_number, title, synopsis, duration_label, duration_seconds,
                  thumbnail_url, media_filename, intro_start_sec, intro_end_sec, recap_end_sec, is_custom)
                 VALUES
                 (:id, :mid, :s, :e, :title, :syn, :dlabel, :dsec, :thumb, :file, :istart, :iend, :rend, 1)'
            )->execute([
                ':id' => $epId,
                ':mid' => $mediaId,
                ':s' => $seasonNumber,
                ':e' => $episodeNumber,
                ':title' => $title,
                ':syn' => $synopsis,
                ':dlabel' => $durationLabel,
                ':dsec' => $durationSeconds,
                ':thumb' => mb_substr($thumbnailUrl, 0, 512),
                ':file' => $mediaFilename,
                ':istart' => $introStart,
                ':iend' => $introEnd,
                ':rend' => $recapEnd,
            ]);

            self::recordMediaActivity(
                $pdo,
                $userId,
                (string)($profile['name'] ?? 'Admin'),
                'updated',
                $mediaId,
                (string)$media['title'],
                "Added S{$seasonNumber} E{$episodeNumber} \"{$title}\" to \"{$media['title']}\".",
                [['field' => 'episode', 'label' => 'Episode Added', 'previousValue' => '—', 'nextValue' => "S{$seasonNumber} E{$episodeNumber}: {$title}"]],
                false,
                null,
                null
            );
            $pdo->commit();
            return ['ok' => true, 'status' => 201, 'episode_id' => $epId];
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            return ['ok' => false, 'status' => 500, 'error' => 'Failed to save episode (verify season/episode number is unique).'];
        }
    }

    public static function deleteEpisode(string $userId, array $profile, string $mediaId, string $episodeId): array
    {
        if ((int)($profile['is_primary'] ?? 0) !== 1 || (int)($profile['is_kids'] ?? 0) === 1) {
            return ['ok' => false, 'status' => 403, 'error' => 'Primary household admin profile required.'];
        }
        $pdo = Database::connection();
        $stmt = $pdo->prepare('SELECT * FROM media_episodes WHERE id = ? AND media_id = ? AND is_custom = 1 LIMIT 1');
        $stmt->execute([$episodeId, $mediaId]);
        $ep = $stmt->fetch();
        if (!$ep) {
            return ['ok' => false, 'status' => 404, 'error' => 'Custom episode not found.'];
        }
        $media = self::findById($mediaId);
        $pdo->prepare('DELETE FROM media_episodes WHERE id = ? AND media_id = ? AND is_custom = 1')->execute([$episodeId, $mediaId]);

        self::recordMediaActivity(
            $pdo,
            $userId,
            (string)($profile['name'] ?? 'Admin'),
            'updated',
            $mediaId,
            (string)($media['title'] ?? $mediaId),
            "Removed S{$ep['season_number']} E{$ep['episode_number']} \"{$ep['title']}\".",
            [['field' => 'episode', 'label' => 'Episode Removed', 'previousValue' => "S{$ep['season_number']} E{$ep['episode_number']}: {$ep['title']}", 'nextValue' => 'Deleted']],
            false,
            null,
            null
        );
        return ['ok' => true, 'status' => 200];
    }

    public static function getAdminAnalytics(string $userId, array $profile): array
    {
        if ((int)($profile['is_primary'] ?? 0) !== 1 || (int)($profile['is_kids'] ?? 0) === 1) {
            return ['ok' => false, 'status' => 403, 'error' => 'Primary household admin profile required.'];
        }
        $pdo = Database::connection();

        $summaryRow = $pdo->query(
            'SELECT
                COUNT(*) AS total_titles,
                SUM(CASE WHEN media_type = "movie" THEN 1 ELSE 0 END) AS movies_count,
                SUM(CASE WHEN media_type = "show" THEN 1 ELSE 0 END) AS shows_count,
                SUM(CASE WHEN is_upcoming = 1 THEN 1 ELSE 0 END) AS upcoming_count,
                SUM(CASE WHEN is_custom = 1 THEN 1 ELSE 0 END) AS custom_count,
                COALESCE(SUM(view_count), 0) AS total_views
             FROM media_items'
        )->fetch() ?: [];

        $totalEpisodes = (int)$pdo->query('SELECT COUNT(*) FROM media_episodes')->fetchColumn();

        $whStmt = $pdo->prepare(
            'SELECT COUNT(*) AS total_sessions, COALESCE(SUM(wh.completed), 0) AS completed_sessions
             FROM watch_history wh
             INNER JOIN user_profiles p ON p.id = wh.profile_id
             WHERE p.user_id = ?'
        );
        $whStmt->execute([$userId]);
        $whRow = $whStmt->fetch() ?: ['total_sessions' => 0, 'completed_sessions' => 0];
        $totalSessions = (int)$whRow['total_sessions'];
        $completedSessions = (int)$whRow['completed_sessions'];

        $ratStmt = $pdo->prepare('SELECT COUNT(*) AS cnt, ROUND(AVG(rating), 1) AS avg_rating FROM media_ratings WHERE user_id = ?');
        $ratStmt->execute([$userId]);
        $ratRow = $ratStmt->fetch() ?: ['cnt' => 0, 'avg_rating' => null];

        $cmtStmt = $pdo->prepare('SELECT COUNT(*) FROM media_comments WHERE user_id = ?');
        $cmtStmt->execute([$userId]);
        $totalComments = (int)$cmtStmt->fetchColumn();

        $flagStmt = $pdo->prepare(
            'SELECT COUNT(DISTINCT c.id) FROM media_comments c
             INNER JOIN media_comment_flags f ON f.comment_id = c.id
             WHERE c.user_id = ?'
        );
        $flagStmt->execute([$userId]);
        $flaggedComments = (int)$flagStmt->fetchColumn();

        $issueStmt = $pdo->prepare("SELECT COUNT(*) FROM user_issues WHERE user_id = ? AND status = 'open'");
        $issueStmt->execute([$userId]);
        $openIssues = (int)$issueStmt->fetchColumn();

        $topWatched = $pdo->query(
            'SELECT id, title, media_type, maturity_rating, backdrop_url, view_count
             FROM media_items
             WHERE is_upcoming = 0
             ORDER BY view_count DESC
             LIMIT 6'
        )->fetchAll() ?: [];

        $topRatedStmt = $pdo->prepare(
            'SELECT m.id, m.title, m.media_type, m.maturity_rating, m.backdrop_url,
                    ROUND(AVG(r.rating), 1) AS average_rating, COUNT(r.rating) AS rating_count
             FROM media_ratings r
             INNER JOIN media_items m ON m.id = r.media_id
             WHERE r.user_id = ?
             GROUP BY m.id, m.title, m.media_type, m.maturity_rating, m.backdrop_url
             ORDER BY average_rating DESC, rating_count DESC
             LIMIT 6'
        );
        $topRatedStmt->execute([$userId]);
        $topRated = $topRatedStmt->fetchAll() ?: [];

        $genres = $pdo->query(
            'SELECT g.name AS genre, COUNT(DISTINCT m.id) AS title_count, COALESCE(SUM(m.view_count), 0) AS view_count
             FROM genres g
             INNER JOIN media_genres mg ON mg.genre_id = g.id
             INNER JOIN media_items m ON m.id = mg.media_id
             WHERE m.is_upcoming = 0
             GROUP BY g.id, g.name
             ORDER BY view_count DESC'
        )->fetchAll() ?: [];

        return [
            'ok' => true,
            'status' => 200,
            'summary' => [
                'total_titles' => (int)($summaryRow['total_titles'] ?? 0),
                'movies_count' => (int)($summaryRow['movies_count'] ?? 0),
                'shows_count' => (int)($summaryRow['shows_count'] ?? 0),
                'upcoming_count' => (int)($summaryRow['upcoming_count'] ?? 0),
                'custom_count' => (int)($summaryRow['custom_count'] ?? 0),
                'total_episodes' => $totalEpisodes,
                'total_views' => (int)($summaryRow['total_views'] ?? 0),
                'total_watch_sessions' => $totalSessions,
                'completed_sessions' => $completedSessions,
                'completion_rate' => $totalSessions > 0 ? (int)round(($completedSessions / $totalSessions) * 100) : 0,
                'average_rating' => $ratRow['avg_rating'] !== null ? (float)$ratRow['avg_rating'] : null,
                'total_ratings' => (int)($ratRow['cnt'] ?? 0),
                'total_comments' => $totalComments,
                'flagged_comments' => $flaggedComments,
                'open_issues' => $openIssues,
            ],
            'top_watched' => $topWatched,
            'top_rated' => $topRated,
            'genre_breakdown' => $genres,
        ];
    }

    public static function toggleReminder(array $profile, string $mediaId): array
    {
        $media = self::findById($mediaId);
        if (!$media) {
            return ['ok' => false, 'status' => 404, 'error' => 'Title not found.'];
        }
        if (ProfileController::isMediaBlockedForProfile($profile, $media)) {
            return ['ok' => false, 'status' => 403, 'error' => 'Title restricted for this profile.'];
        }

        $pdo = Database::connection();
        $pid = (string)$profile['id'];
        $check = $pdo->prepare('SELECT 1 FROM release_reminders WHERE profile_id = ? AND media_id = ? LIMIT 1');
        $check->execute([$pid, $mediaId]);
        if ($check->fetchColumn()) {
            $pdo->prepare('DELETE FROM release_reminders WHERE profile_id = ? AND media_id = ?')->execute([$pid, $mediaId]);
            return ['ok' => true, 'status' => 200, 'media_id' => $mediaId, 'reminder_set' => false];
        }
        $pdo->prepare('INSERT INTO release_reminders (profile_id, media_id) VALUES (?, ?)')->execute([$pid, $mediaId]);
        return ['ok' => true, 'status' => 200, 'media_id' => $mediaId, 'reminder_set' => true];
    }

    public static function listReminders(array $profile): array
    {
        $pdo = Database::connection();
        $allowedRatings = self::allowedRatings((string)$profile['max_rating']);
        $ratingPh = implode(',', array_fill(0, count($allowedRatings), '?'));
        $where = ['r.profile_id = ?', "m.maturity_rating IN ({$ratingPh})"];
        $params = array_merge([(string)$profile['id']], $allowedRatings);
        self::appendProfileBlockClauses($profile, $where, $params, 'm');
        $stmt = $pdo->prepare(
            'SELECT r.media_id
             FROM release_reminders r
             INNER JOIN media_items m ON m.id = r.media_id
             WHERE ' . implode(' AND ', $where) . '
             ORDER BY r.created_at DESC'
        );
        $stmt->execute($params);
        return array_column($stmt->fetchAll() ?: [], 'media_id');
    }

    public static function getChaptersForMedia(array $profile, string $mediaId, ?string $episodeId = null): array
    {
        $media = self::findById($mediaId);
        if (!$media) {
            return ['ok' => false, 'status' => 404, 'error' => 'Title not found.'];
        }
        if (ProfileController::isMediaBlockedForProfile($profile, $media)) {
            return ['ok' => false, 'status' => 403, 'error' => 'Title restricted for this profile.'];
        }

        $pdo = Database::connection();
        if ($episodeId !== null && $episodeId !== '') {
            $stmt = $pdo->prepare(
                'SELECT id, title, description, start_sec
                 FROM media_chapters
                 WHERE media_id = ? AND episode_id = ?
                 ORDER BY start_sec ASC'
            );
            $stmt->execute([$mediaId, $episodeId]);
        } else {
            $stmt = $pdo->prepare(
                'SELECT id, title, description, start_sec
                 FROM media_chapters
                 WHERE media_id = ? AND episode_id IS NULL
                 ORDER BY start_sec ASC'
            );
            $stmt->execute([$mediaId]);
        }
        $rows = $stmt->fetchAll() ?: [];
        if (empty($rows)) {
            $dur = max(12, (int)($media['duration_seconds'] ?? 24));
            $q = (int)floor($dur / 4);
            $rows = [
                ['id' => $mediaId . '-ch-1', 'title' => 'Opening Scene', 'description' => null, 'start_sec' => 0],
                ['id' => $mediaId . '-ch-2', 'title' => 'Act I · Inciting Moment', 'description' => null, 'start_sec' => max(1, $q)],
                ['id' => $mediaId . '-ch-3', 'title' => 'Act II · Turning Point', 'description' => null, 'start_sec' => max(2, $q * 2)],
                ['id' => $mediaId . '-ch-4', 'title' => 'Finale & Resolution', 'description' => null, 'start_sec' => max(3, $q * 3)],
            ];
        }
        return ['ok' => true, 'status' => 200, 'media_id' => $mediaId, 'episode_id' => $episodeId, 'chapters' => $rows];
    }

    public static function getRecommendations(string $userId, array $profile): array
    {
        $maxRating = (string)$profile['max_rating'];
        $allowedRatings = self::allowedRatings($maxRating);
        $inPh = implode(',', array_fill(0, count($allowedRatings), '?'));
        $pdo = Database::connection();

        $histWhere = ['h.profile_id = ?', 'm.is_upcoming = 0', "m.maturity_rating IN ({$inPh})"];
        $histParams = array_merge([(string)$profile['id']], $allowedRatings);
        self::appendProfileBlockClauses($profile, $histWhere, $histParams, 'm');

        $histStmt = $pdo->prepare(
            'SELECT m.id, m.title, m.director, m.media_type
             FROM watch_history h
             INNER JOIN media_items m ON m.id = h.media_id
             WHERE ' . implode(' AND ', $histWhere) . '
             ORDER BY h.watched_at DESC
             LIMIT 1'
        );
        $histStmt->execute($histParams);
        $basis = $histStmt->fetch() ?: null;
        $reason = $basis ? "Because you watched {$basis['title']}" : 'Curated from popular titles in your vault';

        if ($basis) {
            $recWhere = ['m.is_upcoming = 0', 'm.id <> ?', "m.maturity_rating IN ({$inPh})"];
            $recWhereParams = array_merge([(string)$basis['id']], $allowedRatings);
            self::appendProfileBlockClauses($profile, $recWhere, $recWhereParams, 'm');

            $recStmt = $pdo->prepare(
                'SELECT m.id, m.title, m.media_type, m.maturity_rating, m.release_year, m.duration_label, m.backdrop_url,
                        m.popularity_score, m.view_count,
                        COUNT(mg2.genre_id) AS shared_genres
                 FROM media_items m
                 LEFT JOIN media_genres mg2 ON mg2.media_id = m.id
                    AND mg2.genre_id IN (SELECT genre_id FROM media_genres WHERE media_id = ?)
                 WHERE ' . implode(' AND ', $recWhere) . '
                 GROUP BY m.id
                 ORDER BY (shared_genres * 4 + IF(m.director = ?, 3, 0) + IF(m.media_type = ?, 1, 0)) DESC,
                          m.popularity_score DESC
                 LIMIT 6'
            );
            $recStmt->execute(array_merge(
                [(string)$basis['id']],
                $recWhereParams,
                [(string)$basis['director'], (string)$basis['media_type']]
            ));
        } else {
            $recWhere = ['m.is_upcoming = 0', "m.maturity_rating IN ({$inPh})"];
            $recParams = $allowedRatings;
            self::appendProfileBlockClauses($profile, $recWhere, $recParams, 'm');

            $recStmt = $pdo->prepare(
                'SELECT m.id, m.title, m.media_type, m.maturity_rating, m.release_year, m.duration_label, m.backdrop_url,
                        m.popularity_score, m.view_count
                 FROM media_items m
                 WHERE ' . implode(' AND ', $recWhere) . '
                 ORDER BY m.popularity_score DESC, m.view_count DESC
                 LIMIT 6'
            );
            $recStmt->execute($recParams);
        }

        return [
            'ok' => true,
            'status' => 200,
            'basis_title' => $basis ? (string)$basis['title'] : null,
            'reason' => $reason,
            'items' => $recStmt->fetchAll() ?: [],
        ];
    }

    public static function exportAdminDataset(string $userId, array $profile, string $dataset, string $format): array
    {
        if ((int)($profile['is_primary'] ?? 0) !== 1 || (int)($profile['is_kids'] ?? 0) === 1) {
            return ['ok' => false, 'status' => 403, 'error' => 'Primary household admin profile required.'];
        }
        $dataset = strtolower(trim($dataset));
        $format = strtolower(trim($format));
        if (!in_array($dataset, ['catalog', 'analytics', 'activity'], true)) {
            return ['ok' => false, 'status' => 400, 'error' => 'Invalid export dataset.'];
        }
        if (!in_array($format, ['csv', 'json'], true)) {
            return ['ok' => false, 'status' => 400, 'error' => 'Invalid export format.'];
        }

        $pdo = Database::connection();
        $headers = [];
        $rows = [];

        if ($dataset === 'catalog') {
            $headers = ['id', 'title', 'media_type', 'release_year', 'maturity_rating', 'country', 'director', 'duration_label', 'quality', 'view_count', 'popularity_score', 'is_upcoming', 'is_custom'];
            $stmt = $pdo->query(
                'SELECT id, title, media_type, release_year, maturity_rating, country, director, duration_label, quality, view_count, popularity_score, is_upcoming, is_custom
                 FROM media_items ORDER BY is_upcoming ASC, title ASC'
            );
            $rows = $stmt->fetchAll() ?: [];
        } elseif ($dataset === 'analytics') {
            $headers = ['id', 'title', 'media_type', 'maturity_rating', 'view_count', 'watch_sessions', 'completed_sessions', 'average_rating', 'rating_count'];
            $stmt = $pdo->prepare(
                'SELECT m.id, m.title, m.media_type, m.maturity_rating, m.view_count,
                        COUNT(DISTINCT h.profile_id) AS watch_sessions,
                        SUM(CASE WHEN h.completed = 1 THEN 1 ELSE 0 END) AS completed_sessions,
                        ROUND(AVG(r.rating), 1) AS average_rating,
                        COUNT(DISTINCT r.profile_id) AS rating_count
                 FROM media_items m
                 LEFT JOIN watch_history h ON h.media_id = m.id
                 LEFT JOIN user_profiles p ON p.id = h.profile_id AND p.user_id = ?
                 LEFT JOIN media_ratings r ON r.media_id = m.id AND r.user_id = ?
                 WHERE m.is_upcoming = 0
                 GROUP BY m.id
                 ORDER BY m.view_count DESC'
            );
            $stmt->execute([$userId, $userId]);
            $rows = $stmt->fetchAll() ?: [];
        } else {
            $headers = ['id', 'created_at', 'action_type', 'admin_profile_name', 'media_title', 'summary', 'image_changed'];
            $stmt = $pdo->prepare(
                'SELECT id, created_at, action_type, admin_profile_name, media_title, summary, image_changed
                 FROM media_activity_log WHERE user_id = ? ORDER BY created_at DESC'
            );
            $stmt->execute([$userId]);
            $rows = $stmt->fetchAll() ?: [];
        }

        $dateStamp = date('Y-m-d');
        if ($format === 'json') {
            return [
                'ok' => true,
                'status' => 200,
                'content_type' => 'application/json; charset=utf-8',
                'filename' => "kinovault-{$dataset}-{$dateStamp}.json",
                'body' => json_encode(['dataset' => $dataset, 'exported_at' => date('c'), 'rows' => $rows], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES),
            ];
        }

        $csvCell = static function ($value): string {
            $str = $value === null ? '' : (string)$value;
            if ($str !== '' && preg_match('/^[=+\-@\t\r]/', $str)) {
                $str = "'" . $str;
            }
            return '"' . str_replace('"', '""', $str) . '"';
        };
        $lines = [implode(',', array_map($csvCell, $headers))];
        foreach ($rows as $r) {
            $vals = [];
            foreach ($headers as $h) {
                $vals[] = $csvCell($r[$h] ?? '');
            }
            $lines[] = implode(',', $vals);
        }

        return [
            'ok' => true,
            'status' => 200,
            'content_type' => 'text/csv; charset=utf-8',
            'filename' => "kinovault-{$dataset}-{$dateStamp}.csv",
            'body' => implode("\r\n", $lines),
        ];
    }

    public static function listCollections(string $userId, array $profile): array
    {
        $pdo = Database::connection();
        $profileId = (string)$profile['id'];
        $maxRating = (string)$profile['max_rating'];
        $isAdmin = (int)($profile['is_primary'] ?? 0) === 1 && (int)($profile['is_kids'] ?? 0) === 0;
        $allowedRatings = self::allowedRatings($maxRating);
        $ratingPlaceholders = implode(',', array_fill(0, count($allowedRatings), '?'));

        $stmt = $pdo->prepare(
            'SELECT id, user_id, created_by_profile_id, created_by_name, title, description,
                    is_shared, pin_to_home, created_at, updated_at
             FROM collections
             WHERE user_id = ? AND (is_shared = 1 OR created_by_profile_id = ?)
             ORDER BY pin_to_home DESC, updated_at DESC'
        );
        $stmt->execute([$userId, $profileId]);
        $rows = $stmt->fetchAll() ?: [];

        $collections = [];
        $itemWhere = ['ci.collection_id = ?', "m.maturity_rating IN ({$ratingPlaceholders})"];
        $itemWhereBaseParams = $allowedRatings;
        self::appendProfileBlockClauses($profile, $itemWhere, $itemWhereBaseParams, 'm');
        $itemStmt = $pdo->prepare(
            "SELECT m.id, m.media_type, m.seasons_label, m.title, m.tagline, m.synopsis,
                    m.director, m.release_year, m.country, m.duration_label, m.duration_seconds,
                    m.maturity_rating, m.quality, m.audio_format, m.backdrop_url, m.is_featured,
                    m.is_upcoming, m.release_date_label, m.release_status, m.popularity_score, m.view_count
             FROM collection_items ci
             INNER JOIN media_items m ON m.id = ci.media_id
             WHERE " . implode(' AND ', $itemWhere) . "
             ORDER BY ci.sort_order ASC, ci.added_at ASC"
        );

        foreach ($rows as $row) {
            $itemStmt->execute(array_merge([(string)$row['id']], $itemWhereBaseParams));
            $items = $itemStmt->fetchAll() ?: [];
            $collections[] = [
                'id' => (string)$row['id'],
                'title' => (string)$row['title'],
                'description' => (string)$row['description'],
                'created_by_profile_id' => (string)$row['created_by_profile_id'],
                'created_by_name' => (string)$row['created_by_name'],
                'is_shared' => (int)$row['is_shared'] === 1,
                'pin_to_home' => (int)$row['pin_to_home'] === 1,
                'can_edit' => ((string)$row['created_by_profile_id'] === $profileId) || $isAdmin,
                'media_ids' => array_map(static fn(array $m): string => (string)$m['id'], $items),
                'items' => $items,
                'created_at' => (string)$row['created_at'],
                'updated_at' => (string)$row['updated_at'],
            ];
        }

        return $collections;
    }

    public static function createCollection(string $userId, array $profile, array $input): array
    {
        $title = mb_substr(trim(strip_tags((string)($input['title'] ?? ''))), 0, 48);
        $description = mb_substr(trim(strip_tags((string)($input['description'] ?? ''))), 0, 180);
        if (mb_strlen($title) < 2) {
            return ['ok' => false, 'status' => 400, 'error' => 'Collection title must be at least 2 characters.'];
        }
        $isShared = !empty($input['is_shared']) ? 1 : 0;
        $isAdmin = (int)($profile['is_primary'] ?? 0) === 1 && (int)($profile['is_kids'] ?? 0) === 0;
        $pinToHome = (!empty($input['pin_to_home']) && ($isShared === 1 || $isAdmin)) ? 1 : 0;

        $pdo = Database::connection();
        $collectionId = bin2hex(random_bytes(16));
        $pdo->beginTransaction();
        try {
            $pdo->prepare(
                'INSERT INTO collections
                 (id, user_id, created_by_profile_id, created_by_name, title, description, is_shared, pin_to_home)
                 VALUES (:id, :uid, :pid, :pname, :title, :desc, :shared, :pin)'
            )->execute([
                ':id' => $collectionId,
                ':uid' => $userId,
                ':pid' => (string)$profile['id'],
                ':pname' => mb_substr((string)$profile['name'], 0, 32),
                ':title' => $title,
                ':desc' => $description,
                ':shared' => $isShared,
                ':pin' => $pinToHome,
            ]);

            $rawIds = is_array($input['media_ids'] ?? null) ? $input['media_ids'] : [];
            $insertItem = $pdo->prepare(
                'INSERT IGNORE INTO collection_items (collection_id, media_id, sort_order) VALUES (:cid, :mid, :ord)'
            );
            $ord = 0;
            foreach ($rawIds as $rawId) {
                if (!is_string($rawId) || $ord >= 50) {
                    continue;
                }
                $media = self::findById(trim($rawId));
                if ($media && !ProfileController::isMediaBlockedForProfile($profile, $media)) {
                    $insertItem->execute([':cid' => $collectionId, ':mid' => (string)$media['id'], ':ord' => $ord]);
                    $ord++;
                }
            }
            $pdo->commit();
            return ['ok' => true, 'status' => 201, 'collection_id' => $collectionId];
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            return ['ok' => false, 'status' => 500, 'error' => 'Failed to create collection.'];
        }
    }

    public static function updateCollection(string $userId, array $profile, string $collectionId, array $input): array
    {
        $pdo = Database::connection();
        $stmt = $pdo->prepare('SELECT * FROM collections WHERE id = ? AND user_id = ? LIMIT 1');
        $stmt->execute([$collectionId, $userId]);
        $existing = $stmt->fetch();
        if (!$existing) {
            return ['ok' => false, 'status' => 404, 'error' => 'Collection not found.'];
        }
        $isAdmin = (int)($profile['is_primary'] ?? 0) === 1 && (int)($profile['is_kids'] ?? 0) === 0;
        if ((string)$existing['created_by_profile_id'] !== (string)$profile['id'] && !$isAdmin) {
            return ['ok' => false, 'status' => 403, 'error' => 'Only the collection creator or primary admin can edit it.'];
        }

        $nextTitle = array_key_exists('title', $input)
            ? mb_substr(trim(strip_tags((string)$input['title'])), 0, 48)
            : (string)$existing['title'];
        if (mb_strlen($nextTitle) < 2) {
            return ['ok' => false, 'status' => 400, 'error' => 'Collection title must be at least 2 characters.'];
        }
        $nextDesc = array_key_exists('description', $input)
            ? mb_substr(trim(strip_tags((string)$input['description'])), 0, 180)
            : (string)$existing['description'];
        $nextShared = array_key_exists('is_shared', $input) ? (!empty($input['is_shared']) ? 1 : 0) : (int)$existing['is_shared'];
        $nextPin = array_key_exists('pin_to_home', $input) ? (!empty($input['pin_to_home']) ? 1 : 0) : (int)$existing['pin_to_home'];

        $pdo->beginTransaction();
        try {
            $pdo->prepare(
                'UPDATE collections
                 SET title = :title, description = :desc, is_shared = :shared, pin_to_home = :pin, updated_at = CURRENT_TIMESTAMP
                 WHERE id = :id AND user_id = :uid'
            )->execute([
                ':title' => $nextTitle,
                ':desc' => $nextDesc,
                ':shared' => $nextShared,
                ':pin' => $nextPin,
                ':id' => $collectionId,
                ':uid' => $userId,
            ]);

            if (array_key_exists('media_ids', $input) || array_key_exists('media_ids_json', $input)) {
                $rawIds = $input['media_ids'] ?? null;
                if (!is_array($rawIds) && isset($input['media_ids_json']) && is_string($input['media_ids_json'])) {
                    $decoded = json_decode($input['media_ids_json'], true);
                    $rawIds = is_array($decoded) ? $decoded : null;
                }
                if (is_array($rawIds)) {
                    $seen = [];
                    $validIds = [];
                    foreach ($rawIds as $rawId) {
                        if (!is_string($rawId) || count($validIds) >= 50) {
                            continue;
                        }
                        $mid = trim($rawId);
                        if ($mid === '' || isset($seen[$mid])) {
                            continue;
                        }
                        $media = self::findById($mid);
                        if ($media && !ProfileController::isMediaBlockedForProfile($profile, $media)) {
                            $seen[$mid] = true;
                            $validIds[] = (string)$media['id'];
                        }
                    }
                    $pdo->prepare('DELETE FROM collection_items WHERE collection_id = ?')->execute([$collectionId]);
                    $ins = $pdo->prepare('INSERT INTO collection_items (collection_id, media_id, sort_order) VALUES (?, ?, ?)');
                    foreach ($validIds as $ord => $mid) {
                        $ins->execute([$collectionId, $mid, $ord]);
                    }
                }
            }

            $pdo->commit();
            return ['ok' => true, 'status' => 200, 'collection_id' => $collectionId];
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            return ['ok' => false, 'status' => 500, 'error' => 'Failed to update collection.'];
        }
    }

    public static function toggleCollectionItem(string $userId, array $profile, string $collectionId, string $mediaId): array
    {
        $pdo = Database::connection();
        $stmt = $pdo->prepare('SELECT * FROM collections WHERE id = ? AND user_id = ? LIMIT 1');
        $stmt->execute([$collectionId, $userId]);
        $col = $stmt->fetch();
        if (!$col) {
            return ['ok' => false, 'status' => 404, 'error' => 'Collection not found.'];
        }
        $isAdmin = (int)($profile['is_primary'] ?? 0) === 1 && (int)($profile['is_kids'] ?? 0) === 0;
        if ((string)$col['created_by_profile_id'] !== (string)$profile['id'] && !$isAdmin) {
            return ['ok' => false, 'status' => 403, 'error' => 'Only the collection creator or primary admin can modify items.'];
        }
        $media = self::findById($mediaId);
        if (!$media) {
            return ['ok' => false, 'status' => 404, 'error' => 'Title not found.'];
        }
        if (ProfileController::isMediaBlockedForProfile($profile, $media)) {
            return ['ok' => false, 'status' => 403, 'error' => 'Title restricted for this profile.'];
        }

        $exists = $pdo->prepare('SELECT 1 FROM collection_items WHERE collection_id = ? AND media_id = ? LIMIT 1');
        $exists->execute([$collectionId, $mediaId]);
        if ($exists->fetchColumn()) {
            $pdo->prepare('DELETE FROM collection_items WHERE collection_id = ? AND media_id = ?')
                ->execute([$collectionId, $mediaId]);
            $added = false;
        } else {
            $countStmt = $pdo->prepare('SELECT COUNT(*) FROM collection_items WHERE collection_id = ?');
            $countStmt->execute([$collectionId]);
            $count = (int)$countStmt->fetchColumn();
            if ($count >= 50) {
                return ['ok' => false, 'status' => 400, 'error' => 'Collection item limit (50) reached.'];
            }
            $pdo->prepare('INSERT INTO collection_items (collection_id, media_id, sort_order) VALUES (?, ?, ?)')
                ->execute([$collectionId, $mediaId, $count]);
            $added = true;
        }
        $pdo->prepare('UPDATE collections SET updated_at = CURRENT_TIMESTAMP WHERE id = ?')->execute([$collectionId]);

        return ['ok' => true, 'status' => 200, 'added' => $added];
    }

    public static function deleteCollection(string $userId, array $profile, string $collectionId): array
    {
        $pdo = Database::connection();
        $stmt = $pdo->prepare('SELECT id, created_by_profile_id FROM collections WHERE id = ? AND user_id = ? LIMIT 1');
        $stmt->execute([$collectionId, $userId]);
        $col = $stmt->fetch();
        if (!$col) {
            return ['ok' => false, 'status' => 404, 'error' => 'Collection not found.'];
        }
        $isAdmin = (int)($profile['is_primary'] ?? 0) === 1 && (int)($profile['is_kids'] ?? 0) === 0;
        if ((string)$col['created_by_profile_id'] !== (string)$profile['id'] && !$isAdmin) {
            return ['ok' => false, 'status' => 403, 'error' => 'Only the collection creator or primary admin can delete it.'];
        }
        $pdo->prepare('DELETE FROM collections WHERE id = ? AND user_id = ?')->execute([$collectionId, $userId]);
        return ['ok' => true, 'status' => 200];
    }

    public static function listNotifications(string $userId, array $profile): array
    {
        $pdo = Database::connection();
        $profileId = (string)$profile['id'];
        $maxRating = (string)$profile['max_rating'];
        $allowedRatings = self::allowedRatings($maxRating);
        $ratingPlaceholders = implode(',', array_fill(0, count($allowedRatings), '?'));

        $readStmt = $pdo->prepare('SELECT notifications_read_at FROM user_profiles WHERE id = ? AND user_id = ? LIMIT 1');
        $readStmt->execute([$profileId, $userId]);
        $lastReadAt = (string)($readStmt->fetchColumn() ?: '1970-01-01 00:00:00');
        $lastReadTs = strtotime($lastReadAt) ?: 0;

        $notifications = [];

        $issueStmt = $pdo->prepare(
            "SELECT id, media_id, subject, status, admin_reply, resolved_by_name, updated_at, created_at
             FROM user_issues
             WHERE user_id = ? AND profile_id = ? AND (COALESCE(TRIM(admin_reply), '') <> '' OR status <> 'open')
             ORDER BY updated_at DESC
             LIMIT 20"
        );
        $issueStmt->execute([$userId, $profileId]);
        foreach ($issueStmt->fetchAll() ?: [] as $issue) {
            $tsStr = (string)($issue['updated_at'] ?: $issue['created_at']);
            $ts = strtotime($tsStr) ?: 0;
            $statusLabel = match ((string)$issue['status']) {
                'resolved' => 'Resolved',
                'in_progress' => 'In Progress',
                default => 'Updated',
            };
            $reply = trim((string)($issue['admin_reply'] ?? ''));
            $notifications[] = [
                'id' => 'issue-' . (string)$issue['id'] . '-' . $ts,
                'type' => 'issue_reply',
                'title' => "{$statusLabel}: " . (string)$issue['subject'],
                'message' => $reply !== ''
                    ? ((string)($issue['resolved_by_name'] ?: 'Admin')) . ": \"{$reply}\""
                    : "Ticket status changed to {$statusLabel}.",
                'media_id' => $issue['media_id'] !== null ? (string)$issue['media_id'] : null,
                'issue_status' => (string)$issue['status'],
                'created_at' => $tsStr,
                'unread' => $ts > $lastReadTs,
            ];
        }

        $remWhere = ['r.profile_id = ?', "m.maturity_rating IN ({$ratingPlaceholders})"];
        $remParams = array_merge([$profileId], $allowedRatings);
        self::appendProfileBlockClauses($profile, $remWhere, $remParams, 'm');

        $remStmt = $pdo->prepare(
            "SELECT r.media_id, r.created_at, m.title, m.is_upcoming, m.release_date_label, m.maturity_rating
             FROM release_reminders r
             INNER JOIN media_items m ON m.id = r.media_id
             WHERE " . implode(' AND ', $remWhere) . "
             ORDER BY r.created_at DESC
             LIMIT 20"
        );
        $remStmt->execute($remParams);
        $remRows = $remStmt->fetchAll() ?: [];
        foreach ($remRows as $rem) {
            $tsStr = (string)$rem['created_at'];
            $ts = strtotime($tsStr) ?: 0;
            $notifications[] = [
                'id' => 'rem-' . (string)$rem['media_id'],
                'type' => 'reminder',
                'title' => 'Reminder: ' . (string)$rem['title'],
                'message' => !empty($rem['is_upcoming'])
                    ? 'Premieres ' . ((string)($rem['release_date_label'] ?: 'Soon')) . ' · ' . (string)$rem['maturity_rating']
                    : 'Now available to watch in KinoVault!',
                'media_id' => (string)$rem['media_id'],
                'created_at' => $tsStr,
                'unread' => $ts > $lastReadTs,
            ];
        }

        usort($notifications, static fn(array $a, array $b): int => (strtotime($b['created_at']) ?: 0) <=> (strtotime($a['created_at']) ?: 0));
        $unreadCount = count(array_filter($notifications, static fn(array $n): bool => !empty($n['unread'])));

        return [
            'notifications' => array_slice($notifications, 0, 30),
            'unread_count' => $unreadCount,
            'reminders_count' => count($remRows),
            'last_read_at' => $lastReadAt,
        ];
    }

    public static function markNotificationsRead(string $userId, array $profile): array
    {
        $pdo = Database::connection();
        $pdo->prepare('UPDATE user_profiles SET notifications_read_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?')
            ->execute([(string)$profile['id'], $userId]);
        return ['ok' => true, 'status' => 200];
    }

    public static function getAdminChapters(array $profile, string $mediaId, ?string $episodeId = null): array
    {
        if ((int)($profile['is_primary'] ?? 0) !== 1 || (int)($profile['is_kids'] ?? 0) === 1) {
            return ['ok' => false, 'status' => 403, 'error' => 'Primary household admin profile required.'];
        }
        $media = self::findById($mediaId);
        if (!$media) {
            return ['ok' => false, 'status' => 404, 'error' => 'Title not found.'];
        }

        $pdo = Database::connection();
        $cleanEp = ($episodeId !== null && trim($episodeId) !== '') ? trim($episodeId) : null;
        $markers = [
            'intro_start_sec' => $media['intro_start_sec'] !== null ? (int)$media['intro_start_sec'] : null,
            'intro_end_sec' => $media['intro_end_sec'] !== null ? (int)$media['intro_end_sec'] : null,
            'recap_end_sec' => $media['recap_end_sec'] !== null ? (int)$media['recap_end_sec'] : null,
        ];
        if ($cleanEp !== null) {
            $epStmt = $pdo->prepare('SELECT id, intro_start_sec, intro_end_sec, recap_end_sec FROM media_episodes WHERE id = ? AND media_id = ? LIMIT 1');
            $epStmt->execute([$cleanEp, $mediaId]);
            $ep = $epStmt->fetch();
            if (!$ep) {
                return ['ok' => false, 'status' => 404, 'error' => 'Episode not found.'];
            }
            $markers = [
                'intro_start_sec' => $ep['intro_start_sec'] !== null ? (int)$ep['intro_start_sec'] : null,
                'intro_end_sec' => $ep['intro_end_sec'] !== null ? (int)$ep['intro_end_sec'] : null,
                'recap_end_sec' => $ep['recap_end_sec'] !== null ? (int)$ep['recap_end_sec'] : null,
            ];
            $chStmt = $pdo->prepare('SELECT id, title, description, start_sec FROM media_chapters WHERE media_id = ? AND episode_id = ? ORDER BY start_sec ASC');
            $chStmt->execute([$mediaId, $cleanEp]);
        } else {
            $chStmt = $pdo->prepare('SELECT id, title, description, start_sec FROM media_chapters WHERE media_id = ? AND episode_id IS NULL ORDER BY start_sec ASC');
            $chStmt->execute([$mediaId]);
        }
        $rows = $chStmt->fetchAll() ?: [];

        return [
            'ok' => true,
            'status' => 200,
            'media_id' => $mediaId,
            'episode_id' => $cleanEp,
            'is_custom' => !empty($rows),
            'chapters' => $rows,
            'markers' => $markers,
        ];
    }

    public static function saveChapters(string $userId, array $profile, string $mediaId, ?string $episodeId, array $chapters): array
    {
        if ((int)($profile['is_primary'] ?? 0) !== 1 || (int)($profile['is_kids'] ?? 0) === 1) {
            return ['ok' => false, 'status' => 403, 'error' => 'Primary household admin profile required.'];
        }
        $media = self::findById($mediaId);
        if (!$media) {
            return ['ok' => false, 'status' => 404, 'error' => 'Title not found.'];
        }
        if (count($chapters) > 40) {
            return ['ok' => false, 'status' => 400, 'error' => 'Maximum 40 chapters allowed per title or episode.'];
        }

        $pdo = Database::connection();
        $cleanEp = ($episodeId !== null && trim($episodeId) !== '') ? trim($episodeId) : null;
        if ($cleanEp !== null) {
            $epStmt = $pdo->prepare('SELECT id FROM media_episodes WHERE id = ? AND media_id = ? LIMIT 1');
            $epStmt->execute([$cleanEp, $mediaId]);
            if (!$epStmt->fetchColumn()) {
                return ['ok' => false, 'status' => 404, 'error' => 'Episode not found.'];
            }
        }

        $normalized = [];
        foreach ($chapters as $ch) {
            if (!is_array($ch)) {
                continue;
            }
            $title = mb_substr(trim(strip_tags((string)($ch['title'] ?? ''))), 0, 120);
            if ($title === '') {
                return ['ok' => false, 'status' => 400, 'error' => 'Every chapter requires a non-empty title.'];
            }
            $desc = mb_substr(trim(strip_tags((string)($ch['description'] ?? ''))), 0, 255);
            $startSec = max(0, min(86400, (int)($ch['start_sec'] ?? $ch['startSec'] ?? 0)));
            $normalized[] = [
                'id' => 'ch-' . bin2hex(random_bytes(8)),
                'title' => $title,
                'description' => $desc !== '' ? $desc : null,
                'start_sec' => $startSec,
            ];
        }
        usort($normalized, static fn(array $a, array $b): int => $a['start_sec'] <=> $b['start_sec']);

        $pdo->beginTransaction();
        try {
            if ($cleanEp !== null) {
                $pdo->prepare('DELETE FROM media_chapters WHERE media_id = ? AND episode_id = ?')->execute([$mediaId, $cleanEp]);
            } else {
                $pdo->prepare('DELETE FROM media_chapters WHERE media_id = ? AND episode_id IS NULL')->execute([$mediaId]);
            }

            $ins = $pdo->prepare(
                'INSERT INTO media_chapters (id, media_id, episode_id, title, description, start_sec)
                 VALUES (:id, :mid, :eid, :title, :desc, :sec)'
            );
            foreach ($normalized as $ch) {
                $ins->execute([
                    ':id' => $ch['id'],
                    ':mid' => $mediaId,
                    ':eid' => $cleanEp,
                    ':title' => $ch['title'],
                    ':desc' => $ch['description'],
                    ':sec' => $ch['start_sec'],
                ]);
            }

            $summary = empty($normalized)
                ? "Reset chapters for \"{$media['title']}\" to studio defaults."
                : 'Saved ' . count($normalized) . " chapter(s) for \"{$media['title']}\".";
            self::recordMediaActivity(
                $pdo,
                $userId,
                (string)($profile['name'] ?? 'Admin'),
                'updated',
                $mediaId,
                (string)$media['title'],
                $summary,
                [['field' => 'chapters', 'label' => 'Chapters', 'previousValue' => 'Previous list', 'nextValue' => empty($normalized) ? 'Studio Defaults' : count($normalized) . ' chapters']],
                false,
                null,
                null
            );

            $pdo->commit();
            return ['ok' => true, 'status' => 200, 'chapters' => $normalized];
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            return ['ok' => false, 'status' => 500, 'error' => 'Failed to save chapters.'];
        }
    }

    public static function saveMarkers(string $userId, array $profile, string $mediaId, ?string $episodeId, array $input): array
    {
        if ((int)($profile['is_primary'] ?? 0) !== 1 || (int)($profile['is_kids'] ?? 0) === 1) {
            return ['ok' => false, 'status' => 403, 'error' => 'Primary household admin profile required.'];
        }
        $media = self::findById($mediaId);
        if (!$media) {
            return ['ok' => false, 'status' => 404, 'error' => 'Title not found.'];
        }

        $parseSec = static function ($val): ?int {
            if ($val === null || $val === '') {
                return null;
            }
            $n = (int)$val;
            return max(0, min(86400, $n));
        };
        $introStart = $parseSec($input['intro_start_sec'] ?? $input['introStartSec'] ?? null);
        $introEnd = $parseSec($input['intro_end_sec'] ?? $input['introEndSec'] ?? null);
        $recapEnd = $parseSec($input['recap_end_sec'] ?? $input['recapEndSec'] ?? null);

        if ($introStart !== null && $introEnd !== null && $introEnd < $introStart) {
            return ['ok' => false, 'status' => 400, 'error' => 'Intro end timestamp must be greater than or equal to start timestamp.'];
        }

        $pdo = Database::connection();
        $cleanEp = ($episodeId !== null && trim($episodeId) !== '') ? trim($episodeId) : null;
        if ($cleanEp !== null) {
            $epStmt = $pdo->prepare('SELECT id FROM media_episodes WHERE id = ? AND media_id = ? LIMIT 1');
            $epStmt->execute([$cleanEp, $mediaId]);
            if (!$epStmt->fetchColumn()) {
                return ['ok' => false, 'status' => 404, 'error' => 'Episode not found.'];
            }
            $pdo->prepare(
                'UPDATE media_episodes SET intro_start_sec = ?, intro_end_sec = ?, recap_end_sec = ? WHERE id = ? AND media_id = ?'
            )->execute([$introStart, $introEnd, $recapEnd, $cleanEp, $mediaId]);
        } else {
            $pdo->prepare(
                'UPDATE media_items SET intro_start_sec = ?, intro_end_sec = ?, recap_end_sec = ? WHERE id = ?'
            )->execute([$introStart, $introEnd, $recapEnd, $mediaId]);
        }

        self::recordMediaActivity(
            $pdo,
            $userId,
            (string)($profile['name'] ?? 'Admin'),
            'updated',
            $mediaId,
            (string)$media['title'],
            "Updated skip intro/recap timestamps for \"{$media['title']}\".",
            [[
                'field' => 'markers',
                'label' => 'Skip Timestamps',
                'previousValue' => 'Previous markers',
                'nextValue' => 'Intro ' . ($introStart ?? '—') . 's–' . ($introEnd ?? '—') . 's, Recap ' . ($recapEnd ?? '—') . 's',
            ]],
            false,
            null,
            null
        );

        return [
            'ok' => true,
            'status' => 200,
            'markers' => [
                'intro_start_sec' => $introStart,
                'intro_end_sec' => $introEnd,
                'recap_end_sec' => $recapEnd,
            ],
        ];
    }

    public static function bulkUpdateMedia(string $userId, array $profile, array $mediaIds, array $input): array
    {
        if ((int)($profile['is_primary'] ?? 0) !== 1 || (int)($profile['is_kids'] ?? 0) === 1) {
            return ['ok' => false, 'status' => 403, 'error' => 'Primary household admin profile required.'];
        }
        $cleanIds = [];
        foreach (array_slice($mediaIds, 0, 100) as $id) {
            if (is_string($id) && trim($id) !== '') {
                $cleanIds[trim($id)] = trim($id);
            }
        }
        $cleanIds = array_values($cleanIds);
        if (empty($cleanIds)) {
            return ['ok' => false, 'status' => 400, 'error' => 'Select at least one title to update.'];
        }

        $sets = [];
        $params = [];
        $changeLabels = [];

        if (array_key_exists('featured', $input) && $input['featured'] !== '' && $input['featured'] !== null) {
            $featuredVal = !empty($input['featured']) ? 1 : 0;
            $sets[] = 'is_featured = ?';
            $params[] = $featuredVal;
            $changeLabels[] = $featuredVal === 1 ? 'Featured' : 'Unfeatured';
        }
        if (array_key_exists('maturity_rating', $input) && $input['maturity_rating'] !== '' && $input['maturity_rating'] !== null) {
            $rating = (string)$input['maturity_rating'];
            if (!array_key_exists($rating, Security::MATURITY_ORDER)) {
                return ['ok' => false, 'status' => 400, 'error' => 'Invalid maturity rating.'];
            }
            $sets[] = 'maturity_rating = ?';
            $params[] = $rating;
            $changeLabels[] = "Rating {$rating}";
        }
        if (empty($sets)) {
            return ['ok' => false, 'status' => 400, 'error' => 'Choose Featured status or Maturity Rating to apply.'];
        }

        $pdo = Database::connection();
        $ph = implode(',', array_fill(0, count($cleanIds), '?'));
        $sql = 'UPDATE media_items SET ' . implode(', ', $sets) . " WHERE id IN ({$ph})";
        $stmt = $pdo->prepare($sql);
        $stmt->execute(array_merge($params, $cleanIds));
        $updatedCount = $stmt->rowCount();

        $summary = 'Bulk updated ' . $updatedCount . ' title(s): ' . implode(', ', $changeLabels) . '.';
        $pdo->prepare(
            'INSERT INTO security_audit_log (id, user_id, event_name, detail, ip_hash)
             VALUES (:id, :uid, :ev, :detail, :ip)'
        )->execute([
            ':id' => bin2hex(random_bytes(16)),
            ':uid' => $userId,
            ':ev' => 'MEDIA_BULK_UPDATED',
            ':detail' => mb_substr($summary, 0, 255),
            ':ip' => Security::clientIpHash(),
        ]);

        self::recordMediaActivity(
            $pdo,
            $userId,
            (string)($profile['name'] ?? 'Admin'),
            'updated',
            null,
            "{$updatedCount} Selected Titles",
            $summary,
            [['field' => 'bulk_edit', 'label' => 'Bulk Edit', 'previousValue' => count($cleanIds) . ' selected', 'nextValue' => implode(', ', $changeLabels)]],
            false,
            null,
            null
        );

        return ['ok' => true, 'status' => 200, 'updated_count' => $updatedCount];
    }

    public static function listBookmarks(string $userId, array $profile, ?string $mediaId = null, ?string $episodeId = null): array
    {
        $pdo = Database::connection();
        $allowedRatings = self::allowedRatings((string)$profile['max_rating']);
        $ratingPh = implode(',', array_fill(0, count($allowedRatings), '?'));
        $where = ['b.profile_id = ?', 'b.user_id = ?', "m.maturity_rating IN ({$ratingPh})"];
        $params = array_merge([(string)$profile['id'], $userId], $allowedRatings);
        self::appendProfileBlockClauses($profile, $where, $params, 'm');

        if ($mediaId !== null && $mediaId !== '') {
            $where[] = 'b.media_id = ?';
            $params[] = $mediaId;
        }
        if ($episodeId !== null) {
            if ($episodeId === '') {
                $where[] = 'b.episode_id IS NULL';
            } else {
                $where[] = 'b.episode_id = ?';
                $params[] = $episodeId;
            }
        }

        $whereSql = implode(' AND ', $where);
        $orderBy = ($mediaId !== null && $mediaId !== '') ? 'b.position_sec ASC' : 'b.created_at DESC';
        $sql = "SELECT b.id, b.media_id, b.episode_id, b.position_sec, b.note, b.created_at,
                       m.title, m.media_type, m.maturity_rating,
                       COALESCE(e.thumbnail_url, m.backdrop_url) AS backdrop_url,
                       e.title AS episode_title, e.season_number, e.episode_number
                FROM media_bookmarks b
                INNER JOIN media_items m ON m.id = b.media_id
                LEFT JOIN media_episodes e ON e.id = b.episode_id AND e.media_id = b.media_id
                WHERE {$whereSql}
                ORDER BY {$orderBy}
                LIMIT 100";

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll() ?: [];
    }

    public static function createBookmark(string $userId, array $profile, string $mediaId, ?string $episodeId, int $positionSec, string $rawNote): array
    {
        $media = self::findById($mediaId);
        if (!$media) {
            return ['ok' => false, 'status' => 404, 'error' => 'Title not found.'];
        }
        if (ProfileController::isMediaBlockedForProfile($profile, $media)) {
            return ['ok' => false, 'status' => 403, 'error' => 'Title restricted for this profile.'];
        }

        $pdo = Database::connection();
        $cntStmt = $pdo->prepare('SELECT COUNT(*) FROM media_bookmarks WHERE profile_id = ? AND user_id = ?');
        $cntStmt->execute([(string)$profile['id'], $userId]);
        if ((int)$cntStmt->fetchColumn() >= 100) {
            return ['ok' => false, 'status' => 400, 'error' => 'Maximum of 100 bookmarks per profile reached.'];
        }

        $validEpisodeId = null;
        $maxDuration = max(1, (int)($media['duration_seconds'] ?? 36000));
        if ($episodeId !== null && $episodeId !== '') {
            $epStmt = $pdo->prepare('SELECT id, duration_seconds FROM media_episodes WHERE id = ? AND media_id = ? LIMIT 1');
            $epStmt->execute([$episodeId, $mediaId]);
            $ep = $epStmt->fetch();
            if ($ep) {
                $validEpisodeId = (string)$ep['id'];
                $maxDuration = max(1, (int)$ep['duration_seconds']);
            }
        }

        $clampedPos = max(0, min($maxDuration, $positionSec));
        $note = mb_substr(trim(strip_tags($rawNote)), 0, 180);
        $id = sprintf(
            '%04x%04x-%04x-%04x-%04x-%04x%04x%04x',
            random_int(0, 0xffff), random_int(0, 0xffff),
            random_int(0, 0xffff),
            random_int(0, 0x0fff) | 0x4000,
            random_int(0, 0x3fff) | 0x8000,
            random_int(0, 0xffff), random_int(0, 0xffff), random_int(0, 0xffff)
        );

        $pdo->prepare(
            'INSERT INTO media_bookmarks (id, user_id, profile_id, media_id, episode_id, position_sec, note)
             VALUES (?, ?, ?, ?, ?, ?, ?)'
        )->execute([$id, $userId, (string)$profile['id'], $mediaId, $validEpisodeId, $clampedPos, $note]);

        return [
            'ok' => true,
            'status' => 201,
            'bookmark' => [
                'id' => $id,
                'media_id' => $mediaId,
                'episode_id' => $validEpisodeId,
                'position_sec' => $clampedPos,
                'note' => $note,
            ],
        ];
    }

    public static function deleteBookmark(string $userId, array $profile, string $bookmarkId): array
    {
        $pdo = Database::connection();
        $stmt = $pdo->prepare('DELETE FROM media_bookmarks WHERE id = ? AND profile_id = ? AND user_id = ?');
        $stmt->execute([$bookmarkId, (string)$profile['id'], $userId]);
        if ($stmt->rowCount() === 0) {
            return ['ok' => false, 'status' => 404, 'error' => 'Bookmark not found.'];
        }
        return ['ok' => true, 'status' => 200];
    }

    private static function formatVttTimestamp(float $seconds): string
    {
        $msTotal = max(0, (int)round($seconds * 1000));
        $h = intdiv($msTotal, 3600000);
        $m = intdiv($msTotal % 3600000, 60000);
        $s = intdiv($msTotal % 60000, 1000);
        $ms = $msTotal % 1000;
        return sprintf('%02d:%02d:%02d.%03d', $h, $m, $s, $ms);
    }

    private static function parseTimestampToSeconds(string $raw): ?float
    {
        $clean = str_replace(',', '.', trim($raw));
        $parts = explode(':', $clean);
        if (count($parts) === 3) {
            $h = (float)$parts[0];
            $m = (float)$parts[1];
            $s = (float)$parts[2];
            return $h * 3600 + $m * 60 + $s;
        }
        if (count($parts) === 2) {
            $m = (float)$parts[0];
            $s = (float)$parts[1];
            return $m * 60 + $s;
        }
        return null;
    }

    public static function parseWebVttCues(string $vtt): array
    {
        $normalized = str_replace(["\r\n", "\r"], "\n", preg_replace('/^\xEF\xBB\xBF/', '', $vtt) ?? $vtt);
        $blocks = preg_split("/\n{2,}/", $normalized) ?: [];
        $cues = [];
        foreach ($blocks as $block) {
            $lines = array_values(array_filter(array_map('trim', explode("\n", trim($block))), static fn($l) => $l !== ''));
            if (empty($lines)) {
                continue;
            }
            if (preg_match('/^(WEBVTT|NOTE|STYLE|REGION)\b/i', $lines[0])) {
                continue;
            }
            $timingIdx = -1;
            foreach ($lines as $i => $line) {
                if (str_contains($line, '-->')) {
                    $timingIdx = $i;
                    break;
                }
            }
            if ($timingIdx === -1) {
                continue;
            }
            [$startRaw, $endRawWithPos] = explode('-->', $lines[$timingIdx], 2);
            $endRaw = preg_split('/\s+/', trim($endRawWithPos))[0] ?? '';
            $startSec = self::parseTimestampToSeconds($startRaw);
            $endSec = self::parseTimestampToSeconds($endRaw);
            if ($startSec === null || $endSec === null || $endSec <= $startSec) {
                continue;
            }
            $text = trim(strip_tags(implode("\n", array_slice($lines, $timingIdx + 1))));
            if ($text !== '') {
                $cues[] = [
                    'start_sec' => round($startSec, 3),
                    'end_sec' => round($endSec, 3),
                    'text' => $text,
                ];
            }
        }
        usort($cues, static fn(array $a, array $b): int => $a['start_sec'] <=> $b['start_sec']);
        return $cues;
    }

    public static function convertSrtOrVttToWebVtt(string $rawInput): array
    {
        $normalized = str_replace(["\r\n", "\r"], "\n", preg_replace('/^\xEF\xBB\xBF/', '', $rawInput) ?? $rawInput);
        $blocks = preg_split("/\n{2,}/", $normalized) ?: [];
        $parsed = [];
        foreach ($blocks as $block) {
            $lines = array_values(array_filter(array_map('trim', explode("\n", trim($block))), static fn($l) => $l !== ''));
            if (empty($lines) || preg_match('/^(WEBVTT|NOTE|STYLE|REGION)\b/i', $lines[0])) {
                continue;
            }
            $timingIdx = -1;
            foreach ($lines as $i => $line) {
                if (str_contains($line, '-->')) {
                    $timingIdx = $i;
                    break;
                }
            }
            if ($timingIdx === -1) {
                continue;
            }
            [$startRaw, $endRawWithPos] = explode('-->', $lines[$timingIdx], 2);
            $endRaw = preg_split('/\s+/', trim($endRawWithPos))[0] ?? '';
            $startSec = self::parseTimestampToSeconds($startRaw);
            $endSec = self::parseTimestampToSeconds($endRaw);
            if ($startSec === null || $endSec === null || $endSec <= $startSec) {
                continue;
            }
            $text = trim(strip_tags(implode("\n", array_slice($lines, $timingIdx + 1))));
            if ($text !== '') {
                $parsed[] = [
                    'start_sec' => $startSec,
                    'end_sec' => $endSec,
                    'text' => $text,
                ];
            }
        }
        $linesOut = ['WEBVTT', ''];
        foreach ($parsed as $idx => $cue) {
            $linesOut[] = (string)($idx + 1);
            $linesOut[] = self::formatVttTimestamp((float)$cue['start_sec']) . ' --> ' . self::formatVttTimestamp((float)$cue['end_sec']);
            $linesOut[] = $cue['text'];
            $linesOut[] = '';
        }
        return [
            'vtt' => implode("\n", $linesOut),
            'cues' => array_map(
                static fn(array $c): array => [
                    'start_sec' => round((float)$c['start_sec'], 3),
                    'end_sec' => round((float)$c['end_sec'], 3),
                    'text' => $c['text'],
                ],
                $parsed
            ),
        ];
    }

    public static function buildDefaultVtt(array $media, ?array $episode, string $code): string
    {
        $cleanCode = strtolower(trim($code));
        $langTag = strtoupper(explode('-', $cleanCode)[0] ?: 'EN');
        $isCc = str_ends_with($cleanCode, '-cc');
        $dur = max(12.0, (float)($episode['duration_seconds'] ?? $media['duration_seconds'] ?? 24));
        $synopsisText = (string)($episode['synopsis'] ?? $media['synopsis'] ?? '');
        $firstSentence = trim(explode('. ', $synopsisText)[0] ?? '');
        if ($firstSentence !== '' && !str_ends_with($firstSentence, '.')) {
            $firstSentence .= '.';
        }
        $segments = [
            $isCc ? '[Atmospheric cinema score swells]' : ((string)($media['tagline'] ?? $media['title'])),
            $episode
                ? ($episode['title'] . ' — S' . $episode['season_number'] . ' E' . $episode['episode_number'])
                : (string)($media['tagline'] ?? $media['title']),
            $firstSentence !== '' ? $firstSentence : (string)$media['title'],
            $isCc
                ? ('[' . ($media['director'] ?? 'In-House Studio') . ' — Original Audio]')
                : ($media['title'] . ' · ' . ($media['release_year'] ?? '')),
        ];
        $slice = $dur / count($segments);
        $out = ['WEBVTT', ''];
        foreach ($segments as $i => $seg) {
            $line = $isCc ? $seg : "[{$langTag}] {$seg}";
            $start = $i * $slice;
            $end = min($dur, ($i + 1) * $slice - 0.15);
            if ($end <= $start) {
                $end = $start + 2.0;
            }
            $out[] = (string)($i + 1);
            $out[] = self::formatVttTimestamp($start) . ' --> ' . self::formatVttTimestamp($end);
            $out[] = $line;
            $out[] = '';
        }
        return implode("\n", $out);
    }

    public static function getSubtitleTrack(string $userId, array $profile, string $mediaId, string $code, ?string $episodeId = null): array
    {
        $media = self::findById($mediaId);
        if (!$media) {
            return ['ok' => false, 'status' => 404, 'error' => 'Title not found.'];
        }
        if (ProfileController::isMediaBlockedForProfile($profile, $media)) {
            return ['ok' => false, 'status' => 403, 'error' => 'Title restricted for this profile.'];
        }
        $cleanCode = strtolower(trim($code));
        if (!preg_match('/^[a-z0-9-]{2,20}$/', $cleanCode)) {
            return ['ok' => false, 'status' => 400, 'error' => 'Invalid subtitle language code.'];
        }

        $pdo = Database::connection();
        $cleanEp = ($episodeId !== null && trim($episodeId) !== '') ? trim($episodeId) : null;
        $epRow = null;
        if ($cleanEp !== null) {
            $epStmt = $pdo->prepare('SELECT * FROM media_episodes WHERE id = ? AND media_id = ? LIMIT 1');
            $epStmt->execute([$cleanEp, $mediaId]);
            $epRow = $epStmt->fetch() ?: null;
            if (!$epRow) {
                return ['ok' => false, 'status' => 404, 'error' => 'Episode not found.'];
            }
            $subStmt = $pdo->prepare(
                'SELECT * FROM media_subtitles WHERE user_id = ? AND media_id = ? AND episode_id = ? AND code = ? LIMIT 1'
            );
            $subStmt->execute([$userId, $mediaId, $cleanEp, $cleanCode]);
        } else {
            $subStmt = $pdo->prepare(
                'SELECT * FROM media_subtitles WHERE user_id = ? AND media_id = ? AND episode_id IS NULL AND code = ? LIMIT 1'
            );
            $subStmt->execute([$userId, $mediaId, $cleanCode]);
        }
        $custom = $subStmt->fetch() ?: null;
        $tracks = self::resolveMediaTracks($media)['subtitle_tracks'];
        $label = $custom['label'] ?? $cleanCode;
        foreach ($tracks as $t) {
            if (($t['code'] ?? '') === $cleanCode && empty($custom['label'])) {
                $label = (string)$t['label'];
                break;
            }
        }
        $vtt = $custom ? (string)$custom['vtt_content'] : self::buildDefaultVtt($media, $epRow, $cleanCode);
        return [
            'ok' => true,
            'status' => 200,
            'media_id' => $mediaId,
            'episode_id' => $cleanEp,
            'code' => $cleanCode,
            'label' => $label,
            'is_custom' => $custom !== null,
            'vtt' => $vtt,
            'cues' => self::parseWebVttCues($vtt),
        ];
    }

    public static function listAdminSubtitles(string $userId, array $profile, string $mediaId, ?string $episodeId = null): array
    {
        if ((int)($profile['is_primary'] ?? 0) !== 1 || (int)($profile['is_kids'] ?? 0) === 1) {
            return ['ok' => false, 'status' => 403, 'error' => 'Primary household admin profile required.'];
        }
        $media = self::findById($mediaId);
        if (!$media) {
            return ['ok' => false, 'status' => 404, 'error' => 'Title not found.'];
        }
        $pdo = Database::connection();
        $cleanEp = ($episodeId !== null && trim($episodeId) !== '') ? trim($episodeId) : null;
        if ($cleanEp !== null) {
            $stmt = $pdo->prepare(
                'SELECT id, code, label, vtt_content, updated_at FROM media_subtitles WHERE user_id = ? AND media_id = ? AND episode_id = ? ORDER BY code ASC'
            );
            $stmt->execute([$userId, $mediaId, $cleanEp]);
        } else {
            $stmt = $pdo->prepare(
                'SELECT id, code, label, vtt_content, updated_at FROM media_subtitles WHERE user_id = ? AND media_id = ? AND episode_id IS NULL ORDER BY code ASC'
            );
            $stmt->execute([$userId, $mediaId]);
        }
        $rows = $stmt->fetchAll() ?: [];
        $tracks = array_map(
            static fn(array $r): array => [
                'id' => (string)$r['id'],
                'code' => (string)$r['code'],
                'label' => (string)$r['label'],
                'vtt' => (string)$r['vtt_content'],
                'cue_count' => count(self::parseWebVttCues((string)$r['vtt_content'])),
                'updated_at' => (string)$r['updated_at'],
            ],
            $rows
        );
        return [
            'ok' => true,
            'status' => 200,
            'media_id' => $mediaId,
            'episode_id' => $cleanEp,
            'tracks' => $tracks,
        ];
    }

    public static function saveSubtitleTrack(string $userId, array $profile, string $mediaId, string $code, array $input): array
    {
        if ((int)($profile['is_primary'] ?? 0) !== 1 || (int)($profile['is_kids'] ?? 0) === 1) {
            return ['ok' => false, 'status' => 403, 'error' => 'Primary household admin profile required.'];
        }
        $media = self::findById($mediaId);
        if (!$media) {
            return ['ok' => false, 'status' => 404, 'error' => 'Title not found.'];
        }
        $cleanCode = strtolower(trim($code));
        if (!preg_match('/^[a-z0-9-]{2,20}$/', $cleanCode)) {
            return ['ok' => false, 'status' => 400, 'error' => 'Invalid subtitle language code.'];
        }
        $rawContent = (string)($input['content'] ?? '');
        $converted = self::convertSrtOrVttToWebVtt($rawContent);
        if (empty($converted['cues'])) {
            return ['ok' => false, 'status' => 400, 'error' => 'Provide valid WebVTT or SRT subtitle cues with timestamps.'];
        }

        $pdo = Database::connection();
        $cleanEp = isset($input['episode_id']) && trim((string)$input['episode_id']) !== '' ? trim((string)$input['episode_id']) : null;
        if ($cleanEp !== null) {
            $epStmt = $pdo->prepare('SELECT id FROM media_episodes WHERE id = ? AND media_id = ? LIMIT 1');
            $epStmt->execute([$cleanEp, $mediaId]);
            if (!$epStmt->fetchColumn()) {
                return ['ok' => false, 'status' => 404, 'error' => 'Episode not found.'];
            }
        }
        $label = mb_substr(trim(strip_tags((string)($input['label'] ?? ''))) ?: strtoupper($cleanCode), 0, 48);

        if ($cleanEp !== null) {
            $pdo->prepare('DELETE FROM media_subtitles WHERE user_id = ? AND media_id = ? AND episode_id = ? AND code = ?')
                ->execute([$userId, $mediaId, $cleanEp, $cleanCode]);
        } else {
            $pdo->prepare('DELETE FROM media_subtitles WHERE user_id = ? AND media_id = ? AND episode_id IS NULL AND code = ?')
                ->execute([$userId, $mediaId, $cleanCode]);
        }

        $id = 'sub-' . bin2hex(random_bytes(8));
        $pdo->prepare(
            'INSERT INTO media_subtitles (id, user_id, media_id, episode_id, code, label, vtt_content)
             VALUES (?, ?, ?, ?, ?, ?, ?)'
        )->execute([$id, $userId, $mediaId, $cleanEp, $cleanCode, $label, $converted['vtt']]);

        self::recordMediaActivity(
            $pdo,
            $userId,
            (string)($profile['name'] ?? 'Admin'),
            'updated',
            $mediaId,
            (string)$media['title'],
            "Uploaded {$label} ({$cleanCode}) subtitle track for \"{$media['title']}\".",
            [['field' => 'subtitle_track', 'label' => 'Subtitle Track', 'previousValue' => 'Default', 'nextValue' => "{$label} (" . count($converted['cues']) . ' cues)']],
            false,
            null,
            null
        );

        return [
            'ok' => true,
            'status' => 200,
            'track' => [
                'id' => $id,
                'code' => $cleanCode,
                'label' => $label,
                'cue_count' => count($converted['cues']),
                'vtt' => $converted['vtt'],
            ],
        ];
    }

    public static function deleteSubtitleTrack(string $userId, array $profile, string $mediaId, string $code, ?string $episodeId = null): array
    {
        if ((int)($profile['is_primary'] ?? 0) !== 1 || (int)($profile['is_kids'] ?? 0) === 1) {
            return ['ok' => false, 'status' => 403, 'error' => 'Primary household admin profile required.'];
        }
        $cleanCode = strtolower(trim($code));
        $cleanEp = ($episodeId !== null && trim($episodeId) !== '') ? trim($episodeId) : null;
        $pdo = Database::connection();
        if ($cleanEp !== null) {
            $pdo->prepare('DELETE FROM media_subtitles WHERE user_id = ? AND media_id = ? AND episode_id = ? AND code = ?')
                ->execute([$userId, $mediaId, $cleanEp, $cleanCode]);
        } else {
            $pdo->prepare('DELETE FROM media_subtitles WHERE user_id = ? AND media_id = ? AND episode_id IS NULL AND code = ?')
                ->execute([$userId, $mediaId, $cleanCode]);
        }
        return ['ok' => true, 'status' => 200];
    }

    public static function findMovieNightMatches(string $userId, array $activeProfile, array $requestedProfileIds = []): array
    {
        $allProfiles = ProfileController::listHouseholdProfiles($userId);
        $byId = [];
        foreach ($allProfiles as $p) {
            $byId[(string)$p['id']] = $p;
        }
        $selectedProfiles = [];
        foreach ($requestedProfileIds as $pid) {
            if (is_string($pid) && isset($byId[$pid])) {
                $selectedProfiles[$pid] = $byId[$pid];
            }
        }
        if (empty($selectedProfiles)) {
            $selectedProfiles = $byId;
        }
        $selectedList = array_values($selectedProfiles);
        $selIds = array_map(static fn(array $p): string => (string)$p['id'], $selectedList);
        if (empty($selIds)) {
            return [
                'ok' => true,
                'status' => 200,
                'strictest_max_rating' => (string)$activeProfile['max_rating'],
                'selected_profiles' => [],
                'matches' => [],
            ];
        }

        // Strictest maturity ceiling across selected profiles
        $strictestRating = 'R';
        $strictestLevel = Security::MATURITY_ORDER['R'];
        foreach ($selectedList as $sp) {
            $lvl = Security::MATURITY_ORDER[(string)$sp['max_rating']] ?? 0;
            if ($lvl < $strictestLevel) {
                $strictestLevel = $lvl;
                $strictestRating = (string)$sp['max_rating'];
            }
        }

        $pdo = Database::connection();
        $ph = implode(',', array_fill(0, count($selIds), '?'));
        $favStmt = $pdo->prepare("SELECT profile_id, media_id FROM favorites WHERE profile_id IN ({$ph})");
        $favStmt->execute($selIds);
        $favSet = [];
        foreach ($favStmt->fetchAll() ?: [] as $r) {
            $favSet[$r['profile_id'] . ':' . $r['media_id']] = true;
        }

        $wlStmt = $pdo->prepare("SELECT profile_id, media_id FROM watchlist WHERE profile_id IN ({$ph})");
        $wlStmt->execute($selIds);
        $wlSet = [];
        foreach ($wlStmt->fetchAll() ?: [] as $r) {
            $wlSet[$r['profile_id'] . ':' . $r['media_id']] = true;
        }

        $ratStmt = $pdo->prepare("SELECT profile_id, media_id, rating FROM media_ratings WHERE user_id = ? AND profile_id IN ({$ph})");
        $ratStmt->execute(array_merge([$userId], $selIds));
        $ratMap = [];
        foreach ($ratStmt->fetchAll() ?: [] as $r) {
            $ratMap[$r['profile_id'] . ':' . $r['media_id']] = (int)$r['rating'];
        }

        $itemsStmt = $pdo->query(
            'SELECT m.*, GROUP_CONCAT(DISTINCT g.name) AS genres_csv
             FROM media_items m
             LEFT JOIN media_genres mg ON mg.media_id = m.id
             LEFT JOIN genres g ON g.id = mg.genre_id
             WHERE m.is_upcoming = 0
             GROUP BY m.id'
        );
        $allMedia = $itemsStmt ? ($itemsStmt->fetchAll() ?: []) : [];

        $matches = [];
        foreach ($allMedia as $media) {
            $genres = array_values(array_filter(explode(',', (string)($media['genres_csv'] ?? ''))));
            $mediaForCheck = array_merge($media, ['genres' => $genres]);
            $blockedAnywhere = false;
            foreach ($selectedList as $sp) {
                if (ProfileController::isMediaBlockedForProfile($sp, $mediaForCheck)) {
                    $blockedAnywhere = true;
                    break;
                }
            }
            if ($blockedAnywhere) {
                continue;
            }

            $score = 0;
            $reasons = [];
            $matchedProfiles = 0;
            foreach ($selectedList as $sp) {
                $pid = (string)$sp['id'];
                $key = $pid . ':' . $media['id'];
                $pScore = 0;
                if (isset($favSet[$key])) {
                    $pScore += 4;
                    $reasons[] = ['profile_id' => $pid, 'profile_name' => $sp['name'], 'reason' => 'Favorited'];
                } elseif (isset($wlSet[$key])) {
                    $pScore += 3;
                    $reasons[] = ['profile_id' => $pid, 'profile_name' => $sp['name'], 'reason' => 'In Watchlist'];
                } elseif (($ratMap[$key] ?? 0) >= 4) {
                    $pScore += 3;
                    $reasons[] = ['profile_id' => $pid, 'profile_name' => $sp['name'], 'reason' => 'Rated ' . $ratMap[$key] . '★'];
                }
                if ($pScore > 0) {
                    $matchedProfiles++;
                    $score += $pScore;
                }
            }
            $score += (int)round(((int)($media['popularity_score'] ?? 50)) / 35);
            if (!empty($media['is_featured'])) {
                $score += 1;
            }
            $matches[] = [
                'media' => $media,
                'score' => $score,
                'matched_profile_count' => $matchedProfiles,
                'everyone_compatible' => true,
                'reasons' => $reasons,
            ];
        }

        usort(
            $matches,
            static fn(array $a, array $b): int =>
                ($b['matched_profile_count'] <=> $a['matched_profile_count'])
                ?: ($b['score'] <=> $a['score'])
                ?: ((int)$b['media']['popularity_score'] <=> (int)$a['media']['popularity_score'])
        );

        return [
            'ok' => true,
            'status' => 200,
            'strictest_max_rating' => $strictestRating,
            'selected_profiles' => array_map(
                static fn(array $sp): array => [
                    'id' => $sp['id'],
                    'name' => $sp['name'],
                    'is_kids' => (bool)$sp['is_kids'],
                    'max_rating' => $sp['max_rating'],
                ],
                $selectedList
            ),
            'matches' => array_slice($matches, 0, 12),
        ];
    }

    public static function batchWatchlist(array $profile, array $mediaIds, string $action): array
    {
        $cleanAction = $action === 'remove' ? 'remove' : ($action === 'add' ? 'add' : '');
        if ($cleanAction === '' || empty($mediaIds)) {
            return ['ok' => false, 'status' => 400, 'error' => 'Select titles and choose add or remove.'];
        }
        $pdo = Database::connection();
        $profileId = (string)$profile['id'];
        $count = 0;

        foreach (array_slice($mediaIds, 0, 60) as $rawId) {
            if (!is_string($rawId) || trim($rawId) === '') {
                continue;
            }
            $media = self::findById(trim($rawId));
            if (!$media || ProfileController::isMediaBlockedForProfile($profile, $media)) {
                continue;
            }
            if ($cleanAction === 'add') {
                $stmt = $pdo->prepare('INSERT IGNORE INTO watchlist (profile_id, media_id) VALUES (:pid, :mid)');
                $stmt->execute([':pid' => $profileId, ':mid' => (string)$media['id']]);
                $count += $stmt->rowCount();
            } else {
                $stmt = $pdo->prepare('DELETE FROM watchlist WHERE profile_id = :pid AND media_id = :mid');
                $stmt->execute([':pid' => $profileId, ':mid' => (string)$media['id']]);
                $count += $stmt->rowCount();
            }
        }
        return ['ok' => true, 'status' => 200, 'action' => $cleanAction, 'count' => $count];
    }

    public static function batchCollectionItems(
        string $userId,
        array $profile,
        string $collectionId,
        array $mediaIds,
        string $action = 'add'
    ): array {
        if (trim($collectionId) === '' || empty($mediaIds)) {
            return ['ok' => false, 'status' => 400, 'error' => 'Collection ID and titles are required.'];
        }
        $pdo = Database::connection();
        $colStmt = $pdo->prepare('SELECT * FROM collections WHERE id = :cid AND user_id = :uid LIMIT 1');
        $colStmt->execute([':cid' => $collectionId, ':uid' => $userId]);
        $col = $colStmt->fetch();
        if (!$col) {
            return ['ok' => false, 'status' => 404, 'error' => 'Collection not found.'];
        }
        $isAdmin = (int)($profile['is_primary'] ?? 0) === 1 && (int)($profile['is_kids'] ?? 0) === 0;
        if ((string)$col['created_by_profile_id'] !== (string)$profile['id'] && !$isAdmin) {
            return ['ok' => false, 'status' => 403, 'error' => 'Only the collection creator or admin can modify items.'];
        }

        $cleanAction = $action === 'remove' ? 'remove' : 'add';
        $changed = 0;
        foreach (array_slice($mediaIds, 0, 60) as $rawId) {
            if (!is_string($rawId) || trim($rawId) === '') {
                continue;
            }
            $media = self::findById(trim($rawId));
            if (!$media || ProfileController::isMediaBlockedForProfile($profile, $media)) {
                continue;
            }
            if ($cleanAction === 'add') {
                $stmt = $pdo->prepare('INSERT IGNORE INTO collection_items (collection_id, media_id, sort_order) VALUES (:cid, :mid, 0)');
                $stmt->execute([':cid' => $collectionId, ':mid' => (string)$media['id']]);
                $changed += $stmt->rowCount();
            } else {
                $stmt = $pdo->prepare('DELETE FROM collection_items WHERE collection_id = :cid AND media_id = :mid');
                $stmt->execute([':cid' => $collectionId, ':mid' => (string)$media['id']]);
                $changed += $stmt->rowCount();
            }
        }
        $pdo->prepare('UPDATE collections SET updated_at = CURRENT_TIMESTAMP WHERE id = :cid')->execute([':cid' => $collectionId]);
        return ['ok' => true, 'status' => 200, 'changed_count' => $changed];
    }

    private static function formatWatchPartyRoomRow(array $row, \PDO $pdo): array
    {
        $reactStmt = $pdo->prepare(
            'SELECT id, profile_id, profile_name, avatar_key, emoji, message, created_at
             FROM watch_party_reactions
             WHERE room_code = ?
             ORDER BY created_at DESC
             LIMIT 25'
        );
        $reactStmt->execute([(string)$row['code']]);
        $reactions = array_reverse($reactStmt->fetchAll() ?: []);

        return [
            'code' => (string)$row['code'],
            'host_profile_id' => (string)$row['host_profile_id'],
            'host_profile_name' => (string)$row['host_profile_name'],
            'media_id' => (string)$row['media_id'],
            'media_title' => (string)($row['media_title'] ?? ''),
            'backdrop_url' => (string)($row['backdrop_url'] ?? ''),
            'maturity_rating' => (string)($row['maturity_rating'] ?? 'PG-13'),
            'episode_id' => $row['episode_id'] ?: null,
            'playing' => (int)($row['playing'] ?? 0) === 1,
            'position_sec' => (float)($row['position_sec'] ?? 0),
            'playback_rate' => (float)($row['playback_rate'] ?? 1.0),
            'host_only_control' => (int)($row['host_only_control'] ?? 0) === 1,
            'reactions' => $reactions,
            'updated_at' => (string)$row['updated_at'],
        ];
    }

    public static function listWatchParties(string $userId, array $profile): array
    {
        $pdo = Database::connection();
        $pdo->prepare('DELETE FROM watch_party_rooms WHERE user_id = ? AND updated_at < DATE_SUB(NOW(), INTERVAL 6 HOUR)')
            ->execute([$userId]);
        $stmt = $pdo->prepare(
            'SELECT wp.*, m.title AS media_title, m.backdrop_url, m.maturity_rating
             FROM watch_party_rooms wp
             INNER JOIN media_items m ON m.id = wp.media_id
             WHERE wp.user_id = ?
             ORDER BY wp.updated_at DESC
             LIMIT 12'
        );
        $stmt->execute([$userId]);
        $rows = $stmt->fetchAll() ?: [];
        $rooms = [];
        foreach ($rows as $row) {
            $media = self::findById((string)$row['media_id']);
            if ($media && !ProfileController::isMediaBlockedForProfile($profile, $media)) {
                $rooms[] = self::formatWatchPartyRoomRow($row, $pdo);
            }
        }
        return $rooms;
    }

    public static function getWatchPartyRoom(string $userId, array $profile, string $code): array
    {
        $cleanCode = preg_replace('/[^A-Z0-9]/', '', strtoupper(trim($code))) ?: '';
        if ($cleanCode === '') {
            return ['ok' => false, 'status' => 400, 'error' => 'Valid Watch Party code required.'];
        }
        $pdo = Database::connection();
        $stmt = $pdo->prepare(
            'SELECT wp.*, m.title AS media_title, m.backdrop_url, m.maturity_rating
             FROM watch_party_rooms wp
             INNER JOIN media_items m ON m.id = wp.media_id
             WHERE wp.code = ? AND wp.user_id = ?
             LIMIT 1'
        );
        $stmt->execute([$cleanCode, $userId]);
        $row = $stmt->fetch();
        if (!$row) {
            return ['ok' => false, 'status' => 404, 'error' => 'Watch Party room not found or ended.'];
        }
        $media = self::findById((string)$row['media_id']);
        if (!$media || ProfileController::isMediaBlockedForProfile($profile, $media)) {
            return ['ok' => false, 'status' => 403, 'error' => 'This Watch Party title is restricted for your profile.'];
        }
        return ['ok' => true, 'status' => 200, 'room' => self::formatWatchPartyRoomRow($row, $pdo)];
    }

    public static function createWatchParty(string $userId, array $profile, string $mediaId, ?string $episodeId = null, float $positionSec = 0.0, bool $hostOnlyControl = false): array
    {
        if (ProfileController::isDailyLimitReached($profile)) {
            return ['ok' => false, 'status' => 403, 'error' => 'Daily screen-time limit reached for this profile.'];
        }
        $media = self::findById($mediaId);
        if (!$media) {
            return ['ok' => false, 'status' => 404, 'error' => 'Title not found.'];
        }
        if (ProfileController::isMediaBlockedForProfile($profile, $media)) {
            return ['ok' => false, 'status' => 403, 'error' => 'Title restricted for this profile.'];
        }

        $pdo = Database::connection();
        $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        $code = '';
        for ($i = 0; $i < 6; $i++) {
            $code .= $alphabet[random_int(0, strlen($alphabet) - 1)];
        }
        $maxDur = max(1.0, (float)($media['duration_seconds'] ?? 36000));
        $clampedPos = max(0.0, min($maxDur, round($positionSec, 2)));

        $pdo->prepare(
            'INSERT INTO watch_party_rooms
             (code, user_id, host_profile_id, host_profile_name, media_id, episode_id, playing, position_sec, playback_rate, host_only_control)
             VALUES (:code, :uid, :hpid, :hpname, :mid, :eid, 0, :pos, 1.00, :lock)'
        )->execute([
            ':code' => $code,
            ':uid' => $userId,
            ':hpid' => (string)$profile['id'],
            ':hpname' => mb_substr((string)$profile['name'], 0, 32),
            ':mid' => (string)$media['id'],
            ':eid' => ($episodeId !== null && $episodeId !== '') ? $episodeId : null,
            ':pos' => $clampedPos,
            ':lock' => $hostOnlyControl ? 1 : 0,
        ]);

        return self::getWatchPartyRoom($userId, $profile, $code);
    }

    public static function syncWatchPartyRoom(string $userId, array $profile, string $code, array $input): array
    {
        $res = self::getWatchPartyRoom($userId, $profile, $code);
        if (!$res['ok']) {
            return $res;
        }
        $room = $res['room'];
        $isHost = $room['host_profile_id'] === (string)$profile['id'];
        if (!empty($room['host_only_control']) && !$isHost) {
            return ['ok' => false, 'status' => 403, 'error' => 'Host-only playback control is active.'];
        }

        $playing = array_key_exists('playing', $input) ? (!empty($input['playing']) ? 1 : 0) : ($room['playing'] ? 1 : 0);
        $positionSec = array_key_exists('position_sec', $input) ? max(0.0, min(86400.0, (float)$input['position_sec'])) : (float)$room['position_sec'];
        $rate = array_key_exists('playback_rate', $input) ? (float)$input['playback_rate'] : (float)$room['playback_rate'];
        if (!in_array($rate, [0.5, 0.75, 1.0, 1.25, 1.5, 2.0], true)) {
            $rate = 1.0;
        }
        $lock = ($isHost && array_key_exists('host_only_control', $input)) ? (!empty($input['host_only_control']) ? 1 : 0) : ($room['host_only_control'] ? 1 : 0);

        $pdo = Database::connection();
        $pdo->prepare(
            'UPDATE watch_party_rooms
             SET playing = :playing, position_sec = :pos, playback_rate = :rate, host_only_control = :lock
             WHERE code = :code AND user_id = :uid'
        )->execute([
            ':playing' => $playing,
            ':pos' => round($positionSec, 2),
            ':rate' => $rate,
            ':lock' => $lock,
            ':code' => $room['code'],
            ':uid' => $userId,
        ]);

        return self::getWatchPartyRoom($userId, $profile, $room['code']);
    }

    public static function sendWatchPartyReaction(string $userId, array $profile, string $code, string $emoji, string $rawMessage = ''): array
    {
        $res = self::getWatchPartyRoom($userId, $profile, $code);
        if (!$res['ok']) {
            return $res;
        }
        $allowed = ['🍿', '🔥', '❤️', '😂', '😮', '👏', '🎬', '⚡'];
        $cleanEmoji = in_array(trim($emoji), $allowed, true) ? trim($emoji) : '🍿';
        $cleanMsg = mb_substr(trim(strip_tags($rawMessage)), 0, 120);

        $pdo = Database::connection();
        $id = Database::uuidV4();
        $pdo->prepare(
            'INSERT INTO watch_party_reactions (id, room_code, profile_id, profile_name, avatar_key, emoji, message)
             VALUES (:id, :code, :pid, :pname, :av, :emoji, :msg)'
        )->execute([
            ':id' => $id,
            ':code' => $res['room']['code'],
            ':pid' => (string)$profile['id'],
            ':pname' => mb_substr((string)$profile['name'], 0, 32),
            ':av' => (string)($profile['avatar_key'] ?? 'crimson'),
            ':emoji' => $cleanEmoji,
            ':msg' => $cleanMsg !== '' ? $cleanMsg : null,
        ]);
        $pdo->prepare('UPDATE watch_party_rooms SET updated_at = CURRENT_TIMESTAMP WHERE code = ?')
            ->execute([$res['room']['code']]);

        return self::getWatchPartyRoom($userId, $profile, $res['room']['code']);
    }

    public static function endWatchPartyRoom(string $userId, array $profile, string $code): array
    {
        $res = self::getWatchPartyRoom($userId, $profile, $code);
        if (!$res['ok']) {
            return $res;
        }
        $isAdmin = (int)($profile['is_primary'] ?? 0) === 1 && (int)($profile['is_kids'] ?? 0) === 0;
        if ($res['room']['host_profile_id'] !== (string)$profile['id'] && !$isAdmin) {
            return ['ok' => false, 'status' => 403, 'error' => 'Only the Watch Party host or household admin can end this room.'];
        }
        $pdo = Database::connection();
        $pdo->prepare('DELETE FROM watch_party_rooms WHERE code = ? AND user_id = ?')
            ->execute([$res['room']['code'], $userId]);
        return ['ok' => true, 'status' => 200];
    }
}


