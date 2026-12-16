-- AlterTable
ALTER TABLE `User` ADD COLUMN `resetCodeExpiresAt` DATETIME(3) NULL,
    ADD COLUMN `resetCodeHash` VARCHAR(191) NULL;
