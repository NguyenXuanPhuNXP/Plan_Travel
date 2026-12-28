ALTER TABLE `business_role_requests`
    MODIFY `status` ENUM('pending', 'approved', 'rejected', 'cancelled', 'revoked') NOT NULL DEFAULT 'pending';
