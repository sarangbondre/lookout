// Mapping WhatsApp history into message rows. No WhatsApp login needed.
import { usableHistory, historyRows, textOf, mediaOf } from "./history.mjs";

let failed = 0;
let ran = 0;
const ok = (c, m) => { ran++; console.log(`${c ? "PASS" : "FAIL"} ${m}`); if (!c) failed++; };

const GROUP = "12036300000@g.us";
const groupIds = new Map([[GROUP, "group-uuid-1"]]);
const teamPhones = new Set(["919800000001"]);

const msg = (over = {}) => ({
  key: { remoteJid: GROUP, id: "M1", participant: "919899999999@s.whatsapp.net", fromMe: false, ...over.key },
  message: { conversation: "hello" },
  messageTimestamp: 1765000000,
  pushName: "Rahul",
  ...over,
});

// --- what counts as usable ---
ok(usableHistory([msg()]).length === 1, "a plain group text message is kept");
ok(usableHistory([msg({ key: { remoteJid: "919890000000@s.whatsapp.net", id: "M1" } })]).length === 0, "a direct chat is skipped");
ok(usableHistory([msg({ message: {} })]).length === 0, "a message with no readable text is skipped");
ok(usableHistory([msg({ key: { remoteJid: GROUP, id: undefined } })]).length === 0, "a message with no id is skipped");
ok(usableHistory([msg({ messageTimestamp: 0 })]).length === 0, "a message with no timestamp is skipped");
ok(usableHistory(undefined).length === 0, "an undefined batch is not a crash");

// --- text extraction ---
ok(textOf({ message: { extendedTextMessage: { text: "quoted reply" } } }) === "quoted reply", "extended text is read");
ok(textOf({ message: { imageMessage: { caption: "see this" } } }) === "see this", "an image caption is read");
ok(textOf({ message: { imageMessage: {} } }) === "[image]", "an image with no caption is marked");
ok(textOf({ message: { audioMessage: {} } }) === "[voice note]", "a voice note is marked");

// --- row mapping ---
const [row] = historyRows(usableHistory([msg()]), { groupIds, teamPhones });
ok(row.group_id === "group-uuid-1", "the row points at the right group");
ok(row.wa_message_id === "M1", "the whatsapp message id is carried over");
ok(row.body === "hello", "the body is carried over");
ok(row.sender_phone === "919899999999", "the sender phone is digits only");
ok(row.sent_at === new Date(1765000000 * 1000).toISOString(), "the timestamp becomes an ISO date");
ok(row.is_team === false, "someone outside the team is not a team message");

const [mine] = historyRows(usableHistory([msg({ key: { remoteJid: GROUP, id: "M2", fromMe: true } })]), { groupIds, teamPhones });
ok(mine.is_team === true, "a message from the linked phone counts as the team");

const [mate] = historyRows(
  usableHistory([msg({ key: { remoteJid: GROUP, id: "M3", participant: "919800000001@s.whatsapp.net" } })]),
  { groupIds, teamPhones },
);
ok(mate.is_team === true, "a message from someone in team_members counts as the team");

// --- safety rails ---
const dupes = historyRows(usableHistory([msg(), msg()]), { groupIds, teamPhones });
ok(dupes.length === 1, "the same message id appears only once in a batch");

const unknown = historyRows(usableHistory([msg({ key: { remoteJid: "99999@g.us", id: "M9" } })]), { groupIds, teamPhones });
ok(unknown.length === 0, "a message for an unknown group is left out");

ok(historyRows(usableHistory([msg()]), { groupIds }).length === 1, "teamPhones is optional");


// ---- media descriptors: enough to fetch the file later, never the file ----
const KEY = Buffer.from("0123456789abcdef0123456789abcdef", "utf8");
const img = (over = {}) => ({
  message: { imageMessage: { mediaKey: KEY, directPath: "/v/t62.7118-24/abc", mimetype: "image/jpeg", fileLength: 51234, ...over } },
});

ok(mediaOf(img())?.type === "image", "an image is recognised");
ok(mediaOf(img())?.mimetype === "image/jpeg", "the mime type is carried over");
ok(mediaOf(img())?.fileLength === 51234, "the file size is carried over");
ok(mediaOf(img())?.mediaKey === KEY.toString("base64"), "the media key is base64 for JSON");
ok(mediaOf(img())?.directPath === "/v/t62.7118-24/abc", "the direct path is carried over");
ok(mediaOf({ message: { conversation: "hi" } }) === null, "a plain text message has no media");
ok(mediaOf({}) === null, "an empty message is not a crash");
ok(mediaOf(undefined) === null, "a missing message is not a crash");
ok(mediaOf(img({ mediaKey: undefined })) === null, "without a media key there is nothing to fetch");
ok(mediaOf(img({ directPath: undefined, url: undefined })) === null, "without a path there is nothing to fetch");
ok(mediaOf(img({ directPath: undefined, url: "https://mmg.whatsapp.net/x" }))?.url === "https://mmg.whatsapp.net/x",
   "a url alone is enough to fetch");
ok(mediaOf({ message: { documentMessage: { mediaKey: KEY, directPath: "/d", fileName: "invoice.pdf" } } })?.fileName === "invoice.pdf",
   "a document keeps its file name");
ok(mediaOf({ message: { audioMessage: { mediaKey: KEY, directPath: "/a" } } })?.type === "audio", "a voice note is audio");
ok(mediaOf({ message: { videoMessage: { mediaKey: KEY, directPath: "/v" } } })?.type === "video", "a video is video");
ok(mediaOf({ message: { stickerMessage: { mediaKey: KEY, directPath: "/s" } } })?.type === "sticker", "a sticker is a sticker");
ok(JSON.parse(JSON.stringify(mediaOf(img()))).mediaKey === KEY.toString("base64"),
   "the descriptor survives a round trip through JSON");
ok(!JSON.stringify(mediaOf(img())).includes("data:"), "no file contents are in the descriptor");

console.log(failed ? `history: ${failed} failed` : `history: all ${ran} tests passed`);
process.exit(failed ? 1 : 0);
