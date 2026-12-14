-- The Sentry triage starter was seeded with a flow trigger type of "webhook".
-- Webhook deliveries are always available through a template's inbound hook;
-- the declared flow trigger only selects manual/schedule behavior, so the
-- stored value made the template un-openable (editorPayload rejects unknown
-- trigger types). KEEP IN SYNC with lib/db/templateSeeder.ts and
-- docs/flow-templates/sentry-triage.yaml.

UPDATE flow_templates
SET trigger = jsonb_set(trigger, '{type}', '"manual"'), updated_at = now()
WHERE id = 'tpl_sentry_triage'
  AND trigger->>'type' = 'webhook';
