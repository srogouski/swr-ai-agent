"use client";

import { useMemo, useRef } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";

// ─── Helpers ─────────────────────────────────────────────────────────────────

function hasMarkdownTable(content: string): boolean {
  const lines = content.split("\n");
  for (let i = 0; i < lines.length - 1; i++) {
    const header = lines[i];
    const divider = lines[i + 1];
    if (/^\s*\|.*\|\s*$/.test(header) && /^\s*\|[\s:-]+\|\s*$/.test(divider)) {
      return true;
    }
  }
  return false;
}

function hasPipeStructuredRows(content: string): boolean {
  return content.split("\n").some(line => {
    const candidate = line.replace(/^\s*\d+\.\s*/, "");
    const pipeCount = (candidate.match(/\|/g) ?? []).length;
    return pipeCount >= 2;
  });
}

function hasTableLikeContent(content: string): boolean {
  return hasMarkdownTable(content) || hasPipeStructuredRows(content);
}

export function normalizeNumberedPipeRows(content: string): string {
  return content
    .split("\n")
    .map(line => {
      const match = line.match(/^\s*\d+\.\s*(\|.*)$/);
      if (!match) return line;
      const candidate = match[1];
      return /\|/.test(candidate) ? candidate.trimEnd() : line;
    })
    .join("\n");
}

// ─── Product card parsing ────────────────────────────────────────────────────

type ProductCard = {
  name: string;
  productId?: string;
  applications?: string;
  businessUnits?: string;
};

function parseProductList(content: string): { intro: string; products: ProductCard[] } | null {
  const lines = content.split("\n");
  const firstNumbered = lines.findIndex(l => /^\d+\.\s/.test(l.trim()));
  if (firstNumbered === -1) return null;

  const intro = lines.slice(0, firstNumbered).join("\n").trim();
  const products: ProductCard[] = [];
  let current: Partial<ProductCard> | null = null;
  let nameParts: string[] = [];

  const flush = () => {
    if (current && nameParts.length > 0) {
      products.push({ ...current, name: nameParts.join(" – ") } as ProductCard);
    }
    current = null;
    nameParts = [];
  };

  for (const raw of lines.slice(firstNumbered)) {
    const line = raw.trim();
    if (/^\d+\.\s/.test(line)) {
      flush();
      current = {};
      nameParts = [line.replace(/^\d+\.\s+/, "")];
    } else if (current) {
      if (line.startsWith("- Product ID:")) {
        current.productId = line.replace("- Product ID:", "").trim();
      } else if (line.startsWith("- Applications:")) {
        current.applications = line.replace("- Applications:", "").trim();
      } else if (line.startsWith("- Business Units:")) {
        current.businessUnits = line.replace("- Business Units:", "").trim();
      } else if (line && !line.startsWith("-")) {
        nameParts.push(line);
      }
    }
  }
  flush();

  const hasAnySubfields = products.some(p => p.productId || p.applications || p.businessUnits);
  if (!hasAnySubfields) return null;
  if (products.length < 2) return null;
  return { intro, products };
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function RenderedMessage({ content }: { content: string }) {
  const containerRef = useRef<HTMLDivElement>(null);

  const displayContent = useMemo(() => {
    let c = content.replace(/\[CHART:[^\]]+\][\s\S]*?\[\/CHART\]/gi, "").trim();
    c = normalizeNumberedPipeRows(c);
    c = c.replace(/`(<[^`]+>)`/g, "$1");
    c = c.replace(/<strong>([\s\S]*?)<\/strong>/gi, "**$1**");
    c = c.replace(/<b>([\s\S]*?)<\/b>/gi, "**$1**");
    c = c.replace(/<em>([\s\S]*?)<\/em>/gi, "*$1*");
    c = c.replace(/<i>([\s\S]*?)<\/i>/gi, "*$1*");
    c = c.replace(/<code>([\s\S]*?)<\/code>/gi, "`$1`");
    if (!hasTableLikeContent(c) && /\b1\.\s+.+\s+2\.\s+/.test(c)) {
      c = c.replace(/\s+(\d+\.\s+)/g, "\n$1");
    }
    return c;
  }, [content]);

  const productList = useMemo(() => parseProductList(displayContent), [displayContent]);

  if (productList) {
    return (
      <div ref={containerRef}>
        {productList.intro && (
          <div style={{ marginBottom: 10, color: "#374151" }}>{productList.intro}</div>
        )}
        <div className="table-wrap">
          <table className="chat-table">
            <thead>
              <tr>
                <th style={{ width: 32 }}>#</th>
                <th>Name</th>
                {productList.products.some(p => p.productId) && <th>ID</th>}
                {productList.products.some(p => p.applications) && <th>Applications</th>}
                {productList.products.some(p => p.businessUnits) && <th>Business Units</th>}
              </tr>
            </thead>
            <tbody>
              {productList.products.map((p, i) => (
                <tr key={i}>
                  <td style={{ color: "#9ca3af" }}>{i + 1}</td>
                  <td style={{ fontWeight: 500 }}>{p.name}</td>
                  {productList.products.some(q => q.productId) && <td>{p.productId ?? ""}</td>}
                  {productList.products.some(q => q.applications) && <td>{p.applications ?? ""}</td>}
                  {productList.products.some(q => q.businessUnits) && <td>{p.businessUnits ?? ""}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className="md-prose" ref={containerRef}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw]}
        components={{
          table: ({ children }) => (
            <div className="table-wrap"><table className="chat-table">{children}</table></div>
          ),
          pre: ({ children }) => {
            const child = Array.isArray(children) ? children[0] : children;
            if (child && typeof child === "object" && "props" in child) {
              const cls: string = (child as { props: { className?: string } }).props?.className ?? "";
              let html = String((child as { props: { children?: unknown } }).props?.children ?? "").trim();
              if (cls === "language-html" || (!cls && html.startsWith("<"))) {
                html = html.replace(
                  /<td([^>]*)>([\s\S]*?)<\/td>/gi,
                  (_tdMatch, tdAttrs, tdContent) => {
                    if (!/[a-f0-9]{32}/i.test(tdContent)) return _tdMatch;
                    const idMatch = tdContent.match(/[a-f0-9]{32}/i);
                    if (idMatch) {
                      return `<td${tdAttrs}>${idMatch[0]}</td>`;
                    }
                    return _tdMatch;
                  }
                );
                return <div dangerouslySetInnerHTML={{ __html: html }} />;
              }
            }
            return <pre className="md-code-block">{children}</pre>;
          },
          code: ({ className, children }) => (
            className
              ? <code className={className}>{children}</code>
              : <code className="md-inline-code">{children}</code>
          ),
          a: ({ href, children, title }) => {
            if (href === "#" && title?.startsWith("Look up catalog item")) {
              return (
                <a
                  href="#"
                  title={title}
                  style={{ color: "#60a5fa", textDecoration: "underline dotted", cursor: "pointer", fontFamily: "monospace", fontSize: "0.95em" }}
                  onClick={(e) => {
                    e.preventDefault();
                    const id = title.replace("Look up catalog item ", "");
                    (window as unknown as { __openCatalogDrawer?: (id: string) => void }).__openCatalogDrawer?.(id);
                  }}
                >
                  {children}
                </a>
              );
            }
            return (
              <a href={href} target="_blank" rel="noopener noreferrer" className="md-link">
                {children}
              </a>
            );
          },
        }}
      >
        {displayContent}
      </ReactMarkdown>
    </div>
  );
}
