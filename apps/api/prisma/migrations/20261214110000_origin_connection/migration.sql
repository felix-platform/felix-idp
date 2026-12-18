-- AlterTable
ALTER TABLE "aiquis_idp"."CustomerOrganization" ADD COLUMN     "originConnection" BOOLEAN;

-- CreateIndex
CREATE UNIQUE INDEX "CustomerOrganization_originConnection_key" ON "aiquis_idp"."CustomerOrganization"("originConnection");
