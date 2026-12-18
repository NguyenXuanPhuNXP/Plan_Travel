ALTER TABLE `itineraries`
    ADD COLUMN `profile_visibility` ENUM('public', 'private', 'friend') NULL;
