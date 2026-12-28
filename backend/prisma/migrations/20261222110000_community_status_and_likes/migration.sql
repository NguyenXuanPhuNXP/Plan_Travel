ALTER TABLE `trip_posts`
    MODIFY `traveled_on` DATE NULL,
    ADD COLUMN `kind` ENUM('trip', 'status') NOT NULL DEFAULT 'trip',
    ADD COLUMN `version` INT UNSIGNED NOT NULL DEFAULT 0,
    ADD INDEX `trip_posts_kind_id_idx` (`kind`, `id`);

CREATE TABLE `trip_post_likes` (
    `post_id` BIGINT UNSIGNED NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (`post_id`, `user_id`),
    INDEX `trip_post_likes_user_id_idx` (`user_id`),
    CONSTRAINT `trip_post_likes_post_id_fkey` FOREIGN KEY (`post_id`) REFERENCES `trip_posts` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `trip_post_likes_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
