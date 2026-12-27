// Which projects are one, and the person's word before every rule.
import assert from "node:assert/strict";
import { it } from "node:test";
import { apart, join, type Member, type Said, together } from "../joining.ts";
import { readRepo, repoIn, repoOf } from "../repo.ts";

const at = (id: string, name: string, machine: string | null, repo?: string): Member => ({ id, name, machine, repo });
const ids = (members: Member[], said: Said[] = []) =>
	join(members, said).map((group) => group.map(({ id }) => id).join());

it("joins the same remote and the same name across machines", () => {
	assert.deepEqual(
		ids([at("a", "shop", null, "h/shop"), at("b", "webshop", "vps", "h/shop"), at("c", "docs", "vps")]),
		["c", "a,b"],
	);
	assert.deepEqual(ids([at("a", "Shop", null), at("b", "shop ", "vps", "h/shop")]), ["a,b"]);
});

it("keeps apart what may be two: other remotes, other names in one Pi, and what fits several", () => {
	assert.deepEqual(ids([at("a", "shop", null, "h/one"), at("b", "shop", "vps", "h/two")]), ["a", "b"]);
	assert.deepEqual(ids([at("a", "one", null, "h/r"), at("b", "two", null, "h/r")]), ["a", "b"]);
	assert.deepEqual(ids([at("a", "one", null, "h/r"), at("b", "two", null, "h/r"), at("c", "two", "vps", "h/r")]), [
		"a",
		"b,c",
	]);
	assert.deepEqual(ids([at("a", "one", null, "h/r"), at("b", "two", null, "h/r"), at("c", "x", "vps", "h/r")]), [
		"a",
		"b",
		"c",
	]);
	assert.deepEqual(ids([at("a", "shop", null, "h/one"), at("b", "shop", "vps", "h/two"), at("c", "shop", "mac")]), [
		"a",
		"b",
		"c",
	]);
});

it("does what the person said, and takes it back", () => {
	const all = [at("a", "shop", null, "h/r"), at("b", "shop", "vps", "h/r"), at("c", "docs", "vps")];
	const alone = apart([], "b");
	assert.deepEqual(ids(all, alone), ["c", "a", "b"]);
	assert.deepEqual(ids(all, together(alone, ["a", "b"])), ["c", "a,b"]);
	const three = together([], ["a", "b", "c"]);
	assert.deepEqual(ids(all, three), ["a,b,c"]);
	// One that comes later still finds its remote there.
	assert.deepEqual(ids([...all, at("d", "shop", "mac", "h/r")], three), ["a,b,c,d"]);
	assert.deepEqual(ids(all, apart(three, "c")), ["c", "a,b"]);
});

it("reads one repository however its address is written, and never a password", () => {
	for (const url of [
		"git@example.com:Ana/Shop.git",
		"https://example.com/ana/shop",
		"https://ana:secret@example.com/ana/shop.git/",
		"ssh://git@example.com:22/ana/shop.git",
	])
		assert.equal(repoOf(url), "example.com/ana/shop", url);
	for (const url of ["/srv/git/shop.git", "../shop", "file:///srv/shop", ""])
		assert.equal(repoOf(url), undefined, url);
	const config =
		'[core]\n\tbare = false\n[remote "fork"]\n\turl = https://h.io/b/s\n[remote "origin"]\n\turl = git@h.io:a/s.git\n';
	assert.equal(repoIn(config), "h.io/a/s");
	assert.equal(repoIn('[remote "a"]\n url = x.io:a/b\n[remote "b"]\n url = x.io:c/d'), undefined);
});

it("finds a worktree's repository", async () => {
	const files: Record<string, string> = {
		"/w/.git": "gitdir: /r/.git/worktrees/w\n",
		"/r/.git/worktrees/w/commondir": "../..\n",
		"/r/.git/worktrees/w/../../config": '[remote "origin"]\n url = git@h.io:a/s.git',
	};
	assert.equal(await readRepo("/w", async (path) => files[path]), "h.io/a/s");
	assert.equal(await readRepo("/none", async () => undefined), undefined);
});
