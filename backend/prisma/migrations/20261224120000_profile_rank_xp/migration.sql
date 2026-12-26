CREATE TABLE user_xp_events (
  user_id BIGINT UNSIGNED NOT NULL,
  activity VARCHAR(32) NOT NULL,
  event_key VARCHAR(100) NOT NULL,
  xp SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (user_id, activity, event_key),
  CONSTRAINT fk_xp_event_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE user_xp_daily (
  user_id BIGINT UNSIGNED NOT NULL,
  activity VARCHAR(32) NOT NULL,
  activity_day DATE NOT NULL,
  used TINYINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, activity, activity_day),
  CONSTRAINT fk_xp_daily_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
