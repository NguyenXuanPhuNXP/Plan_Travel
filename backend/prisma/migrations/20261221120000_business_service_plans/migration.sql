ALTER TABLE `businesses`
    ADD COLUMN `service_plan` ENUM('basic', 'advanced') NOT NULL DEFAULT 'basic';

ALTER TABLE `business_applications`
    ADD COLUMN `service_plan` ENUM('basic', 'advanced') NULL;

UPDATE `business_applications`
SET `service_plan` = 'basic'
WHERE `kind` IN ('new', 'tax_code', 'location_info');
