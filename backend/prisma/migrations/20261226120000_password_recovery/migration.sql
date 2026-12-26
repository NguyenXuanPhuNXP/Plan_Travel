ALTER TABLE `users`
    ADD COLUMN `password_version` INT UNSIGNED NOT NULL DEFAULT 0,
    ADD COLUMN `password_reset_hash` CHAR(64) NULL,
    ADD COLUMN `password_reset_email` VARCHAR(255) NULL,
    ADD COLUMN `password_reset_expires_at` DATETIME(3) NULL,
    ADD UNIQUE INDEX `users_password_reset_hash_key` (`password_reset_hash`);

ALTER TABLE `refresh_tokens`
    ADD COLUMN `password_version` INT UNSIGNED NOT NULL DEFAULT 0;
