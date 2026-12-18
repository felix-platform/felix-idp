BEGIN;
SET LOCAL lock_timeout = '5s';

DROP TABLE "felix_idp"."WebhookDelivery", "felix_idp"."WebhookEndpoint";

COMMIT;
