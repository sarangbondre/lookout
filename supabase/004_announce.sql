-- Announcement groups: WhatsApp lets only admins write in them. Lookout offered a
-- Reply box for these anyway, and the send would be refused by WhatsApp.
-- Both columns are facts read from WhatsApp, not settings — the group sync overwrites
-- them, unlike kind / owner / sla_minutes / muted, which belong to the user.
alter table groups add column if not exists announce boolean not null default false;
alter table groups add column if not exists can_send boolean not null default true;

comment on column groups.announce is 'WhatsApp: only admins may post in this group';
comment on column groups.can_send is 'whether the linked number may post here (false = announce group and not an admin)';
