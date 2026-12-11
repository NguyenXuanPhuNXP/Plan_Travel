CREATE TABLE IF NOT EXISTS location_rank_signals (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  location_id BIGINT UNSIGNED NOT NULL,
  signal_type VARCHAR(20) NOT NULL,
  subject_key VARCHAR(190) NOT NULL,
  trip_key VARCHAR(190) NULL,
  observed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_rank_signal (location_id, signal_type, subject_key, trip_key),
  KEY idx_rank_signal_window (location_id, signal_type, observed_at),
  CONSTRAINT fk_rank_signal_location FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS location_ranks (
  location_id BIGINT UNSIGNED NOT NULL,
  destination_key VARCHAR(255) NOT NULL,
  rank_position INT UNSIGNED NOT NULL,
  score DECIMAL(10,8) NOT NULL,
  calculated_at DATETIME NOT NULL,
  PRIMARY KEY (location_id),
  KEY idx_location_rank_destination (destination_key, rank_position),
  CONSTRAINT fk_location_rank_location FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS location_rank_job (
  id TINYINT UNSIGNED NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  started_at DATETIME NULL,
  finished_at DATETIME NULL,
  last_success_at DATETIME NULL,
  error_message VARCHAR(500) NULL,
  PRIMARY KEY (id)
);
INSERT IGNORE INTO location_rank_job (id, status) VALUES (1, 'pending');
