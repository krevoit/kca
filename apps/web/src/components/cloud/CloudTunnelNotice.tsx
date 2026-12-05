import { Link } from "@tanstack/react-router";
import { T } from "gt-react";
import { usePrimaryCloudLinkState } from "../../cloud/cloudLinkState";

export function CloudTunnelNotice() {
  const { data } = usePrimaryCloudLinkState();
  if (!data?.managedTunnelActive || data.tunnelHealth?.status !== "unavailable") return null;
  return (
    <div
      role="status"
      className="mx-2 my-1 rounded-md border border-warning/40 bg-warning/10 p-2 text-xs"
    >
      <T>
        T3 Connect’s tunnel is unavailable. Other devices may not be able to connect.{" "}
        <Link to="/settings/access" className="underline">
          Check connection settings
        </Link>
      </T>
    </div>
  );
}
