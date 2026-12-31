-- A captains' store as 0.15.0 wrote it: its own code (291fcf9) opened `store-0.12.0.sql`, set a fresh start, kept a report and a session's checks, then `sqlite3 <store> .dump`.
PRAGMA foreign_keys=OFF;
BEGIN TRANSACTION;
CREATE TABLE chord_store_schema (
			singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
			version INTEGER NOT NULL CHECK (version >= 0)
		) STRICT;
INSERT INTO chord_store_schema VALUES(1,4);
CREATE TABLE chord_meta (
				singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
				last_seq INTEGER NOT NULL,
				next_id INTEGER NOT NULL,
				outbox INTEGER NOT NULL CHECK (outbox IN (0, 1)),
				outbox_floor INTEGER NOT NULL
			) STRICT;
INSERT INTO chord_meta VALUES(1,29,2,0,0);
CREATE TABLE chord_tables (name TEXT PRIMARY KEY, definition TEXT NOT NULL) STRICT, WITHOUT ROWID;
INSERT INTO chord_tables VALUES('edgardo.captains.store:edgardo.captains.access','{"table":"edgardo.captains.store:edgardo.captains.access","version":1,"state":"ready","columns":{"captain":{"type":"str"},"place":{"type":"str"},"crew":{"type":"str"},"session":{"type":"str"},"person":{"type":"str"},"role":{"type":"str"},"had":{"type":"json","version":1,"fingerprint":"a0905f179756ea28"},"at":{"type":"int"},"ended":{"type":"str"},"cleared":{"type":"bool"}},"key":["captain","place"],"fingerprint":"6944f175dae5f710","indexes":{}}');
INSERT INTO chord_tables VALUES('edgardo.captains.store:edgardo.captains.captains','{"table":"edgardo.captains.store:edgardo.captains.captains","version":6,"state":"ready","columns":{"captain":{"type":"str"},"crew":{"type":"str"},"name":{"type":"str"},"purpose":{"type":"str"},"session":{"type":"str"},"files":{"type":"json","version":1,"fingerprint":"d7df4287365469c2"},"greeted":{"type":"bool"},"about":{"type":"str"},"face":{"type":"str","default":""},"crewLimit":{"type":"int","default":4},"spent":{"type":"int","default":0},"unpriced":{"type":"bool","default":false},"decisions":{"type":"str","default":""},"restAfter":{"type":"int","default":0},"resting":{"type":"bool","default":false}},"key":["captain"],"fingerprint":"8f0c030349160bf4","indexes":{"by_crew":["crew"]}}');
INSERT INTO chord_tables VALUES('edgardo.captains.store:edgardo.captains.followed','{"table":"edgardo.captains.store:edgardo.captains.followed","version":1,"state":"ready","columns":{"session":{"type":"str"},"crew":{"type":"str"},"captain":{"type":"str"},"person":{"type":"str"},"at":{"type":"int"},"answeredAt":{"type":"int"},"endedAt":{"type":"int"}},"key":["session"],"fingerprint":"6b4350f75a8c360a","indexes":{}}');
INSERT INTO chord_tables VALUES('edgardo.captains.store:edgardo.captains.goals','{"table":"edgardo.captains.store:edgardo.captains.goals","version":1,"state":"ready","columns":{"crew":{"type":"str"},"goal":{"type":"int"},"call":{"type":"str"},"revision":{"type":"int"},"status":{"type":"str"},"terms":{"type":"json","version":1,"fingerprint":"782f3e1efd646977"},"value":{"type":"json","version":1,"fingerprint":"f751033d9bd9a126"},"done":{"type":"int"},"met":{"type":"bool"},"spent":{"type":"int"},"unpriced":{"type":"bool"},"proposedAt":{"type":"int"},"startedAt":{"type":"int"}},"key":["crew","goal"],"fingerprint":"f9b5cc9caa1d7f85","indexes":{}}');
INSERT INTO chord_tables VALUES('edgardo.captains.store:edgardo.captains.held','{"table":"edgardo.captains.store:edgardo.captains.held","version":2,"state":"ready","columns":{"captain":{"type":"str"},"seq":{"type":"int"},"session":{"type":"str"},"run":{"type":"str"},"name":{"type":"str"},"text":{"type":"str"},"heldAt":{"type":"int"},"before":{"type":"int"},"away":{"type":"bool","default":true},"urgent":{"type":"bool","default":false},"sending":{"type":"bool","default":false},"from":{"type":"str","default":"crew"}},"key":["captain","seq"],"fingerprint":"b7564cdf9a829710","indexes":{}}');
INSERT INTO chord_tables VALUES('edgardo.captains.store:edgardo.captains.proofs','{"table":"edgardo.captains.store:edgardo.captains.proofs","version":1,"state":"ready","columns":{"session":{"type":"str"},"crew":{"type":"str"},"entry":{"type":"int"},"at":{"type":"int"},"passed":{"type":"int"},"failed":{"type":"int"},"unknown":{"type":"int"},"stale":{"type":"int"},"claimed":{"type":"int"},"changed":{"type":"str"}},"key":["session"],"fingerprint":"0aea7d1c0037cfb9","indexes":{"by_crew":["crew","at"]}}');
INSERT INTO chord_tables VALUES('edgardo.captains.store:edgardo.captains.reported','{"table":"edgardo.captains.store:edgardo.captains.reported","version":1,"state":"ready","columns":{"session":{"type":"str"},"run":{"type":"str"},"seq":{"type":"int"}},"key":["session","run"],"fingerprint":"0d118b062dc50a87","indexes":{}}');
INSERT INTO chord_tables VALUES('edgardo.captains.store:edgardo.captains.spendings','{"table":"edgardo.captains.store:edgardo.captains.spendings","version":1,"state":"ready","columns":{"session":{"type":"str"},"crew":{"type":"str"},"spent":{"type":"int"}},"key":["session"],"fingerprint":"d43f75c49f64362f","indexes":{}}');
INSERT INTO chord_tables VALUES('edgardo.captains.store:edgardo.captains.started','{"table":"edgardo.captains.store:edgardo.captains.started","version":1,"state":"ready","columns":{"session":{"type":"str"},"crew":{"type":"str"},"role":{"type":"str"},"startedAt":{"type":"int"}},"key":["session"],"fingerprint":"f422913f9ab3a590","indexes":{}}');
INSERT INTO chord_tables VALUES('edgardo.captains.store:edgardo.captains.steps','{"table":"edgardo.captains.store:edgardo.captains.steps","version":1,"state":"ready","columns":{"crew":{"type":"str"},"seq":{"type":"int"},"goal":{"type":"int"},"call":{"type":"str"},"at":{"type":"int"},"kind":{"type":"str"},"value":{"type":"json","version":1,"fingerprint":"f751033d9bd9a126"},"done":{"type":"json","version":1,"fingerprint":"ecf7b4620a7f30b7"},"note":{"type":"str"},"evidence":{"type":"str"},"met":{"type":"bool"}},"key":["crew","seq"],"fingerprint":"bbc41e5438d64dd5","indexes":{}}');
INSERT INTO chord_tables VALUES('edgardo.captains.store:edgardo.captains.tagged','{"table":"edgardo.captains.store:edgardo.captains.tagged","version":1,"state":"ready","columns":{"chat":{"type":"str"},"tag":{"type":"int"},"captain":{"type":"str"},"person":{"type":"str"},"at":{"type":"int"},"posts":{"type":"int"},"state":{"type":"str"}},"key":["chat","tag","captain"],"fingerprint":"668b25ffd60c6dba","indexes":{"by_captain":["captain"]}}');
INSERT INTO chord_tables VALUES('edgardo.captains.store:edgardo.captains.wishes','{"table":"edgardo.captains.store:edgardo.captains.wishes","version":1,"state":"ready","columns":{"crew":{"type":"str"},"person":{"type":"str"},"access":{"type":"json","version":1,"fingerprint":"3e5ab17101d7f126"},"at":{"type":"int"}},"key":["crew"],"fingerprint":"32f4d74ae78b30af","indexes":{}}');
CREATE TABLE chord_documents (
				id INTEGER PRIMARY KEY,
				owner TEXT NOT NULL,
				namespace TEXT NOT NULL,
				kind TEXT NOT NULL,
				key TEXT NOT NULL,
				history TEXT NOT NULL CHECK (history IN ('none', 'latest', 'rewindable')),
				created_at INTEGER NOT NULL,
				retired_at INTEGER,
				meta TEXT,
				revision INTEGER NOT NULL,
				version INTEGER NOT NULL,
				fingerprint TEXT NOT NULL
			, host TEXT) STRICT;
CREATE TABLE chord_revisions (
				document_id INTEGER NOT NULL,
				seq INTEGER NOT NULL,
				kind TEXT NOT NULL CHECK (kind IN ('base', 'delta')),
				version INTEGER NOT NULL,
				content TEXT NOT NULL,
				PRIMARY KEY (document_id, seq)
			) STRICT, WITHOUT ROWID;
CREATE TABLE chord_outbox (
				seq INTEGER PRIMARY KEY,
				format INTEGER NOT NULL,
				next_id INTEGER NOT NULL,
				writes TEXT NOT NULL
			) STRICT;
CREATE TABLE IF NOT EXISTS "edgardo.captains.store:edgardo.captains.captains" ("captain" TEXT NOT NULL, "crew" TEXT NOT NULL, "name" TEXT NOT NULL, "purpose" TEXT NOT NULL, "session" TEXT NOT NULL, "files" TEXT NOT NULL, "files$v" INTEGER NOT NULL, "greeted" INTEGER NOT NULL CHECK ("greeted" IN (0, 1)), "about" TEXT NOT NULL, "face" TEXT NOT NULL DEFAULT '', "crewLimit" INTEGER NOT NULL DEFAULT 4 CHECK ("crewLimit" BETWEEN -9007199254740991 AND 9007199254740991), "spent" INTEGER NOT NULL DEFAULT 0 CHECK ("spent" BETWEEN -9007199254740991 AND 9007199254740991), "unpriced" INTEGER NOT NULL DEFAULT 0 CHECK ("unpriced" IN (0, 1)), "$v" INTEGER NOT NULL, "decisions" TEXT NOT NULL DEFAULT '', "restAfter" INTEGER NOT NULL DEFAULT 0 CHECK ("restAfter" BETWEEN -9007199254740991 AND 9007199254740991), "resting" INTEGER NOT NULL DEFAULT 0 CHECK ("resting" IN (0, 1)), PRIMARY KEY ("captain")) STRICT, WITHOUT ROWID;
INSERT INTO "edgardo.captains.store:edgardo.captains.captains" VALUES('w1','t1','Web','Look after Web.','s1','{"rules":"d1","crewRules":"d2","plan":"d3"}',1,1,'Web line','drawn:3',9,1250000,1,4,'d4',7200000,0);
INSERT INTO "edgardo.captains.store:edgardo.captains.captains" VALUES('w2','t2','Data','Look after Data.','s2','{"rules":"d1","crewRules":"d2","plan":"d3"}',1,1,'Data line','data:image/png;base64,iVBORw0KGgo=',4,0,0,4,'',0,0);
INSERT INTO "edgardo.captains.store:edgardo.captains.captains" VALUES('w3','t3','Docs','Look after Docs.','','null',1,0,'','',4,0,0,4,'',0,0);
CREATE TABLE IF NOT EXISTS "edgardo.captains.store:edgardo.captains.started" ("session" TEXT NOT NULL, "crew" TEXT NOT NULL, "role" TEXT NOT NULL, "startedAt" INTEGER NOT NULL CHECK ("startedAt" BETWEEN -9007199254740991 AND 9007199254740991), "$v" INTEGER NOT NULL, PRIMARY KEY ("session")) STRICT, WITHOUT ROWID;
INSERT INTO "edgardo.captains.store:edgardo.captains.started" VALUES('s9','t1','verifier',5,1);
CREATE TABLE IF NOT EXISTS "edgardo.captains.store:edgardo.captains.held" ("captain" TEXT NOT NULL, "seq" INTEGER NOT NULL CHECK ("seq" BETWEEN -9007199254740991 AND 9007199254740991), "session" TEXT NOT NULL, "run" TEXT NOT NULL, "name" TEXT NOT NULL, "text" TEXT NOT NULL, "heldAt" INTEGER NOT NULL CHECK ("heldAt" BETWEEN -9007199254740991 AND 9007199254740991), "before" INTEGER NOT NULL CHECK ("before" BETWEEN -9007199254740991 AND 9007199254740991), "away" INTEGER NOT NULL DEFAULT 1 CHECK ("away" IN (0, 1)), "urgent" INTEGER NOT NULL DEFAULT 0 CHECK ("urgent" IN (0, 1)), "sending" INTEGER NOT NULL DEFAULT 0 CHECK ("sending" IN (0, 1)), "from" TEXT NOT NULL DEFAULT 'crew', "$v" INTEGER NOT NULL, PRIMARY KEY ("captain", "seq")) STRICT, WITHOUT ROWID;
INSERT INTO "edgardo.captains.store:edgardo.captains.held" VALUES('w1',1,'s1','goal:t1:1:2','Goal',unistr('[A person approved goal 1, "Fast"]\u000aThey say: Go\u000aThese terms hold, also where they differ from what you proposed:\u000a- Number: from 900 down to 300 ms\u000a- Parts: 4\u000a- Proof of each step: npm run bench\u000a- Crew at work at once, at most: 9\u000a- Budget: $25; once your crew spent it, starts are refused; models without a price don''t count, nor does this chat\u000aStart on it.'),11,0,0,1,0,'goal',2);
INSERT INTO "edgardo.captains.store:edgardo.captains.held" VALUES('w1',2,'s9','8','Helper','Report 8',50,0,0,0,0,'crew',2);
INSERT INTO "edgardo.captains.store:edgardo.captains.held" VALUES('w2',1,'s9','4','Helper','Report 4',14,0,1,0,0,'crew',2);
CREATE TABLE IF NOT EXISTS "edgardo.captains.store:edgardo.captains.reported" ("session" TEXT NOT NULL, "run" TEXT NOT NULL, "seq" INTEGER NOT NULL CHECK ("seq" BETWEEN -9007199254740991 AND 9007199254740991), "$v" INTEGER NOT NULL, PRIMARY KEY ("session", "run")) STRICT, WITHOUT ROWID;
INSERT INTO "edgardo.captains.store:edgardo.captains.reported" VALUES('s9','4',1,1);
INSERT INTO "edgardo.captains.store:edgardo.captains.reported" VALUES('s9','8',2,1);
CREATE TABLE IF NOT EXISTS "edgardo.captains.store:edgardo.captains.goals" ("crew" TEXT NOT NULL, "goal" INTEGER NOT NULL CHECK ("goal" BETWEEN -9007199254740991 AND 9007199254740991), "call" TEXT NOT NULL, "revision" INTEGER NOT NULL CHECK ("revision" BETWEEN -9007199254740991 AND 9007199254740991), "status" TEXT NOT NULL, "terms" TEXT NOT NULL, "terms$v" INTEGER NOT NULL, "value" TEXT NOT NULL, "value$v" INTEGER NOT NULL, "done" INTEGER NOT NULL CHECK ("done" BETWEEN -9007199254740991 AND 9007199254740991), "met" INTEGER NOT NULL CHECK ("met" IN (0, 1)), "spent" INTEGER NOT NULL CHECK ("spent" BETWEEN -9007199254740991 AND 9007199254740991), "unpriced" INTEGER NOT NULL CHECK ("unpriced" IN (0, 1)), "proposedAt" INTEGER NOT NULL CHECK ("proposedAt" BETWEEN -9007199254740991 AND 9007199254740991), "startedAt" INTEGER NOT NULL CHECK ("startedAt" BETWEEN -9007199254740991 AND 9007199254740991), "$v" INTEGER NOT NULL, PRIMARY KEY ("crew", "goal")) STRICT, WITHOUT ROWID;
INSERT INTO "edgardo.captains.store:edgardo.captains.goals" VALUES('t1',1,'p1',2,'active','{"title":"Fast","metric":{"unit":"ms","baseline":900,"target":300,"direction":"down"},"parts":4,"proof":"npm run bench","crew":9,"budget":25}',1,'640',1,2,0,0,1,10,11,1);
INSERT INTO "edgardo.captains.store:edgardo.captains.goals" VALUES('t1',2,'p2',1,'proposed','{"title":"Faster","metric":{"unit":"ms","baseline":900,"target":300,"direction":"down"},"parts":4,"proof":"npm run bench","crew":9,"budget":25}',1,'null',1,0,0,0,0,13,0,1);
CREATE TABLE IF NOT EXISTS "edgardo.captains.store:edgardo.captains.steps" ("crew" TEXT NOT NULL, "seq" INTEGER NOT NULL CHECK ("seq" BETWEEN -9007199254740991 AND 9007199254740991), "goal" INTEGER NOT NULL CHECK ("goal" BETWEEN -9007199254740991 AND 9007199254740991), "call" TEXT NOT NULL, "at" INTEGER NOT NULL CHECK ("at" BETWEEN -9007199254740991 AND 9007199254740991), "kind" TEXT NOT NULL, "value" TEXT NOT NULL, "value$v" INTEGER NOT NULL, "done" TEXT NOT NULL, "done$v" INTEGER NOT NULL, "note" TEXT NOT NULL, "evidence" TEXT NOT NULL, "met" INTEGER NOT NULL CHECK ("met" IN (0, 1)), "$v" INTEGER NOT NULL, PRIMARY KEY ("crew", "seq")) STRICT, WITHOUT ROWID;
INSERT INTO "edgardo.captains.store:edgardo.captains.steps" VALUES('t1',1,1,'',11,'approved','null',1,'null',1,'Go','',0,1);
INSERT INTO "edgardo.captains.store:edgardo.captains.steps" VALUES('t1',2,1,'c1',12,'progress','640',1,'2',1,'Smaller images','bench',0,1);
CREATE TABLE IF NOT EXISTS "edgardo.captains.store:edgardo.captains.spendings" ("session" TEXT NOT NULL, "crew" TEXT NOT NULL, "spent" INTEGER NOT NULL CHECK ("spent" BETWEEN -9007199254740991 AND 9007199254740991), "$v" INTEGER NOT NULL, PRIMARY KEY ("session")) STRICT, WITHOUT ROWID;
INSERT INTO "edgardo.captains.store:edgardo.captains.spendings" VALUES('s9','t1',1250000,1);
CREATE TABLE IF NOT EXISTS "edgardo.captains.store:edgardo.captains.followed" ("session" TEXT NOT NULL, "crew" TEXT NOT NULL, "captain" TEXT NOT NULL, "person" TEXT NOT NULL, "at" INTEGER NOT NULL CHECK ("at" BETWEEN -9007199254740991 AND 9007199254740991), "answeredAt" INTEGER NOT NULL CHECK ("answeredAt" BETWEEN -9007199254740991 AND 9007199254740991), "endedAt" INTEGER NOT NULL CHECK ("endedAt" BETWEEN -9007199254740991 AND 9007199254740991), "$v" INTEGER NOT NULL, PRIMARY KEY ("session")) STRICT, WITHOUT ROWID;
INSERT INTO "edgardo.captains.store:edgardo.captains.followed" VALUES('s20','t1','w1','p1',1000,900,950,1);
CREATE TABLE IF NOT EXISTS "edgardo.captains.store:edgardo.captains.access" ("captain" TEXT NOT NULL, "place" TEXT NOT NULL, "crew" TEXT NOT NULL, "session" TEXT NOT NULL, "person" TEXT NOT NULL, "role" TEXT NOT NULL, "had" TEXT NOT NULL, "had$v" INTEGER NOT NULL, "at" INTEGER NOT NULL CHECK ("at" BETWEEN -9007199254740991 AND 9007199254740991), "ended" TEXT NOT NULL, "cleared" INTEGER NOT NULL CHECK ("cleared" IN (0, 1)), "$v" INTEGER NOT NULL, PRIMARY KEY ("captain", "place")) STRICT, WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS "edgardo.captains.store:edgardo.captains.wishes" ("crew" TEXT NOT NULL, "person" TEXT NOT NULL, "access" TEXT NOT NULL, "access$v" INTEGER NOT NULL, "at" INTEGER NOT NULL CHECK ("at" BETWEEN -9007199254740991 AND 9007199254740991), "$v" INTEGER NOT NULL, PRIMARY KEY ("crew")) STRICT, WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS "edgardo.captains.store:edgardo.captains.tagged" ("chat" TEXT NOT NULL, "tag" INTEGER NOT NULL CHECK ("tag" BETWEEN -9007199254740991 AND 9007199254740991), "captain" TEXT NOT NULL, "person" TEXT NOT NULL, "at" INTEGER NOT NULL CHECK ("at" BETWEEN -9007199254740991 AND 9007199254740991), "posts" INTEGER NOT NULL CHECK ("posts" BETWEEN -9007199254740991 AND 9007199254740991), "state" TEXT NOT NULL, "$v" INTEGER NOT NULL, PRIMARY KEY ("chat", "tag", "captain")) STRICT, WITHOUT ROWID;
INSERT INTO "edgardo.captains.store:edgardo.captains.tagged" VALUES('s30',7,'w1','p1',40,1,'sent',1);
CREATE TABLE IF NOT EXISTS "edgardo.captains.store:edgardo.captains.proofs" ("session" TEXT NOT NULL, "crew" TEXT NOT NULL, "entry" INTEGER NOT NULL CHECK ("entry" BETWEEN -9007199254740991 AND 9007199254740991), "at" INTEGER NOT NULL CHECK ("at" BETWEEN -9007199254740991 AND 9007199254740991), "passed" INTEGER NOT NULL CHECK ("passed" BETWEEN -9007199254740991 AND 9007199254740991), "failed" INTEGER NOT NULL CHECK ("failed" BETWEEN -9007199254740991 AND 9007199254740991), "unknown" INTEGER NOT NULL CHECK ("unknown" BETWEEN -9007199254740991 AND 9007199254740991), "stale" INTEGER NOT NULL CHECK ("stale" BETWEEN -9007199254740991 AND 9007199254740991), "claimed" INTEGER NOT NULL CHECK ("claimed" BETWEEN -9007199254740991 AND 9007199254740991), "changed" TEXT NOT NULL, "$v" INTEGER NOT NULL, PRIMARY KEY ("session")) STRICT, WITHOUT ROWID;
INSERT INTO "edgardo.captains.store:edgardo.captains.proofs" VALUES('s9','t1',8,50,2,0,0,0,0,'yes',1);
CREATE UNIQUE INDEX chord_documents_live ON chord_documents (owner, namespace, kind, key)
				WHERE retired_at IS NULL;
CREATE INDEX chord_documents_address ON chord_documents (owner, namespace, kind, key, created_at);
CREATE INDEX chord_documents_scope ON chord_documents (owner, namespace, id);
CREATE INDEX chord_revisions_bases ON chord_revisions (document_id, seq) WHERE kind = 'base';
CREATE INDEX chord_documents_host ON chord_documents (host) WHERE host IS NOT NULL;
CREATE INDEX "edgardo.captains.store:edgardo.captains.captains:by_crew" ON "edgardo.captains.store:edgardo.captains.captains" ("crew", "captain");
CREATE INDEX "edgardo.captains.store:edgardo.captains.tagged:by_captain" ON "edgardo.captains.store:edgardo.captains.tagged" ("captain", "chat", "tag");
CREATE INDEX "edgardo.captains.store:edgardo.captains.proofs:by_crew" ON "edgardo.captains.store:edgardo.captains.proofs" ("crew", "at", "session");
COMMIT;
