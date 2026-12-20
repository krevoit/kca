import * as HostProcess from "@t3tools/shared/HostProcess";
import { CLI_RELEASE_CHANNELS, cliReleaseChannelOf } from "@t3tools/shared/cliRelease";
import { resolveCommandPath } from "@t3tools/shared/shell";
import * as Console from "effect/Console";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { Argument, Command, Flag, GlobalFlag } from "effect/cli";

import packageJson from "../../package.json" with { type: "json" };
import * as BootService from "../cloud/bootService.ts";
import { compareExactServiceVersions, isExactServiceVersion } from "../cloud/serviceProtocol.ts";
import * as ProcessRunner from "../processRunner.ts";
import { projectLocationFlags, resolveCliAuthConfig } from "./config.ts";
import { hostShellWord, resolveServerInstallation } from "./invocation.ts";
import * as CliService from "./service.ts";
import { resolveNewestVersion } from "./update.ts";

// KCA fork: kca-code ships on npm, so `kca` reaches PATH through npm's global bin folder rather
// than upstream's standalone launcher.

export class CliNpmError extends Schema.TaggedError<CliNpmError>()("CliNpmError", {
  reason: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message(): string {
    return this.reason;
  }
}

// Native dependencies may compile from source on slower machines.
const NPM_TIMEOUT = Duration.minutes(10);

const runNpm = Effect.fn("cli.npm.run")(function* (args: ReadonlyArray<string>) {
  const runner = yield* ProcessRunner.ProcessRunner;
  const result = yield* runner.run({ command: "npm", args, timeout: NPM_TIMEOUT }).pipe(
    Effect.mapError(
      (cause) =>
        new CliNpmError({
          reason: "Could not run npm. Install Node.js with npm, then try again.",
          cause,
        }),
    ),
  );
  if (result.code === 0) return result;
  const tail = ProcessRunner.processOutputTail(result);
  const hint = /EACCES|EPERM/.test(result.stderr)
    ? "\nnpm's global folder is not writable by this user. Use a Node version manager such as nvm or fnm, or run `npm config set prefix ~/.local` and try again."
    : "";
  return yield* new CliNpmError({
    reason: `\`npm ${args.join(" ")}\` failed (exit code ${result.code}).${tail === undefined ? "" : `\n${tail}`}${hint}`,
  });
});

const npmBinDirectory = Effect.fn("cli.npm.bin_directory")(function* (prefix: string) {
  const path = yield* Path.Path;
  return (yield* HostProcess.Platform) === "win32" ? prefix : path.join(prefix, "bin");
});

export const installCommand = Command.make("install").pipe(
  Command.withDescription(
    "Install this version globally with npm, so `kca` runs from any terminal.",
  ),
  Command.withHandler(() =>
    Effect.gen(function* () {
      const installation = yield* resolveServerInstallation;
      const existing = yield* resolveCommandPath("kca");
      if (installation?.kind === "npm-global" && existing !== null) {
        return yield* Console.log(
          `kca-code@${packageJson.version} is already installed as ${existing}.`,
        );
      }
      const spec = `kca-code@${packageJson.version}`;
      yield* Console.log(`Installing ${spec} globally with npm...`);
      yield* runNpm(["install", "--global", "--no-fund", "--no-audit", spec]);
      const prefix = (yield* runNpm(["prefix", "--global"])).stdout.trim();
      const binDirectory = yield* npmBinDirectory(prefix);
      const installed = yield* resolveCommandPath("kca");
      yield* Console.log(
        installed === null
          ? `Installed ${spec} in ${binDirectory}, which is not on your PATH yet. Add that folder to PATH to run \`kca\`.`
          : `Installed ${spec}. Run \`kca\` from any terminal.`,
      );
    }).pipe(Effect.provide(ProcessRunner.layer)),
  ),
);

const versionArgument = Argument.String("version").pipe(
  Argument.withDescription(
    "Exact version to install. Defaults to the newest release on the channel.",
  ),
  Argument.optional,
);

export const updateCommand = Command.make("update", {
  ...projectLocationFlags,
  version: versionArgument,
  channel: Flag.Literals("channel", CLI_RELEASE_CHANNELS).pipe(
    Flag.withDescription("Release channel to follow. Defaults to the channel of this version."),
    Flag.optional,
  ),
  allowDowngrade: Flag.Boolean("allow-downgrade").pipe(
    Flag.withDescription("Allow moving to an older version than the one running."),
    Flag.withDefault(false),
  ),
  // Accepted for scripts and older hints; this command never asks.
  yes: Flag.Boolean("yes").pipe(
    Flag.withAlias("y"),
    Flag.withDescription("Update without asking."),
    Flag.withDefault(false),
  ),
}).pipe(
  Command.withDescription(
    "Update the globally installed kca with npm, including the background service when one is installed.",
  ),
  Command.withHandler((flags) =>
    Effect.gen(function* () {
      const platform = yield* HostProcess.Platform;
      const requested = Option.getOrUndefined(flags.version);
      if (requested !== undefined && !isExactServiceVersion(requested)) {
        return yield* new CliNpmError({ reason: `${requested} is not an exact version.` });
      }
      const target =
        requested ??
        (yield* resolveNewestVersion(
          Option.getOrElse(flags.channel, () => cliReleaseChannelOf(packageJson.version)),
        ));
      const baseDirArgs = Option.match(flags.baseDir, {
        onNone: () => [],
        onSome: (dir) => ["--base-dir", dir],
      });
      const installation = yield* resolveServerInstallation;
      if (installation?.kind !== "npm-global") {
        const serviceCommand = [
          "npx",
          `kca-code@${target}`,
          "service",
          "update",
          ...baseDirArgs.map((arg) => hostShellWord(platform, arg)),
        ].join(" ");
        return yield* new CliNpmError({
          reason: `This kca is not a global npm install, so \`kca update\` cannot replace it. Run \`npm install --global kca-code@${target}\` to install the \`kca\` command, or \`${serviceCommand}\` to update only the background service.`,
        });
      }
      const comparison = compareExactServiceVersions(target, packageJson.version);
      if (comparison === 0) {
        return yield* Console.log(`kca-code@${target} is already the newest version.`);
      }
      if (comparison < 0 && !flags.allowDowngrade) {
        return yield* new CliNpmError({
          reason: `kca-code@${target} is older than this kca-code@${packageJson.version}. Run the command again with --allow-downgrade to continue.`,
        });
      }

      const logLevel = yield* GlobalFlag.LogLevel;
      const config = yield* resolveCliAuthConfig(flags, logLevel);
      const status = yield* Effect.flatMap(
        BootService.BootService,
        (service) => service.status,
      ).pipe(Effect.provide(CliService.layer(config)));

      yield* Console.log(`Installing kca-code@${target} with npm...`);
      yield* runNpm([
        "install",
        "--global",
        "--prefix",
        installation.prefix,
        "--no-fund",
        "--no-audit",
        `kca-code@${target}`,
      ]);
      yield* Console.log(`Installed kca-code@${target}.`);
      if (!status.supported || !status.installed) return;

      // The new version moves the service to itself, as `kca service update` does after a manual install.
      yield* Console.log("Updating the background service...");
      const path = yield* Path.Path;
      const kca = path.join(
        yield* npmBinDirectory(installation.prefix),
        platform === "win32" ? "kca.cmd" : "kca",
      );
      const runner = yield* ProcessRunner.ProcessRunner;
      const result = yield* runner
        .run({
          command: kca,
          args: [
            "service",
            "update",
            ...baseDirArgs,
            ...(comparison < 0 ? ["--allow-downgrade"] : []),
          ],
          timeout: NPM_TIMEOUT,
        })
        .pipe(
          Effect.mapError(
            (cause) => new CliNpmError({ reason: `Could not run ${kca} service update.`, cause }),
          ),
        );
      const output = `${result.stdout}${result.stderr}`.trim();
      if (output.length > 0) yield* Console.log(output);
      if (result.code !== 0) {
        return yield* new CliNpmError({
          reason: `The background service was not updated (exit code ${result.code}). Run \`kca service update\` to retry.`,
        });
      }
    }).pipe(Effect.provide(ProcessRunner.layer)),
  ),
);
