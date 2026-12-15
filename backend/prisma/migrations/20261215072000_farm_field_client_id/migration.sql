-- AlterTable
ALTER TABLE `Farm` ADD COLUMN `clientId` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `Field` ADD COLUMN `clientId` VARCHAR(191) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `Farm_clientId_key` ON `Farm`(`clientId`);

-- CreateIndex
CREATE UNIQUE INDEX `Field_clientId_key` ON `Field`(`clientId`);

