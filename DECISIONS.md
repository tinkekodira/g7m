# Architecture decision log

One entry per non-obvious technical decision: what was chosen, what was
rejected, and why. Newest at the bottom. Entries are append-only — if a decision
is reversed, add a new entry that supersedes the old one rather than editing
history.

The spec lives in [`CLAUDE_CODE_BRIEF.md`](./CLAUDE_CODE_BRIEF.md). This file
records the calls the brief left open, or where reality pushed back.

---

## ADR-0001 — pnpm workspaces, no build orchestrator

**Chosen:** pnpm workspaces with plain `pnpm -r` scripts.

**Rejected:** Turborepo, Nx.

**Why:** Seven packages, one real application, one developer. A build
orchestrator earns its keep on cache reuse across dozens of packages and long
CI matrices; here it would add a config surface and a daemon to debug in
exchange for saving a few seconds. `pnpm -r --parallel typecheck` is enough.
Revisit if CI passes three minutes.

---

## ADR-0002 — Supabase project in the EU region

**Chosen:** EU region (specified in the brief).

**Why:** The developer and the initial users are in the EU. Keeping personal
data — training history is health-adjacent — inside the EU avoids a transfer
basis being needed under GDPR, and makes the §14 data-export and deletion
obligations straightforward. Recorded here because it is a decision that becomes
extremely expensive to change once there is user data.

---

## ADR-0003 — TypeScript strictness beyond `strict: true`

**Chosen:** `strict` plus `noUncheckedIndexedAccess`,
`exactOptionalPropertyTypes`, `noImplicitOverride`,
`noFallthroughCasesInSwitch`, `noUnusedLocals`, `noUnusedParameters`,
`verbatimModuleSyntax`. `@typescript-eslint/no-explicit-any` is an error, along
with the whole `no-unsafe-*` family.

**Rejected:** plain `strict: true`.

**Why:** The two flags that cost the most friction are the two that pay the
most here.

- `noUncheckedIndexedAccess` makes `array[i]` yield `T | undefined`. The
  generator (§8) is almost entirely array indexing over exercise pools, and a
  silent `undefined` there produces a workout with a hole in it rather than a
  crash.
- `exactOptionalPropertyTypes` stops `{ rpe: undefined }` being assignable to
  `{ rpe?: number }`. The database distinguishes "no RPE recorded" from "RPE
  column absent", and so should the types.

If a flag turns out to cost more than it returns, remove it in a `chore/` PR
with a note here — not silently in the middle of a feature branch.

---

## ADR-0004 — Git hooks without husky or lint-staged

**Chosen:** A plain POSIX `sh` script in `.githooks/`, activated by
`git config core.hooksPath .githooks`, which the root `prepare` script runs on
every `pnpm install`.

**Rejected:** husky + lint-staged.

**Why:** The brief calls every package a maintenance liability (§0.3). Two
packages, a `.husky/` directory and a lint-staged config block is a lot of
apparatus for "run one script before commit". `core.hooksPath` is a native Git
feature that does the same thing with no dependency and no install step beyond
the `prepare` script.

Git LFS installs its own `pre-push`, `post-checkout`, `post-commit` and
`post-merge` hooks into the same directory and the two coexist — verified.

**Consequence:** hooks are skippable with `--no-verify`, which is exactly why
the same scan also runs in CI (`.github/workflows/ci.yml`), where it cannot be
skipped.

---

## ADR-0005 — No LICENSE file

> **Superseded by [ADR-0019](#adr-0019--the-repository-is-public-with-a-source-available-licence).**
> The premise below — that the repository stays private — no longer holds.

**Chosen:** No `LICENSE` file. The repository is private.

**Rejected:** MIT; an explicit proprietary licence file.

**Why:** With no licence, default copyright applies: all rights reserved, no
permission granted to anyone. That is the correct posture for something that may
become commercial. MIT was rejected because it is irreversible on a public
repository — every commit made under it stays licensed under it forever, even
after the file is deleted.

**Consequence:** the repository must stay private. If it is ever made public,
that decision needs its own ADR and a licence chosen deliberately.

---

## ADR-0006 — One Vitest config at the root, not one per package

**Chosen:** A single `vitest.config.ts` at the repository root, collecting
tests from every package.

**Rejected:** Per-package Vitest configs with a workspace file.

**Why:** One runner, one coverage report, one place to change the gate. Per-
package configs mean the coverage threshold for `packages/core` lives somewhere
different from the threshold for everything else, and drift is invisible.

The §4.5 gate is expressed as `coverage.include: ['packages/core/src/**/*.ts']`
with 90% thresholds on lines, functions, branches and statements. Other packages
run their tests but do not gate on coverage — Playwright covers the UI later.

**Consequence:** packages resolve `vitest` from the root `node_modules` rather
than declaring it themselves. Acceptable because there is exactly one runner by
design; if that ever stops being true, this ADR is what to revisit.

---

## ADR-0007 — Inter, and only Inter

**Chosen:** Inter, with a system-font fallback stack.

**Rejected:** Geist (the brief offered either); any pairing of a display face
with a UI face.

**Why:** Inter's numerals are the deciding factor. `font-variant-numeric:
tabular-nums` is a functional requirement in this app — set columns in the
logger have to align vertically or the screen looks broken — and Inter's
tabular figures are unusually well drawn, with a slashed zero and a
one that does not collapse at 12px. Geist is a fine face; this is a coin flip
decided on numerals.

The `.numeric` utility in `tokens.css` applies `tabular-nums` and is mandatory
on every weight, rep count, timer and volume total.

> **Open:** the font file is not yet bundled. The stack currently falls through
> to the system UI font, which renders correctly but is not Inter. Self-hosting
> it (rather than Google Fonts) is needed before Phase 4, because the logger has
> to render correctly offline in a basement.

---

## ADR-0008 — `--text-on-accent`, and two contrast findings

**Chosen:** Add one token, `--text-on-accent: #1f1e1d`, used as the foreground
of filled `accent` and `danger` buttons. The §10 palette is otherwise unchanged.

**Why:** §10 asks for contrast to be verified rather than assumed, so it is
verified in `packages/ui/src/tokens.test.ts` as an executable check. The
measured ratios:

| Pair | Ratio | Verdict |
| --- | --- | --- |
| `--text-primary` on `--bg-surface` | 14.39:1 | AAA |
| `--text-secondary` on `--bg-surface` | 8.31:1 | AAA — clears the brief's requirement comfortably |
| `--text-primary` on `--accent` | **2.96:1** | **Fails AA large.** The reason `--text-on-accent` exists |
| `--text-on-accent` on `--accent` | 5.33:1 | AA body |
| `--text-muted` on `--bg-elevated` | 4.52:1 | AA body — worst of the four surfaces |
| `--text-primary` on `--danger` | 5.68:1 | AA body |

Light text on the accent orange fails badly enough that the primary button — the
most-pressed control in the app — would have been unreadable for a meaningful
number of users. Dark ink on the same orange reaches 5.33:1. This changes which
token the Button reaches for, not the palette itself.

**Two tokens were retuned, with the owner's approval, so every text pairing in
the app now clears AA body:**

1. **`--text-muted`: `#8a8880` → `#99978f`.** The original was 4.27:1 on
   `--bg-surface` — fine for large text, short of AA for body copy. `#949289`
   was the obvious bump and reaches 4.86:1 there, but it still fails on
   `--bg-elevated` at 4.24:1 — and `--bg-elevated` is what sheets and modals are
   made of, which is exactly where secondary labels live. `#99978f` is the
   smallest step that clears AA body on **all four** surfaces (worst case 4.52:1
   on `--bg-elevated`) while staying visibly dimmer than `--text-secondary`, so
   the three text tiers do not collapse into one grey. A test asserts both
   properties.
2. **`--danger`: `#c4614c` → `#a34734`.** The original reached only 4.09:1 with
   its best available foreground. The darker red is 5.68:1 with
   `--text-primary`, which also restores the conventional white-on-red
   destructive button instead of the dark ink it briefly used.

**Why the two filled variants take opposite foregrounds.** `Button` uses
`--text-on-accent` (dark) on `accent` and `--text-primary` (light) on `danger`.
That reads as an inconsistency until you check the numbers: `--accent` is a
light orange and `--danger` is a dark red, so each needs the ink the other
cannot use. A test pins that relationship so nobody "fixes" it later.

---

## ADR-0009 — The anatomy asset is fetched, never committed

**Chosen:** `packages/anatomy/assets/licensed/` is gitignored. A licensed GLB is
pulled at build time from private storage by a fetch script, and loaded through
the `AnatomyModelSource` adapter (§6) so the viewer never names a specific file.

**Rejected:** committing the model and relying on the repository staying private.

> **Amended by [ADR-0019](#adr-0019--the-repository-is-public-with-a-source-available-licence).**
> The repository is public, so this is no longer a precaution against a
> hypothetical future — it is the only thing standing between us and a
> licence violation. The fetch script is a hard Phase 5 requirement, and a
> pre-commit guard now refuses the directory even under `git add -f`.

**Why:** Git history is permanent and permission is not. "The repository is
private" is a policy, not a mechanism — a single day of it being public, or one
collaborator with a clone, redistributes a commercially licensed asset in
violation of its terms. Keeping the binary out of history entirely means that
mistake cannot be made.

Git LFS is configured (`.gitattributes`) for `*.glb`, `*.gltf`, `*.ktx2`,
`*.hdr`, `*.bin` and video, set up in Phase 0 before any binary exists, because
retrofitting LFS rewrites history.

**Still open (§6):** Z-Anatomy is CC-BY-SA, and share-alike inside a commercial
product is legally murky. Treat it as development-only and budget for a
commercial licence before any public release.

---

## ADR-0010 — A real Content Security Policy in the Tauri shell

**Chosen:** An explicit CSP in `apps/desktop/src-tauri/tauri.conf.json` allowing
`self`, Tauri IPC, Supabase, PowerSync and `youtube-nocookie.com` frames.

**Rejected:** `"csp": null`, which is what `tauri init` generates and which
disables CSP entirely.

**Why:** The desktop shell is the only one of the five targets that enforces a
CSP, so it is the only place a mistake is catchable at all. Starting permissive
and tightening later never happens.

**Consequence — read this before debugging a blank panel:** a CSP-blocked
request fails *silently* in a WebView. When a new external host appears
(Supabase Storage for hosted video, an analytics endpoint, a font CDN), it must
be added here or it will simply not load, with no error the user can see.

---

## ADR-0011 — Tailwind v4, CSS-first tokens

**Chosen:** Tailwind v4 with `@theme inline` in
`packages/ui/src/tokens.css`. No `tailwind.config.js`.

**Why:** The brief asks for "Tailwind with a custom token layer", which is
precisely what v4's `@theme` is. Raw tokens keep the brief's own names
(`--bg-surface`, `--muscle-heat-3`) and are the source of truth; `@theme inline`
maps them into Tailwind's namespaces so `bg-surface` and `text-secondary`
resolve to `var(--token)` rather than to a baked-in hex. That indirection is
what makes the deferred light theme a CSS override rather than a rebuild.

Two consequences worth knowing:

- Utilities used only inside `packages/ui` or `packages/anatomy` must be
  registered with `@source` in `apps/web/src/styles.css`, or Tailwind tree-shakes
  them out of the app build — it only scans the app's own tree by default.
- `packages/ui/src/tokens.ts` duplicates the palette as TypeScript values
  because three.js materials cannot read a CSS custom property. A test parses
  `tokens.css` and fails if the two ever drift.

---

## ADR-0012 — Workspace packages resolve to source, not to built output

**Chosen:** Each package's `exports` field points at `./src/index.ts`. No build
step, no `dist/`, no `tsc --build` project references between packages.

**Rejected:** Building each package to `dist/` and consuming the output.

**Why:** Nothing here is published. Vite transpiles TypeScript across package
boundaries without complaint, `tsc --noEmit` typechecks each package against the
others' sources, and Vitest imports them directly. Adding a build step would
mean a stale-`dist` failure mode for zero benefit.

**Consequence:** if a package is ever published to a registry, it needs a real
build and this ADR is superseded.

---

## ADR-0013 — React Router and Zustand deferred

**Chosen:** Neither is installed yet, despite both being in the locked stack.

**Why:** §0.3 — ask before adding a dependency, every package is a maintenance
liability. Phase 0 has one screen and no client state worth a store. They go in
when the first route and the first piece of cross-screen UI state actually
exist, which is Phase 3.

**Note for whoever adds the router:** verify it in the Capacitor and Tauri
shells, not only in a browser tab. Embedded WebViews serve from custom schemes
(`capacitor://localhost`, `tauri://localhost`), and `BrowserRouter` history
handling is the classic thing that works in Chrome and then does not work in a
WKWebView. `HashRouter` is the boring fallback; there is no SEO cost here.

---

## ADR-0014 — The PowerSync iOS spike is split, and half of it is deferred

**Chosen:** The §3 spike is split in two. The half that can run on the
developer's Windows machine runs now, on `spike/powersync-ios`. The half that
needs a physical iPhone is written up as a runnable checklist and blocks
**Phase 2**, not Phase 0 or Phase 1.

**Rejected:** Halting all work until a Mac is available; abandoning PowerSync
pre-emptively for `@capacitor-community/sqlite`.

**Why:** The development machine is Windows 11. Building for iOS requires macOS
and Xcode, so the spike as written in §11 — "prove PowerSync can open, write to
and persist a SQLite database inside a real Capacitor iOS build on a physical
device" — is not executable here at all.

Halting was rejected because nothing in Phase 0 (tooling, tokens, CI) or Phase 1
(Postgres schema, RLS, seed data) depends on the answer. The schema is the same
whether it syncs through PowerSync or a hand-rolled queue. Abandoning PowerSync
pre-emptively was rejected because it trades a *possible* problem for a
*certain* pile of sync code we would own forever.

**What this costs if the spike fails:** Phase 2 is rewritten around
`@capacitor-community/sqlite` with a hand-rolled sync queue. Phases 0 and 1 are
unaffected. That is the risk being accepted, stated plainly.

**The gate:** do not start Phase 2 until the iOS half has actually been run on
hardware. See `docs/spikes/powersync-ios.md`.

---

## ADR-0015 — A single-rep set is its own one-rep max

**Chosen:** `estimateOneRepMax(w, 1)` returns `w` exactly, bypassing Epley.

**Rejected:** Applying Epley uniformly for all rep counts in range.

**Why:** Epley at one rep gives `w × (1 + 1/30)`, inflating a genuine single by
3.3%. A lifter who actually hits 100 kg for one would be shown 103.33 kg and
credited with a personal record they did not achieve. PRs are the emotional core
of the app (§9); awarding a fake one corrodes trust in every other number on the
screen.

The formula name is stored alongside every estimate (§5), so if the formula
changes later, historical values stay interpretable instead of becoming mystery
numbers.

---

## ADR-0016 — The PowerSync fallback is not what the brief assumed

**Supersedes the fallback described in
[ADR-0014](#adr-0014--the-powersync-ios-spike-is-split-and-half-of-it-is-deferred).**

**Finding:** `@powersync/web` does not hard-depend on OPFS. It ships four
virtual filesystems, and one of them — `IDBBatchAtomicVFS` — is backed by
IndexedDB and touches OPFS not at all.

**Why this matters:** the brief treats §3's risk as binary. Either OPFS works
inside a WKWebView, or we abandon PowerSync for `@capacitor-community/sqlite`
plus a hand-rolled sync queue. That is not the shape of the problem. The real
decision tree has three outcomes:

1. An OPFS backend works on iOS → ship it.
2. Every OPFS backend fails but `IDBBatchAtomicVFS` works → **still PowerSync**,
   with one different config line on iOS. Slower, but sync rules, conflict
   handling and the whole client stay. This is a far better worst case than the
   brief anticipated.
3. Nothing works → only then the hand-rolled queue.

The spike harness on `spike/powersync-ios` therefore probes all four backends
independently, each in its own database file so a corrupt database from one
cannot mask another passing.

**Verified in Chromium** (Playwright, headless): all four backends open, write
1,000 rows and persist across a reload. This validates the harness, not iOS —
OPFS in Chromium was never in doubt. Full numbers in
[`docs/spikes/powersync-ios.md`](./docs/spikes/powersync-ios.md).

**Two things that will matter in Phase 2 regardless of which backend wins:**

- No `SharedArrayBuffer` and no cross-origin isolation was needed. Good news:
  setting COOP/COEP headers inside a Capacitor WebView is awkward, and it turns
  out we do not have to.
- `navigator.storage.persisted()` returns `false` — the local database is
  **evictable**. On iOS, Safari clears unused origin storage after roughly seven
  days of no use. A user coming back from a two-week holiday could open the app
  to an empty local database. Whatever the VFS answer is, Phase 2 has to call
  `navigator.storage.persist()` and design for the case where it is refused.
  That is a real requirement the brief does not mention.

---

## ADR-0017 — Answers to the brief's §12 open questions

Decided with the owner at the Phase 0 → Phase 1 boundary, while migrations are
still cheap. Recorded before implementation so Phase 1 has a spec rather than a
memory.

### §12.1 — Offline conflict resolution

**Chosen:** Row-level last-write-wins for `profiles`, `routines`,
`routine_exercises`, `workout_sessions` and `session_exercises`.
**`session_sets` are treated as append-mostly and effectively conflict-free.**

**Rejected:** field-level merge everywhere (needs per-column timestamps on every
user table and real merge logic in `packages/db` — more Phase 2 surface than the
problem justifies); plain last-write-wins on everything including sets.

**Why the exception for sets:** a completed set is a *fact that happened*, not a
field to be overwritten. Under whole-row LWW, two devices logging different sets
in the same session can have the stale write erase a set the lifter actually
did. Losing a logged set is the single worst thing this app can do — it is the
entire reason the advanced user opens it. Rows are keyed so concurrent inserts
coexist; editing an existing set stays LWW on that row alone.

### §12.2 — Shareable routines

**Chosen:** out of scope for v1, matching the brief's own instinct. No sharing
tables, no public routine IDs, and no abstraction added "for when we add
sharing".

### §12.3 — Rest timer defaults

**Chosen:** derived from `mechanic`, overridable per exercise, with one global
fallback in settings. Roughly 180s for compounds, 90s for isolation.

**Rejected:** a single global default (90s after a heavy squat is wrong, 180s
after a lateral raise is dead time); per-exercise only (means setting a
considered number on all 50 seeded exercises and every one added after).

**Consequence for Phase 1:** `exercises` gets a nullable
`default_rest_seconds int`, where null means "derive from mechanic". The
derivation constants live in `packages/core` as a single exported map, next to
the heat-map thresholds, so they are tunable without hunting through the logger.

### §12.4 — Onboarding depth

**Chosen:** lazy. Infer equipment, and prompt only when a generated workout
would otherwise be blocked. No first-run equipment audit.

**Why:** an equipment audit is a wall of checkboxes in front of a user who has
not yet seen the app do anything, and the beginner it is aimed at does not
reliably know what half the items are. Asking at the moment of need is both a
smaller question and a better-motivated one.

### §12.5 — Schema problems, all five accepted

The brief invited these while migrations are cheap. All five are adopted for
Phase 1:

1. **`exercise_equipment` join table** replaces `equipment_id` +
   `secondary_equipment_id`. Two slots cannot express a barbell hip thrust
   (barbell + bench + pad), "which slot is which" is unenforced, and §8's
   "avoid two consecutive exercises on the same station" rule needs to know
   which item *is* the station. The table carries `is_primary boolean`.
2. **Bodyweight load gets a representation.** `weight_kg` alone cannot say
   whether a pull-up was bodyweight, weighted or assisted, so §9's volume maths
   attributes zero volume to every pull-up ever logged. Adding
   `session_sets.load_type ('external' | 'bodyweight' | 'bodyweight_plus' |
   'assisted')`, with `weight_kg` meaning *added or assisted* load, plus the
   user's bodyweight snapshotted on `workout_sessions` so historical volume
   stays correct as they gain or lose weight.
3. **`personal_records.formula`**, because §5 already says to store the formula
   name alongside the value and the table as specified has nowhere to put it.
   Without it, `estimated_1rm` rows become mystery numbers the day the formula
   changes. See [ADR-0015](#adr-0015--a-single-rep-set-is-its-own-one-rep-max).
4. **Fractional ordering keys instead of integer `order_index`.** Two devices
   reordering the same routine offline produce duplicate indices that row-level
   LWW cannot repair. A fractional or lexicographic key makes an insert between
   two items a single-row write with no renumbering — which is also what makes
   reordering cheap online.
5. **`muscles.mesh_node_names text[]`, not a single `mesh_node_name`.** §6
   specifies `_l` / `_r` meshes per muscle while §5 makes muscle rows
   side-agnostic, so one row maps to one *or two* GLB nodes. A single column
   cannot hold both, and the Phase 5 startup validation has to check every node
   it expects to exist — otherwise it passes while a muscle is silently
   unclickable, which is exactly the failure the brief warns about.

---

## ADR-0018 — Secret-scan exceptions go in `.gitleaksignore`, by fingerprint

**Chosen:** A `.gitleaksignore` file at the repository root listing individual
finding *fingerprints*, each with a comment explaining why it is safe.

**Rejected:** allowlisting `.env.example` by path in a `.gitleaks.toml`;
rewriting history to remove the offending commit; dropping the full-history
scan in favour of scanning only the pull request diff.

**Why this came up.** The first CI run after merging Phase 0 failed. `.env.example`
used `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.dummy.dummy` as its dummy Supabase
anon key. That string is a base64 JWT *header* decoding to
`{"alg":"HS256","typ":"JWT"}`, with the literal word `dummy` as both payload and
signature — it grants nothing and never did. But at 4.59 bits of entropy it
trips gitleaks' `generic-api-key` rule, and the rule is right to be suspicious:
it cannot tell a decorative JWT from a real one.

Worth noting that the local pre-commit hook did *not* flag it, and was correct
not to: its JWT pattern requires all three segments to be long, so `.dummy.dummy`
falls outside it. The two scanners disagreeing is the system working — the cheap
local check stays quiet on obvious non-secrets, and the thorough CI check
catches everything and gets an explicit, reviewed exception.

**Why by fingerprint rather than by path.** `.env.example` is precisely the file
where someone will one day paste a real key by mistake — it sits next to
`.env.local` and it is the one env file that *is* committed. Allowlisting the
path would switch off scanning at exactly the point of highest risk. A
fingerprint exception covers one known finding in one known commit and nothing
else, and the file becomes a short, auditable list of every exception ever
granted.

**Why not rewrite history.** The finding lives in commit `c6a31f8`, which is
already on `main` and already tagged `v0.1.0-phase-0`. Rewriting it would
invalidate the tag and every existing clone, to remove a string that is not a
secret. Not worth it.

**Also fixed forward:** the placeholder is now
`paste-the-anon-key-from-your-supabase-dashboard`, which no scanner will ever
flag, so no future commit needs an exception.

---

## ADR-0019 — The repository is public, with a source-available licence

**Supersedes [ADR-0005](#adr-0005--no-license-file).**

**Chosen:** the repository stays **public**, and carries a `LICENSE` file that
grants no rights: source-available, all rights reserved, explicitly not open
source.

**Rejected:** making it private (ADR-0005's assumption); MIT or any other
permissive licence.

**Why:** the owner wants the work to be readable — a portfolio piece and
something to discuss. That is a legitimate goal and it is worth more than the
mild secrecy of a private repo, given there is no proprietary algorithm here,
just careful engineering. What it is *not* worth is ambiguity about who may use
it. A public repository with no licence is the worst of both worlds: GitHub's
Terms of Service let anyone view and fork it, while copyright law grants no
permission to use it, so nobody can tell what they are allowed to do. The
`LICENSE` file removes that ambiguity in the direction we want — read it, learn
from it, ask before using it.

MIT was rejected for the reason ADR-0005 already gave and which public
visibility makes sharper: it cannot be taken back. Every commit made under MIT
stays MIT forever, and this may become commercial.

**What changes as a consequence.** Three things that were precautions are now
load-bearing:

1. **Row Level Security is the only thing protecting user data.** It always was
   in principle — the Supabase anon key is public by design and ships in the
   client bundle — but with a public repo, an attacker also has the schema, the
   policies and the query shapes. Every user-owned table gets RLS in Phase 1 and
   there is no "we'll add the policy later" for any of them.
2. **The anatomy asset can never be committed.** See the amendment on
   [ADR-0009](#adr-0009--the-anatomy-asset-is-fetched-never-committed). A
   commercially licensed GLB in a public repo is a licence violation and git
   history is permanent. `.gitignore` covers the directory, and the pre-commit
   hook now refuses it even under `git add -f`, because `.gitignore` alone is a
   suggestion.
3. **Binary assets must actually reach Git LFS.** A collaborator who clones
   without running `git lfs install` gets no clean filter and commits raw bytes,
   putting an 8 MB model in every future clone forever. The pre-commit hook now
   checks that staged `.glb` / `.gltf` / `.ktx2` / `.hdr` / `.bin` / video files
   are LFS pointers and refuses them if not.

**One incidental benefit:** GitHub Actions minutes are free on public
repositories, so the tag-triggered native builds in `release.yml` cost nothing.

**Still true, and worth restating:** the service role key and the Anthropic API
key must never appear in this repository or in the client bundle. That was
already the rule; a public repo means a mistake is public immediately and
permanently, rather than merely recorded. Two independent scanners enforce it —
see [ADR-0004](#adr-0004--git-hooks-without-husky-or-lint-staged) and
[ADR-0018](#adr-0018--secret-scan-exceptions-go-in-gitleaksignore-by-fingerprint).

**Open, for the owner:** the copyright line reads `tinkekodira`. Replace it with
your legal name if you ever want to enforce it — a GitHub handle is weaker
evidence of ownership than a name.

---

## ADR-0020 — Enumerated values are `text` with a CHECK, not Postgres enums

**Chosen:** `mechanic text not null check (mechanic in ('compound','isolation'))`
and the same shape for every other enumerated column.

**Rejected:** native `create type ... as enum`.

**Why:** two reasons, both about the road ahead rather than today.

1. **Enums are hard to shrink.** Postgres can add a value to an enum but not
   remove or rename one without recreating the type and rewriting every column
   that uses it. `set_type`, `load_type` and `record_type` are all things a v1
   is likely to get slightly wrong. A CHECK constraint is dropped and re-added
   in one statement.
2. **PowerSync replicates to SQLite, which has no enums.** They arrive as text
   at the other end regardless, so the native type buys type safety only on the
   half of the system that already has the strictest guarantees.

**Cost accepted:** slightly weaker introspection, and Drizzle will type these as
`string` unless we narrow them by hand in Phase 2. Narrowing them in TypeScript
is a one-line union per column and gives us the same safety at the layer that
actually writes the queries.

---

## ADR-0021 — `user_id` is denormalised onto child tables, kept honest by composite foreign keys

**Chosen:** `routine_exercises`, `session_exercises`, `session_sets` and
`personal_records` each carry their own `user_id`, and each child declares a
composite foreign key onto `(id, user_id)` of its parent.

**Rejected:** reaching the owner through a join in the RLS policy, e.g.
`using (exists (select 1 from workout_sessions s where s.id = session_id and
s.user_id = auth.uid()))`.

**Why:** the joining form is evaluated **per row**. On the logger's hot path —
a session with a few hundred sets, read on every screen open — that is the
difference between instant and noticeable, and it degrades as history grows.
PowerSync sync rules also want a direct column to bucket on; deriving the bucket
through a join is possible but slower and more fragile.

**Why it is safe.** Denormalised ownership is normally a bug waiting to happen:
nothing stops a child row claiming a different owner than its parent, and now
the two disagree. The composite foreign key removes that possibility
structurally rather than by convention — the parent declares `unique (id,
user_id)`, the child references *both* columns, and Postgres refuses any insert
where they do not match. There is no trigger to forget and no application code
to get wrong.

Verified by a test: inserting a `routine_exercise` owned by Judy that points at
Ivan's routine is rejected by the database.

---

## ADR-0022 — The schema is tested against real Postgres, in-process, with PGlite

**Chosen:** `@electric-sql/pglite` — Postgres compiled to WebAssembly — as a dev
dependency of `packages/db`. A harness applies the real migration files to a
fresh database and the tests assert against it.

**Rejected:** `supabase start` with Docker; testing against a shared hosted
Supabase project; not testing the schema at all and finding out at `db push`.

**Why:** the development machine has no Docker, so the alternative was writing
several hundred lines of SQL that could not be executed until a Supabase project
existed. That is exactly the situation where a subtle mistake — a policy that
never fires, a constraint that is not quite what the comment claims — survives
into production.

PGlite needs no Docker, no network and no `supabase` binary. The whole suite
runs in about two seconds, so it gates every pull request rather than being a
thing someone remembers to run.

**What it is not.** PGlite is Postgres, not Supabase. There is no GoTrue, no
PostgREST, no Realtime. The harness stubs the pieces the migrations actually
touch: the `anon` / `authenticated` / `service_role` roles, an `auth.users`
table, and `auth.uid()` implemented the way Supabase implements it — reading the
`sub` claim from the `request.jwt.claims` setting. That is faithful enough to
exercise RLS as a genuinely signed-in user, which is the part worth testing.

It also runs a different Postgres major than the hosted project — PGlite 0.5 is
Postgres 18, the linked Supabase project is 17.6 — so it can in principle accept
syntax the real one rejects. `supabase db push` remains the final word; this
catches the mistakes long before that. In practice the migrations applied to the
real project unchanged on the first attempt, which is the outcome this harness
exists to produce.

**One trap worth recording**, because it made the RLS tests silently vacuous
before it was caught: PGlite runs each `exec()` in its own implicit transaction,
so `SET LOCAL ROLE authenticated` is reverted before the next statement and
every query runs as the superuser — which bypasses RLS entirely. The harness
uses session-scoped `SET ROLE` instead. A test that asserts isolation while
running as a superuser passes for the wrong reason and protects nothing.

---

## ADR-0023 — Exercise search uses a generated column, because `array_to_string` is not IMMUTABLE

**Chosen:** an IMMUTABLE helper, `public.exercise_search_text(name, aliases)`, a
stored generated column `exercises.search_text` built from it, and one GIN
trigram index on that column.

**Rejected:** a trigram index directly on the expression
`array_to_string(aliases, ' ')`; a trigger-maintained plain column; separate
indexes on `name` and `aliases`.

**Why:** Brief §7 wants fuzzy search across `name` **and** `aliases`, so that
"bp" finds bench press and "incline db" finds incline dumbbell press. The
obvious implementation does not compile: `array_to_string` is not marked
IMMUTABLE, and Postgres refuses non-immutable functions in both index
expressions and generated columns. It is genuinely immutable for `text[]` input,
so a thin declared-immutable wrapper is correct rather than a lie.

A generated column was preferred over a trigger because it cannot drift — there
is no ordering of triggers to reason about and no path that updates the row
without updating the search text.

**Note for Phase 2/3:** Postgres logical replication does not carry generated
columns, so `search_text` stays server-side. The offline mirror the brief asks
for is a SQLite FTS5 index built locally over the same two fields — same
behaviour, different mechanism, and the two must be kept deliberately in step.

Verified by tests using the brief's own examples.

---

## ADR-0024 — Seed data ships as migrations, and six things seeding taught us

**Chosen:** the muscle groups, muscles, equipment and 50 exercises are
**migrations** under `supabase/migrations/`, not files under `supabase/seed/`.
Every insert is idempotent on `slug` with an `on conflict do update`.

**Rejected:** `supabase/seed/*.sql` with `supabase db seed`.

**Why:** this is data the application cannot run without — an app with no
muscles has no anatomy model and no exercise panel. `db seed` only runs during
a local `db reset`, which needs Docker, and there is no Docker here. Migrations
deploy through `db push`, which is the only path we have to the real project.
The idempotent form means correcting a cue later is a one-line follow-up
migration rather than a delete-and-reinsert that would break foreign keys from
anyone's logged sessions.

`supabase/seed/` stays for what it is actually good at: development-only
fixtures — fake users, fake sessions — that must never reach production.

### What writing the seed data found

Seeding is where a schema meets reality. Six things surfaced that reading the
brief could not have:

**1. `is_time_based`, a missing column.** A plank and a farmer carry are
prescribed in seconds, not repetitions, and nothing in §5 could say so. Writing
`60` into a reps column produces a personal record of "60 reps of plank" and a
volume calculation that is nonsense. One boolean fixes it: the logger shows a
timer, 1RM estimation is skipped, and volume treats the set as time under
tension.

**2. The §5 equipment list is missing a back extension bench.** Without it the
back extension had to be mapped to "bodyweight only", which would have the
generator prescribe it to someone training in a hotel room. Added as a 29th
item, flagged in the migration.

**3. Nothing in the 50 exercises trains the neck.** `sternocleidomastoid` is
seeded so the model is anatomically complete but marked `is_selectable = false`,
which is exactly what the flag exists for (§5). A selectable muscle with no
exercises opens an empty panel, and a user cannot tell that from a bug.

**4. Rotation was missing as a movement pattern**, and the obliques had no
exercise anywhere as a primary mover. Swapped the dumbbell curl — the fourth of
four biceps exercises — for a cable woodchop. Biceps keep three, the obliques
get a panel, and anti-rotation joins the covered patterns.

**5. Trigram search ranks the wrong squat.** Ordering by `similarity()` alone is
length-sensitive: "Front Squat" scores higher than "Barbell Back Squat" simply
for being shorter, so a beginner typing "squat" is handed the harder, rarer
lift. The ranking contract is now tiered — exact match, then prefix, then
substring, with `popularity_rank` breaking ties inside a tier, and fuzzy
similarity only as a last resort for genuine typos. Pinned by tests; Phase 3
implements it in the repository layer.

**6. Five pieces of equipment have no exercise yet** — decline bench, hip thrust
machine, kettlebell, power rack, resistance bands, smith machine. Kept anyway,
because the equipment list is the user's "my gym has this" vocabulary, which is
broader than 50 exercises. Pinned by a test so the set cannot grow unnoticed.

### `video_provider` is 'none' on all fifty

**Rejected:** the brief's "v1 = YouTube placeholders".

**Why:** a made-up video ID renders as a broken player, which is strictly worse
than the text-only state the offline path already handles well. Every exercise
carries at least two coaching cues and three instruction steps, enforced by a
CHECK constraint, so the detail view is genuinely useful with no video at all.
Real IDs go in when someone has actually watched each video and confirmed it
teaches the lift — which is a different kind of work from writing a schema.

### On `recruitment_weight`

The values are informed estimates, not EMG measurements. They exist to order
the muscle panel sensibly (§6) and nothing else depends on their exact
magnitude — the heat map counts whole sets by role (§9), deliberately. They are
therefore cheap to tune later, and should be tuned by someone who trains rather
than by someone reading a table.

---

## ADR-0025 — Auth: email and Google, no Apple, and a trap in `config push`

### Sign in with Apple is dropped from v1

> **Superseded by [ADR-0201](#adr-0201--sign-in-with-apple-native-on-ios-only).**
> The App Store is now the target, so the gate described below has been met.

**Chosen:** email/password and Google. No Apple.

**Rejected:** the brief's §11 "email/password plus Sign in with Apple and Google".

**Why:** Apple's provider needs a **paid Apple Developer Program membership**
($99/year) to create the Service ID and signing key. The owner's decision is
that v1 is never published to the App Store — it goes from a PC to a phone for
personal testing — so the membership buys nothing at this stage.

**The consequence to remember before any public iOS release:** Apple's App
Store Review Guidelines *require* Sign in with Apple on any app that offers a
third-party social login. Offering Google without Apple is grounds for
rejection. This is not a "nice to add later" — it is a hard gate on shipping to
the App Store, and it needs the membership plus a Mac.

Recorded in `supabase/config.toml` as a comment above the commented-out
`[auth.external.apple]` block, so whoever tries to enable it finds the reason.

### `supabase config push` applies your *local dev* config to production

**This is the finding worth reading.** `config.toml` is generated by
`supabase init` with defaults tuned for a local Docker stack. `config push`
sends the whole file to the linked project. Ours quietly weakened two live
settings on the first push:

| Setting | Was (remote) | CLI default pushed | Restored to |
| --- | --- | --- | --- |
| `auth.email.max_frequency` | `1m0s` | **`1s`** | `60s` |
| `auth.email.otp_length` | `8` | **`6`** | `8` |

A one-second floor on `max_frequency` lets anyone spam a password-reset inbox.
Neither change was intended, and neither would have been noticed without reading
the diff `config push` prints — which is easy to skim past because most of it is
noise.

**The rule this establishes:** `config.toml` in this repository is a
**production** config that happens to also run locally, not the reverse. Before
any `config push`, read the diff. `secure_password_change` was also turned on
while fixing these, since it costs nothing and stops a hijacked session locking
the real owner out.

### PKCE, not the implicit flow

The OAuth redirect returns to a public client that holds no secret, so there is
nothing to prove the code was issued to *us*. PKCE's code verifier is what stops
an intercepted redirect being exchanged by someone else. It is also the only
flow that behaves correctly inside a WebView, which matters from Phase 2.

### A token refresh that returns nothing is not a sign-out

`nextAuthState` deliberately holds the current session when `TOKEN_REFRESHED`
arrives with a null session. Supabase emits that on a transient network failure,
and the refresh retries on its own. Treating it as a sign-out would eject
someone **mid-workout** because the gym wifi dropped for a second — which, in an
app whose entire premise is working offline in a basement, would be the worst
possible bug. `INITIAL_SESSION` with null *is* a genuine signed-out answer, and
is handled as one.

This is why the mapping lives in `auth-state.ts` as a pure function rather than
inline in the store: it is the part with real decisions in it, and it can be
tested without a browser.

### No router yet

One gate and one screen do not need route matching. React Router is installed
but unused; it lands in Phase 3 with the first real navigation, along with the
WebView caveat from [ADR-0013](#adr-0013--react-router-and-zustand-deferred).

### Verified against the live project, not assumed

A script exercised the real stack end to end and all fifteen checks passed:
signup returns a session with confirmations off, the profile trigger fires on a
real GoTrue user with the right defaults, an authenticated user reads all 50
exercises and 37 muscles, **Bob sees none of Alice's routines and gets a 403
trying to write one owned by her**, and an anonymous caller reads nothing.

Two throwaway accounts on `@example.com` (IANA-reserved, undeliverable) remain
in the project and can be deleted from Dashboard → Authentication → Users.

---

## ADR-0026 — iOS ships as a Home Screen web app, and the spike resolves to "keep PowerSync"

**Supersedes the fallback plan in [ADR-0014](#adr-0014--the-powersync-ios-spike-is-split-and-half-of-it-is-deferred)
and [ADR-0016](#adr-0016--the-powersync-fallback-is-not-what-the-brief-assumed).**

### The spike is resolved: outcome 1

`OPFSCoopSyncVFS`, `AccessHandlePoolVFS` and `IDBBatchAtomicVFS` all open, write
1,000 rows and survive process death on **Chromium, WebView2 and WebKit on iOS
18.7**. `OPFSWriteAheadVFS` fails on WebKit and is excluded on every platform.

**PowerSync stays.** The `@capacitor-community/sqlite` plus hand-rolled sync
queue that §3 prepared for is not needed. Full numbers in
[`docs/spikes/powersync-ios.md`](./docs/spikes/powersync-ios.md).

Phase 2 configuration, decided:

- Default `OPFSCoopSyncVFS`; runtime-fall back to `IDBBatchAtomicVFS` when OPFS
  is unavailable; never select `OPFSWriteAheadVFS`.
- Call `navigator.storage.persist()` at startup. The harness only *queried*
  `persisted()`, which returned false on all three engines — that records "we
  never asked", not "refused". iOS clears unrequested storage after about a
  week, and this app is explicitly for people who may not train for a fortnight.

### iOS is delivered as a Home Screen web app, not a native build

**Chosen:** ship the web build as an installable PWA. Users add it to the iPhone
Home Screen.

**Rejected:** a Capacitor iOS build (needs a Mac, which does not exist here);
waiting for Mac access before shipping anything to a phone.

**Why:** the owner develops on Windows and owns an iPhone. A Capacitor iOS app
cannot be built without macOS and Xcode — no amount of paying Apple changes
that. So the choice was between a usable app on the actual phone today, and a
native app on nobody's phone indefinitely. For a private v1 that is not on the
App Store, the Home Screen route costs nothing and works now. The spike above
was run this way and behaved correctly.

**`apps/mobile` is parked, not deleted.** The Capacitor shell still builds in CI
and remains the path to a native app whenever a Mac appears — or to Android, if
an Android device ever does. It is simply not the delivery mechanism for v1.

### What this costs, and what Phase 4 has to do about it

Three §8 requirements for the logger are affected. None is fatal; all need
designing around rather than discovering later.

| §8 requirement | On an iOS Home Screen app |
| --- | --- |
| Keep the screen awake during a session | ✅ Screen Wake Lock API, WebKit 16.4+ |
| Haptic feedback on set completion | ❌ **No Vibration API on iOS**, at all |
| Rest timer fires a notification when it ends | ⚠️ **No local scheduled notifications** |

**Haptics** simply do not exist on iOS in a web context. Android and desktop
browsers have the Vibration API; WebKit has never shipped it and shows no sign
of doing so. Set-completion feedback on iOS has to be visual and audible
instead. That is a real downgrade for a screen used one-handed in poor light,
and it should be designed for deliberately rather than left as a silent no-op.

**Notifications** are the sharper problem. iOS 16.4+ supports Web Push for
Home Screen apps, but there is **no way to schedule a local notification** — the
Notifications API can only fire while the page is running, and a backgrounded
web app is suspended. So "rest timer continues in the background and fires a
notification" cannot work as written. The workable design is: hold a wake lock
for the duration of an active session so the app stays foreground and the timer
stays visible and audible. That is a bigger change to the Phase 4 design than it
sounds, and is flagged here so it is not discovered while building the logger.

**A web app manifest is now required**, not optional — name, icons,
`display: standalone`, `theme_color` matching `--bg-base`. Phase 2 work.

### One caveat on the spike result

A Home Screen web app and a Capacitor WKWebView both run WebKit but do not share
a storage context. This result is strong evidence that WebKit's OPFS is sound on
iOS 18, which was the risk the brief identified. It is not proof about the
Capacitor shell. Since Home Screen *is* the shipping target for v1, that gap
does not block anything — but re-run the harness in a real Capacitor build the
first time a Mac is available.

---

## ADR-0027 — The PWA build: relative base, generated icons, storage asked for

Implementation notes for [ADR-0026](#adr-0026--ios-ships-as-a-home-screen-web-app-and-the-spike-resolves-to-keep-powersync).

### `base: './'`, not `--base` per deployment

**Chosen:** a relative base in `vite.config.ts`, so one build artefact works at
the root in development, under `/g7m/` on GitHub Pages, and at the custom
origins Capacitor and Tauri serve from.

**Rejected:** passing `--base=/g7m/` in the Pages workflow.

**Why:** a build that differs per target is a class of bug diagnosed from a
blank white screen and a console full of 404s. One artefact, deployable
anywhere, removes the question. It also survived an accident that made the point
nicely — Git Bash silently rewrote `--base=/g7m/` into a Windows path during
local verification, producing `href="/Program Files/Git/g7m/…"`. On a Linux
runner it would have worked, so the flag was doing nothing except creating a
difference between my machine and CI.

**Consequence for Phase 3:** relative asset URLs resolve against the current
path, so a nested route would break them. `HashRouter` avoids this entirely and
is already the recommendation in
[ADR-0013](#adr-0013--react-router-and-zustand-deferred) for WebView reasons.
Two independent arguments for the same choice.

### Icons are generated, not committed as binaries

`scripts/generate-icons.mjs` draws the mark from `--bg-base` and `--accent` and
encodes the PNGs directly — PNG is a container around zlib-compressed
scanlines, and a flat-colour glyph is about sixty lines of arithmetic. No image
dependency, the palette stays the single source of truth, and anyone can read
what the mark is without opening an editor.

Every part of the dumbbell sits inside the central circle of radius 0.4, the
`maskable` safe zone, so Android can crop to a circle or a squircle without
clipping it.

### Storage persistence is requested, not merely observed

`ensurePersistentStorage()` runs once at startup and the result is shown on the
home screen. The spike measured `persisted() === false` on all three engines,
which recorded "nobody asked" — the app now asks, and carries the answer.

A refusal is a real state the app must handle rather than treat as failure: it
means the local database is evictable, so the synced copy is the durable one.
The user-facing wording says exactly that, because "your data may be deleted" is
alarming and wrong when a server copy exists.

---

## ADR-0028 — The local schema is hand-written PowerSync, not Drizzle, and a test stops it drifting

**Chosen:** define the device's SQLite schema with PowerSync's own
`Schema`/`Table`/`column` API in `packages/db/src/schema/app-schema.ts`, and
prove it still matches Postgres with a test that reads the real migrations.

**Rejected:** Drizzle plus `@powersync/drizzle-driver`, which the Phase 1 notes
in `packages/db/src/index.ts` had assumed.

**Why the reversal.** PowerSync needs its own schema object regardless — the
local tables are views over a JSON-backed store, and the SDK builds them from
that object. Drizzle would therefore be a *second* schema definition, and
`@powersync/drizzle-driver` exists to derive the first from it. That driver is
at 0.8.0. Putting a pre-1.0 package between the repository layer and the
database that holds logged sets buys typed query building and costs a dependency
on the one code path where ADR-0017 says failure is unacceptable.

The typing argument also turns out to be weaker than it looks. SQLite has three
types and Postgres has hundreds, so a mapping layer between the stored row and
the domain object is needed either way — `numeric` arrives as a double,
`boolean` as 0 or 1, `text[]` as JSON. That layer is where the real work is, and
Drizzle does not remove it.

**What replaces the safety Drizzle was meant to provide.** Neither approach
would have caught the actual risk, which is Postgres and the client drifting
apart: Drizzle does not read the migrations either. `app-schema.test.ts` does.
It loads every migration into PGlite — the harness from
[ADR-0022](#adr-0022--the-schema-is-tested-against-real-postgres-in-process-with-pglite)
— and compares, column by column, in both directions:

- every local column exists in Postgres, with a type SQLite can hold;
- every Postgres column is either synced, or listed in `UNSYNCED_COLUMNS` with a
  written reason.

The second direction is the valuable one. It found a real omission on its first
run: `exercises.is_time_based`, added during seeding
([ADR-0024](#adr-0024--seed-data-ships-as-migrations-and-six-things-seeding-taught-us)),
was not being synced. Nothing would have failed. Every plank and farmer carry
would simply have rendered a rep stepper instead of a timer, and earned a
personal record of "60 reps of plank" — discovered by a user, months later, with
no error anywhere to explain it.

**Reversible.** The Drizzle question can be reopened when the driver reaches
1.0; the change would be contained to `packages/db`, and the drift test is worth
keeping either way.

---

## ADR-0029 — Ordering is a base-36 fractional key, and the alphabet is not arbitrary

**Chosen:** `order_key text`, generated by `packages/core/src/order-key.ts`,
over the alphabet `0-9a-z`. Ties break on `id`.

**Why not integers,** restating [ADR-0017 §12.5.4](#adr-0017--answers-to-the-briefs-12-open-questions)
now that it is built: an integer index makes every insert a rewrite of all its
siblings, so dragging one exercise to the top of a routine becomes ten row
updates, ten rows to sync, and ten chances for row-level last-write-wins to lose
one. A fractional key makes it a single-row write.

**Why base 36 and not base 62.** Base 62 packs more order into fewer
characters, and it is a trap. Postgres compares `text` under the database
collation, where `'a' < 'B'`; SQLite compares bytes. A mixed-case alphabet
would mean the server and the device disagree about the order of the same list,
which is a bug that appears only after a sync and only for some lists. Digits
plus lowercase has no case to fold and sorts identically under both. The cost is
5.2 bits per character instead of 5.95, which for lists of tens of items is
nothing.

**Why ties break on id.** The column is deliberately not unique — two devices
editing offline can mint the same key, and a unique constraint would turn that
into a failed sync rather than a cosmetic tie. So the key alone is a partial
order, and something has to complete it or the same data renders differently on
each device. `id` is arbitrary and identical everywhere, which is all that is
required.

**Key growth is accepted.** Appending repeatedly bisects the remaining space, so
a key grows one character per five or so appends: a hundred sets on a single
exercise reaches about twenty characters. The "integer part" refinement that
holds appends at constant length is not worth its complexity here. A thousand
random inserts are tested and stay under twenty characters.

---

## ADR-0030 — Sync rules, the publication and the client schema are one source of truth

Three lists have to agree for a row to reach a device, and they live in three
places that cannot see each other:

| Where | What it decides | Lives in |
| --- | --- | --- |
| Publication | which tables are on the replication stream | Postgres |
| Sync rules | which rows each device receives | the PowerSync dashboard |
| Client schema | where the device puts them | the app bundle |

A disagreement between any two produces **no error anywhere**. The build passes,
sync reports healthy, and one table is simply always empty on every phone.

**Chosen:** generate `powersync/sync-rules.yaml` from the client schema and
commit it; write the publication as a migration; and test all three against each
other in CI.

- `sync-rules.test.ts` renders the YAML from `AppSchema` and asserts the
  committed file matches, via `toMatchFileSnapshot`. `pnpm sync-rules`
  regenerates it. This replaced a standalone generator script, which Node could
  not run: type stripping does not resolve a `.js` import specifier to a `.ts`
  file, and vitest's file snapshots do the same job with no new dependency.
- `powersync-publication.test.ts` reads `pg_publication_tables` out of PGlite
  and asserts it is exactly the set of synced tables — not a superset, not
  `FOR ALL TABLES`, and never the `auth` schema.

**Columns are named, never `SELECT *`.** Beyond keeping the file an exact
statement of the contract, `SELECT *` on `exercises` would try to carry
`search_text`, which is `GENERATED ALWAYS`. Postgres logical replication does
not deliver generated columns before Postgres 18, so that column would arrive as
nulls and offline search would silently return nothing.

**So `search_text` is rebuilt on the device instead.** It is
`lower(name || ' ' || aliases)`, and both of those are already synced.
`exerciseSearchText()` in `@g7m/core` reproduces the SQL function exactly, which
removes the dependency on replication behaviour and makes the matching testable
without a database. The tiered ranking from
[ADR-0023](#adr-0023--exercise-search-uses-a-generated-column-because-array_to_string-is-not-immutable)
is reproduced with it — `similarity()` is length-sensitive and ranked Front
Squat above Back Squat for "squat", and the offline path must not reintroduce
that.

**PowerSync bypasses RLS, and this is the part to remember.** Replication reads
the write-ahead log, underneath the permission system. Row level security does
not apply to it. What keeps one user's history away from another is the
`user_data` bucket parameter, not RLS — so a mistake in the sync rules is a data
breach and not a bug. `sync-rules.test.ts` asserts every user-owned table
carries `WHERE user_id = bucket.user_id` and that none of them appear in the
shared `catalogue` bucket.

**Consequence:** PowerSync connects as a dedicated `powersync_replication` role
with `replication` and `select`, not as `postgres`. The credential is revocable
on its own and cannot drop anything. The `create role` statement is in
`docs/powersync-setup.md` rather than in a migration, because it carries a
password and this repository is public.

---

## ADR-0031 — Setting up the instance, and a correction to how PowerSync meets RLS

The `Development` instance was provisioned on 2026-09-05 and is connected to the
Supabase project. `docs/powersync-setup.md` is rewritten from what actually
happened rather than from what the documentation implied; five things were
wrong, and two of them would have failed silently.

### The correction: RLS does apply, once

[ADR-0030](#adr-0030--sync-rules-the-publication-and-the-client-schema-are-one-source-of-truth)
says replication "reads the write-ahead log, underneath the permission system.
Row level security does not apply to it." The security conclusion drawn from
that — that the `user_data` bucket parameter is the access control, not RLS — is
correct and unchanged. The mechanism was stated too broadly.

PowerSync does two different reads:

- **Streaming changes** come from logical decoding of the WAL, which is not
  filtered by RLS. This is the part ADR-0030 described.
- **The initial snapshot** of each table is an ordinary `SELECT` on an ordinary
  connection, and it obeys RLS like anything else.

So the replication role needs `BYPASSRLS`, which the first version of the guide
did not grant. Deploying without it produces fourteen `PSYNC_S1145` warnings —
one per table — and **lets you deploy anyway**. The result would not have been a
restricted view of the data. It would have been zero rows in every table,
because `powersync_replication` is not the `authenticated` role, so even the
`for select to authenticated using (true)` policies on the reference tables do
not match it. Sync would have reported healthy and delivered nothing.

`BYPASSRLS` is not a weakening. It grants the snapshot read the same reach the
streaming path already had.

### The other four

**The sign-up URL was invented.** `accounts.journeyapps.com/portal/powersync`
returns 404. The guide now says to navigate from `powersync.com`, and says why:
guessing portal subpaths produced one 404, and searching for the product name
landed on an unrelated low-code platform's trial dashboard.

**"Sync rules" is called "Sync Streams" in the dashboard.** Same
`bucket_definitions:` YAML, different sidebar label — and a reader who cannot
find "Sync rules" will conclude the instance does not support them.

**The Sync Streams editor autosaves a draft that looks deployed.** It says "Saved
locally" and keeps the pasted YAML across reloads, while Health continues to
report *No Sync Streams Configured*. This is the second silent failure of the
five: everything reads as configured and no device receives anything. The guide
now insists on **Validate, then Deploy**, and names the symptom in the
troubleshooting table.

**Connection details come from Supabase's "Direct" tab**, reached from the
Connect button — not from a Project Settings page. The URI it shows embeds the
`postgres` user, which is exactly the credential step 2 exists to avoid using,
so the guide now says to take the host and discard the rest.

### On the placeholder password

The guide's `create role` statement carried the literal placeholder
`PUT-A-LONG-RANDOM-PASSWORD-HERE`, and it was run verbatim. Because
`docs/powersync-setup.md` is committed to a public repository, that briefly made
the replication role's password a published string. It was rotated with
`alter role … with password` before the role was used for anything.

A placeholder that is *valid input* is a trap in a document meant to be
copy-pasted. The guide now puts the rotation command next to the creation
command rather than in a note underneath, and gives a one-line generator so
there is something to paste that is not the placeholder.

---

## ADR-0032 — Body metrics, goals and the coaching loop are v1 scope

**Chosen:** the app collects height, weight, age and weekly activity level,
turns those plus a stated goal into a training plan, and keeps commenting on how
the plan is going — including when the user wrote the plan themselves.

**Recorded before it is built**, on request, because it is not in
`CLAUDE_CODE_BRIEF.md` and it changes decisions in phases that come first.

### What the app has to do

1. Ask for **height, weight, age and how active the week is**.
2. Offer a **goal** on the back of those numbers: lose fat, build muscle, both
   at once, get stronger.
3. **Write the plan** from metrics plus goal.
4. Let an experienced lifter — or one with a coach in real life — **build their
   own workouts instead**, and after a handful of sessions tell them, unasked,
   how it is actually going by our own measures.
5. **Ask for a new weight at least weekly.** Every number above decays without
   it, and a plan built on a figure from March is worse than no plan.

### The three things this forces on work that lands sooner

**Body metrics are an append-only history, not columns on `profiles`.** Point 5
is the whole reason: the app asks for weight weekly *so that it has a series*.
Overwriting `profiles.weight_kg` each Sunday throws away the only signal that
says whether "lose fat" is working, and it cannot be reconstructed afterwards.
So this is a `body_metrics` table — one row per measurement, `recorded_at`,
never updated in place — and it needs to exist before the first screen asks for
a weight, not after.

Height and age are near-constant and could live on `profiles`; they will go in
the same table anyway, because a single shape is cheaper than two, and because
"age" is really date of birth, which is a fact with an as-of date like the rest.

**Phase 6's generator is not what the brief's phase name suggests.** "Rules
engine, then the Claude layer" reads as *pick exercises for these muscle
groups*. Point 3 makes it *pick exercises for this person and this goal*, which
takes different inputs, produces a multi-week plan rather than one session, and
has to survive the user ignoring it. Building the muscle-group generator first
and generalising later would mean writing it twice.

**Advice is a read over logged sessions, not a mode the user opts into.**
Point 4 says the feedback exists for self-built plans too, so it cannot be a
branch inside the generator. It is an analysis that runs on session history and
says the same kind of thing whoever wrote the plan — which puts it next to
Phase 7's trends rather than inside Phase 6.

### What is deliberately not decided here

The actual coaching logic: which formula estimates maintenance calories, what
weekly volume a goal implies, how many sessions before the app has standing to
comment, and where the line sits between a rules engine and the Claude layer.
Those need the logged data from Phase 4 to be worth arguing about.

### Not medical advice

The footer disclaimer already on the home screen becomes load-bearing here. An
app that reads a bodyweight trend and recommends an intake is closer to health
advice than one that counts sets, and §14's obligations — export, deletion,
plain statements about what is stored — apply to the metrics history in full.

---

## ADR-0033 — A hand-written service worker, because a deploy was not arriving

**Chosen:** a service worker built by a small Vite plugin, plus a Reload prompt
the user can ignore.

**Rejected:** Workbox (`vite-plugin-pwa`); doing nothing and force-quitting the
app after each deploy.

### The bug it fixes

A new build could sit on GitHub Pages for hours while the phone showed the old
one. Two causes stacked:

- Pages serves everything with `Cache-Control: max-age=600`, so the shell is ten
  minutes stale by default.
- An iOS Home Screen web app **resumes from memory**. It does not reload when
  reopened, so the ten minutes never even start counting until something forces
  a navigation.

The workaround was to force-quit the app from the switcher after every deploy.
That is fine for one developer and unacceptable for anyone else, and it means
a fix for a bug someone reported cannot be delivered to them.

The second half of the same problem is the reverse: without a worker, a cold
start with no signal is a **blank screen**. The device holds a full SQLite
database of the user's sets and there is no code to open it with. Calling that
offline-first would be a lie.

### How it works

`sw.ts` is about a hundred lines and does three things:

1. **Precaches every file in `dist`** at install, so a cold start with no
   network has the whole app — including the wa-sqlite WebAssembly, without
   which the page loads and the database does not open.
2. **Serves the document network-first, with the HTTP cache bypassed**
   (`fetch(url, { cache: 'no-store' })`). This is the line that fixes the ten
   minutes.
3. **Serves everything else under its scope cache-first**, which is always
   correct because Vite fingerprints those names.

Everything outside the scope is passed through untouched — no `respondWith`
call at all. Supabase auth, PostgREST and the PowerSync sync stream must never
meet a cache: a cached token response is a user who cannot sign out, and a
cached sync checkpoint is a sync bug that takes weeks to attribute.

### `skipWaiting` is not called, and the reload is a prompt

A worker that activates the moment it downloads swaps the JavaScript under a
running page. In a workout logger that can mean the chunk which was about to
save a set is gone. So the new build waits, a bar appears saying a new version
is ready, and the user picks the moment — during rest, not mid-set.

The check runs on `visibilitychange`, throttled to a minute, not on a timer. An
iOS Home Screen app spends most of its life suspended, so an interval fires
when nobody is looking and not when they come back; visibility fires exactly on
the return, which is the moment this whole feature exists for.

### An update carries the old cache forward

Four wa-sqlite binaries account for about eight of this app's nine megabytes.
Refetching them on every deploy would mean an eight megabyte download over
cellular to ship a corrected label, so install copies anything under `assets/`
out of the previous cache instead of fetching it. That is sound rather than
merely fast: Vite fingerprints those names with a content hash, so a matching
path is matching bytes. `index.html`, `manifest.webmanifest` and the icons keep
their names across builds and are always refetched.

**The cost accepted:** a first install still fetches all four wa-sqlite variants
even though the device will use one, because which one depends on a runtime VFS
choice. About five megabytes, once, on first install only. Trimming the list by
guessing at the VFS would trade that for a blank screen in a basement, which is
the wrong trade.

### Why not Workbox

`vite-plugin-pwa` would have done this in a dozen lines of config, and it pulls
in Workbox to generate a worker that would be the least inspectable code in the
repository — on the one code path where a mistake **persists on the user's
device after the fix has shipped**. A worker that caches the wrong thing keeps
serving it, on a phone that is not in the room. The whole of what was wanted
here is a precache manifest and two strategies. §0.3 says to ask before adding a
dependency; the answer to "is a hundred lines worth a dependency" was no.

The build step is a Vite plugin rather than a checked-in worker because the
precache list is fingerprinted filenames, which do not exist until the bundle is
written. It compiles `sw.ts` in `closeBundle` with the manifest and a build id
substituted in.

### Two things worth knowing about the build id

It is a hash of the precached files **and their contents**, not a timestamp or
the commit sha. A rebuild producing byte-identical output produces the same id,
so nobody is prompted to reload for a README change. Contents rather than names,
because most of `dist` is fingerprinted but the manifest and the icons are not.

`sw.js` is excluded from its own precache list. A cached worker is a worker that
cannot be replaced, which would make a bad deploy permanent on every device that
installed it. The browser fetches it outside this cache, with
`updateViaCache: 'none'` set at registration so no HTTP cache can answer either.

### What this does not do

No offline page for content that was never loaded, no background sync, no push.
PowerSync already owns durable data; this owns the code that reads it.

---

## ADR-0034 — `HashRouter`, mounted inside the auth gate, with filters in the URL

**Resolves the deferral in [ADR-0013](#adr-0013--react-router-and-zustand-deferred).**

### `HashRouter`, not `BrowserRouter`

**Chosen:** `HashRouter` from `react-router`.

**Why:** two independent arguments, already written down before the router
existed, which happen to agree.

ADR-0013 flagged that embedded WebViews serve from custom schemes —
`capacitor://localhost`, `tauri://localhost` — and that `BrowserRouter`'s
history handling is the classic thing that works in Chrome and then does not
work in a WKWebView. ADR-0027 flagged that `base: './'` means asset URLs resolve
against the current path, so a nested route like `/exercises/back-squat` would
send the browser looking for `/exercises/assets/index-abc.js`.

Either one on its own would be enough. A third would have been needed anyway:
GitHub Pages has no rewrite rule, so a deep link to a real path is a 404 from
the server before any JavaScript runs. The ugly `#/exercises` is the price, and
there is no SEO to pay it out of.

### The router is inside the gate, not around it

**Chosen:** `HashRouter` wraps only the signed-in tree. The sign-in screen
renders with no router at all.

**Why:** a `HashRouter` owns `location.hash`, and the signed-out half of the app
is precisely where a hash can arrive carrying something that is not a route.
Auth is PKCE (ADR-0025), so the ordinary Google round trip comes back with
`?code=` in the query string and there is no conflict today — but recovery and
confirmation links have historically arrived as `#access_token=…`, and the
catch-all route below would answer one of those by replacing the URL with `#/`
before anything had read it.

The cost is that the sign-in screen cannot use `<Link>`. It has one screen and
no navigation, so it does not want one.

There is a catch-all `*` route that redirects home with `replace`. A leftover
fragment, a bookmark from a build that named things differently, or a typo
should land on the home screen rather than a blank page, and `replace` keeps the
bad URL out of the back button.

### The library's filters live in the URL, not in component state

**Chosen:** search text, muscle group and equipment are read from and written to
the query string, with the round trip tested in `library-filters.ts`.

**Why:** three reasons that all come from this being a phone app. The back
button undoes a filter instead of leaving the screen. The state survives the
page reload the update banner asks for (ADR-0033). And a filtered list becomes
something you can send to somebody.

Two details are load-bearing:

**Defaults are omitted, and updates `replace` rather than push.** Writing
`?q=&muscle=` for the unfiltered library gives it a URL distinct from the one
you arrived at, and pushing a history entry per keystroke means the back button
spends eleven presses spelling "deadlift" backwards before it leaves the screen.

**An empty selection means "no constraint" on screen and "needs nothing at all"
in the repository, and the translation between them is explicit.**
`ExerciseFilter`'s `equipmentIds: []` is the hotel-room question. No chips lit
plainly means "I have not narrowed by equipment". Conflating the two would empty
the list the moment somebody cleared a filter, so `toExerciseFilter` omits the
field instead, and a test pins it.

Unknown slugs are dropped rather than passed through. An id that matches nothing
would filter the whole library away with no explanation, and links from a newer
build or bookmarks from before a rename produce exactly that.

### Reading the catalogue from a component

`getRepositories()` in `apps/web/src/lib/db` is the only place the app turns a
PowerSync connection into repository objects, and `useCatalogue` is the only way
a screen runs one. Brief §0.5 in practice: a component that wants a row has one
door.

`useCatalogue` returns loading, error and data — always all three. A hook that
returns only the data forces every screen to invent the other two, and they get
invented differently each time.

Its dependency is an explicit **string key** rather than a dependency array. The
callback is a new closure on every render, so depending on it would re-run the
query forever; passing what the query depends on as one readable string makes
the re-run condition something you can see rather than infer.

Queries re-run when sync completes. On a first launch the catalogue arrives a
second or two after the screen does, and a library that renders "No exercises"
and stays that way until the user navigates twice is the most obvious possible
bug in an app that advertises working offline.

### `react-router` was already installed

It arrived in the auth work (#6) and was never used. ADR-0013's statement that
neither dependency was installed stopped being true then. Nothing new is added
here; §0.3's question was answered by accident and is recorded now.

---

## ADR-0035 — What the metrics screen refuses to show

**Status:** accepted · **Date:** 2026-09-07 · **Phase:** 6b

### Context

ADR-0032 put weight, height, activity level and age into the app as the inputs
a plan gets built from. A screen that holds a height and a weight together
invites two additions that both look like free value, and both are worse than
nothing.

### Decision

**No BMI.** It is two lines of arithmetic and it counts muscle as excess mass,
so it misreads precisely the person this app exists for. Somebody six months
into a successful lean bulk would be moved from "normal" to "overweight" by the
same app that coached them there. `packages/core/src/body.ts` says so at the
top, so the next person to notice the omission finds the reason rather than the
gap.

The question BMI gets reached for is "am I going the right way", and
`weightTrend` answers that from the series without issuing a verdict.

**No calorie or macro estimates.** Scope rather than scepticism: g7m writes
training plans. An activity level is here because it changes the training a
plan should prescribe, not because it feeds a maintenance-calorie figure.

**No judgement on the direction of the trend, yet.** `describeChange` reports
"Down 3.0 kg over 6 weeks — about 0.5 kg a week" and stops. Until a goal
exists to judge against, praising a loss is guessing at somebody who is trying
to gain. The goal picker is the next piece of this phase, and the judgement
belongs with it.

### Consequences

The screen states facts and asks for one thing a week. That is a smaller screen
than it could be, and every number on it survives contact with a lifter.

`weightTrend` averages a week at each end rather than subtracting the first
reading from the last. Endpoint-to-endpoint hands the whole answer to two
arbitrary mornings — weigh in dehydrated after a long Friday, then again after
a big Sunday lunch, and a successful cut reports as a gain. It also refuses to
state a weekly rate below fourteen days, where the two windows would overlap
and the same readings would sit on both sides of the subtraction.

### The weekly prompt is measured in elapsed days

Not calendar weeks. The calendar version suggests itself first and fires on
Monday morning at somebody who stood on the scale on Sunday night, asking them
to do it twice in fourteen hours to satisfy a boundary they cannot see.

### Charts got a second baseline

`TrendChart` takes `baseline: 'zero' | 'fit'`. Zero stays the default and is
right for volume — a week with no training really is nothing, and fitting the
axis would redraw ordinary variation as a cliff. Bodyweight needs the other
one: on an axis running from zero, four kilograms lost over three months is a
flat line, which is exactly the information the chart was drawn to show.

---

## ADR-0036 — A goal is a decision with a date on it, not a column

**Status:** accepted · **Date:** 2026-09-07 · **Phase:** 6c

### Context

ADR-0032 said the generator takes a person and a goal. `body_metrics` is the
person. This is the goal, and the obvious cheap version — a `goal` column on
`profiles` — loses something the feedback loop needs.

### Decision

**`training_goals` is append-only, one row per decision, newest wins.**

The feedback loop has to answer "how has this been going", and that question is
only answerable against a start date: eight weeks into a cut is a different
conversation from eight days into one. A mutable column plus `goal_set_at`
would carry that much, but switching from "lose fat" to "build muscle" would
silently rewrite history — so the app could never say *your cut ran eleven
weeks and then you changed your mind*, which is one of the more useful things
it could say to anybody.

**`days_per_week` lives with the goal.** It is not in the brief's list and no
plan can be written without it: a four-day upper/lower split and a three-day
full body are different programs for the same goal, and picking the wrong one
wastes somebody's month.

**Changing the frequency corrects the row; changing the goal appends.** The
consistent-looking thing would be to append both, and it would be wrong.
`started_at` means "when this goal began", and moving from four days to five is
a change of schedule, not a new goal. Appending would reset the clock, and an
eleven-week cut would report as new.

### The suggestion is drawn from behaviour, never from the body

The brief asks the app to offer a goal from the user's metrics. There is an
obvious way to do that and it is the wrong one: read a height and a weight,
decide the person is carrying too much, propose losing fat. That is a verdict
on somebody's body from an app that was asked for a training plan, and
ADR-0035 already refused the arithmetic it would rest on.

So `suggestGoal` reads two things only:

- **What the weight has already been doing.** *"Your weight has been coming
  down about 0.5 kg a week. If that is on purpose, this is the goal that
  matches it."* A description of their own behaviour, which they are the
  authority on, rather than an opinion about their body.
- **How long they have been lifting.** A beginner genuinely does gain muscle
  and lose fat at once, and it stops being true within a year — the one place
  recomp is the honest recommendation rather than a compromise.

`goals.test.ts` asserts the line directly: two users with identical trends and
wildly different bodyweights get identical suggestions, word for word.

**Null is a real answer**, and the common one early on. A suggestion invented
from nothing looks like the app knows something, and the first thing it says
about somebody should not be a guess.

The suggestion is also shown **only before a goal exists**. Once somebody has
decided, an unprompted suggestion is the app second-guessing them; the honest
version of that conversation is the feedback loop, reading their actual
training rather than their weight.

### Expectations are stated before they start

Each goal ships with a realistic pace — 0.25–0.75 kg a week for a cut,
0.1–0.3 for a gain, "the scale will barely move" for recomp. Slower than the
internet's numbers, on purpose. Somebody told the real figure up front does not
quit in week three for gaining 0.2.

### Two unions moved to `@g7m/core`

`ACTIVITY_LEVELS` (6b) and `EXPERIENCE_LEVELS` (6c) were defined beside their
columns and are now defined in core, re-exported by `@g7m/db`. Both change what
a plan should contain before they are storage concerns, and the generator
cannot import from the database layer. Callers see no difference.

---

## ADR-0037 — The generator adapts, and says why

**Status:** accepted, provisionally · **Date:** 2026-09-07 · **Phase:** 6d

### Context

Two ways to build the session generator. A **fixed template per goal** is
predictable, boring and almost impossible to get wrong. An **adaptive
generator** reads the training history and produces a session for this person
this week; it is much better when it works and much easier to make weird.

Asked to choose, the answer was adaptive.

### Decision

`planSession` in `@g7m/core` takes a goal's prescription, a session focus and
three facts about the user's actual training: what they have done this week per
muscle group, what they lifted last time they did each exercise, and what
equipment they own. It is pure — no clock, no database, no bodyweight.

The adaptation is one rule stated three ways:

- **A muscle group already at its weekly target is skipped**, and the screen
  says so. That is the whole difference from a template.
- **Sets are capped at the deficit**, so a group two sets short gets two sets
  and not a full slot.
- **The load comes from last time.** Finished the rep range, go up 2.5 kg.
  Did not, repeat it. Away three weeks, start at 90% — three weeks off costs
  real strength, and a first session back that fails on set two takes people
  out of the gym for months.

**Every decision carries a `reason`**, a tagged union the screen turns into a
sentence: *"You finished the range at 80 kg last time — go up."* A plan
somebody cannot interrogate is a plan they cannot correct, and this one will
need correcting. The union also lets the tests assert the decision rather than
the wording.

**Starting the workout writes the plan in as unticked sets**, so the logger
opens on a full session. Nothing is locked. The logger does not know a
generator wrote the numbers, and `source = 'generated'` is recorded only so
that the history can tell later.

**The empty-workout route stays on the home screen.** Brief §0: somebody who
knows what they are doing builds their own, and the generated plan is an offer
rather than a gate.

### Numbers, and where they came from

Roughly 10 working sets per muscle per week is where most people stop leaving
progress on the table; roughly 20 is where returns flatten for almost anybody.
All four goals sit inside that band and lean low — the cost of prescribing too
little is a slower month, the cost of prescribing too much is an injured person
who stops. A test asserts the band holds for every goal at every experience
level, so a future edit cannot quietly drift outside it.

Beginners are prescribed *less*, not more, which surprises people. A beginner
adapts to almost anything, gets more from practising the movement than from the
tenth set, and is the likeliest person to be hurt by volume they cannot yet
recover from. An unknown experience level is treated as beginner, in the
cautious direction.

Three days a week is full body rather than push/pull/legs. Splitting three days
three ways trains each muscle once a week, and once a week is the least
productive frequency there is.

### What this is not, yet

Written down because "accepted, provisionally" is doing real work above.

- **Progression is linear only.** Add 2.5 kg on success, repeat on failure.
  That is right for a first few months and stalls for everybody after. There is
  no deload, and nothing notices somebody failing the same weight for a month.
- **No exercise rotation over time.** The scorer prefers lifts it has numbers
  for, which is good for progression and means it can settle onto the same five
  movements indefinitely.
- **The weekly deficit resets hard at the week boundary.** Somebody training
  Sunday and Monday gets a full deficit on one and none on the other.
- **The focus advances per session, not per day.** Two sessions in a day move
  the rotation twice.
- **It has never met the real catalogue.** Every test runs against a fixture.
  If the seed's `role = 'primary'` assignments or `mechanic` labels are wrong,
  the plan inherits that exactly, and the failure will look like a bad
  recommendation rather than a bad join.

None of these are hard to fix and none are worth guessing at before somebody
has used it for a fortnight.

---

## ADR-0038 — Five corrections to the generator

**Status:** accepted · **Date:** 2026-09-07 · **Phase:** 6f

ADR-0037 shipped the adaptive generator marked *accepted, provisionally* and
listed what it was not yet. This is that list, worked through.

### The training week is a trailing seven days

It was "since Monday". That resets to zero on a Monday morning regardless of
what happened on Sunday, so somebody training Saturday and Sunday would be
offered a third chest session on the Monday — the counter having forgotten two
days of training that their chest had not.

A trailing window has no boundary to reset at, and it is the more honest
question anyway: a muscle does not know what day it is, it knows it was trained
thirty-six hours ago.

The progress screen still shows calendar weeks, and that is not a contradiction
— it answers "what did I do in September" while this answers "what am I
recovered from". The plan screen says *the last 7 days* rather than *this week*
so the two are never confused for each other.

### The focus is chosen, not counted

`nextFocus(split, sessionsThisWeek)` stepped through the split by a counter.
That counts *attempts*: a workout opened and abandoned advanced the rotation,
two sessions in one day advanced it twice, and a missed Thursday left somebody
permanently out of phase with their own plan.

`chooseFocus(split, setsByGroup, target)` picks the entry in the split with the
most catching up to do. It answers all of those at once, and it is also just
the better rule — the session worth doing is the one training what has been
trained least.

The split still matters and is not redundant. Picking purely by which single
group is furthest behind would hand somebody legs three days running; the split
is what keeps a week's work grouped sensibly.

### Progression can go down

Three things replace "add 2.5 kg or repeat":

**A miss is detected, not asked for.** The plan is written into the session as
target sets, so the app already knows whether every working set reached the
range. `repsAtTopSet` carries every set at the top weight, not just the best:
"12, 12, 12" and "12, 12, 7" are the same top set and completely different
sessions, and only the first is a reason to add weight.

**Three misses in a row is a deload**, not one. Anybody can have a bad Tuesday,
and an app that drops the weight over one of those is an app nobody ever gets
stronger on. Three is a plateau, and the answer to a plateau is to back off ten
percent and run at it again. One good session clears the streak, which is what
makes the deload self-clearing rather than something that fires again a week
later.

**Reps in reserve, asked once per exercise.** The logger asks "how many more
could you have done?" after the last set — phrased as reps because that is a
question somebody can answer honestly with a bar in their hands, while "rate
that seven to ten" is one they will learn to answer with whatever number they
think means hard. Stored as RPE, which is the notation everyone else uses.

Skippable, and skipping costs nothing: detection answers most of the question
alone. What it adds is the one thing rep counts cannot — whether twelve reps
were comfortable or a fight — and that buys a double increment rather than a
wasted session. Once per exercise, never once per set: four questions for one
exercise is three too many.

### Anchor the compounds, rotate the accessories

The two slots want opposite things and treating them the same is what made the
generator boring. The big lift of a session is the one somebody is trying to
add weight to, so it should be the same lift week after week — nobody
progresses on something they never repeat. The accessory has no such claim, and
doing cable flies for eleven months because they won a tie-break once is how a
plan stops being interesting and starts being ignored.

So familiarity is a large bonus in the compound slot and a penalty in the
accessory one. The penalty fades with time, so a rested accessory comes back
around rather than being retired — a one-way door would be a different bug.

### Every exercise carries the ones it beat

`PlannedExercise.alternatives` holds the next two candidates for the same
group, each planned in full so a swap lands on a real prescription rather than
a name with no weight against it. The plan screen shows the next one faded
underneath and swaps on a tap, both cards rendered throughout so the browser
animates between them. `prefers-reduced-motion` removes the movement and keeps
the swap.

This is the escape hatch for the failure ADR-0037 could not test for: if the
catalogue's muscle mapping is wrong somewhere, or a machine is missing from a
gym, correcting it costs a tap instead of an argument.

### The seed was audited

All 71 primary muscle assignments read and checked. Every group named in
`FOCUS_GROUPS` has candidates, the mechanic labels are evenly split (28
compound, 23 isolation), and no assignment was wrong. Two notes rather than
fixes: `erector-spinae` sits in `back`, so a deadlift competes with rows for a
pull day's back slot; and `farmer-carry` is primary to `traps`, so it can be
prescribed there. Both are defensible and neither was worth changing.

---

## ADR-0039 — The body is generated, not modelled

**Status:** accepted · **Date:** 2026-09-07 · **Phase:** 5b

### Context

ADR-0009 keeps the licensed anatomy asset out of a public repository, so the
Learn pillar has been standing on a mannequin made of eighty axis-aligned
boxes. It satisfied the naming contract, which was the point, and it looked
like eighty boxes, which was the cost.

There is still no GLB and there may not be one for a while. The question is
what to do in the meantime, and "boxes" was only ever the first answer.

### Decision

Generate the body procedurally from an anatomical atlas.

**A muscle is a bundle of fascicles swept from origin to insertion.** Every
entry in `atlas.ts` is a list of *lines* — origin, via points, insertion — and
a bundle of N fibres takes the same fraction along each. A wide origin
converging on a narrow insertion produces a fan because that is what a fan is,
so the pectoralis, the latissimus and the biceps all come out of the same code
with different numbers. The striation is not a texture: the fibres are there.

**Everything is one primitive.** A muscle belly, a forearm, a skull and a foot
are the same shape problem — a closed surface swept along a path whose
thickness varies. `geometry/tube.ts` does that once, and the body becomes a
list of paths and profiles rather than a pile of special cases. The consistent
form language that follows is most of what makes it read as one object.

**Not `THREE.TubeGeometry`.** Constant radius makes a sausage, and real muscle
is fusiform — tendon, swelling belly, tendon — which is where the silhouette
comes from. Three's tube also uses Frenet frames, which roll violently through
an inflection point: a muscle curving round the ribcage would wring itself
through ninety degrees mid-belly. The frames here are parallel-transported, so
they never roll unless the path does.

**Tendon is a vertex attribute, not a texture.** Every vertex carries how much
of it is tendon, and the material blends toward bone-white on it. That costs
one float per vertex instead of a texture, a UV unwrap and a second material,
and it is what stops a muscle looking like a painted worm. It also keeps a
selected muscle legible: only the belly lifts, so the shape survives.

**One mesh per muscle per side.** Nine fascicles times two sides times
thirty-seven muscles is six hundred draw calls unmerged. Merged it is
seventy-four, and a merged muscle is also one raycast target rather than a
bundle of separately tappable threads.

91,000 triangles for the whole figure, and a test holds that budget.

### It was built by looking at it

Four rounds of this were wrong in ways no assertion would have caught, so a
throwaway software rasteriser went in the scratchpad — orthographic, z-buffered,
PNG out — and the model was rendered front, back and side after every change.
It found, in order: fascicles tapering to spikes rather than bellies; sheet
muscles combed into stripes because flattened cross-sections do not reliably
overlap; a trapezius half-buried in the torso core, which is what the stripes
across the upper back actually were; and a skull shaped like a bullet because
the end caps bulged too far.

The fifth finding was about the tool. The renderer was flat-shading, which
invents a seam at every triangle edge — on a bundle of tubes that is
indistinguishable from a gap, and three of those four rounds were partly
chasing seams that would never have appeared on a GPU. Interpolating the normal
per pixel changed the picture more than any geometry edit had.

Worth remembering next time: **calibrate the instrument before trusting what it
measures.**

### Two deliberate departures from anatomy

**Deep muscles are floated to the surface.** The rhomboids are genuinely under
the trapezius and the brachialis genuinely under the biceps; rendered honestly,
neither could ever be tapped. An anatomy app nobody can select half of is worse
than one that cheats by four millimetres.

**Landmarks come from proportion tables and reference imagery, not a scan.** So
this is anatomically *shaped*, not anatomically correct. It is a good deal
closer than boxes, and the naming contract it satisfies is unchanged — swapping
in a licensed GLB is still a change of geometry source and nothing else.

---

## ADR-0040 — The review is a read over the log, and it is ranked

**Status:** accepted · **Date:** 2026-09-07 · **Phase:** 6g

### Context

The last piece of ADR-0032, and the one the brief put in the plainest terms:
*if the user thinks he knows what he's doing, let him build his own workouts,
but give him a heads-up after a couple of sessions on how he's doing based on
our logic.*

Until now the app did the first half. Somebody who ignored the generated plan
got a logger and silence, so the coaching pillar only paid off for people who
took the plan — which is exactly backwards, because the lifter who programs
their own is the one with an opinion worth answering.

### Decision

**It is a read over the log, not a mode.** `reviewTraining` does not know or
care whether a session came from the generator or was typed in by somebody
following a coach's spreadsheet. It reads what was done and measures it against
the goal that was chosen. That is the whole design: there is no "self-coached
mode" to build, maintain, or forget to update.

**It is ranked, not exhaustive.** Eight true observations is a report nobody
reads. `observations` comes back ordered, the screen shows three, and the
ordering carries the judgement about what matters: going the opposite way to
your own stated goal outranks everything, then showing up at all, then what got
trained, then what is stalling.

**It always finds room for good news.** A deliberate thumb on the scale, and
the one place the ranking is not purely by severity. A review that is three
warnings every time is one somebody stops opening after a fortnight — and they
stop opening it precisely when the training is hard, which is when it had
something worth saying. If there is any good news at all it is promoted into
the top three rather than ranked off the end. It is never invented; a test
asserts that too.

### What it may now say, and what it still may not

ADR-0036 deferred any judgement on the direction of a weight trend *until a
goal existed to judge it against*. One exists, so that unlocks: "you are losing
0.9 kg a week and you asked to lose fat" is a comparison against something the
user chose, not an opinion about them.

ADR-0035 does not unlock, ever. Nothing here reads a height, computes a BMI, or
comments on how much somebody weighs. A test asserts that two people at 120 kg
and 55 kg, both losing the same *share* of bodyweight, get the same verdict.

`paceTarget` was added to `goals.ts` rather than to the review, so the sentence
somebody reads before they start and the verdict they get six weeks later come
from the same numbers. Stating one figure and judging against another is how an
app loses trust in a way it does not get back.

### Thresholds, and why each is where it is

**Four sessions and twelve days** before it says anything. "A couple of
workouts" read generously: two sessions is one good day and one bad one, and an
app that draws conclusions from that tells somebody their squat has stalled
because they trained tired once. Four sessions in three days is a holiday, not
a fortnight of training, hence the second condition.

**A group is behind below 55% of its weekly target**, and only the single worst
one is reported. Six true observations about six muscle groups is a
spreadsheet.

**A lift has stalled after three sessions and twenty days** with no increase.
Three sessions inside one week is a week, not a plateau, and calling it one
sends somebody into a deload they do not need.

**Consistency has a margin of 0.75 sessions.** Somebody on four days a week who
manages three and a half is doing fine and does not need telling otherwise.

### `too_soon` is an observation, not an empty list

"Nothing to report" and "I have not looked yet" are different things and a
screen has to be able to say which. The nudge on the home screen suppresses it
— there is no point pointing somebody at a screen that will tell them to come
back later — but the progress screen shows it, because that is the screen where
the absence is the answer.

### It appears in two places

The **progress screen** shows three observations in full: that is the screen
that exists to answer "how am I doing".

The **home screen** shows the headline and a way through. The brief asked for a
*heads-up* — something that finds the user rather than waiting to be opened —
and the lifter running their own program may never tap Progress. Both read one
shared hook, so the cost is one set of queries rather than two.

### Attribution matches the generator, not the heat map

A set counts once per **primary** muscle group of its exercise, which is what
`planSession` prescribes against. `muscleShares` splits a set across everything
that helped, weighted by recruitment — right for a heat map, wrong here.
Crediting a bench press against a triceps target would let somebody go a month
without ever being told their triceps are untrained.

---

## ADR-0041 — Four corrections from using the app

**Status:** accepted · **Date:** 2026-09-07

Small changes, but three of them carry a decision worth writing down.

### Search tolerates typos, with Damerau rather than Levenshtein

Typing "dumbells" returned an empty screen. Postgres never had this problem —
its trigram index is forgiving by construction — so the offline path was
quietly the weaker of the two, and an empty result set for a real word is a
failure people blame the catalogue for rather than their spelling.

A `fuzzy` tier now sits below `substring`, so a spelt-correctly match can never
be displaced by a guess.

**Damerau, not plain Levenshtein.** Plain Levenshtein charges *two* edits for a
transposition, so "brabell" is two mistakes from "barbell" and falls outside a
one-edit budget — and swapping two adjacent letters is the single most common
way anybody mistypes a word. Counting it once is the difference between
tolerating real typos and tolerating only the tidy ones.

**Nothing under four characters is fuzzy-matched.** At three, a budget of one
turns "row" into a match for "rows", "raw", "bow" and "how" — every short word
in the catalogue at once, which is worse than no result.

The distance is computed only far enough to answer "is it under budget": a row
whose best cell already exceeds it cannot recover, so the work collapses to a
band around the diagonal.

### "Do I need a gym" is a separate filter from "which equipment"

`ExerciseFilter.kit` is coarser than `equipmentIds` and answers a different
question. Somebody training in a park does not want to tick eight pieces of
equipment off a list to say *nothing*; they want one control meaning **me and a
bar to hang off**.

It filters on `equipment.category`, so a **pull-up counts as bodyweight even
though it needs a bar** — the distinction the taxonomy already draws, and the
one a street-workout lifter means.

The control is a real `<input type="range">` with three stops rather than divs
with pointer handlers. That is the whole accessibility story for free:
announced as a slider, arrow keys work, platform touch behaviour inherited,
draggable on a phone without a line of gesture code. The labels double as
buttons, because hitting an exact stop with a thumb is fiddly and the label is
already sitting there naming the thing.

### The goal picker is a headline until it is being considered

Four cards each carrying a paragraph and a pace range was a wall — everything
on it true, none of it read. Each card is now one line, and the description and
the expected pace arrive on the card that is **chosen or suggested**, which is
the only one anybody wants them from.

The cards are staggered in by 45 ms each. A screenful arriving at once reads as
a page that dumped itself on you; dealt out, it reads as one being handed over.
240 ms and eight pixels — long enough to feel, too short to wait for — and the
existing `prefers-reduced-motion` block flattens it to nothing, which leaves
the content exactly where it was going anyway.

The link in also carries React Router's `viewTransition`, which cross-fades the
two screens where the browser has the API and does nothing where it does not.

### The heat map now says what to do about it

A heat map answers "what have I trained" and stops, leaving the more useful
half of the question as an exercise for the reader. `suggestForNeglected` is
that half: the groups furthest behind their weekly target, each with one
exercise that trains it.

Scored by the same function that picks tomorrow's session, so the suggestion
under the model and the exercise in the plan agree. Two different answers to
one question would be worse than only having one.

**Silent below five sessions.** A cold shoulder after two workouts is not a gap
in somebody's training, it is a Tuesday.

---

## ADR-0042 — Four things that only show up in a gym

**Status:** accepted · **Date:** 2026-09-08

Everything here was found by using the app standing up rather than reading it
sitting down. None of it changes the schema; all of it changes whether the
logger is usable with a phone on a bench and chalk on both hands.

### The kit slider is drawn, not a styled range input

Superseding the last paragraph of ADR-0041.

The reasoning there was right and the outcome was not. `appearance: none` on an
`<input type="range">` strips the track along with the thumb, so what shipped
was a white lozenge floating over nothing. Styling the track back means
`::-webkit-slider-runnable-track` and its three vendor cousins, none of which
can hold the words — and the words are the control. A three-stop range input
also has no continuous position, so it can only cut between still frames.

The pill is now drawn and the drag is a pointer handler. **The range input
stays in the tree, visually hidden**, which keeps everything ADR-0041 wanted
from it: announced as a slider, `aria-valuetext` giving the word rather than
"1 of 2", arrow keys and Home/End. Both paths drive the same `value`, so they
cannot disagree.

Two numbers have to agree — which stop is selected and where the pill is drawn
— or the control lies: the pill sits over one word while another is
highlighted, and letting go makes it jump somewhere the finger never was. They
agree by construction, and `slider-track.test.ts` asserts it as a property
rather than trusting the paragraph that explains it.

The cells are `floor(fraction × stops)`, **not the nearest stop.** Nearest puts
the boundaries at the quarter points, so a tap 30% along lands on the first
word and selects the second.

### A wake lock is a state machine, not a flag

The Screen Wake Lock API is ten lines, and then those ten lines are wrong.

The browser **takes the lock back whenever the page stops being visible** — tab
switch, app backgrounded, screen off — and does not give it back on return. A
naive implementation works until the first phone call and never again for the
rest of the session, which is precisely the workout where it mattered.

And `request()` is async. If the workout ends while the browser is still
deciding, the lock arrives for a screen nobody is looking at and is never
released: the display then stays lit until the battery is flat.

Both are ordering bugs rather than API bugs, so the decision-making lives in a
plain controller with no DOM in it and the hook is a thin adapter. The test
drives every ordering, including the two that need a lock to arrive late.

**It does nothing on iOS.** The API is absent from Safari before 16.4 and from
every iOS WKWebView regardless of version, which includes the Capacitor build.
That is detected and skipped rather than papered over, and closing it needs a
native plugin.

A second effect, unplanned: the tick that drives the rest timer is a
`setInterval`, and a suspended tab does not fire one. A phone that sleeps is
also a phone that has not noticed rest is over.

### Haptics get no setting of their own

Both platforms already have one. Android routes `navigator.vibrate` through the
system haptics setting and iOS does the same for its native equivalent, so a
phone with haptics off stays silent without the app knowing anything about it.
A switch in Settings would mean a profile column, a migration, and a second
source of truth that can disagree with the first.

Three patterns, all short — a vibration long enough to be described as one
reads as a phone call. `alert` is the only one with any length to it, because
it has to carry through a pocket rather than through a fingertip already
touching the glass.

`android.permission.VIBRATE` is now in the manifest. Without it the WebView
still exposes `navigator.vibrate` and it silently does nothing: no error, no
prompt, no buzz.

**Nothing on iOS again**, for the same reason and with the same seam
(`fireHaptic`) for `@capacitor/haptics` to slot into later.

### Undo is a real delete plus the row in memory

Removing a set or an exercise was instant and permanent. Discarding a whole
workout asks first; deleting one exercise out of it did not — and the Remove
button was made *more* visible in ADR-0041, which makes a mis-tap likelier
rather than rarer.

**Not a confirm dialog.** It would ask on every removal including the
deliberate ones, and put a modal between a lifter and a list they are tidying
mid-set.

**Not a soft-delete column.** A tombstone would have to be filtered out of
every query that touches `session_sets` — volume, records, the prefill, the
review, the generator — and one missed filter is a set that silently counts
twice, forever, in a table that is meant to be the record of what happened.

So the delete is real and `removeSet` / `removeExercise` hand back what they
deleted. Restoring re-inserts it with **the same id and the same order key**,
which is the difference between an undo and a re-add: the exercise comes back
where it was rather than at the end. `is_completed` and `completed_at` are
written from the row they were read from, because they are a paired CHECK and a
restore that splits them is accepted locally and refused on upload permanently.

One at a time, deliberately. Removing twice leaves the first deletion done —
this is a grace period, not a history.

### Home knows when a workout is open

The landing screen offered "Start an empty workout" whether or not one was
running, which is the app forgetting the thing the lifter is in the middle of.
Coming back after a phone call meant tapping through to the logger to find out
whether anything was still there.

The open session now takes the top slot and the accent, and the wording has
edges worth testing: a session five seconds old must not say "0 min in", one
with nothing in it must not announce "0 exercises", and one left open overnight
must stop reading as an invitation to carry on — by then the useful action is
closing it, and the elapsed time being stored with it is already wrong.

---

## ADR-0043 — A personal record is a moment, and it is computed rather than caught

**Status:** accepted · **Date:** 2026-09-08

`personalRecords` in `progress.ts` already answered *what are my bests*, over a
window, for a screen somebody opens afterwards. That is the right shape for a
list and the wrong shape for the half-second it describes: by the time the
Progress screen is open, the set that mattered was three days ago. The app was
quietly filing away the most motivating moment in lifting.

### Computed, not caught

Nothing detects a record *happening*. `recordsInSession` takes the history and
the sets logged so far and says which of today's sets **are** records.

That is the same answer on every render, unchanged by closing the app and
coming back, and it cannot fire twice or miss one. A listener on the write path
would get at least one of those wrong: the logger re-reads after every write,
the loader can blink through a null, and a set can be un-ticked and re-ticked.

The one piece of state left is a set of already-congratulated keys, and it
exists only to stop the *haptic* repeating — not to decide what is true.

The moment itself is a **window rather than a timer**: a record is announced
while the set that set it completed under twelve seconds ago. The clock that
drives the rest timer already ticks every second, so there is nothing to
schedule and nothing to cancel. Reopening the app inside those seconds shows it
again, which is correct — it only just happened.

### Two kinds, not the three the table allows

`max_weight` and `estimated_1rm` are announced. **`max_session_volume` stays on
the Progress screen**, because it accrues: it gets beaten in the middle of an
ordinary third set, and announcing it there makes the badge stop meaning *that
lift was your best*.

At most one badge per set, and `heaviest` wins when a set is both. Two badges
on one row is two claims about the same lift, and the heavier one is what
anybody means.

### Four things that are not records

**A first attempt.** Every exercise would fire one the first time it was
logged, and a badge that appears for everybody on everything is a decoration.

**A tie.** Repeating a best is not beating it. This is the same rule
`personalRecords` applies when it keeps the earlier date on a tie, and without
it the badge stops meaning anything inside a fortnight — most people's second
set is their first set again.

**A lift whose past cannot be measured.** Pull-ups logged on a session with no
bodyweight snapshot have no number. "Heaviest yet" against an unknown past is a
claim rather than a fact, so the exercise stays silent for the whole session
rather than only for its first set.

**A warm-up**, on either side of the comparison.

### All time, not the window the chart draws

The Progress screen computes records over the twelve weeks it charts and
says so on screen, because "best in
three months" and "best ever" are different claims. A badge cannot carry that
qualification, so this one reads all of an exercise's history —
`completedSets({ exerciseId })`, which is already restricted to **finished**
sessions, so today cannot be its own baseline.

Within the session the running best is carried forward, so the second set at
the same weight is not a second record. It beat nothing; the first one did.

### `personal_records` stays empty

There is a table for this and it is still not written to. Records are derived
from `session_sets`, which is the record of what actually happened, and a
stored copy can only disagree with it — correct a mistyped 140 kg down to 40
and the table still says you lifted 140. Deriving is also what makes this work
offline, which Brief §5 requires: a personal record announced three days later
when the phone found signal is not a personal record, it is a newsletter.

The table is left in place because a future feature — records with a date on
them, shown on a timeline — would want persisted rows with `achieved_at`. That
is a different feature from this one.

### The badge does not fade with the row

A completed set dims to 60%, which is right for numbers already logged and
wrong for the one thing on the row explaining why it was worth doing. The badge
now sits outside the dimmed wrapper.

---

## ADR-0044 — The sculpt supplies the shape, the atlas supplies the anatomy

**Status:** accepted · **Date:** 2026-09-08

A commissioned ZBrush anatomy sculpt arrived. It is a beautiful figure and it
could not be dropped in, for a reason worth recording because it is the reason
*most* bought anatomy models cannot be:

726,631 vertices, 1,453,242 triangles, **no normals, no UVs, no materials**,
two auto-named groups, and one named subtool in the ZBrush file — `Eye_ball1`.
A connected-components pass finds five pieces: the body at 696,934 vertices,
and four blobs of about 7,500 that are the eyes. The musculature is sculpted
*into* a single welded skin.

`node-names.ts` needs a node per muscle to tap. There were none, and no
automatic split could make any: not by loose parts, not by polygroups, not by
material. The seams a lifter can see are sculpted grooves, not topology.

### The trade the model presents

The procedural body from ADR-0039 is the opposite object. It is uglier and it
is *made of* named muscles, because it is generated from origins and
insertions. So one has the shape and the other has the anatomy, and the useful
move is to put the second onto the first rather than to choose.

Every vertex of the sculpt takes the name of whichever procedural muscle is
nearest. Three passes, and the last two are the ones that matter:

1. **Nearest source point within a radius**, on a uniform grid.
2. **Majority vote over neighbours**, repeated. A raw nearest-neighbour pass
   gives a correct-looking body covered in confetti: two vertices a millimetre
   apart can have different nearest muscles wherever two run alongside each
   other, and a scatter of single-vertex islands is worse than a wrong label,
   because it makes the highlight flicker under a moving finger.
3. **Flood the rest along the surface.** Straight-line spreading would let one
   inner thigh claim the other, and a hand claim the hip it rests against.

The vote reads from a snapshot rather than in place, so the answer does not
depend on the order the decimator happened to number the mesh in.

**Declarative, not an event.** Nothing detects a label "being assigned". Given
the sculpt and the atlas, the function says what every vertex *is*. Rerunning
it is free and idempotent, which is what makes the fitting parameters
sweepable — and they had to be swept.

### Look at it, every time

Pass three paints the labels and renders the body, and it is not optional.
ADR-0039 was written after three rounds spent chasing rendering seams that a
GPU would never have drawn; the lesson was to calibrate the instrument before
trusting what it measures.

It earned its keep immediately. The report from pass two said
`wrist-extensors` had taken 5,540 vertices and `biceps-brachii` 116, which
reads as a broken arm — and sweeping the search radius from 6 cm to 30 cm
changed neither number, which reads as a broken search. The render showed a
front that was *good*: the pectoral heads follow the sculpted chest, the
rectus abdominis picks out the actual six-pack, the vastus medialis lands on
the teardrop above the knee. The counts were misleading because the forearm
label legitimately inherits the whole hand, and the arm was fine.

### What is not solved: a skin has no room for a deep muscle

The back is mottled — stable patches of trapezius, rhomboid, infraspinatus and
teres interleaved across the upper back — and more smoothing does not touch it,
which is the tell that they are not islands. They are what the source actually
says.

The cause is a decision made in ADR-0039 for a different object. The procedural
body floats deep muscles outward "far enough to leave a sliver showing",
because a bundle of separate tubes has gaps between the fascicles for a sliver
of rhomboid to show *through*. **A single closed skin has no gaps.** The cheat
has nowhere to go, so instead of a sliver between the trapezius fibres it takes
a patch out of the middle of the trapezius.

So the honest statement is: a skin surface can only be divided among the
muscles that reach it. Giving the sculpt a clean back means labelling it with
superficial muscles only, and reaching the deep ones some other way — a list,
or a layer toggle that swaps the procedural geometry back in. That is a
decision about the Learn tab rather than about geometry, and it is not made
here.

`teres-major` gets no vertices at all, for the same reason.

### The asset stays out of the repository

The repository is public (ADR-0019) and the sculpt is licensed (ADR-0009), so
`packages/anatomy/assets/licensed/` is ignored and the pre-commit hook refuses
it even under `git add -f`. Everything here is therefore written to be
**absent-by-default**: `build-model.test.ts` skips itself when the fitted input
is missing, so CI is green on a checkout that has never seen the model.

---

## ADR-0045 — Skin belongs to the belly, and only to what reaches the surface

**Status:** accepted · **Date:** 2026-09-09

ADR-0044 left the labelled sculpt with two faults: a mottled upper back, and
`biceps-brachii` holding 127 vertices out of sixty thousand. Both are fixed,
and neither by what looked like the obvious fix.

### Deep muscles come off the skin

A closed skin can only be divided among the muscles that reach it.

ADR-0039 floats deep muscles outward "far enough to leave a sliver showing",
which works on a bundle of separate tubes because there are gaps between the
fascicles for a sliver to show *through*. A single welded skin has no gaps, so
the cheat does not carve a sliver — it takes a patch out of the middle of the
trapezius.

`MuscleSpec.deep` now marks the five that are covered across essentially their
whole area: **rhomboids**, **teres-major**, **brachialis**,
**triceps-medial-head**, **semimembranosus**. The test is whether a lean,
muscular body shows the muscle at all. The infraspinatus stays superficial
because it genuinely does; the rhomboids under it do not.

Those five come out of the labelling source, and the skin is divided among the
remaining thirty-two — all sixty-four of their left-and-right parts get
geometry, where before two had none. They are reached instead by peeling the
skin away and showing the procedural body underneath, where every muscle is
already a separate object. The procedural body stops being a placeholder and
becomes the deep layer.

### The mottled back was mostly an illusion

More smoothing never touched it, which is the tell that those patches are
stable rather than noise. What settled it was rendering the same labels
collapsed into their `muscle_groups` row: **by group the back is clean** — a
coherent trapezius diamond, a coherent lat and erector region, clean deltoid
caps, clean hamstring bands.

The patchwork is upper against middle against lower trapezius, and lats against
infraspinatus against erectors. The heat map colours by muscle, and muscles in
one group are trained together and shaded alike, so a boundary inside a group
is invisible in practice. A boundary between traps and lats is not, and those
are in the right places.

`G7M_BY_GROUP=1` exists so this can be checked rather than argued about.

### Skin belongs to the belly, not the tendon

The bicep was the real fault, and the cause was not the one that looked
obvious.

**Two failed attempts, recorded because both were plausible.** The two figures
genuinely are in different poses — measured at the same height, the sculpt's
hands are 41 cm from the midline and the procedural body's are 27, about
thirteen degrees more abduction. Rotating the atlas's arms to match made it
*worse*: the bicep fell from 127 to 50, because swinging the arm out moved the
triceps into the sculpt's arm and the bicep further from it. Inflating the arm
about its own axis was worse again, since a straight shoulder-to-hand line
pushes the forearm muscles up into the upper arm; brachioradialis went from 358
vertices to 3,294.

Zooming in on the arm — which should have happened two experiments earlier —
showed the deltoid claiming the entire front of the humerus with the bicep as a
small leaf in the middle of it. The deltoid inserts a third of the way down the
humerus, and on a sculpt whose arm is 8 cm thicker than the atlas's, that thin
cord of **tendon** vertices was the nearest thing to the whole front of the
upper arm.

Nothing had to be invented. `buildTube` already records how much of every
vertex is tendon, for the colour blend. Excluding vertices above `maxTendon`
0.4 from the source quadrupled the bicep to 521 and put the deltoid back on the
shoulder, with every part still holding geometry.

The principle is worth stating on its own: **skin belongs to the belly
underneath it.** The belly is what changes shape when the muscle works and what
somebody means when they point at it. A tendon is a cord passing under the
surface on its way to a bone, and it should not own the skin it passes beneath.

### Look before transforming

Both failed attempts were arithmetic applied to a hypothesis formed from a
table of vertex counts. The counts were real and the hypothesis was wrong, and
one zoomed render settled in a minute what two sweeps could not. This is the
third time in this project that the instrument, rather than the thing being
measured, was the problem — ADR-0039 for the rasteriser, ADR-0044 for the
whole-body render, and here for the zoom level.

---
## ADR-0046 — The palette was the bug, twice, and the lumbar erectors were 18 mm wide

**Status:** accepted · **Date:** 2026-09-09

A reader looked at the group render from ADR-0045 and reported that the
abdomen and the thigh had been labelled as one group. They had not. `core` is
index 2 and `quads` is index 10, and the golden-angle hue generator put them at
0.236 and 0.180 — two yellows a shade apart.

Recoloured to match the printed anatomy charts everybody has already seen, so a
boundary can be compared against one rather than puzzled over. That immediately
exposed a second collision of the same kind: the chart uses two oranges for the
deltoid and the lat, and copying it literally made the border between them —
which runs right across the upper back — invisible. The lat is brown here, and
the adductors are pink rather than the chart's dark blue, which was a shade off
the hamstrings they share an inner-thigh border with.

**Both were the diagnostic lying about the data.** ADR-0039 was the rasteriser,
ADR-0044 was the whole-body render, ADR-0045 was the zoom level, and this is
the palette. Four times now the instrument has been the thing that was wrong,
and three of those cost a wrong conclusion before anyone checked.

### The lumbar erectors

Looking properly then showed something real. `erector-spinae` spanned x from
0.026 to 0.044 — an **18 mm** strip either side of the spine — against a
`gluteus-maximus` 34 mm thick whose origin reaches up to y = 1.086. On a
sculpted skin the glutes therefore took the lumbar region.

A real lumbar erector is 5 to 6 cm across and is the muscle somebody actually
sees on a lower back. The columns are now widest at the waist and narrow
upward, which is both what the muscle does and what settles who owns that skin.
Five fascicles rather than three.

This changes the procedural body as well as the labelling, and it improves it:
the lower back had a groove where it should have had two columns.

### What was not wrong

The glute boundary, which looked ten centimetres too high on the full-body
render, is right. It sits at the iliac crest, and the light-blue reaching up
over the hips is gluteus medius, which genuinely sits there. The core's lower
edge follows the inguinal crease rather than stopping short of it, which is
also right. Both were misread from a whole-body view at 760 pixels — the same
mistake as the palette, one step further on.

---
## ADR-0047 — A mirror reverses the winding, and Blender will not tell you

**Status:** accepted · **Date:** 2026-09-09

The sculpted body shipped inside-out. Every triangle in it faced inward, and
three.js draws front faces only — so the figure showed you the inside of its
own far surface, which reads as a body with no back.

The cause is one line. The sculpt's +x is the figure's left, so `fit.py`
mirrors x to put its right where `atlas.ts` says it is. **Mirroring reverses
the order a triangle's corners are visited, and therefore which way it faces.**

Five rounds of renders were made of that mesh and every one of them looked
correct, because Blender's EEVEE shades both sides of a face by default. The
defect is invisible to any renderer that does not cull, and it is the whole
picture in one that does.

`fit.py` now reverses each triangle as it writes it, and asserts the signed
volume of the result is positive. That number is the one fact that says whether
a closed mesh is inside-out — it came back as −0.092 m³ and is now +0.092 —
and it costs a second to compute against a render that cannot show the
difference at any resolution. The diagnostic render culls backfaces from now
on, for the same reason.

**Fifth time the instrument was the problem rather than the subject.** The
rasteriser in ADR-0039, the whole-body render in ADR-0044, the zoom level in
ADR-0045, the palette in ADR-0046, and the culling here. The pattern is now
clear enough to name: *a tool that is more forgiving than the target hides
exactly the faults the target will show.* Blender is more forgiving than
three.js about winding, so it hid a winding fault. The rule is to make the
instrument as strict as the destination before believing it.

### A closed skin is not a bundle of muscles

Two things in the viewer assumed the body had gaps in it.

`bodyForms()` — the skull, clavicle, sternum, kneecaps and the core underneath
— exists so that the spaces between muscle fascicles read as body rather than
as background. A sculpted skin has no spaces, so those forms do not show
through it, they sit **on** it: a clavicle laid across the chest, kneecaps over
the knees. `closedSurface` turns them off.

And the resting colour. The deep red is a muscle seen with the skin taken off;
on the skin itself it reads as a mannequin dipped in paint. A closed surface
gets clay instead, with its own heat ramp — the same three decisions, made
again for a different object.

### The caption

It said "the figure is a placeholder built from blocks" while the real model
was on screen. It now says which body is showing and what the other one is for.
Worth naming because it is the failure mode of every hardcoded status line:
nobody rereads a sentence that was true when it was written.

## ADR-0048 — Skin over no muscle, and two figures standing differently

Nine faults reported from the Learn screen, in one message: the traps included
the head, the rear delts ran down into the triceps, the abs reached the groin,
the wrist extensors covered the hands, the quads reached the groin too, the
soleus covered the front of the leg and both feet, the shin covered far too
little, and the calves were "funky".

They had two causes between them, and neither was a labelling error.

### Every vertex gets a label, including the ones that are not muscle

`transferLabels` gives every vertex of the skin a name, and the flood makes
sure of it — a vertex further from every muscle than the claim radius takes
whichever label reaches it first along the surface. That is the right rule for
a shoulder. It is a nonsense question for a skull.

So the answer came back as nonsense, and it was the largest thing in the file:

| label | vertices | what it actually owned |
| --- | --- | --- |
| `soleus_r` | 5618 | the whole foot, wrapping front to back, down to y 0.009 |
| `wrist-extensors_r` | 5534 | the palm and every finger |
| `sternocleidomastoid_r` | 2774 | the entire right half of the face |
| `upper-trapezius_r` | 1044 | the back of the skull, to the crown |

The soleus stops at the ankle and the sternocleidomastoid is not selectable, so
the whole face was silently dead to taps. None of that is a mislabelling. It is
the only answer available to a question that should never have been asked.

`FormSpec.bare` names the regions where the skin covers no muscle — head,
hands, feet, groin — and enters them in the cloud as claimants of their own.
They export as `skin_<region>`, render as part of the body, and never answer a
tap. Afterwards: `skin_head` 6103, `skin_foot_r` 4723, `skin_hand_r` 4091, and
the soleus is 700 vertices lying entirely behind the leg.

**A separate prefix, not a `muscle_` node the taxonomy happens not to know.**
Those two cases must not look alike. An unrecognised `muscle_*` node is a real
fault — geometry that highlights and then shows an empty exercise list — and
`checkModelContract` exists to report it. Filing the head under that heading
would put a deliberate part of the model in the one bucket that means something
is wrong.

**The bone landmarks inside muscle territory deliberately get no name.** The
clavicle, sternum, patella and olecranon are bare in life. A dead strip down
the middle of a chest teaches worse anatomy than a chest that runs over its own
sternum.

### Two bodies in different poses cannot be compared by distance

The second cause was registration. `fit.py` scales the sculpt to 1.8 m and
stands it on the floor, which is enough for a torso and not enough for a limb:
the atlas's arms hang close to the body and the sculpt's are held out in a wide
stance. At the shoulder the two agree within a couple of centimetres. At the
wrist the sculpt is **14 cm** further out, and the claim radius is 6 cm.

So from the elbow down there was nothing within reach, and both forearms and
both hands were assigned entirely by flood. That is why the wrist extensors
owned the fingers while the wrist flexors — the other side of the same forearm
— had 86 vertices, and why enlarging the bare hand form did nothing: it could
not reach either.

**The source moves out; the sculpt never moves.** The obvious version brings
the sculpt's arms *in* to the atlas. It works, and it is wrong: the sculpt is a
much wider figure, so an arm brought in far enough to meet the atlas's lands on
the sculpt's own hip. Measured, it put the gluteus maximus and the latissimus
dorsi out at x 0.36, claiming skin on a forearm. Moving the atlas's arm *out*
cannot collide with anything — it travels into empty space, and the atlas's own
hip stays fifteen centimetres from anything it might wrongly claim.

`align.ts` shifts the eight arm muscles and the hand form outward on a ramp
that is zero at the shoulder, so the arm pivots rather than slides and the
deltoids — which were always inside the radius — keep their skin. Arm parts are
named, not found by coordinate: on a figure where the obliques reach x 0.146
and the biceps starts at 0.148, a threshold is one bad number away from moving
half a lat into a forearm.

**The sign of the z shift was the whole of it.** Set forward, the wrist flexors
stood outside the front of the arm and claimed nothing at all. The sculpt's
forearm hangs *behind* the atlas's; its front face is at z 0.017 and the
flexors were at 0.018 to 0.056. The same mistake was in the shin, pointing the
other way: tibialis anterior sat at z 0.068 where the sculpt's shin front is at
−0.014, so the gastrocnemius wrapped round to take the front of the leg. The
shin now runs y 0.154 to 0.506 — from the ankle to below the knee — instead of
stopping at 0.360.

### A node is not a target

The measurements turned up something nobody had reported: `infraspinatus_r` had
**six vertices out of sixty thousand**. It is in the taxonomy, it is
selectable, it was exported, and `checkModelContract` passed — because the
contract asks whether a muscle has a node, and six vertices is a node.

That is the failure the contract exists to prevent, arriving through the one
door it does not watch. `MIN_SHARE` now fails the build for any part under a
tenth of a percent of the body, which is a patch a couple of centimetres
across; below that nobody selects it on purpose. The infraspinatus was crowded
out by the middle trapezius and the posterior deltoid because it sat 6 cm
inside the sculpt's back, at the very edge of the radius. Laid on the
infraspinous fossa where it belongs, it is 377.

**A sixth turn of the ADR-0047 pattern, in a new form.** Five times the
instrument was more forgiving than the target. Here the *check* asked a weaker
question than the one that mattered — presence instead of reachability — and a
weaker question passes for the same reason a more forgiving tool does.

### Naming

`rectus-femoris` was the only muscle still wearing its Latin name in the slot
meant for a name people use, next to "Shin", "Calf" and "Wrist extensors". It
is now "Front quad", not "Quadriceps": the quadriceps is the group of four, and
three of them are separate rows, so naming one head after the group would offer
"Quadriceps", "Outer quad" and "Inner quad" side by side as though the first
contained the other two.

### The resting colour

`explore` works by lighting one muscle and leaving the rest dark, so the
resting colour is a background. Against the old light clay a selection was a
change of hue; against the darker clay it is a change of hue **and** value —
the same reason the heat map's cold end sits down there.

## ADR-0049 — A feature that existed because the geometry needed one

"What is the point of the Look underneath feature? Why would a user ever use
that?"

The honest answer was that they would not. It existed to solve an
implementation constraint and was shipped as though it were a feature.

Five muscles are marked `deep` in the atlas — rhomboids, teres major,
brachialis, triceps medial head, semimembranosus. A closed sculpted skin has no
room for a muscle that never reaches it (ADR-0045), so they have no surface
geometry. They were selectable in the taxonomy, so something had to be able to
reach them, and a toggle that swapped the sculpt for the generated body was
that something.

Three things wrong with it, and the first is fatal:

**Discovery ran backwards.** Nobody taps "Look underneath" *hoping* to find a
rhomboid. You would have to already know rhomboids exist and are hidden — at
which point the model is not what you need. The control never said what was
under there.

**Two of the five had nothing to show.** The rhomboids and the teres major are
prime movers for no exercise in the catalogue, so the reward for finding them
was *"Nothing in the catalogue trains this as a prime mover."*

**It was not a peel.** The surface is the photoreal sculpt and the layer under
it is the procedural tube figure. They look nothing alike, so it read as
swapping to a different model rather than looking inside the same body — which
is the one idea the whole feature rested on.

It is gone. The five muscles keep their rows, their exercises and their share
of the heat map; they stop being tap targets, because there is nothing to tap.
`is_selectable` answers "should a tap select this", and the answer is now no.
Left true, the Learn screen would have told every user, permanently and
correctly, that five muscles have no geometry — and a warning that is always on
is not a warning.

### The larger thing the question turned up

Chasing the value of the peel meant asking what was behind it, and the answer
was that **eleven of the thirty-seven muscles in the taxonomy opened an empty
panel**: serratus, tibialis anterior, middle and lower trapezius, wrist
extensors, gluteus medius, adductors, infraspinatus, hip adductors, and the two
above. Tapping the shin said nothing trains it.

The exercises were there the whole time. The rhomboids are in eight of them,
the middle trapezius six, the gluteus medius four, the shin two. Every one of
those rows was in `exercise_muscles`, and the panel asked
`forMuscle(id, 'primary')` and threw the rest away.

**The specification was already written, in a test.** `seed.test.ts` has, in as
many words: *"The §6 Compound toggle shows exercises where the muscle is
primary OR secondary. A selectable muscle matching neither opens an empty
panel, which is a dead end the user cannot tell from a bug."* It then asserts
that no selectable muscle lacks both — and it passed, on every run, for months.

So a test was guarding an invariant that nothing consumed. It guaranteed the
data existed while the screen declined to ask for it, and it went green each
time it did so. That is a new shape of the ADR-0047 pattern: not an instrument
more forgiving than the target, but **a check that verifies the input to a
behaviour nobody implemented.** A passing test is evidence about the thing it
tests, and the thing it tested was the seed.

The panel now shows both roles, in a third section rather than merged: a
supporting muscle is a different answer to "what trains this", not a worse one,
and folding a face pull in among the rows would say otherwise. Stabilizers stay
out — holding a joint still while the lift happens elsewhere is not what
somebody tapping a muscle is asking about.

### One list, two ends

`deep` in the atlas keeps a muscle out of the skin labelling. `is_selectable`
in Postgres keeps it from being tapped. They have to name the same five, and
nothing in the build can check that they do: the taxonomy lives in a database
the anatomy package does not depend on and should not. So both ends are pinned
to an explicit list, and marking a sixth muscle deep fails a test that names
the migration it needs.

## ADR-0050 — Present, and unreachable

Five things reported from a session with the app on a phone. Two of them were
the same fault as ADR-0049, arriving again from a different direction: the
thing existed, and the way to it did not.

### The exercise that was already there

"Some exercises are missing, like skullcrushers and cable lat pullovers."

The skull crusher was genuinely missing. The cable pullover was not — it has
been in the catalogue since the first seed, as `straight-arm-pulldown`. It
could not be found because its aliases were `straight arm pushdown` and `lat
pushdown`, so a search for *pullover* — which is what everybody calls it —
matched nothing at all, and `popularity_rank: 180` put it near the bottom of
every list it appeared in.

The row was right. The words were wrong. It keeps its name, because renaming a
thing people have already learned is its own cost, and gains the words people
reach for.

That is twice now — the supporting exercises in ADR-0049 and this — that a gap
in the app turned out to be a gap in the *route*, not in the data. Worth
naming, because the two look identical from the outside and the fixes are
nothing alike: one is a query, one is a synonym, and neither is "add the thing
that is missing".

### Popularity is the wrong answer to a narrowed question

Filtering the library to Biceps opened on Pull-Up, Lat Pulldown and Barbell
Row, with the curl fourth. Every one of those does train the biceps, and the
order was pure `popularity_rank` — a fact about the catalogue as a whole, asked
of a list that was no longer the whole catalogue.

A filtered list now ranks by how the filtered muscles are actually involved:
prime movers before supporting muscles, then by recruitment weight, and only
then by popularity. The unfiltered list is unchanged, because with no muscle in
the question there is no relevance to sort by and popularity is right again.

### While it has focus, the field belongs to the typist

The weight stepper could not be typed into. It was controlled straight from the
number — `value={value.toFixed(1)}` — so entering `5` put 5 in the parent,
which came back as the string `"5.0"`. That is a different string from the one
in the box, so React rewrote the field and dropped the caret at the end; the
next digit made `"5.00"`, which parses to 5, which renders `"5.0"`.

The field could not reach 50. Every digit after the first was swallowed by a
decimal point that arrived uninvited.

A keystroke now starts a draft, the draft is what shows, and formatting happens
on blur. Two rules came out of writing the tests and neither was obvious:
an **empty** box is not zero — `Number('')` is 0, and clearing a weight to
retype it used to silently set it to zero — and a **half-typed** number is not
a mistake, so `"-"` and `"1e"` leave the value alone rather than reporting NaN.

### A greeting with nobody in it

`profiles.display_name` has existed since the first migration, with a
repository that trims it, blanks it back to null and has tests for both. Nothing
in the app ever wrote to it. So it was null for every user, and the home screen
— which showed the name *instead of* the greeting — fell through to
"Bienvenue" for everybody and put the account's email address underneath.

A column, a repository and a test, and no way in. The greeting now joins the
name rather than being replaced by it, the email moved to the account card
where "whose account is this" is actually asked, and the You screen finally has
the field that fills it in.

### The chest ended above the pectoral

Measured on the sculpt, `pec-major-sternal` dominated down to y 1.30 and had
lost the surface entirely by 1.24 — a hand's width above where a pectoral
actually ends, with the abdomen holding the lower chest. The sternal origin
runs to the sixth costal cartilage, not the fourth; extended there it is 898
skin vertices rather than 645, and the abdomen starts at the inframammary line
where a chart puts it.

## ADR-0051 — Ask at the start, and never redirect between the two

Everything the coaching loop runs on — an age, a height, an activity level, a
goal — was askable only on the You screen, which is a screen most people never
open. So the generator picked starting weights for a person who did not exist,
and the greeting had no name because nothing had ever asked for one.

The questions now come once, when the account is new: name, age, sex, height,
activity, country, goal. One per screen, with the step in the URL — the same
reason the library's filters live there, so a phone's back gesture means "the
previous question" rather than "leave".

### Onboarding replaces the app; it does not redirect to it

The obvious shape is a route guard that redirects to `/welcome`, and it has a
race that is invisible until it bites.

`useCatalogue` deliberately does not report `loading` on a re-read — flashing a
spinner over data already on screen is worse than useless. So in the moment
after the last question writes `onboarded_at`, a guard is still holding the row
that says it is null, and it redirects. Somebody who has just answered the
final question lands back on the first one.

Swapping *which routes exist* has no such moment. `Gate` renders the welcome
routes or the app routes; when the re-read lands, the app's routes are simply
what is mounted, and the stale `/welcome/goal` URL falls through to the
catch-all that already sends unknown paths home. The flow's last step therefore
navigates nowhere at all, which is the part that looks wrong and is right.

**It fails open.** Onboarding shows only when there is a profile row *and* it
says the questions are unanswered. A row that has not synced yet reads as null,
and treating that as "not onboarded" would offer a returning user a flow whose
writes have nothing to write to — and, on a device that never gets a
connection, lock them out of an app whose whole claim is that it works offline.
Being asked a moment late is the cheaper mistake.

### `onboarded_at` decides, not the answers

Deriving "finished" from whether every field is filled in would drag somebody
back through the flow months later because they cleared their name. The column
has existed since the first migration and nothing had ever written to it —
the third such column found in three sessions, after `display_name` and the
supporting-exercise rows.

### Sex is asked once

It changes the rates the app quotes back and nothing about the training given,
and it is the one answer the You screen does not offer to edit. The chips are
still shown to anybody with no answer on file, which is every account made
before this flow existed. Worth noting as a one-way door: there is currently no
route back from a wrong answer except a database edit.

### Age in, year stored

The flow asks an age because that is the number a person knows without
thinking; the column keeps a birth year because that is the fact that does not
go stale. The conversion is off by up to a year depending on the birthday,
which is the right precision for choosing a starting weight and the wrong one
for anything else — so the You screen goes on asking for the year itself.

## ADR-0052 — One question about age, and a model that reaches a phone

### A date of birth, asked the same way twice

The welcome flow asked an age and the You screen asked a year of birth.
Neither is wrong and having both is: somebody who answers 26 in one place and
reads 2000 in the other has to work out whether the app agrees with itself.

Both now ask for the date. It is also the only version of this fact that can be
used for anything else — a year cannot wish anyone a happy birthday.

`birth_year` is **not** dropped from Postgres. It holds the answers given
before the date column existed, and there is deliberately no backfill: turning
2000 into a date means inventing a day, and an invented birthday is worse than
none. The client stops carrying the column, `UNSYNCED_COLUMNS` says why, and
anyone who had only a year is asked again.

Held in UTC throughout. A date of birth is a date, not an instant, and reading
one back with local getters moves it a day west of Greenwich — a birthday
greeting on the wrong day and an age that flickers around it. `ageFrom` also
counts the birthday rather than subtracting years, which is a year of
difference for everybody who has not had theirs yet: on average half of them,
feeding straight into starting weights.

`app-schema.test.ts` caught both halves of this before it could ship — a
Postgres column that was neither synced nor explained, and a `date` type with
no agreed SQLite equivalent. It is the two-directional check earning its keep.

### The model was never shipped, and could not have been found if it were

Reported as "I still do not see the new 3D model on my phone". Two independent
faults, either of which alone was enough.

**It was never in a deployed build.** `apps/web/public/anatomy/body.glb` is
gitignored, correctly, and nothing in `pages.yml` fetched it. ADR-0009 said the
asset is fetched at build time; that had never been built. Every Pages
deploy — which *is* how the app reaches a phone (ADR-0026) — shipped without a
model and fell back to the generated body exactly as designed.

**And the URL was root-relative.** `/anatomy/body.glb` is right on a dev server
at the domain root and wrong everywhere the app ships: on Pages it lives under
`/g7m/`, so the leading slash asked the domain root for a file that is not
there. It is resolved against `document.baseURI` now, for the same reason
`base` is `./` (ADR-0027), and there is a test — this is invisible in
development and breaks only once deployed under a path.

### The filename carries a content hash

Not obscurity; anyone can read the manifest. Cache correctness.

`anatomy/` is deliberately outside the service worker's precache — megabytes,
optional, wanted by one screen — and kept in the runtime cache instead. That is
the right trade and it has a consequence: at a fixed URL, a device that has the
model never asks for it again. Rebuild the geometry, deploy, and every phone
that has opened Learn keeps the old body permanently. A hash in the name makes
a new model a new URL.

The installer refuses anything that is not a GLB before writing. An expired
signed URL answers 200 with an XML error document and a mistyped path answers
with a dev server's index page; both are valid files, neither is a model, and
writing one produces a build that looks complete and silently shows the
generated body.

### On the licence

The author's terms allow sharing, copying, remixing and commercial use, and
refuse redistribution — "selling or re-uploading the file" — and AI training.
Embedding the model in the app is squarely use in one's own project. Serving it
from a public site does make the file downloadable by anyone who looks, and the
hash does not change that: it is a cache key, not a lock. Recorded here so the
decision is visible rather than implied.

## ADR-0053 — Reading two observations together

`reviewTraining` reports facts, each true alone and each independent of the
rest. That left the reader to join them, and a stalled squat means three
completely different things depending on what sits beside it:

| beside it | what it means |
| --- | --- |
| training 1.4× a week against 4 | not training it enough |
| losing 0.9 kg a week | the deficit is doing this, and that is what a deficit does |
| showing up, weight steady | now it is the programming |

Same fact, opposite advice. `explain.ts` reads the observations a second time
and says what they mean together. Nothing new is measured.

This is also the answer to "what would the Claude layer have done". Narrating
these joins is what an LLM would have been for, and a template with the numbers
interpolated does it for nothing, offline, deterministically, and with tests.

### The rules that keep it honest

**One explanation per subject.** The three stall causes answer the same
question, so exactly one may fire — attendance, then fuelling, then
programming, because each is a more basic cause than the next. Somebody
training once a week *and* cutting hard is told about the attendance.

**Absence of evidence is not evidence.** No `pace` observation means there are
no weigh-ins, not that the weight is steady. "It is your programming" therefore
requires a `pace` observation to *exist* and show no meaningful loss. With no
weigh-ins the honest output is no link at all — and that is a test.

**The signed rate, never the verdict.** This is the trap the feature would
otherwise have walked into. `verdict: 'fast'` means losing quickly on a cut and
*gaining* quickly on a bulk; only the first can stall a lift. Reading
`perWeekKg` directly makes the rule mean one thing regardless of goal. A rule
keyed on the verdict would have blamed a surplus for a stall, and — worse —
missed the most common case there is, because losing at exactly the rate that
was asked for still flattens a lift.

**A link speaks for its subject, not for its evidence.** "Your squat is stuck,
and your weight explains it" above "your squat has not moved" is one thing said
twice. The stalled lift is dropped from the list; the weigh-in trend stays,
because that is what lets somebody check the working instead of taking the
app's word.

**It explains, it never diagnoses.** "Usually", "most of", "worth" — a stalled
lift beside a fast cut is very probably the cut and is not certainly the cut.
ADR-0035 still holds: these are about training and fuelling, never about a
body.

**An expected stall is not a warning.** `stall_from_deficit` is toned neutral.
Printing the thing that is going to plan in red tells somebody their plan is a
problem.

### Empty is the common answer

Most weeks contain no pair worth joining. Inventing a connection to fill a card
is how an app teaches somebody to stop reading it.

## ADR-0054 — A sign-out has to hand the device over

Reported: training logged on one account, a sign-out, a sign-in on a second
account, and on returning to the first the data was gone.

`signOut` was one line — `supabase.auth.signOut()`. It did neither of the two
things a sign-out on this architecture has to do.

### The write queue is not per user

PowerSync keeps one local database and one CRUD queue for whoever is signed in.
A set logged by one account and not yet uploaded is still sitting in that queue
when the next account signs in, and is then sent **with their token**.

Postgres refuses it, correctly — the row carries a `user_id` that is not
theirs, and row level security is doing exactly its job. `classifyUploadError`
reads the 42501 as permanent, which it also is: retrying cannot help, because
the identity is wrong rather than the network. So the batch completes and the
write is discarded.

Every part of that chain behaves as designed. The fault is upstream of all of
it: a queue belonging to one identity was still live when another arrived.

The first account then signs back in, the device re-syncs from the server, and
whatever never reached the server is gone from both.

### Drain, then clear

`handOverDevice` waits for the queue to empty before wiping anything.

If it drains, the local database is cleared and the next account starts on an
empty device — no leftovers of somebody else's training, and no queue that can
be uploaded under the wrong name.

If it will not drain — offline, or a server refusing — **nothing is wiped** and
the user is told how much is still on the device. Unsent work on a device is
recoverable by signing back in with a connection. Unsent work that has been
deleted is not. Given a choice between the two, the recoverable one wins even
though it leaves data on a shared device for longer.

`disconnectAndClear` had existed since Phase 2 for exactly this and nothing had
ever called it — the fourth column, flag or function found this month that was
built, documented, and never wired to anything.

### Polling the count, not watching the status

`SyncStatus.uploading` is false both when the queue is empty and when it is
full and failing, so it cannot answer "is there anything left". The count can,
and `getUploadQueueStats` is the only thing that reports it.

### What this does not fix

Whether it is what destroyed the reported data is not established. If those
sets had already uploaded, they are still in Postgres and something else is
keeping them from coming back. The distinguishing check is whether the rows
exist server-side, which needs the database rather than the code.

## ADR-0055 — The database has an owner, and it is checked on the way in

ADR-0054 fixed a sign-out that neither drained nor cleared. The server then
showed what had actually happened: **the data was never lost.** Eight sessions
sat in Postgres for the account that appeared to have none.

So the upload path was fine and the fault was on the way back down. Three facts
account for it together:

* there is one SQLite file, `g7m.db`, for every account that signs in here;
* PowerSync keeps its bucket checkpoints — its record of what it has already
  downloaded — inside it;
* nothing reset those when the account changed.

Across a change of identity a checkpoint is worse than stale. The arriving
account is told it already holds data it has never seen, so it never asks for
it. Training that is safe on the server does not come down, and from the screen
that is indistinguishable from training that was destroyed.

### Clearing on the way out is not enough

`handOverDevice` covers the tidy path. It does not cover a session that
expired, a sign-out that never ran, or — the case in front of us — a device
that is *already* in the bad state, where the fix cannot run until the user
performs the very sign-out they have no reason to perform.

So the owner is recorded outside the database and checked on connect. A
different account clears before syncing, and a device that is already wrong
heals itself at the next sign-in rather than needing to be handled first.

### It only ever acts on positive knowledge

Clearing when the owner is *unknown* would destroy unsent writes every time
storage was wiped, or a browser arrived without the record. An unrecorded owner
is therefore claimed, never acted on; only a recorded owner that differs from
the arriving one clears anything. The rule is four lines and has its own tests,
because the failure mode of getting it backwards is silent data loss on a first
run.

### Two guards, deliberately

Sign-out drains then clears; sign-in clears on a mismatch. Either alone leaves a
path open, and the overlap costs one `localStorage` read per connect.

## ADR-0056 — Two faults that only appeared once the app was used for real

### A held button stopped the moment the rest timer started

Press-and-hold worked on the first exercise of a workout and on none after it.
The difference was not the exercise. The first exercise is the one used before
any set has been ticked, and ticking a set starts the rest timer — a bar pinned
to the bottom of the viewport that re-renders its countdown every second.

Safari re-hit-tests a stationary finger when layout changes under it, and fires
`pointerleave` on the button the finger never left. The button treated
`pointerleave` as "let go", so every hold died within a second of the timer
running. It would have failed on the first exercise too, after its first set.

A hold now captures the pointer (`setPointerCapture`) and ends only on
`pointerup`, `pointercancel` or `lostpointercapture`. Under capture, whatever
is drawn over the button is irrelevant, and `pointerleave` is no longer a
reason to stop. This is the standard implementation of a press-and-hold
control; the first version should have used it.

### The review cut history at the wrong moments

"How it is going" reported one session on an account with ten. It measured from
the date of the goal in force, and goal decisions are append-only — so
onboarding, which asked every existing account for a goal, wrote a fresh row
dated that day, and everything logged before it fell out.

The narrow rule: **only a change to a different goal cuts history.** A cut's
sessions are not evidence about a bulk, and that is the whole reason the cut
exists. Restating the same goal is not a change, and neither is choosing a goal
for the first time — training logged before any goal existed was not done for
some other one. `goalChangedAt` returns null in both cases and the six-week
window is the only bound.

The first attempt at this walked back past restatements to the oldest row of
the same goal. That fixed the restatement and would still have cut every
session before a *first* goal — the exact case of every account that had never
opened the goal screen before onboarding. Checking the fix against the data it
was meant for, rather than against its own tests, is what caught it.

### A count that contradicted itself

The gate is *four sessions and twelve days*; the observation reported only the
sessions. Ten sessions in five days came out as "10 of 4 sessions logged".
`too_soon` now carries both dimensions and the copy names the one that is
actually short — and says how long is left.

## ADR-0057 — Three attempts at one button, and a clock that measured the wrong thing

### Hold-to-repeat, third time

ADR-0056 gave the stepper pointer capture, and holds then worked on the first
two exercises and failed from the third. No code distinguishes exercises by
position; the boundary is layout. On the reporting phone one exercise card is
about 770px, so the first two fit on screen and the third is the first that
has to be scrolled to.

On a scrolled page iOS reads a finger held still on a button as the opening of
a pan, and cancels the touch. Capture stops a `pointerleave`; it cannot stop a
`pointercancel`. `touch-action: none` is meant to prevent exactly this, and
WebKit honours it unreliably once a page has scrolled with a fixed layer on
screen. `preventDefault` on a native, non-passive `touchstart` is the
instruction it does not second-guess — non-passive because React registers its
own touch handlers as passive and ignores the call.

That cancels iOS's synthesised click too, which would have left the
press-then-click flag set for ever and swallowed the next keyboard press. The
flag is now cleared a task after `pointerup` instead.

**Why it took three attempts.** Every fix was reasoned from a report, because
iOS touch cannot be reproduced on the machine this is built on — desktop
WebKit with emulated touch has no UIKit gesture recogniser, which is the thing
deciding tap from scroll. That is the ADR-0047 pattern once more: the
instrument is more forgiving than the target. Each report narrowed it — "first
exercise only", then "first two only" — and each was right about what it saw.

### Training time is read from the sets

"13 sets · 2112 min" was a session left open for a day and a half. Duration
was `endedAt − startedAt`, which measures how long a workout was *open*.
`trainingMinutes` measures from the first ticked working set to the last, and
cannot be inflated by anything either side. It misses the warm-up before the
first set, which is the right direction to be wrong in. Both the list and the
detail screen read it, so they cannot disagree about one session.

### A session with nothing ticked is not a workout

They listed as "0 sets · 0 min", and they counted: Learn waits for five
sessions before offering advice, and five abandoned workouts met that with no
training behind them. `sessionSummaries` now reports only sessions with at
least one ticked working set. Nothing is deleted.

### Left for a decision

The live "elapsed" clock on the workout screen still counts from opening, so a
forgotten workout still reads as a day and a half. Closing it automatically, or
asking "still training?" after some hours idle, changes the workout flow and is
not decided here.

---

## ADR-0058 — A tab bar, and a home screen that is for training

**Status:** accepted · **Date:** 2026-09-12

### Context

Home was the Phase 1 proof that the stack worked: an account panel read over
the network, a sync panel of on-device counts, a storage panel and a panel
saying which shell and platform the app was in — under a column of links to
everything else. It did its job, and it was the first thing a lifter saw. There
was no navigation at all beyond it: every screen had a "Home" button back.

The redesign asked for a bottom bar with Home in the middle, a Profile tab, a
Settings tab holding those four panels, a Home led by the generated workout,
and a Progress screen that reads by the day of the week.

### Decision

**Five tabs: Learn · Progress · Home · Profile · Settings.** Home in the middle,
where a thumb rests, with the two screens opened most on either side of it.
Learn takes the fifth place: it is one of the three pillars, and the only one
that had no way in except a link on Home. The mapping from a screen to its tab
lives in `navigation.ts` and is tested — a deeper screen lights the tab it
belongs under, so the exercise library lights Learn and the metrics screen
lights Profile.

**Every screen has the bar except the workout.** The logger pins its own bars
to the bottom — rest timer, undo, "still training?" — and five destinations
under a thumb mid-set are five ways to leave a workout by accident.

**The four panels moved to Settings intact; their alarms did not move with
them.** Lost writes and a failing sync are the two messages the panels exist
for, and a warning that only appears on a screen somebody has to go looking
for is not a warning. `useSyncAlarm` feeds a banner on Home and a dot on the
Settings tab as well as the panel. The "Units" row became the units switch
itself: the row read the server's copy, which lags a local change by a sync.

**The update banner stands on top of the bar.** Keyed in CSS on the bar being
in the page (`:has([data-tab-bar])`) rather than on a route, because the banner
lives outside the router on purpose — it must work on the sign-in screen too.

**Today's workout is built in one place.** `useTodaysPlan` is what the plan
screen and Home's card both read, so the card can never promise a different
session from the one the plan screen lays out. The card starts the workout
directly with the generator's choices; the plan screen is where they can be
inspected and swapped. The "about 45 min" is `estimateSessionMinutes`: sets,
the rests between them and a changeover per exercise, rounded to five minutes.

**Dark mode is a switch that moves and changes nothing.** v1 is dark only
(Brief §10, and the header of `tokens.css`). The preference is kept on the
device — it is how a screen looks, not a fact about the lifter — and
`appliedTheme` answers dark whatever was chosen. That function is the seam a
light palette plugs into. The switch says light mode is coming, so nobody
reads it as broken.

**Kilograms or pounds is a real switch.** Every screen already converted at
the display layer (Brief §5); nothing let anyone choose. Two places still wrote
"kg" by hand and now convert: the running total on the workout screen and the
volume on a workout's detail. The latter also read "2.1t kg" past a tonne.

### Progress reads by period, and never points downwards

Weekly, Monthly and All time, from one read: everything the three need is
loaded when the screen opens and each view is arithmetic over it
(`periods.ts`), so switching is instant. A week and a month are drawn a column
per day; all time a column per month, capped at a year of columns while the
totals stay all time — the screen says "in the last 12 months" when it clips.

The comparison with last week is the part with a decision in it. On a Tuesday
this week is two days old, and "down 60% on last week" would be arithmetic and
a lie, said to everybody every Monday. So being ahead is stated with an arrow —
it cannot be undone — and a shortfall shows only last week's number, with no
arrow and no colour. "Same as last week" for two empty weeks is suppressed as
true and useless.

Bests moved to Profile and became all time; the Progress list was twelve weeks
and had to say so.

### Profile shows the body front and back, as pictures

The heat map on Profile is two still figures rather than one to turn. The
muscles people most often neglect — lats, glutes, hamstrings — are on the
back, and a single figure facing forward hides them until somebody thinks to
spin it. Still, too, because orbit controls claim every touch that lands on
the canvas, and this one sits in the middle of a scrolling page.
`AnatomyViewer` gained `view` and `interactive`: not interactive means no
controls, no hit-testing, no pointer events and rendering on demand.

Two things this found. The viewer paints any muscle it is not told is
selectable as resting skin, so a picture must still be given the taxonomy's
selectable list or the heat never shows. And the palette moved into
`palette.ts`, which imports nothing, so a screen can draw a legend in the
viewer's own colours without pulling three.js into the first chunk.

### Consequences

`sessionSummaries` takes `null` for no limit, which "all time" needs. The body
model is loaded once per page (`anatomy-model.ts`) rather than once per
screen, now that two screens draw it. The review's headings agree with plural
groups ("your glutes are behind").

Not settled here: the review calls a lift stalled when its top-set weight has
not risen, which misreads rep progress at a steady weight — the progression
the plan itself prescribes — and every bodyweight movement. It needs its own
change.

---

## ADR-0059 — A lift is judged by its new bests, on its own ladder

**Status:** accepted · **Date:** 2026-09-12

### Context

The review called a lift stalled when the heaviest effective load in its last
session was no more than in its first. That told people who were progressing
that they were stuck, three ways:

- **Reps did not count.** 80 kg for 6, then for 10, is the double progression
  the plan itself prescribes ("same weight, more reps"), and it read as "has
  not moved".
- **Bodyweight movements were weighed by the body.** A pull-up's effective load
  is mostly bodyweight, so twelve pull-ups at 80 kg ranked below six at 82 kg,
  and gaining weight read as getting stronger. The copy then said "Still 82 kg"
  about a pull-up — a sentence about the scale.
- **Only the ends were compared.** An early jump followed by a month of
  standing still read as "going up", and the plateau was never reported.

The stall advice also promised the plan would back the weight off, which it
does for barbell and machine lifts and never for bodyweight movements or holds.

### Decision

`lift-progress.ts` places every set on its exercise's own **ladder**: the bar
for an external lift, the belt for a weighted bodyweight movement, minus the
assistance on a machine, zero for bodyweight alone. Bodyweight is never on it.

A set **beats** another if it is higher on the ladder, or level with more reps.
Heavier for fewer reps counts — the step up after topping out a rep range is
the commonest progression there is — and lighter for more reps counts neither
way. Not an estimated one-rep max, which would rank 80 × 10 above 85 × 6.

A lift is **climbing** when some session set a new best after the first, and
**stalled** when its best has stood for three sessions and twenty days —
measured from the session that set it, not from the start of the window. A
plateau outranks an early climb: what a lift is doing now is the finding.

The observations and the links built on them carry sets, not kilograms, and
the copy says a set as a lifter would: "80 kg × 6 to 80 kg × 10", "6 reps to
11 reps", "8 reps with 20 kg of help", "60 s". Timed holds are flagged from the
catalogue (`trainedExercises` now carries `isTimeBased`). A bodyweight or timed
plateau gets advice that is true — an extra set, a slower rep, and the plain
statement that the plan does not change these.

Climbers are still ranked against each other, by an Epley estimate over the
ladder with one fixed bodyweight added back for bodyweight movements. That is
ranking only, never a claim on screen.

### Consequences

The review's lift observations can now agree with the plan: a session that
repeats the weight for more reps is progress in both. "Best" in the copy is
"best lately" — the review reads six weeks, and an older all-time best may
exist outside them.

---

## ADR-0060 — A calendar of the days trained

**Status:** accepted · **Date:** 2026-09-13

Home's "You" tile became **Calendar**; the numbers it led to are on Profile,
which has an Edit button into the same screen. The calendar shows the current
month only, by request — any other month, or any addition to the screen, is to
be asked about before it is built.

- **A day trained is a finished workout with a ticked working set in it** —
  `sessionSummaries`, the rule Progress already uses. A workout opened and
  abandoned is not a day trained, and one still running has not finished.
- **Filed by the day it started**, like every chart in the app, so a session
  past midnight is one day, not two halves.
- **Three states drawn three ways, so all can show at once:** a trained day is
  filled, today is ringed, the chosen day has a tile behind it. A day that has
  not happened is faint and cannot be pressed. A screen reader is told in
  words what the colours say.
- **The chosen day is in the address** (`?day=2026-09-10`), replaced rather than
  pushed: coming back from a workout lands on the day it was opened from, and
  the back button leaves the calendar instead of retracing every tap.
- The day's workouts show each exercise with the sets that were ticked, worded
  as the review words them (`describeMark`), with the full record one tap on.

Day and month names moved to `lib/date-words.ts`, shared with Progress, and
`dateKey` to `week.ts`, shared with `periods.ts`.

---

## ADR-0061 — A workout logged after it happened

**Status:** accepted · **Date:** 2026-09-13

The calendar gained month arrows (a year back always, further when the history
goes further), a summary line ("7 workouts · 4h 35m"), a count on a day with
more than one workout, and "Log a workout for this day" on an empty day that
has gone.

### A past workout is a source, not a date

A workout logged afterwards is a session like any other, except that nothing
about it is live: no elapsed clock, no rest timer after a tick, no "still
training?" (which would ask the moment it opened, the session having started
days ago), no reason to hold the screen awake. The app has to know which
sessions those are, and a date cannot say: a live workout begun at 23:50 would
turn into a past one at midnight. So `workout_sessions.source` gains a fourth
value, `past` — where the session came from — rather than a column, which
would have meant new sync rules for one fact.

**The migration must reach the database before the app does.** A `past`
session uploaded to a database whose CHECK refuses it is classified as a
permanent failure and discarded.

### Its times are the day's, not the typing's

`is_completed = (completed_at is not null)` is a CHECK, so a ticked set needs
a time. For a past workout the repository stamps every set at the session's
start and ends the session there too. The date is right, and every set sharing
one instant makes the duration read as unknown (`trainingMinutes` needs a
minute between first and last) instead of as the minutes spent typing. Progress
therefore adds no time for these, and the calendar says "Logged afterwards"
where a live workout shows its start time.

It starts at noon on its day, which keeps it on that date whatever the time
zone does on the way to the server, and it takes today's bodyweight as the
best guess there is. Only one workout can be open, so a past one waits for a
live one to finish and the other way round.

---

## ADR-0062 — The light theme is the same tokens, redefined

**Status:** accepted · **Date:** 2026-09-13 · **Supersedes:** the placeholder
switch in ADR-0058

`tokens.css` said a light theme would be the `:root` block overridden under
`[data-theme='light']`, and that is what it is. `applyTheme` sets the attribute
on the root element, sets `color-scheme` so the browser's own controls follow,
and updates the two meta tags the browser's chrome reads. Nothing that uses a
token knows which theme it is drawn in.

The palette is tested against the dark theme's rules, and one stricter: the
accent is used as small text (links, the lit tab), and the dark theme's orange
reaches barely 3:1 on white, so the light accent is a deeper #a84a28 that
clears AA on every surface and on its own tint, with white ink on it. The
danger button gets `--text-on-danger`, because the themes need opposite ink on
red, and the switch knob is white in both, as knobs are.

What cannot read a CSS variable gets a literal: the WebGL canvas takes the
theme's `bg-stage` (a warm light grey in light), passed by the app. The saved
theme is applied before the first render; `index.html` itself stays dark, which
is what the default is.

Kept on the device, not the profile: it is how a screen looks, not a fact
about the lifter.

---

## ADR-0063 — Plates on the bar, an estimate on the page, a weight at signup

**Status:** accepted · **Date:** 2026-09-13

**Plates.** Under each set still to be lifted on a barbell, the logger shows
what goes on each side, from the weight in the stepper as it changes. Standard
kit only: a 20 kg bar with 25–1.25 kg plates, or a 45 lb bar with 45–2.5 lb
plates for anybody logging in pounds. EZ and trap bars are left out because
they vary too much between gyms to assume, and a loading worked out on the
wrong bar is worse than none. Loading is greedy, heaviest first, which is how a
bar is loaded; it reaches every weight the steppers can, and a weight typed
between plates loads as close as it can from below and says what that makes.

**Estimated one-rep max.** Each exercise's page shows the Epley estimate from
the best set of twelve reps or fewer in the last eight weeks, the set it came
from, and the best ever when that is higher. Weighted bodyweight work counts
the bodyweight the belt hangs from; plain bodyweight and assisted work get no
estimate, since a push-up is not a lift of the whole body. Shown to the half
kilogram or the pound — an estimate does not get hundredths.

**Weight at signup.** The welcome questions never asked for a bodyweight, the
number pull-ups and dips are measured against and the first reading a weekly
weigh-in needs. It now follows the height, and the height and weight questions
each carry the units choice, since this is the first moment the app asks for a
number and somebody who thinks in pounds has no good answer in kilograms.

---

## ADR-0064 — "Download your data" is made from the device

**Status:** accepted · **Date:** 2026-09-13

GDPR gives everybody a copy of their data in a form another program can read
(Article 20). Settings has "Your data": one JSON file with every row the
account owns, table by table, labelled `g7m-export`, version 1.

**From the device, not the server.** The sync rules send this user every row
and every column the server holds for them — `UNSYNCED_TABLES` is empty and
no user table has an unsynced column — so the local database is the server's
copy plus whatever has not been uploaded yet. Reading it needs no connection
and no new server code. The one case where it is less than the server's copy
is a device that has not finished its first download, and the panel says so
when `hasSynced` is false.

**Readable without the app.** SQLite's `0`/`1` and JSON-as-text are turned back
into booleans and JSON (`EXPORT_COLUMN_TYPES`, kept honest by a drift test
against the migrations), and the exercises and equipment the rows refer to
travel with them by name, so a workout does not point at an unexplained id.
It is indented, so it can also be read in a text editor.

**Saved through the share sheet on a phone.** In an iPhone Home Screen app a
download link opens a full-screen viewer the app cannot navigate back from;
the share sheet (Save to Files, Mail, AirDrop) is how iOS saves a file. A
computer gets an ordinary download. The Capacitor Android build has neither
in its WebView and would need a native plugin — it is an unused debug build,
so that waits.

---

## ADR-0065 — Deleting an account is a database function

**Status:** accepted · **Date:** 2026-09-13

GDPR's right to erasure (Article 17) and both app stores require that someone
can delete their account from inside the app.

**Chosen:** `public.delete_my_account()`, `SECURITY DEFINER`, which deletes the
caller's own `auth.users` row. Every user table references it `on delete
cascade`, and so do GoTrue's identities and sessions, so everything goes in
one transaction.

**Rejected:** an Edge Function calling `auth.admin.deleteUser` with the
service role key — the documented route. It works, but it is a second thing to
deploy and a secret to hold, for an action the database can do on its own
terms. The function takes no arguments; the id is `auth.uid()`, read from the
verified JWT, so there is nothing a caller can pass to reach another account.
`EXECUTE` is revoked from `PUBLIC` and `anon`. `search_path` is empty.

It relies on the migration role being able to delete from `auth.users`, which
Supabase allows. The migration checks that and refuses to install otherwise,
so a platform change shows up as a failed `db push`, not as a button that
fails in front of someone trying to leave.

**On the device**, strictly after the server has succeeded: the local database
is cleared *without* draining the upload queue — the opposite of sign-out
(`handOverDevice`), and deliberately, since the queue belongs to an account
that no longer exists — the owner record is removed, and the session ends
with `scope: 'local'`, because the server has already dropped the tokens a
global sign-out would revoke. Any failure before that point leaves everything,
everywhere, as it was.

**Two steps, not a hurdle.** One tap opens the panel and the word DELETE
confirms it (any case: phone keyboards capitalise). No email, no waiting
period. Nothing about it can be undone, which is the only reason for the
second step.

**Found on the way:** deleting a *routine* that has workouts fails. The
foreign key `(routine_id, user_id) … on delete set null` would null `user_id`
too, which is `not null`, and the source check forbids a `routine` session
without a routine anyway. Deleting a user is unaffected — the sessions go in
the same cascade — and nothing in the app deletes routines yet. It needs a
decision when routines get a screen.

---

## ADR-0066 — A crash is a screen, not a blank page

**Status:** accepted · **Date:** 2026-09-13

React unmounts everything on an uncaught render error. On a Home Screen web
app that is a white page with no address bar to reload from.

**Where the boundaries are.** One inside the tab layout around each route,
keyed by the path, so a broken screen costs only that screen: the tab bar
stays, and leaving the route clears the error. The workout, which has no tab
bar, gets its own. A last one at the root catches the auth gate and the
router, and offers Reload, because there is nothing smaller to retry.

**What it says.** That the training is safe — it is on the device the moment
it is ticked, and mid-workout the screen says so about the workout — then Try
again, Go to Home and Reload, then a folded-away report to copy into a message.
The report has what, where (the hash route only, never the rest of the URL),
when, the user agent and the stack, and nothing that identifies the person.

**A stale build is not a bug.** A deploy renames the lazily loaded chunks, and
a page still running the old build fails to import them. Each engine words
that differently; they are matched, and the screen says the app has been
updated and offers Reload, which is the whole fix.

**Not caught, by React's design:** errors in event handlers and async code.
Those unmount nothing, and the screens already report their own (`useWrite`,
the sync alarm). There is no crash-reporting service — v1 costs nothing to
run — so the console and the copied report are the record.

---

## ADR-0067 — End-to-end tests run against a fake backend built on the real schema

**Status:** accepted · **Date:** 2026-09-13

The unit and schema tests cover the logic and the SQL. Nothing covered the
app as it is used: a real build, in a real browser, signing in, syncing,
logging a set and seeing it arrive. The bugs that hurt most here have lived in
the gaps between the pieces — the handover between accounts, discarded
uploads, a flow that never offered a weight — and only something that runs
all of them together can see those.

**Chosen:** Playwright, driving the production build (`vite build`, served by
`vite preview`) as a phone, against a fake backend in Node that stands in for
Supabase Auth, PostgREST and the PowerSync service over PGlite with every
migration applied. The app is unchanged: its ordinary environment variables
simply name the fake.

**Rejected:**

- **The real project, with test accounts.** It would put test data in
  production, secrets in CI, and results at the mercy of the network.
- **`supabase start` plus a self-hosted PowerSync in Docker.** It would be the
  most faithful option, but it needs Docker, which the development machine
  does not have. That would make the tests runnable only in CI, and every fix
  a push-and-wait. Worth revisiting if Docker ever arrives.
- **Mocking at the network layer in the browser.** It would test the app
  against responses written to match it, which is what a unit test already
  does.

**What keeps the fake honest** is that it is built from the production files
rather than a description of them:

- The schema is the migrations, so RLS, triggers and constraints are real.
- The buckets are `powersync/sync-rules.yaml`, read at start-up.
- The wire formats come from the PowerSync core and service sources:
  - NDJSON sync lines;
  - checksums the client validates;
  - `requests`-mode write checkpoints;
  - legacy timestamp rendering.

Anything it does not understand fails loudly rather than being approximated.
`e2e/README.md` lists what it does not do.

**Found on the way:** under these sync rules' edition, the service renders
`timestamptz` as `2026-09-13 10:00:00.123Z`, with a space, while the device
writes `2026-09-13T10:00:00.123Z`. Rows that have synced back therefore hold
the space form. Three repository queries compare timestamps as strings
(`planner.ts`, `history.ts`, `body-metrics.ts`). On the boundary day, a synced
row can sort on the wrong side of a window, because a space sorts before `T`.
It is narrow and has not been fixed here. The likely fix is opting the sync
rules into `timestamps_iso8601`, which needs a redeploy in the PowerSync
dashboard, so it is a separate decision.

---

## ADR-0068 — Timestamps are compared as time, and synced as the device writes them

**Status:** accepted · **Date:** 2026-09-13 · **Settles:** the finding in ADR-0067

A device held two spellings of the same instant:

- the app writes `toISOString()`, i.e. `2026-09-13T10:00:00.123Z`;
- the PowerSync service, under the sync rules' legacy edition, sent
  `2026-09-13 10:00:00.123Z`, with a space instead of the `T` and no fraction
  on a whole second.

A row that had synced back held the second spelling, and a row not yet
uploaded held the first. SQLite compares TEXT as text, and a space sorts before
`T`, so:

- A synced workout at 23:30 UTC was "before" a window starting at 22:00 UTC the
  same day. That is Monday midnight in Central Europe, so the workout fell out
  of the week it belonged to, and out of the planner's "since" counts and
  weigh-in ranges.
- `MAX(started_at)` and `ORDER BY started_at` could put a morning's unsynced
  workout after the evening's synced one.

Six repository tests reproduce these cases and failed on the old queries.

**Two fixes, because either alone leaves a gap.**

1. **The queries compare instants.** Every SQL comparison, ordering and
   MIN/MAX on a timestamp goes through `julianday()` (`instants.ts`), which
   reads both spellings and any number of fractional digits into one number.
   This keeps them right on a phone that still holds old rows, and against any
   future change of format. Aggregates that return a timestamp convert the
   number back to the app's ISO text. The tables are one user's rows, small
   enough that sorting on an expression rather than an index costs nothing
   measurable.
2. **The sync rules ask for the device's spelling.**
   `timestamps_iso8601: true` with `timestamp_max_precision: milliseconds`
   makes the service send `2026-09-13T10:00:00.123Z`: the fraction cut (not
   rounded) or padded to three digits, character for character what
   `toISOString()` produces. Once a device has re-synced, every row is spelt
   one way, and code that compares timestamps as text is right again. This
   takes a redeploy of the rules in the dashboard, and a changed rule set means
   devices download their data again, which is how old rows get re-spelt.

The end-to-end fake reads the `config` block from the same file and renders
either spelling, with a test pinning it to the service's behaviour.

**Not changed:** reading a value out. `readDate` uses `new Date()`, which
already reads both spellings.

---

## ADR-0069 — Cardio is gym machines, logged as bouts inside workouts

**Status:** accepted · **Date:** 2026-09-14

Decided with the user, question by question. The first version covers **gym
machines only**:

- treadmill;
- upright, recumbent, spin and air bikes;
- rowing machine;
- ski erg;
- stair climber.

Outdoor work and sports can follow on the same model.

**Inside workouts, not beside them.** A machine is an exercise, added like any
other: as a warm-up, a finisher, or the whole session. A cardio-only day is a
workout with only cardio in it, and it counts as a workout on the calendar and
in Progress. One history, and no second logger to maintain.

**A bout is a set.** It stores time, distance, speed, incline, level, watts,
floors, and the machine's own calorie figure, in new nullable columns on
`session_sets`. Its weight and reps stay at zero. Everything built for sets
keeps working unchanged: sync, undo, ordering, workouts logged for a past day,
and the export. Intervals are several bouts. Which fields a machine offers is
`BOUT_FIELDS` in `@g7m/core`, keyed by `exercises.cardio_kind`, because a
CHECK cannot see a set's exercise. The database ranges only refuse values no
machine could produce. The repository turns anything outside them into "not
recorded", so a typo loses one number rather than getting the whole bout
refused on upload and discarded.

**Kept away from strength, explicitly:**

- Machines have no muscle rows, so they are off the body map and out of the
  planner, which also excludes cardio by name.
- The logger and the workout page leave cardio out of volume, set counts and
  records by exercise kind, not by relying on the zeros.
- Progress's lift trends skip it.
- There is no one-rep max and no effort question.

**Calories are estimated, and the machine's figure wins.** The estimate uses
the best equation the bout's own numbers allow:

- **Treadmill:** the ACSM walking or running equation, from speed and
  incline. A decline is scored as flat.
- **Bikes, rower and ski erg:** the ACSM leg-ergometry equation, from watts.
  A rower or ski erg without watts gets them from its pace, by Concept2's
  formula.
- **Stair climber:** the ACSM stepping equation, from floors per minute.
- **Anything else:** a Compendium MET value for the machine, marked rough.

The estimate uses the session's bodyweight snapshot, so old bouts do not
change when the scale does. Resistance level never feeds it, because it is not
comparable between brands. A figure typed from the machine replaces the
estimate; it is stored, while the estimate is always worked out fresh. Only
cardio has calories; lifting has none.

**Time from a timer, or typed.** The timer keeps its start time in storage, not
component state, because the time on a machine is exactly when a phone sits
locked in a pocket. Elapsed time is read from the clock, so a phone that wakes
after twenty minutes shows twenty minutes. A workout logged for a past day has
no timer.

**Nothing in a bout disables during a save.** Leaving a box saves the bout.
The first version disabled the fields and the tick while saving, as the
strength row does. The browser test caught what that meant: typed digits were
dropped from the next box, and the tick right after typing was swallowed.
On an iPhone, tapping a button does not move focus first, so the tick would
have been swallowed every time. The strength row never saves on blur, so it
never met this.

**Distance units** follow the kg/lb setting (km or miles), except on rowers
and ski ergs, which are metres everywhere, as their monitors are.

**Not yet (by decision):**

- cardio in the generated plan;
- cardio records;
- the elliptical;
- heart rate;
- the Progress cards for minutes, distance and calories per week, which are
  the next step.

---

## ADR-0070 — Cardio on Progress: its own card, by the same columns

**Status:** accepted · **Date:** 2026-09-14 · **Follows:** ADR-0069

Progress gets a **Cardio** card under Volume, for the selected period:

- minutes on the machines, one column a day, or a month for all time, over
  exactly the columns the volume chart draws;
- the total, compared with the previous period;
- distance and calories for the period.

It appears once there is any cardio, so a lifter who never uses a machine
scrolls past nothing new.

**A card of its own, not a second series on Volume.** Volume is weight times
reps, and a treadmill has neither. The two can never share an axis, and
putting minutes beside kilograms would make one of them unreadable.

**Totals are sums of numbers already shown.** Calories are worked out per bout,
from the machine's figure where one was typed and otherwise at the bodyweight
the workout was logged at, the same figure the logger and the workout's page
showed. A week's total is therefore never a number somebody has not seen the
parts of. Distance adds every machine's distance in metres and shows it in km
or miles, so a rower's 2,000 m counts as 2 km there.

**A bout's time counts as training time.** Active time runs from a workout's
first ticked set to its last, so a workout of one 30-minute bout, ticked once,
read as zero minutes. A bout started its time before it was ticked, so the
workout's first moment is now the earliest tick minus that bout's duration.
Lifting workouts are unchanged, because their duration is empty.

**Lists say bouts, not sets.** A treadmill session of one bout read "1 set",
which sounds like a warm-up. Summaries count bouts separately, and the
Progress list and the calendar say "1 bout" or "4 sets · 2 bouts".

---

## ADR-0071 — Flags from the phone, the goal up front, and a chart you choose

**Status:** accepted · **Date:** 2026-09-14

**Flags are the phone's own emoji.** A country is stored as its two-letter
code, and a flag emoji is two regional-indicator letters (`HR` → 🇭🇷) that iOS,
Android and macOS draw as the flag. That means no images, no dependency, and
nothing to fetch offline, and the flags match every other flag on the phone.
Rejected: a bundled SVG set, which is a few hundred files to carry for a small
decoration, with licences and sizes to keep track of. Windows draws the pair as
two letters, so the app measures once on a canvas whether a pair renders as
one glyph, and on Windows shows a small tag with the code instead. The flag is
decorative and hidden from screen readers, since the country's name is always
beside it. It appears beside the name on Profile, on the From tile, and in
the country picker's options.

**The goal gets a card at the top of Profile.** It was a grey line under the
name, and changing it meant Edit, then a scroll past every measurement to a
link at the end. It is the one setting that decides what Home builds, so it is
now a card of its own:

- the goal, the days a week and since when;
- a Change button, or Choose when there is no goal;
- the whole card is one tap target;
- the goal screen returns to Profile when opened from there.

The goal left the numbers tiles, where it was a third copy.

**The progress chart shows the view you pick.** Weight lifted was the only
view. The chart's title is now a dropdown offering six views, each placed by
its workout's start over the same day or month columns:

| View | What it counts |
| --- | --- |
| Weight lifted | Weight times reps, over working sets |
| Sets | Working sets, warm-ups left out |
| Workouts | Finished workouts |
| Active time | The Active time card's figure, per column |
| Cardio time | Minutes on the machines |
| Calories | Cardio calories |

- **One function** (`chartBuckets`) builds every view, so no two can disagree
  about a column.
- **The choice lives in the URL** as `?chart=`, beside `?period=`, so Back and
  a reload keep it (ADR-0034).
- **The menu is built, not a native `<select>`,** because a select cannot hold
  the icons and one-line descriptions that make six options scannable. It
  keeps what a select gives for free: listbox semantics, arrow keys, Home and
  End, Escape and a tap outside to close, and focus back on the button.
- **The Cardio card keeps only its totals** (time, distance, calories), now
  that its minutes and calories by day are chart views.
- **The lifting history leaves bouts out,** so the Sets view counts sets. A
  bout is stored as a set, and would otherwise be counted as one.

## ADR-0072 — Achievements are worked out from the log, and celebrated once

**Status:** accepted · **Date:** 2026-09-14

**Fifty-two badges in four groups and one secret**, chosen with the user:

- **Milestones (12):** workout counts from 1 to 500, personal records, and
  total tonnage.
- **Strength clubs (15):** plates on the bar for bench, squat, deadlift and
  overhead press, the 500 kg / 1,000 lb total, three bodyweight multiples,
  and ten unassisted pull-ups.
- **Consistency (13):**
  - Gym Rat and No Days Off;
  - four week-streak badges;
  - Comeback Kid;
  - Early Bird and Night Owl;
  - Weekend Warrior;
  - New Year's Day, Christmas Day and 29 February.
- **Cardio & variety (11):** the first bout, a 2,000 m row, a treadmill 5K,
  distance totals, Everest, 500 kcal in a workout, all five machines, lifting
  and cardio in one workout, 25 exercises, and every muscle group in a week.
- **Secret (1):** training on your birthday, the only hidden badge.

Each has a catchy name and one line on what it takes. The catalogue and every
rule live in `@g7m/core` (`achievements`), tested without a database.

**Earned is worked out, never stored.** Every read derives each badge from the
training log, with the date of the workout that earned it. So:

- past training counts, backdated;
- a mistyped set that is deleted takes its badge with it;
- nothing can fire twice or be missed, as with `recordsInSession`.

Rejected: a table of earned badges written when something happens. It needs
an event for every way a badge can be earned. It keeps a badge for a set that
no longer exists. And it has to be backfilled for everything done before
achievements existed.

**The rules, where they needed deciding:**

- **The workout in progress counts** for what happens inside one: a heavy set,
  a record, a long row. The banner arrives at the bench. Counts of workouts
  wait for Finish.
- **Plate clubs are the round numbers of the lifter's units:** 60, 100, 140,
  180 and 220 kg, or 135, 225, 315, 405 and 495 lb. The same holds for tonnage
  (tonnes, or US tons of 2,000 lb) and the long distance (100 km, or 60
  miles). They are close in difficulty but not identical; a round number on a
  badge beats a converted one. 0.02 kg of tolerance lets a 225 lb bench
  (stored as 102.06 kg) count.
- **Barbell lifts only:** `barbell-bench-press`, `barbell-back-squat`,
  `conventional-deadlift` and `overhead-press`. Pull-ups and chin-ups count
  unless assisted.
- **Bodyweight clubs use the bodyweight on the day** (the session's
  snapshot). Progress towards one is measured against today's weight.
- **Records follow the logger's rules.** The first workout on an exercise sets
  the bar. A tie is not a record, and a set is at most one record.
- **A streak week is held to the goal in force when it ended.** Goals are
  append-only (ADR-0032), so a changed goal does not rewrite earlier weeks.
  With no goal, three days. The week in progress never breaks a streak.
- **Times of day come from the sets, not the workout's open time.** A workout
  logged afterwards has no real clock, so it never earns Early Bird or Night
  Owl.
- **A birthday on 29 February counts on the 28th** in non-leap years.

**Which badges have been celebrated is stored:** `profiles.achievements_seen`,
comma-separated keys, merged on write. It syncs, so no device announces a
badge another device already announced.

- **Text, not `text[]` or `jsonb`:** the device writes through PowerSync as
  SQLite text, and a JSON string would land in jsonb as a string.
- **A CHECK holds the shape the app writes.**

**The banner is loud for news and quiet for history.** A badge earned in the
last day, or while the app was open, gets its own banner:

- it drops in from the top with an overshoot;
- it wiggles once, and confetti bursts from behind the medal;
- it lifts away after about four seconds;
- a tap opens the badge on the Achievements screen (`?badge=`), and a flick
  up dismisses it.

Anything older — a year of past workouts on the first launch, or a badge
added in a later version — is gathered into one quiet line. More than three
new at once become a summary, not a parade. A badge is marked celebrated as
soon as it is queued. A banner lost to the app closing is a smaller mistake
than one that replays every launch. Nothing is judged until the profile has
synced, because it arrives in the same checkpoint as the log. Reduced motion
flattens every animation.

**The screen** is a badge grid in five sections:

- **Earned badges** are in their category's colour, with the date earned.
- **Locked badges** are greyed, with a progress bar in the lifter's units.
  Badges only a date can give show when that date next comes round instead.
- **The secret** shows as a question mark until it is earned.
- **Profile** shows the count and the three latest badges, and opens the
  screen.
- **The plate clubs' medal** is a barbell drawn with that many plates a side.
  The rest use emoji, which are colourful and need no artwork.

## ADR-0073 — The chart steps through weeks and months, and the phone comes first

**Status:** accepted · **Date:** 2026-09-14

**The progress chart steps back.** Weekly and Monthly get arrows either side
of a label, like the calendar's month: "This week", "Last week", "31 Aug –
6 Sep", "This month", "August", "December 2025". A sideways swipe across the
chart does the same on a phone: left to right is earlier, as a page turns.

- **Only the chart moves.** The workout and time cards above it stay on this
  week or month, with their comparison. The chart is where somebody looks
  back; the cards answer "how is this week going".
- **Back as far as the first workout, forward as far as now.** Beyond either
  end there is nothing to draw, and the arrow fades instead of disappearing,
  so the header does not shift. "Back to this week" appears once it is more
  than one tap away.
- **In the URL** as `?back=`, beside `?period=` and `?chart=` (ADR-0034), so
  Back and a reload keep it. A new period starts from now, since three weeks
  back is not three months back. An unreadable or out-of-range value is now.
- **One arithmetic.** `shiftWindow` moves a period's spans back by calendar
  weeks or months, never by milliseconds, so a week across a clock change is
  still Monday to Monday. `periodsBack` says how far the first workout is.
- **Every set is read once** when the screen opens, not just the last two
  months. Stepping should be arithmetic rather than a read per tap, and a
  year of training is a few thousand small rows.
- **The arrows are one component** (`StepArrow`), shared with the calendar.
- **Swipes use `touch-action: pan-y`,** so the page still scrolls vertically.
  Only a mostly sideways movement of more than 48 px counts.

**All time has no arrows.** It already shows everything, and "the all time
before this one" means nothing.

**Mobile comes first; desktop polish (Phase 8) is parked.** The phone is where
the app is used: at the rack, one-handed, offline. So the effort goes into
finishing that version before tuning anything for a mouse. The Tauri builds
keep building, and nothing is removed. Desktop is parked, not cancelled, and
comes back when the phone version is done. Until then, layouts are judged at
phone widths first, as the browser tests already are (a Pixel 7).

## ADR-0074 — The native shell: what the phone does that a browser cannot

**Status:** accepted · **Date:** 2026-09-17

The app is one web build. iOS and Android run it inside Capacitor, and this is
what the shell adds — the short list of things a browser genuinely cannot do,
and nothing else.

**Haptics, which is the one that matters.** `navigator.vibrate` does not exist
on iOS, in Safari or in a WebView, so on the phone the app is mostly used on,
every buzz did nothing: the rest timer, the ticked set, the personal record.
`@capacitor/haptics` asks the phone directly — a light tap for a set, the
system's own "that worked" for a finished workout, and a plain 400 ms buzz
when rest is over, which is the one that has to carry through a pocket.

**The status bar follows the theme.** Light text on the dark theme, dark on
the light one, and on Android the bar is painted `--bg-base` so the app does
not end in a black band.

**The splash screen leaves when the app is ready**, not on a timer:
`launchAutoHide` is off, and the app hides it once the session is known. A
timed splash is either too short — a blank screen while the database opens —
or too long, which makes a fast start look slow.

**Android's back gesture** goes back through the app's own history, puts the
app in the background at the top level (not exit: killing the process would
drop a queued upload), and does nothing at all inside a workout, for the same
reason the tab bar is hidden there.

**The keyboard shrinks the view** rather than covering the set being typed.

**Both apps are portrait only**, as the web manifest already asked: every
screen is built for a thumb on a phone held upright.

### Sign-in leaves the app

Google refuses to serve its consent screen inside an app's own WebView
(`disallowed_useragent`), and it is right to. So on native the app asks
Supabase for the URL without following it (`skipBrowserRedirect`), opens it in
the system browser, and registers `g7m://auth-callback` in both native
projects. The browser comes back to that URL, the system hands it to the app
as an event, and the code on it is exchanged for a session by hand — which is
what `detectSessionInUrl` does by itself in a browser, where the redirect
arrives as a page load. The URL is in `supabase/config.toml`'s redirect
allow-list; an unlisted value is not an error to Supabase, it is a silent
substitution of `site_url`.

### How it is put together

- **The web app does not import Capacitor at startup.** Every plugin is a
  dynamic import behind a platform check, so a browser tab downloads none of
  it. `platform.ts` already detected the shell for this purpose.
- **Nothing native is allowed to fail loudly.** A plugin missing from a build
  or an old WebView is a warning in the console, not a crash in a gym.
- **The decisions are separate from the calls.** `shell-rules.ts` — which
  haptic a buzz is, what back means on this screen, what colour the bar is,
  what a sign-in URL looks like — is pure and tested. `shell.ts` is the part
  that needs a phone and is therefore the part with no tests.

### The builds

A new workflow builds both on every push, apart from CI so that Gradle never
holds up a lint result:

- **Android** produces a **debug APK as an artifact**, installable on any
  phone without a toolchain. That is the app on a real device, today.
- **iOS compiles for the simulator** with signing off. It catches a broken
  `Info.plist`, a missing pod or a plugin that will not link. It cannot hand
  out an install — that needs an Apple Developer account, a certificate and a
  provisioning profile — so the Home Screen web app (ADR-0026) stays the way
  the app reaches an iPhone until that account exists.

**Rejected: a second codebase, or native screens for the hot path.** The whole
architecture is one build in five wrappers (Brief §4.1), and nothing found so
far needs more than a plugin.

### The artwork

Five SVGs in `apps/mobile/assets` — the icon, its Android foreground and
background, and a splash screen per theme — rasterised by `@capacitor/assets`
into both native projects and into `apps/web/public`, so the Home Screen icon
and the app icon are one mark rather than two that drift. `sharp` is pinned
newer than `@capacitor/assets` asks for, because its own version has no
prebuilt binary for the Node this repo runs; only the generator uses it and
nothing ships it.

## ADR-0075 — An iPhone build, from a Windows machine

**Status:** accepted · **Date:** 2026-09-17

The app's author has an iPhone and a Windows PC. Xcode runs on neither, and
the Android APK from ADR-0074 is no use to a phone he does not own. So the
question is how the iOS app reaches the one device that matters.

**CI builds an unsigned IPA on every push.** The macOS runner does a real
device build with signing switched off and packages `App.app` into an `.ipa`
— which is a zip with the app inside a folder called `Payload`, and nothing
more. That is the format every installer reads.

**Signing happens at install time, on the owner's computer.** Sideloadly or
AltStore on Windows signs the app with the user's own Apple ID and puts it on
the phone over a cable. It costs nothing, needs no Apple Developer account and
needs no Mac — the trade is that a free Apple ID's signature lasts **seven
days**, allows three sideloaded apps at once, and has to be refreshed by
running the installer again (the app's data survives).

**Rejected, for now: signing in CI.** Archiving and exporting a signed IPA
needs a distribution certificate, a provisioning profile and an App Store
Connect API key in the repository's secrets, and all three need the Apple
Developer Program at $99 a year. The day that account exists this becomes a
TestFlight upload — installs with no cable, builds that last ninety days, and
updates that arrive by themselves — and it is a small addition to the same
workflow rather than a different approach.

**Rejected: shipping only the Home Screen web app.** It still exists, it still
never expires, and it is still what ADR-0026 says. But it cannot buzz: iOS has
no `navigator.vibrate`, so the rest timer and every ticked set are silent
there, and it cannot keep the screen awake either. Those are the reasons the
native build is worth having on that phone, so it has to be installable.

**iOS 17 is the floor.** The offline database is WebKit's OPFS, tested from
iOS 17 up by the spike behind ADR-0026, so the deployment target says so
rather than letting an older phone install an app whose database will not
open. Capacitor's own floor is 14.

**The screen stays awake on iOS**, at last. The Screen Wake Lock API is
missing from every iOS WebView, so the web app could not hold the screen on
and a phone set down on a bench locked thirty seconds later.
`@capacitor-community/keep-awake` asks the system instead, and which of the
three implementations is used — the system flag, the web API, or nothing — is
one tested function.

## ADR-0076 — Three things the logger owed a lifter mid-set

**Status:** accepted · **Date:** 2026-09-17

**A ticked set is locked.** The row dims when it is ticked, and the steppers
under the dimming were still live: two taps rewrote the draft of a set that
was already saved, silently, because the tick is what writes and the field
only changes what the next tick would write. The steppers are disabled once a
set is ticked. Untick it to change it — which is the same gesture that already
undoes one.

**Dumbbells step by the rack, not by plates.** A rack is not a continuum. Most
metric racks run 2, 4, 6, 8 … and then, from the teens up, in halves: 12.5,
15, 17.5, 20. A fixed 2.5 kg offered 16.5 kg, which no gym has. So the step
depends on the weight in the field:

- an **even whole number** is on the twos ladder, and steps by 2;
- a **half** (12.5, 17.5) steps by 2.5;
- an **odd whole number** steps by 2.5 as well — 15 is a rung of 12.5 / 15 /
  17.5 and appears nowhere on a rack counting in twos.

Pounds keep their one ladder of fives. Barbells and machines keep the
plate-sized step they had; only exercises whose station is the dumbbell rack
are treated this way.

**The app says when a weight has become too easy.** Double progression is the
rule nearly every programme runs on — stay at a weight until the top of the
rep range, then add — and the logger was watching it happen and saying
nothing. Once every set of an exercise is ticked, if the **last working set**
reached the top of that exercise's rep range, a line appears under it in the
accent colour: *20 reps at 14 kg — try 16 kg next time*, with the next weight
worked out from the same rack ladder.

- **Never below ten reps**, whatever the exercise's range says. A triple at
  the top of a three-to-five range is a good set, not an invitation.
- **The last set only.** A first set of twelve and a third of six is somebody
  who found the weight, not somebody who beat it.
- **Not for plain bodyweight or assisted sets**: there is no weight to add to
  a push-up, and on an assisted machine more weight is less work.
- **A nudge, not a prescription.** Nothing is written, nothing is prefilled
  differently, and the lifter decides. It is one line, it arrives with a short
  animation and two slow pulses, and then it sits still.

Also in the catalogue: the **adductor and abductor machines**, which every
commercial gym has and which were the only direct work the adductors and the
side glutes could get — `hip-adductors` had no primary exercise at all, which
means a muscle group the generator could never prescribe and the body map
could never colour. The cable lat pullover was asked for too, and is already
there as `straight-arm-pulldown`, under that alias since the migration that
made it findable; a second row would be the same movement twice.

## ADR-0077 — A workout nobody came back to closes itself

**Status:** accepted · **Date:** 2026-09-17

A workout is opened, some sets are ticked, and then the phone goes in a bag.
The session stays open — through the evening, through the night, until the
next workout starts and finds one already running. The sets were never at
risk, but the workout had no end, so its duration was nonsense and the app
went on believing somebody was mid-session.

**After two idle limits, the app closes it.** The first limit is the one that
already asks "still training?" — thirty minutes without a ticked set, two
hours for cardio, where a treadmill hour is not idling. The second is the same
again. Answering "keep going" buys a full interval before the question, and
another before this.

**It is closed at its last ticked set**, not at the moment the app noticed. An
hour of a phone on a bench is not an hour of training, and every number the
app shows about a workout is read from its sets.

**The watcher lives beside the routes, not on the workout screen.** The
commonest way a workout is abandoned is the app being closed with it open, and
then nothing on that screen is running to notice. Wherever the app is next
opened, it finds the open workout, sees how long ago the last set was, and
acts. A session with nothing ticked in it is not touched: that is Home's
"you left a workout open" card, and closing an empty workout would announce
something that never happened.

**And it owns up to it.** The next launch shows a dialog in the middle of the
screen — what happened, why, and what was saved — with Okay, and a way
straight to the workout. Middle rather than a banner at the top, because this
is the one thing in the app that reports something done *to* somebody's data
without being asked. It is said once: the workout's id is kept on the device
until the dialog is agreed to.

**The "still training?" answer is written down** for the same reason. It used
to live only in the workout screen's state, which meant a reload asked again
immediately — and the watcher, which is not part of that screen, would have
gone on to close a workout that had just been answered for.

**What this is not.** Neither the question nor the closing is a notification:
nothing reaches a locked phone. That needs the native build's local
notifications, which is a plugin and a permission prompt, and belongs with the
rest of the native work rather than in front of it.

## ADR-0078: Screens load on demand, and Zod leaves the entry chunk

**Status:** Accepted · 2026-09-17

The entry chunk is what a phone downloads, parses and evaluates before it can
draw anything at all. It had reached 980 KB (295 KB gzipped), and the budget in
`service-worker/budget.ts` had been raised twice to let it. This is the pass
that brings it down: 980 KB to 700 KB, 295 KB to 213 KB over the wire, and the
budget to 780,000 bytes.

Three changes did it, and the measurements came first — from the build's own
sourcemaps, attributing every byte of the entry to the module it came from,
because guessing at this is how the 627 KB `three` regression shipped in the
first place.

**Every screen but Home is now behind `React.lazy`.** Fifteen screens were in
the entry so that somebody could look at one of them. Home is the exception
because it is where the app opens, and a fetch between the splash screen and
the first thing anybody sees would be a worse trade than the bytes.

**The screens behind the tab bar are fetched back during the first idle
moment.** Splitting alone makes the first paint cheaper and the first tap on a
tab more expensive, which is a bad bargain for a bar that is meant to feel
instant. `preloadWhenIdle` warms Learn, Progress, Profile, Settings and the
workout once the app is up and the database is open — after the things
somebody is actually waiting on, and long before a thumb reaches them. On a
phone with the app installed none of this is a network request at all: the
service worker precaches every built file, so what is being deferred is the
parsing, which is the part a slow phone feels.

**The fallback says nothing for 250 ms.** The chunk is nearly always cached and
the gap is a frame or two; a spinner would be a flash, and a flash between
tapping a tab and arriving at it reads as the app stumbling. It is inside the
tab layout, so the bar never blinks and the tab you tapped is already lit while
its screen arrives.

**A chunk that fails to load was already handled.** `crashKind` has read a
failed dynamic import as `stale-build` since the anatomy model was split out,
and the crash screen offers Reload, which is the whole fix. Splitting more
screens widens that path rather than opening a new one.

**The achievements catalogue is a chunk of its own.** Rollup puts a module
shared by two or more lazy chunks into their nearest common ancestor, which
for screens loaded from the router is the entry. That is the right default —
one request rather than two, for code needed either way — and wrong for this
one module: 15 KB of badge definitions, shared by the celebration watcher,
the achievements grid and Profile, parsed before the first paint by everyone
including the launches that never look at a badge, and growing with every
badge added. It is named explicitly in `manualChunks` rather than caught by a
pattern, because a rule broad enough to catch shared code in general would
put the parts of `core` that Home needs into a second request in front of the
first paint, which is the opposite of the point.

**Zod is gone from the web app.** It was 76 KB of the entry, and its whole job
was checking four environment strings that Vite bakes into the bundle at build
time and that never change afterwards. `env-check.ts` checks exactly what the
schema checked, reports every problem rather than the first, produces the same
message — and, being a pure function over a plain object, is covered by tests,
which the schema never was. Brief §3 asks for Zod at every boundary and that
still holds: when a boundary arrives that is untrusted, variable and
complicated — a response from the Claude generator — Zod belongs there,
imported by the screen that parses it rather than by the app's first line.

**What was left on the table, deliberately.** About 82 KB of the entry is
Supabase clients this app never calls: `createClient` builds a realtime client
in its constructor and statically imports the storage and functions clients.
Removing them means wiring `GoTrueClient` and `PostgrestClient` together by
hand, which means owning the auth storage key and the token refresh. Getting
that wrong signs every user out, and a Supabase patch release could break sign-
in on a phone with no way to debug it. That is a bad trade for 25 KB gzipped.

The next lever, if one is wanted, is `packages/db`: 46 KB of repositories are in
the entry because `useCatalogue` hands every screen the whole set, so the
bundler cannot tell which screen needs which. That is a refactor across every
screen rather than a chunking tweak, and it should wait for a reason better
than bytes.

---

## ADR-0079 — Routines hold shape, and the warm-up ramp is worked out rather than typed

Two features that were most of the way built before either was started, and one
decision each that is worth writing down.

### A routine holds movements and rep ranges, and never weights

`routines` and `routine_exercises` have been in the schema since the first
migration, with policies, a composite foreign key, `last_performed_at`, a
`routine_id` on `workout_sessions` and a CHECK tying it to `source = 'routine'`.
Nothing ever wrote to them. The shape of the tables had already made the
decision that matters: `routine_exercises` carries `target_sets`,
`target_rep_low` and `target_rep_high`, and **no weight column**.

That is the whole difference between a routine and a snapshot. A routine that
stored 80 kg would still offer 80 kg a year later, and the lifter would either
edit it every week or stop trusting it. Starting a routine therefore writes the
sets out through `nextSetTemplate` — the same prefill the logger and the
generator use — so the weights are whatever was last actually lifted. A routine
cannot go stale, because it never knew a weight to be stale about.

**`target_sets` counts working sets only.** A warm-up is preparation, not part
of the shape of a session; a routine built from a workout with four warm-ups in
it that then asked for four warm-ups next time would be wrong in a way nobody
would report. Same rule as the partial index in Postgres.

**Deleting a routine keeps the workouts it produced.** They happened. The
sessions are re-pointed to `source = 'manual'` with a null `routine_id`, because
`(source = 'routine') = (routine_id is not null)` is a CHECK and a stranded
session would be refused on upload and discarded.

**The children are deleted explicitly.** Postgres cascades; the local SQLite
through PowerSync does not enforce the foreign key, so leaving them would strand
rows pointing at a parent that no longer exists.

### The quick-access tile trades the 3D model for the routines

Home has room for four tiles and five things worth putting in them. The model
loses, once there is a routine to take its place, because the model has a tab of
its own in the bar at the bottom and a saved routine has nothing. Nothing is
lost and the more useful of the two is in front. Before the first routine is
saved the model keeps the slot, so the tile is never empty or explaining itself.

### The warm-up ramp scales with the load

`set_type` has allowed `warmup` since the first schema. The partial index
excludes it from counted volume, `prefill.ts` has a branch for staying in a
warm-up, `planner.ts` and `add-weight.ts` both filter it and three screens
render it. No UI could ever create one, so `prefill.ts:62` was unreachable in
production and every bar-only ramp set anybody logged counted as working volume.

The arguable part is the scheme, and the choice was between a fixed percentage
ladder and one whose length depends on the weight. **Fixed is wrong at the
bottom of the range**: 40% of a 40 kg squat is 16 kg, which is lighter than the
20 kg bar it would be loaded onto — a rung nobody can lift, offered
confidently. So the number of rungs comes from how many times the floor the
working weight is, where the floor is the empty bar for a barbell and the
smallest rack step otherwise. Five plates a side gets four rungs; a weight
barely above the bar gets none, and the button does not appear.

**Every rung is rounded down to a loading that exists** — pairs of the smallest
plate on a bar, the rack's own ladder for dumbbells. Down rather than to the
nearest, because a warm-up rounded up lands heavier than intended and the whole
point is arriving at the working weight fresh.

**The arithmetic happens in display units.** A plate kit is expressed in its own
unit: `LB_KIT.bar` is 45 *pounds*. Working in kilograms ramped an imperial
lifter to a 45 kg bar — more than twice the weight, silently, and only caught
because a test asserted the first rung. `warmupSets` converts once at the end.

**Only `external` load gets a ramp.** A percentage of "your own bodyweight" is
not a weight anybody can load. The honest warm-up for a pull-up is bands or a
lighter movement, which is a different feature rather than this one with a bad
answer in it.

**Warm-ups are prepended, not appended.** `addSet` puts a set at the end, which
is right for every set added by hand and wrong for the one case that arrives as
a block after the working sets are already prefilled. `prependSets` bisects
`orderKeysBetween(null, firstWorkingKey, n)` in one call — a loop of `addSet`
would put every rung at the same position.

### A row is either a number to type or a number to read, and never both

The ramp made an existing problem impossible to ignore: five generated rows
arrived as five full editors, each two steppers and a plate line tall, on a
screen that was already dense. And a ticked set kept its steppers too — dimmed
and disabled, which is the worst of both, because a control that still looks
like a control and does nothing when pressed reads as a broken app rather than
as a locked one. It was reported as "I can still press the buttons", which is
exactly what a dead control invites somebody to try.

So two kinds of row collapse to a single line — the set number, what was done,
and the tick:

- **A finished set is a record.** Untick to change it, which is also how it is
  deleted: the row opens back up and Delete is there. One extra tap for
  something that should be rare.
- **A warm-up is a prescription.** The ramp was worked out; nobody retypes it,
  they load the bar and tick. It keeps its plate line, which is the part
  actually read at the rack, and a Delete, since it cannot be opened up to find
  one.

The card now *shrinks* as a session goes rather than growing, which is the right
direction: the rows that still need attention are the ones that stay big.

The plate line moved inside the row's own tile. Floated between two of them it
read as a caption for the next set rather than a description of this one.

---

## ADR-0080 — BMI, against a band built for the body holding it

**Status:** accepted · **Date:** 2026-09-17 · **Phase:** 7

**Amends ADR-0035**, which refused BMI outright.

### Context

ADR-0035 kept BMI out of the app, and the reasoning was sound: two lines of
arithmetic that count muscle as excess mass misread exactly the person g7m
exists for. Somebody six months into a successful lean bulk would be moved from
"normal" to "overweight" by the same app that coached them there.

What that argument actually indicts is the **verdict**, not the ratio. The
ratio is a fact about a body. "18.5–25 is healthy" is a population average
quoted at an individual, and it is the half that libels lifters.

So the refusal was answered rather than repeated. The one thing that made BMI
unusable — one band for everybody — is the thing that is now computed per
person.

### Decision

**`bodyIndex` never quotes the textbook band at anybody.** It works out the
range 18.5–25 was meant to approximate for *this* body and reports the ratio
against that:

- **Age moves both ends.** The published age-adjusted ranges (Andres) run
  20–25 in your late twenties and 24–29 past 65 — about a tenth of a point a
  year, interpolated here rather than stepped, because a band that jumps on a
  birthday tells somebody their body changed overnight. Both ends, because
  being light is its own risk later in life, which is the half of that
  adjustment people leave out.
- **Training and activity move the top.** 0.35 per day a week trained, plus up
  to a point for a physical job, capped at 3. A trained man carries roughly two
  to three points more BMI than an untrained one at the same body fat, which is
  the entire reason the textbook band is wrong for this app's users.
- **Sex scales the lean allowance, not the ratio.** 0.6 for a female body, from
  the same fact `SEXES` is already documented with. It widens her range; it
  never narrows anybody's, and it never touches the number.
- **Nothing above 30 is ever called healthy**, however the adjustments stack.

**The number itself is never adjusted.** A "muscle-corrected BMI" would agree
with no doctor, no chart and no other app — a guess wearing a measurement's
clothes. The ratio is the ratio; what age, sex and training change is what
counts as healthy for the person holding it.

**Training days come from the goal, not from `activity_level`.** That column is
explicitly about the *other* twenty-three hours, and a desk-job powerlifter
answers "sedentary" to it truthfully. An allowance built from activity alone
would hand the least to the person who needs it most.

**Blanks make the band narrower, never wider.** Somebody who has answered only
weight and height gets the textbook range — the harshest verdict this can give,
and the right default for a body the app knows nothing about. Every further
answer widens it, and the tile prints the band beside the verdict so that
widening is visible rather than asserted.

### Still refused: an estimated body-fat percentage

The obvious formula (Deurenberg) is BMI with age and sex folded in — the same
measurement wearing a disguise. It inherits the muscle problem whole and then
hides it behind a decimal place that looks like it came from calipers: a trained
90 kg lifter at 180 cm comes out near 30% fat, which is not merely wrong but the
precise wrong ADR-0035 was written about. A range that admits it is a range is
the honest shape for this.

### Where the country went

The "From" tile left `Your numbers` to make room. A country is not one of
somebody's numbers, and the flag beside their name on the same screen already
says it — so the tile was a second copy of a fact, sitting in the one place on
Profile reserved for measurements.

It moved to where it is actually set. On the Edit screen it was a bare `select`
wedged between three text fields, reading as the least important thing there;
it now has a block of its own with the flag shown at the size it is worn, and a
hint that says what it does — the greeting is in that country's language.

The flag is decorative and `aria-hidden`, so with the tile gone the country had
no accessible name anywhere on Profile. There is now an `sr-only` country name
beside it.

### The way out of the Edit screen

It said **Home**. From a screen reached only from Profile — by Profile's own
Edit button — that is a way out of the app's settings rather than a way back to
what was being edited, and Home is one tap away in the tab bar regardless. It
says **Back**, and goes to Profile.

### Consequences

The tile carries the one verdict on the page, so it is the one detail line that
gets colour; everything else stays grey, or there would be nothing for it to
stand out against.

It waits for the goal row to be read before judging anything. Computed from a
goal that has not arrived, the first frame tells a lifter they are above their
range and then corrects itself — a blank that fills in is fine, a verdict that
changes its mind is not. The goal card already guards itself the same way.

The band is now time-dependent in a way nothing else on the screen is: the same
body drifts into a wider range as it ages. The browser test reads the band's
upper bound out of the text and asserts it *moved* rather than asserting a
literal, because a hard-coded 25.1 would quietly become wrong on a birthday
nobody is watching.

---

## ADR-0081 — The plate calculator, and what Learn stopped saying

**Status:** accepted · **Date:** 2026-09-18 · **Phase:** 7

### Context

`loadBar` has worked out what goes on a bar since the logger needed it, and the
logger prints the answer as a line of text under a set: "Each side: 25 · 15 ·
1.25 on a 20 kg bar". That is correct, and it is a sentence somebody has to
parse with their heart rate up.

There was also no way to ask the question outside a set — before loading, or
when the interesting question is whether the gym's kit can make the number at
all.

### Decision

**A calculator under Learn, at `/learn/plates`.** Not in the logger: the logger
already answers during a set, and this is the thing reached for when you are
*not* mid-set. Its own lazy chunk, deliberately not part of Learn's, so it
carries none of Learn's three.js.

**Coloured discs at their real relative sizes.** The competition colour code —
red 25, blue 20, yellow 15, green 10, white 5 — is what is painted on the
plates, so a drawing using it is read rather than decoded, and a shape checked
against the bar in front of you catches a mistake a list does not.

Three decisions inside that:

- **Cast-iron diameters, not competition bumpers.** On calibrated discs the 25,
  20, 15 and 10 are all 450 mm, and a drawing of them is four identical circles:
  true, and useless. Iron plates step down as they get lighter, which is what
  most gyms have.
- **Thicknesses are spread along the bar.** A real 25 is about nine times wider
  than it is thick, so four of them at true scale are one red smear with three
  hairlines in it. Both scales stay relative; only the relationship between them
  is stretched, and the screen says so.
- **The frame is fixed, not fitted.** A box that hugged its contents would
  rescale on every step of the weight — a lone 5 kg drawn as large as four 25s,
  and plates that *grow* as you take weight off. Fixing the frame keeps one
  millimetre the same number of pixels whatever is loaded, so adding a plate
  makes the stack longer instead of making everything else smaller.

**One end is drawn.** The other is the same one. Drawing both doubles the width
for no information and invites reading the list as the total.

### The dumbbell is a different kit, not a different screen

A handle is a very short bar that weighs a couple of kilograms, so it is the
same greedy loading with `DUMBBELL_KG_KIT`. The big plates are left out —
a 450 mm disc on a 200 mm sleeve reaches the floor before the handle is level —
and that omission is the point rather than a detail: it means the honest answer
is often *the weight cannot be made*. A rack has a 14 kg dumbbell; a handle
cannot build one, because 1 kg a side is less than the smallest plate there is.
`loadBar` already reported `short` for exactly this and nothing had ever shown
it, because a barbell stepper moves in pairs of the smallest plate and never
misses.

Fixed dumbbells off a rack need no calculator, which is why this is the loadable
kind or nothing.

**The plate colours and sizes live in `packages/core`.** None of it is a styling
choice: the code is printed on the plates and the millimetres are off real iron.

### What Learn stopped saying

Learn opened with five stacked paragraphs before the body it exists to show: an
error, a loading banner, an empty-catalogue notice, a model-contract report, and
a development counts line. Three of those were diagnostics, and one of the three
was shown to everybody.

Now: the error and the empty-catalogue notice, which somebody can act on, and
one development-only line carrying all the counts. "Loading the muscle
catalogue…" is gone entirely — it was a third banner for a second that the
model's own placeholder already covers.

**The muscle panel moved up.** It used to render last, below both footnotes, so
tapping a muscle put the reply off the bottom of the screen. The answer to a tap
belongs under the thing that was tapped.

**The instruction moved into the header** as the subtitle, which leaves the line
under the figure to say only the thing that changes — what the colours mean in
heat-map mode, and nothing at all in explore mode.

**The calculator is in the header's own slot** rather than a card in the column.
A row above the figure would make a tool the first thing on a screen about
anatomy; at the bottom nobody would find it.

### Consequences

The drawing is an `<svg>` with a `viewBox` and no height, so it takes the height
its aspect implies at whatever width it is given — no measuring, no resize
observer.

Labels sit on one baseline under the discs rather than following each disc's own
edge, which drew a staircase, and they are inked in the page's text colour
rather than the plate's: below the disc, a plate's white-on-red vanishes.

Each label is placed on the crescent of its plate that is still visible, since
the next plate along covers the middle. Centred labels sat underneath their
neighbour.

---

## ADR-0082 — The calculator draws a barbell, and only a barbell

**Status:** accepted · **Date:** 2026-09-18 · **Phase:** 7

**Amends ADR-0081**, which shipped the calculator a day earlier.

### Context

ADR-0081 drew one end of a bar, sideways, as overlapping discs. It was correct
and it read as a diagram of a loading rather than as a loaded bar. g7m has
low-poly plate and barbell models; the calculator was not using them.

### Decision

**Both ends, mirrored.** A barbell is a thing somebody recognises at a glance
and half of one is a diagram. The information is the same on both ends and the
recognition is not.

**Heaviest inside.** Big plates go on first, against the collar, and the small
change goes outside them. That is how a bar is loaded and how a loaded bar is
read: the outermost disc tells you what the last plate on was.

**The models themselves, composited.** Seven renders, one per plate, each a
1024-square PNG with the plate centred and the background transparent. Resized
to 512 and quantised to 128 colours on the way in: flat facets quantise without
banding, and all seven together come to 72 KB rather than 300.

Imported as modules rather than dropped in `public/`. `vite.config.ts` sets
`base: './'` so the same build works from a web root, a Capacitor bundle and a
Tauri shell; an absolute `/plates/25kg.png` would be correct in exactly one of
those.

**Seen from the side, not the front.** This is the thing the first version got
wrong. A plate on a bar is a tall narrow disc with its rim toward you, and
drawing the discs face-on turned the barbell into an axle with two wheels on it.
The models are rendered edge-on and needed no help.

**Three numbers measured off each file rather than guessed**, because two of
them decide whether the drawing is a barbell or a pile:

- `hole` — where the sleeve passes through. It sits right of the image centre by
  the width of the rim, and by a different amount on every plate. Centring the
  images instead hangs each one off the bar by its own error.
- `rim` — the modelled thickness, and the distance to advance for the next
  plate. Stacking by it is what makes the plates sit against each other the way
  the render does, at true scale with no exaggeration. The flat discs this
  replaced needed their thicknesses multiplied by five to read at all.
- `height` — the plate's diameter within the square, which sets the scale and
  keeps every plate at its true size relative to the others.

**The right end as rendered, the left end mirrored.** The models all face right,
so they belong on the right sleeve; the left end is the same group under a
`scale(-1 1)`. Reusing them unflipped would light the two ends from opposite
sides and read as two different bars bolted together.

**The bar stays vector.** It has to be any length — the plates cover most of the
sleeve and what shows past them changes with every weight — and a cylinder lit
from above is three stripes, which at this size is all a cylinder needs to be.

**A pound kit takes the same ladder by rank.** Six plates to the metric seven,
so a 45 wears the 25's art and a 35 the 20's. `LB_LOOKS` is ranked to match,
because a key naming a colour the bar is not wearing is worse than no key.

**The colours follow the models, not the IWF code.** ADR-0081 used the
competition code — white 5, red 2.5, chrome 1.25. That code belongs to
calibrated discs almost nobody trains on. A rack of iron runs black at the 5 and
greys below it, which is what the models are, so that is the scheme the app
knows. No two plates in a kit share a colour; a test asserts it.

### The dumbbell is gone

ADR-0081 argued a loadable dumbbell was the interesting half, because the honest
answer is often that the weight cannot be made. That was true and beside the
point: almost nobody trains on a loadable dumbbell, a rack of fixed ones needs no
calculator, and a mode picker charges every user a decision on the way in to
reach a question they were not asking. `DUMBBELL_KG_KIT` and `DUMBBELL_LB_KIT`
are removed rather than left unused.

`loadBar`'s `short` is now unreachable from this screen, since a barbell stepper
moves in pairs of the smallest plate. It stays in the core — it is still the
right answer for a weight typed by hand — and the screen no longer carries a
warning that cannot fire.

### Consequences

A full barbell is a wide object, so on a phone the plates are smaller than they
were when only one end was drawn. That is the trade being made deliberately: the
chip row under the drawing is what you count plates from, and the drawing is what
you recognise. The reference render has the same proportions at the same width.

The small change disappears into the sleeve on a heavily loaded bar — a 1.25 is
a grey disc a little wider than the grey sleeve it hangs on. That is what it
looks like on a real bar too, and the chip row is where it gets counted.

The shaft is compressed relative to a real bar. At true length the plates would
be a twentieth of the width of the screen.

The frame still holds one scale up to four 25s a side — a 220 kg bar — and gives
way past that rather than running the bar off the edge.

## ADR-0083 — An exercise wears the kit it needs

**Status:** accepted · **Date:** 2026-09-19 · **Phase:** 7

**Builds on ADR-0082**, which brought the first equipment render into the app,
and on the equipment square in the exercise list that followed it.

### Context

The exercise page opened with a back button, a heading and two chips on a flat
near-black page. It read as a document about a lift rather than as a page for
one, and the app now has a 3D bench that the list was already showing at 56px.

### Decision

**A hero render behind the title, for exercises that have one.** Full-bleed,
running up behind the status bar, about 45% of the screen. The title sits *on*
the bench — across the pad and frame, with the base still showing below it —
rather than in the space underneath, where it read as a caption under a
photograph instead of a title over one.

**One table for both surfaces.** `equipment-art.ts` maps an exercise slug to an
`{ icon, hero }` pair, and both the list square and the page hero read it. Two
tables would let a bench pick up a square in the list and keep a bare header on
its own page, which is the sort of thing nobody notices until it is everywhere.
Adding a piece of kit is one constant and one line; adding an exercise to kit
that already exists is one line.

**The fit cannot crop, by construction.** This started as `object-cover` on a
box of the right shape, which held until a real phone: the hero's height is 45vh
*plus the status-bar inset*, and a 59px notch makes the box narrower than the
art, so cover trimmed 31px off each side and cut the end off the bench.
Chromium reports a zero inset, so no amount of testing there would have shown
it. Two changes remove the class of bug rather than the instance. The inset is
no longer added to the height — 45% of the screen is 45% of the screen, notch
included — and the art is cut to 1.22, wider than any hero box can be, then laid
in at `w-full` with its natural height. Filling the width is then the only
outcome available whatever the inset does, and the slack lands at the top,
behind the status bar, where it is wanted.

**Three things do the dimming, and only one touches the image.** Opacity 0.5 —
lower than a backdrop would need, because the title sits on the bench rather
than under it — a short top wash for the status bar and the back button, and a
long bottom wash. The title takes its contrast from the third of those. Measured
on the rendered pixels: 7.6:1 for the title and 6.2:1 for the aliases in the
dark theme, 8.6:1 and 5.8:1 in the light one, and 5.9:1 for the worst a
two-line name reaches, which is up into the lit barbell. No text shadow, no
glow: the brief asked for the gradient to do it, and it can.

**The baked drop shadow is cut out of the asset.** The render ships with one:
pure black at partial alpha, made for a light backdrop. It is invisible on the
dark theme and a grey smear across the bottom of the hero on the light one. The
object is solid at alpha 255 and the shadow never is, so a threshold separates
them cleanly and the downscale rebuilds the edges. The bottom wash does the
grounding instead, in whichever colour the page is.

**The title's height is tied to `--hero-h`, not to pixels or a percentage.** It
has to land on the same part of the bench at every hero size. Pixels drift as
the hero grows; a percentage padding resolves against the *width* in CSS, not
the height, so it drifts too. One custom property sets the hero's height and the
title's offset from it.

**WebP for the hero, PNG for the icon.** Everything in `dist` is precached, so
a hero is bytes every install pays before it opens anything. At 1200px — three
times its display width — the same render is 243 KB as a quantised PNG and 51 KB
as WebP at quality 82, and it is shown dimmed behind a gradient, which is the
last place a lossless encode earns its size. The icon stays PNG: at 168px the
difference is under 10 KB and its sharp edges are the whole point. Both encoders
are in the WebView floor this app targets, Safari 17 and Chrome 96.

**Whether a page has a hero is read from the URL, not from the row.** The slug
is in the route and the table is keyed by it, so the right header renders on the
first frame. Reading it off the loaded exercise would draw the plain header and
then swap in a 400px image once SQLite answered — a jump on every visit.

### Rejected

**Parallax.** The brief offered it if it were smooth. Scroll-driven CSS
animations are not in Safari 17, the iOS WebView floor, so the only way to do it
is a scroll listener writing a transform every frame — jank on exactly the
mid-range Android this app is built for. The hero scrolls away with the page.

**A placeholder hero for exercises without a render.** Fifty-two of fifty-three
have none. A tinted empty frame at 45% of the screen is a much louder absence
than a heading, and the list square already had to solve the opposite problem —
there, a missing square broke the alignment of every row, so it got a fallback
glyph. A page has no row to line up with.

**Darkening the image further to win contrast.** The bench is black and grey on
a #1f1e1d page and has very little room before it disappears. The measurements
above are all from the gradient, with the image at the top of the brief's range.

### Consequences

The exercise page now has two shapes, and a screenshot of one is not evidence
about the other. The e2e test asserts both: full-bleed and exactly one `<h1>`
for the bench, plain header and no image for a dumbbell press.

A two-line name reaches up into the lit part of the barbell, which is the
weakest contrast on the screen at 5.9:1. It clears AA and would not clear AAA.
A name long enough to take three lines would reach further; none in the
catalogue does, and the title is balanced rather than ragged so the second line
carries roughly half.

The status-bar inset is not something Chromium can be asked for, so the e2e
check sets `--spacing-safe-top` by hand and shoots the hero at 59px, 47px and
0px. The composition is now identical at all three — the inset only changes how
much page shows above the bench — which is the property that was missing when
this shipped the first time.

The light theme shows the render much more brightly than the dark one, because
a dark object on cream separates by luminance where on near-black it barely
does. Both were checked; the light one is the livelier of the two.

---

## ADR-0084 — Three more pieces wear the kit they need

**Status:** accepted · **Date:** 2026-09-19 · **Phase:** 7

**Builds on ADR-0083.** The bench was the first render; the rack, the floor
barbell and the lat pulldown are the second, third and fourth keys into the
same `equipment-art.ts` map, made exactly the way the bench was — same
container, same sizes, same hero treatment, no new CSS.

### Assets

Each piece's Blender pipeline (`3d-models/`, outside this repo) already
produces a shadowless, trimmed-square `<name>_icon.png` and a 2048px
transparent `<name>_hero.png`, the same shape as the bench's. Turning those
into what the app ships is two steps, reverse-engineered against the bench's
own committed output rather than guessed, because no script for it was
checked in:

**Icon.** A plain downscale to 168px PNG — the source is already shadowless
and square, so there is nothing else to do. Diffing a fresh downscale of the
bench's own `bench_icon.png` against the committed `bench-press.png` (mean
per-channel difference under 4/255, PNG-recompression noise) confirmed it.

**Hero.** The source hero still carries a baked drop shadow and antialiased
edge pixels the bench's did not ship with. Zeroing the alpha of every pixel
that is not fully opaque removes both in one pass — the shadow is a soft
low-alpha gradient over a wide area, the object's own edge antialiasing is a
1-2px transition, and only the former survives at any reasonable cutoff.
What is left is cropped to the bounding box of the fully-opaque pixels plus a
fixed 50px pad, then downscaled to 1200px wide and encoded as WebP at quality
82 — the same numbers the bench uses. The same reverse-diff against
`bench-press-hero.webp` (mean difference under 5/255 on alpha, under 7/255 on
colour, the rest attributable to WebP's own lossy encode) confirmed the
crop and threshold, not just the resize.

Assets are named for the equipment, not the exercise, matching the bench:
`squat-rack.png` / `squat-rack-hero.webp`, `barbell.png` / `barbell-hero.webp`,
`lat-pulldown.png` / `lat-pulldown-hero.webp`.

### The hero box needed no new option

The rack and the lat pulldown are portrait (about 1:1.5) against a hero box
that is closer to square; the floor barbell is very wide (about 1.9:1). The
brief anticipated needing a per-asset framing override for one of them.
None was added: `object-contain` on a box that only constrains width and
max-height fits any aspect without cropping it, by construction, whatever the
ratio — the portrait pieces render narrower than the box, letterboxed left
and right; the barbell renders shorter, letterboxed above. Nothing outside
the image is ever trimmed, and the title's wash gradients span the full box
width independent of how much of it the art itself occupies, so contrast
holds either way. Checked on a 393×852 viewport for all three shapes before
deciding an override was not worth adding — see the "portrait or a very wide
render" case in `e2e/tests/exercise-hero.spec.ts`.

### The map's three rules

`overhead-press`, `barbell-back-squat` and `barbell-front-squat` are
primary-`barbell` in the database — `squat-rack` is only ever secondary
there — but get the rack's icon: what makes those three exercises distinct
from a barbell row is the rack the bar comes off, not what the bar is made
of. `barbell-row`, `barbell-shrug`, `barbell-curl`, `conventional-deadlift`,
`romanian-deadlift` and `barbell-hip-thrust` get the floor barbell. `lat-pulldown`
gets the lat pulldown; `pull-up` and `chin-up` do not, despite also being a
pull-toward-you movement, because the equipment is a fixed bar, not a
stack-and-cable machine.

**Two primary-`barbell` exercises stay on the placeholder.** `incline-barbell-press`
and `close-grip-bench-press` are pressed lying on a bench, the same family as
the flat bench press — a bare floor-barbell icon next to either would say the
wrong thing about what the exercise needs. They are not reassigned to the
new barbell render, and they are not folded into `BENCH` either, since that
render is a flat bench and neither of these is one. A full accounting of
every exercise against every equipment type, including this judgment call,
lives in `3d-models/EQUIPMENT.md` — outside this repo, next to the pipeline
that renders the pieces it tracks.

### Consequences

Ten exercises out of sixty-two now carry a render; the rest keep the
placeholder square. `exercise-icons.spec.ts` and `exercise-hero.spec.ts` each
gained one test — a second row for the icon join, and the portrait/wide hero
case — rather than a parametrised rewrite of the bench's own tests, so a
failure still points at one shape at a time.

---

## ADR-0085 — Four more pieces wear the kit they need, and the dumbbell gets one

**Status:** accepted · **Date:** 2026-09-21 · **Phase:** 7

**Builds on ADR-0083 and ADR-0084.** The leg press, the (hex) dumbbell, the
cable machine and the pull-up bar are the fifth through eighth keys into
`equipment-art.ts`, made exactly the way the previous four were — same
container, same sizes, same hero treatment, no new CSS, no per-asset framing
override.

### Assets

Same two-step pipeline as ADR-0084 (icon: plain downscale of the shadowless
trimmed-square source to 168px PNG; hero: zero the alpha of every
not-fully-opaque pixel, crop to the bbox of the fully-opaque pixels plus a
50px pad, downscale to 1200px wide, encode WebP q82), this time run through a
small Node/`sharp` script rather than by hand, since `sharp` was already a
devDependency. Reverse-diffed against the bench's own committed output before
trusting it on new assets: mean color difference of 5.1/255 on the icon and a
hero crop 22px taller than the bench's own — both close enough to attribute to
a slightly different edge threshold in an unreverse-engineerable original
script, not a wrong pipeline, and confirmed by eye on all four new heroes
before shipping (equipment fully in frame, no shadow fringe, title legible).

The dumbbell in `3d-models/dumbbell/` was rebuilt as a hex dumbbell but kept
its `dumbbell_icon.png` / `dumbbell_hero.png` filenames, so this is a new
`equipment-art.ts` entry, not a swap — no dumbbell render shipped in the app
before this entry existed.

### The map, by `3d-models/EQUIPMENT.md`

Straight from the equipment doc's "Done" buckets, one exercise-slug key per
row: **Leg press** — `leg-press` (1). **Dumbbell** — the twelve exercises
listed under it, including `dumbbell-pullover` from the later skull-crusher
migration. **Pull-up bar** — `pull-up`, `chin-up`, `hanging-leg-raise` (3);
`pull-up` and `chin-up` move off the placeholder they were on before this
piece existed. **Cable machine** — the seven cable-station exercises (3).
`seated-cable-row` stays off the map on purpose: it names a different,
not-yet-rendered seated row machine, not this dual-pulley functional trainer,
matching the doc's own judgment call. No exercise needed a judgment call
beyond what the doc already made.

### Consequences

Twenty-three more exercises carry a render — thirty-four of sixty-two now
(ADR-0084's own count of eleven undercounted itself by one as "ten"; corrected
here in passing), the rest still the placeholder square. Two exercises in the
existing tests
used `dumbbell-bench-press` and `dumbbell-shoulder-press` as the canonical
"exercise with no art" example; both now have art, so `exercise-icons.spec.ts`
and `exercise-hero.spec.ts` were repointed at `seated-cable-row` for that role
— chosen because it is the one exercise a reader would most expect to be on
the cable machine and is not, so the test also stands as a regression check on
that exclusion. Both specs gained one row per new piece in their existing
parametrised cases rather than four new tests, keeping with ADR-0084's own
choice not to parametrise-rewrite the bench's tests.

---

## ADR-0086 — Deleting a logged workout needed no cache to invalidate

**Status:** accepted · **Date:** 2026-09-21 · **Phase:** 7

A logged (finished) workout can now be deleted, from the calendar's per-day
list and from the workout's own detail screen. The interesting part of this
feature turned out to be *finding* it rather than *building* it: the delete
call already existed, and nothing that shows a workout's numbers needed to be
told one had gone.

### The delete itself is not new

`SessionRepository.discard(sessionId)` (`packages/db/src/repositories/sessions.ts`)
already deleted a session and everything under it — `session_sets`, then
`session_exercises`, then `workout_sessions`, in one local write transaction,
explicit about the order because SQLite has `PRAGMA foreign_keys` off and
would otherwise orphan the children until the next full re-sync. It was
written to let the in-progress workout screen abandon a session, but nothing
about it is specific to a session still in progress — a finished one is
deleted exactly the same way. No schema change, no new repository method.

Both surfaces call it through the existing `useWrite()` (`bump()` on success,
an `error` string on failure, nothing in between): a `Button variant="danger"`
plus a `globalThis.confirm(...)` on `SessionDetailScreen` — the same shape as
`RoutineDetailScreen`'s "Delete this routine" — and a small `text-danger`
trash-icon button per row in `CalendarScreen`'s `DayWorkouts`, chosen over a
filled button because a list of workouts is not a list of one thing to
delete, the way a routine's own page is.

### Why nothing needed invalidating

A session's numbers appear in five places — Progress (totals, the chart,
"last week"), the calendar's day markers and day list, an exercise's
estimated 1RM (`strengthEstimate`), streaks and achievements, and the Home
screen's open-session card — and every one of them is a plain query over
`workout_sessions` / `session_exercises` / `session_sets`, re-run from
scratch on every read. None of the five is a materialised column, a
denormalised total, or a table written at completion time. `personal_records`
exists in the schema but nothing in `packages/db` has ever written to it —
personal records, like the 1RM, are computed live from the sets
(`packages/core/src/progress.ts`). `achievements.ts`'s own docblock states
the design outright: *"Worked out, never stored... A 1,000 kg bench typed by
accident and deleted takes the badge with it."*

So deleting a session needed no follow-up write anywhere. `useWrite()`'s
`bump()` — a revision counter that makes every mounted `useCatalogue` query
re-run — already existed for exactly this shape of problem, and it is enough:
the calendar re-reads `sessionSummaries`, Progress re-reads
`sessionSummaries`/`completedSets`/`completedBouts`, an exercise page
re-reads `completedSets` for its own slug, all on the next render after the
delete resolves, no reload needed.

### What a session references never gets touched

`workout_sessions.routine_id` is a nullable FK to `routines`, one direction
only: a session may name the routine it came from, but nothing about that
routine holds a reference back, and `discard()` never touches the `routines`
or `routine_exercises` tables. Deleting a session sourced from a routine
therefore cannot delete or change that routine — the same guarantee already
holds in the other direction (`RoutineRepository.remove()` nulls out
`routine_id` on its sessions rather than deleting them — "The workouts you
have already done with it are kept" on `RoutineDetailScreen`), just never
exercised from this side before. Covered directly in
`e2e/tests/delete-workout.spec.ts`: a session started from a routine is
deleted, and the routine and its exercises are asserted unchanged in Postgres
afterwards.

### Confirm, then leave on success only

`globalThis.confirm("Delete this workout? This can't be undone.")` on both
surfaces — the same native-dialog pattern `RoutineDetailScreen` and the
in-progress `WorkoutScreen`'s Discard button already use; there is no modal
component in this codebase to reach for instead, and building one for a
single call site was not worth it. On the detail screen specifically, the
result of `write()` is checked before navigating away
(`result !== null`): `write()` returns `null` only when the local write
threw, in which case its `error` is already set and shown on the same screen
— navigating away on a failure would carry the user past the one place that
error is visible. The calendar's per-row delete has nowhere lower-stakes to
go on failure; its existing top-of-screen `writeError` banner already covers
it.

---

## ADR-0087 — Five more pieces wear the kit they need

**Status:** accepted · **Date:** 2026-09-22 · **Phase:** 7

**Builds on ADR-0083 through ADR-0085.** The EZ bar, the exercise bike, the
leg curl/extension machine, the back extension and the adjustable bench are
the ninth through thirteenth keys into `equipment-art.ts`, made exactly the
way the previous eight were — same container, same sizes, same hero
treatment, no new CSS, no per-asset framing override.

### Assets

Same two-step pipeline as ADR-0084/0085 (icon: plain downscale of the
shadowless trimmed-square source to 168px PNG; hero: zero the alpha of every
not-fully-opaque pixel, crop to the bbox of the fully-opaque pixels plus a
50px pad, downscale to 1200px wide, encode WebP q82), run through a small
Node/`sharp` script (not checked in, same as the previous two batches) against
`sharp` in `apps/mobile/node_modules` — the workspace root's own `sharp`
entry is a version override, not a real dependency, so it resolves nowhere on
its own. Output sizes land in the same range as the existing eight (13–32 KB
icons, 18–82 KB heroes), and all five were checked by eye before shipping:
equipment fully in frame, no shadow fringe, title legible.

The EZ bar's hero is the widest render in the set (about 2.8:1, wider than
the pull-up bar's 2.3:1) and the exercise bike's is the most portrait (about
0.68:1) — both fit the existing hero box unchanged, per ADR-0084's
`object-contain` reasoning. `exercise-hero.spec.ts` now names both as the
extremes it checks.

### The map, by `3d-models/EQUIPMENT.md`

**EZ bar** — `preacher-curl`, `skull-crusher` (2): the fixed-weight urethane
curl bar, not a loadable Olympic bar with sleeves. **Exercise bike** —
`upright-bike`, `recumbent-bike`, `spin-bike` (3): one upright-bike render
covers all three, the doc's own compromise for recumbent. **Leg curl/leg
extension** — `leg-extension`, `seated-leg-curl` (2): the dual Life Fitness
Axiom station; `lying-leg-curl` stays off it on purpose, a different,
still-unmodelled prone machine. **Back extension** — `back-extension` (1).
**Adjustable bench** — `incline-barbell-press` (1), moved off the placeholder
it was held on since ADR-0084 explicitly kept it there pending this render.

`incline-dumbbell-press` was **not** reassigned: the doc's Adjustable bench
section itself says it "stays on the Dumbbell render" — the implement is what
that exercise needs, and the bench is secondary. `EQUIPMENT.md` also carries
a stray, malformed "Ajustable bench" header ahead of its real Dumbbell-section
prose (the blockquotes under it are plainly the dumbbell's own notes, not a
second adjustable-bench entry) — read as a doc-formatting artifact, not a
second, conflicting mapping, and left unedited since the 3d-models folder is
read-only from this repo. Flagged to Milan rather than silently resolved.

No other exercise needed a judgment call beyond what the doc already made.

### Consequences

Forty-three exercises out of sixty-two now carry a render (thirty-four after
ADR-0085, plus the nine this batch adds: two on the EZ bar, three on the
exercise bike, two on the leg curl/extension machine, one on the back
extension, one on the adjustable bench). Nineteen remain on the placeholder
square: the sixteen exercises in `EQUIPMENT.md`'s "Not modelled yet" section
(the calf raise machine, the abductor/adductor machine, and the twelve
one-off pieces including `lying-leg-curl` and `seated-cable-row`), the two
bodyweight exercises, and `close-grip-bench-press` — primary-`barbell` in the
database and counted under the doc's Barbell bucket, but never given its own
`equipment-art.ts` key, per ADR-0084's own judgment call not to point it at
either the floor barbell or the bench. `exercise-icons.spec.ts` and
`exercise-hero.spec.ts` each gained one row per new piece in their existing
parametrised cases, keeping with ADR-0084's choice not to parametrise-rewrite
the bench's own tests.

---

## ADR-0088 — Feedback goes straight into Postgres, not through PowerSync

**Status:** accepted · **Date:** 2026-09-22 · **Phase:** 7

Settings needed a way for any signed-in user to reach the developer. A "Send
feedback" panel sits directly under Units, above Account and everything else
— the two settings a user is likely to change land first, then the one way
to say something about the app, then the read-only/account panels.

### Delivery: a table, not a webhook

Four options were on the table: a Supabase table, a mailto link, a Discord/
Slack webhook, or GitHub issues. The app already runs a Supabase project with
RLS as its whole security model — a table costs nothing new to operate and
needs no secret held anywhere, where a webhook or a GitHub token would both
need an Edge Function just to keep the credential off the client (`VITE_`
values are compiled into the bundle and are public by construction). A
mailto link needs no backend at all but leaves the app and cannot reliably
carry the auto-attached context below. The table won.

`public.feedback` is shaped exactly like every other user table in this
schema — `id` / `created_at` / `updated_at`, an owner-scoped `FOR ALL` RLS
policy (see `body_metrics`) — rather than a narrower insert-only shape, so it
needs no exception in `schema.test.ts`'s `USER_TABLES` conventions (id/
created_at/updated_at on every table, an owner policy covering all commands).
No screen in the app reads a submitted message back; the developer reads the
table from the Supabase dashboard as the project owner, which bypasses RLS
the way the dashboard always does.

**Not synced through PowerSync.** Every user table before this one is
written offline and reconciled later — the reason the sync layer exists at
all — but there is nothing to reconcile about a message that has not been
sent yet, and the app already had a pattern for a write that simply needs a
connection: `DeleteAccount` (ADR-0065) posts straight through PostgREST and
disables its button offline rather than queuing anything. Feedback does the
same. `UNSYNCED_TABLES` in `app-schema.ts` — empty until now — carries the
one-line reason, checked by `app-schema.test.ts` the same way
`UNSYNCED_COLUMNS` already covers individual columns.

### Fields, identity, and what rides along unasked

Free text plus a Bug/Idea/Other category (`SegmentedControl`, the same
component `Units` already uses) — a rating or a screenshot field would be
more to build for signal nobody asked this feature to carry. Tied to the
account rather than anonymous or an optional email field: every user is
already signed in, so `user_id` and, from the dashboard, their account email
come along for free.

Auto-attached, not asked of the user: `app_version` (the `package.json`
version, baked in as `__APP_VERSION__` — a Vite `define`, the same mechanism
the service worker already uses for `__BUILD_ID__`, needed because
`package.json` sits outside `tsconfig.json`'s `include` and an ordinary
import would fail typecheck) and `platform` (`detectPlatform().platform`).
Both nullable in case either read ever fails; the message is still worth
having without them.

### Limits, offline, and errors

A 2000-character cap, checked both client-side (`TextareaField`'s new
`error` state disables Send rather than silently truncating what was typed)
and again in Postgres (`char_length(message) between 1 and 2000`) as the
actual boundary. A rate limit — five submissions per account per rolling
hour, a `before insert` trigger counting the account's own recent rows — is
a cap against an accidental double-tap or a stuck retry loop, not a
moderation system; a determined abuser needs more than a table trigger to
stop.

Offline, `useOnline()` — already written for `DeleteAccount` — disables Send
and says why, rather than queuing the message for later: nothing else in the
app queues a write like that, and building a second offline mechanism for
one low-stakes panel was not worth it. A server the app cannot reach for
some other reason (checked in `send-feedback.spec.ts` with the fake
backend's `outage()` helper, the same tool `delete-account.spec.ts` uses)
fails through the existing `describeDataError` path — "Cannot reach the
server" — rather than silently.

### Privacy

The app has no privacy policy screen at all yet — building one was out of
scope for this feature. A one-line disclosure sits under the Send button
instead: "Sent with your account email, app version and platform."

### What Milan needs to do

Nothing new to configure — no account, no key, no webhook URL. The only step
is applying the migration (`supabase db push`, or however migrations
normally reach the linked project) so `public.feedback` exists there.

---

## ADR-0089 — The plate calculator's bar is sprites now, and knows its gym's rack

**Status:** accepted · **Date:** 2026-09-22 · **Phase:** 7

ADR-0081 drew the bar as coloured discs at their real relative sizes,
rendered as flat SVG shapes. That reads correctly but looks nothing like a
barbell — a stack of circles, not an object. `3d-models/plate-calculator/`
rendered a cartoon barbell from the side instead: a shaft, one sleeve, seven
plates and a collar, each a separate sprite with a manifest recording where
its own pixel anchor sits on the bar axis. This ADR is the app side of using
them, plus the second half of the brief: a gym missing some plates.

### The sprites are cartoons, not a ruler

The old renderer's plates were true relative diameters on purpose (ADR-0081):
a shape check against the bar in front of you. The new sprites give that up —
they are graduated so seven plates plus a collar exactly fill one sleeve
(`3d-models/plate-calculator/sizes.md`), which is a deliberate cartoon
choice, not a measurement. The footer copy under the calculator says so now,
replacing "at their real sizes".

**`apps/web/src/assets/plate-calculator/sprite-geometry.ts`** carries the
manifest's pixel anchors as typed constants — not the JSON itself, so a
missing or renamed piece is a compile error, not a blank patch of bar at
runtime. **`layout.ts`** turns a bar and a list of plate ranks into placed
images by one rule, taken straight from the manifest's own
`how_to_stack`: each piece's anchor sits where the previous piece's anchor
was, moved outward by the previous piece's `advance`. The collar always
follows whichever piece was placed last — a plate, or the bare sleeve when
the bar is empty, which is what "always show a collar just outside the last
plate, or against the stop" falls out of for free rather than needing its
own case.

World coordinates are centred on the bar's middle, so the right half is
`scale(-1 1)` on the left half's own group — position and sprite mirror
together, matching the manifest's own note that a true right-side render
would show the plates' *inner* faces and the mirror is the deliberate cheat.

**The viewBox is fixed per bar, not per load** — same principle as ADR-0081's
"frame is fixed, not fitted", now sized to each bar's own sleeve-to-sleeve
span rather than one constant, since a 20 kg bar, a 15 kg bar and an EZ bar
are genuinely different lengths. Switching bars is a deliberate tap; adding a
plate to the one already chosen is not, and only the second case needed to
hold still.

### PNG to WebP: 1.06 MB of source sprites, 64 KB shipped

The `3d-models` renders are lossless PNGs meant for review, not for a phone.
Converted with Pillow at quality 92 (`method=6`), same dimensions, alpha
kept: 13 files, 1,061,541 bytes down to 63,950 — about 6% of the original,
smaller in total than the seven flat plate PNGs it replaces. No lossy
artefact was visible at the card's actual display size. The conversion is
not scripted into the build; it was a one-off over files that do not change
unless the 3D source does, matching how the equipment icon set's own hero
webps got here.

### A gotcha worth recording: `transform: translate()` needs units

Every plate is positioned with a CSS `transform` on a wrapping `<g>`, so the
slide animation has something to transition. The first version wrote
`translate(${x}, ${y})` with no unit suffix — valid as the `transform`
*attribute*, invalid as the CSS *property*, where a bare number is not a
`<length>` and the whole declaration is dropped. Nothing threw; every plate
just rendered at the SVG's local origin instead of its place on the bar,
which happened to look like a small shape floating near the top-left of the
frame rather than an obvious blank. `px` fixes it — inside an SVG with no
other viewport transform, one `px` in a CSS transform is one user unit, the
same units every other coordinate in `layout.ts` is already in. Caught by
actually looking at a screenshot, not by any test: every unit test asserting
pixel math passed throughout, because they check the numbers `layoutBar`
returns, not what a browser does with them in a `style` attribute.

### Its own kit, not the logger's

`packages/core/src/plates.ts` (`KG_KIT`, `LB_KIT`, `loadBar`, `plateLook`)
is untouched and still backs the workout logger's "Each side: 25 · 15 ·
1.25" line and the warm-up ramp. Both assume the standard rack on purpose —
guessing a lighter one mid-set is worse than assuming the common one — and
neither has any idea a gym might be short a plate.

> **Amended by [ADR-0114](#adr-0114--the-workouts-each-side-line-uses-the-gyms-plates).**
> The logger's "Each side" line now loads from the plates ticked here. The
> warm-up ramp still assumes the full rack.

The calculator's job is the opposite: answer for a gym that might be
missing something. Its kit lives in the new **`plate-calculator.ts`**,
keyed by **colour slot** (`red` … `lightGrey`) rather than by weight, for
the same reason ADR-0081 drew colours at all — a rack is a set of colours
before it is a set of numbers. Storing the choice by slot rather than by kg
value is what lets deselecting red remove the 25 kg plate in kg mode and the
55 lb plate in lb mode with nothing to migrate when the unit switches.

**The pound ladder is a new one, not `LB_KIT`'s.** `LB_KIT` stops at a 45 lb
bar with six plates topping at 45 lb — a different, older scope. The
calculator's own instruction was explicit: red 55, blue 45, yellow 35, green
25, black 10, dark grey 5, light grey 2.5 — seven plates, ranked onto the
same seven sprites the kilogram ladder uses. The two kits now disagree on
purpose; a future change to one must not assume it touches the other.

**Bar weights are independent numbers per unit, not conversions** — same
precedent as `KG_KIT.bar = 20` / `LB_KIT.bar = 45` (44.09 rounded off
nowhere in sight). The 20 kg and 15 kg bars carry fixed kg *and* lb weights
(20/45, 15/35). The EZ bar has neither fixed — `BAR_SPECS.bar_ez.weightKg`
and `.weightLb` are both `null`, and its real weight comes from
`EzBarWeight`, editable per unit exactly the same way: two independent
numbers (default 10 kg, 20 lb), not one converted from the other. Milan
asked for this specifically — most EZ bars in the wild are not the same
weight, and a fixed constant would be confidently wrong as often as it was
right.

### Fitting the sleeve is a millimetre fact, not a pixel one

`sleeveFits` sums each loaded plate's `thicknessMm` (from the same manifest
the sprites came from) plus the fixed 30 mm collar, and compares against the
chosen bar's `sleeveUsableMm`. This holds regardless of how large the card
draws the bar — it is a fact about the equipment, the same reasoning
`sizes.md` used to size the sleeve in the first place (seven plates plus a
collar exactly fill the 20 kg bar's 415 mm, and pointedly do not fill the
15 kg bar's 320 mm or the EZ bar's 215 mm). When it fails, `PlateStack` draws
the bar with an empty rank list — collar against the stop — and the screen
swaps the "Each end" line for a message, rather than drawing plates past the
sleeve's own end.

### Available plates: on the calculator page, not in Settings

> **Amended by [ADR-0115](#adr-0115--available-plates-in-settings-too).**
> The picker is in Settings as well now, on the same store, and the hint
> is plain text: the link is gone.

The brief for this feature asked for a Settings panel. Milan redirected
mid-build: it lives at the bottom of the Plate calculator screen itself
instead, so a lifter mid-setup edits the same page they are looking at
rather than leaving it. The "some plates are hidden" hint under the legend
is therefore a same-page anchor link (`#available-plates`) rather than a
cross-tab one.

**Kept on this device**, the same reasoning and the same mechanism as the
theme (`theme.ts` / `use-theme.ts`): which plates a gym has is a fact about
where you are training, not about the lifter, and there is nothing here
PowerSync would gain from syncing — it is read once per visit to one screen.
`plate-calculator-settings.ts` stores the slot selection and the EZ bar's
two weights as one JSON blob in `localStorage`, with the same
malformed-storage-reads-as-defaults contract `theme.ts` established. No
schema migration, no new Postgres column, no `ProfileChanges` field.

At least one slot must stay selected — `toggleSlot` in `plate-calculator.ts`
refuses to empty the set rather than the UI merely discouraging it, so a
caller cannot construct an empty kit even by a bug elsewhere. The screen
shows why a tap did nothing ("Keep at least one plate selected") rather than
silently ignoring it.

### Verifying it

`layout.test.ts` checks the pixel algebra against hand-derived positions
(plate_start, the running outward offset, the collar following the last
piece). `plate-calculator.test.ts` covers slot toggling, both unit ladders,
the EZ bar's independent weight, and `sleeveFits` against all three bars.
`e2e/tests/plate-calculator.spec.ts` drives the built app: every bar, both
units, a weight that cannot be made exactly, one too heavy for a sleeve, and
deselecting plates changing the maths, the drawing and the legend together
— surviving a switch to pounds and a reload. One thing the spec-writer got
wrong while composing the manual verification steps is worth noting
directly: with the 25 and the 15 deselected, 100 kg loads as two 20s a side
(exactly, no shortfall) — not "20 + 20 + 10", which would total 120 kg. The
app's arithmetic is the same greedy algorithm ADR-0081 already had tests
for; only the plates it is allowed to reach for changed.

---

## ADR-0090 — Five more pieces wear the kit they need: abductor, adductor, chest press, trap bar, treadmill

**Status:** accepted · **Date:** 2026-09-24 · **Phase:** 7

**Builds on ADR-0083, ADR-0084, ADR-0085 and ADR-0087.** The abductor
machine, the adductor machine, the chest press machine, the trap bar and the
treadmill are the fourteenth through eighteenth keys into `equipment-art.ts`,
made exactly the way the previous thirteen were — same container, same
sizes, same hero treatment, no new CSS, no per-asset framing override (none
exists to reach for; every render fits the existing `object-contain` box
regardless of shape, same as every batch before this one).

### Assets

Same two-step pipeline as ADR-0084/0085/0087 (icon: plain downscale of the
shadowless trimmed-square source to 168px PNG; hero: zero the alpha of every
not-fully-opaque pixel, crop to the bbox of the fully-opaque pixels plus a
50px pad, downscale to 1200px wide, encode WebP q82), run through a small
Node/`sharp` script (not checked in, same as the previous three batches)
against `sharp` in `apps/mobile/node_modules`. All five checked by eye before
shipping: equipment fully in frame, no shadow fringe, title legible.

The chest press machine is the most portrait render in the set yet (about
0.67:1, a tall two-post frame) and the trap bar is wide (about 1.94:1),
alongside the floor barbell and pull-up bar. The abductor and adductor
machines are near-square (about 0.93:1 and 0.92:1). The treadmill, despite
being the longest-for-its-height piece on the floor, crops to a near-square
bbox (about 0.95:1) once its console posts are counted — the console rises
about as tall as the deck runs long, so the opaque bounding box is not the
shape the equipment itself reads as.

Two icons come from one machine, per the doc's own note:
`abductor/abductor_icon.png` (pads together, two arrows pointing OUT) and
`adductor/adductor_icon.png` (pad arms swung wider, arrows pointing IN) were
opened side by side and checked against `EQUIPMENT.md`'s own description
before mapping, since the two folders differ by one letter. The folder names
already matched what the renders showed — no swap needed.

### The map, by `3d-models/EQUIPMENT.md`

**Abductor machine** — `hip-abduction-machine` (1). **Adductor machine** —
`hip-adduction-machine` (1). Both exercise slugs already existed, seeded by
`20260917120000_add_hip_machines.sql` against `abductor-machine` /
`adductor-machine` equipment rows; only the art was missing. **Chest press
machine** — `machine-chest-press` (1); Pec Deck and Chest Dip stay
unrendered, their own still-unmodelled stations. **Trap bar** —
`trap-bar-deadlift` (1); Conventional Deadlift and Romanian Deadlift stay on
`BARBELL`, unmoved. **Treadmill** — `treadmill` (1); the catalogue seeds one
exercise covering running, walking and incline walking, distinguished at log
time by the logged bout's speed and incline rather than by separate exercise
rows, so one key covers all three.

Two exercises named in the work item — a trap-bar shrug and a
trap-bar-specific farmer's carry — are not in the exercise catalogue: the
catalogue's only shrug (`barbell-shrug`) and only farmer's carry
(`farmer-carry`) are seeded with `barbell` and `dumbbell` as their equipment,
and neither has a trap-bar variant. Adding either would mean a new exercise
migration, out of scope for an art-integration change — flagged to Milan
rather than silently created or silently dropped.

### Consequences

Forty-eight exercises out of sixty-two now carry a render (forty-three after
ADR-0087, plus the five this batch adds). Fourteen remain on the placeholder
square: the calf raise machine (2), the seated row machine and the eight
other one-off exercises in `EQUIPMENT.md`'s "Not modelled yet" section (9),
the two bodyweight exercises, and `close-grip-bench-press` — still
deliberately unmapped per ADR-0084's own judgment call. `exercise-icons.spec.ts`
and `exercise-hero.spec.ts` each gained one row per new piece in their
existing parametrised cases, keeping with ADR-0084's choice not to
parametrise-rewrite the bench's own tests.

`3d-models/EQUIPMENT.md` gained an **Integrated in app** note under each of
the five sections, dated and citing this ADR, matching the convention ADR-0085
and ADR-0087 started (though ADR-0087's own five pieces never got the note
added at the time — left as-is here, not backfilled, since it is a separate,
already-shipped batch). `3d-models/CLAUDE.md` needed no change: all five
pieces were already finished and in `common/make_outputs.py`'s `SET` and
`contact_sheet.png` before this work started; nothing about app integration
touches the modelling brief.

## ADR-0091 — A muscle's highlight is drawn from a map, not from its triangles

**Status:** accepted · **Date:** 2026-09-24

Tapping a muscle on the sculpted body lit it in the accent colour with an edge
that was jagged and spiky — fur along the pec, stalactites under the abs.

### Why it looked like that

The sculpt is one welded skin, cut into a piece per muscle by giving each
vertex the name of the nearest atlas muscle (ADR-0044, ADR-0045), and the
highlight was that piece painted orange. **A piece is whole triangles**, so the
edge of the highlight was a chain of triangle edges on a mesh decimated to
120,000 of them, and every stray finger the nearest-muscle labelling left was
reproduced exactly. No vertex colour, emissive or smoothing of the labels on
their own could make a triangle edge a curve.

### What draws it now

The border is moved off the mesh and into a texture.

1. **The labels become fields.** Each muscle's vertices start at 1 and every
   other vertex at 0, and 30 rounds of averaging spread them across the
   surface. A point belongs to whichever field is strongest there, so the
   border — where the two strongest are equal — runs *through* triangles
   rather than along their edges, and the fingers lose to the region around
   them.
2. **The body is unwrapped** (Smart UV Project, headless, in `split.py`), and
   the fields are painted into a 2048² PNG: red is the region, green is the
   **distance** to its edge, in texels.
3. **The PNG travels inside the GLB**, found through the scene's extras.
   One file keeps one content hash, one download and one cache entry, and a
   rebuilt model can never arrive with the previous model's map.
4. **The shader** reads the four texels around each pixel with `texelFetch`,
   interpolates the signed distance for each region among them, and turns it
   into coverage with `smoothstep` across one screen pixel, measured with
   `fwidth`. The edge stays a curve at any zoom, softened by about a pixel
   and no more.

Everything else is what it was: the same `MeshStandardMaterial` with the same
roughness, metalness and lights, and two lines of it replaced — where the
diffuse colour comes from, and where the emissive does. The accent, the 0.42
glow, the heat-map ramp and the camera are unchanged. **Taps are unchanged**:
the pieces are still cut and still named `muscle_<slug>_<side>`, now from the
smoothed regions, so a tap lands on a node, the node names a muscle, and every
slug the app uses is the same. A tap within one triangle of a border can pick
the neighbour, which is smaller than a fingertip.

### Three things that had to be found by measuring

- **Averaging neighbours equally smoothed the fields as a graph, not as a
  surface.** On a decimated mesh the triangles are every shape and size, and
  the borders zig-zagged from one triangle to the next however many rounds
  were run: the mean turn between neighbouring border segments sat at 21° at
  30 rounds and 20° at 80. Cotangent weights leave a linear field where it is,
  and took it to 12°. Threshold dynamics (smooth, reassign, repeat) did not
  move it further, which is how the remaining turning was shown to be the
  outlines' own curvature rather than noise.
- **Hundreds of UV islands are smaller than a texel.** They covered no texel
  centre, the shader read empty texels there, and a highlighted muscle showed
  pinpricks of bare skin. The rasteriser now also splats the texels around
  each triangle's corners, midpoints and centre. A numpy copy of the shader
  run over 1.44 million points on the model counts the empty reads: 2,054
  before, 0 after.
- **The map is drawn from the body split once more.** A border inside a
  triangle is straight, so at full zoom the 7 mm segments showed their
  corners. The fields are carried onto a four-times-finer copy and smoothed a
  little at that scale before painting. The geometry that ships is untouched;
  only the map gains the detail.

### Cost

The GLB goes from 2.24 MB to 3.79 MB (UVs, the seams they add, and a 726 KB
PNG). The texture is 16 MB of GPU memory, with no mipmaps: the shader only
ever fetches texels. Measured on the Learn screen under a 4× CPU throttle,
old model against new: model on screen 1.21 s and 0.95 s, 143 fps against
143 while orbiting, p95 frame 7.1 ms both, JS heap 23.0 MB against 26.4 MB.
That is a desktop GPU; nobody has measured it on a phone yet.

### What this does not fix

The regions are the old labels, smoothed. Where the label transfer put a
border in the wrong place, it is now a smooth border in the wrong place: the
sternal pec runs down the side of the ribcage below its own crease, the
rectus abdominis flares out to the hips where the obliques should be, and
vastus medialis owns most of the front of the thigh. A seeded watershed on
the sculpt's own grooves put the pec's lower edge exactly on the sculpted
crease, and in the same run gave the lower abdomen to the groin and left the
anterior deltoid with no geometry. Anatomy needs per-muscle control and is its
own change.

### The asset stays out of the repository

The rebuilt GLB, and the map inside it, are derived from the licensed sculpt
and are gitignored like the rest of `packages/anatomy/assets/licensed/`
(ADR-0009). The repository carries the code that builds and draws them. A
model built before this has no map, and the viewer draws it exactly as
before, piece by piece — so a deploy that still fetches the old GLB is
unchanged rather than broken.

## ADR-0092 — Muscles that trade skin along the sculpt's grooves

**Status:** accepted · **Date:** 2026-09-24

ADR-0091 made the highlight smooth, and so made its shape easy to read. Three
shapes were wrong, and wrong in the labels rather than in the drawing: the
sternal pec ran down the side of the ribcage below its own crease, the rectus
abdominis flared out over the lower belly to the hips, and vastus medialis
owned most of the front of the thigh while rectus femoris sat on its upper
third.

### The sculpt already has the borders

A sculpted body is bellies with grooves between them. The pec ends at a
crease, the six-pack at the linea semilunaris, and the quadriceps' heads at the
grooves either side of rectus femoris. So `tools/shape.py`, a new pass between
labelling and splitting, lets named groups of neighbouring muscles redraw the
borders among themselves:

1. **Seeds** where each muscle certainly is.
2. **A watershed on concavity**: the seeds flood outward lowest first, a groove
   is a ridge in that landscape, and two floods meet in the groove between
   them.
3. **Confined to the group's own territory, one side of the body at a time.**

The third is the difference from the global watershed ADR-0091 tried and
rejected, which put the pec's lower edge exactly on the crease and in the same
run flooded groin skin up the abdomen and left the anterior deltoid with
nothing. Inside a group a muscle can only trade skin with the neighbours named
beside it. Everything outside the groups keeps exactly the label pass two gave
it.

### The two groups

**Chest and abdomen** — sternal pec, serratus anterior, external obliques,
rectus abdominis. Seeded from the most interior 30% of each label, three of
them held to where the muscle is: the rectus to 5 cm either side of the
midline, the pec to forward-facing chest above y 1.29 (its crease by the nipple
line on this body), and the serratus given the side of the ribcage between
y 1.20 and 1.26 as well. Without that last one the serratus's own core is
boxed in by the grooves between its digitations, and the pec flooded round the
end of its crease into the wing it was meant to lose.

**Front of the thigh** — rectus femoris, vastus lateralis, vastus medialis,
hip adductors. Seeded by position around the thigh's own leaning axis,
because here the labels' cores were themselves wrong: rectus femoris down the
middle, vastus lateralis on the outside, vastus medialis in the teardrop above
the inner knee, the adductors high on the inside.

A share of each label rather than a threshold, because the first attempt used
one: after heavy smoothing no small muscle reaches the level a large one does,
the small ones got no seeds, and the sternal pec flooded the whole chest.

### What moved

Right side (the left mirrors it within a few percent): sternal pec 898 → 676
vertices, serratus 341 → 580, rectus abdominis 1,053 → 934, obliques 472 → 574,
rectus femoris 559 → 404 but now running the length of the thigh, vastus
lateralis 505 → 800, vastus medialis 1,060 → 415, adductors 483 → 988. Every
selectable muscle still taps to itself in the app, 31 of 31.

### Not changed

The clavicular pec is left out of the chest group on purpose: nothing is
sculpted between the two heads of the pec, so a flood there has no groove to
stop in, and a trial moved that border by several centimetres on one side and
not the other. Its band still runs up over the collarbones. The back, the arms
and the calves were not touched; none of them looked wrong at the same scale.

## ADR-0093 — The serratus keeps to the ribcage

**Status:** accepted · **Date:** 2026-09-25

### Context

With the serratus selected on Learn, a second patch lit up on the inner upper
arm on both sides, apart from the one on the ribcage. It was 47 vertices on
the right and 41 on the left, all facing the midline, bordered by the biceps,
the triceps' lateral head and the brachioradialis. In the A-pose the arm hangs
a few centimetres off the ribcage, and pass two named the arm's inner face
after the nearest atlas muscle, which across the armpit is the serratus.

ADR-0092's flood could not fix it. The island is inside the chest group's
territory but not connected to any of its seeds, and territory no seed
reaches keeps its old label by design.

### Decision

After the chest flood, `shape.py` keeps the serratus's largest connected
piece on each side and hands every other serratus vertex to the labels around
it. It grows in from the edge a ring at a time, each vertex taking the
commonest settled label among its neighbours. The right arm's island went to
the biceps (+11), the triceps' lateral head (+17), the brachioradialis (+18)
and the lats (+1); the left's split the same way.

### Rejected

- **Every muscle keeps only its largest piece.** A general rule for a
  problem seen in one place. It would move borders nobody has looked at, and
  this pass's rule (ADR-0092) is that a change is confined to what was
  checked.
- **Dropping skin whose normal faces the midline.** It matches this island
  exactly, but it is a proxy. "Not connected to the ribcage" is the actual
  fault.

### Consequences

The serratus is 533 and 522 vertices, all on the ribcage. Checked in the app
by tapping it through the viewer camera: the highlight is two patches on the
sides of the ribcage and nothing on the arms. As with ADR-0092, lifters see
it only once the rebuilt GLB is uploaded behind `ANATOMY_MODEL_URL`.

## ADR-0094 — The upper chest is drawn from the collarbone

**Status:** accepted · **Date:** 2026-09-25

### Context

ADR-0092 left the clavicular pec as the transfer had it, because nothing is
sculpted between the two heads of the pec for a flood to follow. That label
was wrong in three ways:

- it ran up over the collarbone into the hollow above it, which on the Learn
  screen read as the collarbones being highlighted;
- it ran down the sternum in a V to the level of the nipples, where the
  sternal head starts;
- at the shoulder it sat above the front delt, past the deltopectoral groove,
  on skin the deltoid owns.

### Decision

A fourth step in `shape.py`, per side, after the chest flood:

1. **The collarbone is a line.** Its ridge is the least concave row on the
   front of the chest. Measured between the sternal end (|x| 0.025) and the
   acromion (0.14), it is `y = 1.470 + 0.21|x|`, and the two sides agree to
   2 mm. Pec skin more than 4 mm above it goes to the neighbours that are not
   pec (the neck, the upper traps, the delts), grown in from the edge as for
   the serratus (ADR-0093): 27 vertices a side.
2. **The clavicular head is a fan below it.** From |x| 0.02 outward, 1 cm deep
   at the sternal end and 7 mm deeper for every centimetre towards the arm.
   That is about 10 cm deep at the arm and a point at the sternum, the shape
   of the head in any anatomy plate. Every other pec vertex is
   sternal.
3. **Its border with the front delt is flooded.** The deltopectoral groove
   *is* sculpted, and a watershed confined to those two muscles puts the
   border in it. The seeds are the fan's inner part and the front delt's outer
   half. 49 and 51 vertices crossed.

### Rejected

- **A flood between the two heads.** ADR-0092's trial moved that border by
  several centimetres on one side and not the other. There is no groove.
- **Detecting the ridge at build time.** It would be the same line, derived
  every run from a body that does not change, with a fit that could fail
  silently if the sculpt did. `CLAVICLE` is measured once and written down,
  like the thigh's seed positions.

### Consequences

The clavicular pec goes from 492 and 475 vertices to 231 and 239. The sternal
pec takes the midline and grows to 923 and 891. The front delt is 129 and 131,
now reaching up to the outer collarbone. Checked in the app by tapping each
through the viewer camera: the upper chest is a fan under each inner
collarbone, the mid and lower chest is the rest of the pec, and the front delt
is the front of the shoulder, meeting the pec at the groove. As before,
lifters see it once the rebuilt GLB is uploaded.

## ADR-0095 — The hamstrings, the forearm and the lower back

**Status:** accepted · **Date:** 2026-09-25

### Context

An audit of every selectable muscle, each lit alone, front and back, found
three places where the label transfer had the proportions wrong:

- **Hamstrings.** Biceps femoris covered almost the whole back of the thigh
  (565 vertices on the right). Semitendinosus was a patch under the buttock
  (221).
- **Forearm.** Brachioradialis covered about 120° of the forearm and ran down
  onto the thumb (833). The wrist flexors were a strip (182).
- **Lower back.** The erector spinae was a square from the sacrum up to the
  shoulder blades, and the lats two strips beside it.

The glute medius looked like a sliver in those flat views, but it is on the
side of the hip between y 0.97 and 1.06, which is where it belongs. It was
left alone.

### Decision

Three more per-side steps in `shape.py`:

- **Hamstrings, split down the back line.** Using the thigh's own leaning
  axis, the outer half is biceps femoris and the inner half semitendinosus.
- **Forearm, by angle.** The arms hang thumb-forward. Brachioradialis runs
  from the groove on its inner edge (−15°) to 60° at the elbow, narrowing to
  30° at the wrist. The flexors run from there round the inside to the ulna
  (−150°), and the extensors take the rest. Brachioradialis skin past the
  wrist goes to the hand.
- **Lower back, flooded.** The erector columns' outer grooves are sculpted,
  so a watershed confined to the erectors, the lats and the lower traps
  draws it. It is seeded low beside the spine, out on the flank, and from the
  lower traps' own core.

### Rejected

- **Floods for the hamstrings and the forearm.** Tried first. With no groove
  between the hamstrings, the outer one flooded a band across the top of the
  inner. Brachioradialis stopped at the extensors' far groove instead of its
  own and kept 120° of the forearm.

### Consequences

Right side, the left within a few percent: biceps femoris 565 → 390 and
semitendinosus 221 → 396; brachioradialis 833 → 420, flexors 182 → 735,
extensors 1,124 → 984; erector spinae 362 → 253, lats 470 → 491, lower traps
143 → 231. Each was tapped in the app, front or back, and opened its own
panel. Brachioradialis still fills much of the forearm seen from straight in
front, because that is the side facing the camera in this pose.

## ADR-0096 — A female body, chosen by the profile's sex

**Status:** accepted · **Date:** 2026-09-27

### Context

Learn and Profile drew one sculpted body, and it was male. Onboarding already
asks for sex, and a woman opening Learn was shown a man's chest to tap.

A female body now exists. It is built in the 3d-models repository from a CC0
base mesh (Blender Studio's Human Base Meshes) and cut by this repository's
own `split.py`, from a fit OBJ and a labels file in the male's formats. So it
keeps his contract: the atlas frame at his height, 120,000 triangles, the
region map, and the same node names. It adds two, `skin_breast_l` and
`skin_breast_r`, which render and never select.

The app had one slot for a model. The install script deleted every other
`body-*.glb` and repointed the manifest, so installing her removed him.

### Decision

Two slots, and the profile picks.

- **Install.** `install-anatomy-model.mjs --body female` writes
  `body-female-<hash>.glb`; with no flag it writes the male's
  `body-<hash>.glb`, as before. It only deletes older copies of the body it
  installs. The manifest gains `bodies: { male, female }`, and the male is
  also written at the top level, in the old `{ "model", "bytes" }` shape.
- **Choose.** `bodyFor(sex)` is female for `'female'` and male for anything
  else, `null` included. `useSculptedBody(body)` loads that body, cached per
  body and per file.
- **Fall back, never worse than before.** Female requested and not installed:
  the male sculpt. Neither installed: the generated body, silently. Male
  requested and only the female installed: the generated body, because a male
  profile was never shown hers.
- **Wait for the profile.** Until it has been read once the body is `null`,
  nothing is fetched and the placeholder shows.
- **CI.** `ANATOMY_FEMALE_MODEL_URL` is a second, optional secret. When it is
  missing, the step logs a line and skips.

### Rejected

- **One slot, swapped per build.** Every user would get the same body.
- **A `female` key beside the old top-level fields, with no `bodies` map.**
  It has no duplication, but it makes the two bodies different shapes in the
  file for no reason except history. The map says what the manifest is. The
  duplicated top-level line is there so phones on the previous build keep
  working. Those phones get a new manifest from the network while their
  service worker still serves the old code.
- **Showing the male while the profile loads, then swapping.** Learn already
  waits rather than flash the generated body before the sculpt. Drawing him
  first would bring back the same flash, and would download him for a woman
  who never sees him.
- **Separate names for the female's muscles.** Same slugs, same nodes: the
  taxonomy, the exercises and the heat map need no second copy. Only her
  breast skin is new, and it is not a muscle.

### Consequences

- A profile's sex now changes what Learn and Profile draw. Sex is set once,
  and an account made before onboarding asked sets it in Metrics. The body
  then switches without a reload, and a body already loaded is not fetched
  again.
- `installed-bodies.test.ts` checks every installed body against
  `checkModelContract`. It also checks that the female's only extra nodes are
  her breast skin. Like the male's check, it is skipped where nothing is
  installed.
- She is not the male's licensed sculpt, but she is handled like him. She is
  never committed, the pre-commit hook and `.gitignore` apply to her, and she
  reaches production only when her file is uploaded behind the new secret.

---

## ADR-0097 — Five more pieces wear the kit they need: seated row, hack squat, pec deck, calf raise, dip bar

**Status:** accepted · **Date:** 2026-09-28 · **Phase:** 7

**Builds on ADR-0084, ADR-0085, ADR-0087 and ADR-0090.** The seated row
machine, the hack squat, the pec deck, the calf raise machine and the dip bar
are the nineteenth through twenty-third keys into `equipment-art.ts`, made
the same way as the previous eighteen: same container, same sizes, same hero
treatment, no new CSS and no per-asset framing override.

### Assets

Same two-step pipeline as ADR-0084 (icon: plain downscale of the shadowless
trimmed-square `<name>_icon.png` to 168px; hero: zero the alpha of every
not-fully-opaque pixel, crop to the fully-opaque bbox plus a 50px pad,
downscale to 1200px wide, WebP q82). It ran as a small Node/`sharp` script
against `apps/mobile/node_modules`, not checked in, as with the previous
batches. Before touching the new pieces, the script was run on the trap
bar's sources and diffed against the committed `trap-bar.png` and
`trap-bar-hero.webp`. Both came out pixel-identical.

That check caught a trap. A first draft wrote the icon as a **palette** PNG,
which differed visibly from the shipped truecolour RGBA icons (up to 179/255
on edge pixels). The icons are truecolour; write them without quantisation.

Asset names follow the equipment drawn: `seated-row-machine`, `hack-squat`,
`pec-deck`, `calf-raise-machine`, and `dip-bar`. The catalogue's equipment
row for Chest Dip is `dip-station`, but the render is a wall-mounted dip
bar, not a free-standing station, so the art is filed under what it shows.

Shapes: the pec deck is the most portrait render yet (about 0.64:1, one tall
spine tower). The dip bar is about 2.57:1, second only to the EZ bar. The
seated row (0.96:1), hack squat (1.19:1) and calf raise (1.12:1) are near
square. All five were checked by eye before shipping, on a sheet and in the
running app: fully in frame, no shadow fringe, title legible.

### The map, by `3d-models/EQUIPMENT.md`

- **Seated row machine**: `seated-cable-row` (1). This is the render
  ADR-0085 held Seated Cable Row back for. It stays off the cable machine.
- **Hack squat**: `hack-squat` (1).
- **Pec deck**: `pec-deck` (1).
- **Calf raise machine**: `seated-calf-raise` and `standing-calf-raise` (2).
  The render is a seated calf raise. Standing points at it too, as the
  compromise `EQUIPMENT.md` records, the same call as Recumbent Bike on the
  upright bike.
- **Dip bar**: `chest-dip` (1).

`hanging-leg-raise` stays on `PULL_UP_BAR`. It hangs from that bar, and no
leg-raise machine has been modelled.

### Tests

`exercise-icons.spec.ts` and `exercise-hero.spec.ts` each gained one row per
new exercise key in their existing parametrised cases, with Seated Calf Raise
standing in for the calf raise. Both files used **Seated Cable Row** as their
"exercise with no render" fixture, and it now has one. They now use **Plank**,
which is bodyweight and so, per `EQUIPMENT.md`, will never get a render. The
fixture should not go stale again.

### Consequences

Fifty-four of sixty-two exercises now carry a render (forty-eight after
ADR-0090, plus these six). Eight remain on the placeholder square: the five
one-off machines still under `EQUIPMENT.md`'s "Not modelled yet" (lying leg
curl, air bike, rowing machine, ski erg, stair climber), the two bodyweight
exercises, and `close-grip-bench-press`, which stays unmapped per ADR-0084's
own judgment call.

`3d-models/EQUIPMENT.md` gained an **Integrated in app** note under each of
the five sections. The cable machine note also lost its stale
"not-yet-modelled" description of the seated row. `3d-models/CLAUDE.md` needed
no change. All five pieces were already in `common/make_outputs.py`'s `SET`,
and `contact_sheet.png` was rebuilt after the last of them. That file's own
maintenance rules say finished pieces are not listed there, and app
integration does not touch the modelling brief.

## ADR-0098 — The exercise list splits two rows by kit and gains five

**Status:** accepted · **Date:** 2026-10-01 · **Phase:** 7

### Context

A round of changes to the exercise list, asked for as one PR: split the
preacher curl by bar, split the seated row by station, give the cable lat
pullover its own row, and add a T-bar row and a wall sit. A barbell curl was
also asked for. `barbell-curl` already existed, and the ask turned out to be
broader: the curl should come in its common variations, one row per kit.

### Decision

One migration, `20261001120000_exercise_list_changes.sql`.

- **Preacher curl.** `preacher-curl` keeps its id and history and is renamed
  **Preacher Curl (EZ Bar)**, which is what its station (`ez-bar`) and render
  already said. **Preacher Curl (Barbell)** is new, `barbell-preacher-curl`,
  on `barbell` with `preacher-bench` secondary.
- **Curls.** Six more rows beside `barbell-curl` and `hammer-curl`:
  **Preacher Curl (Dumbbell)** (one arm, `preacher-bench` secondary),
  **Dumbbell Curl**, **EZ Bar Curl**, **Cable Curl**, **Incline Dumbbell
  Curl** (`incline-bench` secondary) and **Concentration Curl**. Kit changes
  the load and the range enough that a logged weight means nothing without
  it, so these are separate exercises rather than notes on one.
- **Seated row.** The row named "Seated Cable Row" was already the machine:
  its station is `seated-row-machine` and since ADR-0097 it wears that render.
  It is renamed **Seated Row Machine** and its slug moves to
  `seated-row-machine`. The freed `seated-cable-row` slug goes to the new
  **Seated Cable Row Machine**, on `cable-machine`. Nothing on the user side
  stores an exercise slug (sessions, sets and plans hold the id), so the move
  is safe; the only consumers are the `/exercises/:slug` route and
  `equipment-art.ts`.
- **Cable lat pullover.** Twice before this was answered with
  `straight-arm-pulldown`. It was asked for again as its own entry, and the two
  are done differently: the pulldown standing tall with a straight bar, the
  pullover hinged forward with a rope, pulled through to the hips. It is a new
  row, `cable-lat-pullover`, and the pullover aliases move off the pulldown.
- **T-bar row.** New, `t-bar-row`, filed under `barbell` (bar in a corner or a
  landmine). A dedicated T-bar station would be a new equipment-picker item,
  which ADR-0010 makes its own decision.
- **Wall sit.** New, `wall-sit`, time based like the plank, `bodyweight-only`.

### Renders

`barbell-preacher-curl` wears `BARBELL`; the dumbbell, dumbbell preacher,
incline and concentration curls wear `DUMBBELL` (the implement, not the bench,
as with the incline dumbbell press); `ez-bar-curl` wears `EZ_BAR`;
`seated-cable-row`, `cable-lat-pullover` and `cable-curl` wear `CABLE_MACHINE`; `seated-row-machine` keeps
`SEATED_ROW_MACHINE`. The T-bar row has no render yet; a model is to come. The
wall sit is bodyweight and stays off the map, like the plank.

### Consequences

Seventy-three exercises, sixty-three with a render. `seed.test.ts` pins the new
count, the wall sit among the holds, both new rows in the horizontal pull
pattern, the cable lat pullover as its own row, and the split rows' names and
stations. The two e2e icon/hero specs follow the renames, and the icon spec
escapes the brackets in "Preacher Curl (EZ Bar)" before building its regex.

---

## ADR-0099 — The lying leg curl wears its own machine

**Status:** accepted · **Date:** 2026-10-01 · **Phase:** 7

**Builds on ADR-0084 and ADR-0097.** The lying leg curl is the twenty-fourth
key into `equipment-art.ts`, made the same way as the previous twenty-three:
same container, same sizes, same hero treatment, no new CSS and no per-asset
framing override.

### Assets

Same two-step pipeline as ADR-0084 and ADR-0097 (icon: plain downscale of the
shadowless trimmed-square `lying_leg_icon.png` to 168px, truecolour; hero:
zero the alpha of every not-fully-opaque pixel, crop to the fully-opaque bbox
plus a 50px pad, downscale to 1200px wide, WebP q82), as a small Node/`sharp`
script against `apps/mobile/node_modules`, not checked in. Run on the trap
bar's sources first, it reproduced the committed `trap-bar.png` and
`trap-bar-hero.webp` pixel for pixel.

The asset is `lying-leg-curl`, after the machine. The render is the Life
Fitness Insignia SS-LC, the prone station. The hero is near square (about
0.94:1, a tall stack tower behind a low bench) and was checked by eye before
shipping: fully in frame, no shadow fringe.

### The map

- **Lying leg curl**: `lying-leg-curl` (1).

It does not join `LEG_CURL_EXTENSION`. That render is a seated station, with
an upright seat and four stacked rollers. This one is a prone bench with a
cranked pad and one roller. `3d-models/EQUIPMENT.md` already held Lying Leg
Curl off the seated render for that reason.

### Tests

`exercise-icons.spec.ts` and `exercise-hero.spec.ts` each gained one row for
Lying Leg Curl in their existing parametrised cases.

### Consequences

Sixty-four of seventy-three exercises now carry a render. Nine remain on the
placeholder square: the four one-off cardio machines still under
`EQUIPMENT.md`'s "Not modelled yet" (air bike, rowing machine, ski erg, stair
climber), the T-bar row (a model is to come, per ADR-0098), the three
bodyweight exercises (push-up, plank, wall sit) and `close-grip-bench-press`,
which stays unmapped per ADR-0084.

---

## ADR-0100 — Push-up, plank and wall sit wear the exercise mat

**Status:** accepted · **Date:** 2026-10-01 · **Phase:** 7

**Builds on ADR-0084 and ADR-0097.** The exercise mat is the first render
that is not a catalogue equipment type. Push-Up, Plank and Wall Sit are
`bodyweight-only`, and until now they sat on the placeholder square. It is
the first piece to ship an **icon with no hero**, the `hero: null` case
`EquipmentArt` has allowed since ADR-0084 but nothing had used.

### Assets

The icon step of ADR-0084's pipeline: a plain downscale of `mat_icon.png` to
168px, truecolour. The script was checked against the trap bar first and
reproduced its committed assets pixel for pixel.

The asset is `exercise-mat`. The render is a flat black mat with two chrome
push-up bars on it, because the reference photo has them. The bars are also
the only thing standing up off the mat, so they carry the icon.

**No hero.** The mat is about 4:1, against the EZ bar's 2.8:1, the widest
before it. On a 393px phone that is a band under 100px tall at the foot of the
hero. The name sits a quarter of the hero up from the bottom, so it landed on
bare page above the mat. That breaks the one rule every hero keeps: the name
sits on the art. A first local check missed this, because the shape test read
the heading before the name had loaded. CI caught it.

Placing the name relative to the art instead of the hero would fix it, but it
moves the name on every hero page. That is a separate decision. Until then
the mat is an icon, and the three exercises keep the plain header. The hero
spec now checks that path too, with Push-Up.

**The icon is faint, as `3d-models/EQUIPMENT.md` warns.** A mat is the
flattest object in the set. At the house camera's 10° elevation it is a
light-grey sliver with a small chrome knot. The camera is locked across the
set, so this is not bent for one piece.

### The map

- **Exercise mat**: `push-up`, `plank` and `wall-sit` (3).

Wall Sit is a stopgap: it needs a wall, not a mat. `EQUIPMENT.md` records the
same call, the way Standing Calf Raise borrows the seated render.

### Tests

`exercise-icons.spec.ts` gained a Push-Up row, and `exercise-hero.spec.ts`
checks that Push-Up, with an icon but no hero, keeps the plain header. Both
used **Plank** as their "exercise with no render" fixture, which ADR-0097
picked because a bodyweight exercise would never get a render. That did not
hold. The fixture is now **Close-Grip Bench Press**, which ADR-0084
left unmapped by judgment, so it is not waiting on a model. The air bike,
rowing machine, ski erg, stair climber and T-bar row all are.

### Consequences

Sixty-seven of seventy-three exercises now carry an icon (sixty-four after
ADR-0099, plus these three). Sixty-four have a hero. The six with no art at
all are the four cardio machines under `EQUIPMENT.md`'s "Not modelled yet",
the T-bar row, and `close-grip-bench-press`.

---

## ADR-0101 — Seven new renders, the incline presses swap benches, and the close-grip press takes the bench

**Status:** accepted · **Date:** 2026-10-02 · **Phase:** 7

**Builds on ADR-0084 and ADR-0097. Reverses two calls from ADR-0084 and
ADR-0085, at Milan's request.** Seven renders from `3d-models/` join
`equipment-art.ts`: the incline bench, the T-bar, the standing calf raise,
the seated cable row, the rowing machine, the ski erg and the stair climber.
They use the same container and sizes as the rest, with no new CSS and no
per-asset framing override. Milan asked for all of it in one PR.

### Assets

Same pipeline as ADR-0099. Icon: a plain downscale of each `*_icon.png` to
168px, truecolour. Hero: zero the alpha of every pixel that is not fully
opaque, crop to the opaque bbox plus a 50px pad, downscale to 1200px wide,
WebP q82. The script was run on the lying leg curl's sources first and
reproduced both committed files byte for byte.

Hero shapes run from 0.56:1 (the ski erg, now the most portrait in the set)
to 1.35:1 (the rowing machine). That range is well inside what the shape
test already passes. The mat failed it at 4:1. All seven were checked by eye
on the dark page colour: fully in frame, with no shadow fringe.

### The map

- **Incline bench** (new): `incline-barbell-press`. This is a fixed Olympic
  incline bench with its own J-hooks, which is the station the exercise is
  done on. It moves off the adjustable bench.
- **Adjustable bench**: `incline-dumbbell-press`, which moves off the
  dumbbell. ADR-0085 kept it on the dumbbell because the implement is what it
  needs. Milan's call is that the inclined back is what tells it apart from
  the flat dumbbell press in a list. `incline-dumbbell-curl` stays on the
  dumbbell.
- **Bench**: `close-grip-bench-press` joins `barbell-bench-press`. ADR-0084
  left it unmapped because the render is "a flat bench" and the close-grip
  press is not a separate one. It is done on that same flat bench and rack,
  so it now wears that render.
- **Seated cable row** (new): `seated-cable-row`, the selectorised low row
  (a tower with its own stack, a long bench and footplates). It moves off the
  cable machine. `seated-row-machine` keeps its plate-loaded render.
- **Standing calf raise** (new): `standing-calf-raise`. It moves off the
  seated calf raise, which it had borrowed since ADR-0097.
- **T-bar** (new): `t-bar-row`. This is a chest-supported T-bar station.
  The exercise stays filed under `barbell` in the equipment picker
  (ADR-0098). This is only what it is drawn as.
- **Rowing machine**, **ski erg** and **stair climber** (new): one exercise
  each, with the same slugs.

### The rename

`incline-barbell-press` is renamed from "Incline Barbell Press" to
**"Incline Barbell Bench Press"**, so it reads as the incline form of
"Barbell Bench Press". This is a follow-up migration that updates the row in
place: the slug, the id and the history do not change. "incline barbell
press" joins the aliases so a search for the old name still finds it.

### Tests

`exercise-icons.spec.ts` and `exercise-hero.spec.ts` gained one row for each
new key. Each spec also kept or moved a row for every swap. Both used
**Close-Grip Bench Press** as their "no render" fixture (ADR-0100), and
that row now has art. The fixture is now **Air Bike**, the last exercise with
none. When it gets a render, the fixture needs to change again.

### Consequences

Seventy-two of seventy-three exercises now carry an icon, and sixty-nine
carry a hero (the three on the mat have none). Only the air bike remains on
the placeholder square.

---

## ADR-0102 — The squat and the bench press show a demonstration loop

**Status:** accepted · **Date:** 2026-10-03 · **Phase:** 7

The first two demonstration loops come from `3d-models/mannequin`: a clay
mannequin doing one rep of Barbell Back Squat and Barbell Bench Press, in the
same kit, camera and light as their icons. Each loop is 2.6 s at 15 fps and
seamless. `exercise-demos.ts` maps exercise slug to its three files. An
exercise with no entry renders exactly what it did before.

### Where it shows

At the top of the **How to do it** card on the exercise's page, above the
numbered steps. It shows the movement the steps describe. The cues card stays
first, because the cues are still the answer when there is no signal. The
loop is square, the column's width, and at most 360px, so the 720px source is
sharp on a 2x screen. Its accessible name is "Barbell Back Squat
demonstration". It holds no text.

It is not in the exercise list. A moving figure at 56px reads as noise, and
the list must not download a loop at all.

### MP4 on dark, WebP on light

Each loop ships as an H.264 MP4 (170–190 KB, opaque on `#1C1C1C`), an
animated WebP (2.2–2.7 MB, transparent), and two posters of the first frame:
one on `#1C1C1C` (~20 KB) and one transparent (64–75 KB). The MP4 is about a
twelfth of the WebP. But it is
opaque, so it can only play where the surface is its own background.

**No surface in the app was `#1C1C1C`.** The dark page is `#1f1e1d` and the
dark card `#262624`. Both are close enough to look like a match and far
enough to show the MP4 as a faint square. So the loop plays in a panel of its
own, a new token `--bg-demo`:

- **Dark:** `#1c1c1c`, exactly the render background. The MP4 fills it with
  no edge.
- **Light:** `#f5f3ee`, the page colour, a step down from the white card. The
  transparent WebP plays on it.

The panel also fixes something in the WebP. Its contact shadow is cut off at
the frame's bottom and left edges, with alpha up to about 130 at the cut. On
a bare card that cut is a hard line. On the panel it falls on the panel's
edge.

`demoFormat` picks the file from the panel's colour, not the theme's name. It
returns the MP4 only on an exact match. A unit test pins the dark token to
the render background, so if the token drifts by one level, every dark view
fails a test instead of quietly becoming a 2.5 MB WebP.

**Rejected:** the WebP everywhere, as the brief allows for any surface that
is not `#1C1C1C`. That costs 2.5 MB a view in the default theme and leaves
the shadow cut showing on the card. Also rejected: the MP4 straight on the
`#262624` card, which shows its square.

### Reduced motion

With `prefers-reduced-motion: reduce`, the panel shows the poster and no
`<video>`. The MP4 and the animated WebP are never fetched. A figure
squatting on repeat is exactly the motion that setting exists to stop. The
setting is read live, so changing it with the page open takes effect at once.

The still follows the same rule as the loop (`demoPoster`). On the dark panel
it is the opaque poster. Everywhere else it is a transparent poster, so it is
never a dark square on the light panel. That file is frame 1 with its alpha
and contact shadow, 720px, 64–75 KB. `render_loop.py` in 3d-models now writes
it (`--post`, or `--transparent-poster` on its own). It is encoded with the
loop's WebP settings, and on the light panel it matches the loop's first frame
pixel for pixel.

### Loading, pausing, failing

- **Lazy.** Nothing is fetched until the panel is within 200px of the screen.
- **Not precached.** The service worker precaches everything in `dist`, which
  would download every loop at install, before anyone opens an exercise. A
  set of loops is megabytes, and every new exercise adds more. Vite now emits
  anything from `src/assets/demos/` into `assets/demos/` (`assetFileNames` in
  `vite.config.ts`). `shouldPrecache` leaves that folder out, the way it
  leaves out the anatomy model. The files are still fingerprinted, so the
  worker serves them cache-first once fetched. Precaching the MP4 would also
  break playback in Safari: a `<video>` asks for byte ranges, and the worker
  would answer with the whole cached file.
- **Off screen or tab hidden.** The video pauses and resumes. An animated WebP
  cannot be paused, so it is taken out of the page and put back. The loop is
  seamless, so restarting looks the same as resuming. The browser keeps the
  bytes in memory, so it is not downloaded again.
- **Failure.** If a file fails, the panel goes and the card is the heading and
  the steps again. There is no error state, because the steps are the real
  instructions.

**Consequence:** on the web build with no connection, the loop is absent. The
WebP and the poster are runtime-cached once seen. The MP4 arrives as range
responses (206), which the worker does not store. Offline playback would need
range support in the worker, which is not part of this change. The native
apps bundle `dist`, so they are not affected.

### Assets

The eight files are copied from `3d-models/mannequin/previews/` byte for byte
and checked by SHA-256. They are renamed only to the app's kebab-case slugs:
`barbell-back-squat.mp4`, `barbell-back-squat.webp`,
`barbell-back-squat-poster.webp` and
`barbell-back-squat-poster-transparent.webp`, and the same for the bench
press. The figure
is built from CC0 geometry and the kit is this project's own models. They are
committed like the equipment icons, with no install step.

**Not through LFS.** `.gitattributes` sends `*.mp4` to Git LFS, but no
workflow checks LFS out. Through LFS, CI and Pages would bundle 130-byte
pointer files, and the dark-theme loop would fail in production and quietly
drop to no panel. A scoped exception keeps `apps/web/src/assets/demos/*.mp4`
in plain git. Milan's call: the two MP4s total 360 KB, less than either
transparent WebP, which were never LFS files. The alternative was `lfs: true`
on all seven checkout steps, with LFS bandwidth spent on every CI run. The
global `*.mp4` rule still covers any large video. `.githooks/pre-commit`
matched extensions alone, so it now also asks `.gitattributes` whether LFS
manages the path. The exception passes, and a raw `.mp4` anywhere else is
still refused (checked by staging one).

The map is one entry per exercise, not per piece of kit as in
`equipment-art.ts`. A loop shows a movement, and the close-grip press is a
different movement on the same bench. Adding a loop is four files in
`src/assets/demos/` and one line in `exercise-demos.ts`.

### Tests

- `exercise-demos.test.ts`: both exercises are found, an unknown one gives
  `null`, the MP4 plays only on `#1C1C1C`, the dark and light tokens choose
  correctly, and reduced motion gives the poster.
- `precache.test.ts`: the loops are built into `assets/demos/` and left out
  of the precache, while every other asset keeps its name and stays
  precached. These tests fail on the previous config. They resolve the real
  Vite config, and they live in `service-worker/` because only the
  `tsconfig.node.json` project can import both halves. The same test under
  `src/` typechecked locally against a stale build of that project and failed
  in CI, as `vite-config.test.ts` already warns.
- `exercise-demo.spec.ts`: both loops play and are square and at most 360px.
  The close-grip press keeps its card. A blocked file removes the panel with
  no error (this test fails without the `onError` handler). Neither the list
  nor the install downloads a loop. Reduced motion asks only for the poster,
  and in light it is the transparent one (this test fails with the opaque
  poster). The light theme plays the WebP.

## ADR-0103 — Thirteen more exercises show a demonstration loop

**Status:** accepted · **Date:** 2026-10-05 · **Phase:** 7

`3d-models/mannequin` rendered three more batches of loops in the same kit,
camera, light and format as the first two (ADR-0102). They go into the same
map, `exercise-demos.ts`, the same way. The player, the format choice, the
reduced-motion rule and the list rows are unchanged.

| Exercise | Slug | Kit in the loop | Loop |
|---|---|---|---|
| Conventional Deadlift | `conventional-deadlift` | floor barbell | 2.6 s |
| Romanian Deadlift | `romanian-deadlift` | floor barbell | 2.6 s |
| Barbell Row | `barbell-row` | floor barbell | 2.33 s |
| Barbell Curl | `barbell-curl` | floor barbell | 2.6 s |
| Overhead Press | `overhead-press` | squat rack | 2.6 s |
| Dumbbell Bench Press | `dumbbell-bench-press` | flat bench, two hex dumbbells | 2.6 s |
| Dumbbell Curl | `dumbbell-curl` | two hex dumbbells | 2.6 s |
| Lateral Raise | `lateral-raise` | two hex dumbbells | 2.6 s |
| Push-Up | `push-up` | mat with push-up bars | 2.33 s |
| Pull-Up | `pull-up` | wall pull-up bar | 2.8 s |
| Chin-Up | `chin-up` | wall pull-up bar | 2.8 s |
| Lat Pulldown | `lat-pulldown` | lat pulldown machine | 2.6 s |
| Leg Press | `leg-press` | linear leg press | 2.6 s |

Every file was checked against ADR-0102's contract before it was copied:
720px square, H.264 at 15 fps with the frame count 3d-models gives, posters
on `#1C1C1C`, WebPs transparent and looping forever. They are copied byte
for byte. Loop lengths now differ, from 2.33 s to 2.8 s, and nothing in the
player assumed 2.6 s, so nothing there changed.

Each loop starts where its lift ends: lockout, chin over the bar, bar at the
chest. Pull-Up, Chin-Up, Lat Pulldown and Leg Press show the figure's back,
because that is how a lifter faces that kit and how its icon is drawn. That
is deliberate. Dumbbell Bench Press shows a bench as well as the dumbbells,
while its list icon stays the dumbbell.

### The bench press is re-rendered

The four `barbell-bench-press` files are replaced. The old loop let the bar
cross the chest by a fraction of a millimetre. The new one stops it 2.4 mm
higher. The filenames are content-hashed in the build, so they change with
the bytes and no cached copy of the old loop is served.

### Dumbbell Curl, not "Dumbbell Bicep Curl"

3d-models named this loop `dumbbell_bicep_curl` and asked for an exercise of
exactly that name, warning that the list might only have Hammer Curl. There
is no row with that name. There is `dumbbell-curl`, added in ADR-0098: palms
forward, both dumbbells to the shoulders, with "dumbbell bicep curl" among
its aliases. That is the movement in the loop, so the loop maps to it. The
files are installed under the app's slug, `dumbbell-curl.*`, like every
other loop.

**Rejected:** Hammer Curl, which uses a neutral grip, a different movement
in the same kit (its test pins it to `null`). Also rejected: leaving the
loop unmapped until the name was decided. The name was decided, in
ADR-0098, before the loop existed.

### Tests

- `exercise-demos.test.ts`: all fifteen exercises resolve to four files
  each, and Hammer Curl, the close-grip press and an unknown slug give
  `null`. A new test maps every file in `src/assets/demos/` to an entry, so
  a loop copied in without one fails a test instead of shipping unused in
  the bundle. It fails with one extra file in the folder.
- `exercise-demo.spec.ts`: every one of the fifteen plays on its page, square
  and at most 360px, above its steps.

## ADR-0104 — Eleven more exercises show a demonstration loop

**Status:** accepted · **Date:** 2026-10-06 · **Phase:** 7

`3d-models/mannequin` rendered batches 5 to 7: twelve more loops in the same
kit, camera, light and format as ADR-0102. Eleven go into `exercise-demos.ts`
the same way as before. The player, the format choice, the reduced-motion rule
and the list rows are unchanged.

| Exercise | Slug | Kit in the loop | Loop |
|---|---|---|---|
| Hammer Curl | `hammer-curl` | two hex dumbbells | 2.6 s |
| Rear Delt Fly | `rear-delt-fly` | two hex dumbbells | 2.6 s |
| Close-Grip Bench Press | `close-grip-bench-press` | flat bench press | 2.6 s |
| Incline Dumbbell Press | `incline-dumbbell-press` | adjustable bench, two hex dumbbells | 2.6 s |
| Hanging Leg Raise | `hanging-leg-raise` | wall pull-up bar | 2.8 s |
| Front Squat | `barbell-front-squat` | squat rack | 2.6 s |
| Incline Barbell Bench Press | `incline-barbell-press` | Olympic incline bench | 2.6 s |
| Trap Bar Deadlift | `trap-bar-deadlift` | trap bar | 2.6 s |
| Goblet Squat | `goblet-squat` | one hex dumbbell | 2.6 s |
| Skull Crusher | `skull-crusher` | EZ bar on a flat bench | 2.6 s |
| Dumbbell Pullover | `dumbbell-pullover` | one hex dumbbell on a flat bench | 2.8 s |

Every file was checked against ADR-0102's contract before it was copied:
720px square, H.264 at 15 fps with the frame count 3d-models gives, posters
on `#1C1C1C`, WebPs transparent and looping forever. The 44 files are copied
byte for byte and checked by SHA-256. The animated WebPs hold fewer frames
than the MP4s (32–38 against 39–42) because the encoder merges identical
frames at the hold points into one longer frame. Their durations still add up
to the loop's length, and the fifteen loops already shipped do the same.

The 60 files already in `src/assets/demos/` were compared with 3d-models'
current renders. All match, so none is replaced.

The hanging leg raise faces the camera, with its back to the wall, unlike the
pull-up and chin-up. The pullover's range is short, because the figure's head
stops the dumbbell. Both are as 3d-models rendered them.

### Names

3d-models asked by name. Three names differ in the catalogue, and the loop
goes to the row that is the same movement:

- **"Barbell Front Squat"** is `barbell-front-squat`, which the list calls
  **Front Squat**.
- **"Incline Barbell Press"** is `incline-barbell-press`, renamed **Incline
  Barbell Bench Press** by ADR-0101. The slug did not change.
- **"Dumbbell Pullover"** is the name in
  `20260910100000_add_skull_crusher_and_pullovers.sql`, as asked.

### Hammer Curl and the close-grip press now have loops of their own

ADR-0102 and ADR-0103 pinned both to `null`, so that neither would borrow
the bench press's or the dumbbell curl's loop. Each now has its own render,
in its own grip, so the rule still holds. A test checks that the hammer curl
and the dumbbell curl play different files.

### The dumbbell shoulder press is left out

3d-models' `dumbbell_shoulder_press` is a standing press. The catalogue's
Dumbbell Shoulder Press is seated. Its first step is "Sit with back support
and the dumbbells at ear height", one of its aliases is "seated db press",
and its kit includes the incline bench. With that loop on the page, the
steps would say "sit" right under a figure who is standing.

Milan's call: leave it out until 3d-models renders the seated press on the
adjustable bench. Its four files are not copied, because the folder test
fails on any file that has no entry.

**Rejected:** mapping it anyway, which puts a contradiction on the page.
Also rejected: changing the row to a standing press to fit the render. Its
steps, alias and kit all describe the seated press on purpose, and an
exercise's description should not follow from whatever render happens to
exist.

### Tests

- `exercise-demos.test.ts`: all twenty-six resolve to four files each, and
  the folder test still maps every file to an entry. The shoulder press,
  the air bike and an unknown slug give `null`. The hammer curl's loop is not
  the dumbbell curl's.
- `exercise-demo.spec.ts`: all twenty-six play on their pages, square and at
  most 360px, above their steps. The timeout went from 180 s to 360 s for the
  extra pages. The exercise that keeps its old card is now the shoulder press.

---

## ADR-0105 — Friends: read live from Postgres, never through sync

**Status:** accepted · **Date:** 2026-10-07 · **Phase:** out of phase (new feature)

Users can add each other with a short code, see each other's week, lifts and
workouts, compare lifts and start a friend's workout as their own. This
**reverses §12.2 of ADR-0017**, which kept sharing out of v1 ("no sharing
tables, no public routine IDs"). It is a friend list between people who
accept each other, not public sharing: nothing here is visible to anybody who
has not been accepted.

### Friends' data is online-only, and the functions are the access control

The sync rules' `user_data` bucket sends a device only rows whose `user_id`
is in its token, and that parameter *is* the access control between users
(ADR-0030, the header of `sync-rules.yaml`). A friend's training is somebody
else's rows, so carrying it through PowerSync would change what the bucket
means, and a mistake there publishes one person's history to another. So:

- **Two new tables, neither synced nor published**: `friend_profiles` (code,
  sharing switch, last active) and `friendships` (one row per pair). Both are
  in `UNSYNCED_TABLES`; the `powersync` publication is unchanged, so the sync
  rules do not need redeploying.
- **No "friends can read" policy on any training table.** It would be a join
  evaluated per row on the hottest tables, and it would hand a friend every
  column: notes, bodyweight snapshots, generation metadata. Instead every read
  is a `security definer` function (`friends_overview`, `friend_detail`,
  `friend_session`) that takes the caller from `auth.uid()`, checks for an
  **accepted** friendship **and** the friend's sharing switch, and returns
  only the fields the screens show: never an email, a body metric, a birth
  date, a goal type or a note.
- **Every write is a function too.** A request must be found by code, not be
  to yourself, not duplicate one in either direction, and be accepted only by
  the person it was sent to. A table policy cannot say that without also
  letting a requester mark their own request accepted, so the two tables have
  read policies only. This breaks the schema test's "owner `FOR ALL` policy
  on every user table" rule on purpose; `friends.test.ts` has their own
  assertions, including that a stranger, a pending request, a declined one and
  a friend who stopped sharing get nothing from every function.
- The screens say so when there is no connection, the way Send feedback and
  account deletion do (ADR-0088, ADR-0065), and the sharing switch in Settings
  needs a connection to change, because it is the server that decides what a
  friend is sent. **One thing works offline:** a friend's workout you have
  opened is kept on the phone (the last ten, in local storage, cleared on
  sign-out), so it can be started in a basement with no signal.

### The friend code

Six characters from 31: the digits and capitals without `0 O 1 I L`, the ones
misread off a screen or misheard across a gym. About 887 million codes.
Generated by `random()` with a retry on collision, not a cryptographic source:
a code is not a secret, it only lets somebody *ask*. Typed input ignores case,
spaces and dashes, and is checked for shape on the phone before it is sent.
Every account gets one at signup (`handle_new_user`), and the migration
backfills every existing account.

Requests are capped at twenty an hour by a `before insert` trigger, like
feedback's. A **decline is silent**: the person declined is told "You've
already sent them a request" if they ask again, never that they were refused.
The person who declined can still ask later, and asking turns the row round.
If both people ask each other, the second ask is a yes. Removing a friend
deletes the row, and either can start again.

### Sharing, on by default

"Share my training with friends" is on by default, because a friend has been
accepted by you before they can see anything. Off, friends see your name and
"Not sharing their training", and no workouts, lifts, dots, streak or online
status.

### Presence

"Online now" means active in the last five minutes. The phone reports that it
is open when the app opens, when it comes back to the foreground, and every
four minutes while it stays visible, never more often. Only a report on open
and foreground would let a lifter with the app open between sets drift to
"Last seen 6 min ago" mid-workout. The server ignores anything more often than
every two minutes. The timestamp lives on `friend_profiles`, not on the synced
`profiles` row, so it costs no sync traffic and cannot collide by
last-write-wins with a profile edit made on another device.

### Week dots and the streak are worked out on the viewer's phone

The server sends the start times of a friend's finished workouts over the last
year. The phone decides which day each was, in the **viewer's** timezone and
week start, which the server does not know. Dots: a day is trained when a
finished workout started on it. Streak: consecutive weeks in which the number
of distinct days trained reached the friend's **current** goal
(`training_goals.days_per_week`). The week in progress counts once it is hit
and never breaks the streak before then. **A friend with no goal is held to one
workout a week**, low on purpose: a streak should reward turning up, and no
streak until a goal is chosen would hide the one number that does. The streak
uses the viewer's week start too, so it agrees with the dots beside it.

### Best lifts: external load only

"Best" is the heaviest weight on a completed working set (no warm-ups) from a
finished workout, on **external load only**. On a pull-up the weight field is
added or assisted load on top of a bodyweight this feature never shows, and
"heaviest" on an assisted set is the wrong way round. So bodyweight lifts are
not compared. The rule exists twice, `best_lifts()` in SQL for a friend's
history and `bestLiftsByExercise` in core for your own, and a schema test runs
both over the same rows. The Big 3 are `barbell-back-squat`,
`barbell-bench-press` and `conventional-deadlift`. Comparisons are made after
rounding to the viewer's unit, so two lifts that both read "100 kg" are level.

### "Do this workout" is a `manual` session

It starts a session with the friend's exercises, in their order, with their
number of completed working sets, and **your** weights from the same prefill
a routine uses (ADR-0079). The friend's numbers are never prefilled. Their top
set is shown beside each exercise ("Alex: 5 × 100 kg") from a note kept on
the phone, not in your synced rows, so a friend's numbers do not stay in your
account after they stop sharing. An exercise you have never done starts
empty, as one added from the library does. With a workout already open, the
button is disabled with "Finish the workout you have open" and a link to it,
the same handling routines use.

**`source` stays `'manual'`.** `source` decides how a workout runs (`past` has
no clock, `routine` needs a routine id), and a friend's workout runs exactly
like one built by hand. A new value would need the check constraint changed,
and a session uploaded before that migration reaches the server is refused and
discarded, not retried (ADR-0061). That risk buys no behaviour.

### Navigation

The tab bar is Learn · Friends · Home · Profile · Settings. Progress left the
bar for Home's fourth tile, which is now always Progress (the routines stay on
Profile and the 3D model on Learn), and `/progress*` lights Home.

### Also

- Display name: Friends asks for one before showing a code, though the
  welcome questions already require one, so this mostly reaches older
  accounts. It waits for the profile row to sync before deciding a name is
  missing.
- "Download your data" is made on the device (ADR-0064), and friends are not
  on the device. The file gains a `friends` section (your code, the switch,
  your friends' names, requests waiting) when the server can be reached, and
  says it was left out when it cannot.
- Deleting an account cascades its code, friendships and requests.
- The leaderboard sub-tab is shown, greyed with "Soon", and not built. (Built
  in ADR-0106.)
- `pnpm dev:fake` runs the app against the e2e fake backend with seeded
  friends (`e2e/dev-fake.ts`), so the feature can be tried without touching
  Supabase.

## ADR-0106 — The friends leaderboard

**Status:** accepted · **Date:** 2026-10-08 · **Phase:** out of phase (new feature)

The greyed Leaderboard sub-tab on Friends (ADR-0105) is built: you and every
friend who shares their training, ranked on one of **workouts, weight lifted,
sets or time training**, over **this week or this month**.

### Calendar periods that reset

A week runs from the viewer's own week start, a month from the 1st, and both
start again at zero. A rolling seven days never resets, so there is never a
moment when everybody is level and never a finish; a calendar week has both,
and it is what makes "last week's winner" a thing that exists. The heading
says how long is left ("This week · 4 days left").

### What is counted

Each stat uses a rule the app already had, so the board never disagrees with
the progress screen about the same training:

- **Workouts**: finished, with at least one ticked working set.
- **Sets**: ticked working sets of lifting. A cardio bout is not a set, as on
  the Sets chart (ADR-0069).
- **Time**: first ticked set to last, never how long a workout was open — and
  the app already closes a forgotten workout at its last set (ADR-0077), so
  nobody climbs by leaving one running. A bout's clock starts when the bout
  began. A workout logged afterwards from the calendar has no clock and adds
  no time; it counts for everything else.
- **Weight**: load × reps on those sets, **external load only**. A weighted
  pull-up counts its plate, and a bodyweight or assisted set counts nothing.
  Counting the body would let anybody work out what a friend weighs (ten
  pull-ups is ten bodyweights), and the friend screens never show a body
  metric. Weight is ranked in whole kilograms or pounds, whichever the viewer
  reads, so two totals that read the same are level — as with best lifts.

A workout belongs to the period it started in. Ties share a place (1, 1, 3)
and read alphabetically. Somebody who has done nothing has no place and sits
at the bottom with a dash.

### Who is on it, and where the numbers come from

**Friends' numbers** come from one new function, `friends_leaderboard(since)`,
in the shape of the others (ADR-0105): the caller from the token, only
accepted friendships, and workouts only for a friend who shares. A friend who
does not share is left off, and a line under the board says so. It sends one
tally per finished workout (start, clock, sets, weight), not totals, because
"this week" depends on the viewer's timezone and week start, which the server
does not know. Nothing in it is new to a friend: `friend_session` already
shows every set of these workouts.

The phone asks from the start of last month, which covers this period and the
last for either toggle, so one request serves every switch. The server sends
nothing earlier than the start of last month (with a day's slack either side
for timezones), whatever is asked for.

**Your numbers** come from the phone (`HistoryRepository.boardSets`), so a
workout you have just finished is on the board before it uploads. The rule
exists twice — `board_workouts` in SQL, `tallyWorkouts` in core — and a schema
test runs both over the same rows, as for best lifts.

### Three things to make it a race

- **The gap**, under your own name: "4,485 kg behind Sam", "Level with Alex",
  "2 workouts ahead of Sam". With nothing logged yet it is the lowest score on
  the board: the first place in reach.
- **A crown** on last week's winner (last month's, on the month's board), for
  the chosen stat, shared on a tie and nobody's after a period nobody trained
  in. Today's friends compete for it: one added since is in, one who stopped
  sharing is out.
- **Arrows** for places moved since the end of yesterday. Somebody with no
  place yesterday counts as just below the last place, so a first workout
  shows as a climb and nobody falls from nowhere; on a period's first day
  nothing has moved.

All three are worked out from the same tallies; nothing new is stored.

### Not done

- "Alex just overtook you" needs a notification on a locked phone, which waits
  for the native build (ADR-0077's "What this is not").
- **Most improved** (against your own last four weeks) and **one-to-one
  challenges** are planned as their own pieces of work.

## ADR-0107 — Workout polish: the gap under the tab bar, red for destructive, and rest by kind of lift

**Status:** accepted · **Date:** 2026-10-08 · **Phase:** out of phase (fixes from testing)

Six fixes from a round of testing on the phone, shipped together.

### The empty strip under the tab bar

On the installed iPhone app, every screen had a strip of about 60pt of empty
page under the tab bar that could not be scrolled away. It was the status bar's
height. With `apple-mobile-web-app-status-bar-style: black-translucent`, iOS 26
sizes the home-screen web view one status-bar height short of the screen's
bottom (WebKit bug 301108). `innerHeight`, `100%`, `dvh` and `lvh` all report
the short value, and the strip is outside the page, so no CSS can paint into
it.

**Chosen:** the status bar is `default`. iOS keeps the status bar's strip for
itself, coloured from `theme-color` (which `lib/theme.ts` already keeps in step
with the theme), and the web view runs to the real bottom edge. The top safe
area becomes zero, and `pt-safe-top` still pads by it.

**Rejected:** measuring `screen.height − innerHeight` at runtime and stretching
the layout by the difference. It depends on the bug's exact shape on each iOS
release, and it misfires the day Apple fixes it. Several other web apps hit by
the same bug made the same switch.

### "First time" is gone, and the hint has its unit

The line over each set said "First time" when there was no history. It sat
right above the tick and read as that button's label. Now nothing shows until
there is a last time, and then it reads "Last: 100kg × 8" (or lb).

### Destructive actions are red

A new token, `--text-danger` (`text-destructive` in Tailwind), is the red for a
destructive action written as text. `--danger` is a fill. As text it is 2.8:1
on the page, and in the light theme it sits too close to the accent. The new
red is a plain red, clear of the orange accent, and AA on every surface in both
themes (`tokens.test.ts`). It applies to the exercise card's Remove (now with a
bin), Delete on a set or warm-up, Remove on a cardio bout, the routine editor's
bin, the calendar's bin, Remove friend, and Delete my account. `Button` gains a
`danger-outline` variant, red text on a red-edged button, for destructive
actions that are not the point of their screen: Discard next to Finish workout,
and Remove next to a body measurement. The filled red `danger` stays for the
one action a screen exists to do, like Delete workout.

### Removing an exercise asks first

The exercise card's Remove sits where a thumb lands while scrolling back
through a workout, and one stray tap took every set logged under it. It now
opens a small in-app dialog ("Remove Bench Press? The 3 sets you logged on it
go with it."), with Cancel focused. The undo toast after removing stays. This
is in the app rather than `confirm()`, because on the installed iPhone app that
is a grey system sheet headed with the site's address. The four existing
`confirm()` calls are unchanged.

### Rest by kind of lift

Settings → Rest timer: one switch, then a time for **compound** and one for
**isolation** lifts, in 15-second steps from 0:15 to 10:00. Off by default, and
off is what the timer always did. On, the lifter's time wins over each
exercise's own (`restSecondsFor`'s new first input). A time typed into Settings
is a decision, and a squat that kept its own 180 after being told 120 would
read as the setting being broken. The rest is worked out when the set is
ticked, so a change made mid-workout applies to the next set.

Kept on the device, the way the theme and the plate calculator are. A profile
column would follow the lifter to a new phone, but it needs a migration and a
sync-rules redeploy before the app can write it, and an app that ships ahead
of either jams its own upload queue on the first write.

### More exercises

Migration `20261009120000`:

- **The dip splits by lean.** `chest-dip` keeps its id and history and becomes
  "Dips (Chest focused)". A new `triceps-dip` is "Dips (Triceps focused)",
  upright with the triceps leading. "dip" and "dips" find both.
- **Chest Supported Dumbbell Row**: dumbbells on an incline bench, with no
  lower back involved. It wears the adjustable bench render.
- **Kettlebells**: swing, deadlift, press, clean, snatch, Turkish get-up. The
  `kettlebell` equipment row has existed since the first seed with nothing on
  it. Sets are external load: the number is the bell's weight. None of them
  has art yet.

---

## ADR-0108 — Kettlebell art, twelve more loops, and favourite exercises

**Status:** accepted · **Date:** 2026-10-08 · **Phase:** out of phase (new art, new feature)

Three changes, shipped in one PR because Milan asked for them together.

### The kettlebell wears its own render

`3d-models/kettlebell` (an 18 kg cast-iron bell, `parts.kettlebell`) is the
icon and hero for the six kettlebell exercises from ADR-0107: swing,
deadlift, press, clean, snatch and Turkish get-up. `kettlebell.png` and
`kettlebell-hero.webp` come out of the same two steps as ADR-0084: the icon
is a plain downscale to 168px, and the hero drops every pixel that is not
fully opaque, crops to the rest plus 50px, and is 1200px wide at WebP
quality 82. Run on the dumbbell's sources, the same script reproduces the
committed dumbbell files to within 1/255 on average.

The goblet squat stays on the dumbbell. Its steps allow either, and its
loop holds a dumbbell.

### Twelve more demonstration loops

Everything in `3d-models/mannequin/previews` that the app did not have yet,
from the batch 8, 9 and 10 prompts: Barbell Hip Thrust, Bulgarian Split
Squat, Cable Fly, Cable Woodchop, Dips (Chest focused), Face Pull, Hack
Squat, Plank, Single-Arm Dumbbell Row, Standing Calf Raise, Straight-Arm
Pulldown and Triceps Pushdown. Copied byte for byte and renamed to the app's
slugs. Thirty-eight exercises now have a loop.

- **The chest dip's loop goes to `chest-dip` only.** It leans forward over
  the bars, and `triceps-dip` is done upright, so a test pins the triceps
  dip at `null`.
- **The dumbbell shoulder press is still left out (ADR-0104).** The render
  in `previews` is still the standing press from 2026-10-06. The catalogue's
  press is seated.
- The largest WebP is now 3.0 MB (face pull, straight-arm pulldown). The
  loops are still left out of the precache and fetched only on scroll, so
  installing the app costs nothing more.

### Favourite exercises

A **Favourite** toggle on every exercise's page, beside the badges, puts a
gold star after that exercise's name in lists. A starred exercise comes first
in every list it is already in:

- the library, unfiltered;
- the library filtered by muscle group, kit, equipment or search, where a
  starred squat leads Quads and does not appear under Back;
- the same list as the picker inside a workout or a routine;
- each section of a muscle's panel in Learn.

Among the starred, and among the rest, the list keeps its own order
(popularity, search ranking, recruitment weight). `favouritesFirst` is a
stable partition, applied after the filter and never instead of it. Lists
the lifter orders themselves (a workout, a routine) are left alone.

**Stored on the profile, synced.** Migration `20261010120000` adds
`profiles.favourite_exercises`: comma-separated slugs, with the same CHECK
shape as `achievements_seen` (ADR-0072) and the same reasons. Slugs rather
than ids, because the slug is what art, loops and URLs already join on.
`ProfileRepository.setFavourite(slug, on)` changes one slug at a time,
read-modify-write, so two screens cannot overwrite each other's stars. The
last star removed writes null.

**Rejected: on the device, as ADR-0107 did for rest times.** Rest times are
a setting you can re-enter in seconds. Favourites are a collection built up
over months, and losing them on a new phone would be the bug. The cost is
the deploy order ADR-0107 warned about, so it is spelt out here:

1. `npx supabase db push`: the column must exist before any app writes it,
   or the profile upload is refused.
2. Redeploy the sync rules (`powersync/sync-rules.yaml`, regenerated by
   `pnpm sync-rules`) in the PowerSync dashboard: **Validate, then Deploy**.
   Without this, a star is written but the next sync brings back a row
   without the column, and the star disappears.
3. Only then merge, which deploys the app.

**Rejected: a star button on each list row.** A row is already a link (or,
when picking, a button), and a second control inside it is either invalid
markup or a 24px target beside a 48px one. Starring is done once per
exercise, so the exercise's own page is enough.

**Accessibility.** The toggle is one button with `aria-pressed`, so it reads
"Favourite, pressed". The star in a row is hidden from screen readers, and
"(favourite)" is read after the name instead, as the tab bar does with
"(needs attention)".

### Tests

- `favourites.test.ts`: the stable partition, and that it adds nothing a
  filter removed. `muscle-exercises.test.ts`: a starred exercise leads its
  own section and never moves to another one.
- `profiles.test.ts` covers star, unstar, null on the last star, no write when
  nothing changes, and a refused slug being ignored. `schema.test.ts` covers
  the CHECK.
- `exercise-demos.test.ts` checks all thirty-eight entries, the folder test,
  and that the triceps dip has no loop. `exercise-demo.spec.ts` plays all
  thirty-eight, with the timeout raised to 540 s.
- `exercise-icons.spec.ts` and `exercise-hero.spec.ts` cover the kettlebell.
- `favourites.spec.ts` checks stars and order in the full list, under Back,
  in a search and in the workout picker, then unstars and checks the order
  returns. It also checks a star survives a reload.

## ADR-0109 — Most improved: each person against their own last four weeks

**Status:** accepted · **Date:** 2026-10-08 · **Phase:** out of phase (new feature) · **Follows:** ADR-0106

The leaderboard gets a **Rank by** control above the other two: **Most**, the
board ADR-0106 built, or **Most improved**. The person it is for is the friend
who trains less than everybody else. On the Most board they come last every
week, however hard they work. Most improved ranks each person against
themselves, so a beginner who does three workouts where they usually do two
beats somebody who did five where they usually do six.

### What "usual" is

A person's usual is what they did in the **four weeks before the period
began**, scaled to the period's length: a quarter of it for a week, and for a
31-day month 31/28 of it. It is counted in whichever stat is chosen, by the
same rules as the Most board, so weight still counts external load only.

The score is this period so far as a whole percentage of usual: 100% is a
usual week, 150% half as much again. It is ranked in whole percent, as it
reads, so two people who both say "120%" are level.

- **Early in the week everybody is low.** That is fair, because everybody is
  measured the same way, and on Sunday night 100% means exactly what it says.
  Rejected: measuring each of the four weeks only up to the same point in the
  week. A lifter who trains on Saturdays would have no usual on a Tuesday, and
  a Tuesday workout would be an infinite improvement.
- **Nobody is measured against nothing.** Somebody with no workouts in the
  four weeks before, whether new or back after a month off, has no usual. Any
  workout at all would be an infinite improvement for them. They are listed at
  the bottom as **New**, unranked, and under your own name it says "Nothing to
  measure against yet". A single workout in the four weeks is enough to be
  ranked from the next period on.
- **Rejected: ranking by the change in raw numbers.** "+2 workouts" puts the
  strong lifter back on top. Only a ratio lets a beginner win.

### The rest of the board, unchanged in meaning

- **The gap** under your name is said as what the one behind has to *do*, not
  in percentage points, which nobody can train towards: "3 workouts behind
  Sam" is how many more of your workouts bring you level with Sam's
  percentage, on your usual. When you lead, it is how many more of theirs it
  would take them.
- **The crown** goes to last period's most improved ("Most improved last
  week"), measured against the four weeks before *that* period.
- **The arrows** compare with the same board at the end of yesterday.
- A footnote says what 100% means.

### The server sends one month more

Last period's crown is measured against the four weeks before last period.
The furthest back that reaches is inside the month before last, so the phone
now asks from the start of the month before last (`boardSince`). Migration
`20261011120000` moves `friends_leaderboard`'s floor back by the same month.
Nothing else in the function changes, and what is sent is still one small
tally per workout.

**Deploy order does not matter here.** The app ahead of the migration only
gets the old floor, so early in a month the usual and the crown are counted
from too little until `npx supabase db push` runs. Nothing breaks, and no
sync rules change.

### Tests

- `leaderboard.test.ts`: the four weeks, a usual week and a usual month, a
  usual in each stat, whole percent, no usual. `boardSince` reaches the four
  weeks before last week for all seven week starts, and before last month.
- `leaderboard-view.test.ts`: the ranking, the beginner on top, New at the
  bottom, the crown, the gap in workouts both ways, and the footnotes.
- `friends.test.ts`: a workout fifty days ago is now sent, and one a hundred
  days ago still is not. Against the old floor this is red only in the first
  half of a month, because the old floor moves through the month.
- `leaderboard.spec.ts`: Riley at 100% of a one-a-week usual, crowned for
  last week, and a new lifter with nothing to measure against.

## ADR-0110 — One-to-one challenges

**Status:** accepted · **Date:** 2026-10-08 · **Phase:** out of phase (new feature) · **Follows:** ADR-0105, ADR-0106, ADR-0109

The person it is for: two friends who train at the same gym and want
something riding on this week. One challenges the other on one stat, the
other accepts, and for seven days the leaderboard tab shows who is ahead and
by how much.

### What a challenge is

- **One friend, one stat**: workouts, weight, sets or time, counted by the
  leaderboard's rules (ADR-0106), so a challenge and the board never disagree
  about the same training.
- **Most, or Most improved.** Most improved measures each person against
  their own four weeks before the challenge began (ADR-0109), so a beginner
  can fairly challenge somebody who lifts twice as much. Milan asked for both
  in the first version.
- **Seven days from the moment it is accepted.** Both start at zero at the
  same instant. It is seven days of elapsed time, not local calendar days,
  because two friends' timezones and week starts can differ and they must
  agree on when it ends. A workout counts if it *started* inside the seven
  days, as everywhere else, so one already under way when you accept does not
  count. Rejected: the calendar week. A challenge sent on a Friday would get
  two days, and two friends whose weeks start on different days would
  disagree about the finish.
- **One at a time between two people**, in either direction. Different
  friends can each have their own. A new one can be sent once the last is
  over.

### The life of one

1. **Sent** from the friend's page: a stat, Most or Most improved, and Send.
2. **Waiting.** The friend sees it under **Requests**, which counts it in its
   badge, with Accept and Decline. The sender sees "Waiting for Alex to
   accept" and can take it back. Unanswered, it lapses after seven days
   rather than blocking the pair for ever.
3. **Declined** deletes it. The sender sees it gone and is never told in
   words, as with a friend request (ADR-0105).
4. **Running**, above the leaderboard: both scores, who is ahead and by how
   much ("1 set behind Riley"), and the time left. Ranked by improvement, the
   gap is said in the stat, as on the board: what the one behind has to do on
   their own usual.
5. **Finished**: "You won", "Riley won" or "A draw", shown for a week after,
   so the result is seen.

### Where the data lives

The same shape as friendships (ADR-0105). There is one new table,
`friend_challenges`, which is neither synced nor published and is in
`UNSYNCED_TABLES`, so the sync rules do not change. Nobody can write it
directly: the opponent being able to write it would let a challenger accept
their own. Every read and write is a `security definer` function that takes
the caller from the token and checks:

- **an accepted friendship**, locked while a challenge is sent or answered,
  so two sent at the same moment cannot both find the pair free;
- **both sharing switches**, when it is sent and again when it is accepted,
  because it is scored from both people's training. A friend who stops
  sharing mid-challenge stops sending their workouts, and the card says it
  can no longer be scored;
- **a usual on both sides for Most improved**: a counted workout in the last
  four weeks. Without one, any workout would be an infinite improvement.

`my_challenges` sends, for a running or finished challenge, the friend's
workouts from four weeks (and a day, for timezones) before it began until it
ended. These are the same tallies `friends_leaderboard` sends and nothing a
friend could not already see. Your own side is counted on the phone, so a
workout you have just finished counts before it uploads. Removing a friend
deletes every challenge between the two, and deleting an account takes its
challenges with it.

The challenge list is asked for again on every Friends sub-tab change, as the
board is when it opens, so a friend's workout since the last look is counted.

### Not done

- No notification when you are challenged, overtaken or beaten. That needs
  the native build (ADR-0077), like "Alex just overtook you" (ADR-0106).
- No lifetime record between two friends ("You 3–1 Alex"). Challenges are
  shown for a week after they end and then drop off the list. The rows stay,
  so a record can be added later without a migration.

### Deploy order

1. `npx supabase db push`. The app calls the new functions as soon as the
   Friends screen opens, and without them the challenge list fails to load.
   The rest of the screen still works, but nothing can be challenged.
2. Then merge. There is no sync-rules change.

This branch is stacked on ADR-0109's (PR #134) for `usualScore`,
`improvementScore` and the floor migration, and is rebased onto `main` once
that merges.

### Tests

- `friends.test.ts` (Postgres): waiting then running from the accept; the
  friend's workouts from four weeks before to the end; one at a time in
  either direction; take back; only the opponent answers; a decline removes
  it; lapsing after seven days; friends only; both sharing at send and at
  accept; a usual for Most improved; unknown stats refused; no workouts after
  sharing stops; the friendship ending; no direct writes; helpers out of
  reach.
- `challenges.test.ts` (core): the seven days across a clock change, what
  counts inside them, scores both ways, and where you stand.
- `challenges-view.test.ts`: every phase's words, the order of the list, the
  countdown, and every refusal. `decode.test.ts`: the reply, and refusing a
  stat, ranking or outcome it does not know.
- `challenges.spec.ts`: accept one from Requests, fall a set behind, train,
  go a set ahead; send one from a friend's page, be told Most improved needs
  four weeks, send Most, and take it back.

## ADR-0111 — History numbers sets the way the logger does

**Status:** accepted · **Date:** 2026-10-09 · **Phase:** out of phase (fix) · **Follows:** ADR-0079

The person it is for: someone who warmed up for a squat, then opens the
workout afterwards. The logger called the working set "Set 1". The workout's
page called it "Set 6", because it counted the five warm-ups in front of it,
and called each warm-up just "Warm-up".

### What changed

- `numberSets` moved out of `WorkoutScreen` into `screens/set-numbers.ts`,
  with `setTitle`. The logger and `SessionBody` (your workout's page and a
  friend's) both number from it: warm-ups counted apart, working sets from 1.
- The history now reads "Warm-up 1 … Warm-up 5, Set 1", the same words the
  logger used for the same rows.

This is the first of the supersets and dropsets stack. A drop will need a
third kind of label, and it should be added once, in this file.

### Tests

- `set-numbers.test.ts`: warm-ups apart, the first working set marked, a
  warm-up after the working sets began, and other set kinds called sets.
- `warmup.spec.ts`: ramp a squat, finish, and the workout's page shows
  "Set 1" and "Warm-up 1" to "Warm-up 5", never "Set 6". Red on the old
  `SessionBody`.

## ADR-0112 — Supersets and drop sets

**Status:** accepted · **Date:** 2026-10-09 · **Phase:** out of phase (new feature) · **Follows:** ADR-0037, ADR-0079, ADR-0106, ADR-0111

The people it is for:

- Somebody who finishes a heavy set of curls and grabs the lighter dumbbells
  straight away. That is a **drop set**.
- Somebody who alternates bench and rows with no rest between them, and rests
  after the pair. That is a **superset**.

The app could record neither. `set_type = 'dropset'` had been in the schema
since the start, with no way to make one, and nothing grouped exercises at
all.

Milan's choices, in one PR because he asked for it that way:

- drops come off a set;
- a set with its drops counts as one set;
- supersets are linked and guided;
- a Superset switch in "Add an exercise";
- Ungroup is the only edit;
- everywhere at once;
- the coach pairs exercises only when time is short, and the time comes from
  today's plan.

### Drop sets

- **"Drop" on a ticked set.** It adds a row directly under that set, about a
  fifth lighter, on a weight the equipment can be set to (`dropTemplate`).
  Nearest rather than down, unlike a warm-up: from the 15 kg dumbbells, a
  fifth off is 12, and the 12.5s are right there. Pressing Drop on the drop
  chains another.
- **Who can drop:** external weight, and a weighted dip, whose last drop is
  plain bodyweight. Not plain bodyweight, and not assisted — less weight on an
  assistance machine is more help, which is the opposite control.
- **No rest between drops.** Pressing Drop stops the rest timer, and ticking a
  drop starts it, so the rest runs after the last drop.
- **No schema change.** A drop belongs to the nearest top set above it.
  `sessions.insertSetAfter` puts it there rather than appending.
- **Deleting a set takes its drops with it**, with one undo: a drop hanging
  from nothing would read as a set of its own.

### A set with its drops is one set

`countsAsSet` and `isTopSet` sit beside `countsTowardVolume` in `load.ts`. A
drop's weight is volume: it was lifted. It is not another set, so a heavy set
and two drops are **one set** in all of these:

- the leaderboard's sets and challenges;
- the week's sets per muscle and the review's balance;
- the generator's deficit;
- the history list's count and the workout's own "Sets";
- a routine saved from the workout;
- a friend's workout copied.

Rules that mean "the set" read the top set, not a trailing drop: prefill and
"last time", "try more weight next time", the effort question, and the
generator's last top weight and RPE.

The server says the same with `set_type not in ('warmup', 'dropset')` in
`board_workouts` and `workout_summary`. The rule ignores order, so the two
tallies cannot drift over which drop belongs where.

Two decisions inside this:

- **Accepted gap:** a drop ticked under a set left unticked counts no set,
  though its volume counts.
- **Records:** drops stay eligible. They are real lifts, and cannot be heavier
  than the set they came off.

### Supersets

- **Storage:** `superset_id uuid` on `session_exercises` and
  `routine_exercises`, shared by the members. Nothing else is stored.
- **No FK, CHECK or index.** It references no row. That the members sit
  together, and that there are two or more, are rules across rows. Nothing
  looks a row up by it.
- **Rejected: a `supersets` table.** It would be a parent with nothing to say
  about itself.
- **Rejected: a group number per workout.** Two phones offline would both make
  "group 1".
- **Grouping is read, never trusted.** `workoutUnits` takes only a run of two
  or more *next to each other* as a superset. A group whose partner was
  removed, or that two devices' reorders split, reads as ordinary exercises.
  Undo restores the id, so a removed member comes back into its pair.
- **Making one.** A Superset switch in "Add an exercise", in the workout and
  in the routine builder. With it on, a tap picks, numbered in tap order, and
  cardio cannot be picked. A floating Confirm appears at two.
  `addExercises(..., { superset: true })` writes the group in one transaction.
- **Guided rounds.** Round *n* is each member's *n*-th top set; warm-ups are
  not in it. A tick mid-round holds the rest timer and brings the next
  member's set into view (`afterTick`). The scroll is `nearest`, so a set
  already on screen does not move. After the round, the rest runs for the
  longest of the members' rests. "Add round" adds a set to each member.
- **Ungroup** keeps every set.
- **Routines.** A superset is framed, with its own up and down. Its members
  move only inside it (`planMove`, one transaction via `routines.reorder`).
  Starting a routine, saving a workout as one, copying a friend's workout and
  starting the coach's plan each write the group under a new id of their own.
- **Friends.** `friend_session` sends `superset_id`; older phones ignore it.

### The coach pairs up only when time is short

- **Time today** is a row on today's plan: 30 · 45 · 60 · 90 · No limit. It
  is kept on the device, like the rest times. No limit, the default, plans
  exactly as before.
- **The estimate.** `estimateSessionSeconds` (the Home card's model) counts a
  superset once per round, with a 20-second walk between stations.
- **Pairing.** Over the limit, `pairForTime` pairs greedily: antagonists first,
  then later exercises before earlier ones. It cuts from the end only once
  nothing more pairs.
- **What can pair** (`compatiblePair`):
  - different muscles;
  - never a heavy compound (top of the range 6 or under);
  - two compounds only as antagonists, and never two leg lifts.
- **Swaps.** `startPlannedWorkout` checks a pair again after any swap. A pair
  that no longer fits starts as straight sets.

### Deploy order

1. `npx supabase db push` (`20261013120000_supersets_and_drop_sets.sql`).
2. Redeploy the sync rules: `superset_id` is a new synced column. A build that
   writes it before both are live jams its own upload queue (see the warning
   in ADR-0107's deploy notes).
3. Then merge.

### Tests

- **Core:**
  - `dropsets.test.ts`: kg and lb bars, the dumbbell racks, a machine, a
    weighted dip, the bar floor, chains, the effort set;
  - `superset.test.ts`: units, rounds, `afterTick` with uneven members, drops
    and warm-ups, block moves, tied keys;
  - `session-time.test.ts`: superset timing, pairing rules, fitting and
    cutting;
  - drop cases in prefill, advice, leaderboard, friends and the generator.
- **Repositories, on real SQLite:** add as a superset, ungroup, restore into
  the pair, insert a drop between, remove and restore a chain. In routines: a
  saved workout keeps its superset under a new id, half a superset saves as
  an ordinary movement, and a drop is not a target set.
- **Postgres:** the leaderboard parity test with a drop (sets unchanged,
  lifted up, phone and server agree); `friend_session` sends the superset and
  counts the drop in the bench, not as a second set.
- **Web:** `set-numbers` (drops, tick labels, a drop with no set), the
  superset picker, Time today storage, decoding a friend's superset.
- **e2e:**
  - `dropsets.spec.ts`: drop twice, the rest timer, back up to 100 for set 2,
    one set and 1,960 kg on the server, the drops in history; no drop on a
    pull-up;
  - `supersets.spec.ts`: pick two, a round with the rest after it, Ungroup; a
    routine that keeps the superset; Time today 30 pairs the plan.

## ADR-0113 — The friend card shows each person's best lifts

**Status:** accepted · **Date:** 2026-10-09 · **Phase:** out of phase (change) · **Follows:** ADR-0105

The people it is for:

- A friend who has never deadlifted. Their card showed a dash under
  "Deadlift" for ever, and a friend who did none of the three got three
  dashes: a row that says nothing.
- Somebody whose proudest lift is a 140 kg hip thrust. The card had no place
  for it.

The card's three columns were the same three lifts for everybody: squat,
bench, deadlift. They are now **each person's own heaviest three**, under the
caption "Best lifts".

### The rule (`cardLifts` in core)

- Heaviest first. A tie goes to the lift trained most recently, then by id,
  so the card never reshuffles.
- **No more than two leg lifts.** Legs move the most weight for nearly
  everybody, so a plain top three is a row of leg numbers on every card, and
  the bench would almost never appear. A leg lift is one whose primary movers
  are all quads, hamstrings, glutes, calves or adductors (`isLegLift`), so the
  hip thrust, RDL, squats, leg press, lunges and calf raises count.
- **Deadlifts are not legs.** Conventional, trap-bar and kettlebell deadlifts
  are always free to take a place. By muscles alone the trap-bar deadlift
  (glutes as its only primary mover) would count as legs, so the three are
  named outright.
- **The cap gives way when there is nothing else.** Somebody who has logged
  only leg lifts gets their third leg lift, not a dash.
- Fewer than three lifts shows what there is. None shows "No lifts logged
  yet".

Milan's choices: heaviest three of anything, with the two-leg cap; deadlift
not counted as legs; the fill rather than a dash.

### The comparison

The small "+10 / −5 / Level" beside their number is still the gap from your
side. It shows only when you have logged that exercise too. Otherwise their
number stands alone, and head-to-head on their page stays the place to compare
the lifts you share.

### Names

A column is a third of a phone. Where the gym has a shorter name than the
catalogue, the card uses it (`cardLiftName`): Squat, Bench, Deadlift, RDL,
OHP, Hip Thrust, DB Bench, Cable Row and so on, in Title Case like the
catalogue. A name with no shorter form anyone would recognise, like "Lat
Pulldown", is shown in full and wraps. Each column is centred, so a wrapped
name sits under itself.

### Where it is decided

On the phone, as ADR-0105 split it: the server sends facts, the phone has the
rules. `training_summary` gains `bests`: every exercise's best and when it
was last lifted, the same rows `friend_detail` already sent for head-to-head,
so nothing is shared that was not before. The phone already has the
catalogue's muscles, so the leg rule needs no copy in SQL. `big_three` stays
in the reply, so a phone still on the old app keeps its three columns until
it updates.

### Tests

- **Core:** `cardLifts` covers the cap (leg press, squat, RDL, bench → leg
  press, squat, bench), the deadlift beside two leg lifts, the hip thrust,
  the fill, fewer than three, ties, and a best that is not a weight. It goes
  red with the cap at three. `isLegLift` covers deadlifts and a lift with no
  movers. `cardLiftName` covers a short name and the fallback.
- **Postgres:** `training_summary` sends `bests`, heaviest first, alongside
  `big_three`.
- **Web:** decoding `bests` (a best with no weight dropped). The card's own
  lifts, the gap only for a lift you share, the cap, a shortened name, and
  no lifts.
- **e2e:** `friends.spec.ts`: Blake logs only a bench, and Alex's card shows
  "Best lifts" with one column, 60 kg under "Bench", and no "Deadlift".

---

## ADR-0114 — The workout's "Each side" line uses the gym's plates

**Status:** accepted · **Date:** 2026-10-11 · **Phase:** out of phase (change) · **Amends:** ADR-0063, ADR-0089

The person it is for: somebody whose gym has no 25 kg plates, who unticked
red under the plate calculator's Available plates. They type 100 kg on a
bench press and the line under the set said "Each side 25 15". There is no
25 on the rack. They redo the sum between sets, which is the sum the line
exists to save them.

ADR-0063 and ADR-0089 kept the logger on the full standard rack on purpose:
guessing a lighter kit mid-set is worse than assuming the common one. That
reasoning was about *guessing*. Once the lifter has said which plates their
gym has, the full rack is no longer the safe assumption. It is the wrong one.

### What changed

- **`gymBarKit(unit, availableSlots)`** in `plate-calculator.ts`: the
  standard bar (20 kg, or 45 lb) loaded from the selected slots. It is
  `calculatorKit` with the 20 kg bar, so the logger and the calculator
  cannot disagree about which plates a gym has.
- **`PlateLine`** reads the selection from the same store the calculator
  writes (`usePlateSettingsStore`), so unticking a plate changes the line in
  an open workout straight away.

### The bar stays the standard one

A set is typed as a total, and the logger has no way to know which bar is
under it. The calculator's bar picker is for working something out, not a
fact about the gym, so the logger does not read it.

### Pounds take the calculator's ladder

`LB_KIT` stops at 45 lb. The calculator's pound ladder starts at 55 lb
(ADR-0089). The line now uses the calculator's ladder, because that is the
list the lifter ticks. A pounds lifter whose gym has no 55s unticks red, the
same as a kilogram lifter with no 25s.

### Not changed

The warm-up ramp (`warmup.ts`) still rounds rungs to the full rack's
`KG_KIT` / `LB_KIT`. A rung it suggests can need a plate the gym does not
have. The line under that rung now says what the gym's plates actually make.

### Tests

- **Core:** `gymBarKit` with every plate, and without red (100 kg is two 20s
  a side).
- **e2e:** `plate-calculator.spec.ts`: untick 25 kg, start a bench press, type
  100. The line shows two 20s and no 25. It fails on the old `PlateLine`.

---

## ADR-0115 — Available plates in Settings too

**Status:** accepted · **Date:** 2026-10-11 · **Phase:** out of phase (change) · **Amends:** ADR-0089

The person it is for: somebody setting up the app for their gym who wants to
untick the plates it doesn't have. On the calculator page that is Learn,
Plates, then scroll to the bottom. Settings is where people look for a fact
they set once.

ADR-0089 put the picker on the calculator page instead of Settings, so a
lifter mid-setup edits the page they are looking at. That still holds, so
the picker stays there. Milan asked for it in Settings **as well**.

### One picker, one store

- **`PlatePicker`** (`components/PlatePicker.tsx`) is the grid of plate
  buttons and the "Keep at least one plate selected" hint, moved out of
  `PlateCalculatorScreen`.
- The calculator's **Available plates** section keeps its heading,
  description and `#available-plates` id, and draws `PlatePicker` inside.
- Settings gains an **Available plates** panel after Units, drawing the same
  `PlatePicker`.
- Both read and write `usePlateSettingsStore`. A tap in one place changes the
  other straight away, with nothing to keep in step.

### The hint loses its link

"One plate is hidden because your gym doesn't have it." used to end with an
orange **Change which plates your gym has** link to `#available-plates`. The
section it pointed to is directly below the sentence, and the orange drew the
eye away from the bar. Milan asked for it gone. The sentence stays, as plain
text. The section keeps its id, which the e2e specs find it by.

### Tests

- **e2e:** `plate-calculator.spec.ts`: untick 25 kg in Settings and the
  calculator shows it unticked, with "One plate is hidden". Untick 15 kg on
  the calculator and Settings shows both unticked. The hint shows with no
  link.

## ADR-0116 — A friend's workout leads back to Friends, and to them by their face

**Status:** accepted · **Date:** 2026-10-11 · **Phase:** out of phase (change) · **Amends:** ADR-0105

The person it is for: somebody who opened a friend's workout from the Friends
tab and wants to get back there. The header button was the friend's name and
led to their page, which is one step deeper, not the way back.

- The header button says **Friends** and goes to `/friends`.
- Above the workout's title sits the friend's tinted avatar with
  "Feboo's workout" beside it and a chevron. The row is one link to their
  page, named "Feboo's workout, open Feboo's profile" for screen readers.
- Under it, unchanged: the title, then when · how long.

With no name known (a cached workout opened offline from a link), the avatar
shows the plain glyph and the row says "Your friend's workout".

### Tests

- **e2e:** `friends.spec.ts`: on Blake's workout the header link goes to
  `#/friends`, and the avatar row opens Blake's page (Head-to-head shows).

## ADR-0117 — A friend's profile shows what your own does

**Status:** accepted · **Date:** 2026-10-11 · **Phase:** out of phase (feature) · **Amends:** ADR-0105, ADR-0072

The person it is for: somebody looking at a friend who trains, wanting to see
what that friend has earned, what they train and how, and to borrow a routine.
Milan asked for a friend's page to carry the cards from Profile: the training
heatmap on their own body, achievements, routines and best lifts.

### Order

Name card and week, challenge, then **Achievements, Routines, Training, Best
lifts** in the order Profile has them, then Head-to-head and Recent workouts.
"Worth adding" stays off: it is advice for you, not something to know about
somebody else.

### Where the data comes from

A friend's rows are never on your phone (ADR-0105), so one new function,
`friend_profile(friend_id, since)`, sends everything except achievements.
It returns null to anybody who isn't a friend sharing with you, like every
other friend function.

- **Body:** `profiles.sex` picks the body (`bodyFor`).
- **Heat:** worked out **on the server** (`muscle_heat`). The phone's rule is
  load × reps, with the session's bodyweight counted for bodyweight movements,
  split across muscles by `recruitment_weight`, as a share of the peak. Only
  each muscle's share goes out, rounded to tenths. Sending volumes or sets with
  a bodyweight snapshot would let a friend divide out the bodyweight, and
  ADR-0105 never shows it. The window is `heatSince`, the same four weeks your
  own heatmap uses.
- **Best lifts:** external load only, heaviest first, dated by the workout
  where the weight was first reached. Bodyweight movements are left out for the
  same reason: a pull-up's "best" with bodyweight counted *is* the bodyweight.
  The card says so.
- **Routines:** each with its movements, sets, rep range and superset.
  Tapping one opens `/friends/:id/routines/:routineId`, whose **Do this
  routine** starts it as your workout. It uses the same path as your own
  routines (`writeMovements`, shared with `startRoutineWorkout`), with your
  weights from last time. The session is `manual`, because the routine is not
  yours.
- **Achievements:** published by the owner's phone. Achievements are worked
  out on the device from the whole log and never stored (ADR-0072), so the
  server cannot compute a friend's. `AchievementCelebrations` already reads
  the list after every change. It now also calls `publish_achievements` with
  each earned badge and its date (`achievementsToPublish`), once per change,
  remembered per account in localStorage. The server rebuilds the list,
  keeping only well-formed keys and real timestamps, up to 200. Friends read
  it into the full catalogue (`publishedAchievements`): theirs dated, the rest
  locked, with no progress bars. A friend who has not opened the app since
  this shipped shows "Shows up once Alex next opens the app" rather than
  0 of 52.
- **The secret badge is never published.** It is earned by training on your
  birthday, so its date *is* your birthday.

### Shared cards

`components/ProfileParts.tsx` holds `AchievementsCard`, `TrainingBodyCard` and
`BestLiftsCard`, moved out of `ProfileScreen` unchanged. Profile and a friend's
page draw the same cards, with different data. `AchievementsPage` is the
Achievements screen's grid, shared with `FriendAchievementsScreen`.

### Tests

- **db:** `friends.test.ts`: the heat equals the phone's `volumeByMuscle`,
  rounded, with lats lit by a bodyweight pull-up and no `81.5` anywhere in the
  reply. Bests are dated by first reach. Routines come most recently trained
  first, movements in order. Published achievements are cleaned, replaced and
  only ever your own, with more than 200 or a non-list refused. A stranger, a
  pending request and a friend who stopped sharing all get null, and
  `muscle_heat` is out of reach.
- **core:** publishing skips the birthday badge. Reading back gives the whole
  catalogue in the viewer's units.
- **e2e:** `friend-profile.spec.ts`: Blake trains and keeps a routine on
  Blake's phone. Alex sees Blake's achievements, routine, training and 60 kg
  best, opens the collection (Day One earned), then does Blake's routine.

---

## ADR-0118 — Rest timer step and sound, Back to the end, crunches, twenty loops

**Status:** accepted · **Date:** 2026-10-13 · **Phase:** out of phase (feature) · **Amends:** ADR-0107, ADR-0102, ADR-0074

The person it is for: somebody mid-workout with the phone on a bench. They
open the exercise list, change their mind and want to be back at Finish. The
rest timer is running and they want a little off it, or to hear it end. Milan
asked for five things in one PR, so they ship together.

### Back from the library returns to the end

"+ Add an exercise" sits at the bottom of the workout. Back from the library
used to land on a fresh screen scrolled to the top. Back now carries
`backFromAddingState()`, and the workout scrolls the end of the page (the add
link, Finish and Discard) into view once the exercises are drawn. It uses the
same wait as the scroll to a just-added exercise, which this sits beside in
`added-exercise.ts`. The scroll is instant, because it puts the page back
rather than showing anything new. `scroll-mb-32` matches the page's padding,
so a bar along the bottom never covers Finish.

Only the header Back does this. The browser's own back returns to the history
entry the workout left, which has no state.

### The rest bar has a minus, and both move by a chosen step

The bar now reads **−30s +30s Skip**. Settings → Rest timer → "Minus and plus"
sets the step, in 5-second steps from 5 s to 2:00. Milan asked for 15, 30 and
45, and also 20, which a 15-second step cannot reach. Steps under a minute read
"30s" and longer ones "1:30", like the timer beside them (`formatAdjust`). The
minus is disabled once less than one step is left. Taking a step off at that
point is Skip, and doing it through the minus would buzz and chime for a rest
the lifter has just ended.

### A sound when rest is over

`lib/rest-sound.ts` plays three short notes (A5, A5, E6) through Web Audio
when rest ends, alongside the existing buzz. The notes come from an
oscillator, so there is no file to ship or cache. Settings has a switch,
"Sound when rest is over", on by default. Unlike the buzz, the gym hears a
sound too, so it gets an off switch. ADR-0074's "no setting" reasoning was
about haptics, which the OS already lets you switch off.

- **Unlocked by the tick.** Browsers, and iOS above all, only play sound after
  a touch. Ticking a set is the last touch before rest ends, so it resumes the
  context (`primeRestSound`).
- **iOS silent switch.** Safari treats Web Audio as "ambient" by default, so
  the silent switch would mute it. Where `navigator.audioSession` exists
  (Safari 16.4+) the chime asks for `transient`, the session meant for short
  sounds over music. This is **not verified on a device yet.**
- **Only while the app is open.** The workout keeps the screen awake. A locked
  phone suspends the page and its timers, and a sound through a locked screen
  would need a scheduled native notification, which this is not.
- Stored with the rest times in `g7m.rest` on this device (`adjust`, `sound`).
  Settings saved before these fields existed read as 30 s with sound on.

### The rest survives leaving the screen

The running rest lived in the workout screen's state, so opening the library
(to add an exercise, or to change your mind) threw it away, and so did a look
at Settings or the app closing. It is now written to this phone
(`g7m.restTimer`: workout id, start, length; `lib/rest-timer.ts`) on every
change and read back when the screen opens. A rest is a start time and a
length, so it comes back exactly where it would have been. Only the open
workout's rest shows. One that ended more than five minutes ago is dropped,
and one brought back already over shows "Rest over" without buzzing or
chiming again: the alert follows the rest flipping from running to over, not
its being over.

### Three exercises, and load read off the primary equipment

Migration `20261016120000`:

- **Preacher Curl (Machine)**, on a new `preacher-curl-machine` equipment row
  (category `machine`). Stack pins are not plates on a bar, so it is logged
  apart from the three bar versions. It gets a new equipment row for the
  reason the hip machines did: a gym either has one or doesn't (ADR-0010).
- **Ab Crunch** on `bodyweight-only`, and **Decline Ab Crunch** on
  `bodyweight-only` with `decline-bench` as an accessory. As bodyweight
  exercises they get "+ Add weight", which logs a plate on the chest as
  `bodyweight_plus`.

The decline bench is `other`. `naturalLoadType` treated any non-bodyweight
equipment as load, so it would have made the decline crunch an external lift
logged as "0 kg". The new `loadTypeForEquipment` (core) reads only the
**primary** equipment, falling back to all of it when nothing is primary. The
logger, routines, friend-workout start and the planner's SQL all use it now.
No existing exercise changes: none has bodyweight primary equipment together
with a non-bodyweight accessory (checked across every migration). The decline
bench was the one unused piece of equipment, and now one exercise uses it.

**Rejected:** filing the decline crunch under `bodyweight-only` alone. The
generator would then offer it to somebody without a decline bench, which
ADR-0024 rejected for the back extension.

### Twenty more demonstration loops

From 3d-models batches 11–15: both dips (the triceps dip now has its own
upright loop), EZ bar, incline, cable and concentration curls, cable lat
pullover, chest-supported row, kettlebell deadlift and swing, overhead triceps
extension, machine chest press, seated row machine, both hip machines, pec
deck, T-bar row, leg extension, seated and lying leg curl, back extension.
The files were copied unchanged and named by the app's slug. 3d-models'
`abductor_machine` and `adductor_machine` are `hip-abduction-machine` and
`hip-adduction-machine`. The dumbbell shoulder press is still left out
(ADR-0104): the render stands and the catalogue's press is seated.

### Tests

- **core:** `loadTypeForEquipment` reads the primary equipment, external stays
  external, and it falls back when nothing is primary.
- **db:** the planner reads a bodyweight exercise with an `other` accessory as
  bodyweight. This test fails on the old SQL. The seed has 84 exercises and 38
  pieces of equipment, the machine preacher curl has its own station, the
  crunches are bodyweight with the decline bench as an accessory, and no
  equipment is unused except the pinned list.
- **web:** rest settings: defaults, older saved settings, sound off only on an
  explicit false, step rounding and range, and `formatAdjust`. Rest sound:
  every note is scheduled in order, every note is stopped, a sleeping context
  is woken, and it does nothing without Web Audio. Demo mapping: 58 loops
  resolve, both dips and both hip machines have different files, and every
  file in the folder is mapped.
- **web:** the running rest is stored and read back exactly, kept five
  minutes past its end and no longer, ignored when malformed, and shown only on
  its own workout.
- **e2e:** `rest-timer-and-back.spec.ts`: Back lands with Finish and the add
  link in view and the first exercise out of it, on a page long enough to need
  the scroll; this fails without the fix. A rest carries on through Back and
  through adding an exercise; this also fails without the fix. A 20 s step reads −20s/+20s, moves
  the timer by 20 and the minus stops short of zero. Rest ending asks Web
  Audio for three notes, and none once the switch is off. Both crunches offer
  "+ Add weight" and an "Added" field. The four preacher curls list side by
  side. `exercise-demo.spec.ts` plays all 58.

---

## ADR-0119 — The rest chime lasts three seconds

**Status:** accepted · **Date:** 2026-10-13 · **Phase:** out of phase (polish) · **Amends:** ADR-0118

Milan could hear the rest-over chime in the gym, but at under a second it was
over before it got anyone's attention. It now lasts three seconds: the same
phrase (two short A5s and a higher E6) plays three times, a second apart, and
the last high note rings on to the three-second mark (`REST_CHIME_SECONDS`).
Repeating the phrase rather than stretching one note keeps it a timer going
off, not a tone, and it still stops by itself. The volume and the off switch
are unchanged.

**Tests:** `rest-sound.test.ts` checks that the chime ends at exactly 3 s with
nine notes. The e2e sound test counts nine notes, and still none with the
switch off.

## ADR-0120 — Home opens with this month

**Status:** accepted · **Date:** 2026-10-13 · **Phase:** out of phase (mobile polish) · **Amends:** ADR-0032, ADR-0105

Most people never press "Start workout" on the plan the app builds; they run
their own. So the top of Home now shows the person's own month, and today's
plan moves below Quick access. Top to bottom, the screen is: greeting, a
running workout if there is one, the month, the coach's note, Quick access,
today's plan, disclaimer.

**The month** is three cards in a row that swipes (scroll-snap, no library),
one card tall, so Quick access still shows on an iPhone SE:

- **Workouts**: this month's running total as a line, with last month's as a
  faint line behind it. The line is drawn through the days the count changed,
  with a monotone curve so it never dips. After more than three days without a
  workout it holds flat, so a break looks like a break.
- **Muscle groups**: a ring of working sets per region. Drop sets and warm-ups
  are left out, as everywhere else. The 14 muscle groups roll up into six
  regions (legs, arms, shoulders, back, chest, core; traps and neck go with
  back). A set whose exercise trains two regions counts half in each, so the
  ring adds up to the sets actually done.
- **Strength & activity**: workouts, training time, workouts per week (counted
  over at least a week) and volume lifted. There is no calorie figure: the app
  only has cardio calories, and they would misrepresent a strength month.

Every comparison is this month so far against last month **up to the same
day**. That keeps "behind" honest: on the 13th, four workouts against last
month's full eleven would be a false shortfall. Each card has one line
underneath, chosen in `@g7m/core` (`workoutsInsight`, `musclesInsight`,
`activityInsight`) and worded in `home-copy.ts`. A region counts as neglected
only after 14 days, and only once the history read actually covers 14 days. A
region counts as lopsided only above 55%, because squat, bench and deadlift
already give legs half.

**Colours**: six `--region-*` tokens per theme. Warm and cool alternate around
the ring, there is no green (green is kept for an upward change), and both sets
pass the data-viz palette validator against the card surface. The same dots
mark the muscle tags on today's plan.

**The coach's note.** The training review's headline (ADR-0032) used to sit
at the bottom of Home, below the fold. It is now a row directly under the
cards, styled like their insight lines. It still opens Progress and still
needs a goal.

**Today's plan** keeps every state it had and gains "Done for today" when a
workout is already finished today. A running workout is no longer one of its
states: that has its own row at the top of the screen, because getting back
into it cannot wait for a scroll.

**Motion.** The line draws in, the dot lands, the ring sweeps round and the
numbers count up, each in about 600 ms. This happens once per app launch, and
a card that starts off-screen animates when it is first swiped to. The CSS
animations are flattened by the existing Reduce Motion rule, and the
count-up checks the setting itself. Swiping to a new card gives a light
haptic tick.

**Loading.** The cards are their own chunk (`React.lazy`), so the charts stay
out of Home's entry bundle. That bundle went over its budget when they were
included. A skeleton of the same size covers both the chunk loading and the
data read.

**Tests:** `month-stats.test.ts` covers the same-day comparison (including the
31st against a 30-day month), the running totals, the region split, the
at-least-one-week rule, and every insight kind. `chart-scale.test.ts` checks
that `smoothPath` passes through each point and never overshoots.
`home-stats.spec.ts` covers the empty state, a first workout filling in the
cards, the screen order, and a card opening Progress on this month.

## ADR-0121 — Quick access before the coach's note, and the note leads to the review

**Status:** accepted · **Date:** 2026-10-13 · **Phase:** out of phase (mobile polish) · **Amends:** ADR-0120

Seen on a phone, the coach's note between the month cards and Quick access
pushed the ways into the app below the fold. Milan wanted Quick access
directly under the cards. The order is now: month, Quick access, the coach's
note, today's plan.

The note used to open Progress at the top, leaving the review it came from a
scroll away. It now opens `/progress?show=review`. The flag is in the query
because the hash already holds the route. Progress reads the flag once, waits
until the review and everything above it are drawn (scrolling any earlier, the
charts arriving above would push the card back off screen), scrolls the
"How it is going" card to the top, and outlines it once with the `spotlight`
animation the achievements grid uses. It scrolls instantly under Reduce
Motion. Changing the period afterwards does not pull the page back.

**Tests:** checked by hand against `pnpm dev:fake`: Alex's note opens Progress
with the review card 16px from the top. There is no e2e for the scroll. The
note only appears once six weeks of history against a goal give the review
something to say, which is more seeding than this change is worth.

## ADR-0122 — Workout duration and personal records join the month

**Status:** accepted · **Date:** 2026-10-13 · **Phase:** out of phase (mobile polish) · **Amends:** ADR-0120

The two cards from the mockups that ADR-0120 left for later. Each is one
entry in `CARDS` and one component.

- **Workout duration**: training time on each day of the month as slim
  columns. A day only gets a column if it had training, and today's column is
  the full accent. The axis tops out at a length people actually say (45 min,
  1 h, 1 h 30, via `niceMinutes`), not `niceMax`'s 100 minutes. The total is
  in the corner. Underneath is the average session, against last month's to
  the same day. It divides by workouts long enough to time, so a one-set
  workout doesn't drag the average down.
- **Personal records**: up to four lifts trained this month, as Profile counts
  a best (the heaviest load, `personalRecords`' max weight). New bests come
  first, biggest jump first, each with "+X kg on your best"; the rest show
  their standing best. A lift logged for the first time is a start, not a
  record. Time-based lifts are left out, because a plank's best is its time.
  Underneath: how many new bests, a lift within 5% of its best, "first bests
  set", or "bests still stand".

"Heavier than ever" needs all of history, so the month hook now reads every
set, not two months of them. The launch-time achievements check already reads
them all, and the cards stay in their own chunk, so Home's entry budget is
unchanged.

**Tests:** `month-stats.test.ts` covers per-day minutes and timed workouts,
the average with and without last month, records against every set before
the 1st (warm-ups, first times and skipped lifts excluded) and each insight.
`niceMinutes` has its own test. `home-stats.spec.ts` checks that a first
workout reaches both new cards.

## ADR-0123 — Each month card opens the screen that answers it

**Status:** accepted · **Date:** 2026-10-13 · **Phase:** out of phase (mobile polish) · **Amends:** ADR-0120, ADR-0122

Every month card used to open Progress. Each now opens the screen that
answers the question it asks (`DESTINATIONS` in `HomeStats.tsx`):

- **Workouts** opens Progress on this month, on the workouts chart.
- **Strength & activity** opens Progress on this month, on weight lifted.
- **Workout duration** opens Progress on this month, on time.
- **Muscle groups** opens Learn on the heat map (`/learn?view=heatmap`): the
  3D body, painted by what was trained.
- **Personal records** opens Profile at its best lifts (`/profile?show=bests`).
  The page scrolls to the card once the lifts are drawn and outlines it once,
  like the review on Progress (ADR-0121).

Learn and Profile read their flags once, on arrival, so switching modes or
scrolling afterwards is never fought. The best-lifts card is shared with a
friend's profile, so the anchor and outline are opt-in props.

The heat map covers the last four weeks, not the calendar month. It is the
closest view that exists, and the ring's own numbers are on the card the
person tapped.

**Tests:** `home-stats.spec.ts` taps the workouts, muscle and records cards
and checks where each lands. It checks Learn's heat-map wording, and that the
best-lifts card is in view with the bench press on it.

## ADR-0124 — Progress in Home's style

**Status:** accepted · **Date:** 2026-10-13 · **Phase:** out of phase (mobile polish) · **Amends:** ADR-0071, ADR-0120

Three of Home's month cards open Progress, and it still had the older look:
two stacked stat cards, a chart with dashed gridlines, and review entries each
in a red-bordered box. Tapping a card felt like moving to a different app. It
now uses Home's language.

- **`Panel`** is the shared card shell: the large corner, a small uppercase
  label over the title, and a figure on the right. `hero` adds Home's coral
  edge and warm corner light, for the summary and the chart; `quiet` is used
  for everything after them. It does not clip its content, because the chart's
  view picker opens a menu below the card. A title that is a control (the
  picker) goes in `header`, not inside a heading.
- **One summary card** replaces the two stat cards: workouts and active time
  side by side, the comparison under each, green with an arrow when ahead.
  The comparison rules are unchanged. The chart now starts on the first screen
  of an iPhone SE. The title carries no period, because the control above and
  the chart's label below already say it.
- **`StatValue`** draws a figure with its units a size down ("24m", "12 t"),
  shared with Home's cards, which drop their own copy of it. It keeps the
  formatter's spacing and any leading "≈", so the text reads exactly as
  formatted.
- **The column chart** follows Home's chart rules: solid hairline gridlines
  (a dashed rule reads as a target), columns no wider than 24px, today in the
  full accent and the rest a step lighter, and the month still running lighter
  again. It grows in once on arrival.
- **How it is going** is rows with the tone in a mark beside each, like Home's
  coach note, instead of a coloured box each: three red boxes read as three
  errors. **Cardio** and **Recent workouts** move into the same shell.

**Tests:** no new behaviour, so no new tests. The full e2e suite passes. The
week-stepping test caught a title that repeated the chart's "This week", which
is how the period came out of the title.

## ADR-0125 — Four month cards, records first; the average session moves to Progress

**Status:** accepted · **Date:** 2026-10-14 · **Phase:** out of phase (mobile polish) · **Amends:** ADR-0120, ADR-0122, ADR-0123

Five cards was one swipe too many. Workout duration came out, and the rest
were reordered to what somebody most wants to see first:

1. **Personal records.** A new best is the reason to open the app.
2. **Your workouts**, the month's running line.
3. **Muscle groups.**
4. **Strength & activity.**

Total training time is still on Strength & activity. The average session,
which was the duration card's line, now sits under Progress's chart when the
chart is on **Active time** and the period is **Monthly**. It uses Home's
insight row (`InsightRow`, now shared) and covers the month the arrows are on,
compared with the whole month before it. A running total would be unfair to
compare that way on the 3rd; an average is not.

Removed with the card: `MonthColumns`, `niceMinutes`, and the month's
`timed` and `dailyMinutes`. `averageSession(sessions, span)` in `periods.ts`
replaces `durationInsight` and works for any span.

**Tests:** `periods.test.ts` covers `averageSession` (untimed workouts left
out, nothing timed is null). `progress-view.test.ts` covers the wording.
`home-stats.spec.ts` checks for four cards with records first and no duration
card.

ADR-0123 was lost when #158 was merged and is restored above.

## ADR-0126 — Profile in Home's style

**Status:** accepted · **Date:** 2026-10-14 · **Phase:** out of phase (mobile polish) · **Amends:** ADR-0071, ADR-0117

Home's records card opens Profile, which still had the older look: a name
card, a separate goal card, six boxed tiles, and a plain best-lifts card.
It now uses the shell Progress moved to (ADR-0124):

- **You and your goal** are one hero card. The goal is a block inside it,
  still one link that says "Change" (or "Choose").
- **Your numbers** is one card with a hairline grid, like Home's activity
  card, with figures drawn by `StatValue`. The tiles are still `dl > div`,
  and the BMI note sits at the foot of the card.
- **Achievements** and **Your routines** are rows in the large-corner shell
  with square icon chips, and they press in like Home's cards.
- **Your training** (the body) takes the shell, and its section labels use
  Home's small capitals.
- **Best lifts** is the hero card, the place Home's records card leads to: a
  "Personal records" label and a count of exercises on the right. The podium
  stays exactly as it was (gold, silver and bronze rows, the crown, the
  laurels); only the unit is set a size down.

The body card, the achievements row and the best lifts are shared with a
friend's profile (ADR-0117), so it changes with them.

**Tests:** no new behaviour. `profile-and-progress`, `friend-profile`,
`home-stats` and `routines` pass, except the BMI test, which is the known
flake and is left alone because BMI is not going to be shown.

## ADR-0127 — Friends in Home's style

**Status:** accepted · **Date:** 2026-10-14 · **Phase:** out of phase (mobile polish) · **Amends:** ADR-0105, ADR-0106, ADR-0113

Friends was the last main tab still in the older look. It now uses the shell
Home, Progress and Profile share (ADR-0124, ADR-0126):

- **The sub-tabs** are the pill Progress picks its period with. They are
  still tabs to a screen reader, because each one swaps the whole page. The
  requests count turns inside out on the filled pill so it stays visible.
- **A friend's card** has the large corner and presses in like Home's cards.
  "Best lifts" is in Home's small capitals, each figure has its unit a size
  down, and the last workout is an inset row like Home's insight row.
- **The leaderboard** sits in Home's warm hero card. The gold, silver and
  bronze rows keep their metals inside it. The filter card and the standing
  bar take the large corner.
- **Requests, challenges, the offline and name prompts, and a friend's page**
  take the same corner and hairlines. With no friends yet, "Train with
  friends" is the hero, with your code under a rule.

**Tests:** no new behaviour. `friends`, `leaderboard`, `challenges` and
`friend-profile` pass.

## ADR-0128 — Learn in Home's style

**Status:** accepted · **Date:** 2026-10-14 · **Phase:** out of phase (mobile polish) · **Amends:** ADR-0123

Learn now uses the shell the other tabs share (ADR-0124, ADR-0126,
ADR-0127):

- **Explore / What I have trained** is Progress's pill (`SegmentedControl`)
  instead of two chips, so the main switch looks the same on every tab. It
  is a radio group, so the e2e test that clicked it as a button now clicks a
  radio.
- **The model's stage** has the large corner and a hairline edge.
- **The muscle panel**, the answer to a tap and the reason the screen
  exists, is the hero card: a "Muscle" label, the name, and Clear in the
  accent on the right. Its sections use Home's small capitals, and each
  exercise is an inset row that presses in.
- **Worth adding** is a quiet card with a "Last 4 weeks" label.

**Tests:** no new behaviour. `plate-calculator` (Learn's layout test),
`home-stats` (the heat-map link) and `code-splitting` pass.

## ADR-0129 — Settings in Home's style, in three groups

**Status:** accepted · **Date:** 2026-10-14 · **Phase:** out of phase (mobile polish)

Settings was the last tab in the older look, and thirteen cards in one
column made it a page to scroll through looking for one switch.

- **Three groups**, each under a label in Home's small capitals:
  - **In the gym:** units, plates, rest timer.
  - **App:** appearance, friends sharing, send feedback.
  - **Account:** your account, sync, offline storage, where this is
    running, your data, sign out, delete.

  Gym settings come first because that is what somebody opens Settings for
  mid-workout. This moves Appearance from the top into App. Each group is a
  labelled `role="group"`, not a `section`, because every card in it is
  already a section, and a section around sections made "the section with
  this heading" match two of them (the plate-sharing e2e test caught this).
- **Cards** take the large corner. A card's icon sits in a square chip
  beside its title, the row icons are square like Home's, and row
  dividers are hairlines. Delete your account keeps its red edge.

**Tests:** no new behaviour. `settings`, `delete-account`, `send-feedback`,
`your-data`, `plate-calculator`, `rest-timer-and-back`, `workout-polish` and
`code-splitting` pass.

## ADR-0130 — The decline crunch and the machine preacher curl wear their own kit

**Status:** accepted · **Date:** 2026-10-14 · **Phase:** out of phase (polish) · **Amends:** ADR-0118

ADR-0118 added both exercises before 3d-models had drawn what they are done
on, so the decline crunch borrowed nothing and the machine preacher curl had
no icon. Both renders are done now.

- **Decline Ab Crunch** wears `3d-models/decline-bench`: the bench is what
  tells it from the floor crunch, which keeps the mat.
- **Preacher Curl (Machine)** wears `3d-models/curl-machine`, a selectorised
  preacher station. It is the one preacher curl not drawn by its bar, so the
  four now look as different in the list as they are in the log.

Icon and hero come out of ADR-0084's two steps unchanged. The script that does
it reproduces the committed kettlebell icon and hero pixel for pixel, so it is
the same recipe and not a guess at it. Files are named for the equipment:
`decline-bench.png` / `decline-bench-hero.webp` and
`preacher-curl-machine.png` / `preacher-curl-machine-hero.webp` (the
equipment row's id, not 3d-models' `curl_machine`). The decline bench hero is
wide (1.2:1) and the machine portrait (about 0.72:1); neither is outside the
range the hero box already fits.

**Tests:** `exercise-icons.spec.ts` and `exercise-hero.spec.ts` cover both.

## ADR-0131 — The body draws on phone GPUs, and falls back when it cannot

**Status:** accepted · **Date:** 2026-10-14 · **Phase:** out of phase (fix) · **Amends:** ADR-0091

On a Samsung Galaxy A54 (Mali GPU) every 3D figure was an empty stage: Learn's
Explore and What I have trained, and Profile's Your training. The model loaded
(the footnote named the sculpted body) and the page did not crash, so the
canvas was alive and only the body was missing. The body is the one thing on
that canvas drawn with our own shader, ADR-0091's region map.

Desktop browsers compile shaders through ANGLE. A phone hands them to its
vendor's driver, and the first version used three things those drivers are
known to get wrong:

- **A float colour table.** If the driver reads it as zero, the body is black
  on a black stage and invisible. The table is now 8-bit RGBA holding sRGB
  bytes (`tableEntry`), decoded to linear in the shader. Linear bytes would
  band the dark colours.
- **Local arrays indexed inside nested loops, with `continue`.** The four
  texels are now the four lanes of an `ivec4` and two `vec4`s. Each region's
  coverage is a `dot`, and a region already counted is multiplied by zero
  instead of skipped. There are no loops, arrays or branches left in it.

On desktop the new shader renders the same as the old one to within one
colour level (Learn and Profile screenshots diffed).

A desktop cannot show which of these the A54 tripped on. So the viewer also
falls back: `gl.debug.onShaderError` drops the region map and draws the body
piece by piece with three's stock material. That is the look from before
ADR-0091, with zig-zag highlight edges, but it is always a body. The driver's
log goes to `console.warn`.

**Tests:** `region-map.test.ts` fails if a loop, array, `continue` or float
table comes back, and covers `tableEntry`. The fallback was checked in Chrome
by faking a link failure on the region program: both screens drew the body.

## ADR-0132 — Levels, worked out from the log

**Status:** accepted · **Date:** 2026-10-15 · **Phase:** out of phase (feature) · **Builds on:** ADR-0072, ADR-0105, ADR-0117

Every account has a level: on Profile, between the name and the goal, and as
a small "Lv 12" beside each friend's name on the Friends tab. For now it is a
number to compare. Later it may unlock things, such as a month of premium
every so many levels, so the curve is chosen with that in mind.

**XP is worked out from the training log and never stored**, the same as
achievements (ADR-0072), by `xpLedger` in `packages/core/src/xp.ts`. Past
training counts from the day levels arrive, and a deleted workout takes its
XP with it.

| Source | XP | Cap |
|---|---|---|
| A finished workout with ≥ 3 sets or ≥ 10 min of cardio | 100 | 2 a day |
| Each set (`countsAsSet`: no warm-ups, drops fold into their set) | 5 | 25 a workout |
| A personal record (`recordsInSession`'s rules) | 25 | 4 a workout |
| A week with as many days trained as the goal in force asked for | 150 | once a week |
| An achievement, the secret birthday one aside | 100 | — |

- **Kilograms do not count.** They would rank the heaviest person first and
  reward whoever types the biggest number. Turning up and doing the work is
  what earns XP, so a beginner training three days a week keeps pace with a
  strong lifter.
- **The caps are there to stop farming.** One workout split into five is not
  five workouts, and fifty sets of curls are not fifty sets of XP.
- **A workout logged afterwards** (`source = 'past'`) counts only when it was
  logged within 7 days of the day it is for (`created_at − started_at`). That
  covers the forgotten Tuesday but not a year filled in from the calendar.
  Such a workout still raises the bar the next record has to beat, because
  the lift happened.
- **The week is counted in days, not workouts**, so two sessions on one day do
  not fill a week. The week is held to the goal in force when it ended, as
  `weekStreaks` does.
- **Only finished workouts earn.** Achievements earned mid-workout still count
  when they arrive.

**The curve:** level *n* to *n + 1* takes `min(400 + 50n, 2000)` XP. It is
quick at first: level 10 in about 5 weeks at four days a week, level 20 in
about 4 months, level 30 in about 7 months. From level 32 every level costs
the same, about a fortnight each. A reward every N levels would therefore
arrive at a steady pace rather than further apart each time.

**Friends see the total, not the level.** The phone publishes its XP
(`publish_xp`, which accepts 0 to 10,000,000) whenever it changes, the way it
publishes achievements (ADR-0117). `friends_overview` returns the total next to
`training`, so only friends you share your training with see it. Each phone
works out the level with its own copy of the curve, so the curve can change
without anybody republishing. The server cannot check the total, because it
never reads the log that produced it. It also cannot check achievements, and
every training row is the owner's to write anyway. A level is a number for
friends, not a currency. If it ever becomes one (premium), the XP would have
to be worked out on the server from the sets, like `board_workouts`, and
records and achievements would need server-side equivalents first.

The XP is computed in the same pass as the achievements (`loadAchievements`).
A badge and the XP it is worth therefore arrive together, and the Profile line,
the banner and the published total always agree.

**Tests:** `xp.test.ts` covers each source and cap, the 7-day boundary, the
curve's thresholds and the pace it was chosen for. `friends.test.ts` checks
`publish_xp`'s limits and that the XP goes only to friends who are shared
with. `levels.spec.ts` checks Profile and a friend's card end to end.

## ADR-0133 — A challenge is a button that opens, on two stats

**Status:** accepted · **Date:** 2026-10-15 · **Phase:** out of phase (feature) · **Builds on:** ADR-0110

Until now the challenge form sat open on every friend's page: Rank by, four
stats and a Send button, about a third of the phone screen. Most visits to a
friend are not to challenge them, and the form pushed their achievements and
routines below the fold.

**One button, closed.** "Challenge {name}", with a badge and "Seven days,
from when {name} accepts." under it. The badge is Milan's crossed swords:
two white blades with orange hilts, crossed inside an orange ring with a fire
glow round it. `DuelIcon` redraws his drawing as an SVG rather than shipping
the PNG, whose cut-out background left holes and blotches in the glow. The
SVG stays sharp at every pixel density. The blades are bevelled (a lit half
and a shaded half), and the front sword casts a shadow on the back one. The
disc behind them follows the theme: near-black at night, and a soft peach by
day, where the blades also take a thin warm edge. The ring's glow flickers
with the button's ember. An ember runs round its edge: a hot band of accent
and gold that goes round every 3.6 s, and a blurred copy behind it that
flickers. It is the one thing on the page that starts something, and it
should look like it. Reduced motion stops both on their first frame (the
global rule in `tokens.css`), leaving a still, warm ring. Made from
`@property` and a masked `conic-gradient` in `styles.css` (`.ember`), with
no script and no image.

**The choices are in a bottom sheet**, built like Add a friend's: from the
bottom, Done takes focus, Escape or a tap above it closes it, and focus goes
back to the button. A refusal is said in the sheet, under Send. A send that
goes through closes the sheet and the waiting card appears.

**Two stats: workouts and weight.** Over seven days, sets and time measure
padding as much as training. One more junk set or a longer rest moves them,
and neither says who trained harder. Workouts is who turned up, and weight is
who lifted more. Most / Most improved stays, because improvement is what
makes a duel fair between a beginner and someone who lifts twice as much.

- **The leaderboard keeps all four.** Over a month among several friends,
  sets and time still say something. `STAT_OPTIONS` is the board's list and
  `CHALLENGE_STAT_OPTIONS` is the challenge's.
- **The server is unchanged on purpose.** `send_challenge` still accepts
  `sets` and `minutes`, and the table's check still allows them. Challenges
  made on them before this change are still counted, titled ("Most sets")
  and shown until they age out. Narrowing the check would have meant
  rewriting or deleting those rows for no gain. An old app that still offers
  the four stats can still send them, which is harmless.

## ADR-0134 — The male body's muscle map is painted by hand

**Status:** accepted · **Date:** 2026-10-16 · **Phase:** out of phase (fix) · **Amends:** ADR-0091

ADR-0091 to ADR-0095 drew the muscle borders by rule: labels from the
procedural atlas, smoothing, and watersheds along the sculpt's grooves. Each
round fixed a few muscles and left others wrong, because a rule can only find
a border the sculpt makes visible. So the male body's map is now painted by
hand, in Blender, on the installed model's own UV layout: one flat colour per
muscle, both sides sharing a colour. `tools/repaint.py` turns the painting
into the region map and the part meshes. `split.py` stays as the way to cut a
new sculpt, and the female body still comes from it.

**The painting decides, and the tool only tidies it.**

- **Colours snap to the palette, and black means unpainted.** The canvas
  outside the islands is black, which is not in the palette. A covered texel
  nearest black would take the colour of the nearest painted texel on the
  body. The painting has none: every covered texel is painted, and 2,913
  anti-aliased texels snapped to a palette colour.
- **Sides come from 3D position.** One colour covers both sides, so each
  texel is placed on the body through its triangle, and the sign of x picks
  the side. Which sign is `_l` is read from the existing parts (`_l` at −x),
  not assumed.
- **Specks are measured on the body.** A patch under 20 texels (about 0.2 cm², a texel being a millimetre of skin)
  goes to the majority of its larger neighbours, counted in the map and
  across UV seams. Twenty-nine small patches agree with the skin around them
  and stay. They are pieces of a larger muscle on their own tiny UV islands.
- **Edge distance is measured on the body.** The green channel is the 3D
  distance to the nearest place the region changes, in this triangle's texel
  lengths. The edge of a UV island is a border only where the region changes
  across the seam. The encoding is unchanged: red = index × 3, green =
  distance / 8 × 255.
- **Parts are cut from the paint.** Each vertex takes the majority of the
  3×3 texels around each of its UVs, and each triangle the majority of its
  three vertices. 99% of triangles match the map under them, the same
  within-a-triangle agreement ADR-0091 gives. The fallback for GPUs that
  cannot compile the shader (ADR-0131) and taps both follow the painting.
- **The geometry is untouched.** Positions, normals and UVs are read from
  the input GLB and written back as they were. The body is never unwrapped
  again, because Smart UV Project could lay it out differently and the
  painting would land on the wrong skin. Node names and their order, and the
  `g7mRegions` extras including the region order, are identical.

87% of covered texels keep their region. The biggest changes are the groin
(about 3.6 times larger), the front delts (twice the size), the biceps and
serratus (about +45%), and the lateral triceps (about half). The painter
meant these. Every region still has geometry, and the contract checks pass.

**Noticed, not changed:** `atlas.ts` says +x is the figure's own right. But a
figure facing +z with +y up has its right at −x, and the viewer's camera at
z = +2.6 shows +x on the viewer's right. So every `_l` and `_r` in the
project may be the anatomical opposite. The app never shows a side (a tap
and the heat map both use the slug), so nothing visible is wrong. The
painting keeps the existing convention. Fixing it would be a separate change,
to the atlas and both bodies at once.

## ADR-0135 — A new model reaches phones: the anatomy manifest is fetched network-first

**Status:** accepted · **Date:** 2026-10-16 · **Phase:** out of phase (fix) · **Amends:** ADR-0052

After the painted body (ADR-0134) was deployed, the site served the new
manifest and the new model, but the phone kept drawing the old one. The
content-hashed model name was supposed to prevent this. It didn't, because
the manifest pointing at the model was stuck.

The service worker served everything under its scope cache-first except the
page itself. That is right for a fingerprinted file and wrong for
`anatomy/manifest.json`, which keeps its name in every build. A new build
normally clears the old cache anyway. But the build id is a hash of the
precached files, and `anatomy/` is deliberately left out of the precache, so
a deploy that only swaps the model produces the same `sw.js`. No update is
offered and no cache is cleared. The phone serves its first copy of the
manifest for good, and that copy names the old model.

**The manifest is now network-first, like the page.** It is fetched with the
HTTP cache bypassed, the copy is stored under its own URL, and that copy is
served only when there is no network. The model itself stays cache-first,
because its name is its contents.

**Tests:** `policy.test.ts` checks that the manifest is network-first and the
model cache-first. A browser check against a preview build fetched the
manifest through the worker, changed the file on disk without changing the
build, and fetched again. The old worker returned the old copy; the new one
returns the change.

Not covered: the exercise demonstration loops are also outside the precache
under fixed names. A loop re-encoded under the same name reaches a phone
only with the next deploy that changes the app itself.

## ADR-0136 — Edit profile is one form, and Profile logs a weight in place

**Status:** accepted · **Date:** 2026-10-16 · **Phase:** out of phase (polish) · **Amends:** ADR-0071, ADR-0080, ADR-0126

Four changes asked for together, all on Profile and the screen its Edit
button opens, plus one exercise.

**The weight on Profile is a button.** Tapping the Weight tile under Your
numbers opens a bottom sheet, the same shape as the challenge sheet: "Log
your weight", one field with the last weight already in it and selected, and
Save weight. Typing replaces the old number; somebody who weighs the same
taps Save. The sheet closes and the tile shows the new number. A small pencil
beside the label says the tile can be tapped. The button sits under the
tile's text and fills the tile, so the whole cell is the target without
putting a button inside the `<dl>`. Edit can still log a weight. The rules
for what counts as a weight (`readWeight`), and the two writes (a
`body_metrics` row plus `profiles.bodyweight_kg`), are shared by both places
(`screens/edit-profile.ts`, `lib/db/use-log-weight.ts`).

**Edit profile is rebuilt in Home's cards.** It was titled "You", with a
Save button under every field, a red-edged box around the country, a long
paragraph under Sex, and a "Your goal" row at the end that Profile's goal
card (ADR-0071) had already replaced. That row is gone. Top to bottom, the
screen is now:

- **Weight**, the hero card. The last weight is large on the right, the
  weigh-in prompt sits in a quiet inset when one is due, then the trend and
  one row with the field and Save weight.
- **About you**, one form. Name, height and date of birth hold the stored
  answers instead of showing them as placeholders. Height and date sit side
  by side, then come the country and Sex (read-only once answered, "Set when
  you signed up"). One Save changes button lights up only when something
  differs, saves only what changed, and says "Saved" beside itself. The
  country is now saved with the form and not on change.
- **Outside the gym.** The activity levels are a radio list with each one's
  description under it, saved when picked, as a Settings choice is.
- **Recent readings.** Rows with a trash icon (labelled "Remove 75.1 kg,
  2 days ago") instead of a red Remove button on every line.

**Best lifts lost first place's unit on iPhones.** The gold weight is drawn
with `background-clip: text` and a transparent colour. The "kg" was a child
of that span with its own `opacity`, and WebKit leaves a child with its own
opacity out of the parent's text clip, so it inherited the transparent ink
and drew nothing. Chrome drew it, which is why it was missed. A static page
with the same markup reproduced it in Playwright's WebKit. The unit is now a
sibling of the gleam, coloured by `.podium-unit` (the place's ink mixed at
75%, no opacity). The friends' leaderboard already put its unit outside the
gleam. The same card shows a friend's best lifts, so both are fixed.

**Rear Delt Fly (Machine)** joins the catalogue next to the dumbbell Rear
Delt Fly, which is unchanged. It wears `3d-models/rear-delt-fly` (the Life
Fitness pectoral fly / rear deltoid station), made with ADR-0084's two steps.
The same recipe reproduces the committed pec deck icon and hero within
recompression noise. It is filed under the **pec deck** and gets no
equipment row of its own: the machine drawn is a pec deck used facing the
other way, so anybody with a pec deck has the exercise, and the equipment
picker doesn't grow (ADR-0010). Assets: `rear-delt-fly-machine.png` /
`rear-delt-fly-machine-hero.webp` (portrait, about 0.8:1). It has no
demonstration loop yet.

**Tests:** `edit-profile.test.ts` covers the readers. `profile-and-progress.spec.ts`
now covers the weigh-in sheet (focus, a comma decimal, the tile updating,
the last weight in the field) and the Edit form (stored answers, Save only
when changed, no goal link), and drives the BMI test through the new
buttons. `seed.test.ts` counts 85 exercises and checks the machine is on the
pec deck. `exercise-icons.spec.ts` and `exercise-hero.spec.ts` cover the new
render.

## ADR-0137 — Bottom sheets sit on the keyboard, and Edit profile fits an iPhone

**Status:** accepted · **Date:** 2026-10-16 · **Phase:** out of phase (fix) · **Amends:** ADR-0136

Three things from using ADR-0136 on an iPhone.

**The weigh-in sheet opened under the keyboard.** iOS Safari does not
shrink the page when the keyboard opens; it shrinks and pans the visual
viewport. A sheet fixed to `bottom: 0` stayed under the keyboard, so tapping
the weight on Profile showed only the keyboard, and the sheet was found by
scrolling. `useKeyboardInset` (`lib/use-keyboard-inset.ts`) reads
`visualViewport` and gives the keyboard's height. The sheet's `bottom` is set
to it, so the sheet sits on top of the keyboard. Its home-indicator padding
is dropped while the keyboard covers that area. The field is focused with
`preventScroll`, so Safari no longer scrolls the page behind the sheet to the
bottom. Add a friend is the other bottom sheet with a text field, and it has
the same problem, so it gets the same lift. Android Chrome resizes the page
itself, so the inset stays 0 there.

**The date of birth ran out of the About you card.** Safari gives a native
date input its own width, wider than half a phone, and ignores `width` while
it keeps the native look. On iOS only (`@supports (-webkit-touch-callout:
none)`), date inputs drop the native look, so they fill their box and match
the other fields' height. Chrome keeps its calendar button.

**The trash icons in Recent readings are red** (`text-destructive`, the
Remove buttons' red), so removing a reading reads as destructive.

**Tests:** `use-keyboard-inset.test.ts` covers the arithmetic: no keyboard,
the keyboard, a panned viewport, and rounding. The keyboard itself and the
iOS date control cannot be driven from Playwright's WebKit on Windows, which
draws neither, so both are left to be checked on a phone.

## ADR-0138 — The iOS date field centres its value

**Status:** accepted · **Date:** 2026-10-16 · **Phase:** out of phase (fix) · **Amends:** ADR-0137

ADR-0137 took the native look off date fields on iOS so they fit their box.
That also dropped the native vertical centring, so the date of birth sat at
the top edge of its field, while every other field centres its text. The
field is now a flex box that centres the value, and its line height is the
field's inner height (the tap height less the 1px borders). Either one
centres a single line, so the value is centred even if iOS ignores flex on
a date input. The value's own margin is zeroed. Still iOS only. Not
reproducible in Windows WebKit, so it is checked on a phone.

## ADR-0139 — Friends shares Learn's sliding tab highlight

**Status:** accepted · **Date:** 2026-10-17 · **Phase:** out of phase (fix) · **Amends:** ADR-0127, ADR-0128

Friends looked like Learn's segmented control but changed each tab's
background instead of sliding one highlight. It now uses `SegmentedControl`
itself, so both screens share the same 300 ms transition and reduced-motion
behavior. The shared control accepts `role="tablist"` and rich option labels
to retain Friends' tab semantics and request badge; existing consumers remain
radio groups. Tabs have one tab stop, wrapping arrow navigation, and Home/End.

The highlight still measures the selected button. Its resize observer now
watches the buttons as well as the track: removing a request badge can change
their widths without changing the track's width.

**Tests:** `friends-slider.spec.ts` compares the computed transition with
Learn's and checks an actual intermediate animation position, rapid changes,
URL persistence, resizing, light/dark themes, keyboard navigation, reduced
motion, and the badge disappearing after accepting a request. Screenshots
are inspected at phone and desktop widths. Native device behavior remains
to be checked on a phone.


## ADR-0140 — Browse shares faint muscle colors with a sticky filter rail

**Status:** accepted · **Date:** 2026-10-17 · **Phase:** out of phase (mobile polish)

Browse gives every muscle group its own faint diagonal wash, derived from
Home's existing region palette. The group button and an exercise whose
strongest primary muscle belongs to that group share exactly the same wash:
8% fading to transparent in dark mode, 6% in light. Text stays in the neutral
text tokens, and equipment squares take their row's hue. All, Cardio, unknown
groups and exercises without primary-muscle metadata stay neutral.

`ExerciseRepository.primaryMuscles()` returns the strongest primary muscle's
name and group slug together in one local query. Recruitment weight wins,
then common name, then muscle ID. A left join preserves the muscle name when
its group has not synced yet. `primaryMuscleNames()` remains compatible by
projecting that result. Colors never depend on the selected filter: a bench
press found through Triceps still wears Chest's tint. No schema or sync change.

The muscle buttons sit in one rounded, horizontally scrolling rail, sticky
8px below the top safe area. Overflow fades appear only on sides with more
content. Selection has its own fill and outline, with 48px targets and native
button semantics. A selected or focused button is revealed by scrolling only
the rail, so the document does not jump. Resize observers account for both
the track and the labels. The rail stays below dialogs; focused exercise rows
leave room above for it. The shared workout/routine picker gets the same
colors, keeping its stronger superset ring and order badges.

**Validation:** repository tests cover strongest-muscle selection, deterministic
ties, incomplete groups and missing primaries. Palette coverage checks the
seeded taxonomy. Browser tests cover matching gradients, filter independence,
search, offline browsing, sticky placement, overflow fades, focus, URL restore,
resizing, themes, reduced motion and superset selection. Phone and desktop
screenshots are inspected in both themes; native device behavior remains to
be checked on a phone.

## ADR-0141 — Brief goal selections do not restart the training review

**Status:** accepted · **Date:** 2026-10-17 · **Follows:** ADR-0056

An account with a month of finished workouts saw "0 of 4 sessions logged".
Read-only server inspection confirmed the workouts existed. Three goal choices
saved within seven seconds ended on the account's original goal, but the
review treated the intervening choices as training phases and cut off the log.

`goalChangedAt` now ignores superseded goal runs shorter than five minutes.
This deliberately narrow correction window covers trying the picker without
treating a day spent on another goal as the same phase. Consecutive restatements
are merged before measuring duration, so restating a long-running goal just
before changing it cannot hide the real change. The current goal always takes
effect immediately; settling on a different goal still starts a new review.

Only the interpretation changes. Goal rows and workout history are preserved,
and existing accounts recover on the next local review without a data migration
or a connection. The six-week window and four-session/twelve-day evidence gate
remain in place. Unit regressions cover returning to the original goal, a real
switch, restatements and the five-minute boundary. Browser tests cover the Home
note, detailed review and offline navigation at phone and desktop widths.

## ADR-0142 — Browse previews each exercise's last six working weights

**Status:** accepted · **Date:** 2026-10-18 · **Phase:** out of phase (feature)

Each Browse row shows a small weight chart beside its name and equipment art,
using the existing muscle wash and theme tokens. The latest weight sits above
an orange line, the latest point has a ring, and the caption reports the actual
number of sessions (up to six). One session draws one point; an unlogged lift
has an empty baseline and “Not logged yet”. Cardio says “No weight data”. The
whole row still opens exercise details. Workout and routine pickers retain
their compact layout and superset controls.

`exerciseWeightProgress` groups completed non-warm-up sets by exercise and
workout, selects the largest logged load, sorts by workout start with session
ID as a deterministic tie-break, and retains the last six per exercise. Zero
reps and invalid numbers are omitted. Repeated exercise slots within one
workout yield one point; backdated workouts are placed by when they happened.
The existing history repository supplies only finished strength workouts.

This is logged weight, not the effective-load metric on the detailed Progress
screen: bodyweight is zero and labeled BW, added weight is positive and labeled
with +, and assistance is negative and labeled with −. Less assistance rises
on the chart and wins the session's comparison. Changes in the lifter's own
weight never manufacture progress, and a missing weigh-in does not hide a
bodyweight exercise. The legend explains these signs. Kilograms stay in the
data; labels follow the profile's kg/lb preference.

One local history read serves the entire list, independently of search and
filters. The existing catalogue hook refreshes it after local writes and sync;
the picker skips this read. No schema, sync rule, network request or chart
library is added. SVG descriptions include every displayed date and weight,
and the chart introduces no extra tap target or animation. Layout adapts from
320px phones to desktop and uses both themes' existing colors.

**Validation:** unit tests cover aggregation, windowing, backdated ordering,
ties, warm-ups, unticked and invalid sets, zero loads, bodyweight, added load
and assistance. Browser coverage exercises synced history, empty and single
points, units, finishing offline, reloads, account isolation, keyboard access,
filters and the unchanged picker. Phone and desktop screenshots are reviewed
in both themes; native device behavior remains to be checked on a phone.

## ADR-0143 — Elapsed time follows the workout as a compact floating summary

**Status:** accepted · **Date:** 2026-10-19 · **Phase:** out of phase (mobile polish)

The workout's header clock disappears on a long exercise list. A 44px rounded
pill now shows elapsed time and completed working sets once that clock passes
above the top safe area. It sits centered 8px below the safe area, with the
existing theme colors, a small orange stopwatch and a floating shadow. The
header retains its elapsed time and weight lifted. Rest controls stay below;
dialogs and notifications stay above the pill.

Milan chose completed sets over lifted weight for the floating second number.
The existing `countSets` rule counts completed working, failure and AMRAP sets,
excludes warm-ups, and folds drops into their parent set. Strength blocks alone
contribute; bodyweight sets need no weigh-in. Empty and cardio-only sessions
show time alone. Past-workout editing has no floating clock.

An intersection observer watches the header timer, distinguishing it leaving
above the viewport from being below it. Resizing and restored pages remeasure
the safe-area boundary. Both displays share the screen's timestamp-based clock,
refreshed immediately on visibility changes and page restoration. The readout
has no actions or live announcements every second. Its short opacity transition
respects reduced motion, and exercise anchors and focused inputs leave room
above for it. There is no schema, sync or storage change.

**Validation:** browser tests cover scrolling and resizing, both themes at
320px, 412px and desktop widths, reduced motion, focus clearance, dialogs,
exercise-picker return, count changes and undo, warm-ups, drops, supersets,
cardio, missing bodyweight, offline logging, reloads and hour rollover. The
existing bottom padding is asserted so Finish remains clear of the rest bar.
Screenshots are visually inspected; unit tests, type checking and the web
build pass. Native device behavior remains to be checked on a phone.

## ADR-0144 — The workout clock shares the island's outline and slides into view

**Status:** accepted · **Date:** 2026-10-19 · **Amends:** ADR-0143

The live header timer gains a small rounded border and the same orange stopwatch
as the floating summary. Lifted weight stays beside it when space allows and
wraps below on narrow phones. The island fades and slides down 10px over 220ms,
reversing when the header returns. Only the inner pill moves, so the observer's
safe-area boundary remains stable. Reduced motion removes the translation and
timed transition. Past-workout dates retain their existing presentation.

## ADR-0145 — Shoulder press machine joins the catalogue

**Status:** accepted · **Date:** 2026-10-19 · **Phase:** out of phase (exercise library)

Shoulder press machine is a separate beginner compound push, with its own
`shoulder-press-machine` exercise and machine equipment row. Machine loads stay
apart from the standing barbell and seated dumbbell presses, and the planner
requires the actual station. The front delt is the prime mover; the side delt,
triceps and upper traps assist. The supported torso does not inherit the
standing press's abdominal contribution.

The existing detail screen provides six instruction steps, four cues, four
common mistakes, muscle roles, equipment and an 8–12 rep starting range with
120 seconds of rest. Search also recognises “machine shoulder press” and
“machine overhead press”. No new screen or sync rule is needed.

The supplied renders in `C:/Users/milan/3d-models/shoulder-press-machine` are
the source: `shoulder_press_icon.png` becomes the 168px PNG list icon, and
`shoulder_press_hero.png` becomes a trimmed, shadow-free 1200px-wide WebP at
quality 82, following ADR-0083. The original hero, normal icon, master icon and
editable model remain unchanged outside the app bundle. Both list and detail
art use the single equipment-art map and the existing offline precache.

Validation covers catalogue integrity, the machine station and shoulder
mapping, alias search, both artwork surfaces, detail content in both themes
at phone and desktop widths, offline navigation and a logged set synced against
the new exercise. Production rollout requires applying migration
`20261019120000_shoulder_press_machine.sql` before releasing the app assets.

## ADR-0146 — A saved-workout recap and recommendations grounded in personal training

**Status:** accepted · **Date:** 2026-10-20

Finish now opens the saved workout's own detail route after the local write
succeeds. A ref guards duplicate Finish taps; a failed write stays in the logger.
The recap derives totals, exercise comparisons, muscle-set distribution and
rewards from saved rows. It labels elapsed open time and the existing logged
training span separately, and omits unavailable clocks for backdated work.
Routine saving follows the recap as an eligible secondary action. The complete
set log, routine saving and deletion remain accessible.

Comparisons use each exercise's previous session strictly before this workout,
while PRs use all earlier history and the existing record rules. Reward evaluation
replays chronological prefixes, preventing future sessions and achievements from
leaking into old recaps. Nothing is awarded or celebrated by opening a recap.
Batch repository queries include retired exercise details and are owner scoped.

The active Add an exercise picker promotes up to three useful matches with a
muted Recommended label. Three distinct, fully completed strength exercises gate
inference. Direct work establishes intent; queued work reserves budget. Expanding
a split needs two-thirds support in at least two of the latest three comparable
sessions over 90 days. A user's chest-and-triceps sessions that omit shoulders
remain that way. Rolling seven-day work, existing goal and experience limits,
exercise overlap and queued sets reduce additions. Unknown mappings fail closed.

All active strength exercises have explicit curated profiles, checked against the
real migrated catalogue. Numerical coverage is a documented product heuristic,
not biological measurement. The policy, evidence and deliberate uncertainty are
in docs/workout-recommendations.md. This introduces no schema, endpoint or paid API.

The floating Home link independently follows its original header control at the
top-right safe area. It matches the timer's 44px pill styling and entrance motion.
Narrow layouts omit the secondary set count to keep the central clock clear.
Both clock surfaces show h:mm:ss after an hour, with quieter seconds. Reduced
motion, keyboard access and session/rest persistence retain existing conventions.

The linked production migration list revealed that the already-deployed shoulder
machine was absent because 20261019120000_shoulder_press_machine.sql was unapplied.
The rollout uses that existing migration, preserving its exercise identity and
history; no duplicate or client-side catalogue seed is introduced.

## ADR-0147 — Offline asset matching ignores Origin variation within the build

**Status:** accepted · **Date:** 2026-10-20

The documented offline cold-start failure was reproduced by navigating from a
finished recap to Progress offline. Trace requests showed Vary: Origin on the
preview server's JavaScript. Install-time fetches omitted Origin, while module
imports supplied it, so Cache.match rejected the identical precached asset.

Only build assets under this worker's own scoped assets/ directory ignore Vary
when read. Reuse of immutable assets from previous owned caches follows the same
rule. Shell and anatomy-manifest strategies are unchanged, and auth, sync and
external requests still bypass the worker. A browser regression finishes and
reopens a recap offline, then reloads the app; pure policy tests cover scope
boundaries. This fixes the underlying cache miss rather than masking it with a
network-dependent retry.

## ADR-0148 — Workout recaps page through four swipeable cards

**Status:** accepted · **Date:** 2026-10-20 · **Amends:** ADR-0146

The saved-workout detail route now pages horizontally through Your session,
Muscles trained, Compared with last time, and Exercise log, in that order.
Native scroll snapping handles swipes; four labelled 48px dot buttons provide
tap and keyboard navigation. Arrow keys, Home and End move between cards.
Inactive cards are inert and hidden from assistive technology. Reduced motion
uses instant button navigation. Resizing keeps the selected card aligned.
Long content scrolls inside the card; shared Done, Save as a routine and Delete
workout actions remain below the carousel. Routine saving is also offered for
backdated and routine-based workouts, disabled only when nothing was completed.
The existing confirmation and repository write paths remain in use.

Totals retain their saved-row semantics. XP, records and achievements stay in
the first card rather than adding a fifth page. Front and back still views use
the existing anatomy viewer, profile-selected sculpt and generated fallback.
Only selectable primary and assisting muscles mapped to completed non-warm-up
strength work are highlighted. Highlighting is binary and session-specific;
the percentage bars still attribute sets across primary muscle groups. These
are distinct, explicitly labelled measures. Still views let touches scroll
the recap instead of rotating a model. Model loading starts on the muscle card.

Comparisons reuse Browse's SVG weight chart and logged-load rules, with up to
six finished sessions through the selected workout. Later and simultaneous
other sessions are excluded before truncation, so old recaps never show future
history. Timed exercises retain duration comparisons without a weight chart.
Cardio-only sessions retain all four cards with explicit empty states. No
schema, sync, asset licensing or storage policy changes are involved.

Validation covers phone and desktop layouts in both themes, swipe and keyboard
navigation, resizing, reduced motion, session-only muscle labels, historical
chart cutoff, long logs, offline reload and routine saving. Existing finish,
cardio, routine and deletion browser checks follow the new card navigation.

## ADR-0149 — Recap actions fit the viewport and comparisons read as exercise cards

**Status:** accepted · **Date:** 2026-10-21 · **Amends:** ADR-0148

The recap screen takes the dynamic viewport height above the tab bar and its
bottom safe area. The header and shared action footer keep their natural
heights; the carousel fills the remainder, with long content scrolling inside
each card. This replaces the minimum slide height that pushed routine saving
and deletion behind navigation on phones. A freshly finished workout has only
the footer Done action. History retains its Progress link.

The session card spreads larger totals across its available height. Repeated
explanatory copy is removed from session, muscle and comparison cards. A saved
session's XP counts from 1 to its final value over 750 ms; a level gain follows
with one small trophy pulse. Both respect reduced motion, and assistive
technology reads the final XP rather than every animation frame. These are
presentation effects, with no new awards or writes.

Each comparison groups the existing equipment artwork, completed working-set
count, best and previous sets, a change badge and a compact accessible trend
chart. The whole card links to that exercise's history. Badges compare the
displayed sets, including reps at equal weight, timed durations, added load
and the reversed direction of assistance. Load-type changes and first sessions
are explicit. A short totals strip follows the exercise cards. The history
cutoff, offline data paths and licensed assets are unchanged.

Validation checks actions against the navigation's actual bounds at small
phone and desktop sizes in both themes, plus count-up frames, level-up and
reduced-motion states, equipment images, comparison links, swipe/keyboard
navigation, long logs, routine saving and offline reload. Unit tests cover
change-badge load semantics and pounds conversion.

## ADR-0150 — Workout recaps use the full screen without bottom tabs

**Status:** accepted · **Date:** 2026-10-21 · **Amends:** ADR-0149

The saved-workout route hides the shared tab bar and its reserved padding.
Its main element uses the dynamic viewport, including top and bottom safe-area
padding. Done exits to the original destination after finishing or to Progress
from history; regular navigation returns on those screens. The route stays
inside the existing boundary and loading layout, so chunk and error handling
are retained. Friends' workout pages and other tabbed screens are unaffected.

The carousel gives each slide a size container. Session figures and spacing
respond to the available card height, rather than the larger viewport height.
Short cards use compact rewards and, for mixed cardio/strength totals, three
columns. Achievement names wrap together instead of stacking in a tall list.
The muscle model fills the space remaining above two columns of percentage
bars. Both summary cards fit typical short and notched phone viewports without
scrolling; comparison cards and the exercise log retain independent scrolling.
Content is not hidden to make overflow checks pass.

Browser checks measure summary-card overflow with level gains, achievements,
mixed cardio totals and several muscle groups, at 320 × 568 through desktop
sizes in both themes, including simulated iPhone safe areas. They also verify
the absence of tabs on the recap, visible shared actions, navigation returning
after Done, routine saving, deletion and offline reload. Test navigation helpers
now exit the recap with Done before using the regular tabs.

## ADR-0151 — Long muscle percentage lists scroll beneath the body

**Status:** accepted · **Date:** 2026-10-23 · **Amends:** ADR-0150

The muscle percentage grid has its own bounded vertical scroll area. Its height
responds to the recap card, leaving room for the front and back body views while
every percentage remains reachable in sessions that train many muscle groups.
The list is labelled and keyboard-focusable, with a visible focus outline and
native scrolling. Horizontal carousel swipes and the shared actions remain
available. The set distribution calculation and offline data paths are unchanged.

Browser validation covers long lists in both themes at short phone, notched
phone and desktop sizes, keyboard and touch scrolling, and stationary body
views and actions.

## ADR-0152 — Workout recommendations are an account choice

**Status:** accepted · **Date:** 2026-10-23 · **Amends:** ADR-0037, ADR-0051

The final onboarding question asks who plans the user's workouts. Users can
choose their own training or ask for suggested workouts, with original copy
and the app's existing theme tokens. This is independent of experience level
and training goal. A required choice avoids assuming that an experienced
lifter wants recommendations, or that a beginner does not want to plan.

`profiles.workout_recommendations` is a nullable boolean. Null means this
question is unanswered during onboarding. Existing onboarded users keep the
current recommendation behavior until they change it; `onboarded_at` remains
the only onboarding gate. Settings → In the gym → Workout recommendations
edits the same preference locally and syncs it between devices. Exports retain
null or a real boolean.

Off means the shared planner does not load its training inputs or generate a
session. Home hides today's workout and the active-session plan shortcut,
direct plan URLs return Home, and the exercise picker does not infer or promote
recommendations. Starting a generated session rechecks the saved preference
before writing. Existing workouts, manual logging, routines, goals and progress
feedback remain available. Turning recommendations back on restores the planner.

Rollout requires applying `20261023120000_workout_recommendations.sql`, then
deploying the regenerated `powersync/sync-rules.yaml`, before releasing the app.
No production database or sync configuration is changed by this pull request.

Validation covers both onboarding choices, unanswered-step resumption, SQLite
boolean persistence and exports, migrated schema and sync contracts, Home with
and without an active workout, direct plan URLs, offline changes and reloads,
keyboard toggling and cross-device sync. Phone and desktop screenshots cover
onboarding and Settings in both themes.

## ADR-0153 — Browser CI uses preinstalled dependencies and isolated shards

**Status:** accepted · **Date:** 2026-10-23 · **Amends:** ADR-0067

PR #188's browser job spent 10 min 10 s downloading Ubuntu packages before
starting its production build and tests. All 91 completed scenarios passed
before the runner cancelled the job at twenty minutes. Extending the deadline
again would leave the slow package mirror on the critical path.

CI uses the official Playwright Noble image, pinned to the same version as
`@playwright/test`, with browsers and OS dependencies already present. Two jobs
split the complete suite by file using Playwright's `--shard` option. Each has
its own fake backend, build and single browser worker, preserving isolation for
tests that disable the entire backend. Local `pnpm e2e` still runs every file
serially against installed Chrome.

The job limit returns to fifteen minutes. Playwright's CI-only ten-minute
global deadline includes build and backend setup and lets reporters finish
before the runner kills the job. Both shards upload separate reports even on
success, so timings remain inspectable. An aggregate retains the protected
`Browser tests (Playwright)` check name and succeeds only if both shards pass;
failure, cancellation or skipping cannot produce a green required check.

## ADR-0154 — Signup uses independent goals and bodyweight load is explicit

**Status:** accepted · **Date:** 2026-10-25

All nine signup questions share a narrow, left-aligned layout, an accessible
progress bar, full-width native choice rows and a bottom action area. Existing
tokens, typography, unit controls and the country picker remain in use. Saved
answers populate real fields when revisiting or resuming a question. Enter
submits the form, navigation focuses its heading, and validation focuses a
control. Failed local writes keep the user on the question.

Training goals are independent checkboxes: lose fat, build muscle and get
stronger. Selecting fat loss and muscle gain replaces the redundant “Both at
once” option; existing recomp decisions expand into those two selections.
`training_goals.selected_goals` stores a validated JSON array as text, keeping
SQLite, uploads, exports and PowerSync in the same representation. Legacy null
rows retain their original goal. The repository validates, deduplicates and
orders selections before writing, and changing days preserves them.

The existing `goal` column remains the planner/review focus: combined fat loss
and muscle gain use recomp, otherwise the body composition goal takes priority
over strength. Strength alone keeps its strength prescription. The picker states
the resulting focus when multiple goals are selected; every selection remains
visible and editable on the goal screen and profile. This keeps existing
programming, dated goal history and older clients compatible.

Every editable bodyweight set shows the shared Bodyweight / Added weight
segmented control above its numbers. The existing `bodyweight_plus` type stores
only the additional load; effective-load arithmetic still includes bodyweight.
Returning to Bodyweight clears the additional load. Save, completion, prefill,
kg/lb conversion and offline writes use the existing repository paths.

Rollout requires applying `20261025120000_multiple_training_goals.sql`, then
deploying the regenerated `powersync/sync-rules.yaml`, before releasing the app.
This PR does not change production configuration.

Validation covers combined/legacy goals, invalid selections, schema constraints,
signup, goal editing and reloads, offline weighted crunches, unit conversion and
prefill. Screenshots cover every signup step at phone and desktop widths in
both themes, plus weighted-set controls.

## ADR-0155 — One browser CI check with two workers

**Status:** accepted · **Date:** 2026-10-25 · **Amends:** ADR-0153

Run the full browser suite in one job named `Browser tests (Playwright)`,
preserving the required check name. Remove the shard matrix and aggregate:
one failing scenario should produce one failing browser check and one report.
Keep the version-matched official Playwright image to avoid the OS-package
download delay that motivated ADR-0153.

Two workers run files concurrently against one build and fake backend, locally
and in CI. Tests inside each file remain sequential. Each test already owns its
accounts and browser contexts; account addresses now use UUIDs across workers.
The backend serializes database requests with their own role and claims.
Offline workouts use browser-context network emulation. Account deletion and
feedback failures abort only their own context's API request, preserving the
server-error path while the browser reports online. The backend-wide outage
endpoint is removed so one scenario cannot disconnect another worker.
No scenarios are skipped or removed. CI records a trace on the existing first
retry rather than recording and discarding traces for every successful test.
First-failure screenshots and error context remain in the report; the retry's
trace is retained whether it passes or fails. Local runs keep failure traces
without retries. This follows Playwright's CI recommendation and removes
recording overhead from passing runs. The ten-minute Playwright deadline and
fifteen-minute job ceiling retain time for diagnostics if a run stalls.

PR #192 also exposed a test navigation race: clicking Save did not mean the
asynchronous write had finished before reload. Wait for the expected saved
bodyweight load, weight and reps before reloading. Keep the assertions for
reload, offline prefill, clearing added load and uploading in both units.

## ADR-0156 — Challenge results are fixed, acknowledged and kept on your profile

**Date:** 2026-10-25

The old challenge card buried “You won” below the scores and disappeared after
seven days. Milan missed a win and asked for a noticeable result, an explicit
dismissal, a permanent profile record and a popup on the next app visit.
This supersedes ADR-0110's finished-result lifetime and lack of history.

**A result gets a day to settle.** The competition still lasts 168 elapsed
hours from acceptance. For the next 24 hours the card says “Finalizing result”
and uploads of eligible workouts still count. At 192 hours the server score
is fixed. Later uploads, edits and deletions cannot change it. Pending,
declined, withdrawn and expired invitations never count as competitive losses.

**The cutoff does not depend on a scheduler or an app visit.** Private columns
on `friend_challenges` hold both participants' provisional scores. Triggers
refresh them on session, exercise, set and sharing changes only before the
cutoff, with challenge-row locks serializing updates. Acceptance initializes
the snapshot. After the cutoff reads return that saved score without reading
either person's workouts. Weight is stored in kilograms, with whole-kilogram
comparison and existing whole-percent improvement rounding determining one
outcome for both participants; display conversion cannot change the winner.
Improvement uses 672 elapsed hours before acceptance and a seven-day usual
of one quarter of that total, independent of either phone's timezone.

**A win has a gold trophy, headline and score.** Gold text uses accessible ink
in each theme rather than treating the decorative medal edge as body text.
Losses and draws use the same hierarchy with quieter styling. Finished cards
do not animate. “Got it” acknowledges only that participant's result, on the
server, across devices. Looking at a card or history is not acknowledgment.
Running challenges stay first, followed by outgoing invitations, finalizing
cards and unacknowledged finals. Failed acknowledgment leaves the card and a
retryable error in place.

**The popup is separate from dismissal.** Once signed in and onboarded, the
app checks on entry, focus, visibility and once a minute while online. It
defers the popup during a workout, workout recap, another dialog or an
achievement banner. A server-side atomic claim records popup delivery per
participant, so simultaneous devices cannot both announce it. A native modal
dialog traps focus, restores focus on close, permits Escape and offers a
brief result reveal, “View challenge” and “Later”. Multiple results, at most
20 per claim, can be stepped through. View challenge links to the leaderboard
and focuses the exact result card. The reveal respects reduced motion. A
claimed popup interrupted by app closure does not replay; its card still waits
for Got it. Later closes the claimed group without clearing any cards.

**Profile owns the record.** A Challenge record card below Achievements shows
wins, losses and draws. `/profile/challenges` provides dated final cards,
result filters and 20-row pagination, with filter/page state in the URL.
Totals span all finished challenges, not just the current page. An unavailable
result stays in All but contributes to none of the three totals. The history
is private, read live and never synced or published; offline training is
unchanged. Removing a friend retains finalized snapshots, cancels unfinished
challenges and grants no further access to their training. Account deletion
continues cascading through challenges. This is not a public trophy cabinet
or a new lifetime head-to-head ranking.

**Old results are recovered honestly.** The migration snapshots completed rows
from training still available and marks them “Recovered result”; original
final scores were never stored. Recovered challenges that ended more than a
week ago are already acknowledged and popup-delivered, avoiding an onboarding
flood. More recent results wait to be acknowledged. Rows already deleted by
friend or account removal cannot be recovered. Sharing unavailable at cutoff
makes a result unavailable; re-enabling it later cannot rewrite the record.

**Deployment:** apply `20261025130000_challenge_results.sql` before releasing
the web app. There is no PowerSync schema, publication or sync-rule change.
The existing challenge RPC remains callable; new clients decode missing result
fields conservatively and surface history errors with Retry. No production
migration is applied merely by opening the PR.

**Validation:** database tests cover uploaded score changes, late uploads,
frozen results, improvement, legacy metrics, access control, popup claims,
independent/idempotent acknowledgment, retained results, account cleanup and
pagination. View/decoder tests cover finalizing states, saved outcomes, unit
conversion and malformed replies. Browser tests cover the popup-to-card link,
reduced motion, multiple results, repeat visits and devices, acknowledgment
failure/retry, profile history, filters and offline history. Result layouts are
inspected on phones and desktop in both themes.

## ADR-0157 — Challenge record is a compact, static profile summary

**Date:** 2026-10-25

Milan asked to replace ADR-0156's clickable trophy panel and separate history
screen with just the lifetime record. Below Achievements, a smaller panel has
a quiet heading and one row: green “x Wins”, red “x Loses” (the requested copy),
and grey “x Draws”. It uses the existing success, readable destructive-text and
muted tokens, supports both themes and wraps if larger text requires it. There
is no icon, chevron, button or link in the panel. The old history URL redirects
to Profile; result cards no longer link to a history screen.

The existing authenticated `challenge_history` RPC still supplies overall
totals from the durable snapshots. The client decodes only its three counts;
it no longer renders a result list, filters or pagination. This keeps recorded
outcomes intact without another server API or schema change. The celebration
popup and explicit Got it dismissal remain as in ADR-0156.

Loading, a failed read or an offline first visit shows dashes rather than a
false zero record. Read counts remain visible during a failed refresh. Errors
are announced accessibly without exposing SQL or schema-cache messages in the
panel; the client retries on focus, reconnect, visibility and result changes,
plus every 30 seconds after a failure. No retry control makes the panel
interactive.

The screenshot also exposed a deployment gap: the linked database had not
received the challenge migration. Its original version collided with
`20261025120000_multiple_training_goals.sql`, something the PGlite harness had
not detected because it applies filenames rather than Supabase versions. The
unapplied challenge file is renamed to `20261025130000_challenge_results.sql`,
and schema tests now require unique migration versions. All pending migrations
must be reviewed and applied before the production record can return counts;
a UI fallback cannot reconstruct permanent results from the old API.

Validation covers non-interactive profile totals, a missing-function response
followed by automatic recovery, lifetime counts beyond the old 20-row page,
legacy URL redirection, phone/desktop rendering, both themes and unique
migration versions. Existing result-card and popup browser checks remain.

## ADR-0158 — Registration opens onboarding before Home

**Status:** accepted · **Date:** 2026-10-26 · **Amends:** ADR-0051

Registration asks for email and password only. Country remains an optional
welcome question, alongside the other personal details, rather than appearing
on both forms. Google sign-in and email-confirmation notices stay available.

The previous onboarding gate failed open while the profile was loading or had
not synced. That showed Home to a new account for several seconds before the
welcome questions replaced it. A missing profile now means the account is
unresolved: app routes mount only after a local profile has a non-null
`onboarded_at`. A known successful registration opens question one immediately,
using a user-scoped, in-memory marker from the auth response. The question's
module is prefetched when the registration form opens.

The name can be typed while sync delivers the server-created profile. Continue
and Enter wait for that row and the initial reads, because an UPDATE before
the row arrives silently changes nothing. No synthetic profile is inserted.
Other sessions with no local profile see a waiting screen with retry and sign
out; they are never treated as new accounts based on missing data. The router
is keyed by user so another identity cannot inherit its previous profile.

Cached profiles still open the app offline. Unfinished accounts keep their
current question across reload, or resume from saved answers when no question
is in the URL. Finishing still writes `onboarded_at` and lets the gate swap
routes without an additional redirect racing the profile re-read.

Validation holds sync back during registration and returning-user sign-in,
checks that Home never appears before Finish, exercises early Enter submission,
failed registration, reload/resumption, account switching and offline startup,
and captures the initial question and waiting screen at phone/desktop widths
in both themes. This change needs no database or sync-rule deployment.

---

## ADR-0159 — Skeletons reserve space and share a loading deadline

**Status:** accepted · **Date:** 2026-10-26 · **Amends:** ADR-0078, ADR-0120

Startup and the main app flows use lightweight skeletons: Home's month and
plan, Learn's body and muscle exercises, exercise browsing, Friends and its
sub-tabs, Profile's independent sections, and the workout's initial read.
Secondary screens keep their text fallback; Progress keeps its existing
skeleton. The native splash screen's timing is unchanged.

Every loading region reserves its shape immediately, but its shapes and
accessible loading announcement appear only after 250 ms. There is no minimum
visible time: ready content always wins. A scope above each route's Suspense
boundary supplies one start time to both its code fallback and data loaders,
so code arriving does not restart the delay. Scopes reset on pathname changes,
not search parameters, preserving search focus and selections. A newly selected
muscle has its own scope. Account startup uses neutral bars until the existing
auth/onboarding gate permits an actual destination.

The shared Skeleton primitive uses existing surface and radius tokens, with a
soft opacity pulse and no animation under reduced motion. Shapes are decorative
and noninteractive; each loading region is busy and has one screen-reader
status outside its busy subtree. Navigation and available controls stay usable.
No screen implementation, chart library or 3D viewer is imported by a fallback.
Repeated skeleton layout utilities keep the existing entry budget unchanged.

Body viewers reserve an empty stage while loading, without a placeholder
figure. This applies to Learn, profile body views, and their route fallbacks;
the delayed accessible loading announcement remains.

Local and remote reads retain content while refreshing. A successful null
local result is remembered by query key: an empty goal or body-metrics result
must not become unresolved again every time sync delivers rows. A different key
still loads when there is no previous content. Failed, empty and offline results
use their existing states rather than continuing to show skeletons. Query and
write APIs, the database, sync rules, and caching behavior are unchanged.

The browser's online hint is read again after its event listeners subscribe.
An offline event between a lazy screen's render and effect must not leave a
network-only section showing its loading placeholder indefinitely.

Browser coverage holds screen chunks and Friends requests independently to
exercise the shared deadline, checks fast reads and reduced motion, exercises
search and set saves, and captures loading layouts at phone/desktop widths in
both themes. Existing signup, account-switching, code-splitting and offline
scenarios remain part of the full regression run.

## ADR-0160 — Incline machine chest press joins the catalogue

**Status:** accepted · **Date:** 2026-10-26

`incline-machine-chest-press` is a separate beginner compound push with its own
`incline-chest-press-machine` station, keeping equipment availability and logged
loads distinct from the flat machine and free-weight incline presses. The upper
chest is primary; the sternal chest, front delts and triceps assist. Recommendations
use the existing incline profile. Six instruction steps, four cues, four common
mistakes and an 8–12 rep / 120-second starting point use the existing detail page.

The supplied editable model and renders live in
`C:/Users/milan/3d-models/incline-machine`. The shadowless icon is downscaled to
168px PNG. The hero drops partially transparent shadow pixels, trims with 50px
padding and becomes a 1200px-wide WebP at quality 82, following ADR-0083. Source
files remain unchanged outside the repository. The single equipment-art map
provides both surfaces through the existing offline precache. No demonstration
loop is supplied, so the page uses the written coaching fallback.

Catalogue checks cover the station, upper-chest mapping, aliases and recommendation
profile. Browser coverage checks both themes at 320, 393 and 1280px, offline detail
navigation, both artwork surfaces and a completed set synced with external weight.
Apply `20261026160000_incline_machine_chest_press.sql` before releasing the app.

## ADR-0161 — A short, optional tour shows where features live

**Status:** accepted · **Date:** 2026-10-28

Friends can complete workouts but ask where features are. Offer everyone a
dismissible Home card, after the existing welcome questions. Five stops point
at Start a workout, Progress/history and Browse exercises on Home, then open
Learn for the interactive body and Friends for connecting and challenges.
Routines are deliberately excluded pending a separate workout-start redesign.

Next and Back move between real screens without activating their controls.
A native modal makes the underlying screen inert, traps keyboard focus and
supports Escape. Skip and the fifth stop's Finish return to Home and focus its
main region. Each stop shows its count and one short explanation. The spotlight
scrolls into view, tracks layout changes and leaves the explanation usable on
short screens. No tour animation is required, including with reduced motion.

Starting or dismissing the invitation is remembered per account on this device,
using local storage and an in-memory fallback. This follows other local UI
preferences: a new device may offer the tour again. Interrupted tours never
automatically resume. Settings → App → Take app tour always permits replay.
No database migration, sync-rule change or workout write is needed. Previously
cached screens and tour chunks work offline; Friends still requires connectivity
for its ordinary actions.

Tour UI and its watcher load separately from the first screen. Small shared
route hooks still grow the entry, so its budget rises deliberately from 780,000
to 782,000 bytes (0.26%); the measured test build is about 780,300 bytes. This
retains the guard while avoiding a larger allowance for lazy tour code.

Validation covers all five stops at 320, 393 and 1280px in both themes, Back,
Skip, Escape, focus containment and return, account isolation, persistence,
interruption, offline replay and zero workout creation. Rendered screenshots
are inspected at phone and desktop sizes.

## ADR-0162 — The complete browser suite has a twelve-minute CI deadline

**Status:** accepted · **Date:** 2026-10-29 · **Amends:** ADR-0155

PR #201's 156-scenario run passed 147 scenarios before Playwright's global
ten-minute deadline interrupted the remaining nine. All six tour tests passed;
no scenario failed an assertion before cancellation. Setup completed normally.

Raise only the CI suite deadline to twelve minutes. Keep the fifteen-minute
workflow limit so setup and report upload retain time outside Playwright.
The two workers, per-test deadlines, retry policy and required check name stay
unchanged. Local runs continue without a global deadline. No tests are skipped
and a hung individual test still reaches its existing timeout.

Validate the full browser suite locally and confirm the updated PR check
completes on GitHub. This changes test orchestration, not application behavior.

## ADR-0163 — Starting a workout offers routines or a blank session

**Status:** accepted · **Date:** 2026-10-29 · **Amends:** ADR-0079, ADR-0129

Home's generic Start a workout and the empty logger open a native modal listing
saved routines, most recently performed first, with exercise counts and Start
buttons. Empty routines cannot start. Routines appear in full-width, horizontally
swipeable pages of at most three. More than three routines adds tappable page dots
with arrow, Home and End key navigation. Inactive pages are inert and hidden from
assistive technology; width changes preserve the current page, and reduced motion
disables animated page jumps. The routine area can still scroll vertically on short
screens, leaving the blank action and its checkbox visible below it. With no
routines, the dialog explains that a finished workout can be saved for next time.
Explicit routine starts, recommended
plans and continuing an active workout keep their existing paths.

“Do not show this again” belongs to Start a blank workout. Only a successful new
blank start saves it; choosing a routine, resuming an existing session, a failed
start or cancelling does not. Later generic starts go straight to blank workouts.
Settings → In the gym → Training → Show workout start options reverses the choice
and can also disable the chooser directly. It defaults on and is remembered per
account on this device with a local-storage key and an in-memory fallback. Another
device or reinstall offers the chooser again; this is a local UI preference.

A shared start controller guards repeated taps and checks for an active session
again immediately before creation. Routine starts reuse the existing prefill and
last-performed behavior. All reads and writes remain local and work offline.
The dialog and creation helper load on demand, within the existing entry budget.
Native modal focus containment, Escape/Cancel, restored focus, labelled controls,
light/dark tokens and reduced motion preserve keyboard and phone usability.

Validation covers preference defaults, account isolation, storage failures,
active-session races, failed starts, routine/blank starts, reload persistence,
settings, cancellation, offline operation and phone/desktop layouts in both
themes. Existing browser workout starts explicitly choose blank when appropriate.
No database migration, db push or PowerSync sync-rule deployment is required.


## ADR-0164 ? Graphite + Volt replaces the warm interface palette

**Status:** accepted ? **Date:** 2026-10-30 ? **Amends:** ADR-0008, ADR-0062, ADR-0120, ADR-0124, ADR-0133

Use the supplied Graphite + Volt values in the existing CSS-first theme system,
with matching TypeScript literals for non-DOM consumers. Dark graphite is the
primary reference; light mode uses deep green actions with white ink. Keep
Inter, spacing, radii, routes, carousel behavior and workout logic unchanged.

Reserve the accent for primary actions, selected controls, keyboard focus and
single-measure chart series. Home's Start tile leads; when a workout is open,
the Continue strip leads and the other tiles stay neutral. The plan card and
tour invitation use quieter actions. Ordinary cards, avatar, equipment icon
containers and dividers use neutral surfaces and borders. Remove card glows,
challenge embers and decorative artwork glows while retaining feedback motion,
achievement/category mappings, heatmap ordering, gold records and status colours.
The previous-period chart line is neutral and dashed, at full token opacity.

All supplied core values meet AAA primary text and AA supporting text on their
intended surfaces, including accent tints and action hover/pressed states; no
core colour adjustment is needed. The former palette's extra two-point gap
between secondary and muted contrast is a visual hierarchy assertion rather
than a WCAG threshold. Set its floor to 0.9 for this tighter hierarchy, preserving
all AA/AAA checks and strict ordering. Additional tests verify action foregrounds,
links, selected tints and focus colours in both themes. Use the existing danger
text ink for errors rather than the danger fill. The selected switch knob uses
the action foreground, giving it clear contrast with bright Volt in dark mode.

Anatomy has an independent Three.js selection material as well as CSS tokens;
both now use Volt. Keep its anatomical tissue colours and heat ramps unchanged,
and give the canvas a neutral stage. Preserve both `bg-demo` values exactly:
opaque demonstration videos and their transparent alternatives depend on them.

Browser chrome, manifest, native shell backgrounds and regenerated icon/splash
artwork follow the new palette. Fix asset-command quoting so the existing generator
also receives valid colour arguments on Windows. Test at 320, 393 and 1280px in
both themes with the fake backend, including logging, offline finish, recap,
selection/focus states and persisted theme switching. No database migration,
PowerSync deployment or production data access is needed.


### Dark accent refinement (2026-10-30)

The first Volt treatment felt too intense on dark surfaces. Soften only the dark
UI action states: accent `#d4f56a` to `#bbd477`, hover `#dff889` to `#c8df8b`,
and pressed `#bedc59` to `#a7bf64`. This lowers brightness and saturation while
retaining clear contrast for action ink, links, selected controls and focus.
Light-mode colours, specialised anatomy colours, launch artwork, semantic data
colours and exercise-demo media surfaces stay unchanged. Keep CSS/TypeScript
parity and the existing AA/AAA contrast guarantees.

### Soft graphite surfaces (2026-10-30)

The near-black dark theme felt too dark. Apply the approved Soft graphite
preview through the existing shared tokens: base `#202429`, surface `#2b3036`,
elevated `#363d44`, input and anatomy stage `#24292e`, subtle border `#454d56`,
strong border `#687582`, secondary text `#bac3cc`, muted text `#aab4be` and
accent tint `#303b27`. Keep the softened lime action states, typography,
layouts, light theme, anatomy materials, semantic data colours and both
exercise-demo backgrounds unchanged.

The existing red text `#f87171` falls below AA on the lighter elevated surface.
Use `#ff8585` for dark error and destructive text, preserving the danger fill
and all contrast thresholds. Primary text still clears AAA; supporting text,
links and interactive accent states still clear AA on their intended surfaces.

Match browser chrome, the web manifest, native shell backgrounds and regenerated
dark splash assets to the new base. Preserve every app icon and light splash.
Keep CSS/TypeScript colour parity and verify browser chrome against the shared
tokens. Extend the existing palette browser scenarios to capture the workout
start dialog, Progress and anatomy alongside Home, logging, offline recap and
persisted theme switching at 320, 393 and 1280px in both themes.
No database migration, db push or PowerSync sync-rule deployment is required.

## ADR-0165 — Exercise list thumbnails show each movement

**Status:** accepted · **Date:** 2026-10-31 · **Amends:** ADR-0083

Replace equipment-only list icons with Milan's individual exercise illustrations
from `Desktop/exercise-images`. All 87 catalogue exercises receive a transparent
320px WebP thumbnail, encoded from the selected source thumbnail at quality 90
with full alpha quality. Source-folder aliases and provenance are recorded in
`apps/web/src/assets/exercises/README.md`; the original collection is preserved.

`ExerciseIcon` reads these assets by database slug through `exercise-icon-art.ts`.
Browse and Add an exercise share that component, as do compact recap rows.
Keep existing sizing, category surfaces, decorative accessibility semantics and
contain fitting. Unknown slugs retain the dumbbell fallback. Equipment heroes
and demonstration media keep their existing assets and mapping; list artwork
can now evolve independently of the larger detail-page illustrations.

Vite fingerprints the thumbnails and the existing service worker precaches them
(about 1.2 MB total). Browser checks cover every active catalogue slug in both
lists, image decoding, an offline reload, and phone/desktop alignment in both
themes. Existing hero and offline workout checks still pass. No database
migration, `npx supabase db push` or PowerSync sync-rule deployment is required.

## ADR-0166 — Smith machine lifts and dumbbell shrugs join the catalogue

**Status:** accepted · **Date:** 2026-11-01

Add Smith Machine Bench Press, Smith Machine Squat, Smith Machine Shrug and
Dumbbell Shrug as four new exercises with independent load history. Reuse the
existing Smith machine equipment for all three Smith lifts; bench press also
requires a flat bench. Dumbbell shrug uses dumbbells. Curate coaching text,
muscle mappings, defaults, search aliases and recommendation profiles alongside
the migration. The catalogue now contains 91 exercises and 40 equipment entries.

Use Milan's matching finished 320px thumbnails from the Desktop exercise-images
collection, encoded with the same transparent WebP settings as ADR-0165.
The existing asset glob and service worker bundle and precache them for offline
Browse and workout pickers. No new demonstration loops or Smith equipment hero
assets are supplied; those keep their existing fallback behaviour.

Apply `20261101120000_smith_machine_and_dumbbell_shrugs.sql` with
`npx supabase db push` before releasing the app. No local schema or PowerSync
sync-rule change or deployment is required; existing catalogue streams carry
the new rows. Validate the migrated catalogue, equipment and primary muscles,
search aliases, recommendation audit and offline thumbnails.

## ADR-0167 — Incline Smith bench press is a separate exercise

**Status:** accepted · **Date:** 2026-11-01

Add `smith-machine-incline-bench-press` with independent history, coaching,
search aliases, defaults and the existing incline recommendation profile.
Use the Smith machine as the primary station and the incline bench as an
accessory, with clavicular pectorals as the primary muscle. Keep the flat Smith
press and other incline presses as their own entries. The catalogue has 92
exercises and 40 equipment entries.

Bundle Milan's matching finished 320px thumbnail from
`Desktop/exercise-images/smith-machine-incline-bench-press` with the existing
transparent WebP settings and offline precache. Equipment heroes and demo
media retain their existing fallback behaviour.

Apply `20261101130000_smith_machine_incline_bench_press.sql` with
`npx supabase db push` before the app release. No local schema change or
PowerSync sync-rule deployment is required. Validate catalogue integrity,
equipment, upper-chest emphasis, aliases, recommendations and offline artwork.

## ADR-0168 — Give the 172-scenario browser suite fifteen minutes

**Status:** accepted · **Date:** 2026-11-01 · **Amends:** ADR-0162

PR #213's browser run 336 passed 171 scenarios, including both exercise-icon
checks, before the twelve-minute suite deadline interrupted its last data-export
scenario. No assertion failed before cancellation. The full suite has grown
from ADR-0162's 156 scenarios to 172, and the existing screenshot and trace
optimizations already apply.

Allow fifteen minutes for the CI suite and twenty minutes for the job, leaving
room for container/dependency setup and report upload. Keep the two workers,
single required browser check, per-test timeouts, retry policy and complete
coverage. Local runs remain without a global deadline. Validate the full suite
locally and confirm the updated PR check finishes on GitHub. This changes only
test orchestration; no database or PowerSync deployment is needed.


## ADR-0169 — History opens workout details with a two-hour correction window

**Status:** accepted · **Date:** 2026-11-03 · **Amends:** ADR-0146, ADR-0148

Calendar's Open the workout, recent workouts and exercise trends open a dedicated
`/progress/session/:sessionId/details` log. It shows every exercise, set, weight,
rep count and cardio bout immediately, using SessionBody and the existing theme
tokens. Timed sets label seconds. The four-card finish recap keeps its own route
and is linked from the details. Routine saving and deletion remain available.

Edit workout opens the existing logger for that explicit session id. For two
hours from ended_at, users can correct sets and add or remove exercises, including
supersets, cardio and timed exercises. The exact two-hour boundary is closed.
The UI refreshes its eligibility on time ticks and app resume. Every repository
mutation also checks the deadline, including picker additions, deletes and undo.
Historical/backdated workouts use their recorded ended_at and are read-only once
that historical window has passed. Whole-workout deletion remains available.

Corrections never reopen a workout, move ended_at, restart live/rest clocks,
change an active workout's target, or overwrite today's profile/body metrics.
Existing completed-set timestamps are retained; newly completed forgotten sets
are stamped at the saved workout end. Derived records, totals and rewards read
the corrected rows; editing does not trigger a live PR celebration. Picker URLs
carry the edited session id across search/filter changes and back navigation.
Writes stay in the local repositories and upload through the existing offline
queue. No schema, migration or PowerSync rule change is required.

The shared repository guards add about 2 KB to the entry bundle, crossing the
782,000-byte ceiling by 68 bytes in the fake-backend build. Raise the ceiling to
784,000 deliberately for these checks; no UI or dependency moves into startup.
Validation covers repository mutation guards, exact cutoff, timestamps, active
session isolation, offline correction/reload/upload and phone/desktop layouts
in both themes, alongside the existing recap, cardio and routine flows.

## ADR-0170 — Friends can share an expiring live workout status

**Status:** accepted · **Date:** 2026-11-05

Friends shows a quiet, accent-coloured **Working out** label beside the name
and level. It wraps beneath them when space is tight. Its slow opacity pulse
stays legible, with a very dim border halo over a 5.6-second cycle. Both pulses
are disabled for reduced motion. **Share my workout status**
in the Friends sub-tab controls whether friends can see yours, independently
of the existing training-sharing setting; it defaults on and requires a
connection to change. Turning either sharing setting off hides the status.

An open session alone can be abandoned indefinitely. A recent completed set
alone excludes long rests and cardio. Instead, the app reports its local open
live session immediately on start/change/finish and renews a five-minute lease
every four minutes while visible and online. Background or disconnected apps
eventually disappear; someone training with their phone locked for over five
minutes may therefore stop appearing until they return. Past-workout logging
and editing a completed workout never count. No workout must upload before
status works, and a status failure never blocks local workout logging.

The lease and preference live on the unsynced `friend_profiles` row. Dedicated
RPCs restrict writes to the authenticated caller and reads to accepted friends
who share both training and workout status. Only a user id and lease expiry
are returned: no live title, exercises or sets. Finish clears only a matching
session id, so finishing an older workout cannot clear a newer session's
status. A device without a live workout does not clear another device's lease.
Reports are serialized, scoped to the signed-in account and retried on the next
foreground/network event or heartbeat. Separate simultaneous workouts share
the most recently reported lease, like the app's single active-workout model.

The visible Friends list polls the small presence RPC every thirty seconds,
refreshes on foreground and tab entry, and expires received leases locally
even if later requests fail. Polling does not reload training history. Other
Friends features remain available if this optional endpoint fails.

Deploy `20261105120000_workout_presence.sql` with `npx supabase db push` before
the app release. No PowerSync schema, publication or sync-rule change is needed.
Validation covers lease expiry, privacy, accepted-friend access, anonymous
access, cross-session clearing, two-phone start/finish/privacy transitions,
failed preference saves, both themes, phone/desktop layouts and reduced motion.

## ADR-0171 — Thirty-eight movements expand the exercise catalogue

**Status:** accepted · **Date:** 2026-11-07

Add all requested movements as 38 independently logged exercises, including
separate EZ-bar and dumbbell spider curls. The catalogue contains 130 exercises
and 47 equipment entries. Add four dedicated machines (lateral raise, shrug,
triceps extension and seated dip), an ab wheel, squat box and strongman log.
Required benches, racks and boxes remain accessory links so equipment filters
respect the complete setup. Bodyweight is the primary station for bench dips,
elevated push-ups and the unweighted neck curl; the ab wheel is bodyweight
category equipment because it does not supply external resistance.

Each exercise has searchable aliases, instructions, cues, common mistakes,
relative muscle recruitment, rep/rest defaults and a reviewed recommendation
profile. Coaching matches the supplied variations: kipping straight-bar muscle-up,
standing Arnold press, EZ-bar strict curl, bilateral palms-up dumbbell wrist curl, unweighted neck curl,
barbell calf raise on a plate and bodyweight Russian twists. Alternating core
movements count each side/leg movement as a rep; unilateral lifts log reps per
side. Skill-dependent muscle-ups, clean and jerks, log presses, JM presses and
pistol squats receive logged-work credit but are not ordinary accessory
recommendations. Neck work remains a deliberate selection, and the anatomy
model's existing non-selectable neck mesh is unchanged.

Import Milan's 38 matching finished transparent 320px thumbnails from
`Desktop/exercise-images` at WebP quality 90, alpha quality 100 and effort 6,
without cropping or recolouring. Source originals remain untouched. Record the
calf-raise folder alias in the asset README. Existing equipment renders supply
heroes where appropriate; new stations retain the standard text header.
No new demonstration animation is supplied. The existing shared list component,
detail route, favourites, history and service-worker precache handle the additions.

The more technical coaching was cross-checked with the inventor's
[JM press tutorial](https://elitefts.com/blogs/training/how-to-perform-the-jm-press-a-step-by-step-guide-from-the-inventor),
[Catalyst Athletics' clean and jerk reference](https://catalystathletics-org.catalystathletics.com/exercise/76/Clean-Jerk/)
and the [strongman log equipment specification](https://www.sorinex.com/products/7-log-training-bar).

Apply `20261107120000_expand_exercise_catalogue.sql` and
`20261107130000_align_arnold_press_artwork.sql` with `npx supabase db push`
before releasing the app. The latter corrects the initially seated Arnold
coaching and removes its bench requirement to match the standing illustration;
the first migration had already been applied during validation.
Existing catalogue streams
already sync all four affected tables; no local schema or PowerSync sync-rule
change or dashboard deployment is required. Validate every new station and
primary target, accessory/load behavior, ID preservation on migration replay,
recommendation coverage, all catalogue thumbnails offline, every detail page,
favourites, logging/upload and phone/desktop layouts in both themes.


## ADR-0172 — Exercise details become a movement field guide

**Status:** accepted · **Date:** 2026-11-07 · **Amends:** ADR-0083, ADR-0102

Use the user-approved [Direction 02 concept](docs/design/exercise-details.md)
for exercise details in both themes: bold italic title, individual movement
illustration on an angled green stage, training defaults immediately below, a
compact personal strength section, prominent coaching cues, region-colored
muscles, instructions, mistakes and equipment. Existing catalogue text, strength
estimates, favourite persistence, timed holds and cardio behavior remain.

Export all 130 selected source illustrations as transparent 960px WebPs, with
source hashes and export dimensions recorded alongside them. Preserve original
art and the precached 320px thumbnails. Emit larger copies under
`assets/exercise-heroes/`, exclude that folder from precaching, and runtime-cache
visited artwork. A failed high-resolution load falls back to the precached
thumbnail, including a first offline visit. An illustration failure must never
hide coaching.

Reuse the anatomy model in two non-interactive front/back views, rendering on
demand and loading only as the section approaches. Add optional per-muscle color
and resting-color overrides to the viewer; existing callers retain their colors.
All individual muscle rows, qualitative roles and relative recruitment bars
remain, with no invented percentages. Missing WebGL leaves the textual list.

Demonstrations retain lazy loading, theme-aware formats, reduced-motion posters
and silent failure. A pause/play control lets the user stop repeated movement.
No global theme, database migration, catalogue update or PowerSync rule change.
No `npx supabase db push` or PowerSync deployment is required.

**Refinement (2026-11-08):** Exercise muscle previews and their recruitment
bars now use the same `heatColour` ramp as Learn's "What I have trained" view.
Here the input is the exercise's recruitment weight: stronger involvement is
redder, independent of personal workout history. The Favourite toggle has a
visible label directly below the title. The cue card's green accent is its
left border, joined to the tinted background around both left corners.

## ADR-0173 — Learn pairs a full-width live body with illustrated exercises below

**Status:** accepted · **Date:** 2026-11-08 · **Amends:** ADR-0128, ADR-0164

Adapt the Learn mockup to the existing Soft graphite and green tokens in both
themes, with the user's full-width refinement. Use bold italic headings,
an angled green stage and open rows with the existing cached illustrations.
Keep Compound, Isolation, Also worked, favourite ordering and Latin names.
Worth adding uses the same illustrated rows, linking to exercise details via
slugs read from the local catalogue; its training calculations stay unchanged.

One interactive AnatomyViewer fills the content width, with a larger initial
body view. Tapping selects muscles, dragging rotates, and zoom still works.
The selected muscle's exercise list appears below the model; Worth adding
appears there in the heatmap view. The document scrolls naturally, without
a nested results pane or custom Home/End scrolling. A native muscle picker
provides a keyboard alternative to tapping. Changing view clears the muscle
selection so the heatmap's suggestions lead; the viewer stays mounted.

AnatomyViewer accepts an optional null background for a transparent canvas over
the CSS stage. Existing consumers retain their opaque backgrounds and controls.
The decorative stage ignores pointer events. Keep lazy loading, offline model
and thumbnail caching, heat colours, navigation and the tour's body anchor.

Browser checks cover both themes at 320, 393 and 1280px, direct model tapping,
rotation without remounting, full-width placement, touch page scrolling,
long names, recommendation links and offline reload/navigation. No database migration,
`npx supabase db push` or PowerSync rule deployment is required.

The viewer renders on demand: controls request frames during rotation and
damping, and muscle recolours explicitly invalidate. Idle models stop drawing.
Advice tests wait for five local workouts before expecting recommendations.

## ADR-0174 — Twenty-one cable-to-Viking exercises join the catalogue

**Status:** accepted · **Date:** 2026-11-09

Add all 21 requested movements as separate exercise identities with aliases,
ordered instructions, cues, mistakes, relative muscle recruitment and rep/rest
defaults. The catalogue now has 151 exercises and 48 equipment entries, including
a dedicated Viking press machine. Retain required benches and the incline press
rack as accessory links. Unilateral work logs reps per side. Burpees use a
plank-and-jump cycle without an added push-up; jumping jacks count a complete
open-and-close cycle. Both remain rep-based conditioning movements under the
existing logging contract, without machine-cardio calorie estimates.

Coaching follows the supplied artwork: ankle-cuff glute kickback, rope hammer
curl, close neutral dumbbell press, close overhand incline barbell press,
V-handle pulldown, freestanding strict handstand push-ups, pronated unassisted
one-arm pull-ups, wide-foot one-arm push-ups, bodyweight sissy/sumo squats and
strict paired-lever Viking press. Advanced balance/skill movements and
conditioning earn logged-work credit without ordinary accessory suggestions.
Other additions receive reviewed training profiles. Overhead squat guidance was
cross-checked with [Catalyst Athletics](https://catalystathletics.com/exercise/79/Overhead-Squat/).

Import the 21 selected finals and thumbnails from
`Desktop/exercise-images/CABLE_TO_VIKING_BATCH_2026-11-08_v3_manifest.json`,
verifying source hashes. Preserve the source collection. Use the existing
320px thumbnail and 960px maximum hero WebP settings, aspect ratio and alpha.
No new demonstration loops are supplied. Existing detail routes, favourites,
history, illustration fallbacks and offline caches handle the new slugs.

Apply `20261109120000_cable_to_viking_exercises.sql` with
`npx supabase db push` before the app release. No schema or PowerSync rule
change or dashboard deployment is required; existing catalogue streams sync
all four affected tables. Validate catalogue integrity, load/accessory behavior,
identity preservation on replay, recommendations, all thumbnails offline,
all new detail pages, logging/upload and phone/desktop layouts in both themes.

## ADR-0175 — Give the 190-scenario browser suite eighteen minutes

**Status:** accepted · **Date:** 2026-11-09 · **Amends:** ADR-0168

PR #222's browser run 360 passed 180 scenarios, failed an outdated search-count
assertion on both attempts, and left nine scenarios unfinished at the
fifteen-minute suite deadline. Update the search expectation for the new
close-grip incline press. The complete suite has also grown from 172 to 190
scenarios since ADR-0168; allow eighteen minutes for CI while retaining the
twenty-minute workflow ceiling, which includes setup and diagnostic upload.
Keep two workers, every scenario, per-test timeouts, retries and report capture.
Local runs keep no global deadline. Validate the full suite locally and confirm
the replacement GitHub browser check. No database or PowerSync deployment is
needed for these test-only changes.

## ADR-0176 — A workout level gain gets a full-screen moment after Continue

**Status:** accepted · **Date:** 2026-11-10 · **Amends:** ADR-0149, ADR-0150

A freshly finished recap uses Continue for its exit action. When the saved
recap rewards cross a level boundary, Continue opens a full-screen native modal
with the new level and the previous-to-current level change. An athletic
scoreboard treatment centers oversized italic numerals: a single vertical reel
moves the old level upward and brings the new level in from below. A small,
single confetti burst sits behind the number. An XP bar fills from the previous
level's real progress to its threshold, triggering the vertical reel, then
resets and fills to the new level's remaining XP. Both progress values come from
the existing chronological reward ledger, including its caps and bonuses.
The bar settles within 1.7 seconds and the confetti ends within two seconds.
Assistive technology reads the final XP progress; reduced motion shows it still.
Keep the headline compact, existing theme tokens and shared
button. Normal motion returns to the finish flow's original destination after
3.4 seconds; Let’s go and Escape can dismiss immediately. Reduced motion shows
the final still state and waits for dismissal. The native dialog traps focus
and makes the recap inert; safe-area padding and scrolling support small screens.

Read rewards from the existing local recap calculation; this adds no XP award,
network dependency or persistence write. Consume the router's fresh-finish state
when Continue starts the celebration, so reloading or reopening a historical
recap cannot replay it. History keeps Done. A non-leveling workout leaves the
recap immediately. Backdated finishes retain their calendar destination and
edits continue to open the full log without a new celebration.

Browser checks cover a real offline finish, deferred presentation, automatic
completion, manual dismissal, reload/history suppression, no-level exits,
reduced motion and phone/desktop layouts in both themes. No database migration,
`npx supabase db push` or PowerSync sync-rule deployment is required.

## ADR-0177 — Workout pickers put personal frequency ahead of suggestions

**Status:** accepted · **Date:** 2026-11-15 · **Amends:** ADR-0108, ADR-0146

Add an exercise in a workout, including supersets and completed-workout
corrections, orders eligible exercises by the user's usage over the last 90
days. One finished workout with a completed non-warm-up set or cardio bout
counts once per exercise, regardless of sets or repeated exercise slots.
Open workouts and unticked work never count. Timed and bodyweight exercises
count like other movements. Windowing uses the workout's performance date,
started_at, from 90 days ago inclusive to now exclusive, including backdated
training rather than its insertion date.

Search keeps the existing exact, prefix, word-prefix, substring and fuzzy
tiers first. Within a tier, or without a query, usage descends, favourites
break count ties, and the existing catalogue order breaks remaining ties.
Filters still decide eligibility before ordering. With no qualifying history,
favourites and catalogue order remain. Browse, Learn and routine editing keep
their existing ordering. Recommendation eligibility and opt-out remain intact;
Recommended labels no longer promote rows ahead of personal frequency.

An unsearched picker with history says “Most used first · Last 90 days”; a
search says “Best matches first”. Compact rows gain no counts or controls.
The local history repository aggregates distinct workout IDs in one owner-scoped
read across strength, timed and cardio work, independently of filter changes.
Initial rendering waits for that read, and existing local-write and sync
invalidation refresh it. No counters or separate persistence are introduced,
so offline finishes, corrections and deletion update usage from the log.

The small SQL method lives in the shared repository bundle. Allow 1 KB more
in the entry budget (784,000 to 785,000 bytes) for this query; the picker and
ordering helper remain lazy, with no new dependency.

Validation covers repository counts, dates, ownership, cardio, warm-ups and
corrections; pure ordering tests cover search tiers, frequency and favourites.
Browser checks cover synced and offline history, reload, account switching,
filters, supersets, retained recommendation labels and phone/desktop layouts in
both themes. No database migration, `npx supabase db push` or PowerSync sync-rule
deployment is required.

## ADR-0178 — Workouts say which gym they were at

**Status:** accepted · **Date:** 2026-11-20

Somebody with two gym memberships logs the same machine at both, and the two
machines do not weigh the same: 90 kg on one pulldown is harder than 100 kg on
the other. Before any number can compare a machine lift within one gym, a
workout has to say where it happened. This decision records the place; the
comparison is ADR-0179.

A `gyms` table holds each lifter's gyms: a name of 1 to 40 characters, a
fractional `order_key`, and `archived_at`. `workout_sessions.gym_id` points at
one, through a composite key with `user_id` like every other child row
(ADR-0021). Its `on delete set null (gym_id)` names the column, because a bare
`set null` would null the shared, non-nullable `user_id` too. The app archives
and never deletes, so a workout done somewhere the lifter no longer goes keeps
its gym's name. `profiles.multiple_gyms` is the switch, off by default: one gym
is the common case, and nobody with one is asked anything.

Settings → In the gym → Gyms switches it on. The first time, it asks for the
gym trained at so far, and every workout already logged is tagged with it on
the device (`GymRepository.tagUntaggedSessions`). The history somebody already
has therefore keeps counting at the gym it came from, and the next gym starts
fresh. Switching on again later tags anything logged while it was off with the
last gym used. Gyms can be added, renamed and removed (archived) there.

A workout is at the last gym used. `SessionRepository.start` decides that when
no gym is passed, so every way of starting one gets it: routines, today's plan,
a friend's routine, Home quick access and a past workout from the calendar.
With two or more gyms, the start dialog shows them as chips with the last one
already chosen, so a lifter at their usual gym starts in the same tap as
before. The workout's header shows the gym under the timer; tapping it opens a
bottom sheet to change it, under the same two-hour correction window as every
other edit. Recent workouts, the calendar and a workout's details name the gym.

Only the repository, the session's gym and a pin icon reach the entry chunk.
The settings panel, the start-dialog chips and the switcher sheet load with
their routes. ADR-0179 records the entry budget for this and the comparisons.

Validation covers the repository (order, archive, rename, last used, tagging,
the usual-gym default), the Postgres constraints (the column-list `set null`, a
blank name, a workout at somebody else's gym), account deletion and export, and
an end-to-end run: naming the first gym tags a past workout on the server, the
start dialog preselects and changes the gym, and the header switches it, while
somebody with one gym is never asked. Checked at phone and desktop widths in
both themes.

Rollout: apply the migration (`20261120120000_gyms.sql`) with
`npx supabase db push`, deploy the regenerated `powersync/sync-rules.yaml`
(the `gyms` table, `workout_sessions.gym_id`, `profiles.multiple_gyms`), then
release the app.

## ADR-0179 — A machine is compared with itself at the same gym

**Status:** accepted · **Date:** 2026-11-20 · **Amends:** ADR-0072, ADR-0132

The same machine at two gyms does not weigh the same. Somebody who presses
100 kg for eight at one gym and manages 90 kg for six at the other has not
regressed, and has not set a record either. For somebody who trains at more
than one gym (ADR-0178), a lift whose primary equipment is a `machine` or a
`cable` stack is compared only with itself at the same gym. A barbell, a
dumbbell, bodyweight, bands and everything else weigh the same anywhere and
keep one history. The Smith machine is a machine and is scoped; that is right,
since Smith bars are counterbalanced differently.

The rule is decided once, in SQL (`gym-scope.ts`): a set's `gymScope` is its
workout's gym when the owner has `multiple_gyms` on and the exercise's primary
equipment is a machine or cable, and null otherwise. `@g7m/core` groups by
`liftKey` — the exercise id, plus the gym when there is a scope — wherever it
used to group by exercise. With no scope the key is the exercise id, so
nothing changes for anybody with one gym, or with the switch off.

Scoped: the logger's "Last:" hint and prefill (`lastPerformance` reads the
open workout's gym), its record badges, the workout recap's "last time" and
records, Home's records this month (labelled with the gym), XP for records and
the record-count achievements, the training review's climbing and stalled
lifts, today's plan's suggested loads (from the gym the next workout starts
at, the last one used), the exercise trend (gym chips, most recent first), the
exercise page's estimate, and the one-line-per-exercise views — sparklines,
the recap chart and Profile's best lifts — which show the gym each machine was
last done at.

Global on purpose: volume, tonnage, sets and workouts, the muscle heat map,
exercise usage, the leaderboard, challenges and everything friends see. Those
are about how much work was done, not how one stack compares with another, and
splitting them would hide half of somebody's training.

The first time a machine is done at a gym it is a baseline, not a record, as
any first time already was. Its weight is left empty rather than prefilled
with the other gym's machine, under a hint: "First time on this machine here.
Last time at Iron Works: 90 kg × 8." Changing the workout's gym refills the
machine and cable sets not done yet from the new gym's history, and empties
the weight where there is none; ticked sets never change. History logged
before the switch was turned on is all tagged with one gym, so XP and
achievements do not move retroactively.

The scope SQL, lift keys and the read-only last-used-gym lookup are shared by
the repositories in the entry chunk, so the entry budget goes from 785,000 to
794,000 bytes for ADR-0178 and this together. The gym filter, the hint and the
switcher remain in lazy routes.

Validation: core tests for the two-gym chest press (no regression or record on
the first visit, a record once the second gym's own best is beaten, the first
gym untouched, one gym unchanged) and monthly records; repository tests for
scoped history, prefill, the hint, the refill and the planner; an end-to-end
run where the pulldown at a new gym shows the other gym's hint and no "Last:",
and switching gym brings back its own prefill.

Rollout: no further migration or sync rules beyond ADR-0178's.

## ADR-0180 — Browser tests run in three shards

**Status:** accepted · **Date:** 2026-11-20 · **Amends:** ADR-0067, ADR-0175

The End-to-end workflow ran every browser test, close to 200 of them, in one
job on one runner. For weeks its red runs were that job reaching Playwright's
global deadline with the last six to eleven tests not yet run, reported as
"Test ended" or "Test was interrupted". It was never a failing assertion. The
files last in the alphabet, `workout-upgrade` and `workout`, were the ones cut
off most often, so they looked flaky. Each time, the deadline was raised: 12
minutes, then 15, then 18 against a 20-minute job limit. The run that passed
on 2026-11-20 took 16 minutes 40 seconds.

The workflow now runs three shards in parallel (`--shard=n/3`). Each builds
the app, starts its own fake backend, and runs about a third of the files,
which takes a third of the time. A shard keeps the existing two workers, one
retry, per-test limits and deadline, so a slow runner now has room rather than
a cliff. A small job named "Browser tests (Playwright)", the check's
existing name, passes only when every shard does. Each shard uploads its own
report as `playwright-report-<n>`.

When the suite outgrows this, add a shard; do not raise the deadline.

Validation: the three shards list 67, 68 and 63 tests. A CI run shows each
shard's duration and the combined check. No database migration,
`npx supabase db push` or PowerSync sync-rule deployment is required.

## ADR-0181 — The app speaks six languages, exercise catalogue included

**Status:** accepted · **Date:** 2026-11-21

Somebody who reads no English should be able to use the whole app: the
screens, the coach's explanations, the badges, and every exercise's name,
instructions, cues and common mistakes. The first batch is English, German,
Spanish (Spain), French, Brazilian Portuguese and Italian. They all read left
to right in the Latin alphabet, so no screen is mirrored and no font is added.
Right-to-left and CJK languages wait for demand.

**Where the words live.** A new package, `@g7m/i18n`, holds every sentence.
English (`messages/en`) is the source, and its type `Messages` is what every
other language must match, so a missing or misspelled key does not compile.
Words that depend on numbers or grammar are functions (`sets(3)`,
`removeTitle(name)`), so each language handles plurals, gender and word order
itself instead of being forced into English sentence order. `t()` returns the
active language's words. It is module state, not a React context, because
`@g7m/core`, `@g7m/db` and plain view-model files need the words too and
cannot reach a context. Label maps that core exports as constants go through
`live()`, so they keep their shape and still follow the active language.

**The catalogue.** Exercises, muscles, muscle groups and equipment stay
English in Postgres. Their translations ship with the app as
`catalogue/<lang>`, keyed by slug, and the repositories lay them over each row
as they read it (`toExercise`, `toMuscle`, `toGroup`, `toEquipment` and the
few queries that read a name directly). Syncing six copies of every
instruction to every phone would make each phone carry five languages it
never reads, and the words belong to the app release that shows them. Search
matches the translated name and aliases, the English name and aliases, and
ignores accents, so "bankdrucken" finds Bankdrücken and "bench" still finds it.
`catalogue-translations.test.ts` fails if an exercise added in a migration
lacks any language, or if a translation names a slug that does not exist.
Every new exercise therefore needs all five translations in the same PR.

**Choosing.** On first launch the app follows the phone's preferred languages
and takes the first one it speaks, so `de-AT` and `pt-PT` find German and
Portuguese and anything else falls back to English. Onboarding opens with a
language step, and Settings and the sign-in screen have a picker. A choice is
saved on the device (so the app opens in it before sign-in) and in
`profiles.language`, so it follows the account to other devices. Null means
"follow the phone". Switching re-mounts everything under the auth gate. Each
non-English language is its own lazily loaded chunk, precached like every
other chunk, so it works offline.

**Numbers and dates** format with the language's `Intl` tag (`en-GB`,
`de-DE`, `es-ES`, `fr-FR`, `pt-BR`, `it-IT`). Day and month names come from
the messages rather than `Intl`, so they never mix the phone's language into
an app set to another one. The home greeting still follows the country
(ADR-0123). Without a country it greets in the app's language.

The translations were written for this change and have not been checked by
native speakers. Treat corrections from native speakers as ordinary copy fixes.

Rollout: apply `20261121120000_profile_language.sql` with `npx supabase db
push`, then deploy `powersync/sync-rules.yaml` (it now syncs
`profiles.language`), then release the app.

---

## ADR-0182 — A set holds numbers a gym can produce, and a slipped digit is asked about

**Status:** accepted · **Date:** 2026-11-22

An audit before the Android release found three ways a set's numbers went
wrong, all from ordinary typing:

- **A slipped zero became a record.** 1000 kg on a bench whose best was 100 was
  ticked without a word. It became a personal record, unlocked four
  achievements, earned a level's worth of XP and put the lifter first on every
  friend's leaderboard by millions of kilograms. All of those read straight
  from `session_sets`, so one typo reached everyone.
- **A set of nothing counted.** 0 reps could be ticked. It counted as a working
  set in the recap and the muscle map, and the next set was prefilled with
  0 reps.
- **The phone stored what the server refused.** `weight_kg` is
  `numeric(6, 2)`. 10000 kg was saved on the phone, refused on upload with
  `22003` (classed as permanent and discarded, as it should be), and then the
  server's older value synced back over what was typed. A red "did not reach
  the server" banner stayed until the app restarted.

**Hard limits, the same on both sides.** `MAX_SET_WEIGHT_KG = 1000` and
`MAX_SET_REPS = 3600` (`packages/core/src/set-sanity.ts`). A thousand
kilograms is past any loaded leg press in a commercial gym, and 3600 covers an
hour of a timed hold, since `reps` carries seconds for those. The steppers stop
there, every write in `SessionRepository` clamps there, and migration
`20261122120000_plausible_set_values.sql` adds matching CHECKs to
`session_sets`. They must stay equal: a server stricter than the phone is
exactly the refused-upload failure above, and `schema.test.ts` fails if they
drift. The CHECKs are `not valid`, so stored rows are left alone and the push
cannot fail on one. The phone's clamp rewrites an old out-of-range value the
next time that set is edited.

**A typo is a question, not a limit.** Ticking a set, or saving a set already
ticked, asks "Is that right?" when the weight is more than 1.5× the lift's
heaviest and at least 20 kg over it, or 500 kg or more with no history, or
more than 100 reps (timed holds excepted). The heaviest counts finished
sessions and today's ticked sets, so a jump confirmed once is not asked about
again on the next set. "Log it" keeps exactly what was typed; "Fix it" leaves
the set open. Assisted and plain bodyweight sets are never weighed against a
best: more assistance is the lift getting easier, never a record. Rejected:
refusing such numbers outright, because a real 60% jump happens, and the
lifter, not the app, knows which it was. Also rejected: a server-side filter
on the leaderboard, which would hide a confirmed number from friends while the
lifter's own screens showed it.

**Zero cannot be ticked.** The tick says "Enter at least 1 rep to tick this
set" (or second, for a hold) instead, and the line goes as soon as there is
one. Saving an unticked set is a draft and is not checked.

`ConfirmDialog` gained a non-destructive tone, because a red "Log it" made the
lifter's own set look like the mistake. Its Cancel, which was hard-coded
English, now comes from the active language.

Rollout: apply `20261122120000_plausible_set_values.sql` with
`npx supabase db push`, then release the app. No sync-rules change.

## ADR-0183 — The app behaves like an Android app on a budget Android phone

**Status:** accepted · **Date:** 2026-11-23

The pre-Android audit drove the production build at 393×851 with the CPU
slowed six times, which is roughly a budget Android. Six things that were fine
on a laptop were wrong on the phone, or did nothing where the lifter plainly
asked for something.

**The search box shows what was typed.** `ExerciseLibraryScreen` read the box's
value back from the URL, which the router writes in a transition. On the slow
phone each key arrived while the last was still being undone, and "bench
press" became "bnhpress". The box now has its own state; the URL, and the list
read from it, follow a moment later. Every filter write goes through `update`,
which sets both, so "Clear filters" still empties the box.
`e2e/tests/android-ux.spec.ts` types at 150 ms a key under 6× throttling, and
fails on the old code.

**Back closes the dialog on top, and leaves a workout for Home.** Android's back
gesture went past an open dialog or sheet, and did nothing at all on the
workout screen. Now (`backAction` in `shell-rules.ts`): an open
`dialog[open]` or `[aria-modal="true"]` is dismissed first; on `/workout` the
app goes Home with the workout still running (Milan's call over "do nothing"
and "ask first"); elsewhere history, then minimise, as before. The dialog is
dismissed the way Escape dismisses it, a `cancel` event for a native
`<dialog>` and an Escape keydown otherwise (`lib/native/layers.ts`), because
every dialog already handles Escape for keyboards. Rejected: a registry every
dialog joins, which is a second list to keep in step with the first. Home is
reached with `location.replace('#/')`, so back from Home does not walk
straight back into the workout. Checked in the built app: the start dialog
and the weigh-in sheet close, and the replace keeps history at its length.

**Storage is not reported as at risk inside the app.** Android's WebView answers
`persist()` with `false`, since it has no prompt to ask with, and Settings
showed "Persistent: Refused… may clear your offline data". The app's WebView
data is app-private storage, which the system clears on uninstall or "Clear
data" and not otherwise, so a native build reports `granted`. A browser still
reports exactly what it was told. Not yet seen on a device.

**Home does not move under the thumb.** At first paint on the slow phone,
Quick access moved down three times: 192 px when the tour invitation's chunk
arrived above it, 67 px when the month cards replaced a skeleton shorter than
they are (and missing their dots row), and 26 px when the profile's name added
the greeting's second line. The Start tile ended up under the tab bar, and the
first tap missed. The invitation now sits below Quick access, the skeleton and
the card frame share `min-h-[21.25rem]` with a 24 px row for the dots, and
the greeting keeps two lines' height while the profile is read. Measured
after: Quick access at the same place from first paint, with the Start tile
clear of the tab bar.

**Picking an exercise with no workout running starts one.** The picker,
reached by Back after Finish or with a workout closed as abandoned, ignored
the tap. It now starts a blank workout (the same `startWorkout` Home uses, at
the usual gym, without the chooser, because the lifter has already chosen
what to do) and adds the exercise. A past workout being edited that has since
been deleted says "That record no longer exists." instead.

**Finish with nothing ticked discards.** An untouched workout was saved as an
empty session: hidden by the calendar, but synced and kept. With no set
ticked, warm-ups included, Finish now does what Discard does, without the
question, because there is nothing in it to lose. There is no "workout saved"
buzz.

**A barbell lift with no history starts at the empty bar.** Onboarding says the
date of birth is used to pick sensible starting weights, and the first squat
was prefilled at 0 kg. `nextSetTemplate` takes a `startKg`, used only with no
set today or last time and only for an external load. Every caller passes
`emptyBarKg(unitSystem)`, which is 20 kg, or 45 lb stored as 20.41 kg, for a
lift whose equipment includes `barbell`: the logger's Add set and Add round, a
routine started, and a generated plan's first time. Milan chose this over
rewording the onboarding line.

Rollout: app release only. No migration, no sync-rules change.

## ADR-0184 — "Add set" reads last time when it is tapped, not from the screen

**Status:** accepted · **Date:** 2026-11-23

`gyms.spec.ts` ("a machine starts fresh at the other gym…") failed now and
then on main. Slowed eight times it failed 2 runs in 10, and the screenshot
showed why: just after the gym was switched to Iron Works, "Add set" put
0 kg × 8 on the lat pulldown although the row above said "Last: 90kg × 8".

The workout screen reads each exercise's history and its gym in separate
statements (`lastPerformance`, then `lastPerformanceElsewhere`, each looking
up the session's gym itself). A gym switch that lands between them draws one
frame with no history and no "first time on this machine here" either, and
"Add set" built its prefill from that frame's `block.previous`. On a budget
phone the frame lasts long enough for a thumb.

Add set and a superset's Add round now read `lastPerformance` inside the write,
at the tap (`nextSetFor` in `WorkoutScreen.tsx`), so the prefill always follows
the gym the workout is at by then. The "Last:" hints still read from the
screen, and come right on the next draw. Rejected: wrapping the screen's reads
in one read transaction, which fixes the torn frame but not a tap on a frame
drawn just before the switch. The same run under the same throttle passes
10 out of 10.

Rollout: app release only. No migration, no sync-rules change.

## ADR-0185 — Code nothing calls is deleted, and `user_equipment` with it

**Status:** accepted · **Date:** 2026-11-23

The pre-Android audit traced every import and every repository method, and
found code that only its own tests reached. It ships in the APK, is synced to
every phone, or both, so it goes.

**`user_equipment` is dropped.** It was the first schema's "my gym has this"
list. No screen ever wrote to it, so every device synced an empty table,
exported it, and joined it in the planner's `candidates()`. That clause
filtered only when the user had a row, so it never filtered. Gyms (ADR-0178)
answer "where am I lifting" in another way. Removed: the table (migration
`20261123120000_drop_user_equipment.sql`), its sync rule, the local schema
entry, `EquipmentRepository.forUser`, `ExerciseRepository
.availableWithUserEquipment`, the planner clause, and its place in the export.
The export also loses `reference.equipment`, which listed only that table's
equipment. The file stays at version 1: no importer exists, and both fields
were always empty. Milan chose to drop the table.

**`personal_records` stays.** It is just as empty, but ADR-0043 kept it on
purpose for a possible records timeline, and Milan kept it again.

**The rest:**

- `equipment-art.ts` and its 75 images (3.4 MB) in `assets/equipment/`, which
  nothing has imported since #210 and #218.
- Repository methods only tests called: `BodyMetricsRepository.latestWeight`,
  `ExerciseRepository.primaryMuscleNames` (its cases now test
  `primaryMuscles`), `MuscleRepository.inGroup`, and
  `PlannerRepository.sessionCountSince`.
- `VITE_FEATURE_CLAUDE_GENERATOR`: checked at startup and never read, and no
  generator exists to switch on. It goes from `env-check.ts`, `.env.example`
  (with the `ANTHROPIC_API_KEY` secret note) and the README.
- `packages/anatomy/src/label-transfer.ts` moves to `packages/anatomy/tools/`.
  Only the model-building tool uses it, so it does not belong in the package
  the app imports.
- The Capacitor template's `ExampleUnitTest` and `ExampleInstrumentedTest`.

Left alone: about 200 exports used only in their own file or by tests. Each is
small, and removing them is churn, not weight.

Rollout, in this order because it is a removal: deploy
`powersync/sync-rules.yaml` first, so that nothing queries the table, then run
`npx supabase db push`, then release the app. Older builds still have the
table in their local schema, and they read it as empty, the same as before.

## ADR-0186 — The light theme plays an MP4 on its own panel, not a transparent WebP

**Status:** accepted · **Date:** 2026-11-23 · **Phase:** Android readiness

Supersedes the "MP4 on dark, WebP on light" part of ADR-0102.

### Why

The Android app bundles all of `dist`. Before this change `dist` was 166 MB,
and 116 MB of that was the 58 transparent animated WebPs, which only the light
theme played. The dark theme already played an opaque MP4 about a twentieth
of the size. Every install carried a file per exercise that most people never
see, since dark is the default.

### What changed

Each loop now ships as **two opaque MP4s and two posters**, one pair per demo
panel:

| file | rendered on | size |
|---|---|---|
| `<slug>.mp4`, `<slug>-poster.webp` | `#1C1C1C`, the dark `--bg-demo` | unchanged |
| `<slug>-light.mp4`, `<slug>-poster-light.webp` | `#F5F3EE`, the light `--bg-demo` | 72–252 KB, 9–34 KB (9 MB for all 58) |

The transparent WebP and the transparent poster are deleted, 116 files.
`dist` drops from 166 MB to 62 MB, and the demo folder from 124 MB to 20 MB.

The light files are made from the same lossless Cycles frames as everything
else, not by re-encoding the WebP. `3d-models/mannequin/render_loop.py --light
--slug <slug>` lays each PNG frame over `#F5F3EE` in Pillow (the same
alpha-over the browser did with the WebP on the panel) and encodes it with
libx264 at CRF 20, 15 fps, a keyframe every second, BT.709 matrix and tags,
`+faststart`. `--post` now runs it too, so a new loop gets its light files with
no extra step. The files are copied into the app byte for byte, as before.

`demoFormat` became `demoPanel(surface)`: `'dark'` on exactly `#1c1c1c`,
`'light'` on exactly `#f5f3ee`, and `null` on anything else, in which case
the panel renders nothing, as when a file fails. `demoFiles(demo, panel)`
returns the video and poster for that panel. A unit test pins **both** theme
tokens to `DEMO_BACKGROUND`, so a token that drifts fails a test instead of
silently losing the loop.

The decoded light MP4 reads `#F4F2EE` where the panel is `#F5F3EE` (one level,
from 4:2:0 YUV). The video fills the whole panel, so there is no edge for that
level to show on. The contact shadow's cut at the frame edge is baked onto the
panel colour and still lands on the panel's edge, as before.

### What is lost

- **Offline on the web, light theme.** The WebP was runtime-cached once seen.
  An MP4 is fetched as range requests (206), which the worker does not store,
  so on the website with no connection the light theme now shows no loop, the
  same as the dark theme always has (ADR-0102's consequence). The native apps
  bundle `dist` and are unaffected.
- **A loop on any third surface colour.** There is none today. A new panel
  colour needs its own render, like the light one.

### Rejected

- **VP9 WebM with alpha** for Android. Safari does not play WebM alpha, so the
  iPhone would still need another file, and the transparency is not needed:
  the loop only ever plays on its panel.
- **Re-encoding the WebP to MP4.** It is lossy already; the PNG frames are
  there and cost the same to encode from.
- **Keeping the WebP for the web and leaving it out of the native build.** Two
  asset sets and two code paths for one picture.

## ADR-0187 — Source maps stay in the web build and out of the app

**Status:** accepted · **Date:** 2026-11-23 · **Phase:** Android readiness

### Why

`vite.config.ts` builds with `sourcemap: true`, and Capacitor copies all of
`dist` into the Android and iOS projects. So every install carried 124 `.map`
files, 13.9 MB of the 62 MB copy, which only a debugger ever opens. The
service worker already leaves them out of its precache for that reason
(`service-worker/precache.ts`); the native copy did not.

The web build keeps them. They are how bundle size is measured, attributing
every byte of a chunk to its module (ADR-0078).

### What changed

`apps/mobile/package.json` has a `capacitor:copy:after` script, which the
Capacitor CLI runs after every `cap copy` and `cap sync`, for each platform.
It runs `scripts/strip-source-maps.mjs`, which deletes every `.map` under that
platform's `public/` folder and prints how many it removed. If the folder is
missing it fails instead of passing quietly, since that means Capacitor moved
it and the maps would ship again.

The Android copy went from 62 MB to 48 MB. Both `native.yml` jobs gain a step
after `cap sync` that fails if any `.map` is left, so renaming the hook breaks
the build instead of silently growing the app.

### What is lost

Debugging the app over `chrome://inspect` or Safari shows the minified code,
and DevTools warns that it could not load the source map: the bundles still
end in a `sourceMappingURL` comment. The comment is left alone on purpose,
since editing built files after the service worker's manifest was computed
from them is a worse risk than a console warning. For readable code, reproduce
on the web build. There is no crash reporter that would have used the maps.

### Rejected

- **An env flag that turns `sourcemap` off for the native build.** Every path
  to the APK (`pnpm sync`, `pnpm copy`, `run:android`, both CI jobs, a manual
  `vite build` then `cap sync`) would have to set it, and forgetting it fails
  silently. The hook runs wherever `cap copy` runs.
- **`sourcemap: 'hidden'` everywhere.** It removes the comment but still writes
  the files, so it would need the deletion anyway, and the web build would
  lose its link from bundle to map.

## ADR-0188 — Capacitor 8: Android 16 (API 36) and Xcode 26

**Status:** accepted · **Date:** 2026-11-24 · **Phase:** Android readiness · **Amends:** ADR-0074

### Why

Google Play only accepts new apps and updates that target a recent Android
version, now Android 16 (API 36). Capacitor 7 targets API 35. App Store
uploads need Xcode 26. Capacitor 8 targets API 36 and needs Xcode 26, so the
upgrade covers both stores at once.

### What changed

- **Packages.** Every `@capacitor/*` package and
  `@capacitor-community/keep-awake` moved to their 8.x versions, at the same
  version in `apps/mobile` and `apps/web`. `@capacitor/assets` (only the icon
  generator) stays at 3.x.
- **Android.** `compileSdk` and `targetSdk` are 36 and `minSdk` is 24 (Android
  7.0). AndroidX moved to the versions in Capacitor's guide. AGP is 8.13.0,
  google-services 4.4.4 and Gradle 8.14.3, still the `-bin` zip with its
  checksum pinned. `density` was added to the activity's `configChanges`, so a
  display-size change no longer reloads the WebView. `namespace`, `compileSdk`
  and `ignoreAssetsPattern` use `=` assignment, because Gradle deprecated the
  space form.
- **iOS.** The deployment target stays 17.0 (Capacitor 8's floor is 15, ours
  is OPFS, ADR-0026), and CocoaPods stays. The app adopted the UIScene
  lifecycle, as `cap migrate` does for 8.5+: there is a new `SceneDelegate.swift`,
  `Info.plist` gained a `UIApplicationSceneManifest`, and `AppDelegate`
  returns that scene configuration. All three match Capacitor 8.6's own
  template. Apple makes the scene lifecycle mandatory for apps built with the
  SDK after iOS 26. The `g7m://auth-callback` URL now arrives through
  `SceneDelegate`, which passes it to the same `appUrlOpen` listener, so the web
  code is unchanged.
- **Keyboard.** `Keyboard.resizeOnFullScreen` is gone from
  `capacitor.config.ts`. Capacitor 8's built-in SystemBars plugin pads the
  WebView for the system bars and the keyboard on Android, warns at startup if
  that flag is set, and with it set the WebView would be resized twice.
- **Status bar on Android.** From Android 16 the app is always edge to edge.
  `StatusBar.setBackgroundColor` does nothing there, and the page shows through
  the bar, kept clear by `viewport-fit=cover` and the `env(safe-area-inset-*)`
  padding already in `styles.css`. On Android 14 and older the call still
  paints the bar, so it stays.
- **CI.** The iOS job runs on `macos-26`, which defaults to Xcode 26
  (`macos-15` defaults to Xcode 16.4), and a first step fails if Xcode is
  older than 26. The Android jobs already used JDK 21.

### What to know

- On Android 16, an app targeting API 36 cannot lock its orientation on large
  screens (600 dp and wider, so tablets and unfolded foldables). The manifest's
  `screenOrientation="portrait"` still holds on phones.
- `cap migrate` warns that it is not meant for monorepos. It ran anyway, and
  three of its side effects were reverted: reformatting `Info.plist`, which
  dropped its comments; rewriting `apps/mobile/package.json`, which bumped
  `sharp`; and running its own `pnpm update`. Its Gradle wrapper step failed and
  was redone by hand with `./gradlew wrapper`.

## ADR-0189 — Public privacy policy and account-deletion pages, above the auth gate

**Status:** accepted · **Date:** 2026-11-24 · **Phase:** Android readiness · **Amends:** ADR-0034

### Why

Both app stores need a public privacy policy URL, and Google Play also needs a
public page where somebody can ask for their account and data to be deleted
without installing the app. Both have to open from a cold visit: signed out,
possibly offline, on GitHub Pages.

### What was decided

- **Two hash routes, `#/privacy` and `#/delete-account`, matched above the
  auth gate.** The router only exists for a signed-in user (ADR-0034), so the
  pages are picked out of `location.hash` in `AppContent` before the session
  is even read (`lib/public-pages.ts`). They render the same signed in, signed
  out, while the session loads, and offline. The matcher is exact, so an auth
  callback in the fragment (`#access_token=…`) is never claimed.
- **Hash URLs, not paths.** GitHub Pages has no rewrites, so `/g7m/privacy` is
  a 404 before any JavaScript runs. A `404.html` that redirects would still
  answer the store's first request with a 404 status, and a stub
  `privacy/index.html` would be worse: the service worker's shell handler
  caches whatever document a navigation returns as `index.html`, so visiting
  the stub would replace the app's shell with the stub offline. `/g7m/#/privacy`
  is `index.html` from the server and from the worker, so it needs neither.
  The store URLs are `https://tinkekodira.github.io/g7m/#/privacy` and
  `https://tinkekodira.github.io/g7m/#/delete-account`.
- **Links are plain `href`s, never `navigate()`.** The HashRouter changes the
  URL with `pushState`, which fires no event; a followed link fires
  `hashchange`, which is what `usePublicPage` listens to. Leaving a page goes
  back to `#/settings` signed in, or `#/` signed out.
- **The text is data, written from the code.** `packages/i18n/src/legal/`
  holds the policy and the deletion page in all six languages, typed against
  one shape and checked by a test for the same sections, the owner's details
  and the services named. It is a chunk per language rather than part of
  `Messages`, because English `Messages` ships in the entry bundle and these
  pages are long and rarely opened. The details only the owner knows —
  name, address, contact email, Supabase's backup retention — are
  placeholders in `legal/details.ts`, one place for all languages.
- **The deletion page links to `#/settings?section=delete-account`.** Settings
  scrolls the delete panel into view and holds it there for up to two seconds
  while the panels above fill in, letting go as soon as the person scrolls.
  A signed-out visitor gets the sign-in form first; the destination stays in
  the URL, so email sign-in lands on the panel.
- **Linked from the sign-in screen and the foot of Settings,** as two small
  links that are deliberately not a `<nav>`: the tab bar is the screen's one
  navigation landmark.

### Facts the policy rests on

Supabase is in `eu-central-1` (Frankfurt) per `supabase projects list`.
PowerSync's instance resolves to AWS `eu-west-1` (Ireland) addresses; confirm
the region in the PowerSync dashboard. The code has no analytics, advertising,
crash-reporting or tracking SDKs and sets no cookies. Every user table
references `auth.users` `on delete cascade`, so `delete_my_account()` removes
all of it in one transaction (ADR-0065).

## ADR-0190 — The privacy policy names no postal address and promises no backups

**Status:** accepted · **Date:** 2026-11-25 · **Phase:** Android readiness · **Amends:** ADR-0189

### Why

ADR-0189 left the owner's details as placeholders. Filling them in raised two
problems: the only postal address is the owner's home, which the policy would
publish to the open web, and the backup retention was a phrase in English
(`'7 days'`) pasted into all six languages, so the German page read
"innerhalb von 7 days". The project is also on Supabase's free plan, which
takes no automatic backups, so "backups expire within 7 days" was not true.

### What was decided

- **No postal address.** GDPR Art. 13 asks for the controller's identity and
  contact details; the name, the country and the contact email meet that. The
  policy says "made by <name>, in Croatia". `CONTROLLER_ADDRESS` is gone.
- **"No backups" in each language's own words.** `BACKUP_RETENTION` is gone;
  the `retention` and `kept` sentences now say the database is not backed up
  (free plan), so a deleted account leaves no copy and cannot be restored.
  Moving to a paid plan or enabling point-in-time recovery makes this untrue —
  the note in `legal/details.ts` says which sentences to rewrite.
- **`legal.test.ts` now fails on any `[PLACEHOLDER]`** left in any language.

## ADR-0191 — Android release builds: an upload key from secrets, the version from package.json

**Status:** accepted · **Date:** 2026-11-25 · **Phase:** Android readiness

### Why

Google Play takes a signed Android App Bundle (AAB) whose `versionCode` is
higher than the last upload's. CI only made a debug APK, `build.gradle` said
`versionCode 1` / `versionName "1.0"` whatever the app's real version, and the
release workflow built the web app without the Supabase and PowerSync
addresses, so a tagged build could not have signed anyone in.

### What was decided

- **One version, in `apps/web/package.json`.** It is what the app already
  shows (`__APP_VERSION__`). `app/build.gradle` reads it: `versionName` is the
  version, `versionCode` is `major × 1,000,000 + minor × 1,000 + patch`, so a
  higher version is always a higher code. A version that does not fit fails
  the build rather than producing a code that might go backwards.
- **An upload key, never in the repository.** The release build type signs with
  it when `G7M_UPLOAD_STORE_FILE` and its three companions are set — from the
  environment in CI, or `~/.gradle/gradle.properties` locally — and is
  unsigned otherwise. Play App Signing holds the real app key. `*.jks` and
  `*.keystore` are ignored.
- **Tags build the Play bundle.** `release.yml` decodes the key from the
  `ANDROID_UPLOAD_KEYSTORE_BASE64` secret, runs `bundleRelease`, checks the
  bundle is signed with `jarsigner`, and uploads it alongside the debug APK.
  Without the secret it warns and builds the APK only — a tag must not fail for
  want of a key (the reason iOS is still absent there).
- **One preparation for both workflows.** The steps before Gradle (Java,
  Gradle, dependencies, anatomy model, web build with the backend variables,
  `cap sync`, the source-map check) moved into
  `.github/actions/android-web`, used by `native.yml` and `release.yml`, so
  a release is built as its pull request was. Every pull request now also
  runs an unsigned `bundleRelease`, so the release configuration is checked
  before a tag rather than on it.
- Steps for the owner: `docs/android-release.md`.

## ADR-0192 — No Android backup or phone-to-phone transfer of the app's data

**Status:** accepted · **Date:** 2026-11-25 · **Phase:** Android readiness

### Why

The manifest said `android:allowBackup="true"`, so Android copied the app's
data dir to the user's Google Drive and onto a new phone. That dir is the
WebView's storage: the Supabase session (a login restored on a device nobody
signed in on) and the PowerSync database with its upload queue and sync
checkpoint (an old snapshot that, restored, believes it is current and could
upload stale rows again).

### What was decided

- **Nothing is backed up or transferred.** `allowBackup="false"` and
  `fullBackupContent="false"` for Android 11 and older; on Android 12+ those
  only stop cloud backup, so `dataExtractionRules`
  (`res/xml/data_extraction_rules.xml`) excludes every domain from both
  `cloud-backup` and `device-transfer`.
- **The cost:** a new phone starts signed out and empty, then syncs everything
  down on sign-in. Only sets logged offline and never synced are lost with
  the old phone — the same as uninstalling.
- Checked in the built APK with `aapt2 dump xmltree`; Android lint reports
  no backup issue.

---

## ADR-0193 — A pulsing "Working out", charts where they decide, and a past workout's time

**Status:** accepted · **Date:** 2026-11-25 · **Amends:** ADR-0061, ADR-0170

**Working out pulses.** ADR-0170's 5.6-second fade to 90% opacity was too faint
to notice. The Friends label now swells to 104% and back every 2.4 s, its halo
brightens with it and the dot pings outward. Transform and opacity only, still
off under reduced motion.

**Recent-weight charts move.** Browse exercises no longer draws a chart per
row; each exercise's page shows a full-width one ("Your recent weights") after
How to do it. The picker a workout's "+ Add an exercise" opens draws them
instead, because that is where how a lift is going decides what to do next.
Picker rows are buttons, whose children are presentational, so the chart is
hidden there and the button's name ends with the latest weight and its caption
rather than the whole dated history. The routine picker stays chartless.

**A past workout can be given its time.** The recap of a workout logged
afterwards offers "Add the time": start time on its own day and minutes
(1–600). Every duration reader — calendar, progress, recap, a friend's view,
the server's summaries — measures first counted set to last, so instead of a
new column the repository re-stamps the completed sets across the window
(`pastWorkoutStamps`: counted sets evenly, timed ones no earlier than their own
length, warm-ups at the set they lead into) and sets `started_at` and
`ended_at`. It is allowed past the two-hour edit window, which guards what was
lifted and closed for a past workout on its own day. A past workout whose end
is after its start counts as timed: the recap shows its time and the calendar
its start instead of "Logged afterwards". One untimed set has no span to hold,
so the recap does not offer it. Past minutes still do not count on the friends
leaderboard or in challenges (server rule from ADR-0156 unchanged), and
time-of-day achievements still skip past workouts.

No migration and no sync-rule change.

---

## ADR-0194 — A past workout's time is given where it is logged and looked at

**Status:** accepted · **Date:** 2026-11-25 · **Amends:** ADR-0193

ADR-0193 offered the time only on the recap shown right after Finish. Logging
from the calendar, nobody found it: the Past workout screen had no time, and
the calendar's "Open the workout" leads to the details page, not the recap.

The time is now offered in all three places. On the **Past workout** screen it
sits under the gym ("Add the time", then "7:15 · 45 min"). That workout is
still open and has no end to hold a length, so the time is kept on the device
(`localStorage`, keyed by session, surviving a reload) and applied by
`setPastTime` the moment Finish saves it; a failure there leaves the workout
saved and the time still offered on the recap. On the **details page** and the
**recap** it is written straight to the finished workout. The sheet renders on
`document.body`, so one button works inside the recap's transformed carousel.

No migration and no sync-rule change.

---

## ADR-0195 — Home, polished: names lead, weight steps down, one button shape

**Status:** accepted · **Date:** 2026-11-26 · **Amends:** ADR-0120, ADR-0125

A cleanup pass over Home with nothing added, removed or moved. The month cards
stay the screen's one rich moment, and the chrome around them is quieter.

- **The card's name is its title.** Each month card used to lead with "This
  month" in large type and put what told the cards apart ("Personal records",
  "Muscle groups"…) in a small uppercase label. Now the name is the title and
  the period is a quiet line under it. The first-workout card follows suit:
  month name, then "Your month".
- **No uppercase tracked labels.** The month cards, "Today's workout" and the
  in-progress strip use sentence case.
- **Hierarchy from size, not weight.** Home's 700s are now 600: the greeting
  name, card figures, lift weights, the ring centre and the plan title. The
  plan title also steps down from 31 to 25px, so "Get a plan built for you"
  fits on one line.
- **No boxes inside boxes.** The record tiles keep their fill and lose their
  borders.
- **One button shape.** The plan card's and first-workout card's buttons use
  the control radius every other button uses, not pills.
- **One icon size.** Quick-access icons are 20px in a 40px box, like the card
  headers, and the tiles are 112px tall instead of 128px, which removes the
  empty band between icon and title.

`StatValue`, the activity card's figures, is shared with Progress and Profile
and keeps its weight; changing it is for a pass over those screens.

No migration and no sync-rule change.

---

## ADR-0196 — Progress, polished: lighter figures, no uppercase labels

**Status:** accepted · **Date:** 2026-11-26 · **Amends:** ADR-0124

The same cleanup as Home (ADR-0195), on Progress and the shared parts it is
built from. Nothing is added, removed or moved.

- **`StatValue` is 600, its units 500.** The shared figure was 700 with 600
  units. It draws the numbers on Progress, Home's activity card, Profile,
  Friends and Metrics, so they all step down together and keep matching.
  Cardio's three figures follow.
- **`Panel`'s small label is sentence case** (`text-sm`, muted) instead of
  11px uppercase with wide tracking. The review card, Profile's personal
  records and Friends' empty state use it too.
- **The review note on Home** labels itself in sentence case as well.
- **Recent workouts' date tiles say "Nov"**, as the locale writes the short
  month, not "NOV". `dateTile` no longer upper-cases, which was also wrong for
  locales whose short months are not meant to be capitals.

No migration and no sync-rule change.

---

## ADR-0197 — Profile, polished: sentence-case labels, the accent for what is pressed

**Status:** accepted · **Date:** 2026-11-26 · **Amends:** ADR-0126

The same cleanup as Home (ADR-0195) and Progress (ADR-0196), on Profile and
the profile cards a friend's page shares. Nothing is added, removed or moved,
and the best-lift podium is untouched.

- **No uppercase tracked labels.** "Level", "Your goal", "Trained most" and
  "Worth adding" are sentence case. The two in-card headings are `text-sm`,
  medium, secondary, so they still read as headings.
- **700 → 600** on the name, a worded figure and the best-lift count.
- **The accent is for what is pressed and what is earned.** It stays on the
  level bar, the goal's Choose/Change and the podium. The "Trained most"
  muscles become neutral chips, and the routines row takes the neutral icon
  mark Home's tiles use.
- **One button shape.** Edit and the goal's Choose/Change use the control
  radius, not pills.
- **"Losses", not "Loses"**, in the challenge record.

No migration and no sync-rule change.

---

## ADR-0198 — Every remaining screen, polished: the same rules as Home, Progress and Profile

**Status:** accepted · **Date:** 2026-11-29 · **Amends:** ADR-0127, ADR-0129

The cleanup from ADR-0195..0197, carried to every screen they did not reach:
the logger, past sessions, routines, plan, goal, calendar, exercises,
achievements, Settings, and Friends with a friend's pages. Nothing is added,
removed or moved.

- **No uppercase tracked labels.** The superset label (logger, past session,
  plan, routine, a friend's routine) is sentence case, `text-sm`, medium, and
  keeps the accent that marks the group. Settings' group headings, Friends'
  "Best lifts" and "Your code", the line over the Goal and Plan panels, and
  the achievement banner's top line use `Panel`'s small label.
- **700/800 → 600** for page titles, figures and badges: Friends, a friend's
  page, session and routine, Achievements, exercise detail, the library's
  count, calendar badges, the leaderboard, challenges and the logger's record
  badge. The Friends title is `text-2xl` like every other tab, and the
  loading skeleton's title follows.
- **One button shape.** "Do this workout" and "Do this routine" on a friend's pages
  uses the control radius and drops the floating shadow, like every other
  primary button.
- **No exclamation marks.** The recap's "Level up!" is "Level up" in all six
  languages, and Spanish "¡Vamos!" matches English "Let's go".

Left as they are, on purpose: the bold italic headings of Learn and exercise
details (ADR-0172, ADR-0173), the level-up moment (ADR-0176), the best-lift and
leaderboard podiums, and the achievement medals, whose emoji are the medal art.

This entry also restores ADR-0195, which the merge of #247 dropped, and puts
ADR-0195..0197 back in order.

No migration and no sync-rule change.

## ADR-0199 — The 3D body: built once, loaded early, its shadow drawn once

**Status:** accepted · **Date:** 2026-11-30 · **Amends:** ADR-0078

On an iPhone the body was slow to appear and heavy to turn. Measured on a
production build with the CPU slowed four times, and profiled before anything
was changed, three costs stood out. None of the fixes changes what is drawn.

- **The shadow under the feet is drawn once, not every frame.** drei's
  `ContactShadows` renders the whole scene again from below and blurs it four
  times, and by default does so on every frame. Turning the body therefore drew
  it twice per frame. The body never moves relative to the floor, so
  `frames={1}`: per frame of a turn, 125 draw calls and 212,000 triangles
  became 71 and 120,000, and the same drag drew about 30% more frames. drei's
  frame count restarts whenever the component renders, which is when the shape
  can change (generated → sculpted, male ↔ female). A restored WebGL context
  (iOS drops it in the background) also redraws it.
- **The generated body is built once per page, and only where it is drawn.**
  `placeholderBodyParts()` and `bodyForms()` sweep every muscle along its curve,
  and were the costliest JavaScript in a first open (about 570 ms at 4×).
  Learn, Profile, an exercise's page and the recap each built their own on every
  visit, even with the sculpted body loaded and the generated one never shown.
  Both are now cached in the package and typed read-only. Learn and Profile do
  not ask for the generated body while the sculpted one is still being found,
  and the viewer does not build the bones a closed skin never draws. After the
  change that cost is about 1 ms.
- **The body is loaded in the background.** `useWarmBody` reads the profile once,
  4 s after the app is up and then at an idle moment, and calls `preloadBody`:
  the viewer's 920 KB chunk, the manifest and this lifter's model, parsed into
  the cache `useSculptedBody` already reads. The screen that opens next draws on
  its first render. It runs after ADR-0078's tab warm-up, not alongside it, and
  imports `anatomy-model` dynamically so the entry stays inside its budget.
  With no profile on the phone yet it warms only the code.

Left alone, on purpose: the 2048² muscle map (its upload is now the largest
single cost of an open, but a smaller one blurs the muscle outlines) and the
model's file format (read from the app bundle on a phone, so compression would
save install size rather than time).

No migration and no sync-rule change.

## ADR-0200 — Friends opens on what it last showed, and asks the server sooner

**Status:** accepted · **Date:** 2026-11-30

Friends was slow on an iPhone, and slower on a second visit than on the
first. Measured on a production build with the CPU slowed four times, 150 ms of
network latency and 3,000 logged sets: 1.26 s to the list on the first visit,
1.66 s on a revisit.

- **Answers are kept for the next visit.** `useRemote` and `useMySide` kept
  their results in the screen, so leaving the tab threw them away and every
  visit began with a skeleton and a full round trip. Both now open on the last
  answer and fetch again behind it. That answer is in memory only, never in
  storage, so it is gone when the app closes (ADR-0105). It is keyed by account
  as well as by question, so a different account on the same phone never sees
  it. A revisit went from 1.66 s to 0.39 s.
- **The server is asked before your history is read.** The screen fetches
  nothing until it knows you have a display name. That was learnt from
  `useMySide`, which reads every set you have logged and the whole catalogue, so
  the three requests waited behind it (they started 720 ms after the tap). A
  one-row profile read, declared first so its query is queued first, now
  decides it, and the requests go out at once alongside the history read.
  `displayNameOf` keeps the two reads to one rule.

Seen while measuring, and left for its own change: each sync re-runs every
mounted local query (`useCatalogue`), so three syncs in quick succession started
three overlapping reads of the whole history.

## ADR-0201 — Sign in with Apple, native on iOS only

**Status:** accepted · **Date:** 2026-12-02 · **Supersedes:** the Apple part of
[ADR-0025](#adr-0025--auth-email-and-google-no-apple-and-a-trap-in-config-push)

**Why now.** App Store Review Guideline 4.8 (Login Services): an app that signs
people in with a third-party service such as Google must also offer an
equivalent that limits what it collects, lets people keep their email private
and does not track them. Sign in with Apple is the one reviewers accept.
ADR-0025 dropped it because v1 was never going to the App Store; the iOS app
now is, so offering Google without it would be rejected.

**Native, and only in the iOS app.** The button appears when `platform.ts` says
the shell is Capacitor on iOS (`showsAppleSignIn`), and it opens Apple's own
sheet through `ASAuthorizationController`. Not the browser OAuth flow Google
uses (ADR-0074): that needs a Services ID and a client secret, a JWT signed
with an Apple key that expires every six months. The native token needs
neither, and the sheet is what an iPhone user expects (Face ID, no password,
no browser).

**The web and Android keep email and Google, for now.** Guideline 4.8 is an
App Store rule; Google Play and the web have no equivalent. The consequence,
which is deliberate and has to be undone before Apple sign-in is added
elsewhere:

- **An account made with Sign in with Apple cannot sign in on Android or the
  web yet.** There is no Apple button there.
- If the person shared their real email with Apple, "Forgot your password?"
  on the web or Android sets a password for the same account, and email and
  password work from then on.
- If they chose **Hide My Email**, the account's address is an Apple relay
  address. Apple delivers mail to it only from sending domains registered in
  the Apple Developer account, so the reset email does not arrive. Such an
  account can only be used on an iPhone until Apple sign-in exists on the
  other platforms, or the sender domain is registered with Apple.

**The plugin: `@capgo/capacitor-social-login`, pinned at 8.7.13.** Both
candidates were checked from their package metadata on 2026-12-02:

| | `@capacitor-community/apple-sign-in` | `@capgo/capacitor-social-login` |
| --- | --- | --- |
| Latest | 7.1.0, 2025-10-02 | 9.0.0 (needs Capacitor 9); **8.7.13** on the 8 line, 2026-12-01 |
| Built against | Capacitor 7 (devDependencies `^7`) | Capacitor 8 (`@capacitor/ios ^8`) |
| Swift package | `capacitor-swift-pm` from 7.0.0, so below 8 | from 8.0.0 |
| Pod floor | iOS 14 | iOS 15 |
| Capacitor 8 | Accepted only by an open-ended peer range (`>=7`); no release made for it | Released for it |

Both are under the app's iOS 17 floor (ADR-0075). The community plugin is
smaller but has no Capacitor 8 release and no activity since October 2025, so
capgo it is. Its cost is size: by default its pod pulls in the Google Sign-In
and Facebook SDKs. Its own `capacitor:sync:before` hook rewrites its podspec
from `plugins.SocialLogin.providers` in `capacitor.config.ts`, so Apple is the
only provider switched on, and those SDKs never enter the app. The Facebook
SDK in particular would contradict the privacy policy's "no tracking code".
The pin is exact because that hook edits the package in `node_modules`, and a
minor release that changes the hook would change the app's dependencies with
it.

It is kept out of the Android project entirely: `android.includePlugins` is
every dependency in `apps/mobile/package.json` except the iOS-only ones, so a
plugin added later still reaches Android without anyone maintaining a list.

**The nonce flow.** `randomNonce()` draws 32 bytes from `crypto.getRandomValues`.
Apple is given its SHA-256 (hex) and copies it into the identity token's
`nonce` claim; Supabase is given the raw value by
`signInWithIdToken({ provider: 'apple', token, nonce })`, hashes it and
refuses a token whose claim differs. A token obtained any other way cannot be
replayed here. `crypto.subtle` needs a secure context, which the iOS app's
`capacitor://localhost` already is, because OPFS needs the same.

**Closing the sheet is not an error.** The plugin rejects with the native
error's localised description and no code. `isAppleCancel` reads the one part
that is not translated, `AuthorizationError … 1001` (`canceled`), and the
screen goes back to how it was, with nothing to read. Any other failure says
"Sign in with Apple did not work".

**The name, which Apple sends once.** Apple gives the name only on the first
authorisation of this app by that Apple ID, and the identity token carries
none, so the signup trigger that copies Google's name finds nothing. The store
writes it twice, in parallel, and fails neither sign-in on it:

- to `profiles.display_name`, only where that is still null, so an old Apple
  name never overwrites one changed in the app;
- to `user_metadata.full_name`, where Google's name already lives. This is the
  record that **Apple** answered the name question, not the person.

The welcome flow leaves the name question out (the count says nine, Back
steps over it) when `nameFromApple` finds a name there **and** the profile
holds one. Apple's review flags an app that asks a Sign in with Apple user for
what Apple supplied. If the profile write was lost, the question is asked with
Apple's name already in the box. An Apple user who shared no name is asked as
anyone else is, and can step back to the answer they typed.

**A new Apple account opens the welcome questions at once**, as a new email
account does (`registeredUserId`). `isFirstSignIn` compares the account's
`created_at` with `last_sign_in_at`, both stamped by the server, so the
phone's clock plays no part. A wrong "yes" is harmless because the gate still
prefers the synced profile; a wrong "no" means waiting for that sync, which is
exactly what a new Google account does.

**The button follows Apple's rules for a custom one**: the Apple logo and
"Continue with Apple" in Apple's translation for each language, white on the
dark theme and black on the light, the title in the system font, the same
height and width as the Google button, and above it.

**The iOS project, edited as text.** `App/App.entitlements` holds
`com.apple.developer.applesignin = [Default]`, is in the App group, and is the
App target's `CODE_SIGN_ENTITLEMENTS` for Debug and Release. The unsigned build
in `native.yml` ignores entitlements, so a green build proves the plugin
compiles and links, not that Apple sign-in works. Only a build signed with a
profile whose App ID has the capability can show the sheet. A sideloaded build
signed with a free Apple ID (ADR-0075) cannot have the capability, so there the
button fails with Apple's `unknown` error (1000) and the app says sign-in did
not work.

**Supabase.** `[auth.external.apple]` is enabled with `client_id =
"app.g7m.trainer"`, the bundle ID, which is the audience of a native identity
token. No secret: only the browser flow uses one. The `env()` placeholder stays
for that flow and nothing requires it. As with every provider (ADR-0025), set
it in the dashboard, and read the diff before any `config push`.

**Not done yet: revoking Apple's tokens when an account is deleted.** Apple
asks apps that offer Sign in with Apple to revoke the user's tokens through
its REST API when the account is deleted. `delete_my_account` (ADR-0065)
deletes the user and everything they own in one transaction, but Apple's grant
survives it: the app still appears under the person's Apple ID ("Sign in with
Apple → apps using your Apple ID") until they remove it there. Doing it needs:

1. a Sign in with Apple key (`.p8`) from the Apple Developer account, with its
   key ID and the team ID;
2. an Edge Function holding those as secrets that signs a client-secret JWT
   (ES256) and calls Apple's `/auth/token` then `/auth/revoke`;
3. a fresh `authorizationCode` at deletion time (Apple's codes last five
   minutes), so deleting an Apple account would show Apple's sheet once more
   to confirm it.

This repository has no Edge Functions yet, and none of it can be tested
without the key and a signed build, so it is its own change. Deleting an
account removes the plugin's cached token and name from the phone
(`forgetAppleSignIn`), which is the part the device can do.

**Loaded when pressed.** The app's first load had 1.2 KB left in its budget.
Only the button and two one-line checks (`apple-account.ts`) are in it. The
nonce, the hashing, the cancel rule and the name writes (`apple-flow.ts`), the
native call (`lib/native/apple-sign-in.ts`) and the plugin itself (51 KB) load
when the button is pressed. A module is never split between chunks, which is
why the two checks live in a file of their own. What is left, mostly Apple's
logo drawn inline so the button never appears late, is 2.4 KB, and
`ENTRY_BUDGET_BYTES` goes up by 2 KB to 796,000 for it.

No migration and no sync-rule change. The privacy policy's Apple entry is
updated from "coming" to what the app now receives.

## ADR-0202 — The tab bar steps aside for the keyboard, and nothing black around it

**Status:** accepted · **Date:** 2026-12-02 · **Phase:** out of phase (fix) · **Amends:** ADR-0074, ADR-0137

Seen in the iOS app built from this repo (not the home-screen web app), on
an iPhone with iOS 26: typing a search on Add an exercise put the tab bar
directly on top of the keyboard, over the results, and the keyboard's rounded
corners and side margins showed black.

**Why the app differs from Safari.** The Keyboard plugin runs with
`resize: native`: the WebView itself shrinks to end where the keyboard
begins, which is what keeps the set being typed above the keyboard without
any work in the page. The tab bar is `fixed` to the bottom of that WebView,
so it moved up with it. Safari never shrinks the page, so the keyboard just
covers the bar there, which is why ADR-0137 never met this. Behind the
shrunken WebView is the native window, and its default colour is black;
iOS 26's keyboard is a rounded panel with a margin, and the window showed
through around it.

**The bar hides while the keyboard is up.** `listenForKeyboard` in the native
shell listens for the plugin's `keyboardWillShow` and `keyboardWillHide` and
sets `data-keyboard="open"` on the root element between them. The stylesheet
hides `[data-tab-bar]` while it is set, and drops `--tab-bar-offset` so the
update banner sits on the bottom edge instead of on a bar that is not there.
Android pads its WebView for the keyboard too, so the same thing happens
there. In a browser tab nothing listens.

**The window behind the keyboard is the page's colour.** The plugin's
`autoBackdropColor: 'dom'` reads the body's background each time the
keyboard opens and paints the window with it, so the corners match the app
in both themes. The `auto` mode would use `ios.backgroundColor`, which is the
dark theme's colour only.

**Not chosen: `resize: none`.** That keeps the WebView full height, so the
page itself would show behind the keyboard's corners. But the plugin also
turns off WKWebView's own keyboard handling, so a focused field low on the
screen would no longer be scrolled above the keyboard and the bottom sheets'
`useKeyboardInset` would read 0. Rebuilding that by hand for every field is
a bigger, riskier change than the bug, and it could not be tried here without
a Mac.

**Tests:** `keyboard.test.ts` covers the listener: the mark goes on and off
with the keyboard, on iOS and Android; stopping removes the listeners and the
mark, including when they arrive after stopping; and nothing happens in a
browser. The keyboard itself cannot be driven outside a phone, so the bar and
the corners are left to be checked on one.

## ADR-0203 — Completed workouts stay editable for 24 hours

**Status:** accepted · **Date:** 2026-12-14 · **Amends:** ADR-0169

Two hours was too short: a lifter who notices a wrong weight in the evening, or
remembers a forgotten exercise the next morning, found the workout already
closed. The correction window opened from the calendar's workout details now
runs for 24 hours from `ended_at`. Everything else in ADR-0169 stands: the exact
boundary is closed, corrections never reopen the workout or move its clocks,
and every repository mutation checks the same deadline.

The length lives in one constant, `WORKOUT_EDIT_WINDOW_MS` in
`packages/core/src/workout-edit.ts`, read by both the screens and the
repository guards. The copy in all six languages says 24 hours.

It still fits inside friend challenges: they finalise 24 hours after their
seven days end (192 hours), so a workout finished in a challenge's last hour
can be corrected and still be counted before the score is final.

The window is enforced on the device, as before. No schema, migration or
PowerSync rule change is required.

## ADR-0204 — A pencil on the calendar goes straight to correcting a workout

**Status:** accepted · **Date:** 2026-12-14 · **Amends:** ADR-0169, ADR-0203

Correcting a workout took two steps from the calendar: open it, then Edit
workout. Each workout under the chosen day now carries a pencil beside the bin
that opens the same editor. It is drawn in the gold the favourite star uses,
so it reads apart from the red bin next to it.

The pencil is there only while `canEditWorkout` allows it, 24 hours from the
end. After that it goes, rather than staying to open onto "Editing closed". The
clock behind it is `useNow`, taken out of the details screen so both refresh on
a tick and when the app comes back to the front.

Both icons grow from 16 to 22 px and keep their 48 px targets. The row is
centred rather than set on a shared baseline, which had lifted the icon above
the time. "Logged afterwards" moves from the time's place to the line under the
name, because with two buttons beside it a narrow phone had no room left for
the name.

No schema, migration or PowerSync rule change is required.
