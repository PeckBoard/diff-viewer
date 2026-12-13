# Peckboard Diff Viewer

A Peckboard plugin (component SDK / TypeScript) that shows every file in a
git repository that **differs from the remote main branch** (`origin/main`) and
gives you a full-featured viewer/editor for each one:

- **Repo selector** — the plugin discovers every git repository in the
  project/session folder (the folder itself when it's a repo, or any subfolder
  that is one) and lets you pick which to view. A folder with a single repo
  opens straight into it; a multi-repo workspace shows a picker (and a header
  dropdown to switch). All git/file operations are scoped to the chosen repo.
- **Changed-file list** in a sidebar, grouped by status (modified / added /
  renamed / deleted).
- **Side-by-side diff** with line numbers and add/delete/modify highlighting,
  computed client-side with an LCS line diff.
- **New files** render with the full new content on the right and an empty left
  side; **deleted files** show the origin/main content on the left.
- **Image files** (`png`, `jpg`, `jpeg`, `gif`, `webp`, `bmp`, `ico`, `avif`,
  `svg`) render inline in the working-tree column via a `data:` URL.
- **In-place editor**: edit any plain-text working-tree file and **Save** writes
  it straight back to disk.

The plugin adds a **Diff Viewer** item to the project and session pages.

## How it works

| Concern | Mechanism |
| --- | --- |
| Repo discovery | `peckboard_list_project_files` seeds the candidate directories; each is probed with `git -C <dir> rev-parse --show-cdup` (empty output = a work-tree root). A BFS from the folder root flags repo roots and doesn't descend into a found repo. |
| Repo scoping | A repo is identified by its `prefix` (path relative to the folder; `""` = the folder root). git runs there via `git -C <prefix> …`; file reads/writes prepend the prefix onto the repo-relative path. The prefix is validated (no absolute path, no `..`) so it can't escape the folder. |
| Diff base | Local `origin/main` ref, used as-is (no fetch). If it isn't present the UI explains how to fetch it. |
| Changed files | `git diff --name-status -M origin/main` plus `git ls-files --others --exclude-standard` for untracked new files. |
| File contents | `git show origin/main:<path>` for the old side; `peckboard_read_file` (text) / `peckboard_read_file_base64` (images) for the working-tree side. |
| Editing | `peckboard_write_file` overwrites the working-tree file. |
| UI | A self-contained HTML page served at `GET /plugin-api/v1/diff-viewer`, sandboxed in an iframe, talking to authed JSON endpoints under `/api/plugin-ui/diff-viewer/*` via the parent-proxied fetch bridge. |

All git/file access is pinned by Peckboard core to the caller's project folder;
the repo `prefix` only selects a subfolder within that boundary.

### Endpoints

- `GET /plugin-api/v1/diff-viewer` — the page (unauthenticated shell).
- `GET /api/plugin-ui/diff-viewer/repos` — git repos discovered in the folder (`{ prefix, label }`).
- `GET /api/plugin-ui/diff-viewer/files?repo=<prefix>` — changed-file list for one repo.
- `GET /api/plugin-ui/diff-viewer/file?repo=<prefix>&path=<p>&old_path=<p>` — one file's two sides.
- `POST /api/plugin-ui/diff-viewer/save` — `{ repo, path, content }`, saves the edit.

### Capabilities

From `manifest.json`: `exec` (program `git` only, no network), `files-read`,
`files-write` (the caller's folder), `user-authority` (serve the authed
endpoints). The page loads nothing from outside Peckboard (no `ui.connect`, no
popups).

### Requirements

- Peckboard 0.2.0 or newer (component plugin runtime).

> **Note on old image versions:** the working-tree image renders fully. The
> *previous* (origin/main) version of a changed image is a git blob that can't be
> extracted intact through the text host calls, so the left column shows a note
> rather than the old image.

## Build

```bash
npm ci
npm run build       # peck-plugin-build → dist/diff-viewer.wasm (needs `peck-plugin` on PATH or $PECK_PLUGIN)
peck-plugin check --repo . dist/diff-viewer.wasm
```

## Test

```bash
npm test            # vitest — parsing helpers and the dispatch over fake host functions
```

## Publishing

`.github/workflows/release.yml` builds the component with the SDK's reusable
workflow; a tag `v<manifest version>` publishes `diff-viewer.wasm` and its
`.sha256` as a GitHub release. The registry entry lives in `registry-v2.json`
of `PeckBoard/plugins` (`capabilities` instead of `permissions`).
