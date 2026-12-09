-- Lookout: reply to a WhatsApp group from the dashboard.
-- Run once in the Supabase SQL Editor, after 002_cloud.sql. Safe to run more than once.

-- Replies travel as a command with a payload: { groupId, text }.
alter table connector_commands add column if not exists payload jsonb;

-- Allow the 'reply' action alongside 'sync' and 'relink'.
alter table connector_commands drop constraint if exists connector_commands_action_check;
alter table connector_commands add constraint connector_commands_action_check
  check (action in ('sync', 'relink', 'reply'));
