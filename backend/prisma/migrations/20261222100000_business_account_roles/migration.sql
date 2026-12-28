CREATE TABLE `business_role_requests` (
    `user_id` BIGINT UNSIGNED NOT NULL,
    `plan` ENUM('basic', 'advanced') NOT NULL,
    `status` ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
    `reason` VARCHAR(1000) NULL,
    `updated_at` TIMESTAMP(0) NOT NULL,
    PRIMARY KEY (`user_id`),
    INDEX `business_role_requests_status_updated_at_idx` (`status`, `updated_at`),
    CONSTRAINT `business_role_requests_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
);

INSERT INTO `business_role_requests` (`user_id`, `plan`, `status`, `updated_at`)
SELECT u.id,
       IF(EXISTS (
           SELECT 1 FROM business_applications a
           WHERE a.applicant_id = u.id AND a.service_plan = 'advanced'
             AND a.status IN ('approved', 'suspended')
       ), 'advanced', 'basic'),
       'approved', CURRENT_TIMESTAMP
FROM users u
WHERE u.role = 'business';
