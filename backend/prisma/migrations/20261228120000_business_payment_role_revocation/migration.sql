ALTER TABLE `business_payments` ADD COLUMN `role_revoked` BOOLEAN NOT NULL DEFAULT false;

UPDATE `business_payments` AS payment
JOIN `business_role_requests` AS request ON request.`user_id` = payment.`user_id`
SET payment.`role_revoked` = true
WHERE request.`status` = 'revoked' AND payment.`status` <> 'paid';
