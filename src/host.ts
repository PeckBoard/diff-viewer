// The Peckboard host functions this plugin calls, through the component SDK.
// `hostCall` throws `HostError` on a denial (`denied: …`), a failed operation
// or an `{"error": …}` reply. Calls stay inside functions so the pure modules
// that import these helpers load under vitest (tests install fakes with
// `setHostFunctionsForTesting`).

import { hostCall } from "peckboard-plugin-sdk";

/// Result of an allowlisted command run in the project folder.
export interface ExecResult {
  exit_code: number | null;
  stdout: string;
  stderr: string;
  stdout_truncated: boolean;
  stderr_truncated: boolean;
  timed_out: boolean;
}

/// Run `git <args>` in the caller's project folder (capability `exec`,
/// program `git`).
export function gitExec(args: string[], timeoutSecs?: number): ExecResult {
  const input: Record<string, unknown> = { command: "git", args };
  if (typeof timeoutSecs === "number") {
    input.timeout_secs = timeoutSecs;
  }
  return hostCall("peckboard_exec", input) as ExecResult;
}

/// One file in the project-folder listing (path relative to the folder root).
export interface ProjectFile {
  path: string;
  size: number;
}

/// List the files under the caller's folder (relative paths + sizes). Hidden
/// and common build/vendor dirs are skipped by core; used here to seed repo
/// discovery (each file's ancestor dirs are the candidate repo roots).
export function listProjectFiles(): {
  files: ProjectFile[];
  truncated: boolean;
} {
  return hostCall("peckboard_list_project_files", {});
}

/// Read a UTF-8 text file (lossy) from the project folder.
export function readFile(path: string): {
  content: string;
  truncated: boolean;
  size: number;
} {
  return hostCall("peckboard_read_file", { path });
}

/// Read raw file bytes, base64-encoded — used for binary content (images).
export function readFileBase64(path: string): {
  base64: string;
  truncated: boolean;
  size: number;
} {
  return hostCall("peckboard_read_file_base64", { path });
}

/// Overwrite a file in the project folder with new text (the editor's Save).
export function writeFile(path: string, content: string): any {
  return hostCall("peckboard_write_file", {
    path,
    content,
    append: false,
    create_dirs: true,
  });
}
