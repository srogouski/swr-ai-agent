import { NextResponse } from "next/server";
import { listServers, loadServerRegistry } from "../../../src/lib/server-registry";

export async function GET() {
  try {
    const registry = await loadServerRegistry();
    const servers = listServers(registry);

    // When multiple servers are configured, prepend a synthetic "All Servers" entry
    // so the UI defaults to aggregating all tools into one session.
    const hasMultipleServers = servers.length > 1;
    const allServersEntry = {
      name: "__all__",
      transport: "sse" as const,
      url: "All configured servers",
      isDefault: hasMultipleServers,
    };

    return NextResponse.json({
      defaultServer: hasMultipleServers ? "__all__" : (registry.defaultServer ?? servers[0]?.name),
      servers: hasMultipleServers ? [allServersEntry, ...servers] : servers,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to load servers." },
      { status: 500 },
    );
  }
}
