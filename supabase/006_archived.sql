-- Archiving a chat in WhatsApp means "I don't want to see this". Lookout respects
-- that: an archived group is kept out of the board, like a muted one.
-- Read from WhatsApp rather than set here, so the sync overwrites it.
alter table groups add column if not exists archived boolean not null default false;

comment on column groups.archived is 'WhatsApp: this chat is archived on the phone';
