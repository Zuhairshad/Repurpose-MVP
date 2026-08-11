import { promises as fs } from "node:fs";
import { spawn } from "node:child_process";

export interface ArgvCommand {
  executable: string;
  args: readonly string[];
  timeoutMs: number;
  maxOutputBytes?: number;
  watchFile?: string;
  maxWatchFileBytes?: number;
}

export interface ArgvResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface ArgvRunner {
  run(command: ArgvCommand): Promise<ArgvResult>;
}

/** Spawn an executable with an argv array. A shell is never involved. */
export const localArgvRunner: ArgvRunner = {
  run(command) {
    validateCommand(command);
    return new Promise((resolve, reject) => {
      const child = spawn(command.executable, [...command.args], {
        shell: false,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
        // ffmpeg/ffprobe do not need application credentials. Keeping only a
        // minimal execution environment limits exposure if a codec is abused.
        env: sanitizedEnvironment(),
      });
      const maxOutputBytes = command.maxOutputBytes ?? 1024 * 1024;
      const stdout: Buffer[] = [];
      const stderr: Buffer[] = [];
      let capturedBytes = 0;
      let settled = false;

      const finish = (error?: Error, result?: ArgvResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (watcher) clearInterval(watcher);
        if (error) reject(error);
        else resolve(result!);
      };
      const capture = (target: Buffer[], raw: Buffer | string) => {
        const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
        capturedBytes += chunk.byteLength;
        if (capturedBytes > maxOutputBytes) {
          child.kill("SIGKILL");
          finish(new Error("media process output exceeded capture limit"));
          return;
        }
        target.push(chunk);
      };

      child.stdout.on("data", (chunk: Buffer) => capture(stdout, chunk));
      child.stderr.on("data", (chunk: Buffer) => capture(stderr, chunk));
      child.once("error", (error) => finish(new Error(`media process failed to start: ${error.message}`)));
      child.once("close", (code, signal) => finish(undefined, {
        exitCode: typeof code === "number" ? code : signal ? 128 : 1,
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
      }));

      const timeout = setTimeout(() => {
        child.kill("SIGKILL");
        finish(new Error("media process timed out"));
      }, command.timeoutMs);
      timeout.unref();

      const watcher = command.watchFile && command.maxWatchFileBytes
        ? setInterval(() => {
            void fs.stat(command.watchFile!).then((stat) => {
              if (stat.size > command.maxWatchFileBytes!) {
                child.kill("SIGKILL");
                finish(new Error("media process exceeded output byte limit"));
              }
            }).catch((error: NodeJS.ErrnoException) => {
              if (error.code !== "ENOENT") {
                child.kill("SIGKILL");
                finish(new Error("media process output could not be inspected"));
              }
            });
          }, 100)
        : null;
      watcher?.unref();
    });
  },
};

function validateCommand(command: ArgvCommand): void {
  if (!command.executable || command.executable.includes("\0")) {
    throw new Error("media executable is invalid");
  }
  if (!Number.isInteger(command.timeoutMs) || command.timeoutMs < 1) {
    throw new Error("media process timeout must be a positive integer");
  }
  if (command.args.some((arg) => arg.includes("\0"))) {
    throw new Error("media process argument contains a null byte");
  }
}

function sanitizedEnvironment(): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "production",
    PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
    TMPDIR: process.env.TMPDIR ?? "/tmp",
    LANG: "C",
  };
}
