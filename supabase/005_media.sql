-- Enough to fetch a picture or file from WhatsApp later, and nothing more:
-- the keys and path WhatsApp needs, never the bytes. Media is downloaded only
-- when someone clicks it, and goes straight to their own machine.
alter table messages add column if not exists media jsonb;

comment on column messages.media is
  'WhatsApp media descriptor (type, mimetype, fileName, fileLength, mediaKey, directPath, url). No file contents.';
