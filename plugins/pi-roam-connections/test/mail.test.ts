// What a person sees of a mail: all of it, or it can't be sent.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mailIn, mailOfDraft, textOf } from "../plugins/connections/mail.ts";

const ME = "me@example.com";
const MAIL = { to: ["a@example.com"], subject: "Hi", body: "Hello\n\nyou 👩‍💻" };

describe("a mail from its arguments", () => {
	it("says everything that goes out", () => {
		const attachments = [{ filename: "list.txt", mimeType: "text/plain", content: "YQ==" }];
		assert.deepEqual(mailIn({ ...MAIL, bcc: ["b@example.com"], attachments, replyThreadId: "t1" }, ME), {
			from: ME,
			to: ["a@example.com"],
			cc: [],
			bcc: ["b@example.com"],
			subject: "Hi",
			text: MAIL.body,
			attachments: ["list.txt"],
			reply: true,
		});
		assert.deepEqual(mailIn({ draftId: "d1" }, ME), { draftId: "d1" });
	});
	it("refuses what a person wouldn't see, or see as something else", () => {
		const file = { filename: "a.txt", mimeType: "text/plain", content: "YQ==" };
		const wrong: Record<string, unknown>[] = [
			{ htmlBody: "<b>more</b>" },
			{ includeSignature: true },
			{ replyToMessageId: "m1" },
			{ draftId: "d1" },
			{ somethingNew: "x" },
			{ to: [] },
			{ to: "a@example.com" },
			{ to: ["a@example.com, b@example.com"] },
			{ to: ["a@example.com\u200b"] },
			{ cc: ["Boss <b@example.com>"] },
			{ subject: "Hi\nBcc: b@example.com" },
			{ subject: "a\u202eb" },
			{ body: `x${String.fromCodePoint(0xe0041)}` },
			{ body: "x".repeat(20_001) },
			{ body: { text: "x" } },
			{ attachments: [{ ...file, filename: undefined }] },
			{ attachments: [{ ...file, inline: true }] },
			{ attachments: [{ ...file, content: "not base64!" }] },
		];
		for (const change of wrong)
			assert.throws(
				() => mailIn({ ...MAIL, ...change }, ME),
				/Nothing was sent/,
				JSON.stringify(change).slice(0, 80),
			);
	});
});

describe("a draft's mail", () => {
	const draft = { id: "d1", messageId: "m1", threadId: "m1", subject: "Hi", toRecipients: ["a@example.com"] };
	it("has its formatted text whole, its links' addresses and its attachments", () => {
		const htmlBody =
			'<div dir="ltr">Hello &amp; <b>welcome</b><div><br></div><div style="color:rgb(0,0,0);font-size:1px">small <a href="https://x.example/?q=1">here</a></div></div>';
		const mail = mailOfDraft(
			{ ...draft, htmlBody, plaintextBody: "Hello & *welcome*\n\nsmall here <https://x.example/?q=1>" },
			{ id: "m1", attachments: [{ filename: "a.pdf" }] },
			ME,
		);
		assert.equal(mail.text, "Hello & welcome\n\nsmall here <https://x.example/?q=1>");
		assert.deepEqual([mail.plain, mail.attachments, mail.from, mail.draft], [undefined, ["a.pdf"], ME, "m1"]);
	});
	it("shows a plain version that says something else", () => {
		const mail = mailOfDraft({ ...draft, htmlBody: "<p>Hello</p>", plaintextBody: "The secret" }, { id: "m1" }, ME);
		assert.deepEqual([mail.text, mail.plain], ["Hello", "The secret"]);
	});
	it("is refused when Pi can't tell all of it", () => {
		assert.throws(() => mailOfDraft(draft, { id: "m2" }, ME), /whole/);
		assert.throws(() => mailOfDraft(draft, { id: "m1", attachmentIds: ["x"] }, ME), /attached/);
		assert.throws(
			() => mailOfDraft({ ...draft, htmlBody: '<img src="https://x.example/s">' }, { id: "m1" }, ME),
			/Gmail/,
		);
		for (const html of [
			"a<!-- hidden -->",
			"<style>a</style>",
			'<div title="hidden">a</div>',
			'<div class="secret">a</div>',
			'<div style="background:url(https://x.example)">a</div>',
			'<div style="font-family:secret">a</div>',
			'<a href="javascript:x">a</a>',
			'<a href="https://x.example">a',
			"a < b",
			"&unknown;",
			'<div data-x="a>b">',
		])
			assert.equal(textOf(html), undefined, html);
	});
});
