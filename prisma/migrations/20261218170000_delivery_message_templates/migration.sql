-- Admin-editable standard delivery wording (null = use the built-in defaults).
ALTER TABLE "platform_settings" ADD COLUMN IF NOT EXISTS "delivery_message_templates" JSONB;
