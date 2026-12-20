import { T } from "gt-react";
import { cn } from "~/lib/utils";

import { CommandBlock } from "./CommandBlock";

/**
 * Setup steps for another computer: install `kca` from npm, then run `command`. KCA ships its CLI
 * on npm rather than upstream's install scripts, so one installer covers every platform.
 */
export function InstallT3Commands({
  command,
  className,
}: {
  readonly command: string;
  readonly className?: string;
}) {
  return (
    <div className={cn("space-y-2", className)}>
      <p className="text-xs text-muted-foreground">
        <T>macOS, Linux, Windows (Node.js 22.16 or later)</T>
      </p>
      <CommandBlock command="npm install -g kca-code" />
      <p className="text-xs text-muted-foreground">
        <T>Then</T>
      </p>
      <CommandBlock command={command} />
      <p className="text-xs text-muted-foreground">
        <T>
          Skip the install if you already have <code className="font-mono">kca</code>. If{" "}
          <code className="font-mono">kca</code> is not found after installing, add the folder that{" "}
          <code className="font-mono">npm prefix -g</code> names (its <code>bin</code> folder on
          macOS and Linux) to your PATH.
        </T>
      </p>
    </div>
  );
}
