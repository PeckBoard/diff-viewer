// The real dispatch over fake host functions (`setHostFunctionsForTesting`):
// the page route, the four authed endpoints, and the errors a narrower grant
// produces.

import { beforeEach, describe, expect, it } from "vitest";
import { setHostFunctionsForTesting } from "peckboard-plugin-sdk";
import { handle } from "../src/index";

type Call = { name: string; input: any };
let calls: Call[];

function reply(out: string): any {
  const v = JSON.parse(out);
  expect(v.verdict).toBe("allow");
  const p = v.payload;
  const ct = p.headers["content-type"] as string;
  return {
    status: p.status,
    ct,
    body: ct.startsWith("application/json") ? JSON.parse(p.body) : p.body,
  };
}

function authed(method: string, path: string, query = "", body = ""): any {
  return reply(
    handle(
      "http.request.authed",
      JSON.stringify({ method, path, query, body, headers: {}, params: {} }),
    ),
  );
}

const ok = (stdout = "") => ({
  exit_code: 0,
  stdout,
  stderr: "",
  stdout_truncated: false,
  stderr_truncated: false,
  timed_out: false,
});

/// A folder with a repo at the root whose origin/main differs by one
/// modified file and one untracked file.
function install(overrides: Record<string, (input: any) => any> = {}): void {
  const files: Record<string, string> = {
    ".git/HEAD": "ref: refs/heads/main\n",
    "a.txt": "new\n",
    "new.txt": "fresh\n",
  };
  const base: Record<string, (input: any) => any> = {
    list_project_files: () => ({
      files: [
        { path: "a.txt", size: 4 },
        { path: "new.txt", size: 6 },
      ],
      truncated: false,
    }),
    read_file: ({ path }) => {
      if (!(path in files)) throw `no such file: ${path}`;
      return { content: files[path], truncated: false, size: files[path].length };
    },
    read_file_base64: () => ({ base64: "iVBORw0K", truncated: false, size: 6 }),
    write_file: ({ path, content }) => {
      files[path] = content;
      return { ok: true };
    },
    exec: ({ command, args }) => {
      expect(command).toBe("git");
      const sub = args[0];
      if (sub === "rev-parse") return ok("abc\n");
      if (sub === "diff") return ok("M\ta.txt\n");
      if (sub === "ls-files") return ok("new.txt\n");
      if (sub === "cat-file") return args[2] === "origin/main:a.txt" ? ok() : { ...ok(), exit_code: 1 };
      if (sub === "show") return ok("old\n");
      return { ...ok(), exit_code: 1, stderr: "unexpected" };
    },
    ...overrides,
  };
  const table: Record<string, (input: string) => string> = {};
  for (const [name, f] of Object.entries(base)) {
    table[name] = (input: string) => {
      const parsed = JSON.parse(input);
      calls.push({ name, input: parsed });
      return JSON.stringify(f(parsed));
    };
  }
  setHostFunctionsForTesting(table);
}

beforeEach(() => {
  calls = [];
  install();
});

describe("page", () => {
  it("serves the HTML page on its public route", () => {
    const r = reply(
      handle(
        "http.request.before",
        JSON.stringify({ method: "GET", path: "/plugin-api/v1/diff-viewer" }),
      ),
    );
    expect(r.status).toBe(200);
    expect(r.ct).toContain("text/html");
    expect(r.body).toContain("<!doctype html>");
    expect(calls).toEqual([]);
  });

  it("answers 404 for another public path", () => {
    const r = reply(
      handle("http.request.before", JSON.stringify({ method: "GET", path: "/plugin-api/v1/x" })),
    );
    expect(r.status).toBe(404);
  });

  it("skips hooks it does not serve", () => {
    expect(JSON.parse(handle("timer.tick", "{}"))).toEqual({ verdict: "skip" });
  });
});

describe("authed endpoints", () => {
  it("discovers the root repo by reading .git/HEAD", () => {
    const r = authed("GET", "/api/plugin-ui/diff-viewer/repos");
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ repos: [{ prefix: "", label: "(project root)" }] });
    expect(calls.some((c) => c.name === "exec")).toBe(false);
  });

  it("lists changed and untracked files through git", () => {
    const r = authed("GET", "/api/plugin-ui/diff-viewer/files", "repo=");
    expect(r.body.base_available).toBe(true);
    expect(r.body.files).toEqual([
      { path: "a.txt", status: "modified" },
      { path: "new.txt", status: "added" },
    ]);
    const gits = calls.filter((c) => c.name === "exec").map((c) => c.input.args[0]);
    expect(gits).toEqual(["rev-parse", "diff", "ls-files"]);
  });

  it("returns both sides of one file", () => {
    const r = authed("GET", "/api/plugin-ui/diff-viewer/file", "repo=&path=a.txt");
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).toContain("old\\n");
    expect(JSON.stringify(r.body)).toContain("new\\n");
  });

  it("saves an edit with write_file", () => {
    const r = authed(
      "POST",
      "/api/plugin-ui/diff-viewer/save",
      "",
      JSON.stringify({ repo: "sub", path: "a.txt", content: "edited" }),
    );
    expect(r.body).toEqual({ ok: true, path: "a.txt" });
    const w = calls.find((c) => c.name === "write_file");
    expect(w?.input).toMatchObject({ path: "sub/a.txt", content: "edited", append: false });
  });

  it("refuses a repo prefix that leaves the folder", () => {
    const r = authed("GET", "/api/plugin-ui/diff-viewer/files", "repo=../etc");
    expect(r.status).toBe(400);
    expect(r.body.error).toContain("..");
    expect(calls).toEqual([]);
  });

  it("reports a denied write as a 400, not a crash", () => {
    install({
      write_file: () => {
        throw "denied: capability 'files-write' not granted";
      },
    });
    const r = authed(
      "POST",
      "/api/plugin-ui/diff-viewer/save",
      "",
      JSON.stringify({ path: "a.txt", content: "x" }),
    );
    expect(r.status).toBe(400);
    expect(r.body.error).toContain("denied");
  });

  it("reports a denied git as a 400", () => {
    install({
      exec: () => {
        throw "denied: program 'git' not granted";
      },
    });
    const r = authed("GET", "/api/plugin-ui/diff-viewer/files", "repo=");
    expect(r.status).toBe(400);
    expect(r.body.error).toContain("denied");
  });

  it("explains a missing origin/main", () => {
    install({ exec: () => ({ ...ok(), exit_code: 1 }) });
    const r = authed("GET", "/api/plugin-ui/diff-viewer/files", "repo=");
    expect(r.body.base_available).toBe(false);
    expect(r.body.message).toContain("origin");
  });

  it("answers 404 for an unknown endpoint", () => {
    expect(authed("GET", "/api/plugin-ui/diff-viewer/nope").status).toBe(404);
  });
});
