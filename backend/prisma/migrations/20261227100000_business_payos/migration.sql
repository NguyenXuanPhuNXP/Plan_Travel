CREATE TABLE `business_payments` (
    `order_code` BIGINT UNSIGNED NOT NULL,
    `user_id` BIGINT UNSIGNED NULL,
    `plan` ENUM('basic', 'advanced') NOT NULL,
    `amount_vnd` INTEGER NOT NULL,
    `received_vnd` INTEGER NOT NULL DEFAULT 0,
    `status` ENUM('pending', 'paid', 'cancelled', 'expired', 'review') NOT NULL DEFAULT 'pending',
    `payment_link_id` VARCHAR(64) NULL,
    `checkout_url` VARCHAR(500) NULL,
    `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `paid_at` TIMESTAMP(0) NULL,
    UNIQUE INDEX `business_payments_payment_link_id_key` (`payment_link_id`),
    INDEX `business_payments_user_id_status_created_at_idx` (`user_id`, `status`, `created_at`),
    INDEX `business_payments_created_at_idx` (`created_at`),
    PRIMARY KEY (`order_code`),
    CONSTRAINT `business_payments_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
