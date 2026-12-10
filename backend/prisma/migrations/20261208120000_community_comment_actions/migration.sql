ALTER TABLE `trip_post_comments`
    ADD COLUMN `photos` JSON NULL,
    ADD COLUMN `edited_at` TIMESTAMP(0) NULL,
    ADD COLUMN `deleted_at` TIMESTAMP(0) NULL;

CREATE TABLE `trip_post_copies` (
    `post_id` BIGINT UNSIGNED NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (`post_id`, `user_id`),
    INDEX `trip_post_copies_user_id_idx` (`user_id`),
    CONSTRAINT `trip_post_copies_post_id_fkey` FOREIGN KEY (`post_id`) REFERENCES `trip_posts` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `trip_post_copies_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `trip_comment_likes` (
    `comment_id` BIGINT UNSIGNED NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (`comment_id`, `user_id`),
    INDEX `trip_comment_likes_user_id_idx` (`user_id`),
    CONSTRAINT `trip_comment_likes_comment_id_fkey` FOREIGN KEY (`comment_id`) REFERENCES `trip_post_comments` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `trip_comment_likes_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `trip_comment_reports` (
    `comment_id` BIGINT UNSIGNED NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `reason` VARCHAR(500) NOT NULL,
    `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    PRIMARY KEY (`comment_id`, `user_id`),
    INDEX `trip_comment_reports_user_id_idx` (`user_id`),
    CONSTRAINT `trip_comment_reports_comment_id_fkey` FOREIGN KEY (`comment_id`) REFERENCES `trip_post_comments` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `trip_comment_reports_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
