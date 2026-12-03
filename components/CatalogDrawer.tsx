"use client";

// ─── CatalogItemView ─────────────────────────────────────────────────────────

const SKIP_KEYS = new Set([
  "thumbnail_url", "preview_url", "image_url_policy",
  "BinaryLocation",
  "Product", "TransmissionSource", "ProductSource", "ConsumerReady",
  "TransmissionContent", "Selector", "ItemKey", "Routing",
  "p", "Words",
  "KeywordLine",
  "Width", "Height", "PhotoType",
  "LatitudeDD", "LongitudeDD",
  "Id",
  "RecordSequenceNumber",
]);

function CatalogItemView({ item }: { item: Record<string, unknown> }) {
  const imageUrl: string | undefined =
    (typeof item.preview_url === "string" && item.preview_url) ||
    (typeof item.thumbnail_url === "string" && item.thumbnail_url) ||
    (Object.entries(item).find(([k, v]) => {
      const kl = k.toLowerCase();
      return (kl.includes("thumbnail") || kl.includes("preview")) &&
        (kl.includes("uri") || kl.includes("url")) &&
        typeof v === "string" && /^https?:\/\//i.test(v);
    })?.[1] as string | undefined) ||
    undefined;

  const isBoring = (v: unknown) => {
    const s = String(v).trim();
    return s === "" || /^0{32}$/.test(s);
  };

  const fields = Object.entries(item).filter(
    ([k, v]) =>
      !SKIP_KEYS.has(k) &&
      v !== null && v !== undefined &&
      !isBoring(v),
  );

  return (
    <div>
      {imageUrl && (
        <img
          src={imageUrl}
          alt="Catalog item preview"
          style={{ maxWidth: "100%", maxHeight: 260, width: "auto", height: "auto", display: "block", borderRadius: 6, marginBottom: 16, background: "#f3f4f6" }}
        />
      )}
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <tbody>
          {fields.map(([key, value]) => (
            <tr key={key} style={{ borderBottom: "1px solid #f3f4f6" }}>
              <td style={{ padding: "6px 8px 6px 0", fontWeight: 600, color: "#6b7280", whiteSpace: "nowrap", verticalAlign: "top", width: "40%" }}>
                {key.replace(/([A-Z])/g, " $1").replace(/_/g, " ").trim()}
              </td>
              <td style={{ padding: "6px 0", color: "#111827", wordBreak: "break-word" }}>
                {typeof value === "string" && /^https?:\/\//.test(value) ? (
                  <a href={value} target="_blank" rel="noopener noreferrer" style={{ color: "#2563eb" }}>{value}</a>
                ) : typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value) ? (
                  value.split(" | ").map((v, i) => {
                    const d = new Date(v);
                    const fmt = isNaN(d.getTime()) ? v : d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
                    return <span key={i}>{i > 0 && " | "}{fmt}</span>;
                  })
                ) : (
                  String(value)
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ─── CatalogDrawer ───────────────────────────────────────────────────────────

export type CatalogDrawerState = {
  id: string;
  loading: boolean;
  item: Record<string, unknown> | null;
  error: string | null;
};

type CatalogDrawerProps = {
  state: CatalogDrawerState;
  onClose: () => void;
  onAskMore: (id: string) => void;
};

export default function CatalogDrawer({ state, onClose, onAskMore }: CatalogDrawerProps) {
  return (
    <>
      <div
        style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.3)", zIndex: 1100 }}
        onClick={onClose}
      />
      <div style={{
        position: "fixed", top: 0, right: 0, bottom: 0, width: "min(620px, 90vw)",
        background: "#fff", boxShadow: "-4px 0 24px rgba(0,0,0,0.15)",
        zIndex: 1200, display: "flex", flexDirection: "column",
        animation: "slideInRight 0.2s ease"
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 20px", borderBottom: "1px solid #e5e7eb" }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: "#374151" }}>
            {state.item
              ? (state.item.Title ?? state.item.HeadLine ?? state.item.SlugLine ?? "Catalog Item") as string
              : "Catalog Item"}
          </span>
          <button
            type="button"
            onClick={onClose}
            style={{ background: "none", border: "none", cursor: "pointer", fontSize: 18, color: "#6b7280", lineHeight: 1, padding: 4 }}
            aria-label="Close"
          >✕</button>
        </div>
        <div style={{ flex: 1, overflowY: "auto", padding: "20px" }}>
          {state.loading && (
            <div style={{ color: "#6b7280", fontSize: 13, textAlign: "center", paddingTop: 40 }}>Loading...</div>
          )}
          {state.error && (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", padding: "40px 16px", gap: 12 }}>
              <div style={{ fontSize: 32 }}>🔍</div>
              <div style={{ fontWeight: 600, fontSize: 14, color: "#374151" }}>Item Not Available</div>
              <div style={{ fontSize: 13, color: "#6b7280", lineHeight: 1.6 }}>{state.error}</div>
            </div>
          )}
          {!state.loading && !state.error && state.item && (
            <CatalogItemView item={state.item} />
          )}
        </div>
        <div style={{ padding: "12px 20px", borderTop: "1px solid #e5e7eb", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <code style={{ fontSize: 11, color: "#9ca3af", wordBreak: "break-all", flex: 1 }}>{state.id}</code>
          <button
            type="button"
            onClick={() => onAskMore(state.id)}
            style={{ flexShrink: 0, fontSize: 12, color: "#2563eb", background: "none", border: "none", cursor: "pointer", textDecoration: "underline", padding: 0 }}
          >More info</button>
        </div>
      </div>
    </>
  );
}
