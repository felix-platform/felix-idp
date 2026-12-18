-- AlterTable
ALTER TABLE "felix_idp"."CustomerOrganization" ADD COLUMN     "originConnection" BOOLEAN;

-- CreateIndex
CREATE UNIQUE INDEX "CustomerOrganization_originConnection_key" ON "felix_idp"."CustomerOrganization"("originConnection");
