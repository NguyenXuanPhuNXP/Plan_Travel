ALTER TABLE itineraries ADD COLUMN planning_source VARCHAR(16) NULL;
CREATE INDEX idx_rank_signal_subject ON location_rank_signals(signal_type, subject_key, location_id);

CREATE TABLE user_achievements (
  user_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(32) NOT NULL,
  xp SMALLINT UNSIGNED NOT NULL,
  unlocked_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, code),
  CONSTRAINT fk_achievement_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
