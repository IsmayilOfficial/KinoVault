-- KinoVault Home Cinema - MySQL 8.0 / MariaDB Schema
CREATE DATABASE IF NOT EXISTS kinovault CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE kinovault;

CREATE TABLE users (
    id CHAR(36) PRIMARY KEY,
    email VARCHAR(160) NOT NULL UNIQUE,
    display_name VARCHAR(60) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE user_profiles (
    id CHAR(36) PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    name VARCHAR(32) NOT NULL,
    avatar_key ENUM('crimson','obsidian','cobalt','amber','emerald','silver') NOT NULL DEFAULT 'crimson',
    is_kids TINYINT(1) NOT NULL DEFAULT 0,
    max_rating ENUM('G','PG','PG-13','R') NOT NULL DEFAULT 'R',
    pin_hash VARCHAR(255) NULL,
    failed_pin_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
    pin_locked_until DATETIME NULL,
    is_primary TINYINT(1) NOT NULL DEFAULT 0,
    default_subtitle_code VARCHAR(16) NULL,
    auto_skip_intro TINYINT(1) NOT NULL DEFAULT 0,
    auto_play_trailers TINYINT(1) NOT NULL DEFAULT 0,
    notifications_read_at DATETIME NULL,
    blocked_genres_json JSON NULL,
    blocked_media_ids_json JSON NULL,
    daily_limit_minutes SMALLINT UNSIGNED NULL,
    daily_watch_seconds INT UNSIGNED NOT NULL DEFAULT 0,
    daily_watch_date DATE NULL,
    kids_exit_pin_required TINYINT(1) NOT NULL DEFAULT 0,
    kids_exit_pin_hash VARCHAR(255) NULL,
    failed_kids_exit_pin_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
    kids_exit_pin_locked_until DATETIME NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_profiles_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_profiles_user (user_id)
) ENGINE=InnoDB;

CREATE TABLE password_resets (
    id CHAR(36) PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    token_hash CHAR(64) NOT NULL,
    expires_at DATETIME NOT NULL,
    used_at DATETIME NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_resets_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE KEY uk_reset_token_hash (token_hash),
    INDEX idx_resets_user_exp (user_id, expires_at)
) ENGINE=InnoDB;

CREATE TABLE media_items (
    id VARCHAR(64) PRIMARY KEY,
    media_type ENUM('movie','show') NOT NULL DEFAULT 'movie',
    seasons_label VARCHAR(64) NULL,
    title VARCHAR(180) NOT NULL,
    tagline VARCHAR(255) NOT NULL,
    synopsis TEXT NOT NULL,
    explanation TEXT NULL,
    director VARCHAR(120) NOT NULL,
    cast_list VARCHAR(512) NOT NULL,
    release_year SMALLINT UNSIGNED NOT NULL,
    country VARCHAR(64) NOT NULL DEFAULT 'United States',
    duration_label VARCHAR(32) NOT NULL,
    duration_seconds INT UNSIGNED NOT NULL,
    maturity_rating ENUM('G','PG','PG-13','R') NOT NULL DEFAULT 'PG-13',
    quality ENUM('4K HDR','1080p HD') NOT NULL DEFAULT '4K HDR',
    audio_format VARCHAR(32) NOT NULL DEFAULT 'Dolby Atmos',
    audio_tracks_json JSON NULL,
    subtitle_tracks_json JSON NULL,
    backdrop_url VARCHAR(512) NOT NULL,
    media_filename VARCHAR(180) NULL,
    drm_key_id CHAR(32) NULL,
    intro_start_sec INT UNSIGNED NULL,
    intro_end_sec INT UNSIGNED NULL,
    recap_end_sec INT UNSIGNED NULL,
    is_featured TINYINT(1) NOT NULL DEFAULT 0,
    is_custom TINYINT(1) NOT NULL DEFAULT 0,
    trending_rank TINYINT UNSIGNED NULL,
    view_count INT UNSIGNED NOT NULL DEFAULT 0,
    popularity_score TINYINT UNSIGNED NOT NULL DEFAULT 0,
    is_upcoming TINYINT(1) NOT NULL DEFAULT 0,
    release_date_label VARCHAR(32) NULL,
    release_status ENUM('new_season','new_episode','announcement','live') NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_media_type_rating (media_type, maturity_rating),
    INDEX idx_media_country_year (country, release_year),
    INDEX idx_media_popular (is_upcoming, popularity_score DESC, view_count DESC),
    INDEX idx_media_trending (is_upcoming, trending_rank),
    FULLTEXT INDEX ft_media_search (title, director, cast_list, country, synopsis)
) ENGINE=InnoDB;

CREATE TABLE genres (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(48) NOT NULL UNIQUE
) ENGINE=InnoDB;

CREATE TABLE media_genres (
    media_id VARCHAR(64) NOT NULL,
    genre_id INT UNSIGNED NOT NULL,
    PRIMARY KEY (media_id, genre_id),
    CONSTRAINT fk_mg_media FOREIGN KEY (media_id) REFERENCES media_items(id) ON DELETE CASCADE,
    CONSTRAINT fk_mg_genre FOREIGN KEY (genre_id) REFERENCES genres(id) ON DELETE CASCADE,
    INDEX idx_mg_genre (genre_id, media_id)
) ENGINE=InnoDB;

CREATE TABLE watch_history (
    profile_id CHAR(36) NOT NULL,
    media_id VARCHAR(64) NOT NULL,
    last_position_seconds INT UNSIGNED NOT NULL DEFAULT 0,
    duration_seconds INT UNSIGNED NOT NULL DEFAULT 0,
    completed TINYINT(1) NOT NULL DEFAULT 0,
    watched_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (profile_id, media_id),
    CONSTRAINT fk_wh_profile FOREIGN KEY (profile_id) REFERENCES user_profiles(id) ON DELETE CASCADE,
    CONSTRAINT fk_wh_media FOREIGN KEY (media_id) REFERENCES media_items(id) ON DELETE CASCADE,
    INDEX idx_wh_recent (profile_id, watched_at DESC)
) ENGINE=InnoDB;

CREATE TABLE watchlist (
    profile_id CHAR(36) NOT NULL,
    media_id VARCHAR(64) NOT NULL,
    added_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (profile_id, media_id),
    CONSTRAINT fk_wl_profile FOREIGN KEY (profile_id) REFERENCES user_profiles(id) ON DELETE CASCADE,
    CONSTRAINT fk_wl_media FOREIGN KEY (media_id) REFERENCES media_items(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE favorites (
    profile_id CHAR(36) NOT NULL,
    media_id VARCHAR(64) NOT NULL,
    favorited_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (profile_id, media_id),
    CONSTRAINT fk_fav_profile FOREIGN KEY (profile_id) REFERENCES user_profiles(id) ON DELETE CASCADE,
    CONSTRAINT fk_fav_media FOREIGN KEY (media_id) REFERENCES media_items(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE security_audit_log (
    id CHAR(36) PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    event_name VARCHAR(64) NOT NULL,
    detail VARCHAR(255) NOT NULL,
    ip_hash CHAR(16) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_audit_user_time (user_id, created_at DESC)
) ENGINE=InnoDB;

CREATE TABLE user_issues (
    id CHAR(36) PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    profile_id CHAR(36) NOT NULL,
    profile_name VARCHAR(32) NOT NULL,
    media_id VARCHAR(64) NULL,
    media_title VARCHAR(180) NULL,
    category ENUM('playback','subtitles_audio','catalog','account','feedback') NOT NULL DEFAULT 'feedback',
    subject VARCHAR(120) NOT NULL,
    message TEXT NOT NULL,
    status ENUM('open','in_progress','resolved') NOT NULL DEFAULT 'open',
    admin_reply TEXT NULL,
    resolved_by_name VARCHAR(32) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    resolved_at DATETIME NULL,
    CONSTRAINT fk_issue_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_issue_profile FOREIGN KEY (profile_id) REFERENCES user_profiles(id) ON DELETE CASCADE,
    INDEX idx_issue_user_status (user_id, status, updated_at DESC)
) ENGINE=InnoDB;

CREATE TABLE media_activity_log (
    id CHAR(36) PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    admin_account_id CHAR(36) NOT NULL,
    admin_profile_name VARCHAR(32) NOT NULL,
    action_type ENUM('added','updated','deleted','image_changed','video_uploaded','comment_deleted') NOT NULL,
    media_id VARCHAR(64) NULL,
    media_title VARCHAR(180) NOT NULL,
    summary VARCHAR(255) NOT NULL,
    changed_fields_json JSON NOT NULL,
    image_changed TINYINT(1) NOT NULL DEFAULT 0,
    previous_image_url VARCHAR(512) NULL,
    next_image_url VARCHAR(512) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_activity_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_activity_user_time (user_id, created_at DESC),
    INDEX idx_activity_user_action (user_id, action_type, created_at DESC)
) ENGINE=InnoDB;

CREATE TABLE media_comments (
    id CHAR(36) PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    profile_id CHAR(36) NOT NULL,
    profile_name VARCHAR(32) NOT NULL,
    avatar_key ENUM('crimson','obsidian','cobalt','amber','emerald','silver') NOT NULL DEFAULT 'crimson',
    media_id VARCHAR(64) NOT NULL,
    media_title VARCHAR(180) NOT NULL,
    body VARCHAR(600) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_comment_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_comment_profile FOREIGN KEY (profile_id) REFERENCES user_profiles(id) ON DELETE CASCADE,
    CONSTRAINT fk_comment_media FOREIGN KEY (media_id) REFERENCES media_items(id) ON DELETE CASCADE,
    INDEX idx_comment_user_media (user_id, media_id, created_at DESC),
    INDEX idx_comment_user_time (user_id, created_at DESC)
) ENGINE=InnoDB;

CREATE TABLE media_comment_flags (
    comment_id CHAR(36) NOT NULL,
    profile_id CHAR(36) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (comment_id, profile_id),
    CONSTRAINT fk_flag_comment FOREIGN KEY (comment_id) REFERENCES media_comments(id) ON DELETE CASCADE,
    CONSTRAINT fk_flag_profile FOREIGN KEY (profile_id) REFERENCES user_profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE media_ratings (
    user_id CHAR(36) NOT NULL,
    profile_id CHAR(36) NOT NULL,
    media_id VARCHAR(64) NOT NULL,
    rating TINYINT UNSIGNED NOT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (profile_id, media_id),
    CONSTRAINT fk_rating_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_rating_profile FOREIGN KEY (profile_id) REFERENCES user_profiles(id) ON DELETE CASCADE,
    CONSTRAINT fk_rating_media FOREIGN KEY (media_id) REFERENCES media_items(id) ON DELETE CASCADE,
    CONSTRAINT chk_rating_range CHECK (rating BETWEEN 1 AND 5),
    INDEX idx_rating_user_media (user_id, media_id)
) ENGINE=InnoDB;

CREATE TABLE media_episodes (
    id VARCHAR(64) PRIMARY KEY,
    media_id VARCHAR(64) NOT NULL,
    season_number SMALLINT UNSIGNED NOT NULL DEFAULT 1,
    episode_number SMALLINT UNSIGNED NOT NULL DEFAULT 1,
    title VARCHAR(120) NOT NULL,
    synopsis TEXT NOT NULL,
    duration_label VARCHAR(24) NOT NULL DEFAULT '48m',
    duration_seconds INT UNSIGNED NOT NULL DEFAULT 24,
    thumbnail_url VARCHAR(512) NOT NULL,
    media_filename VARCHAR(180) NULL,
    intro_start_sec INT UNSIGNED NULL,
    intro_end_sec INT UNSIGNED NULL,
    recap_end_sec INT UNSIGNED NULL,
    is_custom TINYINT(1) NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_ep_media FOREIGN KEY (media_id) REFERENCES media_items(id) ON DELETE CASCADE,
    UNIQUE KEY uk_media_season_episode (media_id, season_number, episode_number),
    INDEX idx_ep_media_order (media_id, season_number, episode_number)
) ENGINE=InnoDB;

CREATE TABLE episode_progress (
    profile_id CHAR(36) NOT NULL,
    media_id VARCHAR(64) NOT NULL,
    episode_id VARCHAR(64) NOT NULL,
    position_seconds INT UNSIGNED NOT NULL DEFAULT 0,
    duration_seconds INT UNSIGNED NOT NULL DEFAULT 0,
    completed TINYINT(1) NOT NULL DEFAULT 0,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (profile_id, episode_id),
    CONSTRAINT fk_ep_prog_profile FOREIGN KEY (profile_id) REFERENCES user_profiles(id) ON DELETE CASCADE,
    CONSTRAINT fk_ep_prog_media FOREIGN KEY (media_id) REFERENCES media_items(id) ON DELETE CASCADE,
    CONSTRAINT fk_ep_prog_episode FOREIGN KEY (episode_id) REFERENCES media_episodes(id) ON DELETE CASCADE,
    INDEX idx_ep_prog_media (profile_id, media_id)
) ENGINE=InnoDB;

CREATE TABLE release_reminders (
    profile_id CHAR(36) NOT NULL,
    media_id VARCHAR(64) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (profile_id, media_id),
    CONSTRAINT fk_rem_profile FOREIGN KEY (profile_id) REFERENCES user_profiles(id) ON DELETE CASCADE,
    CONSTRAINT fk_rem_media FOREIGN KEY (media_id) REFERENCES media_items(id) ON DELETE CASCADE,
    INDEX idx_rem_profile_time (profile_id, created_at DESC)
) ENGINE=InnoDB;

CREATE TABLE media_chapters (
    id VARCHAR(64) PRIMARY KEY,
    media_id VARCHAR(64) NOT NULL,
    episode_id VARCHAR(64) NULL,
    title VARCHAR(120) NOT NULL,
    description VARCHAR(255) NULL,
    start_sec INT UNSIGNED NOT NULL DEFAULT 0,
    CONSTRAINT fk_ch_media FOREIGN KEY (media_id) REFERENCES media_items(id) ON DELETE CASCADE,
    INDEX idx_ch_media_order (media_id, episode_id, start_sec)
) ENGINE=InnoDB;

CREATE TABLE collections (
    id CHAR(36) PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    created_by_profile_id CHAR(36) NOT NULL,
    created_by_name VARCHAR(32) NOT NULL,
    title VARCHAR(48) NOT NULL,
    description VARCHAR(180) NOT NULL DEFAULT '',
    is_shared TINYINT(1) NOT NULL DEFAULT 0,
    pin_to_home TINYINT(1) NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_col_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_col_profile FOREIGN KEY (created_by_profile_id) REFERENCES user_profiles(id) ON DELETE CASCADE,
    INDEX idx_col_user_pin (user_id, pin_to_home DESC, updated_at DESC)
) ENGINE=InnoDB;

CREATE TABLE collection_items (
    collection_id CHAR(36) NOT NULL,
    media_id VARCHAR(64) NOT NULL,
    sort_order SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    added_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (collection_id, media_id),
    CONSTRAINT fk_ci_collection FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE,
    CONSTRAINT fk_ci_media FOREIGN KEY (media_id) REFERENCES media_items(id) ON DELETE CASCADE,
    INDEX idx_ci_col_order (collection_id, sort_order, added_at)
) ENGINE=InnoDB;

CREATE TABLE media_bookmarks (
    id CHAR(36) PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    profile_id CHAR(36) NOT NULL,
    media_id VARCHAR(64) NOT NULL,
    episode_id VARCHAR(64) NULL,
    position_sec INT UNSIGNED NOT NULL DEFAULT 0,
    note VARCHAR(180) NOT NULL DEFAULT '',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_bm_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_bm_profile FOREIGN KEY (profile_id) REFERENCES user_profiles(id) ON DELETE CASCADE,
    CONSTRAINT fk_bm_media FOREIGN KEY (media_id) REFERENCES media_items(id) ON DELETE CASCADE,
    INDEX idx_bm_profile_time (profile_id, created_at DESC),
    INDEX idx_bm_profile_media (profile_id, media_id, position_sec)
) ENGINE=InnoDB;

CREATE TABLE media_subtitles (
    id CHAR(36) PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    media_id VARCHAR(64) NOT NULL,
    episode_id VARCHAR(64) NULL,
    code VARCHAR(24) NOT NULL,
    label VARCHAR(48) NOT NULL,
    vtt_content MEDIUMTEXT NOT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_sub_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_sub_media FOREIGN KEY (media_id) REFERENCES media_items(id) ON DELETE CASCADE,
    INDEX idx_sub_media_code (user_id, media_id, episode_id, code)
) ENGINE=InnoDB;

CREATE TABLE watch_party_rooms (
    code CHAR(8) PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    host_profile_id CHAR(36) NOT NULL,
    host_profile_name VARCHAR(32) NOT NULL,
    media_id VARCHAR(64) NOT NULL,
    episode_id VARCHAR(64) NULL,
    playing TINYINT(1) NOT NULL DEFAULT 0,
    position_sec DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    playback_rate DECIMAL(4,2) NOT NULL DEFAULT 1.00,
    host_only_control TINYINT(1) NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_wp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_wp_host FOREIGN KEY (host_profile_id) REFERENCES user_profiles(id) ON DELETE CASCADE,
    CONSTRAINT fk_wp_media FOREIGN KEY (media_id) REFERENCES media_items(id) ON DELETE CASCADE,
    INDEX idx_wp_user_time (user_id, updated_at DESC)
) ENGINE=InnoDB;

CREATE TABLE watch_party_reactions (
    id CHAR(36) PRIMARY KEY,
    room_code CHAR(8) NOT NULL,
    profile_id CHAR(36) NOT NULL,
    profile_name VARCHAR(32) NOT NULL,
    avatar_key ENUM('crimson','obsidian','cobalt','amber','emerald','silver') NOT NULL DEFAULT 'crimson',
    emoji VARCHAR(16) NOT NULL,
    message VARCHAR(120) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_wpr_room FOREIGN KEY (room_code) REFERENCES watch_party_rooms(code) ON DELETE CASCADE,
    CONSTRAINT fk_wpr_profile FOREIGN KEY (profile_id) REFERENCES user_profiles(id) ON DELETE CASCADE,
    INDEX idx_wpr_room_time (room_code, created_at DESC)
) ENGINE=InnoDB;

