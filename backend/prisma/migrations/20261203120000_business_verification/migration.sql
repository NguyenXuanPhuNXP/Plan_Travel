ALTER TABLE `business_applications`
 ADD COLUMN `tax_lookup_status` VARCHAR(30) NULL,
 ADD COLUMN `tax_lookup_provider` VARCHAR(80) NULL,
 ADD COLUMN `tax_lookup_data` JSON NULL,
 ADD COLUMN `tax_lookup_at` TIMESTAMP(0) NULL,
 ADD COLUMN `matching_status` VARCHAR(30) NULL,
 ADD COLUMN `matching_summary` JSON NULL,
 ADD COLUMN `matching_at` TIMESTAMP(0) NULL,
 ADD COLUMN `submitted_data_version` INT NOT NULL DEFAULT 0,
 ADD COLUMN `current_verification_stage` INT NOT NULL DEFAULT 1,
 ADD COLUMN `stage_two_required` BOOLEAN NOT NULL DEFAULT false,
 ADD COLUMN `verification_status` VARCHAR(30) NULL;

CREATE TABLE `business_matching_results` (
 `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 `application_id` BIGINT UNSIGNED NOT NULL,
 `field_name` VARCHAR(60) NOT NULL,
 `submitted_value` TEXT NULL,
 `official_value` TEXT NULL,
 `matching_status` VARCHAR(30) NOT NULL,
 `matching_method` VARCHAR(60) NULL,
 `explanation` TEXT NULL,
 `suggested_value` TEXT NULL,
 `data_version` INT NOT NULL DEFAULT 0,
 `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
 KEY `business_matching_results_application_field_idx` (`application_id`, `field_name`),
 CONSTRAINT `business_matching_results_application_fkey` FOREIGN KEY (`application_id`) REFERENCES `business_applications`(`id`) ON DELETE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `business_verification_requests` (
 `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 `application_id` BIGINT UNSIGNED NOT NULL,
 `user_id` BIGINT UNSIGNED NOT NULL,
 `requested_by` BIGINT UNSIGNED NOT NULL,
 `reason` TEXT NOT NULL,
 `instructions` TEXT NULL,
 `status` VARCHAR(30) NOT NULL DEFAULT 'OPEN',
 `due_at` TIMESTAMP(0) NULL,
 `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
 `completed_at` TIMESTAMP(0) NULL,
 KEY `business_verification_requests_application_status_idx` (`application_id`, `status`),
 KEY `business_verification_requests_user_status_idx` (`user_id`, `status`),
 CONSTRAINT `business_verification_requests_application_fkey` FOREIGN KEY (`application_id`) REFERENCES `business_applications`(`id`) ON DELETE CASCADE,
 CONSTRAINT `business_verification_requests_user_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE,
 CONSTRAINT `business_verification_requests_requester_fkey` FOREIGN KEY (`requested_by`) REFERENCES `users`(`id`) ON DELETE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `business_verification_request_items` (
 `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 `request_id` BIGINT UNSIGNED NOT NULL,
 `verification_type` VARCHAR(50) NOT NULL,
 `title` VARCHAR(255) NOT NULL,
 `description` TEXT NULL,
 `is_required` BOOLEAN NOT NULL DEFAULT true,
 `status` VARCHAR(30) NOT NULL DEFAULT 'NOT_STARTED',
 `result_reference` JSON NULL,
 `submitted_at` TIMESTAMP(0) NULL,
 `reviewed_by` BIGINT UNSIGNED NULL,
 `reviewed_at` TIMESTAMP(0) NULL,
 `review_note` TEXT NULL,
 KEY `business_verification_request_items_request_status_idx` (`request_id`, `status`),
 CONSTRAINT `business_verification_request_items_request_fkey` FOREIGN KEY (`request_id`) REFERENCES `business_verification_requests`(`id`) ON DELETE CASCADE,
 CONSTRAINT `business_verification_request_items_reviewer_fkey` FOREIGN KEY (`reviewed_by`) REFERENCES `users`(`id`) ON DELETE SET NULL
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
