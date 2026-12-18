BEGIN;
SET LOCAL lock_timeout = '5s';

DROP TABLE "aiquis_idp"."WebhookDelivery", "aiquis_idp"."WebhookEndpoint";

COMMIT;
